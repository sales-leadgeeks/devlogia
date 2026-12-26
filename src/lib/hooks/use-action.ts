"use client";

import { useCallback, useState } from "react";

/** Runs one request at a time and keeps what a form shows about it: pending, or why it failed. */
export function useAction() {
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async <T,>(work: () => Promise<T>): Promise<T | null> => {
    setIsPending(true);
    setError(null);
    try {
      return await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong");
      return null;
    } finally {
      setIsPending(false);
    }
  }, []);

  return { isPending, error, run, clearError: useCallback(() => setError(null), []) };
}
