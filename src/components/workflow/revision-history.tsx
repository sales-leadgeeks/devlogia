"use client";

import type { PostStatus } from "@prisma/client";
import { useCallback, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { LocalTime } from "@/components/ui/local-time";
import { EDITABLE_FIELDS, type EditableField } from "@/components/editor/lib/document";
import type { EditorPost } from "@/components/editor/types";
import { LineDiffView } from "@/components/workflow/line-diff-view";
import { STATUS_COPY } from "@/components/workflow/status";
import { fetchJson } from "@/lib/client/fetch-json";
import type { ContentKind } from "@/lib/cms/lifecycle";
import { useAsyncData } from "@/lib/hooks/use-async-data";

type Revision = {
  readonly id: string;
  readonly reason: string;
  readonly title: string;
  readonly status: PostStatus;
  readonly createdAt: string;
};

type RevisionList = { readonly revisions: readonly Revision[]; readonly nextCursor?: string };

const REASONS: Record<string, string> = {
  autosave: "Saved automatically",
  manual: "Saved",
  publish: "Went live",
  restore: "Restored",
};

type RevisionHistoryProps = {
  readonly kind: ContentKind;
  readonly id: string;
  /** Changes with every save, so the list never misses one. */
  readonly version: string | null;
  readonly current: EditorPost;
  readonly canRestore: boolean;
  /** Restores and takes over the result. Rejects when it did not work. */
  readonly onRestore: (revisionId: string) => Promise<void>;
};

/** Earlier versions, loaded when somebody opens the section. */
export function RevisionHistory(props: RevisionHistoryProps) {
  const { kind, id, version, current, canRestore, onRestore } = props;
  const [isOpen, setIsOpen] = useState(false);
  /** Kept out here, because the list starts again with every save, and somebody may be reading. */
  const [selected, setSelected] = useState<Revision | null>(null);
  return (
    <details
      className="rounded-xl border border-border bg-muted/20 p-4"
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer text-sm font-semibold">Revision history</summary>
      {isOpen ? <RevisionItems key={version} base={baseOf(kind, id)} onSelect={setSelected} /> : null}
      {selected ? (
        <RevisionDialog
          url={`${baseOf(kind, id)}/${selected.id}`}
          revision={selected}
          current={current}
          canRestore={canRestore}
          onClose={() => setSelected(null)}
          onRestore={() => onRestore(selected.id)}
        />
      ) : null}
    </details>
  );
}

const baseOf = (kind: ContentKind, id: string) => `/api/admin/${kind}s/${id}/revisions`;

function RevisionItems({ base, onSelect }: { readonly base: string; readonly onSelect: (revision: Revision) => void }) {
  const load = useCallback((signal: AbortSignal) => fetchJson<RevisionList>(`${base}?limit=10`, { signal }), [base]);
  const { data: first, error, isLoading, reload } = useAsyncData(load);
  const [older, setOlder] = useState<RevisionList | null>(null);

  const revisions = [...(first?.revisions ?? []), ...(older?.revisions ?? [])];
  const nextCursor = older ? older.nextCursor : first?.nextCursor;

  async function loadOlder() {
    try {
      const next = await fetchJson<RevisionList>(`${base}?limit=10&cursor=${encodeURIComponent(nextCursor!)}`);
      setOlder((current) => ({ ...next, revisions: [...(current?.revisions ?? []), ...next.revisions] }));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not load older versions");
    }
  }

  if (error) {
    return (
      <div className="mt-3 flex items-center justify-between gap-2 text-xs">
        <p>{error}</p>
        <Button type="button" size="sm" variant="outline" onClick={reload}>
          Try again
        </Button>
      </div>
    );
  }
  return (
    <div className="mt-3 space-y-3" aria-busy={isLoading}>
      {isLoading ? <p className="text-xs text-muted-foreground">Loading versions…</p> : null}
      {!isLoading && revisions.length === 0 ? <p className="text-xs text-muted-foreground">No earlier versions yet.</p> : null}
      <ul className="space-y-1">
        {revisions.map((revision) => (
          <li key={revision.id}>
            <button
              type="button"
              onClick={() => onSelect(revision)}
              className="w-full rounded-lg px-2 py-1.5 text-left text-xs hover:bg-muted"
            >
              <span className="block font-medium">
                <LocalTime value={revision.createdAt} />
              </span>
              <span className="block truncate text-muted-foreground">
                {REASONS[revision.reason] ?? revision.reason} · {STATUS_COPY[revision.status].label} · {revision.title}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {nextCursor ? (
        <Button type="button" size="sm" variant="outline" onClick={() => void loadOlder()}>
          Older versions
        </Button>
      ) : null}
    </div>
  );
}

type RevisionContent = { readonly contentMdx: string } & Partial<Record<EditableField, string | null>>;

/** What a version stores besides the text. Tags, series and language are not part of the history. */
const COMPARED: readonly EditableField[] = ["title", "slug", "summary", "coverUrl", "seoTitle", "seoDescription", "canonicalUrl", "ogImageUrl"];

function FieldChanges({ current, revision }: { readonly current: EditorPost; readonly revision: RevisionContent }) {
  const changed = COMPARED.filter((field) => revision[field] !== undefined && (revision[field] ?? "") !== current[field]);
  if (changed.length === 0) {
    return null;
  }
  return (
    <dl className="space-y-3 rounded-lg border border-border p-3 text-xs">
      {changed.map((field) => (
        <div key={field} className="space-y-0.5">
          <dt className="font-medium">{EDITABLE_FIELDS[field]}</dt>
          {field === "slug" && current.status === "PUBLISHED" ? (
            <dd>Stays “{current.slug}”, because links to it would break. In this version it was “{revision.slug}”.</dd>
          ) : (
            <dd className="break-words">
              Now “{current[field]}”, in this version “{revision[field] ?? ""}”
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

type RevisionDialogProps = {
  readonly url: string;
  readonly revision: Revision;
  readonly current: EditorPost;
  readonly canRestore: boolean;
  readonly onRestore: () => Promise<void>;
  readonly onClose: () => void;
};

function RevisionDialog({ url, revision, current, canRestore, onRestore, onClose }: RevisionDialogProps) {
  const [isRestoring, setIsRestoring] = useState(false);
  const load = useCallback(
    async (signal: AbortSignal) =>
      (await fetchJson<{ revision: RevisionContent }>(url, { signal })).revision,
    [url],
  );
  const { data: version, error, isLoading } = useAsyncData(load);

  async function restore() {
    setIsRestoring(true);
    try {
      await onRestore();
      toast.success("Version restored");
      onClose();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "The version could not be restored");
      setIsRestoring(false);
    }
  }

  return (
    <Dialog
      size="xl"
      title={revision.title}
      description={
        <>
          {REASONS[revision.reason] ?? revision.reason}, <LocalTime value={revision.createdAt} />
        </>
      }
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
          {canRestore ? (
            <Button type="button" isBusy={isRestoring} disabled={version === null} onClick={() => void restore()}>
              {isRestoring ? "Restoring…" : "Restore this version"}
            </Button>
          ) : null}
        </>
      }
    >
      {isLoading ? <p className="text-muted-foreground">Loading the version…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {version !== null ? (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Lines marked + were in this version and are gone now. Lines marked − were added since. Restoring keeps the
            current version in the history.
          </p>
          <FieldChanges current={current} revision={version} />
          <LineDiffView from={current.contentMdx} to={version.contentMdx} className="max-h-80" />
          <details>
            <summary className="cursor-pointer font-medium">Full text of this version</summary>
            <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-muted/30 p-3 font-mono text-xs">
              {version.contentMdx}
            </pre>
          </details>
        </div>
      ) : null}
    </Dialog>
  );
}
