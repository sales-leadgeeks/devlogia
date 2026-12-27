import { z } from "zod";

import { JOB_NAMES } from "@/lib/jobs";
import { postStatusValues } from "@/lib/validations/post";

/**
 * What the API answers. All objects are strict: tests/integration/openapi.test.ts compares them with
 * real answers, so a field that is missing here, or that no longer exists, is noticed.
 */
const named = <T extends z.ZodType>(id: string, schema: T): T => {
  z.globalRegistry.add(schema, { id });
  return schema;
};

const count = z.number().int().nonnegative();
const date = z.iso.datetime();
const locale = z.enum(["en", "id"]);
const nextCursor = z.string().nullable().describe("Send it as `cursor` to get the next page. Null on the last one.");

export const errorSchema = named(
  "Error",
  z.strictObject({
    error: z.string().describe("For people, in English."),
    code: z.string().describe("For programs, for example `not_found` or `rate_limited`."),
    issues: z.array(z.strictObject({ path: z.string(), message: z.string() })).optional().describe("What is wrong with each field of the request."),
  }),
);
export const okSchema = z.strictObject({ ok: z.literal(true) });

const postSummary = named(
  "PostSummary",
  z.strictObject({ id: z.string(), title: z.string(), slug: z.string(), summary: z.string().nullable(), publishedAt: date.nullable(), updatedAt: date, url: z.url() }),
);
export const postListSchema = z.strictObject({ posts: z.array(postSummary), nextCursor });

const post = named(
  "Post",
  z.strictObject({
    id: z.string(),
    title: z.string(),
    slug: z.string(),
    summary: z.string().nullable(),
    contentMdx: z.string().describe("Markdown, with MDX components."),
    coverUrl: z.string().nullable(),
    status: z.enum(postStatusValues),
    locale: locale.describe("The language it was written in."),
    tags: z.array(z.string()),
    publishedAt: date.nullable(),
    updatedAt: date.describe("Send it as `expectedUpdatedAt` when you save."),
  }),
);
export const postSchema = z.strictObject({ post });

const textParts = z.array(z.strictObject({ text: z.string(), isMatch: z.boolean() })).describe("The text in pieces, so that the words that match can be marked.");
export const searchSchema = z.strictObject({
  query: z.string(),
  correctedQuery: z.string().nullable().describe("Set when a different spelling was searched for."),
  results: z.array(
    named(
      "SearchResult",
      z.strictObject({
        id: z.string(),
        slug: z.string(),
        title: z.string(),
        titleParts: textParts,
        summary: z.string().nullable(),
        snippet: textParts,
        coverUrl: z.string().nullable(),
        publishedAt: date.nullable(),
        tags: z.array(z.strictObject({ name: z.string(), slug: z.string() })),
        score: z.number(),
        locale: locale.describe("The language of the title and the text."),
      }),
    ),
  ),
  nextCursor,
});

export const pageListSchema = z.strictObject({
  pages: z.array(named("PageSummary", z.strictObject({ id: z.string(), title: z.string(), slug: z.string(), published: z.literal(true), updatedAt: date, url: z.url() }))),
  nextCursor,
});

const comment = named(
  "Comment",
  z.strictObject({ id: z.string(), postId: z.string(), parentId: z.string().nullable(), authorName: z.string(), content: z.string(), createdAt: date }),
);
export const commentListSchema = z.strictObject({ comments: z.array(comment), isOpen: z.boolean().describe("Whether new comments are accepted.") });
export const newCommentSchema = z.strictObject({ status: z.enum(["approved", "pending"]), comment: comment.nullable().describe("Null while it waits for approval.") });
export const reactionsSchema = z.strictObject({ reactions: z.strictObject({ clap: count, heart: count, fire: count, rocket: count, thinking: count }) });

const totals = z.strictObject({
  views: count,
  visitors: count.describe("Different people per day, added up over the days."),
  articleViews: count,
  finishedRate: z.number().min(0).max(1).nullable().describe("Part of the visits to articles that reached the end."),
  averageSeconds: z.number().nonnegative().nullable(),
});
export const analyticsSchema = z.strictObject({
  days: count,
  totals,
  previous: totals.describe("The same number of days before."),
  hasPrevious: z.boolean(),
  byDay: z.array(z.strictObject({ day: z.iso.date(), views: count, visitors: count })),
  pages: z.array(totals.extend({ path: z.string(), postId: z.string().nullable(), title: z.string().nullable() }).strict()),
  referrers: z.array(z.strictObject({ referrer: z.string(), views: count })),
});

