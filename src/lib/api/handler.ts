import { z } from "zod";

import {
  badRequest,
  errorResponse,
  forbidden,
  HttpError,
  notFound,
  payloadTooLarge,
  unauthorized,
  unavailable,
  conflict,
} from "@/lib/api/errors";
import { auth, loadActiveUser, type SessionWithUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { withRequest, type RequestInfo } from "@/lib/logging/context";
import { recordRequest, routeLabel } from "@/lib/metrics";
import { buildRateLimitHeaders, checkRateLimit, isRateLimitBypassed, resolveRateLimitKey } from "@/lib/ratelimit";
import { can, grantScope, type Action, type GlobalAction, type OwnableAction, type OwnedResource } from "@/lib/rbac";
import type { ApiKeyRecord, ApiKeyScope } from "@/lib/security/api-key-scopes";
import { verifyApiKey } from "@/lib/security/api-keys";
import { isCrossSiteWrite } from "@/lib/security/origin";

export type SessionUser = SessionWithUser["user"];

/**
 * Who may call a route:
 * - `public`: anyone; the session is not even read
 * - `optional`: anyone; `user` is set when signed in
 * - `session`: any active signed-in user. For actions a role may only do on its own resources, load
 *   the resource and call `authorize(user, action, resource)` in the handler
 * - an action: only roles that hold it
 */
type Access = "public" | "optional" | "session" | GlobalAction;

type SessionUserFor<A extends Access> = A extends "public"
  ? null
  : A extends "optional"
    ? SessionUser | null
    : SessionUser;

/** Scopes an environment key may use: it belongs to no account, so nothing that is attributed to one. */
const ACCOUNTLESS_SCOPES = ["posts:read", "analytics:read", "federation:sync"] as const satisfies ApiKeyScope[];
type AccountlessScope = (typeof ACCOUNTLESS_SCOPES)[number];

/** Routes that accept environment keys have to handle a request without a user. */
type UserFor<A extends Access, S extends ApiKeyScope | undefined> = S extends AccountlessScope
  ? SessionUserFor<A> | null
  : SessionUserFor<A>;

type RateLimitRule = {
  readonly name: string;
  readonly limit: number;
  readonly windowMs: number;
  /** `user` counts per account (needs a signed-in user); `ip` per client address. Default `ip`. */
  readonly by?: "ip" | "user";
};

type RouteOptions<A extends Access, S extends ApiKeyScope | undefined, P, Q, B> = {
  readonly access: A;
  readonly params?: z.ZodType<P>;
  readonly query?: z.ZodType<Q>;
  readonly body?: z.ZodType<B>;
  readonly maxBodyBytes?: number;
  readonly rateLimit?: RateLimitRule;
  /** Runs first, for checks that do not depend on the caller, such as a feature that is off. */
  readonly precondition?: () => void;
  /** Set to false for routes that still work without a database. */
  readonly requiresDatabase?: boolean;
  /**
   * Also accept an API key holding this scope, sent as `Authorization: Bearer <key>` or `X-Api-Key`.
   * The request then acts as the account that issued the key, so the role check still applies and a
   * key can never do more than its owner. Routes without this option ignore API keys.
   */
  readonly apiKeyScope?: S;
};

export type RouteContext<A extends Access, S extends ApiKeyScope | undefined, P, Q, B> = {
  readonly request: Request;
  readonly user: UserFor<A, S>;
  readonly params: P;
  readonly query: Q;
  readonly body: B;
  readonly apiKey: ApiKeyRecord | null;
};

type NextRouteContext = { params: Promise<unknown> };

const DEFAULT_MAX_BODY_BYTES = 256 * 1024;

export function invalidInput(error: z.ZodError) {
  const issues = error.issues.map((issue) => ({ path: issue.path.map(String).join("."), message: issue.message }));
  const [first] = issues;
  const message = first ? (first.path ? `${first.path}: ${first.message}` : first.message) : "Invalid request";
  return badRequest(message, { issues });
}

function parseWith<T>(schema: z.ZodType<T>, input: unknown) {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw invalidInput(result.error);
  }
  return result.data;
}

/** Repeated query parameters become arrays; single ones stay strings. */
function readQuery(request: Request) {
  const { searchParams } = new URL(request.url);
  const query: Record<string, string | string[]> = {};
  for (const key of new Set(searchParams.keys())) {
    const values = searchParams.getAll(key);
    query[key] = values.length > 1 ? values : values[0];
  }
  return query;
}

