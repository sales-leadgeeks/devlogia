import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { INTERNAL_ROUTES, OPERATIONS } from "@/lib/openapi/operations";
import json from "@/lib/openapi/openapi.json";
import { shapeOf } from "@/lib/openapi/shape";

const API = path.resolve(__dirname, "../../../app/api");
const METHOD = /export (?:const|async function|function) (GET|POST|PUT|PATCH|DELETE)\b|\bas (GET|POST|PUT|PATCH|DELETE)\b/g;

/** Every method of every route: "GET /api/posts/[id]". */
const routes = readdirSync(API, { recursive: true, encoding: "utf8" })
  .filter((file) => /(^|\/)route\.tsx?$/.test(file))
  .flatMap((file) => {
    const source = readFileSync(path.join(API, file), "utf8");
    const address = `/api/${path.posix.dirname(file)}`;
    return [...source.matchAll(METHOD)].map(([, direct, renamed]) => ({ method: direct ?? renamed, address, source }));
  });
const documented = new Set(OPERATIONS.map(({ method, path: address }) => `${method} ${address.replace(/\{/g, "[").replace(/\}/g, "]")}`));
const isInternal = (address: string) => INTERNAL_ROUTES.some(([pattern]) => pattern.test(address));

describe("the API description", () => {
  test("covers every route that is not internal, and says why the others are", () => {
    expect(routes.length).toBeGreaterThan(100);
    // GET /api/cron/* exists because Vercel cannot send anything else.
    const missing = routes.filter(({ method, address }) => !documented.has(`${method} ${address}`) && !isInternal(address) && !(method === "GET" && address.startsWith("/api/cron/")));
    expect(missing.map(({ method, address }) => `${method} ${address}`)).toEqual([]);
    expect(INTERNAL_ROUTES.every(([pattern, reason]) => reason && routes.some(({ address }) => pattern.test(address)))).toBe(true);
  });

  test("covers every route that accepts an API key", () => {
    const withKey = routes.filter(({ source }) => source.includes("apiKeyScope"));
    expect(withKey.length).toBeGreaterThan(8);
    expect(withKey.filter(({ address }) => isInternal(address))).toEqual([]);
  });

  test("describes nothing that does not exist, and nothing twice", () => {
    const existing = new Set(routes.map(({ method, address }) => `${method} ${address}`));
    expect([...documented].filter((name) => name.includes("/api/") && !existing.has(name))).toEqual([]);
    expect(documented.size).toBe(OPERATIONS.length);
    const ids = Object.values(json.paths).flatMap((methods) => Object.values(methods as Record<string, { operationId: string }>).map(({ operationId }) => operationId));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(OPERATIONS.length);
  });

  test("says how to prove who is asking", () => {
    const { paths } = json as unknown as { paths: Record<string, Record<string, { security: unknown }>> };
    expect(paths["/api/posts"].post.security).toEqual([{ apiKey: ["posts:write"] }, { session: [] }]);
    expect(paths["/api/posts"].get.security).toEqual([{}, { apiKey: ["posts:read"] }]);
    expect(paths["/api/subscribe"].post.security).toEqual([]);
    expect(paths["/api/cron/run"].post.security).toEqual([{ cron: [] }]);
  });
});

test("shapeOf writes schemas the way TypeScript does", () => {
  const schema = {
    type: "object",
    required: ["id", "tags", "limit"],
    properties: {
      id: { type: "string" },
      status: { enum: ["DRAFT", "PUBLISHED"] },
      tags: { type: "array", items: { anyOf: [{ type: "string" }, { type: "null" }] } },
      limit: { type: "integer", default: 20 },
      post: { $ref: "#/components/schemas/Post", description: "The post." },
    },
  };
  expect(shapeOf(schema)).toBe(
    ["{", "  id: string", '  status?: "DRAFT" | "PUBLISHED"', "  tags: (string | null)[]", "  limit?: number  // 20 when it is missing", "  post?: Post  // The post.", "}"].join("\n"),
  );
});
