import type { ProjectConfig } from '@mobilio/config';

export type ScannedCodeAction =
  | { type: 'in-app'; url: string }
  | { type: 'safari'; url: string }
  | { type: 'ignored' };

function isAllowedDomain(hostname: string, allowedDomains: readonly string[]): boolean {
  return allowedDomains.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
}

/**
 * A scanned code is either a URL (open in-app when it's one of this project's own
 * domains, otherwise Safari — same host policy as WebViewScreen's own external-link
 * handling) or arbitrary scanned data (a product SKU, a plain string, ...). For the
 * latter, `codeUrlTemplate` (e.g. "/search?q={code}") turns it into an in-app URL on
 * this project's own site; with no template configured, a non-URL code is ignored —
 * there's nowhere sensible to send it.
 */
export function resolveScannedCode(code: string, config: ProjectConfig): ScannedCodeAction {
  let parsed: URL | null = null;
  try {
    parsed = new URL(code);
  } catch {
    parsed = null;
  }

  if (parsed && (parsed.protocol === 'https:' || parsed.protocol === 'http:')) {
    return isAllowedDomain(parsed.hostname, config.allowedDomains)
      ? { type: 'in-app', url: code }
      : { type: 'safari', url: code };
  }

  const template = config.features.scanner.codeUrlTemplate;
  if (!template || config.source.type !== 'url') {
    return { type: 'ignored' };
  }

  try {
    const path = template.replace('{code}', encodeURIComponent(code));
    const url = new URL(path, config.source.url).toString();
    return { type: 'in-app', url };
  } catch {
    return { type: 'ignored' };
  }
}
