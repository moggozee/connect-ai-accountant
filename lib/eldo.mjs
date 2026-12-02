// First-class ELDO browser automation engine for connect-ai-accountant.
// Uses REAL ELDO globals (`taskSpace`, `task.plan`, `task.step`, `task.page`, `task.newPage`, `task.askHuman`, `task.done`)
// and runs scripts via `cab nodejs -f <utf8-file.mjs>` (safe on macOS, Linux, and Windows PowerShell).
// Hard safety rules: never types passwords/OTPs/certificates, never clicks file/pay/issue/submit/agree,
// always uses `task.askHuman()` for logins/2FA/permissions (auto-resumes on Done click), and always ends with `task.done()`.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {choose, command, findCab, cabStatus, cabError, INSTALL_CAB} from './browser.mjs';
import {SITES, SAY_STOP} from './handoff.mjs';
import {mailQueries, HOMETAX} from './guides.mjs';

export const COMPANY_URLS = {
  kb: {name: 'KB국민카드', url: 'https://card.kbcard.com', site: 'card'},
  shinhan: {name: '신한카드', url: 'https://www.shinhancard.com', site: 'card'},
  hyundai: {name: '현대카드', url: 'https://www.hyundaicard.com', site: 'card'},
  samsung: {name: '삼성카드', url: 'https://www.samsungcard.com', site: 'card'},
  lotte: {name: '롯데카드', url: 'https://www.lottecard.co.kr', site: 'card'},
  hana: {name: '하나카드', url: 'https://www.hanacard.co.kr', site: 'card'},
  bc: {name: 'BC카드', url: 'https://www.bccard.com', site: 'card'},
  kb_bank: {name: 'KB국민은행', url: 'https://www.kbstar.com', site: 'bank'},
  shinhan_bank: {name: '신한은행', url: 'https://bank.shinhan.com', site: 'bank'},
  woori: {name: '우리은행', url: 'https://www.wooribank.com', site: 'bank'},
  hana_bank: {name: '하나은행', url: 'https://www.kebhana.com', site: 'bank'},
  ibk: {name: 'IBK기업은행', url: 'https://www.ibk.co.kr', site: 'bank'},
  nh: {name: 'NH농협은행', url: 'https://banking.nonghyup.com', site: 'bank'},
  kakaobank_guide: {name: '카카오뱅크 거래내역서 발급 안내', url: 'https://blog.kakaobank.com/posts/service-transaction-statement', site: 'bank'},
};

// Execute an ESM script inside ELDO via `-f <temp.mjs>` so Korean strings never get mangled on Windows.
export function runEldoScript(code, {config = {}, env = process.env, timeoutMs = 600000, autoStart = true} = {}) {
  const picked = choose({config, env});
  const cmd = command(picked.browser, {agent: 'accountant', cabPath: config.cabPath, env});
  if (!cmd.file) return {ok: false, reason: 'not-installed', message: cmd.missing || `ELDO가 설치돼 있지 않아요. ${INSTALL_CAB}`};

  if (picked.browser === 'cab' && !cabStatus().running) {
    if (autoStart) {
      const c = findCab({cabPath: config.cabPath, env});
      if (c) {
        spawnSync(c.file, [...c.args, 'start'], {encoding: 'utf8', env, shell: c.shell, timeout: 30000});
        // Give ELDO ext-mode Bridge extension a moment to connect its WebSocket before creating a task space
        const end = Date.now() + 3000;
        while (Date.now() < end) { /* short synchronous settle */ }
      }
    }
    if (!cabStatus().running) {
      return {ok: false, reason: 'not-running', message: 'ELDO가 실행 중이 아니에요. ELDO.app을 먼저 켜거나 cab start 후 다시 실행해 주세요.'};
    }
  }

  const tmpFile = path.join(os.tmpdir(), `connect-ai-acct-eldo-${crypto.randomBytes(6).toString('hex')}.mjs`);
  try {
    fs.writeFileSync(tmpFile, code, 'utf8');
    const args = picked.browser === 'cab' ? [...cmd.args, '-f', tmpFile] : cmd.args;
    const opts = picked.browser === 'cab'
      ? {encoding: 'utf8', env: cmd.env, shell: cmd.shell, timeout: timeoutMs}
      : {input: code, encoding: 'utf8', env: cmd.env, shell: cmd.shell, timeout: timeoutMs};
    const r = spawnSync(cmd.file, args, opts);
    if (r.status !== 0) {
      const err = cabError(r.stderr) || (r.stderr || r.stdout || 'ELDO 실행 오류').trim();
      return {ok: false, reason: 'exec-error', message: err};
    }
    const line = (r.stdout || '').trim().split('\n').reverse().find((l) => l.startsWith('{'));
    let info = {};
    try { info = JSON.parse(line || '{}'); } catch {}
    return {ok: true, browser: cmd.label, ...info};
  } finally {
    try { fs.rmSync(tmpFile, {force: true}); } catch {}
  }
}

const OPEN_SPACE_HELPER = `const openSpace = async (name) => { try { return await taskSpace(name); } catch (e) { if (/CAB_USER_OWNED|CAB_NOT_OWNER/.test(String(e))) return await newTaskSpace(name); throw e; } };`;

