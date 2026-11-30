import { Readable } from 'node:stream';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { runInTenantContext, runInBuildContext, runInInstallLookupContext, getTenantDb, schema, eq, and, desc } from '@mobilio/db';
import type { ProjectConfig } from '@mobilio/config';
import { type ObjectStorage, ObjectNotFoundError, buildIpaKey, projectIconKey } from '@mobilio/storage';
import { uuidv7 } from 'uuidv7';
import { DbService } from '../db/db.service.js';
import { OBJECT_STORAGE } from '../storage/object-storage.token.js';
import { generateLetterAvatar } from '../projects/icon.js';
import { BUILD_RUNNER, type BuildRunner } from './build-runner.js';
import { generateBuildToken } from './build-token.js';
import { createIpaValidationStream, IpaValidationError } from './ipa-stream.js';
import { buildManifestPlist } from './manifest-plist.js';

/**
 * Opaque identifier for which version of the apps/shell build template a build ran
 * against — not tied to GitHub in any way, just a value recorded on the row and handed
 * back via getBuildConfig so a future (non-GitHub) runner has the same information.
 */
const BUILD_TEMPLATE_VERSION = '1';

const RUNNING_STATUSES = ['queued', 'building'] as const;

function isActiveBuildConflict(error: unknown): boolean {
  const cause = (error as { cause?: { code?: string; constraint?: string } } | undefined)?.cause;
  return cause?.code === '23505' && cause?.constraint === 'builds_one_active_per_project';
}

export type BuildSummary = {
  id: string;
  kind: string;
  status: string;
  runId: number | null;
  runUrl: string | null;
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
  /** RepackStepTiming[] ({step, durationMs}[]) — only ever non-null for 'adhoc' builds, written incrementally by the repack job as it runs, not just once at completion. */
  stepTimings: unknown;
};

@Injectable()
export class BuildsService {
  constructor(
    private readonly dbService: DbService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(BUILD_RUNNER) private readonly buildRunner: BuildRunner,
  ) {}

  // ---------------------------------------------------------------------------------
  // User-facing (session + OrgGuard + ProjectGuard)
  // ---------------------------------------------------------------------------------

  /**
   * POST /orgs/:orgId/projects/:projectId/builds — the partial unique index
   * (builds_one_active_per_project) is the real guarantee against a concurrent double
   * dispatch; this doesn't pre-check "is one already running" itself, it just inserts
   * and catches the resulting unique-violation if it loses that race.
   */
  async createBuild(orgId: string, userId: string, projectId: string, apiPublicUrl: string): Promise<{ id: string; status: 'queued' }> {
    const { rawToken, tokenHash, expiresAt } = generateBuildToken();
    const buildId = uuidv7();

    try {
      await runInTenantContext(this.dbService.db, { orgId, userId }, () =>
        getTenantDb().insert(schema.builds).values({
          id: buildId,
          orgId,
          projectId,
          status: 'queued',
          tokenHash,
          tokenExpiresAt: expiresAt,
          templateVersion: BUILD_TEMPLATE_VERSION,
        }),
      );
    } catch (error) {
      if (isActiveBuildConflict(error)) {
        throw new ConflictException({
          code: 'BUILD_IN_PROGRESS',
          message: 'A build is already in progress for this project',
        });
      }
      throw error;
    }

    try {
      await this.buildRunner.dispatch({ id: buildId, token: rawToken, baseUrl: apiPublicUrl });
    } catch (error) {
      await runInTenantContext(this.dbService.db, { orgId, userId }, () =>
        getTenantDb()
          .update(schema.builds)
          .set({
            status: 'failed',
            error: error instanceof Error ? error.message : 'Failed to dispatch build',
            tokenHash: null,
            tokenExpiresAt: null,
            finishedAt: new Date(),
          })
          .where(eq(schema.builds.id, buildId)),
      );
      throw new BadGatewayException({ code: 'BUILD_DISPATCH_FAILED', message: 'Failed to start the build' });
    }

    return { id: buildId, status: 'queued' };
  }

