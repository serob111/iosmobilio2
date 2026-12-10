import { z } from 'zod';
import {
  AnalyticsFeatureSchema,
  CameraUploadsFeatureSchema,
  FaceIdLockFeatureSchema,
  FaceIdSignInFeatureSchema,
  LocationFeatureSchema,
  QuickActionsFeatureSchema,
  RatingPromptFeatureSchema,
  ScannerFeatureSchema,
  SocialSignInFeatureSchema,
} from './features';

const hexColor = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'Цвет должен быть в формате #RRGGBB');

const bundleIdPattern = /^[a-z0-9]+(\.[a-z0-9]+)+$/;

const UrlSourceSchema = z.object({
  type: z.literal('url'),
  url: z.string().url('Укажите корректный адрес сайта'),
});

const HtmlSourceSchema = z.object({
  type: z.literal('html'),
  entry: z.string().min(1, 'Укажите имя файла входной страницы (например, index.html)'),
});

const ThemeSchema = z.object({
  primary: hexColor,
  background: hexColor,
  statusBar: z.enum(['dark', 'light'], {
    errorMap: () => ({ message: 'statusBar должен быть "dark" или "light"' }),
  }),
});

const TabSchema = z
  .object({
    title: z.string().min(1, 'У вкладки должно быть название'),
    icon: z.string().min(1, 'У вкладки должна быть иконка'),
    path: z.string().min(1).optional(),
    native: z.literal('contacts').optional(),
  })
  .refine((tab) => Boolean(tab.path) !== Boolean(tab.native), {
    message: 'У вкладки должно быть указано ровно одно из полей: path или native',
  });

const OnboardingSlideSchema = z.object({
  title: z.string().min(1, 'У слайда онбординга должен быть заголовок'),
  text: z.string().min(1, 'У слайда онбординга должен быть текст'),
});

const NativeScreensSchema = z
  .object({
    launch: z.object({ showName: z.boolean() }).optional(),
    offline: z.object({ message: z.string().min(1).max(500) }).optional(),
    onboarding: z
      .object({
        enabled: z.boolean(),
        slides: z.array(OnboardingSlideSchema).default([]),
      })
      .optional(),
    contacts: z
      .object({
        phone: z.string().optional(),
        address: z.string().optional(),
        mapUrl: z.string().optional(),
      })
      .optional(),
  })
  .optional();

export const FeaturesSchema = z
  .object({
    offline: z.boolean().default(true),
    share: z.boolean().default(true),
    deepLinks: z.boolean().default(false),
    pullToRefresh: z.boolean().default(true),
    // Gates the shell's own expo-notifications registration (apps/shell/app/_layout.tsx)
    // — the native module and its Info.plist/entitlements capability ship in every
    // build regardless (app.config.ts's plugin list is the same for every client), only
    // the JS-side registration call is conditional. Additive and defaulted, so existing
    // stored configs (written before this field existed) keep parsing — no
    // CONFIG_SCHEMA_VERSION bump needed.
    push: z.boolean().default(false),
    // The native-feature toggles below are all additive + defaulted (same reasoning as
    // `push` above) — every one of NATIVE_FEATURE_IDS (features.ts) has a key here,
    // kept in sync with the pricing/features catalog (plans.ts) by
    // test/features-catalog-sync.test.ts.
    faceIdLock: FaceIdLockFeatureSchema,
    faceIdSignIn: FaceIdSignInFeatureSchema,
    socialSignIn: SocialSignInFeatureSchema,
    scanner: ScannerFeatureSchema,
    cameraUploads: CameraUploadsFeatureSchema,
    location: LocationFeatureSchema,
    ratingPrompt: RatingPromptFeatureSchema,
    quickActions: QuickActionsFeatureSchema,
    analytics: AnalyticsFeatureSchema,
  })
  .default({});

export const ProjectConfigSchema = z
  .object({
    id: z.string().min(1, 'Отсутствует идентификатор проекта'),
    name: z.string().min(1, 'Укажите название приложения').max(50, 'Название слишком длинное'),
    slug: z
      .string()
      .regex(/^[a-z0-9-]+$/, 'slug может содержать только латинские буквы в нижнем регистре, цифры и дефис'),
    bundleId: z
      .string()
      .regex(bundleIdPattern, 'bundleId должен быть в формате com.example.name'),
    source: z.discriminatedUnion('type', [UrlSourceSchema, HtmlSourceSchema]),
    theme: ThemeSchema,
    tabs: z
      .array(TabSchema)
      .min(1, 'Должна быть хотя бы одна вкладка')
      .max(5, 'Не может быть больше 5 вкладок'),
    nativeScreens: NativeScreensSchema,
    features: FeaturesSchema,
    allowedDomains: z.array(z.string().min(1)).default([]),
    privacyPolicyUrl: z.string().url('Укажите корректную ссылку на политику конфиденциальности').optional(),
    trial: z.boolean(),
  })
  .strict();

export type ProjectConfig = z.infer<typeof ProjectConfigSchema>;
export type ProjectConfigInput = z.input<typeof ProjectConfigSchema>;
export type ProjectConfigFeatures = ProjectConfig['features'];

/**
 * Every feature toggle at its default (all native features disabled, `offline`/`share`/
 * `pullToRefresh` on, `deepLinks`/`push` off) — the single reusable value for any fixture
 * or demo config that wants "a fully-shaped features object with nothing special
 * enabled" instead of hand-maintaining every key as new features are added.
 */
export const DEFAULT_FEATURES: ProjectConfigFeatures = FeaturesSchema.parse(undefined);

/**
 * Written alongside every stored `ProjectConfig` (see packages/db's `projects.config_version`
 * and apps/api's ProjectsService) — bump this when ProjectConfigSchema's shape changes in a
 * way existing rows won't satisfy, so a migration script knows which rows predate it.
 */
export const CONFIG_SCHEMA_VERSION = 1;
