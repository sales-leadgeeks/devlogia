"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { LanguageSwitch } from "@/components/layout/LanguageSwitch";
import type { NavLink } from "@/components/layout/SiteHeader";
import { useTranslator } from "@/i18n/client";

export function MobileNav({ links }: { readonly links: readonly NavLink[] }) {
  const t = useTranslator();
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = () => setIsOpen(false);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  return (
    <div className="md:hidden" onBlur={(event) => event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && close()}>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={isOpen}
        aria-controls="mobile-menu"
        aria-label={t(isOpen ? "nav.close" : "nav.open")}
        onClick={() => setIsOpen((current) => !current)}
        className="grid size-10 place-items-center rounded-full border border-border/60 bg-card/70 transition hover:bg-muted"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 fill-none stroke-current" strokeWidth="2" strokeLinecap="round">
          <path d={isOpen ? "M6 18 18 6M6 6l12 12" : "M4 7h16M4 12h16M4 17h16"} />
        </svg>
      </button>
      {isOpen ? (
        <div
          id="mobile-menu"
          className="absolute inset-x-0 top-full max-h-[calc(100dvh-100%)] overflow-y-auto border-b border-border/60 bg-background px-4 pb-6 pt-3 shadow-lg sm:px-6"
        >
          <nav aria-label={t("nav.main")}>
            <ul className="flex flex-col gap-1">
              {links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    onClick={close}
                    className="block rounded-xl px-3 py-3 text-base font-medium transition hover:bg-muted hover:no-underline"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <LanguageSwitch className="mt-4 flex px-3" />
        </div>
      ) : null}
    </div>
  );
}
