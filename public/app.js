'use strict';
const $ = sel => document.querySelector(sel);
const app = $('#app');
const BN = '০১২৩৪৫৬৭৮৯';
const bn = n => String(n == null ? '' : n).replace(/\d/g, d => BN[d]);
const money = n => '৳' + bn(Number(n || 0).toLocaleString('en-IN'));
const qfmt = n => bn(String(Math.round((Number(n) || 0) * 1000) / 1000));
const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const monthStr = () => todayStr().slice(0, 7);
const MONTHS_BN = ['জানুয়ারি','ফেব্রুয়ারি','মার্চ','এপ্রিল','মে','জুন','জুলাই','আগস্ট','সেপ্টেম্বর','অক্টোবর','নভেম্বর','ডিসেম্বর'];
const monthLabel = m => { const [y, mo] = m.split('-'); return MONTHS_BN[Number(mo) - 1] + ' ' + bn(y); };
const dateLabel = s => { const [y, m, d] = s.split('-').map(Number); return bn(d) + ' ' + MONTHS_BN[m - 1] + ' ' + bn(y); };
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ITEM_SUGGESTIONS = ['মধু','কাঠবাদাম','কাজু','আখরোট','চিনাবাদাম','থাই বাদাম','কিসমিস','খেজুর','সাদা তিল','কালোজিরা','কুমড়ো বীজ','সূর্যমুখী বীজ','কাপ','জার','স্টিকার','লেবেল','বাক্স'];
const UNITS = ['কেজি','গ্রাম','পিস','লিটার'];
const EXPENSE_CATS = ['যাতায়াত','প্যাকেজিং','ডেলিভারি','দোকান ভাড়া','অন্যান্য'];
const SIZE_KEYS = ['small','large','jar'];

// ---------------- icons (inline SVG, one stroke style) ----------------
const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.8V20a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 20V9.8"/><path d="M9.5 21.5v-6h5v6"/>',
  basket: '<path d="m15 11-1 9"/><path d="m19 11-4-7"/><path d="M2 11h20"/><path d="m3.5 11 1.6 7.4a2 2 0 0 0 2 1.6h9.8a2 2 0 0 0 2-1.6l1.7-7.4"/><path d="M4.5 15.5h15"/><path d="m5 11 4-7"/><path d="M9 11l1 9"/>',
  package: '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><path d="m3.3 7 8.7 5 8.7-5"/>',
  cart: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
  wallet: '<path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/>',
  menu: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>',
  chart: '<path d="M3 3v18h18"/><path d="M8 17v-6"/><path d="M13 17V7"/><path d="M18 17v-9"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  atSign: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.92 7.94"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  drop: '<path d="M12 3s6.2 6.8 6.2 11a6.2 6.2 0 1 1-12.4 0C5.8 9.8 12 3 12 3z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M9 12h6"/><path d="M9 16h4"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  cash: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01"/><path d="M18 12h.01"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>'
};
const icon = (name, size = 22) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

let state = { user: null, sizes: null, tab: 'home', buyMonth: monthStr(), prodMonth: monthStr(), saleMonth: monthStr(), expMonth: monthStr(), reportMonth: monthStr(), orderFilter: 'all', custQuery: '', buyView: 'buy' };
const sizeLabel = k => (state.sizes && state.sizes[k] ? state.sizes[k].label : k);
const sizePrice = k => (state.sizes && state.sizes[k] ? state.sizes[k].price : 0);

const apiCache = new Map();
async function fetchJson(path, opts = {}) {
  const r = await fetch(path, { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json' }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json().catch(() => ({ ok: false, error: 'সার্ভার থেকে উত্তর পাওয়া যায়নি।' }));
  if (!j.ok) throw new Error(j.error || 'সমস্যা হয়েছে।');
  return j;
}
async function api(path, opts = {}) {
  const method = opts.method || 'GET';
  if (method !== 'GET') { apiCache.clear(); return fetchJson(path, opts); }
  if (apiCache.has(path)) {
    // Serve the cached copy instantly so taps respond at once, then
    // revalidate in the background and repaint only if data changed.
    const cached = apiCache.get(path);
    fetchJson(path, opts).then(fresh => {
      if (JSON.stringify(fresh) !== JSON.stringify(cached)) {
        apiCache.set(path, fresh);
        if (state.user && !$('#modal-bg')) refresh();
      }
    }).catch(() => {});
    return cached;
  }
  const j = await fetchJson(path, opts);
  apiCache.set(path, j);
  return j;
}
function showLoad() {
  let d = $('#loadbar');
  if (!d) { d = document.createElement('div'); d.id = 'loadbar'; document.body.appendChild(d); }
  d.classList.add('on');
}
function hideLoad() { const d = $('#loadbar'); if (d) d.classList.remove('on'); }
function toast(msg, ok = true) {
  const d = document.createElement('div');
  d.className = ok ? 'okmsg' : 'err';
  d.style.cssText = 'position:fixed;left:14px;right:14px;bottom:calc(126px + env(safe-area-inset-bottom));z-index:99;text-align:center;box-shadow:0 4px 16px rgba(0,0,0,.2)';
  d.textContent = msg;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 3400);
}

// ---------------- auth screens ----------------
function authScreen(mode, data = {}) {
  const hasAccount = data.hasAccount;
  app.innerHTML = `
  <div class="auth-hero">
    <div class="auth-arch"></div>
    <div class="auth-hero-in">
      <div class="auth-brand">
        <div class="logo-tile">${icon('drop', 30)}</div>
        <div><h1>শক্তির বাজার</h1><div class="sub">হিসাব পোর্টাল</div></div>
      </div>
      <div class="auth-tag"><span class="tag-dash"></span>ব্যবসার হিসাব, এক জায়গায়</div>
      <div class="auth-head">কেনা-বেচার হিসাব<br>এখন আরও সহজ।</div>
      <p class="auth-sub">স্টক, প্রোডাকশন, বিক্রি আর লাভ—সব এক ড্যাশবোর্ডে।</p>
    </div>
  </div>
  <div class="auth-page">
  <div class="auth-card">
    ${mode === 'login' ? `
      <div class="card-head"><h2>লগইন করুন</h2><span class="secure-badge">${icon('lock', 15)}নিরাপদ লগইন</span></div>
      <label>মোবাইল নম্বর বা Gmail</label><div class="field"><span class="f-ic">${icon('atSign', 19)}</span><input id="li-id" inputmode="email" placeholder="আপনার নম্বর বা ইমেইল লিখুন"></div>
      <label>পাসওয়ার্ড</label><div class="field"><span class="f-ic">${icon('lock', 19)}</span><input id="li-pass" class="has-toggle" type="password" placeholder="আপনার পাসওয়ার্ড লিখুন"><button type="button" class="f-toggle" id="li-toggle">দেখুন</button></div>
      <p class="forgot-row"><a href="#" id="li-forgot">পাসওয়ার্ড ভুলে গেছেন?</a></p>
      <div id="li-err"></div>
      <button class="btn mt" id="li-btn">লগইন করুন <span class="btn-arrow">→</span></button>
      <div class="auth-divider"><span>অ্যাকাউন্ট সহায়তা</span></div>
      <button class="btn ghost" id="li-help">${icon('help', 19)}লগইন করতে সমস্যা হচ্ছে?</button>
      ${!hasAccount ? '<p class="center mt muted">এখনো কোনো অ্যাকাউন্ট নেই — <a href="#" id="li-reg">মালিকের অ্যাকাউন্ট তৈরি করুন</a></p>' : ''}
    ` : mode === 'register' ? `
      <h2>মালিকের অ্যাকাউন্ট</h2>
      <p class="muted">এই একটাই অ্যাকাউন্ট দিয়ে পুরো ব্যবসার হিসাব চলবে।</p>
      <label>আপনার নাম</label><input id="rg-name" placeholder="নাম">
      <label>মোবাইল নম্বর বা Gmail</label><input id="rg-id" placeholder="01XXXXXXXXX বা example@gmail.com">
      <label>পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)</label><input id="rg-pass" type="password" placeholder="পাসওয়ার্ড">
      <div id="rg-err"></div>
      <button class="btn mt" id="rg-btn">অ্যাকাউন্ট তৈরি করুন</button>
      <p class="center mt"><a href="#" id="rg-back">লগইনে ফিরুন</a></p>
    ` : `
      <h2>পাসওয়ার্ড ফেরত আনুন</h2>
      <label>মোবাইল নম্বর বা Gmail</label><input id="rs-id" placeholder="01XXXXXXXXX বা example@gmail.com">
      <div id="rs-msg"></div>
      <button class="btn mt" id="rs-send">রিকভারি কোড পাঠান</button>
      <div id="rs-step2" style="display:none">
        <label>৬ ডিজিটের কোড</label><input id="rs-code" inputmode="numeric" placeholder="কোড">
        <label>নতুন পাসওয়ার্ড</label><input id="rs-pass" type="password" placeholder="নতুন পাসওয়ার্ড">
        <button class="btn gold mt" id="rs-btn">নতুন পাসওয়ার্ড বসান</button>
      </div>
      <p class="center mt"><a href="#" id="rs-back">লগইনে ফিরুন</a></p>
    `}
  </div>
  <div class="auth-foot">
    <span class="af-status"><span class="af-dot"></span>সিস্টেম সচল</span>
    <span>সহায়তা প্রয়োজন?</span>
    <span class="logo-tile sm">${icon('drop', 20)}</span>
  </div>
  </div>`;
  const errBox = id => { const e = $(id); return m => { e.innerHTML = `<div class="err">${esc(m)}</div>`; }; };
  if (mode === 'login') {
    $('#li-btn').onclick = async () => {
      try {
        const j = await api('/api/auth/login', { method: 'POST', body: { identifier: $('#li-id').value, password: $('#li-pass').value } });
        state.user = j.user; mainScreen();
      } catch (e) { errBox('#li-err')(e.message); }
    };
    $('#li-forgot').onclick = e => { e.preventDefault(); authScreen('reset', data); };
    $('#li-help').onclick = () => authScreen('reset', data);
    const pwField = $('#li-pass'), pwToggle = $('#li-toggle');
    pwToggle.onclick = () => {
      const show = pwField.type === 'password';
      pwField.type = show ? 'text' : 'password';
      pwToggle.textContent = show ? 'লুকান' : 'দেখুন';
      pwField.focus();
    };
    const reg = $('#li-reg'); if (reg) reg.onclick = e => { e.preventDefault(); authScreen('register', data); };
  } else if (mode === 'register') {
    $('#rg-btn').onclick = async () => {
      try {
        const j = await api('/api/auth/register', { method: 'POST', body: { name: $('#rg-name').value, identifier: $('#rg-id').value, password: $('#rg-pass').value } });
        state.user = j.user; mainScreen();
      } catch (e) { errBox('#rg-err')(e.message); }
    };
    $('#rg-back').onclick = e => { e.preventDefault(); authScreen('login', data); };
  } else {
    $('#rs-send').onclick = async () => {
      const box = $('#rs-msg');
      try {
        const j = await api('/api/auth/request-reset', { method: 'POST', body: { identifier: $('#rs-id').value } });
        if (j.status === 'sent') { box.innerHTML = '<div class="okmsg">আপনার Gmail-এ ৬ ডিজিটের কোড পাঠানো হয়েছে। ১০ মিনিটের মধ্যে কোডটি বসান।</div>'; $('#rs-step2').style.display = 'block'; }
        else if (j.status === 'sms_unavailable') box.innerHTML = '<div class="err">মোবাইল নম্বরে SMS পাঠানোর ব্যবস্থা এখনো চালু হয়নি। Gmail দিয়ে খোলা অ্যাকাউন্টে ইমেইল কোড পাঠানো যায়।</div>';
        else if (j.status === 'smtp_not_configured') box.innerHTML = '<div class="err">ইমেইল পাঠানোর ব্যবস্থা (SMTP) এখনো সার্ভারে সেট করা হয়নি। সার্ভারের .env ফাইলে Gmail SMTP তথ্য বসালে রিকভারি কোড পাঠানো যাবে।</div>';
        else if (j.status === 'send_failed') box.innerHTML = '<div class="err">ইমেইল পাঠাতে সমস্যা হয়েছে। SMTP তথ্য ঠিক আছে কিনা দেখুন।</div>';
        else box.innerHTML = '<div class="err">এই মোবাইল/Gmail দিয়ে কোনো অ্যাকাউন্ট পাওয়া যায়নি।</div>';
      } catch (e) { box.innerHTML = `<div class="err">${esc(e.message)}</div>`; }
    };
    $('#rs-btn').onclick = async () => {
      try {
        const j = await api('/api/auth/reset', { method: 'POST', body: { identifier: $('#rs-id').value, code: $('#rs-code').value, newPassword: $('#rs-pass').value } });
        state.user = j.user; toast('নতুন পাসওয়ার্ড বসানো হয়েছে'); mainScreen();
      } catch (e) { $('#rs-msg').innerHTML = `<div class="err">${esc(e.message)}</div>`; }
    };
    $('#rs-back').onclick = e => { e.preventDefault(); authScreen('login', data); };
  }
}

