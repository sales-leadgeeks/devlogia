import { createHash } from "node:crypto";

import { localePath, type Locale } from "@/i18n/config";
import { translatorFor } from "@/i18n/translators";
import { postHref } from "@/lib/blog/links";
import { listPosts, type PostCard } from "@/lib/blog/queries";
import { siteConfig } from "@/lib/seo";

const MAX_POSTS = 30;

const ENTITIES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };

/** Text for XML. Characters that XML does not allow at all are dropped: one of them breaks the whole feed. */
export const xml = (value: string) =>
  value
    .replace(/[\p{Cc}\uFFFE\uFFFF]/gu, (char) => ("\t\n\r".includes(char) ? char : ""))
    .replace(/[&<>"']/g, (char) => ENTITIES[char]);

const absolute = (locale: Locale, path: string) => `${siteConfig.url}${localePath(locale, path)}`;

/** Newest first. A feed has the date of its newest post, so that it stays the same until something is new. */
async function load(locale: Locale) {
  const { posts } = await listPosts({}, 1, locale, MAX_POSTS);
  return { posts, updated: new Date(posts[0]?.publishedAt ?? 0) };
}

export async function rssFeed(locale: Locale) {
  const t = translatorFor(locale);
  const { posts, updated } = await load(locale);
  const item = (post: PostCard) => {
    const url = absolute(locale, postHref(post.slug));
    return `    <item>
      <title>${xml(post.title)}</title>
      <link>${xml(url)}</link>
      <guid isPermaLink="true">${xml(url)}</guid>
      <pubDate>${new Date(post.publishedAt).toUTCString()}</pubDate>
${post.author.name ? `      <dc:creator>${xml(post.author.name)}</dc:creator>\n` : ""}${post.tags.map(({ name }) => `      <category>${xml(name)}</category>\n`).join("")}      <description>${xml(post.summary ?? "")}</description>
    </item>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${xml(siteConfig.name)}</title>
    <link>${xml(absolute(locale, "/blog"))}</link>
    <description>${xml(t("blog.description"))}</description>
    <language>${locale}</language>
    <lastBuildDate>${updated.toUTCString()}</lastBuildDate>
    <atom:link href="${xml(absolute(locale, "/rss.xml"))}" rel="self" type="application/rss+xml"/>
${posts.map(item).join("\n")}
  </channel>
</rss>
`;
}

export async function atomFeed(locale: Locale) {
  const t = translatorFor(locale);
  const { posts, updated } = await load(locale);
  const entry = (post: PostCard) => {
    const url = absolute(locale, postHref(post.slug));
    return `  <entry>
    <title>${xml(post.title)}</title>
    <link href="${xml(url)}"/>
    <id>${xml(url)}</id>
    <updated>${post.publishedAt}</updated>
    <published>${post.publishedAt}</published>
    <author><name>${xml(post.author.name ?? siteConfig.author)}</name></author>
    <summary>${xml(post.summary ?? "")}</summary>
  </entry>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${locale}">
  <title>${xml(siteConfig.name)}</title>
  <subtitle>${xml(t("blog.description"))}</subtitle>
  <link href="${xml(absolute(locale, "/feed.xml"))}" rel="self"/>
  <link href="${xml(absolute(locale, "/blog"))}"/>
  <id>${xml(absolute(locale, "/blog"))}</id>
  <updated>${updated.toISOString()}</updated>
${posts.map(entry).join("\n")}
</feed>
`;
}

/**
 * Feed readers ask often, so they get a short answer when nothing has changed. Browsers and proxies
 * keep a copy for five minutes, which is how long a post can take to appear there.
 */
export function xmlResponse(request: Request, body: string, type: string) {
  const etag = `"${createHash("sha256").update(body).digest("base64url").slice(0, 27)}"`;
  const headers = { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "public, max-age=300, stale-while-revalidate=3600", ETag: etag };
  const known = request.headers.get("if-none-match")?.split(",").map((value) => value.trim().replace(/^W\//, ""));
  return known?.includes(etag) ? new Response(null, { status: 304, headers }) : new Response(body, { headers });
}
