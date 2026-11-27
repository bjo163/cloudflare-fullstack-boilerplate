# Database migration and recovery policy

This repository uses Cloudflare D1 with Drizzle migrations in `src/server/db/migrations/`.

## Before a production migration

1. Merge only a commit whose required Quality Gate has passed.
2. Confirm the production D1 database is using the current D1 storage backend. Run `bunx wrangler d1 info cf-boilerplate-db`; Time Travel is available when the database reports `version: production`.
3. Capture the current point-in-time bookmark and attach it to the release record:

   ```bash
   bunx wrangler d1 time-travel info cf-boilerplate-db --json
   ```

4. Review the exact pending migration list and SQL. Never apply a destructive migration automatically.
5. Apply the additive migration, deploy the matching Worker revision, and run the production smoke checks.

Cloudflare D1 Time Travel is always on for supported databases. Its recovery window is 7 days on Workers Free and 30 days on Workers Paid; retention is plan-dependent. A bookmark is a point-in-time recovery reference, not a substitute for checking the database's backend/version and not an export that can be kept indefinitely. See the [D1 Time Travel documentation](https://developers.cloudflare.com/d1/reference/time-travel/) and [Wrangler D1 commands](https://developers.cloudflare.com/d1/wrangler-commands/).

## Migration design

Use expand/contract:

- **Expand:** add nullable/defaulted columns, new tables, and non-breaking indexes.
- **Deploy:** deploy code that can operate with the expanded schema.
- **Backfill:** migrate data in bounded, observable batches when required.
- **Enforce:** add constraints only after the data has been checked.
- **Contract:** remove obsolete columns or behavior in a later release after all deployed code no longer depends on them.

A migration must include a reviewable SQL file, a matching Drizzle journal entry and snapshot, a local D1 apply test, and a schema-drift check. Do not rewrite migrations already applied to shared environments.

## Recovery

A D1 Time Travel restore overwrites the database in place and cancels in-flight queries/transactions. It is a destructive operator action. Do not run restore automatically from CI and do not use it as the default response to a failed Worker deploy.

If a migration has applied and the Worker deploy then fails, prefer a forward-compatible code fix and roll-forward release. Restore only after an incident owner explicitly approves the data-loss window, records the target bookmark, communicates the expected impact, and plans reconciliation of writes made after the bookmark.

The production workflow records the current D1 bookmark in the GitHub Actions summary before applying migrations. It does not perform a restore.
