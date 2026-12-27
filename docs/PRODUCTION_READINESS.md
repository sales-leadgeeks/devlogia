# Production readiness ledger

Working ledger for taking Devlogia to production-ready. It tracks every backlog item with evidence, the decisions made along the way, and the steps only the repository owner can perform.

- Branch: `claude/dreamy-euler-mxdqxy` (assigned by the environment), based on `main` at `f830f7d`.
- Resume rule: read this file and `git log` first, then continue with the first item that is not `done` or `blocked`.
- Status values: `todo`, `doing`, `done`, `blocked`.
- Unfixed vulnerabilities are referred to by ID and a neutral title only.

## Baseline (2026-12-26, before any change)

Environment: Node 24.24.0, pnpm 9.15.9, MySQL 8.4.13 (Docker), Redis 7 (Docker), Chromium 159 (sandbox build, driven by the pinned Playwright 1.56.1).

| Gate                                          | Result                                                                          |
| --------------------------------------------- | ------------------------------------------------------------------------------- |
| `pnpm lint`                                   | pass                                                                            |
| `pnpm typecheck`                              | pass                                                                            |
| `pnpm test -- --coverage`                     | pass, 75 files / 408 tests, 61.86% lines of the files loaded by tests           |
| `pnpm build`                                  | pass                                                                            |
| `pnpm openapi:validate`                       | pass                                                                            |
| `node scripts/database/verify-migrations.mjs` | pass                                                                            |
| `CI=1 pnpm test:e2e`                          | fail, 26 passed / 1 failed (`scheduled-publishing.spec.ts`, item 0.1)           |
| `pnpm audit --prod`                           | fail, 126 advisories: 6 critical, 51 high, 60 moderate, 9 low (item 0.4)        |
| GitHub Actions                                | no workflow registered on this fork, so no CI run exists (see Owner actions)    |

## Backlog

