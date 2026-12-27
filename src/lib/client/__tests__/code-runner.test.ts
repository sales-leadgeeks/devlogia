import { afterEach, expect, test, vi } from "vitest";

import { runInSandbox } from "@/lib/client/code-runner";

afterEach(() => vi.useRealTimers());

const frame = () => document.querySelector("iframe")!;
const say = (data: unknown, source: MessageEventSource | null = frame().contentWindow) => window.dispatchEvent(new MessageEvent("message", { data, source }));

test("the code goes into a frame without access to the site, and only its answer counts", async () => {
  const running = runInSandbox("console.log(1)");
  expect(frame().getAttribute("sandbox")).toBe("allow-scripts");
  const post = vi.spyOn(frame().contentWindow!, "postMessage");
  say({ id: "ready" });
  const [{ id, code }] = post.mock.calls[0] as unknown as [{ id: string; code: string }];
  expect(code).toBe("console.log(1)");

  // Another window, and another run.
  say({ id, logs: [{ type: "log", text: "forged" }] }, window);
  say({ id: "other", logs: [] });
  say({ id, logs: [{ type: "log", text: "1" }], error: null, durationMs: 2 });
  expect(await running).toEqual({ logs: [{ type: "log", text: "1" }], error: null, durationMs: 2 });
  expect(document.querySelector("iframe")).toBeNull();
});

test("a sandbox that never answers does not keep the page waiting", async () => {
  vi.useFakeTimers();
  const running = runInSandbox("while (true) {}");
  vi.advanceTimersByTime(8_000);
  expect((await running).error).toContain("did not answer");
  expect(document.querySelector("iframe")).toBeNull();
});
