// 증빙 없는 돈 찾기 + 세무사님께 물어볼 질문.
// (a) Money that went out but may not count as an expense because no proof was found (sum + list, per business).
// (b) Official programs checked against the person's own numbers (accountant.json "profile"), each written as a
//     question for the tax accountant with the official source. It never says how much tax goes down; the 세무사 decides.
import {won} from './parse.mjs';
import {loadRules, rule, changesFor} from './law.mjs';

export const MISSED_CODES = ['NO_EVIDENCE', 'FOREIGN_NO_INVOICE'];
export const SAVINGS_DISCLAIMER = '세금이 얼마 줄어든다는 말은 안 해요. 내 숫자로 볼 만한 제도를 세무사님께 여쭤볼 질문으로 바꿔 둔 거예요. 해당되는지, 얼마인지는 세무사님이 정해요.';
const man = (n) => (n >= 1e8 ? `${+(n / 1e8).toFixed(2)}억원` : n >= 1e4 ? `${Math.round(n / 1e4).toLocaleString('en-US')}만원` : `${won(n)}원`);
const REGION_KO = {'과밀억제권역': '수도권 과밀억제권역', '수도권': '수도권 (과밀억제권역 밖)', '수도권 밖': '수도권 밖', '인구감소지역': '수도권 인구감소지역'};

// (a) per business: payments that need a paper before they can go in the books
export function missedMoney(view, ents) {
  const rows = view.filter((x) => x.direction === 'out' && ['card', 'bank'].includes(x.kind) && x.flags.some((f) => MISSED_CODES.includes(f.code)));
  return ents.map((e) => {
    const mine = rows.filter((x) => x.entity === e.id).map((x) => ({date: x.date, desc: x.desc, amount: x.amount, fx: x.fxAmount ? `${x.fxCurrency} ${Number(x.fxAmount).toFixed(2)}` : '', why: x.flags.some((f) => f.code === 'FOREIGN_NO_INVOICE') ? '해외 결제 인보이스가 없어요' : '증빙을 못 찾았어요', over30k: x.amount > 30000}));
    return {entity: e.id, entityName: e.name, count: mine.length, sum: mine.reduce((n, x) => n + x.amount, 0), rows: mine};
  });
}

