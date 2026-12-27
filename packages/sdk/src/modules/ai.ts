import { DevlogiaError, type HttpClient } from "../client";

export type AIBudget = { used: number; limit: number | null };
export type AIUsage = { tokensIn: number; tokensOut: number };
type Answer = { usage: AIUsage; budget: AIBudget };

export type WriteInput = {
  action: "draft" | "continue" | "rewrite_clarity" | "rewrite_concise" | "translate_en" | "translate_id";
  title?: string;
  summary?: string;
  content?: string;
  /** The text to rewrite or translate. */
  selection?: string;
  /** Wishes about tone and style. */
  instructions?: string;
};

type WriteEvent = { type: "text"; text: string } | { type: "error"; error: string } | { type: "done" };

export type TranslateInput = {
  targetLanguage: "id" | "es" | "fr" | "de" | "ja" | "en" | "zh";
  title?: string;
  summary?: string;
  /** At most 6,000 characters. Send longer texts in parts. */
  contentMdx?: string;
};

/** Every method needs the scope `ai:use`, and counts towards the limit of the account of the key. */
export class AIModule {
  constructor(private readonly client: HttpClient) {}

  /** Text while it is written: `for await (const piece of sdk.ai.write(...))`. */
  async *write(input: WriteInput, options: { signal?: AbortSignal } = {}): AsyncGenerator<string> {
    const response = await this.client.send("POST", "/api/ai/writer", { body: input, signal: options.signal });
    const decoder = new TextDecoder();
    let rest = "";
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      rest += decoder.decode(chunk, { stream: true });
      const lines = rest.split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines.filter(Boolean)) {
        const event = JSON.parse(line) as WriteEvent;
        if (event.type === "text") {
          yield event.text;
        } else if (event.type === "error") {
          throw new DevlogiaError(event.error, 502, "bad_gateway");
        }
      }
    }
  }

  /** Sentences that could be better, each with a replacement. */
  improve(input: { content: string; style?: "guide" | "devlog" | "note" }) {
    return this.client.request<Answer & { suggestions: Array<{ before: string; after: string; reason: string }> }>("POST", "/api/ai/improve", { body: input });
  }

  outline(input: { title: string; summary?: string; tags?: string[]; content?: string }) {
    return this.client.request<Answer & { mdx: string; sections: Array<{ heading: string; points: string[] }> }>("POST", "/api/ai/outline", { body: input });
  }

  /** Titles, a summary, a free address and tags for an article. */
  describe(input: { title?: string; summary?: string; content: string }) {
    return this.client.request<Answer & { suggestion: { titles: string[]; summary: string; slug: string; tags: string[] } }>("POST", "/api/ai/seo", { body: input });
  }

  translate(input: TranslateInput) {
    return this.client.request<Answer & { title?: string; summary?: string; contentMdx?: string }>("POST", "/api/ai/translate", { body: input });
  }
}
