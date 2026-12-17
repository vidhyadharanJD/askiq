/* AskIQ server entry point (pm2 app "askiq"). */
const fs = require('fs');
const path = require('path');
const config = require('./config');
const db = require('./db');
const { createLlm } = require('./llm');
const catalogdb = require('./catalogdb');
const { createApp } = require('./app');

function todayIST() {
  return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
}

(async () => {
  await db.init();
  let catalog = await db.withApp((conn) => catalogdb.runtime(conn));        // tables/examples from the Admin page
  const reloadCatalog = async () => { catalog = await db.withApp((conn) => catalogdb.runtime(conn)); };
  const llm = createLlm(config.llm);
  let version = 'dev';
  try { version = fs.readFileSync(path.join(__dirname, '..', '..', 'VERSION'), 'utf8').trim(); } catch (e) { /* dev */ }
  const app = createApp({
    config, llm, getCatalog: () => catalog, reloadCatalog, withApp: db.withApp,
    runQuery: db.runQuery, log: db.logQuestion, ping: db.ping, version, today: todayIST,
  });
  const server = app.listen(config.port, config.host, () => {
    console.log(`AskIQ ${version} on http://${config.host}:${config.port}  model=${llm.provider}/${llm.model}  tables=${catalog.allowed.size}`);
  });
  server.requestTimeout = 0;               // answers can take minutes on CPU
  if (config.llm.keepWarm) {               // keep the instructions cached in Ollama (other apps share the model)
    const { systemPrompt } = require('./agent');
    const warm = () => { if (llm.idle()) llm.warm(systemPrompt(catalog, todayIST(), config.promptExamples)); };   // also picks up catalog edits
    setTimeout(warm, 5000);
    setInterval(warm, 5 * 60000).unref();
  }
  const stop = () => server.close(() => db.close().finally(() => process.exit(0)));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
})().catch((e) => { console.error('AskIQ failed to start:', e.message); process.exit(1); });
