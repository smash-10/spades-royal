import { useCallback, useEffect, useRef, useState } from 'react';

type FullscreenDoc = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type FullscreenEl = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

export function isFullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement as FullscreenEl;
  return Boolean(el.requestFullscreen || el.webkitRequestFullscreen);
}

export function isCurrentlyFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDoc;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export async function enterFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  if (isCurrentlyFullscreen()) return true;
  const el = document.documentElement as FullscreenEl;
  try {
    if (el.requestFullscreen) {
      await el.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
      return true;
    }
    if (el.webkitRequestFullscreen) {
      await el.webkitRequestFullscreen();
      return true;
    }
  } catch {
    // Expected if browser requires a direct tap gesture
  }
  return false;
}

export async function exitFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;
  if (!isCurrentlyFullscreen()) return;
  const doc = document as FullscreenDoc;
  try {
    if (doc.exitFullscreen) {
      await doc.exitFullscreen();
    } else if (doc.webkitExitFullscreen) {
      await doc.webkitExitFullscreen();
    }
  } catch {
    // ignore
  }
}

/**
 * Automatically enters true fullscreen when a phone rotates to landscape
 * (with a seamless first-tap fallback when the browser requires a user gesture),
 * and cleanly exits fullscreen when rotated back to portrait.
 */
export function useLandscapeFullscreen() {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => isCurrentlyFullscreen());
  const [isMobileLandscape, setIsMobileLandscape] = useState<boolean>(false);
  const userDismissedRef = useRef<boolean>(false);
  const supported = isFullscreenSupported();

  const toggleFullscreen = useCallback(async () => {
    if (isCurrentlyFullscreen()) {
      userDismissedRef.current = true;
      await exitFullscreen();
    } else {
      userDismissedRef.current = false;
      await enterFullscreen();
    }
  }, []);

  useEffect(() => {
    const syncFs = () => {
      setIsFullscreen(isCurrentlyFullscreen());
    };
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(orientation: landscape) and (max-height: 560px)');
    let gestureArmed = false;

    const onFirstLandscapeTap = () => {
      if (!gestureArmed || userDismissedRef.current) return;
      gestureArmed = false;
      window.removeEventListener('pointerdown', onFirstLandscapeTap, true);
      if (mq.matches && !isCurrentlyFullscreen()) {
        enterFullscreen();
      }
    };

    const handleOrientation = async (matches: boolean) => {
      setIsMobileLandscape(matches);

      if (matches) {
        // Help collapse mobile Safari/Chrome URL bar
        window.scrollTo(0, 1);

        if (!supported || userDismissedRef.current || isCurrentlyFullscreen()) return;

        // Attempt automatic fullscreen first; if blocked by gesture policy, arm first-tap trigger
        const entered = await enterFullscreen();
        if (!entered && !gestureArmed) {
          gestureArmed = true;
          window.addEventListener('pointerdown', onFirstLandscapeTap, { capture: true, once: true });
        }
      } else {
        // Reset dismissal and cleanly exit fullscreen when back in portrait
        userDismissedRef.current = false;
        if (gestureArmed) {
          gestureArmed = false;
          window.removeEventListener('pointerdown', onFirstLandscapeTap, true);
        }
        if (isCurrentlyFullscreen()) {
          exitFullscreen();
        }
      }
    };

    handleOrientation(mq.matches);

    const listener = (e: MediaQueryListEvent) => {
      handleOrientation(e.matches);
    };
    mq.addEventListener('change', listener);

    return () => {
      mq.removeEventListener('change', listener);
      if (gestureArmed) {
        window.removeEventListener('pointerdown', onFirstLandscapeTap, true);
      }
    };
  }, [supported]);

  return {
    isFullscreen,
    isMobileLandscape,
    fullscreenSupported: supported,
    toggleFullscreen,
  };
}
