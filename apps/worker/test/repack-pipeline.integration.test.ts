import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
import { createDb, runInTenantContext, getTenantDb, schema, eq } from '@mobilio/db';
import { createObjectStorageFromEnv, shellReleaseIpaKey } from '@mobilio/storage';

const execFileAsync = promisify(execFile);

// Same duplication precedent as index.ts's own QUEUE_NAME/REPACK_QUEUE_NAME comment —
// independently defined in apps/worker and apps/api rather than shared from a package.
// Can't import index.ts itself for this constant: it has top-level side effects
// (connects to Redis, starts every BullMQ Worker/scheduler) from the moment it's
// imported at all.
const REPACK_QUEUE_NAME = 'mobilio-repack';

const mockEnsureBundleId = vi.hoisted(() => vi.fn());
const mockListRegisteredDeviceIds = vi.hoisted(() => vi.fn());
const mockEnsureAdHocProfile = vi.hoisted(() => vi.fn());
const mockWithP12FromBase64 = vi.hoisted(() => vi.fn());

// Same reasoning as repack-job.integration.test.ts: no real Apple Developer account
// exists yet (docs/STATUS.md's own open questions), so every repack-build test mocks
// @mobilio/apple. @mobilio/repacker is NOT mocked — this file exists specifically to
// prove the real path (a real apps/api process, over real HTTP -> RepackRunner -> a
// real BullMQ queue -> a real Worker (this file) -> real repack()+rcodesign -> real S3
// -> done -> real manifest.plist/install.ipa), Фаза 6's "сквозной тест через настоящий
// путь."
vi.mock('@mobilio/apple', () => ({
  AppStoreConnectClient: vi.fn().mockImplementation(() => ({})),
  ensureBundleId: mockEnsureBundleId,
  listRegisteredDeviceIds: mockListRegisteredDeviceIds,
  ensureAdHocProfile: mockEnsureAdHocProfile,
  withP12FromBase64: mockWithP12FromBase64,
}));

const { processRepackJob } = await import('../src/repack-job.js');

// Same gate as packages/repacker/test/require-rcodesign.ts, duplicated rather than
// imported cross-package — every *.integration.test.ts in this repo defines its own
// REQUIRE_*/CI=true gate inline, not shared test infra.
const rcodesignPath = process.env.REPACKER_RCODESIGN_PATH;
const rcodesignSha256 = process.env.REPACKER_RCODESIGN_SHA256;
const hasRcodesign = Boolean(rcodesignPath) && Boolean(rcodesignSha256);
const inCi = process.env.CI === 'true';
if (!hasRcodesign && (inCi || process.env.REQUIRE_REAL_SIGNING === 'true')) {
  throw new Error(
    `${inCi ? 'CI=true' : 'REQUIRE_REAL_SIGNING=true'} but REPACKER_RCODESIGN_PATH/REPACKER_RCODESIGN_SHA256 are not set — the real repack pipeline test must actually run here, not skip.`,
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

const API_PORT = Number(process.env.REPACK_PIPELINE_ITEST_API_PORT ?? 3098);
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

/** A minimal real local "site" for the spawned apps/api process's own site analysis to fetch — same pattern as apps/web/e2e/journey.spec.ts's startSite(). A real-but-external domain (example.com) isn't reliable here: this spawned process's own safeFetch/SSRF checks and this sandbox's actual internet reachability are both unknowns this test shouldn't depend on. */
function startSite(): Promise<{ server: Server; port: number }> {
  return new Promise((resolve) => {
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><head><title>Repack Pipeline Test Cafe</title></head><body><nav><a href="/menu">Menu</a></nav></body></html>');
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: (server.address() as AddressInfo).port }));
  });
}

/** Multiple Set-Cookie headers on one response, folded into the single Cookie header subsequent fetch() calls need — fetch has no built-in cookie jar across separate calls. */
function cookieHeaderFrom(response: Response): string {
  const cookies = response.headers.getSetCookie();
  if (cookies.length === 0) throw new Error('Response set no cookies');
  return cookies.map((c) => c.split(';')[0]).join('; ');
}

