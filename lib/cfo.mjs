// `cfo`: Executive CFO Report (out/<period>/경영리포트_<period>.html).
// Combines 12-month offline ECharts analytics, AI anomaly & spike detection, cashflow burn/runway, recurring SaaS/AI
// watch, dual-entity intercompany & 가지급금 audit board, a live interactive 2026 official tax-bracket simulator
// (brackets & thresholds only — never tax advice or promised savings!), Google Sheets export links, and 1-click A4 PDF print.
import fs from 'node:fs';
import path from 'node:path';
import {paths, loadConfig, loadLedger, TYPE_KO} from './workspace.mjs';
import {reconcile} from './reconcile.mjs';
import {dashboardData, spendRows, echartsSource, jsonForScript} from './dashboard.mjs';
import {won} from './parse.mjs';

export const CFO_NOTE = '이 경영 리포트는 장부 숫자와 2026년 공식 세법(국가법령정보센터·국세청) 기준을 시각화한 참고 자료예요. 세무 상담이나 세금 절감 약속이 아니며, 최종 경비 인정·공제·신고 판단은 세무사님과 함께 결정하세요.';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const normKey = (s) => String(s || '').toUpperCase().replace(/주식회사|\(주\)|㈜|[^0-9A-Z가-힣]/g, '');
const sum = (arr, f = (x) => x) => arr.reduce((n, x) => n + f(x), 0);
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);

// AI Anomaly & Spike Detector: finds category spikes (>= +40% and >= 100k KRW vs prior months),
// brand-new large merchants (>= 300k KRW never seen before), and high-impact unreceipted spend.
export function detectAnomalies(spend, months, currentMonth) {
  const prevMonths = months.slice(0, -1);
  const cur = spend.filter((x) => x.month === currentMonth && x.amount > 0);
  const prev = spend.filter((x) => prevMonths.includes(x.month) && x.amount > 0);
  const anomalies = [];

  if (prev.length > 0) {
    // 1) Category spikes vs prior monthly average
    const activePrevMonths = Math.max(1, new Set(prev.map((x) => x.month)).size);
    const curCats = new Map();
    for (const r of cur) curCats.set(r.cat, (curCats.get(r.cat) || 0) + r.amount);
    const prevCats = new Map();
    for (const r of prev) prevCats.set(r.cat, (prevCats.get(r.cat) || 0) + r.amount);
    for (const [cat, val] of curCats) {
      const avg = (prevCats.get(cat) || 0) / activePrevMonths;
      if (avg >= 50000 && val - avg >= 100000 && val >= avg * 1.4) {
        anomalies.push({
          type: 'spike',
          severity: val >= avg * 2 ? 'high' : 'medium',
          title: `${cat} 지출 급증`,
          detail: `이번 달 ${won(val)}원으로 직전 ${activePrevMonths}개월 평균(${won(Math.round(avg))}원)보다 +${Math.round(((val - avg) / avg) * 100)}% 늘었어요.`,
          amount: val,
        });
      }
    }

    // 2) Brand-new large merchants (>= 300,000 KRW) not seen in prior months
    const prevMerch = new Set(prev.map((x) => normKey(x.desc)));
    const curMerch = new Map();
    for (const r of cur) {
      const k = normKey(r.desc);
      if (!prevMerch.has(k)) {
        const entry = curMerch.get(k) || {desc: r.desc, entityName: r.entityName, amount: 0, count: 0};
        entry.amount += r.amount;
        entry.count++;
        curMerch.set(k, entry);
      }
    }
    for (const m of [...curMerch.values()].filter((x) => x.amount >= 300000).sort((a, b) => b.amount - a.amount).slice(0, 3)) {
      anomalies.push({
        type: 'new-merchant',
        severity: 'medium',
        title: `신규 고액 거래처 · ${m.desc}`,
        detail: `${m.entityName}에서 이전 11개월에 없던 거래처로 ${won(m.amount)}원(${m.count}건)이 처음 발생했어요. 계약서·적격증빙 여부를 확인해 보세요.`,
        amount: m.amount,
      });
    }
  }

  // 3) Highest-impact missing proof items
  const topMissed = cur.filter((x) => x.missed.length).sort((a, b) => b.amount - a.amount).slice(0, 2);
  for (const x of topMissed) {
    anomalies.push({
      type: 'proof',
      severity: 'high',
      title: `증빙 미확보 · ${x.desc}`,
      detail: `${x.entityName} ${x.date} · ${won(x.amount)}원 (${x.missed.includes('FOREIGN_NO_INVOICE') ? '해외 인보이스 누락' : '세금계산서·현금영수증 미확인'}). 먼저 증빙을 챙기면 장부 완성도가 크게 올라가요.`,
      amount: x.amount,
    });
  }

  const rank = {high: 0, medium: 1, low: 2};
  return anomalies.sort((a, b) => rank[a.severity] - rank[b.severity] || b.amount - a.amount).slice(0, 6);
}

// Compute transparent Bookkeeping Readiness Score (0–100) from objective data completeness metrics (NOT tax advice).
export function readinessScore({coveragePct, fixCount, missingTotal, missingUrgent, icIssues}) {
  const sProof = Math.round(Math.min(40, (coveragePct / 100) * 40));
  const sFix = Math.max(0, 25 - fixCount * 6);
  const sMiss = Math.max(0, 20 - missingUrgent * 5 - Math.max(0, missingTotal - missingUrgent) * 2);
  const sDual = Math.max(0, 15 - icIssues * 5);
  const score = Math.max(0, Math.min(100, sProof + sFix + sMiss + sDual));
  const grade = score >= 90 ? 'A+' : score >= 80 ? 'A' : score >= 70 ? 'B+' : score >= 60 ? 'B' : 'C';
  return {score, grade, parts: {proof: sProof, fix: sFix, missing: sMiss, dual: sDual}};
}

