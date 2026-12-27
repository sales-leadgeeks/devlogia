import { randomUUID } from "node:crypto";

import type { Prisma } from "@prisma/client";

import type { SessionUser } from "@/lib/api/handler";
import { prisma } from "@/lib/prisma";
import type { Role } from "@/lib/rbac";
import { toRoleName } from "@/lib/roles";

export { prisma };

export const ROLES: Role[] = ["superadmin", "admin", "tenantAdmin", "editor", "writer", "viewer"];

/** Unique per call, so test files can share the database and run in parallel. */
export const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 12)}`;

export async function createUser(role: Role, data: Partial<Prisma.UserCreateInput> = {}): Promise<SessionUser> {
  const user = await prisma.user.create({
    data: {
      email: `${unique(role.toLowerCase())}@devlogia.test`,
      passwordHash: "not-a-real-hash",
      isActive: true,
      roles: { create: { role: { connect: { name: toRoleName(role) } } } },
      ...data,
    },
  });
  return { id: user.id, email: user.email, name: user.email, role, isActive: user.isActive };
}

export async function createPost(author: { id: string }, data: Partial<Prisma.PostUncheckedCreateInput> = {}) {
  const slug = unique("post");
  return prisma.post.create({
    data: {
      title: `Title of ${slug}`,
      slug,
      summary: "A summary",
      contentMdx: "Body text",
      status: "DRAFT",
      authorId: author.id,
      ...data,
    },
  });
}

export async function createPage(data: Partial<Prisma.PageUncheckedCreateInput> = {}) {
  const slug = unique("page");
  return prisma.page.create({ data: { title: `Title of ${slug}`, slug, contentMdx: "Body text", status: "DRAFT", ...data } });
}

/** A comment readers can see, unless `data` says otherwise. */
export async function createComment(postId: string, data: Partial<Prisma.CommentUncheckedCreateInput> = {}) {
  return prisma.comment.create({
    data: { postId, authorName: "Reader", authorEmail: "reader@example.com", content: "Nice post", status: "APPROVED", ...data },
  });
}

export async function createMedia(ownerId: string | null) {
  const path = `uploads/${unique("file")}.png`;
  return prisma.media.create({
    data: {
      path,
      mimeType: "image/png",
      sizeBytes: 10,
      checksum: "0".repeat(64),
      publicUrl: `/${path}`,
      ownerId,
    },
  });
}

/** In the order they were written. Several fit into one millisecond, and the IDs contain a counter. */
export const auditActions = async (targetId: string) =>
  (await prisma.auditLog.findMany({ where: { targetId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] })).map((entry) => entry.action);

/** Keeps test files apart that change the same rows on purpose. All files share one database. */
export async function withLock<T>(name: string, work: () => Promise<T>) {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT GET_LOCK(${name}, 20)`;
      try {
        return await work();
      } finally {
        await tx.$queryRaw`SELECT RELEASE_LOCK(${name})`;
      }
    },
    { timeout: 30_000 },
  );
}
