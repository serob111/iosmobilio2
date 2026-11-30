# Status

See [[ARCHITECTURE]] for how the system works and [[README]] (in `decisions/`) for why it's
built this way. This file is the only one that should be read to answer "where are we right
now" — update it at the end of every phase, before sending the phase report.

## Completed stages

### Этап 1 — foundation, auth, multi-tenancy
No tag, no tracked PR number (merged straight to `main`). Landed: Postgres/Redis/Docker
Compose dev environment, Drizzle schema + `mobilio_app`/`mobilio_migrator` roles + RLS,
`TenantContext`, Better Auth (magic link + Google), organizations/memberships/invitations.
Commit: `d22c6cb` (2026-10-22).

### Этап 2 — drafts, projects, builds, preview, web fully on api
Tag **`v0.2.0`**, shipped via **PR #3** (`a686511`, 2026-11-13) and **PR #4** (`c89050b`,
2026-11-20, folded in the start of Этап 3 Фаза 1 alongside it: shell base identity/push
notifications, `shell_releases`, `build-shell-base.yml`/`activate-shell-release.yml`).
Landed: anonymous cookie-token drafts with claim-on-login, SSRF-safe site analysis,
GitHub-Actions-dispatched builds (`BuildRunner` interface), per-slug-subdomain preview proxy,
CSRF middleware, and `apps/web` fully migrated onto `apps/api` (i18n, shared editor,
legacy-data migration script, `/p/[id]` → `410`).

## Current stage: repack

Goal: replace the ~10-minute GitHub Actions macOS build-from-source with repacking a
pre-built shell `.ipa` — unzip, patch Info.plist/config/icon/splash, re-sign with
`rcodesign`, re-zip, target under 2 minutes, runnable on an ordinary Linux box.

**Done** (through `c9869ab`, 2026-11-29 — HEAD of `stage-3`):
- `packages/repacker`: streaming zip extract/create + checksum, Info.plist patching, client
  icon/splash generation (`sharp`), config/splash bundle + entitlements/profile writing,
  `rcodesign` sign+verify, full `repack()` orchestrator (`d6e2822`..`466658f`).
- `packages/apple`: App Store Connect API client (ES256 JWT), `ensureBundleId`,
  `ensureAdHocProfile` (DB-cached, 7-day reuse), `.p12` loader, device-list helper
  (`9ce9a40`..`04c84c5`).
- `RepackRunner` as a third `BuildRunner` alongside `github`/`fake`; `builds.kind` +
  incrementally-persisted `step_timings`; dedicated repack queue (`1ec5c5a`, `d25e848`,
  `c1e9229`).
- `apps/worker`: `processRepackJob` end-to-end, sha256-keyed local disk cache for the base
  `.ipa`, encrypted `PROVISIONING_PROFILE_KEY` cache, `REPACK_ENABLED` wiring
  (`422693d`, `79a65a2`, `29032f0`, `0fdde00`).
- Public install endpoint (`manifest.plist` + `install.ipa`) and adhoc builds' own, shorter
  watchdog thresholds (`bb9c5ec`, `968e44b`).
- `apps/web`: closed a real MSW `onUnhandledRequest`-bypass gap in apps/web's own test
  suite, same catch-all-handler fix already shipped for apps/api (`91288fa`). Live build
  progress in `BuildsBlock` — `step_timings` surfaced as a per-step checklist with
  durations, plus the actual `itms-services://` "Install on iPhone" link (merely linking
  the raw `.ipa` triggers no install prompt on-device) and a corrected Ad Hoc disclaimer
  (`933a185`).
- **Fixed a real cross-org data-isolation bug found via the intermittent "Build \<id\> not
  found" CI flake**: `builds_watchdog` (migration 0012) was `FOR ALL TO mobilio_migrator`
  with no `org_id` condition — `fail_stuck_builds()` only ever needed SELECT+UPDATE, but
  the extra DELETE grant let an unscoped `delete(builds)` cleanup in one test file's own
  org context reach a *different* org's concurrently-running queued/building row, since
  Postgres ORs permissive policies for the same role together. New migration 0030 narrows
  it to `builds_watchdog_select`/`builds_watchdog_update` only; every migrator cleanup
  delete this audit found relying on the gap (across `packages/db`/`apps/worker`
  integration tests) now scopes explicitly by `org_id`/tracked id instead of a bare
  `delete(table)`. `apps/worker`'s full suite: 20/20 clean runs after the fix (`f022748`).
