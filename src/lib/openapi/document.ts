import { z } from "zod";

import type { RouteSpec } from "@/lib/api/handler";
import { OPERATIONS, TAGS, type Operation } from "@/lib/openapi/operations";
import { errorSchema } from "@/lib/openapi/schemas";

type Json = Record<string, unknown>;

export type OpenApiDocument = {
  readonly openapi: string;
  readonly info: { readonly title: string; readonly version: string; readonly description: string; readonly license: Json };
  readonly servers?: ReadonlyArray<{ readonly url: string }>;
  readonly tags: ReadonlyArray<{ readonly name: string; readonly description: string }>;
  readonly paths: Readonly<Record<string, Readonly<Record<string, OpenApiOperation>>>>;
  readonly components: { readonly schemas: Json; readonly securitySchemes: Json };
};

export type OpenApiOperation = {
  readonly operationId: string;
  readonly tags: readonly string[];
  readonly summary: string;
  readonly description?: string;
  readonly security: ReadonlyArray<Readonly<Record<string, readonly string[]>>>;
  readonly parameters?: readonly Json[];
  readonly requestBody?: Json;
  readonly responses: Readonly<Record<string, Json>>;
};

const SECURITY_SCHEMES = {
  apiKey: { type: "http", scheme: "bearer", description: "A key from the console under API keys. The header `X-Api-Key` works as well. It acts for the account that created it, within its scopes." },
  session: { type: "apiKey", in: "cookie", name: "next-auth.session-token", description: "Somebody who is signed in to the console." },
  cron: { type: "http", scheme: "bearer", description: "`CRON_SECRET`, or in the header `X-Cron-Secret`." },
  metrics: { type: "http", scheme: "bearer", description: "`METRICS_API_KEY`, or in the header `X-Metrics-Key`." },
};

const ERRORS = {
  400: "The request has a mistake. `issues` says where.",
  401: "Who are you? The key, session or signature is missing or no longer valid.",
  403: "This account or key may not do that.",
  404: "It does not exist, or it is not public.",
  409: "Somebody else changed it, or the step is not possible now.",
  429: "Too many requests. `Retry-After` says how many seconds to wait.",
  503: "Not available right now, or not set up on this site.",
} as const;

/** Turns `#/$defs/Post` into a reference to the shared schemas, and collects those. */
function toSchema(schema: z.ZodType, io: "input" | "output", shared: Json): Json {
  const { $defs = {}, ...json } = z.toJSONSchema(schema, { io, unrepresentable: "any" }) as Json & { $defs?: Json };
  delete json.$schema;
  const link = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value.map(link);
    }
    if (typeof value !== "object" || value === null) {
      return value;
    }
    return Object.fromEntries(
      Object.entries(value).flatMap(([name, entry]) => {
        // The limits of safe integers say nothing about the API. The names are in the references.
        if (name === "id" || (name === "maximum" && entry === Number.MAX_SAFE_INTEGER) || (name === "minimum" && entry === Number.MIN_SAFE_INTEGER)) {
          return typeof entry === "string" || typeof entry === "number" ? [] : [[name, link(entry)]];
        }
        return [[name, name === "$ref" && typeof entry === "string" ? entry.replace("#/$defs/", "#/components/schemas/") : link(entry)]];
      }),
    );
  };
  for (const [name, definition] of Object.entries($defs)) {
    shared[name] = link(definition);
  }
  if (typeof (json as { id?: string }).id === "string") {
    const { id } = json as { id: string };
    shared[id] = link(json);
    return { $ref: `#/components/schemas/${id}` };
  }
  return link(json) as Json;
}

function parametersOf({ path }: Operation, spec: RouteSpec | undefined, shared: Json) {
  const inPath = [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ name, in: "path", required: true, schema: { type: "string" } }));
  if (!spec?.query) {
    return inPath;
  }
  const { properties = {}, required = [] } = toSchema(spec.query, "input", shared) as { properties?: Record<string, Json>; required?: string[] };
  const inQuery = Object.entries(properties).map(([name, { description, ...schema }]) => ({
    name,
    in: "query",
    required: required.includes(name),
    ...(description ? { description } : {}),
    // Numbers are written as text in an address, so the schema says nothing about their type.
    schema: Object.keys(schema).some((key) => key === "type" || key === "enum" || key === "anyOf") ? schema : { type: "string", ...schema },
  }));
  return [...inPath, ...inQuery];
}