/** Reads the body, stopping as soon as it exceeds the limit instead of buffering it first. */
export async function readBodyBytes(request: Request, maxBytes: number) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw payloadTooLarge();
  }
  if (!request.body) {
    return new Uint8Array();
  }

  const chunks: Uint8Array[] = [];
  let received = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      throw payloadTooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

async function readJson(request: Request, maxBytes: number): Promise<unknown> {
  const text = new TextDecoder().decode(await readBodyBytes(request, maxBytes));
  if (!text.trim()) {
    return {};
  }
  try {
    return JSON.parse(text);
  } catch {
    throw badRequest("Request body must be valid JSON");
  }
}

function readApiKey(request: Request) {
  const bearer = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  return request.headers.get("x-api-key") ?? bearer ?? null;
}

type Principal = { readonly user: SessionUser | null; readonly apiKey: ApiKeyRecord | null };

async function resolveApiKeyPrincipal(key: string, scope: ApiKeyScope): Promise<Principal> {
  const verification = await verifyApiKey(key, scope);
  if (!verification.valid) {
    throw verification.missingScope ? forbidden(verification.reason) : unauthorized(verification.reason);
  }

  const { record } = verification;
  if (record.source === "env") {
    if (!(ACCOUNTLESS_SCOPES as readonly ApiKeyScope[]).includes(scope)) {
      throw forbidden("Environment keys cannot be used here. Issue a managed key instead.");
    }
    return { user: null, apiKey: record };
  }

  const user = record.createdById ? await loadActiveUser(record.createdById) : null;
  if (!user) {
    throw unauthorized("The account this API key belongs to is no longer active");
  }
  return { user, apiKey: record };
}

async function resolvePrincipal(access: Access, scope: ApiKeyScope | undefined, request: Request): Promise<Principal> {
  const key = scope ? readApiKey(request) : null;
  // A key in a header proves intent. Cookies are sent by the browser, whoever asks for it.
  if (!key && isCrossSiteWrite(request)) {
    throw forbidden("Requests from other websites are not allowed");
  }
  if (scope && key) {
    const principal = await resolveApiKeyPrincipal(key, scope);
    if (principal.user && isAction(access) && grantScope(principal.user, access) !== "any") {
      throw forbidden("The account this API key belongs to is not allowed to do this");
    }
    return principal;
  }

  if (access === "public") {
    return { user: null, apiKey: null };
  }

  // Somebody whose session cannot be checked is a guest where guests are welcome.
  const session = await (access === "optional" ? auth().catch(() => null) : auth());
  const user = session?.user && session.user.isActive !== false ? session.user : null;
  if (access === "optional") {
    return { user, apiKey: null };
  }
  if (!user) {
    throw unauthorized();
  }
  if (isAction(access) && grantScope(user, access) !== "any") {
    throw forbidden();
  }
  return { user, apiKey: null };
}

function isAction(access: Access): access is GlobalAction {
  return access !== "public" && access !== "optional" && access !== "session";
}

async function enforceRateLimit(rule: RateLimitRule, request: Request, { user, apiKey }: Principal) {
  const identity = apiKey
    ? `key:${apiKey.id}`
    : rule.by === "user" && user
      ? `user:${user.id}`
      : `ip:${resolveRateLimitKey(request)}`;
  const result = await checkRateLimit(`${rule.name}:${identity}`, rule.limit, rule.windowMs, {
    bypass: isRateLimitBypassed(request),
  });
  const headers = { ...buildRateLimitHeaders(result, rule.limit) };
  if (!result.success) {
    throw new HttpError(429, "rate_limited", "Too many requests. Try again shortly.", { headers });
  }
  return headers;
}

/** Throws 403 unless the user may perform the action on this resource. */
export function authorize(user: SessionUser, action: OwnableAction, resource: OwnedResource) {
  if (!can(user, action, resource)) {
    throw forbidden();
  }
}

/** Throws 403 unless the user's role holds the action. For checks that depend on the request body. */
export function authorizeGlobal(user: SessionUser, action: GlobalAction, message?: string) {
  if (!can(user, action as Action & GlobalAction)) {
    throw forbidden(message);
  }
}

