import { parseProjectConfig } from '@mobilio/config';
import { pushLog } from '../../lib/debugLog';
import type { ConfigSource, ConfigSourceResult } from './ConfigSource';

/** Injected so this class never hard-codes a URL/transport — the real implementation (Mobilio Preview's own build phase) fetches from apps/api's preview-by-capability-slug endpoint; tests pass a mock. */
export type FetchRemoteConfig = (capabilitySlug: string) => Promise<unknown>;

/**
 * Stub for Mobilio Preview's future capability-slug flow — not wired into
 * loadProjectConfig yet (no live caller exists until Mobilio Preview itself is built,
 * see [[2026-12-05-mobilio-preview-appstore-review-requirements]]). Fetches a
 * project's config live, by capability slug, instead of reading it from the .app
 * bundle — the one thing BundledConfigSource structurally can't do, since Preview is
 * a single shared binary that previews whichever project's slug the user scanned,
 * not a per-client repack with its own baked-in mobilio/config.json.
 */
export class RemoteConfigSource implements ConfigSource {
  constructor(
    private readonly capabilitySlug: string,
    private readonly fetchRemoteConfig: FetchRemoteConfig,
  ) {}

  async load(): Promise<ConfigSourceResult> {
    let raw: unknown;
    try {
      raw = await this.fetchRemoteConfig(this.capabilitySlug);
    } catch (error) {
      pushLog('error', 'config', 'Failed to fetch remote config', String(error));
      return { status: 'missing' };
    }
    const parsed = parseProjectConfig(raw);
    if (!parsed.success) {
      pushLog('error', 'config', 'Remote config failed validation', parsed.errors);
      return { status: 'invalid', errors: parsed.errors };
    }
    return { status: 'ok', config: parsed.data };
  }
}
