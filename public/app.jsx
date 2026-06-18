const { useState, useEffect, useRef, useCallback } = React;

// ---------------- API helper ----------------
const API = {
  token: null,
  setToken(t) { this.token = t; if (t) localStorage.setItem('bk_token', t); else localStorage.removeItem('bk_token'); },
  async req(method, url, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (this.token) headers.Authorization = 'Bearer ' + this.token;
    const res = await fetch('/api' + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  },
  get(u) { return this.req('GET', u); },
  post(u, b) { return this.req('POST', u, b); },
  put(u, b) { return this.req('PUT', u, b); },
  del(u) { return this.req('DELETE', u); },
};

// ---------------- helpers ----------------
let SYMBOL = 'Rs';
const money = (n) => SYMBOL + ' ' + Number(n || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = () => new Date().toISOString().slice(0, 10);
const fmtDateTime = (iso) => new Date(iso).toLocaleString('en-PK', { dateStyle: 'medium', timeStyle: 'short' });
const monthAgo = () => { const d = new Date(); d.setDate(d.getDate() - 30); return d.toISOString().slice(0, 10); };

// Build a CSV from an array of objects and trigger a download.
function downloadCSV(filename, rows) {
  if (!rows || !rows.length) return;
  const cols = Object.keys(rows[0]);
  const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const csv = [cols.map(esc).join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

const ROLE_LABEL = { admin: 'Administrator', manager: 'Manager', employee: 'Cashier' };

// ---------------- small UI atoms ----------------
function Btn({ children, onClick, variant = 'primary', className = '', type = 'button', disabled }) {
  const styles = {
    primary: 'bg-amber-600 hover:bg-amber-700 text-white',
    soft: 'bg-amber-100 hover:bg-amber-200 text-amber-800',
    ghost: 'bg-white hover:bg-stone-50 text-stone-700 border border-stone-200',
    danger: 'bg-red-100 hover:bg-red-200 text-red-700',
    green: 'bg-emerald-600 hover:bg-emerald-700 text-white',
  };
  return <button type={type} disabled={disabled} onClick={onClick}
    className={`px-4 py-2 rounded-lg text-sm font-medium transition disabled:opacity-50 disabled:cursor-not-allowed ${styles[variant]} ${className}`}>{children}</button>;
}

function Card({ children, className = '' }) {
  return <div className={`bg-white rounded-2xl shadow-sm border border-stone-100 ${className}`}>{children}</div>;
}

function Stat({ label, value, sub, color = 'text-stone-800' }) {
  return <Card className="p-4">
    <div className="text-xs uppercase tracking-wide text-stone-400 font-semibold">{label}</div>
    <div className={`text-2xl font-bold mt-1 ${color}`}>{value}</div>
    {sub && <div className="text-xs text-stone-400 mt-1">{sub}</div>}
  </Card>;
}

function Field({ label, children }) {
  return <label className="block mb-3">
    <span className="text-sm font-medium text-stone-600">{label}</span>
    <div className="mt-1">{children}</div>
  </label>;
}
const inputCls = "w-full border border-stone-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-amber-400 focus:border-amber-400 outline-none";

function Toast({ msg, type, onClose }) {
  useEffect(() => { const t = setTimeout(onClose, 3500); return () => clearTimeout(t); }, []);
  const bg = type === 'error' ? 'bg-red-600' : 'bg-emerald-600';
  return <div className={`fixed bottom-6 right-6 z-50 ${bg} text-white px-5 py-3 rounded-xl shadow-lg text-sm max-w-sm`}>{msg}</div>;
}

function Modal({ title, children, onClose, wide }) {
  return <div className="fixed inset-0 bg-black/40 z-40 flex items-center justify-center p-4" onClick={onClose}>
    <div className={`bg-white rounded-2xl shadow-xl w-full ${wide ? 'max-w-2xl' : 'max-w-md'} max-h-[90vh] overflow-auto`} onClick={e => e.stopPropagation()}>
      <div className="flex justify-between items-center px-6 py-4 border-b border-stone-100 sticky top-0 bg-white">
        <h3 className="font-bold text-lg">{title}</h3>
        <button onClick={onClose} className="text-stone-400 hover:text-stone-700 text-2xl leading-none">&times;</button>
      </div>
      <div className="p-6">{children}</div>
    </div>
  </div>;
}

// ---------------- Chart wrapper ----------------
function ChartBox({ type, data, options, height = 240 }) {
  const ref = useRef(null);
  const inst = useRef(null);
  useEffect(() => {
    if (!ref.current) return;
    if (inst.current) inst.current.destroy();
    inst.current = new Chart(ref.current, { type, data, options: { responsive: true, maintainAspectRatio: false, ...options } });
    return () => { if (inst.current) inst.current.destroy(); };
  }, [JSON.stringify(data), type]);
  return <div style={{ height }}><canvas ref={ref}></canvas></div>;
}

// ================= LOGIN =================
function Login({ onLogin }) {
  const [username, setU] = useState('');
  const [password, setP] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const { token, user } = await API.post('/login', { username, password });
      API.setToken(token); onLogin(user);
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-amber-100 to-orange-200">
    <Card className="p-8 w-full max-w-sm">
      <div className="text-center mb-6">
        <div className="text-5xl">🧁</div>
        <h1 className="text-2xl font-bold mt-2 text-amber-800">BakeHub</h1>
        <p className="text-stone-400 text-sm">Bakery POS & Management</p>
      </div>
      <form onSubmit={submit}>
        <Field label="Username"><input className={inputCls} value={username} onChange={e => setU(e.target.value)} autoFocus /></Field>
        <Field label="Password"><input type="password" className={inputCls} value={password} onChange={e => setP(e.target.value)} /></Field>
        {err && <div className="text-red-600 text-sm mb-3">{err}</div>}
        <Btn type="submit" className="w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign In'}</Btn>
      </form>
      <p className="mt-6 text-center text-xs text-stone-400">© {new Date().getFullYear()} BakeHub</p>
    </Card>
  </div>;
}

// ================= POS / SELL =================
function POS({ me, branches, notify }) {
  const isAdmin = me.role === 'admin';
  const [branchId, setBranchId] = useState(isAdmin ? (branches[0] && branches[0].id) : me.branchId);
  const [products, setProducts] = useState([]);
  const [cart, setCart] = useState([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');
  const [discount, setDiscount] = useState(0);
  const [discountType, setDiscountType] = useState('amount');
  const [voucherInput, setVoucherInput] = useState('');
  const [voucher, setVoucher] = useState(null); // { code, discount, description }
  const [taxRate, setTaxRate] = useState(window.__settings.defaultTaxRate);
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [amountPaid, setAmountPaid] = useState('');
  const [lastSale, setLastSale] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadProducts = useCallback(() => {
    if (!branchId) return;
    API.get('/products?branchId=' + branchId).then(p => setProducts(p.filter(x => x.active))).catch(e => notify(e.message, 'error'));
  }, [branchId]);
  useEffect(() => { loadProducts(); setCart([]); }, [loadProducts]);

  const addToCart = (p) => {
    setCart(c => {
      const existing = c.find(i => i.productId === p.id);
      const inCart = existing ? existing.qty : 0;
      if (inCart + 1 > p.stock) { notify(`Only ${p.stock} in stock for ${p.name}`, 'error'); return c; }
      if (existing) return c.map(i => i.productId === p.id ? { ...i, qty: i.qty + 1 } : i);
      return [...c, { productId: p.id, name: p.name, unitPrice: p.price, qty: 1, stock: p.stock }];
    });
  };
  const setQty = (id, qty) => setCart(c => c.map(i => {
    if (i.productId !== id) return i;
    const q = Math.max(1, Math.min(Number(qty) || 1, i.stock));
    return { ...i, qty: q };
  }));
  const removeItem = (id) => setCart(c => c.filter(i => i.productId !== id));

  const subtotal = cart.reduce((s, i) => s + i.unitPrice * i.qty, 0);
  let discAmt = voucher ? voucher.discount : (discountType === 'percent' ? subtotal * (Number(discount) || 0) / 100 : (Number(discount) || 0));
  discAmt = Math.min(Math.max(discAmt, 0), subtotal);
  const taxable = subtotal - discAmt;
  const tax = taxable * (Number(taxRate) || 0) / 100;
  const total = taxable + tax;
  const change = amountPaid ? Math.max(Number(amountPaid) - total, 0) : 0;

  const applyVoucher = async () => {
    if (!voucherInput.trim()) return;
    try {
      const v = await API.post('/vouchers/validate', { code: voucherInput, branchId, subtotal });
      setVoucher(v); setDiscount(0); notify(`Voucher ${v.code} applied`);
    } catch (e) { setVoucher(null); notify(e.message, 'error'); }
  };
  const removeVoucher = () => { setVoucher(null); setVoucherInput(''); };
  // Re-validate the voucher whenever the cart changes so the displayed discount stays correct.
  useEffect(() => {
    if (!voucher) return;
    if (cart.length === 0) { setVoucher(null); return; }
    API.post('/vouchers/validate', { code: voucher.code, branchId, subtotal })
      .then(v => setVoucher(v))
      .catch(e => { setVoucher(null); notify(`Voucher removed: ${e.message}`, 'error'); });
  }, [subtotal]);

  const checkout = async () => {
    if (cart.length === 0) return;
    setBusy(true);
    try {
      const sale = await API.post('/sales', {
        branchId, items: cart.map(i => ({ productId: i.productId, qty: i.qty })),
        voucherCode: voucher ? voucher.code : undefined,
        discount: voucher ? 0 : (Number(discount) || 0), discountType, taxRate: Number(taxRate) || 0,
        paymentMethod, amountPaid: amountPaid ? Number(amountPaid) : total
      });
      setLastSale(sale); setCart([]); setDiscount(0); setAmountPaid(''); setVoucher(null); setVoucherInput('');
      loadProducts();
      notify(`Sale complete — ${sale.receiptNo}`);
    } catch (e) { notify(e.message, 'error'); } finally { setBusy(false); }
  };

  const allTypes = ['All', ...[...new Set(products.map(p => p.category))].sort()];
  const filtered = products.filter(p =>
    (typeFilter === 'All' || p.category === typeFilter) &&
    (p.name.toLowerCase().includes(search.toLowerCase()) || p.category.toLowerCase().includes(search.toLowerCase()))
  );
  const cats = [...new Set(filtered.map(p => p.category))];

  return <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
    <div className="lg:col-span-2">
      <div className="flex gap-2 mb-3 items-center flex-wrap">
        {isAdmin && <select className={inputCls + ' max-w-xs'} value={branchId} onChange={e => setBranchId(Number(e.target.value))}>
          {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>}
        <input className={inputCls + ' flex-1 min-w-[200px]'} placeholder="Search items…" value={search} onChange={e => setSearch(e.target.value)} />
      </div>
      <div className="flex gap-2 mb-4 flex-wrap">
        {allTypes.map(t => <button key={t} onClick={() => setTypeFilter(t)}
          className={`px-3 py-1 rounded-full text-sm font-medium transition ${typeFilter === t ? 'bg-amber-600 text-white' : 'bg-white text-stone-600 border border-stone-200 hover:border-amber-400'}`}>
          {t}</button>)}
      </div>
      {cats.map(cat => <div key={cat} className="mb-4">
        <div className="text-xs font-bold uppercase text-stone-400 mb-2">{cat}</div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {filtered.filter(p => p.category === cat).map(p => {
            const out = p.stock <= 0;
            return <button key={p.id} disabled={out} onClick={() => addToCart(p)}
              className={`text-left p-3 rounded-xl border transition ${out ? 'bg-stone-100 border-stone-200 opacity-60 cursor-not-allowed' : 'bg-white border-stone-200 hover:border-amber-400 hover:shadow'}`}>
              <div className="font-semibold text-sm leading-tight">{p.name}</div>
              <div className="text-amber-700 font-bold mt-1">{money(p.price)}</div>
              <div className={`text-xs mt-1 ${p.stock <= p.lowStockThreshold ? 'text-red-500 font-semibold' : 'text-stone-400'}`}>
                {out ? 'Out of stock' : `${p.stock} in stock`}
              </div>
            </button>;
          })}
        </div>
      </div>)}
      {filtered.length === 0 && <div className="text-stone-400 text-center py-10">{products.length === 0 ? 'No products. Add some from the Products tab.' : 'No items match this filter.'}</div>}
    </div>

    {/* Cart */}
    <Card className="p-4 h-fit lg:sticky lg:top-4">
      <h3 className="font-bold mb-3 flex items-center gap-2">🛒 Current Sale</h3>
      <div className="space-y-2 mb-3 max-h-72 overflow-auto">
        {cart.length === 0 && <div className="text-stone-400 text-sm text-center py-6">Tap items to add them</div>}
        {cart.map(i => <div key={i.productId} className="flex items-center gap-2 text-sm">
          <div className="flex-1">
            <div className="font-medium leading-tight">{i.name}</div>
            <div className="text-stone-400 text-xs">{money(i.unitPrice)} each</div>
          </div>
          <input type="number" min="1" value={i.qty} onChange={e => setQty(i.productId, e.target.value)} className="w-14 border border-stone-300 rounded px-2 py-1 text-center" />
          <div className="w-20 text-right font-semibold">{money(i.unitPrice * i.qty)}</div>
          <button onClick={() => removeItem(i.productId)} className="text-red-400 hover:text-red-600">✕</button>
        </div>)}
      </div>

      <div className="border-t border-stone-100 pt-3 space-y-2 text-sm">
        <div className="flex justify-between"><span>Subtotal</span><span>{money(subtotal)}</span></div>
        {!voucher && <div className="flex items-center gap-2">
          <span className="flex-1">Discount</span>
          <input type="number" min="0" value={discount} onChange={e => setDiscount(e.target.value)} className="w-20 border border-stone-300 rounded px-2 py-1 text-right" />
          <select value={discountType} onChange={e => setDiscountType(e.target.value)} className="border border-stone-300 rounded px-1 py-1">
            <option value="amount">{SYMBOL}</option><option value="percent">%</option>
          </select>
        </div>}
        {/* Voucher code */}
        {voucher
          ? <div className="flex items-center justify-between gap-2 bg-emerald-50 rounded px-2 py-1">
              <div className="text-emerald-700"><span className="font-mono font-semibold">🎟️ {voucher.code}</span>{voucher.description ? <div className="text-[11px] text-emerald-600">{voucher.description}</div> : null}</div>
              <div className="flex items-center gap-2"><span className="font-semibold text-emerald-700">-{money(discAmt)}</span><button onClick={removeVoucher} className="text-red-400 hover:text-red-600">✕</button></div>
            </div>
          : <div className="flex items-center gap-2">
              <input value={voucherInput} onChange={e => setVoucherInput(e.target.value.toUpperCase())} placeholder="Voucher code" className="flex-1 border border-stone-300 rounded px-2 py-1 font-mono uppercase" />
              <Btn variant="soft" className="!px-3 !py-1" onClick={applyVoucher} disabled={!voucherInput.trim() || cart.length === 0}>Apply</Btn>
            </div>}
        <div className="flex items-center gap-2">
          <span className="flex-1">Tax (GST %)</span>
          <input type="number" min="0" value={taxRate} onChange={e => setTaxRate(e.target.value)} className="w-20 border border-stone-300 rounded px-2 py-1 text-right" />
          <span className="w-20 text-right text-stone-500">{money(tax)}</span>
        </div>
        <div className="flex justify-between text-lg font-bold text-amber-800 border-t border-stone-100 pt-2"><span>Total</span><span>{money(total)}</span></div>
        <div className="flex items-center gap-2">
          <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)} className={inputCls + ' flex-1'}>
            <option>Cash</option><option>Card</option><option>Mobile Wallet</option>
          </select>
          <input type="number" placeholder="Amount paid" value={amountPaid} onChange={e => setAmountPaid(e.target.value)} className="w-28 border border-stone-300 rounded px-2 py-2" />
        </div>
        {amountPaid && <div className="flex justify-between text-sm"><span>Change</span><span className="font-semibold">{money(change)}</span></div>}
        <Btn variant="green" className="w-full mt-2" onClick={checkout} disabled={busy || cart.length === 0}>{busy ? 'Processing…' : `Charge ${money(total)}`}</Btn>
      </div>
    </Card>

    {lastSale && <ReceiptModal sale={lastSale} onClose={() => setLastSale(null)} />}
  </div>;
}

// ================= RECEIPT =================
function buildReceiptPDF(sale) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: [80, 200 + sale.items.length * 6] });
  const s = window.__settings;
  let y = 10;
  const center = (t, size, bold) => { doc.setFontSize(size); doc.setFont(undefined, bold ? 'bold' : 'normal'); doc.text(t, 40, y, { align: 'center' }); y += size * 0.5; };
  center(s.storeName, 13, true); y += 1;
  center(sale.branchName || '', 8);
  center(sale.branchAddress || '', 7);
  y += 2;
  doc.setFontSize(8); doc.setFont(undefined, 'normal');
  doc.text(`Receipt: ${sale.receiptNo}`, 5, y); y += 4;
  doc.text(`Date: ${fmtDateTime(sale.createdAt)}`, 5, y); y += 4;
  doc.text(`Cashier: ${sale.cashierName}`, 5, y); y += 4;
  doc.text('--------------------------------', 5, y); y += 4;
  sale.items.forEach(i => {
    doc.text(`${i.name}`, 5, y); y += 4;
    doc.text(`  ${i.qty} x ${Number(i.unitPrice).toFixed(2)}`, 5, y);
    doc.text(`${Number(i.lineTotal).toFixed(2)}`, 75, y, { align: 'right' }); y += 4;
  });
  doc.text('--------------------------------', 5, y); y += 4;
  const row = (l, v, bold) => { doc.setFont(undefined, bold ? 'bold' : 'normal'); doc.text(l, 5, y); doc.text(SYMBOL + ' ' + Number(v).toFixed(2), 75, y, { align: 'right' }); y += 4.5; };
  row('Subtotal', sale.subtotal);
  if (sale.discount) row('Discount' + (sale.voucherCode ? ' (' + sale.voucherCode + ')' : ''), -sale.discount);
  row(`Tax (${sale.taxRate}%)`, sale.tax);
  row('TOTAL', sale.total, true);
  row(sale.paymentMethod + ' paid', sale.amountPaid);
  if (sale.change) row('Change', sale.change);
  y += 3; doc.setFont(undefined, 'normal'); doc.setFontSize(7);
  const note = doc.splitTextToSize(s.footerNote || 'Thank you!', 70);
  doc.text(note, 40, y, { align: 'center' });
  return doc;
}

function ReceiptModal({ sale, onClose }) {
  const s = window.__settings;
  const downloadPDF = () => buildReceiptPDF(sale).save(`${sale.receiptNo}.pdf`);
  const printReceipt = () => window.print();
  return <Modal title={`Receipt ${sale.receiptNo}`} onClose={onClose}>
    <div id="print-area" className="font-mono text-sm border border-dashed border-stone-300 rounded-lg p-4 bg-stone-50">
      <div className="text-center">
        <div className="font-bold text-base">{s.storeName}</div>
        {sale.branchName && <div className="text-xs">{sale.branchName}</div>}
        {sale.branchAddress && <div className="text-xs text-stone-500">{sale.branchAddress}</div>}
      </div>
      {sale.voided && <div className="text-center text-red-600 font-bold border border-red-300 rounded my-2 py-1">*** VOIDED ***{sale.voidedBy ? <div className="text-[10px] font-normal">by {sale.voidedBy}</div> : null}</div>}
      <div className="text-xs mt-3">
        <div>Receipt: {sale.receiptNo}</div>
        <div>Date: {fmtDateTime(sale.createdAt)}</div>
        <div>Cashier: {sale.cashierName}</div>
      </div>
      <div className="border-t border-dashed border-stone-300 my-2"></div>
      {sale.items.map((i, k) => <div key={k} className="flex justify-between text-xs">
        <span>{i.qty} × {i.name}</span><span>{money(i.lineTotal)}</span>
      </div>)}
      <div className="border-t border-dashed border-stone-300 my-2"></div>
      <div className="flex justify-between text-xs"><span>Subtotal</span><span>{money(sale.subtotal)}</span></div>
      {sale.discount > 0 && <div className="flex justify-between text-xs"><span>Discount{sale.voucherCode ? ` (${sale.voucherCode})` : ''}</span><span>-{money(sale.discount)}</span></div>}
      <div className="flex justify-between text-xs"><span>Tax ({sale.taxRate}%)</span><span>{money(sale.tax)}</span></div>
      <div className="flex justify-between font-bold mt-1"><span>TOTAL</span><span>{money(sale.total)}</span></div>
      <div className="flex justify-between text-xs mt-1"><span>{sale.paymentMethod}</span><span>{money(sale.amountPaid)}</span></div>
      {sale.change > 0 && <div className="flex justify-between text-xs"><span>Change</span><span>{money(sale.change)}</span></div>}
      <div className="text-center text-xs text-stone-500 mt-3">{s.footerNote}</div>
    </div>
    <div className="flex gap-2 mt-4">
      <Btn variant="ghost" className="flex-1" onClick={printReceipt}>🖨️ Print</Btn>
      <Btn className="flex-1" onClick={downloadPDF}>⬇️ Download PDF</Btn>
    </div>
  </Modal>;
}

// ================= RECEIPTS HISTORY =================
function Receipts({ me, branches, notify }) {
  const isAdmin = me.role === 'admin';
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [branchId, setBranchId] = useState('');
  const [sales, setSales] = useState([]);
  const [view, setView] = useState(null);

  const branchName = (id) => (branches.find(b => b.id === id) || {}).name || `Branch ${id}`;

  const load = () => {
    let q = `/sales?from=${from}&to=${to}`;
    if (isAdmin && branchId) q += `&branchId=${branchId}`;
    API.get(q).then(setSales).catch(e => notify(e.message, 'error'));
  };
  useEffect(() => { load(); }, []);

  const canVoid = me.role === 'admin' || me.role === 'manager';

  const openReceipt = (sale) => {
    const b = branches.find(x => x.id === sale.branchId) || {};
    setView({ ...sale, branchName: b.name, branchAddress: b.address });
  };
  const voidSale = async (s) => {
    if (!window.confirm(`Void ${s.receiptNo}? This refunds the sale and returns ${s.items.reduce((a, i) => a + i.qty, 0)} item(s) to stock. It will be excluded from all reports.`)) return;
    try { await API.post('/sales/' + s.id + '/void', {}); load(); notify('Receipt voided & stock restored'); }
    catch (e) { notify(e.message, 'error'); }
  };
  const exportCSV = () => downloadCSV(`receipts-${from}_to_${to}.csv`, sales.map(s => ({
    Receipt: s.receiptNo, Date: s.createdAt, Branch: branchName(s.branchId), Cashier: s.cashierName,
    Items: s.items.reduce((a, i) => a + i.qty, 0), Subtotal: s.subtotal, Discount: s.discount, Tax: s.tax,
    Total: s.total, Payment: s.paymentMethod, Status: s.voided ? 'VOIDED' : 'Completed'
  })));

  return <div>
    <div className="flex gap-2 flex-wrap items-end mb-4">
      <Field label="From"><input type="date" className={inputCls} value={from} onChange={e => setFrom(e.target.value)} /></Field>
      <Field label="To"><input type="date" className={inputCls} value={to} onChange={e => setTo(e.target.value)} /></Field>
      {isAdmin && <Field label="Branch"><select className={inputCls} value={branchId} onChange={e => setBranchId(e.target.value)}>
        <option value="">All branches</option>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select></Field>}
      <Btn onClick={load}>Apply Filter</Btn>
      <Btn variant="ghost" onClick={exportCSV} disabled={!sales.length}>⬇ CSV</Btn>
    </div>
    <Card className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-amber-50 text-stone-500 text-left text-xs uppercase">
          <tr><th className="p-3">Receipt</th><th className="p-3">Date</th>{isAdmin && <th className="p-3">Branch</th>}<th className="p-3">Cashier</th><th className="p-3">Items</th><th className="p-3 text-right">Total</th><th className="p-3 text-right">Actions</th></tr>
        </thead>
        <tbody>
          {sales.map(s => <tr key={s.id} className={`border-t border-stone-100 hover:bg-amber-50/50 ${s.voided ? 'opacity-60' : ''}`}>
            <td className="p-3 font-mono text-xs">{s.receiptNo}{s.voided && <span className="ml-2 text-[10px] font-sans font-bold text-red-600 bg-red-50 px-1.5 py-0.5 rounded">VOID</span>}</td>
            <td className="p-3">{fmtDateTime(s.createdAt)}</td>
            {isAdmin && <td className="p-3">{branchName(s.branchId)}</td>}
            <td className="p-3">{s.cashierName}</td>
            <td className="p-3">{s.items.reduce((a, i) => a + i.qty, 0)}</td>
            <td className={`p-3 text-right font-semibold ${s.voided ? 'line-through text-stone-400' : ''}`}>{money(s.total)}</td>
            <td className="p-3 text-right whitespace-nowrap">
              <Btn variant="soft" className="mr-1 !px-2 !py-1" onClick={() => openReceipt(s)}>View</Btn>
              {canVoid && !s.voided && <Btn variant="danger" className="!px-2 !py-1" onClick={() => voidSale(s)}>Void</Btn>}
            </td>
          </tr>)}
          {sales.length === 0 && <tr><td colSpan={isAdmin ? 7 : 6} className="p-8 text-center text-stone-400">No receipts in this range.</td></tr>}
        </tbody>
      </table>
    </Card>
    {view && <ReceiptModal sale={view} onClose={() => setView(null)} />}
  </div>;
}

// ================= SALES REPORT =================
function SalesReport({ me, branches, notify }) {
  const isAdmin = me.role === 'admin';
  const [from, setFrom] = useState(monthAgo());
  const [to, setTo] = useState(today());
  const [branchId, setBranchId] = useState('');
  const [data, setData] = useState(null);
  const [best, setBest] = useState([]);

  const load = () => {
    const bq = isAdmin && branchId ? `&branchId=${branchId}` : '';
    API.get(`/reports/sales?from=${from}&to=${to}${bq}`).then(setData).catch(e => notify(e.message, 'error'));
    API.get(`/reports/bestsellers?from=${from}&to=${to}${bq}`).then(setBest).catch(() => {});
  };
  useEffect(() => { load(); }, []);
  if (!data) return <div className="text-stone-400">Loading…</div>;
  const s = data.summary;
  const days = Object.keys(data.byDay).sort();

  return <div>
    <div className="flex gap-2 flex-wrap items-end mb-4">
      <Field label="From"><input type="date" className={inputCls} value={from} onChange={e => setFrom(e.target.value)} /></Field>
      <Field label="To"><input type="date" className={inputCls} value={to} onChange={e => setTo(e.target.value)} /></Field>
      {isAdmin && <Field label="Branch"><select className={inputCls} value={branchId} onChange={e => setBranchId(e.target.value)}>
        <option value="">All branches</option>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select></Field>}
      <Btn onClick={load}>Apply Filter</Btn>
    </div>
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
      <Stat label="Net Sales" value={money(s.netSales)} color="text-emerald-600" />
      <Stat label="Transactions" value={s.transactions} />
      <Stat label="Items Sold" value={s.itemsSold} />
      <Stat label="Gross Sales" value={money(s.grossSales)} />
      <Stat label="Discounts" value={money(s.discounts)} color="text-red-500" />
      <Stat label="Tax Collected" value={money(s.tax)} />
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
      <Card className="p-4"><h3 className="font-bold mb-2 text-sm">Daily Sales Trend</h3>
        <ChartBox type="line" data={{ labels: days, datasets: [{ label: 'Sales', data: days.map(d => data.byDay[d]), borderColor: '#d97706', backgroundColor: 'rgba(217,119,6,.15)', fill: true, tension: .3 }] }} options={{ plugins: { legend: { display: false } } }} />
      </Card>
      <Card className="p-4"><h3 className="font-bold mb-2 text-sm">By Payment Method</h3>
        <ChartBox type="doughnut" data={{ labels: Object.keys(data.byPayment), datasets: [{ data: Object.values(data.byPayment), backgroundColor: ['#d97706', '#0891b2', '#65a30d', '#9333ea'] }] }} />
      </Card>
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {isAdmin && <Card className="p-4"><h3 className="font-bold mb-2 text-sm">Sales by Branch</h3>
        <ChartBox type="bar" data={{ labels: Object.keys(data.byBranch), datasets: [{ label: 'Sales', data: Object.values(data.byBranch), backgroundColor: '#d97706' }] }} options={{ plugins: { legend: { display: false } } }} />
      </Card>}
      <Card className="p-4"><h3 className="font-bold mb-2 text-sm">Best Sellers</h3>
        <table className="w-full text-sm">
          <thead className="text-stone-400 text-xs uppercase text-left"><tr><th className="py-1">Item</th><th className="py-1 text-right">Qty</th><th className="py-1 text-right">Revenue</th></tr></thead>
          <tbody>{best.slice(0, 8).map(b => <tr key={b.name} className="border-t border-stone-100"><td className="py-1">{b.name}</td><td className="py-1 text-right">{b.qty}</td><td className="py-1 text-right font-semibold">{money(b.revenue)}</td></tr>)}
          {best.length === 0 && <tr><td colSpan="3" className="py-4 text-center text-stone-400">No sales yet.</td></tr>}</tbody>
        </table>
      </Card>
    </div>
  </div>;
}

// ================= INVENTORY REPORT =================
function InventoryReport({ me, branches, notify }) {
  const isAdmin = me.role === 'admin';
  const [from, setFrom] = useState(monthAgo());
  const [to, setTo] = useState(today());
  const [branchId, setBranchId] = useState(isAdmin ? '' : me.branchId);
  const [data, setData] = useState(null);

  const load = () => {
    let q = `/reports/inventory?from=${from}&to=${to}`;
    if (isAdmin && branchId) q += `&branchId=${branchId}`;
    API.get(q).then(setData).catch(e => notify(e.message, 'error'));
  };
  useEffect(() => { load(); }, []);
  if (!data) return <div className="text-stone-400">Loading…</div>;
  const t = data.totals;
  const branchName = (id) => (branches.find(b => b.id === id) || {}).name || '';

  return <div>
    <div className="flex gap-2 flex-wrap items-end mb-4">
      <Field label="Movements From"><input type="date" className={inputCls} value={from} onChange={e => setFrom(e.target.value)} /></Field>
      <Field label="To"><input type="date" className={inputCls} value={to} onChange={e => setTo(e.target.value)} /></Field>
      {isAdmin && <Field label="Branch"><select className={inputCls} value={branchId} onChange={e => setBranchId(e.target.value)}>
        <option value="">All branches</option>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select></Field>}
      <Btn onClick={load}>Apply Filter</Btn>
    </div>
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
      <Stat label="Products" value={t.totalProducts} />
      <Stat label="Units in Stock" value={t.totalUnits} />
      <Stat label="Inventory Value" value={money(t.inventoryValue)} color="text-emerald-600" />
      <Stat label="Low Stock" value={t.lowStockCount} color="text-red-500" />
      <Stat label="Added (range)" value={t.added} />
      <Stat label="Sold (range)" value={t.sold} />
    </div>

    {data.lowStock.length > 0 && <Card className="p-4 mb-4 border-l-4 border-red-400">
      <h3 className="font-bold text-sm mb-2 text-red-600">⚠️ Low Stock Alerts</h3>
      <div className="flex flex-wrap gap-2">
        {data.lowStock.map(l => <span key={l.id} className="text-xs bg-red-50 text-red-700 px-3 py-1 rounded-full">
          {l.name}{isAdmin ? ` (${branchName(l.branchId)})` : ''}: {l.stock} left
        </span>)}
      </div>
    </Card>}

    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <Card className="overflow-x-auto"><div className="p-3 font-bold text-sm border-b border-stone-100">Current Stock Levels</div>
        <table className="w-full text-sm">
          <thead className="bg-amber-50 text-stone-400 text-xs uppercase text-left"><tr><th className="p-2">Item</th>{isAdmin && <th className="p-2">Branch</th>}<th className="p-2 text-right">Stock</th><th className="p-2 text-right">Value</th></tr></thead>
          <tbody>{data.current.map(c => <tr key={c.id} className={`border-t border-stone-100 ${c.low ? 'bg-red-50/40' : ''}`}>
            <td className="p-2">{c.name}</td>{isAdmin && <td className="p-2 text-xs text-stone-500">{branchName(c.branchId)}</td>}
            <td className={`p-2 text-right font-semibold ${c.low ? 'text-red-600' : ''}`}>{c.stock}</td>
            <td className="p-2 text-right">{money(c.value)}</td>
          </tr>)}</tbody>
        </table>
      </Card>
      <Card className="overflow-x-auto"><div className="p-3 font-bold text-sm border-b border-stone-100">Stock Movements ({from} → {to})</div>
        <div className="max-h-96 overflow-auto">
        <table className="w-full text-sm">
          <thead className="bg-amber-50 text-stone-400 text-xs uppercase text-left sticky top-0"><tr><th className="p-2">Date</th><th className="p-2">Item</th><th className="p-2">Type</th><th className="p-2 text-right">Qty</th><th className="p-2">By</th></tr></thead>
          <tbody>{data.movements.map(m => <tr key={m.id} className="border-t border-stone-100">
            <td className="p-2 text-xs">{fmtDateTime(m.createdAt)}</td><td className="p-2">{m.productName}</td>
            <td className="p-2"><span className={`text-xs px-2 py-0.5 rounded-full ${m.type === 'sale' ? 'bg-blue-100 text-blue-700' : m.type === 'add' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>{m.type}</span></td>
            <td className={`p-2 text-right font-semibold ${m.qty < 0 ? 'text-red-500' : 'text-emerald-600'}`}>{m.qty > 0 ? '+' : ''}{m.qty}</td>
            <td className="p-2 text-xs">{m.byName}</td>
          </tr>)}
          {data.movements.length === 0 && <tr><td colSpan="5" className="p-6 text-center text-stone-400">No movements in range.</td></tr>}</tbody>
        </table>
        </div>
      </Card>
    </div>
  </div>;
}

// ================= Z-REPORT =================
function ZReport({ me, branches, notify }) {
  const isAdmin = me.role === 'admin';
  const [date, setDate] = useState(today());
  const [branchId, setBranchId] = useState(isAdmin ? (branches[0] && branches[0].id) : me.branchId);
  const [z, setZ] = useState(null);
  const load = () => {
    let q = `/reports/zreport?date=${date}`;
    if (branchId) q += `&branchId=${branchId}`;
    API.get(q).then(setZ).catch(e => notify(e.message, 'error'));
  };
  useEffect(() => { load(); }, []);
  const branchName = (branches.find(b => b.id === Number(branchId)) || {}).name || 'All branches';

  return <div className="max-w-2xl">
    <div className="flex gap-2 flex-wrap items-end mb-4">
      <Field label="Business Date"><input type="date" className={inputCls} value={date} onChange={e => setDate(e.target.value)} /></Field>
      {isAdmin && <Field label="Branch"><select className={inputCls} value={branchId} onChange={e => setBranchId(Number(e.target.value))}>
        {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select></Field>}
      <Btn onClick={load}>Generate</Btn>
    </div>
    {z && <Card className="p-6">
      <div className="text-center border-b border-dashed border-stone-300 pb-3 mb-3">
        <div className="font-bold text-lg">Daily Z-Report</div>
        <div className="text-sm text-stone-500">{branchName} · {z.date}</div>
      </div>
      <div className="grid grid-cols-2 gap-3 mb-4">
        <Stat label="Transactions" value={z.transactions} />
        <Stat label="Net Sales" value={money(z.netSales)} color="text-emerald-600" />
        <Stat label="Cash Collected" value={money(z.cashTotal)} />
        <Stat label="Tax Collected" value={money(z.tax)} />
      </div>
      <div className="text-sm space-y-1 border-t border-stone-100 pt-3">
        <div className="flex justify-between"><span>Gross Sales</span><span>{money(z.grossSales)}</span></div>
        <div className="flex justify-between"><span>Discounts</span><span className="text-red-500">-{money(z.discounts)}</span></div>
        <div className="flex justify-between"><span>Tax</span><span>{money(z.tax)}</span></div>
        <div className="flex justify-between font-bold border-t border-stone-100 pt-1"><span>Net Total</span><span>{money(z.netSales)}</span></div>
      </div>
      <div className="mt-4">
        <div className="font-bold text-sm mb-1">Payment Breakdown</div>
        {Object.keys(z.byPayment).length === 0 ? <div className="text-stone-400 text-sm">No sales.</div> :
          Object.entries(z.byPayment).map(([k, v]) => <div key={k} className="flex justify-between text-sm"><span>{k}</span><span>{money(v)}</span></div>)}
      </div>
      <div className="mt-4">
        <div className="font-bold text-sm mb-1">By Cashier</div>
        {Object.keys(z.byCashier).length === 0 ? <div className="text-stone-400 text-sm">—</div> :
          Object.entries(z.byCashier).map(([k, v]) => <div key={k} className="flex justify-between text-sm"><span>{k} ({v.transactions} txns)</span><span>{money(v.total)}</span></div>)}
      </div>
      {z.firstSale && <div className="text-xs text-stone-400 mt-4 border-t border-stone-100 pt-2">First sale {fmtDateTime(z.firstSale)} · Last sale {fmtDateTime(z.lastSale)}</div>}
    </Card>}
  </div>;
}

// ================= PRODUCTS / STOCK =================
function Products({ me, branches, notify }) {
  const isAdmin = me.role === 'admin';
  const [branchId, setBranchId] = useState(isAdmin ? (branches[0] && branches[0].id) : me.branchId);
  const [products, setProducts] = useState([]);
  const [modal, setModal] = useState(null); // {mode, product}
  const [stockModal, setStockModal] = useState(null);

  const load = () => API.get('/products?branchId=' + branchId).then(setProducts).catch(e => notify(e.message, 'error'));
  useEffect(() => { load(); }, [branchId]);

  const save = async (form) => {
    try {
      if (modal.mode === 'add') await API.post('/products', { ...form, branchId });
      else await API.put('/products/' + modal.product.id, form);
      setModal(null); load(); notify('Saved');
    } catch (e) { notify(e.message, 'error'); }
  };
  const addStock = async (qty, note) => {
    try { await API.post('/stock', { productId: stockModal.id, qty: Number(qty), note }); setStockModal(null); load(); notify('Stock updated'); }
    catch (e) { notify(e.message, 'error'); }
  };
  const remove = async (p) => {
    if (!window.confirm(`Delete "${p.name}"? This permanently removes the item. (Items that have already been sold can't be deleted — deactivate them instead.)`)) return;
    try { await API.del('/products/' + p.id); load(); notify('Item deleted'); }
    catch (e) { notify(e.message, 'error'); }
  };

  return <div>
    <div className="flex gap-2 items-center mb-4 flex-wrap">
      {isAdmin && <select className={inputCls + ' max-w-xs'} value={branchId} onChange={e => setBranchId(Number(e.target.value))}>
        {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>}
      <div className="flex-1"></div>
      <Btn onClick={() => setModal({ mode: 'add', product: {} })}>+ New Product</Btn>
    </div>
    <Card className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-amber-50 text-stone-400 text-xs uppercase text-left">
          <tr><th className="p-3">Item</th><th className="p-3">Category</th><th className="p-3 text-right">Price</th><th className="p-3 text-right">Stock</th><th className="p-3 text-right">Reorder At</th><th className="p-3 text-right">Actions</th></tr>
        </thead>
        <tbody>
          {products.map(p => <tr key={p.id} className={`border-t border-stone-100 ${!p.active ? 'opacity-50' : ''} ${p.stock <= p.lowStockThreshold ? 'bg-red-50/40' : ''}`}>
            <td className="p-3 font-medium">{p.name}{!p.active && ' (inactive)'}</td>
            <td className="p-3">{p.category}</td>
            <td className="p-3 text-right">{money(p.price)}</td>
            <td className={`p-3 text-right font-semibold ${p.stock <= p.lowStockThreshold ? 'text-red-600' : ''}`}>{p.stock}</td>
            <td className="p-3 text-right text-stone-400">{p.lowStockThreshold}</td>
            <td className="p-3 text-right whitespace-nowrap">
              <Btn variant="green" className="mr-1 !px-2 !py-1" onClick={() => setStockModal(p)}>+ Stock</Btn>
              <Btn variant="soft" className="mr-1 !px-2 !py-1" onClick={() => setModal({ mode: 'edit', product: p })}>Edit</Btn>
              <Btn variant="danger" className="!px-2 !py-1" onClick={() => remove(p)}>Delete</Btn>
            </td>
          </tr>)}
          {products.length === 0 && <tr><td colSpan="6" className="p-8 text-center text-stone-400">No products yet.</td></tr>}
        </tbody>
      </table>
    </Card>

    {modal && <ProductModal mode={modal.mode} product={modal.product} onSave={save} onClose={() => setModal(null)} />}
    {stockModal && <StockModal product={stockModal} onSave={addStock} onClose={() => setStockModal(null)} />}
  </div>;
}

function ProductModal({ mode, product, onSave, onClose }) {
  const [f, setF] = useState({ name: product.name || '', category: product.category || '', price: product.price || '', stock: product.stock || 0, lowStockThreshold: product.lowStockThreshold || 5, active: product.active !== false });
  const ch = (k, v) => setF(s => ({ ...s, [k]: v }));
  return <Modal title={mode === 'add' ? 'New Product' : 'Edit Product'} onClose={onClose}>
    <Field label="Name"><input className={inputCls} value={f.name} onChange={e => ch('name', e.target.value)} /></Field>
    <Field label="Category"><input className={inputCls} value={f.category} onChange={e => ch('category', e.target.value)} placeholder="e.g. Cakes" /></Field>
    <Field label="Price (Rs)"><input type="number" className={inputCls} value={f.price} onChange={e => ch('price', e.target.value)} /></Field>
    {mode === 'add' && <Field label="Opening Stock"><input type="number" className={inputCls} value={f.stock} onChange={e => ch('stock', e.target.value)} /></Field>}
    <Field label="Low-stock alert at"><input type="number" className={inputCls} value={f.lowStockThreshold} onChange={e => ch('lowStockThreshold', e.target.value)} /></Field>
    {mode === 'edit' && <label className="flex items-center gap-2 text-sm mb-3"><input type="checkbox" checked={f.active} onChange={e => ch('active', e.target.checked)} /> Active (available for sale)</label>}
    <Btn className="w-full" onClick={() => onSave(f)}>Save</Btn>
  </Modal>;
}

function StockModal({ product, onSave, onClose }) {
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  return <Modal title={`Add Stock — ${product.name}`} onClose={onClose}>
    <p className="text-sm text-stone-500 mb-3">Current stock: <b>{product.stock}</b>. Enter a positive number to add, or a negative number to correct.</p>
    <Field label="Quantity"><input type="number" className={inputCls} value={qty} onChange={e => setQty(e.target.value)} autoFocus /></Field>
    <Field label="Note (optional)"><input className={inputCls} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Morning delivery" /></Field>
    <Btn variant="green" className="w-full" onClick={() => onSave(qty, note)} disabled={!qty}>Update Stock</Btn>
  </Modal>;
}

// ================= USERS =================
function Users({ me, branches, notify }) {
  const isAdmin = me.role === 'admin';
  const [users, setUsers] = useState([]);
  const [modal, setModal] = useState(null);
  const load = () => API.get('/users').then(setUsers).catch(e => notify(e.message, 'error'));
  useEffect(() => { load(); }, []);
  const branchName = (id) => (branches.find(b => b.id === id) || {}).name || '—';

  const save = async (form, id) => {
    try {
      if (id) await API.put('/users/' + id, form);
      else await API.post('/users', form);
      setModal(null); load(); notify('Saved');
    } catch (e) { notify(e.message, 'error'); }
  };
  const toggle = async (u) => { try { await API.put('/users/' + u.id, { active: !u.active }); load(); } catch (e) { notify(e.message, 'error'); } };

  return <div>
    <div className="flex justify-between items-center mb-4">
      <p className="text-sm text-stone-500">{isAdmin ? 'All managers and cashiers across branches.' : 'Cashiers in your branch.'}</p>
      <Btn onClick={() => setModal({})}>+ Add {isAdmin ? 'User' : 'Cashier'}</Btn>
    </div>
    <Card className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-amber-50 text-stone-400 text-xs uppercase text-left">
          <tr><th className="p-3">Name</th><th className="p-3">Username</th><th className="p-3">Role</th><th className="p-3">Branch</th><th className="p-3">Status</th><th className="p-3 text-right">Actions</th></tr>
        </thead>
        <tbody>
          {users.map(u => <tr key={u.id} className="border-t border-stone-100">
            <td className="p-3 font-medium">{u.name}</td><td className="p-3 font-mono text-xs">{u.username}</td>
            <td className="p-3">{ROLE_LABEL[u.role]}</td><td className="p-3">{u.role === 'admin' ? '—' : branchName(u.branchId)}</td>
            <td className="p-3">{u.active ? <span className="text-emerald-600">Active</span> : <span className="text-stone-400">Disabled</span>}</td>
            <td className="p-3 text-right whitespace-nowrap">
              {u.role !== 'admin' && <>
                <Btn variant="soft" className="mr-1 !px-2 !py-1" onClick={() => setModal(u)}>Edit</Btn>
                <Btn variant={u.active ? 'danger' : 'green'} className="!px-2 !py-1" onClick={() => toggle(u)}>{u.active ? 'Disable' : 'Enable'}</Btn>
              </>}
            </td>
          </tr>)}
        </tbody>
      </table>
    </Card>
    {modal && <UserModal user={modal} isAdmin={isAdmin} branches={branches} onSave={save} onClose={() => setModal(null)} />}
  </div>;
}

function UserModal({ user, isAdmin, branches, onSave, onClose }) {
  const editing = !!user.id;
  const [f, setF] = useState({ name: user.name || '', username: user.username || '', password: '', role: user.role || 'employee', branchId: user.branchId || (branches[0] && branches[0].id) });
  const ch = (k, v) => setF(s => ({ ...s, [k]: v }));
  const submit = () => {
    const payload = editing
      ? { name: f.name, ...(f.password ? { password: f.password } : {}), ...(isAdmin ? { role: f.role, branchId: Number(f.branchId) } : {}) }
      : { name: f.name, username: f.username, password: f.password, role: isAdmin ? f.role : 'employee', branchId: Number(f.branchId) };
    onSave(payload, user.id);
  };
  return <Modal title={editing ? 'Edit User' : 'Add User'} onClose={onClose}>
    <Field label="Full Name"><input className={inputCls} value={f.name} onChange={e => ch('name', e.target.value)} /></Field>
    {!editing && <Field label="Username"><input className={inputCls} value={f.username} onChange={e => ch('username', e.target.value)} /></Field>}
    <Field label={editing ? 'New Password (leave blank to keep)' : 'Password'}><input type="text" className={inputCls} value={f.password} onChange={e => ch('password', e.target.value)} /></Field>
    {isAdmin && <Field label="Role"><select className={inputCls} value={f.role} onChange={e => ch('role', e.target.value)}>
      <option value="employee">Cashier (employee)</option><option value="manager">Manager</option>
    </select></Field>}
    {isAdmin && <Field label="Branch"><select className={inputCls} value={f.branchId} onChange={e => ch('branchId', e.target.value)}>
      {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
    </select></Field>}
    <Btn className="w-full" onClick={submit} disabled={!f.name || (!editing && (!f.username || !f.password))}>Save</Btn>
  </Modal>;
}

// ================= BRANCHES =================
function Branches({ notify }) {
  const [branches, setBranches] = useState([]);
  const [modal, setModal] = useState(null);
  const load = () => API.get('/branches').then(setBranches).catch(e => notify(e.message, 'error'));
  useEffect(() => { load(); }, []);
  const save = async (f, id) => {
    try { if (id) await API.put('/branches/' + id, f); else await API.post('/branches', f); setModal(null); load(); notify('Saved'); }
    catch (e) { notify(e.message, 'error'); }
  };
  return <div>
    <div className="flex justify-between items-center mb-4"><p className="text-sm text-stone-500">Manage all bakery branches.</p><Btn onClick={() => setModal({})}>+ Add Branch</Btn></div>
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {branches.map(b => <Card key={b.id} className="p-4">
        <div className="flex justify-between items-start">
          <div><div className="font-bold">{b.name}</div><div className="text-sm text-stone-500 mt-1">{b.address}</div><div className="text-sm text-stone-400">{b.phone}</div></div>
          <Btn variant="soft" className="!px-2 !py-1" onClick={() => setModal(b)}>Edit</Btn>
        </div>
        {!b.active && <div className="text-xs text-red-500 mt-2">Inactive</div>}
      </Card>)}
    </div>
    {modal && <BranchModal branch={modal} onSave={save} onClose={() => setModal(null)} />}
  </div>;
}
function BranchModal({ branch, onSave, onClose }) {
  const [f, setF] = useState({ name: branch.name || '', address: branch.address || '', phone: branch.phone || '', active: branch.active !== false });
  const ch = (k, v) => setF(s => ({ ...s, [k]: v }));
  return <Modal title={branch.id ? 'Edit Branch' : 'New Branch'} onClose={onClose}>
    <Field label="Name"><input className={inputCls} value={f.name} onChange={e => ch('name', e.target.value)} /></Field>
    <Field label="Address"><input className={inputCls} value={f.address} onChange={e => ch('address', e.target.value)} /></Field>
    <Field label="Phone"><input className={inputCls} value={f.phone} onChange={e => ch('phone', e.target.value)} /></Field>
    {branch.id && <label className="flex items-center gap-2 text-sm mb-3"><input type="checkbox" checked={f.active} onChange={e => ch('active', e.target.checked)} /> Active</label>}
    <Btn className="w-full" onClick={() => onSave(f, branch.id)}>Save</Btn>
  </Modal>;
}

// ================= SETTINGS =================
function Settings({ notify, onSaved }) {
  const [s, setS] = useState(window.__settings);
  const ch = (k, v) => setS(p => ({ ...p, [k]: v }));
  const save = async () => {
    try { const updated = await API.put('/settings', s); window.__settings = updated; SYMBOL = updated.currencySymbol; onSaved(); notify('Settings saved'); }
    catch (e) { notify(e.message, 'error'); }
  };
  return <Card className="p-6 max-w-lg">
    <Field label="Store Name"><input className={inputCls} value={s.storeName} onChange={e => ch('storeName', e.target.value)} /></Field>
    <Field label="Currency Symbol"><input className={inputCls} value={s.currencySymbol} onChange={e => ch('currencySymbol', e.target.value)} /></Field>
    <Field label="Default Tax / GST (%)"><input type="number" className={inputCls} value={s.defaultTaxRate} onChange={e => ch('defaultTaxRate', Number(e.target.value))} /></Field>
    <Field label="Receipt Footer Note"><textarea className={inputCls} rows="2" value={s.footerNote} onChange={e => ch('footerNote', e.target.value)} /></Field>
    <Btn onClick={save}>Save Settings</Btn>
  </Card>;
}

// ================= VOUCHERS =================
function Vouchers({ me, branches, notify }) {
  const isAdmin = me.role === 'admin';
  const [list, setList] = useState([]);
  const [modal, setModal] = useState(null);
  const load = () => API.get('/vouchers').then(setList).catch(e => notify(e.message, 'error'));
  useEffect(() => { load(); }, []);
  const branchName = (id) => id == null ? 'All branches' : (branches.find(b => b.id === id) || {}).name || `Branch ${id}`;

  const save = async (form, id) => {
    try { if (id) await API.put('/vouchers/' + id, form); else await API.post('/vouchers', form); setModal(null); load(); notify('Saved'); }
    catch (e) { notify(e.message, 'error'); }
  };
  const remove = async (v) => {
    if (!window.confirm(`Delete voucher ${v.code}?`)) return;
    try { await API.del('/vouchers/' + v.id); load(); notify('Voucher deleted'); } catch (e) { notify(e.message, 'error'); }
  };
  const valueText = (v) => v.type === 'percent' ? `${v.value}% off${v.maxDiscount ? ` (max ${money(v.maxDiscount)})` : ''}` : `${money(v.value)} off`;

  return <div>
    <div className="flex justify-between items-center mb-4">
      <p className="text-sm text-stone-500">Discount codes customers can use at checkout.</p>
      <Btn onClick={() => setModal({})}>+ New Voucher</Btn>
    </div>
    <Card className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-amber-50 text-stone-400 text-xs uppercase text-left">
          <tr><th className="p-3">Code</th><th className="p-3">Discount</th><th className="p-3">Min. Spend</th><th className="p-3">Validity</th><th className="p-3">Used</th><th className="p-3">Scope</th><th className="p-3">Status</th><th className="p-3 text-right">Actions</th></tr>
        </thead>
        <tbody>
          {list.map(v => <tr key={v.id} className={`border-t border-stone-100 ${!v.active ? 'opacity-50' : ''}`}>
            <td className="p-3 font-mono font-semibold">{v.code}</td>
            <td className="p-3">{valueText(v)}</td>
            <td className="p-3">{v.minPurchase ? money(v.minPurchase) : '—'}</td>
            <td className="p-3 text-xs text-stone-500">{v.validFrom || '—'} → {v.validTo || '—'}</td>
            <td className="p-3">{v.usedCount}{v.usageLimit ? ` / ${v.usageLimit}` : ''}</td>
            <td className="p-3 text-xs">{branchName(v.branchId)}</td>
            <td className="p-3">{v.active ? <span className="text-emerald-600">Active</span> : <span className="text-stone-400">Off</span>}</td>
            <td className="p-3 text-right whitespace-nowrap">
              <Btn variant="soft" className="mr-1 !px-2 !py-1" onClick={() => setModal(v)}>Edit</Btn>
              <Btn variant="danger" className="!px-2 !py-1" onClick={() => remove(v)}>Delete</Btn>
            </td>
          </tr>)}
          {list.length === 0 && <tr><td colSpan="8" className="p-8 text-center text-stone-400">No vouchers yet.</td></tr>}
        </tbody>
      </table>
    </Card>
    {modal && <VoucherModal voucher={modal} isAdmin={isAdmin} branches={branches} onSave={save} onClose={() => setModal(null)} />}
  </div>;
}

function VoucherModal({ voucher, isAdmin, branches, onSave, onClose }) {
  const editing = !!voucher.id;
  const [f, setF] = useState({
    code: voucher.code || '', description: voucher.description || '', type: voucher.type || 'percent',
    value: voucher.value != null ? voucher.value : '', minPurchase: voucher.minPurchase || 0, maxDiscount: voucher.maxDiscount || 0,
    validFrom: voucher.validFrom || '', validTo: voucher.validTo || '', usageLimit: voucher.usageLimit || 0,
    branchId: voucher.branchId == null ? '' : voucher.branchId, active: voucher.active !== false
  });
  const ch = (k, v) => setF(s => ({ ...s, [k]: v }));
  const submit = () => {
    const payload = { ...f, value: Number(f.value), minPurchase: Number(f.minPurchase) || 0, maxDiscount: Number(f.maxDiscount) || 0, usageLimit: Number(f.usageLimit) || 0, validFrom: f.validFrom || null, validTo: f.validTo || null };
    if (isAdmin) payload.branchId = f.branchId === '' ? null : Number(f.branchId);
    if (!editing) payload.code = f.code;
    onSave(payload, voucher.id);
  };
  return <Modal title={editing ? `Edit ${voucher.code}` : 'New Voucher'} onClose={onClose} wide>
    <div className="grid grid-cols-2 gap-3">
      {!editing && <Field label="Code"><input className={inputCls + ' font-mono uppercase'} value={f.code} onChange={e => ch('code', e.target.value.toUpperCase())} placeholder="EID2026" /></Field>}
      <Field label="Discount Type"><select className={inputCls} value={f.type} onChange={e => ch('type', e.target.value)}><option value="percent">Percentage %</option><option value="amount">Fixed amount (Rs)</option></select></Field>
      <Field label={f.type === 'percent' ? 'Percent off' : 'Amount off (Rs)'}><input type="number" className={inputCls} value={f.value} onChange={e => ch('value', e.target.value)} /></Field>
      {f.type === 'percent' && <Field label="Max discount (Rs, 0 = none)"><input type="number" className={inputCls} value={f.maxDiscount} onChange={e => ch('maxDiscount', e.target.value)} /></Field>}
      <Field label="Min. spend (Rs, 0 = none)"><input type="number" className={inputCls} value={f.minPurchase} onChange={e => ch('minPurchase', e.target.value)} /></Field>
      <Field label="Usage limit (0 = unlimited)"><input type="number" className={inputCls} value={f.usageLimit} onChange={e => ch('usageLimit', e.target.value)} /></Field>
      <Field label="Valid from (optional)"><input type="date" className={inputCls} value={f.validFrom} onChange={e => ch('validFrom', e.target.value)} /></Field>
      <Field label="Valid to (optional)"><input type="date" className={inputCls} value={f.validTo} onChange={e => ch('validTo', e.target.value)} /></Field>
      {isAdmin && <Field label="Branch"><select className={inputCls} value={f.branchId} onChange={e => ch('branchId', e.target.value)}><option value="">All branches</option>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>}
    </div>
    <Field label="Description (shown to staff)"><input className={inputCls} value={f.description} onChange={e => ch('description', e.target.value)} placeholder="10% off your order" /></Field>
    {editing && <label className="flex items-center gap-2 text-sm mb-3"><input type="checkbox" checked={f.active} onChange={e => ch('active', e.target.checked)} /> Active</label>}
    <Btn className="w-full" onClick={submit} disabled={!f.value || (!editing && !f.code)}>Save Voucher</Btn>
  </Modal>;
}

// ================= DASHBOARD (home) =================
function Dashboard({ me, branches, notify, onGo }) {
  const isAdmin = me.role === 'admin';
  const [branchId, setBranchId] = useState('');
  const [data, setData] = useState(null);
  const load = () => {
    const q = isAdmin && branchId ? '?branchId=' + branchId : '';
    API.get('/reports/dashboard' + q).then(setData).catch(e => notify(e.message, 'error'));
  };
  useEffect(() => { load(); }, [branchId]);
  if (!data) return <div className="text-stone-400">Loading…</div>;
  const branchName = (id) => (branches.find(b => b.id === id) || {}).name || '';

  return <div>
    <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
      <div>
        <div className="text-xl font-bold text-stone-700">Welcome, {me.name.split(' ')[0]} 👋</div>
        <div className="text-sm text-stone-400">Today · {new Date().toLocaleDateString('en-PK', { dateStyle: 'full' })}</div>
      </div>
      {isAdmin && <select className={inputCls + ' max-w-xs'} value={branchId} onChange={e => setBranchId(e.target.value)}>
        <option value="">All branches</option>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>}
    </div>

    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
      <Stat label="Today's Sales" value={money(data.netSales)} color="text-emerald-600" />
      <Stat label="Transactions" value={data.transactions} />
      <Stat label="Items Sold" value={data.itemsSold} />
      <Stat label="Low Stock Items" value={data.lowStockCount} color={data.lowStockCount ? 'text-red-500' : 'text-stone-800'} />
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <Card className="p-4">
        <div className="flex items-center justify-between mb-2"><h3 className="font-bold text-sm">Today's Top Sellers</h3><Btn variant="soft" className="!px-2 !py-1" onClick={() => onGo('pos')}>New Sale</Btn></div>
        {data.topItems.length === 0 ? <div className="text-stone-400 text-sm py-6 text-center">No sales yet today.</div> :
          data.topItems.map((t, i) => <div key={t.name} className="flex justify-between text-sm py-1 border-t border-stone-100 first:border-0">
            <span><span className="text-stone-400 mr-2">{i + 1}.</span>{t.name}</span><span className="font-semibold">{t.qty} sold</span>
          </div>)}
      </Card>
      <Card className="p-4">
        <div className="flex items-center justify-between mb-2"><h3 className="font-bold text-sm">Low Stock Alerts</h3>{(me.role !== 'employee') && <Btn variant="soft" className="!px-2 !py-1" onClick={() => onGo('products')}>Restock</Btn>}</div>
        {data.lowStock.length === 0 ? <div className="text-emerald-600 text-sm py-6 text-center">Everything is well stocked ✓</div> :
          data.lowStock.map(l => <div key={l.name + l.branchId} className="flex justify-between text-sm py-1 border-t border-stone-100 first:border-0">
            <span>{l.name}{isAdmin && !branchId ? <span className="text-stone-400"> · {branchName(l.branchId)}</span> : ''}</span>
            <span className="font-semibold text-red-500">{l.stock} left</span>
          </div>)}
      </Card>
    </div>
  </div>;
}

// ================= STOCK OVERVIEW (all branches combined) =================
function StockOverview({ notify }) {
  const [data, setData] = useState(null);
  const [search, setSearch] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const load = () => API.get('/reports/stock-overview').then(setData).catch(e => notify(e.message, 'error'));
  useEffect(() => { load(); }, []);
  if (!data) return <div className="text-stone-400">Loading…</div>;
  const t = data.totals;
  const rows = data.items.filter(i =>
    (!lowOnly || i.low) &&
    (i.name.toLowerCase().includes(search.toLowerCase()) || i.category.toLowerCase().includes(search.toLowerCase()))
  );

  return <div>
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 mb-4">
      <Stat label="Distinct Items" value={t.totalProducts} />
      <Stat label="Total Units (all branches)" value={t.totalUnits} color="text-emerald-600" />
      <Stat label="Total Inventory Value" value={money(t.inventoryValue)} color="text-emerald-600" />
      <Stat label="Branches" value={t.branchCount} />
      <Stat label="Low Stock Items" value={t.lowStockCount} color="text-red-500" />
    </div>

    <div className="flex gap-2 items-center mb-3 flex-wrap">
      <input className={inputCls + ' max-w-xs'} placeholder="Search items…" value={search} onChange={e => setSearch(e.target.value)} />
      <label className="flex items-center gap-2 text-sm text-stone-600"><input type="checkbox" checked={lowOnly} onChange={e => setLowOnly(e.target.checked)} /> Low stock only</label>
      <div className="flex-1"></div>
      <Btn variant="ghost" onClick={() => downloadCSV('stock-overview.csv', rows.map(i => {
        const row = { Item: i.name, Category: i.category };
        data.branches.forEach(b => { row[b.name] = i.perBranch[b.id] != null ? i.perBranch[b.id] : 0; });
        row['Total Stock'] = i.totalStock; row['Value'] = i.totalValue;
        return row;
      }))}>⬇ CSV</Btn>
      <Btn variant="ghost" onClick={load}>Refresh</Btn>
    </div>

    <Card className="overflow-auto">
      <table className="w-full text-sm">
        <thead className="bg-amber-50 text-stone-400 text-xs uppercase text-left">
          <tr>
            <th className="p-3">Item</th>
            <th className="p-3">Category</th>
            {data.branches.map(b => <th key={b.id} className="p-3 text-right">{b.name}</th>)}
            <th className="p-3 text-right">Total Stock</th>
            <th className="p-3 text-right">Value</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(i => <tr key={i.name} className={`border-t border-stone-100 ${i.low ? 'bg-red-50/40' : ''}`}>
            <td className="p-3 font-medium">{i.name}{i.low && <span className="ml-2 text-xs text-red-500">low</span>}</td>
            <td className="p-3 text-stone-500">{i.category}</td>
            {data.branches.map(b => <td key={b.id} className="p-3 text-right text-stone-600">{i.perBranch[b.id] != null ? i.perBranch[b.id] : '—'}</td>)}
            <td className="p-3 text-right font-bold text-amber-800">{i.totalStock}</td>
            <td className="p-3 text-right">{money(i.totalValue)}</td>
          </tr>)}
          {rows.length === 0 && <tr><td colSpan={data.branches.length + 4} className="p-8 text-center text-stone-400">No items match.</td></tr>}
        </tbody>
        {rows.length > 0 && <tfoot>
          <tr className="border-t-2 border-stone-200 bg-amber-50/60 font-bold">
            <td className="p-3" colSpan="2">Total</td>
            {data.branches.map(b => <td key={b.id} className="p-3 text-right">{rows.reduce((s, i) => s + (i.perBranch[b.id] || 0), 0)}</td>)}
            <td className="p-3 text-right text-amber-800">{rows.reduce((s, i) => s + i.totalStock, 0)}</td>
            <td className="p-3 text-right">{money(rows.reduce((s, i) => s + i.totalValue, 0))}</td>
          </tr>
        </tfoot>}
      </table>
    </Card>
  </div>;
}

// ================= CHANGE PASSWORD =================
function ChangePasswordModal({ notify, onClose }) {
  const [cur, setCur] = useState('');
  const [nw, setNw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (nw !== confirm) return notify('New passwords do not match', 'error');
    setBusy(true);
    try { await API.put('/me/password', { currentPassword: cur, newPassword: nw }); notify('Password changed'); onClose(); }
    catch (e) { notify(e.message, 'error'); } finally { setBusy(false); }
  };
  return <Modal title="Change My Password" onClose={onClose}>
    <Field label="Current Password"><input type="password" className={inputCls} value={cur} onChange={e => setCur(e.target.value)} /></Field>
    <Field label="New Password (min 6 chars)"><input type="password" className={inputCls} value={nw} onChange={e => setNw(e.target.value)} /></Field>
    <Field label="Confirm New Password"><input type="password" className={inputCls} value={confirm} onChange={e => setConfirm(e.target.value)} /></Field>
    <Btn className="w-full" onClick={submit} disabled={busy || !cur || !nw}>{busy ? 'Saving…' : 'Update Password'}</Btn>
  </Modal>;
}

// ================= APP SHELL =================
const NAV = {
  dashboard: { label: 'Dashboard', icon: '🏠', roles: ['admin', 'manager', 'employee'] },
  pos: { label: 'Sell', icon: '🛒', roles: ['admin', 'manager', 'employee'] },
  receipts: { label: 'Receipts', icon: '🧾', roles: ['admin', 'manager', 'employee'] },
  sales: { label: 'Sales Report', icon: '📈', roles: ['admin', 'manager', 'employee'] },
  inventory: { label: 'Inventory', icon: '📦', roles: ['admin', 'manager', 'employee'] },
  stockoverview: { label: 'Stock Overview', icon: '🏬', roles: ['admin'] },
  zreport: { label: 'Z-Report', icon: '🧮', roles: ['admin', 'manager'] },
  products: { label: 'Products & Stock', icon: '🍞', roles: ['admin', 'manager'] },
  vouchers: { label: 'Vouchers', icon: '🎟️', roles: ['admin', 'manager'] },
  users: { label: 'Users', icon: '👥', roles: ['admin', 'manager'] },
  branches: { label: 'Branches', icon: '🏪', roles: ['admin'] },
  settings: { label: 'Settings', icon: '⚙️', roles: ['admin'] },
};

function App() {
  const [me, setMe] = useState(null);
  const [branch, setBranch] = useState(null);
  const [branches, setBranches] = useState([]);
  const [tab, setTab] = useState('dashboard');
  const [toast, setToast] = useState(null);
  const [loading, setLoading] = useState(true);
  const [navOpen, setNavOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const notify = (msg, type) => setToast({ msg, type });
  const go = (key) => { setTab(key); setNavOpen(false); };

  const boot = async (user) => {
    const meRes = await API.get('/me');
    window.__settings = meRes.settings; SYMBOL = meRes.settings.currencySymbol;
    setMe(meRes.user); setBranch(meRes.branch);
    const bs = await API.get('/branches'); setBranches(bs);
  };

  useEffect(() => {
    const t = localStorage.getItem('bk_token');
    if (t) { API.setToken(t); boot().catch(() => { API.setToken(null); }).finally(() => setLoading(false)); }
    else setLoading(false);
  }, []);

  const onLogin = async (user) => { setLoading(true); await boot(user); setLoading(false); };
  const logout = () => { API.setToken(null); setMe(null); setTab('dashboard'); };

  if (loading) return <div className="min-h-screen flex items-center justify-center text-stone-400">Loading…</div>;
  if (!me) return <Login onLogin={onLogin} />;

  const tabs = Object.entries(NAV).filter(([, v]) => v.roles.includes(me.role));
  const common = { me, branches, notify };

  return <div className="min-h-screen">
    {/* Mobile top bar */}
    <header className="lg:hidden fixed top-0 inset-x-0 z-30 h-14 bg-white border-b border-stone-200 flex items-center gap-3 px-4">
      <button onClick={() => setNavOpen(true)} aria-label="Open menu" className="text-2xl leading-none text-stone-700">☰</button>
      <div className="font-bold text-amber-800">🧁 BakeHub</div>
      <div className="ml-auto text-sm font-medium text-stone-500 truncate">{NAV[tab].icon} {NAV[tab].label}</div>
    </header>

    {/* Drawer overlay (mobile only) */}
    {navOpen && <div className="lg:hidden fixed inset-0 bg-black/40 z-40" onClick={() => setNavOpen(false)}></div>}

    {/* Sidebar — static on desktop, slide-in drawer on mobile */}
    <aside className={`fixed top-0 left-0 z-50 h-full w-60 bg-white border-r border-stone-200 flex flex-col transform transition-transform duration-200 lg:translate-x-0 ${navOpen ? 'translate-x-0' : '-translate-x-full'}`}>
      <div className="p-4 border-b border-stone-100 flex items-start">
        <div className="flex-1">
          <div className="font-bold text-amber-800 text-lg leading-tight">🧁 BakeHub</div>
          <div className="text-xs text-stone-500 font-medium mt-0.5">{window.__settings.storeName}</div>
          <div className="text-xs text-stone-400 mt-1">{ROLE_LABEL[me.role]}{branch ? ' · ' + branch.name : ''}</div>
        </div>
        <button onClick={() => setNavOpen(false)} aria-label="Close menu" className="lg:hidden text-2xl leading-none text-stone-400">&times;</button>
      </div>
      <nav className="flex-1 p-2 overflow-auto">
        {tabs.map(([key, v]) => <button key={key} onClick={() => go(key)}
          className={`w-full text-left px-3 py-2 rounded-lg text-sm mb-1 flex items-center gap-2 ${tab === key ? 'bg-amber-600 text-white' : 'hover:bg-amber-50 text-stone-600'}`}>
          <span>{v.icon}</span>{v.label}</button>)}
      </nav>
      <div className="p-3 border-t border-stone-100">
        <div className="text-sm font-medium">{me.name}</div>
        <div className="flex gap-3 mt-1">
          <button onClick={() => { setPwOpen(true); setNavOpen(false); }} className="text-xs text-stone-500 hover:underline">Change password</button>
          <button onClick={logout} className="text-xs text-red-500 hover:underline">Sign out</button>
        </div>
      </div>
    </aside>

    <main className="lg:ml-60 pt-14 lg:pt-0 p-4 lg:p-6">
      <h1 className="hidden lg:block text-2xl font-bold mb-4 text-stone-700">{NAV[tab].icon} {NAV[tab].label}</h1>
      {tab === 'dashboard' && <Dashboard {...common} onGo={go} />}
      {tab === 'pos' && <POS {...common} />}
      {tab === 'receipts' && <Receipts {...common} />}
      {tab === 'sales' && <SalesReport {...common} />}
      {tab === 'inventory' && <InventoryReport {...common} />}
      {tab === 'stockoverview' && <StockOverview {...common} />}
      {tab === 'zreport' && <ZReport {...common} />}
      {tab === 'products' && <Products {...common} />}
      {tab === 'vouchers' && <Vouchers {...common} />}
      {tab === 'users' && <Users {...common} />}
      {tab === 'branches' && <Branches notify={notify} />}
      {tab === 'settings' && <Settings notify={notify} onSaved={() => setTab('settings')} />}
    </main>

    {pwOpen && <ChangePasswordModal notify={notify} onClose={() => setPwOpen(false)} />}
    {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
  </div>;
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
