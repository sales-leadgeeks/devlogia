"use client";

import type { TranslationStatus } from "@prisma/client";
import Link from "next/link";
import { useMemo } from "react";

import type { EditorPost } from "@/components/editor/types";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { LOCALE_NAMES, LOCALES } from "@/i18n/config";
import { fetchJson } from "@/lib/client/fetch-json";
import type { TranslationSummary } from "@/lib/cms/translations";
import { useAsyncData } from "@/lib/hooks/use-async-data";

export const TRANSLATION_STATUS: Record<TranslationStatus, { readonly label: string; readonly variant: "default" | "info" | "success" }> = {
  DRAFT: { label: "Draft", variant: "default" },
  IN_REVIEW: { label: "In review", variant: "info" },
  PUBLISHED: { label: "Published", variant: "success" },
};

type LanguageFieldsProps = {
  readonly post: EditorPost;
  readonly isDisabled: boolean;
  readonly onChange: (changes: Partial<Pick<EditorPost, "locale">>) => void;
};

/** The language of the post and the way to its translations. */
export function LanguageFields({ post, isDisabled, onChange }: LanguageFieldsProps) {
  const { id } = post;
  const load = useMemo(
    () =>
      id
        ? async (signal: AbortSignal) =>
            (await fetchJson<{ translations: TranslationSummary[] }>(`/api/admin/posts/${id}/translations`, { signal })).translations
        : null,
    [id],
  );
  const { data: translations } = useAsyncData(load);

  return (
    <section aria-labelledby="languages" className="space-y-4 rounded-xl border border-border p-4">
      <h2 id="languages" className="text-sm font-semibold">
        Languages
      </h2>
      <div className="space-y-2">
        <Label htmlFor="locale">Written in</Label>
        <Select id="locale" value={post.locale} disabled={isDisabled} onChange={(event) => onChange({ locale: event.target.value })}>
          {LOCALES.map((locale) => (
            <option key={locale} value={locale}>
              {LOCALE_NAMES[locale]}
            </option>
          ))}
        </Select>
      </div>
      {id ? (
        <ul className="space-y-2 text-sm">
          {translations?.map(({ locale, status, isOutdated }) => (
            <li key={locale} className="flex flex-wrap items-center gap-2">
              <Link href={`/admin/posts/${id}/translations/${locale}`} className="font-medium underline underline-offset-4">
                {status ? LOCALE_NAMES[locale] : `Translate into ${LOCALE_NAMES[locale]}`}
              </Link>
              {status ? <Badge variant={TRANSLATION_STATUS[status].variant}>{TRANSLATION_STATUS[status].label}</Badge> : null}
              {isOutdated ? <Badge variant="warning">Original changed</Badge> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">Save the post to translate it.</p>
      )}
    </section>
  );
}
