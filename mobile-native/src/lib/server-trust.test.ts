import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isTrustedApiOrigin, parseApiOrigin } from './server-trust.ts';

test('parses and normalises https origins', () => {
  assert.equal(parseApiOrigin('os.betterwaymortgages.ae/'), 'https://os.betterwaymortgages.ae');
  assert.equal(parseApiOrigin(' HTTPS://OS.BetterwayMortgages.ae/api '), 'https://os.betterwaymortgages.ae');
});

test('rejects cleartext http outside dev localhost', () => {
  assert.equal(parseApiOrigin('http://os.betterwaymortgages.ae'), null);
  assert.equal(parseApiOrigin('http://evil.example', true), null);
  assert.equal(parseApiOrigin('http://localhost:3000', true), 'http://localhost:3000');
  assert.equal(parseApiOrigin('http://localhost:3000', false), null);
});

test('rejects credentials in the URL and junk', () => {
  assert.equal(parseApiOrigin('https://user:pw@os.betterwaymortgages.ae'), null);
  assert.equal(parseApiOrigin('javascript:alert(1)'), null);
  assert.equal(parseApiOrigin(''), null);
});

test('only hardcoded or build-time hosts are trusted in production', () => {
  assert.equal(isTrustedApiOrigin('https://os.betterwaymortgages.ae'), true);
  assert.equal(isTrustedApiOrigin('https://os.betterwaymortgages.ae.evil.com'), false);
  assert.equal(isTrustedApiOrigin('https://staging.example.com'), false);
  assert.equal(isTrustedApiOrigin('https://staging.example.com', ['staging.example.com']), true);
  assert.equal(isTrustedApiOrigin('http://localhost:3000', [], false), false);
  assert.equal(isTrustedApiOrigin('http://localhost:3000', [], true), true);
});

test('only os.betterwaymortgages.ae is built in', () => {
  for (const host of ['os.betterwaymortgages.com', 'untrusted-betterway.example.com', 'preview-mirror.example.net']) {
    assert.equal(isTrustedApiOrigin(`https://${host}`), false);
  }
});
