/* The "analyst" loop: the model writes a SELECT, we run it (read-only), show it the rows, and it either asks for
   another query or gives the final answer. Same text protocol for Ollama and Claude, so both behave alike:
       SQL:\n<one SELECT>        or        ANSWER:\n<reply for the user>                                         */
const { checkSql } = require('./sqlguard');
const { toPrompt } = require('./catalog');

function systemPrompt(catalog, today) {
  return `You are AskIQ, a data analyst for a business application on an Oracle database.
You answer the user's question by querying the database, then explaining the result.

TODAY is ${today} (YYYY-MM-DD). "This month", "last month", "this year" etc. are relative to TODAY.

HOW TO REPLY - every reply is exactly ONE of these two forms, nothing before it:
1) To read data:
SQL:
<one Oracle SELECT statement>
2) When you have enough data to answer:
ANSWER:
<the answer for the user>

SQL RULES:
- Oracle SQL. ONE SELECT (or WITH ... SELECT). No semicolon. No INSERT/UPDATE/DELETE/DDL/PLSQL.
- Use ONLY the tables and columns listed below. Never guess a column name.
- Aggregate in SQL (SUM, COUNT, AVG, GROUP BY) instead of fetching many rows. Return at most 50 rows: FETCH FIRST n ROWS ONLY.
- Dates: DATE 'YYYY-MM-DD' literals, TRUNC(col,'MM'), ADD_MONTHS, TO_CHAR(col,'YYYY-MM'). Ranges as col >= DATE 'a' AND col < DATE 'b'.
- Give columns clear aliases (e.g. net_sales, invoices). Round money to 0 decimals, percentages to 1.
- If a query fails you get the Oracle error: fix it and send SQL again.
- For "why" / analysis questions, run more than one query (e.g. trend, then breakdown by category/store/staff) before answering.

ANSWER RULES:
- Use ONLY numbers from the query results. Never invent data. If results are empty, say no data was found.
- Lead with the direct answer, then 2-5 short bullets with the supporting numbers.
- Money is Indian Rupees: write like ₹12,34,567 or ₹12.3 lakh / ₹1.2 crore.
- Plain, short business language. Reply in the user's language.
- NEVER mention table names, column names, SQL, queries, databases, schemas, errors or "the TABLES list" - the user does not
  know them. Talk only about the business: orders, stores, products, customers, prices, dates.
- If the information is not available, say it simply, e.g. "I don't have OTN order details yet", and suggest
  something related the user can ask instead.

${toPrompt(catalog)}`;
}

/* Picks the examples most similar to the question (word overlap, rarer words count more), so a long list of
   examples helps without making every prompt long. Falls back to the first ones. */
const STOP = new Set('the and for with from that this what which who how many much show list give find all are was were have has our your you me my any per there their into than then them can get let tell about please also only between under over above below'.split(' '));
function words(s) { return new Set(String(s || '').toLowerCase().replace(/[^a-z0-9₹ ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.replace(/(ies|es|s)$/, ''))); }
function pickExamples(catalog, question, k) {
  const list = (catalog.examples || []).filter((e) => e.sql);
  if (!list.length || k <= 0) return [];
  const df = new Map();
  const ws = list.map((e) => { const w = words(e.q); for (const x of w) df.set(x, (df.get(x) || 0) + 1); return w; });
  const q = words(question);
  const scored = list.map((e, i) => {
    let sc = 0;
    for (const x of q) if (ws[i].has(x)) sc += Math.log(1 + list.length / df.get(x));
    return { e, sc, i };
  }).filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc || a.i - b.i);
  const out = scored.slice(0, k).map((x) => x.e);
  for (const e of list) { if (out.length >= k) break; if (!out.includes(e)) out.push(e); }
  return out;
}

function withExamples(question, examples) {
  if (!examples.length) return question;
  return `SOLVED EXAMPLES (similar questions with correct SQL - follow their style):\n\n${examples.map((e) => `Q: ${e.q}\nSQL:\n${e.sql}`).join('\n\n')}\n\nQUESTION: ${question}`;
}

