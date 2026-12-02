// `setup` / `onboard`: rich first-time onboarding interview for solo founders (개인사업자, 1인 법인, 개인+법인 동시 대표, 해외 병행).
// Coding agents ask these questions conversationally (1–2 at a time), then call `setup <dir> --answers <json>` or
// `--from-json <file>` to build a validated accountant.json and per-entity inbox/ folders. Users can also run `setup`
// interactively in a terminal or start from a preset (`--preset dual-kr|solo-kr|corp-kr|global`).
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import {stdin as input, stdout as output} from 'node:process';
import {initWorkspace, validateConfig, DEFAULT_PROFILE, SAMPLE_CONFIG} from './workspace.mjs';

export const COUNTRIES = {
  KR: {name: '대한민국', hometax: true, currency: 'KRW', note: '홈택스, 한국 카드·은행(카카오뱅크·토스뱅크 포함), 2026년 한국 세법(국가법령정보센터·국세청 출처)을 모두 써요.'},
  US: {name: '미국 (US)', hometax: false, currency: 'USD', note: '한국 홈택스·세법 대신 카드/은행 CSV·영수증·인보이스 정리, 대시보드, 세무사 전달 폴더 기능 중심으로 써요.'},
  JP: {name: '일본 (JP)', hometax: false, currency: 'JPY', note: '한국 홈택스·세법 대신 카드/은행 CSV·영수증·인보이스 정리, 대시보드, 세무사 전달 폴더 기능 중심으로 써요.'},
  SG: {name: '싱가포르 (SG)', hometax: false, currency: 'SGD', note: '한국 홈택스·세법 대신 카드/은행 CSV·영수증·인보이스 정리, 대시보드, 세무사 전달 폴더 기능 중심으로 써요.'},
  OTHER: {name: '기타 국가', hometax: false, currency: 'USD', note: '한국 홈택스·세법 대신 영수증 OCR, 카드/은행 CSV 정리, 12개월 대시보드, 회계사 전달 폴더 기능 중심으로 써요.'},
};

