import { Prisma } from "@prisma/client";

import { accountLabelSelect } from "@/lib/account/personal-data";
import { conflict, forbidden, notFound } from "@/lib/api/errors";
import { findPage } from "@/lib/pagination";
import { whereAre } from "@/lib/presence";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { slugify } from "@/lib/utils";

type Actor = NonNullable<Parameters<typeof can>[0]>;

const memberSelect = {
  id: true,
  role: true,
  joinedAt: true,
  user: { select: { id: true, name: true, ...accountLabelSelect } },
} satisfies Prisma.WorkspaceMemberSelect;

const workspaceSelect = {
  id: true,
  tenantId: true,
  name: true,
  slug: true,
  createdAt: true,
  _count: { select: { members: true } },
} satisfies Prisma.WorkspaceSelect;

/** Managers see every workspace. Everybody else sees those they belong to. */
const visibleTo = (actor: Actor): Prisma.WorkspaceWhereInput => (can(actor, "workspace:manage") ? {} : { members: { some: { userId: actor.id } } });

type ListOptions = { readonly tenantId?: string; readonly search?: string; readonly cursor?: string; readonly limit?: number };

export async function listWorkspaces(actor: Actor, { tenantId, search, cursor, limit = 20 }: ListOptions) {
  const { items, nextCursor } = await findPage({
    cursor,
    limit,
    sortBy: "createdAt",
    find: ({ where, ...page }) =>
      prisma.workspace.findMany({
        ...page,
        where: { AND: [where, visibleTo(actor), tenantId ? { tenantId } : {}, search ? { name: { contains: search } } : {}] },
        select: workspaceSelect,
      }),
  });
  return { workspaces: items, nextCursor };
}

/** A workspace and what the actor is in it. It does not exist for people who do not belong to it. */
export async function getWorkspace(actor: Actor, id: string) {
  const workspace = await prisma.workspace.findFirst({
    where: { AND: [{ id }, visibleTo(actor)] },
    select: { ...workspaceSelect, members: { where: { userId: actor.id }, select: { role: true } } },
  });
  if (!workspace) {
    throw notFound("Workspace not found");
  }
  const { members, ...details } = workspace;
  // Managers of the site and owners of the workspace change it.
  return { ...details, canManage: can(actor, "workspace:manage") || members[0]?.role === "OWNER" };
}

export async function listMembers(actor: Actor, id: string, { cursor, limit }: { readonly cursor?: string; readonly limit: number }) {
  await getWorkspace(actor, id);
  const { items, nextCursor } = await findPage({
    cursor,
    limit,
    sortBy: "joinedAt",
    find: ({ where, ...page }) => prisma.workspaceMember.findMany({ ...page, where: { AND: [where, { workspaceId: id }] }, select: memberSelect }),
  });
  return { members: items, nextCursor };
}

async function loadManaged(actor: Actor, id: string) {
  const workspace = await getWorkspace(actor, id);
  if (!workspace.canManage) {
    throw forbidden("Only owners of this workspace can change it.");
  }
  return workspace;
}

const audit = (userId: string, action: string, targetId: string, meta: Prisma.InputJsonObject = {}) =>
  prisma.auditLog.create({ data: { userId, action: `workspace:${action}`, targetId, meta } });

const slugTaken = (error: unknown) => {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    throw conflict("Another workspace has this address. Choose another name.");
  }
  throw error;
};

export async function createWorkspace(actor: Actor, { tenantId, name, slug }: { tenantId: string; name: string; slug?: string }) {
  const workspace = await prisma.workspace
    .create({
      data: {
        tenantId,
        name,
        slug: slugify(slug || name).slice(0, 191) || "workspace",
        createdBy: actor.id,
        members: { create: { userId: actor.id, role: "OWNER" } },
      },
      select: workspaceSelect,
    })
    .catch(slugTaken);
  await audit(actor.id, "create", workspace.id, { name });
  return workspace;
}

