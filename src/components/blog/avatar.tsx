import Image from "next/image";

import { canOptimize } from "@/lib/images";
import { cn } from "@/lib/utils";

type AvatarProps = { readonly name: string; readonly url: string | null; readonly size: number; readonly className?: string };

/** The picture of a person, or their initial. Always next to the name, so it needs no description. */
export function Avatar({ name, url, size, className }: AvatarProps) {
  const style = { width: size, height: size };
  return url ? (
    <Image
      src={url}
      alt=""
      width={size}
      height={size}
      unoptimized={!canOptimize(url)}
      style={style}
      className={cn("shrink-0 rounded-full bg-muted object-cover", className)}
    />
  ) : (
    <span
      aria-hidden="true"
      style={{ ...style, fontSize: size * 0.42 }}
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-muted font-semibold", className)}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}
