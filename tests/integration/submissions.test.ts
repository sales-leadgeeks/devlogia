import { beforeEach, describe, expect, test } from "vitest";

import { PATCH as changeSubmission } from "@/app/api/devportal/submissions/[id]/route";
import { POST as review } from "@/app/api/devportal/submissions/[id]/review/route";
import { GET as list, POST as submit } from "@/app/api/devportal/submissions/route";
import type { SessionUser } from "@/lib/api/handler";

import { auditActions, createUser, prisma, unique } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn, signOut } from "./helpers/session";

let author: SessionUser;
let reviewer: SessionUser;
const manifest = (name: string) => JSON.stringify({ name, version: "1.0.0" });
const input = (name: string) => ({ repoUrl: "https://github.com/acme/plugin", version: "1.0.0", manifest: manifest(name), scopes: ["posts:read", "posts:read"] });

async function send(name: string) {
  signIn(author);
  const response = await call(submit, { body: input(name) });
  expect(response.status).toBe(201);
  return response.body.submission as { id: string; updatedAt: string; scopes: string[]; status: string };
}
const decide = (id: string, expectedUpdatedAt: string, status = "approved", notes = "") =>
  call(review, { params: { id }, body: { status, notes, expectedUpdatedAt } });

beforeEach(async () => {
  [author, reviewer] = [await createUser("writer"), await createUser("admin")];
});

describe("submissions", () => {
  test("stay after a restart, because they are in the database", async () => {
    const submission = await send("Plugin");
    expect(submission).toMatchObject({ status: "in_review", scopes: ["posts:read"] });
    expect(await prisma.pluginSubmission.findUniqueOrThrow({ where: { id: submission.id } })).toMatchObject({ ownerId: author.id, status: "IN_REVIEW" });
    expect((await call(list)).body.submissions.map(({ id }: { id: string }) => id)).toEqual([submission.id]);
  });

  test("belong to their author and are reviewed by managers", async () => {
    const { id, updatedAt } = await send("Plugin");
    signOut();
    expect((await call(list)).status).toBe(401);
    signIn(await createUser("writer"));
    expect((await call(list)).body.submissions).toEqual([]);
    expect((await call(list, { path: "/api/devportal/submissions?scope=all" })).status).toBe(403);
    expect((await call(changeSubmission, { method: "PATCH", params: { id }, body: { version: "2.0.0" } })).status).toBe(403);
    expect((await decide(id, updatedAt)).status).toBe(403);
    signIn(reviewer);
    expect((await call(list, { path: "/api/devportal/submissions?scope=all" })).body.submissions.length).toBeGreaterThan(0);
  });

  test("need a manifest with a name", async () => {
    signIn(author);
    for (const broken of ["not json", "{}", '{"name":""}']) {
      expect((await call(submit, { body: { ...input("x"), manifest: broken } })).status).toBe(400);
    }
    expect((await call(submit, { body: { ...input("x"), repoUrl: "javascript:alert(1)" } })).status).toBe(400);
  });
});

describe("a review", () => {
  test("puts an approved plugin into the catalogue, and a new version replaces it", async () => {
    const name = unique("Chart plugin");
    const first = await send(name);
    signIn(reviewer);
    const approved = await decide(first.id, first.updatedAt);
    expect(approved.body.submission).toMatchObject({ status: "approved", reviewerId: reviewer.id });
    const { pluginId } = approved.body.submission;
    expect(await prisma.plugin.findUniqueOrThrow({ where: { id: pluginId } })).toMatchObject({ name, version: "1.0.0", visibility: "PUBLIC", createdById: author.id });
    expect(await auditActions(first.id)).toEqual(["submission:review"]);

    signIn(author);
    const changed = await call(changeSubmission, { method: "PATCH", params: { id: first.id }, body: { version: "2.0.0" } });
    // What readers of the catalogue get was approved, so a change waits for a new decision.
    expect(changed.body.submission.status).toBe("in_review");
    expect((await prisma.plugin.findUniqueOrThrow({ where: { id: pluginId } })).version).toBe("1.0.0");
    signIn(reviewer);
    expect((await decide(first.id, changed.body.submission.updatedAt)).status).toBe(200);
    expect((await prisma.plugin.findUniqueOrThrow({ where: { id: pluginId } })).version).toBe("2.0.0");
  });

  test("nobody takes over the plugin of somebody else by its name", async () => {
    const name = unique("Popular");
    const original = await send(name);
    signIn(reviewer);
    await decide(original.id, original.updatedAt);
    author = await createUser("writer");
    const copy = await send(name);
    signIn(reviewer);
    expect((await decide(copy.id, copy.updatedAt)).status).toBe(409);
    expect((await prisma.pluginSubmission.findUniqueOrThrow({ where: { id: copy.id } })).status).toBe("IN_REVIEW");
  });

  test("counts for the version the reviewer saw", async () => {
    const submission = await send(unique("Moving target"));
    await call(changeSubmission, { method: "PATCH", params: { id: submission.id }, body: { manifest: manifest("Something else") } });
    signIn(reviewer);
    expect((await decide(submission.id, submission.updatedAt)).status).toBe(409);
    expect(await prisma.plugin.count({ where: { name: "Something else" } })).toBe(0);
  });

  test("can ask for changes with a note", async () => {
    const submission = await send(unique("Almost"));
    signIn(reviewer);
    await decide(submission.id, submission.updatedAt, "draft", "Add a license");
    signIn(author);
    expect((await call(list)).body.submissions).toMatchObject([{ status: "draft", notes: "Add a license" }]);
  });
});