export function buildCfoData(ws, periodText, closeResult, {today = new Date().toISOString().slice(0, 10)} = {}) {
  const cfg = loadConfig(ws);
  const ledger = loadLedger(ws);
  const rec = reconcile(ledger.records, cfg, {});
  const D = dashboardData(ws, periodText, {today});
  const A = D.scopes.all;
  const spend = spendRows(rec.all, cfg);
  const anomalies = detectAnomalies(spend, D.months, A.M);

  const last3 = A.monthly.slice(-3);
  const avg3mSpend = last3.length ? Math.round(sum(last3, (x) => x.total) / last3.length) : 0;
  const avg3mIncome = last3.length ? Math.round(sum(last3, (x) => x.income) / last3.length) : 0;
  const netMonth = A.kpi.income - A.kpi.total;
  const curSpendRows = spend.filter((x) => x.month === A.M && x.amount > 0);
  const foreignSpend = sum(curSpendRows.filter((x) => x.foreign), (x) => x.amount);
  const subMonthly = sum(A.subs, (x) => x.monthly);

  const fixCount = closeResult.checkRows.filter((x) => x.level === 'fix').length;
  const missingUrgent = closeResult.missing.filter((x) => x.urgent).length;
  const ic = closeResult.intercompany || {invoices: [], transfersWithoutInvoice: [], directorDraws: [], foreignIncome: []};
  const icIssues = ic.invoices.filter((x) => x.status !== 'matched').length + ic.transfersWithoutInvoice.length + ic.directorDraws.filter((x) => x.flagged).length;
  const health = readinessScore({
    coveragePct: A.kpi.coverage,
    fixCount,
    missingTotal: closeResult.missing.length,
    missingUrgent,
    icIssues,
  });

  // Seed values for interactive 2026 official tax-bracket simulator (in 만원 units for clean sliders)
  const pers = cfg.entities.find((e) => String(e.type).startsWith('개인'));
  const corp = cfg.entities.find((e) => e.type === '법인');
  const seedSalaryMan = Math.round(((cfg.dualEntity?.directorSalaryAnnual ?? corp?.profile?.directorSalary ?? 48000000)) / 10000);
  const seedSoloMan = Math.round(((pers?.profile?.lastYearRevenue ?? 60000000) * 0.45) / 10000);
  const seedDivMan = corp ? 2000 : 0;

  return {
    period: D.period,
    title: D.title,
    today,
    sample: !!cfg.sample,
    country: cfg.country || 'KR',
    isDual: !!closeResult.strategy?.isDual,
    entities: cfg.entities.map((e) => ({id: e.id, name: e.name, type: e.type, typeKo: TYPE_KO[e.type] || e.type, about: e.about || ''})),
    months: D.months,
    scopes: D.scopes,
    summary: closeResult.summary.filter((s) => s.entity),
    kpi: {
      ...A.kpi,
      netMonth,
      avg3mSpend,
      avg3mIncome,
      fixedPct: pct(A.fixed.fixed, A.fixed.total),
      foreignSpend,
      foreignPct: pct(foreignSpend, A.kpi.total),
      subMonthly,
      subYearly: subMonthly * 12,
      subCount: A.subs.length,
      fixCount,
      lookCount: closeResult.checkRows.length - fixCount,
      missingCount: closeResult.missing.length,
    },
    health,
    anomalies,
    intercompany: ic,
    strategy: closeResult.strategy,
    simSeed: {salaryMan: Math.min(15000, Math.max(0, seedSalaryMan)), soloMan: Math.min(30000, Math.max(0, seedSoloMan)), divMan: Math.min(10000, Math.max(0, seedDivMan))},
    note: CFO_NOTE,
  };
}

export function cfoHtml(C) {
  const st = C.strategy || {opportunities: [], accountantQuestions: [], rules: {}};
  const dp = st.dualPlaybook;
  const copyQuestionsText = (st.accountantQuestions || []).map((q, i) => `${i + 1}. [${q.topic}] ${q.question}`).join('\n');
  const tabs = [['all', '전체 통합'], ...(C.entities.length > 1 ? C.entities.map((e) => [e.id, e.name]) : [])];
  const entityMeta = C.entities.map((e, i) => {
    const col = ['#EA580C', '#2563EB', '#059669'][i % 3];
    return `<span class="ent-tag"><i style="background:${col}"></i><b>${esc(e.name)}</b> ${esc(e.typeKo)}</span>`;
  }).join('');
  const maxAnomAmt = Math.max(1, ...C.anomalies.map((a) => a.amount || 0));
  const anomMeta = (a) => a.type === 'proof'
    ? {dot: '#E11D48', label: '증빙 누락', col: '#BE123C'}
    : a.type === 'new-merchant'
      ? {dot: '#7C3AED', label: '신규 거래처', col: '#6D28D9'}
      : {dot: '#EA580C', label: a.severity === 'high' ? '지출 급등' : '지출 증가', col: '#C2410C'};

  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(C.title)} 경영 리포트 · ${esc(C.period)}</title>
<style>
:root{
  --bg:#FFFFFF;--ink:#0F172A;--ink2:#334155;--dim:#64748B;--faint:#94A3B8;
  --line:#E2E8F0;--line-soft:#F1F5F9;--rule:#0F172A;--hover:#F8FAFC;
  --blue:#2563EB;--orange:#EA580C;--emerald:#059669;--rose:#E11D48;--violet:#7C3AED;--cyan:#0891B2;--amber:#D97706;--indigo:#4F46E5;
}
body.dark{
  --bg:#090D16;--ink:#F8FAFC;--ink2:#CBD5E1;--dim:#94A3B8;--faint:#64748B;
  --line:#1E293B;--line-soft:#131B2E;--rule:#E2E8F0;--hover:#0F172A;
  --blue:#60A5FA;--orange:#FB923C;--emerald:#34D399;--rose:#FB7185;--violet:#A78BFA;--cyan:#22D3EE;--amber:#FBBF24;--indigo:#818CF8;
}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;word-break:keep-all;overflow-wrap:anywhere;background:var(--bg);color:var(--ink);font:400 14.5px/1.6 -apple-system,"SF Pro Text","Pretendard","Apple SD Gothic Neo","Noto Sans KR",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
a{color:var(--blue);text-decoration:none}a:hover{text-decoration:underline}

/* Clean Editorial Top Navigation — Zero boxes */
.top{position:sticky;top:0;z-index:30;backdrop-filter:blur(12px);background:rgba(255,255,255,.94);border-bottom:1px solid var(--line);padding:0 32px;height:54px;display:flex;justify-content:space-between;align-items:center;gap:16px}
body.dark .top{background:rgba(9,13,22,.92)}
.doc-id{display:flex;align-items:center;gap:14px;font-size:13.5px;font-weight:700;color:var(--ink);letter-spacing:-.01em}
.tabs{display:inline-flex;gap:2px;height:54px;align-items:stretch}
.tabs button{border:0;border-bottom:2px solid transparent;background:transparent;color:var(--dim);font:inherit;font-size:13px;font-weight:500;padding:0 12px;cursor:pointer;transition:color .15s,border-color .15s}
.tabs button:hover{color:var(--ink)}
.tabs button[aria-selected="true"]{color:var(--ink);font-weight:700;border-bottom-color:var(--blue)}
.ctl{display:flex;gap:14px;align-items:center}
.act{border:0;background:transparent;color:var(--dim);font:inherit;font-size:12.5px;font-weight:600;padding:6px 4px;cursor:pointer;transition:color .15s}
.act:hover{color:var(--ink)}
.act.primary{color:var(--blue)}

.wrap{max-width:1200px;margin:0 auto;padding:42px 32px 96px}

/* Editorial Masthead — Pure White, Zero Cards */
.hero{display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:36px;align-items:end;padding-bottom:32px;border-bottom:2px solid var(--rule)}
.eyebrow{font-size:11.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--dim);margin-bottom:8px}
h1{font-weight:800;font-size:clamp(32px,4.5vw,48px);line-height:1.08;margin:0 0 14px;letter-spacing:-.03em;color:var(--ink)}
.sample{display:inline-block;margin-left:12px;font-size:11.5px;font-weight:600;color:var(--amber);border-bottom:1.5px solid var(--amber);padding-bottom:1px;vertical-align:middle;letter-spacing:0}
.meta-row{display:flex;gap:18px;flex-wrap:wrap;align-items:center;font-size:13px;color:var(--dim)}
.ent-tag{display:inline-flex;align-items:center;gap:6px;color:var(--ink2)}.ent-tag i{width:8px;height:8px;border-radius:50%}.ent-tag b{color:var(--ink);font-weight:700}

