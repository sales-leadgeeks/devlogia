# Architecture

One Next.js application with one MySQL database. It serves the public site, the console and the API, and does its background work itself when a scheduler calls it. Everything else is optional: without Redis, object storage, an email service or an AI provider the site still works, with less.

```mermaid
flowchart LR
  R["Readers"] --> P
  W["Writers, editors, owner"] --> P
  C["Programs with an API key"] --> P
  S["Scheduler, every 5 minutes"] -->|"/api/cron/run"| P

  subgraph APP["Next.js"]
    P["src/proxy.ts"] --> PAGES["Public pages, kept until something changes"]
    P --> CON["Console, rendered for each request"]
    P --> API["API routes, all through route()"]
    CON --> LIB
    PAGES --> LIB
    API --> LIB["src/lib"]
  end

  LIB --> DB[("MySQL 8")]
  LIB -.-> RD[("Redis")]
  LIB -.-> ST["Supabase, S3 or a folder"]
  LIB -.-> EM["Resend"]
  LIB -.-> AI["OpenAI, Groq, Hugging Face, Ollama"]
  LIB -.-> WH["Webhook receivers"]
  LIB -.-> OB["Sentry, Logtail"]
```

## A request

1. **`src/proxy.ts`** sees everything except static files. It answers 404 for beta modules that are off, shows the maintenance page, finds the language, sends people without a session cookie to the sign-in page, and adds the request ID and the Content-Security-Policy. It never asks the database.
2. **Public pages** are in `src/app/[lang]`. English has no prefix, Indonesian has `/id`. A page is rendered when the first person opens it and kept until something on it changes. Pages that depend on the query (`/search`, `/subscribe`) are rendered each time.
3. **The console** is in `src/app/admin/(console)`. Every page calls `requirePageAccess(action)`.
4. **API routes** are made with `route()` from `src/lib/api/handler.ts`. A route declares who may call it, which API key scope it accepts, its rate limit, and Zod schemas for parameters, query and body. The wrapper checks all of that, turns errors into `{ error, code, issues? }`, and measures the request. The same declaration feeds the tests of every route and the API description.

## Where the code is

| Folder in `src/lib` | What it does |
| --- | --- |
| `api/` | `route()`, errors, reading bodies with a limit |
| `rbac.ts`, `auth.ts`, `account/` | Permissions, sessions, passwords, two-factor sign-in, invitations, OAuth |
| `cms/` | Posts, pages, translations, reviews, schedules, versions, media |
| `blog/`, `search/`, `comments/`, `statistics/` | What readers use |
| `newsletter/`, `email/`, `outbox.ts`, `webhooks.ts`, `delivery-queue.ts` | Everything that is sent |
| `jobs/` | Background work and its locks |
| `ai/`, `topics.ts`, `news.ts` | AI tools, limits, similar articles, news research |
| `import/`, `export/` | Moving in and out |
| `security/` | Encryption, API keys, headers, requests to addresses that people entered |
| `storage.ts`, `storage/`, `media/` | Files and pictures |
| `logging/`, `sentry/`, `metrics.ts`, `health.ts` | Knowing what goes on |
| `plugins/`, `billing/`, `federation/`, `devportal/`, `workspaces.ts` | Beta modules |

`src/components` has the interface, `src/i18n` the languages (public site only; the console is in English), `src/mdx-components` what articles may use. `client/` in `src/lib` is for the browser; everything else there is for the server.

## Content and its life

```
DRAFT ─submit→ IN_REVIEW ─approve→ APPROVED ─publish→ PUBLISHED
  ↑               │  ↑                │  ↑                │
  │   request_changes  submit      schedule unschedule    │
  │               ↓  │                ↓  │                │
  │         CHANGES_REQUESTED      SCHEDULED ─(due)→ PUBLISHED
  └──────────── withdraw / unpublish ────────────────────┘
```

