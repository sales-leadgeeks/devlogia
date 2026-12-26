import type { ReactNode } from "react";

type PageHeaderProps = {
  readonly title: string;
  /** What the page is for, in one sentence. */
  readonly children?: ReactNode;
  /** Buttons or a search field, on the right where there is room. */
  readonly actions?: ReactNode;
};

/** The top of every page of the console. */
export function PageHeader({ title, children, actions }: PageHeaderProps) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0 max-w-2xl space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {children ? <p className="text-sm text-muted-foreground">{children}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