/* Readiness Gauge Strip — Open on White, No Card */
.health-panel{display:grid;grid-template-columns:116px minmax(0,1fr);gap:16px;align-items:center;padding-left:28px;border-left:1px solid var(--line)}
.gauge-box{width:116px;height:106px}
.hm-title{font-size:11.5px;font-weight:700;color:var(--dim);letter-spacing:.03em;margin-bottom:8px;display:flex;justify-content:space-between}
.hm-title b{color:var(--ink)}
.sbars{display:grid;gap:7px}
.sb-item{font-size:11.5px;color:var(--dim)}
.sb-hd{display:flex;justify-content:space-between;margin-bottom:3px}.sb-hd b{color:var(--ink);font-weight:700;font-variant-numeric:tabular-nums}
.sb-tr{height:4px;background:var(--line-soft);overflow:hidden}.sb-tr i{display:block;height:100%}

/* 5-Column Editorial KPI Ledger — Separated ONLY by Thin Hairlines */
.kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));border-bottom:1px solid var(--line)}
.kpi{padding:22px 20px 20px;border-right:1px solid var(--line);display:flex;flex-direction:column;justify-content:space-between;min-height:122px}
.kpi:first-child{padding-left:0}.kpi:last-child{border-right:0;padding-right:0}
.kpi .kh{display:flex;justify-content:space-between;align-items:center;gap:8px}
.kpi .kk{font-size:12px;font-weight:600;color:var(--dim)}
.kpi .ktag{font-size:11.5px;font-weight:700;font-variant-numeric:tabular-nums}
.kpi .kv{font-size:26px;font-weight:800;font-variant-numeric:tabular-nums;margin:8px 0 6px;letter-spacing:-.025em;color:var(--ink);line-height:1.1}
.kpi .ks{font-size:12px;color:var(--dim);line-height:1.4}
.kpi .spark{width:100%;height:24px;margin-top:6px;display:block}
.kpi .kbar{margin-top:9px;height:4px;background:var(--line-soft);overflow:hidden}.kpi .kbar i{display:block;height:100%}
.pos{color:var(--emerald)!important}.neg{color:var(--rose)!important}.col-v{color:var(--violet)!important}

/* Quiet Editorial File Index Bar */
.nav-files{display:flex;gap:20px;flex-wrap:wrap;align-items:center;padding:13px 0;border-bottom:1px solid var(--line-soft);font-size:12.5px;color:var(--dim)}
.nav-files .nfl{font-weight:700;color:var(--ink2);font-size:11.5px;letter-spacing:.06em;text-transform:uppercase}
.nav-files a{color:var(--ink2);font-weight:500;display:inline-flex;align-items:center;gap:6px}
.nav-files a i{width:6px;height:6px;border-radius:50%;display:inline-block}
.nav-files a:hover{color:var(--blue);text-decoration:none}

/* Editorial Section Headings */
.sec{display:flex;align-items:baseline;gap:14px;margin:58px 0 22px;padding-bottom:12px;border-bottom:1.5px solid var(--rule)}
.sec .snum{font-family:"SF Mono",Menlo,Consolas,monospace;font-size:13px;font-weight:700;letter-spacing:.04em}
.sec h2{margin:0;font-size:21px;font-weight:800;letter-spacing:-.02em;color:var(--ink)}
.sec .sdesc{margin-left:auto;font-size:12.5px;color:var(--dim)}

/* Open White Grid — Zero Card Borders or Shadows */
.grid{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));column-gap:40px;row-gap:44px}
.w12{grid-column:span 12}.w8{grid-column:span 8}.w7{grid-column:span 7}.w6{grid-column:span 6}.w5{grid-column:span 5}.w4{grid-column:span 4}
.block h3{margin:0 0 3px;font-size:16px;font-weight:700;color:var(--ink);letter-spacing:-.01em}
.block .cap{margin:0 0 14px;font-size:12.5px;color:var(--dim)}
.chart{width:100%;height:300px}.chart.sm{height:255px}.chart.sim{height:215px}
.read{margin:12px 0 0;padding-left:12px;border-left:2px solid var(--line);font-size:12.5px;color:var(--ink2);line-height:1.55}

/* Clean Institutional Ledger Tables (Zero Boxes, Pure Hairlines) */
table{width:100%;border-collapse:collapse;font-size:13px}
th{padding:8px 8px 9px 0;border-bottom:1.5px solid var(--ink);color:var(--dim);font-weight:700;font-size:11.5px;text-align:left;letter-spacing:.02em}
td{padding:11px 8px 11px 0;border-bottom:1px solid var(--line-soft);vertical-align:top;color:var(--ink2)}
tr:hover td{background:var(--hover)}
th.num,td.num{text-align:right;padding-right:22px;padding-left:10px;font-variant-numeric:tabular-nums;white-space:nowrap}
th.num:last-child,td.num:last-child{padding-right:0}
td.num{font-weight:700;color:var(--ink)}
.st-dot{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;white-space:nowrap}
.st-dot i{width:7px;height:7px;border-radius:50%;flex-shrink:0}
.item-title{font-weight:700;color:var(--ink);display:block;margin-bottom:2px}
.item-sub{font-size:12px;color:var(--dim);line-height:1.45}
.mini-bar{width:68px;height:4px;background:var(--line-soft);margin-left:auto;margin-top:5px;overflow:hidden}.mini-bar i{display:block;height:100%}
.tag-fx{font-size:10.5px;font-weight:700;color:var(--violet);margin-left:5px;letter-spacing:.02em}

/* Interactive 2026 Tax-Bracket Simulator — Flat Sliders + Live Visual Chart + Clean Status Ledger */
.sim-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.25fr);gap:44px;align-items:start}
.sl-list{display:grid;gap:20px}
.sl-item{padding-bottom:16px;border-bottom:1px solid var(--line-soft)}
.sl-head{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px}
.sl-head span{font-size:13px;font-weight:600;color:var(--ink2)}
.sl-head b{font-size:18px;font-weight:800;font-variant-numeric:tabular-nums;letter-spacing:-.02em}
input[type=range]{width:100%;height:5px;cursor:pointer;margin:0}
.sl-blue b{color:var(--blue)}.sl-blue input{accent-color:var(--blue)}
.sl-orange b{color:var(--orange)}.sl-orange input{accent-color:var(--orange)}
.sl-violet b{color:var(--violet)}.sl-violet input{accent-color:var(--violet)}
.mix-strip{margin-top:4px}
.mix-bar{display:flex;height:7px;overflow:hidden;background:var(--line-soft);gap:2px}
.mix-leg{display:flex;gap:16px;flex-wrap:wrap;font-size:12px;color:var(--dim);margin-top:8px}
.mix-leg span{display:inline-flex;align-items:center;gap:6px}.mix-leg i{width:8px;height:8px;border-radius:50%}

/* Clean 4-Row Status Ledger (Replaces 4 Pastel AI Cards) */
.status-ledger{border-top:1.5px solid var(--ink);margin-top:16px}
.sl-row{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:14px;padding:13px 0;border-bottom:1px solid var(--line-soft);align-items:baseline}
.sl-row .sk{font-size:12.5px;font-weight:700;color:var(--ink);display:flex;align-items:center;gap:8px}
.sl-row .sk i{width:8px;height:8px;border-radius:50%;flex-shrink:0}
.sl-row .sv{font-size:15px;font-weight:800;font-variant-numeric:tabular-nums;text-align:right}
.sl-row .sd{grid-column:1 / -1;font-size:12px;color:var(--dim);margin-top:-6px;padding-left:16px}

