#!/usr/bin/env tsx
/**
 * npm run bench:repack — runs the real repack() pipeline (real rcodesign sign+verify,
 * same as test/repack.integration.spec.ts) against the Фаза 6 fixture base.ipa
 * repeatedly, and asserts the resulting p95 wall-clock duration against the ≤60s
 * "worker's own work" budget — one of the two Фаза 6 thresholds (the other, the
 * ≤120s full creation-to-done budget covering queue dispatch + HTTP overhead too, is
 * asserted by the separate full-pipeline integration test/CI bench job, not here). Both
 * budgets sit comfortably inside the <2-minute target set by
 * [[2026-11-21-repack-not-full-build-for-adhoc]] — this is a real, timed run of the
 * actual pipeline, not a simulated/estimated number.
 *
 * Gating (hasRcodesign / CI=true / REQUIRE_REAL_SIGNING=true) lives in
 * ../test/require-rcodesign.ts, shared with both *.integration.spec.ts files — hard
 * fails in CI instead of silently skipping.
 */
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { repack } from '../src/repack.js';
import { buildFixtureBaseIpa } from '../test/fixtures/fixture-base-ipa.js';
import { hasRcodesign, REPACKER_RCODESIGN_PATH as rcodesignPath, REPACKER_RCODESIGN_SHA256 as rcodesignSha256 } from '../test/require-rcodesign.js';

const execFileAsync = promisify(execFile);

const P95_TARGET_MS = 60_000; // Фаза 6's "worker's own work" budget
const ITERATIONS = Number(process.env.BENCH_REPACK_ITERATIONS ?? 10);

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
  // ../test/require-rcodesign.js already threw (CI=true/REQUIRE_REAL_SIGNING=true) if
  // this gap should have been fatal — reaching here with !hasRcodesign only ever means
  // a legitimate local skip, already logged by that module.
  if (!hasRcodesign) {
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
    const stepDurationsMs = new Map<string, number[]>();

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
        const list = stepDurationsMs.get(timing.step) ?? [];
        list.push(timing.durationMs);
        stepDurationsMs.set(timing.step, list);
      }
      console.log(`  run ${i + 1}/${ITERATIONS}: ${durationMs.toFixed(0)}ms`);
    }

    const sorted = [...totalDurationsMs].sort((a, b) => a - b);
    const p50 = percentile(sorted, 50);
    const p95 = percentile(sorted, 95);
    const mean = totalDurationsMs.reduce((sum, ms) => sum + ms, 0) / totalDurationsMs.length;

    console.log('\nPer-step p50/p95 (ms):');
    console.log('step'.padEnd(20) + 'p50'.padStart(10) + 'p95'.padStart(10));
    for (const [step, durations] of stepDurationsMs) {
      const stepSorted = [...durations].sort((a, b) => a - b);
      console.log(step.padEnd(20) + percentile(stepSorted, 50).toFixed(1).padStart(10) + percentile(stepSorted, 95).toFixed(1).padStart(10));
    }
    console.log(`\nTOTAL p50: ${p50.toFixed(0)}ms  p95: ${p95.toFixed(0)}ms  mean: ${mean.toFixed(0)}ms  target: p95 < ${P95_TARGET_MS}ms (Фаза 6's "worker's own work" budget)`);

    if (p95 >= P95_TARGET_MS) {
      throw new Error(`p95 (${p95.toFixed(0)}ms) is not under the ${P95_TARGET_MS}ms target`);
    }
    console.log('PASS — p95 is under the 60s worker-work budget.');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
