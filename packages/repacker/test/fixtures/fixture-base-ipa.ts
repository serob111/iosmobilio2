import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createZip } from '../../src/archive.js';
import { sha256File } from '../../src/checksum.js';
import { writeInfoPlist } from '../../src/info-plist.js';

/**
 * Builds a synthetic, minimal "shell base" .ipa — a Payload/Base.app with just enough
 * real structure (Info.plist, an executable, mobilio/config.json + splash.png) for
 * repack()'s own non-signing steps (extract, identity, icons, config, entitlements,
 * provisioningProfile, archive) to run against for real. Used by test/repack.spec.ts
 * (sign/verify mocked there), test/repack.integration.spec.ts and bench/repack.bench.ts
 * (sign/verify real, gated on REPACKER_RCODESIGN_PATH/SHA256), and
 * test/sign.integration.spec.ts's own fixture-app block.
 *
 * The executable is only a 4-byte Mach-O magic-number stub, not a real linked binary —
 * sufficient for every pipeline step except actually producing a *valid* signature
 * rcodesign's own verify step would accept against a real device. Neither this
 * sandbox nor CI currently has rcodesign installed to confirm one way or the other
 * (see packages/repacker/README.md's Limitations section) — treat a real sign+verify
 * success against this fixture as unverified, not guaranteed, until that's run for
 * real somewhere that has the binary.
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
  // Mach-O 64-bit magic (0xfeedfacf, little-endian) — enough for every repack() step
  // that only cares the file exists, not enough to be a genuinely signable binary; see
  // this module's own doc comment above.
  writeFileSync(join(appDir, 'Base'), Buffer.from([0xcf, 0xfa, 0xed, 0xfe]));
  writeFileSync(join(mobilioDir, 'config.json'), JSON.stringify({ demo: true }));
  writeFileSync(join(mobilioDir, 'splash.png'), 'fixture splash placeholder');

  const baseIpaPath = join(root, 'fixture-base.ipa');
  await createZip(sourceDir, baseIpaPath);
  const baseSha256 = await sha256File(baseIpaPath);
  return { baseIpaPath, baseSha256, sourceDir };
}
