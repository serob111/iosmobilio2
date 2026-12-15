import { describe, expect, it } from 'vitest';
import { DEFAULT_FEATURES, DEFAULT_SOCIAL_SIGN_IN_CALLBACK_PATHS, parseProjectConfig, type ProjectConfigInput } from '../src';

const BASE_CONFIG: ProjectConfigInput = {
  id: 'p_abc123',
  name: 'My Shop',
  slug: 'my-shop',
  bundleId: 'am.mobilio.trial.myshop',
  source: { type: 'url', url: 'https://example.com' },
  theme: { primary: '#2563EB', background: '#FFFFFF', statusBar: 'dark' },
  tabs: [{ title: 'Home', icon: 'home', path: '/' }],
  trial: true,
};

describe('SocialSignInFeatureSchema defaults', () => {
  it('defaults callbackPaths to the popular-providers list', () => {
    expect(DEFAULT_FEATURES.socialSignIn.callbackPaths).toEqual([...DEFAULT_SOCIAL_SIGN_IN_CALLBACK_PATHS]);
  });

  it('defaults preferEphemeralSession to true', () => {
    expect(DEFAULT_FEATURES.socialSignIn.preferEphemeralSession).toBe(true);
  });
});

describe('SocialSignInFeatureSchema validation', () => {
  it('accepts a custom, non-empty callbackPaths list', () => {
    const result = parseProjectConfig({
      ...BASE_CONFIG,
      features: { socialSignIn: { enabled: true, providers: ['google'], callbackPaths: ['/sso/return'] } },
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.features.socialSignIn.callbackPaths).toEqual(['/sso/return']);
  });

  it('rejects a callback path that does not start with /', () => {
    const result = parseProjectConfig({
      ...BASE_CONFIG,
      features: { socialSignIn: { enabled: true, providers: ['google'], callbackPaths: ['oauth/callback'] } },
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.errors.some((e) => e.includes('callbackPaths'))).toBe(true);
  });

  it('rejects an empty callbackPaths array', () => {
    const result = parseProjectConfig({
      ...BASE_CONFIG,
      features: { socialSignIn: { enabled: true, providers: ['google'], callbackPaths: [] } },
    });
    expect(result.success).toBe(false);
  });

  it('accepts an explicit preferEphemeralSession: false', () => {
    const result = parseProjectConfig({
      ...BASE_CONFIG,
      features: { socialSignIn: { enabled: true, providers: ['google'], preferEphemeralSession: false } },
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.features.socialSignIn.preferEphemeralSession).toBe(false);
  });
});
