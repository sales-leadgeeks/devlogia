"use client";

import { useCallback, useRef, useState } from "react";

import { ApiError, fetchJson } from "@/lib/client/fetch-json";

type Preview = { readonly html: string | null; readonly error: string | null; readonly isLoading: boolean };

const CLOSED: Preview = { html: null, error: null, isLoading: false };

/** Renders Markdown on the server, exactly like the public page does. */
export function useEditorPreview() {
  const [preview, setPreview] = useState<Preview>(CLOSED);
  const request = useRef<AbortController | null>(null);

  const close = useCallback(() => {
    request.current?.abort();
    setPreview(CLOSED);
  }, []);

  const open = useCallback(async (content: string) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPreview({ html: null, error: null, isLoading: true });

    try {
      const { html } = await fetchJson<{ html: string }>("/api/mdx/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
        signal: controller.signal,
      });
      setPreview({ html, error: null, isLoading: false });
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      const detail = error instanceof ApiError ? (error.body as { detail?: string } | null)?.detail : null;
      const reason = detail ?? (error instanceof Error ? error.message : "");
      setPreview({ html: null, error: `The preview could not be rendered. ${reason}`, isLoading: false });
    }
  }, []);

  return { ...preview, open, close };
}
