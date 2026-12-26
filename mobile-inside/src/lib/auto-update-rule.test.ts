import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AWAY_MS, mayRestart } from './auto-update-rule.ts';

const calm = { waiting: true, awayMs: AWAY_MS, wrote: false, pathBefore: '/', pathNow: '/' };

test('a downloaded update starts when the person comes back after a while', () => {
  assert.equal(mayRestart(calm), true);
});

test('it waits when something would be lost, or somebody is waiting', () => {
  assert.equal(mayRestart({ ...calm, waiting: false }), false, 'nothing downloaded');
  assert.equal(mayRestart({ ...calm, awayMs: AWAY_MS - 1 }), false, 'only looked something up in another app');
  assert.equal(mayRestart({ ...calm, wrote: true }), false, 'text in the making');
  assert.equal(mayRestart({ ...calm, pathNow: '/thread/4' }), false, 'a notification is opening its page');
  assert.equal(mayRestart({ ...calm, pathBefore: '/call/7', pathNow: '/call/7' }), false, 'a call');
});
