/**
 * Shared gate for the real-base-.ipa bench scripts (bench/repack-real-base.bench.ts,
 * apps/worker's repack-pipeline-real-base.bench.test.ts) — mirrors
 * require-rcodesign.ts's own CI/local split exactly, for the same reason: a bare
 * local dev machine has no reason to have the ~11MB real base.ipa
 * (`.github/scripts/fetch-real-base-ipa.mjs` downloads it from the
 * `shell-fixture-real-v1` GitHub Release) sitting on disk, so a missing path there
 * just skips. In CI (`CI=true`) or with REQUIRE_REAL_BASE=true explicitly, the same
 * gap is a hard failure — the real-base run is what the Фаза 6 budgets are actually
 * gated on, not an optional extra.
 *
 * Set REPACKER_REAL_BASE_IPA_PATH to the downloaded file's path.
 */
const realBaseIpaPath = process.env.REPACKER_REAL_BASE_IPA_PATH;
export const hasRealBaseIpa = Boolean(realBaseIpaPath);

const inCi = process.env.CI === 'true';
const explicitlyRequired = process.env.REQUIRE_REAL_BASE === 'true';

if (!hasRealBaseIpa) {
  if (inCi || explicitlyRequired) {
    const reason = inCi ? 'CI=true' : 'REQUIRE_REAL_BASE=true';
    throw new Error(
      `${reason} but REPACKER_REAL_BASE_IPA_PATH is not set — the real-base bench must actually run here, not skip. See .github/scripts/fetch-real-base-ipa.mjs.`,
    );
  }
  // eslint-disable-next-line no-console -- deliberate, visible skip reason, not a stray debug log
  console.log(
    '[repacker] Skipping the real-base-.ipa bench: REPACKER_REAL_BASE_IPA_PATH is not set, and neither CI=true nor REQUIRE_REAL_BASE=true forced this to be required. ' +
      'This is expected on a bare local dev machine; it would be an error in CI.',
  );
}

export const REPACKER_REAL_BASE_IPA_PATH = realBaseIpaPath;
