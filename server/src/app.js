/* HTTP API. createApp(deps) is used by index.js (real database + model) and by the tests (fakes).
     GET  /api/health      status of the model and database
     GET  /api/examples    sample questions for the chat's suggestion chips
     POST /api/ask         {question, history:[{q,a}]} -> NDJSON stream of events:
                           {t:'queue',ahead} {t:'status',text} {t:'sql',n,sql,rows|error} {t:'answer',text} {t:'table',...} {t:'done'}
     GET  /askiq.js        the chat bubble (loaded by APEX)     GET / test page */
const express = require('express');
const path = require('path');
const { verify } = require('./token');
const { ask } = require('./agent');
const { adminRouter } = require('./admin');

function createApp(deps) {
  const { config, llm } = deps;
  const getCatalog = deps.getCatalog || (() => deps.catalog);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  /* CORS: the APEX page (another origin) calls this API with a token header - no cookies involved. */
  const originOk = (o) => !!o && (config.allowedOrigins.includes(o) || config.allowedOrigins.includes('*')
    || (!config.allowedOrigins.length && /^https:\/\/[a-z0-9.-]+\.(oraclecloudapps\.com|oraclecloud\.com|adb\.[a-z0-9-]+\.oraclecloudapps\.com)$/i.test(o)));
  app.use((req, res, next) => {
    const o = req.headers.origin;
    if (originOk(o)) {
      res.setHeader('Access-Control-Allow-Origin', o);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-AskIQ-Key');   // (admin API is same-origin only)
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(originOk(o) ? 204 : 403);
    return next();
  });
  if (deps.withApp) app.use('/api/admin', adminRouter({ ...deps, getCatalog }));
  app.use(express.json({ limit: '32kb' }));

  function who(req) {
    const auth = req.headers.authorization || '';
    if (auth.startsWith('Bearer ')) {
      const v = verify(auth.slice(7), config.apexSecret);
      return v ? { ...v, source: 'apex' } : null;
    }
    const key = req.headers['x-askiq-key'];
    if (config.testKey && typeof key === 'string' && key === config.testKey) return { user: 'TEST', appId: '-', source: 'test' };
    return null;
  }

  const recent = new Map();     // user -> timestamps (simple rate limit)
  function tooMany(user) {
    const now = Date.now();
    const list = (recent.get(user) || []).filter((t) => now - t < 300000);
    list.push(now);
    recent.set(user, list);
    return list.length > config.perUserPer5Min;
  }

  app.get('/api/health', async (req, res) => {
    const out = { ok: true, app: 'askiq', version: deps.version || 'dev', provider: llm.provider, model: llm.model, queue: llm.queueLength() };
    if (req.query.full === '1') {
      out.llm = await llm.status();
      try { await deps.ping(); out.db = 'ok'; } catch (e) { out.db = String(e.message).split('\n')[0]; }
    }
    res.json(out);
  });

  app.get('/api/examples', (req, res) => {
    const catalog = getCatalog();
    res.json({ title: catalog.title || 'AskIQ', examples: catalog.examples.map((e) => e.q).filter(Boolean).slice(0, 12) });
  });

  app.post('/api/ask', async (req, res) => {
    const u = who(req);
    if (!u) return res.status(401).json({ error: 'Not signed in to AskIQ (token missing or expired). Reload the page.' });
    const question = String((req.body && req.body.question) || '').trim();
    if (!question || question.length > 1000) return res.status(400).json({ error: 'Ask a question (up to 1000 characters).' });
    if (tooMany(u.user)) return res.status(429).json({ error: 'Too many questions in 5 minutes - please wait a little.' });
    const history = Array.isArray(req.body.history) ? req.body.history.slice(-3) : [];

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Accel-Buffering', 'no');
    let open = true;
    res.on('close', () => { open = false; });
    const emit = (ev) => { if (open) res.write(`${JSON.stringify(ev)}\n`); };

    const t0 = Date.now();
    let result = null;
    let error = null;
    await llm.acquire((ahead) => emit({ t: 'queue', ahead, text: `Waiting for the AI - ${ahead} question(s) ahead of you...` }));
    try {
      result = await ask({ question, history }, {
        llm, catalog: getCatalog(), runQuery: deps.runQuery, schema: config.data.schema, maxSteps: config.maxSteps,
        rowsToModel: config.rowsToModel, promptExamples: config.promptExamples, today: deps.today ? deps.today() : undefined,
      }, emit);
      emit({ t: 'answer', text: result.answer });
      if (result.table && result.table.rows.length) emit({ t: 'table', ...result.table });
    } catch (e) {
      error = e;
      const slow = /timeout|aborted/i.test(String(e.name) + String(e.message));
      emit({ t: 'error', text: slow ? `The AI model took too long (over ${Math.round(((config.llm && config.llm.timeoutMs) || 900000) / 60000)} min). The server may be busy - please try again.` : `Something went wrong: ${String(e.message).split('\n')[0].slice(0, 200)}` });
    } finally {
      llm.release();
    }
    emit({ t: 'done', ms: Date.now() - t0 });
    res.end();
    deps.log({
      user: u.user, appId: u.appId, source: u.source, question, steps: result ? result.steps : [], answer: result ? result.answer : null,
      provider: llm.provider, model: llm.model, ms: Date.now() - t0, status: error ? 'ERROR' : 'OK', error: error ? error.message : null,
    }).catch(() => {});
    return undefined;
  });

  app.use(express.static(config.publicDir, {
    maxAge: 0,
    setHeaders: (res, file) => {
      if (file.endsWith('askiq.js')) res.setHeader('Access-Control-Allow-Origin', '*');
    },
  }));
  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Server error' }); });
  return app;
}

module.exports = { createApp, publicDir: path.join(__dirname, '..', 'public') };
