"use client";

import type { EditorPost } from "@/components/editor/types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type SeoFieldsProps = {
  readonly post: EditorPost;
  readonly onChange: (fields: Partial<EditorPost>) => void;
};

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** Roughly what a search engine shows. */
function SearchPreview({ post }: { readonly post: EditorPost }) {
  const title = post.seoTitle.trim() || post.title.trim() || "Title";
  const description = post.seoDescription.trim() || post.summary.trim() || "The description or summary appears here.";

  return (
    <figure className="space-y-1 rounded-lg border border-border bg-background p-3">
      <figcaption className="text-xs text-muted-foreground">Search result preview</figcaption>
      <p className="truncate text-xs text-muted-foreground">/blog/{post.slug || "address"}</p>
      <p className="text-base leading-5 text-blue-800 dark:text-blue-300">{cut(title, 60)}</p>
      <p className="text-xs leading-5">{cut(description, 160)}</p>
    </figure>
  );
}

function Length({ value, max }: { readonly value: string; readonly max: number }) {
  const isLong = value.length > max;
  return (
    <span className={isLong ? "text-xs text-amber-800 dark:text-amber-300" : "text-xs text-muted-foreground"}>
      {value.length} / {max}
      {isLong ? ", may be cut" : ""}
    </span>
  );
}

export function SeoFields({ post, onChange }: SeoFieldsProps) {
  return (
    <details className="rounded-xl border border-border bg-muted/20 p-4">
      <summary className="cursor-pointer text-sm font-semibold">Search and sharing</summary>
      <div className="mt-4 space-y-4">
        <SearchPreview post={post} />
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="seoTitle">SEO title</Label>
            <Length value={post.seoTitle || post.title} max={60} />
          </div>
          <Input
            id="seoTitle"
            name="seoTitle"
            maxLength={180}
            placeholder={post.title || "Same as the title"}
            value={post.seoTitle}
            onChange={(event) => onChange({ seoTitle: event.target.value })}
          />
        </div>
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="seoDescription">SEO description</Label>
            <Length value={post.seoDescription || post.summary} max={160} />
          </div>
          <Textarea
            id="seoDescription"
            name="seoDescription"
            maxLength={500}
            placeholder={post.summary || "Same as the summary"}
            value={post.seoDescription}
            onChange={(event) => onChange({ seoDescription: event.target.value })}
            className="min-h-20"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="canonicalUrl">Canonical URL</Label>
          <Input
            id="canonicalUrl"
            name="canonicalUrl"
            placeholder="Only if it was first published elsewhere"
            value={post.canonicalUrl}
            onChange={(event) => onChange({ canonicalUrl: event.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="ogImageUrl">Social image URL</Label>
          <Input
            id="ogImageUrl"
            name="ogImageUrl"
            placeholder="Same as the cover image"
            value={post.ogImageUrl}
            onChange={(event) => onChange({ ogImageUrl: event.target.value })}
          />
        </div>
      </div>
    </details>
  );
}
