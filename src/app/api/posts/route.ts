import { unstable_cache } from "next/cache";
import { z } from "zod";

import { cacheableJson } from "@/lib/api/conditional";
import { route } from "@/lib/api/handler";
import { CONTENT_TAG } from "@/lib/cms/cache-tag";
import { publiclyVisible } from "@/lib/cms/visibility";
import { createPost, toApiPost } from "@/lib/cms/write";
import { findPage } from "@/lib/pagination";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { parseRateLimit } from "@/lib/ratelimit";
import { siteConfig } from "@/lib/seo";
import { MAX_CONTENT_BODY_BYTES, pageQuery } from "@/lib/validations/common";
import { createPostSchema } from "@/lib/validations/post";

const postsRateLimit = parseRateLimit(process.env.POSTS_RATE_LIMIT, 120);
const postsRateWindow = parseRateLimit(process.env.POSTS_RATE_LIMIT_WINDOW_MS, 60_000);

type PublicPost = {
  id: string;
  title: string;
  slug: string;
  summary: string | null;
  publishedAt: string | null;
  updatedAt: string;
  url: string;
};

const PAGE_SIZE = 100;

async function listPosts(options: { readonly cursor?: string; readonly limit: number }): Promise<{ posts: PublicPost[]; nextCursor: string | null }> {
  if (!isDatabaseEnabled) {
    return { posts: [], nextCursor: null };
  }
  const { items, nextCursor } = await findPage({
    ...options,
    sortBy: "publishedAt",
    find: ({ where, ...page }) =>
      prisma.post.findMany({
        ...page,
        where: { ...where, ...publiclyVisible() },
        select: { id: true, title: true, slug: true, summary: true, publishedAt: true, updatedAt: true },
      }),
  });
  return {
    posts: items.map((post) => ({
      id: post.id,
      title: post.title,
      slug: post.slug,
      summary: post.summary,
      publishedAt: post.publishedAt ? post.publishedAt.toISOString() : null,
      updatedAt: post.updatedAt.toISOString(),
      url: `${siteConfig.url}/blog/${post.slug}`,
    })),
    nextCursor,
  };
}

/** Only the first page, which feed readers ask for all the time, is cached. */
const firstPage = unstable_cache(() => listPosts({ limit: PAGE_SIZE }), ["api-posts"], { tags: [CONTENT_TAG], revalidate: 60 });

const querySchema = z.object({ ...pageQuery, limit: z.coerce.number().int().min(1).max(PAGE_SIZE).default(PAGE_SIZE) });

export const GET = route(
  {
    access: "public",
    apiKeyScope: "posts:read",
    rateLimit: { name: "posts", limit: postsRateLimit, windowMs: postsRateWindow },
    query: querySchema,
    requiresDatabase: false,
  },
  async ({ request, query }) => {
    const page = !query.cursor && query.limit === PAGE_SIZE ? await firstPage() : await listPosts(query);
    return cacheableJson(request, page, {
      cacheControl: "public, s-maxage=60, stale-while-revalidate=300",
      lastModified: page.posts[0]?.updatedAt,
    });
  },
);

/** Creating works like in the console: same validation, permissions and workflow. */
export const POST = route(
  { access: "post:create", apiKeyScope: "posts:write", body: createPostSchema, maxBodyBytes: MAX_CONTENT_BODY_BYTES },
  async ({ user, body }) => Response.json({ post: toApiPost(await createPost(user, body)) }, { status: 201 }),
);
