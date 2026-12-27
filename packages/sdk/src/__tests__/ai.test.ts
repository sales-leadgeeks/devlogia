import { describe, expect, test } from "vitest";

import { DevlogiaSDK } from "../index";

const sdkWith = (answer: () => Response) => new DevlogiaSDK({ baseUrl: "https://blog.example.com", token: "key", fetcher: (async () => answer()) as typeof fetch });

/** A stream that arrives in pieces of a few bytes, cut anywhere. */
function inPieces(text: string) {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let index = 0; index < bytes.length; index += 5) {
        controller.enqueue(bytes.slice(index, index + 5));
      }
      controller.close();
    },
  });
}

async function collect(pieces: AsyncIterable<string>) {
  const found: string[] = [];
  for await (const piece of pieces) {
    found.push(piece);
  }
  return found;
}

describe("write()", () => {
  test("gives the text piece by piece", async () => {
    const events = [{ type: "text", text: "Größe " }, { type: "text", text: "matters" }, { type: "done" }];
    const sdk = sdkWith(() => new Response(inPieces(events.map((event) => `${JSON.stringify(event)}\n`).join(""))));
    expect(await collect(sdk.ai.write({ action: "draft", title: "Size" }))).toEqual(["Größe ", "matters"]);
  });

  test("throws when the answer breaks off", async () => {
    const sdk = sdkWith(() => new Response(inPieces('{"type":"text","text":"Half"}\n{"type":"error","error":"The connection broke."}\n')));
    await expect(collect(sdk.ai.write({ action: "draft", title: "Size" }))).rejects.toMatchObject({ message: "The connection broke.", status: 502 });
  });

  test("throws before anything is written when the budget is used up", async () => {
    const sdk = sdkWith(() => Response.json({ error: "Used up", code: "budget_exceeded" }, { status: 402 }));
    await expect(collect(sdk.ai.write({ action: "draft", title: "Size" }))).rejects.toMatchObject({ code: "budget_exceeded" });
  });
});
