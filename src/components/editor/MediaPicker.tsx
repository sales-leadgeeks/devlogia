"use client";

import Image from "next/image";
import { useCallback, useDeferredValue, useRef, useState } from "react";

import { useImageUpload, type UploadedImage } from "@/components/editor/hooks/useImageUpload";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchJson } from "@/lib/client/fetch-json";
import { useAsyncData } from "@/lib/hooks/use-async-data";

type LibraryImage = {
  readonly id: string;
  readonly publicUrl: string;
  readonly path: string;
  readonly alt: string | null;
  readonly mimeType: string;
};

type MediaPickerProps = {
  /** An image in the text needs a description; a cover sits next to the title that describes it. */
  readonly purpose: "content" | "cover";
  readonly onPick: (image: UploadedImage) => void;
  readonly onClose: () => void;
};

/** Choose an image from the library, upload one, or copy one from another site. */
export function MediaPicker({ purpose, onPick, onClose }: MediaPickerProps) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<UploadedImage | null>(null);
  const [remoteUrl, setRemoteUrl] = useState("");
  const [isAdded, setIsAdded] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const { isUploading, error: uploadError, upload, importUrl } = useImageUpload();

  const search = useDeferredValue(query.trim());
  const load = useCallback(
    async (signal: AbortSignal) => {
      const params = new URLSearchParams({ type: "image", limit: "60", ...(search ? { q: search } : {}) });
      const { media } = await fetchJson<{ media: LibraryImage[] }>(`/api/admin/media?${params}`, { signal });
      return media;
    },
    [search],
  );
  const { data: images, error, isLoading, reload } = useAsyncData(load);

  async function add(image: Promise<UploadedImage | null>) {
    setIsAdded(false);
    const added = await image;
    if (added) {
      setPicked(added);
      setIsAdded(true);
      setRemoteUrl("");
      reload();
    }
  }

  const found = images?.length ?? 0;
  const news = isUploading
    ? "Uploading…"
    : isAdded
      ? "The image is in your library now, and it is chosen."
      : search && !isLoading && !error
        ? found === 0
          ? "No image matches your search."
          : `${found} ${found === 1 ? "image" : "images"} found`
        : "";

  return (
    <Dialog
      size="lg"
      title={purpose === "cover" ? "Choose a cover image" : "Insert an image"}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!picked} onClick={() => picked && onPick(picked)}>
            {purpose === "cover" ? "Use as cover" : "Insert image"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-2">
            <Label htmlFor="picker-search">Search your library</Label>
            <Input
              id="picker-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Description or file name"
            />
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            aria-label="Upload an image"
            className="sr-only"
            tabIndex={-1}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) {
                void add(upload(file));
              }
            }}
          />
          <Button type="button" variant="outline" isBusy={isUploading} onClick={() => fileInput.current?.click()}>
            {isUploading ? "Uploading…" : "Upload"}
          </Button>
        </div>
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            void add(importUrl(remoteUrl));
          }}
        >
          <div className="flex-1 space-y-2">
            <Label htmlFor="picker-url">Or copy an image from a URL</Label>
            <Input
              id="picker-url"
              type="url"
              value={remoteUrl}
              onChange={(event) => setRemoteUrl(event.target.value)}
              placeholder="https://"
            />
          </div>
          <Button type="submit" variant="outline" isBusy={isUploading} disabled={!remoteUrl.trim()}>
            Copy
          </Button>
        </form>
        {uploadError ? (
          <p role="alert" className="text-sm text-destructive">
            {uploadError}
          </p>
        ) : null}

        {picked && purpose === "content" ? (
          <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3">
            <Label htmlFor="picker-alt">Describe the image for people who cannot see it</Label>
            <Input
              id="picker-alt"
              value={picked.alt}
              maxLength={256}
              onChange={(event) => setPicked({ ...picked, alt: event.target.value })}
              placeholder="A diagram of the build steps, from commit to deploy"
            />
          </div>
        ) : null}

        <p role="status" className="sr-only">
          {news}
        </p>
        <div aria-busy={isLoading}>
          {error ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
              <p>{error}</p>
              <Button type="button" size="sm" variant="outline" onClick={reload}>
                Try again
              </Button>
            </div>
          ) : images?.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-6 text-center text-muted-foreground">
              {search ? "No image matches your search." : "No images yet. Upload the first one."}
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(images ?? []).map((image) => (
                <li key={image.id}>
                  <button
                    type="button"
                    aria-pressed={picked?.url === image.publicUrl}
                    onClick={() => setPicked({ url: image.publicUrl, alt: image.alt ?? "" })}
                    className="block w-full overflow-hidden rounded-lg border border-border text-left transition hover:border-foreground/60 aria-pressed:border-primary aria-pressed:ring-2 aria-pressed:ring-primary"
                  >
                    <span className="relative block aspect-video w-full bg-muted">
                      <Image src={image.publicUrl} alt="" fill sizes="12rem" unoptimized className="object-cover" />
                    </span>
                    <span className="block truncate px-2 py-1.5 text-xs">{image.alt || image.path.split("/").at(-1)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Dialog>
  );
}
