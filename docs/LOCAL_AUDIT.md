# 42Timer local security and reliability audit

Reviewed the working tree based on `0cab5f3`. Testing uses a dedicated loopback MariaDB schema and synthetic accounts. Production, its data, CI jobs and releases are outside this audit.

## Findings

| Severity | Status | Files | Finding and impact |
| --- | --- | --- | --- |
| Critical | No confirmed finding | Reviewed API, database and deployment code | The audit verified selected authorization, isolation and release checks. |
| High | Fixed locally | `public/sw.js`, `next.config.mjs` | The service worker cached authenticated HTML and could serve it while offline in the same browser profile. The SSR dashboard contains attendance data and a webhook credential. The worker now caches only public assets, removes legacy 42Timer caches on activation and serves a generic offline response. API responses explicitly prohibit storage. |
| High | Fixed locally | `package.json`, `package-lock.json` | npm reported high-severity advisories for Next.js's nested PostCSS 8.4.31 and a moderate inherited finding for Next.js. The override resolves the dependency to the existing patched PostCSS 8.5.35. Runtime reachability was unverified. The package gate and standalone build remain in place. |
| Medium | Fixed locally | `src/lib/http/jsonBody.ts`, settings, adjustment, session and webhook routes | A JSON type assertion allowed null, arrays, malformed or oversized data to reach application logic, and several inputs could turn a client error into a 500. Bodies now have a 64 KiB application limit and object shape checks. Key session, note, settings and adjustment fields are validated server-side. |
| Medium | Fixed locally | `src/lib/db/sessions.ts`, `src/lib/db/queries.ts`, `src/lib/utils/time.ts` | Future manual sessions could delay the next live start or cause the dashboard to present the wrong state. The server validates offset-qualified timestamps and rejects future manual timestamps and ordinary edits that reopen closed sessions. Undo excludes future clock-out timestamps. Manual time entry now rejects nonexistent campus wall times. |
| Medium | Fixed locally | `src/components/AuraDashboard.tsx`, `src/components/HeroAuraCard.tsx`, `src/components/TopHeader.tsx` | Out-of-order dashboard responses could overwrite a newer month or timer state. The client drops stale results, refreshes on window focus and at a campus day change, and gives explicit feedback when a network failure leaves a write's outcome uncertain. A second touch cancels the hold. WebKit blurred an already focused button as part of its default mouse action, which cancelled a valid hold. The control now manages pointer focus explicitly. The Undo timeout is cleaned up, and the header starts from the same timestamp as the dashboard. |
| Medium | Fixed locally | `scripts/package-release.sh`, `scripts/zone-deploy.sh` | The package's env-file check used an early-exit pipeline that could fail open with `pipefail`. It now tests the first matching path directly and propagates search errors. Zone now rechecks `main` after migrations and before switching the release, reducing the window in which a superseded release can be selected. |
| Low | Fixed locally | `src/app/api/auth/42/callback/route.ts`, `src/lib/auth/jwt.ts`, `src/components/LoginScreen.tsx`, `next.config.mjs` | A valid callback consumed OAuth state only on success, and provider requests had no explicit redirect policy or deadline. The callback consumes state before exchange, refuses upstream redirects and bounds both requests. JWT verification requires the claims already issued by the app. Error notices use an allowlist and the login emblem uses stable coordinates across runtimes. Headers add frame, base URL and object restrictions along with MIME and referrer controls. |
| Low | Fixed locally | `src/lib/db/pool.ts`, `src/lib/db/queries.ts` | The pool's wait queue was unbounded, and dashboards performed an upsert on every read. The queue is bounded, and missing settings retain the existing recovery path while normal reads avoid writes. |
| Informational | Verified | `src/lib/auth/`, `src/middleware.ts`, `src/lib/db/`, `migrations/`, `.github/workflows/deploy.yml` | Cookie attributes and signed session validation, 42 state rejection, production demo-route absence, CSRF Origin enforcement, ownership filters, prepared statements, user row locking, the unique open-session constraint, exact-SHA immutable release checks, and checksum verification were reviewed. Synthetic CI passwords and `.env.example` are intentionally public fixtures. |

