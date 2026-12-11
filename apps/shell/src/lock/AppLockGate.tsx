import React from 'react';
import { useConfigState } from '../config/ConfigContext';
import { useAppLock } from './useAppLock';
import { LockScreen } from './LockScreen';

/**
 * Sits inside ConfigProvider, wrapping the app's own <Stack> — renders LockScreen
 * instead of `children` whenever faceIdLock is active and currently locked. Nothing to
 * gate before config is ready (ConfigContext's own loading/error states already render
 * BrandSplash/ErrorScreen ahead of this, see app/index.tsx), so this only ever has an
 * opinion once state.status === 'ready'.
 */
export function AppLockGate({ children }: { children: React.ReactNode }) {
  const state = useConfigState();
  const config = state.status === 'ready' ? state.config : null;
  const { locked, unlock } = useAppLock(config);

  if (locked && config) {
    return <LockScreen config={config} onUnlock={unlock} />;
  }
  return <>{children}</>;
}