export async function updateWorkspace(actor: Actor, id: string, { name, slug }: { name?: string; slug?: string }) {
  await loadManaged(actor, id);
  const workspace = await prisma.workspace.update({ where: { id }, data: { name, slug }, select: workspaceSelect }).catch(slugTaken);
  await audit(actor.id, "update", id, { ...(name ? { name } : {}), ...(slug ? { slug } : {}) });
  return workspace;
}

export async function deleteWorkspace(actor: Actor, id: string) {
  const { name } = await loadManaged(actor, id);
  await prisma.$transaction([
    prisma.presenceState.deleteMany({ where: { session: { workspaceId: id } } }),
    prisma.collaborationSession.deleteMany({ where: { workspaceId: id } }),
    prisma.workspaceMember.deleteMany({ where: { workspaceId: id } }),
    prisma.workspace.delete({ where: { id } }),
    audit(actor.id, "delete", id, { name }),
  ]);
}

export type WorkspaceRole = "OWNER" | "EDITOR" | "VIEWER";

export async function addMember(actor: Actor, id: string, { email, userId, role }: { email?: string; userId?: string; role: WorkspaceRole }) {
  await loadManaged(actor, id);
  const user = await prisma.user.findFirst({ where: { ...(userId ? { id: userId } : { email }), isActive: true, deletedAt: null }, select: { id: true } });
  if (!user) {
    throw notFound("Nobody with this address has an account here.");
  }
  if (await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId: id, userId: user.id } } })) {
    throw conflict("This person is a member already.");
  }
  const member = await prisma.workspaceMember.create({ data: { workspaceId: id, userId: user.id, role }, select: memberSelect });
  await audit(actor.id, "add_member", id, { userId: user.id, role });
  return member;
}

/** Otherwise two owners who leave at the same moment both see the other one. */
const ONE_AT_A_TIME = { isolationLevel: "Serializable" } as const;

/** Somebody has to be able to manage the workspace when no manager of the site is around. */
async function assertKeepsOwner(tx: Prisma.TransactionClient, workspaceId: string, userId: string) {
  const owners = await tx.workspaceMember.findMany({ where: { workspaceId, role: "OWNER" }, take: 2, select: { userId: true } });
  if (owners.length === 1 && owners[0].userId === userId) {
    throw conflict("A workspace needs an owner. Make somebody else the owner first.");
  }
}

export async function changeMember(actor: Actor, id: string, userId: string, role: WorkspaceRole) {
  await loadManaged(actor, id);
  const { count } = await prisma.$transaction(async (tx) => {
    if (role !== "OWNER") {
      await assertKeepsOwner(tx, id, userId);
    }
    return tx.workspaceMember.updateMany({ where: { workspaceId: id, userId }, data: { role } });
  }, ONE_AT_A_TIME);
  if (count === 0) {
    throw notFound("Member not found");
  }
  await audit(actor.id, "change_member", id, { userId, role });
}

/** Owners remove others, and everybody can leave. */
export async function removeMember(actor: Actor, id: string, userId: string) {
  await (userId === actor.id ? getWorkspace(actor, id) : loadManaged(actor, id));
  const { count } = await prisma.$transaction(async (tx) => {
    await assertKeepsOwner(tx, id, userId);
    return tx.workspaceMember.deleteMany({ where: { workspaceId: id, userId } });
  }, ONE_AT_A_TIME);
  if (count === 0) {
    throw notFound("Member not found");
  }
  await audit(actor.id, "remove_member", id, { userId });
}

export type MemberPresence = { readonly userId: string; readonly state: "writing" | "here" };

/** Which members are writing something right now, and which are looking at the workspace. */
export async function presentMembers(actor: Actor, id: string): Promise<MemberPresence[]> {
  await getWorkspace(actor, id);
  const members = await prisma.workspaceMember.findMany({ where: { workspaceId: id }, take: 1_000, select: { userId: true } });
  const places = await whereAre(members.map(({ userId }) => userId));
  return Array.from(places, ([userId, { state }]) => ({ userId, state: state === "editing" ? "writing" : "here" }));
}
