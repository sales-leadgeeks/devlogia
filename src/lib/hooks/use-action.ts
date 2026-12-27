"use client";

import { useCallback, useState } from "react";

import { useTranslator } from "@/i18n/client";
import { DEFAULT_LOCALE } from "@/i18n/config";
import { ApiError } from "@/lib/client/fetch-json";

const issuesOf = (cause: unknown) => {
  const issues = cause instanceof ApiError ? (cause.body as { issues?: unknown } | null)?.issues : null;
  return Array.isArray(issues) ? (issues as ReadonlyArray<{ readonly path?: string }>) : [];
};

/** Runs one request at a time and keeps what a form shows about it: pending, or why it failed. */
export function useAction() {
  const t = useTranslator();
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isEmailWrong, setIsEmailWrong] = useState(false);

  const run = useCallback(async <T,>(work: () => Promise<T>): Promise<T | null> => {
    setIsPending(true);
    setError(null);
    setIsEmailWrong(false);
    try {
      return await work();
    } catch (cause) {
      const status = cause instanceof ApiError ? cause.status : null;
      if (issuesOf(cause).some(({ path }) => /^(?:author)?email$/i.test(path ?? ""))) {
        // Browsers accept addresses such as name@example, which the API refuses.
        setIsEmailWrong(true);
        setError(t("error.email"));
        return null;
      }
      // What the API says is in English. In other languages a general sentence is clearer.
      const general = t(status === 429 ? "error.tooMany" : status === 400 ? "error.invalid" : "error.generic");
      setError(t.locale === DEFAULT_LOCALE && cause instanceof Error ? cause.message : general);
      return null;
    } finally {
      setIsPending(false);
    }
  }, [t]);

  return { isPending, error, isEmailWrong, run, clearError: useCallback(() => setError(null), []) };
}
