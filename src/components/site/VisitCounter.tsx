"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/** The element that holds the text of an article. */
const ARTICLE_ID = "article-text";

function send(body: object) {
  const text = JSON.stringify(body);
  // A beacon is delivered even when the page closes.
  if (!navigator.sendBeacon?.("/api/visits", new Blob([text], { type: "application/json" }))) {
    void fetch("/api/visits", { method: "POST", headers: { "Content-Type": "application/json" }, body: text, keepalive: true }).catch(() => {});
  }
}

/** How much of the article, or of the page, has been above the lower edge of the window. */
function readDepth() {
  const { top, height } = (document.getElementById(ARTICLE_ID) ?? document.documentElement).getBoundingClientRect();
  return height > 0 ? Math.min(100, Math.max(0, Math.round(((window.innerHeight - top) / height) * 100))) : 0;
}

/** The first page of a visit has a referrer. After that, the visitor comes from this site. */
let isFirstPage = true;

/** Reports a visit without a cookie and without an identity. See `src/lib/statistics/visits.ts`. */
export function VisitCounter() {
  const pathname = usePathname();

  useEffect(() => {
    const id = crypto.randomUUID?.();
    // Only pages with HTTPS, or on localhost, can make one.
    if (!id) {
      return;
    }
    let [depth, visibleMs, visibleSince] = [0, 0, document.visibilityState === "visible" ? performance.now() : null as number | null];
    let reported = "";

    send({ type: "view", id, path: window.location.pathname, referrer: isFirstPage ? document.referrer || null : null });
    isFirstPage = false;

    const measure = () => {
      depth = Math.max(depth, readDepth());
    };
    const report = () => {
      if (visibleSince !== null) {
        visibleMs += performance.now() - visibleSince;
        visibleSince = document.visibilityState === "visible" ? performance.now() : null;
      }
      const seconds = Math.min(3600, Math.round(visibleMs / 1000));
      const next = `${depth}:${seconds}`;
      if (next !== reported) {
        reported = next;
        send({ type: "leave", id, depth, seconds });
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        report();
      } else {
        visibleSince ??= performance.now();
      }
    };

    const timer = setTimeout(measure, 500);
    window.addEventListener("scroll", measure, { passive: true });
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", report);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("scroll", measure);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", report);
      report();
    };
  }, [pathname]);

  return null;
}