export const ONBOARD_QUESTIONS = [
  {
    id: 'country',
    group: '기본',
    ask: '어느 나라 사업자예요? (기본: 대한민국 KR. 미국 US, 일본 JP, 싱가포르 SG 등 해외 법인/사업자도 가능)',
    why: '한국이면 홈택스 연동 체크리스트와 2026년 한국 세법 규칙을 켜고, 해외면 글로벌 영수증·정산·장부 모드로 맞춰요',
    field: 'country',
    example: 'KR',
  },
  {
    id: 'entities',
    group: '사업체',
    ask: '운영 중인 사업체가 몇 개인가요? 각각의 이름과 형태를 알려 주세요. (개인 일반과세 / 개인 간이과세 / 1인 법인 / 개인+법인 둘 다)',
    why: '사업체마다 inbox 폴더, 비용표, 부가세 그림, 세무사 전달 zip을 따로 만들고 섞인 비용을 잡아내요',
    field: 'entities',
    example: '개인사업자(일반) 1개 + 1인 법인 1개',
  },
  {
    id: 'dual_relation',
    group: '개인+법인',
    ask: '(개인사업자와 법인을 둘 다 운영 중이면) 개인사업자에서 법인으로 용역·콘텐츠·개발 매출 세금계산서를 발행하거나 자금이 오가나요? 법인에서 대표 급여를 받고 계신가요? (대략 연봉 구간, 1인 단독주주 여부)',
    why: '개인↔법인 매출·매입 세금계산서 양쪽 짝 맞추기, 특수관계인 5대 필수서류 점검, 가지급금 위험 감지, 급여·사업소득·배당 조합 세무사 질문서를 만들 때 꼭 필요해요',
    field: 'dualEntity',
    example: '1인 단독주주, 법인 급여 연 4,800만원, 개인→법인 콘텐츠 제작 용역 세금계산서 발행 검토',
  },
  {
    id: 'cards',
    group: '자료원',
    ask: '사업에 쓰는 카드는 어떤 것들이 있나요? 카드사 이름, 끝 4자리, 어느 사업체 카드인지, 그리고 개인사업자 카드라면 홈택스에 사업용 카드로 등록돼 있는지 알려 주세요. (해외 구독/AI 결제 카드 포함)',
    why: '홈택스 등록 카드는 한 번에 받고, 미등록 카드나 법인카드는 카드사 내역을 따로 챙겨 합계를 맞춰요. 끝 4자리만 저장해요',
    field: 'sources (card)',
    example: 'KB국민 5678(개인·홈택스 등록), 현대법인 9012(법인)',
  },
  {
    id: 'banks',
    group: '자료원',
    ask: '사업에 쓰는 통장은 어느 은행인가요? 은행 이름, 끝 4자리, 어느 사업체 통장인지 알려 주세요. 카카오뱅크, 토스뱅크, 케이뱅크 같은 앱 은행도 꼭 알려 주세요.',
    why: '계좌 입출금은 홈택스에 안 올라와요. 카카오뱅크 거래내역서 PDF도 이제 줄 단위로 읽어 장부에 넣고 원본도 세무사 폴더에 챙겨요',
    field: 'sources (bank)',
    example: '카카오뱅크 1122(개인), 신한은행 3344(법인), 토스뱅크 7788(개인)',
  },
  {
    id: 'pay_and_photos',
    group: '자료원',
    ask: '토스페이·네이버페이·카카오페이 같은 간편결제를 쓰시나요? 종이 영수증 사진, 모바일 이체 캡처, 청첩장·부고장(경조사) 사진도 같이 정리할까요?',
    why: '간편결제는 실제 판매처 확인이 필요하고, 영수증·경조사 사진은 inbox/<사업체>/photos/ 에 넣으면 한글 OCR로 금액·날짜·가맹점을 읽어요',
    field: 'sources (pay, photos)',
    example: '토스페이, 네이버페이, 종이영수증·경조사 사진 사용',
  },
  {
    id: 'foreign_platforms',
    group: '해외매출',
    ask: '유튜브(애드센스), Stripe, Polar, Paddle, Lemon Squeezy, PayPal, App Store, Wise 등 해외 플랫폼 매출이나 외화 입금이 있나요?',
    why: '국외 제공 용역·해외 매출은 영세율(부가세 0%) 및 외화입금증명서 대상인지 세무사님께 꼭 확인해야 해서 따로 모아요',
    field: 'foreignPlatforms',
    example: 'YouTube AdSense, Stripe, Polar',
  },
  {
    id: 'tax_profile',
    group: '절세전략',
    ask: '합법 절세 전략·세무사 질문서를 정밀하게 만들려면 아는 것만 알려 주세요: ① 업종군(가·나·다)과 작년 매출 ② 창업일·사업장 지역·청년 창업 여부 ③ 노란우산공제·연금저축/IRP 가입 여부 ④ 연구개발전담부서/벤처인증·업무용 차량·직원 고용 여부',
    why: '모르는 항목은 비워 둬도 돼요. 채워 주신 숫자만 2026년 공식 세법(국가법령정보센터·국세청)에 대조해 세무사님께 드릴 질문으로 바꿔요',
    field: 'entities[].profile',
    example: '정보통신/영상(다군), 2024년 창업, 수도권, 노란우산 미가입, IRP 미가입, AI/SW 개발 중',
  },
  {
    id: 'browser',
    group: '브라우저',
    ask: '홈택스·메일·카드사 로그인에 쓸 브라우저는 어떤 걸 쓰실까요? (ELDO 브라우저 우선 추천 — 로그인은 대표님, 조회·다운로드는 골드 프레임에서 AI가 안전하게)',
    why: 'ELDO(eldobrowser.com)가 설치돼 있으면 바로 세무 에이전트 공간으로 열고 로그인 화면에서 멈춰요',
    field: 'browser',
    example: 'eldo',
  },
  {
    id: 'period',
    group: '기간',
    ask: '어느 기간부터 마감할까요? (예: 지난달 2026-10, 또는 올해 전체 2026)',
    why: '그 기간에 맞춰 자료 모으기 체크리스트, 메일 검색어, 월 마감표, 절세 전략서를 바로 만들어요',
    field: 'period',
    example: '2026-10',
  },
];

