const express = require('express');
const jwt = require('jsonwebtoken');
const path = require('path');
const { getDb, nextId, bcrypt } = require('../lib/mongo');
const { withCache, ttlForRange } = require('../lib/cache');

const app = express();
const JWT_SECRET = process.env.JWT_SECRET || 'bakery-pos-dev-secret-change-me';

app.use(express.json({ limit: '1mb' }));

// Serve the SPA + static assets (works locally and on Vercel since all routes hit this function).
app.use(express.static(path.join(__dirname, '..', 'public')));

// ---------- helpers ----------
async function cols() {
  const db = await getDb();
  return {
    db,
    users: db.collection('users'),
    branches: db.collection('branches'),
    products: db.collection('products'),
    sales: db.collection('sales'),
    movements: db.collection('stockMovements'),
    settings: db.collection('settings')
  };
}

const route = (fn) => async (req, res) => {
  try { await fn(req, res); }
  catch (e) { console.error(e); if (!res.headersSent) res.status(500).json({ error: 'Server error' }); }
};

function sign(user) {
  return jwt.sign({ id: user.id, role: user.role, branchId: user.branchId }, JWT_SECRET, { expiresIn: '12h' });
}
function publicUser(u) { if (!u) return null; const { passwordHash, _id, ...rest } = u; return rest; }
function publicSettings(s) { if (!s) return s; const { _id, ...rest } = s; return rest; }

async function auth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Not authenticated' });
    const payload = jwt.verify(token, JWT_SECRET);
    const { users } = await cols();
    const user = await users.findOne({ id: payload.id, active: true });
    if (!user) return res.status(401).json({ error: 'Account not found or disabled' });
    req.user = user;
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Session expired, please log in again' });
  }
}
function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'You do not have permission for this action' });
    next();
  };
}
function canAccessBranch(req, branchId) {
  if (req.user.role === 'admin') return true;
  return req.user.branchId === Number(branchId);
}
function inRange(iso, from, to) {
  const t = new Date(iso).getTime();
  if (from && t < new Date(from + 'T00:00:00').getTime()) return false;
  if (to && t > new Date(to + 'T23:59:59.999').getTime()) return false;
  return true;
}

// createdAt is stored as a UTC ISO string, which sorts lexically — so a string
// range filter on it is index-friendly and avoids loading docs into Node.
function dateRangeFilter(from, to) {
  const f = {};
  if (from) f.$gte = from + 'T00:00:00.000Z';
  if (to) f.$lte = to + 'T23:59:59.999Z';
  return Object.keys(f).length ? { createdAt: f } : {};
}

// Branch + date match used by all sales reports.
function salesMatch(req) {
  const m = {};
  if (req.user.role === 'admin') { if (req.query.branchId) m.branchId = Number(req.query.branchId); }
  else m.branchId = req.user.branchId;
  return { ...m, ...dateRangeFilter(req.query.from, req.query.to) };
}

function reportBranchKey(req) {
  if (req.user.role === 'admin') return req.query.branchId ? `b${req.query.branchId}` : 'all';
  return `b${req.user.branchId}`;
}