// ---------------- tabbed main screens (one section per tab) ----------------
const TABS = [
  { key: 'home', label: 'হোম', icon: 'home' },
  { key: 'buy', label: 'কেনা', icon: 'basket' },
  { key: 'prod', label: 'প্রোডাকশন', icon: 'package' },
  { key: 'sale', label: 'বিক্রি', icon: 'cart' },
  { key: 'order', label: 'অর্ডার', icon: 'clipboard' },
  { key: 'more', label: 'আরও', icon: 'menu' }
];
function shell(content) {
  hideLoad();
  const u = state.user;
  app.innerHTML = `
  <div class="topbar">
    <h1>শক্তির বাজার — হিসাব</h1>
    <div class="sub">${esc(u.name)} • মালিক</div>
  </div>
  <div class="wrap">${content}</div>
  <nav class="bottomnav">
    ${TABS.map(t => `<button data-tab="${t.key}" class="${state.tab === t.key ? 'active' : ''}"><span class="ic">${icon(t.icon)}</span>${t.label}</button>`).join('')}
  </nav>`;
  app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
    if (state.tab !== b.dataset.tab) { state.tab = b.dataset.tab; refresh(); }
  });
}
function refresh() {
  ({ home: renderHome, buy: renderBuy, prod: renderProd, sale: renderSale, order: renderOrder, more: renderMore })[state.tab]();
}
function mainScreen() { state.tab = 'home'; refresh(); }
function handleDataError(e) {
  hideLoad();
  if (/লগইন সেশন/.test(e.message)) { state.user = null; boot(); return; }
  toast(e.message, false);
}
function profitHtml(n) { return `<span class="${n < 0 ? 'neg' : 'pos'}">${money(n)}</span>`; }
const pctFmt = v => v == null ? '—' : bn(v) + '%';
// One id per opened form: every create from that form carries it, so a
// double-tap or retry of the same save is recognised server-side and can
// never insert the entry twice. A fresh form gets a fresh id.
const newClientId = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'cid-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
// Lock a submit button while its save is in flight. Returns false when the
// button was already locked (i.e. this tap is a repeat — ignore it).
function lockBtn(btn) {
  if (!btn) return true;
  if (btn.disabled) return false;
  btn.disabled = true;
  return true;
}
function unlockBtn(btn) { if (btn) btn.disabled = false; }
function recentDesc(e) {
  if (e.kind === 'purchase') return { title: `কেনা: ${esc(e.item)}`, sub: `${qfmt(e.qty)} ${esc(e.unit)} • ${dateLabel(e.date)}`, amount: money(e.amount) };
  if (e.kind === 'production') {
    const parts = SIZE_KEYS.filter(k => e.counts[k] > 0).map(k => `${sizeLabel(k)} ${bn(e.counts[k])}`);
    return { title: `প্রোডাকশন: ${parts.join(' • ') || '—'}`, sub: `উপকরণ খরচ ${money(e.materialCost)} • ${dateLabel(e.date)}`, amount: money(e.materialCost) };
  }
  if (e.kind === 'sale') return { title: `বিক্রি: ${sizeLabel(e.size)} ${bn(e.qty)} পিস`, sub: `${e.payment === 'due' ? 'বাকি' : 'নগদ'}${e.buyer ? ' • ' + esc(e.buyer) : ''} • ${dateLabel(e.date)}`, amount: money(e.total) };
  if (e.kind === 'order') {
    const due = Math.max(0, (Number(e.total) || 0) - (Number(e.paid) || 0));
    return { title: `অর্ডার: ${esc(e.name)}`, sub: `${orderItemsText(e)} • ${due > 0 ? 'বাকি ' + money(due) : 'নগদ'} • ${dateLabel(e.date)}`, amount: money(e.total) };
  }
  return { title: `খরচ: ${esc(e.category)}`, sub: `${e.description ? 'নোট: ' + esc(e.description) : '—'} • ${dateLabel(e.date)}`, amount: money(e.amount) };
}
const orderItemsText = o => (o.items || []).map(it => `${sizeLabel(it.size)} ×${bn(it.qty)}`).join(' • ');
function openEntryForm(e) {
  if (e.kind === 'purchase') purchaseForm(e);
  else if (e.kind === 'production') productionForm(e);
  else if (e.kind === 'sale') saleForm(e);
  else if (e.kind === 'order') orderForm(e);
  else expenseForm(e);
}
// Delete always asks first, in an in-app sheet: one stray tap on the trash
// icon can never remove an entry — a second, deliberate tap on the red
// button is required. Resolves true only when he confirms.
function confirmDeleteModal(what) {
  return new Promise(resolve => {
    const bg = openModal(`
      ${modalHead('মুছে ফেলবেন?')}
      <p><b>${esc(what || 'এই এন্ট্রি')}</b></p>
      <p class="muted">মুছে ফেললে এই হিসাবটা চিরতরে চলে যাবে।</p>
      <button class="btn danger mt" id="cd-yes">হ্যাঁ, মুছে ফেলুন</button>
      <button class="btn ghost mt" id="cd-no">না, থাক</button>`);
    const done = v => { closeModal(); resolve(v); };
    bg.querySelector('.modal-close').onclick = () => done(false);
    bg.querySelector('#cd-yes').onclick = () => done(true);
    bg.querySelector('#cd-no').onclick = () => done(false);
    bg.addEventListener('click', ev => { if (ev.target === bg) resolve(false); });
  });
}
async function deleteEntry(kind, entryId, label) {
  if (!await confirmDeleteModal(label)) return;
  const coll = { purchase: 'purchases', production: 'productions', sale: 'sales', expense: 'expenses', order: 'orders' }[kind];
  try { await api(`/api/${coll}/${entryId}`, { method: 'DELETE' }); toast('মুছে ফেলা হয়েছে'); refresh(); }
  catch (err) { toast(err.message, false); }
}
function entryListHtml(entries) {
  if (!entries.length) return '<p class="muted">কোনো এন্ট্রি নেই।</p>';
  return entries.map(e => { const r = recentDesc(e); return `
    <div class="list-row">
      <div class="entry-main"><div class="lr-title">${r.title}</div><div class="lr-sub">${r.sub}</div></div>
      <b>${r.amount}</b>
      <div class="entry-actions">
        <button class="icon-btn" data-edit="${e.kind}:${e.id}" title="বদলান">${icon('pencil', 17)}</button>
        <button class="icon-btn danger" data-del="${e.kind}:${e.id}" title="মুছুন">${icon('trash', 17)}</button>
      </div>
    </div>`; }).join('');
}
function wireEntryList(entries) {
  const byId = {};
  for (const e of entries) byId[e.kind + ':' + e.id] = e;
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { const e = byId[b.dataset.edit]; if (e) openEntryForm(e); });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    const [kind, entryId] = b.dataset.del.split(':');
    const e = byId[b.dataset.del];
    deleteEntry(kind, entryId, e ? recentDesc(e).title : '');
  });
}

