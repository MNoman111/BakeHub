// Minimal .env loader — no external dependency (replaces dotenv for local scripts).
// Reads .env.local then .env from the current working directory and sets any
// variables that aren't already defined in the environment. On Vercel you set
// env vars in the dashboard instead, so this simply does nothing there.
const fs = require('fs');
const path = require('path');

function load(file) {
  const p = path.join(process.cwd(), file);
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/); // skips blank/# lines
    if (!m) continue;
    let [, key, val] = m;
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

load('.env.local');
load('.env');

module.exports = {};