| ID   | Item                                            | Status | Evidence | Notes |
| ---- | ----------------------------------------------- | ------ | -------- | ----- |
| 0.1  | Scheduled publishing E2E spec | done | d00e9b1; `scheduled-publishing.spec.ts` 2/2 passed with `CI=1` against `pnpm start` | Also fixed: a slug visited before publication stayed a cached 404 |
| 0.2  | Editor schedule field timezone | done | b982a68, 5238036; `datetime-local.test.ts`, `local-time.test.tsx`, the spec above in UTC+7; no hydration errors at 390px and 1440px, light and dark |  |
| 0.3  | E2E runner exit code, `db:fresh` | done | `db-fresh.test.ts` 10/10; `pnpm db:fresh` run on MySQL and SQLite; `pnpm test:e2e:full -- scheduled` 2/2 | `test:e2e:full` no longer resets the database named in `DATABASE_URL` |
| 0.4  | Dependency advisories | done | 7709b1b; `pnpm audit --prod` reports 0 critical, 0 high (15 moderate, 3 low); lint, typecheck, 433 unit tests, build and 28/28 E2E pass on the updated versions | Remaining moderate advisories sit in `@sentry/nextjs` 9 build and OpenTelemetry packages, `@tailwindcss/typography` and `uuid`; revisit with 6.1 |
| 1.1  | Media import by URL | done | `outbound-url.test.ts` (redirects, DNS rebinding, size, timeout), `uploads.test.ts` (no internal address contacted, viewer denied) | Imports accept images only and give one error for every refused address |
| 1.2  | Upload content validation | done | `media.test.ts` (magic bytes, EXIF and GPS removed, polyglots, bombs), `uploads.test.ts`; S3 driver checked against a SeaweedFS S3 server with signature verification | Also fixed: uploads were 404 under `next start`, and a storage outage silently switched to local disk |
| 1.3  | API cache headers | done | `cache-policy.test.ts` covers every API route file; `api-cache-headers.spec.ts` checks the headers of the running production build | Reproduced: authenticated responses were `public, s-maxage=60`, and the config rule also overrode handlers that set `no-store` |
| 1.4  | Privilege gaps G1 to G14 | done | `rbac.test.ts` checks every role against every action; `no-inline-roles.test.ts` forbids role names in conditions; `posts-bulk.test.ts` (G1), `users.test.ts` (G4), `posts.test.ts` (G2, G3) | G9 navigation is filtered by the same table |
| 1.5  | API key gaps K1 to K3 | done | `api-keys.test.ts` (integration), `api-key-manager.test.ts`: scopes enforced, owner role applied, expiry, rotation race | Keys work on public reads, analytics, AI and federation routes; `posts:write` follows with 2.1 |
| 1.6  | Draft preview access | done | `/api/draft`, its secret and cookie are gone; the editor only uses signed, 15-minute, per-post preview links |  |
| 1.7  | Auth self-test and cron secrets | done | `/api/auth/self-test` removed; cron secret in headers only, compared in constant time (`publish-scheduled/route.test.ts`) |  |
| 1.8  | Account security | done | `account.test.ts` (31 cases on MySQL: enumeration, lockout, races, code replay, session revocation, OAuth takeover), `account/__tests__/account.test.ts` (RFC 6238 vectors), `account.spec.ts` (invite to recovery in a browser); pages viewed at 390px and 1440px |  |
| 1.9  | CSP and origin checks | done | `headers.test.ts`, `proxy.test.ts`, `security-headers.spec.ts` against the production build: no violations on 22 pages, nonce per response, injected markup and foreign origins refused | See Decisions for static pages |
| 1.10 | Input validation and error format | done | Every handler uses `route()` with Zod schemas and one error format; `errors.test.ts`, `tests/integration/*` |  |
| 1.11 | AI audit-log encryption | done | `encryption.test.ts`, `ai-audit.test.ts` (raw rows checked on MySQL, transactions included) | Existing plain rows stay readable and age out with 5.9 |
| 1.12 | Environment validation | done | `env.test.ts`; a production start with bad values exits with 1 and lists them; `pnpm env:check` in CI |  |
| 2.1  | Post lifecycle state machine | done | `lifecycle.test.ts` (56 cases), `posts.test.ts`, `posts-bulk.test.ts`, `scheduler.test.ts`, `revisions.test.ts` on MySQL; `editorial-workflow.spec.ts` |  |
| 2.2  | Public visibility filter | done | `visibility.ts` used by every public query; `public-api.test.ts`, `api-keys.test.ts`; migration `20261226110000` checked on a row without a date |  |
| 2.3  | Webhook delivery through the outbox | done | `outbox.test.ts`: fan-out, backoff, dead letter, replay, four concurrent workers, lease takeover; `webhooks.test.ts`: signature; `/admin/webhooks` viewed at 390px and 1440px |  |
| 2.4  | Comment moderation | done | `comments.test.ts` (15 cases on MySQL), `spam.test.ts`, `comments.spec.ts`; thread, queue and settings viewed at 390px and 1440px | Reply notifications from 5.1 are part of it |
| 2.5  | Edit-conflict detection and resolution | done | `posts.test.ts` (two simultaneous saves), `editor-workflow.test.tsx` (keep mine, take theirs, combine), `editorial-workflow.spec.ts` (two tabs) |  |
| 2.6  | Page scheduling, revisions and review | done | `pages.test.ts`; pages share the editor, the review queue and the scheduler with posts; `pages-crud.spec.ts` |  |
| 3.1  | Full-text search | done | `3897862`; `search.test.ts` (ranking, filters, typos, paging on MySQL), `text.test.ts`, `search-and-pagination.spec.ts`; also tried on SQLite | Relevance pages by position, because scores shift with every new post |
| 3.2  | Pagination, indexes and query plans | done | `pnpm db:seed:large` + slow query log on 10,000 posts: media library 5.5 s → <0.1 s, `/api/admin/posts` 48 MB → one page; slowest request left 0.5 s (two-letter search). `admin-lists.test.ts`, `media-library.test.ts`, `pagination.test.ts` | Telemetry rows share the audit table until 5.6 |
| 3.3  | Embedding fallback | done | `bc8446a`; `recommendations.test.ts` > without embeddings, `blog-queries.test.ts` > related posts |  |
| 3.4  | Images | done | `3897862`; `mdx-article.test.tsx` > images, `blog-queries.test.ts` > covers, `uploads.test.ts` (size and preview stored) | Hosts: storage settings plus `IMAGE_HOSTS`. Images uploaded before have no size until the job in 6.2 measures them |
| 3.5  | Caching, Lighthouse, code splitting | done | Mobile Lighthouse on the production build (performance/accessibility/best practices/SEO): home 92/99/100/100, blog 97/100/100/100, article 97/100/96/100. `caching.spec.ts` (static pages show every change at once). Script size per page: public 192–211 KB, charts and Swagger UI only on their own pages | The article lost best-practice points only because the sandbox blocks unsplash.com |
| 4.1  | Loading, error and not-found states | done | `error-page.test.tsx`, `error-pages.spec.ts`; screenshots at 390 and 1440 px | Loading states only where a page cannot be missing, so 404 stays 404 |
| 4.2  | WCAG 2.2 AA, dialog primitive, axe | done | `accessibility.spec.ts`: axe (WCAG 2.2 AA + best practices) finds nothing on 43 pages in two variants; focus trap, Escape, focus return and skip link tested; `dialog.test.tsx` | Swagger UI's own markup is excluded |
| 4.3  | Design pass | done | Console shell, dashboard, page headers, lists, empty states, dialogs and toasts unified; screenshots at 390 and 1440 px in both themes; no sideways scrolling (`accessibility.spec.ts`) | The landing page follows in 5.10, analytics and insights in 5.6 |
| 4.4  | Editor split and writing tools | done | `text-edit.test.ts`, `publish-checklist.test.ts`, `editor-workflow.test.tsx`, `editor-tools.spec.ts` (shortcuts with undo, slash menu, paste, library) | Done together with 2.1 because the workflow needed a new editor structure |
| 4.5  | Role-aware navigation, profile and security | done | `navigation.test.ts` (each entry asks for the permission of its page), `account.spec.ts` (profile and security page) | The command palette uses the same list |
| 5.1  | Reader features | done | `3897862` (author pages, series, search, tag index, related posts), `e8ebb83` (replies with emails), `newsletter.test.ts` > weekly digest |  |
| 5.2  | Newsletter | done | `newsletter.test.ts` (15 tests), `newsletter.spec.ts` (subscribe, confirm, receive, unsubscribe) | Resend calls follow its official SDK. Buttondown's documentation was not reachable from the sandbox: test that copy with a real account |
| 5.3  | Site pages and consent | done | `afa5ef0`, `site-pages.spec.ts` (4), `consent.test.tsx`, `contact.test.ts` | Legal texts are templates and say so; the owner has to complete them |
| 5.4  | Languages | done | `afa5ef0`, `translations.test.ts` (7), `feeds.test.ts`, `languages.spec.ts` | The console and the developer pages are in English only. Emails about comment replies are in English |
| 5.5  | Import and export | done | `readers.test.ts` (16), `import.test.ts` (11), `import-export.spec.ts` | Ghost exports leave out the address of the site, so the form asks for it. Users are matched by email, not created |
| 5.6  | Analytics | done | `5d65459`; `tests/integration/statistics.test.ts`, `visits.test.ts`, `time-chart.test.tsx`, `admin-analytics.spec.ts`; 1641 tests, verify-migrations pass | Old numbers were formulas; statistics start at the upgrade |
| 5.7  | AI | done | `1a61951`; `src/lib/ai/__tests__/*`, `tests/integration/ai.test.ts`, `ai-panels.test.tsx`, `ai-assist-panel.spec.ts`; 1692 unit and integration tests, 66/66 E2E | Not tried against a real provider: no credentials |
| 5.8  | PWA | done | `37d8f3c`; `src/lib/__tests__/offline.test.ts`, `tests/e2e/offline.spec.ts` (offline page, list, article with picture, removal; manifest and icons); 68/68 E2E | The service worker exists only for readers who save an article |
| 5.9  | GDPR | done | `6f51505`; `tests/integration/personal-data.test.ts` (looks for traces in every text column of the database), `personal-data.spec.ts`; 1713 tests, verify-migrations pass |  |
| 5.10 | Landing page claims | done | `afa5ef0` (texts), importer (5.5), Docker image (6.3), new screenshots of the current editor and analytics; page viewed at 390 and 1440 px, light and dark, both languages | "Live preview" became "true preview": the editor shows it in a tab |
| 5.11 | Beta modules | done | Marketplace: `tests/integration/marketplace.test.ts` (real Stripe library, signed events, repeats, races, refunds, waiting shares), `plugins.test.ts`, `marketplace.spec.ts` (add, sell, pay, use, remove). Workspaces: `workspaces.test.ts`, `workspaces.spec.ts`. Federation: `query.test.ts`, `federation.spec.ts`. Developer portal and SDK: `submissions.test.ts`, `sdk.test.ts`, `developer-portal.spec.ts`. Everything off: `modules-off.spec.ts` against a second instance; 1735 tests, verify-migrations and 77 E2E tests pass | Stripe was only tried against a stand-in: no credentials. Unused tables of the old registry stay until a contract migration |
| 6.1  | Logs, Sentry context and metrics | done | `redact.test.ts` (what never reaches a log, request context, forwarding), `metrics.test.ts`, `options.test.ts`, `observability.spec.ts` (a real error arrives at a stand-in for Sentry without personal data; Prometheus output). Browser errors checked with a build that has a DSN; 1751 tests | Sentry was never started before, and /api/metrics always showed zeros |
| 6.2  | Jobs | done | `2f82848` (jobs, locks, last run, System page), `jobs.test.ts`, `health.test.ts` (public and detailed answers, scheduler stopped, late and failing jobs, schema check), `measure-images.test.ts`; "Jobs" in docs/OPERATIONS.md for system cron, GitHub Actions and Vercel | /api/_version was documented but never existed (Next.js ignores folders with an underscore); /api/health has the version now |
| 6.3  | Docker image | done | `Dockerfile`, profile `app` in docker-compose.yml, `scripts/docker/smoke-test.mjs`: 14 checks pass in 27 s (non-root, healthy, login, upload, image optimizer, publishing, restart, every job done) | Runs in CI with 6.4 |
| 6.4  | CI | done | `ci.yml` (checks, tests on Node 22 and 24, browser with axe and Lighthouse, Docker), `security.yml` (CodeQL, gitleaks, dependency review), `dependabot.yml`; actionlint passes; every step was run here as written: OpenAPI drift, SDK build, audit, coverage thresholds (85% for lib and API), Lighthouse 100/100/96+/100 on three pages, gitleaks | GitHub has not run it yet: Actions is not enabled on the fork |
| 6.5  | Backup, rollout rehearsal, load test | done | `test-backup.mjs` (69 tables compared after a restore, half files and wrong passwords refused; in CI); rollout rehearsed with `f830f7d` against the new schema: 107 checks before, during, after and back, results in docs/DEPLOYMENT.md; `migrations-additive.test.ts`; `pnpm load:test` with 10,000 articles: about 420 pages/s, p95 under 70 ms, search p95 242 ms, no errors | Before, a failed mysqldump ended with success and a 35-byte file |
| 7.1  | OpenAPI coverage and SDK alignment | done | 36 operations in `openapi.yaml`, made from the route handlers themselves; `document.test.ts` (every route is documented or internal with a reason), `openapi.test.ts` (every operation is called and its answer compared with the description), `sdk-types.test.ts` (types and methods of the SDK equal the API); CI fails on drift | Found this way: POST /api/posts returned the raw database row, and the feed is Atom, not RSS |
| 7.2  | Handler tests, role matrix, coverage thresholds | done | `route-contract.test.ts`: 364 checks over every method of every route (no session, wrong role, wrong key scope, broken body and query, missing record, and that a feature test exists), also for future routes; `rbac.test.ts` (every role with every action); new tests for sign-in and sessions, Supabase storage, Logtail, Sentry, the code sandbox, previews and news; 2143 tests; lines: 93.8% src/lib, 94.3% src/app/api, limit 92% |  |
| 7.3  | E2E journeys | done | Reader: `reader-journey.spec.ts` (search, article, reaction, reading list, note, newsletter, on a phone), `comments.spec.ts`, `newsletter.spec.ts`, `offline.spec.ts`; accounts: `account.spec.ts` (invite, two-factor, recovery, sessions); editorial: `editorial-workflow.spec.ts`, `writer-guard.spec.ts`, `scheduled-publishing.spec.ts`; `media-upload-and-attach.spec.ts`, `import-export.spec.ts`, `error-pages.spec.ts` |  |
| 7.4  | Documentation | done | README, ARCHITECTURE, AUTHORIZATION, SECURITY, OPERATIONS, ROTATION, sign-in problems, CONTRIBUTING and AGENTS written again from the code; new: `docs/ADMIN_GUIDE.md`, `LICENSE`, upgrade notes in CHANGELOG; new screenshots; `rbac-docs.test.ts` compares the permission table with the code, `docs-links.test.ts` checks links | Old plans and audits are in `docs/archive` |

