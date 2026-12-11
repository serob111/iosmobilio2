"use client";

import { useTranslations } from "next-intl";
import type { ProjectConfig } from "@mobilio/config";
import { AppleAppSiteAssociation } from "./AppleAppSiteAssociation";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { Textarea } from "@/components/ui/Textarea";
import { ToggleRow } from "@/components/ui/ToggleRow";

export function AppearanceEditor({ config, onChange, iconUrl, uploading, onUpload, errors }: {
  errors: Record<string, string>;
  config: ProjectConfig;
  onChange: (config: ProjectConfig) => void;
  iconUrl: string;
  uploading: boolean;
  onUpload: (event: React.ChangeEvent<HTMLInputElement>) => void;
}) {
  const t = useTranslations("editor");
  const screens = config.nativeScreens ?? {};
  const onboarding = screens.onboarding ?? { enabled: false, slides: [] };
  const setScreens = (patch: Partial<NonNullable<ProjectConfig["nativeScreens"]>>) => onChange({ ...config, nativeScreens: { ...screens, ...patch } });
  const setSlides = (slides: typeof onboarding.slides) => setScreens({ onboarding: { ...onboarding, slides } });
  return <div className="space-y-5">
    <Panel className="space-y-4 p-5 sm:p-7">
      <h2 className="text-lg font-bold">{t("appIcon")}</h2>
      <div className="flex flex-wrap items-center gap-5">
        {/* eslint-disable-next-line @next/next/no-img-element -- authenticated project icon */}
        <img src={iconUrl} alt="" crossOrigin="use-credentials" className="h-24 w-24 rounded-[24px] object-cover" />
        <div className="min-w-0 flex-1 basis-48 rounded-[22px] border border-dashed border-line p-4">
          <Field label={uploading ? t("uploadingIcon") : t("replaceIcon")} hint={t("iconHint")}><Input type="file" accept="image/png,image/jpeg" disabled={uploading} onChange={onUpload} className="h-auto w-full min-w-0 border-0 px-0 py-3 text-sm" /></Field>
        </div>
      </div>
    </Panel>
    <Panel className="space-y-4 p-5 sm:p-7">
      <h2 className="text-lg font-bold">{t("launchScreen")}</h2>
      <Field label={t("backgroundColor")} error={errors["theme.background"]}><Input type="color" value={config.theme.background} onChange={(e) => onChange({ ...config, theme: { ...config.theme, background: e.target.value } })} className="w-20 p-1" /></Field>
      <ToggleRow label={t("showName")} checked={screens.launch?.showName ?? true} onChange={(e) => setScreens({ launch: { showName: e.target.checked } })} />
    </Panel>
    <Panel className="space-y-4 p-5 sm:p-7">
      <ToggleRow label={t("welcomeScreens")} checked={onboarding.enabled} onChange={(e) => setScreens({ onboarding: { ...onboarding, enabled: e.target.checked } })} />
      {onboarding.enabled ? <>
        {onboarding.slides.map((slide, index) => <fieldset key={index} className="min-w-0 space-y-3 rounded-2xl bg-mist-soft p-4">
          <legend className="px-2 text-sm font-semibold text-violet">{index + 1}</legend>
          <Field label={t("welcomeTitle")} error={errors["nativeScreens.onboarding.slides." + index + ".title"]}><Input className="w-full min-w-0" value={slide.title} onChange={(e) => setSlides(onboarding.slides.map((item, i) => i === index ? { ...item, title: e.target.value } : item))} /></Field>
          <Field label={t("welcomeText")} error={errors["nativeScreens.onboarding.slides." + index + ".text"]}><Textarea className="w-full min-w-0" value={slide.text} onChange={(e) => setSlides(onboarding.slides.map((item, i) => i === index ? { ...item, text: e.target.value } : item))} /></Field>
          <Button size="sm" variant="ghost" onClick={() => setSlides(onboarding.slides.filter((_, i) => i !== index))}>{t("removeScreen")}</Button>
        </fieldset>)}
        <Button variant="secondary" className="h-auto min-h-12 w-full py-3" disabled={onboarding.slides.length >= 3} onClick={() => setSlides([...onboarding.slides, { title: t("defaultWelcomeTitle"), text: t("defaultWelcomeText") }])}>{t("addScreen")}</Button>
      </> : null}
    </Panel>
    <Panel className="space-y-4 p-5 sm:p-7">
      <ToggleRow label={t("featureOffline")} checked={config.features.offline} onChange={(e) => onChange({ ...config, features: { ...config.features, offline: e.target.checked } })} />
      {config.features.offline ? <Field label={t("offlineMessage")} error={errors["nativeScreens.offline.message"]}><Textarea className="w-full min-w-0" maxLength={500} value={screens.offline?.message ?? t("defaultOfflineMessage")} onChange={(e) => setScreens({ offline: { message: e.target.value } })} /></Field> : null}
    </Panel>
    <Panel className="space-y-4 p-5 sm:p-7">
      <h2 className="text-lg font-bold">{t("domainsTitle")}</h2><p className="text-sm text-slate">{t("domainsHint")}</p>
      {config.allowedDomains.map((domain, index) => <div key={index} className="flex min-w-0 items-end gap-2">
        <div className="min-w-0 flex-1"><Field label={t("domain")} error={errors["allowedDomains." + index]}><Input className="w-full min-w-0" value={domain} onChange={(e) => onChange({ ...config, allowedDomains: config.allowedDomains.map((item, i) => i === index ? e.target.value : item) })} /></Field></div>
        <Button size="sm" variant="ghost" onClick={() => onChange({ ...config, allowedDomains: config.allowedDomains.filter((_, i) => i !== index) })}>{t("removeDomain")}</Button>
      </div>)}
      <Button size="sm" variant="secondary" onClick={() => onChange({ ...config, allowedDomains: [...config.allowedDomains, ""] })}>{t("addDomain")}</Button>
      <ToggleRow label={t("featureShare")} checked={config.features.share} onChange={(e) => onChange({ ...config, features: { ...config.features, share: e.target.checked } })} />
      <ToggleRow label={t("featurePullToRefresh")} checked={config.features.pullToRefresh} onChange={(e) => onChange({ ...config, features: { ...config.features, pullToRefresh: e.target.checked } })} />
      <ToggleRow label={t("featureDeepLinks")} checked={config.features.deepLinks} onChange={(e) => onChange({ ...config, features: { ...config.features, deepLinks: e.target.checked } })} />
      {config.features.deepLinks ? <AppleAppSiteAssociation bundleId={config.bundleId} allowedDomains={config.allowedDomains} /> : null}
    </Panel>
  </div>;
}
