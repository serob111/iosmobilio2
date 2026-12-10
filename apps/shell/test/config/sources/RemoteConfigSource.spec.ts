import { describe, expect, it, vi, beforeEach } from 'vitest';

const mockPushLog = vi.hoisted(() => vi.fn());
vi.mock('../../../src/lib/debugLog', () => ({ pushLog: mockPushLog }));

const { RemoteConfigSource } = await import('../../../src/config/sources/RemoteConfigSource');

const VALID_CONFIG = {
  id: 'p1',
  name: 'Test Shop',
  slug: 'test-shop',
  bundleId: 'am.mobilio.t.p1',
  source: { type: 'url', url: 'https://example.com' },
  theme: { primary: '#2563EB', background: '#FFFFFF', statusBar: 'dark' },
  tabs: [{ title: 'Home', icon: 'home', path: '/' }],
  allowedDomains: ['example.com'],
  trial: true,
};

describe('RemoteConfigSource', () => {
  beforeEach(() => {
    mockPushLog.mockClear();
  });

  it('calls the injected fetch function with its own capability slug', async () => {
    const fetchRemoteConfig = vi.fn().mockResolvedValue(VALID_CONFIG);
    const source = new RemoteConfigSource('demo-slug', fetchRemoteConfig);
    await source.load();
    expect(fetchRemoteConfig).toHaveBeenCalledWith('demo-slug');
  });

  it('resolves "ok" with the parsed config when the fetch returns a valid config', async () => {
    const fetchRemoteConfig = vi.fn().mockResolvedValue(VALID_CONFIG);
    const source = new RemoteConfigSource('demo-slug', fetchRemoteConfig);
    const result = await source.load();
    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.config.id).toBe('p1');
    }
  });

  it('resolves "invalid" with errors when the fetched data fails schema validation', async () => {
    const fetchRemoteConfig = vi.fn().mockResolvedValue({ ...VALID_CONFIG, tabs: [] });
    const source = new RemoteConfigSource('demo-slug', fetchRemoteConfig);
    const result = await source.load();
    expect(result.status).toBe('invalid');
    if (result.status === 'invalid') {
      expect(result.errors.length).toBeGreaterThan(0);
    }
    expect(mockPushLog).toHaveBeenCalledWith('error', 'config', 'Remote config failed validation', expect.any(Array));
  });

  it('resolves "missing" when the fetch itself throws (network error, 404, ...)', async () => {
    const fetchRemoteConfig = vi.fn().mockRejectedValue(new Error('network down'));
    const source = new RemoteConfigSource('demo-slug', fetchRemoteConfig);
    const result = await source.load();
    expect(result.status).toBe('missing');
    expect(mockPushLog).toHaveBeenCalledWith('error', 'config', 'Failed to fetch remote config', expect.stringContaining('network down'));
  });
});
