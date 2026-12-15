import { describe, expect, it, vi } from 'vitest';

const initMock = vi.hoisted(() => vi.fn());
vi.mock('@sentry/react-native', () => ({ init: initMock }));

const { scrubUrl, scrubSentryEvent, initSentry } = await import('../../src/lib/sentry');

describe('scrubUrl', () => {
  it('strips the query string', () => {
    expect(scrubUrl('https://client.test/search?q=secret&token=abc')).toBe('https://client.test/search');
  });

  it('strips the fragment', () => {
    expect(scrubUrl('https://client.test/page#section')).toBe('https://client.test/page');
  });

  it('leaves a url with neither query nor fragment unchanged', () => {
    expect(scrubUrl('https://client.test/page')).toBe('https://client.test/page');
  });

  it('returns the original string unchanged when it does not parse as a URL', () => {
    expect(scrubUrl('not a url')).toBe('not a url');
  });
});

describe('scrubSentryEvent', () => {
  it('strips the user field entirely', () => {
    const event = { type: undefined, user: { id: '1', email: 'a@b.com' } };
    const result = scrubSentryEvent(event, {});
    expect(result?.user).toBeUndefined();
  });

  it('strips cookies and query_string from request, and scrubs its url', () => {
    const event = {
      type: undefined,
      request: {
        url: 'https://client.test/checkout?token=secret',
        cookies: { session: 'abc' },
        query_string: 'token=secret',
        method: 'GET',
      },
    };
    const result = scrubSentryEvent(event, {});
    expect(result?.request).toEqual({ url: 'https://client.test/checkout', method: 'GET' });
  });

  it('strips cookie data and scrubs urls from breadcrumbs', () => {
    const event = {
      type: undefined,
      breadcrumbs: [
        { category: 'navigation', data: { url: 'https://client.test/page?x=1', cookie: 'a=b' } },
        { category: 'other' },
      ],
    };
    const result = scrubSentryEvent(event, {});
    expect(result?.breadcrumbs).toEqual([
      { category: 'navigation', data: { url: 'https://client.test/page' } },
      { category: 'other' },
    ]);
  });

  it('leaves a request with no url untouched beyond stripping cookies', () => {
    const event = { type: undefined, request: { cookies: { session: 'abc' }, method: 'POST' } };
    const result = scrubSentryEvent(event, {});
    expect(result?.request).toEqual({ method: 'POST' });
  });

  it('strips cookie data from a breadcrumb that has no url field', () => {
    const event = {
      type: undefined,
      breadcrumbs: [{ category: 'console', data: { cookie: 'a=b', level: 'info' } }],
    };
    const result = scrubSentryEvent(event, {});
    expect(result?.breadcrumbs).toEqual([{ category: 'console', data: { level: 'info' } }]);
  });

  it('passes through an event with none of these fields unchanged', () => {
    const event = { type: undefined, message: 'boom' };
    const result = scrubSentryEvent(event, {});
    expect(result).toEqual({ message: 'boom' });
  });
});

describe('initSentry', () => {
  it('does not call Sentry.init when no DSN is configured', async () => {
    initMock.mockClear();
    initSentry(undefined);
    expect(initMock).not.toHaveBeenCalled();
  });

  it('calls Sentry.init with the DSN, sendDefaultPii false, and the scrubbing beforeSend', () => {
    initMock.mockClear();
    initSentry('https://example@o0.ingest.sentry.io/0');
    expect(initMock).toHaveBeenCalledTimes(1);
    const options = initMock.mock.calls[0][0];
    expect(options.dsn).toBe('https://example@o0.ingest.sentry.io/0');
    expect(options.sendDefaultPii).toBe(false);
    expect(options.beforeSend).toBe(scrubSentryEvent);
  });
});
