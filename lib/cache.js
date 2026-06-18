// Redis cache layer for expensive report aggregations.
// MongoDB remains the source of truth — this only caches computed results.
//
// Provider is auto-selected:
//   1. Upstash Redis (REST)  — set UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN  (best for Vercel)
//   2. Standard Redis        — set REDIS_URL (e.g. redis://default:pass@host:6379)
//   3. In-memory fallback    — no env vars; per-instance only (fine for local dev)
//
// All values are stored as JSON strings so behaviour is identical across providers.

const SCHEMA = 'v1'; // bump to invalidate all cache keys after a shape change

let initialized = false;
let mode = 'memory';
let client = null;

function init() {
  if (initialized) return;
  initialized = true;
  try {
    if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
      const { Redis } = require('@upstash/redis');
      client = new Redis({
        url: process.env.UPSTASH_REDIS_REST_URL,
        token: process.env.UPSTASH_REDIS_REST_TOKEN,
        automaticDeserialization: false
      });
      mode = 'upstash';
    } else if (process.env.REDIS_URL) {
      const IORedis = require('ioredis');
      if (!global.__bakeryRedis) {
        global.__bakeryRedis = new IORedis(process.env.REDIS_URL, { maxRetriesPerRequest: 2, enableOfflineQueue: false });
        global.__bakeryRedis.on('error', (e) => console.error('Redis error:', e.message));
      }
      client = global.__bakeryRedis;
      mode = 'ioredis';
    } else {
      if (!global.__bakeryMem) global.__bakeryMem = new Map();
      mode = 'memory';
    }
  } catch (e) {
    console.error('Cache init failed, falling back to in-memory:', e.message);
    if (!global.__bakeryMem) global.__bakeryMem = new Map();
    mode = 'memory';
  }
}

function k(key) { return `bk:${SCHEMA}:${key}`; }

async function cacheGet(key) {
  init();
  try {
    if (mode === 'memory') {
      const e = global.__bakeryMem.get(k(key));
      if (!e) return null;
      if (e.exp && e.exp < Date.now()) { global.__bakeryMem.delete(k(key)); return null; }
      return JSON.parse(e.val);
    }
    const raw = await client.get(k(key)); // returns string or null
    return raw == null ? null : JSON.parse(raw);
  } catch (e) {
    console.error('cacheGet error:', e.message);
    return null; // never let cache failure break the request
  }
}

async function cacheSet(key, value, ttlSeconds) {
  init();
  const str = JSON.stringify(value);
  try {
    if (mode === 'memory') {
      global.__bakeryMem.set(k(key), { val: str, exp: Date.now() + ttlSeconds * 1000 });
      return;
    }
    if (mode === 'upstash') { await client.set(k(key), str, { ex: ttlSeconds }); return; }
    await client.set(k(key), str, 'EX', ttlSeconds); // ioredis
  } catch (e) {
    console.error('cacheSet error:', e.message);
  }
}

// Run `compute` only on a cache miss. Returns { value, cached }.
async function withCache(key, ttlSeconds, compute) {
  const hit = await cacheGet(key);
  if (hit !== null) return { value: hit, cached: true };
  const value = await compute();
  await cacheSet(key, value, ttlSeconds);
  return { value, cached: false };
}

// TTL policy: data for fully-past date ranges is immutable (sales/movements are
// append-only and never edited), so it can be cached for a long time. Ranges that
// include today get a short TTL so high-traffic dashboards stay near-real-time
// while still shielding MongoDB from repeated heavy aggregations.
function ttlForRange(to, { liveSeconds = 60, historicalSeconds = 86400 } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  if (to && to < today) return historicalSeconds;
  return liveSeconds;
}

module.exports = { withCache, cacheGet, cacheSet, ttlForRange, mode: () => mode };
