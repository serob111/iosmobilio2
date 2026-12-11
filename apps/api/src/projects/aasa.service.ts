import { Injectable, InternalServerErrorException } from '@nestjs/common';
import type { ProjectConfig } from '@mobilio/config';
import { buildAasaDocument, checkClientAasa, type AasaCheckStatus, type AasaDocument } from './aasa.js';
import { AasaCheckCacheService } from './aasa-check-cache.js';

@Injectable()
export class AasaService {
  constructor(private readonly cache: AasaCheckCacheService) {}

  buildDocument(config: ProjectConfig): AasaDocument {
    return buildAasaDocument(config, this.teamId());
  }

  async checkStatus(projectId: string, config: ProjectConfig, refresh: boolean): Promise<AasaCheckStatus> {
    if (!refresh) {
      const cached = await this.cache.get(projectId);
      if (cached) return cached;
    }
    const status = await checkClientAasa(config, this.teamId());
    await this.cache.set(projectId, status);
    return status;
  }

  /**
   * Read lazily, not validated at boot like validateBuildEnv() — this endpoint has no
   * live caller until a client's own domain and Ad Hoc signing are actually in place
   * (APPLE_TEAM_ID isn't provisioned yet, see STATUS.md's open questions), so a
   * deployment without it should still start; only this feature becomes unavailable.
   */
  private teamId(): string {
    const teamId = process.env.APPLE_TEAM_ID;
    if (!teamId) {
      throw new InternalServerErrorException({
        code: 'APPLE_TEAM_ID_NOT_CONFIGURED',
        message: 'APPLE_TEAM_ID is not configured',
      });
    }
    return teamId;
  }
}
