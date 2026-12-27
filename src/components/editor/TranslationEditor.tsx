"use client";

import type { TranslationStatus } from "@prisma/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { TranslateWithAi } from "@/components/editor/ai/TranslateWithAi";
import { ContentField } from "@/components/editor/ContentField";
import { useMarkdownField } from "@/components/editor/hooks/useMarkdownField";
import { TRANSLATION_STATUS } from "@/components/editor/LanguageFields";
import { RestoreNotice } from "@/components/editor/RestoreNotice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { LineDiffView } from "@/components/workflow/line-diff-view";
import { LOCALE_NAMES, type Locale } from "@/i18n/config";
import { sendJson } from "@/lib/client/fetch-json";
import type { LifecycleActor } from "@/lib/cms/lifecycle";
import { availableTranslationActions, planTranslationEdit, type TranslationAction } from "@/lib/cms/translation-workflow";
import { useAction } from "@/lib/hooks/use-action";
import { useLocalCopies, type LocalCopy } from "@/lib/hooks/use-local-copies";
import { can } from "@/lib/rbac";

type Text = {
  readonly title: string;
  readonly summary: string;
  readonly contentMdx: string;
  readonly seoTitle: string;
  readonly seoDescription: string;
};

export type EditorTranslation = Text & {
  readonly status: TranslationStatus;
  readonly editorId: string | null;
  readonly sourceHash: string | null;
  readonly updatedAt: string;
};

type TranslationEditorProps = {
  readonly original: Text & { readonly id: string; readonly authorId: string; readonly locale: Locale; readonly hash: string };
  readonly locale: Locale;
  readonly initial: EditorTranslation | null;
  readonly user: LifecycleActor;
  readonly aiEnabled: boolean;
};

/** Unsaved work, with the version it was based on. */
type Copy = Text & { readonly basedOn?: string | null };

const EMPTY: Text = { title: "", summary: "", contentMdx: "", seoTitle: "", seoDescription: "" };
const FIELDS = Object.keys(EMPTY) as Array<keyof Text>;

const LABELS: Record<keyof Text, string> = {
  title: "Title",
  summary: "Summary",
  contentMdx: "Content",
  seoTitle: "SEO title",
  seoDescription: "SEO description",
};

const ACTIONS: Record<TranslationAction, { readonly label: string; readonly done: string }> = {
  submit: { label: "Submit for review", done: "The translation waits for a review" },
  withdraw: { label: "Back to draft", done: "The translation is a draft again" },
  publish: { label: "Publish", done: "The translation is live" },
  unpublish: { label: "Take offline", done: "Readers see the original again" },
};

const DIALOGS: Partial<Record<TranslationAction, string>> = {
  publish: "Nobody else has read this translation. This is recorded.",
  unpublish: "Readers in this language see the original text until it is published again.",
};

function toText(row: Record<keyof Text, string | null>): Text {
  return Object.fromEntries(FIELDS.map((field) => [field, row[field] ?? ""])) as Text;
}

