// `package`: one folder (and a zip of it) for your tax accountant (세무사), per entity and period.
// It never sends anything. You look at it, then send it yourself the way you always do.
import fs from 'node:fs';
import path from 'node:path';
import {paths, loadConfig, walk, safeName as safe, packageName, TYPE_KO} from './workspace.mjs';
import {close, LEVEL_KO, READ_ME_LINE} from './report.mjs';
import {deadlines} from './calendar.mjs';
import {writeZip} from './zip.mjs';
import {won, toCSV} from './parse.mjs';
import {scanFolder} from './privacy.mjs';


export function buildPackage(ws, periodText, {entity, today} = {}) {
  const cfg = loadConfig(ws);
  const p = paths(ws);
  const ent = entity ? cfg.entities.find((e) => e.id === entity) : cfg.entities.length === 1 ? cfg.entities[0] : null;
  if (!ent) throw new Error(`Which entity? Add --entity ${cfg.entities.map((e) => e.id).join('|')}`);
  const c = close(ws, periodText, {entity: ent.id, today});
  const per = periodText;
  const name = packageName(ent, c.label || per);
  const dir = path.join(p.out, name);
  fs.rmSync(dir, {recursive: true, force: true});
  fs.mkdirSync(path.join(dir, '02_증빙'), {recursive: true});
  fs.mkdirSync(path.join(dir, '03_원본자료'), {recursive: true});
  fs.copyFileSync(c.xlsxPrint, path.join(dir, `01_비용표_${per}_인쇄용.xlsx`)); // the white one: tax accountants print
  // evidence, renamed so the accountant can find it by date and amount
  const index = [['파일', '날짜', '발행처', '금액', '통화', '맞춘 결제', '원래 파일']];
  const used = new Set();
  for (const r of c.view.filter((x) => x.kind === 'receipt' && x.doc)) {
    const src = path.join(p.root, r.doc);
    if (!fs.existsSync(src)) continue;
    let base = `${(r.date || '00000000').replace(/-/g, '')}_${safe(r.desc)}_${r.currency && r.currency !== 'KRW' ? r.currency + r.amount : won(r.amount).replace(/,/g, '') + '원'}`;
    let fname = base + path.extname(src).toLowerCase();
    for (let i = 2; used.has(fname); i++) fname = `${base}_${i}${path.extname(src).toLowerCase()}`;
    used.add(fname);
    fs.copyFileSync(src, path.join(dir, '02_증빙', fname));
    index.push([`02_증빙/${fname}`, r.date || '', r.desc, r.amount, r.currency || 'KRW', r.paidBy ? 'O' : '', r.doc]);
  }
  // ceremony invitations/obituaries (청첩장·부고장) kept in 02_증빙/ for 경조사비 20만원 proof
  const multi = cfg.entities.length > 1;
  for (const f of c.ledgerFiles || []) {
    if (f.kind !== 'ceremony-proof' || (multi && !f.file.startsWith(`inbox/${ent.id}/`))) continue;
    const src = path.join(p.root, f.file);
    if (!fs.existsSync(src)) continue;
    let fname = `경조사증빙_${path.basename(src)}`;
    for (let i = 2; used.has(fname); i++) fname = `경조사증빙_${i}_${path.basename(src)}`;
    used.add(fname);
    fs.copyFileSync(src, path.join(dir, '02_증빙', fname));
    index.push([`02_증빙/${fname}`, '', '경조사 증빙', '', 'KRW', '', f.file]);
  }
  fs.writeFileSync(path.join(dir, '02_증빙', '증빙_색인.csv'), toCSV(index));
  // the original exports that have rows in this period
  const srcFiles = [...new Set(c.view.filter((x) => x.kind !== 'receipt').map((x) => x.source.file))];
  // bank statement PDFs (both unparsed bank-pdf and parsed PDF statements) of this business go along as originals
  for (const f of c.ledgerFiles || []) if ((f.kind === 'bank-pdf' || (f.kind === 'bank' && f.via && /PDF/.test(f.via))) && (!multi || f.file.startsWith(`inbox/${ent.id}/`)) && !srcFiles.includes(f.file)) srcFiles.push(f.file);
  for (const f of srcFiles) { const s = path.join(p.root, f); if (fs.existsSync(s)) fs.copyFileSync(s, path.join(dir, '03_원본자료', path.basename(f))); }
  // questions: flags that need a person + the checklist items found in the data
  const look = c.checkRows;
  const qs = [];
  // sources that fit this business: 소득세법 for a 개인사업자, 법인세법 for a 법인 (the 국세청 pages and other laws stay)
  const fits = (src) => (ent.type === '법인' ? !/^소득세법/.test(src.name) : !/^법인세법/.test(src.name));
  for (const ch of c.checks.filter((x) => x.hit)) qs.push(`${ch.ask} (근거: ${ch.sources.filter(fits).map((s) => s.name).join(', ')})`);
  const s = c.summary.find((x) => x.entity === ent.id) || {};
  const year = +per.slice(0, 4);
  const dl = [...deadlines(ent, year, {holidays: cfg.holidays}), ...deadlines(ent, year + 1, {holidays: cfg.holidays})].filter((d) => d.date >= (today || new Date().toISOString().slice(0, 10))).slice(0, 4);
  const readme = [
    `# ${ent.name} ${per} 자료`, '',
    `${TYPE_KO[ent.type] || ent.type} · 정리한 날 ${today || new Date().toISOString().slice(0, 10)} · 세무회계 AI 에이전트가 정리했어요`, '',
    '## 들어 있는 것', '',
    `- 01_비용표_${per}_인쇄용.xlsx: 요약, 지출, 수입, 증빙, 확인필요, 파일 시트 (흰 바탕 인쇄용. 가로로 한 장 폭에 맞춰 찍혀요)`,
    `- 02_증빙/: 영수증, 인보이스 ${index.length - 1}개 (파일 이름 = 날짜_발행처_금액), 증빙_색인.csv`,
    `- 03_원본자료/: 카드사, 은행, 홈택스에서 받은 원본 ${srcFiles.length}개 (파일 통째로 들어가요. 다른 달 내역이 같이 들어 있을 수 있어요)`,
    '- 03_확인필요.csv, 04_빠진자료.md, 05_절세전략_세무사질문.md', '',
    '## 숫자', '',
    `| 항목 | 금액(원) |`, '|---|---|',
    `| 카드 지출 | ${won(s.card)} |`, `| 계좌 지출 (내부이체, 카드대금 빼고) | ${won(s.bank)} |`, `| 증빙만 있는 지출 | ${won(s.evidenceOnly)} |`, `| 들어온 돈 | ${won(s.income)} |`, `| 매입 세액 (홈택스 자료) | ${won(s.vatPurchase)} |`, '',
    '계정과목은 정리하면서 임시로 나눠 둔 거예요. 실제 경비 인정이랑 공제 여부는 세무사님이 확인해 주세요.', '',
    '## 여쭤볼 것', '',
    ...(qs.length ? qs.map((q, i) => `${i + 1}. ${q}`) : ['- 없음']),
    ...(look.length ? ['', `확인할 것 ${look.length}건은 03_확인필요.csv 에 있어요.`] : []), '',
    '## 다가오는 일정', '',
    ...dl.map((d) => `- ${d.date} ${d.title} (${d.cover})`), '',
    '---', '', READ_ME_LINE, '',
  ].join('\n');
  fs.writeFileSync(path.join(dir, '00_읽어주세요.md'), readme);
  fs.writeFileSync(path.join(dir, '03_확인필요.csv'), toCSV([['구분', '날짜', '어디서', '금액', '무엇', '할 일', '원본'], ...look.map((x) => [LEVEL_KO[x.level], x.date, x.desc, x.amount, x.what, x.todo, x.file])]));
  fs.copyFileSync(c.missingMd, path.join(dir, '04_빠진자료.md'));
  if (c.strategyMd && fs.existsSync(c.strategyMd)) fs.copyFileSync(c.strategyMd, path.join(dir, '05_절세전략_세무사질문.md'));
  // privacy check on what we wrote (the originals are yours and go as they are)
  // what we wrote must be clean; the originals go as they are, but you get told what is in them
  const hits = scanFolder(dir);
  const inOriginal = (h) => h.file.includes(`${path.sep}02_증빙${path.sep}`) || h.file.includes(`${path.sep}03_원본자료${path.sep}`);
  const leaks = hits.filter((h) => !inOriginal(h));
  const originalsWithNumbers = hits.filter(inOriginal);
  const zipPath = dir + '.zip';
  if (leaks.length) { fs.rmSync(zipPath, {force: true}); return {dir, zip: null, files: 0, evidence: index.length - 1, originals: srcFiles.length, questions: qs.length, look: look.length, leaks, originalsWithNumbers}; }
  const entries = walk(dir).map((f) => ({name: path.join(name, path.relative(dir, f)), data: fs.readFileSync(f)}));
  fs.writeFileSync(zipPath, writeZip(entries));
  return {dir, zip: zipPath, files: entries.length, evidence: index.length - 1, originals: srcFiles.length, questions: qs.length, look: look.length, leaks, originalsWithNumbers};
}
