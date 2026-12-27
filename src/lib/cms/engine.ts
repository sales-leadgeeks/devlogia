import type { PostStatus, Prisma } from "@prisma/client";

import { badRequest, conflict, forbidden, notFound } from "@/lib/api/errors";
import {
  planEdit,
  planTransition,
  resolvePublishedAt,
  type ContentKind,
  type EditPlan,
  type LifecycleAction,
  type LifecycleActor,
  type TransitionPlan,
} from "@/lib/cms/lifecycle";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { siteConfig } from "@/lib/seo";

export type Tx = Prisma.TransactionClient;

export type ContentRow = {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly contentMdx: string;
  readonly status: PostStatus;
  readonly publishedAt: Date | null;
  readonly updatedAt: Date;
  readonly authorId?: string | null;
};

type StatusColumns = { status?: PostStatus; publishedAt?: Date | null };
export type RevisionReason = "autosave" | "manual" | "publish" | "restore";

/** Everything that differs between posts and pages. The engine below is shared. */
export type ContentAdapter<Row extends ContentRow, Input> = {
  readonly kind: ContentKind;
  find(tx: Tx, id: string): Promise<Row | null>;
  /** Creates a draft from the input. */
  create(tx: Tx, input: Input, authorId: string): Promise<Row>;
  /** False when saving the input would store exactly what is already there. */
  hasChanges(row: Row, input: Input): boolean;
  /**
   * Writes the columns only if `updatedAt` still matches the row, in a single statement. False when
   * somebody else saved first.
   */
  compareAndSet(tx: Tx, row: Row, input: Input | null, columns: StatusColumns): Promise<boolean>;
  snapshot(tx: Tx, row: Row, userId: string | null, reason: RevisionReason): Promise<void>;
  loadRevision(tx: Tx, id: string, revisionId: string): Promise<Input | null>;
  remove(tx: Tx, id: string): Promise<void>;
  /** When it becomes visible to readers, in the same transaction. */
  onPublished?(tx: Tx, row: Row, before: Row | null): Promise<void>;
  publicPath(slug: string): string;
};

/** What has to happen outside the transaction, once it is committed. */
export type ContentEffects = {
  /** Public pages that showed the content before or show it now. */
  readonly paths: readonly string[];
  /** Webhook events were queued. */
  readonly hasEvents: boolean;
};

export type ContentChange<Row> = { readonly row: Row; readonly effects: ContentEffects };

const NO_EFFECTS: ContentEffects = { paths: [], hasEvents: false };

/** "Now" on somebody's computer may be a little later than here. */
const CLOCK_DIFFERENCE_MS = 5 * 60_000;
const isLive = (row: Pick<ContentRow, "status">) => row.status === "PUBLISHED";

export type TransitionInput = {
  readonly action: LifecycleAction;
  /**
   * For `schedule` the time to go live; for `publish` an optional earlier date to show. Null with
   * `unpublish` forgets the date; otherwise it is kept, so that republishing restores it.
   */
  readonly publishAt?: Date | null;
  /** Publish or schedule content that was never approved. Administrators only. */
  readonly override?: boolean;
  /** Shown to the author with the review decision, and kept in the audit log. */
  readonly feedback?: string;
};

function statusColumns(row: ContentRow, transition: TransitionInput, plan: TransitionPlan, now: Date): StatusColumns {
  if (plan.action === "schedule") {
    const publishAt = transition.publishAt ?? row.publishedAt;
    if (!publishAt || publishAt <= now) {
      throw badRequest(
        publishAt ? "Scheduled publish time must be in the future" : "Scheduled posts require a future publish time",
      );
    }
    return { status: plan.to, publishedAt: publishAt };
  }
  if (plan.action === "publish") {
    return { status: plan.to, publishedAt: resolvePublishedAt(transition.publishAt, row.publishedAt, now) };
  }
  if (plan.action === "unpublish" && transition.publishAt === null) {
    return { status: plan.to, publishedAt: null };
  }
  return { status: plan.to };
}

/** Drafts may be empty. Everything on its way to readers may not. */
const NEEDS_CONTENT: readonly LifecycleAction[] = ["submit", "approve", "schedule", "publish"];

const AUDIT_NAMES: Partial<Record<LifecycleAction, string>> = { schedule: "scheduled" };

type RecordInput<Row extends ContentRow> = {
  readonly before: Row | null;
  readonly after: Row;
  readonly userId: string | null;
  readonly reason: RevisionReason;
  readonly edit?: EditPlan | null;
  readonly transition?: { readonly plan: TransitionPlan; readonly input: TransitionInput } | null;
  readonly source?: string;
};

