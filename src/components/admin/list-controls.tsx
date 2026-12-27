import Link from "next/link";
import type { ReactNode } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Tab = { readonly href: string; readonly label: string; readonly count?: number; readonly isCurrent: boolean };

export function FilterTabs({ tabs, label = "Filter by status" }: { readonly tabs: readonly Tab[]; readonly label?: string }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.isCurrent ? "page" : undefined}
          className="rounded-full border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:text-foreground hover:no-underline aria-[current=page]:border-foreground aria-[current=page]:bg-foreground aria-[current=page]:text-background"
        >
          {tab.label}
          {tab.count === undefined ? null : ` (${tab.count})`}
        </Link>
      ))}
    </nav>
  );
}

type ListSearchProps = {
  readonly label: string;
  readonly placeholder: string;
  readonly query: string;
  /** Filters that stay as they are. */
  readonly keep?: Readonly<Record<string, string | null>>;
};

export function ListSearch({ label, placeholder, query, keep = {} }: ListSearchProps) {
  return (
    <form role="search" className="flex w-full gap-2 sm:w-auto">
      {Object.entries(keep).map(([name, value]) => (value ? <input key={name} type="hidden" name={name} value={value} /> : null))}
      <Input name="q" type="search" defaultValue={query} aria-label={label} placeholder={placeholder} maxLength={200} className="sm:w-64" />
      <Button type="submit" variant="outline">
        Search
      </Button>
    </form>
  );
}

type CursorNavProps = {
  readonly cursor: string | null;
  readonly nextCursor: string | null;
  readonly href: (filters: Record<string, string>) => string;
};

/** The browser goes back; this goes on, and to the start. */
export function CursorNav({ cursor, nextCursor, href }: CursorNavProps) {
  if (!cursor && !nextCursor) {
    return null;
  }
  const style = buttonVariants({ variant: "outline", size: "sm" });
  return (
    <nav aria-label="Pagination" className="flex justify-between">
      {cursor ? (
        <Link href={href({})} className={style}>
          Newest
        </Link>
      ) : (
        <span />
      )}
      {nextCursor ? (
        <Link href={href({ cursor: nextCursor })} className={style}>
          Older
        </Link>
      ) : null}
    </nav>
  );
}

export function EmptyList({ children }: { readonly children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-border p-10 text-center text-muted-foreground">{children}</p>;
}
