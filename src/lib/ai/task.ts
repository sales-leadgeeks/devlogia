import { badGateway, HttpError, notFound, unavailable, unprocessable } from "@/lib/api/errors";
import { authorize, type SessionUser } from "@/lib/api/handler";
import { getAIBudget, isSpent, type AIBudget } from "@/lib/ai/budget";
import { AIError, estimateTokens, streamText, type AIOutcome, type AIPrompt, type AIUsage } from "@/lib/ai/client";
import { aiConnections, isAIConfigured } from "@/lib/ai/config";
import { eventResponse, type AIEvent } from "@/lib/ai/events";
import { isFlagged, isModerationEnabled, maskSensitiveContent, recordAIUsage, recordAuditLog } from "@/lib/ai/guardrails";
import { newLinks } from "@/lib/ai/prompts";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { buildRateLimitHeaders, checkRateLimit } from "@/lib/ratelimit";
import { readSettings } from "@/lib/settings";

const LIMIT = 60;
const WINDOW_MS = 10 * 60_000;

const TURNED_OFF = "The AI tools are not set up on this site.";
const NO_ANSWER = "The AI provider did not answer. Try again in a moment.";
const FLAGGED_ANSWER = "The answer did not pass the content check. Try it with other words.";

/** Use as a route's `precondition`: without a provider every AI route answers 503. */
export function requireAI() {
  if (!isAIConfigured()) {
    throw unavailable(TURNED_OFF);
  }
}

/** Whether pages should offer AI tools: a provider is configured, and nobody turned them off. */
export async function isAIEnabled() {
  return isAIConfigured() && (await readSettings("ai")).isEnabled;
}

/** AI tools work on a post the user could edit by hand, never on somebody else's. */
export async function authorizeAIPost(user: SessionUser, postId: string | null | undefined) {
  if (!postId) {
    return;
  }
  const post = await prisma.post.findUnique({ where: { id: postId }, select: { authorId: true } });
  if (!post) {
    throw notFound("Post not found");
  }
  authorize(user, "post:update", post);
}

type Task = {
  readonly user: SessionUser;
  readonly postId?: string | null;
  /** Name stored with usage and audit records. */
  readonly task: string;
  /** What people wrote, for the content check and the first words in the audit log. */
  readonly input: string;
};

/** Everything that has to be true before a provider is asked: not too often, allowed, and within the budget. */
async function begin({ user, postId, task, input }: Task) {
  requireAI();
  const rate = await checkRateLimit(`ai:${user.id}`, LIMIT, WINDOW_MS);
  if (!rate.success) {
    throw new HttpError(429, "rate_limited", "Too many AI requests. Try again in a few minutes.", {
      headers: { ...buildRateLimitHeaders(rate, LIMIT) },
    });
  }
  const [settings, budget] = await Promise.all([readSettings("ai"), getAIBudget(user.id)]);
  if (!settings.isEnabled) {
    throw unavailable("The AI tools are turned off on this site.");
  }
  if (isSpent(budget)) {
    throw new HttpError(402, "budget_exceeded", "Your AI budget for this month is used up. It starts again on the first of the month.");
  }

  const [primary] = aiConnections();
  const excerpt = maskSensitiveContent(input);
  const record = async (outcome: Partial<AIOutcome> & { readonly usage: AIUsage }, moderated: boolean): Promise<AIBudget> => {
    const { usage, provider = primary.provider, model = primary.model } = outcome;
    const tokens = usage.tokensIn + usage.tokensOut;
    if (tokens > 0) {
      await recordAIUsage({ userId: user.id, postId, task, model, provider, usage });
    }
    await recordAuditLog({ userId: user.id, postId, task, prompt: excerpt, model, provider, tokens, moderated });
    return { ...budget, used: budget.used + tokens };
  };

  if (await isFlagged(input)) {
    await record({ usage: { tokensIn: 0, tokensOut: 0 } }, true);
    throw unprocessable("This text did not pass the content check.");
  }
  return record;
}

type RunOptions<T> = Task & {
  readonly run: () => Promise<T>;
  /** The generated text, for the content check. */
  readonly output: (result: T) => string;
};

/** Runs one AI request whose answer is only useful as a whole. */
export async function runAITask<T extends AIOutcome>({ run, output, ...task }: RunOptions<T>): Promise<{ result: T; budget: AIBudget }> {
  const record = await begin(task);
  let result: T;
  try {
    result = await run();
  } catch (error) {
    // Attempts that led nowhere were paid for as well.
    await record({ usage: error instanceof AIError ? error.usage : { tokensIn: 0, tokensOut: 0 } }, false);
    throw badGateway(NO_ANSWER, { cause: error });
  }
  const isRefused = await isFlagged(output(result));
  const budget = await record(result, isRefused);
  if (isRefused) {
    throw unprocessable(FLAGGED_ANSWER);
  }
  return { result, budget };
}

type StreamOptions = Task & {
  readonly prompt: AIPrompt;
  /** Added after the answer, for example a list of sources. */
  readonly ending?: string;
};

/** Runs one AI request and sends the answer while it is written. */
export async function streamAITask({ prompt, ending = "", ...task }: StreamOptions): Promise<Response> {
  const record = await begin(task);
  const stop = new AbortController();
  const isHeldBack = isModerationEnabled();

  async function* write(): AsyncGenerator<AIEvent> {
    const pieces = streamText(prompt, { signal: stop.signal });
    let text = "";
    let isRecorded = false;
    try {
      let next = await pieces.next();
      for (; !next.done; next = await pieces.next()) {
        text += next.value;
        if (!isHeldBack) {
          yield { type: "text", text: next.value };
        }
      }
      const outcome = next.value;
      const isRefused = await isFlagged(text);
      isRecorded = true;
      const budget = await record(outcome, isRefused);
      if (isRefused) {
        yield { type: "error", error: FLAGGED_ANSWER };
        return;
      }
      if (isHeldBack) {
        yield { type: "text", text };
      }
      if (ending) {
        yield { type: "text", text: ending };
      }
      yield { type: "done", usage: outcome.usage, budget, isCutOff: outcome.isCutOff, newLinks: newLinks(text, `${prompt.input}\n${ending}`) };
    } catch (error) {
      if (!isRecorded) {
        isRecorded = true;
        await record({ usage: error instanceof AIError ? error.usage : { tokensIn: 0, tokensOut: 0 } }, false);
      }
      if (!stop.signal.aborted) {
        logger.warn({ reason: (error as Error).message, task: task.task }, "An AI answer failed");
        yield { type: "error", error: text ? "The connection to the AI provider broke. What is here is not complete." : NO_ANSWER };
      }
    } finally {
      await pieces.return(undefined as never);
      if (!isRecorded) {
        // Somebody pressed Stop. The provider counts what it wrote until then.
        await record({ usage: { tokensIn: estimateTokens(prompt.system + prompt.input), tokensOut: estimateTokens(text) } }, false);
      }
    }
  }

  return eventResponse(write(), () => stop.abort());
}
