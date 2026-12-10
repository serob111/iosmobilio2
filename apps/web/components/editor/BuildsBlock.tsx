"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { BuildStepTiming, BuildSummary, BuildStatus } from "@/lib/apiClient";
import { useApiErrorMessage } from "@/lib/errorCodes";

const RUNNING_STATUSES: BuildStatus[] = ["queued", "building"];
const POLL_INTERVAL_MS = 5_000;

export type Builds = {
  start: () => Promise<{ id: string; status: BuildStatus }>;
  list: () => Promise<BuildSummary[]>;
  get: (buildId: string) => Promise<BuildSummary>;
  /** The .ipa's direct download href (a @Redirect() to a signed URL) — never fetched by this component itself, just linked to. */
  ipaUrl: (buildId: string) => string;
  /** itms-services://?action=download-manifest&url=... — what actually triggers iOS's own OTA-install prompt; merely downloading the raw .ipa does nothing useful on a device. */
  installUrl: (buildId: string) => string;
};

/**
 * Every internal repack step name (apps/worker's repack-job.ts and
 * packages/repacker's repack.ts) folded into the handful of visible, user-facing
 * stages a non-technical client should actually see — grouped, not 1:1, since several
 * technical steps belong to the same real-world stage (e.g. "extract"/"icons"/
 * "config"/"entitlements" are all just "building your app"). A step name NOT in this
 * map (future work adding a new internal step) falls back to "processing" rather than
 * ever rendering raw — see the fallback in groupStepTimings below.
 */
const STEP_GROUPS: Record<string, readonly string[]> = {
  preparing: ["fetchActiveBase", "fetchProject", "downloadBase", "checksum", "validateConfig"],
  registeringApp: ["ensureBundleId"],
  profile: ["listDevices", "ensureAdHocProfile"],
  building: ["downloadIcon", "extract", "identity", "icons", "splash", "config", "entitlements", "provisioningProfile"],
  signing: ["sign", "verify"],
  uploading: ["archive", "uploadIpa"],
};

/** Fixed display order for the visible stages — independent of which internal step happens to finish first (e.g. "downloadIcon", part of "building", can complete before "ensureBundleId", part of the earlier "registeringApp" stage) so the checklist fills in without ever reordering itself. */
const STEP_GROUP_ORDER = ["preparing", "registeringApp", "profile", "building", "signing", "uploading", "processing"] as const;

function stepGroupOf(step: string): string {
  for (const [group, steps] of Object.entries(STEP_GROUPS)) {
    if (steps.includes(step)) return group;
  }
  return "processing";
}

/** Collapses the raw per-step timings into one entry per visible stage (summed duration, across every completed step in that stage so far) — the internal step name itself is never passed through to the UI. */
function groupStepTimings(steps: BuildStepTiming[]): Array<{ group: string; durationMs: number }> {
  const totals = new Map<string, number>();
  for (const step of steps) {
    const group = stepGroupOf(step.step);
    totals.set(group, (totals.get(group) ?? 0) + step.durationMs);
  }
  return STEP_GROUP_ORDER.filter((group) => totals.has(group)).map((group) => ({ group, durationMs: totals.get(group)! }));
}

