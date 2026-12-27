# Rotating secrets

Change a secret when somebody leaves who knew it, when it may have been seen, and otherwise about once a year. Set the new value, start the site again (on Vercel: deploy again), check, and only then remove the old value at the provider.

| Secret | What a new value does |
| --- | --- |
| `NEXTAUTH_SECRET` / `AUTH_SECRET` | Everybody has to sign in again. Preview links stop working, and so do links in emails that were sent before: confirming and ending a newsletter subscription. **Without `DATA_ENCRYPTION_KEY`, two-factor secrets and waiting emails become unreadable**, see below |
| `DATA_ENCRYPTION_KEY` | Nothing, if you keep the old one behind it, see below |
| `CRON_SECRET` | Jobs stop until the scheduler has the new value too |
| `METRICS_API_KEY` | The same for monitoring |
| `WEBHOOK_SIGNING_KEY` | Only the webhook tester of the developer portal uses it |
| `GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_SECRET` | Create the new one first, switch, sign in once, then remove the old one. Sessions stay |
| Password in `REDIS_URL` | Create a second user in Redis first, switch, then remove the old one. In between, limits start again |
| `FEDERATION_API_KEY` | Articles are not sent to the index until it knows the new value. The next run catches up |
| `DEVLOGIA_API_KEYS`, `API_KEYS`, `DEVLOGIA_SDK_TOKEN` | Programs that use the old value get 401. Put the new key next to the old one, change the programs, then remove the old one |
| `WEBHOOKS_SIGNING_SECRET` | Receivers refuse webhooks until they know the new value. Failed ones are repeated for about a day, and can be sent again under **Webhooks** |
| `DATABASE_URL` | Create a second user in MySQL first, switch, then remove the old one |
| `SUPABASE_SECRET_KEY`, `S3_*` | Create the new key first, switch, upload a picture, then remove the old one |
| `RESEND_API_KEY`, AI and news keys | The same. Emails that failed in between are tried again |
| `STRIPE_SECRET_KEY` | The same |
| `STRIPE_WEBHOOK_SECRET` | May hold several values, separated by commas. Put the new one in front, and remove the old one after a day |
| API keys of the site | **API keys** → replace. The old one works for another 24 hours |
| `SENTRY_DSN`, `LOGTAIL_TOKEN` | Nothing else. `NEXT_PUBLIC_SENTRY_DSN` is part of the build, so build again |

Generate values with `openssl rand -base64 32`, and passwords for the database with `openssl rand -hex 32`, because they become part of an address.

## The encryption key

`DATA_ENCRYPTION_KEY` takes one or more keys, separated by commas. The first encrypts, all of them decrypt. To change it:

1. Put the new key in front: `DATA_ENCRYPTION_KEY="<new>,<old>"`.
2. Leave the old one as long as something was encrypted with it. Emails and AI excerpts are gone after the times in the settings. Two-factor secrets stay until somebody sets up two-factor sign-in again.

If it is not set, the site derives a key from `NEXTAUTH_SECRET`. Set `DATA_ENCRYPTION_KEY` **before** you change `NEXTAUTH_SECRET` for the first time. That is not enough for what already exists: it was encrypted with the derived key. After the change, people with two-factor sign-in need a recovery code, or the owner resets it under **Users**.

`AUDIT_ENCRYPTION_KEY` is the former name and still works.
