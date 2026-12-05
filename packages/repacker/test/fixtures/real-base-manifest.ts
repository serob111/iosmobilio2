import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = join(__dirname, 'real-base-manifest.json');

export type RealBaseManifest = {
  releaseTag: string;
  assetName: string;
  shellVersion: string;
  gitSha: string;
  xcodeVersion: string;
  sha256: string;
  nestedBundles: string[];
  checks: Array<{ name: string; passed: boolean; detail: string }>;
};

/**
 * Provenance + pinned sha256 for the real, macOS-compiled apps/shell base.ipa
 * published as the `shell-fixture-real-v1` GitHub Release asset —
 * `.github/scripts/fetch-real-base-ipa.mjs` downloads and verifies it against this
 * same file's `sha256` before any bench touches it.
 */
export async function loadRealBaseManifest(): Promise<RealBaseManifest> {
  return JSON.parse(await readFile(MANIFEST_PATH, 'utf8')) as RealBaseManifest;
}
