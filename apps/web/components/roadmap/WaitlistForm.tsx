"use client";

import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { ROADMAP_IDS, type RoadmapId } from "./catalog";

export function WaitlistForm() {
  const t = useTranslations("roadmap");
  const locale = useLocale();
  const [email, setEmail] = useState("");
  const [interests, setInterests] = useState<RoadmapId[]>([]);
  const [pending, setPending] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<"invalid" | "rateLimit" | "unavailable" | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    const normalized = email.trim().toLowerCase();
    if (normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setError("invalid"); return;
    }
    setPending(true);
    try {
      const response = await fetch((process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3011") + "/waitlist", {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit",
        body: JSON.stringify({ email: normalized, interests, locale: locale === "ru" ? "ru" : "en" }),
      });
      if (response.status === 429) setError("rateLimit");
      else if (response.status === 400) setError("invalid");
      else if (!response.ok) setError("unavailable");
      else setSuccess(true);
    } catch { setError("unavailable"); }
    finally { setPending(false); }
  }
  return <section id="notify" aria-labelledby="notify-title" className="scroll-mt-8 bg-white px-5 py-16 sm:px-8">
    <div className="mx-auto max-w-[800px] rounded-card border border-line bg-mist p-5 sm:p-8">
      <h2 id="notify-title" className="mb-6 font-[family-name:var(--font-unbounded)] text-2xl font-bold">{t("form.title")}</h2>
      {success ? <p role="status" className="rounded-2xl bg-lilac p-5 text-ink">{t("form.success")}</p> : <form onSubmit={submit} noValidate className="space-y-6">
        <Field label={t("form.email")} error={error === "invalid" ? t("form.invalid") : undefined}><Input name="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} className="w-full" /></Field>
        <fieldset disabled={pending} className="space-y-3">
          <legend className="mb-3 text-sm font-semibold">{t("form.interests")}</legend>
          <div className="grid gap-2 sm:grid-cols-2">{ROADMAP_IDS.map((id) => <label key={id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl bg-white p-3 text-sm leading-snug">
            <input type="checkbox" className="h-5 w-5 shrink-0 accent-violet" checked={interests.includes(id)} onChange={(event) => setInterests((selected) => event.target.checked ? [...selected, id] : selected.filter((item) => item !== id))} />
            {t("items." + id + ".name")}
          </label>)}</div>
        </fieldset>
        <p className="text-sm leading-relaxed text-slate"><Link href="/legal/privacy" className="underline underline-offset-4">{t("form.privacy")}</Link></p>
        {error && error !== "invalid" ? <p role="alert" className="text-sm text-danger">{t("form." + error)}</p> : null}
        <Button type="submit" loading={pending} className="h-auto min-h-[52px] w-full py-3 sm:w-auto">{t(pending ? "form.submitting" : "notify")}</Button>
      </form>}
    </div>
  </section>;
}
