# 42Timer development and deployment

## GitHub workflow

Push a feature branch to the canonical repository and open a PR into `main`. Monitor lint, type checks, unit tests, MariaDB migrations, database tests, the Next.js build and standalone HTTP tests in [GitHub Actions](https://github.com/minador3/42Timer/actions). A successful main build packages the exact source SHA into `zone-<sha>` with a SHA-256 checksum. Developers use their own local database and OAuth configuration.

A repository administrator enables **Settings → General → Releases → Enable release immutability** before merging the migration. The workflow uploads assets to a draft and publishes it. Zone only accepts an immutable release whose tag resolves to the current main SHA. Verify deployment by comparing the workflow SHA with the `release` in [production readiness](https://42timer.pagik.eu/api/ready).

## MariaDB schema and data

`migrations/001_initial.sql` defines InnoDB tables for campuses, users, user settings, sessions and reception adjustments. `schema_migrations` records applied versions and checksums. Apply with `npm run db:migrate`, or from the packaged release with `node --env-file=/absolute/path/to/production.env scripts/migrate.mjs`. The advisory lock serializes runners. MariaDB DDL can autocommit, so a failed migration can leave partial DDL and a pending ledger entry. Design each migration to resume safely after an interruption. Review pending entries and live schema before retrying.

Add migrations with a new sequential filename and update the readiness minimum when an application requires the new schema. Keep previously applied files byte-for-byte unchanged. Use additive changes across releases so the previous app can still run after a failed deployment. A schema backout or restore is a separate operator decision.

The app stores UTC timestamps as `DATETIME(3)` and uses IANA campus timezones in Node to split sessions at local midnight, including during DST and at month end. Each session writer locks the owning `users` row before checking overlaps. The indexed generated column guarantees at most one open session for a user. Manual writes merge overlapping closed intervals. Imports also need interval validation before inserting historical rows.

Use a fresh target schema. The active FastAPI schema has different `users` and `sessions` tables. Take a consistent backup of each live source, restore it into an isolated source database, and reconcile sources by 42 Intra ID before the final import. For the original PostgreSQL app, preserve user IDs, settings including webhook tokens, UTC session endpoints and statuses, and reception adjustments. For an isolated import, run the exporter with PostgreSQL credentials in a private service configuration. Keep the snapshot on an operator-controlled host and use a separate MariaDB target with no application connected.

```bash
umask 077
PGSERVICE=timer_source psql -X -qAt -v ON_ERROR_STOP=1 -f scripts/export-postgres.sql > snapshot.json
node --env-file=/path/to/isolated-target.env scripts/import-postgres.mjs snapshot.json
node --env-file=/path/to/isolated-target.env scripts/import-postgres.mjs snapshot.json --apply
```

The importer validates intervals and requires a freshly migrated target. The first run exercises inserts and rolls back. The second commits once verified. Record counts without sharing the snapshot. For FastAPI, map `users.intra_id` and `username` to user identity, `started_at` and `ended_at` to session endpoints after confirming the source timezone, and recognized `source` values to the session trigger. Preserve FastAPI monthly goals and theme in the backup until their mapping is agreed. A target default goal and a monthly reception adjustment represent different values. Start users with fresh OAuth sessions.

For each source, compare user and session totals, identify duplicate or conflicting sessions for review, and validate UTC month-boundary samples. Reject invalid ranges, overlapping rows, multiple open sessions, and unmatched users. Repeat from a final consistent backup after pausing legacy writers at cutover. Keep the original databases and the application backups available until the replacement has been accepted.

## Zone setup

Use `~/apps/42timer` as the final production root with `releases/`, `shared/` and `scripts/`. Install `zone-start.sh` and `zone-deploy.sh` into `scripts/`. Set `shared/production.env` to mode `600` and restrict the shared directory to the operator. Stage and transfer this file on the server, verify mode `600`, and use these values.

- `DATABASE_URL` with the dedicated MariaDB schema and URL-encoded credentials. Enable `DATABASE_SSL=true` after verifying TLS and hostname validation against the Zone database.
- `FORTYTWO_CLIENT_ID` and `FORTYTWO_CLIENT_SECRET` from the 42 OAuth application.
- `FORTYTWO_REDIRECT_URI=https://42timer.pagik.eu/api/auth/42/callback` and `NEXT_PUBLIC_APP_URL=https://42timer.pagik.eu`.
- `SESSION_SECRET` generated on the server with `openssl rand -hex 32`.
- `DEV_DEMO_LOGIN=false`, `NODE_ENV=production`, `PORT=4242`, and `HOSTNAME` set to the account's Zone loopback address from `vs-loopback-ip -4`.

In the [42 Intra OAuth application portal](https://profile.intra.42.fr/oauth/applications), open the application corresponding to the production client ID and register the exact callback above. If there is only one redirect slot, update it during cutover. For isolated OAuth staging, use separate OAuth credentials and a redirect that resolves only on the test machine.

Verify that Zone can run the application and scheduled deployment under an account isolated from other sites on the server before enabling automatic execution of code from GitHub. Then create a system Crontab task through My Zone. Use a one-minute interval if offered, otherwise five minutes. Use an absolute shell and script path. Ensure the command's PATH includes the account's `node`, `pm2`, `jq`, and `vs-loopback-ip`, and redirect output to a restricted log under `shared/`. Verify shell execution and scheduling with a private staging probe before enabling production. The production script also requires `shared/deploy-enabled`.

The job uses `flock`, verifies the immutable tag and checksum, runs migrations before switching, and checks both loopback and public HTTPS liveness and readiness for the expected SHA. A failed restart or probe restores the previous release and marks the failed SHA. The current verified release and the two most recent other successful releases are retained. The deployer marks a release with `.deployed` only after health checks pass. `/api/health` checks liveness and `/api/ready` verifies database access and the required migration.

## Cutover and rollback

1. Confirm closed backups, data mapping, passing CI, local staging and the Zone Crontab probe. Test OAuth sign-in, calendar and Shortcuts in an isolated environment. Obtain approval for merging and switching production.
2. Merge the PR and verify the release's exact main SHA and immutable status. Download and verify its checksum into the first release directory. Confirm the database migration and validate the imported data.
3. Switch the 42 Intra callback during the agreed window. Disable the legacy FastAPI deployment schedule and any launcher capable of rebinding port 4242. Pause writes for the final backup and data import.
4. Move the previous contents of `~/apps/42timer` aside temporarily after checking which processes and schedules reference it. Install the verified Next.js release and shared configuration in `~/apps/42timer`. Point `current` at the verified release, stop the FastAPI PM2 process, and start the Next.js process with `pm2 start /absolute/path/to/scripts/zone-start.sh --name 42timer --interpreter /bin/bash`.
5. Check the public homepage, liveness, readiness SHA, 42 sign-in and test usage. Mark the initial healthy release with `touch ~/apps/42timer/current/.deployed` and save PM2 state. Create `shared/deploy-enabled`, run one scheduled check, and verify the next successful main push deploys automatically.
6. If the initial cutover fails, disable the new scheduled task, stop Next.js, restore the FastAPI callback and restart the preserved FastAPI process. Reconcile any writes since switchover before accepting new writes. For later Next.js releases, disable the job before a manual symlink rollback, point `current` to the last compatible SHA, restart PM2 and verify both endpoints before re-enabling. Restore database backups into a separate scratch schema for verification before considering any production restore.

## Final server cleanup

Obtain separate cleanup approval after production verification and an observed automatic deployment from `main`. Use the canonical repository `minador3/42Timer` and the production root `~/apps/42timer`.

1. Create a fresh private MariaDB dump with a consistent snapshot, restrictive permissions and restore verification in a separate scratch schema. Confirm required user, settings, session and adjustment data in the migrated MariaDB. Keep the database and verified backup.
2. Confirm the secure database and OAuth configuration resides in `~/apps/42timer/shared/production.env`, and verify the production callback. Verify PM2 runs the new process from the final path and port 4242 has only one listener.
3. Remove FastAPI and preview schedules and deployment automation after identifying their exact commands and paths in My Zone. Remove the stopped `42timer-api` PM2 process and obsolete preview processes, then save the PM2 process list.
4. Check the active release, rollback markers, and application dependencies. Delete `~/apps/42timer-api`, unused application-specific Python environments and deployment scripts, obsolete previews and unused releases. Remove the temporary staging root and any FastAPI executable fallback or obsolete application archive after checking the database backup is independent.
5. Confirm the live Next.js app and its two most recent prior successful releases are the only releases retained for rollback, or retain all successful releases if fewer than three exist. Recheck public HTTPS, readiness SHA, OAuth and the active PM2 process.
