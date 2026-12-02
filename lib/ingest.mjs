// `import`: read everything in <workspace>/inbox and keep one ledger (ledger/records.json).
// Files that did not change since the last run are skipped; a changed file replaces its old rows.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {paths, loadConfig, loadLedger, saveLedger, walk, defaultEntity} from './workspace.mjs';
import {decodeText, parseCSV, maskCard, maskText} from './parse.mjs';
import {readXlsx} from './xlsx.mjs';
import {sniff, readXls, readHtmlTables} from './xls.mjs';
import {rowsToRecords} from './tables.mjs';
import {parseEml} from './mail.mjs';
import {fileText, extractReceipt, loadTemplates} from './receipts.mjs';
import {parseBankStatementText} from './bankpdf.mjs';
import {guessAccount, isPG, isForeignName} from './knowledge.mjs';

const TABLE_EXT = new Set(['.csv', '.tsv', '.xlsx', '.xlsm', '.xls']);
const DOC_EXT = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.heic', '.webp', '.tif', '.tiff', '.txt', '.html', '.htm']);
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 20);
const rel = (root, f) => path.relative(root, f).split(path.sep).join('/');

export function fingerprint(r) {
  const d = String(r.desc || '').toUpperCase().replace(/[^0-9A-Z가-힣]/g, '').slice(0, 24);
  return [r.kind, r.direction, r.date, r.time || '', Math.round(r.amount * 100), r.currency, d, r.card || r.account || '', r.approval || ''].join('|');
}

function entityFor(rec, file, cfg, p) {
  const sub = rel(p.inbox, file).split('/')[0];
  const byFolder = cfg.entities.find((e) => e.id === sub);
  if (byFolder) return byFolder.id;
  const last4 = (s) => String(s || '').replace(/\D/g, '').slice(-4);
  if (rec.card) { const e = cfg.entities.find((x) => (x.cards || []).some((c) => last4(c) === last4(rec.card))); if (e) return e.id; }
  if (rec.account) { const e = cfg.entities.find((x) => (x.accounts || []).some((c) => last4(c) === last4(rec.account))); if (e) return e.id; }
  return defaultEntity(cfg)?.id || null;
}

// Card companies and banks hand out .xls files that are really one of four things: a real Excel 97 file, a new .xlsx
// with the old name, an HTML table, or plain text. Look at the bytes, not the name.
export function tableRows(file, buf = fs.readFileSync(file)) {
  const kind = sniff(buf);
  const bySize = (sheets) => sheets.sort((a, b) => b.rows.length - a.rows.length).map((s) => s.rows);
  if (kind === 'xlsx') return {format: 'xlsx', tables: bySize(readXlsx(buf))};
  if (kind === 'xls') return {format: 'xls (Excel 97)', tables: bySize(readXls(buf))};
  if (kind === 'html' || kind === 'xml-2003') return {format: kind === 'html' ? 'HTML 표' : 'Excel 2003 XML', tables: bySize(readHtmlTables(buf))};
  return {format: 'csv', tables: [parseCSV(decodeText(buf))]};
}

function accountFromTop(rows) {
  for (const r of rows.slice(0, 12)) {
    const line = r.join(' ');
    const m = /(계좌\s*번호|계좌|account)[^\d]{0,10}(\d[\d-]{7,20}\d)/i.exec(line);
    if (m) return maskCard(m[2]);
  }
  return undefined;
}

