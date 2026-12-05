# @mobilio/repacker

Repacks a pre-built shell `.ipa` into a client-specific, signed one — the "Ad Hoc" path
that replaced a ~10-minute GitHub Actions build-from-source with a target of under 2
minutes on an ordinary Linux box. See
[[2026-11-21-repack-not-full-build-for-adhoc]] for why this exists instead of a full
Expo/Xcode build per client, and `docs/ARCHITECTURE.md` for how it fits alongside the
`appstore`/GitHub Actions `BuildRunner` (the two paths coexist; this package is only used
by the `adhoc`/repack one).

## Architecture

```
shell_releases (one global, versioned "base.ipa" — built once, ahead of time)
        │  fetched + sha256-verified, cached on local disk (apps/worker's base-ipa-cache.ts)
        ▼
repack(input) — packages/repacker/src/repack.ts, 11 timed steps:
  checksum → validateConfig → extract → identity → icons → [splash] → config
  → entitlements → provisioningProfile → sign → verify → archive
        ▼
a signed, client-specific .ipa, uploaded to S3 by apps/worker
        ▼
apps/api's public install endpoint (manifest.plist + install.ipa) — what an iPhone
actually hits via the itms-services:// link apps/web renders
```

`repack()` itself is pure file I/O + one external process (`rcodesign`) — it never talks
to Postgres, Redis, S3, or Apple's API directly. The orchestration that *does* (fetching
the active `shell_releases` row, downloading/caching the base `.ipa`, calling
`@mobilio/apple` for a bundle id + Ad Hoc provisioning profile, uploading the result,
writing `builds.step_timings` incrementally) lives in `apps/worker/src/repack-job.ts`'s
`processRepackJob`, which is this package's one real caller in production.

Each of the 11 steps above maps to the handful of user-facing stages
`apps/web/components/editor/BuildsBlock.tsx` actually shows (preparing, registering the
app with Apple, getting a profile for your iPhones, building, signing, uploading) — see
that file's `STEP_GROUPS` map. The internal step names here are never meant to reach an
end user; only the grouped, translated labels are.

## Release process (shell_releases)

The "base" `.ipa` every repack starts from is built and activated independently of any
client build, via two separate GitHub Actions workflows (deliberately two, not one — a
base build finishing CI should never go live without someone deciding to activate it):

1. **`build-shell-base.yml`** — `git push` a `shell-v<version>` tag (or dispatch it
   manually). Builds `apps/shell` on macOS (the only platform that can produce a real
   `Assets.car`), registers the resulting `.ipa` + its sha256 as a new, *inactive*
   `shell_releases` row.
2. **`activate-shell-release.yml`** — manually dispatched with the exact version to
   activate. Flips that row's `is_active` flag; every repack from then on fetches it via
   `shell_releases_app_access`'s own always-open RLS policy (`shell_releases` has no
   tenant concept at all — see `packages/db/migrations/0021_shell_releases_rls.sql`).

`repack()` never knows or cares which release is active — that's resolved once, by
`processRepackJob`, before `repack()` is ever called.

### `shell-fixture-real-v1` — the real base used by bench-repack

A one-off base `.ipa` from an actual `build-shell-base.yml` run (`2026.11.20-test5`,
Xcode 26.6, 8 real nested frameworks), published as a GitHub Release asset — distinct
from `shell_releases` (the live, activatable row a real repack fetches) and from the
synthetic Mach-O fixture `test/fixtures/fixture-base-ipa.ts` builds. It exists purely
so `bench-repack`'s two Фаза 6 budgets are asserted against something with real size
and real framework-signing cost, not just a ~1KB stub. `test/fixtures/
real-base-manifest.json` pins its release tag, asset name, and sha256; `.github/
scripts/fetch-real-base-ipa.mjs` downloads and re-verifies that sha256 before any
bench touches it. Never activated as a `shell_releases` row — it only ever flows
through `REPACKER_REAL_BASE_IPA_PATH`.

## Env vars

