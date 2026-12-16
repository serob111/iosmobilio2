"use client";

import { useTranslations } from "next-intl";
import { NATIVE_FEATURE_IDS, NATIVE_FEATURES, PLANS, type ProjectConfig, type UsageText, type SocialSignInProvider } from "@mobilio/config";
import { FeatureIcon } from "@/components/landing/NativeFeaturesSection";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { ToggleRow } from "@/components/ui/ToggleRow";
import { StatusBadge } from "@/components/ui/StatusBadge";

type Features = ProjectConfig["features"];
type Id = typeof NATIVE_FEATURE_IDS[number];
type Props = { features: Features; onChange: (features: Features) => void; errors: Record<string, string> };

export function NativeFeaturesEditor({ features, onChange, errors }: Props) {
  const t = useTranslations("editor");
  const catalog = useTranslations("landing.nativeFeatures");
  const pricing = useTranslations("pricing");
  const ids = [...NATIVE_FEATURE_IDS, ...NATIVE_FEATURES.filter((f) => !NATIVE_FEATURE_IDS.some((id) => id === f.id)).map((f) => f.id)];
  function patch<K extends Exclude<Id, "push">>(id: K, value: Partial<Features[K]>) {
    onChange({ ...features, [id]: { ...features[id], ...value } });
  }
  const error = (id: string, field: string) => errors["features." + id + "." + field];
  function number(id: "faceIdLock" | "ratingPrompt", key: string, value: number, min: number, update: (value: number) => void) {
    return <Field label={t("featureSettings." + key)} error={error(id, key)}><Input type="number" className="w-full min-w-0" min={min} step={1} value={Number.isNaN(value) ? "" : value} onChange={(e) => update(e.target.valueAsNumber)} /></Field>;
  }
  function moveAction(index: number, direction: number) {
    const items = [...features.quickActions.items];
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    [items[index], items[target]] = [items[target]!, items[index]!];
    patch("quickActions", { items });
  }
  return <div className="grid min-w-0 gap-4 xl:grid-cols-2">
    {ids.map((id) => {
      const meta = NATIVE_FEATURES.find((f) => f.id === id)!;
      const supported = NATIVE_FEATURE_IDS.some((key) => key === id);
      const value = supported ? features[id as Id] : undefined;
      const usageText = typeof value === "object" && "usageText" in value ? (value as { usageText: UsageText }).usageText : undefined;
      const enabled = typeof value === "boolean" ? value : value?.enabled ?? false;
      const pro = PLANS.growth.features.some((feature) => feature.id === id);
      return <article key={id} className={"min-w-0 space-y-3 rounded-[24px] border-[1.5px] p-5 " + (meta.status === "soon" ? "border-line bg-mist-soft text-slate" : enabled ? "border-violet bg-white" : "border-line bg-white")}>
        <div className="flex items-center justify-between gap-2">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-lilac text-violet"><FeatureIcon id={id} /></span>
          <span className="rounded-pill bg-mist px-3 py-1 text-xs font-semibold text-slate">{pricing((pro ? "growth" : "launch") + ".name")}</span>
        </div>
        <ToggleRow label={<span className="text-base font-bold">{catalog("items." + id + ".name")}</span>} checked={enabled} disabled={!supported || meta.status === "soon"} onChange={(e) => id === "push" ? onChange({ ...features, push: e.target.checked }) : patch(id as Exclude<Id, "push">, { enabled: e.target.checked })} />
        <p className="text-sm leading-relaxed text-slate">{catalog("items." + id + ".description")}</p>
        {meta.status === "soon" ? <StatusBadge status="draft">{catalog("soon")}</StatusBadge> : null}
        {meta.status !== "soon" && (enabled || Object.keys(errors).some((path) => path.startsWith("features." + id + "."))) ? <div className="space-y-4 border-t border-line pt-4">
          {id === "faceIdLock" ? <>
            <ToggleRow label={t("featureSettings.onLaunch")} checked={features.faceIdLock.onLaunch} onChange={(e) => patch("faceIdLock", { onLaunch: e.target.checked })} />
            <ToggleRow label={t("featureSettings.afterBackground")} checked={features.faceIdLock.afterBackgroundMinutes !== null} onChange={(e) => patch("faceIdLock", { afterBackgroundMinutes: e.target.checked ? 5 : null })} />
            {features.faceIdLock.afterBackgroundMinutes !== null ? number("faceIdLock", "afterBackgroundMinutes", features.faceIdLock.afterBackgroundMinutes, 0, (n) => patch("faceIdLock", { afterBackgroundMinutes: n })) : null}
          </> : null}
          {id === "faceIdSignIn" ? <p className="text-sm text-slate">{t("featureSettings.faceIdSignInHint")}</p> : null}
          {id === "socialSignIn" ? <fieldset className="min-w-0 space-y-2">
            <legend className="text-sm font-semibold">{t("featureSettings.providers")}</legend>
            {(["google", "apple", "facebook"] as SocialSignInProvider[]).map((provider) => <ToggleRow key={provider} label={t("featureSettings." + provider)} checked={features.socialSignIn.providers.includes(provider)} onChange={(e) => patch("socialSignIn", { providers: e.target.checked ? [...features.socialSignIn.providers, provider] : features.socialSignIn.providers.filter((p) => p !== provider) })} />)}
            {features.socialSignIn.providers.some((p) => p !== "apple") && !features.socialSignIn.providers.includes("apple") ? <p role="alert" className="rounded-xl bg-warning-bg p-3 text-sm text-ink">{t("featureSettings.appleWarning")}</p> : null}
            {error(id, "providers") ? <p role="alert" className="text-sm text-danger">{error(id, "providers")}</p> : null}
          </fieldset> : null}
          {id === "scanner" ? <>
            <Field label={t("featureSettings.placement")} error={error(id, "placement")}><Select className="w-full min-w-0" value={features.scanner.placement} onChange={(e) => patch("scanner", { placement: e.target.value as "tab" | "button" })}><option value="tab">{t("featureSettings.tab")}</option><option value="button">{t("featureSettings.button")}</option></Select></Field>
            <Field label={t("featureSettings.codeUrlTemplate")} hint={t("featureSettings.codeUrlHint", { code: "{code}" })} error={error(id, "codeUrlTemplate")}><Input className="w-full min-w-0" value={features.scanner.codeUrlTemplate ?? ""} onChange={(e) => patch("scanner", { codeUrlTemplate: e.target.value || undefined })} /></Field>
          </> : null}
          {id === "ratingPrompt" ? <>
            {number("ratingPrompt", "afterLaunches", features.ratingPrompt.afterLaunches, 1, (n) => patch("ratingPrompt", { afterLaunches: n }))}
            {number("ratingPrompt", "afterDays", features.ratingPrompt.afterDays, 0, (n) => patch("ratingPrompt", { afterDays: n }))}
          </> : null}
          {id === "quickActions" ? <div className="space-y-4">
            {features.quickActions.items.map((item, index) => <fieldset key={index} className="min-w-0 space-y-3 rounded-2xl bg-mist-soft p-3">
              <legend className="px-2 text-sm font-semibold">{index + 1}</legend>
              {(["title", "url", "icon"] as const).map((key) => <Field key={key} label={t("featureSettings.action." + key)} error={error(id, "items." + index + "." + key)}><Input className="w-full min-w-0" maxLength={key === "title" ? 30 : undefined} value={item[key]} onChange={(e) => patch("quickActions", { items: features.quickActions.items.map((action, i) => i === index ? { ...action, [key]: e.target.value } : action) })} /></Field>)}
              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="ghost" className="px-2" disabled={index === 0} onClick={() => moveAction(index, -1)}>{t("moveTabUp")}</Button>
                <Button size="sm" variant="ghost" className="px-2" disabled={index === features.quickActions.items.length - 1} onClick={() => moveAction(index, 1)}>{t("moveTabDown")}</Button>
                <Button size="sm" variant="ghost" className="px-2" onClick={() => patch("quickActions", { items: features.quickActions.items.filter((_, i) => i !== index) })}>{t("featureSettings.removeAction")}</Button>
              </div>
            </fieldset>)}
            <Button variant="secondary" className="h-auto min-h-12 w-full py-2" disabled={features.quickActions.items.length >= 4} onClick={() => patch("quickActions", { items: [...features.quickActions.items, { title: "", url: "", icon: "star" }] })}>{t("featureSettings.addAction")}</Button>
            {error(id, "items") ? <p role="alert" className="text-sm text-danger">{error(id, "items")}</p> : null}
          </div> : null}
          {usageText ? <details className="rounded-xl bg-mist-soft p-3" open={Boolean(error(id, "usageText.en") || error(id, "usageText.ru")) || undefined}>
            <summary className="cursor-pointer text-sm font-semibold">{t("featureSettings.usageText")}</summary>
            <div className="mt-3 space-y-3">{(["en", "ru"] as const).map((locale) => <Field key={locale} label={t("featureSettings." + locale)} error={error(id, "usageText." + locale)}><Input className="w-full min-w-0" value={usageText[locale]} onChange={(e) => onChange({ ...features, [id]: { ...(typeof value === "object" ? value : {}), usageText: { ...usageText, [locale]: e.target.value } } })} /></Field>)}</div>
          </details> : null}
        </div> : null}
      </article>;
    })}
  </div>;
}
