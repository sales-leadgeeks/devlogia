"use client";

import type { ImportSource } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { FormError } from "@/components/account/AuthCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchJson, sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

const SOURCES: ReadonlyArray<{ value: ImportSource; label: string; accept: string; hint: string }> = [
  { value: "WORDPRESS", label: "WordPress", accept: ".xml", hint: "In WordPress: Tools, Export, All content. Upload the XML file." },
  { value: "GHOST", label: "Ghost", accept: ".json", hint: "In Ghost: Settings, Import/Export, Export. Upload the JSON file." },
  {
    value: "MARKDOWN",
    label: "Markdown files",
    accept: ".zip,.md,.mdx,.markdown",
    hint: "One file, or a ZIP archive with a folder of files and pictures. Exports of Devlogia, Hugo, Jekyll, Astro and similar tools work.",
  },
];

export function ImportUpload() {
  const router = useRouter();
  const [source, setSource] = useState<ImportSource>("WORDPRESS");
  const [progress, setProgress] = useState<number | null>(null);
  const { isPending, error, run } = useAction();
  const { accept, hint } = SOURCES.find(({ value }) => value === source)!;

  async function upload(file: File, siteUrl: string | null) {
    const { id, partBytes } = await sendJson<{ id: string; partBytes: number }>("POST", "/api/admin/imports", {
      source,
      fileName: file.name,
      sizeBytes: file.size,
      siteUrl,
    });
    const parts = Math.ceil(file.size / partBytes);
    for (let index = 0; index < parts; index += 1) {
      await fetchJson(`/api/admin/imports/${id}/parts/${index}`, { method: "PUT", body: file.slice(index * partBytes, (index + 1) * partBytes) });
      setProgress((index + 1) / parts);
    }
    await sendJson("POST", `/api/admin/imports/${id}`, { action: "read" });
    return id;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const [file, siteUrl] = [form.get("file"), String(form.get("siteUrl") ?? "").trim()];
    if (!(file instanceof File)) {
      return;
    }
    setProgress(0);
    const id = await run(() => upload(file, siteUrl || null));
    if (id) {
      router.push(`/admin/import/${id}`);
    } else {
      setProgress(null);
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-5">
      <fieldset disabled={isPending} className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Where do your texts come from?</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {SOURCES.map(({ value, label }) => (
            <label
              key={value}
              className="flex cursor-pointer items-center gap-2 rounded-lg border border-border p-3 text-sm font-medium has-checked:border-primary has-checked:bg-primary/5"
            >
              <input type="radio" name="source" value={value} checked={source === value} onChange={() => setSource(value)} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="space-y-2">
        <Label htmlFor="import-file">File</Label>
        <Input key={source} id="import-file" name="file" type="file" required accept={accept} disabled={isPending} aria-describedby="import-hint" />
        <p id="import-hint" className="text-xs leading-5 text-muted-foreground">
          {hint}
        </p>
      </div>
      {source === "GHOST" ? (
        <div className="space-y-2">
          <Label htmlFor="import-site">Address of the old site</Label>
          <Input id="import-site" name="siteUrl" type="url" placeholder="https://blog.example.com" disabled={isPending} aria-describedby="import-site-hint" />
          <p id="import-site-hint" className="text-xs leading-5 text-muted-foreground">
            Ghost leaves it out of the file. Without it, pictures cannot be copied.
          </p>
        </div>
      ) : null}
      <FormError>{error}</FormError>
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" disabled={isPending}>
          {isPending ? "Reading…" : "Upload and check"}
        </Button>
        {progress === null ? null : (
          <progress aria-label="Upload" max={1} value={progress} className="h-2 w-40 accent-primary" />
        )}
      </div>
    </form>
  );
}
