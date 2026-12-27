import { route } from "@/lib/api/handler";
import { rssFeed, xmlResponse } from "@/lib/blog/feeds";
import { parseRateLimit } from "@/lib/ratelimit";

/** The older address of `/rss.xml`. Feed readers keep the address they once got. */
export const GET = route(
  {
    access: "public",
    requiresDatabase: false,
    rateLimit: {
      name: "rss",
      limit: parseRateLimit(process.env.RSS_RATE_LIMIT, 60),
      windowMs: parseRateLimit(process.env.RSS_RATE_LIMIT_WINDOW_MS, 60_000),
    },
  },
  async ({ request }) => xmlResponse(request, await rssFeed("en"), "application/rss+xml"),
);