function securityOf({ security }: Operation, spec: RouteSpec | undefined) {
  if (security === "cron" || security === "metrics") {
    return [{ [security]: [] }];
  }
  const key = spec?.apiKeyScope ? [{ apiKey: [spec.apiKeyScope] }] : [];
  if (!spec || spec.access === "public" || spec.access === "optional") {
    // An empty entry means that it also works without.
    return key.length > 0 ? [{}, ...key] : [];
  }
  return [...key, { session: [] }];
}

function errorsOf(operation: Operation, spec: RouteSpec | undefined) {
  const isClosed = spec && spec.access !== "public" && spec.access !== "optional";
  const statuses: Array<keyof typeof ERRORS> = [];
  if (spec?.body || spec?.query || operation.body) statuses.push(400);
  if (isClosed || operation.security || spec?.apiKeyScope) statuses.push(401);
  if (isClosed || spec?.apiKeyScope) statuses.push(403);
  if (operation.path.includes("{")) statuses.push(404);
  if (operation.method === "PATCH" || operation.path.endsWith("/replay")) statuses.push(409);
  if (spec?.rateLimit || operation.tag === "AI") statuses.push(429);
  if (operation.method !== "GET" || operation.tag === "Operations") statuses.push(503);
  return statuses;
}

const operationId = ({ method, path }: Operation) =>
  `${method.toLowerCase()}${path
    .replace(/^\/api/, "")
    .split(/[/{}.\-_]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join("")}`;

async function describe(operation: Operation, shared: Json): Promise<OpenApiOperation> {
  const handler = (await operation.load?.())?.[operation.method];
  const spec = handler && "spec" in handler ? handler.spec : undefined;
  if (operation.load && !spec) {
    throw new Error(`${operation.method} ${operation.path} is not made with route()`);
  }
  const { answer, answerType = "application/json", status = 200, tag, summary, description } = operation;
  const content = typeof answer === "string" ? { [answer]: { schema: { type: "string" } } } : { [answerType]: { schema: toSchema(answer, "output", shared) } };
  const body = operation.body ?? spec?.body;
  const parameters = parametersOf(operation, spec, shared);
  const scope = spec?.apiKeyScope ? `With an API key: scope \`${spec.apiKeyScope}\`.` : "";
  const text = [description, scope].filter(Boolean).join(" ");
  const errors = Object.fromEntries(errorsOf(operation, spec).map((code) => [code, { description: ERRORS[code], content: { "application/json": { schema: toSchema(errorSchema, "output", shared) } } }]));
  return {
    operationId: operationId(operation),
    tags: [tag],
    summary,
    ...(text ? { description: text } : {}),
    security: securityOf(operation, spec),
    ...(parameters.length > 0 ? { parameters } : {}),
    ...(body ? { requestBody: { required: true, content: { "application/json": { schema: toSchema(body, "input", shared) } } } } : {}),
    responses: {
      [status]: { description: "It worked.", content },
      ...(operation.path.endsWith("/comments") && operation.method === "POST" ? { 202: { description: "The comment waits for approval.", content } } : {}),
      ...errors,
    },
  };
}

/** The whole description. Runs while generating (scripts/utils/generate-openapi.ts), because it loads every route. */
export async function buildOpenApiDocument(): Promise<OpenApiDocument> {
  const shared: Json = {};
  const paths: Record<string, Record<string, OpenApiOperation>> = {};
  for (const operation of OPERATIONS) {
    (paths[operation.path] ??= {})[operation.method.toLowerCase()] = await describe(operation, shared);
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Devlogia API",
      version: "2.0.0",
      description: "Read and write articles, use the AI tools, read the statistics, and keep a site running. Errors have the same form everywhere. Lists are read page by page with `cursor`.",
      license: { name: "MIT", identifier: "MIT" },
    },
    tags: Object.entries(TAGS).map(([name, description]) => ({ name, description })),
    paths,
    components: { schemas: Object.fromEntries(Object.entries(shared).sort(([a], [b]) => a.localeCompare(b))), securitySchemes: SECURITY_SCHEMES },
  };
}
