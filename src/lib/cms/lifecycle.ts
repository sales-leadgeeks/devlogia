import type { PostStatus } from "@prisma/client";

import { conflict, forbidden } from "@/lib/api/errors";
import { can, type OwnedResource, type Role } from "@/lib/rbac";

/**
 * The one state machine for posts and pages. Every way of changing a status goes through
 * `planTransition`: the editor, the review queue, bulk actions, revision restore and the scheduler.
 *
 *   DRAFT ─submit→ IN_REVIEW ─approve→ APPROVED ─publish→ PUBLISHED
 *     ↑               │  ↑                │  ↑                │
 *     │   request_changes  submit      schedule unschedule    │
 *     │               ↓  │                ↓  │                │
 *     │         CHANGES_REQUESTED      SCHEDULED ─(due)→ PUBLISHED
 *     └──────────── withdraw / unpublish ────────────────────┘
 *
 * This module is free of database and Node imports so client components can use it to show only the
 * actions that will succeed.
 */

export const LIFECYCLE_ACTIONS = [
  "submit",
  "withdraw",
  "request_changes",
  "approve",
  "schedule",
  "unschedule",
  "publish",
  "unpublish",
] as const;

export type LifecycleAction = (typeof LIFECYCLE_ACTIONS)[number];

type Transition = {
  readonly from: readonly PostStatus[];
  /** States that skip the approval. Allowed only with an explicit, audited override. */
  readonly overrideFrom?: readonly PostStatus[];
  readonly to: PostStatus;
  readonly permission: "submit_review" | "review" | "publish";
};

const NOT_APPROVED = ["DRAFT", "IN_REVIEW", "CHANGES_REQUESTED"] as const;

export const TRANSITIONS: Record<LifecycleAction, Transition> = {
  submit: { from: ["DRAFT", "CHANGES_REQUESTED"], to: "IN_REVIEW", permission: "submit_review" },
  withdraw: { from: ["IN_REVIEW", "CHANGES_REQUESTED", "APPROVED"], to: "DRAFT", permission: "submit_review" },
  request_changes: { from: ["IN_REVIEW", "APPROVED"], to: "CHANGES_REQUESTED", permission: "review" },
  approve: { from: ["IN_REVIEW"], to: "APPROVED", permission: "review" },
  // From SCHEDULED it changes the publish time.
  schedule: { from: ["APPROVED", "SCHEDULED"], overrideFrom: NOT_APPROVED, to: "SCHEDULED", permission: "publish" },
  unschedule: { from: ["SCHEDULED"], to: "APPROVED", permission: "publish" },
  publish: { from: ["APPROVED", "SCHEDULED"], overrideFrom: NOT_APPROVED, to: "PUBLISHED", permission: "publish" },
  unpublish: { from: ["PUBLISHED", "SCHEDULED"], to: "DRAFT", permission: "publish" },
};

export type ContentKind = "post" | "page";
export type LifecycleActor = { readonly id: string; readonly role: Role; readonly isActive?: boolean };

function hasPermission(
  actor: LifecycleActor,
  kind: ContentKind,
  permission: Transition["permission"] | "publish_unreviewed",
  resource: OwnedResource,
) {
  // Pages have no owner-only permissions, so only `post:submit_review` looks at the resource.
  return kind === "post" && permission === "submit_review"
    ? can(actor, "post:submit_review", resource)
    : can(actor, `${kind}:${permission}` as "post:publish");
}

const readable = (status: PostStatus) => status.toLowerCase().replaceAll("_", " ");

export type TransitionPlan = {
  readonly action: LifecycleAction;
  readonly from: PostStatus;
  readonly to: PostStatus;
  /** The content was never approved and an administrator chose to go ahead. */
  readonly isOverride: boolean;
};

export type TransitionRequest = {
  readonly kind: ContentKind;
  readonly status: PostStatus;
  readonly authorId?: string | null;
  readonly action: LifecycleAction;
  readonly actor: LifecycleActor;
  readonly override?: boolean;
};

