/**
 * Who may do what. This table is the only place that decides; handlers, pages and components call
 * `can()` and never compare role names. An action missing from the table does not compile, and an
 * unknown string at runtime is denied for every role, superadmin included.
 *
 * `any` roles may act on every resource. `own` roles only on resources they authored, so callers
 * must pass the resource: the types make it a required argument for exactly those actions.
 */

export type Role = "superadmin" | "tenantAdmin" | "admin" | "editor" | "writer" | "viewer";

type Actor = { id: string; role: Role; isActive?: boolean } | null | undefined;

/** `authorId` is the user the resource belongs to: a post's author, a file's uploader. */
export type OwnedResource = { authorId?: string | null };

type Rule = { readonly any: readonly Role[]; readonly own?: readonly Role[] };

const OWNER = ["superadmin"] as const;
const ADMINS = ["superadmin", "admin"] as const;
const MANAGERS = ["superadmin", "admin", "tenantAdmin"] as const;
const EDITORIAL = ["superadmin", "admin", "tenantAdmin", "editor"] as const;
const AUTHORS = ["superadmin", "admin", "tenantAdmin", "editor", "writer"] as const;
/** User administration is deliberately not granted to `admin`, who runs content, not accounts. */
const USER_MANAGERS = ["superadmin", "tenantAdmin"] as const;

const PERMISSIONS = {
  "post:view": { any: [...EDITORIAL, "viewer"], own: ["writer"] },
  "post:create": { any: AUTHORS },
  "post:update": { any: EDITORIAL, own: ["writer"] },
  "post:delete": { any: EDITORIAL, own: ["writer"] },
  "post:submit_review": { any: EDITORIAL, own: ["writer"] },
  "post:review": { any: EDITORIAL },
  "post:publish": { any: EDITORIAL },
  "post:publish_unreviewed": { any: ADMINS },

  "page:view": { any: [...EDITORIAL, "viewer"] },
  "page:create": { any: EDITORIAL },
  "page:update": { any: EDITORIAL },
  "page:delete": { any: EDITORIAL },
  "page:submit_review": { any: EDITORIAL },
  "page:review": { any: EDITORIAL },
  "page:publish": { any: EDITORIAL },
  "page:publish_unreviewed": { any: ADMINS },

  "series:view": { any: AUTHORS },
  "series:manage": { any: EDITORIAL },

  "media:view": { any: EDITORIAL, own: ["writer"] },
  "media:create": { any: AUTHORS },
  "media:update": { any: EDITORIAL, own: ["writer"] },
  "media:delete": { any: EDITORIAL, own: ["writer"] },

  // The owner of a comment, for permissions, is the author of the post it was left on.
  "comment:view": { any: EDITORIAL, own: ["writer"] },
  "comment:moderate": { any: EDITORIAL, own: ["writer"] },
  "comment:delete": { any: EDITORIAL },

  "newsletter:view": { any: ADMINS },
  "newsletter:manage": { any: ADMINS },
  "system:view": { any: ADMINS },
  "system:manage": { any: ADMINS },

  "user:list": { any: USER_MANAGERS },
  "user:create": { any: USER_MANAGERS },
  "user:invite": { any: USER_MANAGERS },
  "user:update": { any: USER_MANAGERS },
  "user:activate": { any: USER_MANAGERS },
  "user:deactivate": { any: USER_MANAGERS },
  "user:delete": { any: OWNER },

  "audit:view": { any: USER_MANAGERS },
  "analytics:view": { any: ["superadmin", "tenantAdmin", "viewer"] },
  "insights:view": { any: [...MANAGERS, "viewer"] },
  "topic:view": { any: EDITORIAL },
  "metrics:view": { any: OWNER },
  "settings:manage": { any: OWNER },
  "privacy:manage": { any: OWNER },
  "content:export": { any: ADMINS },
  "content:import": { any: ADMINS },

  "api_key:view": { any: MANAGERS },
  "api_key:manage": { any: ADMINS },

  "ai:use": { any: AUTHORS },
  "ai:review_post": { any: ADMINS },
  "ai:extensions:view": { any: EDITORIAL },
  "ai:extensions:manage": { any: MANAGERS },
  "news:research": { any: ADMINS },

  "workspace:view": { any: AUTHORS },
  "workspace:join": { any: AUTHORS },
  "workspace:collaborate": { any: AUTHORS },
  "workspace:presence:update": { any: AUTHORS },
  "workspace:manage": { any: MANAGERS },

  "tenant:manage": { any: MANAGERS },
  "billing:view": { any: MANAGERS },
  "billing:manage": { any: MANAGERS },
  "billing:checkout": { any: MANAGERS },
  "marketplace:view": { any: MANAGERS },
  "marketplace:publish": { any: MANAGERS },
  "marketplace:manage": { any: MANAGERS },
  "submission:review": { any: MANAGERS },
  "webhook:test": { any: MANAGERS },
  "webhook:view": { any: ADMINS },
  "webhook:manage": { any: ADMINS },
  "federation:view": { any: [...MANAGERS, "viewer"] },
} as const satisfies Record<string, Rule>;

