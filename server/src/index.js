/* AskIQ server entry point (pm2 app "askiq"). */
const fs = require('fs');
const path = require('path');
const config = require('./config');
const db = require('./db');
const { createLlm } = require('./llm');
const catalogLib = require('./catalog');
const { createApp } = require('./app');

function todayIST() {
  return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
}

(async () => {
  const catalog = catalogLib.load(config.catalogFile);
  await db.init();
  const llm = createLlm(config.llm);
  let version = 'dev';
  try { version = fs.readFileSync(path.join(__dirname, '..', '..', 'VERSION'), 'utf8').trim(); } catch (e) { /* dev */ }
  const app = createApp({ config, llm, catalog, runQuery: db.runQuery, log: db.logQuestion, ping: db.ping, version, today: todayIST });
  const server = app.listen(config.port, config.host, () => {
    console.log(`AskIQ ${version} on http://${config.host}:${config.port}  model=${llm.provider}/${llm.model}  tables=${catalog.allowed.size}`);
  });
  server.requestTimeout = 0;               // answers can take minutes on CPU
  if (config.llm.keepWarm) {               // keep the instructions cached in Ollama (other apps share the model)
    const { systemPrompt } = require('./agent');
    const warm = () => { if (llm.idle()) llm.warm(systemPrompt(catalog, todayIST(), config.promptExamples)); };
    setTimeout(warm, 5000);
    setInterval(warm, 5 * 60000).unref();
  }
  const stop = () => server.close(() => db.close().finally(() => process.exit(0)));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
})().catch((e) => { console.error('AskIQ failed to start:', e.message); process.exit(1); });