/** Checks a status change and says what it does. Throws an `HttpError` that explains a refusal. */
export function planTransition(request: TransitionRequest): TransitionPlan {
  const { kind, status, action, actor } = request;
  const transition = TRANSITIONS[action];
  const resource = { authorId: request.authorId };

  if (!hasPermission(actor, kind, transition.permission, resource)) {
    throw forbidden(`You are not allowed to ${action.replaceAll("_", " ")} this ${kind}`);
  }
  if (action === "approve" && request.authorId && request.authorId === actor.id) {
    throw forbidden("You cannot approve your own work. Ask another editor to review it.");
  }

  const plan = { action, from: status, to: transition.to };
  if (transition.from.includes(status)) {
    return { ...plan, isOverride: false };
  }
  if (!transition.overrideFrom?.includes(status)) {
    throw conflict(`Cannot ${action.replaceAll("_", " ")} a ${kind} that is ${readable(status)}`);
  }
  if (!hasPermission(actor, kind, "publish_unreviewed", resource)) {
    throw conflict(`This ${kind} has to be approved before it can be published`);
  }
  if (!request.override) {
    throw conflict(`This ${kind} has not been approved. Confirm the override to publish it without a review.`, {
      details: { overrideRequired: true },
    });
  }
  return { ...plan, isOverride: true };
}

/** What to tell the person who just did it. */
export function describeAction(kind: ContentKind, action: LifecycleAction) {
  const name = kind === "post" ? "Post" : "Page";
  const messages: Record<LifecycleAction, string> = {
    submit: "Draft submitted for editorial review",
    withdraw: `${name} moved back to drafts`,
    request_changes: "Changes requested from author",
    approve: `${name} approved for publishing`,
    schedule: `${name} scheduled`,
    unschedule: `Schedule cancelled. The ${kind} stays approved.`,
    publish: `${name} published`,
    unpublish: `${name} taken offline and moved to drafts`,
  };
  return messages[action];
}

/** The action that leads from one status to another, for clients that send a target status. */
export function actionForStatus(from: PostStatus, to: PostStatus): LifecycleAction | null {
  if (from === to) {
    return null;
  }
  switch (to) {
    case "IN_REVIEW":
      return "submit";
    case "CHANGES_REQUESTED":
      return "request_changes";
    case "APPROVED":
      return from === "SCHEDULED" ? "unschedule" : "approve";
    case "SCHEDULED":
      return "schedule";
    case "PUBLISHED":
      return "publish";
    case "DRAFT":
      return from === "PUBLISHED" || from === "SCHEDULED" ? "unpublish" : "withdraw";
  }
}

/** What saving new content does to the status, given who saves it. */
export type EditPlan = {
  readonly status: PostStatus;
  /** An approval no longer covers the content, so the next reviewer has to look again. */
  readonly reopensReview: boolean;
  /** An administrator changed approved content and kept the approval. Recorded in the audit log. */
  readonly keepsApproval: boolean;
};

export function planEdit(request: Omit<TransitionRequest, "action" | "override">): EditPlan {
  const { kind, status, actor } = request;
  const resource = { authorId: request.authorId };
  const unchanged = { status, reopensReview: false, keepsApproval: false };

  if (status === "PUBLISHED") {
    if (!hasPermission(actor, kind, "publish", resource)) {
      throw forbidden(`This ${kind} is live. Ask an editor to change it.`);
    }
    return unchanged;
  }
  if (status !== "APPROVED" && status !== "SCHEDULED") {
    return unchanged;
  }
  if (hasPermission(actor, kind, "publish_unreviewed", resource)) {
    return { ...unchanged, keepsApproval: true };
  }
  return { status: "IN_REVIEW", reopensReview: true, keepsApproval: false };
}

export type AvailableAction = { readonly action: LifecycleAction; readonly needsOverride: boolean };

/** Actions the actor can take now, for showing buttons. The server checks again. */
export function availableActions(request: Omit<TransitionRequest, "action" | "override">): AvailableAction[] {
  return LIFECYCLE_ACTIONS.flatMap((action) => {
    try {
      const { isOverride } = planTransition({ ...request, action, override: true });
      return [{ action, needsOverride: isOverride }];
    } catch {
      return [];
    }
  });
}

/**
 * The publish time to store when content goes live. Backdating is allowed and a republished post
 * keeps its original date, but a live post never carries a date in the future.
 */
export function resolvePublishedAt(
  requested: Date | null | undefined,
  existing: Date | null,
  now: Date = new Date(),
): Date {
  const candidate = requested ?? existing ?? now;
  return candidate > now ? now : candidate;
}
