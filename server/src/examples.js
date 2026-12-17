/* Reads example question/SQL pairs from free text, e.g.
     **Example 1:**  Question: Show all pending orders   SQL Query: SELECT ... ;
   Handles ``` fences, "Example N" headers, CREATE TABLE / ---- separators, trailing semicolons and schema prefixes
   (TJD_COM.TABLE -> TABLE when TABLE is in AskIQ). */
function parseExamples(text, tables = []) {
  const t = String(text || '').replace(/\r/g, '');
  const re = /(^|\n)[ \t>*-]*Question\s*[:.]?[ \t]*/gi;
  const starts = [];
  let m;
  while ((m = re.exec(t))) starts.push({ at: m.index + m[0].length });
  const out = [];
  starts.forEach((s, i) => {
    const block = t.slice(s.at, i + 1 < starts.length ? starts[i + 1].at : t.length)
      .replace(/(^|\n)[ \t>*-]*Question\s*[:.]?[ \t]*$/i, '');
    const sm = block.match(/(^|\n|\s)SQL(?:\s*Query)?\s*:/i);
    let q = (sm ? block.slice(0, sm.index) : block).split(/\n\s*(?:\**\s*Example\b|-{3,}|={3,}|CREATE\s+TABLE\b)/i)[0].replace(/[*`]/g, '').trim().replace(/^["']|["']$/g, '').replace(/\s+/g, ' ');
    let sql = sm ? block.slice(sm.index + sm[0].length) : '';
    sql = sql
      .split(/\n\s*(?:\**\s*Example\b|-{3,}|={3,}|CREATE\s+TABLE\b)/i)[0]
      .replace(/```[a-z]*/gi, '')
      .replace(/(^|\n)\s*\**Example[^\n]*$/i, '')
      .trim()
      .replace(/[\s;]+$/, '');
    for (const tb of tables) sql = sql.replace(new RegExp(`\\b[A-Z0-9_$#]+\\s*\\.\\s*(${tb})\\b`, 'gi'), '$1');
    q = q.replace(/''/g, "'");
    if (q || sql) out.push({ q, sql });
  });
  return out.filter((e) => e.q || e.sql);
}

module.exports = { parseExamples };
