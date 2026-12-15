import * as Sentry from '@sentry/react-native';

// Derived from Sentry.init's own options type, rather than imported from '@sentry/core'
// directly — @sentry/react-native bundles its own (slightly different) nested copy of
// @sentry/core, so a type imported from the top-level package can mismatch the one
// Sentry.init actually expects. Going through the options type itself guarantees
// whatever beforeSend is assigned to below type-checks against it exactly.
type SentryInitOptions = NonNullable<Parameters<typeof Sentry.init>[0]>;
type SentryBeforeSend = NonNullable<SentryInitOptions['beforeSend']>;
type ErrorEvent = Parameters<SentryBeforeSend>[0];
type EventHint = Parameters<SentryBeforeSend>[1];

/** Query string and fragment can carry tokens/PII (a magic-link, an OAuth code, a search term the
 * client's own user typed) — strip both before anything reaches Sentry, keep only host+path. */
export function scrubUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return url;
  }
}

function scrubRequest(request: NonNullable<ErrorEvent['request']>): NonNullable<ErrorEvent['request']> {
  const { cookies: _cookies, query_string: _queryString, ...rest } = request;
  return { ...rest, url: rest.url ? scrubUrl(rest.url) : rest.url };
}

/**
 * This is a generic repacked-per-client shell, not a single client's own app — an event
 * must never carry a specific client's URLs with their query strings (tokens, search
 * terms their end users typed), cookies, or any other content from the site a build is
 * currently showing. Breadcrumbs are the other place a raw client URL tends to leak (the
 * WebView's own navigation events) — scrubbed the same way as the top-level request.
 */
export function scrubSentryEvent(event: ErrorEvent, _hint: EventHint): ErrorEvent | null {
  const scrubbed: ErrorEvent = { ...event };
  delete scrubbed.user;

  if (scrubbed.request) {
    scrubbed.request = scrubRequest(scrubbed.request);
  }

  if (scrubbed.breadcrumbs) {
    scrubbed.breadcrumbs = scrubbed.breadcrumbs.map((crumb) => {
      if (!crumb.data) return crumb;
      const { cookie: _cookie, cookies: _cookies, ...restData } = crumb.data as Record<string, unknown>;
      const url = typeof restData.url === 'string' ? scrubUrl(restData.url) : undefined;
      return { ...crumb, data: url ? { ...restData, url } : restData };
    });
  }

  return scrubbed;
}

/**
 * `dsn` is read from EXPO_PUBLIC_SENTRY_DSN (baked in at base-shell build time, same as
 * every other EXPO_PUBLIC_* value — see apps/shell/src/lib/env.ts) — undefined in any
 * build/dev run where it isn't configured yet, which is a no-op, not an error (same
 * lazy-not-boot-validated posture as AasaService's APPLE_TEAM_ID).
 */
export function initSentry(dsn: string | undefined): void {
  if (!dsn) return;
  Sentry.init({
    dsn,
    sendDefaultPii: false,
    beforeSend: scrubSentryEvent,
  });
}
