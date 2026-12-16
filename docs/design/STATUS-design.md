# Design Web Status

This file is the status source for the `design-web` branch. The main stage-3 session owns
`docs/STATUS.md`; design work must not edit it.

## Current phase

Part B is complete. Stop after this phase report; the full repository/service run awaits
the owner's signal. Part A remains complete (see its screen list below).
The branch was synchronized with `origin/stage-4` at `105813b`.

The compatibility fix `252a00d` was pushed as [PR #7](https://github.com/serob111/iosmobilio2/pull/7),
`design-web` to `stage-4`. Part B commits remain local so this PR contains only that fix.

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


## Part B editor — completed 2026-12-11

### Commits

- Compatibility infrastructure: `252a00d` — canonical native IDs, landing icons/copy,
  fixtures; jest-axe was already declared and installed. Web coverage passed 175 tests.
- General, editor navigation and App Store Soon: `6c68ff4` — five sections and live preview.
- Appearance: `804a275` — icon, launch, onboarding, offline, internal domains and persistence.
- Features: `db25c65` — canonical cards, plan/status badges, settings, permission copy,
  scanner preview and server field errors.
- Test on iPhone: `3b742ae` — Vivid presentation of the existing build/install flow.
- Responsive review: `2900ddf` — account header, readable mobile tab fields, field errors,
  preview sizing and targeted production screenshot verification.

### Contract and service boundary

- Added optional `nativeScreens.launch.showName` and `nativeScreens.offline.message`
  in packages/config, as approved by the owner. They persist through existing config PUTs
  and render in the web preview; shell consumption remains a stage-4 integration task.
- Config parsing retains existing error strings and additionally provides structured
  `{path, code}` issues. Project/draft validation responses and the HTTP exception filter
  expose those issues; the web client associates them with localized field errors.
- No database schema changes or migrations. No build/repack/release code changed.
- Face ID sign-in intentionally has only its toggle and the approved file-upload
  explanation. File download and verification await the phase-2 endpoint.

### Visual evidence and deliberate differences

All files below are in `docs/design/implemented/`, captured from `next build` / `next start`:

- `editor-general-{1440,390}-en.png`
- `editor-appearance-{1440,390}-en.png`
- `editor-features-{1440,390}-en.png`
- `editor-test-iphone-{1440,390}-en.png`
- `editor-app-store-{1440,390}-en.png`
- `editor-features-1440-ru.png`
- `editor-features-expanded-1440-{en,ru}.png` — socialSignIn and quickActions expanded.

The explicit brief takes precedence over the reference layout: preview is on the right
on desktop and below the form on mobile; five editor sections replace the combined mockup.
Mobile navigation wraps. Editable tab labels and ordering actions make the form taller
than the static mockup. Saving remains explicit through the existing PUT. The preview
uses the website content, not a decorative mock storefront. Features has no supplied
screen and follows Foundations colors, typography, panels and controls.

### Validation and limits

- apps/web typecheck and lint: passed.
- apps/web Vitest with coverage, after final responsive changes: **184/184**, 38 files.
  Coverage: statements/lines 86.92%, branches 82.14%, functions 93.93%.
- Production Next build: passed (existing middleware deprecation warning).
- Targeted Playwright script `apps/web/e2e/capture-editor.mjs`: passed all five sections
  in en/ru at 1440, 390 and 320; no horizontal overflow or browser errors. Reduced motion
  enabled. Expanded social/quick-action settings, schema-validated PUT and /try verified.
- Vitest uses MSW/fakes; production screenshots use API/site fixtures with the real config
  schema. This is not the full Playwright integration suite. No real local PostgreSQL,
  Redis, S3, Apple service or GitHub Actions verification was performed for Part B.
- Full monorepo tests and live-service E2E remain unrun pending the owner's signal.

Visual review details: [design-qa.md](design-qa.md).


## Reduced launch scope ? 2026-12-16

Owner decision supersedes the original Part B feature availability and expanded
quick-actions screenshots. Scanner, camera uploads, location, rating prompt, quick
actions and analytics now join purchases/ads as inactive Soon cards. The catalog
change was cherry-picked as `d2c37a1` from design-web `65cd645`.

Previously enabled postponed settings are also hidden; saved configuration values
are preserved. Available Face ID/social sign-in/push settings remain editable.
The 16 targeted editor tests pass; future settings tests explicitly simulate release
inside their fixture. No native runtime or real service testing was performed.
Public pricing/roadmap changes and six new production screenshots belong to design-web.
