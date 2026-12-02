// `sheets`: Google Sheets executive workbook (with live formulas!) + All-in-One Apps Script (writes all 8 tabs,
// live formulas, obsidian×gold styling, `00_대시보드` KPI cards + 4 native live Google Sheets charts in one click)
// + full ELDO browser automation (`sheets <period> --eldo --yes` / `eldo sheets <period> --yes`).
// Privacy-first: masks card/account numbers to last 4 digits, scans all exported data before any Google hand-off,
// pauses via `task.askHuman()` for Google login / one-time Apps Script permission, and ends with `task.done()`.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {paths, loadConfig, TYPE_KO} from './workspace.mjs';
import {writeXlsx, colName} from './xlsx.mjs';
import {dashboardData} from './dashboard.mjs';
import {scanText} from './privacy.mjs';
import {runEldoScript} from './eldo.mjs';
import {flagText} from './reconcile.mjs';

const KIND_KO = {card: '카드', bank: '계좌', 'tax-invoice': '세금계산서', 'cash-receipt': '현금영수증', 'biz-card': '홈택스 카드자료', receipt: '영수증'};
const LEVEL_KO = {fix: '자료 필요', look: '확인'};
const fx = (f, v, opts = {}) => ({f, v, ...opts});

// Convert internal sheet rows (numbers, strings, or {f, v, pct, bold} formula cells) into Google Sheets setValues() arrays.
function toAppsScriptRows(rows) {
  return rows.map((r) => r.map((cell) => {
    if (cell === null || cell === undefined) return '';
    if (typeof cell === 'object' && cell.f) return '=' + String(cell.f).replace(/^=/, '');
    if (typeof cell === 'object' && 'v' in cell) return cell.v ?? '';
    return cell;
  }));
}