## Phase gates

| Phase | Result |
| ----- | ------ |
| 0 | 2026-12-26: lint, typecheck, 433 unit tests, build, OpenAPI, migrations, 28/28 E2E (`CI=1`) and audit pass locally. No CI run: Actions is not enabled on the fork. |
| 1 | 2026-12-26: lint, typecheck, 1341 tests (74.08% lines), build, OpenAPI, migrations, environment templates, 40/40 E2E (`CI=1`) and audit (0 critical, 0 high) pass locally. |
| 2 | 2026-12-26: the same checks pass with 1373 tests (74.36% lines) and 41/41 E2E. |
| 3 | 2026-12-26: the same checks pass with 1460 tests (76.04% lines) and 47/47 E2E. Lighthouse numbers are in row 3.5. |
| 4 | 2026-12-26: the same checks pass with 1487 tests (76.03% lines) and 55/55 E2E. |
| 5 | 2026-12-27: the same checks pass with 1745 tests (89.7% lines in src/lib) and 79/79 E2E, now including payments, federation, a report to Sentry, and a second instance with every module off. |
| 6 | 2026-12-27: 1748 tests, 79/79 E2E, Docker smoke test (14 checks), backup cycle, load test, Lighthouse and actionlint pass locally. No CI run: Actions is not enabled on the fork. |
| 7 | 2026-12-27: 2146 tests (lines: 93.8% `src/lib`, 94.3% `src/app/api`, limit 92%), 80/80 E2E, OpenAPI without drift, migrations, Docker smoke test and audit pass locally. CI runs since `75e47f8`, and all its jobs are green since `fdafa8f` ([run](https://github.com/sales-leadgeeks/devlogia/actions/runs/52137162672)). The separate check of CodeQL shows one false positive, see Owner actions. |
| Final | 2026-12-27, after the audit, on a clean clone of `137852d` with a fresh MySQL 8.4 database: install, lint, typecheck, environment templates, 2234 tests (lines: 94.3% `src/lib`, 94.8% `src/app/api`, limit 92%), build, OpenAPI without drift, migrations, backup cycle and 100/100 E2E (`CI=1`) pass. `pnpm audit --prod`: 0 critical, 0 high, 15 moderate, 2 low. The Docker image of the same version passes the smoke test: sign-in, publishing, the article, pictures, a restart and the health check. |

## Final audit

Three rounds. In each of them four independent auditors used a production build with their own database: an attacker, a first-time writer, a person with keyboard and screen reader, and an engineer on call. Every finding was checked against the code, fixed and tested. The later rounds tried to break the fixes of the earlier ones, and some did not hold at first (marked "fix of").

The third round was the last one the mission allows. It still found problems, all of them fixed, so there was no round without findings. The number of serious ones went down: the third had no security hole, two ways to lose words that are typed while something else is running, and faults that need several processes or a slow email provider.

In round 1 the attacker found no hole. That viewers read drafts was reported and is how the role is meant (see Decisions).

### Round 1

| ID | Finding | Status | Evidence |
| --- | --- | --- | --- |
| W1 | Local copy of unsaved text | done | every visit writes its own copy, only Restore and Discard remove one: `editor-workflow.test.tsx`, `editor-edge-cases.spec.ts` (two reloads) |
| W2 | Preview of code and pictures | done | plain server version of code blocks: `editor-tools.spec.ts` compares preview and article |
| W3 | Import with unreadable front matter | done | becomes a draft and says why: `readers.test.ts` |
| W4 | Tags and series that differ by a sign | done | C, C# and C++ are three; an old address no longer decides: `posts.test.ts`, `series.test.ts` |
| W5 | Unsaved translations | done | kept in the browser like posts: `editor-tools.spec.ts` |
| W6 | Repair of text that MDX does not understand | done | changes only the sign that does not parse: `repair.test.ts` |
| W7 | The same article in two tabs | done | see W1 |
| W8 | Use of pictures in translations | done | translations are searched too: `media-library.test.ts` |
| W9 | Session that ends while writing | done | says what happened, stays in view, leads back: `editor-tools.spec.ts` |
| W10 | What restoring a version changes | done | the dialog lists changed fields; a live address stays: `revisions.test.ts` |
| W11 | Time to stop a newsletter | done | ten minutes, `NEWSLETTER_DELAY_MINUTES`: `newsletter.test.ts` |
| W12 | Long words in lists on phones | done | words break in lists |
| W13 | Addresses, review notes, Ghost addresses, publication dates, preview pictures | done | address follows a late title; the note appears at once; Ghost asks for the address first; future dates are refused; the field says which day readers see; no emoji from other servers |
| S1 | Cost of rendering a text | done | the cost of a text is estimated before it is read, and texts that would block the server are refused: `cost.test.ts`; previews have a limit per person |
| S2 | Cost of preview pictures | done | only addresses signed by the site are drawn, the last ones are kept, and there is a limit per address: `og/__tests__/route.test.ts` |
| O1 | Disk use of pages that do not exist | done | rendered pages stay in memory; 300 made-up addresses leave no file |
| O2 | Recovery after the database hung | done | queries end after 20 seconds (`prisma-url.test.ts`); repeated with the auditor's proxy: 503 after 3 s, ready again by itself |
| O3 | Emails during a long outage of the provider | done | repeated for a good day; age, errors and "Send again" on the System page; health knows about it: `email.test.ts`, `jobs.test.ts`, `health.test.ts` |
| O4 | One unreadable email in the newsletter queue | done | given up alone, the others go out: `email.test.ts` |
| O5 | Health check while a service hangs | done | every check has three seconds: `health.test.ts` |
| O6 | Reasons of failed uploads in the log | done | the log has the reason of every answer from 500; the check writes a file: `storage.test.ts` |
| O7 | Jobs that hang or are killed | done | shown as failed, counted and logged; a run ends after nine minutes: `jobs.test.ts` |
| O8 | Newsletter for posts that were published late | done | a planned post is new however late the scheduler comes: `newsletter.test.ts` |
| O9 | Limits without Redis | done | forgotten after a day, and old entries leave the memory: `ratelimit.test.ts` |
| O10 | Number of database connections | done | one pool per process: 9 connections instead of 14 |
| K1 | Role changes with the keyboard | done | a button confirms the choice: `keyboard.spec.ts` |
| K2 | Messages while a dialog is open | done | dialogs repeat messages that appear while they are open: `keyboard.spec.ts` |
| K3 | Bulk bar over the focus | done | space is kept when the page scrolls to the focus, and in low windows the bar stays in its place: `keyboard.spec.ts` at three sizes |
| K4 | Skip link under the header | done | above the header: `keyboard.spec.ts` |
| K5 | Cookie question over the focus | done | same rule as K3, and the question comes first in the page |
| K6 | Selection in the command palette | done | scrolls along, with an outline: `keyboard.spec.ts` |
| K7 | Focus after actions | done | busy buttons keep the focus (`button.test.tsx`), answers of forms take it, after a deletion it goes to the list: `keyboard.spec.ts` |
| K8 | Phone menus and the focus | done | close when the focus leaves, and scroll in low windows: `keyboard.spec.ts` |
| K9 | Messages of the webhook tester | done | errors and results are announced, and name the field |
| K10 | Titles of the developer pages | done | every page has its own |
| K11 | Contrast of toasts, buttons and fields | done | toasts, red buttons, field edges at 3:1 and more |
| K12 | Toast focus, names of buttons, deleting notes, high contrast, text spacing | done | no circle, the name has the visible word, notes ask before they are deleted, chosen things have an outline in high contrast |

### Round 2

| ID | Finding | Status | Evidence |
| --- | --- | --- | --- |
| A1 | Owners of a workspace at the same moment | done | one change at a time: `workspaces.test.ts` with three owners at once |
| A2 | Cost of texts that do not come from the editor | done | imports become drafts, and showing has the same limit as saving; large files leave room for other requests: `readers.test.ts`, `mdx-repair.test.tsx` |
| T1 | Restoring a local copy (fix of W-items of round 1) | done | copies know what they were based on, and the same question as for two people comes up: `editor-workflow.test.tsx`, `editor-tools.spec.ts` |
| T2 | What the weekly summary contains | done | stopped, imported and brand-new posts stay out, nothing falls between two summaries, the number is right: `newsletter.test.ts` |
| T3 | Stopping emails about many posts | done | everything that waits is listed, with one button for all; the bulk dialog says that emails follow: `newsletter.test.ts` |
| T4 | Webhooks about changes of what is online | done | `post.updated` and `page.updated`, with the old address: `posts.test.ts` |
| T5 | Messages of the webhook tester | done | same format as real ones, checked with the function of the SDK: `route.test.ts` of the tester |
| T6 | What survives an export and an import | done | authors, original address, social image and series descriptions come back; the check names taken addresses and leaves them out: `import.test.ts` |
| T7 | Sales of plugins without an author | done | the price dialog says who gets the money: `PluginActions.test.tsx` |
| T8 | The installed app without a connection, in Indonesian | done | any stored offline page is better than the error of the browser: `offline.spec.ts` |
| L1 | Where the focus goes after something was removed (fix of K7) | done | the next entry of the list gets the focus: `keyboard.spec.ts` |
| L2 | Cookie question over the end of the page (fix of K5) | done | room below the page as high as the question; 0 of 14 combinations of size and language hide anything |
| L3 | Wide tables in articles | done | tables scroll on their own: `keyboard.spec.ts` |
| L4 | Old messages in dialogs (fix of K2) | done | `dialog-messages.test.tsx` |
| L5 | Invisible stop at footnotes | done | `mdx-article.test.tsx` |
| L6 | Contrast of found words and warnings | done | darker text; axe |
| L7 | Buttons that end up disabled or gone (fix of K7) | done | buttons keep the focus, answers take it over: `consent.test.tsx` |
| L8 | Language of parts | done | languages on the fields only; messages and footnotes are translated: `mdx-article.test.tsx` |
| L9 | Names of checkboxes in task lists | done | `mdx-article.test.tsx` |
| L10 | Titles of error pages | done | `error-pages.spec.ts` |
| R1 | Pictures are cached (side effect of O1) | done | `cache-handler.mjs`: pages in memory, pictures on the disk. Second request 5 ms instead of 387 ms: `caching.spec.ts`, `cache-handler.test.ts` |
| R2 | Repeated newsletters when the provider answers late | done | a batch stays together and is repeated with the same key: `newsletter.test.ts`; migration `20261227190000_add_email_batches` |
| R3 | What "Send again" sends | done | nothing goes to people who left: `newsletter.test.ts` |
| R4 | What people see while the database is down | done | 503 instead of "signed out", cookie kept, the editor goes on by itself. Tried with a database that refuses and one that hangs: `session-outage.test.ts` |
| R5 | Maintenance mode | done | 503 with `Retry-After` for pages, feeds and the public API; files, console, health and jobs go on: `proxy.test.ts` |
| R6 | Large sites: related articles and the cache | done | related articles look at titles first: with 8,000 articles the first view takes 110 ms, and ten readers at once get 30 new articles per second |
| R7 | Passwords in the Docker setup | done | `openssl rand -hex 32` in the guide and the templates, and the check at the start understands the address: `env.test.ts` |
| R8 | Readiness of an empty database | done | 503 with the reason `schema`: `health.test.ts` |
| R9 | Failed jobs in the scheduler workflow | done | no repetition, so the workflow fails when a job fails |
| R10 | Several processes and pages that were taken offline | done | processes tell each other through Redis. Tried with two: gone in both at once: `cache-handler.test.ts` |
| R11 | Settings with a space or a slash too many | done | spaces are taken away at the start, slashes at the end of the address are ignored: `env.test.ts` |

### Round 3

The attacker found no hole: the fixes of round 2, scripts in articles and comments, uploads, addresses that the site fetches, API keys, objects of other people, exports and the production build were tried on a running site.

| ID | Finding | Status | Evidence |
| --- | --- | --- | --- |
| C1 | Two transactions that wait for each other (found by CI) | done | repeated by the server, so nobody gets an error: `deadlocks.test.ts` |
| V1 | Preview of tables (side effect of L3) | done | the frame of a table is a component without browser code; a browser test previews everything an article can have: `editor-tools.spec.ts` |
| V2 | Words typed during an upload | done | an upload adds to the current text, whatever happened meanwhile: `editor-tools.spec.ts` |
| V3 | Words typed while the AI translates | done | the form is locked while the AI works: `ai-panels.test.tsx` |
| V4 | Typing after a picture was inserted | done | the dialog closes first, and the cursor stays where it was: `editor-tools.spec.ts` |
| V5 | What an import leaves out (fix of T6) | done | only on by itself for an export of Devlogia, and the result says "left out" |
| V6 | Posts taken offline or sent by hand, and the newsletter | done | a post counts as new once: `newsletter.test.ts`; migration `20261227200000_add_announcement_digest_date` |
| V7 | Order of webhooks | done | `changedAt` in every message, with a rule in the guide: `translations.test.ts` |
| V8 | Choosing the saved translation (fix of T1) | done | `translation-editor.test.tsx` |
| V9 | Dates of live posts, dates of comments, webhooks for translations | done | `editor-workflow.test.tsx`, `translations.test.ts` |
| F1 | Bar over selected comments | done | same rule as for posts: `keyboard.spec.ts` checks both lists |
| F2 | Announcement of an overtaken translation (fix of T1) | done | only the sentence is announced, the comparison is next to it |
| F3 | Focus ring on inverted areas | done | a ring of its own on inverted areas, about 9:1 and 6:1 |
| F4 | Errors of forms in Indonesian | done | addresses are explained in the language of the page, and the field is marked: `keyboard.spec.ts` |
| F5 | Where the focus goes, the rest (fix of L1 and L7) | done | busy instead of disabled; after the last entry the heading of the page, after several at once the list: `keyboard.spec.ts` |
| F6 | Results that are not announced | done | media picker, AI review, pasted pictures and copied code say what happened |
| F7 | An open revision closes by itself | done | the open version is kept outside of the list: `keyboard.spec.ts` |
| F8 | Dialogs at 400% zoom | done | the whole dialog scrolls in low windows: `keyboard.spec.ts` |
| F9 | Border of a text field | done | the usual text field |
| F10 | Words of the price dialog (fix of T7) | done | right name of the button, and the smallest price |
| N1 | Several processes and Redis (fix of R10) | done | a stream that every process follows, pages are dropped after any gap, and health says when changes do not arrive. Tried with two processes: started without Redis, Redis gone for seconds, a connection cut silently, no rights, two changes at once: `cache-handler.test.ts` |
| N2 | Batches of newsletters and people who leave (fix of R2) | done | what may have arrived is repeated unchanged, what was refused is not: `newsletter.test.ts` |
| N3 | Restoring a backup with Docker | done | `MYSQL_DATABASE` chooses the database, and a part for docker compose; every command was run as written against the image |
| N4 | Limits of the email provider | done | a short pause and another try, up to four times: `newsletter.test.ts` |
| N5 | Building while the old version runs | done | a folder per version, a name for the old image: `DEPLOYMENT.md` |
| N6 | A migration that was interrupted | done | `DEPLOYMENT.md`, "When a migration was interrupted" |
| N7 | Why an email could not be sent | done | the reason is in the queue and in the log: `account.test.ts`, `webhooks.test.ts` |
| N8 | Cron line and `metrics:sync` | done | the crontab has the value; the script compares with its last call and notices a missing database: `metrics.test.ts` |

## Decisions

- Work happens on the environment-assigned branch instead of `feat/production-ready`, as the mission allows.
- `test:e2e:full` runs on a fresh local database instead of resetting the configured one: it cannot wipe a shared server, and AI agents can run it.
- `pnpm.overrides` raises `effect` and `deepmerge-ts` under `@prisma/config` only, because Prisma 6 pins both exactly and they run in the CLI, not in the app.
- Playwright is pinned to 1.63.0, not the newest 1.66, because that is the version whose Chromium the sandbox ships, so local results use a matching browser.
- SVG and HTML-like uploads are refused outright instead of sanitized: no feature needs them, and a sanitizer is a permanent liability.
- Writers may upload media and see only their own files; viewers may not. Writers need images for their drafts.
- API keys act as the account that issued them, narrowed by scope. Environment keys have no account, so they only work for read scopes.
- `viewer` keeps read access to posts and pages (`post:view`, `page:view`) but not to comments, which contain visitor email addresses.
- `/api/auth/self-test` was removed rather than restricted: signing in tests the same thing.
- The public on-demand translation button and `/api/posts/translate` were removed: anyone could spend AI budget with it, and the result was never shown. Reviewed translations (5.4) replace them.
- Administrators keep the approval when they edit approved content (audited as `edit_approved`); everybody else sends it back to review.
- Approving requires the version that was reviewed, so nobody approves text they have not seen.
- Restoring a revision never restores its status: an old revision of a live post would be a way around the review.
- Live, approved and scheduled content is saved only on a click. Autosaving it published half-finished sentences or took approvals away.
- Webhooks and emails are sent at least once: fourteen attempts over a good day, then they wait until somebody sends them again.
- Pings to Google and Bing were removed: both retired the endpoints.
- Scheduled jobs run only through the HTTP cron endpoints; the pnpm scripts call them.
- Raw HTML in posts is limited to an allowlist of elements and attributes. Embeds such as iframes are not on it.
- `POST /api/admin/users` was replaced by invites: an administrator should not know the passwords of other people.
- Existing accounts count as confirmed, because an administrator typed their addresses.
- Accounts with two-factor authentication cannot sign in with GitHub or Google: the provider would be a way around the second factor.
- A locked account answers like a wrong password. The owner gets an email, and a password reset ends the lock.
- Passwords need 12 characters and must not be on a blocklist. There are no character class rules, following NIST SP 800-63B.
- `uqr` was added for the QR code: it has no dependencies, and an own QR encoder would be more code to maintain.
- Static and ISR pages keep `'unsafe-inline'` for script elements. Next.js writes page data into inline scripts there. A nonce would make them dynamic, and hashing the finished HTML would also allow whatever was injected into it. Instead they forbid event handlers and eval, and author content is reduced to an allowlist on the server.
- Embedded code samples run in a sandboxed frame at `/sandbox` without network access.
- New comments wait for a moderator by default. Owners can let returning commenters or everybody through; comments with signs of spam always wait.
- Site settings live in one table, `SiteSetting`, with a typed schema and defaults per group.
- Lists use keyset cursors with “Newest/Older” links and no page numbers; the browser goes back. Public blog pages keep numbered addresses, because they are cached and crawled
- The hosted documentation search (Algolia) is removed: it never worked, and five documents fit in the navigation
- Newsletters come from the site itself. Buttondown and Resend audiences only get a copy of the list, because two senders would mean two emails
- One address for all schedules (`/api/cron/run` every five minutes); each job knows its own interval
- Addresses without a language are English and stay as they were; Indonesian pages start with `/id`. A post without a translation is shown in its original language with a note, and search engines are pointed to the original
- Pages written in the console exist in one language. Only posts have translations
- No pricing section on the front page: the billing plans belong to a beta module that is off by default
- Imported posts belong to the account with the author's email address, or to the person who imports. Accounts are only created by invitation
- New dependencies for the importer: `fast-xml-parser`, `fflate` and the remark/rehype packages that MDX already uses
- The personalization engine, engagement scores and AI predictions are removed: they were formulas, or read events that nothing recorded. Their tables stay until a contract step.
- Visits are counted by the site itself with a visitor code whose secret changes every day; no cookie, no address, DNT and GPC respected. Daily sums stay, single visits are deleted by retention (5.9).
- Editors and admins may see analytics; before, only the owner could. One small SVG chart replaces recharts.
- AI limits are counted in tokens, not dollars: providers report tokens and never a price, so the old budget stopped nobody. Default 500,000 per person and month.
- All AI providers are called with the chat completions protocol, which OpenAI, Groq, Hugging Face and self-hosted servers share. Default models: gpt-6-luna (OpenAI's replacement for gpt-4o-mini) and openai/gpt-oss-120b.
- The AI summary for readers is removed: nobody had read it before it was public. Writers get suggestions for the summary field instead.
- The service worker is registered when a reader saves an article, not for everybody: installing needs none, and nobody else gets something stored.
- A deleted account stays as an empty row without name, address or password, because articles, revisions and the audit log point to it. Articles and comments stay, without the name.
- Cleanup deletes visits, emails, webhooks and AI excerpts after 30 to 90 days by default. The audit log is kept until the owner sets a limit, so that an upgrade never deletes it.
- Plugins stay a catalogue: they run on the servers of their authors and use the API and webhooks. Running foreign code inside the site is not worth its risk.
- Public pages are rendered on the first visit instead of during the build. A build needs no database, and one build runs with any settings.
- The registry of AI extensions, their quota page, the registry of plugin extensions and the paid plans were removed: nothing used what was entered there. Real AI limits are on /admin/ai-usage. The tables stay.
- Presence polls every 15 seconds and lives in Redis, or in memory for one process. The first organization is created on demand.
- The share of an author is fixed when the payment page opens, and paid with the payment (Connect destination charge) or later by the hourly job payouts.
- The SDK covers exactly the routes that accept API keys. Keys for the sandbox and the federation index no longer open this site's API.
- logger.error is the one way to report an error. The logger adds the request, removes personal data and forwards to Sentry, so no call site can forget it.
- Sentry stays on 9.x although its peer range stops at Next.js 15: server and browser reporting were verified with this Next.js version.
- /api/health shows everybody which part has a problem, and versions, migrations and reasons only with METRICS_API_KEY or to the owner.
- The disabled workflow Process Outbox Events was removed, because Scheduled Publishing now calls /api/cron/run for all jobs. It stays disabled until the owner enables it.
- CI installs the browser with the installed Playwright instead of using its container image, so the versions cannot drift apart. The Supabase leg was dropped: it never had credentials and tested the same thing twice.
- Secret scanning looks at commits after f830f7d. Older ones contain credentials that have to be replaced anyway (owner action).
- Going back means switching the version, never restoring a backup, because migrations only add things. A test refuses migrations that do not.
- The scripts deploy:staging and deploy:promote were removed: they deployed nothing, repeated the CI, and ran the browser tests against whatever database was configured.
- Requests in the API description come from the handlers (route() keeps its schemas), answers from strict schemas that a test compares with real answers. zod-to-openapi and openapi3-ts were removed: Zod 4 writes JSON Schema itself.
- Removed because nothing used them: /api/recommend and the recommendation engine, /api/tts, the ETL and shadow-compare scripts for the old site, and four scripts that only printed something. Topics are updated by a daily job now, as the page always claimed.
- `prisma/seed-production.ts` works with a local database too (one server for everything is a documented setup), and lets a locked-out owner back in
- The weekly and per-PR package check is `pnpm audit` over the whole lockfile instead of GitHub's dependency review, which this repository's settings refuse
- The CodeQL finding about the hash of API keys stays open for the owner instead of switching the rule off

## Owner actions

Things only the owner can do, in this order. `CHANGELOG.md` has the upgrade notes with every new variable.

**Now**

1. **Change the login that is in git history.** Two deleted scripts contained a personal login, and the repository is public (see `CHANGELOG.md`).
2. **Look at the CodeQL findings** (Security tab, or the check "CodeQL" of the pull request). One is left on purpose: it takes API keys for passwords and wants a slow hash (`src/lib/security/api-keys.ts`). Keys have 192 random bits, which cannot be guessed, so SHA-256 is right. Dismiss it as a false positive. Turning the rule off would also turn it off for real passwords.

**Before the deployment**

3. **Make a new backup** and check that it ends with `-- Dump completed`. The old `pnpm db:backup` could write an empty file and report success.
4. **Set the variables**: compare production with `.env.production.example`. The server refuses to start with secrets from the templates, an auth secret under 32 characters, or an address without `https://`. New and needed: `CRON_SECRET`, `WEBHOOKS_SIGNING_SECRET`, `DATA_ENCRYPTION_KEY` (each `openssl rand -base64 32`), and `TRUSTED_PROXY_HOPS` if there is not exactly one proxy.
5. **Email**: verify a domain at Resend, then set `RESEND_API_KEY` and `EMAIL_FROM`. Until then nothing is sent, and links for invitations and passwords have to be copied under **Users**.
6. **Docker only**: set `MYSQL_PASSWORD` and `MYSQL_ROOT_PASSWORD` before the first start, letters and digits only (`openssl rand -hex 32`).
   **Several processes only**: set `REDIS_URL` with a user that may use streams. The processes tell each other about changed pages through it.
7. **AI models**: OpenAI shuts down gpt-4o-mini on 14 January 2027, and Groq has retired llama-3.3-70b-versatile. Leave `AI_MODEL` and `GROQ_MODEL` empty for the new defaults, and try one request in the editor with the real key.
8. Tell the team that everybody has to sign in again, and receivers of webhooks that the signature is new and that they get `post.updated` and `page.updated` as well.

**The deployment**, as in `docs/DEPLOYMENT.md`, "Updating"

9. Back up, `pnpm prisma migrate status`, build without visitors (never in the folder that is being served), `pnpm prisma migrate deploy`, switch, check `/api/ready`. If `20260801200700_add_page_scheduled_publishing` is still waiting, follow the section about databases from before instead.
10. **Start one scheduler** that calls `/api/cron/run` with `CRON_SECRET` every five minutes. The workflow `Scheduled Publishing` does it with the secrets `APP_URL` and `CRON_SECRET`; it is still disabled, as you left it. Remove other schedulers of the old scripts.

**Right after**

11. Under **Pages**, complete `/about`, `/privacy` and `/terms`, and have the legal ones checked. Until then readers see marked templates. The privacy text has to name the times from the settings.
12. Under **Settings**: the address of the contact form (without one there is no form), whether comments wait for approval (yes by default), whether new articles go to subscribers (yes by default), and how long things are kept.
13. Look at **API keys**. Keys work only on routes with a scope now, `/api/posts` instead of `/api/admin/posts`, and stop with the account that made them.
14. If the developer portal was on in production, `DEVPORTAL_SANDBOX_API_KEY` was visible to every visitor. It no longer works. Remove it, and change it wherever else it was used.
15. If the federation script ever ran with `--push`, titles and summaries of drafts went to the index. Ask its operator to delete them.

**Optional**

16. Monitoring: `METRICS_API_KEY`, `SENTRY_DSN` and `NEXT_PUBLIC_SENTRY_DSN` (needs a build), an uptime check on `/api/health`. The workflow `Performance Monitor` is still disabled.
17. Sign-in with GitHub or Google: create the OAuth apps and set their IDs and secrets.
18. S3-compatible storage: `STORAGE_DRIVER=s3` and the `S3_*` variables.
19. `NEWSLETTER_PROVIDER=buttondown` keeps a copy of the subscribers there. Its API could not be reached from here, so subscribe one test address and check that it appears.
20. Selling plugins: first with test keys. Create two endpoints in Stripe for `/api/webhooks/stripe` with the events in `docs/OPERATIONS.md`, put both secrets into `STRIPE_WEBHOOK_SECRET`, and remove the endpoint `/api/billing/webhook`. Rows in `Payout` that the old code marked as paid were never paid.
21. A later release can drop the tables that nothing uses any more (list in `docs/ARCHITECTURE.md`). That step is not prepared, on purpose: do it when going back to the old version is no longer needed.
22. Publish the SDK (`pnpm sdk:publish`) when you want others to use it.

## Later

Optional ideas that are deliberately not built.
- Redirects from the old addresses of imported posts, and versions of translations
- Export and deletion by address for commenters without an account; today an administrator does it in the comments console.
- An email to the author when a review is decided. Today the dashboard and the post say so.
- Rendering long articles in a worker thread, instead of a limit on what they may cost.
- An installed app that starts in the language its reader uses.
- Search in the comments console with an index: with 100,000 comments it takes about three seconds.
- WebSocket or SSE presence instead of a request every 15 seconds.
- Buying plugins by subscription, and settling refunds with authors who have the money already.