- `BuildsBlock`'s per-step progress checklist no longer renders raw internal step names
  (`humanizeStepName`'s mechanical "Ensure Ad Hoc Profile" etc.) — replaced with a fixed
  map of the ~20 known repack steps into 6 visible, translated (en/ru) stages (preparing,
  registering the app with Apple, profile for your iPhones, building, signing, uploading),
  several technical steps collapsing into one summed entry; an unrecognized future step
  renders as a generic "Processing…" (`6262c73`).
- **Фаза 6 (repack)**: a shared fixture `base.ipa` generator for tests/CI
  (`test/fixtures/fixture-base-ipa.ts`); a real, non-mocked end-to-end `repack()`
  integration test (`test/repack.integration.spec.ts`) exercising a genuine `rcodesign`
  sign+verify subprocess call, gated the same way the pre-existing
  `sign.integration.spec.ts` already was (and whose own dead "real extracted .app
  fixture" block is now actually wired up to run); `npm run bench:repack` asserting p95
  repack duration against the <2-minute target from
  [[2026-11-21-repack-not-full-build-for-adhoc]]; a new `POST /builds/:id/progress`
  runner callback (the HTTP-callback equivalent of the worker's own direct-DB
  `step_timings` writes) plus a Playwright E2E test for the full "Test on iPhone" flow
  (queued → building, with real incremental grouped step_timings and no leaked internal
  step names → done → a real hit against the public `install.ipa` endpoint); and a
  `packages/repacker/README.md` covering the architecture, the
  `build-shell-base.yml`/`activate-shell-release.yml` release process, every env var, and
  an explicit Limitations section (`e17cec9`, `c9869ab`).
- Noted, not yet implemented: the Ad Hoc install link needs to become token-based
  (random token, sha256 stored, expiry + revocation) instead of today's bare
  build-id-keyed link — tracked under item 3 of the plan below (`6fd5cd7`).

**Next**: the one remaining repack-stage item is device-level verification — confirm a
repacked `.ipa` actually installs and launches on a real iPhone via the manifest/install
endpoints. Blocked on hardware + a real Apple Developer account (see Open questions
below); not reachable from this sandbox or current CI (`rcodesign` itself isn't installed
in either yet — Фаза 6's real-signing test and `bench:repack` currently skip everywhere
except a machine with it configured locally). Everything else sandbox-reachable for this
stage is done.

## Parallel branch: design-web

`design-web` tracks vérstka (layout/markup) of "часть A" against the Vivid design exports in
`docs/design` (sourced from `mobilio-design-docs/`) — independent of the repack work above,
merges separately when ready.

## Plan, in order

Dated per the schedule set 2026-11-30 — see [[2026-11-30-preview-right-after-shell-and-prod]]
for why Mobilio Preview moved up to right after shell polish + production infra (dogfooding
Apple's review process on Mobilio's own submission before any client's app goes through it),
rather than last as in the original, undated plan.

1. **repack** (current, see above)
2. shell polish (icons-as-loose-PNGs, JS splash, deep links) — **~Dec 4–18** —
   [[2026-11-20-adhoc-icons-separate-png-js-splash]]
   - Also pending for this stage: implement the base-shell native features list
     ([[2026-11-30-shell-base-native-features-list]]) — Face ID lock + webcredentials
     sign-in, Google/Apple/Facebook sign-in, scanner, camera/photos, geolocation, review
     prompt, Quick Actions, analytics — toggled per-project via config, not gated behind a
     pricing plan. Not touched yet; the feature list's own up-to-date implementation
     status lives in `packages/config/src/plans.ts` (maintained on `design-web`, not
     here). In-app purchases/ads are explicitly deferred past this stage.
3. production infrastructure (Hetzner VPS, domains, TLS) — **~Dec 19–26**
4. Mobilio Preview — build the app — **~Dec 27 – Jan 9** — [[2026-11-30-preview-right-after-shell-and-prod]]
5. submit Mobilio Preview to the App Store, on Mobilio's own Apple Developer account —
   **~Jan 10** — [[2026-11-22-adhoc-mobilio-account-appstore-client-account]]
6. while Apple reviews that submission (**~Jan 10–30**), in parallel:
   - Ad Hoc distribution on the Mobilio Apple Developer account
     - Also pending for this stage: the install link (`manifest.plist`/`install.ipa`) must
       become token-based — a random token, only its sha256 stored in the DB, with an
       expiry and a revocation path — instead of today's bare build-id-keyed link. Not
       touched yet; noted here so it isn't lost before Ad Hoc work actually starts.
   - payment via Paddle — pricing approved, see [[2026-11-30-pricing-approved]]
7. **launch — ~Feb 2–6**
8. push notifications (direct APNs) and App Store publication for clients, on each
   client's own Apple Developer account — **Feb–March**
9. layout/markup to match the Vivid design (merge of `design-web`) — not yet dated
10. beta — not yet dated

## Open questions / blocked on the owner

- Apple Developer account for Mobilio (Ad Hoc distribution) — not yet provisioned.
- Distribution certificate `.p12` + its password.
- App Store Connect API key (issuer ID, key ID, `.p8`).
- Paddle account (Merchant of Record setup).
- Production domains (main site + `PREVIEW_PROXY_DOMAIN` wildcard; the latter also needs a
  [Public Suffix List](https://publicsuffix.org/submit/) submission before public launch).
- GitHub repository secrets still needed for a real (non-test) deploy: `API_PUBLIC_URL`,
  `SHELL_RELEASE_SECRET`.
- `rcodesign` isn't installed anywhere yet (this sandbox or CI) — `packages/repacker`'s two
  `*.integration.spec.ts` real-signing tests and `bench:repack` all skip until
  `REPACKER_RCODESIGN_PATH`/`REPACKER_RCODESIGN_SHA256` point at a real binary somewhere.
  Deliberately not wired into CI by guessing a pinned download URL/sha256 — see
  `packages/repacker/README.md`'s Limitations section.
