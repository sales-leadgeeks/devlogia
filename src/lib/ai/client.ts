import { z } from "zod";

import { aiConnections, type AIConnection } from "@/lib/ai/config";
import { logger } from "@/lib/logger";

export type AIUsage = { readonly tokensIn: number; readonly tokensOut: number };

/** What is known once an answer is complete. */
export type AIOutcome = {
  readonly provider: string;
  readonly model: string;
  readonly usage: AIUsage;
  /** The provider stopped because the answer became too long. */
  readonly isCutOff: boolean;
};

export type AIPrompt = {
  /** What the model has to do. Comes from this code, never from a text somebody wrote. */
  readonly system: string;
  /** What it works with. */
  readonly input: string;
  readonly maxTokens?: number;
};

type Options = { readonly signal?: AbortSignal };

/** No provider gave a usable answer. The message is for the log, not for people. */
export class AIError extends Error {
  constructor(
    message: string,
    readonly usage: AIUsage = { tokensIn: 0, tokensOut: 0 },
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "AIError";
  }
}

const DEFAULT_MAX_TOKENS = 2_000;
/** Routes may take 60 seconds, which leaves time for a second try or a second provider. */
const ANSWER_TIMEOUT_MS = 28_000;
/** A stream may take long as a whole, but not between two pieces. */
const SILENCE_TIMEOUT_MS = 25_000;
const RETRY_DELAY_MS = 400;

const isWorthRepeating = (status: number) => status === 408 || status === 429 || status >= 500;

/** Providers count tokens. When one does not say how many, four characters per token is close enough. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4);

const usageSchema = z
  .object({ prompt_tokens: z.number().catch(0), completion_tokens: z.number().catch(0) })
  .transform(({ prompt_tokens, completion_tokens }): AIUsage => ({ tokensIn: prompt_tokens, tokensOut: completion_tokens }));

const answerSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullish() }), finish_reason: z.string().nullish() })).min(1),
  usage: usageSchema.nullish().catch(null),
});

const chunkSchema = z.object({
  choices: z
    .array(z.object({ delta: z.object({ content: z.string().nullish() }).nullish(), finish_reason: z.string().nullish() }))
    .catch([]),
  usage: usageSchema.nullish().catch(null),
});

type JsonFormat = { readonly name: string; readonly schema: unknown };

function toBody({ provider, model }: AIConnection, { system, input, maxTokens }: AIPrompt, isStream: boolean, json?: JsonFormat) {
  const limit = maxTokens ?? (Number(process.env.AI_MAX_TOKENS) || DEFAULT_MAX_TOKENS);
  const temperature = process.env.AI_TEMPERATURE?.trim();
  return JSON.stringify({
    model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: input },
    ],
    // OpenAI and Groq replaced `max_tokens`; the other servers with this protocol still use it.
    ...(provider === "hf" || process.env.AI_OPENAI_BASE_URL?.trim() ? { max_tokens: limit } : { max_completion_tokens: limit }),
    // Several models refuse any temperature but their own, so it is only sent when somebody sets one.
    ...(temperature ? { temperature: Number(temperature) } : {}),
    ...(isStream ? { stream: true, stream_options: { include_usage: true } } : {}),
    ...(json ? { response_format: { type: "json_schema", json_schema: { name: json.name, schema: json.schema } } } : {}),
  });
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One request to one provider, repeated once when it is busy. */
async function send(connection: AIConnection, body: string, signal: AbortSignal): Promise<Response> {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(`${connection.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${connection.apiKey}` },
      body,
      signal,
    });
    if (response.ok) {
      return response;
    }
    // The body of an error can repeat the text or parts of the key, so only the status is kept.
    await response.body?.cancel();
    if (attempt === 2 || !isWorthRepeating(response.status)) {
      throw new AIError(`Status ${response.status}`);
    }
    await wait(RETRY_DELAY_MS);
  }
}

/** Asks one provider after the other until `work` succeeds with one. */
async function withFallback<T>(signal: AbortSignal | undefined, work: (connection: AIConnection) => Promise<T>): Promise<T> {
  let lastError: unknown = new AIError("No AI provider is configured");
  for (const connection of aiConnections()) {
    try {
      return await work(connection);
    } catch (error) {
      if (signal?.aborted) {
        throw error;
      }
      logger.warn({ provider: connection.provider, model: connection.model, reason: (error as Error).message }, "AI provider did not answer");
      lastError = error;
    }
  }
  throw lastError;
}

type Answer = AIOutcome & { readonly text: string };

async function ask(connection: AIConnection, prompt: AIPrompt, { signal }: Options, json?: JsonFormat): Promise<Answer> {
  const timeout = AbortSignal.timeout(ANSWER_TIMEOUT_MS);
  const response = await send(connection, toBody(connection, prompt, false, json), signal ? AbortSignal.any([signal, timeout]) : timeout);
  const parsed = answerSchema.safeParse(await response.json());
  const text = parsed.data?.choices[0]?.message.content?.trim();
  if (!parsed.success || !text) {
    throw new AIError("The answer was empty or had an unknown form");
  }
  return {
    text,
    provider: connection.provider,
    model: connection.model,
    usage: parsed.data.usage ?? { tokensIn: estimateTokens(prompt.system + prompt.input), tokensOut: estimateTokens(text) },
    isCutOff: parsed.data.choices[0].finish_reason === "length",
  };
}

