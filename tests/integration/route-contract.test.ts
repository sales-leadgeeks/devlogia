import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { z } from "zod";

import type { RouteSpec } from "@/lib/api/handler";
import { can, type Action } from "@/lib/rbac";
import { API_KEY_SCOPES } from "@/lib/security/api-key-scopes";
import { issueApiKey } from "@/lib/security/api-keys";

import { createUser, ROLES } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn, signOut } from "./helpers/session";

/**
 * Rules that hold for every route, also for those that do not exist yet. What a route does when all
 * is well, and what it does with the resources of others, is tested with the feature it belongs to.
 */
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
type Handler = Parameters<typeof call>[0] & { readonly spec?: RouteSpec };
const modules = import.meta.glob<Partial<Record<(typeof METHODS)[number], Handler>>>("../../src/app/api/**/route.{ts,tsx}", { eager: true });
const routes = Object.entries(modules).flatMap(([file, module]) => {
  const address = file.replace(/^.*\/app/, "").replace(/\/route\.tsx?$/, "");
  return METHODS.flatMap((method) => (module[method]?.spec ? [{ name: `${method} ${address}`, method, address, handler: module[method], spec: module[method].spec }] : []));
});
type Route = (typeof routes)[number];
const table = (list: readonly Route[]) => list.map((route) => [route.name, route] as const);

/** Parameters that are not IDs only take certain values. */
const VALUES: Record<string, string> = { locale: "id", index: "0" };
const params = ({ address }: Route) => Object.fromEntries([...address.matchAll(/\[(?:\.\.\.)?(\w+)\]/g)].map(([, name]) => [name, VALUES[name] ?? "missing"]));
const isOpen = ({ spec }: Route) => spec.access === "public" || spec.access === "optional";
const isAction = ({ spec }: Route) => !["public", "optional", "session"].includes(spec.access);
const send = (route: Route, options: { body?: unknown; query?: string; headers?: Record<string, string> } = {}) =>
  call(route.handler, {
    method: route.method,
    path: route.address + (options.query ?? ""),
    params: params(route),
    body: options.body ?? (route.method === "GET" ? undefined : {}),
    headers: options.headers,
  });