/**
 * Spins up a REAL apps/api process (same `npx nest start` apps/web's own
 * playwright.config.ts already spawns for its E2E suite) — not an in-process
 * createApp() boot, deliberately: that would need importing apps/api's TS source from
 * this package, which TypeScript's own rootDir/project-boundary rules correctly refuse
 * (apps/api and apps/worker are two separate deployable units, not a shared library).
 * Running the real, separately-deployable process and driving it over real HTTP is
 * both the only thing that actually fits those boundaries AND a more faithful "real
 * path" test than an in-process shortcut would have been anyway.
 */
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
        // validateBuildEnv requires this (https://, non-empty) whenever BUILD_RUNNER
        // isn't 'fake' — RepackRunner itself never calls out to it (only
        // GithubActionsRunner's dispatch payload and the manifest.plist ipaUrl do), and
        // this test never follows manifest.plist's embedded url (it hits install.ipa
        // directly), so a syntactically-valid but unreachable value is fine here.
        API_PUBLIC_URL: 'https://repack-pipeline-itest.invalid',
        PREVIEW_PROXY_DOMAIN: 'preview.invalid',
        PREVIEW_PROXY_SCHEME: 'http',
        PREVIEW_SLUG_KEY: Buffer.alloc(32, 11).toString('base64'),
        PREVIEW_PROXY_PORT: String(API_PORT),
        // Lets the spawned api's own safeFetch/proxyFetch reach the local "site"
        // server startSite() spins up — see net/safe-fetch.ts's own
        // getSafeFetchTestOverrides, scoped to 127.0.0.1/::1 only, refused outright if
        // NODE_ENV=production. Same convention apps/web/playwright.config.ts already
        // uses for its own spawned api process.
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
      // Surfaced for debuggability only — a real startup failure below still rejects via the timeout.
      process.stderr.write(`[repack-pipeline api] ${chunk}`);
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