function formatDuration(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

/**
 * Real steps from the build's own step_timings (apps/api's BuildSummary), written
 * incrementally by the worker as it actually progresses — never a simulated/animated
 * progress bar. Only ever populated for 'adhoc' (repack) builds; stays empty for the
 * 'appstore'/GitHub-Actions path, which has no equivalent per-step breakdown.
 */
function BuildProgress({ steps }: { steps: BuildStepTiming[] }) {
  const t = useTranslations("builds");
  const grouped = groupStepTimings(steps);
  if (grouped.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1 text-xs text-white/80">
      <li className="font-semibold text-white/90">{t("progress")}</li>
      {grouped.map(({ group, durationMs }) => (
        <li key={group} className="flex items-center gap-1.5">
          <span aria-hidden="true" className="text-lime">
            ✓
          </span>
          <span>{t(`steps.${group}`)}</span>
          <span className="text-white/60">{formatDuration(durationMs)}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Hidden behind NEXT_PUBLIC_ENABLE_BUILDS (default off, see README) — until the app ships
 * through Ad Hoc/TestFlight, an unsigned .ipa is useless to a client, so this whole block
 * would just be confusing surface area. Deliberately never renders `runId`/a GitHub
 * Actions run link — BuildSummary carries a `runUrl` field server-side, but this
 * component's own `BuildSummary` type (lib/apiClient.ts) omits it on purpose.
 */
export function BuildsBlock({ builds }: { builds: Builds }) {
  const t = useTranslations("builds");
  const apiErrorMessage = useApiErrorMessage();
  const [latest, setLatest] = useState<BuildSummary | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    builds
      .list()
      .then((all) => setLatest(all[0] ?? null))
      .catch(() => {
        // No build yet / listing failed — the "start" button covers this either way.
      });
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `builds` is a stable adapter object for the lifetime of this editor instance.
  }, []);

  useEffect(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (!latest || !RUNNING_STATUSES.includes(latest.status)) {
      return;
    }
    pollRef.current = setInterval(async () => {
      try {
        const updated = await builds.get(latest.id);
        setLatest(updated);
      } catch {
        // A transient poll failure isn't worth surfacing — the next tick tries again.
      }
    }, POLL_INTERVAL_MS);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latest?.id, latest?.status]);

  async function handleStart() {
    setStarting(true);
    setError(null);
    try {
      const { id, status } = await builds.start();
      setLatest({ id, status, runId: null, error: null, startedAt: null, finishedAt: null, createdAt: new Date().toISOString(), stepTimings: null });
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setStarting(false);
    }
  }

  const statusLabel: Record<BuildStatus, string> = {
    queued: t("statusQueued"),
    building: t("statusBuilding"),
    done: t("statusDone"),
    failed: t("statusFailed"),
  };

  return (
    <section data-testid="builds-block" className="rounded-[28px] bg-ink p-5 text-white sm:p-7">
      <h2 className="font-[family-name:var(--font-unbounded)] text-xl font-bold">{t("title")}</h2>
      <div className="mt-3 flex flex-col gap-2">
        {latest ? <p className="text-sm text-white/90">{statusLabel[latest.status]}</p> : null}
        {latest && RUNNING_STATUSES.includes(latest.status) ? <BuildProgress steps={latest.stepTimings ?? []} /> : null}
        {!latest || latest.status === "done" || latest.status === "failed" ? (
          <button
            type="button"
            onClick={handleStart}
            disabled={starting || (!!latest && RUNNING_STATUSES.includes(latest.status))}
            className="mt-3 min-h-[52px] w-full rounded-pill bg-lime px-6 py-3 text-base font-bold text-ink hover:opacity-90 disabled:opacity-50 sm:w-fit"
          >
            {starting ? t("starting") : t("start")}
          </button>
        ) : null}
        {latest?.status === "done" ? (
          <>
            <a href={builds.installUrl(latest.id)} className="mt-3 inline-flex min-h-12 w-fit items-center rounded-pill bg-white px-5 text-sm font-semibold text-ink">
              {t("installOnIphone")}
            </a>
            <a href={builds.ipaUrl(latest.id)} className="w-fit text-xs font-medium text-white/70 underline">
              {t("downloadIpa")}
            </a>
            <p className="text-xs text-white/70">{t("disclaimer")}</p>
          </>
        ) : null}
        {latest?.status === "failed" && latest.error ? (
          <p className="text-sm text-[#ffb4b4]">
            {t("error")}: {latest.error}
          </p>
        ) : null}
        {error ? <p className="text-sm text-[#ffb4b4]">{error}</p> : null}
      </div>
    </section>
  );
}
