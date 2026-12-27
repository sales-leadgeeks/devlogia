"use client";

import { useCallback, useEffect, useState } from "react";

type Loader<T> = (signal: AbortSignal) => Promise<T>;

type Settled<T> = {
  readonly load: Loader<T>;
  readonly version: number;
  readonly data: T | null;
  readonly error: string | null;
};

/**
 * Runs `load` on mount, whenever its identity changes, and on `reload()`. Superseded and unmounted
 * requests are aborted and ignored, so a slow response can never overwrite a newer one. After a
 * failure the previous data stays available next to the error. Pass `null` to load nothing.
 *
 * Wrap `load` in `useCallback` or `useMemo`: a new function every render would reload forever.
 */
export function useAsyncData<T>(load: Loader<T> | null) {
  const [version, setVersion] = useState(0);
  const [settled, setSettled] = useState<Settled<T> | null>(null);

  useEffect(() => {
    if (!load) {
      return;
    }

    const controller = new AbortController();
    load(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) {
          setSettled({ load, version, data, error: null });
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          const message = error instanceof Error ? error.message : "Something went wrong";
          setSettled((previous) => ({ load, version, data: previous?.data ?? null, error: message }));
        }
      },
    );

    return () => controller.abort();
  }, [load, version]);

  const reload = useCallback(() => setVersion((current) => current + 1), []);
  const isLoading = load !== null && (settled?.load !== load || settled.version !== version);

  return {
    data: load ? (settled?.data ?? null) : null,
    error: isLoading ? null : (settled?.error ?? null),
    isLoading,
    reload,
  };
}
