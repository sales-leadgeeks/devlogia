"use client";

import { useState } from "react";

import { changedFields, EDITABLE_FIELDS, type EditableField } from "@/components/editor/lib/document";
import { CONFLICT_ID } from "@/components/editor/SaveProblem";
import type { EditorConflict, EditorPost } from "@/components/editor/types";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { LocalTime } from "@/components/ui/local-time";
import { LineDiffView } from "@/components/workflow/line-diff-view";
import type { ContentKind } from "@/lib/cms/lifecycle";

type Side = "mine" | "theirs";

type ConflictNoticeProps = {
  readonly kind: ContentKind;
  readonly conflict: EditorConflict;
  /** The version both sides started from. */
  readonly base: EditorPost;
  readonly mine: EditorPost;
  /** Continues from the stored version with these fields on top. */
  readonly onResolve: (fields: Partial<EditorPost>) => void;
};

const pick = (post: EditorPost, fields: readonly EditableField[]): Partial<EditorPost> =>
  Object.fromEntries(fields.map((field) => [field, post[field]]));

const asText = (value: string | readonly string[]) => (typeof value === "string" ? value : value.join(", "));

/** Shown when somebody else saved first. Nothing is overwritten until the author decides. */
export function ConflictNotice({ kind, conflict, base, mine, onResolve }: ConflictNoticeProps) {
  const [isComparing, setIsComparing] = useState(false);
  const theirs = conflict.serverPost;
  const myChanges = changedFields(kind, mine, base);

  return (
    <div id={CONFLICT_ID} role="alert" tabIndex={-1} className="scroll-mt-20 rounded-xl border border-red-500/50 bg-red-500/10 p-4 text-sm">
      <p className="font-medium">Somebody else changed this {kind}</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Their version was saved <LocalTime value={theirs.updatedAt ?? ""} />. Yours is still here and has not been saved.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => setIsComparing(true)}>
          Compare and combine
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => onResolve(pick(mine, myChanges))}>
          Keep local draft
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => onResolve({})}>
          Use their version
        </Button>
      </div>
      {isComparing ? (
        <CompareDialog
          kind={kind}
          base={base}
          mine={mine}
          theirs={theirs}
          onClose={() => setIsComparing(false)}
          onResolve={(fields) => {
            setIsComparing(false);
            onResolve(fields);
          }}
        />
      ) : null}
    </div>
  );
}

type CompareDialogProps = {
  readonly kind: ContentKind;
  readonly base: EditorPost;
  readonly mine: EditorPost;
  readonly theirs: EditorPost;
  readonly onResolve: (fields: Partial<EditorPost>) => void;
  readonly onClose: () => void;
};

function CompareDialog({ kind, base, mine, theirs, onResolve, onClose }: CompareDialogProps) {
  const fields = changedFields(kind, mine, theirs);
  const theirChanges = changedFields(kind, theirs, base);
  // Where only one side changed something, that change is what everybody wants.
  const [choices, setChoices] = useState<Partial<Record<EditableField, Side>>>(() =>
    Object.fromEntries(
      fields.map((field) => [
        field,
        theirChanges.includes(field) && !changedFields(kind, mine, base).includes(field) ? "theirs" : "mine",
      ]),
    ),
  );
  const [content, setContent] = useState(mine.contentMdx);
  const [isCopied, setIsCopied] = useState(false);

  function resolve() {
    const kept = fields.filter((field) => choices[field] === "mine");
    onResolve(pick({ ...mine, contentMdx: content }, kept));
  }

  return (
    <Dialog
      size="xl"
      title="Combine both versions"
      description="Choose a version for each field that differs. Nothing is saved yet."
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" onClick={resolve}>
            Continue with this version
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        {fields.map((field) => (
          <fieldset key={field} className="space-y-3">
            <legend className="text-sm font-semibold">{EDITABLE_FIELDS[field]}</legend>
            <div className="flex flex-wrap gap-4">
              {(["mine", "theirs"] as const).map((side) => (
                <label key={side} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name={`conflict-${field}`}
                    checked={choices[field] === side}
                    onChange={() => setChoices((current) => ({ ...current, [field]: side }))}
                  />
                  {side === "mine" ? "My version" : "Their version"}
                </label>
              ))}
            </div>
            {field === "contentMdx" ? (
              <>
                <LineDiffView from={theirs.contentMdx} to={content} className="max-h-72" />
                <p className="text-xs text-muted-foreground">
                  Lines marked + are only in your version, lines marked − only in theirs. You can copy what you need
                  into your version below.
                </p>
                {choices.contentMdx === "mine" ? (
                  <textarea
                    aria-label="My version of the content"
                    value={content}
                    onChange={(event) => setContent(event.target.value)}
                    className="min-h-48 w-full rounded-lg border border-border bg-background p-3 font-mono text-xs leading-5"
                  />
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void navigator.clipboard?.writeText(content).then(() => setIsCopied(true))}
                  >
                    {isCopied ? "Copied" : "Copy my text before it is replaced"}
                  </Button>
                )}
              </>
            ) : (
              <dl className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-border p-3">
                  <dt className="text-xs text-muted-foreground">Mine</dt>
                  <dd className="break-words">{asText(mine[field]) || "Empty"}</dd>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <dt className="text-xs text-muted-foreground">Theirs</dt>
                  <dd className="break-words">{asText(theirs[field]) || "Empty"}</dd>
                </div>
              </dl>
            )}
          </fieldset>
        ))}
        {fields.length === 0 ? <p>Both versions say the same. You can continue.</p> : null}
      </div>
    </Dialog>
  );
}
