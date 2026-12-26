"use client";

import { useEffect, useState } from "react";

import type { Heading } from "@/lib/mdx";
import { cn } from "@/lib/utils";

type TableOfContentsProps = { readonly headings: readonly Heading[] };

function useActiveHeading(headings: readonly Heading[]) {
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((entry) => entry.isIntersecting);
        if (visible) {
          setActiveId(visible.target.id);
        }
      },
      { rootMargin: "0px 0px -60% 0px" },
    );
    for (const { id } of headings) {
      const heading = document.getElementById(id);
      if (heading) {
        observer.observe(heading);
      }
    }
    return () => observer.disconnect();
  }, [headings]);

  return activeId;
}

export function TableOfContents({ headings }: TableOfContentsProps) {
  const activeId = useActiveHeading(headings);
  return (
    <ul className="space-y-2.5 text-sm">
      {headings.map(({ id, text, level }) => (
        <li key={id} className={cn(level === 3 && "pl-3")}>
          <a
            href={`#${id}`}
            aria-current={activeId === id ? "location" : undefined}
            className={cn(
              "block hover:text-foreground hover:no-underline",
              activeId === id ? "font-semibold text-foreground" : "text-muted-foreground",
            )}
          >
            {text}
          </a>
        </li>
      ))}
    </ul>
  );
}
