# Documentation

| Document | For |
| --- | --- |
| [Guide](ADMIN_GUIDE.md) | People who write, review and run a site |
| [Deployment](DEPLOYMENT.md) | Installing, updating and going back; Vercel, Docker, Node.js; beta modules |
| [Operations](OPERATIONS.md) | Health, jobs, logs, metrics and alerts, payments, incidents |
| [Backup and restore](BACKUP_RESTORE.md) | Before you need it |
| [Rotating secrets](ROTATION.md) | What happens when a key changes, and how to do it |
| [Sign-in problems](AUTH_TROUBLESHOOTING.md) | When people cannot sign in |
| [Architecture](ARCHITECTURE.md) | How it is built, and why |
| [Roles and permissions](AUTHORIZATION.md) | Who may do what |
| [API and SDK](SDK_GUIDE.md) | Programs that work with a site |
| [Security](../SECURITY.md) | Reporting a problem, and how the site protects itself |
| [Production readiness](PRODUCTION_READINESS.md) | What was done for the current release, with evidence, decisions and what is left to the owner |

`release-notes/` has the notes of old versions. `archive/` has plans, audits and status reports from their time. They are not maintained: file names, commands and numbers in them may be wrong today.

When code and documentation disagree, the code is right, and the documentation has a bug. Tests check the permission table, the environment variables, the API description, and all links.

## Pictures

`assets/preview/` is used by the main README. The pictures show the example content of `pnpm db:fresh` without its cover photos, at 1440 × 900 and 390 × 844 points with double density.
