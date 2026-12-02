// node tests/run.mjs   Fast tests, no network, invented data only.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `caiacct-${n}-`));
const cli = (...a) => spawnSync(process.execPath, [path.join(KIT, 'bin', 'cli.mjs'), ...a], {encoding: 'utf8', env: {...process.env, NO_COLOR: '1'}});
const {readXlsx, writeXlsx} = await import('../lib/xlsx.mjs');
const {readZip, writeZip} = await import('../lib/zip.mjs');
const {parseCSV, decodeText, parseDate, parseMoney, maskText} = await import('../lib/parse.mjs');
const awaitParse = await import('../lib/parse.mjs');
const {rowsToRecords} = await import('../lib/tables.mjs');
const {parseEml} = await import('../lib/mail.mjs');
const {extractReceipt} = await import('../lib/receipts.mjs');
const {deadlines, nextWorkingDay, toICS} = await import('../lib/calendar.mjs');
const {checklist, ITEMS} = await import('../lib/checklist.mjs');
const {scanText} = await import('../lib/privacy.mjs');
const {validateConfig} = await import('../lib/workspace.mjs');
const {installSkill, removeSkill} = await import('../lib/install.mjs');

test('zip and xlsx: write then read back, Korean names, numbers stay numbers', () => {
  const z = readZip(writeZip([{name: '폴더/한글.txt', data: '안녕 hello'}, {name: 'b.bin', data: Buffer.from([0, 1, 2, 255])}]));
  assert.equal(z.get('폴더/한글.txt').toString('utf8'), '안녕 hello');
  assert.deepEqual([...z.get('b.bin')], [0, 1, 2, 255]);
  const x = readXlsx(writeXlsx([{name: '요약', rows: [['이름', '금액'], ['커피', 6500], ['A&B <x>', 12.5]]}, {name: 'two', rows: [['a']]}]));
  assert.equal(x.length, 2);
  assert.equal(x[0].name, '요약');
  assert.deepEqual(x[0].rows, [['이름', '금액'], ['커피', '6500'], ['A&B <x>', '12.5']]);
});

