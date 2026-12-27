# Deployment

Devlogia is one Next.js application, a MySQL 8 database, and a place for uploads. It runs the same way on Vercel, in Docker, and on a server with Node.js. This guide covers the first installation, updates, and going back.

## What it needs

| Part | Needed | Notes |
| --- | --- | --- |
| Node.js 22 or 24 | Unless you use Docker | `.nvmrc` has the version used in development |
| MySQL 8 | Yes | MariaDB is not the same and is not tested. The database user needs all rights on its database |
| Uploads | Yes | `STORAGE_DRIVER`: `local` (a folder that survives updates), `s3` (any S3-compatible service) or `supabase` |
| Scheduler | Yes | Something that calls `/api/cron/run` every five minutes, see [Jobs](OPERATIONS.md#jobs). Without it, scheduled posts do not appear |
| Redis | With several processes, or on Vercel | See [Redis](#redis) |
| Email | For invitations by email, password resets, and the newsletter | `EMAIL_PROVIDER=resend`. Without it, links for new accounts can be copied from the console |

`.env.production.example` lists the settings and says what each one does. In production the server checks them when it starts, and stops with a list of what is missing or wrong. `pnpm env:check` compares the templates with the code.

Keep `NEXTAUTH_SECRET` and `DATA_ENCRYPTION_KEY` somewhere safe, apart from the database. Without the second one, two-factor sign-in and stored emails in a backup cannot be read.

## Vercel

1. Import the repository. `vercel.json` has the build settings.
2. Add the settings from `.env.production.example` for Production. `NEXT_PUBLIC_*`, `IMAGE_HOSTS` and the addresses of the storage are read while building, so deploy again after changing one of them.
3. Use `STORAGE_DRIVER=s3` or `supabase`: the disk of a function does not keep anything.
4. Apply the migrations from your computer or from CI, never during the build: `DATABASE_URL=… pnpm prisma migrate deploy`.
5. Create the first account, see below.
6. Set up the scheduler, see [Jobs](OPERATIONS.md#jobs).

## A server with Node.js

```bash
pnpm install --frozen-lockfile
pnpm prisma migrate deploy
pnpm build
pnpm start          # port 3001, behind a proxy with HTTPS
```

Set `TRUSTED_PROXY_HOPS` to the number of proxies in front, so that limits count visitors and not the proxy.

## The first account

There is no public registration. This creates the owner, who invites everybody else from the console. The password needs at least 16 characters:

```bash
DATABASE_URL=… SEED_SUPERADMIN_EMAIL=you@example.com SEED_SUPERADMIN_PASSWORD='…' pnpm exec tsx prisma/seed-production.ts
```

The same command lets an owner back in who lost the password or the phone.

Never run `pnpm prisma:seed` in production. It creates example content and accounts with known passwords.

## Docker

`docker-compose.yml` runs the whole site on one machine: MySQL, Redis, the migrations, the site and a scheduler for its [jobs](OPERATIONS.md#jobs).

1. Write `.env`, starting from `.env.production.example`. The site does not start without `NEXTAUTH_SECRET`, `NEXTAUTH_URL` and `NEXT_PUBLIC_APP_URL` (both the public address), and `CRON_SECRET`. Add `MYSQL_PASSWORD` and `MYSQL_ROOT_PASSWORD`, for example from `openssl rand -hex 32`; they count when the volume is created. The first one becomes part of an address, so use letters and digits only. `DATABASE_URL` and `REDIS_URL` are set by the compose file.
2. Build and start:

   ```bash
   NEXT_PUBLIC_GIT_SHA=$(git rev-parse HEAD) docker compose --profile app up --detach --build
   ```

3. Create the first account. The password needs at least 16 characters:

   ```bash
   docker compose --profile app run --rm -e SEED_SUPERADMIN_EMAIL=you@example.com -e SEED_SUPERADMIN_PASSWORD='…' migrate node_modules/.bin/tsx prisma/seed-production.ts
   ```

4. Put a proxy with HTTPS in front of `127.0.0.1:3001`, and set `TRUSTED_PROXY_HOPS=1`, so that limits count visitors and not the proxy.

An update is step 2 again. The migrations run before the new version starts, and they only add things, so the old version keeps working in the meantime.

What to know:

- The image does not contain the settings, so one image runs anywhere. The exceptions become part of the scripts or of the image optimizer and are build arguments: `NEXT_PUBLIC_SENTRY_DSN`, `NEXT_PUBLIC_SUPABASE_BUCKET`, `SUPABASE_URL`, `S3_PUBLIC_URL`, `S3_ENDPOINT` and `IMAGE_HOSTS`.
- The container runs as the user `node` (1000). Uploads are in the volume `uploads`, unless `STORAGE_DRIVER` is `s3` or `supabase`. Back up `mysql-data` and `uploads`, see [Backup](BACKUP_RESTORE.md).
- With several containers of the site, use `s3` or `supabase` for uploads. Each container caches pages for itself. They tell each other about changes through a stream in Redis (`devlogia:revalidate`), so set it as well, with a user that may use streams. `/api/health` reports `redis: error` when changes do not arrive. Without Redis, the first visitor of a page in another container can still get the old version, even long after an article was taken offline.
- Without compose: `docker build --tag devlogia .` and `docker build --tag devlogia-migrate --target migrate .`. Run the second one before each new version of the first, with the same `DATABASE_URL`.
- `node scripts/docker/smoke-test.mjs --build` starts everything with empty volumes, signs in, publishes, restarts, and removes it again.

## Redis

`RATE_LIMIT_REDIS_URL` (or `REDIS_URL`) backs rate limiting and webhook replay protection. `REDIS_REQUIRED` defaults to on when `VERCEL_ENV=production`, and the compose file sets it. Other hosts have to set `REDIS_REQUIRED=true` themselves. When required Redis is missing, the app logs an error at startup and `/api/health` reports `redis: error` (overall `degraded`). It keeps serving with per-instance in-memory limits; `/api/ready` does not check Redis. After any Redis connect or command error, a circuit breaker skips Redis for `REDIS_RETRY_COOLDOWN_MS` (default 45000 ms).

## Updating

Migrations only add things (`src/__tests__/migrations-additive.test.ts` checks it). So the running version keeps working while they are applied, and afterwards, until the new one takes over.

1. **Back up**: `pnpm db:backup`, see [Backup](BACKUP_RESTORE.md).
2. **Look** at what will be applied: `pnpm prisma migrate status`. If `20260801200700_add_page_scheduled_publishing` is still waiting, the database is from before August 2026. Then follow [the update that is not additive](#databases-from-before-20260801200700) instead.
3. **Build** the new version without sending visitors there.
   - On Vercel: `vercel deploy --prod --skip-domain`. A preview deployment does not work for this, because promoting one builds it again.
   - On a server: in a new folder, for example `/srv/devlogia/releases/2027-01-15`, with a copy of `.env`. **Never build in the folder that is being served**: `next build` empties it first, so pages answer 500 and open pages lose their scripts, and afterwards there is no old version to go back to. With `STORAGE_DRIVER=local`, `LOCAL_UPLOAD_DIR` has to be outside of these folders.
   - With Docker: give the running image a name first, `docker tag devlogia devlogia:before`. Then step 2 of [Docker](#docker) does the rest.
4. **Migrate**: `pnpm prisma migrate deploy`, from the new folder.
5. **Switch**: `vercel promote <url>`, or stop the old version and start the one in the new folder. Keep the old folder until the new version has proved itself.
6. **Check**: `/api/ready` answers 200 (it compares the database with what the build needs), and `/api/health` with `Authorization: Bearer <METRICS_API_KEY>` shows the new commit. Then sign in, publish something, and look at **System** in the console.

This was rehearsed on 27 December 2026 with the version `f830f7d` and a fresh MySQL 8.4:

- The migrations of this release together took about four seconds on a small database. The old version answered every request meanwhile.
- With 10,000 articles, building the two full-text indexes takes about 10 seconds. Reading goes on. Whoever saves an article in that time waits.
- After the migration, signing in, publishing, changing, commenting, adding users and deleting worked in the old version, in the new one, and in the old one again after going back.
- Everybody has to sign in again after switching in either direction, because the sessions are different.

## Going back

1. **Switch back** to the previous version: `vercel rollback`, start the one in the old folder, or with Docker `docker tag devlogia:before devlogia` and `docker compose --profile app up --detach --no-build --no-deps app scheduler`. Leave the database as it is. The old version ignores what it does not know.
2. Find out what happened with the [logs](OPERATIONS.md#logs) and the request ID.

Do **not** restore the backup for that. It would throw away every article, comment and account since then. Restoring is for lost or damaged data, and always goes into a new database, see [Backup](BACKUP_RESTORE.md).

Go back when `/api/ready` fails three times in a row, when more than 1% of the answers are errors for ten minutes, or when people cannot sign in, publish or read.

## When a migration was interrupted

A lost connection in the middle of a migration leaves it marked as failed. After that, `prisma migrate deploy` stops with `P3009`, and the new version stays at `/api/ready` 503 with the reason `schema`. The old version keeps running. MySQL finishes or skips each statement as a whole, but not the file as a whole, so somebody has to look:

1. `pnpm prisma migrate status` names the migration. Read `prisma/migrations/<name>/migration.sql`.
2. Compare each statement with the database, for example with `SHOW CREATE TABLE EmailMessage`.
3. Nothing of it is there: `pnpm prisma migrate resolve --rolled-back <name>`.
   A part of it is there: run the missing statements by hand, then `pnpm prisma migrate resolve --applied <name>`.
   All of it is there: `pnpm prisma migrate resolve --applied <name>`.
4. `pnpm prisma migrate deploy` goes on with the rest.

## Databases from before `20260801200700`

This part is only for a database whose list of applied migrations ends before `20260801200700_add_page_scheduled_publishing`. That migration removes a column, so the order below matters.

Why the window matters: `20260801200700` drops `Page.published`. As soon as `prisma migrate deploy` finishes, the app version currently serving production (whose Prisma client still selects `published`) fails on **every** Page query - `/[slug]` static pages, the sitemap, `/api/pages`, and admin pages - until the new deployment is promoted. Keep the time between steps 5 and 6 as short as possible. The reverse also holds: new code serving before `migrate deploy` cannot read the new columns, and the admin API-key routes answer `503` until the `ApiKey` table exists.

1. **Back up.** Run `pnpm db:backup` against production (see [BACKUP_RESTORE.md](BACKUP_RESTORE.md)).
2. **Read-only pre-flight.**
   ```sql
   SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations ORDER BY started_at;
   ```
   plus `pnpm prisma migrate status`. **Abort** if `20260801200700_add_page_scheduled_publishing` or `20260802000000_add_platform_beta_tables` is already recorded in any state; that database needs the [recovery procedure](#recovery-for-dbs-that-attempted-the-old-beta-migration) first.
3. **Size the ENUM change.**
   ```sql
   SELECT COUNT(*), SUM(LENGTH(contentMdx)) FROM PostRevision;
   SELECT COUNT(*), SUM(LENGTH(contentMdx)) FROM Post;
   ```
   The new `PostStatus` values are appended, so MySQL 8 applies the `Post`/`PostRevision` change as INSTANT. `Page`/`PageRevision` change from VARCHAR to ENUM, a COPY rebuild, but those tables are small.
4. **Build without promoting.** Set every production env var first (including `BETA_MODULES`, see below), then build a staged production deployment:
   ```bash
   vercel deploy --prod --skip-domain
   ```
   This builds with the Production environment variables but does not assign the production domains (the deployment is "Staged"). Note its URL. Do **not** use a preview deployment here: promoting a preview triggers a full rebuild with production env vars, which stretches the outage window to a whole build.
5. **Migrate.** With `DATABASE_URL` pointing at production: `pnpm prisma migrate deploy`.
6. **Promote immediately.**
   ```bash
   vercel promote <staged-deployment-url>
   ```
   Promoting a staged production deployment does not rebuild. `vercel promote` waits up to 3 minutes by default (`--timeout`). A deployment that has already been promoted cannot be promoted again; use `vercel rollback` instead.
7. **Verify.** `/api/ready` returns 200, `/api/health` is `ok` (or `degraded` only for an expected component), and a published static page, `/api/sitemap`, and `/admin/pages` load.

See Vercel's docs for the CLI behaviour above: [`vercel deploy`](https://vercel.com/docs/cli/deploy), [`vercel promote`](https://vercel.com/docs/cli/promote), and [promoting a deployment](https://vercel.com/docs/deployments/promoting-a-deployment).

### Going back over that migration

`vercel rollback` (or re-aliasing the previous deployment) does **not** undo database migrations. The previous app version still reads and writes `Page.published`, so after rolling the app back it fails on Page queries until the column exists again.

The compatibility SQL lives in [`docs/sql/rollback-page-published.sql`](sql/rollback-page-published.sql). It is a reference for an operator, not a Prisma migration, and nothing runs it automatically.

- **Part A** (run after the app rollback): re-adds `published` to `Page` and `PageRevision`, fills it from `status`, and gives `PageRevision.status` a `DEFAULT 'DRAFT'` because the old code inserts revisions without a status.
- **Part B** (run before redeploying the new version and before the next `prisma migrate deploy`): copies edits made under the old code back into `status`/`publishedAt`, drops the temporary default, then drops `published` again. Skipping the re-sync loses every page publish/unpublish made while the old version was live; skipping the drop leaves the schema out of line with the migration history.

The extra `ApiKey` table, the widened `PostStatus` enum, and the beta tables are additive and do not need reverting for an app rollback.

### Recovery for DBs that attempted the old beta migration

The original `20260802000000_add_platform_beta_tables` used `JSON ... DEFAULT '{}'`, which MySQL 8 rejects (error 1101) after the first statement has already created `Tenant`. Any database that attempted it needs:

```bash
pnpm prisma migrate resolve --rolled-back 20260802000000_add_platform_beta_tables
```

```sql
DROP TABLE Tenant;
```

Then **restore that database from a backup or reset it** before `prisma migrate deploy`. The original `20260801200700` that ran before it dropped `published` without a backfill, so page publish state cannot be reconstructed in place.

Development MySQL databases that applied the original `20260801200700` fail its checksum under `prisma migrate dev` because the file has been edited. Reset them with `pnpm db:reset`.

## Beta Platform Modules

`BETA_MODULES` (plain server env var) controls which beta modules a deployment exposes. Implementation: `src/lib/feature-flags.ts`, enforced in `src/proxy.ts`.

| Module        | Path prefixes                                                                         |
| ------------- | ------------------------------------------------------------------------------------- |
| `workspaces`  | `/admin/workspaces`, `/api/workspaces`                                                 |
| `marketplace` | `/admin/marketplace`, `/api/billing`, `/api/webhooks/stripe`                          |
| `federation`  | `/admin/federation`, `/api/federation`                                                |
| `extensions`  | `/admin/plugins`, `/api/plugins`                                                      |
| `devportal`   | `/developers`, `/api/devportal`, `/admin/submissions`                                 |

Semantics:

- A comma-separated list of module names (case-insensitive), or `all`. Unknown names are ignored.
- Unset or empty: every module is enabled outside production (`NODE_ENV !== "production"`) and **none** in production. Remember that `pnpm start`, CI e2e, and Vercel previews also run with `NODE_ENV=production`; `.env.test` and `.env.test` set `BETA_MODULES=all`.
- A disabled module's paths return 404 from the proxy (JSON `{ "error": "Not Found" }` for API paths, an empty body for pages), with the usual security headers. The gate is evaluated per request at runtime.
- Navigation links to disabled modules (admin console nav, public footer, landing page, command palette) are hidden. Public pages are cached: after a restart with another `BETA_MODULES`, their links follow within five minutes, and at once with a new deployment.
- Every other `/api/ai/*` route (for example writer, outline, SEO) and AI recommendations are not gated.

Caveats:

- Stripe: `/api/webhooks/stripe` belongs to `marketplace`. While the module is off, deliveries get 404 (Stripe repeats them for some days). Buying happens on `/admin/plugins`, so `marketplace` needs `extensions` as well. See "Payments" in `docs/OPERATIONS.md`.
