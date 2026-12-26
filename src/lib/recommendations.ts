import type { Post } from "@prisma/client";

import {
  averageVectors,
  cosineSimilarity,
  generateEmbedding,
  isEmbeddingEnabled,
  readEmbedding,
  serializeVector,
} from "@/lib/ai/embeddings";
import { publiclyVisible } from "@/lib/cms/visibility";
import { logger } from "@/lib/logger";
import { initRedis } from "@/lib/redis";
import { findSimilarPosts, searchPosts } from "@/lib/search/posts";

const DEFAULT_LIMIT = 5;
const CACHE_TTL = Number(process.env.RECOMMENDER_CACHE_TTL ?? 3600);
const MAX_CANDIDATES = Math.max(25, Number(process.env.RECOMMENDER_MAX_CANDIDATES ?? 200));
const EMBEDDING_CONCURRENCY = Math.max(1, Number(process.env.RECOMMENDER_EMBED_CONCURRENCY ?? 3));

type PostWithEmbedding = Post & {
  embedding?: {
    id: string;
    vector: unknown;
    model: string;
    provider: string;
    dimension: number;
    updatedAt: Date;
  } | null;
  tags: Array<{ tag: { name: string } }>;
};

type RecommendationResult = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  score: number;
  publishedAt: string | null;
  tags: string[];
};

type RecommendationResponse = {
  items: RecommendationResult[];
  generatedAt: string;
  latencyMs: number;
  cache: "hit" | "miss";
  fallback: boolean;
};

function buildCacheKey(params: { postId?: string | null; query?: string | null; preferences?: string[] | null; limit: number }) {
  const parts = ["recommend:v3"];
  if (params.postId) parts.push(`post:${params.postId}`);
  if (params.query) parts.push(`query:${params.query.toLowerCase()}`);
  if (params.preferences?.length) parts.push(`pref:${params.preferences.sort().join(",")}`);
  parts.push(`limit:${params.limit}`);
  return parts.join(":");
}

function normalizePreference(preference: string) {
  return preference.toLowerCase().trim();
}

function scoreByPreference(tags: string[], preferences: string[]) {
  if (!preferences.length) return 0;
  const normalizedTags = tags.map((tag) => tag.toLowerCase());
  let score = 0;
  for (const preference of preferences) {
    if (normalizedTags.includes(preference)) {
      score += 0.05;
    }
  }
  return score;
}

export async function regenerateEmbeddingsForPosts(postIds?: string[]) {
  const prismaModule = await import("@/lib/prisma");
  const { prisma, isDatabaseEnabled } = prismaModule;
  if (!isDatabaseEnabled) {
    logger.warn("Database disabled. Skipping embedding regeneration.");
    return { generated: 0, skipped: 0 };
  }

  if (!isEmbeddingEnabled()) {
    logger.info("No embedding provider is configured. Related posts use tags and full-text similarity.");
    return { generated: 0, skipped: 0 };
  }

  const posts = await prisma.post.findMany({
    where: {
      ...publiclyVisible(),
      ...(postIds?.length ? { id: { in: postIds } } : {}),
    },
    include: {
      embedding: true,
      tags: { include: { tag: { select: { name: true } } } },
    },
  });

  let generated = 0;
  let skipped = 0;

  let cursor = 0;

  const worker = async () => {
    while (cursor < posts.length) {
      const post = posts[cursor];
      cursor += 1;
      if (!post) {
        continue;
      }

      const needsEmbedding = readEmbedding(post.embedding).length === 0 || post.embedding!.updatedAt < post.updatedAt;
      if (!needsEmbedding) {
        skipped += 1;
        continue;
      }

      const text = [post.title, post.summary ?? "", post.contentMdx.slice(0, 4000)].join("\n\n");
      const embedding = await generateEmbedding(text);
      if (!embedding) {
        skipped += 1;
        continue;
      }
      await prisma.embedding.upsert({
        where: { postId: post.id },
        create: {
          postId: post.id,
          dimension: embedding.vector.length,
          model: embedding.model,
          provider: embedding.provider,
          vector: serializeVector(embedding.vector),
        },
        update: {
          dimension: embedding.vector.length,
          model: embedding.model,
          provider: embedding.provider,
          vector: serializeVector(embedding.vector),
        },
      });

      await prisma.recommendationSnapshot.create({
        data: {
          embedding: { connect: { postId: post.id } },
          metadata: {
            postId: post.id,
            tags: post.tags.map((entry) => entry.tag.name),
            regeneratedAt: new Date().toISOString(),
          },
        },
      });

      generated += 1;
    }
  };

  const workerCount = Math.min(EMBEDDING_CONCURRENCY, posts.length || 1);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return { generated, skipped };
}

