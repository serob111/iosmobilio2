#!/usr/bin/env node
// Downloads the real, macOS-compiled apps/shell base.ipa published as a GitHub
// Release asset (shell-fixture-real-v1 — see packages/repacker/test/fixtures/
// real-base-manifest.json for its provenance) and verifies its sha256 against the
// value pinned in that same manifest before bench-repack is allowed to touch it —
// the same "never trust bytes you didn't check" posture as assertBaseChecksum in
// production (packages/repacker/src/checksum.ts).
//
// Usage: node fetch-real-base-ipa.mjs <output-ipa-path>
// Requires the `gh` CLI (preinstalled on GitHub-hosted runners) authenticated via
// GH_TOKEN/GITHUB_TOKEN — a public-repo read, nothing more.
import { createHash } from 'node:crypto';
import { createReadStream, appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = join(__dirname, '..', '..', 'packages', 'repacker', 'test', 'fixtures', 'real-base-manifest.json');

export async function loadRealBaseManifest() {
  return JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
}

async function sha256File(filePath) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

export async function fetchAndVerifyRealBaseIpa(outputPath) {
  const manifest = await loadRealBaseManifest();
  if (!manifest.releaseTag || !manifest.assetName || !manifest.sha256) {
    throw new Error(`${MANIFEST_PATH} is missing releaseTag/assetName/sha256`);
  }

  const args = ['release', 'download', manifest.releaseTag, '-p', manifest.assetName, '-O', outputPath, '--clobber'];
  if (process.env.GITHUB_REPOSITORY) {
    args.push('--repo', process.env.GITHUB_REPOSITORY);
  }
  const result = spawnSync('gh', args, { stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error(`gh release download exited with code ${result.status}`);
  }

  const actual = await sha256File(outputPath);
  if (actual !== manifest.sha256) {
    throw new Error(
      `${outputPath} (downloaded from release ${manifest.releaseTag}, asset ${manifest.assetName}) has sha256 ${actual}, expected the pinned ${manifest.sha256} from ${MANIFEST_PATH}`,
    );
  }

  return { outputPath, sha256: actual, manifest };
}

function runAsCli() {
  const outputPath = process.argv[2];
  if (!outputPath) {
    console.error('Usage: fetch-real-base-ipa.mjs <output-ipa-path>');
    process.exit(1);
  }
  fetchAndVerifyRealBaseIpa(outputPath)
    .then(({ sha256, manifest }) => {
      console.log(`Downloaded and verified real base.ipa (release ${manifest.releaseTag}): sha256 ${sha256} matches pinned manifest.`);
      const githubEnvPath = process.env.GITHUB_ENV;
      if (githubEnvPath) {
        appendFileSync(githubEnvPath, `REPACKER_REAL_BASE_IPA_PATH=${outputPath}\n`);
        appendFileSync(githubEnvPath, `REPACKER_REAL_BASE_SHA256=${sha256}\n`);
      }
    })
    .catch((error) => {
      console.error(error.message);
      process.exit(1);
    });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runAsCli();
}
