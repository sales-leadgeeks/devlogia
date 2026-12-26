import { createHash } from "node:crypto";

import { badGateway, HttpError, notFound, unavailable, unprocessable } from "@/lib/api/errors";
import { authorize, type SessionUser } from "@/lib/api/handler";
import {
  cacheDeterministicResult,
  enforceCreatorRateLimit,
  enforceMonthlyBudget,
  getDeterministicCache,
  maskSensitiveContent,
  moderateContent,
  recordAIUsage,
  recordAuditLog,
} from "@/lib/ai/guardrails";
import { resolveAIProvider } from "@/lib/ai/provider";
import type { AICompletionUsage } from "@/lib/ai/types";
import { prisma } from "@/lib/prisma";
import { buildRateLimitHeaders } from "@/lib/ratelimit";

const CREATOR_LIMIT = 30;
const BUDGET_WARNING_RATIO = 0.8;

const providerName = () => (process.env.AI_PROVIDER || "none").toLowerCase();
const modelName = () => process.env.AI_MODEL_WRITER || process.env.AI_MODEL || "gpt-4o-mini";

export const isAIEnabled = () => providerName() !== "none";

/** Use as a route's `precondition`: without a provider every AI route answers 503. */
export function requireAI() {
  if (!isAIEnabled()) {
    throw unavailable("AI assistant disabled");
  }
}

/** AI tools work on a post the user could edit by hand, never on somebody else's. */
export async function authorizeAIPost(user: SessionUser, postId: string | undefined) {
  if (!postId) {
    return;
  }
  const post = await prisma.post.findUnique({ where: { id: postId }, select: { authorId: true } });
  if (!post) {
    throw notFound("Post not found");
  }
  authorize(user, "post:update", post);
}

type Budget = Awaited<ReturnType<typeof enforceMonthlyBudget>>;

function buildHeaders(
  usage: AICompletionUsage,
  budget: Budget,
  rate: Awaited<ReturnType<typeof enforceCreatorRateLimit>>,
): Record<string, string> {
  const headers: Record<string, string> = {
    ...buildRateLimitHeaders(rate, CREATOR_LIMIT),
    "X-AI-Usage-Tokens-In": String(usage.tokensIn ?? 0),
    "X-AI-Usage-Tokens-Out": String(usage.tokensOut ?? 0),
    "X-AI-Cost-USD": usage.costUsd ? usage.costUsd.toFixed(6) : "0",
    "X-AI-Budget-Limit": String(budget.limit ?? 0),
    "X-AI-Budget-Remaining": Number.isFinite(budget.remaining)
      ? String(Math.max(0, Math.round(budget.remaining)))
      : "-1",
  };
  if (!budget.allowed) {
    headers["X-AI-Budget-Status"] = "exceeded";
  } else if (budget.limit > 0 && 1 - budget.remaining / budget.limit >= BUDGET_WARNING_RATIO) {
    headers["X-AI-Budget-Status"] = "warning";
  }
  return headers;
}

type AITask<T> = {
  readonly user: SessionUser;
  readonly postId?: string | null;
  /** Name stored with usage and audit records. */
  readonly task: string;
  /** What the user sends to the model. Masked before it is moderated or logged. */
  readonly prompt: string;
  readonly run: (provider: ReturnType<typeof resolveAIProvider>, maskedPrompt: string) => Promise<T>;
  /** The generated text, when it should be moderated before the user sees it. */
  readonly output?: (result: T) => string;
  /** Reuses an identical earlier answer. */
  readonly cache?: { readonly input: unknown; readonly ttlSeconds: number };
};

/**
 * Runs one AI request with everything that has to surround it: rate limit, budget, moderation of
 * input and output, usage and audit records. The budget is checked before the provider is called,
 * so a user who has spent it cannot spend more.
 */
export async function runAITask<T extends { usage: AICompletionUsage }>(options: AITask<T>) {
  const { user, task } = options;
  const postId = options.postId ?? undefined;
  const provider = providerName();

  const rate = await enforceCreatorRateLimit(user.id);
  if (!rate.success) {
    throw new HttpError(429, "rate_limited", "AI rate limit exceeded", {
      headers: { ...buildRateLimitHeaders(rate, CREATOR_LIMIT) },
    });
  }

  const cacheKey =
    options.cache && `${task}:${createHash("sha256").update(JSON.stringify(options.cache.input)).digest("hex")}`;
  const cached = cacheKey ? await getDeterministicCache<T>(cacheKey) : null;
  const budgetBefore = await enforceMonthlyBudget({ userId: user.id, additionalCost: 0 });
  if (cached) {
    return { result: cached, cached: true, headers: buildHeaders(cached.usage, budgetBefore, rate) };
  }
  if (budgetBefore.limit > 0 && budgetBefore.remaining <= 0) {
    throw new HttpError(402, "budget_exceeded", "Your monthly AI budget is used up. It resets on the first of the month.");
  }

  const prompt = maskSensitiveContent(options.prompt);
  const audit = (tokens: number, moderated: boolean) =>
    recordAuditLog({ userId: user.id, postId, task, prompt, model: modelName(), provider, tokens, moderated });

  if ((await moderateContent(prompt, "prompt")).flagged) {
    await audit(0, true);
    throw unprocessable("Request blocked by moderation");
  }

  let result: T;
  try {
    result = await options.run(resolveAIProvider(), prompt);
  } catch (error) {
    if (error instanceof HttpError) {
      throw error;
    }
    throw badGateway("The AI provider did not answer. Try again in a moment.", { cause: error });
  }

  // The provider charged for the tokens whether or not the answer may be shown.
  const tokens = result.usage.tokensIn + result.usage.tokensOut;
  const budget = await enforceMonthlyBudget({ userId: user.id, additionalCost: result.usage.costUsd });
  await recordAIUsage({ userId: user.id, postId, task, model: modelName(), provider, usage: result.usage });

  if (options.output && (await moderateContent(options.output(result), "completion")).flagged) {
    await audit(tokens, true);
    throw unprocessable("Generated output failed moderation");
  }
  await audit(tokens, false);

  if (cacheKey && options.cache) {
    await cacheDeterministicResult(cacheKey, result, options.cache.ttlSeconds);
  }
  return { result, cached: false, headers: buildHeaders(result.usage, budget, rate) };
}
