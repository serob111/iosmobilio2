import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import type { ProjectConfig } from '@mobilio/config';
import { authenticate, shouldLockAfterBackground, shouldLockOnLaunch } from './faceIdLock';
import { resolveLocale } from '../i18n';
import { pushLog } from '../lib/debugLog';

export type AppLockState = {
  locked: boolean;
  unlock: () => Promise<void>;
};

/**
 * Only 'background' → 'active' transitions re-lock, not 'inactive' — iOS also reports
 * 'inactive' for transient interruptions (an incoming call, the Face ID prompt itself,
 * Control Center) that aren't really "the app left and came back", and locking on those
 * would re-trigger the Face ID prompt while it's already showing.
 */
export function useAppLock(config: ProjectConfig | null): AppLockState {
  const enabled = Boolean(config?.features.faceIdLock.enabled);
  const [locked, setLocked] = useState(false);
  const [initializedForId, setInitializedForId] = useState<string | null>(null);
  const backgroundedAt = useRef<number | null>(null);
  const appState = useRef<AppStateStatus>(AppState.currentState);

  // "Adjusting state when a prop changes" (React's own pattern for this, not an effect)
  // — config starts null and flips to the real value once ConfigContext resolves, which
  // is exactly the one moment onLaunch's lock decision should be made.
  if (config && initializedForId !== config.id) {
    setInitializedForId(config.id);
    if (shouldLockOnLaunch(config)) setLocked(true);
  }

  useEffect(() => {
    if (!config || !enabled) return undefined;
    const subscription = AppState.addEventListener('change', (next) => {
      const previous = appState.current;
      appState.current = next;
      if (next === 'background') {
        backgroundedAt.current = Date.now();
        return;
      }
      if (next === 'active' && previous === 'background') {
        if (shouldLockAfterBackground(config, backgroundedAt.current, Date.now())) {
          setLocked(true);
        }
        backgroundedAt.current = null;
      }
    });
    return () => subscription.remove();
  }, [config, enabled]);

  const unlock = useCallback(async () => {
    if (!config) return;
    const usageText = config.features.faceIdLock.usageText[resolveLocale()];
    const result = await authenticate(usageText);
    if (result.success) {
      setLocked(false);
    } else {
      pushLog('warn', 'faceIdLock', `Unlock not completed: ${result.reason}`);
    }
  }, [config]);

  return { locked: enabled && locked, unlock };
}