// ---- হোম: slim summary only (today, month profit, three packs) ----
async function renderHome() {
  showLoad();
  let d;
  try { d = await api(`/api/dashboard?month=${monthStr()}&today=${todayStr()}`); }
  catch (e) { handleDataError(e); return; }
  const m = d.month;
  const totalStock = SIZE_KEYS.reduce((s, k) => s + d.finished[k].stock, 0);
  const packCard = k => {
    const p = d.packs[k];
    return `<div class="card">
      <div class="pack-head"><h3>${esc(p.label)}</h3><span class="chip">${money(p.price)}/পিস</span></div>
      <div class="pack-grid">
        <div><b>${bn(p.stock)}</b><span>বর্তমান স্টক (পিস)</span></div>
        <div><b>${bn(p.produced)}</b><span>মোট প্রোডাকশন (পিস)</span></div>
        <div><b>${bn(p.soldPieces)} পিস</b><span>মোট বিক্রি (${money(p.soldAmount)})</span></div>
        <div><b>${profitHtml(p.profit)}</b><span>এই প্যাকের লাভ</span></div>
        <div><b>${pctFmt(p.profitPct)}</b><span>লাভের হার (কস্টিংয়ের উপর)</span></div>
      </div>
      <p class="muted pack-note">গড় কস্টিং: ${money(p.avgUnitCost)}/পিস${p.avgSalePrice != null ? ` • গড় বিক্রির দাম: ${money(p.avgSalePrice)}/পিস` : ''}</p>
    </div>`;
  };
  shell(`
  <div class="pad barewrap">
    <div class="hero-card tap" id="today-card">
      <div class="hc-label">আজকের হিসাব • ${dateLabel(d.today.date)}</div>
      <div class="hc-stats">
        <div><b>${bn(d.today.production.total)} পিস</b><span>আজকের প্রোডাকশন</span></div>
        <div><b>${bn(d.today.salesPieces)} পিস</b><span>আজকের বিক্রি (${money(d.today.salesAmount)})</span></div>
        <div><b>${bn(totalStock)} পিস</b><span>বর্তমান তৈরি স্টক</span></div>
      </div>
      <div class="hc-more">দৈনিক হিসাব দেখুন ›</div>
    </div>

    <div class="addgrid">
      <button class="addbtn" id="add-buy"><span class="ic-chip">${icon('basket', 24)}</span>মাল কেনা</button>
      <button class="addbtn" id="add-prod"><span class="ic-chip">${icon('package', 24)}</span>প্রোডাকশন</button>
      <button class="addbtn" id="add-sale"><span class="ic-chip">${icon('cart', 24)}</span>বিক্রি</button>
    </div>
    <button class="btn ghost sm" id="add-exp">${icon('wallet', 18)} খরচ যোগ করুন</button>

    <div class="card tap" id="month-card">
      <div class="card-head"><h3>এই মাসের লাভ • ${monthLabel(m.month)}</h3><span class="muted">রিপোর্ট ›</span></div>
      <div class="month-big">${profitHtml(m.netProfit)}</div>
      <div class="kv"><span>মোট বিক্রি</span><b>${money(m.salesAmount)}</b></div>
      <div class="kv"><span>বিক্রিত প্যাকের কস্টিং</span><b>${money(m.cogs)}</b></div>
      <div class="kv"><span>অন্যান্য খরচ</span><b>${money(m.expenseTotal)}</b></div>
      <div class="kv"><span>নিট লাভের হার</span><b>${pctFmt(m.netProfitPct)}</b></div>
    </div>

    <div class="card">
      <div class="card-head"><h3>সব মিলিয়ে নিট লাভ (সব সময়)</h3></div>
      <div class="month-big">${profitHtml(d.allTime.netProfit)}</div>
      <div class="kv"><span>মোট বিক্রি</span><b>${money(d.allTime.salesAmount)}</b></div>
      <div class="kv"><span>বিক্রিত প্যাকের কস্টিং</span><b>${money(d.allTime.cogs)}</b></div>
      <div class="kv"><span>অন্যান্য খরচ</span><b>${money(d.allTime.expenseTotal)}</b></div>
      <div class="kv"><span>নিট লাভের হার</span><b>${pctFmt(d.allTime.netProfitPct)}</b></div>
    </div>

    <div class="card tap" id="orders-card">
      <div class="card-head"><h3>কাস্টমার অর্ডার</h3><span class="muted">সব অর্ডার ›</span></div>
      <div class="kv"><span>আজকের অর্ডার</span><b>${bn(d.orders.todayCount)}টি • ${money(d.orders.todayTotal)}</b></div>
      <div class="kv"><span>মোট বাকি (অর্ডারে)</span><b>${money(d.orders.totalDue)}</b></div>
      <div class="kv"><span>ডেলিভারি বাকি</span><b>${bn(d.orders.pendingCount)}টি</b></div>
    </div>

    <div class="sec-label">প্যাক অনুযায়ী হিসাব</div>
    ${SIZE_KEYS.map(packCard).join('')}
  </div>`);
  $('#orders-card').onclick = () => { state.tab = 'order'; refresh(); };
  $('#today-card').onclick = () => dailyOverlay(todayStr());
  $('#month-card').onclick = () => reportOverlay(monthStr());
  $('#add-buy').onclick = () => purchaseForm();
  $('#add-prod').onclick = () => productionForm();
  $('#add-sale').onclick = () => saleForm();
  $('#add-exp').onclick = () => expenseForm();
}

