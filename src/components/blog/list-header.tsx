import type { ReactNode } from "react";

type ListHeaderProps = { readonly eyebrow: string; readonly title: string; readonly children?: ReactNode };

/** The top of every page that lists posts. */
export function ListHeader({ eyebrow, title, children }: ListHeaderProps) {
  return (
    <header className="space-y-4 border-b border-border/70 pb-8">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-primary">{eyebrow}</p>
      <h1 className="text-balance text-4xl font-semibold tracking-[-0.04em] sm:text-5xl">{title}</h1>
      {children ? <div className="max-w-2xl text-base leading-7 text-muted-foreground">{children}</div> : null}
    </header>
  );
}
