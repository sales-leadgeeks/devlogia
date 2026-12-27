# Security

## Reporting a problem

Please report it privately: open the **Security** tab of the repository on GitHub and choose **Report a vulnerability**. Do not open a public issue, and do not publish details until there is a fix.

Say which route or file is affected, how to reproduce it, what somebody could do with it, and which commit you looked at. There is no bug bounty.

Fixes go into `main`. Older versions do not get any.

## How the site protects itself

### Accounts

- Nobody can register. Accounts come from invitations, whose links work once and end after a while. Signing in with GitHub or Google works only for addresses that have an account.
- Passwords have at least twelve characters, and common ones are refused. They are stored with bcrypt (cost 12).
- After five wrong passwords in a row an account pauses for a minute, then longer, up to half an hour. Each address also has a limit. The answer is the same for a wrong password, a paused account and one that does not exist.
- Two-factor sign-in with any authenticator app. A code works once. Accounts that use it cannot get around it with GitHub or Google.
- Sessions are rows in the database and last 30 days at most. Signing out everywhere, a new password, another role and a deactivation all count from the next request on.

### Permissions

One table in `src/lib/rbac.ts` decides, every API route goes through one wrapper, and a test calls every route without a session, with roles that may not, and with keys without the scope. See [Roles and permissions](docs/AUTHORIZATION.md).

### Input

- Every body, query and parameter is checked with a schema, and bodies have a size limit.
- Articles are untrusted, also in the console and in previews: a list says which elements and attributes survive, and JavaScript is removed. Code samples run in a frame of its own origin without network access.
- Uploads are recognized by their content, not their name. SVG and HTML are refused. Pictures are written again, which removes places and other hidden data.
- Addresses that people enter (webhook tester, imports) cannot lead into the internal network. The check is on the address that is really connected to, and again for every redirect (`src/lib/security/outbound-url.ts`).
- Writes with a session from other websites are refused by their `Origin`.

### Headers

`src/lib/security/headers.ts` has all of them. In the console and in previews, only scripts with the nonce of that response run. Public pages are kept for many readers, so they allow inline script elements, but no event handlers and no `eval`; what protects them is the treatment of articles above. `CSP_REPORT_URI` collects violations.

### API keys

Shown once and stored as a hash. A key never reaches further than the account that made it, stops with it, and ends after a year at most unless the owner decides otherwise. Administrators see all keys and can revoke them, but not read them. Keys in environment variables belong to no account and can only read.

### Abuse

Each kind of request has a limit per address or account. With several processes this needs Redis. `TRUSTED_PROXY_HOPS` must be the number of proxies in front of the site, or people can invent their address. Without Redis or when it fails, each process counts for itself.

### Data

- Two-factor secrets, emails that wait, and the first words of AI requests are encrypted with `DATA_ENCRYPTION_KEY`. Backups contain them only in this form.
- Logs contain no passwords, keys, cookies, email addresses or texts. Error reports to Sentry are cleaned the same way.
- Visits are counted without cookies. The address is never stored.
- People can download their data and delete their account. How long things are kept is in the settings. See [Personal data](docs/OPERATIONS.md#personal-data).

### Payments (beta)

Card data never touches the site: people pay on a page of Stripe. Prices come from the database, and an order counts as paid only after a signed message from Stripe.

### Audit log

Sign-ins, changes of accounts, content, settings, keys and payments are recorded with the person and the time. No route changes or deletes entries. They are kept forever unless the settings say otherwise.

### Packages and code

Versions are locked. CI looks for known problems in packages, for secrets in new commits, and runs CodeQL. Actions are pinned to commits.

## What to know as an operator

- Beta modules are off in production. Turn on only what you use.
- Take the example accounts out of any site that others can reach: `pnpm db:fresh` and `pnpm prisma:seed` are for your computer.
- Keep secrets in the settings of your host, never in files that are committed. [Rotating secrets](docs/ROTATION.md) says what happens when you change one.
- A public site has to be on HTTPS. The session cookie is only marked secure when `NEXTAUTH_URL` starts with `https://`.

## When something happened

1. **Stop it.** Deactivate the account or revoke the key; both count at once. `MAINTENANCE_MODE=true` closes the public site. To end every session, change `NEXTAUTH_SECRET`; read [what else that does](docs/ROTATION.md) first.
2. **Keep the traces.** Copy the audit log and the logs before their time ends. The request ID connects them.
3. **Change every secret** that could have been seen.
4. **Find out what was read or changed.** Versions of articles can be restored, everything else is in the [backup](docs/BACKUP_RESTORE.md).
5. **Tell the people it concerns.** The law may give you a deadline.
