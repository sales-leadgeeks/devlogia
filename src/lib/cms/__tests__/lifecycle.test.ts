import type { PostStatus } from "@prisma/client";
import { describe, expect, test } from "vitest";

import { HttpError } from "@/lib/api/errors";
import {
  actionForStatus,
  availableActions,
  LIFECYCLE_ACTIONS,
  planEdit,
  planTransition,
  resolvePublishedAt,
  type LifecycleAction,
} from "@/lib/cms/lifecycle";
import type { Role } from "@/lib/rbac";
import { postStatusValues } from "@/lib/validations/post";

const AUTHOR = "author";
const actor = (role: Role, id = "someone-else") => ({ id, role });
const attempt = (role: Role, status: PostStatus, action: LifecycleAction, extra: { id?: string; override?: boolean } = {}) => {
  try {
    return planTransition({
      kind: "post",
      status,
      authorId: AUTHOR,
      action,
      actor: actor(role, extra.id),
      override: extra.override,
    }).to;
  } catch (error) {
    return (error as HttpError).status;
  }
};

/** What an editor who is not the author gets for every action (rows) in every status (columns). */
const EDITOR: Record<LifecycleAction, Record<PostStatus, PostStatus | 409>> = {
  submit: { DRAFT: "IN_REVIEW", IN_REVIEW: 409, CHANGES_REQUESTED: "IN_REVIEW", APPROVED: 409, SCHEDULED: 409, PUBLISHED: 409 },
  withdraw: { DRAFT: 409, IN_REVIEW: "DRAFT", CHANGES_REQUESTED: "DRAFT", APPROVED: "DRAFT", SCHEDULED: 409, PUBLISHED: 409 },
  request_changes: { DRAFT: 409, IN_REVIEW: "CHANGES_REQUESTED", CHANGES_REQUESTED: 409, APPROVED: "CHANGES_REQUESTED", SCHEDULED: 409, PUBLISHED: 409 },
  approve: { DRAFT: 409, IN_REVIEW: "APPROVED", CHANGES_REQUESTED: 409, APPROVED: 409, SCHEDULED: 409, PUBLISHED: 409 },
  schedule: { DRAFT: 409, IN_REVIEW: 409, CHANGES_REQUESTED: 409, APPROVED: "SCHEDULED", SCHEDULED: "SCHEDULED", PUBLISHED: 409 },
  unschedule: { DRAFT: 409, IN_REVIEW: 409, CHANGES_REQUESTED: 409, APPROVED: 409, SCHEDULED: "APPROVED", PUBLISHED: 409 },
  publish: { DRAFT: 409, IN_REVIEW: 409, CHANGES_REQUESTED: 409, APPROVED: "PUBLISHED", SCHEDULED: "PUBLISHED", PUBLISHED: 409 },
  unpublish: { DRAFT: 409, IN_REVIEW: 409, CHANGES_REQUESTED: 409, APPROVED: 409, SCHEDULED: "DRAFT", PUBLISHED: "DRAFT" },
};

