"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import type { PaletteLink } from "@/components/navigation/PaletteDialog";
import { useTranslator } from "@/i18n/client";

/** Loaded when it is opened for the first time. Most visitors never do. */
const PaletteDialog = dynamic(() => import("@/components/navigation/PaletteDialog"), { ssr: false });

const OPEN_EVENT = "open-command-palette";

type CommandPaletteProps = { readonly links: readonly PaletteLink[] };

/** Opens with Ctrl+K or ⌘K, or through `CommandPaletteTrigger`. */
export function CommandPalette({ links }: CommandPaletteProps) {
  const [isOpen, setIsOpen] = useState(false);
  const close = useCallback(() => setIsOpen(false), []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setIsOpen((current) => !current);
      }
    }
    const open = () => setIsOpen(true);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener(OPEN_EVENT, open);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener(OPEN_EVENT, open);
    };
  }, []);

  return isOpen ? <PaletteDialog links={links} onClose={close} /> : null;
}

/** A link to the search page that opens the palette instead when scripts are running. */
export function CommandPaletteTrigger() {
  const t = useTranslator();
  return (
    <Link
      href={t.href("/search")}
      prefetch={false}
      onClick={(event) => {
        if (!event.metaKey && !event.ctrlKey && !event.shiftKey) {
          event.preventDefault();
          window.dispatchEvent(new CustomEvent(OPEN_EVENT));
        }
      }}
      className="flex h-9 items-center gap-2 rounded-full border border-current/25 px-3 text-sm transition hover:border-current/60 hover:no-underline"
    >
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 fill-none stroke-current" strokeWidth="1.5" strokeLinecap="round">
        <circle cx="7" cy="7" r="4.5" />
        <path d="M10.5 10.5 14 14" />
      </svg>
      <span className="sr-only sm:not-sr-only">{t("search")}</span>
    </Link>
  );
}
