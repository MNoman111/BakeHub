// MongoDB connection helper, tuned for serverless (Vercel).
// The client is cached on the Node global so it survives warm invocations
// instead of opening a new connection on every request.
const { MongoClient } = require('mongodb');
const bcrypt = require('bcryptjs');

const URI = process.env.MONGODB_URI;
const DB_NAME = process.env.MONGODB_DB || 'bakery';

let cached = global.__bakeryMongo;
if (!cached) cached = global.__bakeryMongo = { client: null, db: null, promise: null };

async function getDb() {
  if (cached.db) return cached.db;
  if (!cached.promise) {
    if (!URI) throw new Error('MONGODB_URI environment variable is not set');
    const client = new MongoClient(URI, { maxPoolSize: 5 });
    cached.promise = client.connect().then(async (c) => {
      cached.client = c;
      const db = c.db(DB_NAME);
      await ensureIndexes(db);
      await ensureSeed(db);
      return db;
    });
  }
  cached.db = await cached.promise;
  return cached.db;
}

// Atomic auto-increment integer ids (kept numeric so the frontend logic is unchanged).
async function nextId(db, name) {
  await db.collection('counters').updateOne({ _id: name }, { $inc: { seq: 1 } }, { upsert: true });
  const doc = await db.collection('counters').findOne({ _id: name });
  return doc.seq;
}

async function ensureIndexes(db) {
  await Promise.all([
    db.collection('users').createIndex({ id: 1 }, { unique: true }).catch(() => {}),
    db.collection('users').createIndex({ username: 1 }, { unique: true }).catch(() => {}),
    db.collection('branches').createIndex({ id: 1 }, { unique: true }).catch(() => {}),
    db.collection('products').createIndex({ id: 1 }, { unique: true }).catch(() => {}),
    db.collection('products').createIndex({ branchId: 1 }).catch(() => {}),
    db.collection('sales').createIndex({ id: 1 }, { unique: true }).catch(() => {}),
    db.collection('sales').createIndex({ branchId: 1, createdAt: 1 }).catch(() => {}),
    db.collection('sales').createIndex({ createdAt: 1 }).catch(() => {}),
    db.collection('stockMovements').createIndex({ branchId: 1, createdAt: 1 }).catch(() => {}),
    db.collection('stockMovements').createIndex({ createdAt: 1 }).catch(() => {}),
  ]);
}

// Seeds demo data once. Idempotent: guarded by the settings document.
async function ensureSeed(db) {
  const existing = await db.collection('settings').findOne({ _id: 'app' });
  if (existing) return;

  const now = new Date().toISOString();

  await db.collection('settings').insertOne({
    _id: 'app',
    storeName: 'Sweet Crumbs Bakery',
    currency: 'PKR',
    currencySymbol: 'Rs',
    defaultTaxRate: 5,
    footerNote: 'Thank you for your purchase! Items once sold are not returnable.'
  });

  const mkBranch = async (name, address, phone) => {
    const id = await nextId(db, 'branches');
    const branch = { id, name, address, phone, active: true, createdAt: now };
    await db.collection('branches').insertOne(branch);
    return branch;
  };
  const b1 = await mkBranch('Gulberg Branch', 'MM Alam Road, Gulberg III, Lahore', '042-111-222-333');
  const b2 = await mkBranch('DHA Branch', 'Phase 5 Commercial, DHA, Lahore', '042-444-555-666');

  const mkUser = async (u) => {
    const id = await nextId(db, 'users');
    await db.collection('users').insertOne({
      id, username: u.username, passwordHash: bcrypt.hashSync(u.password, 8),
      name: u.name, role: u.role, branchId: u.branchId, active: true, createdAt: now
    });
  };
  await mkUser({ username: 'admin', password: 'admin123', name: 'System Administrator', role: 'admin', branchId: null });
  await mkUser({ username: 'manager1', password: 'manager123', name: 'Ayesha Khan', role: 'manager', branchId: b1.id });
  await mkUser({ username: 'cashier1', password: 'cashier123', name: 'Bilal Ahmed', role: 'employee', branchId: b1.id });
  await mkUser({ username: 'manager2', password: 'manager123', name: 'Hamza Tariq', role: 'manager', branchId: b2.id });
  await mkUser({ username: 'cashier2', password: 'cashier123', name: 'Sara Malik', role: 'employee', branchId: b2.id });

  const baseProducts = [
    { name: 'Chocolate Cake (1lb)', category: 'Cakes', price: 1200, stock: 15, lowStockThreshold: 5 },
    { name: 'Vanilla Cupcake', category: 'Cupcakes', price: 150, stock: 60, lowStockThreshold: 12 },
    { name: 'Croissant', category: 'Pastries', price: 220, stock: 40, lowStockThreshold: 10 },
    { name: 'Chicken Patties', category: 'Savoury', price: 180, stock: 50, lowStockThreshold: 15 },
    { name: 'Brown Bread (Large)', category: 'Bread', price: 260, stock: 25, lowStockThreshold: 8 },
    { name: 'Cinnamon Roll', category: 'Pastries', price: 200, stock: 30, lowStockThreshold: 10 },
    { name: 'Chocolate Chip Cookie', category: 'Cookies', price: 90, stock: 4, lowStockThreshold: 20 },
    { name: 'Donut (Glazed)', category: 'Donuts', price: 130, stock: 35, lowStockThreshold: 12 }
  ];
  for (const b of [b1, b2]) {
    for (const p of baseProducts) {
      const id = await nextId(db, 'products');
      await db.collection('products').insertOne({ id, branchId: b.id, ...p, active: true, createdAt: now });
    }
  }
  console.log('Seeded fresh demo data into MongoDB.');
}

module.exports = { getDb, nextId, bcrypt };
