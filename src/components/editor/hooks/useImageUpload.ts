"use client";

import { useState } from "react";

import { ApiError, fetchJson } from "@/lib/client/fetch-json";
import { altFromFileName } from "@/lib/media/alt";

export type UploadedImage = { readonly url: string; readonly alt: string };

type UploadResponse = { readonly files?: ReadonlyArray<{ readonly url?: string; readonly alt?: string | null }> };

async function requestUpload(init: RequestInit, fallbackAlt: string): Promise<UploadedImage> {
  const data = await fetchJson<UploadResponse>("/api/uploadthing", { method: "POST", credentials: "include", ...init });
  const uploaded = data.files?.[0];
  if (!uploaded?.url) {
    throw new Error("Upload response missing URL");
  }
  return { url: uploaded.url, alt: uploaded.alt || fallbackAlt };
}

/** Uploads images and keeps the state to show. Results are null when it failed. */
export function useImageUpload() {
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(upload: () => Promise<UploadedImage>): Promise<UploadedImage | null> {
    setIsUploading(true);
    setError(null);
    try {
      return await upload();
    } catch (cause) {
      console.error("Upload failed", cause);
      // The API explains what is wrong with a file; other errors only mean something to a developer.
      setError(cause instanceof ApiError ? `Upload failed. ${cause.message}` : "Upload failed. Check your connection and try again.");
      return null;
    } finally {
      setIsUploading(false);
    }
  }

  return {
    isUploading,
    error,
    upload(file: File) {
      const body = new FormData();
      body.append("file", file);
      return run(() => requestUpload({ body }, altFromFileName(file.name)));
    },
    importUrl(url: string) {
      const init = { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }) };
      return run(() => requestUpload(init, ""));
    },
  };
}
