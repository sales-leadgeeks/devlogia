import { z } from "zod";

import type { RouteSpec } from "@/lib/api/handler";
import * as answers from "@/lib/openapi/schemas";

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
type RouteModule = { readonly [method in Method]?: { readonly spec?: RouteSpec } | ((...input: never[]) => unknown) };

export type Operation = {
  readonly method: Method;
  readonly path: string;
  readonly tag: keyof typeof TAGS;
  readonly summary: string;
  readonly description?: string;
  /** The answer when it works. The others follow from the route. */
  readonly status?: number;
  readonly answer: z.ZodType | "application/xml" | "application/atom+xml" | "application/rss+xml" | "image/png";
  /** JSON is the default. */
  readonly answerType?: string;
  /** For handlers that read the body themselves, for example because it is signed. */
  readonly body?: z.ZodType;
  /** How to prove who is asking, for routes that do not use sessions and API keys. */
  readonly security?: "cron" | "metrics" | "signature";
  readonly load?: () => Promise<RouteModule>;
};

export const TAGS = {
  Content: "Articles and pages. Published ones need no key.",
  Readers: "What readers do: comments, reactions, notes and the newsletter. Limited per address, and without a key.",
  AI: "The writing tools of the editor. They count towards the monthly limit of the account of the key.",
  Analytics: "Visits, counted by the site itself.",
  Webhooks: "Telling the site that something changed, and sending a webhook again.",
  Federation: "Articles of other sites that share an index with this one. A beta module.",
  Operations: "For monitoring and schedulers.",
} as const;

const cached = "Can be up to a minute old.";