// ---- কেনা: purchase dashboard + purchases + অন্যান্য খরচ + material stock ----
// All costs live here now: raw-material purchases AND other expenses (the
// expenses section moved out of the বিক্রি tab — কেনা মালও খরচ, অন্যান্য
// খরচও খরচ, so the whole cost picture sits in one tab under one dashboard).
async function renderBuy() {
  showLoad();
  let stock, list, exps, sum;
  try {
    [stock, list, exps, sum] = await Promise.all([
      api('/api/stock'),
      api(`/api/purchases?month=${state.buyMonth}`),
      api(`/api/expenses?month=${state.expMonth}`),
      api(`/api/buy-summary?month=${state.buyMonth}`)
    ]);
  } catch (e) { handleDataError(e); return; }
  const entries = list.entries.map(e => ({ kind: 'purchase', ...e }));
  const eEntries = exps.entries.map(e => ({ kind: 'expense', ...e }));
  const total = entries.reduce((s, e) => s + e.amount, 0);
  const eTotal = eEntries.reduce((s, e) => s + e.amount, 0);
  const v = state.buyView;
  shell(`
  <div class="pad barewrap">
    <div class="page-title">কেনা</div>
    <div class="page-sub">মাল কেনা আর অন্যান্য খরচ — সব খরচ এক জায়গায়</div>

    <div class="card">
      <div class="card-head"><h3>কেনার ড্যাশবোর্ড</h3></div>
      <div class="kv total"><span>${monthLabel(state.buyMonth)} — মোট কেনা</span><b>${money(sum.monthTotal)}</b></div>
      <div class="kv"><span>সব সময়ের মোট কেনা</span><b>${money(sum.allTimeTotal)}</b></div>
      <div class="kv"><span>${monthLabel(state.buyMonth)} — অন্যান্য খরচ</span><b>${money(sum.expenseMonthTotal)}</b></div>
      <div class="kv"><span>সব সময়ের অন্যান্য খরচ</span><b>${money(sum.expenseAllTimeTotal)}</b></div>
      <div class="kv total"><span>এই মাসের মোট খরচ (কেনা + অন্যান্য)</span><b>${money(Math.round((sum.monthTotal + sum.expenseMonthTotal) * 100) / 100)}</b></div>
      ${sum.monthItems.length ? `<div class="sec-label">এই মাসে আইটেম অনুযায়ী কেনা</div>
      ${sum.monthItems.map(it => `<div class="kv"><span>${esc(it.item)}</span><b>${qfmt(it.qty)} ${esc(it.unit)}</b><span>${money(it.amount)}</span></div>`).join('')}` : ''}
    </div>

    <div class="seg" id="buy-seg">
      <button data-v="buy" class="${v === 'buy' ? 'active' : ''}">কেনা</button>
      <button data-v="expenses" class="${v === 'expenses' ? 'active' : ''}">অন্যান্য খরচ</button>
    </div>
    ${v === 'buy' ? `
    <button class="btn" id="buy-add">${icon('basket', 19)} মাল কেনা যোগ করুন</button>

    <div class="sec-label">কাঁচামাল ও প্যাকেজিং স্টক</div>
    <div class="card">
      ${stock.raw.length ? stock.raw.map(r => `<div class="kv"><span>${esc(r.item)}</span><b>${qfmt(r.balance)} ${esc(r.unit)}</b><span class="muted">গড় ${money(r.avgRate)}/${esc(r.unit)}</span></div>`).join('') : '<p class="muted">এখনো কোনো মাল কেনা হয়নি।</p>'}
    </div>

    <div class="sec-label">কেনার তালিকা</div>
    <div class="card">
      <label>মাস</label><input type="month" id="buy-month" value="${state.buyMonth}">
      <div class="kv total"><span>${monthLabel(state.buyMonth)} — মোট কেনা</span><b>${money(total)}</b></div>
      ${entryListHtml(entries)}
    </div>` : `
    <button class="btn" id="exp-add">${icon('wallet', 19)} খরচ যোগ করুন</button>
    <div class="sec-label">অন্যান্য খরচের তালিকা</div>
    <div class="card">
      <label>মাস</label><input type="month" id="exp-month" value="${state.expMonth}">
      <div class="kv total"><span>${monthLabel(state.expMonth)} — মোট খরচ</span><b>${money(eTotal)}</b></div>
      ${entryListHtml(eEntries)}
    </div>`}
  </div>`);
  document.querySelectorAll('#buy-seg button').forEach(b => b.onclick = () => { state.buyView = b.dataset.v; refresh(); });
  if (v === 'buy') {
    $('#buy-add').onclick = () => purchaseForm();
    $('#buy-month').onchange = () => { state.buyMonth = $('#buy-month').value || monthStr(); refresh(); };
    wireEntryList(entries);
  } else {
    $('#exp-add').onclick = () => expenseForm();
    $('#exp-month').onchange = () => { state.expMonth = $('#exp-month').value || monthStr(); refresh(); };
    wireEntryList(eEntries);
  }
}

// ---- প্রোডাকশন: production entries + finished-pack stock ----
async function renderProd() {
  showLoad();
  let stock, list;
  try {
    [stock, list] = await Promise.all([api('/api/stock'), api(`/api/productions?month=${state.prodMonth}`)]);
  } catch (e) { handleDataError(e); return; }
  const entries = list.entries.map(e => ({ kind: 'production', ...e }));
  const totalPieces = entries.reduce((s, e) => s + SIZE_KEYS.reduce((a, k) => a + (e.counts[k] || 0), 0), 0);
  shell(`
  <div class="pad barewrap">
    <div class="page-title">প্রোডাকশন</div>
    <div class="page-sub">কোন সাইজে কত পিস বানালেন আর তৈরি স্টক</div>
    <button class="btn" id="prod-add">${icon('package', 19)} প্রোডাকশন যোগ করুন</button>

    <div class="sec-label">তৈরি প্যাকের স্টক</div>
    <div class="card">
      <div class="stockgrid">
        ${SIZE_KEYS.map(k => { const f = stock.finished[k]; return `<div class="stockcell"><b>${bn(f.stock)}</b><span>${esc(f.label)}</span><small>বানানো ${bn(f.produced)} • বিক্রি ${bn(f.sold)}</small></div>`; }).join('')}
      </div>
    </div>

    <div class="sec-label">প্রোডাকশনের তালিকা</div>
    <div class="card">
      <label>মাস</label><input type="month" id="prod-month" value="${state.prodMonth}">
      <div class="kv total"><span>${monthLabel(state.prodMonth)} — মোট প্রোডাকশন</span><b>${bn(totalPieces)} পিস</b></div>
      ${entryListHtml(entries)}
    </div>
  </div>`);
  $('#prod-add').onclick = () => productionForm();
  $('#prod-month').onchange = () => { state.prodMonth = $('#prod-month').value || monthStr(); refresh(); };
  wireEntryList(entries);
}

// ---- বিক্রি: sales only (অন্যান্য খরচ এখন কেনা ট্যাবে) ----
async function renderSale() {
  showLoad();
  let sales;
  try {
    sales = await api(`/api/sales?month=${state.saleMonth}`);
  } catch (e) { handleDataError(e); return; }
  const sEntries = sales.entries.map(e => ({ kind: 'sale', ...e }));
  const sTotal = sEntries.reduce((s, e) => s + e.total, 0);
  const sPieces = sEntries.reduce((s, e) => s + e.qty, 0);
  shell(`
  <div class="pad barewrap">
    <div class="page-title">বিক্রি</div>
    <div class="page-sub">শুধু বিক্রির হিসাব (অন্যান্য খরচ এখন কেনা ট্যাবে)</div>
    <button class="btn" id="sale-add">${icon('cart', 19)} বিক্রি যোগ করুন</button>
    <div class="sec-label">বিক্রির তালিকা</div>
    <div class="card">
      <label>মাস</label><input type="month" id="sale-month" value="${state.saleMonth}">
      <div class="kv total"><span>${monthLabel(state.saleMonth)} — মোট বিক্রি</span><b>${bn(sPieces)} পিস • ${money(sTotal)}</b></div>
      ${entryListHtml(sEntries)}
    </div>
  </div>`);
  $('#sale-add').onclick = () => saleForm();
  $('#sale-month').onchange = () => { state.saleMonth = $('#sale-month').value || monthStr(); refresh(); };
  wireEntryList(sEntries);
}

