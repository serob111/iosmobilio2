import type { ProjectConfig, SocialSignInProvider } from '@mobilio/config';
import { pushLog } from '../lib/debugLog';

type ProviderMatcher = { provider: SocialSignInProvider; matches: (url: URL) => boolean };

/**
 * Extensible, per the spec ("список в конфиге, расширяемый") — add an entry here (and
 * to SocialSignInProviderSchema in packages/config/src/features.ts) for a new provider.
 * facebook.com is also used for plenty of non-auth navigation (a client's own "Follow
 * us" link, etc.) — only the OAuth dialog path is a sign-in navigation to intercept.
 */
const PROVIDER_MATCHERS: ProviderMatcher[] = [
  { provider: 'google', matches: (url) => url.hostname === 'accounts.google.com' },
  { provider: 'apple', matches: (url) => url.hostname === 'appleid.apple.com' },
  {
    provider: 'facebook',
    matches: (url) => url.hostname.endsWith('facebook.com') && url.pathname.startsWith('/dialog/oauth'),
  },
];

/** Null when `targetUrl` isn't a sign-in navigation at all, or matches a provider this project hasn't enabled. */
export function matchSocialSignInProvider(
  targetUrl: string,
  enabledProviders: readonly SocialSignInProvider[],
): SocialSignInProvider | null {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return null;
  }
  const match = PROVIDER_MATCHERS.find((entry) => enabledProviders.includes(entry.provider) && entry.matches(parsed));
  return match?.provider ?? null;
}

export function shouldInterceptForSocialSignIn(targetUrl: string, config: ProjectConfig): boolean {
  if (!config.features.socialSignIn.enabled) return false;
  return matchSocialSignInProvider(targetUrl, config.features.socialSignIn.providers) !== null;
}

export type CallbackTarget = { host: string; path: string; url: string };

// The provider redirects wherever the client's own site told it to via one of these —
// already present on the intercepted provider URL as a query param, since the client's
// website built that URL itself before navigating to it. This never invents a
// destination; it only reads one the client's site already chose.
const REDIRECT_PARAM_NAMES = ['redirect_uri', 'redirect_url', 'continue'];

function isAllowedDomain(hostname: string, allowedDomains: readonly string[]): boolean {
  return allowedDomains.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
}

/**
 * `ASWebAuthenticationSession.Callback.https(host:path:)` needs an exact host+path to
 * watch for — resolved from the provider URL's own redirect/callback query param, not
 * guessed, and only accepted when it points at a domain this project actually owns
 * (`config.allowedDomains`) AND a path the project owner actually expects
 * (`config.features.socialSignIn.callbackPaths`, see packages/config/src/features.ts) —
 * never at the provider's own domain, a third party, or an arbitrary path on the
 * client's own domain.
 */
export function extractCallbackTarget(
  targetUrl: string,
  allowedDomains: readonly string[],
  callbackPaths: readonly string[],
): CallbackTarget | null {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return null;
  }

  for (const name of REDIRECT_PARAM_NAMES) {
    const raw = parsed.searchParams.get(name);
    if (!raw) continue;
    let callback: URL;
    try {
      callback = new URL(raw);
    } catch {
      continue;
    }
    if (callback.protocol !== 'https:') continue;
    if (!isAllowedDomain(callback.hostname, allowedDomains)) continue;
    const path = callback.pathname || '/';
    if (!callbackPaths.includes(path)) continue;
    return { host: callback.hostname, path, url: callback.toString() };
  }
  return null;
}

/**
 * `ASWebAuthenticationSession.Callback.https` (the mechanism `socialSignIn` relies on
 * for a client-domain callback instead of a custom URL scheme) needs iOS 17.4+ — see
 * docs/decisions/2026-12-05-min-ios-version-https-callback-gate.md. Takes the platform
 * values as parameters (rather than reading `Platform.OS`/`Platform.Version` itself)
 * so the gate can be unit-tested across OS/version combinations without needing a real
 * device; production call sites pass the real `Platform.OS`/`Platform.Version`.
 */
export function supportsHttpsCallback(platformOS: string, platformVersion: string | number): boolean {
  if (platformOS !== 'ios') return false;
  const [majorStr, minorStr] = String(platformVersion).split('.');
  const major = Number(majorStr);
  if (Number.isNaN(major)) return false;
  if (major > 17) return true;
  if (major < 17) return false;
  return Number(minorStr ?? '0') >= 4;
}

export type SocialSignInDeps = {
  /**
   * Resolves to the final callback URL, or null if the user cancelled the session.
   * In production this wraps expo-web-browser's own `openAuthSessionAsync(authUrl,
   * callbackUrl, { preferUniversalLinks: true })` — which is exactly
   * `ASWebAuthenticationSession.Callback.https` under the hood on iOS 17.4+ (see
   * node_modules/expo-web-browser/ios/WebAuthSession.swift) — not a bespoke native
   * module; expo-web-browser is already a shell dependency (WebViewScreen's own
   * external-link handling).
   */
  authenticateWithHttpsCallback: (
    authUrl: string,
    callbackUrl: string,
    preferEphemeralSession: boolean,
  ) => Promise<string | null>;
  openInSafari: (url: string) => Promise<void>;
  loadUrlInWebView: (url: string) => void;
  showUnsupportedMessage: () => void;
  platformOS: string;
  platformVersion: string | number;
};

/**
 * Runs once `shouldInterceptForSocialSignIn` has already said yes and the WebView's own
 * navigation has been cancelled (`onShouldStartLoadWithRequest` returning false) — this
 * is the async follow-up that actually performs the sign-in. Below iOS 17.4, or when no
 * callback target can be resolved from the provider URL, falls straight back to Safari
 * rather than attempting (and failing) the native session.
 */
export async function handleSocialSignInNavigation(
  targetUrl: string,
  config: ProjectConfig,
  deps: SocialSignInDeps,
): Promise<void> {
  if (!supportsHttpsCallback(deps.platformOS, deps.platformVersion)) {
    deps.showUnsupportedMessage();
    await deps.openInSafari(targetUrl);
    return;
  }

  const callbackTarget = extractCallbackTarget(
    targetUrl,
    config.allowedDomains,
    config.features.socialSignIn.callbackPaths,
  );
  if (!callbackTarget) {
    pushLog('warn', 'socialSignIn', 'Could not resolve an https callback target from the provider URL');
    await deps.openInSafari(targetUrl);
    return;
  }

  try {
    const resultUrl = await deps.authenticateWithHttpsCallback(
      targetUrl,
      callbackTarget.url,
      config.features.socialSignIn.preferEphemeralSession,
    );
    if (resultUrl) {
      deps.loadUrlInWebView(resultUrl);
    }
  } catch (error) {
    pushLog('error', 'socialSignIn', 'Native auth session failed, falling back to Safari', String(error));
    await deps.openInSafari(targetUrl);
  }
}
