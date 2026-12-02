import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowedOrigin, parseExtraOrigins, rateLimiter } from '../src/http.js';

test('CORS allows TapeKit gateway origins and localhost, rejects others', () => {
  assert.equal(allowedOrigin('https://1-2-468.tapekit.org'), 'https://1-2-468.tapekit.org');
  assert.equal(allowedOrigin('https://tapekit.org'), 'https://tapekit.org');
  assert.equal(allowedOrigin('http://localhost:4180'), 'http://localhost:4180');
  assert.equal(allowedOrigin('http://127.0.0.1:4173'), 'http://127.0.0.1:4173');
  assert.equal(allowedOrigin('https://evil.example'), null);
  assert.equal(allowedOrigin('https://tapekit.org.evil.com'), null);
  assert.equal(allowedOrigin('https://nottapekit.org'), null);
  assert.equal(allowedOrigin(undefined), null);
  const extra = parseExtraOrigins('https://nailpost.example, http://localhost:4173');
  assert.equal(allowedOrigin('https://nailpost.example', extra), 'https://nailpost.example');
});

test('rate limiter blocks the next request after the limit', () => {
  const lim = rateLimiter({ limit: 2, windowMs: 60_000 });
  assert.equal(lim('a').ok, true);
  assert.equal(lim('a').ok, true);
  const third = lim('a');
  assert.equal(third.ok, false);
  assert.ok(third.retryAfter > 0);
  assert.equal(lim('b').ok, true);
});