export const PRESETS = {
  'dual-kr': {
    label: '1인 개인사업자 + 1인 법인 동시 대표 (한국)',
    config: {
      ...SAMPLE_CONFIG,
      country: 'KR',
      browser: 'eldo',
      entities: [
        {
          id: 'solo', name: '내 개인사업자', type: '개인일반', about: '1인 크리에이터·컨설팅·스튜디오', fiscalYearEnd: 12,
          cards: [], accounts: [], default: true,
          profile: {...DEFAULT_PROFILE, industryGroup: '다', bizCardsRegistered: null, yellowUmbrella: null, irpPension: null, foreignRevenue: null, intercompanyWith: 'corp'},
        },
        {
          id: 'corp', name: '내 주식회사', type: '법인', about: '1인 소프트웨어·AI 서비스 법인', fiscalYearEnd: 12,
          cards: [], accounts: [],
          profile: {...DEFAULT_PROFILE, singleShareholder: true, yellowUmbrella: null, rdLab: null, foreignRevenue: null, intercompanyWith: 'solo'},
        },
      ],
      dualEntity: {enabled: true, intercompanyBilling: true, directorSalaryAnnual: null, singleShareholder: true, sharedOffice: null},
      sources: [
        {kind: 'bank', entity: 'solo', company: '카카오뱅크'},
        {kind: 'photos', entity: 'solo', company: '영수증·경조사 사진'},
        {kind: 'photos', entity: 'corp', company: '영수증·경조사 사진'},
      ],
      foreignPlatforms: [],
      ownNames: [],
    },
  },
  'solo-kr': {
    label: '1인 개인사업자 (한국)',
    config: {
      ...SAMPLE_CONFIG,
      country: 'KR',
      browser: 'eldo',
      entities: [
        {id: 'solo', name: '내 개인사업자', type: '개인일반', fiscalYearEnd: 12, cards: [], accounts: [], default: true, profile: {...DEFAULT_PROFILE}},
      ],
      dualEntity: {enabled: false, intercompanyBilling: false, directorSalaryAnnual: null, singleShareholder: null, sharedOffice: null},
      sources: [{kind: 'photos', entity: 'solo', company: '영수증·경조사 사진'}],
    },
  },
  'corp-kr': {
    label: '1인 법인 (한국)',
    config: {
      ...SAMPLE_CONFIG,
      country: 'KR',
      browser: 'eldo',
      entities: [
        {id: 'corp', name: '내 주식회사', type: '법인', fiscalYearEnd: 12, cards: [], accounts: [], default: true, profile: {...DEFAULT_PROFILE, singleShareholder: true}},
      ],
      dualEntity: {enabled: false, intercompanyBilling: false, directorSalaryAnnual: null, singleShareholder: true, sharedOffice: null},
      sources: [{kind: 'photos', entity: 'corp', company: '영수증·경조사 사진'}],
    },
  },
  global: {
    label: '해외 사업자 / 글로벌 (US · JP · SG 등)',
    config: {
      ...SAMPLE_CONFIG,
      country: 'US',
      browser: 'eldo',
      entities: [
        {id: 'biz', name: 'My Business LLC', type: '해외법인', fiscalYearEnd: 12, cards: [], accounts: [], default: true, profile: {...DEFAULT_PROFILE, foreignRevenue: true}},
      ],
      dualEntity: {enabled: false, intercompanyBilling: false, directorSalaryAnnual: null, singleShareholder: true, sharedOffice: null},
      sources: [{kind: 'photos', entity: 'biz', company: 'Receipts & Invoices'}],
      foreignPlatforms: ['Stripe'],
    },
  },
};

const last4 = (s) => {
  const d = String(s || '').replace(/\D/g, '');
  return d ? d.slice(-4) : '';
};

