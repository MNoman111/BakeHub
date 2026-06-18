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
    db.collection('vouchers').createIndex({ code: 1 }, { unique: true }).catch(() => {}),
  ]);
}

// Initializes starter data once on a fresh database. Idempotent: guarded by the settings document.
async function ensureSeed(db) {
  const existing = await db.collection('settings').findOne({ _id: 'app' });
  if (existing) return;

  await db.collection('settings').insertOne({
    _id: 'app',
    storeName: 'Sweet Crumbs Bakery',
    currency: 'PKR',
    currencySymbol: 'Rs',
    defaultTaxRate: 5,
    footerNote: 'Thank you for your purchase! Items once sold are not returnable.'
  });

  // The single admin account.
  const adminId = await nextId(db, 'users');
  await db.collection('users').insertOne({
    id: adminId, username: 'admin', passwordHash: bcrypt.hashSync('admin123', 8),
    name: 'System Administrator', role: 'admin', branchId: null, active: true, createdAt: new Date().toISOString()
  });

  // A couple of ready-to-use, all-branch voucher codes.
  const now = new Date().toISOString();
  await db.collection('vouchers').insertMany([
    { id: await nextId(db, 'vouchers'), code: 'WELCOME10', description: '10% off your order (max Rs 500)', type: 'percent', value: 10, minPurchase: 0, maxDiscount: 500, validFrom: null, validTo: null, usageLimit: 0, usedCount: 0, branchId: null, active: true, createdAt: now },
    { id: await nextId(db, 'vouchers'), code: 'FLAT200', description: 'Rs 200 off on orders above Rs 1500', type: 'amount', value: 200, minPurchase: 1500, maxDiscount: 0, validFrom: null, validTo: null, usageLimit: 0, usedCount: 0, branchId: null, active: true, createdAt: now }
  ]);

  await ensureAllBranches(db);
  console.log(`Initialized database with ${BRANCHES.length} branches.`);
}

// Starter product catalogue used for every branch.
const BASE_PRODUCTS = [
  { name: 'Chocolate Cake (1lb)', category: 'Cakes', price: 1200, stock: 15, lowStockThreshold: 5 },
  { name: 'Vanilla Cupcake', category: 'Cupcakes', price: 150, stock: 60, lowStockThreshold: 12 },
  { name: 'Croissant', category: 'Pastries', price: 220, stock: 40, lowStockThreshold: 10 },
  { name: 'Chicken Patties', category: 'Savoury', price: 180, stock: 50, lowStockThreshold: 15 },
  { name: 'Brown Bread (Large)', category: 'Bread', price: 260, stock: 25, lowStockThreshold: 8 },
  { name: 'Cinnamon Roll', category: 'Pastries', price: 200, stock: 30, lowStockThreshold: 10 },
  { name: 'Chocolate Chip Cookie', category: 'Cookies', price: 90, stock: 4, lowStockThreshold: 20 },
  { name: 'Donut (Glazed)', category: 'Donuts', price: 130, stock: 35, lowStockThreshold: 12 }
];

