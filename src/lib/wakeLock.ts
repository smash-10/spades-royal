import { useEffect } from 'react';

/**
 * Keeps the phone screen comfortably awake while seated at an active live table,
 * and re-acquires the wake lock automatically if the player switches apps or unlocks.
 */
export function useScreenWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;

    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;

    const acquire = async () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      try {
        if (sentinel && !sentinel.released) return;
        sentinel = await navigator.wakeLock.request('screen');
      } catch {
        // Ignore if battery saver or OS denies wake lock
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        acquire();
      }
    };

    acquire();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', acquire);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', acquire);
      if (sentinel && !sentinel.released) {
        sentinel.release().catch(() => {});
      }
    };
  }, [active]);
}
