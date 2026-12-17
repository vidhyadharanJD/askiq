const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CsvParser, columnNames, profileFile, converter } = require('../src/csv');

function parse(text, chunk = 3, lineMode = false) {
  const rows = [];
  const p = new CsvParser((r) => rows.push(r), ',', lineMode);
  for (let i = 0; i < text.length; i += chunk) p.push(text.slice(i, i + chunk));
  p.end();
  return rows;
}
const tmp = (name, text) => { const f = path.join(os.tmpdir(), `askiq-${process.pid}-${name}`); fs.writeFileSync(f, text); return f; };

test('parser: quotes, escaped quotes, commas and new lines inside quotes, CRLF split across chunks, BOM', () => {
  const t = '\uFEFFa,b,c\r\n1,"x, y","he said ""hi"""\r\n2,"line1\nline2",\r\n\r\n3,,last';
  for (const n of [1, 2, 3, 7, 1000]) {
    assert.deepStrictEqual(parse(t, n), [['a', 'b', 'c'], ['1', 'x, y', 'he said "hi"'], ['2', 'line1\nline2', ''], ['3', '', 'last']], `chunk ${n}`);
  }
});

test('line mode keeps a stray quote as text instead of swallowing the next lines', () => {
  const t = 'a,b\n1,"broken\n2,ok\n3,"fine"\n';
  assert.deepStrictEqual(parse(t, 4, true), [['a', 'b'], ['1', '"broken'], ['2', 'ok'], ['3', 'fine']]);
  assert.strictEqual(parse(t, 4, false).length, 2, 'strict mode swallows - that is why line mode exists');
});

test('column names become valid, unique Oracle names', () => {
  assert.deepStrictEqual(columnNames(['Order No', 'SIZE', 'size', '1st value', '', 'BLACKBAND_1__VALUE', 'Date']),
    ['ORDER_NO', 'SIZE_', 'SIZE__2', 'C_1ST_VALUE', 'COL_5', 'BLACKBAND_1_VALUE', 'DATE_']);
});

test('profile: numbers, Indian dates, DD-MON dates, codes with leading zeros, personal and empty columns', async () => {
  const rows = ['ID,ORDER_DATE,START_AT,AMOUNT,CODE,CUSTOMER_MOBILENO,EMPTY,IMG,STATUS,QTY'];
  for (let i = 1; i <= 50; i += 1) rows.push(`${i},${String((i % 28) + 1).padStart(2, '0')}-0${(i % 9) + 1}-24,01-DEC-2026 00:00:00,${i * 10.5},0${i},98400${String(i).padStart(5, '0')},,https://x/${i}.jpg,${i % 2 ? 'OPEN' : 'CLOSED'},${i === 7 ? 'NA' : i}`);
  rows.push('bad,row');
  const p = await profileFile(tmp('p.csv', rows.join('\n')));
  const by = Object.fromEntries(p.columns.map((c) => [c.name, c]));
  assert.strictEqual(p.rows, 50); assert.strictEqual(p.badRows, 1);
  assert.strictEqual(by.ID.type, 'NUMBER');
  assert.strictEqual(by.ORDER_DATE.type, 'DATE'); assert.strictEqual(by.ORDER_DATE.dateFmt, 'DMY');
  assert.strictEqual(by.START_AT.type, 'DATE'); assert.strictEqual(by.START_AT.dateFmt, 'DMON');
  assert.strictEqual(by.AMOUNT.type, 'NUMBER');
  assert.match(by.CODE.type, /^VARCHAR2/, 'leading zeros stay text');
  assert.strictEqual(by.CUSTOMER_MOBILENO.hide, 'personal data');
  assert.match(by.CUSTOMER_MOBILENO.type, /^VARCHAR2/);
  assert.strictEqual(by.EMPTY.hide, 'always empty');
  assert.strictEqual(by.IMG.hide, 'links / images');
  assert.deepStrictEqual(by.STATUS.values, ['CLOSED', 'OPEN']);
  assert.match(by.QTY.why, /not a number: "NA"/);
  assert.strictEqual(converter(by.ORDER_DATE)('05-07-20'), '2020-07-05 00:00:00');
  assert.strictEqual(converter(by.START_AT)('31-DEC-2026 13:05:00'), '2026-12-31 13:05:00');
  assert.strictEqual(converter(by.AMOUNT)(' 12.5 '), 12.5);
  assert.strictEqual(converter(by.AMOUNT)(''), null);
});

test('profile switches to line mode when quotes are broken', async () => {
  const lines = ['A,B,C', '1,"oops,x'];
  for (let i = 0; i < 300; i += 1) lines.push(`${i},v${i},w`);
  const p = await profileFile(tmp('q.csv', lines.join('\r\n')));
  assert.strictEqual(p.lineMode, true);
  assert.strictEqual(p.rows, 300);
  assert.strictEqual(p.badRows, 1);
});
