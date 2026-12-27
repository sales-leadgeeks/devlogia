"use client";

import { useEffect } from "react";

const ITEMS = "li, article, tr";
const PLACES = "li, article, fieldset, form, section, details, ul, ol, table, [role=group], [role=region], main";

/** An element on the way from the focus to the page, with its neighbours at that time, the nearest first. */
type Step = { readonly element: Element; readonly neighbours: readonly Element[] };

function readTrail(target: Element | null): Step[] {
  const trail: Step[] = [];
  for (let element = target; element && element !== document.body; element = element.parentElement) {
    const neighbours: Element[] = [];
    if (element.matches(ITEMS)) {
      for (let next = element.nextElementSibling; next; next = next.nextElementSibling) {
        neighbours.push(next);
      }
      for (let previous = element.previousElementSibling; previous; previous = previous.previousElementSibling) {
        neighbours.push(previous);
      }
    }
    trail.push({ element, neighbours });
  }
  return trail;
}

/** Where to go on after `trail[0]` was removed. */
function findPlace(trail: readonly Step[], isSamePage: boolean) {
  const kept = trail.findIndex(({ element }) => element.isConnected);
  const removed = trail[kept - 1];
  const neighbour = removed?.neighbours.find((element) => element.isConnected && element.matches(ITEMS));
  if (neighbour) {
    return neighbour;
  }
  const place = trail.slice(kept).find(({ element }) => element.matches(PLACES))?.element;
  if (place?.matches("details")) {
    return place.querySelector("summary") ?? place;
  }
  // The browser remembers where the button was. Going to the start of the same page would lose that.
  return place?.matches("main") && isSamePage ? null : place;
}

/**
 * After a deletion or a decision the button that had the focus is gone, and screen readers say nothing.
 * This moves the focus to the next entry of the list, so that somebody can work through a long one.
 * Without one it goes to what is nearest and still there. After a change of the page it is the content.
 */
export function FocusKeeper() {
  useEffect(() => {
    const main = document.getElementById("main-content");
    if (!main) {
      return;
    }
    let trail: Step[] = [];
    let path = window.location.pathname;
    const remember = (event: FocusEvent) => {
      trail = readTrail(event.target as Element | null);
      path = window.location.pathname;
    };
    const observer = new MutationObserver(() => {
      if (trail.length === 0 || trail[0].element.isConnected || document.activeElement !== document.body) {
        return;
      }
      const place = findPlace(trail, path === window.location.pathname);
      trail = [];
      if (place instanceof HTMLElement && main.contains(place)) {
        if (place.tabIndex < 0 && !place.hasAttribute("tabindex")) {
          place.tabIndex = -1;
        }
        place.focus({ preventScroll: place === main });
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
