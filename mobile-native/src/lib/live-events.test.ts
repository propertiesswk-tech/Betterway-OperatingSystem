import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toLiveEvent } from './live-events.ts';

test('a new alert becomes a notification ping with the row', () => {
  const row = { id: 42, kind: 'owner', title: 'Owner task from Co-Owner', body: 'Send the AIP pack', link: '/home?open=tasks' };
  assert.deepEqual(toLiveEvent('notification', row), { event: 'notification', notification: row });
  assert.equal(toLiveEvent('notification', { id: 1 }), null, 'needs a title');
});

test('call state on the chat topic becomes a call ping', () => {
  assert.deepEqual(toLiveEvent('chat', { type: 'call', call: { id: 'c9', status: 'ringing' } }), { event: 'call', callId: 'c9', status: 'ringing' });
});

test('chat messages and receipts refresh chats; typing needs its channel', () => {
  assert.deepEqual(toLiveEvent('chat', { type: 'message', channel: 'dm:1:2' }), { event: 'chat', channel: 'dm:1:2' });
  assert.deepEqual(toLiveEvent('chat', { type: 'receipt', threadId: 3 }), { event: 'receipt', channel: undefined });
  assert.equal(toLiveEvent('chat', { type: 'typing', threadId: 3 }), null);
  assert.deepEqual(toLiveEvent('chat', { type: 'typing', channel: 'grp:ops' }), { event: 'typing', channel: 'grp:ops' });
});

test('a record change becomes a data ping naming its areas', () => {
  assert.deepEqual(toLiveEvent('data', { areas: 'tasks,day', at: '2026-12-21T08:00:00Z' }), { event: 'data', areas: 'tasks,day' });
  assert.equal(toLiveEvent('data', {}), null, 'needs areas');
});

test('other stream events are ignored', () => {
  assert.equal(toLiveEvent('ready', { ok: true }), null);
  assert.equal(toLiveEvent('pbx', {}), null);
});
