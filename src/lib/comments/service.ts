import type { CommentStatus, Prisma } from "@prisma/client";

import { inspectComment } from "@/lib/comments/spam";
import { badRequest, forbidden, notFound } from "@/lib/api/errors";
import { publiclyVisible } from "@/lib/cms/visibility";
import { deliverEmailsSoon, isEmailEnabled, queueEmail, type EmailMessage } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/ratelimit";
import { can, type Role } from "@/lib/rbac";
import { signValue } from "@/lib/security/signed-link";
import { siteConfig } from "@/lib/seo";
import { readSettings } from "@/lib/settings";

const DAY_MS = 24 * 60 * 60_000;

/** What readers get to see. Email addresses are not part of it. */
export const publicComment = {
  id: true,
  postId: true,
  parentId: true,
  authorName: true,
  content: true,
  createdAt: true,
} as const satisfies Prisma.CommentSelect;

type Db = Pick<Prisma.TransactionClient, "comment" | "emailMessage">;

/** Whether a post takes new comments. */
export async function commentsOpen(post: { readonly publishedAt: Date | null }, now = new Date()) {
  const { isOpen, closeAfterDays } = await readSettings("comments");
  const isRecent =
    closeAfterDays === null || !post.publishedAt || now.getTime() - post.publishedAt.getTime() < closeAfterDays * DAY_MS;
  return isOpen && isRecent;
}

type NewComment = {
  readonly postId: string;
  readonly parentId?: string | null;
  readonly authorName: string;
  readonly authorEmail: string;
  readonly content: string;
  readonly notifyReplies: boolean;
  readonly website?: string;
  readonly elapsedMs?: number;
};

export async function submitComment(input: NewComment) {
  const post = await prisma.post.findFirst({
    where: { id: input.postId, ...publiclyVisible() },
    select: { id: true, title: true, slug: true, publishedAt: true, author: { select: { email: true, isActive: true } } },
  });
  if (!post) {
    throw notFound("Post not found");
  }
  if (!(await commentsOpen(post))) {
    throw forbidden("This post does not take new comments");
  }

  const parent = input.parentId
    ? await prisma.comment.findFirst({ where: { id: input.parentId, postId: post.id, status: "APPROVED" } })
    : null;
  if (input.parentId && !parent) {
    throw badRequest("The comment you are replying to does not exist");
  }

  const since = new Date(Date.now() - DAY_MS);
  const same = await prisma.comment.findMany({
    where: { content: input.content, createdAt: { gte: since } },
    select: { ...publicComment, authorEmail: true, status: true },
    take: 5,
  });
  // A second click on the button, or a retry after a lost answer.
  const repeated = same.find((comment) => comment.postId === post.id && comment.authorEmail === input.authorEmail);
  if (repeated) {
    const { id, postId, parentId, authorName, content, createdAt, status } = repeated;
    return { id, postId, parentId, authorName, content, createdAt, status };
  }

  const { verdict, reasons } = inspectComment({ ...input, duplicates: same.length });
  const { autoApprove, notifyAuthors } = await readSettings("comments");
  const isKnown =
    autoApprove === "returning" &&
    (await prisma.comment.findFirst({ where: { authorEmail: input.authorEmail, status: "APPROVED" }, select: { id: true } })) !== null;
  const isApproved = verdict === "clean" && (autoApprove === "always" || isKnown);
  const status: CommentStatus = verdict === "spam" ? "SPAM" : isApproved ? "APPROVED" : "PENDING";

  const comment = await prisma.$transaction(async (tx) => {
    const created = await tx.comment.create({
      data: {
        postId: post.id,
        // Threads have two levels. A reply to a reply joins the thread and still notifies its author.
        parentId: parent ? (parent.parentId ?? parent.id) : null,
        replyToId: parent?.id ?? null,
        authorName: input.authorName,
        authorEmail: input.authorEmail,
        content: input.content,
        notifyReplies: input.notifyReplies,
        flags: reasons.join("; ").slice(0, 255) || null,
        status,
      },
      select: { ...publicComment, status: true },
    });
    if (status === "APPROVED") {
      await notifyParent(tx, created.id);
    }
    return created;
  });

  if (status === "PENDING" && notifyAuthors && post.author.isActive) {
    // One email per post and hour is enough to know that there is something to do.
    const { success } = await checkRateLimit(`comment-notice:${post.id}`, 1, 60 * 60_000);
    if (success) {
      await queueEmail(prisma, { kind: "comment-waiting", to: post.author.email, message: waitingEmail(post.title) });
    }
  }
  deliverEmailsSoon();
  return comment;
}

