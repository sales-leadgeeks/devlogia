"use client";

import { useState } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { Suggestion, Tool } from "@/components/editor/ai/Tool";
import type { MarkdownField } from "@/components/editor/hooks/useMarkdownField";
import { replaceKnown } from "@/components/editor/lib/text-edit";
import type { EditorPost } from "@/components/editor/types";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { AIBudget } from "@/lib/ai/budget";
import { STYLES, type StyleName } from "@/lib/ai/styles";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

type SentenceSuggestion = { readonly before: string; readonly after: string; readonly reason: string };

type ImprovePanelProps = {
  readonly post: EditorPost;
  readonly field: MarkdownField;
  readonly onBudget: (budget: AIBudget) => void;
};

/** Sentences that could be better. Each one is accepted or ignored by itself. */
export function ImprovePanel({ post, field, onBudget }: ImprovePanelProps) {
  const [style, setStyle] = useState<StyleName>("guide");
  const [suggestions, setSuggestions] = useState<readonly SentenceSuggestion[] | null>(null);
  const { isPending, error, run } = useAction();

  async function look() {
    setSuggestions(null);
    const result = await run(() =>
      sendJson<{ suggestions: SentenceSuggestion[]; budget: AIBudget }>("POST", "/api/ai/improve", { postId: post.id, content: post.contentMdx, style }),
    );
    if (result) {
      setSuggestions(result.suggestions);
      onBudget(result.budget);
    }
  }

  const remove = (suggestion: SentenceSuggestion) => setSuggestions((current) => current?.filter((item) => item !== suggestion) ?? null);

  function accept(suggestion: SentenceSuggestion) {
    if (field.edit((state) => replaceKnown(state, { text: suggestion.before }, suggestion.after))) {
      remove(suggestion);
    } else {
      toast.error("This sentence has changed since. Look for sentences again.");
    }
  }

  return (
    <Tool title="Improve sentences" hint="Looks for sentences that are hard to read or do not fit the style.">
      <div className="space-y-2">
        <Label htmlFor="ai-style">It should read like</Label>
        <Select id="ai-style" value={style} disabled={isPending} onChange={(event) => setStyle(event.target.value as StyleName)}>
          {Object.entries(STYLES).map(([name, { label }]) => (
            <option key={name} value={name}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      <Button type="button" size="sm" variant="outline" isBusy={isPending} disabled={post.contentMdx.trim().length < 20} onClick={() => void look()}>
        {isPending ? "Reading your text…" : "Look for sentences"}
      </Button>
      <FormError>{error}</FormError>
      <div aria-live="polite">
        {suggestions?.length === 0 ? <p className="text-sm">Nothing left to suggest.</p> : null}
        {suggestions && suggestions.length > 0 ? (
          <ul className="space-y-4">
            {suggestions.map((suggestion) => (
              <li key={suggestion.before} className="space-y-3 border-t border-border pt-3">
                <p className="text-sm">{suggestion.reason}</p>
                <Suggestion label="Your sentence">{suggestion.before}</Suggestion>
                <Suggestion label="Suggestion">{suggestion.after}</Suggestion>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" onClick={() => accept(suggestion)}>
                    Use this
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => remove(suggestion)}>
                    Keep mine
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Tool>
  );
}
