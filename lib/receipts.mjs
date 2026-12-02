// Receipts and invoices (PDF, photos, saved mails) -> date, seller, total, currency, invoice number.
// Text comes from tools already on your computer, in this order: pdftotext (poppler), macOS PDFKit / Vision, tesseract.
// The "template" idea (a few words that identify the seller + patterns for each field) is from invoice2data (MIT);
// the code here is ours. Your own templates go in <workspace>/templates/*.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {parseDate, parseMoney} from './parse.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const have = (cmd) => { const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], {encoding: 'utf8'}); return r.status === 0 ? r.stdout.trim().split('\n')[0] : null; };

let macBin = undefined;
function macText(file) {
  if (process.platform !== 'darwin') return null;
  if (macBin === undefined) {
    macBin = null;
    const src = path.join(HERE, 'mactext.swift');
    const dir = path.join(process.env.CONNECT_AI_HOME || path.join(os.homedir(), '.connect-ai'), 'connect-ai-accountant', 'bin');
    const bin = path.join(dir, 'mactext');
    try {
      if (fs.existsSync(bin) && fs.statSync(bin).mtimeMs >= fs.statSync(src).mtimeMs) macBin = bin;
      else if (have('swiftc')) {
        fs.mkdirSync(dir, {recursive: true});
        const r = spawnSync('swiftc', ['-O', src, '-o', bin], {encoding: 'utf8', timeout: 180000});
        if (r.status === 0) macBin = bin;
      }
    } catch {}
  }
  const r = macBin ? spawnSync(macBin, [file], {encoding: 'utf8', timeout: 120000}) : have('swift') ? spawnSync('swift', [path.join(HERE, 'mactext.swift'), file], {encoding: 'utf8', timeout: 180000}) : null;
  return r && r.status === 0 ? r.stdout : null;
}

export function textTools() {
  return {pdftotext: have('pdftotext'), tesseract: have('tesseract'), mac: process.platform === 'darwin' && (have('swiftc') || have('swift')) ? 'macOS PDFKit + Vision' : null};
}

