"use client";

import Link from "next/link";
import { useCallback } from "react";

import { useTranslator } from "@/i18n/client";
import { postHref } from "@/lib/blog/links";
import { fetchJson } from "@/lib/client/fetch-json";
import { useAsyncData } from "@/lib/hooks/use-async-data";
import type { PersonalizedFeedItem } from "@/lib/personalization/types";

type PersonalizedFeedSectionProps = {
  readonly contextPostId?: string;
  /** Posts that are already on the page. */
  readonly excludeIds?: readonly string[];
};

type Feed = { readonly items: PersonalizedFeedItem[]; readonly fallback: boolean };

/** Posts chosen from what this reader has read. Shows nothing until there is something to go by. */
export function PersonalizedFeedSection({ contextPostId, excludeIds = [] }: PersonalizedFeedSectionProps) {
  const t = useTranslator();
  const load = useCallback(
    (signal: AbortSignal) => {
      const params = new URLSearchParams(contextPostId ? { postId: contextPostId } : {});
      return fetchJson<Feed>(`/api/feed/personal?${params}`, { signal });
    },
    [contextPostId],
  );
  const { data } = useAsyncData(load);
  const items = data && !data.fallback ? data.items.filter((item) => !excludeIds.includes(item.id)).slice(0, 3) : [];
  if (items.length === 0) {
    return null;
  }

  return (
    <section aria-labelledby="recommended" className="border-t border-border/70 pt-10">
      <h2 id="recommended" className="text-2xl font-semibold tracking-[-0.03em]">
        {t("post.recommended")}
      </h2>
      <ul className="mt-6 grid gap-6 md:grid-cols-3">
        {items.map((item) => (
          <li key={item.id} className="space-y-2">
            <h3 className="text-base font-semibold leading-6">
              <Link href={t.href(postHref(item.slug))} className="hover:text-primary hover:no-underline">
                {item.title}
              </Link>
            </h3>
            {item.summary ? <p className="line-clamp-3 text-sm leading-6 text-muted-foreground">{item.summary}</p> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
