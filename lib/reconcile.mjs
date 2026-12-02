// Matching: which receipt / 세금계산서 belongs to which card or bank payment, and what needs a look.
// Every flag is a question for you or your tax accountant, never a tax decision.
import {daysBetween, won} from './parse.mjs';

export const FLAGS = {
  FOREIGN_NO_INVOICE: {level: 'fix', ko: '해외 결제인데 인보이스가 없어요', en: 'Foreign charge without an invoice', todo: '그 서비스 결제 페이지(Billing, Invoices)나 영수증 메일에서 인보이스 PDF를 받아 inbox에 넣어 주세요'},
  NO_EVIDENCE: {level: 'fix', ko: '계좌에서 나간 돈인데 넣어 주신 자료에서 증빙(세금계산서, 현금영수증, 영수증)을 못 찾았어요', en: 'Bank payment without evidence in your files', todo: '사업자에게 준 돈이면 세금계산서나 현금영수증을 받아 넣어 주세요. 사람에게 준 돈(강사료, 외주비)이면 원천징수 신고가 필요한지 세무사님께 여쭤봐 주세요. 일단 무슨 돈인지 메모해 두시면 돼요'},
  PG: {level: 'look', ko: '결제대행사 이름만 보여요. 실제 판매처 확인이 필요해요', en: 'Payment gateway: the real seller is hidden', todo: '카드사 명세서나 주문 내역에서 실제 가맹점을 확인해 주세요'},
  RECEIPT_NO_PAYMENT: {level: 'look', ko: '영수증은 있는데 이걸 낸 카드나 계좌 내역이 없어요', en: 'Receipt without a matching payment', todo: '다른 카드로 냈다면 그 카드 거래내역도 넣어 주세요'},
  UNREGISTERED_CARD: {level: 'look', ko: '설정에 없는 카드예요', en: 'Card not in your settings', todo: '사업에 쓰는 카드면 이 도구 설정(accountant.json)에 끝 4자리를 넣어 주세요. 개인사업자는 홈택스 사업용 신용카드 등록도 따로 확인해 주세요'},
  NO_ENTITY: {level: 'fix', ko: '어느 사업체 돈인지 모르겠어요', en: 'Which entity? Unknown', todo: 'inbox/<사업체 id>/ 폴더에 넣거나 카드, 계좌 끝 4자리를 설정에 넣어 주세요'},
  ENTITY_MIX: {level: 'look', ko: '같은 금액이 두 사업체에 다 있어요. 비용이 섞였을 수 있어요', en: 'Same amount in two entities', todo: '두 카드 명세서와 주문 내역에서 실제 판매처와 어느 사업체 비용인지 확인해 주세요. 사업체끼리 주고받은 거래면 필요한 서류를 세무사님께 여쭤보세요'},
  DUPLICATE: {level: 'look', ko: '똑같은 줄이 두 번 있어요', en: 'Same row twice', todo: '정말 두 번 결제했는지, 파일을 두 번 넣은 건지 확인해 주세요'},
  INTERNAL: {level: 'note', ko: '내 계좌끼리, 사업체끼리 옮긴 돈이에요(비용 아님)', en: 'Transfer between your own accounts', todo: ''},
  CARD_BILL: {level: 'note', ko: '카드 대금이에요(카드 내역 쪽에서 셉니다)', en: 'Card bill payment (counted on the card side)', todo: ''},
  REFUND_PAIR: {level: 'note', ko: '취소, 환불 짝이에요', en: 'Refund pair', todo: ''},
  LOW_CONFIDENCE: {level: 'look', ko: '영수증 글자를 확실히 못 읽었어요', en: 'Receipt read with low confidence', todo: '금액이랑 날짜를 눈으로 한 번 봐 주세요'},
  TOTAL_DIFF: {level: 'look', ko: '카드사 합계랑 홈택스 카드자료 합계가 달라요', en: 'Card export total differs from 홈택스 card data', todo: '홈택스에 아직 안 들어온 거래인지, 빠진 거래가 있는지 봐 주세요. 홈택스 카드자료는 보통 다음 달 중순쯤 들어와요'},
  FX_ESTIMATE: {level: 'note', ko: '외화 금액을 환율로 어림해서 맞췄어요', en: 'Matched with an estimated exchange rate', todo: ''},
  INTERCO_UNMATCHED: {level: 'fix', ko: '내 사업체끼리 주고받은 세금계산서인데 반대쪽 세금계산서나 실제 계좌이체가 안 맞아요', en: 'Intercompany tax invoice missing opposite invoice or bank transfer', todo: '두 사업체의 홈택스 매입·매출 목록을 모두 넣고, 실제 계좌이체 금액·날짜가 일치하는지 확인해 주세요. 계약서·시가 근거·자기거래 승인·산출물도 세무사님께 확인받으세요'},
  INTERCO_MATCHED: {level: 'note', ko: '내 사업체 간 세금계산서와 실제 계좌이체가 맞아요 (특수관계인 5대 서류 확인)', en: 'Intercompany tax invoice and bank transfer matched', todo: ''},
  DIRECTOR_DRAW_RISK: {level: 'look', ko: '법인 통장에서 대표 개인 명의로 나간 돈이에요 (가지급금·가수금 상환·급여 구분 필요)', en: 'Corporation outflow to owner personal name (check 가지급금 risk)', todo: '대표 급여(원천징수), 기존 가수금 상환, 배당, 가지급금(대여) 중 무엇인지 메모하고 세무사님께 확인해 주세요. 업무무관 가지급금은 인정이자와 지급이자 손금불산입 위험이 있어요'},
  FOREIGN_INCOME_ZERO_VAT: {level: 'note', ko: '해외 플랫폼 입금으로 보여요 (부가세 영세율·외화입금증명서 확인)', en: 'Overseas platform payout (check zero-rate VAT)', todo: ''},
};

