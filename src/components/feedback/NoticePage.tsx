import type { ReactNode } from "react";

type NoticePageProps = {
  /** Short and factual: "404", "Error". */
  readonly code: string;
  readonly title: string;
  readonly children: ReactNode;
  /** What somebody can do now, the most useful thing first. */
  readonly actions: ReactNode;
};

/** The shared look of "not found" and "something went wrong". Works inside any layout. */
export function NoticePage({ code, title, children, actions }: NoticePageProps) {
  return (
    <div className="mx-auto flex min-h-[50dvh] w-full max-w-2xl flex-col justify-center gap-6 px-4 py-16">
      <p className="font-mono text-sm text-muted-foreground">{code}</p>
      <h1 className="text-balance text-4xl font-semibold tracking-[-0.04em] sm:text-5xl">{title}</h1>
      <div className="max-w-prose space-y-3 text-base leading-7 text-muted-foreground">{children}</div>
      <div className="flex flex-wrap items-center gap-3">{actions}</div>
    </div>
  );
}
