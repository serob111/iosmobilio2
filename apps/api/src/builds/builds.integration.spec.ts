import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { http, HttpResponse } from 'msw';
import { Redis } from 'ioredis';
import { uuidv7 } from 'uuidv7';
import { server } from '../../test/mocks/server.js';
import { createApp } from '../create-app.js';
import { FakeRunner } from './fake-runner.js';

// Same fake-DNS approach as projects.integration.spec.ts/drafts.integration.spec.ts —
// only this one host is faked, everything else (Postgres/Redis/MinIO on localhost)
// resolves for real. A project needs a real-looking site to analyze before a build can
// be created against it.
const FAKE_SITE_HOST = 'builds-itest.example';
vi.mock('node:dns/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:dns/promises')>();
  return {
    ...actual,
    lookup: ((hostname: string, options: unknown) =>
      hostname === FAKE_SITE_HOST
        ? Promise.resolve([{ address: '93.184.216.34', family: 4 }])
        : actual.lookup(hostname, options as never)) as typeof actual.lookup,
  };
});

const hasLiveServices =
  Boolean(process.env.DATABASE_URL) &&
  Boolean(process.env.REDIS_URL) &&
  Boolean(process.env.BETTER_AUTH_SECRET) &&
  Boolean(process.env.S3_ENDPOINT) &&
  Boolean(process.env.S3_BUCKET) &&
  Boolean(process.env.S3_ACCESS_KEY_ID);
if (!hasLiveServices && process.env.REQUIRE_LIVE_SERVICES === 'true') {
  throw new Error(
    'REQUIRE_LIVE_SERVICES=true but DATABASE_URL/REDIS_URL/BETTER_AUTH_SECRET/S3_ENDPOINT/S3_BUCKET/S3_ACCESS_KEY_ID are not all set',
  );
}

const ZIP_HEADER = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

