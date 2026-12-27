import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { generateEmbedding, isEmbeddingEnabled } from "@/lib/ai/embeddings";

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));

beforeEach(() => {
  for (const name of ["AI_PROVIDER", "AI_FALLBACK_PROVIDERS", "AI_API_KEY", "OPENAI_API_KEY", "GROQ_API_KEY", "HF_API_KEY", "AI_MODEL", "AI_MODEL_EMBEDDING"]) {
    vi.stubEnv(name, "");
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function answerWith(body: unknown, status = 200) {
  const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => Response.json(body, { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

test("uses a model for embeddings, whatever model writes texts", async () => {
  vi.stubEnv("AI_PROVIDER", "openai");
  vi.stubEnv("AI_API_KEY", "key");
  vi.stubEnv("AI_MODEL", "gpt-6-luna");
  const fetchMock = answerWith({ data: [{ embedding: [3, 4] }] });
  expect(await generateEmbedding("Some  text")).toEqual({ vector: [0.6, 0.8], model: "text-embedding-3-small", provider: "openai" });
  expect(fetchMock.mock.calls[0][0]).toBe("https://api.openai.com/v1/embeddings");
  expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({ input: "Some text", model: "text-embedding-3-small" });
});

test("a provider without embeddings leaves the work to one that has them", async () => {
  vi.stubEnv("AI_PROVIDER", "groq");
  vi.stubEnv("GROQ_API_KEY", "key");
  expect(isEmbeddingEnabled()).toBe(false);
  expect(await generateEmbedding("Text")).toBeNull();
  vi.stubEnv("AI_FALLBACK_PROVIDERS", "hf");
  vi.stubEnv("HF_API_KEY", "hf-key");
  const fetchMock = answerWith([[0, 2]]);
  expect(await generateEmbedding("Text")).toMatchObject({ vector: [0, 1], provider: "hf" });
  expect(fetchMock.mock.calls[0][0]).toContain("/sentence-transformers/all-MiniLM-L6-v2/pipeline/feature-extraction");
});

test("no answer means no vector, never an invented one", async () => {
  vi.stubEnv("AI_PROVIDER", "openai");
  vi.stubEnv("AI_API_KEY", "key");
  answerWith({ error: "no" }, 401);
  expect(await generateEmbedding("Text")).toBeNull();
  answerWith({ data: [] });
  expect(await generateEmbedding("Text")).toBeNull();
});
