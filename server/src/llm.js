/* The language model, switchable in askiq.env:
     LLM_PROVIDER=ollama  -> local Ollama (free, CPU)   LLM_URL, LLM_MODEL
     LLM_PROVIDER=claude  -> Claude API (paid, strong)   ANTHROPIC_API_KEY, CLAUDE_MODEL
   chat(system, messages) -> reply text. messages alternate user/assistant, starting with user.
   A small queue keeps the CPU from being swamped (LLM_CONCURRENCY, default 1 for Ollama). */

function createLlm(cfg) {
  let running = 0;
  const waiting = [];

  function acquire(onQueue) {
    if (running < cfg.concurrency) { running += 1; return Promise.resolve(); }
    return new Promise((resolve) => {
      waiting.push(resolve);
      if (onQueue) onQueue(waiting.length);
    });
  }
  function release() {
    const next = waiting.shift();
    if (next) next(); else running -= 1;
  }

  async function ollama(system, messages) {
    const r = await fetch(`${cfg.ollamaUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(cfg.timeoutMs),
      body: JSON.stringify({
        model: cfg.ollamaModel,
        stream: false,
        keep_alive: '24h',
        messages: [{ role: 'system', content: system }, ...messages],
        options: { temperature: 0, num_ctx: cfg.ollamaCtx },
      }),
    });
    if (!r.ok) throw new Error(`Ollama ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const j = await r.json();
    return (j.message && j.message.content) || '';
  }

  async function claude(system, messages) {
    if (!cfg.claudeKey) throw new Error('ANTHROPIC_API_KEY is not set in askiq.env');
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': cfg.claudeKey, 'anthropic-version': '2023-06-01' },
      signal: AbortSignal.timeout(cfg.timeoutMs),
      body: JSON.stringify({ model: cfg.claudeModel, max_tokens: 2000, temperature: 0, system, messages }),
    });
    if (!r.ok) throw new Error(`Claude API ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const j = await r.json();
    return (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  }

  const call = cfg.provider === 'claude' ? claude : ollama;

  return {
    provider: cfg.provider,
    model: cfg.provider === 'claude' ? cfg.claudeModel : cfg.ollamaModel,
    acquire,
    release,
    queueLength: () => waiting.length,
    idle: () => running === 0,
    /* Ollama: read the (long, fixed) instructions once so later questions start from the cached prefix.
       Cheap when the cache is still there; skipped for Claude. */
    async warm(system) {
      if (cfg.provider !== 'ollama' || running) return;
      running += 1;
      try {
        await fetch(`${cfg.ollamaUrl}/api/chat`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(cfg.timeoutMs),
          body: JSON.stringify({ model: cfg.ollamaModel, stream: false, keep_alive: '24h', messages: [{ role: 'system', content: system }, { role: 'user', content: 'ready?' }],
            options: { temperature: 0, num_ctx: cfg.ollamaCtx, num_predict: 1 } }),
        });
      } catch (e) { /* best effort */ } finally { release(); }
    },
    chat: (system, messages) => call(system, messages),
    /* Quick reachability check for /api/health (Ollama: model present; Claude: key set). */
    async status() {
      if (cfg.provider === 'claude') return { ok: !!cfg.claudeKey, detail: cfg.claudeKey ? 'key set' : 'ANTHROPIC_API_KEY missing' };
      try {
        const r = await fetch(`${cfg.ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(3000) });
        const names = ((await r.json()).models || []).map((m) => m.name);
        const ok = names.includes(cfg.ollamaModel) || names.includes(`${cfg.ollamaModel}:latest`);
        return { ok, detail: ok ? 'model ready' : `model ${cfg.ollamaModel} not pulled (have: ${names.join(', ') || 'none'})` };
      } catch (e) { return { ok: false, detail: `Ollama not reachable at ${cfg.ollamaUrl}` }; }
    },
  };
}

module.exports = { createLlm };
