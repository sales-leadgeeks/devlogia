"use client";

import { useEffect, useRef, type ReactNode } from "react";

import { cn } from "@/lib/utils";

/** Takes the place of a form that was sent. It gets the focus the form had, so that it is read out. */
export function ResultMessage({ children, className }: { readonly children: ReactNode; readonly className?: string }) {
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => element.current?.focus(), []);
  return (
    <div ref={element} role="status" tabIndex={-1} className={cn("outline-none", className)}>
      {children}
    </div>
  );
}