function issuerFromMail(m) {
  // the sender name is untrusted text: keep it short and plain (it ends up in sheets your agent reads)
  const name = (m.fromName || '').replace(/\b(receipts?|billing|invoice|no-?reply|team|payments?)\b/gi, '').replace(/[^\w가-힣 .&'-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (name) return name;
  const d = (m.fromDomain || '').split('.');
  return d.length >= 2 ? d[d.length - 2].replace(/^./, (c) => c.toUpperCase()) : '';
}

export function importInbox(ws, {log = () => {}, kind, direction, year} = {}) {
  const cfg = loadConfig(ws);
  const p = paths(ws);
  const ledger = loadLedger(ws);
  const tdir = path.join(p.root, 'templates');
  const templates = loadTemplates(tdir);
  // a file is re-read when its bytes OR the settings that shape its rows change
  const settingsKey = sha(Buffer.from(JSON.stringify({kind: kind || null, direction: direction || null, year: year || null, e: cfg.entities, r: cfg.rules, o: cfg.ownNames, t: templates})));
  const known = new Map((ledger.files || []).map((f) => [f.file, f]));
  const files = walk(p.inbox).filter((f) => !f.startsWith(p.attachments + path.sep));
  const report = {added: 0, replaced: 0, skippedFiles: 0, files: [], notes: [], formats: []};
  let records = ledger.records || [];
  const fileInfo = [];

  const addRecords = (recs, file, buf, extra = {}) => {
    const f = rel(p.root, file);
    const hash = sha(buf) + ':' + settingsKey;
    const old = known.get(f);
    if (old && old.hash === hash) { fileInfo.push(old); report.skippedFiles++; return -1; }
    if (old) { records = records.filter((r) => r.source?.file !== f); report.replaced++; }
    const seen = new Set(records.map((r) => r.fp));
    let n = 0;
    for (const r of recs) {
      r.source = {...(r.source || {}), file: f};
      r.desc = maskText(r.desc);
      if (r.mail) r.mail.subject = maskText(r.mail.subject);
      r.entity = r.entity || entityFor(r, extra.entityFile || file, cfg, p);
      if (r.direction === 'out' && !r.account_suggest) r.account_suggest = guessAccount(r.desc, cfg.rules) || undefined;
      if (isPG(r.desc)) r.pg = true;
      if ((r.fxCurrency && r.fxCurrency !== 'KRW') || (r.currency && r.currency !== 'KRW') || (r.kind === 'card' && isForeignName(r.desc))) r.foreign = true;
      if (r.foreign && r.direction === 'out' && !r.account_suggest && r.kind === 'card') r.account_suggest = '지급수수료(해외 서비스) 확인';
      r.fp = fingerprint(r);
      if (seen.has(r.fp)) { r.dupOf = r.fp; r.fp += '#' + crypto.randomBytes(3).toString('hex'); }
      seen.add(r.fp);
      r.id = 'r_' + crypto.createHash('sha1').update(r.fp).digest('hex').slice(0, 10);
      records.push(r);
      n++;
    }
    fileInfo.push({file: f, hash, kind: extra.kind || (recs[0] && recs[0].kind) || null, rows: n, note: extra.note, via: extra.via, parent: extra.parent});
    report.added += n;
    report.files.push({file: f, kind: extra.kind || recs[0]?.kind || null, rows: n, note: extra.note});
    return n;
  };

  const readTable = (file, buf) => {
    let kindFound = null, profile = null, format = null;
    const all = [];
    const t = tableRows(file, buf);
    format = t.format;
    for (const rows of t.tables) {
      const r = rowsToRecords(rows, {file, fileName: path.basename(file), kind, direction, year});
      if (!r.kind) continue;
      kindFound = kindFound || r.kind;
      profile = profile || r.profile;
      const acct = r.kind === 'bank' ? accountFromTop(rows) : undefined;
      if (acct) for (const x of r.records) x.account = x.account || acct;
      all.push(...r.records);
    }
    return {kindFound, all, format, profile};
  };
  const doTable = (file, buf, extra = {}) => {
    const {kindFound, all, format, profile} = readTable(file, buf);
    if (kindFound) report.formats.push({file: rel(p.root, file), format, layout: profile ? profile.name : '열 이름으로 맞춤', evidence: profile?.evidence});
    if (!kindFound) {
      report.notes.push(`${rel(p.root, file)}: no header row with a date and an amount. Open it once and save as .xlsx or .csv, or pass --kind.`);
      return addRecords([], file, buf, {...extra, note: 'could not find a header row with a date and an amount'});
    }
    return addRecords(all, file, buf, {...extra, kind: kindFound});
  };

  const doReceipt = (file, buf, {hintDate, hintIssuer, mail, extra = {}} = {}) => {
    const t = fileText(file);
    if (!t.text) return {n: addRecords([], file, buf, {...extra, kind: 'receipt', note: t.note || 'no text'}), found: false};
    // Bank statement PDFs (카카오뱅크 거래내역서 등): parse into real bank rows whenever direction is deterministically verified
    // (explicit 입금/출금/+/- or verified running balance); otherwise keep safely as an original bank-pdf without guessing.
    const bp = parseBankStatementText(t.text, {file, fileName: path.basename(file)});
    if (bp.parsed && bp.records.length) {
      report.formats.push({file: rel(p.root, file), format: 'PDF 거래내역서', layout: `${bp.bank} 거래내역서 (${bp.records.length}줄 파싱 + 원본 보관)`, evidence: '입출금 방향·잔액 검증됨'});
      return {n: addRecords(bp.records, file, buf, {...extra, kind: 'bank', via: `${t.via} / ${bp.bank} PDF`, note: `${bp.bank} PDF ${bp.records.length}줄 파싱 (원본도 세무사 폴더에 보관)`}), found: true};
    }
    if (bp.isStatement || (/거래\s*내역\s*서|거래내역\s*조회|입출금\s*내역/.test(t.text) && (t.text.match(/20\d{2}[.\-/]\s?\d{1,2}[.\-/]\s?\d{1,2}/g) || []).length >= 4)) {
      report.notes.push(`${rel(p.root, file)}: 은행 거래내역서(PDF)예요. 표로는 아직 못 읽어서 원본으로 세무사 폴더에 넣어요. 은행 사이트에서 엑셀로 받을 수 있으면 그게 더 좋아요.`);
      return {n: addRecords([], file, buf, {...extra, kind: 'bank-pdf', note: 'bank statement PDF: kept as an original, rows not read'}), found: true};
    }
    const x = extractReceipt(t.text, {templates, hintDate, hintIssuer});
    if (x.amount === null && x.ceremony) {
      return {n: addRecords([], file, buf, {...extra, kind: 'ceremony-proof', via: t.via + ' / ceremony', note: `경조사 증빙(${x.issuer}${x.date ? ', ' + x.date : ''}): 20만원 이하 경조사비 계좌이체와 함께 세무사 폴더에 보관해요`}), found: true};
    }
    if (x.amount === null) return {n: addRecords([], file, buf, {...extra, kind: 'receipt', note: 'no total found: check by eye', via: t.via}), found: false};
    return {n: addRecords([{kind: 'receipt', direction: 'out', date: x.date, desc: x.issuer || path.basename(file), amount: x.amount, currency: x.currency || 'KRW', vat: x.vat ?? undefined, invoice: x.invoice || undefined, refund: x.refund || undefined, ceremony: x.ceremony || undefined, account_suggest: x.ceremony ? '기업업무추진비(경조사비 · 20만원 한도 확인)' : undefined, confidence: +x.confidence.toFixed(2), mail: mail || undefined, doc: rel(p.root, file)}], file, buf, {...extra, kind: 'receipt', via: t.via + ' / ' + x.via}), found: true};
  };

  for (const file of files) {
    const ext = path.extname(file).toLowerCase();
    const f = rel(p.root, file);
    let buf;
    try { buf = fs.readFileSync(file); } catch { continue; }
    try {
      if (TABLE_EXT.has(ext)) doTable(file, buf);
      else if (ext === '.eml') {
        const old = known.get(f);
        if (old && old.hash === sha(buf) + ':' + settingsKey) {
          // unchanged mail: keep it and the attachments it gave last time
          fileInfo.push(old); report.skippedFiles++;
          for (const k of known.values()) if (k.parent === f) fileInfo.push(k);
          continue;
        }
        const m = parseEml(buf);
        const issuer = issuerFromMail(m);
        const sub = rel(p.inbox, file).split('/');
        const attDir = path.join(p.attachments, ...(sub.length > 1 ? [sub[0]] : []), path.basename(file, ext).replace(/[^\w가-힣.-]+/g, '_').slice(0, 50) + '_' + sha(Buffer.from(f)).slice(0, 6));
        fs.rmSync(attDir, {recursive: true, force: true});
        const docs = [];
        const usedNames = new Set();
        for (const a of m.attachments) {
          const aext = path.extname(a.filename).toLowerCase();
          if (!DOC_EXT.has(aext) && !TABLE_EXT.has(aext)) continue;
          fs.mkdirSync(attDir, {recursive: true});
          let name = a.filename.replace(/[\\/:*?"<>|]+/g, '_');
          for (let i = 2; usedNames.has(name); i++) name = `${path.basename(a.filename, aext)}_${i}${aext}`;
          usedNames.add(name);
          const dest = path.join(attDir, name);
          fs.writeFileSync(dest, a.data);
          docs.push(dest);
        }
        // drop what an older version of this mail produced
        for (const k of known.values()) if (k.parent === f) { records = records.filter((r) => r.source?.file !== k.file); known.delete(k.file); }
        const mailRef = {subject: m.subject.slice(0, 120), from: m.fromDomain, date: m.date, file: f};
        const extra = {parent: f, entityFile: file};
        let found = false;
        for (const d of docs) {
          if (TABLE_EXT.has(path.extname(d).toLowerCase())) { doTable(d, fs.readFileSync(d), extra); found = true; }
          else if (doReceipt(d, fs.readFileSync(d), {hintDate: m.date, hintIssuer: issuer, mail: mailRef, extra}).found) found = true;
        }
        if (found) { addRecords([], file, buf, {kind: 'mail', note: `${docs.length} attachment(s)`}); continue; }
        const x = extractReceipt(m.subject + '\n' + m.text, {templates, hintDate: m.date, hintIssuer: issuer});
        if (x.amount === null) { addRecords([], file, buf, {kind: 'mail', note: 'no total found (not a receipt?)'}); continue; }
        addRecords([{kind: 'receipt', direction: 'out', date: x.date, desc: x.issuer || issuer, amount: x.amount, currency: x.currency || 'KRW', invoice: x.invoice || undefined, refund: x.refund || undefined, confidence: +x.confidence.toFixed(2), mail: mailRef, doc: f}], file, buf, {kind: 'receipt', via: 'mail / ' + x.via});
      } else if ((ext === '.html' || ext === '.htm') && readTable(file, buf).kindFound) {
        doTable(file, buf); // a card statement saved from mail or a bank page: a table, not a receipt
      } else if (DOC_EXT.has(ext)) {
        doReceipt(file, buf);
      } else {
        report.notes.push(`${f}: not a file type I read (csv, xls, xlsx, html, eml, pdf, jpg, png).`);
      }
    } catch (e) {
      report.notes.push(`${f}: ${e.message}`);
      const old = known.get(f);
      if (old && !fileInfo.some((x) => x.file === f)) { fileInfo.push(old); for (const k of known.values()) if (k.parent === f) fileInfo.push(k); } // keep last good rows
    }
  }
  // files that were removed from the inbox take their rows with them; attachments of removed mails are deleted
  const present = new Set(fileInfo.map((x) => x.file));
  const before = records.length;
  records = records.filter((r) => present.has(r.source?.file));
  report.removed = before - records.length;
  for (const a of walk(p.attachments)) if (!present.has(rel(p.root, a))) fs.rmSync(a, {force: true});
  records.sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.time || '').localeCompare(b.time || '') || a.amount - b.amount);
  saveLedger(ws, {version: 1, updated: new Date().toISOString(), files: fileInfo, records});
  report.total = records.length;
  return report;
}
