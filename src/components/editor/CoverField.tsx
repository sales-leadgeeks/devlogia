"use client";

import Image from "next/image";
import { useRef, useState } from "react";

import { useImageUpload } from "@/components/editor/hooks/useImageUpload";
import { MediaPicker } from "@/components/editor/MediaPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type CoverFieldProps = { readonly value: string; readonly onChange: (url: string) => void };

const isShowable = (url: string) => /^(https?:\/\/|\/(?!\/))/.test(url);

export function CoverField({ value, onChange }: CoverFieldProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [isUpdated, setIsUpdated] = useState(false);
  const { isUploading, error, upload } = useImageUpload();

  async function uploadCover(file: File) {
    const image = await upload(file);
    if (image) {
      onChange(image.url);
      setIsUpdated(true);
    }
  }

  return (
    <div className="space-y-2">
      <Label htmlFor="coverUrl">Cover image URL</Label>
      {isShowable(value) ? (
        <div className="relative aspect-video overflow-hidden rounded-lg border border-border bg-muted">
          <Image src={value} alt="" fill sizes="24rem" unoptimized className="object-cover" />
        </div>
      ) : null}
      <Input
        id="coverUrl"
        name="coverUrl"
        placeholder="https://"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={isUploading} onClick={() => fileInput.current?.click()}>
          {isUploading ? "Uploading…" : "Upload file"}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setIsPickerOpen(true)}>
          Choose from library
        </Button>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        aria-label="Upload a cover image"
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) {
            void uploadCover(file);
          }
        }}
      />
      <p role="status" className="text-xs text-muted-foreground">
        {isUpdated && !isUploading && !error ? "Cover image updated." : ""}
      </p>
      {error ? (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      {isPickerOpen ? (
        <MediaPicker
          purpose="cover"
          onClose={() => setIsPickerOpen(false)}
          onPick={(image) => {
            setIsPickerOpen(false);
            onChange(image.url);
          }}
        />
      ) : null}
    </div>
  );
}
