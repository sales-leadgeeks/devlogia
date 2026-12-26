import type { PostStatus } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { DELETE, PATCH } from "@/app/api/admin/pages/[id]/route";
import { POST as review } from "@/app/api/admin/pages/[id]/review/route";
import { POST as restore } from "@/app/api/admin/pages/[id]/revisions/[revisionId]/restore/route";
import { GET, POST } from "@/app/api/admin/pages/route";
import type { SessionUser } from "@/lib/api/handler";

import { auditActions, createPage, createUser, prisma, unique } from "./helpers/fixtures";
import { cacheCalls } from "./helpers/next";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

type Page = Awaited<ReturnType<typeof createPage>>;

const firstPublishedAt = new Date("2026-02-01T00:00:00.000Z");
const tomorrow = () => new Date(Date.now() + 86_400_000);
const reload = (page: { id: string }) => prisma.page.findUniqueOrThrow({ where: { id: page.id } });
const lastRevision = (pageId: string) => prisma.pageRevision.findFirstOrThrow({ where: { pageId }, orderBy: { createdAt: "desc" } });
const save = (page: Page, changes: object = {}) =>
  call(PATCH, {
    method: "PATCH",
    params: { id: page.id },
    body: {
      title: "About us",
      slug: page.slug,
      contentMdx: "# About us",
      expectedUpdatedAt: page.updatedAt.toISOString(),
      ...changes,
    },
  });

let admin: SessionUser;
let editor: SessionUser;

beforeEach(async () => {
  [admin, editor] = await Promise.all([createUser("admin"), createUser("editor")]);
  signIn(editor);
});

describe("admin pages routes (status/publishedAt)", () => {
  it("POST publishes a new page and returns published/status/publishedAt", async () => {
    signIn(admin);
    const slug = unique("about");
    const response = await call(POST, {
      body: { title: "About us", slug, contentMdx: "# About us", published: true, override: true },
    });

    expect(response.status).toBe(201);
    expect(response.body.page).toMatchObject({ published: true, status: "PUBLISHED", authorId: admin.id });
    expect(typeof response.body.page.publishedAt).toBe("string");
    expect(await auditActions(response.body.page.id)).toEqual(["page:create", "page:publish"]);
    expect((await lastRevision(response.body.page.id)).reason).toBe("publish");
    expect(cacheCalls).toContain(`/en/${slug}`);
  });

  it("POST without published creates a DRAFT", async () => {
    const { body } = await call(POST, { body: { title: "Draft page" } });
    expect(body.page).toMatchObject({ published: false, status: "DRAFT", publishedAt: null });
    expect(await auditActions(body.page.id)).toEqual(["page:create"]);
  });

  it("PATCH re-saving a published page keeps its original publishedAt", async () => {
    const page = await createPage({ status: "PUBLISHED", publishedAt: firstPublishedAt });
    const response = await save(page, { published: true });
    expect(response.status).toBe(200);
    expect(response.body.page).toMatchObject({
      published: true,
      status: "PUBLISHED",
      publishedAt: firstPublishedAt.toISOString(),
    });
    expect(await auditActions(page.id)).toEqual(["page:update"]);
  });

  it("PATCH published=false unpublishes and clears publishedAt", async () => {
    const page = await createPage({ status: "PUBLISHED", publishedAt: firstPublishedAt });
    const { body } = await save(page, { published: false });
    expect(body.page).toMatchObject({ published: false, status: "DRAFT", publishedAt: null });
    expect(await auditActions(page.id)).toEqual(["page:unpublish"]);
    expect((await lastRevision(page.id)).reason).toBe("manual");
  });

  it("PATCH published=true on a SCHEDULED page publishes it now", async () => {
    const page = await createPage({ status: "SCHEDULED", publishedAt: tomorrow(), title: "About us", contentMdx: "# About us" });
    const before = Date.now();
    const { body } = await save(page, { published: true });
    const publishedAt = new Date(body.page.publishedAt).getTime();
    expect(body.page).toMatchObject({ published: true, status: "PUBLISHED" });
    expect(publishedAt).toBeGreaterThanOrEqual(before);
    expect(publishedAt).toBeLessThanOrEqual(Date.now());
    expect(await auditActions(page.id)).toEqual(["page:publish"]);
    expect((await lastRevision(page.id)).reason).toBe("publish");
  });

  it("PATCH published=false on a SCHEDULED page returns it to DRAFT", async () => {
    const page = await createPage({ status: "SCHEDULED", publishedAt: tomorrow(), title: "About us", contentMdx: "# About us" });
    const { body } = await save(page, { published: false });
    expect(body.page).toMatchObject({ published: false, status: "DRAFT", publishedAt: null });
  });

  it("GET list adds the derived published field", async () => {
    const live = await createPage({ status: "PUBLISHED", publishedAt: firstPublishedAt });
    const scheduled = await createPage({ status: "SCHEDULED", publishedAt: tomorrow() });
    const { body } = await call(GET);
    const find = (id: string) => body.pages.find((page: { id: string }) => page.id === id);
    expect(find(live.id)).toMatchObject({ published: true, status: "PUBLISHED" });
    expect(find(scheduled.id)).toMatchObject({ published: false, status: "SCHEDULED" });
  });

  it("restore brings back the content and leaves a live page live", async () => {
    const page = await createPage({ status: "PUBLISHED", publishedAt: firstPublishedAt });
    const revision = await prisma.pageRevision.create({
      data: { pageId: page.id, reason: "manual", title: "Old title", slug: page.slug, contentMdx: "Old body", status: "DRAFT" },
    });
    const { body } = await call(restore, { params: { id: page.id, revisionId: revision.id }, body: {} });
    expect(body.page).toMatchObject({
      title: "Old title",
      contentMdx: "Old body",
      published: true,
      status: "PUBLISHED",
      publishedAt: firstPublishedAt.toISOString(),
    });
    expect(body.revisions).toHaveLength(2);
  });
});

