import assert from 'node:assert/strict';
import test from 'node:test';
import { createTimerHold, TIMER_HOLD_MS } from '../../src/lib/ui/timerHold';

test('a complete hold activates exactly once at 1.5 seconds', (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const states: boolean[] = [];
  let activations = 0;
  const hold = createTimerHold((holding) => states.push(holding));

  assert.equal(hold.start('pointer:1', async () => { activations++; }), true);
  assert.equal(hold.start('key:Enter', async () => { activations++; }), false);
  context.mock.timers.tick(TIMER_HOLD_MS - 1);
  assert.equal(activations, 0);
  context.mock.timers.tick(1);
  context.mock.timers.tick(TIMER_HOLD_MS * 2);
  assert.equal(activations, 1);
  assert.deepEqual(states, [true, false]);
});

test('early release and focus loss cancel without triggering a session action', (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const states: boolean[] = [];
  const hold = createTimerHold((holding) => states.push(holding));
  const activate = context.mock.fn(async () => {});

  hold.start('pointer:1', activate);
  hold.cancel('pointer:2');
  assert.deepEqual(states, [true]);
  context.mock.timers.tick(TIMER_HOLD_MS - 1);
  hold.cancel('pointer:1');
  hold.start('key: ', activate);
  hold.cancel();
  context.mock.timers.tick(TIMER_HOLD_MS * 2);
  assert.equal(activate.mock.callCount(), 0);
  assert.deepEqual(states, [true, false, true, false]);
});

test('mouse and keyboard cannot start a second hold while the request is pending', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const hold = createTimerHold(() => {});
  let finish!: () => void;
  const request = new Promise<void>((resolve) => { finish = resolve; });

  hold.start('pointer:1', () => request);
  context.mock.timers.tick(TIMER_HOLD_MS);
  hold.cancel();
  assert.equal(hold.start('pointer:2', async () => {}), false);
  assert.equal(hold.start('key:Enter', async () => {}), false);
  finish();
  await request;
  assert.equal(hold.start('key:Enter', async () => {}), true);
  hold.cancel();
});