// 1) Generic site login hand-off script (Hometax, Gmail, Naver, Card, Bank)
export function handoffScript({siteName, url, spaceName, stopMessage, waitForLogin = true}) {
  return `
${OPEN_SPACE_HELPER}
const task = await openSpace(${JSON.stringify(spaceName)});
await task.plan(["${siteName} 열기", "대표님 직접 로그인", "로그인 확인 후 대기"]);
const page = (await task.pages())[0] || await task.newPage();
await task.step("${siteName} 열기");
await page.goto(${JSON.stringify(url)}, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
await task.step("대표님 직접 로그인");
${waitForLogin
    ? `await task.askHuman(${JSON.stringify(stopMessage + ' (ELDO 상단 Done 버튼을 누르면 바로 이어서 진행해요)')});
await task.step("로그인 확인 후 대기");`
    : `await task.handOff(${JSON.stringify(stopMessage)});`}
await task.done();
console.log(JSON.stringify({ ok: true, spaceId: task.spaceId || null, url: await page.url().catch(() => ${JSON.stringify(url)}), site: ${JSON.stringify(siteName)} }));
`.trim() + '\n';
}

export function openHandoffInEldo(siteKey, {url: customUrl = null, period = '', entityName = '', waitForLogin = true, config = {}, env = process.env} = {}) {
  const company = COMPANY_URLS[siteKey];
  const site = SITES[company ? company.site : siteKey];
  if (!site) throw new Error(`handoff: unknown site "${siteKey}"`);
  const targetUrl = customUrl || company?.url || site.url;
  if (!targetUrl) return {opened: false, reason: 'no-url', message: `${site.name} 주소를 --url 로 알려 주시거나 카드사/은행 이름(kb, shinhan, hyundai, samsung, lotte, hana, woori, ibk, nh)을 써 주세요.`};

  const label = company ? company.name : site.name;
  const slug = ['accountant', siteKey, period].filter(Boolean).join('-').replace(/[^\w-]+/g, '-');
  const stopMessage = SAY_STOP({name: label});
  const code = handoffScript({siteName: label, url: targetUrl, spaceName: slug, stopMessage, waitForLogin});
  const r = runEldoScript(code, {config, env, timeoutMs: waitForLogin ? 600000 : 60000});
  if (!r.ok) return {opened: false, reason: r.reason, message: r.message};
  return {opened: true, browser: r.browser, spaceId: r.spaceId || null, spaceTitle: slug, url: r.url || targetUrl, stopMessage};
}

// 2) Hometax guided ELDO workflow: human logs in via askHuman(), then ELDO verifies login & opens search menus (read/download only!)
export function hometaxEldoScript({period, entityName = '', entityId = '', inboxDir = ''}) {
  const lists = HOMETAX.filter((x) => x.kind).map((x) => ({what: x.what, search: x.search, name: x.name.replace('<기간>', period)}));
  const spaceName = `accountant-hometax-${entityId || 'main'}-${period}`.replace(/[^\w-]+/g, '-');
  return `
const LISTS = ${JSON.stringify(lists)};
const INBOX_DIR = ${JSON.stringify(inboxDir)};
const ENTITY_LABEL = ${JSON.stringify(entityName || '사업체')};
${OPEN_SPACE_HELPER}
const task = await openSpace(${JSON.stringify(spaceName)});
await task.plan([
  "홈택스 열기",
  ENTITY_LABEL + " 직접 로그인 (인증서·간편인증)",
  "로그인 확인 (조회·내려받기 전용)",
  "전자세금계산서·현금영수증·사업용카드 조회 준비",
]);
const page = (await task.pages())[0] || await task.newPage();
await task.step("홈택스 열기");
await page.goto("https://www.hometax.go.kr", { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
await task.step(ENTITY_LABEL + " 직접 로그인 (인증서·간편인증)");
await task.askHuman(
  "홈택스 로그인 화면 열어 뒀어요 (" + ENTITY_LABEL + "). 공동·금융인증서나 간편인증으로 직접 로그인한 뒤, ELDO 상단 Done 버튼을 눌러 주세요. (신고·납부·발급은 절대 누르지 않아요)"
);
await task.step("로그인 확인 (조회·내려받기 전용)");
await page.waitForTimeout(1200);
const snap = await page.snapshot({ maxChars: 2500 }).catch(() => "");
const loggedIn = /로그아웃|마이홈택스|사업장\\s*전환/.test(snap);
await task.step("전자세금계산서·현금영수증·사업용카드 조회 준비");
if (loggedIn) {
  const searchSel = 'input[title*="검색"], input[placeholder*="검색"], input#searchKeyword, input[name*="search"]';
  try {
    await page.fill(searchSel, LISTS[0].search, { label: "홈택스 메뉴 검색창에 목록조회 입력 중" });
    await page.press(searchSel, "Enter").catch(() => {});
    await page.waitForTimeout(1500);
  } catch {}
}
await task.done();
console.log(JSON.stringify({
  ok: true,
  spaceId: task.spaceId || null,
  loggedIn,
  url: await page.url().catch(() => "https://www.hometax.go.kr"),
  inboxDir: INBOX_DIR,
  lists: LISTS,
}));
`.trim() + '\n';
}

