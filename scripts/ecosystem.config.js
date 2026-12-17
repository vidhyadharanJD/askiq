/* pm2 process file - reads settings from /u01/reactJS/askiq/askiq.env */
const fs = require('fs');
const path = require('path');
const BASE = process.env.ASKIQ_BASE || '/u01/reactJS/askiq';
const env = {};
for (const line of fs.readFileSync(path.join(BASE, 'askiq.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)=(.*)$/);
  if (!m) continue;
  const q = m[2].match(/^'([\s\S]*)'$/);
  env[m[1]] = q ? q[1].replace(/'\\''/g, "'") : m[2];
}
module.exports = {
  apps: [{
    name: 'askiq',
    cwd: path.join(BASE, 'app', 'server'),
    script: 'src/index.js',
    instances: 1, exec_mode: 'fork',   // one process: it holds the queue that protects the CPU from parallel AI jobs
    max_memory_restart: '500M',
    kill_timeout: 15000,
    env,
    out_file: path.join(BASE, 'logs', 'app.out.log'),
    error_file: path.join(BASE, 'logs', 'app.err.log'),
    time: true,
  }],
};