test('parsers: EUC-KR text, CSV with quotes, Korean dates and money', () => {
  const euc = Buffer.from([0xc7, 0xd1, 0xb1, 0xdb, 0x2c, 0x31]); // "한글,1" in EUC-KR
  assert.equal(decodeText(euc), '한글,1');
  assert.deepEqual(parseCSV('a,"b, c","say ""hi"""\r\n1,2,3\n'), [['a', 'b, c', 'say "hi"'], ['1', '2', '3']]);
  for (const [s, d] of [['2026.10.03', '2026-10-03'], ['2026-10-03 14:22', '2026-10-03'], ['20261003', '2026-10-03'], ['2026년 10월 3일', '2026-10-03'], ['October 3, 2026', '2026-10-03'], ['3 Oct 2026', '2026-10-03'], ['합계', null]]) assert.equal(parseDate(s), d, s);
  assert.deepEqual(parseMoney('"1,234원"'.replace(/"/g, '')), {amount: 1234, currency: 'KRW'});
  assert.deepEqual(parseMoney('(1,234)'), {amount: -1234, currency: null});
  assert.deepEqual(parseMoney('$12.50'), {amount: 12.5, currency: 'USD'});
  assert.equal(maskText('카드 1234-5678-9012-3456 주민 900101-1234567 사업자 123-45-67890'), '카드 ****-****-****-3456 주민 900101-******* 사업자 123-**-*****');
});

test('card export: finds the header under title rows, masks the card, marks refunds', () => {
  const rows = parseCSV('샘플카드 이용내역\n조회기간,x\n\n이용일자,카드번호,가맹점명,이용금액,취소여부\n2026.10.02,1234-5678-1111-5678,가게,"10,000",\n2026.10.03,1234-5678-1111-5678,가게,"10,000",취소\n합계,,,"0",\n');
  const r = rowsToRecords(rows, {file: 'x.csv', fileName: '카드_10월.csv'});
  assert.equal(r.kind, 'card');
  assert.equal(r.records.length, 2);
  assert.equal(r.records[0].card, '****5678');
  assert.equal(r.records[1].amount, -10000);
  assert.ok(r.records[1].cancelled);
});

test('bank, 세금계산서, 현금영수증 are told apart', () => {
  assert.equal(rowsToRecords([['거래일시', '적요', '출금액', '입금액', '잔액'], ['2026-10-01', 'a', '1,000', '0', '5']], {file: 'b.csv'}).kind, 'bank');
  const ti = rowsToRecords([['작성일자', '승인번호', '공급자사업자등록번호', '상호', '공급가액', '세액', '합계금액'], ['2026-10-01', '1', '123-45-67890', 'x', '100', '10', '110']], {file: 't.xlsx', fileName: '세금계산서_매입.xlsx'});
  assert.equal(ti.kind, 'tax-invoice');
  assert.equal(ti.records[0].bizno, '123-**-*****');
  assert.equal(ti.records[0].direction, 'out');
  assert.equal(rowsToRecords([['작성일자', '공급가액', '세액', '합계금액', '공급받는자사업자등록번호'], ['2026-10-01', '100', '10', '110', '123-45-67890']], {file: 't', fileName: '세금계산서_매출.xlsx'}).records[0].direction, 'in');
  assert.equal(rowsToRecords([['거래일자', '가맹점명', '합계금액'], ['2026-10-01', 'x', '110']], {file: 'c', fileName: '현금영수증_매입.xlsx'}).kind, 'cash-receipt');
});

test('mail: encoded subject, 8-bit UTF-8 From, base64 html, attachment', () => {
  const raw = 'From: "샘플마켓" <order@shop.example>\r\nSubject: =?UTF-8?B?' + Buffer.from('결제 완료').toString('base64') + '?=\r\nDate: Sun, 11 Oct 2026 05:40:00 +0000\r\nContent-Type: multipart/mixed; boundary="X"\r\n\r\n--X\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + Buffer.from('<p>총 결제금액 45,900원</p>').toString('base64') + '\r\n--X\r\nContent-Type: application/pdf; name="a.pdf"\r\nContent-Disposition: attachment; filename="a.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\nJVBERg==\r\n--X--\r\n';
  const m = parseEml(Buffer.from(raw, 'utf8'));
  assert.equal(m.subject, '결제 완료');
  assert.equal(m.fromName, '샘플마켓');
  assert.equal(m.date, '2026-10-11');
  assert.match(m.text, /45,900원/);
  assert.equal(m.attachments.length, 1);
  assert.equal(m.attachments[0].data.toString(), '%PDF');
});

test('receipt fields: English and Korean, last total wins over subtotal', () => {
  const e = extractReceipt('Receipt from Example\nReceipt number AB-1234\nDate paid October 2, 2026\nSubtotal $18.00\nTotal $20.00\nAmount paid $20.00');
  assert.equal(e.amount, 20); assert.equal(e.currency, 'USD'); assert.equal(e.date, '2026-10-02'); assert.equal(e.invoice, 'AB-1234');
  const k = extractReceipt('결제일시 2026-10-11 14:39\n총 결제금액 45,900원');
  assert.equal(k.amount, 45900); assert.equal(k.currency, 'KRW'); assert.equal(k.date, '2026-10-11');
  assert.equal(extractReceipt('이번 주 소식을 전해 드려요').amount, null);
});

test('calendar: weekend moves to Monday, the three types have their dates, ics is valid', () => {
  assert.equal(nextWorkingDay('2027-04-25'), '2027-04-26'); // Sunday
  assert.equal(nextWorkingDay('2026-10-03'), '2026-10-05'); // 개천절 on a Saturday -> Monday
  const p = deadlines({id: 'p', name: 'P', type: '개인일반'}, 2027).map((d) => d.base);
  for (const d of ['2027-01-25', '2027-07-25', '2027-05-31']) assert.ok(p.includes(d), d);
  const c = deadlines({id: 'c', name: 'C', type: '법인', fiscalYearEnd: 12}, 2027).map((d) => d.base);
  for (const d of ['2027-01-25', '2027-04-25', '2027-07-25', '2027-10-25', '2027-03-31', '2027-08-31']) assert.ok(c.includes(d), d);
  const s = deadlines({id: 's', name: 'S', type: '개인간이'}, 2027).map((d) => d.base);
  assert.ok(s.includes('2027-01-25') && !s.includes('2027-04-25'));
  const june = deadlines({id: 'j', name: 'J', type: '법인', fiscalYearEnd: 6}, 2027).filter((d) => d.title.startsWith('법인세 신고')).map((d) => d.base);
  assert.deepEqual(june, ['2027-09-30']);
  const ics = toICS(deadlines({id: 'p', name: 'P', type: '개인일반'}, 2027));
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/); assert.match(ics, /END:VCALENDAR\r\n$/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, (ics.match(/END:VEVENT/g) || []).length);
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, 'folded: ' + line.slice(0, 30));
});

test('checklist: every item has an official source (law.go.kr or nts.go.kr) and a question, never a promise', () => {
  for (const it of ITEMS) {
    assert.ok(it.sources.length, it.id);
    for (const s of it.sources) assert.match(s.url, /^https:\/\/([a-z]+\.)?(law\.go\.kr|nts\.go\.kr)\//, it.id);
    assert.match(it.ask, /봐 주세요/, it.id);
    assert.doesNotMatch(it.title + it.ask, /무조건|보장|확실히 절세|환급 받으세요/, it.id);
  }
  const hit = checklist({flags: {NO_EVIDENCE: 1}, types: new Set(['법인'])});
  assert.equal(hit[0].id, 'proof');
  assert.ok(!hit.some((x) => x.id === 'yellow-umbrella'), 'personal-only items are left out for a 법인');
});

test('settings refuse full card / account numbers', () => {
  assert.deepEqual(validateConfig({entities: [{id: 'a', name: 'A', type: '법인', cards: ['5678']}]}), []);
  assert.ok(validateConfig({entities: [{id: 'a', name: 'A', type: '법인', cards: ['1234567812345678']}]}).some((m) => /last 4 digits/.test(m)));
  assert.ok(validateConfig({entities: [{id: 'a', name: 'A', type: '세금'}]}).some((m) => /type/.test(m)));
});

test('privacy scan: catches a real-looking card number and a resident number, not masked ones', () => {
  assert.equal(scanText('card 4111 1111 1111 1111').length, 1); // the well-known test number passes the Luhn check
  assert.equal(scanText('주민 900101-1234567').length, 1);
  assert.equal(scanText('****-****-****-1111 · 900101-*******').length, 0);
});

test('demo: the whole month on invented data, every flag where it should be', () => {
  const out = tmp('demo');
  const r = cli('demo', '--out', out, '--today', '2026-11-05');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const ledger = JSON.parse(fs.readFileSync(path.join(out, 'ledger', 'records.json'), 'utf8'));
  assert.equal(ledger.records.length, 303); // 45 in 2026-10 + 11 earlier months for the dashboard
  assert.equal(ledger.records.filter((x) => String(x.date).startsWith('2026-10')).length + ledger.records.filter((x) => !x.date).length, 45);
  const m = cli('month', '2026-10', '--ws', out, '--today', '2026-11-05');
  assert.equal(m.status, 0, m.stderr);
  for (const w of ['결제대행사 이름만', '같은 금액이 두 사업체', '증빙(세금계산서', '해외 결제인데 인보이스가 없어요', '설정에 없는 카드', '32,000원 차이', '영수증은 있는데', '확인할 것 9건 (고칠 것 4 · 볼 것 5)']) assert.ok(m.stdout.includes(w), w);
  const x = readXlsx(fs.readFileSync(path.join(out, 'out', '2026-10', '비용표_2026-10.xlsx')));
  assert.deepEqual(x.map((s) => s.name), ['요약', '지출', '수입', '증빙', '확인필요', '파일']);
  const sum = x[0].rows[1];
  assert.equal(sum[0], '샘플스튜디오');
  assert.equal(sum[1], String(28140 + 6500 + 132000 + 55000 + 45900 - 45900 + 21105 + 14060 + 18300 + 49000 + 8000 + 32000)); // card
  assert.equal(sum[2], String(550000 + 110000 + 300000)); // bank: no card bill, no own transfer
  // matches: the USD receipt to its card row by the foreign amount, the 세금계산서 to the transfer
  const spend = x[1].rows;
  assert.ok(spend.some((r) => r[2] === 'CLOUDNOTE INC' && /영수증/.test(r[8])));
  assert.ok(spend.some((r) => r[2] === '디자인랩' && /세금계산서/.test(r[8])));
  assert.ok(spend.some((r) => r[2] === '테헤란빌딩관리' && /현금영수증/.test(r[8])));
  assert.ok(spend.some((r) => r[2] === '사무실 임대료' && /세금계산서/.test(r[8])), 'the 법인 rent transfer meets its 세금계산서');
  assert.ok(spend.some((r) => r[2] === '샘플애즈 광고' && /영수증/.test(r[8])), 'the 법인 card charge meets the receipt mail in inbox/lab/mail');
  const lab = x[0].rows[2];
  assert.equal(lab[0], '샘플랩 주식회사');
  assert.equal(lab[1], String(119560 + 330000 + 132000 + 200000 + 286000));
  assert.equal(lab[2], String(1650000 + 770000)); // the transfer from 샘플스튜디오 is not income or spending
  assert.equal(lab[5], '2200000'); // 매출 세금계산서
  // the phishing-looking mail and the newsletter are read as data and left out
  assert.ok(!ledger.records.some((r) => /billing-check|샘플 뉴스/.test(JSON.stringify(r.mail || {}))));
  // package: never sent, privacy PASS, evidence renamed
  const pk = path.join(out, 'out', '세무사_전달_샘플스튜디오_2026-10');
  assert.ok(fs.existsSync(pk + '.zip'));
  assert.ok(fs.existsSync(path.join(out, 'out', '세무사_전달_샘플랩_주식회사_2026-10.zip')), 'demo packs both businesses');
  // paths on screen: relative or ~, never the user name
  assert.ok(!r.stdout.includes(os.homedir()), 'demo prints no full home path');
  assert.match(r.stdout, /한눈에\s+\S*out\/2026-10\/index\.html/);
  const ev = fs.readdirSync(path.join(pk, '02_증빙')).map((f) => f.normalize('NFC'));
  for (const f of ['20261002_Cloudnote_USD20.eml', '20261011_샘플마켓_45900원.eml', '증빙_색인.csv']) assert.ok(ev.includes(f), f);
  assert.match(fs.readFileSync(path.join(pk, '00_읽어주세요.md'), 'utf8'), /여쭤볼 것/);
  assert.match(r.stdout, /Demo done/);
  const scan = cli('scan', path.join(out, 'out'));
  assert.equal(scan.status, 0, scan.stdout);
  // second import: nothing changes
  const again = cli('import', '--ws', out);
  assert.match(again.stdout, /(^|\s)0 rows added/); // nothing re-read: the demo and the CLI give the same settings key
  assert.match(again.stdout, /unchanged file\(s\) skipped/);
  // export
  const ex = cli('export', '2026-10', '--ws', out);
  assert.equal(ex.status, 0, ex.stderr);
  const bean = fs.readFileSync(path.join(out, 'out', '2026-10.beancount'), 'utf8');
  assert.match(bean, /open Liabilities:Studio:Card5678/);
  assert.match(bean, /\n2026-10-02 \* "CLOUDNOTE INC"/);
});

test('PDF receipts are read when this computer has a PDF text tool', {skip: !(process.platform === 'darwin' || spawnSync('which', ['pdftotext']).status === 0)}, () => {
  const out = tmp('pdf');
  cli('demo', '--out', out);
  const ledger = JSON.parse(fs.readFileSync(path.join(out, 'ledger', 'records.json'), 'utf8'));
  const r = ledger.records.find((x) => x.kind === 'receipt' && /Sketchbox/i.test(x.desc));
  assert.ok(r, 'the PDF invoice inside the mail was read');
  assert.equal(r.amount, 9.99);
  assert.equal(r.currency, 'USD');
});

test('no real data in the package: examples are invented, nothing personal in the code', () => {
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, {withFileTypes: true})) { if (['node_modules', '.git'].includes(e.name)) continue; const f = path.join(d, e.name); e.isDirectory() ? walk(f) : files.push(f); } };
  for (const d of ['bin', 'lib', 'skill', 'examples', 'scripts']) walk(path.join(KIT, d));
  for (const f of files.concat([path.join(KIT, 'README.md'), path.join(KIT, 'README.ko.md')].filter(fs.existsSync))) {
    const t = fs.readFileSync(f).toString('utf8');
    assert.equal(scanText(t).length, 0, f);
    assert.doesNotMatch(t, /\/Users\/[a-z]/i, f);
    assert.doesNotMatch(t, /[\w.+-]+@(gmail|naver|daum|kakao|hanmail)\.(com|net)/i, f);
  }
});

