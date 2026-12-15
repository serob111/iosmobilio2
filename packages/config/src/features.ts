import { z } from 'zod';

/**
 * The one canonical list of "native feature" identifiers — reused by both
 * ProjectConfigSchema's `features` object (schema.ts, below) and the pricing/features
 * catalog (plans.ts's `NATIVE_FEATURES`). Those two used to maintain independent id
 * unions that had already drifted (`cameraPhotos`/`pushNotifications`/a single
 * `faceId` in the catalog vs. `cameraUploads`/`push`/`faceIdLock`+`faceIdSignIn` in
 * the config schema) — test/features-catalog-sync.test.ts asserts they can't drift
 * apart again. `inAppPurchases`/`ads` are catalog-only (status `soon`, no shipped
 * config field yet — see [[2026-11-30-shell-base-native-features-list]]) and are
 * deliberately not part of this list.
 */
export const NATIVE_FEATURE_IDS = [
  'faceIdLock',
  'faceIdSignIn',
  'socialSignIn',
  'scanner',
  'cameraUploads',
  'location',
  'ratingPrompt',
  'quickActions',
  'analytics',
  'push',
] as const;

export type NativeFeatureId = (typeof NATIVE_FEATURE_IDS)[number];

/**
 * Shown to the user the first time iOS asks to use a sensitive capability
 * (NSFaceIDUsageDescription/NSCameraUsageDescription/NSPhotoLibraryUsageDescription/
 * NSLocationWhenInUseUsageDescription) — repack (packages/repacker) writes these into
 * the signed .app's Info.plist/InfoPlist.strings only for features the client actually
 * enabled, see entitlements.ts/info-plist.ts. English is the fallback for any other
 * device language, matching the shell's own i18n convention (src/i18n/index.ts).
 */
export const UsageTextSchema = z.object({
  en: z.string().min(1),
  ru: z.string().min(1),
});
export type UsageText = z.infer<typeof UsageTextSchema>;

export const FaceIdLockFeatureSchema = z
  .object({
    enabled: z.boolean().default(false),
    onLaunch: z.boolean().default(true),
    /** null = only on launch, never after returning from background. */
    afterBackgroundMinutes: z.number().int().min(0).nullable().default(null),
    usageText: UsageTextSchema.default({
      en: 'Unlock the app with Face ID.',
      ru: 'Разблокируйте приложение с помощью Face ID.',
    }),
  })
  .default({});
export type FaceIdLockFeature = z.infer<typeof FaceIdLockFeatureSchema>;

export const FaceIdSignInFeatureSchema = z
  .object({
    enabled: z.boolean().default(false),
    usageText: UsageTextSchema.default({
      en: 'Sign in faster with Face ID.',
      ru: 'Войдите быстрее с помощью Face ID.',
    }),
  })
  .default({});
export type FaceIdSignInFeature = z.infer<typeof FaceIdSignInFeatureSchema>;

export const SocialSignInProviderSchema = z.enum(['google', 'apple', 'facebook']);
export type SocialSignInProvider = z.infer<typeof SocialSignInProviderSchema>;

/**
 * Every client site has its own OAuth return address — these are the popular ones,
 * so a project starts with something that works for most sites without the owner
 * having to know ASWebAuthenticationSession internals. `extractCallbackTarget`
 * (apps/shell/src/auth/socialSignIn.ts) only accepts an https-callback whose path is
 * in this list, in addition to the existing allowedDomains host check — narrows the
 * callback to a path the project owner actually expects, not just any path on their
 * domain.
 */
export const DEFAULT_SOCIAL_SIGN_IN_CALLBACK_PATHS = [
  '/auth/callback',
  '/auth/google/callback',
  '/accounts/google/login/callback/',
  '/oauth/callback',
  '/callback',
] as const;

export const SocialSignInFeatureSchema = z
  .object({
    enabled: z.boolean().default(false),
    providers: z.array(SocialSignInProviderSchema).max(3).default([]),
    callbackPaths: z
      .array(z.string().min(1).startsWith('/', 'callbackPaths: путь должен начинаться с /'))
      .min(1, 'callbackPaths: должен быть указан хотя бы один путь')
      .default([...DEFAULT_SOCIAL_SIGN_IN_CALLBACK_PATHS]),
    // ASWebAuthenticationSession.prefersEphemeralWebBrowserSession — on by default so a
    // provider sign-in inside the native session doesn't read/write Safari's shared
    // cookies/Keychain-backed autofill across unrelated client apps; a project can opt
    // out if it wants the session to share state with Safari (e.g. to reuse an
    // already-signed-in Google account on the device).
    preferEphemeralSession: z.boolean().default(true),
  })
  .default({});
export type SocialSignInFeature = z.infer<typeof SocialSignInFeatureSchema>;

export const ScannerFeatureSchema = z
  .object({
    enabled: z.boolean().default(false),
    placement: z.enum(['tab', 'button']).default('button'),
    /** Must contain the literal "{code}" placeholder when present — e.g. "/search?q={code}". Omitted = non-URL codes are ignored. */
    codeUrlTemplate: z
      .string()
      .refine((value) => value.includes('{code}'), 'codeUrlTemplate must contain the {code} placeholder')
      .optional(),
    usageText: UsageTextSchema.default({
      en: 'Allow camera access to scan codes.',
      ru: 'Разрешите доступ к камере для сканирования кодов.',
    }),
  })
  .default({});
export type ScannerFeature = z.infer<typeof ScannerFeatureSchema>;

export const CameraUploadsFeatureSchema = z
  .object({
    enabled: z.boolean().default(false),
    usageText: UsageTextSchema.default({
      en: 'Allow camera and photo access to upload images.',
      ru: 'Разрешите доступ к камере и фото для загрузки изображений.',
    }),
  })
  .default({});
export type CameraUploadsFeature = z.infer<typeof CameraUploadsFeatureSchema>;

export const LocationFeatureSchema = z
  .object({
    enabled: z.boolean().default(false),
    usageText: UsageTextSchema.default({
      en: 'Allow location access to show relevant content near you.',
      ru: 'Разрешите доступ к геолокации, чтобы показывать актуальный контент рядом с вами.',
    }),
  })
  .default({});
export type LocationFeature = z.infer<typeof LocationFeatureSchema>;

export const RatingPromptFeatureSchema = z
  .object({
    enabled: z.boolean().default(false),
    afterLaunches: z.number().int().min(1).default(5),
    afterDays: z.number().int().min(0).default(3),
  })
  .default({});
export type RatingPromptFeature = z.infer<typeof RatingPromptFeatureSchema>;

export const QuickActionItemSchema = z.object({
  title: z.string().min(1).max(30),
  url: z.string().url(),
  icon: z.string().min(1),
});
export type QuickActionItem = z.infer<typeof QuickActionItemSchema>;

export const QuickActionsFeatureSchema = z
  .object({
    enabled: z.boolean().default(false),
    items: z.array(QuickActionItemSchema).max(4).default([]),
  })
  .default({});
export type QuickActionsFeature = z.infer<typeof QuickActionsFeatureSchema>;

export const AnalyticsFeatureSchema = z
  .object({
    enabled: z.boolean().default(false),
  })
  .default({});
export type AnalyticsFeature = z.infer<typeof AnalyticsFeatureSchema>;
