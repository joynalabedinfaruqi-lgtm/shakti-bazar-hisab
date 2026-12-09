'use strict';
/* End-to-end test — the exact scenario from the brief:
 *   Buy মধু ৫ কেজি ৳১,৫০০ (avg ৩০০/কেজি); buy কাপ ১০০ পিস ৳২০০ (avg ২/পিস).
 *   Production: মধু ১ কেজি + কাপ ২০ পিস → batch cost ৩৪০; ২০ ছোট কাপ → ১৭/প্যাক.
 *   Raw stock after: মধু ৪ কেজি, কাপ ৮০ পিস.
 *   Sell ১০ ছোট কাপ @২০ = ২০০; COGS ১৭০; gross ৩০; expense যাতায়াত ১০ → net ২০.
 *   Finished stock: ১০ ছোট কাপ. Restart → everything persists.
 * Run: npm test   (spawns the server twice on a scratch DATA_DIR, JSON mode)
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 8931;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'shakti-accounts-test-'));
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const month = today().slice(0, 7);

let failures = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? '✓' : '✗ FAIL'} ${name}: ${JSON.stringify(actual)}${ok ? '' : ' (expected ' + JSON.stringify(expected) + ')'}`);
  if (!ok) failures++;
}
let cookie = '';
async function call(method, p, body) {
  const r = await fetch(BASE + p, {
    method, headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: body ? JSON.stringify(body) : undefined
  });
  const sc = r.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(`${method} ${p} → ${j.error || r.status}`);
  return j;
}
function startServer() {
  return new Promise((resolve, reject) => {
    const proc = spawn('node', [path.join(__dirname, '..', 'server.js')], {
      env: { ...process.env, PORT: String(PORT), DATA_DIR, HOST: '127.0.0.1' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const to = setTimeout(() => reject(new Error('server start timeout')), 15000);
    proc.stdout.on('data', d => { if (String(d).includes('চলছে')) { clearTimeout(to); resolve(proc); } });
    proc.stderr.on('data', d => process.stderr.write('[server] ' + d));
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  let proc = await startServer();
  try {
    // 1) owner account
    await call('POST', '/api/auth/register', { name: 'Test Owner', identifier: '01712345678', password: 'secret1' });
    const T = today();
    // 2) purchases
    await call('POST', '/api/purchases', { date: T, item: 'মধু', qty: 5, unit: 'কেজি', amount: 1500 });
    await call('POST', '/api/purchases', { date: T, item: 'কাপ', qty: 100, unit: 'পিস', amount: 200 });
    // 3) production batch with materials used
    const prod = await call('POST', '/api/productions', {
      date: T, counts: { small: 20, large: 0, jar: 0 },
      usage: [{ item: 'মধু', qty: 1 }, { item: 'কাপ', qty: 20 }]
    });
    check('batch material cost (300 + 40)', prod.entry.materialCost, 340);
    check('small unit cost (340/20)', prod.entry.sizeCosts.small, 17);
    check('no usage warnings', prod.usageWarnings, []);
    // 4) raw + finished stock
    let stock = await call('GET', '/api/stock');
    const raw = Object.fromEntries(stock.raw.map(r => [r.item, r]));
    check('মধু stock', raw['মধু'].balance, 4);
    check('মধু avg rate', raw['মধু'].avgRate, 300);
    check('কাপ stock', raw['কাপ'].balance, 80);
    check('কাপ avg rate', raw['কাপ'].avgRate, 2);
    check('finished small produced', stock.finished.small.produced, 20);
    check('finished small avg unit cost', stock.finished.small.avgUnitCost, 17);
    // 5) sale + expense
    const sale = await call('POST', '/api/sales', { date: T, size: 'small', qty: 10, price: 20, payment: 'cash' });
    check('sale total', sale.entry.total, 200);
    check('sale stock warning (should be none)', sale.stockWarning, false);
    await call('POST', '/api/expenses', { date: T, category: 'যাতায়াত', description: 'বাজার যাতায়াত', amount: 10 });
    // 6) monthly report — the exact numbers
    const rep = await call('GET', '/api/report?month=' + month);
    check('report sales', rep.figures.salesAmount, 200);
    check('report COGS (10 × 17)', rep.figures.cogs, 170);
    check('report gross profit', rep.figures.grossProfit, 30);
    check('report expenses', rep.figures.expenseTotal, 10);
    check('report NET profit', rep.figures.netProfit, 20);
    check('report purchases (cash out)', rep.figures.purchaseTotal, 1700);
    check('report cash balance (200 − 1700 − 10)', rep.figures.cashBalance, -1510);
    check('report bySize small pieces', rep.bySize.small.pieces, 10);
    check('report bySize small profit', rep.bySize.small.profit, 30);
    // 7) dashboard
    const dash = await call('GET', `/api/dashboard?month=${month}&today=${T}`);
    check('dashboard today sales', dash.today.salesAmount, 200);
    check('dashboard today sales pieces', dash.today.salesPieces, 10);
    check('dashboard today production', dash.today.production.total, 20);
    check('dashboard month net profit', dash.month.netProfit, 20);
    check('pack small stock', dash.packs.small.stock, 10);
    check('pack small produced', dash.packs.small.produced, 20);
    check('pack small sold', dash.packs.small.soldPieces, 10);
    check('pack small profit', dash.packs.small.profit, 30);
    check('recent entries count', dash.recent.length, 5);
    // 8) daily view
    const daily = await call('GET', '/api/daily?date=' + T);
    check('daily small produced', daily.bySize.small.produced, 20);
    check('daily small sold pieces', daily.bySize.small.soldPieces, 10);
    check('daily small sold amount', daily.bySize.small.soldAmount, 200);
    check('daily small closing stock', daily.bySize.small.closingStock, 10);
    // 8b) orders: SKU lines, নগদ/বাকি/আংশিক, later payment, delivery, customers
    const o1 = await call('POST', '/api/orders', { date: T, name: 'করিম উদ্দিন', phone: '01711111111', address: 'উখিয়া', items: [{ size: 'jar', qty: 2 }], payment: 'cash' });
    check('order1 total (2 × 99)', o1.entry.total, 198);
    check('order1 paid (নগদ)', o1.entry.paid, 198);
    check('order1 due', o1.entry.due, 0);
    const o2 = await call('POST', '/api/orders', { date: T, name: 'রহিমা বেগম', phone: '01822222222', address: 'কুতুপালং', items: [{ size: 'small', qty: 10 }], payment: 'due' });
    check('order2 total (10 × 20)', o2.entry.total, 200);
    check('order2 due (বাকি)', o2.entry.due, 200);
    // multi-SKU order: বড় কাপ ×৪ (১২০) + ছোট কাপ ×৫ (১০০) = ২২০, আংশিক ৫০ দেওয়া
    const o3 = await call('POST', '/api/orders', { date: T, name: 'করিম উদ্দিন', phone: '01711111111', address: 'উখিয়া', items: [{ size: 'large', qty: 4 }, { size: 'small', qty: 5 }], paid: 50 });
    check('order3 line count', o3.entry.items.length, 2);
    check('order3 large line total', o3.entry.items.find(i => i.size === 'large').lineTotal, 120);
    check('order3 small line total', o3.entry.items.find(i => i.size === 'small').lineTotal, 100);
    check('order3 total', o3.entry.total, 220);
    check('order3 due after আংশিক 50', o3.entry.due, 170);
    check('order3 payment state', o3.entry.payment, 'partial');
    const o3paid = await call('POST', `/api/orders/${o3.entry.id}/payments`, { amount: 170, date: T });
    check('order3 due after later payment', o3paid.entry.due, 0);
    check('order3 payments logged', o3paid.entry.payments.length, 1);
    const o1d = await call('PUT', `/api/orders/${o1.entry.id}`, { date: T, name: 'করিম উদ্দিন', phone: '01711111111', address: 'উখিয়া', items: [{ size: 'jar', qty: 2, price: 99 }], paid: 198, status: 'delivered' });
    check('order1 delivered', o1d.entry.status, 'delivered');
    const dash2 = await call('GET', `/api/dashboard?month=${month}&today=${T}`);
    check('dashboard today orders count', dash2.orders.todayCount, 3);
    check('dashboard today orders total (198+200+220)', dash2.orders.todayTotal, 618);
    check('dashboard orders total due (200 only)', dash2.orders.totalDue, 200);
    check('dashboard orders pending delivery', dash2.orders.pendingCount, 2);
    const custs = await call('GET', '/api/customers');
    const karim = custs.customers.find(c => c.phone === '01711111111');
    check('customer করিম found', !!karim, true);
    check('customer করিম order count', karim.orderCount, 2);
    check('customer করিম total ordered (198+220)', karim.totalOrdered, 418);
    check('customer করিম total due', karim.totalDue, 0);
    check('customer করিম address', karim.address, 'উখিয়া');
    // unauthenticated orders API must refuse (fresh request, no cookie)
    const unauth = await fetch(BASE + '/api/orders');
    check('unauth orders status', unauth.status, 401);
    // Excel export still builds and carries the অর্ডার sheet
    const xlsxRes = await fetch(BASE + '/api/export.xlsx', { headers: { Cookie: cookie } });
    const xbuf = Buffer.from(await xlsxRes.arrayBuffer());
    check('xlsx content type', (xlsxRes.headers.get('content-type') || '').includes('spreadsheetml'), true);
    check('xlsx is a zip (PK header)', xbuf.slice(0, 2).toString(), 'PK');
    // 8c) batch update 2026-12-09: buy dashboard, profit %, duplicate guard
    const bs = await call('GET', '/api/buy-summary?month=' + month);
    check('buy-summary month total (1500+200)', bs.monthTotal, 1700);
    check('buy-summary all-time total', bs.allTimeTotal, 1700);
    check('buy-summary মধু month amount', bs.monthItems.find(i => i.item === 'মধু').amount, 1500);
    check('buy-summary মধু month qty', bs.monthItems.find(i => i.item === 'মধু').qty, 5);
    check('buy-summary expense month total', bs.expenseMonthTotal, 10);
    check('buy-summary expense all-time total', bs.expenseAllTimeTotal, 10);
    const dash3 = await call('GET', `/api/dashboard?month=${month}&today=${T}`);
    check('pack small profit % (30/170)', dash3.packs.small.profitPct, 17.65);
    check('pack small avg sale price (actual recorded)', dash3.packs.small.avgSalePrice, 20);
    check('month gross profit % (30/170)', dash3.month.grossProfitPct, 17.65);
    check('month NET profit % (20/180)', dash3.month.netProfitPct, 11.11);
    check('all-time net profit', dash3.allTime.netProfit, 20);
    check('all-time NET profit % (20/180)', dash3.allTime.netProfitPct, 11.11);
    const rep3 = await call('GET', '/api/report?month=' + month);
    check('report bySize small profit %', rep3.bySize.small.profitPct, 17.65);
    check('report figures NET profit %', rep3.figures.netProfitPct, 11.11);
    // duplicate guard, layer 1: same clientId posted twice → one row
    const dupBody = { date: T, item: 'ডুপ টেস্ট', qty: 1, unit: 'পিস', amount: 50, clientId: 'dup-cid-1' };
    const dp1 = await call('POST', '/api/purchases', dupBody);
    const dp2 = await call('POST', '/api/purchases', dupBody);
    check('dup clientId flagged', dp2.duplicate, true);
    check('dup clientId same entry id', dp2.entry.id, dp1.entry.id);
    let plist = await call('GET', '/api/purchases');
    check('dup clientId rows in list', plist.entries.filter(x => x.item === 'ডুপ টেস্ট').length, 1);
    // a genuinely new entry (fresh clientId, same figures) is NOT blocked
    const dp3 = await call('POST', '/api/purchases', { ...dupBody, clientId: 'dup-cid-2' });
    check('fresh clientId not flagged', !!dp3.duplicate, false);
    plist = await call('GET', '/api/purchases');
    check('fresh clientId rows in list', plist.entries.filter(x => x.item === 'ডুপ টেস্ট').length, 2);
    await call('DELETE', '/api/purchases/' + dp1.entry.id);
    await call('DELETE', '/api/purchases/' + dp3.entry.id);
    // duplicate guard, layer 2: no clientId, identical payload twice in a row
    const dupExp = { date: T, category: 'অন্যান্য', description: 'ডুপ খরচ টেস্ট', amount: 33 };
    const de1 = await call('POST', '/api/expenses', dupExp);
    const de2 = await call('POST', '/api/expenses', dupExp);
    check('dup payload flagged', de2.duplicate, true);
    const elist = await call('GET', '/api/expenses');
    check('dup payload rows in list', elist.entries.filter(x => x.description === 'ডুপ খরচ টেস্ট').length, 1);
    await call('DELETE', '/api/expenses/' + de1.entry.id);
    // duplicate guard on orders + order payments
    const dupOrd = { date: T, name: 'ডুপ টেস্ট', phone: '01933333333', address: '', items: [{ size: 'small', qty: 1 }], payment: 'due', clientId: 'ord-cid-1' };
    const do1 = await call('POST', '/api/orders', dupOrd);
    const do2 = await call('POST', '/api/orders', dupOrd);
    check('dup order flagged', do2.duplicate, true);
    const payBody = { amount: 10, date: T, clientId: 'pay-cid-1' };
    const pay1 = await call('POST', `/api/orders/${do1.entry.id}/payments`, payBody);
    check('order payment applied (due 20−10)', pay1.entry.due, 10);
    const pay2 = await call('POST', `/api/orders/${do1.entry.id}/payments`, payBody);
    check('dup payment flagged', pay2.duplicate, true);
    check('dup payment not applied twice', pay2.entry.due, 10);
    await call('DELETE', '/api/orders/' + do1.entry.id);
    const ordsClean = await call('GET', '/api/orders');
    check('orders back to 3 after dup cleanup', ordsClean.entries.length, 3);
    // 9) restart → persistence
    proc.kill('SIGTERM');
    await sleep(600);
    proc = await startServer();
    cookie = '';
    await call('POST', '/api/auth/login', { identifier: '01712345678', password: 'secret1' });
    stock = await call('GET', '/api/stock');
    const raw2 = Object.fromEntries(stock.raw.map(r => [r.item, r]));
    check('after restart: মধু stock', raw2['মধু'].balance, 4);
    check('after restart: কাপ stock', raw2['কাপ'].balance, 80);
    check('after restart: finished small stock', stock.finished.small.stock, 10);
    const rep2 = await call('GET', '/api/report?month=' + month);
    check('after restart: net profit', rep2.figures.netProfit, 20);
    const ords2 = await call('GET', '/api/orders');
    check('after restart: orders count', ords2.entries.length, 3);
    check('after restart: order2 due kept', ords2.entries.find(o => o.id === o2.entry.id).due, 200);
  } finally {
    proc.kill('SIGTERM');
    await sleep(300);
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
  }
  console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
})().catch(e => { console.error('E2E ERROR:', e.message); process.exit(1); });
