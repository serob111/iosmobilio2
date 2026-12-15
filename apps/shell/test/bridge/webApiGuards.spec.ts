import { describe, expect, it } from 'vitest';
import { DEFAULT_FEATURES } from '@mobilio/config';
import { buildWebApiGuardJs } from '../../src/bridge/webApiGuards';

describe('buildWebApiGuardJs', () => {
  it('returns an empty string when both features are enabled — no guard needed', () => {
    const js = buildWebApiGuardJs({
      cameraUploads: { ...DEFAULT_FEATURES.cameraUploads, enabled: true },
      location: { ...DEFAULT_FEATURES.location, enabled: true },
    });
    expect(js).toBe('');
  });

  it('blocks file inputs when cameraUploads is disabled', () => {
    const js = buildWebApiGuardJs({
      cameraUploads: { ...DEFAULT_FEATURES.cameraUploads, enabled: false },
      location: { ...DEFAULT_FEATURES.location, enabled: true },
    });
    expect(js).toContain("=== 'file'");
    expect(js).not.toContain('navigator.geolocation');
  });

  it('stubs out navigator.geolocation when location is disabled', () => {
    const js = buildWebApiGuardJs({
      cameraUploads: { ...DEFAULT_FEATURES.cameraUploads, enabled: true },
      location: { ...DEFAULT_FEATURES.location, enabled: false },
    });
    expect(js).toContain('navigator.geolocation');
    expect(js).toContain('PERMISSION_DENIED');
    expect(js).not.toContain("=== 'file'");
  });

  it('includes both guards when both features are disabled', () => {
    const js = buildWebApiGuardJs({
      cameraUploads: { ...DEFAULT_FEATURES.cameraUploads, enabled: false },
      location: { ...DEFAULT_FEATURES.location, enabled: false },
    });
    expect(js).toContain("=== 'file'");
    expect(js).toContain('navigator.geolocation');
  });

  it('wraps everything in an IIFE', () => {
    const js = buildWebApiGuardJs({
      cameraUploads: { ...DEFAULT_FEATURES.cameraUploads, enabled: false },
      location: { ...DEFAULT_FEATURES.location, enabled: true },
    });
    expect(js.trim().startsWith('(function () {')).toBe(true);
    expect(js.trim().endsWith('})();')).toBe(true);
  });
});
