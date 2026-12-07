'use client';

import { useEffect, useRef, useState } from 'react';

type Options = {
  /** How often to refresh while the tab is visible. */
  intervalMs?: number;
  /** Skip polling entirely (e.g. while an admin action is in flight). */
  paused?: boolean;
};

/**
 * Live updates without a socket server.
 *
 * Polls `fn` on an interval but only while the tab is visible and the browser
 * reports a connection, so a backgrounded dashboard costs nothing. Returns the
 * time of the last successful refresh so screens can show "Updated just now"
 * and users can tell a stale view from a live one.
 *
 * Callers must pass a referentially stable `fn` (useCallback) — it is stored in
 * a ref, so changing identity does not restart the timer.
 */
export function useLiveRefresh(fn: () => Promise<unknown>, options: Options = {}) {
  const { intervalMs = 20_000, paused = false } = options;
  const fnRef = useRef(fn);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  fnRef.current = fn;

  useEffect(() => {
    if (paused) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      if (cancelled) return;
      const visible = typeof document === 'undefined' || document.visibilityState === 'visible';
      const online = typeof navigator === 'undefined' || navigator.onLine;

      if (visible && online) {
        try {
          setIsRefreshing(true);
          await fnRef.current();
          if (!cancelled) setLastUpdated(new Date());
        } catch {
          // Failures are surfaced by the caller's own error state.
        } finally {
          if (!cancelled) setIsRefreshing(false);
        }
      }
      if (!cancelled) timer = setTimeout(tick, intervalMs);
    };

    timer = setTimeout(tick, intervalMs);

    // Refresh immediately when the user comes back to the tab.
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        if (timer) clearTimeout(timer);
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [intervalMs, paused]);

  return { lastUpdated, isRefreshing };
}
