import { createHash } from "node:crypto";

import type { AIUsage } from "@/lib/ai/client";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

const EMAIL_REGEX = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_REGEX = /(?<!\w)(?:\+?\d[\d\s\-]{7,}\d)(?!\w)/g;
const MODERATION_ENDPOINT = "https://api.openai.com/v1/moderations";
const MAX_MODERATED = 32_000;

/** Hides email addresses and phone numbers in what is logged. The provider gets the text as it is. */
export function maskSensitiveContent(value: string): string {
  return value.replace(EMAIL_REGEX, "[redacted-email]").replace(PHONE_REGEX, "[redacted-phone]");
}

/** `AI_API_KEY` belongs to the main provider and must not reach OpenAI when that is another company. */
const moderationKey = () => ((process.env.AI_PROVIDER ?? "").toLowerCase() === "openai" && process.env.AI_API_KEY) || process.env.OPENAI_API_KEY;

/** Whether texts are checked by the moderation service. Then answers are held back until they passed. */
export const isModerationEnabled = () => (process.env.MODERATION_PROVIDER || "none").toLowerCase() === "openai" && Boolean(moderationKey());

/** When the service does not answer, the text passes: a person reads every answer before it is used. */
export async function isFlagged(text: string): Promise<boolean> {
  if (!isModerationEnabled() || !text.trim()) {
    return false;
  }
  try {
    const response = await fetch(MODERATION_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${moderationKey()}` },
      body: JSON.stringify({ model: process.env.MODERATION_MODEL || "omni-moderation-latest", input: text.slice(0, MAX_MODERATED) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new Error(`Status ${response.status}`);
    }
    const data = (await response.json()) as { results?: Array<{ flagged?: boolean }> };
    return Boolean(data.results?.some((result) => result.flagged));
  } catch (error) {
    logger.warn({ reason: (error as Error).message }, "The moderation service did not answer");
    return false;
  }
}

export async function recordAIUsage({
  userId,
  postId,
  task,
  model,
  provider,
  usage,
}: {
  userId: string;
  postId?: string | null;
  task: string;
  model: string;
  provider: string;
  usage: AIUsage;
}) {
  try {
    await prisma.aIUsage.create({
      data: {
        userId,
        postId: postId ?? null,
        task,
        model,
        provider,
        tokensIn: usage.tokensIn,
        tokensOut: usage.tokensOut,
        // Providers report tokens and no price, so the column from earlier versions stays at zero.
        usd: 0,
      },
    });
  } catch (error) {
    logger.error({ err: error }, "Could not record AI usage");
  }
}

export async function recordAuditLog({
  userId,
  postId,
  task,
  prompt,
  model,
  provider,
  tokens,
  moderated,
}: {
  userId?: string | null;
  postId?: string | null;
  task: string;
  prompt: string;
  model: string;
  provider: string;
  tokens: number;
  moderated: boolean;
}) {
  const hash = createHash("sha256").update(prompt).digest("hex");
  try {
    await prisma.aIAuditLog.create({
      data: {
        userId: userId ?? null,
        postId: postId ?? null,
        task,
        promptHash: hash,
        promptExcerpt: prompt.slice(0, 200),
        model,
        provider,
        tokens,
        moderated,
      },
    });
  } catch (error) {
    logger.error({ err: error }, "Could not record an AI request");
  }
}