// 12 branches, each with a manager (managerN / manager123) and a cashier (cashierN / cashier123).
const BRANCHES = [
  { name: 'Gulberg Branch', address: 'MM Alam Road, Gulberg III, Lahore', phone: '042-111-000-001', manager: { username: 'manager1', name: 'Ayesha Khan' }, cashier: { username: 'cashier1', name: 'Bilal Ahmed' } },
  { name: 'DHA Branch', address: 'Phase 5 Commercial, DHA, Lahore', phone: '042-111-000-002', manager: { username: 'manager2', name: 'Hamza Tariq' }, cashier: { username: 'cashier2', name: 'Sara Malik' } },
  { name: 'Johar Town Branch', address: 'Main Boulevard, Johar Town, Lahore', phone: '042-111-000-003', manager: { username: 'manager3', name: 'Usman Ali' }, cashier: { username: 'cashier3', name: 'Fatima Noor' } },
  { name: 'Model Town Branch', address: 'Link Road, Model Town, Lahore', phone: '042-111-000-004', manager: { username: 'manager4', name: 'Imran Sheikh' }, cashier: { username: 'cashier4', name: 'Zainab Riaz' } },
  { name: 'Bahria Town Branch', address: 'Sector C Commercial, Bahria Town, Lahore', phone: '042-111-000-005', manager: { username: 'manager5', name: 'Adnan Yousuf' }, cashier: { username: 'cashier5', name: 'Hira Saleem' } },
  { name: 'Faisal Town Branch', address: 'Akbar Chowk, Faisal Town, Lahore', phone: '042-111-000-006', manager: { username: 'manager6', name: 'Kashif Mahmood' }, cashier: { username: 'cashier6', name: 'Maria Aslam' } },
  { name: 'Iqbal Town Branch', address: 'Karim Block, Allama Iqbal Town, Lahore', phone: '042-111-000-007', manager: { username: 'manager7', name: 'Tariq Javed' }, cashier: { username: 'cashier7', name: 'Nida Farooq' } },
  { name: 'Garden Town Branch', address: 'Barkat Market, Garden Town, Lahore', phone: '042-111-000-008', manager: { username: 'manager8', name: 'Saad Qureshi' }, cashier: { username: 'cashier8', name: 'Ayesha Siddiqui' } },
  { name: 'Cantt Branch', address: 'Saddar Bazaar, Lahore Cantt', phone: '042-111-000-009', manager: { username: 'manager9', name: 'Bilal Hussain' }, cashier: { username: 'cashier9', name: 'Rabia Anwar' } },
  { name: 'Wapda Town Branch', address: 'Sector J, Wapda Town, Lahore', phone: '042-111-000-010', manager: { username: 'manager10', name: 'Faisal Iqbal' }, cashier: { username: 'cashier10', name: 'Komal Shah' } },
  { name: 'Valencia Town Branch', address: 'Main Commercial, Valencia Town, Lahore', phone: '042-111-000-011', manager: { username: 'manager11', name: 'Asad Mehmood' }, cashier: { username: 'cashier11', name: 'Sana Tariq' } },
  { name: 'Township Branch', address: 'Sector C1, Township, Lahore', phone: '042-111-000-012', manager: { username: 'manager12', name: 'Naveed Akhtar' }, cashier: { username: 'cashier12', name: 'Iqra Bashir' } }
];

// Idempotently ensure a branch, its manager + cashier, and its product catalogue exist.
async function ensureBranch(db, def, branchIndex) {
  const now = new Date().toISOString();
  let branch = await db.collection('branches').findOne({ name: def.name });
  if (!branch) {
    branch = { id: await nextId(db, 'branches'), name: def.name, address: def.address, phone: def.phone, active: true, createdAt: now };
    await db.collection('branches').insertOne(branch);
  }
  for (const [role, u, pwd] of [['manager', def.manager, 'manager123'], ['employee', def.cashier, 'cashier123']]) {
    if (!(await db.collection('users').findOne({ username: u.username }))) {
      await db.collection('users').insertOne({
        id: await nextId(db, 'users'), username: u.username, passwordHash: bcrypt.hashSync(pwd, 8),
        name: u.name, role, branchId: branch.id, active: true, createdAt: now
      });
    }
  }
  if ((await db.collection('products').countDocuments({ branchId: branch.id })) === 0) {
    for (const p of BASE_PRODUCTS) {
      // Vary stock a little per branch so the combined view is realistic (branch 1 stays at base).
      const stock = p.stock + branchIndex;
      await db.collection('products').insertOne({ id: await nextId(db, 'products'), branchId: branch.id, ...p, stock, active: true, createdAt: now });
    }
  }
  return branch;
}

// Ensure all configured branches exist (safe to run repeatedly on an existing DB).
async function ensureAllBranches(db) {
  const created = [];
  for (let i = 0; i < BRANCHES.length; i++) created.push(await ensureBranch(db, BRANCHES[i], i));
  return created;
}

module.exports = { getDb, nextId, bcrypt, ensureAllBranches, BRANCHES };
