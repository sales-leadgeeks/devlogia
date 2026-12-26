"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendJson } from "@/lib/client/fetch-json";
import { canOptimize } from "@/lib/images";

export type MediaLibraryItem = {
  readonly id: string;
  readonly path: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly publicUrl: string;
  readonly alt: string | null;
  readonly unused: boolean;
  readonly width: number | null;
  readonly height: number | null;
};

const message = (error: unknown) => (error instanceof Error ? error.message : "That did not work");

function describe({ mimeType, sizeBytes, width, height }: MediaLibraryItem) {
  const size = sizeBytes >= 1024 * 1024 ? `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
  return [mimeType, width && height ? `${width} × ${height}` : null, size].filter(Boolean).join(" · ");
}

export function MediaLibrary({ media }: { readonly media: readonly MediaLibraryItem[] }) {
  const router = useRouter();
  const [deleted, setDeleted] = useState<MediaLibraryItem | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  async function run(asset: MediaLibraryItem, work: () => Promise<unknown>, done: string) {
    setPendingId(asset.id);
    try {
      await work();
      toast.success(done);
      router.refresh();
    } catch (error) {
      toast.error(message(error));
    } finally {
      setPendingId(null);
    }
  }

  async function copyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(new URL(url, window.location.origin).toString());
      toast.success("Address copied");
    } catch {
      toast.error("Your browser does not allow copying.");
    }
  }

  return (
    <>
      <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {media.map((asset) => {
          const isImage = asset.mimeType.startsWith("image/");
          const name = asset.path.split("/").at(-1) ?? asset.path;
          return (
            <li key={asset.id} className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4">
              {isImage ? (
                <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-muted">
                  <Image
                    src={asset.publicUrl}
                    alt={asset.alt ?? ""}
                    fill
                    sizes="(min-width: 768px) 40vw, 90vw"
                    unoptimized={!canOptimize(asset.publicUrl)}
                    className="object-contain"
                  />
                </div>
              ) : null}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="break-all text-sm font-semibold">{name}</h2>
                  <p className="text-xs text-muted-foreground">{describe(asset)}</p>
                </div>
                {asset.unused ? <Badge variant="warning">Not used</Badge> : null}
              </div>
              {isImage ? (
                <form
                  // A saved text comes back from the server; a new key shows it.
                  key={asset.alt}
                  className="space-y-1.5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const alt = String(new FormData(event.currentTarget).get("alt") ?? "").trim();
                    void run(asset, () => sendJson("PATCH", `/api/admin/media/${asset.id}`, { alt: alt || null }), "Alt text saved");
                  }}
                >
                  <Label htmlFor={`media-alt-${asset.id}`}>Alt text</Label>
                  <div className="flex gap-2">
                    <Input id={`media-alt-${asset.id}`} name="alt" maxLength={256} placeholder="What the image shows" defaultValue={asset.alt ?? ""} />
                    <Button type="submit" variant="outline" disabled={pendingId === asset.id}>
                      Save
                    </Button>
                  </div>
                </form>
              ) : null}
              <div className="mt-auto flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => void copyUrl(asset.publicUrl)}>
                  Copy address
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pendingId === asset.id}
                  aria-label={`Delete ${name}`}
                  onClick={() => setDeleted(asset)}
                >
                  Delete
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {deleted ? (
        <ConfirmDialog
          title="Delete this file?"
          description={
            deleted.unused
              ? "Nothing on the site shows it. It is gone for good."
              : "Something on the site shows this file. Readers will see a gap there. It is gone for good."
          }
          confirmLabel="Delete file"
          isDestructive
          isBusy={pendingId === deleted.id}
          onClose={() => setDeleted(null)}
          onConfirm={() =>
            void run(deleted, () => sendJson("DELETE", `/api/admin/media/${deleted.id}`), "File deleted").then(() => setDeleted(null))
          }
        />
      ) : null}
    </>
  );
}
