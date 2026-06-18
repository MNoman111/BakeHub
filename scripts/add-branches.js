// Top up an EXISTING database to the full set of demo branches.
// Safe to run repeatedly — existing branches/users/products are left untouched;
// only missing ones are created.
//
// Usage (with your Atlas connection string available):
//   MONGODB_URI="mongodb+srv://..." npm run add-branches
require('dotenv').config?.({ path: '.env.local' });
const { getDb, ensureAllBranches } = require('../lib/mongo');

(async () => {
  try {
    const db = await getDb();
    const before = await db.collection('branches').countDocuments();
    await ensureAllBranches(db);
    const branches = await db.collection('branches').countDocuments();
    const users = await db.collection('users').countDocuments();
    const products = await db.collection('products').countDocuments();
    console.log(`Branches: ${before} -> ${branches}.  Users: ${users}.  Products: ${products}.`);
    console.log('Done. New managers/cashiers use passwords manager123 / cashier123.');
    process.exit(0);
  } catch (e) {
    console.error('Failed:', e.message);
    process.exit(1);
  }
})();
