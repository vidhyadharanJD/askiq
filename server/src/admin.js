/* Admin API (/api/admin/*) for the Admin page. Every call needs the header X-AskIQ-Admin: <ASKIQ_ADMIN_KEY>. */
const express = require('express');
const crypto = require('crypto');
const catalogdb = require('./catalogdb');
const importer = require('./importer');
const { checkSql } = require('./sqlguard');
const { systemPrompt } = require('./agent');

function adminRouter(deps) {
  const { config, withApp, reloadCatalog, getCatalog, runQuery } = deps;
  const r = express.Router();
  const json = express.json({ limit: '2mb' });

  r.use((req, res, next) => {
    const key = req.headers['x-askiq-admin'];
    const want = config.adminKey || '';
    const ok = want && typeof key === 'string' && key.length === want.length && crypto.timingSafeEqual(Buffer.from(key), Buffer.from(want));
    if (!ok) return res.status(401).json({ error: want ? 'Wrong admin key' : 'ASKIQ_ADMIN_KEY is not set on the server' });
    return next();
  });

  const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
    res.status(e.status || 500).json({ error: String(e.message || e).split('\n')[0] });
  });
  const changed = async () => { await reloadCatalog(); };

  r.get('/catalog', wrap(async (req, res) => {
    const c = await withApp((conn) => catalogdb.read(conn));
    res.json({ ...c, readOnlyUser: config.data.user.toUpperCase(), schema: config.data.schema });
  }));

  r.put('/tables/:name', json, wrap(async (req, res) => {
    await withApp((conn) => catalogdb.saveTable(conn, req.params.name.toUpperCase(), req.body || {}));
    await changed();
    res.json({ ok: true });
  }));

  r.delete('/tables/:name', wrap(async (req, res) => {
    const name = req.params.name.toUpperCase();
    await withApp(async (conn) => {
      if (req.query.drop === '1') {
        const src = (await conn.execute('SELECT source FROM askiq_cat_tables WHERE table_name = :n', { n: name }, { outFormat: 4002 })).rows[0];
        if (!src || src.SOURCE !== 'CSV') throw Object.assign(new Error('Only tables imported from CSV can be dropped here.'), { status: 400 });
        await conn.execute(`DROP TABLE ${importer.cleanName(name)} PURGE`);
      }
      await catalogdb.removeTable(conn, name);
    });
    await changed();
    res.json({ ok: true });
  }));

  r.get('/available', wrap(async (req, res) => {
    res.json(await withApp((conn) => catalogdb.available(conn)));
  }));

  /* Add an existing ASKIQ table/view to the catalog, or refresh its columns. */
  r.post('/tables', json, wrap(async (req, res) => {
    const name = importer.cleanName((req.body && req.body.name) || '');
    await withApp(async (conn) => {
      const n = (await conn.execute(`SELECT COUNT(*) AS N FROM ${name}`, [], { outFormat: 4002 }).catch(() => null));
      await conn.execute(`GRANT SELECT ON ${name} TO ${config.data.user}`);
      await catalogdb.upsertTable(conn, name, { source: 'DB', rows: n ? n.rows[0].N : null });
    });
    await changed();
    res.json({ ok: true, name });
  }));

  r.post('/examples', json, wrap(async (req, res) => {
    await withApp((conn) => catalogdb.saveExample(conn, req.body || {}));
    await changed();
    res.json({ ok: true });
  }));
  r.put('/examples/:id', json, wrap(async (req, res) => {
    await withApp((conn) => catalogdb.saveExample(conn, { ...(req.body || {}), id: req.params.id }));
    await changed();
    res.json({ ok: true });
  }));
  r.delete('/examples/:id', wrap(async (req, res) => {
    await withApp((conn) => catalogdb.deleteExample(conn, req.params.id));
    await changed();
    res.json({ ok: true });
  }));

  r.put('/settings', json, wrap(async (req, res) => {
    await withApp((conn) => catalogdb.saveSettings(conn, req.body || {}));
    await changed();
    res.json({ ok: true });
  }));

  /* Runs a SELECT the same way the chatbot would (same checks, read-only user) - for testing example SQL. */
  r.post('/test-sql', json, wrap(async (req, res) => {
    const c = getCatalog();
    const all = new Set([...c.allowed, ...(req.body.extraTables || []).map((t) => String(t).toUpperCase())]);
    const g = checkSql(req.body.sql, all, config.data.schema, c.hidden);
    if (!g.ok) return res.status(400).json({ error: g.error });
    try {
      const out = await runQuery(g.sql);
      return res.json({ columns: out.columns, rows: out.rows.slice(0, 20), total: out.rows.length, truncated: out.truncated, ms: out.ms });
    } catch (e) { return res.status(400).json({ error: String(e.message).split('\n')[0] }); }
  }));

  r.get('/prompt', wrap(async (req, res) => {
    const text = systemPrompt(getCatalog(), new Date().toISOString().slice(0, 10), config.promptExamples);
    res.json({ text, chars: text.length, approxTokens: Math.round(text.length / 3.6) });
  }));

  r.get('/log', wrap(async (req, res) => {
    const rows = await withApp(async (conn) => (await conn.execute(
      `SELECT id, TO_CHAR(created_at, 'YYYY-MM-DD HH24:MI') AS at, app_user, source, question, answer, sqls, steps, ms, status, error_text
         FROM askiq_log ORDER BY id DESC FETCH FIRST :n ROWS ONLY`, { n: Math.min(Number(req.query.limit) || 50, 200) }, { outFormat: 4002 })).rows);
    res.json(rows.map((x) => ({ id: x.ID, at: x.AT, user: x.APP_USER, source: x.SOURCE, question: x.QUESTION, answer: x.ANSWER,
      steps: (() => { try { return JSON.parse(x.SQLS || '[]'); } catch (e) { return []; } })(), ms: x.MS, status: x.STATUS, error: x.ERROR_TEXT })));
  }));

  /* CSV upload: raw file body. ?table=NAME&mode=create|replace|append */
  r.post('/import', wrap(async (req, res) => {
    const job = await importer.start({
      req, table: req.query.table, mode: req.query.mode || 'create', uploadDir: config.uploadDir, maxBytes: config.maxUploadMb * 1048576,
    }, { withApp, roUser: config.data.user, onCatalogChange: changed });
    res.json({ jobId: job.id, table: job.table });
  }));
  r.get('/jobs/:id', (req, res) => {
    const j = importer.jobs.get(req.params.id);
    if (!j) return res.status(404).json({ error: 'No such job (the server may have restarted).' });
    const { file, ...pub } = j;
    return res.json(pub);
  });

  return r;
}

module.exports = { adminRouter };