// ---------- auth ----------
app.post('/api/login', route(async (req, res) => {
  const { username, password } = req.body || {};
  const { users } = await cols();
  const user = await users.findOne({ username: { $regex: `^${String(username || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } });
  if (!user || !user.active || !bcrypt.compareSync(String(password || ''), user.passwordHash)) {
    return res.status(401).json({ error: 'Invalid username or password' });
  }
  res.json({ token: sign(user), user: publicUser(user) });
}));

app.get('/api/me', auth, route(async (req, res) => {
  const { branches, settings } = await cols();
  const branch = req.user.branchId ? await branches.findOne({ id: req.user.branchId }) : null;
  const s = await settings.findOne({ _id: 'app' });
  res.json({ user: publicUser(req.user), branch: branch ? publicUser(branch) : null, settings: publicSettings(s) });
}));

// ---------- settings (admin) ----------
app.get('/api/settings', auth, route(async (req, res) => {
  const { settings } = await cols();
  res.json(publicSettings(await settings.findOne({ _id: 'app' })));
}));
app.put('/api/settings', auth, requireRole('admin'), route(async (req, res) => {
  const { settings } = await cols();
  const allowed = ['storeName', 'currencySymbol', 'defaultTaxRate', 'footerNote'];
  const update = {};
  for (const k of allowed) if (k in req.body) update[k] = req.body[k];
  await settings.updateOne({ _id: 'app' }, { $set: update });
  res.json(publicSettings(await settings.findOne({ _id: 'app' })));
}));

// ---------- branches ----------
app.get('/api/branches', auth, route(async (req, res) => {
  const { branches } = await cols();
  const q = req.user.role === 'admin' ? {} : { id: req.user.branchId };
  res.json((await branches.find(q).sort({ id: 1 }).toArray()).map(publicUser));
}));

app.post('/api/branches', auth, requireRole('admin'), route(async (req, res) => {
  const { name, address, phone } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Branch name is required' });
  const { db, branches } = await cols();
  const branch = { id: await nextId(db, 'branches'), name, address: address || '', phone: phone || '', active: true, createdAt: new Date().toISOString() };
  await branches.insertOne(branch);
  res.status(201).json(publicUser(branch));
}));

app.put('/api/branches/:id', auth, requireRole('admin'), route(async (req, res) => {
  const { branches } = await cols();
  const id = Number(req.params.id);
  const update = {};
  ['name', 'address', 'phone', 'active'].forEach(k => { if (k in req.body) update[k] = req.body[k]; });
  const r = await branches.findOneAndUpdate({ id }, { $set: update }, { returnDocument: 'after' });
  const doc = r && r.value ? r.value : r;
  if (!doc) return res.status(404).json({ error: 'Branch not found' });
  res.json(publicUser(doc));
}));

// ---------- users ----------
app.get('/api/users', auth, requireRole('admin', 'manager'), route(async (req, res) => {
  const { users } = await cols();
  const q = req.user.role === 'manager' ? { branchId: req.user.branchId, role: 'employee' } : {};
  res.json((await users.find(q).sort({ id: 1 }).toArray()).map(publicUser));
}));

app.post('/api/users', auth, requireRole('admin', 'manager'), route(async (req, res) => {
  const { username, password, name, role, branchId } = req.body || {};
  if (!username || !password || !name || !role) return res.status(400).json({ error: 'username, password, name and role are required' });
  const { db, users, branches } = await cols();
  if (await users.findOne({ username: { $regex: `^${String(username).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } }))
    return res.status(409).json({ error: 'Username already exists' });

  let finalRole = role, finalBranch = branchId ? Number(branchId) : null;
  if (req.user.role === 'manager') {
    finalRole = 'employee';
    finalBranch = req.user.branchId;
  } else {
    if (role === 'admin') return res.status(400).json({ error: 'Only one admin is allowed. Create a manager or employee instead.' });
    if (!['manager', 'employee'].includes(role)) return res.status(400).json({ error: 'Role must be manager or employee' });
    if (!finalBranch) return res.status(400).json({ error: 'A branch is required for managers and employees' });
    if (!(await branches.findOne({ id: finalBranch }))) return res.status(400).json({ error: 'Branch does not exist' });
  }

  const user = {
    id: await nextId(db, 'users'), username,
    passwordHash: bcrypt.hashSync(password, 8),
    name, role: finalRole, branchId: finalBranch, active: true, createdAt: new Date().toISOString()
  };
  await users.insertOne(user);
  res.status(201).json(publicUser(user));
}));