type EventName = "published" | "updated" | "unpublished";
type EventRow = Pick<ContentRow, "id" | "slug" | "title" | "status" | "publishedAt">;

/** Tells other systems about something that readers see. `docs.ts` describes the body. */
export async function queueContentEvent(tx: Tx, eventType: string, row: EventRow, url: string, more: Readonly<Record<string, string>> = {}) {
  await tx.outboxEvent.create({
    data: {
      eventType,
      payload: {
        id: row.id,
        slug: row.slug,
        title: row.title,
        status: row.status,
        publishedAt: row.publishedAt?.toISOString() ?? null,
        // After a failure messages arrive in another order than they were sent.
        changedAt: new Date().toISOString(),
        url,
        ...more,
      },
    },
  });
}

/** `updatedAt` is the version number of a row, so it has to move even within one millisecond. */
export function nextUpdatedAt(previous: Date) {
  return new Date(Math.max(Date.now(), previous.getTime() + 1));
}

export function createContentEngine<Row extends ContentRow, Input>(adapter: ContentAdapter<Row, Input>) {
  const { kind } = adapter;
  const action = (name: string) => `${kind}:${name}`;

  /** Sends the stored version along, so the client can show the difference. */
  const stale = (row: Row) => conflict(`This ${kind} changed since you opened it`, { details: { [kind]: row } });

  function assertFresh(row: Row, expected: Date | undefined) {
    if (expected && expected.getTime() !== row.updatedAt.getTime()) {
      throw stale(row);
    }
  }

  async function mustFind(tx: Tx, id: string) {
    const row = await adapter.find(tx, id);
    if (!row) {
      throw notFound();
    }
    return row;
  }

  function assertCanEdit(actor: LifecycleActor, row: Row) {
    const allowed = kind === "post" ? can(actor, "post:update", row) : can(actor, "page:update");
    if (!allowed) {
      throw forbidden();
    }
  }

  /**
   * The side effects every change shares, inside its transaction: revision, audit entries and
   * webhook events. Nothing else in the code base writes these for posts or pages.
   */
  async function recordChange(tx: Tx, input: RecordInput<Row>): Promise<ContentEffects> {
    const { before, after, userId, transition } = input;
    const goesLive = isLive(after) && !(before && isLive(before));
    const leavesLive = Boolean(before && isLive(before)) && !isLive(after);
    const audit = (name: string, meta: Prisma.InputJsonObject = {}) =>
      tx.auditLog.create({
        data: {
          userId,
          action: action(name),
          targetId: after.id,
          meta: { slug: after.slug, status: after.status, ...(input.source ? { source: input.source } : {}), ...meta },
        },
      });

    await adapter.snapshot(tx, after, userId, goesLive ? "publish" : input.reason);

    if (!before) {
      await audit("create");
    } else if (input.reason === "restore") {
      await audit("restore_revision");
    } else if (!transition && (input.reason !== "autosave" || isLive(after))) {
      // Autosaves of unpublished work arrive every few seconds and would bury everything else.
      await audit("update");
    }
    if (input.edit?.reopensReview) {
      await audit("reopen_review");
    }
    if (input.edit?.keepsApproval) {
      await audit("edit_approved");
    }
    if (transition) {
      const { plan, input: requested } = transition;
      await audit(AUDIT_NAMES[plan.action] ?? plan.action, {
        from: plan.from,
        ...(plan.isOverride ? { override: true } : {}),
        ...(requested.feedback ? { feedback: requested.feedback } : {}),
        ...(plan.action === "schedule" ? { publishedAt: after.publishedAt?.toISOString() ?? null } : {}),
      });
    }

    if (goesLive) {
      await adapter.onPublished?.(tx, after, before);
    }
    const touchesPublicSite = isLive(after) || Boolean(before && isLive(before));
    if (touchesPublicSite) {
      await queueEvent(tx, goesLive ? "published" : leavesLive ? "unpublished" : "updated", after, before);
    }

    return {
      paths: touchesPublicSite ? [...new Set([after.slug, before?.slug ?? after.slug])].map(adapter.publicPath) : [],
      hasEvents: touchesPublicSite,
    };
  }

  function queueEvent(tx: Tx, name: EventName, row: ContentRow, before: ContentRow | null) {
    const urlOf = ({ slug }: ContentRow) => `${siteConfig.url}${adapter.publicPath(slug)}`;
    // Whoever keeps a copy finds it under this address.
    const previous: Record<string, string> = name !== "published" && before && before.slug !== row.slug ? { previousUrl: urlOf(before) } : {};
    return queueContentEvent(tx, `${kind}.${name}`, row, urlOf(row), previous);
  }

  async function write(tx: Tx, row: Row, input: Input | null, columns: StatusColumns) {
    if (!(await adapter.compareAndSet(tx, row, input, columns))) {
      throw stale(await mustFind(tx, row.id));
    }
    return mustFind(tx, row.id);
  }

  async function applyTransition(
    tx: Tx,
    row: Row,
    actor: LifecycleActor,
    transition: TransitionInput,
    content: Input | null,
    edit: EditPlan | null,
    reason: RevisionReason,
    now: Date,
  ) {
    // New content is judged first: an edit can take the approval away that publishing needs.
    const plan = planTransition({
      kind,
      status: edit?.status ?? row.status,
      authorId: row.authorId,
      actor,
      action: transition.action,
      override: transition.override,
    });
    const after = await write(tx, row, content, statusColumns(row, transition, plan, now));
    if (NEEDS_CONTENT.includes(plan.action) && !after.contentMdx.trim()) {
      throw badRequest(`This ${kind} is empty. Write something first.`);
    }
    const effects = await recordChange(tx, {
      before: row,
      after,
      userId: actor.id,
      reason,
      edit,
      transition: { plan, input: transition },
    });
    return { row: after, effects };
  }

  return {
    /** Creates content as a draft and, when asked to, moves it on in the same transaction. */
    create(input: {
      readonly actor: LifecycleActor;
      readonly content: Input;
      readonly publishedAt?: Date | null;
      readonly reason?: RevisionReason;
      readonly transition?: TransitionInput | null;
      readonly now?: Date;
    }): Promise<ContentChange<Row>> {
      if (!can(input.actor, `${kind}:create`)) {
        throw forbidden();
      }
      return prisma.$transaction(async (tx) => {
        const created = await adapter.create(tx, input.content, input.actor.id);
        const draft = input.publishedAt ? await write(tx, created, null, { publishedAt: input.publishedAt }) : created;
        const reason = input.reason ?? "manual";
        const effects = await recordChange(tx, { before: null, after: draft, userId: input.actor.id, reason });
        if (!input.transition) {
          return { row: draft, effects };
        }
        return applyTransition(tx, draft, input.actor, input.transition, null, null, reason, input.now ?? new Date());
      });
    },

    /** Saves new content, optionally together with a status change. */
    save(input: {
      readonly id: string;
      readonly actor: LifecycleActor;
      readonly content: Input;
      /** The `updatedAt` the client last saw. Anything else means somebody saved in between. */
      readonly expectedUpdatedAt: Date;
      /**
       * The intended date of unpublished content, the go-live time of scheduled content, or the date
       * shown on live content. Undefined leaves it alone.
       */
      readonly publishedAt?: Date | null;
      readonly reason?: RevisionReason;
      readonly transition?: TransitionInput | null;
      readonly now?: Date;
    }): Promise<ContentChange<Row>> {
      return prisma.$transaction(async (tx) => {
        const row = await mustFind(tx, input.id);
        assertCanEdit(input.actor, row);
        assertFresh(row, input.expectedUpdatedAt);

        const now = input.now ?? new Date();
        const hasNewDate = input.publishedAt !== undefined && input.publishedAt?.getTime() !== row.publishedAt?.getTime();
        const isEdited = adapter.hasChanges(row, input.content);
        // A new date is not new content: it does not take an approval away.
        const edit =
          isEdited || (hasNewDate && isLive(row))
            ? planEdit({ kind, status: row.status, authorId: row.authorId, actor: input.actor })
            : null;
        const content = isEdited ? input.content : null;
        const reason = input.reason ?? "manual";

        let transition = input.transition ?? null;
        if (transition && transition.publishAt === undefined && hasNewDate) {
          transition = { ...transition, publishAt: input.publishedAt };
        } else if (!transition && row.status === "SCHEDULED" && hasNewDate && !edit?.reopensReview) {
          transition = { action: "schedule", publishAt: input.publishedAt };
        }
        if (transition) {
          return applyTransition(tx, row, input.actor, transition, content, edit, reason, now);
        }
        if (!isEdited && !hasNewDate) {
          return { row, effects: NO_EFFECTS };
        }

        if (hasNewDate && isLive(row) && input.publishedAt && input.publishedAt.getTime() > now.getTime() + CLOCK_DIFFERENCE_MS) {
          throw badRequest(`The date of a live ${kind} cannot be in the future. Unpublish it first to schedule it.`);
        }
        const after = await write(tx, row, content, {
          status: edit?.status ?? row.status,
          ...(hasNewDate
            ? { publishedAt: isLive(row) ? resolvePublishedAt(input.publishedAt, row.publishedAt, now) : input.publishedAt }
            : {}),
        });
        const effects = await recordChange(tx, { before: row, after, userId: input.actor.id, reason, edit });
        return { row: after, effects };
      });
    },

    /** Changes the status and leaves the content alone. */
    transition(
      input: TransitionInput & {
        readonly id: string;
        readonly actor: LifecycleActor;
        readonly expectedUpdatedAt?: Date;
        readonly now?: Date;
      },
    ): Promise<ContentChange<Row>> {
      return prisma.$transaction(async (tx) => {
        const row = await mustFind(tx, input.id);
        assertFresh(row, input.expectedUpdatedAt);
        return applyTransition(tx, row, input.actor, input, null, null, "manual", input.now ?? new Date());
      });
    },

    /**
     * Brings back the content of an earlier revision as a new edit. The status is not restored:
     * otherwise an old revision of a published post would be a way around the review.
     */
    restore(input: {
      readonly id: string;
      readonly revisionId: string;
      readonly actor: LifecycleActor;
      readonly expectedUpdatedAt?: Date;
    }): Promise<ContentChange<Row>> {
      return prisma.$transaction(async (tx) => {
        const row = await mustFind(tx, input.id);
        assertCanEdit(input.actor, row);
        assertFresh(row, input.expectedUpdatedAt);
        const content = await adapter.loadRevision(tx, input.id, input.revisionId);
        if (!content) {
          throw notFound("Revision not found");
        }

        const edit = planEdit({ kind, status: row.status, authorId: row.authorId, actor: input.actor });
        // Links to a live address keep working. The dialog says so.
        const restored = isLive(row) ? { ...content, slug: undefined } : content;
        const after = await write(tx, row, restored, { status: edit.status });
        const effects = await recordChange(tx, {
          before: row,
          after,
          userId: input.actor.id,
          reason: "restore",
          edit,
        });
        return { row: after, effects };
      });
    },

    /** Deletes the content for good. Taking something off the public site needs the publish right. */
    remove(input: { readonly id: string; readonly actor: LifecycleActor }): Promise<ContentChange<Row>> {
      return prisma.$transaction(async (tx) => {
        const row = await mustFind(tx, input.id);
        const { actor } = input;
        if (!(kind === "post" ? can(actor, "post:delete", row) : can(actor, "page:delete"))) {
          throw forbidden();
        }
        const isPublic = isLive(row) || row.status === "SCHEDULED";
        if (isPublic && !can(actor, `${kind}:publish`)) {
          throw forbidden(`This ${kind} is ${isLive(row) ? "live" : "scheduled"}. Ask an editor to take it down.`);
        }

        await adapter.remove(tx, row.id);
        if (isLive(row)) {
          await queueEvent(tx, "unpublished", { ...row, status: "DRAFT" }, null);
        }
        await tx.auditLog.create({
          data: {
            userId: actor.id,
            action: action("delete"),
            targetId: row.id,
            meta: { slug: row.slug, title: row.title, status: row.status },
          },
        });
        return {
          row,
          effects: { paths: isLive(row) ? [adapter.publicPath(row.slug)] : [], hasEvents: isLive(row) },
        };
      });
    },

    /**
     * Publishes one scheduled row that is due. Null when it no longer is: another worker was faster,
     * or somebody rescheduled it.
     */
    publishDue(id: string, now: Date): Promise<ContentChange<Row> | null> {
      return prisma.$transaction(async (tx) => {
        const row = await adapter.find(tx, id);
        if (!row || row.status !== "SCHEDULED" || !row.publishedAt || row.publishedAt > now) {
          return null;
        }
        if (!(await adapter.compareAndSet(tx, row, null, { status: "PUBLISHED" }))) {
          return null;
        }

        const after = await mustFind(tx, id);
        const plan = { action: "publish", from: row.status, to: after.status, isOverride: false } as const;
        const effects = await recordChange(tx, {
          before: row,
          after,
          userId: null,
          reason: "publish",
          transition: { plan, input: { action: "publish" } },
          source: "scheduled-worker",
        });
        return { row: after, effects };
      });
    },
  };
}