/* Dual-Entity 5 Essential Docs — Editorial Numbered Columns (Zero Cards) */
.docs5{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));border-top:1px solid var(--line);border-bottom:1px solid var(--line);margin:14px 0 24px}
.doc5{padding:16px 16px 16px 14px;border-right:1px solid var(--line-soft)}
.doc5:first-child{padding-left:0}.doc5:last-child{border-right:0;padding-right:0}
.doc5 .dn{font-family:"SF Mono",Menlo,monospace;font-size:12px;font-weight:800;display:block;margin-bottom:5px}
.doc5 b{color:var(--ink);font-size:13px;font-weight:700;display:block;margin-bottom:5px;line-height:1.35}
.doc5 span{font-size:12px;color:var(--dim);line-height:1.48;display:block}

/* Accountant Agenda List — Clean Editorial Margins */
.qs{list-style:none;padding:0;margin:0;counter-reset:qnum;border-top:1px solid var(--line)}
.qs li{display:grid;grid-template-columns:36px 140px minmax(0,1fr);gap:14px;align-items:baseline;padding:14px 0;border-bottom:1px solid var(--line-soft);font-size:13.5px;color:var(--ink)}
.qs .qn{font-family:"SF Mono",Menlo,monospace;font-size:12px;font-weight:700;color:var(--faint)}
.qs .qt{font-size:12.5px;font-weight:700;color:var(--blue)}
.qs .qb{line-height:1.55}
.qs small{display:block;color:var(--dim);font-size:12px;margin-top:4px}

.foot{margin-top:64px;padding-top:18px;border-top:1px solid var(--line);font-size:12px;color:var(--dim);line-height:1.65}
.foot b{color:var(--ink2)}

