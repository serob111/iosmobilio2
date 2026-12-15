import { isStandaloneNative } from '../lib/env';
import { pushLog } from '../lib/debugLog';
import { demoConfig } from './demoConfig';
import { BundledConfigSource } from './sources/BundledConfigSource';
import { StaticConfigSource } from './sources/StaticConfigSource';
import type { ConfigSource, ConfigSourceResult } from './sources/ConfigSource';

export type LoadConfigResult = ConfigSourceResult;

/**
 * Expo Go and the web preview have no .app bundle to read mobilio/config.json from at
 * all — demoConfig (wrapped as a ConfigSource so callers never special-case it) is the
 * only thing that makes sense there, not an error state. Every other build
 * (standalone native — Ad Hoc, App Store) reads mobilio/config.json from the .app
 * bundle itself. Mobilio Preview's future RemoteConfigSource isn't selected here yet —
 * no live caller exists until Preview itself is built.
 */
function resolveConfigSource(): ConfigSource {
  if (!isStandaloneNative) {
    pushLog('info', 'config', 'Not a standalone native build — using demo config');
    return new StaticConfigSource(demoConfig);
  }
  return new BundledConfigSource();
}

export async function loadProjectConfig(): Promise<LoadConfigResult> {
  return resolveConfigSource().load();
}
