import { averageVectors, cosineSimilarity, generateEmbedding, isEmbeddingEnabled, readEmbedding, serializeVector } from "@/lib/ai/embeddings";
import { publiclyVisible } from "@/lib/cms/visibility";
import { prisma } from "@/lib/prisma";

/** The start of a text says what it is about, and long inputs cost more. */
const TEXT_LENGTH = 4_000;
const MAX_TOPICS = 8;
const ROUNDS = 10;
const STOP_WORDS = new Set(["with", "from", "your", "that", "this", "what", "when", "into", "about", "using", "have", "will", "yang", "dengan", "untuk", "dari", "pada", "dalam", "anda"]);

type Item = { readonly id: string; readonly vector: number[] };
export type Group<T extends Item> = { readonly center: number[]; readonly members: T[] };

const closest = (vector: number[], centers: readonly number[][]) =>
  centers.reduce((best, center, index) => (cosineSimilarity(vector, center) > cosineSimilarity(vector, centers[best]) ? index : best), 0);

/**
 * Puts articles with a similar meaning together (k-means). It starts with articles that are far
 * apart instead of random ones, so the same articles always give the same groups.
 */
export function groupByMeaning<T extends Item>(items: readonly T[], amount: number): Group<T>[] {
  if (items.length === 0) {
    return [];
  }
  const centers = [items[0].vector];
  while (centers.length < Math.min(amount, items.length)) {
    const similarity = (item: T) => Math.max(...centers.map((center) => cosineSimilarity(item.vector, center)));
    centers.push(items.reduce((far, item) => (similarity(item) < similarity(far) ? item : far)).vector);
  }
  let groups: Group<T>[] = [];
  for (let round = 0; round < ROUNDS; round += 1) {
    const members: T[][] = centers.map(() => []);
    for (const item of items) {
      members[closest(item.vector, centers)].push(item);
    }
    groups = centers.map((center, index) => ({ center, members: members[index] }));
    const moved = groups.map((group) => (group.members.length > 0 ? averageVectors(group.members.map(({ vector }) => vector)) : group.center));
    if (moved.every((center, index) => cosineSimilarity(center, centers[index]) > 0.9999)) {
      break;
    }
    centers.splice(0, centers.length, ...moved);
  }
  return groups.filter(({ members }) => members.length > 0);
}

type Text = { readonly title: string; readonly summary: string | null; readonly tags: ReadonlyArray<{ readonly tag: { readonly name: string } }> };

/** What the articles of a group have in common: tags count twice as much as words. */
export function commonWords(texts: readonly Text[]): string[] {
  const counts = new Map<string, number>();
  const count = (word: string, weight: number) => counts.set(word, (counts.get(word) ?? 0) + weight);
  for (const { title, summary, tags } of texts) {
    tags.forEach(({ tag }) => count(tag.name.toLowerCase(), 1));
    const words = `${title} ${summary ?? ""}`.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [];
    new Set(words.filter((word) => !STOP_WORDS.has(word))).forEach((word) => count(word, 0.5));
  }
  return [...counts].sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).slice(0, 8).map(([word]) => word);
}

/** Asks for the vectors of new and changed articles. What does not fit into the time follows next time. */
async function updateEmbeddings(budgetMs: number) {
  const deadline = Date.now() + budgetMs;
  const posts = await prisma.post.findMany({
    where: publiclyVisible(),
    select: { id: true, updatedAt: true, embedding: { select: { updatedAt: true, provider: true } } },
  });
  let created = 0;
  for (const { id, updatedAt, embedding } of posts) {
    if (Date.now() > deadline) {
      break;
    }
    // "local" vectors come from an old version and mean nothing.
    if (embedding && embedding.provider !== "local" && embedding.updatedAt >= updatedAt) {
      continue;
    }
    const post = await prisma.post.findUnique({ where: { id }, select: { title: true, summary: true, contentMdx: true } });
    const result = post && (await generateEmbedding([post.title, post.summary, post.contentMdx.slice(0, TEXT_LENGTH)].filter(Boolean).join("\n\n")));
    if (!result) {
      continue;
    }
    const data = { dimension: result.vector.length, model: result.model, provider: result.provider, vector: serializeVector(result.vector) };
    await prisma.embedding.upsert({ where: { postId: id }, create: { postId: id, ...data }, update: data });
    created += 1;
  }
  return created;
}

/** Finds out which published articles belong together. Does nothing without a provider of embeddings. */
export async function updateTopics(budgetMs = 25_000): Promise<{ embeddings: number; topics: number; articles: number }> {
  if (!isEmbeddingEnabled()) {
    return { embeddings: 0, topics: 0, articles: 0 };
  }
  const embeddings = await updateEmbeddings(budgetMs);
  const posts = await prisma.post.findMany({
    where: { ...publiclyVisible(), embedding: { isNot: null } },
    orderBy: { id: "asc" },
    select: { id: true, title: true, summary: true, tags: { select: { tag: { select: { name: true } } } }, embedding: true },
  });
  const all = posts.map(({ embedding, ...post }) => ({ ...post, vector: readEmbedding(embedding), model: embedding?.model }));
  // Vectors of different models cannot be compared. After a change of the model, the new ones count.
  const model = all.find(({ vector }) => vector.length > 0)?.model;
  const items = all.filter((item) => item.vector.length > 0 && item.model === model);
  const groups = groupByMeaning(items, Math.min(MAX_TOPICS, Math.max(2, Math.round(Math.sqrt(items.length)))));

  await prisma.$transaction(async (tx) => {
    await tx.postTopic.deleteMany();
    await tx.topicCluster.deleteMany();
    for (const { center, members } of groups) {
      const keywords = commonWords(members);
      await tx.topicCluster.create({
        data: {
          label: (keywords[0] ?? "Topic").replace(/^\p{L}/u, (letter) => letter.toUpperCase()).slice(0, 191),
          keywords,
          posts: { create: members.map(({ id, vector }) => ({ postId: id, score: cosineSimilarity(center, vector) })) },
        },
      });
    }
  });
  return { embeddings, topics: groups.length, articles: items.length };
}
