import { renderMdx } from "@/lib/mdx";

type DraftPreviewProps = {
  readonly title: string;
  readonly summary?: string | null;
  readonly contentMdx: string;
};

/** A draft the way readers will see it, with a note that it is one. */
export async function DraftPreview({ title, summary, contentMdx }: DraftPreviewProps) {
  return (
    <article className="prose prose-neutral dark:prose-invert">
      <header className="not-prose mb-8 space-y-3 rounded-lg border border-dashed border-border bg-muted/30 p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Draft preview</p>
        <h1 className="text-4xl font-bold tracking-tight">{title}</h1>
        {summary ? <p className="max-w-2xl text-base text-muted-foreground">{summary}</p> : null}
      </header>
      {await renderMdx(contentMdx)}
    </article>
  );
}
