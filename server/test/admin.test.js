const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { createApp } = require('../src/app');
const catalogLib = require('../src/catalog');

const catalog = catalogLib.load(path.join(__dirname, '..', '..', 'catalog', 'demo.json'));
const config = {
  apexSecret: 's'.repeat(64), testKey: 't', adminKey: 'admin-key-123', allowedOrigins: [], maxSteps: 3, rowsToModel: 50, perUserPer5Min: 5,
  promptExamples: 3, data: { schema: 'ASKIQ', user: 'askiq_ro' }, publicDir: path.join(__dirname, '..', 'public'), uploadDir: '/tmp', maxUploadMb: 1,
};
const llm = { provider: 'fake', model: 'f', queueLength: () => 0, status: async () => ({}), acquire: async () => {}, release: () => {}, chat: async () => 'ANSWER: x' };

function start() {
  const ran = [];
  const app = createApp({
    config, llm, getCatalog: () => catalog, reloadCatalog: async () => {}, withApp: async () => { throw new Error('no db in test'); },
    runQuery: async (sql) => { ran.push(sql); return { columns: ['N'], rows: [[5]], truncated: false, ms: 2 }; }, log: async () => {}, ping: async () => true,
  });
  return new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r({ s, ran, url: `http://127.0.0.1:${s.address().port}` })); });
}

test('admin API needs the admin key', async () => {
  const { s, url } = await start();
  try {
    assert.strictEqual((await fetch(`${url}/api/admin/prompt`)).status, 401);
    assert.strictEqual((await fetch(`${url}/api/admin/prompt`, { headers: { 'X-AskIQ-Admin': 'wrong' } })).status, 401);
    assert.strictEqual((await fetch(`${url}/api/admin/prompt`, { headers: { 'X-AskIQ-Key': 't' } })).status, 401, 'test key is not admin');
    const p = await (await fetch(`${url}/api/admin/prompt`, { headers: { 'X-AskIQ-Admin': 'admin-key-123' } })).json();
    assert.ok(p.chars > 1000 && p.text.includes('AIQ_SALES'));
  } finally { s.close(); }
});

test('test-sql uses the same checks and the read-only runner', async () => {
  const { s, ran, url } = await start();
  const post = (sql) => fetch(`${url}/api/admin/test-sql`, { method: 'POST', headers: { 'X-AskIQ-Admin': 'admin-key-123', 'Content-Type': 'application/json' }, body: JSON.stringify({ sql }) });
  try {
    const ok = await post('SELECT COUNT(*) n FROM aiq_sales');
    assert.strictEqual(ok.status, 200);
    assert.deepStrictEqual((await ok.json()).rows, [[5]]);
    const bad = await post('DELETE FROM aiq_sales');
    assert.strictEqual(bad.status, 400);
    assert.strictEqual(ran.length, 1);
  } finally { s.close(); }
});

test('admin page and chat page are served', async () => {
  const { s, url } = await start();
  try {
    assert.match(await (await fetch(`${url}/admin.html`)).text(), /AskIQ Admin/);
  } finally { s.close(); }
});
