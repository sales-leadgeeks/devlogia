"use client";

import type { PostStatus } from "@prisma/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { StatusBadge } from "@/components/workflow/status";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";
import { slugInput } from "@/lib/utils";

export type ManagedSeries = {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly description: string | null;
  readonly posts: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly status: PostStatus;
    readonly seriesPosition: number | null;
  }>;
};

export function SeriesManager({ series }: { readonly series: readonly ManagedSeries[] }) {
  const router = useRouter();
  const [edited, setEdited] = useState<ManagedSeries | null>(null);
  const [deleted, setDeleted] = useState<ManagedSeries | null>(null);
  const removal = useAction();

  async function remove(entry: ManagedSeries) {
    if (await removal.run(() => sendJson("DELETE", `/api/admin/series/${entry.id}`))) {
      toast.success("Series deleted. Its posts are still there.");
      router.refresh();
    }
    setDeleted(null);
  }

  if (series.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
        No series yet.
      </p>
    );
  }
  return (
    <>
      <FormError>{removal.error}</FormError>
      <ul className="space-y-4">
        {series.map((entry) => (
          <li key={entry.id} className="space-y-4 rounded-2xl border border-border p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <h2 className="text-base font-semibold">{entry.title}</h2>
                <p className="break-all text-xs text-muted-foreground">/blog/series/{entry.slug}</p>
                {entry.description ? <p className="max-w-2xl text-sm text-muted-foreground">{entry.description}</p> : null}
              </div>
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setEdited(entry)} aria-label={`Edit ${entry.title}`}>
                  Edit
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setDeleted(entry)} aria-label={`Delete ${entry.title}`}>
                  Delete
                </Button>
              </div>
            </div>
            {entry.posts.length > 0 ? (
              <ol className="space-y-1.5 text-sm">
                {entry.posts.map((post) => (
                  <li key={post.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="w-6 text-right tabular-nums text-muted-foreground">{post.seriesPosition ?? "–"}</span>
                    <Link href={`/admin/posts/${post.id}`} className="min-w-0 break-words">
                      {post.title}
                    </Link>
                    <StatusBadge status={post.status} />
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted-foreground">No posts. Readers do not see this series.</p>
            )}
          </li>
        ))}
      </ul>
      {edited ? <SeriesDialog series={edited} onClose={() => setEdited(null)} /> : null}
      {deleted ? (
        <ConfirmDialog
          title={`Delete “${deleted.title}”?`}
          description="The page of the series stops working. Its posts stay as they are."
          confirmLabel="Delete series"
          isDestructive
          isBusy={removal.isPending}
          onClose={() => setDeleted(null)}
          onConfirm={() => void remove(deleted)}
        />
      ) : null}
    </>
  );
}

function SeriesDialog({ series, onClose }: { readonly series: ManagedSeries; readonly onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState(series.title);
  const [slug, setSlug] = useState(series.slug);
  const [description, setDescription] = useState(series.description ?? "");
  const { isPending, error, run } = useAction();

  async function save() {
    if (await run(() => sendJson("PATCH", `/api/admin/series/${series.id}`, { title, slug, description }))) {
      toast.success("Series saved");
      onClose();
      router.refresh();
    }
  }

  return (
    <Dialog
      title="Edit series"
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="series-form" disabled={isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="series-form"
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="series-title">Title</Label>
          <Input id="series-title" required minLength={2} maxLength={180} value={title} onChange={(event) => setTitle(event.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="series-slug">Address</Label>
          <Input
            id="series-slug"
            required
            minLength={2}
            maxLength={180}
            aria-describedby="series-slug-hint"
            value={slug}
            onChange={(event) => setSlug(slugInput(event.target.value))}
          />
          <p id="series-slug-hint" className="text-xs text-muted-foreground">
            /blog/series/{slug}. Links to the old address stop working when you change it.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="series-description">Description</Label>
          <Textarea
            id="series-description"
            maxLength={500}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <FormError>{error}</FormError>
      </form>
    </Dialog>
  );
}