app.put('/api/users/:id', auth, requireRole('admin', 'manager'), route(async (req, res) => {
  const { users, branches } = await cols();
  const user = await users.findOne({ id: Number(req.params.id) });
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.role === 'admin') return res.status(403).json({ error: 'The admin account cannot be modified here' });
  if (req.user.role === 'manager' && (user.branchId !== req.user.branchId || user.role !== 'employee'))
    return res.status(403).json({ error: 'Managers can only manage employees in their own branch' });

  const update = {};
  if ('name' in req.body) update.name = req.body.name;
  if ('active' in req.body) update.active = !!req.body.active;
  if (req.body.password) update.passwordHash = bcrypt.hashSync(req.body.password, 8);
  if (req.user.role === 'admin') {
    if ('role' in req.body && ['manager', 'employee'].includes(req.body.role)) update.role = req.body.role;
    if ('branchId' in req.body && (await branches.findOne({ id: Number(req.body.branchId) }))) update.branchId = Number(req.body.branchId);
  }
  await users.updateOne({ id: user.id }, { $set: update });
  res.json(publicUser(await users.findOne({ id: user.id })));
}));

// ---------- products / inventory ----------
app.get('/api/products', auth, route(async (req, res) => {
  const { products } = await cols();
  let branchId = null;
  if (req.user.role === 'admin') branchId = req.query.branchId ? Number(req.query.branchId) : null;
  else branchId = req.user.branchId;
  const q = branchId ? { branchId } : {};
  res.json((await products.find(q).sort({ id: 1 }).toArray()).map(publicUser));
}));

app.post('/api/products', auth, requireRole('admin', 'manager'), route(async (req, res) => {
  const { name, category, price, stock, lowStockThreshold } = req.body || {};
  const branchId = req.user.role === 'admin' ? Number(req.body.branchId) : req.user.branchId;
  if (!name || price == null) return res.status(400).json({ error: 'Product name and price are required' });
  const { db, branches, products, movements } = await cols();
  if (!branchId || !(await branches.findOne({ id: branchId }))) return res.status(400).json({ error: 'Valid branch is required' });
  if (!canAccessBranch(req, branchId)) return res.status(403).json({ error: 'Cannot add products to another branch' });

  const now = new Date().toISOString();
  const product = {
    id: await nextId(db, 'products'), branchId, name, category: category || 'General',
    price: Number(price), stock: Number(stock) || 0, lowStockThreshold: Number(lowStockThreshold) || 5,
    active: true, createdAt: now
  };
  await products.insertOne(product);
  if (product.stock > 0) {
    await movements.insertOne({ id: await nextId(db, 'stockMovements'), branchId, productId: product.id, type: 'add', qty: product.stock, byUserId: req.user.id, note: 'Initial stock', createdAt: now });
  }
  res.status(201).json(publicUser(product));
}));

app.put('/api/products/:id', auth, requireRole('admin', 'manager'), route(async (req, res) => {
  const { products } = await cols();
  const product = await products.findOne({ id: Number(req.params.id) });
  if (!product) return res.status(404).json({ error: 'Product not found' });
  if (!canAccessBranch(req, product.branchId)) return res.status(403).json({ error: 'Cannot edit products in another branch' });
  const update = {};
  ['name', 'category', 'active'].forEach(k => { if (k in req.body) update[k] = req.body[k]; });
  if ('price' in req.body) update.price = Number(req.body.price);
  if ('lowStockThreshold' in req.body) update.lowStockThreshold = Number(req.body.lowStockThreshold);
  await products.updateOne({ id: product.id }, { $set: update });
  res.json(publicUser(await products.findOne({ id: product.id })));
}));

