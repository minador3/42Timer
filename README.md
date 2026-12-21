# 42Timer

42Timer tracks campus time and the 100-hour monthly visa quota for 42 students. The original Next.js app includes clock-in, breaks and undo, a timezone-aware calendar, manual sessions, reception synchronization, a safe-buffer target, a PWA, and Wi-Fi or geofence automation through iPhone Shortcuts.

## Local development

Use Node.js 24 and MariaDB 11.4. Create an empty local database and grant a local user privileges on that database.

```bash
cp .env.example .env.local
npm ci
npm run db:migrate
npm run dev
```

Set the local MariaDB connection string in `.env.local` before migrating. Open `http://localhost:3000`. Set `DEV_DEMO_LOGIN=true` to use the demo during development. For real sign-in, configure your local OAuth app with `http://localhost:3000/api/auth/42/callback`.

- UI and PWA behavior live in `src/components`, `src/app` and `public`.
- API routes live in `src/app/api`, with session and calendar logic in `src/lib/db`.
- Run `npm run lint`, `npm run typecheck` and `npm test` before opening a pull request.
- Point `DATABASE_URL` at a dedicated database whose name ends in `_test`, then run `npm run db:migrate` and `npm run test:db` for database integration tests.

## iPhone Shortcuts

Open Settings and copy the webhook URLs and Bearer authorization header. Set Wi-Fi join or geofence arrival to send a POST to the Arrive URL, and Wi-Fi disconnect or geofence departure to send a POST to the Leave URL. A separate shortcut can send a POST to Break. Add 42Timer to your Home Screen to install the PWA.

Both developers work in [minador3/42Timer](https://github.com/minador3/42Timer). The repository handles CI and release publication, and Zone handles production deployment. See [development and deployment](docs/DEVELOPER_DEPLOYMENT.md) for the migration and cutover runbook.
