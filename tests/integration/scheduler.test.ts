import { describe, expect, test, vi } from "vitest";

import { GET } from "@/app/api/cron/[job]/route";
import { publishDueContent } from "@/lib/cms/scheduled-publishing";

import { auditActions, createPage, createPost, createUser, prisma } from "./helpers/fixtures";
import { cacheCalls } from "./helpers/next";
import { call } from "./helpers/request";

const minutes = (count: number) => new Date(Date.now() + count * 60_000);

describe("publishDueContent", () => {
  test("publishes posts and pages whose publish time has arrived, and no others", async () => {
    const writer = await createUser("writer");
    const dueAt = minutes(-1);
    const due = await createPost(writer, { status: "SCHEDULED", publishedAt: dueAt });
    const duePage = await createPage({ status: "SCHEDULED", publishedAt: dueAt });
    const later = await createPost(writer, { status: "SCHEDULED", publishedAt: minutes(5) });
    const approved = await createPost(writer, { status: "APPROVED", publishedAt: dueAt });

    const result = await publishDueContent();
    expect(result).toMatchObject({ published: 2, failed: 0 });
    expect(result.effects.flatMap((effect) => effect.paths).sort()).toEqual([`/${duePage.slug}`, `/blog/${due.slug}`].sort());

    const published = await prisma.post.findUniqueOrThrow({ where: { id: due.id } });
    expect(published).toMatchObject({ status: "PUBLISHED", publishedAt: dueAt });
    expect((await prisma.page.findUniqueOrThrow({ where: { id: duePage.id } })).status).toBe("PUBLISHED");
    expect((await prisma.post.findUniqueOrThrow({ where: { id: later.id } })).status).toBe("SCHEDULED");
    expect((await prisma.post.findUniqueOrThrow({ where: { id: approved.id } })).status).toBe("APPROVED");

    const entry = await prisma.auditLog.findFirstOrThrow({ where: { targetId: due.id } });
    expect(entry).toMatchObject({
      userId: null,
      action: "post:publish",
      meta: { slug: due.slug, source: "scheduled-worker", from: "SCHEDULED" },
    });
    expect(await prisma.postRevision.count({ where: { postId: due.id, reason: "publish" } })).toBe(1);
  });

  test("several workers at once publish each post exactly once", async () => {
    const writer = await createUser("writer");
    const posts = await Promise.all(
      Array.from({ length: 6 }, () => createPost(writer, { status: "SCHEDULED", publishedAt: minutes(-1) })),
    );

    const results = await Promise.all([publishDueContent(), publishDueContent(), publishDueContent()]);
    expect(results.reduce((sum, result) => sum + result.published, 0)).toBe(6);
    for (const post of posts) {
      expect(await auditActions(post.id)).toEqual(["post:publish"]);
      const events = await prisma.outboxEvent.findMany({ where: { eventType: "post.published" } });
      expect(events.filter((event) => (event.payload as { id: string }).id === post.id)).toHaveLength(1);
    }
  });
});

test("the cron endpoint refreshes the pages it published", async () => {
  vi.stubEnv("CRON_SECRET", "cron-secret");
  const post = await createPost(await createUser("writer"), { status: "SCHEDULED", publishedAt: minutes(-1) });
  const params = { job: "publish-scheduled" };
  expect((await call(GET, { params })).status).toBe(401);
  // Another test file may run the same job in this moment.
  await vi.waitFor(async () => {
    const { body } = await call(GET, { params, headers: { Authorization: "Bearer cron-secret" } });
    expect(body).toMatchObject({ success: true, status: "ok", summary: { published: 1, failed: 0 } });
  });
  expect(cacheCalls).toContain(`/en/blog/${post.slug}`);
  vi.unstubAllEnvs();
});
