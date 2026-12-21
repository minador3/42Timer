# 42Timer

**42Timer** is a personal and friend-shareable campus logtime and 100-hour monthly visa quota tracker built for **42 coding school** students (pre-seeded for **42 Abu Dhabi**). Engineered with Next.js 14 (App Router), PostgreSQL, 42 Intra OAuth 2.0, and iPhone Shortcuts webhook automation.

---

## Features

- **Diffused Aura Minimalism:** Mobile-first editorial UI (`460px` max width on desktop) with frosted-glass cards, live drifting aura orbs that shift with campus status (`Off Campus`, `Clocked In`, `Stepped Out / Break`, `100h Quota Reached`), radial dot-matrix dial, 50-bar vertical tick progress meter, Web Audio chimes, and a 6-second Undo toast after clock-out.
- **Database-Enforced Session Invariants:** PostgreSQL `btree_gist` exclusion constraints prevent overlapping intervals, enforce `clock_out_at > clock_in_at`, and guarantee at most one open session per user.
- **Accurate Multi-Midnight & Month-End Splitting:** Continuous sessions (including overnight and multi-day campus stays) are stored as single rows and dynamically sliced at `00:00` in the campus timezone (`Asia/Dubai` by default).
- **100h Visa Quota & Reception Sync:** Safe-buffer target (`102.0h` default), `Mon–Fri` vs `All 7 Days` daily pacing, and Reception Total reconciliation storing official delta adjustments.
- **iPhone Shortcuts, Geofence & Mac Agent Webhooks:** Bearer-authenticated endpoints (`/api/webhook/arrive`, `/api/webhook/break`, `/api/webhook/leave`) with idempotent arrival/departure handling and a built-in Wi-Fi/Geofence Simulator modal.
- **Zero-SQL-Setup Boot:** Automatically runs `src/lib/db/init.ts` via Next.js `instrumentation.ts` on startup to install `btree_gist`, create all tables/indexes/constraints, and seed **42 Abu Dhabi** (`intra_campus_id: 43`).

---

## Local Development

1. Copy `.env.example` to `.env.local`:

   ```bash
   cp .env.example .env.local
   ```

2. Ensure PostgreSQL is running locally and `DATABASE_URL` points to your database (for example `postgresql://postgres:postgres@localhost:5432/42aura`).
3. Keep `DEV_DEMO_LOGIN=true` in `.env.local` if you want 1-click Demo Mode without configuring 42 Intra OAuth keys yet.
4. Install dependencies and start the dev server (Node.js `>= 18.17`):

   ```bash
   npm install
   npm run dev
   ```

---

## Deploying to Railway

