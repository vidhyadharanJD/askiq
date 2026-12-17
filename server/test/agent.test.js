const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { ask, parseReply, systemPrompt } = require('../src/agent');
const catalogLib = require('../src/catalog');

const catalog = catalogLib.load(path.join(__dirname, '..', '..', 'catalog', 'demo.json'));

function fakeLlm(replies) {
  const seen = [];
  return { seen, chat: async (system, messages) => { seen.push(messages.map((m) => m.content)); return replies.shift() || 'ANSWER:\nnothing left'; } };
}

test('parseReply understands SQL, ANSWER, fences and bare SELECT', () => {
  assert.deepStrictEqual(parseReply('SQL:\nSELECT 1 FROM dual'), { type: 'sql', text: 'SELECT 1 FROM dual' });
  assert.deepStrictEqual(parseReply('ANSWER:\nSales were ₹10 lakh.'), { type: 'answer', text: 'Sales were ₹10 lakh.' });
  assert.strictEqual(parseReply('Here you go:\n```sql\nSELECT 2 FROM dual\n```').type, 'sql');
  assert.strictEqual(parseReply('select 3 from dual').type, 'sql');
  assert.strictEqual(parseReply('**SQL:**\nSELECT 4 FROM dual\nANSWER: made up').text, 'SELECT 4 FROM dual');
  assert.strictEqual(parseReply('<think>hmm</think>ANSWER: ok').text, 'ok');
  assert.strictEqual(parseReply('Hello!').type, 'answer');
});

test('runs SQL, feeds results back, returns answer and table', async () => {
  const llm = fakeLlm(['SQL:\nSELECT store_code, SUM(net_amount) AS s FROM aiq_sales GROUP BY store_code', 'ANSWER:\nCHN01 is the top store.']);
  const ran = [];
  const runQuery = async (sql) => { ran.push(sql); return { columns: ['STORE_CODE', 'S'], rows: [['CHN01', 100], ['MDU01', 50]], truncated: false, ms: 3 }; };
  const events = [];
  const r = await ask({ question: 'top store?' }, { llm, runQuery, catalog, schema: 'ASKIQ', today: '2026-12-17' }, (e) => events.push(e));
  assert.strictEqual(r.answer, 'CHN01 is the top store.');
  assert.strictEqual(ran.length, 1);
  assert.deepStrictEqual(r.table.rows[0], ['CHN01', 100]);
  assert.ok(llm.seen[1].some((m) => m.includes('CHN01 | 100')), 'results were shown to the model');
  assert.ok(events.some((e) => e.t === 'sql' && e.rows === 2));
});

test('blocked and failing SQL go back to the model to fix', async () => {
  const llm = fakeLlm(['SQL:\nDELETE FROM aiq_sales', 'SQL:\nSELECT bad_col FROM aiq_sales', 'SQL:\nSELECT COUNT(*) n FROM aiq_sales', 'ANSWER:\n42 sales.']);
  let calls = 0;
  const runQuery = async () => { calls += 1; if (calls === 1) throw new Error('ORA-00904: "BAD_COL": invalid identifier'); return { columns: ['N'], rows: [[42]], truncated: false, ms: 1 }; };
  const r = await ask({ question: 'how many?' }, { llm, runQuery, catalog, schema: 'ASKIQ' });
  assert.strictEqual(r.answer, '42 sales.');
  assert.strictEqual(calls, 2, 'the DELETE never reached the database');
  assert.match(r.steps[0].error, /SELECT/);
  assert.match(r.steps[1].error, /ORA-00904/);
  assert.ok(llm.seen[1].at(-1).includes('QUERY REJECTED'));
  assert.ok(llm.seen[2].at(-1).includes('ORACLE ERROR'));
});

