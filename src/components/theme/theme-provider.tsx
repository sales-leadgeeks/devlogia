"use client";

import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

const STORAGE_KEY = "devlogia-theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";

export type Theme = "light" | "dark";

type ThemeContextValue = {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
};

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

const listeners = new Set<() => void>();

function readTheme(): Theme {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark") {
      return stored;
    }
  } catch {
    // Storage can be blocked; fall through to the system preference.
  }

  return window.matchMedia?.(DARK_QUERY).matches ? "dark" : "light";
}

function subscribe(listener: () => void) {
  const media = window.matchMedia?.(DARK_QUERY);
  listeners.add(listener);
  window.addEventListener("storage", listener);
  media?.addEventListener("change", listener);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
    media?.removeEventListener("change", listener);
  };
}

function writeTheme(next: Theme) {
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Without storage the choice lasts until the next navigation.
  }
  document.documentElement.dataset.theme = next;
  listeners.forEach((listener) => listener());
}

// The server cannot know the preference. It renders "light", the hydration pass repeats that, and
// React then re-renders with the real theme. `ThemeScript` has already set the colors by then.
const getServerTheme = (): Theme => "light";

export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = useSyncExternalStore(subscribe, readTheme, getServerTheme);

  // Before the first paint. Next.js builds "not found" pages in the browser, where `ThemeScript` does
  // not run, and a normal effect would let the light theme flash.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = readTheme();
  }, [theme]);

  const toggleTheme = useCallback(() => {
    writeTheme(readTheme() === "dark" ? "light" : "dark");
  }, []);

  const contextValue = useMemo<ThemeContextValue>(
    () => ({ theme, toggleTheme, setTheme: writeTheme }),
    [theme, toggleTheme],
  );

  return <ThemeContext.Provider value={contextValue}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}