// Build an 8-tab Google Sheets-optimized .xlsx with live formulas + 2 companion Apps Scripts:
// (1) `구글시트_자동차트_<period>.gs`: chart builder after importing .xlsx
// (2) `구글시트_올인원_<period>.gs`: SELF-CONTAINED script that writes all 8 formula tabs + 00_대시보드 + 4 live charts directly in ELDO!
export function buildGoogleSheetsPack(ws, periodText, closeResult, {today = new Date().toISOString().slice(0, 10)} = {}) {
  const cfg = loadConfig(ws);
  const p = paths(ws);
  const c = closeResult;
  const D = dashboardData(ws, periodText, {today});
  const A = D.scopes.all;
  const ents = cfg.entities;
  const entName = (id) => ents.find((e) => e.id === id)?.name || '(모름)';
  const dir = path.join(p.out, c.label);
  fs.mkdirSync(dir, {recursive: true});

  // Tab 1: 01_경영요약 (live SUM / net cashflow formulas per entity)
  const sumRows = [
    ['사업체', '유형', '카드 지출(원)', '계좌 지출(원)', '총 지출(원)', '계좌 입금(원)', '순현금흐름(원)', '매출 세금계산서(원)', '매입세액 참고(원)', '증빙 없는 돈(원)', '확인할 것(건)'],
  ];
  const validSum = c.summary.filter((s) => s.entity);
  validSum.forEach((s, idx) => {
    const r = idx + 2;
    const e = ents.find((x) => x.id === s.entity) || {};
    const miss = c.savings?.missed?.find((m) => m.entity === s.entity)?.sum || 0;
    const chk = c.checkRows.filter((x) => x.entity === s.entity).length;
    const totSpend = (s.card || 0) + (s.bank || 0);
    sumRows.push([
      s.name,
      TYPE_KO[e.type] || e.type || '',
      s.card || 0,
      s.bank || 0,
      fx(`C${r}+D${r}`, totSpend),
      s.income || 0,
      fx(`F${r}-E${r}`, (s.income || 0) - totSpend),
      s.salesInvoices || 0,
      s.vatPurchase || 0,
      miss,
      chk,
    ]);
  });
  const endR = validSum.length + 1;
  if (validSum.length > 0) {
    const sumCols = (col, fn) => fx(`SUM(${col}2:${col}${endR})`, validSum.reduce((n, s) => n + fn(s), 0), {bold: true});
    sumRows.push([
      {v: '합계', bold: true},
      '',
      sumCols('C', (s) => s.card || 0),
      sumCols('D', (s) => s.bank || 0),
      sumCols('E', (s) => (s.card || 0) + (s.bank || 0)),
      sumCols('F', (s) => s.income || 0),
      sumCols('G', (s) => (s.income || 0) - ((s.card || 0) + (s.bank || 0))),
      sumCols('H', (s) => s.salesInvoices || 0),
      sumCols('I', (s) => s.vatPurchase || 0),
      fx(`SUM(J2:J${endR})`, c.savings?.total || 0, {bold: true}),
      fx(`SUM(K2:K${endR})`, c.checkRows.length, {bold: true}),
    ]);
  }
  sumRows.push([], ['기간', c.label, '작성일', today, '국가', cfg.country || 'KR', '모드', c.strategy?.isDual ? '개인사업자 + 1인 법인 동시 대표' : (ents[0]?.type || '')]);
  sumRows.push(['안내', '세무회계 AI 에이전트(CONNECT AI LAB)가 정리한 자료예요. 계정과목은 제안이며 최종 세무 판단과 신고는 세무사님이 결정해요.']);

  // Tab 2: 02_12개월_흐름
  const trendHead = ['월', '총 지출(원)', '계좌 입금(원)', '순현금흐름(원)', '카드(원)', '계좌이체(원)', '현금영수증(원)', ...ents.map((e) => e.name)];
  const trendRows = [trendHead];
  A.monthly.forEach((m, idx) => {
    const r = idx + 2;
    trendRows.push([
      m.m,
      m.total,
      m.income,
      fx(`C${r}-B${r}`, m.income - m.total),
      m.byMethod['카드'] || 0,
      m.byMethod['계좌이체'] || 0,
      m.byMethod['현금영수증'] || 0,
      ...ents.map((e) => m.byEntity[e.id] || 0),
    ]);
  });
  const mEnd = A.monthly.length + 1;
  const colTotal = (ci, vals) => fx(`SUM(${colName(ci)}2:${colName(ci)}${mEnd})`, vals.reduce((a, b) => a + b, 0), {bold: true});
  const colAvg = (ci, vals) => fx(`AVERAGE(${colName(ci)}2:${colName(ci)}${mEnd})`, vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 0);
  trendRows.push([
    {v: '12개월 합계', bold: true},
    colTotal(1, A.monthly.map((m) => m.total)),
    colTotal(2, A.monthly.map((m) => m.income)),
    colTotal(3, A.monthly.map((m) => m.income - m.total)),
    colTotal(4, A.monthly.map((m) => m.byMethod['카드'] || 0)),
    colTotal(5, A.monthly.map((m) => m.byMethod['계좌이체'] || 0)),
    colTotal(6, A.monthly.map((m) => m.byMethod['현금영수증'] || 0)),
    ...ents.map((e, ei) => colTotal(7 + ei, A.monthly.map((m) => m.byEntity[e.id] || 0))),
  ]);
  trendRows.push([
    '월 평균',
    colAvg(1, A.monthly.map((m) => m.total)),
    colAvg(2, A.monthly.map((m) => m.income)),
    colAvg(3, A.monthly.map((m) => m.income - m.total)),
    colAvg(4, A.monthly.map((m) => m.byMethod['카드'] || 0)),
    colAvg(5, A.monthly.map((m) => m.byMethod['계좌이체'] || 0)),
    colAvg(6, A.monthly.map((m) => m.byMethod['현금영수증'] || 0)),
    ...ents.map((e, ei) => colAvg(7 + ei, A.monthly.map((m) => m.byEntity[e.id] || 0))),
  ]);

  // Tab 3: 03_카테고리별
  const catRows = [['카테고리', '이번 달(원)', '지난달(원)', '전월 대비(원)', '비중', '건수']];
  const catTotalRow = A.cats.length + 2;
  const catSumVal = A.cats.reduce((n, x) => n + x.amount, 0);
  A.cats.forEach((x, idx) => {
    const r = idx + 2;
    catRows.push([
      x.cat,
      x.amount,
      x.prev,
      fx(`B${r}-C${r}`, x.amount - x.prev),
      fx(`IFERROR(B${r}/$B$${catTotalRow},0)`, catSumVal ? +(x.amount / catSumVal).toFixed(4) : 0, {pct: true}),
      x.count,
    ]);
  });
  if (A.cats.length) {
    const prevSum = A.cats.reduce((n, x) => n + x.prev, 0);
    catRows.push([
      {v: '합계', bold: true},
      fx(`SUM(B2:B${catTotalRow - 1})`, catSumVal, {bold: true}),
      fx(`SUM(C2:C${catTotalRow - 1})`, prevSum, {bold: true}),
      fx(`B${catTotalRow}-C${catTotalRow}`, catSumVal - prevSum, {bold: true}),
      fx(`SUM(E2:E${catTotalRow - 1})`, 1, {pct: true}),
      fx(`SUM(F2:F${catTotalRow - 1})`, A.cats.reduce((n, x) => n + x.count, 0), {bold: true}),
    ]);
  }

  // Tab 4: 04_부가세_구독
  const vatSubRows = [['구분', '사업체', '항목/기간', '매출세액·월비용(원)', '매입세액·연환산(원)', '카드·현금 매입세액(원)', '자료상 차액·다음결제일', '비고']];
  A.vat.forEach((v, idx) => {
    const r = idx + 2;
    vatSubRows.push([
      '부가세 참고', v.entityName, v.period, v.sales, v.invoices, v.cardCash,
      fx(`D${r}-E${r}-F${r}`, v.net), '자료상 차액 (신고 세액 아님)',
    ]);
  });
  vatSubRows.push([], ['구독·정기결제', '사업체', '가맹점', '월 금액(원)', '연 환산(원)', '결제수단', '다음 예정일', '해외결제']);
  const subStart = vatSubRows.length + 1;
  A.subs.forEach((s, idx) => {
    const r = subStart + idx;
    vatSubRows.push([
      '정기결제', s.entityName, s.name, s.monthly, fx(`D${r}*12`, s.yearly), s.method, s.next, s.foreign ? (s.fx || '해외') : '국내',
    ]);
  });

  // Tab 5: 05_개인법인_전략
  const stratRows = [['우선순위', '영역', '전략 / 점검 항목', '이유 · 구조', '준비할 것', '세무사님께 여쭤볼 질문', '공식 법령 근거']];
  const pKo = {high: '우선 확인', medium: '함께 검토', check: '정기 점검'};
  const st = c.strategy;
  if (st?.dualPlaybook) {
    for (const ch of st.dualPlaybook.incomeMixChannels) {
      stratRows.push(['개인+법인', '소득 배분', ch.channel, ch.structure, ch.current + ' / ' + ch.watch, ch.question, ch.sources.map((s) => `${s.name} (${s.url})`).join(' · ')]);
    }
    for (const inv of st.dualPlaybook.intercompanySection.invoices) {
      stratRows.push([inv.status === 'matched' ? '서류 확인' : '즉시 점검', '개인↔법인 세금계산서', `${inv.date} ${inv.fromName} → ${inv.toName} (${inv.amount.toLocaleString('en-US')}원)`, inv.note, '계약서·시가 근거·자기거래 승인·산출물·이체 일치', st.dualPlaybook.intercompanySection.question, '법인세법 제52조 · 상법 제398조']);
    }
    for (const tr of st.dualPlaybook.intercompanySection.transfersWithoutInvoice) {
      stratRows.push(['우선 확인', `무증빙 이체 (${tr.flow})`, `${tr.date} ${tr.fromName} → ${tr.toName} (${tr.amount.toLocaleString('en-US')}원)`, tr.desc, '가수금·가지급금·용역 구분 메모', tr.question, '법인세법 제28조 · 제52조']);
    }
    for (const dr of st.dualPlaybook.intercompanySection.directorDraws) {
      stratRows.push([dr.flagged ? '가지급금 주의' : '참고', '법인→대표 인출', `${dr.date} ${dr.entityName} → ${dr.desc} (${dr.amount.toLocaleString('en-US')}원)`, dr.question, '급여·가수금 상환·배당·가지급금 구분', dr.question, '법인세법 제28조 · 제52조']);
    }
  }
  for (const op of st?.opportunities || []) {
    stratRows.push([pKo[op.priority] || op.priority, op.area, op.title, op.why, op.action, op.question, op.sources.map((s) => `${s.name} (${s.url})`).join(' · ')]);
  }

  // Tab 6: 06_지출원장
  const out = c.view.filter((x) => x.direction === 'out' && ['card', 'bank'].includes(x.kind));
  const expRows = [['날짜', '사업체', '어디서', '금액(원)', '외화', '수단', '카드/계좌(끝4자리)', '계정과목(제안)', '확인할 것', '원본 파일']];
  for (const x of out) {
    expRows.push([x.date || '', entName(x.entity), x.desc, x.amount, x.fxAmount ? `${x.fxCurrency} ${x.fxAmount}` : '', KIND_KO[x.kind] || x.kind, x.card || x.account || '', x.account_suggest || '', x.flags.map(flagText).join(' / '), x.source?.file || '']);
  }

  // Tab 7: 07_수입원장
  const inc = c.view.filter((x) => x.direction === 'in');
  const incRows = [['날짜', '사업체', '어디서', '금액(원)', '종류', '확인할 것', '원본 파일']];
  for (const x of inc) {
    incRows.push([x.date || '', entName(x.entity), x.desc, x.amount, KIND_KO[x.kind] || x.kind, x.flags.map(flagText).join(' / '), x.source?.file || '']);
  }

  // Tab 8: 08_확인필요
  const chkRows = [['구분', '날짜', '사업체', '어디서', '금액(원)', '무엇이 문제', '할 일', '처리상태(직접 표시)']];
  for (const r of c.checkRows) {
    chkRows.push([LEVEL_KO[r.level] || r.level, r.date, r.entityName, r.desc, r.amount, r.what, r.todo, '미확인']);
  }

  const sheets = [
    {name: '01_경영요약', rows: sumRows},
    {name: '02_12개월_흐름', rows: trendRows},
    {name: '03_카테고리별', rows: catRows},
    {name: '04_부가세_구독', rows: vatSubRows},
    {name: '05_개인법인_전략', rows: stratRows},
    {name: '06_지출원장', rows: expRows},
    {name: '07_수입원장', rows: incRows},
    {name: '08_확인필요', rows: chkRows},
  ];

  const xlsxFile = path.join(dir, `구글시트용_${c.label}.xlsx`);
  fs.writeFileSync(xlsxFile, writeXlsx(sheets, {theme: 'sheets'}));

  const chartMeta = {period: c.label, title: D.title, entityCount: ents.length, monthsCount: A.monthly.length, catCount: A.cats.length, sumCount: validSum.length};
  const gsFile = path.join(dir, `구글시트_자동차트_${c.label}.gs`);
  const gsCode = buildAppsScript(chartMeta);
  fs.writeFileSync(gsFile, gsCode);

  const allInOneFile = path.join(dir, `구글시트_올인원_${c.label}.gs`);
  const allInOneCode = buildAllInOneAppsScript(sheets, chartMeta);
  fs.writeFileSync(allInOneFile, allInOneCode);

  // Privacy check on all exported cell text (tab-separated per cell, matching lib/privacy.mjs)
  const serialized = sheets.flatMap((s) => s.rows.map((r) => r.map((v) => (v && typeof v === 'object' ? (v.v ?? v.f ?? '') : String(v ?? ''))).join('\t'))).join('\n');
  const leaks = scanText(serialized);

  return {
    xlsxFile,
    gsFile,
    allInOneFile,
    sheetNames: sheets.map((s) => s.name),
    tabCount: sheets.length,
    formulaCount: sheets.reduce((n, s) => n + s.rows.flat().filter((v) => v && typeof v === 'object' && v.f).length, 0),
    leaks,
    period: c.label,
    title: `세무회계 AI 에이전트 · ${D.title} (${c.label})`,
    cfoReport: c.cfoReport || null,
  };
}