test('stops after maxSteps and forces an answer', async () => {
  const llm = fakeLlm(['SQL:\nSELECT 1 FROM dual', 'SQL:\nSELECT 2 FROM dual', 'ANSWER:\nDone with what I have.']);
  const runQuery = async () => ({ columns: ['X'], rows: [[1]], truncated: false, ms: 1 });
  const r = await ask({ question: 'q' }, { llm, runQuery, catalog, schema: 'ASKIQ', maxSteps: 2 });
  assert.strictEqual(r.answer, 'Done with what I have.');
  assert.ok(llm.seen[2].at(-1).includes('No more queries'));
});

test('history is passed for follow-up questions', async () => {
  const llm = fakeLlm(['ANSWER:\nok']);
  await ask({ question: 'and last year?', history: [{ q: 'sales this year?', a: '₹5 crore' }] }, { llm, runQuery: async () => null, catalog, schema: 'ASKIQ' });
  assert.deepStrictEqual(llm.seen[0].slice(0, 2), ['sales this year?', 'ANSWER:\n₹5 crore']);
  assert.match(llm.seen[0][2], /QUESTION: and last year\?$/);
});

test('system prompt has the tables, notes and today, and stays the same for every question (cache)', () => {
  const p = systemPrompt(catalog, '2026-12-17');
  for (const s of ['AIQ_SALES', 'NET_AMOUNT', 'BUSINESS NOTES', '2026-12-17', 'FETCH FIRST']) assert.ok(p.includes(s), s);
  assert.ok(!p.includes('SOLVED EXAMPLES'), 'examples go with the question, not in the fixed instructions');
  assert.ok(p.length < 16000, `prompt is ${p.length} chars - keep it small for CPU models`);
});

test('rupee amounts are written the Indian way', () => {
  const { rupees } = require('../src/agent');
  assert.strictEqual(rupees('Chennai: ₹70,185,178 and Pune ₹4,56,789.5 and ₹45678'), 'Chennai: ₹7.02 crore and Pune ₹4.57 lakh and ₹45,678');
  assert.strictEqual(rupees('₹7.02 crore stays'), '₹7.02 crore stays');
  assert.strictEqual(rupees('Rs. 1,20,00,000'), '₹1.20 crore');
});

test('the most similar examples are picked for each question', () => {
  const { pickExamples, withExamples } = require('../src/agent');
  const c = { examples: [
    { q: 'Total sales by store last month', sql: 'S1' }, { q: 'Products below reorder level', sql: 'S2' },
    { q: 'Top salespeople in October', sql: 'S3' }, { q: 'Show pending orders', sql: 'S4' }, { q: 'no sql here' },
  ] };
  assert.deepStrictEqual(pickExamples(c, 'which products are below the reorder level in Madurai?', 1).map((e) => e.sql), ['S2']);
  assert.deepStrictEqual(pickExamples(c, 'pending orders for Chennai', 2).map((e) => e.sql), ['S4', 'S1']);
  assert.strictEqual(pickExamples(c, 'xyz', 3).length, 3, 'falls back to the first ones');
  assert.match(withExamples('q?', pickExamples(c, 'salespeople', 1)), /Q: Top salespeople in October\nSQL:\nS3\n\nQUESTION: q\?$/);
});

test('answers never show table names, column names, SQL or errors', () => {
  const { humanize } = require('../src/agent');
  const c = { tables: [{ name: 'AIQ_SALES', columns: [{ name: 'NET_AMOUNT' }, { name: 'STORE_CODE' }] }] };
  assert.strictEqual(
    humanize('No data was found. The column "OTN" does not exist in the AIQ_SALES table. Please check the column names in the TABLES list.', c),
    'No data was found.',
  );
  assert.strictEqual(humanize('Highest NET_AMOUNT was at CHN01 (STORE_CODE).', c), 'Highest net amount was at CHN01 (store code).');
  assert.match(humanize('ORA-00904: invalid identifier', c), /couldn't find that information/);
  assert.strictEqual(humanize('Sales were ₹7.02 crore in November.', c), 'Sales were ₹7.02 crore in November.');
  assert.strictEqual(humanize('| Store | Sales |\n|---|---|\n| CHN01 | 10 |', c), '| Store | Sales |\n|---|---|\n| CHN01 | 10 |');
});
