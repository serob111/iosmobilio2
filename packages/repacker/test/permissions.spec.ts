import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_FEATURES, type ProjectConfig, type ProjectConfigFeatures } from '@mobilio/config';
import {
  applyPermissionStrings,
  buildInfoPlistStrings,
  resolveAssociatedDomains,
  resolvePermissionStrings,
  writePermissionLocalizations,
} from '../src/permissions';
import type { InfoPlistDict } from '../src/info-plist';

function featuresWith(overrides: Partial<ProjectConfigFeatures>): ProjectConfigFeatures {
  return { ...DEFAULT_FEATURES, ...overrides };
}

const FACE_ID_LOCK_ON = { faceIdLock: { ...DEFAULT_FEATURES.faceIdLock, enabled: true } };
const FACE_ID_SIGNIN_ON = { faceIdSignIn: { ...DEFAULT_FEATURES.faceIdSignIn, enabled: true } };
const SOCIAL_SIGNIN_ON = { socialSignIn: { ...DEFAULT_FEATURES.socialSignIn, enabled: true, providers: ['google' as const] } };
const CAMERA_UPLOADS_ON = { cameraUploads: { ...DEFAULT_FEATURES.cameraUploads, enabled: true } };
const SCANNER_ON = { scanner: { ...DEFAULT_FEATURES.scanner, enabled: true } };
const LOCATION_ON = { location: { ...DEFAULT_FEATURES.location, enabled: true } };

describe('resolvePermissionStrings', () => {
  it('returns no keys when every permission-bearing feature is disabled', () => {
    expect(resolvePermissionStrings(DEFAULT_FEATURES)).toEqual({});
  });

  it('every one of the four managed keys can be resolved independently', () => {
    expect(resolvePermissionStrings(featuresWith(FACE_ID_LOCK_ON))).toHaveProperty('NSFaceIDUsageDescription');
    expect(resolvePermissionStrings(featuresWith(FACE_ID_SIGNIN_ON))).toHaveProperty('NSFaceIDUsageDescription');
    expect(resolvePermissionStrings(featuresWith(CAMERA_UPLOADS_ON))).toMatchObject({
      NSCameraUsageDescription: expect.any(Object),
      NSPhotoLibraryUsageDescription: expect.any(Object),
    });
    expect(resolvePermissionStrings(featuresWith(SCANNER_ON))).toEqual({
      NSCameraUsageDescription: DEFAULT_FEATURES.scanner.usageText,
    });
    expect(resolvePermissionStrings(featuresWith(LOCATION_ON))).toEqual({
      NSLocationWhenInUseUsageDescription: DEFAULT_FEATURES.location.usageText,
    });
  });

  it('cameraUploads does not turn on NSPhotoLibraryUsageDescription via scanner alone', () => {
    const result = resolvePermissionStrings(featuresWith(SCANNER_ON));
    expect(result.NSPhotoLibraryUsageDescription).toBeUndefined();
  });

  it('prefers faceIdLock\'s usageText over faceIdSignIn\'s when both are enabled', () => {
    const features = featuresWith({
      faceIdLock: { ...DEFAULT_FEATURES.faceIdLock, enabled: true, usageText: { en: 'lock-en', ru: 'lock-ru' } },
      faceIdSignIn: { ...DEFAULT_FEATURES.faceIdSignIn, enabled: true, usageText: { en: 'signin-en', ru: 'signin-ru' } },
    });
    expect(resolvePermissionStrings(features).NSFaceIDUsageDescription).toEqual({ en: 'lock-en', ru: 'lock-ru' });
  });

  it('prefers cameraUploads\' usageText over scanner\'s when both are enabled', () => {
    const features = featuresWith({
      cameraUploads: { ...DEFAULT_FEATURES.cameraUploads, enabled: true, usageText: { en: 'camera-en', ru: 'camera-ru' } },
      scanner: { ...DEFAULT_FEATURES.scanner, enabled: true, usageText: { en: 'scanner-en', ru: 'scanner-ru' } },
    });
    expect(resolvePermissionStrings(features).NSCameraUsageDescription).toEqual({ en: 'camera-en', ru: 'camera-ru' });
  });

  it('resolves all four keys at once when every permission-bearing feature is enabled', () => {
    const features = featuresWith({ ...FACE_ID_LOCK_ON, ...CAMERA_UPLOADS_ON, ...SCANNER_ON, ...LOCATION_ON });
    const result = resolvePermissionStrings(features);
    expect(Object.keys(result).sort()).toEqual([
      'NSCameraUsageDescription',
      'NSFaceIDUsageDescription',
      'NSLocationWhenInUseUsageDescription',
      'NSPhotoLibraryUsageDescription',
    ]);
  });
});

describe('applyPermissionStrings', () => {
  it('sets the English text for every active key and leaves unrelated plist keys untouched', () => {
    const base: InfoPlistDict = { CFBundleIdentifier: 'am.mobilio.t.cafe' };
    const next = applyPermissionStrings(base, { NSLocationWhenInUseUsageDescription: { en: 'loc-en', ru: 'loc-ru' } });
    expect(next.NSLocationWhenInUseUsageDescription).toBe('loc-en');
    expect(next.CFBundleIdentifier).toBe('am.mobilio.t.cafe');
  });

  it('deletes every managed key that is not active, even if the base .ipa already had it', () => {
    const base: InfoPlistDict = {
      NSFaceIDUsageDescription: 'stale',
      NSCameraUsageDescription: 'stale',
      NSPhotoLibraryUsageDescription: 'stale',
      NSLocationWhenInUseUsageDescription: 'stale',
    };
    const next = applyPermissionStrings(base, {});
    expect(next).toEqual({});
  });
});

