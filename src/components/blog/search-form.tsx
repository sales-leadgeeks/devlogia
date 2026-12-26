import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Translator } from "@/i18n/translate";

type SearchFormProps = { readonly t: Translator; readonly query?: string; readonly className?: string };

/** Works without JavaScript: it is a plain form that opens the search page. */
export function SearchForm({ t, query, className }: SearchFormProps) {
  return (
    <form action={t.href("/search")} role="search" className={className}>
      <div className="flex gap-2">
        <Input
          type="search"
          name="q"
          aria-label={t("search.label")}
          placeholder={t("search.label")}
          defaultValue={query}
          maxLength={200}
          className="h-12 rounded-xl bg-background/80 px-4"
        />
        <Button type="submit" className="h-12 rounded-xl px-6">
          {t("search")}
        </Button>
      </div>
    </form>
  );
}
