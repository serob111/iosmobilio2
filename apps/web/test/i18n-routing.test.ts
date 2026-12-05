import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import middleware from '../middleware';
import { routing } from '../i18n/routing';

describe('locale routing', () => {
  it('keeps English as the unprefixed default and disables locale detection', () => {
    expect(routing.defaultLocale).toBe('en');
    expect(routing.localePrefix).toBe('as-needed');
    expect(routing.localeDetection).toBe(false);
  });

  it('does not redirect a Russian Accept-Language request for / to /ru', () => {
    const response = middleware(
      new NextRequest('http://localhost/', { headers: { 'accept-language': 'ru-RU,ru;q=0.9' } }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('location') ?? '').not.toContain('/ru');
    expect(response.headers.get('x-middleware-rewrite') ?? '').not.toContain('/ru');
  });

  it('keeps a directly requested /ru route in Russian', () => {
    const response = middleware(new NextRequest('http://localhost/ru'));

    expect(response.status).toBe(200);
    expect(response.headers.get('location') ?? '').not.toBe('http://localhost/');
  });
});
