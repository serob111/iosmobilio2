import type { ProjectConfig } from '@mobilio/config';
import type { ConfigSource, ConfigSourceResult } from './ConfigSource';

/**
 * Adapts an already-resolved config (demoConfig, for Expo Go / the web preview — see
 * loadConfig.ts's `resolveConfigSource`) to the ConfigSource shape, so callers never
 * need a special case for "the config was already known, not actually loaded from
 * anywhere."
 */
export class StaticConfigSource implements ConfigSource {
  constructor(private readonly config: ProjectConfig) {}

  async load(): Promise<ConfigSourceResult> {
    return { status: 'ok', config: this.config };
  }
}
