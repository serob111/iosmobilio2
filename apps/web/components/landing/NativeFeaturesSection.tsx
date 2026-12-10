"use client";

import { useTranslations } from "next-intl";
import { NATIVE_FEATURES, type NativeFeatureId } from "@mobilio/config";
import { StatusBadge } from "@/components/ui/StatusBadge";

const ICON_PATHS: Record<NativeFeatureId, string[]> = {
  faceIdLock: ["M7 3H5a2 2 0 0 0-2 2v2", "M17 3h2a2 2 0 0 1 2 2v2", "M7 21H5a2 2 0 0 1-2-2v-2", "M17 21h2a2 2 0 0 0 2-2v-2", "M8 12s1.5-2 4-2 4 2 4 2-1.5 2-4 2-4-2-4-2Z"],
  faceIdSignIn: ["M12 3a5 5 0 0 0-5 5v3", "M7 11h10v10H7Z", "M12 15v2"],
  quickActions: ["m13 2-9 12h7l-1 8 10-12h-7Z"],
  socialSignIn: ["M10 17l5-5-5-5", "M15 12H3", "M15 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"],
  push: ["M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9", "M10 21h4"],
  scanner: ["M4 7V4h3", "M17 4h3v3", "M20 17v3h-3", "M7 20H4v-3", "M7 12h10"],
  cameraUploads: ["M4 7h3l2-3h6l2 3h3v12H4Z", "M12 11a3 3 0 1 0 0 .01"],
  location: ["M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z", "M12 10a2 2 0 1 0 0 .01"],
  ratingPrompt: ["m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2-4.5-4.4 6.2-.9Z"],
  analytics: ["M5 20V10", "M12 20V4", "M19 20v-7", "M3 20h18"],
  inAppPurchases: ["M4 7h16l-1.5 12h-13Z", "M8 7a4 4 0 0 1 8 0"],
  ads: ["M3 11v2l12 4V7Z", "M7 15l1 5h4l-1-4", "M18 9l3-2", "M18 15l3 2"],
};

export function FeatureIcon({ id }: { id: NativeFeatureId }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICON_PATHS[id].map((path) => <path key={path} d={path} />)}
    </svg>
  );
}

export function NativeFeaturesSection() {
  const t = useTranslations("landing.nativeFeatures");

  return (
    <section className="bg-white">
      <div className="mx-auto flex w-full max-w-[1240px] flex-col gap-9 px-5 py-16 sm:px-8 lg:gap-12 lg:py-24">
        <div className="flex flex-col gap-3 lg:max-w-[820px]">
          <h2 className="font-[family-name:var(--font-unbounded)] text-[28px] font-extrabold leading-[1.1] tracking-[-0.03em] lg:text-[48px] lg:leading-[1.08]">{t("title")}</h2>
          <p className="max-w-[700px] text-base leading-relaxed text-slate lg:text-lg">{t("subtitle")}</p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {NATIVE_FEATURES.map((feature) => (
            <article key={feature.id} className="flex min-h-[174px] flex-col gap-3 rounded-[22px] border-[1.5px] border-line bg-mist-soft p-5">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-lilac text-violet"><FeatureIcon id={feature.id} /></span>
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[17px] font-bold leading-tight">{t(`items.${feature.id}.name`)}</h3>
                  {feature.status === "soon" ? <StatusBadge status="draft">{t("soon")}</StatusBadge> : null}
                </div>
                {t(`items.${feature.id}.description`) ? <p className="text-sm leading-relaxed text-slate">{t(`items.${feature.id}.description`)}</p> : null}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
