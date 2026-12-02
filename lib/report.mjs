// `month`: the monthly close. One workbook (요약, 지출, 수입, 증빙, 확인필요, 파일), the missing list and a desk page.
// Every count on the page comes from the same list it shows, so a heading never says 6 over a table of 8.
import fs from 'node:fs';
import path from 'node:path';
import {paths, loadConfig, loadLedger, walk, packageName, TYPE_KO} from './workspace.mjs';
import {reconcile, summarize, parsePeriod, FLAGS, flagText} from './reconcile.mjs';
import {missingList, missingMarkdown} from './missing.mjs';
import {checklist, DISCLAIMER_KO} from './checklist.mjs';
import {deadlines} from './calendar.mjs';
import {writeXlsx} from './xlsx.mjs';
import {won, toCSV, daysBetween} from './parse.mjs';
import {writeDashboard} from './dashboard.mjs';
import {savingsReport, savingsMarkdown, SAVINGS_DISCLAIMER, STATUS_KO} from './savings.mjs';
import {buildStrategy, strategyMarkdown} from './strategy.mjs';
import {writeCfoReport} from './cfo.mjs';
import {buildGoogleSheetsPack} from './sheets.mjs';

const KIND_KO = {card: '카드', bank: '계좌', 'tax-invoice': '세금계산서', 'cash-receipt': '현금영수증', 'biz-card': '홈택스 카드자료', receipt: '영수증'};
export const LEVEL_KO = {fix: '자료 필요', look: '확인'};
export const READ_ME_LINE = '사장님 자료를 세무회계 AI 에이전트가 모아서 정리한 거예요. 계정과목, 확인할 것, 질문은 정리하면서 붙인 메모라서 최종 판단은 세무사님께 부탁드려요. 이 폴더는 사장님이 직접 보내 드린 거예요.';
export const BOTTOM_LINE = '세무회계 AI 에이전트는 자료를 모으고 정리해서 준비까지만 해요. 경비 인정, 공제, 세금 계산 같은 최종 판단은 세무사님이 해요. 아무것도 신고하거나 보내지 않아요.';
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const amountHtml = (t) => { const m = /^(.*?) \((\w{3} [\d.]+)\)$/.exec(t); return m ? `${esc(m[1])}<span class="cur">${esc(m[2])}</span>` : esc(t); };
const amountText = (x) => (x.currency && x.currency !== 'KRW' ? `${x.currency} ${Number(x.amount).toFixed(2)}` : `${won(x.amount)}원`) + (x.fxAmount && x.currency === 'KRW' ? ` (${x.fxCurrency} ${Number(x.fxAmount).toFixed(2)})` : '');

// One row per payment or document a person has to look at (all its flags together), plus one per total that does not add up.
// The page heading, the top tile, the xlsx sheet, the package csv and the terminal all count this same list.
export function checkRowsOf(view, summary, cfg) {
  const order = new Map(cfg.entities.map((e, i) => [e.id, i]));
  const name = (id) => cfg.entities.find((e) => e.id === id)?.name || '(모름)';
  const rows = [];
  for (const x of view) {
    const issues = x.flags.map((f) => ({code: f.code, ...FLAGS[f.code]})).filter((F) => F.level && F.level !== 'note').sort((a, b) => (a.level === 'fix' ? 0 : 1) - (b.level === 'fix' ? 0 : 1));
    if (!issues.length) continue;
    rows.push({level: issues.some((i) => i.level === 'fix') ? 'fix' : 'look', codes: issues.map((i) => i.code), issues: issues.map((i) => ({level: i.level, code: i.code, what: i.ko, todo: i.todo})), date: x.date || '', entity: x.entity || null, entityName: name(x.entity), desc: x.desc, amount: x.amount, amountText: amountText(x), what: issues.map((i) => i.ko).join(' / '), todo: issues.map((i) => i.todo).join(' / '), file: x.source?.file || ''});
  }
  for (const s of summary) for (const d of s.diffs) {
    const what = `${FLAGS.TOTAL_DIFF.ko}. 카드사 ${won(d.card)}원, 홈택스 ${won(d.biz)}원으로 ${d.diff > 0 ? '카드사' : '홈택스'} 쪽이 ${won(Math.abs(d.diff))}원 많아요 (비교 범위: 설정에 넣은 카드의 국내 결제)`;
    rows.push({level: FLAGS.TOTAL_DIFF.level, codes: ['TOTAL_DIFF'], issues: [{level: FLAGS.TOTAL_DIFF.level, code: 'TOTAL_DIFF', what, todo: FLAGS.TOTAL_DIFF.todo}], date: d.month, entity: s.entity, entityName: s.name, desc: '카드사 합계와 홈택스 카드자료', amount: d.diff, amountText: `${won(d.diff)}원 차이`, what, todo: FLAGS.TOTAL_DIFF.todo, file: ''});
  }
  const lv = {fix: 0, look: 1};
  return rows.sort((a, b) => lv[a.level] - lv[b.level] || (order.get(a.entity) ?? 99) - (order.get(b.entity) ?? 99) || a.date.localeCompare(b.date));
}

