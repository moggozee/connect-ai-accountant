// Parse Korean bank statement PDFs / text exports (카카오뱅크 거래내역서, 토스뱅크, 케이뱅크, 시중은행 PDF).
// Accounting safety rule: we ONLY emit rows when every row's direction (in/out) is deterministically known from
// an explicit marker (입금/출금/+/-/체크카드결제/이체출금...) OR verified by consecutive running-balance arithmetic.
// If a PDF is image-only, encrypted, or ambiguous, return {parsed: false} so ingest keeps it safely as `bank-pdf`.
import {parseDate, parseMoney, maskCard} from './parse.mjs';

const BANK_NAMES = [
  {re: /카카오\s*뱅크|kakaobank/i, name: '카카오뱅크'},
  {re: /토스\s*뱅크|tossbank/i, name: '토스뱅크'},
  {re: /케이\s*뱅크|kbank/i, name: '케이뱅크'},
  {re: /KB\s*국민|국민은행/i, name: 'KB국민은행'},
  {re: /신한\s*은행/i, name: '신한은행'},
  {re: /우리\s*은행/i, name: '우리은행'},
  {re: /하나\s*은행/i, name: '하나은행'},
  {re: /농협|NH은행/i, name: 'NH농협은행'},
  {re: /IBK|기업은행/i, name: 'IBK기업은행'},
];

export function isBankStatementText(text, fileName = '') {
  const t = String(text || '');
  const hasTitle = /거래\s*내역\s*서|거래내역\s*조회|입출금\s*내역|계좌\s*거래\s*내역|Transaction\s+History/i.test(t)
    || /카카오뱅크|kakaobank|토스뱅크|케이뱅크|거래내역서/i.test(fileName);
  const dates = t.match(/20\d{2}[.\-/]\s?\d{1,2}[.\-/]\s?\d{1,2}/g) || [];
  return hasTitle && dates.length >= 2;
}

function detectBank(text, fileName = '') {
  const both = `${fileName}\n${text.slice(0, 1200)}`;
  for (const b of BANK_NAMES) if (b.re.test(both)) return b.name;
  return '은행 거래내역서';
}

function extractAccount(text) {
  const head = String(text || '').slice(0, 1500);
  const m = /(?:계좌\s*번호|계좌번호|Account\s*No\.?)\s*[:：]?\s*(\d[\d-]{7,20}\d)/i.exec(head);
  return m ? maskCard(m[1]) : undefined;
}

const OUT_HINT = /(?:^|\s|\()(출금|지급|인출|출금\(체크\)|체크카드\s*결제|카드\s*결제|자동\s*이체|이체\s*출금|타행\s*이체|당행\s*이체\s*출금|수수료|FBS출금|펌뱅킹\s*출금)(?:\s|\)|$)/;
const IN_HINT = /(?:^|\s|\()(입금|일반\s*입금|이체\s*입금|타행\s*입금|이자\s*입금|환급|캐시백|결제\s*취소|정산\s*입금|FBS입금)(?:\s|\)|$)/;
const SKIP_LINE = /^(거래\s*일시|거래일자|일시|구분|거래구분|거래금액|거래\s*후\s*잔액|잔액|내용|메모|합계|소계|페이지|page\s*\d|발급일|발급번호|카카오뱅크|주식회사\s*카카오뱅크|\d+\s*\/\s*\d+)$/i;