export function runHometaxInEldo({period, entityName = '', entityId = '', inboxDir = '', config = {}, env = process.env} = {}) {
  const code = hometaxEldoScript({period, entityName, entityId, inboxDir});
  return runEldoScript(code, {config, env, timeoutMs: 600000});
}

// 3) Mail receipt collector in ELDO: opens Gmail or Naver Mail, pauses via askHuman ONLY if login is needed,
// and executes the exact period receipt/invoice search automatically!
export function mailEldoScript({period, provider = 'gmail', entityId = ''}) {
  const mq = mailQueries(period);
  const isNaver = provider === 'naver';
  const url = isNaver ? 'https://mail.naver.com' : 'https://mail.google.com';
  const query = isNaver ? '영수증' : mq.gmail[0];
  const spaceName = `accountant-mail-${provider}-${entityId || 'all'}-${period}`.replace(/[^\w-]+/g, '-');
  return `
const PROVIDER = ${JSON.stringify(provider)};
const URL = ${JSON.stringify(url)};
const QUERY = ${JSON.stringify(query)};
${OPEN_SPACE_HELPER}
const task = await openSpace(${JSON.stringify(spaceName)});
await task.plan([
  (PROVIDER === "naver" ? "네이버 메일" : "지메일") + " 열기",
  "로그인 상태 확인",
  "기간 영수증·인보이스 자동 검색",
]);
const page = (await task.pages())[0] || await task.newPage();
await task.step((PROVIDER === "naver" ? "네이버 메일" : "지메일") + " 열기");
await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
await page.waitForTimeout(2000);
await task.step("로그인 상태 확인");
const curUrl = await page.url().catch(() => URL);
if (/accounts\\.google\\.com|nid\\.naver\\.com|signin|login/i.test(curUrl)) {
  await task.askHuman(
    (PROVIDER === "naver" ? "네이버 메일" : "지메일") + "에 직접 로그인한 뒤 ELDO 상단 Done 버튼을 눌러 주세요. (메일은 읽기·저장만 하고 절대 답장·삭제·링크 클릭은 안 해요)"
  );
  await page.waitForTimeout(1500);
}
await task.step("기간 영수증·인보이스 자동 검색");
let searched = false;
try {
  const sel = PROVIDER === "naver"
    ? 'input[placeholder*="검색"], input[title*="검색"], input.search_input'
    : 'input[aria-label*="Search"], input[aria-label*="검색"], input[name="q"]';
  await page.fill(sel, QUERY, { label: "영수증·인보이스 검색어 입력 중" });
  await page.press(sel, "Enter");
  await page.waitForTimeout(2000);
  searched = true;
} catch {}
await task.done();
console.log(JSON.stringify({ ok: true, spaceId: task.spaceId || null, provider: PROVIDER, searched, query: QUERY, url: await page.url().catch(() => URL) }));
`.trim() + '\n';
}

export function runMailInEldo({period, provider = 'gmail', entityId = '', config = {}, env = process.env} = {}) {
  const code = mailEldoScript({period, provider, entityId});
  return runEldoScript(code, {config, env, timeoutMs: 600000});
}

// 4) Open the complete 3-tab AI CFO Executive Suite inside one gold-framed ELDO space!
export function cfoSuiteEldoScript({period, cfoHtml, deskHtml, dashboardHtml, title = ''}) {
  const toUrl = (f) => (f ? pathToFileURL(path.resolve(f)).href : null);
  const tabs = [
    {key: 'cfo', label: 'AI CFO 경영 리포트 열기', url: toUrl(cfoHtml)},
    {key: 'desk', label: '월 마감 페이지 열기', url: toUrl(deskHtml)},
    {key: 'dash', label: '12개월 대시보드 열기', url: toUrl(dashboardHtml)},
  ].filter((t) => t.url);
  const spaceName = `accountant-cfo-${period}`.replace(/[^\w-]+/g, '-');
  return `
const TABS = ${JSON.stringify(tabs)};
${OPEN_SPACE_HELPER}
const task = await openSpace(${JSON.stringify(spaceName)});
await task.plan(TABS.map((t) => t.label));
const existing = await task.pages();
const pages = [];
for (let i = 0; i < TABS.length; i++) {
  const t = TABS[i];
  await task.step(t.label);
  const p = existing[i] || await task.newPage();
  await p.goto(t.url, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
  pages.push(p);
}
if (pages[0]) await pages[0].bringToFront().catch(() => {});
await task.done();
console.log(JSON.stringify({ ok: true, spaceId: task.spaceId || null, tabs: TABS.length, title: ${JSON.stringify(title || period)} }));
`.trim() + '\n';
}

export function openCfoSuiteInEldo({period, cfoHtml, deskHtml, dashboardHtml, title = '', config = {}, env = process.env} = {}) {
  const code = cfoSuiteEldoScript({period, cfoHtml, deskHtml, dashboardHtml, title});
  return runEldoScript(code, {config, env, timeoutMs: 120000});
}
