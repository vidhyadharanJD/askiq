/* Checks SQL written by the model before it runs. The real safety is the READ-ONLY database user
   (SELECT grants on the allowed tables only); this guard gives the model a clear message to fix its query. */

const BLOCKED = /\b(INSERT|UPDATE|DELETE|MERGE|UPSERT|DROP|ALTER|CREATE|GRANT|REVOKE|TRUNCATE|RENAME|EXECUTE|EXEC|BEGIN|DECLARE|CALL|LOCK|COMMIT|ROLLBACK|SAVEPOINT|FLASHBACK|PURGE|ANALYZE|AUDIT|SHUTDOWN|DBMS_[A-Z0-9_]+|UTL_[A-Z0-9_]+|HTTPURITYPE|SYS_CONTEXT|XMLTYPE)\b/i;
const DICTIONARY = /\b(SYS|SYSTEM|ADMIN|C##\w+)\s*\.|\bG?V\$[A-Z0-9_]+/i;   // ALL_/USER_/DBA_ views are caught by the table list

/* Removes ``` fences, a leading "SQL:", trailing semicolons/slashes. */
function cleanSql(raw) {
  let s = String(raw || '').trim();
  const fence = s.match(/```(?:sql|oracle|plsql)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1];
  s = s.replace(/^\s*SQL\s*:\s*/i, '').trim();
  s = s.replace(/[\s;/]+$/, '').trim();
  return s;
}

/* Text with string literals and comments blanked, so keywords inside quotes don't count. */
function stripLiterals(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/'(?:[^']|'')*'/g, "''");
}

function referencedTables(code) {
  const names = [];
  const re = /\b(?:FROM|JOIN)\s+((?:"?[A-Z0-9_$#]+"?\s*\.\s*)?"?[A-Z0-9_$#]+"?)/gi;
  let m;
  while ((m = re.exec(code))) names.push(m[1].replace(/["\s]/g, '').toUpperCase());
  return names;
}

function cteNames(code) {
  const set = new Set();
  const re = /(?:\bWITH|,)\s*([A-Z0-9_$#]+)\s*(?:\([^)]*\))?\s+AS\s*\(/gi;
  let m;
  while ((m = re.exec(code))) set.add(m[1].toUpperCase());
  return set;
}

/**
 * @param {string} raw         SQL from the model
 * @param {Set<string>} allowed  upper-case table/view names that may be queried (empty = no table check)
 * @param {string} schema      data schema; "SCHEMA.TABLE" is accepted for it
 * @param {Set<string>} hidden  upper-case column names the model must not read (personal data etc.)
 * @returns {{ok: boolean, sql: string, error?: string}}
 */
function checkSql(raw, allowed = new Set(), schema = '', hidden = new Set()) {
  const sql = cleanSql(raw);
  const fail = (error) => ({ ok: false, sql, error });
  if (!sql) return fail('The query is empty.');
  if (sql.length > 8000) return fail('The query is too long.');
  const code = stripLiterals(sql);
  if (code.includes(';')) return fail('Only ONE statement is allowed (no semicolons).');
  if (!/^\s*(SELECT|WITH)\b/i.test(code)) return fail('Only SELECT (or WITH ... SELECT) queries are allowed.');
  const bad = code.match(BLOCKED);
  if (bad) return fail(`"${bad[0]}" is not allowed - read-only SELECT queries only.`);
  if (/\bFOR\s+UPDATE\b/i.test(code)) return fail('FOR UPDATE is not allowed.');
  const dict = code.match(DICTIONARY);
  if (dict) return fail(`"${dict[0]}" is not allowed - use only the tables listed in the schema.`);
  if (/@\s*[A-Z]/i.test(code)) return fail('Database links are not allowed.');
  if (hidden.size) {
    const words = new Set((code.toUpperCase().match(/[A-Z][A-Z0-9_$#]*/g) || []));
    for (const h of hidden) if (words.has(h)) return fail(`Column "${h}" is hidden and cannot be used.`);
    if (/\bSELECT\s+(?:DISTINCT\s+|ALL\s+)?(?:[A-Z0-9_$#]+\s*\.\s*)?\*|,\s*(?:[A-Z0-9_$#]+\s*\.\s*)?\*/i.test(code)) {
      return fail('Do not use SELECT * - list only the columns you need.');
    }
  }
  if (allowed.size) {
    const ctes = cteNames(code);
    for (const full of referencedTables(code)) {
      const parts = full.split('.');
      if (parts.length === 2 && parts[0] !== schema.toUpperCase()) return fail(`Schema "${parts[0]}" is not allowed - use the table names without a schema.`);
      const t = parts[parts.length - 1];
      if (t === 'DUAL' || ctes.has(t) || allowed.has(t)) continue;
      return fail(`Table "${t}" is not in the allowed list. Use only: ${[...allowed].join(', ')}.`);
    }
  }
  return { ok: true, sql };
}

module.exports = { checkSql, cleanSql, stripLiterals, referencedTables };
