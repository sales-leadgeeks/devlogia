import { afterEach, expect, test, vi } from "vitest";

import { logtailStream } from "@/lib/logging/logtail";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("lines that arrive during a request go together with the next one", async () => {
  const requests: Array<{ url: string; key: string | null; lines: unknown[] }> = [];
  let answer = () => {};
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    requests.push({ url, key: new Headers(init.headers).get("authorization"), lines: JSON.parse(String(init.body)) });
    return new Promise<Response>((resolve) => (answer = () => resolve(new Response(null, { status: 202 }))));
  });
  const stream = logtailStream("token", "https://logs.example");
  for (const number of [1, 2, 3]) {
    stream.write(`{"number":${number}}\n`);
  }
  await vi.waitFor(() => expect(requests).toHaveLength(1));
  answer();
  await vi.waitFor(() => expect(requests).toHaveLength(2));
  expect(requests).toEqual([
    { url: "https://logs.example", key: "Bearer token", lines: [{ number: 1 }] },
    { url: "https://logs.example", key: "Bearer token", lines: [{ number: 2 }, { number: 3 }] },
  ]);
  answer();
});

test("a service that does not answer is mentioned once, and nothing breaks", async () => {
  const fetchMock = vi.fn(async () => new Response(null, { status: 403 }));
  vi.stubGlobal("fetch", fetchMock);
  const complaint = vi.spyOn(process.stderr, "write").mockReturnValue(true);
  const stream = logtailStream("wrong", "");
  stream.write("{}");
  await vi.waitFor(() => expect(complaint).toHaveBeenCalledOnce());
  stream.write("{}");
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(fetchMock).toHaveBeenCalledWith("https://in.logtail.com", expect.anything());
  expect(complaint).toHaveBeenCalledOnce();
  expect(String(complaint.mock.calls[0][0])).toBe("Could not send logs to Logtail: Logtail answered 403\n");
});