export function close(ws, periodText, {entity = null, today = new Date().toISOString().slice(0, 10)} = {}) {
  const cfg = loadConfig(ws);
  const p = paths(ws);
  const per = parsePeriod(periodText);
  const ledger = loadLedger(ws);
  if (!ledger.records.length) throw new Error('The ledger is empty. Put files in inbox/ and run import first.');
  const r = reconcile(ledger.records, cfg, {period: per});
  const pick = (x) => !entity || x.entity === entity;
  const view = r.records.filter(pick);
  const all = r.all.filter(pick);
  const ents = entity ? cfg.entities.filter((e) => e.id === entity) : cfg.entities;
  if (entity && !ents.length) throw new Error(`no entity "${entity}" in accountant.json`);
  const sub = {...cfg, entities: ents};
  const summary = summarize(view, sub, r.diffs.filter((d) => d.month >= per.from.slice(0, 7) && d.month <= per.to.slice(0, 7) && pick(d)));
  const missing = missingList(all, sub, per);
  const flagCount = {};
  for (const x of view) for (const f of x.flags) flagCount[f.code] = (flagCount[f.code] || 0) + 1;
  const checkRows = checkRowsOf(view, summary, cfg);
  const accounts = [...new Set(view.map((x) => x.account_suggest).filter(Boolean))];
  const checks = checklist({flags: flagCount, accounts, diffs: summary.reduce((n, s) => n + s.diffs.length, 0), entities: ents.length, income: summary.reduce((n, s) => n + s.income, 0), types: new Set(ents.map((e) => e.type))});
  const year = +per.to.slice(0, 4);
  const upcoming = ents.flatMap((e) => [...deadlines(e, year, {holidays: cfg.holidays}), ...deadlines(e, year + 1, {holidays: cfg.holidays})]).filter((d) => d.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);

  const dir = path.join(p.out, per.label + (entity ? '_' + entity : ''));
  fs.mkdirSync(dir, {recursive: true});
  const entName = (id) => cfg.entities.find((e) => e.id === id)?.name || '(모름)';
  const byId = new Map(r.all.map((x) => [x.id, x]));
  const evText = (x) => x.evidence.map((id) => byId.get(id)).filter(Boolean).map((e) => `${KIND_KO[e.kind]} ${e.doc || e.source.file}`).join(' / ');
  const flagsText = (x) => x.flags.map(flagText).join(' / ');
  const out = view.filter((x) => x.direction === 'out' && ['card', 'bank'].includes(x.kind));
  const inc = view.filter((x) => x.direction === 'in');
  const evid = view.filter((x) => ['receipt', 'tax-invoice', 'cash-receipt', 'biz-card'].includes(x.kind) && x.direction === 'out');

  // what goes to the tax accountant, per business: ready (the package folder is there) or what it will hold
  const packages = ents.map((e) => {
    const name = packageName(e, per.label);
    const pdir = path.join(p.out, name);
    const zip = pdir + '.zip';
    const mine = view.filter((x) => x.entity === e.id);
    const plan = {evidence: mine.filter((x) => x.kind === 'receipt' && x.doc).length, originals: new Set(mine.filter((x) => x.kind !== 'receipt').map((x) => x.source.file)).size};
    if (fs.existsSync(pdir) && fs.existsSync(zip)) {
      const files = walk(pdir).map((f) => path.relative(pdir, f).split(path.sep).join('/'));
      return {entity: e.id, entityName: e.name, name, ready: true, files: files.length, evidence: files.filter((f) => f.startsWith('02_증빙/') && !f.endsWith('.csv')).length, originals: files.filter((f) => f.startsWith('03_원본자료/')).length, ...{plan}};
    }
    return {entity: e.id, entityName: e.name, name, ready: false, plan};
  });

  const sheets = [
    {name: '요약', rows: [['사업체', '카드 지출', '계좌 지출(내부이체·카드대금 빼고)', '증빙만 있는 지출', '들어온 돈', '매출 세금계산서', '매입 세액(홈택스 자료)', '매출 세액', '확인할 것(건)', '줄 수'],
      ...summary.map((s) => [s.name, s.card, s.bank, s.evidenceOnly, s.income, s.salesInvoices, s.vatPurchase, s.vatSales, checkRows.filter((c) => c.entity === s.entity).length, s.rows]),
      [], ['기간', per.label], ['만든 날', today], ['안내', '계정과목은 제안이에요. 경비 인정, 공제 여부는 세무사님이 정해요.']]},
    {name: '지출', rows: [['날짜', '사업체', '어디서', '금액(원)', '외화', '수단', '카드/계좌', '계정과목(제안)', '증빙', '확인할 것', '원본 파일', '줄'],
      ...out.map((x) => [x.date, entName(x.entity), x.desc, x.amount, x.fxAmount ? `${x.fxCurrency} ${x.fxAmount}` : '', KIND_KO[x.kind], x.card || x.account || '', x.account_suggest || '', evText(x), flagsText(x), x.source.file, x.source.row || ''])]},
    {name: '수입', rows: [['날짜', '사업체', '어디서', '금액(원)', '종류', '확인할 것', '원본 파일'], ...inc.map((x) => [x.date, entName(x.entity), x.desc, x.amount, KIND_KO[x.kind], flagsText(x), x.source.file])]},
    {name: '증빙', rows: [['날짜', '사업체', '발행처', '금액', '통화', '공급가액', '세액', '종류', '결제 내역과 맞춤', '파일', '확인할 것'],
      ...evid.map((x) => [x.date || '', entName(x.entity), x.desc, x.amount, x.currency || 'KRW', x.supply ?? '', x.vat ?? '', KIND_KO[x.kind], x.paidBy ? 'O' : '', x.doc || x.source.file, flagsText(x)])]},
    {name: '확인필요', rows: [['구분', '날짜', '사업체', '어디서', '금액', '무엇이 문제', '할 일', '원본 파일'],
      ...checkRows.map((c) => [LEVEL_KO[c.level], c.date, c.entityName, c.desc, c.amount, c.what, c.todo, c.file])]},
    {name: '파일', rows: [['파일', '종류', '줄 수', '메모'], ...ledger.files.map((f) => [f.file, KIND_KO[f.kind] || f.kind || '', f.rows, f.note || ''])]},
  ];
  // two copies of the same sheet: black x gold for the screen, plain white for the printer and the tax accountant
  const xlsx = path.join(dir, `비용표_${per.label}.xlsx`);
  fs.writeFileSync(xlsx, writeXlsx(sheets, {theme: 'dark'}));
  const xlsxPrint = path.join(dir, `비용표_${per.label}_인쇄용.xlsx`);
  fs.writeFileSync(xlsxPrint, writeXlsx(sheets, {theme: 'print'}));
  const csv = path.join(dir, `지출_${per.label}.csv`);
  fs.writeFileSync(csv, toCSV(sheets[1].rows));
  const missMd = path.join(dir, `빠진자료_${per.label}.md`);
  fs.writeFileSync(missMd, missingMarkdown(missing, per));
  const checkMd = path.join(dir, `절세점검_${per.label}.md`);
  fs.writeFileSync(checkMd, [`# 절세 점검표 (${per.label})`, '', DISCLAIMER_KO, '', ...checks.map((c) => `## ${c.hit ? '[내 자료에 있음] ' : ''}${c.title}\n\n- 내 자료에서 볼 곳: ${c.look}\n- 세무사님께: ${c.ask}\n- 근거: ${c.sources.map((s) => `[${s.name}](${s.url})`).join(' · ')}\n`)].join('\n'));
  const savings = savingsReport({view, ents, summary, flagCount, period: per.label, ws});
  const savingsMd = path.join(dir, `증빙없는돈_세무사질문_${per.label}.md`);
  fs.writeFileSync(savingsMd, savingsMarkdown(savings, per.label));
  const strategy = buildStrategy({view, all: r.all, ents, summary, intercompany: r.intercompany, cfg, period: per.label, ws});
  const strategyMd = path.join(dir, `절세전략_세무사질문_${per.label}.md`);
  fs.writeFileSync(strategyMd, strategyMarkdown(strategy));
  const html = path.join(dir, 'index.html');
  const stats = {files: ledger.files.filter((f) => f.rows > 0).length, rows: view.length};
  fs.writeFileSync(html, deskPage({per, cfg, ents, summary, checkRows, missing, checks, upcoming, today, packages, stats, entity, savings, strategy}));
  const dashboard = entity ? null : writeDashboard(ws, periodText, {today}).file;
  const outResult = {dir, label: per.label, dashboard, xlsx, xlsxPrint, csv, missingMd: missMd, checklistMd: checkMd, html, summary, flagCount, checkRows, missing, checks, upcoming, packages, view, savings, savingsMd, strategy, strategyMd, intercompany: r.intercompany, ledgerFiles: ledger.files};
  if (!entity) {
    const cfo = writeCfoReport(ws, periodText, outResult, {today});
    const sheetsPack = buildGoogleSheetsPack(ws, periodText, outResult, {today});
    outResult.cfoReport = cfo.file;
    outResult.cfoData = cfo.data;
    outResult.sheetsXlsx = sheetsPack.xlsxFile;
    outResult.sheetsGs = sheetsPack.gsFile;
    outResult.sheetsAllInOneGs = sheetsPack.allInOneFile;
    outResult.sheetsMeta = sheetsPack;
  }
  return outResult;
}