1. Create a new **Railway Project** and add a **PostgreSQL** service alongside your **Next.js** service.
2. In your Next.js service **Variables**, configure:

   | Variable | Description |
   | --- | --- |
   | `DATABASE_URL` | Reference `${{Postgres.DATABASE_URL}}` (supports Railway's `.railway.internal` private network URL and external SSL automatically) |
   | `NEXT_PUBLIC_APP_URL` | Your public Railway domain, e.g. `https://42timer.up.railway.app` |
   | `FORTYTWO_CLIENT_ID` | UID from your 42 Intra OAuth app |
   | `FORTYTWO_CLIENT_SECRET` | Secret from your 42 Intra OAuth app |
   | `FORTYTWO_REDIRECT_URI` | `https://42timer.up.railway.app/api/auth/42/callback` |
   | `SESSION_SECRET` | Strong random 32+ char secret (`openssl rand -hex 32`) |
   | `DEV_DEMO_LOGIN` | Set to `false` in production (or `true` only for testing) |

3. Deploy. On boot, `src/instrumentation.ts` executes `src/lib/db/init.ts`, creating `btree_gist`, all tables, constraints, and seeding `42 Abu Dhabi` automatically.
4. *(Optional)* Set Railway's Healthcheck Path to `/api/health`.

---

## Configuring 42 Intra OAuth 2.0

1. Open [42 Intra OAuth Applications](https://profile.intra.42.fr/oauth/applications) and click **New Application**.
2. Set **Redirect URI** to match `FORTYTWO_REDIRECT_URI`:
   - Local: `http://localhost:3000/api/auth/42/callback`
   - Production: `https://<your-railway-domain>/api/auth/42/callback`
3. Copy the **UID** into `FORTYTWO_CLIENT_ID` and **Secret** into `FORTYTWO_CLIENT_SECRET`.
4. Only `public` scope is requested. Friends with any 42 Intra account can sign in immediately and get their own isolated workspace and personal webhook token.

---

## Automating on a Mac (campus network agent)

If you work from your MacBook on campus, a small background agent can clock you in and out on its own. Every minute, and on every network change, it checks whether the Mac is on the campus network. It recognizes the network by the **MAC address of the default router**, so it needs no Location Services permission (on current macOS, reading the Wi-Fi name requires that permission). It then calls the same `arrive` / `leave` webhooks.

```bash
./scripts/mac-agent/42timer-agent.sh install
```

The installer asks for your app URL and webhook token (from **Settings → iPhone Shortcuts Webhooks**). The token is stored in the macOS **Keychain**. If you run the installer while connected to campus Wi-Fi, it remembers that network right away. Otherwise, run `add-network` once you are on campus. It is fine to run `add-network` on several campus networks (for example Wi-Fi and Ethernet).

The agent is copied to `~/Library/Application Support/42Timer/` and started by `launchd` (`~/Library/LaunchAgents/com.42timer.agent.plist`), so it keeps working after a reboot and does not depend on the repository folder.

```bash
A="$HOME/Library/Application Support/42Timer/42timer-agent.sh"
"$A" status        # config, current router, on campus or not
"$A" add-network   # mark the network you are on now as campus
"$A" logs          # follow ~/Library/Logs/42timer-agent.log
"$A" uninstall     # stop and remove everything (token included)
```

Behavior:
- **Arrive:** sent once when the campus router is first seen.
- **Leave:** sent only after `LEAVE_GRACE_SECONDS` (default 300) off the campus network, so short Wi-Fi drops are ignored. The request carries `at` = the last time campus was seen. If the laptop goes to sleep on campus and wakes up at home, the session ends when you actually left, not when the laptop woke up. The server clamps `at` to `[clock_in_at, now]`, so it can only shorten a session.
- Sessions are tagged with the `mac_agent` trigger (shown as **Mac**).
- Settings live in `~/Library/Application Support/42Timer/agent.conf` (`LEAVE_GRACE_SECONDS`, `NOTIFY=0` to turn off notifications).

Time is counted only while this Mac is awake and on the campus network. For presence without the laptop, combine it with the iPhone automation below; repeated `arrive` / `leave` calls are idempotent.

---

## Automating with iPhone Shortcuts (Wi-Fi & Geofence)

1. Open **42Timer** on your iPhone (optionally tap **Share → Add to Home Screen** to install as a PWA).
2. Tap the **Settings** icon in the top-right corner and copy:
   - Your **Authorization Header** (`Bearer <your-webhook-token>`)
   - Your personal **Arrive**, **Break**, and **Leave** webhook URLs
3. In the Apple **Shortcuts** app → **Automation** → **+**:
   - **Arrival Automation:**
     - Trigger: **Wi-Fi** → **When Joining** `42AbuDhabi` (or **Arrive** within your campus radius).
     - Select **Run Immediately** (disable *Ask Before Running*).
     - Add action **Get Contents of URL**:
       - URL: `https://<your-domain>/api/webhook/arrive`
       - Method: `POST`
       - Headers: `Authorization` = `Bearer <your-webhook-token>`
   - **Departure Automation:**
     - Trigger: **Wi-Fi** → **When Leaving** `42AbuDhabi` (or **Leave** campus geofence).
     - Add action **Get Contents of URL** pointing to `POST https://<your-domain>/api/webhook/leave` with the same `Authorization` header.
   - *(Optional)* Create a quick Lock Screen / Action Button shortcut calling `POST .../api/webhook/break` for quick supermarket or coffee runs.
