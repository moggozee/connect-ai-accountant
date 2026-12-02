// `sheets`: Google Sheets executive workbook (with live formulas!) + 1-click Google Apps Script chart builder
// + ELDO browser upload/open workflow. Keeps strict privacy rules: masks card/account numbers to last 4 digits,
// scans the exported workbook before any cloud hand-off, and stops for human login in ELDO when needed.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {paths, loadConfig, TYPE_KO} from './workspace.mjs';
import {writeXlsx, colName} from './xlsx.mjs';
import {dashboardData} from './dashboard.mjs';
import {scanText} from './privacy.mjs';
import {choose, command, cabStatus, cabError, INSTALL_CAB} from './browser.mjs';
import {flagText} from './reconcile.mjs';

const KIND_KO = {card: '카드', bank: '계좌', 'tax-invoice': '세금계산서', 'cash-receipt': '현금영수증', 'biz-card': '홈택스 카드자료', receipt: '영수증'};
const LEVEL_KO = {fix: '자료 필요', look: '확인'};
const fx = (f, v, opts = {}) => ({f, v, ...opts});

// Build an 8-tab Google Sheets-optimized .xlsx with live formulas (=SUM, =AVERAGE, =IFERROR, net cashflow)
// plus a companion Google Apps Script (.gs) that builds a dark-gold visual dashboard with 4 native Google Sheets charts.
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

  // Tab 2: 02_12개월_흐름 (ready for Combo Chart & Entity Stacked Bar Chart in Google Sheets)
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

  // Tab 3: 03_카테고리별 (ready for Pie/Donut & MoM Bar Chart)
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
  const xlsxBuf = writeXlsx(sheets, {theme: 'sheets'});
  fs.writeFileSync(xlsxFile, xlsxBuf);

  const gsFile = path.join(dir, `구글시트_자동차트_${c.label}.gs`);
  const gsCode = buildAppsScript({period: c.label, title: D.title, entityCount: ents.length, monthsCount: A.monthly.length, catCount: A.cats.length, sumCount: validSum.length});
  fs.writeFileSync(gsFile, gsCode);

  // Privacy check on all exported text before any Google Drive / Sheets hand-off
  const serialized = JSON.stringify(sheets.map((s) => s.rows)) + '\n' + gsCode;
  const leaks = scanText(serialized);

  return {
    xlsxFile,
    gsFile,
    sheetNames: sheets.map((s) => s.name),
    tabCount: sheets.length,
    formulaCount: sheets.reduce((n, s) => n + s.rows.flat().filter((v) => v && typeof v === 'object' && v.f).length, 0),
    leaks,
    period: c.label,
    title: `세무회계 AI 에이전트 · ${D.title} (${c.label})`,
  };
}

// Companion Google Apps Script: formats every tab in obsidian x gold executive style and generates 4 live native Google Sheets charts on `00_대시보드`.
export function buildAppsScript({period, title, entityCount = 1, monthsCount = 12, catCount = 6, sumCount = 1}) {
  const mEnd = monthsCount + 1;
  const cEnd = Math.max(2, catCount + 1);
  const sEnd = Math.max(2, sumCount + 1);
  const entStartCol = 8; // H column in 02_12개월_흐름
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

  // Executive banner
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

  // KPI cards referencing 01_경영요약 live total row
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

  // Chart 1: 12-Month Income vs Spend + Net Cashflow Combo Chart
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

  // Chart 2: Spend by Category Donut Chart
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

  // Chart 3: Per-Entity 12-Month Comparison (개인 vs 법인)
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

  // Chart 4: Entity Spend vs Income Comparison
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
}
`;
}

// ELDO browser script: opens Google Sheets in a gold-framed agent space, hands off if Google login is required,
// or keeps the fresh sheet open ready for instant File -> Import -> Upload of the generated .xlsx.
export function googleSheetsEldoScript({title, xlsxPath, gsPath}) {
  return `
const spaceTitle = ${JSON.stringify(title)};
const xlsxFile = ${JSON.stringify(xlsxPath)};
const gsFile = ${JSON.stringify(gsPath)};
const task = await browser.createTaskSpace(spaceTitle);
const page = await task.newPage();
await page.goto('https://docs.google.com/spreadsheets/u/0/', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
await page.waitForTimeout(1500);
const url = page.url();
if (/accounts\\.google\\.com/i.test(url)) {
  await task.handOff('구글 로그인 화면 열어 뒀어요. 로그인은 직접 해 주세요. 다 되면 "됐어요" 라고 말해 주시면 구글 시트 가져오기를 이어서 할게요.');
  console.log(JSON.stringify({ ok: true, state: 'login-handoff', spaceId: task.id || null, url }));
} else {
  await page.goto('https://sheets.new', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(2000);
  await task.done();
  console.log(JSON.stringify({ ok: true, state: 'sheet-opened', spaceId: task.id || null, url: page.url(), xlsxFile, gsFile }));
}
`.trim() + '\n';
}

export function openGoogleSheetsInEldo(pack, {config = {}, env = process.env} = {}) {
  if (pack.leaks && pack.leaks.length) {
    return {opened: false, reason: 'privacy-leaks', message: `개인정보 스캔에서 ${pack.leaks.length}건이 걸려 구글 시트로 열지 않았어요. 먼저 확인해 주세요.`};
  }
  const picked = choose({config, env});
  const cmd = command(picked.browser, {agent: 'accountant', cabPath: config.cabPath, env});
  if (!cmd.file) return {opened: false, reason: 'not-installed', message: cmd.missing || `ELDO가 설치돼 있지 않아요. ${INSTALL_CAB}`};
  if (picked.browser === 'cab' && !cabStatus().running) {
    return {opened: false, reason: 'not-running', message: 'ELDO가 실행 중이 아니에요. ELDO.app을 먼저 켜거나 cab start 후 다시 실행해 주세요.'};
  }
  const code = googleSheetsEldoScript({title: pack.title, xlsxPath: pack.xlsxFile, gsPath: pack.gsFile});
  const r = spawnSync(cmd.file, cmd.args, {input: code, encoding: 'utf8', env: cmd.env, shell: cmd.shell, timeout: 60000});
  if (r.status !== 0) {
    const err = cabError(r.stderr) || (r.stderr || r.stdout || 'ELDO 실행 오류').trim();
    return {opened: false, reason: 'exec-error', message: err};
  }
  const line = (r.stdout || '').trim().split('\n').reverse().find((l) => l.startsWith('{'));
  let info = {};
  try { info = JSON.parse(line || '{}'); } catch {}
  return {opened: true, browser: cmd.label, ...info};
}
