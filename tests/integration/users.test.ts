import { describe, expect, test } from "vitest";

import { GET as listUsers, POST as createUserRoute } from "@/app/api/admin/users/route";
import { DELETE as deleteUser, PATCH as updateUser } from "@/app/api/admin/users/[id]/route";
import type { Role } from "@/lib/rbac";

import { auditActions, createUser, prisma, unique } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

const roleInDatabase = async (id: string) =>
  (await prisma.user.findUniqueOrThrow({ where: { id }, include: { roles: { include: { role: true } } } })).roles.map(
    (entry) => entry.role.name,
  );

describe("who may manage users", () => {
  test("signed-out callers get 401", async () => {
    expect((await call(listUsers)).status).toBe(401);
    expect((await call(createUserRoute, { body: {} })).status).toBe(401);
  });

  test.each(["admin", "editor", "writer", "viewer"] as Role[])("%s gets 403", async (role) => {
    const target = await createUser("writer");
    signIn(await createUser(role));

    expect((await call(listUsers)).status).toBe(403);
    expect((await call(updateUser, { method: "PATCH", params: { id: target.id }, body: { role: "viewer" } })).status).toBe(403);
    expect((await call(deleteUser, { method: "DELETE", params: { id: target.id } })).status).toBe(403);
  });

  test("a deactivated account is treated as signed out", async () => {
    signIn({ ...(await createUser("superadmin")), isActive: false });
    expect((await call(listUsers)).status).toBe(401);
  });
});

describe("privilege escalation", () => {
  test.each(["superadmin", "tenantAdmin", "admin"] as Role[])("tenantAdmin cannot make anyone %s", async (role) => {
    const actor = await createUser("tenantAdmin");
    const writer = await createUser("writer");
    signIn(actor);

    const other = await call(updateUser, { method: "PATCH", params: { id: writer.id }, body: { role } });
    expect(other).toMatchObject({ status: 403, body: { code: "forbidden" } });
    const self = await call(updateUser, { method: "PATCH", params: { id: actor.id }, body: { role } });
    expect(self.status).toBe(403);

    expect(await roleInDatabase(writer.id)).toEqual(["WRITER"]);
    expect(await roleInDatabase(actor.id)).toEqual(["TENANTADMIN"]);
  });

  test("tenantAdmin cannot create, demote or deactivate administrators", async () => {
    const admin = await createUser("admin");
    signIn(await createUser("tenantAdmin"));

    const email = `${unique("new")}@devlogia.test`;
    const created = await call(createUserRoute, { body: { email, password: "long-enough-1", role: "admin" } });
    expect(created.status).toBe(403);
    expect(await prisma.user.count({ where: { email } })).toBe(0);

    for (const body of [{ role: "viewer" }, { isActive: false }]) {
      expect((await call(updateUser, { method: "PATCH", params: { id: admin.id }, body })).status).toBe(403);
    }
    expect(await roleInDatabase(admin.id)).toEqual(["ADMIN"]);
  });

  test("tenantAdmin can manage content roles", async () => {
    const actor = await createUser("tenantAdmin");
    const writer = await createUser("writer");
    signIn(actor);

    const promoted = await call(updateUser, { method: "PATCH", params: { id: writer.id }, body: { role: "editor" } });
    expect(promoted).toMatchObject({ status: 200, body: { user: { role: "editor" } } });
    const deactivated = await call(updateUser, { method: "PATCH", params: { id: writer.id }, body: { isActive: false } });
    expect(deactivated).toMatchObject({ status: 200, body: { user: { isActive: false, role: "editor" } } });
    expect(await auditActions(writer.id)).toEqual(["user:role_change", "user:deactivate"]);
  });
});

describe("superadmin", () => {
  test("creates users, rejects duplicates and bad input", async () => {
    signIn(await createUser("superadmin"));
    const email = `${unique("Mixed.Case")}@Devlogia.test`;

    const created = await call(createUserRoute, { body: { email, password: "long-enough-1", role: "editor" } });
    expect(created).toMatchObject({ status: 200, body: { user: { email: email.toLowerCase(), role: "editor" } } });
    expect(JSON.stringify(created.body)).not.toContain("passwordHash");

    const duplicate = await call(createUserRoute, { body: { email, password: "long-enough-1", role: "editor" } });
    expect(duplicate).toMatchObject({ status: 409, body: { code: "conflict" } });

    const invalid = await call(createUserRoute, { body: { email: "nope", password: "x", role: "superadmin" } });
    expect(invalid.status).toBe(400);
    expect(invalid.body.issues.map((issue: { path: string }) => issue.path).sort()).toEqual(["email", "password", "role"]);
  });

  test("cannot lock themselves out", async () => {
    const owner = await createUser("superadmin");
    signIn(owner);

    for (const body of [{ role: "viewer" }, { isActive: false }]) {
      expect((await call(updateUser, { method: "PATCH", params: { id: owner.id }, body })).status).toBe(400);
    }
    expect((await call(deleteUser, { method: "DELETE", params: { id: owner.id } })).status).toBe(400);
  });

  test("gets 404 for unknown users and 400 for an empty change", async () => {
    signIn(await createUser("superadmin"));
    expect((await call(updateUser, { method: "PATCH", params: { id: "missing" }, body: { role: "viewer" } })).status).toBe(404);
    expect((await call(deleteUser, { method: "DELETE", params: { id: "missing" } })).status).toBe(404);
    expect((await call(updateUser, { method: "PATCH", params: { id: "missing" }, body: {} })).status).toBe(400);
  });

  test("deletes a user and records who it was", async () => {
    signIn(await createUser("superadmin"));
    const target = await createUser("writer");

    expect((await call(deleteUser, { method: "DELETE", params: { id: target.id } })).status).toBe(200);
    expect(await prisma.user.count({ where: { id: target.id } })).toBe(0);
    const entry = await prisma.auditLog.findFirstOrThrow({ where: { targetId: target.id, action: "user:delete" } });
    expect(entry.meta).toEqual({ email: target.email });
  });
});
