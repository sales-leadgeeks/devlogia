import type { TranslationStatus } from "@prisma/client";

import { conflict, forbidden } from "@/lib/api/errors";
import type { LifecycleActor } from "@/lib/cms/lifecycle";
import { can, type OwnedResource } from "@/lib/rbac";

/**
 * The way of a translation: DRAFT ─submit→ IN_REVIEW ─publish→ PUBLISHED, and back to DRAFT with
 * `withdraw` or `unpublish`. It follows the rules for posts: whoever may work on the post may work on
 * its translations, and somebody else than the last editor has to approve them.
 *
 * Free of database and Node imports, so that the editor shows only what will succeed.
 */
export const TRANSLATION_ACTIONS = ["submit", "withdraw", "publish", "unpublish"] as const;
export type TranslationAction = (typeof TRANSLATION_ACTIONS)[number];

type Request = {
  readonly actor: LifecycleActor;
  readonly post: OwnedResource;
  readonly status: TranslationStatus;
};

/** Throws when this person may not change the text now. */
export function planTranslationEdit({ actor, post, status }: Request) {
  if (!can(actor, "post:update", post)) {
    throw forbidden("You are not allowed to translate this post");
  }
  if (status === "PUBLISHED" && !can(actor, "post:publish")) {
    throw forbidden("This translation is live. Ask an editor to change it.");
  }
}

type ActionRequest = Request & {
  readonly action: TranslationAction;
  /** Who changed the text last. */
  readonly editorId: string | null;
  readonly override?: boolean;
};

export type TranslationPlan = { readonly to: TranslationStatus; readonly isOverride: boolean };

const readable = (status: TranslationStatus) => status.toLowerCase().replaceAll("_", " ");

export function planTranslationAction({ actor, post, status, action, editorId, override }: ActionRequest): TranslationPlan {
  const isAllowed = action === "submit" || action === "withdraw" ? can(actor, "post:submit_review", post) : can(actor, "post:publish");
  if (!isAllowed) {
    throw forbidden(`You are not allowed to ${action} this translation`);
  }
  const from: Record<TranslationAction, readonly TranslationStatus[]> = {
    submit: ["DRAFT"],
    withdraw: ["IN_REVIEW"],
    publish: ["DRAFT", "IN_REVIEW"],
    unpublish: ["PUBLISHED"],
  };
  if (!from[action].includes(status)) {
    throw conflict(`Cannot ${action} a translation that is ${readable(status)}`);
  }
  if (action !== "publish") {
    return { to: action === "submit" ? "IN_REVIEW" : "DRAFT", isOverride: false };
  }

  if (status === "IN_REVIEW" && editorId !== actor.id) {
    return { to: "PUBLISHED", isOverride: false };
  }
  if (!can(actor, "post:publish_unreviewed")) {
    throw conflict(status === "DRAFT" ? "This translation has to be reviewed first" : "Somebody else has to review what you wrote");
  }
  if (!override) {
    throw conflict("Nobody has reviewed this translation. Confirm the override to publish it anyway.", { details: { overrideRequired: true } });
  }
  return { to: "PUBLISHED", isOverride: true };
}

export type AvailableTranslationAction = { readonly action: TranslationAction; readonly needsOverride: boolean };

/** What the actor can do now, for showing buttons. The server checks again. */
export const availableTranslationActions = (request: Omit<ActionRequest, "action" | "override">): AvailableTranslationAction[] =>
  TRANSLATION_ACTIONS.flatMap((action) => {
    try {
      return [{ action, needsOverride: planTranslationAction({ ...request, action, override: true }).isOverride }];
    } catch {
      return [];
    }
  });
