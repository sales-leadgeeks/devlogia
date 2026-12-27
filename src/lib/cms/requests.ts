import type { PostStatus } from "@prisma/client";

import { conflict } from "@/lib/api/errors";
import type { TransitionInput } from "@/lib/cms/engine";
import { actionForStatus, type LifecycleAction } from "@/lib/cms/lifecycle";

type StatusRequest = {
  readonly action?: LifecycleAction;
  readonly status?: PostStatus;
  /** The on/off switch older page clients send. */
  readonly published?: boolean;
  readonly override?: boolean;
  readonly feedback?: string;
  readonly publishedAt?: Date | null;
};

function targetOfSwitch(current: PostStatus, published: boolean | undefined): PostStatus | undefined {
  if (published === undefined) {
    return undefined;
  }
  if (published) {
    return "PUBLISHED";
  }
  // "Off" says nothing about content that is not public, so work in review stays where it is.
  return current === "PUBLISHED" || current === "SCHEDULED" ? "DRAFT" : undefined;
}

/**
 * Turns what a client sent into a transition. New clients name the `action`; older ones send the
 * `status` they want, which only means something relative to the current one.
 */
export function readTransition(current: PostStatus, request: StatusRequest): TransitionInput | null {
  const target = request.status ?? targetOfSwitch(current, request.published);
  const action = request.action ?? (target ? actionForStatus(current, target) : null);
  if (!action) {
    return null;
  }
  if (request.action && request.status && actionForStatus(current, request.status) !== request.action) {
    throw conflict("The action and the status contradict each other. Send only the action.");
  }
  return {
    action,
    // Switching a page off always cleared its date as well.
    publishAt: request.published === false ? null : (request.publishedAt ?? undefined),
    override: request.override,
    feedback: request.feedback,
  };
}