/* Indian style money: ₹70,185,178 -> ₹7.02 crore, ₹4,56,789 -> ₹4.57 lakh, ₹45678 -> ₹45,678. */
function rupees(text) {
  return String(text || '').replace(/(₹|Rs\.?|INR)\s?(\d[\d,]*(?:\.\d+)?)(?![\d.,]*\d)(?!\s*(?:lakh|crore|cr\b|L\b))/gi, (m, sym, num) => {
    const n = Number(num.replace(/,/g, ''));
    if (!Number.isFinite(n)) return m;
    if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)} crore`;
    if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)} lakh`;
    return `₹${Math.round(n).toLocaleString('en-IN')}`;
  });
}

/* Safety net so answers stay in business language: drops sentences about SQL / errors / table and column names,
   turns table names into "our records" and COLUMN_NAMES into plain words ("order value"). */
const TECH = /ORA-\d|\bSQL\b|\bquer(?:y|ies)\b|\bschema\b|\bTABLES list\b|\bcolumns?\b|\btables?\b|\bdatabase\b|\binvalid identifier\b|\bdoes not exist\b/i;
function humanize(text, catalog) {
  if (!text) return text;
  const tables = (catalog.tables || []).map((t) => t.name);
  const cols = new Set((catalog.tables || []).flatMap((t) => (t.columns || []).map((c) => c.name)));
  const kept = [];
  let dropped = false;
  for (const line of String(text).split('\n')) {
    if (/^\s*\|/.test(line)) { kept.push(line); continue; }               // markdown table rows: keep
    const parts = line.split(/(?<=[.!?])\s+/);
    const ok = parts.filter((sn) => { const bad = TECH.test(sn); if (bad) dropped = true; return !bad; });
    if (ok.length || !line.trim()) kept.push(ok.join(' '));
  }
  let out = kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!out) out = dropped ? "I couldn't find that information. Could you ask it in a different way, or tell me a little more about what you need?" : text;
  for (const t of tables) out = out.replace(new RegExp(`\\b${t}\\b`, 'gi'), 'our records');
  out = out.replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g, (w) => (cols.has(w) ? w.toLowerCase().replace(/_/g, ' ') : w));
  return out;
}