describe.skipIf(!hasLiveServices || !hasRcodesign)(
  'repack pipeline end-to-end (real apps/api process, real BullMQ, real rcodesign — mocked Apple only)',
  () => {
    let apiProcess: ChildProcess;
    let mailLogFile: string;
    let fixtureDir: string;
    let worker: Worker;
    let shellReleaseId: string;
    // Unique per run, not a fixed '1.0.0' — shell_releases.version is globally unique
    // and this test's own afterAll cleanup is the only thing that removes this row;
    // a run that crashes before cleanup (exactly what happened once while building
    // this test) must never block the next run with a duplicate-key error.
    const shellVersion = `1.0.0-itest-${uuidv7()}`;

    beforeAll(async () => {
      mailLogFile = join(tmpdir(), `mobilio-mail-log-repack-pipeline-${Date.now()}.ndjson`);
      fixtureDir = mkdtempSync(join(tmpdir(), 'repack-pipeline-itest-'));

      // Importing packages/repacker/test/fixtures directly here would hit the exact
      // same cross-package rootDir problem apps/api's own attempt did — this package
      // builds the fixture itself instead, same shape (a real, rcodesign-verified
      // Mach-O executable) but not shared code.
      const { buildFixtureBaseIpa } = await import('./fixtures/fixture-base-ipa.js');
      const { baseIpaPath, baseSha256 } = await buildFixtureBaseIpa(fixtureDir);
      const storageForSeed = createObjectStorageFromEnv();
      await storageForSeed.put(shellReleaseIpaKey(shellVersion), readFileSync(baseIpaPath), 'application/octet-stream');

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
      await execFileAsync(rcodesignPath!, [
        'generate-self-signed-certificate',
        '--person-name',
        'Repack Pipeline Integration Test',
        '--pem-filename',
        join(fixtureDir, 'test'),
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
        'pass:repack-pipeline-itest',
      ]);

      const { db: workerDb } = createDb(process.env.DATABASE_URL!);
      const storage = createObjectStorageFromEnv();
      const jobConfig = {
        cacheDir: join(fixtureDir, 'cache'),
        rcodesign: { binaryPath: rcodesignPath!, expectedSha256: rcodesignSha256! },
        appleEnv: {
          ascCredentials: { issuerId: 'issuer', keyId: 'key', privateKeyPem: 'pem' },
          signingP12Base64: readFileSync(p12Path).toString('base64'),
          signingP12Password: 'repack-pipeline-itest',
          distributionCertId: 'cert-1',
          teamId: 'ABCDE12345',
        },
      };

      // The real queue/job name — exactly what apps/api's QueueService.enqueueRepack
      // adds to, and what apps/worker's own src/index.ts Worker consumes in
      // production. This IS that same worker logic (processRepackJob, imported
      // normally, same package), just run here instead of via `npx tsx src/index.ts`
      // so @mobilio/apple can be mocked.
      worker = new Worker(
        REPACK_QUEUE_NAME,
        async (job: Job<{ buildId: string }>) => {
          await processRepackJob(workerDb, storage, job.data.buildId, jobConfig);
        },
        { connection: new Redis(process.env.REDIS_URL!, { maxRetriesPerRequest: null }) },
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
      mockEnsureBundleId.mockResolvedValue({ resourceId: 'bundle-resource-1', identifier: 'am.mobilio.t.repack-pipeline', created: false });
      mockListRegisteredDeviceIds.mockResolvedValue(['device-1']);
      mockEnsureAdHocProfile.mockResolvedValue({
        profileId: 'apple-profile-1',
        profileContent: Buffer.from('fake provisioning profile bytes — this test never talks to Apple'),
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

    // Same targeted-key reset as apps/api's own builds.integration.spec.ts/apps/web's
    // journey.spec.ts — Better Auth's magic-link rate limit (5/60s) is shared across
    // this loopback IP regardless of which test file hit it, and this Redis instance
    // isn't flushed between runs within a session.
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

    /** Signs in, creates an org + project, uploads a real icon — processRepackJob's downloadIcon step needs one to actually exist in storage (no fallback, unlike the GitHub-runner /builds/:id/icon endpoint's letter-avatar fallback). */
    async function setupOrgProjectWithIcon(email: string, siteUrl: string): Promise<{ cookie: string; orgId: string; projectId: string; bundleId: string; displayName: string }> {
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

      const iconPng = await sharp({ create: { width: 512, height: 512, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 1 } } })
        .png()
        .toBuffer();
      const form = new FormData();
      form.set('icon', new Blob([iconPng], { type: 'image/png' }), 'icon.png');
      const iconRes = await fetch(`${API_BASE}/orgs/${orgId}/projects/${projectId}/icon`, {
        method: 'POST',
        headers: { Cookie: cookie },
        body: form,
      });
      expect(iconRes.status).toBe(201);

      const projectRes = await fetch(`${API_BASE}/orgs/${orgId}/projects/${projectId}`, { headers: { Cookie: cookie } });
      expect(projectRes.status).toBe(200);
      const projectBody = (await projectRes.json()) as { config: { bundleId: string; name: string } };
      return { cookie, orgId, projectId, bundleId: projectBody.config.bundleId, displayName: projectBody.config.name };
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
      'POST build (kind=adhoc, real apps/api process) -> RepackRunner -> real BullMQ queue -> real worker -> real repack()+rcodesign -> real S3 upload -> done -> manifest.plist (correct bundle id/version) -> install.ipa serves the exact stored bytes',
      async () => {
        const site = await startSite();
        try {
          const email = `itest-repack-pipeline-${Date.now()}@example.com`;
          const { cookie, orgId, projectId, bundleId, displayName } = await setupOrgProjectWithIcon(email, `http://127.0.0.1:${site.port}/`);

          const createBuildRes = await fetch(`${API_BASE}/orgs/${orgId}/projects/${projectId}/builds`, {
            method: 'POST',
            headers: { Cookie: cookie },
          });
          expect(createBuildRes.status).toBe(201);
          const created = (await createBuildRes.json()) as { id: string; status: string };
          expect(created.status).toBe('queued');
          const buildId = created.id;

          const finalBuild = await pollUntilDone(cookie, orgId, projectId, buildId);
          expect(finalBuild.status).toBe('done');
          expect(finalBuild.kind).toBe('adhoc');
          expect(Array.isArray(finalBuild.stepTimings)).toBe(true);
          expect((finalBuild.stepTimings as unknown[]).length).toBeGreaterThan(0);

          // --- manifest.plist: a real plist, with the real bundle id/version ---
          const manifestRes = await fetch(`${API_BASE}/orgs/${orgId}/projects/${projectId}/builds/${buildId}/manifest.plist`);
          expect(manifestRes.status).toBe(200);
          const manifestText = await manifestRes.text();
          expect(manifestText).toContain('<?xml');
          // Whitespace-tolerant (not pinned to manifest-plist.ts's exact indentation) —
          // the content is what matters here, not its formatting. Values are regex-
          // escaped since bundleId/displayName legitimately contain "." (a regex
          // metacharacter), and this should only match the literal value.
          const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          expect(manifestText).toMatch(new RegExp(`<key>bundle-identifier</key>\\s*<string>${escapeRegExp(bundleId)}</string>`));
          expect(manifestText).toMatch(new RegExp(`<key>bundle-version</key>\\s*<string>${escapeRegExp(shellVersion)}</string>`));
          expect(manifestText).toMatch(new RegExp(`<key>title</key>\\s*<string>${escapeRegExp(displayName)}</string>`));

          // --- install.ipa: redirects to a signed url serving the exact bytes actually stored for this build ---
          const migrator = createDb(process.env.MIGRATOR_DATABASE_URL!);
          let ipaKey: string | null;
          try {
            const [row] = await runInTenantContext(migrator.db, { orgId, userId: 'n/a' }, () =>
              getTenantDb().select().from(schema.builds).where(eq(schema.builds.id, buildId)),
            );
            ipaKey = row?.ipaKey ?? null;
          } finally {
            await migrator.pool.end();
          }
          expect(ipaKey).toBeTruthy();

          const storage = createObjectStorageFromEnv();
          const storedBytes = await storage.get(ipaKey!);

          const installRes = await fetch(`${API_BASE}/orgs/${orgId}/projects/${projectId}/builds/${buildId}/install.ipa`, { redirect: 'manual' });
          expect(installRes.status).toBe(302);
          const signedUrl = installRes.headers.get('location')!;
          const fetched = await fetch(signedUrl);
          expect(fetched.status).toBe(200);
          const fetchedBytes = Buffer.from(await fetched.arrayBuffer());
          expect(createHash('sha256').update(fetchedBytes).digest('hex')).toBe(createHash('sha256').update(storedBytes).digest('hex'));
        } finally {
          await new Promise((resolve) => site.server.close(resolve));
        }
      },
      120_000,
    );
  },
);
