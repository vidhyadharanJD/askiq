/* AskIQ chat bubble - add to an Oracle APEX app (title can be set in the URL: askiq.js?title=Ask%20Sales):
     Shared Components > User Interface Attributes > JavaScript > File URLs:  https://<server>:8089/askiq.js
   Optional settings, set BEFORE this file loads:  window.ASKIQ_CONFIG = { title: 'Ask Sales', tokenProcess: 'ASKIQ_TOKEN' }
   In APEX it gets a short-lived token from the Ajax Callback process ASKIQ_TOKEN (apex/askiq_apex.sql) before each question.
   Outside APEX (the test page) it uses the test key. No libraries needed. */
(function () {
  'use strict';
  if (window.__askiqLoaded) return;
  window.__askiqLoaded = true;

  var me = document.currentScript;
  var BASE = (me && me.src) ? new URL(me.src).origin : location.origin;
  var fromUrl = {};      // settings can also come from the script URL: askiq.js?title=Ask%20Sales&subtitle=...
  try { new URL(me.src).searchParams.forEach(function (v, k) { if (/^(title|subtitle|tokenProcess)$/.test(k)) fromUrl[k] = v; }); } catch (e) { /* no src */ }
  var cfg = Object.assign({ title: 'AskIQ', subtitle: 'Ask about your data', tokenProcess: 'ASKIQ_TOKEN', open: false, testKey: '' }, fromUrl, window.ASKIQ_CONFIG || {});
  var STORE = 'askiq_chat_v1';

  var css = [
    '.aiq-btn{position:fixed;right:22px;bottom:22px;width:58px;height:58px;border-radius:50%;border:0;cursor:pointer;z-index:2147483000;',
    'background:#17365d;color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;transition:transform .15s}',
    '.aiq-btn:hover{transform:scale(1.06)}.aiq-btn svg{width:28px;height:28px}',
    '.aiq-btn .aiq-dot{position:absolute;top:6px;right:6px;width:12px;height:12px;border-radius:50%;background:#f28c28;border:2px solid #fff}',
    '.aiq-panel{position:fixed;right:22px;bottom:92px;width:400px;height:600px;max-height:calc(100vh - 110px);z-index:2147483001;display:none;flex-direction:column;',
    'background:#fff;color:#1f2937;border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.28);overflow:hidden;font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}',
    '.aiq-panel.aiq-open{display:flex}',
    '.aiq-head{background:#17365d;color:#fff;padding:12px 14px;display:flex;align-items:center;gap:10px}',
    '.aiq-head .aiq-logo{width:34px;height:34px;border-radius:50%;background:#f28c28;display:flex;align-items:center;justify-content:center;font-weight:700}',
    '.aiq-head .aiq-t{flex:1;min-width:0}.aiq-head b{display:block;font-size:15px}.aiq-head small{opacity:.8;font-size:12px}',
    '.aiq-head button{background:transparent;border:0;color:#fff;cursor:pointer;font-size:18px;opacity:.85;padding:4px 6px}.aiq-head button:hover{opacity:1}',
    '.aiq-body{flex:1;overflow-y:auto;padding:14px;background:#f5f7fa}',
    '.aiq-msg{margin:0 0 12px;display:flex}.aiq-msg.aiq-u{justify-content:flex-end}',
    '.aiq-bub{max-width:88%;padding:9px 12px;border-radius:12px;word-wrap:break-word;overflow-wrap:anywhere}',
    '.aiq-u .aiq-bub{background:#17365d;color:#fff;border-bottom-right-radius:4px}',
    '.aiq-b .aiq-bub{background:#fff;border:1px solid #e3e8ef;border-bottom-left-radius:4px}',
    '.aiq-bub p{margin:0 0 6px}.aiq-bub p:last-child{margin:0}.aiq-bub ul,.aiq-bub ol{margin:4px 0 6px 18px;padding:0}',
    '.aiq-bub table{border-collapse:collapse;margin:6px 0;font-size:12px;width:100%}',
    '.aiq-bub th,.aiq-bub td{border:1px solid #e3e8ef;padding:3px 6px;text-align:left;white-space:nowrap}.aiq-bub th{background:#f0f3f7}',
    '.aiq-status{color:#6b7280;font-size:12.5px;display:flex;align-items:center;gap:8px}',
    '.aiq-spin{width:12px;height:12px;border:2px solid #cbd5e1;border-top-color:#f28c28;border-radius:50%;animation:aiqspin .8s linear infinite}',
    '@keyframes aiqspin{to{transform:rotate(360deg)}}',
    '.aiq-err{color:#b91c1c}',
    '.aiq-more{margin-top:8px;font-size:12px}.aiq-more details{margin-top:4px}.aiq-more summary{cursor:pointer;color:#17365d;font-weight:600}',
    '.aiq-more pre{background:#0f172a;color:#e2e8f0;padding:8px;border-radius:6px;overflow-x:auto;font-size:11.5px;white-space:pre-wrap;margin:4px 0}',
    '.aiq-scroll{overflow-x:auto;max-height:260px;overflow-y:auto}',
    '.aiq-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}',
    '.aiq-chip{background:#fff;border:1px solid #cfd8e3;color:#17365d;border-radius:16px;padding:5px 10px;font-size:12.5px;cursor:pointer;text-align:left}',
    '.aiq-chip:hover{border-color:#f28c28}',
    '.aiq-foot{border-top:1px solid #e3e8ef;padding:10px;display:flex;gap:8px;background:#fff}',
    '.aiq-foot textarea{flex:1;resize:none;border:1px solid #cfd8e3;border-radius:10px;padding:8px 10px;font:inherit;height:42px;max-height:120px;outline:none}',
    '.aiq-foot textarea:focus{border-color:#17365d}',
    '.aiq-foot button{background:#f28c28;color:#fff;border:0;border-radius:10px;padding:0 14px;cursor:pointer;font-weight:600}',
    '.aiq-foot button:disabled{opacity:.5;cursor:default}',
    '.aiq-meta{color:#9ca3af;font-size:11px;margin-top:4px}',
    '@media (max-width:520px){.aiq-panel{right:0;bottom:0;width:100vw;height:100vh;max-height:100vh;border-radius:0}.aiq-btn{right:14px;bottom:14px}}',
  ].join('');

  var ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/></svg>';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function inline(s) {
    return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  }
  /* Small, safe markdown: paragraphs, - / 1. lists, **bold**, pipe tables. Everything is escaped first. */
  function md(text) {
    var lines = String(text || '').replace(/\r/g, '').split('\n');
    var out = [];
    var list = null;
    var i = 0;
    function closeList() { if (list) { out.push('</' + list + '>'); list = null; } }
    while (i < lines.length) {
      var l = lines[i];
      if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
        closeList();
        var cells = function (row) { return row.trim().replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); }); };
        var head = cells(l);
        var html = '<div class="aiq-scroll"><table><tr>' + head.map(function (h) { return '<th>' + inline(h) + '</th>'; }).join('') + '</tr>';
        i += 2;
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
          html += '<tr>' + cells(lines[i]).map(function (c) { return '<td>' + inline(c) + '</td>'; }).join('') + '</tr>';
          i += 1;
        }
        out.push(html + '</table></div>');
        continue;
      }
      var ul = l.match(/^\s*[-*•]\s+(.*)$/);
      var ol = l.match(/^\s*\d+[.)]\s+(.*)$/);
      if (ul || ol) {
        var want = ul ? 'ul' : 'ol';
        if (list !== want) { closeList(); out.push('<' + want + '>'); list = want; }
        out.push('<li>' + inline((ul || ol)[1]) + '</li>');
      } else if (!l.trim()) {
        closeList();
      } else {
        closeList();
        out.push('<p>' + inline(l.replace(/^#+\s*/, '')) + '</p>');
      }
      i += 1;
    }
    closeList();
    return out.join('');
  }
  function fmtCell(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
    return String(v);
  }
  function tableHtml(t) {
    var rows = t.rows.slice(0, 100);
    var h = '<div class="aiq-scroll"><table><tr>' + t.columns.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr>';
    rows.forEach(function (r) { h += '<tr>' + r.map(function (c) { return '<td>' + esc(fmtCell(c)) + '</td>'; }).join('') + '</tr>'; });
    return h + '</table></div>' + (t.rows.length > rows.length || t.truncated ? '<div class="aiq-meta">Showing first ' + rows.length + ' rows</div>' : '');
  }

  /* ---------------------------------------------------------------- auth */
  function inApex() { return !!(window.apex && apex.server && typeof apex.server.process === 'function'); }
  function authHeaders() {
    if (inApex() && !cfg.testKey) {
      return new Promise(function (resolve, reject) {
        apex.server.process(cfg.tokenProcess, {}, { dataType: 'text' }).then(function (t) {
          t = String(t || '').trim();
          if (t.indexOf('aq1.') !== 0) reject(new Error('AskIQ is not set up in this APEX app (Ajax Callback ' + cfg.tokenProcess + ' missing or failing).'));
          else resolve({ Authorization: 'Bearer ' + t });
        }, function () { reject(new Error('Could not get an AskIQ token from APEX (Ajax Callback ' + cfg.tokenProcess + ').')); });
      });
    }
    var key = cfg.testKey;
    try { key = key || sessionStorage.getItem('askiq_key') || ''; } catch (e) { /* private mode */ }
    if (!key) {
      key = window.prompt('AskIQ test key (shown by the installer):') || '';
      try { if (key) sessionStorage.setItem('askiq_key', key); } catch (e) { /* ignore */ }
    }
    return Promise.resolve({ 'X-AskIQ-Key': key });
  }

  /* ---------------------------------------------------------------- state */
  var history = [];      // [{q,a}] for follow-up questions
  var saved = [];        // rendered messages for this browser tab
  try { var s = JSON.parse(sessionStorage.getItem(STORE) || '{}'); history = s.history || []; saved = s.saved || []; } catch (e) { /* ignore */ }
  function persist() {
    try { sessionStorage.setItem(STORE, JSON.stringify({ history: history.slice(-3), saved: saved.slice(-20) })); } catch (e) { /* full or private */ }
  }

  /* ---------------------------------------------------------------- UI */
  var root, panel, body, input, sendBtn, busy = false;

  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function scroll() { body.scrollTop = body.scrollHeight; }

  function addUser(text) {
    var m = el('div', 'aiq-msg aiq-u');
    m.appendChild(el('div', 'aiq-bub', esc(text)));
    body.appendChild(m); scroll();
  }
  function addBot(html) {
    var m = el('div', 'aiq-msg aiq-b');
    var b = el('div', 'aiq-bub', html || '');
    m.appendChild(b); body.appendChild(m); scroll();
    return b;
  }
  function botExtras(sqls, table, ms) {
    var h = '';
    if (table && table.rows && table.rows.length) h += '<details><summary>Show data (' + table.rows.length + (table.truncated ? '+' : '') + ' rows)</summary>' + tableHtml(table) + '</details>';
    var ok = sqls.filter(function (s) { return s.sql; });
    if (ok.length) {
      h += '<details><summary>Show SQL (' + ok.length + ' quer' + (ok.length > 1 ? 'ies' : 'y') + ')</summary>' + ok.map(function (s) {
        return '<pre>' + esc(s.sql) + '</pre>' + (s.error ? '<div class="aiq-err">' + esc(s.error) + '</div>' : '<div class="aiq-meta">' + s.rows + ' rows</div>');
      }).join('') + '</details>';
    }
    if (ms) h += '<div class="aiq-meta">Answered in ' + (ms / 1000).toFixed(1) + ' s</div>';
    return h ? '<div class="aiq-more">' + h + '</div>' : '';
  }
  function welcome() {
    var b = addBot('<p>Hi! Ask me anything about your data - I will query the database and explain the answer.</p>');
    fetch(BASE + '/api/examples').then(function (r) { return r.json(); }).then(function (j) {
      if (!j.examples || !j.examples.length) return;
      var chips = el('div', 'aiq-chips');
      j.examples.slice(0, 6).forEach(function (q) {
        var c = el('button', 'aiq-chip', esc(q));
        c.type = 'button';
        c.onclick = function () { send(q); };
        chips.appendChild(c);
      });
      b.appendChild(chips); scroll();
    }).catch(function () { /* examples are optional */ });
  }
  function restore() {
    saved.forEach(function (m) { if (m.u) addUser(m.u); else addBot(m.b); });
  }

  function send(text) {
    text = String(text || input.value || '').trim();
    if (!text || busy) return;
    busy = true; sendBtn.disabled = true; input.value = '';
    addUser(text);
    saved.push({ u: text });
    var bub = addBot('<div class="aiq-status"><span class="aiq-spin"></span><span>Connecting...</span></div>');
    var statusEl = bub.querySelector('.aiq-status span:last-child');
    var sqls = [];
    var answer = null;
    var table = null;
    var ms = 0;
    var failed = null;

    function setStatus(t) { if (statusEl) statusEl.textContent = t; }
    function finish() {
      busy = false; sendBtn.disabled = false;
      var html;
      if (failed && !answer) html = '<p class="aiq-err">' + esc(failed) + '</p>' + botExtras(sqls, null, 0);
      else html = md(answer || 'No answer.') + botExtras(sqls, table, ms);
      bub.innerHTML = html;
      saved.push({ b: html });
      if (answer) history.push({ q: text, a: answer });
      persist(); scroll(); input.focus();
    }

    authHeaders().then(function (auth) {
      return fetch(BASE + '/api/ask', {
        method: 'POST',
        headers: Object.assign({ 'Content-Type': 'application/json' }, auth),
        body: JSON.stringify({ question: text, history: history.slice(-3) }),
      });
    }).then(function (r) {
      if (!r.ok) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (r.status === 401) { try { sessionStorage.removeItem('askiq_key'); } catch (e) { /* ignore */ } }
          throw new Error(j.error || ('AskIQ error ' + r.status));
        });
      }
      var reader = r.body.getReader();
      var dec = new TextDecoder();
      var buf = '';
      function handle(ev) {
        if (ev.t === 'status' || ev.t === 'queue') setStatus(ev.text);
        else if (ev.t === 'sql') { sqls.push(ev); setStatus(ev.error ? 'Query ' + ev.n + ' failed - fixing it...' : 'Query ' + ev.n + ': ' + ev.rows + ' rows. Analysing...'); }
        else if (ev.t === 'answer') answer = ev.text;
        else if (ev.t === 'table') table = ev;
        else if (ev.t === 'error') failed = ev.text;
        else if (ev.t === 'done') ms = ev.ms;
      }
      function pump() {
        return reader.read().then(function (x) {
          if (x.done) return;
          buf += dec.decode(x.value, { stream: true });
          var parts = buf.split('\n');
          buf = parts.pop();
          parts.forEach(function (p) { if (p.trim()) { try { handle(JSON.parse(p)); } catch (e) { /* partial */ } } });
          return pump();
        });
      }
      return pump();
    }).catch(function (e) {
      failed = /Failed to fetch|NetworkError|Load failed/i.test(e.message)
        ? 'Cannot reach the AskIQ server at ' + BASE + '. If it uses a self-signed certificate, open ' + BASE + ' once in this browser and accept it.'
        : e.message;
    }).then(finish);
  }

  function build() {
    var st = el('style'); st.textContent = css; document.head.appendChild(st);
    root = el('div', 'aiq-root');
    var btn = el('button', 'aiq-btn', ICON + '<span class="aiq-dot"></span>');
    btn.type = 'button'; btn.title = cfg.title; btn.setAttribute('aria-label', 'Open ' + cfg.title);
    panel = el('div', 'aiq-panel');
    panel.setAttribute('role', 'dialog');
    panel.innerHTML = '<div class="aiq-head"><div class="aiq-logo">AI</div><div class="aiq-t"><b>' + esc(cfg.title) + '</b><small>' + esc(cfg.subtitle) + '</small></div>'
      + '<button type="button" class="aiq-clear" title="New chat">&#8635;</button><button type="button" class="aiq-close" title="Close">&#10005;</button></div>'
      + '<div class="aiq-body"></div>'
      + '<div class="aiq-foot"><textarea placeholder="Ask a question..." rows="1"></textarea><button type="button">Send</button></div>';
    body = panel.querySelector('.aiq-body');
    input = panel.querySelector('textarea');
    sendBtn = panel.querySelector('.aiq-foot button');
    root.appendChild(panel); root.appendChild(btn); document.body.appendChild(root);

    var started = false;
    function open(v) {
      panel.classList.toggle('aiq-open', v);
      btn.querySelector('.aiq-dot').style.display = 'none';
      if (v && !started) { started = true; if (saved.length) restore(); else welcome(); }
      if (v) setTimeout(function () { input.focus(); }, 50);
    }
    btn.onclick = function () { open(!panel.classList.contains('aiq-open')); };
    panel.querySelector('.aiq-close').onclick = function () { open(false); };
    panel.querySelector('.aiq-clear').onclick = function () {
      if (busy) return;
      history = []; saved = []; persist(); body.innerHTML = ''; welcome();
    };
    sendBtn.onclick = function () { send(); };
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
      if (e.key === 'Escape') open(false);
    });
    window.AskIQ = { open: function () { open(true); }, close: function () { open(false); }, ask: function (q) { open(true); send(q); } };
    if (cfg.open) open(true);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
