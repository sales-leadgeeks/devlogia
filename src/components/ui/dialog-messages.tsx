"use client";

import { useState } from "react";
import { toast, useSonner } from "sonner";

import { cn } from "@/lib/utils";

/**
 * Repeats the messages that appear while a dialog is open. The normal ones are outside of it, where
 * they are behind the backdrop, and where they do not exist for screen readers.
 */
export function DialogMessages() {
  const { toasts } = useSonner();
  // `useSonner` starts with an empty list and fills it later.
  const [earlier] = useState(() => new Set(toast.getToasts().map(({ id }) => id)));
  const messages = toasts.filter(({ id }) => !earlier.has(id));
  return (
    // Always there, because screen readers only announce changes in a region they know.
    <div role="status" className={cn("text-sm", messages.length > 0 && "space-y-1 border-t border-border bg-muted/60 px-5 py-3")}>
      {messages.map(({ id, title, description, type }) => (
        <p key={id} className={type === "error" ? "text-destructive" : undefined}>
          {typeof title === "function" ? title() : title}
          {description ? <> {typeof description === "function" ? description() : description}</> : null}
        </p>
      ))}
    </div>
  );
}
