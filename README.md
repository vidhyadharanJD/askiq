# AskIQ

AI chat assistant for Oracle APEX apps. Users ask questions in a chat bubble; AskIQ writes **read-only SQL**
against an allowed list of tables, runs it, looks at the results (several queries for "why" questions) and
answers in plain language, with the data and SQL one click away.

- **Server:** Node.js on jd-app, pm2 app `askiq` on 127.0.0.1:7050, Nginx HTTPS on **8089**
- **Database:** OCTANE ATP, schema `ASKIQ` (audit log + sample tables) and read-only user `ASKIQ_RO`
- **AI model:** `LLM_PROVIDER=ollama` (free, `qwen2.5-coder:7b` on this server) or `claude` (set `ANTHROPIC_API_KEY`)
- **Deploy:** push to `main` → runner `jd-app-askiq` runs the tests and upgrades the live app (automatic rollback)

## First install (once, on jd-app)
```bash
cd /u01/reactJS/askiq-src && git pull
sudo bash scripts/01_mkdir.sh          # as opc (sudo) - creates /u01/reactJS/askiq for oracle
bash scripts/02_install.sh             # as oracle - asks wallet password, new ASKIQ password, ADMIN password (once)
```
Then open `https://140.245.203.251:8089/` (accept the certificate warning once) and use the test key from
`grep ASKIQ_TEST_KEY /u01/reactJS/askiq/askiq.env`.

## Use it in APEX
See [docs/APEX_SETUP.md](docs/APEX_SETUP.md): run `apex/askiq_apex.sql`, add the Ajax Callback `ASKIQ_TOKEN`, add
`https://140.245.203.251:8089/askiq.js` to the app's JavaScript File URLs.

## Sample data and questions
See [docs/SAMPLE_DATA_AND_QUESTIONS.md](docs/SAMPLE_DATA_AND_QUESTIONS.md).

## Settings (`/u01/reactJS/askiq/askiq.env`, then `pm2 restart askiq --update-env`)
| Setting | Meaning |
|---|---|
| `LLM_PROVIDER` | `ollama` or `claude` |
| `LLM_MODEL` / `CLAUDE_MODEL` | model name |
| `ANTHROPIC_API_KEY` | needed for `claude` |
| `ASKIQ_CATALOG` | which catalog file (tables the model may use) |
| `DATA_DB_*`, `DATA_SCHEMA` | where answers come from (read-only user) |
| `ASKIQ_MAX_STEPS` | queries per question (default 5) |
| `ASKIQ_ALLOWED_ORIGINS` | extra APEX URLs allowed to call AskIQ (ATP APEX is allowed by default) |

Every question is logged in `ASKIQ.ASKIQ_LOG` (user, question, SQL, answer, time).
