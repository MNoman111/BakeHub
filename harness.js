const Module = require('module');
const fake = require('./fakemongo');
const orig = Module._load;
Module._load = function (req) { if (req === 'mongodb') return fake; return orig.apply(this, arguments); };
process.env.MONGODB_URI = 'mongodb://fake';
process.env.MONGODB_DB = 'bakery';
process.env.JWT_SECRET = 'test-secret';
const app = require('./api/index.js');
const server = app.listen(3100, () => {
  const { spawn } = require('child_process');
  const t = spawn('node', ['smoketest.js'], { stdio: 'inherit', env: { ...process.env, BASE: 'http://localhost:3100' } });
  t.on('exit', (code) => server.close(() => process.exit(code || 0)));
});
