import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ProjectConfig } from '@mobilio/config';
import type { InfoPlistDict } from './info-plist.js';

/**
 * Every OS permission-prompt string this package ever writes/removes in Info.plist —
 * the full, fixed set repack owns. Adding a new one requires updating
 * resolvePermissionStrings below, not just this list.
 */
export const MANAGED_PERMISSION_KEYS = [
  'NSFaceIDUsageDescription',
  'NSCameraUsageDescription',
  'NSPhotoLibraryUsageDescription',
  'NSLocationWhenInUseUsageDescription',
] as const;
export type ManagedPermissionKey = (typeof MANAGED_PERMISSION_KEYS)[number];

export type LocalizedPermissionStrings = Partial<Record<ManagedPermissionKey, { en: string; ru: string }>>;

/**
 * Maps this project's enabled features to the OS permission-prompt strings the
 * resulting .app needs — only for features actually enabled, so a disabled feature's
 * key is absent here and gets deleted from Info.plist (applyPermissionStrings below),
 * never left over from the base .ipa.
 *
 * Two pairs of features share one Info.plist key, since iOS allows only one string per
 * key: NSFaceIDUsageDescription (faceIdLock or faceIdSignIn) and NSCameraUsageDescription
 * (cameraUploads or scanner, since scanning also uses the camera). When both features in
 * a pair are enabled, the first-listed one's usageText wins — documented here, not left
 * to whichever happened to run last.
 */
export function resolvePermissionStrings(features: ProjectConfig['features']): LocalizedPermissionStrings {
  const result: LocalizedPermissionStrings = {};

  if (features.faceIdLock.enabled) {
    result.NSFaceIDUsageDescription = features.faceIdLock.usageText;
  } else if (features.faceIdSignIn.enabled) {
    result.NSFaceIDUsageDescription = features.faceIdSignIn.usageText;
  }

  if (features.cameraUploads.enabled) {
    result.NSCameraUsageDescription = features.cameraUploads.usageText;
  } else if (features.scanner.enabled) {
    result.NSCameraUsageDescription = features.scanner.usageText;
  }

  if (features.cameraUploads.enabled) {
    result.NSPhotoLibraryUsageDescription = features.cameraUploads.usageText;
  }

  if (features.location.enabled) {
    result.NSLocationWhenInUseUsageDescription = features.location.usageText;
  }

  return result;
}

/** Sets Info.plist's own (English-fallback) value for every active key, deletes every inactive one. */
export function applyPermissionStrings(plist: InfoPlistDict, strings: LocalizedPermissionStrings): InfoPlistDict {
  const next: InfoPlistDict = { ...plist };
  for (const key of MANAGED_PERMISSION_KEYS) {
    const entry = strings[key];
    if (entry) {
      next[key] = entry.en;
    } else {
      delete next[key];
    }
  }
  return next;
}

function escapeStringsValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** The classic `"Key" = "Value";` InfoPlist.strings format iOS reads per-.lproj — undefined when there's nothing to localize (no active key) so the caller removes any leftover file instead of writing an empty one. */
export function buildInfoPlistStrings(strings: LocalizedPermissionStrings, locale: 'en' | 'ru'): string | undefined {
  const activeKeys = MANAGED_PERMISSION_KEYS.filter((key) => strings[key]);
  if (activeKeys.length === 0) return undefined;
  return activeKeys.map((key) => `"${key}" = "${escapeStringsValue(strings[key]![locale])}";`).join('\n') + '\n';
}

/**
 * Writes (or removes) en.lproj/ru.lproj's InfoPlist.strings inside appDir — always both
 * locales together, since a feature's localized text always ships with both en and ru
 * (features.ts's UsageTextSchema requires both). Removes a locale's file entirely when
 * no key is active, rather than leaving a stale or empty one from a previous build of
 * the same base.
 */
export async function writePermissionLocalizations(appDir: string, strings: LocalizedPermissionStrings): Promise<void> {
  for (const locale of ['en', 'ru'] as const) {
    const dir = join(appDir, `${locale}.lproj`);
    const filePath = join(dir, 'InfoPlist.strings');
    const content = buildInfoPlistStrings(strings, locale);
    if (content) {
      await mkdir(dir, { recursive: true });
      await writeFile(filePath, content, 'utf8');
    } else {
      await rm(filePath, { force: true });
    }
  }
}

/**
 * Bare client domains (no "applinks:"/"webcredentials:" prefix) for each
 * associated-domains service this project's enabled features need.
 *
 * `socialSignIn` also needs `webcredentials:`, not just `faceIdSignIn` — its https
 * callback (`ASWebAuthenticationSession.Callback.https`, apps/shell's
 * src/auth/socialSignIn.ts via expo-web-browser's `preferUniversalLinks`) is validated
 * by Apple against the very same Shared Web Credentials relationship
 * (app's `webcredentials:` entitlement + the client site's own AASA `webcredentials`
 * section) that faceIdSignIn's Face ID autofill uses — there is no separate
 * associated-domains service type for it. A project can enable socialSignIn without
 * faceIdSignIn, so this can't just key off faceIdSignIn alone.
 */
export function resolveAssociatedDomains(config: ProjectConfig): { applinksDomains: string[]; webcredentialsDomains: string[] } {
  const needsWebcredentials = config.features.faceIdSignIn.enabled || config.features.socialSignIn.enabled;
  return {
    applinksDomains: config.features.deepLinks ? config.allowedDomains : [],
    webcredentialsDomains: needsWebcredentials ? config.allowedDomains : [],
  };
}
