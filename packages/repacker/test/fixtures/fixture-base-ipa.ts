import { chmodSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createZip } from '../../src/archive.js';
import { sha256File } from '../../src/checksum.js';
import { writeInfoPlist } from '../../src/info-plist.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** A genuinely valid, signable Mach-O executable — see minimal-macho-executable.README.md for what it is and how it was built/verified (real rcodesign sign+verify, "no problems detected!"). Not a 4-byte magic-number stub — that was tried first and real rcodesign rejected it outright ("Malformed entity: bytes size is smaller than a Mach-o header"). */
const MINIMAL_MACHO_EXECUTABLE_PATH = join(__dirname, 'minimal-macho-executable');

/**
 * Builds a synthetic, minimal "shell base" .ipa — a Payload/Base.app with just enough
 * real structure (Info.plist, a genuinely signable executable, mobilio/config.json +
 * splash.png) for every repack() step, including real signing, to run against for
 * real. Used by test/repack.spec.ts (sign/verify mocked there anyway),
 * test/repack.integration.spec.ts and bench/repack.bench.ts (sign/verify real, gated on
 * REPACKER_RCODESIGN_PATH/SHA256), and test/sign.integration.spec.ts's own fixture-app
 * block.
 */
export async function buildFixtureBaseIpa(root: string): Promise<{ baseIpaPath: string; baseSha256: string; sourceDir: string }> {
  const sourceDir = join(root, 'fixture-base-source');
  const appDir = join(sourceDir, 'Payload', 'Base.app');
  const mobilioDir = join(appDir, 'mobilio');
  mkdirSync(mobilioDir, { recursive: true });

  await writeInfoPlist(join(appDir, 'Info.plist'), {
    CFBundleExecutable: 'Base',
    CFBundleIdentifier: 'am.mobilio.shell.base',
    CFBundleDisplayName: 'Mobilio',
    CFBundleShortVersionString: '1.0.0',
    CFBundleVersion: '1',
  });
  const execPath = join(appDir, 'Base');
  copyFileSync(MINIMAL_MACHO_EXECUTABLE_PATH, execPath);
  // copyFileSync doesn't carry over the source's executable bit (and the committed
  // fixture file has none anyway — this repo's git checkout is on Windows, which has
  // no such concept) — set it explicitly so the resulting .app is a correctly-moded
  // bundle, matching what archive.ts's own permission-preserving zip creation expects.
  chmodSync(execPath, 0o755);
  writeFileSync(join(mobilioDir, 'config.json'), JSON.stringify({ demo: true }));
  writeFileSync(join(mobilioDir, 'splash.png'), 'fixture splash placeholder');

  const baseIpaPath = join(root, 'fixture-base.ipa');
  await createZip(sourceDir, baseIpaPath);
  const baseSha256 = await sha256File(baseIpaPath);
  return { baseIpaPath, baseSha256, sourceDir };
}
