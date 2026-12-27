"use client";

import { useState } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { Suggestion, Tool } from "@/components/editor/ai/Tool";
import type { MarkdownField } from "@/components/editor/hooks/useMarkdownField";
import { insertBlock } from "@/components/editor/lib/text-edit";
import type { EditorPost } from "@/components/editor/types";
import { Button } from "@/components/ui/button";
import type { AIBudget } from "@/lib/ai/budget";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

type OutlinePanelProps = {
  readonly post: EditorPost;
  readonly field: MarkdownField;
  readonly onBudget: (budget: AIBudget) => void;
};

export function OutlinePanel({ post, field, onBudget }: OutlinePanelProps) {
  const [outline, setOutline] = useState<string | null>(null);
  const { isPending, error, run } = useAction();

  async function suggest() {
    const { id: postId, title, summary, tags, contentMdx: content } = post;
    const result = await run(() => sendJson<{ mdx: string; budget: AIBudget }>("POST", "/api/ai/outline", { postId, title, summary, tags, content }));
    if (result) {
      setOutline(result.mdx);
      onBudget(result.budget);
    }
  }

  function accept(mdx: string) {
    field.edit((state) => insertBlock({ ...state, start: state.value.length, end: state.value.length }, mdx));
    setOutline(null);
    toast.success("Added to the end of your text. Ctrl+Z takes it back.");
  }

  return (
    <Tool title="Outline" hint="Headings and points to write about, from your title, summary and notes.">
      <Button type="button" size="sm" variant="outline" isBusy={isPending} disabled={post.title.trim().length < 3} onClick={() => void suggest()}>
        {isPending ? "Thinking…" : "Suggest an outline"}
      </Button>
      {post.title.trim().length < 3 ? <p className="text-xs text-muted-foreground">Write a title first.</p> : null}
      <FormError>{error}</FormError>
      <div aria-live="polite" className="space-y-3">
        {outline ? (
          <>
            <Suggestion label="Suggestion">{outline}</Suggestion>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={() => accept(outline)}>
                Add to the end
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setOutline(null)}>
                Discard
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </Tool>
  );
}