// ---- অর্ডার: customer order book + customer list ----
async function renderOrder() {
  showLoad();
  let list, custs;
  try {
    [list, custs] = await Promise.all([api('/api/orders'), api('/api/customers')]);
  } catch (e) { handleDataError(e); return; }
  const orders = list.entries;
  const totalDue = orders.reduce((s, o) => s + o.due, 0);
  const pending = orders.filter(o => o.status !== 'delivered').length;
  const f = state.orderFilter;
  const shown = orders.filter(o => f === 'due' ? o.due > 0 : f === 'pending' ? o.status !== 'delivered' : true);
  const orderRow = o => `
    <div class="list-row" style="align-items:flex-start">
      <div class="entry-main">
        <div class="lr-title">${esc(o.name)} <span class="muted" style="font-weight:400">${esc(o.phone)}</span></div>
        <div class="lr-sub">${orderItemsText(o)} • মোট ${money(o.total)} • ${dateLabel(o.date)}</div>
        <div class="lr-sub">${o.due > 0 ? `<span class="neg"><b>বাকি ${money(o.due)}</b></span>${o.paid > 0 ? ` • দেওয়া হয়েছে ${money(o.paid)}` : ''}` : '<span class="pos">পুরো টাকা পাওয়া গেছে</span>'} • ${o.status === 'delivered' ? 'ডেলিভারি হয়েছে ✓' : 'ডেলিভারি বাকি'}</div>
        <div class="order-actions">
          <button class="oact ${o.status === 'delivered' ? 'done' : ''}" data-deliver="${o.id}">${icon('check', 16)} ডেলিভারি হয়েছে</button>
          <button class="oact cash" data-nogod="${o.id}">${icon('cash', 16)} নগদ</button>
          <button class="oact due" data-baki="${o.id}">${icon('wallet', 16)} বাকি${o.due > 0 ? ' ' + money(o.due) : ''}</button>
        </div>
      </div>
      <div class="entry-actions">
        <button class="icon-btn" data-oedit="${o.id}" title="বদলান">${icon('pencil', 17)}</button>
        <button class="icon-btn danger" data-odel="${o.id}" title="মুছুন">${icon('trash', 17)}</button>
      </div>
    </div>`;
  const q = state.custQuery.trim();
  const qDigits = q.replace(/\D/g, '');
  const custShown = custs.customers.filter(c => !q || c.name.includes(q) || (qDigits && c.phone.replace(/\D/g, '').includes(qDigits)) || c.phone.includes(q));
  shell(`
  <div class="pad barewrap">
    <div class="page-title">অর্ডার</div>
    <div class="page-sub">কাস্টমারের অর্ডার, বাকি আর ডেলিভারির খাতা</div>
    <button class="btn" id="order-add">${icon('clipboard', 19)} নতুন অর্ডার নিন</button>

    <div class="card" style="margin-top:12px">
      <div class="kv"><span>মোট বাকি (সব অর্ডারে)</span><b>${money(totalDue)}</b></div>
      <div class="kv"><span>মোট অর্ডার</span><b>${bn(orders.length)}টি</b></div>
      <div class="kv"><span>ডেলিভারি বাকি</span><b>${bn(pending)}টি</b></div>
    </div>

    <div class="seg" id="order-filter">
      <button data-f="all" class="${f === 'all' ? 'active' : ''}">সব অর্ডার</button>
      <button data-f="due" class="${f === 'due' ? 'active' : ''}">বাকি আছে</button>
      <button data-f="pending" class="${f === 'pending' ? 'active' : ''}">ডেলিভারি বাকি</button>
    </div>
    <div class="card">
      ${shown.length ? shown.map(orderRow).join('') : '<p class="muted">এখানে কোনো অর্ডার নেই।</p>'}
    </div>

    <div class="sec-label">কাস্টমার তালিকা</div>
    <div class="card">
      <input id="cust-q" placeholder="নাম বা মোবাইল নম্বর দিয়ে খুঁজুন" value="${esc(state.custQuery)}">
      <div style="margin-top:6px">
      ${custShown.length ? custShown.map(c => `
        <div class="list-row" style="align-items:flex-start">
          <div class="entry-main">
            <div class="lr-title">${esc(c.name)}</div>
            <div class="lr-sub">${esc(c.phone)}${c.address ? ' • ' + esc(c.address) : ''}</div>
            <div class="lr-sub">মোট অর্ডার ${bn(c.orderCount)}টি • ${money(c.totalOrdered)}${c.totalDue > 0 ? ` • <span class="neg"><b>বাকি ${money(c.totalDue)}</b></span>` : ''}</div>
          </div>
          <button class="btn ghost xs" data-cust-order="${esc(c.phone)}">অর্ডার নিন</button>
        </div>`).join('') : '<p class="muted">কোনো কাস্টমার পাওয়া যায়নি।</p>'}
      </div>
    </div>
  </div>`);
  $('#order-add').onclick = () => orderForm();
  document.querySelectorAll('#order-filter button').forEach(b => b.onclick = () => { state.orderFilter = b.dataset.f; refresh(); });
  $('#cust-q').onchange = () => { state.custQuery = $('#cust-q').value; refresh(); };
  const byId = {}; for (const o of orders) byId[o.id] = o;
  document.querySelectorAll('[data-nogod]').forEach(b => b.onclick = () => { const o = byId[b.dataset.nogod]; if (o) orderMoneyModal(o, 'cash'); });
  document.querySelectorAll('[data-baki]').forEach(b => b.onclick = () => { const o = byId[b.dataset.baki]; if (o) orderMoneyModal(o, 'due'); });
  document.querySelectorAll('[data-oedit]').forEach(b => b.onclick = () => { const o = byId[b.dataset.oedit]; if (o) orderForm(o); });
  document.querySelectorAll('[data-odel]').forEach(b => b.onclick = async () => {
    const o = byId[b.dataset.odel];
    if (!await confirmDeleteModal(o ? `অর্ডার: ${o.name}` : 'এই অর্ডারটা')) return;
    try { await api(`/api/orders/${b.dataset.odel}`, { method: 'DELETE' }); toast('মুছে ফেলা হয়েছে'); refresh(); }
    catch (err) { toast(err.message, false); }
  });
  document.querySelectorAll('[data-deliver]').forEach(b => b.onclick = async () => {
    const o = byId[b.dataset.deliver]; if (!o) return;
    if (!lockBtn(b)) return;
    const next = o.status === 'delivered' ? 'pending' : 'delivered';
    try {
      await api(`/api/orders/${o.id}`, { method: 'PUT', body: { date: o.date, name: o.name, phone: o.phone, address: o.address, items: o.items, paid: o.paid, status: next } });
      toast(next === 'delivered' ? 'ডেলিভারি হয়েছে বলে ধরা হলো' : 'ডেলিভারি বাকি রাখা হলো'); refresh();
    } catch (err) { unlockBtn(b); toast(err.message, false); }
  });
  document.querySelectorAll('[data-cust-order]').forEach(b => b.onclick = () => {
    const c = custs.customers.find(x => x.phone === b.dataset.custOrder);
    if (c) orderForm(null, c);
  });
}

// ---- আরও: Excel, reports, history, account ----
async function renderMore() {
  showLoad();
  let d;
  try { d = await api(`/api/dashboard?month=${monthStr()}&today=${todayStr()}`); }
  catch (e) { handleDataError(e); return; }
  shell(`
  <div class="pad barewrap">
    <div class="page-title">আরও</div>
    <div class="page-sub">Excel, রিপোর্ট আর অ্যাকাউন্ট</div>

    <div class="card">
      <button class="btn gold mb" id="export-xlsx">${icon('download', 18)} Excel ডাউনলোড</button>
      <p class="muted mb">সব হিসাব — কেনা, প্রোডাকশন, বিক্রি, অর্ডার, খরচ আর স্টক — একটা Excel ফাইলে নামিয়ে নিন।</p>
      <button class="btn ghost mb" id="more-report">${icon('chart', 18)} মাসিক রিপোর্ট</button>
      <button class="btn ghost" id="more-daily">${icon('calendar', 18)} দৈনিক হিসাব</button>
    </div>

    <div class="sec-label">সাম্প্রতিক এন্ট্রি</div>
    <div class="card">
      ${d.recent.length ? entryListHtml(d.recent) : '<p class="muted">এখনো কোনো এন্ট্রি নেই।</p>'}
    </div>

    <div class="card">
      <button class="btn ghost" id="chpw">${icon('lock', 18)} পাসওয়ার্ড বদলান</button>
      <button class="btn danger-ghost mt" id="logout">লগআউট</button>
    </div>
  </div>`);
  $('#export-xlsx').onclick = () => { window.location.href = '/api/export.xlsx'; };
  $('#more-report').onclick = () => reportOverlay(monthStr());
  $('#more-daily').onclick = () => dailyOverlay(todayStr());
  $('#chpw').onclick = () => changePasswordModal();
  $('#logout').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }).catch(() => {}); state.user = null; boot(); };
  wireEntryList(d.recent);
}


