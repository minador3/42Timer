import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

test('the worker removes old private shell caches and never stores dashboard HTML', async () => {
  const listeners = new Map<string, (event: never) => void>();
  const deleted: string[] = [];
  let cacheOpens = 0;
  let offline = false;
  const html = new Response('Synthetic private dashboard');
  const origin = 'https://timer.example';

  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    URL,
    Response,
    self: {
      location: { origin },
      addEventListener: (name: string, listener: (event: never) => void) => listeners.set(name, listener),
      clients: { claim: async () => {} },
    },
    caches: {
      keys: async () => ['42timer-shell-v1', '42timer-shell-v2', 'unrelated'],
      delete: async (key: string) => { deleted.push(key); },
      open: async () => { cacheOpens++; },
    },
    fetch: async () => {
      if (offline) throw new Error('Offline');
      return html;
    },
  });

  let result: Promise<unknown> | undefined;
  listeners.get('activate')!({ waitUntil: (promise: Promise<unknown>) => { result = promise; } } as never);
  await result;
  assert.deepEqual(deleted, ['42timer-shell-v1']);

  const navigate = () => {
    let response: Promise<Response> | undefined;
    listeners.get('fetch')!({
      request: { method: 'GET', mode: 'navigate', url: origin + '/' },
      respondWith: (promise: Promise<Response>) => { response = promise; },
    } as never);
    assert.ok(response);
    return response;
  };
  assert.equal(await navigate(), html);
  offline = true;
  const fallback = await navigate();
  assert.equal(fallback.status, 503);
  assert.equal(fallback.headers.get('cache-control'), 'no-store');
  assert.equal(cacheOpens, 0);
});
