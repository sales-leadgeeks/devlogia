import { describe, expect, it } from "vitest";

import {
  ACTIONS,
  assignableRoles,
  can,
  grantScope,
  resolveHighestRole,
  type Action,
  type OwnableAction,
  type Role,
} from "@/lib/rbac";

/**
 * The whole role × action matrix, written out by hand so that a change to the permission table has
 * to be made twice on purpose. A = any resource, o = own resources only, - = denied.
 * Columns: superadmin, admin, tenantAdmin, editor, writer, viewer.
 */
const ROLES: Role[] = ["superadmin", "admin", "tenantAdmin", "editor", "writer", "viewer"];
const MATRIX: Record<Action, string> = {
  "post:view": "AAAAoA",
  "post:create": "AAAAA-",
  "post:update": "AAAAo-",
  "post:delete": "AAAAo-",
  "post:submit_review": "AAAAo-",
  "post:review": "AAAA--",
  "post:publish": "AAAA--",
  "post:publish_unreviewed": "AA----",
  "page:view": "AAAA-A",
  "page:create": "AAAA--",
  "page:update": "AAAA--",
  "page:delete": "AAAA--",
  "page:submit_review": "AAAA--",
  "page:review": "AAAA--",
  "page:publish": "AAAA--",
  "page:publish_unreviewed": "AA----",
  "series:view": "AAAAA-",
  "series:manage": "AAAA--",
  "media:view": "AAAAo-",
  "media:create": "AAAAA-",
  "media:update": "AAAAo-",
  "media:delete": "AAAAo-",
  "comment:view": "AAAAo-",
  "comment:moderate": "AAAAo-",
  "comment:delete": "AAAA--",
  "newsletter:view": "AA----",
  "newsletter:manage": "AA----",
  "system:view": "AA----",
  "system:manage": "AA----",
  "user:list": "A-A---",
  "user:create": "A-A---",
  "user:invite": "A-A---",
  "user:update": "A-A---",
  "user:activate": "A-A---",
  "user:deactivate": "A-A---",
  "user:delete": "A-----",
  "audit:view": "A-A---",
  "analytics:view": "A-A--A",
  "insights:view": "AAA--A",
  "topic:view": "AAAA--",
  "metrics:view": "A-----",
  "settings:manage": "A-----",
  "privacy:manage": "A-----",
  "content:export": "AA----",
  "content:import": "AA----",
  "api_key:view": "AAA---",
  "api_key:manage": "AA----",
  "ai:use": "AAAAA-",
  "ai:review_post": "AA----",
  "ai:extensions:view": "AAAA--",
  "ai:extensions:manage": "AAA---",
  "news:research": "AA----",
  "workspace:view": "AAAAA-",
  "workspace:join": "AAAAA-",
  "workspace:collaborate": "AAAAA-",
  "workspace:presence:update": "AAAAA-",
  "workspace:manage": "AAA---",
  "tenant:manage": "AAA---",
  "billing:view": "AAA---",
  "billing:manage": "AAA---",
  "billing:checkout": "AAA---",
  "marketplace:view": "AAA---",
  "marketplace:publish": "AAA---",
  "marketplace:manage": "AAA---",
  "submission:review": "AAA---",
  "webhook:test": "AAA---",
  "webhook:view": "AA----",
  "webhook:manage": "AA----",
  "federation:view": "AAA--A",
};

const SCOPES = { A: "any", o: "own", "-": "none" } as const;
// `can` only takes a resource for ownable actions; the matrix walks all of them.
const canOn = (user: Parameters<typeof can>[0], action: Action, authorId?: string) =>
  can(user, action as OwnableAction, { authorId });

describe("permission matrix", () => {
  it("lists every action", () => {
    expect(Object.keys(MATRIX).sort()).toEqual([...ACTIONS].sort());
  });

  describe.each(ACTIONS)("%s", (action) => {
    it.each(ROLES.map((role, index) => [role, MATRIX[action][index] as keyof typeof SCOPES] as const))(
      "%s: %s",
      (role, grant) => {
        const user = { id: "me", role, isActive: true };

        expect(grantScope(user, action)).toBe(SCOPES[grant]);
        expect(canOn(user, action, "someone-else")).toBe(grant === "A");
        expect(canOn(user, action, "me")).toBe(grant !== "-");
        expect(canOn({ ...user, isActive: false }, action, "me")).toBe(false);
      },
    );
  });
});

describe("can", () => {
  it("denies unknown actions for every role, including superadmin", () => {
    for (const role of ROLES) {
      for (const action of ["bogus", "post:publsh", "toString", "constructor", ""]) {
        expect(canOn({ id: "me", role }, action as Action, "me")).toBe(false);
      }
    }
  });

  it("denies a missing user and a resource without an author", () => {
    expect(can(null, "post:create")).toBe(false);
    expect(can({ id: "me", role: "writer" }, "post:update", { authorId: null })).toBe(false);
    expect(can({ id: "me", role: "writer" }, "post:update", {})).toBe(false);
  });

  it("requires the resource for ownable actions at compile time", () => {
    const writer = { id: "me", role: "writer" as const };
    // @ts-expect-error post:update depends on the author
    expect(can(writer, "post:update")).toBe(false);
    // @ts-expect-error misspelled actions do not compile
    expect(can(writer, "post:publsh")).toBe(false);
  });
});

describe("assignableRoles", () => {
  it("never lets an account manager assign a role with permissions they lack", () => {
    expect(assignableRoles("tenantAdmin")).toEqual(["editor", "writer", "viewer"]);
    for (const role of ["admin", "editor", "writer", "viewer"] as const) {
      expect(assignableRoles(role)).toEqual([]);
    }
    expect([...assignableRoles("superadmin")].sort()).toEqual([...ROLES].sort());
  });
});

describe("resolveHighestRole", () => {
  it("falls back to viewer and accepts aliases", () => {
    expect(resolveHighestRole(null)).toBe("viewer");
    expect(resolveHighestRole(["nonsense", ""])).toBe("viewer");
    expect(resolveHighestRole(["tenantadmin", "writer"])).toBe("tenantAdmin");
    expect(resolveHighestRole(["OWNER"])).toBe("superadmin");
  });
});
