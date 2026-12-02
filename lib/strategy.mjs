// `strategy`: Sourced legal tax-saving strategy & dual-entity (개인사업자 + 1인 법인) consultation brief.
// Built strictly from the founder's own ledger, accountant.json profile, and official rules/<year>.json
// (law.go.kr, nts.go.kr, mofe.go.kr only). Never gives tax advice, never promises tax savings, never encourages
// sham transactions: every structural option is paired with its statutory guardrails and framed as a question
// for the licensed tax accountant (세무사).
import {won} from './parse.mjs';
import {loadRules, rule} from './law.mjs';
import {RELATED_PARTY_DOCS} from './reconcile.mjs';
import {TYPE_KO} from './workspace.mjs';
import {COUNTRIES} from './onboard.mjs';

export const STRATEGY_DISCLAIMER = '이 전략 문서는 세무 상담이나 세금 절감 약속이 아니에요. 내 장부 숫자와 공식 법령(국가법령정보센터·국세청)을 바탕으로, 세무사님과 상의할 합법적 구조와 필수 증빙을 정리한 참고 자료예요. 최종 판단과 신고는 반드시 세무사님과 함께 결정하세요.';

const man = (n) => (Math.abs(n) >= 1e8 ? `${+(n / 1e8).toFixed(2)}억원` : Math.abs(n) >= 1e4 ? `${Math.round(n / 1e4).toLocaleString('en-US')}만원` : `${won(n)}원`);

const INCOME_TAX_BRACKETS_2026 = [
  {range: '1,400만원 이하', rate: '6%'},
  {range: '1,400만원 초과 ~ 5,000만원 이하', rate: '15%'},
  {range: '5,000만원 초과 ~ 8,800만원 이하', rate: '24%'},
  {range: '8,800만원 초과 ~ 1억5천만원 이하', rate: '35%'},
  {range: '1억5천만원 초과 ~ 3억원 이하', rate: '38%'},
  {range: '3억원 초과 ~ 5억원 이하', rate: '40%'},
  {range: '5억원 초과 ~ 10억원 이하', rate: '42%'},
  {range: '10억원 초과', rate: '45%'},
];

const CORP_TAX_BRACKETS_2026 = [
  {range: '2억원 이하', rate: '10% (단, 소규모 성실신고확인 법인은 20%)'},
  {range: '2억원 초과 ~ 200억원 이하', rate: '20%'},
  {range: '200억원 초과 ~ 3,000억원 이하', rate: '22%'},
  {range: '3,000억원 초과', rate: '25%'},
];