describe("pages follow the same workflow as posts", () => {
  const step = (page: { id: string }, body: object) => call(review, { params: { id: page.id }, body });

  it("goes from draft to scheduled through a review by somebody else", async () => {
    const { body } = await call(POST, { body: { title: "Policy" } });
    const page = body.page;
    expect((await save(await reload(page), { published: true })).status).toBe(409);
    await step(page, { action: "submit" });
    const { updatedAt } = await reload(page);
    expect((await step(page, { action: "approve", expectedUpdatedAt: updatedAt })).status).toBe(403);

    signIn(admin);
    expect((await step(page, { action: "approve", expectedUpdatedAt: updatedAt })).body.page.status).toBe("APPROVED");
    const publishedAt = tomorrow().toISOString();
    const scheduled = await step(page, { action: "schedule", publishedAt });
    expect(scheduled.body).toMatchObject({ page: { status: "SCHEDULED", publishedAt }, message: "Page scheduled" });
    expect(await auditActions(page.id)).toEqual(["page:create", "page:submit", "page:approve", "page:scheduled"]);
  });

  it.each(["APPROVED", "SCHEDULED"] as PostStatus[])("editing a page that is %s reopens the review", async (status) => {
    const page = await createPage({ status, publishedAt: status === "SCHEDULED" ? tomorrow() : null });
    expect((await save(page)).body.page.status).toBe("IN_REVIEW");
  });

  it("detects conflicts, reserved addresses and missing permissions", async () => {
    const page = await createPage();
    expect((await save(page)).status).toBe(200);
    expect(await save(page, { title: "Stale" })).toMatchObject({ status: 409, body: { page: { title: "About us" } } });
    expect((await call(POST, { body: { title: "Admin", slug: "admin" } })).body.issues[0].path).toBe("slug");

    for (const role of ["writer", "viewer"] as const) {
      signIn(await createUser(role));
      expect((await save(page)).status).toBe(403);
      expect((await step(page, { action: "submit" })).status).toBe(403);
      expect((await call(DELETE, { method: "DELETE", params: { id: page.id } })).status).toBe(403);
    }
  });

  it("deletes a live page and announces it", async () => {
    const page = await createPage({ status: "PUBLISHED", publishedAt: firstPublishedAt });
    expect((await call(DELETE, { method: "DELETE", params: { id: page.id } })).status).toBe(200);
    expect(await auditActions(page.id)).toEqual(["page:delete"]);
    expect(cacheCalls).toContain(`/id/${page.slug}`);
    expect((await call(DELETE, { method: "DELETE", params: { id: page.id } })).status).toBe(404);
  });
});
