# Changelog

All notable changes to this project are documented in this file. The format follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/).

Detailed historical release notes live in [docs/release-notes/](docs/release-notes/).

No git tags exist yet. `package.json` still reads `1.0.1`.

## [Unreleased]

The whole application was gone through for running it in production. [Production readiness](docs/PRODUCTION_READINESS.md) has every item with its evidence, and the decisions.

### ⚠️ Upgrade notes

Read these before you deploy. The order of the steps is in [Updating](docs/DEPLOYMENT.md#updating).

**Before**

- **Make a new backup.** `pnpm db:backup` could write an empty or cut off file and report success. Old backups are only good if they end with `-- Dump completed`.
- **Change the credentials from git history.** Two scripts that were deleted long ago contained a personal login. It is still in the history of this public repository.
- **Check the environment.** The server does not start in production with secrets from the templates, with an auth secret under 32 characters, or with a public address without `https://`. `.env.production.example` is the list.

**New settings**

| Variable | Why |
| --- | --- |
| `CRON_SECRET` and a scheduler for `/api/cron/run`, every five minutes | Schedules, emails, webhooks and cleaning up depend on it. See [Jobs](docs/OPERATIONS.md#jobs) |
| `WEBHOOKS_SIGNING_SECRET` | Without it no webhooks are sent. Receivers verify `X-Devlogia-Signature` |
| `DATA_ENCRYPTION_KEY` | Encrypts two-factor secrets and waiting emails. Set it before anybody uses two-factor sign-in |
| `RESEND_API_KEY`, `EMAIL_FROM` | Invitations, password resets, comments and the newsletter |
| `TRUSTED_PROXY_HOPS` | How many proxies are in front of the site. The default is 1 |
| `STORAGE_DRIVER`, `S3_*` | For S3-compatible storage. Supabase and the local folder work as before |
| `REDIS_URL` | Needed with several processes: they also tell each other about changed pages through it. The user has to be allowed to use streams |
| `MYSQL_DATABASE` | Only for `docker-compose.yml`: the database that the site uses, for example after restoring a backup |
| `IMAGE_HOSTS` | Other hosts whose pictures the site may resize. Read when building |
| `METRICS_API_KEY`, `NEXT_PUBLIC_SENTRY_DSN`, `GITHUB_CLIENT_*`, `GOOGLE_CLIENT_*`, `AI_FALLBACK_PROVIDERS` | Optional |

**Not read any more**: `AI_COST_BUDGET_MONTH_USD`, `AI_MODEL_RECOMMENDER`, `AI_MODEL_SUMMARIZER`, `AI_PERSONALIZATION_TTL_HOURS`, `AI_RATE_LIMIT_PER_MIN`, `ANALYTICS_ALERT_WEBHOOK`, `ANALYTICS_REFRESH_SNAPSHOT`, `ANALYTICS_TTL_DAYS`, `DEVPORTAL_RATE_LIMIT_RPM`, `DEVPORTAL_SANDBOX_API_KEY`, `DOCS_SEARCH_API_KEY`, `DOCS_SEARCH_APP_ID`, `DOCS_SEARCH_INDEX_NAME`, `DRAFT_PREVIEW_SECRET`, `GIT_COMMIT_SHA`, `INSIGHTS_CRON_SCHEDULE`, `INSIGHT_REFRESH_CRON`, `INVOICE_PREFIX`, `LEGACY_API_BASE_URL`, `LEGACY_DATABASE_URL`, `MARKETPLACE_TAX_REGION`, `NEW_API_BASE_URL`, `NEXT_PUBLIC_BILLING_ENABLED`, `NEXT_PUBLIC_SUPABASE_URL`, `RECOMMENDER_CACHE_TTL`, `RECOMMENDER_EMBED_CONCURRENCY`, `RECOMMENDER_MAX_CANDIDATES`, `SDK_PUBLISH_TOKEN`, `SECURITY_ALERT_WEBHOOK`, `SENTIMENT_MODEL`, `SENTRY_PROFILES_SAMPLE_RATE`, `SHADOW_COMPARE_SAMPLE_SIZE`, `SHADOW_COMPARE_THRESHOLD`, `STAGING_URL`, `STRIPE_CONNECT_CLIENT_ID`, `STRIPE_PRICE_ENTERPRISE`, `STRIPE_PRICE_PRO`, `STRIPE_PUBLISHABLE_KEY`, `SUPABASE_ANALYTICS_TABLE`, `TENANT_ADMIN_EMAIL`, `TENANT_DEFAULT_PLAN`, `TENANT_MODE`, `USER_PROFILE_FEATURES`. `AUDIT_ENCRYPTION_KEY` is called `DATA_ENCRYPTION_KEY` now; the old name still works.

**What people will notice**

- Everybody has to sign in again.
- New comments wait for approval. The settings can change that.
- New articles are sent to newsletter subscribers ten minutes after they are published. The settings can turn that off, and `NEWSLETTER_DELAY_MINUTES` changes the time.
- Tags such as `C#` and `C++` are separate now. Tags that were mixed up before stay as they are.
- Statistics start with this version. The old numbers were partly made up and are deleted.
- Single visits, sent messages and AI excerpts are deleted after 30, 30 and 90 days. The settings have the times.
- `/about`, `/privacy` and `/terms` exist and are marked as templates until you write your own.

**The API**

- API keys work only on routes that name a scope, and never reach further than the account that made them. `/api/admin/posts` does not take keys: use `/api/posts`.
- `POST` and `PATCH /api/posts` answer with the same form as `GET`, not with the row of the database.
- Errors are always `{ error, code, issues? }`.
- `/api/health` shows details only to monitoring and the owner.
- `/api/og` draws only addresses that the site has signed itself. Others lead to the standard picture.
- During maintenance the public API answers 503 as well.
- Texts that would take very long to render are refused with 400.
- Webhooks have a new signature with a time in it, and may arrive twice. `post.updated` and `page.updated` are new: they tell about changes of what is online, translations too. `changedAt` says which of two messages is the newer one. See the [SDK guide](docs/SDK_GUIDE.md).
- Removed: `/api/_version`, `/api/admin/privacy`, `/api/ai/export`, `/api/ai/extensions`, `/api/ai/headlines`, `/api/ai/tone`, `/api/ai/usage`, `/api/auth/self-test`, `/api/collab`, `/api/devportal/playground/token`, `/api/draft`, `/api/extensions`, `/api/feed/personal`, `/api/insights`, `/api/internal/reviews`, `/api/posts/translate`, `/api/recommend`, `/api/summary`, `/api/telemetry`, `/api/tts`. `/api/billing/webhook` is `/api/webhooks/stripe` now, and `/api/docs` is `/api-docs`.
- The SDK is version 2 and different in several places, see its [guide](docs/SDK_GUIDE.md#changes-in-200).

**The database** gets fifteen migrations, `20261226100000` to `20261227200000`. They only add, so the version before keeps running on it, and going back needs no restore. Two full-text indexes take about ten seconds per 10,000 articles. If `20260801200700_add_page_scheduled_publishing` has not been applied yet, read [Databases from before](docs/DEPLOYMENT.md#databases-from-before-20260801200700) first: that one does remove something.

### Added

- **Accounts**: invitations, password reset, two-factor sign-in with recovery codes, a list of sessions, a pause after wrong passwords, sign-in with GitHub and Google, author pages, and downloading or deleting one's own account.
- **Writing**: one editor for articles and pages with a toolbar, a true preview, versions side by side, a message instead of silent overwriting, and a copy of unsaved text in the browser. Series. Translations with a review of their own.
- **Media**: a library with search, descriptions and use, S3-compatible storage, smaller pictures for smaller screens.
- **For readers**: full-text search that corrects typing errors, filters, archive and author pages, reading lists that work without a connection, an installable site, answers to comments by email, notes to the author, a contact form, and the public site in Indonesian.
- **Newsletter** with confirmed addresses, every article or a weekly summary, and ending it with one click.
- **Import** from WordPress, Ghost and Markdown, and an **export** of everything.
- **Statistics** of the site's own: views, visitors, reading depth and sources, without cookies.
- **AI**: answers appear while they are written, a second provider steps in, changes are accepted one by one, and there are limits per person.
- **Beta modules** that work: workspaces with presence, a plugin catalogue with reviews, selling plugins with Stripe, federation, and a developer portal with a playground.
- **Running it**: one address for all jobs with a status page, logs with request IDs, metrics for Prometheus, Sentry on the server and in the browser, health checks that name the problem, a Docker image and a Compose file for the whole site, backups that are checked, and a load test.
- A description of the whole public API at `/api-docs`, tests that call every route, and guides for [people who use the console](docs/ADMIN_GUIDE.md) and people who run it.

### Changed

- One table decides every permission (`src/lib/rbac.ts`), one state machine every change of a status (`src/lib/cms/lifecycle.ts`), and one wrapper checks every request (`src/lib/api/handler.ts`).
- Webhooks and emails are kept in the database, repeated for a good day when they fail, and can be sent again.
- Rendered pages stay in the memory of the process instead of on its disk, several processes tell each other about changes, and a query ends after 20 seconds.
- `MAINTENANCE_MODE` closes the public API as well and answers 503, so search engines come back later.
- When the database does not answer, people stay signed in, and the console says what is wrong.
- Public pages are rendered on the first visit instead of during the build, so a build needs no database.
- The landing page says only what the product does and shows real pictures of it.
- Pages of the console work on a phone and with the keyboard.
- CI stops for failing Lighthouse checks, known problems in packages, secrets in commits, and a Docker image that does not work.
- Creating the first owner also works with a database on the same machine, and the same command lets an owner back in who lost the password or the phone.

### Fixed

- Scheduled times were off by the time zone of the author, and pages stayed old after a scheduled article went live.
- Articles with characters that MDX does not understand broke their page.
- Two people could overwrite each other without noticing, and unsaved text could get lost.
- One character that MDX does not know took callouts out of the whole article.
- Preview links did not work when only `AUTH_SECRET` was set.
- Payouts, taxes and statistics in the console showed numbers that did not exist.
- `pnpm db:backup` reported success for a failed backup, and `pnpm test:e2e:full` for tests that never ran.

### Security

- Several routes did not check enough: some roles could give themselves more rights, publish without a review, or change and read what is not theirs (G1 to G14 of the former list in `AUTHORIZATION.md`). API key scopes were not enforced (K1 to K4).
- Markup in articles could run scripts for readers and administrators.
- A token for drafts and an API key were part of the public code.
- Uploads were trusted by their name, and imports could reach the internal network.
- The session, the content security policy, the encryption of the AI log and the limits per address work now as they were described.
- All packages with known high or critical problems were updated.

### Removed

- Server-made audio. The player uses the voices of the browser.
- Made-up answers when no AI provider was set, recommendations and headline tests that nothing used, and about forty scripts for the former beta.

## Before, July to October 2026

What was committed after v1.0.1 (14 July 2026) and never got a version. Some of it was changed again above.

### ⚠️ Upgrade notes

If production still runs v1.0.1, these come first. It needs a specific order of steps, because the new migrations drop `Page.published` and the app serving production before the upgrade still selects it. Follow the [production migration runbook](docs/DEPLOYMENT.md#databases-from-before-20260801200700): back up, run the read-only pre-flight, build a staged deployment, run `pnpm prisma migrate deploy`, then promote immediately.

**Database migrations added since v1.0.1** (eight folders under `prisma/migrations/`, in apply order):

| Migration                                      | What it does                                                                                                                                              |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20260722160000_add_comments_and_reactions`    | Creates `Comment` and `PostReaction`.                                                                                                                     |
| `20260722170000_add_bookmark_table`            | Creates `Bookmark`.                                                                                                                                       |
| `20260722180000_add_custom_seo_fields`         | Adds `seoTitle` to `Post` and `PostRevision`.                                                                                                             |
| `20260801185000_add_outbox_event`              | Creates `OutboxEvent`.                                                                                                                                    |
| `20260801200700_add_page_scheduled_publishing` | Adds `Page` and `PageRevision` `status` and `publishedAt`, backfills them from `published`, then **drops `Page.published` and `PageRevision.published`**. |
| `20260802000000_add_platform_beta_tables`      | Creates the beta platform tables, including `FederationIndex`.                                                                                            |
| `20261004120000_align_cms_status_enums`        | Converts `Post`, `PostRevision`, `Page` and `PageRevision` `status` to the `PostStatus` ENUM. Stray values are coerced to `DRAFT` first.                  |
| `20261004121000_add_api_key`                   | Creates `ApiKey` (SHA-256 `keyHash`, unique).                                                                                                             |

- `20260801200700` and `20260802000000` were rewritten in place (af583db). The earlier `20260802000000` failed on MySQL 8 (error 1101, `JSON ... DEFAULT '{}'`) and the earlier `20260801200700` turned every published page into a draft. A database that already attempted either one needs the [recovery procedure](docs/DEPLOYMENT.md#recovery-for-dbs-that-attempted-the-old-beta-migration) first; the runbook pre-flight aborts in that case.
- **Page status change.** The `Page.published` boolean is replaced by `status` and `publishedAt`. Rolling the app back with `vercel rollback` does not undo the migrations, and the previous app version fails on every Page query. Use the compatibility SQL in [docs/sql/rollback-page-published.sql](docs/sql/rollback-page-published.sql) (Part A after the rollback, Part B before redeploying); see [Going back over that migration](docs/DEPLOYMENT.md#going-back-over-that-migration). The `ApiKey` table, the widened `PostStatus` enum and the beta tables are additive and need no revert.
- **Node engine.** `engines.node` is now `22.x || 24.x`. Node 20 is no longer supported, and `.nvmrc` pins 24 for local use (e97a246).
- **Environment variables.** These are new in the env templates and change runtime behavior (263ee11, 968186a, 4efc048):
  - `BETA_MODULES`: comma list or `all`. When unset, all beta modules are on outside production and **off in production**, so gated pages and APIs return 404, including `/api/webhooks/stripe`. Set it explicitly if you ship workspaces, marketplace, federation, extensions or devportal.
  - `REDIS_REQUIRED`: defaults to true when `VERCEL_ENV=production`. A missing Redis is logged at startup and reported by `/api/health`.
  - `INTERNAL_REQUEST_SECRET`: the `x-devlogia-internal` rate-limit bypass now needs a timing-safe match and is off when this is unset.
  - `REDIS_RETRY_COOLDOWN_MS`: optional. Controls how long the Redis circuit breaker skips Redis after an error.
  - `CRON_SECRET`, `NEWS_PROVIDER`, `GNEWS_API_KEY`, `NEWS_API_KEY`, `NEWS_LANGUAGE`, `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_BASE_URL` and `AI_OPENAI_BASE_URL` were added to `.env.example` as features landed (97588d0, 113d847, 57e50ec, 3a51391).
- **Local development.** SQLite is now the default local flow and needs no Docker: set `DATABASE_URL="file:./dev.db"`, then `pnpm db:local`, `pnpm dev:local`, `pnpm test:local` and `pnpm test:e2e:local`. Prisma blocks the forced reset in `pnpm db:local` when an AI agent runs it, so a human must run it. CI and production stay on MySQL 8. `pnpm install` and `pnpm test` regenerate the MySQL client; rerun `pnpm db:local` before `pnpm dev:local`. Local services also moved to port 3001 (3faf612).
- **Credential rotation.** Two deleted verification scripts contained a hard-coded personal login. It remains in git history and must be rotated (a4c84d3).

### Added

- Scheduled publishing for posts and pages with a concurrency-safe worker, an `OutboxEvent` table, `pnpm outbox:process`, and the GitHub Actions workflows `scheduled-publishing.yml` and `process-outbox.yml` (016bda4).
- Revision API routes (list, detail, diff) for posts and pages, with a restore confirmation modal and diff preview in the editor and page manager (016bda4).
- `/api/cron/process-outbox`, which drains pending webhook delivery events (2dd1fdd).
- Beta platform routes and admin UI: `/api/workspaces/[id]` and its members route, `/api/plugins/[id]`, `/api/extensions/[id]`, AI extension and workspace managers, plus SDK client additions (2dd1fdd).
- Multi-language article translation (`/api/posts/translate`, `/api/ai/translate`) and a text-to-speech audio player (`/api/tts`) (97588d0).
- Comments and reactions on posts, bookmarks with a saved-posts page, custom SEO titles, a table of contents, related articles and reading time (97588d0).
- An editorial review queue and a command palette (97588d0).
- An admin API key manager. Managed keys are now `ApiKey` rows: stored as SHA-256 hashes with a display prefix and last four characters, with the plaintext returned once at creation, revoke as a status change, and `lastUsedAt` and `createdById` tracking. `tenantAdmin` can list keys but not issue them. Environment-defined keys are unchanged. When the table is missing, the admin page degrades and write routes return 503 (97588d0, 82519d8).
- An admin AI review assistant for posts (3a51391).
- Source-backed news drafting in the editor assistant, using GNews or NewsAPI (113d847).
- A Groq-compatible AI provider (57e50ec).
- Micro-interactions, scroll animations and interactive polish across the landing page (f7f1d24).
- `BETA_MODULES` feature flag that gates beta platform modules in the proxy, admin navigation, command palette and landing `/developers` links (968186a).
- Redis-backed webhook replay protection (`SET NX` with a TTL) and a Redis circuit breaker that fails open to memory (4efc048).
- A SQLite local database workflow without Docker (552b1d1).
- `scripts/database/verify-migrations.mjs`, a CI-only check that replays the migrations, verifies the upgrade path and backfills, and runs `migrate diff --exit-code` against the schema (af583db).
- A production migration runbook, emergency rollback SQL and an `ApiKeyAuth` scheme in the OpenAPI document (03e5f97).
- Shared helpers: `src/lib/api/responses.ts`, `src/lib/cms/slugs.ts` and `src/lib/cms/line-diff.ts`, with unit tests (612459d).
- Playwright specs for the admin console smoke test and sticky sidebar pinning, plus an E2E global setup and auth helper (a4c84d3, c26d797).

### Changed

- Documentation: added `docs/ARCHITECTURE.md` (components, data model, post/page transitions), `docs/AUTHORIZATION.md` (role × action matrix, route-level rules, known gaps) and this changelog. `SECURITY.md` gained vulnerability reporting, a threat model summary, data privacy and audit logging sections. `.env.example` and `.env.production.example` now cover every variable the code reads. README and CONTRIBUTING describe the OpenAPI spec as a curated subset, and the July migration audit is marked superseded ([doc audit 2026-10-16](docs/archive/audits/DOC-AUDIT-2026-10-16.md)).
- `/api/docs/openapi.json` serves the in-memory OpenAPI document, the same source as `/api/openapi.json`, instead of reading `openapi.yaml` from disk at runtime.
- CI runs on Node 22 and 24 instead of 20 and 22, executes the migration SQL against the CI MySQL service, and runs advisory Lighthouse on pull requests (fac5058).
- `/api/og` runs on the default Node runtime instead of the deprecated Edge runtime (e97a246).
- Scheduled workflows run on Node 24 (e97a246).
- Routes use the shared response, slug, line-diff and rate-limit-header modules instead of local copies. Behavior is unchanged (07d5b08).
- The webhook tester is role-gated and rejects loopback, private, link-local and metadata targets at connect time (4efc048).
- Scope constants moved to a Prisma-free module so the client `ApiKeyManager` never bundles Prisma (82519d8).
- `ioredis` has no offline queue and uses short timeouts (4efc048).
- Page status is derived from `status === PUBLISHED`, `publishedAt` is preserved on re-save, and admin and export responses still include a derived `published` field (21e9088).
- Vercel `buildCommand` and framework configuration were simplified (5885296).
- OpenAPI generation is deterministic and `openapi.yaml` was regenerated (03e5f97).
- README, CONTRIBUTING, AGENTS and DEPLOYMENT docs were corrected for drift (03e5f97).
- The scheduled-publishing concurrency gap audit was refreshed (b387f42).
- Local services moved to port 3001 (3faf612).

### Fixed

- The Page `published` to `status` change is finished across routes, revisions, the sitemap, export, ETL and the page form. Previously `tsc` failed and the sitemap silently dropped every page (21e9088).
- Public `/api/pages` leaked draft pages; it now returns only published ones (21e9088).
- The ETL reads legacy pages with a raw `SELECT` and a pure, idempotent `mapLegacyPage()` that rejects invalid values (21e9088).
- Scheduled-publishing select syntax, client typings, the outbox count and a failing test mock (21e9088).
- Lint errors: unescaped entities and unused variables (21e9088).
- The `20260801200700` backfill, which turned every published page into a draft, and the `20260802000000` migration, which failed with MySQL error 1101 and omitted `FederationIndex` (af583db).
- Blog pagination now applies the cursor to the ordered query (647bfb3).
- MDX preview syntax errors are now shown in the editor (e75b85e).
- Vercel builds: `pnpm prisma` in `buildCommand` (d708c7c), then the explicit `prisma generate` was removed because `prisma.config.ts` depends on `dotenv/config` and `postinstall` already generates the client (6081b79).
- Playwright E2E failures, by aligning the test schema with the database (c26d797).

### Removed

- The `Page.published` and `PageRevision.published` columns, replaced by `status` and `publishedAt` (migration `20260801200700`).
- Node 20 support (e97a246).
- The Edge runtime for `/api/og` (e97a246).
- 11 one-off capture and verification scripts from `scripts/utils` (a4c84d3).
- `crons` from `vercel.json`, for Vercel Hobby plan compatibility. Scheduled work now relies on the GitHub Actions workflows (db90b4a, 016bda4).
- The in-memory managed API key store (82519d8).
- A dead `updateSchema` object in the workspace PATCH route (07d5b08).

### Security

- Managed API keys are stored only as SHA-256 hashes and are no longer lost on restart or unshared across serverless instances (82519d8).
- Replay protection and rate-limit state are shared through Redis (4efc048).
- The internal rate-limit bypass requires a timing-safe `INTERNAL_REQUEST_SECRET` match and is off when unset (4efc048).
- The webhook tester blocks server-side request forgery targets (4efc048).
- Public `/api/pages` no longer returns draft pages (21e9088).
- Beta endpoints, including the Stripe webhook, return 404 in production unless enabled in `BETA_MODULES` (968186a).
- A hard-coded personal login was removed from the repository tree. It is still in git history and must be rotated (a4c84d3).

## [1.0.1] - 2026-07-14 (dev)

CMS/blog release scope: admin auth, RBAC, post and page CRUD, media upload, public `/blog`, search, RSS, sitemap and OG images. Adds local E2E tooling (`pnpm dev:seed`, MySQL readiness checks), a production health endpoint, Vercel deployment templates and visual smoke screenshots. Tenant workspaces, marketplace, plugins, federation and the developer ecosystem remain beta. See [docs/release-notes/v1.0.1.md](docs/release-notes/v1.0.1.md).

## [1.0.0]

Stable release closing phases 1 to 3: stable Playwright CI, an auto-seeded E2E pipeline, and a database-less build guard. See [docs/release-notes/v1.0.0.md](docs/release-notes/v1.0.0.md).

## [1.0.0-rc]

Release candidate with multi-author RBAC, AI Assist, webhooks and audit logging, plus a stable Dockerized Playwright CI pipeline. See [docs/release-notes/v1.0.0-rc.md](docs/release-notes/v1.0.0-rc.md).