describe('buildInfoPlistStrings', () => {
  it('returns undefined for a locale with nothing to localize', () => {
    expect(buildInfoPlistStrings({}, 'en')).toBeUndefined();
    expect(buildInfoPlistStrings({}, 'ru')).toBeUndefined();
  });

  it('writes one "Key" = "Value"; line per active key, in MANAGED_PERMISSION_KEYS order', () => {
    const content = buildInfoPlistStrings(
      {
        NSLocationWhenInUseUsageDescription: { en: 'loc-en', ru: 'loc-ru' },
        NSFaceIDUsageDescription: { en: 'face-en', ru: 'face-ru' },
      },
      'en',
    );
    expect(content).toBe('"NSFaceIDUsageDescription" = "face-en";\n"NSLocationWhenInUseUsageDescription" = "loc-en";\n');
  });

  it('escapes embedded quotes and backslashes', () => {
    const content = buildInfoPlistStrings({ NSCameraUsageDescription: { en: 'Say "hi" \\ bye', ru: 'ru' } }, 'en');
    expect(content).toBe('"NSCameraUsageDescription" = "Say \\"hi\\" \\\\ bye";\n');
  });
});

describe('writePermissionLocalizations', () => {
  let dir: string;

  const cleanup = () => rmSync(dir, { recursive: true, force: true });

  it('writes both en.lproj and ru.lproj InfoPlist.strings when at least one key is active', async () => {
    dir = mkdtempSync(join(tmpdir(), 'repacker-permissions-'));
    try {
      await writePermissionLocalizations(dir, { NSCameraUsageDescription: { en: 'cam-en', ru: 'cam-ru' } });
      expect(readFileSync(join(dir, 'en.lproj', 'InfoPlist.strings'), 'utf8')).toContain('cam-en');
      expect(readFileSync(join(dir, 'ru.lproj', 'InfoPlist.strings'), 'utf8')).toContain('cam-ru');
    } finally {
      cleanup();
    }
  });

  it('removes a previously-written InfoPlist.strings file when nothing is active anymore', async () => {
    dir = mkdtempSync(join(tmpdir(), 'repacker-permissions-'));
    try {
      await writePermissionLocalizations(dir, { NSCameraUsageDescription: { en: 'cam-en', ru: 'cam-ru' } });
      await writePermissionLocalizations(dir, {});
      expect(existsSync(join(dir, 'en.lproj', 'InfoPlist.strings'))).toBe(false);
      expect(existsSync(join(dir, 'ru.lproj', 'InfoPlist.strings'))).toBe(false);
    } finally {
      cleanup();
    }
  });
});

describe('resolveAssociatedDomains', () => {
  function configWith(overrides: Partial<ProjectConfigFeatures>): ProjectConfig {
    return {
      id: 'p1',
      name: 'Cafe',
      slug: 'cafe',
      bundleId: 'am.mobilio.t.cafe',
      source: { type: 'url', url: 'https://cafe-mobilio.example' },
      theme: { primary: '#2563EB', background: '#FFFFFF', statusBar: 'dark' },
      tabs: [{ title: 'Home', icon: 'home', path: '/' }],
      features: featuresWith(overrides),
      allowedDomains: ['cafe-mobilio.example'],
      trial: true,
    };
  }

  it('includes no domains when neither deepLinks nor faceIdSignIn is enabled', () => {
    expect(resolveAssociatedDomains(configWith({}))).toEqual({ applinksDomains: [], webcredentialsDomains: [] });
  });

  it('includes only applinks domains when only deepLinks is enabled', () => {
    expect(resolveAssociatedDomains(configWith({ deepLinks: true }))).toEqual({
      applinksDomains: ['cafe-mobilio.example'],
      webcredentialsDomains: [],
    });
  });

  it('includes only webcredentials domains when only faceIdSignIn is enabled', () => {
    expect(resolveAssociatedDomains(configWith(FACE_ID_SIGNIN_ON))).toEqual({
      applinksDomains: [],
      webcredentialsDomains: ['cafe-mobilio.example'],
    });
  });

  it('includes both when deepLinks and faceIdSignIn are both enabled', () => {
    expect(resolveAssociatedDomains(configWith({ deepLinks: true, ...FACE_ID_SIGNIN_ON }))).toEqual({
      applinksDomains: ['cafe-mobilio.example'],
      webcredentialsDomains: ['cafe-mobilio.example'],
    });
  });

  it('includes webcredentials domains when only socialSignIn is enabled, even without faceIdSignIn', () => {
    expect(resolveAssociatedDomains(configWith(SOCIAL_SIGNIN_ON))).toEqual({
      applinksDomains: [],
      webcredentialsDomains: ['cafe-mobilio.example'],
    });
  });

  it('does not double up webcredentials domains when both faceIdSignIn and socialSignIn are enabled', () => {
    expect(resolveAssociatedDomains(configWith({ ...FACE_ID_SIGNIN_ON, ...SOCIAL_SIGNIN_ON }))).toEqual({
      applinksDomains: [],
      webcredentialsDomains: ['cafe-mobilio.example'],
    });
  });
});
