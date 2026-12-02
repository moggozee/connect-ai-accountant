// `gather`: the 자료 모으기 checklist. Before anything is downloaded the agent asks the owner which businesses, cards,
// banks and easy-pay apps they use, writes the answers into accountant.json "sources", and this turns them into one
// list per business: what to get, where it comes from (홈택스 has it, or only the card company / bank has it), how to
// get it, and whether it is already in inbox/. Run it again after each download; it ticks what arrived.
import fs from 'node:fs';
import path from 'node:path';
import {paths, loadConfig, loadLedger, walk} from './workspace.mjs';
import {parsePeriod} from './reconcile.mjs';

// What to ask first, in this order. The agent asks in its own short words; these are the facts it needs.
export const GATHER_QUESTIONS = [
  {id: 'entities', ask: '사업체가 몇 개예요? 개인사업자인지 법인인지도 알려 주세요.', why: '사업체마다 자료를 따로 모아요'},
  {id: 'cards', ask: '사업에 쓰는 카드가 뭐예요? 카드사 이름이랑 끝 4자리만요. 홈택스에 사업용 카드로 등록돼 있나요?', why: '등록된 카드는 홈택스에서 한 번에 받고, 아닌 카드는 카드사에서 받아요'},
  {id: 'banks', ask: '사업에 쓰는 통장은요? 은행 이름이랑 끝 4자리. 카카오뱅크, 토스뱅크 같은 앱 은행도요.', why: '계좌이체는 홈택스에 없어서 은행마다 받아야 해요'},
  {id: 'pay', ask: '토스페이, 네이버페이, 카카오페이 같은 간편결제로 사업 비용을 낸 적 있어요?', why: '카드 내역에는 결제대행사 이름만 보여서, 어떤 가게인지 따로 봐야 해요'},
  {id: 'period', ask: '어느 기간이요? 예: 지난달 (2026년 10월)', why: '그 기간만 조회해서 받아요'},
];

// Where each kind of material comes from. hometax: true means 홈택스 has it (one login gets it all).
const HOMETAX_LISTS = [
  {key: 'ti-in', what: '전자세금계산서 매입', words: [/세금계산서|계산서/, /매입/], for: 'all'},
  {key: 'ti-out', what: '전자세금계산서 매출', words: [/세금계산서|계산서/, /매출/], for: 'all'},
  {key: 'cash', what: '현금영수증 매입', words: [/현금영수증/], for: 'all'},
  {key: 'bizcard', what: '사업용 신용카드 매입내역 (등록한 카드)', words: [/사업용\s*(신용)?카드/], for: '개인'},
];
const APP_BANKS = {
  카카오뱅크: {
    how: '카카오뱅크 앱 → 아래 [전체] → 맨 위 [고객센터] → [증명서 발급] → [거래내역서](국문) → 발급기간 정하기 → 발급방법 PDF 또는 이메일(또는 PC 출력/엑셀). 받은 파일을 inbox/<사업체 id>/ 에 넣어 주세요',
    note: '앱에서 본인만 발급할 수 있어요. 국문 거래내역서 PDF는 텍스트가 읽히면 입출금 줄을 자동으로 장부에 넣고, 원본 PDF도 세무사 폴더에 함께 챙겨요 (스캔본·암호화 PDF는 원본으로 보관해요)',
    source: 'https://blog.kakaobank.com/posts/service-transaction-statement',
  },
  토스뱅크: {
    how: '토스 앱 → [토스뱅크] → 계좌 선택 → 오른쪽 위 [관리] → [증명서 발급] → [거래내역서] (엑셀 또는 PDF) → inbox/<사업체 id>/ 에 넣어 주세요',
    note: '엑셀(.xlsx)로 받으면 토스뱅크 양식을 바로 알아보고, PDF도 텍스트가 읽히면 줄 단위로 정리해요',
  },
  케이뱅크: {
    how: '케이뱅크 앱 → [전체] → [고객센터/증명서] → [거래내역서] (엑셀 또는 PDF) → inbox/<사업체 id>/ 에 넣어 주세요',
    note: '홈택스에는 계좌이체가 안 올라와서 앱에서 직접 받아 넣어 주세요',
  },
};
const PAY_APPS = ['토스페이', '네이버페이', '카카오페이', '페이코', '스마일페이'];
const IMAGE_EXT = /\.(jpe?g|png|heic|webp|tiff?)$/i;