/** The complete answer as text. */
export const completeText = (prompt: AIPrompt, options: Options = {}): Promise<Answer> =>
  withFallback(options.signal, (connection) => ask(connection, prompt, options));

const withoutCodeFence = (text: string) => text.replace(/^```(?:json)?\s*\n?/i, "").replace(/\n?```\s*$/, "");

function readJson<T>(schema: z.ZodType<T>, text: string): { data: T } | { problem: string } {
  let value: unknown;
  try {
    value = JSON.parse(withoutCodeFence(text));
  } catch {
    return { problem: "It was not valid JSON." };
  }
  const result = schema.safeParse(value);
  return result.success ? { data: result.data } : { problem: z.prettifyError(result.error) };
}

/**
 * An answer in the form of a Zod schema. A model that gets the form wrong is told what is wrong and
 * may try once more. An answer that still does not fit is an error, never half of a result.
 */
export function completeJson<T>(name: string, schema: z.ZodType<T>, prompt: AIPrompt, options: Options = {}): Promise<AIOutcome & { readonly data: T }> {
  const format = { name, schema: z.toJSONSchema(schema, { io: "input" }) };
  const system = `${prompt.system}\n\nAnswer with JSON only. It has to follow this JSON schema:\n${JSON.stringify(format.schema)}`;
  // Counts every attempt, also those of a provider that failed in the end.
  const usage = { tokensIn: 0, tokensOut: 0 };
  return withFallback(options.signal, async (connection) => {
    let input = prompt.input;
    let problem = "";
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const answer = await ask(connection, { ...prompt, system, input }, options, format);
      usage.tokensIn += answer.usage.tokensIn;
      usage.tokensOut += answer.usage.tokensOut;
      const result = readJson(schema, answer.text);
      if ("data" in result) {
        return { data: result.data, provider: answer.provider, model: answer.model, usage, isCutOff: false };
      }
      problem = result.problem;
      input = `${prompt.input}\n\nYour last answer could not be used. ${problem}\nAnswer again with JSON that follows the schema.`;
    }
    throw new AIError(`The answer does not fit the schema ${name}`, usage);
  });
}

/** Splits a stream of server-sent events into the data of each event. */
async function* readServerEvents(body: ReadableStream<Uint8Array>, onPiece: () => void): AsyncGenerator<string> {
  const reader = body.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>).getReader();
  let rest = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      onPiece();
      rest += value ?? (done ? "\n" : "");
      const lines = rest.split(/\r?\n/);
      rest = lines.pop() ?? "";
      for (const line of lines) {
        if (line.startsWith("data:")) {
          yield line.slice(5).trim();
        }
      }
      if (done) {
        return;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

/**
 * The answer piece by piece, as it is written. Another provider takes over only while nothing has
 * arrived yet: two halves of different answers would not fit together.
 */
export async function* streamText(prompt: AIPrompt, { signal }: Options = {}): AsyncGenerator<string, AIOutcome> {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expectMore = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stop.abort(new AIError("The provider went silent")), SILENCE_TIMEOUT_MS);
  };
  const combined = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;

  let text = "";
  let usage: AIUsage | null = null;
  let isCutOff = false;
  const estimate = (): AIUsage => ({ tokensIn: estimateTokens(prompt.system + prompt.input), tokensOut: estimateTokens(text) });

  function readPiece(data: string) {
    const chunk = chunkSchema.safeParse(JSON.parse(data));
    if (!chunk.success) {
      throw new AIError("A piece of the answer had an unknown form");
    }
    usage = chunk.data.usage ?? usage;
    const [choice] = chunk.data.choices;
    isCutOff ||= choice?.finish_reason === "length";
    return choice?.delta?.content ?? "";
  }

  try {
    const { connection, events, first } = await withFallback(signal, async (connection) => {
      expectMore();
      const response = await send(connection, toBody(connection, prompt, true), combined);
      if (!response.body) {
        throw new AIError("The answer had no body");
      }
      const events = readServerEvents(response.body, expectMore);
      for (;;) {
        const { done, value } = await events.next();
        if (done || value === "[DONE]") {
          throw new AIError("The answer was empty");
        }
        const first = readPiece(value);
        if (first) {
          return { connection, events, first };
        }
      }
    });

    text = first;
    yield first;
    for await (const data of events) {
      if (data === "[DONE]") {
        break;
      }
      const piece = readPiece(data);
      if (piece) {
        text += piece;
        yield piece;
      }
    }
    return { provider: connection.provider, model: connection.model, usage: usage ?? estimate(), isCutOff };
  } catch (error) {
    // What was written until now has been paid for.
    throw new AIError((error as Error).message, text ? (usage ?? estimate()) : undefined, { cause: error });
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
}