`src/lib/cms/lifecycle.ts` is the only place that knows this. Posts, pages and translations go through it, whether the change comes from the editor, the review queue, a bulk action, a restored version, or the scheduler.

- **Saving** compares `updatedAt` in the same statement that writes. If somebody saved before, nothing is written and the editor shows both versions.
- **A change is one transaction**: the content, a version (`PostRevision`, `PageRevision`), the audit log, and events for webhooks and the newsletter. Emails and webhooks go out after the commit.
- **Changing an approved text** takes the approval away.
- **Visible to readers** is what `publiclyVisible()` says: `PUBLISHED`, and a publication date that is not in the future. Every public query uses it.
- **Refreshing** pages happens by address and by tag, right after the commit (`cms/revalidate.ts`).

Articles are Markdown with a few components. They are untrusted: JavaScript expressions are removed before compiling, and only listed elements and attributes survive (`mdx-sanitize.ts`).

## Data

`prisma/schema.prisma` is the description. The groups:

- **Accounts**: `User`, `Role`, `UserSession`, `AccountToken` (invitations, resets), `RecoveryCode`, `OAuthAccount`, `ApiKey`
- **Content**: `Post`, `PostTranslation`, `Page`, their revisions, `Series`, `Tag`, `Media`
- **Readers**: `Comment`, `PostReaction`, `Bookmark`, `ReaderFeedback`, `Subscriber`, and `PageView` with `PageStat` and `ReferrerStat` per day
- **Sending and working**: `EmailMessage`, `OutboxEvent` with `WebhookDelivery`, `Announcement`, `JobRun`, `ImportJob`
- **Site**: `SiteSetting`, `AuditLog`
- **AI**: `AIUsage`, `AIAuditLog`, `ContentVector`, `TopicCluster`
- **Beta modules**: workspaces, plugins, orders and payouts, federation

Some tables of the former beta are not used any more: `HeadlineVariant`, `Embedding`, `Recommendation`, `RecommendationSnapshot`, `UserProfile`, `UserContentAffinity`, `TenantAnalytics`, `ExtensionUsage`, `PlanQuota`, `AIExtension`, `AIUsageLog`, `CollaborationSession`, `PresenceState`. They stay until a later release, so that the previous version can still run on the same database.

## Work in the background

There are no worker processes. A scheduler calls `/api/cron/run` every five minutes. `src/lib/jobs` starts what is due, one process at a time thanks to a lock in `JobRun`, and notes the result. Emails and webhooks are rows with a state: they are tried again with growing pauses for more than a day, by whoever claims them first. Something can arrive twice when a process dies in the wrong moment, but nothing gets lost. Receivers of webhooks get an ID to notice repetitions.

## Decisions

- **MySQL 8 is what counts.** SQLite is there to try things without Docker. Its schema is generated, and it has no full-text search and no checks of enums. CI runs on MySQL.
- **One site, one set of content.** `Post` and `Page` belong to no tenant. Workspaces are for working together, not for separating customers.
- **Sessions are in the database.** The cookie is signed and only points to a `UserSession`, so signing out, a new role or a deactivation count at once.
- **Redis is optional for one process, and needed for more.** It holds rate limits, presence and short caches, and tells the other processes when a page has changed. When it fails, each process continues with its own memory. `REDIS_REQUIRED` makes health checks report that.
- **No co-editing.** Presence shows who has an article open, and conflicts are shown instead of overwritten.
- **Migrations only add.** A version must run on the database of the next one, so that going back needs no restore. Removing something takes a release of its own.
- **Beta modules** are part of the application, but the proxy answers 404 for them until `BETA_MODULES` names them. In production they are off by default.
- **Statistics without cookies.** A visit is stored with a random number per day that cannot be traced back to a person.
- **AI only suggests.** No text changes until somebody accepts it, and nothing is published by a machine.

What was decided for the current release, and why, is listed in [Production readiness](PRODUCTION_READINESS.md).