PostCSS references include the [file disclosure advisory](https://github.com/advisories/GHSA-fxqj-rqcc-2cmp) and [CSS serialization advisory](https://github.com/advisories/GHSA-qx2v-qp2m-jg93). The build stays on the [patched Next.js 15.5 line](https://nextjs.org/blog/december-2026-security-release).

## Residual risks and decisions

- **High, hosting limitation.** The Zone Unix account grants the executing process the account's file privileges. Immutable releases, verified assets and mode-600 files complement process isolation. The owner accepts the shared Unix account. The attendance hardening pass keeps that hosting arrangement.
- **Medium, replay and cross-device intent.** Webhook bearer tokens have no per-event nonce or expiry and their validity crosses state transitions until rotation. The DB serializes actions and enforces one open session, but a delayed clock-out or Undo can apply to the latest session after another client has changed it. Durable idempotency keys or expected session versions and a signed webhook protocol require a coordinated client and API change, particularly for existing Shortcuts.
- **Medium, abuse and session revocation.** There is no distributed rate limit for OAuth, webhook or mutation traffic. The pool and request bounds reduce local resource pressure. Gateway or shared-store limits require deployment decisions and load data. Logout clears the local cookie; a copied session token remains valid through its expiration unless the signing secret is rotated. Per-session revocation needs server-side state.
- **Medium, operational recovery.** MariaDB DDL may commit partially. The ledger and checksum detect drift, but app rollback cannot reverse a migration. Keep future migrations additive across retained versions and rehearse recovery before schema changes. A stopped PM2 process also requires operator recovery because the deployer expects a running process.
- **Low, time and consistency.** Repeated wall-clock times at a DST fallback still need an explicit product choice when entering manual history. Dashboard totals and latest state are read in separate statements, so a write between them can produce a transient mismatch. Legacy future sessions, if any exist, need explicit data review. The audit does not inspect production records.
- **Low, supply chain and policy.** Workflows use version tags and CI image tags, which can move. Pinning verified revisions and defining a review policy is a separate maintenance change. The CSP is intentionally limited to compatible directives. A nonce-based script policy and explicit trusted-proxy policies need browser and deployment validation.
- **Informational, approval boundary.** No schema migration changes are proposed. Applying local deployment-script fixes to Zone, reviewing live proxy behavior and publishing any changes require a separate approval.

## Validation

- `npm audit` reported zero known advisories after the lockfile change. A clean installation resolved Next.js and the CSS toolchain to PostCSS 8.5.35.
- Lint, TypeScript, nine unit tests, two applications of the schema migration and the MariaDB integration suite passed against an isolated local schema. Tests covered concurrent clock-in, one open session, user isolation, breaks, Undo, manual edits and Dubai month boundaries.
- Local browser tests passed on Chromium and WebKit at 1280×720, 1366×768, 1440×900 and 1920×1080, including a six-week calendar. They covered hold cancellation, visibility change, blur, keyboard, network and API failures, pending actions and break state. Chromium also passed emulated touch and multi-touch and an actual offline service-worker check. Native Safari and a physical iPhone remain untested.
- The production build, local release archive checksum and packaged HTTP tests passed. The package test covered cookie flags, OAuth state rejection and consumption, authenticated ownership checks, demo route absence, CSRF, webhook authentication, payload limits and no-store headers. A separate packaging check rejected a synthetic env file.
- The simulated Zone run verified archive checksums, successful switching, retention, failed-readiness rollback, recovery after interruption and refusal to activate a release superseded during migration. The fixture mocked GitHub and PM2 while using local MariaDB. Live Zone and a real OAuth provider sign-in were outside this audit.

## Attendance hardening follow-up

This follow-up uses the same local-only boundary. It adds no schema migration and leaves stored sessions intact.

| Confirmed issue | Root cause and effect | Change |
| --- | --- | --- |
| Undo could include time spent on break | Clock Out during a break closed the marker while retaining the earlier elapsed endpoint. Undo always reopened it as active, and an older break could also fail the Undo window before the user clicked. | Browser Clock Out issues a short-lived, account-bound receipt for the exact resulting state. Undo validates it under the user lock. It restores a break with its original endpoint and trigger, or reopens an active interval. |
| Stale browser actions could change a newer session | Timer commands selected the latest row without checking whether it was the row and state shown to the user. | Clock In, Step Out, Resume and Clock Out carry the expected session version and compare it under the existing MariaDB user-row lock. A stale command returns 409. Undo additionally validates its receipt against the latest persisted state. |
| Aggregate totals could disagree with the current session | Independent reads observed different commits. Browser ticks also added elapsed time to rounded totals, including briefly across date boundaries. | Calendar slices, current state, reception adjustment and totals use one repeatable-read DB snapshot and one server timestamp. The calendar label and data stay on the same fetched month. The dial still ticks locally. Totals are refreshed from the server on focus, reconnection, campus-day rollover and every 30 seconds while active and visible. |
| Legacy overlaps could count the same time twice | Daily, monthly and reception totals previously summed overlapping rows directly. | Totals measure the union of UTC intervals within the campus day or month. Milliseconds are added before rounding. Original rows and notes remain available for inspection. |
| A note-only edit could merge historical rows | The edit path recalculated overlaps even when the time fields were absent. | Note-only edits update only the selected row and preserve its endpoints and status. Manual interval merges still run in one transaction. |
| An interrupted response invited conflicting retries | The prior client resumed controls after a failed resync. | The browser blocks timer actions until it successfully reads the authoritative state. It offers Retry sync and also retries the read after reconnection or focus. |

The existing monthly target, safe buffer, stored reception delta and half-open interval boundaries are preserved. The displayed day and month totals are rounded independently from milliseconds. Open segments count through the server snapshot. Undo of an ordinary Clock Out retains continuous time, while Undo of a Clock Out on break restores the break without logging the gap.

### Follow-up limits

- Shortcuts retain the existing bearer-token and action format. Repeats in the same state remain harmless. A delayed legacy event that crosses a later state transition cannot be identified reliably without a coordinated webhook protocol change.
- The browser precondition prevents a stale request from targeting a newer interval. An exact repetition of the same row state after Undo can still reproduce the same version. A durable monotonic transition version and exactly-once delivery would require a separately approved schema and client change.
- Browser clients with an older dashboard must reload after a future release to send the current session version. No Shortcut update is required. Manual time edits still use the existing last-write behavior on the same row. The legacy precedence between a break marker and a subsequently added manual entry remains unchanged until the desired behavior is agreed.
- Existing imported future or overlapping rows require separate review if their original values need correction. This pass changes aggregate reads and preserves the raw history. Repeated wall times during a DST fallback remain an explicit product decision.
- Process restart and DB unavailability are exercised with local packaged instances. Physical phone lock and an actual Zone release are outside this local pass.

### Follow-up validation

- Lint, TypeScript, all nine unit tests and the MariaDB integration suite passed against the dedicated local `42timer_attendance_test` schema.
- MariaDB fixtures verified two paid breaks with excluded gaps, millisecond aggregation, Dubai midnight and year-end, union totals without changing history, note-only edits, reception adjustments, user isolation, concurrent commands, stale session IDs, Undo from a break and transaction rollback after a failed manual merge.
- The production build, archive checksum and packaged HTTP suite passed. Packaged scenarios exercised repeated webhooks, stale browser requests, account-bound Undo, process replacement during a running session, startup with an unreachable local database and recovery with the original active row still present.
- Chromium dropped a Clock In response after MariaDB committed, then failed the reconciliation GET. The timer blocked a second mutation. Retry sync restored the same active row, which persisted after closing and reopening the tab. The local browser test server was stopped afterward.

## Modified files

- `docs/LOCAL_AUDIT.md`
- `src/lib/db/sessionState.ts`
- `src/lib/http/jsonBody.ts`
- `tests/unit/json-body.test.ts`
- `tests/unit/service-worker.test.ts`
- `next.config.mjs`
- `package-lock.json`
- `package.json`
- `public/sw.js`
- `scripts/package-release.sh`
- `scripts/zone-deploy.sh`
- `src/app/api/adjustments/route.ts`
- `src/app/api/auth/42/callback/route.ts`
- `src/app/api/sessions/[id]/route.ts`
- `src/app/api/sessions/break/route.ts`
- `src/app/api/sessions/clock-in/route.ts`
- `src/app/api/sessions/clock-out/route.ts`
- `src/app/api/sessions/manual/route.ts`
- `src/app/api/sessions/undo/route.ts`
- `src/app/api/settings/route.ts`
- `src/app/api/webhook/[action]/route.ts`
- `src/components/AuraDashboard.tsx`
- `src/components/HeroAuraCard.tsx`
- `src/components/LoginScreen.tsx`
- `src/components/TopHeader.tsx`
- `src/components/UndoToast.tsx`
- `src/lib/auth/jwt.ts`
- `src/lib/db/pool.ts`
- `src/lib/db/queries.ts`
- `src/lib/db/sessions.ts`
- `src/lib/utils/time.ts`
- `src/types/index.ts`
- `tests/integration/mariadb.test.ts`
- `tests/standalone/http.test.ts`
- `tests/unit/calendar.test.ts`
