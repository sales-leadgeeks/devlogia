# Devlogia

An open-source CMS for technical blogs, built with Next.js and MySQL. Writers work in Markdown, editors review, and readers get a fast site with search, comments, a newsletter and translations. You run it yourself.

![The front page](docs/assets/preview/landing.png)

| The editor | The dashboard |
| --- | --- |
| [![Editor](docs/assets/preview/editor.png)](docs/assets/preview/editor.png) | [![Dashboard](docs/assets/preview/admin-dashboard.png)](docs/assets/preview/admin-dashboard.png) |
| **The journal** | **On a phone** |
| [![Journal](docs/assets/preview/blog.png)](docs/assets/preview/blog.png) | [![Journal on a phone](docs/assets/preview/blog-mobile.png)](docs/assets/preview/blog-mobile.png) |

## What it does

- **Writing.** Markdown with components, a preview that shows what readers will see, versions you can go back to, a media library, and series. Unsaved work survives a crash and a lost connection.
- **Working together.** Drafts, reviews, schedules, and five roles with [clear permissions](docs/AUTHORIZATION.md). Two people cannot overwrite each other.
- **Reading.** Search that forgives typing errors, topics, series, an archive, moderated comments, reactions, a reading list that works offline, and articles read aloud by the browser. English and Indonesian.
- **Reaching readers.** A newsletter with confirmed subscriptions, feeds, a sitemap, structured data and preview images.
- **Knowing what is read.** Visits counted by the site itself, without cookies and without storing who somebody is.
- **AI, if you want it.** Drafts, better sentences, titles and translations from a provider of your choice, with a limit per person. Nothing changes until somebody accepts it.
- **Moving in and out.** Imports from WordPress, Ghost and Markdown, and an export of everything.
- **An API** with [keys and scopes](docs/SDK_GUIDE.md), signed webhooks, and a TypeScript SDK.

Five modules are beta and off in production until you turn them on: workspaces, a plugin catalogue, selling plugins with Stripe, federation with other sites, and a developer portal. See [Beta modules](docs/DEPLOYMENT.md#beta-platform-modules).

## Try it

With Docker, the whole site:

```bash
cp .env.production.example .env   # fill in what it asks for
docker compose --profile app up --detach --build
```

[Deployment](docs/DEPLOYMENT.md#docker) has the details, and how to create the first account.

For development you need Node.js 22 or 24 and pnpm 9 (`corepack enable` picks the right version):

```bash
pnpm install
cp .env.example .env
pnpm db:up             # MySQL 8 in Docker
pnpm db:fresh          # a new database with example content; prints its DATABASE_URL for .env
pnpm dev               # http://localhost:3001
```

Without Docker, SQLite is enough to work on most things:

```bash
# in .env: DATABASE_URL="file:./dev.db"
pnpm db:local          # create and fill prisma/sqlite/dev.db
pnpm dev:local
```

SQLite has no full-text search, compares text case-sensitively, and never runs the migrations. MySQL is what counts. `pnpm install` and `pnpm test` switch the Prisma client back to MySQL, so run `pnpm db:local` again after them.

The example accounts are `owner@devlogia.test`, `admin@…`, `editor@…`, `writer@…`, `tenantadmin@…` and `viewer@…`. Their passwords are the name before the @ and `123`, for example `owner123`. They are for your computer only.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` / `pnpm build` / `pnpm start` | Development server, production build, production server on port 3001 |
| `pnpm lint`, `pnpm typecheck` | ESLint without warnings, TypeScript |
| `pnpm test`, `pnpm test:unit`, `pnpm test:integration` | Vitest. The integration tests create a database of their own |
| `pnpm test:e2e` | Playwright. Starts the site by itself; needs a database with example content |
| `pnpm test:e2e:full` | The same with a new database |
| `pnpm db:fresh`, `pnpm db:seed:large` | A new local database, and 10,000 articles to find slow queries |
| `pnpm db:backup`, `pnpm db:restore` | See [Backup and restore](docs/BACKUP_RESTORE.md) |
| `pnpm openapi:generate` | Write the API description again after changing a route |
| `pnpm env:check` | Compare the environment templates with the code |
| `pnpm jobs:run` | Start the jobs that are due on a running site |
| `pnpm load:test` | A short load test of a local production build |
| `node scripts/docker/smoke-test.mjs --build` | Build the Docker image and use it like its first owner |

## Where things are

```text
src/app/          Pages and API routes. (console) needs a session, [lang] is public
src/components/   What pages are made of
src/lib/          Everything that is not a page: content, accounts, email, search, AI, jobs
src/i18n/         Languages
prisma/           Database schema and migrations
packages/sdk/     TypeScript SDK
tests/            Integration tests on a real MySQL, and browser tests
docs/             Guides, see docs/README.md
```

## Documentation

- [Guide for writers, editors and administrators](docs/ADMIN_GUIDE.md)
- [Deployment](docs/DEPLOYMENT.md), [operations](docs/OPERATIONS.md), [backup and restore](docs/BACKUP_RESTORE.md)
- [Architecture](docs/ARCHITECTURE.md), [roles and permissions](docs/AUTHORIZATION.md), [security](SECURITY.md)
- [API and SDK](docs/SDK_GUIDE.md). A running site has its API description at `/api-docs`
- [Contributing](CONTRIBUTING.md), [changelog](CHANGELOG.md)

## License

[MIT](LICENSE) © 2025–2026 Devlogia contributors
