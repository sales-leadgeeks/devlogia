import { beforeEach, expect, test, vi } from "vitest";

import { DELETE, PATCH } from "@/app/api/plugins/[id]/route";
import { GET, POST } from "@/app/api/plugins/route";
import type { SessionUser } from "@/lib/api/handler";
import { findOrganization } from "@/lib/organizations";

import { auditActions, createUser, prisma, unique } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn, signOut } from "./helpers/session";

let manager: SessionUser;
let name: string;

beforeEach(async () => {
  vi.stubEnv("BETA_MODULES", "all");
  manager = await createUser("admin");
  signIn(manager);
  name = unique("Plugin");
});

const add = (fields: object = {}) => call(POST, { body: { name, version: "1.0.0", ...fields } });
const list = async (query = "") => (await call(GET, { path: `/api/plugins?q=${name}${query}` })).body.plugins as Array<{ id: string; name: string }>;

test("managers add, change and delete plugins, and every step is in the audit log", async () => {
  const { status, body } = await add({ websiteUrl: "https://example.com", visibility: "PUBLIC" });
  expect(status).toBe(201);
  const params = { id: body.plugin.id };
  expect((await add()).status).toBe(409);
  expect((await call(PATCH, { method: "PATCH", params, body: { version: "1.1.0" } })).status).toBe(200);
  expect(await list()).toEqual([expect.objectContaining({ version: "1.1.0", websiteUrl: "https://example.com", price: null, isInstalled: false, canInstall: true })]);
  expect((await call(DELETE, { method: "DELETE", params })).status).toBe(200);
  expect((await call(DELETE, { method: "DELETE", params })).status).toBe(404);
  expect(await list()).toEqual([]);
  expect(await auditActions(params.id)).toEqual(expect.arrayContaining(["plugin:add", "plugin:update", "plugin:delete"]));
});

test("private plugins are only shown to their publisher, and only to people who manage plugins", async () => {
  const publisher = await prisma.tenant.create({ data: { name: "Publisher", slug: unique("publisher") } });
  await add({ publisherTenantId: publisher.id });
  expect(await list()).toEqual([]);
  expect(await list(`&tenantId=${publisher.id}`)).toHaveLength(1);
  signIn(await createUser("writer"));
  expect(await list(`&tenantId=${publisher.id}`)).toEqual([]);
});

test("a plugin that became private stays for those who use it", async () => {
  const { id } = (await add({ visibility: "PUBLIC" })).body.plugin;
  const user = await findOrganization();
  await prisma.pluginInstall.create({ data: { pluginId: id, tenantId: user.id } });
  await call(PATCH, { method: "PATCH", params: { id }, body: { visibility: "PRIVATE" } });
  expect(await list()).toHaveLength(1);
});

test("wrong input is refused", async () => {
  for (const fields of [{ name: "ab" }, { version: "" }, { websiteUrl: "javascript:alert(1)" }, { repositoryUrl: "ftp://example.com" }, { visibility: "SECRET" }]) {
    expect((await add(fields)).status, JSON.stringify(fields)).toBe(400);
  }
  expect((await add({ publisherTenantId: "missing" })).status).toBe(404);
  expect((await call(PATCH, { method: "PATCH", params: { id: "missing" }, body: {} })).status).toBe(400);
  expect((await call(PATCH, { method: "PATCH", params: { id: "missing" }, body: { version: "2" } })).status).toBe(404);
});

test("only managers change the catalogue", async () => {
  for (const [role, expected] of [["editor", 403], ["writer", 403]] as const) {
    signIn(await createUser(role));
    expect((await add()).status).toBe(expected);
  }
  signOut();
  expect((await add()).status).toBe(401);
  expect((await call(GET, { path: "/api/plugins" })).status).toBe(401);
});
