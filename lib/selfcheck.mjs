// `selfcheck`: run the whole demo in a temporary folder and check the things that must always hold.
// Counts match the rows they count, packages pass the privacy scan, no file or line shows your computer's user name.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {runDemo} from './demo.mjs';
import {readXlsx} from './xlsx.mjs';
import {readZip} from './zip.mjs';
import {walk} from './workspace.mjs';
import {scanFolder} from './privacy.mjs';
import {shown} from './show.mjs';
import {BOTTOM_LINE, READ_ME_LINE} from './report.mjs';
import {loadRules, isOfficial} from './law.mjs';

export async function selfcheck({log = console.log, keep = false} = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acct-selfcheck-'));
  const lines = [];
  const res = [];
  const ok = (cond, what, detail = '') => { res.push({ok: !!cond, what, detail}); };
  try {
    const r = await runDemo(path.join(tmp, 'demo'), {log: (l) => lines.push(l), today: '2026-11-05'});
    const c = r.close;
    ok(r.imp.added > 0 && r.imp.notes.length === 0, `import: ${r.imp.added} rows, no unreadable files`, r.imp.notes.join('; '));
    const html = fs.readFileSync(c.html, 'utf8');
    const head = (id) => Number((new RegExp(`id="${id}">[^<]*<span class="n">(\\d+)`).exec(html) || [])[1]);
    const chkRows = (html.match(/class="row chk-row /g) || []).length;
    const missRows = (html.match(/class="row miss-row"/g) || []).length;
    ok(head('check') === chkRows && chkRows === c.checkRows.length, `page: 확인할 것 heading ${head('check')} = ${chkRows} rows`);
    ok(head('missing') === missRows && missRows === c.missing.length, `page: 빠진 자료 heading ${head('missing')} = ${missRows} rows`);
    const tileCheck = Number((/확인할 것<\/div><div class="tn"><span class="cu" data-to="\d+">(\d+)/.exec(html) || [])[1]);
    ok(tileCheck === chkRows, `page: top tile ${tileCheck} = ${chkRows} rows`);
    ok(html.includes(BOTTOM_LINE), 'page: says the 세무사 makes the final call');
    const x = readXlsx(fs.readFileSync(c.xlsx));
    const sheet = x.find((s) => s.name === '확인필요');
    const styles = (f) => readZip(fs.readFileSync(f)).get('xl/styles.xml')?.toString('utf8') || '';
    ok(/FF0A0908/.test(styles(c.xlsx)) && !/FF0A0908/.test(styles(c.xlsxPrint)) && fs.existsSync(c.xlsxPrint), 'xlsx: black × gold for the screen, a white copy for print');
    const rules = loadRules(2026);
    const badRules = rules.rules.filter((x) => !x.verified || !x.sources.length || !x.sources.every((s) => isOfficial(s.url)));
    ok(badRules.length === 0, `세법 파일: ${rules.rules.length} rules, each with an official source`, badRules.map((x) => x.id).join(', '));
    const sv = c.savings;
    ok(sv.total === sv.missed.reduce((n, m) => n + m.rows.reduce((a, x) => a + x.amount, 0), 0) && sv.programs.every((p) => p.question && p.sources.length), `증빙 없는 돈: ${sv.count}건 add up, every program is a question with a source`);
    const st = c.strategy;
    const stMd = c.strategyMd && fs.existsSync(c.strategyMd) ? fs.readFileSync(c.strategyMd, 'utf8') : '';
    ok(st && st.dualPlaybook && stMd && st.opportunities.every((o) => o.question && o.sources.every((s) => isOfficial(s.url))) && !/절세액|아낄 수 있|줄어듭니다|돌려받|절세 보장|무조건|확실히/.test(stMd), `strategy: dual-entity playbook + ${st.opportunities.length} sourced checks, no promised savings`);
    const stage = r.stage && fs.existsSync(r.stage.file) ? fs.readFileSync(r.stage.file, 'utf8') : '';
    const nScenes = (stage.match(/S\.push\(\{id:'/g) || []).length;
    ok(/window\.__stage/.test(stage) && stage.includes('가상 예시 데이터') && nScenes === 10, `stage: ${nScenes} scenes built, marked as sample data`);
    // dashboard: offline (no script from the web), every chart has a reading, the numbers add up, readings never advise
    const dh = c.dashboard && fs.existsSync(c.dashboard) ? fs.readFileSync(c.dashboard, 'utf8') : '';
    const D = JSON.parse((/window\.__DASH__=(\{.*?\});<\/script>/s.exec(dh) || [])[1] || 'null');
    const A = D?.scopes?.all;
    const add = (o) => Object.values(o).reduce((n, v) => n + v, 0);
    const sums = A && A.monthly.every((m) => Math.round(add(m.byMethod)) === Math.round(m.total) && Math.round(add(m.byEntity)) === Math.round(m.total)) && Math.round(A.cats.reduce((n, x) => n + x.amount, 0)) === Math.round(A.kpi.total) && Math.round(A.fixed.fixed + A.fixed.variable) === Math.round(A.kpi.total);
    const reads = A ? Object.values(A.read).flat() : [];
    ok(dh && !/<script[^>]+src=/i.test(dh) && /echarts/.test(dh) && D.sample && A.months.length === 12 && sums && reads.length >= 11 && reads.every((x) => x && !/하세요|줄이|아끼|절세|절약/.test(x)),
      `dashboard: offline, 12 months, totals add up, ${reads.length} readings that only describe`);
    const ch = c.cfoReport && fs.existsSync(c.cfoReport) ? fs.readFileSync(c.cfoReport, 'utf8') : '';
    ok(ch && !/<script[^>]+src=/i.test(ch) && /window\.__CFO__/.test(ch) && /가상 예시 데이터/.test(ch) && !/절세액|아낄 수 있|줄어듭니다|돌려받|절세 보장|무조건|확실히/.test(ch), 'cfo report: offline executive report with 2026 simulator, no promised savings');
    const shOk = c.sheetsXlsx && fs.existsSync(c.sheetsXlsx) && c.sheetsGs && fs.existsSync(c.sheetsGs) && c.sheetsAllInOneGs && fs.existsSync(c.sheetsAllInOneGs) && (c.sheetsMeta?.formulaCount || 0) >= 10 && !(c.sheetsMeta?.leaks?.length);
    ok(shOk, `google sheets pack: ${c.sheetsMeta?.tabCount || 0} tabs, ${c.sheetsMeta?.formulaCount || 0} live formulas + ELDO all-in-one Apps Script, privacy PASS`);
    ok(sheet && sheet.rows.length - 1 === c.checkRows.length, `xlsx: 확인필요 sheet has the same ${c.checkRows.length} rows`);
    for (const p of r.pkgs) {
      const z = p.zip ? readZip(fs.readFileSync(p.zip)) : null;
      ok(p.zip && !p.leaks.length && z.size === p.files, `package ${path.basename(p.dir)}: zip with ${p.files} files, privacy PASS`);
      const readme = fs.readFileSync(path.join(p.dir, '00_읽어주세요.md'), 'utf8');
      ok(readme.includes(READ_ME_LINE) && !/보냈어요|제출했어요|신고했어요/.test(readme), `package ${path.basename(p.dir)}: readme says it was not sent`);
    }
    const hits = scanFolder(path.join(tmp, 'demo', 'out')).filter((h) => !/02_증빙|03_원본자료/.test(h.file));
    ok(hits.length === 0, 'privacy: no full card or resident numbers in what was written');
    const home = os.homedir();
    const user = path.basename(home);
    const leaky = walk(path.join(tmp, 'demo', 'out')).filter((f) => /\.(html|md|csv|ics)$/i.test(f)).filter((f) => { const t = fs.readFileSync(f, 'utf8'); return t.includes(home) || t.includes(tmp) || (user.length > 3 && t.includes('/' + user + '/')); });
    ok(leaky.length === 0, 'outputs: no full path or user name inside any page, sheet or note', leaky.map((f) => path.basename(f)).join(', '));
    const said = lines.join('\n') + '\n' + shown(c.html) + '\n' + shown(path.join(home, 'x'));
    ok(!said.includes(home) && !(user.length > 3 && said.includes('/' + user)), 'terminal: paths are shown relative or with ~');
    const ics = fs.readFileSync(r.ics, 'utf8');
    ok((ics.match(/BEGIN:VEVENT/g) || []).length > 0 && (ics.match(/BEGIN:VEVENT/g) || []).length === (ics.match(/END:VEVENT/g) || []).length, `calendar: ${(ics.match(/BEGIN:VEVENT/g) || []).length} dates in the .ics`);
  } catch (e) {
    ok(false, 'demo ran', e.message);
  } finally {
    if (!keep) fs.rmSync(tmp, {recursive: true, force: true});
  }
  for (const x of res) log(`  ${x.ok ? 'ok ' : 'FIX'}  ${x.what}${x.detail && !x.ok ? '  (' + x.detail + ')' : ''}`);
  const bad = res.filter((x) => !x.ok).length;
  log('');
  log(bad ? `  ${bad} check(s) failed.` : `  PASS  ${res.length} checks`);
  return {pass: !bad, results: res};
}
