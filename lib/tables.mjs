// Card, bank and 홈택스 exports (csv / xlsx) -> one shape of record.
// Every company names its columns differently, so we look for the header row by known column names.
import {parseDate, parseMoney, maskCard, maskBizNo} from './parse.mjs';

const H = {
  date: ['이용일자', '이용일', '이용일시', '날짜', '승인일자', '승인일', '승인일시', '거래일자', '거래일시', '거래일', '작성일자', '발행일자', '발급일자', '매입일자', '사용일자', '사용일', '일자', '날짜', '거래 일시', '승인일', 'date', 'created', 'created (utc)', 'transaction date', 'posted date', 'available_on'],
  time: ['승인시간', '이용시간', '거래시간', '시간', 'time'],
  cancelAmount: ['취소금액'],
  desc: ['가맹점명', '이용가맹점', '이용가맹점명', '거래내용', '내용', '가맹점', '이용하신곳', '사용처', '적요', '거래내용', '내용', '기재내용', '상호', '공급자상호', '공급자 상호', '상호(공급자)', '공급받는자상호', '거래처', '받는분', '보낸분', '보낸분/받는분', '의뢰인/수취인', 'description', 'merchant', 'payee', 'name', 'counterparty', '메모'],
  amount: ['이용금액', '승인금액', '결제금액', '매출금액', '합계금액', '합계', '총금액', '매입금액', '거래금액', '금액', '사용금액', '원화금액', '청구금액', 'amount', 'net', 'gross', 'total'],
  out: ['출금액', '출금금액', '찾으신금액', '출금', '지급금액', '인출금액', '보내신금액', '출금(원)'],
  in: ['입금액', '입금금액', '맡기신금액', '입금', '받으신금액', '입금(원)'],
  supply: ['공급가액', '공급가', '공급가액(원)'],
  vat: ['세액', '부가세', '부가가치세', '세액(원)'],
  currency: ['통화', '통화코드', '현지통화', '화폐', 'currency'],
  fx: ['현지금액', '현지이용금액', '해외이용금액', '외화금액', '현지통화금액', 'foreign amount'],
  card: ['카드번호', '이용카드', '카드', '카드명'],
  method: ['결제수단'],
  account: ['계좌번호', '출금계좌', '계좌'],
  approval: ['승인번호', '국세청승인번호', '승인번호(국세청)', '거래번호'],
  buyer: ['공급받는자상호', '공급받는자 상호', '상호(공급받는자)'],
  bizno: ['사업자등록번호', '공급자사업자등록번호', '공급자 사업자등록번호', '공급자등록번호', '가맹점사업자번호', '공급받는자사업자등록번호', '공급받는자등록번호'],
  status: ['취소여부', '승인구분', '상태', '구분', '입출금구분', '거래구분', '매입취소', '타입', 'type', 'status'],
  balance: ['잔액', '거래후잔액', '거래후 잔액', '거래 후 잔액', 'balance', 'running balance'],
  usage: ['용도', '용도구분', '공제여부', '거래구분(용도)'],
};
// Named layouts we have public evidence for (column names seen in open-source parsers or help pages; every sample in
// our tests is invented). Detection only needs the header row. 'evidence' says where the layout comes from, so a
// person can tell a checked layout from a guess. Anything else still goes through the column-name matching above.
export const PROFILES = [
  {id: 'hometax-tax-invoice', name: '홈택스 전자(세금)계산서 목록', need: ['승인번호', '작성일자', '공급가액', '세액', '합계금액'], kind: 'tax-invoice', evidence: '홈택스 목록조회 내려받기 (열 이름: 공개 코드 2곳)'},
  {id: 'hometax-biz-card', name: '홈택스 사업용 신용카드 매입내역', need: ['승인일자', '가맹점명', '합계금액', '공제여부'], kind: 'biz-card', evidence: '홈택스 사업용 신용카드 조회 (열 이름: 공개 코드)'},
  {id: 'kb-card-statement', name: 'KB국민카드 이용대금명세서', need: ['이용일자', '이용카드', '이용가맹점', '이용금액', '할부'], kind: 'card', evidence: 'slnu21/Spendlens (MIT)'},
  {id: 'hyundai-card-mail', name: '현대카드 이용대금명세서 (메일)', need: ['이용일', '이용카드', '이용가맹점', '이용금액', '회차'], kind: 'card', evidence: 'slnu21/Spendlens (MIT)'},
  {id: 'hyundai-card', name: '현대카드 이용내역', need: ['이용일자', '이용가맹점', '이용금액', '승인번호'], kind: 'card', evidence: '현대카드 웹/앱 엑셀 열 이름'},
  {id: 'samsung-card', name: '삼성카드 이용내역', need: ['승인일자', '가맹점명', '승인금액', '카드번호', '취소여부'], kind: 'card', evidence: '삼성카드 이용내역 엑셀 열 이름'},
  {id: 'shinhan-card', name: '신한카드 이용내역', need: ['거래일자', '가맹점명', '이용금액', '승인번호'], kind: 'card', evidence: '신한카드 이용내역 엑셀 열 이름'},
  {id: 'bc-card', name: 'BC카드 이용내역', need: ['승인일자', '가맹점명', '승인금액', '승인번호'], kind: 'card', evidence: 'BC카드 이용내역 엑셀 열 이름'},
  {id: 'lotte-card', name: '롯데카드 이용내역', need: ['이용일자', '이용시간', '이용금액', '취소여부', '이용가맹점'], kind: 'card', evidence: '공개 코드 (열 이름만)'},
  {id: 'hana-card', name: '하나카드 승인내역', need: ['승인일자', '가맹점명', '승인금액'], kind: 'card', evidence: '공개 코드 (열 이름만, 약함)'},
  {id: 'ibk-corp-card', name: 'IBK 법인카드 거래내역', need: ['이용구분', '승인일시', '카드번호', '카드별명', '이용가맹점명', '승인금액'], kind: 'card', evidence: '공개 코드 (열 이름만)'},
  {id: 'kakaobank', name: '카카오뱅크 거래내역서', need: ['거래일시', '구분', '거래금액', '거래후잔액', '내용'], kind: 'bank', evidence: '카카오뱅크 거래내역서 국문 양식', noAccountColumn: true},
  {id: 'kbank', name: '케이뱅크 거래내역', need: ['거래일시', '입출금구분', '거래금액', '거래후잔액'], kind: 'bank', evidence: '케이뱅크 거래내역 엑셀 양식', noAccountColumn: true},
  {id: 'tossbank', name: '토스뱅크 거래내역서', need: ['거래일시', '적요', '거래유형', '거래기관', '거래금액', '거래후잔액'], kind: 'bank', evidence: 'zeta4lab/toss-bank-bookkeeping-cli (Apache-2.0)', noAccountColumn: true},
  {id: 'shinhan-bank', name: '신한은행 거래내역', need: ['거래일자', '적요', '출금(원)', '입금(원)', '내용', '잔액(원)'], kind: 'bank', evidence: '신한은행 인터넷뱅킹 엑셀 열 이름', noAccountColumn: true},
  {id: 'kb-bank', name: 'KB국민은행 거래내역', need: ['거래일시', '적요', '보낸분/받는분', '출금액', '입금액', '잔액'], kind: 'bank', evidence: 'KB국민은행 인터넷뱅킹 엑셀 열 이름', noAccountColumn: true},
  {id: 'nh-bank', name: 'NH농협은행 거래내역', need: ['거래일시', '출금금액', '입금금액', '거래후잔액', '거래내용'], kind: 'bank', evidence: 'NH농협 인터넷뱅킹 엑셀 열 이름', noAccountColumn: true},
  {id: 'ibk-bank', name: 'IBK기업은행 거래내역', need: ['거래일시', '출금', '입금', '거래후잔액', '거래내용', '상대계좌번호'], kind: 'bank', evidence: '공개 코드 (열 이름만)', noAccountColumn: true},
  {id: 'woori-bank', name: '우리은행 방식 (찾으신금액 / 맡기신금액)', need: ['찾으신금액', '맡기신금액'], kind: 'bank', evidence: 'promet99/korean_bank_tx_crawler (MIT): 조회 화면 열 이름'},
  {id: 'banksalad', name: '뱅크샐러드 내보내기', need: ['날짜', '시간', '타입', '대분류', '내용', '금액', '결제수단'], kind: null, evidence: 'ggplab/banksalad-autobudget (MIT)'},
  {id: 'stripe-payouts', name: 'Stripe 정산/거래 CSV', need: ['created', 'amount', 'currency', 'type'], kind: 'bank', evidence: 'Stripe Balance/Payout CSV export', foreignPlatform: 'Stripe', noAccountColumn: true},
  {id: 'wise-statement', name: 'Wise 거래내역 CSV', need: ['Date', 'Amount', 'Currency', 'Description', 'Running Balance'], kind: 'bank', evidence: 'Wise Business Statement CSV', foreignPlatform: 'Wise', noAccountColumn: true},
  {id: 'paypal-activity', name: 'PayPal 거래내역 CSV', need: ['Date', 'Name', 'Type', 'Currency', 'Gross'], kind: 'bank', evidence: 'PayPal Activity CSV export', foreignPlatform: 'PayPal', noAccountColumn: true},
];
export function detectProfile(headerRow) {
  const cells = new Set(headerRow.map((c) => String(c || '').replace(/\s+/g, '').toLowerCase()));
  return PROFILES.find((p) => p.need.every((n) => cells.has(n.replace(/\s+/g, '').toLowerCase()))) || null;
}

