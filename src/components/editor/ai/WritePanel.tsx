"use client";

import { useState } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { Suggestion, Tool } from "@/components/editor/ai/Tool";
import { useAiText } from "@/components/editor/ai/useAiText";
import type { MarkdownField } from "@/components/editor/hooks/useMarkdownField";
import { insertBlock, replaceKnown } from "@/components/editor/lib/text-edit";
import type { EditorPost } from "@/components/editor/types";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { AIBudget } from "@/lib/ai/budget";
import type { WritingAction } from "@/lib/ai/prompts";
import { useLocalStorageString } from "@/lib/hooks/use-local-storage-string";

export type WriteRequest = {
  readonly action: WritingAction;
  readonly researchToken?: string;
  readonly sourceUrls?: readonly string[];
};

type WriteToolsProps = {
  readonly post: EditorPost;
  readonly field: MarkdownField;
  readonly onBudget: (budget: AIBudget) => void;
};

const INSTRUCTIONS_KEY = "devlogia-ai-writer-template";

const SELECTION_ACTIONS: ReadonlyArray<{ readonly action: WritingAction; readonly label: string }> = [
  { action: "rewrite_clarity", label: "Make it clearer" },
  { action: "rewrite_concise", label: "Make it shorter" },
  { action: "translate_en", label: "Into English" },
  { action: "translate_id", label: "Into Indonesian" },
];

/** Requests a text and remembers what it is about, because people go on writing meanwhile. */
export function useWriter({ post, field, onBudget }: WriteToolsProps) {
  const answer = useAiText(onBudget);
  const [instructions, setInstructions] = useLocalStorageString(INSTRUCTIONS_KEY, "");
  const [about, setAbout] = useState<{ readonly text: string; readonly start: number } | null>(null);

  function write(request: WriteRequest) {
    const isAboutSelection = SELECTION_ACTIONS.some(({ action }) => action === request.action);
    const selection = field.selectedText;
    setAbout(isAboutSelection ? { text: selection, start: field.selectionStart } : null);
    void answer.start({
      ...request,
      postId: post.id,
      title: post.title,
      summary: post.summary,
      tags: post.tags,
      instructions,
      ...(isAboutSelection ? { selection } : { content: post.contentMdx }),
    });
  }

  return { ...answer, about, write, instructions, setInstructions };
}

type Writer = ReturnType<typeof useWriter>;

/** What the model wrote, and what can be done with it. Until a button is pressed nothing changes. */
export function WriterAnswer({ writer, field, hasText }: { readonly writer: Writer; readonly field: MarkdownField; readonly hasText: boolean }) {
  const { status, text, error, done, about } = writer;
  const [isReplacing, setIsReplacing] = useState(false);
  if (status === "idle") {
    return null;
  }
  const isWriting = status === "writing";
  const answer = text.trim();

  function accept(change: () => boolean) {
    if (change()) {
      writer.clear();
      toast.success("Added to your text. Ctrl+Z takes it back.");
    } else {
      toast.error("The original text has changed since. Copy the suggestion, or select the text again.");
    }
  }
  const append = () => field.edit((state) => insertBlock({ ...state, start: state.value.length, end: state.value.length }, answer));
  const replaceAll = () => field.edit(({ value }) => ({ from: 0, to: value.length, text: answer, start: 0, end: 0 }));

  return (
    <div className="space-y-3">
      <p role="status" className="text-xs text-muted-foreground">
        {isWriting ? (answer ? "Writing…" : "Waiting for the first words…") : answer ? "Read it, then decide." : ""}
      </p>
      {about ? <Suggestion label="Your text">{about.text}</Suggestion> : null}
      {answer ? <Suggestion label="Suggestion">{answer}</Suggestion> : null}
      <FormError>{error}</FormError>
      {done?.isCutOff ? <p className="text-xs">The answer became too long and ends in the middle.</p> : null}
      {done && done.newLinks.length > 0 ? (
        <div className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-xs">
          <p className="font-medium">Check these links. They were not in your text:</p>
          <ul className="mt-1 list-disc space-y-1 break-all pl-4">
            {done.newLinks.map((link) => (
              <li key={link}>{link}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {isWriting ? (
          <Button type="button" size="sm" variant="outline" onClick={writer.stop}>
            Stop
          </Button>
        ) : (
          <>
            {answer && about ? (
              <Button type="button" size="sm" onClick={() => accept(() => field.edit((state) => replaceKnown(state, about, answer)))}>
                Replace my text
              </Button>
            ) : null}
            {answer && !about ? (
              <Button type="button" size="sm" onClick={() => accept(append)}>
                Add to the end
              </Button>
            ) : null}
            {answer && !about && hasText ? (
              <Button type="button" size="sm" variant="outline" onClick={() => setIsReplacing(true)}>
                Replace everything
              </Button>
            ) : null}
            <Button type="button" size="sm" variant="ghost" onClick={writer.clear}>
              {answer ? "Discard" : "Close"}
            </Button>
          </>
        )}
      </div>
      {isReplacing ? (
        <ConfirmDialog
          title="Replace your whole text?"
          description="What you wrote is taken out. Ctrl+Z brings it back until you leave the page."
          confirmLabel="Replace everything"
          isDestructive
          onClose={() => setIsReplacing(false)}
          onConfirm={() => {
            setIsReplacing(false);
            accept(replaceAll);
          }}
        />
      ) : null}
    </div>
  );
}

export function WritePanel({ post, field, onBudget }: WriteToolsProps) {
  const writer = useWriter({ post, field, onBudget });
  const isWriting = writer.status === "writing";
  const hasSelection = field.selectedText.trim().length > 0;

  return (
    <Tool title="Write and rewrite" hint="A first draft from your title, summary and notes, the next paragraphs, or another version of the text you select.">
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" isBusy={isWriting} disabled={post.title.trim().length < 3} onClick={() => writer.write({ action: "draft" })}>
          Write a first draft
        </Button>
        <Button type="button" size="sm" variant="outline" isBusy={isWriting} disabled={post.contentMdx.trim().length < 20} onClick={() => writer.write({ action: "continue" })}>
          Continue my text
        </Button>
      </div>
      <div role="group" aria-label="For the selected text" className="flex flex-wrap gap-2">
        {SELECTION_ACTIONS.map(({ action, label }) => (
          <Button key={action} type="button" size="sm" variant="outline" isBusy={isWriting} disabled={!hasSelection} onClick={() => writer.write({ action })}>
            {label}
          </Button>
        ))}
      </div>
      {hasSelection ? null : <p className="text-xs text-muted-foreground">Select something in your text to use the last four.</p>}
      <WriterAnswer writer={writer} field={field} hasText={post.contentMdx.trim().length > 0} />
      <div className="space-y-2">
        <Label htmlFor="ai-instructions">Wishes for tone and style</Label>
        <Textarea
          id="ai-instructions"
          maxLength={4_000}
          className="min-h-16 text-sm"
          placeholder="Short sentences. Say “you”, not “one”."
          value={writer.instructions}
          onChange={(event) => writer.setInstructions(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">Kept in this browser.</p>
      </div>
    </Tool>
  );
}
