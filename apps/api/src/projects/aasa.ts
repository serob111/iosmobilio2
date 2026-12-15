import type { ProjectConfig } from '@mobilio/config';
import { safeFetch, getSafeFetchTestOverrides } from '../net/safe-fetch.js';

export type AasaDocument = {
  applinks?: { details: { appIDs: string[]; components: { '/': string }[] }[] };
  webcredentials?: { apps: string[] };
};

export type AasaCheckReason =
  | 'NO_DOMAIN'
  | 'UNREACHABLE'
  | 'INVALID_JSON'
  | 'MISSING_APPLINKS'
  | 'MISSING_WEBCREDENTIALS';

export type AasaCheckStatus = {
  ok: boolean;
  checkedAt: string;
  reason?: AasaCheckReason;
  expected: AasaDocument;
};

/**
 * The AASA file a client must place at
 * `https://<their domain>/.well-known/apple-app-site-association` — only the sections
 * this project's enabled features actually need (deepLinks → applinks; faceIdSignIn or
 * socialSignIn → webcredentials — both rely on the same Shared Web Credentials
 * relationship, faceIdSignIn for WKWebView's Keychain autofill, socialSignIn for
 * ASWebAuthenticationSession's https callback, see
 * apps/shell/src/auth/socialSignIn.ts and entitlements.ts's webcredentialsDomains).
 * `teamId` is Mobilio's own team id for Ad Hoc (every client is signed under our
 * account today); becomes the client's own team id once a client can sign under their
 * own Apple Developer account instead — see Фаза 2 spec / STATUS.md.
 */
export function buildAasaDocument(config: ProjectConfig, teamId: string): AasaDocument {
  const appId = `${teamId}.${config.bundleId}`;
  const doc: AasaDocument = {};
  if (config.features.deepLinks) {
    doc.applinks = { details: [{ appIDs: [appId], components: [{ '/': '/*' }] }] };
  }
  if (config.features.faceIdSignIn.enabled || config.features.socialSignIn.enabled) {
    doc.webcredentials = { apps: [appId] };
  }
  return doc;
}

function hasAppId(details: unknown, appId: string): boolean {
  if (!Array.isArray(details)) return false;
  return details.some(
    (entry) => entry && typeof entry === 'object' && Array.isArray((entry as { appIDs?: unknown }).appIDs) &&
      ((entry as { appIDs: unknown[] }).appIDs).includes(appId),
  );
}

const WELL_KNOWN_PATH = '/.well-known/apple-app-site-association';

/**
 * Fetches the client's own AASA file (via safeFetch, same SSRF protection as site
 * analysis) and checks it actually grants this app's appID the sections its enabled
 * features need. Returns a status, never throws — every failure mode (unreachable,
 * not JSON, present-but-missing-our-appID) is a `reason`, for the editor to show, not an
 * exception a caller has to catch.
 */
export async function checkClientAasa(config: ProjectConfig, teamId: string): Promise<AasaCheckStatus> {
  const expected = buildAasaDocument(config, teamId);
  const checkedAt = new Date().toISOString();

  if (!expected.applinks && !expected.webcredentials) {
    return { ok: true, checkedAt, expected };
  }

  const domain = config.allowedDomains[0];
  if (!domain) {
    return { ok: false, checkedAt, reason: 'NO_DOMAIN', expected };
  }

  let body: Buffer;
  try {
    const result = await safeFetch(`https://${domain}${WELL_KNOWN_PATH}`, {
      maxBodyBytes: 256 * 1024,
      ...getSafeFetchTestOverrides(),
    });
    if (result.status < 200 || result.status >= 300) {
      return { ok: false, checkedAt, reason: 'UNREACHABLE', expected };
    }
    body = result.body;
  } catch {
    // Unreachable host, SSRF-rejected address, timeout, too many redirects — every
    // safeFetch failure mode reads the same to the editor: "we couldn't confirm it".
    return { ok: false, checkedAt, reason: 'UNREACHABLE', expected };
  }

  let actual: unknown;
  try {
    actual = JSON.parse(body.toString('utf8'));
  } catch {
    return { ok: false, checkedAt, reason: 'INVALID_JSON', expected };
  }

  const appId = `${teamId}.${config.bundleId}`;
  const actualRecord = actual && typeof actual === 'object' ? (actual as Record<string, unknown>) : {};

  if (expected.applinks) {
    const details = (actualRecord.applinks as { details?: unknown } | undefined)?.details;
    if (!hasAppId(details, appId)) {
      return { ok: false, checkedAt, reason: 'MISSING_APPLINKS', expected };
    }
  }

  if (expected.webcredentials) {
    const apps = (actualRecord.webcredentials as { apps?: unknown } | undefined)?.apps;
    if (!Array.isArray(apps) || !apps.includes(appId)) {
      return { ok: false, checkedAt, reason: 'MISSING_WEBCREDENTIALS', expected };
    }
  }

  return { ok: true, checkedAt, expected };
}
