"use client";

import { useTranslator } from "@/i18n/client";

import { useTheme } from "./theme-provider";

/** Takes the color of the text around it, so it works on light and on dark surfaces. */
export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const t = useTranslator();
  const isDark = theme === "dark";

  return (
    <button
      type="button"
      aria-pressed={isDark}
      onClick={toggleTheme}
      className="inline-flex h-8 w-fit shrink-0 items-center whitespace-nowrap gap-2 rounded-full border border-current/30 px-3 text-xs font-medium transition hover:border-current/70"
    >
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 fill-current">
        {isDark ? (
          <path d="M6.2 1.6a6.5 6.5 0 1 0 8.2 8.2A5.5 5.5 0 0 1 6.2 1.6z" />
        ) : (
          <path d="M8 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM7.4 0h1.2v2.6H7.4zm0 13.4h1.2V16H7.4zM0 7.4h2.6v1.2H0zm13.4 0H16v1.2h-2.6zM2 2.9l.9-.9 1.8 1.9-.8.8zm9.3 9.2.8-.8 1.9 1.8-.9.9zM13.1 2l.9.9-1.9 1.8-.8-.8zM3.9 11.3l.8.8L2.9 14l-.9-.9z" />
        )}
      </svg>
      {t(isDark ? "theme.dark" : "theme.light")}
    </button>
  );
}
