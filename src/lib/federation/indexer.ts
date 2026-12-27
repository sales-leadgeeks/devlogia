import { publiclyVisible } from "@/lib/cms/visibility";
import { canPublish, federationConfig } from "@/lib/federation/config";
import { prisma } from "@/lib/prisma";
import { siteConfig } from "@/lib/seo";

const MAX_ITEMS = 100;
const TIMEOUT_MS = 15_000;

/** What the index gets. Only articles that everybody can read anyway. */
export async function buildFederationPayload(site: string, limit = MAX_ITEMS) {
  const posts = await prisma.post.findMany({
    where: publiclyVisible(),
    orderBy: { updatedAt: "desc" },
    take: Math.min(Math.max(limit, 1), MAX_ITEMS),
    select: { id: true, slug: true, title: true, summary: true, locale: true, updatedAt: true, tags: { select: { tag: { select: { slug: true } } } } },
  });
  return {
    tenant: { slug: site, url: siteConfig.url },
    generatedAt: new Date().toISOString(),
    items: posts.map(({ id, slug, title, summary, locale, updatedAt, tags }) => ({
      postId: id,
      slug,
      url: `${siteConfig.url}/blog/${slug}`,
      title,
      summary,
      language: locale,
      tags: tags.map(({ tag }) => tag.slug),
      updatedAt: updatedAt.toISOString(),
    })),
  };
}

/** Sends the public articles to the index. Returns null when this site does not take part. */
export async function publishFederationIndex(): Promise<{ sent: number } | null> {
  const config = federationConfig();
  if (!canPublish(config)) {
    return null;
  }
  const payload = await buildFederationPayload(config.site);
  const response = await fetch(`${config.indexUrl}/ingest`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`The federation index answered ${response.status}`);
  }
  return { sent: payload.items.length };
}
