// Optional: run `npm run seed` locally to initialize the database before the
// first deploy. (The app also initializes automatically on first request.)
require('../lib/load-env');
const { getDb } = require('../lib/mongo');

(async () => {
  try {
    const db = await getDb();
    const users = await db.collection('users').countDocuments();
    const products = await db.collection('products').countDocuments();
    console.log(`Database ready: ${users} users, ${products} products.`);
    process.exit(0);
  } catch (e) {
    console.error('Setup failed:', e.message);
    process.exit(1);
  }
})();
