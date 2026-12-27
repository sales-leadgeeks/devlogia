import { z } from "zod";

import { notFound } from "@/lib/api/errors";
import { authorize, route, type SessionUser } from "@/lib/api/handler";
import { arrive, leave } from "@/lib/presence";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { idSchema } from "@/lib/validations/common";
import { getWorkspace } from "@/lib/workspaces";

const bodySchema = z.object({
  kind: z.enum(["post", "page", "workspace"]),
  id: idSchema,
  /** `gone` is sent when the page is closed. */
  state: z.enum(["viewing", "editing", "gone"]),
});

/** Names are only for people who could open the page as well. */
async function assertMayBeThere(user: SessionUser, { kind, id }: z.infer<typeof bodySchema>) {
  if (kind === "workspace") {
    await getWorkspace(user, id);
    return;
  }
  const item =
    kind === "post"
      ? await prisma.post.findUnique({ where: { id }, select: { authorId: true } })
      : await prisma.page.findUnique({ where: { id }, select: { authorId: true } });
  if (!item) {
    throw notFound();
  }
  if (kind === "post") {
    authorize(user, "post:view", { authorId: item.authorId! });
  } else if (!can(user, "page:view")) {
    throw notFound();
  }
}

/** Says that somebody is here, and returns who else is. */
export const POST = route(
  { access: "session", body: bodySchema, rateLimit: { name: "presence", limit: 120, windowMs: 60_000, by: "user" } },
  async ({ user, body }) => {
    const place = `${body.kind}:${body.id}`;
    if (body.state === "gone") {
      await leave(place, user.id);
      return { others: [] };
    }
    await assertMayBeThere(user, body);
    return { others: await arrive(place, { userId: user.id, name: user.name ?? user.email, state: body.state }) };
  },
);
