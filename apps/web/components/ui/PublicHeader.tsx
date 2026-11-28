"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Logo } from "./Logo";
import { LocaleSwitcher } from "./LocaleSwitcher";

export interface PublicHeaderProps {
  /** "onDark" sits transparently over a colored hero (Landing); "light" is the plain header used on Pricing/Terms. */
  tone?: "onDark" | "light";
  actions?: ReactNode;
}

/** The shared navigation used by every public page. */
export function PublicHeader({ tone = "light", actions }: PublicHeaderProps) {
  const t = useTranslations("landing");
  const tHeader = useTranslations("header");
  const linkTone = tone === "onDark" ? "text-white" : "text-slate";
  const defaultActions = (
    <>
      <LocaleSwitcher tone={tone} />
      <Link href="/login" className={["hidden h-11 items-center px-3.5 text-[15px] font-medium sm:flex", linkTone].join(" ")}>
        {tHeader("signIn")}
      </Link>
      <Link href="/#start" className={["flex h-11 items-center rounded-pill px-5 text-[15px] font-bold", tone === "onDark" ? "bg-lime text-ink" : "bg-violet text-white"].join(" ")}>
        {t("nav.startFree")}
      </Link>
    </>
  );
  return (
    <header
      className={[
        "relative mx-auto flex w-full max-w-[1240px] flex-wrap items-center justify-between gap-4 px-5 py-6 sm:px-8",
        tone === "onDark" ? "text-white" : "text-ink",
      ].join(" ")}
    >
      <Link href="/" aria-label="Mobilio home">
        <Logo tone={tone === "onDark" ? "white" : "ink"} />
      </Link>
      <nav aria-label="Main" className="hidden items-center gap-5 text-[15px] font-semibold sm:flex">
        <Link href="/#how" className={linkTone}>{t("nav.how")}</Link>
        <Link href="/#features" className={linkTone}>{t("nav.features")}</Link>
        <Link href="/pricing" className={linkTone}>{t("nav.pricing")}</Link>
        <Link href="/#faq" className={linkTone}>{t("nav.faq")}</Link>
      </nav>
      <div className="flex items-center gap-2">
        {defaultActions}
        {actions}
      </div>
    </header>
  );
}