const PAYMENT = new Set(['card', 'bank']);
const EVIDENCE = new Set(['receipt', 'tax-invoice', 'cash-receipt']);

export function parsePeriod(s) {
  const t = String(s || '').trim();
  let m;
  const end = (y, mo) => new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const p2 = (n) => String(n).padStart(2, '0');
  if ((m = /^(\d{4})-(\d{2})$/.exec(t))) return {from: `${m[1]}-${m[2]}-01`, to: `${m[1]}-${m[2]}-${p2(end(+m[1], +m[2]))}`, label: t};
  if ((m = /^(\d{4})-Q([1-4])$/i.exec(t))) { const a = (+m[2] - 1) * 3 + 1; return {from: `${m[1]}-${p2(a)}-01`, to: `${m[1]}-${p2(a + 2)}-${p2(end(+m[1], a + 2))}`, label: t.toUpperCase()}; }
  if ((m = /^(\d{4})-H([12])$/i.exec(t))) { const a = m[2] === '1' ? 1 : 7; return {from: `${m[1]}-${p2(a)}-01`, to: `${m[1]}-${p2(a + 5)}-${p2(end(+m[1], a + 5))}`, label: t.toUpperCase()}; }
  if ((m = /^(\d{4})$/.exec(t))) return {from: `${t}-01-01`, to: `${t}-12-31`, label: t};
  throw new Error(`period "${s}": use 2026-10, 2026-Q3, 2026-H2 or 2026`);
}
export const inPeriod = (r, per) => r.date && r.date >= per.from && r.date <= per.to;

const normName = (s) => String(s || '').toUpperCase().replace(/주식회사|\(주\)|㈜|INC\.?|LLC|LTD\.?|CORP\.?|[^0-9A-Z가-힣]/g, '');
const FOREIGN_PAYOUT_RE = /(GOOGLE|ADSENSE|YOUTUBE|STRIPE|PAYPAL|POLAR|PADDLE|LEMON\s*SQUEEZY|APPLE|APP\s*STORE|WISE|PATREON|GITHUB|SUBSTACK|GUMROAD|FASTSPRING|SHOPIFY|UDEMY|외화송금|해외송금|타발송금)/i;
const PAYROLL_OR_REPAY_RE = /(급여|월급|상여|보수|퇴직금|배당|가수금\s*상환|가수금\s*반환|원천징수|임원보수)/;