const usage = z.strictObject({ tokensIn: count, tokensOut: count });
const budget = z.strictObject({ used: count, limit: count.nullable() }).describe("Tokens of the account this month. Without a limit, `limit` is null.");
export const improveAnswer = z.strictObject({ suggestions: z.array(z.strictObject({ before: z.string(), after: z.string(), reason: z.string() })), usage, budget });
export const outlineAnswer = z.strictObject({ mdx: z.string(), sections: z.array(z.strictObject({ heading: z.string(), points: z.array(z.string()) })), usage, budget });
export const metadataAnswer = z.strictObject({
  suggestion: z.strictObject({ titles: z.array(z.string()), summary: z.string(), slug: z.string().describe("Not used by another post."), tags: z.array(z.string()) }),
  usage,
  budget,
});
const text = z.string().optional();
export const translateAnswer = z.strictObject({ title: text, summary: text, seoTitle: text, seoDescription: text, contentMdx: text, targetLanguage: z.string(), usage, budget });
export const writerEvent = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("text"), text: z.string() }),
  z.strictObject({
    type: z.literal("done"),
    usage,
    budget,
    isCutOff: z.boolean().describe("The answer became too long and ends in the middle."),
    newLinks: z.array(z.string()).describe("Links that were not in the text. Check them."),
  }),
  z.strictObject({ type: z.literal("error"), error: z.string() }),
]);

export const federationSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      postId: z.string(),
      slug: z.string(),
      tenantSlug: z.string().describe("The site it comes from."),
      title: z.string(),
      url: z.url().nullish(),
      summary: z.string().nullish(),
      tags: z.array(z.string()),
      score: z.number(),
    }),
  ),
  latencyMs: z.number(),
  cache: z.enum(["hit", "miss"]),
  fallback: z.boolean().describe("The index did not answer."),
});

const checkStatus = z.enum(["ok", "error", "disabled"]);
const healthStatus = z.enum(["ok", "degraded", "error"]);
const checks = z.strictObject({ database: z.strictObject({ status: checkStatus }), storage: z.strictObject({ status: checkStatus }), redis: z.strictObject({ status: checkStatus }), jobs: z.strictObject({ status: checkStatus }), email: z.strictObject({ status: checkStatus }) });
export const healthSchema = z.strictObject({ status: healthStatus, checks, checkedAt: date });
export const readySchema = z.strictObject({ status: z.literal("ok") });

const latency = z.number().nullable();
export const metricsSchema = z.strictObject({
  generatedAt: date,
  uptimeSeconds: count,
  requests: count,
  requestsPerSecond: z.number(),
  errors: count,
  errorRate: z.number(),
  latencyMs: z.strictObject({ p50: latency, p95: latency, p99: latency }).describe("Upper limits. Null means more than ten seconds, or no requests."),
  routes: z.array(z.strictObject({ route: z.string(), requests: count, errors: count, p95: latency })),
  isDatabaseUp: z.boolean(),
  queues: z.array(z.strictObject({ name: z.string(), waiting: count, failing: count, oldestMinutes: count.nullable(), dead: count })),
  jobs: z.array(
    z.strictObject({
      name: z.enum(JOB_NAMES as [string, ...string[]]),
      description: z.string(),
      everyMinutes: count,
      startedAt: date.nullable(),
      status: z.enum(["never", "running", "ok", "failed", "late"]),
      error: z.string().nullable(),
      summary: z.unknown(),
      durationMs: count.nullable(),
      failures: count,
    }),
  ),
});

const outcome = {
  status: z.enum(["ok", "failed", "skipped"]).describe("`skipped` when it runs already."),
  summary: z.record(z.string(), z.unknown()).optional(),
  error: z.string().optional(),
  durationMs: count.optional(),
};
export const jobSchema = z.strictObject({ success: z.boolean(), ...outcome, timestamp: date });
export const jobsSchema = z.strictObject({ success: z.boolean(), jobs: z.record(z.string(), z.strictObject(outcome)).describe("The jobs that were due."), timestamp: date });
