import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { updateTopics } from "@/lib/topics";

import { createPost, createUser, prisma, unique } from "./helpers/fixtures";

/** Only the articles of this test get a meaning: the others in the database belong to other tests. */
const mark = unique("topics");
const requests: string[] = [];

beforeEach(() => {
  vi.stubEnv("AI_PROVIDER", "openai");
  vi.stubEnv("AI_API_KEY", "key");
  requests.length = 0;
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { input } = JSON.parse(String(init.body)) as { input: string };
    if (!input.includes(mark)) {
      return Response.json({ error: "no" }, { status: 400 });
    }
    requests.push(input);
    return Response.json({ data: [{ embedding: input.includes("database") ? [1, 0, 0.1] : [0, 1, 0.1] }] });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("published articles are grouped by meaning, and only changed ones are sent again", async () => {
  const writer = await createUser("writer");
  const publish = (title: string) => createPost(writer, { title: `${title} ${mark}`, status: "PUBLISHED", publishedAt: new Date(Date.now() - 60_000) });
  const [index, backup, colors] = [await publish("A database index"), await publish("A database backup"), await publish("Colors in CSS")];
  const draft = await createPost(writer, { title: `Secret database ${mark}` });

  expect(await updateTopics()).toMatchObject({ embeddings: 3, topics: 2, articles: 3 });
  expect(requests.join()).not.toContain("Secret");
  const topicOf = async (postId: string) => (await prisma.postTopic.findFirst({ where: { postId } }))?.topicId;
  expect(await topicOf(index.id)).toBe(await topicOf(backup.id));
  expect(await topicOf(colors.id)).not.toBe(await topicOf(index.id));
  expect(await topicOf(draft.id)).toBeUndefined();

  await prisma.post.update({ where: { id: colors.id }, data: { summary: "Changed" } });
  requests.length = 0;
  expect(await updateTopics()).toMatchObject({ embeddings: 1, topics: 2 });
  expect(requests).toHaveLength(1);
});

test("without a provider everything stays as it is", async () => {
  vi.stubEnv("AI_PROVIDER", "none");
  const before = await prisma.topicCluster.count();
  expect(await updateTopics()).toEqual({ embeddings: 0, topics: 0, articles: 0 });
  expect(await prisma.topicCluster.count()).toBe(before);
});
