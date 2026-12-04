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
  } finally {
    proc.kill('SIGTERM');
    await sleep(300);
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
  }
  console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
})().catch(e => { console.error('E2E ERROR:', e.message); process.exit(1); });
