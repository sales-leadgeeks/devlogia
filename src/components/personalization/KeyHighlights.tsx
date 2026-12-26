"use client";

import { useState } from "react";

import { fetchJson } from "@/lib/client/fetch-json";
import type { SummaryResult } from "@/lib/personalization/types";

type KeyHighlightsProps = { readonly slug: string };

/**
 * A summary written by the AI provider. It loads only when a reader asks for it, so articles do not
 * jump while they load, and nobody pays for summaries that nobody reads.
 */
export function KeyHighlights({ slug }: KeyHighlightsProps) {
  const [summary, setSummary] = useState<SummaryResult | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");

  async function load() {
    if (summary || state === "loading") {
      return;
    }
    setState("loading");
    try {
      setSummary(await fetchJson<SummaryResult>(`/api/summary/${encodeURIComponent(slug)}`));
      setState("idle");
    } catch {
      setState("failed");
    }
  }

  return (
    <details
      className="rounded-2xl border border-border bg-card px-4 py-3"
      onToggle={(event) => {
        if (event.currentTarget.open) {
          void load();
        }
      }}
    >
      <summary className="cursor-pointer text-sm font-medium">Key points, summarized by AI</summary>
      <div aria-live="polite" className="mt-3 space-y-4 text-sm leading-6">
        {state === "loading" ? <p className="text-muted-foreground">Reading the article…</p> : null}
        {state === "failed" ? <p className="text-muted-foreground">There is no summary right now. Close this and try again later.</p> : null}
        {summary ? (
          <>
            <p>{summary.summary}</p>
            {summary.highlights.length > 0 ? (
              <ul className="list-disc space-y-1.5 pl-5">
                {summary.highlights.map((highlight) => (
                  <li key={highlight}>{highlight}</li>
                ))}
              </ul>
            ) : null}
            <p className="text-xs text-muted-foreground">AI can be wrong. The article has the details.</p>
          </>
        ) : null}
      </div>
    </details>
  );
}