function buildPostFeatureVector(post: PostWithEmbedding) {
  const baseVector = readEmbedding(post.embedding);
  if (!baseVector.length) {
    return baseVector;
  }
  const preferenceVectors: number[][] = [];
  if (post.tags.length) {
    const tagVector = averageVectors(
      post.tags.map((entry, index) => {
        const weight = 1 - index * 0.05;
        return baseVector.map((value) => value * clamp(weight, 0.5, 1));
      }),
    );
    if (tagVector.length) {
      preferenceVectors.push(tagVector);
    }
  }
  if (!preferenceVectors.length) {
    return baseVector;
  }
  return averageVectors([baseVector, ...preferenceVectors]);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function buildTagIndex(posts: PostWithEmbedding[]) {
  const index = new Map<string, Set<string>>();
  for (const post of posts) {
    for (const entry of post.tags) {
      const tag = entry.tag.name.toLowerCase();
      if (!tag) continue;
      const bucket = index.get(tag) ?? new Set<string>();
      bucket.add(post.id);
      index.set(tag, bucket);
    }
  }
  return index;
}

function resolveCandidateIds(
  post: PostWithEmbedding,
  tagIndex: Map<string, Set<string>>,
  allIds: string[],
): string[] {
  const candidates = new Set<string>();
  for (const entry of post.tags) {
    const key = entry.tag.name.toLowerCase();
    const bucket = tagIndex.get(key);
    if (!bucket) continue;
    for (const id of bucket) {
      if (id !== post.id) {
        candidates.add(id);
      }
    }
  }

  if (!candidates.size) {
    for (const id of allIds) {
      if (id !== post.id) {
        candidates.add(id);
      }
      if (candidates.size >= MAX_CANDIDATES) {
        break;
      }
    }
  }

  return Array.from(candidates).slice(0, MAX_CANDIDATES);
}

async function fetchEmbeddings() {
  const prismaModule = await import("@/lib/prisma");
  const { prisma, isDatabaseEnabled } = prismaModule;
  if (!isDatabaseEnabled) {
    return [] as PostWithEmbedding[];
  }
  const posts = await prisma.post.findMany({
    where: publiclyVisible(),
    include: {
      embedding: true,
      tags: { include: { tag: { select: { name: true } } } },
    },
  });
  return posts as PostWithEmbedding[];
}

export async function rebuildRecommendations(limit = DEFAULT_LIMIT) {
  const prismaModule = await import("@/lib/prisma");
  const { prisma, isDatabaseEnabled } = prismaModule;
  if (!isDatabaseEnabled) {
    logger.warn("Database disabled. Skipping recommendation rebuild.");
    return { updated: 0 };
  }

  const posts = await fetchEmbeddings();
  const vectors = posts.map((post) => ({
    post,
    vector: buildPostFeatureVector(post),
  }));
  const vectorById = new Map(vectors.map((entry) => [entry.post.id, entry.vector]));
  const tagIndex = buildTagIndex(posts);
  const allIds = posts.map((post) => post.id);

  const recommendations: Array<{ source: string; target: string; score: number }> = [];

  for (const source of vectors) {
    if (!source.vector.length) {
      continue;
    }

    const candidateIds = resolveCandidateIds(source.post, tagIndex, allIds);
    if (!candidateIds.length) {
      continue;
    }

    const candidates: Array<{ target: string; score: number }> = [];
    for (const candidateId of candidateIds) {
      const targetVector = vectorById.get(candidateId) ?? [];
      if (!targetVector.length) continue;
      const score = cosineSimilarity(source.vector, targetVector);
      if (!Number.isFinite(score) || score <= 0) continue;
      candidates.push({ target: candidateId, score });
    }

    candidates
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .forEach((candidate) => {
        recommendations.push({ source: source.post.id, target: candidate.target, score: candidate.score });
      });
  }

  const uniqueSources = Array.from(new Set(recommendations.map((rec) => rec.source)));
  await prisma.$transaction([
    prisma.recommendation.deleteMany({ where: { sourcePostId: { in: uniqueSources } } }),
    ...recommendations.map((rec) =>
      prisma.recommendation.create({
        data: {
          sourcePostId: rec.source,
          targetPostId: rec.target,
          score: rec.score,
        },
      }),
    ),
  ]);

  return { updated: recommendations.length };
}

function mapPost(post: Post & { tags: Array<{ tag: { name: string } }> }, score: number): RecommendationResult {
  return {
    id: post.id,
    slug: post.slug,
    title: post.title,
    summary: post.summary,
    publishedAt: post.publishedAt?.toISOString() ?? null,
    tags: post.tags.map((entry) => entry.tag.name),
    score,
  };
}

async function buildFallback(limit: number) {
  const prismaModule = await import("@/lib/prisma");
  const { prisma, isDatabaseEnabled } = prismaModule;
  if (!isDatabaseEnabled) {
    return [] as RecommendationResult[];
  }
  const posts = await prisma.post.findMany({
    where: publiclyVisible(),
    orderBy: { publishedAt: "desc" },
    take: limit,
    include: { tags: { include: { tag: { select: { name: true } } } } },
  });
  return posts.map((post) => mapPost(post, 0.1));
}

async function fetchRecommendationsFromDb(postId: string, limit: number) {
  const prismaModule = await import("@/lib/prisma");
  const { prisma, isDatabaseEnabled } = prismaModule;
  if (!isDatabaseEnabled) {
    return [];
  }
  const records = await prisma.recommendation.findMany({
    where: { sourcePostId: postId },
    orderBy: { score: "desc" },
    take: limit,
    include: {
      target: {
        include: { tags: { include: { tag: { select: { name: true } } } } },
      },
    },
  });
  return records.map((record) => mapPost(record.target, record.score));
}

async function computeOnTheFly(
  sourceVector: number[] | null,
  limit: number,
  preferences: string[],
): Promise<RecommendationResult[]> {
  const posts = await fetchEmbeddings();
  if (!posts.length) {
    return [];
  }

  const normalizedPrefs = preferences.map(normalizePreference).filter(Boolean);
  const items: RecommendationResult[] = [];
  let baseVector: number[] | null = sourceVector;

  if (!baseVector) {
    baseVector = averageVectors(
      posts
        .map((post) => buildPostFeatureVector(post))
        .filter((vector) => vector.length),
    );
  }

  if (!baseVector || !baseVector.length) {
    return [];
  }

  for (const post of posts) {
    const vector = buildPostFeatureVector(post);
    if (!vector.length) continue;
    const similarity = cosineSimilarity(baseVector, vector);
    if (!Number.isFinite(similarity) || similarity <= 0) continue;
    const preferenceBoost = scoreByPreference(post.tags.map((entry) => entry.tag.name), normalizedPrefs);
    const score = similarity + preferenceBoost;
    items.push({
      id: post.id,
      slug: post.slug,
      title: post.title,
      summary: post.summary,
      publishedAt: post.publishedAt?.toISOString() ?? null,
      tags: post.tags.map((entry) => entry.tag.name),
      score,
    });
  }

  return items.sort((a, b) => b.score - a.score).slice(0, limit);
}

async function loadResults(ranked: ReadonlyArray<{ readonly id: string; readonly score: number }>) {
  const { prisma } = await import("@/lib/prisma");
  const posts = await prisma.post.findMany({
    where: { id: { in: ranked.map(({ id }) => id) }, ...publiclyVisible() },
    include: { tags: { include: { tag: { select: { name: true } } } } },
  });
  const byId = new Map(posts.map((post) => [post.id, post]));
  return ranked.flatMap(({ id, score }) => {
    const post = byId.get(id);
    return post ? [mapPost(post, score)] : [];
  });
}

/** By meaning when the post has an embedding, otherwise by shared tags and words. */
async function recommendForPost(postId: string, limit: number, preferences: string[]) {
  const { prisma, isDatabaseEnabled } = await import("@/lib/prisma");
  if (!isDatabaseEnabled) {
    return [];
  }
  const vector = readEmbedding(await prisma.embedding.findUnique({ where: { postId } }));
  if (vector.length > 0) {
    const stored = await fetchRecommendationsFromDb(postId, limit);
    const items = stored.length > 0 ? stored : await computeOnTheFly(vector, limit + 1, preferences);
    if (items.length > 0) {
      return items.filter((item) => item.id !== postId).slice(0, limit);
    }
  }
  return loadResults(await findSimilarPosts(postId, limit));
}

async function recommendForQuery(query: string, limit: number, preferences: string[]) {
  const embedding = await generateEmbedding(query);
  const items = embedding ? await computeOnTheFly(embedding.vector, limit, preferences) : [];
  if (items.length > 0) {
    return items;
  }
  const { isDatabaseEnabled } = await import("@/lib/prisma");
  return isDatabaseEnabled ? loadResults((await searchPosts({ query, limit })).results) : [];
}

export async function getRecommendations(params: {
  postId?: string | null;
  query?: string | null;
  limit?: number;
  userPreferences?: string[];
  useCache?: boolean;
}): Promise<RecommendationResponse> {
  const limit = clamp(Number(params.limit ?? DEFAULT_LIMIT), 1, 10);
  const redis = params.useCache === false ? null : await initRedis();
  const cacheKey = redis ? buildCacheKey({
    postId: params.postId,
    query: params.query,
    preferences: params.userPreferences ?? null,
    limit,
  }) : null;

  const started = Date.now();

  if (redis && cacheKey) {
    const cached = await redis.get(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as RecommendationResponse;
      return { ...parsed, latencyMs: Date.now() - started, cache: "hit" };
    }
  }

  let items: RecommendationResult[] = [];
  let fallback = false;

  if (params.postId) {
    items = await recommendForPost(params.postId, limit, params.userPreferences ?? []);
  }
  if (items.length === 0 && params.query) {
    items = await recommendForQuery(params.query, limit, params.userPreferences ?? []);
  }

  if (!items.length) {
    fallback = true;
    items = await buildFallback(limit);
  }

  const response: RecommendationResponse = {
    items,
    generatedAt: new Date().toISOString(),
    latencyMs: Date.now() - started,
    cache: "miss",
    fallback,
  };

  if (redis && cacheKey) {
    await redis.set(cacheKey, JSON.stringify(response), "EX", CACHE_TTL);
  }

  return response;
}
