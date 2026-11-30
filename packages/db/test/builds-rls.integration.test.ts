import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { createDb } from '../src/client';
import { runInTenantContext, runInBuildContext, runInWorkerBuildContext, runInInstallLookupContext, getTenantDb } from '../src/tenant-context';
import { organizations, memberships, invitations, users, projects, builds } from '../src/schema';

// See packages/db/test/tenant-context.integration.test.ts for why this skips locally
// but hard-fails in CI when REQUIRE_LIVE_SERVICES=true.
const hasLiveDb = Boolean(process.env.DATABASE_URL) && Boolean(process.env.MIGRATOR_DATABASE_URL);
if (!hasLiveDb && process.env.REQUIRE_LIVE_SERVICES === 'true') {
  throw new Error('REQUIRE_LIVE_SERVICES=true but DATABASE_URL/MIGRATOR_DATABASE_URL are not set');
}

describe.skipIf(!hasLiveDb)('builds RLS (live Postgres)', () => {
  const migrator = createDb(process.env.MIGRATOR_DATABASE_URL!);
  const app = createDb(process.env.DATABASE_URL!);

  const userId = `builds-rls-test-${uuidv7()}`;
  const orgAId = uuidv7();
  const orgBId = uuidv7();
  let projectAId: string;
  let projectA2Id: string;

  beforeAll(async () => {
    await migrator.db.insert(users).values({ id: userId, name: 'Builds RLS Test', email: `${userId}@example.com` });

    await runInTenantContext(migrator.db, { orgId: orgAId, userId }, async () => {
      const tx = getTenantDb();
      await tx.insert(organizations).values({ id: orgAId, name: 'Org A', slug: `org-a-${orgAId}` });
      await tx.insert(memberships).values({ userId, orgId: orgAId, role: 'owner' });
      projectAId = uuidv7();
      await tx.insert(projects).values({
        id: projectAId,
        orgId: orgAId,
        name: 'Project A',
        sourceUrl: 'https://a.example/',
        config: { id: projectAId, name: 'Project A' },
      });
      // A second project in the SAME org as the one the runner's build belongs to —
      // proves app.build_project_id scopes to exactly one project, not the whole org.
      projectA2Id = uuidv7();
      await tx.insert(projects).values({
        id: projectA2Id,
        orgId: orgAId,
        name: 'Project A2',
        sourceUrl: 'https://a2.example/',
        config: { id: projectA2Id, name: 'Project A2' },
      });
      await tx.insert(invitations).values({
        orgId: orgAId,
        email: 'invitee@example.com',
        tokenHash: `invite-hash-${uuidv7()}`,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      });
    });

    await runInTenantContext(migrator.db, { orgId: orgBId, userId }, async () => {
      const tx = getTenantDb();
      await tx.insert(organizations).values({ id: orgBId, name: 'Org B', slug: `org-b-${orgBId}` });
      await tx.insert(memberships).values({ userId, orgId: orgBId, role: 'owner' });
    });
  });

  beforeEach(async () => {
    // Every test in this file inserts a 'queued' build for the same projectAId — the
    // partial unique index (one active build per project) means a leftover row from a
    // previous test would spuriously trip it in the next one. Explicit org_id condition
    // (not a bare delete(builds)) so this can never reach another test file's rows
    // regardless of which RLS policies happen to apply to mobilio_migrator.
    await runInTenantContext(migrator.db, { orgId: orgAId, userId }, () => getTenantDb().delete(builds).where(eq(builds.orgId, orgAId)));
  });

  afterAll(async () => {
    await runInTenantContext(migrator.db, { orgId: orgAId, userId }, async () => {
      await getTenantDb().delete(invitations).where(eq(invitations.orgId, orgAId));
      await getTenantDb().delete(projects).where(eq(projects.orgId, orgAId));
      await getTenantDb().delete(memberships).where(eq(memberships.orgId, orgAId));
    });
    await runInTenantContext(migrator.db, { orgId: orgBId, userId }, async () => {
      await getTenantDb().delete(memberships).where(eq(memberships.orgId, orgBId));
    });
    await migrator.db.delete(organizations).where(eq(organizations.id, orgAId));
    await migrator.db.delete(organizations).where(eq(organizations.id, orgBId));
    await migrator.db.delete(users).where(eq(users.id, userId));
    await migrator.pool.end();
    await app.pool.end();
  });

  async function insertBuild(overrides: Partial<typeof builds.$inferInsert> = {}): Promise<string> {
    const id = uuidv7();
    await runInTenantContext(migrator.db, { orgId: orgAId, userId }, () =>
      getTenantDb()
        .insert(builds)
        .values({
          id,
          orgId: orgAId,
          projectId: projectAId,
          status: 'queued',
          tokenHash: `test-hash-${uuidv7()}`,
          tokenExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
          ...overrides,
        }),
    );
    return id;
  }

  it('runInBuildContext finds a live build by its token and can read its project under the same context (no app.user_id/app.org_id needed)', async () => {
    const tokenHash = `test-hash-${uuidv7()}`;
    const buildId = await insertBuild({ tokenHash });

    const result = await runInBuildContext(app.db, tokenHash, async (build) => {
      expect(build.id).toBe(buildId);
      expect(build.orgId).toBe(orgAId);
      const [project] = await getTenantDb().select().from(projects).where(eq(projects.id, build.projectId));
      return project;
    });

    expect(result?.id).toBe(projectAId);
  });

  it("does NOT see another project in the SAME org — app.build_project_id scopes to exactly one project, not the whole org", async () => {
    const tokenHash = `test-hash-${uuidv7()}`;
    await insertBuild({ tokenHash });

    const seenOther = await runInBuildContext(app.db, tokenHash, () =>
      getTenantDb().select().from(projects).where(eq(projects.id, projectA2Id)),
    );
    expect(seenOther).toHaveLength(0);

    // Querying without a WHERE at all also proves it: exactly the one project comes back.
    const seenAll = await runInBuildContext(app.db, tokenHash, () => getTenantDb().select().from(projects));
    expect(seenAll).toHaveLength(1);
    expect(seenAll![0]!.id).toBe(projectAId);
  });

  it('does NOT see memberships or invitations of the same org (app.org_id is never set in this context)', async () => {
    const tokenHash = `test-hash-${uuidv7()}`;
    await insertBuild({ tokenHash });

    const seenMemberships = await runInBuildContext(app.db, tokenHash, () => getTenantDb().select().from(memberships));
    expect(seenMemberships).toHaveLength(0);

    const seenInvitations = await runInBuildContext(app.db, tokenHash, () => getTenantDb().select().from(invitations));
    expect(seenInvitations).toHaveLength(0);
  });

  it("does NOT see another build of the same org, and an UPDATE targeting it affects 0 rows", async () => {
    const tokenHash1 = `test-hash-${uuidv7()}`;
    await insertBuild({ tokenHash: tokenHash1 });
    // Can't insert a second queued build for the same project (the partial unique
    // index) — use a distinct project under the same org so this build coexists.
    const otherProjectBuildId = await runInTenantContext(migrator.db, { orgId: orgAId, userId }, async () => {
      const id = uuidv7();
      await getTenantDb().insert(builds).values({
        id,
        orgId: orgAId,
        projectId: projectA2Id,
        status: 'queued',
        tokenHash: `test-hash-${uuidv7()}`,
        tokenExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
      });
      return id;
    });

    const seenAll = await runInBuildContext(app.db, tokenHash1, () => getTenantDb().select().from(builds));
    expect(seenAll).toHaveLength(1);
    expect(seenAll![0]!.tokenHash).toBe(tokenHash1);

    const updated = await runInBuildContext(app.db, tokenHash1, () =>
      getTenantDb()
        .update(builds)
        .set({ status: 'failed', error: 'should not apply', tokenHash: null, tokenExpiresAt: null, finishedAt: new Date() })
        .where(eq(builds.id, otherProjectBuildId))
        .returning(),
    );
    expect(updated).toHaveLength(0);

    await runInTenantContext(migrator.db, { orgId: orgAId, userId }, () =>
      getTenantDb().delete(builds).where(eq(builds.id, otherProjectBuildId)),
    );
  });

  it('returns undefined for a token that matches nothing', async () => {
    const result = await runInBuildContext(app.db, `no-such-hash-${uuidv7()}`, async () => 'should not run');
    expect(result).toBeUndefined();
  });

  it('returns undefined for an expired token', async () => {
    const tokenHash = `test-hash-${uuidv7()}`;
    await insertBuild({ tokenHash, tokenExpiresAt: new Date(Date.now() - 30_000) });

    const result = await runInBuildContext(app.db, tokenHash, async () => 'should not run');
    expect(result).toBeUndefined();
  });

  it('returns undefined for the token of a build that already finished (done)', async () => {
    const tokenHash = `test-hash-${uuidv7()}`;
    await insertBuild({ tokenHash, status: 'done', finishedAt: new Date() });

    const result = await runInBuildContext(app.db, tokenHash, async () => 'should not run');
    expect(result).toBeUndefined();
  });

  it('returns undefined for the token of a build that already finished (failed)', async () => {
    const tokenHash = `test-hash-${uuidv7()}`;
    await insertBuild({ tokenHash, status: 'failed', error: 'boom', finishedAt: new Date() });

    const result = await runInBuildContext(app.db, tokenHash, async () => 'should not run');
    expect(result).toBeUndefined();
  });

  it('the tightened WITH CHECK still lets a token-scoped UPDATE clear the token and move to a finished status', async () => {
    const tokenHash = `test-hash-${uuidv7()}`;
    const buildId = await insertBuild({ tokenHash });

    const updated = await runInBuildContext(app.db, tokenHash, () =>
      getTenantDb()
        .update(builds)
        .set({ status: 'done', tokenHash: null, tokenExpiresAt: null, finishedAt: new Date() })
        .where(eq(builds.id, buildId))
        .returning(),
    );
    expect(updated).toHaveLength(1);

    // The same token can no longer find the (now finished, detokenized) build.
    const after = await runInBuildContext(app.db, tokenHash, async () => 'should not run');
    expect(after).toBeUndefined();
  });

  it('rejects an UPDATE that tries to forge a different token_hash instead of clearing it', async () => {
    const tokenHash = `test-hash-${uuidv7()}`;
    const buildId = await insertBuild({ tokenHash });

    let caught: unknown;
    try {
      await runInBuildContext(app.db, tokenHash, () =>
        getTenantDb()
          .update(builds)
          .set({ status: 'done', tokenHash: 'someone-elses-hash', finishedAt: new Date() })
          .where(eq(builds.id, buildId)),
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as { cause?: Error }).cause?.message).toMatch(/row-level security/i);

    // The build is unaffected — still queued, still reachable by its real token.
    const stillThere = await runInBuildContext(app.db, tokenHash, async (build) => build.status);
    expect(stillThere).toBe('queued');
  });

  it('rejects an UPDATE that tries to move status back to queued', async () => {
    const tokenHash = `test-hash-${uuidv7()}`;
    const buildId = await insertBuild({ tokenHash, status: 'building', startedAt: new Date() });

    let caught: unknown;
    try {
      await runInBuildContext(app.db, tokenHash, () =>
        getTenantDb().update(builds).set({ status: 'queued' }).where(eq(builds.id, buildId)),
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as { cause?: Error }).cause?.message).toMatch(/row-level security/i);
  });

  it('the immutable-fields trigger rejects an UPDATE that reassigns org_id/project_id, even outside the token policy entirely', async () => {
    const buildId = await insertBuild();
    const otherOrgId = uuidv7();

    let caught: unknown;
    try {
      // Runs as the migrator in org A's own tenant context — well past the token USING
      // gate entirely — specifically to prove the trigger is an independent, unconditional
      // backstop, not something only reachable through the runner's narrow token path.
      await runInTenantContext(migrator.db, { orgId: orgAId, userId }, () =>
        getTenantDb().update(builds).set({ orgId: otherOrgId }).where(eq(builds.id, buildId)),
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as { cause?: Error }).cause?.message).toMatch(/org_id is immutable/i);

    let caughtProject: unknown;
    try {
      await runInTenantContext(migrator.db, { orgId: orgAId, userId }, () =>
        getTenantDb().update(builds).set({ projectId: uuidv7() }).where(eq(builds.id, buildId)),
      );
    } catch (error) {
      caughtProject = error;
    }
    expect(caughtProject).toBeInstanceOf(Error);
    expect((caughtProject as { cause?: Error }).cause?.message).toMatch(/project_id is immutable/i);
  });

  it("org B's tenant context cannot see org A's build", async () => {
    await insertBuild();
    const seenFromB = await runInTenantContext(app.db, { orgId: orgBId, userId }, () =>
      getTenantDb().select().from(builds),
    );
    expect(seenFromB).toHaveLength(0);
  });

  it('a direct query outside any context sees zero builds (fail closed)', async () => {
    await insertBuild();
    const seen = await app.db.select().from(builds);
    expect(seen).toHaveLength(0);
  });

  it("runInWorkerBuildContext can also read the build's own project (projects_worker_access), but not a different project in the same org", async () => {
    const buildId = await insertBuild();

    const seenOwnProject = await runInWorkerBuildContext(app.db, buildId, () =>
      getTenantDb().select().from(projects).where(eq(projects.id, projectAId)),
    );
    expect(seenOwnProject).toHaveLength(1);

    const seenOtherProject = await runInWorkerBuildContext(app.db, buildId, () =>
      getTenantDb().select().from(projects).where(eq(projects.id, projectA2Id)),
    );
    expect(seenOtherProject).toHaveLength(0);
  });

  it('runInWorkerBuildContext finds a build by its raw id alone — no token, no org_id needed', async () => {
    const buildId = await insertBuild();

    const result = await runInWorkerBuildContext(app.db, buildId, async (build) => {
      expect(build.id).toBe(buildId);
      expect(build.orgId).toBe(orgAId);
      return build.status;
    });

    expect(result).toBe('queued');
  });

  it('runInWorkerBuildContext can update the one build it looked up (status/step_timings/ipaKey)', async () => {
    const buildId = await insertBuild();

    const updated = await runInWorkerBuildContext(app.db, buildId, () =>
      getTenantDb()
        .update(builds)
        .set({ status: 'done', stepTimings: [{ step: 'repack', durationMs: 42 }], ipaKey: 'orgs/x/builds/y/app.ipa' })
        .where(eq(builds.id, buildId))
        .returning(),
    );

    expect(updated).toHaveLength(1);
    expect(updated![0]!.status).toBe('done');
    expect(updated![0]!.stepTimings).toEqual([{ step: 'repack', durationMs: 42 }]);
  });

  it("runInWorkerBuildContext does NOT see a different build, even in the same project/org — it's scoped to exactly the one id looked up", async () => {
    const buildId = await insertBuild();
    const otherBuildId = uuidv7();

    const seenOther = await runInWorkerBuildContext(app.db, buildId, () =>
      getTenantDb().select().from(builds).where(eq(builds.id, otherBuildId)),
    );
    expect(seenOther).toHaveLength(0);

    const seenAll = await runInWorkerBuildContext(app.db, buildId, () => getTenantDb().select().from(builds));
    expect(seenAll).toHaveLength(1);
    expect(seenAll![0]!.id).toBe(buildId);
  });

  it('runInWorkerBuildContext does NOT see memberships/invitations/organizations — it never sets app.org_id', async () => {
    const buildId = await insertBuild();

    const seenMemberships = await runInWorkerBuildContext(app.db, buildId, () => getTenantDb().select().from(memberships));
    expect(seenMemberships).toHaveLength(0);

    const seenOrgs = await runInWorkerBuildContext(app.db, buildId, () => getTenantDb().select().from(organizations));
    expect(seenOrgs).toHaveLength(0);
  });

  it('runInWorkerBuildContext returns undefined for a build id that does not exist', async () => {
    const result = await runInWorkerBuildContext(app.db, uuidv7(), async () => 'should not run');
    expect(result).toBeUndefined();
  });

  it('a direct query outside any context sees zero builds even by raw id (fail closed) — app.worker_build_id must actually be set', async () => {
    const buildId = await insertBuild();
    const seen = await app.db.select().from(builds).where(eq(builds.id, buildId));
    expect(seen).toHaveLength(0);
  });

  it('runInInstallLookupContext finds a build by its raw id and can also read its own project (projects_install_select)', async () => {
    const buildId = await insertBuild();

    const result = await runInInstallLookupContext(app.db, buildId, async (build) => {
      expect(build.id).toBe(buildId);
      const [project] = await getTenantDb().select().from(projects).where(eq(projects.id, build.projectId));
      return project;
    });

    expect(result?.id).toBe(projectAId);
  });

  it('runInInstallLookupContext does NOT see a different project, even in the same org', async () => {
    const buildId = await insertBuild();
    const seenOther = await runInInstallLookupContext(app.db, buildId, () =>
      getTenantDb().select().from(projects).where(eq(projects.id, projectA2Id)),
    );
    expect(seenOther).toHaveLength(0);
  });

  it('runInInstallLookupContext grants SELECT only — an UPDATE through it affects 0 rows, unlike runInWorkerBuildContext', async () => {
    const buildId = await insertBuild();

    const updated = await runInInstallLookupContext(app.db, buildId, () =>
      getTenantDb().update(builds).set({ status: 'failed', error: 'should never apply' }).where(eq(builds.id, buildId)).returning(),
    );
    expect(updated).toHaveLength(0);

    // Confirm it's truly unaffected, not just that the UPDATE's own WHERE missed it.
    const stillQueued = await runInInstallLookupContext(app.db, buildId, async (build) => build.status);
    expect(stillQueued).toBe('queued');
  });

  it('runInInstallLookupContext returns undefined for a build id that does not exist', async () => {
    const result = await runInInstallLookupContext(app.db, uuidv7(), async () => 'should not run');
    expect(result).toBeUndefined();
  });

  it('a direct query outside any context sees zero builds even under the install GUC name (fail closed) — app.install_build_id must actually be set', async () => {
    const buildId = await insertBuild();
    const seen = await app.db.select().from(builds).where(eq(builds.id, buildId));
    expect(seen).toHaveLength(0);
  });

  it('the partial unique index rejects a second queued/building build for the same project', async () => {
    await insertBuild();

    let caught: unknown;
    try {
      await insertBuild();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as { cause?: Error }).cause?.message).toMatch(/builds_one_active_per_project/i);
  });
});
