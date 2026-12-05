import type { Request } from 'express';
import { emailLocaleFromRequest, resolveEmailLocale } from './email-locale.js';

function request(headers: Record<string, string>): Request {
  return { headers } as unknown as Request;
}

describe('email locale', () => {
  it('defaults to English and ignores Accept-Language', () => {
    expect(emailLocaleFromRequest(request({ 'accept-language': 'ru-RU,ru;q=0.9' }))).toBe('en');
    expect(resolveEmailLocale(undefined)).toBe('en');
    expect(resolveEmailLocale('de')).toBe('en');
  });

  it('uses the locale explicitly saved by the site switcher', () => {
    expect(emailLocaleFromRequest(request({ cookie: 'session=abc; NEXT_LOCALE=ru' }))).toBe('ru');
    expect(resolveEmailLocale('ru')).toBe('ru');
  });
});
