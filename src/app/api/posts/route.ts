import { unstable_cache } from "next/cache";

import { cacheableJson } from "@/lib/api/conditional";
import { route } from "@/lib/api/handler";
import { publiclyVisible } from "@/lib/cms/visibility";
import { siteConfig } from "@/lib/seo";
import { parseRateLimit } from "@/lib/ratelimit";

/** Creating works like in the console: same validation, permissions and workflow. */
export { POST } from "@/app/api/admin/posts/route";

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

const getPublishedPosts = unstable_cache(
  async (): Promise<PublicPost[]> => {
    const prismaModule = await import("@/lib/prisma");
    if (!prismaModule.isDatabaseEnabled) {
      return [];
    }

    const posts = await prismaModule.prisma.post.findMany({
      where: publiclyVisible(),
      orderBy: { publishedAt: "desc" },
      take: 100,
      select: {
        id: true,
        title: true,
        slug: true,
        summary: true,
        publishedAt: true,
        updatedAt: true,
      },
    });

    return posts.map((post) => ({
      id: post.id,
      title: post.title,
      slug: post.slug,
      summary: post.summary,
      publishedAt: post.publishedAt ? post.publishedAt.toISOString() : null,
      updatedAt: post.updatedAt.toISOString(),
      url: `${siteConfig.url}/blog/${post.slug}`,
    }));
  },
  ["api-posts"],
  { revalidate: 60 },
);

export const GET = route(
  {
    access: "public",
    apiKeyScope: "posts:read",
    rateLimit: { name: "posts", limit: postsRateLimit, windowMs: postsRateWindow },
    requiresDatabase: false,
  },
  async ({ request }) => {
    const posts = await getPublishedPosts();
    return cacheableJson(request, { posts }, {
      cacheControl: "public, s-maxage=60, stale-while-revalidate=300",
      lastModified: posts[0]?.updatedAt,
    });
  },
);
