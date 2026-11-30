/**
 * Shared gate for every real-rcodesign-signing consumer in this package
 * (sign.integration.spec.ts, repack.integration.spec.ts, bench/repack.bench.ts).
 *
 * Set REPACKER_RCODESIGN_PATH to the binary's path (and REPACKER_RCODESIGN_SHA256 to
 * its sha256, matching production's own pinned-binary check in src/sign.ts).
 * Deliberately NOT named RCODESIGN_* — rcodesign itself reads any RCODESIGN_<FIELD> env
 * var as a signing-profile config override (confirmed: it rejected a run with
 * RCODESIGN_PATH set, "UnknownField(\"path\", [...])" — the real binary feeding our own
 * test env var back into its config parser), so this package's own env vars for the
 * same binary need a non-colliding prefix.
 *
 * Locally (a bare dev machine, including this repo's own Windows sandbox, which has no
 * rcodesign at all), missing credentials just skip — real-signing coverage isn't
 * expected to exist there. In CI (`CI=true`, set by every CI provider including GitHub
 * Actions) or with REQUIRE_REAL_SIGNING=true explicitly, the same gap is a hard failure:
 * CI is exactly where this is expected to actually run for real, not silently skip
 * forever — see .github/actions/install-rcodesign, which installs it for every job that
 * needs this to be true.
 */
const rcodesignPath = process.env.REPACKER_RCODESIGN_PATH;
const rcodesignSha256 = process.env.REPACKER_RCODESIGN_SHA256;
export const hasRcodesign = Boolean(rcodesignPath) && Boolean(rcodesignSha256);

const inCi = process.env.CI === 'true';
const explicitlyRequired = process.env.REQUIRE_REAL_SIGNING === 'true' || process.env.REQUIRE_RCODESIGN === 'true';

if (!hasRcodesign) {
  if (inCi || explicitlyRequired) {
    const reason = inCi ? 'CI=true' : 'REQUIRE_REAL_SIGNING=true';
    throw new Error(
      `${reason} but REPACKER_RCODESIGN_PATH/REPACKER_RCODESIGN_SHA256 are not set — real rcodesign signing must actually run here, not skip.`,
    );
  }
  // eslint-disable-next-line no-console -- deliberate, visible skip reason, not a stray debug log
  console.log(
    '[repacker] Skipping real-rcodesign-signing coverage: REPACKER_RCODESIGN_PATH/REPACKER_RCODESIGN_SHA256 are not set, and neither CI=true nor REQUIRE_REAL_SIGNING=true forced this to be required. ' +
      'This is expected on a bare local dev machine; it would be an error in CI (see .github/actions/install-rcodesign).',
  );
}

export const REPACKER_RCODESIGN_PATH = rcodesignPath;
export const REPACKER_RCODESIGN_SHA256 = rcodesignSha256;
