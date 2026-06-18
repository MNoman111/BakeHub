// Quick API smoke test — run while server is up. Not part of the app.
const base = (process.env.BASE || 'http://localhost:3000') + '/api';
let token;
async function call(method, path, body, tok = token) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cache: res.headers.get('x-cache') };
}
const assert = (c, m) => { if (!c) { console.error('FAIL:', m); process.exitCode = 1; } else console.log('ok:', m); };

(async () => {
  let r = await call('POST', '/login', { username: 'admin', password: 'admin123' }, null);
  assert(r.status === 200 && r.data.token, 'admin login');
  token = r.data.token;

  r = await call('POST', '/login', { username: 'admin', password: 'wrong' }, null);
  assert(r.status === 401, 'bad password rejected');

  r = await call('GET', '/products?branchId=1');
  assert(r.status === 200 && r.data.length === 8, 'branch 1 has 8 products');
  const cookie = r.data.find(p => p.name.includes('Cookie')); // seeded low stock (4)

  r = await call('GET', '/reports/inventory?branchId=1&from=2026-01-01&to=2026-12-31');
  assert(r.data.lowStock.some(l => l.name.includes('Cookie')), 'cookie flagged low stock');
  const valBefore = r.data.totals.inventoryValue;

  // sale: 2 chocolate cakes (1200) -> sub 2400, 10% disc=240, taxable 2160, 5% tax=108, total 2268
  const cake = r.data.current.find(p => p.name.includes('Chocolate Cake'));
  r = await call('POST', '/sales', { branchId: 1, items: [{ productId: cake.id, qty: 2 }], discount: 10, discountType: 'percent', taxRate: 5, paymentMethod: 'Cash', amountPaid: 2500 });
  assert(r.status === 201, 'sale created');
  assert(r.data.subtotal === 2400 && r.data.discount === 240 && r.data.tax === 108 && r.data.total === 2268 && r.data.change === 232, 'sale math correct (' + JSON.stringify({ s: r.data.subtotal, d: r.data.discount, t: r.data.tax, tot: r.data.total, c: r.data.change }) + ')');
  assert(/^R-1-\d{5}$/.test(r.data.receiptNo), 'receipt number format');
  const saleId = r.data.id;

  // overselling guard
  r = await call('POST', '/sales', { branchId: 1, items: [{ productId: cake.id, qty: 99999 }] });
  assert(r.status === 400, 'oversell rejected');

  r = await call('GET', '/sales/' + saleId);
  assert(r.status === 200 && r.data.id === saleId, 'fetch single receipt');

  r = await call('GET', '/reports/sales?from=2026-01-01&to=2026-12-31');
  assert(r.data.summary.transactions === 1 && r.data.summary.netSales === 2268, 'sales report summary');

  r = await call('GET', '/reports/bestsellers?from=2026-01-01&to=2026-12-31');
  assert(r.data[0].name.includes('Chocolate Cake') && r.data[0].qty === 2, 'bestseller top item');

  r = await call('GET', '/reports/zreport?branchId=1');
  assert(r.data.transactions === 1 && r.data.cashTotal === 2268, 'z-report cash close');

  // add stock as admin
  r = await call('POST', '/stock', { productId: cake.id, qty: 20, note: 'test delivery' });
  assert(r.status === 200 && r.data.stock === 13 + 20, 'admin add stock (was 13 after sale -> 33)');

  // ---- manager scope ----
  let m = await call('POST', '/login', { username: 'manager1', password: 'manager123' }, null);
  const mtok = m.data.token;
  r = await call('GET', '/users', null, mtok);
  assert(r.data.every(u => u.role === 'employee'), 'manager sees only employees');
  r = await call('POST', '/users', { username: 'newcashier', password: 'pass123', name: 'New Person', role: 'manager', branchId: 2 }, mtok);
  assert(r.status === 201 && r.data.role === 'employee' && r.data.branchId === 1, 'manager-created user forced to employee in own branch');

  // ---- employee scope ----
  let e = await call('POST', '/login', { username: 'cashier1', password: 'cashier123' }, null);
  const etok = e.data.token;
  r = await call('GET', '/users', null, etok);
  assert(r.status === 403, 'employee cannot list users');
  r = await call('POST', '/stock', { productId: cake.id, qty: 5 }, etok);
  assert(r.status === 403, 'employee cannot add stock');
  r = await call('POST', '/sales', { items: [{ productId: cake.id, qty: 1 }], taxRate: 5 }, etok);
  assert(r.status === 201, 'employee can sell');

  // admin cannot create second admin
  r = await call('POST', '/users', { username: 'admin2', password: 'x', name: 'X', role: 'admin', branchId: 1 });
  assert(r.status === 400, 'second admin rejected');

  // ---- aggregation reports (now reflect both sales: admin cake x2 + employee cake x1) ----
  // Use a fresh June range so we hit a cache key not populated earlier in the test.
  const RANGE = 'from=2026-06-01&to=2026-06-30';
  r = await call('GET', `/reports/sales?${RANGE}`);
  assert(r.data.summary.transactions === 2, 'agg sales: 2 transactions (' + r.data.summary.transactions + ')');
  assert(r.data.summary.netSales === 3528, 'agg sales: netSales 2268+1260=3528 (' + r.data.summary.netSales + ')');
  assert(r.data.summary.itemsSold === 3, 'agg sales: itemsSold 3 (' + r.data.summary.itemsSold + ')');
  assert(r.data.byPayment.Cash === 3528, 'agg sales: byPayment Cash 3528');
  assert(Object.keys(r.data.byDay).length === 1, 'agg sales: grouped into one day');
  assert(r.cache === 'MISS', 'first report call is a cache MISS');

  r = await call('GET', `/reports/sales?${RANGE}`);
  assert(r.cache === 'HIT', 'identical report call is a cache HIT');
  assert(r.data.summary.netSales === 3528, 'cached value matches');

  r = await call('GET', `/reports/bestsellers?${RANGE}`);
  assert(r.data[0].name.includes('Chocolate Cake') && r.data[0].qty === 3, 'agg bestsellers: cake qty 3');

  r = await call('GET', `/reports/inventory?branchId=1&${RANGE}`);
  assert(r.data.totals.sold === 3, 'agg inventory: 3 units sold (' + r.data.totals.sold + ')');
  assert(r.data.lowStock.some(l => l.name.includes('Cookie')), 'agg inventory: cookie low stock');
  assert(r.data.movements.length >= 3, 'agg inventory: movement ledger populated');

  // ---- delete product ----
  // A brand-new product with no sales can be hard-deleted.
  r = await call('POST', '/products', { name: 'Oops Item', category: 'Test', price: 10, stock: 5, branchId: 1 });
  assert(r.status === 201, 'create throwaway product');
  const oopsId = r.data.id;
  r = await call('DELETE', '/products/' + oopsId);
  assert(r.status === 200 && r.data.ok, 'delete unsold product');
  r = await call('GET', '/products?branchId=1');
  assert(!r.data.some(p => p.id === oopsId), 'deleted product is gone');
  // A product that has been sold (the cake) cannot be deleted.
  r = await call('DELETE', '/products/' + cake.id);
  assert(r.status === 409, 'cannot delete a product with sales history');

  // ---- combined stock overview (admin only) ----
  r = await call('GET', '/reports/stock-overview');
  assert(r.status === 200 && r.data.totals.branchCount === 12, 'stock overview: 12 branches (' + r.data.totals.branchCount + ')');
  const cakeRow = r.data.items.find(i => i.name.includes('Chocolate Cake'));
  assert(Object.keys(cakeRow.perBranch).length === 12, 'stock overview: per-branch breakdown for all 12');
  // Branch 1 (id 1) cake: 15 base -2 +20 -1 = 32 after the test's ops.
  assert(cakeRow.perBranch[1] === 32, 'stock overview: branch-1 cake stock 32 (' + cakeRow.perBranch[1] + ')');
  // Combined total must equal the sum of the per-branch numbers.
  const sum = Object.values(cakeRow.perBranch).reduce((a, b) => a + b, 0);
  assert(cakeRow.totalStock === sum, 'stock overview: combined total matches per-branch sum (' + cakeRow.totalStock + '=' + sum + ')');
  const r2 = await call('GET', '/reports/stock-overview', null, etok);
  assert(r2.status === 403, 'stock overview: cashier blocked');

  const td = new Date().toISOString().slice(0, 10);
  r = await call('GET', `/reports/zreport?branchId=1&date=${td}`);
  assert(r.data.transactions === 2 && r.data.netSales === 3528, 'agg z-report: 2 txns, net 3528');
  assert(r.data.byCashier && Object.keys(r.data.byCashier).length === 2, 'agg z-report: two cashiers (admin + employee)');

  // ---- dashboard ----
  r = await call('GET', '/reports/dashboard');
  assert(r.status === 200 && typeof r.data.netSales === 'number' && Array.isArray(r.data.topItems), 'dashboard returns KPIs');

  // ---- void / refund ----
  // Use uncached endpoints: /products for stock, today's Z-report (always live) for money.
  const cakeStock = async () => (await call('GET', '/products?branchId=1')).data.find(p => p.id === cake.id).stock;
  const todayNet = async () => (await call('GET', `/reports/zreport?branchId=1&date=${td}`)).data.netSales;
  const cakeBefore = await cakeStock();
  const netBefore = await todayNet();
  r = await call('POST', '/sales', { branchId: 1, items: [{ productId: cake.id, qty: 3 }], taxRate: 5 });
  assert(r.status === 201 && r.data.total === 3780, 'void test: sale created (3 x 1200 +5% = 3780)');
  const voidSaleId = r.data.id;
  assert(await cakeStock() === cakeBefore - 3, 'void test: stock dropped by 3 after sale');
  assert(await todayNet() === netBefore + 3780, 'void test: sale counted in z-report');
  r = await call('POST', '/sales/' + voidSaleId + '/void', { reason: 'mistake' });
  assert(r.status === 200 && r.data.voided === true, 'void: receipt flagged voided');
  assert(await cakeStock() === cakeBefore, 'void: stock restored to ' + cakeBefore);
  assert(await todayNet() === netBefore, 'void: removed from z-report (net back to ' + netBefore + ')');
  r = await call('POST', '/sales/' + voidSaleId + '/void', {});
  assert(r.status === 409, 'void: cannot void twice');
  r = await call('POST', '/sales/' + voidSaleId + '/void', {}, etok);
  assert(r.status === 403, 'void: cashier cannot void');

  // ---- change own password ----
  r = await call('PUT', '/me/password', { currentPassword: 'wrong', newPassword: 'newpass1' });
  assert(r.status === 400, 'change password: wrong current rejected');
  r = await call('PUT', '/me/password', { currentPassword: 'admin123', newPassword: 'short' });
  assert(r.status === 400, 'change password: too-short rejected');
  r = await call('PUT', '/me/password', { currentPassword: 'admin123', newPassword: 'admin1234' });
  assert(r.status === 200, 'change password: success');
  r = await call('POST', '/login', { username: 'admin', password: 'admin1234' }, null);
  assert(r.status === 200 && r.data.token, 'change password: can log in with new password');

  // ---- vouchers ----
  // Seeded global voucher WELCOME10 (10% off, max Rs 500).
  let vr = await call('POST', '/vouchers/validate', { branchId: 1, code: 'WELCOME10', subtotal: 1000 });
  assert(vr.status === 200 && vr.data.discount === 100, 'voucher: WELCOME10 = 10% of 1000 = 100');
  vr = await call('POST', '/vouchers/validate', { branchId: 1, code: 'WELCOME10', subtotal: 100000 });
  assert(vr.data.discount === 500, 'voucher: percent cap applied (max 500)');
  vr = await call('POST', '/vouchers/validate', { branchId: 1, code: 'FLAT200', subtotal: 1000 });
  assert(vr.status === 400, 'voucher: FLAT200 blocked under min spend');
  vr = await call('POST', '/vouchers/validate', { branchId: 1, code: 'NOPE', subtotal: 1000 });
  assert(vr.status === 400, 'voucher: unknown code rejected');

  // Create a limited voucher and exhaust it via a sale.
  r = await call('POST', '/vouchers', { code: 'TEST5', type: 'amount', value: 500, usageLimit: 1, branchId: 1 });
  assert(r.status === 201, 'voucher: created TEST5');
  // sale using TEST5: cake x1 (1200) -> -500 = 700 +5% tax = 735
  r = await call('POST', '/sales', { branchId: 1, items: [{ productId: cake.id, qty: 1 }], voucherCode: 'TEST5', taxRate: 5 });
  assert(r.status === 201 && r.data.discount === 500 && r.data.voucherCode === 'TEST5' && r.data.total === 735, 'voucher: applied on sale (total 735)');
  // usage limit now reached
  r = await call('POST', '/sales', { branchId: 1, items: [{ productId: cake.id, qty: 1 }], voucherCode: 'TEST5', taxRate: 5 });
  assert(r.status === 400, 'voucher: usage limit enforced');
  // duplicate code rejected
  r = await call('POST', '/vouchers', { code: 'test5', type: 'percent', value: 5 });
  assert(r.status === 409, 'voucher: duplicate code rejected');
  // cashier cannot manage vouchers
  r = await call('GET', '/vouchers', null, etok);
  assert(r.status === 403, 'voucher: cashier cannot manage vouchers');

  console.log('\nDONE');
})();
