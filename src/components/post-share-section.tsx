import type { ReactNode } from "react";

import { ShareButtons } from "@/components/share-buttons";
import type { Translator } from "@/i18n/translate";

type PostShareSectionProps = {
  readonly t: Translator;
  readonly url: string;
  readonly title: string;
  /** More things to do with the article, next to the share buttons. */
  readonly children?: ReactNode;
};

export function PostShareSection({ t, url, title, children }: PostShareSectionProps) {
  return (
    <section className="flex flex-wrap items-center gap-3" aria-labelledby="share-post">
      <h2 id="share-post" className="w-full text-xl font-semibold tracking-[-0.025em]">
        {t("post.share")}
      </h2>
      <ShareButtons url={url} title={title} />
      {children}
    </section>
  );
}