const waitingEmail = (title: string): EmailMessage => ({
  subject: `A comment on “${title}” is waiting`,
  heading: "A new comment is waiting for you",
  paragraphs: [`Somebody commented on “${title}”. Readers see it once you approve it.`],
  action: { label: "Read and decide", url: `${siteConfig.url}/admin/comments` },
  footer: "You get at most one of these emails per post and hour. An administrator can turn them off in the settings.",
});

/** Tells the author of the comment that was answered, if they asked for it. Once per reply. */
async function notifyParent(db: Db, replyId: string) {
  if (!isEmailEnabled()) {
    return;
  }
  const reply = await db.comment.findUnique({
    where: { id: replyId },
    select: {
      authorName: true,
      authorEmail: true,
      content: true,
      replyNotifiedAt: true,
      replyTo: { select: { authorEmail: true, authorName: true, notifyReplies: true, status: true } },
      post: { select: { title: true, slug: true } },
    },
  });
  const parent = reply?.replyTo;
  if (!reply || !parent?.notifyReplies || parent.status !== "APPROVED" || parent.authorEmail === reply.authorEmail || reply.replyNotifiedAt) {
    return;
  }

  await db.comment.update({ where: { id: replyId }, data: { replyNotifiedAt: new Date() } });
  const stopUrl = `${siteConfig.url}/unsubscribe/replies?token=${signValue("comment-replies", parent.authorEmail)}`;
  const excerpt = reply.content.length > 400 ? `${reply.content.slice(0, 400)}…` : reply.content;
  await queueEmail(db, {
    kind: "comment-reply",
    to: parent.authorEmail,
    message: {
      subject: `${reply.authorName} replied to your comment on “${reply.post.title}”`,
      heading: `${reply.authorName} replied to you`,
      paragraphs: [`Hello ${parent.authorName},`, `“${excerpt}”`],
      action: { label: "Read the discussion", url: `${siteConfig.url}/blog/${reply.post.slug}#comment-${replyId}` },
      footer: `You get this because you asked to hear about replies. Stop these emails: ${stopUrl}`,
    },
  });
}

export async function stopReplyNotifications(email: string) {
  await prisma.comment.updateMany({ where: { authorEmail: email, notifyReplies: true }, data: { notifyReplies: false } });
}

export type ModerationAction = "approve" | "pending" | "spam" | "delete";
const STATUS_OF = { approve: "APPROVED", pending: "PENDING", spam: "SPAM" } as const;

/** Decides about comments, one or many. Returns how many the moderator was allowed to change. */
export async function moderateComments(actor: { readonly id: string; readonly role: Role }, ids: readonly string[], action: ModerationAction) {
  const comments = await prisma.comment.findMany({
    where: { id: { in: [...ids] } },
    select: { id: true, status: true, post: { select: { authorId: true } } },
  });
  const allowed = comments.filter(({ post }) =>
    action === "delete" ? can(actor, "comment:delete") : can(actor, "comment:moderate", post),
  );

  await prisma.$transaction(async (tx) => {
    for (const comment of allowed) {
      if (action === "delete") {
        // Replies go with their comment, so one of them may be gone already.
        await tx.comment.deleteMany({ where: { id: comment.id } });
        await tx.auditLog.create({ data: { userId: actor.id, action: "comment:delete", targetId: comment.id } });
        continue;
      }
      const status = STATUS_OF[action];
      if (status === comment.status) {
        continue;
      }
      await tx.comment.update({ where: { id: comment.id }, data: { status } });
      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: "comment:update_status",
          targetId: comment.id,
          meta: { previousStatus: comment.status, newStatus: status },
        },
      });
      if (status === "APPROVED") {
        await notifyParent(tx, comment.id);
      }
    }
  });
  deliverEmailsSoon();
  return { found: comments.length, changed: allowed.length };
}

type CommentListOptions = {
  readonly status?: CommentStatus;
  readonly search?: string;
  /** Only comments on posts of this author. */
  readonly authorId?: string;
};

export function commentFilter({ status, search, authorId }: CommentListOptions): Prisma.CommentWhereInput {
  return {
    status,
    ...(authorId ? { post: { authorId } } : {}),
    ...(search
      ? {
          OR: [
            { authorName: { contains: search } },
            { authorEmail: { contains: search } },
            { content: { contains: search } },
            { post: { title: { contains: search } } },
          ],
        }
      : {}),
  };
}
