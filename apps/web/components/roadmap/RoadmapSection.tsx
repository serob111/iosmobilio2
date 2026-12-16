"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { ROADMAP_IDS } from "./catalog";

export function RoadmapSection({ page = false }: { page?: boolean }) {
  const t = useTranslations("roadmap");
  const Heading = page ? "h1" : "h2";
  return <section id="roadmap" aria-labelledby="roadmap-title" className="bg-mist text-ink">
    <div className="mx-auto max-w-[1240px] space-y-9 px-5 py-16 sm:px-8 lg:py-24">
      <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-end">
        <div className="max-w-[740px] space-y-4">
          <Heading id="roadmap-title" className="font-[family-name:var(--font-unbounded)] text-[30px] font-extrabold leading-tight tracking-[-0.03em] sm:text-[44px]">{t("title")}</Heading>
          <p className="text-base leading-relaxed text-slate sm:text-lg">{t("subtitle")}</p>
        </div>
        <Link href="/roadmap#notify" className="inline-flex min-h-12 shrink-0 items-center justify-center rounded-pill bg-violet px-6 py-3 text-center font-semibold text-white focus-visible:outline-4 focus-visible:outline-lilac">{t("notify")}</Link>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ROADMAP_IDS.map((id, index) => <article key={id} className="min-w-0 space-y-4 rounded-card border border-line bg-white p-6">
          <span aria-hidden="true" className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-lilac text-sm font-bold text-violet">{String(index + 1).padStart(2, "0")}</span>
          <h3 className="text-xl font-bold leading-snug">{t("items." + id + ".name")}</h3>
          <p className="text-base leading-relaxed text-slate">{t("items." + id + ".description")}</p>
        </article>)}
      </div>
    </div>
  </section>;
}
