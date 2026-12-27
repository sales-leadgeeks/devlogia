"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { Section } from "@/components/account/Section";
import { useImageUpload } from "@/components/editor/hooks/useImageUpload";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { authorHref } from "@/lib/blog/links";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";
import { slugify, slugInput } from "@/lib/utils";

export type AuthorProfile = {
  readonly slug: string;
  readonly bio: string;
  readonly avatarUrl: string;
  readonly websiteUrl: string;
};

type AuthorSectionProps = { readonly name: string; readonly profile: AuthorProfile };

export function AuthorSection({ name, profile: saved }: AuthorSectionProps) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [profile, setProfile] = useState(saved);
  const { isPending, error, run } = useAction();
  const picture = useImageUpload();
  const update = (changes: Partial<AuthorProfile>) => setProfile((current) => ({ ...current, ...changes }));
  const hasChanges = JSON.stringify(profile) !== JSON.stringify(saved);

  async function save() {
    if (await run(() => sendJson("PATCH", "/api/account", profile))) {
      toast.success("Author page saved");
      router.refresh();
    }
  }

  async function uploadPicture(file: File) {
    const image = await picture.upload(file);
    if (image) {
      update({ avatarUrl: image.url });
    }
  }

  return (
    <Section
      title="Author page"
      description={
        saved.slug && name ? (
          <>
            What readers see about you. Your page is at <Link href={authorHref(saved.slug)}>{authorHref(saved.slug)}</Link> as soon as
            something you wrote is published.
          </>
        ) : (
          "What readers see about you. You get a public page once you have a name, an address and a published post."
        )
      }
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="author-slug">Address of your page</Label>
          <div className="flex gap-2">
            <Input
              id="author-slug"
              maxLength={60}
              placeholder={slugify(name) || "your-name"}
              aria-describedby="author-slug-hint"
              value={profile.slug}
              onChange={(event) => update({ slug: slugInput(event.target.value) })}
            />
            {!profile.slug && slugify(name).length >= 3 ? (
              <Button type="button" variant="outline" onClick={() => update({ slug: slugify(name) })}>
                Use my name
              </Button>
            ) : null}
          </div>
          <p id="author-slug-hint" className="text-xs text-muted-foreground">
            {authorHref(profile.slug || "…")}. Leave it empty to have no public page.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="author-bio">About you</Label>
          <Textarea id="author-bio" maxLength={500} value={profile.bio} onChange={(event) => update({ bio: event.target.value })} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="author-website">Website</Label>
          <Input
            id="author-website"
            type="url"
            maxLength={512}
            placeholder="https://"
            value={profile.websiteUrl}
            onChange={(event) => update({ websiteUrl: event.target.value })}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {profile.avatarUrl ? (
            <Image src={profile.avatarUrl} alt="Your picture" width={56} height={56} unoptimized className="size-14 rounded-full object-cover" />
          ) : null}
          <Button type="button" size="sm" variant="outline" disabled={picture.isUploading} onClick={() => fileInput.current?.click()}>
            {picture.isUploading ? "Uploading…" : profile.avatarUrl ? "Change picture" : "Upload a picture"}
          </Button>
          {profile.avatarUrl ? (
            <Button type="button" size="sm" variant="ghost" onClick={() => update({ avatarUrl: "" })}>
              Remove picture
            </Button>
          ) : null}
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            aria-label="Upload a picture of you"
            className="sr-only"
            tabIndex={-1}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) {
                void uploadPicture(file);
              }
            }}
          />
        </div>
        <FormError>{picture.error ?? error}</FormError>
        <Button type="submit" variant="outline" isBusy={isPending} disabled={!hasChanges}>
          Save author page
        </Button>
      </form>
    </Section>
  );
}