export function buildStrategy({view, all = [], ents, summary, intercompany, cfg, period, ws}) {
  const year = +String(period).slice(0, 4) || new Date().getFullYear();
  const rules = loadRules(year, {ws});
  const R = (id) => rule(rules, id);
  const src = (...ids) => {
    const seen = new Set();
    const out = [];
    for (const id of ids) for (const s of R(id)?.sources || []) {
      if (!seen.has(s.url)) { seen.add(s.url); out.push(s); }
    }
    return out;
  };

  const country = String(cfg.country || 'KR').toUpperCase();
  const isKR = country === 'KR' && ents.some((e) => !String(e.type).startsWith('해외'));
  const personalEnts = ents.filter((e) => String(e.type).startsWith('개인'));
  const corpEnts = ents.filter((e) => e.type === '법인');
  const isDual = (personalEnts.length > 0 && corpEnts.length > 0) || !!cfg.dualEntity?.enabled;
  const mode = !isKR ? 'global' : isDual ? 'dual' : corpEnts.length ? 'corp-only' : 'solo-only';

  // Per-entity snapshot (current period + observed ledger months count)
  const snapshots = ents.map((e) => {
    const s = summary.find((x) => x.entity === e.id) || {card: 0, bank: 0, income: 0, salesInvoices: 0, vatPurchase: 0, vatSales: 0};
    const allMine = all.filter((r) => r.entity === e.id && !r.excluded && r.date);
    const months = new Set(allMine.map((r) => r.date.slice(0, 7))).size;
    const periodSpend = (s.card || 0) + (s.bank || 0);
    const missed = view.filter((x) => x.entity === e.id && x.direction === 'out' && ['card', 'bank'].includes(x.kind) && x.flags.some((f) => ['NO_EVIDENCE', 'FOREIGN_NO_INVOICE'].includes(f.code)));
    return {
      id: e.id, name: e.name, type: e.type, typeKo: TYPE_KO[e.type] || e.type,
      periodSpend, periodIncome: s.income || 0, salesInvoices: s.salesInvoices || 0,
      vatPurchase: s.vatPurchase || 0, vatSales: s.vatSales || 0,
      missedCount: missed.length, missedSum: missed.reduce((n, x) => n + x.amount, 0),
      monthsInLedger: months,
      profile: e.profile || {},
    };
  });

  const ic = intercompany || {invoices: [], transfersWithoutInvoice: [], directorDraws: [], foreignIncome: [], docsChecklist: RELATED_PARTY_DOCS};
  const entityMixRows = view.filter((x) => x.flags.some((f) => f.code === 'ENTITY_MIX'));
  const totalMissedSum = snapshots.reduce((n, s) => n + s.missedSum, 0);
  const totalMissedCount = snapshots.reduce((n, s) => n + s.missedCount, 0);

  // Dual-entity specific playbook (개인사업자 + 1인 법인 동시 대표)
  let dualPlaybook = null;
  if (isKR && isDual) {
    const sal = cfg.dualEntity?.directorSalaryAnnual ?? corpEnts[0]?.profile?.directorSalary ?? null;
    const singleSh = cfg.dualEntity?.singleShareholder ?? corpEnts[0]?.profile?.singleShareholder ?? null;
    const matchedInvoices = ic.invoices.filter((x) => x.status === 'matched');
    const brokenInvoices = ic.invoices.filter((x) => x.status !== 'matched');
    dualPlaybook = {
      title: '개인사업자 + 1인 법인 동시 대표 전략 점검',
      personalNames: personalEnts.map((e) => e.name),
      corpNames: corpEnts.map((e) => e.name),
      directorSalaryAnnual: sal,
      singleShareholder: singleSh,
      taxRateComparison: {
        incomeBrackets: INCOME_TAX_BRACKETS_2026,
        corpBrackets: CORP_TAX_BRACKETS_2026,
        sources: src('income-rates', 'corp-rates'),
        note: '법인세는 2억원 이하 10%(소규모 성실신고확인 법인은 20% 예외), 종합소득세는 과세표준 5,000만원 초과부터 24%, 8,800만원 초과부터 35% 구간이에요. 다만 법인 이익을 개인이 꺼낼 때 급여(근로소득세+4대보험) 또는 배당(배당소득세)이 추가로 발생하므로 법인+개인 합산 실효세율과 4대보험을 세무사님과 같이 비교해야 해요.',
      },
      incomeMixChannels: [
        {
          channel: '1. 법인 대표 급여 (근로소득)',
          structure: '법인 비용(손금)으로 인정돼 법인세 과표를 줄이고, 대표는 직장가입자 4대보험과 근로소득공제 적용. 정관·주주총회 임원 보수 한도 결의 필수.',
          current: sal != null ? `설정된 연봉: ${man(sal)}` : '설정값 없음 (대표 급여 수령 여부와 금액을 확인해 주세요)',
          watch: '법인 대표가 노란우산공제 소득공제를 받으려면 총급여 8,000만원 이하 요건도 같이 확인해요.',
          question: '올해 법인 예상 이익과 개인사업자 소득을 합쳐 봤을 때, 법인 대표 월 급여를 어느 구간으로 정하는 것이 세금과 4대보험 합계 측면에서 적절한지 봐 주세요.',
          sources: src('corp-rates', 'income-rates', 'yellow-umbrella'),
        },
        {
          channel: '2. 개인사업자 사업소득 + 건강보험 보수외 소득 2,000만원 기준',
          structure: '법인 대표(직장가입자)가 개인사업자 소득·배당 등 보수외 소득이 연 2,000만원을 넘으면 초과분에 대해 소득월액 건강보험료가 추가로 부과돼요.',
          current: personalEnts.map((e) => `${e.name} (${e.profile?.lastYearRevenue != null ? `작년 매출 ${man(e.profile.lastYearRevenue)}` : '작년 매출 미입력'})`).join(', '),
          watch: '개인사업자에서 발생한 수익과 법인에서 발생한 수익의 귀속(계약 주체, 플랫폼 명의, 세금계산서 발행 주체)을 명확히 구분해야 해요.',
          question: '법인 대표 직장가입자 상태에서 개인사업자 소득과 배당의 합계가 연 2,000만원을 넘는지, 보수외 건강보험료와 종합소득세 누진세율을 함께 계산해 주세요.',
          sources: src('health-insurance-extra', 'income-rates'),
        },
        {
          channel: '3. 법인 배당 (금융소득 연 2,000만원 기준) · 사내 유보 · 퇴직급여 정관',
          structure: '이자·배당소득 합계 연 2,000만원 이하는 분리과세(원천징수), 초과는 종합소득 합산(배당세액공제 확인). 장기적으로는 정관상 임원 퇴직급여 규정을 정비해 퇴직소득으로 분산하는 구조를 세무사님과 검토해요.',
          current: singleSh === true ? '1인 단독주주(지배주주) 법인 — 직무발명보상금 비과세는 지배주주 제외 요건 주의' : '주주 구성 확인 필요',
          watch: '배당은 상법상 배당가능이익 범위 안에서 주주총회 결의와 배당소득 원천징수 신고가 필요해요.',
          question: '이익잉여금을 법인에 유보할지, 연 2,000만원 범위의 배당이나 정관상 임원 퇴직급여 규정을 미리 정비하는 게 좋을지 봐 주세요.',
          sources: src('dividend-tax', 'officer-severance', 'invention-reward'),
        },
      ],
      intercompanySection: {
        summary: {
          matchedCount: matchedInvoices.length,
          unmatchedCount: brokenInvoices.length,
          uninvoicedTransfers: ic.transfersWithoutInvoice.length,
          directorDrawsCount: ic.directorDraws.length,
          entityMixCount: entityMixRows.length,
        },
        invoices: ic.invoices,
        transfersWithoutInvoice: ic.transfersWithoutInvoice,
        directorDraws: ic.directorDraws,
        docsChecklist: ic.docsChecklist,
        legalBoundary: {
          allowed: '개인사업자와 법인이 실제로 구분된 용역(예: 영상 제작, 디자인, 소프트웨어 개발, 강의·마케팅 대행, 장비 임대 등)을 수행하고, 시가(제3자 거래가)로 계약·세금계산서 발행·산출물 검수·실제 계좌이체가 일치하는 정상 거래',
          forbidden: '실제 용역 수행이나 산출물 없이 세율 차익만 노리고 세금계산서를 발행하거나, 시가와 현저히 다른 금액을 책정하거나, 이체 후 다시 되돌려 보내는 거래 (부가가치세법 제39조 매입세액 불공제, 부당행위계산부인, 가산세 및 조세범처벌법 리스크)',
        },
        sources: src('related-party', 'self-dealing', 'provisional-payment'),
        question: '개인사업자와 법인 간 용역 매출·매입 세금계산서 거래(또는 자금 이체)에 대해 ① 시가 적정성(법인세법 제52조) ② 상법 제398조 자기거래 승인 의사록 ③ 계약서·산출물 ④ 가수금/가지급금 정산 방식을 검토해 주세요.',
      },
    };
  }

  // Prioritized legal tax-saving opportunities matrix
  const opportunities = [];
  const addOpp = (priority, area, title, why, action, question, ruleIds) => {
    opportunities.push({priority, area, title, why, action, question, sources: src(...ruleIds)});
  };

  if (totalMissedCount > 0) {
    addOpp('high', '증빙 복구', `증빙 없는 지출 ${totalMissedCount}건 (${won(totalMissedSum)}원) 확보`,
      '적격증빙(세금계산서·카드전표·현금영수증·해외 인보이스)이 없으면 비용 인정이 안 되거나 3만원 초과 건에 2% 가산세가 붙을 수 있어요.',
      '해외 서비스 Billing 페이지 인보이스 PDF 저장, 계좌이체 상대방에게 세금계산서·현금영수증 요청, 인건비·강사료는 원천징수 신고 확인',
      '증빙을 확보한 항목은 경비 처리가 되는지, 끝내 못 구한 항목은 어떻게 처리하는지 봐 주세요.',
      ['proof-30k']);
  }

  if (isKR && isDual) {
    addOpp('high', '개인+법인 구조', '법인 급여 · 개인사업소득 · 배당 조합 및 건보료 보수외 소득(2,000만원) 설계',
      '1인 대표가 개인사업자와 법인을 함께 운영할 때 세율 구간(법인 10% vs 종소세 6~45%)과 직장가입자 보수외 건보료(연 2,000만원 기준)를 합산해 설계하지 않으면 세금+4대보험 부담이 크게 달라질 수 있어요.',
      '올해 예상 순이익 기준으로 법인 대표 급여·개인사업 귀속 매출·배당 한도를 세무사님과 연초·연말에 시뮬레이션',
      '올해 예상 이익 기준 급여·개인사업소득·배당의 적정 비율과 건보료 영향을 비교해 주세요.',
      ['corp-rates', 'income-rates', 'health-insurance-extra', 'dividend-tax']);

    const icIssues = ic.invoices.filter((x) => x.status !== 'matched').length + ic.transfersWithoutInvoice.length + ic.directorDraws.filter((x) => x.flagged).length;
    addOpp(icIssues > 0 ? 'high' : 'medium', '특수관계인·가지급금',
      icIssues > 0 ? `사업체 간 거래 · 대표 인출 점검 항목 ${icIssues}건` : '개인↔법인 세금계산서 거래 5대 구비서류 및 가지급금 예방',
      '개인사업자↔법인 매출 세금계산서는 계약서·시가 근거·자기거래 승인·산출물·실제 이체 5가지가 갖춰져야 부당행위계산부인이나 가공거래 지적을 피할 수 있어요. 법인→대표 무증빙 인출은 가지급금 인정이자 위험이 있어요.',
      '매월 개인↔법인 거래는 5대 서류 폴더에 보관하고, 무증빙 이체는 가수금/상환/급여 구분 메모 남기기',
      '이번 기간 사업체 간 이체·세금계산서와 대표 개인 인출 항목의 장부 계정과 필요 서류를 확인해 주세요.',
      ['related-party', 'self-dealing', 'provisional-payment']);
  }

  if (isKR) {
    // Foreign zero-rate VAT (YouTube, Stripe, Polar, PayPal, etc.)
    const hasForeignRev = ic.foreignIncome.length > 0 || (cfg.foreignPlatforms || []).length > 0 || ents.some((e) => e.profile?.foreignRevenue);
    if (hasForeignRev) {
      addOpp('high', '해외 매출 영세율',
        `해외 플랫폼 매출 영세율(0%) & 외화입금증명서 체크${ic.foreignIncome.length ? ` (${ic.foreignIncome.length}건 감지)` : ''}`,
        '유튜브 애드센스, Stripe, Polar, Paddle, App Store 등 국외 제공 용역·외화획득 매출은 부가가치세 영세율 대상일 수 있고, 영세율 첨부서류가 빠지면 가산세가 생길 수 있어요.',
        `플랫폼(${(cfg.foreignPlatforms || []).join(', ') || '해외 정산'}) 정산 내역서 + 은행 외화입금증명서를 매달 inbox에 함께 보관`,
        '감지된 해외 플랫폼 입금이 부가가치세 영세율 대상인지, 제출할 영세율 첨부서류가 빠짐없는지 봐 주세요.',
        ['foreign-zero-vat']);
    }

    // R&D tax credit (very relevant for AI / SaaS / dev solo founders!)
    const devHint = ents.some((e) => e.profile?.rdLab || /소프트웨어|AI|개발|SaaS|앱|플랫폼|테크/i.test(`${e.name} ${e.about || ''}`));
    if (devHint) {
      addOpp('medium', '세액공제', '연구·인력개발비 세액공제 (연구개발전담부서 인정 검토)',
        '소프트웨어·AI·신기술 개발 기업이 연구개발전담부서(1인 기업도 요건 충족 시 검토 가능 여부 확인)나 기업부설연구소를 인정받으면 중소기업 당기분 25% 또는 증가분 50% R&D 세액공제 검토 대상이에요.',
        '연구개발전담부서 인정 요건(전담요원·독립공간·연구노트 등)과 기존 감면(창업감면) 중복 가능 여부 확인',
        '우리 사업체 업종과 개발 구조로 연구개발전담부서 인정 및 연구·인력개발비 세액공제를 적용할 수 있는지 봐 주세요.',
        ['rd-tax-credit']);
    }

    // Startup vs SME special reduction choice
    addOpp('medium', '세액감면', '창업중소기업 세액감면 vs 중소기업 특별세액감면 선택 비교',
      '두 감면은 중복 적용이 안 돼요(조특법 제127조). 창업감면이 안 되거나 기간(5년)이 끝난 사업체는 중소기업 특별세액감면(5~30%) 대상인지 꼭 확인해야 해요.',
      '각 사업체별 창업일, 업종코드, 사업장 소재지(과밀억제권역 여부), 대표 청년 여부를 세무사님과 대조',
      '사업체별로 창업중소기업 세액감면과 중소기업 특별세액감면 중 어느 쪽이 적용 가능한지 봐 주세요.',
      ['startup-exemption', 'sme-special-reduction']);

    // Pension + IRP + Yellow Umbrella
    const noIrp = ents.some((e) => e.profile?.irpPension !== true);
    const noYu = ents.some((e) => e.profile?.yellowUmbrella === false || e.profile?.yellowUmbrella == null);
    if (noIrp || noYu) {
      addOpp('medium', '소득·세액공제', '연금저축·IRP(연 900만원 한도) & 노란우산공제(최대 600만원) 한도 점검',
        '개인사업자 소득과 법인 대표 근로소득에 직접 적용되는 대표적 합법 공제 제도예요. 연말 전에 납입해야 그해 귀속 공제 대상이 돼요.',
        '올해 납입액 확인: 연금저축(600만)+IRP(합산 900만), 노란우산공제(사업소득 구간별 200~600만 / 법인 대표는 총급여 8천만원 이하)',
        '제 올해 예상 소득 구간에서 노란우산공제와 연금저축·IRP 납입 한도를 어떻게 채우는 게 맞는지 봐 주세요.',
        ['pension-irp', 'yellow-umbrella']);
    }

    // Bookkeeping credit & sincere filing check for 개인사업자
    if (personalEnts.length) {
      addOpp('check', '장부·신고', '간편장부→복식부기 기장세액공제(최대 100만원) & 성실신고 경보',
        '간편장부대상자가 복식부기로 기장하면 산출세액의 20%(연 100만원 한도) 기장세액공제 대상이에요. 반대로 업종별 기준을 넘으면 복식부기·사업용계좌 신고·성실신고확인(6월 30일) 의무가 생겨요.',
        '개인사업자 작년·올해 누적 매출을 업종군(가/나/다) 기준과 대조',
        '올해 개인사업자 장부 의무(간편 vs 복식)와 기장세액공제·사업용계좌 신고 대상 여부를 봐 주세요.',
        ['simple-books', 'bookkeeping-credit', 'sincere-threshold', 'biz-account']);
    }

    // Corporate specific: officer severance, vehicle, employment, entertainment
    if (corpEnts.length) {
      addOpp('check', '법인 정비', '법인 정관 점검 (임원 보수·퇴직급여 규정) & 업무용승용차 전용보험',
        '1인 법인은 정관에 임원 보수·상여·퇴직급여 지급 규정이 없으면 손금 불산입 위험이 있고, 업무용승용차는 임직원 전용 자동차보험 미가입 시 차량 비용 전액이 손금 불산입될 수 있어요.',
        '법인 등기부등본·정관 사본, 임원 보수 주주총회 의사록, 차량 임직원 전용 보험증권 확인',
        '법인 정관의 임원 보수·퇴직급여 규정과 업무용승용차 보험·운행기록부 요건이 갖춰져 있는지 봐 주세요.',
        ['officer-severance', 'business-vehicle', 'entertainment-proof', 'employment-credit']);
    }
  } else {
    // Non-KR / global mode
    const cInfo = COUNTRIES[country] || COUNTRIES.OTHER;
    addOpp('high', 'Global Bookkeeping', `${cInfo.name} 세무·회계 정리 및 현지 회계사(CPA) 확인`,
      cInfo.note,
      '영수증·인보이스·카드/은행 CSV를 사업체별로 정리하고, 해외 결제·플랫폼 정산서(W-8BEN/W-8BEN-E, 원천징수 영수증 포함)를 함께 보관하세요.',
      'Please review categorized expenses, missing receipts, cross-border withholding, and deductible items under local tax rules.',
      []);
  }

  // Consolidated numbered questions ready to hand to the 세무사
  const accountantQuestions = [];
  if (dualPlaybook) {
    for (const ch of dualPlaybook.incomeMixChannels) accountantQuestions.push({topic: ch.channel, question: ch.question, sources: ch.sources});
    accountantQuestions.push({topic: '개인사업자 ↔ 법인 특수관계인 거래·자금 이동', question: dualPlaybook.intercompanySection.question, sources: dualPlaybook.intercompanySection.sources});
  }
  for (const op of opportunities) {
    if (!accountantQuestions.some((q) => q.question === op.question)) {
      accountantQuestions.push({topic: op.title, question: op.question, sources: op.sources});
    }
  }

  return {
    period, year, country, countryName: (COUNTRIES[country] || COUNTRIES.OTHER).name,
    isKR, mode, isDual,
    rules: {file: rules.file, checked: rules.checked},
    snapshots,
    intercompany: ic,
    dualPlaybook,
    opportunities,
    accountantQuestions,
    disclaimer: STRATEGY_DISCLAIMER,
  };
}