// Delete a product (admin & manager). Blocked if it already has sales history,
// since past receipts/reports reference it — those should be deactivated instead.
app.delete('/api/products/:id', auth, requireRole('admin', 'manager'), route(async (req, res) => {
  const { products, sales, movements } = await cols();
  const product = await products.findOne({ id: Number(req.params.id) });
  if (!product) return res.status(404).json({ error: 'Product not found' });
  if (!canAccessBranch(req, product.branchId)) return res.status(403).json({ error: 'Cannot delete products in another branch' });
  const sold = await sales.countDocuments({ 'items.productId': product.id });
  if (sold > 0) return res.status(409).json({ error: 'This item already has sales history, so it can\'t be deleted. Mark it inactive instead (Edit → uncheck Active).' });
  await products.deleteOne({ id: product.id });
  await movements.deleteMany({ productId: product.id }); // clean up its stock-add records
  res.json({ ok: true, deleted: product.id });
}));

// Add / adjust stock (managers & admin)
app.post('/api/stock', auth, requireRole('admin', 'manager'), route(async (req, res) => {
  const { productId, qty, note } = req.body || {};
  const { db, products, movements } = await cols();
  const product = await products.findOne({ id: Number(productId) });
  if (!product) return res.status(404).json({ error: 'Product not found' });
  if (!canAccessBranch(req, product.branchId)) return res.status(403).json({ error: 'Cannot manage stock for another branch' });
  const amount = Number(qty);
  if (!amount || isNaN(amount)) return res.status(400).json({ error: 'A non-zero quantity is required' });
  const newStock = Math.max(product.stock + amount, 0);
  await products.updateOne({ id: product.id }, { $set: { stock: newStock } });
  await movements.insertOne({
    id: await nextId(db, 'stockMovements'), branchId: product.branchId, productId: product.id,
    type: amount >= 0 ? 'add' : 'adjust', qty: amount, byUserId: req.user.id,
    note: note || (amount >= 0 ? 'Stock added' : 'Stock adjustment'), createdAt: new Date().toISOString()
  });
  res.json(publicUser(await products.findOne({ id: product.id })));
}));

// ---------- sales / receipts ----------
app.post('/api/sales', auth, route(async (req, res) => {
  const { items, discount, discountType, taxRate, paymentMethod, amountPaid } = req.body || {};
  const branchId = req.user.role === 'admin' ? Number(req.body.branchId) : req.user.branchId;
  if (!branchId) return res.status(400).json({ error: 'Branch is required' });
  if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'Cart is empty' });

  const { db, products, sales, movements, settings } = await cols();
  const lineItems = [];
  for (const it of items) {
    const product = await products.findOne({ id: Number(it.productId), branchId });
    if (!product) return res.status(400).json({ error: 'Product not found in this branch' });
    const qty = Number(it.qty);
    if (!qty || qty <= 0) return res.status(400).json({ error: `Invalid quantity for ${product.name}` });
    if (qty > product.stock) return res.status(400).json({ error: `Not enough stock for ${product.name} (have ${product.stock})` });
    lineItems.push({ productId: product.id, name: product.name, qty, unitPrice: product.price, lineTotal: +(product.price * qty).toFixed(2) });
  }

  const subtotal = +lineItems.reduce((s, l) => s + l.lineTotal, 0).toFixed(2);
  const dType = discountType === 'percent' ? 'percent' : 'amount';
  let discountAmount = discount ? (dType === 'percent' ? +(subtotal * Number(discount) / 100).toFixed(2) : Number(discount)) : 0;
  discountAmount = Math.min(Math.max(discountAmount, 0), subtotal);
  const taxable = +(subtotal - discountAmount).toFixed(2);
  const s = await settings.findOne({ _id: 'app' });
  const rate = taxRate != null ? Number(taxRate) : s.defaultTaxRate;
  const tax = +(taxable * rate / 100).toFixed(2);
  const total = +(taxable + tax).toFixed(2);
  const paid = amountPaid != null ? Number(amountPaid) : total;
  const change = +(Math.max(paid - total, 0)).toFixed(2);

  const ts = new Date().toISOString();
  const saleId = await nextId(db, 'sales');
  const receiptNo = `R-${branchId}-${String(saleId).padStart(5, '0')}`;
  for (const l of lineItems) {
    await products.updateOne({ id: l.productId }, { $inc: { stock: -l.qty } });
    await movements.insertOne({ id: await nextId(db, 'stockMovements'), branchId, productId: l.productId, type: 'sale', qty: -l.qty, byUserId: req.user.id, note: receiptNo, createdAt: ts });
  }

  const sale = {
    id: saleId, receiptNo, branchId, userId: req.user.id, cashierName: req.user.name,
    items: lineItems, subtotal, discount: discountAmount, discountType: dType,
    taxRate: rate, tax, total, paymentMethod: paymentMethod || 'Cash', amountPaid: paid, change, createdAt: ts
  };
  await sales.insertOne(sale);
  res.status(201).json(publicUser(sale));
}));

