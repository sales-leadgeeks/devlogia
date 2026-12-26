"use client";

import { useCallback, useState } from "react";

import { useTranslator } from "@/i18n/client";
import { DEFAULT_LOCALE } from "@/i18n/config";
import { ApiError } from "@/lib/client/fetch-json";

/** Runs one request at a time and keeps what a form shows about it: pending, or why it failed. */
export function useAction() {
  const t = useTranslator();
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async <T,>(work: () => Promise<T>): Promise<T | null> => {
    setIsPending(true);
    setError(null);
    try {
      return await work();
    } catch (cause) {
      // What the API says is in English. In other languages a general sentence is clearer.
      const isRateLimited = cause instanceof ApiError && cause.status === 429;
      const general = t(isRateLimited ? "error.tooMany" : "error.generic");
      setError(t.locale === DEFAULT_LOCALE && cause instanceof Error ? cause.message : general);
      return null;
    } finally {
      setIsPending(false);
    }
  }, [t]);

  return { isPending, error, run, clearError: useCallback(() => setError(null), []) };
}
