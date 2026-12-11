"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { AppHeader } from "@/components/ui/AppHeader";
import { Logo } from "@/components/ui/Logo";
import { authClient } from "@/lib/authClient";
import { fetchMe, type MeResponse } from "@/lib/apiClient";

const CURRENT_ORG_STORAGE_KEY = "mobilio.currentOrgId";

export default function Header() {
  const t = useTranslations("header");
  const router = useRouter();
  const [me, setMe] = useState<MeResponse | null | "loading">("loading");
  const [currentOrgId, setCurrentOrgId] = useState<string>("");

  useEffect(() => {
    fetchMe()
      .then((result) => {
        setMe(result);
        if (result && result.organizations.length > 0) {
          const stored = window.localStorage.getItem(CURRENT_ORG_STORAGE_KEY);
          const valid = result.organizations.some((org) => org.id === stored);
          setCurrentOrgId(valid && stored ? stored : result.organizations[0]!.id);
        }
      })
      .catch(() => setMe(null));
  }, []);

  function handleOrgChange(orgId: string) {
    setCurrentOrgId(orgId);
    window.localStorage.setItem(CURRENT_ORG_STORAGE_KEY, orgId);
  }

  async function handleLogout() {
    await authClient.signOut();
    setMe(null);
    router.push("/");
    router.refresh();
  }

  if (me !== "loading" && me !== null) {
    return <AppHeader organizations={me.organizations} currentOrgId={currentOrgId} onOrgChange={handleOrgChange} nav={[{ href: "/projects", label: t("projects") }]} email={me.user.email} signOutLabel={t("signOut")} onSignOut={handleLogout} />;
  }
  return <header className="border-b border-line bg-white"><div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
    <Link href="/"><Logo /></Link>
    {me === null ? <Link href="/login" className="rounded-pill bg-ink px-5 py-3 text-sm font-semibold text-white">{t("signIn")}</Link> : null}
  </div></header>;
}
