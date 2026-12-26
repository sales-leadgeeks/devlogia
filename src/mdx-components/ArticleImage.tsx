import Image from "next/image";
import type { ComponentPropsWithoutRef } from "react";

import type { Cover } from "@/lib/blog/queries";
import { canOptimize } from "@/lib/images";

/** Pictures inside an article. With the size known, the text does not jump when they arrive. */
export function createArticleImage(images: ReadonlyArray<Cover>) {
  const known = new Map(images.map((image) => [image.url, image]));

  return function ArticleImage({ src, alt = "", title }: ComponentPropsWithoutRef<"img">) {
    if (typeof src !== "string" || !src) {
      return null;
    }
    const image = known.get(src);
    const hasSize = Boolean(image?.width && image.height);
    return (
      <Image
        src={src}
        alt={alt}
        title={title}
        width={image?.width ?? 0}
        height={image?.height ?? 0}
        sizes="(min-width: 1024px) 47rem, 100vw"
        unoptimized={!hasSize || !canOptimize(src)}
        placeholder={image?.blurDataUrl ? "blur" : "empty"}
        blurDataURL={image?.blurDataUrl ?? undefined}
        className="h-auto w-full rounded-xl"
      />
    );
  };
}
