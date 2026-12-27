# Contributing

Thank you for helping. Small pull requests with one purpose are the easiest to review. For something big, open an issue first.

## Start

You need Node.js 22 or 24, pnpm 9 (`corepack enable`) and Docker for MySQL. The [README](README.md#try-it) has the steps, also for working without Docker.

`pnpm db:fresh` makes a new database whenever you want a clean one. It never deletes anything, so coding agents may run it. Prisma does not let them run `pnpm db:reset` and `pnpm db:local`, which empty a database: a person has to do that.

## How things are done here

- **API routes** are made with `route()` from `src/lib/api/handler.ts`. Declare who may call it, its schemas and its limit there, not in the body. Then run `pnpm openapi:generate`; a test tells you if a route is neither described nor listed as internal.
- **Permissions** come from `src/lib/rbac.ts`. Never compare role names. See [Adding an action](docs/AUTHORIZATION.md#adding-an-action).
- **Content** changes only through `src/lib/cms`. That is where versions, the audit log, webhooks and conflicts are handled.
- **The database**: add a migration with `pnpm prisma migrate dev`, never change one that exists, and only add. Dropping or renaming takes two releases. `node scripts/database/verify-migrations.mjs` must pass.
- **Environment variables**: read them where they are used, add them to `src/lib/env.ts` if their value has a form, and explain them in the `.env` templates. `pnpm env:check` compares.
- **Text for readers** is in `src/i18n/messages`, in every language. The console is in English.
- **The interface** uses the components in `src/components/ui`. Look at your change at 390 and 1440 pixels, in light and dark, and once with the keyboard alone.
- Say in a comment why something is the way it is, not what the next line does.

## Before a pull request

```bash
pnpm lint
```

```bash
pnpm typecheck
```

```bash
pnpm test
```

```bash
pnpm build
```

```bash
pnpm test:e2e
```

- `pnpm test:unit` needs no database. `pnpm test:integration` creates one of its own on the MySQL server of your `.env`.
- `pnpm test:e2e` starts the site by itself. The database needs the example content.
- A fix comes with a test that fails without it.
- Changes of the interface come with pictures in the pull request.
- CI runs all of this on MySQL 8, and also checks packages, secrets, migrations, a backup, the Docker image and Lighthouse.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org), for example `fix(editor): keep the text when saving fails`.

Found a security problem? Do not open an issue, see [Security](SECURITY.md).
