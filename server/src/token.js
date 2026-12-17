/* Tokens from the APEX package askiq_apex (apex/askiq_apex.sql):
     aq1.<HEX(APP_USER)>.<APP_ID>.<expiry epoch seconds UTC>.<hex HMAC-SHA256 of the first four parts>
   The browser asks APEX for a fresh token before each question, so the user name comes from APEX's session,
   not from the browser. */
const crypto = require('crypto');

const MAX_TTL = 3600;

function hmac(secret, body) {
  return crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex');
}

function sign(user, appId, secret, ttl = 300, now = Math.floor(Date.now() / 1000)) {
  const body = `aq1.${Buffer.from(String(user), 'utf8').toString('hex').toUpperCase()}.${appId}.${now + ttl}`;
  return `${body}.${hmac(secret, body)}`;
}

/** @returns {{user: string, appId: string} | null} */
function verify(token, secret, now = Math.floor(Date.now() / 1000)) {
  if (!secret || typeof token !== 'string' || token.length > 2000) return null;
  const p = token.trim().split('.');
  if (p.length !== 5 || p[0] !== 'aq1' || !/^[0-9A-Fa-f]+$/.test(p[1]) || !/^\d+$/.test(p[3]) || !/^[0-9a-fA-F]{64}$/.test(p[4])) return null;
  const want = Buffer.from(hmac(secret, p.slice(0, 4).join('.')), 'hex');
  const got = Buffer.from(p[4].toLowerCase(), 'hex');
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  const exp = Number(p[3]);
  if (now > exp || exp - now > MAX_TTL) return null;
  const user = Buffer.from(p[1], 'hex').toString('utf8');
  if (!user || /^(nobody|APEX_PUBLIC_USER)$/i.test(user)) return null;
  return { user, appId: p[2] };
}

module.exports = { sign, verify };
