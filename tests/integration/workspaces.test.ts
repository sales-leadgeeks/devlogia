import { beforeEach, describe, expect, test } from "vitest";

import { POST as reportPresence } from "@/app/api/presence/route";
import { DELETE as removeMember, PATCH as changeMember, POST as addMember } from "@/app/api/workspaces/[id]/members/route";
import { GET as presentMembers } from "@/app/api/workspaces/[id]/presence/route";
import { DELETE as deleteWorkspace, GET as getWorkspace, PATCH as updateWorkspace } from "@/app/api/workspaces/[id]/route";
import { GET as listWorkspaces, POST as createWorkspace } from "@/app/api/workspaces/route";
import type { SessionUser } from "@/lib/api/handler";
import { buildFederationPayload } from "@/lib/federation/indexer";

import { auditActions, createPage, createPost, createUser, prisma, unique } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

let manager: SessionUser;
let writer: SessionUser;
let outsider: SessionUser;
let id: string;

const member = (method: "POST" | "PATCH" | "DELETE", body: object, workspace = id) =>
  call({ POST: addMember, PATCH: changeMember, DELETE: removeMember }[method], { method, params: { id: workspace }, body });

beforeEach(async () => {
  [manager, writer, outsider] = [await createUser("admin"), await createUser("writer"), await createUser("writer")];
  signIn(manager);
  const created = await call(createWorkspace, { body: { name: unique("Team") } });
  expect(created.status).toBe(201);
  id = created.body.workspace.id;
  expect((await member("POST", { email: writer.email.toUpperCase() })).status).toBe(201);
});

describe("workspaces", () => {
  test("belong to an organization that is created when it is needed first", async () => {
    const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id }, include: { tenant: true } });
    expect(workspace.tenant.slug).toBeTruthy();
    expect(await auditActions(id)).toEqual(expect.arrayContaining(["workspace:create", "workspace:add_member"]));
  });

  test("keep an owner, also when all of them leave at the same moment", async () => {
    for (let round = 0; round < 5; round += 1) {
      const owners = await Promise.all([1, 2, 3].map(() => createUser("writer")));
      await prisma.workspaceMember.deleteMany({ where: { workspaceId: id } });
      await prisma.workspaceMember.createMany({ data: owners.map(({ id: userId }) => ({ workspaceId: id, userId, role: "OWNER" as const })) });
      const answers = await Promise.all(
        owners.map((owner) => {
          signIn(owner);
          return member("DELETE", { userId: owner.id });
        }),
      );
      expect(answers.every(({ status }) => status === 200 || status === 409)).toBe(true);
      expect(await prisma.workspaceMember.count({ where: { workspaceId: id, role: "OWNER" } })).toBeGreaterThanOrEqual(1);
    }
  });

  test("are visible to members and managers only", async () => {
    for (const [user, status] of [[manager, 200], [writer, 200], [outsider, 404]] as const) {
      signIn(user);
      expect((await call(getWorkspace, { params: { id } })).status).toBe(status);
      expect((await call(presentMembers, { params: { id } })).status).toBe(status);
      const { workspaces } = (await call(listWorkspaces, { path: "/api/workspaces?limit=100" })).body;
      expect(workspaces.some((workspace: { id: string }) => workspace.id === id)).toBe(status === 200);
    }
    signIn(await createUser("viewer"));
    expect((await call(listWorkspaces)).status).toBe(403);
  });

  test("are changed by managers and their owners, not by members", async () => {
    signIn(writer);
    expect((await call(updateWorkspace, { method: "PATCH", params: { id }, body: { name: "Mine now" } })).status).toBe(403);
    expect((await member("POST", { email: outsider.email })).status).toBe(403);
    expect((await call(deleteWorkspace, { method: "DELETE", params: { id } })).status).toBe(403);
    signIn(manager);
    expect((await member("PATCH", { userId: writer.id, role: "OWNER" })).status).toBe(200);
    signIn(writer);
    expect((await call(updateWorkspace, { method: "PATCH", params: { id }, body: { name: "Renamed" } })).body.workspace.name).toBe("Renamed");
    expect((await member("POST", { email: outsider.email, role: "VIEWER" })).status).toBe(201);
    signIn(outsider);
    expect((await call(updateWorkspace, { method: "PATCH", params: { id }, body: { name: "No way" } })).status).toBe(403);
  });

  test("always have an owner, and everybody else can leave", async () => {
    expect((await member("DELETE", { userId: manager.id })).status).toBe(409);
    expect((await member("PATCH", { userId: manager.id, role: "EDITOR" })).status).toBe(409);
    signIn(writer);
    expect((await member("DELETE", { userId: manager.id })).status).toBe(403);
    expect((await member("DELETE", { userId: writer.id })).status).toBe(200);
    expect((await call(getWorkspace, { params: { id } })).status).toBe(404);
  });

  test("give clear answers for people who cannot be added", async () => {
    expect((await member("POST", { email: writer.email })).status).toBe(409);
    expect((await member("POST", { email: "nobody@devlogia.test" })).status).toBe(404);
    expect((await member("POST", {})).status).toBe(400);
    expect((await member("DELETE", { userId: outsider.id })).status).toBe(404);
  });

  test("can be deleted with everything in them", async () => {
    const session = await prisma.collaborationSession.create({ data: { workspaceId: id } });
    await prisma.presenceState.create({ data: { sessionId: session.id, userId: writer.id } });
    expect((await call(deleteWorkspace, { method: "DELETE", params: { id } })).status).toBe(200);
    expect(await prisma.workspace.count({ where: { id } })).toBe(0);
    expect(await prisma.user.count({ where: { id: writer.id } })).toBe(1);
  });
});

