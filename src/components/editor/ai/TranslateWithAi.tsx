"use client";

import { useEffect, useRef, useState } from "react";

import { FormError } from "@/components/account/AuthCard";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { Locale } from "@/i18n/config";
import { MAX_TRANSLATION_PART, splitMarkdown } from "@/lib/ai/parts";
import { fetchJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

type Text = {
  readonly title: string;
  readonly summary: string;
  readonly contentMdx: string;
  readonly seoTitle: string;
  readonly seoDescription: string;
};

type TranslateWithAiProps = {
  readonly postId: string;
  readonly original: Text;
  readonly locale: Locale;
  /** Whether the form has a text that would be replaced. */
  readonly hasText: boolean;
  /** The form has to wait: the translation replaces everything in it. */
  readonly onWorking: (isWorking: boolean) => void;
  /** Puts the translation into the form. It is not saved. */
  readonly onTranslated: (text: Text) => void;
};

/** Translates the original part by part. After a failure the next try goes on where the last one stopped. */
export function TranslateWithAi({ postId, original, locale, hasText, onWorking, onTranslated }: TranslateWithAiProps) {
  const [isAsking, setIsAsking] = useState(false);
  const [progress, setProgress] = useState<{ readonly done: number; readonly of: number } | null>(null);
  const { isPending, error, run } = useAction();
  const finished = useRef<Array<Partial<Text>>>([]);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  async function translate() {
    setIsAsking(false);
    const { contentMdx, ...fields } = original;
    const parts = splitMarkdown(contentMdx, MAX_TRANSLATION_PART);
    // Empty lines do not survive a translation, so they are kept here.
    const pieces: Array<{ readonly body: Partial<Text>; readonly before: string; readonly after: string }> = [
      { body: fields, before: "", after: "" },
      ...parts.map((part) => ({ body: { contentMdx: part }, before: /^\s*/.exec(part)![0], after: /\s*$/.exec(part)![0] })),
    ].filter(({ body }) => Object.values(body).some((text) => text.trim()));

    onWorking(true);
    const controller = new AbortController();
    request.current = controller;
    const isComplete = await run(async () => {
      for (let index = finished.current.length; index < pieces.length; index += 1) {
        setProgress({ done: index, of: pieces.length });
        finished.current[index] = await fetchJson<Partial<Text>>("/api/ai/translate", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ postId, targetLanguage: locale, ...pieces[index].body }),
          signal: controller.signal,
        });
      }
      return true;
    });
    setProgress(null);
    onWorking(false);
    if (isComplete) {
      const answers = finished.current;
      finished.current = [];
      onTranslated({
        title: answers[0]?.title ?? "",
        summary: answers[0]?.summary ?? "",
        seoTitle: answers[0]?.seoTitle ?? "",
        seoDescription: answers[0]?.seoDescription ?? "",
        contentMdx: answers
          .map(({ contentMdx: text }, index) => (text === undefined ? "" : `${pieces[index].before}${text.trim()}${pieces[index].after}`))
          .join(""),
      });
    }
  }

  return (
    <div className="space-y-2">
      <Button type="button" size="sm" variant="outline" isBusy={isPending} onClick={() => (hasText ? setIsAsking(true) : void translate())}>
        {progress ? `Translating, ${progress.done} of ${progress.of} parts done…` : error ? "Go on with AI" : "Translate with AI"}
      </Button>
      <FormError>{error}</FormError>
      {isAsking ? (
        <ConfirmDialog
          title="Replace the text in the form?"
          description="The translation of the AI takes its place. Nothing is saved until you save it yourself."
          confirmLabel="Translate with AI"
          onClose={() => setIsAsking(false)}
          onConfirm={() => void translate()}
        />
      ) : null}
    </div>
  );
}
