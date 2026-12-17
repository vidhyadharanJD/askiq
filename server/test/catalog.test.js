const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const catalogLib = require('../src/catalog');
const { checkSql } = require('../src/sqlguard');
const demo = require('../src/demo');

const catalog = catalogLib.load(path.join(__dirname, '..', '..', 'catalog', 'demo.json'));

test('every example SQL passes the guard', () => {
  for (const e of catalog.examples.filter((x) => x.sql)) {
    const r = checkSql(e.sql, catalog.allowed, 'ASKIQ');
    assert.ok(r.ok, `${e.q}: ${r.error}`);
  }
});

test('catalog tables = sample objects, and catalog columns exist in the DDL', () => {
  assert.deepStrictEqual([...catalog.allowed].sort(), [...demo.OBJECTS].sort());
  const ddl = (demo.DDL.join('\n') + demo.VIEW).toUpperCase();
  for (const t of catalog.tables) for (const c of t.columns) assert.ok(new RegExp(`\\b${c.name}\\b`).test(ddl), `${t.name}.${c.name} not in DDL`);
});

test('sample data is consistent (keys match, net = gross - discount)', () => {
  const g = demo.generate();
  const stores = new Set(g.stores.map((s) => s.store_code));
  const products = new Set(g.products.map((p) => p.product_code));
  const sales = new Set(g.sales.map((s) => s.sale_id));
  const staff = new Set(g.staff.map((s) => s.staff_id));
  const customers = new Set(g.customers.map((c) => c.customer_id));
  assert.ok(g.sales.length > 10000);
  for (const s of g.sales) {
    assert.ok(stores.has(s.store_code));
    assert.ok(s.staff_id === null || staff.has(s.staff_id));
    assert.ok(s.customer_id === null || customers.has(s.customer_id));
    assert.ok(Math.abs(s.gross_amount - s.discount_amount - s.net_amount) < 0.02);
  }
  for (const l of g.lines) { assert.ok(sales.has(l.sale_id)); assert.ok(products.has(l.product_code)); }
  assert.strictEqual(new Set(g.sales.map((s) => s.invoice_no)).size, g.sales.length, 'invoice numbers unique');
  const ids = g.lines.map((l) => `${l.sale_id}/${l.line_no}`);
  assert.strictEqual(new Set(ids).size, ids.length, 'line keys unique');
  // the Madurai story is there: Sep-Nov 2026 well below Sep-Nov 2025
  const sum = (from, to) => g.sales.filter((s) => s.store_code === 'MDU01' && s.status === 'COMPLETED' && s.sale_date >= new Date(from) && s.sale_date < new Date(to)).reduce((a, s) => a + s.net_amount, 0);
  assert.ok(sum('2026-09-01', '2026-12-01') < 0.75 * sum('2025-09-01', '2025-12-01'));
  // same data every time
  assert.strictEqual(demo.generate().sales[123].net_amount, g.sales[123].net_amount);
});
