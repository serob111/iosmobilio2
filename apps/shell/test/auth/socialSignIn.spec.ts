import { describe, expect, it, vi, beforeEach } from 'vitest';
import { DEFAULT_FEATURES, type ProjectConfig, type SocialSignInProvider } from '@mobilio/config';
import {
  extractCallbackTarget,
  handleSocialSignInNavigation,
  matchSocialSignInProvider,
  shouldInterceptForSocialSignIn,
  supportsHttpsCallback,
  type SocialSignInDeps,
} from '../../src/auth/socialSignIn';

vi.mock('../../src/lib/debugLog', () => ({ pushLog: vi.fn() }));

function configWith(
  providers: SocialSignInProvider[],
  enabled = true,
  allowedDomains: string[] = ['client.test'],
  callbackPaths: string[] = DEFAULT_FEATURES.socialSignIn.callbackPaths,
): ProjectConfig {
  return {
    id: 'p1',
    name: 'Test',
    slug: 'test',
    bundleId: 'am.mobilio.test',
    source: { type: 'url', url: 'https://client.test' },
    theme: { primary: '#2563EB', background: '#FFFFFF', statusBar: 'dark' },
    tabs: [{ title: 'Home', icon: 'home', path: '/' }],
    features: {
      ...DEFAULT_FEATURES,
      socialSignIn: { ...DEFAULT_FEATURES.socialSignIn, enabled, providers, callbackPaths },
    },
    allowedDomains,
    trial: true,
  };
}

describe('matchSocialSignInProvider', () => {
  it('matches Google accounts.google.com', () => {
    expect(matchSocialSignInProvider('https://accounts.google.com/o/oauth2/auth', ['google'])).toBe('google');
  });

  it('matches Apple appleid.apple.com', () => {
    expect(matchSocialSignInProvider('https://appleid.apple.com/auth/authorize', ['apple'])).toBe('apple');
  });

  it('matches Facebook only on the /dialog/oauth path', () => {
    expect(matchSocialSignInProvider('https://www.facebook.com/dialog/oauth?x=1', ['facebook'])).toBe('facebook');
    expect(matchSocialSignInProvider('https://www.facebook.com/some-page', ['facebook'])).toBeNull();
  });

  it('returns null for a provider domain not in the enabled list', () => {
    expect(matchSocialSignInProvider('https://accounts.google.com/o/oauth2/auth', ['apple'])).toBeNull();
  });

  it('returns null for an unrelated url', () => {
    expect(matchSocialSignInProvider('https://client.test/checkout', ['google', 'apple', 'facebook'])).toBeNull();
  });

  it('returns null for an unparseable url', () => {
    expect(matchSocialSignInProvider('not a url', ['google'])).toBeNull();
  });
});

describe('shouldInterceptForSocialSignIn', () => {
  it('is false when the feature is disabled, even for a matching url', () => {
    const config = configWith(['google'], false);
    expect(shouldInterceptForSocialSignIn('https://accounts.google.com/o/oauth2/auth', config)).toBe(false);
  });

  it('is true when enabled and the url matches an enabled provider', () => {
    const config = configWith(['google']);
    expect(shouldInterceptForSocialSignIn('https://accounts.google.com/o/oauth2/auth', config)).toBe(true);
  });
});

const DEFAULT_CALLBACK_PATHS = [...DEFAULT_FEATURES.socialSignIn.callbackPaths];

describe('extractCallbackTarget', () => {
  it('resolves redirect_uri when it points at an allowed domain and an allowed path', () => {
    const url = 'https://accounts.google.com/o/oauth2/auth?redirect_uri=' + encodeURIComponent('https://client.test/auth/callback');
    expect(extractCallbackTarget(url, ['client.test'], DEFAULT_CALLBACK_PATHS)).toEqual({
      host: 'client.test',
      path: '/auth/callback',
      url: 'https://client.test/auth/callback',
    });
  });

  it('accepts a subdomain of an allowed domain', () => {
    const url = 'https://accounts.google.com/auth?redirect_uri=' + encodeURIComponent('https://app.client.test/callback');
    expect(extractCallbackTarget(url, ['client.test'], DEFAULT_CALLBACK_PATHS)?.host).toBe('app.client.test');
  });

  it('rejects a callback pointing at a domain the project does not own', () => {
    const url = 'https://accounts.google.com/auth?redirect_uri=' + encodeURIComponent('https://evil.test/callback');
    expect(extractCallbackTarget(url, ['client.test'], DEFAULT_CALLBACK_PATHS)).toBeNull();
  });

  it('rejects a non-https callback', () => {
    const url = 'https://accounts.google.com/auth?redirect_uri=' + encodeURIComponent('http://client.test/callback');
    expect(extractCallbackTarget(url, ['client.test'], DEFAULT_CALLBACK_PATHS)).toBeNull();
  });

  it('falls back to redirect_url, then continue, when redirect_uri is absent', () => {
    const url = 'https://appleid.apple.com/auth?continue=' + encodeURIComponent('https://client.test/callback');
    expect(extractCallbackTarget(url, ['client.test'], DEFAULT_CALLBACK_PATHS)?.path).toBe('/callback');
  });

  it('returns null when no recognized redirect param is present', () => {
    expect(extractCallbackTarget('https://accounts.google.com/auth?foo=bar', ['client.test'], DEFAULT_CALLBACK_PATHS)).toBeNull();
  });

  it('rejects a callback whose path is not in the project\'s callbackPaths, even on an allowed domain', () => {
    const url = 'https://accounts.google.com/auth?redirect_uri=' + encodeURIComponent('https://client.test/not-configured');
    expect(extractCallbackTarget(url, ['client.test'], DEFAULT_CALLBACK_PATHS)).toBeNull();
  });

  it('accepts a project-specific callback path not in the default list', () => {
    const url = 'https://accounts.google.com/auth?redirect_uri=' + encodeURIComponent('https://client.test/custom/return');
    expect(extractCallbackTarget(url, ['client.test'], ['/custom/return'])?.path).toBe('/custom/return');
  });
});

