import { describe, expect, it, vi, beforeEach } from 'vitest';

const mockPushLog = vi.hoisted(() => vi.fn());
vi.mock('../../../src/lib/debugLog', () => ({ pushLog: mockPushLog }));

type FakeFile = { exists: boolean; text: () => Promise<string> };
const fakeFiles = vi.hoisted(() => new Map<string, FakeFile>());
vi.mock('expo-file-system', () => ({
  Paths: { bundle: 'fake-bundle-root' },
  File: class {
    key: string;
    constructor(...segments: unknown[]) {
      this.key = segments.join('/');
    }
    get exists() {
      return fakeFiles.get(this.key)?.exists ?? false;
    }
    text() {
      const file = fakeFiles.get(this.key);
      if (!file) throw new Error(`no fake file registered for ${this.key}`);
      return file.text();
    }
  },
}));

const { BundledConfigSource } = await import('../../../src/config/sources/BundledConfigSource');

const CONFIG_KEY = 'fake-bundle-root/mobilio/config.json';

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

describe('BundledConfigSource', () => {
  beforeEach(() => {
    fakeFiles.clear();
    mockPushLog.mockClear();
  });

  it('loads a valid mobilio/config.json from the app bundle', async () => {
    fakeFiles.set(CONFIG_KEY, { exists: true, text: async () => JSON.stringify(VALID_CONFIG) });
    const result = await new BundledConfigSource().load();
    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.config.id).toBe('p1');
    }
  });

  it('resolves "missing" when mobilio/config.json does not exist', async () => {
    const result = await new BundledConfigSource().load();
    expect(result.status).toBe('missing');
    expect(mockPushLog).toHaveBeenCalledWith('warn', 'config', 'No bundled mobilio/config.json found');
  });

  it('resolves "invalid" for unparseable JSON', async () => {
    fakeFiles.set(CONFIG_KEY, { exists: true, text: async () => '{not valid json' });
    const result = await new BundledConfigSource().load();
    expect(result.status).toBe('invalid');
  });

  it('resolves "invalid" for well-formed JSON that fails schema validation', async () => {
    fakeFiles.set(CONFIG_KEY, { exists: true, text: async () => JSON.stringify({ ...VALID_CONFIG, tabs: [] }) });
    const result = await new BundledConfigSource().load();
    expect(result.status).toBe('invalid');
    if (result.status === 'invalid') {
      expect(result.errors.length).toBeGreaterThan(0);
    }
  });
});