| Var | Used by | Notes |
|---|---|---|
| `RCODESIGN_PATH` / `RCODESIGN_SHA256` | apps/worker (production) | The pinned `rcodesign` (`apple-codesign`) binary path + its sha256, checked on *every* call (`sign.ts`'s `assertPinnedBinary`), not just at startup. |
| `REPACKER_RCODESIGN_PATH` / `REPACKER_RCODESIGN_SHA256` | this package's own `*.integration.spec.ts` + `bench/repack.bench.ts` (and apps/worker's `repack-pipeline.*.test.ts`) | Deliberately a different prefix than `RCODESIGN_*` above — the real `rcodesign` binary itself reads any `RCODESIGN_<FIELD>` env var as a signing-profile override and chokes on an unrelated one of the same shape being set. Set automatically in CI by `.github/actions/install-rcodesign`. |
| `REQUIRE_REAL_SIGNING=true` (or `CI=true`, set by every CI provider automatically) | same tests/bench | Turns a missing `REPACKER_RCODESIGN_*` pair into a hard failure instead of a silent skip — same convention as `REQUIRE_LIVE_SERVICES` elsewhere in this repo. `CI=true` alone is already enough; this exists for forcing the same behavior locally. |
| `BENCH_REPACK_ITERATIONS` | `bench/repack.bench.ts` | How many real `repack()` runs to time before computing p50/p95. Defaults to 10. |
| `REPACKER_REAL_BASE_IPA_PATH` | `bench/repack-real-base.bench.ts` (and apps/worker's `repack-pipeline-real-base.bench.test.ts`) | Local path to the real, macOS-compiled `apps/shell` base `.ipa` — download it with `.github/scripts/fetch-real-base-ipa.mjs` (verifies sha256 against `test/fixtures/real-base-manifest.json`'s pinned value). Soft-skips like `REPACKER_RCODESIGN_*` above when unset. |
| `REQUIRE_REAL_BASE=true` (or `CI=true`) | same real-base bench/test | Turns a missing `REPACKER_REAL_BASE_IPA_PATH` into a hard failure instead of a silent skip — same convention as `REQUIRE_REAL_SIGNING` above. |
| `BENCH_REPACK_REAL_BASE_ITERATIONS` | `bench/repack-real-base.bench.ts` | Same as `BENCH_REPACK_ITERATIONS`, for the real-base run. Defaults to 10. |
| `REPACK_ENABLED`, `REPACK_CONCURRENCY`, `REPACK_CACHE_DIR`, `ASC_*`, `SIGNING_P12_*`, `ASC_DISTRIBUTION_CERT_ID`, `APPLE_TEAM_ID`, `PROVISIONING_PROFILE_KEY` | apps/worker (production) | Everything `processRepackJob`'s caller needs that isn't this package's own concern — see `apps/worker/.env.example`. |

Also needs `openssl` on `$PATH` wherever the `*.integration.spec.ts`/bench self-signed-cert
helpers run (not needed in production — `signing.p12Path`/`p12Password` there come from a
real Apple-issued `.p12`, never generated at runtime).

## Testing

| File | What it covers | Needs rcodesign? |
|---|---|---|
| `test/*.spec.ts` (icons, splash, info-plist, config-bundle, entitlements, provisioning, checksum, extract/archive, errors, `sign.spec.ts`) | Each pipeline step in isolation. | No. |
| `test/repack.spec.ts` | The full orchestrator, `signBundle`/`verifyBundle` mocked. | No. |
| `test/sign.integration.spec.ts` | Real `rcodesign` subprocess (argv, pinned-sha check, password-file handling, exit-code mapping), including a real sign+verify against the fixture `.app` (see below). | **Yes** — `describe.skipIf`s otherwise. |
| `test/repack.integration.spec.ts` | The one test that runs the *entire* pipeline with nothing mocked, including real sign+verify — Фаза 6's "real end-to-end repack integration test." | **Yes** — `describe.skipIf`s otherwise. |
| `bench/repack.bench.ts` (`npm run bench:repack`) | Real `repack()` timed over several runs against the synthetic fixture; asserts p95 ≤60s ("worker's own work" budget). | **Yes** — soft-skips (prints a message, exits 0) otherwise, or hard-fails under `CI=true`/`REQUIRE_REAL_SIGNING=true`. |
| `bench/repack-real-base.bench.ts` (`npm run bench:repack:real`) | Same, against the real `shell-fixture-real-v1` base `.ipa` — this is the run the ≤60s budget is actually gated on in CI. Prints per-step p50/p95, base size, signed-binary count. | **Yes** — plus a real base `.ipa` (`REPACKER_REAL_BASE_IPA_PATH`); same soft-skip/hard-fail split, independently, via `REQUIRE_REAL_BASE`/`CI=true`. |
| `apps/worker/test/repack-pipeline.integration.test.ts` | The genuinely full path: a real spawned apps/api process → `RepackRunner` → real BullMQ → a real worker → real `repack()`+`rcodesign` → real S3 → `done` → `manifest.plist`/`install.ipa` (Apple mocked). | **Yes**. |
| `apps/worker/test/repack-pipeline.bench.test.ts` | Same real path, 10x against the synthetic fixture, asserting p95 ≤120s (creation-to-`done` budget, includes queue/HTTP overhead `bench:repack` deliberately excludes). | **Yes**. |
| `apps/worker/test/repack-pipeline-real-base.bench.test.ts` | Same, against the real `shell-fixture-real-v1` base `.ipa` — the run the ≤120s budget is actually gated on in CI. | **Yes**, plus a real base `.ipa`. |