describe("who is here", () => {
  const report = (kind: string, target: string, state: string) => call(reportPresence, { body: { kind, id: target, state } });

  test("two people in the same post see each other, and the workspace sees who writes", async () => {
    const post = await createPost(writer);
    signIn(manager);
    expect((await report("post", post.id, "viewing")).body).toEqual({ others: [] });
    signIn(writer);
    expect((await report("post", post.id, "editing")).body.others).toMatchObject([{ userId: manager.id, state: "viewing" }]);
    signIn(manager);
    expect((await report("post", post.id, "viewing")).body).toEqual({ others: [{ userId: writer.id, name: writer.name, state: "editing" }] });
    expect((await call(presentMembers, { params: { id } })).body.present).toEqual(
      expect.arrayContaining([{ userId: writer.id, state: "writing" }, { userId: manager.id, state: "here" }]),
    );
    signIn(writer);
    await report("post", post.id, "gone");
    signIn(manager);
    expect((await report("post", post.id, "viewing")).body).toEqual({ others: [] });
  });

  test("names are only for people who could open the page", async () => {
    const post = await createPost(writer);
    const page = await createPage();
    signIn(outsider);
    expect((await report("post", post.id, "editing")).status).toBe(403);
    expect((await report("page", page.id, "editing")).status).toBe(404);
    expect((await report("workspace", id, "viewing")).status).toBe(404);
    expect((await report("post", "missing", "viewing")).status).toBe(404);
    expect((await report("post", post.id, "dancing")).status).toBe(400);
  });
});

test("the federation index gets public articles and never a draft", async () => {
  const hour = 3_600_000;
  const live = await createPost(writer, { status: "PUBLISHED", publishedAt: new Date(Date.now() - hour) });
  const hidden = [
    await createPost(writer, { status: "DRAFT" }),
    await createPost(writer, { status: "IN_REVIEW" }),
    await createPost(writer, { status: "SCHEDULED", publishedAt: new Date(Date.now() + hour) }),
  ];
  const ids = (await buildFederationPayload("site", 100)).items.map(({ postId }) => postId);
  expect(ids).toContain(live.id);
  for (const { id: draft } of hidden) {
    expect(ids).not.toContain(draft);
  }
});
