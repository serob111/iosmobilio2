#!/usr/bin/env tsx
/**
 * npm run bench:repack — runs the real repack() pipeline (real rcodesign sign+verify,
 * same as test/repack.integration.spec.ts) against the Фаза 6 fixture base.ipa
 * repeatedly, and asserts the resulting p50/p95 wall-clock duration against the <2-
 * minute target set by [[2026-11-21-repack-not-full-build-for-adhoc]] (the ADR that
 * chose repack-from-shell over a full from-source build specifically to hit that
 * target). This is a real, timed run of the actual pipeline — not a simulated/
 * estimated number — same "real repack, real rcodesign" requirement as the Фаза 6
 * integration test, and the same REPACKER_RCODESIGN_PATH/SHA256 gate.
 *
 * Soft-skips (exit 0, clear message) when rcodesign isn't configured, same convention
 * as every *.integration.spec.ts REQUIRE_* gate in this repo — set
 * REQUIRE_RCODESIGN=true to turn that into a hard failure instead (e.g. once CI
 * actually has rcodesign installed and this is expected to always run for real).
 */
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { repack } from '../src/repack.js';
import { buildFixtureBaseIpa } from '../test/fixtures/fixture-base-ipa.js';

const execFileAsync = promisify(execFile);

const P95_TARGET_MS = 120_000; // the ADR's <2-minute target
const ITERATIONS = Number(process.env.BENCH_REPACK_ITERATIONS ?? 10);

const rcodesignPath = process.env.REPACKER_RCODESIGN_PATH;
const rcodesignSha256 = process.env.REPACKER_RCODESIGN_SHA256;
const hasRcodesign = Boolean(rcodesignPath) && Boolean(rcodesignSha256);

const VALID_CONFIG = {
  id: 'bench',
  name: 'Bench Mobilio',
  slug: 'bench-mobilio',
  bundleId: 'am.mobilio.t.bench',
  source: { type: 'url', url: 'https://bench-mobilio.example' },
  theme: { primary: '#2563EB', background: '#FFFFFF', statusBar: 'dark' },
  tabs: [{ title: 'Home', icon: 'home', path: '/' }],
  features: { offline: true, share: true, deepLinks: true, pullToRefresh: true, push: false },
  allowedDomains: ['bench-mobilio.example'],
  trial: true,
};

function percentile(sortedMs: number[], p: number): number {
  const index = Math.min(sortedMs.length - 1, Math.ceil((p / 100) * sortedMs.length) - 1);
  return sortedMs[Math.max(0, index)]!;
}

async function makeSquarePng(size: number): Promise<Buffer> {
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 0.5 } } })
    .png()
    .toBuffer();
}

async function main(): Promise<void> {
  if (!hasRcodesign) {
    const message = 'REPACKER_RCODESIGN_PATH/REPACKER_RCODESIGN_SHA256 are not set — skipping bench:repack (no real rcodesign to time against).';
    if (process.env.REQUIRE_RCODESIGN === 'true') {
      throw new Error(`REQUIRE_RCODESIGN=true but ${message}`);
    }
    console.log(message);
    return;
  }

  const dir = mkdtempSync(join(tmpdir(), 'repacker-bench-'));
  try {
    const certPath = join(dir, 'bench.crt');
    const keyPath = join(dir, 'bench.key');
    const p12Path = join(dir, 'bench.p12');
    const p12Password = 'repacker-bench-only-password';

    await execFileAsync(rcodesignPath!, [
      'generate-self-signed-certificate',
      '--person-name',
      'Repacker Bench',
      '--pem-filename',
      join(dir, 'bench'),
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

    const { baseIpaPath, baseSha256 } = await buildFixtureBaseIpa(dir);
    const icon = await makeSquarePng(1024);
    const rcodesign = { binaryPath: rcodesignPath!, expectedSha256: rcodesignSha256! };

    const totalDurationsMs: number[] = [];
    const stepTotals = new Map<string, number>();

    console.log(`Running repack() ${ITERATIONS} times against the Фаза 6 fixture base.ipa...`);
    for (let i = 0; i < ITERATIONS; i++) {
      const workDir = join(dir, `work-${i}`);
      const outputIpaPath = join(dir, `out-${i}.ipa`);
      const start = performance.now();
      const result = await repack({
        baseIpaPath,
        baseSha256,
        workDir,
        outputIpaPath,
        rawConfig: VALID_CONFIG,
        iconPng1024: icon,
        bundleId: 'am.mobilio.t.bench',
        displayName: 'Bench Mobilio',
        shortVersion: '1.0.0',
        buildNumber: String(i),
        teamId: 'ABCDE12345',
        provisioningProfile: Buffer.from('fake provisioning profile bytes — bench never talks to Apple'),
        signing: { p12Path, p12Password },
        rcodesign,
      });
      const durationMs = performance.now() - start;
      totalDurationsMs.push(durationMs);
      for (const timing of result.timings) {
        stepTotals.set(timing.step, (stepTotals.get(timing.step) ?? 0) + timing.durationMs);
      }
      console.log(`  run ${i + 1}/${ITERATIONS}: ${durationMs.toFixed(0)}ms`);
    }

    const sorted = [...totalDurationsMs].sort((a, b) => a - b);
    const p50 = percentile(sorted, 50);
    const p95 = percentile(sorted, 95);
    const mean = totalDurationsMs.reduce((sum, ms) => sum + ms, 0) / totalDurationsMs.length;

    console.log('\nPer-step average duration (ms):');
    for (const [step, total] of stepTotals) {
      console.log(`  ${step}: ${(total / ITERATIONS).toFixed(1)}`);
    }
    console.log(`\np50: ${p50.toFixed(0)}ms  p95: ${p95.toFixed(0)}ms  mean: ${mean.toFixed(0)}ms  target: p95 < ${P95_TARGET_MS}ms`);

    if (p95 >= P95_TARGET_MS) {
      throw new Error(`p95 (${p95.toFixed(0)}ms) is not under the ${P95_TARGET_MS}ms target`);
    }
    console.log('PASS — p95 is under the <2-minute target.');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
