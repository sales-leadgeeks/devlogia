# Backup and restore

A site consists of three things, and a backup needs all of them:

| What | How | Without it |
| --- | --- | --- |
| The database | Snapshots of your provider, and `pnpm db:backup` | Everything is gone |
| Uploads | Versioning or snapshots of the bucket. With `STORAGE_DRIVER=local`: a copy of `LOCAL_UPLOAD_DIR`, or the volume `uploads` | Articles without pictures |
| `NEXTAUTH_SECRET` and `DATA_ENCRYPTION_KEY` | A password manager, apart from the backups | Everybody signs in again. Two-factor sign-in has to be set up again, and stored emails and AI excerpts stay unreadable |

Use the snapshots of a managed database with point-in-time recovery, kept for at least 14 days. The dumps below are for the moment before an update, for moving to another server, and for small installations.

## Backing up

```bash
DATABASE_URL=mysql://… pnpm db:backup --out backups/production
```

It needs `mysqldump` of MySQL 8. When the database runs in Docker, let the tools inside the container do it:

```bash
pnpm db:backup --container devlogia-mysql-1
```

The dump is one consistent state and does not lock anybody out. The file gets its name only when the dump is complete, and the command fails otherwise. It contains personal data: encrypt it, and delete it when it is no longer needed. Copies outlive the deletion of an account, so do not keep them longer than your privacy page says.

A backup every night, for example with cron:

```
15 2 * * * cd /srv/devlogia && pnpm db:backup --out /var/backups/devlogia && find /var/backups/devlogia -name '*.sql.gz' -mtime +14 -delete
```

## Restoring

Always into a new, empty database. The command refuses one that has tables: newer tables would stay and break the next migration, and the old data may still be needed to find out what happened.

1. Send visitors to the maintenance page: `MAINTENANCE_MODE=true`. `/api/ready` answers 503 then.
2. Create an empty database, for example `CREATE DATABASE devlogia_restored`.
3. Restore, and apply the migrations that are newer than the backup:

   ```bash
   export DATABASE_URL=mysql://…/devlogia_restored
   pnpm db:restore --file backups/production/devlogia-backup-….sql.gz
   pnpm prisma migrate deploy
   ```

4. Point `DATABASE_URL` of the site to the new database. Restore the uploads of the same day, if they are lost as well.
5. Emails and webhooks that waited when the backup was made would go out a second time. If the old site had sent them, stop them before the start:

   ```sql
   UPDATE EmailMessage SET status = 'DEAD' WHERE status = 'PENDING';
   UPDATE WebhookDelivery SET status = 'DEAD' WHERE status = 'PENDING';
   UPDATE OutboxEvent SET status = 'PROCESSED' WHERE status = 'PENDING';
   UPDATE Announcement SET canceledAt = NOW(3) WHERE sentAt IS NULL AND canceledAt IS NULL;
   ```

6. Start the site with `MAINTENANCE_MODE=false`. `/api/ready` answers 200. Pages may show the state from before for up to five minutes.
7. Sign in, open an article with pictures, and look at **System** in the console.
8. People who deleted their account after the backup are back. Delete them again, using the audit log of the old database (`user:delete`).

## Is it any good?

`pnpm db:backup:test` goes through all of it with two databases of its own on a local server: it fills one, backs it up, restores into the other, and compares the columns and the content of every table. It also checks that half a file, a wrong password and a database with tables are refused. CI runs it for every change.

Try a real backup twice a year: restore it into a new database on another computer, start the site there, and note how long it took.