// (b) programs, per business, from the profile the person filled in. status: ask | info | unlikely
export function programs({ents, summary, flagCount, period, rules, missed}) {
  const out = [];
  const R = (id) => rule(rules, id);
  const src = (id) => (R(id)?.sources || []);
  const year = +String(period).slice(0, 4);
  for (const e of ents) {
    const pf = e.profile || {};
    const personal = String(e.type).startsWith('개인');
    const s = summary.find((x) => x.entity === e.id) || {};
    // 개인사업자 gets 소득세법 sources, a 법인 gets 법인세법 (국세청 pages and other laws stay)
    const fits = (x) => (personal ? !/^법인세법/.test(x.name) : !/^소득세법/.test(x.name));
    const add = (id, status, title, facts, question, ruleId = id) => out.push({id, entity: e.id, entityName: e.name, status, title, facts: facts.filter(Boolean), rule: R(ruleId)?.value || '', law: R(ruleId)?.law || '', question, sources: src(ruleId).filter(fits)});
    const m = missed.find((x) => x.entity === e.id);

    if (m && m.count) {
      const over = m.rows.filter((x) => x.over30k).length;
      add('proof', 'ask', '증빙을 못 찾은 지출', [`이번 달 ${m.count}건, ${won(m.sum)}원`, over ? `그중 3만원 넘는 것 ${over}건` : ''],
        '증빙을 찾아오면 이 지출들을 장부에 넣을 수 있는지, 끝내 못 찾으면 어떻게 되는지 봐 주세요.', 'proof-30k');
    }
    if (personal) {
      // 사업용 카드 등록
      const unreg = flagCount.UNREGISTERED_CARD || 0, diffs = (s.diffs || []).length;
      if (unreg || diffs || pf.bizCardsRegistered === false) add('biz-card', 'ask', '사업용 신용카드 홈택스 등록', [unreg ? `설정에 없는 카드로 낸 결제 ${unreg}건` : '', diffs ? `카드사 합계와 홈택스 카드자료가 ${won(Math.abs(s.diffs[0].diff))}원 달라요` : '', pf.bizCardsRegistered === false ? '등록 안 함 (설정값)' : ''],
        '사업에 쓰는 카드가 홈택스에 다 등록돼 있는지, 등록 안 된 카드 내역은 어떻게 넣는지 봐 주세요.');
      // 간편장부 vs 복식부기, 기장세액공제
      const g = pf.industryGroup, rev = pf.lastYearRevenue, th = R('simple-books')?.thresholds?.[g];
      if (g && rev != null && th) {
        const simple = rev < th;
        add('simple-books', simple ? 'ask' : 'info', '간편장부 vs 복식부기', [`작년 수입금액 ${man(rev)} (설정값)`, `${g}군 기준 ${man(th)}`, simple ? '기준보다 적어요' : '기준 이상이에요'],
          simple ? '저는 간편장부대상자인지, 그래도 복식부기로 쓰는 게 나은지 봐 주세요.' : '저는 복식부기의무자인지, 사업용 계좌 신고가 됐는지 봐 주세요.');
        if (simple) add('bookkeeping-credit', 'ask', '기장세액공제', [pf.books ? `지금 장부: ${pf.books} (설정값)` : '지금 장부 방식: 설정에 없음'],
          '복식부기로 신고하면 기장세액공제를 받을 수 있는지, 그러려면 무엇을 준비해야 하는지 봐 주세요.');
        const sth = R('sincere-threshold')?.thresholds?.[g];
        if (sth && rev >= sth * 0.8) add('sincere', 'info', '성실신고확인 대상', [`작년 수입금액 ${man(rev)}`, `${g}군 기준 ${man(sth)}`], '올해 수입금액이면 성실신고확인 대상이 되는지 봐 주세요.', 'sincere-threshold');
      } else add('simple-books', 'info', '간편장부 vs 복식부기', ['업종 그룹(가·나·다)과 작년 수입금액이 설정에 없어요'], '저는 간편장부대상자인지, 복식부기의무자인지 봐 주세요.');
      // 노란우산공제
      if (pf.yellowUmbrella === false) add('yellow-umbrella', 'ask', '노란우산공제 소득공제', ['가입 안 함 (설정값)'], '노란우산공제에 들면 소득공제를 받을 수 있는지, 제 사업소득금액이면 한도가 어느 구간인지 봐 주세요.');
      else if (pf.yellowUmbrella == null) add('yellow-umbrella', 'info', '노란우산공제 소득공제', ['가입 여부가 설정에 없어요'], '노란우산공제 소득공제를 받을 수 있는지 봐 주세요.');
      // 카드·현금영수증 매출 세액공제
      if (pf.cardSales) {
        const ch = changesFor(rules, [e.type]).find((c) => c.id === 'card-sales-credit-2027');
        add('card-sales-credit', 'ask', '신용카드 등 발행세액공제', ['카드·현금영수증 매출 있음 (설정값)', ch ? `${ch.effective.slice(0, 4)}년부터 ${ch.after} (지금 ${ch.before})` : ''], '카드·현금영수증 매출로 발행세액공제를 받고 있는지, 2027년에 바뀌는 비율이 저한테 어떻게 적용되는지 봐 주세요.');
      }
    } else {
      // 법인 대표의 노란우산공제 (총급여 8천만원 이하일 때)
      if (pf.yellowUmbrella === false) add('yellow-umbrella', 'info', '대표 노란우산공제', ['대표 가입 안 함 (설정값)', '법인 대표는 총급여 8천만원 이하일 때'], '대표인 제가 노란우산공제 소득공제를 받을 수 있는지 봐 주세요.');
      add('corp-rates', 'info', '올해 법인세율', ['2026년 1월 1일 이후 시작한 사업연도부터'], '올해 사업연도에 바뀐 세율로 중간예납, 신고 준비를 하면 되는지 봐 주세요.');
    }
    // 창업중소기업 세액감면 (both)
    if (pf.startedOn) {
      const sy = +pf.startedOn.slice(0, 4), within = year - sy <= 5 && pf.startedOn <= '2027-12-31';
      const region = pf.region, youth = pf.youthFounder;
      let line = '', status = 'ask';
      if (sy <= 2025) {
        if (region && region !== '과밀억제권역') line = youth ? '2025년 이전 창업 · 과밀억제권역 밖 · 청년: 법 조문 표 100%' : '2025년 이전 창업 · 과밀억제권역 밖: 법 조문 표 50%';
        else if (region === '과밀억제권역') { line = youth ? '2025년 이전 창업 · 과밀억제권역 · 청년: 법 조문 표 50%' : '2025년 이전 창업 · 과밀억제권역 · 청년 아님: 법 조문 표에 없어요'; if (!youth) status = 'unlikely'; }
      } else {
        line = '2026년 이후 창업: 청년 여부와 지역(과밀억제권역, 수도권, 수도권 밖, 인구감소지역)에 따라 100 · 75 · 50 · 25%';
      }
      if (!within) status = 'unlikely';
      add('startup', region ? status : 'info', '창업중소기업 세액감면', [`창업 ${pf.startedOn.slice(0, 7)} (설정값)`, region ? `지역: ${REGION_KO[region] || region}` : '지역이 설정에 없어요', youth == null ? '' : youth ? '청년 창업 (설정값)' : '청년 창업 아님 (설정값)', line, '업종 요건도 있어요'],
        status === 'unlikely' ? '제 경우는 창업중소기업 세액감면이 안 되는 게 맞는지, 다른 감면(중소기업 특별세액감면 등)은 없는지 봐 주세요.' : '창업중소기업 세액감면 대상인지, 업종 요건이 맞는지, 몇 년 차까지인지 봐 주세요.', 'startup-exemption');
    } else add('startup', 'info', '창업중소기업 세액감면', ['창업일, 지역, 청년 여부가 설정에 없어요'], '창업중소기업 세액감면 대상인지 봐 주세요.', 'startup-exemption');

    // Optional advanced profile checks (shown whenever the founder filled them in during `setup`)
    if (pf.irpPension === false) {
      add('pension-irp', 'ask', '연금저축·IRP 세액공제', ['연금저축·IRP 미가입 (설정값)'], '연금저축(600만원)·IRP 합산 연 900만원 한도 세액공제를 활용하는 게 유리한지 봐 주세요.');
    }
    if (pf.rdLab === true) {
      add('rd-tax-credit', 'ask', '연구·인력개발비 세액공제', ['연구전담부서·R&D 활동 있음 (설정값)'], '개발 인건비·외주·클라우드 비용 중 연구·인력개발비 세액공제 대상이 되는 항목이 있는지 봐 주세요.');
    }
    if (pf.employees > 0) {
      add('employment-credit', 'ask', '통합고용세액공제', [`고용 인원 ${pf.employees}명 (설정값)`], '전년 대비 상시근로자 증가로 통합고용세액공제 대상이 되는지 봐 주세요.');
    }
    if (pf.businessVehicle === true) {
      add('business-vehicle', 'ask', '업무용승용차 비용·운행기록부', ['업무용 차량 보유 (설정값)', !personal ? '법인은 임직원 전용 자동차보험 필수' : ''], '운행기록부 작성 기준(연 1,500만원)과 보험 요건이 맞는지 봐 주세요.');
    }
    if (pf.foreignRevenue === true) {
      add('foreign-zero-vat', 'ask', '해외 매출 영세율 · 외화입금증명서', ['해외 플랫폼·외화 매출 있음 (설정값)'], '해외 매출이 부가가치세 영세율 대상인지, 외화입금증명서와 정산서로 증빙이 충분한지 봐 주세요.');
    }
  }
  const order = {ask: 0, info: 1, unlikely: 2};
  return out.sort((a, b) => order[a.status] - order[b.status]);
}

