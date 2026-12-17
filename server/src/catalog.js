/* The catalog = what the model may know and query: tables, columns, meanings, business notes and example
   question -> SQL pairs. Stored in the ASKIQ schema (askiq_cat_* tables, edited on the Admin page);
   catalog/demo.json is only the first-time seed and the test fixture. */
const fs = require('fs');

/* Normalises a catalog object and adds the derived sets used at run time. */
function finish(c) {
  c.tables = (c.tables || []).map((t) => ({
    ...t,
    name: t.name.toUpperCase(),
    enabled: t.enabled !== false,
    columns: (t.columns || []).map((col) => ({ ...col, name: col.name.toUpperCase(), hidden: !!col.hidden })),
  }));
  c.examples = (c.examples || []).filter((e) => e.enabled !== false);
  c.notes = c.notes || [];
  c.joins = c.joins || [];
  const on = c.tables.filter((t) => t.enabled);
  c.allowed = new Set(on.map((t) => t.name));
  const visible = new Set(on.flatMap((t) => t.columns.filter((x) => !x.hidden).map((x) => x.name)));
  c.hidden = new Set(on.flatMap((t) => t.columns.filter((x) => x.hidden && !visible.has(x.name)).map((x) => x.name)));
  return c;
}

function load(file) {
  const c = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(c.tables) || !c.tables.length) throw new Error(`Catalog ${file} has no tables`);
  return finish(c);
}

const short = (type) => (/^(NUMBER|INTEGER|FLOAT)/i.test(type || '') ? 'num' : /^(DATE|TIMESTAMP)/i.test(type || '') ? 'date' : '');

/* Compact text for the model. Columns with a meaning get their own line; the rest share one line
   ("(num)" / "(date)" marks non-text) - keeps the prompt small for CPU models. */
function toPrompt(c) {
  const out = [];
  if (c.description) out.push(c.description, '');
  out.push('TABLES (use ONLY these):');
  for (const t of c.tables.filter((x) => x.enabled)) {
    out.push(`\n${t.name}${t.kind === 'view' ? ' (view)' : ''}${t.description ? ` - ${t.description}` : ''}${t.rows ? ` [${Number(t.rows).toLocaleString('en-IN')} rows]` : ''}`);
    const cols = t.columns.filter((x) => !x.hidden);
    const plain = [];
    for (const col of cols) {
      if (col.description) out.push(`  ${col.name} ${col.type || ''} - ${col.description}`);
      else plain.push(short(col.type) ? `${col.name} (${short(col.type)})` : col.name);
    }
    if (plain.length) out.push(`  ${cols.length > plain.length ? 'also: ' : ''}${plain.join(', ')}`);
  }
  if (c.joins.length) out.push('', 'JOINS:', ...c.joins.map((j) => `- ${j}`));
  if (c.notes.length) out.push('', 'BUSINESS NOTES:', ...c.notes.map((n) => `- ${n}`));
  return out.join('\n');
}

function examplesPrompt(c, max = 6) {
  return c.examples.filter((e) => e.sql).slice(0, max).map((e) => `Q: ${e.q}\nSQL:\n${e.sql}`).join('\n\n');
}

module.exports = { load, finish, toPrompt, examplesPrompt };