app.get('/api/sales', auth, route(async (req, res) => {
  const { from, to } = req.query;
  const { sales } = await cols();
  const q = { ...dateRangeFilter(from, to) };
  if (req.user.role === 'admin') { if (req.query.branchId) q.branchId = Number(req.query.branchId); }
  else { q.branchId = req.user.branchId; if (req.user.role === 'employee' && req.query.mine === 'true') q.userId = req.user.id; }
  const limit = Math.min(Number(req.query.limit) || 500, 2000);
  // Sorted + limited in MongoDB (uses the branchId+createdAt index) — no full scan in Node.
  const list = await sales.find(q).sort({ createdAt: -1 }).limit(limit).toArray();
  res.json(list.map(publicUser));
}));

app.get('/api/sales/:id', auth, route(async (req, res) => {
  const { sales } = await cols();
  const sale = await sales.findOne({ id: Number(req.params.id) });
  if (!sale) return res.status(404).json({ error: 'Receipt not found' });
  if (!canAccessBranch(req, sale.branchId)) return res.status(403).json({ error: 'Not allowed to view this receipt' });
  res.json(publicUser(sale));
}));

// ---------- reports ----------
// All heavy reads run as MongoDB aggregation pipelines (server-side, index-backed)
// and the results are cached in Redis. A high-traffic dashboard therefore hits
// MongoDB at most once per TTL window instead of once per request, and a yearly
// report is computed once and then served from cache.

const round2 = (n) => +(+n || 0).toFixed(2);
const send = (res, result) => { res.set('X-Cache', result.cached ? 'HIT' : 'MISS'); res.json(result.value); };

app.get('/api/reports/sales', auth, route(async (req, res) => {
  const { sales, branches } = await cols();
  const match = salesMatch(req);
  const key = `sales:${reportBranchKey(req)}:${req.query.from || '-'}:${req.query.to || '-'}`;
  const result = await withCache(key, ttlForRange(req.query.to), async () => {
    const [summaryAgg, payAgg, dayAgg, branchAgg, branchList] = await Promise.all([
      sales.aggregate([
        { $match: match },
        { $addFields: { _q: { $sum: '$items.qty' } } },
        { $group: { _id: null, transactions: { $sum: 1 }, grossSales: { $sum: '$subtotal' }, discounts: { $sum: '$discount' }, tax: { $sum: '$tax' }, netSales: { $sum: '$total' }, itemsSold: { $sum: '$_q' } } }
      ]).toArray(),
      sales.aggregate([{ $match: match }, { $group: { _id: '$paymentMethod', total: { $sum: '$total' } } }]).toArray(),
      sales.aggregate([{ $match: match }, { $group: { _id: { $substrBytes: ['$createdAt', 0, 10] }, total: { $sum: '$total' } } }, { $sort: { _id: 1 } }]).toArray(),
      sales.aggregate([{ $match: match }, { $group: { _id: '$branchId', total: { $sum: '$total' } } }]).toArray(),
      branches.find({}).toArray()
    ]);
    const a = summaryAgg[0] || {};
    const summary = {
      transactions: a.transactions || 0, grossSales: round2(a.grossSales), discounts: round2(a.discounts),
      tax: round2(a.tax), netSales: round2(a.netSales), itemsSold: a.itemsSold || 0
    };
    const byPayment = {}; payAgg.forEach(r => { byPayment[r._id || 'Unknown'] = round2(r.total); });
    const byDay = {}; dayAgg.forEach(r => { byDay[r._id] = round2(r.total); });
    const byBranch = {}; branchAgg.forEach(r => { const b = branchList.find(x => x.id === r._id); byBranch[b ? b.name : `Branch ${r._id}`] = round2(r.total); });
    return { summary, byPayment, byDay, byBranch };
  });
  send(res, result);
}));

