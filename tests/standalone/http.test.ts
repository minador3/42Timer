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
  const webhook = randomUUID();
  const server = spawn(process.execPath, ['.next/standalone/server.js'], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOSTNAME: '127.0.0.1',
      PORT: '4243',
      RELEASE_SHA: 'standalone-test',
      SESSION_SECRET: sessionSecret,
      FORTYTWO_CLIENT_ID: 'test-oauth-id',
      DEV_DEMO_LOGIN: 'true',
    },
    stdio: 'inherit',
  });
  const stopped = once(server, 'exit');
  try {
    let ready: Response | undefined;
    for (let attempt = 0; attempt < 40 && server.exitCode === null; attempt++) {
      ready = await fetch(`${base}/api/ready`).catch(() => undefined);
      if (ready?.ok) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert.equal(ready?.status, 200);
    assert.equal((await ready!.json()).release, 'standalone-test');
    assert.equal((await fetch(`${base}/`)).status, 200);
    assert.equal((await fetch(`${base}/manifest.json`)).status, 200);
    const sw = await fetch(`${base}/sw.js`);
    assert.equal(sw.status, 200);
    assert.match(sw.headers.get('cache-control') ?? '', /no-store/);

    const demo = await fetch(`${base}/api/auth/demo`, { method: 'POST', headers: { Origin: publicOrigin } });
    assert.equal(demo.status, 403);
    const login = await fetch(`${base}/api/auth/42/login`, { redirect: 'manual' });
    assert.equal(login.status, 307);
    assert.match(login.headers.get('set-cookie') ?? '', /Secure; HttpOnly; SameSite=lax/i);
    const authorize = new URL(login.headers.get('location')!);
    assert.equal(authorize.searchParams.get('redirect_uri'), `${publicOrigin}/api/auth/42/callback`);
    const invalidState = await fetch(`${base}/api/auth/42/callback?code=test&state=wrong`, { redirect: 'manual' });
    assert.match(invalidState.headers.get('location') ?? '', /invalid_oauth_state/);

    assert.equal((await fetch(`${base}/api/dashboard`)).status, 401);
    assert.equal((await fetch(`${base}/api/webhook/arrive`, { method: 'POST' })).status, 401);
    await rawQuery('INSERT INTO users (id, intra_id, login) VALUES (?, -12, ?)', [user, user]);
    await rawQuery('INSERT INTO user_settings (user_id, webhook_token) VALUES (?, ?)', [user, webhook]);
    const arrivals = await Promise.all([1, 2].map(() => fetch(`${base}/api/webhook/arrive`, {
      method: 'POST', headers: { Authorization: `Bearer ${webhook}` },
    }).then((response) => response.json())));
    assert.ok(arrivals.every((result) => result.ok));
    assert.equal(arrivals.filter((result) => result.alreadyActive).length, 1);

    process.env.SESSION_SECRET = sessionSecret;
    const token = await signSessionToken({ sub: user, login: user, intraId: -12 });
    const commonHeaders = { Cookie: `aura_session=${token}`, 'Content-Type': 'application/json' };
    const body = JSON.stringify({ monthly_target_hours: 110, sound_enabled: false });
    const crossOrigin = await fetch(`${base}/api/settings`, {
      method: 'PATCH', headers: { ...commonHeaders, Origin: 'https://invalid.example' }, body,
    });
    assert.equal(crossOrigin.status, 403);
    const headers = { ...commonHeaders, Origin: publicOrigin };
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
  } finally {
    server.kill();
    await stopped;
    await rawQuery('DELETE FROM users WHERE id = ?', [user]);
    await getPool().end();
  }
});