export type Action = keyof typeof PERMISSIONS;

/** Actions some role may only perform on its own resources. */
export type OwnableAction = {
  [A in Action]: (typeof PERMISSIONS)[A] extends { readonly own: readonly Role[] } ? A : never;
}[Action];

/** Actions that are decided by the role alone. */
export type GlobalAction = Exclude<Action, OwnableAction>;

export const ACTIONS = Object.keys(PERMISSIONS) as Action[];

export const ROLE_PRIORITY: Record<Role, number> = {
  superadmin: 5,
  admin: 4,
  tenantAdmin: 3,
  editor: 2,
  writer: 1,
  viewer: 0,
};

const ROLE_ALIASES: Record<string, Role> = {
  owner: "superadmin",
  administrator: "admin",
  tenant_admin: "tenantAdmin",
  tenantadmin: "tenantAdmin",
};

export function resolveHighestRole(rawRoles: Iterable<string> | null | undefined): Role {
  let current: Role = "viewer";

  for (const value of rawRoles ?? []) {
    if (!value) continue;
    const lower = value.toLowerCase();
    const normalized = ROLE_ALIASES[lower] ?? lower;
    if (normalized in ROLE_PRIORITY && ROLE_PRIORITY[normalized as Role] > ROLE_PRIORITY[current]) {
      current = normalized as Role;
    }
  }

  return current;
}

/**
 * How far a user's grant for an action reaches: every resource, only their own, or none. Use it to
 * filter lists; use `can()` for a single resource.
 */
export function grantScope(user: Actor, action: Action): "any" | "own" | "none" {
  if (!user || user.isActive === false || !Object.hasOwn(PERMISSIONS, action)) {
    return "none";
  }

  const rule: Rule = PERMISSIONS[action];
  if (rule.any.includes(user.role)) {
    return "any";
  }
  return rule.own?.includes(user.role) ? "own" : "none";
}

type ResourceArgument<A extends Action> = A extends OwnableAction ? [resource: OwnedResource] : [];

export function can<A extends Action>(user: Actor, action: A, ...[resource]: ResourceArgument<A>): boolean {
  const scope = grantScope(user, action);
  if (scope === "own") {
    return Boolean(user && resource?.authorId && resource.authorId === user.id);
  }
  return scope === "any";
}

/**
 * Roles an actor may assign to, or take away from, another account. Nobody can hand out a role that
 * holds permissions they lack, so account managers cannot escalate themselves or a second account.
 */
const ASSIGNABLE_ROLES: Record<Role, readonly Role[]> = {
  superadmin: ["superadmin", "tenantAdmin", "admin", "editor", "writer", "viewer"],
  tenantAdmin: ["editor", "writer", "viewer"],
  admin: [],
  editor: [],
  writer: [],
  viewer: [],
};

export function assignableRoles(role: Role): readonly Role[] {
  return ASSIGNABLE_ROLES[role];
}
