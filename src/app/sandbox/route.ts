/**
 * Runs the JavaScript samples of articles, away from everything that matters.
 *
 * The article opens this page in an invisible frame and sends it the code. `sandbox` without
 * `allow-same-origin` gives the page an origin of its own, even when somebody opens it directly: it
 * has no cookies, no storage and no access to the article. The policy also blocks all network
 * traffic. The code itself runs in a worker, so an endless loop can be stopped.
 */
const POLICY = [
  "sandbox allow-scripts",
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' blob:",
  "worker-src blob:",
  "frame-ancestors 'self'",
].join("; ");

const TIMEOUT_MS = 3000;

const WORKER = `
const show = (value) => {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.name + ": " + value.message;
  try { return JSON.stringify(value, null, 2) ?? String(value); } catch { return String(value); }
};
const logs = [];
const write = (type) => (...args) => { if (logs.length < 200) logs.push({ type, text: args.map(show).join(" ").slice(0, 5000) }); };
self.console = { log: write("log"), info: write("log"), debug: write("log"), table: write("log"), warn: write("warn"), error: write("error") };
self.onmessage = async ({ data }) => {
  const started = performance.now();
  let error = null;
  try {
    const AsyncFunction = (async () => {}).constructor;
    await new AsyncFunction('"use strict";\\n' + data)();
  } catch (cause) { error = show(cause); }
  self.postMessage({ logs, error, durationMs: performance.now() - started });
};`;

const PAGE = `<!doctype html><meta charset="utf-8"><title>Code sandbox</title><script>
const source = ${JSON.stringify(WORKER)};
addEventListener("message", ({ source: sender, data }) => {
  if (sender !== parent || !data || typeof data.code !== "string") return;
  const worker = new Worker(URL.createObjectURL(new Blob([source], { type: "text/javascript" })));
  const finish = (result) => { clearTimeout(timer); worker.terminate(); parent.postMessage({ id: data.id, ...result }, "*"); };
  const timer = setTimeout(() => finish({ logs: [], error: "Stopped after ${TIMEOUT_MS / 1000} seconds", durationMs: ${TIMEOUT_MS} }), ${TIMEOUT_MS});
  worker.onmessage = ({ data: result }) => finish(result);
  worker.onerror = (event) => finish({ logs: [], error: event.message || "The code could not be run", durationMs: 0 });
  worker.postMessage(data.code);
});
parent.postMessage({ id: "ready" }, "*");
</script>`;

export function GET() {
  return new Response(PAGE, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": POLICY,
      "Cache-Control": "public, max-age=3600",
    },
  });
}
