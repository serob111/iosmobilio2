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

## Env vars

| Var | Used by | Notes |
|---|---|---|
| `RCODESIGN_PATH` / `RCODESIGN_SHA256` | apps/worker (production) | The pinned `rcodesign` (`apple-codesign`) binary path + its sha256, checked on *every* call (`sign.ts`'s `assertPinnedBinary`), not just at startup. |
| `REPACKER_RCODESIGN_PATH` / `REPACKER_RCODESIGN_SHA256` | this package's own `*.integration.spec.ts` + `bench/repack.bench.ts` | Deliberately a different prefix than `RCODESIGN_*` above — the real `rcodesign` binary itself reads any `RCODESIGN_<FIELD>` env var as a signing-profile override and chokes on an unrelated one of the same shape being set. |
| `REQUIRE_RCODESIGN=true` | same tests/bench | Turns a missing `REPACKER_RCODESIGN_*` pair into a hard failure instead of a silent skip — same convention as `REQUIRE_LIVE_SERVICES` elsewhere in this repo. |
| `BENCH_REPACK_ITERATIONS` | `bench/repack.bench.ts` | How many real `repack()` runs to time before computing p50/p95. Defaults to 10. |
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
| `bench/repack.bench.ts` (`npm run bench:repack`) | Real `repack()` timed over several runs; asserts p95 under the ADR's <2-minute target. | **Yes** — soft-skips (prints a message, exits 0) otherwise. |

`test/fixtures/fixture-base-ipa.ts` builds the one synthetic "base.ipa" every test/bench
above uses — a real zip with a real `Info.plist`, a `mobilio/config.json` + `splash.png`,
and a 4-byte Mach-O magic-number stub standing in for a real executable.

### Running the real-signing tests/bench locally

```sh
export REPACKER_RCODESIGN_PATH=/path/to/rcodesign
export REPACKER_RCODESIGN_SHA256=$(sha256sum /path/to/rcodesign | cut -d' ' -f1)
npm run test --workspace=@mobilio/repacker       # now also runs the two *.integration.spec.ts files
npm run bench:repack                              # from the repo root, or --workspace=@mobilio/repacker
```

## Limitations

- **Neither this sandbox nor CI currently has `rcodesign` installed.** `.github/workflows/ci.yml`
  never sets `REPACKER_RCODESIGN_*`, so `sign.integration.spec.ts`, `repack.integration.spec.ts`,
  and `bench:repack` all silently skip there today — the same gap `sign.integration.spec.ts`
  already had before Фаза 6. Wiring a pinned `rcodesign` binary into CI (download URL +
  checksum) is deliberately **not** done as part of this work: that pin can't be verified
  from an environment that doesn't have the binary either, and a wrong one would silently
  break CI rather than silently skip it. Tracked here instead of guessed at.
- **The fixture's executable is a 4-byte Mach-O magic stub, not a real linked binary.**
  Every non-signing pipeline step treats it as an opaque file and doesn't care; whether
  `rcodesign sign` + `verify` genuinely accept it as a real signature target has not been
  confirmed in this sandbox (no `rcodesign` available to check). A comment in `sign.ts`
  (on the `--timestamp-url none` flag) indicates a real base `.ipa` fixture *has* been
  signed successfully against this same shape of stub before, which is reassuring but not
  a substitute for actually running `repack.integration.spec.ts` for real somewhere that
  has the binary.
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
