import * as LocalAuthentication from 'expo-local-authentication';
import type { ProjectConfig } from '@mobilio/config';
import { pushLog } from '../lib/debugLog';

/** True the moment config is ready — faceIdLock.onLaunch means "every cold start", including first run. */
export function shouldLockOnLaunch(config: ProjectConfig): boolean {
  return config.features.faceIdLock.enabled && config.features.faceIdLock.onLaunch;
}

/**
 * `backgroundedAt` is the timestamp the app last left 'active' for 'background' (null if
 * it never has, e.g. nothing to re-lock from yet). `afterBackgroundMinutes: null` means
 * "only on launch, never from backgrounding" — see features.ts's own doc comment.
 */
export function shouldLockAfterBackground(
  config: ProjectConfig,
  backgroundedAt: number | null,
  now: number,
): boolean {
  const feature = config.features.faceIdLock;
  if (!feature.enabled || feature.afterBackgroundMinutes === null || backgroundedAt === null) {
    return false;
  }
  const elapsedMinutes = (now - backgroundedAt) / 60_000;
  return elapsedMinutes >= feature.afterBackgroundMinutes;
}

export type AuthenticateResult =
  | { success: true }
  | { success: false; reason: 'cancelled' | 'failed' };

/**
 * `disableDeviceFallback: false` (the default, set explicitly so it can't silently
 * change) is what gives the "запасной вариант — код-пароль устройства" from the spec —
 * iOS itself offers device-passcode entry when Face ID fails, isn't enrolled, or the
 * device has no biometric sensor at all, with no extra branching needed here.
 */
export async function authenticate(promptMessage: string): Promise<AuthenticateResult> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      disableDeviceFallback: false,
    });
    if (result.success) return { success: true };
    const cancelled = result.error === 'user_cancel' || result.error === 'app_cancel' || result.error === 'system_cancel';
    return { success: false, reason: cancelled ? 'cancelled' : 'failed' };
  } catch (error) {
    pushLog('error', 'faceIdLock', 'authenticateAsync threw', String(error));
    return { success: false, reason: 'failed' };
  }
}
