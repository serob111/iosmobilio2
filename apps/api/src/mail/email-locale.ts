import type { Request } from 'express';

export type EmailLocale = 'en' | 'ru';

export const DEFAULT_EMAIL_LOCALE: EmailLocale = 'en';

export function resolveEmailLocale(value: unknown): EmailLocale {
  return value === 'ru' ? 'ru' : DEFAULT_EMAIL_LOCALE;
}

function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;

  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1 || part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return undefined;
    }
  }

  return undefined;
}

/** Email language follows the locale explicitly selected on the site. Browser language
 * headers are deliberately ignored, so a first visit always receives English mail. */
export function emailLocaleFromRequest(request: Request): EmailLocale {
  return resolveEmailLocale(readCookie(request.headers.cookie, 'NEXT_LOCALE'));
}