  /** GET /orgs/:orgId/projects/:projectId/builds — the 20 most recent, newest first. */
  async listBuilds(orgId: string, userId: string, projectId: string): Promise<BuildSummary[]> {
    return runInTenantContext(this.dbService.db, { orgId, userId }, () =>
      getTenantDb()
        .select({
          id: schema.builds.id,
          kind: schema.builds.kind,
          status: schema.builds.status,
          runId: schema.builds.runId,
          runUrl: schema.builds.runUrl,
          error: schema.builds.error,
          startedAt: schema.builds.startedAt,
          finishedAt: schema.builds.finishedAt,
          createdAt: schema.builds.createdAt,
          stepTimings: schema.builds.stepTimings,
        })
        .from(schema.builds)
        .where(eq(schema.builds.projectId, projectId))
        .orderBy(desc(schema.builds.createdAt))
        .limit(20),
    );
  }

  /** GET /orgs/:orgId/projects/:projectId/builds/:buildId */
  async getBuild(orgId: string, userId: string, projectId: string, buildId: string): Promise<BuildSummary> {
    const build = await runInTenantContext(this.dbService.db, { orgId, userId }, async () => {
      const [row] = await getTenantDb()
        .select()
        .from(schema.builds)
        .where(and(eq(schema.builds.id, buildId), eq(schema.builds.projectId, projectId)));
      return row;
    });
    if (!build) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Build not found' });
    }
    return build;
  }

  /**
   * GET /orgs/:orgId/projects/:projectId/builds/:buildId/ipa — 302 only once the build is
   * done. Deliberately queries the full row (not getBuild's narrowed BuildSummary) to get
   * at ipaKey directly: since uploadIpa now writes every attempt under its own per-attempt
   * key (see uploadIpa's comment), the real object key is whatever ipaKey the winning
   * attempt recorded, not a key recomputed from orgId/projectId/buildId alone.
   */
  async getIpaUrl(orgId: string, userId: string, projectId: string, buildId: string): Promise<string> {
    const build = await runInTenantContext(this.dbService.db, { orgId, userId }, async () => {
      const [row] = await getTenantDb()
        .select()
        .from(schema.builds)
        .where(and(eq(schema.builds.id, buildId), eq(schema.builds.projectId, projectId)));
      return row;
    });
    if (!build) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Build not found' });
    }
    if (build.status !== 'done' || !build.ipaKey) {
      throw new NotFoundException({ code: 'IPA_NOT_READY', message: 'No .ipa available for this build yet' });
    }

    const project = await runInTenantContext(this.dbService.db, { orgId, userId }, async () => {
      const [row] = await getTenantDb().select().from(schema.projects).where(eq(schema.projects.id, projectId));
      return row;
    });
    const slug = (project?.config as ProjectConfig | undefined)?.slug ?? 'app';

    return this.storage.signedUrl(build.ipaKey, 300, `${slug}.ipa`);
  }

  // ---------------------------------------------------------------------------------
  // Public install-facing (runInInstallLookupContext — no session, no token: the only
  // "proof" a device presents is the three ids already in its own itms-services url)
  // ---------------------------------------------------------------------------------

  /**
   * GET /orgs/:orgId/projects/:projectId/builds/:buildId/manifest.plist — what an
   * itms-services://?action=download-manifest&url=... link actually points at. Both
   * this and the .ipa's own signed url (getInstallIpaUrl) are generated fresh on every
   * request, never stored — a persisted manifest.plist would either embed a presigned
   * S3 url that expires in minutes, or go stale the moment anything it references
   * changes, for a file meant to be fetchable for as long as the build exists.
   */
  async getInstallManifest(orgId: string, projectId: string, buildId: string): Promise<string> {
    const result = await runInInstallLookupContext(this.dbService.db, buildId, async (build) => {
      if (build.orgId !== orgId || build.projectId !== projectId) {
        return { kind: 'not-found' } as const;
      }
      if (build.status !== 'done' || !build.ipaKey || !build.shortVersion) {
        return { kind: 'not-ready' } as const;
      }
      const [project] = await getTenantDb().select().from(schema.projects).where(eq(schema.projects.id, projectId));
      if (!project) {
        return { kind: 'not-found' } as const;
      }
      return { kind: 'ready', shortVersion: build.shortVersion, project } as const;
    });

    if (!result || result.kind === 'not-found') {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Build not found' });
    }
    if (result.kind === 'not-ready') {
      throw new NotFoundException({ code: 'IPA_NOT_READY', message: 'No .ipa available for this build yet' });
    }

    const projectConfig = result.project.config as ProjectConfig;
    const apiPublicUrl = process.env.API_PUBLIC_URL ?? '';
    return buildManifestPlist({
      ipaUrl: `${apiPublicUrl}/orgs/${orgId}/projects/${projectId}/builds/${buildId}/install.ipa`,
      bundleId: projectConfig.bundleId,
      shortVersion: result.shortVersion,
      displayName: projectConfig.name,
    });
  }

  /** GET /orgs/:orgId/projects/:projectId/builds/:buildId/install.ipa — 302 to a fresh signed S3 url; this is the stable address manifest.plist's own url points at. */
  async getInstallIpaUrl(orgId: string, projectId: string, buildId: string): Promise<string> {
    const build = await runInInstallLookupContext(this.dbService.db, buildId, async (row) => row);
    if (!build || build.orgId !== orgId || build.projectId !== projectId) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Build not found' });
    }
    if (build.status !== 'done' || !build.ipaKey) {
      throw new NotFoundException({ code: 'IPA_NOT_READY', message: 'No .ipa available for this build yet' });
    }
    return this.storage.signedUrl(build.ipaKey, 300, 'app.ipa');
  }

  // ---------------------------------------------------------------------------------
  // Runner-facing (BuildRunnerGuard — token auth, no session)
  // ---------------------------------------------------------------------------------

  /** POST /builds/:id/start — queued -> building. Idempotent: calling it again while already building just re-records runId/runUrl. */
  async startBuild(tokenHash: string, runId: number, runUrl: string): Promise<{ status: string }> {
    const updated = await runInBuildContext(this.dbService.db, tokenHash, async (build) => {
      if (!RUNNING_STATUSES.includes(build.status as (typeof RUNNING_STATUSES)[number])) {
        throw new ConflictException({ code: 'INVALID_BUILD_STATE', message: `Cannot start from status ${build.status}` });
      }
      const [row] = await getTenantDb()
        .update(schema.builds)
        .set({ status: 'building', runId, runUrl, startedAt: build.startedAt ?? new Date() })
        .where(eq(schema.builds.id, build.id))
        .returning();
      return row;
    });
    if (!updated) {
      throw new NotFoundException({ code: 'BUILD_NOT_FOUND', message: 'Build not found' });
    }
    return { status: updated.status };
  }

  /**
   * POST /builds/:id/progress — lets an HTTP-authenticated runner (the GitHub Actions
   * one today, or a test driving the FakeRunner the way journey.spec.ts/
   * repack-journey.spec.ts do) report step_timings incrementally, the same way
   * RepackRunner's own in-process worker (apps/worker's processRepackJob) already does
   * via direct DB access — this is the HTTP-callback equivalent for a runner that
   * doesn't share a database connection with apps/api. Idempotent and not
   * status-gated beyond RUNNING_STATUSES: a late/duplicate progress report for a build
   * that's already finished is harmless to ignore, not worth a 409 for.
   */
  async reportProgress(tokenHash: string, stepTimings: Array<{ step: string; durationMs: number }>): Promise<void> {
    const found = await runInBuildContext(this.dbService.db, tokenHash, async (build) => {
      if (RUNNING_STATUSES.includes(build.status as (typeof RUNNING_STATUSES)[number])) {
        await getTenantDb().update(schema.builds).set({ stepTimings }).where(eq(schema.builds.id, build.id));
      }
      // A late/duplicate report for a build that's already done/failed is a harmless
      // no-op, not an error — same "best-effort progress" philosophy as apps/worker's
      // own reportProgress (repack-job.ts), which swallows write failures entirely.
      return true;
    });
    if (!found) {
      throw new NotFoundException({ code: 'BUILD_NOT_FOUND', message: 'Build not found' });
    }
  }

  /** GET /builds/:id/config */
  async getBuildConfig(tokenHash: string): Promise<{ config: ProjectConfig; templateVersion: string | null }> {
    const result = await runInBuildContext(this.dbService.db, tokenHash, async (build) => {
      const [project] = await getTenantDb().select().from(schema.projects).where(eq(schema.projects.id, build.projectId));
      return { config: project!.config as ProjectConfig, templateVersion: build.templateVersion };
    });
    if (!result) {
      throw new NotFoundException({ code: 'BUILD_NOT_FOUND', message: 'Build not found' });
    }
    return result;
  }

  /**
   * GET /builds/:id/icon — streamed PNG. orgId/projectId already live on the build row,
   * so no extra query is needed in the common case. Falls back to a generated letter
   * avatar — same as DraftsService.claimDraft's icon handling — only on a genuinely
   * missing object; any other storage failure is a real problem and still fails the
   * request rather than silently papering over it with a fake icon.
   */
  async getIconStream(tokenHash: string): Promise<Readable> {
    const build = await runInBuildContext(this.dbService.db, tokenHash, async (row) => row);
    if (!build) {
      throw new NotFoundException({ code: 'BUILD_NOT_FOUND', message: 'Build not found' });
    }
    try {
      return await this.storage.getStream(projectIconKey(build.orgId, build.projectId));
    } catch (error) {
      if (!(error instanceof ObjectNotFoundError)) {
        throw error;
      }
      const project = await runInBuildContext(this.dbService.db, tokenHash, async () => {
        const [row] = await getTenantDb().select().from(schema.projects).where(eq(schema.projects.id, build.projectId));
        return row;
      });
      const config = project?.config as ProjectConfig | undefined;
      const avatar = await generateLetterAvatar(config?.name?.charAt(0) || '?', config?.theme?.primary ?? '#336699');
      return Readable.from(avatar);
    }
  }

  /**
   * POST /builds/:id/ipa — only from status 'building'; streams straight through to
   * storage. Each attempt gets its own object key (a retried runner call, or two
   * concurrent requests somehow racing) — sharing one static key would let whichever
   * attempt finishes storage.putStream LAST silently overwrite the other's bytes, even
   * after the loser's own finalize below correctly loses the DB race. Only the attempt
   * that wins the DB update gets its key recorded on the build; the loser's cleanup
   * deletes exactly its own key, never the winner's.
   */
  async uploadIpa(tokenHash: string, currentBuild: { id: string; orgId: string; projectId: string; status: string }, body: Readable): Promise<void> {
    if (currentBuild.status !== 'building') {
      throw new ConflictException({
        code: 'INVALID_BUILD_STATE',
        message: `Cannot upload an .ipa from status ${currentBuild.status}`,
      });
    }

    const key = `${buildIpaKey(currentBuild.orgId, currentBuild.projectId, currentBuild.id)}-${uuidv7()}`;
    const validated = body.pipe(createIpaValidationStream());
    try {
      await this.storage.putStream(key, validated, 'application/octet-stream');
    } catch (error) {
      if (error instanceof IpaValidationError) {
        throw error.code === 'IPA_TOO_LARGE'
          ? new PayloadTooLargeException(error.message)
          : new BadRequestException({ code: 'INVALID_IPA', message: error.message });
      }
      throw error;
    }

    const updated = await runInBuildContext(this.dbService.db, tokenHash, async (build) => {
      if (build.status !== 'building') {
        return undefined;
      }
      // status = 'building' belongs in the WHERE clause itself, not just the early
      // check above: two concurrent finalizes can both pass that check against their
      // own pre-commit snapshot, then one blocks on the other's row lock. Once
      // unblocked, Postgres re-evaluates this WHERE against the now-committed row
      // before proceeding (EvalPlanQual) — without this condition here, the second
      // attempt would still match on id alone and overwrite the first attempt's ipaKey,
      // and both would report success. With it, the second attempt's WHERE no longer
      // matches (status is already 'done'), so it updates 0 rows and correctly loses.
      const [row] = await getTenantDb()
        .update(schema.builds)
        .set({ status: 'done', ipaKey: key, finishedAt: new Date(), tokenHash: null, tokenExpiresAt: null })
        .where(and(eq(schema.builds.id, build.id), eq(schema.builds.status, 'building')))
        .returning();
      return row;
    });

    if (!updated) {
      await this.storage.delete(key).catch(() => {});
      throw new ConflictException({ code: 'INVALID_BUILD_STATE', message: 'Build is no longer building' });
    }
  }

  /** POST /builds/:id/fail — from queued or building. */
  async failBuild(tokenHash: string, errorText: string): Promise<void> {
    const truncated = errorText.slice(0, 2000);
    const updated = await runInBuildContext(this.dbService.db, tokenHash, async (build) => {
      if (!RUNNING_STATUSES.includes(build.status as (typeof RUNNING_STATUSES)[number])) {
        throw new ConflictException({ code: 'INVALID_BUILD_STATE', message: `Cannot fail from status ${build.status}` });
      }
      const [row] = await getTenantDb()
        .update(schema.builds)
        .set({ status: 'failed', error: truncated, finishedAt: new Date(), tokenHash: null, tokenExpiresAt: null })
        .where(eq(schema.builds.id, build.id))
        .returning();
      return row;
    });
    if (!updated) {
      throw new NotFoundException({ code: 'BUILD_NOT_FOUND', message: 'Build not found' });
    }
  }
}
