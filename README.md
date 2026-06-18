# 🧁 BakeHub — Bakery POS, Inventory & Reporting (Vercel + MongoDB + Redis)

A multi-branch bakery management web app with three roles (Admin, Manager, Cashier), built to deploy on **Vercel** with **MongoDB** as the main database and **Redis** caching for reports. The frontend is a React single-page app; the backend is an Express app running as a single Vercel serverless function.

Reports are computed with **MongoDB aggregation pipelines** (server-side, index-backed) instead of loading rows into the app, and the results are cached in **Redis** — so a busy branch with thousands of daily transactions, or a full-year report, hits the database at most once per cache window instead of once per request.

---

## Deploy to Vercel (step by step)

### 1. Create a free MongoDB database (MongoDB Atlas)

1. Sign up at [mongodb.com/atlas](https://www.mongodb.com/atlas) and create a **free (M0) cluster**.
2. **Database Access** → add a database user (username + password).
3. **Network Access** → Add IP Address → **Allow access from anywhere** (`0.0.0.0/0`). This is required so Vercel's servers can connect.
4. **Database → Connect → Drivers** → copy the connection string. It looks like:
   ```
   mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority
   ```
   Replace `USER` and `PASSWORD` with the credentials you created.

### 1b. Create a Redis cache (Upstash — recommended for Vercel)

1. Sign up at [upstash.com](https://upstash.com) and create a **free Redis database**.
2. On the database page, open the **REST API** section and copy:
   - `UPSTASH_REDIS_REST_URL`
   - `UPSTASH_REDIS_REST_TOKEN`

Upstash's REST client is HTTP-based, so it works perfectly with serverless functions (no TCP connection pool to exhaust). If you'd rather use a standard Redis server, set `REDIS_URL` instead (e.g. `redis://default:password@host:6379`) and the app uses that automatically.

> Redis is **optional**. With no Redis env vars set, the app falls back to an in-process cache — fine for local dev, but on Vercel each serverless instance would keep its own small cache, so set up Upstash for production.

### 2. Push this project to GitHub

```bash
cd bakery-pos-vercel
git init && git add . && git commit -m "Bakery POS"
# create a repo on GitHub, then:
git remote add origin https://github.com/<you>/bakery-pos.git
git push -u origin main
```

### 3. Import into Vercel

1. Go to [vercel.com](https://vercel.com) → **Add New → Project** → import your GitHub repo.
2. Framework preset: **Other** (no build step needed). Leave build/output settings default.
3. Under **Environment Variables**, add:

   | Name          | Value                                                        |
   |---------------|--------------------------------------------------------------|
   | `MONGODB_URI` | your Atlas connection string from step 1                     |
   | `MONGODB_DB`  | `bakery` (or any name you like)                              |
   | `JWT_SECRET`  | a long random string (e.g. run `openssl rand -hex 32`)      |
   | `UPSTASH_REDIS_REST_URL`   | from Upstash (step 1b) — optional but recommended |
   | `UPSTASH_REDIS_REST_TOKEN` | from Upstash (step 1b)                            |

4. Click **Deploy**. When it finishes, open the URL.

On the first request the app initializes the database (branches, staff accounts and a starter product list). **Log in as `admin` / `admin123` and change the passwords right away** (Users tab, or the "Change password" link in the sidebar).

> Prefer the Vercel CLI? Run `npm i -g vercel`, then `vercel` and `vercel env add` for the three variables above.

---

## Run locally

```bash
cd bakery-pos-vercel
npm install
cp .env.example .env.local      # then fill in MONGODB_URI (Atlas works fine for local too)
npm run dev                     # starts http://localhost:3000
```

`npm run dev` loads `api/index.js` directly and serves the same app you get on Vercel. (For local dev the env vars are read from your shell; export them or use a tool like `dotenv`/`direnv`, or just paste them before the command: `MONGODB_URI="..." JWT_SECRET="..." npm run dev`.)

Optional: `npm run seed` connects and confirms the database is initialized.

---

## Default accounts

The app starts with **12 branches**, each with one manager and one cashier. **Change these passwords after your first login.**

| Username | Password | Role | Branch |
|---|---|---|---|
| `admin` | `admin123` | Admin | All branches |
| `manager1` … `manager12` | `manager123` | Manager | Branch 1 … 12 |
| `cashier1` … `cashier12` | `cashier123` | Cashier | Branch 1 … 12 |

Branches: 1 Gulberg, 2 DHA, 3 Johar Town, 4 Model Town, 5 Bahria Town, 6 Faisal Town, 7 Iqbal Town, 8 Garden Town, 9 Cantt, 10 Wapda Town, 11 Valencia Town, 12 Township. So `manager3` runs Johar Town, `cashier9` works at Cantt, and so on. You can rename branches, add/remove staff, and edit the product list at any time from inside the app.

### Already deployed with fewer branches?

The auto-seed only runs on a brand-new database, so an existing deployment won't gain the new branches automatically. Top it up safely (existing data is untouched — only missing branches/staff/products are added):

```bash
MONGODB_URI="your-atlas-connection-string" npm run add-branches
```

---

## Roles & permissions

**Cashier (employee)** — own branch only: sell items (POS with discounts, GST, payment & change), print/PDF receipts, view receipt history, and read sales + inventory reports — all filterable by date.

**Manager** — everything a cashier can do for their branch, plus: add/adjust stock, add/edit/deactivate products, add and manage **cashiers** in their own branch, and run the daily **Z-Report** (cash close).

**Admin** — the single all-powerful account: all of the above across **every branch**, plus manage **branches**, create **managers and cashiers** for any branch, and edit global **settings** (store name, currency, GST rate, receipt footer). The system blocks creating a second admin.

## Features

- **Dashboard** home screen: today's sales, transactions, items sold, low-stock alerts and top sellers (per branch, or all branches for admin), with quick links to sell or restock.
- **Point of Sale** with live cart, item-type filter, per-sale/percentage discounts, configurable GST, multiple payment methods (Cash / Card / Mobile Wallet) and change.
- **Receipts**: on-screen, printable and **PDF**; full history with date filter, **CSV export**, and **void/refund** (restores stock and removes the sale from all reports — admin & manager only).
- **Reports**: sales (net/gross, discounts, tax, trend line, payment split, branch comparison, best-sellers); inventory (stock levels, value, movement ledger, low-stock alerts); combined **Stock Overview** across all branches with CSV export; **Z-Report** daily cash close.
- **Vouchers / discount codes**: create percentage or fixed-amount codes with optional minimum spend, max-discount cap, validity dates, usage limit and per-branch scope. Cashiers apply a code at checkout; it's validated server-side, applied to the sale and its usage count tracked. Two ready-to-use codes ship by default (`WELCOME10`, `FLAT200`).
- **Product management** with add / edit / **delete** (delete is blocked once an item has sales — deactivate instead).
- **Security**: every user can change their own password; voided sales are fully audited (who/when).
- Full **multi-branch** scoping throughout. Stock auto-decrements on every sale and overselling is blocked.

---

## How it's wired for Vercel

```
bakery-pos-vercel/
├── api/index.js     Express app exported as one serverless function (handles /api/* + serves the SPA)
├── lib/mongo.js     Cached MongoDB connection (survives warm invocations) + auto-seed + numeric-id counters
├── lib/cache.js     Redis cache layer (Upstash / REDIS_URL / in-memory fallback) + TTL policy
├── public/          index.html + app.jsx (React via CDN: Tailwind, Chart.js, jsPDF)
├── scripts/         setup-db.js (optional seed check)
├── vercel.json      routes every request to the function
├── .env.example     environment variable template
└── package.json
```

- **Connection caching**: serverless functions are reused while warm, so `lib/mongo.js` stores the MongoClient on the global object instead of reconnecting per request.
- **Numeric IDs**: a `counters` collection provides auto-incrementing integer ids, so receipt numbers stay clean (`R-1-00001`).
- The React app loads its libraries from a CDN, so the **first page load needs internet**.

### How the caching works (performance)

The expensive endpoints are the reports, especially across long date ranges. Two things keep them fast:

1. **MongoDB aggregation** — `/api/reports/*` run `$match → $group` pipelines on the server, using the `branchId + createdAt` and `createdAt` indexes. The database returns small summaries; the app never loads thousands of sales rows into memory.
2. **Redis result cache** (`lib/cache.js`) with a smart TTL:
   - **Fully-past date ranges are immutable** (sales and stock movements are append-only and never edited), so they're cached for **24 hours**. A report for *last year* is computed once, then served from Redis.
   - **Ranges that include today** get a short **60-second** TTL — high-traffic dashboards stay near-real-time while MongoDB is hit at most once per minute regardless of how many cashiers are looking.
   - **Inventory** uses a 30-second TTL (current stock changes constantly).
   - **Today's Z-report is never cached** — it's the end-of-day cash close and must be exact (it's only run occasionally, so caching it isn't needed). Past Z-reports are cached for 24h.

Every report response includes an `X-Cache: HIT|MISS` header so you can confirm caching is working. The cache **fails open**: if Redis is unreachable, the request still succeeds by computing from MongoDB.

## Notes

- An automated API test suite is included (`smoketest.js`); it isn't part of the running app and can be removed if you don't need it.
- For production, set a strong `JWT_SECRET` and restrict Atlas network access if you can use Vercel's static egress IPs.
