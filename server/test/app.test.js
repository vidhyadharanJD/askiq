const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { createApp } = require('../src/app');
const catalogLib = require('../src/catalog');
const { sign } = require('../src/token');

const catalog = catalogLib.load(path.join(__dirname, '..', '..', 'catalog', 'demo.json'));
const config = {
  apexSecret: 's'.repeat(64), testKey: 'tkey', allowedOrigins: [], maxSteps: 3, rowsToModel: 50, perUserPer5Min: 5,
  data: { schema: 'ASKIQ' }, publicDir: path.join(__dirname, '..', 'public'),
};

function start(replies, logs = []) {
  let running = 0;
  const llm = {
    provider: 'fake', model: 'fake-1', queueLength: () => 0, status: async () => ({ ok: true, detail: 'fake' }),
    acquire: async () => { running += 1; }, release: () => { running -= 1; }, running: () => running,
    chat: async () => replies.shift() || 'ANSWER:\nnone',
  };
  const app = createApp({
    config, llm, catalog, ping: async () => true, log: async (e) => { logs.push(e); },
    runQuery: async () => ({ columns: ['N'], rows: [[7]], truncated: false, ms: 1 }),
  });
  return new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve({ s, llm, url: `http://127.0.0.1:${s.address().port}` })); });
}

async function events(r) { return (await r.text()).trim().split('\n').map((l) => JSON.parse(l)); }

test('APEX token -> streamed answer, data table and audit log', async () => {
  const logs = [];
  const { s, llm, url } = await start(['SQL:\nSELECT COUNT(*) n FROM aiq_sales', 'ANSWER:\nThere are **7** sales.'], logs);
  try {
    const r = await fetch(`${url}/api/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sign('JD', '181', config.apexSecret)}`, Origin: 'https://abc-octane.adb.ap-hyderabad-1.oraclecloudapps.com' },
      body: JSON.stringify({ question: 'how many sales?' }),
    });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.headers.get('access-control-allow-origin'), 'https://abc-octane.adb.ap-hyderabad-1.oraclecloudapps.com');
    const ev = await events(r);
    assert.deepStrictEqual(ev.find((e) => e.t === 'answer'), { t: 'answer', text: 'There are **7** sales.' });
    assert.ok(ev.find((e) => e.t === 'table').rows.length === 1);
    assert.strictEqual(ev.at(-1).t, 'done');
    await new Promise((res) => setTimeout(res, 20));
    assert.strictEqual(logs[0].user, 'JD');
    assert.strictEqual(logs[0].steps.length, 1);
    assert.strictEqual(llm.running(), 0, 'queue slot released');
  } finally { s.close(); }
});

test('no token / bad token / foreign origin are refused; test key works', async () => {
  const { s, url } = await start(['ANSWER:\nhi', 'ANSWER:\nhi']);
  try {
    const post = (headers) => fetch(`${url}/api/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ question: 'x' }) });
    assert.strictEqual((await post({})).status, 401);
    assert.strictEqual((await post({ Authorization: `Bearer ${sign('JD', '1', 'wrong'.repeat(13))}` })).status, 401);
    assert.strictEqual((await post({ 'X-AskIQ-Key': 'nope' })).status, 401);
    assert.strictEqual((await post({ 'X-AskIQ-Key': 'tkey' })).status, 200);
    const pre = await fetch(`${url}/api/ask`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example.com' } });
    assert.strictEqual(pre.status, 403);
  } finally { s.close(); }
});

test('health, examples and the widget file are served', async () => {
  const { s, url } = await start([]);
  try {
    const h = await (await fetch(`${url}/api/health?full=1`)).json();
    assert.strictEqual(h.ok, true); assert.strictEqual(h.db, 'ok');
    const ex = await (await fetch(`${url}/api/examples`)).json();
    assert.ok(ex.examples.length >= 6);
    const js = await fetch(`${url}/askiq.js`);
    assert.strictEqual(js.status, 200);
    assert.match(await js.text(), /AskIQ chat bubble/);
  } finally { s.close(); }
});

test('rate limit per user', async () => {
  const { s, url } = await start(Array(10).fill('ANSWER:\nok'));
  try {
    let last;
    for (let i = 0; i < 6; i += 1) {
      last = await fetch(`${url}/api/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AskIQ-Key': 'tkey' }, body: JSON.stringify({ question: 'q' }) });
      await last.text();
    }
    assert.strictEqual(last.status, 429);
  } finally { s.close(); }
});
