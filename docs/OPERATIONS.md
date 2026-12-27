# Devlogia Operations Runbook

This runbook documents the day-two operations for Devlogia's MySQL + Supabase Storage stack. Keep it alongside your infrastructure repo and update it whenever the deployment topology changes.

## Release Scope

The current operational release scope is the CMS/blog product:

- Public landing page, `/blog`, post detail pages, published static pages, RSS, sitemap, and OG images.
- Admin login, dashboard, post/page CRUD, media uploads, user/RBAC management, and analytics views.
- MySQL-backed CMS tables, Supabase or stub media storage, and Playwright E2E/visual smoke coverage.

Platform modules for AI recommendations, tenants, workspaces, marketplace billing, plugins/extensions, federation, and developer ecosystem workflows remain beta/foundation areas. Keep them disabled in production unless a separate rollout explicitly promotes them.

Operational caveats from the current audit:

- Lint, TypeScript, unit tests, and production build pass as of 14 July 2026. The build still emits non-blocking notices for stale browser baseline data, database-disabled static rendering, and unavailable Prisma `$use` middleware.
- Prisma migrations now cover every model in `schema.prisma`, and CI verifies them against MySQL 8 (`scripts/database/verify-migrations.mjs`). Follow the [production migration runbook](DEPLOYMENT.md#production-migration-runbook) for the release that applies them.
- Beta modules are gated by `BETA_MODULES` (off in production by default); see [Beta Platform Modules](DEPLOYMENT.md#beta-platform-modules).

## 📦 Environment Overview

| Component     | Provider                                            | Notes                                                     |
| ------------- | --------------------------------------------------- | --------------------------------------------------------- |
| Database      | Managed MySQL (e.g. PlanetScale, Aurora, RDS)       | Prisma connects via the `DATABASE_URL` string.            |
| Storage       | Supabase Storage bucket (`SUPABASE_STORAGE_BUCKET`) | Public read, authenticated write with RLS policies below. |
| Runtime       | Next.js 16                                          | Deployed via Vercel/Fly/Container runtime.                |
| Logging       | `pino` structured logs to stdout                    | Ship to Logtail/DataDog via platform log drains.          |
| Observability | Sentry (`SENTRY_DSN`)                               | Optional, started in `src/lib/server-start.ts`.          |

## 🔐 Secrets Matrix

| Secret                      | Rotation Cadence                                            | Where to Update                                         |
| --------------------------- | ----------------------------------------------------------- | ------------------------------------------------------- |
| `DATABASE_URL`              | Rotate when credentials change or cluster is reprovisioned. | GitHub Actions, deployment platform, `.env.production`. |
| `SUPABASE_SECRET_KEY`       | Treat as highly privileged (server-only). Rotate quarterly. | CI secrets, serverless runtime env vars.                |
| `NEXTAUTH_SECRET`           | Rotate annually or on incident.                             | CI/deployment env.                                      |
| `SENTRY_DSN`                | On demand.                                                  | Deployment env + CI (optional).                         |

## 🗄️ MySQL Operations

### Backups

1. **Managed snapshots (recommended):**
   - Enable automated daily snapshots with 14-day retention (minimum) on your managed MySQL provider (see [BACKUP_RESTORE.md](BACKUP_RESTORE.md)).
   - For PlanetScale, enable [backup scheduling](https://planetscale.com/docs/concepts/backups). For Aurora/RDS, configure automated backups with PITR.
2. **Ad-hoc logical backup:**
   - Run `mysqldump --single-transaction --column-statistics=0 --routines --triggers --databases devlogia > devlogia-$(date +%F).sql`.
   - Store dumps in an encrypted bucket (e.g. AWS S3 with SSE).

### Restores

1. Provision a new MySQL instance (or temporary clone) with the target backup/snapshot.
2. Update `DATABASE_URL` in CI/CD and application secrets to point at the restored endpoint.
3. Run `pnpm prisma migrate deploy` to ensure schema parity, followed by `pnpm prisma db seed` if deterministic data is required.
4. Validate with `pnpm test:e2e` or the shadow comparison tool (`pnpm shadow:compare`).

### Scaling & Maintenance

- Monitor slow queries via your provider's performance insights. Prisma logs queries in development when `LOG_LEVEL=debug`.
- Keep connection pooling enabled (PlanetScale handles this automatically; for Aurora use ProxySQL/RDS Proxy if needed).
- Always run schema changes through Prisma migrations checked into git.

## 🪣 Supabase Storage

### Bucket Provisioning

```sql
-- Run inside the Supabase SQL editor
insert into storage.buckets (id, name, public) values ('devlogia-media', 'devlogia-media', true)
on conflict (id) do update set public = true;
```

### Row-Level Security Policies

```sql
-- Allow anyone to read objects
create policy "Public read"
  on storage.objects for select
  using (bucket_id = 'devlogia-media');

-- Allow authenticated users to insert/delete
create policy "Authenticated write"
  on storage.objects for all
  using (
    bucket_id = 'devlogia-media'
    and auth.role() = 'authenticated'
  )
  with check (bucket_id = 'devlogia-media');
```

Server-side uploads use a secret key and bypass RLS; client-side previews rely on the public bucket flag.

### Key Rotation

1. Generate a new secret key in the Supabase dashboard (`Settings → API Keys`).
2. Update CI secrets (`SUPABASE_SECRET_KEY`) and deployment environment variables.
3. Redeploy the application.
4. Revoke the old key once the rollout is confirmed.

## 🩺 Health & Monitoring

- `/api/health` answers 200 while the site works and 503 when the database does not answer. Point an uptime monitor at it. The body names the parts (`database`, `storage`, `redis`, `jobs`) with `ok`, `error` or `disabled`, and `status` is `degraded` when one of them has a problem. With `METRICS_API_KEY`, or signed in as the owner, it also shows versions, migrations and which jobs are late or failing. The answer is kept for five seconds, so that nobody can load the services behind it.
- `/api/ready` answers 503 during maintenance (`MAINTENANCE_MODE=true`), without a database, and while the database lacks a migration that this build needs. Load balancers and deployments use it. A database that is ahead of the build is fine.

## Jobs

One address starts everything that is due: `/api/cron/run`, called every five minutes with `Authorization: Bearer <CRON_SECRET>`. Each job knows its own interval, and a lock in the database makes sure that it runs once, however many schedulers call. The console shows the last run of each job under **System**, and can start one by hand. A failed job makes the address answer 500.

| Job | Interval | What it does |
| --- | --- | --- |
| `publish-scheduled` | 5 minutes | Publishes posts and pages whose date has come |
| `process-outbox` | 5 minutes | Sends webhooks and emails that are due, and repeats failed ones |
| `newsletter` | 5 minutes | Sends new posts and weekly digests to subscribers |
| `imports` | 5 minutes | Goes on with imports whose page was closed |
| `statistics` | 30 minutes | Adds up visits per day |
| `federation` | 30 minutes | Sends public articles to the federation index |
| `payouts` | hourly | Transfers waiting shares to authors |
| `images` | hourly | Measures images from before their size was stored |
| `cleanup` | daily | Deletes what is no longer needed, see "Personal data" |

Set up one of these:

**System cron** (or the `scheduler` service of `docker-compose.yml`, which does the same):

```
*/5 * * * * curl -fsS -m 120 -X POST -H "Authorization: Bearer $CRON_SECRET" https://blog.example.com/api/cron/run >/dev/null
```

**GitHub Actions**: set the secrets `APP_URL` and `CRON_SECRET`, then enable the workflow "Scheduled Publishing". GitHub may start it some minutes late.

**Vercel Cron**: needs a plan that allows schedules more often than once a day. Add this to `vercel.json`. Vercel sends `CRON_SECRET` by itself when the project has a variable with this name.

```json
{ "crons": [{ "path": "/api/cron/run", "schedule": "*/5 * * * *" }] }
```

It is not in the repository, because a deployment fails when the plan does not allow the schedule.

`/api/cron/<name>` starts a single job, whether it is due or not.

### Logs

The server writes JSON lines to standard output. With `LOGTAIL_TOKEN` it sends them to Logtail as well. `LOG_LEVEL` is `info` in production: changes, failures and slow requests. `debug` adds every read.

- Lines that belong to an API request or to an error on a page have `requestId`, `method`, `path` and, once known, `userId`. The answer has the same ID in the header `x-request-id`. A proxy in front may set it.
- Error pages show visitors a code. It is in the log as `err.digest`.
- Email addresses, passwords, tokens, keys and the values in database queries are removed before anything is written (`src/lib/logging/redact.ts`). Next.js itself also prints errors of pages as plain text.
- In server code, `console` is an ESLint error. Use `logger`.

### Sentry

With `SENTRY_DSN`, everything that is logged as an error is also reported, with the request ID as a tag. `NEXT_PUBLIC_SENTRY_DSN` does the same for errors in the browser. It is read while building, and without it no script of Sentry is loaded. Events carry the ID of the account, but no address, name, header, cookie or query string. Traces are off unless `SENTRY_TRACES_SAMPLE_RATE` is above 0.

## 📊 Metrics & Alerting

`/api/metrics` needs `Authorization: Bearer <METRICS_API_KEY>`, or the owner of the site being signed in. It returns JSON, or the format of Prometheus with `?format=prometheus`:

```yaml
scrape_configs:
  - job_name: devlogia
    metrics_path: /api/metrics
    params: { format: [prometheus] }
    authorization: { credentials: "<METRICS_API_KEY>" }
    static_configs: [{ targets: ["blog.example.com"] }]
```

| Metric | Alert when |
| --- | --- |
| `devlogia_http_requests_total{route,status}` | More than 1% are `5xx` for 5 minutes |
| `devlogia_http_request_duration_seconds{route}` | The 95th percentile is above 1 second for 10 minutes |
| `devlogia_queue_oldest_seconds{queue}` | Above 900: emails, webhooks or scheduled posts are stuck |
| `devlogia_queue_dead{queue}` | It grows: something was given up after all attempts |
| `devlogia_job_age_seconds{job}` | `publish-scheduled` is above 900: the scheduler stopped |
| `devlogia_job_failures{job}` | Above 2 |
| `devlogia_database_up` | 0 |

Requests are counted per process, so with several processes add them up. On Vercel, processes are short-lived: use the numbers of the platform for requests, and these for queues and jobs, which come from the database.

`pnpm metrics:sync` reads the endpoint, writes `.reports/metrics-latest.json`, and sends an alert to Slack or Telegram above `METRICS_ERROR_RATE_THRESHOLD` (1%) or `METRICS_P95_THRESHOLD_MS` (800).

## 🌐 Performance Monitoring

- `lighthouserc.json` defines Lighthouse thresholds (≥90 for Performance, Accessibility, Best Practices, SEO).
- `pnpm dlx @lhci/cli@0.13.1 autorun --config=lighthouserc.json` runs inside the Performance Monitor workflow; adjust URLs as new critical pages appear.
- Edge/static caching defaults:
  - Static assets (`.js`, `.css`, fonts, images) cache for 1 year with `immutable`.
  - API routes default to `s-maxage=60, stale-while-revalidate=300`.
- Home (`/`) revalidates every 120 s; published posts revalidate every 60 s.

## Personal data

- **Download**: everybody finds a JSON file with everything about their account at `/admin/account`.
- **Deletion**: people delete their own account there, and owners delete other accounts at `/admin/users`. The row in `User` stays as an empty shell with `deletedAt`, because articles, revisions and the audit log point to it. Articles and comments stay without the name (`src/lib/account/personal-data.ts`).
- **Retention**: the daily job `cleanup` deletes single visits, sent emails and webhooks, expired sessions and links, newsletter addresses that were not confirmed or have ended, and the texts of AI requests. The times are in the settings. The audit log is kept until somebody sets a limit.
- Somebody who only commented can ask for deletion. Search the address at `/admin/comments` and delete the comments.
- Backups still contain what was deleted later. Give them an end date, and say so in the privacy page.

## Payments

Plugins can be sold when the modules `marketplace` and `extensions` are on (`BETA_MODULES`) and `BILLING_PROVIDER=stripe`, `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are set.

1. Start with a test key (`sk_test_…`). The console says so on every page about money.
2. In the Stripe dashboard, add the address `https://<your site>/api/webhooks/stripe` twice, because Stripe separates your own events from those of the authors:
   - "Your account": `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`
   - "Connected accounts": `account.updated`

   Each endpoint has its own signing secret. `STRIPE_WEBHOOK_SECRET` takes both, separated by a comma. To replace a secret, add the new one first and remove the old one later.
3. To pay authors, activate Stripe Connect. Each organization connects its account under **Sales**.
4. `STRIPE_AUTOMATIC_TAX=true` only after Stripe Tax is set up. Otherwise Stripe opens no payment page.

How it behaves:

- Every event counts once. Its ID is stored in the same transaction as its effects (table `StripeEvent`, removed by the job `cleanup` like other delivered messages). When something fails, the site answers 500 and Stripe sends the event again.
- Shares and the author are fixed when somebody opens the payment page. A new fee or another publisher counts for later sales.
- An author with a finished account gets the share with the payment. Otherwise it waits, and the hourly job `payouts` transfers it later. The transfer has an idempotency key, so it is made once.
- A full refund ends the use of the plugin and cancels a waiting share. If the author has the money already, the audit log says so (`billing:refunded`, `authorHasMoney`), and you have to settle that with them: Stripe does not take it back by itself.

If orders are missing, compare the deliveries of the endpoint in the Stripe dashboard with the log lines "Stripe event handled", and send failed ones again from there.

## Visit statistics

- `VisitCounter` reports every public page view to `/api/visits`, and later how far somebody read and how long the page was visible. No cookie and no address is stored. `PageView.visitor` is a code made with a random secret that is replaced every day.
- Not counted: programs that name themselves, people who are signed in, and browsers that send `DNT` or `Sec-GPC`.
- The job `statistics` adds up `PageView` per day into `PageStat` and `ReferrerStat`. The analytics page does the same when its numbers are older than a minute, so it is right without a scheduler. The daily numbers stay when single visits are deleted.
- `/admin/analytics` shows the numbers and exports them as CSV. Writers see the numbers of their own posts.
- Notes that readers send below an article are private. They are in `ReaderFeedback` and at `/admin/feedback`.

## 🔁 Data Migration Aids

- `pnpm etl` — ETL helper for importing legacy data into MySQL. The legacy source must be a MySQL database, not PostgreSQL: legacy pages are read with a raw MySQL `SELECT ... published ... FROM Page`, and each `published` value is mapped to `status`/`publishedAt`.
- `pnpm shadow:compare` — Compare JSON hashes between the legacy API and the new stack for parity verification.
- Always run migrations in a staging environment before touching production data.

## 📋 Incident Checklist

1. **Service degradation detected** (alerts or `/api/health` non-`ok`):
   - Inspect recent deploys, DB metrics, and Supabase status.
   - Fail open by toggling `SUPABASE_*` env vars off to fall back to stub storage if necessary.
2. **Database outage:**
   - Promote a replica or restore the latest snapshot. Update `DATABASE_URL`.
   - Run smoke tests (`pnpm test:e2e`, admin CRUD) before reopening traffic.
3. **Storage outage:**
   - Switch to stub mode by clearing `SUPABASE_*` vars. Communicate reduced functionality to content editors.
4. **Credential leak:**
   - Rotate affected secrets immediately. Audit access logs.
5. **Post-incident:**
   - Document RCA, update runbooks, and schedule follow-up tasks.

## ✅ Maintenance Cadence

| Task                                  | Frequency |
| ------------------------------------- | --------- |
| Rotate Supabase service key           | Quarterly |
| Review MySQL slow query log           | Weekly    |
| Verify backups & restore drill        | Quarterly |
| Audit Sentry alert thresholds         | Monthly   |
| Update dependencies (`pnpm outdated`) | Monthly   |

Keep this runbook version-controlled. PRs that alter infrastructure should update this file with the new operational procedures.
