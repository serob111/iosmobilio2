import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { createDb } from '../src/client';
import { runInTenantContext, runInBuildContext, getTenantDb } from '../src/tenant-context';
import { organizations, memberships, users, projects, builds } from '../src/schema';

const hasLiveDb = Boolean(process.env.DATABASE_URL) && Boolean(process.env.MIGRATOR_DATABASE_URL);
if (!hasLiveDb && process.env.REQUIRE_LIVE_SERVICES === 'true') {
  throw new Error('REQUIRE_LIVE_SERVICES=true but DATABASE_URL/MIGRATOR_DATABASE_URL are not set');
}

type WatchdogRow = { id: string; orgId: string; projectId: string };

describe.skipIf(!hasLiveDb)('builds watchdog: public.fail_stuck_builds (live Postgres)', () => {
  const migrator = createDb(process.env.MIGRATOR_DATABASE_URL!);
  const app = createDb(process.env.DATABASE_URL!);

  const userId = `builds-watchdog-test-${uuidv7()}`;
  const orgId = uuidv7();
  let projectId: string;
  let project2Id: string;

  beforeAll(async () => {
    await migrator.db.insert(users).values({ id: userId, name: 'Builds Watchdog Test', email: `${userId}@example.com` });

    await runInTenantContext(migrator.db, { orgId, userId }, async () => {
      const tx = getTenantDb();
      await tx.insert(organizations).values({ id: orgId, name: 'Watchdog Org', slug: `watchdog-org-${orgId}` });
      await tx.insert(memberships).values({ userId, orgId, role: 'owner' });
      projectId = uuidv7();
      await tx.insert(projects).values({
        id: projectId,
        orgId,
        name: 'Project',
        sourceUrl: 'https://watchdog.example/',
        config: { id: projectId, name: 'Project' },
      });
      project2Id = uuidv7();
      await tx.insert(projects).values({
        id: project2Id,
        orgId,
        name: 'Project 2',
        sourceUrl: 'https://watchdog2.example/',
        config: { id: project2Id, name: 'Project 2' },
      });
    });
  });

  beforeEach(async () => {
    // The partial unique index (one active build per project) means a leftover row from
    // a previous test would spuriously trip it in the next one. Explicit org_id
    // condition (not a bare delete(builds)) — belt-and-suspenders on top of
    // builds_watchdog now being SELECT/UPDATE only (0030): even before that fix, an
    // unscoped delete here was matched by builds_watchdog's status-only USING clause
    // with no org_id check, letting one test file's cleanup delete a *different* file's
    // concurrently-running queued/building build (the "Build <id> not found" flake).
    await runInTenantContext(migrator.db, { orgId, userId }, () => getTenantDb().delete(builds).where(eq(builds.orgId, orgId)));
  });

  afterAll(async () => {
    await runInTenantContext(migrator.db, { orgId, userId }, async () => {
      await getTenantDb().delete(projects).where(eq(projects.orgId, orgId));
      await getTenantDb().delete(memberships).where(eq(memberships.orgId, orgId));
    });
    await migrator.db.delete(organizations).where(eq(organizations.id, orgId));
    await migrator.db.delete(users).where(eq(users.id, userId));
    await migrator.pool.end();
    await app.pool.end();
  });

  async function insertBuild(overrides: Partial<typeof builds.$inferInsert> & { projectId?: string } = {}): Promise<string> {
    const id = uuidv7();
    await runInTenantContext(migrator.db, { orgId, userId }, () =>
      getTenantDb()
        .insert(builds)
        .values({
          id,
          orgId,
          projectId: overrides.projectId ?? projectId,
          status: 'queued',
          ...overrides,
        }),
    );
    return id;
  }

  async function callWatchdog(db: ReturnType<typeof createDb>['db'], batch = 200): Promise<WatchdogRow[]> {
    const result = await db.execute<{ id: string; org_id: string; project_id: string }>(
      sql`select * from public.fail_stuck_builds(${batch})`,
    );
    return result.rows.map((row) => ({ id: row.id, orgId: row.org_id, projectId: row.project_id }));
  }

  it('fails an appstore build queued past 30 minutes (by created_at) — unchanged threshold', async () => {
    const tokenHash = `watchdog-hash-${uuidv7()}`;
    const buildId = await insertBuild({
      kind: 'appstore',
      tokenHash,
      tokenExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
      createdAt: new Date(Date.now() - 31 * 60 * 1000),
    });

    const failed = await callWatchdog(app.db);
    expect(failed.map((r) => r.id)).toContain(buildId);

    const [row] = await migrator.db.select().from(builds).where(eq(builds.id, buildId));
    expect(row?.status).toBe('failed');
    expect(row?.error).toBe('timeout');
    expect(row?.tokenHash).toBeNull();
    expect(row?.tokenExpiresAt).toBeNull();
    expect(row?.finishedAt).not.toBeNull();
  });

  it('fails an appstore build stuck building past 60 minutes (by started_at) — unchanged threshold', async () => {
    const tokenHash = `watchdog-hash-${uuidv7()}`;
    const buildId = await insertBuild({
      kind: 'appstore',
      status: 'building',
      tokenHash,
      tokenExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
      startedAt: new Date(Date.now() - 61 * 60 * 1000),
    });

    const failed = await callWatchdog(app.db);
    expect(failed.map((r) => r.id)).toContain(buildId);

    const [row] = await migrator.db.select().from(builds).where(eq(builds.id, buildId));
    expect(row?.status).toBe('failed');
  });

  it('does NOT fail an appstore build only 4 minutes queued — the 30-minute threshold does not apply early', async () => {
    const buildId = await insertBuild({ kind: 'appstore', createdAt: new Date(Date.now() - 4 * 60 * 1000) });
    const failed = await callWatchdog(app.db);
    expect(failed.map((r) => r.id)).not.toContain(buildId);
  });

  it('fails an adhoc build queued past 3 minutes (by created_at) — the new, much shorter threshold', async () => {
    const buildId = await insertBuild({ kind: 'adhoc', createdAt: new Date(Date.now() - 4 * 60 * 1000) });

    const failed = await callWatchdog(app.db);
    expect(failed.map((r) => r.id)).toContain(buildId);

    const [row] = await migrator.db.select().from(builds).where(eq(builds.id, buildId));
    expect(row?.status).toBe('failed');
    expect(row?.error).toBe('timeout');
  });

  it('fails an adhoc build stuck building past 5 minutes (by started_at) — the new, much shorter threshold', async () => {
    const buildId = await insertBuild({ kind: 'adhoc', status: 'building', startedAt: new Date(Date.now() - 6 * 60 * 1000) });

    const failed = await callWatchdog(app.db);
    expect(failed.map((r) => r.id)).toContain(buildId);

    const [row] = await migrator.db.select().from(builds).where(eq(builds.id, buildId));
    expect(row?.status).toBe('failed');
  });

  it('does NOT fail an adhoc build only 2 minutes queued — under its own 3-minute threshold', async () => {
    const buildId = await insertBuild({ kind: 'adhoc', createdAt: new Date(Date.now() - 2 * 60 * 1000) });
    const failed = await callWatchdog(app.db);
    expect(failed.map((r) => r.id)).not.toContain(buildId);
    const [row] = await migrator.db.select().from(builds).where(eq(builds.id, buildId));
    expect(row?.status).toBe('queued');
  });

  it('does not touch a fresh queued build, a fresh building build, or a done build', async () => {
    const freshQueuedId = await insertBuild({ createdAt: new Date() });
    const freshBuildingId = await insertBuild({
      status: 'building',
      projectId: project2Id,
      startedAt: new Date(),
    });
    // 'done' isn't covered by the partial unique index at all, so this can freely
    // reuse projectId even though freshQueuedId already occupies that project's one
    // active-build slot.
    const doneId = await insertBuild({ status: 'done', projectId });

    const failed = await callWatchdog(app.db);
    const failedIds = failed.map((r) => r.id);
    expect(failedIds).not.toContain(freshQueuedId);
    expect(failedIds).not.toContain(freshBuildingId);
    expect(failedIds).not.toContain(doneId);

    const rows = await migrator.db
      .select()
      .from(builds)
      .where(eq(builds.id, freshQueuedId));
    expect(rows[0]?.status).toBe('queued');
  });

  it('frees the one-active-build-per-project slot: a new build can be created for the same project afterward', async () => {
    await insertBuild({ kind: 'appstore', createdAt: new Date(Date.now() - 31 * 60 * 1000) });

    // Confirms the slot really was occupied before the sweep.
    let blocked: unknown;
    try {
      await insertBuild();
    } catch (error) {
      blocked = error;
    }
    expect(blocked).toBeInstanceOf(Error);

    await callWatchdog(app.db);

    // Now the stuck build is 'failed' — the partial unique index (WHERE status IN
    // ('queued','building')) no longer covers it, so a new active build is allowed.
    await expect(insertBuild()).resolves.toBeTypeOf('string');
  });

  it("a watchdog-failed build's token stops working immediately", async () => {
    const tokenHash = `watchdog-hash-${uuidv7()}`;
    await insertBuild({
      kind: 'appstore',
      tokenHash,
      tokenExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
      createdAt: new Date(Date.now() - 31 * 60 * 1000),
    });

    await callWatchdog(app.db);

    const result = await runInBuildContext(app.db, tokenHash, async () => 'should not run');
    expect(result).toBeUndefined();
  });

  it('a role without EXECUTE cannot call the function', async () => {
    // mobilio_app has no direct GRANT to run arbitrary SQL as another role, but
    // anyone connecting without the explicit GRANT (simulated here by revoking it
    // for the duration of this one test) must be rejected outright.
    await migrator.db.execute(sql`revoke execute on function public.fail_stuck_builds(int) from mobilio_app`);
    try {
      let caught: unknown;
      try {
        await app.db.execute(sql`select * from public.fail_stuck_builds(10)`);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(Error);
      expect((caught as { cause?: Error }).cause?.message).toMatch(/permission denied/i);
    } finally {
      await migrator.db.execute(sql`grant execute on function public.fail_stuck_builds(int) to mobilio_app`);
    }
  });

  it("mobilio_migrator cannot DELETE a queued build at all — builds_watchdog (0030) only grants SELECT/UPDATE now", async () => {
    const buildId = await insertBuild({ kind: 'appstore', createdAt: new Date(Date.now() - 31 * 60 * 1000) });

    const deleted = await migrator.db.delete(builds).where(eq(builds.id, buildId)).returning();
    expect(deleted).toHaveLength(0);

    const [row] = await migrator.db.select().from(builds).where(eq(builds.id, buildId));
    expect(row?.status).toBe('queued');
  });

  it("reproduces the original flake: migrator cleaning up ITS OWN org's builds with an unscoped delete(builds) can no longer touch another org's queued build", async () => {
    const otherOrgId = uuidv7();
    const otherUserId = `builds-watchdog-test-other-${uuidv7()}`;
    let otherProjectId: string;
    const otherBuildId = uuidv7();

    await migrator.db.insert(users).values({ id: otherUserId, name: 'Other Org User', email: `${otherUserId}@example.com` });
    await runInTenantContext(migrator.db, { orgId: otherOrgId, userId: otherUserId }, async () => {
      const tx = getTenantDb();
      await tx.insert(organizations).values({ id: otherOrgId, name: 'Other Watchdog Org', slug: `other-watchdog-org-${otherOrgId}` });
      await tx.insert(memberships).values({ userId: otherUserId, orgId: otherOrgId, role: 'owner' });
      otherProjectId = uuidv7();
      await tx.insert(projects).values({
        id: otherProjectId,
        orgId: otherOrgId,
        name: 'Other Project',
        sourceUrl: 'https://watchdog-other.example/',
        config: { id: otherProjectId, name: 'Other Project' },
      });
      await tx.insert(builds).values({ id: otherBuildId, orgId: otherOrgId, projectId: otherProjectId, status: 'queued' });
    });

    try {
      // This is exactly the unscoped cleanup pattern that used to flake (now also fixed
      // at the call site in beforeEach above, but re-run here bare to prove the RLS fix
      // holds even without that belt-and-suspenders .where): delete(builds) with no
      // .where, run as migrator inside a DIFFERENT org's tenant context than
      // otherBuildId belongs to.
      await runInTenantContext(migrator.db, { orgId, userId }, () => getTenantDb().delete(builds));

      const [row] = await migrator.db.select().from(builds).where(eq(builds.id, otherBuildId));
      expect(row?.status).toBe('queued');
    } finally {
      await runInTenantContext(migrator.db, { orgId: otherOrgId, userId: otherUserId }, async () => {
        const tx = getTenantDb();
        await tx.delete(builds).where(eq(builds.orgId, otherOrgId));
        await tx.delete(projects).where(eq(projects.orgId, otherOrgId));
        await tx.delete(memberships).where(eq(memberships.orgId, otherOrgId));
      });
      await migrator.db.delete(organizations).where(eq(organizations.id, otherOrgId));
      await migrator.db.delete(users).where(eq(users.id, otherUserId));
    }
  });

  it('batches: a LIMIT smaller than the number of stuck builds only fails that many per call', async () => {
    const idA = await insertBuild({ kind: 'appstore', createdAt: new Date(Date.now() - 31 * 60 * 1000) });
    const idB = await insertBuild({
      kind: 'appstore',
      projectId: project2Id,
      createdAt: new Date(Date.now() - 31 * 60 * 1000),
    });

    const firstBatch = await callWatchdog(app.db, 1);
    expect(firstBatch).toHaveLength(1);

    const secondBatch = await callWatchdog(app.db, 1);
    expect(secondBatch).toHaveLength(1);

    const thirdBatch = await callWatchdog(app.db, 1);
    expect(thirdBatch).toHaveLength(0);

    const failedIds = [...firstBatch, ...secondBatch].map((r) => r.id);
    expect(failedIds.sort()).toEqual([idA, idB].sort());
  });
});