const MONTH_TITLE = (per) => {
  const m = /^(\d{4})-(\d{2})$/.exec(per.label);
  return m ? `${m[1]}년 ${+m[2]}월` : per.label;
};

export function deskPage({per, cfg, ents, summary, checkRows, missing, checks, upcoming, today, packages, stats, entity, savings, strategy}) {
  const sample = !!cfg.sample;
  const nFix = checkRows.filter((c) => c.level === 'fix').length;
  const nLook = checkRows.length - nFix;
  const nUrgent = missing.filter((m) => m.urgent).length;
  const hits = checks.filter((c) => c.hit);
  const ready = packages.filter((p) => p.ready).length;
  const entOf = (id) => ents.find((e) => e.id === id);
  const toneOf = (id) => Math.max(0, ents.findIndex((e) => e.id === id)) % 3;
  const chip = (id, label) => `<span class="chip t${toneOf(id)}">${esc(label)}</span>`;

  const tiles = `<div class="tiles">
  <a class="tile" href="#check"><div class="tk">확인할 것</div><div class="tn"><span class="cu" data-to="${checkRows.length}">${checkRows.length}</span><small>건</small></div><div class="ts">${nFix ? `<b class="c-fix">자료 필요 ${nFix}</b>` : '자료 필요 0'} · 확인 ${nLook}</div></a>
  <a class="tile" href="#missing"><div class="tk">빠진 자료</div><div class="tn"><span class="cu" data-to="${missing.length}">${missing.length}</span><small>개</small></div><div class="ts">${nUrgent ? `<b class="c-look">먼저 받을 것 ${nUrgent}</b>` : '먼저 받을 것 0'} · 받는 곳까지 적어 뒀어요</div></a>
  <a class="tile" href="#send"><div class="tk">세무사님께 보낼 것</div><div class="tn"><span class="cu" data-to="${ready}">${ready}</span><small class="nw">/${packages.length} 폴더 만듦</small></div><div class="ts">아직 안 보냈어요 · ${hits.length ? `여쭤볼 것 ${hits.length}개` : '여쭤볼 것 없음'}</div></a>
</div>`;

  const card = (s) => {
    const e = entOf(s.entity) || {};
    const spent = s.card + s.bank;
    const cardPct = spent > 0 ? Math.round((s.card / spent) * 100) : 0;
    const nChk = checkRows.filter((c) => c.entity === s.entity).length;
    const nMiss = missing.filter((m) => m.entity === s.name).length;
    return `<section class="ent t${toneOf(s.entity)}">
  <div class="eh"><div><div class="en">${esc(s.name)}</div><div class="et">${esc(TYPE_KO[e.type] || e.type || '')}${e.about ? ' · ' + esc(e.about) : ''}</div></div>
  <div class="eflags">${nChk ? `<span>확인할 것 ${nChk}</span>` : ''}${nMiss ? `<span>빠진 자료 ${nMiss}</span>` : ''}</div></div>
  <div class="big"><div class="bk">카드와 계좌로 나간 돈 <span class="dim">내 계좌끼리 옮긴 돈, 카드대금은 뺐어요</span></div><div class="bn"><span class="cu" data-to="${spent}">${won(spent)}</span><small>원</small></div></div>
  <div class="bar" role="img" aria-label="카드 ${cardPct}%, 계좌 ${100 - cardPct}%"><i style="--w:${cardPct}%;width:${cardPct}%"></i></div>
  <div class="split"><div><span class="dot d1"></span>카드 <b>${won(s.card)}</b></div><div><span class="dot d2"></span>계좌 <b>${won(s.bank)}</b></div></div>
  <dl class="kv">
    <div><dt>계좌 입금 합계 <span class="dim">내 계좌끼리 옮긴 돈은 뺐어요</span></dt><dd>${won(s.income)}원</dd></div>
    ${s.salesInvoices ? `<div><dt>매출 세금계산서 발행액 <span class="dim">부가세 포함</span></dt><dd>${won(s.salesInvoices)}원</dd></div>` : ''}
    <div><dt>홈택스 자료상 매입세액 <span class="dim">공제 여부는 세무사님 확인</span></dt><dd>${won(s.vatPurchase)}원</dd></div>
    ${s.evidenceOnly ? `<div><dt>증빙만 있는 지출</dt><dd>${won(s.evidenceOnly)}원</dd></div>` : ''}
  </dl>
</section>`;
  };

  const checkList = checkRows.length ? `<div class="rows" data-count="${checkRows.length}">${checkRows.map((c) => `<div class="row chk-row ${c.level}">
  <div class="c1"><span class="lv ${c.level}">${LEVEL_KO[c.level]}</span>${chip(c.entity, c.entityName)}</div>
  <div class="c2 what">${esc(c.desc)} <span class="dim">${esc(c.date)}</span></div>
  <div class="c3 num">${amountHtml(c.amountText)}</div>
  <div class="c4">${c.issues.map((i) => `<div class="why">${esc(i.what)}</div><div class="todo">${esc(i.todo)}</div>`).join('')}</div>
</div>`).join('')}</div>` : '<p class="empty">확인할 것이 없어요.</p>';

  const missList = missing.length ? `<div class="rows" data-count="${missing.length}">${missing.map((m) => `<div class="row miss-row">
  <div class="c1">${m.urgent ? '<span class="lv look">먼저</span>' : '<span class="lv soft">보통</span>'}${chip((ents.find((e) => e.name === m.entity) || {}).id, m.entity)}</div>
  <div class="c2 what">${esc(m.what)}</div>
  <div class="c4"><div class="why">${esc(m.why)}</div><div class="todo">어디서: ${esc(m.where)}</div><div class="todo">넣을 곳: <code>${esc(m.put)}</code></div></div>
</div>`).join('')}</div>` : '<p class="empty">빠진 자료가 없어요.</p>';

  const pkgCards = packages.map((pk) => `<div class="pkg ${pk.ready ? 'ok' : ''}">
  <div class="ph">${chip(pk.entity, pk.entityName)}<span class="st">${pk.ready ? '폴더 만듦 · 안 보냄' : '아직 안 묶음'}</span></div>
  ${pk.ready ? `<div class="pn"><a href="../${encodeURIComponent(pk.name)}/">${esc(pk.name)}/</a><br><a class="dim" href="../${encodeURIComponent(pk.name)}.zip">${esc(pk.name)}.zip</a></div>
  <ul class="files"><li><b>00</b> 읽어주세요.md</li><li><b>01</b> 비용표 <span class="dim">흰 바탕 인쇄용</span></li><li><b>02</b> 증빙 ${pk.evidence}개 <span class="dim">날짜_발행처_금액</span></li><li><b>03</b> 원본자료 ${pk.originals}개 · 확인필요.csv</li><li><b>04</b> 빠진자료.md · <b>05</b> 절세전략_세무사질문.md</li></ul>
  <div class="dim small">파일 ${pk.files}개 · 정리한 문서에서 카드번호, 주민번호 형태 없음 · 사진, PDF 원본은 보내기 전에 한 번 봐 주세요</div>`
    : `<ul class="files"><li>비용표, 증빙 ${pk.plan.evidence}개, 원본자료 ${pk.plan.originals}개, 확인할 것, 빠진 자료</li></ul><div class="cmdline"><code>package ${esc(per.label)} --entity ${esc(pk.entity)}</code></div>`}
</div>`).join('');

  const scope = (c) => (c.for === '개인' && ents.some((e) => e.type === '법인') ? `${chip((ents.find((e) => e.type.startsWith('개인')) || {}).id, '개인사업자만')} ` : '');
  const askList = hits.length ? `<ol class="asks">${hits.map((c) => `<li><div class="what">${scope(c)}${esc(c.ask)}</div><div class="todo">${esc(c.title)} · 근거 ${c.sources.map((s) => `<a href="${esc(s.url)}">${esc(s.name)}</a>`).join(' · ')}</div></li>`).join('')}</ol>` : '';
  const rest = checks.filter((c) => !c.hit);

  const sv = savings || {missed: [], total: 0, count: 0, programs: [], news: [], rules: {}};
  const money = `<h2 id="money">증빙 없는 돈 <span class="n">${sv.count}건</span></h2>
<p class="lead">증빙이 없어서 비용으로 못 넣을 수도 있는 돈이에요. 증빙을 찾아오면 장부에 넣을 수 있는지는 세무사님이 봐요.</p>
${sv.count ? `<div class="money"><div class="mtot"><div class="mk">모두</div><div class="mbig"><span class="cu" data-to="${sv.total}">${won(sv.total)}</span><small>원</small></div></div>
<div class="mlist">${sv.missed.filter((m) => m.count).map((m) => m.rows.map((x) => `<div class="mrow">${chip(m.entity, m.entityName)}<span class="what">${esc(x.desc)}</span><span class="dim">${esc(x.date)} · ${esc(x.why)}</span><span class="num">${won(x.amount)}원${x.fx ? `<span class="cur">${esc(x.fx)}</span>` : ''}</span></div>`).join('')).join('')}</div></div>` : '<p class="empty">증빙이 없는 지출을 못 찾았어요.</p>'}
<h3 class="sub3">내 숫자로 본 제도 <span class="dim">${sv.programs.filter((p) => p.status === 'ask').length}개 여쭤볼 것 · 세금이 얼마 줄어드는지는 말하지 않아요</span></h3>
<div class="progs">${sv.programs.map((p) => `<div class="prog ${p.status}"><div class="ph">${chip(p.entity, p.entityName)}<span class="st">${esc(STATUS_KO[p.status])}</span></div><div class="pt">${esc(p.title)}</div>${p.facts.length ? `<ul class="facts">${p.facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}<div class="q">세무사님께: ${esc(p.question)}</div><div class="todo">${esc(p.law)} · ${p.sources.map((x) => `<a href="${esc(x.url)}">${esc(x.name)}</a>`).join(' · ')}</div></div>`).join('')}</div>
<p class="lead small">${esc(SAVINGS_DISCLAIMER)}</p>`;
  const news = sv.news.length ? `<h2 id="law">세법 소식 <span class="n">공식 페이지에서 확인 ${esc(sv.rules.checked || '')}</span></h2>