// Companion chart-only Google Apps Script (when importing .xlsx first)
export function buildAppsScript({period, title, entityCount = 1, monthsCount = 12, catCount = 6, sumCount = 1}) {
  const mEnd = monthsCount + 1;
  const cEnd = Math.max(2, catCount + 1);
  const sEnd = Math.max(2, sumCount + 1);
  const entStartCol = 8;
  const entEndCol = entStartCol + Math.max(1, entityCount) - 1;
  return `/**
 * CONNECT AI LAB · 세무회계 AI 에이전트 — Google Sheets 대시보드 & 차트 자동 생성기 (${period})
 * 사용법:
 * 1) 구글 시트에서 [파일 → 가져오기 → 업로드]로 "구글시트용_${period}.xlsx" 를 엽니다.
 * 2) 상단 메뉴 [확장 프로그램 → Apps Script]에 이 코드를 붙여 넣고 저장한 뒤, buildConnectAiDashboardCharts() 를 실행하세요.
 * 3) 자동으로 "00_대시보드" 탭과 4개의 라이브 구글 시트 차트, 다크 골드 헤더 서식이 완성됩니다!
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('CONNECT AI 세무회계')
    .addItem('대시보드 & 차트 자동 생성', 'buildConnectAiDashboardCharts')
    .addToUi();
}

function buildConnectAiDashboardCharts() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var DARK = '#14110E';
  var GOLD = '#F0B566';
  var ACCENT = '#D6892A';
  var ZEBRA = '#FAF7F2';
  var BLUE = '#4F8BC9';
  var TEAL = '#2E9E8F';

  // 1) Style all imported data sheets cleanly
  ss.getSheets().forEach(function (sh) {
    if (sh.getName() === '00_대시보드') return;
    var lastRow = Math.max(1, sh.getLastRow());
    var lastCol = Math.max(1, sh.getLastColumn());
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, lastCol)
      .setBackground(DARK)
      .setFontColor(GOLD)
      .setFontWeight('bold')
      .setVerticalAlignment('middle');
    sh.setRowHeight(1, 30);
    if (lastRow > 1) {
      for (var r = 2; r <= lastRow; r += 2) {
        sh.getRange(r, 1, 1, lastCol).setBackground(ZEBRA);
      }
    }
    try { sh.autoResizeColumns(1, Math.min(lastCol, 12)); } catch (e) {}
  });

  // 2) Create or reset 00_대시보드 sheet at index 0
  var dash = ss.getSheetByName('00_대시보드');
  if (dash) {
    dash.clear();
    dash.getCharts().forEach(function (ch) { dash.removeChart(ch); });
  } else {
    dash = ss.insertSheet('00_대시보드', 0);
  }
  dash.setHiddenGridlines(true);
  dash.setTabColor(ACCENT);

  dash.getRange('A1:L1').merge()
    .setValue('CONNECT AI LAB · 세무회계 AI 에이전트  |  ${title} (${period}) 경영 대시보드')
    .setBackground(DARK).setFontColor(GOLD).setFontSize(16).setFontWeight('bold').setVerticalAlignment('middle');
  dash.setRowHeight(1, 44);
  dash.getRange('A2:L2').merge()
    .setValue('정리와 시각화까지 AI가 준비해요. 경비 인정·공제·세무 판단과 신고는 세무사님과 함께 결정하세요.')
    .setBackground('#1F1A15').setFontColor('#E5DAC8').setFontSize(10).setVerticalAlignment('middle');
  dash.setRowHeight(2, 24);

  var sSum = ss.getSheetByName('01_경영요약');
  var sTrend = ss.getSheetByName('02_12개월_흐름');
  var sCat = ss.getSheetByName('03_카테고리별');

  var totRow = ${sEnd + 1};
  var kpis = [
    ['A4:C4', 'A5:C5', '이번 달 총 지출', "='01_경영요약'!E" + totRow],
    ['D4:F4', 'D5:F5', '이번 달 계좌 입금', "='01_경영요약'!F" + totRow],
    ['G4:I4', 'G5:I5', '순현금흐름 (입금-지출)', "='01_경영요약'!G" + totRow],
    ['J4:L4', 'J5:L5', '증빙 없는 돈 (확인 필요)', "='01_경영요약'!J" + totRow],
  ];
  kpis.forEach(function (k) {
    dash.getRange(k[0]).merge().setValue(k[2]).setBackground('#F4EFE6').setFontColor('#5E5549').setFontSize(10).setFontWeight('bold');
    dash.getRange(k[1]).merge().setFormula(k[3]).setBackground('#FFFFFF').setFontColor('#14110E').setFontSize(18).setFontWeight('bold').setNumberFormat('#,##0"원"');
  });
  dash.setRowHeight(4, 24);
  dash.setRowHeight(5, 38);

  if (sTrend) {
    var ch1 = dash.newChart()
      .setChartType(Charts.ChartType.COMBO)
      .addRange(sTrend.getRange('A1:D${mEnd}'))
      .setMergeStrategy(Charts.ChartMergeStrategy.MERGE_COLUMNS)
      .setOption('title', '12개월 지출 · 입금 · 순현금흐름 추이')
      .setOption('seriesType', 'bars')
      .setOption('series', { 0: { color: ACCENT }, 1: { color: BLUE }, 2: { type: 'line', color: TEAL, lineWidth: 3 } })
      .setOption('legend', { position: 'bottom' })
      .setOption('width', 640).setOption('height', 320)
      .setPosition(7, 1, 0, 0)
      .build();
    dash.insertChart(ch1);
  }

  if (sCat && ${catCount} > 0) {
    var ch2 = dash.newChart()
      .setChartType(Charts.ChartType.PIE)
      .addRange(sCat.getRange('A1:B${cEnd}'))
      .setOption('title', '이번 달 카테고리별 지출 비중')
      .setOption('pieHole', 0.45)
      .setOption('colors', [ACCENT, '#3B7EA1', '#5A9E78', '#C96352', '#8F6FB5', '#D6B05A', '#7A7267'])
      .setOption('legend', { position: 'right' })
      .setOption('width', 520).setOption('height', 320)
      .setPosition(7, 8, 0, 0)
      .build();
    dash.insertChart(ch2);
  }

  if (sTrend && ${entityCount} > 1) {
    var ch3 = dash.newChart()
      .setChartType(Charts.ChartType.COLUMN)
      .addRange(sTrend.getRange(1, 1, ${mEnd}, 1))
      .addRange(sTrend.getRange(1, ${entStartCol}, ${mEnd}, ${entEndCol - entStartCol + 1}))
      .setOption('title', '사업체별 월간 지출 비교 (개인 vs 법인)')
      .setOption('isStacked', true)
      .setOption('colors', [ACCENT, BLUE, TEAL])
      .setOption('legend', { position: 'bottom' })
      .setOption('width', 640).setOption('height', 310)
      .setPosition(24, 1, 0, 0)
      .build();
    dash.insertChart(ch3);
  }

  if (sSum) {
    var ch4 = dash.newChart()
      .setChartType(Charts.ChartType.BAR)
      .addRange(sSum.getRange('A1:A${sEnd}'))
      .addRange(sSum.getRange('E1:F${sEnd}'))
      .setOption('title', '이번 달 사업체별 총 지출 vs 계좌 입금')
      .setOption('colors', [ACCENT, TEAL])
      .setOption('legend', { position: 'bottom' })
      .setOption('width', 520).setOption('height', 310)
      .setPosition(24, 8, 0, 0)
      .build();
    dash.insertChart(ch4);
  }
  ss.setActiveSheet(dash);
}
`;
}

