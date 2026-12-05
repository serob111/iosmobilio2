"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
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
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const linkTone = tone === "onDark" ? "text-white" : "text-slate";

  useEffect(() => {
    if (!menuOpen) return;
    const menu = menuRef.current;
    const focusable = menu?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])');
    focusable?.[0]?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
        return;
      }
      if (event.key !== "Tab" || !focusable?.length) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [menuOpen]);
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
      <div className="hidden items-center gap-2 sm:flex">
        {defaultActions}
        {actions}
      </div>
      <button
        type="button"
        aria-label={tHeader("menuOpen")}
        aria-expanded={menuOpen}
        aria-controls={menuId}
        onClick={() => setMenuOpen(true)}
        className={["flex h-11 w-11 items-center justify-center rounded-full border sm:hidden", tone === "onDark" ? "border-white/35 text-white" : "border-line text-ink"].join(" ")}
      >
        <span className="flex w-5 flex-col gap-1.5" aria-hidden="true"><span className="h-0.5 w-full bg-current" /><span className="h-0.5 w-full bg-current" /><span className="h-0.5 w-full bg-current" /></span>
      </button>
      {menuOpen ? (
        <div className="fixed inset-0 z-50 bg-ink/45 sm:hidden" onMouseDown={(event) => { if (event.target === event.currentTarget) setMenuOpen(false); }}>
          <div id={menuId} ref={menuRef} role="dialog" aria-modal="true" className="ml-auto flex h-full w-[min(88vw,360px)] flex-col bg-white p-5 text-ink shadow-2xl">
            <div className="mb-8 flex items-center justify-between">
              <Logo />
              <button type="button" aria-label={tHeader("menuClose")} onClick={() => setMenuOpen(false)} className="flex h-11 w-11 items-center justify-center rounded-full border border-line text-2xl" autoFocus>×</button>
            </div>
            <nav aria-label="Main" className="flex flex-col text-lg font-semibold">
              <Link href="/#how" onClick={() => setMenuOpen(false)} className="border-b border-line py-4">{t("nav.how")}</Link>
              <Link href="/#features" onClick={() => setMenuOpen(false)} className="border-b border-line py-4">{t("nav.features")}</Link>
              <Link href="/pricing" onClick={() => setMenuOpen(false)} className="border-b border-line py-4">{t("nav.pricing")}</Link>
              <Link href="/#faq" onClick={() => setMenuOpen(false)} className="border-b border-line py-4">{t("nav.faq")}</Link>
              <Link href="/login" onClick={() => setMenuOpen(false)} className="border-b border-line py-4">{tHeader("signIn")}</Link>
            </nav>
            <div className="mt-auto pt-6"><LocaleSwitcher /></div>
          </div>
        </div>
      ) : null}
    </header>
  );
}
