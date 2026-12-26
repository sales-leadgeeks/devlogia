import type { ReactNode } from "react";

import { ShareButtons } from "@/components/share-buttons";

type PostShareSectionProps = {
  readonly url: string;
  readonly title: string;
  /** More things to do with the article, next to the share buttons. */
  readonly children?: ReactNode;
};

export function PostShareSection({ url, title, children }: PostShareSectionProps) {
  return (
    <section className="flex flex-wrap items-center gap-3" aria-labelledby="share-post">
      <h2 id="share-post" className="w-full text-xl font-semibold tracking-[-0.025em]">
        Share or save this article
      </h2>
      <ShareButtons url={url} title={title} />
      {children}
    </section>
  );
}