export const RELATED_PARTY_DOCS = [
  {id: 'contract', title: '서면 용역·공급 계약서', detail: '용역 범위, 기간, 단가, 검수 기준을 개인사업자와 법인 명의로 명시'},
  {id: 'market-price', title: '시가 산정 근거 (법인세법 제52조 · 소득세법 제41조)', detail: '제3자 견적서·시장 단가 비교표 등 정상가 근거 보관 (시가와 5% 또는 3억원 이상 차이 시 부당행위계산부인 위험)'},
  {id: 'self-dealing', title: '자기거래 승인 의사록 (상법 제398조)', detail: '대표이사가 개인사업자로 법인과 거래할 때 이사회(소규모 법인은 주주총회) 사전 승인 의사록 작성·보관'},
  {id: 'deliverables', title: '실제 수행 산출물·검수확인서 (부가가치세법 제39조)', detail: '결과물, 작업 내역서, 검수 확인서 등 실제 용역이 제공된 증빙 보관 (가공세금계산서 부인 방지)'},
  {id: 'cash-match', title: '세금계산서와 실제 계좌이체 일치', detail: '부가세 포함 합계금액이 실제로 사업체 계좌 간 이체되어야 하며, 이체 후 돌려보내기 금지'},
];

export function reconcile(records, cfg, {period} = {}) {
  const recs = records.map((r) => ({...r, flags: [], evidence: [], paidBy: null}));
  const by = (k) => recs.filter((r) => r.kind === k);
  const days = cfg.matchDays ?? 3;
  const ents = cfg.entities || [];
  const entById = new Map(ents.map((e) => [e.id, e]));
  const entNames = ents.map((e) => ({e, norm: normName(e.name)})).filter((x) => x.norm.length >= 2);
  const ownNames = [...(cfg.ownNames || []), ...ents.map((e) => e.name)].map(normName).filter((n) => n.length >= 2);
  const personalOwnerNames = (cfg.ownNames || []).map(normName).filter((n) => n.length >= 2 && !entNames.some((x) => x.norm === n));
  const personalSet = new Set(personalOwnerNames);
  const allCards = new Set(ents.flatMap((e) => (e.cards || []).map((c) => String(c).replace(/\D/g, '').slice(-4))));
  const flag = (r, code, extra) => { if (!r.flags.some((f) => f.code === code)) r.flags.push({code, ...(extra || {})}); };
  const matchPeerEntity = (desc, myId) => {
    const d = normName(desc);
    if (d.length < 2) return null;
    // Prefer exact or full-entity-name containment; never confuse a bare personal owner name (e.g. "김대표") with "김대표 스튜디오"
    for (const {e, norm} of entNames) if (e.id !== myId && (d === norm || d.includes(norm))) return e;
    if (personalSet.has(d)) return null;
    for (const {e, norm} of entNames) if (e.id !== myId && d.length >= 3 && norm.includes(d)) return e;
    return null;
  };

  // bank: own transfers, intercompany peers, director draw risk (법인 -> 개인), card bills, foreign payouts
  for (const r of by('bank')) {
    const d = normName(r.desc);
    const peer = matchPeerEntity(r.desc, r.entity);
    if (peer) r.intercompanyPeer = peer.id;
    const myEnt = entById.get(r.entity);
    const toPersonalOwner = r.direction === 'out' && !peer && personalOwnerNames.some((n) => d.includes(n));
    if (myEnt?.type === '법인' && toPersonalOwner) {
      r.directorTransfer = true;
      if (!PAYROLL_OR_REPAY_RE.test(String(r.desc || ''))) flag(r, 'DIRECTOR_DRAW_RISK');
    }
    if (ownNames.some((n) => d.includes(n))) flag(r, 'INTERNAL');
    else if (/카드대금|카드결제|카드값|신용카드|체크카드대금|(삼성|신한|국민|KB|현대|롯데|우리|하나|BC|비씨|농협|NH)카드/.test(String(r.desc).replace(/\s/g, '')) && r.direction === 'out') flag(r, 'CARD_BILL');
    if (r.direction === 'in' && (r.platform || FOREIGN_PAYOUT_RE.test(String(r.desc || '')))) flag(r, 'FOREIGN_INCOME_ZERO_VAT');
  }
  // refunds: a negative row pairs with a positive row of the same size and seller
  for (const neg of recs.filter((r) => PAYMENT.has(r.kind) && r.amount < 0)) {
    const pos = recs.find((r) => r !== neg && r.kind === neg.kind && r.amount === -neg.amount && normName(r.desc) === normName(neg.desc) && !r.refundPair && r.date <= neg.date && (r.entity || null) === (neg.entity || null) && (r.card || r.account || '') === (neg.card || neg.account || ''));
    flag(neg, 'REFUND_PAIR');
    if (pos) { pos.refundPair = neg.id; neg.refundPair = pos.id; flag(pos, 'REFUND_PAIR'); }
  }
  // receipts -> card / bank payments
  const payments = recs.filter((r) => PAYMENT.has(r.kind) && r.direction === 'out' && r.amount > 0 && !r.flags.some((f) => ['INTERNAL', 'CARD_BILL'].includes(f.code)));
  const close = (a, b, win) => a.date && b.date && Math.abs(daysBetween(a.date, b.date)) <= win;
  const sameEntity = (a, b) => !a.entity || !b.entity || a.entity === b.entity;
  const match = (ev, win) => {
    const cands = [];
    for (const p of payments) {
      if (p.evidence.some((id) => recs.find((x) => x.id === id)?.kind === ev.kind)) continue; // one piece of each kind per payment
      if (!sameEntity(ev, p) || !close(ev, p, win)) continue;
      const cur = ev.currency || 'KRW';
      let fx = false;
      if (cur === 'KRW') { if (Math.round(p.amount) !== Math.round(ev.amount)) continue; }
      else if (p.fxAmount && p.fxCurrency === cur) { if (Math.abs(p.fxAmount - ev.amount) > 0.011) continue; }
      else if (cfg.fx && cfg.fx[cur]) { const est = ev.amount * cfg.fx[cur]; if (Math.abs(p.amount - est) / est > 0.07) continue; fx = true; }
      else continue;
      const a = normName(ev.desc), b = normName(p.desc);
      const name = a.length >= 2 && b.length >= 2 && (a.includes(b.slice(0, 4)) || b.includes(a.slice(0, 4))) ? 0 : 1;
      cands.push({p, fx, name, d: Math.abs(daysBetween(ev.date, p.date))});
    }
    cands.sort((a, b) => a.fx - b.fx || a.name - b.name || a.d - b.d);
    return cands[0] || null;
  };
  for (const ev of recs.filter((r) => EVIDENCE.has(r.kind) && r.direction === 'out' && r.amount > 0)) {
    const m = match(ev, ev.kind === 'tax-invoice' ? 45 : days);
    if (m) {
      m.p.evidence.push(ev.id);
      ev.paidBy = m.p.id;
      if (m.fx) { flag(m.p, 'FX_ESTIMATE'); flag(ev, 'FX_ESTIMATE'); }
      if (!ev.entity && m.p.entity) ev.entity = m.p.entity;
    } else if (ev.kind === 'receipt') flag(ev, 'RECEIPT_NO_PAYMENT');
    if (ev.kind === 'receipt' && (ev.confidence ?? 1) < 0.6) flag(ev, 'LOW_CONFIDENCE');
  }
  // what each payment still needs
  for (const p of payments) {
    if (p.kind === 'card' && p.foreign && !p.evidence.length) flag(p, 'FOREIGN_NO_INVOICE');
    if (p.kind === 'bank' && !p.evidence.length) flag(p, 'NO_EVIDENCE');
    if (p.pg && !p.evidence.length) flag(p, 'PG');
  }
  for (const r of recs) {
    if (!r.entity) flag(r, 'NO_ENTITY');
    if (r.kind === 'card' && r.card && allCards.size && !allCards.has(String(r.card).replace(/\D/g, '').slice(-4))) flag(r, 'UNREGISTERED_CARD');
    if (r.dupOf) { flag(r, 'DUPLICATE'); if (r.approval) r.excluded = 'same approval number twice'; }
  }
  // same amount in two entities within a week (only amounts >= 100,000 KRW)
  const big = payments.filter((p) => p.entity && p.amount >= 100000);
  for (let i = 0; i < big.length; i++) for (let j = i + 1; j < big.length; j++) {
    const a = big[i], b = big[j];
    if (a.entity !== b.entity && Math.round(a.amount) === Math.round(b.amount) && close(a, b, 7)) { flag(a, 'ENTITY_MIX', {with: b.id}); flag(b, 'ENTITY_MIX', {with: a.id}); }
  }
  // card export vs 홈택스 card data, per entity and month
  const totals = {};
  const registered = (r) => !r.card || !allCards.size || allCards.has(String(r.card).replace(/\D/g, '').slice(-4));
  for (const r of recs) if ((r.kind === 'card' || r.kind === 'biz-card') && r.entity && r.date && !r.foreign && registered(r)) {
    const k = `${r.entity}|${r.date.slice(0, 7)}`;
    totals[k] = totals[k] || {card: 0, biz: 0, hasBiz: false, hasCard: false};
    if (r.kind === 'card') { totals[k].card += r.amount; totals[k].hasCard = true; } else { totals[k].biz += r.amount; totals[k].hasBiz = true; }
  }
  const diffs = [];
  for (const [k, t] of Object.entries(totals)) if (t.hasBiz && t.hasCard && Math.round(t.card) !== Math.round(t.biz)) { const [entity, month] = k.split('|'); diffs.push({entity, month, card: t.card, biz: t.biz, diff: t.card - t.biz, code: 'TOTAL_DIFF'}); }

  // Dual-entity / related-party cross-matching (개인사업자 <-> 법인 매출·매입 세금계산서 + 실제 계좌이체 + 가지급금 + 해외매출)
  const intercompanyAll = {invoices: [], transfersWithoutInvoice: [], directorDraws: [], foreignIncome: [], docsChecklist: RELATED_PARTY_DOCS};
  if (ents.length > 1) {
    const usedPurchaseTi = new Set();
    const usedBankOut = new Set();
    const usedBankIn = new Set();
    const allTi = by('tax-invoice').filter((x) => x.entity && x.amount > 0);
    const allBank = by('bank').filter((x) => x.entity && x.amount > 0);

    // 1) Sales tax invoice issued by entity A to entity B
    for (const sTi of allTi.filter((x) => x.direction === 'in')) {
      const peer = matchPeerEntity(sTi.desc, sTi.entity);
      if (!peer) continue;
      const pTi = allTi.find((x) => x.direction === 'out' && !usedPurchaseTi.has(x.id) && x.entity === peer.id && Math.round(x.amount) === Math.round(sTi.amount) && close(sTi, x, 14) && matchPeerEntity(x.desc, x.entity)?.id === sTi.entity) || null;
      if (pTi) usedPurchaseTi.add(pTi.id);
      const bOut = allBank.find((x) => x.direction === 'out' && !usedBankOut.has(x.id) && x.entity === peer.id && Math.round(x.amount) === Math.round(sTi.amount) && close(sTi, x, 45) && (x.intercompanyPeer === sTi.entity || matchPeerEntity(x.desc, x.entity)?.id === sTi.entity)) || null;
      if (bOut) {
        usedBankOut.add(bOut.id); bOut.intercompanyInvoice = sTi.id;
        // Backed by an actual intercompany tax invoice: treat as a real intercompany payment (not a non-expense INTERNAL move)
        bOut.flags = bOut.flags.filter((f) => f.code !== 'INTERNAL');
        if (pTi) { bOut.evidence.push(pTi.id); pTi.paidBy = bOut.id; }
      }
      const bIn = allBank.find((x) => x.direction === 'in' && !usedBankIn.has(x.id) && x.entity === sTi.entity && Math.round(x.amount) === Math.round(sTi.amount) && close(sTi, x, 45) && (x.intercompanyPeer === peer.id || matchPeerEntity(x.desc, x.entity)?.id === peer.id)) || null;
      if (bIn) {
        usedBankIn.add(bIn.id); bIn.intercompanyInvoice = sTi.id;
        bIn.flags = bIn.flags.filter((f) => f.code !== 'INTERNAL');
      }
      const hasCash = !!(bOut || bIn);
      const status = pTi && hasCash ? 'matched' : pTi ? 'invoice_only' : 'one_sided';
      if (status === 'matched') {
        flag(sTi, 'INTERCO_MATCHED');
        if (pTi) flag(pTi, 'INTERCO_MATCHED');
      } else {
        flag(sTi, 'INTERCO_UNMATCHED');
        if (pTi) flag(pTi, 'INTERCO_UNMATCHED');
      }
      intercompanyAll.invoices.push({
        date: sTi.date, amount: sTi.amount, supply: sTi.supply ?? null, vat: sTi.vat ?? null,
        fromEntity: sTi.entity, fromName: entById.get(sTi.entity)?.name || sTi.entity, fromType: entById.get(sTi.entity)?.type || '',
        toEntity: peer.id, toName: peer.name, toType: peer.type || '',
        salesInvoiceId: sTi.id, purchaseInvoiceId: pTi?.id || null,
        bankOutId: bOut?.id || null, bankInId: bIn?.id || null,
        status,
        note: status === 'matched'
          ? '양쪽 세금계산서와 실제 계좌이체가 일치해요. 특수관계인 5대 필수 서류(계약서·시가 근거·자기거래 승인·산출물·이체내역)를 함께 보관해 두세요.'
          : status === 'invoice_only'
            ? '양쪽 세금계산서는 있지만 해당 기간 실제 계좌이체가 안 보여요. 미수금·미지급금인지, 다른 통장(카카오뱅크 등)으로 이체했는지 확인해 주세요.'
            : '한쪽 사업체에만 세금계산서가 있어요. 반대 사업체 홈택스 매입/매출 목록이 빠졌는지 확인해 주세요.',
      });
    }
    // 2) Purchase tax invoice on entity B from entity A without a matching sales invoice on A
    for (const pTi of allTi.filter((x) => x.direction === 'out' && !usedPurchaseTi.has(x.id))) {
      const peer = matchPeerEntity(pTi.desc, pTi.entity);
      if (!peer) continue;
      flag(pTi, 'INTERCO_UNMATCHED');
      intercompanyAll.invoices.push({
        date: pTi.date, amount: pTi.amount, supply: pTi.supply ?? null, vat: pTi.vat ?? null,
        fromEntity: peer.id, fromName: peer.name, fromType: peer.type || '',
        toEntity: pTi.entity, toName: entById.get(pTi.entity)?.name || pTi.entity, toType: entById.get(pTi.entity)?.type || '',
        salesInvoiceId: null, purchaseInvoiceId: pTi.id, bankOutId: null, bankInId: null,
        status: 'one_sided',
        note: `${entById.get(pTi.entity)?.name} 매입 세금계산서는 있는데 ${peer.name} 매출 세금계산서 목록이 없어요. ${peer.name} 홈택스 매출 목록을 넣어 주세요.`,
      });
    }
    // 3) Direct bank transfers between owned entities with NO matching tax invoice
    const seenPair = new Set();
    for (const bOut of allBank.filter((x) => x.direction === 'out' && x.intercompanyPeer && !x.intercompanyInvoice)) {
      const peer = entById.get(bOut.intercompanyPeer);
      const from = entById.get(bOut.entity);
      if (!peer || !from) continue;
      const bIn = allBank.find((x) => x.direction === 'in' && !seenPair.has(x.id) && !x.intercompanyInvoice && x.entity === peer.id && Math.round(x.amount) === Math.round(bOut.amount) && close(bOut, x, 3)) || null;
      if (bIn) seenPair.add(bIn.id);
      const fromPers = String(from.type).startsWith('개인'), toCorp = peer.type === '법인';
      const fromCorp = from.type === '법인', toPers = String(peer.type).startsWith('개인');
      const flow = fromPers && toCorp ? '개인→법인' : fromCorp && toPers ? '법인→개인' : `${from.type}→${peer.type}`;
      intercompanyAll.transfersWithoutInvoice.push({
        date: bOut.date, amount: bOut.amount, desc: bOut.desc,
        fromEntity: from.id, fromName: from.name, toEntity: peer.id, toName: peer.name,
        flow, pairedIn: !!bIn,
        question: flow === '개인→법인'
          ? '개인사업자에서 법인으로 세금계산서 없이 보낸 돈이에요. 대표자 가수금(운영자금 대여), 출자(증자), 아니면 용역 대금(세금계산서 확인) 중 무엇으로 처리할지 세무사님께 확인해 주세요.'
          : flow === '법인→개인'
            ? '법인에서 개인사업자로 세금계산서 없이 보낸 돈이에요. 기존 가수금 상환인지, 용역대금(세금계산서 누락)인지, 가지급금(법인세법 제28조·제52조 인정이자 주의)인지 세무사님께 꼭 확인해 주세요.'
            : '사업체 간 세금계산서 없는 이체예요. 대여금·상환·용역대금 구분을 세무사님께 확인해 주세요.',
      });
    }
  }
  // 4) Corp -> personal owner bank outflows (가지급금 risk)
  for (const r of by('bank').filter((x) => x.directorTransfer)) {
    const ent = entById.get(r.entity);
    const flagged = r.flags.some((f) => f.code === 'DIRECTOR_DRAW_RISK');
    intercompanyAll.directorDraws.push({
      date: r.date, amount: r.amount, desc: r.desc, entity: r.entity, entityName: ent?.name || '',
      flagged,
      question: flagged
        ? '법인 통장에서 대표 개인 명의로 이체됐어요. 급여(원천징수), 가수금 상환, 배당, 가지급금 중 어느 항목인지 세무사님께 확인해 주세요.'
        : '법인 통장에서 대표 개인 명의로 나간 항목(급여·배당·가수금 상환 메모 있음)이에요. 원천징수·증빙과 금액이 맞는지 확인해 주세요.',
    });
  }
  // 5) Overseas platform payouts (영세율 & 외화입금증명서 check)
  for (const r of recs.filter((x) => x.flags.some((f) => f.code === 'FOREIGN_INCOME_ZERO_VAT'))) {
    const ent = entById.get(r.entity);
    intercompanyAll.foreignIncome.push({
      date: r.date, amount: r.amount, currency: r.currency || 'KRW', desc: r.desc,
      platform: r.platform || null, entity: r.entity, entityName: ent?.name || '(모름)',
    });
  }

  const inP = (x) => !period || (x.date && x.date >= period.from && x.date <= period.to);
  const intercompany = {
    invoices: intercompanyAll.invoices.filter(inP),
    transfersWithoutInvoice: intercompanyAll.transfersWithoutInvoice.filter(inP),
    directorDraws: intercompanyAll.directorDraws.filter(inP),
    foreignIncome: intercompanyAll.foreignIncome.filter(inP),
    docsChecklist: RELATED_PARTY_DOCS,
  };

  const view = period ? recs.filter((r) => inPeriod(r, period) || (!r.date && r.kind === 'receipt' && !r.paidBy)) : recs;
  return {records: view, all: recs, diffs, intercompany, intercompanyAll};
}