// ---------------- modal ----------------
function openModal(html) {
  closeModal();
  const bg = document.createElement('div');
  bg.id = 'modal-bg'; bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal">${html}</div>`;
  bg.addEventListener('click', e => { if (e.target === bg) closeModal(); });
  document.body.appendChild(bg);
  return bg;
}
function closeModal() { const m = $('#modal-bg'); if (m) m.remove(); }
const modalHead = t => `<div class="modal-head"><h3>${t}</h3><button class="modal-close" onclick="void(0)" aria-label="বন্ধ করুন">✕</button></div>`;
function wireModalClose(bg) { bg.querySelector('.modal-close').onclick = closeModal; }
const itemDatalist = () => `<datalist id="item-list">${ITEM_SUGGESTIONS.map(i => `<option value="${i}">`).join('')}</datalist>`;

// ---------------- entry forms (bottom sheets over the dashboard) ----------------
async function purchaseForm(e = null) {
  const bg = openModal(`
    ${modalHead(e ? 'কেনা বদলান' : 'মাল কেনা')}
    <label>তারিখ</label><input type="date" id="pf-date" value="${e ? e.date : todayStr()}">
    <label>আইটেম</label><input id="pf-item" list="item-list" placeholder="যেমন: মধু, কাপ, জার" value="${e ? esc(e.item) : ''}">${itemDatalist()}
    <div class="form-row">
      <div><label>পরিমাণ</label><input id="pf-qty" type="number" min="0" step="any" inputmode="decimal" placeholder="০" value="${e ? e.qty : ''}"></div>
      <div><label>একক</label><select id="pf-unit">${UNITS.map(u => `<option ${e && e.unit === u ? 'selected' : ''}>${u}</option>`).join('')}</select></div>
    </div>
    <label>মোট দাম (৳)</label><input id="pf-amount" type="number" min="0" step="any" inputmode="decimal" placeholder="০" value="${e ? e.amount : ''}">
    <label>নোট (না দিলেও চলবে)</label><input id="pf-note" placeholder="" value="${e ? esc(e.note) : ''}">
    <div id="pf-err"></div>
    <button class="btn mt" id="pf-save">সংরক্ষণ করুন</button>`);
  wireModalClose(bg);
  const clientId = newClientId();
  $('#pf-save').onclick = async () => {
    const btn = $('#pf-save');
    if (!lockBtn(btn)) return;
    const body = { date: $('#pf-date').value, item: $('#pf-item').value, qty: Number($('#pf-qty').value), unit: $('#pf-unit').value, amount: Number($('#pf-amount').value), note: $('#pf-note').value };
    if (!e) body.clientId = clientId;
    try {
      await api(e ? `/api/purchases/${e.id}` : '/api/purchases', { method: e ? 'PUT' : 'POST', body });
      closeModal(); toast('সংরক্ষণ হয়েছে'); refresh();
    } catch (err) { unlockBtn(btn); $('#pf-err').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  };
}
async function productionForm(e = null) {
  let stockItems = ITEM_SUGGESTIONS.slice();
  try { const s = await api('/api/stock'); stockItems = [...new Set([...s.raw.map(r => r.item), ...ITEM_SUGGESTIONS])]; } catch (_) {}
  const usageRow = (item = '', qty = '') => `
    <div class="usage-line">
      <div class="ul-item"><input class="ul-name" list="item-list" placeholder="আইটেম" value="${esc(item)}"></div>
      <div class="ul-qty"><input class="ul-amount" type="number" min="0" step="any" inputmode="decimal" placeholder="পরিমাণ" value="${qty}"></div>
      <button type="button" class="icon-btn danger ul-del" title="লাইন মুছুন">${icon('trash', 16)}</button>
    </div>`;
  const bg = openModal(`
    ${modalHead(e ? 'প্রোডাকশন বদলান' : 'প্রোডাকশন')}
    <label>তারিখ</label><input type="date" id="pr-date" value="${e ? e.date : todayStr()}">
    <div class="sec-label" style="margin-top:12px">কোন সাইজে কত পিস বানালেন</div>
    ${SIZE_KEYS.map(k => `<div class="form-row" style="align-items:center;margin-top:6px"><div style="flex:1.4"><b>${sizeLabel(k)}</b> <span class="muted">(${money(sizePrice(k))})</span></div><div><input id="pr-c-${k}" type="number" min="0" step="1" inputmode="numeric" placeholder="০ পিস" value="${e ? e.counts[k] : ''}"></div></div>`).join('')}
    <div class="sec-label" style="margin-top:14px">উপকরণ ব্যবহার (না দিলেও চলবে)</div>
    <p class="muted">কতটা মধু/বাদাম/কাপ গেল লিখলে স্টক আর কস্টিং নিজে নিজে মিলে যাবে।</p>
    <div id="pr-usage">${e ? e.usage.map(u => usageRow(u.item, u.qty)).join('') : ''}</div>
    <button type="button" class="btn ghost sm" id="pr-add-line">+ উপকরণ যোগ করুন</button>
    <datalist id="item-list">${stockItems.map(i => `<option value="${esc(i)}">`).join('')}</datalist>
    <label>নোট (না দিলেও চলবে)</label><input id="pr-note" value="${e ? esc(e.note) : ''}">
    <div id="pr-err"></div>
    <button class="btn mt" id="pr-save">সংরক্ষণ করুন</button>`);
  wireModalClose(bg);
  const wireDel = () => bg.querySelectorAll('.ul-del').forEach(b => b.onclick = () => b.closest('.usage-line').remove());
  wireDel();
  $('#pr-add-line').onclick = () => { $('#pr-usage').insertAdjacentHTML('beforeend', usageRow()); wireDel(); };
  const clientId = newClientId();
  $('#pr-save').onclick = async () => {
    const btn = $('#pr-save');
    if (!lockBtn(btn)) return;
    const counts = {}; for (const k of SIZE_KEYS) counts[k] = Number($('#pr-c-' + k).value) || 0;
    const usage = [...bg.querySelectorAll('.usage-line')].map(row => ({ item: row.querySelector('.ul-name').value, qty: Number(row.querySelector('.ul-amount').value) })).filter(u => u.item.trim() && u.qty > 0);
    const body = { date: $('#pr-date').value, counts, usage, note: $('#pr-note').value };
    if (!e) body.clientId = clientId;
    try {
      const r = await api(e ? `/api/productions/${e.id}` : '/api/productions', { method: e ? 'PUT' : 'POST', body });
      closeModal();
      if (r.usageWarnings && r.usageWarnings.length) toast(`সংরক্ষণ হয়েছে — তবে স্টকে কম আছে: ${r.usageWarnings.join(', ')}`, false);
      else toast('সংরক্ষণ হয়েছে');
      refresh();
    } catch (err) { unlockBtn(btn); $('#pr-err').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  };
}
function saleForm(e = null) {
  const bg = openModal(`
    ${modalHead(e ? 'বিক্রি বদলান' : 'বিক্রি')}
    <label>তারিখ</label><input type="date" id="sf-date" value="${e ? e.date : todayStr()}">
    <label>সাইজ</label><select id="sf-size">${SIZE_KEYS.map(k => `<option value="${k}" ${e && e.size === k ? 'selected' : ''}>${sizeLabel(k)} — ${money(sizePrice(k))}</option>`).join('')}</select>
    <div class="form-row">
      <div><label>কত পিস</label><input id="sf-qty" type="number" min="0" step="1" inputmode="numeric" placeholder="০" value="${e ? e.qty : ''}"></div>
      <div><label>প্রতি পিস দাম (৳)</label><input id="sf-price" type="number" min="0" step="any" inputmode="decimal" value="${e ? e.price : sizePrice('small')}"></div>
    </div>
    <label>টাকা</label>
    <div class="seg" id="sf-pay">
      <button type="button" data-v="cash" class="${!e || e.payment === 'cash' ? 'active' : ''}">নগদ</button>
      <button type="button" data-v="due" class="${e && e.payment === 'due' ? 'active' : ''}">বাকি</button>
    </div>
    <label>ক্রেতার নাম (না দিলেও চলবে)</label><input id="sf-buyer" value="${e ? esc(e.buyer) : ''}">
    <div id="sf-err"></div>
    <button class="btn mt" id="sf-save">সংরক্ষণ করুন</button>`);
  wireModalClose(bg);
  if (!e) $('#sf-size').onchange = () => { $('#sf-price').value = sizePrice($('#sf-size').value); };
  let payment = e ? e.payment : 'cash';
  bg.querySelectorAll('#sf-pay button').forEach(b => b.onclick = () => { payment = b.dataset.v; bg.querySelectorAll('#sf-pay button').forEach(x => x.classList.toggle('active', x === b)); });
  const clientId = newClientId();
  $('#sf-save').onclick = async () => {
    const btn = $('#sf-save');
    if (!lockBtn(btn)) return;
    const body = { date: $('#sf-date').value, size: $('#sf-size').value, qty: Number($('#sf-qty').value), price: Number($('#sf-price').value), payment, buyer: $('#sf-buyer').value };
    if (!e) body.clientId = clientId;
    try {
      const r = await api(e ? `/api/sales/${e.id}` : '/api/sales', { method: e ? 'PUT' : 'POST', body });
      closeModal();
      if (r.stockWarning) toast(`সংরক্ষণ হয়েছে — সাবধান: ${sizeLabel(body.size)}-এর স্টক ${bn(Math.abs(r.stockAfter))} পিস কম পড়েছে`, false);
      else toast('সংরক্ষণ হয়েছে');
      refresh();
    } catch (err) { unlockBtn(btn); $('#sf-err').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  };
}
function expenseForm(e = null) {
  const bg = openModal(`
    ${modalHead(e ? 'খরচ বদলান' : 'খরচ যোগ করুন')}
    <label>তারিখ</label><input type="date" id="ef-date" value="${e ? e.date : todayStr()}">
    <label>খাত</label><select id="ef-cat">${EXPENSE_CATS.map(c => `<option ${e && e.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
    <label>নোট — কোন খাতে খরচ হয়েছে</label><input id="ef-desc" placeholder="যেমন: বাজারে যাওয়ার রিকশা ভাড়া" value="${e ? esc(e.description) : ''}">
    <label>টাকা (৳)</label><input id="ef-amount" type="number" min="0" step="any" inputmode="decimal" placeholder="০" value="${e ? e.amount : ''}">
    <div id="ef-err"></div>
    <button class="btn mt" id="ef-save">সংরক্ষণ করুন</button>`);
  wireModalClose(bg);
  const clientId = newClientId();
  $('#ef-save').onclick = async () => {
    const body = { date: $('#ef-date').value, category: $('#ef-cat').value, description: $('#ef-desc').value, amount: Number($('#ef-amount').value) };
    if (!body.description.trim()) { $('#ef-err').innerHTML = '<div class="err">নোট লিখুন — কোন খাতে খরচ হয়েছে।</div>'; return; }
    const btn = $('#ef-save');
    if (!lockBtn(btn)) return;
    if (!e) body.clientId = clientId;
    try {
      await api(e ? `/api/expenses/${e.id}` : '/api/expenses', { method: e ? 'PUT' : 'POST', body });
      closeModal(); toast('সংরক্ষণ হয়েছে'); refresh();
    } catch (err) { unlockBtn(btn); $('#ef-err').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  };
}

// ---------------- অর্ডার ফর্ম: তিন SKU-র আলাদা লাইন ----------------
function orderForm(e = null, cust = null) {
  const pre = e || (cust ? { name: cust.name, phone: cust.phone, address: cust.address } : null);
  const lineOf = k => (e ? (e.items || []).find(it => it.size === k) : null);
  const bg = openModal(`
    ${modalHead(e ? 'অর্ডার বদলান' : 'নতুন অর্ডার')}
    <label>তারিখ</label><input type="date" id="of-date" value="${e ? e.date : todayStr()}">
    <label>কাস্টমারের নাম</label><input id="of-name" placeholder="নাম" value="${pre ? esc(pre.name || '') : ''}">
    <label>মোবাইল নম্বর</label><input id="of-phone" inputmode="tel" placeholder="01XXXXXXXXX" value="${pre ? esc(pre.phone || '') : ''}">
    <label>ঠিকানা</label><input id="of-address" placeholder="গ্রাম/এলাকা, উপজেলা" value="${pre ? esc(pre.address || '') : ''}">
    <div class="sec-label" style="margin-top:14px">কোন প্যাক কত পিস</div>
    ${SIZE_KEYS.map(k => { const ln = lineOf(k); return `
    <div class="sku-line">
      <div class="sku-name"><b>${sizeLabel(k)}</b><span class="muted">${money(sizePrice(k))}/পিস</span></div>
      <div class="sku-qty"><label>পিস</label><input id="of-q-${k}" type="number" min="0" step="1" inputmode="numeric" placeholder="০" value="${ln ? ln.qty : ''}"></div>
      <div class="sku-price"><label>দাম (৳/পিস)</label><input id="of-p-${k}" type="number" min="0" step="any" inputmode="decimal" value="${ln ? ln.price : sizePrice(k)}"></div>
      <div class="sku-total" id="of-lt-${k}">${money(ln ? ln.lineTotal : 0)}</div>
    </div>`; }).join('')}
    <div class="kv total"><span>সর্বমোট</span><b id="of-total">${money(e ? e.total : 0)}</b></div>
    <div class="sec-label" style="margin-top:14px">টাকার হিসাব</div>
    <div class="form-row">
      <div><label>নগদে দিয়েছে (৳)</label><input id="of-paid" type="number" min="0" step="any" inputmode="decimal" placeholder="০" value="${e ? e.paid : ''}"></div>
      <div><label>বাকি থাকবে (৳)</label><input id="of-due" type="number" min="0" step="any" inputmode="decimal" placeholder="০" value="${e ? Math.max(0, (Number(e.total) || 0) - (Number(e.paid) || 0)) : ''}"></div>
    </div>
    <p class="muted">একটা ঘরে টাকা বসালেই অন্যটা নিজে নিজে মিলে যাবে — নগদ + বাকি সবসময় মোটের সমান।</p>
    <label>ডেলিভারি</label>
    <div class="seg" id="of-status">
      <button type="button" data-v="pending" class="${!e || e.status !== 'delivered' ? 'active' : ''}">ডেলিভারি বাকি</button>
      <button type="button" data-v="delivered" class="${e && e.status === 'delivered' ? 'active' : ''}">ডেলিভারি হয়েছে</button>
    </div>
    <div id="of-err"></div>
    <button class="btn mt" id="of-save">সংরক্ষণ করুন</button>`);
  wireModalClose(bg);
  const readItems = () => SIZE_KEYS.map(k => ({ size: k, qty: Number($('#of-q-' + k).value) || 0, price: Number($('#of-p-' + k).value) || 0 })).filter(it => it.qty > 0);
  const paidEl = $('#of-paid'), dueEl = $('#of-due');
  // Whichever money box he touched last stays fixed; the other one absorbs
  // any change, so নগদ + বাকি always equals the order total.
  let lastMoney = 'paid';
  const updTotals = () => {
    let grand = 0;
    for (const k of SIZE_KEYS) {
      const lt = (Number($('#of-q-' + k).value) || 0) * (Number($('#of-p-' + k).value) || 0);
      grand += lt;
      $('#of-lt-' + k).textContent = money(lt);
    }
    $('#of-total').textContent = money(grand);
    if (lastMoney === 'due') paidEl.value = Math.max(0, Math.round((grand - (Number(dueEl.value) || 0)) * 100) / 100);
    else dueEl.value = Math.max(0, Math.round((grand - (Number(paidEl.value) || 0)) * 100) / 100);
    return grand;
  };
  for (const k of SIZE_KEYS) { $('#of-q-' + k).oninput = updTotals; $('#of-p-' + k).oninput = updTotals; }
  paidEl.oninput = () => { lastMoney = 'paid'; updTotals(); };
  dueEl.oninput = () => { lastMoney = 'due'; updTotals(); };
  updTotals();
  let status = e ? e.status : 'pending';
  bg.querySelectorAll('#of-status button').forEach(b => b.onclick = () => { status = b.dataset.v; bg.querySelectorAll('#of-status button').forEach(x => x.classList.toggle('active', x === b)); });
  const clientId = newClientId();
  $('#of-save').onclick = async () => {
    const btn = $('#of-save');
    if (!lockBtn(btn)) return;
    const total = updTotals();
    const paid = Math.max(0, Math.min(total, Number(paidEl.value) || 0));
    const body = { date: $('#of-date').value, name: $('#of-name').value, phone: $('#of-phone').value, address: $('#of-address').value, items: readItems(), paid, status };
    if (!e) body.clientId = clientId;
    try {
      await api(e ? `/api/orders/${e.id}` : '/api/orders', { method: e ? 'PUT' : 'POST', body });
      closeModal(); toast('অর্ডার সংরক্ষণ হয়েছে'); refresh();
    } catch (err) { unlockBtn(btn); $('#of-err').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  };
}
// নগদ / বাকি: one sheet with the two amount boxes. Typing in either box
// reconciles the other against the order total (নগদ + বাকি = মোট), so the
// two can never disagree. `mode` only chooses which box is focused first.
function orderMoneyModal(o, mode) {
  const bg = openModal(`
    ${modalHead('টাকার হিসাব')}
    <div class="kv"><span>কাস্টমার</span><b>${esc(o.name)}</b></div>
    <div class="kv total"><span>অর্ডারের মোট</span><b>${money(o.total)}</b></div>
    <div class="form-row" style="margin-top:10px">
      <div><label>নগদে দিয়েছে (৳)</label><input id="om-paid" type="number" min="0" step="any" inputmode="decimal" placeholder="০" value="${o.paid}"></div>
      <div><label>বাকি আছে (৳)</label><input id="om-due" type="number" min="0" step="any" inputmode="decimal" placeholder="০" value="${o.due}"></div>
    </div>
    <p class="muted">একটা ঘরে টাকা বসালেই অন্যটা নিজে নিজে মিলে যাবে — নগদ + বাকি সবসময় মোটের সমান।</p>
    <div id="om-err"></div>
    <button class="btn mt" id="om-save">সংরক্ষণ করুন</button>`);
  wireModalClose(bg);
  const total = Number(o.total) || 0;
  const paidEl = $('#om-paid'), dueEl = $('#om-due');
  const num = el => Number(el.value) || 0;
  const fit = v => Math.max(0, Math.min(total, Math.round(v * 100) / 100));
  paidEl.oninput = () => { dueEl.value = fit(total - num(paidEl)); };
  dueEl.oninput = () => { paidEl.value = fit(total - num(dueEl)); };
  const focusEl = mode === 'due' ? dueEl : paidEl;
  setTimeout(() => { focusEl.focus(); focusEl.select(); }, 60);
  $('#om-save').onclick = async () => {
    const btn = $('#om-save');
    if (!lockBtn(btn)) return;
    const paid = fit(num(paidEl));
    try {
      const r = await api(`/api/orders/${o.id}`, { method: 'PUT', body: { date: o.date, name: o.name, phone: o.phone, address: o.address, items: o.items, paid, status: o.status } });
      closeModal();
      toast(r.entry.due > 0 ? `সংরক্ষণ হয়েছে — বাকি রইল ${money(r.entry.due)}` : 'সংরক্ষণ হয়েছে — পুরো টাকা পাওয়া গেছে');
      refresh();
    } catch (err) { unlockBtn(btn); $('#om-err').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  };
}

// ---------------- দৈনিক হিসাব (overlay) ----------------
async function dailyOverlay(date) {
  const bg = openModal(`${modalHead('দৈনিক হিসাব')}<div id="dy-body"><p class="muted">লোড হচ্ছে…</p></div>`);
  wireModalClose(bg);
  const load = async dstr => {
    const j = await api('/api/daily?date=' + dstr);
    $('#dy-body').innerHTML = `
      <label>তারিখ</label><input type="date" id="dy-date" value="${j.date}">
      <div style="margin-top:12px">
      ${SIZE_KEYS.map(k => { const s = j.bySize[k]; return `
        <div class="kv"><span><b>${esc(s.label)}</b> (${money(s.price)})</span></div>
        <div class="kv"><span>প্রোডাকশন</span><b>${bn(s.produced)} পিস</b></div>
        <div class="kv"><span>বিক্রি</span><b>${bn(s.soldPieces)} পিস • ${money(s.soldAmount)}</b></div>
        <div class="kv"><span>দিন শেষে স্টক</span><b>${bn(s.closingStock)} পিস</b></div>
        <div style="height:10px"></div>`; }).join('')}
      </div>`;
    $('#dy-date').onchange = () => load($('#dy-date').value);
  };
  load(date).catch(err => { $('#dy-body').innerHTML = `<div class="err">${esc(err.message)}</div>`; });
}

// ---------------- মাসিক রিপোর্ট (overlay) ----------------
async function reportOverlay(month) {
  const bg = openModal(`${modalHead('মাসিক রিপোর্ট')}<div id="rp-body"><p class="muted">লোড হচ্ছে…</p></div>`);
  wireModalClose(bg);
  const load = async mstr => {
    const j = await api('/api/report?month=' + mstr);
    const f = j.figures;
    $('#rp-body').innerHTML = `
      <label>মাস</label><input type="month" id="rp-month" value="${j.month}">
      <div style="margin-top:10px">
        <div class="kv"><span>মোট বিক্রি</span><b>${money(f.salesAmount)} (${bn(f.salesPieces)} পিস)</b></div>
        <div class="kv"><span>বিক্রিত প্যাকের কস্টিং</span><b>${money(f.cogs)}</b></div>
        <div class="kv"><span>মোট লাভ (কস্টিং বাদে)</span><b>${profitHtml(f.grossProfit)}</b></div>
        <div class="kv"><span>লাভের হার (কস্টিং বাদে)</span><b>${pctFmt(f.grossProfitPct)}</b></div>
        <div class="kv"><span>অন্যান্য খরচ</span><b>${money(f.expenseTotal)}</b></div>
        <div class="kv total"><span>নিট লাভ</span><b>${profitHtml(f.netProfit)}</b></div>
        <div class="kv"><span>নিট লাভের হার</span><b>${pctFmt(f.netProfitPct)}</b></div>
      </div>
      <div class="sec-label">ক্যাশ হিসাব</div>
      <div class="kv"><span>মাসের মোট কেনা (ক্যাশ আউট)</span><b>${money(f.purchaseTotal)}</b></div>
      <div class="kv"><span>ক্যাশ ব্যালান্স (বিক্রি − কেনা − খরচ)</span><b>${profitHtml(f.cashBalance)}</b></div>
      ${f.dueAmount > 0 ? `<div class="kv"><span>বাকি পড়ে আছে</span><b>${money(f.dueAmount)}</b></div>` : ''}
      <div class="sec-label">সাইজ অনুযায়ী বিক্রি</div>
      ${SIZE_KEYS.map(k => { const s = j.bySize[k]; return `<div class="kv"><span>${esc(s.label)}</span><b>${bn(s.pieces)} পিস • ${money(s.amount)}</b><span>লাভ ${profitHtml(s.profit)} (${pctFmt(s.profitPct)})</span></div>`; }).join('')}
      <div class="sec-label">দৈনিক বিক্রি</div>
      ${j.daily.length ? j.daily.map(dd => `<div class="kv"><span>${dateLabel(dd.date)}</span><b>${bn(dd.pieces)} পিস • ${money(dd.amount)}</b></div>`).join('') : '<p class="muted">এই মাসে কোনো বিক্রি নেই।</p>'}
    `;
    $('#rp-month').onchange = () => load($('#rp-month').value);
  };
  load(month).catch(err => { $('#rp-body').innerHTML = `<div class="err">${esc(err.message)}</div>`; });
}

// ---------------- account ----------------
function changePasswordModal() {
  const bg = openModal(`
    ${modalHead('পাসওয়ার্ড বদলান')}
    <label>বর্তমান পাসওয়ার্ড</label><input id="cp-cur" type="password">
    <label>নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)</label><input id="cp-new" type="password">
    <div id="cp-err"></div>
    <button class="btn mt" id="cp-save">বদলে ফেলুন</button>`);
  wireModalClose(bg);
  $('#cp-save').onclick = async () => {
    const btn = $('#cp-save');
    if (!lockBtn(btn)) return;
    try {
      await api('/api/auth/change-password', { method: 'POST', body: { currentPassword: $('#cp-cur').value, newPassword: $('#cp-new').value } });
      closeModal(); toast('পাসওয়ার্ড বদলানো হয়েছে');
    } catch (e) { unlockBtn(btn); $('#cp-err').innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  };
}

// ---------------- boot ----------------
async function boot() {
  try {
    const s = await api('/api/auth/state');
    state.sizes = s.sizes;
    if (s.user) { state.user = s.user; mainScreen(); }
    else authScreen(s.hasAccount ? 'login' : 'register', { hasAccount: s.hasAccount });
  } catch (e) {
    app.innerHTML = `<div class="wrap"><div class="card" style="margin-top:40px"><h3>সংযোগে সমস্যা</h3><p class="muted">সার্ভারে যুক্ত হতে পারিনি। একটু পরে আবার চেষ্টা করুন।</p></div></div>`;
  }
}
boot();
