"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { applyChange, type TextChange, type TextState } from "@/components/editor/lib/text-edit";

/**
 * A textarea that can be edited by commands. Changes go through the browser's own editing command
 * where it exists, so Ctrl+Z undoes them like typed text.
 */
export function useMarkdownField(value: string, onChange: (value: string) => void) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const [selection, setSelection] = useState({ start: 0, end: 0 });

  const trackSelection = useCallback(() => {
    const field = ref.current;
    if (field) {
      setSelection({ start: field.selectionStart, end: field.selectionEnd });
    }
  }, []);

  // The handles on phones change a selection without a key or a mouse button, so nothing else reports it.
  useEffect(() => {
    const handleChange = () => {
      if (document.activeElement === ref.current) {
        trackSelection();
      }
    };
    document.addEventListener("selectionchange", handleChange);
    return () => document.removeEventListener("selectionchange", handleChange);
  }, [trackSelection]);

  /** The field is unmounted while the preview shows; then the last known selection counts. */
  const read = useCallback((): TextState => {
    const field = ref.current;
    return field
      ? { value: field.value, start: field.selectionStart, end: field.selectionEnd }
      : { value, start: Math.min(selection.start, value.length), end: Math.min(selection.end, value.length) };
  }, [selection, value]);

  /** Applies a change. False when the command found nothing to change. */
  const edit = useCallback(
    (command: (state: TextState) => TextChange | null): boolean => {
      const state = read();
      const change = command(state);
      if (!change) {
        return false;
      }
      const next = applyChange(state, change);
      const field = ref.current;
      if (field) {
        field.focus();
        field.setSelectionRange(change.from, change.to);
        const isHandled = document.execCommand?.("insertText", false, change.text) && field.value === next.value;
        if (!isHandled) {
          field.value = next.value;
          onChange(next.value);
        }
        field.setSelectionRange(next.start, next.end);
      } else {
        onChange(next.value);
      }
      setSelection({ start: next.start, end: next.end });
      return true;
    },
    [onChange, read],
  );

  const { start, end } = selection;
  return { ref, trackSelection, edit, selectedText: value.slice(start, end), selectionStart: start, cursor: start };
}

export type MarkdownField = ReturnType<typeof useMarkdownField>;
