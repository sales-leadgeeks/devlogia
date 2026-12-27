"use client";

import { useEffect } from "react";

import type { ErrorPageProps } from "@/components/feedback/ErrorPage";
import { reportClientError } from "@/lib/client/report-error";

/**
 * Shown when the root layout itself fails. It replaces the whole document, so it depends on nothing:
 * no style sheet, no components, no theme.
 */
export default function GlobalError({ error, retry }: ErrorPageProps) {
  useEffect(() => {
    reportClientError(error);
  }, [error]);

  const action = { font: "inherit", padding: "0.6rem 1.2rem", borderRadius: "0.5rem", border: "1px solid", cursor: "pointer" } as const;
  return (
    <html lang="en" style={{ colorScheme: "light dark" }}>
      <body style={{ font: "16px/1.6 system-ui, sans-serif", margin: 0 }}>
        <title>This site did not load</title>
        <main style={{ maxWidth: "36rem", margin: "20vh auto", padding: "0 1.5rem" }}>
          <h1 style={{ fontSize: "2rem", lineHeight: 1.2 }}>This site did not load</h1>
          <p>Something went wrong on our side. Trying again often helps, because many problems last only a moment.</p>
          {error.digest ? (
            <p>
              If it keeps happening, tell us this code: <code>{error.digest}</code>
            </p>
          ) : null}
          <div style={{ display: "flex", gap: "0.75rem" }}>
            <button type="button" onClick={retry} style={action}>
              Try again
            </button>
            {/* A form loads the page from scratch. The application on this page is broken. */}
            <form action="/">
              <button type="submit" style={action}>
                Home
              </button>
            </form>
          </div>
        </main>
      </body>
    </html>
  );
}
