import { describe, expect, it } from 'vitest';
import { DEFAULT_FEATURES, type ProjectConfig } from '@mobilio/config';
import { resolveScannedCode } from '../../src/scanner/resolveScannedCode';

function configWith(overrides: Partial<ProjectConfig['features']['scanner']> = {}, allowedDomains = ['client.test']): ProjectConfig {
  return {
    id: 'p1',
    name: 'Test',
    slug: 'test',
    bundleId: 'am.mobilio.test',
    source: { type: 'url', url: 'https://client.test' },
    theme: { primary: '#2563EB', background: '#FFFFFF', statusBar: 'dark' },
    tabs: [{ title: 'Home', icon: 'home', path: '/' }],
    features: { ...DEFAULT_FEATURES, scanner: { ...DEFAULT_FEATURES.scanner, ...overrides } },
    allowedDomains,
    trial: true,
  };
}

describe('resolveScannedCode', () => {
  it('opens a scanned URL on an allowed domain in-app', () => {
    expect(resolveScannedCode('https://client.test/product/42', configWith())).toEqual({
      type: 'in-app',
      url: 'https://client.test/product/42',
    });
  });

  it('accepts a subdomain of an allowed domain', () => {
    expect(resolveScannedCode('https://shop.client.test/x', configWith())).toEqual({
      type: 'in-app',
      url: 'https://shop.client.test/x',
    });
  });

  it('opens a scanned URL on an unrelated domain in Safari', () => {
    expect(resolveScannedCode('https://evil.test/x', configWith())).toEqual({
      type: 'safari',
      url: 'https://evil.test/x',
    });
  });

  it('ignores a non-URL code with no codeUrlTemplate configured', () => {
    expect(resolveScannedCode('SKU-12345', configWith())).toEqual({ type: 'ignored' });
  });

  it('builds an in-app URL from codeUrlTemplate for a non-URL code', () => {
    const config = configWith({ codeUrlTemplate: '/search?q={code}' });
    expect(resolveScannedCode('SKU-12345', config)).toEqual({
      type: 'in-app',
      url: 'https://client.test/search?q=SKU-12345',
    });
  });

  it('URL-encodes the code when substituting into codeUrlTemplate', () => {
    const config = configWith({ codeUrlTemplate: '/search?q={code}' });
    expect(resolveScannedCode('a b&c', config)).toEqual({
      type: 'in-app',
      url: 'https://client.test/search?q=a%20b%26c',
    });
  });

  it('ignores an html-source config even with a codeUrlTemplate set', () => {
    const config = configWith({ codeUrlTemplate: '/search?q={code}' });
    config.source = { type: 'html', entry: 'index.html' };
    expect(resolveScannedCode('SKU-12345', config)).toEqual({ type: 'ignored' });
  });
});