describe('supportsHttpsCallback', () => {
  it('is false on any non-iOS platform', () => {
    expect(supportsHttpsCallback('android', '20.0')).toBe(false);
  });

  it('is false below iOS 17.4', () => {
    expect(supportsHttpsCallback('ios', '17.3')).toBe(false);
    expect(supportsHttpsCallback('ios', '16.6')).toBe(false);
  });

  it('is true at exactly iOS 17.4 and above', () => {
    expect(supportsHttpsCallback('ios', '17.4')).toBe(true);
    expect(supportsHttpsCallback('ios', '17.5')).toBe(true);
    expect(supportsHttpsCallback('ios', '18.0')).toBe(true);
  });
});

describe('handleSocialSignInNavigation', () => {
  const targetUrl = 'https://accounts.google.com/auth?redirect_uri=' + encodeURIComponent('https://client.test/auth/callback');
  const config = configWith(['google']);

  function makeDeps(overrides: Partial<SocialSignInDeps> = {}): SocialSignInDeps {
    return {
      authenticateWithHttpsCallback: vi.fn(),
      openInSafari: vi.fn().mockResolvedValue(undefined),
      loadUrlInWebView: vi.fn(),
      showUnsupportedMessage: vi.fn(),
      platformOS: 'ios',
      platformVersion: '17.4',
      ...overrides,
    };
  }

  beforeEach(() => vi.clearAllMocks());

  it('shows the unsupported message and opens Safari below iOS 17.4, without calling the native session', async () => {
    const deps = makeDeps({ platformOS: 'ios', platformVersion: '17.0' });
    await handleSocialSignInNavigation(targetUrl, config, deps);
    expect(deps.showUnsupportedMessage).toHaveBeenCalled();
    expect(deps.openInSafari).toHaveBeenCalledWith(targetUrl);
    expect(deps.authenticateWithHttpsCallback).not.toHaveBeenCalled();
  });

  it('falls back to Safari (no unsupported message) when no callback target can be resolved', async () => {
    const deps = makeDeps();
    await handleSocialSignInNavigation('https://accounts.google.com/auth?foo=bar', config, deps);
    expect(deps.showUnsupportedMessage).not.toHaveBeenCalled();
    expect(deps.openInSafari).toHaveBeenCalledWith('https://accounts.google.com/auth?foo=bar');
  });

  it('runs the native auth session and loads the returned callback url into the WebView', async () => {
    const deps = makeDeps({ authenticateWithHttpsCallback: vi.fn().mockResolvedValue('https://client.test/auth/callback?code=abc') });
    await handleSocialSignInNavigation(targetUrl, config, deps);
    expect(deps.authenticateWithHttpsCallback).toHaveBeenCalledWith(targetUrl, 'https://client.test/auth/callback', true);
    expect(deps.loadUrlInWebView).toHaveBeenCalledWith('https://client.test/auth/callback?code=abc');
    expect(deps.openInSafari).not.toHaveBeenCalled();
  });

  it('passes the project\'s preferEphemeralSession setting through to the native session', async () => {
    const noEphemeral = configWith(['google']);
    noEphemeral.features.socialSignIn.preferEphemeralSession = false;
    const deps = makeDeps({ authenticateWithHttpsCallback: vi.fn().mockResolvedValue(null) });
    await handleSocialSignInNavigation(targetUrl, noEphemeral, deps);
    expect(deps.authenticateWithHttpsCallback).toHaveBeenCalledWith(targetUrl, 'https://client.test/auth/callback', false);
  });

  it('does nothing further when the user cancels the native session (null result)', async () => {
    const deps = makeDeps({ authenticateWithHttpsCallback: vi.fn().mockResolvedValue(null) });
    await handleSocialSignInNavigation(targetUrl, config, deps);
    expect(deps.loadUrlInWebView).not.toHaveBeenCalled();
    expect(deps.openInSafari).not.toHaveBeenCalled();
  });

  it('falls back to Safari when the native session throws', async () => {
    const deps = makeDeps({ authenticateWithHttpsCallback: vi.fn().mockRejectedValue(new Error('native module unavailable')) });
    await handleSocialSignInNavigation(targetUrl, config, deps);
    expect(deps.openInSafari).toHaveBeenCalledWith(targetUrl);
  });
});