// Group multi-line PDFKit text where a date line is followed by continuation lines before the next date line.
function logicalRows(text) {
  const raw = String(text || '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
  const out = [];
  const dateStart = /^(20\d{2}[.\-/]\s?\d{1,2}[.\-/]\s?\d{1,2})(?:\s+(\d{1,2}:\d{2}(?::\d{2})?))?(.*)$/;
  let cur = null;
  for (const line of raw) {
    if (SKIP_LINE.test(line)) continue;
    const m = dateStart.exec(line);
    if (m) {
      if (cur) out.push(cur);
      cur = {dateRaw: m[1].replace(/\s+/g, ''), time: m[2] || '', rest: [m[3].trim()].filter(Boolean)};
    } else if (cur) {
      // Stop collecting if we hit a footer block (e.g. 발급확인/주의사항)
      if (/본\s*증명서|위\s*내용은|카카오뱅크\s*고객센터|발급\s*용도|진위\s*확인/.test(line)) { out.push(cur); cur = null; continue; }
      if (cur.rest.length < 5) cur.rest.push(line);
    }
  }
  if (cur) out.push(cur);
  return out;
}

// Parse one logical transaction row into {date, time, direction, amount, balance, desc, txType, explicitDir}
function parseRow(item) {
  const date = parseDate(item.dateRaw);
  if (!date) return null;
  const body = item.rest.join('  ').trim();
  if (!body) return null;
  // Extract all money-like numbers (e.g. -45,000, +2,200,000, 1,955,000, +12원) while skipping date parts like 2026-10-01
  const moneyRe = /(?<![\d./-])([+-]\s?\d{1,3}(?:,\d{3})+|[+-]\s?\d+|\d{1,3}(?:,\d{3})+)(?:\s*원)?(?![\d.:-])/g;
  const nums = [];
  let m;
  while ((m = moneyRe.exec(body))) {
    const raw = m[1].replace(/\s+/g, '');
    const signed = raw.startsWith('+') || raw.startsWith('-');
    const val = parseMoney(raw)?.amount;
    if (val === null || val === undefined || !Number.isFinite(val)) continue;
    nums.push({raw, signed, val, index: m.index, end: m.index + m[0].length});
  }
  if (!nums.length) return null;

  // Usually KakaoBank has [amount, balance] (two money columns). Find which is amount vs balance:
  // If one has explicit +/-, that's definitely the transaction amount and the next/other unsigned number is balance.
  let amtTok = nums.find((n) => n.signed) || nums[0];
  let balTok = nums.length >= 2 ? (nums.find((n) => n !== amtTok && !n.signed) || nums[nums.length - 1]) : null;
  if (balTok === amtTok) balTok = null;
  const amount = Math.abs(amtTok.val);
  if (!amount) return null;
  const balance = balTok ? balTok.val : null;

  // Determine direction from explicit sign or keywords
  let direction = null;
  let explicitDir = false;
  if (amtTok.signed) {
    direction = amtTok.val < 0 ? 'out' : 'in';
    explicitDir = true;
  } else if (OUT_HINT.test(body) && !IN_HINT.test(body)) {
    direction = 'out';
    explicitDir = true;
  } else if (IN_HINT.test(body) && !OUT_HINT.test(body)) {
    direction = 'in';
    explicitDir = true;
  }

  // Strip the extracted numbers and direction/type boilerplate to recover clean counterparty/description
  let desc = body;
  const spans = [amtTok, ...(balTok ? [balTok] : [])].sort((a, b) => b.index - a.index);
  for (const s of spans) desc = desc.slice(0, s.index) + ' ' + desc.slice(s.end);
  desc = desc
    .replace(/\b(?:입금|출금|지급|인출)\b/g, ' ')
    .replace(/(?:^|\s)(?:입금|출금|일반입금|체크카드결제|타행이체|당행이체|이체출금|이체입금|자동이체|펌뱅킹출금|FBS출금|FBS입금|ATM출금|카드결제)(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!desc) desc = '계좌 거래';
  return {date, time: item.time || undefined, direction, explicitDir, amount, balance, desc};
}

// Verify or infer missing directions using consecutive running balances (works for ascending OR descending statements).
function resolveDirections(rows) {
  const needInfer = rows.some((r) => !r.direction);
  if (!needInfer) return true;
  // Need balances on all rows to infer safely
  if (rows.length < 2 || rows.some((r) => r.balance === null)) return false;

  // Test chronological ascending (prevBal +/- cur.amount === cur.balance) vs descending (nextBal +/- cur.amount === cur.balance)
  const checkOrder = (asc) => {
    const dirs = rows.map((r) => r.direction);
    let verified = 0;
    for (let i = 0; i < rows.length; i++) {
      const prev = asc ? rows[i - 1] : rows[i + 1];
      if (!prev) continue;
      const cur = rows[i];
      if (Math.round(prev.balance - cur.amount) === Math.round(cur.balance)) {
        if (dirs[i] && dirs[i] !== 'out') return null;
        dirs[i] = 'out';
        verified++;
      } else if (Math.round(prev.balance + cur.amount) === Math.round(cur.balance)) {
        if (dirs[i] && dirs[i] !== 'in') return null;
        dirs[i] = 'in';
        verified++;
      } else {
        return null;
      }
    }
    // Every non-edge row must verify against its neighbor balance, AND at least 1 direction verified by math
    if (verified < rows.length - 1) return null;
    // Edge row (first in asc, last in desc) still needs explicit direction to be 100% certain
    if (dirs.some((d) => !d)) return null;
    return dirs;
  };

  const dirs = checkOrder(true) || checkOrder(false);
  if (!dirs) return false;
  rows.forEach((r, i) => { r.direction = dirs[i]; });
  return true;
}

export function parseBankStatementText(text, {file, fileName = ''} = {}) {
  if (!isBankStatementText(text, fileName)) return {parsed: false, isStatement: false, records: []};
  const bank = detectBank(text, fileName);
  const account = extractAccount(text);
  const items = logicalRows(text);
  const parsed = items.map(parseRow).filter(Boolean);
  if (parsed.length < 2) return {parsed: false, isStatement: true, bank, account, records: []};
  if (!resolveDirections(parsed)) return {parsed: false, isStatement: true, bank, account, records: []};
  const records = parsed.map((r, i) => ({
    kind: 'bank',
    direction: r.direction,
    date: r.date,
    time: r.time,
    desc: r.desc,
    amount: r.amount,
    currency: 'KRW',
    account,
    source: {file, row: i + 1, bankPdf: true},
  }));
  return {parsed: true, isStatement: true, bank, account, records};
}