export function strategyMarkdown(st) {
  const L = [
    `# 절세 전략 및 세무사 질문서 (${st.period})`,
    '',
    st.disclaimer,
    '',
    `- 국가 / 구조: ${st.countryName} (${st.country}) · ${st.isDual ? '개인사업자 + 1인 법인 동시 대표' : st.mode === 'corp-only' ? '법인' : st.mode === 'solo-only' ? '개인사업자' : '글로벌'}`,
    `- 적용 세법 파일: ${st.rules.file} (공식 페이지 확인 ${st.rules.checked})`,
    '',
    '## 1. 사업체별 이번 기간 숫자 요약',
    '',
    '| 사업체 | 유형 | 카드+계좌 지출 | 계좌 입금 | 매출 세금계산서 | 증빙 없는 지출 |',
    '|---|---|---:|---:|---:|---:|',
    ...st.snapshots.map((s) => `| ${s.name} | ${s.typeKo} | ${won(s.periodSpend)}원 | ${won(s.periodIncome)}원 | ${won(s.salesInvoices)}원 | ${s.missedCount}건 (${won(s.missedSum)}원) |`),
    '',
  ];

  if (st.dualPlaybook) {
    const dp = st.dualPlaybook;
    L.push('## 2. 개인사업자 + 1인 법인 동시 대표 핵심 전략', '');
    L.push('### 2-1. 2026년 공식 세율 구간 비교 (참고용)', '');
    L.push('- **법인세율 (법인세법 제55조)**: ' + dp.taxRateComparison.corpBrackets.map((b) => `${b.range} ${b.rate}`).join(' · '));
    L.push('- **종합소득세율 (소득세법 제55조)**: ' + dp.taxRateComparison.incomeBrackets.map((b) => `${b.range} ${b.rate}`).join(' · '));
    L.push(`- 참고: ${dp.taxRateComparison.note}`);
    L.push(`- 근거: ${dp.taxRateComparison.sources.map((s) => `[${s.name}](${s.url})`).join(' · ')}`, '');

    L.push('### 2-2. 3대 소득 채널 조합 (대표 급여 · 개인사업소득 · 배당)', '');
    for (const ch of dp.incomeMixChannels) {
      L.push(`#### ${ch.channel}`, '', `- 구조: ${ch.structure}`, `- 현재 설정: ${ch.current}`, `- 주의점: ${ch.watch}`, `- 세무사님께: ${ch.question}`, `- 근거: ${ch.sources.map((s) => `[${s.name}](${s.url})`).join(' · ')}`, '');
    }

    const ic = dp.intercompanySection;
    L.push('### 2-3. 개인사업자 ↔ 법인 매출 세금계산서(특수관계인 거래) & 자금 이동 점검', '');
    L.push(`- **합법 거래 범위**: ${ic.legalBoundary.allowed}`);
    L.push(`- **절대 피해야 할 위험**: ${ic.legalBoundary.forbidden}`, '');
    L.push('#### 특수관계인 거래 5대 필수 구비서류 체크리스트', '');
    ic.docsChecklist.forEach((d, i) => L.push(`${i + 1}. **${d.title}** — ${d.detail}`));
    L.push('');

    if (ic.invoices.length) {
      L.push('#### 장부에서 감지된 사업체 간 세금계산서', '');
      for (const inv of ic.invoices) {
        const badge = inv.status === 'matched' ? '[일치 · 서류확인]' : '[불일치 · 점검필요]';
        L.push(`- ${badge} ${inv.date} ${inv.fromName} → ${inv.toName} ${won(inv.amount)}원 — ${inv.note}`);
      }
      L.push('');
    }
    if (ic.transfersWithoutInvoice.length) {
      L.push('#### 세금계산서 없는 사업체 간 계좌이체 (가수금 · 가지급금 · 미발행 확인)', '');
      for (const tr of ic.transfersWithoutInvoice) {
        L.push(`- [${tr.flow}] ${tr.date} ${tr.fromName} → ${tr.toName} ${won(tr.amount)}원 (${tr.desc}): ${tr.question}`);
      }
      L.push('');
    }
    if (ic.directorDraws.length) {
      L.push('#### 법인 통장 → 대표 개인 명의 이체 (가지급금 리스크 점검)', '');
      for (const dr of ic.directorDraws) {
        L.push(`- ${dr.flagged ? '[가지급금 확인]' : '[메모 있음]'} ${dr.date} ${dr.entityName} → ${dr.desc} ${won(dr.amount)}원: ${dr.question}`);
      }
      L.push('');
    }
  }

  L.push(`## ${st.dualPlaybook ? '3' : '2'}. 우선순위별 합법 절세·증빙 점검 항목`, '');
  const pLabel = {high: '우선 확인', medium: '함께 검토', check: '정기 점검'};
  for (const op of st.opportunities) {
    L.push(`### [${pLabel[op.priority] || op.priority}] ${op.area} · ${op.title}`, '');
    L.push(`- 이유: ${op.why}`);
    L.push(`- 준비할 것: ${op.action}`);
    L.push(`- 세무사님께: ${op.question}`);
    if (op.sources.length) L.push(`- 근거: ${op.sources.map((s) => `[${s.name}](${s.url})`).join(' · ')}`);
    L.push('');
  }

  if (st.intercompany.foreignIncome.length) {
    L.push(`## ${st.dualPlaybook ? '4' : '3'}. 감지된 해외 플랫폼 입금 (영세율 · 외화입금증명서 확인)`, '');
    for (const fi of st.intercompany.foreignIncome) {
      L.push(`- ${fi.date} ${fi.entityName} · ${fi.desc} ${fi.currency === 'KRW' ? won(fi.amount) + '원' : fi.currency + ' ' + fi.amount}`);
    }
    L.push('');
  }

  L.push('## 세무사님께 드릴 질문 목록 (복사해서 전달)', '');
  st.accountantQuestions.forEach((q, i) => {
    const refs = q.sources.length ? ` (근거: ${q.sources.map((s) => s.name).join(', ')})` : '';
    L.push(`${i + 1}. **[${q.topic}]** ${q.question}${refs}`);
  });
  L.push('', '---', '', st.disclaimer, '');
  return L.join('\n');
}
