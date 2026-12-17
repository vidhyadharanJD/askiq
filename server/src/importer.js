/* CSV -> table in schema ASKIQ, run as a background job (one at a time):
     1. profile  read the whole file, decide column types (csv.js)
     2. create   CREATE TABLE (mode create / replace) - or use the existing table (append)
     3. load     batches of 5000 rows (direct-path for new tables), progress in the job
     4. finish   GRANT SELECT to the read-only user, add to the catalog with auto-hidden columns and value lists
   Rows with the wrong number of columns are skipped and saved to <upload dir>/<TABLE>.skipped.csv. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { eachRow, oracleName, profileFile, converter } = require('./csv');
const catalogdb = require('./catalogdb');

const jobs = new Map();
let busy = false;

function newJob(table, mode, file, size) {
  const id = crypto.randomBytes(6).toString('hex');
  const job = { id, table, mode, file, size, state: 'queued', rows: 0, loaded: 0, skipped: 0, message: '', started: Date.now(), columns: null };
  jobs.set(id, job);
  return job;
}

function cleanName(raw) {
  const n = oracleName(raw, '');
  if (!n || n.startsWith('ASKIQ_')) throw Object.assign(new Error('Choose another table name (letters, numbers, _ ; not starting with ASKIQ_)'), { status: 400 });
  return n;
}

function describeColumn(c) {
  if (!c.values || !c.values.length) return null;
  return `values: ${c.values.join(', ')}`.slice(0, 1000);
}

async function run(job, deps) {
  const { withApp, roUser, onCatalogChange } = deps;
  busy = true;
  const skippedFile = path.join(path.dirname(job.file), `${job.table}.skipped.csv`);
  try {
    job.state = 'profiling'; job.message = 'Reading the file to detect column types...';
    const prof = await profileFile(job.file);
    job.rows = prof.rows; job.skipped = prof.badRows;
    job.columns = prof.columns.map((c) => ({ name: c.name, type: c.type, hide: c.hide, why: c.why }));
    if (!prof.rows) throw new Error('No data rows found under the header line.');

    await withApp(async (conn, oracledb) => {
      const exists = (await conn.execute('SELECT COUNT(*) AS N FROM user_tables WHERE table_name = :n', { n: job.table }, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows[0].N > 0;
      let cols = prof.columns;
      let order = cols.map((c, i) => i);            // CSV position of each table column
      if (job.mode === 'create' && exists) throw new Error(`Table ${job.table} already exists - choose "Replace" or "Append", or another name.`);
      if (job.mode === 'append') {
        if (!exists) throw new Error(`Table ${job.table} does not exist - choose "Create".`);
        const tc = (await conn.execute('SELECT column_name, data_type FROM user_tab_columns WHERE table_name = :n ORDER BY column_id', { n: job.table }, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows;
        const pos = new Map(prof.header.map((h, i) => [h, i]));
        const missing = tc.filter((c) => !pos.has(c.COLUMN_NAME)).map((c) => c.COLUMN_NAME);
        if (missing.length === tc.length) throw new Error('None of the CSV columns match the table columns.');
        const byName = new Map(prof.columns.map((c) => [c.name, c]));
        cols = tc.filter((c) => pos.has(c.COLUMN_NAME)).map((c) => {
          const p = byName.get(c.COLUMN_NAME);
          const type = c.DATA_TYPE === 'DATE' || c.DATA_TYPE.startsWith('TIMESTAMP') ? 'DATE' : c.DATA_TYPE === 'NUMBER' ? 'NUMBER' : c.DATA_TYPE === 'CLOB' ? 'CLOB' : 'VARCHAR2';
          if (type === 'DATE' && p.type !== 'DATE') throw new Error(`Column ${c.COLUMN_NAME} is a DATE in the table but the file has non-date values (${p.why || p.samples[0]}).`);
          if (type === 'NUMBER' && p.type !== 'NUMBER' && p.nonEmpty) throw new Error(`Column ${c.COLUMN_NAME} is a NUMBER in the table but the file has text values (${p.why || p.samples[0]}).`);
          return { ...p, type };
        });
        order = cols.map((c) => pos.get(c.name));
      } else {
        if (exists) { job.message = `Dropping old ${job.table}...`; await conn.execute(`DROP TABLE ${job.table} PURGE`); }
        job.state = 'creating'; job.message = `Creating table ${job.table}...`;
        await conn.execute(`CREATE TABLE ${job.table} (\n  ${cols.map((c) => `${c.name} ${c.type}`).join(',\n  ')}\n)`);
      }

      job.state = 'loading'; job.message = 'Loading rows...';
      const conv = cols.map(converter);
      const direct = job.mode !== 'append';
      const sql = `INSERT ${direct ? '/*+ APPEND_VALUES */ ' : ''}INTO ${job.table} (${cols.map((c) => c.name).join(', ')}) VALUES (${cols.map((c, i) => (c.type === 'DATE' ? `TO_DATE(:${i + 1}, 'YYYY-MM-DD HH24:MI:SS')` : `:${i + 1}`)).join(', ')})`;
      const bindDefs = cols.map((c) => (c.type === 'NUMBER' ? { type: oracledb.NUMBER } : c.type === 'DATE' ? { type: oracledb.STRING, maxSize: 19 }
        : c.type === 'CLOB' ? { type: oracledb.CLOB } : { type: oracledb.STRING, maxSize: 4000 }));
      const width = prof.header.length;
      const skipped = [];
      let batch = [];
      let first = true;
      const flush = async () => {
        if (!batch.length) return;
        const r = await conn.executeMany(sql, batch, { bindDefs, batchErrors: !direct, autoCommit: true });
        const errs = (r && r.batchErrors) || [];
        job.loaded += batch.length - errs.length;
        if (errs.length) { job.skipped += errs.length; job.lastError = errs[0].message.split('\n')[0]; }
        batch = [];
        job.message = `Loading rows... ${job.loaded.toLocaleString('en-IN')} of ${job.rows.toLocaleString('en-IN')}`;
      };
      await eachRow(job.file, async (r) => {
        if (first) { first = false; return; }
        if (r.length !== width) { if (skipped.length < 5000) skipped.push(r); return; }
        batch.push(order.map((p, i) => conv[i](r[p])));
        if (batch.length >= 5000) await flush();
      }, prof.lineMode);
      await flush();
      if (skipped.length) {
        fs.writeFileSync(skippedFile, skipped.map((r) => r.map((v) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')).join('\n'));
      }

      job.state = 'finishing'; job.message = 'Granting read-only access and adding to the catalog...';
      await conn.execute(`GRANT SELECT ON ${job.table} TO ${roUser}`);
      const rows = (await conn.execute(`SELECT COUNT(*) AS N FROM ${job.table}`, [], { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows[0].N;
      const presets = Object.fromEntries(prof.columns.map((c) => [c.name, { hidden: !!c.hide, description: describeColumn(c) }]));
      await catalogdb.upsertTable(conn, job.table, { source: 'CSV', rows, presets });
      job.tableRows = rows;
    });
    job.state = 'done';
    job.message = `Done: ${job.loaded.toLocaleString('en-IN')} rows loaded into ${job.table}${job.skipped ? `, ${job.skipped} rows skipped (wrong number of columns${job.lastError ? ` / ${job.lastError}` : ''})` : ''}.`;
    try { fs.rmSync(job.file, { force: true }); } catch (e) { /* ignore */ }
    if (onCatalogChange) await onCatalogChange();
  } catch (e) {
    job.state = 'error';
    job.message = String(e.message || e).split('\n')[0];
  } finally {
    job.finished = Date.now();
    busy = false;
  }
}

/* Saves the uploaded body to disk, then starts the job. */
function start({ req, table, mode, uploadDir, maxBytes }, deps) {
  return new Promise((resolve, reject) => {
    if (busy) { reject(Object.assign(new Error('Another import is running - wait for it to finish.'), { status: 409 })); return; }
    if (!['create', 'replace', 'append'].includes(mode)) { reject(Object.assign(new Error('mode must be create, replace or append'), { status: 400 })); return; }
    let name;
    try { name = cleanName(table); } catch (e) { reject(e); return; }
    fs.mkdirSync(uploadDir, { recursive: true });
    const file = path.join(uploadDir, `${name}.${Date.now()}.csv`);
    const out = fs.createWriteStream(file, { mode: 0o600 });
    let size = 0;
    let failed = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes && !failed) {
        failed = true;
        req.unpipe(out); out.destroy(); fs.rm(file, { force: true }, () => {});
        reject(Object.assign(new Error(`File is larger than ${Math.round(maxBytes / 1048576)} MB`), { status: 413 }));
      }
    });
    req.on('aborted', () => { failed = true; out.destroy(); fs.rm(file, { force: true }, () => {}); });
    out.on('error', (e) => { if (!failed) { failed = true; reject(e); } });
    out.on('finish', () => {
      if (failed) return;
      const job = newJob(name, mode, file, size);
      resolve(job);
      setImmediate(() => run(job, deps));
    });
    req.pipe(out);
  });
}

