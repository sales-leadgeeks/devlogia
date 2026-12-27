"use client";

import { useCallback, useState } from "react";
import { toast } from "sonner";

import { useTranslator } from "@/i18n/client";
import { fetchJson, sendJson } from "@/lib/client/fetch-json";
import { useAsyncData } from "@/lib/hooks/use-async-data";
import { cn } from "@/lib/utils";

const REACTIONS = [
  { type: "clap", emoji: "👏" },
  { type: "heart", emoji: "❤️" },
  { type: "fire", emoji: "🔥" },
  { type: "rocket", emoji: "🚀" },
  { type: "thinking", emoji: "💡" },
] as const;

type ReactionType = (typeof REACTIONS)[number]["type"];
type Counts = Record<ReactionType, number>;

/** One person can clap more than once, but not without end. */
const MAX_CLICKS = 10;
const NONE: Counts = { clap: 0, heart: 0, fire: 0, rocket: 0, thinking: 0 };

const add = (counts: Counts, type: ReactionType, amount: number) => ({ ...counts, [type]: counts[type] + amount });

export function PostReactions({ postId }: { readonly postId: string }) {
  const t = useTranslator();
  const url = `/api/posts/${postId}/reactions`;
  const load = useCallback(
    async (signal: AbortSignal) => (await fetchJson<{ reactions: Counts }>(url, { signal })).reactions,
    [url],
  );
  const { data } = useAsyncData(load);
  /** What this reader added since the page was opened. */
  const [mine, setMine] = useState(NONE);

  async function react(type: ReactionType) {
    if (mine[type] >= MAX_CLICKS) {
      toast.info(t("reactions.limit"));
      return;
    }
    setMine((current) => add(current, type, 1));
    try {
      await sendJson("POST", url, { type, amount: 1 });
    } catch {
      setMine((current) => add(current, type, -1));
      toast.error(t("reactions.failed"));
    }
  }

  return (
    <section aria-labelledby="reactions" className="mt-10 space-y-4">
      <h2 id="reactions" className="text-xl font-semibold tracking-[-0.025em]">
        {t("reactions.title")}
      </h2>
      <ul className="flex flex-wrap gap-2">
        {REACTIONS.map(({ type, emoji }) => {
          const count = (data?.[type] ?? 0) + mine[type];
          return (
            <li key={type}>
              <button
                type="button"
                onClick={() => void react(type)}
                className={cn(
                  "flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium transition hover:border-foreground",
                  mine[type] > 0 ? "border-primary bg-primary/10" : "border-border bg-background",
                )}
              >
                <span aria-hidden="true">{emoji}</span>
                {t(`reactions.${type}`)}{" "}
                {/* Always there, so that nothing moves when the numbers arrive. */}
                <span className="min-w-4 text-right tabular-nums text-muted-foreground">{count || ""}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