// Pure-Node fallback for plain / FlateDecode PDF text streams when pdftotext & macOS PDFKit are unavailable.
function pdfTextNative(file) {
  try {
    const buf = fs.readFileSync(file);
    const raw = buf.toString('latin1');
    const chunks = [];
    const extractOps = (s) => {
      const unesc = (x) => x.replace(/\\([()\\nrtbf]|[0-7]{1,3})/g, (_, c) => ({n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\'}[c] ?? (/^[0-7]+$/.test(c) ? String.fromCharCode(parseInt(c, 8)) : c)));
      const lines = [];
      for (const m of s.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*(?:Tj|'|")|\[((?:[^[\]]|\([^)]*\))*)\]\s*TJ/g)) {
        if (m[1] !== undefined) lines.push(unesc(m[1]));
        else if (m[2] !== undefined) lines.push([...m[2].matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g)].map((x) => unesc(x[1])).join(''));
      }
      return lines.join('\n');
    };
    const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
    let m;
    while ((m = streamRe.exec(raw))) {
      const start = m.index + m[0].indexOf(m[1]);
      const slice = buf.subarray(start, start + m[1].length);
      let text = '';
      try { text = zlib.inflateSync(slice).toString('latin1'); } catch { text = slice.toString('latin1'); }
      const ex = extractOps(text);
      if (ex.trim()) chunks.push(ex);
    }
    return chunks.join('\n').trim();
  } catch { return ''; }
}

export function fileText(file) {
  const ext = path.extname(file).toLowerCase();
  if (['.txt', '.md'].includes(ext)) return {text: fs.readFileSync(file, 'utf8'), via: 'text'};
  if (['.html', '.htm'].includes(ext)) return {text: fs.readFileSync(file, 'utf8').replace(/<[^>]+>/g, ' ').replace(/\s+\n/g, '\n'), via: 'html'};
  if (ext === '.pdf') {
    if (have('pdftotext')) { const r = spawnSync('pdftotext', ['-layout', '-q', file, '-'], {encoding: 'utf8', timeout: 60000}); if (r.status === 0 && r.stdout.trim().length > 20) return {text: r.stdout, via: 'pdftotext'}; }
    const t = macText(file); if (t && t.trim()) return {text: t, via: 'macOS'};
    const n = pdfTextNative(file); if (n && n.length > 10) return {text: n, via: 'pdf-native'};
    return {text: '', via: null, note: 'no PDF text tool (install poppler for pdftotext, or use a Mac)'};
  }
  if (['.jpg', '.jpeg', '.png', '.heic', '.webp', '.tif', '.tiff'].includes(ext)) {
    const t = macText(file); if (t && t.trim()) return {text: t, via: 'macOS Vision'};
    if (have('tesseract')) { const r = spawnSync('tesseract', [file, '-', '-l', 'kor+eng'], {encoding: 'utf8', timeout: 120000}); if (r.status === 0) return {text: r.stdout, via: 'tesseract'}; }
    return {text: '', via: null, note: 'no OCR (macOS Vision or tesseract)'};
  }
  return {text: '', via: null, note: 'not a receipt file type'};
}

const BUILTIN = [
  // generic English receipts and invoices (Stripe-hosted receipts, Paddle, most SaaS)
  {issuer: '', keywords: [], fields: {
    // what was actually paid first; only then the last "total" (never "subtotal")
    amount: ['(?:amount paid|total paid|amount charged|paid amount)\\s*[:：]?\\s*([A-Z]{3}\\s*)?([$€£¥₩]?\\s*[\\d,]+(?:\\.\\d{1,2})?)\\s*(USD|EUR|GBP|KRW|JPY|CAD|AUD|SGD|HKD|CHF|CNY)?',
      '(?<!sub)(?<!sub )(?:grand total|total due|amount due|total)\\s*[:：]?\\s*([A-Z]{3}\\s*)?([$€£¥₩]?\\s*[\\d,]+(?:\\.\\d{1,2})?)\\s*(USD|EUR|GBP|KRW|JPY|CAD|AUD|SGD|HKD|CHF|CNY)?'],
    date: ['(?:date paid|paid on|payment date|invoice date|date of issue|issued|receipt date|date)\\s*[:：]?\\s*([A-Za-z]{3,9}\\.? \\d{1,2},? \\d{4}|\\d{1,2} [A-Za-z]{3,9}\\.? \\d{4}|\\d{4}[-./]\\d{1,2}[-./]\\d{1,2})'],
    invoice: ['(?:invoice|receipt)\\s*(?:number|no\\.?|#)\\s*[:：#]?\\s*([A-Z0-9][A-Z0-9-]{3,})'],
  }},
  // Korean receipts, paper receipt photos, mobile transfer screenshots
  {issuer: '', keywords: [], fields: {
    amount: [
      '(?:총\\s*결제\\s*금액|실\\s*결제\\s*금액|결제\\s*금액|합계\\s*금액|청구\\s*금액|승인\\s*금액|이체\\s*금액|송금\\s*금액|출금\\s*금액|거래\\s*금액|총\\s*금액|받을\\s*금액|합\\s*계|총액)\\s*[:：]?\\s*(₩\\s*)?([\\d,]+)\\s*원?',
      '(?:결제\\s*완료|이체\\s*완료|송금\\s*완료)\\s*[:：]?\\s*(₩\\s*)?([\\d,]+)\\s*원',
    ],
    date: ['(?:결제\\s*일시|결제일|거래\\s*일시|거래일|승인\\s*일시|승인일|이체\\s*일시|발행일|주문일|일시|예식\\s*일시|발인)\\s*[:：]?\\s*(\\d{4}[-./년 ]+\\d{1,2}[-./월 ]+\\d{1,2})'],
    invoice: ['(?:주문\\s*번호|승인\\s*번호|영수증\\s*번호|거래\\s*번호)\\s*[:：]?\\s*([0-9A-Z-]{4,})'],
    issuer: ['(?:가맹점명|가맹점|상호명|상호|매장명|판매자|받는\\s*분|수취인)\\s*[:：]\\s*([^\\n\\r]{2,36})'],
    vat: ['(?:부가세|부가가치세|VAT|세액)\\s*[:：]?\\s*(₩\\s*)?([\\d,]+)\\s*원?'],
  }},
];

const CEREMONY_RE = /(청첩장|부고|부고장|결혼\s*합니다|결혼식|화촉|예식장|웨딩홀|장례식장|빈소|발인|조의금|축의금|경조사)/;

export function loadTemplates(dir) {
  const list = [];
  if (dir && fs.existsSync(dir)) for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    try { list.push({...JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), file: f}); } catch {}
  }
  return list;
}

function firstMatch(text, patterns) {
  for (const p of patterns || []) {
    const re = new RegExp(p, 'gim');
    let m, last = null;
    while ((m = re.exec(text))) { last = m; if (!/\(\?:grand total/.test(p)) break; }
    if (last) return last;
  }
  return null;
}

// text -> {date, amount, currency, invoice, issuer, vat, ceremony, confidence}
export function extractReceipt(text, {templates = [], hintDate = null, hintIssuer = ''} = {}) {
  const t = String(text || '');
  const low = t.toLowerCase();
  const own = templates.filter((tp) => (tp.keywords || []).length && tp.keywords.every((k) => low.includes(String(k).toLowerCase())));
  let out = {issuer: own[0]?.issuer || hintIssuer || '', date: null, amount: null, currency: null, invoice: null, vat: null, ceremony: false, via: own[0] ? `template ${own[0].file || own[0].issuer}` : 'generic'};
  for (const tp of [...own, ...BUILTIN]) {
    const f = tp.fields || {};
    if (out.amount === null) {
      const m = firstMatch(t, [].concat(f.amount || []));
      if (m) {
        const raw = m.slice(1).filter(Boolean).join(' ');
        const mm = parseMoney(raw);
        if (mm && mm.amount) { out.amount = Math.abs(mm.amount); out.currency = tp.currency || mm.currency || (/[\d,]+\s*원|₩/.test(raw) || /[가-힣]/.test(m[0]) ? 'KRW' : null); }
      }
    }
    if (!out.date) { const m = firstMatch(t, [].concat(f.date || [])); if (m) out.date = parseDate(m[1]); }
    if (!out.invoice) { const m = firstMatch(t, [].concat(f.invoice || [])); if (m) out.invoice = m[1]; }
    if (!out.issuer && f.issuer) {
      const m = firstMatch(t, [].concat(f.issuer || []));
      if (m) out.issuer = m[1].replace(/\s+/g, ' ').replace(/[|*[\]]+/g, '').trim().slice(0, 36);
    }
    if (out.vat === null && f.vat) {
      const m = firstMatch(t, [].concat(f.vat || []));
      if (m) { const vm = parseMoney(m.slice(1).filter(Boolean).join(' ')); if (vm && vm.amount > 0) out.vat = Math.abs(vm.amount); }
    }
  }
  // Detect Korean ceremony invitations/obituaries (청첩장/부고장: valid proof for 경조사비 up to 200,000 KRW under 소득세법 시행령 제83조)
  if (CEREMONY_RE.test(t)) {
    out.ceremony = true;
    if (!out.date) { const dm = /(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/.exec(t); if (dm) out.date = parseDate(`${dm[1]}-${dm[2]}-${dm[3]}`); }
    if (!out.issuer) out.issuer = /부고|장례|빈소|발인|조의/.test(t) ? '경조사(부고장)' : '경조사(청첩장)';
  }
  if (!out.currency && out.amount !== null) out.currency = /\$|USD/.test(t) ? 'USD' : /€|EUR/.test(t) ? 'EUR' : /원|₩|KRW/.test(t) ? 'KRW' : null;
  if (!out.date && hintDate) { out.date = hintDate; out.dateFrom = 'mail date'; }
  // a refund or credit note is money back, not an expense
  if (out.amount !== null && /\b(refund(ed)?|credit note|credit memo)\b|환불|결제\s*취소|취소\s*완료/i.test(t.slice(0, 600))) { out.amount = -out.amount; out.refund = true; }
  out.confidence = (out.amount !== null ? 0.5 : out.ceremony ? 0.45 : 0) + (out.date && !out.dateFrom ? 0.3 : out.date ? 0.15 : 0) + (out.issuer ? 0.1 : 0) + (out.invoice ? 0.1 : 0);
  return out;
}
