export type ApiErrorCode =
  | "invalid_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "payload_too_large"
  | "unsupported_media_type"
  | "unprocessable"
  | "rate_limited"
  | "budget_exceeded"
  | "payment_required"
  | "internal_error"
  | "bad_gateway"
  | "unavailable";

export type ApiIssue = { readonly path: string; readonly message: string };

type HttpErrorOptions = {
  readonly issues?: readonly ApiIssue[];
  /** Extra JSON fields for the client, for example the current version on a conflict. */
  readonly details?: Record<string, unknown>;
  readonly headers?: Record<string, string>;
  readonly cause?: unknown;
};

/**
 * An error whose message is written for the API client. Everything else a handler throws is logged
 * and answered with a generic 500, so internals never leak.
 */
export class HttpError extends Error {
  readonly issues?: readonly ApiIssue[];
  readonly details?: Record<string, unknown>;
  readonly headers?: Record<string, string>;

  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    options: HttpErrorOptions = {},
  ) {
    super(message, { cause: options.cause });
    this.name = "HttpError";
    this.issues = options.issues;
    this.details = options.details;
    this.headers = options.headers;
  }
}

export const badRequest = (message = "Invalid request", options?: HttpErrorOptions) =>
  new HttpError(400, "invalid_request", message, options);
export const unauthorized = (message = "Unauthorized") => new HttpError(401, "unauthorized", message);
export const forbidden = (message = "Forbidden") => new HttpError(403, "forbidden", message);
export const notFound = (message = "Not found") => new HttpError(404, "not_found", message);
export const conflict = (message: string, options?: HttpErrorOptions) =>
  new HttpError(409, "conflict", message, options);
export const payloadTooLarge = (message = "Request body is too large") =>
  new HttpError(413, "payload_too_large", message);
export const unsupportedMediaType = (message: string) => new HttpError(415, "unsupported_media_type", message);
export const unprocessable = (message: string, options?: HttpErrorOptions) =>
  new HttpError(422, "unprocessable", message, options);
export const badGateway = (message: string, options?: HttpErrorOptions) =>
  new HttpError(502, "bad_gateway", message, options);
export const unavailable = (message = "Service unavailable") => new HttpError(503, "unavailable", message);

/** The one error body every API route returns. */
export function errorResponse(error: HttpError) {
  return Response.json(
    { ...error.details, error: error.message, code: error.code, ...(error.issues ? { issues: error.issues } : {}) },
    { status: error.status, headers: { "Cache-Control": "private, no-store", ...error.headers } },
  );
}
