"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { ConsoleNavGroup } from "@/lib/admin/navigation";

type AdminNavigationProps = { readonly groups: readonly ConsoleNavGroup[] };

export function AdminNavigation({ groups }: AdminNavigationProps) {
  const pathname = usePathname();
  const isCurrent = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <nav aria-label="Admin sections" className="space-y-6">
      {groups.map(({ label, items }) => (
        <div key={label}>
          <h2 className="px-3 pb-2 text-xs font-medium text-background/70">{label}</h2>
          <ul className="space-y-0.5">
            {items.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={isCurrent(item.href) ? "page" : undefined}
                  className="block rounded-lg px-3 py-2 text-sm font-medium text-background/80 transition hover:bg-background/10 hover:text-background hover:no-underline aria-[current=page]:bg-background aria-[current=page]:text-foreground"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** The navigation on small screens: a button that opens everything the sidebar has. */
export function ConsoleMenu({ children }: { readonly children: ReactNode }) {
  const pathname = usePathname();
  // Remembers where it was opened, so it closes by itself when somebody goes to another page.
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const isOpen = openedAt === pathname;
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenedAt(null);
        button.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  return (
    <div onBlur={(event) => event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && setOpenedAt(null)}>
      <button
        ref={button}
        type="button"
        aria-expanded={isOpen}
        aria-controls="console-menu"
        onClick={() => setOpenedAt(isOpen ? null : pathname)}
        className="flex h-10 items-center gap-2 rounded-lg border border-background/30 px-3 text-sm font-medium"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="size-4 stroke-current"
          strokeWidth="1.75"
          strokeLinecap="round"
        >
          <path d={isOpen ? "M3.5 3.5l9 9m0-9l-9 9" : "M2 4h12M2 8h12M2 12h12"} />
        </svg>
        Menu
      </button>
      {isOpen ? (
        <div
          id="console-menu"
          className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] space-y-6 overflow-y-auto border-t border-background/20 bg-foreground px-4 pb-6 pt-4 shadow-2xl"
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
