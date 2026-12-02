// The accountant's workspace: one folder on your computer that holds your settings, the files you drop in,
// the ledger it builds, and the results. Nothing leaves this folder unless you send it yourself.
import fs from 'node:fs';
import path from 'node:path';

export const CONFIG = 'accountant.json';
export const TYPES = ['개인일반', '개인간이', '법인', '해외개인', '해외법인'];
export const SOURCE_KINDS = ['card', 'bank', 'pay', 'platform', 'photos'];

export const DEFAULT_PROFILE = {
  industryGroup: null,
  lastYearRevenue: null,
  books: null,
  yellowUmbrella: null,
  cardSales: null,
  bizCardsRegistered: null,
  startedOn: null,
  region: null,
  youthFounder: null,
  directorSalary: null,
  singleShareholder: null,
  irpPension: null,
  rdLab: null,
  ventureCert: null,
  employees: null,
  businessVehicle: null,
  foreignRevenue: null,
  intercompanyWith: null,
};

export const SAMPLE_CONFIG = {
  $about: 'connect-ai-accountant settings. Your country, entities (사업체), the last 4 digits of their cards and accounts, dual-entity info, and your own names for spotting transfers between them. Real numbers stay on this computer.',
  country: 'KR',
  browser: 'auto',
  entities: [
    {id: 'me', name: '내 사업체', type: '개인일반', fiscalYearEnd: 12, cards: [], accounts: [], default: true,
      // optional: lets `savings` and `strategy` check official programs against your own numbers (fill what you know, leave the rest null)
      profile: {...DEFAULT_PROFILE}},
  ],
  // optional: for 1-person founders running both a sole proprietorship (개인사업자) and a corporation (법인)
  dualEntity: {
    enabled: false,
    intercompanyBilling: null,
    directorSalaryAnnual: null,
    singleShareholder: null,
    sharedOffice: null,
  },
  // what you use, for the 자료 모으기 checklist (`gather`): card company names, whether a card is registered on 홈택스 as a
  // 사업용 카드, banks (app banks like 카카오뱅크 / 토스뱅크 / 케이뱅크 too), easy-pay apps, overseas revenue platforms and photo receipts. Last 4 digits only.
  sources: [],
  foreignPlatforms: [],
  ownNames: [],
  matchDays: 3,
  fx: {},
  rules: [],
  holidays: [],
};

export function paths(ws) {
  const root = path.resolve(ws);
  return {
    root,
    config: path.join(root, CONFIG),
    inbox: path.join(root, 'inbox'),
    attachments: path.join(root, 'inbox', '_mail_attachments'),
    ledger: path.join(root, 'ledger', 'records.json'),
    out: path.join(root, 'out'),
  };
}

export function initWorkspace(ws, {config = SAMPLE_CONFIG, force = false} = {}) {
  const p = paths(ws);
  fs.mkdirSync(p.inbox, {recursive: true});
  fs.mkdirSync(path.dirname(p.ledger), {recursive: true});
  fs.mkdirSync(p.out, {recursive: true});
  const made = [];
  if (!fs.existsSync(p.config) || force) { fs.writeFileSync(p.config, JSON.stringify(config, null, 2) + '\n'); made.push(p.config); }
  // a workspace holds real tax material: keep it out of git by default
  const gi = path.join(p.root, '.gitignore');
  if (!fs.existsSync(gi)) { fs.writeFileSync(gi, '# real tax material: never commit this folder\n*\n'); made.push(gi); }
  const readme = path.join(p.inbox, '여기에_넣으세요.txt');
  if (!fs.existsSync(readme)) {
    fs.writeFileSync(readme, [
      '여기에 자료를 그냥 넣으시면 돼요. 종류는 알아서 알아봐요.',
      '- 카드사, 은행에서 받은 거래내역 (csv, xlsx)',
      '- 홈택스에서 받은 전자세금계산서, 현금영수증, 사업용카드 목록 (xlsx, csv)',
      '- 메일에서 받은 영수증, 인보이스 (.eml, pdf, 사진)',
      '사업체가 둘 이상이면 사업체 id 이름으로 폴더를 만들어 넣어도 돼요. 예: inbox/me/, inbox/corp/',
      'Drop card / bank exports, 홈택스 lists and receipts (eml, pdf, images) here. One folder per entity id is optional.',
      '',
    ].join('\n'));
    made.push(readme);
  }
  return {paths: p, made};
}

