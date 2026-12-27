# Roles and permissions

`src/lib/rbac.ts` has one table that decides everything. Handlers, pages and components ask it with `can(user, action, resource)`; no code compares role names, and a test (`no-inline-roles.test.ts`) looks for exceptions.

## Roles

An account has one role. If the database has several, the strongest counts.

| Role | In the database | For |
| --- | --- | --- |
| `superadmin` | `SUPERADMIN` | The owner. Everything |
| `admin` | `ADMIN` | Runs the site and its content, but not accounts and settings |
| `tenantAdmin` | `TENANTADMIN` | Manages accounts up to editors, workspaces and payments, and edits content |
| `editor` | `EDITOR` | Edits and reviews all content |
| `writer` | `WRITER` | Writes, and changes only their own content |
| `viewer` | `VIEWER` | Reads all content in the console, drafts included, and the statistics |

Nobody can hand out a role with permissions they do not have. `superadmin` can assign every role, `tenantAdmin` can assign `editor`, `writer` and `viewer`, and the others none. The last active owner cannot be removed, deactivated or changed.

## The table

✓ means everything, "own" means what they wrote or uploaded themselves. For comments, "own" are those on their articles.

<!-- permissions: `pnpm vitest run src/__tests__/rbac-docs.test.ts` prints this table when it differs from the code -->
| Action | `superadmin` | `admin` | `tenantAdmin` | `editor` | `writer` | `viewer` |
| --- | --- | --- | --- | --- | --- | --- |
| `post:view` | ✓ | ✓ | ✓ | ✓ | own | ✓ |
| `post:create` | ✓ | ✓ | ✓ | ✓ | ✓ |  |
| `post:update` | ✓ | ✓ | ✓ | ✓ | own |  |
| `post:delete` | ✓ | ✓ | ✓ | ✓ | own |  |
| `post:submit_review` | ✓ | ✓ | ✓ | ✓ | own |  |
| `post:review` | ✓ | ✓ | ✓ | ✓ |  |  |
| `post:publish` | ✓ | ✓ | ✓ | ✓ |  |  |
| `post:publish_unreviewed` | ✓ | ✓ |  |  |  |  |
| `page:view` | ✓ | ✓ | ✓ | ✓ |  | ✓ |
| `page:create` | ✓ | ✓ | ✓ | ✓ |  |  |
| `page:update` | ✓ | ✓ | ✓ | ✓ |  |  |
| `page:delete` | ✓ | ✓ | ✓ | ✓ |  |  |
| `page:submit_review` | ✓ | ✓ | ✓ | ✓ |  |  |
| `page:review` | ✓ | ✓ | ✓ | ✓ |  |  |
| `page:publish` | ✓ | ✓ | ✓ | ✓ |  |  |
| `page:publish_unreviewed` | ✓ | ✓ |  |  |  |  |
| `series:view` | ✓ | ✓ | ✓ | ✓ | ✓ |  |
| `series:manage` | ✓ | ✓ | ✓ | ✓ |  |  |
| `media:view` | ✓ | ✓ | ✓ | ✓ | own |  |
| `media:create` | ✓ | ✓ | ✓ | ✓ | ✓ |  |
| `media:update` | ✓ | ✓ | ✓ | ✓ | own |  |
| `media:delete` | ✓ | ✓ | ✓ | ✓ | own |  |
| `comment:view` | ✓ | ✓ | ✓ | ✓ | own |  |
| `comment:moderate` | ✓ | ✓ | ✓ | ✓ | own |  |
| `comment:delete` | ✓ | ✓ | ✓ | ✓ |  |  |
| `newsletter:view` | ✓ | ✓ |  |  |  |  |
| `newsletter:manage` | ✓ | ✓ |  |  |  |  |
| `system:view` | ✓ | ✓ |  |  |  |  |
| `system:manage` | ✓ | ✓ |  |  |  |  |
| `user:list` | ✓ |  | ✓ |  |  |  |
| `user:create` | ✓ |  | ✓ |  |  |  |
| `user:invite` | ✓ |  | ✓ |  |  |  |
| `user:update` | ✓ |  | ✓ |  |  |  |
| `user:activate` | ✓ |  | ✓ |  |  |  |
| `user:deactivate` | ✓ |  | ✓ |  |  |  |
| `user:delete` | ✓ |  |  |  |  |  |
| `audit:view` | ✓ |  | ✓ |  |  |  |
| `analytics:view` | ✓ | ✓ | ✓ | ✓ |  | ✓ |
| `topic:view` | ✓ | ✓ | ✓ | ✓ |  |  |
| `metrics:view` | ✓ |  |  |  |  |  |
| `settings:manage` | ✓ |  |  |  |  |  |
| `content:export` | ✓ | ✓ |  |  |  |  |
| `content:import` | ✓ | ✓ |  |  |  |  |
| `api_key:view` | ✓ | ✓ | ✓ |  |  |  |
| `api_key:manage` | ✓ | ✓ |  |  |  |  |
| `ai:use` | ✓ | ✓ | ✓ | ✓ | ✓ |  |
| `ai:review_post` | ✓ | ✓ |  |  |  |  |
| `ai:manage` | ✓ | ✓ |  |  |  |  |
| `news:research` | ✓ | ✓ |  |  |  |  |
| `workspace:view` | ✓ | ✓ | ✓ | ✓ | ✓ |  |
| `workspace:join` | ✓ | ✓ | ✓ | ✓ | ✓ |  |
| `workspace:collaborate` | ✓ | ✓ | ✓ | ✓ | ✓ |  |
| `workspace:presence:update` | ✓ | ✓ | ✓ | ✓ | ✓ |  |
| `workspace:manage` | ✓ | ✓ | ✓ |  |  |  |
| `tenant:manage` | ✓ | ✓ | ✓ |  |  |  |
| `billing:view` | ✓ | ✓ | ✓ |  |  |  |
| `billing:manage` | ✓ | ✓ | ✓ |  |  |  |
| `billing:checkout` | ✓ | ✓ | ✓ |  |  |  |
| `marketplace:view` | ✓ | ✓ | ✓ |  |  |  |
| `marketplace:publish` | ✓ | ✓ | ✓ |  |  |  |
| `marketplace:manage` | ✓ | ✓ | ✓ |  |  |  |
| `submission:review` | ✓ | ✓ | ✓ |  |  |  |
| `webhook:test` | ✓ | ✓ | ✓ |  |  |  |
| `webhook:view` | ✓ | ✓ |  |  |  |  |
| `webhook:manage` | ✓ | ✓ |  |  |  |  |
| `federation:view` | ✓ | ✓ | ✓ |  |  | ✓ |
<!-- /permissions -->

