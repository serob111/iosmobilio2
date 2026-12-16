# Design Web Status

This file is the status source for the `design-web` branch. The main stage-3 session owns
`docs/STATUS.md`; design work must not edit it.

## Current phase

The reduced-launch pricing/roadmap phase is complete (2026-12-16). Part A remains
complete; Part B editor work is isolated in design-part-b. Stop after the phase report.

## Completed Part A work

- Foundations (`f8fcff2`)
- Landing (`7bdcde8`)
- Pricing (`ae5294f`)
- Sign-in (`4f976c5`)
- Workspace (`584682a`)
- Projects (`8a19d10`)
- General 404 and expired preview (`ad564b2`)
- Legal pages (`175d912`)
- Magic-link email (`2b6ff08`)
- Part A copy and responsive-overflow regression coverage (`e1f5244`)

English/Russian desktop and mobile evidence is stored in `docs/design/implemented`.

## Part A review fixes

- Landing URL forms validate on submit and stack below 640px (`4dd5323`).
- Public pages share one header/footer (`41c2327`), with an accessible mobile menu
  (`e347f7b`).
- My apps uses the project icon endpoint, brand-color fallback, and localized relative
  time (`c94d68e`).
- Sign-in uses email-link wording and no unverified Google action (`c0557c1`).
- The localized hero headline uses responsive `clamp()` sizing (`1f3d033`).
- Public-page test fixtures were aligned with the shared chrome (`9037284`).

The requested landing, My apps, and sign-in evidence was recaptured from `next start`
after a successful production build with `E2E_USE_BUILD=1`; there is no development
toolbar in the images.

Final landing polish keeps both mobile URL forms at 52px, preserves the two intentional
English hero lines at desktop and mobile widths, and keeps the Russian dash attached to
its first line with a non-breaking space. The three landing images were recaptured from
the production build.

Locale detection is disabled: unprefixed routes always default to English, while the
language switcher keeps explicit Russian navigation in `/ru` and persists `NEXT_LOCALE`.
Magic-link and organization-invitation emails use that explicitly selected locale and
fall back to English without consulting `Accept-Language`. Playwright coverage for the
three requested routing cases is present but remains unrun pending the owner's signal.

## Approved pricing and native features

- `plans.ts` is the single catalog for plan prices, ordered feature lists and
  `available`/`soon` status (`c647220`). Only In-app purchases and Ads are marked soon.
- Pricing uses the approved monthly/yearly amounts and copy, renders every feature from
  that catalog, and keeps the founding offer disabled by default (`1223446`).
- The landing page includes the approved native-features section and reads its status
  from the same catalog (`7881f21`). Its Preview, Test on iPhone and Starter teaser
  prices also come from the catalog.
- Pricing includes the approved Face ID and billing-period questions (`204044b`).
- Final pricing review makes localized CTAs grow when copy wraps, balances the hero
  heading, and formats amounts with `Intl.NumberFormat` (`045c90d`).
- Native-feature Soon labels now share the neutral UI-kit `StatusBadge`; the social
  sign-in icon and the approved In-app purchases/Ads descriptions are in place.
- Localized prices use a non-breaking thousands separator, never wrap, and reduce the
  four-digit amount with `clamp()` when needed. All prices were checked in en/ru,
  monthly/yearly, at 1440px and 390px.

Production-build evidence is stored in `docs/design/implemented` as
`pricing-{monthly,yearly}-{1440-en,1440-ru,390-en}.png` and
`native-features-{1440-en,1440-ru,390-en}.png`.

## Branch infrastructure

- `AGENTS.md` defines the design-web boundary and report format (`8c2821c`).
- Playwright supports isolated web/API ports, database name, Redis database, S3 bucket,
  and opt-in production-build mode. Codex uses ports 3200/3211, PostgreSQL database
  `mobilio_design`, Redis database 5, and S3 bucket `mobilio-design`.
- `e2e/server.ts` remains the stage-3 implementation with only its listen port made
  configurable. A duplicate Next 16 server start was not reproduced in the isolated run.

## Latest review validation

Recorded on 2026-11-30 after the owner's full-run signal:

