import type { NativeFeatureId as CanonicalNativeFeatureId } from './features';

/** The only source for plan prices, feature order and feature availability. */
export type PlanId = 'preview' | 'testOnIphone' | 'launch' | 'growth' | 'agency';
export type BillingPeriod = 'monthly' | 'yearly';
export type FeatureStatus = 'available' | 'soon';

export type PlanFeatureId =
  | 'unlimitedPreviews' | 'sharePreviewLink' | 'mobilioPreviewApp' | 'editAppearance'
  | 'twoIphones' | 'customIdentity' | 'unlimitedRebuilds' | 'noAppleAccount' | 'testCredit'
  | 'onePublishedApp' | 'guidedPublishing' | 'broadcastPush' | 'faceIdLock' | 'deviceTools'
  | 'ratingAndQuickActions' | 'appAnalytics' | 'appleReviewHelp'
  | 'everythingStarter' | 'faceIdSignIn' | 'socialSignIn' | 'behaviorPush' | 'personalPush'
  | 'inAppPurchases' | 'ads' | 'fiveTeammates' | 'prioritySupport'
  | 'tenPublishedApps' | 'everythingPro' | 'clientAppleAccounts' | 'unbrandedPreviews' | 'unlimitedTeammates';

/**
 * `CanonicalNativeFeatureId` (features.ts's `NATIVE_FEATURE_IDS`) is the single source
 * of truth shared with `ProjectConfigSchema.features` — `inAppPurchases`/`ads` are
 * catalog-only extras (status `soon`, no shipped config field yet). Kept in sync by
 * test/features-catalog-sync.test.ts.
 */
export type NativeFeatureId = CanonicalNativeFeatureId | 'inAppPurchases' | 'ads';

export interface Feature<Id extends string = string> { id: Id; status: FeatureStatus; }
export interface PlanPrice { monthly: number | null; yearly: number | null; once: number | null; }
export interface Plan {
  id: PlanId;
  price: PlanPrice;
  features: readonly Feature<PlanFeatureId>[];
  mostPopular?: boolean;
  publishedAppLimit: number;
}

const available = <Id extends string>(id: Id): Feature<Id> => ({ id, status: 'available' });
const soon = <Id extends string>(id: Id): Feature<Id> => ({ id, status: 'soon' });

export const PLANS: Record<PlanId, Plan> = {
  preview: {
    id: 'preview', price: { monthly: 0, yearly: 0, once: null }, publishedAppLimit: 0,
    features: [available('unlimitedPreviews'), available('sharePreviewLink'), available('mobilioPreviewApp'), available('editAppearance')],
  },
  testOnIphone: {
    id: 'testOnIphone', price: { monthly: null, yearly: null, once: 29 }, publishedAppLimit: 0,
    features: [available('twoIphones'), available('customIdentity'), available('unlimitedRebuilds'), available('noAppleAccount'), available('testCredit')],
  },
  launch: {
    id: 'launch', price: { monthly: 29, yearly: 199, once: null }, mostPopular: true, publishedAppLimit: 1,
    features: [available('onePublishedApp'), available('guidedPublishing'), available('broadcastPush'), available('faceIdLock'), available('deviceTools'), available('ratingAndQuickActions'), available('appAnalytics'), available('appleReviewHelp')],
  },
  growth: {
    id: 'growth', price: { monthly: 69, yearly: 590, once: null }, publishedAppLimit: 1,
    features: [available('everythingStarter'), available('faceIdSignIn'), available('socialSignIn'), available('behaviorPush'), available('personalPush'), soon('inAppPurchases'), soon('ads'), available('fiveTeammates'), available('prioritySupport')],
  },
  agency: {
    id: 'agency', price: { monthly: 199, yearly: 1990, once: null }, publishedAppLimit: 10,
    features: [available('tenPublishedApps'), available('everythingPro'), available('clientAppleAccounts'), available('unbrandedPreviews'), available('unlimitedTeammates')],
  },
};

export const NATIVE_FEATURES: readonly Feature<NativeFeatureId>[] = [
  available('faceIdLock'), available('faceIdSignIn'), available('socialSignIn'), available('scanner'),
  available('cameraUploads'), available('location'), available('ratingPrompt'), available('quickActions'),
  available('analytics'), available('push'),
  soon('inAppPurchases'), soon('ads'),
];

export const DONE_FOR_YOU_PUBLISHING_PRICE_USD = 299;
export const APPLE_DEVELOPER_PROGRAM_PRICE_USD = 99;

export function planPriceForPeriod(plan: Plan, period: BillingPeriod): number | null {
  if (plan.price.once !== null) return plan.price.once;
  return period === 'yearly' ? plan.price.yearly : plan.price.monthly;
}

export function yearlySavingsPercent(plan: Plan): number {
  if (plan.price.monthly === null || plan.price.yearly === null || plan.price.monthly === 0) return 0;
  return Math.round((1 - plan.price.yearly / (plan.price.monthly * 12)) * 100);
}

export const MAX_YEARLY_SAVINGS_PERCENT = Math.max(...Object.values(PLANS).map(yearlySavingsPercent));
export const PLAN_ORDER: PlanId[] = ['preview', 'testOnIphone', 'launch', 'growth', 'agency'];