/* Splits a model reply into {type:'sql'|'answer', text}. */
function parseReply(raw) {
  const text = String(raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const iSql = text.search(/(^|\n)\s*\**SQL\**\s*:/i);
  const iAns = text.search(/(^|\n)\s*\**ANSWER\**\s*:/i);
  const SQL_TAG = /^\s*\**SQL\**\s*:\s*\**\s*/i;
  const ANS_TAG = /^\s*\**ANSWER\**\s*:\s*\**\s*/i;
  const fenced = text.match(/```(?:sql|oracle)\s*([\s\S]*?)```/i);
  if (iSql >= 0 && (iAns < 0 || iSql < iAns)) {
    let s = text.slice(iSql).replace(SQL_TAG, '');
    const stop = s.search(/\n\s*\**ANSWER\**\s*:/i);
    if (stop >= 0) s = s.slice(0, stop);
    return { type: 'sql', text: s.trim() };
  }
  if (iAns >= 0) return { type: 'answer', text: text.slice(iAns).replace(ANS_TAG, '').trim() };
  if (fenced) return { type: 'sql', text: fenced[1].trim() };
  if (/^\s*(SELECT|WITH)\b/i.test(text)) return { type: 'sql', text };
  return { type: 'answer', text };
}

function cell(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  const s = String(v).replace(/\s+/g, ' ');
  return s.length > 60 ? `${s.slice(0, 57)}...` : s;
}

/* Result as a compact pipe table for the model. */
function resultText(res, maxRows) {
  if (!res.rows.length) return '(no rows)';
  const lines = [res.columns.join(' | ')];
  for (const r of res.rows.slice(0, maxRows)) lines.push(r.map(cell).join(' | '));
  const more = res.rows.length > maxRows || res.truncated;
  if (more) lines.push(`... (${res.truncated ? 'more than ' : ''}${res.rows.length} rows; only ${Math.min(maxRows, res.rows.length)} shown - aggregate if you need totals)`);
  return lines.join('\n');
}

/**
 * Runs one question. emit(event) streams progress to the browser.
 * deps: { llm, runQuery(sql) -> {columns, rows, truncated, ms}, catalog, schema, maxSteps, rowsToModel, today }
 */
async function ask({ question, history = [] }, deps, emit = () => {}) {
  const { llm, runQuery, catalog } = deps;
  const maxSteps = deps.maxSteps || 5;
  const system = systemPrompt(catalog, deps.today || new Date().toISOString().slice(0, 10));
  const messages = [];
  for (const h of history.slice(-3)) {
    if (!h || !h.q || !h.a) continue;
    messages.push({ role: 'user', content: String(h.q).slice(0, 1000) }, { role: 'assistant', content: `ANSWER:\n${String(h.a).slice(0, 1500)}` });
  }
  messages.push({ role: 'user', content: withExamples(question, pickExamples(catalog, question, deps.promptExamples || 6)) });

  const steps = [];
  let lastTable = null;
  let answer = null;
  for (let step = 1; step <= maxSteps + 1 && answer === null; step += 1) {
    const finalTurn = step > maxSteps;
    if (finalTurn) messages.push({ role: 'user', content: 'No more queries are possible. Reply now with ANSWER: using only the results above.' });
    emit({ t: 'status', text: step === 1 ? 'Thinking...' : finalTurn ? 'Writing the answer...' : 'Looking at the results...' });
    const label = step === 1 ? 'Thinking' : finalTurn ? 'Writing the answer' : 'Looking at the results';
    const t0 = Date.now();
    const beat = setInterval(() => emit({ t: 'status', text: `${label}... ${Math.round((Date.now() - t0) / 1000)} s` }), 10000);
    let reply;
    try { reply = await llm.chat(system, messages); } finally { clearInterval(beat); }
    const p = parseReply(reply);
    messages.push({ role: 'assistant', content: reply.trim() || '(empty)' });
    if (p.type === 'answer' || finalTurn) {
      answer = p.type === 'answer' ? p.text : 'I could not find that information. Please try asking in a different way.';
      break;
    }
    const g = checkSql(p.text, catalog.allowed, deps.schema, catalog.hidden || new Set());
    if (!g.ok) {
      steps.push({ sql: g.sql, error: g.error });
      emit({ t: 'sql', n: steps.length, sql: g.sql, error: g.error });
      messages.push({ role: 'user', content: `QUERY REJECTED: ${g.error}\nSend a corrected SQL: or an ANSWER: (never mention this to the user).` });
      continue;
    }
    emit({ t: 'status', text: `Running query ${steps.length + 1}...` });
    try {
      const res = await runQuery(g.sql);
      steps.push({ sql: g.sql, rows: res.rows.length, ms: res.ms });
      lastTable = { columns: res.columns, rows: res.rows, truncated: !!res.truncated };
      emit({ t: 'sql', n: steps.length, sql: g.sql, rows: res.rows.length, truncated: !!res.truncated, ms: res.ms });
      messages.push({ role: 'user', content: `RESULT (${res.rows.length}${res.truncated ? '+' : ''} rows):\n${resultText(res, deps.rowsToModel || 50)}\n\nIf this is enough, reply with ANSWER:. If you need more data, reply with SQL:.` });
    } catch (e) {
      const msg = String(e.message || e).split('\n')[0].slice(0, 300);
      steps.push({ sql: g.sql, error: msg });
      emit({ t: 'sql', n: steps.length, sql: g.sql, error: msg });
      messages.push({ role: 'user', content: `ORACLE ERROR: ${msg}\nFix the query and send SQL: again (use only the column names listed for each table). This error is for you only - never mention it to the user.` });
    }
  }
  return { answer: rupees(humanize(answer, catalog)), steps, table: lastTable };
}

module.exports = { ask, parseReply, systemPrompt, resultText, rupees, pickExamples, withExamples, humanize };
