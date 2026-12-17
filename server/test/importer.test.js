const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const importer = require('../src/importer');
const catalogdb = require('../src/catalogdb');

const oracledb = { OUT_FORMAT_OBJECT: 4002, NUMBER: 2010, STRING: 2001, CLOB: 2017 };

function fakeDb(existing = new Set()) {
  const log = { sql: [], many: [] };
  const conn = {
    async execute(sql, binds) {
      log.sql.push(sql);
      if (/FROM user_tables/.test(sql)) return { rows: [{ N: existing.has(binds.n) ? 1 : 0 }] };
      if (/SELECT COUNT\(\*\) AS N FROM/.test(sql)) return { rows: [{ N: log.many.reduce((a, m) => a + m.rows.length, 0) }] };
      return { rows: [] };
    },
    async executeMany(sql, rows, opts) { log.many.push({ sql, rows, opts }); return {}; },
  };
  return { log, withApp: (fn) => fn(conn, oracledb) };
}

test('import creates the table, loads in batches, skips broken rows, grants and adds to the catalog', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'askiq-imp-'));
  const lines = ['ORDER NO,ORDER_DATE,VALUE,CUSTOMER_MOBILENO,STATUS'];
  for (let i = 1; i <= 12001; i += 1) lines.push(`${i},0${(i % 9) + 1}-07-20,${i}.5,9840000000,${i % 3 ? 'Invoiced' : 'Cancelled'}`);
  lines.push('broken,row');
  const file = path.join(dir, 'x.csv');
  fs.writeFileSync(file, lines.join('\n'));
  const db = fakeDb();
  const added = [];
  const orig = catalogdb.upsertTable;
  catalogdb.upsertTable = async (conn, name, o) => { added.push({ name, o }); };
  let reloaded = 0;
  try {
    const job = importer.newJob('ORDERS_T', 'create', file, 1);
    await importer.run(job, { withApp: db.withApp, roUser: 'askiq_ro', onCatalogChange: async () => { reloaded += 1; } });
    assert.strictEqual(job.state, 'done', job.message);
    assert.strictEqual(job.loaded, 12001);
    assert.strictEqual(job.skipped, 1);
    const create = db.log.sql.find((s) => s.startsWith('CREATE TABLE ORDERS_T'));
    assert.match(create, /ORDER_NO NUMBER/); assert.match(create, /ORDER_DATE DATE/); assert.match(create, /CUSTOMER_MOBILENO VARCHAR2/);
    assert.strictEqual(db.log.many.length, 3, '5000 + 5000 + 2001');
    assert.match(db.log.many[0].sql, /APPEND_VALUES/);
    assert.match(db.log.many[0].sql, /TO_DATE\(:2, 'YYYY-MM-DD HH24:MI:SS'\)/);
    assert.deepStrictEqual(db.log.many[0].rows[0], [1, '2020-07-02 00:00:00', 1.5, '9840000000', 'Invoiced']);
    assert.ok(db.log.sql.includes('GRANT SELECT ON ORDERS_T TO askiq_ro'));
    assert.strictEqual(added[0].name, 'ORDERS_T');
    assert.strictEqual(added[0].o.presets.CUSTOMER_MOBILENO.hidden, true);
    assert.strictEqual(added[0].o.presets.STATUS.description, 'values: Cancelled, Invoiced');
    assert.strictEqual(reloaded, 1);
    assert.ok(fs.existsSync(path.join(dir, 'ORDERS_T.skipped.csv')));
    assert.ok(!fs.existsSync(file), 'upload removed after success');
  } finally { catalogdb.upsertTable = orig; }
});

test('create refuses an existing table; bad names are refused', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'askiq-imp-'));
  const file = path.join(dir, 'y.csv');
  fs.writeFileSync(file, 'A\n1\n');
  const job = importer.newJob('T1', 'create', file, 1);
  await importer.run(job, { withApp: fakeDb(new Set(['T1'])).withApp, roUser: 'r' });
  assert.strictEqual(job.state, 'error');
  assert.match(job.message, /already exists/);
  assert.throws(() => importer.cleanName('askiq_log'), /another table name/);
  assert.strictEqual(importer.cleanName('tjd com order-status v'), 'TJD_COM_ORDER_STATUS_V');
});

test('no numeric node-oracledb type constants in the code (they fail with NJS-021 on oracledb 6)', () => {
  const fs2 = require('fs');
  for (const f of fs2.readdirSync(path.join(__dirname, '..', 'src'))) {
    const src = fs2.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
    assert.ok(!/type:\s*20\d\d\b/.test(src), `${f} uses a numeric oracledb type`);
  }
});

test('upload in pieces: in order, repeats ignored, gaps refused, size checked on finish', () => {
  const zlib = require('zlib');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'askiq-up-'));
  const { uploadId } = importer.beginUpload({ table: 'pieces t', mode: 'create', size: 8, uploadDir: dir });
  importer.addPiece(uploadId, 0, zlib.gzipSync(Buffer.from('A,B\n')), true, 1e6);
  assert.deepStrictEqual(importer.addPiece(uploadId, 0, Buffer.from('zz'), false, 1e6), { next: 1, bytes: 4 }, 'repeat ignored');
  assert.throws(() => importer.addPiece(uploadId, 5, Buffer.from('x'), false, 1e6), /Expected piece 1/);
  assert.throws(() => importer.finishUpload(uploadId, {}), /incomplete/);
  importer.addPiece(uploadId, 1, Buffer.from('1,2\n'), false, 1e6);
  const f = fs.readdirSync(dir).find((x) => x.startsWith('PIECES_T'));
  assert.strictEqual(fs.readFileSync(path.join(dir, f), 'utf8'), 'A,B\n1,2\n');
});
