import { chmodSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBinary, type PlistValue } from 'plist';
import { createZip, sha256File } from '@mobilio/repacker';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Same-shaped fixture as packages/repacker/test/fixtures/fixture-base-ipa.ts, but
 * self-contained within this package rather than imported across a package boundary —
 * TypeScript's own rootDir/project rules correctly refuse a source-level import of
 * another package's files (confirmed directly: importing that module here produced
 * TS6059 "File is not under 'rootDir'" across its whole transitive import chain).
 * Reuses its PUBLIC exports (createZip, sha256File — real @mobilio/repacker package
 * imports, not a path into its src/) plus the exact same committed real Mach-O
 * executable via a plain runtime file read (not a TS import, so rootDir doesn't apply)
 * — one real binary, read from its one source location, not a second copy to keep in
 * sync. See that file's own fixtures/minimal-macho-executable.README.md for what it is
 * and how it was verified (real rcodesign sign+verify, "no problems detected!").
 */
const SHARED_MACHO_EXECUTABLE_PATH = join(__dirname, '../../../../packages/repacker/test/fixtures/minimal-macho-executable');

export async function buildFixtureBaseIpa(root: string): Promise<{ baseIpaPath: string; baseSha256: string; sourceDir: string }> {
  const sourceDir = join(root, 'fixture-base-source');
  const appDir = join(sourceDir, 'Payload', 'Base.app');
  const mobilioDir = join(appDir, 'mobilio');
  mkdirSync(mobilioDir, { recursive: true });

  const infoPlist = {
    CFBundleExecutable: 'Base',
    CFBundleIdentifier: 'am.mobilio.shell.base',
    CFBundleDisplayName: 'Mobilio',
    CFBundleShortVersionString: '1.0.0',
    CFBundleVersion: '1',
  };
  writeFileSync(join(appDir, 'Info.plist'), buildBinary(infoPlist as PlistValue));

  const execPath = join(appDir, 'Base');
  copyFileSync(SHARED_MACHO_EXECUTABLE_PATH, execPath);
  chmodSync(execPath, 0o755);
  writeFileSync(join(mobilioDir, 'config.json'), JSON.stringify({ demo: true }));
  writeFileSync(join(mobilioDir, 'splash.png'), 'fixture splash placeholder');

  const baseIpaPath = join(root, 'fixture-base.ipa');
  await createZip(sourceDir, baseIpaPath);
  const baseSha256 = await sha256File(baseIpaPath);
  return { baseIpaPath, baseSha256, sourceDir };
}
