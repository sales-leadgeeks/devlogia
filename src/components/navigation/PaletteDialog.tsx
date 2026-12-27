"use client";

import { useRouter } from "next/navigation";
import { useId, useMemo, useState, type KeyboardEvent } from "react";

import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useTranslator } from "@/i18n/client";
import { postHref } from "@/lib/blog/links";
import { fetchJson } from "@/lib/client/fetch-json";
import { useAsyncData } from "@/lib/hooks/use-async-data";
import type { SearchResult } from "@/lib/search/posts";
import { cn } from "@/lib/utils";

export type PaletteLink = { readonly href: string; readonly label: string };

type Option = PaletteLink & { readonly id: string; readonly detail?: string | null };

type PaletteDialogProps = { readonly links: readonly PaletteLink[]; readonly onClose: () => void };

const SEARCH_DELAY_MS = 200;
const MAX_RESULTS = 8;

/** Long lists scroll, and the arrow keys must not leave the visible part. */
const showActive = (element: HTMLElement | null) => element?.scrollIntoView?.({ block: "nearest" });

const matches = (label: string, query: string) => label.toLowerCase().includes(query.toLowerCase());

export default function PaletteDialog({ links, onClose }: PaletteDialogProps) {
  const router = useRouter();
  const t = useTranslator();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const trimmed = query.trim();

  const search = useMemo(() => {
    if (!trimmed) {
      return null;
    }
    return async (signal: AbortSignal) => {
      await new Promise((resolve) => setTimeout(resolve, SEARCH_DELAY_MS));
      signal.throwIfAborted();
      const params = new URLSearchParams({ q: trimmed, limit: String(MAX_RESULTS), locale: t.locale });
      return fetchJson<SearchResult>(`/api/posts/search?${params}`, { signal });
    };
  }, [trimmed, t.locale]);
  const { data, error, isLoading } = useAsyncData(search);

  const options: Option[] = [
    ...links.filter(({ label }) => matches(label, trimmed)).map((link) => ({ ...link, id: link.href })),
    ...(trimmed && data
      ? data.results.map((post) => ({ id: post.id, href: t.href(postHref(post.slug)), label: post.title, detail: post.summary }))
      : []),
    ...(trimmed
      ? [{ id: "all", href: `${t.href("/search")}?${new URLSearchParams({ q: trimmed })}`, label: t("palette.all", { query: trimmed }) }]
      : []),
  ];
  const active = options[Math.min(selected, options.length - 1)];

  function open(option: Option | undefined) {
    if (option) {
      onClose();
      router.push(option.href);
    }
  }

  function handleKeyDown(event: KeyboardEvent) {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step !== 0 && options.length > 0) {
      event.preventDefault();
      setSelected((current) => (Math.min(current, options.length - 1) + step + options.length) % options.length);
    } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      open(active);
    }
  }

  return (
    <Dialog title={t("palette.title")} onClose={onClose} className="mt-[12dvh]">
      <div className="space-y-3">
        <Input
          role="combobox"
          aria-label={t("palette.input")}
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={active ? `${listId}-${active.id}` : undefined}
          autoComplete="off"
          placeholder={t("palette.input")}
          value={query}
          maxLength={200}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(0);
          }}
          onKeyDown={handleKeyDown}
        />
        <ul id={listId} role="listbox" aria-label={t("palette.results")} className="space-y-0.5">
          {options.map((option) => (
            <li
              key={option.id}
              id={`${listId}-${option.id}`}
              role="option"
              aria-selected={option === active}
              // The mouse must not take the focus from the input.
              onMouseDown={(event) => event.preventDefault()}
              onMouseMove={() => setSelected(options.indexOf(option))}
              onClick={() => open(option)}
              ref={option === active ? showActive : undefined}
              className={cn("cursor-pointer rounded-lg px-3 py-2", option === active && "bg-muted outline-2 -outline-offset-2 outline-primary")}
            >
              <span className="block truncate font-medium">{option.label}</span>
              {option.detail ? <span className="block truncate text-xs text-muted-foreground">{option.detail}</span> : null}
            </li>
          ))}
        </ul>
        <p role="status" className="px-3 text-xs text-muted-foreground">
          {error && trimmed
            ? t("palette.unavailable")
            : isLoading
              ? t("palette.searching")
              : data?.correctedQuery && trimmed
                ? t("palette.corrected", { query: data.correctedQuery })
                : trimmed && data?.results.length === 0
                  ? t("palette.none")
                  : ""}
        </p>
      </div>
    </Dialog>
  );
}