`test/fixtures/fixture-base-ipa.ts` builds the one synthetic "base.ipa" every test/bench
above uses — a real zip with a real `Info.plist`, a `mobilio/config.json` + `splash.png`,
and `test/fixtures/minimal-macho-executable`: a genuinely valid, signable Mach-O
executable (Go cross-compiled to darwin/amd64, no macOS SDK needed — see that file's own
`.README.md` for the exact reproducible build+verify steps). Confirmed by actually
running real `rcodesign sign`/`verify` against it: `no problems detected!` — a 4-byte
Mach-O magic-number stub was tried first and real rcodesign rejected it outright
("Malformed entity: bytes size is smaller than a Mach-o header"), closing a gap this
file used to flag as unverified.

### Running the real-signing tests/bench locally

```sh
export REPACKER_RCODESIGN_PATH=/path/to/rcodesign
export REPACKER_RCODESIGN_SHA256=$(sha256sum /path/to/rcodesign | cut -d' ' -f1)
npm run test --workspace=@mobilio/repacker       # now also runs the two *.integration.spec.ts files
npm run bench:repack                              # from the repo root, or --workspace=@mobilio/repacker

# Against the real shell-fixture-real-v1 base.ipa, not the synthetic fixture:
node .github/scripts/fetch-real-base-ipa.mjs /tmp/real-base.ipa
export REPACKER_REAL_BASE_IPA_PATH=/tmp/real-base.ipa
npm run bench:repack:real
```

CI runs all of this for real too — `.github/actions/install-rcodesign` (used by
`ci.yml`'s `build` and `bench-repack` jobs) downloads the pinned `apple-codesign`
release, verifies it three ways, and exports these same env vars automatically;
`bench-repack` also downloads and sha256-verifies the real `shell-fixture-real-v1`
base `.ipa` before running the real-base bench/test pair. Real numbers from a real CI
run against the synthetic fixture: `bench:repack` p95 227ms (budget ≤60s);
`apps/worker/test/repack-pipeline.bench.test.ts`'s creation-to-`done` p95 547ms (budget
≤120s) — see `docs/STATUS.md`'s repack section for the linked run, which also has the
real-base numbers both budgets are actually gated on.

## Limitations

- **No real Apple Developer account yet** (see `docs/STATUS.md`'s open questions) — every
  signing credential in this package's own tests/bench is a locally-generated self-signed
  cert, never a real Apple-issued one. `ensureBundleId`/`ensureAdHocProfile` (the actual
  App Store Connect API calls) live in `@mobilio/apple`, not here, and are mocked in every
  test that touches `processRepackJob`.
- **Device-level verification is still outstanding.** Nothing in this package (or its
  tests) proves a repacked `.ipa` actually *installs and launches* on a real iPhone via
  the manifest/install endpoints — that needs a real device and is explicitly the next
  step after Фаза 6 in `docs/STATUS.md`, not something a sandbox or CI run can do.
- **`manifest.plist` needs `build.shortVersion`**, which only a real repack build
  (`processRepackJob`, via direct DB access) ever sets — `apps/web/e2e/repack-journey.spec.ts`
  documents this directly: it can drive a build to `done` via the test-only FakeRunner and
  verify `install.ipa` responds for real, but can't exercise `manifest.plist` the same way.
