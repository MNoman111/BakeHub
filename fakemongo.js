// In-memory stand-in for the `mongodb` driver — TEST ONLY (not used at runtime).
// Implements the surface lib/mongo.js + api/index.js use, including the subset of
// the aggregation pipeline the reports rely on, with the real driver's semantics.
const store = {}; // collectionName -> array of docs

function resolvePath(doc, path) {
  let cur = doc;
  for (const part of path.split('.')) {
    if (Array.isArray(cur)) cur = cur.map(x => (x == null ? undefined : x[part]));
    else cur = cur == null ? undefined : cur[part];
  }
  return cur;
}

function evalExpr(doc, expr) {
  if (typeof expr === 'string') return expr.startsWith('$') ? resolvePath(doc, expr.slice(1)) : expr;
  if (expr === null || typeof expr !== 'object') return expr; // number/bool/null literal
  if ('$sum' in expr) { // array operator form
    const v = evalExpr(doc, expr.$sum);
    if (Array.isArray(v)) return v.reduce((a, b) => a + (Number(b) || 0), 0);
    return Number(v) || 0;
  }
  if ('$substrBytes' in expr || '$substr' in expr || '$substrCP' in expr) {
    const [se, st, len] = expr.$substrBytes || expr.$substr || expr.$substrCP;
    return String(evalExpr(doc, se) ?? '').substring(st, st + len);
  }
  return undefined;
}

function matches(doc, query) {
  for (const [key, cond] of Object.entries(query)) {
    const val = key.includes('.') ? resolvePath(doc, key) : doc[key];
    // Mongo matches a scalar against array fields by membership (e.g. items.productId).
    if (Array.isArray(val) && (cond === null || typeof cond !== 'object')) {
      if (!val.includes(cond)) return false;
      continue;
    }
    if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
      if ('$regex' in cond) {
        const re = new RegExp(cond.$regex, (cond.$options || '').includes('i') ? 'i' : '');
        if (!re.test(String(val ?? ''))) return false;
      }
      if ('$gte' in cond && !(val >= cond.$gte)) return false;
      if ('$lte' in cond && !(val <= cond.$lte)) return false;
      if ('$gt' in cond && !(val > cond.$gt)) return false;
      if ('$lt' in cond && !(val < cond.$lt)) return false;
      if ('$ne' in cond && val === cond.$ne) return false;
    } else if (val !== cond) return false;
  }
  return true;
}

function applyUpdate(doc, update) {
  if (update.$set) Object.assign(doc, update.$set);
  if (update.$inc) for (const [k, n] of Object.entries(update.$inc)) doc[k] = (doc[k] || 0) + n;
  return doc;
}

function runPipeline(input, pipeline) {
  let docs = input.map(d => ({ ...d }));
  for (const stage of pipeline) {
    if (stage.$match) docs = docs.filter(d => matches(d, stage.$match));
    else if (stage.$addFields) docs = docs.map(d => { const c = { ...d }; for (const [k, e] of Object.entries(stage.$addFields)) c[k] = evalExpr(c, e); return c; });
    else if (stage.$unwind) {
      const path = stage.$unwind.slice(1);
      const out = [];
      for (const d of docs) { const arr = resolvePath(d, path); if (Array.isArray(arr)) for (const el of arr) out.push({ ...d, [path]: el }); }
      docs = out;
    } else if (stage.$group) {
      const groups = new Map();
      for (const d of docs) {
        const idVal = evalExpr(d, stage.$group._id);
        const key = JSON.stringify(idVal ?? null);
        if (!groups.has(key)) groups.set(key, { _id: idVal ?? null, _acc: {} });
        const g = groups.get(key);
        for (const [field, spec] of Object.entries(stage.$group)) {
          if (field === '_id') continue;
          const [op, arg] = Object.entries(spec)[0];
          const v = evalExpr(d, arg);
          const num = Array.isArray(v) ? v.reduce((a, b) => a + (Number(b) || 0), 0) : (Number(v) || 0);
          if (op === '$sum') g._acc[field] = (g._acc[field] || 0) + num;
          else if (op === '$min') g._acc[field] = (field in g._acc) ? (v < g._acc[field] ? v : g._acc[field]) : v;
          else if (op === '$max') g._acc[field] = (field in g._acc) ? (v > g._acc[field] ? v : g._acc[field]) : v;
        }
      }
      docs = [...groups.values()].map(g => ({ _id: g._id, ...g._acc }));
    } else if (stage.$sort) {
      const entries = Object.entries(stage.$sort);
      docs = docs.slice().sort((a, b) => { for (const [k, dir] of entries) { if (a[k] > b[k]) return dir; if (a[k] < b[k]) return -dir; } return 0; });
    } else if (stage.$limit != null) docs = docs.slice(0, stage.$limit);
    else if (stage.$skip != null) docs = docs.slice(stage.$skip);
  }
  return docs;
}

class Cursor {
  constructor(docs) { this.docs = docs; }
  sort(spec) { const [k, dir] = Object.entries(spec)[0]; this.docs = this.docs.slice().sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * dir); return this; }
  limit(n) { this.docs = this.docs.slice(0, n); return this; }
  async toArray() { return this.docs.map(d => ({ ...d })); }
}

class Collection {
  constructor(name) { this.name = name; if (!store[name]) store[name] = []; }
  get arr() { return store[this.name]; }
  async findOne(query) { const d = this.arr.find(x => matches(x, query)); return d ? { ...d } : null; }
  find(query = {}) { return new Cursor(this.arr.filter(x => matches(x, query))); }
  aggregate(pipeline) { return new Cursor(runPipeline(this.arr, pipeline)); }
  async insertOne(doc) { this.arr.push({ ...doc }); return { acknowledged: true, insertedId: doc._id }; }
  async insertMany(docs) { docs.forEach(d => this.arr.push({ ...d })); return { acknowledged: true, insertedCount: docs.length }; }
  async countDocuments(query = {}) { return this.arr.filter(x => matches(x, query)).length; }
  async updateOne(filter, update, opts = {}) {
    let doc = this.arr.find(x => matches(x, filter));
    if (!doc && opts.upsert) { doc = { ...filter }; this.arr.push(doc); }
    if (doc) applyUpdate(doc, update);
    return { acknowledged: true, matchedCount: doc ? 1 : 0 };
  }
  async findOneAndUpdate(filter, update) { const doc = this.arr.find(x => matches(x, filter)); if (!doc) return null; applyUpdate(doc, update); return { ...doc }; }
  async deleteOne(filter) { const i = this.arr.findIndex(x => matches(x, filter)); if (i >= 0) { this.arr.splice(i, 1); return { deletedCount: 1 }; } return { deletedCount: 0 }; }
  async deleteMany(filter) { const before = this.arr.length; store[this.name] = this.arr.filter(x => !matches(x, filter)); return { deletedCount: before - store[this.name].length }; }
  async createIndex() { return 'ok'; }
}

class Db { collection(name) { return new Collection(name); } }
class MongoClient { async connect() { return this; } db() { return new Db(); } }

module.exports = { MongoClient, __store: store };
