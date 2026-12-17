# AskIQ

AI chat assistant for Oracle APEX apps: users ask questions in a chat bubble, AskIQ writes read-only SQL
against an allowed list of tables/views, runs it, and answers in plain language.

Stack: Node.js service (pm2 + Nginx) on the app server, ATP schema `ASKIQ` for config and audit,
LLM switchable between local Ollama (free) and the Claude API. Deploy = push to `main` (self-hosted runner, label `askiq`).

## First-time setup
1. `bash scripts/03_runner_setup.sh` as `oracle` (once) - connects the server to GitHub.
