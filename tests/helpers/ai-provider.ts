import { vi } from "vitest";

type Answer =
  | { readonly text: string; readonly tokens?: readonly [number, number]; readonly finish?: string }
  | { readonly json: unknown }
  | { readonly status: number }
  | { readonly chunks: readonly string[] }
  | Error;

export type ProviderCall = {
  readonly url: string;
  readonly key: string;
  readonly body: {
    readonly model: string;
    readonly stream?: boolean;
    readonly messages: ReadonlyArray<{ readonly role: string; readonly content: string }>;
    readonly [field: string]: unknown;
  };
};

const usageOf = (tokens: readonly [number, number] = [10, 5]) => ({ prompt_tokens: tokens[0], completion_tokens: tokens[1] });
const event = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;

function toResponse(answer: Exclude<Answer, Error>, isStream: boolean): Response {
  if ("status" in answer) {
    return Response.json({ error: { message: "Incorrect API key provided: sk-secret" } }, { status: answer.status });
  }
  if ("chunks" in answer) {
    const encoder = new TextEncoder();
    return new Response(new ReadableStream({
      start(controller) {
        for (const chunk of answer.chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }));
  }
  const { text, tokens = undefined, finish = "stop" } = "json" in answer ? { text: JSON.stringify(answer.json) } : answer;
  if (!isStream) {
    return Response.json({ choices: [{ message: { content: text }, finish_reason: finish }], usage: usageOf(tokens) });
  }
  const pieces = text.match(/[\s\S]{1,8}/g) ?? [];
  return new Response(
    [
      ...pieces.map((content) => event({ choices: [{ delta: { content }, finish_reason: null }] })),
      event({ choices: [{ delta: {}, finish_reason: finish }] }),
      event({ choices: [], usage: usageOf(tokens) }),
      "data: [DONE]\n\n",
    ].join(""),
  );
}

/**
 * Stands in for the servers of the AI providers. Answers are used in order, and the last one again
 * and again. A function decides by the request. Everything else a test fetches fails.
 */
export function fakeAIProvider(...answers: ReadonlyArray<Answer | ((call: ProviderCall) => Answer)>) {
  const calls: ProviderCall[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (!url.endsWith("/chat/completions")) {
        throw new Error(`Unexpected request to ${url}`);
      }
      init?.signal?.throwIfAborted();
      const call: ProviderCall = {
        url,
        key: new Headers(init?.headers).get("authorization")?.replace("Bearer ", "") ?? "",
        body: JSON.parse(String(init?.body)),
      };
      const next = answers[Math.min(calls.push(call), answers.length) - 1];
      const answer = typeof next === "function" ? next(call) : next;
      if (answer instanceof Error) {
        throw answer;
      }
      return toResponse(answer, call.body.stream === true);
    }),
  );
  return calls;
}