/** The original on the left, the translation on the right. */
export function TranslationEditor({ original, locale, initial, user, aiEnabled }: TranslationEditorProps) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [text, setText] = useState<Text>(() => (initial ? toText(initial) : EMPTY));
  /** The version the text here started from. Differs from the stored one after an older copy was restored. */
  const [basedOn, setBasedOn] = useState<string | null | undefined>(initial?.updatedAt ?? null);
  const [isFromAi, setIsFromAi] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [dialog, setDialog] = useState<TranslationAction | "delete" | null>(null);
  const { isPending, error, run } = useAction();

  const status = saved?.status ?? "DRAFT";
  const base = saved ? toText(saved) : EMPTY;
  const hasNewText = FIELDS.some((field) => text[field] !== base[field]);
  const isOvertaken = saved !== null && hasNewText && basedOn !== saved.updatedAt;
  const isOutdated = saved !== null && saved.sourceHash !== original.hash;
  const editorId = hasNewText || !saved ? user.id : saved.editorId;
  const actions = availableTranslationActions({ actor: user, post: original, status, editorId });
  const language = LOCALE_NAMES[locale];

  let lockedReason: string | null = null;
  try {
    planTranslationEdit({ actor: user, post: original, status });
  } catch (cause) {
    lockedReason = (cause as Error).message;
  }

  const update = (changes: Partial<Text>) => setText((current) => ({ ...current, ...changes }));
  const setContent = useCallback((contentMdx: string) => setText((current) => ({ ...current, contentMdx })), []);
  const field = useMarkdownField(text.contentMdx, setContent);
  const url = `/api/admin/posts/${original.id}/translations/${locale}`;

  // Nothing here is saved without a click, so this browser keeps a copy.
  const isKept = hasNewText && !lockedReason;
  const { earlier, remove: removeCopy, setAside, removeAll } = useLocalCopies<Copy>(
    `devlogia-translation-${original.id}-${locale}`,
    user.id,
    useMemo(() => (isKept ? { ...text, basedOn } : null), [basedOn, isKept, text]),
  );
  const kept = lockedReason ? undefined : earlier.find(({ snapshot }) => FIELDS.some((field) => snapshot[field] !== base[field]));

  function restore(copy: LocalCopy<Copy>) {
    if (hasNewText) {
      setAside({ ...text, basedOn });
    }
    setText(toText({ ...EMPTY, ...copy.snapshot }));
    setBasedOn(copy.snapshot.basedOn);
    removeCopy(copy.key);
  }

  async function save(action?: TranslationAction, override = false) {
    const body = { ...text, sourceHash: original.hash, expectedUpdatedAt: saved?.updatedAt ?? null, action, override };
    const result = await run(() => sendJson<{ translation: EditorTranslation }>("PUT", url, body));
    setDialog(null);
    if (result) {
      setSaved(result.translation);
      setText(toText(result.translation));
      setBasedOn(result.translation.updatedAt);
      setIsFromAi(false);
      toast.success(action ? ACTIONS[action].done : "Translation saved");
    }
  }

  async function remove() {
    if (await run(() => sendJson("DELETE", url))) {
      removeAll();
      toast.success("Translation deleted");
      router.push(`/admin/posts/${original.id}`);
      router.refresh();
    }
    setDialog(null);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Translation into {language}</h1>
          <p className="text-sm text-muted-foreground">
            Of{" "}
            <Link href={`/admin/posts/${original.id}`} className="underline underline-offset-4">
              {original.title}
            </Link>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {saved && can(user, "post:delete", original) ? (
            <Button type="button" variant="outline" isBusy={isPending} onClick={() => setDialog("delete")}>
              Delete
            </Button>
          ) : null}
          {actions.map(({ action, needsOverride }) => (
            <Button
              key={action}
              type="button"
              variant="outline"
              isBusy={isPending || isOvertaken || (!saved && !hasNewText)}
              onClick={() => (needsOverride || action === "unpublish" ? setDialog(action) : void save(action))}
            >
              {ACTIONS[action].label}
            </Button>
          ))}
          {lockedReason ? null : (
            <Button type="button" isBusy={isPending || isOvertaken || (!hasNewText && !isOutdated)} onClick={() => void save()}>
              {status === "PUBLISHED" ? "Update translation" : "Save translation"}
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span data-testid="translation-status">
          <Badge variant={TRANSLATION_STATUS[status].variant}>{saved ? TRANSLATION_STATUS[status].label : "Not saved yet"}</Badge>
        </span>
        <p className="text-muted-foreground">
          {hasNewText ? "You have unsaved changes. They stay in this browser until you save." : status === "PUBLISHED" ? "Readers see this text." : "Readers see the original."}
        </p>
      </div>
      {kept ? <RestoreNotice savedAt={kept.savedAt} onRestore={() => restore(kept)} onDiscard={() => removeCopy(kept.key)} /> : null}
      {isOvertaken ? (
        <div className="space-y-3 rounded-xl border border-red-500/50 bg-red-500/10 p-4 text-sm">
          {/* Without the comparison, which changes with every key and would be read out each time. */}
          <div role="alert" className="space-y-1">
            <p className="font-medium">This translation was changed after you wrote this</p>
            <p className="text-muted-foreground">
              Lines marked − are only in the saved version, lines marked + only in yours. Take over what you need below, then decide.
            </p>
          </div>
          {FIELDS.filter((name) => text[name] !== base[name]).map((name) => (
            <div key={name} className="space-y-1">
              <p className="text-xs font-medium">{LABELS[name]}</p>
              <LineDiffView from={base[name]} to={text[name]} className="max-h-72" />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => setBasedOn(saved.updatedAt)}>
              Go on with my version
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setText(base);
                setBasedOn(saved.updatedAt);
              }}
            >
              Use the saved version
            </Button>
          </div>
        </div>
      ) : null}
      {isOutdated ? (
        <p className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm">
          The original has changed since this was translated. Compare both texts, then save to mark the translation as up to date.
        </p>
      ) : null}
      {isFromAi ? (
        <p role="status" className="rounded-xl border border-border bg-muted/40 p-4 text-sm">
          This translation comes from the AI and is not saved. Read it, correct it, then save it.
        </p>
      ) : null}
      {lockedReason ? <p className="rounded-xl border border-border bg-muted/40 p-4 text-sm">{lockedReason}</p> : null}
      <FormError>{error}</FormError>

      <div className="grid gap-6 xl:grid-cols-2">
        <section aria-labelledby="original" className="min-w-0 space-y-4 rounded-xl border border-border bg-muted/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="original" className="text-sm font-semibold">
              Original in {LOCALE_NAMES[original.locale]}
            </h2>
            {lockedReason ? null : (
              <div className="flex flex-wrap items-start gap-2">
                <Button type="button" size="sm" variant="outline" isBusy={isTranslating || FIELDS.some((name) => text[name])} onClick={() => setText(toText(original))}>
                  Start with a copy
                </Button>
                {aiEnabled ? (
                  <TranslateWithAi
                    postId={original.id}
                    original={toText(original)}
                    locale={locale}
                    hasText={FIELDS.some((name) => text[name])}
                    onWorking={setIsTranslating}
                    onTranslated={(translated) => {
                      setText(translated);
                      setIsFromAi(true);
                    }}
                  />
                ) : null}
              </div>
            )}
          </div>
          <div lang={original.locale} className="space-y-4 text-sm leading-6">
            <p className="text-lg font-semibold leading-7">{original.title}</p>
            {original.summary ? <p className="text-muted-foreground">{original.summary}</p> : null}
            <pre
              tabIndex={0}
              role="region"
              aria-label="Original text"
              className="max-h-[70dvh] overflow-y-auto whitespace-pre-wrap break-words font-mono text-xs leading-6"
            >
              {original.contentMdx}
            </pre>
          </div>
        </section>

        <fieldset disabled={lockedReason !== null || isTranslating} className="min-w-0 space-y-5">
          <legend className="sr-only">Translation</legend>
          <div className="space-y-2">
            <Label htmlFor="title">Title</Label>
            <Input id="title" lang={locale} maxLength={180} value={text.title} onChange={(event) => update({ title: event.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="summary">Summary</Label>
            <Textarea
              id="summary"
              lang={locale}
              maxLength={320}
              className="min-h-20"
              value={text.summary}
              onChange={(event) => update({ summary: event.target.value })}
            />
          </div>
          <ContentField lang={locale} value={text.contentMdx} onChange={setContent} field={field} />
          <details className="rounded-xl border border-border bg-muted/20 p-4">
            <summary className="cursor-pointer text-sm font-semibold">Search and sharing</summary>
            <div className="mt-4 space-y-4">
              <div className="space-y-2">
                <Label htmlFor="seoTitle">SEO title</Label>
                <Input
                  id="seoTitle"
                  lang={locale}
                  maxLength={180}
                  placeholder={text.title || "Same as the title"}
                  value={text.seoTitle}
                  onChange={(event) => update({ seoTitle: event.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="seoDescription">SEO description</Label>
                <Textarea
                  id="seoDescription"
                  lang={locale}
                  maxLength={500}
                  className="min-h-20"
                  placeholder={text.summary || "Same as the summary"}
                  value={text.seoDescription}
                  onChange={(event) => update({ seoDescription: event.target.value })}
                />
              </div>
            </div>
          </details>
        </fieldset>
      </div>

      {dialog === "delete" ? (
        <ConfirmDialog
          title={`Delete the ${language} translation?`}
          description={`This cannot be undone.${status === "PUBLISHED" ? " Readers see the original again." : ""}`}
          confirmLabel="Delete translation"
          isDestructive
          isBusy={isPending}
          onClose={() => setDialog(null)}
          onConfirm={() => void remove()}
        />
      ) : null}
      {dialog && dialog !== "delete" ? (
        <ConfirmDialog
          title={dialog === "publish" ? "Publish without a review?" : "Take this translation offline?"}
          description={DIALOGS[dialog]}
          confirmLabel={dialog === "publish" ? "Publish anyway" : "Take offline"}
          isDestructive={dialog === "unpublish"}
          isBusy={isPending}
          onClose={() => setDialog(null)}
          onConfirm={() => void save(dialog, true)}
        />
      ) : null}
    </div>
  );
}
