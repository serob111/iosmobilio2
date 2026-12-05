#!/usr/bin/env tsx
/**
 * npm run bench:repack:real — same real repack() pipeline as bench/repack.bench.ts
 * (real rcodesign sign+verify), but against the real, macOS-compiled apps/shell
 * base.ipa published as the `shell-fixture-real-v1` GitHub Release asset, instead of
 * the synthetic Mach-O fixture. This is the run bench-repack's two Фаза 6 budgets are
 * actually gated on in CI — the synthetic-fixture run stays as a fast smoke check,
 * this one proves the real, ~11MB, multi-framework base.
 *
 * Gating (hasRcodesign/hasRealBaseIpa, CI=true/REQUIRE_REAL_SIGNING=true/
 * REQUIRE_REAL_BASE=true) lives in ../test/require-rcodesign.ts and
 * ../test/require-real-base.ts.
 */
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, statSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { repack } from '../src/repack.js';
import { sha256File } from '../src/checksum.js';
import { loadRealBaseManifest } from '../test/fixtures/real-base-manifest.js';
import { hasRcodesign, REPACKER_RCODESIGN_PATH as rcodesignPath, REPACKER_RCODESIGN_SHA256 as rcodesignSha256 } from '../test/require-rcodesign.js';
import { hasRealBaseIpa, REPACKER_REAL_BASE_IPA_PATH as realBaseIpaPath } from '../test/require-real-base.js';

const execFileAsync = promisify(execFile);

const P95_TARGET_MS = 60_000; // Фаза 6's "worker's own work" budget
const ITERATIONS = Number(process.env.BENCH_REPACK_REAL_BASE_ITERATIONS ?? 10);

const VALID_CONFIG = {
  id: 'bench-real',
  name: 'Bench Mobilio Real',
  slug: 'bench-mobilio-real',
  bundleId: 'am.mobilio.t.bench.real',
  source: { type: 'url', url: 'https://bench-mobilio-real.example' },
  theme: { primary: '#2563EB', background: '#FFFFFF', statusBar: 'dark' },
  tabs: [{ title: 'Home', icon: 'home', path: '/' }],
  features: { offline: true, share: true, deepLinks: true, pullToRefresh: true, push: false },
  allowedDomains: ['bench-mobilio-real.example'],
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

function writeStepSummary(lines: string[]): void {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  appendFileSync(summaryPath, lines.join('\n') + '\n');
}

async function main(): Promise<void> {
  // ../test/require-rcodesign.js / ../test/require-real-base.js already threw
  // (CI=true/REQUIRE_REAL_SIGNING=true/REQUIRE_REAL_BASE=true) if a gap here should
  // have been fatal — reaching here with either missing only ever means a legitimate
  // local skip, already logged by those modules.
  if (!hasRcodesign || !hasRealBaseIpa) {
    return;
  }

  const manifest = await loadRealBaseManifest();
  const baseIpaPath = realBaseIpaPath!;
  const baseSha256 = await sha256File(baseIpaPath);
  const baseSizeBytes = statSync(baseIpaPath).size;
  const signedBinaryCount = manifest.nestedBundles.length + 1; // +1 for the main executable

  const dir = mkdtempSync(join(tmpdir(), 'repacker-bench-real-'));
  try {
    const certPath = join(dir, 'bench.crt');
    const keyPath = join(dir, 'bench.key');
    const p12Path = join(dir, 'bench.p12');
    const p12Password = 'repacker-bench-real-only-password';

    await execFileAsync(rcodesignPath!, [
      'generate-self-signed-certificate',
      '--person-name',
      'Repacker Bench Real',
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

    const icon = await makeSquarePng(1024);
    const rcodesign = { binaryPath: rcodesignPath!, expectedSha256: rcodesignSha256! };

    const totalDurationsMs: number[] = [];
    const stepDurationsMs = new Map<string, number[]>();

    console.log(`Base .ipa: ${baseIpaPath} (${(baseSizeBytes / (1024 * 1024)).toFixed(1)} MiB, sha256 ${baseSha256}, ${signedBinaryCount} signed binaries: 1 main executable + ${manifest.nestedBundles.length} frameworks)`);
    console.log(`Running repack() ${ITERATIONS} times against the real shell-fixture-real-v1 base.ipa...`);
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
        bundleId: 'am.mobilio.t.bench.real',
        displayName: 'Bench Mobilio Real',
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

    const stepRows: string[] = [];
    console.log('\nPer-step p50/p95 (ms) — real base.ipa:');
    console.log('step'.padEnd(20) + 'p50'.padStart(10) + 'p95'.padStart(10));
    for (const [step, durations] of stepDurationsMs) {
      const stepSorted = [...durations].sort((a, b) => a - b);
      const stepP50 = percentile(stepSorted, 50);
      const stepP95 = percentile(stepSorted, 95);
      console.log(step.padEnd(20) + stepP50.toFixed(1).padStart(10) + stepP95.toFixed(1).padStart(10));
      stepRows.push(`| ${step} | ${stepP50.toFixed(1)} | ${stepP95.toFixed(1)} |`);
    }
    console.log(`\nTOTAL p50: ${p50.toFixed(0)}ms  p95: ${p95.toFixed(0)}ms  mean: ${mean.toFixed(0)}ms  target: p95 < ${P95_TARGET_MS}ms (Фаза 6's "worker's own work" budget, checked against the REAL base)`);

    writeStepSummary([
      '### bench:repack:real — real base.ipa, repack() own work (p95 ≤ 60s budget)',
      '',
      `- base.ipa: ${baseIpaPath.split(/[\\/]/).pop()}, ${(baseSizeBytes / (1024 * 1024)).toFixed(1)} MiB, sha256 \`${baseSha256}\``,
      `- signed binaries per repack: ${signedBinaryCount} (1 main executable + ${manifest.nestedBundles.length} frameworks)`,
      '',
      '| step | p50 (ms) | p95 (ms) |',
      '|---|---|---|',
      ...stepRows,
      `| **TOTAL** | **${p50.toFixed(1)}** | **${p95.toFixed(1)}** |`,
      '',
      `p95 ${p95.toFixed(0)}ms vs ≤${P95_TARGET_MS}ms budget: ${p95 < P95_TARGET_MS ? 'PASS' : 'FAIL'}`,
    ]);

    if (p95 >= P95_TARGET_MS) {
      throw new Error(`p95 (${p95.toFixed(0)}ms) is not under the ${P95_TARGET_MS}ms target against the real base.ipa`);
    }
    console.log('PASS — p95 is under the 60s worker-work budget against the real base.ipa.');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
