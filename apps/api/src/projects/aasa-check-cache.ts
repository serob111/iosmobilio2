import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import type { AasaCheckStatus } from './aasa.js';

const TTL_SECONDS = 10 * 60;

/**
 * Same shape as preview/proxy/proxy-cache.ts's ProxyCacheService — a direct Redis
 * get/set with a TTL, not a shared abstraction (the two cache completely different
 * things: a proxied response body vs. a small status object). Exists so the editor
 * polling "is my AASA file correct?" doesn't re-fetch the client's own site on every
 * load; `refresh` lets a caller force a re-check (e.g. a "Re-check" button) past this.
 */
@Injectable()
export class AasaCheckCacheService implements OnModuleDestroy {
  private readonly redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
    maxRetriesPerRequest: null,
  });

  private key(projectId: string): string {
    return `aasa-check:${projectId}`;
  }

  async get(projectId: string): Promise<AasaCheckStatus | null> {
    const raw = await this.redis.get(this.key(projectId));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as AasaCheckStatus;
    } catch {
      return null;
    }
  }

  async set(projectId: string, status: AasaCheckStatus): Promise<void> {
    await this.redis.set(this.key(projectId), JSON.stringify(status), 'EX', TTL_SECONDS);
  }

  async onModuleDestroy(): Promise<void> {
    this.redis.disconnect();
  }
}
