import type { Metadata } from "next";

import { EmptyList } from "@/components/admin/list-controls";
import { PageHeader } from "@/components/admin/PageHeader";
import { LocalTime } from "@/components/ui/local-time";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { canPublish, federationConfig } from "@/lib/federation/config";
import { queryFederation } from "@/lib/federation/query";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({ title: "Federation", description: "Articles of other sites that share an index with this one." });

export default async function FederationPage() {
  await requirePageAccess("federation:view");
  const config = federationConfig();
  if (!config) {
    return (
      <div className="space-y-8">
        <PageHeader title="Federation">Sites that share an index can show each other&apos;s articles.</PageHeader>
        <EmptyList>
          This site does not take part in one. Set <code>FEDERATION_INDEX_URL</code> on the server, and <code>FEDERATION_API_KEY</code> to send your own articles.
        </EmptyList>
      </div>
    );
  }
  const [result, lastRun] = await Promise.all([
    queryFederation({ limit: 24 }),
    isDatabaseEnabled ? prisma.jobRun.findUnique({ where: { name: "federation" } }) : null,
  ]);

  return (
    <div className="space-y-8">
      <PageHeader title="Federation">
        Connected to {new URL(config.indexUrl).host} as “{config.site}”.{" "}
        {canPublish(config) ? "Your public articles are sent there every half hour, drafts never." : "Without a key, your own articles are not sent."}
      </PageHeader>
      {canPublish(config) && lastRun?.finishedAt ? (
        <p className="text-sm text-muted-foreground">
          {lastRun.status === "OK" ? "Last sent" : "The last attempt failed"} <LocalTime value={lastRun.finishedAt.toISOString()} />
          {lastRun.status === "OK" ? "." : `: ${lastRun.error}`}
        </p>
      ) : null}
      <section aria-labelledby="articles" className="space-y-4">
        <h2 id="articles" className="text-lg font-semibold">
          Articles from the index
        </h2>
        {result?.fallback ? (
          <p role="alert" className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm">
            The index does not answer right now. Try again in a minute.
          </p>
        ) : result?.items.length ? (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {result.items.map(({ postId, tenantSlug, title, url, summary, tags }) => (
              <li key={`${tenantSlug}:${postId}`} className="space-y-1 p-4 text-sm">
                <p className="font-medium">
                  {url ? (
                    <a href={url} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">
                      {title}
                    </a>
                  ) : (
                    title
                  )}
                </p>
                {summary ? <p className="line-clamp-2 text-muted-foreground">{summary}</p> : null}
                <p className="text-xs text-muted-foreground">{[tenantSlug, ...tags.map((tag) => `#${tag}`)].join("  ")}</p>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyList>The index has no articles of other sites yet.</EmptyList>
        )}
      </section>
    </div>
  );
}