const clean = (s) => String(s || '').replace(/\s+/g, '').replace(/[()]/g, '').toLowerCase();
const KEYS = Object.fromEntries(Object.entries(H).map(([k, v]) => [k, v.map(clean)]));

function mapHeader(row) {
  const map = {};
  row.forEach((cell, i) => {
    const c = clean(cell);
    if (!c) return;
    for (const [k, names] of Object.entries(KEYS)) {
      if (map[k] !== undefined) continue;
      if (names.includes(c)) { map[k] = i; return; }
    }
  });
  // second pass: "포함" matches for names like "이용금액(원)"
  row.forEach((cell, i) => {
    const c = clean(cell);
    if (!c || Object.values(map).includes(i)) return;
    for (const [k, names] of Object.entries(KEYS)) if (map[k] === undefined && names.some((n) => n.length >= 2 && c.startsWith(n))) { map[k] = i; return; }
  });
  return map;
}

export function findHeader(rows) {
  let best = null;
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const map = mapHeader(rows[i]);
    const score = Object.keys(map).length + (map.date !== undefined ? 2 : 0) + (map.amount !== undefined || map.out !== undefined ? 2 : 0);
    if (map.date !== undefined && (map.amount !== undefined || map.out !== undefined || map.in !== undefined || map.supply !== undefined) && (!best || score > best.score)) best = {index: i, map, score};
  }
  return best;
}