@media (max-width:980px){
  .wrap{padding:28px 18px 64px}.top{padding:0 16px}
  .hero,.sim-layout{grid-template-columns:1fr}
  .health-panel{padding-left:0;border-left:0;padding-top:20px;border-top:1px solid var(--line)}
  .kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.kpi{border-right:0;border-bottom:1px solid var(--line-soft);padding:16px 8px}
  .w8,.w7,.w6,.w5,.w4{grid-column:span 12}
  .docs5{grid-template-columns:1fr}.doc5{border-right:0;border-bottom:1px solid var(--line-soft);padding:12px 0}
  .qs li{grid-template-columns:28px minmax(0,1fr)}.qs .qt{grid-column:2}.qs .qb{grid-column:2}
  .sec .sdesc{display:none}
}
@media print{.top,.nav-files,.no-print{display:none!important}body{background:#fff!important;color:#0F172A!important}.wrap{padding:0;max-width:none}.block,.kpi,.sl-row{break-inside:avoid}.sec{break-after:avoid}}
</style></head><body>
<header class="top">
  <div class="doc-id"><span>${esc(C.title)} 경영 리포트</span></div>
  <div class="tabs" role="tablist">${tabs.map(([id, label], i) => `<button role="tab" data-scope="${esc(id)}" aria-selected="${i === 0 ? 'true' : 'false'}">${esc(label)}</button>`).join('')}</div>
  <div class="ctl">
    <button class="act primary" id="copy-q" type="button">세무사 질문서 복사</button>
    <button class="act" id="theme" type="button">다크</button>
    <button class="act" id="print" type="button">A4 PDF 인쇄</button>
  </div>
</header>

<div class="wrap">
  <section class="hero">
    <div>
      <div class="eyebrow">EXECUTIVE FINANCIAL &amp; TAX REPORT · ${esc(C.period)}</div>
      <h1>${esc(C.title)} 경영 리포트${C.sample ? '<span class="sample">가상 예시 데이터</span>' : ''}</h1>
      <div class="meta-row">${entityMeta}<span>작성일 ${esc(C.today)} · 오프라인 실행</span></div>
    </div>
    <div class="health-panel">
      <div class="gauge-box" id="ch-gauge"></div>
      <div>
        <div class="hm-title"><span>장부·증빙 정리 완성도</span><b>등급 ${esc(C.health.grade)}</b></div>
        <div class="sbars">
          <div class="sb-item"><div class="sb-hd"><span>증빙 확보</span><b>${C.health.parts.proof}/40</b></div><div class="sb-tr"><i style="width:${Math.round((C.health.parts.proof / 40) * 100)}%;background:#059669"></i></div></div>
          <div class="sb-item"><div class="sb-hd"><span>확인 해소</span><b>${C.health.parts.fix}/25</b></div><div class="sb-tr"><i style="width:${Math.round((C.health.parts.fix / 25) * 100)}%;background:#2563EB"></i></div></div>
          <div class="sb-item"><div class="sb-hd"><span>자료 완비</span><b>${C.health.parts.missing}/20</b></div><div class="sb-tr"><i style="width:${Math.round((C.health.parts.missing / 20) * 100)}%;background:#7C3AED"></i></div></div>
          <div class="sb-item"><div class="sb-hd"><span>법인간 대조</span><b>${C.health.parts.dual}/15</b></div><div class="sb-tr"><i style="width:${Math.round((C.health.parts.dual / 15) * 100)}%;background:#EA580C"></i></div></div>
        </div>
      </div>
    </div>
  </section>

  <section class="kpis" id="kpi-strip"></section>

  <nav class="nav-files no-print">
    <span class="nfl">연결 자료</span>
    <a href="index.html"><i style="background:#2563EB"></i>월 마감 페이지</a>
    <a href="대시보드_${encodeURIComponent(C.period)}.html"><i style="background:#0891B2"></i>12개월 대시보드</a>
    <a href="구글시트용_${encodeURIComponent(C.period)}.xlsx"><i style="background:#059669"></i>구글 시트용 엑셀 (.xlsx)</a>
    <a href="구글시트_올인원_${encodeURIComponent(C.period)}.gs"><i style="background:#7C3AED"></i>구글 시트 올인원 (.gs)</a>
    <a href="절세전략_세무사질문_${encodeURIComponent(C.period)}.md"><i style="background:#EA580C"></i>절세 전략서 (.md)</a>
  </nav>

  <div class="sec"><span class="snum" style="color:var(--blue)">01</span><h2>현금흐름 · 지출 시각화</h2><span class="sdesc">12개월 추이 · 카테고리 · 사업체 비교 · 부가세</span></div>
  <div class="grid">
    <section class="block w8"><h3>12개월 현금흐름 &amp; 순현금흐름</h3><p class="cap">월별 카드+계좌 지출(오렌지), 계좌 입금(블루), 순현금흐름(에메랄드 라인)</p><div class="chart" id="ch-flow"></div><p class="read" id="rd-flow"></p></section>
    <section class="block w4"><h3>이번 달 카테고리별 비중</h3><p class="cap">계정과목 제안 기준 상위 카테고리</p><div class="chart" id="ch-cat"></div><p class="read" id="rd-cat"></p></section>
    <section class="block w6"><h3>${C.entities.length > 1 ? '사업체별 월간 지출 비교 (개인 vs 법인)' : '결제 수단별 12개월 흐름'}</h3><p class="cap">${C.entities.length > 1 ? '개인사업자와 법인의 월별 지출 비중 변화' : '카드 · 계좌이체 · 현금영수증 추이'}</p><div class="chart sm" id="ch-ent"></div><p class="read" id="rd-ent"></p></section>
    <section class="block w6"><h3>부가세 자료상 그림</h3><p class="cap">매출세액(오렌지) · 매입세액(에메랄드) · 자료상 차액(인디고) · 참고치</p><div class="chart sm" id="ch-vat"></div><p class="read" id="rd-vat"></p></section>
  </div>

  <div class="sec"><span class="snum" style="color:var(--rose)">02</span><h2>이상 지출 · 고정 구독 내역</h2><span class="sdesc">직전 11개월 평균 대비 +40% 급등 · 고액 미증빙 · 정기결제</span></div>
  <div class="grid">
    <section class="block w7">
      <h3>이상 지출 · 증빙 우선 복구 감지</h3>
      <p class="cap">전월 평균 대비 급등 항목, 신규 30만원+ 거래처, 고액 미증빙 거래</p>
      ${C.anomalies.length ? `<table><thead><tr><th style="width:96px">구분</th><th>항목 및 감지 사유</th><th class="num" style="width:116px">금액</th></tr></thead><tbody>${C.anomalies.map((a) => {
        const m = anomMeta(a);
        const barW = Math.max(8, Math.round(((a.amount || 0) / maxAnomAmt) * 100));
        return `<tr><td><span class="st-dot" style="color:${m.col}"><i style="background:${m.dot}"></i>${esc(m.label)}</span></td><td><span class="item-title">${esc(a.title)}</span><span class="item-sub">${esc(a.detail)}</span></td><td class="num">${won(a.amount)}원<div class="mini-bar"><i style="width:${barW}%;background:${m.dot}"></i></div></td></tr>`;
      }).join('')}</tbody></table>` : '<p class="cap">이번 달 눈에 띄는 이상 급등이나 미증빙 경보가 없어요.</p>'}
    </section>
    <section class="block w5">
      <h3>고정 구독 · 반복 결제 (${C.kpi.subCount}개 · 연 ${won(C.kpi.subYearly)}원)</h3>
      <p class="cap">최근 6개월 중 3회 이상 반복 결제 · 해외 구독 포함</p>
      <div id="sub-table"></div>
    </section>
  </div>

  ${C.country === 'KR' ? `
  <div class="sec"><span class="snum" style="color:var(--violet)">03</span><h2>2026 공식 세율 구간 참고 시뮬레이터</h2><span class="sdesc">세무사 미팅 준비용 · 소득 배분 &amp; 기준선 시각화</span></div>
  <section class="block w12">
    <h3>개인사업자 + 1인 법인 소득 배분 구간 &amp; 4대보험 기준선 체크</h3>
    <p class="cap">슬라이더를 움직이면 2026년 공식 법령 기준(소득세법 제55조 · 법인세법 제55조 · 국민건강보험법 제69조 보수외 2,000만원 · 금융소득 2,000만원 · 노란우산 8,000만원)에 따른 구간과 기준선을 실시간으로 확인합니다.</p>
    <div class="sim-layout">
      <div class="sl-list">
        <div class="sl-item sl-blue"><div class="sl-head"><span>법인 대표 연 급여 (근로소득)</span><b id="v-sal"></b></div><input type="range" id="s-sal" min="0" max="15000" step="200" value="${C.simSeed.salaryMan}"></div>
        <div class="sl-item sl-orange"><div class="sl-head"><span>개인사업자 연간 예상 사업소득금액</span><b id="v-solo"></b></div><input type="range" id="s-solo" min="0" max="30000" step="200" value="${C.simSeed.soloMan}"></div>
        <div class="sl-item sl-violet"><div class="sl-head"><span>법인 연간 배당금 (금융소득)</span><b id="v-div"></b></div><input type="range" id="s-div" min="0" max="10000" step="200" value="${C.simSeed.divMan}"></div>
        <div class="mix-strip">
          <div class="mix-bar" id="mix-bar"></div>
          <div class="mix-leg" id="mix-leg"></div>
        </div>
        <p class="cap" style="margin:0">공식 근거: <a href="https://www.law.go.kr/법령/소득세법/제55조">소득세법 제55조</a> · <a href="https://www.law.go.kr/법령/법인세법/제55조">법인세법 제55조</a> · <a href="https://www.law.go.kr/법령/국민건강보험법/제69조">국민건강보험법 제69조</a> · <a href="https://www.law.go.kr/법령/소득세법/제14조">소득세법 제14조</a></p>
      </div>
      <div>
        <div class="chart sim" id="ch-sim"></div>
        <div class="status-ledger" id="sim-out"></div>
      </div>
    </div>
  </section>` : ''}

  ${dp ? `
  <div class="sec"><span class="snum" style="color:var(--cyan)">04</span><h2>개인사업자 ↔ 1인 법인 특수관계인 감사 보드</h2><span class="sdesc">세금계산서 ${dp.intercompanySection.invoices.length}건 · 무증빙 이체 ${dp.intercompanySection.transfersWithoutInvoice.length}건 · 대표 인출 ${dp.intercompanySection.directorDraws.length}건</span></div>
  <section class="block w12">
    <h3>개인↔법인 매출 세금계산서 5대 필수 서류 &amp; 자금 이동 점검</h3>
    <p class="cap">특수관계인 거래 부당행위계산부인 및 가지급금 리스크 점검 · 해외 플랫폼 입금 ${C.intercompany.foreignIncome.length}건 감지</p>
    <div class="docs5">${dp.intercompanySection.docsChecklist.map((d, i) => `<div class="doc5"><span class="dn" style="color:${['#2563EB', '#7C3AED', '#0891B2', '#EA580C', '#059669'][i % 5]}">0${i + 1}</span><b>${esc(d.title)}</b><span>${esc(d.detail)}</span></div>`).join('')}</div>
    ${dp.intercompanySection.invoices.length || dp.intercompanySection.transfersWithoutInvoice.length || dp.intercompanySection.directorDraws.length ? `<table><thead><tr><th style="width:140px">구분</th><th style="width:94px">날짜</th><th style="width:210px">흐름</th><th class="num" style="width:120px">금액</th><th>확인 내용</th></tr></thead><tbody>
      ${dp.intercompanySection.invoices.map((x) => `<tr><td><span class="st-dot" style="color:${x.status === 'matched' ? 'var(--emerald)' : 'var(--rose)'}"><i style="background:${x.status === 'matched' ? '#059669' : '#E11D48'}"></i>${x.status === 'matched' ? '세금계산서 일치' : '불일치 점검'}</span></td><td>${esc(x.date)}</td><td>${esc(x.fromName)} → ${esc(x.toName)}</td><td class="num">${won(x.amount)}원</td><td>${esc(x.note)}</td></tr>`).join('')}
      ${dp.intercompanySection.transfersWithoutInvoice.map((x) => `<tr><td><span class="st-dot" style="color:var(--orange)"><i style="background:#EA580C"></i>무증빙 이체 (${esc(x.flow)})</span></td><td>${esc(x.date)}</td><td>${esc(x.fromName)} → ${esc(x.toName)}</td><td class="num">${won(x.amount)}원</td><td>${esc(x.question)}</td></tr>`).join('')}
      ${dp.intercompanySection.directorDraws.map((x) => `<tr><td><span class="st-dot" style="color:${x.flagged ? 'var(--rose)' : 'var(--emerald)'}"><i style="background:${x.flagged ? '#E11D48' : '#059669'}"></i>${x.flagged ? '가지급금 주의' : '대표 인출'}</span></td><td>${esc(x.date)}</td><td>${esc(x.entityName)} → ${esc(x.desc)}</td><td class="num">${won(x.amount)}원</td><td>${esc(x.question)}</td></tr>`).join('')}
    </tbody></table>` : ''}
  </section>` : ''}

  <div class="sec"><span class="snum" style="color:var(--emerald)">${dp ? '05' : '04'}</span><h2>세무사 미팅 핵심 질문서 (${(st.accountantQuestions || []).length}개)</h2><span class="sdesc">공식 법령 근거 포함 · 우측 상단에서 전체 복사</span></div>
  <section class="block w12">
    <ol class="qs">${(st.accountantQuestions || []).map((q, i) => `<li><span class="qn">${String(i + 1).padStart(2, '0')}</span><span class="qt">${esc(q.topic)}</span><div class="qb">${esc(q.question)}${q.sources?.length ? `<small>근거: ${q.sources.map((s) => `<a href="${esc(s.url)}">${esc(s.name)}</a>`).join(' · ')}</small>` : ''}</div></li>`).join('')}</ol>
  </section>

  <footer class="foot"><b>참고 안내</b> · ${esc(C.note)}<br>세법 기준 파일 ${esc(st.rules?.file || '')} (공식 페이지 확인 ${esc(st.rules?.checked || '')})</footer>
</div>
<script>${echartsSource()}</script>
<script>
window.__CFO__=${jsonForScript(C)};
window.__COPY_Q__=${jsonForScript(copyQuestionsText)};
(function(){
  var C=window.__CFO__, scope='all', charts={};
  var won=function(n){return Math.round(n||0).toLocaleString('en-US');};
  var man=function(m){return m>=10000?(m/10000).toFixed(2)+'억원':m.toLocaleString('en-US')+'만원';};
  function pal(){
    var d=document.body.classList.contains('dark');
    return {
      bg:d?'#090D16':'#FFFFFF', ink:d?'#F8FAFC':'#0F172A', dim:d?'#94A3B8':'#64748B',
      line:d?'#1E293B':'#E2E8F0', track:d?'#131B2E':'#F1F5F9',
      tipBg:d?'#111827':'#FFFFFF', tipBd:d?'#334155':'#E2E8F0',
      blue:d?'#60A5FA':'#2563EB', orange:d?'#FB923C':'#F97316', emerald:d?'#34D399':'#10B981',
      violet:d?'#A78BFA':'#7C3AED', rose:d?'#FB7185':'#E11D48', cyan:d?'#22D3EE':'#06B6D4',
      pink:d?'#F472B6':'#EC4899', amber:d?'#FBBF24':'#EAB308', indigo:d?'#818CF8':'#4F46E5'
    };
  }
  function mk(id){var el=document.getElementById(id); if(!el) return null; if(charts[id]) charts[id].dispose(); charts[id]=echarts.init(el); return charts[id];}
  function sparkSvg(vals, col){
    if(!vals||vals.length<2) return '';
    var mx=Math.max.apply(null,vals.concat([1])), mn=Math.min.apply(null,vals.concat([0])), rng=Math.max(1,mx-mn);
    var pts=vals.map(function(v,i){var x=(i/(vals.length-1))*160, y=22-((v-mn)/rng)*18; return x.toFixed(1)+','+y.toFixed(1);});
    return '<svg class="spark" viewBox="0 0 160 24" preserveAspectRatio="none"><polyline fill="none" stroke="'+col+'" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="'+pts.join(' ')+'"/></svg>';
  }

  function renderGauge(){
    var P=pal(), g=mk('ch-gauge'); if(!g) return;
    var s=C.health.score, col=s>=85?P.emerald:s>=70?P.blue:P.amber;
    g.setOption({
      series:[{
        type:'gauge', startAngle:210, endAngle:-30, min:0, max:100, radius:'94%', center:['50%','56%'],
        progress:{show:true,width:9,roundCap:true,itemStyle:{color:col}},
        pointer:{show:false}, axisTick:{show:false}, splitLine:{show:false}, axisLabel:{show:false},
        axisLine:{roundCap:true,lineStyle:{width:9,color:[[1,P.track]]}},
        detail:{valueAnimation:true,offsetCenter:[0,'8%'],formatter:'{value}',fontSize:26,fontWeight:800,color:P.ink},
        title:{offsetCenter:[0,'44%'],fontSize:11,color:P.dim},
        data:[{value:s,name:'/ 100'}]
      }]
    });
  }

  function render(){
    var D=C.scopes[scope]||C.scopes.all, P=pal();
    renderGauge();
    var net=D.kpi.income-D.kpi.total;
    var delta=D.kpi.prev?Math.round(((D.kpi.total-D.kpi.prev)/D.kpi.prev)*1000)/10:0;
    var spOut=sparkSvg(D.monthly.map(function(x){return x.total;}), P.orange);
    var spIn=sparkSvg(D.monthly.map(function(x){return x.income;}), P.blue);
    document.getElementById('kpi-strip').innerHTML=[
      {k:'이번 달 지출',tag:D.kpi.prev?((delta>=0?'+':'')+delta+'%'):'',tagCol:delta>0?P.orange:P.emerald,v:won(D.kpi.total)+'원',s:'12개월 월평균 '+won(Math.round(D.kpi.year/Math.max(1,D.monthly.length)))+'원',extra:spOut},
      {k:'이번 달 계좌 입금',tag:'입금',tagCol:P.blue,v:won(D.kpi.income)+'원',s:'내부이체 제외 합계',extra:spIn},
      {k:'순현금흐름',tag:net>=0?'흑자':'적자',tagCol:net>=0?P.emerald:P.rose,v:(net>=0?'+':'')+won(net)+'원',s:net>=0?'입금이 지출보다 많아요':'지출이 입금보다 많아요',c:net>=0?'pos':'neg'},
      {k:'증빙 커버리지',tag:D.kpi.missedCount+'건 미확보',tagCol:D.kpi.coverage>=85?P.cyan:P.amber,v:D.kpi.coverage+'%',s:'미증빙 '+won(D.kpi.missedSum)+'원',extra:'<div class="kbar"><i style="width:'+Math.min(100,D.kpi.coverage)+'%;background:'+(D.kpi.coverage>=85?P.cyan:P.amber)+'"></i></div>'},
      {k:'다음 신고 일정',tag:D.kpi.next?D.kpi.next.date.slice(5):'',tagCol:P.violet,v:D.kpi.next?'D-'+D.kpi.next.dday:'없음',s:D.kpi.next?D.kpi.next.entityName+' · '+D.kpi.next.title:'등록된 일정 없음',c:'col-v'},
    ].map(function(x){return '<div class="kpi"><div class="kh"><span class="kk">'+x.k+'</span>'+(x.tag?'<span class="ktag" style="color:'+x.tagCol+'">'+x.tag+'</span>':'')+'</div><div class="kv '+(x.c||'')+'">'+x.v+'</div><div class="ks">'+x.s+'</div>'+(x.extra||'')+'</div>';}).join('');

    var tip={backgroundColor:P.tipBg,borderColor:P.tipBd,borderWidth:1,textStyle:{color:P.ink,fontSize:12.5}};

    // Chart 1: 12-Month Cashflow
    var c1=mk('ch-flow');
    if(c1) c1.setOption({
      tooltip:Object.assign({trigger:'axis'},tip),
      legend:{bottom:0,icon:'circle',itemWidth:8,itemHeight:8,textStyle:{color:P.dim,fontSize:12}},
      grid:{left:54,right:14,top:16,bottom:46},
      xAxis:{type:'category',data:D.monthly.map(function(x){return x.m.slice(2);}),axisLabel:{color:P.dim},axisLine:{lineStyle:{color:P.line}},axisTick:{show:false}},
      yAxis:{type:'value',axisLabel:{color:P.dim,formatter:function(v){return Math.round(v/10000)+'만';}},splitLine:{lineStyle:{color:P.line,type:'dashed'}}},
      series:[
        {name:'지출',type:'bar',barMaxWidth:17,itemStyle:{color:P.orange,borderRadius:[3,3,0,0]},data:D.monthly.map(function(x){return x.total;})},
        {name:'입금',type:'bar',barMaxWidth:17,itemStyle:{color:P.blue,borderRadius:[3,3,0,0]},data:D.monthly.map(function(x){return x.income;})},
        {name:'순현금흐름',type:'line',smooth:true,symbolSize:6,lineStyle:{width:2.5,color:P.emerald},itemStyle:{color:P.emerald},areaStyle:{color:P.emerald,opacity:.07},data:D.monthly.map(function(x){return x.income-x.total;})}
      ]
    });
    document.getElementById('rd-flow').textContent=D.read.trend;

    // Chart 2: Category Donut with Center Total
    var c2=mk('ch-cat');
    if(c2) c2.setOption({
      tooltip:Object.assign({trigger:'item',formatter:'{b}: {c}원 ({d}%)'},tip),
      legend:{bottom:0,type:'scroll',icon:'circle',itemWidth:8,itemHeight:8,textStyle:{color:P.dim,fontSize:11.5}},
      color:[P.blue,P.orange,P.emerald,P.violet,P.pink,P.cyan,P.amber],
      title:{text:Math.round(D.kpi.total/10000).toLocaleString('en-US')+'만',subtext:'이번 달 지출',left:'center',top:'34%',textStyle:{fontSize:20,fontWeight:800,color:P.ink},subtextStyle:{fontSize:11,color:P.dim}},
      series:[{
        type:'pie',radius:['54%','78%'],center:['50%','43%'],
        itemStyle:{borderRadius:4,borderColor:P.bg,borderWidth:2},
        label:{show:false},
        data:D.cats.slice(0,7).map(function(x){return {name:x.cat,value:x.amount};})
      }]
    });
    document.getElementById('rd-cat').textContent=D.read.cat;

    // Chart 3: Entities or Methods
    var c3=mk('ch-ent');
    if(c3){
      var multi=scope==='all' && C.entities.length>1;
      var series=multi
        ? C.entities.map(function(e,i){return {name:e.name,type:'bar',stack:'s',barMaxWidth:20,itemStyle:{color:[P.orange,P.blue,P.emerald][i%3],borderRadius:i===C.entities.length-1?[3,3,0,0]:[0,0,0,0]},data:D.monthly.map(function(x){return x.byEntity[e.id]||0;})};})
        : ['카드','계좌이체','현금영수증'].map(function(m,i){return {name:m,type:'bar',stack:'s',barMaxWidth:20,itemStyle:{color:[P.blue,P.violet,P.emerald][i],borderRadius:i===2?[3,3,0,0]:[0,0,0,0]},data:D.monthly.map(function(x){return x.byMethod[m]||0;})};});
      c3.setOption({
        tooltip:Object.assign({trigger:'axis'},tip),
        legend:{bottom:0,icon:'circle',itemWidth:8,itemHeight:8,textStyle:{color:P.dim,fontSize:12}},
        grid:{left:54,right:14,top:14,bottom:46},
        xAxis:{type:'category',data:D.monthly.map(function(x){return x.m.slice(2);}),axisLabel:{color:P.dim},axisLine:{lineStyle:{color:P.line}},axisTick:{show:false}},
        yAxis:{type:'value',axisLabel:{color:P.dim,formatter:function(v){return Math.round(v/10000)+'만';}},splitLine:{lineStyle:{color:P.line,type:'dashed'}}},
        series:series
      });
    }
    document.getElementById('rd-ent').textContent=scope==='all'&&C.entities.length>1?D.read.ent:D.read.method;

    // Chart 4: VAT Picture
    var c4=mk('ch-vat');
    if(c4) c4.setOption({
      tooltip:Object.assign({trigger:'axis'},tip),
      legend:{bottom:0,icon:'circle',itemWidth:8,itemHeight:8,textStyle:{color:P.dim,fontSize:12}},
      grid:{left:54,right:14,top:14,bottom:46},
      xAxis:{type:'category',data:D.vat.map(function(v){return v.entityName;}),axisLabel:{color:P.dim},axisLine:{lineStyle:{color:P.line}},axisTick:{show:false}},
      yAxis:{type:'value',axisLabel:{color:P.dim,formatter:function(v){return Math.round(v/10000)+'만';}},splitLine:{lineStyle:{color:P.line,type:'dashed'}}},
      series:[
        {name:'매출세액',type:'bar',barMaxWidth:26,itemStyle:{color:P.orange,borderRadius:[3,3,0,0]},data:D.vat.map(function(v){return v.sales;})},
        {name:'매입세액',type:'bar',barMaxWidth:26,itemStyle:{color:P.emerald,borderRadius:[3,3,0,0]},data:D.vat.map(function(v){return v.invoices+v.cardCash;})},
        {name:'자료상 차액',type:'bar',barMaxWidth:26,itemStyle:{color:P.indigo,borderRadius:[3,3,0,0]},data:D.vat.map(function(v){return v.net;})}
      ]
    });
    document.getElementById('rd-vat').textContent=(D.read.vat||[]).join(' / ');

    // Subscriptions Ledger with Inline Proportion Bars
    var stEl=document.getElementById('sub-table');
    if(stEl){
      var mxSub=Math.max.apply(null,[1].concat(D.subs.map(function(s){return s.yearly;})));
      stEl.innerHTML=D.subs.length
        ? '<table><thead><tr><th>가맹점</th><th class="num">월</th><th class="num">연 환산</th><th class="num">다음</th></tr></thead><tbody>'+D.subs.slice(0,7).map(function(s){
          var w=Math.max(6,Math.round((s.yearly/mxSub)*100));
          return '<tr><td><span class="item-title" style="display:inline">'+s.name+'</span>'+(s.foreign?'<span class="tag-fx">해외</span>':'')+'</td><td class="num">'+won(s.monthly)+'원</td><td class="num">'+won(s.yearly)+'원<div class="mini-bar"><i style="width:'+w+'%;background:'+(s.foreign?P.violet:P.blue)+'"></i></div></td><td class="num" style="color:var(--dim);font-weight:500">'+s.next.slice(5)+'</td></tr>';
        }).join('')+'</tbody></table>'
        : '<p class="cap">반복 구독 결제가 아직 감지되지 않았어요.</p>';
    }
  }

  // Interactive 2026 Official Tax-Bracket Simulator with Live Visual Threshold Chart
  function updateSim(){
    var sSal=document.getElementById('s-sal'); if(!sSal) return;
    var P=pal();
    var sal=+sSal.value, solo=+document.getElementById('s-solo').value, div=+document.getElementById('s-div').value;
    document.getElementById('v-sal').textContent=man(sal);
    document.getElementById('v-solo').textContent=man(solo);
    document.getElementById('v-div').textContent=man(div);
    var tot=Math.max(1,sal+solo+div);
    var pSal=Math.round((sal/tot)*100), pSolo=Math.round((solo/tot)*100), pDiv=Math.max(0,100-pSal-pSolo);
    var mb=document.getElementById('mix-bar'), ml=document.getElementById('mix-leg');
    if(mb) mb.innerHTML='<div style="width:'+pSal+'%;background:'+P.blue+'"></div><div style="width:'+pSolo+'%;background:'+P.orange+'"></div><div style="width:'+pDiv+'%;background:'+P.violet+'"></div>';
    if(ml) ml.innerHTML='<span><i style="background:'+P.blue+'"></i>급여 '+pSal+'%</span><span><i style="background:'+P.orange+'"></i>개인사업 '+pSolo+'%</span><span><i style="background:'+P.violet+'"></i>배당 '+pDiv+'%</span>';

    var divInGlobal=div>2000?div:0;
    var combined=sal+solo+divInGlobal;
    var bracket=combined<=1400?'6%':combined<=5000?'15%':combined<=8800?'24%':combined<=15000?'35%':combined<=30000?'38%':combined<=50000?'40%':combined<=100000?'42%':'45%';
    var extraNhis=solo+div;
    var overNhis=sal>0 && extraNhis>2000;
    var yuCorp=sal>0 && sal<=8000;

    // Live Visual Threshold Chart (ECharts)
    var cs=mk('ch-sim');
    if(cs){
      var maxX=Math.max(10000, combined, extraNhis, sal, div)+1800;
      cs.setOption({
        tooltip:{trigger:'axis',axisPointer:{type:'shadow'},backgroundColor:P.tipBg,borderColor:P.tipBd,borderWidth:1,textStyle:{color:P.ink,fontSize:12}},
        grid:{left:108,right:56,top:30,bottom:28},
        xAxis:{type:'value',max:maxX,axisLabel:{color:P.dim,fontSize:11,formatter:function(v){return v>=10000?(v/10000).toFixed(1)+'억':v+'만';}},splitLine:{lineStyle:{color:P.line,type:'dashed'}}},
        yAxis:{type:'category',inverse:true,data:['종합소득 합산','건보 보수외 소득','법인 대표 급여','금융소득(배당)'],axisLabel:{color:P.ink,fontSize:12,fontWeight:600},axisLine:{lineStyle:{color:P.line}},axisTick:{show:false}},
        series:[{
          type:'bar',barWidth:16,
          label:{show:true,position:'right',color:P.ink,fontSize:11.5,fontWeight:700,formatter:function(p){return man(p.value);}},
          data:[
            {value:combined,itemStyle:{color:combined>8800?P.rose:P.indigo,borderRadius:[0,3,3,0]}},
            {value:extraNhis,itemStyle:{color:overNhis?P.rose:P.emerald,borderRadius:[0,3,3,0]}},
            {value:sal,itemStyle:{color:P.blue,borderRadius:[0,3,3,0]}},
            {value:div,itemStyle:{color:div>2000?P.rose:P.violet,borderRadius:[0,3,3,0]}}
          ],
          markLine:{
            symbol:'none',
            label:{fontSize:11,fontWeight:700,formatter:'{b}',position:'start',distance:6},
            lineStyle:{type:'dashed',width:1.5},
            data:[
              {xAxis:2000,name:'2천만 기준',lineStyle:{color:P.orange},label:{color:P.orange}},
              {xAxis:8800,name:'8,800만 (35%)',lineStyle:{color:P.rose},label:{color:P.rose}}
            ]
          }
        }]
      });
    }

    document.getElementById('sim-out').innerHTML=[
      {k:'종합소득 합산 참고 구간 (소득세법 제55조)',v:'최고 '+bracket+' 구간',col:combined>8800?P.rose:P.indigo,d:'급여 '+man(sal)+' + 개인사업 '+man(solo)+(divInGlobal?' + 배당 '+man(div):' (배당 2천만 이하 분리과세)')},
      {k:'직장가입자 건보 보수외 소득 (연 2,000만원)',v:sal>0?(overNhis?'기준 초과 (+'+man(extraNhis-2000)+')':'2,000만원 이하'):'법인 급여 없음 (지역가입자)',col:overNhis?P.rose:P.emerald,d:'국민건강보험법 제69조: 보수외 소득(개인사업+배당) 연 2,000만원 초과 시 추가 보험료'},
      {k:'금융소득 종합과세 기준 (연 2,000만원)',v:div<=2000?'분리과세 구간 (15.4%)':'종합과세 합산 대상',col:div>2000?P.rose:P.emerald,d:'소득세법 제14조 · 제56조 (배당세액공제 여부는 세무사님 확인)'},
      {k:'법인 대표 노란우산 · 법인세 구간 참고',v:yuCorp?'노란우산 총급여 요건 충족':'총급여 8천만원 기준 확인',col:yuCorp?P.emerald:P.amber,d:'조특법 제86조의3 (법인대표 총급여 8천만 이하) · 법인세 2억 이하 10%(소규모 성실법인 예외)'}
    ].map(function(c){return '<div class="sl-row"><div class="sk"><i style="background:'+c.col+'"></i>'+c.k+'</div><div class="sv" style="color:'+c.col+'">'+c.v+'</div><div class="sd">'+c.d+'</div></div>';}).join('');
  }

  document.querySelectorAll('.tabs button').forEach(function(b){b.onclick=function(){scope=b.dataset.scope;document.querySelectorAll('.tabs button').forEach(function(x){x.setAttribute('aria-selected',String(x===b));});render();};});
  ['s-sal','s-solo','s-div'].forEach(function(id){var el=document.getElementById(id); if(el) el.oninput=updateSim;});
  document.getElementById('theme').onclick=function(){document.body.classList.toggle('dark');this.textContent=document.body.classList.contains('dark')?'밝게':'다크';render();updateSim();};
  document.getElementById('print').onclick=function(){var wasDark=document.body.classList.contains('dark');if(wasDark){document.body.classList.remove('dark');render();updateSim();}setTimeout(function(){window.print();if(wasDark){document.body.classList.add('dark');render();updateSim();}},180);};
  document.getElementById('copy-q').onclick=function(){var btn=this;navigator.clipboard.writeText(window.__COPY_Q__).then(function(){btn.textContent='복사 완료!';setTimeout(function(){btn.textContent='세무사 질문서 복사';},1800);});};
  window.addEventListener('resize',function(){Object.values(charts).forEach(function(ch){ch&&ch.resize();});});
  render();
  updateSim();
})();
</script></body></html>`;
}

export function writeCfoReport(ws, periodText, closeResult, {today = new Date().toISOString().slice(0, 10)} = {}) {
  const C = buildCfoData(ws, periodText, closeResult, {today});
  const dir = path.join(paths(ws).out, C.period);
  fs.mkdirSync(dir, {recursive: true});
  const file = path.join(dir, `경영리포트_${C.period}.html`);
  fs.writeFileSync(file, cfoHtml(C));
  return {file, data: C};
}
