import Link from "next/link";

import { SearchForm } from "@/components/blog/search-form";
import { NoticePage } from "@/components/feedback/NoticePage";
import { Button } from "@/components/ui/button";
import type { Translator } from "@/i18n/translate";

export function PublicNotFound({ t }: { readonly t: Translator }) {
  return (
    <NoticePage
      code="404"
      title={t("notFound.title")}
      actions={
        <>
          <Button asChild>
            <Link href={t.href("/blog")}>{t("notFound.journal")}</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={t.href("/")}>{t("home")}</Link>
          </Button>
        </>
      }
    >
      <p>{t("notFound.text")}</p>
      <SearchForm t={t} className="text-foreground" />
    </NoticePage>
  );
}