const has = (s, re) => re.test(String(s || ''));
const last4 = (s) => String(s || '').replace(/\D/g, '').slice(-4);

// sources from accountant.json, plus every card / account / foreignPlatform the config names that no source lists yet
export function sourcesOf(cfg) {
  const out = (cfg.sources || []).map((s) => ({...s}));
  for (const e of cfg.entities) {
    for (const c of e.cards || []) if (!out.some((s) => s.kind === 'card' && last4(s.last4) === last4(c))) out.push({kind: 'card', entity: e.id, last4: c});
    for (const a of e.accounts || []) if (!out.some((s) => s.kind === 'bank' && last4(s.last4) === last4(a))) out.push({kind: 'bank', entity: e.id, last4: a});
  }
  const defEnt = (cfg.entities.find((e) => e.default) || cfg.entities[0])?.id;
  for (const p of cfg.foreignPlatforms || []) {
    if (defEnt && !out.some((s) => s.kind === 'platform' && String(s.company || '').toLowerCase() === String(p).toLowerCase())) {
      out.push({kind: 'platform', entity: defEnt, company: p});
    }
  }
  return out;
}

export function gatherPlan(ws, periodText) {
  const p = paths(ws);
  const cfg = loadConfig(ws);
  const per = parsePeriod(periodText);
  const led = loadLedger(ws);
  const files = walk(p.inbox).map((f) => path.relative(p.root, f).split(path.sep).join('/')).filter((f) => !f.includes('/_mail_attachments/'));
  const info = new Map((led.files || []).map((f) => [f.file, f]));
  const inPer = (r) => r.date && r.date >= per.from && r.date <= per.to;
  const multi = cfg.entities.length > 1;
  const mine = (e) => (f) => !multi || f.startsWith(`inbox/${e.id}/`) || (e.default && !cfg.entities.some((x) => f.startsWith(`inbox/${x.id}/`)));
  const recs = led.records || [];
  const span = (rs) => { const d = rs.map((r) => r.date).filter(Boolean).sort(); return d.length ? `${d[0].slice(5).replace('-', '.')}~${d[d.length - 1].slice(5).replace('-', '.')}` : ''; };
  const items = [];
  const srcs = sourcesOf(cfg);
  const isKR = !cfg.country || String(cfg.country).toUpperCase() === 'KR';
  for (const e of cfg.entities) {
    const isCorp = e.type === '법인';
    const isKrEnt = isKR && !String(e.type).startsWith('해외');
    const fs_ = files.filter(mine(e));
    // 홈택스: one login, several lists (Korean entities only)
    if (isKrEnt) for (const L of HOMETAX_LISTS.filter((x) => x.for === 'all' || !isCorp)) {
      if (L.key === 'bizcard' && !srcs.some((s) => s.entity === e.id && s.kind === 'card' && s.hometax)) continue;
      const got = fs_.filter((f) => { const b = path.basename(f); return !/\.eml$/i.test(b) && L.words.every((w) => has(b, w)) && (has(b, /홈택스|hometax/i) || L.key === 'bizcard' || !has(b, /카드|은행|계좌/)); });
      const rows = got.reduce((n, f) => n + (info.get(f)?.rows || 0), 0);
      items.push({entity: e.id, entityName: e.name, group: '홈택스', what: L.what, from: '홈택스에 있어요 (로그인 한 번)', hometax: true,
        how: 'ELDO 브라우저로 홈택스 로그인은 사장님이 → 에이전트가 조회해서 엑셀로 받기 (handoff hometax)', status: got.length ? 'done' : 'todo', got: got.length ? `${got.length}개 파일 · ${rows}줄` : '', files: got});
    }
    // cards
    for (const s of srcs.filter((x) => x.entity === e.id && x.kind === 'card')) {
      const name = `${s.company || '카드'}${s.last4 ? ' ****' + last4(s.last4) : ''}`;
      const rs = recs.filter((r) => r.kind === 'card' && inPer(r) && (s.last4 ? last4(r.card) === last4(s.last4) : false));
      const byName = s.company ? fs_.filter((f) => has(path.basename(f), new RegExp(s.company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))) : [];
      const done = rs.length > 0 || byName.length > 0;
      const reg = isKrEnt && !isCorp && s.hometax;
      items.push({entity: e.id, entityName: e.name, group: '카드사', what: name,
        from: reg ? '홈택스 사업용카드 목록에도 있어요. 카드사 엑셀도 받으면 둘의 합계를 맞춰 봐요' : isCorp ? '법인카드: 카드사 사이트나 앱에서 이용내역을 받아요' : '홈택스에 없어요 (사업용 카드로 등록 안 한 카드) → 카드사 사이트나 앱',
        hometax: !!reg, how: `${s.company || '카드사'} 로그인은 사장님이 → 이용내역 조회 (그 기간) → 엑셀 받기 (handoff card)`,
        status: done ? 'done' : 'todo', got: rs.length ? `${rs.length}줄 · ${span(rs)}` : byName.length ? `${byName.length}개 파일` : ''});
    }
    // banks
    for (const s of srcs.filter((x) => x.entity === e.id && x.kind === 'bank')) {
      const name = `${s.company || '통장'}${s.last4 ? ' ****' + last4(s.last4) : ''}`;
      const app = APP_BANKS[s.company] || null;
      const rs = recs.filter((r) => r.kind === 'bank' && inPer(r) && s.last4 && last4(r.account) === last4(s.last4));
      const byName = s.company ? fs_.filter((f) => has(path.basename(f), new RegExp(s.company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')) || (s.company === '카카오뱅크' && has(path.basename(f), /kakaobank/i)) || (s.company === '토스뱅크' && has(path.basename(f), /tossbank/i)) || (s.company === '케이뱅크' && has(path.basename(f), /kbank/i))) : [];
      const byNameRows = byName.reduce((n, f) => n + (info.get(f)?.rows || 0), 0);
      const pdfOnly = byName.length && byName.every((f) => /\.pdf$/i.test(f));
      const done = rs.length > 0 || byName.length > 0;
      items.push({entity: e.id, entityName: e.name, group: '은행', what: name, from: (isKrEnt ? '홈택스에 없어요 (계좌이체) → ' : '') + (app ? '앱에서 파일로 받기' : '은행 사이트나 앱'), hometax: false,
        how: app ? app.how : `${s.company || '은행'} 로그인은 사장님이 → 거래내역 조회 (그 기간) → 엑셀 저장 (handoff bank)`,
        note: app ? app.note : undefined, howSource: app ? app.source : undefined,
        status: done ? 'done' : 'todo', got: rs.length ? `${rs.length}줄 · ${span(rs)}` : byNameRows ? `${byNameRows}줄 파싱 (${byName.length}개 파일)` : pdfOnly ? `PDF ${byName.length}개 (원본으로 보관)` : byName.length ? `${byName.length}개 파일` : ''});
    }
    // easy pay: nothing to download; the card rows carry the gateway name
    for (const s of srcs.filter((x) => x.entity === e.id && x.kind === 'pay')) {
      const pg = recs.filter((r) => inPer(r) && r.pg && (r.entity === e.id || !multi));
      items.push({entity: e.id, entityName: e.name, group: '간편결제', what: s.company || '간편결제', from: '돈은 카드나 통장에서 나가서, 카드 내역에 결제대행사 이름으로 보여요', hometax: false,
        how: '결제대행사 이름만 보이는 줄은 그 앱의 결제내역에서 어떤 가게인지 확인해 주세요 (화면 캡처나 영수증 메일)', status: 'info', got: pg.length ? `결제대행사 이름만 보이는 줄 ${pg.length}개` : ''});
    }
    // overseas revenue platforms (YouTube, Stripe, Polar, PayPal, Wise, App Store ...)
    for (const s of srcs.filter((x) => x.entity === e.id && x.kind === 'platform')) {
      const cname = s.company || '해외 플랫폼';
      const byName = fs_.filter((f) => has(path.basename(f), new RegExp(cname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')));
      const rs = recs.filter((r) => inPer(r) && r.direction === 'in' && (has(r.desc, new RegExp(cname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')) || has(r.platform, new RegExp(cname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'))));
      items.push({entity: e.id, entityName: e.name, group: '해외매출', what: `${cname} 정산내역 · 외화입금증명서`, from: '홈택스에 없어요 (해외 매출 · 영세율 증빙) → 플랫폼 대시보드 + 외화 입금 은행', hometax: false,
        how: `${cname} 정산 CSV/PDF 인보이스와 은행 외화입금증명서를 inbox/${multi ? e.id + '/' : ''} 에 넣어 주세요`, status: byName.length || rs.length ? 'done' : 'todo', got: rs.length ? `${rs.length}줄` : byName.length ? `${byName.length}개 파일` : ''});
    }
    // photo receipts & ceremony proofs (종이 영수증, 이체 캡처, 청첩장·부고장)
    const photos = fs_.filter((f) => IMAGE_EXT.test(f));
    const hasPhotoSource = srcs.some((x) => x.entity === e.id && x.kind === 'photos');
    if (hasPhotoSource || photos.length) {
      items.push({entity: e.id, entityName: e.name, group: '사진증빙', what: '종이 영수증 · 이체 캡처 · 청첩장·부고장 사진', from: '홈택스에 없어요 → 휴대폰 사진 (OCR 자동 읽기)', hometax: false,
        how: `종이 영수증이나 청첩장·부고장 사진을 inbox/${multi ? e.id + '/photos/' : 'photos/'} 에 넣어 주세요`, status: photos.length ? 'done' : 'info', got: photos.length ? `사진 ${photos.length}장` : '있을 때만 넣어요'});
    }
    // mail receipts
    const mails = fs_.filter((f) => /\.eml$/i.test(f));
    items.push({entity: e.id, entityName: e.name, group: '메일', what: '메일 영수증, 해외 서비스 인보이스', from: '홈택스에 없어요 → 메일함', hometax: false,
      how: 'ELDO 브라우저로 메일 로그인은 사장님이 → mail-queries 검색어로 찾아서 .eml 로 저장 (handoff gmail / naver)', status: mails.length ? 'done' : 'todo', got: mails.length ? `${mails.length}개 메일` : ''});
  }
  const done = items.filter((x) => x.status === 'done').length, todo = items.filter((x) => x.status === 'todo').length;
  return {period: per.label, items, done, todo, total: done + todo, sample: !!cfg.sample, questions: GATHER_QUESTIONS};
}

const MARK = {done: '[받음]', todo: '[아직]', info: '[확인]'};
export function gatherMarkdown(g) {
  const L = [`# 자료 모으기 체크리스트 (${g.period})`, '', `받음 ${g.done} / ${g.total}. 로그인은 늘 사장님이 직접 해요. 에이전트는 로그인 화면에서 멈추고, 비밀번호, 인증서, 인증번호는 받지 않아요.`, ''];
  let ent = null, grp = null;
  for (const x of g.items) {
    if (x.entityName !== ent) { L.push(`## ${x.entityName}`, ''); ent = x.entityName; grp = null; }
    if (x.group !== grp) { L.push(`### ${x.group}`, ''); grp = x.group; }
    L.push(`- ${MARK[x.status]} ${x.what}${x.got ? ` (${x.got})` : ''}`, `  - 어디서: ${x.from}`, `  - 어떻게: ${x.how}`);
    if (x.note) L.push(`  - 참고: ${x.note}`);
    if (x.howSource) L.push(`  - 메뉴 출처: ${x.howSource}`);
  }
  L.push('', '받은 파일은 inbox/ (사업체가 둘이면 inbox/<사업체 id>/) 에 넣고 다시 gather 하면 체크돼요.');
  return L.join('\n') + '\n';
}

export function writeGather(ws, periodText) {
  const g = gatherPlan(ws, periodText);
  const dir = path.join(paths(ws).out, g.period);
  fs.mkdirSync(dir, {recursive: true});
  const f = path.join(dir, `자료체크_${g.period}.md`);
  fs.writeFileSync(f, gatherMarkdown(g));
  return {...g, file: f};
}
