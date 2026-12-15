# 42Timer development and deployment

## Work locally

1. Install Node.js 24 and start a local PostgreSQL instance with the `btree_gist` and `pgcrypto` extensions available.
2. Copy `.env.example` to `.env.local` and set `DATABASE_URL` for your local database. Keep `DEV_DEMO_LOGIN=true` to develop without 42 Intra credentials.
3. Run `npm ci` and `npm run dev`. Open `http://localhost:3000`.

## Publish a build

Push your changes to `main`. GitHub Actions installs dependencies, runs lint, builds the app, and publishes a release tagged `zone-<git-sha>` after a successful build. Check the [Actions tab](https://github.com/minador3/42Timer/actions) for the result.

The hosting owner applies the published release. A successful build does not immediately update the [public site](https://42timer.pagik.eu). Developers only need access to the GitHub repository.

Keep real credentials, local environment files, and database dumps out of commits, Actions logs, and release assets.

## Production migration

1. Share a complete PostgreSQL dump with the hosting owner through a private channel. Include the schema and data.
2. Keep the existing production site and its 42 Intra callback active while the hosting owner restores and verifies the dump.
3. Add `https://42timer.pagik.eu/api/auth/42/callback` as an allowed redirect URI once the new database is ready for testing. If the OAuth application allows only one URI, coordinate the change with the cutover.
4. Before directing users to the new site, verify 42 Intra sign-in against the restored database. If the old site continues accepting writes after the first dump, coordinate a final backup and restore so those changes move too.
