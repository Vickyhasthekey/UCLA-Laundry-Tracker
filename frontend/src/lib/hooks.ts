import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getPrefs, subscribePrefs, type Prefs } from './device';

// After any write (report, rating, timer...), call invalidate() so every
// screen on show refetches. Small app, so one global version number is enough.
let version = 0;
const subs = new Set<() => void>();
export function invalidate() {
  version += 1;
  subs.forEach((s) => s());
}
const subscribeVersion = (cb: () => void) => {
  subs.add(cb);
  return () => subs.delete(cb);
};
export const useDataVersion = () => useSyncExternalStore(subscribeVersion, () => version);

export interface Async<T> {
  data?: T;
  error?: Error;
  loading: boolean;
  reload: () => void;
}

/** Fetch on mount, when deps change, after invalidate(), and every `pollMs`. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], pollMs?: number): Async<T> {
  const v = useDataVersion();
  const [state, setState] = useState<{ data?: T; error?: Error; loading: boolean }>({ loading: true });
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  useLayoutEffect(() => {
    fnRef.current = fn;
  });

  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    fnRef.current().then(
      (data) => alive && setState({ data, loading: false }),
      (error: Error) => alive && setState((s) => ({ data: s.data, error, loading: false })),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, v, tick]);

  useEffect(() => {
    if (!pollMs) return;
    const t = setInterval(() => setTick((x) => x + 1), pollMs);
    return () => clearInterval(t);
  }, [pollMs]);

  const reload = useCallback(() => setTick((x) => x + 1), []);
  return { ...state, reload };
}

/** Current time, updated every `ms`. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

let prefsCache = getPrefs();
subscribePrefs((p) => {
  prefsCache = p;
});
export const usePrefs = (): Prefs =>
  useSyncExternalStore(
    (cb) => subscribePrefs(() => cb()),
    () => prefsCache,
  );
