import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractZip } from '../src/extract.js';
import { readInfoPlist } from '../src/info-plist.js';
import { repack } from '../src/repack.js';
import { buildFixtureBaseIpa } from './fixtures/fixture-base-ipa.js';

const execFileAsync = promisify(execFile);

// Same gate/convention as test/sign.integration.spec.ts — this is the one test in the
// package that runs repack()'s real sign+verify steps (no vi.mock('../src/sign.js') at
// all, unlike test/repack.spec.ts), so it needs the exact same real rcodesign binary.
const rcodesignPath = process.env.REPACKER_RCODESIGN_PATH;
const rcodesignSha256 = process.env.REPACKER_RCODESIGN_SHA256;
const hasRcodesign = Boolean(rcodesignPath) && Boolean(rcodesignSha256);
if (!hasRcodesign && process.env.REQUIRE_RCODESIGN === 'true') {
  throw new Error('REQUIRE_RCODESIGN=true but REPACKER_RCODESIGN_PATH/REPACKER_RCODESIGN_SHA256 are not set');
}

async function makeSquarePng(size: number): Promise<Buffer> {
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 0.5 } } })
    .png()
    .toBuffer();
}

const VALID_CONFIG = {
  id: 'p1',
  name: 'Cafe Mobilio',
  slug: 'cafe-mobilio',
  bundleId: 'am.mobilio.t.cafe',
  source: { type: 'url', url: 'https://cafe-mobilio.example' },
  theme: { primary: '#2563EB', background: '#FFFFFF', statusBar: 'dark' },
  tabs: [{ title: 'Home', icon: 'home', path: '/' }],
  features: { offline: true, share: true, deepLinks: true, pullToRefresh: true, push: false },
  allowedDomains: ['cafe-mobilio.example'],
  trial: true,
};

/**
 * The only test in this package that runs the FULL repack() pipeline — checksum,
 * validateConfig, extract, identity, icons, config, entitlements, provisioningProfile,
 * sign, verify, archive — with nothing mocked, including a real `rcodesign sign` +
 * `rcodesign verify` subprocess invocation. test/repack.spec.ts mocks signBundle/
 * verifyBundle deliberately (so the rest of the suite runs without needing rcodesign
 * installed at all); this is the one place that doesn't, closing the gap Фаза 6 called
 * out: "a real end-to-end repack integration test." Skips (or hard-fails under
 * REQUIRE_RCODESIGN=true) exactly like test/sign.integration.spec.ts when rcodesign
 * isn't configured — see packages/repacker/README.md's Limitations section for why
 * neither this sandbox nor CI currently has it installed.
 */
describe.skipIf(!hasRcodesign)('repack() end-to-end (real rcodesign)', () => {
  let dir: string;
  let p12Path: string;
  const p12Password = 'repacker-e2e-test-only-password';

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'repacker-e2e-itest-'));
    const certPath = join(dir, 'test.crt');
    const keyPath = join(dir, 'test.key');
    p12Path = join(dir, 'test.p12');

    // Same self-signed-cert recipe as test/sign.integration.spec.ts (not a real Apple-
    // issued certificate — this test only needs rcodesign to produce *a* signature and
    // then accept it as internally consistent, not a chain Apple's own servers trust).
    await execFileAsync(rcodesignPath!, [
      'generate-self-signed-certificate',
      '--person-name',
      'Repacker E2E Integration Test',
      '--pem-filename',
      join(dir, 'test'),
    ]);
    await execFileAsync('openssl', [
      'pkcs12',
      '-export',
      '-legacy',
      '-out',
      p12Path,
      '-inkey',
      keyPath,
      '-in',
      certPath,
      '-passout',
      `pass:${p12Password}`,
    ]);
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it(
    'produces a signed, verifiable .ipa from a fixture base.ipa, with every step timed and in order',
    async () => {
      const { baseIpaPath, baseSha256 } = await buildFixtureBaseIpa(dir);
      const workDir = join(dir, 'work');
      const outputIpaPath = join(dir, 'out.ipa');
      const icon = await makeSquarePng(1024);

      const result = await repack({
        baseIpaPath,
        baseSha256,
        workDir,
        outputIpaPath,
        rawConfig: VALID_CONFIG,
        iconPng1024: icon,
        bundleId: 'am.mobilio.t.cafe',
        displayName: 'Cafe Mobilio',
        shortVersion: '1.2.3',
        buildNumber: '7',
        teamId: 'ABCDE12345',
        provisioningProfile: Buffer.from('fake provisioning profile bytes — this test never talks to Apple'),
        signing: { p12Path, p12Password },
        rcodesign: { binaryPath: rcodesignPath!, expectedSha256: rcodesignSha256! },
      });

      expect(result.outputIpaPath).toBe(outputIpaPath);
      expect(result.timings.map((t) => t.step)).toEqual([
        'checksum',
        'validateConfig',
        'extract',
        'identity',
        'icons',
        'config',
        'entitlements',
        'provisioningProfile',
        'sign',
        'verify',
        'archive',
      ]);
      for (const timing of result.timings) {
        expect(timing.durationMs).toBeGreaterThanOrEqual(0);
      }
      const totalMs = result.timings.reduce((sum, t) => sum + t.durationMs, 0);
      // Phase 5's own ADR ([[2026-11-21-repack-not-full-build-for-adhoc]]) targets a
      // sub-2-minute repack — a single run against this tiny fixture should be orders of
      // magnitude under that; bench/repack.bench.ts is what actually asserts the real
      // p50/p95 target over many iterations, this is just a sanity ceiling.
      expect(totalMs).toBeLessThan(60_000);

      const extractDir = join(dir, 'verify-extract');
      await extractZip(outputIpaPath, extractDir);
      const appDir = join(extractDir, 'Payload', 'Base.app');
      const plist = await readInfoPlist(join(appDir, 'Info.plist'));
      expect(plist.CFBundleIdentifier).toBe('am.mobilio.t.cafe');
      expect(plist.CFBundleShortVersionString).toBe('1.2.3');
      expect(readFileSync(join(appDir, 'embedded.mobileprovision'), 'utf8')).toContain('fake provisioning profile');
    },
    // Real rcodesign sign+verify subprocess calls, not mocked — generous but bounded.
    60_000,
  );
});
