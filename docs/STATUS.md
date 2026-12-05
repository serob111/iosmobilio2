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
  build-id-keyed link — tracked under item 6 of the plan below (`6fd5cd7`).

**Next**: the one remaining repack-stage item is device-level verification — confirm a
repacked `.ipa` actually installs and launches on a real iPhone via the manifest/install
endpoints. Blocked on hardware + a real Apple Developer account (see Open questions
below) — this is the only thing left that genuinely can't be done from a sandbox or CI;
everything else (including real signing and the real BullMQ/API/S3 pipeline) is now
verified for real, not mocked or assumed.

## Parallel branch: design-web — merged

`design-web` tracked vérstka (layout/markup) of "часть A" against the Vivid design exports in
`docs/design` (sourced from `mobilio-design-docs/`) — developed independently of the repack
work above. Merged into `stage-3` via
[PR #5](https://github.com/serob111/iosmobilio2/pull/5) (`3801f07`); its own
`organizations.segment` migration was renumbered from `0030` to `0032` during that merge
to resolve a clash with stage-3's own `0030`/`0031` (`6ed5869`) — re-verified afterward on a
clean database: all 33 migrations (`0000`–`0032`) apply in order with no errors, and a
second `db:migrate` run against the same database is a clean no-op (idempotent).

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