// Self-contained All-in-One Apps Script: creates all 8 live-formula tabs from embedded JSON + 00_대시보드 + 4 live Google Sheets charts!
// Used directly by ELDO (`eldo sheets <period> --yes`) so ZERO manual file upload is needed.
export function buildAllInOneAppsScript(sheets, meta) {
  const payload = sheets.map((s) => ({name: s.name, rows: toAppsScriptRows(s.rows)}));
  const chartPart = buildAppsScript(meta);
  return `/**
 * CONNECT AI LAB · 세무회계 AI 에이전트 — Google Sheets 올인원 자동 생성기 (${meta.period})
 * ELDO 브라우저가 자동으로 붙여 넣고 실행하면:
 *   1) 8개 경영·원장·전략 탭 + 모든 라이브 수식(=SUM, =AVERAGE, =IFERROR) 생성
 *   2) 금액(원)·비율(%) 서식 + 다크×골드 헤더 스타일 적용
 *   3) 00_대시보드 탭 + 4종 네이티브 구글 시트 차트 자동 완성!
 */
var CONNECT_AI_DATA = ${JSON.stringify(payload)};

function buildConnectAiAllInOne() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var oldDefault = ss.getSheetByName('시트1') || ss.getSheetByName('Sheet1');
  CONNECT_AI_DATA.forEach(function (spec) {
    var sh = ss.getSheetByName(spec.name) || ss.insertSheet(spec.name);
    sh.clear();
    var rows = spec.rows || [];
    if (!rows.length) return;
    var maxCols = 1;
    rows.forEach(function (r) { if (r.length > maxCols) maxCols = r.length; });
    var rect = rows.map(function (r) {
      var copy = r.slice();
      while (copy.length < maxCols) copy.push('');
      return copy;
    });
    sh.getRange(1, 1, rect.length, maxCols).setValues(rect);
    if (rect.length > 1) {
      if (spec.name === '01_경영요약') sh.getRange(2, 3, Math.max(1, rect.length - 3), 8).setNumberFormat('#,##0');
      if (spec.name === '02_12개월_흐름') sh.getRange(2, 2, rect.length - 1, Math.max(1, maxCols - 1)).setNumberFormat('#,##0');
      if (spec.name === '03_카테고리별') {
        sh.getRange(2, 2, rect.length - 1, 3).setNumberFormat('#,##0');
        sh.getRange(2, 5, rect.length - 1, 1).setNumberFormat('0.0%');
      }
      if (spec.name === '04_부가세_구독') sh.getRange(2, 4, rect.length - 1, 4).setNumberFormat('#,##0');
      if (spec.name === '06_지출원장' || spec.name === '07_수입원장') sh.getRange(2, 4, rect.length - 1, 1).setNumberFormat('#,##0');
      if (spec.name === '08_확인필요') sh.getRange(2, 5, rect.length - 1, 1).setNumberFormat('#,##0');
    }
  });
  buildConnectAiDashboardCharts();
  if (oldDefault && ss.getSheets().length > 1) {
    try { ss.deleteSheet(oldDefault); } catch (e) {}
  }
}

${chartPart}
`;
}

