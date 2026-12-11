import { describe, expect, it, vi, beforeEach } from 'vitest';
import { DEFAULT_FEATURES, type ProjectConfig } from '@mobilio/config';

const mockAuthenticateAsync = vi.hoisted(() => vi.fn());
vi.mock('expo-local-authentication', () => ({
  authenticateAsync: mockAuthenticateAsync,
}));

const mockPushLog = vi.hoisted(() => vi.fn());
vi.mock('../../src/lib/debugLog', () => ({ pushLog: mockPushLog }));

const { authenticate, shouldLockAfterBackground, shouldLockOnLaunch } = await import('../../src/lock/faceIdLock');

function configWith(faceIdLock: Partial<ProjectConfig['features']['faceIdLock']>): ProjectConfig {
  return {
    id: 'p1',
    name: 'Test',
    slug: 'test',
    bundleId: 'am.mobilio.t.p1',
    source: { type: 'url', url: 'https://example.com' },
    theme: { primary: '#2563EB', background: '#FFFFFF', statusBar: 'dark' },
    tabs: [{ title: 'Home', icon: 'home', path: '/' }],
    features: {
      ...DEFAULT_FEATURES,
      faceIdLock: { enabled: false, onLaunch: true, afterBackgroundMinutes: null, usageText: { en: 'Unlock', ru: 'Разблокируйте' }, ...faceIdLock },
    },
    allowedDomains: [],
    trial: true,
  };
}

describe('shouldLockOnLaunch', () => {
  it('is false when the feature is disabled', () => {
    expect(shouldLockOnLaunch(configWith({ enabled: false, onLaunch: true }))).toBe(false);
  });

  it('is false when enabled but onLaunch is off', () => {
    expect(shouldLockOnLaunch(configWith({ enabled: true, onLaunch: false }))).toBe(false);
  });

  it('is true when enabled and onLaunch is on', () => {
    expect(shouldLockOnLaunch(configWith({ enabled: true, onLaunch: true }))).toBe(true);
  });
});

describe('shouldLockAfterBackground', () => {
  const now = 1_700_000_000_000;

  it('is false when disabled', () => {
    const config = configWith({ enabled: false, afterBackgroundMinutes: 5 });
    expect(shouldLockAfterBackground(config, now - 10 * 60_000, now)).toBe(false);
  });

  it('is false when afterBackgroundMinutes is null (launch-only)', () => {
    const config = configWith({ enabled: true, afterBackgroundMinutes: null });
    expect(shouldLockAfterBackground(config, now - 10 * 60_000, now)).toBe(false);
  });

  it('is false when the app was never backgrounded', () => {
    const config = configWith({ enabled: true, afterBackgroundMinutes: 5 });
    expect(shouldLockAfterBackground(config, null, now)).toBe(false);
  });

  it('is false before the threshold elapses', () => {
    const config = configWith({ enabled: true, afterBackgroundMinutes: 5 });
    expect(shouldLockAfterBackground(config, now - 4 * 60_000, now)).toBe(false);
  });

  it('is true once the threshold has elapsed', () => {
    const config = configWith({ enabled: true, afterBackgroundMinutes: 5 });
    expect(shouldLockAfterBackground(config, now - 5 * 60_000, now)).toBe(true);
  });
});

describe('authenticate', () => {
  beforeEach(() => {
    mockAuthenticateAsync.mockReset();
    mockPushLog.mockClear();
  });

  it('allows the device passcode fallback (disableDeviceFallback: false)', async () => {
    mockAuthenticateAsync.mockResolvedValue({ success: true });
    await authenticate('Unlock');
    expect(mockAuthenticateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ disableDeviceFallback: false, promptMessage: 'Unlock' }),
    );
  });

  it('returns success on a successful authentication', async () => {
    mockAuthenticateAsync.mockResolvedValue({ success: true });
    await expect(authenticate('Unlock')).resolves.toEqual({ success: true });
  });

  it('reports user cancellation distinctly from a failed attempt', async () => {
    mockAuthenticateAsync.mockResolvedValue({ success: false, error: 'user_cancel' });
    await expect(authenticate('Unlock')).resolves.toEqual({ success: false, reason: 'cancelled' });
  });

  it('reports any other failure as "failed"', async () => {
    mockAuthenticateAsync.mockResolvedValue({ success: false, error: 'lockout' });
    await expect(authenticate('Unlock')).resolves.toEqual({ success: false, reason: 'failed' });
  });

  it('does not throw when the native module itself throws', async () => {
    mockAuthenticateAsync.mockRejectedValue(new Error('native module unavailable'));
    await expect(authenticate('Unlock')).resolves.toEqual({ success: false, reason: 'failed' });
  });
});
