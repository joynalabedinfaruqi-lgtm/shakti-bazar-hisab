'use strict';
/*
 * শক্তির বাজার — হিসাব (Mini Honey Nut business accounting)
 * Portable self-hosted server, same architecture as the madrasa app:
 * Storage: PostgreSQL (e.g. Neon) when DATABASE_URL is set — the app state is
 * kept as a single JSONB document; otherwise a local JSON file with atomic
 * writes. The only external dependency is `pg`, required lazily and only in
 * PostgreSQL mode, so plain local runs still need no npm packages.
 * Run: node server.js   (PORT from environment or .env, default 8080)
 *
 * Accounting model (full inventory chain):
 *  - কেনা (purchases) build raw-material / packaging stock and record cash out.
 *  - প্রোডাকশন (production batches) consume raw stock (valued at each item's
 *    average purchase rate) and produce finished packs; the batch material
 *    cost is split across sizes in proportion to selling price (২০:৩০:৯৯)
 *    and stored per batch as a per-size unit cost.
 *  - বিক্রি (sales) draw down finished stock.
 *  - লাভ = বিক্রি − বিক্রিত প্যাকের কস্টিং (sold qty × weighted-average unit
 *    cost) − অন্যান্য খরচ. Purchases are NOT expensed directly; a separate
 *    ক্যাশ হিসাব line shows বিক্রি − কেনা − খরচ.
 * Every figure is computed from the entry lists on read — no totals are
 * stored as typed-in values (batch unit costs are stored snapshots, taken
 * at batch creation/edit time from the then-current average rates).
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const tls = require('node:tls');
const zlib = require('node:zlib');

// ---------- .env ----------
const ROOT = __dirname;
function loadEnv() {
  const p = path.join(ROOT, '.env');
  const env = {};
  if (fs.existsSync(p)) {
    for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return env;
}
const ENV = Object.assign({}, loadEnv(), process.env);
const PORT = parseInt(process.env.PORT || ENV.PORT || '8080', 10);
const DATA_DIR = ENV.DATA_DIR ? path.resolve(ENV.DATA_DIR) : path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(ROOT, 'public');
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

// ---------- product sizes ----------
// Finished-goods sizes with their default selling price (editable per sale).
// The same prices are the weights for splitting a batch's material cost.
const SIZES = {
  small: { label: 'ছোট কাপ', price: 20 },
  large: { label: 'বড় কাপ', price: 30 },
  jar: { label: '১০০ গ্রাম জার', price: 99 }
};
const SIZE_KEYS = Object.keys(SIZES);

// ---------- database ----------
// Two storage backends with an identical data model and behavior:
//  - DATABASE_URL set   -> PostgreSQL (e.g. Neon free plan). The whole app
//    state lives as a single JSONB document (table `app_state`, one row).
//  - DATABASE_URL unset -> local JSON file (data/db.json), atomic writes.
const DATABASE_URL = ENV.DATABASE_URL || '';
const USE_PG = !!DATABASE_URL;
let pgPool = null;
let pgSaveChain = Promise.resolve();
let pgSaveQueued = false;

function emptyDb() {
  return {
    accounts: [],    // {id,name,identifier,kind:'mobile'|'email',passHash,salt,isActive,createdAt} — single owner
    sessions: [],    // {token,accountId,expiresAt}
    resets: [],      // {id,accountId,codeHash,expiresAt,attempts}
    purchases: [],   // {id,date,item,qty,unit,amount,note,createdAt}  কেনা (কাঁচামাল/প্যাকেজিং স্টক ইন)
    productions: [], // {id,date,usage:[{item,qty}],counts:{small,large,jar},materialCost,sizeCosts:{size:unitCost|null},note,createdAt}
    sales: [],       // {id,date,size,qty,price,total,payment:'cash'|'due',buyer,createdAt}
    expenses: [],    // {id,date,category,description,amount,createdAt}  অন্যান্য খরচ
    orders: [],      // {id,date,name,phone,address,items:[{size,qty,price,lineTotal}],total,paid,status:'pending'|'delivered',payments:[{amount,date,at}],createdAt}  কাস্টমার অর্ডার খাতা
    customers: []    // {id,phoneKey,name,phone,address,createdAt,updatedAt}  কাস্টমার খাতা — অর্ডার সেভ হলেই ফোন নম্বর ধরে আপডেট হয়
  };
}
let db;
function fillDefaults() {
  const e = emptyDb();
  for (const k of Object.keys(e)) if (db[k] === undefined) db[k] = e[k];
}
function loadDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
    catch { db = emptyDb(); }
  } else db = emptyDb();
  fillDefaults();
}
// Queue a write of the current in-memory state to PostgreSQL. Writes are
// serialized on a promise chain and each one snapshots the latest state, so
// bursts of mutations collapse into consistent, in-order saves.
function pgPersist() {
  pgSaveChain = pgSaveChain.then(async () => {
    const sql = `INSERT INTO app_state (id, doc) VALUES (1, $1::jsonb)
       ON CONFLICT (id) DO UPDATE SET doc = EXCLUDED.doc, updated_at = now()`;
    try {
      await pgPool.query(sql, [JSON.stringify(db)]);
    } catch (e) {
      // One retry with a fresh snapshot: a Neon cold-start hiccup on the
      // first attempt must not silently drop a whole write.
      console.error('Postgres save failed (retrying once):', e.message);
      await pgPool.query(sql, [JSON.stringify(db)]);
    }
  }).catch(e => console.error('Postgres save failed:', e.message));
  return pgSaveChain;
}
function pgPersistSoon() {
  if (pgSaveQueued) return;
  pgSaveQueued = true;
  setImmediate(() => { pgSaveQueued = false; pgPersist(); });
}
// Load the state from PostgreSQL into memory (DATABASE_URL mode).
async function initPg() {
  let Pool;
  try { ({ Pool } = require('pg')); }
  catch {
    console.error('DATABASE_URL is set but the "pg" package is not installed. Run: npm install');
    process.exit(1);
  }
  pgPool = new Pool({
    connectionString: DATABASE_URL,
    ssl: /sslmode=disable/.test(DATABASE_URL) ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 15000,
    max: 3
  });
  pgPool.on('error', e => console.error('Postgres pool error:', e.message));
  await pgPool.query(`CREATE TABLE IF NOT EXISTS app_state (
    id integer PRIMARY KEY,
    doc jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`);
  const r = await pgPool.query('SELECT doc FROM app_state WHERE id = 1');
  if (r.rows.length && r.rows[0].doc != null) {
    db = typeof r.rows[0].doc === 'string' ? JSON.parse(r.rows[0].doc) : r.rows[0].doc;
  } else {
    db = emptyDb();
    await pgPersist();
  }
  fillDefaults();
}
async function initDb() {
  if (USE_PG) await initPg(); else loadDb();
}
// Lazy, shared database initialization. Standalone mode initializes before
// listening; serverless mode initializes on the first API request, so
// merely importing this module never touches the database or the disk.
let dbInitPromise = null;
function ensureDb() {
  if (!dbInitPromise) dbInitPromise = initDb();
  return dbInitPromise;
}
let saveQueued = false;
function saveDb() {
  if (USE_PG) { pgPersistSoon(); return; }
  // atomic write: tmp file + fsync + rename
  const tmp = DB_FILE + '.tmp';
  const fd = fs.openSync(tmp, 'w');
  fs.writeSync(fd, JSON.stringify(db));
  fs.fsyncSync(fd);
  fs.closeSync(fd);
  fs.renameSync(tmp, DB_FILE);
}
function saveDbSoon() {
  if (saveQueued) return;
  saveQueued = true;
  setImmediate(() => { saveQueued = false; saveDb(); });
}
const id = () => crypto.randomUUID();

// ---------- helpers ----------
function normalizeIdentifier(raw) {
  const s = String(raw || '').trim();
  if (s.includes('@')) return { identifier: s.toLowerCase(), kind: 'email' };
  let d = s.replace(/[\s\-()]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (/^01\d{9}$/.test(d)) d = '880' + d.slice(1);
  return { identifier: '+' + d, kind: 'mobile' };
}
function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString('hex');
}
function newAccountPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, passHash: hashPassword(password, salt) };
}
function checkPassword(account, password) {
  const h = hashPassword(password, account.salt);
  return crypto.timingSafeEqual(Buffer.from(h, 'hex'), Buffer.from(account.passHash, 'hex'));
}
const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function currentSession(req) {
  const token = parseCookies(req).sid;
  if (!token) return null;
  const s = db.sessions.find(x => x.token === token);
  if (!s || s.expiresAt < Date.now()) return null;
  const account = db.accounts.find(a => a.id === s.accountId);
  if (!account || !account.isActive) return null;
  return { token, account };
}
function send(res, code, obj, headers = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers));
  res.end(body);
}
const err = (res, code, message) => send(res, code, { ok: false, error: message });
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({}); } });
    req.on('error', reject);
  });
}
function publicAccount(a) {
  return { id: a.id, name: a.name, identifier: a.identifier, kind: a.kind, isActive: a.isActive };
}
const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
// লাভের হার: profit as a percentage of the cost it was earned on
// (লাভ ÷ খরচ × ১০০). Null when there is no cost base to divide by.
const pct = (profit, cost) => (cost > 0 ? round2(profit / cost * 100) : null);
const roundQty = n => Math.round((Number(n) || 0) * 1000) / 1000;
const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const validMonth = s => /^\d{4}-\d{2}$/.test(String(s || ''));

// ---------- derived figures (computed from entries, never stored) ----------
// Raw-material / packaging stock register, keyed by item name (free text).
// balance = মোট কেনা − প্রোডাকশনে ব্যবহৃত; avgRate = মোট কেনার টাকা ÷ মোট কেনা পরিমাণ.
// excludeProductionId: when editing a batch, its own usage is not counted
// against the stock available to it.
function rawStockMap(excludeProductionId) {
  const map = {};
  for (const p of db.purchases) {
    const rec = map[p.item] || (map[p.item] = { item: p.item, unit: p.unit, purchasedQty: 0, totalAmount: 0, usedQty: 0 });
    rec.purchasedQty = roundQty(rec.purchasedQty + (Number(p.qty) || 0));
    rec.totalAmount = round2(rec.totalAmount + (Number(p.amount) || 0));
    rec.unit = p.unit; // latest purchase's unit is the display unit
  }
  for (const pr of db.productions) {
    if (excludeProductionId && pr.id === excludeProductionId) continue;
    for (const u of pr.usage || []) {
      const rec = map[u.item] || (map[u.item] = { item: u.item, unit: '', purchasedQty: 0, totalAmount: 0, usedQty: 0 });
      rec.usedQty = roundQty(rec.usedQty + (Number(u.qty) || 0));
    }
  }
  for (const rec of Object.values(map)) {
    rec.avgRate = rec.purchasedQty ? rec.totalAmount / rec.purchasedQty : 0; // unrounded, internal
    rec.balance = roundQty(rec.purchasedQty - rec.usedQty);
  }
  return map;
}
function rawStockList() {
  return Object.values(rawStockMap(null))
    .map(rec => Object.assign({}, rec, { avgRate: round2(rec.avgRate), totalAmount: round2(rec.totalAmount) }))
    .sort((a, b) => a.item.localeCompare(b.item, 'bn'));
}
// Finished-goods stats per size (all time): produced qty, production value
// (qty × the producing batch's stored unit cost), weighted-average unit
// cost, sold qty and current stock in pieces.
function finishedStats() {
  const stats = {};
  for (const k of SIZE_KEYS) stats[k] = { produced: 0, value: 0, sold: 0 };
  for (const pr of db.productions) {
    for (const k of SIZE_KEYS) {
      const q = Number(pr.counts[k]) || 0;
      if (!q) continue;
      const uc = pr.sizeCosts && pr.sizeCosts[k] != null ? Number(pr.sizeCosts[k]) : 0;
      stats[k].produced += q;
      stats[k].value += q * uc;
    }
  }
  for (const s of db.sales) if (stats[s.size]) stats[s.size].sold += Number(s.qty) || 0;
  for (const k of SIZE_KEYS) {
    const st = stats[k];
    st.avgUnitCostRaw = st.produced ? st.value / st.produced : 0;
    st.avgUnitCost = round2(st.avgUnitCostRaw);
    st.stock = st.produced - st.sold;
    st.value = round2(st.value);
  }
  return stats;
}
function finishedStock(excludeSaleId) {
  const st = finishedStats();
  const out = {};
  for (const k of SIZE_KEYS) out[k] = st[k].stock;
  if (excludeSaleId) {
    const s = db.sales.find(x => x.id === excludeSaleId);
    if (s && out[s.size] !== undefined) out[s.size] += Number(s.qty) || 0;
  }
  return out;
}
function sumSales(list) {
  return { amount: round2(list.reduce((s, x) => s + x.total, 0)), pieces: list.reduce((s, x) => s + x.qty, 0) };
}
// One month's full picture. Profit is costing-based: sales − COGS (sold qty
// × weighted-average unit cost) − other expenses. Purchases are cash out
// (they build stock), shown separately and in the cash line.
function monthFigures(month) {
  const sales = db.sales.filter(x => x.date.startsWith(month));
  const purchases = db.purchases.filter(x => x.date.startsWith(month));
  const expenses = db.expenses.filter(x => x.date.startsWith(month));
  const s = sumSales(sales);
  const purchaseTotal = round2(purchases.reduce((t, x) => t + x.amount, 0));
  const expenseTotal = round2(expenses.reduce((t, x) => t + x.amount, 0));
  const fin = finishedStats();
  let cogs = 0;
  for (const k of SIZE_KEYS) {
    const soldQty = sales.filter(x => x.size === k).reduce((t, x) => t + x.qty, 0);
    cogs += soldQty * fin[k].avgUnitCostRaw;
  }
  cogs = round2(cogs);
  const grossProfit = round2(s.amount - cogs);
  const netProfit = round2(grossProfit - expenseTotal);
  return {
    salesAmount: s.amount, salesPieces: s.pieces,
    purchaseTotal, expenseTotal, cogs, grossProfit, netProfit,
    grossProfitPct: pct(grossProfit, cogs),
    netProfitPct: pct(netProfit, cogs + expenseTotal),
    cashBalance: round2(s.amount - purchaseTotal - expenseTotal),
    dueAmount: round2(sales.filter(x => x.payment === 'due').reduce((t, x) => t + x.total, 0))
  };
}
// All-time version of the same picture (item 7: one overall net-profit
// figure for the whole business, in taka and as a percentage of cost).
function allTimeFigures() {
  const fin = finishedStats();
  let cogs = 0;
  for (const k of SIZE_KEYS) cogs += fin[k].sold * fin[k].avgUnitCostRaw;
  cogs = round2(cogs);
  const salesAmount = round2(db.sales.reduce((s, x) => s + x.total, 0));
  const salesPieces = db.sales.reduce((s, x) => s + x.qty, 0);
  const purchaseTotal = round2(db.purchases.reduce((s, x) => s + x.amount, 0));
  const expenseTotal = round2(db.expenses.reduce((s, x) => s + x.amount, 0));
  const grossProfit = round2(salesAmount - cogs);
  const netProfit = round2(grossProfit - expenseTotal);
  return {
    salesAmount, salesPieces, purchaseTotal, expenseTotal, cogs,
    grossProfit, netProfit,
    grossProfitPct: pct(grossProfit, cogs),
    netProfitPct: pct(netProfit, cogs + expenseTotal),
    cashBalance: round2(salesAmount - purchaseTotal - expenseTotal)
  };
}

// ---------- minimal SMTP sender (Gmail, implicit TLS port 465 or STARTTLS 587) ----------
function smtpSend({ host, port, user, pass, from, to, subject, text }) {
  return new Promise((resolve, reject) => {
    const secure = Number(port) === 465;
    const { connect } = require('node:net');
    let sock, buf = '', stage = 0;
    const lines = [];
    function write(s) { sock.write(s + '\r\n'); }
    function upgrade() {
      sock.removeAllListeners('data');
      sock = tls.connect({ socket: sock, servername: host }, () => {
        sock.on('data', onData);
        stage = 1; // after STARTTLS, server sends nothing; we send EHLO again
        write(`EHLO localhost`);
      });
      sock.on('error', reject);
    }
    function onData(d) {
      buf += d.toString();
      let idx;
      while ((idx = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, idx); buf = buf.slice(idx + 2);
        lines.push(line);
        if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) handle(line);
      }
    }
    function handle(line) {
      const code = line.slice(0, 3);
      try {
        if (stage === 0) { // greeting
          if (code !== '220') throw new Error('SMTP greeting: ' + line);
          write(`EHLO localhost`);
          stage = secure ? 2 : 1;
        } else if (stage === 1) { // EHLO done (plain) -> STARTTLS, or post-TLS EHLO done -> auth
          if (!secure && lines.join('\n').includes('STARTTLS') && !handle.tlsDone) {
            handle.tlsDone = true; write('STARTTLS'); stage = 99;
          } else { write('AUTH LOGIN'); stage = 3; }
        } else if (stage === 99) {
          if (code !== '220') throw new Error('STARTTLS: ' + line);
          lines.length = 0; upgrade();
        } else if (stage === 3) { write(Buffer.from(user).toString('base64')); stage = 4; }
        else if (stage === 4) { write(Buffer.from(pass).toString('base64')); stage = 5; }
        else if (stage === 5) {
          if (code !== '235') throw new Error('SMTP auth failed: ' + line);
          write(`MAIL FROM:<${from}>`); stage = 6;
        } else if (stage === 6) { write(`RCPT TO:<${to}>`); stage = 7; }
        else if (stage === 7) { write('DATA'); stage = 8; }
        else if (stage === 8) {
          const msg = `From: ${from}\r\nTo: ${to}\r\nSubject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${text}\r\n.`;
          write(msg); stage = 9;
        } else if (stage === 9) { write('QUIT'); sock.end(); resolve(true); }
      } catch (e) { try { sock.destroy(); } catch {} reject(e); }
    }
    sock = connect(Number(port), host, () => {});
    sock.on('data', onData);
    sock.on('error', reject);
    setTimeout(() => reject(new Error('SMTP timeout')), 20000);
  });
}
function smtpConfigured() {
  return !!(ENV.SMTP_HOST && ENV.SMTP_USER && ENV.SMTP_PASS);
}
async function sendResetEmail(to, code) {
  await smtpSend({
    host: ENV.SMTP_HOST, port: ENV.SMTP_PORT || 465,
    user: ENV.SMTP_USER, pass: ENV.SMTP_PASS,
    from: ENV.SMTP_FROM || ENV.SMTP_USER, to,
    subject: 'শক্তির বাজার হিসাব — পাসওয়ার্ড রিকভারি কোড',
    text: `আপনার পাসওয়ার্ড রিকভারি কোড: ${code}\nকোডটি ১০ মিনিট বৈধ থাকবে। আপনি এই কোড না চেয়ে থাকলে বার্তাটি উপেক্ষা করুন।`
  });
}

// ---------- entry builders / validation ----------
function buildPurchase(body, existing) {
  const item = String(body.item || '').trim();
  const qty = Number(body.qty);
  const amount = round2(body.amount);
  if (!validDate(body.date)) return { error: 'তারিখ ঠিকমতো দিন।' };
  if (!item) return { error: 'আইটেমের নাম দিন।' };
  if (!(qty > 0)) return { error: 'পরিমাণ দিন।' };
  if (!(amount > 0)) return { error: 'মোট দাম দিন।' };
  return {
    entry: Object.assign(existing || { id: id(), createdAt: Date.now() }, {
      date: body.date, item, qty, unit: String(body.unit || 'কেজি'),
      amount, note: String(body.note || '')
    })
  };
}
function buildProduction(body, existing) {
  if (!validDate(body.date)) return { error: 'তারিখ ঠিকমতো দিন।' };
  const counts = {};
  let totalPacks = 0, totalWeight = 0;
  for (const k of SIZE_KEYS) {
    const v = Math.floor(Number(body.counts && body.counts[k]) || 0);
    if (v < 0) return { error: 'পিস সংখ্যা ঋণাত্মক হতে পারে না।' };
    counts[k] = v; totalPacks += v; totalWeight += v * SIZES[k].price;
  }
  if (totalPacks <= 0) return { error: 'অন্তত এক সাইজে কিছু পিস বানানোর সংখ্যা দিন।' };
  // উপকরণ ব্যবহার (optional lines): each line is valued at the item's
  // average purchase rate; insufficient stock warns but never blocks.
  const stock = rawStockMap(existing ? existing.id : null);
  const usage = [];
  const usageWarnings = [];
  let materialCost = 0;
  for (const line of Array.isArray(body.usage) ? body.usage : []) {
    const item = String(line && line.item || '').trim();
    const qty = Number(line && line.qty);
    if (!item || !(qty > 0)) continue;
    const rec = stock[item];
    const rate = rec ? rec.avgRate : 0;
    materialCost += qty * rate;
    if (!rec || qty > rec.balance) usageWarnings.push(item);
    usage.push({ item, qty });
  }
  materialCost = round2(materialCost);
  // Split the batch cost across sizes in proportion to selling price
  // (২০:৩০:৯৯): unitCost_k = materialCost × price_k ÷ Σ(counts × price).
  const sizeCosts = {};
  for (const k of SIZE_KEYS) {
    sizeCosts[k] = counts[k] > 0 ? round2(materialCost * SIZES[k].price / totalWeight) : null;
  }
  return {
    entry: Object.assign(existing || { id: id(), createdAt: Date.now() }, {
      date: body.date, usage, counts, materialCost, sizeCosts, note: String(body.note || '')
    }),
    extra: { usageWarnings }
  };
}
function buildSale(body, existing) {
  if (!validDate(body.date)) return { error: 'তারিখ ঠিকমতো দিন।' };
  if (!SIZE_KEYS.includes(body.size)) return { error: 'সাইজ বেছে নিন।' };
  const qty = Math.floor(Number(body.qty) || 0);
  const price = round2(body.price);
  if (!(qty > 0)) return { error: 'পিস সংখ্যা দিন।' };
  if (!(price >= 0)) return { error: 'প্রতি পিসের দাম দিন।' };
  // Warn (but allow) when the sale would push finished stock below zero.
  const stockBefore = finishedStock(existing ? existing.id : null);
  const stockWarning = qty > stockBefore[body.size];
  const entry = Object.assign(existing || { id: id(), createdAt: Date.now() }, {
    date: body.date, size: body.size, qty, price, total: round2(qty * price),
    payment: body.payment === 'due' ? 'due' : 'cash',
    buyer: String(body.buyer || '')
  });
  return { entry, extra: { stockWarning, stockAfter: stockBefore[body.size] - qty } };
}
// ---------- কাস্টমার অর্ডার (order book) ----------
// An order is one customer buying one or more SKUs: each pack size is its
// own SKU (২০/-/৩০/-/৯৯/-), stored as line items [{size,qty,price,lineTotal}].
// total = Σ line totals, always computed here. paid tracks how much of the
// total has been received (নগদ = full, বাকি = 0, আংশিক = in between); later
// বাকি payments are appended to the order's payments log via /payments.
function orderDue(o) { return round2((Number(o.total) || 0) - (Number(o.paid) || 0)); }
function orderPayState(o) {
  const paid = Number(o.paid) || 0, total = Number(o.total) || 0;
  return paid >= total ? 'cash' : paid > 0 ? 'partial' : 'due';
}
function orderView(o) { return Object.assign({}, o, { due: orderDue(o), payment: orderPayState(o) }); }
function orderItemsText(o) {
  return (o.items || []).map(it => `${SIZES[it.size] ? SIZES[it.size].label : it.size} ×${it.qty}`).join(', ');
}
function buildOrder(body, existing) {
  if (!validDate(body.date)) return { error: 'তারিখ ঠিকমতো দিন।' };
  const name = String(body.name || '').trim();
  if (!name) return { error: 'কাস্টমারের নাম দিন।' };
  const phoneDigits = String(body.phone || '').replace(/\D/g, '');
  if (phoneDigits.length < 10) return { error: 'সঠিক মোবাইল নম্বর দিন।' };
  // Line items: body.items is the normal shape; a lone body.size/qty is
  // accepted too and becomes a single line.
  let rawItems = Array.isArray(body.items) ? body.items : [];
  if (!rawItems.length && body.size) rawItems = [{ size: body.size, qty: body.qty, price: body.price }];
  const bySize = {};
  for (const line of rawItems) {
    if (!line || !SIZE_KEYS.includes(line.size)) return { error: 'প্যাক বেছে নিন।' };
    const qty = Math.floor(Number(line.qty) || 0);
    if (qty < 0) return { error: 'পিস সংখ্যা ঋণাত্মক হতে পারে না।' };
    if (!qty) continue;
    let price = (line.price == null || line.price === '') ? SIZES[line.size].price : round2(line.price);
    if (!(price >= 0)) return { error: 'প্রতি পিসের দাম দিন।' };
    if (bySize[line.size]) { bySize[line.size].qty += qty; bySize[line.size].price = price; }
    else bySize[line.size] = { size: line.size, qty, price };
  }
  const items = SIZE_KEYS.filter(k => bySize[k]).map(k => {
    const it = bySize[k];
    return { size: k, qty: it.qty, price: it.price, lineTotal: round2(it.qty * it.price) };
  });
  if (!items.length) return { error: 'অন্তত একটা প্যাকে কত পিস অর্ডার, তা দিন।' };
  const total = round2(items.reduce((s, it) => s + it.lineTotal, 0));
  let paid;
  if (body.paid != null && body.paid !== '' && !isNaN(Number(body.paid))) paid = round2(body.paid);
  else if (body.payment === 'cash') paid = total;
  else if (body.payment === 'partial') return { error: 'আংশিক টাকার পরিমাণ দিন।' };
  else paid = existing ? Math.min(Number(existing.paid) || 0, total) : 0;
  paid = Math.max(0, Math.min(paid, total));
  const status = ['pending', 'delivered'].includes(body.status) ? body.status : (existing ? existing.status : 'pending');
  return {
    entry: Object.assign(existing || { id: id(), createdAt: Date.now(), payments: [] }, {
      date: body.date, name, phone: String(body.phone).trim(), address: String(body.address || '').trim(),
      items, total, paid, status
    })
  };
}
// Keep the customer book current: one record per mobile number, refreshed
// with the name/address from the latest order saved for that number.
function upsertCustomer(order) {
  const key = String(order.phone || '').replace(/\D/g, '');
  if (!key) return;
  let c = db.customers.find(x => x.phoneKey === key);
  if (!c) {
    c = { id: id(), phoneKey: key, createdAt: Date.now() };
    db.customers.push(c);
  }
  c.name = order.name;
  c.phone = order.phone;
  if (order.address) c.address = order.address;
  if (c.address === undefined) c.address = '';
  c.updatedAt = Date.now();
}
const ordersModule = {
  list(res, url) {
    let list = db.orders.slice();
    const month = url.searchParams.get('month');
    if (month) {
      if (!validMonth(month)) return err(res, 400, 'মাস ঠিকমতো দিন (YYYY-MM)।');
      list = list.filter(x => x.date.startsWith(month));
    }
    list.sort((a, b) => (b.date.localeCompare(a.date)) || (b.createdAt - a.createdAt));
    return send(res, 200, { ok: true, entries: list.map(orderView) });
  },
  create(res, body) {
    const r = buildOrder(body, null);
    if (r.error) return err(res, 400, r.error);
    const clientId = bodyClientId(body);
    const dup = findDuplicate('orders', r.entry, clientId);
    if (dup) return send(res, 200, { ok: true, entry: orderView(dup), duplicate: true });
    if (clientId) r.entry.clientId = clientId;
    db.orders.push(r.entry);
    upsertCustomer(r.entry);
    saveDb();
    return send(res, 200, { ok: true, entry: orderView(r.entry) });
  },
  update(res, entryId, body) {
    const existing = db.orders.find(x => x.id === entryId);
    if (!existing) return err(res, 404, 'অর্ডার পাওয়া যায়নি।');
    const r = buildOrder(body, existing);
    if (r.error) return err(res, 400, r.error);
    upsertCustomer(r.entry);
    saveDb();
    return send(res, 200, { ok: true, entry: orderView(r.entry) });
  },
  remove(res, entryId) {
    const before = db.orders.length;
    db.orders = db.orders.filter(x => x.id !== entryId);
    if (db.orders.length === before) return err(res, 404, 'অর্ডার পাওয়া যায়নি।');
    saveDb();
    return send(res, 200, { ok: true });
  },
  // Record a later payment against a বাকি/আংশিক order; never overpays.
  pay(res, entryId, body) {
    const o = db.orders.find(x => x.id === entryId);
    if (!o) return err(res, 404, 'অর্ডার পাওয়া যায়নি।');
    const clientId = bodyClientId(body);
    if (clientId && Array.isArray(o.payments) && o.payments.some(p => p.clientId === clientId))
      return send(res, 200, { ok: true, entry: orderView(o), duplicate: true });
    const amount = round2(body.amount);
    if (!(amount > 0)) return err(res, 400, 'টাকার পরিমাণ দিন।');
    const due = orderDue(o);
    if (due <= 0) return err(res, 400, 'এই অর্ডারে কোনো বাকি নেই।');
    if (amount > due) return err(res, 400, `বাকি আছে মাত্র ${due} টাকা — তার বেশি নেওয়া যাবে না।`);
    o.paid = round2(o.paid + amount);
    if (!Array.isArray(o.payments)) o.payments = [];
    const payment = { amount, date: validDate(body.date) ? body.date : o.date, at: Date.now() };
    if (clientId) payment.clientId = clientId;
    o.payments.push(payment);
    saveDb();
    return send(res, 200, { ok: true, entry: orderView(o) });
  }
};
function buildExpense(body, existing) {
  const amount = round2(body.amount);
  if (!validDate(body.date)) return { error: 'তারিখ ঠিকমতো দিন।' };
  if (!String(body.category || '').trim()) return { error: 'খরচের খাত বেছে নিন।' };
  if (!String(body.description || '').trim()) return { error: 'নোট লিখুন — কোন খাতে খরচ হয়েছে।' };
  if (!(amount > 0)) return { error: 'টাকার পরিমাণ দিন।' };
  return {
    entry: Object.assign(existing || { id: id(), createdAt: Date.now() }, {
      date: body.date, category: String(body.category).trim(),
      description: String(body.description).trim(), amount
    })
  };
}
// ---------- duplicate-submit guard (ডাবল এন্ট্রি প্রতিরোধ) ----------
// One save must never create two rows. Two layers:
//  1. The client sends a per-form `clientId` with every create; if an entry
//     already carries that clientId, the create returns the existing entry
//     instead of inserting a copy. This makes double-taps, button retries
//     and network re-sends of the SAME form harmless, while a genuinely new
//     entry always arrives with a fresh clientId and is never blocked.
//  2. For older clients that send no clientId, an identical payload created
//     within the last few seconds is treated as the same save.
const DUP_WINDOW_MS = 15000;
function entryFingerprint(collection, e) {
  if (collection === 'purchases') return JSON.stringify([e.date, e.item, e.qty, e.unit, e.amount, e.note || '']);
  if (collection === 'productions') return JSON.stringify([e.date, e.counts, e.usage, e.note || '']);
  if (collection === 'sales') return JSON.stringify([e.date, e.size, e.qty, e.price, e.payment, e.buyer || '']);
  if (collection === 'expenses') return JSON.stringify([e.date, e.category, e.description, e.amount]);
  if (collection === 'orders') return JSON.stringify([e.date, e.name, e.phone, e.items, e.total, e.paid]);
  return null;
}
function bodyClientId(body) {
  return (body && typeof body.clientId === 'string' && body.clientId) ? body.clientId : null;
}
function findDuplicate(collection, entry, clientId) {
  const list = db[collection];
  if (clientId) return list.find(x => x.clientId === clientId) || null;
  const fp = entryFingerprint(collection, entry);
  if (fp == null) return null;
  const now = Date.now();
  return list.find(x => (now - (x.createdAt || 0)) < DUP_WINDOW_MS && entryFingerprint(collection, x) === fp) || null;
}

// Generic CRUD for one entry collection (owner-only; auth checked by caller).
function crud(collection, build) {
  return {
    list(res, url) {
      let list = db[collection].slice();
      const month = url.searchParams.get('month');
      if (month) {
        if (!validMonth(month)) return err(res, 400, 'মাস ঠিকমতো দিন (YYYY-MM)।');
        list = list.filter(x => x.date.startsWith(month));
      }
      list.sort((a, b) => (b.date.localeCompare(a.date)) || (b.createdAt - a.createdAt));
      return send(res, 200, { ok: true, entries: list });
    },
    create(res, body) {
      const r = build(body, null);
      if (r.error) return err(res, 400, r.error);
      const clientId = bodyClientId(body);
      const dup = findDuplicate(collection, r.entry, clientId);
      if (dup) return send(res, 200, Object.assign({ ok: true, entry: dup, duplicate: true }, r.extra || {}));
      if (clientId) r.entry.clientId = clientId;
      db[collection].push(r.entry);
      saveDb();
      return send(res, 200, Object.assign({ ok: true, entry: r.entry }, r.extra || {}));
    },
    update(res, entryId, body) {
      const existing = db[collection].find(x => x.id === entryId);
      if (!existing) return err(res, 404, 'এন্ট্রি পাওয়া যায়নি।');
      const r = build(body, existing);
      if (r.error) return err(res, 400, r.error);
      saveDb();
      return send(res, 200, Object.assign({ ok: true, entry: r.entry }, r.extra || {}));
    },
    remove(res, entryId) {
      const before = db[collection].length;
      db[collection] = db[collection].filter(x => x.id !== entryId);
      if (db[collection].length === before) return err(res, 404, 'এন্ট্রি পাওয়া যায়নি।');
      saveDb();
      return send(res, 200, { ok: true });
    }
  };
}
const MODULES = {
  purchases: crud('purchases', buildPurchase),
  productions: crud('productions', buildProduction),
  sales: crud('sales', buildSale),
  expenses: crud('expenses', buildExpense),
  orders: ordersModule
};

// ---------- Excel (.xlsx) export ----------
// A real multi-sheet workbook built with Node built-ins only: an .xlsx is a
// ZIP of XML parts, and zlib deflates them. Strings are written as inline
// strings (no sharedStrings part needed); numbers as plain numeric cells.
// A cell is a raw value (string | number | null) or { v, b: 1 } for bold.
const xmlEsc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = n => { let s = ''; for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
function sheetXml(sheet) {
  const cols = (sheet.widths || []).map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const rowsXml = sheet.rows.map((row, ri) => {
    const cells = row.map((cell, ci) => {
      if (cell == null || cell === '') return '';
      const spec = typeof cell === 'object' ? cell : { v: cell };
      const ref = colName(ci) + (ri + 1);
      const style = spec.b ? ' s="1"' : '';
      if (typeof spec.v === 'number') return `<c r="${ref}"${style}><v>${spec.v}</v></c>`;
      return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(spec.v)}</t></is></c>`;
    }).join('');
    return `<row r="${ri + 1}">${cells}</row>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${rowsXml}</sheetData></worksheet>`;
}
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c; }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function zipBuffer(parts) {
  const chunks = [], central = [];
  let offset = 0;
  for (const part of parts) {
    const name = Buffer.from(part.name, 'utf8');
    const raw = Buffer.isBuffer(part.data) ? part.data : Buffer.from(part.data, 'utf8');
    const comp = zlib.deflateRawSync(raw);
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    chunks.push(local, name, comp);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(comp.length, 20); cen.writeUInt32LE(raw.length, 24);
    cen.writeUInt16LE(name.length, 28); cen.writeUInt32LE(offset, 42);
    central.push(cen, name);
    offset += local.length + name.length + comp.length;
  }
  const centralSize = central.reduce((s, b) => s + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(parts.length, 8); end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, ...central, end]);
}
function buildXlsx(sheets) {
  const sheetOverrides = sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');
  const sheetRels = sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('');
  const sheetTags = sheets.map((s, i) => `<sheet name="${xmlEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('');
  const parts = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheetOverrides}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetTags}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheetRels}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>` },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) }))
  ];
  return zipBuffer(parts);
}
// Assemble the whole ledger into workbook sheets, through the same derived
// figures the dashboard/report endpoints use (identical for PG + JSON).
function exportSheets(today) {
  const byDate = (a, b) => (a.date.localeCompare(b.date)) || (a.createdAt - b.createdAt);
  const boldRow = cells => cells.map(v => ({ v, b: 1 }));
  const fin = finishedStats();
  // all-time totals (same definitions as monthFigures, without the month)
  const salesAmount = round2(db.sales.reduce((s, x) => s + x.total, 0));
  const salesPieces = db.sales.reduce((s, x) => s + x.qty, 0);
  const purchaseTotal = round2(db.purchases.reduce((s, x) => s + x.amount, 0));
  const expenseTotal = round2(db.expenses.reduce((s, x) => s + x.amount, 0));
  let cogs = 0;
  for (const k of SIZE_KEYS) cogs += fin[k].sold * fin[k].avgUnitCostRaw;
  cogs = round2(cogs);
  const grossProfit = round2(salesAmount - cogs);
  const netProfit = round2(grossProfit - expenseTotal);
  const summaryRows = [
    [{ v: 'শক্তির বাজার — হিসাব সারাংশ', b: 1 }],
    ['তৈরির তারিখ', today],
    [],
    boldRow(['সার্বিক হিসাব (সব সময়)']),
    ['মোট কেনা (৳)', purchaseTotal],
    ['মোট বিক্রি (৳)', salesAmount],
    ['মোট বিক্রি (পিস)', salesPieces],
    ['বিক্রিত প্যাকের কস্টিং (৳)', cogs],
    ['মোট লাভ, কস্টিং বাদে (৳)', grossProfit],
    ['মোট অন্যান্য খরচ (৳)', expenseTotal],
    ['নিট লাভ (৳)', netProfit],
    ['লাভের হার — কস্টিং বাদে (%)', pct(grossProfit, cogs)],
    ['নিট লাভের হার (%)', pct(netProfit, cogs + expenseTotal)],
    ['ক্যাশ ব্যালান্স — বিক্রি − কেনা − খরচ (৳)', round2(salesAmount - purchaseTotal - expenseTotal)],
    ['বাকি পড়ে আছে (৳)', round2(db.sales.filter(x => x.payment === 'due').reduce((s, x) => s + x.total, 0))],
    ['অর্ডারে বাকি পড়ে আছে (৳)', round2(db.orders.reduce((s, o) => s + orderDue(o), 0))],
    [],
    boldRow(['প্যাক অনুযায়ী হিসাব ও বর্তমান স্টক']),
    boldRow(['প্যাক', 'দাম (৳/পিস)', 'মোট প্রোডাকশন (পিস)', 'মোট বিক্রি (পিস)', 'বর্তমান স্টক (পিস)', 'গড় কস্টিং (৳/পিস)', 'মোট বিক্রির টাকা (৳)', 'এই প্যাকের লাভ (৳)', 'লাভের হার (%)'])
  ];
  for (const k of SIZE_KEYS) {
    const soldAmount = round2(db.sales.filter(x => x.size === k).reduce((s, x) => s + x.total, 0));
    const packCogs = round2(fin[k].sold * fin[k].avgUnitCostRaw);
    const packProfit = round2(soldAmount - packCogs);
    summaryRows.push([SIZES[k].label, SIZES[k].price, fin[k].produced, fin[k].sold, fin[k].stock, fin[k].avgUnitCost, soldAmount, packProfit, pct(packProfit, packCogs)]);
  }
  summaryRows.push([], boldRow(['কাঁচামাল ও প্যাকেজিং স্টক']), boldRow(['আইটেম', 'মোট কেনা', 'প্রোডাকশনে ব্যবহৃত', 'বর্তমান স্টক', 'একক', 'গড় দর (৳)', 'মোট কেনার টাকা (৳)']));
  for (const r of rawStockList()) summaryRows.push([r.item, r.purchasedQty, roundQty(r.purchasedQty - r.balance), r.balance, r.unit, r.avgRate, r.totalAmount]);

  const rawMap = rawStockMap(null);
  const usageText = pr => (pr.usage || []).map(u => {
    const unit = rawMap[u.item] && rawMap[u.item].unit ? ' ' + rawMap[u.item].unit : '';
    return `${u.item} ${u.qty}${unit}`;
  }).join(', ');
  const table = (headers, list, rowFn) => [boldRow(headers), ...list.slice().sort(byDate).map(rowFn)];
  return [
    { name: 'সারাংশ', widths: [42, 14, 18, 16, 18, 18, 20, 18], rows: summaryRows },
    { name: 'কেনা', widths: [13, 22, 11, 9, 14, 30], rows: table(
      ['তারিখ', 'আইটেম', 'পরিমাণ', 'একক', 'মোট দাম (৳)', 'নোট'],
      db.purchases, p => [p.date, p.item, p.qty, p.unit, p.amount, p.note || '']) },
    { name: 'প্রোডাকশন', widths: [13, 36, 12, 12, 14, 11, 15, 30], rows: table(
      ['তারিখ', 'উপকরণ ব্যবহার', 'ছোট কাপ (পিস)', 'বড় কাপ (পিস)', '১০০ গ্রাম জার (পিস)', 'মোট পিস', 'উপকরণ খরচ (৳)', 'নোট'],
      db.productions, pr => [pr.date, usageText(pr), pr.counts.small || 0, pr.counts.large || 0, pr.counts.jar || 0,
        SIZE_KEYS.reduce((s, k) => s + (pr.counts[k] || 0), 0), pr.materialCost, pr.note || '']) },
    { name: 'বিক্রি', widths: [13, 16, 12, 15, 13, 9, 22], rows: table(
      ['তারিখ', 'সাইজ', 'পরিমাণ (পিস)', 'প্রতি পিস দাম (৳)', 'মোট (৳)', 'টাকা', 'ক্রেতা'],
      db.sales, s => [s.date, SIZES[s.size] ? SIZES[s.size].label : s.size, s.qty, s.price, s.total, s.payment === 'due' ? 'বাকি' : 'নগদ', s.buyer || '']) },
    { name: 'অর্ডার', widths: [13, 22, 15, 32, 38, 11, 12, 12, 12, 11, 15], rows: table(
      ['তারিখ', 'কাস্টমারের নাম', 'মোবাইল নম্বর', 'ঠিকানা', 'প্যাক ও পরিমাণ', 'মোট পিস', 'মোট (৳)', 'পরিশোধ (৳)', 'বাকি (৳)', 'টাকা', 'ডেলিভারি'],
      db.orders, o => [o.date, o.name, o.phone, o.address || '', orderItemsText(o),
        (o.items || []).reduce((s, it) => s + it.qty, 0), o.total, o.paid, orderDue(o),
        orderPayState(o) === 'cash' ? 'নগদ' : orderPayState(o) === 'partial' ? 'আংশিক' : 'বাকি',
        o.status === 'delivered' ? 'ডেলিভারি হয়েছে' : 'ডেলিভারি বাকি']) },
    { name: 'খরচ', widths: [13, 16, 34, 13], rows: table(
      ['তারিখ', 'খাত', 'নোট (কোন খাতে খরচ হয়েছে)', 'টাকা (৳)'],
      db.expenses, e => [e.date, e.category, e.description || '', e.amount]) }
  ];
}

// ---------- API ----------
async function api(req, res, url) {
  const p = url.pathname;
  const method = req.method;
  const body = (method === 'POST' || method === 'PUT') ? await readBody(req) : {};
  const sess = currentSession(req);
  const needAuth = () => { if (!sess) { err(res, 401, 'লগইন সেশন শেষ হয়ে গেছে। আবার লগইন করুন।'); return true; } return false; };

  // ----- auth (single owner; first account is created on first run) -----
  if (p === '/api/auth/state' && method === 'GET') {
    return send(res, 200, { ok: true, hasAccount: db.accounts.length > 0, user: sess ? publicAccount(sess.account) : null, smtpConfigured: smtpConfigured(), sizes: SIZES });
  }
  if (p === '/api/auth/register' && method === 'POST') {
    if (db.accounts.length > 0) return err(res, 403, 'মালিকের অ্যাকাউন্ট তৈরি হয়ে গেছে।');
    const { identifier, kind } = normalizeIdentifier(body.identifier);
    if (!body.name || !identifier || !body.password || String(body.password).length < 6)
      return err(res, 400, 'নাম, মোবাইল/Gmail এবং কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।');
    const a = Object.assign({ id: id(), name: String(body.name).trim(), identifier, kind, isActive: true, createdAt: Date.now() }, newAccountPassword(body.password));
    db.accounts.push(a);
    const token = startSession(a);
    saveDb();
    return send(res, 200, { ok: true, user: publicAccount(a) }, sessionCookie(token));
  }
  if (p === '/api/auth/login' && method === 'POST') {
    const { identifier } = normalizeIdentifier(body.identifier);
    const a = db.accounts.find(x => x.identifier === identifier);
    if (!a || !checkPassword(a, body.password || '')) return err(res, 401, 'মোবাইল/Gmail বা পাসওয়ার্ড মেলেনি।');
    if (!a.isActive) return err(res, 403, 'এই অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে।');
    const token = startSession(a);
    saveDb();
    return send(res, 200, { ok: true, user: publicAccount(a) }, sessionCookie(token));
  }
  if (p === '/api/auth/logout' && method === 'POST') {
    if (sess) db.sessions = db.sessions.filter(s => s.token !== sess.token);
    saveDb();
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax' });
  }
  if (p === '/api/auth/request-reset' && method === 'POST') {
    const { identifier, kind } = normalizeIdentifier(body.identifier);
    const a = db.accounts.find(x => x.identifier === identifier);
    if (!a) return send(res, 200, { ok: true, status: 'not_found' });
    if (kind === 'mobile') return send(res, 200, { ok: true, status: 'sms_unavailable' });
    if (!smtpConfigured()) return send(res, 200, { ok: true, status: 'smtp_not_configured' });
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    db.resets = db.resets.filter(r => r.accountId !== a.id);
    db.resets.push({ id: id(), accountId: a.id, codeHash: sha256(code), expiresAt: Date.now() + 10 * 60 * 1000, attempts: 0 });
    saveDb();
    try { await sendResetEmail(a.identifier, code); }
    catch (e) { return send(res, 200, { ok: true, status: 'send_failed' }); }
    return send(res, 200, { ok: true, status: 'sent' });
  }
  if (p === '/api/auth/reset' && method === 'POST') {
    const { identifier } = normalizeIdentifier(body.identifier);
    const a = db.accounts.find(x => x.identifier === identifier);
    const r = a && db.resets.find(x => x.accountId === a.id);
    if (!a || !r) return err(res, 400, 'আগে রিকভারি কোড চান।');
    if (r.expiresAt < Date.now()) { db.resets = db.resets.filter(x => x.id !== r.id); saveDb(); return err(res, 400, 'কোডের মেয়াদ শেষ হয়ে গেছে। আবার কোড চান।'); }
    if (r.attempts >= 5) return err(res, 400, 'বেশি বার ভুল কোড দেওয়া হয়েছে। আবার কোড চান।');
    if (sha256(String(body.code || '').trim()) !== r.codeHash) {
      r.attempts++; saveDb(); return err(res, 400, 'কোড মেলেনি। আবার চেষ্টা করুন।');
    }
    if (!body.newPassword || String(body.newPassword).length < 6) return err(res, 400, 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
    Object.assign(a, newAccountPassword(body.newPassword));
    db.resets = db.resets.filter(x => x.accountId !== a.id);
    db.sessions = db.sessions.filter(s => s.accountId !== a.id);
    const token = startSession(a);
    saveDb();
    return send(res, 200, { ok: true, user: publicAccount(a) }, sessionCookie(token));
  }
  if (p === '/api/auth/change-password' && method === 'POST') {
    if (needAuth()) return;
    const a = sess.account;
    if (!checkPassword(a, body.currentPassword || '')) return err(res, 400, 'বর্তমান পাসওয়ার্ড মেলেনি।');
    if (!body.newPassword || String(body.newPassword).length < 6) return err(res, 400, 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
    Object.assign(a, newAccountPassword(body.newPassword));
    db.sessions = db.sessions.filter(s => s.accountId !== a.id || s.token === sess.token);
    saveDb();
    return send(res, 200, { ok: true });
  }

  // everything below needs login
  if (needAuth()) return;

  // ----- entry modules -----
  // Later বাকি payment against one order (before the generic matcher).
  const pm = p.match(/^\/api\/orders\/([^/]+)\/payments$/);
  if (pm && method === 'POST') return ordersModule.pay(res, pm[1], body);
  const mm = p.match(/^\/api\/(purchases|productions|sales|expenses|orders)(?:\/([^/]+))?$/);
  if (mm) {
    const mod = MODULES[mm[1]];
    if (!mm[2] && method === 'GET') return mod.list(res, url);
    if (!mm[2] && method === 'POST') return mod.create(res, body);
    if (mm[2] && method === 'PUT') return mod.update(res, mm[2], body);
    if (mm[2] && method === 'DELETE') return mod.remove(res, mm[2]);
    return err(res, 404, 'পাওয়া যায়নি।');
  }

  // ----- stock registers (computed) -----
  if (p === '/api/stock' && method === 'GET') {
    const fin = finishedStats();
    const finished = {};
    for (const k of SIZE_KEYS) {
      finished[k] = { label: SIZES[k].label, price: SIZES[k].price, produced: fin[k].produced, sold: fin[k].sold, stock: fin[k].stock, avgUnitCost: fin[k].avgUnitCost };
    }
    return send(res, 200, { ok: true, raw: rawStockList(), finished });
  }

  // ----- কেনা ড্যাশবোর্ড: purchase totals for one month + all time -----
  if (p === '/api/buy-summary' && method === 'GET') {
    const month = url.searchParams.get('month') || '';
    if (!validMonth(month)) return err(res, 400, 'মাস ঠিকমতো দিন (YYYY-MM)।');
    const agg = list => {
      const byItem = {};
      let total = 0;
      for (const x of list) {
        total = round2(total + (Number(x.amount) || 0));
        const rec = byItem[x.item] || (byItem[x.item] = { item: x.item, unit: x.unit, qty: 0, amount: 0, count: 0 });
        rec.qty = roundQty(rec.qty + (Number(x.qty) || 0));
        rec.amount = round2(rec.amount + (Number(x.amount) || 0));
        rec.count += 1;
        rec.unit = x.unit;
      }
      return { total, items: Object.values(byItem).sort((a, b) => b.amount - a.amount) };
    };
    const monthAgg = agg(db.purchases.filter(x => x.date.startsWith(month)));
    const allAgg = agg(db.purchases);
    return send(res, 200, {
      ok: true, month,
      monthTotal: monthAgg.total, monthItems: monthAgg.items,
      allTimeTotal: allAgg.total, allTimeItems: allAgg.items,
      expenseMonthTotal: round2(db.expenses.filter(x => x.date.startsWith(month)).reduce((s, x) => s + x.amount, 0)),
      expenseAllTimeTotal: round2(db.expenses.reduce((s, x) => s + x.amount, 0))
    });
  }

  // ----- customer book (one record per mobile number; totals from orders) -----
  if (p === '/api/customers' && method === 'GET') {
    // The book is DERIVED from the orders: any mobile number with at least
    // one order is a customer, even if its stored record is missing (data
    // written before the customer book existed, or a record lost in a
    // whole-document save race). Stored records only contribute id/name/
    // address freshness; totals always come from the orders themselves.
    const byKey = new Map();
    for (const c of db.customers) {
      byKey.set(c.phoneKey, { id: c.id, name: c.name, phone: c.phone, address: c.address || '' });
    }
    let healed = false;
    const chronological = db.orders.slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    for (const o of chronological) {
      const key = String(o.phone || '').replace(/\D/g, '');
      if (!key) continue;
      let rec = byKey.get(key);
      if (!rec) {
        rec = { id: null, name: o.name, phone: o.phone, address: o.address || '' };
        byKey.set(key, rec);
      } else {
        if (o.name) rec.name = o.name;
        if (o.phone) rec.phone = o.phone;
        if (o.address) rec.address = o.address;
      }
      // Self-heal: write back a stored record for any order that lacks one,
      // so the book stays complete for every other reader of the data.
      if (!db.customers.some(c => c.phoneKey === key)) { upsertCustomer(o); healed = true; }
    }
    if (healed) saveDb();
    const list = [...byKey.entries()].map(([key, rec]) => {
      const os = db.orders.filter(o => String(o.phone || '').replace(/\D/g, '') === key);
      return {
        id: rec.id, name: rec.name, phone: rec.phone, address: rec.address || '',
        orderCount: os.length,
        totalOrdered: round2(os.reduce((s, o) => s + o.total, 0)),
        totalDue: round2(os.reduce((s, o) => s + orderDue(o), 0))
      };
    }).sort((a, b) => (b.totalDue - a.totalDue) || a.name.localeCompare(b.name, 'bn'));
    return send(res, 200, { ok: true, customers: list });
  }

  // ----- dashboard (all figures computed server-side) -----
  if (p === '/api/dashboard' && method === 'GET') {
    const today = url.searchParams.get('today') || '';
    const month = url.searchParams.get('month') || today.slice(0, 7);
    if (!validDate(today) || !validMonth(month)) return err(res, 400, 'তারিখ/মাস ঠিকমতো দিন।');
    const t = sumSales(db.sales.filter(x => x.date === today));
    const fin = finishedStats();
    const finished = {};
    for (const k of SIZE_KEYS) finished[k] = { label: SIZES[k].label, price: SIZES[k].price, stock: fin[k].stock, avgUnitCost: fin[k].avgUnitCost };
    // today's production, per size
    const todayProduction = { small: 0, large: 0, jar: 0, total: 0 };
    for (const p of db.productions) {
      if (p.date !== today) continue;
      for (const k of SIZE_KEYS) { todayProduction[k] += p.counts[k] || 0; todayProduction.total += p.counts[k] || 0; }
    }
    // per-pack all-time figures: stock, production, sales, and that pack's
    // own profit (its sales − its COGS; general খরচ is NOT split per pack)
    const packs = {};
    for (const k of SIZE_KEYS) {
      const soldAmount = round2(db.sales.filter(x => x.size === k).reduce((s, x) => s + x.total, 0));
      const cogs = round2(fin[k].sold * fin[k].avgUnitCostRaw);
      const profit = round2(soldAmount - cogs);
      packs[k] = {
        label: SIZES[k].label, price: SIZES[k].price,
        stock: fin[k].stock, produced: fin[k].produced,
        soldPieces: fin[k].sold, soldAmount, cogs,
        profit, profitPct: pct(profit, cogs),
        // average price actually received per piece (his real selling
        // price to shops, from the recorded sales — not the sticker price)
        avgSalePrice: fin[k].sold ? round2(soldAmount / fin[k].sold) : null,
        avgUnitCost: fin[k].avgUnitCost
      };
    }
    // customer orders: today's count/total, all-time outstanding বাকি,
    // and how many orders still await delivery
    const todayOrders = db.orders.filter(o => o.date === today);
    const ordersInfo = {
      todayCount: todayOrders.length,
      todayTotal: round2(todayOrders.reduce((s, o) => s + o.total, 0)),
      totalDue: round2(db.orders.reduce((s, o) => s + orderDue(o), 0)),
      pendingCount: db.orders.filter(o => o.status !== 'delivered').length
    };
    // recent entries across all five kinds, newest first
    const recent = [
      ...db.purchases.map(e => ({ kind: 'purchase', ...e })),
      ...db.productions.map(e => ({ kind: 'production', ...e })),
      ...db.sales.map(e => ({ kind: 'sale', ...e })),
      ...db.expenses.map(e => ({ kind: 'expense', ...e })),
      ...db.orders.map(e => ({ kind: 'order', ...e }))
    ].sort((a, b) => (b.createdAt - a.createdAt) || b.date.localeCompare(a.date)).slice(0, 30);
    return send(res, 200, {
      ok: true,
      sizes: SIZES,
      today: { date: today, salesAmount: t.amount, salesPieces: t.pieces, production: todayProduction },
      month: Object.assign({ month }, monthFigures(month)),
      allTime: allTimeFigures(),
      finished,
      packs,
      orders: ordersInfo,
      recent,
      raw: rawStockList()
    });
  }

  // ----- daily view: that day's production / sales / closing stock -----
  if (p === '/api/daily' && method === 'GET') {
    const date = url.searchParams.get('date') || '';
    if (!validDate(date)) return err(res, 400, 'তারিখ ঠিকমতো দিন।');
    const bySize = {};
    for (const k of SIZE_KEYS) {
      let producedDay = 0, producedUpTo = 0;
      for (const pr of db.productions) {
        if (pr.date === date) producedDay += pr.counts[k] || 0;
        if (pr.date <= date) producedUpTo += pr.counts[k] || 0;
      }
      let soldDayPieces = 0, soldDayAmount = 0, soldUpTo = 0;
      for (const s of db.sales) {
        if (s.size !== k) continue;
        if (s.date === date) { soldDayPieces += s.qty; soldDayAmount += s.total; }
        if (s.date <= date) soldUpTo += s.qty;
      }
      bySize[k] = {
        label: SIZES[k].label, price: SIZES[k].price,
        produced: producedDay, soldPieces: soldDayPieces,
        soldAmount: round2(soldDayAmount), closingStock: producedUpTo - soldUpTo
      };
    }
    return send(res, 200, { ok: true, date, bySize });
  }

  // ----- monthly report (all figures computed server-side) -----
  if (p === '/api/report' && method === 'GET') {
    const month = url.searchParams.get('month') || '';
    if (!validMonth(month)) return err(res, 400, 'মাস ঠিকমতো দিন (YYYY-MM)।');
    const f = monthFigures(month);
    const sales = db.sales.filter(x => x.date.startsWith(month));
    const fin = finishedStats();
    const bySize = {};
    for (const k of SIZE_KEYS) {
      const list = sales.filter(x => x.size === k);
      const pieces = list.reduce((s, x) => s + x.qty, 0);
      const amount = round2(list.reduce((s, x) => s + x.total, 0));
      const cogs = round2(pieces * fin[k].avgUnitCostRaw);
      const profit = round2(amount - cogs);
      bySize[k] = { label: SIZES[k].label, pieces, amount, cogs, profit, profitPct: pct(profit, cogs) };
    }
    const dayMap = {};
    for (const s of sales) {
      if (!dayMap[s.date]) dayMap[s.date] = { date: s.date, amount: 0, pieces: 0 };
      dayMap[s.date].amount = round2(dayMap[s.date].amount + s.total);
      dayMap[s.date].pieces += s.qty;
    }
    const daily = Object.values(dayMap).sort((a, b) => a.date.localeCompare(b.date));
    return send(res, 200, { ok: true, month, sizes: SIZES, figures: f, bySize, daily });
  }

  // ----- Excel export: the whole ledger as one .xlsx download -----
  if (p === '/api/export.xlsx' && method === 'GET') {
    const d = new Date();
    const today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const buf = buildXlsx(exportSheets(today));
    res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="shakti-bazar-hisab-${today}.xlsx"`,
      'Content-Length': buf.length
    });
    return res.end(buf);
  }

  return err(res, 404, 'পাওয়া যায়নি।');
}
function startSession(account) {
  const token = crypto.randomBytes(32).toString('hex');
  db.sessions = db.sessions.filter(s => s.expiresAt > Date.now());
  db.sessions.push({ token, accountId: account.id, expiresAt: Date.now() + SESSION_MS });
  return token;
}
function sessionCookie(token) {
  return { 'Set-Cookie': `sid=${token}; Path=/; Max-Age=${SESSION_MS / 1000}; HttpOnly; SameSite=Lax` };
}

// ---------- static / PWA ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
function serveStatic(req, res, url) {
  let rel = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    // SPA fallback
    const idx = path.join(PUBLIC_DIR, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    return res.end(fs.readFileSync(idx));
  }
  const ext = path.extname(file);
  const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream' };
  if (path.basename(file) === 'sw.js') headers['Cache-Control'] = 'no-cache';
  res.writeHead(200, headers);
  res.end(fs.readFileSync(file));
}

async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) {
      await ensureDb();
      await api(req, res, url);
      if (USE_PG) {
        // Mutations queue their PostgreSQL write via setImmediate; on a
        // serverless platform the instance may freeze as soon as the
        // response ends, so let the queued write land before returning.
        await new Promise(r => setImmediate(r));
        await pgSaveChain;
      }
    } else serveStatic(req, res, url);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) err(res, 500, 'সার্ভারে সমস্যা হয়েছে।');
  }
}

// Serverless entry point: api/index.js re-exports this handler for Vercel,
// and netlify/functions/app.js adapts it for Netlify.
// Importing this module has no side effects (no port, no database, no disk).
module.exports = handler;

// Standalone mode (`npm start` — Netlify-local, Render, VPS, Docker): listen.
if (require.main === module) {
  const server = http.createServer(handler);
  ensureDb().then(() => {
    server.listen(PORT, '0.0.0.0', () =>
      console.log(`শক্তির বাজার — হিসাব চলছে: http://localhost:${PORT}${USE_PG ? ' (PostgreSQL)' : ''}`));
  }).catch(e => {
    console.error('ডেটাবেসে যুক্ত হতে সমস্যা হয়েছে / Could not connect to the database:', e.message);
    process.exit(1);
  });
  // On shutdown, let any queued Postgres write land.
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, () => {
      if (USE_PG) pgSaveChain.then(() => process.exit(0), () => process.exit(0));
      else process.exit(0);
    });
  }
}