app.get('/api/reports/bestsellers', auth, route(async (req, res) => {
  const { sales } = await cols();
  const match = salesMatch(req);
  const key = `best:${reportBranchKey(req)}:${req.query.from || '-'}:${req.query.to || '-'}`;
  const result = await withCache(key, ttlForRange(req.query.to), async () => {
    const rows = await sales.aggregate([
      { $match: match },
      { $unwind: '$items' },
      { $group: { _id: '$items.name', qty: { $sum: '$items.qty' }, revenue: { $sum: '$items.lineTotal' } } },
      { $sort: { qty: -1 } },
      { $limit: 50 }
    ]).toArray();
    return rows.map(r => ({ name: r._id, qty: r.qty, revenue: round2(r.revenue) }));
  });
  send(res, result);
}));

app.get('/api/reports/inventory', auth, route(async (req, res) => {
  const { products, movements, users } = await cols();
  const { from, to } = req.query;
  const branchId = req.user.role === 'admin' ? (req.query.branchId ? Number(req.query.branchId) : null) : req.user.branchId;
  const key = `inv:${branchId || 'all'}:${from || '-'}:${to || '-'}`;
  // Current stock changes constantly, so inventory always uses a short TTL.
  const result = await withCache(key, 30, async () => {
    const prodQ = branchId ? { branchId } : {};
    const movRange = { ...(branchId ? { branchId } : {}), ...dateRangeFilter(from, to) };
    const [prods, movAgg, movDocs, userList, allProds] = await Promise.all([
      products.find(prodQ).sort({ id: 1 }).toArray(),
      movements.aggregate([{ $match: movRange }, { $group: { _id: '$type', qty: { $sum: '$qty' } } }]).toArray(),
      movements.find(movRange).sort({ createdAt: -1 }).limit(200).toArray(), // recent movements for the table
      users.find({}).toArray(),
      products.find({}).toArray()
    ]);
    const current = prods.map(p => ({
      id: p.id, name: p.name, category: p.category, branchId: p.branchId,
      stock: p.stock, lowStockThreshold: p.lowStockThreshold,
      value: round2(p.stock * p.price), low: p.stock <= p.lowStockThreshold
    }));
    const movements2 = movDocs.map(m => {
      const p = allProds.find(x => x.id === m.productId);
      const u = userList.find(x => x.id === m.byUserId);
      const { _id, ...rest } = m;
      return { ...rest, productName: p ? p.name : '—', byName: u ? u.name : '—' };
    });
    const lowStock = current.filter(c => c.low);
    const addedAgg = movAgg.find(r => r._id === 'add');
    const soldAgg = movAgg.find(r => r._id === 'sale');
    const totals = {
      totalProducts: current.length,
      totalUnits: current.reduce((s, c) => s + c.stock, 0),
      inventoryValue: round2(current.reduce((s, c) => s + c.value, 0)),
      lowStockCount: lowStock.length,
      added: addedAgg ? addedAgg.qty : 0,
      sold: soldAgg ? Math.abs(soldAgg.qty) : 0
    };
    return { current, movements: movements2, lowStock, totals };
  });
  send(res, result);
}));