test('review fixes: impossible dates, formula guard, refunds, 성실신고, attachments keep the mail\'s business', () => {
  assert.equal(parseDate('2026-02-31'), null);
  const {toCSV} = awaitParse;
  assert.match(toCSV([['=HYPERLINK("x")', '-45900', '@cmd']]), /'=HYPERLINK.*,-45900,'@cmd/);
  assert.ok(extractReceipt('Refund receipt\nAmount paid $5.00').amount < 0);
  assert.equal(extractReceipt('Amount paid: USD 100\nTotal due: USD 10').amount, 100);
  const s = deadlines({id: 's', name: 'S', type: '개인일반', sincere: true}, 2027).map((d) => d.base);
  assert.ok(s.includes('2027-06-30') && !s.includes('2027-05-31'));
  const sep = deadlines({id: 'c', name: 'C', type: '법인', fiscalYearEnd: 9}, 2028).concat(deadlines({id: 'c', name: 'C', type: '법인', fiscalYearEnd: 9}, 2029));
  assert.equal(sep.filter((d) => d.title.startsWith('법인세 신고') && d.base === '2028-12-31').length, 1, 'a deadline shifted into the next year shows up exactly once');
  // a mail in inbox/lab/ gives its PDF to lab, not to the default business
  const ws = tmp('att');
  fs.cpSync(path.join(KIT, 'examples', 'demo'), ws, {recursive: true});
  fs.mkdirSync(path.join(ws, 'inbox', 'lab', 'mail'), {recursive: true});
  fs.renameSync(path.join(ws, 'inbox', 'studio', 'mail', 'sketchbox_invoice.eml'), path.join(ws, 'inbox', 'lab', 'mail', 'sketchbox_invoice.eml'));
  const r = cli('import', '--ws', ws);
  assert.equal(r.status, 0, r.stderr);
  const led = JSON.parse(fs.readFileSync(path.join(ws, 'ledger', 'records.json'), 'utf8'));
  const pdf = led.records.find((x) => x.source.file.includes('_mail_attachments'));
  if (pdf) assert.equal(pdf.entity, 'lab');
  // removing the mail removes its attachment and rows
  fs.rmSync(path.join(ws, 'inbox', 'lab', 'mail', 'sketchbox_invoice.eml'));
  cli('import', '--ws', ws);
  const led2 = JSON.parse(fs.readFileSync(path.join(ws, 'ledger', 'records.json'), 'utf8'));
  assert.ok(!led2.records.some((x) => x.source.file.includes('_mail_attachments/lab')));
});

