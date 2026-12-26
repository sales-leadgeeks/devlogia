"use client";

import { useSyncExternalStore } from "react";

const STORAGE_KEY = "devlogia-statistics";

/** `blocked`: the browser asks every site not to track, so there is nothing to ask. */
export type StatisticsConsent = "granted" | "denied" | "unset" | "blocked";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function read(): StatisticsConsent {
  const { doNotTrack, globalPrivacyControl } = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (doNotTrack === "1" || globalPrivacyControl) {
    return "blocked";
  }
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === "granted" || stored === "denied" ? stored : "unset";
  } catch {
    // Without storage the answer could not be kept, so nobody is asked on every page.
    return "denied";
  }
}

function decide(next: "granted" | "denied") {
  const isWithdrawn = next === "denied" && read() === "granted";
  localStorage.setItem(STORAGE_KEY, next);
  if (isWithdrawn) {
    // A script that runs already can only be stopped by loading the page again without it.
    window.location.reload();
    return;
  }
  listeners.forEach((listener) => listener());
}

/** The answer of this visitor, or null while the page is being prepared. */
export function useStatisticsConsent() {
  return { consent: useSyncExternalStore(subscribe, read, () => null), decide };
}
