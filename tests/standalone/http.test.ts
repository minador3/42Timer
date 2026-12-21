import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { signSessionToken } from '../../src/lib/auth/jwt';
import { getPool, rawQuery } from '../../src/lib/db/pool';

const base = 'http://127.0.0.1:4243';
const publicOrigin = 'https://42timer.pagik.eu';
const sessionSecret = 'standalone-test-secret-for-synthetic-users-only';

test('packaged application serves the PWA and protects authenticated routes', async () => {
  assert.match(new URL(process.env.DATABASE_URL ?? '').pathname, /_test$/);
  const user = randomUUID();
  const other = randomUUID();
  const webhook = randomUUID();
  const startServer = (release: string, databaseUrl = process.env.DATABASE_URL) => spawn(process.execPath, ['.next/standalone/server.js'], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOSTNAME: '127.0.0.1',
      PORT: '4243',
      RELEASE_SHA: release,
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: sessionSecret,
      FORTYTWO_CLIENT_ID: 'test-oauth-id',
      FORTYTWO_CLIENT_SECRET: '',
    },
    stdio: 'inherit',
  });
  let server = startServer('standalone-test');
  let stopped = once(server, 'exit');
  try {
    const waitForReady = async (expectedStatus = 200) => {
      for (let attempt = 0; attempt < 40 && server.exitCode === null; attempt++) {
        const ready = await fetch(`${base}/api/ready`).catch(() => undefined);
        if (ready?.status === expectedStatus) return ready;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      throw new Error(`Expected readiness status ${expectedStatus}`);
    };
    assert.equal((await (await waitForReady()).json()).release, 'standalone-test');
    const restart = async (release: string, db?: string) => {
      server.kill();
      await stopped;
      server = startServer(release, db);
      stopped = once(server, 'exit');
    };
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await fetch(`${base}/manifest.json`)).status, 200);
    const sw = await fetch(`${base}/sw.js`);
    assert.equal(sw.status, 200);
    assert.match(sw.headers.get('cache-control') ?? '', /no-store/);

    const demo = await fetch(`${base}/api/auth/demo`, { method: 'POST', headers: { Origin: publicOrigin } });
    assert.equal(demo.status, 404);
    const login = await fetch(`${base}/api/auth/42/login`, { redirect: 'manual' });
    assert.equal(login.status, 307);
    assert.match(login.headers.get('set-cookie') ?? '', /Secure; HttpOnly; SameSite=lax/i);
    const authorize = new URL(login.headers.get('location')!);
    assert.equal(authorize.searchParams.get('redirect_uri'), `${publicOrigin}/api/auth/42/callback`);
    const invalidState = await fetch(`${base}/api/auth/42/callback?code=test&state=wrong`, { redirect: 'manual' });
    assert.match(invalidState.headers.get('location') ?? '', /invalid_oauth_state/);
    const state = authorize.searchParams.get('state');
    assert.ok(state);
    const consumed = await fetch(`${base}/api/auth/42/callback?code=test&state=${state}`, {
      redirect: 'manual', headers: { Cookie: `aura_oauth_state=${state}` },
    });
    assert.match(consumed.headers.get('location') ?? '', /oauth_not_configured/);
    assert.match(consumed.headers.get('set-cookie') ?? '', /^aura_oauth_state=;/);

    assert.equal((await fetch(`${base}/api/dashboard`)).status, 401);
    assert.equal((await fetch(`${base}/api/webhook/arrive`, { method: 'POST' })).status, 401);
    await rawQuery('INSERT INTO users (id, intra_id, login) VALUES (?, -12, ?), (?, -13, ?)', [user, user, other, other]);
    await rawQuery('INSERT INTO user_settings (user_id, webhook_token) VALUES (?, ?)', [user, webhook]);
    const arrivals = await Promise.all([1, 2].map(() => fetch(`${base}/api/webhook/arrive`, {
      method: 'POST', headers: { Authorization: `Bearer ${webhook}` },
    }).then((response) => response.json())));
    assert.ok(arrivals.every((result) => result.ok));
    assert.equal(arrivals.filter((result) => result.alreadyActive).length, 1);

    process.env.SESSION_SECRET = sessionSecret;
    const token = await signSessionToken({ sub: user, login: user, intraId: -12 });
    const otherToken = await signSessionToken({ sub: other, login: other, intraId: -13 });
    const otherResponse = await fetch(`${base}/api/sessions/${arrivals[0].session.id}`, {
      method: 'PATCH',
      headers: { Cookie: `aura_session=${otherToken}`, Origin: publicOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: 'Synthetic test' }),
    });
    assert.equal(otherResponse.status, 404);
    const commonHeaders = { Cookie: `aura_session=${token}`, 'Content-Type': 'application/json' };
    const body = JSON.stringify({ monthly_target_hours: 110, sound_enabled: false });
    const crossOrigin = await fetch(`${base}/api/settings`, {
      method: 'PATCH', headers: { ...commonHeaders, Origin: 'https://invalid.example' }, body,
    });
    assert.equal(crossOrigin.status, 403);
    const headers = { ...commonHeaders, Origin: publicOrigin };
    const malformed = await fetch(`${base}/api/settings`, { method: 'PATCH', headers, body: 'null' });
    assert.equal(malformed.status, 400);
    const oversized = await fetch(`${base}/api/sessions/manual`, {
      method: 'POST', headers, body: JSON.stringify({ note: 'x'.repeat(66_000) }),
    });
    assert.equal(oversized.status, 413);
    const settings = await fetch(`${base}/api/settings`, { method: 'PATCH', headers, body });
    assert.equal(settings.status, 200);
    assert.equal((await settings.json()).settings.sound_enabled, false);
    const adjustment = await fetch(`${base}/api/adjustments`, {
      method: 'POST', headers, body: JSON.stringify({ yearMonth: '2025-12', officialReportedHours: 101 }),
    });
    assert.equal(adjustment.status, 200);
    assert.equal((await adjustment.json()).adjustment.delta_seconds, 101 * 3600);
    const dashboard = await fetch(`${base}/api/dashboard?month=2025-12`, { headers });
    assert.equal(dashboard.status, 200);
    assert.match(dashboard.headers.get('cache-control') ?? '', /no-store/);
    const snapshot = async () => {
      const res = await fetch(`${base}/api/dashboard`, { headers });
      assert.equal(res.status, 200);
      return res.json();
    };
    const action = (name: string, payload: object) => fetch(`${base}/api/sessions/${name}`, {
      method: 'POST', headers, body: JSON.stringify(payload),
    });

    const active = await snapshot();
    assert.equal(active.activeSession.id, arrivals[0].session.id);
    await restart('isolated-db-outage', 'mysql://timer:test@127.0.0.1:1/42timer_test');
    await waitForReady(503);
    await restart('standalone-after-restart');
    assert.equal((await (await waitForReady()).json()).release, 'standalone-after-restart');
    const recovered = await snapshot();
    assert.equal(recovered.sessionVersion, active.sessionVersion);
    assert.equal(recovered.activeSession.clock_in_at, active.activeSession.clock_in_at);

    const lostResponse = await action('clock-out', { expectedVersion: active.sessionVersion });
    assert.equal(lostResponse.status, 200);
    // Discard the response body as a client would on a transport failure.
    await lostResponse.body?.cancel();
    assert.equal((await action('clock-out', { expectedVersion: active.sessionVersion })).status, 409);
    const settled = await snapshot();
    assert.equal(settled.currentState, 'off_campus');
    assert.equal(settled.lastCompletedSession.id, active.activeSession.id);
    assert.ok(settled.trackedSeconds >= active.trackedSeconds);

    assert.equal((await action('clock-in', { expectedVersion: settled.sessionVersion })).status, 200);
    const newer = await snapshot();
    assert.notEqual(newer.activeSession.id, active.activeSession.id);
    assert.equal((await action('clock-out', { expectedVersion: active.sessionVersion })).status, 409);
    assert.equal((await snapshot()).activeSession.id, newer.activeSession.id);
    assert.equal((await action('break', { expectedVersion: newer.sessionVersion })).status, 200);
    const onBreak = await snapshot();
    const leave = await action('clock-out', { expectedVersion: onBreak.sessionVersion });
    const { undoToken } = await leave.json();
    assert.equal(leave.status, 200);
    assert.equal(typeof undoToken, 'string');
    const off = await snapshot();
    assert.equal(off.currentState, 'off_campus');
    const wrongUserUndo = await fetch(`${base}/api/sessions/undo`, {
      method: 'POST', headers: { ...headers, Cookie: `aura_session=${otherToken}` },
      body: JSON.stringify({ undoToken }),
    });
    assert.equal(wrongUserUndo.status, 409);
    assert.equal((await action('undo', { undoToken })).status, 200);
    const restored = await snapshot();
    assert.equal(restored.currentState, 'on_break');
    assert.equal(restored.trackedSeconds, off.trackedSeconds);
    assert.equal((await action('undo', { undoToken })).status, 409);
    const shortcut = (operation: string) => fetch(`${base}/api/webhook/${operation}`, {
      method: 'POST', headers: { Authorization: `Bearer ${webhook}` },
    }).then((response) => response.json());
    assert.equal((await shortcut('leave')).alreadyOffCampus, false);
    assert.equal((await shortcut('leave')).alreadyOffCampus, true);
    assert.equal((await shortcut('break')).skipped, true);
    const finished = await snapshot();
    assert.equal(finished.currentState, 'off_campus');
    assert.equal(finished.trackedSeconds, off.trackedSeconds);

  } finally {
    server.kill();
    await stopped;
    await rawQuery('DELETE FROM users WHERE id IN (?, ?)', [user, other]);
    await getPool().end();
  }
});