## Where it is checked

1. `src/proxy.ts` sends people without a session cookie to the sign-in page, and answers 401 for `/api/admin`. This is only a first look: it does not ask the database.
2. `route()` (`src/lib/api/handler.ts`) wraps every API route. It loads the session with the account, so a new role, a deactivation or signing out elsewhere counts at once. Then it checks the action, and writes from other websites are refused.
3. For actions with "own", the handler loads the resource and calls `authorize(user, action, resource)`.
4. `requirePageAccess(action)` does the same for pages of the console.
5. The interface hides what somebody may not do. That is for convenience and protects nothing.

`tests/integration/route-contract.test.ts` checks every route without a session, with roles that may not, and with keys that lack the scope. New routes are included without doing anything.

Some rules depend on more than the role:

- Nobody approves their own article or page. `post:publish_unreviewed` and `page:publish_unreviewed` allow publishing without an approval, and the audit log notes it.
- What an approval was given for must be what goes live: changing the text afterwards needs a new one.
- Every status change goes through `src/lib/cms/lifecycle.ts`: the editor, the review queue, bulk actions, restoring a version, and the scheduler.
- Members of a workspace have a role inside it (owner, editor, viewer) in addition.

## API keys

A key belongs to the account that created it and acts for it. It can do what both its scopes and the role of the account allow. When the account is deactivated or gets another role, the key follows.

| Scope | Needs | Allows |
| --- | --- | --- |
| `posts:read` | `post:view` | Articles, including drafts the account may see |
| `posts:write` | `post:update` | Creating and changing articles |
| `analytics:read` | `analytics:view` | Statistics |
| `ai:use` | `ai:use` | The AI tools, within the limit of the account |
| `webhooks:trigger` | `webhook:test` | Refreshing pages, sending a webhook again |
| `federation:sync` | `federation:view` | Asking the federation index |
| `admin:full` | `settings:manage` | Every scope above |

"Needs" is what somebody has to be allowed to put the scope on a key. Routes accept keys only when they name a scope; `/api-docs` on a running site lists them. Keys are stored as SHA-256 hashes and can be revoked or replaced; the old one then works for another 24 hours. They end after at most a year. Only the owner can create one without an end. Keys in the environment (`DEVLOGIA_API_KEYS`, `DEVLOGIA_SDK_TOKEN`) belong to no account, so they only work for `posts:read`, `analytics:read` and `federation:sync`.

Three routes use secrets of their own, because no person stands behind them: `/api/cron/*` (`CRON_SECRET`), `/api/metrics` (`METRICS_API_KEY`), and `/api/webhooks/stripe` (Stripe's signature).

## Adding an action

1. Add it to `PERMISSIONS` in `src/lib/rbac.ts`. An action without an entry does not compile, and is refused for everybody at run time.
2. Add its row to the matrix in `src/__tests__/rbac.test.ts`. The test fails until every role is decided.
3. Use it in `route({ access })`, `requirePageAccess()` or `authorize()`.
4. Copy the table that `rbac-docs.test.ts` prints into this file.
