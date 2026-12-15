import { describe, expect, it } from 'vitest';
import { NATIVE_FEATURE_IDS, NATIVE_FEATURES, parseProjectConfig, type ProjectConfigInput } from '../src';

const MINIMAL_CONFIG: ProjectConfigInput = {
  id: 'p_abc123',
  name: 'My Shop',
  slug: 'my-shop',
  bundleId: 'am.mobilio.trial.myshop',
  source: { type: 'url', url: 'https://example.com' },
  theme: { primary: '#2563EB', background: '#FFFFFF', statusBar: 'dark' },
  tabs: [{ title: 'Home', icon: 'home', path: '/' }],
  trial: true,
};

describe('native feature ids stay in sync between ProjectConfigSchema and the plans.ts catalog', () => {
  it('every NATIVE_FEATURE_IDS entry appears in NATIVE_FEATURES regardless of release status', () => {
    const catalogIds = NATIVE_FEATURES.map((f) => f.id);
    expect(new Set(catalogIds)).toEqual(new Set([...NATIVE_FEATURE_IDS, 'inAppPurchases', 'ads']));
    expect(catalogIds).toHaveLength(NATIVE_FEATURE_IDS.length + 2);
  });

  it('NATIVE_FEATURES has no "available" entry outside NATIVE_FEATURE_IDS', () => {
    const canonical = new Set<string>(NATIVE_FEATURE_IDS);
    const strayAvailable = NATIVE_FEATURES.filter((f) => f.status === 'available' && !canonical.has(f.id));
    expect(strayAvailable).toEqual([]);
  });

  it('ProjectConfigSchema.features has a key for every NATIVE_FEATURE_IDS entry', () => {
    const result = parseProjectConfig(MINIMAL_CONFIG);
    expect(result.success).toBe(true);
    if (!result.success) return;
    const featureKeys = new Set(Object.keys(result.data.features));
    for (const id of NATIVE_FEATURE_IDS) {
      expect(featureKeys.has(id)).toBe(true);
    }
  });

  it('every native feature defaults to disabled', () => {
    const result = parseProjectConfig(MINIMAL_CONFIG);
    expect(result.success).toBe(true);
    if (!result.success) return;
    const { features } = result.data;
    expect(features.faceIdLock.enabled).toBe(false);
    expect(features.faceIdSignIn.enabled).toBe(false);
    expect(features.socialSignIn.enabled).toBe(false);
    expect(features.scanner.enabled).toBe(false);
    expect(features.cameraUploads.enabled).toBe(false);
    expect(features.location.enabled).toBe(false);
    expect(features.ratingPrompt.enabled).toBe(false);
    expect(features.quickActions.enabled).toBe(false);
    expect(features.analytics.enabled).toBe(false);
    expect(features.push).toBe(false);
  });

  it('permission-bearing features default to a non-empty en/ru usage text', () => {
    const result = parseProjectConfig(MINIMAL_CONFIG);
    expect(result.success).toBe(true);
    if (!result.success) return;
    const { features } = result.data;
    for (const usage of [features.faceIdLock.usageText, features.faceIdSignIn.usageText, features.scanner.usageText, features.cameraUploads.usageText, features.location.usageText]) {
      expect(usage.en.length).toBeGreaterThan(0);
      expect(usage.ru.length).toBeGreaterThan(0);
    }
  });
});