export function summarize(view, cfg, diffs = []) {
  const ents = cfg.entities.map((e) => e.id).concat(view.some((r) => !r.entity) ? [null] : []);
  const out = [];
  for (const id of ents) {
    const mine = view.filter((r) => (r.entity || null) === id && !r.excluded);
    const sum = (f) => mine.filter(f).reduce((s, r) => s + r.amount, 0);
    const notInternal = (r) => !r.flags.some((f) => ['INTERNAL', 'CARD_BILL'].includes(f.code));
    out.push({
      entity: id,
      name: id ? cfg.entities.find((e) => e.id === id)?.name : '(모름)',
      card: sum((r) => r.kind === 'card' && r.direction === 'out'),
      bank: sum((r) => r.kind === 'bank' && r.direction === 'out' && notInternal(r)),
      evidenceOnly: sum((r) => EVIDENCE.has(r.kind) && r.direction === 'out' && !r.paidBy && r.date && (r.currency || 'KRW') === 'KRW'),
      income: sum((r) => r.direction === 'in' && (r.kind === 'bank' ? notInternal(r) : r.kind !== 'bank' && PAYMENT.has(r.kind))),
      salesInvoices: sum((r) => r.kind === 'tax-invoice' && r.direction === 'in'),
      vatPurchase: mine.filter((r) => ['tax-invoice', 'cash-receipt', 'biz-card'].includes(r.kind) && r.direction === 'out').reduce((s, r) => s + (r.vat || 0), 0),
      vatSales: mine.filter((r) => r.kind === 'tax-invoice' && r.direction === 'in').reduce((s, r) => s + (r.vat || 0), 0),
      flags: mine.reduce((m, r) => { for (const f of r.flags) m[f.code] = (m[f.code] || 0) + 1; return m; }, {}),
      rows: mine.length,
      diffs: diffs.filter((d) => d.entity === id),
    });
  }
  return out;
}

export const flagText = (f) => `${FLAGS[f.code]?.ko || f.code}`;
export const describe = (r) => `${r.date || '날짜?'} ${r.desc || ''} ${r.currency && r.currency !== 'KRW' ? r.currency + ' ' + r.amount : won(r.amount) + '원'}`;
