export async function acquireWakeLock(): Promise<WakeLockSentinel | null> {
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
    return null;
  }
  try {
    return await navigator.wakeLock.request('screen');
  } catch {
    return null;
  }
}

export function useWakeLockEffect(active: boolean): () => void {
  let sentinel: WakeLockSentinel | null = null;
  let cancelled = false;

  const request = async () => {
    if (!active || cancelled) return;
    sentinel = await acquireWakeLock();
  };

  const onVisibility = () => {
    if (document.visibilityState === 'visible' && active && !cancelled) {
      request();
    }
  };

  if (active && typeof document !== 'undefined') {
    request();
    document.addEventListener('visibilitychange', onVisibility);
  }

  return () => {
    cancelled = true;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibility);
    }
    if (sentinel) {
      sentinel.release().catch(() => {});
      sentinel = null;
    }
  };
}
