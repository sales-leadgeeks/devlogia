/** A non-2xx API response. `message` is safe to show: API routes return user-facing errors. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** `fetch` that parses JSON and turns error responses into an `ApiError` with the API's message. */
export async function fetchJson<T>(input: string, init?: RequestInit): Promise<T> {
  const response = await fetch(input, init);
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
        ? body.error
        : `Request failed (${response.status})`;
    throw new ApiError(message, response.status, body);
  }

  return body as T;
}

/** Sends JSON and reads JSON. */
export function sendJson<T = { success: true }>(method: "POST" | "PUT" | "PATCH" | "DELETE", input: string, body?: unknown) {
  return fetchJson<T>(input, {
    method,
    credentials: "same-origin",
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
}
