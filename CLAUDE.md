# AskIQ - guide for Claude

AI data assistant for Oracle APEX apps (ProwessIQ). A chat bubble (`server/public/askiq.js`) loaded into an APEX app
sends questions to a Node service; the model writes read-only SQL against an allowed list of tables, the service
runs it, shows the model the rows, and the model answers (several queries for analysis questions).

## Layout
```
server/src/index.js     start-up (pm2 app "askiq", port 7050, Nginx HTTPS 8089)
server/src/app.js       routes: /api/health, /api/examples, /api/ask (NDJSON stream), static widget + test page; CORS; auth
server/src/agent.js     the SQL -> result -> answer loop, system prompt, reply parser (SQL: / ANSWER: protocol)
server/src/sqlguard.js  SELECT-only check + allowed tables (the read-only DB user is the real boundary)
server/src/llm.js       LLM_PROVIDER=ollama|claude, queue (LLM_CONCURRENCY)
server/src/token.js     APEX HMAC tokens aq1.<HEX user>.<app>.<exp>.<sig> (matches apex/askiq_apex.sql)
server/src/db.js        pools: app (ASKIQ: audit log askiq_log) and data (READ-ONLY user, CURRENT_SCHEMA=DATA_SCHEMA)
server/src/demo.js      sample jewellery tables (AIQ_*), view, deterministic data generator
server/src/catalogdb.js catalog in the DB (askiq_cat_tables/_columns/_examples, askiq_settings); seeded from catalog/demo.json
server/src/admin.js     /api/admin/* (X-AskIQ-Admin = ASKIQ_ADMIN_KEY): tables, columns, examples, notes, test-sql, log, prompt, CSV import
server/src/csv.js       streaming CSV parser (+ line mode for broken quotes), type detection, auto-hide rules
server/src/importer.js  CSV -> ASKIQ table job (profile, create, batch load, grant to read-only user, add to catalog)
server/public/admin.html Admin page;  docs/ADMIN_GUIDE.md
server/scripts/setup.js create-users | ddl | check | reseed-demo
catalog/demo.json       first-time seed of the catalog only - the live catalog is edited on the Admin page
apex/askiq_apex.sql     token package for the APEX parsing schema;  docs/APEX_SETUP.md  steps in APEX
scripts/                01_mkdir, 02_install (first install interactive; --upgrade used by deploy), 03_runner_setup,
                        04_nginx_update (sudo, after Nginx config changes), ecosystem
```
Installed copy: `/u01/reactJS/askiq` (env `askiq.env`, wallet, logs). Source on server: `/u01/reactJS/askiq-src`.
Other apps on jd-app must not be touched: deliveriq (7010/8085), faceiq (7020/8086), attendiq (7030/8087),
releaseiq (7040/8088), sqltuner (8090), Ollama 11434.

## Rules
- Never put secrets, wallet files or askiq.env in Git. Passwords/keys only in askiq.env on the server.
- Model SQL only ever runs as the read-only user. Never give the data user anything but SELECT on listed objects.
- Keep the system prompt compact (CPU model on 2 cores); test `system prompt ... < 16000 chars`.
- New table for the model = Admin page (import CSV or add existing ASKIQ table; grants SELECT to the read-only user).
- Real client data (CSV uploads) never goes into Git. Hidden columns are refused by the guard (and SELECT * when any are hidden).
- `cd server && npm test` must pass. Deploy = push to main (runner label `askiq` runs tests + `02_install.sh --upgrade`,
  rolls back if unhealthy). Push only after the user agreed to the change.