test('install-skill into a temporary home, then remove it', () => {
  const home = tmp('home');
  fs.mkdirSync(path.join(home, '.claude'), {recursive: true});
  const logs = [];
  const list = installSkill({agent: 'claude', home, env: {}, runtime: false, log: (m) => logs.push(m)});
  const dest = path.join(home, '.claude', 'skills', 'connect-ai-accountant');
  assert.ok(list[0].done);
  assert.ok(fs.existsSync(path.join(dest, 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(dest, 'references', 'hometax.md')));
  assert.match(fs.readFileSync(path.join(dest, 'SKILL.md'), 'utf8'), /On this computer the kit runs as: `node /);
  removeSkill({agent: 'claude', home, env: {}, log: () => {}});
  assert.ok(!fs.existsSync(dest));
});

test('help lists every command and says it never files or sends', () => {
  const r = cli('help');
  for (const c of ['demo', 'eldo', 'setup', 'init', 'mail-queries', 'hometax', 'handoff', 'import', 'month', 'cfo', 'sheets', 'missing', 'calendar', 'checklist', 'savings', 'strategy', 'package', 'export', 'scan', 'install-skill', 'doctor', 'selfcheck']) assert.match(r.stdout, new RegExp(`npx connect-ai-accountant ${c}\\b`), c);
  assert.match(fs.readFileSync(path.join(KIT, 'skill', 'SKILL.md'), 'utf8'), /Never file, pay, issue or send/);
});

test('month page: the 확인할 것 heading, the top tile, the rows, the xlsx sheet and the terminal all count the same list (11-27 bug: heading 6, table 8)', async () => {
  const {close} = await import('../lib/report.mjs');
  const out = tmp('count');
  cli('demo', '--out', out, '--today', '2026-11-05');
  const c = close(out, '2026-10', {today: '2026-11-05'});
  const html = fs.readFileSync(c.html, 'utf8');
  const rows = (html.match(/class="row chk-row /g) || []).length;
  const heading = +(/id="check">[^<]*<span class="n">(\d+)/.exec(html) || [])[1];
  const tile = +(/확인할 것<\/div><div class="tn"><span class="cu" data-to="\d+">(\d+)/.exec(html) || [])[1];
  // records with two flags (토스페이먼츠: PG + ENTITY_MIX) are one row with two reasons, not two rows
  assert.ok(c.view.some((x) => x.flags.filter((f) => ['PG', 'ENTITY_MIX'].includes(f.code)).length === 2), 'the sample has a row with two flags');
  assert.equal(rows, c.checkRows.length);
  assert.equal(heading, rows);
  assert.equal(tile, rows);
  const sheet = readXlsx(fs.readFileSync(c.xlsx)).find((s) => s.name === '확인필요');
  assert.equal(sheet.rows.length - 1, rows);
  const missRows = (html.match(/class="row miss-row"/g) || []).length;
  assert.equal(+(/id="missing">[^<]*<span class="n">(\d+)/.exec(html) || [])[1], missRows);
  assert.equal(missRows, c.missing.length);
  const m = cli('month', '2026-10', '--ws', out, '--today', '2026-11-05');
  assert.match(m.stdout, new RegExp(`확인할 것 ${rows}건`));
  assert.equal((m.stdout.match(/^\s+(FIX|LOOK) /gm) || []).length, rows);
});

test('month page: honest bottom line, sample badge, no promises, no full paths', async () => {
  const out = tmp('page');
  cli('demo', '--out', out, '--today', '2026-11-05');
  const html = fs.readFileSync(path.join(out, 'out', '2026-10', 'index.html'), 'utf8');
  const {BOTTOM_LINE} = await import('../lib/report.mjs');
  assert.ok(html.includes(BOTTOM_LINE));
  assert.match(BOTTOM_LINE, /세무사님이 해요/);
  assert.match(html, /가상 예시 데이터/);
  assert.doesNotMatch(html, /절세 보장|세금을 줄여|환급 받으세요|무조건|확실히/);
  assert.ok(!html.includes(os.homedir()) && !html.includes(out), 'no absolute paths in the page');
  assert.match(html, /세무사님께 보낼 것 <span class="n">2 \/ 2 폴더/);
  for (const f of ['00_읽어주세요.md', '03_확인필요.csv']) assert.ok(!fs.readFileSync(path.join(out, 'out', '세무사_전달_샘플스튜디오_2026-10', f), 'utf8').includes(out), f);
});

test('paths on screen: relative under the current folder, ~ under home, whole only with --full-paths', async () => {
  const {shown, maskPaths} = await import('../lib/show.mjs');
  assert.equal(shown('/a/b/c.txt', {cwd: '/a', home: '/h'}), 'b/c.txt');
  assert.equal(shown('/h/x/y', {cwd: '/a', home: '/h'}), '~/x/y');
  assert.equal(shown('/h/x/y', {cwd: '/a', home: '/h', full: true}), path.resolve('/h/x/y'));
  assert.equal(shown('/a', {cwd: '/a', home: '/h'}), '.');
  assert.equal(maskPaths('No accountant.json in /home/someone/acc.', {home: '/nowhere'}), 'No accountant.json in ~/acc.');
  const d = cli('doctor');
  assert.ok(!d.stdout.includes(os.homedir()), 'doctor shows no full home path');
  const e = cli('month', '2026-10', '--ws', path.join(os.homedir(), 'no-such-accounting-folder'));
  assert.ok(!e.stderr.includes(os.homedir()), 'errors mask the home folder');
});

test('handoff: the agent opens and stops at the login, the user logs in, it goes on only after 됐어요', async () => {
  const {SITES, handoffSteps, NEVER_TOUCH} = await import('../lib/handoff.mjs');
  for (const k of Object.keys(SITES)) {
    const h = handoffSteps(k);
    const who = h.steps.map((s) => s.who);
    assert.deepEqual(who, ['에이전트', '에이전트', '사용자', '사용자', '에이전트'], k);
    assert.ok(h.steps[1].stop && /로그인은 직접/.test(h.steps[1].text) && /됐어요/.test(h.steps[1].text), k);
    assert.match(h.steps[3].text, /듣기 전에는 에이전트가 아무것도 안 해요/);
    assert.match(h.steps[4].text, /만/, k); // read and download only
    assert.ok(h.never.some((n) => /비밀번호/.test(n) && /입력하지도 않아요/.test(n)), k);
  }
  assert.match(NEVER_TOUCH, /OTP/);
  // ELDO allows 홈택스, banks, cards, and mail with mandatory human login hand-off (zero password typing)
  assert.match(handoffSteps('hometax').steps[0].text, /ELDO, Ego Lite 또는 Chrome/);
  assert.match(handoffSteps('bank').steps[0].text, /ELDO, Ego Lite 또는 Chrome/);
  assert.match(handoffSteps('gmail').steps[0].text, /ELDO, Ego Lite 또는 Chrome/);
  const r = cli('handoff', 'hometax');
  assert.equal(r.status, 0);
  for (const w of ['로그인 화면까지만', '멈춤', '됐어요', '신고서 제출, 납부', '녹화를 멈추거나', 'task.handOff()']) assert.ok(r.stdout.includes(w), w);
  assert.equal(cli('handoff', 'nope').status, 1);
});

test('selfcheck passes on this computer', () => {
  const r = cli('selfcheck');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /PASS {2}\d+ checks/);
});

// ---- v0.3: real-world card and bank files (every name and number below is invented) ----
const {sniff, readXls, readHtmlTables} = await import('../lib/xls.mjs');
const {detectProfile} = await import('../lib/tables.mjs');

// a minimal Excel 97 (BIFF8) writer, test-only: one sheet, strings via SST (the last one split by a CONTINUE record),
// numbers via NUMBER, column 0 of numeric rows formatted as a date when dateCol is set
function biff8(rows, {dateCol = -1} = {}) {
  const rec = (type, data) => { const h = Buffer.alloc(4); h.writeUInt16LE(type, 0); h.writeUInt16LE(data.length, 2); return Buffer.concat([h, data]); };
  const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const strs = [], idx = new Map();
  for (const r of rows) for (const v of r) if (typeof v === 'string' && v !== '' && !idx.has(v)) { idx.set(v, strs.length); strs.push(v); }
  const xstr = (s) => Buffer.concat([u16(s.length), Buffer.from([1]), Buffer.from(s, 'utf16le')]);
  const bof = (dt) => rec(0x0809, Buffer.concat([u16(0x0600), u16(dt), Buffer.alloc(12)]));
  const xf = (fmt) => rec(0x00e0, Buffer.concat([u16(0), u16(fmt), Buffer.alloc(16)]));
  // SST: all but the last string in the record, the last string split in half across a CONTINUE
  const head = Buffer.concat([u32(strs.length), u32(strs.length)]);
  const last = strs[strs.length - 1], cut = Math.ceil(last.length / 2);
  const body = Buffer.concat([...strs.slice(0, -1).map(xstr), u16(last.length), Buffer.from([1]), Buffer.from(last.slice(0, cut), 'utf16le')]);
  const sst = Buffer.concat([rec(0x00fc, Buffer.concat([head, body])), rec(0x003c, Buffer.concat([Buffer.from([1]), Buffer.from(last.slice(cut), 'utf16le')]))]);
  const name = Buffer.from('이용내역', 'utf16le');
  const bsLen = 4 + 8 + name.length;
  const globalsLen = bof(5).length + xf(0).length * 2 + bsLen + sst.length + 4;
  const bs = rec(0x0085, Buffer.concat([u32(globalsLen), Buffer.from([0, 0, 4, 1]), name]));
  const cells = [];
  rows.forEach((r, ri) => r.forEach((v, ci) => {
    if (v === '' || v === null || v === undefined) return;
    if (typeof v === 'number') { const d = Buffer.alloc(14); d.writeUInt16LE(ri, 0); d.writeUInt16LE(ci, 2); d.writeUInt16LE(ci === dateCol ? 1 : 0, 4); d.writeDoubleLE(v, 6); cells.push(rec(0x0203, d)); }
    else cells.push(rec(0x00fd, Buffer.concat([u16(ri), u16(ci), u16(0), u32(idx.get(v))])));
  }));
  const eof = rec(0x000a, Buffer.alloc(0));
  let wb = Buffer.concat([bof(5), xf(0), xf(14), bs, sst, eof, bof(0x10), ...cells, eof]);
  if (wb.length < 4096) wb = Buffer.concat([wb, Buffer.alloc(4096 - wb.length)]); // keep it out of the mini stream
  // compound file: header, sector 0 = FAT, sector 1 = directory, then the Workbook stream
  const nWb = Math.ceil(wb.length / 512);
  const hdr = Buffer.alloc(512, 0);
  Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(hdr, 0);
  hdr.writeUInt16LE(0x3e, 0x18); hdr.writeUInt16LE(3, 0x1a); hdr.writeUInt16LE(0xfffe, 0x1c); hdr.writeUInt16LE(9, 0x1e); hdr.writeUInt16LE(6, 0x20);
  hdr.writeUInt32LE(1, 0x2c); hdr.writeUInt32LE(1, 0x30); hdr.writeUInt32LE(4096, 0x38);
  hdr.writeUInt32LE(0xfffffffe, 0x3c); hdr.writeUInt32LE(0xfffffffe, 0x44);
  for (let i = 0; i < 109; i++) hdr.writeUInt32LE(i === 0 ? 0 : 0xffffffff, 0x4c + i * 4);
  const fat = Buffer.alloc(512, 0xff);
  fat.writeUInt32LE(0xfffffffd, 0); fat.writeUInt32LE(0xfffffffe, 4);
  for (let i = 0; i < nWb; i++) fat.writeUInt32LE(i === nWb - 1 ? 0xfffffffe : 3 + i, (2 + i) * 4);
  const dir = Buffer.alloc(512, 0);
  const entry = (o, nm, type, child, start, size) => {
    const n = Buffer.from(nm + '\0', 'utf16le'); n.copy(dir, o); dir.writeUInt16LE(n.length, o + 0x40); dir[o + 0x42] = type; dir[o + 0x43] = 1;
    dir.writeUInt32LE(0xffffffff, o + 0x44); dir.writeUInt32LE(0xffffffff, o + 0x48); dir.writeUInt32LE(child, o + 0x4c);
    dir.writeUInt32LE(start, o + 0x74); dir.writeUInt32LE(size, o + 0x78);
  };
  entry(0, 'Root Entry', 5, 1, 0xfffffffe, 0);
  entry(128, 'Workbook', 2, 0xffffffff, 2, wb.length);
  for (const o of [256, 384]) { dir.writeUInt32LE(0xffffffff, o + 0x44); dir.writeUInt32LE(0xffffffff, o + 0x48); dir.writeUInt32LE(0xffffffff, o + 0x4c); }
  return Buffer.concat([hdr, fat, dir, wb, Buffer.alloc(nWb * 512 - wb.length)]);
}

test('xls: a real Excel 97 file is read (SST across CONTINUE, numbers, date format), and the year comes from the title', () => {
  const buf = biff8([
    ['샘플카드 2026년 01월 이용대금명세서'],
    [],
    ['이용일자', '이용카드', '이용가맹점', '이용금액', '할부', '적립'],
    ['12.30', '본인 1111', '샘플 문구점', 12000, '', ''],
    ['', '', '즉시할인', -1000, '', ''],
    ['01.04', '본인 1111', '아주 긴 이름의 샘플 클라우드 서비스 주식회사 서울 본점', 33000, '', ''],
    ['합계', '', '', 44000, '', ''],
  ]);
  assert.equal(sniff(buf), 'xls');
  const [sheet] = readXls(buf);
  assert.equal(sheet.name, '이용내역');
  assert.equal(sheet.rows[5][2], '아주 긴 이름의 샘플 클라우드 서비스 주식회사 서울 본점');
  const r = rowsToRecords(sheet.rows, {file: 'kb.xls', fileName: 'kb.xls'});
  assert.equal(r.profile.id, 'kb-card-statement');
  assert.equal(r.kind, 'card');
  assert.equal(r.records.length, 2);
  assert.equal(r.records[0].date, '2025-12-30'); // December line on a January statement
  assert.equal(r.records[0].amount, 11000); // the discount line folds into the purchase above it
  assert.equal(r.records[1].date, '2026-01-04');
  const d = readXls(biff8([['승인일자', '가맹점명', '승인금액'], [46299, '샘플', 5000]], {dateCol: 0}))[0].rows;
  assert.equal(d[1][0], '2026-10-04');
});

test('html saved as .xls (card mail): rowspan, a foreign amount on the merchant name, cancel flags, 매출 buyer names', () => {
  const html = Buffer.from('<html><head><meta charset="utf-8"></head><body><table><tr><td colspan="6">샘플카드 2026년 10월 이용대금명세서</td></tr>' +
    '<tr><th>이용일</th><th>이용카드</th><th>이용가맹점</th><th>이용금액</th><th>회차</th><th>결제금액</th></tr>' +
    '<tr><td rowspan="2">10.05</td><td>본인 2222</td><td>SAMPLE CLOUD INC,USD:28.00</td><td>39,200</td><td>1</td><td>39,200</td></tr>' +
    '<tr><td>본인 2222</td><td>샘플 꽃집</td><td>25,000</td><td>1</td><td>25,000</td></tr></table></body></html>');
  assert.equal(sniff(html), 'html');
  const [t] = readHtmlTables(html);
  const r = rowsToRecords(t.rows, {file: 'hd.xls'});
  assert.equal(r.profile.id, 'hyundai-card-mail');
  assert.equal(r.records[0].desc, 'SAMPLE CLOUD INC');
  assert.equal(r.records[0].fxCurrency, 'USD');
  assert.equal(r.records[0].fxAmount, 28);
  assert.equal(r.records[1].date, '2026-10-05'); // rowspan carried the date down
  const lotte = rowsToRecords([['이용일자', '이용시간', '이용카드', '이용가맹점', '이용금액', '취소여부'], ['2026.10.07', '10:00', '본인 3333', '샘플 식당', '18,000', 'Y'], ['2026.10.08', '11:00', '본인 3333', '샘플 식당', '9,000', 'N']], {file: 'l.xlsx'});
  assert.equal(lotte.profile.id, 'lotte-card');
  assert.deepEqual(lotte.records.map((x) => x.amount), [-18000, 9000]);
  const sales = rowsToRecords([['전자세금계산서 목록'], [], [], [], [], ['작성일자', '승인번호', '공급자사업자등록번호', '상호', '공급받는자사업자등록번호', '상호', '합계금액', '공급가액', '세액'], ['2026-10-10', '20261010-1', '123-45-67890', '샘플스튜디오', '987-65-43210', '샘플 고객사', '1,100,000', '1,000,000', '100,000']], {file: 's.xlsx', fileName: '세금계산서_매출.xlsx'});
  assert.equal(sales.profile.id, 'hometax-tax-invoice');
  assert.equal(sales.records[0].direction, 'in');
  assert.equal(sales.records[0].desc, '샘플 고객사');
});

test('bank layouts: 토스뱅크 keeps no counterparty account, 우리은행 형식 in/out, 뱅크샐러드 signed amounts', () => {
  const toss = rowsToRecords([['거래 일시', '적요', '거래 유형', '거래 기관', '계좌번호', '거래 금액', '거래 후 잔액', '메모'], ['2026.10.03 09:12:00', '샘플상회', '체크카드결제', '토스뱅크', '100012345678', '-15,000', '985,000', '']], {file: 't.xlsx', fileName: 't.xlsx'});
  assert.equal(toss.profile.id, 'tossbank');
  assert.equal(toss.records[0].direction, 'out');
  assert.equal(toss.records[0].account, undefined);
  const woori = rowsToRecords([['거래일시', '적요', '기재내용', '찾으신금액', '맡기신금액', '거래후잔액'], ['2026.10.04', '이체', '김OO', '0', '500,000', '1,500,000']], {file: 'w.xls'});
  assert.equal(woori.profile.id, 'woori-bank');
  assert.equal(woori.records[0].direction, 'in');
  const bs = rowsToRecords([['날짜', '시간', '타입', '대분류', '소분류', '내용', '금액', '화폐', '결제수단', '메모'], ['2026-10-05', '12:30', '지출', '식비', '', '샘플 분식', '-8,000', 'KRW', '샘플카드', ''], ['2026-10-06', '09:00', '지출', '쇼핑', '', '샘플 몰 환불', '12,000', 'KRW', '샘플카드', ''], ['2026-10-07', '10:00', '수입', '사업', '', '샘플 고객사', '300,000', 'KRW', '샘플은행 입출금', '']], {file: 'b.xlsx'});
  assert.equal(bs.profile.id, 'banksalad');
  assert.deepEqual(bs.records.map((x) => [x.kind, x.direction, x.amount]), [['card', 'out', 8000], ['card', 'out', -12000], ['bank', 'in', 300000]]);
  assert.equal(detectProfile(['날짜', '금액']), null);
});

test('import: an .xls that is really HTML, a real .xls, and a mail-saved .html statement all land as tables', () => {
  const ws = tmp('xls');
  cli('init', ws);
  const inbox = path.join(ws, 'inbox');
  fs.writeFileSync(path.join(inbox, '카드_10월.xls'), '<table><tr><td>이용일자</td><td>이용카드</td><td>이용가맹점</td><td>이용금액</td><td>취소여부</td><td>이용시간</td></tr><tr><td>2026.10.02</td><td>본인 4444</td><td>샘플 카페</td><td>4,500</td><td>N</td><td>09:00</td></tr></table>');
  fs.writeFileSync(path.join(inbox, '카드_9월.xls'), biff8([['이용일자', '이용카드', '이용가맹점', '이용금액', '할부'], ['2026.09.30', '본인 4444', '샘플 서점', 21000, '']]));
  fs.writeFileSync(path.join(inbox, '명세서.html'), '<meta charset="utf-8"><table><tr><th>이용일</th><th>이용카드</th><th>이용가맹점</th><th>이용금액</th><th>회차</th></tr><tr><td>2026.10.09</td><td>본인 4444</td><td>샘플 공방</td><td>7,000</td><td>1</td></tr></table>');
  const r = cli('import', '--ws', ws);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /HTML 표 · 롯데카드/);
  assert.match(r.stdout, /xls \(Excel 97\) · KB국민카드/);
  assert.match(r.stdout, /현대카드/);
  const led = JSON.parse(fs.readFileSync(path.join(ws, 'ledger', 'records.json'), 'utf8'));
  assert.equal(led.records.filter((x) => x.kind === 'card').length, 3);
});

test('세법 파일: every rule has an official source and a quote; a proposal needs official sources and an OK', async () => {
  const law = await import('../lib/law.mjs');
  const r = law.loadRules(2026);
  assert.ok(r.rules.length >= 15);
  for (const x of r.rules) {
    assert.ok(x.verified === true, x.id);
    assert.ok(x.sources.length && x.sources.every((s) => law.isOfficial(s.url)), x.id);
    assert.ok(x.quote, x.id);
  }
  for (const c of r.changes) assert.ok(c.sources.every((s) => law.isOfficial(s.url)), c.id);
  assert.equal(law.isOfficial('https://www.nts.go.kr.evil.example/x'), false);
  assert.equal(law.isOfficial('https://blog.naver.com/x'), false);
  const ws = tmp('law');
  cli('init', ws);
  const bad = {year: 2026, checked: '2026-11-27', rules: [{id: 'proof-30k', title: 't', value: 'x', sources: [{url: 'https://blog.example.com'}]}]};
  assert.equal(law.applyRules(ws, bad, {ok: true}).applied, false);
  const good = {year: 2026, checked: '2026-11-27', changes: [{id: 'n1', title: 't', before: 'a', after: 'b', sources: [{url: 'https://www.law.go.kr/x'}]}]};
  assert.equal(law.applyRules(ws, good).applied, false); // no OK yet
  assert.equal(law.applyRules(ws, good, {ok: true}).applied, true);
  assert.ok(law.loadRules(2026, {ws}).changes.some((c) => c.id === 'n1'));
  const {deadlines} = await import('../lib/calendar.mjs');
  const vat = deadlines({id: 'a', name: 'a', type: '개인일반'}, 2026).find((d) => d.key === 'vat-pre-1' || /예정/.test(d.title));
  assert.ok(vat);
});

test('savings: money without proof is summed, programs are questions with sources, never a promised amount', () => {
  const out = tmp('sv');
  cli('demo', '--out', out, '--today', '2026-11-05');
  const r = cli('savings', '2026-10', '--ws', out);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /2,090,665원 \(4건\)/);
  assert.doesNotMatch(r.stdout, /절세액|아낄 수 있|줄어듭니다|돌려받/);
  const md = fs.readFileSync(path.join(out, 'out', '2026-10', '증빙없는돈_세무사질문_2026-10.md'), 'utf8');
  assert.match(md, /세무사님이 정해요/);
  assert.ok(fs.existsSync(path.join(out, 'out', '2026-10', 'stage.html')));
});

test('gather: questions first, a checklist per business, 홈택스 vs card / bank, ticks what arrived; a bank statement PDF is kept, not read as a receipt', async () => {
  const {GATHER_QUESTIONS, gatherPlan} = await import('../lib/gather.mjs');
  assert.deepEqual(GATHER_QUESTIONS.map((q) => q.id), ['entities', 'cards', 'banks', 'pay', 'period']);
  const out = tmp('gather');
  cli('demo', '--out', out, '--today', '2026-11-05');
  let g = gatherPlan(out, '2026-10');
  const kakao = g.items.find((x) => x.what === '카카오뱅크');
  assert.equal(kakao.status, 'todo');
  assert.equal(kakao.hometax, false);
  assert.match(kakao.how, /\[고객센터\] → \[증명서 발급\] → \[거래내역서\]/);
  assert.ok(g.items.filter((x) => x.group === '홈택스').every((x) => x.hometax));
  assert.ok(g.items.some((x) => x.group === '카드사' && x.status === 'done' && /\*\*\*\*5678/.test(x.what)));
  assert.equal(g.items.find((x) => x.entity === 'lab' && x.what === '현금영수증 매입').status, 'todo');
  const before = g.done;
  // the owner drops the app statement in: it is kept as an original and the checklist ticks it
  const lines = ['카카오뱅크 거래내역서', ...Array.from({length: 6}, (_, i) => `2026.10.0${i + 1} 12:00 이체 샘플상회 10,000 990,000`)].join('\n');
  fs.writeFileSync(path.join(out, 'inbox', 'studio', '카카오뱅크_거래내역서_2026-10.txt'), lines);
  const r = cli('import', '--ws', out);
  assert.match(r.stdout, /은행 거래내역서\(PDF\)예요/);
  const led = JSON.parse(fs.readFileSync(path.join(out, 'ledger', 'records.json'), 'utf8'));
  assert.equal(led.records.filter((x) => String(x.source?.file).includes('카카오뱅크')).length, 0);
  g = gatherPlan(out, '2026-10');
  assert.equal(g.items.find((x) => x.what === '카카오뱅크').status, 'done');
  assert.equal(g.done, before + 1);
  const c = cli('gather', '2026-10', '--ws', out);
  assert.match(c.stdout, /받음 \d+ \/ \d+/);
  assert.ok(fs.existsSync(path.join(out, 'out', '2026-10', '자료체크_2026-10.md')));
  const {validateConfig} = await import('../lib/workspace.mjs');
  assert.ok(validateConfig({entities: [{id: 'a', type: '법인'}], sources: [{kind: 'card', entity: 'a', last4: '1234-5678-9012-3456'}]}).length);
});

test('dashboard: 12 months, categories, subscriptions, VAT picture, coverage, readings that only describe; offline page with a print version', async () => {
  const {dashboardData, categoryOf, recurring, josa, monthsBack} = await import('../lib/dashboard.mjs');
  assert.deepEqual(monthsBack('2026-02', 3), ['2025-12', '2026-01', '2026-02']);
  assert.equal(categoryOf({account_suggest: '지급수수료(소프트웨어·구독)'}), '소프트웨어·구독');
  assert.equal(categoryOf({kind: 'bank'}), '계좌이체 (분류 전)');
  assert.equal(josa('외주', '이', '가'), '외주가');
  assert.equal(josa('임차료', '이', '가'), '임차료가');
  assert.equal(josa('광고비', '은', '는'), '광고비는');
  assert.equal(josa('식당', '이', '가'), '식당이');
  // recurring: same amount every month for 3+ of the last 6 months; a changing amount is not a subscription
  const months = monthsBack('2026-10', 12);
  const row = (m, desc, amount) => ({month: m, date: m + '-05', desc, amount, entity: 'a', entityName: 'A', method: '카드', cat: 'x'});
  const rows = [...months.slice(-6).map((m) => row(m, 'TOOL INC', 20000)), ...months.slice(-6).map((m, i) => row(m, '주유소', 30000 + i * 9000))];
  const subs = recurring(rows, months, {today: '2026-11-01'});
  assert.deepEqual(subs.map((s) => s.name), ['TOOL INC']);
  assert.equal(subs[0].next, '2026-11-05');
  assert.equal(subs[0].dday, 4);

  const out = tmp('dash');
  cli('demo', '--out', out, '--today', '2026-11-05');
  const D = dashboardData(out, '2026-10', {today: '2026-11-05'});
  assert.deepEqual(Object.keys(D.scopes), ['all', 'studio', 'lab']);
  const A = D.scopes.all;
  assert.equal(A.months.length, 12);
  assert.equal(A.months[0], '2025-11');
  assert.ok(A.monthly.every((m) => m.total > 0), 'every month has spending in the sample');
  assert.equal(Math.round(A.cats.reduce((n, x) => n + x.amount, 0)), Math.round(A.kpi.total));
  assert.equal(Math.round(D.scopes.studio.kpi.total + D.scopes.lab.kpi.total), Math.round(A.kpi.total));
  assert.ok(A.subs.some((s) => s.name === 'CLOUDNOTE INC' && s.foreign) && A.subs.some((s) => s.name === '사무실 임대료'));
  assert.ok(!A.subs.some((s) => /GS칼텍스|스타벅스/.test(s.name)), 'changing amounts are not subscriptions');
  for (const v of A.vat) assert.equal(v.net, v.sales - v.invoices - v.cardCash);
  assert.match(A.vat.find((v) => v.entity === 'lab').period, /4분기 \(10월 자료\)/);
  assert.ok(A.coverage.every((c) => c.pct >= 0 && c.pct <= 100));
  assert.equal(A.kpi.missedCount, 4);
  assert.match(A.read.cat, /^이번 달은 외주 항목이 2,200,000원\(45\.7%\)으로 가장 커요\. 외주는 지난달보다 850,000원 늘었어요/);
  assert.match(A.read.trend, /지난달보다 [\d,]+원\([\d.]+%\) 늘었어요/);
  for (const r of Object.values(A.read).flat()) assert.doesNotMatch(r, /하세요|줄이|아끼|절세|절약/);
  const page = fs.readFileSync(path.join(out, 'out', '2026-10', '대시보드_2026-10.html'), 'utf8');
  assert.ok(!/<script[^>]+src=/i.test(page) && page.includes('인쇄용 밝게') && page.includes('@media print') && page.includes('가상 예시 데이터'));
  assert.ok(fs.readFileSync(path.join(out, 'out', '2026-10', 'index.html'), 'utf8').includes('대시보드_2026-10.html'));
  const r = cli('dashboard', '2026-10', '--ws', out, '--today', '2026-11-05');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /매달 나가는 결제 7개/);
});

// ---- v0.5: onboarding (`setup`), KakaoBank PDF & new bank/card/global parsers, photo/ceremony OCR, dual-entity & `strategy` ----

test('v0.5 setup: onboarding interview JSON, dual-kr preset, custom answers, global non-KR mode', async () => {
  const ask = cli('setup', '--ask', '--json');
  assert.equal(ask.status, 0, ask.stderr);
  const meta = JSON.parse(ask.stdout);
  assert.equal(meta.questions.length, 10);
  for (const id of ['country', 'entities', 'dual_relation', 'cards', 'banks', 'pay_and_photos', 'foreign_platforms', 'tax_profile', 'browser', 'period']) {
    assert.ok(meta.questions.some((q) => q.id === id), id);
  }
  const ws1 = tmp('setup-dual');
  const p = cli('setup', ws1, '--preset', 'dual-kr');
  assert.equal(p.status, 0, p.stderr);
  const cfg1 = JSON.parse(fs.readFileSync(path.join(ws1, 'accountant.json'), 'utf8'));
  assert.equal(cfg1.country, 'KR');
  assert.equal(cfg1.browser, 'eldo');
  assert.equal(cfg1.dualEntity.enabled, true);
  assert.ok(fs.existsSync(path.join(ws1, 'inbox', 'solo', 'photos')));
  assert.ok(fs.existsSync(path.join(ws1, 'inbox', 'corp', 'mail')));

  const ws2 = tmp('setup-ans');
  const ans = {
    country: 'KR',
    ownerName: '김대표',
    browser: 'eldo',
    entities: [
      {id: 'solo', name: '김대표 스튜디오', type: '개인일반'},
      {id: 'corp', name: '주식회사 테스트랩', type: '법인'},
    ],
    dualEntity: {enabled: true, intercompanyBilling: true, directorSalaryAnnual: 48000000, singleShareholder: true},
    sources: [
      {kind: 'card', entity: 'solo', company: 'KB국민카드', last4: '1234', hometax: true},
      {kind: 'bank', entity: 'solo', company: '카카오뱅크', last4: '4567'},
      {kind: 'card', entity: 'corp', company: '현대카드', last4: '9876'},
    ],
    foreignPlatforms: ['YouTube AdSense', 'Stripe'],
  };
  const r2 = cli('setup', ws2, '--answers', JSON.stringify(ans));
  assert.equal(r2.status, 0, r2.stderr);
  const cfg2 = JSON.parse(fs.readFileSync(path.join(ws2, 'accountant.json'), 'utf8'));
  assert.deepEqual(cfg2.entities[0].cards, ['1234']);
  assert.deepEqual(cfg2.entities[0].accounts, ['4567']);
  assert.equal(cfg2.entities[1].profile.directorSalary, 48000000);
  assert.ok(cfg2.sources.some((s) => s.kind === 'platform' && s.company === 'Stripe'));

  // Non-KR global workspace: gather skips Korean 홈택스 cleanly
  const ws3 = tmp('setup-us');
  assert.equal(cli('setup', ws3, '--preset', 'global').status, 0);
  const {gatherPlan} = await import('../lib/gather.mjs');
  const g3 = gatherPlan(ws3, '2026-10');
  assert.ok(!g3.items.some((x) => x.group === '홈택스'), 'non-KR workspace does not ask for Korean 홈택스');
  assert.ok(g3.items.some((x) => x.group === '해외매출'));
});

test('v0.5 KakaoBank PDF statement parser & new bank/card/global CSV profiles', async () => {
  const {parseBankStatementText} = await import('../lib/bankpdf.mjs');
  const kakaoText = [
    '카카오뱅크 거래내역서 (국문)',
    '계좌번호 : 3333-01-9874567',
    '거래일시  구분  거래금액  거래 후 잔액  거래구분  내용',
    '2026.10.02 09:15:22  출금  -45,000  1,955,000  체크카드결제  샘플카페 강남',
    '2026.10.05 14:20:00  입금  +2,200,000  4,155,000  일반입금  샘플고객사',
    '2026.10.08 18:10:05',
    '출금  -110,000  4,045,000  타행이체  디자인랩',
    '본 증명서는 카카오뱅크에서 발급하였습니다.',
  ].join('\n');
  const bp = parseBankStatementText(kakaoText, {file: 'inbox/카카오뱅크_거래내역서_2026-10.pdf', fileName: '카카오뱅크_거래내역서_2026-10.pdf'});
  assert.equal(bp.parsed, true);
  assert.equal(bp.bank, '카카오뱅크');
  assert.equal(bp.account, '****4567');
  assert.equal(bp.records.length, 3);
  assert.deepEqual(bp.records.map((r) => [r.date, r.direction, r.amount, r.desc]), [
    ['2026-10-02', 'out', 45000, '샘플카페 강남'],
    ['2026-10-05', 'in', 2200000, '샘플고객사'],
    ['2026-10-08', 'out', 110000, '디자인랩'],
  ]);

  // End-to-end import + package keeps original file while indexing real rows
  const ws = tmp('kakaopdf');
  cli('setup', ws, '--preset', 'solo-kr');
  fs.writeFileSync(path.join(ws, 'inbox', '카카오뱅크_거래내역서_2026-10.txt'), kakaoText);
  const imp = cli('import', '--ws', ws);
  assert.equal(imp.status, 0, imp.stderr);
  assert.match(imp.stdout, /카카오뱅크 거래내역서 \(3줄 파싱/);
  const led = JSON.parse(fs.readFileSync(path.join(ws, 'ledger', 'records.json'), 'utf8'));
  assert.equal(led.records.filter((r) => r.kind === 'bank').length, 3);

  // New tables.mjs layouts
  const kbCsv = rowsToRecords([['거래일시', '구분', '거래금액', '거래 후 잔액', '내용'], ['2026.10.03 10:00', '출금', '-12,000', '988,000', '샘플식당']], {file: 'kakao.csv'});
  assert.equal(kbCsv.profile.id, 'kakaobank');
  assert.equal(kbCsv.records[0].direction, 'out');
  const stripe = rowsToRecords([['created', 'amount', 'currency', 'type', 'description'], ['2026-10-10', '199.00', 'usd', 'payout', 'Stripe Payout']], {file: 'stripe.csv'});
  assert.equal(stripe.profile.id, 'stripe-payouts');
  assert.equal(stripe.records[0].foreign, true);
  assert.equal(stripe.records[0].currency, 'USD');
  const sam = rowsToRecords([['승인일자', '가맹점명', '승인금액', '카드번호', '취소여부'], ['2026.10.04', '샘플장비', '150,000', '1234-****-****-5678', 'N']], {file: 'samsung.xlsx'});
  assert.equal(sam.profile.id, 'samsung-card');
});

test('v0.5 receipt photo OCR fields (가맹점명, 이체금액, 부가세) & 경조사 청첩장 proof', () => {
  const paper = extractReceipt('신용카드 매출전표\n가맹점명: 샘플 로스터리 강남\n승인일시: 2026-10-12 13:20\n부가세: 1,682원\n승인금액: 18,500원\n승인번호: 99887766');
  assert.equal(paper.issuer, '샘플 로스터리 강남');
  assert.equal(paper.amount, 18500);
  assert.equal(paper.vat, 1682);
  assert.equal(paper.date, '2026-10-12');

  const xfer = extractReceipt('카카오뱅크 이체 확인증\n받는 분: 샘플디자인\n이체일시 2026.10.14 11:00\n이체금액 330,000원');
  assert.equal(xfer.issuer, '샘플디자인');
  assert.equal(xfer.amount, 330000);

  const wed = extractReceipt('모바일 청첩장\n저희 두 사람이 결혼합니다\n예식일시: 2026년 10월 18일 토요일\n샘플웨딩홀 3층');
  assert.equal(wed.ceremony, true);
  assert.equal(wed.date, '2026-10-18');
  assert.equal(wed.amount, null);

  // Ceremony file in inbox gets preserved in 02_증빙 inside package
  const ws = tmp('ceremony');
  cli('setup', ws, '--preset', 'solo-kr');
  fs.writeFileSync(path.join(ws, 'inbox', 'photos', '거래처_청첩장.txt'), '모바일 청첩장\n결혼합니다\n2026년 10월 18일\n샘플웨딩홀');
  fs.writeFileSync(path.join(ws, 'inbox', '은행_2026-10.csv'), '거래일시,적요,출금액,입금액,잔액\n2026-10-18,거래처 축의금,200000,0,800000\n');
  assert.equal(cli('import', '--ws', ws).status, 0);
  const pk = cli('package', '2026-10', '--entity', 'solo', '--ws', ws);
  assert.equal(pk.status, 0, pk.stderr + pk.stdout);
  const evFiles = fs.readdirSync(path.join(ws, 'out', '세무사_전달_내_개인사업자_2026-10', '02_증빙')).map((f) => f.normalize('NFC'));
  assert.ok(evFiles.some((f) => f.startsWith('경조사증빙_')), 'ceremony proof copied into 02_증빙/');
});

test('v0.5 dual-entity precision engine: 개인↔법인 세금계산서 대조, 가지급금 감지, 해외 영세율, strategy & ELDO helper', async () => {
  const ws = tmp('dual');
  const ans = {
    country: 'KR',
    ownerName: '김대표',
    browser: 'eldo',
    entities: [
      {id: 'solo', name: '김대표 스튜디오', type: '개인일반', about: '1인 영상·콘텐츠 제작', accounts: ['1111'], profile: {industryGroup: '다', lastYearRevenue: 95000000, yellowUmbrella: false, irpPension: false, foreignRevenue: true}},
      {id: 'corp', name: '주식회사 넥스트랩', type: '법인', about: 'AI 소프트웨어 SaaS', accounts: ['2222'], profile: {singleShareholder: true, directorSalary: 48000000, rdLab: true, businessVehicle: true, foreignRevenue: true}},
    ],
    dualEntity: {enabled: true, intercompanyBilling: true, directorSalaryAnnual: 48000000, singleShareholder: true},
    foreignPlatforms: ['YouTube AdSense', 'Stripe'],
  };
  assert.equal(cli('setup', ws, '--answers', JSON.stringify(ans)).status, 0);

  // 1) Matched intercompany deal: solo -> corp 2,200,000 (sales TI + purchase TI + actual bank transfers)
  // 2) Unmatched intercompany deal: solo -> corp 1,100,000 (sales TI only, missing purchase TI & transfer!)
  fs.writeFileSync(path.join(ws, 'inbox', 'solo', '홈택스_세금계산서_매출_2026-10.csv'),
    '작성일자,승인번호,공급자사업자등록번호,상호,공급받는자사업자등록번호,상호,공급가액,세액,합계금액\n' +
    '2026-10-10,20261010-1,111-22-33333,김대표 스튜디오,444-55-66666,주식회사 넥스트랩,2000000,200000,2200000\n' +
    '2026-10-20,20261020-2,111-22-33333,김대표 스튜디오,444-55-66666,주식회사 넥스트랩,1000000,100000,1100000\n');
  fs.writeFileSync(path.join(ws, 'inbox', 'corp', '홈택스_세금계산서_매입_2026-10.csv'),
    '작성일자,승인번호,공급자사업자등록번호,상호,공급받는자사업자등록번호,상호,공급가액,세액,합계금액\n' +
    '2026-10-10,20261010-1,111-22-33333,김대표 스튜디오,444-55-66666,주식회사 넥스트랩,2000000,200000,2200000\n');

  // Solo bank: receives 2,200,000 from corp + YouTube AdSense foreign payout
  fs.writeFileSync(path.join(ws, 'inbox', 'solo', '은행_개인_2026-10.csv'),
    '계좌번호: 110-111-111111\n거래일자,내용,출금액,입금액,잔액\n' +
    '2026-10-12,주식회사 넥스트랩,0,2200000,5200000\n' +
    '2026-10-22,GOOGLE ADSENSE YOUTUBE,0,3500000,8700000\n');

  // Corp bank: pays 2,200,000 to solo (matches TI), pays 4,000,000 to 김대표 급여 (labeled payroll -> no 가지급금 flag),
  // AND transfers 5,000,000 to 김대표 (unlabeled -> triggers DIRECTOR_DRAW_RISK!)
  fs.writeFileSync(path.join(ws, 'inbox', 'corp', '은행_법인_2026-10.csv'),
    '계좌번호: 220-222-222222\n거래일자,내용,출금액,입금액,잔액\n' +
    '2026-10-12,김대표 스튜디오,2200000,0,17800000\n' +
    '2026-10-25,김대표 급여,4000000,0,13800000\n' +
    '2026-10-27,김대표,5000000,0,8800000\n');

  assert.equal(cli('import', '--ws', ws).status, 0);
  const {close} = await import('../lib/report.mjs');
  const c = close(ws, '2026-10', {today: '2026-11-05'});

  assert.equal(c.intercompany.invoices.length, 2);
  assert.equal(c.intercompany.invoices.filter((x) => x.status === 'matched').length, 1);
  assert.equal(c.intercompany.invoices.filter((x) => x.status === 'one_sided').length, 1);
  assert.equal(c.flagCount.INTERCO_MATCHED, 2); // sales + purchase both marked matched
  assert.equal(c.flagCount.INTERCO_UNMATCHED, 1);
  assert.equal(c.flagCount.DIRECTOR_DRAW_RISK, 1); // only the unlabeled 5M draw, NOT the labeled 4M 급여!
  assert.equal(c.flagCount.FOREIGN_INCOME_ZERO_VAT, 1);

  // Corp bank spend counts the matched 2,200,000 intercompany invoice payment as real expense, not INTERNAL
  const corpSum = c.summary.find((s) => s.entity === 'corp');
  const soloSum = c.summary.find((s) => s.entity === 'solo');
  assert.equal(corpSum.bank, 2200000);
  assert.equal(soloSum.income, 2200000 + 3500000);

  // Strategy CLI & output checks
  const stRes = cli('strategy', '2026-10', '--ws', ws, '--today', '2026-11-05');
  assert.equal(stRes.status, 0, stRes.stderr);
  for (const w of ['개인사업자 + 1인 법인 동시 대표', '개인+법인 3대 소득 채널 점검', '법인→대표', '해외 매출 영세율', '연구·인력개발비']) {
    assert.ok(stRes.stdout.includes(w), w);
  }
  assert.doesNotMatch(stRes.stdout, /절세액|아낄 수 있|줄어듭니다|돌려받|절세 보장|무조건|확실히/);
  const stMd = fs.readFileSync(c.strategyMd, 'utf8');
  assert.match(stMd, /상법 제398조/);
  assert.match(stMd, /법인세법 제52조/);
  assert.match(stMd, /국민건강보험법 제69조/);
  assert.match(stMd, /부가가치세법 제24조/);

  // Package includes 05_절세전략_세무사질문.md and passes privacy scan
  const pk = cli('package', '2026-10', '--entity', 'corp', '--ws', ws);
  assert.equal(pk.status, 0, pk.stderr + pk.stdout);
  assert.ok(fs.existsSync(path.join(ws, 'out', '세무사_전달_주식회사_넥스트랩_2026-10', '05_절세전략_세무사질문.md')));

  // ELDO handoff script generator (real ELDO taskSpace + task.askHuman + task.done API) & company shortcut
  const {handoffScript, hometaxEldoScript, mailEldoScript, cfoSuiteEldoScript} = await import('../lib/eldo.mjs');
  const sc = handoffScript({siteName: '홈택스', url: 'https://www.hometax.go.kr', spaceName: 'accountant-hometax', stopMessage: '로그인은 직접 해 주세요'});
  assert.match(sc, /taskSpace/);
  assert.match(sc, /task\.askHuman/);
  assert.match(sc, /task\.done/);
  assert.match(hometaxEldoScript({period: '2026-10', entityName: '샘플스튜디오', entityId: 'solo'}), /hometax\.go\.kr/);
  assert.match(mailEldoScript({period: '2026-10', provider: 'gmail'}), /mail\.google\.com/);
  assert.match(cfoSuiteEldoScript({period: '2026-10', cfoHtml: '/tmp/a.html', deskHtml: '/tmp/b.html'}), /task\.plan/);
  const kbHand = cli('handoff', 'kb');
  assert.equal(kbHand.status, 0);
  assert.match(kbHand.stdout, /KB국민카드 로그인은 직접 해요/);
  const eldoHelp = cli('eldo');
  assert.equal(eldoHelp.status, 0);
  assert.match(eldoHelp.stdout, /eldo sheets/);
});

// ---- v0.6: Google Sheets + ELDO workbook with live formulas & Apps Script charts + AI CFO Executive Report ----

test('v0.6 xlsx formulas & Google Sheets 8-tab workbook + Apps Script auto-charts + ELDO script', async () => {
  // Formula cell serialization in xlsx.mjs
  const fBuf = writeXlsx([{name: '요약', rows: [['항목', '값'], ['A', 100], ['B', 200], [{v: '합계', bold: true}, {f: 'SUM(B2:B3)', v: 300, bold: true}]]}], {theme: 'sheets'});
  const z = readZip(fBuf);
  const xml = z.get('xl/worksheets/sheet1.xml').toString('utf8');
  assert.match(xml, /<f>SUM\(B2:B3\)<\/f><v>300<\/v>/);
  const back = readXlsx(fBuf);
  assert.equal(back[0].rows[3][1], '300');

  // End-to-end Google Sheets pack on demo
  const out = tmp('sheets');
  assert.equal(cli('demo', '--out', out, '--today', '2026-11-05').status, 0);
  const sh = cli('sheets', '2026-10', '--ws', out, '--today', '2026-11-05');
  assert.equal(sh.status, 0, sh.stderr);
  assert.match(sh.stdout, /8개 탭/);
  assert.match(sh.stdout, /개인정보 스캔 PASS/);
  const xlsxPath = path.join(out, 'out', '2026-10', '구글시트용_2026-10.xlsx');
  const gsPath = path.join(out, 'out', '2026-10', '구글시트_자동차트_2026-10.gs');
  const aioPath = path.join(out, 'out', '2026-10', '구글시트_올인원_2026-10.gs');
  assert.ok(fs.existsSync(xlsxPath));
  assert.ok(fs.existsSync(gsPath));
  assert.ok(fs.existsSync(aioPath));
  const parsed = readXlsx(fs.readFileSync(xlsxPath));
  assert.deepEqual(parsed.map((s) => s.name), ['01_경영요약', '02_12개월_흐름', '03_카테고리별', '04_부가세_구독', '05_개인법인_전략', '06_지출원장', '07_수입원장', '08_확인필요']);
  const gs = fs.readFileSync(gsPath, 'utf8');
  assert.match(gs, /buildConnectAiDashboardCharts/);
  assert.match(gs, /Charts\.ChartType\.COMBO/);
  assert.match(gs, /Charts\.ChartType\.PIE/);
  assert.match(gs, /00_대시보드/);
  const aio = fs.readFileSync(aioPath, 'utf8');
  assert.match(aio, /buildConnectAiAllInOne/);
  assert.match(aio, /CONNECT_AI_DATA/);
  assert.match(aio, /=SUM\(/);

  // ELDO cloud hand-off requires explicit --yes confirmation
  const guard = cli('sheets', '2026-10', '--ws', out, '--eldo');
  assert.equal(guard.status, 0);
  assert.match(guard.stdout, /--eldo --yes/);
  const {googleSheetsEldoScript} = await import('../lib/sheets.mjs');
  const eldoCode = googleSheetsEldoScript({period: '2026-10', title: '테스트 시트', xlsxPath, gsPath, allInOnePath: aioPath});
  assert.match(eldoCode, /sheets\.new/);
  assert.match(eldoCode, /#docs-extensions-menu/);
  assert.match(eldoCode, /Apps Script/);
  assert.match(eldoCode, /task\.askHuman/);
  assert.match(eldoCode, /task\.done/);
});

test('v0.6 AI CFO Executive Report: readiness score, anomaly radar, offline charts, 2026 interactive simulator', async () => {
  const out = tmp('cfo');
  assert.equal(cli('demo', '--out', out, '--today', '2026-11-05').status, 0);
  const r = cli('cfo', '2026-10', '--ws', out, '--today', '2026-11-05');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /AI CFO 경영 리포트/);
  assert.match(r.stdout, /완성도 \d+\/100/);
  assert.match(r.stdout, /AI 이상 지출 · 증빙 우선 감지/);
  const htmlPath = path.join(out, 'out', '2026-10', '경영리포트_2026-10.html');
  assert.ok(fs.existsSync(htmlPath));
  const html = fs.readFileSync(htmlPath, 'utf8');
  assert.ok(!/<script[^>]+src=/i.test(html), 'CFO report works 100% offline');
  assert.match(html, /window\.__CFO__=/);
  assert.match(html, /2026 공식 세율 구간 참고 시뮬레이터/);
  assert.match(html, /국민건강보험법 제69조/);
  assert.match(html, /특수관계인 감사 보드/);
  assert.match(html, /A4 PDF 인쇄/);
  assert.match(html, /구글시트용_2026-10\.xlsx/);
  assert.match(html, /가상 예시 데이터/);
  assert.match(html, /--bg:#FFFFFF/);
  assert.doesNotMatch(html, /CONNECT AI LAB/);
  assert.doesNotMatch(html, /절세액|아낄 수 있|줄어듭니다|돌려받|절세 보장|무조건|확실히/);
  assert.ok(!html.includes(os.homedir()) && !html.includes(out), 'no personal paths in CFO report');
});
