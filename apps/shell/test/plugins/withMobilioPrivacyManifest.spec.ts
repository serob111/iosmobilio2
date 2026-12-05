import { describe, expect, it } from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-var-requires -- plain-JS plugin, see withMobilioPrivacyManifest.js's own top comment for why
const { buildPrivacyManifestPlist, REQUIRED_REASON_API_TYPES, PRIVACY_MANIFEST_FILENAME } = require('../../plugins/withMobilioPrivacyManifest.js');

describe('buildPrivacyManifestPlist', () => {
  it('matches the expected PrivacyInfo.xcprivacy content — snapshot', () => {
    expect(buildPrivacyManifestPlist()).toMatchSnapshot();
  });

  it('declares NSPrivacyTracking false with no tracking domains', () => {
    const xml = buildPrivacyManifestPlist();
    expect(xml).toContain('<key>NSPrivacyTracking</key>\n\t<false/>');
    expect(xml).toContain('<key>NSPrivacyTrackingDomains</key>\n\t<array/>');
  });

  it('declares no collected data types yet (nothing in the compiled base collects data as of this phase)', () => {
    const xml = buildPrivacyManifestPlist();
    expect(xml).toContain('<key>NSPrivacyCollectedDataTypes</key>\n\t<array/>');
  });

  it('declares exactly one approved reason per required-reason API category, with no duplicate categories', () => {
    const categories = REQUIRED_REASON_API_TYPES.map((entry: { category: string }) => entry.category);
    expect(new Set(categories).size).toBe(categories.length);
    for (const entry of REQUIRED_REASON_API_TYPES) {
      expect(entry.reasons.length).toBeGreaterThan(0);
    }
  });

  it('every declared category/reason pair actually appears in the generated XML', () => {
    const xml = buildPrivacyManifestPlist();
    for (const { category, reasons } of REQUIRED_REASON_API_TYPES) {
      expect(xml).toContain(`<string>${category}</string>`);
      for (const reason of reasons) {
        expect(xml).toContain(`<string>${reason}</string>`);
      }
    }
  });

  it('is well-formed enough to be parsed as XML (balanced dict/array tags)', () => {
    const xml = buildPrivacyManifestPlist();
    const openDict = (xml.match(/<dict>/g) ?? []).length;
    const closeDict = (xml.match(/<\/dict>/g) ?? []).length;
    expect(openDict).toBe(closeDict);
    const openArray = (xml.match(/<array>/g) ?? []).length;
    const closeArray = (xml.match(/<\/array>/g) ?? []).length;
    expect(openArray).toBe(closeArray);
  });

  it('"PrivacyInfo.xcprivacy"', () => {
    expect(PRIVACY_MANIFEST_FILENAME).toBe('PrivacyInfo.xcprivacy');
  });
});