// Build a clean, validated accountant.json object from structured interview answers (e.g. passed by an AI coding agent).
export function buildConfigFromAnswers(ans = {}) {
  const country = String(ans.country || 'KR').trim().toUpperCase();
  const browser = String(ans.browser || 'eldo').trim().toLowerCase();
  const rawEnts = Array.isArray(ans.entities) && ans.entities.length ? ans.entities : [{id: 'me', name: ans.name || '내 사업체', type: ans.type || (country === 'KR' ? '개인일반' : '해외법인')}];
  const entities = rawEnts.map((e, i) => ({
    id: String(e.id || (e.type === '법인' ? 'corp' : i === 0 ? 'solo' : `biz${i + 1}`)).replace(/[^\w-]/g, '_'),
    name: String(e.name || `사업체${i + 1}`).trim(),
    type: e.type || (country === 'KR' ? '개인일반' : '해외법인'),
    ...(e.about ? {about: String(e.about).trim()} : {}),
    fiscalYearEnd: Number(e.fiscalYearEnd) || 12,
    ...(e.sincere ? {sincere: true} : {}),
    cards: [...new Set((e.cards || []).map(last4).filter(Boolean))],
    accounts: [...new Set((e.accounts || []).map(last4).filter(Boolean))],
    ...(e.default || i === 0 ? {default: true} : {}),
    profile: {...DEFAULT_PROFILE, ...(e.profile || {})},
  }));
  // Ensure only one default entity
  const firstDef = entities.findIndex((e) => e.default);
  entities.forEach((e, i) => { if (i !== (firstDef < 0 ? 0 : firstDef)) delete e.default; });

  const sources = [];
  for (const s of ans.sources || []) {
    const item = {kind: s.kind, entity: s.entity || entities[0].id};
    if (s.company) item.company = String(s.company).trim();
    if (s.last4) item.last4 = last4(s.last4);
    if (s.hometax !== undefined) item.hometax = !!s.hometax;
    sources.push(item);
    // Sync last4 into the entity's cards/accounts arrays so reconciliation matches automatically
    const ent = entities.find((e) => e.id === item.entity);
    if (ent && item.last4) {
      if (item.kind === 'card' && !ent.cards.includes(item.last4)) ent.cards.push(item.last4);
      if (item.kind === 'bank' && !ent.accounts.includes(item.last4)) ent.accounts.push(item.last4);
    }
  }
  const hasPersonal = entities.some((e) => String(e.type).startsWith('개인'));
  const hasCorp = entities.some((e) => e.type === '법인');
  const dualEnabled = ans.dualEntity?.enabled ?? (hasPersonal && hasCorp);
  const dualEntity = {
    enabled: !!dualEnabled,
    intercompanyBilling: ans.dualEntity?.intercompanyBilling ?? null,
    directorSalaryAnnual: ans.dualEntity?.directorSalaryAnnual ?? null,
    singleShareholder: ans.dualEntity?.singleShareholder ?? (hasCorp ? true : null),
    sharedOffice: ans.dualEntity?.sharedOffice ?? null,
  };
  if (dualEnabled) {
    const pers = entities.find((e) => String(e.type).startsWith('개인'));
    const corp = entities.find((e) => e.type === '법인');
    if (pers && corp) {
      if (!pers.profile.intercompanyWith) pers.profile.intercompanyWith = corp.id;
      if (!corp.profile.intercompanyWith) corp.profile.intercompanyWith = pers.id;
      if (dualEntity.directorSalaryAnnual != null && corp.profile.directorSalary == null) corp.profile.directorSalary = dualEntity.directorSalaryAnnual;
      if (dualEntity.singleShareholder != null && corp.profile.singleShareholder == null) corp.profile.singleShareholder = dualEntity.singleShareholder;
    }
  }
  const foreignPlatforms = [...new Set((ans.foreignPlatforms || []).map((x) => String(x).trim()).filter(Boolean))];
  for (const p of foreignPlatforms) {
    if (!sources.some((s) => s.kind === 'platform' && s.company === p)) {
      sources.push({kind: 'platform', entity: entities[0].id, company: p});
    }
  }
  const ownNames = [...new Set([...(ans.ownNames || []), ...(ans.ownerName ? [ans.ownerName] : []), ...entities.map((e) => e.name)].map((x) => String(x).trim()).filter(Boolean))];
  const cfg = {
    ...SAMPLE_CONFIG,
    country,
    browser,
    entities,
    dualEntity,
    sources,
    foreignPlatforms,
    ownNames,
    matchDays: Number(ans.matchDays) || 3,
    fx: ans.fx || (foreignPlatforms.length ? {USD: 1400} : {}),
    rules: Array.isArray(ans.rules) ? ans.rules : [],
    holidays: Array.isArray(ans.holidays) ? ans.holidays : [],
  };
  const problems = validateConfig(cfg);
  if (problems.length) throw new Error(`setup config invalid: ${problems.join('; ')}`);
  return cfg;
}

// Create workspace + per-entity inbox/mail/photos folders cleanly
export function applySetup(ws, config, {force = false} = {}) {
  const r = initWorkspace(ws, {config, force});
  const createdDirs = [];
  for (const e of config.entities || []) {
    const base = config.entities.length > 1 ? path.join(r.paths.inbox, e.id) : r.paths.inbox;
    for (const sub of [base, path.join(base, 'mail'), path.join(base, 'photos')]) {
      if (!fs.existsSync(sub)) { fs.mkdirSync(sub, {recursive: true}); createdDirs.push(sub); }
    }
  }
  return {...r, createdDirs, config};
}

