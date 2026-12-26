import type { ComponentPropsWithoutRef } from "react";

import { cn } from "@/lib/utils";

const DIRECTIONS = { up: "reveal-up", down: "reveal-down", left: "reveal-left", right: "reveal-right", none: "" } as const;

type ScrollRevealProps = ComponentPropsWithoutRef<"div"> & {
  readonly direction?: keyof typeof DIRECTIONS;
};

/**
 * Lets something fade in while it scrolls into view. Pure CSS (`globals.css`): it needs no script,
 * and where the browser does not support it or the reader prefers less motion, everything is simply
 * visible.
 */
export function ScrollReveal({ direction = "up", className, ...props }: ScrollRevealProps) {
  return <div className={cn("reveal", DIRECTIONS[direction], className)} {...props} />;
}
