// `dashboard`: the month as an analytics page (out/<period>/대시보드_<period>.html), black x gold, with a white print
// version. Twelve months of the ledger: spend by category, the trend, per business, card vs bank vs cash, top
// merchants, payments that come every month, fixed vs variable, the VAT picture from the files, deadlines with D-day,
// how much of the spend has a paper, and 증빙 없는 돈. Every chart has one plain reading under it, computed from the
// same numbers. Readings describe; they never advise and never say how much tax goes down.
// Charts: Apache ECharts (Apache-2.0), put inline from vendor/echarts so the page works offline.
import fs from 'node:fs';
import path from 'node:path';
import {KIT} from './name.mjs';
import {paths, loadConfig, loadLedger} from './workspace.mjs';
import {reconcile, parsePeriod} from './reconcile.mjs';
import {deadlines} from './calendar.mjs';
import {won} from './parse.mjs';

export const DASH_NOTE = '자료를 그대로 모아 그린 그림이에요. 계정 분류는 제안이고, 경비 인정, 공제, 세금은 세무사님이 정해요. 부가세 그림은 넣어 주신 자료로 본 차액이라 신고 세액이 아니에요.';
const MISSED = ['NO_EVIDENCE', 'FOREIGN_NO_INVOICE'];
const MOVED = ['INTERNAL', 'CARD_BILL'];
const METHODS = ['카드', '계좌이체', '현금영수증'];
const CAT = [[/^지급수수료\(소프트웨어/, '소프트웨어·구독'], [/^지급수수료\(클라우드/, '클라우드·호스팅'], [/^지급수수료\(세무/, '세무·법무'], [/^지급수수료\(해외/, '해외 서비스'], [/^지급수수료\(결제/, '결제 수수료'],
  [/^광고/, '광고'], [/^통신/, '통신'], [/^여비/, '교통·출장'], [/^차량/, '차량·주유'], [/^기업업무추진비/, '접대'], [/^복리후생비/, '식비·커피'], [/^도서/, '도서·인쇄'],
  [/^교육/, '교육'], [/^소모품/, '소모품·비품'], [/^임차료/, '임차료'], [/^세금/, '세금·공과'], [/^외주/, '외주'], [/^인건비/, '인건비·강사료']];
export const categoryOf = (r) => {
  const a = String(r.account_suggest || '');
  for (const [re, l] of CAT) if (re.test(a)) return l;
  if (a) return a.replace(/\s*\(.*$/, '').replace(/\s*(또는.*|확인)$/, '').trim() || a;
  return r.kind === 'bank' ? '계좌이체 (분류 전)' : '분류 전';
};
const normKey = (s) => String(s || '').toUpperCase().replace(/주식회사|\(주\)|㈜|[^0-9A-Z가-힣]/g, '');
const p2 = (n) => String(n).padStart(2, '0');
export const monthsBack = (to, n) => { const [y, m] = to.split('-').map(Number); const out = []; for (let i = n - 1; i >= 0; i--) { const d = new Date(Date.UTC(y, m - 1 - i, 1)); out.push(`${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}`); } return out; };
const sum = (rs, f = (x) => x.amount) => rs.reduce((n, x) => n + f(x), 0);
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const median = (a) => { const s = [...a].sort((x, y) => x - y); const k = s.length >> 1; return s.length ? (s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2) : 0; };
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const monthKo = (m) => `${+m.slice(5, 7)}월`;
const dateKo = (d) => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
// Korean particles after a word: 이/가, 은/는, 을/를, (으)로
const jong = (w) => { const c = String(w).trim().slice(-1).charCodeAt(0); return c >= 0xac00 && c <= 0xd7a3 ? (c - 0xac00) % 28 : /[0-9]$/.test(w) ? ([0, 1, 3, 6, 7, 8].includes(+String(w).slice(-1)) ? 1 : 0) : 0; };
export const josa = (w, a, b) => `${w}${jong(w) ? a : b}`;
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const addMonth = (d, k, day) => { const y = +d.slice(0, 4), m = +d.slice(5, 7) - 1 + k; const Y = y + Math.floor(m / 12), M = ((m % 12) + 12) % 12 + 1; return `${Y}-${p2(M)}-${p2(Math.min(day, lastDay(Y, M)))}`; };

// money that left a business: card and bank payments (own transfers and card bills taken out), plus 현금영수증 no
// payment in the files explains. Refunds stay in as minus rows, so a refunded purchase nets to zero.
export function spendRows(all, cfg) {
  const name = (id) => cfg.entities.find((e) => e.id === id)?.name || '(모름)';
  return all.filter((x) => !x.excluded && x.direction === 'out' && x.date && ((['card', 'bank'].includes(x.kind) && !x.flags.some((f) => MOVED.includes(f.code))) || (x.kind === 'cash-receipt' && !x.paidBy)))
    .map((x) => ({id: x.id, date: x.date, month: x.date.slice(0, 7), entity: x.entity || null, entityName: name(x.entity), desc: x.desc, amount: x.amount,
      method: x.kind === 'card' ? '카드' : x.kind === 'bank' ? '계좌이체' : '현금영수증', cat: categoryOf(x), foreign: !!x.foreign, fx: x.fxAmount ? `${x.fxCurrency} ${Number(x.fxAmount).toFixed(2)}` : '',
      fxAmount: x.fxAmount || null, pg: !!x.pg, missed: x.flags.filter((f) => MISSED.includes(f.code)).map((f) => f.code)}));
}
export function incomeRows(all) {
  return all.filter((x) => !x.excluded && x.direction === 'in' && x.kind === 'bank' && x.date && !x.flags.some((f) => MOVED.includes(f.code))).map((x) => ({date: x.date, month: x.date.slice(0, 7), entity: x.entity || null, amount: x.amount}));
}

// payments that come back every month at about the same amount (subscriptions, rent, hosting)
export function recurring(rows, months, {today}) {
  const recent = months.slice(-6);
  const groups = new Map();
  for (const r of rows) if (r.amount > 0 && recent.includes(r.month)) {
    const k = `${r.entity}|${r.method}|${normKey(r.desc)}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const out = [];
  for (const [key, rs] of groups) {
    const ms = new Set(rs.map((r) => r.month));
    if (ms.size < 3 || ms.size !== rs.length) continue; // once a month, at least 3 of the last 6 months
    if (!ms.has(months.at(-1)) && !ms.has(months.at(-2))) continue; // still running
    const vals = rs.map((r) => r.fxAmount || r.amount), med = median(vals);
    if (!med || (Math.max(...vals) - Math.min(...vals)) / med > 0.12) continue;
    const sorted = [...rs].sort((a, b) => a.date.localeCompare(b.date)), last = sorted.at(-1);
    const day = Math.round(median(rs.map((r) => +r.date.slice(8, 10))));
    let next = addMonth(last.date, 1, day);
    for (let i = 0; i < 24 && next < today; i++) next = addMonth(next, 1, day);
    out.push({key, name: last.desc, entity: last.entity, entityName: last.entityName, method: last.method, cat: last.cat, monthly: last.amount, yearly: last.amount * 12, fx: last.fx, foreign: last.foreign,
      next, dday: daysBetween(today, next), months: recent.map((m) => ms.has(m))});
  }
  return out.sort((a, b) => b.monthly - a.monthly);
}

function vatPeriod(e, M) {
  const y = +M.slice(0, 4), m = +M.slice(5, 7);
  if (e.type === '법인') { const q = Math.ceil(m / 3), a = (q - 1) * 3 + 1; return {from: `${y}-${p2(a)}-01`, to: `${M}-${p2(lastDay(y, m))}`, label: `${y}년 ${q}분기 (${a === m ? `${m}월` : `${a}~${m}월`} 자료)`}; }
  if (e.type === '개인간이') return {from: `${y}-01-01`, to: `${M}-${p2(lastDay(y, m))}`, label: `${y}년 (1~${m}월 자료)`};
  const a = m <= 6 ? 1 : 7;
  return {from: `${y}-${p2(a)}-01`, to: `${M}-${p2(lastDay(y, m))}`, label: `${y}년 ${a === 1 ? 1 : 2}기 (${a}~${m}월 자료)`};
}
export function vatPicture(all, e, M) {
  const per = vatPeriod(e, M);
  const inP = (x) => x.entity === e.id && x.date && x.date >= per.from && x.date <= per.to && !x.excluded;
  const vat = (f) => all.filter((x) => inP(x) && f(x)).reduce((n, x) => n + (x.vat || 0), 0);
  const sales = vat((x) => x.kind === 'tax-invoice' && x.direction === 'in');
  const invoices = vat((x) => x.kind === 'tax-invoice' && x.direction === 'out');
  const cardCash = vat((x) => (x.kind === 'cash-receipt' || (x.kind === 'biz-card' && !/불공제/.test(x.usage || ''))) && x.direction === 'out');
  return {entity: e.id, entityName: e.name, type: e.type, period: per.label, from: per.from, to: per.to, sales, invoices, cardCash, net: sales - invoices - cardCash};
}

function scopeData({spend, income, all, cfg, ents, months, today, scopeId}) {
  const rows = spend.filter((x) => months.includes(x.month) && (!scopeId || x.entity === scopeId));
  const inc = income.filter((x) => months.includes(x.month) && (!scopeId || x.entity === scopeId));
  const M = months.at(-1), P = months.at(-2);
  const cur = rows.filter((x) => x.month === M), prev = rows.filter((x) => x.month === P);
  const monthly = months.map((m) => {
    const rs = rows.filter((x) => x.month === m);
    return {m, total: sum(rs), income: sum(inc.filter((x) => x.month === m)), byMethod: Object.fromEntries(METHODS.map((k) => [k, sum(rs.filter((x) => x.method === k))])), byEntity: Object.fromEntries(ents.map((e) => [e.id, sum(rs.filter((x) => x.entity === e.id))]))};
  });
  const catNames = [...new Set(cur.map((x) => x.cat))];
  const cats = catNames.map((c) => ({cat: c, amount: sum(cur.filter((x) => x.cat === c)), prev: sum(prev.filter((x) => x.cat === c)), count: cur.filter((x) => x.cat === c).length})).filter((c) => c.amount > 0).sort((a, b) => b.amount - a.amount);
  // merchants over the 12 months
  const mg = new Map();
  for (const r of rows) { const k = `${r.entity}|${normKey(r.desc)}`; if (!mg.has(k)) mg.set(k, []); mg.get(k).push(r); }
  const merchants = [...mg.values()].map((rs) => ({name: rs.at(-1).desc, entity: rs[0].entity, entityName: rs[0].entityName, cat: rs[0].cat, total: sum(rs), count: rs.filter((r) => r.amount > 0).length, thisMonth: sum(rs.filter((r) => r.month === M)), series: months.map((m) => sum(rs.filter((r) => r.month === m)))}))
    .filter((x) => x.total > 0).sort((a, b) => b.total - a.total).slice(0, 10);
  const subs = recurring(rows, months, {today});
  const subKeys = new Set(subs.map((s) => s.key));
  const isFixed = (r) => subKeys.has(`${r.entity}|${r.method}|${normKey(r.desc)}`) || r.cat === '임차료';
  const total = sum(cur), fixed = sum(cur.filter(isFixed));
  const scopeEnts = scopeId ? ents.filter((e) => e.id === scopeId) : ents;
  const coverage = scopeEnts.map((e) => { const rs = cur.filter((x) => x.entity === e.id && x.amount > 0); const t = sum(rs), miss = sum(rs.filter((x) => x.missed.length)); return {entity: e.id, entityName: e.name, spend: t, missed: miss, pct: t ? Math.round(((t - miss) / t) * 1000) / 10 : 100}; });
  const reasons = (r) => [...(r.missed.includes('FOREIGN_NO_INVOICE') ? ['해외 인보이스 없음'] : []), ...(r.missed.includes('NO_EVIDENCE') ? ['증빙 못 찾음'] : []), ...(r.amount > 30000 ? ['3만원 넘음'] : []),
    ...(r.method === '계좌이체' && /[가-힣]OO|강사료|외주|프리랜서/.test(r.desc) ? ['사람에게 준 돈'] : []), ...(r.pg ? ['결제대행사'] : [])];
  const missed = rows.filter((r) => r.missed.length && r.amount > 0).map((r) => ({date: r.date, month: r.month, entity: r.entity, entityName: r.entityName, desc: r.desc, amount: r.amount, fx: r.fx, method: r.method, reasons: reasons(r)})).sort((a, b) => b.date.localeCompare(a.date));
  const vat = scopeEnts.map((e) => vatPicture(all, e, M));
  const dl = scopeEnts.flatMap((e) => [+today.slice(0, 4), +today.slice(0, 4) + 1].flatMap((y) => deadlines(e, y, {holidays: cfg.holidays})))
    .filter((d) => d.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 10).map((d) => ({date: d.date, title: d.title, entity: d.entity, entityName: d.entityName, dday: daysBetween(today, d.date), note: d.note || ''}));
  const d = {months, M, P, monthly, cats, merchants, subs, fixed: {fixed, variable: total - fixed, total}, coverage, missed, vat, deadlines: dl,
    kpi: {total, prev: sum(prev), year: sum(rows), income: sum(inc.filter((x) => x.month === M)), missedSum: sum(missed.filter((x) => x.month === M)), missedCount: missed.filter((x) => x.month === M).length,
      coverage: total > 0 ? Math.round(((sum(cur.filter((x) => x.amount > 0)) - sum(cur.filter((x) => x.amount > 0 && x.missed.length))) / sum(cur.filter((x) => x.amount > 0))) * 1000) / 10 : 100, next: dl[0] || null}};
  d.read = readings(d, scopeEnts);
  return d;
}

// one plain sentence per chart. Describes the numbers only.
export function readings(d, ents) {
  const R = {};
  const {total, prev} = d.kpi;
  const avg = Math.round(sum(d.monthly, (x) => x.total) / d.monthly.length);
  const dlt = total - prev;
  R.trend = prev ? `${monthKo(d.M)} 지출은 ${won(total)}원이에요. 지난달보다 ${won(Math.abs(dlt))}원(${Math.abs(pct(dlt, prev))}%) ${dlt >= 0 ? '늘었어요' : '줄었어요'}. 12개월 월평균은 ${won(avg)}원이에요.` : `${monthKo(d.M)} 지출은 ${won(total)}원이에요. 12개월 월평균은 ${won(avg)}원이에요.`;
  if (d.cats.length) {
    const top = d.cats[0];
    const up = [...d.cats].sort((a, b) => (b.amount - b.prev) - (a.amount - a.prev))[0];
    R.cat = `이번 달은 ${top.cat} 항목이 ${won(top.amount)}원(${pct(top.amount, total)}%)으로 가장 커요.` + (up && up.amount - up.prev > 0 ? ` ${josa(up.cat, '은', '는')} 지난달보다 ${won(up.amount - up.prev)}원 늘었어요.` : '');
  } else R.cat = '이번 달 지출이 없어요.';
  if (ents.length > 1) {
    const parts = ents.map((e) => ({e, v: d.monthly.at(-1).byEntity[e.id] || 0, y: sum(d.monthly, (x) => x.byEntity[e.id] || 0)}));
    const big = [...parts].sort((a, b) => b.y - a.y);
    R.ent = `이번 달 지출은 ${parts.map((p) => `${p.e.name} ${pct(p.v, total)}%`).join(', ')}예요. 12개월 합계로는 ${josa(big[0].e.name, '이', '가')} ${big[1].e.name}보다 ${won(big[0].y - big[1].y)}원 더 많아요.`;
  } else R.ent = `${ents[0]?.name || ''} 한 곳의 지출이에요. 12개월 합계 ${won(d.kpi.year)}원이에요.`;
  const bm = d.monthly.at(-1).byMethod, b0 = d.monthly[0].byMethod, t0 = d.monthly[0].total;
  const bankNow = pct(bm['계좌이체'], total), bankThen = pct(b0['계좌이체'], t0), dd = Math.round((bankNow - bankThen) * 10) / 10;
  R.method = `이번 달 지출은 카드 ${pct(bm['카드'], total)}%, 계좌이체 ${bankNow}%, 현금영수증 ${pct(bm['현금영수증'], total)}%예요.` + (t0 ? ` 계좌이체 비중은 12개월 전보다 ${Math.abs(dd)}%p ${dd >= 0 ? '늘었어요' : '줄었어요'}.` : '');
  R.fixed = `이번 달 지출 ${won(d.fixed.total)}원 중 매달 나가는 것으로 보이는 돈이 ${won(d.fixed.fixed)}원(${pct(d.fixed.fixed, d.fixed.total)}%)이에요.`;
  const m0 = d.merchants[0];
  R.merchants = m0 ? `12개월 동안 가장 많이 나간 곳은 ${m0.name}, ${won(m0.total)}원(${m0.count}번)이에요.` : '아직 지출이 없어요.';
  const sm = sum(d.subs, (s) => s.monthly);
  R.subs = d.subs.length ? `매달 나가는 것으로 보이는 결제가 ${d.subs.length}개, 한 달 ${won(sm)}원이에요. 1년이면 ${won(sm * 12)}원이고, 그중 해외 결제가 ${d.subs.filter((s) => s.foreign).length}개예요.` : '매달 같은 금액으로 나가는 결제는 아직 안 보여요.';
  R.vat = d.vat.map((v) => v.net >= 0 ? `${v.entityName} ${v.period}: 매출세액 ${won(v.sales)}원에서 매입세액 ${won(v.invoices + v.cardCash)}원을 빼면 자료상 차액은 ${won(v.net)}원이에요.` : `${v.entityName} ${v.period}: 매입세액이 매출세액보다 ${won(-v.net)}원 많아요.`);
  const n = d.deadlines[0];
  R.calendar = n ? `다음 마감은 ${n.entityName} ${n.title}, ${dateKo(n.date)}(D-${n.dday})이에요.` : '다가오는 마감이 없어요.';
  R.coverage = `이번 달 지출 금액 중 증빙이 있는 몫은 ${d.coverage.map((c) => `${c.entityName} ${c.pct}%`).join(', ')}예요.`;
  const mc = d.missed.filter((x) => x.month === d.M);
  R.missed = `이번 달 증빙 없는 돈은 ${mc.length}건 ${won(sum(mc))}원, 이번 달 지출의 ${pct(sum(mc), total)}%예요. 12개월로 보면 ${d.missed.length}건 ${won(sum(d.missed))}원이에요.`;
  return R;
}

export function dashboardData(ws, periodText, {today = new Date().toISOString().slice(0, 10), months: nMonths = 12} = {}) {
  const cfg = loadConfig(ws);
  const per = parsePeriod(periodText);
  const ledger = loadLedger(ws);
  const r = reconcile(ledger.records, cfg, {});
  const spend = spendRows(r.all, cfg), income = incomeRows(r.all);
  const months = monthsBack(per.to.slice(0, 7), nMonths);
  const ents = cfg.entities;
  const scopes = {all: scopeData({spend, income, all: r.all, cfg, ents, months, today, scopeId: null})};
  if (ents.length > 1) for (const e of ents) scopes[e.id] = scopeData({spend, income, all: r.all, cfg, ents, months, today, scopeId: e.id});
  const firstData = spend.map((x) => x.month).sort()[0] || per.to.slice(0, 7);
  return {period: per.label, title: /^\d{4}-\d{2}$/.test(per.label) ? `${per.label.slice(0, 4)}년 ${+per.label.slice(5)}월` : per.label, today, sample: !!cfg.sample,
    entities: ents.map((e) => ({id: e.id, name: e.name, type: e.type})), months, from: firstData > months[0] ? firstData : months[0], scopes, note: DASH_NOTE};
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const echartsSource = () => fs.readFileSync(path.join(KIT, 'vendor', 'echarts', 'echarts.min.js'), 'utf8');
export const dashClient = () => fs.readFileSync(path.join(KIT, 'lib', 'dash', 'client.js'), 'utf8');
export const dashStyle = () => fs.readFileSync(path.join(KIT, 'lib', 'dash', 'style.css'), 'utf8');
// JSON inside <script>: keep "</script" and U+2028 from breaking out
export const jsonForScript = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16));

export function dashboardHtml(D) {
  const tabs = [['all', '전체'], ...(D.entities.length > 1 ? D.entities.map((e) => [e.id, e.name]) : [])];
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>장부 대시보드 ${esc(D.title)}</title>
<style>${dashStyle()}</style></head>
<body>
<header class="top">
  <div class="brand"><span class="mark"></span>세무회계 AI 에이전트 <span class="dim">· 장부 대시보드</span></div>
  <div class="ctl">
    <div class="tabs" role="tablist">${tabs.map(([id, n], i) => `<button role="tab" data-scope="${esc(id)}" aria-selected="${i ? 'false' : 'true'}">${esc(n)}</button>`).join('')}</div>
    <button class="ghost" id="theme" type="button">인쇄용 밝게</button>
    <button class="ghost" id="print" type="button">인쇄</button>
  </div>
</header>
<main>
  <section class="hero">
    <div><div class="kick">${esc(D.months[0].replace('-', '.'))} ~ ${esc(D.months.at(-1).replace('-', '.'))} · 12개월</div><h1>${esc(D.title)} 장부</h1></div>
    ${D.sample ? '<div class="sample">가상 예시 데이터</div>' : ''}
  </section>
  <section class="kpis" id="kpis"></section>

  <h2 class="sec" id="sec-1"><span>01</span>한 달 마감</h2>
  <div class="grid">
    <article class="card w8"><header><h3>12개월 지출 흐름</h3><p>카드, 계좌이체, 현금영수증으로 나간 돈 (내 계좌끼리 옮긴 돈, 카드대금 뺌) · 점선은 계좌 입금 (매출 확정 아님)</p></header><div class="chart" id="c-trend"></div><p class="read" data-read="trend"></p></article>
    <article class="card w4"><header><h3>이번 달 어디에 썼나</h3><p>계정 분류 제안 기준 · 막대 옆 표시는 지난달</p></header><div class="chart" id="c-cat"></div><p class="read" data-read="cat"></p></article>
    <article class="card w4" id="card-ent"><header><h3>사업체별</h3><p>달마다 사업체 몫</p></header><div class="chart" id="c-ent"></div><p class="read" data-read="ent"></p></article>
    <article class="card w4"><header><h3>카드 · 계좌이체 · 현금영수증</h3><p>결제 수단별로 쌓은 12개월</p></header><div class="chart" id="c-method"></div><p class="read" data-read="method"></p></article>
    <article class="card w4"><header><h3>고정비 vs 변동비</h3><p>매달 나가는 결제와 임차료 = 고정</p></header><div class="chart" id="c-fixed"></div><p class="read" data-read="fixed"></p></article>
    <article class="card w7"><header><h3>많이 낸 곳 TOP 10</h3><p>12개월 합계 순 · 선은 달마다 금액</p></header><div class="tbl" id="t-merchants"></div><p class="read" data-read="merchants"></p></article>
    <article class="card w5"><header><h3>매달 나가는 돈</h3><p>최근 6개월 중 3번 이상, 금액이 거의 같은 결제</p></header><div class="tbl" id="t-subs"></div><p class="read" data-read="subs"></p></article>
  </div>

  <h2 class="sec" id="sec-2"><span>02</span>부가세 · 신고</h2>
  <div class="grid">
    <div class="w8 sub-grid" id="vat-wrap"></div>
    <article class="card w4"><header><h3>증빙 있는 지출</h3><p>이번 달 지출 금액 중 증빙이 있는 몫</p></header><div class="chart" id="c-gauge"></div><p class="read" data-read="coverage"></p></article>
    <article class="card w12"><header><h3>신고 일정</h3><p>${esc(+D.today.slice(5, 7))}월 ${esc(+D.today.slice(8, 10))}일 기준 D-day · 법정 기한 (토·일·공휴일이면 다음 날). 올해 공지는 국세청에서 확인</p></header><div class="cal" id="cal"></div><p class="read" data-read="calendar"></p></article>
  </div>

  <h2 class="sec" id="sec-3"><span>03</span>증빙 없는 돈</h2>
  <div class="grid">
    <article class="card w12"><header class="row"><div><h3>증빙을 못 찾은 지출</h3><p>해외 결제 인보이스, 세금계산서·현금영수증을 못 찾은 계좌이체. 머리글을 누르면 정렬돼요</p></div>
      <div class="seg" id="mrange"><button data-r="month" aria-pressed="true">이번 달</button><button data-r="year" aria-pressed="false">12개월</button></div></header>
      <div class="mtot" id="mtot"></div><div class="tbl" id="t-missed"></div><p class="read" data-read="missed"></p></article>
  </div>
  <p class="foot">${esc(D.note)}</p>
</main>
<script>${echartsSource()}</script>
<script>window.__DASH__=${jsonForScript(D)};</script>
<script>${dashClient()}</script>
</body></html>
`;
}

export function writeDashboard(ws, periodText, opts = {}) {
  const D = dashboardData(ws, periodText, opts);
  const dir = path.join(paths(ws).out, D.period);
  fs.mkdirSync(dir, {recursive: true});
  const file = path.join(dir, `대시보드_${D.period}.html`);
  fs.writeFileSync(file, dashboardHtml(D));
  return {file, data: D};
}
