import type { AIBudget } from "@/lib/ai/budget";
import type { AIUsage } from "@/lib/ai/client";

/** What a streamed answer is made of: one JSON object per line. */
export type AIEvent =
  | { readonly type: "text"; readonly text: string }
  | {
      readonly type: "done";
      readonly usage: AIUsage;
      readonly budget: AIBudget;
      /** The answer ends in the middle because it became too long. */
      readonly isCutOff: boolean;
      /** Links in the answer that were not in the text it is about. */
      readonly newLinks: readonly string[];
    }
  | { readonly type: "error"; readonly error: string };

/** Sends events as they come. `stop` ends the work when the reader goes away. */
export function eventResponse(events: AsyncGenerator<AIEvent>, stop: () => void): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await events.next();
      if (done) {
        controller.close();
      } else {
        controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
      }
    },
    async cancel() {
      stop();
      await events.return(undefined);
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      // Proxies and compression would otherwise collect the pieces and send them at once.
      "Cache-Control": "private, no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}

/** Reads the events of `eventResponse` in the browser. */
export async function* readEvents(response: Response): AsyncGenerator<AIEvent> {
  if (!response.body) {
    return;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      rest += decoder.decode(value, { stream: !done });
      const lines = rest.split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        if (line) {
          yield JSON.parse(line) as AIEvent;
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
