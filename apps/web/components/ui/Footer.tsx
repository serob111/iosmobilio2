"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Logo } from "./Logo";

/** The shared footer used by every public page. */
export function Footer() {
  const t = useTranslations("landing.footer");
  const year = new Date().getFullYear();
  return (
    <footer className="bg-ink text-haze">
      <div className="mx-auto flex w-full max-w-[1240px] flex-col items-start gap-4 px-5 py-9 text-[15px] sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <Link href="/" aria-label="Mobilio home">
          <Logo tone="white" />
        </Link>
        <nav aria-label="Footer" className="flex flex-wrap gap-6">
          <Link href="/roadmap">{t("roadmap")}</Link>
          <Link href="/legal/privacy">{t("privacy")}</Link>
          <Link href="/legal/terms">{t("terms")}</Link>
          <a href={`mailto:${process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "support@mobilio.am"}`}>{t("contact")}</a>
        </nav>
        <span>{t("copyright", { year })}</span>
      </div>
    </footer>
  );
}