describe("transitions", () => {
  test.each(LIFECYCLE_ACTIONS.flatMap((action) => postStatusValues.map((status) => [action, status] as const)))(
    "%s from %s",
    (action, status) => {
      expect(attempt("editor", status, action)).toBe(EDITOR[action][status]);
    },
  );

  test("publishing without approval needs an administrator and an explicit override", () => {
    for (const status of ["DRAFT", "IN_REVIEW", "CHANGES_REQUESTED"] as const) {
      expect(attempt("editor", status, "publish", { override: true })).toBe(409);
      expect(attempt("admin", status, "publish")).toBe(409);
      expect(attempt("admin", status, "publish", { override: true })).toBe("PUBLISHED");
      expect(attempt("superadmin", status, "schedule", { override: true })).toBe("SCHEDULED");
    }
    const plan = (override: boolean, status: PostStatus) =>
      planTransition({ kind: "post", status, action: "publish", actor: actor("admin"), override });
    expect(plan(true, "DRAFT").isOverride).toBe(true);
    // Sending the flag for an approved post does not make it an override.
    expect(plan(true, "APPROVED").isOverride).toBe(false);
  });

  test("nobody approves their own work, whatever their role", () => {
    for (const role of ["editor", "tenantAdmin", "admin", "superadmin"] as const) {
      expect(attempt(role, "IN_REVIEW", "approve", { id: AUTHOR })).toBe(403);
      expect(attempt(role, "IN_REVIEW", "approve")).toBe("APPROVED");
    }
  });

  test("writers submit and withdraw their own posts and nothing else", () => {
    const own = { id: AUTHOR };
    expect(attempt("writer", "DRAFT", "submit", own)).toBe("IN_REVIEW");
    expect(attempt("writer", "IN_REVIEW", "withdraw", own)).toBe("DRAFT");
    expect(attempt("writer", "DRAFT", "submit")).toBe(403);
    for (const action of ["request_changes", "approve", "schedule", "unschedule", "publish", "unpublish"] as const) {
      expect(attempt("writer", "APPROVED", action, own)).toBe(403);
    }
    expect(attempt("viewer", "DRAFT", "submit", own)).toBe(403);
  });
});

describe("edits", () => {
  const edit = (role: Role, status: PostStatus, id?: string) => () =>
    planEdit({ kind: "post", status, authorId: AUTHOR, actor: actor(role, id) });

  test("send approved and scheduled content back to review", () => {
    for (const status of ["APPROVED", "SCHEDULED"] as const) {
      expect(edit("writer", status, AUTHOR)()).toMatchObject({ status: "IN_REVIEW", reopensReview: true });
      expect(edit("editor", status)()).toMatchObject({ status: "IN_REVIEW", reopensReview: true });
      expect(edit("admin", status)()).toEqual({ status, reopensReview: false, keepsApproval: true });
    }
  });

  test("leave other statuses alone, and live posts to those who may publish", () => {
    expect(edit("writer", "CHANGES_REQUESTED", AUTHOR)()).toMatchObject({ status: "CHANGES_REQUESTED" });
    expect(edit("editor", "PUBLISHED")()).toMatchObject({ status: "PUBLISHED", reopensReview: false });
    expect(edit("writer", "PUBLISHED", AUTHOR)).toThrow(/live/);
  });
});

test("a target status maps to an action that is valid for it, or to none", () => {
  for (const from of postStatusValues) {
    expect(actionForStatus(from, from)).toBeNull();
    for (const to of postStatusValues.filter((status) => status !== from)) {
      const action = actionForStatus(from, to)!;
      const result = attempt("superadmin", from, action, { override: true });
      expect([to, 409]).toContain(result);
    }
  }
});

test("available actions match what the server accepts", () => {
  const actions = (role: Role, status: PostStatus, id?: string) =>
    availableActions({ kind: "post", status, authorId: AUTHOR, actor: actor(role, id) }).map(
      ({ action, needsOverride }) => (needsOverride ? `${action}!` : action),
    );
  expect(actions("writer", "DRAFT", AUTHOR)).toEqual(["submit"]);
  expect(actions("writer", "PUBLISHED", AUTHOR)).toEqual([]);
  expect(actions("editor", "IN_REVIEW")).toEqual(["withdraw", "request_changes", "approve"]);
  expect(actions("editor", "IN_REVIEW", AUTHOR)).toEqual(["withdraw", "request_changes"]);
  expect(actions("superadmin", "DRAFT")).toEqual(["submit", "schedule!", "publish!"]);
});

test("a live post never carries a future date", () => {
  const now = new Date("2026-07-11T12:00:00Z");
  const past = new Date("2026-01-01T00:00:00Z");
  const future = new Date("2027-01-01T00:00:00Z");
  expect(resolvePublishedAt(null, null, now)).toEqual(now);
  expect(resolvePublishedAt(null, past, now)).toEqual(past);
  expect(resolvePublishedAt(past, null, now)).toEqual(past);
  expect(resolvePublishedAt(future, past, now)).toEqual(now);
  expect(resolvePublishedAt(null, future, now)).toEqual(now);
});