- typecheck: passed in all workspaces;
- lint: passed in all workspaces with no warnings;
- Vitest with `REQUIRE_LIVE_SERVICES=true`: API 675, shell 32, web 171, worker 51,
  apple 40, config 22, db 80, repacker 74, storage 30 passed; 4 platform-specific
  repacker tests skipped;
- Playwright against `next build`/`next start`: 10/10 passed with web/API ports
  3200/3211, PostgreSQL database `mobilio_design`, Redis database 5, and S3 bucket
  `mobilio-design`;
- production `next build`: passed; `pricing-yearly-1440-ru.png` was recaptured from
  `next start` on port 3200.

The full run used real local PostgreSQL, Redis, and MinIO. The build runner remained
fake; Apple services were not called.

## Prior full validation

Recorded on 2026-11-28 before Redis/S3 isolation was added; do not treat it as validation
of the latest infrastructure change:

- typecheck: passed in all workspaces;
- lint: passed in all workspaces;
- Vitest: 959 passed, 201 live-infrastructure tests skipped;
- Playwright: 8/8 passed against `next start`, local PostgreSQL/Redis/MinIO, and the fake
  build runner.

No real Apple service or GitHub Actions run was performed in that prior validation.


## Reduced-launch pricing and roadmap ? 2026-12-16

### Commits

- `65cd645`: catalog statuses for scanner, camera uploads, location and Starter deviceTools;
  updates status assertions without running packages/config tests.
- `4e45683`: Starter + TestFlight pricing, Pro/Agency Soon + Notify me, removal of the paid
  iPhone-test card/copy, two-card landing teaser. Preview remains free. Removed the future
  Mobilio Preview app from the current free-plan benefits. Legacy testOnIphone catalog
  data is retained for compatibility but no longer rendered publicly.
- `57dac79`: remove the obsolete test-plan styling branch found by TypeScript.
- `246ba54`: shared ten-card Coming soon section before landing FAQ, /roadmap and footer link.
- `0987118`: localized waitlist form, HTTP contract, validation/error states and MSW tests.
- `2bac17c`: production capture script and all six requested screenshots.
- design-part-b: `d2c37a1` carries statuses; `fba70b8` locks postponed settings even when a
  stored config has them enabled. Future-setting tests explicitly simulate release.

### Evidence

In docs/design/implemented:

- launch-pricing-1440-en.png
- launch-pricing-1440-ru.png
- launch-pricing-390-en.png
- coming-soon-1440-en.png
- coming-soon-1440-ru.png
- coming-soon-390-en.png

Captured by apps/web/e2e/capture-launch.mjs from next build / next start on isolated
port 3200. Reviewed all six images. Checked pricing, landing and roadmap in both
locales at 1440/390/320 with reduced motion and no horizontal overflow. Confirmed
roadmap precedes FAQ, Pro/Agency links reach /roadmap#notify, footer links work, and
mocked waitlist submissions succeed in both locales. No page errors observed.

### Validation

Only apps/web tests were run. design-web: 184/184 tests across 39 files, coverage
statements/lines 86.66%, branches 80.39%, functions 93.93%. Lint passed; production
build (including TypeScript) passed, with the existing middleware deprecation warning.
Shared config was built, not tested. design-part-b: 16 targeted editor tests passed;
lint/typecheck passed after regenerating Next route types for that branch.

The screenshot API and waitlist responses are fixtures, and Vitest uses MSW. No live
PostgreSQL, Redis, S3, Apple service or GitHub Actions verification was performed for
this phase. Production API/database code was not changed, and no migration was added.

### Waitlist handoff and deliberate design choices

[waitlist-contract.md](waitlist-contract.md) specifies POST /waitlist, email validation,
unique normalized email, atomic deduplication, interest IDs, public origin policy and
server rate limits. No endpoint exists in this branch. The UI is wired for that contract
and mocked only in verification; until the main session implements it, real submissions
show a retryable error, never a false success. No email is sent by this work.

Existing Vivid typography, lilac surfaces, rounded cards and buttons are reused. Pro
and Agency keep their catalog prices for reference but expose only a Notify me CTA.
Roadmap uses numbered cards; no exact screen was supplied. Original editor quick-action
screenshots document the prior phase and are superseded by the new launch availability.
