"use client";

import { ShareButtons } from "@/components/share-buttons";

type PostShareSectionProps = {
  url: string;
  title: string;
};

export function PostShareSection({ url, title }: PostShareSectionProps) {
  return (
    <section className="not-prose grid gap-5 sm:grid-cols-[1fr_auto] sm:items-end" aria-labelledby="share-post">
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary">
          Pass it forward
        </p>
        <h2
          id="share-post"
          className="text-xl font-semibold tracking-[-0.025em]"
        >
          Share this post
        </h2>
        <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
          Help another builder discover an idea that could improve their work.
        </p>
      </div>
      <div>
        <ShareButtons url={url} title={title} />
      </div>
    </section>
  );
}
