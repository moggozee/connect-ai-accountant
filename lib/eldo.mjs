// First-class ELDO browser launcher for login hand-offs (`handoff <site> --open`).
// Opens the target site inside a new gold-framed ELDO space under agent "accountant", stops at the login screen,
// and calls `task.handOff()` so the human logs in directly. Never touches credentials or submits anything.
import {spawnSync} from 'node:child_process';
import {choose, command, cabStatus, cabError, INSTALL_CAB} from './browser.mjs';
import {SITES, SAY_STOP} from './handoff.mjs';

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

export function handoffScript({siteName, url, spaceTitle, stopMessage}) {
  return `
const title = ${JSON.stringify(spaceTitle)};
const targetUrl = ${JSON.stringify(url)};
const bannerMsg = ${JSON.stringify(stopMessage)};
const task = await browser.createTaskSpace(title);
const page = await task.newPage();
await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
await task.handOff(bannerMsg);
console.log(JSON.stringify({ ok: true, spaceId: task.id || null, title, url: targetUrl, site: ${JSON.stringify(siteName)} }));
`.trim() + '\n';
}

export function openHandoffInEldo(siteKey, {url: customUrl = null, period = '', entityName = '', config = {}, env = process.env} = {}) {
  const company = COMPANY_URLS[siteKey];
  const site = SITES[company ? company.site : siteKey];
  if (!site) throw new Error(`handoff: unknown site "${siteKey}"`);
  const targetUrl = customUrl || company?.url || site.url;
  if (!targetUrl) return {opened: false, reason: 'no-url', message: `${site.name} 주소를 --url 로 알려 주시거나 카드사/은행 이름(kb, shinhan, hyundai, samsung, lotte, hana, woori, ibk, nh)을 써 주세요.`};

  const picked = choose({config, env});
  const cmd = command(picked.browser, {agent: 'accountant', cabPath: config.cabPath, env});
  if (!cmd.file) return {opened: false, reason: 'not-installed', message: cmd.missing || `ELDO가 설치돼 있지 않아요. ${INSTALL_CAB}`};
  if (picked.browser === 'cab' && !cabStatus().running) {
    return {opened: false, reason: 'not-running', message: 'ELDO가 실행 중이 아니에요. ELDO.app을 먼저 켜거나 cab start 후 다시 실행해 주세요.'};
  }
  const label = company ? company.name : site.name;
  const spaceTitle = ['세무회계 AI 에이전트', label, entityName, period].filter(Boolean).join(' · ');
  const stopMessage = SAY_STOP({name: label});
  const code = handoffScript({siteName: label, url: targetUrl, spaceTitle, stopMessage});
  const r = spawnSync(cmd.file, cmd.args, {input: code, encoding: 'utf8', env: cmd.env, shell: cmd.shell, timeout: 60000});
  if (r.status !== 0) {
    const err = cabError(r.stderr) || (r.stderr || r.stdout || 'ELDO 실행 오류').trim();
    return {opened: false, reason: 'exec-error', message: err};
  }
  const line = (r.stdout || '').trim().split('\n').reverse().find((l) => l.startsWith('{'));
  let info = {};
  try { info = JSON.parse(line || '{}'); } catch {}
  return {opened: true, browser: cmd.label, spaceId: info.spaceId || null, spaceTitle, url: targetUrl, stopMessage};
}
