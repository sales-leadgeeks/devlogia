"use client";

import { useState } from "react";

import { FormError } from "@/components/account/AuthCard";
import { Tool } from "@/components/editor/ai/Tool";
import { followTitle } from "@/components/editor/lib/document";
import type { EditorPost } from "@/components/editor/types";
import { Button } from "@/components/ui/button";
import type { AIBudget } from "@/lib/ai/budget";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

type Description = { readonly titles: readonly string[]; readonly summary: string; readonly slug: string; readonly tags: readonly string[] };

type DescribePanelProps = {
  readonly post: EditorPost;
  readonly onChange: (fields: Partial<EditorPost>) => void;
  readonly onBudget: (budget: AIBudget) => void;
};

type ChoiceProps = { readonly text: string; readonly label: string; readonly isUsed: boolean; readonly onUse: () => void };

function Choice({ text, label, isUsed, onUse }: ChoiceProps) {
  return (
    <li className="flex items-start justify-between gap-3 text-sm">
      <span className="min-w-0 break-words leading-6">{text}</span>
      <Button type="button" size="sm" variant="outline" aria-label={label} disabled={isUsed} onClick={onUse}>
        {isUsed ? "Used" : "Use"}
      </Button>
    </li>
  );
}

function Choices({ title, children }: { readonly title: string; readonly children: React.ReactNode }) {
  return (
    <div className="space-y-2 border-t border-border pt-3">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      <ul className="space-y-2">{children}</ul>
    </div>
  );
}

/** Titles, a summary, an address and tags, each taken over by itself. */
export function DescribePanel({ post, onChange, onBudget }: DescribePanelProps) {
  const [description, setDescription] = useState<Description | null>(null);
  const { isPending, error, run } = useAction();
  const isPublic = post.status === "PUBLISHED";

  async function suggest() {
    const result = await run(() =>
      sendJson<{ suggestion: Description; budget: AIBudget }>("POST", "/api/ai/seo", {
        postId: post.id,
        title: post.title,
        summary: post.summary,
        content: post.contentMdx,
      }),
    );
    if (result) {
      setDescription(result.suggestion);
      onBudget(result.budget);
    }
  }

  const addTag = (tag: string) => onChange({ tags: [...post.tags, tag] });

  return (
    <Tool title="Title, summary and tags" hint="Suggestions for what people see in lists and search results.">
      <Button type="button" size="sm" variant="outline" isBusy={isPending} disabled={post.contentMdx.trim().length < 100} onClick={() => void suggest()}>
        {isPending ? "Reading your text…" : "Suggest"}
      </Button>
      {post.contentMdx.trim().length < 100 ? <p className="text-xs text-muted-foreground">Write a few paragraphs first.</p> : null}
      <FormError>{error}</FormError>
      <div aria-live="polite" className="space-y-3">
        {description ? (
          <>
            <Choices title="Titles">
              {description.titles.map((title) => (
                <Choice key={title} text={title} label={`Use the title “${title}”`} isUsed={post.title === title} onUse={() => onChange(followTitle(post, title))} />
              ))}
            </Choices>
            <Choices title="Summary">
              <Choice text={description.summary} label="Use this summary" isUsed={post.summary === description.summary} onUse={() => onChange({ summary: description.summary })} />
            </Choices>
            {description.slug && !isPublic ? (
              <Choices title="Address">
                <Choice text={`/blog/${description.slug}`} label="Use this address" isUsed={post.slug === description.slug} onUse={() => onChange({ slug: description.slug })} />
              </Choices>
            ) : null}
            {description.tags.length > 0 ? (
              <Choices title="Tags">
                {description.tags.map((tag) => (
                  <Choice
                    key={tag}
                    text={tag}
                    label={`Use the tag “${tag}”`}
                    isUsed={post.tags.some((own) => own.toLowerCase() === tag.toLowerCase())}
                    onUse={() => addTag(tag)}
                  />
                ))}
              </Choices>
            ) : null}
          </>
        ) : null}
      </div>
    </Tool>
  );
}