function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) {
    if (error.status >= 500 && error.cause) {
      // The answer says what to do, the log why it happened.
      logger.error({ err: error.cause, answer: error.message }, "A request failed because of something behind the site");
    }
    return error;
  }

  // Services validate their own input too; those errors describe the request as well.
  if (error instanceof z.ZodError) {
    return invalidInput(error);
  }

  const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
  if (code === "P2025") {
    return notFound();
  }
  if (code === "P2003" || code === "P2014") {
    return conflict("Something else still refers to this record, or it refers to one that does not exist");
  }
  if (code === "P2034") {
    // The database stopped one of two transactions that waited for each other. Nothing was changed.
    return conflict("Somebody else changed this at the same moment. Try again.");
  }
  if (code === "P2002") {
    return conflict("That value is already in use");
  }

  logger.error({ err: error }, "Unhandled API error");
  return new HttpError(500, "internal_error", "Something went wrong. Try again.");
}

/** Slower than this is worth a line in the log. */
const SLOW_MS = 2_000;
/** Every open page sends these. */
const FREQUENT_PATHS = new Set(["/api/visits", "/api/presence"]);

/** Gives the request its ID in every log line, measures it, and logs what changed something or went wrong. */
async function observe(request: Request, context: NextRouteContext | undefined, answer: (info: RequestInfo, params: object) => Promise<Response>) {
  const { method } = request;
  const path = new URL(request.url).pathname;
  const params = (await context?.params) ?? {};
  // The proxy sets the ID. Without the proxy, as in tests, there is none.
  const info: RequestInfo = { requestId: request.headers.get("x-request-id") ?? crypto.randomUUID(), method, path };
  return withRequest(info, async () => {
    const startedAt = performance.now();
    const response = await answer(info, params);
    const durationMs = Math.round(performance.now() - startedAt);
    const { status } = response;
    recordRequest({ route: routeLabel(path, params), status, durationMs });
    const isNotable = status >= 500 || durationMs >= SLOW_MS;
    const level = isNotable ? "warn" : method === "GET" || FREQUENT_PATHS.has(path) ? "debug" : "info";
    logger[level]({ status, durationMs }, status < 500 && isNotable ? "Slow request" : "Request");
    return response;
  });
}

/** What a route asks for. The API description is made from it, see lib/openapi. */
export type RouteSpec = {
  readonly access: Access;
  readonly apiKeyScope?: ApiKeyScope;
  readonly params?: z.ZodType;
  readonly query?: z.ZodType;
  readonly body?: z.ZodType;
  readonly rateLimit?: RateLimitRule;
};

/**
 * Wraps a route handler with, in this order: origin, session and permission check, rate limit, database
 * availability, then validation of params, query and JSON body. The handler returns a `Response` or
 * a value to send as JSON, and throws `HttpError` (see `errors.ts`) for expected failures.
 *
 * Responses are `private, no-store` unless the handler sets `Cache-Control` and the path is listed
 * in `cache-policy.ts`.
 */
export function route<
  A extends Access,
  S extends ApiKeyScope | undefined = undefined,
  P = unknown,
  Q = unknown,
  B = undefined,
>(
  options: RouteOptions<A, S, P, Q, B>,
  handler: (context: RouteContext<A, S, P, Q, B>) => Promise<Response | object> | Response | object,
) {
  const answer = (request: Request, context?: NextRouteContext): Promise<Response> => observe(request, context, async (info, rawParams) => {
    try {
      options.precondition?.();
      const principal = await resolvePrincipal(options.access, options.apiKeyScope, request);
      info.userId = principal.user?.id;
      const rateHeaders = options.rateLimit ? await enforceRateLimit(options.rateLimit, request, principal) : null;

      if (options.requiresDatabase !== false) {
        const { isDatabaseEnabled } = await import("@/lib/prisma");
        if (!isDatabaseEnabled) {
          throw unavailable("Database unavailable");
        }
      }

      const result = await handler({
        request,
        user: principal.user as UserFor<A, S>,
        apiKey: principal.apiKey,
        params: options.params ? parseWith(options.params, rawParams) : (rawParams as P),
        query: (options.query ? parseWith(options.query, readQuery(request)) : undefined) as Q,
        body: (options.body
          ? parseWith(options.body, await readJson(request, options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES))
          : undefined) as B,
      });

      const response = result instanceof Response ? result : Response.json(result);
      if (!response.headers.has("Cache-Control")) {
        response.headers.set("Cache-Control", "private, no-store");
      }
      for (const [key, value] of Object.entries(rateHeaders ?? {})) {
        response.headers.set(key, value);
      }
      return response;
    } catch (error) {
      return errorResponse(toHttpError(error));
    }
  });
  return Object.assign(answer, { spec: options as RouteSpec });
}
