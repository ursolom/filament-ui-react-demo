/**
 * Simulated data latency for the Demo (user request, Phase 7).
 *
 * The Demo is frontend-only with a synchronous LocalStorage store,
 * so reads normally resolve instantly and loading states never
 * show. To simulate a real backend response (~100 ms), demo data
 * reads go through this module: pages/dashboards/tables show their
 * loading states (table skeleton, widget placeholders) briefly,
 * then the data "arrives".
 *
 * Single central config — change the delay in one place:
 * - `SIMULATED_LATENCY_MS` below (default 100), or
 * - `VITE_SIMULATED_LATENCY_MS` env var at build time, or
 * - `setSimulatedLatencyMs(0)` at runtime (tests use this).
 *
 * Mutations are NOT delayed: create/edit/delete keep working and
 * persisting immediately. Gallery component demos are unaffected.
 */

import { useEffect, useState } from 'react';

const envValue =
  typeof import.meta !== 'undefined'
    ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env
        ?.VITE_SIMULATED_LATENCY_MS
    : undefined;

const parsedEnv = envValue === undefined ? NaN : Number(envValue);

/** Central simulated-latency config (milliseconds). Default 100. */
export let SIMULATED_LATENCY_MS = Number.isFinite(parsedEnv)
  ? Math.max(0, parsedEnv)
  : 100;

/** Runtime override (tests set 0 to avoid flakes). */
export function setSimulatedLatencyMs(ms: number): void {
  SIMULATED_LATENCY_MS = Math.max(0, ms);
}

export function getSimulatedLatencyMs(): number {
  return SIMULATED_LATENCY_MS;
}

/**
 * Async fetch wrapper around a synchronous store read: resolves
 * with the read result after the simulated latency.
 */
export function fetchSimulated<T>(read: () => T): Promise<T> {
  const ms = SIMULATED_LATENCY_MS;
  if (ms <= 0) return Promise.resolve(read());
  return new Promise<T>((resolve) => {
    setTimeout(() => resolve(read()), ms);
  });
}

/**
 * Loading flag for a simulated fetch keyed by `key` (route /
 * collection / tab). True synchronously on the very first render
 * (mount or key change) so the skeleton is what paints first — never
 * a flash of real content followed by a skeleton — and stays true
 * for at least the full simulated latency measured from that first
 * render, so the skeleton is actually visible for >= the configured
 * ms (default 100) on load. Store mutations do not retrigger it, so
 * CRUD feedback stays instant.
 */
export function useSimulatedLoading(key: string): boolean {
  const [doneKey, setDoneKey] = useState<string | null>(null);

  useEffect(() => {
    const ms = SIMULATED_LATENCY_MS;
    if (ms <= 0) {
      setDoneKey(key);
      return;
    }
    // Timer starts in the effect, i.e. after the skeleton's first
    // paint, and never runs shorter than 100ms, so the skeleton bars
    // are actually observable on route/data navigation.
    const timer = setTimeout(() => setDoneKey(key), Math.max(100, ms));
    return () => clearTimeout(timer);
  }, [key]);

  return SIMULATED_LATENCY_MS > 0 && doneKey !== key;
}
