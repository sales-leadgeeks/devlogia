"use client";

import { useEffect, useRef, useState } from "react";

import { sendJson } from "@/lib/client/fetch-json";
import type { PresenceState, PresentPerson } from "@/lib/presence";

const EVERY_MS = 15_000;

type Place = { readonly kind: "post" | "page" | "workspace"; readonly id: string };

/**
 * Tells the server that somebody is on this page, and returns who else is. It stops while the tab is
 * in the background, so that people who left it open over night do not count as present.
 */
export function usePresence({ kind, id }: Place, state: PresenceState): readonly PresentPerson[] {
  const [others, setOthers] = useState<readonly PresentPerson[]>([]);
  const latest = useRef(state);
  const report = useRef<() => void>(() => undefined);

  useEffect(() => {
    let isGone = false;
    const body = (now: PresenceState | "gone") => ({ kind, id, state: now });
    const send = () => {
      if (document.visibilityState !== "visible") {
        return;
      }
      sendJson<{ others: PresentPerson[] }>("POST", "/api/presence", body(latest.current)).then(
        (answer) => {
          if (!isGone && Array.isArray(answer.others)) {
            setOthers(answer.others);
          }
        },
        // Only a hint. The editor still notices when two people save.
        () => undefined,
      );
    };
    const sayGoodbye = () => navigator.sendBeacon?.("/api/presence", new Blob([JSON.stringify(body("gone"))], { type: "application/json" }));

    report.current = send;
    send();
    const timer = window.setInterval(send, EVERY_MS);
    document.addEventListener("visibilitychange", send);
    window.addEventListener("pagehide", sayGoodbye);
    return () => {
      isGone = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", send);
      window.removeEventListener("pagehide", sayGoodbye);
      report.current = () => undefined;
      sayGoodbye();
    };
  }, [kind, id]);

  // Others should see at once that somebody started to write.
  useEffect(() => {
    if (latest.current !== state) {
      latest.current = state;
      report.current();
    }
  }, [state]);

  return others;
}
