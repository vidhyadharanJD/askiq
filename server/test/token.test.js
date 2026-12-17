const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { sign, verify } = require('../src/token');

const S = 'a'.repeat(64);

test('valid token gives user and app', () => {
  const t = sign('JD.USER', '181', S);
  assert.deepStrictEqual(verify(t, S), { user: 'JD.USER', appId: '181' });
});

test('rejects wrong secret, tampering, expiry, public user', () => {
  const now = 1_800_000_000;
  const t = sign('JD', '100', S, 300, now);
  assert.strictEqual(verify(t, 'b'.repeat(64), now), null);
  assert.strictEqual(verify(t.replace('.100.', '.101.'), S, now), null);
  assert.strictEqual(verify(t, S, now + 301), null);
  assert.strictEqual(verify(sign('JD', '100', S, 7200, now), S, now), null, 'too long-lived');
  assert.strictEqual(verify(sign('nobody', '100', S, 300, now), S, now), null);
  assert.strictEqual(verify('garbage', S, now), null);
  assert.strictEqual(verify(t, '', now), null, 'no secret configured');
});

test('matches the PL/SQL format (upper-case hex user, lower-case hex HMAC)', () => {
  const now = 1_800_000_000;
  const body = `aq1.${Buffer.from('ADMIN').toString('hex').toUpperCase()}.181.${now + 300}`;
  const sig = crypto.createHmac('sha256', S).update(body).digest('hex');
  assert.deepStrictEqual(verify(`${body}.${sig}`, S, now), { user: 'ADMIN', appId: '181' });
});
