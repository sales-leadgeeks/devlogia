/** Handlers differ in their params type; `never` accepts all of them. */
type Handler = (request: Request, context: never) => Promise<Response>;

type CallOptions = {
  readonly method?: string;
  readonly path?: string;
  readonly params?: Record<string, unknown>;
  readonly body?: unknown;
  readonly headers?: Record<string, string>;
};

/** Calls a route handler the way Next does and returns the parsed response. */
export async function call(handler: Handler, options: CallOptions = {}) {
  const hasBody = options.body !== undefined;
  const request = new Request(`https://devlogia.test${options.path ?? "/api/test"}`, {
    method: options.method ?? (hasBody ? "POST" : "GET"),
    headers: { ...(hasBody ? { "Content-Type": "application/json" } : {}), ...options.headers },
    body: hasBody ? (typeof options.body === "string" ? options.body : JSON.stringify(options.body)) : undefined,
  });
  const response = await handler(request, { params: Promise.resolve(options.params ?? {}) } as never);
  const text = await response.text();

  const type = response.headers.get("content-type") ?? "";
  return {
    status: response.status,
    headers: response.headers,
    // A stream of events has one JSON object per line.
    body: type.includes("ndjson")
      ? text.split("\n").filter(Boolean).map((line) => JSON.parse(line))
      : type.includes("json")
        ? JSON.parse(text)
        : text,
  };
}
