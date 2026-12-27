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

/** A workspace with its members. It does not exist for people who do not belong to it. */
export async function getWorkspace(actor: Actor, id: string) {
  const workspace = await prisma.workspace.findFirst({
    where: { AND: [{ id }, visibleTo(actor)] },
    select: { ...workspaceSelect, members: { orderBy: { joinedAt: "asc" }, take: 500, select: memberSelect } },
  });
  if (!workspace) {
    throw notFound("Workspace not found");
  }
  return workspace;
}

export type WorkspaceDetails = Awaited<ReturnType<typeof getWorkspace>>;

/** Managers of the site and owners of the workspace change it. */
export const canManageWorkspace = (actor: Actor, { members }: Pick<WorkspaceDetails, "members">) =>
  can(actor, "workspace:manage") || members.some(({ user, role }) => user.id === actor.id && role === "OWNER");

async function loadManaged(actor: Actor, id: string) {
  const workspace = await getWorkspace(actor, id);
  if (!canManageWorkspace(actor, workspace)) {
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

/** Somebody has to be able to manage the workspace when no manager of the site is around. */
function assertKeepsOwner({ members }: WorkspaceDetails, userId: string) {
  const owners = members.filter(({ role }) => role === "OWNER");
  if (owners.length === 1 && owners[0].user.id === userId) {
    throw conflict("A workspace needs an owner. Make somebody else the owner first.");
  }
}

export async function changeMember(actor: Actor, id: string, userId: string, role: WorkspaceRole) {
  const workspace = await loadManaged(actor, id);
  if (role !== "OWNER") {
    assertKeepsOwner(workspace, userId);
  }
  const { count } = await prisma.workspaceMember.updateMany({ where: { workspaceId: id, userId }, data: { role } });
  if (count === 0) {
    throw notFound("Member not found");
  }
  await audit(actor.id, "change_member", id, { userId, role });
}

/** Owners remove others, and everybody can leave. */
export async function removeMember(actor: Actor, id: string, userId: string) {
  const workspace = userId === actor.id ? await getWorkspace(actor, id) : await loadManaged(actor, id);
  assertKeepsOwner(workspace, userId);
  const { count } = await prisma.workspaceMember.deleteMany({ where: { workspaceId: id, userId } });
  if (count === 0) {
    throw notFound("Member not found");
  }
  await audit(actor.id, "remove_member", id, { userId });
}

export type MemberPresence = { readonly userId: string; readonly state: "writing" | "here" };

/** Which members are writing something right now, and which are looking at the workspace. */
export async function presentMembers(actor: Actor, id: string): Promise<MemberPresence[]> {
  const { members } = await getWorkspace(actor, id);
  const places = await whereAre(members.map(({ user }) => user.id));
  return members.flatMap(({ user }) => {
    const found = places.get(user.id);
    return found ? [{ userId: user.id, state: found.state === "editing" ? ("writing" as const) : ("here" as const) }] : [];
  });
}