// which kind of export is this
export function detectKind(map, fileName = '', headerRow = []) {
  const f = fileName.normalize('NFC');
  const h = headerRow.join(' ');
  if (/현금영수증/.test(f) || /현금영수증/.test(h)) return 'cash-receipt';
  if (/사업용\s*카드|사업용신용카드|신용카드\s*매입|화물운전자|복지카드/.test(f)) return 'biz-card';
  if (/세금계산서|계산서/.test(f) || (map.supply !== undefined && map.vat !== undefined && map.bizno !== undefined)) return 'tax-invoice';
  if (map.in !== undefined || map.out !== undefined || map.balance !== undefined) return 'bank';
  if (map.card !== undefined || /카드|card/i.test(f) || map.approval !== undefined) return 'card';
  return 'card';
}

export function directionFromName(fileName) {
  const f = fileName.normalize('NFC');
  if (/매출|발급분|sales|income/i.test(f) && !/매입/.test(f)) return 'in';
  return 'out';
}

// rows (array of arrays) -> records
export function rowsToRecords(rows, {file, fileName = file, kind: forceKind, direction: forceDir, year} = {}) {
  const hdr = findHeader(rows);
  if (!hdr) return {kind: null, records: [], skipped: rows.length, reason: 'no header row with a date and an amount'};
  const {map, index} = hdr;
  const profile = detectProfile(rows[index]);
  const kind = forceKind || profile?.kind || detectKind(map, fileName, rows[index]);
  // statements that print dates without a year ("10.03") carry it in a title row ("2026년 10월 ... 명세서")
  let titleYear = year, titleMonth = null;
  for (const r of rows.slice(0, index)) { const m = /(20\d{2})\s*년\s*(\d{1,2})\s*월/.exec(r.join(' ')); if (m) { titleYear = titleYear || +m[1]; titleMonth = +m[2]; break; } }
  // two 상호 columns (supplier, then buyer): a sales invoice is named after the buyer
  const names = rows[index].map((c, i) => [clean(c), i]).filter(([c]) => c === '상호');
  if (map.buyer === undefined && names.length >= 2) map.buyer = names[1][1];
  const dirByName = forceDir || directionFromName(fileName);
  const get = (r, k) => (map[k] !== undefined ? r[map[k]] ?? '' : '');
  const records = [];
  let skipped = 0;
  for (let i = index + 1; i < rows.length; i++) {
    const r = rows[i];
    let date = parseDate(get(r, 'date'), {year: titleYear});
    if (date && titleMonth && !/^\d{4}/.test(String(get(r, 'date')).trim()) && +date.slice(5, 7) > titleMonth) date = `${+date.slice(0, 4) - 1}${date.slice(4)}`;
    if (!date) {
      // a discount line under a card purchase: no date, a negative amount (KB 명세서 style)
      const a = parseMoney(get(r, 'amount'));
      const prev = records[records.length - 1];
      if (kind === 'card' && prev && a && a.amount < 0 && !String(get(r, 'desc')).match(/합계|소계|총/)) { prev.amount += a.amount; prev.discount = (prev.discount || 0) + a.amount; continue; }
      skipped++; continue; // totals, notes, sub-headers
    }
    let amount = null, direction = dirByName, currency = 'KRW';
    const st = String(get(r, 'status'));
    if (kind === 'bank') {
      const o = parseMoney(get(r, 'out')), n = parseMoney(get(r, 'in'));
      if (o && o.amount) { amount = Math.abs(o.amount); direction = 'out'; }
      else if (n && n.amount) { amount = Math.abs(n.amount); direction = 'in'; }
      else if (map.amount !== undefined) {
        const a = parseMoney(get(r, 'amount'));
        if (a) {
          amount = Math.abs(a.amount);
          // one amount column: the sign, else a 구분 column (출금 / 입금), else --direction
          direction = a.amount < 0 ? 'out' : /출금|지급|인출|이체출금|debit/i.test(st) ? 'out' : /입금|credit/i.test(st) ? 'in' : forceDir || 'in';
        }
      }
    } else {
      const a = parseMoney(get(r, 'amount'));
      if (a) { amount = a.amount; if (a.currency) currency = a.currency; }
      if ((amount === null || amount === 0) && map.supply !== undefined) {
        const s = parseMoney(get(r, 'supply')), v = parseMoney(get(r, 'vat'));
        if (s) amount = s.amount + (v ? v.amount : 0);
      }
    }
    if (amount === null || amount === 0) { skipped++; continue; }
    let rowKind = kind;
    if (profile?.id === 'banksalad') {
      // one signed column: spending is negative; a positive 지출 is a refund. 이체 is money between your own accounts.
      const a = parseMoney(get(r, 'amount'));
      if (!a || !a.amount) { skipped++; continue; }
      const type = String(get(r, 'status')).trim();
      rowKind = /카드/.test(String(get(r, 'method'))) ? 'card' : 'bank';
      if (type === '지출') { direction = 'out'; amount = -a.amount; }
      else { direction = a.amount < 0 ? 'out' : 'in'; amount = Math.abs(a.amount); }
    }
    const cancelled = /취소|cancel|환불|refund/i.test(st) || (map.status !== undefined && /취소여부/.test(clean(rows[index][map.status])) && /^(y|o|예|취소)$/i.test(st.trim())) || (parseMoney(get(r, 'cancelAmount'))?.amount > 0 && profile?.id === 'lotte-card');
    let supply = parseMoney(get(r, 'supply'))?.amount, vat = parseMoney(get(r, 'vat'))?.amount;
    if (cancelled && amount > 0) { amount = -amount; if (supply > 0) supply = -supply; if (vat > 0) vat = -vat; }
    const fx = parseMoney(get(r, 'fx'));
    const cur = String(get(r, 'currency')).trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(cur) && cur !== 'KRW' && profile?.foreignPlatform) currency = cur;
    let desc = String(get(r, map.buyer !== undefined && kind === 'tax-invoice' && direction === 'in' ? 'buyer' : 'desc')).trim();
    if (!desc && profile?.foreignPlatform) desc = `${profile.foreignPlatform}${st ? ' ' + st : ''}`.trim();
    // "SOME SHOP,USD:28.00" (현대카드 메일): the foreign amount rides on the merchant name
    const fxTail = /,\s*([A-Z]{3}):\s*([\d,.]+)\s*$/.exec(desc);
    if (fxTail) desc = desc.slice(0, fxTail.index).trim();
    const rec = {
      kind: rowKind, direction, date,
      time: String(get(r, 'time')).trim() || undefined,
      desc,
      amount, currency,
      supply: supply ?? undefined,
      vat: vat ?? undefined,
      account: !profile?.noAccountColumn && get(r, 'account') ? maskCard(get(r, 'account')) : undefined,
      card: get(r, 'card') ? maskCard(get(r, 'card')) : undefined,
      approval: String(get(r, 'approval')).trim() ? '***' + String(get(r, 'approval')).trim().slice(-4) : undefined,
      bizno: get(r, 'bizno') ? maskBizNo(get(r, 'bizno')) : undefined,
      usage: String(get(r, 'usage')).trim() || undefined,
      ...(profile?.foreignPlatform ? {foreign: true, platform: profile.foreignPlatform} : {}),
      source: {file, row: i + 1},
    };
    if (fxTail) { rec.fxAmount = Number(fxTail[2].replace(/,/g, '')); rec.fxCurrency = fxTail[1]; }
    else if (fx && fx.amount) { rec.fxAmount = Math.abs(fx.amount); rec.fxCurrency = /^[A-Z]{3}$/.test(cur) && cur !== 'KRW' ? cur : fx.currency || 'USD'; }
    else if (/^[A-Z]{3}$/.test(cur) && cur !== 'KRW') { rec.fxCurrency = cur; }
    if (cancelled) rec.cancelled = true;
    records.push(rec);
  }
  return {kind, records, skipped, header: index + 1, profile: profile ? {id: profile.id, name: profile.name, evidence: profile.evidence} : null};
}
