"use client";

import { useState } from "react";

import { AssistantPanel } from "@/components/editor/ai/AssistantPanel";
import { OutlineHeadlinePanel } from "@/components/editor/ai/OutlineHeadlinePanel";
import { SeoOptimizerPanel } from "@/components/editor/ai/SeoOptimizerPanel";
import { ToneStylePanel } from "@/components/editor/ai/ToneStylePanel";
import type { MarkdownField } from "@/components/editor/hooks/useMarkdownField";
import { followTitle } from "@/components/editor/lib/document";
import { insertBlock, insertText, type TextState } from "@/components/editor/lib/text-edit";
import type { EditorPost } from "@/components/editor/types";
import { Button } from "@/components/ui/button";
import type { LifecycleActor } from "@/lib/cms/lifecycle";
import { can } from "@/lib/rbac";
import { slugify } from "@/lib/utils";

type AiPanelsProps = {
  readonly isEnabled: boolean;
  readonly user: LifecycleActor;
  readonly post: EditorPost;
  readonly field: MarkdownField;
  readonly onChange: (fields: Partial<EditorPost>) => void;
  readonly onKeywords: (keywords: string[]) => void;
};

type ApplyMode = "replace-selection" | "append" | "insert" | "replace-all";

const replaceAll = (state: TextState, text: string) => ({
  from: 0,
  to: state.value.length,
  text,
  start: text.length,
  end: text.length,
});

const atEnd = (state: TextState): TextState => ({ ...state, start: state.value.length, end: state.value.length });
const atCursor = (state: TextState): TextState => ({ ...state, start: state.end });

/** Every AI feature of the editor. A suggestion changes the text only when somebody applies it. */
export function AiPanels({ isEnabled, user, post, field, onChange, onKeywords }: AiPanelsProps) {
  const [previousContent, setPreviousContent] = useState<string | null>(null);
  const [faqs, setFaqs] = useState<readonly string[]>([]);

  function apply(mode: ApplyMode, text: string) {
    setPreviousContent(post.contentMdx);
    field.edit((state) => {
      switch (mode) {
        case "append":
          return insertBlock(atEnd(state), text);
        case "insert":
          return insertText(atCursor(state), text);
        case "replace-all":
          return replaceAll(state, text);
        case "replace-selection":
          return insertText(state, text);
      }
    });
  }

  function undo() {
    if (previousContent !== null) {
      field.edit((state) => replaceAll(state, previousContent));
      setPreviousContent(null);
    }
  }

  if (!can(user, "ai:use")) {
    return null;
  }
  if (!isEnabled) {
    // Buttons that never work would only be in the way.
    return <p className="text-xs text-muted-foreground">AI help for writing is not set up on this site.</p>;
  }

  return (
    <>
      <AssistantPanel
        disabled={false}
        postId={post.id}
        title={post.title}
        summary={post.summary}
        tags={post.tags}
        content={post.contentMdx}
        selection={{ text: field.selectedText, hasSelection: field.selectedText.length > 0 }}
        canResearchNews={can(user, "news:research")}
        onApply={apply}
      />
      {previousContent !== null ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-border bg-muted/30 px-3 py-2 text-xs">
          <span className="text-muted-foreground">AI text was added.</span>
          <Button type="button" size="sm" variant="outline" onClick={undo}>
            Undo AI insert
          </Button>
        </div>
      ) : null}
      <ToneStylePanel
        disabled={false}
        postId={post.id}
        content={post.contentMdx}
        onApply={(text) => apply("replace-all", text)}
      />
      <SeoOptimizerPanel
        disabled={false}
        postId={post.id}
        title={post.title}
        summary={post.summary}
        slug={post.slug}
        content={post.contentMdx}
        onApply={({ title, summary, slug }) => onChange({ title, summary, slug: slugify(slug) })}
        onKeywords={(keywords, questions) => {
          onKeywords(keywords);
          setFaqs(questions);
        }}
      />
      {faqs.length > 0 ? (
        <div className="space-y-1 rounded-lg border border-dashed border-border bg-muted/20 p-3 text-xs">
          <p className="font-medium">Suggested FAQs</p>
          <ul className="list-disc space-y-1 pl-4">
            {faqs.map((faq) => (
              <li key={faq}>{faq}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <OutlineHeadlinePanel
        disabled={false}
        postId={post.id}
        title={post.title}
        summary={post.summary}
        tags={post.tags}
        onOutline={(mdx) => (mdx.trim() ? apply("append", mdx) : undefined)}
        onHeadline={(headline) => onChange(followTitle(post, headline))}
      />
    </>
  );
}
