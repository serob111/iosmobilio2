import { InternalServerErrorException } from '@nestjs/common';
import { DEFAULT_FEATURES, type ProjectConfig } from '@mobilio/config';
import { AasaService } from './aasa.service.js';
import type { AasaCheckCacheService } from './aasa-check-cache.js';
import type { AasaCheckStatus } from './aasa.js';

const config: ProjectConfig = {
  id: 'p1',
  name: 'Test',
  slug: 'test',
  bundleId: 'am.mobilio.test',
  source: { type: 'url', url: 'https://client.test' },
  theme: { primary: '#2563EB', background: '#FFFFFF', statusBar: 'dark' },
  tabs: [{ title: 'Home', icon: 'home', path: '/' }],
  features: { ...DEFAULT_FEATURES, deepLinks: true },
  allowedDomains: ['client.test'],
  trial: true,
};

function fakeCache(overrides: Partial<Record<keyof AasaCheckCacheService, ReturnType<typeof vi.fn>>> = {}) {
  return { get: vi.fn().mockResolvedValue(null), set: vi.fn().mockResolvedValue(undefined), ...overrides } as unknown as AasaCheckCacheService;
}

describe('AasaService', () => {
  const originalTeamId = process.env.APPLE_TEAM_ID;
  afterEach(() => {
    process.env.APPLE_TEAM_ID = originalTeamId;
  });

  describe('buildDocument', () => {
    it('throws a clear 500 when APPLE_TEAM_ID is not configured', () => {
      delete process.env.APPLE_TEAM_ID;
      const service = new AasaService(fakeCache());
      expect(() => service.buildDocument(config)).toThrow(InternalServerErrorException);
    });

    it('builds the document once APPLE_TEAM_ID is set', () => {
      process.env.APPLE_TEAM_ID = 'ABCDE12345';
      const service = new AasaService(fakeCache());
      expect(service.buildDocument(config)).toEqual({
        applinks: { details: [{ appIDs: ['ABCDE12345.am.mobilio.test'], components: [{ '/': '/*' }] }] },
      });
    });
  });

  describe('checkStatus', () => {
    beforeEach(() => {
      process.env.APPLE_TEAM_ID = 'ABCDE12345';
    });

    it('returns the cached status without re-checking when refresh is false', async () => {
      const cached: AasaCheckStatus = { ok: true, checkedAt: '2026-01-01T00:00:00.000Z', expected: {} };
      const cache = fakeCache({ get: vi.fn().mockResolvedValue(cached) });
      const service = new AasaService(cache);

      const result = await service.checkStatus('p1', config, false);

      expect(result).toBe(cached);
      expect(cache.set).not.toHaveBeenCalled();
    });

    it('bypasses the cache read when refresh is true, and writes the fresh result', async () => {
      const cache = fakeCache();
      const service = new AasaService(cache);

      // No live network needed to observe the cache bypass itself — a NO_DOMAIN config
      // short-circuits checkClientAasa before any fetch, which is enough to exercise
      // the service's own refresh/caching wiring without needing MSW here too.
      const noDomainConfig = { ...config, allowedDomains: [] };
      const result = await service.checkStatus('p1', noDomainConfig, true);

      expect(cache.get).not.toHaveBeenCalled();
      expect(result).toMatchObject({ ok: false, reason: 'NO_DOMAIN' });
      expect(cache.set).toHaveBeenCalledWith('p1', result);
    });
  });
});
