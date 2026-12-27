import Image from "next/image";

import { EditorialCover } from "@/components/blog/editorial-cover";
import type { Cover } from "@/lib/blog/queries";
import { canOptimize } from "@/lib/images";
import { cn } from "@/lib/utils";

type CoverImageProps = {
  readonly cover: Cover | null;
  readonly title: string;
  readonly eyebrow?: string;
  /** How wide it is shown, so that the browser loads the smallest file that is good enough. */
  readonly sizes: string;
  /** For the one image at the top of a page. All others load when they come into view. */
  readonly isPriority?: boolean;
  readonly isCompact?: boolean;
  readonly className?: string;
};

/**
 * The picture of a post, or a generated one. The alternative text is empty on purpose: the title
 * always stands next to it, and reading it twice helps nobody.
 */
export function CoverImage({ cover, title, eyebrow, sizes, isPriority, isCompact, className }: CoverImageProps) {
  if (!cover) {
    return <EditorialCover title={title} eyebrow={eyebrow} compact={isCompact} className={className} />;
  }
  return (
    <div className={cn("relative aspect-video w-full overflow-hidden rounded-2xl bg-muted", className)}>
      <Image
        src={cover.url}
        alt=""
        fill
        sizes={sizes}
        preload={isPriority}
        fetchPriority={isPriority ? "high" : undefined}
        unoptimized={!canOptimize(cover.url)}
        placeholder={cover.blurDataUrl ? "blur" : "empty"}
        blurDataURL={cover.blurDataUrl ?? undefined}
        className="object-cover"
      />
    </div>
  );
}
