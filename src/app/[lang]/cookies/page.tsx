import type { Metadata } from "next";

import { ListHeader } from "@/components/blog/list-header";
import { StatisticsChoice } from "@/components/site/StatisticsChoice";
import { browserStorage } from "@/content/browser-storage";
import { getTranslator } from "@/i18n/server";
import { buildAlternates, buildMetadata } from "@/lib/seo";
import { statisticsScript } from "@/lib/visit-statistics";

export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  return buildMetadata({
    title: t("cookies.title"),
    description: t("cookies.description"),
    alternates: buildAlternates("/cookies", t.locale),
  });
}

export default async function CookiesPage() {
  const t = await getTranslator();
  const script = statisticsScript();
  const { title, intro, headers, entries } = browserStorage(t.locale);

  return (
    <div className="mx-auto max-w-3xl space-y-10">
      <ListHeader eyebrow={t("footer.legal")} title={t("cookies.title")}>
        {t("cookies.description")}
      </ListHeader>
      <section aria-labelledby="statistics" className="space-y-4">
        <h2 id="statistics" className="text-xl font-semibold">
          {t("cookies.statistics")}
        </h2>
        {script ? <StatisticsChoice service={script.service} /> : <p>{t("cookies.noService")}</p>}
      </section>
      <div className="space-y-4">
        <h2 id="storage" className="text-xl font-semibold">
          {title}
        </h2>
        <p>{intro}</p>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-labelledby="storage">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead>
              <tr className="border-b border-border">
                {headers.map((header) => (
                  <th key={header} scope="col" className="py-2 pr-4 font-medium">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {entries.map(({ name, purpose, duration }) => (
                <tr key={name} className="align-top">
                  <th scope="row" className="py-3 pr-4 font-mono text-xs font-normal">
                    {name}
                  </th>
                  <td className="py-3 pr-4">{purpose}</td>
                  <td className="py-3">{duration}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
