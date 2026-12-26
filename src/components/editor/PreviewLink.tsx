"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LocalTime } from "@/components/ui/local-time";
import { fetchJson } from "@/lib/client/fetch-json";
import type { ContentKind } from "@/lib/cms/lifecycle";

type PreviewLinkProps = { readonly kind: ContentKind; readonly id: string };

/** Creates a link that shows the saved draft to people without an account, for a short time. */
export function PreviewLink({ kind, id }: PreviewLinkProps) {
  const [link, setLink] = useState<{ readonly url: string; readonly expiresAt: string } | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  async function create() {
    setIsLoading(true);
    try {
      const { previewUrl, expiresAt } = await fetchJson<{ previewUrl: string; expiresAt: string }>(
        `/api/admin/${kind}s/${id}/preview-token`,
        { method: "POST", credentials: "include" },
      );
      setLink({ url: new URL(previewUrl, window.location.origin).toString(), expiresAt });
    } catch (error) {
      toast.error("Could not create a preview link", { description: error instanceof Error ? error.message : undefined });
    } finally {
      setIsLoading(false);
    }
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      toast.error("Copying is blocked in this browser. Select the link and copy it by hand.");
    }
  }

  return (
    <>
      <Button type="button" variant="outline" disabled={isLoading} onClick={() => void create()}>
        Share draft preview
      </Button>
      {link ? (
        <Dialog
          title="Draft preview link"
          description={
            <>
              Anyone with this link can read the saved draft until <LocalTime value={link.expiresAt} />.
            </>
          }
          onClose={() => setLink(null)}
          footer={
            <>
              <a className={buttonVariants({ variant: "outline" })} href={link.url} target="_blank" rel="noreferrer">
                Open preview
              </a>
              <Button type="button" onClick={() => void copy(link.url)}>
                Copy link
              </Button>
            </>
          }
        >
          <div className="space-y-2">
            <Label htmlFor="preview-url">Link</Label>
            <Input id="preview-url" readOnly value={link.url} onFocus={(event) => event.target.select()} />
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
