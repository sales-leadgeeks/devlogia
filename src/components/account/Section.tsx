import type { ReactNode } from "react";

type SectionProps = { readonly id?: string; readonly title: string; readonly description: ReactNode; readonly children: ReactNode };

/** One topic of the account page: what it is on the left, the controls on the right. */
export function Section({ id, title, description, children }: SectionProps) {
  return (
    <section id={id} className="grid scroll-mt-24 gap-4 border-t border-border py-8 first:border-t-0 first:pt-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-10">
      <div className="space-y-1">
        <h2 className="text-base font-semibold">{title}</h2>
        <div className="text-sm text-muted-foreground">{description}</div>
      </div>
      <div className="min-w-0 max-w-xl space-y-4">{children}</div>
    </section>
  );
}
