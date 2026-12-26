#!/usr/bin/env node
/**
 * Fills a local database with many posts, tags, images, comments and audit entries, to look at query
 * plans and response times with realistic amounts of data.
 *
 *   DATABASE_URL="$(pnpm --silent db:fresh --print-url)" pnpm db:seed:large [--posts 10000]
 *
 * It only adds rows, and refuses hosts that are not this machine.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

import { PrismaClient } from "@prisma/client";

import { LOCAL_HOSTS } from "./db-fresh.mjs";

const WORDS =
  "cache query index latency deploy release rollback schema migration worker queue retry timeout budget metric trace alert incident review draft editor reader article layout contrast keyboard focus heading token palette spacing service gateway proxy session cookie header payload stream buffer thread process memory profile benchmark throughput tenant workspace plugin webhook signature secret rotation audit policy limit window bucket region failover replica primary lock transaction isolation commit".split(
    " ",
  );
const CHUNK = 500;
const DAY = 86_400_000;

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const sentence = (length = 12) => Array.from({ length }, () => pick(WORDS)).join(" ");
const paragraph = () => Array.from({ length: 5 }, () => `${sentence()}.`).join(" ");
/** About 600 words. */
const article = (image) =>
  ["Intro", "Problem", "Approach", "Result"]
    .map((heading) => `## ${heading} ${sentence(2)}\n\n${paragraph()}\n\n${paragraph()}\n`)
    .join("\n") + (image ? `\n![Diagram](${image})\n` : "");

async function insert(delegate, rows) {
  for (let start = 0; start < rows.length; start += CHUNK) {
    await delegate.createMany({ data: rows.slice(start, start + CHUNK) });
  }
}

export async function seedLarge(prisma, { posts: amount }) {
  const run = randomBytes(3).toString("hex");
  const id = (kind, index) => `large-${run}-${kind}-${index}`;
  const list = (length, make) => Array.from({ length }, (_, index) => make(index));
  const past = (days) => new Date(Date.now() - Math.random() * days * DAY);

  const users = list(50, (index) => ({ id: id("user", index), email: `${id("user", index)}@devlogia.test`, passwordHash: "x", name: `Author ${index}`, slug: id("author", index) }));
  const tags = list(200, (index) => ({ id: id("tag", index), name: `${pick(WORDS)} ${run} ${index}`, slug: id("tag", index) }));
  const media = list(Math.ceil(amount / 5), (index) => {
    const path = `uploads/2026-01-01/${randomUUID()}.png`;
    return { id: id("media", index), path, publicUrl: `/${path}`, mimeType: "image/png", sizeBytes: 1000, checksum: "0".repeat(64), ownerId: pick(users).id, createdAt: past(700), width: 1600, height: 900 };
  });
  const posts = list(amount, (index) => {
    const status = Math.random() < 0.8 ? "PUBLISHED" : pick(["DRAFT", "DRAFT", "IN_REVIEW", "APPROVED"]);
    const createdAt = past(1500);
    return {
      id: id("post", index),
      slug: id("post", index),
      title: `${sentence(5)} ${index}`,
      summary: sentence(18),
      contentMdx: article(index % 4 === 0 ? pick(media).publicUrl : null),
      wordCount: 600,
      coverUrl: index % 3 === 0 ? pick(media).publicUrl : null,
      status,
      publishedAt: status === "PUBLISHED" ? createdAt : null,
      createdAt,
      updatedAt: createdAt,
      authorId: pick(users).id,
    };
  });

  await insert(prisma.user, users);
  await insert(prisma.tag, tags);
  await insert(prisma.media, media);
  await insert(prisma.post, posts);
  await insert(
    prisma.postTag,
    posts.flatMap((post) => [...new Set([pick(tags).id, pick(tags).id, pick(tags).id])].map((tagId) => ({ postId: post.id, tagId }))),
  );
  await insert(
    prisma.comment,
    list(amount * 2, (index) => ({ id: id("comment", index), postId: pick(posts).id, authorName: "Reader", authorEmail: "reader@example.com", content: sentence(20), status: pick(["APPROVED", "APPROVED", "APPROVED", "PENDING", "SPAM"]), createdAt: past(1500) })),
  );
  await insert(
    prisma.auditLog,
    list(amount * 5, (index) => ({ id: id("audit", index), userId: pick(users).id, action: pick(["post:update", "post:publish", "media:create", "comment:approve"]), targetId: pick(posts).id, createdAt: past(1500) })),
  );
  return { posts: amount, tags: tags.length, media: media.length, comments: amount * 2, auditEntries: amount * 5 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = process.env.DATABASE_URL ?? "";
  const isLocal = url.startsWith("file:") || (URL.canParse(url) && LOCAL_HOSTS.includes(new URL(url).hostname));
  if (!isLocal) {
    console.error("db:seed:large only fills a database on this machine. Set DATABASE_URL to one.");
    process.exit(1);
  }
  const flag = process.argv.indexOf("--posts");
  const posts = flag === -1 ? 10_000 : Number(process.argv[flag + 1]);
  if (!Number.isInteger(posts) || posts < 1) {
    console.error("--posts needs a positive number.");
    process.exit(1);
  }
  const prisma = new PrismaClient();
  try {
    console.table(await seedLarge(prisma, { posts }));
  } finally {
    await prisma.$disconnect();
  }
}
