import assert from 'node:assert/strict';
import test from 'node:test';
import { readJsonObject } from '../../src/lib/http/jsonBody';

function request(body?: string) {
  return new Request('http://localhost', { method: 'POST', body });
}

test('the API accepts objects and only allows an empty body when configured', async () => {
  assert.deepEqual(await readJsonObject(request('{"note":"test"}')), { note: 'test' });
  assert.deepEqual(await readJsonObject(request(), true), {});
  for (const value of ['null', '[]', '3', '{', '']) {
    assert.equal((await readJsonObject(request(value)) as Response).status, 400);
  }
});

test('the API bounds request size even without Content-Length', async () => {
  const input = request(JSON.stringify({ note: 'é'.repeat(33_000) }));
  assert.equal(input.headers.has('content-length'), false);
  assert.equal((await readJsonObject(input) as Response).status, 413);
});
