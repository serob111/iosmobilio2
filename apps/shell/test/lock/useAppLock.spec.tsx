import React from 'react';
import { act, create } from 'react-test-renderer';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { DEFAULT_FEATURES, type ProjectConfig } from '@mobilio/config';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// react-native itself can't be imported under vitest (Flow syntax) — see faceIdLock's
// sibling note; only AppState's shape this hook actually uses is faked here.
let appStateListener: ((state: string) => void) | null = null;
const mockAddEventListener = vi.hoisted(() => vi.fn());
const mockRemove = vi.hoisted(() => vi.fn());
vi.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: mockAddEventListener,
  },
}));

// Mocking the native module (not faceIdLock.ts itself, which stays real) — importing
// the real expo-local-authentication under vitest fails outside a real RN/Expo runtime
// (expo-modules-core needs __DEV__ and friends, which only exist there), same reasoning
// as faceIdLock.spec.ts's own mock.
const mockAuthenticateAsync = vi.hoisted(() => vi.fn());
vi.mock('expo-local-authentication', () => ({ authenticateAsync: mockAuthenticateAsync }));

vi.mock('../../src/i18n', () => ({ resolveLocale: () => 'en' }));
vi.mock('../../src/lib/debugLog', () => ({ pushLog: vi.fn() }));

const { useAppLock } = await import('../../src/lock/useAppLock');

function makeConfig(overrides: Partial<ProjectConfig['features']['faceIdLock']> = {}): ProjectConfig {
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
      faceIdLock: {
        enabled: true,
        onLaunch: true,
        afterBackgroundMinutes: null,
        usageText: { en: 'Unlock', ru: 'Разблокируйте' },
        ...overrides,
      },
    },
    allowedDomains: [],
    trial: true,
  };
}

let latest: ReturnType<typeof useAppLock> | null = null;
function Host({ config }: { config: ProjectConfig | null }) {
  latest = useAppLock(config);
  return null;
}

describe('useAppLock', () => {
  beforeEach(() => {
    mockAddEventListener.mockReset();
    mockAddEventListener.mockImplementation((_event: string, listener: (state: string) => void) => {
      appStateListener = listener;
      return { remove: mockRemove };
    });
    mockRemove.mockReset();
    mockAuthenticateAsync.mockReset();
    appStateListener = null;
    latest = null;
  });

  it('locks immediately when faceIdLock.onLaunch is enabled', async () => {
    await act(async () => {
      create(<Host config={makeConfig({ onLaunch: true })} />);
    });
    expect(latest!.locked).toBe(true);
  });

  it('does not lock on launch when onLaunch is off and there is no background threshold', async () => {
    await act(async () => {
      create(<Host config={makeConfig({ onLaunch: false })} />);
    });
    expect(latest!.locked).toBe(false);
  });

  it('never locks when the feature itself is disabled', async () => {
    await act(async () => {
      create(<Host config={{ ...makeConfig({ onLaunch: true }), features: { ...makeConfig().features, faceIdLock: { enabled: false, onLaunch: true, afterBackgroundMinutes: null, usageText: { en: 'Unlock', ru: 'Разблокируйте' } } } }} />);
    });
    expect(latest!.locked).toBe(false);
  });

  it('re-locks after returning from background past the configured threshold', async () => {
    const config = makeConfig({ onLaunch: false, afterBackgroundMinutes: 1 });
    await act(async () => {
      create(<Host config={config} />);
    });
    expect(latest!.locked).toBe(false);

    await act(async () => {
      appStateListener!('background');
    });
    // Simulate 2 minutes having passed in the background.
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 2 * 60_000);
    await act(async () => {
      appStateListener!('active');
    });
    vi.useRealTimers();

    expect(latest!.locked).toBe(true);
  });

  it('unlock() clears the lock on a successful authentication', async () => {
    mockAuthenticateAsync.mockResolvedValue({ success: true });
    await act(async () => {
      create(<Host config={makeConfig({ onLaunch: true })} />);
    });
    expect(latest!.locked).toBe(true);

    await act(async () => {
      await latest!.unlock();
    });
    expect(latest!.locked).toBe(false);
  });

  it('unlock() leaves the app locked on a failed authentication', async () => {
    mockAuthenticateAsync.mockResolvedValue({ success: false, error: 'lockout' });
    await act(async () => {
      create(<Host config={makeConfig({ onLaunch: true })} />);
    });

    await act(async () => {
      await latest!.unlock();
    });
    expect(latest!.locked).toBe(true);
  });
});