describe.skipIf(!hasLiveServices)(
  'builds: create/dispatch via FakeRunner + the full runner-token callback flow (live Postgres + Redis + MinIO)',
  () => {
    let app: INestApplication;
    let mailLogFile: string;
    let fakeRunner: FakeRunner;
    let redis: Redis;

    beforeAll(async () => {
      mailLogFile = join(tmpdir(), `mobilio-mail-log-builds-${Date.now()}.ndjson`);
      process.env.MAIL_LOG_FILE = mailLogFile;
      // Read once by BuildsModule's BUILD_RUNNER factory at provider instantiation
      // (app.init() time), so it must be set before createApp() is called.
      process.env.BUILD_RUNNER = 'fake';
      // This suite is about the build pipeline, not CSRF — see csrf.integration.spec.ts.
      process.env.CSRF_DISABLED_FOR_TESTING = 'true';

      app = await createApp();
      await app.init();
      fakeRunner = app.get(FakeRunner);

      redis = new Redis(process.env.REDIS_URL!);
      // No listen()-time option needed — see test/msw-policy.ts for why, and for the
      // actual policy (every request now matches either this file's own handlers or
      // the shared catch-all baked into test/mocks/server.ts).
      server.listen();
    });

    // Each test signs in once via magic-link, and Better Auth's own sign-in rate limit
    // (5/60s, see auth/build-auth.ts) is shared across every test in this file since
    // they all hit the same loopback IP — without resetting it, a 6th+ test flakes
    // depending on how much wall-clock time happened to pass, exactly like
    // drafts.integration.spec.ts/projects.integration.spec.ts already guard against.
    async function resetRateLimitBuckets(): Promise<void> {
      const keys = await redis.keys('*|/sign-in/magic-link');
      keys.push(...(await redis.keys('*|/magic-link/verify')));
      if (keys.length > 0) {
        await redis.del(...keys);
      }
    }

    beforeEach(async () => {
      await resetRateLimitBuckets();
    });

    afterAll(async () => {
      server.close();
      await app.close();
      await redis.quit();
      if (existsSync(mailLogFile)) {
        unlinkSync(mailLogFile);
      }
      delete process.env.MAIL_LOG_FILE;
      delete process.env.BUILD_RUNNER;
      delete process.env.CSRF_DISABLED_FOR_TESTING;
    });

    afterEach(() => server.resetHandlers());

    function mockSite(): void {
      server.use(
        http.get('https://builds-itest.example/', () =>
          HttpResponse.text(
            `<html><head><title>Build Test Cafe</title><meta name="theme-color" content="#336699"></head>
           <body><nav><a href="/menu">Menu</a></nav></body></html>`,
            { headers: { 'content-type': 'text/html; charset=utf-8' } },
          ),
        ),
      );
    }

    function lastMailFor(email: string): { to: string; subject: string; body: string } {
      const lines = readFileSync(mailLogFile, 'utf8').trim().split('\n');
      const messages = lines.map((line) => JSON.parse(line) as { to: string; subject: string; body: string });
      const match = [...messages].reverse().find((m) => m.to === email);
      if (!match) throw new Error(`No mail logged for ${email}`);
      return match;
    }

    async function signInByMagicLink(email: string): Promise<string[]> {
      const signInRes = await request(app.getHttpServer())
        .post('/api/auth/sign-in/magic-link')
        .set('Origin', 'http://localhost:3000')
        .send({ email, callbackURL: 'http://localhost:3000/' });
      expect(signInRes.status).toBe(200);

      const magicLinkUrl = lastMailFor(email).body.match(/https?:\/\/\S+/)?.[0];
      if (!magicLinkUrl) throw new Error(`No URL in mail body for ${email}`);
      const verifyPath = magicLinkUrl.replace(/^https?:\/\/[^/]+/, '');

      const verifyRes = await request(app.getHttpServer()).get(verifyPath).expect(302);
      const cookie = verifyRes.headers['set-cookie'];
      if (!cookie) throw new Error('No session cookie set by magic-link verify');
      return Array.isArray(cookie) ? cookie : [cookie];
    }

    /** Signs in, creates an org (via sign-in) and a project in it, returns both ids plus the session cookie. */
    async function setupOrgAndProject(email: string): Promise<{ cookie: string[]; orgId: string; projectId: string }> {
      mockSite();
      const cookie = await signInByMagicLink(email);
      const me = await request(app.getHttpServer()).get('/me').set('Cookie', cookie).expect(200);
      const orgId = me.body.organizations[0].id as string;

      const createRes = await request(app.getHttpServer())
        .post(`/orgs/${orgId}/projects`)
        .set('Cookie', cookie)
        .send({ url: 'https://builds-itest.example/' })
        .expect(201);
      return { cookie, orgId, projectId: createRes.body.id as string };
    }

    /** Creates a build via the user-facing endpoint and reads the raw token FakeRunner recorded for it back out. */
    async function createBuildAndGetToken(
      cookie: string[],
      orgId: string,
      projectId: string,
    ): Promise<{ buildId: string; rawToken: string }> {
      const res = await request(app.getHttpServer())
        .post(`/orgs/${orgId}/projects/${projectId}/builds`)
        .set('Cookie', cookie)
        .expect(201);
      const buildId = res.body.id as string;
      expect(res.body.status).toBe('queued');

      const dispatched = fakeRunner.dispatched.find((d) => d.id === buildId);
      if (!dispatched) throw new Error(`FakeRunner never recorded a dispatch for build ${buildId}`);
      return { buildId, rawToken: dispatched.token };
    }

    function bearer(rawToken: string): [string, string] {
      return ['Authorization', `Bearer ${rawToken}`];
    }

    it(
      'runs a build through the full runner callback flow: 409 while active, start -> config -> icon -> upload -> done, ' +
        'then the token stops working and the signed .ipa url serves the same bytes',
      async () => {
        const { cookie, orgId, projectId } = await setupOrgAndProject(`itest-builds-happy-${Date.now()}@example.com`);

        const { buildId, rawToken } = await createBuildAndGetToken(cookie, orgId, projectId);

        const conflict = await request(app.getHttpServer())
          .post(`/orgs/${orgId}/projects/${projectId}/builds`)
          .set('Cookie', cookie);
        expect(conflict.status).toBe(409);
        expect(conflict.body.error.code).toBe('BUILD_IN_PROGRESS');

        const startRes = await request(app.getHttpServer())
          .post(`/builds/${buildId}/start`)
          .set(...bearer(rawToken))
          // A real-looking run id, not a toy value: GitHub Actions run ids have long since
          // exceeded int4's ~2.1 billion ceiling (packages/db/migrations/0019), and this
          // would 500 on a "value out of range for type integer" if that column ever
          // regressed back to integer.
          .send({ runId: 43268190556, runUrl: 'https://github.com/example/example/actions/runs/43268190556' })
          .expect(201);
        expect(startRes.body.status).toBe('building');

        // Idempotent: a repeat call (e.g. a retried webhook) while already building succeeds again.
        await request(app.getHttpServer())
          .post(`/builds/${buildId}/start`)
          .set(...bearer(rawToken))
          // A real-looking run id, not a toy value: GitHub Actions run ids have long since
          // exceeded int4's ~2.1 billion ceiling (packages/db/migrations/0019), and this
          // would 500 on a "value out of range for type integer" if that column ever
          // regressed back to integer.
          .send({ runId: 43268190556, runUrl: 'https://github.com/example/example/actions/runs/43268190556' })
          .expect(201);

        const configRes = await request(app.getHttpServer())
          .get(`/builds/${buildId}/config`)
          .set(...bearer(rawToken))
          .expect(200);
        expect(configRes.body.config.name).toBe('Build Test Cafe');
        expect(configRes.body.templateVersion).toBeTruthy();

        const iconRes = await request(app.getHttpServer())
          .get(`/builds/${buildId}/icon`)
          .set(...bearer(rawToken));
        expect(iconRes.status).toBe(200);
        expect(iconRes.headers['content-type']).toBe('image/png');
        expect((iconRes.body as Buffer).length).toBeGreaterThan(0);

        const zip = Buffer.concat([ZIP_HEADER, Buffer.from('fake ipa contents for the e2e test')]);
        const uploadRes = await request(app.getHttpServer())
          .post(`/builds/${buildId}/ipa`)
          .set(...bearer(rawToken))
          .set('Content-Type', 'application/octet-stream')
          .send(zip);
        expect(uploadRes.status).toBe(201);

        const getBuildRes = await request(app.getHttpServer())
          .get(`/orgs/${orgId}/projects/${projectId}/builds/${buildId}`)
          .set('Cookie', cookie)
          .expect(200);
        expect(getBuildRes.body.status).toBe('done');
        // kind/stepTimings are both real response fields now (web progress UI) — this
        // build went through the GitHub/fake runner's own upload flow, never the
        // repack job, so stepTimings genuinely stays null throughout (only
        // processRepackJob ever writes it); kind still defaults to 'adhoc' regardless
        // of which runner actually handled it.
        expect(getBuildRes.body.kind).toBe('adhoc');
        expect(getBuildRes.body.stepTimings).toBeNull();

        // The token is cleared on the done transition — the exact same bearer token
        // no longer resolves to anything, not even a stale-state error.
        const deadTokenRes = await request(app.getHttpServer()).post(`/builds/${buildId}/start`).set(...bearer(rawToken)).send({ runId: 1, runUrl: 'x' });
        expect(deadTokenRes.status).toBe(404);
        expect(deadTokenRes.body.error.code).toBe('BUILD_NOT_FOUND');

        const ipaRedirect = await request(app.getHttpServer())
          .get(`/orgs/${orgId}/projects/${projectId}/builds/${buildId}/ipa`)
          .set('Cookie', cookie)
          .redirects(0);
        expect(ipaRedirect.status).toBe(302);
        const fetched = await fetch(ipaRedirect.headers.location as string);
        expect(fetched.status).toBe(200);
        const bytes = Buffer.from(await fetched.arrayBuffer());
        expect(bytes.equals(zip)).toBe(true);

        // The public install.ipa route — no Cookie at all, same as a real device would
        // see it — needs only ipaKey+status='done', not shortVersion, so it works for
        // this build (which went through the GitHub/fake runner's upload path, which
        // never sets shortVersion — that's a repack-job-only field). Proves the
        // builds_install_select/projects_install_select RLS wiring (packages/db) and
        // the public route itself work end to end, against the real build this test
        // already produced.
        const publicIpaRedirect = await request(app.getHttpServer())
          .get(`/orgs/${orgId}/projects/${projectId}/builds/${buildId}/install.ipa`)
          .redirects(0);
        expect(publicIpaRedirect.status).toBe(302);
        const publicFetched = await fetch(publicIpaRedirect.headers.location as string);
        expect(Buffer.from(await publicFetched.arrayBuffer()).equals(zip)).toBe(true);

        // manifest.plist additionally needs shortVersion, which this build never got
        // (only processRepackJob sets it) — confirms the endpoint correctly refuses
        // rather than serving a manifest with a blank/wrong version.
        const manifestRes = await request(app.getHttpServer()).get(
          `/orgs/${orgId}/projects/${projectId}/builds/${buildId}/manifest.plist`,
        );
        expect(manifestRes.status).toBe(404);
        expect(manifestRes.body.error.code).toBe('IPA_NOT_READY');

        // Wrong project id in the path (but a real build id) — must 404, not leak the
        // manifest for a mismatched path.
        const wrongProjectManifest = await request(app.getHttpServer()).get(
          `/orgs/${orgId}/projects/${uuidv7()}/builds/${buildId}/manifest.plist`,
        );
        expect(wrongProjectManifest.status).toBe(404);
        expect(wrongProjectManifest.body.error.code).toBe('NOT_FOUND');

        // The active-build slot is free again now that this one is done.
        const secondBuild = await request(app.getHttpServer())
          .post(`/orgs/${orgId}/projects/${projectId}/builds`)
          .set('Cookie', cookie);
        expect(secondBuild.status).toBe(201);
      },
    );

    it('two concurrent .ipa uploads for the same build: exactly one wins, the loser gets 409, and the download is the winner\'s bytes intact (not corrupted/mixed)', async () => {
      const { cookie, orgId, projectId } = await setupOrgAndProject(`itest-builds-race-${Date.now()}@example.com`);
      const { buildId, rawToken } = await createBuildAndGetToken(cookie, orgId, projectId);

      await request(app.getHttpServer())
        .post(`/builds/${buildId}/start`)
        .set(...bearer(rawToken))
        .send({ runId: 1, runUrl: 'https://example.com/run/1' })
        .expect(201);

      const zipA = Buffer.concat([ZIP_HEADER, Buffer.from('attempt A contents')]);
      const zipB = Buffer.concat([ZIP_HEADER, Buffer.from('attempt B contents, a different length')]);

      const [resA, resB] = await Promise.all([
        request(app.getHttpServer())
          .post(`/builds/${buildId}/ipa`)
          .set(...bearer(rawToken))
          .set('Content-Type', 'application/octet-stream')
          .send(zipA),
        request(app.getHttpServer())
          .post(`/builds/${buildId}/ipa`)
          .set(...bearer(rawToken))
          .set('Content-Type', 'application/octet-stream')
          .send(zipB),
      ]);

      // The loser's error code depends on exactly where it lost: if its own
      // BuildRunnerGuard token lookup (a separate query, before uploadIpa's own
      // conditional-WHERE update) still ran while the build was 'building', it reaches
      // uploadIpa and gets 409 INVALID_BUILD_STATE from the WHERE-clause recheck
      // (see builds.service.ts's comment on that update). If instead the winner's
      // commit (which clears the build's tokenHash as part of finishing) completes
      // before the loser's own guard query runs, that query no longer resolves the
      // token to anything and the loser never reaches the service at all — 404
      // BUILD_NOT_FOUND from the guard itself. Either way exactly one request won and
      // the other didn't, which is the actual thing under test.
      const statuses = [resA.status, resB.status].sort();
      expect(statuses[0]).toBe(201);
      expect([404, 409]).toContain(statuses[1]);
      const winningZip = resA.status === 201 ? zipA : zipB;

      const getBuildRes = await request(app.getHttpServer())
        .get(`/orgs/${orgId}/projects/${projectId}/builds/${buildId}`)
        .set('Cookie', cookie)
        .expect(200);
      expect(getBuildRes.body.status).toBe('done');

      const ipaRedirect = await request(app.getHttpServer())
        .get(`/orgs/${orgId}/projects/${projectId}/builds/${buildId}/ipa`)
        .set('Cookie', cookie)
        .redirects(0);
      expect(ipaRedirect.status).toBe(302);
      const fetched = await fetch(ipaRedirect.headers.location as string);
      expect(fetched.status).toBe(200);
      const bytes = Buffer.from(await fetched.arrayBuffer());
      // Exactly the winner's bytes — not the loser's, not some mixture of both (which a
      // shared static object key could previously produce depending on write ordering).
      expect(bytes.equals(winningZip)).toBe(true);
    });

    it('fails a build via the runner callback: token is cleared and stops working afterward', async () => {
      const { cookie, orgId, projectId } = await setupOrgAndProject(`itest-builds-fail-${Date.now()}@example.com`);
      const { buildId, rawToken } = await createBuildAndGetToken(cookie, orgId, projectId);

      await request(app.getHttpServer())
        .post(`/builds/${buildId}/start`)
        .set(...bearer(rawToken))
        .send({ runId: 1, runUrl: 'https://example.com/run/1' })
        .expect(201);

      const failRes = await request(app.getHttpServer())
        .post(`/builds/${buildId}/fail`)
        .set(...bearer(rawToken))
        .send({ error: 'xcodebuild exited with status 65' });
      expect(failRes.status).toBe(201);

      const getBuildRes = await request(app.getHttpServer())
        .get(`/orgs/${orgId}/projects/${projectId}/builds/${buildId}`)
        .set('Cookie', cookie)
        .expect(200);
      expect(getBuildRes.body.status).toBe('failed');
      expect(getBuildRes.body.error).toBe('xcodebuild exited with status 65');

      const deadTokenRes = await request(app.getHttpServer())
        .post(`/builds/${buildId}/fail`)
        .set(...bearer(rawToken))
        .send({ error: 'retry' });
      expect(deadTokenRes.status).toBe(404);
    });

    it('reports step_timings incrementally via the runner callback, and ignores a late report after the build is done', async () => {
      const { cookie, orgId, projectId } = await setupOrgAndProject(`itest-builds-progress-${Date.now()}@example.com`);
      const { buildId, rawToken } = await createBuildAndGetToken(cookie, orgId, projectId);

      await request(app.getHttpServer())
        .post(`/builds/${buildId}/start`)
        .set(...bearer(rawToken))
        .send({ runId: 1, runUrl: 'https://example.com/run/1' })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/builds/${buildId}/progress`)
        .set(...bearer(rawToken))
        .send({ stepTimings: [{ step: 'fetchActiveBase', durationMs: 12 }] })
        .expect(201);

      const midFlightRes = await request(app.getHttpServer())
        .get(`/orgs/${orgId}/projects/${projectId}/builds/${buildId}`)
        .set('Cookie', cookie)
        .expect(200);
      expect(midFlightRes.body.stepTimings).toEqual([{ step: 'fetchActiveBase', durationMs: 12 }]);

      const zip = Buffer.concat([ZIP_HEADER, Buffer.from('progress test ipa contents')]);
      await request(app.getHttpServer())
        .post(`/builds/${buildId}/ipa`)
        .set(...bearer(rawToken))
        .set('Content-Type', 'application/octet-stream')
        .send(zip)
        .expect(201);

      // The token is cleared once the build is done (same as every other runner
      // callback) — a late progress report against it is 404 BUILD_NOT_FOUND, not a
      // silent no-op that could otherwise look like it succeeded.
      const lateRes = await request(app.getHttpServer())
        .post(`/builds/${buildId}/progress`)
        .set(...bearer(rawToken))
        .send({ stepTimings: [{ step: 'uploadIpa', durationMs: 99 }] });
      expect(lateRes.status).toBe(404);

      const finalRes = await request(app.getHttpServer())
        .get(`/orgs/${orgId}/projects/${projectId}/builds/${buildId}`)
        .set('Cookie', cookie)
        .expect(200);
      expect(finalRes.body.status).toBe('done');
      expect(finalRes.body.stepTimings).toEqual([{ step: 'fetchActiveBase', durationMs: 12 }]);
    });

    describe('/builds/:id/progress auth boundary', () => {
      // Same BuildRunnerGuard every other runner endpoint (/start, /ipa, /fail) already
      // uses — identity comes entirely from the Authorization: Bearer <buildToken>
      // header, with a constant-time comparison against that build's own token_hash
      // (build-runner.guard.ts). Deliberately 404 BUILD_NOT_FOUND for every failure
      // mode below, never 401/403: the guard's own doc comment explains why — "not
      // found, expired, and wrong-status all collapse into the exact same 404...
      // nothing here should let a caller learn anything about a build it doesn't
      // already hold a live token for." Distinguishing 401 (no credential) from 403
      // (wrong credential) would itself leak whether a given build id exists.

      it('no Authorization header at all → 404, not 401', async () => {
        const { cookie, orgId, projectId } = await setupOrgAndProject(`itest-progress-no-token-${Date.now()}@example.com`);
        const { buildId } = await createBuildAndGetToken(cookie, orgId, projectId);

        const res = await request(app.getHttpServer())
          .post(`/builds/${buildId}/progress`)
          .send({ stepTimings: [{ step: 'fetchActiveBase', durationMs: 1 }] });
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('BUILD_NOT_FOUND');
      });

      it("a session cookie alone (no bearer token) is rejected — a signed-in user can't report progress on their own build via their session", async () => {
        const { cookie, orgId, projectId } = await setupOrgAndProject(`itest-progress-session-only-${Date.now()}@example.com`);
        const { buildId } = await createBuildAndGetToken(cookie, orgId, projectId);

        const res = await request(app.getHttpServer())
          .post(`/builds/${buildId}/progress`)
          .set('Cookie', cookie)
          .send({ stepTimings: [{ step: 'fetchActiveBase', durationMs: 1 }] });
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('BUILD_NOT_FOUND');
      });

      it("a different build's own (valid, live) token can only ever affect ITS OWN build, never the one named in the URL — the :id path segment isn't part of the auth check at all, same as start/ipa/fail", async () => {
        const { cookie, orgId, projectId } = await setupOrgAndProject(`itest-progress-cross-build-${Date.now()}@example.com`);
        const { buildId: buildAId } = await createBuildAndGetToken(cookie, orgId, projectId);
        // A second build needs its own project (one-active-build-per-project), but can
        // reuse the same org/cookie — only the token identity under test here matters.
        const projectBRes = await request(app.getHttpServer())
          .post(`/orgs/${orgId}/projects`)
          .set('Cookie', cookie)
          .send({ url: 'https://builds-itest.example/' })
          .expect(201);
        const projectBId = (projectBRes.body as { id: string }).id;
        const { buildId: buildBId, rawToken: tokenB } = await createBuildAndGetToken(cookie, orgId, projectBId);
        await request(app.getHttpServer())
          .post(`/builds/${buildBId}/start`)
          .set(...bearer(tokenB))
          .send({ runId: 1, runUrl: 'https://example.com/run/1' })
          .expect(201);

        // Posting to build A's URL with build B's token does NOT touch build A at all —
        // BuildRunnerGuard resolves identity entirely from the token (runInBuildContext
        // looks the row up BY TOKEN, not by this :id), so the request transparently
        // lands on build B, the only build this token actually resolves to, regardless
        // of what :id appears in the URL.
        await request(app.getHttpServer())
          .post(`/builds/${buildAId}/progress`)
          .set(...bearer(tokenB))
          .send({ stepTimings: [{ step: 'fetchActiveBase', durationMs: 1 }] })
          .expect(201);

        const buildARes = await request(app.getHttpServer())
          .get(`/orgs/${orgId}/projects/${projectId}/builds/${buildAId}`)
          .set('Cookie', cookie)
          .expect(200);
        expect(buildARes.body.stepTimings).toBeNull();

        const buildBRes = await request(app.getHttpServer())
          .get(`/orgs/${orgId}/projects/${projectBId}/builds/${buildBId}`)
          .set('Cookie', cookie)
          .expect(200);
        expect(buildBRes.body.stepTimings).toEqual([{ step: 'fetchActiveBase', durationMs: 1 }]);
      });

      it('rejects a malformed stepTimings shape (not an array, or missing step/durationMs) with 400 VALIDATION_ERROR', async () => {
        const { cookie, orgId, projectId } = await setupOrgAndProject(`itest-progress-malformed-${Date.now()}@example.com`);
        const { buildId, rawToken } = await createBuildAndGetToken(cookie, orgId, projectId);

        const notAnArray = await request(app.getHttpServer())
          .post(`/builds/${buildId}/progress`)
          .set(...bearer(rawToken))
          .send({ stepTimings: 'not-an-array' });
        expect(notAnArray.status).toBe(400);
        expect(notAnArray.body.error.code).toBe('VALIDATION_ERROR');

        const missingDurationMs = await request(app.getHttpServer())
          .post(`/builds/${buildId}/progress`)
          .set(...bearer(rawToken))
          .send({ stepTimings: [{ step: 'fetchActiveBase' }] });
        expect(missingDurationMs.status).toBe(400);
        expect(missingDurationMs.body.error.code).toBe('VALIDATION_ERROR');
      });
    });

    it('rejects an .ipa upload attempted before start (still queued) with 409 INVALID_BUILD_STATE', async () => {
      const { cookie, orgId, projectId } = await setupOrgAndProject(`itest-builds-invalid-transition-${Date.now()}@example.com`);
      const { buildId, rawToken } = await createBuildAndGetToken(cookie, orgId, projectId);

      const res = await request(app.getHttpServer())
        .post(`/builds/${buildId}/ipa`)
        .set(...bearer(rawToken))
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.concat([ZIP_HEADER, Buffer.from('should never be stored')]));

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('INVALID_BUILD_STATE');
    });

    it(
      'rejects an .ipa upload over the 300MB cap with 413 FILE_TOO_LARGE, enforced while streaming (not after full buffering)',
      async () => {
        const { cookie, orgId, projectId } = await setupOrgAndProject(`itest-builds-toolarge-${Date.now()}@example.com`);
        const { buildId, rawToken } = await createBuildAndGetToken(cookie, orgId, projectId);

        await request(app.getHttpServer())
          .post(`/builds/${buildId}/start`)
          .set(...bearer(rawToken))
          .send({ runId: 1, runUrl: 'https://example.com/run/1' })
          .expect(201);

        const oversized = Buffer.alloc(300 * 1024 * 1024 + 1, 1);
        oversized.set(ZIP_HEADER, 0);

        // Samples RSS while the upload is in flight — if ipa-stream.ts's validation
        // Transform or the S3 multipart upload ever materialized the whole 300MB+ body
        // at once (instead of streaming it through, a few MB at a time), RSS would grow
        // by roughly the file's own size. The test's own oversized buffer above is a
        // separate, client-side allocation (how supertest's .send() has to work) — this
        // is specifically about what the server does with it as it arrives.
        if (global.gc) global.gc();
        const baselineRss = process.memoryUsage().rss;
        let peakRss = baselineRss;
        const rssPoll = setInterval(() => {
          peakRss = Math.max(peakRss, process.memoryUsage().rss);
        }, 200);

        const res = await request(app.getHttpServer())
          .post(`/builds/${buildId}/ipa`)
          .set(...bearer(rawToken))
          .set('Content-Type', 'application/octet-stream')
          .send(oversized);
        clearInterval(rssPoll);

        expect(res.status).toBe(413);
        expect(res.body.error.code).toBe('FILE_TOO_LARGE');

        // supertest's client and the Nest app under test share this one process, so
        // `oversized` itself (~300MB, allocated above) is already counted in this
        // growth, with normal V8/GC noise on top (observed 400-480MB across repeated
        // runs for that ~300MB allocation alone) — that's expected and not what's under
        // test. What this bounds is whatever the *server* does on top of that:
        // ipa-stream.ts's validation Transform streams one chunk at a time, and
        // putStream's multipart upload holds at most partSize*queueSize per part in
        // flight (8MB*8=64MB here) — never the whole body a second time. A real
        // full-buffering bug downstream would add *another* ~300MB on top of the
        // client's own allocation, pushing this past 600MB; the noise alone never does.
        const rssGrowthMb = (peakRss - baselineRss) / (1024 * 1024);
        expect(rssGrowthMb).toBeLessThan(600);

        // The failed upload didn't leave the build stuck "building" forever from the
        // runner's point of view, nor silently marked done.
        const getBuildRes = await request(app.getHttpServer())
          .get(`/orgs/${orgId}/projects/${projectId}/builds/${buildId}`)
          .set('Cookie', cookie)
          .expect(200);
        expect(getBuildRes.body.status).toBe('building');
      },
      90000,
    );

    it('404s the same for a wrong/unknown build token (no signal that leaks whether a build exists)', async () => {
      const res = await request(app.getHttpServer())
        .get('/builds/00000000-0000-7000-8000-000000000000/config')
        .set(...bearer('a'.repeat(64)));
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('BUILD_NOT_FOUND');
    });
  },
);
