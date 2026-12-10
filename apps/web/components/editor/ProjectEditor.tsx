"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import type { ProjectConfig } from "@mobilio/config";
import { SUPPORTED_ICONS, type SupportedIcon } from "@mobilio/config";
import type { Tab as EditorTab } from "@/lib/apiClient";
import { useApiErrorMessage } from "@/lib/errorCodes";
import { PreviewShell } from "@/components/preview/PreviewShell";
import type { PreviewDto } from "@/lib/apiClient";
import type { ProjectEditorAdapter } from "./types";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { BuildsBlock } from "./BuildsBlock";
import { AppearanceEditor } from "./AppearanceEditor";
import { AppleAppSiteAssociation } from "./AppleAppSiteAssociation";

type Props = {
  adapter: ProjectEditorAdapter;
};

function configToPreviewDto(config: ProjectConfig, iconUrl: string, proxyBase: string): PreviewDto {
  return {
    name: config.name,
    theme: config.theme,
    statusBar: config.theme.statusBar,
    tabs: config.tabs,
    iconUrl,
    proxyBase,
  };
}

export function ProjectEditor({ adapter }: Props) {
  const t = useTranslations("editor");
  const apiErrorMessage = useApiErrorMessage();

  const [config, setConfig] = useState<ProjectConfig>(adapter.initialConfig);
  const [section, setSection] = useState("general");
  const [previewScreen, setPreviewScreen] = useState("home");
  const [iconVersion, setIconVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [uploadingIcon, setUploadingIcon] = useState(false);

  const previewDto = useMemo(
    () => configToPreviewDto(config, adapter.iconUrl(iconVersion), adapter.proxyBase),
    [config, adapter, iconVersion],
  );

  async function handleSave() {
    setSaving(true);
    setSaveMessage(null);
    setSaveError(null);
    try {
      const saved = await adapter.save(config);
      setConfig(saved);

      setSaveMessage(t("saved"));
    } catch (error) {
      setSaveError(apiErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function handleIconUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadingIcon(true);
    setSaveError(null);
    try {
      await adapter.uploadIcon(file);
      setIconVersion(Date.now());
    } catch (error) {
      setSaveError(apiErrorMessage(error));
    } finally {
      setUploadingIcon(false);
      event.target.value = "";
    }
  }

  function updateTabs(tabs: EditorTab[]) {
    setConfig((c) => ({ ...c, tabs }));
  }

  return (
    <div className="w-full min-w-0 bg-mist text-ink">
      <nav aria-label={t("sectionsLabel")} className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-[1320px] flex-wrap gap-1 px-4 sm:px-8">
          {["general", "appearance", "features", "test", "store"].map((id) => (
            <button key={id} type="button" aria-pressed={section === id} onClick={() => setSection(id)} className={"min-h-12 border-b-[3px] px-3 py-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-violet " + (section === id ? "border-violet text-ink" : "border-transparent text-slate hover:text-violet")}>{t("sections." + id)}</button>
          ))}
        </div>
      </nav>
      <div className="mx-auto grid w-full max-w-[1320px] min-w-0 gap-6 px-4 py-6 sm:px-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-8 lg:py-8">
        <div className="min-w-0 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="break-words font-[family-name:var(--font-unbounded)] text-2xl font-extrabold">{t("sections." + section)}</h1>
            <div className="flex flex-wrap items-center gap-3">
              {saveMessage ? <span role="status" className="text-sm text-success">{saveMessage}</span> : null}
              <Button size="sm" loading={saving} onClick={handleSave}>{saving ? t("saving") : t("save")}</Button>
            </div>
          </div>
          {saveError ? <p role="alert" className="text-sm text-danger">{saveError}</p> : null}
          {section === "general" ? <>
            <Panel className="space-y-5 p-5 sm:p-7">
              <h2 className="text-lg font-bold">{t("yourApp")}</h2>
              <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                <Field label={t("nameLabel")}><Input className="min-w-0 w-full" value={config.name} maxLength={50} onChange={(e) => setConfig((c) => ({ ...c, name: e.target.value }))} /></Field>
                {config.source.type === "url" ? <Field label={t("website")}><Input className="min-w-0 w-full" type="url" value={config.source.url} onChange={(e) => setConfig((c) => ({ ...c, source: { type: "url", url: e.target.value } }))} /></Field> : null}
              </div>
              <ThemeEditor config={config} onChange={(theme) => setConfig((c) => ({ ...c, theme }))} />
            </Panel>
            <Panel className="p-5 sm:p-7"><TabsEditor tabs={config.tabs} onChange={updateTabs} /></Panel>
          </> : null}
          {section === "appearance" ? <AppearanceEditor config={config} onChange={setConfig} iconUrl={adapter.iconUrl(iconVersion)} uploading={uploadingIcon} onUpload={handleIconUpload} /> : null}
          {section === "features" ? <Panel className="p-5 sm:p-7"><FeaturesEditor config={config} onChange={(features) => setConfig((c) => ({ ...c, features }))} /></Panel> : null}
          {section === "test" ? adapter.builds ? <BuildsBlock builds={adapter.builds} /> : <Panel className="p-7"><p className="text-slate">{t("draftBuildHint")}</p></Panel> : null}
          {section === "store" ? <Panel className="space-y-3 p-7"><span className="inline-block rounded-pill bg-lilac px-3 py-1 text-sm font-semibold text-violet">{t("soon")}</span><h2 className="text-xl font-bold">{t("storeTitle")}</h2><p className="text-slate">{t("storeDescription")}</p></Panel> : null}
        </div>
        <aside aria-label={t("livePreview")} className="min-w-0 rounded-[32px] bg-violet p-4 text-white sm:p-6 lg:sticky lg:top-6">
          <p className="mb-5 text-sm font-semibold">{t("livePreview")}</p>
          {section === "appearance" ? <div className="mb-4 flex flex-wrap gap-2">{["home", "launch", "welcome", "offline"].map((view) => <button key={view} type="button" aria-pressed={previewScreen === view} onClick={() => setPreviewScreen(view)} className={"rounded-pill px-3 py-2 text-sm font-semibold " + (previewScreen === view ? "bg-white text-ink" : "bg-ink/30 text-white")}>{t("previewScreens." + view)}</button>)}</div> : null}
          <div className="editor-preview"><PreviewShell dto={previewDto} overlay={section === "appearance" && previewScreen !== "home" ? <div className="flex h-full flex-col items-center justify-center gap-5 p-6 text-center text-ink" style={{ background: config.theme.background }}>
            {previewScreen === "launch" ? <>
              {/* eslint-disable-next-line @next/next/no-img-element -- authenticated project icon */}
              <img src={adapter.iconUrl(iconVersion)} alt="" crossOrigin="use-credentials" className="h-24 w-24 rounded-[24px]" />
              {(config.nativeScreens?.launch?.showName ?? true) ? <strong>{config.name}</strong> : null}
            </> : previewScreen === "welcome" ? config.nativeScreens?.onboarding?.enabled ? <><strong>{config.nativeScreens.onboarding.slides[0]?.title}</strong><p>{config.nativeScreens.onboarding.slides[0]?.text}</p></> : <p>{t("welcomeDisabled")}</p> : <p>{config.features.offline ? config.nativeScreens?.offline?.message ?? t("defaultOfflineMessage") : t("offlineDisabled")}</p>}
          </div> : undefined} /></div>
          <p className="mt-4 text-center text-sm">{t("previewUpdates")}</p>
        </aside>
      </div>
    </div>
  );
}

function ThemeEditor({ config, onChange }: { config: ProjectConfig; onChange: (theme: ProjectConfig["theme"]) => void }) {
  const t = useTranslations("editor");
  return (
    <section>
      <h2 className="text-sm font-semibold text-ink">{t("themeSection")}</h2>
      <div className="mt-3 flex flex-wrap gap-6">
        <label className="flex flex-col gap-1 text-sm text-slate">
          {t("primaryColor")}
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={config.theme.primary}
              onChange={(e) => onChange({ ...config.theme, primary: e.target.value })}
              className="h-9 w-9 cursor-pointer rounded border border-zinc-300"
            />
            <input
              type="text"
              value={config.theme.primary}
              onChange={(e) => onChange({ ...config.theme, primary: e.target.value })}
              className="w-24 rounded-lg border border-zinc-300 px-2 py-1.5 text-sm"
            />
          </div>
        </label>
        <label className="flex flex-col gap-1 text-sm text-slate">
          {t("backgroundColor")}
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={config.theme.background}
              onChange={(e) => onChange({ ...config.theme, background: e.target.value })}
              className="h-9 w-9 cursor-pointer rounded border border-zinc-300"
            />
            <input
              type="text"
              value={config.theme.background}
              onChange={(e) => onChange({ ...config.theme, background: e.target.value })}
              className="w-24 rounded-lg border border-zinc-300 px-2 py-1.5 text-sm"
            />
          </div>
        </label>
        <label className="flex flex-col gap-1 text-sm text-slate">
          {t("statusBarLabel")}
          <select
            value={config.theme.statusBar}
            onChange={(e) => onChange({ ...config.theme, statusBar: e.target.value as "dark" | "light" })}
            className="rounded-lg border border-zinc-300 px-2 py-1.5 text-sm"
          >
            <option value="dark">{t("statusBarDark")}</option>
            <option value="light">{t("statusBarLight")}</option>
          </select>
        </label>
      </div>
    </section>
  );
}

function TabsEditor({ tabs, onChange }: { tabs: EditorTab[]; onChange: (tabs: EditorTab[]) => void }) {
  const t = useTranslations("editor");
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  function updateTab(index: number, patch: Partial<EditorTab>) {
    onChange(tabs.map((tab, i) => (i === index ? { ...tab, ...patch } : tab)));
  }

  function removeTab(index: number) {
    onChange(tabs.filter((_, i) => i !== index));
  }

  function moveTab(from: number, to: number) {
    if (to < 0 || to >= tabs.length) return;
    const next = tabs.slice();
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved!);
    onChange(next);
  }

  function addTab() {
    onChange([...tabs, { title: "", icon: "home", path: "/" }]);
  }

  return (
    <section>
      <h2 className="text-sm font-semibold text-ink">{t("tabsSection")}</h2>
      <ul className="mt-3 space-y-2">
        {tabs.map((tab, index) => (
          <li
            key={index}
            draggable
            onDragStart={() => setDragIndex(index)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragIndex !== null && dragIndex !== index) moveTab(dragIndex, index);
              setDragIndex(null);
            }}
            className="flex min-w-0 flex-wrap items-center gap-2 rounded-2xl bg-mist-soft p-3"
          >
            <span className="cursor-grab select-none text-zinc-400" aria-hidden="true">
              ⠿
            </span>
            <input
              type="text"
              aria-label={t("tabTitleLabel")}
              placeholder={t("tabTitleLabel")}
              value={tab.title}
              onChange={(e) => updateTab(index, { title: e.target.value })}
              className="w-28 rounded border border-zinc-300 px-2 py-1 text-sm"
            />
            {tab.native ? (
              <span className="flex-1 text-sm text-zinc-500">{t("tabNativeContacts")}</span>
            ) : (
              <input
                type="text"
                aria-label={t("tabPathLabel")}
                placeholder={t("tabPathLabel")}
                value={tab.path ?? ""}
                onChange={(e) => updateTab(index, { path: e.target.value })}
                className="min-w-0 flex-1 rounded-field border border-line px-2 py-2 text-sm"
              />
            )}
            <select
              aria-label={t("tabIconLabel")}
              value={tab.icon}
              onChange={(e) => updateTab(index, { icon: e.target.value })}
              className="rounded border border-zinc-300 px-2 py-1 text-sm"
            >
              {SUPPORTED_ICONS.map((icon) => (
                <option key={icon} value={icon}>
                  {t(`icons.${icon}` as `icons.${SupportedIcon}`)}
                </option>
              ))}
            </select>
            <button type="button" onClick={() => moveTab(index, index - 1)} disabled={index === 0} className="text-zinc-400 disabled:opacity-30">
              ↑<span className="sr-only">{t("moveTabUp")}</span>
            </button>
            <button
              type="button"
              onClick={() => moveTab(index, index + 1)}
              disabled={index === tabs.length - 1}
              className="text-zinc-400 disabled:opacity-30"
            >
              ↓<span className="sr-only">{t("moveTabDown")}</span>
            </button>
            <button type="button" onClick={() => removeTab(index)} disabled={tabs.length <= 1} className="text-red-500 disabled:opacity-30">
              ✕<span className="sr-only">{t("removeTab")}</span>
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={addTab}
        disabled={tabs.length >= 5}
        className="mt-2 text-sm font-medium text-[#4B2BE0] disabled:opacity-40"
      >
        {t("addTab")}
      </button>
    </section>
  );
}

function FeaturesEditor({
  config,
  onChange,
}: {
  config: ProjectConfig;
  onChange: (features: ProjectConfig["features"]) => void;
}) {
  const t = useTranslations("editor");
  const features = config.features;
  return (
    <section>
      <h2 className="text-sm font-semibold text-ink">{t("featuresSection")}</h2>
      <div className="mt-3 flex flex-col gap-2 text-sm text-slate">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={features.offline} onChange={(e) => onChange({ ...features, offline: e.target.checked })} />
          {t("featureOffline")}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={features.share} onChange={(e) => onChange({ ...features, share: e.target.checked })} />
          {t("featureShare")}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={features.deepLinks} onChange={(e) => onChange({ ...features, deepLinks: e.target.checked })} />
          {t("featureDeepLinks")}
        </label>
        {features.deepLinks ? <AppleAppSiteAssociation bundleId={config.bundleId} allowedDomains={config.allowedDomains} /> : null}
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={features.pullToRefresh}
            onChange={(e) => onChange({ ...features, pullToRefresh: e.target.checked })}
          />
          {t("featurePullToRefresh")}
        </label>
      </div>
    </section>
  );
}