/* ------------------------------------------------------------------ upload in pieces
   For web servers with a small request size limit: the browser sends the file in numbered pieces (gzip-compressed
   when the browser can), they are appended in order, then the same import job runs on the assembled file. */
const zlib = require('zlib');
const uploads = new Map();

function beginUpload({ table, mode, size, uploadDir }) {
  if (busy) throw Object.assign(new Error('Another import is running - wait for it to finish.'), { status: 409 });
  if (!['create', 'replace', 'append'].includes(mode)) throw Object.assign(new Error('mode must be create, replace or append'), { status: 400 });
  const name = cleanName(table);
  fs.mkdirSync(uploadDir, { recursive: true });
  const id = crypto.randomBytes(8).toString('hex');
  const file = path.join(uploadDir, `${name}.${Date.now()}.csv`);
  fs.writeFileSync(file, '', { mode: 0o600 });
  uploads.set(id, { id, table: name, mode, file, next: 0, bytes: 0, expected: Number(size) || 0, started: Date.now() });
  return { uploadId: id, table: name };
}

function addPiece(id, seq, body, gzip, maxBytes) {
  const u = uploads.get(id);
  if (!u) throw Object.assign(new Error('Upload not found (the server may have restarted) - start again.'), { status: 404 });
  if (seq < u.next) return { next: u.next, bytes: u.bytes };                    // repeated piece: already have it
  if (seq !== u.next) throw Object.assign(new Error(`Expected piece ${u.next}, got ${seq}`), { status: 409 });
  const data = gzip ? zlib.gunzipSync(body) : body;
  if (u.bytes + data.length > maxBytes) throw Object.assign(new Error(`File is larger than ${Math.round(maxBytes / 1048576)} MB`), { status: 413 });
  fs.appendFileSync(u.file, data);
  u.bytes += data.length;
  u.next += 1;
  return { next: u.next, bytes: u.bytes };
}

function finishUpload(id, deps) {
  const u = uploads.get(id);
  if (!u) throw Object.assign(new Error('Upload not found - start again.'), { status: 404 });
  if (u.expected && u.bytes !== u.expected) throw Object.assign(new Error(`Upload incomplete: ${u.bytes} of ${u.expected} bytes`), { status: 400 });
  if (busy) throw Object.assign(new Error('Another import is running - wait for it to finish.'), { status: 409 });
  uploads.delete(id);
  const job = newJob(u.table, u.mode, u.file, u.bytes);
  setImmediate(() => run(job, deps));
  return job;
}

module.exports = { start, jobs, run, newJob, cleanName, isBusy: () => busy, beginUpload, addPiece, finishUpload };
