/* Two connection pools (node-oracledb thin mode, ATP wallet or plain host:port/service):
     app  = ASKIQ schema user   -> audit log (and owner of the demo tables)
     data = READ-ONLY user      -> runs the model's SELECTs, with CURRENT_SCHEMA set to DATA_SCHEMA */
const config = require('./config');

let oracledb = null;
let appPool = null;
let dataPool = null;

function walletOpts(o) {
  if (!o.configDir) return {};
  return { configDir: o.configDir, walletLocation: o.configDir, walletPassword: o.walletPassword };
}

function fmt(v) {
  if (v instanceof Date) {
    const p = (n) => String(n).padStart(2, '0');
    const d = `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
    return v.getHours() || v.getMinutes() || v.getSeconds() ? `${d} ${p(v.getHours())}:${p(v.getMinutes())}` : d;
  }
  return v;
}

async function init() {
  oracledb = require('oracledb');
  oracledb.fetchAsString = [oracledb.CLOB];
  const schema = config.data.schema;
  if (!/^[A-Z][A-Z0-9_$#]{0,127}$/.test(schema)) throw new Error(`Bad DATA_SCHEMA: ${schema}`);
  appPool = await oracledb.createPool({
    user: config.db.user, password: config.db.password, connectString: config.db.connectString, ...walletOpts(config.db),
    poolMin: 1, poolMax: 4, poolIncrement: 1, poolPingInterval: 60,
  });
  dataPool = await oracledb.createPool({
    user: config.data.user, password: config.data.password, connectString: config.data.connectString, ...walletOpts(config.data),
    poolMin: 1, poolMax: 4, poolIncrement: 1, poolPingInterval: 60, stmtCacheSize: 0,
    sessionCallback: (conn, _tag, cb) => {
      conn.execute(`ALTER SESSION SET CURRENT_SCHEMA = ${schema}`)
        .then(() => conn.execute("ALTER SESSION SET NLS_DATE_FORMAT = 'YYYY-MM-DD' NLS_NUMERIC_CHARACTERS = '.,'"))
        .then(() => cb(), cb);
    },
  });
}

/* Runs one (already checked) SELECT as the read-only user. */
async function runQuery(sql) {
  const t0 = Date.now();
  const conn = await dataPool.getConnection();
  try {
    conn.callTimeout = config.queryTimeoutMs;
    const r = await conn.execute(sql, [], { outFormat: oracledb.OUT_FORMAT_ARRAY, maxRows: config.maxRows + 1 });
    const rows = (r.rows || []).map((row) => row.map(fmt));
    const truncated = rows.length > config.maxRows;
    if (truncated) rows.length = config.maxRows;
    return { columns: r.metaData.map((m) => m.name), rows, truncated, ms: Date.now() - t0 };
  } finally {
    try { await conn.rollback(); } catch (e) { /* read-only */ }
    await conn.close();
  }
}

/* Audit log: one row per question. Never breaks the reply if it fails. */
async function logQuestion(e) {
  let conn;
  try {
    conn = await appPool.getConnection();
    await conn.execute(
      `INSERT INTO askiq_log (created_at, app_user, app_id, source, question, sqls, answer, steps, provider, model, ms, status, error_text)
       VALUES (SYSTIMESTAMP, :u, :app, :src, :q, :sqls, :a, :steps, :prov, :model, :ms, :status, :err)`,
      {
        u: String(e.user || '').slice(0, 255), app: String(e.appId || '').slice(0, 40), src: e.source,
        q: { val: e.question, type: oracledb.CLOB }, sqls: { val: JSON.stringify(e.steps || []), type: oracledb.CLOB },
        a: { val: e.answer || '', type: oracledb.CLOB }, steps: (e.steps || []).length, prov: e.provider, model: e.model,
        ms: e.ms, status: e.status, err: e.error ? String(e.error).slice(0, 1000) : null,
      },
      { autoCommit: true },
    );
  } catch (err) {
    console.error('askiq_log insert failed:', err.message);
  } finally { if (conn) await conn.close().catch(() => {}); }
}

/* Runs fn(conn) with a connection of the ASKIQ owner (catalog, imports, log). */
async function withApp(fn) {
  const conn = await appPool.getConnection();
  try { return await fn(conn, oracledb); } finally { await conn.close(); }
}

async function ping() {
  const conn = await dataPool.getConnection();
  try { await conn.execute('SELECT 1 FROM dual'); return true; } finally { await conn.close(); }
}

async function close() {
  if (appPool) await appPool.close(5);
  if (dataPool) await dataPool.close(5);
}

module.exports = { init, runQuery, logQuestion, ping, close, walletOpts, withApp };
