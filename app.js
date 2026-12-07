/* NorthernKnife Creative Hub v2. All numbers come from Triple Whale (pipeline/build_data.py), daily, any date range. */
(() => {
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const FLAGS = {US:'🇺🇸',UK:'🇬🇧',AU:'🇦🇺',CA:'🇨🇦',DE:'🇩🇪',NL:'🇳🇱',ALL:'🌍',XDE:'🌍'};
// XDE = every country except Germany (Andy 2026-11-14)
const isAgg = m => m === 'ALL' || m === 'XDE';
const inMkt = (m, st) => m === 'ALL' || (m === 'XDE' ? st !== 'DE' : st === m);
const mName = (m, all = 'All markets combined') => m === 'ALL' ? all : m === 'XDE' ? 'All except Germany' : m;
const SYM = {USD:'$',GBP:'£',AUD:'A$',CAD:'C$',EUR:'€'};
const MODELS = {fc:'First Click', ta:'Triple', pl:'C&D'};
const WIN_BAR = 10000;
const LS = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } };

let D = null;
let ACCESS = null; // 'editor' | 'strategist' | 'owner' (Andy, 2026-11-09: access depends on the password)
let REV = false;  // store revenue / spend / paid totals (strategist, owner)
let UNL = false;  // net profit / orders / AOV / CPA (owner)
let HL = null;    // business health (owner ONLY, Andy 2026-11-10): its key exists only in the owner entry
const ROLE_NAME = {editor:'Editor & designer', editorlead:'Lead editor', strategist:'Strategist', owner:'Owner'};
const b64 = x => Uint8Array.from(atob(x), ch => ch.charCodeAt(0));
const gunzip = async buf => new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
async function openBox(rawKey, bytes) {
  const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
  return JSON.parse(await gunzip(await crypto.subtle.decrypt({name:'AES-GCM', iv:bytes.slice(0, 12)}, key, bytes.slice(12))));
}
async function login(pw) {
  const res = await fetch('data/keys.json', {cache:'no-store'});
  if (!res.ok) throw new Error('data missing (' + res.status + ')');
  const box = await res.json();
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const wrap = new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2', salt:b64(box.salt), iterations:box.iter, hash:'SHA-256'}, base, 256));
  let grant = null;
  for (const e of box.roles) { try { grant = await openBox(wrap, b64(e)); break; } catch (err) { /* not this role */ } }
  if (!grant) throw new Error('Wrong password');
  const layer = async name => openBox(b64(grant.keys[name]), new Uint8Array(await (await fetch(`data/${name}.bin`, {cache:'no-store'})).arrayBuffer()));
  const [bd, rv, ow, hl] = await Promise.all([layer('base'), grant.keys.rev ? layer('rev') : null, grant.keys.own ? layer('own') : null,
    grant.role === 'owner' && grant.keys.health ? layer('health').catch(() => null) : null]);
  const empty = n => Array.from({length:n}, () => ({}));
  bd.kpi = rv ? rv.kpi : empty(bd.days.length); bd.mkpi = rv ? rv.mkpi : empty((bd.months || []).length);
  bd.paid = rv ? rv.paid : empty(bd.days.length); bd.mpaid = rv ? rv.mpaid : empty((bd.months || []).length);
  bd.pdays = rv && rv.pdays || []; bd.pkpi = rv && rv.pkpi || [];
  bd.conv = rv && rv.conv || null;
  if (ow) {
    ow.kpi.forEach((day, i) => { for (const [st, q] of Object.entries(day)) if (bd.kpi[i] && bd.kpi[i][st]) bd.kpi[i][st] = bd.kpi[i][st].concat(q); });
    (ow.mkpi || []).forEach((mo, i) => { for (const [st, q] of Object.entries(mo)) if (bd.mkpi[i] && bd.mkpi[i][st]) bd.mkpi[i][st] = bd.mkpi[i][st].concat(q); });
    (ow.pkpi || []).forEach((dy, i) => { for (const [st, q] of Object.entries(dy)) if (bd.pkpi[i] && bd.pkpi[i][st]) bd.pkpi[i][st] = bd.pkpi[i][st].concat(q); });
  }
  if (bd.v !== 2) throw new Error('old data format');
  D = bd; PR = bd.production || null; if (PR && PR.trybe && !PR._tb) { PR.videos = PR.videos.concat(PR.trybe); PR._tb = 1; } // Andy 2026-11-12: every Trybe creator video is in the list
  ACCESS = grant.role; REV = !!rv; UNL = !!ow; HL = grant.role === 'owner' ? hl : null; memo.clear();
}
const PAGE_ROLES = {statics:['strategist','owner'], insights:['strategist','owner'], reports:['editorlead','owner'], health:['owner'], trybe:['owner'], bonus:['owner'], conv:['strategist','owner']};
const canSee = p => !PAGE_ROLES[p] || PAGE_ROLES[p].includes(ACCESS);
const S = {page:'hq', preset:'week', from:null, to:null, market:'ALL', model:'fc', cur:'USD', min:300, target:'auto', board:'editors', ins:'product', more:false, trend:'rev', cmp:'prev', cfrom:null, cto:null};
const charts = {};
const memo = new Map();

/* ---------------- dates ---------------- */
const iso = d => d.toISOString().slice(0, 10);
const P = s => new Date(s + 'T00:00:00Z');
const addD = (s, n) => { const d = P(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const monday = s => { const d = P(s); const wd = (d.getUTCDay() + 6) % 7; return addD(s, -wd); };
const nDays = (a, b) => Math.round((P(b) - P(a)) / 864e5) + 1;
const fmtD = s => P(s).toLocaleDateString('en-GB', {day:'numeric', month:'short', timeZone:'UTC'});
/* ONE date bar on every page (Andy 2026-11-18): 5 quick buttons, the rest in the dropdown, and a Compare dropdown next to it.
   Default compare = the same days one period back (this week vs the same weekdays last week, this month vs the same dates last month, this year vs last year). */
const PRESETS = [['today','Today'],['yday','Yesterday'],['7d','Last 7 days'],['14d','Last 14 days'],['30d','Last 30 days'],['90d','Last 90 days'],['365d','Last 365 days'],['-'],
  ['week','This week'],['lastweek','Last week'],['month','This month'],['lastmonth','Last month'],['quarter','This quarter'],['lastquarter','Last quarter'],['year','This year'],['lastyear','Last year'],['-'],['all','Since day one']];
const QUICK = ['week','lastweek','month','lastmonth','year'];
const CMPS = [['prev','Previous period (same days)'],['pw','Previous week'],['pm','Previous month'],['pq','Previous quarter'],['py','Previous year'],['pyw','Previous year, same weekday']];
const CMPS_H = [...CMPS, ['none','No comparison']];
const MIN_DAY = '2026-01-01';
let HFIRST = null;
function pageMin() {
  if (S.page === 'health' && HL) { if (!HFIRST) { HFIRST = D.today; for (const o of Object.values(HL.stores)) for (const d of [...Object.keys(o.sheet || {}), ...Object.keys(o.tw || {})]) if (d < HFIRST) HFIRST = d; } return HFIRST; }
  if (S.page === 'conv') return '2025-01-01';
  if (S.page === 'trybe') return '2026-08-13';
  return MIN_DAY;
}
function presetRange(p) {
  const t = D.today, first = pageMin();
  const clip = s => s < first ? first : s, back = n => [clip(addD(t, -(n - 1))), t];
  const q0 = t.slice(0, 5) + String(Math.floor((+t.slice(5, 7) - 1) / 3) * 3 + 1).padStart(2, '0') + '-01';
  switch (p) {
    case 'today': return [t, t]; case 'yday': return [addD(t, -1), addD(t, -1)];
    case '7d': return back(7); case '14d': return back(14); case '30d': return back(30); case '90d': return back(90); case '365d': return back(365);
    case 'week': return [clip(monday(t)), t]; case 'lastweek': { const m = addD(monday(t), -7); return [clip(m), addD(m, 6)]; }
    case 'month': return [clip(t.slice(0, 8) + '01'), t]; case 'lastmonth': { const e = addD(t.slice(0, 8) + '01', -1); return [clip(e.slice(0, 8) + '01'), e]; }
    case 'quarter': return [clip(q0), t]; case 'lastquarter': return [clip(shiftM(q0, -3)), addD(q0, -1)];
    case 'year': return [clip(t.slice(0, 4) + '-01-01'), t]; case 'lastyear': { const y = +t.slice(0, 4) - 1; return [clip(y + '-01-01'), y + '-12-31']; }
    case 'all': return [first, t];
  }
  return [S.from, S.to];
}
const shiftM = (d, n) => { const y = +d.slice(0, 4), m = +d.slice(5, 7) - 1 + n, dd = +d.slice(8, 10), last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return iso(new Date(Date.UTC(y, m, Math.min(dd, last)))); };
const mEndD = d => iso(new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)));
// the compare window for [a, b]; null pair when switched off (Health only)
function compareRange(a, b) {
  const c = S.cmp || 'prev';
  if (c === 'none') return S.page === 'health' ? [null, null] : compareAuto(a, b);
  if (c === 'custom' && S.cfrom && S.cto) return [S.cfrom, S.cto];
  const fullM = a.slice(8) === '01' && b === mEndD(b), sm = n => [shiftM(a, n), fullM ? mEndD(shiftM(b.slice(0, 8) + '01', n)) : shiftM(b, n)];
  if (c === 'pw') return [addD(a, -7), addD(b, -7)]; if (c === 'pm') return sm(-1); if (c === 'pq') return sm(-3); if (c === 'py') return sm(-12);
  if (c === 'pyw') return [addD(a, -364), addD(b, -364)];
  return compareAuto(a, b);
}
function compareAuto(a, b) {
  const p = S.preset, fullM = a.slice(8) === '01' && b === mEndD(b), sm = n => [shiftM(a, n), fullM ? mEndD(shiftM(b.slice(0, 8) + '01', n)) : shiftM(b, n)];
  if (p === 'today' || p === 'yday') return [addD(a, -1), addD(b, -1)];
  if (p === 'week' || p === 'lastweek') return [addD(a, -7), addD(b, -7)];
  if (p === 'month' || p === 'lastmonth') return sm(-1); if (p === 'quarter' || p === 'lastquarter') return sm(-3); if (p === 'year' || p === 'lastyear') return sm(-12);
  const n = nDays(a, b); return [addD(a, -n), addD(a, -1)];
}
const cmpName = () => { const c = S.cmp || 'prev'; if (c === 'custom') return 'Custom dates'; if (c === 'none') return 'Off';
  if (c !== 'prev') return CMPS.find(x => x[0] === c)[1];
  return ({today:'Day before', yday:'Day before', week:'Previous week', lastweek:'Previous week', month:'Previous month', lastmonth:'Previous month', quarter:'Previous quarter', lastquarter:'Previous quarter', year:'Previous year', lastyear:'Previous year'})[S.preset] || 'Previous period'; };
const R = () => [S.from, S.to];
const dIdx = s => { const i = D.days.indexOf(s); return i; };
function idxRange(a, b) { let i0 = D.days.indexOf(a), i1 = D.days.indexOf(b); if (i0 < 0) i0 = a < D.days[0] ? 0 : D.days.length; if (i1 < 0) i1 = b > D.days[D.days.length - 1] ? D.days.length - 1 : -1; return [i0, i1]; }
const inRange = (s, a, b) => !!s && s >= a && s <= b;
// months before the daily window come as whole-month blocks (Jan..Aug); a block counts when the range touches it
function monthIdx(a, b) { const out = []; (D.months || []).forEach((m, i) => { const ms = m + '-01', me = m + '-31'; if (ms <= b && me >= a) out.push(i); }); return out; }
const partialMonths = (a, b) => monthIdx(a, b).some(i => { const m = D.months[i]; return a > m + '-01' || b < m + '-28'; });
let FIRST = null; // concept key -> first day it spent anywhere (true launch date; the date in the name is the brief date)
function firstLive() {
  if (FIRST) return FIRST;
  FIRST = new Map();
  for (const r of D.mrows || []) FIRST.set(ckey(D.ads[r[0]]), -1);
  for (const r of D.rows) { if (r[2] <= 0) continue; const kk = ckey(D.ads[r[0]]); const cur = FIRST.get(kk); if (cur === undefined || r[1] < cur) FIRST.set(kk, r[1]); }
  return FIRST;
}
// Andy 2026-11-30: every ad's spend now reaches the board, incl. thousands of $1 tests; only $50+ in the range counts as live / new
const LIVE_MIN = 50, isLive = c => c.usd >= LIVE_MIN;
const isNew = (c, a, b) => { if (!isLive(c)) return false; const i = firstLive().get(c.key); return i !== undefined && i > 0 && inRange(D.days[i], a, b); };

/* ---------------- money ---------------- */
const fx = st => (D.fx && D.fx[st]) || 1;
const localMode = () => S.cur === 'LOCAL' && !isAgg(S.market);
const curCode = () => localMode() ? (D.stores.find(s => s.code === S.market) || {}).cur : 'USD';
const k = st => localMode() ? fx(st) / fx(S.market) : fx(st); // everything lands in the displayed currency
function money(v, dec) {
  const sym = SYM[curCode()] || '$', a = Math.abs(v || 0);
  let s;
  if (dec !== undefined) s = a.toLocaleString('en-US', {maximumFractionDigits:dec, minimumFractionDigits:dec});
  else if (a >= 1e6) s = (a / 1e6).toFixed(2) + 'M';
  else if (a >= 1e4) s = (a / 1e3).toFixed(1) + 'k';
  else s = Math.round(a).toLocaleString('en-US');
  return (v < 0 ? '-' : '') + sym + s;
}
const x2 = v => (v != null && isFinite(v) && v >= 0) ? v.toFixed(2) : '–';
const pct = (v, d = 1) => (v != null && isFinite(v)) ? (v * 100).toFixed(d) + '%' : '–';
const int = v => Math.round(v || 0).toLocaleString('en-US');
const initials = n => n.split(/[\s×]+/).filter(Boolean).map(x => x[0]).join('').slice(0, 2).toUpperCase();
function delta(cur, prev, invert) {
  if (!prev || !isFinite(cur / prev)) return '<span class="muted">no comparison</span>';
  const d = cur / prev - 1, good = invert ? d < 0 : d > 0;
  return `<span class="${good ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d * 100).toFixed(1)}%</span>`;
}
const marketOk = st => inMkt(S.market, st);

/* ---------------- aggregation ---------------- */
function kpis(a, b, mkt = S.market) {
  const o = {sales:0, spend:0, profit:0, orders:0, ncOrders:0, ncSales:0, addBack:0, paidSp:0, paidFc:0, paidTa:0, metaSp:0, metaFc:0, metaTa:0, metaPl:0};
  const [i0, i1] = idxRange(a, b);
  for (let i = i0; i <= i1; i++) {
    for (const [st, q] of Object.entries(D.kpi[i] || {})) {
      if (!inMkt(mkt, st)) continue; const f = k(st);
      o.sales += q[0] * f; o.spend += q[1] * f; o.profit += (q[2] || 0) * f; o.orders += q[3] || 0; o.ncOrders += q[4] || 0; o.ncSales += (q[5] || 0) * f; o.addBack += (q[6] || 0) * f;
    }
    for (const [st, q] of Object.entries(D.paid[i] || {})) {
      if (!inMkt(mkt, st)) continue; const f = k(st);
      o.paidSp += q[0] * f; o.paidFc += q[1] * f; o.paidTa += q[2] * f; o.metaSp += q[3] * f; o.metaFc += q[4] * f; o.metaTa += q[5] * f; o.metaPl += q[6] * f;
    }
  }
  // month blocks count only when the range covers the whole month; other days before the daily window come from pdays (exact days, no attribution)
  const mEndOf = m => iso(new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0))), fullM = new Set(monthIdx(a, b).filter(i => a <= D.months[i] + '-01' && b >= mEndOf(D.months[i])).map(i => D.months[i]));
  if (a < D.days[0] && D.pdays && D.pdays.length) D.pdays.forEach((d, i) => { if (d < a || d > b || fullM.has(d.slice(0, 7))) return; for (const [st, q] of Object.entries(D.pkpi[i] || {})) {
    if (!inMkt(mkt, st)) continue; const f = k(st);
    o.sales += q[0] * f; o.spend += q[1] * f; o.profit += (q[2] || 0) * f; o.orders += q[3] || 0; o.ncOrders += q[4] || 0; o.ncSales += (q[5] || 0) * f; o.noAttr = true; } });
  for (const i of monthIdx(a, b)) {
    if (D.pdays && D.pdays.length && !fullM.has(D.months[i])) continue;
    for (const [st, q] of Object.entries(D.mkpi[i] || {})) {
      if (!inMkt(mkt, st)) continue; const f = k(st);
      o.sales += q[0] * f; o.spend += q[1] * f; o.profit += (q[2] || 0) * f; o.orders += q[3] || 0; o.ncOrders += q[4] || 0; o.ncSales += (q[5] || 0) * f; o.addBack += (q[6] || 0) * f;
    }
    for (const [st, q] of Object.entries(D.mpaid[i] || {})) {
      if (!inMkt(mkt, st)) continue; const f = k(st);
      o.paidSp += q[0] * f; o.paidFc += q[1] * f; o.paidTa += q[2] * f; o.metaSp += q[3] * f; o.metaFc += q[4] * f; o.metaTa += q[5] * f; o.metaPl += q[6] * f;
    }
  }
  o.roas = o.spend ? o.sales / o.spend : 0; o.aov = o.orders ? o.sales / o.orders : 0; o.ncCpa = o.ncOrders ? o.spend / o.ncOrders : 0;
  o.r = {fc: o.paidSp ? o.paidFc / o.paidSp : 0, ta: o.paidSp ? o.paidTa / o.paidSp : 0, pl: o.metaSp ? o.metaPl / o.metaSp : 0};
  o.meta = {fc: o.metaSp ? o.metaFc / o.metaSp : 0, ta: o.metaSp ? o.metaTa / o.metaSp : 0, pl: o.metaSp ? o.metaPl / o.metaSp : 0};
  return o;
}
function adSums(a, b, mkt = S.market) {
  const key = ['ads', a, b, mkt, S.cur].join('|');
  if (memo.has(key)) return memo.get(key);
  const [i0, i1] = idxRange(a, b), m = new Map();
  for (const r of D.rows) {
    if (r[1] < i0 || r[1] > i1) continue;
    const ad = D.ads[r[0]]; if (!inMkt(mkt, ad.s)) continue;
    let o = m.get(r[0]); if (!o) { o = {ad, sp:0, pr:0, fc:0, ta:0, fco:0, im:0, cl:0, atc:0, usd:0}; m.set(r[0], o); }
    const f = k(ad.s);
    o.sp += r[2] * f; o.pr += r[3] * f; o.fc += r[4] * f; o.ta += r[5] * f; o.fco += r[6]; o.im += r[7]; o.cl += r[8]; o.atc += r[9]; o.usd += r[2] * fx(ad.s);
  }
  const mis = new Set(monthIdx(a, b));
  for (const r of D.mrows || []) {
    if (!mis.has(r[1])) continue;
    const ad = D.ads[r[0]]; if (!inMkt(mkt, ad.s)) continue;
    let o = m.get(r[0]); if (!o) { o = {ad, sp:0, pr:0, fc:0, ta:0, fco:0, im:0, cl:0, atc:0, usd:0}; m.set(r[0], o); }
    const f = k(ad.s);
    o.sp += r[2] * f; o.pr += r[3] * f; o.fc += r[4] * f; o.ta += r[5] * f; o.fco += r[6]; o.im += r[7]; o.cl += r[8]; o.atc += r[9]; o.usd += r[2] * fx(ad.s);
  }
  for (const r of D.mvrows || []) {
    if (!mis.has(r[1])) continue;
    const o = m.get(r[0]); if (!o) continue;
    const v = o.v || (o.v = {im:0, v3:0, tp:0, p25:0, p50:0, p75:0, p100:0, oc:0, cl:0});
    v.im += r[2]; v.v3 += r[3]; v.tp += r[4]; v.p25 += r[5]; v.p50 += r[6]; v.p75 += r[7]; v.p100 += r[8]; v.oc += r[9]; v.cl += r[10];
  }
  for (const r of D.vrows || []) {
    if (r[1] < i0 || r[1] > i1) continue;
    const o = m.get(r[0]); if (!o) continue;
    const v = o.v || (o.v = {im:0, v3:0, tp:0, p25:0, p50:0, p75:0, p100:0, oc:0, cl:0});
    v.im += r[2]; v.v3 += r[3]; v.tp += r[4]; v.p25 += r[5]; v.p50 += r[6]; v.p75 += r[7]; v.p100 += r[8]; v.oc += r[9]; v.cl += r[10];
  }
  const out = [...m.values()]; memo.set(key, out); return out;
}
const revOf = (o, m = S.model) => m === 'fc' ? o.fc : m === 'ta' ? o.ta : o.pr;
const ckey = ad => ad.concept_id || ad.clean || ad.n;
function concepts(a, b, mkt = S.market) {
  const key = ['c', a, b, mkt, S.cur].join('|');
  if (memo.has(key)) return memo.get(key);
  const map = new Map();
  for (const x of adSums(a, b, mkt)) {
    const ad = x.ad; if (ad.kind === 'OTHER') continue;
    const id = ckey(ad);
    let c = map.get(id);
    if (!c) { c = {key:id, kind:ad.kind, id:ad.concept_id, title:ad.title, sp:0, pr:0, fc:0, ta:0, fco:0, im:0, cl:0, atc:0, usd:0, markets:new Set(), ads:[], _top:-1}; map.set(id, c); }
    c.sp += x.sp; c.pr += x.pr; c.fc += x.fc; c.ta += x.ta; c.fco += x.fco; c.im += x.im; c.cl += x.cl; c.atc += x.atc; c.usd += x.usd;
    c.markets.add(ad.s); c.ads.push(x);
    if (x.v) { const v = c.v || (c.v = {im:0, v3:0, tp:0, p25:0, p50:0, p75:0, p100:0, oc:0, cl:0}); for (const kk in x.v) v[kk] += x.v[kk]; }
    for (const f of ['product','editor','designer','strategist','format','angle','funnel','structure','creator','hook_tactic']) if (!c[f] && ad[f]) c[f] = ad[f];
    if (ad.launched && (!c.launched || ad.launched < c.launched)) c.launched = ad.launched;
    if (x.sp > c._top) { c._top = x.sp; if (ad.th) c.thumb = ad.th; if (ad.v) { c.video = ad.v; c.dur = ad.dur; } if (ad.hook != null && c.hook === undefined) { c._hook7 = ad.hook; c._hold7 = ad.hold; } }
    if (!c.thumb && ad.th) c.thumb = ad.th; if (!c.video && ad.v) { c.video = ad.v; c.dur = ad.dur; }
  }
  const out = [...map.values()];
  for (const c of out) {
    c.r = {fc: c.sp ? c.fc / c.sp : 0, ta: c.sp ? c.ta / c.sp : 0, pl: c.sp ? c.pr / c.sp : 0};
    const v = c.v;
    c.ctr = v && v.im ? v.cl / v.im : (c.im ? c.cl / c.im : 0);
    c.lctr = v && v.im ? v.oc / v.im : null;
    c.cpm = v && v.im ? c.sp / v.im * 1000 : (c.im ? c.sp / c.im * 1000 : null);
    c.cpc = v && v.oc ? c.sp / v.oc : null;
    c.cpa = c.fco ? c.sp / c.fco : null;
    if (c.kind === 'VID' && v && v.im && v.v3) { c.hook = v.v3 / v.im; c.hold = v.tp / v.v3; c.done = v.p100 / v.im; }
    else if (c.kind === 'VID' && v && v.im) { c.hook = null; c.hold = null; }
    const ratio = c.r.pl > 0 ? c.r.fc / c.r.pl : 0;
    c.role = ratio >= 0.9 ? 'acq' : ratio <= 0.5 ? 'close' : 'bal';
  }
  memo.set(key, out); return out;
}
const ROLE = {acq:['Acquirer','green','First Click holds up: this ad starts new journeys. Scale candidate.'],
              close:['Closer','blue','C&D far above First Click: earns its credit from later clicks and views in journeys other ads started.'],
              bal:['Balanced','','Credit holds across models.']};
function benchmark(cs, m = S.model) { const sp = cs.reduce((a, c) => a + c.sp, 0); return sp ? cs.reduce((a, c) => a + revOf(c, m), 0) / sp : 0; }
function target(m = S.model) {
  if (S.target !== 'auto') return +S.target;
  const key = ['bm', S.from, S.to, S.market, m].join('|');
  if (!memo.has(key)) memo.set(key, benchmark(concepts(S.from, S.to), m));
  return memo.get(key);
}
const rc = (v, m = S.model) => !isFinite(v) || v <= 0 ? 'bad' : v >= target(m) ? 'good' : 'bad';
const minK = () => localMode() ? S.min / fx(S.market) : S.min;

/* ---------------- leaderboard ---------------- */
const LEVELS = [[0,'Thrall'],[500,'Karl'],[1500,'Huscarl'],[3500,'Jarl'],[7000,'Konungr']];
const level = xp => { let i = 0; LEVELS.forEach((L, j) => { if (xp >= L[0]) i = j; }); return {i, name:LEVELS[i][1], base:LEVELS[i][0], next:LEVELS[i + 1] ? LEVELS[i + 1][0] : null, nextName:LEVELS[i + 1] ? LEVELS[i + 1][1] : null}; };
const CLANS = {editors:{fld:'editor', kind:'VID'}, designers:{fld:'designer', kind:'IMG'}, strategists:{fld:'strategist', kind:null}};
function board(a, b, clan, mkt = S.market) {
  const key = ['b', a, b, clan, mkt, S.model, S.cur].join('|');
  if (memo.has(key)) return memo.get(key);
  const C = CLANS[clan];
  const cs = concepts(a, b, mkt).filter(c => !C.kind || c.kind === C.kind);
  const bm = benchmark(cs);
  const topC = cs.slice().sort((x, y) => revOf(y) - revOf(x))[0];
  const ppl = new Map();
  for (const c of cs) {
    const who = c[C.fld]; if (!who) continue;
    let p = ppl.get(who);
    if (!p) { p = {name:who, sp:0, rev:0, fc:0, ta:0, pl:0, usdRev:0, concepts:[], launches:0, hits:0, mvp:false}; ppl.set(who, p); }
    p.sp += c.sp; p.rev += revOf(c); p.fc += c.fc; p.ta += c.ta; p.pl += c.pr; if (isLive(c)) p.concepts.push(c);
    p.usdRev += revOf(c) * (localMode() ? fx(S.market) : 1);
    if (isNew(c, a, b)) p.launches++;
    if (c.usd >= 1000 && c.r[S.model] >= bm) p.hits++;
    if (topC && c.key === topC.key) p.mvp = true;
  }
  const out = [...ppl.values()].map(p => {
    p.xp = Math.round(p.usdRev / 100) + 25 * p.launches + 150 * p.hits + (p.mvp ? 250 : 0);
    p.r = {fc:p.sp ? p.fc / p.sp : 0, ta:p.sp ? p.ta / p.sp : 0, pl:p.sp ? p.pl / p.sp : 0};
    p.concepts.sort((x, y) => revOf(y) - revOf(x));
    return p;
  }).sort((x, y) => y.usdRev - x.usdRev || y.xp - x.xp);  // Andy 2026-11-23: rank on revenue (First Click by default), so ROAS counts
  out.forEach((p, i) => p.rank = i + 1);
  memo.set(key, out); return out;
}
function fullWeeks() { const out = []; let m = monday(D.days[0]); if (m < D.days[0]) m = addD(m, 7); while (addD(m, 6) <= D.today) { out.push([m, addD(m, 6)]); m = addD(m, 7); } return out; }
function season(clan) { const t = {}; for (const [a, b] of fullWeeks()) for (const p of board(a, b, clan)) t[p.name] = (t[p.name] || 0) + p.xp; return t; }
function streak(clan, name) { let n = 0; for (const [a, b] of fullWeeks().reverse()) { const bb = board(a, b, clan); if (bb[0] && bb[0].name === name) n++; else break; } return n; }
function allTimeSpend() {
  if (memo.has('ats')) return memo.get('ats');
  const save = S.cur; S.cur = 'USD';
  const m = new Map(concepts(MIN_DAY, D.today, 'ALL').map(c => [c.key, c]));
  S.cur = save; memo.set('ats', m); return m;
}

/* ---------------- shell ---------------- */
const ICONS = {
  hq:'<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  videos:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9l5 3-5 3z"/>',
  statics:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  board:'<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
  reports:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  production:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  markets:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  rookies:'<path d="M12 2l2.9 6.9L22 10l-5.5 4.7L18 22l-6-3.6L6 22l1.5-7.3L2 10l7.1-1.1z"/>',
  road:'<path d="M4 20L10 4M20 20L14 4M12 6v2M12 11v2M12 16v2"/>',
  insights:'<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  guide:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01"/>'
};
ICONS.health = '<path d="M3 12h4l2-5 4 10 2-5h6"/>';
ICONS.bonus = '<circle cx="12" cy="12" r="9"/><path d="M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2s1.3 1.8 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.6-.6-3-1.6M12 6.5v11"/>';
ICONS.trybe = '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 4l2 2 4-4"/><path d="M17 11h4M19 9v4"/>';
ICONS.conv = '<path d="M3 4h18l-7 8v6l-4 2v-8z"/>';
ICONS.copy = '<path d="M4 5h16M4 10h16M4 15h10"/><path d="M15 19l2 2 4-4"/>';
const PAGES = [['hq','HQ overview'],['videos','Top videos'],['statics','Top statics'],['board','Leaderboard'],['reports','Editor reports'],['bonus','Bonus cards'],['production','Production'],['trybe','Trybe creators'],['copy','Copy bank'],['markets','Markets'],['conv','Website conversion'],['health','Business health'],
               ['rookies','Rookies'],['road','Road to $10k'],['insights','Creative insights'],['guide','How to read this']];

function buildShell() {
  $('#nav').innerHTML = PAGES.filter(([p]) => canSee(p)).map(([p, l]) => `<button class="nav-item" data-p="${p}"><svg viewBox="0 0 24 24">${ICONS[p]}</svg>${l}</button>` +
    (p === 'health' ? HTABS.map(([v, t]) => `<button class="nav-sub" data-p="health" data-ht="${v}">${t}</button>`).join('') : '')).join('');
  $('#nav').onclick = e => { const b = e.target.closest('[data-p]'); if (b) { S.page = b.dataset.p; if (b.dataset.ht) S.ht = b.dataset.ht; $('#side').classList.remove('open'); $('#drawer').classList.contains('open') || $('#scrim').classList.remove('open'); render(); window.scrollTo(0, 0); } };
  seg('#cMarket', ['ALL', 'XDE', ...D.stores.map(s => s.code)].map(c => [c, (FLAGS[c] || '') + ' ' + (c === 'ALL' ? 'All' : c === 'XDE' ? 'All but DE' : c)]), 'market', () => { if (isAgg(S.market)) S.cur = 'USD'; });
  seg('#cModel', Object.entries(MODELS), 'model');
  const mi = $('#cMin'); mi.value = S.min; $('#cMinV').textContent = '$' + S.min;
  mi.oninput = () => { S.min = +mi.value; $('#cMinV').textContent = '$' + S.min; render(); };
  $('#cTarget').value = S.target; $('#cTarget').onchange = e => { S.target = e.target.value; render(); };
  $('#genAt').textContent = 'Synced ' + new Date(D.generated).toLocaleString('en-GB', {dateStyle:'medium', timeStyle:'short'});
  $('#shareBtn').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(location.href); $('#shareBtn').textContent = 'Copied ✓'; setTimeout(() => $('#shareBtn').textContent = 'Copy link to this view', 1500); };
  $('#menuBtn').onclick = () => { const o = $('#side').classList.toggle('open'); $('#scrim').classList.toggle('open', o || $('#drawer').classList.contains('open')); };
  $('#roleTag').textContent = ROLE_NAME[ACCESS] + ' access';
  $('#logoutBtn').onclick = () => { LS('nkhub.pass', null); location.hash = ''; location.reload(); };
  /* tap outside (or Escape) closes the phone menu and any open panel (Andy 2026-11-11) */
  $('#scrim').onclick = closeAll;
}
function seg(sel, opts, key, after) {
  const el = $(sel);
  el.innerHTML = opts.map(([v, l]) => `<button data-v="${v}">${l}</button>`).join('');
  el.onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled) return; S[key] = b.dataset.v; after && after(); render(); };
}
function syncControls() {
  for (const [sel, key] of [['#cMarket','market'],['#cModel','model']]) for (const b of $(sel).children) b.classList.toggle('on', b.dataset.v === S[key]);
  for (const b of $('#nav').children) b.classList.toggle('active', b.dataset.ht ? S.page === 'health' && (S.ht || 'overview') === b.dataset.ht : b.dataset.p === S.page);
  const h = new URLSearchParams({p:S.page, r:S.preset, m:S.market, a:S.model, min:S.min, t:S.target});
  if (S.preset === 'custom') { h.set('from', S.from); h.set('to', S.to); }
  if (S.cmp && S.cmp !== 'prev') { h.set('c', S.cmp); if (S.cmp === 'custom') { h.set('cf', S.cfrom); h.set('ct', S.cto); } }
  history.replaceState(null, '', '#' + h.toString());
}
function readHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('p') && PAGES.some(p => p[0] === h.get('p')) && canSee(h.get('p'))) S.page = h.get('p');
  if (h.get('r')) S.preset = h.get('r');
  if (S.preset === 'custom' && h.get('from') && h.get('to')) { S.from = h.get('from'); S.to = h.get('to'); }
  if (h.get('m')) S.market = h.get('m');
  if (h.get('a') && MODELS[h.get('a')]) S.model = h.get('a');
  if (h.get('min')) S.min = +h.get('min');
  if (h.get('t')) S.target = h.get('t');
  if (h.get('c')) { S.cmp = h.get('c'); S.cfrom = h.get('cf'); S.cto = h.get('ct'); }
}
function applyPreset() { if (S.preset !== 'custom') [S.from, S.to] = presetRange(S.preset); }
function rangeBar(extra) {
  const [ca, cb] = compareRange(S.from, S.to), pl = (PRESETS.find(x => x[0] === S.preset) || [0, 'Custom'])[1], span = nDays(S.from, S.to);
  const early = !['production','conv','health','trybe'].includes(S.page) && partialMonths(S.from, S.to) ? ` · before ${fmtD(D.days[0])} the hub counts whole months` : '';
  const noC = S.page !== 'health' && S.page !== 'conv' && S.page !== 'trybe' && ca && ca < MIN_DAY && S.page !== 'markets' ? ' · no data that far back to compare with' : '';
  const yr = (x, y) => x.slice(0, 4) !== y.slice(0, 4) || x.slice(0, 4) !== D.today.slice(0, 4) ? fRange(x, y) : fmtD(x) === fmtD(y) ? fmtD(x) : `${fmtD(x)} – ${fmtD(y)}`;
  return `<div class="rangebar"><div class="seg" id="rPre">${QUICK.map(v => `<button data-v="${v}" class="${S.preset === v ? 'on' : ''}">${PRESETS.find(x => x[0] === v)[1]}</button>`).join('')}</div>
    <button class="dp-btn hdp" id="dpBtn"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg><span><small>${pl} · ${span} day${span > 1 ? 's' : ''}</small><b>${yr(S.from, S.to)}</b></span><i>▾</i></button>
    <button class="dp-btn hdp cmpb" id="cmpBtn"><svg viewBox="0 0 24 24"><path d="M7 7h11l-3-3M17 17H6l3 3"/></svg><span><small>Compared with · ${cmpName()}</small><b>${ca ? yr(ca, cb) : 'Off'}</b></span><i>▾</i></button>
    ${extra || ''}<span class="cmp">${S.page === 'health' || S.page === 'trybe' ? '' : mName(S.market, 'all markets')}${noC}${early}</span></div>`;
}
const DP = {a:null, b:null, hover:null, view:null, cfg:null};
const dpMin = () => (DP.cfg && DP.cfg.min) || MIN_DAY;
function ym(s) { return s.slice(0, 7); }
function addM(m, n) { const d = P(m + '-01'); d.setUTCMonth(d.getUTCMonth() + n); return iso(d).slice(0, 7); }
function dpMonth(m) {
  const first = P(m + '-01'), off = (first.getUTCDay() + 6) % 7, days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  let cells = ['M','T','W','T','F','S','S'].map(x => `<div class="wd">${x}</div>`).join('');
  for (let i = 0; i < off; i++) cells += '<div class="d out"></div>';
  const lo = DP.a, hi = DP.b || (DP.a && DP.hover ? DP.hover : null);
  const [r0, r1] = lo && hi ? (lo <= hi ? [lo, hi] : [hi, lo]) : [lo, lo];
  for (let d = 1; d <= days; d++) {
    const ds = `${m}-${String(d).padStart(2, '0')}`, dis = ds < dpMin() || ds > D.today;
    const cls = ['d', dis ? 'dis' : '', ds === r0 ? 's' : '', ds === r1 ? 'e' : '', r0 && r1 && ds > r0 && ds < r1 ? 'in' : '', ds === D.today ? 'today' : ''].join(' ');
    cells += `<div class="${cls}" data-d="${dis ? '' : ds}">${d}</div>`;
  }
  return `<div class="dp-m"><h5>${P(m + '-01').toLocaleDateString('en-GB', {month:'long', year:'numeric', timeZone:'UTC'})}</h5><div class="dp-g">${cells}</div></div>`;
}
function dpDraw() {
  const el = $('#dp'), right = addM(DP.view, 1);
  const txt = '';
  const C = DP.cfg;
  el.innerHTML = `<div class="dp-pre">${C.title ? `<div class="dp-tt">${C.title}</div>` : ''}${C.presets.map(([v, l]) => v === '-' ? '<hr>' : `<button data-p="${v}" class="${C.cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="dp-main"><div class="dp-nav"><button id="dpPrev" ${DP.view <= ym(dpMin()) ? 'disabled' : ''}>‹</button><button id="dpNext" ${right >= ym(D.today) ? 'disabled' : ''}>›</button></div>
    <div class="dp-months">${dpMonth(DP.view)}${dpMonth(right)}</div>
    <div class="dp-foot"><span id="dpTxt">${txt}</span><span><button class="btn ghost sm" id="dpCancel">Cancel</button> <button class="btn sm" id="dpApply">Apply</button></span></div></div>`;
  el.querySelectorAll('[data-p]').forEach(bt => bt.onclick = () => { C.pick(bt.dataset.p); dpClose(); render(); });
  el.querySelectorAll('.d[data-d]').forEach(c => {
    if (!c.dataset.d) return;
    c.addEventListener('mousedown', e => { e.preventDefault(); const d = c.dataset.d; if (!DP.a || DP.b) { DP.a = d; DP.b = null; DP.hover = null; } else { DP.b = d; } dpPaint(); });
    c.addEventListener('mouseenter', () => { if (DP.a && !DP.b) { DP.hover = c.dataset.d; dpPaint(); } });
  });
  $('#dpPrev').onclick = () => { DP.view = addM(DP.view, -1); dpDraw(); };
  $('#dpNext').onclick = () => { DP.view = addM(DP.view, 1); dpDraw(); };
  $('#dpCancel').onclick = dpClose;
  $('#dpApply').onclick = () => { if (!DP.a || !DP.b) return; const [x, y] = DP.a <= DP.b ? [DP.a, DP.b] : [DP.b, DP.a]; C.apply(x, y); dpClose(); render(); };
  dpPaint();
}
function dpPaint() {
  const el = $('#dp'); if (!el) return;
  const lo = DP.a, hi = DP.b || DP.hover || null;
  const [r0, r1] = lo && hi ? (lo <= hi ? [lo, hi] : [hi, lo]) : [lo, lo];
  el.querySelectorAll('.d[data-d]').forEach(c => { const d = c.dataset.d; if (!d) return;
    c.classList.toggle('s', d === r0); c.classList.toggle('e', d === r1); c.classList.toggle('in', !!(r0 && r1 && d > r0 && d < r1)); });
  const [x, y] = DP.a && DP.b ? (DP.a <= DP.b ? [DP.a, DP.b] : [DP.b, DP.a]) : [DP.a, null];
  $('#dpTxt').textContent = !DP.a ? 'Pick a start date' : !DP.b ? `${fmtD(DP.a)} – now pick an end date` : `${fmtD(x)} – ${fmtD(y)} · ${nDays(x, y)} days`;
  const ap = $('#dpApply'); ap.style.opacity = DP.a && DP.b ? 1 : .5;
}
const hubDP = () => ({title:'Date range', presets:PRESETS, cur:S.preset, a:S.from, b:S.to, min:pageMin(), pick:v => { S.preset = v; S.hg = null; S.tyg = null; applyPreset(); },
  apply:(x, y) => { const match = PRESETS.find(([v]) => v !== '-' && v !== 'all' && presetRange(v).join() === x + ',' + y); S.preset = match ? match[0] : 'custom'; S.from = x; S.to = y; S.hg = null; S.tyg = null; }});
function dpOpen(btn, cfg) {
  let el = $('#dp'); if (!el) { el = document.createElement('div'); el.id = 'dp'; document.body.appendChild(el); }
  DP.cfg = cfg || hubDP(); DP.btn = btn;
  DP.a = DP.cfg.a; DP.b = DP.cfg.b; DP.hover = null; DP.view = addM(ym(DP.cfg.b || D.today), -1); if (DP.view < ym(dpMin())) DP.view = ym(dpMin());
  dpDraw(); el.classList.add('open');
  const r = btn.getBoundingClientRect(), w = el.offsetWidth;
  el.style.top = Math.min(r.bottom + 8, innerHeight - el.offsetHeight - 8) + 'px';
  el.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  setTimeout(() => document.addEventListener('mousedown', dpOutside), 0);
}
function dpOutside(e) { const el = $('#dp'); if (el && !el.contains(e.target) && !(DP.btn && DP.btn.contains(e.target))) dpClose(); }
function dpClose() { const el = $('#dp'); if (el) el.classList.remove('open'); document.removeEventListener('mousedown', dpOutside); }
function wireRange() {
  const pre = $('#rPre'); if (!pre) return;
  pre.onclick = e => { const b = e.target.closest('button'); if (!b) return; S.preset = b.dataset.v; S.hg = null; S.tyg = null; applyPreset(); render(); };
  const tog = (el, cfg) => { if (el) el.onclick = e => { const d = $('#dp'); if (d && d.classList.contains('open') && DP.btn === e.currentTarget) dpClose(); else dpOpen(e.currentTarget, cfg()); }; };
  tog($('#dpBtn'), hubDP);
  tog($('#cmpBtn'), () => { const [x, y] = compareRange(S.from, S.to);
    return {title:'Compare with', presets:S.page === 'health' ? CMPS_H : CMPS, cur:S.cmp || 'prev', a:x || S.from, b:y || S.to, min:S.page === 'health' ? pageMin() : '2025-01-01', pick:v => { S.cmp = v; }, apply:(p0, p1) => { S.cmp = 'custom'; S.cfrom = p0; S.cto = p1; }}; });
}
/* data freshness + owner-only refresh (Andy, 2026-11-10) */
const agoTxt = iso => { const m = Math.round((Date.now() - new Date(iso)) / 6e4); return m < 60 ? m + ' min ago' : m < 2880 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
function freshBar() {
  const g = D.generated, t = new Date(g).toLocaleString('en-GB', {weekday:'short', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'});
  const stale = (Date.now() - new Date(g)) / 36e5 > 26;
  const can = ACCESS === 'owner' && HL && HL.ctl && HL.ctl.topic;
  return `<div class="freshbar ${stale ? 'stale' : ''}"><span class="dot"></span>Data pulled <b>${t}</b> <span class="muted">(${agoTxt(g)})</span>${stale ? ' · <span class="bad">older than a day</span>' : ''}
    ${can ? `<button class="btn ghost sm" id="refreshBtn">↻ Refresh now</button><span class="muted" id="refreshSt"></span>` : ''}</div>`;
}
const RF = {asked:0, timer:null};
async function refreshStatus() {
  const el = $('#refreshSt'); if (!el || !HL || !HL.ctl) return;
  let msgs = [];
  try { const t = await (await fetch(`https://ntfy.sh/${HL.ctl.topic}/json?poll=1&since=3h`, {cache:'no-store'})).text(); msgs = t.trim().split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(m => m.event === 'message'); } catch (e) { return; }
  const st = msgs.filter(m => m.message !== 'refresh').pop(), when = m => new Date(m.time * 1000).toLocaleTimeString('en-GB', {hour:'2-digit', minute:'2-digit'});
  if (st && st.message.startsWith('started')) { el.textContent = `refreshing since ${when(st)}, takes about 10 to 20 min`; return poll(); }
  if (st && st.message === 'done' && st.time * 1000 > new Date(D.generated).getTime() + 60e3) { el.textContent = 'new data ready, reloading'; return setTimeout(() => location.reload(), 1500); }
  if (st && st.message.startsWith('failed')) el.textContent = `last refresh failed at ${when(st)}: ${st.message.slice(7)}`;
  else if (RF.asked && Date.now() - RF.asked > 90e3) el.textContent = 'requested, but the Mac that runs the refresh has not answered (asleep or offline?)';
  else if (RF.asked) { el.textContent = 'requested, waiting for the Mac to start'; return poll(); }
  else el.textContent = '';
}
function poll() { clearTimeout(RF.timer); RF.timer = setTimeout(refreshStatus, 20000); }
function wireFresh() {
  const b = $('#refreshBtn'); if (!b) return;
  b.onclick = async () => { b.disabled = true; RF.asked = Date.now(); $('#refreshSt').textContent = 'requested, waiting for the Mac to start';
    try { await fetch(`https://ntfy.sh/${HL.ctl.topic}`, {method:'POST', body:'refresh'}); } catch (e) { $('#refreshSt').textContent = 'could not send the request'; }
    poll(); };
  refreshStatus();
}
function head(kicker, title) {
  return freshBar() + `<div class="page-head"><div><div class="kicker">${kicker}</div><h1>${title}</h1></div>
    <div class="meta">${FLAGS[S.market]} ${mName(S.market)} · ROAS: <b style="color:var(--gold)">${MODELS[S.model]}</b> · ${curCode()}</div></div>` + rangeBar();
}
const afterRender = [];
function render() {
  if (S.preset !== 'custom') applyPreset();
  Object.values(charts).forEach(c => c.destroy()); for (const kk in charts) delete charts[kk];
  syncControls();
  const v = $('#view');
  v.innerHTML = ({hq:pHQ, videos:() => pCreatives('VID'), statics:() => pCreatives('IMG'), board:pBoard, reports:pReports, bonus:pBonus, health:pHealth, production:pProduction, trybe:pTrybe, copy:pCopy, markets:pMarkets, conv:pConv, rookies:pRookies,
                  road:pRoad, insights:pInsights, guide:pGuide}[canSee(S.page) ? S.page : 'hq'] || pHQ)();
  wireRange();
  wireFresh();
  wireCards(v);
  v.querySelectorAll('[data-go]').forEach(el => el.onclick = () => { S.page = el.dataset.go; if (el.dataset.b) S.board = el.dataset.b; render(); window.scrollTo(0, 0); });
  afterRender.forEach(f => f()); afterRender.length = 0;
}
function wireCards(root) {
  root.querySelectorAll('[data-c]').forEach(el => el.onclick = () => openConcept(el.dataset.c));
  root.querySelectorAll('.cr').forEach(el => {
    const vid = el.querySelector('video'); if (!vid) return;
    el.onmouseenter = () => { if (!vid.src) { vid.src = vid.dataset.src; } vid.play().then(() => vid.classList.add('ready')).catch(() => {}); };
    el.onmouseleave = () => { vid.pause(); };
  });
}

/* ---------------- cards ---------------- */
function roas3(r) {
  return `<div class="roas3">${['fc','ta','pl'].map(m => `<div class="${m === S.model ? 'lead' : ''}"><b class="${rc(r[m], m)}">${x2(r[m])}</b><span>${m === 'fc' ? 'First click' : m === 'ta' ? 'Triple' : 'C&amp;D'}</span></div>`).join('')}</div>`;
}
const durS = d => d ? (d >= 60 ? Math.floor(d / 60) + ':' + String(d % 60).padStart(2, '0') : '0:' + String(d).padStart(2, '0')) : '';
function card(c, rank) {
  const role = ROLE[c.role];
  const who = c.kind === 'VID' ? [c.editor && '✂ ' + c.editor, c.strategist && '♟ ' + c.strategist] : [c.designer && '✎ ' + c.designer, c.strategist && '♟ ' + c.strategist];
  const isV = c.kind === 'VID' && c.video;
  return `<div class="card cr" data-c="${esc(c.key)}">
    <div class="thumb" style="background-image:url('${esc(c.thumb || '')}')">
      ${isV ? `<video muted loop playsinline preload="none" data-src="${esc(c.video)}"></video><div class="play"></div>${c.dur ? `<span class="dur">${durS(+c.dur)}</span>` : ''}` : ''}
      ${rank ? `<span class="rank">#${rank}</span>` : ''}
      <div class="badges">${isNew(c, S.from, S.to) ? '<span class="pill gold">NEW</span>' : ''}<span class="pill ${role[1]}" title="${esc(role[2])}">${role[0]}</span></div></div>
    <div class="body"><div class="id">${esc(c.id || '')} ${c.product ? '· ' + esc(c.product) : ''}</div>
      <div class="ttl" title="${esc(c.title)}">${esc(c.title)}</div>
      <div class="who">${who.filter(Boolean).map(esc).join(' · ') || '<span class="muted">no names in ad name</span>'}</div>
      ${roas3(c.r)}
      <div class="stats"><span>Spend <b>${money(c.sp)}</b></span><span>${MODELS[S.model]} rev <b>${money(revOf(c))}</b></span></div>
      <div class="vm">${c.kind === 'VID' ? `<div><span>Hook</span><b>${pct(c.hook, 0)}</b></div><div><span>Hold</span><b>${pct(c.hold, 0)}</b></div>` : `<div><span>CPM</span><b>${c.cpm != null ? money(c.cpm, 0) : '–'}</b></div><div><span>CTR</span><b>${pct(c.ctr)}</b></div>`}<div><span>Link CTR</span><b>${pct(c.lctr)}</b></div></div>
      <div class="stats"><span>${c.cpa ? 'FC CPA <b>' + money(c.cpa, 0) + '</b>' : ''}</span><span class="mkts">${[...c.markets].map(m => FLAGS[m]).join('')}</span></div>
    </div></div>`;
}

/* ---------------- HQ ---------------- */
function pHQ() {
  const [a, b] = R(), [ca, cb] = compareRange(a, b);
  const o = kpis(a, b), p = kpis(ca, cb);
  const kp = (lbl, val, d, cls = '', tip = '') => `<div class="card kpi"><div class="lbl" title="${esc(tip)}">${lbl}</div><div class="val num ${cls}">${val}</div><div class="delta">${d}</div></div>`;
  const cs = concepts(a, b), mk = minK();
  const top = kind => cs.filter(c => c.kind === kind).sort((x, y) => y.sp - x.sp)[0];
  const bv = top('VID'), bs = top('IMG');
  const ed = board(a, b, 'editors')[0], de = board(a, b, 'designers')[0], stg = board(a, b, 'strategists')[0];
  const adCard = (c, t) => !c ? '' : `<div class="card champ" data-c="${esc(c.key)}"><div class="ch-thumb" style="background-image:url('${esc(c.thumb || '')}')">${c.kind === 'VID' && c.video ? '<div class="play"></div>' : ''}<span class="ch-tag">${t}</span></div>
    <div class="ch-body"><div class="ch-id">${esc(c.id || '')}${c.product ? ' · ' + esc(c.product) : ''}</div><div class="ch-name">${esc(c.title)}</div>
    <div class="ch-stats"><div><span>Spend</span><b>${money(c.sp)}</b></div><div><span>ROAS</span><b class="${rc(c.r[S.model])}">${x2(c.r[S.model])}</b></div><div><span>Revenue</span><b>${money(revOf(c))}</b></div></div>
    <div class="ch-who">${c.kind === 'VID' ? `Hook ${pct(c.hook, 0)} · Hold ${pct(c.hold, 0)} · ` : ''}Link CTR ${pct(c.lctr)}</div>
    <div class="ch-who">${esc([c.editor || c.designer, c.strategist].filter(Boolean).join(' · '))}</div></div></div>`;
  const pCard = (p, t, bt) => !p ? '' : `<div class="card champ" data-go="board" data-b="${bt}"><div class="ch-shield"><div class="ch-av">${esc(initials(p.name))}</div><span class="ch-tag">${t}</span></div>
    <div class="ch-body"><div class="ch-id">${int(p.xp)} XP</div><div class="ch-name">${esc(p.name)}</div>
    <div class="ch-stats"><div><span>Spend</span><b>${money(p.sp)}</b></div><div><span>ROAS</span><b class="${rc(p.r[S.model])}">${x2(p.r[S.model])}</b></div><div><span>Revenue</span><b>${money(p.rev)}</b></div></div>
    <div class="ch-who">${p.concepts.length} concepts live · ${p.hits} hits</div></div></div>`;
  let h = head(REV ? 'Performance & growth' : 'Creative performance', 'HQ overview');
  if (REV) h += `<div class="grid kpis hero">
    ${kp('Revenue', money(o.sales), delta(o.sales, p.sales))}
    ${kp('Ad spend', money(o.spend), delta(o.spend, p.spend))}
    ${kp(MODELS[S.model] + ' ROAS', x2(o.r[S.model]), delta(o.r[S.model], p.r[S.model]), rc(o.r[S.model]), 'Paid channels. C&amp;D = Clicks &amp; Deterministic Views, Meta.')}
    ${UNL ? kp('Net profit', money(o.profit), delta(o.profit, p.profit), o.profit >= 0 ? 'good' : 'bad', 'AU adds back its custom expenses') : ''}
  </div>
  <div id="moreK" class="${S.more ? '' : 'hidden'}"><div class="grid kpis" style="margin-top:14px">
    ${kp('Blended ROAS', x2(o.roas), delta(o.roas, p.roas))}
    ${kp('First Click ROAS', x2(o.r.fc), delta(o.r.fc, p.r.fc), rc(o.r.fc, 'fc'))}
    ${kp('Triple ROAS', x2(o.r.ta), delta(o.r.ta, p.r.ta), rc(o.r.ta, 'ta'))}
    ${kp('Meta C&amp;D ROAS', x2(o.r.pl), delta(o.r.pl, p.r.pl))}
    ${UNL ? kp('Orders', int(o.orders), delta(o.orders, p.orders)) + kp('AOV', money(o.aov, 0), delta(o.aov, p.aov)) + kp('New-customer CPA', money(o.ncCpa, 0), delta(o.ncCpa, p.ncCpa, true)) : ''}
  </div>${UNL ? `<div class="note">Net profit is Triple Whale's, with Australia's custom expenses added back (${money(o.addBack)} in this range).</div>` : ''}</div>
  <button class="btn ghost sm more-btn" id="moreBtn">${S.more ? 'Show less' : 'Show all numbers'}</button>`;
  h += `
  <h2 class="sec">Champions <small>${fmtD(a)} – ${fmtD(b)} · ads ranked by spend</small></h2>
  <div class="grid champs">${adCard(bv, '🏆 Top video')}${canSee('statics') ? adCard(bs, '🖼 Top static') : ''}${pCard(ed, '✂ Top editor', 'editors')}${pCard(de, '🎨 Top designer', 'designers')}${pCard(stg, '♟ Top strategist', 'strategists')}</div>
  `;
  if (REV) h += `<h2 class="sec">Markets</h2>${marketTable(a, b, ca, cb)}
  <h2 class="sec">Trend <small>by week, ${mName(S.market, 'all markets')}</small></h2>
  <div class="card chart-card"><div class="chart-top"><div class="tabs-mini" id="trTabs">${[['rev','Revenue'],['sp','Spend'],['roas','ROAS']].concat(UNL ? [['profit','Net profit']] : []).map(([v, l]) => `<button data-v="${v}" class="${S.trend === v ? 'on' : ''}">${l}</button>`).join('')}</div>
  ${S.trend === 'roas' ? '<div class="legend" style="margin:0"><span><i style="background:var(--c-fc)"></i>First Click</span><span><i style="background:var(--c-ta)"></i>Triple</span><span><i style="background:var(--c-pl)"></i>C&amp;D (dashed)</span></div>' : ''}</div>
  <div class="chart-wrap" style="height:260px"><canvas id="chTr"></canvas></div><div class="note">The current week is still running (marked *).</div></div>`;
  if (REV) afterRender.push(() => {
    $('#moreBtn').onclick = () => { S.more = !S.more; render(); };
    $('#trTabs').onclick = e => { const bt = e.target.closest('button'); if (bt) { S.trend = bt.dataset.v; render(); } };
    document.querySelectorAll('[data-mk]').forEach(tr => tr.onclick = () => { S.market = tr.dataset.mk; render(); });
    trendChart();
  });
  return h;
}
function marketTable(a, b, ca, cb) {
  const save = S.market;
  const rows = D.stores.map(st => { const o = kpis(a, b, st.code), p = kpis(ca, cb, st.code); return {st, o, p}; }).filter(r => r.o.sales > 0 || r.o.spend > 50);
  S.market = save;
  const wd = (c, p) => !p ? '' : `<span class="${c >= p ? 'up' : 'down'}" style="font-size:11px;margin-left:4px">${c >= p ? '▲' : '▼'}${Math.abs((c / p - 1) * 100).toFixed(0)}%</span>`;
  return `<div class="tbl-wrap"><table><thead><tr><th>Market</th><th>Revenue</th><th>Spend</th><th>${MODELS[S.model]} ROAS</th>${UNL ? '<th>Net profit</th>' : ''}</tr></thead><tbody>
  ${rows.map(({st, o, p}) => `<tr style="cursor:pointer" data-mk="${st.code}"><td><span class="flag">${FLAGS[st.code]}</span>${st.name}</td>
    <td class="num">${money(o.sales)}${wd(o.sales, p.sales)}</td><td class="num">${money(o.spend)}</td>
    <td class="num ${rc(o.r[S.model])}">${x2(o.r[S.model])}${wd(o.r[S.model], p.r[S.model])}</td>${UNL ? `<td class="num ${o.profit < 0 ? 'bad' : ''}">${money(o.profit)}</td>` : ''}</tr>`).join('')}
  </tbody></table></div><div class="note">Click a market to focus the hub on it.</div>`;
}
function trendChart() {
  if (S.trend === 'profit' && !UNL) S.trend = 'rev';
  const weeks = []; let m = monday(D.days[0]); if (m < D.days[0]) m = addD(m, 7);
  while (m <= D.today) { weeks.push([m, addD(m, 6) > D.today ? D.today : addD(m, 6), addD(m, 6) > D.today]); m = addD(m, 7); }
  const ks = weeks.map(([a, b]) => kpis(a, b));
  const labels = weeks.map(([a, , part]) => fmtD(a) + (part ? '*' : ''));
  const base = {responsive:true, maintainAspectRatio:false, interaction:{mode:'index', intersect:false},
    plugins:{legend:{display:false}, tooltip:{backgroundColor:'#1b1b1f', borderColor:'#36363e', borderWidth:1, padding:10}},
    scales:{x:{grid:{display:false}, ticks:{color:'#8a8a94', font:{size:11, family:'Poppins'}}}, y:{grid:{color:'#2a2a31'}, border:{display:false}, ticks:{color:'#8a8a94', font:{size:11, family:'Poppins'}}}}};
  if (S.trend === 'roas') {
    charts.tr = new Chart($('#chTr'), {type:'line', data:{labels, datasets:[
      {label:'First Click', data:ks.map(o => +o.r.fc.toFixed(2)), borderColor:'#b38b33', backgroundColor:'#b38b33', borderWidth:2, pointRadius:4, tension:.25},
      {label:'Triple', data:ks.map(o => +o.r.ta.toFixed(2)), borderColor:'#3a80c4', backgroundColor:'#3a80c4', borderWidth:2, pointRadius:4, tension:.25},
      {label:'C&D', data:ks.map(o => +o.r.pl.toFixed(2)), borderColor:'#cf4640', backgroundColor:'#cf4640', borderWidth:2, borderDash:[5, 4], pointRadius:4, tension:.25}]}, options:base});
  } else {
    const f = {rev:o => o.sales, sp:o => o.spend, profit:o => o.profit}[S.trend], lbl = {rev:'Revenue', sp:'Spend', profit:'Net profit'}[S.trend];
    charts.tr = new Chart($('#chTr'), {type:'bar', data:{labels, datasets:[{label:lbl, data:ks.map(f), backgroundColor:weeks.map(w => w[2] ? '#c7b48b55' : '#c7b48b'), borderRadius:4, maxBarThickness:40}]},
      options:{...base, scales:{...base.scales, y:{...base.scales.y, ticks:{...base.scales.y.ticks, callback:v => money(v)}}}, plugins:{...base.plugins, tooltip:{...base.plugins.tooltip, callbacks:{label:c => lbl + ': ' + money(c.raw, 0)}}}}});
  }
}

/* ---------------- creatives ---------------- */
function pCreatives(kind) {
  const isV = kind === 'VID', [a, b] = R(), mk = minK();
  let h = head(isV ? 'What is winning on video' : 'What is winning on static', isV ? 'Top videos' : 'Top statics');
  const all = concepts(a, b).filter(c => c.kind === kind);
  const products = [...new Set(all.map(c => c.product).filter(Boolean))].sort();
  const people = [...new Set(all.map(c => isV ? c.editor : c.designer).filter(Boolean))].sort();
  h += `<div class="toolbar">
    <select id="fMkt"><option value="ALL">🌍 All countries combined</option><option value="XDE" ${S.market === 'XDE' ? 'selected' : ''}>🌍 All countries except Germany</option>${D.stores.map(s => `<option value="${s.code}" ${S.market === s.code ? 'selected' : ''}>${FLAGS[s.code]} ${s.name}</option>`).join('')}</select>
    <select id="fSort"><option value="sp">Sort: spend</option><option value="roas">Sort: ${MODELS[S.model]} ROAS</option><option value="rev">Sort: ${MODELS[S.model]} revenue</option>${isV ? '<option value="hook">Sort: hook rate</option><option value="hold">Sort: hold rate</option>' : ''}<option value="lctr">Sort: link CTR</option><option value="ctr">Sort: CTR</option><option value="cpm">Sort: lowest CPM</option><option value="new">Sort: newest launch</option></select>
    <select id="fProd"><option value="">All products</option>${products.map(p => `<option>${esc(p)}</option>`).join('')}</select>
    <select id="fWho"><option value="">All ${isV ? 'editors' : 'designers'}</option>${people.map(p => `<option>${esc(p)}</option>`).join('')}</select>
    <input type="search" id="fQ" placeholder="Search name, ID, angle..."></div><div id="crList"></div>`;
  if (isAgg(S.market)) {
    h += `<h2 class="sec">Best ${isV ? 'video' : 'static'} per country <small>${MODELS[S.model]} ROAS, min $${S.min} spend</small></h2><div class="grid strip">`;
    for (const st of D.stores.filter(x => inMkt(S.market, x.code))) {
      const c = concepts(a, b, st.code).filter(x => x.kind === kind && x.usd >= S.min).sort((x, y) => y.r[S.model] - x.r[S.model])[0];
      h += c ? `<div class="card mk" data-c="${esc(c.key)}" data-st="${st.code}"><div class="thumb" style="background-image:url('${esc(c.thumb || '')}')"></div><div class="body"><div class="m">${FLAGS[st.code]} ${st.code}</div><div class="ttl">${esc((c.id || '') + ' ' + c.title)}</div><div class="s"><span class="${rc(c.r[S.model])}">${x2(c.r[S.model])}</span> ${MODELS[S.model]} · ${money(c.sp)}</div></div></div>`
             : `<div class="card mk"><div class="body"><div class="m">${FLAGS[st.code]} ${st.code}</div><div class="s">Nothing over the min spend</div></div></div>`;
    }
    h += '</div>';
  }
  afterRender.push(() => {
    $('#fMkt').onchange = e => { S.market = e.target.value; if (isAgg(S.market)) S.cur = 'USD'; render(); };
    const draw = () => {
      const sort = $('#fSort').value, prod = $('#fProd').value, who = $('#fWho').value, q = $('#fQ').value.toLowerCase();
      let cs = all.filter(c => c.sp >= mk && (!prod || c.product === prod) && (!who || (isV ? c.editor : c.designer) === who));
      if (q) cs = cs.filter(c => (c.key + ' ' + c.title + ' ' + (c.angle || '') + ' ' + (c.format || '') + ' ' + c.ads.map(x => x.ad.n).join(' ')).toLowerCase().includes(q));
      const f = {roas:c => c.r[S.model], rev:c => revOf(c), sp:c => c.sp, ctr:c => c.ctr || 0, lctr:c => c.lctr || 0, hook:c => c.hook || 0, hold:c => c.hold || 0, cpm:c => c.cpm ? -c.cpm : -1e9, new:c => c.launched || ''}[sort];
      cs.sort((x, y) => f(y) > f(x) ? 1 : f(y) < f(x) ? -1 : 0);
      $('#crList').innerHTML = cs.length ? `<div class="grid gallery">${cs.slice(0, 60).map((c, i) => card(c, i + 1)).join('')}</div><div class="note">${cs.length} concepts over $${S.min} spend, ${S.market === 'ALL' ? 'every country combined' : S.market === 'XDE' ? 'every country except Germany' : S.market + ' only'}. ${isV ? 'Hover a card to preview, click to watch with sound. ' : ''}Green = ROAS at or above ${S.target === 'auto' ? 'the account average' : S.target} (${x2(target())}).</div>`
        : '<div class="empty">Nothing matches. Lower the min spend in the control panel or widen the dates.</div>';
      wireCards($('#crList'));
    };
    ['#fSort','#fProd','#fWho'].forEach(s => $(s).onchange = draw); $('#fQ').oninput = draw;
    document.querySelectorAll('.strip [data-st]').forEach(el => el.onclick = () => openConcept(el.dataset.c, el.dataset.st));
    draw();
  });
  return h;
}

/* ---------------- leaderboard (16-bit game HUD) ---------------- */
const BADGES = {
  hits:['3+ hits','3 or more concepts with $1k+ spend beating the account ROAS'],
  mvp:['MVP','Owns the #1 concept of the period by revenue'],
  launch:['3+ launches','Launched 3 or more new concepts in the period'],
  live:['5+ live','5 or more concepts spending at once'],
  edge:['Best ROAS','Best ROAS of the team with $1k+ spend'],
  win:['$10k winner','Owns a concept past the $10k win bar'],
  streak:['#1 streak','#1 two weeks or more in a row']
};
const ROLE_UI = {editors:['🪓','Editors','videos'], designers:['🛡️','Designers','statics'], strategists:['⚔️','Strategists','all ads']};
function pBoard() {
  const [a, b] = R();
  const bd = board(a, b, S.board), [ca, cb] = compareRange(a, b), prev = board(ca, cb, S.board);
  const sx = season(S.board), ats = allTimeSpend();
  const edgeP = bd.filter(p => p.sp >= 1000 * (localMode() ? 1 / fx(S.market) : 1)).sort((x, y) => y.r[S.model] - x.r[S.model])[0];
  for (const p of bd) {
    p.badges = [];
    if (p.mvp) p.badges.push('mvp');
    if (p.hits >= 3) p.badges.push('hits');
    if (p.launches >= 3) p.badges.push('launch');
    if (p.concepts.length >= 5) p.badges.push('live');
    if (edgeP && edgeP.name === p.name) p.badges.push('edge');
    if (p.concepts.some(c => (ats.get(c.key) || {}).sp >= WIN_BAR)) p.badges.push('win');
    if (p.rank === 1 && streak(S.board, p.name) >= 2) p.badges.push('streak');
  }
  const chips = p => p.badges.map(k2 => `<span class="chip" title="${esc(BADGES[k2][1])}">${BADGES[k2][0]}</span>`).join('');
  const lv = name => { const x = sx[name] || 0, L = level(x); return {x, L, prog:L.next ? (x - L.base) / (L.next - L.base) : 1}; };
  const hearts = n => { const on = Math.min(n, 6); return `<div class="hearts" title="${n} hits">${'♥'.repeat(on)}<span class="off">${'♥'.repeat(6 - on)}</span></div>`; };
  const roasCls = v => rc(v) === 'good' ? 'g-money' : 'g-red';
  let h = rangeBar().replace('class="rangebar"', 'class="rangebar" style="margin-top:0"');
  h += `<div class="hud"><div class="hud-title"><h1 class="vk">Leaderboard</h1><span class="sub">${fmtD(a)} – ${fmtD(b)} · ${MODELS[S.model]} · ${mName(S.market, 'all markets')}</span></div>
    <div class="roles">${Object.entries(ROLE_UI).map(([kk, [ic, nm, what]]) => { const n = board(a, b, kk).length;
      return `<button class="role wood ${S.board === kk ? 'on' : ''}" data-bt="${kk}"><span class="ico slot">${ic}</span><span><div class="rl vk">${nm}</div><div class="rs">${n} on the board · ${what}</div></span></button>`; }).join('')}</div>`;
  if (!bd.length) h += '<div class="empty">No one credited in this range. Names must be in the ad name.</div>';
  else {
    const order = [bd[1], bd[0], bd[2]];
    h += `<div class="podium3">${order.map((p, i) => { if (!p) return '<div></div>'; const t = ['p2','p1','p3'][i], place = ['2nd','1st','3rd'][i], l = lv(p.name);
      return `<div class="hero-card wood ${t}"><div class="place">${place}</div>
        <div class="portrait"><span>${esc(initials(p.name))}</span></div>
        <div class="nm vk">${esc(p.name)}</div><div class="lv">Level ${String(l.L.i + 1).padStart(2, '0')} · ${l.L.name}</div>
        <div class="stat2"><div class="slot"><div class="k">Spend</div><div class="v px g-money">${money(p.sp)}</div></div>
          <div class="slot"><div class="k">${MODELS[S.model]} revenue</div><div class="v px g-score">${money(p.rev)}</div></div>
          <div class="slot"><div class="k">XP</div><div class="v px g-sky">${int(p.xp)}</div></div>
          <div class="slot"><div class="k">ROAS</div><div class="v px ${roasCls(p.r[S.model])}">${x2(p.r[S.model])}</div></div></div>
        ${hearts(p.hits)}
        <div class="xpline"><span>XP</span><div class="xpbar2"><i style="width:${(l.prog * 100).toFixed(0)}%"></i></div><span>${l.L.next ? int(l.L.next - l.x) + ' to ' + l.L.nextName : 'max'}</span></div>
        <div class="chips">${chips(p)}</div>
        <div class="loot2">${p.concepts.slice(0, 4).map(c => `<img class="slot" src="${esc(c.thumb || '')}" title="${esc((c.id || '') + ' ' + c.title)}" data-c="${esc(c.key)}">`).join('')}</div></div>`; }).join('')}</div>`;
  }
  const C = CLANS[S.board];
  const team = concepts(a, b).filter(c => !C.kind || c.kind === C.kind);
  const weeksN = Math.max(1, nDays(a, b) / 7);
  const launches = team.filter(c => isNew(c, a, b)).length, bm = benchmark(team);
  const hits = team.filter(c => c.usd >= 1000 && c.r[S.model] >= bm).length;
  const top = team.slice().sort((x, y) => revOf(y) - revOf(x))[0];
  const goals = [[`Launch ${Math.round(15 * weeksN)} new concepts`, launches, Math.round(15 * weeksN), false],
                 [`Land ${Math.round(5 * weeksN)} hits`, hits, Math.round(5 * weeksN), false],
                 ['One concept with $5k revenue', top ? Math.min(revOf(top) * (localMode() ? fx(S.market) : 1), 5000) : 0, 5000, true]];
  const hl = [];
  if (top) hl.push(`<b>${esc(top[C.fld] || '?')}</b>'s ${esc(top.id || top.title)} made ${money(revOf(top))} on ${money(top.sp)} spend`);
  team.filter(c => isNew(c, a, b) && c.usd >= 300).sort((x, y) => y.r[S.model] - x.r[S.model]).slice(0, 2).forEach(c => hl.push(`New: <b>${esc(c.id || c.title)}</b> by ${esc(c[C.fld] || '?')} at <span class="${rc(c.r[S.model])}">${x2(c.r[S.model])}</span> ROAS`));
  team.filter(c => { const t = ats.get(c.key); return t && t.sp >= WIN_BAR && t.sp - c.usd < WIN_BAR; }).slice(0, 3).forEach(c => hl.push(`<b>${esc(c.id || c.title)}</b> crossed the $10k win bar`));
  const climber = bd.map(p => { const q = prev.find(x => x.name === p.name); return {p, up:q ? q.rank - p.rank : 0}; }).sort((x, y) => y.up - x.up)[0];
  if (climber && climber.up > 0) hl.push(`<b>${esc(climber.p.name)}</b> moved up ${climber.up} place${climber.up > 1 ? 's' : ''}`);
  h += `<div class="hud-grid"><div class="roster2 wood"><div class="row h"><div>Rank</div><div>Name</div><div>XP</div><div>Spend</div><div>${MODELS[S.model]} revenue</div><div>ROAS</div><div>Best ads</div></div>
    ${bd.map(p => { const q = prev.find(x => x.name === p.name); const mv = !q ? '<span class="mv-new">NEW</span>' : q.rank > p.rank ? `<span class="mv-up">▲${q.rank - p.rank}</span>` : q.rank < p.rank ? `<span class="mv-dn">▼${p.rank - q.rank}</span>` : '<span class="sm">=</span>';
      const l = lv(p.name);
      return `<div class="row"><div class="rk px">${p.rank}<div style="font-size:11px;font-family:Poppins">${mv}</div></div>
        <div class="who"><div class="mini">${esc(initials(p.name))}</div><div style="min-width:0"><div style="font-weight:600">${esc(p.name)}</div>
          <div class="sm">Lv ${l.L.i + 1} ${l.L.name} · ${p.concepts.length} live · ${p.launches} new · ${p.hits} hits${p.mvp ? ' · MVP' : ''}</div></div></div>
        <div class="big px g-sky">${int(p.xp)}</div><div class="big px g-money">${money(p.sp)}</div><div class="big px g-score">${money(p.rev)}</div>
        <div class="big px ${roasCls(p.r[S.model])}">${x2(p.r[S.model])}</div>
        <div class="thumbs-row">${p.concepts.slice(0, 4).map(c => `<img src="${esc(c.thumb || '')}" title="${esc((c.id || '') + ' ' + c.title)}" data-c="${esc(c.key)}" style="cursor:pointer">`).join('')}</div></div>`; }).join('')}
  </div><div class="hud-below">
    <div class="side-panel wood"><h3 class="vk">Team goals</h3>${goals.map(([t, v, goal, isMoney]) => `<div class="goal ${v >= goal ? 'done' : ''}"><div class="q"><span>${v >= goal ? '✓ ' : ''}${t}</span><b>${isMoney ? money(v) : int(v)} / ${isMoney ? money(goal) : goal}</b></div><div class="xpbar2" style="max-width:none;margin-top:5px"><i style="width:${Math.min(100, v / goal * 100).toFixed(0)}%"></i></div></div>`).join('')}</div>
    <div class="side-panel wood"><h3 class="vk">Highlights</h3><ul class="hl-list">${hl.length ? hl.map(t => `<li>${t}</li>`).join('') : '<li>Nothing yet in these dates.</li>'}</ul></div>
  </div></div>
  <div class="side-panel wood" style="margin-top:12px"><h3 class="vk">How XP is scored</h3><div class="rules2">
    <div class="slot"><b>Rank</b>places go by ${MODELS[S.model]} revenue; XP decides your level and badges</div>
    <div class="slot"><b>1 XP / $100</b>of ${MODELS[S.model]} revenue your ads brought in (USD)</div>
    <div class="slot"><b>+150 per hit</b>a concept with $1,000+ spend that beats the account ${MODELS[S.model]} ROAS</div>
    <div class="slot"><b>+25 per launch</b>a new concept that started spending in these dates</div>
    <div class="slot"><b>+250 MVP</b>owning the #1 concept by revenue</div>
    <div class="slot"><b>Levels</b>season XP over all full weeks: Thrall · Karl 500 · Huscarl 1,500 · Jarl 3,500 · Konungr 7,000</div>
  </div><div class="note" style="color:#a3a7b0">Andy and Claude count as one strategist. Credit comes from the ad name: if your name is not in it, the ad does not count for you.</div></div></div>`;
  afterRender.push(() => document.querySelectorAll('[data-bt]').forEach(el => el.onclick = () => { S.board = el.dataset.bt; render(); }));
  return h;
}

/* ---------------- production ---------------- */
let PR = null;
const CATS = [['Net New','#b38b33'],['Iteration','#3a80c4'],['Adaptation','#cf4640']];
const MON = s => P(s + '-01').toLocaleDateString('en-GB', {month:'short', timeZone:'UTC'});
const MONL = s => P(s + '-01').toLocaleDateString('en-GB', {month:'long', year:'numeric', timeZone:'UTC'});
/* ---------------- editor reports (Andy, 2026-11-09: strategist + owner only) ---------------- */
/* ---------------- editor bonus (Andy 2026-11-11, owner only) ----------------
   New rules: ROAS 1.9 in First Click OR Triple Attribution (lifetime, US+UK+AU), editor tiers $125k = $400, $200k = $450.
   Paid at the start of each month for the month before: a creative earns its entitlement at the end of the month minus
   its entitlement at the end of the month before. Old-rule part vs the extra the new rules add are shown apart. */
const BN = {m:null, open:{}};
function bonusOf(c, mi) { // per creative for month index mi: earned (new), earned (old rules), entitlement at month end
  let bestN = 0, bestO = 0, pn = 0, po = 0;
  for (let i = 0; i <= mi; i++) { const r = c.m[i]; pn = bestN; po = bestO; bestN = Math.max(bestN, r[5] || 0); bestO = Math.max(bestO, r[7] || 0); }
  // 2026-11-17: the amount comes from the pipeline, booked in the round it was paid (Jul to Sep: tracker payment log under
  // the rules of the time; Oct: Damien's 11 Nov new-rules round; Nov on: new-rule climbs above what the ad already got)
  const r = c.m[mi], earned = r[8] || 0, oldE = r[0] <= '2026-09' ? earned : Math.min(earned, Math.max(0, bestO - po));
  return {r, earned, oldE, extra:earned - oldE, ent:bestN, entOld:bestO};
}
// Andy 2026-11-11: "we paid all the bonuses already", catch-up included. Bonuses go out at the start of each month for the
// month before, so everything a creative was entitled to at the end of last month counts as paid (or the ledger, if higher).
const bnPaidIdx = () => { const ms = HL.bonus.months, cur = D.today.slice(0, 7); let i = ms.indexOf(cur); if (i < 0) i = ms.length; return i - 1; };
// 2026-11-17: real payments (tracker ledger + Damien's 11 Nov round from the invoicing channels), so a missed ad shows as owed
const paidOf = c => c.paid || 0;
const owedOf = c => 0; // 2026-11-17 (Andy): Damien's rounds are final; an ad he did not pay is paid when it qualifies in a later round
function bonusWhy(c, mi) {
  const r = c.m[mi], p = mi ? c.m[mi - 1] : null, B = HL.bonus, out = [];
  if (r[0] <= '2026-09') return 'paid under the rules of the time (tracker payment log)';
  if (r[0] === '2026-10' && r[4]) out.push('October round (Damien, 11 Nov), new rules incl. catch-up');
  if (r[4] && (!p || p[4] !== r[4])) { const t = B.tiers.find(x => x[0] === r[4]); out.push(`reached ${r[4]} ($${Math.round(t[1] / 1000)}k spend)${p && p[4] ? ' from ' + p[4] : ''}`); }
  if (r[4] && r[2] < B.oldRoasMin) out.push(r[2] >= B.roasMin ? `First Click ${r[2].toFixed(2)}, passes at 1.9` : `Triple Attribution ${r[3].toFixed(2)} (First Click ${r[2].toFixed(2)})`);
  if (r[4] === 'S+' || r[4] === 'S++') out.push('new top tier');
  return out.join(' · ');
}

const nextMonth = m => { const d = P(m + '-01'); d.setUTCMonth(d.getUTCMonth() + 1); return iso(d).slice(0, 7); };
function openBonus(who, month) {
  const B = HL && HL.bonus; if (!B) return;
  const ms = B.months, m = month && ms.includes(month) ? month : ms[ms.length - 1], mi = ms.indexOf(m);
  const monL = x => P(x + '-01').toLocaleDateString('en-GB', {month:'long', year:'numeric', timeZone:'UTC'});
  const names = (who ? [who] : Object.keys(B.editors)).filter(n => B.editors[n]);
  const per = names.map(n => { const rows = B.editors[n].map(c => ({c, ...bonusOf(c, mi)})).filter(r => r.earned > 0);
    return {n, rows, sum:rows.reduce((x, r) => x + r.earned, 0), oldE:rows.reduce((x, r) => x + r.oldE, 0), extra:rows.reduce((x, r) => x + r.extra, 0)}; }).filter(x => x.sum).sort((x, y) => y.sum - x.sum);
  const tot = per.reduce((x, y) => x + y.sum, 0), oldT = per.reduce((x, y) => x + y.oldE, 0), live = mi === ms.length - 1;
  $('#drawer').innerHTML = `<button class="close" id="dClose">✕</button><div class="dr-body bn-dr">
    <div class="kicker">Owner only · editor bonus${who ? ' · ' + esc(who) : ''}</div><h2>${money(tot)} <small class="muted" style="font-size:14px;font-weight:400">earned in ${monL(m)}${live ? ' so far' : ''}, paid early ${monL(nextMonth(m))}</small></h2>
    <div class="tabs-mini" id="bnM" style="margin:10px 0">${ms.slice(-6).map(x => `<button data-v="${x}" class="${x === m ? 'on' : ''}">${MON(x)}</button>`).join('')}</div>
    ${(() => { const ow = names.flatMap(n => B.editors[n].map(c => ({n, c, o:owedOf(c)}))).filter(x => x.o > 0); return ow.length ? `<div class="card" style="padding:10px 12px;margin:8px 0;border-color:var(--red,#e0605a)"><b class="down">Not paid yet from earlier months: ${money(ow.reduce((x, y) => x + y.o, 0))}</b>${ow.map(x => `<div class="muted" style="font-size:12.5px">${esc(x.n)} · ${esc(x.c.cid)} ${esc(x.c.title)} · ${money(x.o)}</div>`).join('')}</div>` : ''; })()}
    ${tot && tot - oldT ? `<div class="muted" style="font-size:12.5px;margin-bottom:8px">${oldT ? money(oldT) + ' under the old rules too · ' : 'All of it '}<span class="gold">${oldT ? money(tot - oldT) + ' only' : 'only'} because of the new rules</span></div>` : ''}
    ${per.length ? per.map(x => `<div class="bn-ed"><div class="bn-eh"><b>${esc(x.n)}</b><span class="g-money">${money(x.sum)}</span></div>
      ${x.rows.map(r => `<div class="bn-ev"><b>${esc(r.c.cid)}</b> <span class="muted">${esc(r.c.title)}</span><span class="bn-w">${esc(bonusWhy(r.c, mi))} · ${money(r.r[1])} spend</span><span class="bn-a">+${money(r.earned)}${r.extra ? ' <i class="gold">new rules</i>' : ''}</span></div>`).join('')}</div>`).join('')
      : `<div class="empty">No creative reached a new tier in ${monL(m)}${who ? ' for ' + esc(who) : ''}.</div>`}
    <div class="note">Same logic as the bonuses Damien paid on 11 Nov: ROAS 1.9 in First Click or Triple Attribution, lifetime, every market (US UK AU CA DE NL) in USD, every video ad carrying the NK id. Tiers: $8k $50 · $15k $100 · $30k $175 · $50k $250 · $75k $300 · $125k $400 · $200k $450. A creative earns in a month what its tier gained that month (a climb pays the difference). Paid = tracker ledger + Damien's 11 Nov round.</div></div>`;
  $('#drawer').classList.add('open'); $('#scrim').classList.add('open'); $('#drawer').scrollTop = 0; $('#dClose').onclick = closeDrawer;
  $('#bnM').onclick = ev => { const bt = ev.target.closest('button'); if (bt) openBonus(who, bt.dataset.v); };
}
function pReports() {
  const [a, b] = R(), mk = minK();
  let h = head('One card per editor', 'Editor reports');
  if (HL && HL.bonus) h = h.replace('</h1>', '</h1><button class="bn-link" data-bonus="" title="Editor bonus (owner only)">bonus</button>');
  const all = concepts(a, b).filter(c => c.kind === 'VID' && c.editor);
  const teamBm = benchmark(all);
  const agg = list => { const v = {im:0, v3:0, tp:0, oc:0}; let sp = 0, rev = 0, usd = 0;
    for (const c of list) { sp += c.sp; rev += revOf(c); usd += c.usd; if (c.v) for (const kk in v) v[kk] += c.v[kk] || 0; }
    return {sp, rev, usd, roas: sp ? rev / sp : 0, hook: v.im ? v.v3 / v.im : null, hold: v.v3 ? v.tp / v.v3 : null, lctr: v.im ? v.oc / v.im : null}; };
  const hitsOf = list => { const tested = list.filter(c => c.usd >= 1000); return {tested:tested.length, hits:tested.filter(c => c.r[S.model] >= teamBm).length}; };
  // win rate 2026: concepts launched at least 14 days ago that reached the $10k win bar (all markets, all year)
  const ats = [...allTimeSpend().values()].filter(c => c.kind === 'VID' && c.editor), cut = addD(D.today, -14), fl = firstLive();
  const eligible = ats.filter(c => { const i = fl.get(c.key); return i === -1 || (i !== undefined && D.days[i] <= cut); });
  const winOf = list => ({n:list.length, w:list.filter(c => c.usd >= WIN_BAR).length});
  // delivery: CREATIVES sheet, last 12 weeks
  const wk0 = monday(addD(D.today, -7 * 11)), weeks = []; for (let m = wk0; m <= D.today; m = addD(m, 7)) weeks.push(m);
  const vids = PR ? PR.videos : [];
  const rg = S.rsg || 'week';
  const y0 = vids.reduce((m, v) => v.d && v.d.slice(0, 4) < m ? v.d.slice(0, 4) : m, D.today.slice(0, 4));
  const bks = rg === 'month' ? monthsIn(MIN_DAY, D.today).map(m => ({label:MON(m), f:v => v.m === m}))
    : rg === 'year' ? Array.from({length:+D.today.slice(0, 4) - +y0 + 1}, (_, i) => String(+y0 + i)).map(y => ({label:y, f:v => (v.d || '').startsWith(y)}))
    : weeks.map(w => ({label:fmtD(w), f:v => v.d >= w && v.d <= addD(w, 6)}));
  const RGN = {week:'week', month:'month', year:'year'}[rg];
  // product of a delivered video: the product field of its name (NK749_..._SANTOKU_... -> BJORN Santoku)
  const PK = {}; for (const c of allTimeSpend().values()) if (c.product) PK[c.product.toUpperCase()] = c.product;
  Object.assign(PK, {SANTOKU:'BJORN Santoku', MIX:'Multi', 'ROLLING KNIFE SHARPENER':'Rolling Sharpener', 'ROLLING KNIFE SHARPE':'Rolling Sharpener'});
  const prodOf = v => { for (const t of (v.name || '').split(/_| - /)) { const k = PK[t.trim().toUpperCase()]; if (k) return k; } return 'Other'; };
  const inprod = PR ? PR.in_production || [] : [];
  const inRangeVids = PR ? PR.videos.filter(v => v.d >= a && v.d <= b) : []; // exact dates sent, so Week/Month/Year presets count exactly
  const names = new Set([...all.map(c => c.editor), ...vids.filter(v => v.d >= wk0 && v.editor).map(v => v.editor), ...inprod.filter(r => r.editor && r.editor !== 'Unassigned').map(r => r.editor)]);
  const prodN = (n, mk) => inprod.filter(r => r.editor === n && (!mk || (r.mk || 'EN') === mk)).reduce((x, r) => x + r.n, 0);
  // Andy 2026-12-07: still editing = assigned and no delivery link yet; delivered = link pasted, waiting on upload or revision
  const hasDl = inprod.some(r => r.dl != null), dlN = n => inprod.filter(r => r.editor === n).reduce((x, r) => x + (r.dl || 0), 0);
  const team = {agg:agg(all), hit:hitsOf(all), win:winOf(eligible), perWeek:0, spc:0};
  const activeEds = new Set(vids.filter(v => v.d >= wk0 && v.editor).map(v => v.editor)).size || 1;
  team.perWeek = vids.filter(v => v.d >= wk0 && v.editor).length / weeks.length / activeEds;
  const edVids = vids.filter(v => v.editor);
  team.bk = bks.map(x => { const l = edVids.filter(x.f); return l.length ? l.length / new Set(l.map(v => v.editor)).size : 0; });
  const rv = inRangeVids.filter(v => v.editor); team.inRange = rv.length ? rv.length / new Set(rv.map(v => v.editor)).size : 0;
  team.spc = all.length ? team.agg.sp / all.length : 0;
  const busy = new Set(inprod.filter(r => r.editor && r.editor !== 'Unassigned').map(r => r.editor));
  team.prod = inprod.reduce((x, r) => x + r.n, 0); team.prodDE = inprod.filter(r => r.mk === 'DE').reduce((x, r) => x + r.n, 0);
  team.prodPer = busy.size ? inprod.filter(r => busy.has(r.editor)).reduce((x, r) => x + r.n, 0) / busy.size : 0;
  team.dl = inprod.reduce((x, r) => x + (r.dl || 0), 0);
  team.openPer = busy.size ? inprod.filter(r => busy.has(r.editor)).reduce((x, r) => x + r.n - (r.dl || 0), 0) / busy.size : 0;
  const eds = [...names].map(n => {
    const cs = all.filter(c => c.editor === n), my = vids.filter(v => v.editor === n);
    return {n, cs, a:agg(cs), hit:hitsOf(cs), win:winOf(eligible.filter(c => c.editor === n)),
      wk:weeks.map(w => my.filter(v => v.d >= w && v.d <= addD(w, 6)).length), bk:bks.map(x => my.filter(x.f).length),
      mine:inRangeVids.filter(v => v.editor === n), mix:cnt(inRangeVids.filter(v => v.editor === n)),
      year:my.filter(v => v.d >= MIN_DAY).length, prod:prodN(n), prodEN:prodN(n, 'EN'), prodDE:prodN(n, 'DE'), dl:dlN(n), open:prodN(n) - dlN(n),
      launches:cs.filter(c => isNew(c, a, b)).length};
  }).filter(e => e.cs.length || e.wk.some(x => x) || e.prod).sort((x, y) => y.a.sp - x.a.sp || y.year - x.year);
  const chip = (v, t, kind) => { if (v == null || t == null || !isFinite(v) || !isFinite(t) || !t) return '<span class="cmpc">no team figure</span>';
    if (kind === 'pt') { const dp = (v - t) * 100; return `<span class="cmpc ${Math.abs(dp) < 1 ? '' : dp > 0 ? 'good' : 'bad'}">${dp >= 0 ? '▲ +' : '▼ '}${dp.toFixed(0)} pts vs team</span>`; }
    const d = v / t - 1, up = d >= 0, good = kind === 'inv' ? !up : up;
    return `<span class="cmpc ${Math.abs(d) < 0.03 ? '' : good ? 'good' : 'bad'}">${up ? '▲' : '▼'} ${Math.abs(d * 100).toFixed(0)}% vs team</span>`; };
  const rate = o => o.n !== undefined ? (o.n ? o.w / o.n : null) : (o.tested ? o.hits / o.tested : null);
  const stat = (lbl, val, ch, sub = '') => `<div class="rs-s"><span>${lbl}</span><b>${val}</b>${ch}${sub ? `<em>${sub}</em>` : ''}</div>`;
  const mini = c => `<div class="rs-ad" data-c="${esc(c.key)}"><div class="t" style="background-image:url('${esc(c.thumb || '')}')"></div><div><div class="i">${esc(c.id || '')}${c.product ? ' · ' + esc(c.product) : ''}</div><div class="n">${esc(c.title)}</div><div class="m"><b class="${rc(c.r[S.model])}">${x2(c.r[S.model])}</b> · ${money(c.sp)}</div></div></div>`;
  h += `<div class="note" style="margin:-8px 0 16px">Performance uses the selected dates and market (${MODELS[S.model]}). Hit = a concept with $1k+ spend beating the editors' average ROAS (${x2(teamBm)}). Win rate = share of 2026 concepts (launched 14+ days ago) that reached $10k spend. Videos delivered come from the CREATIVES sheet; editing now = Notion Evergreen Video + German Creatives 🇩🇪 board. For win and hit rates, Last 30 days or This year reads best.</div>`;
  h += `<div class="chart-top" style="margin:0 0 12px"><span class="muted" style="font-size:12px">Videos edited, counted per</span><div class="tabs-mini" id="rsg">${[['week','Week'],['month','Month'],['year','Year']].map(([v, l]) => `<button data-v="${v}" class="${rg === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
  const BB = HL && HL.bonus, bmsL = BB ? BB.months.length - 1 : -1;
  const bnRun = n => ((BB && BB.editors[n]) || []).reduce((x, c) => x + bonusOf(c, bmsL).earned, 0);
  const bnTot = BB ? Object.keys(BB.editors).reduce((x, n) => x + bnRun(n), 0) : 0;
  h += `<div class="rs-team card"><div><span>Videos edited / editor</span><b>${team.inRange.toFixed(1)}</b><em class="muted" style="font-size:11px">in these dates</em></div>`; h += `<div><span>Editors' average</span><b class="${rc(teamBm)}">${x2(teamBm)} ROAS</b></div><div><span>Hit rate</span><b>${pct(rate(team.hit), 0)}</b></div><div><span>Win rate 2026</span><b>${pct(rate(team.win), 0)}</b></div>
    <div><span>Hook · Hold</span><b>${pct(team.agg.hook, 0)} · ${pct(team.agg.hold, 0)}</b></div><div><span>Spend per concept</span><b>${money(team.spc)}</b></div><div><span>Videos / editor / week</span><b>${team.perWeek.toFixed(1)}</b></div><div><span>${hasDl ? 'Still editing' : 'Editing now'}</span><b>${hasDl ? team.prod - team.dl : team.prod}</b><em class="muted" style="font-size:11px">${hasDl ? `${team.prod} assigned · ${team.dl} delivered not uploaded · ${team.openPer.toFixed(1)} / editor` : `${team.prod - team.prodDE} EN · ${team.prodDE} 🇩🇪 · ${team.prodPer.toFixed(1)} / editor`}</em></div></div>`;
  h += '<div class="rs-grid">' + eds.map((e, idx) => {
    const tested = e.cs.filter(c => c.usd >= mk).length >= 2 ? e.cs.filter(c => c.usd >= mk) : e.cs.filter(c => c.sp > 0);
    const byR = tested.slice().sort((x, y) => y.r[S.model] - x.r[S.model]);
    const best = byR.slice(0, 3), worst = byR.length > 3 ? byR.slice(-3).reverse().filter(c => !best.includes(c)) : [];
    const prods = {}, po = p => prods[p] || (prods[p] = {sp:0, rev:0, n:0, ed:0});
    for (const c of e.cs) { const o = po(c.product || 'Other'); o.sp += c.sp; o.rev += revOf(c); o.n++; }
    for (const v of e.mine) po(prodOf(v)).ed++;
    const pl = Object.entries(prods).sort((x, y) => y[1].sp - x[1].sp || y[1].ed - x[1].ed).slice(0, 6), pmax = Math.max(1, ...pl.map(x => x[1].sp));
    const perWeek = e.wk.reduce((x, y) => x + y, 0) / weeks.length;
    return `<div class="card rs-card">
      <div class="rs-head"><div class="portrait sm"><span>${esc(initials(e.n))}</span></div><div style="min-width:0"><div class="rs-name">${esc(e.n)}</div>
        <div class="muted" style="font-size:12px">${e.cs.filter(isLive).length} concepts live · ${e.launches} new · ${e.year} videos delivered in 2026 · ${hasDl ? `<b style="color:var(--text)">${e.open} still editing</b> (${e.prod} assigned, ${e.dl} delivered not uploaded)` : `<b style="color:var(--text)">${e.prod} editing now</b>${e.prodDE ? ` (${e.prodEN} EN + ${e.prodDE} 🇩🇪)` : ''}`}</div></div>
        ${BB && BB.editors[e.n] ? `<button class="btn ghost sm" data-bnme="${esc(e.n)}" title="Owner preview of ${esc(e.n)}'s bonus card" style="margin-left:auto;margin-right:8px">Bonus ${MON(BB.months[bmsL])}: <b class="gold">$${Math.round(BB.editors[e.n].reduce((x, c) => x + (c.m[bmsL][8] || 0), 0))}</b></button>` : ''}
        <div class="rs-rank">#${idx + 1}<span>by spend</span></div></div>
      <div class="rs-stats">
        ${hasDl ? stat('Still editing', e.open, chip(e.open, team.openPer), `no delivery link yet · ${e.prod} assigned, <b style="color:var(--text)">${e.dl}</b> delivered not uploaded · ${e.prodEN} EN · ${e.prodDE} 🇩🇪`)
          : stat('Editing now', e.prod, chip(e.prod, team.prodPer), `${e.prodEN} English · ${e.prodDE} German 🇩🇪`)}
        ${stat('Spend', money(e.a.sp), chip(e.cs.length ? e.a.sp / e.cs.length : null, team.spc), 'per concept: ' + money(e.cs.length ? e.a.sp / e.cs.length : 0))}
        ${stat(MODELS[S.model] + ' ROAS', `<span class="${rc(e.a.roas)}">${x2(e.a.roas)}</span>`, chip(e.a.roas, teamBm), money(e.a.rev) + ' revenue')}
        ${stat('Hit rate', pct(rate(e.hit), 0), chip(rate(e.hit), rate(team.hit), 'pt'), `${e.hit.hits} of ${e.hit.tested} with $1k+ spend`)}
        ${stat('Win rate 2026', pct(rate(e.win), 0), chip(rate(e.win), rate(team.win), 'pt'), `${e.win.w} of ${e.win.n} reached $10k`)}
        ${stat('Hook · Hold', pct(e.a.hook, 0) + ' · ' + pct(e.a.hold, 0), chip(e.a.hook, team.agg.hook, 'pt'), 'hold ' + (team.agg.hold ? ((e.a.hold - team.agg.hold) * 100 >= 0 ? '+' : '') + ((e.a.hold - team.agg.hold) * 100).toFixed(0) + ' pts vs team' : ''))}
        ${stat('Link CTR', pct(e.a.lctr), chip(e.a.lctr, team.agg.lctr))}
        ${stat('Videos edited', e.mix.total, chip(e.mix.total, team.inRange), `in these dates · ${perWeek.toFixed(1)}/week over 12 weeks`)}
      </div>
      <div class="rs-row">
        <div><div class="rs-h">Videos edited per ${RGN} <small>${rg === 'week' ? 'last 12 weeks' : rg === 'month' ? 'since January' : 'by year'} · ${e.bk.reduce((x, y) => x + y, 0)} total</small></div><div class="chart-wrap" style="height:120px"><canvas id="rsW${idx}"></canvas></div>
          <div class="rs-h" style="margin-top:10px">Mix of videos edited in these dates <small>${e.mix.total} videos</small></div>
          ${e.mix.total ? `<div class="ratio"><div class="rb">${CATS.map(([n, col]) => `<i style="width:${(share(e.mix, n) * 100).toFixed(1)}%;background:${col}"></i>`).join('')}</div><div class="rl">${CATS.map(([n, col]) => `<span><i style="background:${col}"></i>${n} <b>${pct(share(e.mix, n), 0)}</b> (${e.mix[n]})</span>`).join('')}</div></div>` : '<div class="muted" style="font-size:12px">None delivered in these dates</div>'}</div>
        <div><div class="rs-h">By product <small>in these dates</small></div>${pl.length ? '<div class="rs-p rs-ph"><span></span><em>edited</em><em>ads live</em><span></span><em>spend</em><em>ROAS</em></div>' + pl.map(([p, o]) => `<div class="rs-p"><span title="${esc(p)}">${esc(p)}</span><b>${o.ed}</b><b>${o.n}</b><div class="bar"><i style="width:${(o.sp / pmax * 100).toFixed(0)}%"></i></div><b>${o.sp ? money(o.sp) : '–'}</b><b class="${o.sp ? rc(o.rev / o.sp) : ''}">${o.sp ? x2(o.rev / o.sp) : '–'}</b></div>`).join('') : '<div class="muted" style="font-size:12px">Nothing edited or live in these dates</div>'}</div>
      </div>
      <div class="rs-row">
        <div><div class="rs-h">Best ads <small>highest ${MODELS[S.model]} ROAS</small></div>${best.map(mini).join('') || '<div class="muted" style="font-size:12px">No ads with spend</div>'}</div>
        <div><div class="rs-h">Worst ads <small>lowest ROAS</small></div>${worst.map(mini).join('') || '<div class="muted" style="font-size:12px">Not enough ads to compare</div>'}</div>
      </div></div>`;
  }).join('') + '</div>';
  if (!eds.length) h += '<div class="empty">No editor activity in these dates.</div>';
  afterRender.push(() => { const t = $('#rsg'); if (t) t.onclick = ev => { const bt = ev.target.closest('button'); if (bt) { S.rsg = bt.dataset.v; render(); } }; });
  afterRender.push(() => document.querySelectorAll('[data-bonus]').forEach(el => el.onclick = () => openBonus(el.dataset.bonus)));
  afterRender.push(() => document.querySelectorAll('[data-bnme]').forEach(el => el.onclick = () => { S.bnWho = el.dataset.bnme; S.page = 'bonus'; render(); window.scrollTo(0, 0); }));
  afterRender.push(() => eds.forEach((e, idx) => {
    charts['rs' + idx] = new Chart($('#rsW' + idx), {type:'bar', data:{labels:bks.map(x => x.label), datasets:[
      {type:'line', label:'Team average', data:team.bk.map(x => +x.toFixed(1)), borderColor:'#8a8a94', borderDash:[4, 4], borderWidth:1.5, pointRadius:rg === 'year' ? 3 : 0},
      {label:'Videos edited', data:e.bk, backgroundColor:'#b38b33', borderRadius:3, maxBarThickness:rg === 'year' ? 60 : 18}]},
      options:{responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}, tooltip:{mode:'index', intersect:false}},
        scales:{x:{grid:{display:false}, ticks:{color:'#8a8a94', font:{size:9}, maxRotation:0, autoSkip:true, maxTicksLimit:6}}, y:{beginAtZero:true, grid:{color:'#2a2a31'}, ticks:{color:'#8a8a94', precision:0, font:{size:10}}}}}});
  }));
  return h;
}
/* ---------------- business health (Andy, 2026-11-10: OWNER ONLY, tabs per department) ---------------- */

/* metric explainers for Business health (Andy 2026-11-10): what it is, how to read it, good numbers (Operators podcast KB), where we are (live) */
let HCTX = {};
const PCT = v => v == null || !isFinite(v) ? '–' : (v * 100).toFixed(1) + '%';
const HINFO = {
  profit:{t:'Profit per day', what:'Net profit per day and per market. From Triple Whale since December 2025 (revenue minus COGS, ad spend, shipping, payment fees, refunds and custom costs), from your profit sheet before that. The US order-edit refund days are corrected.',
    read:['Read weeks, not single days: refunds, ad billing and payouts land unevenly, so one red day means little and a red week means a lot.', 'Use the Compare button on the same dates (1-10 Nov vs 1-10 Oct): weekends, paydays and promo days swing a lot.', 'A market that is red most days while the others are green is a spend or offer problem in that market, not a brand problem.'],
    good:['Net (EBITDA-style) margin of <b>15 to 25%</b> of revenue is the operator sweet spot; above 30% usually means you are under-investing in growth (Operators finance panel).', '<b>Rule of 40:</b> growth % + profit % should add up to 40 or more.', 'Report against a plan, never day over day or week over week (Taylor Holiday): "there is no accountability in week over week".'],
    ours:c => `Net margin <b>${PCT(c.netM)}</b> in these dates, <b>${c.avgDay}</b> profit per day on average, ${c.profDays} profitable days.`},
  cum:{t:'Cumulative profit', what:'Running total of net profit across the dates you picked.', read:['The slope is the profit pace: a straight line is steady, flattening means days got worse, a dip means losing days.', 'Compare the end value with the same dates last month or last year.'],
    good:['There is no fixed benchmark: you want a slope that holds or steepens into Q4, where operators bank most of the year\'s profit (Ridge raises its December MER target to bank profit).'], ours:c => `Ends at <b>${c.totPr}</b> for these dates.`},
  margin:{t:'Net margin', what:'Net profit ÷ revenue for each day, week or month.', read:['Promo days drop margin and lift volume: judge them on profit dollars, not margin % (operators: contribution dollars up with margin % down is a win).', 'A margin that slides for weeks while revenue grows means you are buying growth with spend.'],
    good:['<b>15 to 25%</b> is healthy, <b>30%+</b> is usually under-investment (Operators finance panel).', 'Reference DTC P&L: about 65% gross margin, minus 35 to 50% marketing, gives about 25% best case.'], ours:c => `<b>${PCT(c.netM)}</b> in these dates.`},
  nc:{t:'New vs returning customers', what:'Orders from first-time buyers (new) and from people who bought before (returning), from Shopify orders in Triple Whale.', read:['New customers follow ad spend and creative; returning customers follow email, SMS, product launches and offers.', 'For a knife brand, returning stays a small share: a good knife is not rebought every month.'],
    good:['A brand growing 30 to 40% a year typically sits around <b>65% new / 35% returning revenue</b>; Ridge runs 30 to 33% repeat revenue.', 'Durables repeat slowly: Ridge averages 1.2 orders per customer over 12 months, Yeti 1.3.'], ours:c => `Returning share of orders <b>${PCT(c.retShare)}</b> in these dates; <b>${PCT(c.allRep)}</b> of all customers ever bought twice or more.`},
  growth:{t:'Growth of new vs returning', what:'Percentage change of new and returning orders against the previous day, week or month.', read:['Very noisy per day: switch to Week or Month.', 'New growing while returning stays flat is normal right after a spend push; returning should follow a few months later.'],
    good:['Operator baseline for 2025: median brand revenue +6% a year, top quartile +25%.'], ours:() => ''},
  cac:{t:'CAC and first-order AOV', what:'CAC = ad spend ÷ new customers (blended, all channels). First-order AOV = average value of a first order. First-order contribution = gross profit of that first order minus fulfilment, fees and CAC.', read:['The gap between the AOV line and the CAC line is what you keep on order one.', 'If CAC climbs while AOV stays flat, contribution shrinks: look at spend level, creative fatigue and the offer.', 'Raising spend 25 to 30% usually lifts CAC 10 to 15% (operators).'],
    good:['HexClad\'s rule for durables: <b>make a real margin on the very first order</b> (AOV:CAC). About 2x or more is comfortable, under 1.3x loses money on order one.', 'Meta CAC floor is now about <b>$30 to 50</b> per customer; cheaper is rarely sustainable.', 'Payback within <b>3 to 6 months</b> (Ridge, Spot & Tango).'],
    ours:c => `Last full month: AOV:CAC <b>${c.aovcac}</b>, first-order contribution <b>${c.fc}</b> per new customer, CAC <b>${c.cacLm}</b>.`},
  amer:{t:'aMER (acquisition MER)', what:'Revenue from new customers ÷ total ad spend. Ridge\'s main number: it ignores repeat revenue, so it shows what the ads really buy.', read:['aMER drops as spend rises; judge it next to the spend that bought it (a slightly lower aMER on much higher spend can be a win).', 'Break-even aMER is about 1 ÷ gross margin of the first order.'],
    good:['Ridge runs about <b>2x</b> most of the year and raises the target to <b>3.5x</b> in December to bank profit.', 'If blended MER is 4 and the target is 3.5, assume the extra dollars return only 2 to 2.5.'], ours:c => `<b>${c.amer}</b> in these dates.`},
  ltv:{t:'LTV curves', what:'Cumulative revenue per customer by months since their first order, one line per first-order month. M0 is the first order (plus anything bought the same month); each step after is repeat buying.', read:['The height at M0 is the first-order value; how much the line climbs after is retention.', 'Compare a cohort with the same month last year at M1, M2 and M3, not at M12.', 'Lines starting higher (recent months here) mean bigger first orders, usually bundles and offers.'],
    good:['HexClad: <b>month one decides LTV</b>; set 1, 2 and 3-month targets (their July cohort added $35 to 40 in 3 months).', 'Durables are an AOV play, not an LTV play: Ridge makes about $100 on the first purchase and about $10 more the next year.', 'LTV is real but not spendable: Ridge tripled repeat value and did not raise CAC targets by one dollar.'], ours:c => c.lift},
  ret:{t:'Retention curve', what:'Share of each cohort that ordered again in month 1, 2, 3... after the first order.', read:['Most repeat happens in the first 1 to 2 months (gifts, a second knife, the sheath or sharpener).', 'A cohort clearly above the others points to an offer or product launch worth repeating.'],
    good:['HexClad measures a fixed <b>60-day reorder rate</b>: 12% with a second-order offer, 18% at best.', 'Holiday cohorts usually retain worse (gift buyers).'], ours:c => `60-day reorder rate <b>${c.r60}</b> (last complete months).`},
  cogsline:{t:'Revenue vs COGS', what:'Revenue and cost of goods per period, from Triple Whale order data.', read:['The space between the lines is gross profit before shipping, fees and ads.', 'A jump in COGS % without a price change means product costs changed in Triple Whale or the product mix moved to costlier items.'],
    good:['COGS around <b>20% of net revenue</b> is the DTC norm, 10 to 15% is elite; hard goods often run higher.', 'All-in gross margin floor for durables: <b>66%</b>; below that "you are setting money on fire". Durables median is 55% (Iris data).'], ours:c => `COGS <b>${PCT(c.cogsP)}</b> of revenue, gross margin <b>${PCT(c.gm)}</b> in these dates. COGS drops from about 30% to 15% in March 2025, most likely a cost update in Triple Whale.`},
  dollar:{t:'Where each dollar goes', what:'For each period: share of revenue spent on ads, kept as profit, and spent on everything else (COGS, shipping, fees, refunds, custom costs).', read:['If the ad share grows and profit shrinks, you are paying more for each sale.', 'If "other costs" grows, look at shipping, refunds and COGS.'],
    good:['Reference DTC P&L: 3% payments, 20% COGS, 10% freight, <b>35 to 50% marketing</b>, about 25% left at best. Ridge spends about 50% of revenue on marketing.'], ours:c => `Ads <b>${PCT(c.mer)}</b>, profit <b>${PCT(c.netM)}</b>, other <b>${PCT(c.other)}</b> of revenue in these dates.`},
  mer:{t:'Net margin and MER', what:'Here MER = ad spend ÷ revenue (lower is better), next to net margin.', read:['The two lines mirror each other: every point of MER you save shows up in margin unless revenue drops.', 'Cutting spend raises margin but costs revenue; at 2 to 3x revenue per ad dollar (MER 33 to 50%) a 50% cut can cost about 15% of revenue.'],
    good:['Marketing at 35 to 50% of revenue with 15 to 25% net is a healthy scaling brand.'], ours:c => `MER <b>${PCT(c.mer)}</b>, net margin <b>${PCT(c.netM)}</b>.`},
  esent:{t:'Emails sent and people reached', what:'Emails delivered from Klaviyo per month, and how many different people got at least one.', read:['Sent rising faster than reached means you mail the same people more often.', 'Watch unsubscribes and spam next to it: frequency is fine until those move.'], good:['No fixed operator number: raise frequency while spam stays under 0.1% and unsubscribes under 0.3%.'], ours:c => c.email},
  efreq:{t:'Emails per person', what:'Emails sent ÷ people reached in the month: how often an average subscriber hears from you.', read:['Q4 and launch months run higher on purpose.', 'If unsubscribes jump in the same month, that was too much.'], good:['Judge it against your own unsubscribe and spam rate, not an industry number.'], ours:() => ''},
  esub:{t:'New subscribers vs people leaving', what:'New email subscribers against unsubscribes plus spam complaints.', read:['The gap is list growth. A list that shrinks while you spend on ads means the pop-up or the offer stopped working.'],
    good:['HexClad and Ridge judge the pop-up on what it brings after opt-in (conversion, first-order AOV, 60-day reorder), not on opt-in rate alone.'], ours:c => c.email},
  enet:{t:'Net list growth', what:'New subscribers minus unsubscribes minus spam complaints.', read:['Should be positive every month you run ads.'], good:['Operators: 25% of SMS double opt-ins buy within 30 days, so a growing list is first-order demand, not just retention.'], ours:() => ''},
  espam:{t:'Spam complaint rate', what:'Spam complaints ÷ emails sent.', read:['The one email number that can shut the channel down: above the limit Gmail and Yahoo send you to spam for everyone.'], good:['Under <b>0.1%</b> is safe; Google and Yahoo start blocking at <b>0.3%</b>.'], ours:c => c.spam},
  eunsub:{t:'Unsubscribe and bounce rate', what:'Unsubscribes ÷ emails sent, and bounces ÷ emails sent.', read:['Unsubscribes rise with frequency and weak content; bounces rise with old or bought lists.'], good:['Unsubscribe under <b>0.3%</b> per email; bounce under <b>1%</b>, 2% is a warning.'], ours:() => ''},
  eclick:{t:'Click and open rate', what:'Unique clickers and openers ÷ people reached in the month.', read:['Open rate is inflated by Apple Mail privacy, so trust clicks.', 'This is per month, per person reached, so it reads higher than a single campaign\'s click rate.'], good:['Use your own trend; HexClad and Ridge put footer category blocks in every email to lift clicks into other products.'], ours:() => ''},
  tpm:{t:'Trustpilot new reviews per month', what:'New Trustpilot reviews per month by star, read from the public review pages.', read:['Watch the 1 and 2 star bars: a spike points to a shipping or product problem that month.', 'Logged out, Trustpilot only shows the latest 200 reviews per star, so older 5-star months are incomplete.'], good:['TrustScore 4.0+ is "Great", 4.5+ is "Excellent" on Trustpilot.'], ours:c => c.tp},
  tpa:{t:'Average stars of new reviews', what:'Average stars of the reviews written that month (months where every star is visible).', read:['Moves faster than the TrustScore, which averages the whole history.'], good:['Above 4.5 keeps the TrustScore climbing.'], ours:c => c.tp},
  tps:{t:'TrustScore over time', what:'One snapshot of the TrustScore per day since 10 Nov 2026.', read:['Trustpilot has no history API without your key, so this fills up day by day.'], good:['4.0+ Great, 4.5+ Excellent.'], ours:c => c.tp},
  jm:{t:'Judge.me rating over time', what:'Average product-review rating per store, one snapshot per day since 10 Nov 2026.', read:['Product reviews sit near 4.9; a drop of 0.02 over a few weeks is already a signal on this many reviews.'], good:['Keep it at 4.8 or above.'], ours:c => c.jm},
  ue:{t:'Unit economics per month', what:'Per month of first orders: new customers, spend, CAC, first-order AOV, gross profit on order one, fulfilment and fees, first-order contribution, aMER, 60-day reorder and payback.', read:['First-order contribution is the key column: positive means each new customer pays for itself on order one.', 'Payback = months until the cohort\'s gross profit covers its CAC.'],
    good:['HexClad: real margin on order one. Payback in <b>3 to 6 months</b> (Ridge, Spot & Tango). Grüns: LTV:CAC 3x over 3 years.'], ours:c => `Last full month: contribution <b>${c.fc}</b>, AOV:CAC <b>${c.aovcac}</b>.`},
  coh:{t:'LTV cohorts', what:'Cumulative revenue (or gross profit) per customer by months since first order, per first-order month, with CAC and LTV/CAC at month 12.', read:['Read across a row to see a cohort mature; read down a column to compare cohorts at the same age.', 'Italic cells are months still running.'],
    good:['LTV:CAC <b>3x</b> on gross profit over 3 years (Grüns).', 'Set 1, 2 and 3-month cohort targets rather than 12-month ones (HexClad).'], ours:c => `LTV after 365 days <b>${c.l365}</b> revenue, LTV/CAC <b>${c.ltvcac}</b> on gross profit.`},
  ptab:{t:'Profit table', what:'Your profit sheet, rebuilt: profit per market, revenue, ad spend, ROAS (revenue ÷ ad spend), margin and total, newest first. Week = Monday to Sunday profit, on the Sunday.', read:['Green and red boxes are darker for bigger days.', 'Per-market boxes are lighter so the total stands out.'], good:['ROAS here is blended (all revenue ÷ all ad spend): your break-even is about 1 ÷ (1 − COGS% − shipping% − fees%).'], ours:c => `Net margin <b>${PCT(c.netM)}</b>, blended ROAS <b>${c.roas}</b> in these dates.`}
};
const HIMAP = {hoP:'profit', hpP:'profit', hpCum:'cum', hpM:'margin', hoC:'nc', hcC:'nc', hcG:'growth', hcA:'cac', hcM:'amer', hcL:'ltv', hcR:'ret', hmK:'cogsline', hmKp:'cogsline', hmW:'dollar', hmN:'mer',
  he1:'esent', he5:'efreq', he2:'esub', he6:'enet', he3:'espam', he4:'eunsub', he7:'eclick', hrS:'tps', hrJ:'jm'};
const infoKey = id => HIMAP[id] || (id.startsWith('hrT') ? (id.endsWith('a') ? 'tpa' : 'tpm') : HINFO[id] ? id : null);
const infoBtn = key => key ? `<button class="info-i" data-info="${key}" title="What is this and what is good?">i</button>` : '';
function openInfo(key) {
  const x = HINFO[key]; if (!x) return; const ours = x.ours ? x.ours(HCTX) : '';
  $('#drawer').innerHTML = `<button class="close" id="dClose">✕</button><div class="dr-body info-dr"><div class="kicker">Business health · how to read it</div><h2>${x.t}</h2>
    <h4>What it is</h4><p>${x.what}</p><h4>How to read it</h4><ul>${x.read.map(r => `<li>${r}</li>`).join('')}</ul>
    <h4>Good numbers</h4><ul>${x.good.map(r => `<li>${r}</li>`).join('')}</ul>${ours ? `<h4>Where we are</h4><p class="ours">${ours}</p>` : ''}
    <p class="muted" style="font-size:11.5px;margin-top:18px">Benchmarks from the Operators podcast knowledge base (HexClad, Ridge, Jones Road, Grüns, Spot & Tango, Iris data) and Google/Yahoo sender rules.</p></div>`;
  $('#drawer').classList.add('open'); $('#scrim').classList.add('open'); $('#drawer').scrollTop = 0; $('#dClose').onclick = closeDrawer;
}
const MKC = {US:'#3a80c4', UK:'#cf4640', AU:'#b38b33', CA:'#8f74d6', DE:'#4fa37a', NL:'#e08a3c'};
const HTABS = [['overview','Overview'],['profit','Daily profit'],['customers','Customers & LTV'],['margins','Margins & COGS'],['email','Email'],['support','Customer service'],['reviews','Reviews']];
const fRange = (a, b) => { const o = {day:'numeric', month:'short', timeZone:'UTC'}, y = {...o, year:'numeric'}; return a === b ? P(a).toLocaleDateString('en-GB', y) : a.slice(0, 4) === b.slice(0, 4) ? `${P(a).toLocaleDateString('en-GB', o)} – ${P(b).toLocaleDateString('en-GB', y)}` : `${P(a).toLocaleDateString('en-GB', y)} – ${P(b).toLocaleDateString('en-GB', y)}`; };
function fillKeys(a, b, g) { // every day / Monday week / month / year in [a, b], so empty periods show as 0
  const out = [], seen = new Set(), end = b > D.today ? D.today : b; if (!a || a > end) return out;
  for (let d = a; d <= end; d = addD(d, 1)) { const kk = g === 'day' ? d : g === 'week' ? monday(d) : g === 'month' ? d.slice(0, 7) : d.slice(0, 4); if (!seen.has(kk)) { seen.add(kk); out.push(kk); } }
  return out;
}
function pHealth() {
  if (ACCESS !== 'owner' || !HL) return `<div class="page-head"><div><div class="kicker">Owner only</div><h1>Business health</h1></div></div><div class="empty">This page needs the owner password.</div>`;
  const mk = Object.keys(HL.stores).filter(st => inMkt(S.market, st));
  const today = D.today, thisMonth = today.slice(0, 7), tab = S.ht || 'overview';
  const ZS = {s:{h:.8, bar:16, fs:12, tk:11}, m:{h:1, bar:30, fs:13, tk:12.5}, l:{h:1.45, bar:64, fs:15, tk:14}}, hz = S.hz || 'm', Z = ZS[hz], H = px => Math.round(px * Z.h);
  const addM = (m, n) => { const d = P(m + '-01'); d.setUTCMonth(d.getUTCMonth() + n); return iso(d).slice(0, 7); };
  const mEnd = m => iso(new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)));
  const corrOn = (S.hcor || 'fixed') === 'fixed';

  // ---------- daily series: sheet, then Triple Whale; US order-edit days corrected unless "raw"
  const daily = {}, corrDays = {};
  for (const st of mk) { const o = HL.stores[st], c = k(st);
    for (const [d, v] of Object.entries(o.sheet || {})) (daily[d] || (daily[d] = {}))[st] = [v[0] * c, v[1] * c, v[2] * c, 'S', null];
    for (const [d, v] of Object.entries(o.tw || {})) (daily[d] || (daily[d] = {}))[st] = [v[0] * c, v[1] * c, v[2] * c, 'T', (v[3] || 0) * c];
    for (const x of o.corr || []) { if (!daily[x.d] || !daily[x.d][st]) continue; (corrDays[x.d] || (corrDays[x.d] = [])).push({st, ...x, profit:x.profit * c, rev:x.rev * c});
      if (corrOn) { daily[x.d][st][0] += x.rev * c; daily[x.d][st][2] += x.profit * c; } }
  }
  const dates = Object.keys(daily).sort(), first = dates[0] || today;
  // ---------- date range + comparison (own controls, independent of the hub's weekly presets)
  const pre = S.preset, [A, Bd] = [S.from, S.to], cmp = S.cmp || 'prev';
  const span = nDays(A, Bd), nd = Math.max(1, nDays(A < first ? first : A, Bd > today ? today : Bd));
  const [CA, CB] = compareRange(A, Bd);
  const CL = cmpName().toLowerCase();
  const inR = (d, a, b) => a && d >= a && d <= b, mIn = (m, a, b) => a && m >= a.slice(0, 7) && m <= b.slice(0, 7);
  const g = S.hg || (span <= 62 ? 'day' : span <= 200 ? 'week' : 'month');
  const KEY = {day:d => d, week:d => monday(d), month:d => d.slice(0, 7), year:d => d.slice(0, 4)};
  const LAB = {day:d => P(d).toLocaleDateString('en-GB', {weekday:'short', day:'numeric', month:'short', year:'2-digit', timeZone:'UTC'}),
    week:d => 'w/c ' + P(d).toLocaleDateString('en-GB', {day:'numeric', month:'short', year:'2-digit', timeZone:'UTC'}), month:d => MONL(d), year:d => d};
  const SH = {day:d => fmtD(d), week:d => fmtD(d), month:d => MON(d) + ' ' + d.slice(2, 4), year:d => d};
  const sgn = (v, d = 0) => `<span class="${v >= 0 ? 'up' : 'down'}">${v >= 0 ? '▲ +' : '▼ '}${(v * 100).toFixed(d)}%</span>`;
  const vs = (c, p, inv) => { if (p == null || !isFinite(p) || p === 0 || c == null) return '<span class="muted">no comparison</span>'; const d = (c - p) / Math.abs(p), good = inv ? d < 0 : d > 0;
    return `<span class="${good ? 'up' : 'down'}">${d >= 0 ? '▲ +' : '▼ '}${(d * 100).toFixed(1)}%</span> <span class="muted">vs ${CL}</span>`; };
  const tabs = (id, cur, opts) => `<div class="tabs-mini" id="${id}">${opts.map(([v, l]) => `<button data-v="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const kp = (lbl, val, sub, cls = '', tip = '') => `<div class="card kpi"${tip ? ` title="${esc(tip)}"` : ''}><div class="lbl">${lbl}</div><div class="val num ${cls}">${val}</div><div class="delta">${sub}</div></div>`;
  const grid = (html, min = 190) => `<div class="grid kpis" style="grid-template-columns:repeat(auto-fit,minmax(${min}px,1fr));gap:12px;margin-top:12px">${html}</div>`;
  const card = (id, title, sub, legend, hpx, right) => `<div class="card chart-card"><div class="ch-top"><div><h3>${title}</h3>${sub ? `<div class="sub">${sub}</div>` : ''}</div><div class="ch-r">${right ? `<div class="ch-stat">${right}</div>` : ''}${infoBtn(infoKey(id))}</div></div>${legend ? `<div class="legend">${legend}</div>` : ''}<div class="chart-wrap" style="height:${H(hpx || 250)}px"><canvas id="${id}"></canvas></div></div>`;
  const cs = (l, v, cls = '') => `<div><small>${l}</small><b class="num ${cls}">${v}</b></div>`;
  const lg = arr => arr.map(([l, c]) => `<span><i style="background:${c}"></i>${l}</span>`).join('');
  const more = (key, n, shown) => n > shown ? `<button class="btn ghost sm" data-more="${key}" style="margin-top:10px">Show all ${n} rows</button>` : '';
  const tblWrap = inner => `<div class="tbl-wrap" style="margin-top:12px">${inner}</div>`;

  // ---------- aggregations
  const sumDays = (a, b, i) => { let s = 0; if (!a) return null; for (const d of dates) if (d >= a && d <= b) for (const v of Object.values(daily[d])) s += v[i]; return s; };
  const bucket = (a, b, keyf) => { const out = new Map(); for (const d of dates) { if (d < a || d > b) continue; const kk = keyf(d); const x = out.get(kk) || {k:kk, st:{}, rev:0, sp:0, pr:0, cogs:0, src:new Set(), fix:false};
      for (const [st, v] of Object.entries(daily[d])) { const y = x.st[st] || (x.st[st] = {rev:0, sp:0, pr:0}); y.rev += v[0]; y.sp += v[1]; y.pr += v[2]; x.rev += v[0]; x.sp += v[1]; x.pr += v[2]; x.cogs += v[4] || 0; x.src.add(v[3]); }
      if (corrDays[d]) x.fix = true; out.set(kk, x); } return [...out.values()]; };
  const crow = (st, r) => { const c = k(st); return {o:r[1], nc:r[2], rev:r[3] * c, ncrev:r[4] * c, cogs:r[5] * c}; };
  const cust = gran => { const out = new Map(); for (const st of mk) { const o = HL.stores[st]; for (const r of (gran === 'week' ? o.weeks : o.months) || []) {
      const kk = gran === 'year' ? r[0].slice(0, 4) : r[0]; const x = crow(st, r); const b = out.get(kk) || {k:kk, o:0, nc:0, rev:0, ncrev:0, cogs:0}; for (const f in x) b[f] += x[f]; out.set(kk, b); } }
    return [...out.values()].sort((x, y) => x.k < y.k ? -1 : 1); };
  const hasDays = mk.every(st => (HL.stores[st].days || []).length), DC = {};
  if (hasDays) for (const st of mk) { const c = k(st); for (const r of HL.stores[st].days) { const b = DC[r[0]] || (DC[r[0]] = {o:0, nc:0, rev:0, ncrev:0, cogs:0}); b.o += r[1]; b.nc += r[2]; b.rev += r[3] * c; b.ncrev += r[4] * c; b.cogs += r[5] * c; } }
  const dck = Object.keys(DC).sort();
  const CM = hasDays ? null : cust('month'), CW = hasDays ? null : cust('week');
  const custIn = (a, b) => { const r = {o:0, nc:0, rev:0, ncrev:0, cogs:0}; if (!a) return null;
    if (hasDays) { for (const d of dck) if (d >= a && d <= b) for (const f in r) r[f] += DC[d][f]; return r; }
    for (const x of CM) if (mIn(x.k, a, b)) for (const f in r) r[f] += x[f]; return r; };
  const gc = hasDays ? g : g === 'day' ? 'week' : g;
  const cseries = (gr, a, b) => { if (!hasDays) return (gr === 'week' ? CW : cust(gr)).filter(r => gr === 'year' ? r.k >= a.slice(0, 4) && r.k <= b.slice(0, 4) : gr === 'week' ? r.k >= monday(a) && r.k <= b : mIn(r.k, a, b));
    const out = new Map(); for (const d of dck) { if (d < a || d > b) continue; const kk = KEY[gr](d), x = out.get(kk) || {k:kk, o:0, nc:0, rev:0, ncrev:0, cogs:0}; for (const f in DC[d]) x[f] += DC[d][f]; out.set(kk, x); } return [...out.values()]; };
  const monthRow = m => hasDays ? (cseries('month', m + '-01', mEnd(m))[0] || {nc:0, ncrev:0}) : (CM.find(r => r.k === m) || {nc:0, ncrev:0});
  const lt = new Map();
  for (const st of mk) { const c = k(st), fpo = ((HL.stores[st].ful || {}).perOrder || 0) * c;
    for (const r of HL.stores[st].ltv || []) { const b = lt.get(r.m) || {m:r.m, n:0, rall:0, gall:0, rep:0, rep60:0, m60:0, ful:0};
      b.n += r.n; b.rall += r.rall * r.n * c; b.gall += r.gall * r.n * c; b.rep += r.rep; b.rep60 += r.rep60 || 0; b.m60 += r.m60 || 0; b.ful += r.n * fpo;
      for (const w of [0, 30, 90, 180, 365]) if (r['m' + w]) { b['r' + w] = (b['r' + w] || 0) + r['r' + w] * r['m' + w] * c; b['g' + w] = (b['g' + w] || 0) + r['g' + w] * r['m' + w] * c; b['m' + w] = (b['m' + w] || 0) + r['m' + w]; }
      lt.set(r.m, b); } }
  const coh = new Map(); for (const st of mk) { const c = k(st); for (const [m, kk, act, rev, gp] of HL.stores[st].cohort || []) { const b = coh.get(m) || {}; const x = b[kk] || (b[kk] = {rev:0, gp:0, act:0}); x.rev += rev * c; x.gp += gp * c; x.act += act; coh.set(m, b); } }
  const ltvWin = (w, from, to) => { let n = 0, r = 0, gp = 0; for (const b of lt.values()) if (b.m >= from && b.m <= to && b['m' + w]) { n += b['m' + w]; r += b['r' + w]; gp += b['g' + w]; } return {n, r:n ? r / n : null, g:n ? gp / n : null}; };
  const cacIn = (a, b) => { const c = custIn(a, b), sp = sumDays(a, b, 1); return c && c.nc && sp ? sp / c.nc : null; };
  const ue = m => { const b = lt.get(m); if (!b) return null; const mo = monthRow(m), sp = sumDays(m + '-01', mEnd(m), 1), cac = mo.nc && sp ? sp / mo.nc : null, ful = b.n ? b.ful / b.n : 0;
    const aov = b.m0 ? b.r0 / b.m0 : null, gp0 = b.m0 ? b.g0 / b.m0 : null; let pay = null, rec = null, cg = 0, ca = 0; const cc = coh.get(m) || {};
    for (let K = 0; K <= 36 && addM(m, K) <= thisMonth; K++) { cg += cc[K] ? cc[K].gp : 0; ca += cc[K] ? cc[K].act : 0; const per = b.n ? (cg - ful * ca) / b.n : 0; rec = cac ? per / cac : null; if (cac && per >= cac) { pay = K; break; } }
    return {m, n:mo.nc || b.n, sp, cac, aov, gp0, ful, fc:gp0 != null && cac != null ? gp0 - ful - cac : null, amer:sp ? mo.ncrev / sp : null, r60:b.m60 ? b.rep60 / b.m60 : null, pay, rec, live:m === thisMonth}; };
  const months = (a, b) => monthsIn(a, b);

  // ---------- header + controls
  let h = freshBar() + `<div class="page-head"><div><div class="kicker">Owner only · nobody else can open this page or its data</div><h1>Business health</h1></div>
    <div class="meta">${FLAGS[S.market]} ${isAgg(S.market) ? mName(S.market) + ' (USD)' : S.market + ' · ' + curCode()} · data since ${MON(first.slice(0, 7))} ${first.slice(0, 4)}</div></div>
    <div class="htabs">${HTABS.map(([v, l]) => `<button data-ht="${v}" class="${tab === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${rangeBar()}<div class="hbar card"><span class="muted" style="font-size:11px">Per</span>${tabs('hg', g, [['day','Day'],['week','Week'],['month','Month'],['year','Year']])}
      <span class="hsep"></span><span class="muted" style="font-size:11px">Size</span>${tabs('hz', hz, [['s','S'],['m','M'],['l','L']])}
    </div>${(() => { const fl = mk.flatMap(st => Object.entries(HL.stores[st].fill || {}).filter(([d]) => d >= A && d <= Bd).map(([d, v]) => [st, d, v]));
      if (!fl.length) return ''; const by = {}; for (const [st, d, v] of fl) { const b = by[st] || (by[st] = {n:0, a:d, b:d, rev:0, px:0}); b.n++; b.rev += v[0] * k(st); if (v[2] === 'pixel') b.px++; if (d < b.a) b.a = d; if (d > b.b) b.b = d; }
      return `<div class="hfill">${Object.entries(by).map(([st, b]) => `<b>${FLAGS[st] || ''} ${st} ${fRange(b.a, b.b)}:</b> Triple Whale lost the Shopify orders of these ${b.n} days (it shows $0 sales), so revenue and profit here are restored: ${money(b.rev)} ${b.px ? 'from Triple Whale\'s site tracking, which sees about 88% of real orders, so the true number is a bit higher. Exact Shopify numbers replace it once Shopify is connected.' : 'from Shopify.'}`).join('<br>')}</div>`; })()}<div class="hz" style="--hfs:${Z.fs}px">`;
  const after = [];
  const TF = {size:Z.tk, family:'Poppins'}, TT = {titleFont:{size:Z.tk + 1, weight:'600', family:'Poppins'}, bodyFont:{size:Z.tk, family:'Poppins'}, padding:10, boxPadding:4};
  const ax = (stacked, money_) => ({x:{stacked, grid:{display:false}, ticks:{color:'#a3a3ad', maxRotation:0, autoSkip:true, maxTicksLimit:hz === 's' ? 8 : 12, font:TF}},
    y:{stacked, beginAtZero:true, grid:{color:'#2a2a31'}, ticks:{color:'#a3a3ad', font:TF, callback:v => money_ ? money(v) : (Math.abs(v) >= 1000 ? (v / 1000).toFixed(0) + 'k' : v)}}});
  const opt = (stacked, money_, extra = {}) => ({responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}, tooltip:{mode:'index', intersect:false, ...TT, ...(money_ ? {callbacks:{label:c => `${c.dataset.label}: ${money(c.raw)}`}} : {})}}, scales:ax(stacked, money_), ...extra});
  const yT = cb => ({color:'#a3a3ad', font:TF, ...(cb ? {callback:cb} : {})});
  const pctOpt = (extra = {}) => ({responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}, tooltip:{mode:'index', intersect:false, ...TT, callbacks:{label:c => `${c.dataset.label}: ${c.raw == null ? '–' : c.raw + '%'}`}}},
    scales:{x:ax(false).x, y:{beginAtZero:true, grid:{color:'#2a2a31'}, ticks:yT(v => v + '%')}}, ...extra});
  const line = (label, data, col, ex = {}) => ({type:'line', label, data, borderColor:col, backgroundColor:col, borderWidth:2, pointRadius:hz === 'l' ? 3 : 1.5, tension:.25, ...ex});
  const bar = (label, data, col, ex = {}) => ({label, data, backgroundColor:col, borderRadius:2, maxBarThickness:Z.bar, ...ex});
  const mk1 = (id, cfg) => after.push(() => { const el = $('#' + id); if (el) charts[id] = new Chart(el, cfg); });

  // ---------- shared pieces
  const pr = bucket(A, Bd, KEY[g]);
  const profitChart = (id, rows) => mk1(id, {type:'bar', data:{labels:rows.map(b => SH[g](b.k)), datasets:mk.map(st => bar(st, rows.map(b => b.st[st] ? +b.st[st].pr.toFixed(0) : 0), MKC[st]))},
    options:{...opt(true, true), plugins:{legend:{display:false}, tooltip:{mode:'index', intersect:false, ...TT, filter:c => c.raw !== 0,
      callbacks:{title:it => `${it[0].label}  ·  Total ${money(it.reduce((x, c) => x + c.raw, 0))}`, label:c => `${c.dataset.label}: ${money(c.raw)}`}}}}});
  const tot = {pr:sumDays(A, Bd, 2), rev:sumDays(A, Bd, 0), sp:sumDays(A, Bd, 1)}, ctot = CA ? {pr:sumDays(CA, CB, 2), rev:sumDays(CA, CB, 0), sp:sumDays(CA, CB, 1)} : {};
  const cu = custIn(A, Bd), ccu = CA ? custIn(CA, CB) : null;
  { const L3 = ltvWin(365, addM(thisMonth, -24), addM(thisMonth, -13)), C3 = cacIn(addM(thisMonth, -24) + '-01', mEnd(addM(thisMonth, -13))), lu = ue(addM(thisMonth, -1)) || {};
    let aN = 0, aR = 0; for (const b of lt.values()) { aN += b.n; aR += b.rep; }
    const r60s = monthsIn(addM(thisMonth, -6), mEnd(addM(thisMonth, -3))).map(ue).filter(u => u && u.r60 != null); let rn = 0, rw = 0; for (const u of r60s) { rn += u.n; rw += u.r60 * u.n; }
    const oc = [...lt.keys()].sort().filter(m => m <= addM(thisMonth, -6)).slice(-1)[0]; let lift = '';
    if (oc) { const b = coh.get(oc) || {}, n = (lt.get(oc) || {}).n || 1; let s0 = b[0] ? b[0].rev : 0, s = 0; for (const kk in b) s += b[kk].rev; lift = `The ${MONL(oc)} cohort started at <b>${money(s0 / n, 0)}</b> per customer and is at <b>${money(s / n, 0)}</b> now (<b>+${((s / s0 - 1) * 100).toFixed(0)}%</b> from repeat orders).`; }
    const E = {}; for (const st of mk) for (const r of HL.stores[st].email || []) if (mIn(r.m, A, Bd)) for (const f in r) if (f !== 'm') E[f] = (E[f] || 0) + r[f];
    const tpl = (HL.trust || []).map(t => `${t.domain} <b>${t.score != null ? t.score.toFixed(1) : '–'}</b> (${int(t.n)} reviews)`).join(', ');
    let jn = 0, jw = 0; for (const st of mk) { const j = HL.stores[st].judgeme || {}; if (j.reviews) { jn += j.reviews; jw += j.reviews * j.rating; } }
    HCTX = {netM:tot.rev ? tot.pr / tot.rev : null, mer:tot.rev ? tot.sp / tot.rev : null, other:tot.rev ? (tot.rev - tot.sp - tot.pr) / tot.rev : null, avgDay:money(tot.pr / nd), totPr:money(tot.pr),
      profDays:(() => { const dd = bucket(A, Bd, KEY.day); return `${dd.filter(b => b.pr > 0).length} of ${dd.length}`; })(), retShare:cu && cu.o ? (cu.o - cu.nc) / cu.o : null, allRep:aN ? aR / aN : null,
      gm:cu && cu.rev ? 1 - cu.cogs / cu.rev : null, cogsP:cu && cu.rev ? cu.cogs / cu.rev : null, amer:tot.sp && cu ? x2(cu.ncrev / tot.sp) : '–', roas:tot.sp ? x2(tot.rev / tot.sp) : '–',
      aovcac:lu.aov && lu.cac ? x2(lu.aov / lu.cac) : '–', fc:lu.fc != null ? money(lu.fc, 0) : '–', cacLm:lu.cac != null ? money(lu.cac, 0) : '–', r60:rn ? PCT(rw / rn) : '–', lift,
      l365:L3.r != null ? money(L3.r, 0) : '–', ltvcac:L3.g && C3 ? x2(L3.g / C3) : '–',
      email:E.recv ? `<b>${int(E.recv)}</b> emails to <b>${int(E.recv_u)}</b> people in these dates, net list growth <b>${int((E.sub || 0) - (E.unsub || 0) - (E.spam_u || 0))}</b>.` : 'No Klaviyo data for this market.',
      spam:E.recv ? `<b>${(E.spam / E.recv * 100).toFixed(3)}%</b> in these dates.` : '–', tp:tpl ? 'TrustScore ' + tpl + '.' : '', jm:jn ? `Judge.me <b>${(jw / jn).toFixed(2)}</b> on ${int(jn)} product reviews.` : ''}; }
  const profStat = cs('Total profit', money(tot.pr), tot.pr >= 0 ? 'good' : 'bad') + cs('Avg / day', money(tot.pr / nd), tot.pr >= 0 ? 'good' : 'bad') + (CA ? cs('vs ' + CL, vs(tot.pr, ctot.pr).replace(/<span class="muted">.*$/, '')) : '');

  if (tab === 'overview') {
    const life = sumDays('0000', today, 2), L365 = ltvWin(365, addM(thisMonth, -24), addM(thisMonth, -13)), C365 = cacIn(addM(thisMonth, -24) + '-01', mEnd(addM(thisMonth, -13)));
    const lmU = ue(addM(thisMonth, -1)) || {}, tp = HL.trust || [];
    let jn = 0, jw = 0; for (const st of mk) { const j = HL.stores[st].judgeme || {}; if (j.reviews) { jn += j.reviews; jw += j.reviews * j.rating; } }
    const em = new Map(); for (const st of mk) for (const r of HL.stores[st].email || []) { if (!mIn(r.m, A, Bd)) continue; const b = em.get('x') || {}; for (const f in r) if (f !== 'm') b[f] = (b[f] || 0) + r[f]; em.set('x', b); }
    const e = em.get('x') || {};
    h += `<h2 class="sec" style="margin-top:18px">In these dates</h2>` + grid(
      kp('Net profit', money(tot.pr), vs(tot.pr, ctot.pr), tot.pr >= 0 ? 'good' : 'bad') +
      kp('Revenue', money(tot.rev), vs(tot.rev, ctot.rev)) +
      kp('Ad spend', money(tot.sp), vs(tot.sp, ctot.sp, true)) +
      kp('Net margin', pct(tot.rev ? tot.pr / tot.rev : null, 1), CA && ctot.rev ? `${pct(ctot.pr / ctot.rev, 1)} before` : '') +
      kp('MER', pct(tot.rev ? tot.sp / tot.rev : null, 1), 'ad spend ÷ revenue, lower is better') +
      kp('New customers', int(cu.nc), vs(cu.nc, ccu && ccu.nc)) +
      kp('Returning orders', int(cu.o - cu.nc), vs(cu.o - cu.nc, ccu && ccu.o - ccu.nc)) +
      kp('CAC', cu.nc ? money(tot.sp / cu.nc, 0) : '–', vs(cu.nc ? tot.sp / cu.nc : null, ccu && ccu.nc ? ctot.sp / ccu.nc : null, true)) +
      kp('aMER', tot.sp ? x2(cu.ncrev / tot.sp) : '–', 'new-customer revenue ÷ ad spend') +
      kp('Gross margin', pct(cu.rev ? 1 - cu.cogs / cu.rev : null, 0), `COGS ${pct(cu.rev ? cu.cogs / cu.rev : null, 1)} of revenue`));
    if (pre === 'all') h += `<h2 class="sec" style="margin-top:22px">All time</h2>` + grid(
      kp('Profit since day one', money(life), `since ${MON(first.slice(0, 7))} ${first.slice(0, 4)}`, life >= 0 ? 'good' : 'bad') +
      kp('LTV after 365 days', L365.r != null ? money(L365.r, 0) : '–', `gross profit ${L365.g != null ? money(L365.g, 0) : '–'}`) +
      kp('LTV / CAC (365 days)', L365.g && C365 ? x2(L365.g / C365) : '–', 'gross-profit LTV ÷ CAC, customers acquired 13 to 24 months ago') +
      kp('First-order contribution', lmU.fc != null ? money(lmU.fc, 0) : '–', `per new customer, ${MONL(addM(thisMonth, -1))}`, lmU.fc >= 0 ? 'good' : 'bad') +
      tp.map(t => kp('Trustpilot ' + (t.domain.endsWith('.co.uk') ? '.co.uk' : '.com'), `${t.score != null ? t.score.toFixed(1) : '–'}<small style="font-size:14px;color:var(--muted)"> / 5</small>`, `${int(t.n)} reviews`, t.score >= 4 ? 'good' : 'bad')).join('') +
      kp('Judge.me', jn ? (jw / jn).toFixed(2) + '<small style="font-size:14px;color:var(--muted)"> / 5</small>' : '–', `${int(jn)} product reviews`, 'good') +
      kp('Email list growth', e.recv != null ? ((e.sub - e.unsub - e.spam_u) >= 0 ? '+' : '') + int(e.sub - e.unsub - e.spam_u) : '–', 'new subscribers − unsubscribes − spam, these dates') +
      kp('Customer service', HL.support ? '' : '–', HL.support ? '' : 'Gorgias not connected yet'));
    h += `<div class="grid charts3" style="grid-template-columns:1fr 1fr;margin-top:14px">${card('hoP', 'Profit', `per ${g}`, mk.length > 1 ? lg(mk.map(st => [st, MKC[st]])) : '', 260, profStat)}
      ${card('hoC', 'New vs returning customers', `orders per ${gc}`, lg([['New', '#b38b33'], ['Returning', '#3a80c4']]), 260, cs('New', int(cu.nc)) + cs('Returning', int(cu.o - cu.nc)) + cs('New / day', int(cu.nc / nd)))}</div>`;
    profitChart('hoP', pr);
    const cr = cseries(gc, A, Bd);
    mk1('hoC', {type:'bar', data:{labels:cr.map(r => SH[gc](r.k)), datasets:[bar('New', cr.map(r => r.nc), '#b38b33'), bar('Returning', cr.map(r => r.o - r.nc), '#3a80c4')]}, options:opt(false, false)});
  }

  if (tab === 'profit') {
    h += grid(kp('Total profit', money(tot.pr), vs(tot.pr, ctot.pr), tot.pr >= 0 ? 'good' : 'bad') + kp('Average per day', money(tot.pr / nd), CA ? vs(tot.pr / nd, ctot.pr / Math.max(1, nDays(CA, CB))) : '', tot.pr >= 0 ? 'good' : 'bad') +
      kp('Revenue', money(tot.rev), vs(tot.rev, ctot.rev)) + kp('Ad spend', money(tot.sp), vs(tot.sp, ctot.sp, true)) +
      kp('Net margin', pct(tot.rev ? tot.pr / tot.rev : null, 1), CA && ctot.rev ? `${pct(ctot.pr / ctot.rev, 1)} in the compare dates` : '') +
      kp('Profitable ' + g + 's', pr.length ? `${pr.filter(b => b.pr > 0).length} / ${pr.length}` : '–', pr.length ? `best ${money(Math.max(...pr.map(b => b.pr)))} · worst ${money(Math.min(...pr.map(b => b.pr)))}` : ''), 170);
    h += `<div style="margin-top:12px">${card('hpP', 'Profit', `per ${g} · ${mk.length > 1 ? 'each market stacked' : S.market}`, mk.length > 1 ? lg(mk.map(st => [st, MKC[st]])) : '', 320, profStat)}</div>`;
    profitChart('hpP', pr);
    // sheet-style table: newest first, scrolls inside its own box, green / red boxes
    const one = mk.length === 1, rows = pr.slice().reverse(), wk = {};
    if (g === 'day') for (const b of pr) wk[monday(b.k)] = (wk[monday(b.k)] || 0) + b.pr;
    const q95 = arr => { const v = arr.map(Math.abs).sort((x, y) => x - y); return v.length ? v[Math.floor(v.length * .95)] || v[v.length - 1] || 1 : 1; };
    const scale = {}; for (const st of mk) scale[st] = q95(pr.filter(b => b.st[st]).map(b => b.st[st].pr)); scale.T = q95(pr.map(b => b.pr)); scale.W = q95(Object.values(wk));
    const box = (v, sc, strong, soft) => { if (v == null) return '<td class="num"><span class="muted">–</span></td>'; const a2 = ((0.12 + 0.5 * Math.min(1, Math.abs(v) / (sc || 1))) * (soft ? 0.45 : 1)).toFixed(2);
      return `<td class="num pb"><span class="${v >= 0 ? 'pos' : 'neg'}" style="background:${v >= 0 ? `rgba(79,163,122,${a2})` : `rgba(207,70,64,${a2})`}">${strong ? '<b>' : ''}${money(v)}${strong ? '</b>' : ''}</span></td>`; };
    const roas = (r, sp) => sp ? (r / sp).toFixed(2) : '–', mg = (p2, r) => r ? pct(p2 / r, 1) : '–';
    const tm = {}; for (const st of mk) { tm[st] = {pr:0, rev:0, sp:0}; for (const b of pr) if (b.st[st]) for (const f of ['pr', 'rev', 'sp']) tm[st][f] += b.st[st][f]; }
    const head = one ? `<th>Revenue</th><th>Ad spend</th><th>ROAS</th><th>Margin</th><th>Profit</th>` : `${mk.map(st => `<th>${FLAGS[st]} ${st}</th>`).join('')}<th>Revenue</th><th>Ad spend</th><th>ROAS</th><th>Margin</th><th>Total profit</th>`;
    const totRow = `<tr class="tot"><td class="l">Total · ${pr.length} ${g}${pr.length > 1 ? 's' : ''}</td>${one ? '' : mk.map(st => box(tm[st].pr, 0, true, true)).join('')}<td class="num">${money(tot.rev)}</td><td class="num">${money(tot.sp)}</td><td class="num">${roas(tot.rev, tot.sp)}</td><td class="num">${mg(tot.pr, tot.rev)}</td>${box(tot.pr, 0, true)}${g === 'day' ? '<td></td>' : ''}</tr>`;
    const body = rows.map(b => { const endW = g === 'day' && (P(b.k).getUTCDay() === 0 || b.k === pr[pr.length - 1].k);
      return `<tr${b.fix ? ` title="${esc((corrDays[b.k] || []).flatMap(x => x.notes || []).join(' · ') || 'Profit corrected on this day')}"` : ''}${endW ? ' class="wend"' : ''}><td class="l">${LAB[g](b.k)}</td>${one ? '' : mk.map(st => box(b.st[st] ? b.st[st].pr : null, scale[st], false, true)).join('')}
        <td class="num">${money(b.rev)}</td><td class="num">${money(b.sp)}</td><td class="num">${roas(b.rev, b.sp)}</td><td class="num">${mg(b.pr, b.rev)}</td>${box(b.pr, scale.T, true)}${g === 'day' ? (endW ? box(wk[monday(b.k)], scale.W, true) : '<td></td>') : ''}</tr>`; }).join('');
    h += `<div class="chart-top" style="margin-top:20px"><h2 class="sec" style="margin:0">Profit per ${g} <small>newest first · scroll inside the table</small></h2>${infoBtn('ptab')}</div>
      <div class="hsheet" style="max-height:${Math.round(560 * Z.h)}px"><table class="hdaily"><thead><tr><th class="l">${g === 'day' ? 'Date' : g[0].toUpperCase() + g.slice(1)}</th>${head}${g === 'day' ? '<th>Week</th>' : ''}</tr>${totRow}</thead><tbody>${body}</tbody></table></div>
      <div class="note">Week = profit of that Monday to Sunday week, shown on the Sunday. US 19-20 Aug and 24 Sep 2026 are corrected for the order-edit refund bug.</div>`;
    const cum = []; let run = 0; for (const b of pr) { run += b.pr; cum.push(+run.toFixed(0)); }
    h += `<div class="grid charts3" style="grid-template-columns:1fr 1fr;margin-top:14px">${card('hpCum', 'Cumulative profit', 'running total over these dates', '', 220, cs('End', money(run), run >= 0 ? 'good' : 'bad'))}${card('hpM', 'Net margin', `profit ÷ revenue per ${g}`, '', 220, cs('Average', mg(tot.pr, tot.rev)))}</div>`;
    mk1('hpCum', {type:'line', data:{labels:pr.map(b => SH[g](b.k)), datasets:[line('Cumulative profit', cum, '#4fa37a', {fill:true, backgroundColor:'rgba(79,163,122,.12)'})]}, options:opt(false, true)});
    mk1('hpM', {type:'line', data:{labels:pr.map(b => SH[g](b.k)), datasets:[line('Net margin', pr.map(b => b.rev ? +(b.pr / b.rev * 100).toFixed(1) : null), '#c7b48b')]}, options:pctOpt()});
  }

  if (tab === 'customers') {
    const L365 = ltvWin(365, addM(thisMonth, -24), addM(thisMonth, -13)), L90 = ltvWin(90, addM(thisMonth, -15), addM(thisMonth, -4)), C365 = cacIn(addM(thisMonth, -24) + '-01', mEnd(addM(thisMonth, -13))), C90 = cacIn(addM(thisMonth, -15) + '-01', mEnd(addM(thisMonth, -4)));
    let allN = 0, allRep = 0; for (const b of lt.values()) { allN += b.n; allRep += b.rep; }
    const ums = months(A, Bd).map(ue).filter(Boolean), full = ums.filter(u => !u.live), wsum = (f, w) => { let a = 0, n = 0; for (const u of full) if (u[f] != null) { a += u[f] * u[w]; n += u[w]; } return n ? a / n : null; };
    h += grid(kp('New customers', int(cu.nc), vs(cu.nc, ccu && ccu.nc)) + kp('Returning orders', int(cu.o - cu.nc), vs(cu.o - cu.nc, ccu && ccu.o - ccu.nc)) + kp('Returning share', pct(cu.o ? (cu.o - cu.nc) / cu.o : null, 1), 'of all orders') +
      kp('CAC', cu.nc ? money(tot.sp / cu.nc, 0) : '–', vs(cu.nc ? tot.sp / cu.nc : null, ccu && ccu.nc ? ctot.sp / ccu.nc : null, true)) + kp('aMER', tot.sp ? x2(cu.ncrev / tot.sp) : '–', 'new-customer revenue ÷ ad spend · Ridge') +
      kp('First-order AOV : CAC', x2(wsum('aov', 'n') && wsum('cac', 'n') ? wsum('aov', 'n') / wsum('cac', 'n') : null), 'HexClad: real margin on order one') + kp('First-order contribution', wsum('fc', 'n') != null ? money(wsum('fc', 'n'), 0) : '–', 'per new customer, complete months in these dates', wsum('fc', 'n') >= 0 ? 'good' : 'bad') +
      kp('LTV after 90 / 365 days', `${L90.r != null ? money(L90.r, 0) : '–'} / ${L365.r != null ? money(L365.r, 0) : '–'}`, 'revenue per new customer') + kp('LTV / CAC (365 days)', L365.g && C365 ? x2(L365.g / C365) : '–', `gross profit · 90 days: ${L90.g && C90 ? x2(L90.g / C90) : '–'}`) +
      kp('60-day reorder rate', pct(wsum('r60', 'n'), 1), 'customers who ordered again within 60 days') + kp('Repeat customers', pct(allN ? allRep / allN : null, 1), 'bought 2+ times, all time'), 175);
    // charts
    const cr = cseries(gc, A, Bd);
    h += `<div class="grid charts3" style="grid-template-columns:1fr 1fr;margin-top:14px">${card('hcC', 'New vs returning customers', `orders per ${gc}`, lg([['New', '#b38b33'], ['Returning', '#3a80c4']]), 0, cs('New', int(cu.nc)) + cs('Returning', int(cu.o - cu.nc)))}
      ${card('hcG', 'Growth vs previous ' + gc, 'new vs returning orders', lg([['New', '#b38b33'], ['Returning', '#3a80c4']]))}
      ${card('hcA', 'CAC and first-order AOV', 'per month', lg([['First-order AOV', '#c7b48b'], ['CAC', '#cf4640'], ['First-order contribution', '#4fa37a']]))}
      ${card('hcM', 'aMER', 'new-customer revenue ÷ ad spend per month', '')}
      ${card('hcL', 'LTV curves', 'cumulative revenue per customer by months since first order, last 8 cohorts', '', 280)}
      ${card('hcR', 'Retention curve', '% of each cohort ordering in month N (month 1 onwards)', '', 280)}</div>`;
    mk1('hcC', {type:'bar', data:{labels:cr.map(r => SH[gc](r.k)), datasets:[bar('New', cr.map(r => r.nc), '#b38b33'), bar('Returning', cr.map(r => r.o - r.nc), '#3a80c4')]}, options:opt(false, false)});
    const allc = cseries(gc, first, Bd), grw = (r, f) => { const i = allc.findIndex(x => x.k === r.k), p = allc[i - 1]; return p && f(p) ? +((f(r) / f(p) - 1) * 100).toFixed(0) : null; };
    mk1('hcG', {type:'line', data:{labels:cr.map(r => SH[gc](r.k)), datasets:[line('New', cr.map(r => grw(r, x => x.nc)), '#b38b33'), line('Returning', cr.map(r => grw(r, x => x.o - x.nc)), '#3a80c4')]}, options:pctOpt()});
    mk1('hcA', {type:'line', data:{labels:ums.map(u => SH.month(u.m)), datasets:[line('First-order AOV', ums.map(u => u.aov && +u.aov.toFixed(0)), '#c7b48b'), line('CAC', ums.map(u => u.cac && +u.cac.toFixed(0)), '#cf4640'), line('First-order contribution', ums.map(u => u.fc != null ? +u.fc.toFixed(0) : null), '#4fa37a')]}, options:opt(false, true)});
    mk1('hcM', {type:'bar', data:{labels:ums.map(u => SH.month(u.m)), datasets:[bar('aMER', ums.map(u => u.amer != null ? +u.amer.toFixed(2) : null), '#b38b33')]}, options:opt(false, false)});
    const lastC = [...lt.keys()].sort().filter(m => m <= addM(thisMonth, -1)).slice(-8), pal = ['#3a80c4', '#cf4640', '#b38b33', '#8f74d6', '#4fa37a', '#e08a3c', '#c7b48b', '#8a8a94'], KMAX = 12;
    mk1('hcL', {type:'line', data:{labels:Array.from({length:KMAX + 1}, (_, i) => 'M' + i), datasets:lastC.map((m, i) => { const b = coh.get(m) || {}, n = (lt.get(m) || {}).n || 1; let s = 0;
      return line(MON(m) + ' ' + m.slice(2, 4), Array.from({length:KMAX + 1}, (_, K) => { if (addM(m, K) > thisMonth) return null; s += b[K] ? b[K].rev : 0; return +(s / n).toFixed(0); }), pal[i]); })},
      options:{...opt(false, true), plugins:{legend:{display:true, labels:{color:'#a3a3ad', boxWidth:10, font:TF}}, tooltip:{mode:'index', intersect:false, callbacks:{label:c => `${c.dataset.label}: ${money(c.raw)}`}}}}});
    mk1('hcR', {type:'line', data:{labels:Array.from({length:KMAX}, (_, i) => 'M' + (i + 1)), datasets:lastC.map((m, i) => { const b = coh.get(m) || {}, n = (lt.get(m) || {}).n || 1;
      return line(MON(m) + ' ' + m.slice(2, 4), Array.from({length:KMAX}, (_, K) => addM(m, K + 1) > thisMonth ? null : +((b[K + 1] ? b[K + 1].act : 0) / n * 100).toFixed(2)), pal[i]); })},
      options:{...pctOpt(), plugins:{legend:{display:true, labels:{color:'#a3a3ad', boxWidth:10, font:TF}}, tooltip:{mode:'index', intersect:false, callbacks:{label:c => `${c.dataset.label}: ${c.raw}%`}}}}});
    // unit economics table
    h += `<div class="chart-top" style="margin-top:24px"><h2 class="sec" style="margin:0">Unit economics per month <small>HexClad: margin on order one · Ridge: aMER · payback in 3 to 6 months</small></h2>${infoBtn('ue')}</div>` + tblWrap(`<table><thead><tr><th class="l">Month</th><th>New customers</th><th>Ad spend</th><th>CAC</th><th>First-order AOV</th><th>AOV : CAC</th><th>First-order gross profit</th><th>Fulfilment & fees</th><th>First-order contribution</th><th>aMER</th><th>60-day reorder</th><th>Payback</th></tr></thead><tbody>
      ${ums.slice().reverse().map(u => `<tr${u.live ? ' style="opacity:.75"' : ''}><td class="l">${MONL(u.m)}${u.live ? ' <span class="muted">(running)</span>' : ''}</td><td class="num">${int(u.n)}</td><td class="num">${money(u.sp)}</td><td class="num">${u.cac != null ? money(u.cac, 0) : '–'}</td>
        <td class="num">${u.aov != null ? money(u.aov, 0) : '–'}</td><td class="num ${u.aov && u.cac ? (u.aov / u.cac >= 2 ? 'good' : u.aov / u.cac < 1.3 ? 'bad' : '') : ''}">${u.aov && u.cac ? x2(u.aov / u.cac) : '–'}</td><td class="num">${u.gp0 != null ? money(u.gp0, 0) : '–'}</td><td class="num">${money(u.ful, 0)}</td>
        <td class="num ${u.fc == null ? '' : u.fc >= 0 ? 'good' : 'bad'}"><b>${u.fc != null ? money(u.fc, 0) : '–'}</b></td><td class="num">${u.amer != null ? x2(u.amer) : '–'}</td><td class="num">${u.r60 != null && !u.live ? pct(u.r60, 1) : '–'}</td>
        <td class="num ${u.pay == null ? '' : u.pay <= 3 ? 'good' : u.pay <= 6 ? '' : 'bad'}">${u.pay === 0 ? 'first order' : u.pay != null ? u.pay + ' mo' : u.rec != null ? '<span class="muted">' + pct(Math.max(0, u.rec), 0) + ' back</span>' : '–'}</td></tr>`).join('')}</tbody></table>`);
    // cohort table
    const hm = S.hlm || 'rev', KS = [0, 1, 2, 3, 6, 9, 12, 18, 24], cms = [...lt.keys()].sort().filter(m => mIn(m, A, Bd) || pre === 'all').reverse().slice(0, S.hcoAll ? 999 : 24);
    const cell = (m, K) => { if (addM(m, K) > thisMonth) return null; const b = coh.get(m) || {}, n = (lt.get(m) || {}).n; if (!n) return null; let s = 0; for (const kk in b) if (+kk <= K) s += b[kk][hm === 'rev' ? 'rev' : 'gp']; return {v:s / n, part:addM(m, K) === thisMonth}; };
    let vmax = 1; for (const m of cms) for (const K of KS) { const c = cell(m, K); if (c && c.v > vmax) vmax = c.v; }
    h += `<div class="chart-top" style="margin-top:24px"><h2 class="sec" style="margin:0">LTV cohorts <small>${hm === 'rev' ? 'revenue' : 'gross profit'} per customer by month of first order, cumulative</small></h2><div class="ch-r">${tabs('hlm', hm, [['rev','Revenue'],['gp','Gross profit']])}${infoBtn('coh')}</div></div>` +
      tblWrap(`<table class="cohort"><thead><tr><th class="l">First order</th><th>Customers</th><th>CAC</th>${KS.map(K => `<th>${K === 0 ? 'Month 0' : 'Month ' + K}</th>`).join('')}<th>LTV / CAC<br><small>month 12, GP</small></th><th>Bought again</th></tr></thead><tbody>
      ${cms.map(m => { const b = lt.get(m), u = ue(m) || {}; let g12 = null; if (addM(m, 12) <= thisMonth) { const cc = coh.get(m) || {}; let s = 0; for (const kk in cc) if (+kk <= 12) s += cc[kk].gp; g12 = b.n ? s / b.n : null; }
        return `<tr><td class="l">${MON(m)} ${m.slice(0, 4)}</td><td class="num">${int(b.n)}</td><td class="num">${u.cac != null ? money(u.cac, 0) : '–'}</td>${KS.map(K => { const c = cell(m, K); return c ? `<td class="num" style="background:rgba(179,139,51,${(0.08 + 0.5 * Math.max(0, c.v) / vmax).toFixed(2)})${c.part ? ';font-style:italic;opacity:.75' : ''}">${money(c.v, 0)}</td>` : '<td></td>'; }).join('')}
          <td class="num ${g12 && u.cac ? (g12 / u.cac >= 3 ? 'good' : g12 / u.cac < 1 ? 'bad' : '') : ''}">${g12 && u.cac ? x2(g12 / u.cac) : '–'}</td><td class="num">${pct(b.n ? b.rep / b.n : null, 1)}</td></tr>`; }).join('')}</tbody></table>`) +
      (S.hcoAll ? '' : `<button class="btn ghost sm" data-more="co" style="margin-top:10px">Show every cohort since 2022</button>`) +
      `<div class="note">Cohorts follow the date bar (first-order month inside the dates). Italic = month still running. Fulfilment & fees = Triple Whale handling + payment fees per order over the last 12 months. Benchmarks: durables make money on order one (HexClad), payback 3 to 6 months, LTV:CAC 3x over 3 years.</div>`;
  }

  if (tab === 'margins') {
    const cr = cseries(gc, A, Bd);
    const ful = mk.reduce((x, st) => x + ((HL.stores[st].ful || {}).perOrder || 0) * k(st) * (cu.o / mk.length), 0);
    h += grid(kp('Revenue', money(cu.rev), vs(cu.rev, ccu && ccu.rev)) + kp('COGS', money(cu.cogs), vs(cu.cogs, ccu && ccu.cogs, true)) + kp('COGS % of revenue', pct(cu.rev ? cu.cogs / cu.rev : null, 1), ccu && ccu.rev ? `${pct(ccu.cogs / ccu.rev, 1)} before` : '') +
      kp('Gross margin', pct(cu.rev ? 1 - cu.cogs / cu.rev : null, 0), 'after COGS') + kp('COGS per order', cu.o ? money(cu.cogs / cu.o, 2) : '–', `${int(cu.o)} orders`) + kp('MER', pct(tot.rev ? tot.sp / tot.rev : null, 1), 'ad spend ÷ revenue') + kp('Net margin', pct(tot.rev ? tot.pr / tot.rev : null, 1), 'after every cost Triple Whale knows'), 170);
    h += `<div class="grid charts3" style="grid-template-columns:1fr 1fr;margin-top:14px">${card('hmK', 'Revenue vs COGS', `${curCode()} per ${gc}`, lg([['Revenue', '#c7b48b'], ['COGS', '#cf4640']]), 0, cs('Revenue', money(cu.rev)) + cs('COGS', money(cu.cogs)))}${card('hmKp', 'COGS as % of revenue', 'lower is better', '')}
      ${card('hmW', 'Where each dollar of revenue goes', `per ${g}, from the daily profit data`, lg([['Ad spend', '#3a80c4'], ['Profit', '#4fa37a'], ['Other costs (COGS, fees, shipping...)', '#8a8a94']]))}${card('hmN', 'Net margin and MER', `per ${g}`, lg([['Net margin', '#4fa37a'], ['MER (ad spend ÷ revenue)', '#3a80c4']]))}</div>`;
    mk1('hmK', {type:'line', data:{labels:cr.map(r => SH[gc](r.k)), datasets:[line('Revenue', cr.map(r => +r.rev.toFixed(0)), '#c7b48b', {fill:true, backgroundColor:'rgba(199,180,139,.12)'}), line('COGS', cr.map(r => +r.cogs.toFixed(0)), '#cf4640', {fill:true, backgroundColor:'rgba(207,70,64,.15)'})]},
      options:{...opt(false, true), plugins:{legend:{display:false}, tooltip:{mode:'index', intersect:false, callbacks:{label:c => `${c.dataset.label}: ${money(c.raw)}`, footer:it => it.length > 1 && it[0].raw ? 'COGS = ' + (it[1].raw / it[0].raw * 100).toFixed(1) + '% of revenue' : ''}}}}});
    mk1('hmKp', {type:'line', data:{labels:cr.map(r => SH[gc](r.k)), datasets:[line('COGS %', cr.map(r => r.rev ? +(r.cogs / r.rev * 100).toFixed(1) : null), '#cf4640')]}, options:pctOpt()});
    mk1('hmW', {type:'bar', data:{labels:pr.map(b => SH[g](b.k)), datasets:[bar('Ad spend', pr.map(b => b.rev ? +(b.sp / b.rev * 100).toFixed(1) : null), '#3a80c4'), bar('Profit', pr.map(b => b.rev ? +(b.pr / b.rev * 100).toFixed(1) : null), '#4fa37a'),
      bar('Other costs (COGS, fees, shipping...)', pr.map(b => b.rev ? +((b.rev - b.sp - b.pr) / b.rev * 100).toFixed(1) : null), '#8a8a94')]}, options:{...pctOpt(), scales:{x:{...ax(true).x}, y:{stacked:true, grid:{color:'#2a2a31'}, ticks:yT(v => v + '%')}}}});
    mk1('hmN', {type:'line', data:{labels:pr.map(b => SH[g](b.k)), datasets:[line('Net margin', pr.map(b => b.rev ? +(b.pr / b.rev * 100).toFixed(1) : null), '#4fa37a'), line('MER', pr.map(b => b.rev ? +(b.sp / b.rev * 100).toFixed(1) : null), '#3a80c4')]}, options:pctOpt()});
    const rows = cr.slice().reverse();
    h += tblWrap(`<table><thead><tr><th class="l">${gc[0].toUpperCase() + gc.slice(1)}</th><th>Revenue</th><th>COGS</th><th>COGS %</th><th>Gross profit</th><th>Gross margin</th><th>Orders</th><th>COGS / order</th></tr></thead><tbody>${rows.map(r => `<tr><td class="l">${LAB[gc](r.k)}</td><td class="num">${money(r.rev)}</td><td class="num"><b>${money(r.cogs)}</b></td><td class="num">${r.rev ? pct(r.cogs / r.rev, 1) : '–'}</td><td class="num">${money(r.rev - r.cogs)}</td><td class="num">${r.rev ? pct(1 - r.cogs / r.rev, 0) : '–'}</td><td class="num">${int(r.o)}</td><td class="num">${r.o ? money(r.cogs / r.o, 2) : '–'}</td></tr>`).join('')}</tbody></table>`) +
      `<div class="note">"Other costs" = revenue − ad spend − net profit: COGS, handling, payment fees, shipping, refunds and custom expenses. COGS falls from about 30% to 15% of revenue in March 2025 in Triple Whale's order data, most likely a change in the product costs set in Triple Whale.</div>`;
  }

  if (tab === 'email') {
    const emk = mk.filter(st => (HL.stores[st].email || []).length);
    if (!emk.length) h += '<div class="empty">No Klaviyo data for this market (DE and NL have no Klaviyo key).</div>';
    else {
      const em = new Map(), eg = gc === 'year' ? 'year' : 'month';
      for (const st of emk) for (const r of HL.stores[st].email) { const kk = eg === 'year' ? r.m.slice(0, 4) : r.m; const b = em.get(kk) || {k:kk}; for (const f in r) if (f !== 'm') b[f] = (b[f] || 0) + r[f]; em.set(kk, b); }
      const er = [...em.values()].sort((x, y) => x.k < y.k ? -1 : 1).filter(r => eg === 'year' ? r.k >= A.slice(0, 4) && r.k <= Bd.slice(0, 4) : mIn(r.k, A, Bd));
      const sumE = (a, b) => { const o = {}; if (!a) return null; for (const st of emk) for (const r of HL.stores[st].email) if (mIn(r.m, a, b)) for (const f in r) if (f !== 'm') o[f] = (o[f] || 0) + r[f]; return o; };
      const e = sumE(A, Bd) || {}, pe = CA ? sumE(CA, CB) : null, rt = (r, f) => r && r.recv ? (r[f] || 0) / r.recv : null, net = r => r ? (r.sub || 0) - (r.unsub || 0) - (r.spam_u || 0) : null;
      const flag = (v, gd, bd) => v == null ? '' : v <= gd ? 'good' : v >= bd ? 'bad' : '';
      h += `<div class="muted" style="margin-top:12px;font-size:12px">Klaviyo ${emk.join(' · ')}${mk.some(st => !emk.includes(st)) ? ' (DE and NL have no Klaviyo key)' : ''} · per ${eg}</div>` + grid(
        kp('Emails sent', int(e.recv), vs(e.recv, pe && pe.recv)) + kp('People reached', int(e.recv_u), `${e.recv_u ? (e.recv / e.recv_u).toFixed(1) : '–'} emails each`) +
        kp('List growth', (net(e) >= 0 ? '+' : '') + int(net(e)), `${int(e.sub)} new − ${int(e.unsub)} unsubscribed − ${int(e.spam_u)} spam`, net(e) >= 0 ? 'good' : 'bad') +
        kp('New subscribers', int(e.sub), vs(e.sub, pe && pe.sub)) + kp('Unsubscribes', int(e.unsub), vs(e.unsub, pe && pe.unsub, true)) +
        kp('Spam complaint rate', pct(rt(e, 'spam'), 3), 'under 0.1% · Google/Yahoo block at 0.3%', flag(rt(e, 'spam'), 0.001, 0.003)) + kp('Unsubscribe rate', pct(rt(e, 'unsub'), 2), 'per email sent · healthy under 0.3%', flag(rt(e, 'unsub'), 0.003, 0.005)) +
        kp('Bounce rate', pct(rt(e, 'bounce'), 2), 'under 1%, 2% is a warning', flag(rt(e, 'bounce'), 0.01, 0.02)) + kp('Click rate', pct(e.recv_u ? e.click_u / e.recv_u : null, 1), `unique clickers ÷ people reached`) +
        kp('Open rate', pct(e.recv_u ? e.open_u / e.recv_u : null, 0), 'inflated by Apple Mail privacy'), 170);
      h += `<div class="grid charts3" style="grid-template-columns:1fr 1fr;margin-top:12px">${card('he1', 'Emails sent vs people reached', '', lg([['Emails sent', '#c7b48b'], ['People reached', '#3a80c4']]))}${card('he5', 'Emails per person', 'sending frequency', '')}
        ${card('he2', 'New subscribers vs people leaving', '', lg([['New subscribers', '#4fa37a'], ['Unsubscribes + spam', '#cf4640']]))}${card('he6', 'Net list growth', 'new − unsubscribed − spam', '')}
        ${card('he3', 'Spam complaint rate', 'dashed line = 0.1% guideline', '', 220)}${card('he4', 'Unsubscribe and bounce rate', '', lg([['Unsubscribe', '#e08a3c'], ['Bounce', '#8f74d6']]), 220)}
        ${card('he7', 'Click and open rate', 'per person reached', lg([['Click rate', '#4fa37a'], ['Open rate', '#8a8a94']]), 220)}</div>`;
      const lab = er.map(r => eg === 'year' ? r.k : SH.month(r.k));
      mk1('he1', {type:'line', data:{labels:lab, datasets:[line('Emails sent', er.map(r => r.recv), '#c7b48b'), line('People reached', er.map(r => r.recv_u), '#3a80c4')]}, options:opt(false, false)});
      mk1('he5', {type:'bar', data:{labels:lab, datasets:[bar('Emails per person', er.map(r => r.recv_u ? +(r.recv / r.recv_u).toFixed(1) : null), '#c7b48b')]}, options:opt(false, false)});
      mk1('he2', {type:'bar', data:{labels:lab, datasets:[bar('New subscribers', er.map(r => r.sub || 0), '#4fa37a'), bar('Unsubscribes + spam', er.map(r => (r.unsub || 0) + (r.spam_u || 0)), '#cf4640')]}, options:opt(false, false)});
      mk1('he6', {type:'bar', data:{labels:lab, datasets:[bar('Net growth', er.map(net), er.map(r => net(r) >= 0 ? '#4fa37a' : '#cf4640'))]}, options:opt(false, false)});
      mk1('he3', {type:'line', data:{labels:lab, datasets:[line('Spam rate', er.map(r => r.recv ? +(r.spam / r.recv * 100).toFixed(4) : null), '#cf4640'), line('Guideline', er.map(() => 0.1), '#8a8a94', {borderDash:[4, 4], borderWidth:1.5, pointRadius:0})]}, options:pctOpt()});
      mk1('he4', {type:'line', data:{labels:lab, datasets:[line('Unsubscribe', er.map(r => r.recv ? +(r.unsub / r.recv * 100).toFixed(3) : null), '#e08a3c'), line('Bounce', er.map(r => r.recv ? +(r.bounce / r.recv * 100).toFixed(3) : null), '#8f74d6')]}, options:pctOpt()});
      mk1('he7', {type:'line', data:{labels:lab, datasets:[line('Click rate', er.map(r => r.recv_u ? +(r.click_u / r.recv_u * 100).toFixed(2) : null), '#4fa37a'), line('Open rate', er.map(r => r.recv_u ? +(r.open_u / r.recv_u * 100).toFixed(1) : null), '#8a8a94')]}, options:pctOpt()});
      h += tblWrap(`<table><thead><tr><th class="l">${eg === 'year' ? 'Year' : 'Month'}</th><th>Emails sent</th><th>People reached</th><th>Per person</th><th>New subscribers</th><th>Unsubscribes</th><th>Spam</th><th>Net growth</th><th>Spam rate</th><th>Unsub rate</th><th>Bounce rate</th><th>Open rate</th><th>Click rate</th></tr></thead><tbody>
        ${er.slice().reverse().map(r => `<tr><td class="l">${eg === 'year' ? r.k : MONL(r.k)}${r.k === thisMonth ? ' <span class="muted">(running)</span>' : ''}</td><td class="num">${int(r.recv)}</td><td class="num">${int(r.recv_u)}</td><td class="num">${r.recv_u ? (r.recv / r.recv_u).toFixed(1) : '–'}</td><td class="num">${int(r.sub)}</td><td class="num">${int(r.unsub)}</td><td class="num">${int(r.spam)}</td>
          <td class="num ${net(r) >= 0 ? 'good' : 'bad'}"><b>${net(r) >= 0 ? '+' : ''}${int(net(r))}</b></td><td class="num ${flag(rt(r, 'spam'), 0.001, 0.003)}">${pct(rt(r, 'spam'), 3)}</td><td class="num ${flag(rt(r, 'unsub'), 0.003, 0.005)}">${pct(rt(r, 'unsub'), 2)}</td><td class="num ${flag(rt(r, 'bounce'), 0.01, 0.02)}">${pct(rt(r, 'bounce'), 2)}</td>
          <td class="num">${pct(r.recv_u ? r.open_u / r.recv_u : null, 0)}</td><td class="num">${pct(r.recv_u ? r.click_u / r.recv_u : null, 1)}</td></tr>`).join('')}</tbody></table>`) +
        `<div class="note">Rates are per email sent. Net growth = new email subscribers − unsubscribes − people who marked spam. Benchmarks: Google/Yahoo sender rules (spam under 0.1%, never 0.3%), ecommerce averages (unsubscribe 0.1 to 0.3%, bounce under 1%). Open rate counts Apple Mail privacy opens, so click rate is the reliable engagement number.</div>`;
    }
  }

  if (tab === 'support') {
    h += `<div class="card" style="padding:18px;margin-top:14px"><b>Gorgias is not connected yet.</b><div class="muted" style="margin-top:6px">Once the Gorgias API key is in (Desktop file PASTE-GORGIAS-HERE.txt: your xxx.gorgias.com address, the user email, the API key), this tab shows what support teams at HexClad-size brands track:</div>
      <ul class="muted" style="margin:10px 0 0 18px;line-height:1.8"><li>Tickets per day / week / month and growth, by channel (email, chat, Instagram, SMS)</li><li>Contact rate: tickets per 100 orders (DTC norm 5 to 10)</li><li>First response time and resolution time, median and 90th percentile</li><li>Tickets waiting over 24 hours (SLA breaches) and the open backlog</li><li>One-touch resolution rate, reopen rate, CSAT</li><li>Top contact reasons: where is my order, returns, damaged item, address change, discount code</li><li>Load per agent</li></ul></div>`;
  }

  if (tab === 'reviews') {
    const tp = HL.trust || [];
    let jn = 0, jw = 0; for (const st of mk) { const j = HL.stores[st].judgeme || {}; if (j.reviews) { jn += j.reviews; jw += j.reviews * j.rating; } }
    h += grid(tp.map(t => kp('Trustpilot ' + t.domain, `${t.score != null ? t.score.toFixed(1) : '–'}<small style="font-size:14px;color:var(--muted)"> / 5</small>`, `${int(t.n)} reviews · ${t.dist && t.n ? Math.round(t.dist[4] / t.n * 100) + '% five-star · ' + Math.round(t.dist[0] / t.n * 100) + '% one-star' : ''}`, t.score >= 4 ? 'good' : 'bad')).join('') +
      kp('Judge.me' + (mk.length > 1 ? ' (all stores)' : ' ' + S.market), jn ? (jw / jn).toFixed(2) + '<small style="font-size:14px;color:var(--muted)"> / 5</small>' : '–', `${int(jn)} product reviews`, 'good'), 220);
    // Trustpilot monthly new reviews by star (from the review pages)
    for (const t of tp) { const ms = t.months && t.months.months; if (!ms) continue;
      const cut = t.months.oldest && t.months.oldest['5'] ? t.months.oldest['5'].slice(0, 7) : null;
      // per-day review dates (newest 200 per star, read from the review pages) give Day/Week; Month/Year take the larger of the two counts per star
      const TB = new Map(), dd = t.days || {};
      for (const [d, v] of Object.entries(dd)) { if (d < A || d > Bd) continue; const kk = KEY[g](d), b = TB.get(kk) || [0, 0, 0, 0, 0]; v.forEach((n, i) => b[i] += n); TB.set(kk, b); }
      if (g === 'month' || g === 'year') for (const [m, v] of Object.entries(ms)) { if (!mIn(m, A, Bd)) continue; const kk = g === 'month' ? m : m.slice(0, 4);
        if (g === 'month') { const b = TB.get(kk) || [0, 0, 0, 0, 0]; TB.set(kk, b.map((x, i) => Math.max(x, v[i]))); }
        else { const fromDays = [0, 0, 0, 0, 0]; for (const [d, w] of Object.entries(dd)) if (d.slice(0, 7) === m) w.forEach((n, i) => fromDays[i] += n);
          const b = TB.get(kk) || [0, 0, 0, 0, 0]; TB.set(kk, b.map((x, i) => x + Math.max(0, v[i] - fromDays[i]))); } }
      const keys = fillKeys(A, Bd, g).filter(kk => TB.has(kk) || g !== 'year'), id = 'hrT' + t.domain.replace(/\W/g, ''); for (const kk of keys) if (!TB.has(kk)) TB.set(kk, [0, 0, 0, 0, 0]);
      h += `<div class="grid charts3" style="grid-template-columns:2fr 1fr;margin-top:14px">${card(id, 'Trustpilot ' + t.domain + ': new reviews per ' + g, `by star${cut ? ` · 5-star reviews before ${MON(cut)} ${cut.slice(0, 4)} are not visible logged-out, so older months show only 1 to 4 stars` : ''}`, lg([['5', '#4fa37a'], ['4', '#9bc27a'], ['3', '#8a8a94'], ['2', '#e08a3c'], ['1', '#cf4640']]), 260)}
        ${card(id + 'a', 'Average stars of new reviews', 'per ' + g + (cut ? ', from ' + MON(cut) + ' ' + cut.slice(0, 4) + ' when every star is visible' : ''), '', 260)}</div>`;
      const cols = ['#cf4640', '#e08a3c', '#8a8a94', '#9bc27a', '#4fa37a'];
      mk1(id, {type:'bar', data:{labels:keys.map(kk => SH[g](kk)), datasets:[4, 3, 2, 1, 0].map(i => bar((i + 1) + ' star', keys.map(kk => TB.get(kk)[i]), cols[i]))}, options:opt(true, false)});
      mk1(id + 'a', {type:'line', data:{labels:keys.map(kk => SH[g](kk)), datasets:[line('Average stars', keys.map(kk => { if (cut && kk.slice(0, 7) < cut) return null; const a = TB.get(kk), n = a.reduce((x, y) => x + y, 0); return n ? +(a.reduce((x, y, i) => x + y * (i + 1), 0) / n).toFixed(2) : null; }), '#c7b48b')]},
        options:{...opt(false, false), scales:{x:ax(false).x, y:{min:1, max:5, grid:{color:'#2a2a31'}, ticks:yT()}}}});
    }
    // score history (daily snapshots since the hub started tracking)
    const snaps = tp.map(t => Object.entries(t.hist || {}).sort());
    if (snaps.some(s => s.length)) { const days = [...new Set(snaps.flatMap(s => s.map(x => x[0])))].sort();
      h += `<div class="grid charts3" style="grid-template-columns:1fr 1fr;margin-top:14px">${card('hrS', 'TrustScore over time', 'one snapshot per day since 10 Nov 2026', lg(tp.map((t, i) => [t.domain, i ? '#3a80c4' : '#cf4640'])), 220)}`;
      const jd = [...new Set(mk.flatMap(st => Object.keys(HL.stores[st].judgemeHist || {})))].sort();
      h += `${card('hrJ', 'Judge.me rating over time', 'one snapshot per day since 10 Nov 2026', lg(mk.map(st => [st, MKC[st]])), 220)}</div>`;
      mk1('hrS', {type:'line', data:{labels:days.map(d => fmtD(d)), datasets:tp.map((t, i) => line(t.domain, days.map(d => (t.hist[d] || {}).s ?? null), i ? '#3a80c4' : '#cf4640'))}, options:{...opt(false, false), scales:{x:ax(false).x, y:{min:3.5, max:5, grid:{color:'#2a2a31'}, ticks:yT()}}}});
      mk1('hrJ', {type:'line', data:{labels:jd.map(d => fmtD(d)), datasets:mk.map(st => line(st, jd.map(d => ((HL.stores[st].judgemeHist || {})[d] || {}).r ?? null), MKC[st]))}, options:{...opt(false, false), scales:{x:ax(false).x, y:{min:4.5, max:5, grid:{color:'#2a2a31'}, ticks:yT()}}}});
    }
    // ---------- Judge.me: every review received since 2022, from the Judge.me API (Andy 2026-11-11)
    const jmk = mk.filter(st => HL.stores[st].jm);
    if (jmk.length) {
      const jsum = (a, b, src = 'days') => { const s = [0, 0, 0, 0, 0]; if (!a) return null; for (const st of jmk) for (const [d, v] of Object.entries(HL.stores[st].jm[src] || {})) if (d >= a && d <= b) v.forEach((n, i) => s[i] += n); return s; };
      const tot = s => s ? s.reduce((x, y) => x + y, 0) : 0, avgS = s => tot(s) ? s.reduce((x, y, i) => x + y * (i + 1), 0) / tot(s) : null;
      const cur = jsum(A, Bd), prv = jsum(CA, CB), hidN = tot(jsum(A, Bd, 'hid'));
      const lowP = s => tot(s) ? (s[0] + s[1]) / tot(s) : null;
      h += `<h2 class="sec">Judge.me reviews <small>every review customers sent${jmk.length < mk.length ? ' · no key yet for ' + mk.filter(st => !jmk.includes(st)).join(', ') : ''}</small></h2>`;
      h += grid(kp('Reviews received', int(tot(cur)), vs(tot(cur), tot(prv))) +
        kp('Average stars received', avgS(cur) ? avgS(cur).toFixed(2) : '–', avgS(prv) ? `${avgS(prv).toFixed(2)} in the ${CL}` : 'all reviews, hidden ones included') +
        kp('1 and 2 star share', lowP(cur) != null ? (lowP(cur) * 100).toFixed(1) + '%' : '–', `${int(cur ? cur[0] + cur[1] : 0)} reviews${lowP(prv) != null ? ` · ${(lowP(prv) * 100).toFixed(1)}% before` : ''}`, lowP(cur) > .08 ? 'bad' : '') +
        kp('Hidden in Judge.me', int(hidN), `${tot(cur) ? Math.round(hidN / tot(cur) * 100) : 0}% of the reviews received in these dates`) +
        kp('All time', int(jmk.reduce((x, st) => x + HL.stores[st].jm.n, 0)), `average ${(jmk.reduce((x, st) => x + HL.stores[st].jm.n * HL.stores[st].jm.avg, 0) / jmk.reduce((x, st) => x + HL.stores[st].jm.n, 0)).toFixed(2)} stars received since 2022`), 180);
      const jg = g, JB = new Map(fillKeys(A, Bd, g).map(kk => [kk, [0, 0, 0, 0, 0]])), JM = new Map(fillKeys(A, Bd, g).map(kk => [kk, {}]));
      for (const st of jmk) for (const [d, v] of Object.entries(HL.stores[st].jm.days)) { if (d < A || d > Bd) continue; const kk = KEY[jg](d);
        const b = JB.get(kk) || [0, 0, 0, 0, 0]; v.forEach((n, i) => b[i] += n); JB.set(kk, b); const m = JM.get(kk) || {}; m[st] = (m[st] || 0) + tot(v); JM.set(kk, m); }
      const jk = [...JB.keys()].sort(), scol = ['#cf4640', '#e08a3c', '#8a8a94', '#9bc27a', '#4fa37a'];
      h += `<div class="grid charts3" style="grid-template-columns:1fr 1fr;margin-top:14px">${card('hjS', 'Reviews received per ' + jg, 'by star, hidden reviews included', lg([['5', scol[4]], ['4', scol[3]], ['3', scol[2]], ['2', scol[1]], ['1', scol[0]]]), 250, cs('Received', int(tot(cur))) + cs('Avg stars', avgS(cur) ? avgS(cur).toFixed(2) : '–'))}
        ${card('hjM', jmk.length > 1 ? 'Reviews received per market' : 'Average stars per ' + jg, jmk.length > 1 ? 'count per ' + jg : 'all reviews received', jmk.length > 1 ? lg(jmk.map(st => [st, MKC[st]])) : '', 250)}</div>`;
      {
        mk1('hjS', {type:'bar', data:{labels:jk.map(x => SH[jg](x)), datasets:[4, 3, 2, 1, 0].map(i => bar((i + 1) + ' star', jk.map(x => JB.get(x)[i]), scol[i]))}, options:opt(true, false)});
        if (jmk.length > 1) mk1('hjM', {type:'bar', data:{labels:jk.map(x => SH[jg](x)), datasets:jmk.map(st => bar(st, jk.map(x => JM.get(x)[st] || 0), MKC[st]))}, options:opt(true, false)});
        else mk1('hjM', {type:'line', data:{labels:jk.map(x => SH[jg](x)), datasets:[line('Average stars', jk.map(x => avgS(JB.get(x)) ? +avgS(JB.get(x)).toFixed(2) : null), '#c7b48b')]}, options:{...opt(false, false), scales:{x:ax(false).x, y:{min:1, max:5, grid:{color:'#2a2a31'}, ticks:yT()}}}});
      }
      // per product, all markets merged by product handle
      const PM = new Map(); for (const st of jmk) for (const p of HL.stores[st].jm.products) { const b = PM.get(p.h) || {t:p.t, n:0, s:0, n90:0, s90:0, low90:0, mk:new Set()};
        b.n += p.n; b.s += p.n * p.avg; b.n90 += p.n90; b.s90 += (p.avg90 || 0) * p.n90; b.low90 += p.low90; b.mk.add(st); if (st === 'US' || st === 'UK') b.t = p.t; PM.set(p.h, b); }
      const prs = [...PM.values()].sort((x, y) => y.n - x.n), showP = S.hjmAll ? prs.length : 15;
      h += `<h2 class="sec">Reviews by product <small>all time and last 90 days, every review received</small></h2>` + tblWrap(`<table><thead><tr><th class="l">Product</th><th>Reviews</th><th>Avg stars</th><th>Last 90 days</th><th>Avg 90 days</th><th>1-2 star (90 days)</th><th class="l">Markets</th></tr></thead><tbody>${prs.slice(0, showP).map(p =>
        `<tr><td class="l">${esc(p.t)}</td><td class="num">${int(p.n)}</td><td class="num ${p.s / p.n < 4.5 ? 'down' : ''}">${(p.s / p.n).toFixed(2)}</td><td class="num">${int(p.n90)}</td><td class="num">${p.n90 ? (p.s90 / p.n90).toFixed(2) : '–'}</td><td class="num ${p.low90 ? 'down' : ''}">${int(p.low90)}</td><td class="l">${[...p.mk].map(st => FLAGS[st]).join(' ')}</td></tr>`).join('')}</tbody></table>`) + more('jmp', prs.length, showP);
      const low = jmk.flatMap(st => HL.stores[st].jm.low.map(r => ({...r, st}))).sort((x, y) => x.d < y.d ? 1 : -1).slice(0, 12);
      if (low.length) h += `<h2 class="sec">Latest 1 and 2 star reviews <small>what to fix first</small></h2><div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px">${low.map(r =>
        `<div class="card" style="padding:13px 14px"><div style="display:flex;justify-content:space-between;gap:8px;font-size:12px"><span>${FLAGS[r.st]} ${fmtD(r.d)} · <span style="color:#e0605a">${'★'.repeat(r.r)}${'☆'.repeat(5 - r.r)}</span></span>${r.pub ? '' : '<span class="pill red">hidden</span>'}</div><div style="font-size:12px;color:var(--gold2);margin-top:4px">${esc(r.t || 'Store review')}</div>${r.ti ? `<b style="display:block;margin-top:4px">${esc(r.ti)}</b>` : ''}<div class="muted" style="font-size:12.5px;margin-top:4px">${esc(r.b)}</div></div>`).join('')}</div>`;
    }
    h += tp.length ? `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px;margin-top:12px">${tp.map(t => `<div class="card" style="padding:16px"><div style="display:flex;justify-content:space-between"><b>${esc(t.domain)}</b><span class="num" style="font-size:22px">${t.score != null ? t.score.toFixed(1) : '–'}</span></div><div class="muted" style="font-size:12px;margin-bottom:10px">${int(t.n)} reviews</div>
      ${(t.dist || []).map((n, i) => ({n, s:i + 1})).reverse().map(x => `<div class="rs-p" style="grid-template-columns:52px 1fr 60px"><span>${x.s} star</span><div class="bar"><i style="width:${t.n ? (x.n / t.n * 100).toFixed(1) : 0}%;background:${x.s >= 4 ? '#4fa37a' : x.s === 3 ? '#8a8a94' : '#cf4640'}"></i></div><b>${int(x.n)}</b></div>`).join('')}</div>`).join('')}</div>` : '';
    h += `<div class="note">Judge.me: every review since 2022 from the Judge.me API with each store's private key (US, UK, AU, CA, DE; NL has no key yet). Counts include reviews hidden in Judge.me, so the average here is lower than the stars shown on the site. Offer duplicates (-1, -copy) are merged into their main product. Trustpilot has no history API, so its score is one snapshot per day since 10 Nov 2026.</div>`;
  }

  h += '</div>';
  afterRender.push(() => {
    $('#view').querySelectorAll('[data-ht]').forEach(b => b.onclick = () => { S.ht = b.dataset.ht; render(); });
    for (const id of ['hg', 'hlm', 'hz', 'hcmp', 'hcor']) { const t = $('#' + id); if (t) t.onclick = ev => { const bt = ev.target.closest('button'); if (bt) { S[id] = bt.dataset.v; render(); } }; }
    $('#view').querySelectorAll('[data-more]').forEach(el => el.onclick = () => { const kk = el.dataset.more; if (kk === 'p') S.hpAll = g + A + Bd; if (kk === 'co') S.hcoAll = true; if (kk === 'jmp') S.hjmAll = true; render(); });
    $('#view').querySelectorAll('[data-info]').forEach(b => b.onclick = () => openInfo(b.dataset.info));
    after.forEach(f => f());
  });
  return h;
}
function gran() { if (['today','yday','week','lastweek','7d','14d'].includes(S.preset)) return 'week'; if (S.preset === 'custom') return nDays(S.from, S.to) <= 14 ? 'week' : 'month'; return 'month'; }
function monthsIn(a, b) { const out = []; let m = a.slice(0, 7); while (m <= b.slice(0, 7)) { out.push(m); const d = P(m + '-01'); d.setUTCMonth(d.getUTCMonth() + 1); m = iso(d).slice(0, 7); } return out; }
function vidsIn(a, b, g) { if (g === 'month') { const ms = monthsIn(a, b); return PR.videos.filter(v => ms.includes(v.m)); } return PR.videos.filter(v => v.d >= a && v.d <= b); }
function staticsIn(a, b, g) {
  if (g === 'month') { const ms = monthsIn(a, b); return (PR.statics || []).filter(x => ms.includes(x.month)).flatMap(x => x.items); }
  const seen = new Set(), out = [];
  for (const x of PR.statics || []) for (const it of x.items) if (it.d && it.d >= a && it.d <= b && !seen.has(it.id)) { seen.add(it.id); out.push(it); }
  return out;
}
const cnt = arr => { const o = {'Net New':0, Iteration:0, Adaptation:0, total:arr.length, hooks:0, trybe:0, approved:0, pending:0, revision_requested:0, rejected:0}; for (const v of arr) { if (o[v.cat] !== undefined) o[v.cat]++; o.hooks += v.hooks || 0; if (v.src === 'trybe') { o.trybe++; if (o[v.status] !== undefined) o[v.status]++; } } return o; };
// Andy 2026-11-14: team videos (CREATIVES sheet) and Trybe creator videos are shown apart everywhere on Production; Total concepts keeps both
const TST = [['approved','Approved','#3f9b63'],['pending','Pending','#6b6b75'],['revision_requested','Revision','#b38b33'],['rejected','Rejected','#cf4640']];
const teamV = arr => arr.filter(v => v.src !== 'trybe'), trybeV = arr => arr.filter(v => v.src === 'trybe');
const share = (o, kk) => o.total ? o[kk] / o.total : 0;
const mix = o => `<span style="color:#d9b45a">${pct(share(o, 'Net New'), 0)} NN</span> · <span style="color:#7fb2e8">${pct(share(o, 'Iteration'), 0)} Ite</span> · <span style="color:#ff8a80">${pct(share(o, 'Adaptation'), 0)} Adapt</span>`;
function pProduction() {
  const [a, b] = R(), g = gran();
  let h = head('How much we make', 'Production');
  if (!PR) return h + '<div class="empty">Production data not loaded yet.</div>';
  const [ca, cb] = compareRange(a, b);
  const VV = vidsIn(a, b, g), c = cnt(teamV(VV)), y = cnt(trybeV(VV)), s = cnt(staticsIn(a, b, g));
  const partial = g === 'month' && b >= D.today; // month to date: compare the same days, by date
  const VP = vidsIn(ca, cb, partial ? 'week' : g), cp = cnt(teamV(VP)), yp = cnt(trybeV(VP)), sp = cnt(staticsIn(ca, cb, partial ? 'week' : g));
  const VN = partial ? vidsIn(a, b, 'week') : VV, cNow = cnt(teamV(VN)), yNow = cnt(trybeV(VN)), sNow = partial ? cnt(staticsIn(a, b, 'week')) : s;
  const both = (...xs) => { const o = {total:0, hooks:0, 'Net New':0, Iteration:0, Adaptation:0}; for (const x of xs) for (const kk in o) if (kk !== 'hooks') o[kk] += x[kk]; return o; };
  const t = both(c, y, s), tNow = both(cNow, yNow, sNow), tp = both(cp, yp, sp);
  const stMix = o => TST.filter(([kk]) => o[kk]).map(([kk, l, col]) => `<span style="color:${col === '#6b6b75' ? 'var(--ink3)' : col}">${o[kk]} ${l.toLowerCase()}</span>`).join(' · ') || 'none';
  const inprod = PR.in_production || [], inTot = inprod.reduce((x, r) => x + r.n, 0);
  const byStatus = st => inprod.filter(r => r.status === st).reduce((x, r) => x + r.n, 0);
  const inDE = inprod.filter(r => r.mk === 'DE').reduce((x, r) => x + r.n, 0);
  const dlv = PR.delivered || [];
  const perEd = {}; for (const r of inprod) { const o = perEd[r.editor || 'Unassigned'] || (perEd[r.editor || 'Unassigned'] = {n:0, de:0}); o.n += r.n; if (r.mk === 'DE') o.de += r.n; }
  const edChips = Object.entries(perEd).sort((x, y) => y[1].n - x[1].n).map(([n, o]) => `<span class="pill" style="margin:2px 4px 2px 0;display:inline-block" title="${o.n - o.de} English + ${o.de} German">${esc(n)} <b>${o.n}</b>${o.de ? ` <span class="muted">(${o.de} 🇩🇪)</span>` : ''}</span>`).join('');
  const label = g === 'month' ? monthsIn(a, b).map(MONL).join(' + ') : `${fmtD(a)} – ${fmtD(b)}`;
  const kp = (lbl, val, d, sub = '') => `<div class="card kpi"><div class="lbl">${lbl}</div><div class="val num">${val}</div><div class="delta">${d}</div>${sub ? `<div class="delta" style="margin-top:6px">${sub}</div>` : ''}</div>`;
  h += `<div class="note" style="margin:-8px 0 14px">Showing <b style="color:var(--text)">${g === 'month' ? 'months' : 'weeks'}</b>: ${esc(label)}. Pick a week preset for weekly numbers, a month preset for monthly numbers.</div>
  <div class="grid kpis hero h5">
    ${kp('Team videos', int(c.total), delta(cNow.total, cp.total) + (partial ? ' <span class="muted">same days last month</span>' : ''), `<span class="muted">CREATIVES sheet · ${int(c.hooks)} files with hooks</span>`)}
    ${kp('Team video mix', `${pct(share(c, 'Net New'), 0)} <span class="muted" style="font-size:16px">net new</span>`, mix(c), `<span class="muted">${c['Net New']} NN · ${c.Iteration} Ite · ${c.Adaptation} Adapt</span>`)}
    ${kp('Trybe videos', int(y.total), delta(yNow.total, yp.total) + (partial ? ' <span class="muted">same days last month</span>' : ''), `<span class="muted">creator UGC · ${stMix(y)}</span>`)}
    ${kp('Statics', int(s.total), delta(sNow.total, sp.total) + (partial ? ' <span class="muted">same days, by ad date</span>' : ''), mix(s))}
    ${kp('Total concepts', int(t.total), delta(tNow.total, tp.total), `<span class="muted">team videos + Trybe + statics · ${pct(share(t, 'Net New'), 0)} net new</span>`)}
    <div class="card kpi" style="grid-column:1/-1"><div class="lbl">Videos in production · editing now, per editor</div><div style="display:flex;align-items:baseline;gap:14px;flex-wrap:wrap"><div class="val num">${int(inTot)}</div><span class="delta muted">${inTot - inDE} English · ${inDE} German 🇩🇪${byStatus('Ready for visuals') ? ' · ' + byStatus('Ready for visuals') + ' ready for visuals' : ''}</span></div>
      <div style="margin-top:8px">${edChips}</div><div class="delta muted" style="margin-top:6px">live from Notion: Evergreen Video (Assigned to Editor) + German Creatives 🇩🇪 board (Edit not yet received)${dlv.length ? ` · <b style="color:var(--text)">${dlv.length}</b> of them already delivered (below)` : ''}</div></div>
    ${(() => { // Andy 2026-11-21: editor pasted the Frame link, but the video is not in the CREATIVES sheet yet = probably in revision
      const perD = {}; for (const r of dlv) perD[r.editor] = (perD[r.editor] || 0) + 1;
      const age = d => d ? Math.max(0, Math.round((new Date(D.today) - new Date(d)) / 864e5)) : null;
      const old = dlv.filter(r => age(r.d) >= 7).length, de = dlv.filter(r => r.mk === 'DE').length;
      return `<div class="card kpi" style="grid-column:1/-1"><div class="lbl">Delivered, not in the sheet yet · probably in revision</div>
        <div style="display:flex;align-items:baseline;gap:14px;flex-wrap:wrap"><div class="val num">${int(dlv.length)}</div><span class="delta muted">${dlv.length - de} English · ${de} German 🇩🇪${old ? ` · <span class="bad">${old} brief${old > 1 ? 's' : ''} dated 7+ days ago</span>` : ''}</span></div>
        <div style="margin-top:8px">${Object.entries(perD).sort((x, y) => y[1] - x[1]).map(([n, k]) => `<span class="pill" style="margin:2px 4px 2px 0;display:inline-block">${esc(n)} <b>${k}</b></span>`).join('')}</div>
        ${dlv.length ? `<details style="margin-top:10px"><summary class="muted" style="cursor:pointer;font-size:12.5px">See the ${dlv.length} videos</summary><div class="tbl-wrap" style="margin-top:8px"><table><thead><tr><th class="l">Creative</th><th class="l">Concept</th><th class="l">Editor</th><th class="l">Status</th><th>Brief date</th><th>Days</th><th></th></tr></thead><tbody>
          ${dlv.map(r => { const ag = age(r.d); return `<tr><td class="l"><b>${esc(r.id)}</b>${r.mk === 'DE' ? ' 🇩🇪' : ''}</td><td class="l">${esc(r.name)}</td><td class="l">${esc(r.editor)}</td><td class="l">${esc(r.status)}</td><td>${r.d ? fmtD(r.d) : '–'}</td><td class="${ag >= 7 ? 'bad' : ''}">${ag == null ? '–' : ag}</td>
            <td style="white-space:nowrap">${r.link ? `<a href="${esc(r.link)}" target="_blank" rel="noopener">Frame</a>` : ''}${r.url ? ` · <a href="${esc(r.url)}" target="_blank" rel="noopener">Notion</a>` : ''}</td></tr>`; }).join('')}</tbody></table></div></details>` : ''}
        <div class="delta muted" style="margin-top:6px">Notion brief has the editor's delivery link, status is not Uploaded on Drive yet, and its Creative ID is not in the CREATIVES sheet (tab 2026 - Creatives, German 🇩🇪 versions: tab 2026 Germany)${PR.delivered_at ? ' · synced ' + esc(PR.delivered_at.replace('T', ' ')) : ''}</div></div>`; })()}
  </div>
  ${(() => { const tm = D.today.slice(0, 7), lm = addM(tm, -1), lm2 = addM(tm, -2);
    const vm = m => cnt(teamV(PR.videos.filter(v => v.m === m))), ym = m => cnt(trybeV(PR.videos.filter(v => v.m === m))), sm = m => cnt(((PR.statics || []).find(x => x.month === m) || {items:[]}).items);
    const card3 = (m, o, unit) => `<div class="card kpi"><div class="lbl">Trybe videos · ${MONL(m)}</div><div class="val num">${int(o.total)} <span class="muted" style="font-size:14px">${unit}</span></div>
      <div class="ratio"><div class="rb">${TST.map(([kk, l, col]) => `<i style="width:${(share(o, kk) * 100).toFixed(1)}%;background:${col}" title="${l} ${pct(share(o, kk), 0)}"></i>`).join('')}</div>
      <div class="rl">${TST.map(([kk, l, col]) => `<span><i style="background:${col}"></i>${l} <b>${o[kk]}</b></span>`).join('')}</div></div></div>`;
    const card2 = (t, m, o, unit) => `<div class="card kpi"><div class="lbl">${t} · ${MONL(m)}</div><div class="val num">${int(o.total)} <span class="muted" style="font-size:14px">${unit}</span></div>
      <div class="ratio"><div class="rb">${CATS.map(([n, col]) => `<i style="width:${(share(o, n) * 100).toFixed(1)}%;background:${col}" title="${n} ${pct(share(o, n), 0)}"></i>`).join('')}</div>
      <div class="rl">${CATS.map(([n, col]) => `<span><i style="background:${col}"></i>${n} <b>${pct(share(o, n), 0)}</b> (${o[n]})</span>`).join('')}</div></div></div>`;
    return `<h2 class="sec">Month view <small>net new · iteration · adaptation ratio · Trybe by review status</small></h2><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px">
      ${[[tm, 'so far'], [lm, 'last month'], [lm2, '']].map(([m, u]) => card2('Team videos', m, vm(m), u) + card3(m, ym(m), u) + card2('Statics', m, sm(m), u)).join('')}</div>`; })()}
  <div class="chart-top" style="margin-top:22px"><h2 class="sec" style="margin:0">${g === 'month' ? 'Month by month' : 'Week by week'} <small>${g === 'month' ? 'since January' : 'last 12 weeks'}</small></h2>
    <div class="tabs-mini" id="pmode">${[['n','Count'],['p','% mix']].map(([v, l]) => `<button data-v="${v}" class="${(S.pmode || 'n') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
  <div class="grid charts4" style="margin-top:10px">
    <div class="card chart-card"><h3>Total concepts</h3><div class="sub">team videos + Trybe + statics</div><div class="legend">${CATS.map(([n, col]) => `<span><i style="background:${col}"></i>${n}</span>`).join('')}</div><div class="chart-wrap" style="height:250px"><canvas id="chT"></canvas></div></div>
    <div class="card chart-card"><h3>Team videos</h3><div class="sub">CREATIVES sheet · ${g === 'month' ? 'month section' : 'date sent'}</div><div class="legend">${CATS.map(([n, col]) => `<span><i style="background:${col}"></i>${n}</span>`).join('')}</div><div class="chart-wrap" style="height:250px"><canvas id="chV"></canvas></div></div>
    <div class="card chart-card"><h3>Trybe videos</h3><div class="sub">creator UGC · date submitted · by review status</div><div class="legend">${TST.map(([kk, l, col]) => `<span><i style="background:${col}"></i>${l}</span>`).join('')}</div><div class="chart-wrap" style="height:250px"><canvas id="chY"></canvas></div></div>
    <div class="card chart-card"><h3>Statics</h3><div class="sub">Figma · ${g === 'month' ? 'Approved + Tested + Winners on each month page' : 'by the date in the ad name'}</div><div class="legend">${CATS.map(([n, col]) => `<span><i style="background:${col}"></i>${n}</span>`).join('')}</div><div class="chart-wrap" style="height:250px"><canvas id="chS"></canvas></div></div>
  </div>`;
  let buckets;
  if (g === 'month') { buckets = monthsIn('2026-01-01', D.today).map(m => ({key:m, label:MON(m), a:m + '-01', b:m + '-31', sel:monthsIn(a, b).includes(m)})); }
  else { buckets = []; let m = monday(addD(D.today, -7 * 11)); while (m <= D.today) { const e = addD(m, 6); buckets.push({key:m, label:fmtD(m) + (e > D.today ? '*' : ''), a:m, b:e, sel:m <= b && e >= a}); m = addD(m, 7); } }
  for (const bk of buckets) { const vv0 = vidsIn(bk.a, bk.b, g); bk.v = cnt(teamV(vv0)); bk.y = cnt(trybeV(vv0)); bk.s = cnt(staticsIn(bk.a, bk.b, g)); bk.t = both(bk.v, bk.y, bk.s); }
  const rowY = (lbl, o, sel) => `<tr style="${sel ? 'background:#c7b48b12' : ''}"><td>${lbl}${sel ? ' <span class="pill gold">selected</span>' : ''}</td><td><b>${o.total}</b></td>${TST.map(([kk]) => `<td>${o[kk] || '–'}</td>`).join('')}</tr>`;
  const row = (lbl, o, sel) => `<tr style="${sel ? 'background:#c7b48b12' : ''}"><td>${lbl}${sel ? ' <span class="pill gold">selected</span>' : ''}</td><td><b>${o.total}</b></td><td>${o.hooks || '–'}</td><td>${o['Net New']} <span class="muted">${pct(share(o, 'Net New'), 0)}</span></td><td>${o.Iteration} <span class="muted">${pct(share(o, 'Iteration'), 0)}</span></td><td>${o.Adaptation} <span class="muted">${pct(share(o, 'Adaptation'), 0)}</span></td></tr>`;
  h += `<div class="grid charts4" style="margin-top:14px">
    <div class="tbl-wrap"><table><thead><tr><th>${g === 'month' ? 'Month' : 'Week'}</th><th>Concepts</th><th></th><th>Net New</th><th>Iteration</th><th>Adaptation</th></tr></thead><tbody>${buckets.slice().reverse().map(bk => row(bk.label, {...bk.t, hooks:0}, bk.sel)).join('')}</tbody></table></div>
    <div class="tbl-wrap"><table><thead><tr><th>${g === 'month' ? 'Month' : 'Week'}</th><th>Team videos</th><th>Files</th><th>Net New</th><th>Iteration</th><th>Adaptation</th></tr></thead><tbody>${buckets.slice().reverse().map(bk => row(bk.label, bk.v, bk.sel)).join('')}</tbody></table></div>
    <div class="tbl-wrap"><table><thead><tr><th>${g === 'month' ? 'Month' : 'Week'}</th><th>Trybe videos</th>${TST.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead><tbody>${buckets.slice().reverse().map(bk => rowY(bk.label, bk.y, bk.sel)).join('')}</tbody></table></div>
    <div class="tbl-wrap"><table><thead><tr><th>${g === 'month' ? 'Month' : 'Week'}</th><th>Statics</th><th></th><th>Net New</th><th>Iteration</th><th>Adaptation</th></tr></thead><tbody>${buckets.slice().reverse().map(bk => row(bk.label, {...bk.s, hooks:0}, bk.sel)).join('')}</tbody></table></div>
  </div>`;
  const eds = {}, vv = vidsIn(a, b, g);
  const blank = () => ({n:0, hooks:0, 'Net New':0, Iteration:0, Adaptation:0, prod:0, prodDE:0, total:0});
  for (const v of vv) { const en = v.src === 'trybe' ? 'Trybe creators' : (v.editor || 'Unknown'); const o = eds[en] || (eds[en] = blank()); o.n++; o.total++; o.hooks += v.hooks || 0; if (o[v.cat] !== undefined) o[v.cat]++; }
  for (const r of inprod) { const o = eds[r.editor || 'Unassigned'] || (eds[r.editor || 'Unassigned'] = blank()); o.prod += r.n; if (r.mk === 'DE') o.prodDE += r.n; }
  const des = {};
  for (const it of staticsIn(a, b, g)) { const o = des[it.designer] || (des[it.designer] = blank()); o.n++; o.total++; o[it.cat]++; }
  const pplRow = (n, o, prod) => `<tr><td><span class="mini-av">${esc(initials(n))}</span>${esc(n)}</td><td><b>${o.n}</b></td><td>${o['Net New']} <span class="muted">${pct(share(o, 'Net New'), 0)}</span></td><td>${o.Iteration} <span class="muted">${pct(share(o, 'Iteration'), 0)}</span></td><td>${o.Adaptation} <span class="muted">${pct(share(o, 'Adaptation'), 0)}</span></td>${prod ? `<td><b>${o.prod}</b>${o.prodDE ? ` <span class="muted">${o.prodDE} 🇩🇪</span>` : ''}</td>` : ''}</tr>`;
  h += `<div class="grid charts" style="margin-top:14px">
    <div><h2 class="sec">By editor <small>${esc(label)} · in production = now</small></h2><div class="tbl-wrap"><table><thead><tr><th>Editor</th><th>Videos</th><th>Net New</th><th>Iteration</th><th>Adaptation</th><th>Editing now</th></tr></thead><tbody>
      ${Object.entries(eds).sort((x, y) => y[1].n - x[1].n || y[1].prod - x[1].prod).map(([n, o]) => pplRow(n, o, true)).join('')}</tbody></table></div></div>
    <div><h2 class="sec">By designer <small>${esc(label)}</small></h2><div class="tbl-wrap"><table><thead><tr><th>Designer</th><th>Statics</th><th>Net New</th><th>Iteration</th><th>Adaptation</th></tr></thead><tbody>
      ${Object.entries(des).sort((x, y) => y[1].n - x[1].n).map(([n, o]) => pplRow(n, o, false)).join('') || '<tr><td colspan="5" class="muted">No statics in these dates</td></tr>'}</tbody></table></div></div>
  </div>
  <div class="note">Team videos: CREATIVES sheet. Trybe videos: every Trybe creator video, shown apart (date submitted, all review statuses${PR.trybe_at ? ', synced ' + esc(PR.trybe_at.slice(0, 10)) : ''}). Statics: Figma "Northernknife Creatives 2026"; V2+ in the name = iteration, Src-&lt;brand&gt; = adaptation. Editing now: Notion Evergreen Video (Assigned to Editor, Ready for visuals) + German Creatives 🇩🇪 board (Edit not yet received). Market filter does not apply here.${Object.keys(PR.errors || {}).length ? ' <span class="bad">Last sync issue: ' + esc(Object.entries(PR.errors).map(([kk, v]) => kk + ': ' + v).join(' | ')) + '</span>' : ''}</div>`;
  afterRender.push(() => {
    $('#pmode').onclick = e => { const bt = e.target.closest('button'); if (bt) { S.pmode = bt.dataset.v; render(); } };
    const pc = (S.pmode || 'n') === 'p';
    const opt = {responsive:true, maintainAspectRatio:false, interaction:{mode:'index', intersect:false},
      plugins:{legend:{display:false}, tooltip:{callbacks:{label:i => `${i.dataset.label}: ${pc ? i.raw + '%' : i.raw}`}}},
      scales:{x:{stacked:true, grid:{display:false}, ticks:{color:'#8a8a94', font:{family:'Poppins', size:11}}}, y:{stacked:true, max:pc ? 100 : undefined, grid:{color:'#2a2a31'}, ticks:{color:'#8a8a94', precision:0, callback:v => pc ? v + '%' : v}}}};
    const ds = key => CATS.map(([n, col]) => ({label:n, data:buckets.map(bk => pc ? Math.round(share(bk[key], n) * 100) : bk[key][n]),
      backgroundColor:buckets.map(bk => bk.sel ? col : col + '66'), borderColor:'#141416', borderWidth:{top:2}, borderRadius:3, maxBarThickness:40}));
    charts.v = new Chart($('#chV'), {type:'bar', data:{labels:buckets.map(bk => bk.label), datasets:ds('v')}, options:opt});
    charts.y = new Chart($('#chY'), {type:'bar', data:{labels:buckets.map(bk => bk.label), datasets:TST.map(([kk, l, col]) => ({label:l, data:buckets.map(bk => pc ? Math.round(share(bk.y, kk) * 100) : bk.y[kk]),
      backgroundColor:buckets.map(bk => bk.sel ? col : col + '66'), borderColor:'#141416', borderWidth:{top:2}, borderRadius:3, maxBarThickness:40}))}, options:opt});
    charts.s = new Chart($('#chS'), {type:'bar', data:{labels:buckets.map(bk => bk.label), datasets:ds('s')}, options:opt});
    charts.t = new Chart($('#chT'), {type:'bar', data:{labels:buckets.map(bk => bk.label), datasets:ds('t')}, options:opt});
  });
  return h;
}

/* ---------------- other pages ---------------- */
function pMarkets() {
  const [a, b] = R(), mk = minK(), [ca, cb] = compareRange(a, b), hasC = ca >= ((D.pdays && D.pdays[0]) || MIN_DAY);
  let h = head(REV ? 'Every country at a glance' : 'Best video in every country', 'Markets') + '<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(340px,1fr))">';
  const save = S.market;
  // shares are computed in USD across all markets (Andy 2026-11-10: % of sales, profit, growth, active ads per country)
  S.market = 'ALL';
  const usd = {}; for (const st of D.stores) usd[st.code] = kpis(a, b, st.code);
  const all = kpis(a, b, 'ALL');
  const gr = (c, p, inv) => { if (!hasC || p == null || !isFinite(p) || p === 0) return ''; const d = (c - p) / Math.abs(p), good = inv ? d < 0 : d > 0; return ` <span class="${good ? 'up' : 'down'}" style="font-size:11px">${d >= 0 ? '▲' : '▼'}${Math.abs(d * 100).toFixed(0)}%</span>`; };
  const cell = (l, v, sub = '') => `<div class="mkc"><div class="muted">${l}</div><b class="num">${v}</b>${sub ? `<div class="mks">${sub}</div>` : ''}</div>`;
  const shr = (v, t, col) => { const x = t ? Math.max(0, v / t) : 0; return `<div class="mkbar"><i style="width:${Math.min(100, x * 100).toFixed(1)}%;background:${col}"></i></div><span>${(x * 100).toFixed(1)}%</span>`; };
  for (const st of D.stores) {
    S.market = st.code;
    const o = kpis(a, b, st.code), p = hasC ? kpis(ca, cb, st.code) : null, cs = concepts(a, b, st.code), u = usd[st.code];
    const ads = adSums(a, b, st.code).filter(x => x.sp > 0), vids = ads.filter(x => x.ad.kind === 'VID').length, imgs = ads.filter(x => x.ad.kind === 'IMG').length;
    const fresh = ads.filter(x => x.ad.launched && x.ad.launched >= a && x.ad.launched <= b).length;
    const bv = cs.filter(c => c.kind === 'VID' && c.sp >= mk).sort((x, y) => y.r[S.model] - x.r[S.model])[0];
    const bs = cs.filter(c => c.kind === 'IMG' && c.sp >= mk).sort((x, y) => y.r[S.model] - x.r[S.model])[0];
    const best = (c, lbl) => c ? `<div class="card mk" data-c="${esc(c.key)}" data-st="${st.code}" style="margin:0"><div class="thumb" style="background-image:url('${esc(c.thumb || '')}')"></div><div class="body"><div class="s">${lbl}</div><div class="ttl">${esc((c.id || '') + ' ' + c.title)}</div><div class="s"><span class="${rc(c.r[S.model])}">${x2(c.r[S.model])}</span> · ${money(c.sp)}</div></div></div>` : `<div class="empty" style="padding:20px">No ${lbl.toLowerCase()}</div>`;
    const col = ({US:'#3a80c4', UK:'#cf4640', AU:'#b38b33', CA:'#8f74d6', DE:'#4fa37a', NL:'#e08a3c'})[st.code] || '#c7b48b';
    h += `<div class="card"><div style="display:flex;justify-content:space-between;align-items:center"><div class="wordmark" style="font-size:28px">${FLAGS[st.code]} ${st.code}</div><span class="pill">${st.cur}</span></div>
      ${REV ? `<div class="mkg">
        ${cell('Revenue', money(o.sales) + gr(o.sales, p && p.sales), shr(u.sales, all.sales, col) + ' of sales')}
        ${cell('Ad spend', money(o.spend) + gr(o.spend, p && p.spend, true), shr(u.spend, all.spend, col) + ' of spend')}
        ${cell(MODELS[S.model] + ' ROAS', `<span class="${rc(o.r[S.model])}">${x2(o.r[S.model])}</span>`, `blended ${o.spend ? x2(o.sales / o.spend) : '–'} · MER ${o.sales ? pct(o.spend / o.sales, 0) : '–'}`)}
        ${UNL ? cell('Profit', `<span class="${o.profit < 0 ? 'bad' : ''}">${money(o.profit)}</span>` + gr(o.profit, p && p.profit), (all.profit > 0 && u.profit > 0 ? shr(u.profit, all.profit, col) + ' of profit · ' : '') + 'margin ' + (o.sales ? pct(o.profit / o.sales, 1) : '–')) : ''}
        ${UNL ? cell('Orders', int(o.orders) + gr(o.orders, p && p.orders), `AOV ${o.orders ? money(o.aov, 0) : '–'}`) : ''}
        ${UNL ? cell('New customers', int(o.ncOrders) + gr(o.ncOrders, p && p.ncOrders), `CAC ${o.ncOrders ? money(o.ncCpa, 0) : '–'}${gr(o.ncCpa, p && p.ncCpa, true)}`) : ''}
      </div>` : '<div style="height:12px"></div>'}
      <div class="mkads"><span><b>${ads.length}</b> ads live</span><span>${vids} videos · ${imgs} statics</span><span><b>${fresh}</b> new in these dates</span></div>
      <div class="grid" style="grid-template-columns:${canSee('statics') ? '1fr 1fr' : '1fr'};gap:10px">${best(bv, 'Best video')}${canSee('statics') ? best(bs, 'Best static') : ''}</div></div>`;
  }
  S.market = save;
  afterRender.push(() => document.querySelectorAll('.mk[data-st]').forEach(el => el.onclick = () => openConcept(el.dataset.c, el.dataset.st)));
  return h + `</div><div class="note">${hasC ? `▲▼ = change vs ${fmtD(ca)} – ${fmtD(cb)}${ca.slice(0, 4) !== a.slice(0, 4) ? ' ' + ca.slice(0, 4) : ''}${ca < D.days[0] ? ' (days before ' + fmtD(D.days[0]) + ' outside whole months carry revenue, spend, profit, orders and new customers only, so ROAS has no change for them)' : ''}. ` : ''}Shares are of all markets combined, in USD. Ads live = ads that spent in these dates.</div>`;
}
function pRookies() {
  const [a, b] = R();
  const cs = concepts(a, b).filter(c => isNew(c, addD(a, -7), b)).sort((x, y) => y.r[S.model] * Math.min(1, y.usd / 500) - x.r[S.model] * Math.min(1, x.usd / 500));
  return head('Fresh blood', 'Rookies') + `<div class="note" style="margin:-8px 0 16px">Concepts launched in the selected dates (or the week before), ranked by ${MODELS[S.model]} ROAS weighted by spend earned so far (full weight at $500).</div>` +
    (cs.length ? `<div class="grid gallery">${cs.slice(0, 48).map((c, i) => card(c, i + 1)).join('')}</div>` : '<div class="empty">No new launches with spend in these dates.</div>');
}
function pRoad() {
  const ats = allTimeSpend();
  const cs = [...ats.values()].sort((x, y) => y.sp - x.sp).slice(0, 80);
  return `<div class="page-head"><div><div class="kicker">Win bar: $10,000 spend across all markets</div><h1>Road to $10k</h1></div><div class="meta">1 Jan – ${fmtD(D.today)} · all markets · USD</div></div>
  <div class="note" style="margin:-8px 0 16px">A concept wins when it passes $10,000 of spend across every market. Spend here covers 2026 so far (1 Jan onward), so winners from 2025 show less than their lifetime total.</div>
  <div class="tbl-wrap"><table><thead><tr><th>#</th><th class="l">Concept</th><th class="l">People</th><th>Spend</th><th class="l">Progress</th><th>FC ROAS</th><th>Triple</th><th>C&amp;D</th></tr></thead><tbody>
  ${cs.map((c, i) => { const p = Math.min(1, c.sp / WIN_BAR), win = c.sp >= WIN_BAR;
    return `<tr data-c="${esc(c.key)}" style="cursor:pointer"><td>${i + 1}</td><td class="l"><b>${esc(c.id || '')}</b> ${esc(c.title)} ${win ? '<span class="pill gold">🏆 WINNER</span>' : ''}</td>
    <td class="l muted">${esc([c.editor || c.designer, c.strategist].filter(Boolean).join(' · '))}</td><td>$${int(c.sp)}</td>
    <td class="l"><div class="prog ${win ? 'win' : ''}"><i style="width:${(p * 100).toFixed(0)}%"></i></div></td><td class="${rc(c.r.fc, 'fc')}">${x2(c.r.fc)}</td><td>${x2(c.r.ta)}</td><td>${x2(c.r.pl)}</td></tr>`; }).join('')}
  </tbody></table></div>`;
}
function fatigue() {
  const [a, b] = R(), [ca, cb] = compareRange(a, b), mk = minK();
  const prev = new Map(concepts(ca, cb).map(c => [c.key, c]));
  return concepts(a, b).filter(c => c.sp >= mk && prev.get(c.key) && prev.get(c.key).sp >= mk)
    .map(c => ({c, prev:prev.get(c.key).r[S.model], drop:prev.get(c.key).r[S.model] ? 1 - c.r[S.model] / prev.get(c.key).r[S.model] : 0}))
    .filter(x => x.drop >= 0.3).sort((x, y) => y.c.sp * y.drop - x.c.sp * x.drop);
}
const AVATARS = ['VANCE','SARAH','MIKE','JOHN','STEVE','DARIEN','DON','COLE','DANA'];
function ccat(c) {
  if (c.kind === 'VID') {
    const sh = PR && c.id ? (PR._idcat || (PR._idcat = Object.fromEntries(PR.videos.filter(v => v.id).map(v => [v.id.toUpperCase(), v.cat]))))[c.id] : null;
    if (sh && sh !== 'Unknown') return sh;
    const t = c.ads[0].ad.n.split('_').map(x => x.trim());
    if (t.includes('Ite') || t.includes('Iteration')) return 'Iteration';
    if (t.includes('Adapt') || t.includes('Adaptation')) return 'Adaptation';
    if (t.includes('New')) return 'Net New';
    return null;
  }
  const t = c.ads[0].ad.n.split('_');
  const v = t.find(x => /^V\d+$/.test(x)); const src = t.find(x => x.startsWith('Src-'));
  if (v && +v.slice(1) > 1) return 'Iteration';
  if (src && !['Src-None','Src-TBD'].includes(src)) return 'Adaptation';
  return 'Net New';
}
function cavatar(c) { for (const x of c.ads[0].ad.n.split('_')) { const u = x.trim().toUpperCase(); const hit = AVATARS.find(a2 => u === a2 || u.startsWith(a2 + ' ') || u.startsWith(a2 + '-')); if (hit) return hit; } return null; }
function pInsights() {
  const [a, b] = R(), cs = concepts(a, b), tot = cs.reduce((x, c) => x + c.sp, 0), bm = target();
  const dims = [
    ['Product', c => c.product], ['Net new vs iteration', c => ccat(c)], ['Video vs static', c => c.kind === 'VID' ? 'Video' : 'Static'],
    ['Avatar', c => cavatar(c)], ['Angle', c => c.angle],
    ['Hook tactic', c => c.hook_tactic], ['Funnel', c => c.funnel], ['Editor', c => c.kind === 'VID' ? c.editor : null], ['Designer', c => c.kind === 'IMG' ? c.designer : null]];
  const group = fn => { const g = new Map(); for (const c of cs) { const k2 = fn(c); if (!k2) continue; const o = g.get(k2) || {k:k2, sp:0, fc:0, ta:0, pr:0, n:0, hits:0, list:[], im:0, vim:0, v3:0, oc:0}; o.sp += c.sp; o.fc += c.fc; o.ta += c.ta; o.pr += c.pr; o.n++; if (c.v) { o.im += c.v.im; o.oc += c.v.oc; if (c.kind === 'VID') { o.vim += c.v.im; o.v3 += c.v.v3; } } if (c.usd >= 1000 && c.r[S.model] >= bm) o.hits++; o.list.push(c); g.set(k2, o); } return [...g.values()].sort((x, y) => y.sp - x.sp); };
  const panel = (title, rows, note = '') => {
    const covered = rows.reduce((x, r) => x + r.sp, 0), maxSp = Math.max(1, ...rows.map(r => r.sp));
    return `<div class="card ins"><div class="ins-h"><h3>${title}</h3><span class="muted">${tot ? pct(covered / tot, 0) : '–'} of spend tagged</span></div>
      ${rows.slice(0, 8).map(r => { const rr = {fc:r.fc / r.sp, ta:r.ta / r.sp, pl:r.pr / r.sp}[S.model];
        return `<div class="ins-row"><div class="ins-l"><b title="${esc(r.k)}">${esc(r.k)}</b><span>${r.n} concepts · ${r.hits} hits${r.vim && r.v3 ? ` · hook ${pct(r.v3 / r.vim, 0)}` : ""}${r.im ? ` · CTR ${pct(r.oc / r.im)}` : ""}</span></div>
          <div class="ins-bar"><i style="width:${(r.sp / maxSp * 100).toFixed(1)}%"></i><em>${money(r.sp)} · ${tot ? pct(r.sp / tot, 0) : '–'}</em></div>
          <div class="ins-r ${rc(rr)}">${x2(rr)}</div>
          <div class="ins-t">${r.list.sort((x, y) => y.sp - x.sp).slice(0, 3).map(c => `<img src="${esc(c.thumb || '')}" title="${esc((c.id || '') + ' ' + c.title + ' · ' + money(c.sp))}" data-c="${esc(c.key)}">`).join('')}</div></div>`; }).join('') || '<div class="muted" style="padding:10px 0">No tagged ads in these dates.</div>'}
      ${note ? `<div class="note">${note}</div>` : ''}</div>`;
  };
  let h = head('Where the money goes and what it returns', 'Creative insights');
  const cat = group(c => ccat(c)), vs = group(c => c.kind === 'VID' ? 'Video' : 'Static');
  const tile = (lbl, rows, k2) => { const r = rows.find(x => x.k === k2); if (!r) return ''; const rr = {fc:r.fc / r.sp, ta:r.ta / r.sp, pl:r.pr / r.sp}[S.model];
    return `<div class="card kpi"><div class="lbl">${lbl}</div><div class="val num">${tot ? pct(r.sp / tot, 0) : '–'} <span class="muted" style="font-size:14px">of spend</span></div><div class="delta">${money(r.sp)} · ${MODELS[S.model]} ROAS <b class="${rc(rr)}">${x2(rr)}</b> · ${r.n} concepts</div></div>`; };
  h += `<div class="grid kpis hero">${tile('Net new', cat, 'Net New')}${tile('Iterations', cat, 'Iteration')}${tile('Adaptations', cat, 'Adaptation')}${tile('Video', vs, 'Video')}</div>
  <div class="note">Bars = share of Meta spend in the selected dates. ROAS is ${MODELS[S.model]}; <span class="good">green</span> at or above ${S.target === 'auto' ? 'the account average' : S.target} (${x2(bm)}). A hit = $1k+ spend and above that line. Thumbnails = the 3 biggest spenders, click to open.</div>
  <div class="card chart-card" style="margin-top:16px"><div class="chart-top"><h3 style="margin:0">Trend by week</h3>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><select id="trDim" style="width:auto">${dims.map(([t], i) => `<option value="${i}" ${(S.trDim || 0) == i ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <div class="tabs-mini" id="trMet">${[['sp','Spend'],['share','% of spend'],['roas',MODELS[S.model] + ' ROAS']].map(([v, l]) => `<button data-v="${v}" class="${(S.trMet || 'sp') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div></div>
    <div class="legend" id="trLeg"></div><div class="chart-wrap" style="height:280px"><canvas id="chTrI"></canvas></div><div class="note">Top 4 groups of the selected dates, the rest in "Other". Weeks run Monday to Sunday; the current week is still running (*).</div></div>
  <div class="ins-grid">${dims.map(([t, fn]) => panel(t, group(fn), t === 'Net new vs iteration' ? 'Videos: CREATIVES sheet column "Net New VS Ite", falling back to the ad name. Statics: V2+ = iteration, Src-&lt;brand&gt; = adaptation.' : '')).join('')}</div>`;
  afterRender.push(() => {
    $('#trDim').onchange = e => { S.trDim = +e.target.value; render(); };
    $('#trMet').onclick = e => { const bt = e.target.closest('button'); if (bt) { S.trMet = bt.dataset.v; render(); } };
    const fn = dims[S.trDim || 0][1], met = S.trMet || 'sp';
    const top = group(fn).slice(0, 4).map(r => r.k);
    const COLS = ['#b38b33', '#3a80c4', '#cf4640', '#2a9d8f'], OTHER = '#6b6f78';
    const weeks = []; let m = monday(D.days[0]); if (m < D.days[0]) m = addD(m, 7);
    while (m <= D.today) { weeks.push([m, addD(m, 6) > D.today ? D.today : addD(m, 6), addD(m, 6) > D.today]); m = addD(m, 7); }
    const series = top.concat(met === 'roas' ? [] : ['Other']);
    const data = series.map(() => []);
    for (const [w0, w1] of weeks) {
      const acc = series.map(() => ({sp:0, rev:0})); let tot2 = 0;
      for (const c of concepts(w0, w1)) { const k2 = fn(c); if (!k2) continue; tot2 += c.sp; let i = top.indexOf(k2); if (i < 0) { if (met === 'roas') continue; i = series.length - 1; } acc[i].sp += c.sp; acc[i].rev += revOf(c); }
      acc.forEach((x, i) => data[i].push(met === 'sp' ? Math.round(x.sp) : met === 'share' ? (tot2 ? +(x.sp / tot2 * 100).toFixed(1) : 0) : (x.sp > 0 ? +(x.rev / x.sp).toFixed(2) : null)));
    }
    $('#trLeg').innerHTML = series.map((n, i) => `<span><i style="background:${i < 4 ? COLS[i] : OTHER}"></i>${esc(n)}</span>`).join('');
    const labels = weeks.map(([w0, , part]) => fmtD(w0) + (part ? '*' : ''));
    const yt = {color:'#8a8a94', font:{family:'Poppins', size:11}, callback:v => met === 'sp' ? money(v) : met === 'share' ? v + '%' : v};
    const base = {responsive:true, maintainAspectRatio:false, interaction:{mode:'index', intersect:false},
      plugins:{legend:{display:false}, tooltip:{callbacks:{label:i => `${i.dataset.label}: ${met === 'sp' ? money(i.raw, 0) : met === 'share' ? i.raw + '%' : x2(i.raw)}`}}},
      scales:{x:{stacked:met !== 'roas', grid:{display:false}, ticks:{color:'#8a8a94', font:{family:'Poppins', size:11}}}, y:{stacked:met !== 'roas', max:met === 'share' ? 100 : undefined, grid:{color:'#2a2a31'}, ticks:yt}}};
    charts.trI = new Chart($('#chTrI'), met === 'roas'
      ? {type:'line', data:{labels, datasets:series.map((n, i) => ({label:n, data:data[i], borderColor:COLS[i], backgroundColor:COLS[i], borderWidth:2, pointRadius:4, tension:.25, spanGaps:true}))}, options:base}
      : {type:'bar', data:{labels, datasets:series.map((n, i) => ({label:n, data:data[i], backgroundColor:i < 4 ? COLS[i] : OTHER, borderColor:'#141416', borderWidth:{top:2}, borderRadius:3, maxBarThickness:44}))}, options:base});
  });
  const fat = fatigue();
  h += `<h2 class="sec">Fatigue watch <small>${MODELS[S.model]} ROAS down 30%+ vs the comparison dates</small></h2>
  ${fat.length ? `<div class="tbl-wrap"><table><thead><tr><th class="l">Concept</th><th>Spend</th><th>Before</th><th>Now</th><th>Change</th></tr></thead><tbody>${fat.slice(0, 12).map(f => `<tr data-c="${esc(f.c.key)}" style="cursor:pointer"><td class="l"><b>${esc(f.c.id || '')}</b> ${esc(f.c.title)}</td><td>${money(f.c.sp)}</td><td>${x2(f.prev)}</td><td class="${rc(f.c.r[S.model])}">${x2(f.c.r[S.model])}</td><td class="down">▼ ${(f.drop * 100).toFixed(0)}%</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nothing fatiguing.</div>'}`;
  return h;
}
function pGuide() {
  return `<div class="page-head"><div><div class="kicker">For designers, editors and strategists</div><h1>How to read this</h1></div></div><div class="guide">
  <h3>Dates</h3><p>Every page has the same date bar. The hub opens on <b>this week</b> (Monday to today); the quick buttons switch to last week, this month, last month or this year, and the date button opens every other choice (today, last 7/14/30/90 days, quarters, last year, since day one) or any two dates. Next to it, <b>Compared with</b> picks what the numbers are measured against: by default the same days one period back (this week against the same weekdays last week, this month against the same dates last month, this year against last year), or any other period or dates you choose.</p>
  <h3>Three ROAS numbers, one verdict</h3><p><b style="color:var(--gold)">First Click</b> credits the ad that <i>started</i> the customer's journey: it decides whether an ad gets scaled. <b>Triple</b> spreads credit across the journey. <b>C&amp;D</b> (Clicks &amp; Deterministic Views) credits every click and every verified view along the journey: how the ad works across the whole funnel. <span class="good">Green</span> means at or above the target in the control panel (default: the account average for the same dates), <span class="bad">red</span> below.</p>
  <ul><li><span class="pill green">Acquirer</span> First Click holds close to C&amp;D: the ad brings in new people. Iterate on these.</li><li><span class="pill blue">Closer</span> C&amp;D far above First Click: earns its credit from later clicks and views in journeys other ads started.</li></ul>
  <h3>Videos</h3><p>Hover a video card to preview it, click to watch with sound, every hook and every country. <b>Hook</b> = 3-second views ÷ impressions. <b>Hold</b> = ThruPlays ÷ 3-second views. <b>Link CTR</b> = outbound clicks ÷ impressions. All follow the selected dates.</p>
  <h3>Where the numbers come from</h3><p>All of it is pulled every day from Triple Whale: revenue, spend, profit and orders from the Summary page, ad-level spend and revenue from pixel attribution (lifetime window) on Meta. USD by default with Triple Whale's own rates; Net profit adds back Australia's custom expenses.</p>
  <h3>How you get credit on the leaderboard</h3><p>The hub reads the <b>ad name</b>: videos credit the editor and strategist in the name, statics the designer and strategist. If your name is missing, the ad does not count for you.</p></div>`;
}

/* ---------------- copy bank (Andy, 2026-11-10) ----------------
   Ready-made ad copy for designers. Data = D.copybank (base layer, every role), built by pipeline/copybank.py
   from the copy canvases + copy messages of Slack #design; lines marked new were written in the same style. */
const CB = {q:'', prod:'', angle:'', offer:'', fmt:'', camp:'', avatar:'', onlyNew:false, hideFlag:false};
const CB_FMT = ['Winning ad: headline','Winning ad: primary text','Headline','Subhead','Campaign name','Tagline / badge','USP','Compared at','If this is him','POV','ChatGPT prompt','Testimonial headline','Testimonial quote','Note ad','iMessage ad','Late notice'];
const CB_BLOCK = new Set(['Note ad','iMessage ad','Late notice','Winning ad: primary text']);
const CB_PROD = ['LOKI','ODIN','VALHALLA','BJORN','Feather','RAGNAR','Ragnarok Rising','Dragon Cleaver'];
const CB_CAMP = ['Evergreen','Black Friday','Holiday / Christmas','Winter','Father\'s Day','Memorial Day','Summer','Prime Day','Labor Day','Anniversary','Halloween'];
function cbFiltered() {
  const q = CB.q.trim().toLowerCase();
  return D.copybank.lines.filter(L =>
    (!CB.prod || L.prod.includes(CB.prod) || L.prod.includes('All')) && (!CB.angle || L.angle === CB.angle) &&
    (!CB.offer || L.offer === CB.offer) && (!CB.fmt || L.fmt === CB.fmt) && (!CB.camp || L.camp === CB.camp) &&
    (!CB.avatar || L.avatar === CB.avatar) && (!CB.onlyNew || L.src === 'new') && (!CB.hideFlag || !(L.flags && L.flags.length)) &&
    (!q || q.split(/\s+/).every(w => (L.t + ' ' + (L.title || '') + ' ' + L.angle + ' ' + L.camp + ' ' + L.fmt + ' ' + L.avatar + ' ' + (L.offer || '') + ' ' + L.prod.join(' ') + ' ' + (L.note || '')).toLowerCase().includes(w))));
}
function cbSel(key, label, opts) {
  return `<label class="cb-f"><span>${label}</span><select data-cb="${key}"><option value="">All</option>${opts.map(o => `<option ${CB[key] === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
}
function pCopy() {
  const C = D.copybank;
  if (!C) return `<div class="page-head"><div><div class="kicker">For designers</div><h1>Copy bank</h1></div></div><p class="muted">The copy bank is not in this data build yet.</p>`;
  const uniq = k => [...new Set(C.lines.map(L => L[k]))];
  const order = (arr, ref) => arr.sort((a, b) => (ref.indexOf(a) + 1 || 99) - (ref.indexOf(b) + 1 || 99) || a.localeCompare(b));
  const nNew = C.lines.filter(L => L.src === 'new').length;
  const srcs = Object.entries(C.sources).filter(([k]) => k !== 'new');
  afterRender.push(wireCopy);
  return `<div class="page-head"><div><div class="kicker">For designers · ready to paste on a static</div><h1>Copy bank</h1></div>
    <div class="meta">${C.lines.filter(L => L.win).length} lines from our best ads (first) · ${C.lines.length - nNew - C.lines.filter(L => L.win).length} from our Slack canvases · <span class="pill gold">NEW</span> ${nNew} written in the same style</div></div>
  <div class="cb-offer"><span class="pill green">Live offer</span><b>${esc(C.live_offer)}</b></div>
  <details class="cb-rules"><summary>Rules before you design (from the #design canvases)</summary><ul>${C.rules.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
    <h4>The five avatars</h4><ul>${Object.entries(C.avatars).map(([a, t]) => `<li><b>${a}</b> · ${esc(t)}</li>`).join('')}</ul></details>
  <div class="cb-search"><label for="cbQ">What is the copy for?</label>
    <div class="cb-sbox"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><input type="search" id="cbQ" placeholder="Type what you are making: Christmas gift, BBQ, Feather, hunter, Black Friday..." value="${esc(CB.q)}" autocomplete="off"></div>
    <div class="cb-chips">${['Christmas','Black Friday','gift','BBQ','steak','Feather','LOKI','ODIN','collector','hunter','Buy 2 Get 2','Winning ad'].map(w => `<button class="cb-chip${CB.q.toLowerCase() === w.toLowerCase() ? ' on' : ''}" data-q="${esc(w)}">${esc(w)}</button>`).join('')}</div>
    <div class="cb-hint">Searches the words, the product, the campaign, the angle, the avatar and the format. Several words narrow it down: <i>gift Feather</i>.</div></div>
  <div class="cb-bar">
    ${cbSel('prod', 'Product', CB_PROD)}${cbSel('angle', 'Angle', uniq('angle').sort())}${cbSel('offer', 'Offer', order(uniq('offer'), ['No offer','Buy 2 Get 2','% off','Sale (any offer)','Buy 2 Get 1 (old)']))}
    ${cbSel('fmt', 'Format', order(uniq('fmt'), CB_FMT))}${cbSel('camp', 'Campaign', order(uniq('camp'), CB_CAMP))}${cbSel('avatar', 'Avatar', ['MIKE','STEVE','JOHN','DON','COLE'])}
    <div class="cb-tg"><label><input type="checkbox" id="cbNew" ${CB.onlyNew ? 'checked' : ''}> New lines only</label><label><input type="checkbox" id="cbFlag" ${CB.hideFlag ? 'checked' : ''}> Hide lines to fix</label>
    <button class="btn ghost sm" id="cbClear">Clear filters</button></div>
  </div>
  <div id="cbList"></div>
  <div class="cb-src muted">Source: Slack #design, ${srcs.map(([, v]) => `${esc(v.title)} (${v.date})`).join(' · ')}. Lines marked <span class="pill gold">NEW</span> were written on ${esc(C.sources.new.date)} in the same style, no spec jargon, no em dashes.</div>
  <div id="cbToast" class="cb-toast">Copied</div>`;
}
function drawCopy() {
  const el = $('#cbList'); if (!el) return;
  const rows = cbFiltered();
  const pill = L => [
    L.win ? `<span class="pill green">🏆 ${L.win.roas.toFixed(2)} First Click ROAS · $${L.win.sp >= 1000 ? Math.round(L.win.sp / 1000) + 'k' : L.win.sp} spent · ${L.win.o} orders · ${L.win.mk.map(m => FLAGS[m] || m).join(' ')}</span>` : '',
    L.src === 'new' ? '<span class="pill gold">NEW</span>' : '',
    L.win ? '' : `<span class="pill">${esc(L.camp)}</span>`, L.win ? '' : `<span class="pill">${esc(L.angle)}</span>`,
    L.prod.includes('All') ? '' : `<span class="pill blue">${esc(L.prod.join(' / '))}</span>`,
    L.avatar && L.avatar !== 'All' ? `<span class="pill">${esc(L.avatar)}</span>` : '',
    L.offer && L.offer !== 'No offer' ? `<span class="pill ${L.offer.includes('old') ? 'red' : 'green'}">${esc(L.offer)}</span>` : '',
    ...(L.flags || []).map(f => `<span class="pill red">⚠ ${esc(f)}</span>`),
    L.note ? `<span class="cb-note">${esc(L.note)}</span>` : ''].join('');
  const groups = CB_FMT.concat([...new Set(rows.map(L => L.fmt))].filter(f => !CB_FMT.includes(f))).map(f => [f, rows.filter(L => L.fmt === f)]).filter(g => g[1].length);
  el.innerHTML = `<div class="cb-count">${rows.length} line${rows.length === 1 ? '' : 's'}${rows.length ? ' · click a line to copy it' : ' match these filters'}</div>` +
    groups.map(([f, ls]) => `<section class="cb-group"><h3>${esc(f)} <span class="muted">${ls.length}</span></h3>` +
      (CB_BLOCK.has(f)
        ? `<div class="cb-cards">${ls.map(L => `<div class="cb-card ${L.flags && L.flags.length ? 'flag' : ''}" data-cbc="${L.id}"><div class="cb-ct">${esc(L.title || f)}</div><div class="cb-txt pre">${esc(L.t)}</div><div class="cb-meta">${pill(L)}</div><button class="btn sm cb-btn">Copy</button></div>`).join('')}</div>`
        : `<div class="cb-rows">${ls.map(L => `<div class="cb-row ${L.flags && L.flags.length ? 'flag' : ''}" data-cbc="${L.id}" title="Click to copy"><div class="cb-txt">${esc(L.t)}</div><div class="cb-meta">${pill(L)}</div><button class="btn ghost sm cb-btn">Copy</button></div>`).join('')}</div>`) + `</section>`).join('');
}
function cbCopy(text, node) {
  const done = () => { const t = $('#cbToast'); if (t) { t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 1200); }
    if (node) { node.classList.add('copied'); const b = node.querySelector('.cb-btn'); if (b) { b.textContent = 'Copied ✓'; setTimeout(() => { b.textContent = 'Copy'; node.classList.remove('copied'); }, 1400); } } };
  const fallback = () => { const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) {} ta.remove(); done(); };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
}
function wireCopy() {
  const q = $('#cbQ'); if (!q) return;
  q.oninput = () => { CB.q = q.value; document.querySelectorAll('.cb-chip').forEach(c => c.classList.toggle('on', c.dataset.q.toLowerCase() === CB.q.trim().toLowerCase())); drawCopy(); };
  document.querySelectorAll('.cb-chip').forEach(c => c.onclick = () => { const on = CB.q.trim().toLowerCase() === c.dataset.q.toLowerCase(); q.value = on ? '' : c.dataset.q; q.oninput(); q.focus(); });
  document.querySelectorAll('[data-cb]').forEach(s => s.onchange = () => { CB[s.dataset.cb] = s.value; drawCopy(); });
  $('#cbNew').onchange = e => { CB.onlyNew = e.target.checked; drawCopy(); };
  $('#cbFlag').onchange = e => { CB.hideFlag = e.target.checked; drawCopy(); };
  $('#cbClear').onclick = () => { Object.assign(CB, {q:'', prod:'', angle:'', offer:'', fmt:'', camp:'', avatar:'', onlyNew:false, hideFlag:false}); render(); };
  $('#cbList').onclick = e => {
    const n = e.target.closest('[data-cbc]'); if (!n) return;
    if (window.getSelection && String(window.getSelection()).length > 2 && !e.target.closest('.cb-btn')) return; // let people select part of a line
    const L = D.copybank.lines[+n.dataset.cbc]; if (L) cbCopy(L.t, n);
  };
  drawCopy();
}


/* ---------------- website conversion (Andy 2026-11-11): funnels, PDPs, A/B tests, Clarity ---------------- */
const CV = {type:'all', all:false, tst:'done'};
function cvName(p) {
  if (p === '/') return 'Homepage';
  const seg = p.split('/').pop(), tc = s => s.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  if (/^6rg?-/.test(seg)) return `6 Reasons ${seg.startsWith('6rg') ? 'gift ' : ''}LP · ${tc(seg.replace(/^6rg?-/, ''))}`;
  if (seg === 'buy-2-get-2-free-products') return 'B2G2 offer page (build your set)';
  if (seg === 'buy-1-get-1-free-products') return 'B1G1 offer page';
  if (p.startsWith('/collections/')) return tc(seg) + ' (collection)';
  return tc(seg);
}
function pConv() {
  const X = D.conv;
  const top = freshBar() + `<div class="page-head"><div><div class="kicker">Funnels · landing pages · product pages · A/B tests</div><h1>Website conversion</h1></div>
    <div class="meta">${FLAGS[S.market]} ${mName(S.market)} · ${curCode()}</div></div>`;
  if (!X) return top + '<div class="empty">The conversion data is not in this build yet.</div>';
  const mk = Object.keys(X.stores).filter(st => inMkt(S.market, st));
  // any period + any comparison (Andy 2026-11-11): daily rows per page and per device since 1 Jan 2025
  const [a, b] = R(), [ca, cb] = compareRange(a, b), X0 = (Object.values(X.stores)[0] || {}).d0 || '2025-01-01', xEnd = (Object.values(X.stores)[0] || {}).end || D.today;
  const di = d => nDays(X0, d) - 1, [ia, ib, ja, jb] = [di(a), di(b), di(ca), di(cb)];
  const hasC = ca >= X0, CL = cmpName().toLowerCase();
  const P = new Map(); const T = {s:0, o:0, r:0, a:0, b:0, s0:0, o0:0, r0:0, a0:0, b0:0};
  const add = (x, r, c, pre) => { x[pre + 's'] = (x[pre + 's'] || 0) + r[1]; x[pre + 'o'] = (x[pre + 'o'] || 0) + r[2]; x[pre + 'r'] = (x[pre + 'r'] || 0) + r[3] * c; x[pre + 'a'] = (x[pre + 'a'] || 0) + r[4]; x[pre + 'b'] = (x[pre + 'b'] || 0) + r[5]; };
  for (const st of mk) { const c = k(st);
    for (const [p, rows] of Object.entries(X.stores[st].pages || {})) { let x = null;
      for (const r of rows) { const cur = r[0] >= ia && r[0] <= ib, cmp = hasC && r[0] >= ja && r[0] <= jb; if (!cur && !cmp) continue;
        x = x || P.get(p) || {p, s:0, o:0, r:0, a:0, b:0, s0:0, o0:0, r0:0, a0:0, b0:0, mk:new Set()};
        if (cur) { add(x, r, c, ''); if (r[1] > 0) x.mk.add(st); } if (cmp) { const y = {}; add(y, r, c, ''); x.s0 += y.s; x.o0 += y.o; x.r0 += y.r; x.a0 += y.a; x.b0 += y.b; } }
      if (x) P.set(p, x); } }
  // site totals and devices: every session, not only the pages listed
  const dev = {}, series = {};
  for (const st of mk) { const c = k(st); for (const [d, rows] of Object.entries(X.stores[st].dev || {})) for (const r of rows) {
    if (r[0] >= ia && r[0] <= ib) { const x = dev[d] || (dev[d] = {s:0, o:0, r:0}); x.s += r[1]; x.o += r[2]; x.r += r[3] * c; T.s += r[1]; T.o += r[2]; T.r += r[3] * c; T.a += r[4]; T.b += r[5];
      const y = series[r[0]] || (series[r[0]] = {s:0, o:0, r:0}); y.s += r[1]; y.o += r[2]; y.r += r[3] * c; }
    if (hasC && r[0] >= ja && r[0] <= jb) { T.s0 += r[1]; T.o0 += r[2]; T.r0 += r[3] * c; T.a0 += r[4]; T.b0 += r[5]; } } }
  const rows = [...P.values()].filter(x => x.s > 0).map(x => ({...x, type:page_type(x.p), cvr:x.s ? x.o / x.s : 0, aov:x.o ? x.r / x.o : 0, rpv:x.s ? x.r / x.s : 0, atc:x.s ? x.a / x.s : 0, br:x.s ? x.b / x.s : 0,
    cvr0:x.s0 ? x.o0 / x.s0 : null, rpv0:x.s0 ? x.r0 / x.s0 : null, aov0:x.o0 ? x.r0 / x.o0 : null}));
  const site = {cvr:T.s ? T.o / T.s : 0, aov:T.o ? T.r / T.o : 0, rpv:T.s ? T.r / T.s : 0, atc:T.s ? T.a / T.s : 0, br:T.s ? T.b / T.s : 0};
  const prev = {cvr:T.s0 ? T.o0 / T.s0 : 0, aov:T.o0 ? T.r0 / T.o0 : 0, rpv:T.s0 ? T.r0 / T.s0 : 0, atc:T.s0 ? T.a0 / T.s0 : 0, br:T.s0 ? T.b0 / T.s0 : 0};
  const nd = nDays(a, b > xEnd ? xEnd : b);
  const dl = (c, p, inv, pts) => { if (!p) return `<span class="muted">${hasC ? 'nothing to compare' : 'no data that far back'}</span>`; const d = pts ? (c - p) * 100 : (c - p) / p, good = inv ? d < 0 : d > 0;
    return `<span class="${good ? 'up' : 'down'}">${d >= 0 ? '▲ +' : '▼ '}${pts ? d.toFixed(2) + ' pts' : (d * 100).toFixed(1) + '%'}</span> <span class="muted">vs ${CL}</span>`; };
  const kp = (l, v, sub, cls = '') => `<div class="card kpi"><div class="lbl">${l}</div><div class="val num ${cls}">${v}</div><div class="delta">${sub}</div></div>`;
  let h = top + rangeBar() + `<div class="cv-period muted">${fRange(a, b)}${b > xEnd ? ` (data to ${fmtD(xEnd)})` : ''}${hasC ? `, compared with ${fRange(ca, cb)}` : ''} · Triple Whale pixel sessions by landing page (the page a visit started on) · history from 1 Jan 2025</div>`;
  h += `<div class="grid kpis" style="margin-top:12px;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">${kp('Sessions', int(T.s), dl(T.s, T.s0))}${kp('Conversion rate', pct(site.cvr, 2), dl(site.cvr, prev.cvr, false, true))}${kp('Average order', money(site.aov), dl(site.aov, prev.aov))}
    ${kp('Revenue per session', money(site.rpv, 2), dl(site.rpv, prev.rpv), 'gold')}${kp('Add to cart rate', pct(site.atc, 1), dl(site.atc, prev.atc, false, true))}${kp('Bounce rate', pct(site.br, 1), dl(site.br, prev.br, true, true))}</div>`;

  // ---------- insights written from the numbers
  const big = Math.max(Math.round(800 * Math.min(1, nd / 30)) || 100, T.s * .01), ins = [];
  const pool = rows.filter(x => x.s >= big && x.type !== 'Other');
  // best funnel = pages that carry real traffic (3%+ of sessions), so a small email-only campaign page cannot win it
  const best = pool.filter(x => x.s >= T.s * .03 && x.type !== 'Home').sort((x, y) => y.rpv - x.rpv)[0];
  if (best) ins.push(['🏆', 'Best funnel', `<b>${esc(cvName(best.p))}</b> makes <b>${money(best.rpv, 2)}</b> per session, ${(best.rpv / site.rpv).toFixed(1)}x the site average, on ${pct(best.s / T.s, 0)} of all sessions (${pct(best.cvr, 2)} conversion, ${money(best.aov)} average order).`]);
  for (const ty of ['Landing page', 'Product page']) { const g = pool.filter(x => x.type === ty && x.s >= Math.max(Math.round(1500 * Math.min(1, nd / 30)) || 150, big)).sort((x, y) => y.cvr - x.cvr);
    if (g.length >= 2) { const a = g[0], z = g[g.length - 1]; ins.push([ty === 'Landing page' ? '📄' : '🔪', ty === 'Landing page' ? 'Landing pages' : 'Product pages',
      `<b>${esc(cvName(a.p))}</b> converts <b>${pct(a.cvr, 2)}</b> vs <b>${esc(cvName(z.p))}</b> at ${pct(z.cvr, 2)}: ${(a.cvr / z.cvr).toFixed(1)}x. Per session that is ${money(a.rpv, 2)} vs ${money(z.rpv, 2)}.`]); } }
  // leak = a busy page below the other pages of its own type (cold landing pages are only compared with landing pages)
  const tAvg = x => { const g = pool.filter(y => y.type === x.type && y.p !== x.p); const s2 = g.reduce((a2, y) => a2 + y.s, 0); return s2 ? g.reduce((a2, y) => a2 + y.r, 0) / s2 : null; };
  const leak = pool.filter(x => (x.type === 'Landing page' || x.type === 'Product page') && x.s >= T.s * .03 && tAvg(x) && x.rpv < tAvg(x) * .85).sort((x, y) => (y.s * (tAvg(y) - y.rpv)) - (x.s * (tAvg(x) - x.rpv)))[0];
  if (leak) ins.push(['🚰', 'Biggest leak', `<b>${esc(cvName(leak.p))}</b> takes ${pct(leak.s / T.s, 0)} of all sessions but makes ${money(leak.rpv, 2)} per session, vs ${money(tAvg(leak), 2)} on the other ${leak.type === 'Landing page' ? 'landing pages' : leak.type === 'Product page' ? 'product pages' : 'pages of its type'}. Matching them would have been worth about <b>${money(leak.s * (tAvg(leak) - leak.rpv))}</b> over these ${nd} days.`]);
  const mov = pool.filter(x => x.s0 >= big && x.rpv0).sort((x, y) => Math.abs(y.rpv / y.rpv0 - 1) - Math.abs(x.rpv / x.rpv0 - 1))[0];
  if (mov) { const d = mov.rpv / mov.rpv0 - 1; ins.push([d > 0 ? '📈' : '📉', 'Biggest change', `<b>${esc(cvName(mov.p))}</b>: ${money(mov.rpv, 2)} per session, ${d > 0 ? 'up' : 'down'} ${pct(Math.abs(d), 0)} on ${CL} (conversion ${pct(mov.cvr0, 2)} → ${pct(mov.cvr, 2)}).`]); }
  if (dev.mobile && dev.desktop && dev.mobile.s && dev.desktop.s) { const m = dev.mobile.o / dev.mobile.s, d = dev.desktop.o / dev.desktop.s;
    ins.push(['📱', 'Mobile vs desktop', `${pct(dev.mobile.s / Object.values(dev).reduce((x, y) => x + y.s, 0), 0)} of sessions are on mobile. Mobile converts <b>${pct(m, 2)}</b>, desktop <b>${pct(d, 2)}</b> (${(Math.max(m, d) / Math.min(m, d)).toFixed(1)}x ${m > d ? 'in favour of mobile' : 'in favour of desktop'}).`]); }
  h += `<h2 class="sec">What the numbers say</h2><div class="cv-ins">${ins.map(([i, t, b]) => `<div class="card cv-in"><div class="cv-ic">${i}</div><div><div class="cv-it">${t}</div><div>${b}</div></div></div>`).join('')}</div>`;

  // ---------- funnel types
  const TY = ['Landing page', 'Offer / collection', 'Product page', 'Home'];
  const ty = TY.map(t => { const g = rows.filter(x => x.type === t); const s = g.reduce((a, x) => a + x.s, 0), o = g.reduce((a, x) => a + x.o, 0), r = g.reduce((a, x) => a + x.r, 0), at = g.reduce((a, x) => a + x.a, 0);
    return {t, s, o, r, cvr:s ? o / s : 0, aov:o ? r / o : 0, rpv:s ? r / s : 0, atc:s ? at / s : 0, n:g.length}; });
  h += `<h2 class="sec">Funnels by type <small>where visits start and what they are worth</small></h2><div class="cv-types">${ty.map(x => `<div class="card cv-ty"><div class="lbl">${x.t}</div><div class="cv-big num">${money(x.rpv, 2)}<small> / session</small></div>
    <div class="cv-bar"><i style="width:${(x.s / T.s * 100).toFixed(1)}%"></i></div><div class="cv-sub">${pct(x.s / T.s, 0)} of sessions · ${pct(x.cvr, 2)} conversion · ${money(x.aov)} AOV · ${pct(x.atc, 1)} add to cart</div></div>`).join('')}</div>`;

  // ---------- trend over the chosen dates (day up to 62 days, week up to 200, then month)
  const gran = nd <= 62 ? 'day' : nd <= 200 ? 'week' : 'month', bk = new Map();
  for (const [i0, v] of Object.entries(series).sort((x, y) => x[0] - y[0])) { const d = addD(X0, +i0), kk = gran === 'day' ? d : gran === 'week' ? monday(d) : d.slice(0, 7);
    const x = bk.get(kk) || {s:0, o:0, r:0}; x.s += v.s; x.o += v.o; x.r += v.r; bk.set(kk, x); }
  const wk = [...bk.keys()], tw = Object.fromEntries(bk), per = {day:'day', week:'week', month:'month'}[gran];
  h += `<div class="grid charts" style="margin-top:14px"><div class="card chart-card"><h3>Conversion rate per ${per}</h3><div class="sub">orders ÷ sessions, every landing page</div><div class="chart-wrap"><canvas id="cvW1"></canvas></div></div>
    <div class="card chart-card"><h3>Average order per ${per}</h3><div class="sub">${curCode()}</div><div class="chart-wrap"><canvas id="cvW2"></canvas></div></div>
    <div class="card chart-card"><h3>Revenue per session per ${per}</h3><div class="sub">${curCode()}, the number a page test should move</div><div class="chart-wrap"><canvas id="cvW3"></canvas></div></div></div>`;
  afterRender.push(() => {
    const lab = wk.map(w => gran === 'month' ? MON(w) + ' ' + w.slice(2, 4) : fmtD(w)), TT = {backgroundColor:'#1b1b1f', borderColor:'#36363e', borderWidth:1, titleColor:'#f0f0f2', bodyColor:'#c9c9cf'};
    const mkc = (id, data, fmt, col) => { const el = $('#' + id); if (!el) return; charts[id] = new Chart(el, {type:'line', data:{labels:lab, datasets:[{data, borderColor:col, backgroundColor:col, borderWidth:2, pointRadius:wk.length > 40 ? 0 : 2, tension:.25}]},
      options:{responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}, tooltip:{...TT, callbacks:{label:c => fmt(c.raw)}}}, scales:{x:{grid:{display:false}, ticks:{color:'#a3a3ad', maxRotation:0, autoSkip:true, maxTicksLimit:8}}, y:{grid:{color:'#2a2a31'}, ticks:{color:'#a3a3ad', callback:fmt}}}}}); };
    mkc('cvW1', wk.map(w => tw[w].s ? +(tw[w].o / tw[w].s * 100).toFixed(2) : null), v => v + '%', '#c7b48b');
    mkc('cvW2', wk.map(w => tw[w].o ? Math.round(tw[w].r / tw[w].o) : null), v => money(v), '#3a80c4');
    mkc('cvW3', wk.map(w => tw[w].s ? +(tw[w].r / tw[w].s).toFixed(2) : null), v => money(v, 2), '#52b788');
  });

  // ---------- pages table
  const TF = [['all', 'All pages'], ['Landing page', 'Landing pages'], ['Product page', 'Product pages'], ['Offer / collection', 'Offer & collections'], ['Home', 'Homepage']];
  const list = rows.filter(x => (CV.type === 'all' || x.type === CV.type) && x.s >= Math.max(20, Math.round(100 * Math.min(1, nd / 30)))).sort((x, y) => y.s - x.s);
  const show = CV.all ? list : list.slice(0, 25);
  const chg = (c, p) => p ? `<span class="${c >= p ? 'up' : 'down'}" style="font-size:11px">${c >= p ? '▲' : '▼'}${Math.abs((c / p - 1) * 100).toFixed(0)}%</span>` : '';
  h += `<h2 class="sec">Every landing page <small>offer twins and /collections/…/products/ links merged into their product page</small></h2>
    <div class="tabs" id="cvT">${TF.map(([v, l]) => `<button data-v="${v}" class="${CV.type === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="tbl-wrap"><table><thead><tr><th class="l">Page</th><th class="l">Type</th><th>Sessions</th><th>Conversion</th><th>AOV</th><th>Revenue / session</th><th>vs site</th><th>Add to cart</th><th>Bounce</th><th class="l">Markets</th></tr></thead><tbody>
    ${show.map(x => `<tr><td class="l" title="${esc(x.p)}"><b>${esc(cvName(x.p))}</b><div class="muted" style="font-size:11px">${esc(x.p)}</div></td><td class="l">${x.type}</td><td class="num">${int(x.s)}</td>
      <td class="num">${pct(x.cvr, 2)} ${chg(x.cvr, x.cvr0)}</td><td class="num">${x.o ? money(x.aov) : '–'}</td><td class="num"><b>${money(x.rpv, 2)}</b> ${chg(x.rpv, x.rpv0)}</td>
      <td class="num ${x.rpv >= site.rpv ? 'up' : 'down'}">${site.rpv ? (x.rpv / site.rpv).toFixed(2) + 'x' : '–'}</td><td class="num">${pct(x.atc, 1)}</td><td class="num">${pct(x.br, 0)}</td><td class="l">${[...x.mk].map(st => FLAGS[st]).join(' ')}</td></tr>`).join('')}</tbody></table></div>
    ${list.length > show.length ? `<button class="btn ghost sm" id="cvAll" style="margin-top:10px">Show all ${list.length} pages</button>` : ''}`;

  // ---------- A/B tests
  const tests = X.tests || [], done = tests.filter(t => t.verdict), live = tests.filter(t => t.status === 'Live' && !t.verdict), queue = tests.filter(t => !t.verdict && t.status !== 'Live');
  const won = done.filter(t => t.verdict === 'Winner'), lost = done.filter(t => /Loser|control won/.test(t.verdict));
  const lift = (v, l) => v == null ? '' : `<span class="cv-lift ${v >= 0 ? 'up' : 'down'}">${l} ${v >= 0 ? '+' : ''}${v}%</span>`;
  const vp = v => `<span class="pill ${v === 'Winner' ? 'green' : /Loser|control/.test(v) ? 'red' : v ? '' : 'blue'}">${v || 'Live'}</span>`;
  const tcard = t => `<details class="card cv-t"><summary><div class="cv-th"><span class="cv-id">${esc(t.id || 'idea')}</span>${vp(t.verdict || (t.status === 'Live' ? 'Live' : ''))}<b>${esc(t.name)}</b></div>
    <div class="cv-tm">${t.mk && t.mk.length ? t.mk.map(m => esc(m)).join(' · ') + ' · ' : ''}${esc(t.page || '')}${t.date ? ' · ' + fmtD(t.date) + ' ' + t.date.slice(0, 4) : ''}</div>
    <div class="cv-lifts">${lift(t.rpv, 'Revenue / visitor')}${lift(t.cvr, 'Conversion')}${lift(t.aov, 'AOV')}</div></summary>
    ${t.hyp ? `<div class="cv-tx"><b>Hypothesis</b> ${esc(t.hyp)}</div>` : ''}${t.res ? `<div class="cv-tx"><b>Result</b> ${esc(t.res)}</div>` : ''}</details>`;
  const sumW = won.filter(t => t.rpv != null).reduce((a, t) => a + t.rpv, 0);
  h += `<h2 class="sec">A/B tests <small>from the Notion A/B Test roadmap</small></h2>
    <div class="grid kpis">${kp('Tests with a result', int(done.length), `${won.length} winners · ${lost.length} losers or control kept · ${done.length - won.length - lost.length} no difference`)}
      ${kp('Win rate', done.length ? pct(won.length / done.length, 0) : '–', 'a loser found is a test that saved money too')}
      ${kp('Shipped winners, summed', '+' + sumW.toFixed(0) + '%', 'revenue per visitor lifts of the winners, added up (lifts overlap, so not a forecast)', 'good')}
      ${kp('Live now', int(live.length), live.map(t => esc(t.id)).join(' · ') || 'none')}${kp('In the queue', int(queue.length), 'ideas, in design, ready for dev or ready to launch')}</div>
    <div class="tabs" id="cvTs" style="margin-top:14px">${[['done', `Results (${done.length})`], ['live', `Live (${live.length})`], ['queue', `Queue (${queue.length})`]].map(([v, l]) => `<button data-v="${v}" class="${CV.tst === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="cv-tests">${(CV.tst === 'live' ? live : CV.tst === 'queue' ? queue : done.slice().sort((x, y) => (y.date || '') < (x.date || '') ? -1 : 1)).map(tcard).join('') || '<div class="empty">Nothing here.</div>'}</div>`;

  // ---------- Clarity
  const cl = X.clarity || {}, has = Object.keys(cl).filter(st => cl[st] && cl[st].hist && Object.keys(cl[st].hist).length);
  h += `<h2 class="sec">Microsoft Clarity <small>rage clicks, dead clicks, scroll depth per page</small></h2>`;
  if (has.length) {
    const agg = new Map(); for (const st of has.filter(s => mk.includes(s))) for (const pages of Object.values(cl[st].hist)) for (const [p, m] of Object.entries(pages)) { const x = agg.get(p) || {}; for (const [f, v] of Object.entries(m)) x[f] = (x[f] || 0) + v; agg.set(p, x); }
    const g = (x, re) => { const kk = Object.keys(x).find(f => re.test(f)); return kk ? x[kk] : null; };
    const cr = [...agg.entries()].map(([p, x]) => ({p, ses:g(x, /^Traffic\.totalSessionCount/i) || g(x, /^Traffic\./i) || 0, rage:g(x, /^RageClickCount\.sessionsWithMetricPercentage/i), dead:g(x, /^DeadClickCount\.sessionsWithMetricPercentage/i), scroll:g(x, /^ScrollDepth\.averageScrollDepth/i)}))
      .filter(x => x.ses >= 30).sort((x, y) => y.ses - x.ses).slice(0, 25);
    h += `<div class="tbl-wrap"><table><thead><tr><th class="l">Page</th><th>Sessions</th><th>Rage clicks</th><th>Dead clicks</th><th>Scroll depth</th></tr></thead><tbody>${cr.map(x => `<tr><td class="l">${esc(cvName(x.p))}</td><td class="num">${int(x.ses)}</td><td class="num">${x.rage != null ? x.rage.toFixed(1) + '%' : '–'}</td><td class="num">${x.dead != null ? x.dead.toFixed(1) + '%' : '–'}</td><td class="num">${x.scroll != null ? x.scroll.toFixed(0) + '%' : '–'}</td></tr>`).join('')}</tbody></table></div>`;
  } else h += `<div class="card cv-cl"><b>Not connected yet.</b> Clarity runs on AU, CA, DE and NL. It is not installed on US or UK, the two biggest stores. Once each project's API token is added, this section shows rage clicks, dead clicks and scroll depth per page next to the conversion numbers above (the Clarity API only gives the last days, so the history builds up from the day the token is added).</div>`;
  h += `<div class="note">Sessions, orders and revenue come from the Triple Whale pixel, grouped by the page a visit started on (not the last page seen), so a product page here means visits that landed on it. Orders are counted on the session they happened in. A/B test lifts are read from the Results written in Notion; open a test to see the full write-up.</div>`;
  afterRender.push(() => {
    const t = $('#cvT'); if (t) t.onclick = e => { const b = e.target.closest('button'); if (!b) return; CV.type = b.dataset.v; CV.all = false; render(); };
    const ts = $('#cvTs'); if (ts) ts.onclick = e => { const b = e.target.closest('button'); if (!b) return; CV.tst = b.dataset.v; render(); };
    const a = $('#cvAll'); if (a) a.onclick = () => { CV.all = true; render(); };
  });
  return h;
}
function page_type(p) { return p === '/' ? 'Home' : p.startsWith('/pages/') ? 'Landing page' : p.startsWith('/products/') ? 'Product page' : p.startsWith('/collections/') ? 'Offer / collection' : 'Other'; }

/* ---------------- drawer ---------------- */
function openConcept(key, onlyStore) {
  const [a, b] = R();
  const mkt = onlyStore || S.market;
  const c = concepts(a, b, mkt).find(x => x.key === key) || [...allTimeSpend().values()].find(x => x.key === key);
  if (!c) return;
  const act = (c.thumb || '').match(/act_(\d+)/);
  const variants = c.ads.slice().sort((x, y) => y.sp - x.sp);
  const vids = variants.filter(x => x.ad.v);
  const weeks = []; let m = monday(D.days[0]); if (m < D.days[0]) m = addD(m, 7);
  while (m <= D.today) { const e = addD(m, 6) > D.today ? D.today : addD(m, 6); weeks.push([m, e, concepts(m, e, mkt).find(x => x.key === key)]); m = addD(m, 7); }
  const tags = ['product','format','angle','hook_tactic','structure','funnel','creator'].map(kk => c[kk] && `<span class="pill">${esc(c[kk])}</span>`).filter(Boolean).join(' ');
  $('#drawer').innerHTML = `<button class="close" id="dClose">✕</button>
    ${vids.length ? `<div style="padding:16px 20px 0"><video class="player" id="dPlayer" controls playsinline autoplay src="${esc(vids[0].ad.v)}" poster="${esc(vids[0].ad.th || '')}"></video>
      ${vids.length > 1 ? `<div class="vlist">${vids.slice(0, 12).map((x, i) => `<button class="btn ghost sm ${i === 0 ? 'on' : ''}" data-v="${esc(x.ad.v)}">${FLAGS[x.ad.s]} ${esc(x.ad.hook || 'cut ' + (i + 1))}</button>`).join('')}</div>` : ''}</div>` : `<div style="padding:16px 20px 0"><a href="${esc(c.thumb || '')}" target="_blank" rel="noopener" title="Open the image on its own"><img class="dr-big" src="${esc(c.thumb || '')}" alt="${esc(c.title)}"></a></div>`}
    <div class="dr-head"><div style="min-width:0">
    <div class="muted" style="font-size:12px">${esc(c.id || '')} · ${c.kind === 'VID' ? 'Video' : 'Static'} ${(() => { const i = firstLive().get(c.key); return i > 0 ? '· first spend ' + fmtD(D.days[i]) : ''; })()} · ${mName(mkt, 'all countries')}</div><h3>${esc(c.title)}</h3>
    <div class="muted" style="font-size:12.5px">${esc([c.editor && 'Editor ' + c.editor, c.designer && 'Designer ' + c.designer, c.strategist && 'Strategist ' + c.strategist].filter(Boolean).join(' · '))}</div>
    <div style="margin-top:8px;display:flex;gap:4px;flex-wrap:wrap"><span class="pill ${ROLE[c.role][1]}">${ROLE[c.role][0]}</span> ${tags}</div></div></div>
    <div class="dr-body">${roas3(c.r)}
    <div class="grid" style="grid-template-columns:repeat(4,1fr);gap:8px;margin-top:12px;font-size:12px">
      <div class="card" style="padding:10px"><div class="muted">Spend</div><b>${money(c.sp)}</b></div>
      <div class="card" style="padding:10px"><div class="muted">${MODELS[S.model]} rev</div><b>${money(revOf(c))}</b></div>
      <div class="card" style="padding:10px"><div class="muted">FC orders</div><b>${int(c.fco)}</b></div>
      <div class="card" style="padding:10px"><div class="muted">FC CPA</div><b>${c.cpa ? money(c.cpa, 0) : '–'}</b></div></div>
    <div class="grid" style="grid-template-columns:repeat(4,1fr);gap:8px;margin-top:8px;font-size:12px">
      ${c.kind === 'VID' ? `<div class="card" style="padding:10px"><div class="muted">Hook rate</div><b>${pct(c.hook)}</b></div><div class="card" style="padding:10px"><div class="muted">Hold rate</div><b>${pct(c.hold)}</b></div>` : ''}
      <div class="card" style="padding:10px"><div class="muted">Link CTR</div><b>${pct(c.lctr, 2)}</b></div>
      <div class="card" style="padding:10px"><div class="muted">CTR (all)</div><b>${pct(c.ctr, 2)}</b></div>
      <div class="card" style="padding:10px"><div class="muted">CPM</div><b>${c.cpm != null ? money(c.cpm, 2) : '–'}</b></div>
      <div class="card" style="padding:10px"><div class="muted">Cost per link click</div><b>${c.cpc != null ? money(c.cpc, 2) : '–'}</b></div>
      ${c.kind === 'VID' ? `<div class="card" style="padding:10px"><div class="muted">Watched to end</div><b>${pct(c.done, 2)}</b></div>` : ''}
      <div class="card" style="padding:10px"><div class="muted">Impressions</div><b>${int(c.v ? c.v.im : c.im)}</b></div></div>
    ${c.kind === 'VID' && c.v && c.v.im ? (() => { const v = c.v, st = [['Impressions', v.im], ['3-second view', v.v3], ['25% watched', v.p25], ['50% watched', v.p50], ['75% watched', v.p75], ['100% watched', v.p100]];
      return `<h2 class="sec" style="font-size:20px">Retention <small>share of impressions still watching</small></h2><div class="card" style="padding:12px 14px">${st.map(([l, n]) => `<div class="ret"><span>${l}</span><div class="ret-bar"><i style="width:${(n / v.im * 100).toFixed(1)}%"></i></div><b>${pct(n / v.im)}</b></div>`).join('')}<div class="note">Hook = 3-second views ÷ impressions. Hold = ThruPlays (15s or full view) ÷ 3-second views.</div></div>`; })() : ''}
    <h2 class="sec" style="font-size:20px">Week by week <small>${MODELS[S.model]} ROAS</small></h2>
    <div class="card chart-card"><div class="chart-wrap" style="height:150px"><canvas id="chDr"></canvas></div></div>
    <h2 class="sec" style="font-size:20px">Every hook &amp; country</h2>
    ${variants.map(x => `<div class="card" style="padding:12px;margin-bottom:8px"><div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap"><b>${FLAGS[x.ad.s]} ${x.ad.s} ${esc(x.ad.hook || '')}</b>
      <span style="font-size:12px">Spend <b>${money(x.sp)}</b> · FC <b class="${rc(x.sp ? x.fc / x.sp : 0, 'fc')}">${x2(x.sp ? x.fc / x.sp : 0)}</b> · Triple <b class="${rc(x.sp ? x.ta / x.sp : 0, 'ta')}">${x2(x.sp ? x.ta / x.sp : 0)}</b> · C&amp;D ${x2(x.sp ? x.pr / x.sp : 0)}</span></div>
      <div class="name-box">${esc(x.ad.n)}</div><div style="display:flex;gap:6px;flex-wrap:wrap">${x.ad.v ? `<button class="btn ghost sm" data-v="${esc(x.ad.v)}">▶ Watch</button>` : ''}<button class="btn ghost sm" data-copy="${esc(x.ad.n)}">Copy name</button>
      ${act && x.ad.id ? `<a class="btn ghost sm" style="text-decoration:none" target="_blank" rel="noopener" href="https://adsmanager.facebook.com/adsmanager/manage/ads?act=${act[1]}&selected_ad_ids=${encodeURIComponent(x.ad.id)}">Ads Manager ↗</a>` : ''}
      ${x.ad.v ? `<a class="btn ghost sm" style="text-decoration:none" href="${esc(x.ad.v)}" download target="_blank" rel="noopener">Download mp4</a>` : ''}</div></div>`).join('')}
    </div>`;
  $('#drawer').classList.add('open'); $('#scrim').classList.add('open'); $('#drawer').scrollTop = 0;
  $('#dClose').onclick = closeDrawer;
  $('#drawer').querySelectorAll('[data-copy]').forEach(bt => bt.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(bt.dataset.copy); bt.textContent = 'Copied ✓'; });
  $('#drawer').querySelectorAll('[data-v]').forEach(bt => bt.onclick = () => { const p = $('#dPlayer'); if (p) { p.src = bt.dataset.v; p.play().catch(() => {}); $('#drawer').scrollTop = 0; } });
  if (charts.dr) charts.dr.destroy();
  charts.dr = new Chart($('#chDr'), {type:'bar', data:{labels:weeks.map(w => fmtD(w[0])), datasets:[{data:weeks.map(w => w[2] ? +w[2].r[S.model].toFixed(2) : null), backgroundColor:weeks.map(w => w[2] && w[2].r[S.model] >= target() ? '#52b788' : '#e0605a'), borderRadius:4, maxBarThickness:26}]},
    options:{responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}, tooltip:{callbacks:{label:i => { const cc = weeks[i.dataIndex][2]; return cc ? `ROAS ${x2(cc.r[S.model])} · spend ${money(cc.sp)}` : 'not live'; }}}},
      scales:{x:{grid:{display:false}, ticks:{color:'#8a8a94', font:{size:10}}}, y:{grid:{color:'#2a2a31'}, ticks:{color:'#8a8a94'}}}}});
}
function closeAll() { $('#side').classList.remove('open'); closeDrawer(); }
function closeDrawer() { const p = $('#dPlayer'); if (p) p.pause(); $('#drawer').classList.remove('open'); $('#scrim').classList.remove('open'); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeAll(); dpClose(); } });

/* ---------------- boot ---------------- */
function showApp() {
  readHash(); applyPreset();
  if (!S.from) [S.from, S.to] = presetRange('week');
  $('#lock').classList.add('hidden'); $('#app').classList.remove('hidden');
  buildShell(); render();
}
async function start() {
  LS('nkhub.pw', null); LS('nkhub.key', null);
  const saved = LS('nkhub.pass');
  if (saved) { try { await login(saved); return showApp(); } catch (e) { LS('nkhub.pass', null); } }
  $('#lockErr').textContent = '';
  $('#loginForm').classList.remove('hidden'); $('#pwIn').focus();
  $('#loginForm').onsubmit = async e => {
    e.preventDefault(); const pw = $('#pwIn').value; if (!pw) return;
    $('#lockErr').textContent = 'Opening the hub...'; $('#loginBtn').disabled = true;
    try { await login(pw); if ($('#pwKeep').checked) LS('nkhub.pass', pw); showApp(); }
    catch (err) { $('#lockErr').innerHTML = '<span class="bad">' + esc(err.message) + '</span>'; $('#loginBtn').disabled = false; $('#pwIn').select(); }
  };
}
/* ---------------- Trybe creators v2 (Andy 2026-11-18, OWNER ONLY: data rides in health.bin) ----------------
   Any date range + compare (the hub date bar). Top: the 6 numbers that say if the program makes money (videos, ad spend, revenue,
   profit, ROAS, creator commission). Below, one tab per question: profit, content, creators (acquisition + retention), leaderboard,
   top videos. Profit = Meta purchase value - product cost (COGS) - shipping and fees per order - ad spend - creator commission
   - free products sent (LOKI $22.40, Feather $32, Rolling $35 each, product + shipping). Source: pipeline/trybe.py. */
const TY_P = {loki:'LOKI', feather:'Feather', rolling:'Rolling sharpener'};
const TYBLOB = {};
/* click a column header: highest on top, click again: lowest on top (Andy 2026-11-18). Works on every table of the Trybe page. */
function tyCell(td) { const t = (td.innerText || '').trim(); if (!t || t === '–') return null;
  const d = /^(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)/.exec(t); if (d) return Date.parse(`${d[1]} ${d[2].slice(0, 3)} 2026`);
  const n = /^(-?)\$?(-?[\d,]*\.?\d+)\s*(k)?%?$/.exec(t.split(/\s/)[0].replace(/^-\$/, '-$').replace('−', '-')); if (n && /\d/.test(t.split(/\s/)[0])) { const v = parseFloat(n[2].replace(/,/g, '')) * (n[3] ? 1000 : 1); return n[1] ? -v : v; }
  return t.toLowerCase(); }
function tySortable(root) {
  S.tyTS = S.tyTS || {};
  root.querySelectorAll('table').forEach((tb, ti) => { const key = (S.tyTab || 'profit') + ':' + ti, ths = [...tb.querySelectorAll('thead th')], body = tb.querySelector('tbody'); if (!body) return;
    const apply = () => { const st = S.tyTS[key]; ths.forEach((th, i) => th.dataset.sort = st && st[0] === i ? st[1] : ''); if (!st) return;
      const rows = [...body.rows], cell = r => r.cells[st[0]] ? tyCell(r.cells[st[0]]) : null;
      rows.sort((x, y) => { const a = cell(x), b = cell(y); if (a == null && b == null) return 0; if (a == null) return 1; if (b == null) return -1;
        const c = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b)); return st[1] === 'asc' ? c : -c; });
      rows.forEach(r => body.appendChild(r)); };
    ths.forEach((th, i) => { th.classList.add('ty-sortable'); th.onclick = () => { const st = S.tyTS[key];
      const firstAsc = body.rows[0] && typeof tyCell(body.rows[0].cells[i] || document.createElement('td')) === 'string';
      S.tyTS[key] = [i, st && st[0] === i ? (st[1] === 'desc' ? 'asc' : 'desc') : (firstAsc ? 'asc' : 'desc')];
      if ((S.tyTab === 'board' && !S.tyAll) || (S.tyTab === 'vids' && !S.tySubAll)) { S.tyAll = S.tyTab === 'board' ? true : S.tyAll; S.tySubAll = S.tyTab === 'vids' ? true : S.tySubAll; render(); } else apply(); }; });
    apply(); });
}
function pTrybe() {
  const T = HL && HL.trybe;
  let h = freshBar() + `<div class="page-head"><div><div class="kicker">Creator program · is it making money?</div><h1>Trybe creators</h1></div>
    <div class="meta">🇺🇸 US · USD${T && T.pulled ? ' · Trybe pulled ' + esc(fmtD(T.pulled.slice(0, 10))) : ''}</div></div>`;
  if (!T || !T.days) return h + rangeBar() + '<div class="empty">The Trybe data is not in this build yet.</div>';
  const [a, b] = R(), [ca, cb] = compareRange(a, b), last = T.d1 || D.today, CL = cmpName().toLowerCase();
  const usd = (c, dec) => { const v = (c || 0) / 100, x = Math.abs(v); const s = dec !== undefined ? x.toLocaleString('en-US', {maximumFractionDigits:dec, minimumFractionDigits:dec}) : x >= 1e4 ? (x / 1e3).toFixed(1) + 'k' : Math.round(x).toLocaleString('en-US'); return (v < 0 ? '-' : '') + '$' + s; };
  const COGS = T.cogs || 0, FUL = Math.round((T.ful || 0) * 100), COST = T.cost || {}, CR = T.creators || [];
  const DK = Object.keys(T.days).sort();
  // ---------- aggregations over any [x, y]
  const KI = {e:0, cv:1, g:2, ns:3, as:4, ad:5, sp:6, pu:7, pv:8};
  const money = (x, y) => { const o = {e:0, cv:0, g:0, sp:0, pu:0, pv:0, asd:0, nd:0}; if (!x) return o;
    for (const d of DK) if (d >= x && d <= y) { const v = T.days[d]; o.e += v[0]; o.cv += v[1]; o.g += v[2]; o.sp += v[6]; o.pu += v[7]; o.pv += v[8]; o.asd += v[4]; o.nd++; } return o; };
  const smp = (x, y) => { const o = {n:0, c:0, by:{}, guess:0}; if (!x) return o; for (const s of T.samples || []) if (s[0] >= x && s[0] <= y) { o.n++; o.c += COST[s[2]] || 0; o.by[s[2]] = (o.by[s[2]] || 0) + 1; o.guess += s[3]; } return o; };
  // Triple Whale, by the attribution model picked on the left (Andy 2026-11-18). Every Trybe ad runs in one Meta campaign
  // (PERSO_USA_TRYBE_UGC), pulled whole per day for the 3 models (pipeline/trybe_tw.py), plus each ad per day in First Click and Triple.
  const TWC = (T.tw && T.tw.camp) || {}, TWA = (T.tw && T.tw.ads) || {}, MK = {fc:'fc', ta:'ta', pl:'cv'}[S.model] || 'ta';
  const twR = (x, y) => { const o = {sp:0, rev:0, o:0, ta:0, tao:0, cv:0, cvo:0, n:0, r:null}; if (!x) return o;
    for (const d in TWC) if (d >= x && d <= y) { const v = TWC[d]; o.sp += v.sp || 0; o.rev += v[MK] || 0; o.o += v[MK + 'o'] || 0; o.ta += v.ta || 0; o.tao += v.tao || 0; o.cv += v.cv || 0; o.cvo += v.cvo || 0; }
    for (const t in TWA) { for (const d in TWA[t].d) if (d >= x && d <= y && TWA[t].d[d][0] > 0) { o.n++; break; } }
    o.r = o.sp ? o.rev / o.sp : null; return o; };
  // one ad in [x, y] under the model; C&D per ad = its Triple numbers x the campaign's C&D / Triple on the same days
  const adM = (t, x, y) => { const a = TWA[t], o = {sp:0, rev:0, o:0}; if (!a || !x) return o;
    for (const d in a.d) if (d >= x && d <= y) { const v = a.d[d]; o.sp += v[0]; if (MK === 'fc') { o.rev += v[1]; o.o += v[3]; } else { o.rev += v[2]; o.o += v[4]; } }
    if (MK === 'cv') { const c = twR(x, y); o.rev *= c.ta ? c.cv / c.ta : 1; o.o *= c.tao ? c.cvo / c.tao : 1; } return o; };
  const HASTW = Object.keys(TWC).length > 0;
  // revenue and orders follow the model; Meta's own numbers stay in m.mpv / m.mpu for reference
  const pl = (x, y) => { const m = money(x, y), s = smp(x, y), tw = twR(x, y > last ? last : y);
    m.mpv = m.pv; m.mpu = m.pu; m.tw = tw.sp > 0;
    if (m.tw) { m.pv = Math.round(tw.rev * 100); m.pu = tw.o; }
    const cg = Math.round(m.pv * COGS), sh = Math.round(m.pu * FUL);
    return {...m, cogs:cg, ship:sh, smp:s, profit:m.pv - cg - sh - m.sp - m.e - s.c, roas:m.sp ? m.pv / m.sp : null}; };
  const SUBS = T.subs || [], firstSub = {}, lastSubBefore = (cidx, y) => { let l = null; for (const s of SUBS) if (s[1] === cidx && s[0] <= y && (!l || s[0] > l)) l = s[0]; return l; };
  for (const s of SUBS) if (s[1] >= 0 && (!firstSub[s[1]] || s[0] < firstSub[s[1]])) firstSub[s[1]] = s[0];
  const t2ci = {}, t2pk = {}; for (const s of SUBS) if (s[6]) { t2ci[s[6]] = s[1]; t2pk[s[6]] = s[3]; }
  // per-video rows of Trybe's fixed window, with revenue and orders under the model when Triple Whale has the ad
  const modelRows = rows => rows.map(r => { if (!TWA[r.t]) return r; const m = adM(r.t, (T.vids || {}).s, (T.vids || {}).e); return {...r, pv:Math.round(m.rev * 100), pu:m.o}; });
  const content = (x, y) => { const o = {n:0, approved:0, pending:0, revision_requested:0, rejected:0, ads:0, who:new Set(), first:0, ret:0, by:{}}; if (!x) return o;
    for (const s of SUBS) if (s[0] >= x && s[0] <= y) { o.n++; if (o[s[2]] != null) o[s[2]]++; o.ads += s[4]; o.who.add(s[1]); if (s[3]) o.by[s[3]] = (o.by[s[3]] || 0) + 1; }
    for (const c of o.who) { if (firstSub[c] >= x) o.first++; else o.ret++; } return o; };
  const joined = (x, y) => x ? CR.map((c, i) => [c, i]).filter(([c]) => c.on && c.j >= x && c.j <= y) : [];
  const C = pl(a, b), Pv = pl(ca, cb), N = content(a, b), Nv = content(ca, cb);
  const moneyEnd = b > last ? last : b, partial = b > last;
  const TW = twR(a, moneyEnd), TWp = ca ? twR(ca, cb) : twR(null);
  // ---------- helpers
  const dl = (c, p, inv) => { if (p == null || !isFinite(p) || p === 0 || c == null || !ca) return `<span class="muted">${ca ? 'nothing to compare' : ''}</span>`; const d = (c - p) / Math.abs(p), good = inv ? d < 0 : d > 0;
    return `<span class="${good ? 'up' : 'down'}">${d >= 0 ? '▲ +' : '▼ '}${(d * 100).toFixed(0)}%</span> <span class="muted">vs ${CL}</span>`; };
  const was = (txt) => ca ? `<div class="muted" style="font-size:11.5px;margin-top:2px">${txt}</div>` : '';
  const kp = (l, v, sub, cls = '', tip = '', big) => `<div class="card kpi${big ? ' ty-big' : ''}"${tip ? ` title="${esc(tip)}"` : ''}><div class="lbl">${l}</div><div class="val num ${cls}">${v}</div><div class="delta">${sub}</div></div>`;
  const grid = (html, min = 170) => `<div class="grid kpis" style="grid-template-columns:repeat(auto-fit,minmax(${min}px,1fr));gap:12px;margin-top:12px">${html}</div>`;
  const sec = (t, sub) => `<h2 class="sec" style="margin-top:26px">${t}</h2>${sub ? `<div class="muted" style="font-size:12.5px;margin:-6px 0 4px">${sub}</div>` : ''}`;
  const chart = (id, t, sub, hgt = 260) => `<div class="card chart-card"><div class="ch-top"><div><h3>${t}</h3>${sub ? `<div class="sub">${sub}</div>` : ''}</div></div><div class="chart-wrap" style="height:${hgt}px"><canvas id="${id}"></canvas></div></div>`;
  const span = nDays(a, b), g = S.tyg || (span <= 14 ? 'day' : span <= 120 ? 'week' : 'month');
  const KEYF = {day:d => d, week:d => monday(d), month:d => d.slice(0, 7)}[g];
  const bk = fillKeys(a, b, g), bEnd = kk => g === 'day' ? kk : g === 'week' ? addD(kk, 6) : mEndD(kk + '-01'), bStart = kk => g === 'month' ? kk + '-01' : kk;
  const bLab = kk => g === 'month' ? MON(kk) + ' ' + kk.slice(2, 4) : g === 'week' ? 'w/c ' + fmtD(kk) : fmtD(kk);
  const clipB = (kk) => [bStart(kk) < a ? a : bStart(kk), bEnd(kk) > b ? b : bEnd(kk)];

  h += rangeBar();
  if (partial || (T.failed || []).length) h += `<div class="muted" style="font-size:12px;margin:-12px 0 12px">${partial ? `Money (spend, revenue, commission) is closed by Trybe up to ${fmtD(last)} (UTC); videos and sign-ups are live.` : ''}${(T.failed || []).length ? ` Trybe did not answer for ${T.failed.length} day(s): ${T.failed.map(fmtD).join(', ')}.` : ''}</div>`;

  // ---------- verdict + the 6 main numbers
  const win = C.profit >= 0;
  h += `<div class="card ty-verdict ${win ? 'win' : 'loss'}"><div><div class="lbl">${fRange(a, moneyEnd < a ? a : moneyEnd)}</div>
      <div class="ty-v">${C.sp || C.e || C.smp.n ? (win ? 'Making money' : 'Losing money') : 'No money moved yet'}</div>
      <div class="muted" style="font-size:12.5px">${usd(C.pv)} revenue − ${usd(C.cogs + C.ship)} product, shipping and fees − ${usd(C.sp)} ads − ${usd(C.e)} commission − ${usd(C.smp.c)} free products</div></div>
    <div class="ty-vn num ${win ? 'up' : 'down'}">${C.profit >= 0 ? '+' : ''}${usd(C.profit)}${ca ? `<small>${usd(Pv.profit)} ${CL}</small>` : ''}</div></div>`;
  h += grid(
    kp('Videos created', int(N.n), dl(N.n, Nv.n) + was(`${int(Nv.n)} ${CL}`), '', 'Every submission sent in the dates, any review status', 1) +
    kp('Ad spend', usd(C.sp), dl(C.sp, Pv.sp, true) + was(`${usd(Pv.sp)} ${CL}`), '', 'Meta spend on ads that run Trybe videos', 1) +
    kp(`Revenue · ${MODELS[S.model]}`, usd(C.pv), dl(C.pv, Pv.pv) + was(`${usd(Pv.pv)} ${CL}`), 'gold', `Triple Whale ${MODELS[S.model]} revenue of the Trybe campaign (every Trybe ad). Meta itself reports ${usd(C.mpv)}.`, 1) +
    kp('Profit', usd(C.profit), dl(C.profit, Pv.profit) + was(`${usd(Pv.profit)} ${CL}`), win ? 'up' : 'down', 'Revenue − product cost − shipping and fees − ad spend − commission − free products', 1) +
    kp(`ROAS · ${MODELS[S.model]}`, x2(TW.r), dl(TW.r, TWp.r) + was(`${x2(TWp.r)} ${CL} · break-even ${x2(1 / Math.max(.01, 1 - COGS - (C.pu && C.pv ? C.ship / C.pv : 0)))}`), TW.r >= 2 ? 'up' : TW.r ? 'down' : '',
      `Triple Whale ${MODELS[S.model]} revenue ÷ spend of the Trybe campaign (${TW.n} ads, ${usd(TW.sp * 100)} spend in these dates). Follows the attribution model picked on the left. Meta's own ROAS: ${x2(C.sp ? C.mpv / C.sp : null)}.`, 1) +
    kp('Creator commission', usd(C.e), dl(C.e, Pv.e, true) + was(`${usd(Pv.e)} ${CL}`), '', 'Commission + retainers + bonuses Trybe books for the creators', 1), 140).replace('class="grid kpis"', 'class="grid kpis ty-six"');

  // ---------- tabs
  const TABS = [['profit','Profit'],['content','Videos'],['people','Creators: sign-ups & retention'],['board','Leaderboard'],['prod','Products'],['vids','Top videos'],['corr','Correlations']], tab = S.tyTab || 'profit';
  h += `<div class="htabs" style="margin-top:22px" id="tyTabs">${TABS.map(([v, l]) => `<button data-v="${v}" class="${tab === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const perTabs = `<div style="display:flex;gap:8px;align-items:center;margin-top:12px"><span class="muted" style="font-size:11px">Per</span><div class="tabs-mini" id="tyG">${[['day','Day'],['week','Week'],['month','Month']].map(([v, l]) => `<button data-v="${v}" class="${g === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
  const after = [];
  const opt = (stack, isMoney) => ({responsive:true, maintainAspectRatio:false, interaction:{mode:'index', intersect:false},
    plugins:{legend:{labels:{color:'#cfcfcf', boxWidth:10}}, tooltip:{callbacks:isMoney ? {label:c => c.dataset.label + ': ' + (c.raw < 0 ? '-$' : '$') + Math.abs(Math.round(c.raw)).toLocaleString('en-US')} : {}}},
    scales:{x:{stacked:stack, ticks:{color:'#9a9a9a', maxRotation:0, autoSkip:true}, grid:{display:false}}, y:{stacked:stack, ticks:{color:'#9a9a9a', callback:v => isMoney ? (v < 0 ? '-$' : '$') + (Math.abs(v) >= 1000 ? (Math.abs(v) / 1000).toFixed(Math.abs(v) >= 1e4 || v % 1000 === 0 ? 0 : 1) + 'k' : Math.abs(v)) : v}, grid:{color:'#ffffff12'}}}});
  const mk = (id, cfg) => after.push(() => { const el = $('#' + id); if (el) charts[id] = new Chart(el, cfg); });
  // ---------- pictures: creator photo (TikTok, else initials), video = poster frame from Trybe + the ad's MP4 from Triple Whale when it ran on Meta
  const TYV = {}; D.ads.forEach(ad => { const m = /trybe=?([0-9a-f]{8})/i.exec(ad.n); if (m && (ad.v || ad.th) && !TYV[m[1]]) TYV[m[1]] = {v:ad.v, th:ad.th}; });
  const TH = T.th || {};
  const avatar = (ci, sz = 34) => { const c = CR[ci] || {}, ini = (c.n || '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
    return c.av ? `<img class="ty-av" src="${c.av}" alt="" style="width:${sz}px;height:${sz}px">` : `<span class="ty-av ini" style="width:${sz}px;height:${sz}px">${esc(ini)}</span>`; };
  const who = (ci, extra = '') => { const c = CR[ci] || {}; return `<span class="ty-who">${avatar(ci)}<span><b>${esc(c.n || '')}</b>${c.tt ? `<small class="muted">@${esc(c.tt)}</small>` : c.ig ? `<small class="muted">@${esc(c.ig)}</small>` : ''}${extra}</span></span>`; };
  const TVS = new Set(T.tv || []);
  const vid = (t, w = 54) => { if (!t) return ''; const m = TYV[t] || {}, poster = TH[t] || m.th, sealed = TVS.has(t) && !m.v, ok = m.v || sealed; if (!poster && !ok) return `<span class="muted">${esc(t)}</span>`;
    return `<span class="ty-vid${ok ? ' play' : ''}" data-src="${m.v ? esc(m.v) : ''}" data-tv="${sealed ? 1 : ''}" data-poster="${esc(poster || '')}" data-t="${esc(t)}" style="width:${w}px;height:${Math.round(w * 16 / 9)}px">
      ${poster ? `<img src="${esc(poster)}" loading="lazy" alt="">` : ''}${ok ? '<video muted loop playsinline preload="none"></video><i>▶</i>' : ''}</span>`; };
  // sealed copies (pipeline/trybe_videos.py): fetched and decrypted in the browser with the key from the owner layer
  const vsrc = async el => { if (el.dataset.src) return el.dataset.src; if (!el.dataset.tv || !T.vk) return null; const t = el.dataset.t;
    if (!TYBLOB[t]) TYBLOB[t] = (async () => { const b = new Uint8Array(await (await fetch(`data/tv/${t}.bin`)).arrayBuffer());
      const kk = await crypto.subtle.importKey('raw', Uint8Array.from(atob(T.vk), c => c.charCodeAt(0)), 'AES-GCM', false, ['decrypt']);
      return URL.createObjectURL(new Blob([await crypto.subtle.decrypt({name:'AES-GCM', iv:b.slice(0, 12)}, kk, b.slice(12))], {type:'video/mp4'})); })();
    return TYBLOB[t]; };
  after.push(() => {
    document.querySelectorAll('.ty-vid').forEach(el => {
      const v = el.querySelector('video');
      if (v) { el.onmouseenter = async () => { el._in = 1; if (!v.src) { const u = await vsrc(el).catch(() => null); if (!u) return; v.src = u; } if (el._in) v.play().then(() => el.classList.add('on')).catch(() => {}); };
        el.onmouseleave = () => { el._in = 0; v.pause(); el.classList.remove('on'); }; }
      el.onclick = async () => { const src = await vsrc(el).catch(() => null); let bx = $('#tyBox'); if (!bx) { bx = document.createElement('div'); bx.id = 'tyBox'; document.body.appendChild(bx); bx.onclick = e => { if (e.target === bx) { bx.innerHTML = ''; bx.classList.remove('open'); } }; }
        bx.innerHTML = `<div class="ty-box-in">${src ? `<video src="${src}" poster="${el.dataset.poster}" controls autoplay playsinline></video>` : `<img src="${el.dataset.poster}" alt=""><div class="muted" style="margin-top:6px;font-size:12px;max-width:340px">No copy of this video is in the hub yet, only its first frame. It gets added with the next Trybe video pull.</div>`}
          <div class="ty-box-cap">Trybe ID ${esc(el.dataset.t)} <button class="btn ghost sm" id="tyBoxX">Close</button></div></div>`;
        bx.classList.add('open'); $('#tyBoxX').onclick = () => { bx.innerHTML = ''; bx.classList.remove('open'); }; };
    });
  });
  // each creator's best video (most spend in Trybe's video window), else their latest one
  const bestVid = {}; for (const r of (T.vids || {}).rows || []) if (r.ci >= 0 && (!bestVid[r.ci] || r.sp > bestVid[r.ci].sp)) bestVid[r.ci] = {t:r.t, sp:r.sp};
  for (const s of SUBS) if (s[1] >= 0 && !bestVid[s[1]] && s[6]) bestVid[s[1]] = {t:s[6], sp:-1, at:s[0]};

  if (tab === 'profit') {
    const BP = bk.map(kk => pl(...clipB(kk)));
    h += perTabs + `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:12px;margin-top:10px">
      ${chart('tyP1', `Profit per ${g}`, 'Green = made money, red = lost money')}
      ${chart('tyP2', 'Where the money goes', 'Revenue against every cost')}</div>`;
    mk('tyP1', {type:'bar', data:{labels:bk.map(bLab), datasets:[{label:'Profit', data:BP.map(x => x.profit / 100), backgroundColor:BP.map(x => x.profit >= 0 ? '#52b788' : '#e0605a'), borderRadius:4}]}, options:{...opt(false, true), plugins:{...opt(false, true).plugins, legend:{display:false}}}});
    mk('tyP2', {type:'bar', data:{labels:bk.map(bLab), datasets:[
      {label:'Revenue', data:BP.map(x => x.pv / 100), backgroundColor:'#52b788', borderRadius:3, stack:'in'},
      {label:'Ad spend', data:BP.map(x => x.sp / 100), backgroundColor:'#e0605a', borderRadius:3, stack:'out'},
      {label:'Product, shipping, fees', data:BP.map(x => (x.cogs + x.ship) / 100), backgroundColor:'#8a7a5c', borderRadius:3, stack:'out'},
      {label:'Commission', data:BP.map(x => x.e / 100), backgroundColor:'#d9a441', borderRadius:3, stack:'out'},
      {label:'Free products', data:BP.map(x => x.smp.c / 100), backgroundColor:'#6c8ebf', borderRadius:3, stack:'out'}]}, options:opt(true, true)});
    const row = (l, c, p, cls = '', note = '') => `<tr class="${cls}"><td class="l">${l}${note ? ` <span class="muted" style="font-size:11.5px">${note}</span>` : ''}</td><td>${usd(c)}</td>${ca ? `<td class="muted">${usd(p)}</td>` : ''}</tr>`;
    const byS = s => Object.entries(s.by).map(([k, n]) => `${n} ${TY_P[k] || k}`).join(' · ');
    h += sec('The money, line by line', `${fRange(a, moneyEnd < a ? a : moneyEnd)}${ca ? ` against ${fRange(ca, cb)}` : ''}`) + `<div class="tbl-wrap"><table class="ty-pl"><thead><tr><th class="l"></th><th>This period</th>${ca ? `<th>${esc(cmpName())}</th>` : ''}</tr></thead><tbody>
      ${row(`Revenue (${MODELS[S.model]})`, C.pv, Pv.pv, '', C.tw ? `Triple Whale ${MODELS[S.model]} on the Trybe campaign · ${int(C.pu)} orders · Meta reports ${usd(C.mpv)}` : `no Triple Whale data for these days, Meta's number`)}
      ${row('− Product cost', -C.cogs, -Pv.cogs, '', `${pct(COGS, 0)} of revenue (US COGS, last 90 days)`)}
      ${row('− Shipping and fees', -C.ship, -Pv.ship, '', `$${(FUL / 100).toFixed(2)} per order (handling + payment fees, US last 365 days)`)}
      ${row('− Ad spend', -C.sp, -Pv.sp)}
      ${row('− Creator commission', -C.e, -Pv.e, '', C.g ? `${pct(C.e / C.g, 1)} of Trybe GMV` : '')}
      ${row('− Free products sent', -C.smp.c, -Pv.smp.c, '', C.smp.n ? `${C.smp.n}: ${byS(C.smp)}` : 'none in these dates')}
      ${row('= Profit', C.profit, Pv.profit, 'tot')}</tbody></table></div>`;
    h += grid(
      kp('Trybe GMV', usd(C.g), `${int(C.cv)} orders · ${dl(C.g, Pv.g)}`, '', 'Sales Trybe attributes to the creators (links + ads). It overlaps with the Meta revenue, so it is never added to it.') +
      kp('Cost per purchase', C.pu ? usd(C.sp / C.pu, 0) : '–', dl(C.pu ? C.sp / C.pu : null, Pv.pu ? Pv.sp / Pv.pu : null, true)) +
      kp('Videos live in ads', C.nd ? (C.asd / C.nd).toFixed(0) : '–', '<span class="muted">average per day</span>') +
      kp('Free products sent', int(C.smp.n), `<span class="muted">${usd(C.smp.c)}${C.smp.guess ? ` · ${C.smp.guess} with no video yet counted as LOKI` : ''}</span>`), 170);
  }

  if (tab === 'content') {
    const BC = bk.map(kk => content(...clipB(kk)));
    const apr = N.approved + N.rejected + N.revision_requested ? N.approved / (N.approved + N.rejected + N.revision_requested) : null, aprP = Nv.approved + Nv.rejected + Nv.revision_requested ? Nv.approved / (Nv.approved + Nv.rejected + Nv.revision_requested) : null;
    h += grid(
      kp('Videos created', int(N.n), dl(N.n, Nv.n)) +
      kp('Approved', int(N.approved), `${int(N.pending)} waiting for review · ${int(N.revision_requested)} sent back · ${int(N.rejected)} rejected`) +
      kp('Approval rate', apr == null ? '–' : pct(apr, 0), dl(apr, aprP), '', 'Approved ÷ every video already reviewed') +
      kp('Already used in ads', N.n ? pct(N.ads / N.n, 0) : '–', `<span class="muted">${int(N.ads)} of the ${int(N.n)} videos</span>`) +
      kp('Creators who sent videos', int(N.who.size), dl(N.who.size, Nv.who.size)) +
      kp('Videos per creator', N.who.size ? (N.n / N.who.size).toFixed(1) : '–', dl(N.who.size ? N.n / N.who.size : null, Nv.who.size ? Nv.n / Nv.who.size : null)), 170);
    h += `<div class="muted" style="font-size:12.5px;margin-top:10px">By product: ${Object.entries(N.by).sort((x, y) => y[1] - x[1]).map(([k, n]) => `<b>${TY_P[k] || k}</b> ${n}`).join(' · ') || 'none'}</div>`;
    h += perTabs + `<div style="margin-top:10px">${chart('tyC1', `Videos per ${g}`, 'By review status')}</div>`;
    mk('tyC1', {type:'bar', data:{labels:bk.map(bLab), datasets:[
      {label:'Approved', data:BC.map(x => x.approved), backgroundColor:'#52b788', borderRadius:3},
      {label:'Waiting', data:BC.map(x => x.pending), backgroundColor:'#6c8ebf', borderRadius:3},
      {label:'Sent back', data:BC.map(x => x.revision_requested), backgroundColor:'#d9a441', borderRadius:3},
      {label:'Rejected', data:BC.map(x => x.rejected), backgroundColor:'#e0605a', borderRadius:3}]}, options:opt(true)});
  }

  if (tab === 'people') {
    const J = joined(a, b), Jv = joined(ca, cb);
    const conv = arr => { const w = arr.filter(([, i]) => firstSub[i]); const dd = w.map(([c, i]) => nDays(c.j, firstSub[i]) - 1).filter(x => x >= 0).sort((x, y) => x - y);
      return {n:arr.length, made:w.length, smp:arr.filter(([c]) => c.sa).length, med:dd.length ? dd[Math.floor(dd.length / 2)] : null}; };
    const cj = conv(J), cjv = conv(Jv);
    const quiet = y => { if (!y) return 0; const lim = addD(y, -30); let n = 0; for (const i in firstSub) { if (firstSub[i] > y) continue; const l = lastSubBefore(+i, y); if (l && l < lim) n++; } return n; };
    const roster = y => y ? CR.filter(c => c.on && c.j && c.j <= y).length : 0;
    const earners = (x, y) => { const s = new Set(); if (!x) return s; for (const d in T.cday) if (d >= x && d <= y) for (const r of T.cday[d]) if (r[1] > 0) s.add(r[0]); return s; };
    const er = earners(a, b), erv = earners(ca, cb);
    const owe = CR.filter(c => c.on && c.so > 0).length;
    h += sec('Getting new creators', 'People who joined the roster in these dates (only creators still on the roster are counted)') + grid(
      kp('New sign-ups', int(cj.n), dl(cj.n, cjv.n)) +
      kp('Free products sent', int(C.smp.n), `<span class="muted">${usd(C.smp.c)} · ${Object.entries(C.smp.by).map(([k, n]) => `${n} ${TY_P[k] || k}`).join(' · ') || 'none'}</span>`) +
      kp('Sign-ups who sent a video', cj.n ? pct(cj.made / cj.n, 0) : '–', `<span class="muted">${int(cj.made)} of ${int(cj.n)} so far${J.filter(([c]) => c.ob === 'not_yet_due').length ? ` · ${J.filter(([c]) => c.ob === 'not_yet_due').length} still before their video deadline` : ''}</span>` + (cjv.n ? ` · ${dl(cj.made / cj.n, cjv.made / cjv.n)}` : ''), '', 'Of the people who joined in these dates, how many have sent at least one video by today') +
      kp('Days to first video', cj.med == null ? '–' : cj.med, `<span class="muted">median, sign-up to first video${cj.made < 5 ? ` (only ${cj.made} of these sign-ups so far)` : ''}</span>`) +
      kp('First-time submitters', int(N.first), dl(N.first, Nv.first), '', 'Creators whose very first video was sent in these dates') +
      kp('Owe a video now', int(owe), '<span class="muted">got a free product, video overdue</span>', owe ? 'down' : ''), 170);
    h += sec('Keeping them', 'Creators who keep sending videos and earning') + grid(
      kp('Active creators', int(N.who.size), dl(N.who.size, Nv.who.size), '', 'Sent at least one video in these dates') +
      kp('Came back', int(N.ret), dl(N.ret, Nv.ret), '', 'Sent a video in these dates and had already sent one before') +
      kp('Earning commission', int(er.size), dl(er.size, erv.size), '', 'Creators Trybe paid anything to in these dates') +
      kp('Gone quiet', int(quiet(b)), `<span class="muted">sent videos before, nothing in the 30 days to ${fmtD(b)}</span>`, '', '') +
      kp('Roster', int(roster(b)), `<span class="muted">creators on the roster on ${fmtD(b)}</span>`), 170);
    const BJ = bk.map(kk => { const [x, y] = clipB(kk), c = content(x, y); return {j:joined(x, y).length, f:c.first, r:c.ret}; });
    h += perTabs + `<div style="margin-top:10px">${chart('tyJ1', `Sign-ups and active creators per ${g}`, 'Bars: creators sending videos (new vs coming back); line: sign-ups')}</div>`;
    mk('tyJ1', {type:'bar', data:{labels:bk.map(bLab), datasets:[
      {type:'line', label:'Sign-ups', data:BJ.map(x => x.j), borderColor:'#c7b48b', backgroundColor:'#c7b48b', borderWidth:2, pointRadius:2, tension:.25},
      {label:'First video', data:BJ.map(x => x.f), backgroundColor:'#6c8ebf', borderRadius:3, stack:'a'},
      {label:'Came back', data:BJ.map(x => x.r), backgroundColor:'#52b788', borderRadius:3, stack:'a'}]}, options:opt(true)});
  }

  if (tab === 'board') {
    const by = {}; const add = i => by[i] || (by[i] = {e:0, g:0, sp:0, pu:0, pv:0, v:0, smp:0});
    for (const d in T.cday) if (d >= a && d <= b) for (const r of T.cday[d]) { const x = add(r[0]); x.e += r[1]; x.g += r[3]; x.sp += r[7]; x.pu += r[8]; x.pv += r[9]; }
    if (HASTW) { for (const i in by) { by[i].pv = 0; by[i].pu = 0; }
      for (const t in TWA) { const ci = t2ci[t]; if (ci == null || ci < 0) continue; const m = adM(t, a, b > last ? last : b); if (!m.rev && !m.o) continue; const x = add(ci); x.pv += Math.round(m.rev * 100); x.pu += m.o; } }
    for (const s of SUBS) if (s[0] >= a && s[0] <= b && s[1] >= 0) add(s[1]).v++;
    for (const s of T.samples || []) if (s[0] >= a && s[0] <= b) add(s[1]).smp += COST[s[2]] || 0;
    const rows = Object.entries(by).map(([i, x]) => ({ci:+i, c:CR[i] || {}, ...x, pr:x.pv - Math.round(x.pv * COGS) - x.pu * FUL - x.sp - x.e - x.smp}))
      .sort((p, q) => (S.tySort === 'profit' ? q.pr - p.pr : 0) || q.sp - p.sp || q.v - p.v || q.e - p.e);
    const list = S.tyAll ? rows : rows.slice(0, 25);
    h += `<div style="display:flex;gap:8px;align-items:center;margin-top:12px"><span class="muted" style="font-size:11px">Sort by</span><div class="tabs-mini" id="tySort">${[['spend','Ad spend'],['profit','Profit']].map(([v, l]) => `<button data-v="${v}" class="${(S.tySort || 'spend') === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <span class="muted" style="font-size:12px">${rows.length} creators with videos, sales or a free product in these dates</span></div>
      <div class="tbl-wrap" style="margin-top:10px"><table><thead><tr><th class="l">Creator</th><th>Best video</th><th>Joined</th><th>Videos</th><th>Ad spend</th><th>Revenue</th><th>ROAS</th><th>Trybe GMV</th><th>Commission</th><th>Free product</th><th>Profit</th></tr></thead><tbody>
      ${list.map(x => { const rr = x.sp ? x.pv / x.sp : null; return `<tr><td class="l">${who(x.ci, x.c.so ? ' <span class="pill bad" title="Owes a video for a free product">owes video</span>' : '')}</td><td>${bestVid[x.ci] ? vid(bestVid[x.ci].t, 40) : ''}</td><td>${x.c.j ? fmtD(x.c.j) : ''}</td><td>${int(x.v)}</td><td>${usd(x.sp)}</td><td>${usd(x.pv)}</td>
        <td class="${rr >= 2 ? 'up' : rr ? 'down' : ''}">${x2(rr)}</td><td>${usd(x.g)}</td><td>${usd(x.e)}</td><td>${x.smp ? usd(x.smp) : ''}</td><td class="${x.pr >= 0 ? 'up' : 'down'}">${usd(x.pr)}</td></tr>`; }).join('')}</tbody></table></div>
      ${rows.length > 25 ? `<button class="btn ghost sm" id="tyAll" style="margin-top:10px">${S.tyAll ? 'Show top 25' : 'Show all ' + rows.length}</button>` : ''}`;
  }

  if (tab === 'prod') {
    // one column per product (Andy 2026-11-18): videos, spend, revenue (model), profit... Spend, revenue and orders per ad from
    // Triple Whale (product read from the ad name), videos and free products from Trybe, commission split per creator by where
    // their ad spend went (or by what their videos show when they had no spend).
    const PK = ['loki', 'feather', 'rolling'], PC = {loki:'#c7b48b', feather:'#6c8ebf', rolling:'#52b788'};
    const prodStats = (x, y) => { const me = y > last ? last : y, o = {}; for (const p of PK) o[p] = {v:0, ap:0, ads:0, sp:0, rev:0, or:0, e:0, smp:0, ns:0, who:new Set()};
      if (!x) return o;
      for (const s of SUBS) if (s[0] >= x && s[0] <= y && o[s[3]]) { const q = o[s[3]]; q.v++; q.ap += s[2] === 'approved'; q.ads += s[4]; q.who.add(s[1]); }
      const csp = {}; // creator -> product -> TW spend
      for (const t in TWA) { const pk = TWA[t].pk || t2pk[t]; if (!o[pk]) continue; const m = adM(t, x, me); if (!m.sp && !m.rev) continue;
        o[pk].sp += m.sp; o[pk].rev += m.rev; o[pk].or += m.o; const ci = t2ci[t]; if (ci != null && ci >= 0) { const c = csp[ci] || (csp[ci] = {}); c[pk] = (c[pk] || 0) + m.sp; } }
      const mix = {}; for (const s of SUBS) if (s[1] >= 0 && o[s[3]]) { const c = mix[s[1]] || (mix[s[1]] = {}); c[s[3]] = (c[s[3]] || 0) + 1; }
      for (const d in T.cday) if (d >= x && d <= me) for (const r of T.cday[d]) { if (!r[1]) continue; const w = csp[r[0]] || mix[r[0]] || {loki:1}, tot = Object.values(w).reduce((p, q) => p + q, 0) || 1;
        for (const p in w) if (o[p]) o[p].e += r[1] * w[p] / tot; }
      for (const s of T.samples || []) if (s[0] >= x && s[0] <= y && o[s[2]]) { o[s[2]].smp += COST[s[2]] || 0; o[s[2]].ns++; }
      for (const p of PK) { const q = o[p]; q.rev100 = Math.round(q.rev * 100); q.sp100 = Math.round(q.sp * 100); q.cogs = Math.round(q.rev100 * COGS); q.fees = Math.round(q.or * FUL);
        q.pr = q.rev100 - q.cogs - q.fees - q.sp100 - Math.round(q.e) - q.smp; q.roas = q.sp ? q.rev / q.sp : null; q.who = q.who.size; }
      return o; };
    const PS = prodStats(a, b), PV = prodStats(ca, cb), act = PK.filter(p => PS[p].v || PS[p].sp || PS[p].ns || PV[p].sp);
    const tot = k => act.reduce((x, p) => x + (PS[p][k] || 0), 0), totV = k => act.reduce((x, p) => x + (PV[p][k] || 0), 0);
    // headline cards: one per product
    h += `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-top:12px">${act.map(p => { const q = PS[p], v = PV[p];
      return `<div class="card ty-prod" style="border-top:3px solid ${PC[p]}"><div class="ty-prod-h"><b>${TY_P[p]}</b><span class="num ${q.pr >= 0 ? 'up' : 'down'}">${q.pr >= 0 ? '+' : ''}${usd(q.pr)}</span></div>
        <div class="muted" style="font-size:11.5px;margin:-2px 0 8px">profit · ${ca ? `${usd(v.pr)} ${CL}` : ''}</div>
        <div class="ty-prod-g"><div><small>Videos made</small><b>${int(q.v)}</b>${dl(q.v, v.v)}</div><div><small>Ad spend</small><b>${usd(q.sp100)}</b>${dl(q.sp, v.sp, true)}</div>
          <div><small>Revenue · ${MODELS[S.model]}</small><b>${usd(q.rev100)}</b>${dl(q.rev, v.rev)}</div><div><small>ROAS</small><b class="${q.roas >= 2 ? 'up' : q.roas ? 'down' : ''}">${x2(q.roas)}</b>${dl(q.roas, v.roas)}</div>
          <div><small>Commission</small><b>${usd(q.e)}</b></div><div><small>Free products</small><b>${int(q.ns)} · ${usd(q.smp)}</b></div></div></div>`; }).join('')}</div>`;
    // line by line, products side by side
    const line = (l, f, cls, note) => `<tr class="${cls || ''}"><td class="l">${l}${note ? ` <span class="muted" style="font-size:11.5px">${note}</span>` : ''}</td>${act.map(p => `<td>${f(PS[p])}</td>`).join('')}<td><b>${f(Object.fromEntries(['v','ap','ads','who','sp100','rev100','or','cogs','fees','e','smp','ns','pr'].map(k => [k, tot(k)])))}</b></td></tr>`;
    h += sec('Product by product', `${fRange(a, b > last ? last : b)} · revenue and orders: Triple Whale ${MODELS[S.model]}`) + `<div class="tbl-wrap"><table class="ty-pl"><thead><tr><th class="l"></th>${act.map(p => `<th>${TY_P[p]}</th>`).join('')}<th>All products</th></tr></thead><tbody>
      ${line('Videos made', q => int(q.v))}${line('Approved', q => int(q.ap))}${line('Used in ads', q => int(q.ads))}${line('Creators who made them', q => int(q.who))}
      ${line('Profit per video', q => q.v ? usd(q.pr / q.v) : '–', '', 'profit ÷ videos made in these dates')}
      ${line('Revenue', q => usd(q.rev100))}${line('− Product cost', q => usd(-q.cogs))}${line('− Shipping and fees', q => usd(-q.fees), '', `${int(tot('or'))} orders`)}
      ${line('− Ad spend', q => usd(-q.sp100))}${line('− Creator commission', q => usd(-q.e))}${line('− Free products sent', q => `${usd(-q.smp)}${q.ns ? ` <span class="muted">(${q.ns})</span>` : ''}`)}
      ${line('= Profit', q => `<span class="${q.pr >= 0 ? 'up' : 'down'}">${usd(q.pr)}</span>`, 'tot')}
      ${line('ROAS', q => x2(q.sp100 ? q.rev100 / q.sp100 : null))}${line('Cost per purchase', q => q.or ? usd(q.sp100 / q.or) : '–')}</tbody></table></div>`;
    // over time
    const BPk = bk.map(kk => prodStats(...clipB(kk)));
    h += perTabs + `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:12px;margin-top:10px">
      ${chart('tyPr1', `Profit per ${g}, by product`, 'Above zero = made money')}${chart('tyPr2', `Ad spend per ${g}, by product`, '')}${chart('tyPr3', `Videos made per ${g}, by product`, '')}${chart('tyPr4', `ROAS per ${g}, by product`, `Triple Whale ${MODELS[S.model]}`)}</div>`;
    const dsP = (f, stack) => act.map(p => ({label:TY_P[p], data:BPk.map(o => f(o[p])), backgroundColor:PC[p], borderColor:PC[p], borderRadius:3, ...(stack ? {stack:'s'} : {})}));
    mk('tyPr1', {type:'bar', data:{labels:bk.map(bLab), datasets:dsP(q => q.pr / 100)}, options:opt(false, true)});
    mk('tyPr2', {type:'bar', data:{labels:bk.map(bLab), datasets:dsP(q => q.sp, true)}, options:opt(true, true)});
    mk('tyPr3', {type:'bar', data:{labels:bk.map(bLab), datasets:dsP(q => q.v, true)}, options:opt(true)});
    mk('tyPr4', {type:'line', data:{labels:bk.map(bLab), datasets:act.map(p => ({label:TY_P[p], data:BPk.map(o => o[p].roas), borderColor:PC[p], backgroundColor:PC[p], borderWidth:2, pointRadius:2, tension:.25, spanGaps:true}))}, options:opt(false)});
    h += `<div class="muted" style="font-size:12px;margin-top:10px">Product of an ad = the product in its Meta ad name (every Trybe ad set is LOKI or Feather). Commission per product = each creator's commission split by where their ad spend went in these dates. Total spend here is Triple Whale's (${usd(tot('sp100'))}); the top of the page uses Trybe's own (${usd(C.sp)}).</div>`;
  }

  if (tab === 'vids') {
    const SP = T.vids || {}, SR = modelRows(SP.rows || []);
    h += `<div class="muted" style="font-size:12.5px;margin-top:12px">Trybe gives video results for one fixed window: ${SP.s ? `${fRange(SP.s, SP.e)}` : 'not pulled'} (the date bar does not change this table). Revenue = Triple Whale ${MODELS[S.model]} on each video's ads. Profit per video = revenue − product, shipping, fees − spend − commission.</div>`;
    if (SR.length) h += `<div class="tbl-wrap" style="margin-top:10px"><table><thead><tr><th class="l">Video</th><th class="l">Creator</th><th class="l">Product</th><th>Spend</th><th>Revenue</th><th>ROAS</th><th>Purchases</th><th>Commission</th><th>Profit</th><th>Thumbstop</th><th class="l">Hook · style</th><th>In ads</th></tr></thead><tbody>
      ${SR.slice(0, S.tySubAll ? 300 : 25).map(r => { const rr = r.sp ? r.pv / r.sp : null, tg = r.tg || {}, pr = r.pv - Math.round(r.pv * COGS) - (r.pu || 0) * FUL - r.sp - (r.ce || 0);
        return `<tr><td class="l"><span class="ty-who">${vid(r.t, 54)}<small class="muted">${esc(r.t || '')}</small></span></td><td class="l">${r.ci >= 0 ? who(r.ci) : esc(r.c || '')}</td><td class="l">${TY_P[r.pk] || ''}</td><td>${usd(r.sp)}</td><td>${usd(r.pv)}</td><td class="${rr >= 2 ? 'up' : rr ? 'down' : ''}">${x2(rr)}</td><td>${int(r.pu)}</td><td>${usd(r.ce)}</td><td class="${pr >= 0 ? 'up' : 'down'}">${usd(pr)}</td>
        <td>${r.ts != null ? pct(r.ts > 1 ? r.ts / 100 : r.ts, 0) : '–'}</td><td class="l muted">${esc([tg.h, tg.s].filter(Boolean).join(' · ').replace(/_/g, ' '))}</td><td class="muted">${r.fd ? fmtD(r.fd) + ' – ' + fmtD(r.ld) : ''}</td></tr>`; }).join('')}</tbody></table></div>
      ${SR.length > 25 ? `<button class="btn ghost sm" id="tySubAll" style="margin-top:10px">${S.tySubAll ? 'Show top 25' : 'Show all ' + SR.length}</button>` : ''}`;
  }

  if (tab === 'corr') {
    // correlation explorer (Andy 2026-11-18): pick what to group by and what to measure, or put two numbers against each other
    const SP = T.vids || {}, R0 = modelRows(SP.rows || []).filter(r => r.sp > 0 || r.pv > 0);
    const prog = r => (r.prog || 'No program').replace(/NorthernKnife |Northernknife /g, '').replace('[PAUSED] ', 'Paused ');
    const tidy = v => v ? String(v).replace(/_/g, ' ') : 'Not tagged';
    const DIMS = [['pk','Product', r => [TY_P[r.pk] || 'Not tagged']], ['h','Hook', r => [tidy((r.tg || {}).h)]], ['s','Style', r => [tidy((r.tg || {}).s)]],
      ['p','Pacing', r => [tidy((r.tg || {}).p)]], ['a','Audio', r => [tidy((r.tg || {}).a)]], ['c','Call to action', r => [tidy((r.tg || {}).c)]], ['f','Funnel', r => [tidy((r.tg || {}).f)]],
      ['ang','Angle', r => (r.ang && r.ang.length ? r.ang : ['Not tagged'])], ['cr','Creator', r => [(CR[r.ci] || {}).n || r.c || '?']], ['prog','Program', r => [prog(r)]],
      ['lang','Language', r => [r.lang ? r.lang.toUpperCase() : 'No transcript']], ['mo','Month made', r => [r.at ? MON(r.at.slice(0, 7)) + ' ' + r.at.slice(2, 4) : '?']]];
    const prof = r => r.pv - Math.round(r.pv * COGS) - (r.pu || 0) * FUL - r.sp - (r.ce || 0);
    // per group sums, ratios from the sums (never an average of ratios)
    const sum = rows => { const o = {n:rows.length, sp:0, pv:0, pu:0, g:0, ce:0, im:0, lc:0, tsw:0, aww:0, pr:0};
      for (const r of rows) { o.sp += r.sp || 0; o.pv += r.pv || 0; o.pu += r.pu || 0; o.g += r.g || 0; o.ce += r.ce || 0; o.im += r.im || 0; o.lc += r.lc || 0; o.tsw += (r.ts || 0) * (r.im || 0); o.aww += (r.aw || 0) * (r.im || 0); o.pr += prof(r); } return o; };
    const MEAS = [['pr','Profit', o => o.pr / 100, '$', 1], ['pv','Revenue', o => o.pv / 100, '$', 1], ['sp','Ad spend', o => o.sp / 100, '$', 1], ['roas','ROAS', o => o.sp ? o.pv / o.sp : null, 'x'],
      ['ppv','Profit per video', o => o.n ? o.pr / o.n / 100 : null, '$'], ['rpv','Revenue per video', o => o.n ? o.pv / o.n / 100 : null, '$'], ['pu','Purchases', o => o.pu, '', 1],
      ['cpp','Cost per purchase', o => o.pu ? o.sp / o.pu / 100 : null, '$'], ['g','Trybe GMV', o => o.g / 100, '$', 1], ['ce','Commission', o => o.ce / 100, '$', 1],
      ['ts','Thumbstop', o => o.im ? o.tsw / o.im : null, '%'], ['aw','Avg % watched', o => o.im ? o.aww / o.im : null, '%'], ['ctr','Link CTR', o => o.im ? o.lc / o.im * 100 : null, '%'],
      ['cpm','CPM', o => o.im ? o.sp / o.im * 10 : null, '$'], ['n','Videos', o => o.n, '', 1]];
    const NUM = MEAS.filter(m => !['ppv','rpv','n'].includes(m[0]));
    const fmtM = (m, v) => v == null || !isFinite(v) ? '–' : m[3] === '$' ? (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', {maximumFractionDigits:Math.abs(v) < 100 ? 2 : 0}) : m[3] === 'x' ? v.toFixed(2) : m[3] === '%' ? v.toFixed(1) + '%' : Math.round(v).toLocaleString('en-US');
    const Q = S.tyq || (S.tyq = {mode:'bar', x:'pk', y:'pr', split:'', sx:'ts', sy:'roas', col:'pk', min:0});
    const rows = R0.filter(r => r.sp >= Q.min * 100), dim = id => DIMS.find(d => d[0] === id), mea = id => MEAS.find(m => m[0] === id);
    const sel = (id, cur, opts, lab) => `<label class="ty-sel"><span>${lab}</span><select id="${id}">${opts.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
    const PAL = ['#c7b48b', '#52b788', '#6c8ebf', '#e0605a', '#d9a441', '#8f74d6', '#4fa37a', '#e08a3c', '#7a7a84'];
    h += `<div class="card ty-q" style="margin-top:12px;padding:12px 14px">
      <div class="tabs-mini" id="tyQm">${[['bar','Compare groups'],['sc','Two numbers (scatter)']].map(([v, l]) => `<button data-v="${v}" class="${Q.mode === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${Q.mode === 'bar' ? sel('tyQx', Q.x, DIMS.map(d => [d[0], d[1]]), 'Group by') + sel('tyQy', Q.y, MEAS.map(m => [m[0], m[1]]), 'Measure') + sel('tyQs', Q.split, [['', 'Nothing'], ...DIMS.filter(d => d[0] !== Q.x).map(d => [d[0], d[1]])], 'Split by')
        : sel('tyQsx', Q.sx, NUM.map(m => [m[0], m[1]]), 'Across') + sel('tyQsy', Q.sy, NUM.map(m => [m[0], m[1]]), 'Up') + sel('tyQc', Q.col, DIMS.filter(d => d[0] !== 'cr').map(d => [d[0], d[1]]), 'Colour by')}
      ${sel('tyQmin', String(Q.min), [['0','Every video'],['50','Videos with $50+ spend'],['200','$200+ spend'],['500','$500+ spend']], 'Videos')}
      <span class="muted" style="font-size:12px">${rows.length} videos · Trybe ad numbers ${SP.s ? fRange(SP.s, SP.e) : ''} (the date bar does not change this)</span></div>`;
    if (Q.mode === 'bar') {
      const D1 = dim(Q.x), M = mea(Q.y), D2 = Q.split ? dim(Q.split) : null;
      const G = new Map(); for (const r of rows) for (const k1 of D1[2](r)) { const x = G.get(k1) || []; x.push(r); G.set(k1, x); }
      const groups = [...G.entries()].map(([k1, rs]) => ({k:k1, rs, o:sum(rs)})).map(g => ({...g, v:M[2](g.o)})).sort((p, q) => (q.v ?? -1e18) - (p.v ?? -1e18)).slice(0, 25);
      const lab = groups.map(g => g.k);
      let ds;
      if (D2) { const tot = new Map(); for (const r of rows) for (const k2 of D2[2](r)) tot.set(k2, (tot.get(k2) || 0) + (r.sp || 0));
        const top = [...tot.entries()].sort((p, q) => q[1] - p[1]).slice(0, 8).map(x => x[0]);
        const keys = [...top, ...(tot.size > 8 ? ['Other'] : [])];
        ds = keys.map((k2, i) => ({label:k2, backgroundColor:PAL[i % PAL.length], borderRadius:3,
          data:groups.map(g => { const rs = g.rs.filter(r => { const v = D2[2](r); return k2 === 'Other' ? !v.some(x => top.includes(x)) : v.includes(k2); }); return rs.length ? M[2](sum(rs)) : null; })}));
      } else ds = [{label:M[1], data:groups.map(g => g.v), backgroundColor:groups.map(g => M[0] === 'pr' || M[0] === 'ppv' ? (g.v >= 0 ? '#52b788' : '#e0605a') : '#c7b48b'), borderRadius:4}];
      const stack = !!D2 && !!M[4];
      h += `<div style="margin-top:12px">${chart('tyQ1', `${M[1]} by ${D1[1].toLowerCase()}${D2 ? `, split by ${D2[1].toLowerCase()}` : ''}`, `${M[4] ? 'Total' : 'Worked out from the totals of each group'}; top ${groups.length} groups`, Math.max(280, Math.min(560, groups.length * 26 + 80)))}</div>`;
      mk('tyQ1', {type:'bar', data:{labels:lab, datasets:ds}, options:{...opt(stack, M[3] === '$'), indexAxis:'y', plugins:{legend:{display:!!D2, labels:{color:'#cfcfcf', boxWidth:10}},
        tooltip:{callbacks:{label:c => `${c.dataset.label}: ${fmtM(M, c.raw)}`, afterLabel:c => D2 ? '' : `${groups[c.dataIndex].o.n} videos · ${fmtM(mea('sp'), groups[c.dataIndex].o.sp / 100)} spend`}}},
        scales:{x:{stacked:stack, ticks:{color:'#9a9a9a', callback:v => fmtM(M, v)}, grid:{color:'#ffffff12'}}, y:{stacked:stack, ticks:{color:'#cfcfcf', autoSkip:false}, grid:{display:false}}}}});
      const best = groups.filter(g => g.o.n >= 2)[0], worst = groups.filter(g => g.o.n >= 2).slice(-1)[0];
      if (best && worst && best !== worst) h += `<div class="ty-insight">Highest ${M[1].toLowerCase()}: <b>${esc(best.k)}</b> ${fmtM(M, best.v)} (${best.o.n} videos). Lowest: <b>${esc(worst.k)}</b> ${fmtM(M, worst.v)} (${worst.o.n} videos). Groups with 1 video are left out of this line: one video proves nothing.</div>`;
      h += `<div class="tbl-wrap" style="margin-top:12px"><table><thead><tr><th class="l">${D1[1]}</th><th>Videos</th><th>Spend</th><th>Revenue</th><th>ROAS</th><th>Profit</th><th>Profit / video</th><th>Purchases</th><th>Thumbstop</th><th>Avg watched</th><th>CTR</th><th class="l">Examples</th></tr></thead><tbody>
        ${groups.map(g => { const o = g.o, ex = [...g.rs].sort((p, q) => q.sp - p.sp).slice(0, 3); return `<tr><td class="l"><b>${esc(g.k)}</b></td><td>${o.n}</td><td>${usd(o.sp)}</td><td>${usd(o.pv)}</td><td class="${o.sp && o.pv / o.sp >= 2 ? 'up' : o.sp ? 'down' : ''}">${x2(o.sp ? o.pv / o.sp : null)}</td>
          <td class="${o.pr >= 0 ? 'up' : 'down'}">${usd(o.pr)}</td><td>${usd(o.n ? o.pr / o.n : 0)}</td><td>${int(o.pu)}</td><td>${fmtM(mea('ts'), mea('ts')[2](o))}</td><td>${fmtM(mea('aw'), mea('aw')[2](o))}</td><td>${fmtM(mea('ctr'), mea('ctr')[2](o))}</td>
          <td class="l"><span style="display:flex;gap:4px">${ex.map(r => vid(r.t, 30)).join('')}</span></td></tr>`; }).join('')}</tbody></table></div>`;
    } else {
      const MX = mea(Q.sx), MY = mea(Q.sy), DC = dim(Q.col);
      const pts = rows.map(r => { const o = sum([r]); return {r, x:MX[2](o), y:MY[2](o), k:DC[2](r)[0]}; }).filter(p => p.x != null && p.y != null && isFinite(p.x) && isFinite(p.y));
      const n = pts.length, mx = pts.reduce((a2, p) => a2 + p.x, 0) / (n || 1), my = pts.reduce((a2, p) => a2 + p.y, 0) / (n || 1);
      let sxy = 0, sxx = 0, syy = 0; for (const p of pts) { sxy += (p.x - mx) * (p.y - my); sxx += (p.x - mx) ** 2; syy += (p.y - my) ** 2; }
      const rr = sxx && syy ? sxy / Math.sqrt(sxx * syy) : null, slope = sxx ? sxy / sxx : 0;
      const word = rr == null ? 'no answer' : Math.abs(rr) < .1 ? 'no link' : Math.abs(rr) < .3 ? 'a weak link' : Math.abs(rr) < .5 ? 'a moderate link' : 'a strong link';
      const keys = [...new Set(pts.map(p => p.k))].sort((p, q) => pts.filter(z => z.k === q).length - pts.filter(z => z.k === p).length);
      const xs = pts.map(p => p.x), x0 = Math.min(...xs), x1 = Math.max(...xs);
      h += `<div class="ty-insight" style="margin-top:12px">Correlation between ${MX[1].toLowerCase()} and ${MY[1].toLowerCase()}: <b>r = ${rr == null ? '–' : rr.toFixed(2)}</b>, ${word}${rr != null && Math.abs(rr) >= .1 ? (rr > 0 ? ' (when one goes up, the other tends to go up)' : ' (when one goes up, the other tends to go down)') : ''}. ${n} videos; dot size = spend. A link is not proof of cause.</div>
        <div style="margin-top:10px">${chart('tyQ2', `${MY[1]} against ${MX[1].toLowerCase()}`, `One dot per video, coloured by ${DC[1].toLowerCase()}; dashed line = trend`, 420)}</div>`;
      const maxSp = Math.max(1, ...pts.map(p => p.r.sp));
      mk('tyQ2', {type:'scatter', data:{datasets:[...keys.map((kk, i) => ({label:kk, data:pts.filter(p => p.k === kk).map(p => ({x:p.x, y:p.y, r:p.r})), backgroundColor:PAL[Math.min(i, PAL.length - 1)] + 'cc', borderColor:'#16130b', borderWidth:1,
        pointRadius:pts.filter(p => p.k === kk).map(p => 3 + 9 * Math.sqrt(p.r.sp / maxSp)), pointHoverRadius:10})),
        ...(n > 2 ? [{type:'line', label:'Trend', data:[{x:x0, y:my + slope * (x0 - mx)}, {x:x1, y:my + slope * (x1 - mx)}], borderColor:'#ffffff80', borderDash:[6, 5], borderWidth:1.5, pointRadius:0}] : [])]},
        options:{responsive:true, maintainAspectRatio:false, plugins:{legend:{labels:{color:'#cfcfcf', boxWidth:10, filter:l => l.text !== 'Trend'}},
          tooltip:{callbacks:{label:c => { const p = c.raw; if (!p.r) return ''; return `${p.r.t} · ${(CR[p.r.ci] || {}).n || p.r.c}: ${MX[1]} ${fmtM(MX, p.x)}, ${MY[1]} ${fmtM(MY, p.y)}, spend ${usd(p.r.sp)}`; }}}},
          scales:{x:{type:'linear', title:{display:true, text:MX[1], color:'#9a9a9a'}, ticks:{color:'#9a9a9a', callback:v => fmtM(MX, v)}, grid:{color:'#ffffff12'}}, y:{title:{display:true, text:MY[1], color:'#9a9a9a'}, ticks:{color:'#9a9a9a', callback:v => fmtM(MY, v)}, grid:{color:'#ffffff12'}}}}});
      // the same pair, one r per group: does the link hold inside each product / hook...
      const per = keys.map(kk => { const q = pts.filter(p => p.k === kk); if (q.length < 4) return null; const ax = q.reduce((s2, p) => s2 + p.x, 0) / q.length, ay = q.reduce((s2, p) => s2 + p.y, 0) / q.length;
        let a1 = 0, a2 = 0, a3 = 0; for (const p of q) { a1 += (p.x - ax) * (p.y - ay); a2 += (p.x - ax) ** 2; a3 += (p.y - ay) ** 2; } return a2 && a3 ? [kk, q.length, a1 / Math.sqrt(a2 * a3)] : null; }).filter(Boolean);
      if (per.length > 1) h += `<div class="muted" style="font-size:12.5px;margin-top:8px">Inside each ${DC[1].toLowerCase()} (4+ videos): ${per.map(([kk, nn, r2]) => `<b>${esc(kk)}</b> r ${r2.toFixed(2)} (${nn})`).join(' · ')}</div>`;
    }
    after.push(() => {
      const set = (id, key, num) => { const el = $('#' + id); if (el) el.onchange = () => { Q[key] = num ? +el.value : el.value; render(); }; };
      set('tyQx', 'x'); set('tyQy', 'y'); set('tyQs', 'split'); set('tyQsx', 'sx'); set('tyQsy', 'sy'); set('tyQc', 'col'); set('tyQmin', 'min', 1);
      const md = $('#tyQm'); if (md) md.onclick = ev => { const bt = ev.target.closest('button'); if (bt) { Q.mode = bt.dataset.v; render(); } };
    });
  }

  h += `<div class="note" style="margin-top:22px">Source: Trybe (the creator platform), day by day, pulled with the hub refresh. Revenue and ROAS are what Meta reports on ads that use Trybe videos; Trybe GMV is Trybe's own attribution and overlaps with it. Product cost = US COGS share from Triple Whale; shipping and fees = handling + payment fees per order; free products = every sample approved for a creator at LOKI $22.40, Feather $32, Rolling $35 (product + shipping), dated on the approval of the creator's latest sample. Sign-ups only count creators still on the roster. Owner only.</div>`;

  afterRender.push(() => {
    const on = (id, f) => { const el = $('#' + id); if (el) el.onclick = ev => { const bt = ev.target.closest('button'); if (bt) { f(bt.dataset.v); render(); } }; };
    on('tyTabs', v => { S.tyTab = v; }); on('tyG', v => { S.tyg = v; }); on('tySort', v => { S.tySort = v; });
    const al = $('#tyAll'); if (al) al.onclick = () => { S.tyAll = !S.tyAll; render(); };
    const sa = $('#tySubAll'); if (sa) sa.onclick = () => { S.tySubAll = !S.tySubAll; render(); };
    after.forEach(f => f());
    tySortable($('#view'));
  });
  return h;
}
/* ---------------- personal bonus card (Andy 2026-11-17) ----------------
   One card per editor with the bonus of the running month, what earned it, what is close to the next tier and every round
   already paid. PREVIEW: owner only for now ("View as" picker); each editor gets his own password later, which will open
   only his own card. Disclaimer always on top: Triple Whale data, built with AI, the manual end-of-month count is what pays. */
const BN_TIERS_ED = [[8000, 50, 'C'], [15000, 100, 'B'], [30000, 175, 'A'], [50000, 250, 'S-'], [75000, 300, 'S'], [125000, 400, 'S+'], [200000, 450, 'S++']];
const BN_PAID_ON = {'2026-07':'10 Aug', '2026-08':'9 Sep', '2026-09':'7 Oct', '2026-10':'11 Nov'};
function bonusCard(name) {
  const B = HL && HL.bonus, cs = (B && B.editors[name]) || [];
  const ms = B ? B.months : [], mi = ms.length - 1, cur = ms[mi], monL = x => P(x + '-01').toLocaleDateString('en-GB', {month:'long', timeZone:'UTC'});
  const usd0 = v => '$' + Math.round(v || 0).toLocaleString('en-US');
  const now = cs.map(c => ({c, r:c.m[mi], d:c.m[mi][8] || 0})).filter(x => x.d > 0).sort((a, b) => b.d - a.d);
  const total = now.reduce((x, y) => x + y.d, 0);
  // close to the next tier: lifetime spend within reach, ROAS shown against 1.9
  const near = cs.map(c => { const r = c.m[mi], sp = r[1], nx = BN_TIERS_ED.find(t => sp < t[0]); if (!nx) return null;
      const okR = r[2] >= B.roasMin || r[3] >= B.roasMin, got = Math.max(c.paid || 0, ...c.m.map(x => x[5] || 0));
      return {c, sp, nx, okR, r, gain:Math.max(0, nx[1] - got), share:sp / nx[0]}; })
    .filter(x => x && x.share >= .5 && x.gain > 0 && x.r[1] > 0).sort((a, b) => b.share - a.share).slice(0, 6);
  const rounds = ['2026-07', '2026-08', '2026-09', '2026-10'].map(m => [m, cs.reduce((x, c) => x + ((c.m.find(r => r[0] === m) || [])[8] || 0), 0)]);
  const paidAds = cs.filter(c => (c.paid || 0) > 0).sort((a, b) => b.paid - a.paid);
  const tierOf = r => r[4] ? `${r[4]}` : '–';
  return `<div class="card bn-me" style="padding:18px 20px">
    <div class="bn-disc" style="border:1px solid var(--line);border-radius:10px;padding:10px 12px;font-size:12.5px;line-height:1.5;margin-bottom:14px">
      <b style="color:var(--gold)">Preview only.</b> This page runs on Triple Whale data and is built with AI, so the spend of some markets can load late, partly or wrong, and the amount below may not be exact.
      Every bonus is checked by hand at the end of the month and that count is what gets paid. ${monL(cur)} bonuses are paid in early ${monL(nextMonth(cur))}, as usual.</div>
    <div style="display:flex;justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:10px">
      <div><div class="kicker">${esc(name)} · bonus preview</div><div style="font-size:13px" class="muted">Your bonus for ${monL(cur)} so far</div>
        <div class="num" style="font-size:44px;line-height:1.1;color:var(--gold)">${usd0(total)}</div><div class="muted" style="font-size:12px">paid early ${monL(nextMonth(cur))} after the manual check</div></div>
      <div class="muted" style="font-size:12px;max-width:360px">How it works: every video you edited counts on its lifetime spend in all markets. It qualifies at 1.9 ROAS in First Click or Triple Attribution. Tiers $8k $50 · $15k $100 · $30k $175 · $50k $250 · $75k $300 · $125k $400 · $200k $450. When an ad climbs a tier you get the difference.</div></div>
    <div class="rs-h" style="margin-top:16px">What earns it this month</div>
    ${now.length ? now.map(x => `<div class="bn-ev"><b>${esc(x.c.cid)}</b> <span class="muted">${esc(x.c.title)}</span><span class="bn-w">tier ${tierOf(x.r)} · ${usd0(x.r[1])} spend · First Click ${x2(x.r[2])} · Triple ${x2(x.r[3])}</span><span class="bn-a">+${usd0(x.d)}</span></div>`).join('')
      : '<div class="muted" style="font-size:13px">No ad reached a new tier yet this month.</div>'}
    <div class="rs-h" style="margin-top:16px">Close to the next tier</div>
    ${near.length ? near.map(x => `<div class="bn-ev"><b>${esc(x.c.cid)}</b> <span class="muted">${esc(x.c.title)}</span>
      <span class="bn-w">${usd0(x.sp)} of ${usd0(x.nx[0])} for ${x.nx[2]} · ROAS ${x.okR ? '<span class="up">passes</span>' : '<span class="down">below 1.9</span>'} (FC ${x2(x.r[2])} · TA ${x2(x.r[3])})</span>
      <span class="bn-a"><span class="bar" style="display:inline-block;width:70px;height:6px;vertical-align:middle;margin-right:6px"><i style="width:${Math.min(100, x.share * 100).toFixed(0)}%"></i></span>+${usd0(x.gain)}</span></div>`).join('')
      : '<div class="muted" style="font-size:13px">No ad close to a new tier right now.</div>'}
    <div class="rs-h" style="margin-top:16px">Bonuses already paid</div>
    <div style="display:flex;gap:10px;flex-wrap:wrap">${rounds.map(([m, v]) => `<div class="card" style="padding:8px 12px;min-width:120px"><div class="muted" style="font-size:11px">${monL(m)} · paid ${BN_PAID_ON[m]}</div><b class="num">${usd0(v)}</b></div>`).join('')}</div>
    ${paidAds.length ? `<div class="muted" style="font-size:12px;margin-top:8px">${paidAds.map(c => `${esc(c.cid)} ${usd0(c.paid)}`).join(' · ')}</div>` : ''}
  </div>`;
}
function pBonus() {
  const B = HL && HL.bonus;
  let h = freshBar() + `<div class="page-head"><div><div class="kicker">Owner preview · what each editor will see with his own password</div><h1>Editor bonus cards</h1></div></div>`;
  if (!B) return h + '<div class="empty">Bonus data is not in this build.</div>';
  const names = Object.keys(B.editors).filter(n => n !== 'PDP' && B.editors[n].some(c => (c.paid || 0) > 0 || c.m.some(r => r[5] || r[1] >= 5000))).sort();
  const who = names.includes(S.bnWho) ? S.bnWho : names[0];
  h += `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:6px 0 14px"><b>View as</b><div class="tabs-mini" id="bnWho">${names.map(n => `<button data-v="${esc(n)}" class="${n === who ? 'on' : ''}">${esc(n)}</button>`).join('')}</div>
    <span class="muted" style="font-size:12px">Editors cannot open this yet: their passwords are made but not switched on.</span></div>`;
  h += bonusCard(who);
  afterRender.push(() => { const el = $('#bnWho'); if (el) el.onclick = ev => { const b = ev.target.closest('button'); if (b) { S.bnWho = b.dataset.v; render(); } }; });
  return h;
}

start().catch(err => { $('#lockErr').textContent = 'Could not load data: ' + err.message; });
})();
