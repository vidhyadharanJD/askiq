/* CSV import helpers: a streaming parser (quotes, "" escapes, new lines inside quotes, CRLF, BOM),
   Oracle-safe column names, and type detection (NUMBER / DATE / VARCHAR2 / CLOB) from every value in the file. */
const fs = require('fs');

/* ------------------------------------------------------------------ streaming parser */
class CsvParser {
  /* lineMode: a quote cannot span lines (for exports with stray quotes); an unclosed quote is kept as text. */
  constructor(onRow, delimiter = ',', lineMode = false) {
    this.onRow = onRow;
    this.d = delimiter;
    this.lineMode = lineMode;
    this.field = '';
    this.row = [];
    this.inQuotes = false;
    this.quotePending = false;   // saw a quote inside quotes: either "" or the closing quote
    this.started = false;
  }

  push(chunk) {
    let s = chunk;
    if (!this.started) { this.started = true; if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1); }
    const n = s.length;
    let i = 0;
    while (i < n) {
      const c = s[i];
      if (this.inQuotes) {
        if (this.quotePending) {
          this.quotePending = false;
          if (c === '"') { this.field += '"'; i += 1; continue; }
          this.inQuotes = false;               // closing quote; fall through to handle c normally
        } else if (c === '"') { this.quotePending = true; i += 1; continue; } else if (this.lineMode && (c === '\n' || c === '\r')) {
          this.field = `"${this.field}`;           // unclosed quote on this line: keep it as text, end the row
          this.inQuotes = false;
        } else {
          let j = i;                             // fast path: copy up to the next quote (or line end in line mode)
          while (j < n && s[j] !== '"' && !(this.lineMode && (s[j] === '\n' || s[j] === '\r'))) j += 1;
          this.field += s.slice(i, j); i = j;
          continue;
        }
      }
      if (c === '"' && this.field === '') { this.inQuotes = true; i += 1; continue; }
      if (c === this.d) { this.row.push(this.field); this.field = ''; i += 1; continue; }
      if (c === '\n' || c === '\r') {
        if (c === '\r' && s[i + 1] === '\n') i += 1;
        this.endRow();
        i += 1;
        continue;
      }
      // fast path: plain text up to the next delimiter / newline
      let j = i;
      while (j < n) { const x = s[j]; if (x === this.d || x === '\n' || x === '\r') break; j += 1; }
      this.field += s.slice(i, j);
      i = j;
    }
  }

  endRow() {
    this.row.push(this.field);
    this.field = '';
    const r = this.row;
    this.row = [];
    if (r.length === 1 && r[0] === '') return;   // blank line
    this.onRow(r);
  }

  end() {
    if (this.quotePending) { this.inQuotes = false; this.quotePending = false; }
    if (this.field !== '' || this.row.length) this.endRow();
  }
}

/* Streams a file through the parser. onRow may return a promise (back-pressure for loading). */
async function eachRow(file, onRow, lineMode = false, stats = null) {
  const stream = fs.createReadStream(file, { encoding: 'utf8', highWaterMark: 1 << 20 });
  let pending = [];
  const p = new CsvParser((r) => pending.push(r), ',', lineMode);
  for await (const chunk of stream) {
    if (stats) { let k = -1; while ((k = chunk.indexOf('\n', k + 1)) >= 0) stats.lines += 1; }
    p.push(chunk);
    if (pending.length) { const rows = pending; pending = []; for (const r of rows) await onRow(r); }
  }
  p.end();
  for (const r of pending) await onRow(r);
}

/* ------------------------------------------------------------------ names */
const RESERVED = new Set(('ACCESS ADD ALL ALTER AND ANY AS ASC AUDIT BETWEEN BY CHAR CHECK CLUSTER COLUMN COMMENT COMPRESS CONNECT '
  + 'CREATE CURRENT DATE DECIMAL DEFAULT DELETE DESC DISTINCT DROP ELSE EXCLUSIVE EXISTS FILE FLOAT FOR FROM GRANT GROUP '
  + 'HAVING IDENTIFIED IMMEDIATE IN INCREMENT INDEX INITIAL INSERT INTEGER INTERSECT INTO IS LEVEL LIKE LOCK LONG MAXEXTENTS '
  + 'MINUS MLSLABEL MODE MODIFY NOAUDIT NOCOMPRESS NOT NOWAIT NULL NUMBER OF OFFLINE ON ONLINE OPTION OR ORDER PCTFREE PRIOR '
  + 'PUBLIC RAW RENAME RESOURCE REVOKE ROW ROWID ROWNUM ROWS SELECT SESSION SET SHARE SIZE SMALLINT START SUCCESSFUL SYNONYM '
  + 'SYSDATE TABLE THEN TO TRIGGER UID UNION UNIQUE UPDATE USER VALIDATE VALUES VARCHAR VARCHAR2 VIEW WHENEVER WHERE WITH '
  + 'BEGIN END CALL EXECUTE MERGE TRUNCATE').split(' '));

