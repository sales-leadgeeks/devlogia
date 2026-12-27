"use client";

import { useEffect, useState } from "react";

import { usePresence } from "@/lib/hooks/use-presence";

type PresenceNoticeProps = { readonly kind: "post" | "page"; readonly id: string; readonly isEditing: boolean };

const list = new Intl.ListFormat("en");

/** Between two sentences everything is saved, but the person is still writing. */
const STILL_WRITING_MS = 60_000;

function useStillWriting(isWriting: boolean) {
  const [isRecent, setIsRecent] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setIsRecent(isWriting), isWriting ? 0 : STILL_WRITING_MS);
    return () => window.clearTimeout(timer);
  }, [isWriting]);
  return isWriting || isRecent;
}

/** Says who else has this open, before two people write the same thing. */
export function PresenceNotice({ kind, id, isEditing }: PresenceNoticeProps) {
  const others = usePresence({ kind, id }, useStillWriting(isEditing) ? "editing" : "viewing");
  const writing = others.filter(({ state }) => state === "editing").map(({ name }) => name);
  const viewing = others.filter(({ state }) => state === "viewing").map(({ name }) => name);

  return (
    <div role="status">
      {writing.length > 0 ? (
        <p className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm">
          <span className="font-medium">{list.format(writing)}</span> {writing.length === 1 ? "is" : "are"} changing this right now. Talk to each other before you save. If
          you both save, the second one is asked which version to keep.
        </p>
      ) : viewing.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          {list.format(viewing)} {viewing.length === 1 ? "has" : "have"} this open, too.
        </p>
      ) : null}
    </div>
  );
}
