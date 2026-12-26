import { type ChangeEvent, useRef, useState } from "react";

import type { UploadState } from "@/components/editor/types";
import { ApiError, fetchJson } from "@/lib/client/fetch-json";

export type UploadedImage = {
  readonly url: string;
  readonly alt: string;
};

type UploadResponse = {
  files?: ReadonlyArray<{ url?: string; alt?: string | null }>;
};

function altFromFileName(name: string) {
  return (
    name
      .replace(/\.[^/.]+$/, "")
      .replace(/[-_]+/g, " ")
      .trim() || "Image"
  );
}

async function requestUpload(init: RequestInit, fallbackAlt: string): Promise<UploadedImage> {
  const data = await fetchJson<UploadResponse>("/api/uploadthing", {
    method: "POST",
    credentials: "include",
    ...init,
  });
  const uploaded = data.files?.[0];

  if (!uploaded?.url) {
    throw new Error("Upload response missing URL");
  }

  return { url: uploaded.url, alt: uploaded.alt || fallbackAlt };
}

export function useEditorUpload({ onUploaded }: { onUploaded: (image: UploadedImage) => void }) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadState, setUploadState] = useState<UploadState>("idle");
  const [uploadMessage, setUploadMessage] = useState<string | null>(null);

  function openFileDialog() {
    fileInputRef.current?.click();
  }

  function fail(message: string) {
    setUploadState("error");
    setUploadMessage(message);
  }

  async function run(upload: () => Promise<UploadedImage>, messages: { success: string; failure: string }) {
    setUploadState("uploading");
    setUploadMessage(null);

    try {
      onUploaded(await upload());
      setUploadState("success");
      setUploadMessage(messages.success);
    } catch (error) {
      console.error("Upload failed", error);
      // The API explains what is wrong with a file; other errors only mean something to a developer.
      fail(error instanceof ApiError ? `${messages.failure} ${error.message}` : messages.failure);
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) {
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      fail("Tidak dapat mengunggah saat offline.");
      return;
    }

    const body = new FormData();
    body.append("file", file);
    await run(() => requestUpload({ body }, altFromFileName(file.name)), {
      success: "Gambar diunggah. Cover diperbarui dan markdown disisipkan.",
      failure: "Gagal mengunggah media.",
    });
  }

  async function handleUrlImport(imageUrl: string) {
    if (!/^https?:\/\//.test(imageUrl)) {
      fail("Masukkan URL gambar yang valid (http/https).");
      return;
    }

    const init = { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: imageUrl }) };
    await run(() => requestUpload(init, "Imported image"), {
      success: "Gambar dari URL berhasil diimpor dan disimpan.",
      failure: "Gagal mengimpor gambar dari URL.",
    });
  }

  return { fileInputRef, uploadState, uploadMessage, openFileDialog, handleFileChange, handleUrlImport };
}