// Interactive terminal wizard (only used when TTY & user runs `setup <dir>` without --answers/--preset/--ask)
export async function interactiveSetup(ws, {force = false, log = console.log} = {}) {
  const rl = readline.createInterface({input, output});
  const ask = async (q, def = '') => {
    const a = (await rl.question(`  ${q}${def ? ` [${def}]` : ''}: `)).trim();
    return a || def;
  };
  try {
    log('  처음 한 번만 여쭤볼게요. 답은 이 컴퓨터의 accountant.json 에만 저장돼요. (카드·계좌는 끝 4자리만)');
    log('');
    const country = (await ask('어느 나라 사업자예요? (KR / US / JP / SG / OTHER)', 'KR')).toUpperCase();
    const ownerName = await ask('대표님 성함 (내 계좌 이체 · 가지급금 구분용, 선택)', '');
    const mode = await ask('사업체 구성 (1: 개인사업자만 · 2: 1인 법인만 · 3: 개인사업자 + 1인 법인 둘 다)', '3');
    const entities = [];
    if (mode === '1' || mode === '3') {
      const name = await ask('개인사업자 상호', '내 개인사업자');
      const kind = await ask('과세 유형 (일반 / 간이)', '일반');
      const cards = (await ask('개인사업자 카드 끝 4자리 (쉼표로 구분, 예: 5678)', '')).split(',').map(last4).filter(Boolean);
      const accounts = (await ask('개인사업자 통장 끝 4자리 (쉼표로 구분, 예: 1122)', '')).split(',').map(last4).filter(Boolean);
      entities.push({id: 'solo', name, type: kind.includes('간이') ? '개인간이' : '개인일반', cards, accounts, default: true});
    }
    if (mode === '2' || mode === '3') {
      const name = await ask('법인명', '내 주식회사');
      const cards = (await ask('법인카드 끝 4자리 (쉼표로 구분, 예: 9012)', '')).split(',').map(last4).filter(Boolean);
      const accounts = (await ask('법인통장 끝 4자리 (쉼표로 구분, 예: 3344)', '')).split(',').map(last4).filter(Boolean);
      entities.push({id: 'corp', name, type: '법인', cards, accounts, default: entities.length === 0});
    }
    const sources = [];
    const kakao = await ask('카카오뱅크·토스뱅크·케이뱅크 같은 앱 은행을 쓰시나요? (예: 카카오뱅크, 토스뱅크 / 없으면 엔터)', '카카오뱅크');
    for (const b of kakao.split(',').map((s) => s.trim()).filter(Boolean)) sources.push({kind: 'bank', entity: entities[0].id, company: b});
    const pays = await ask('간편결제를 쓰시나요? (예: 토스페이, 네이버페이 / 없으면 엔터)', '토스페이');
    for (const p of pays.split(',').map((s) => s.trim()).filter(Boolean)) sources.push({kind: 'pay', entity: entities[0].id, company: p});
    const fp = await ask('해외 매출 플랫폼이 있나요? (예: YouTube, Stripe, Polar / 없으면 엔터)', '');
    const foreignPlatforms = fp.split(',').map((s) => s.trim()).filter(Boolean);
    let dualEntity = {enabled: mode === '3'};
    if (mode === '3') {
      const ic = await ask('개인사업자 ↔ 법인 간 용역 매출 세금계산서를 발행하거나 검토 중인가요? (y/n)', 'y');
      const sal = await ask('법인 대표 연봉(만원 단위 숫자, 미수령이면 0, 모르면 엔터)', '');
      dualEntity = {enabled: true, intercompanyBilling: /^y/i.test(ic), directorSalaryAnnual: sal !== '' ? Number(sal) * 10000 : null, singleShareholder: true};
    }
    const browser = await ask('로그인에 쓸 브라우저 (eldo / ego / chrome)', 'eldo');
    const cfg = buildConfigFromAnswers({country, ownerName, entities, sources, foreignPlatforms, dualEntity, browser});
    return applySetup(ws, cfg, {force});
  } finally {
    rl.close();
  }
}
