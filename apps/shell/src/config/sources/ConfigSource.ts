import type { ProjectConfig } from '@mobilio/config';

export type ConfigSourceResult =
  | { status: 'ok'; config: ProjectConfig }
  | { status: 'missing' }
  | { status: 'invalid'; errors: string[] };

/**
 * Every way the shell can obtain a project's config, behind one interface — the rest
 * of the shell (ConfigContext.tsx and everything downstream of it) consumes a
 * `ConfigSource`, never a concrete implementation directly, so a new source (Mobilio
 * Preview's capability-slug fetch, see RemoteConfigSource.ts) is a new class, not a
 * change to every call site. See loadConfig.ts's `resolveConfigSource` for which
 * concrete source is actually chosen, and when.
 */
export interface ConfigSource {
  load(): Promise<ConfigSourceResult>;
}