// REAL End-to-End ELDO Script for Google Sheets:
// Opens sheets.new in a gold-framed ELDO space, handles Google login via askHuman() if needed, sets the sheet title,
// opens Extensions -> Apps Script, pastes the All-in-One script, saves & runs buildConnectAiAllInOne() so all 8 formula tabs +
// 00_대시보드 + 4 live native Google Sheets charts are created right inside ELDO — plus opens the AI CFO Report on tab 2!
export function googleSheetsEldoScript({period, title, xlsxPath, gsPath, allInOnePath, cfoHtmlPath = null}) {
  const spaceName = `accountant-sheets-${period}`.replace(/[^\w-]+/g, '-');
  const cfoUrl = cfoHtmlPath ? pathToFileURL(path.resolve(cfoHtmlPath)).href : null;
  const modKey = process.platform === 'darwin' ? 'Meta' : 'Control';
  return `
const fs = await import('node:fs');
const TITLE = ${JSON.stringify(title)};
const ALL_IN_ONE_FILE = ${JSON.stringify(allInOnePath || gsPath)};
const XLSX_FILE = ${JSON.stringify(xlsxPath)};
const CFO_URL = ${JSON.stringify(cfoUrl)};
const MOD = ${JSON.stringify(modKey)};
const ALL_IN_ONE_CODE = fs.readFileSync(ALL_IN_ONE_FILE, 'utf8');

const openSpace = async (name) => { try { return await taskSpace(name); } catch (e) { if (/CAB_USER_OWNED|CAB_NOT_OWNER/.test(String(e))) return await newTaskSpace(name); throw e; } };
const task = await openSpace(${JSON.stringify(spaceName)});
await task.plan([
  "구글 시트 열기 및 로그인 확인",
  "시트 제목 설정",
  "Apps Script 열고 올인원 수식·차트 코드 붙여넣기",
  "대시보드 · 8개 탭 · 4종 라이브 차트 자동 실행",
  "AI CFO 리포트 함께 열기",
]);

const sheetPage = (await task.pages())[0] || await task.newPage();
await task.step("구글 시트 열기 및 로그인 확인");
await sheetPage.goto("https://sheets.new", { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
await sheetPage.waitForTimeout(2500);
let curUrl = await sheetPage.url().catch(() => "");
if (/accounts\\.google\\.com|signin/i.test(curUrl)) {
  await task.askHuman("구글 계정에 로그인한 뒤 ELDO 상단 Done 버튼을 눌러 주세요. (로그인 끝나면 구글 시트 8탭과 차트 4종을 자동으로 만들어요)");
  await sheetPage.goto("https://sheets.new", { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
  await sheetPage.waitForTimeout(3000);
  curUrl = await sheetPage.url().catch(() => "");
}

await task.step("시트 제목 설정");
try {
  await sheetPage.waitForSelector('#docs-extensions-menu', { timeout: 25000 });
  try {
    await sheetPage.click('input.docs-title-input', { label: "구글 시트 제목 설정 중" });
    await sheetPage.keyboard.press(MOD + '+a');
    await sheetPage.keyboard.paste(TITLE);
    await sheetPage.keyboard.press('Enter');
    await sheetPage.waitForTimeout(800);
  } catch {}
} catch {}

await task.step("Apps Script 열고 올인원 수식·차트 코드 붙여넣기");
let scriptReady = false;
let scriptPage = null;
try {
  const beforeCount = (await task.pages()).length;
  await sheetPage.click('#docs-extensions-menu', { label: "확장 프로그램 메뉴 여는 중" });
  await sheetPage.waitForTimeout(700);
  await sheetPage.clickFirst(
    '.goog-menuitem:has-text("Apps Script"), [aria-label*="Apps Script"], text=Apps Script',
    { label: "Apps Script 여는 중" }
  );
  for (let i = 0; i < 30; i++) {
    await sheetPage.waitForTimeout(600);
    const ps = await task.pages();
    for (const p of ps) {
      const u = await p.url().catch(() => '');
      if (/script\\.google\\.com/i.test(u)) { scriptPage = p; break; }
    }
    if (scriptPage || ps.length > beforeCount) { scriptPage = scriptPage || ps[ps.length - 1]; break; }
  }
  if (scriptPage) {
    await scriptPage.bringToFront().catch(() => {});
    await scriptPage.waitForSelector('.monaco-editor .view-lines, .CodeMirror', { timeout: 30000 });
    await scriptPage.waitForTimeout(1200);
    await scriptPage.click('.monaco-editor .view-lines, .CodeMirror', { label: "코드 에디터에 올인원 스크립트 입력 중" });
    await scriptPage.keyboard.press(MOD + '+a');
    await scriptPage.keyboard.press('Backspace');
    await scriptPage.waitForTimeout(300);
    await scriptPage.keyboard.paste(ALL_IN_ONE_CODE);
    await scriptPage.waitForTimeout(700);
    await scriptPage.keyboard.press(MOD + '+s');
    await scriptPage.waitForTimeout(2000);
    scriptReady = true;
  }
} catch {}

await task.step("대시보드 · 8개 탭 · 4종 라이브 차트 자동 실행");
let ran = false;
if (scriptReady && scriptPage) {
  try {
    await scriptPage.clickFirst(
      'button[aria-label*="실행"], button[aria-label*="Run"], button:has-text("실행"), button:has-text("Run")',
      { label: "구글 시트 대시보드·차트 자동 생성 실행 중" }
    );
    await scriptPage.waitForTimeout(3500);
    const snap = await scriptPage.snapshot({ maxChars: 2000 }).catch(() => '');
    if (/권한\\s*검토|Review\\s*permissions|승인\\s*필요|Authorization\\s*required/i.test(snap)) {
      await task.askHuman(
        "구글 시트에 8개 탭과 4종 차트를 쓰려면 최초 1회 [권한 검토 → 계정 선택 → 허용]을 눌러 주세요. 완료되면 ELDO 상단 Done 버튼을 눌러 주세요!"
      );
      await scriptPage.waitForTimeout(2500);
    }
    ran = true;
  } catch {}
} else {
  await task.askHuman(
    "Apps Script 창을 자동으로 열지 못했어요. 구글 시트 [파일 → 가져오기 → 업로드]로 " + XLSX_FILE + " 를 올리거나, [확장 프로그램 → Apps Script]에 " + ALL_IN_ONE_FILE + " 코드를 붙여 넣어 실행한 뒤 Done을 눌러 주세요."
  );
}

await task.step("AI CFO 리포트 함께 열기");
if (CFO_URL) {
  try {
    const pCfo = await task.newPage();
    await pCfo.goto(CFO_URL, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
  } catch {}
}
await sheetPage.bringToFront().catch(() => {});
await task.done();
console.log(JSON.stringify({
  ok: true,
  state: ran ? 'built-with-charts' : 'sheet-opened',
  spaceId: task.spaceId || null,
  sheetUrl: await sheetPage.url().catch(() => curUrl),
  xlsxFile: XLSX_FILE,
  allInOneFile: ALL_IN_ONE_FILE,
}));
`.trim() + '\n';
}

export function openGoogleSheetsInEldo(pack, {config = {}, env = process.env} = {}) {
  if (pack.leaks && pack.leaks.length) {
    return {opened: false, reason: 'privacy-leaks', message: `개인정보 스캔에서 ${pack.leaks.length}건이 걸려 구글 시트로 열지 않았어요. 먼저 확인해 주세요.`};
  }
  const code = googleSheetsEldoScript({
    period: pack.period,
    title: pack.title,
    xlsxPath: pack.xlsxFile,
    gsPath: pack.gsFile,
    allInOnePath: pack.allInOneFile,
    cfoHtmlPath: pack.cfoReport,
  });
  const r = runEldoScript(code, {config, env, timeoutMs: 600000});
  if (!r.ok) return {opened: false, reason: r.reason, message: r.message};
  return {opened: true, browser: r.browser, ...r};
}