<p class="lead">세법은 해마다 바뀌어요. 국가법령정보센터, 국세청, 재정경제부 페이지만 보고 적었어요. 정부안은 보여 드리기만 하고 계산에는 안 써요.</p>
<div class="news">${sv.news.map((c) => `<div class="nw-card ${c.applies ? '' : 'prop'}"><div class="ph"><span class="st">${esc(c.status)}</span>${c.effective ? `<span class="dim">${esc(c.effective)}부터</span>` : ''}</div><div class="pt">${esc(c.title)}</div><div class="ba"><span class="before">${esc(c.before)}</span><span class="arrow">→</span><span class="after">${esc(c.after)}</span></div><div class="todo">${esc(c.why)}</div><div class="todo">근거 ${c.sources.map((x) => `<a href="${esc(x.url)}">${esc(x.name)}</a>`).join(' · ')}</div></div>`).join('')}</div>` : '';

  const pBadge = {high: '우선 확인', medium: '함께 검토', check: '정기 점검'};
  const stratBlock = strategy ? `<h2 id="strategy">${strategy.dualPlaybook ? '개인+법인 전략 · 세무사 질문서' : '절세 전략 · 세무사 질문서'} <span class="n">${strategy.opportunities.length}개 항목</span></h2>
<p class="lead">${esc(strategy.disclaimer)} <a href="절세전략_세무사질문_${encodeURIComponent(per.label)}.md">전략 전체(.md)</a></p>
${strategy.dualPlaybook ? `<div class="progs">${strategy.dualPlaybook.incomeMixChannels.map((ch) => `<div class="prog ask"><div class="ph"><span class="st">개인+법인 소득 배분</span></div><div class="pt">${esc(ch.channel)}</div><ul class="facts"><li>${esc(ch.structure)}</li><li>${esc(ch.current)}</li><li>${esc(ch.watch)}</li></ul><div class="q">세무사님께: ${esc(ch.question)}</div><div class="todo">근거 ${ch.sources.map((x) => `<a href="${esc(x.url)}">${esc(x.name)}</a>`).join(' · ')}</div></div>`).join('')}</div>
<div class="prog ask" style="margin-top:12px"><div class="ph"><span class="st">특수관계인 거래 · 개인↔법인 자금 이동</span><span class="dim">세금계산서 ${strategy.dualPlaybook.intercompanySection.invoices.length}건 · 무증빙 이체 ${strategy.dualPlaybook.intercompanySection.transfersWithoutInvoice.length}건 · 법인→대표 인출 ${strategy.dualPlaybook.intercompanySection.directorDraws.length}건</span></div>
<div class="pt">개인사업자 ↔ 법인 매출 세금계산서 5대 필수 서류 &amp; 자금 점검</div>
<ul class="facts">${strategy.dualPlaybook.intercompanySection.docsChecklist.map((d) => `<li><b>${esc(d.title)}</b> — ${esc(d.detail)}</li>`).join('')}</ul>
${strategy.dualPlaybook.intercompanySection.invoices.length ? `<ul class="facts">${strategy.dualPlaybook.intercompanySection.invoices.map((inv) => `<li>[${inv.status === 'matched' ? '일치' : '점검필요'}] ${esc(inv.date)} ${esc(inv.fromName)} → ${esc(inv.toName)} ${won(inv.amount)}원 · ${esc(inv.note)}</li>`).join('')}</ul>` : ''}
${strategy.dualPlaybook.intercompanySection.transfersWithoutInvoice.length ? `<ul class="facts">${strategy.dualPlaybook.intercompanySection.transfersWithoutInvoice.map((tr) => `<li>[${esc(tr.flow)} 무증빙 이체] ${esc(tr.date)} ${esc(tr.fromName)} → ${esc(tr.toName)} ${won(tr.amount)}원 · ${esc(tr.question)}</li>`).join('')}</ul>` : ''}
${strategy.dualPlaybook.intercompanySection.directorDraws.length ? `<ul class="facts">${strategy.dualPlaybook.intercompanySection.directorDraws.map((dr) => `<li>[법인→대표 인출] ${esc(dr.date)} ${esc(dr.entityName)} → ${esc(dr.desc)} ${won(dr.amount)}원 · ${esc(dr.question)}</li>`).join('')}</ul>` : ''}
<div class="q">세무사님께: ${esc(strategy.dualPlaybook.intercompanySection.question)}</div>
<div class="todo">근거 ${strategy.dualPlaybook.intercompanySection.sources.map((x) => `<a href="${esc(x.url)}">${esc(x.name)}</a>`).join(' · ')}</div></div>` : ''}
<div class="progs" style="margin-top:12px">${strategy.opportunities.slice(0, 6).map((op) => `<div class="prog ${op.priority === 'high' ? 'ask' : 'info'}"><div class="ph"><span class="st">${esc(pBadge[op.priority] || op.priority)}</span><span class="dim">${esc(op.area)}</span></div><div class="pt">${esc(op.title)}</div><ul class="facts"><li>${esc(op.why)}</li><li>준비: ${esc(op.action)}</li></ul><div class="q">세무사님께: ${esc(op.question)}</div>${op.sources.length ? `<div class="todo">근거 ${op.sources.map((x) => `<a href="${esc(x.url)}">${esc(x.name)}</a>`).join(' · ')}</div>` : ''}</div>`).join('')}</div>` : '';

  const dday = (d) => { const n = daysBetween(today, d); return n === 0 ? 'D-DAY' : `D-${n}`; };
  const timeline = upcoming.length ? `<div class="tl">${upcoming.map((d) => `<div class="tr"><div class="td num">${esc(d.date.slice(5).replace('-', '.'))}<span>${esc(d.date.slice(0, 4))}년 · ${esc(dday(d.date))}</span></div><div class="tw">${chip(d.entity, d.entityName)}<div class="what">${esc(d.title)}</div><div class="todo">${esc(d.cover)}${d.base !== d.date ? ` · 원래 ${esc(d.base)}, 주말이나 공휴일이라 다음 평일로` : ''}${d.note ? ` · ${esc(d.note)}` : ''}</div></div></div>`).join('')}</div>` : '<p class="empty">이 기간 뒤로 잡힌 일정이 없어요.</p>';

  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(MONTH_TITLE(per))} 마감 · 세무회계 AI 에이전트</title>
<style>
:root{--bg:#0A0908;--bg2:#12100D;--bg3:#181511;--ink:#EEE6D8;--dim:#A39A8B;--faint:#2A2520;--line:#221E1A;--gold:#D6892A;--gold2:#F0B566;--fix:#E8776B;--t0:#D6892A;--t1:#7FB3D5;--t2:#9CC59A}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;word-break:keep-all;overflow-wrap:anywhere;background:var(--bg);color:var(--ink);font:300 15px/1.6 -apple-system,"SF Pro Text","Apple SD Gothic Neo","Pretendard","Noto Sans KR",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
body:before{content:"";position:fixed;inset:0;pointer-events:none;background:radial-gradient(1100px 500px at 85% -10%,rgba(214,137,42,.10),transparent 60%)}
a{color:var(--gold2);text-decoration:none}a:hover{text-decoration:underline}
.wrap{position:relative;max-width:1120px;margin:0 auto;padding:36px 24px 72px}
.top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
.brand{font-size:12px;letter-spacing:.26em;color:var(--dim);font-weight:400}.brand b{color:var(--gold);font-weight:500}
.dash{display:grid;grid-template-columns:auto 1fr auto;gap:4px 16px;align-items:center;margin:18px 0 6px;padding:16px 20px;border:1px solid rgba(214,137,42,.55);border-radius:14px;background:linear-gradient(90deg,rgba(214,137,42,.14),transparent);color:var(--ink);text-decoration:none}.dash span{font-weight:600;font-size:17px;color:var(--gold2)}.dash small{color:var(--dim);font-size:13px}.dash b{font-size:13px;color:#120c05;background:var(--gold2);border-radius:99px;padding:5px 14px}
.sample{font-size:12px;color:var(--gold2);border:1px solid rgba(214,137,42,.55);border-radius:99px;padding:3px 12px;letter-spacing:.04em}
h1{font-family:"AppleMyungjo","Nanum Myeongjo","Noto Serif KR",Georgia,serif;font-weight:400;font-size:clamp(38px,6vw,64px);letter-spacing:-.01em;line-height:1.1;margin:22px 0 8px}
h1 em{font-style:normal;color:var(--gold2)}
.sub{color:var(--dim);font-size:14px}
.rule{height:1px;background:linear-gradient(90deg,var(--gold),transparent);margin:26px 0 22px;opacity:.6}
.tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.tile{display:block;color:inherit;background:var(--bg2);border:1px solid var(--faint);border-radius:16px;padding:16px 18px 14px;transition:border-color .2s}
.tile:hover{text-decoration:none;border-color:rgba(214,137,42,.6)}
.tk{font-size:13px;color:var(--dim)}.tn{font-size:44px;font-weight:200;line-height:1.15;font-variant-numeric:tabular-nums;color:var(--ink)}.tn small{font-size:15px;color:var(--dim);margin-left:4px;font-weight:300}
.ts{font-size:13px;color:var(--dim)}.c-fix{color:var(--fix);font-weight:500}.c-look{color:var(--gold2);font-weight:500}
.ents{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:14px;margin-top:14px}
.ent{background:linear-gradient(180deg,var(--bg3),var(--bg2));border:1px solid var(--faint);border-radius:18px;padding:20px 22px;border-top:2px solid var(--tone)}
.ent.t0,.chip.t0{--tone:var(--t0)}.ent.t1,.chip.t1{--tone:var(--t1)}.ent.t2,.chip.t2{--tone:var(--t2)}
.eh{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}
.en{font-size:21px;font-weight:500;color:var(--ink)}.et{font-size:13px;color:var(--dim)}
.eflags{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}.eflags span{font-size:12px;color:var(--dim);border:1px solid var(--faint);border-radius:99px;padding:2px 9px;white-space:nowrap}
.big{margin-top:16px}.bk{font-size:13px;color:var(--dim)}.bn{font-size:clamp(36px,5vw,48px);font-weight:200;letter-spacing:-.01em;font-variant-numeric:tabular-nums;line-height:1.15}.bn small{font-size:18px;color:var(--dim);margin-left:3px}
.bar{height:6px;border-radius:99px;background:rgba(238,230,216,.16);margin:12px 0 8px;overflow:hidden}.bar i{display:block;height:100%;background:var(--tone);border-radius:99px}
.split{display:flex;gap:18px;font-size:13px;color:var(--dim);flex-wrap:wrap}.split b{color:var(--ink);font-weight:400;font-variant-numeric:tabular-nums;margin-left:4px}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px}.d1{background:var(--tone)}.d2{background:rgba(238,230,216,.3)}
.kv{margin:14px 0 0;border-top:1px solid var(--line)}.kv div{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid var(--line)}
.kv dt{color:var(--dim);font-size:14px}.kv dt .dim,.bk .dim{display:block;font-size:12px;opacity:.85}.kv dd{margin:0;font-variant-numeric:tabular-nums;white-space:nowrap}
h2{display:flex;align-items:baseline;gap:12px;font-weight:300;font-size:24px;margin:52px 0 6px;color:var(--ink)}h2 .n{font-size:15px;color:var(--gold2);font-weight:400}
h2:before{content:"";width:22px;height:1.5px;background:var(--gold);align-self:center}
.lead{color:var(--dim);font-size:14px;margin:0 0 14px}
.rows{border-top:1px solid var(--faint)}
.row{display:grid;grid-template-columns:190px minmax(0,1fr) auto;grid-template-areas:"c1 c2 c3" "c1 c4 c3";column-gap:16px;row-gap:2px;padding:14px 4px;border-bottom:1px solid var(--line);align-items:start}
.miss-row{grid-template-areas:"c1 c2 c2" "c1 c4 c4"}
.c1{grid-area:c1}.c2{grid-area:c2}.c3{grid-area:c3}.c4{grid-area:c4}
.c1{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.lv{font-size:12px;border-radius:6px;padding:2px 8px;font-weight:500;white-space:nowrap}.lv.fix{color:#1a0d0b;background:var(--fix)}.lv.look{color:#1a1206;background:var(--gold2)}.lv.soft{color:var(--dim);border:1px solid var(--faint);font-weight:400}
.chip{font-size:12px;color:var(--ink);border:1px solid var(--faint);border-left:3px solid var(--tone);border-radius:6px;padding:1px 8px;white-space:nowrap}
.what{font-weight:400}.why{color:var(--ink);font-size:14px;margin-top:4px}.todo{color:#B8AD9E;font-size:13px;line-height:1.6;font-weight:400;margin-top:1px}
.c3 .cur{display:block;font-size:12px;color:var(--dim)}
.asks a,.chk a{text-decoration:underline;text-underline-offset:.18em;text-decoration-color:rgba(240,181,102,.45)}
a:focus-visible,.tile:focus-visible{outline:2px solid var(--gold);outline-offset:4px}
.role{margin-top:10px;font-size:14px;color:var(--gold2)}
.num{font-variant-numeric:tabular-nums lining-nums;white-space:nowrap;text-align:right}.c3{font-size:16px;font-weight:400}
.dim{color:var(--dim)}.small{font-size:12px}.empty{color:var(--dim)}
code{font-family:"SF Mono",Menlo,Consolas,monospace;font-size:12px;background:rgba(238,230,216,.06);padding:1px 6px;border-radius:5px;color:var(--ink)}
.pkgs{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:12px}
.pkg{background:var(--bg2);border:1px solid var(--faint);border-radius:16px;padding:16px 18px}.pkg.ok{border-color:rgba(214,137,42,.45)}
.ph{display:flex;justify-content:space-between;align-items:center;gap:8px}.st{font-size:12px;color:var(--dim)}.pkg.ok .st{color:var(--gold2)}
.pn{margin:10px 0 6px;font-size:14px;word-break:break-all}.files{list-style:none;padding:0;margin:8px 0;font-size:14px}.files li{padding:3px 0}.files b{display:inline-block;width:26px;color:var(--gold);font-weight:400;font-variant-numeric:tabular-nums}
.cmdline{margin-top:6px}
.asks{margin:18px 0 0;padding-left:22px}.asks li{padding:8px 0;border-bottom:1px solid var(--line)}.asks li::marker{color:var(--gold);font-variant-numeric:tabular-nums}
.tl{border-left:1px solid var(--faint);margin-left:6px}
.tr{display:grid;grid-template-columns:110px minmax(0,1fr);gap:14px;padding:10px 0 10px 18px;position:relative}
.tr:before{content:"";position:absolute;left:-4px;top:18px;width:7px;height:7px;border-radius:50%;background:var(--gold)}
.td{text-align:left;font-size:20px;font-weight:200}.td span{display:block;font-size:12px;color:var(--gold2);font-weight:400}
.tw .what{margin-top:4px}
details{margin-top:14px;border-top:1px solid var(--line);padding-top:10px}summary{cursor:pointer;color:var(--dim);font-size:14px}
.chk{padding:8px 0;border-bottom:1px solid var(--line)}
.bottom{margin-top:56px;border:1px solid rgba(214,137,42,.4);border-radius:16px;padding:18px 20px;background:rgba(214,137,42,.05)}
.bottom b{color:var(--gold2);font-weight:500}.bottom p{margin:6px 0 0;color:var(--ink);opacity:.9}
.foot{margin-top:22px;color:var(--dim);font-size:12px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}
.nw{white-space:nowrap}
.xl{margin-top:12px;font-size:13px}
.money{display:grid;grid-template-columns:minmax(0,300px) minmax(0,1fr);gap:18px;align-items:start;background:linear-gradient(180deg,var(--bg3),var(--bg2));border:1px solid rgba(214,137,42,.45);border-radius:18px;padding:20px 22px}
.mk{font-size:13px;color:var(--dim)}.mbig{font-size:clamp(38px,5vw,56px);font-weight:200;color:var(--gold2);font-variant-numeric:tabular-nums;line-height:1.1}.mbig small{font-size:18px;color:var(--dim);margin-left:4px}
.mrow{display:grid;grid-template-columns:auto minmax(0,1fr) auto;grid-template-areas:"c w n" "c d n";column-gap:12px;padding:8px 0;border-bottom:1px solid var(--line);align-items:center}.mrow .chip{grid-area:c}.mrow .what{grid-area:w}.mrow .dim{grid-area:d;font-size:12px}.mrow .num{grid-area:n}.mrow .cur{display:block;font-size:12px;color:var(--dim)}
.sub3{font-weight:400;font-size:17px;margin:26px 0 10px;color:var(--ink)}.sub3 .dim{font-size:13px;margin-left:8px}
.progs,.news{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,330px),1fr));gap:12px}
.prog,.nw-card{background:var(--bg2);border:1px solid var(--faint);border-radius:16px;padding:14px 16px}.prog.ask{border-color:rgba(214,137,42,.45)}.prog.unlikely{opacity:.8}
.prog .st,.nw-card .st{font-size:12px;color:var(--gold2)}.prog.info .st,.prog.unlikely .st{color:var(--dim)}
.pt{font-size:16px;margin:8px 0 4px}.facts{margin:4px 0 6px;padding-left:18px;font-size:13px;color:var(--ink)}.q{font-size:14px;margin:6px 0 4px}
.nw-card{border-color:rgba(214,137,42,.45)}.nw-card.prop{border-style:dashed;border-color:var(--faint)}.nw-card.prop .before{text-decoration:none}.nw-card.prop .after{color:var(--ink)}
.ba{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap;margin:6px 0}.before{color:var(--dim);text-decoration:line-through;text-decoration-color:rgba(232,119,107,.7)}.arrow{color:var(--gold)}.after{color:var(--gold2);font-size:18px}
.rv{opacity:0;transform:translateY(14px);animation:rv .7s cubic-bezier(.2,.7,.2,1) forwards;animation-delay:calc(var(--i,0)*70ms)}
@keyframes rv{to{opacity:1;transform:none}}
.bar i{animation:bar 1.2s cubic-bezier(.2,.7,.2,1) .3s both}@keyframes bar{from{width:0}to{width:var(--w)}}
@media (prefers-reduced-motion:reduce){.rv{animation:none;opacity:1;transform:none}.bar i{animation:none}}
@media (max-width:760px){.money{grid-template-columns:minmax(0,1fr)}.wrap{padding:24px 16px 56px}.tiles{grid-template-columns:minmax(0,1fr);gap:8px}.tile{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 12px;padding:12px 16px;align-items:center}.tk{font-size:14px;color:var(--ink)}.tn{font-size:30px;grid-row:1/3;grid-column:2;text-align:right}.ts{grid-column:1}
.row,.miss-row{grid-template-columns:minmax(0,1fr);grid-template-areas:"c1" "c2" "c3" "c4";row-gap:4px}.c3{text-align:left;font-size:16px}.c3 .cur{display:inline;margin-left:6px}.tr{grid-template-columns:76px minmax(0,1fr)}.td{font-size:17px}.ent{padding:18px 16px}}
@media print{.rv{animation:none!important;opacity:1!important;transform:none!important}:root{--bg:#fff;--bg2:#fff;--bg3:#fff;--ink:#16130f;--dim:#5d564c;--faint:#d9d2c6;--line:#e8e2d8}body:before{display:none}.tile,.ent,.pkg{break-inside:avoid}a{color:#8a5414}}
</style></head><body><div class="wrap">
<div class="top"><div class="brand"><b>CONNECT AI LAB</b> · 세무회계 AI 에이전트</div>${sample ? '<div class="sample">가상 예시 데이터 · 이름과 금액 전부 지어낸 거예요</div>' : ''}</div>
<h1>${esc(MONTH_TITLE(per))} <em>마감</em></h1>
<div class="sub">${esc(per.from)} ~ ${esc(per.to)} · 만든 날 ${esc(today)} · 파일 ${stats.files}개, ${stats.rows}건 읽음 · 이 페이지는 내 컴퓨터에만 있어요${entity ? ` · ${esc(ents[0]?.name || '')}만` : ''}</div>
<div class="role">정리하고 준비하는 것까지만 해요. 세무 판단은 세무사님이, 신고와 전송은 직접 하세요.</div>
<div class="rule"></div>
${tiles}
<div class="ents">${summary.filter((s) => s.entity).map(card).join('')}</div>
${entity ? '' : `<a class="dash" href="경영리포트_${encodeURIComponent(per.label)}.html"><span>AI CFO 경영 리포트</span><small>12개월 현금흐름 · 이상 지출 레이더 · 2026 개인+법인 구간 시뮬레이터 · A4 PDF 인쇄</small><b>열기</b></a>
<a class="dash" href="대시보드_${encodeURIComponent(per.label)}.html" style="margin-top:8px"><span>장부 대시보드</span><small>12개월 그래프, 카테고리, 구독, 부가세 그림, 신고 D-day, 증빙 없는 돈</small><b>열기</b></a>`}
<div class="xl"><span class="dim">비용표 · 구글 시트</span> <a href="비용표_${encodeURIComponent(per.label)}.xlsx">화면용 (검정)</a> · <a href="비용표_${encodeURIComponent(per.label)}_인쇄용.xlsx">인쇄용 (흰 바탕, 세무사님께)</a> · <a href="구글시트용_${encodeURIComponent(per.label)}.xlsx">구글 시트용 (수식 8탭)</a> · <a href="구글시트_올인원_${encodeURIComponent(per.label)}.gs">ELDO 올인원 스크립트(.gs)</a> · <a href="구글시트_자동차트_${encodeURIComponent(per.label)}.gs">자동차트(.gs)</a></div>
${money}
${stratBlock}
${news}

<h2 id="check">확인할 것 <span class="n">${checkRows.length}건</span></h2>
<p class="lead">거래마다 왜 봐야 하는지, 뭘 하면 되는지 적었어요. 자료 필요는 파일이 더 있어야 하는 것, 확인은 눈으로 한 번 보면 되는 거예요. 받아야 할 파일은 아래 빠진 자료에 모아 뒀어요.</p>
${checkList}

<h2 id="missing">빠진 자료 <span class="n">${missing.length}개</span></h2>
<p class="lead">로그인이나 인증서가 필요해서 자료는 직접 받아 주셔야 해요. 받은 파일을 넣을 곳에 두고 한 번 더 돌리면 새 자료까지 넣어서 다시 맞춰요.</p>
${missList}

<h2 id="send">세무사님께 보낼 것 <span class="n">${ready} / ${packages.length} 폴더</span></h2>
<p class="lead">사업체마다 폴더 하나, zip 하나로 묶어요. 아무 데도 안 보내요. 열어 보시고 세무사님께는 직접 보내 주세요.</p>
<div class="pkgs">${pkgCards}</div>
${hits.length ? `<h3 class="lead" style="margin:22px 0 0;color:var(--ink);font-size:16px;font-weight:400">세무사님께 여쭤볼 것 <span class="dim">${hits.length}개 · 이번 달 자료에 걸린 것만</span></h3>${askList}` : ''}

<h2 id="dates">다가오는 신고 일정 <span class="n">참고용</span></h2>
<p class="lead">법에 정해진 기본 날짜예요. 내 사업체에 해당하는지, 정확한 날짜는 고지서와 그해 국세청 공지로 꼭 확인하세요. D-day는 만든 날(${esc(today)}) 기준이에요.</p>
${timeline}

${rest.length ? `<details><summary>나머지 점검 항목 ${rest.length}개 (이번 달 자료에는 안 걸림)</summary><p class="lead" style="margin-top:10px">${esc(DISCLAIMER_KO)}</p>${rest.map((c) => `<div class="chk"><div>${esc(c.title)}</div><div class="todo">세무사님께: ${esc(c.ask)} · 근거 ${c.sources.map((s) => `<a href="${esc(s.url)}">${esc(s.name)}</a>`).join(' · ')}</div></div>`).join('')}</details>` : ''}

<div class="bottom"><b>정리와 준비까지가 제 일이에요</b><p>${esc(BOTTOM_LINE)}</p></div>
<div class="foot"><span>connect-ai-accountant · Open source by CONNECT AI LAB</span><span>${sample ? '가상 예시 데이터' : '내 자료 · 이 컴퓨터에만 있어요'}</span></div>
</div>
<script>
// count numbers up once on load, and let sections rise in; ?still (screenshots) or reduced motion shows them as they are
(function(){
  var still=/[?&]still/.test(location.search)||matchMedia('(prefers-reduced-motion: reduce)').matches;
  var blocks=document.querySelectorAll('.tile,.ent,.money,.prog,.nw-card,.pkg,.row,.mrow');
  if(!still) blocks.forEach(function(el,i){el.classList.add('rv');el.style.setProperty('--i',Math.min(i,14));});
  if(still) return;
  var fmt=function(n){return Math.round(n).toLocaleString('en-US');};
  var ease=function(t){return 1-Math.pow(1-t,4);};
  var els=[].slice.call(document.querySelectorAll('.cu[data-to]'));
  var t0=performance.now();
  els.forEach(function(el){el.textContent='0';});
  (function tick(now){
    var done=true;
    els.forEach(function(el,i){var d=Math.min(1,Math.max(0,(now-t0-120*Math.min(i,8))/1400));if(d<1)done=false;el.textContent=fmt(+el.dataset.to*ease(d));});
    if(!done) requestAnimationFrame(tick);
  })(t0);
})();
</script>
</body></html>`;
}
