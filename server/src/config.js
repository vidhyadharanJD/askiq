/* All settings come from the environment (loaded from /u01/reactJS/askiq/askiq.env by pm2). */
const path = require('path');

const env = process.env;
const provider = (env.LLM_PROVIDER || 'ollama').toLowerCase();
const pick = (v, d) => (v === undefined ? d : v);

module.exports = {
  port: Number(env.PORT || 7050),
  host: env.HOST || '127.0.0.1',                       // Nginx (HTTPS :8089) proxies to this
  publicDir: path.join(__dirname, '..', 'public'),     // askiq.js widget + test page
  catalogFile: env.ASKIQ_CATALOG || path.join(__dirname, '..', '..', 'catalog', 'demo.json'),

  apexSecret: env.ASKIQ_APEX_SECRET || '',             // shared with the APEX package askiq_apex (HMAC tokens)
  testKey: env.ASKIQ_TEST_KEY || '',                   // for the standalone test page (X-AskIQ-Key header)
  adminKey: env.ASKIQ_ADMIN_KEY || '',                 // for the Admin page (X-AskIQ-Admin header)
  uploadDir: env.ASKIQ_UPLOAD_DIR || path.join(env.ASKIQ_BASE || '/u01/reactJS/askiq', 'uploads'),
  maxUploadMb: Number(env.ASKIQ_MAX_UPLOAD_MB || 2048),
  allowedOrigins: (env.ASKIQ_ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),

  maxSteps: Number(env.ASKIQ_MAX_STEPS || (provider === 'claude' ? 5 : 3)),          // SQL queries the model may run for one question
  promptExamples: Number(env.ASKIQ_PROMPT_EXAMPLES || (provider === 'claude' ? 6 : 3)), // example Q -> SQL pairs in the prompt (fewer = faster on CPU)
  maxRows: Number(env.ASKIQ_MAX_ROWS || 200),          // rows fetched per query
  rowsToModel: Number(env.ASKIQ_ROWS_TO_MODEL || 50),  // rows shown to the model per query
  queryTimeoutMs: Number(env.ASKIQ_QUERY_TIMEOUT || 30) * 1000,
  perUserPer5Min: Number(env.ASKIQ_RATE_LIMIT || 30),

  // AskIQ's own schema (audit log, demo tables)
  db: {
    user: env.DB_USER || 'askiq',
    password: env.DB_PASSWORD,
    connectString: env.DB_CONNECT_STRING,
    configDir: env.DB_CONFIG_DIR,
    walletPassword: env.DB_WALLET_PASSWORD,
  },
  // The database the questions are answered from - a READ-ONLY user (today ATP demo tables, later DBCS)
  data: {
    user: env.DATA_DB_USER || 'askiq_ro',
    password: env.DATA_DB_PASSWORD,
    connectString: env.DATA_DB_CONNECT_STRING || env.DB_CONNECT_STRING,
    configDir: pick(env.DATA_DB_CONFIG_DIR, env.DB_CONFIG_DIR),
    walletPassword: pick(env.DATA_DB_WALLET_PASSWORD, env.DB_WALLET_PASSWORD),
    schema: (env.DATA_SCHEMA || 'ASKIQ').toUpperCase(),     // tables are read from this schema
  },
  llm: {
    provider,                                           // ollama | claude
    ollamaUrl: env.LLM_URL || 'http://127.0.0.1:11434',
    ollamaModel: env.LLM_MODEL || 'qwen2.5-coder:7b',
    ollamaCtx: Number(env.LLM_NUM_CTX || 8192),
    claudeKey: env.ANTHROPIC_API_KEY || '',
    claudeModel: env.CLAUDE_MODEL || 'claude-sonnet-5-5',
    timeoutMs: Number(env.LLM_TIMEOUT || 900) * 1000,
    keepWarm: (env.LLM_KEEP_WARM || (provider === 'ollama' ? '1' : '0')) === '1',   // keep the instructions cached in Ollama
    concurrency: Number(env.LLM_CONCURRENCY || (provider === 'claude' ? 4 : 1)),
  },
};
