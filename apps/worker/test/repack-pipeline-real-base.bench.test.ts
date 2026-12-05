/**
 * npm run test -- repack-pipeline-real-base (also its own dedicated CI step — see
 * .github/workflows/ci.yml's bench-repack job) — the exact same real path as
 * repack-pipeline.bench.test.ts (real apps/api process -> RepackRunner -> real
 * BullMQ queue -> real worker -> real repack()+rcodesign -> real S3, Apple mocked),
 * ITERATIONS times, timing wall-clock from "create build" to "build reaches done",
 * asserting p95 against Фаза 6's ≤120s full-pipeline budget — but against the real,
 * macOS-compiled apps/shell base.ipa (the `shell-fixture-real-v1` GitHub Release
 * asset) instead of the synthetic Mach-O fixture. This is the run the ≤120s budget
 * is actually gated on in CI; repack-pipeline.bench.test.ts's synthetic-fixture run
 * stays as a fast smoke check.
 *
 * Deliberately duplicated from repack-pipeline.bench.test.ts rather than
 * parameterized — see that file's own top comment for why (vi.mock's hoisting is
 * per-file, and sharing setup through an imported helper risks that guarantee
 * silently not applying).
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, statSync, appendFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { uuidv7 } from 'uuidv7';
import sharp from 'sharp';
import { createDb, schema, eq } from '@mobilio/db';
import { createObjectStorageFromEnv, shellReleaseIpaKey } from '@mobilio/storage';
import { sha256File } from '@mobilio/repacker';

const execFileAsync = promisify(execFile);

const REPACK_QUEUE_NAME = 'mobilio-repack';
const ITERATIONS = Number(process.env.BENCH_REPACK_PIPELINE_REAL_BASE_ITERATIONS ?? 10);
const P95_TARGET_MS = 120_000; // Фаза 6's full creation-to-done budget, checked against the REAL base

const mockEnsureBundleId = vi.hoisted(() => vi.fn());
const mockListRegisteredDeviceIds = vi.hoisted(() => vi.fn());
const mockEnsureAdHocProfile = vi.hoisted(() => vi.fn());
const mockWithP12FromBase64 = vi.hoisted(() => vi.fn());

vi.mock('@mobilio/apple', () => ({
  AppStoreConnectClient: vi.fn().mockImplementation(() => ({})),
  ensureBundleId: mockEnsureBundleId,
  listRegisteredDeviceIds: mockListRegisteredDeviceIds,
  ensureAdHocProfile: mockEnsureAdHocProfile,
  withP12FromBase64: mockWithP12FromBase64,
}));

const { processRepackJob } = await import('../src/repack-job.js');

const rcodesignPath = process.env.REPACKER_RCODESIGN_PATH;
const rcodesignSha256 = process.env.REPACKER_RCODESIGN_SHA256;
const hasRcodesign = Boolean(rcodesignPath) && Boolean(rcodesignSha256);

const realBaseIpaPath = process.env.REPACKER_REAL_BASE_IPA_PATH;
const hasRealBaseIpa = Boolean(realBaseIpaPath) && existsSync(realBaseIpaPath!);

const inCi = process.env.CI === 'true';
if (!hasRcodesign && (inCi || process.env.REQUIRE_REAL_SIGNING === 'true')) {
  throw new Error(
    `${inCi ? 'CI=true' : 'REQUIRE_REAL_SIGNING=true'} but REPACKER_RCODESIGN_PATH/REPACKER_RCODESIGN_SHA256 are not set — the real-base repack pipeline bench must actually run here, not skip.`,
  );
}
// Deliberately NOT gated on inCi alone, unlike the rcodesign check above — rcodesign
// is installed in every CI job that runs tests (.github/actions/install-rcodesign),
// but the real base.ipa is only fetched in bench-repack's own job (see ci.yml's
// "Fetch & verify real base.ipa" step) via REQUIRE_REAL_BASE=true. Any other CI job
// (e.g. `build`'s npm run test:coverage, which also picks up this file) has no real
// base.ipa to provide and must soft-skip via describe.skipIf below, not hard-fail.
if (!hasRealBaseIpa && process.env.REQUIRE_REAL_BASE === 'true') {
  throw new Error(
    "REQUIRE_REAL_BASE=true but REPACKER_REAL_BASE_IPA_PATH is not set (or doesn't exist) — the real-base repack pipeline bench must actually run here, not skip. See .github/scripts/fetch-real-base-ipa.mjs.",
  );
}

const hasLiveServices =
  Boolean(process.env.DATABASE_URL) &&
  Boolean(process.env.MIGRATOR_DATABASE_URL) &&
  Boolean(process.env.REDIS_URL) &&
  Boolean(process.env.S3_ENDPOINT) &&
  Boolean(process.env.S3_BUCKET) &&
  Boolean(process.env.S3_ACCESS_KEY_ID) &&
  Boolean(process.env.BETTER_AUTH_SECRET);

const API_PORT = Number(process.env.REPACK_PIPELINE_REAL_BASE_BENCH_API_PORT ?? 3098);
const API_BASE = `http://localhost:${API_PORT}`;

function readMailLines(mailLogFile: string): Array<{ to: string; subject: string; body: string }> {
  if (!existsSync(mailLogFile)) return [];
  return readFileSync(mailLogFile, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { to: string; subject: string; body: string });
}

async function waitForMail(mailLogFile: string, to: string, timeoutMs = 10_000): Promise<{ to: string; subject: string; body: string }> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const match = readMailLines(mailLogFile)
      .reverse()
      .find((m) => m.to === to);
    if (match) return match;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for mail to ${to}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

function startSite(): Promise<{ server: Server; port: number }> {
  return new Promise((resolve) => {
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      // Kept at exactly the same title as repack-pipeline.bench.test.ts's own fixture
      // site (not a longer "Real-Base" variant) — applyClientIdentity's displayName
      // comes straight from this title and rejects anything over 30 characters; the
      // first real-base run here tripped exactly that limit at 36 characters before
      // this was shortened back.
      res.end('<!doctype html><html><head><title>Repack Pipeline Bench Cafe</title></head><body><nav><a href="/menu">Menu</a></nav></body></html>');
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: (server.address() as AddressInfo).port }));
  });
}

function cookieHeaderFrom(response: Response): string {
  const cookies = response.headers.getSetCookie();
  if (cookies.length === 0) throw new Error('Response set no cookies');
  return cookies.map((c) => c.split(';')[0]).join('; ');
}

function spawnApi(mailLogFile: string): Promise<ChildProcess> {
  return new Promise((resolve, reject) => {
    const child = spawn('npx', ['nest', 'start'], {
      cwd: join(import.meta.dirname, '../../api'),
      shell: true,
      env: {
        ...process.env,
        PORT: String(API_PORT),
        BUILD_RUNNER: 'repack',
        MAIL_LOG_FILE: mailLogFile,
        CSRF_DISABLED_FOR_TESTING: 'true',
        BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET!,
        WEB_ORIGIN: 'http://localhost:3000',
        API_BASE_URL: API_BASE,
        API_PUBLIC_URL: 'https://repack-pipeline-real-base-bench.invalid',
        PREVIEW_PROXY_DOMAIN: 'preview.invalid',
        PREVIEW_PROXY_SCHEME: 'http',
        PREVIEW_SLUG_KEY: Buffer.alloc(32, 13).toString('base64'),
        PREVIEW_PROXY_PORT: String(API_PORT),
        SAFE_FETCH_ALLOW_LOCAL_FOR_TESTING: 'true',
      },
    });
    let ready = false;
    const onData = (chunk: Buffer) => {
      if (!ready && chunk.toString('utf8').includes('Nest application successfully started')) {
        ready = true;
        child.stdout?.off('data', onData);
        resolve(child);
      }
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', (chunk: Buffer) => {
      process.stderr.write(`[repack-pipeline-real-base-bench api] ${chunk}`);
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (!ready) reject(new Error(`apps/api exited with code ${code} before becoming ready`));
    });
    setTimeout(() => {
      if (!ready) reject(new Error('Timed out waiting for apps/api to start'));
    }, 60_000).unref();
  });
}

function percentile(sortedMs: number[], p: number): number {
  const index = Math.min(sortedMs.length - 1, Math.ceil((p / 100) * sortedMs.length) - 1);
  return sortedMs[Math.max(0, index)]!;
}

function writeStepSummary(lines: string[]): void {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  appendFileSync(summaryPath, lines.join('\n') + '\n');
}

describe.skipIf(!hasLiveServices || !hasRcodesign || !hasRealBaseIpa)(
  'repack pipeline bench (real base.ipa): p95 creation-to-done latency (real apps/api, real BullMQ, real rcodesign, real shell-fixture-real-v1 base — mocked Apple only)',
  () => {
    let apiProcess: ChildProcess;
    let mailLogFile: string;
    let fixtureDir: string;
    let worker: Worker;
    let shellReleaseId: string;
    let baseSha256: string;
    let baseSizeBytes: number;
    const shellVersion = `1.0.0-bench-real-${uuidv7()}`;

    beforeAll(async () => {
      mailLogFile = join(tmpdir(), `mobilio-mail-log-repack-pipeline-real-base-bench-${Date.now()}.ndjson`);
      fixtureDir = mkdtempSync(join(tmpdir(), 'repack-pipeline-real-base-bench-'));

      baseSha256 = await sha256File(realBaseIpaPath!);
      baseSizeBytes = statSync(realBaseIpaPath!).size;
      const storageForSeed = createObjectStorageFromEnv();
      await storageForSeed.put(shellReleaseIpaKey(shellVersion), readFileSync(realBaseIpaPath!), 'application/octet-stream');

      shellReleaseId = uuidv7();
      const migrator = createDb(process.env.MIGRATOR_DATABASE_URL!);
      try {
        await migrator.db.insert(schema.shellReleases).values({
          id: shellReleaseId,
          version: shellVersion,
          ipaKey: shellReleaseIpaKey(shellVersion),
          manifest: {},
          sha256: baseSha256,
          isActive: true,
        });
      } finally {
        await migrator.pool.end();
      }

      const certPath = join(fixtureDir, 'test.crt');
      const keyPath = join(fixtureDir, 'test.key');
      const p12Path = join(fixtureDir, 'test.p12');
      await execFileAsync(rcodesignPath!, ['generate-self-signed-certificate', '--person-name', 'Repack Pipeline Real-Base Bench', '--pem-filename', join(fixtureDir, 'test')]);
      await execFileAsync('openssl', ['pkcs12', '-export', '-legacy', '-out', p12Path, '-inkey', keyPath, '-in', certPath, '-passout', 'pass:repack-pipeline-real-base-bench']);

      const { db: workerDb } = createDb(process.env.DATABASE_URL!);
      const storage = createObjectStorageFromEnv();
      const jobConfig = {
        cacheDir: join(fixtureDir, 'cache'),
        rcodesign: { binaryPath: rcodesignPath!, expectedSha256: rcodesignSha256! },
        appleEnv: {
          ascCredentials: { issuerId: 'issuer', keyId: 'key', privateKeyPem: 'pem' },
          signingP12Base64: readFileSync(p12Path).toString('base64'),
          signingP12Password: 'repack-pipeline-real-base-bench',
          distributionCertId: 'cert-1',
          teamId: 'ABCDE12345',
        },
      };

      worker = new Worker(
        REPACK_QUEUE_NAME,
        async (job: Job<{ buildId: string }>) => {
          await processRepackJob(workerDb, storage, job.data.buildId, jobConfig);
        },
        { connection: new Redis(process.env.REDIS_URL!, { maxRetriesPerRequest: null }), concurrency: 1 },
      );

      apiProcess = await spawnApi(mailLogFile);
    }, 90_000);

    afterAll(async () => {
      await worker?.close();
      apiProcess?.kill();
      if (shellReleaseId) {
        const migrator = createDb(process.env.MIGRATOR_DATABASE_URL!);
        try {
          await migrator.db.delete(schema.shellReleases).where(eq(schema.shellReleases.id, shellReleaseId));
        } finally {
          await migrator.pool.end();
        }
      }
      if (existsSync(mailLogFile)) rmSync(mailLogFile, { force: true });
      rmSync(fixtureDir, { recursive: true, force: true });
    });

    beforeEach(() => {
      mockEnsureBundleId.mockResolvedValue({ resourceId: 'bundle-resource-1', identifier: 'am.mobilio.t.repack-pipeline-real-base-bench', created: false });
      mockListRegisteredDeviceIds.mockResolvedValue(['device-1']);
      mockEnsureAdHocProfile.mockResolvedValue({
        profileId: 'apple-profile-1',
        profileContent: Buffer.from('fake provisioning profile bytes — this bench never talks to Apple'),
        devicesHash: 'hash',
        expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30),
      });
      mockWithP12FromBase64.mockImplementation(async (base64: string, fn: (p12Path: string) => Promise<unknown>) => {
        const tmpP12 = join(fixtureDir, `p12-${uuidv7()}`);
        writeFileSync(tmpP12, Buffer.from(base64, 'base64'));
        try {
          return await fn(tmpP12);
        } finally {
          rmSync(tmpP12, { force: true });
        }
      });
    });

    // Better Auth's own magic-link sign-in rate limit (5/60s) is shared across every
    // iteration here since they all hit the same loopback IP — see
    // repack-pipeline.bench.test.ts's own comment for why this is reset per iteration.
    async function resetRateLimitBuckets(): Promise<void> {
      const redis = new Redis(process.env.REDIS_URL!);
      try {
        const keys = await redis.keys('*|/sign-in/magic-link');
        keys.push(...(await redis.keys('*|/magic-link/verify')));
        if (keys.length > 0) await redis.del(...keys);
      } finally {
        await redis.quit();
      }
    }

    async function signInByMagicLink(email: string): Promise<string> {
      await resetRateLimitBuckets();
      const signInRes = await fetch(`${API_BASE}/api/auth/sign-in/magic-link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
        body: JSON.stringify({ email, callbackURL: 'http://localhost:3000/' }),
      });
      expect(signInRes.status).toBe(200);

      const mail = await waitForMail(mailLogFile, email);
      const magicLinkUrl = mail.body.match(/https?:\/\/\S+/)?.[0];
      if (!magicLinkUrl) throw new Error(`No URL in mail body for ${email}`);
      const verifyPath = magicLinkUrl.replace(/^https?:\/\/[^/]+/, '');

      const verifyRes = await fetch(`${API_BASE}${verifyPath}`, { redirect: 'manual' });
      expect(verifyRes.status).toBe(302);
      return cookieHeaderFrom(verifyRes);
    }

    async function setupOrgProjectWithIcon(email: string, siteUrl: string, iconPng: Buffer): Promise<{ cookie: string; orgId: string; projectId: string }> {
      const cookie = await signInByMagicLink(email);
      const meRes = await fetch(`${API_BASE}/me`, { headers: { Cookie: cookie } });
      expect(meRes.status).toBe(200);
      const me = (await meRes.json()) as { organizations: Array<{ id: string }> };
      const orgId = me.organizations[0]!.id;

      const createRes = await fetch(`${API_BASE}/orgs/${orgId}/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ url: siteUrl }),
      });
      expect(createRes.status).toBe(201);
      const project = (await createRes.json()) as { id: string };
      const projectId = project.id;

      const form = new FormData();
      form.set('icon', new Blob([iconPng], { type: 'image/png' }), 'icon.png');
      const iconRes = await fetch(`${API_BASE}/orgs/${orgId}/projects/${projectId}/icon`, { method: 'POST', headers: { Cookie: cookie }, body: form });
      expect(iconRes.status).toBe(201);

      return { cookie, orgId, projectId };
    }

    async function pollUntilDone(cookie: string, orgId: string, projectId: string, buildId: string, timeoutMs = 60_000): Promise<Record<string, unknown>> {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const res = await fetch(`${API_BASE}/orgs/${orgId}/projects/${projectId}/builds/${buildId}`, { headers: { Cookie: cookie } });
        expect(res.status).toBe(200);
        const body = (await res.json()) as Record<string, unknown>;
        if (body.status === 'done' || body.status === 'failed') return body;
        if (Date.now() > deadline) throw new Error(`Build ${buildId} did not reach done/failed within ${timeoutMs}ms (last status: ${String(body.status)})`);
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }

    it(
      `p95 creation-to-done latency across ${ITERATIONS} real builds against the real base.ipa stays under the ${P95_TARGET_MS}ms Фаза 6 budget`,
      async () => {
        const site = await startSite();
        try {
          const iconPng = await sharp({ create: { width: 512, height: 512, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 1 } } })
            .png()
            .toBuffer();
          const siteUrl = `http://127.0.0.1:${site.port}/`;

          const durationsMs: number[] = [];
          console.log(`Base .ipa: ${realBaseIpaPath} (${(baseSizeBytes / (1024 * 1024)).toFixed(1)} MiB, sha256 ${baseSha256})`);
          console.log(`Running the full repack pipeline ${ITERATIONS} times against a real spawned apps/api + real BullMQ + real rcodesign + the real base.ipa...`);
          for (let i = 0; i < ITERATIONS; i++) {
            const email = `bench-repack-pipeline-real-base-${Date.now()}-${i}@example.com`;
            const { cookie, orgId, projectId } = await setupOrgProjectWithIcon(email, siteUrl, iconPng);

            const start = performance.now();
            const createBuildRes = await fetch(`${API_BASE}/orgs/${orgId}/projects/${projectId}/builds`, { method: 'POST', headers: { Cookie: cookie } });
            expect(createBuildRes.status).toBe(201);
            const created = (await createBuildRes.json()) as { id: string };
            const finalBuild = await pollUntilDone(cookie, orgId, projectId, created.id);
            const durationMs = performance.now() - start;
            expect(finalBuild.status).toBe('done');
            durationsMs.push(durationMs);
            console.log(`  run ${i + 1}/${ITERATIONS}: ${durationMs.toFixed(0)}ms`);
          }

          const sorted = [...durationsMs].sort((a, b) => a - b);
          const p50 = percentile(sorted, 50);
          const p95 = percentile(sorted, 95);
          const mean = durationsMs.reduce((sum, ms) => sum + ms, 0) / durationsMs.length;
          console.log(`\nTOTAL p50: ${p50.toFixed(0)}ms  p95: ${p95.toFixed(0)}ms  mean: ${mean.toFixed(0)}ms  target: p95 < ${P95_TARGET_MS}ms (checked against the REAL base)`);

          writeStepSummary([
            '### repack-pipeline-real-base bench — creation-to-done (p95 ≤ 120s budget)',
            '',
            `- base.ipa: ${realBaseIpaPath!.split(/[\\/]/).pop()}, ${(baseSizeBytes / (1024 * 1024)).toFixed(1)} MiB, sha256 \`${baseSha256}\``,
            '',
            '| metric | ms |',
            '|---|---|',
            `| p50 | ${p50.toFixed(1)} |`,
            `| p95 | ${p95.toFixed(1)} |`,
            `| mean | ${mean.toFixed(1)} |`,
            '',
            `p95 ${p95.toFixed(0)}ms vs ≤${P95_TARGET_MS}ms budget: ${p95 < P95_TARGET_MS ? 'PASS' : 'FAIL'}`,
          ]);

          expect(p95).toBeLessThan(P95_TARGET_MS);
        } finally {
          await new Promise((resolve) => site.server.close(resolve));
        }
      },
      10 * 60_000,
    );
  },
);
