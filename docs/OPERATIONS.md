# Operations

How to keep a site running. For installing, updating and going back see [Deployment](DEPLOYMENT.md), for losing data see [Backup and restore](BACKUP_RESTORE.md), for new keys see [Rotating secrets](ROTATION.md).

At three in the morning, start with **System** in the console, then `/api/health`, then [the incident list](#when-something-breaks).

## What runs where

| Part | Without it |
| --- | --- |
| MySQL 8 (`DATABASE_URL`) | Nothing works. Pages that were rendered before are still served for a while |
| The scheduler that calls `/api/cron/run` | Schedules, emails, webhooks, statistics and cleaning up stand still. Everything catches up when it is back |
| Redis (`RATE_LIMIT_REDIS_URL` or `REDIS_URL`) | Each process counts limits for itself, presence is only seen within one process, and a change shows late in the others |
| Storage (`STORAGE_DRIVER`: Supabase, S3 or local) | No uploads. Pictures of articles are missing if the provider is down |
| Email (`RESEND_API_KEY`, `EMAIL_FROM`) | Nothing is sent. Links for new accounts can be copied under **Users** |
| AI and news providers | Their tools are not shown, or say that they do not answer |

## MySQL

- Changes of the schema come only with migrations, see [Updating](DEPLOYMENT.md#updating).
- Each process keeps a pool of connections. Its size is in `DATABASE_URL` (`?connection_limit=10`, otherwise two per CPU core plus one). On Vercel, put a pooler in front or keep the number low.
- A query ends after 20 seconds, so that connections which a failover cut silently do not block the pool. `?socket_timeout=60` in `DATABASE_URL` changes that.
- Look at the slow query log now and then. `pnpm db:seed:large` makes a local database with 10,000 articles to try a query on.

## Supabase storage

The bucket has to exist and be public for reading:

```sql
insert into storage.buckets (id, name, public) values ('devlogia-media', 'devlogia-media', true)
on conflict (id) do update set public = true;
```

It needs no policies: the site writes with the secret key, and nobody else should write. If you followed an older version of this guide, remove its rule that let every signed-in Supabase user write:

```sql
drop policy if exists "Authenticated write" on storage.objects;
```

## Health

- `/api/health` answers 200 while the site works and 503 when the database does not answer. Point an uptime monitor at it. The body names the parts (`database`, `storage`, `redis`, `jobs`, `email`) with `ok`, `error` or `disabled`, and `status` is `degraded` when one of them has a problem. With `METRICS_API_KEY`, or signed in as the owner, it also shows versions, migrations and which jobs are late or failing. The answer is kept for five seconds, so that nobody can load the services behind it.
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
| `topics` | daily | Groups articles by meaning, when `AI_PROVIDER` can create embeddings |
| `cleanup` | daily | Deletes what is no longer needed, see "Personal data" |

Set up one of these:

**System cron** (or the `scheduler` service of `docker-compose.yml`, which does the same):

```
CRON_SECRET=the-value-from-your-settings
*/5 * * * * curl -fsS -m 120 -X POST -H "Authorization: Bearer $CRON_SECRET" https://blog.example.com/api/cron/run >/dev/null
```

Cron does not know the settings of the site, so the first line belongs into the crontab too. A `401` in the log of the site means that this value is missing or wrong.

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

## Metrics & Alerting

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
| `devlogia_queue_oldest_seconds{queue}` | Above 900 for `Emails` or `Scheduled posts`: they are stuck. For `Webhooks`, one broken receiver is enough |
| `devlogia_queue_failing{queue}` | Waiting, but failed at least once. More than a few emails: the provider has a problem |
| `devlogia_queue_dead{queue}` | It grows: something was given up after all attempts |
| `devlogia_job_age_seconds{job}` | `publish-scheduled` is above 900: the scheduler stopped, or never ran |
| `devlogia_job_failures{job}` | Above 2 |
| `devlogia_database_up` | 0 |

Requests are counted per process, so with several processes add them up. On Vercel, processes are short-lived: use the numbers of the platform for requests, and these for queues and jobs, which come from the database.

`pnpm metrics:sync` reads the endpoint, writes `.reports/metrics-latest.json`, and sends an alert to Slack or Telegram when the database does not answer, when more than `METRICS_ERROR_RATE_THRESHOLD` (1%) of the requests since the last call failed, or when the 95th percentile since the start is above `METRICS_P95_THRESHOLD_MS` (800). Call it every few minutes. It is meant for one process: with several, use Prometheus.

## Speed

- Public pages are rendered once and kept until something on them changes. They are kept in the memory of the process (50 MB, the oldest go first), not on the disk, so after a restart each page is rendered once more (`cache-handler.mjs`). Smaller versions of pictures are kept in `.next/cache/images`, 1 GB at most. The console and the API are not kept.
- CI runs Lighthouse against the production build (`lighthouserc.json`) and fails below 90 points for performance and best practices, or 95 for accessibility and search engines.
- Files with a hash in their name are kept for a year.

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

## Load

`pnpm load:test` puts 20 parallel visitors on the main pages and routes of a production build on your computer, and fails on errors or when the slowest 5% take longer than half a second. Set the same `INTERNAL_REQUEST_SECRET` for the server and the test, or the limits per visitor stop it.

Measured on 27 December 2026 with 10,000 articles, one process and four cores: about 420 pages per second from the cache, 95% within 70 ms; 440 answers per second from `/api/posts`; 110 searches per second, 95% within 245 ms.

## When something breaks

First look at what changed last. If it was a deployment, [go back](DEPLOYMENT.md#going-back) and look for the reason afterwards. Migrations only add, so the version before runs on the new database.

| What you see | Look at | Do |
| --- | --- | --- |
| `/api/health` answers 503 | `database` in the answer | Is MySQL running, full, or out of connections? The site recovers by itself within about a minute after it is back. If the log still says `P2024` after that, restart the site |
| `degraded` | Which part has `error` | `redis`: each process counts limits for itself. With several processes they also stop hearing about changes, so an article that was taken offline can stay in the others. They drop their pages by themselves when Redis is back. Until then, restart the others after you have taken something offline. `storage`: uploads fail, or the disk is full. `email`: emails have failed for 15 minutes. `jobs`: see the next line |
| Scheduled articles, emails or webhooks do not come | **System**: when did jobs run last? | Nothing calls `/api/cron/run`, or with the wrong `CRON_SECRET`. By hand: `APP_URL=… CRON_SECRET=… pnpm jobs:run` |
| One job fails again and again, or "did not finish" | Its message under **System**, then the log with `job` | The others go on. Fix the reason, then press **Run now** |
| Emails do not arrive | **System**, Queues: how many failed, and what the provider said | Failed ones are repeated for about a day. What was given up can be sent again there. Links for a new password are not sent after 30 minutes: ask for another one |
| Webhooks were given up | **Webhooks** | After the reason is gone, send them again there |
| An upload fails | The log line "A request failed because of something behind the site" has the reason | |
| "Something went wrong" with a code | The log or Sentry with this request ID | |
| Everybody gets "Too many requests" | `TRUSTED_PROXY_HOPS` | All visitors seem to have the address of the proxy. Set the number of proxies |
| The site is slow | `/api/metrics` for the route, the slow query log | |
| Nobody can sign in | [Sign-in problems](AUTH_TROUBLESHOOTING.md) | |
| Wrong or lost content | Revision history in the editor | Restore the version. If it is not there, [the backup](BACKUP_RESTORE.md) |
| A key or an account was stolen | [Security](../SECURITY.md#when-something-happened) | |

`MAINTENANCE_MODE=true` and a restart close the public site while the console keeps working. Readers get a page that says so, with status 503, so search engines come back later. The public API, feeds and the sitemap answer 503 as well.

## Regularly

| What | How often |
| --- | --- |
| Restore a backup into an empty database | Every three months |
| Update packages. Dependabot opens the pull requests | Every month |
| Look through **Audit**, API keys nobody uses, and accounts of people who left | Every three months |
| [Change secrets](ROTATION.md) | Every year |
