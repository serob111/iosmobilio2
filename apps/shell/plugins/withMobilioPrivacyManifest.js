// Plain CommonJS — see withMobilioBundleResources.js's own top comment for why.
const fs = require('node:fs');
const path = require('node:path');
const { withDangerousMod, withXcodeProject } = require('@expo/config-plugins');

const PRIVACY_MANIFEST_FILENAME = 'PrivacyInfo.xcprivacy';

/**
 * Every "Required Reason API" category this base's own dependencies actually call,
 * each with the one Apple-approved reason code that matches why they're called —
 * verified against Apple's published approved-reasons table (developer.apple.com's
 * "Describing use of required reason API"), not guessed:
 *
 * - NSPrivacyAccessedAPICategoryUserDefaults / CA92.1 ("read/write info only
 *   accessible to this app") — @react-native-async-storage/async-storage.
 * - NSPrivacyAccessedAPICategoryFileTimestamp / C617.1 ("file timestamps inside the
 *   app container") — expo-file-system (apps/shell/src/config/loadConfig.ts's own
 *   `File`/`Paths` usage).
 * - NSPrivacyAccessedAPICategoryDiskSpace / E174.1 ("check available space before
 *   writing, or whether space is low") — expo-file-system.
 * - NSPrivacyAccessedAPICategorySystemBootTime / 35F9.1 ("measure elapsed time
 *   between in-app events") — React Native/Hermes's own internal timing.
 *
 * This is the base's declaration — every dependency currently in package.json,
 * covering every client's repack regardless of which features.* a given project
 * enables (native code is identical across every repack; only JS-level config
 * toggles behavior — see [[2026-12-05-min-ios-version-https-callback-gate]]'s
 * neighboring stage-4 decisions for the same "base has everything, config toggles
 * it" principle applied to permissions). Revisit once Фаза 2/3's actual native
 * feature code (Face ID, scanner, social sign-in) lands — a new dependency can mean
 * a new required-reason category, and Фаза 5's real `expo prebuild`/archive is the
 * authoritative check (a linked library whose own bundled PrivacyInfo.xcprivacy
 * declares something this file doesn't produces a real Xcode warning/App Store
 * Connect rejection, not a silent gap).
 *
 * NSPrivacyCollectedDataTypes is deliberately empty — nothing in the *compiled*
 * base, as of this phase, actually collects/transmits user data yet (analytics,
 * Фаза 3, is what will first need an entry here — likely
 * NSPrivacyCollectedDataTypeDeviceID for the anonymous install id and
 * NSPrivacyCollectedDataTypeProductInteraction for page_view events, both
 * NSPrivacyCollectedDataTypeLinked=false/NSPrivacyCollectedDataTypeTracking=false —
 * but declaring that now, before the code that actually does it exists, would be
 * guessing, not describing reality). NSPrivacyTracking is false and
 * NSPrivacyTrackingDomains is empty throughout — no IDFA, no cross-app/cross-site
 * tracking, by design (see Фаза 3's analytics item in docs/STATUS.md).
 *
 * @type {ReadonlyArray<{ category: string; reasons: readonly string[] }>}
 */
const REQUIRED_REASON_API_TYPES = [
  { category: 'NSPrivacyAccessedAPICategoryUserDefaults', reasons: ['CA92.1'] },
  { category: 'NSPrivacyAccessedAPICategoryFileTimestamp', reasons: ['C617.1'] },
  { category: 'NSPrivacyAccessedAPICategoryDiskSpace', reasons: ['E174.1'] },
  { category: 'NSPrivacyAccessedAPICategorySystemBootTime', reasons: ['35F9.1'] },
];

/**
 * Pure, snapshot-testable: the exact PrivacyInfo.xcprivacy XML content, with no
 * filesystem/Xcode-project I/O — mirrors withMobilioIcons.js's own split between a
 * pure content-building function and the dangerous-mod/Xcode-project glue below.
 *
 * @returns {string}
 */
function buildPrivacyManifestPlist() {
  const accessedApiTypesXml = REQUIRED_REASON_API_TYPES.map(
    ({ category, reasons }) => `\t\t<dict>
\t\t\t<key>NSPrivacyAccessedAPIType</key>
\t\t\t<string>${category}</string>
\t\t\t<key>NSPrivacyAccessedAPITypeReasons</key>
\t\t\t<array>
${reasons.map((reason) => `\t\t\t\t<string>${reason}</string>`).join('\n')}
\t\t\t</array>
\t\t</dict>`,
  ).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>NSPrivacyTracking</key>
\t<false/>
\t<key>NSPrivacyTrackingDomains</key>
\t<array/>
\t<key>NSPrivacyCollectedDataTypes</key>
\t<array/>
\t<key>NSPrivacyAccessedAPITypes</key>
\t<array>
${accessedApiTypesXml}
\t</array>
</dict>
</plist>
`;
}

/**
 * Writes PrivacyInfo.xcprivacy into the app target's own source folder (same nesting
 * reasoning as withMobilioBundleResources.js's mobilioBundleDir — platformProjectRoot
 * is `ios/`, a sibling of `ios/<projectName>/`, not the folder itself) and registers
 * it as a regular (non-folder) resource file so Xcode copies it to the top level of
 * the built .app, where Apple's tooling expects to find it.
 *
 * @type {import('@expo/config-plugins').ConfigPlugin}
 */
const withMobilioPrivacyManifest = (config) => {
  config = withDangerousMod(config, [
    'ios',
    (cfg) => {
      const filePath = path.join(cfg.modRequest.platformProjectRoot, cfg.modRequest.projectName, PRIVACY_MANIFEST_FILENAME);
      fs.writeFileSync(filePath, buildPrivacyManifestPlist());
      return cfg;
    },
  ]);

  return withXcodeProject(config, (cfg) => {
    const project = cfg.modResults;
    const target = project.getFirstTarget().uuid;
    project.addResourceFile(`${cfg.modRequest.projectName}/${PRIVACY_MANIFEST_FILENAME}`, {
      target,
      lastKnownFileType: 'text.plist.xml',
    });
    return cfg;
  });
};

module.exports = {
  withMobilioPrivacyManifest,
  buildPrivacyManifestPlist,
  REQUIRED_REASON_API_TYPES,
  PRIVACY_MANIFEST_FILENAME,
};
