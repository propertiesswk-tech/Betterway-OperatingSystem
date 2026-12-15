import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseSse } from './sse.ts';

test('parses complete events and keeps the remainder', () => {
  const { events, rest } = parseSse(': padding\nretry: 3000\n\nevent: chat\ndata: {"a":1}\n\nevent: notification\ndata: {"b"');
  assert.deepEqual(events, [{ event: 'chat', data: '{"a":1}' }]);
  assert.equal(rest, 'event: notification\ndata: {"b"');
});

test('joins multi-line data and handles CRLF', () => {
  const { events } = parseSse('event: notification\r\ndata: one\r\ndata: two\r\n\r\n');
  assert.deepEqual(events, [{ event: 'notification', data: 'one\ntwo' }]);
});

test('ignores comment-only pings', () => {
  const { events, rest } = parseSse(': keepalive\n\n: keepalive\n\n');
  assert.equal(events.length, 0);
  assert.equal(rest, '');
});