function oracleName(raw, fallback = 'COL') {
  let n = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9_]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  if (!n) n = fallback;
  if (!/^[A-Z]/.test(n)) n = `C_${n}`;
  if (RESERVED.has(n)) n = `${n}_`;
  return n.slice(0, 128);
}

function columnNames(header) {
  const seen = new Map();
  return header.map((h, i) => {
    let n = oracleName(h, `COL_${i + 1}`);
    if (seen.has(n)) { const k = seen.get(n) + 1; seen.set(n, k); n = `${n.slice(0, 120)}_${k}`; } else seen.set(n, 1);
    return n;
  });
}

/* ------------------------------------------------------------------ type detection */
const MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const pad = (x) => String(x).padStart(2, '0');
const year = (y) => (y.length === 2 ? (Number(y) < 50 ? 2000 + Number(y) : 1900 + Number(y)) : Number(y));
function okDate(y, m, d, hh = 0, mi = 0, ss = 0) {
  if (m < 1 || m > 12 || d < 1 || d > 31 || hh > 23 || mi > 59 || ss > 59 || y < 1000 || y > 9999) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)} ${pad(hh)}:${pad(mi)}:${pad(ss)}`;
}
/* Each parser turns text into 'YYYY-MM-DD HH24:MI:SS' or null. Order = preference (Indian day-first before month-first). */
const TIME = '(?:[ T](\\d{1,2}):(\\d{2})(?::(\\d{2}))?(?:\\.\\d+)?)?';
const DATE_PARSERS = {
  YMD: (v) => { const m = v.match(new RegExp(`^(\\d{4})[-/](\\d{1,2})[-/](\\d{1,2})${TIME}$`)); return m && okDate(+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)); },
  DMON: (v) => { const m = v.match(new RegExp(`^(\\d{1,2})[- ]([A-Za-z]{3})[- ](\\d{2}|\\d{4})${TIME}$`)); return m && MON[m[2].toUpperCase()] && okDate(year(m[3]), MON[m[2].toUpperCase()], +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)); },
  DMY: (v) => { const m = v.match(new RegExp(`^(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{2}|\\d{4})${TIME}$`)); return m && okDate(year(m[3]), +m[2], +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)); },
  MDY: (v) => { const m = v.match(new RegExp(`^(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{2}|\\d{4})${TIME}$`)); return m && okDate(year(m[3]), +m[1], +m[2], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)); },
};
const DATE_ORDER = ['YMD', 'DMON', 'DMY', 'MDY'];
const NUM = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;
const TEXT_NAMES = /(MOBILE|PHONE|PINCODE|PIN_CODE|ZIP|POSTAL|GSTIN|PAN_NO|AADHA|ACCOUNT|IFSC)/;
const PRIVATE_NAMES = /(MOBILE|PHONE|EMAIL|E_MAIL|AADHA|PAN_NO|PASSPORT|ACCOUNT_NO|IFSC)/;

class Profiler {
  constructor(names) {
    this.names = names;
    this.cols = names.map((name) => ({
      name, nonEmpty: 0, maxBytes: 0, num: !TEXT_NAMES.test(name), maxDigits: 0, maxScale: 0,
      dates: new Set(DATE_ORDER), urls: 0, samples: new Set(), notNum: null, notDate: null, distinct: new Set(), manyValues: false,
    }));
    this.rows = 0;
    this.badRows = 0;
  }

  add(row) {
    if (row.length !== this.cols.length) { this.badRows += 1; return; }
    this.rows += 1;
    for (let i = 0; i < this.cols.length; i += 1) {
      const v = (row[i] || '').trim();
      if (!v) continue;
      const c = this.cols[i];
      c.nonEmpty += 1;
      const b = Buffer.byteLength(v, 'utf8');
      if (b > c.maxBytes) c.maxBytes = b;
      if (c.samples.size < 5) c.samples.add(v.length > 60 ? `${v.slice(0, 57)}...` : v);
      if (!c.manyValues) { if (v.length > 40) c.manyValues = true; else { c.distinct.add(v); if (c.distinct.size > 12) c.manyValues = true; } }
      if (c.num) {
        if (!NUM.test(v) || (/^[-+]?0\d/.test(v))) { c.num = false; c.notNum = v.slice(0, 40); }
        else {
          const [ip, fp = ''] = v.replace(/^[-+]/, '').replace(/[eE].*$/, '').split('.');
          const digits = ip.replace(/^0+/, '').length + fp.length;
          if (digits > c.maxDigits) c.maxDigits = digits;
          if (fp.length > c.maxScale) c.maxScale = fp.length;
          if (digits > 15) c.num = false;
        }
      }
      if (c.dates.size) {
        for (const k of [...c.dates]) if (!DATE_PARSERS[k](v)) c.dates.delete(k);
        if (!c.dates.size) c.notDate = v.slice(0, 40);
      }
      if (/^https?:\/\//i.test(v)) c.urls += 1;
    }
  }

  /* Final column definitions. */
  result() {
    return this.cols.map((c) => {
      let type;
      let dateFmt = null;
      if (!c.nonEmpty) type = 'VARCHAR2(100)';
      else if (c.num) type = 'NUMBER';
      else if (c.dates.size) { dateFmt = DATE_ORDER.find((k) => c.dates.has(k)); type = 'DATE'; } else if (c.maxBytes > 4000) type = 'CLOB';
      else type = `VARCHAR2(${Math.min(4000, Math.max(10, Math.ceil((c.maxBytes * 1.25) / 10) * 10))})`;
      let hide = null;
      if (!c.nonEmpty) hide = 'always empty';
      else if (PRIVATE_NAMES.test(c.name)) hide = 'personal data';
      else if (c.urls >= c.nonEmpty * 0.8) hide = 'links / images';
      else if (this.rows >= 1000 && c.nonEmpty < this.rows * 0.002) hide = 'almost always empty';
      const values = !c.manyValues && c.nonEmpty && type !== 'DATE' ? [...c.distinct].sort() : null;   // few distinct values: tell the model
      let why = null;                           // why a column that looks like numbers/dates was kept as text
      if (type.startsWith('VARCHAR2') && c.nonEmpty && c.notDate && /^\d{1,4}[-/.]/.test([...c.samples][0] || '')) why = `not a date: "${c.notDate}"`;
      else if (type.startsWith('VARCHAR2') && c.nonEmpty && c.notNum && NUM.test([...c.samples][0] || '')) why = `not a number: "${c.notNum}"`;
      return { name: c.name, type, dateFmt, nonEmpty: c.nonEmpty, samples: [...c.samples], values, hide, why };
    });
  }
}

/* Value converters used while loading. */
function converter(col) {
  if (col.type === 'NUMBER') return (v) => { v = (v || '').trim(); return v ? Number(v) : null; };
  if (col.type === 'DATE') { const p = DATE_PARSERS[col.dateFmt]; return (v) => { v = (v || '').trim(); return v ? p(v) : null; }; }
  return (v) => (v === undefined || v === '' ? null : v);
}

async function profileWith(file, lineMode) {
  let names = null;
  let prof = null;
  let maxField = 0;
  const stats = { lines: 0 };
  await eachRow(file, (r) => {
    for (const v of r) if (v.length > maxField) maxField = v.length;
    if (!names) { names = columnNames(r); prof = new Profiler(names); return; }
    prof.add(r);
  }, lineMode, stats);
  if (!names) throw new Error('The file is empty');
  return { header: names, columns: prof.result(), rows: prof.rows, badRows: prof.badRows, lineMode, maxField, lines: stats.lines };
}

/* Reads the whole file once to decide column types. If quotes look broken (a quoted value swallowing thousands of
   lines or many rows with the wrong number of columns), it reads again treating each line as one row. */
async function profileFile(file) {
  const strict = await profileWith(file, false);
  const records = strict.rows + strict.badRows;
  const suspicious = strict.maxField >= 100000 || strict.badRows > Math.max(10, strict.rows * 0.001)
    || (strict.lines > 20 && records < (strict.lines - 1) * 0.98);   // far fewer records than lines: a quote swallowed lines
  if (!suspicious) return strict;
  const lines = await profileWith(file, true);
  return lines.rows > strict.rows ? lines : strict;   // keep whichever reads more good rows
}

module.exports = { CsvParser, eachRow, oracleName, columnNames, Profiler, profileFile, converter, DATE_PARSERS };
