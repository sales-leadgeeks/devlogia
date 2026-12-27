"use client";

import { useState } from "react";

import { FormError } from "@/components/account/AuthCard";
import { Tool } from "@/components/editor/ai/Tool";
import { useWriter, WriterAnswer } from "@/components/editor/ai/WritePanel";
import type { MarkdownField } from "@/components/editor/hooks/useMarkdownField";
import type { EditorPost } from "@/components/editor/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AIBudget } from "@/lib/ai/budget";
import type { NewsSource } from "@/lib/ai/prompts";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

type NewsPanelProps = {
  readonly post: EditorPost;
  readonly field: MarkdownField;
  readonly onBudget: (budget: AIBudget) => void;
};

const MAX_SOURCES = 6;

/** Finds current articles and drafts a text that uses only the ones that are ticked. */
export function NewsPanel({ post, field, onBudget }: NewsPanelProps) {
  const writer = useWriter({ post, field, onBudget });
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ readonly sources: readonly NewsSource[]; readonly researchToken: string } | null>(null);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const { isPending, error, run } = useAction();

  async function search() {
    const result = await run(() => sendJson<{ sources: NewsSource[]; researchToken: string }>("POST", "/api/admin/news/search", { query, limit: MAX_SOURCES }));
    if (result) {
      setFound(result);
      setChosen(result.sources.map(({ url }) => url));
    }
  }

  return (
    <Tool title="Draft from current news" hint="The draft uses only the articles you tick, and lists them at the end.">
      <div className="space-y-2">
        <Label htmlFor="ai-news">Topic</Label>
        <div className="flex gap-2">
          <Input
            id="ai-news"
            maxLength={200}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void search();
              }
            }}
          />
          <Button type="button" size="sm" variant="outline" isBusy={isPending} disabled={query.trim().length < 3} onClick={() => void search()}>
            {isPending ? "Searching…" : "Search"}
          </Button>
        </div>
      </div>
      <FormError>{error}</FormError>
      {found?.sources.length === 0 ? <p className="text-sm">No articles about this. Try other words.</p> : null}
      {found && found.sources.length > 0 ? (
        <fieldset className="space-y-3">
          <legend className="sr-only">Articles to use</legend>
          {found.sources.map(({ url, title, publisher, publishedAt }) => (
            <label key={url} className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-1 size-4"
                checked={chosen.includes(url)}
                onChange={(event) => setChosen((current) => (event.target.checked ? [...current, url] : current.filter((item) => item !== url)))}
              />
              <span className="min-w-0">
                <a href={url} target="_blank" rel="noreferrer" className="break-words font-medium underline underline-offset-4">
                  {title}
                </a>
                <span className="block text-xs text-muted-foreground">
                  {publisher}, {new Date(publishedAt).toLocaleDateString("en", { dateStyle: "medium" })}
                </span>
              </span>
            </label>
          ))}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={writer.status === "writing" || chosen.length === 0 || post.title.trim().length < 3}
            onClick={() => writer.write({ action: "draft_from_sources", researchToken: found.researchToken, sourceUrls: chosen })}
          >
            Write a draft
          </Button>
          {post.title.trim().length < 3 ? <p className="text-xs text-muted-foreground">Write a title first.</p> : null}
        </fieldset>
      ) : null}
      <WriterAnswer writer={writer} field={field} hasText={post.contentMdx.trim().length > 0} />
    </Tool>
  );
}
