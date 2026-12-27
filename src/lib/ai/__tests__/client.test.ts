import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { z } from "zod";

import { AIError, completeJson, completeText, streamText, type AIOutcome } from "@/lib/ai/client";
import { aiConnections, isAIConfigured } from "@/lib/ai/config";

import { fakeAIProvider } from "../../../../tests/helpers/ai-provider";

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const VARIABLES = [
  "AI_PROVIDER", "AI_FALLBACK_PROVIDERS", "AI_API_KEY", "OPENAI_API_KEY", "GROQ_API_KEY", "HF_API_KEY", "AI_MODEL", "AI_MODEL_WRITER",
  "OPENAI_MODEL", "GROQ_MODEL", "HF_MODEL", "AI_OPENAI_BASE_URL", "OPENAI_BASE_URL", "GROQ_BASE_URL", "AI_TEMPERATURE", "AI_MAX_TOKENS",
];
const configure = (variables: Record<string, string>) => {
  for (const [name, value] of Object.entries(variables)) {
    vi.stubEnv(name, value);
  }
};

beforeEach(() => {
  for (const name of VARIABLES) {
    vi.stubEnv(name, "");
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const prompt = { system: "Be brief.", input: "Hello" };

async function readAll(stream: AsyncGenerator<string, AIOutcome>) {
  const pieces: string[] = [];
  for (;;) {
    const { done, value } = await stream.next();
    if (done) {
      return { pieces, outcome: value };
    }
    pieces.push(value);
  }
}

describe("configuration", () => {
  test("without a provider or without its key there is no AI", () => {
    expect(isAIConfigured()).toBe(false);
    configure({ AI_PROVIDER: "openai" });
    expect(isAIConfigured()).toBe(false);
    configure({ AI_PROVIDER: "something", AI_API_KEY: "key" });
    expect(isAIConfigured()).toBe(false);
    configure({ AI_PROVIDER: "openai" });
    expect(isAIConfigured()).toBe(true);
  });

  test("the general key and model belong to the main provider only", () => {
    configure({ AI_PROVIDER: "openai", AI_API_KEY: "general", AI_MODEL: "big", AI_FALLBACK_PROVIDERS: "groq, huggingface, openai, unknown", HF_API_KEY: "hf-key" });
    // Groq has no key of its own. Sending it the key of OpenAI would give the key away.
    expect(aiConnections().map(({ provider, apiKey, model }) => [provider, apiKey, model])).toEqual([
      ["openai", "general", "big"],
      ["hf", "hf-key", "openai/gpt-oss-120b"],
    ]);
  });

  test("addresses and models can be changed per provider", () => {
    configure({ AI_PROVIDER: "openai", OPENAI_API_KEY: "k", OPENAI_MODEL: "local", AI_MODEL: "ignored", AI_OPENAI_BASE_URL: "http://localhost:11434/v1/" });
    expect(aiConnections()).toMatchObject([{ baseUrl: "http://localhost:11434/v1", model: "local" }]);
  });
});

describe("one answer", () => {
  test("sends the task and the text apart, and returns what was used", async () => {
    configure({ AI_PROVIDER: "groq", GROQ_API_KEY: "groq-key", AI_MAX_TOKENS: "500" });
    const calls = fakeAIProvider({ text: " Hi ", tokens: [11, 7] });
    expect(await completeText(prompt)).toEqual({
      text: "Hi",
      provider: "groq",
      model: "openai/gpt-oss-120b",
      usage: { tokensIn: 11, tokensOut: 7 },
      isCutOff: false,
    });
    expect(calls[0]).toEqual({
      url: "https://api.groq.com/openai/v1/chat/completions",
      key: "groq-key",
      body: {
        model: "openai/gpt-oss-120b",
        messages: [{ role: "system", content: "Be brief." }, { role: "user", content: "Hello" }],
        max_completion_tokens: 500,
      },
    });
  });

  test("a busy provider is asked twice, then the next one", async () => {
    configure({ AI_PROVIDER: "openai", AI_API_KEY: "a", AI_FALLBACK_PROVIDERS: "groq", GROQ_API_KEY: "b" });
    const calls = fakeAIProvider({ status: 429 }, { status: 503 }, { text: "From the second" });
    expect(await completeText(prompt)).toMatchObject({ provider: "groq", text: "From the second" });
    expect(calls.map(({ key }) => key)).toEqual(["a", "a", "b"]);
  });

  test("a wrong key is not repeated, and its message is not passed on", async () => {
    configure({ AI_PROVIDER: "openai", AI_API_KEY: "a" });
    const calls = fakeAIProvider({ status: 401 });
    const error = await completeText(prompt).catch((cause: unknown) => cause as Error);
    expect(error).toBeInstanceOf(AIError);
    expect((error as Error).message).toBe("Status 401");
    expect(calls).toHaveLength(1);
  });

  test("an answer that was cut off says so", async () => {
    configure({ AI_PROVIDER: "openai", AI_API_KEY: "a" });
    fakeAIProvider({ text: "Half a", finish: "length" });
    expect((await completeText(prompt)).isCutOff).toBe(true);
  });

  test("nothing else is asked after somebody pressed stop", async () => {
    configure({ AI_PROVIDER: "openai", AI_API_KEY: "a", AI_FALLBACK_PROVIDERS: "groq", GROQ_API_KEY: "b" });
    const calls = fakeAIProvider({ text: "Too late" });
    await expect(completeText(prompt, { signal: AbortSignal.abort() })).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});

describe("answers with a schema", () => {
  const schema = z.object({ titles: z.array(z.string()).min(1) });
  beforeEach(() => configure({ AI_PROVIDER: "openai", AI_API_KEY: "a" }));

  test("are validated, also inside a code fence", async () => {
    const calls = fakeAIProvider({ text: '```json\n{"titles":["One"]}\n```' });
    expect((await completeJson("titles", schema, prompt)).data).toEqual({ titles: ["One"] });
    expect(calls[0].body.response_format).toMatchObject({ type: "json_schema", json_schema: { name: "titles" } });
    expect(calls[0].body.messages[0].content).toContain('"titles"');
  });

  test("get one more try, which is told what was wrong", async () => {
    const calls = fakeAIProvider({ json: { titles: [] } }, { json: { titles: ["Two"] } });
    const answer = await completeJson("titles", schema, prompt);
    expect(answer).toMatchObject({ data: { titles: ["Two"] }, usage: { tokensIn: 20, tokensOut: 10 } });
    expect(calls[1].body.messages[1].content).toContain("titles");
    expect(calls[1].body.messages[1].content).toContain("could not be used");
  });

  test("fail when they never fit, and what they cost is known", async () => {
    fakeAIProvider({ text: "Sorry, I cannot do that." });
    await expect(completeJson("titles", schema, prompt)).rejects.toMatchObject({ name: "AIError", usage: { tokensIn: 20, tokensOut: 10 } });
  });
});

describe("streams", () => {
  beforeEach(() => configure({ AI_PROVIDER: "openai", AI_API_KEY: "a", AI_FALLBACK_PROVIDERS: "groq", GROQ_API_KEY: "b" }));

  test("arrive in pieces and end with what was used", async () => {
    const calls = fakeAIProvider({ text: "A text that takes a while.", tokens: [30, 9] });
    const { pieces, outcome } = await readAll(streamText(prompt));
    expect(pieces.length).toBeGreaterThan(2);
    expect(pieces.join("")).toBe("A text that takes a while.");
    expect(outcome).toEqual({ provider: "openai", model: "gpt-6-luna", usage: { tokensIn: 30, tokensOut: 9 }, isCutOff: false });
    expect(calls[0].body).toMatchObject({ stream: true, stream_options: { include_usage: true } });
  });

  test("may be cut anywhere on their way, even inside a character", async () => {
    const whole = new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Größe ⟦1⟧"}}]}\r\n\r\ndata: [DONE]\r\n\r\n');
    vi.stubGlobal("fetch", async () =>
      new Response(new ReadableStream({
        start(controller) {
          for (const byte of whole) controller.enqueue(Uint8Array.of(byte));
          controller.close();
        },
      })),
    );
    const { pieces, outcome } = await readAll(streamText(prompt));
    expect(pieces).toEqual(["Größe ⟦1⟧"]);
    // This server does not say how much was used.
    expect(outcome.usage).toEqual({ tokensIn: 4, tokensOut: 3 });
  });

  test("move to the next provider only while nothing has arrived", async () => {
    fakeAIProvider({ chunks: ["data: [DONE]\n\n"] }, { text: "Second provider" });
    expect((await readAll(streamText(prompt))).outcome.provider).toBe("groq");

    const calls = fakeAIProvider({ chunks: ['data: {"choices":[{"delta":{"content":"First half"}}]}\n\n', "data: broken\n\n"] }, { text: "Other text" });
    const stream = streamText(prompt);
    expect((await stream.next()).value).toBe("First half");
    await expect(stream.next()).rejects.toMatchObject({ name: "AIError", usage: { tokensOut: 3 } });
    expect(calls).toHaveLength(1);
  });

  test("end when a provider goes silent", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("fetch", async (_url: string, { signal }: RequestInit) =>
        new Response(new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Then nothing"}}]}\n\n'));
            signal?.addEventListener("abort", () => controller.error(signal.reason));
          },
        })),
      );
      const stream = streamText(prompt);
      expect((await stream.next()).value).toBe("Then nothing");
      const next = expect(stream.next()).rejects.toThrow("The provider went silent");
      await vi.advanceTimersByTimeAsync(26_000);
      await next;
    } finally {
      vi.useRealTimers();
    }
  });
});
