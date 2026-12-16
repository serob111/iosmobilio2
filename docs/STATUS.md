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

### Этап 3 — repack + вёрстка части A (v0.3.0) — closed

Tag **`v0.3.0`**, shipped via **PR #6** (`032ed86`, 2026-12-05, `stage-3` → `main`),
branched into `stage-4` from the same merge commit. Two independent tracks, both
closed by this tag:

- **repack**: replaced the ~10-minute GitHub Actions macOS build-from-source with
  repacking a pre-built shell `.ipa` — unzip, patch Info.plist/config/icon/splash,
  re-sign with `rcodesign`, re-zip, under 2 minutes, runnable on an ordinary Linux box.
- **вёрстка части A** (`design-web`, merged via **PR #5** `3801f07`): landing, pricing,
  sign-in, workspace/claim, projects dashboard, not-found/preview-expired, legal pages,
  HTML+text magic-link email, a full Foundations UI kit — against the Vivid design
  exports in `docs/design`, en/ru throughout. Pricing/features catalog
  (`packages/config/src/plans.ts`) is the single source of truth for both: Preview
  (free), Test on iPhone ($29 once), Launch ($29/mo or $199/yr), Growth ($69/mo or
  $590/yr), Agency ($199/mo or $1990/yr). Its `NATIVE_FEATURES` list is already marked
  `available` in config/UI — the actual `apps/shell` implementation is what stage-4
  below builds.

Repack detail (through `c9869ab`, then re-verified against a real base.ipa by `740d58d`):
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
  integration test (`test/repack.integration.spec.ts`); `npm run bench:repack`; a new
  `POST /builds/:id/progress` runner callback; a Playwright E2E test for the full "Test
  on iPhone" flow; and `packages/repacker/README.md` (`e17cec9`, `c9869ab`).
- **rcodesign actually installed and run for real now — CI included, not just this
  sandbox** (`e01fe58`, `d616dab`, `ef6db1e`, `1c655d8`). The real binary (apple-codesign
  0.29.0, `x86_64-unknown-linux-musl`, verified three ways — against its own pin, the
  release's published `SHA256SUMS`, and the actually-downloaded bytes —
  `.github/actions/install-rcodesign`) immediately rejected Фаза 6's original fixture
  executable (a 4-byte Mach-O magic stub) with a real parsing error — confirmed, not
  hypothetical. Replaced with a genuinely valid Mach-O (`test/fixtures/minimal-macho-executable`,
  Go cross-compiled to darwin/amd64, no macOS SDK needed): real `rcodesign sign` +
  `verify` now return "no problems detected!" A new real end-to-end pipeline test
  (`apps/worker/test/repack-pipeline.integration.test.ts`) proves the actual production
  path — POST build → `RepackRunner` → real BullMQ queue → a real worker → real
  `repack()`+`rcodesign` → real S3 upload → `done` → `manifest.plist` (correct bundle
  id/version) → `install.ipa` serving the exact stored bytes — Apple mocked (no real
  account yet), nothing else. `ci.yml`'s `build` job installs rcodesign so this runs for
  real on every push, not just locally; a new `bench-repack` job asserts both Фаза 6
  performance budgets against the real pipeline:
  - `bench:repack` (repack()'s own work): **p95 227ms** vs. a ≤60s budget.
  - `repack-pipeline.bench.test.ts` (creation → `done`, full HTTP+queue path): **p95
    547ms** vs. a ≤120s budget.

  Both ~100-260x under budget, on a real run, in real CI:
  [run 46481753328](https://github.com/serob111/iosmobilio2/actions/runs/46481753328) —
  `build` ✅, `bench-repack` ✅. Confirmed again on the very next (docs-only) push:
  [run 46483018806](https://github.com/serob111/iosmobilio2/actions/runs/46483018806).
- **bench-repack now gates both Фаза 6 budgets on a real base.ipa, not just the
  synthetic fixture.** A real, macOS-compiled `apps/shell` base from an actual
  `build-shell-base.yml` run (`2026.11.20-test5`, Xcode 26.6, 10.9 MiB, 9 signed
  binaries — 1 main executable `MobilioShell` + 8 frameworks) is published as the
  [`shell-fixture-real-v1`](https://github.com/serob111/iosmobilio2/releases/tag/shell-fixture-real-v1)
  GitHub Release asset (sha256 `4d34b27d30912a51c18eba35b382b466567c3b9149232f37e8b04a7867aaaee9`,
  pinned in `packages/repacker/test/fixtures/real-base-manifest.json`).
  `.github/scripts/fetch-real-base-ipa.mjs` downloads and re-verifies it in CI before
  two new real-base runs (`bench:repack:real`,
  `apps/worker/test/repack-pipeline-real-base.bench.test.ts`) — these are the runs
  each budget is actually gated on now (`REQUIRE_REAL_BASE=true`/`CI=true` hard-fails
  a missing real base instead of silently skipping); the synthetic-fixture runs stay
  as a fast smoke check alongside them.

  Real numbers from a real CI run against the real base
  ([run a8ccefe](https://github.com/serob111/iosmobilio2/actions/runs/47537461654),
  `build` ✅, `bench-repack` ✅):
  - `bench:repack:real` (repack()'s own work): **p50 1717ms / p95 1741ms** vs. a
    ≤60s budget — per-step p50/p95 (ms): checksum 11.6/17.9, validateConfig 0.9/2.3,
    extract 242.1/271.2, identity 1.3/5.0, icons 32.2/34.3, config 0.4/0.5,
    entitlements 1.7/4.3, provisioningProfile 0.2/0.2, **sign 446.6/456.0**,
    verify 51.4/58.6, **archive 914.1/940.8** (sign+archive dominate, as expected
    with 9 real binaries and a 10.9 MiB zip vs. the synthetic fixture's one).
  - `repack-pipeline-real-base.bench.test.ts` (creation → `done`, full HTTP+queue
    path): **p50 2072ms / p95 2607ms** vs. a ≤120s budget.

  Both still >20x under budget against the real base (vs. ~100-260x against the
  synthetic one) — comfortably inside the <2-minute target, now proven against
  something with real size and real per-framework signing cost, not a ~1KB stub.
- `drafts_cleanup`/`preview_links_cleanup` (the other two migrator-cleanup policies the
  `builds_watchdog` audit flagged as also broader than their function needed) narrowed
  to SELECT+DELETE the same way; the one test that relied on the removed INSERT grant
  now creates its already-expired fixture via a real ~200ms TTL instead of a privilege
  bypass. `apps/worker` full suite: 20/20 clean runs after (`bf9f2b0`).
- `POST /builds/:id/progress` auth boundary proved explicitly: no token → 404 (not
  401 — same guard as `/start`/`/ipa`/`/fail`, deliberately uniform, see
  `build-runner.guard.ts`), session-cookie-only → 404, malformed `stepTimings` → 400.
  Also proved, by running it, that the `:id` in the URL isn't independently checked
  against the token-resolved build for ANY runner callback — identity is 100%
  token-derived (`6ee2ccb`).
- Noted, not yet implemented: the Ad Hoc install link needs to become token-based
  (random token, sha256 stored, expiry + revocation) instead of today's bare
  build-id-keyed link — tracked under the Ad Hoc item of the plan below (`6fd5cd7`).

One item deliberately left open past this tag: device-level verification — confirm a
repacked `.ipa` actually installs and launches on a real iPhone via the manifest/install
endpoints. Blocked on hardware + a real Apple Developer account (see Open questions
below); tracked against the Ad Hoc item in the plan below, not this stage.

## Current stage: Оболочка — native features in the base shell (`stage-4`)

Branched from `v0.3.0` (`032ed86`). Goal: every native capability in this launch's scope
— [[2026-12-16-launch-scope-ios-android-march]]: Face ID lock + sign-in, social
sign-in, deep links, push — actually implemented in `apps/shell`, each toggled
per-project via `config.features`, with repack adding only the Info.plist permission
strings/entitlements a given project's enabled features actually need. Scanner, camera/
photo uploads, location, rating prompt, Quick Actions, and analytics are all marked
`soon` in the pricing catalog (`packages/config/src/plans.ts`'s `NATIVE_FEATURES`) and
deferred to after launch — see [[2026-12-15-defer-rating-quickactions-analytics-post-launch]]
and [[2026-12-16-launch-scope-ios-android-march]] — their `config.features` schema
exists but is unused by `apps/shell`. Working phase-by-phase; each phase ends with a
phase report + a `docs/STATUS.md` update before `/clear`. Scope boundary: `apps/web`
layout/editor work is Codex's (`design-web` successor) — this stage only adds the
API/contract a new editor screen would need, not the screen itself. **This stage is
iOS-only; the next stage brings Android onto the same `apps/shell` codebase** — any
platform-specific behavior landing in Фазы 4-5 should sit behind an interface Android
can implement separately, the way `socialSignIn.ts`'s `supportsHttpsCallback` already
takes `platformOS`/`platformVersion` as parameters rather than reading `Platform.*`
inline.

Phases (full spec for Фазы 2–5 verbatim in [[stage-4-shell]]):

### Фаза 1 — schema + infrastructure — done (`0f72ae1`..`99fa6bc`)

- **`packages/config/src/features.ts`**: `NATIVE_FEATURE_IDS` is now the one canonical
  id list — `faceIdLock`, `faceIdSignIn`, `socialSignIn`, `scanner`, `cameraUploads`,
  `location`, `ratingPrompt`, `quickActions`, `analytics`, `push` — reused by both
  `ProjectConfigSchema.features` (schema.ts) and `plans.ts`'s `NATIVE_FEATURES`
  catalog, with each permission-bearing feature carrying its own `usageText: {en, ru}`
  and sensible defaults. `test/features-catalog-sync.test.ts` asserts the two can't
  drift apart again (`0f72ae1`). **Renamed three existing catalog ids to match the
  schema** (`faceId` → split into `faceIdLock`+`faceIdSignIn`, `cameraPhotos` →
  `cameraUploads`, `pushNotifications` → `push`) and added the previously-missing
  `quickActions` — **breaks `apps/web`'s `NativeFeaturesSection.tsx` icon map and two
  test fixtures** (`test/components/ProjectEditor.test.tsx`,
  `test/lib/apiClient.test.ts`); not fixed here (Codex's lane), see the Фаза 1 report
  for the exact file/line list.
- **Minimum iOS version**: 15.1 overall, with `socialSignIn`'s
  `ASWebAuthenticationSession` https-callback runtime-gated to 17.4+ (Safari fallback
  below that) — [[2026-12-05-min-ios-version-https-callback-gate]] (`3a3b193`).
- **`packages/repacker`**: new `permissions.ts`, wired into `repack()` as its own
  timed step — adds/removes `NSFaceIDUsageDescription`/`NSCameraUsageDescription`/
  `NSPhotoLibraryUsageDescription`/`NSLocationWhenInUseUsageDescription` per enabled
  feature (two documented precedence rules where two features share one key), plus
  localized `en.lproj`/`ru.lproj` `InfoPlist.strings`. `entitlements.ts`'s associated
  domains now also carry a `webcredentials:` entry when `faceIdSignIn` is enabled,
  alongside the existing `applinks:` one for `deepLinks` (`41aa8e1`).
- **`apps/shell`**: `PrivacyInfo.xcprivacy` via a new `withMobilioPrivacyManifest.js`
  config plugin (same pattern as the two existing bundle/icon plugins) — declares the
  four Required Reason API categories this base's dependencies actually call (each
  verified against Apple's published approved-reasons table, not guessed); no
  collected-data-types yet (nothing compiled collects data until Фаза 3's analytics)
  (`350d82a`). `ConfigSource` interface + `BundledConfigSource`/`StaticConfigSource`
  (both live) + `RemoteConfigSource` (stubbed, injected-fetch, mock-tested — not wired
  in yet, no caller until Mobilio Preview exists) (`99fa6bc`).
- i18n (en default, ru only on a Russian device) was already fully in place before
  this phase — confirmed, not re-touched.
- [[2026-12-05-mobilio-preview-appstore-review-requirements]]: why Mobilio Preview's
  own App Store submission needs this stage's native features (guideline 4.2) and a
  `RemoteConfigSource` (`3a3b193`).

### Фаза 2 — Face ID + sign-in — done (`3262920`..`c1edc34`)

- **`faceIdLock`**: `apps/shell/src/lock/` — `faceIdLock.ts` (pure `shouldLockOnLaunch`/
  `shouldLockAfterBackground`, `authenticate()` wrapping `expo-local-authentication`'s
  `authenticateAsync` with `disableDeviceFallback: false` — the device passcode fallback
  the spec asked for is iOS's own built-in behavior there, not extra code), `useAppLock`
  (an `AppState` `background`→`active` transition re-locks past
  `afterBackgroundMinutes`; deliberately ignores `inactive`, which iOS also reports for
  transient interruptions like the Face ID prompt itself), `LockScreen` (app-styled,
  theme/name from config), `AppLockGate` wrapping the whole `<Stack>` in
  `app/_layout.tsx` — every launch with `onLaunch: true` locks immediately, including
  first run, matching the spec literally (`3262920`).
- **`faceIdSignIn` (API half)**: `apps/api/src/projects/aasa.ts` — `buildAasaDocument`
  (the exact `apple-app-site-association` JSON a client hosts at
  `/.well-known/apple-app-site-association`: `applinks` when `deepLinks` is on,
  `webcredentials` when `faceIdSignIn` is on, our own `APPLE_TEAM_ID` since every client
  is signed under Mobilio's Ad Hoc account today) and `checkClientAasa` (fetches the
  client's real file via `safeFetch`, confirms it actually grants this app's appID).
  `GET .../aasa` + `GET .../aasa/status?refresh=` (Redis-cached 10 min,
  `AasaCheckCacheService`) added to `ProjectsModule` — the status function for the
  editor the spec asked for; the editor screen itself is Codex's (`e8b9331`).
  `APPLE_TEAM_ID` isn't provisioned yet (see Open questions), so this 500s until it is —
  expected, not a bug, same posture as `packages/apple`'s own env validation.
  No shell-side code needed beyond what Фаза 1 already wired (webcredentials
  entitlement + WKWebView's own Keychain/AutoFill — "just works" once the entitlement
  and AASA agree).
- **`socialSignIn`**: `apps/shell/src/auth/socialSignIn.ts` — intercepts WebView
  navigation to `accounts.google.com`/`appleid.apple.com`/`facebook.com`'s
  `/dialog/oauth` (extensible `PROVIDER_MATCHERS` list), resolves the client-domain
  callback target from the provider URL's own `redirect_uri`/`redirect_url`/`continue`
  param (never invents one), and on iOS 17.4+ (`supportsHttpsCallback`) runs it through
  **expo-web-browser's own `openAuthSessionAsync(..., { preferUniversalLinks: true })`**
  — confirmed by reading `node_modules/expo-web-browser/ios/WebAuthSession.swift` that
  this is exactly `ASWebAuthenticationSession.Callback.https` on iOS 17.4+/macOS 14.4+
  under the hood. **No bespoke Expo Modules API native module was written** — the spec's
  "if a native module is needed, build one" condition turned out not to apply:
  expo-web-browser is already a shell dependency and already implements this exact
  mechanism. Below 17.4, or when no callback target resolves, falls back to a plain
  Safari open with a clear in-app message (en/ru). Wired into
  `WebViewScreen.tsx`'s `onShouldStartLoadWithRequest`, loading the resulting callback
  URL back into the WebView via a small piece of state so the client's site finishes
  sign-in in its own session (`c1edc34`).
- **Real correctness fix found while implementing socialSignIn**: Apple validates
  `ASWebAuthenticationSession`'s https callback against the *same* Shared Web
  Credentials relationship (`webcredentials:` associated domain + the client's AASA
  `webcredentials` section) that `faceIdSignIn`'s autofill uses — there's no separate
  associated-domains service type for it. Фаза 1's `resolveAssociatedDomains` only
  granted `webcredentials:` when `faceIdSignIn.enabled`, so a project with
  `socialSignIn` enabled but not `faceIdSignIn` would have shipped a build where the
  https callback silently could never fire. Fixed: `webcredentialsDomains` is now
  granted when *either* feature is enabled (`0725342`).
- Tests: `apps/shell` 90/90 (faceIdLock 13, useAppLock 6, socialSignIn 22, rest
  pre-existing), coverage 98.5%/93.9%/100%/98.5% (stmts/branch/funcs/lines) on the
  newly-covered files, all ≥80%. `apps/api` 600 passed / 98 skipped (live-infra, as
  usual) / 1 pre-existing failure unrelated to this phase (`scripts/migrate-legacy-
  projects.spec.ts` — `DATABASE_URL` set in this sandbox with no live Postgres behind
  it; not touched by this phase). `packages/repacker` 98/104 (6 skipped — no live
  `rcodesign` locally, same as always). `apps/shell`/`apps/api`/`packages/repacker`
  typecheck and lint clean.
- **Not verified for real**: no live Apple Developer account yet (`APPLE_TEAM_ID`/ASC
  credentials not provisioned — see Open questions), so AASA generation/check and the
  socialSignIn https-callback path are verified by unit tests + reading Apple's/Expo's
  own source only, not against a real device, a real client domain, or a real OAuth
  provider. The native Swift side of `openAuthSessionAsync` itself is Expo's own
  shipped, already-tested code, not something this phase wrote — lower risk than a
  from-scratch native module would have been, but still only exercised for real once
  Фаза 5 builds `shell-v0.2.0` and it's tried against an actual signed app.
- **Two post-Фаза-2 follow-ups, done ahead of Фаза 3** (`df792cc`, `064bcf7`):
  `config.features.socialSignIn` gained `callbackPaths` (defaulted to the popular
  providers' usual return paths — every client site has its own OAuth return address,
  so `extractCallbackTarget` no longer accepts *any* path on an allowed domain, only
  one in this list) and `preferEphemeralSession` (default `true`, threaded through to
  `openAuthSessionAsync` so the native session doesn't share Safari's cookies/Keychain
  autofill across unrelated client apps by default). Separately, `buildAasaDocument`/
  `checkClientAasa` (`apps/api/src/projects/aasa.ts`) now require the AASA
  `webcredentials` section for `socialSignIn` the same way they already did for
  `faceIdSignIn` — both rely on the same Shared Web Credentials relationship, so a
  project with only `socialSignIn` enabled was previously reporting AASA as satisfied
  with nothing to check, even though the https callback needs it. Started
  `docs/device-checklist.md` with the three `socialSignIn` device-behaviors to verify
  once Фаза 5 has a real build (session closes itself after the callback, sign-in
  persists in the WebView across a restart, pre-17.4 Safari fallback).

### Фаза 3 — remaining features (reduced to Sentry only) — done (`2ca61bc`..`0b1ea46`, PR #7 `14dc9c3`)

**Scope reduced twice.** First (owner decision, 2026-12-15 —
[[2026-12-15-defer-rating-quickactions-analytics-post-launch]]): ships scanner,
camera/photo uploads + location in-WebView, and shell Sentry; `ratingPrompt`,
`quickActions`, `analytics` move to "After launch". Then (owner decision, 2026-12-16 —
[[2026-12-16-launch-scope-ios-android-march]], setting the launch date/scope): scanner,
cameraUploads, and location are *also* deferred — **this phase ships Sentry only**.
`config.features` schema for every deferred feature stays exactly as Фаза 1 shipped it,
just unused by `apps/shell`. `expo-store-review`/`expo-quick-actions` removed from
`apps/shell/package.json` at the first reduction (`2ca61bc`); `expo-camera`/
`expo-location` implemented then removed at the second (`6c9ba60` added them +
scanner/cameraUploads/location, `0b1ea46` reverted that work — see "After launch" for
what the reverted implementation looked like, recoverable from `6c9ba60` if this scope
changes again).

- **Sentry** (`apps/shell/src/lib/sentry.ts`): `initSentry`, called from
  `app/_layout.tsx` with `EXPO_PUBLIC_SENTRY_DSN` (`src/lib/env.ts`, baked in at
  base-shell build time, no-op until configured). `scrubSentryEvent` strips user data,
  cookies, and query strings/fragments from both the top-level request and every
  breadcrumb before anything reaches Sentry — this is a shell repacked per client, not
  one client's own app, so a client's site content/tokens must never leak into our
  error stream. Source-map upload wired via `@sentry/react-native/expo` in
  `app.config.ts` (only added when `SENTRY_ORG`/`SENTRY_PROJECT` are set) and
  `build-shell-base.yml`'s env (`SENTRY_ORG`/`SENTRY_PROJECT`/`SENTRY_AUTH_TOKEN` at
  prebuild time for `sentry-cli`, `EXPO_PUBLIC_SENTRY_DSN` at archive/bundle time) —
  **unverified against a real Xcode build**, same posture as every other
  not-yet-provisioned credential in this workflow.
- Tests, final state after the scanner/cameraUploads/location revert: `apps/shell`
  105/105 (was 90 after Фаза 2, peaked at 117 with scanner/camera/location included,
  settled at 105 after removing them), coverage on the `vitest.config.ts`-listed
  pure-logic files 98.78%/94.73%/100%/98.78% (stmts/branch/funcs/lines). `packages/config`
  33/33. `apps/shell`/`packages/config` typecheck and lint clean.
- **PR #7** (`design-web` → `stage-4`, merged `14dc9c3`): fixed the Фаза-1-documented
  `apps/web`/`packages/config` breakage from the `NATIVE_FEATURE_IDS` rename
  (`NativeFeaturesSection.tsx`'s icon map, two test fixtures) — this was Codex's lane,
  not touched directly by this phase, confirmed green after merging. Also marked
  `ratingPrompt`/`quickActions`/`analytics` as `soon` (not `available`) in the
  `NATIVE_FEATURES` pricing catalog (`7883935`) — the catalog-side counterpart to this
  phase's shell-side deferral, landed independently but consistent with it.
- Full-repo read after merging PR #7: `apps/shell` 117/117, `packages/config` 33/33,
  `apps/web` tests pass (incl. the three previously-failing files), `apps/api` 610
  passed/90 skipped (live-infra)/0 failed, typecheck clean across `apps/shell`,
  `packages/config`, `apps/api`, `apps/web`. `packages/db`/`packages/storage`/
  `apps/api`'s builds/preview/shell-releases coverage gates still read low locally —
  entirely from live-Postgres/Redis/S3-gated integration tests skipping in this
  sandbox, not from anything touched this phase. Playwright e2e not run (a conflicting
  local `next dev` was already bound to port 3000, not a missing-infra condition).
- **Not verified for real**: Sentry source-map upload (no Sentry project provisioned —
  see Open questions), not run against an actual Xcode build.

### Фаза 4 — site analyzer + review readiness — not started

Short app name + brand-color extraction from a client's site, an App Store
review-readiness check (tab bar, offline screen, external links in Safari, privacy
policy, 4.8 Face ID/social-without-Apple warning). **Readiness condition changed**
(owner decision, 2026-12-16 — [[2026-12-16-launch-scope-ios-android-march]]): "≥2
native features enabled" is replaced with "at least one of faceIdLock, faceIdSignIn,
socialSignIn, push" — exactly this launch's native-feature subset, since scanner/
cameraUploads/location/ratingPrompt/quickActions/analytics are all deferred and "2 of
everything" no longer makes sense as a threshold.

### Фаза 5 — new base + verification — not started

`shell-v0.2.0` via `build-shell-base.yml`, a real-base repack integration test
across three feature configs (minimal/level-1/all), updated `shell-fixture-real`
bench fixture, `docs/device-checklist.md` for manual per-feature iPhone
verification.

## Plan, in order

Dated per the schedule set 2026-12-16 —
[[2026-12-16-launch-scope-ios-android-march]] — which **supersedes the 2026-12-05
schedule below it in this file's history**: launch is now a single combined iOS+Android
release straight to each client's own App Store/Google Play listing, not
Mobilio-Preview-then-Ad-Hoc-then-client-publish. Ad Hoc and Mobilio Preview move to
"After launch" rather than sitting on the critical path.

1. **Оболочка — native features, iOS** (current, `stage-4`, see above) — **by
   2026-12-23**
2. Android shell + Android build (new stage, not yet started — same `apps/shell`
   codebase, see the Фаза 1-5 phase breakdown above for what needs an
   Android-equivalent: `faceIdLock`/biometric lock, `faceIdSignIn`-equivalent via
   Credential Manager + Digital Asset Links, `socialSignIn`, deep links, push via FCM,
   a repack-equivalent pipeline or a from-source build) — **2026-12-24 – 2027-01-09**
3. production infrastructure (Hetzner VPS, domains, TLS) — **2027-01-12 – 2027-01-16**
4. App Store (TestFlight test) + Google Play (internal testing) publication, **on each
   client's own developer account** — **2027-01-19 – 2027-02-06**
5. push notifications (APNs + FCM) — **2027-02-09 – 2027-02-16**
6. Paddle, Starter tier only — **2027-02-16 – 2027-02-23** — pricing approved, see
   [[2026-11-30-pricing-approved]]
7. device verification (real iPhone + real Android device) — **2027-02-23 – 2027-03-06**
8. **launch — ~mid-March 2027**

Previously pending items re-homed, not dropped:
- The install-link token-based-ness item (`manifest.plist`/`install.ipa` should use a
  random token with only its sha256 stored, expiry + revocation, instead of today's
  bare build-id-keyed link) only matters once Ad Hoc comes back post-launch — moved to
  "After launch" below.
- The device-level verification item (repacked `.ipa` actually installs/launches on a
  real iPhone) is now step 7 above, for both platforms, not Ad-Hoc-specific.

## After launch

Deferred by owner decision — [[2026-12-16-launch-scope-ios-android-march]] (which also
folds in [[2026-12-15-defer-rating-quickactions-analytics-post-launch]]'s earlier,
narrower deferral). `config.features` schema for every native feature below already
exists (Фаза 1); none of it is implemented in `apps/shell` for this launch.

- **Ad Hoc distribution and no-Apple-account testing** (the `testOnIphone` plan) —
  `packages/repacker`/`RepackRunner`/`build-ipa.yml` are kept, not developed further
  for now. Includes the install-link token-based-ness item noted above.
- **Mobilio Preview** — Mobilio's own first App Store submission, deferred entirely;
  see [[2026-12-05-mobilio-preview-appstore-review-requirements]] for why it needed
  this stage's native features when it was still scheduled early.
- **scanner**: `expo-camera` barcode scanning, a tab or floating button, in-app/Safari/
  `codeUrlTemplate` routing. **Already implemented once, then reverted** —
  `apps/shell/src/scanner/` at commit `6c9ba60`, removed at `0b1ea46`; resurrect from
  there rather than rewriting from scratch when this comes back.
- **cameraUploads/location**: `<input type="file">` + `navigator.geolocation` working
  in-WebView when enabled, blocked (not just silently denied — see the Фаза 3 note
  above on why a disabled feature can't just let the native prompt fire) when disabled.
  **Already implemented once, then reverted** — `apps/shell/src/bridge/webApiGuards.ts`
  at `6c9ba60`, removed at `0b1ea46`.
- **ratingPrompt**: `expo-store-review` after N launches/M days, Apple's own rate
  limits, not shown in Ad Hoc builds.
- **quickActions**: dynamic home-screen icon shortcuts (`expo-quick-actions` or a
  custom Expo Modules API module), tapping one opens a URL in the app.
- **analytics**: anonymous install id (no IDFA/tracking), install/open/page_view
  events, a public per-project-key ingest endpoint in `apps/api` (no cookie, excluded
  from CSRF, rate-limited by key+IP), daily aggregates for the dashboard, and the App
  Privacy disclosure that comes with it.
- **behaviorPush/personalPush** (`PLANS.growth`'s `soon` entries): push targeted by
  in-app behavior or a specific user, vs. this launch's broadcast-only push.
- **inAppPurchases/ads**: no tier assigned yet, per
  [[2026-11-30-shell-base-native-features-list]].
- **Growth and Agency plan tiers**: Paddle/billing for `PLANS.growth`/`PLANS.agency` —
  this launch sells Starter (`PLANS.launch`) only.
- **TV platforms** (tvOS/Android TV) — no code or prior decision for these; recorded
  here only as explicitly out of scope for this launch.

## Open questions / blocked on the owner

- Sentry project for the shell (DSN + org/project/auth token for source map upload) —
  not yet provisioned; `initSentry` (apps/shell/src/lib/sentry.ts) and
  `build-shell-base.yml`'s source-map-upload wiring are both no-ops until it is.
- Google Play Developer account (for a client to publish to, and for whatever Mobilio
  needs internally to test the Android build) — not yet provisioned; no decision on
  record yet for the Android equivalent of
  [[2026-11-22-adhoc-mobilio-account-appstore-client-account]]'s Apple-side split.
- Android signing: keystore generation/storage approach, and how `packages/apple`'s
  App Store Connect API client gets an Android/Google Play equivalent (service account
  JSON key) — not decided yet.
- FCM project/credentials for Android push (APNs already covered by
  [[2026-11-20-push-direct-apns]]; no equivalent decision for FCM yet).
- Apple Developer account for Mobilio (Ad Hoc distribution) — not yet provisioned.
- Distribution certificate `.p12` + its password.
- App Store Connect API key (issuer ID, key ID, `.p8`).
- Paddle account (Merchant of Record setup).
- Production domains (main site + `PREVIEW_PROXY_DOMAIN` wildcard; the latter also needs a
  [Public Suffix List](https://publicsuffix.org/submit/) submission before public launch).
- GitHub repository secrets still needed for a real (non-test) deploy: `API_PUBLIC_URL`,
  `SHELL_RELEASE_SECRET`.
