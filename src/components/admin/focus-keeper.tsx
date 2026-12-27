"use client";

import { useEffect } from "react";

const PLACES = "li, fieldset, form, section, ul, ol, table, [role=group], [role=region], main";

/**
 * After a deletion the button that had the focus is gone, and the next Tab would start at the top of
 * the page. This gives the focus to what is nearest and still there: the list or the section, which
 * screen readers then name.
 */
export function FocusKeeper() {
  useEffect(() => {
    const main = document.getElementById("main-content");
    if (!main) {
      return;
    }
    let trail: Element[] = [];
    const remember = (event: FocusEvent) => {
      trail = [];
      for (let element = event.target as Element | null; element && element !== document.body; element = element.parentElement) {
        trail.push(element);
      }
    };
    const observer = new MutationObserver(() => {
      if (trail.length === 0 || trail[0].isConnected || document.activeElement !== document.body) {
        return;
      }
      const place = trail.find((element) => element.isConnected && element.matches(PLACES));
      trail = [];
      if (place instanceof HTMLElement && main.contains(place)) {
        if (!place.hasAttribute("tabindex")) {
          place.tabIndex = -1;
        }
        place.focus({ preventScroll: true });
      }
    });
    document.addEventListener("focusin", remember);
    observer.observe(main, { childList: true, subtree: true });
    return () => {
      document.removeEventListener("focusin", remember);
      observer.disconnect();
    };
  }, []);
  return null;
}
