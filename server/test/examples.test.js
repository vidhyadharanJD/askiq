const test = require('node:test');
const assert = require('node:assert');
const { parseExamples } = require('../src/examples');

test('reads Question / SQL Query pairs in the formats people paste', () => {
  const text = [
    '**Example 1:**', '```', 'Question: Show all pending orders', 'SQL Query:', 'SELECT order_no', 'FROM TJD_COM.ORD_V', "WHERE prod_status = 'PENDING';", '```', '',
    'Example 2', "Question: I''m looking for a gift", 'SQL Query: SELECT sku FROM items;', '',
    '--------', 'CREATE TABLE TJD_COM.ITEMS (ID NUMBER);', '',
    'Example 3.', ' Question: Only a question', '',
    'Example 4:', 'Question: Count by status', 'SQL: SELECT status, COUNT(*) FROM ord_v GROUP BY status',
  ].join('\n');
  const ex = parseExamples(text, ['ORD_V', 'ITEMS']);
  assert.strictEqual(ex.length, 4);
  assert.deepStrictEqual(ex[0], { q: 'Show all pending orders', sql: "SELECT order_no\nFROM ORD_V\nWHERE prod_status = 'PENDING'" });
  assert.deepStrictEqual(ex[1], { q: "I'm looking for a gift", sql: 'SELECT sku FROM items' });
  assert.deepStrictEqual(ex[2], { q: 'Only a question', sql: '' });
  assert.strictEqual(ex[3].sql, 'SELECT status, COUNT(*) FROM ord_v GROUP BY status');
});
