const { MongoMemoryServer } = require('mongodb-memory-server');
(async () => {
  let mongod;
  try { mongod = await MongoMemoryServer.create({ binary: { version: '7.0.14' } }); }
  catch (e) { console.error('MEMSERVER_FAIL:', e.message); process.exit(2); }
  process.env.MONGODB_URI = mongod.getUri();
  process.env.MONGODB_DB = 'bakery';
  process.env.JWT_SECRET = 'test-secret';
  process.env.BASE = 'http://localhost:3100';
  const app = require('./api/index.js');
  const server = app.listen(3100, () => {
    console.log('test server up on 3100');
    const { execSync } = require('child_process');
    let code = 0;
    try { execSync('node smoketest.js', { stdio: 'inherit', env: process.env }); }
    catch (e) { code = 1; }
    server.close();
    mongod.stop().then(() => process.exit(code));
  });
})();
