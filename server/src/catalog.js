/* The catalog = what the model is allowed to know and query: tables, columns, meanings, business notes and
   example question -> SQL pairs. Kept in catalog/*.json in Git, so improving answers = editing that file. */
const fs = require('fs');

function load(file) {
  const c = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(c.tables) || !c.tables.length) throw new Error(`Catalog ${file} has no tables`);
  c.examples = c.examples || [];
  c.notes = c.notes || [];
  c.allowed = new Set(c.tables.map((t) => t.name.toUpperCase()));
  return c;
}

/* Compact text for the model: one line per column keeps the prompt small (matters on CPU). */
function toPrompt(c) {
  const out = [];
  if (c.description) out.push(c.description, '');
  out.push('TABLES (use ONLY these):');
  for (const t of c.tables) {
    out.push(`\n${t.name}${t.kind === 'view' ? ' (view)' : ''} - ${t.description || ''}`);
    for (const col of t.columns) out.push(`  ${col.name} ${col.type || ''}${col.description ? ` - ${col.description}` : ''}`);
  }
  if (c.joins && c.joins.length) out.push('', 'JOINS:', ...c.joins.map((j) => `- ${j}`));
  if (c.notes.length) out.push('', 'BUSINESS NOTES:', ...c.notes.map((n) => `- ${n}`));
  return out.join('\n');
}

function examplesPrompt(c, max = 6) {
  return c.examples.filter((e) => e.sql).slice(0, max).map((e) => `Q: ${e.q}\nSQL:\n${e.sql}`).join('\n\n');
}

module.exports = { load, toPrompt, examplesPrompt };
