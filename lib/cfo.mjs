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
  const entityBadges = C.entities.map((e, i) => {
    const cls = ['eb-0', 'eb-1', 'eb-2'][i % 3];
    return `<span class="ebadge ${cls}"><i></i>${esc(e.name)} <small>${esc(e.typeKo)}</small></span>`;
  }).join('');
  const gradeTone = C.health.score >= 85 ? 'g-ok' : C.health.score >= 70 ? 'g-blue' : 'g-warn';
  const anomKind = (a) => a.type === 'proof' ? {cls: 'a-rose', tag: '증빙 우선 복구'} : a.type === 'new-merchant' ? {cls: 'a-violet', tag: '신규 고액 거래처'} : {cls: 'a-amber', tag: a.severity === 'high' ? '지출 급등 경보' : '지출 증가 감지'};

  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(C.title)} 경영 리포트 · ${esc(C.period)}</title>
<style>
:root{
  --bg:#FFFFFF;--surface:#F8FAFC;--surface2:#F1F5F9;--card:#FFFFFF;
  --ink:#0F172A;--ink2:#334155;--dim:#64748B;--line:#E2E8F0;--line2:#CBD5E1;
  --blue:#2563EB;--blue-bg:#EFF6FF;--blue-bd:#BFDBFE;
  --emerald:#059669;--emerald-bg:#ECFDF5;--emerald-bd:#A7F3D0;
  --amber:#D97706;--amber-bg:#FFFBEB;--amber-bd:#FDE68A;
  --orange:#EA580C;--orange-bg:#FFF7ED;--orange-bd:#FED7AA;
  --rose:#E11D48;--rose-bg:#FFF1F2;--rose-bd:#FECDD3;
  --violet:#7C3AED;--violet-bg:#F5F3FF;--violet-bd:#DDD6FE;
  --cyan:#0891B2;--cyan-bg:#ECFEFF;--cyan-bd:#A5F3FC;
  --shadow:0 1px 2px rgba(15,23,42,.04),0 6px 20px rgba(15,23,42,.04);
}
body.dark{
  --bg:#0B1120;--surface:#111827;--surface2:#1E293B;--card:#111827;
  --ink:#F8FAFC;--ink2:#CBD5E1;--dim:#94A3B8;--line:#1E293B;--line2:#334155;
  --blue:#60A5FA;--blue-bg:rgba(37,99,235,.16);--blue-bd:rgba(96,165,250,.35);
  --emerald:#34D399;--emerald-bg:rgba(5,150,105,.16);--emerald-bd:rgba(52,211,153,.35);
  --amber:#FBBF24;--amber-bg:rgba(217,119,6,.16);--amber-bd:rgba(251,191,36,.35);
  --orange:#FB923C;--orange-bg:rgba(234,88,12,.16);--orange-bd:rgba(251,146,60,.35);
  --rose:#FB7185;--rose-bg:rgba(225,29,72,.16);--rose-bd:rgba(251,113,133,.35);
  --violet:#A78BFA;--violet-bg:rgba(124,58,237,.16);--violet-bd:rgba(167,139,250,.35);
  --cyan:#22D3EE;--cyan-bg:rgba(8,145,178,.16);--cyan-bd:rgba(34,211,238,.35);
  --shadow:0 1px 3px rgba(0,0,0,.35);
}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;word-break:keep-all;overflow-wrap:anywhere;background:var(--bg);color:var(--ink);font:400 14.5px/1.6 -apple-system,"SF Pro Text","Pretendard","Apple SD Gothic Neo","Noto Sans KR",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
a{color:var(--blue);text-decoration:none}a:hover{text-decoration:underline}
.rainbow-bar{height:4px;background:linear-gradient(90deg,#2563EB 0%,#7C3AED 28%,#EC4899 52%,#F97316 76%,#10B981 100%)}
.top{position:sticky;top:0;z-index:30;backdrop-filter:blur(14px);background:rgba(255,255,255,.92);border-bottom:1px solid var(--line);padding:12px 24px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
body.dark .top{background:rgba(11,17,32,.90)}
.doc-id{display:flex;align-items:center;gap:10px;font-size:13.5px;color:var(--dim);font-weight:500}
.doc-id b{color:var(--ink);font-weight:700}
.color-dots{display:inline-flex;gap:4px;align-items:center}.color-dots i{width:7px;height:7px;border-radius:50%;display:block}
.ctl{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.tabs{display:inline-flex;background:var(--surface2);border:1px solid var(--line);border-radius:99px;padding:3px}
.tabs button{border:0;background:transparent;color:var(--dim);font:inherit;font-size:12.5px;padding:5px 13px;border-radius:99px;cursor:pointer;font-weight:500;transition:all .15s}
.tabs button[aria-selected="true"]{background:var(--card);color:var(--blue);font-weight:700;box-shadow:0 1px 3px rgba(15,23,42,.12)}
.btn{border:1px solid var(--line);background:var(--card);color:var(--ink2);font:inherit;font-size:12.5px;font-weight:600;padding:6px 13px;border-radius:99px;cursor:pointer;display:inline-flex;align-items:center;gap:6px;transition:all .15s}
.btn:hover{border-color:var(--line2);background:var(--surface)}.btn.primary{background:var(--blue);border-color:var(--blue);color:#FFFFFF}.btn.primary:hover{filter:brightness(1.06)}
.wrap{position:relative;max-width:1240px;margin:0 auto;padding:28px 24px 80px}
.hero{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:24px;align-items:center;padding-bottom:26px;border-bottom:1px solid var(--line)}
.kicker{display:inline-flex;align-items:center;gap:8px;font-size:11.5px;letter-spacing:.14em;text-transform:uppercase;color:var(--blue);background:var(--blue-bg);border:1px solid var(--blue-bd);border-radius:99px;padding:3px 11px;font-weight:700}
h1{font-weight:800;font-size:clamp(30px,4.4vw,46px);line-height:1.12;margin:12px 0 10px;letter-spacing:-.025em;color:var(--ink)}
h1 em{font-style:normal;background:linear-gradient(90deg,#2563EB,#7C3AED);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text}
.meta-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px}
.ebadge{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;padding:4px 11px;border-radius:99px;border:1px solid var(--line)}
.ebadge i{width:7px;height:7px;border-radius:50%}.ebadge small{font-weight:500;opacity:.8}
.eb-0{background:var(--orange-bg);border-color:var(--orange-bd);color:var(--orange)}.eb-0 i{background:var(--orange)}
.eb-1{background:var(--blue-bg);border-color:var(--blue-bd);color:var(--blue)}.eb-1 i{background:var(--blue)}
.eb-2{background:var(--emerald-bg);border-color:var(--emerald-bd);color:var(--emerald)}.eb-2 i{background:var(--emerald)}
.sub-meta{color:var(--dim);font-size:12.5px;margin-left:4px}
.sample{display:inline-block;margin-left:10px;font-size:11.5px;font-weight:700;color:var(--amber);background:var(--amber-bg);border:1px solid var(--amber-bd);border-radius:99px;padding:3px 10px;vertical-align:middle;letter-spacing:0;-webkit-text-fill-color:var(--amber)}
.score{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:18px 20px;box-shadow:var(--shadow)}
.score-top{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.score .sk{font-size:12px;font-weight:600;color:var(--dim)}
.score .grade{font-size:12px;font-weight:800;padding:2px 9px;border-radius:99px}
.g-ok{background:var(--emerald-bg);color:var(--emerald);border:1px solid var(--emerald-bd)}
.g-blue{background:var(--blue-bg);color:var(--blue);border:1px solid var(--blue-bd)}
.g-warn{background:var(--amber-bg);color:var(--amber);border:1px solid var(--amber-bd)}
.score .sn{font-size:38px;font-weight:800;color:var(--ink);line-height:1.1;margin:6px 0 12px;font-variant-numeric:tabular-nums;letter-spacing:-.02em}.score .sn small{font-size:15px;font-weight:500;color:var(--dim)}
.sbars{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 12px}
.sb-item{font-size:11.5px;color:var(--dim)}.sb-hd{display:flex;justify-content:space-between;margin-bottom:3px}.sb-hd b{color:var(--ink2);font-weight:700;font-variant-numeric:tabular-nums}
.sb-tr{height:5px;background:var(--surface2);border-radius:99px;overflow:hidden}.sb-tr i{display:block;height:100%;border-radius:99px}
.kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;margin:22px 0 10px}
.kpi{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:16px 16px 14px;position:relative;overflow:hidden;box-shadow:var(--shadow)}
.kpi:before{content:"";position:absolute;top:0;left:0;right:0;height:3.5px;background:var(--accent,var(--blue))}
.kpi .kh{display:flex;justify-content:space-between;align-items:center;gap:6px}
.kpi .kk{font-size:12px;font-weight:600;color:var(--dim)}
.kpi .kdot{width:8px;height:8px;border-radius:50%;background:var(--accent,var(--blue))}
.kpi .kv{font-size:23px;font-weight:800;font-variant-numeric:tabular-nums;margin:7px 0 4px;letter-spacing:-.02em;color:var(--ink)}
.kpi .ks{font-size:12px;color:var(--dim)}
.kpi .kbar{margin-top:8px;height:5px;border-radius:99px;background:var(--surface2);overflow:hidden}.kpi .kbar i{display:block;height:100%;border-radius:99px;background:var(--accent)}
.pos{color:var(--emerald)!important}.neg{color:var(--rose)!important}.accent-v{color:var(--violet)!important}
.bar-links{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0 28px}
.pill-link{display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border-radius:12px;border:1px solid var(--line);background:var(--surface);color:var(--ink2);font-size:12.5px;transition:all .15s}
.pill-link:hover{background:var(--card);border-color:var(--pcol,var(--blue));text-decoration:none;box-shadow:0 2px 8px rgba(15,23,42,.06)}
.pill-link i{width:8px;height:8px;border-radius:50%;background:var(--pcol,var(--blue));flex-shrink:0}
.pill-link b{color:var(--ink);font-weight:700}
.sec{display:flex;align-items:center;gap:10px;font-size:19px;font-weight:800;margin:40px 0 14px;padding-bottom:10px;border-bottom:1px solid var(--line);letter-spacing:-.015em;color:var(--ink)}
.sec .snum{font-size:11.5px;font-weight:800;padding:3px 9px;border-radius:8px;font-family:"SF Mono",Menlo,monospace;letter-spacing:.04em}
.sn-blue{background:var(--blue-bg);color:var(--blue);border:1px solid var(--blue-bd)}
.sn-rose{background:var(--rose-bg);color:var(--rose);border:1px solid var(--rose-bd)}
.sn-violet{background:var(--violet-bg);color:var(--violet);border:1px solid var(--violet-bd)}
.sn-cyan{background:var(--cyan-bg);color:var(--cyan);border:1px solid var(--cyan-bd)}
.sn-emerald{background:var(--emerald-bg);color:var(--emerald);border:1px solid var(--emerald-bd)}
.grid{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:20px 22px;box-shadow:var(--shadow)}
.w12{grid-column:span 12}.w8{grid-column:span 8}.w7{grid-column:span 7}.w6{grid-column:span 6}.w5{grid-column:span 5}.w4{grid-column:span 4}
.card h3{margin:0 0 4px;font-size:16px;font-weight:700;color:var(--ink)}.card .cap{margin:0 0 14px;font-size:12.5px;color:var(--dim)}
.chart{width:100%;height:290px}.chart.sm{height:250px}
.read{margin:12px 0 0;padding:10px 13px;border-radius:10px;background:var(--surface);border:1px solid var(--line);font-size:12.5px;color:var(--ink2)}
.anoms{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:10px}
.anom{border:1px solid var(--line);border-left:4px solid var(--amber);border-radius:14px;padding:13px 15px;background:var(--surface)}
.anom.a-rose{background:var(--rose-bg);border-color:var(--rose-bd);border-left-color:var(--rose)}
.anom.a-amber{background:var(--amber-bg);border-color:var(--amber-bd);border-left-color:var(--amber)}
.anom.a-violet{background:var(--violet-bg);border-color:var(--violet-bd);border-left-color:var(--violet)}
.anom .atag{display:inline-block;font-size:11px;font-weight:700;padding:1px 8px;border-radius:99px;margin-bottom:6px;background:var(--card)}
.anom.a-rose .atag{color:var(--rose)}.anom.a-amber .atag{color:var(--amber)}.anom.a-violet .atag{color:var(--violet)}
.anom b{display:block;font-weight:700;font-size:14px;margin-bottom:4px;color:var(--ink)}.anom p{margin:0;font-size:12.5px;color:var(--ink2)}
/* Interactive 2026 Official Tax Bracket Simulator */
.sim-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.18fr);gap:22px;align-items:start}
.sl-row{margin-bottom:16px;padding:12px 14px;border-radius:14px;background:var(--surface);border:1px solid var(--line)}
.sl-head{display:flex;justify-content:space-between;align-items:center;font-size:13px;font-weight:600;margin-bottom:8px;color:var(--ink2)}
.sl-head b{font-size:14.5px;font-weight:800;font-variant-numeric:tabular-nums}
.sl-blue b{color:var(--blue)}.sl-blue input[type=range]{accent-color:var(--blue)}
.sl-orange b{color:var(--orange)}.sl-orange input[type=range]{accent-color:var(--orange)}
.sl-violet b{color:var(--violet)}.sl-violet input[type=range]{accent-color:var(--violet)}
input[type=range]{width:100%;cursor:pointer;height:6px}
.mix-bar{display:flex;height:10px;border-radius:99px;overflow:hidden;background:var(--surface2);margin:6px 0 8px}
.mix-leg{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:var(--dim);margin-bottom:8px}.mix-leg span{display:inline-flex;align-items:center;gap:5px}.mix-leg i{width:8px;height:8px;border-radius:50%}
.sim-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.scard{background:var(--surface);border:1px solid var(--line);border-top:3px solid var(--blue);border-radius:14px;padding:14px 15px}
.scard.alert{background:var(--rose-bg);border-color:var(--rose-bd);border-top-color:var(--rose)}
.scard.good{background:var(--emerald-bg);border-color:var(--emerald-bd);border-top-color:var(--emerald)}
.scard.violet{background:var(--violet-bg);border-color:var(--violet-bd);border-top-color:var(--violet)}
.scard .sk{font-size:11.5px;font-weight:600;color:var(--dim)}.scard .sv{font-size:19px;font-weight:800;margin:5px 0 4px;font-variant-numeric:tabular-nums;color:var(--ink)}.scard .sd{font-size:12px;color:var(--ink2)}
.docs5{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:10px;margin-top:10px}
.doc5{background:var(--surface);border:1px solid var(--line);border-top:3px solid var(--dcol,var(--blue));border-radius:14px;padding:13px 14px}
.doc5 b{color:var(--dcol,var(--blue));font-size:13px;font-weight:700;display:block;margin-bottom:5px}.doc5 span{font-size:12px;color:var(--ink2)}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{padding:9px 10px;border-bottom:1px solid var(--line);text-align:left}
th{color:var(--dim);font-weight:700;font-size:11.5px;background:var(--surface);letter-spacing:.02em}
tr:hover td{background:var(--surface)}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;font-weight:600}
.badge{display:inline-block;padding:3px 9px;border-radius:99px;font-size:11.5px;font-weight:700}
.b-high{background:var(--rose-bg);color:var(--rose);border:1px solid var(--rose-bd)}
.b-med{background:var(--amber-bg);color:var(--amber);border:1px solid var(--amber-bd)}
.b-ok{background:var(--emerald-bg);color:var(--emerald);border:1px solid var(--emerald-bd)}
.b-violet{background:var(--violet-bg);color:var(--violet);border:1px solid var(--violet-bd)}
.qs{list-style:none;padding:0;margin:6px 0 0;counter-reset:qnum}
.qs li{position:relative;padding:11px 0 11px 38px;border-bottom:1px solid var(--line);font-size:13.5px;color:var(--ink)}
.qs li:before{counter-increment:qnum;content:counter(qnum);position:absolute;left:0;top:11px;width:24px;height:24px;border-radius:50%;background:var(--blue-bg);color:var(--blue);border:1px solid var(--blue-bd);font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center}
.qs .qtag{display:inline-block;font-size:11.5px;font-weight:700;color:var(--violet);background:var(--violet-bg);padding:1px 8px;border-radius:6px;margin-right:6px}
.qs small{display:block;color:var(--dim);font-size:12px;margin-top:4px}
.foot{margin-top:44px;border:1px solid var(--line);border-radius:16px;padding:16px 20px;background:var(--surface);font-size:12.5px;color:var(--dim)}
.foot b{color:var(--ink)}
@media (max-width:960px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.w8,.w7,.w6,.w5,.w4{grid-column:span 12}.sim-grid{grid-template-columns:1fr}.hero{grid-template-columns:1fr}}
@media print{.top,.bar-links,.no-print{display:none!important}body{background:#fff!important;color:#0F172A!important}.wrap{padding:0;max-width:none}.card,.kpi,.scard,.anom,.score{break-inside:avoid;box-shadow:none!important}.sec{break-after:avoid}}
</style></head><body>
<div class="rainbow-bar"></div>
<header class="top">
  <div class="doc-id"><span class="color-dots"><i style="background:#2563EB"></i><i style="background:#10B981"></i><i style="background:#F97316"></i><i style="background:#7C3AED"></i></span><b>${esc(C.title)} 경영 리포트</b></div>
  <div class="ctl">
    <div class="tabs" role="tablist">${tabs.map(([id, label], i) => `<button role="tab" data-scope="${esc(id)}" aria-selected="${i === 0 ? 'true' : 'false'}">${esc(label)}</button>`).join('')}</div>
    <button class="btn primary" id="copy-q" type="button">세무사 질문서 복사</button>
    <button class="btn" id="theme" type="button">다크 모드</button>
    <button class="btn" id="print" type="button">A4 PDF 인쇄</button>
  </div>
</header>
<div class="wrap">
  <section class="hero">
    <div>
      <div class="kicker">EXECUTIVE FINANCIAL &amp; TAX REPORT · ${esc(C.period)}</div>
      <h1>${esc(C.title)} <em>경영 리포트</em>${C.sample ? '<span class="sample">가상 예시 데이터</span>' : ''}</h1>
      <div class="meta-row">${entityBadges}<span class="sub-meta">작성일 ${esc(C.today)} · 오프라인 실행</span></div>
    </div>
    <div class="score">
      <div class="score-top"><span class="sk">장부·증빙 정리 완성도</span><span class="grade ${gradeTone}">등급 ${esc(C.health.grade)}</span></div>
      <div class="sn">${C.health.score}<small> / 100</small></div>
      <div class="sbars">
        <div class="sb-item"><div class="sb-hd"><span>증빙</span><b>${C.health.parts.proof}/40</b></div><div class="sb-tr"><i style="width:${Math.round((C.health.parts.proof / 40) * 100)}%;background:#059669"></i></div></div>
        <div class="sb-item"><div class="sb-hd"><span>확인</span><b>${C.health.parts.fix}/25</b></div><div class="sb-tr"><i style="width:${Math.round((C.health.parts.fix / 25) * 100)}%;background:#2563EB"></i></div></div>
        <div class="sb-item"><div class="sb-hd"><span>자료</span><b>${C.health.parts.missing}/20</b></div><div class="sb-tr"><i style="width:${Math.round((C.health.parts.missing / 20) * 100)}%;background:#7C3AED"></i></div></div>
        <div class="sb-item"><div class="sb-hd"><span>법인간</span><b>${C.health.parts.dual}/15</b></div><div class="sb-tr"><i style="width:${Math.round((C.health.parts.dual / 15) * 100)}%;background:#EA580C"></i></div></div>
      </div>
    </div>
  </section>

  <section class="kpis" id="kpi-strip"></section>

  <div class="bar-links no-print">
    <a class="pill-link" style="--pcol:#2563EB" href="index.html"><i></i><b>월 마감 페이지</b> 확인할 것 · 빠진 자료</a>
    <a class="pill-link" style="--pcol:#0891B2" href="대시보드_${encodeURIComponent(C.period)}.html"><i></i><b>12개월 대시보드</b> 세부 차트</a>
    <a class="pill-link" style="--pcol:#059669" href="구글시트용_${encodeURIComponent(C.period)}.xlsx"><i></i><b>구글 시트용 엑셀(.xlsx)</b> 수식 8탭</a>
    <a class="pill-link" style="--pcol:#7C3AED" href="구글시트_올인원_${encodeURIComponent(C.period)}.gs"><i></i><b>구글 시트 올인원(.gs)</b> 8탭+4차트 자동</a>
    <a class="pill-link" style="--pcol:#EA580C" href="절세전략_세무사질문_${encodeURIComponent(C.period)}.md"><i></i><b>절세 전략서(.md)</b> 공식 법령 30종</a>
  </div>

  <h2 class="sec"><span class="snum sn-blue">01</span>현금흐름 · 지출 시각화</h2>
  <div class="grid">
    <article class="card w8"><h3>12개월 현금흐름 &amp; 순현금흐름</h3><p class="cap">월별 카드+계좌 지출(오렌지), 계좌 입금(블루), 순현금흐름(에메랄드 라인) · 상단 탭에서 사업체 전환 가능</p><div class="chart" id="ch-flow"></div><p class="read" id="rd-flow"></p></article>
    <article class="card w4"><h3>이번 달 카테고리별 비중</h3><p class="cap">계정과목 제안 기준 상위 카테고리 분포</p><div class="chart" id="ch-cat"></div><p class="read" id="rd-cat"></p></article>
    <article class="card w6"><h3>${C.entities.length > 1 ? '사업체별 월간 지출 비교 (개인 vs 법인)' : '결제 수단별 12개월 흐름'}</h3><p class="cap">${C.entities.length > 1 ? '개인사업자와 법인의 월별 지출 비중 변화' : '카드 · 계좌이체 · 현금영수증 추이'}</p><div class="chart sm" id="ch-ent"></div><p class="read" id="rd-ent"></p></article>
    <article class="card w6"><h3>부가세 자료상 그림 &amp; 증빙 커버리지</h3><p class="cap">매출세액(오렌지) vs 매입세액(에메랄드) vs 자료상 차액(인디고) · 참고치</p><div class="chart sm" id="ch-vat"></div><p class="read" id="rd-vat"></p></article>
  </div>

  <h2 class="sec"><span class="snum sn-rose">02</span>이상 지출 · 구독 번레이트 레이더</h2>
  <div class="grid">
    <article class="card w7">
      <h3>이상 지출 · 증빙 우선 복구 감지</h3>
      <p class="cap">직전 11개월 평균 대비 40% 이상 급등 카테고리, 신규 30만원+ 거래처, 고액 미증빙 거래 자동 포착</p>
      ${C.anomalies.length ? `<div class="anoms">${C.anomalies.map((a) => { const k = anomKind(a); return `<div class="anom ${k.cls}"><span class="atag">${esc(k.tag)}</span><b>${esc(a.title)}</b><p>${esc(a.detail)}</p></div>`; }).join('')}</div>` : '<p class="cap">이번 달 눈에 띄는 이상 급등이나 미증빙 경보가 없어요.</p>'}
    </article>
    <article class="card w5">
      <h3>매달 나가는 구독 · 고정 결제 (${C.kpi.subCount}개 · 연 ${won(C.kpi.subYearly)}원)</h3>
      <p class="cap">최근 6개월 중 3회 이상 반복 결제 · 해외 구독 포함</p>
      <div id="sub-table"></div>
    </article>
  </div>

  ${C.country === 'KR' ? `
  <h2 class="sec"><span class="snum sn-violet">03</span>2026 공식 세율 구간 참고 시뮬레이터 (세무사 미팅 준비용)</h2>
  <article class="card w12">
    <h3>개인사업자 + 1인 법인 소득 배분 구간 &amp; 4대보험 기준선 체크</h3>
    <p class="cap">슬라이더를 움직이면 2026년 공식 법령 기준(소득세법 제55조 · 법인세법 제55조 · 국민건강보험법 제69조 보수외 2,000만원 · 금융소득 2,000만원 · 노란우산 8,000만원)의 어느 구간과 기준선에 걸리는지 즉시 확인해요. (실제 공제·세액 계산은 세무사님께 확인)</p>
    <div class="sim-grid">
      <div>
        <div class="sl-row sl-blue"><div class="sl-head"><span>법인 대표 연 급여 (근로소득)</span><b id="v-sal"></b></div><input type="range" id="s-sal" min="0" max="15000" step="200" value="${C.simSeed.salaryMan}"></div>
        <div class="sl-row sl-orange"><div class="sl-head"><span>개인사업자 연간 예상 사업소득금액</span><b id="v-solo"></b></div><input type="range" id="s-solo" min="0" max="30000" step="200" value="${C.simSeed.soloMan}"></div>
        <div class="sl-row sl-violet"><div class="sl-head"><span>법인 연간 배당금 (금융소득)</span><b id="v-div"></b></div><input type="range" id="s-div" min="0" max="10000" step="200" value="${C.simSeed.divMan}"></div>
        <div class="mix-bar" id="mix-bar"></div>
        <div class="mix-leg" id="mix-leg"></div>
        <p class="cap" style="margin-top:6px">근거: <a href="https://www.law.go.kr/법령/소득세법/제55조">소득세법 제55조</a> · <a href="https://www.law.go.kr/법령/법인세법/제55조">법인세법 제55조</a> · <a href="https://www.law.go.kr/법령/국민건강보험법/제69조">국민건강보험법 제69조</a> · <a href="https://www.law.go.kr/법령/소득세법/제14조">소득세법 제14조</a></p>
      </div>
      <div class="sim-cards" id="sim-out"></div>
    </div>
  </article>` : ''}

  ${dp ? `
  <h2 class="sec"><span class="snum sn-cyan">04</span>개인사업자 ↔ 1인 법인 특수관계인 감사 보드</h2>
  <article class="card w12">
    <h3>개인↔법인 매출 세금계산서 5대 필수 서류 &amp; 자금 이동 점검</h3>
    <p class="cap">감지 현황: 세금계산서 ${dp.intercompanySection.invoices.length}건 · 무증빙 사업체간 이체 ${dp.intercompanySection.transfersWithoutInvoice.length}건 · 법인→대표 개인 인출 ${dp.intercompanySection.directorDraws.length}건 · 해외 플랫폼 입금 ${C.intercompany.foreignIncome.length}건</p>
    <div class="docs5">${dp.intercompanySection.docsChecklist.map((d, i) => `<div class="doc5" style="--dcol:${['#2563EB', '#7C3AED', '#0891B2', '#EA580C', '#059669'][i % 5]}"><b>0${i + 1} · ${esc(d.title)}</b><span>${esc(d.detail)}</span></div>`).join('')}</div>
    ${dp.intercompanySection.invoices.length || dp.intercompanySection.transfersWithoutInvoice.length || dp.intercompanySection.directorDraws.length ? `<table style="margin-top:16px"><thead><tr><th>구분</th><th>날짜</th><th>흐름</th><th class="num">금액</th><th>확인 내용</th></tr></thead><tbody>
      ${dp.intercompanySection.invoices.map((x) => `<tr><td><span class="badge ${x.status === 'matched' ? 'b-ok' : 'b-high'}">${x.status === 'matched' ? '세금계산서 일치' : '불일치 점검'}</span></td><td>${esc(x.date)}</td><td>${esc(x.fromName)} → ${esc(x.toName)}</td><td class="num">${won(x.amount)}원</td><td>${esc(x.note)}</td></tr>`).join('')}
      ${dp.intercompanySection.transfersWithoutInvoice.map((x) => `<tr><td><span class="badge b-med">무증빙 이체 (${esc(x.flow)})</span></td><td>${esc(x.date)}</td><td>${esc(x.fromName)} → ${esc(x.toName)}</td><td class="num">${won(x.amount)}원</td><td>${esc(x.question)}</td></tr>`).join('')}
      ${dp.intercompanySection.directorDraws.map((x) => `<tr><td><span class="badge ${x.flagged ? 'b-high' : 'b-ok'}">${x.flagged ? '가지급금 주의' : '대표 인출'}</span></td><td>${esc(x.date)}</td><td>${esc(x.entityName)} → ${esc(x.desc)}</td><td class="num">${won(x.amount)}원</td><td>${esc(x.question)}</td></tr>`).join('')}
    </tbody></table>` : ''}
  </article>` : ''}

  <h2 class="sec"><span class="snum sn-emerald">${dp ? '05' : '04'}</span>세무사님께 드릴 핵심 질문서 (${(st.accountantQuestions || []).length}개)</h2>
  <article class="card w12">
    <h3>우선 점검 항목 · 공식 출처 포함</h3>
    <p class="cap">우측 상단 [세무사 질문서 복사] 버튼으로 카톡·메일에 바로 붙여 넣거나, 구글 시트 [05_개인법인_전략] 탭을 함께 공유하세요.</p>
    <ol class="qs">${(st.accountantQuestions || []).map((q) => `<li><span class="qtag">${esc(q.topic)}</span>${esc(q.question)}${q.sources?.length ? `<small>근거: ${q.sources.map((s) => `<a href="${esc(s.url)}">${esc(s.name)}</a>`).join(' · ')}</small>` : ''}</li>`).join('')}</ol>
  </article>

  <div class="foot"><b>참고 안내</b> · ${esc(C.note)}<br>세법 파일 ${esc(st.rules?.file || '')} (공식 페이지 확인 ${esc(st.rules?.checked || '')})</div>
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
      ink:d?'#F8FAFC':'#0F172A', dim:d?'#94A3B8':'#64748B', line:d?'#1E293B':'#E2E8F0',
      tipBg:d?'#1E293B':'#FFFFFF', tipBd:d?'#334155':'#E2E8F0',
      blue:d?'#60A5FA':'#2563EB', orange:d?'#FB923C':'#F97316', emerald:d?'#34D399':'#10B981',
      violet:d?'#A78BFA':'#7C3AED', rose:d?'#FB7185':'#E11D48', cyan:d?'#22D3EE':'#06B6D4',
      pink:d?'#F472B6':'#EC4899', amber:d?'#FBBF24':'#EAB308', indigo:d?'#818CF8':'#4F46E5'
    };
  }
  function mk(id){var el=document.getElementById(id); if(!el) return null; if(charts[id]) charts[id].dispose(); charts[id]=echarts.init(el); return charts[id];}

  function render(){
    var D=C.scopes[scope]||C.scopes.all, P=pal();
    var net=D.kpi.income-D.kpi.total;
    var delta=D.kpi.prev?Math.round(((D.kpi.total-D.kpi.prev)/D.kpi.prev)*1000)/10:0;
    document.getElementById('kpi-strip').innerHTML=[
      {k:'이번 달 지출',v:won(D.kpi.total)+'원',s:D.kpi.prev?'전월 대비 '+(delta>=0?'+':'')+delta+'%':'12개월 누계 '+won(D.kpi.year)+'원',a:P.orange},
      {k:'이번 달 계좌 입금',v:won(D.kpi.income)+'원',s:'내부이체 제외 입금 합계',a:P.blue},
      {k:'순현금흐름',v:(net>=0?'+':'')+won(net)+'원',s:net>=0?'입금이 지출보다 많아요':'지출이 입금보다 많아요',a:net>=0?P.emerald:P.rose,c:net>=0?'pos':'neg'},
      {k:'증빙 커버리지',v:D.kpi.coverage+'%',s:'증빙 없는 돈 '+D.kpi.missedCount+'건 ('+won(D.kpi.missedSum)+'원)',a:D.kpi.coverage>=85?P.cyan:P.amber,bar:D.kpi.coverage},
      {k:'다음 신고 일정',v:D.kpi.next?'D-'+D.kpi.next.dday:'일정 없음',s:D.kpi.next?D.kpi.next.entityName+' · '+D.kpi.next.title:'등록된 일정 없음',a:P.violet,c:'accent-v'},
    ].map(function(x){return '<div class="kpi" style="--accent:'+x.a+'"><div class="kh"><span class="kk">'+x.k+'</span><span class="kdot"></span></div><div class="kv '+(x.c||'')+'">'+x.v+'</div><div class="ks">'+x.s+'</div>'+(x.bar!=null?'<div class="kbar"><i style="width:'+Math.min(100,x.bar)+'%"></i></div>':'')+'</div>';}).join('');

    var tip={backgroundColor:P.tipBg,borderColor:P.tipBd,borderWidth:1,textStyle:{color:P.ink,fontSize:12.5}};

    // Chart 1: 12-Month Flow (Orange Spend, Royal Blue Income, Emerald Net Line)
    var c1=mk('ch-flow');
    if(c1) c1.setOption({
      tooltip:Object.assign({trigger:'axis'},tip),
      legend:{bottom:0,textStyle:{color:P.dim,fontSize:12}},
      grid:{left:56,right:18,top:18,bottom:50},
      xAxis:{type:'category',data:D.monthly.map(function(x){return x.m.slice(2);}),axisLabel:{color:P.dim},axisLine:{lineStyle:{color:P.line}}},
      yAxis:{type:'value',axisLabel:{color:P.dim,formatter:function(v){return Math.round(v/10000)+'만';}},splitLine:{lineStyle:{color:P.line,type:'dashed'}}},
      series:[
        {name:'지출',type:'bar',barMaxWidth:18,itemStyle:{color:P.orange,borderRadius:[5,5,0,0]},data:D.monthly.map(function(x){return x.total;})},
        {name:'입금',type:'bar',barMaxWidth:18,itemStyle:{color:P.blue,borderRadius:[5,5,0,0]},data:D.monthly.map(function(x){return x.income;})},
        {name:'순현금흐름',type:'line',smooth:true,symbolSize:7,lineStyle:{width:3,color:P.emerald},itemStyle:{color:P.emerald},areaStyle:{color:P.emerald,opacity:.08},data:D.monthly.map(function(x){return x.income-x.total;})}
      ]
    });
    document.getElementById('rd-flow').textContent=D.read.trend;

    // Chart 2: Multi-Color Category Donut
    var c2=mk('ch-cat');
    if(c2) c2.setOption({
      tooltip:Object.assign({trigger:'item',formatter:'{b}: {c}원 ({d}%)'},tip),
      legend:{bottom:0,type:'scroll',textStyle:{color:P.dim,fontSize:11.5}},
      color:[P.blue,P.orange,P.emerald,P.violet,P.pink,P.cyan,P.amber],
      series:[{
        type:'pie',radius:['48%','75%'],center:['50%','43%'],
        itemStyle:{borderRadius:6,borderColor:P.tipBg,borderWidth:2},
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
        ? C.entities.map(function(e,i){return {name:e.name,type:'bar',stack:'s',barMaxWidth:22,itemStyle:{color:[P.orange,P.blue,P.emerald][i%3],borderRadius:i===C.entities.length-1?[5,5,0,0]:[0,0,0,0]},data:D.monthly.map(function(x){return x.byEntity[e.id]||0;})};})
        : ['카드','계좌이체','현금영수증'].map(function(m,i){return {name:m,type:'bar',stack:'s',barMaxWidth:22,itemStyle:{color:[P.blue,P.violet,P.emerald][i],borderRadius:i===2?[5,5,0,0]:[0,0,0,0]},data:D.monthly.map(function(x){return x.byMethod[m]||0;})};});
      c3.setOption({
        tooltip:Object.assign({trigger:'axis'},tip),
        legend:{bottom:0,textStyle:{color:P.dim,fontSize:12}},
        grid:{left:56,right:16,top:14,bottom:50},
        xAxis:{type:'category',data:D.monthly.map(function(x){return x.m.slice(2);}),axisLabel:{color:P.dim},axisLine:{lineStyle:{color:P.line}}},
        yAxis:{type:'value',axisLabel:{color:P.dim,formatter:function(v){return Math.round(v/10000)+'만';}},splitLine:{lineStyle:{color:P.line,type:'dashed'}}},
        series:series
      });
    }
    document.getElementById('rd-ent').textContent=scope==='all'&&C.entities.length>1?D.read.ent:D.read.method;

    // Chart 4: VAT Picture
    var c4=mk('ch-vat');
    if(c4) c4.setOption({
      tooltip:Object.assign({trigger:'axis'},tip),
      legend:{bottom:0,textStyle:{color:P.dim,fontSize:12}},
      grid:{left:56,right:16,top:14,bottom:50},
      xAxis:{type:'category',data:D.vat.map(function(v){return v.entityName;}),axisLabel:{color:P.dim},axisLine:{lineStyle:{color:P.line}}},
      yAxis:{type:'value',axisLabel:{color:P.dim,formatter:function(v){return Math.round(v/10000)+'만';}},splitLine:{lineStyle:{color:P.line,type:'dashed'}}},
      series:[
        {name:'매출세액',type:'bar',barMaxWidth:28,itemStyle:{color:P.orange,borderRadius:[5,5,0,0]},data:D.vat.map(function(v){return v.sales;})},
        {name:'매입세액',type:'bar',barMaxWidth:28,itemStyle:{color:P.emerald,borderRadius:[5,5,0,0]},data:D.vat.map(function(v){return v.invoices+v.cardCash;})},
        {name:'자료상 차액',type:'bar',barMaxWidth:28,itemStyle:{color:P.indigo,borderRadius:[5,5,0,0]},data:D.vat.map(function(v){return v.net;})}
      ]
    });
    document.getElementById('rd-vat').textContent=(D.read.vat||[]).join(' / ');

    // Subscriptions table
    var stEl=document.getElementById('sub-table');
    if(stEl) stEl.innerHTML=D.subs.length
      ? '<table><thead><tr><th>가맹점</th><th class="num">월</th><th class="num">연 환산</th><th>다음</th></tr></thead><tbody>'+D.subs.slice(0,7).map(function(s){return '<tr><td>'+s.name+(s.foreign?' <span class="badge b-violet">해외</span>':'')+'</td><td class="num">'+won(s.monthly)+'원</td><td class="num">'+won(s.yearly)+'원</td><td>'+s.next.slice(5)+'</td></tr>';}).join('')+'</tbody></table>'
      : '<p class="cap">반복 구독 결제가 아직 감지되지 않았어요.</p>';
  }

  // Interactive 2026 official bracket & threshold simulator
  function updateSim(){
    var sSal=document.getElementById('s-sal'); if(!sSal) return;
    var sal=+sSal.value, solo=+document.getElementById('s-solo').value, div=+document.getElementById('s-div').value;
    document.getElementById('v-sal').textContent=man(sal);
    document.getElementById('v-solo').textContent=man(solo);
    document.getElementById('v-div').textContent=man(div);
    var tot=Math.max(1,sal+solo+div);
    var pSal=Math.round((sal/tot)*100), pSolo=Math.round((solo/tot)*100), pDiv=Math.max(0,100-pSal-pSolo);
    var mb=document.getElementById('mix-bar'), ml=document.getElementById('mix-leg');
    if(mb) mb.innerHTML='<div style="width:'+pSal+'%;background:#2563EB"></div><div style="width:'+pSolo+'%;background:#F97316"></div><div style="width:'+pDiv+'%;background:#7C3AED"></div>';
    if(ml) ml.innerHTML='<span><i style="background:#2563EB"></i>급여 '+pSal+'%</span><span><i style="background:#F97316"></i>개인사업 '+pSolo+'%</span><span><i style="background:#7C3AED"></i>배당 '+pDiv+'%</span>';
    var divInGlobal=div>2000?div:0;
    var combined=sal+solo+divInGlobal;
    var bracket=combined<=1400?'6%':combined<=5000?'15%':combined<=8800?'24%':combined<=15000?'35%':combined<=30000?'38%':combined<=50000?'40%':combined<=100000?'42%':'45%';
    var extraNhis=solo+div;
    var overNhis=sal>0 && extraNhis>2000;
    var yuCorp=sal>0 && sal<=8000;
    document.getElementById('sim-out').innerHTML=[
      {k:'종합소득 합산 참고 규모 (소득세법 제55조)',v:'최고 '+bracket+' 구간',d:'급여 '+man(sal)+' + 개인사업 '+man(solo)+(divInGlobal?' + 배당 '+man(div):' (배당 2천만 이하 분리과세)'),cls:combined>8800?'alert':'violet'},
      {k:'직장가입자 건보 보수외 소득 (연 2,000만원)',v:sal>0?(overNhis?'기준 초과 ('+man(extraNhis-2000)+' 초과)':'2,000만원 이하'):'법인 급여 없음 (지역가입자 확인)',d:'국민건강보험법 제69조: 보수외 소득(개인사업+배당) 연 2,000만원 초과 시 추가 보험료',cls:overNhis?'alert':'good'},
      {k:'금융소득 종합과세 기준 (연 2,000만원)',v:div<=2000?'분리과세 구간 (15.4%)':'종합과세 합산 대상',d:'소득세법 제14조 · 제56조 (배당세액공제 여부는 세무사님 확인)',cls:div>2000?'alert':'good'},
      {k:'법인 대표 노란우산 · 법인세 구간 참고',v:yuCorp?'노란우산 총급여 요건 충족':'총급여 8천만원 기준 확인',d:'조특법 제86조의3 (법인대표 총급여 8천만 이하) · 법인세 2억 이하 10%(소규모 성실법인 예외)',cls:yuCorp?'good':''}
    ].map(function(c){return '<div class="scard '+c.cls+'"><div class="sk">'+c.k+'</div><div class="sv">'+c.v+'</div><div class="sd">'+c.d+'</div></div>';}).join('');
  }

  document.querySelectorAll('.tabs button').forEach(function(b){b.onclick=function(){scope=b.dataset.scope;document.querySelectorAll('.tabs button').forEach(function(x){x.setAttribute('aria-selected',String(x===b));});render();};});
  ['s-sal','s-solo','s-div'].forEach(function(id){var el=document.getElementById(id); if(el) el.oninput=updateSim;});
  document.getElementById('theme').onclick=function(){document.body.classList.toggle('dark');this.textContent=document.body.classList.contains('dark')?'밝은 화면':'다크 모드';render();};
  document.getElementById('print').onclick=function(){var wasDark=document.body.classList.contains('dark');if(wasDark){document.body.classList.remove('dark');render();}setTimeout(function(){window.print();if(wasDark){document.body.classList.add('dark');render();}},180);};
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
