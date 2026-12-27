import { LoadingLabel, Skeleton } from "@/components/feedback/Skeleton";
import { getTranslator } from "@/i18n/server";

export default async function SearchLoading() {
  const t = await getTranslator();
  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <LoadingLabel>{t("search.searching")}</LoadingLabel>
      <Skeleton className="h-12 w-40" />
      <Skeleton className="h-12 w-full" />
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="space-y-3 py-3">
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-1/3" />
        </div>
      ))}
    </div>
  );
}