app.get('/api/reports/zreport', auth, route(async (req, res) => {
  const { sales } = await cols();
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  const branchId = req.user.role === 'admin' ? (req.query.branchId ? Number(req.query.branchId) : null) : req.user.branchId;
  const match = { ...(branchId ? { branchId } : {}), ...dateRangeFilter(date, date) };
  const key = `z:${branchId || 'all'}:${date}`;
  const isPast = date < new Date().toISOString().slice(0, 10);
  const compute = async () => {
    const [totalsAgg, payAgg, cashierAgg] = await Promise.all([
      sales.aggregate([
        { $match: match },
        { $group: { _id: null, transactions: { $sum: 1 }, grossSales: { $sum: '$subtotal' }, discounts: { $sum: '$discount' }, tax: { $sum: '$tax' }, netSales: { $sum: '$total' }, firstSale: { $min: '$createdAt' }, lastSale: { $max: '$createdAt' } } }
      ]).toArray(),
      sales.aggregate([{ $match: match }, { $group: { _id: '$paymentMethod', total: { $sum: '$total' } } }]).toArray(),
      sales.aggregate([{ $match: match }, { $group: { _id: '$cashierName', transactions: { $sum: 1 }, total: { $sum: '$total' } } }]).toArray()
    ]);
    const t = totalsAgg[0] || {};
    const byPayment = {}; payAgg.forEach(r => { byPayment[r._id || 'Unknown'] = round2(r.total); });
    const byCashier = {}; cashierAgg.forEach(r => { byCashier[r._id || 'Unknown'] = { transactions: r.transactions, total: round2(r.total) }; });
    return {
      date, branchId,
      transactions: t.transactions || 0,
      grossSales: round2(t.grossSales), discounts: round2(t.discounts), tax: round2(t.tax), netSales: round2(t.netSales),
      cashTotal: byPayment['Cash'] || 0,
      byPayment, byCashier,
      firstSale: t.firstSale || null, lastSale: t.lastSale || null
    };
  };
  // Today's Z-report is the cash close and must be exact, so it is always live.
  // Past days are immutable, so they are cached for a long time.
  const result = isPast ? await withCache(key, 86400, compute) : { value: await compute(), cached: false };
  send(res, result);
}));

// Combined stock across ALL branches (admin only). Products are a small collection,
// so this groups in Node by item name and reports a per-branch breakdown + totals.
app.get('/api/reports/stock-overview', auth, requireRole('admin'), route(async (req, res) => {
  const { products, branches } = await cols();
  const result = await withCache('stockoverview', 30, async () => {
    const [prods, branchList] = await Promise.all([products.find({}).toArray(), branches.find({}).toArray()]);
    const map = {};
    for (const p of prods) {
      if (!map[p.name]) map[p.name] = { name: p.name, category: p.category, totalStock: 0, totalValue: 0, low: false, perBranch: {} };
      const m = map[p.name];
      m.totalStock += p.stock;
      m.totalValue += p.stock * p.price;
      m.perBranch[p.branchId] = (m.perBranch[p.branchId] || 0) + p.stock;
      if (p.stock <= p.lowStockThreshold) m.low = true;
    }
    const items = Object.values(map).sort((a, b) => (a.name < b.name ? -1 : 1)).map(m => ({ ...m, totalValue: round2(m.totalValue) }));
    const totals = {
      totalProducts: items.length,
      totalUnits: items.reduce((s, i) => s + i.totalStock, 0),
      inventoryValue: round2(items.reduce((s, i) => s + i.totalValue, 0)),
      lowStockCount: items.filter(i => i.low).length,
      branchCount: branchList.length
    };
    return { items, branches: branchList.map(b => ({ id: b.id, name: b.name })), totals };
  });
  send(res, result);
}));

// SPA fallback for any non-API GET
app.get('*', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

// Local dev: start a listener. On Vercel this file is imported, so it won't listen.
if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`\n  🧁  Bakery POS (MongoDB) running at http://localhost:${PORT}`);
    console.log('  Demo logins: admin/admin123, manager1/manager123, cashier1/cashier123\n');
  });
}

module.exports = app;