export const OPERATIONS: readonly Operation[] = [
  {
    method: "GET", path: "/api/posts", tag: "Content", summary: "List published articles", description: `The newest first. ${cached}`,
    answer: answers.postListSchema, load: () => import("@/app/api/posts/route"),
  },
  {
    method: "POST", path: "/api/posts", tag: "Content", summary: "Create an article",
    description: "Creates a draft, unless `action` moves it on. What is allowed depends on the role of the account of the key: writers can `submit`, and publishing needs an approval by somebody else.",
    status: 201, answer: answers.postSchema, load: () => import("@/app/api/posts/route"),
  },
  {
    method: "GET", path: "/api/posts/{id}", tag: "Content", summary: "Read an article with its text", description: "Drafts are only shown to accounts that may see them. For everybody else they do not exist (404).",
    answer: answers.postSchema, load: () => import("@/app/api/posts/[id]/route"),
  },
  {
    method: "PATCH", path: "/api/posts/{id}", tag: "Content", summary: "Change an article",
    description: "Send the whole title, address and text. `expectedUpdatedAt` is the `updatedAt` you read: when somebody saved in the meantime, the answer is 409 and nothing is lost.",
    answer: answers.postSchema, load: () => import("@/app/api/posts/[id]/route"),
  },
  {
    method: "GET", path: "/api/posts/search", tag: "Content", summary: "Search published articles", description: "Forgives typing errors. Searches translations as well when `locale` is not the language of the article.",
    answer: answers.searchSchema, load: () => import("@/app/api/posts/search/route"),
  },
  { method: "GET", path: "/api/pages", tag: "Content", summary: "List published pages", description: cached, answer: answers.pageListSchema, load: () => import("@/app/api/pages/route") },
  { method: "GET", path: "/feed.xml", tag: "Content", summary: "Atom feed", description: "The Indonesian one is at /id/feed.xml.", answer: "application/atom+xml" },
  { method: "GET", path: "/rss.xml", tag: "Content", summary: "RSS feed", description: "The Indonesian one is at /id/rss.xml.", answer: "application/rss+xml" },
  { method: "GET", path: "/sitemap.xml", tag: "Content", summary: "Sitemap", answer: "application/xml" },
  { method: "GET", path: "/api/og", tag: "Content", summary: "Preview image for social networks", description: "Only for addresses that the site has signed itself, such as the one in `og:image` of an article. Others lead to the standard picture.", answer: "image/png" },

  { method: "GET", path: "/api/posts/{id}/comments", tag: "Readers", summary: "List approved comments", answer: answers.commentListSchema, load: () => import("@/app/api/posts/[id]/comments/route") },
  {
    method: "POST", path: "/api/posts/{id}/comments", tag: "Readers", summary: "Write a comment", description: "Answers 202 when the comment waits for approval, which is the default.",
    status: 201, answer: answers.newCommentSchema, load: () => import("@/app/api/posts/[id]/comments/route"),
  },
  { method: "GET", path: "/api/posts/{id}/reactions", tag: "Readers", summary: "Count reactions", answer: answers.reactionsSchema, load: () => import("@/app/api/posts/[id]/reactions/route") },
  { method: "POST", path: "/api/posts/{id}/reactions", tag: "Readers", summary: "React to an article", answer: answers.reactionsSchema, load: () => import("@/app/api/posts/[id]/reactions/route") },
  {
    method: "POST", path: "/api/posts/{id}/feedback", tag: "Readers", summary: "Send a note to the author", description: "It is not published and has no name on it.",
    status: 201, answer: answers.okSchema, load: () => import("@/app/api/posts/[id]/feedback/route"),
  },
  {
    method: "POST", path: "/api/subscribe", tag: "Readers", summary: "Subscribe to the newsletter", description: "Sends an email with a link to confirm. The answer is always the same, so it does not reveal who reads the newsletter.",
    answer: answers.okSchema, load: () => import("@/app/api/subscribe/route"),
  },
  { method: "POST", path: "/api/subscribe/confirm", tag: "Readers", summary: "Confirm a subscription", description: "With the token from the email.", answer: answers.okSchema, load: () => import("@/app/api/subscribe/confirm/route") },
  {
    method: "POST", path: "/api/unsubscribe/newsletter", tag: "Readers", summary: "Unsubscribe", description: "With the token from any newsletter. Mail programs call it for their own button (RFC 8058).",
    answer: answers.okSchema, load: () => import("@/app/api/unsubscribe/newsletter/route"),
  },
  { method: "PATCH", path: "/api/unsubscribe/newsletter", tag: "Readers", summary: "Change how often the newsletter comes", answer: answers.okSchema, load: () => import("@/app/api/unsubscribe/newsletter/route") },
  { method: "POST", path: "/api/unsubscribe/replies", tag: "Readers", summary: "Stop emails about replies to comments", answer: answers.okSchema, load: () => import("@/app/api/unsubscribe/replies/route") },
  { method: "POST", path: "/api/contact", tag: "Readers", summary: "Send a message to the owner of the site", answer: answers.okSchema, load: () => import("@/app/api/contact/route") },

  {
    method: "POST", path: "/api/ai/writer", tag: "AI", summary: "Write, continue or rewrite text",
    description: "Answers while the text is written: one JSON object per line. The last one is `done` or `error`. Nothing is saved.",
    answer: answers.writerEvent, answerType: "application/x-ndjson", load: () => import("@/app/api/ai/writer/route"),
  },
  { method: "POST", path: "/api/ai/improve", tag: "AI", summary: "Suggest better sentences", answer: answers.improveAnswer, load: () => import("@/app/api/ai/improve/route") },
  { method: "POST", path: "/api/ai/outline", tag: "AI", summary: "Outline an article", answer: answers.outlineAnswer, load: () => import("@/app/api/ai/outline/route") },
  { method: "POST", path: "/api/ai/seo", tag: "AI", summary: "Suggest titles, a summary, an address and tags", answer: answers.metadataAnswer, load: () => import("@/app/api/ai/seo/route") },
  {
    method: "POST", path: "/api/ai/translate", tag: "AI", summary: "Translate parts of an article", description: "Code, links and components stay as they are. Send long texts in parts.",
    answer: answers.translateAnswer, load: () => import("@/app/api/ai/translate/route"),
  },

  { method: "GET", path: "/api/analytics", tag: "Analytics", summary: "Visits, reading and referrers", answer: answers.analyticsSchema, load: () => import("@/app/api/analytics/route") },

  {
    method: "POST", path: "/api/webhooks/revalidate", tag: "Webhooks", summary: "Refresh cached pages",
    description: "One article with `slug`, or everything. Instead of a key, the header `X-Devlogia-Signature` can carry an HMAC-SHA256 of the body with `WEBHOOKS_SIGNING_SECRET`.",
    body: z.object({ slug: z.string().max(191).optional() }), answer: z.strictObject({ revalidated: z.literal(true) }), load: () => import("@/app/api/webhooks/revalidate/route"),
  },
  {
    method: "POST", path: "/api/admin/webhooks/deliveries/{id}/replay", tag: "Webhooks", summary: "Send a webhook again", answer: z.strictObject({ success: z.literal(true) }),
    load: () => import("@/app/api/admin/webhooks/deliveries/[id]/replay/route"),
  },

  {
    method: "POST", path: "/api/federation/query", tag: "Federation", summary: "Find articles of other sites",
    description: "Besides the key, the request needs `X-Devlogia-Timestamp` and `X-Devlogia-Signature`: RSA-SHA256 over the method, the path, the timestamp and the body, each on a line of its own. The SDK does this.",
    security: "signature", body: z.object({ query: z.string().max(300).optional(), limit: z.number().int().min(1).max(50).optional(), tags: z.array(z.string().max(100)).max(20).optional() }),
    answer: answers.federationSchema, load: () => import("@/app/api/federation/query/route"),
  },

  {
    method: "GET", path: "/api/health", tag: "Operations", summary: "Whether the site works", description: "503 when it does not. `degraded` when a part has a problem. With `METRICS_API_KEY`, or for the owner, it has versions and reasons as well.",
    answer: answers.healthSchema, load: () => import("@/app/api/health/route"),
  },
  { method: "GET", path: "/api/ready", tag: "Operations", summary: "Whether this server should get visitors", description: "503 during maintenance, without a database, and while migrations are missing.", answer: answers.readySchema, load: () => import("@/app/api/ready/route") },
  { method: "GET", path: "/api/metrics", tag: "Operations", summary: "Requests, queues and jobs", description: "With `format=prometheus` in the text format of Prometheus.", security: "metrics", answer: answers.metricsSchema, load: () => import("@/app/api/metrics/route") },
  { method: "POST", path: "/api/cron/run", tag: "Operations", summary: "Start every job that is due", description: "Call it every five minutes. Answers 500 when a job failed.", security: "cron", answer: answers.jobsSchema, load: () => import("@/app/api/cron/run/route") },
  { method: "POST", path: "/api/cron/{job}", tag: "Operations", summary: "Start one job", security: "cron", answer: answers.jobSchema, load: () => import("@/app/api/cron/[job]/route") },
  { method: "GET", path: "/api/openapi.json", tag: "Operations", summary: "This description", answer: z.record(z.string(), z.unknown()) },
];

/** Routes that are not part of the API, and why. They can change without notice. */
export const INTERNAL_ROUTES: ReadonlyArray<readonly [pattern: RegExp, reason: string]> = [
  [/^\/api\/admin\/(?!webhooks\/deliveries\/\[id\]\/replay)/, "The console. Needs a session"],
  [/^\/api\/(account|auth)\//, "Signing in and one's own account"],
  [/^\/api\/account$/, "One's own account"],
  [/^\/api\/(bookmarks|presence|mdx\/preview|uploadthing)$/, "The pages of the site itself. Needs a session, or shows public articles by ID"],
  [/^\/api\/visits$/, "The counter in the pages of the site"],
  [/^\/api\/(workspaces|plugins|billing|devportal)(\/|$)/, "Beta modules, only used by their own pages"],
  [/^\/api\/webhooks\/stripe$/, "Only for Stripe"],
  [/^\/api\/(rss|sitemap)$/, "Older addresses of /rss.xml and /sitemap.xml"],
];
