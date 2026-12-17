const test = require('node:test');
const assert = require('node:assert');
const { checkSql, cleanSql } = require('../src/sqlguard');

const allowed = new Set(['AIQ_SALES', 'AIQ_STORES', 'AIQ_MONTHLY_STORE_SALES_V']);

test('accepts plain selects, CTEs, joins and fenced SQL', () => {
  assert.ok(checkSql('SELECT COUNT(*) FROM aiq_sales', allowed).ok);
  assert.ok(checkSql('select s.store_name, sum(x.net_amount) from aiq_sales x join aiq_stores s on s.store_code = x.store_code group by s.store_name', allowed).ok);
  assert.ok(checkSql('WITH m AS (SELECT store_code, SUM(net_amount) n FROM aiq_sales GROUP BY store_code) SELECT * FROM m JOIN aiq_stores s ON s.store_code = m.store_code', allowed).ok);
  assert.ok(checkSql('```sql\nSELECT * FROM aiq_sales FETCH FIRST 5 ROWS ONLY;\n```', allowed).ok);
  assert.ok(checkSql('SELECT * FROM askiq.aiq_sales', allowed, 'ASKIQ').ok);
  assert.ok(checkSql("SELECT 'delete me; drop table x' AS t FROM dual", allowed).ok, 'keywords inside quotes are fine');
  assert.ok(checkSql('SELECT last_updated FROM aiq_sales', allowed).ok, 'UPDATE inside a column name is fine');
  assert.strictEqual(cleanSql('SQL:\nSELECT 1 FROM dual;'), 'SELECT 1 FROM dual');
});

test('rejects writes, PL/SQL, dictionary, other tables, multiple statements', () => {
  for (const s of [
    'DELETE FROM aiq_sales',
    'UPDATE aiq_sales SET net_amount = 0',
    'SELECT 1 FROM dual; DROP TABLE aiq_sales',
    'BEGIN NULL; END;',
    'SELECT * FROM all_users',
    'SELECT * FROM v$session',
    'SELECT * FROM sys.dual',
    'SELECT * FROM aiq_secret_table',
    'SELECT * FROM hr.aiq_sales',
    'SELECT dbms_random.value FROM dual',
    'SELECT * FROM aiq_sales FOR UPDATE',
    'SELECT * FROM aiq_sales@otherdb',
    'TRUNCATE TABLE aiq_sales',
    '',
  ]) {
    const r = checkSql(s, allowed, 'ASKIQ');
    assert.strictEqual(r.ok, false, `should reject: ${s}`);
    assert.ok(r.error);
  }
});

test('hidden columns and SELECT * are refused when columns are hidden; USER_ID style names are fine', () => {
  const t = new Set(['ORD']);
  const hidden = new Set(['CUSTOMER_MOBILENO']);
  assert.ok(checkSql('SELECT user_id, created_by FROM ord', t).ok);
  assert.match(checkSql('SELECT customer_mobileno FROM ord', t, '', hidden).error, /hidden/);
  assert.match(checkSql('SELECT * FROM ord', t, '', hidden).error, /SELECT \*/);
  assert.match(checkSql('SELECT o.* FROM ord o', t, '', hidden).error, /SELECT \*/);
  assert.ok(checkSql('SELECT COUNT(*) FROM ord', t, '', hidden).ok);
  assert.strictEqual(checkSql('SELECT username FROM all_users', t).ok, false);
});
