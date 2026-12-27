"use client";

import { useTranslator } from "@/i18n/client";
import { useIsHydrated } from "@/lib/hooks/use-is-hydrated";
import { listOffline } from "@/lib/offline";

/** The articles that are stored on this device. */
export function OfflineArticles({ hasOwnHeading = false }: { readonly hasOwnHeading?: boolean }) {
  const t = useTranslator();
  const isHydrated = useIsHydrated();
  const articles = isHydrated ? listOffline() : [];

  if (!isHydrated) {
    return null;
  }
  if (articles.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("offline.none")}</p>;
  }
  return (
    <div className="space-y-4">
      {hasOwnHeading ? <h2 className="text-lg font-semibold">{t("offline.articles")}</h2> : <p role="alert">{t("offline.listFailed")}</p>}
      <ul className="divide-y divide-border">
        {articles.map(({ postId, href, title }) => (
          <li key={postId} className="py-4">
            {/* A real navigation: only those are answered from the store. */}
            <a href={href} className="text-lg font-semibold tracking-tight hover:text-primary">
              {title}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