beforeEach(() => {
  vi.stubEnv("BETA_MODULES", "all");
  vi.stubEnv("AI_PROVIDER", "openai");
  vi.stubEnv("AI_API_KEY", "test");
  vi.stubEnv("CRON_SECRET", "cron");
  // No route may reach another server in this test.
  vi.stubGlobal("fetch", async () => new Response(null, { status: 500 }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("nearly all routes are made with route()", () => {
  const plain = Object.entries(modules).filter(([, module]) => !Object.values(module).some((value) => typeof value === "function" && "spec" in value));
  // Generated files without access rules, and NextAuth.
  expect(plain.map(([file]) => file.replace(/^.*\/app\/api\//, "").replace(/\/route\.tsx?$/, "")).sort()).toEqual(["auth/[...nextauth]", "og", "openapi.json"]);
  expect(routes.length).toBeGreaterThan(120);
});

describe("without a session or key", () => {
  test.each(table(routes.filter((route) => !isOpen(route))))("%s answers 401", async (_name, route) => {
    signOut();
    expect(await send(route)).toMatchObject({ status: 401, body: { code: "unauthorized" } });
    // A key nobody issued is no better.
    expect((await send(route, { headers: { Authorization: "Bearer devlogia_sk_made_up" } })).status).toBe(401);
  });
});

describe("with a role that may not", () => {
  test.each(table(routes.filter(isAction)))("%s answers 403", async (_name, route) => {
    const forbidden = ROLES.filter((role) => !can({ id: "x", role, isActive: true } as never, route.spec.access as Action));
    // Some actions are open to everybody with an account.
    for (const role of forbidden.slice(0, 2)) {
      signIn(await createUser(role));
      expect(await send(route), role).toMatchObject({ status: 403, body: { code: "forbidden" } });
    }
  });
});

test("a key without the scope of a route is refused, whoever it belongs to", async () => {
  const withScope = routes.filter(({ spec }) => spec.apiKeyScope);
  expect(withScope.length).toBeGreaterThan(12);
  const { id } = await createUser("superadmin");
  for (const route of withScope.filter((entry) => !isOpen(entry))) {
    const scopes = API_KEY_SCOPES.filter((scope) => scope !== route.spec.apiKeyScope && scope !== "admin:full");
    const { secretKey } = await issueApiKey({ name: "Wrong scope", scopes, createdById: id, expiresDays: 1 });
    expect((await send(route, { headers: { Authorization: `Bearer ${secretKey}` } })).status, route.name).toBe(403);
  }
});

describe("with input that makes no sense", () => {
  /** What the owner of the site may do, so that only the input is wrong. */
  const asOwner = async (route: Route) => {
    if (isOpen(route)) {
      signOut();
    } else {
      signIn(await createUser("superadmin"));
    }
  };

  test.each(table(routes.filter(({ spec }) => spec.body)))("%s refuses a body that is not JSON or not an object", async (_name, route) => {
    await asOwner(route);
    expect(await send(route, { body: "{ not json" })).toMatchObject({ status: 400, body: { code: "invalid_request" } });
    expect((await send(route, { body: "[1, 2]" })).status).toBe(400);
  });

  test.each(table(routes.filter(({ spec }) => spec.query instanceof z.ZodObject && Object.keys(spec.query.shape).length > 0)))("%s refuses a wrong query", async (_name, route) => {
    const shape = (route.spec.query as z.ZodObject).shape as Record<string, z.ZodType>;
    // The first field that does not take any text. Search terms and the like do.
    const field = Object.entries(shape).find(([, schema]) => !schema.safeParse("\u0000nonsense".repeat(200)).success);
    if (!field) {
      return;
    }
    await asOwner(route);
    const body = route.spec.body ? { frequency: "WEEKLY" } : undefined;
    const response = await send(route, { query: `?${new URLSearchParams({ [field[0]]: "\u0000nonsense".repeat(200) })}`, body });
    expect(response).toMatchObject({ status: 400, body: { code: "invalid_request" } });
    expect(response.body.error).toContain(field[0]);
  });
});

describe("for something that does not exist", () => {
  /** A body that is fine, for routes that need one. */
  const now = new Date().toISOString();
  const post = { title: "A title", slug: "a-slug", contentMdx: "Text", expectedUpdatedAt: now };
  const BODIES: Record<string, unknown> = {
    "PATCH /api/account": { name: "Name" },
    "PUT /api/admin/ai/limits/[id]": { monthlyTokens: 1 },
    "PATCH /api/admin/comments/[id]": { status: "APPROVED" },
    "POST /api/admin/imports/[id]": { action: "run" },
    "PUT /api/admin/imports/[id]/parts/[index]": "bytes",
    "PATCH /api/admin/media/[id]": { alt: "Text" },
    "PATCH /api/admin/newsletter/subscribers/[id]": { status: "UNSUBSCRIBED" },
    "PATCH /api/admin/pages/[id]": { ...post, status: "DRAFT" },
    "POST /api/admin/pages/[id]/review": { action: "submit" },
    "PATCH /api/admin/posts/[id]": post,
    "POST /api/admin/posts/[id]/review": { action: "submit" },
    "PUT /api/admin/posts/[id]/translations/[locale]": { title: "A title", contentMdx: "Text", summary: null, seoTitle: null, seoDescription: null, sourceHash: "0".repeat(43), expectedUpdatedAt: null },
    "PATCH /api/admin/series/[id]": { title: "A title" },
    "PATCH /api/admin/users/[id]": { isActive: false },
    "POST /api/admin/users/[id]/security": { action: "sign_out" },
    "PATCH /api/devportal/submissions/[id]": { version: "2.0.0" },
    "POST /api/devportal/submissions/[id]/review": { status: "approved", expectedUpdatedAt: now },
    "PATCH /api/plugins/[id]": { version: "2.0.0" },
    "PUT /api/plugins/[id]/price": { price: null },
    "PATCH /api/posts/[id]": post,
    "POST /api/posts/[id]/comments": { authorName: "Reader", authorEmail: "reader@devlogia.test", content: "Hello there" },
    "POST /api/posts/[id]/feedback": { message: "A long enough message" },
    "PATCH /api/workspaces/[id]": { name: "Name" },
    "POST /api/workspaces/[id]/members": { email: "nobody@devlogia.test" },
    "PATCH /api/workspaces/[id]/members": { userId: "missing", role: "EDITOR" },
    "DELETE /api/workspaces/[id]/members": { userId: "missing" },
  };
  const QUERIES: Record<string, string> = {
    "GET /api/admin/pages/[id]/revisions/diff": "?from=a&to=b",
    "GET /api/admin/posts/[id]/revisions/diff": "?from=a&to=b",
  };
  /** Routes that answer the same for everything, on purpose. */
  const ALWAYS_FINE = new Set(["GET /api/posts/[id]/comments", "GET /api/posts/[id]/reactions"]);

  test.each(table(routes.filter((route) => route.address.includes("[id]"))))("%s answers 404", async (name, route) => {
    signIn(await createUser("superadmin"));
    const { status, body } = await send(route, { body: BODIES[name], query: QUERIES[name] });
    expect(status, JSON.stringify(body)).toBe(ALWAYS_FINE.has(name) ? 200 : 404);
  });
});

test("every route is used by a test of its feature", () => {
  const root = path.resolve(__dirname, "../..");
  const tests = ["tests", "src", "packages"].flatMap((folder) =>
    readdirSync(path.join(root, folder), { recursive: true, encoding: "utf8" })
      .filter((file) => /\.(test|spec)\.tsx?$/.test(file) && !file.includes("node_modules") && !file.endsWith("route-contract.test.ts"))
      .map((file) => readFileSync(path.join(root, folder, file), "utf8")),
  ).join("\n");
  const addresses = [...new Set(routes.map(({ address }) => address))];
  // Imported by a test, or called by its address in a browser test.
  const unused = addresses.filter((address) => !tests.includes(`@/app${address}/route`) && !new RegExp(address.replace(/\[\w+\]/g, "[^/\\s\"`]+").replace(/\//g, "\\/")).test(tests));
  expect(unused).toEqual([]);
});