export function loadConfig(ws) {
  const p = paths(ws);
  if (!fs.existsSync(p.config)) throw new Error(`No ${CONFIG} in ${p.root}. Start with: init ${JSON.stringify(p.root)}`);
  const c = JSON.parse(fs.readFileSync(p.config, 'utf8'));
  const problems = validateConfig(c);
  if (problems.length) throw new Error(`${CONFIG}: ${problems.join('; ')}`);
  return {...SAMPLE_CONFIG, ...c};
}

export function validateConfig(c) {
  const out = [];
  if (!Array.isArray(c.entities) || !c.entities.length) out.push('entities is empty');
  const ids = new Set();
  for (const e of c.entities || []) {
    if (!e.id || !/^[\w-]+$/.test(e.id)) out.push(`entity id "${e.id}" must be letters, numbers, - or _`);
    if (ids.has(e.id)) out.push(`entity id "${e.id}" is there twice`);
    ids.add(e.id);
    if (!TYPES.includes(e.type)) out.push(`entity ${e.id}: type must be one of ${TYPES.join(', ')}`);
    for (const k of ['cards', 'accounts']) for (const n of e[k] || []) if (String(n).replace(/\D/g, '').length > 4) out.push(`entity ${e.id}: ${k} keeps only the last 4 digits (found a longer number)`);
  }
  if (c.country !== undefined && !/^[A-Z]{2,3}$/i.test(String(c.country))) out.push(`country must be a 2-letter code like KR, US, JP, SG (found "${c.country}")`);
  if (c.browser !== undefined && !['auto', 'eldo', 'cab', 'ego', 'chrome'].includes(String(c.browser).toLowerCase())) out.push(`browser must be auto, eldo, cab, ego or chrome (found "${c.browser}")`);
  for (const x of c.sources || []) {
    if (!SOURCE_KINDS.includes(x.kind)) out.push(`sources: kind must be ${SOURCE_KINDS.join(', ')} (found "${x.kind}")`);
    if (x.entity && !ids.has(x.entity)) out.push(`sources: entity "${x.entity}" is not in entities`);
    if (String(x.last4 || '').replace(/\D/g, '').length > 4) out.push('sources: last4 keeps only the last 4 digits (found a longer number)');
  }
  return out;
}

// the folder name the package for the tax accountant gets: 세무사_전달_<business>_<period>
export const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|\s]+/g, '_').replace(/_+/g, '_').slice(0, 40);
export const packageName = (entity, label) => `세무사_전달_${safeName(entity.name)}_${label}`;
export const TYPE_KO = {개인일반: '개인사업자 · 일반과세', 개인간이: '개인사업자 · 간이과세', 법인: '법인', 해외개인: '해외 개인사업자', 해외법인: '해외 법인'};

export function entityById(config, id) {
  return config.entities.find((e) => e.id === id) || null;
}
export function defaultEntity(config) {
  return config.entities.find((e) => e.default) || (config.entities.length === 1 ? config.entities[0] : null);
}

export function loadLedger(ws) {
  const f = paths(ws).ledger;
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {records: [], files: []};
}
export function saveLedger(ws, ledger) {
  const f = paths(ws).ledger;
  fs.mkdirSync(path.dirname(f), {recursive: true});
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(ledger, null, 1) + '\n');
  fs.renameSync(tmp, f);
}

export function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, {withFileTypes: true})) {
    if (e.name.startsWith('.') || e.name === '여기에_넣으세요.txt') continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f, out);
    else if (e.isFile()) out.push(f);
  }
  return out.sort();
}
