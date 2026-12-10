import { describe, expect, it } from 'vitest';
import { DEFAULT_FEATURES, type ProjectConfig } from '@mobilio/config';
import { StaticConfigSource } from '../../../src/config/sources/StaticConfigSource';

const CONFIG: ProjectConfig = {
  id: 'p1',
  name: 'Test',
  slug: 'test',
  bundleId: 'am.mobilio.t.p1',
  source: { type: 'url', url: 'https://example.com' },
  theme: { primary: '#2563EB', background: '#FFFFFF', statusBar: 'dark' },
  tabs: [{ title: 'Home', icon: 'home', path: '/' }],
  features: DEFAULT_FEATURES,
  allowedDomains: [],
  trial: true,
};

describe('StaticConfigSource', () => {
  it('always resolves "ok" with exactly the config it was constructed with', async () => {
    const source = new StaticConfigSource(CONFIG);
    const result = await source.load();
    expect(result).toEqual({ status: 'ok', config: CONFIG });
  });

  it('returns the same reference on every call, not a copy', async () => {
    const source = new StaticConfigSource(CONFIG);
    const first = await source.load();
    const second = await source.load();
    expect(first).toStrictEqual(second);
    if (first.status === 'ok' && second.status === 'ok') {
      expect(first.config).toBe(second.config);
    }
  });
});
