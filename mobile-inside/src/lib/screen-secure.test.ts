import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createScreenSecureController } from './screen-secure.ts';

test('ref-counts overlapping Vault screen navigation without dropping FLAG_SECURE', () => {
  const transitions: boolean[] = [];
  const ctl = createScreenSecureController((on) => transitions.push(on));

  // 1. Enter Leads tab (0 -> 1): enables FLAG_SECURE
  assert.equal(ctl.acquire(), 1);
  assert.deepEqual(transitions, [true]);

  // 2. Push Lead Detail before Leads tab blurs (1 -> 2): stays enabled
  assert.equal(ctl.acquire(), 2);
  assert.deepEqual(transitions, [true]);

  // 3. Leads tab blurs (2 -> 1): stays enabled because Lead Detail is active
  assert.equal(ctl.release(), 1);
  assert.deepEqual(transitions, [true]);

  // 4. Pop Lead Detail -> Leads tab focus fires BEFORE Lead Detail cleanup (1 -> 2 -> 1): stays enabled!
  assert.equal(ctl.acquire(), 2);
  assert.equal(ctl.release(), 1);
  assert.deepEqual(transitions, [true]);

  // 5. Leave Leads tab to Chats tab (1 -> 0): clears FLAG_SECURE
  assert.equal(ctl.release(), 0);
  assert.deepEqual(transitions, [true, false]);

  // 6. Extra release at 0 clamps safely and does not emit spurious calls
  assert.equal(ctl.release(), 0);
  assert.equal(ctl.count(), 0);
  assert.deepEqual(transitions, [true, false]);
});

test('reset clears ref count and disables FLAG_SECURE immediately (e.g. sign-out)', () => {
  const transitions: boolean[] = [];
  const ctl = createScreenSecureController((on) => transitions.push(on));

  ctl.acquire();
  ctl.acquire();
  assert.equal(ctl.count(), 2);
  assert.equal(ctl.reset(), 0);
  assert.equal(ctl.count(), 0);
  assert.deepEqual(transitions, [true, false]);
});