export const STATUS_KO = {ask: '여쭤볼 것', info: '정보가 더 필요해요', unlikely: '해당 안 될 수도 있어요'};

export function savingsReport({view, ents, summary, flagCount, period, ws}) {
  const rules = loadRules(+String(period).slice(0, 4), {ws});
  const missed = missedMoney(view, ents);
  const progs = programs({ents, summary, flagCount, period, rules, missed});
  const news = changesFor(rules, ents.map((e) => e.type));
  return {missed, total: missed.reduce((n, m) => n + m.sum, 0), count: missed.reduce((n, m) => n + m.count, 0), programs: progs, news, rules: {file: rules.file, checked: rules.checked}};
}

export function savingsMarkdown(r, period) {
  const L = [`# 증빙 없는 돈 찾기 + 세무사님께 물어볼 것 (${period})`, '', SAVINGS_DISCLAIMER, '', `세법 파일: ${r.rules.file} · 공식 페이지에서 확인한 날 ${r.rules.checked}`, ''];
  L.push('## 증빙이 없어서 비용으로 못 넣을 수도 있는 돈', '', `모두 ${r.count}건, ${won(r.total)}원. 증빙을 찾아오면 장부에 넣을 수 있는지는 세무사님이 봐 주세요.`, '');
  for (const m of r.missed.filter((x) => x.count)) {
    L.push(`### ${m.entityName}: ${m.count}건, ${won(m.sum)}원`, '');
    for (const x of m.rows) L.push(`- ${x.date} ${x.desc} ${won(x.amount)}원${x.fx ? ` (${x.fx})` : ''}: ${x.why}`);
    L.push('');
  }
  L.push('## 내 숫자로 본 제도', '');
  for (const p of r.programs) L.push(`### [${STATUS_KO[p.status]}] ${p.entityName} · ${p.title}`, '', ...p.facts.map((f) => `- ${f}`), `- 법·안내: ${p.rule}`, `- 세무사님께: ${p.question}`, `- 근거: ${p.sources.map((s) => `[${s.name}](${s.url})`).join(' · ')}`, '');
  if (r.news.length) {
    L.push('## 세법 소식', '');
    for (const c of r.news) L.push(`- ${c.title}: ${c.before} → ${c.after}${c.effective ? ` (${c.effective}부터)` : ''} · ${c.status} · ${c.sources.map((s) => `[${s.name}](${s.url})`).join(' · ')} · 확인 ${c.checked}`);
    L.push('');
  }
  return L.join('\n');
}
