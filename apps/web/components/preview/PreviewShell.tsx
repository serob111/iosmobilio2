"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { PreviewDto } from "@/lib/apiClient";
import { TabIcon } from "./TabIcon";
import { FeatureIcon } from "@/components/landing/NativeFeaturesSection";

const ABUSE_EMAIL = process.env.NEXT_PUBLIC_ABUSE_EMAIL ?? "abuse@mobilio.app";

type Props = {
  dto: PreviewDto;
  overlay?: ReactNode;
  scanner?: boolean;
};

/**
 * The "app" itself: a status bar, the active tab's content proxied through this
 * preview's own origin (`dto.proxyBase`, `https://<slug>.<PREVIEW_PROXY_DOMAIN>` —
 * every preview gets its own origin, so no cookie/localStorage ever leaks between two
 * different previews) inside a sandboxed iframe, and a bottom tab bar. One tree, not two
 * — an iPhone-shaped frame is layered on at the md: breakpoint via responsive classes on
 * the same elements, rather than rendering a whole separate desktop/mobile subtree (which
 * would mean two live iframes loading the same content at once, and two of everything for
 * any test locator to disambiguate).
 *
 * sandbox deliberately omits allow-forms and allow-top-navigation: the proxied site can
 * run its own scripts and treat itself as same-origin (both needed for it to function at
 * all), and can open popups (its own "open in new tab" links), but can never submit a
 * form back to anywhere or navigate the parent frame away from this preview.
 */
export function PreviewShell({ dto, overlay, scanner = false }: Props) {
  const t = useTranslations("preview");
  const [activeIndex, setActiveIndex] = useState(0);
  const [scannerActive, setScannerActive] = useState(false);
  const activeTab = dto.tabs[Math.min(activeIndex, dto.tabs.length - 1)];
  const isDark = dto.statusBar === "dark";

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="w-full md:w-auto md:rounded-[48px] md:border-[10px] md:border-[#17112E] md:bg-[#17112E] md:p-2 md:shadow-xl">
        <div className="flex h-[100vh] w-full flex-col overflow-hidden bg-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:h-[760px] md:w-[360px] md:rounded-[38px] md:pt-0 md:pb-0">
          <div
            className="flex items-center justify-center gap-2 py-2 text-xs font-medium"
            style={{ background: dto.theme.background, color: isDark ? "#111" : "#fff" }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- remote signed URL, not a static asset */}
            <img src={dto.iconUrl} alt="" className="h-4 w-4 rounded-sm" />
            {dto.name}
          </div>

          <div className="relative flex-1 overflow-hidden bg-white">
            {overlay ? <div className="absolute inset-0 z-10">{overlay}</div> : null}
            {scanner && scannerActive ? <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-white p-6 text-center text-slate"><FeatureIcon id="scanner" /><p>{t("scannerHint")}</p></div> : null}
            {activeTab?.path ? (
              <iframe
                key={activeTab.path}
                src={`${dto.proxyBase}${activeTab.path}`}
                title={activeTab.title}
                className="h-full w-full border-0"
                sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
              />
            ) : (
              <div className="flex h-full items-center justify-center p-6 text-center text-sm text-zinc-500">
                {t("screenUnavailable")}
              </div>
            )}
          </div>

          <div className="flex border-t border-zinc-200 bg-white pb-[max(env(safe-area-inset-bottom),8px)] pt-2">
            {dto.tabs.map((tab, index) => {
              const active = index === activeIndex && !(scanner && scannerActive);
              const color = active ? dto.theme.primary : "#9CA3AF";
              return (
                <button
                  key={`${tab.title}-${index}`}
                  type="button"
                  onClick={() => { setActiveIndex(index); setScannerActive(false); }}
                  className="flex min-w-0 flex-1 flex-col items-center gap-1"
                >
                  <TabIcon icon={tab.icon} color={color} />
                  <span className="max-w-full break-words px-1 text-[11px]" style={{ color }}>
                    {tab.title}
                  </span>
                </button>
              );
            })}
            {scanner ? <button type="button" onClick={() => setScannerActive(true)} className="flex min-w-0 flex-1 flex-col items-center gap-1" style={{ color: scannerActive ? dto.theme.primary : "#9CA3AF" }}><FeatureIcon id="scanner" /><span className="text-[11px]">{t("scanner")}</span></button> : null}
          </div>
        </div>
      </div>
      <p className="max-w-sm text-center text-xs text-zinc-500">
        {t("badge")}{" "}
        <a href={`mailto:${ABUSE_EMAIL}`} className="underline hover:text-zinc-700">
          {t("reportAbuse")}
        </a>
      </p>
    </div>
  );
}
