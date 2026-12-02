// Read and write .xlsx without dependencies (Office Open XML: a zip of XML files).
// Reading: every sheet as rows of strings (dates come back as yyyy-mm-dd when the cell is formatted as a date).
// Writing: sheets of strings and numbers, a bold header row, frozen first row, column widths.
import {readZip, writeZip} from './zip.mjs';

const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

function colIndex(ref) {
  const m = /^([A-Z]+)/.exec(ref);
  let n = 0;
  for (const ch of m ? m[1] : 'A') n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
export function colName(i) {
  let s = '';
  for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}
const DATE_FMT_IDS = new Set([14, 15, 16, 17, 22, 27, 30, 36, 45, 46, 47, 50, 57]);
function serialToDate(v, d1904 = false) {
  const ms = Math.round((Number(v) + (d1904 ? 1462 : 0) - 25569) * 86400000);
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  const day = `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
  return d.getUTCHours() || d.getUTCMinutes() ? `${day} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}` : day;
}

export function readXlsx(buf) {
  const z = readZip(buf);
  const text = (n) => (z.get(n) ? z.get(n).toString('utf8') : '');
  const shared = [];
  for (const si of text('xl/sharedStrings.xml').match(/<si>[\s\S]*?<\/si>/g) || []) shared.push(unxml((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<t[^>]*>|<\/t>/g, '')).join('')));
  // which style indexes are dates
  const styles = text('xl/styles.xml');
  const customDate = new Set();
  for (const m of styles.matchAll(/<numFmt [^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)) if (/[yd]/i.test(m[2].replace(/\[[^\]]*\]|"[^"]*"/g, ''))) customDate.add(+m[1]);
  const xfs = ((styles.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/) || [])[1] || '').match(/<xf [^>]*>/g) || [];
  const dateStyle = xfs.map((xf) => { const id = +((/numFmtId="(\d+)"/.exec(xf) || [])[1] || 0); return DATE_FMT_IDS.has(id) || customDate.has(id); });
  // sheet names in order
  const wb = text('xl/workbook.xml'), rels = text('xl/_rels/workbook.xml.rels');
  const d1904 = /date1904="(1|true)"/.test(wb);
  const sheets = [];
  for (const m of wb.matchAll(/<sheet [^>]*name="([^"]*)"[^>]*r:id="([^"]*)"/g)) {
    const target = (new RegExp(`Id="${m[2]}"[^>]*Target="([^"]*)"`).exec(rels) || new RegExp(`Target="([^"]*)"[^>]*Id="${m[2]}"`).exec(rels) || [])[1];
    if (target) sheets.push({name: unxml(m[1]), file: target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '')});
  }
  if (!sheets.length) for (const n of z.keys()) if (/^xl\/worksheets\/sheet\d+\.xml$/.test(n)) sheets.push({name: n.match(/sheet\d+/)[0], file: n});
  return sheets.map(({name, file}) => {
    const rows = [];
    for (const rm of text(file).matchAll(/<row[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const row = [];
      for (const cm of (rm[1] || '').matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cm[1], inner = cm[2] || '';
        const ref = (/r="([A-Z]+\d+)"/.exec(attrs) || [])[1];
        const t = (/t="(\w+)"/.exec(attrs) || [])[1];
        const s = +((/s="(\d+)"/.exec(attrs) || [])[1] || 0);
        const v = (/<v>([\s\S]*?)<\/v>/.exec(inner) || [])[1];
        let val = '';
        if (t === 's') val = shared[+v] ?? '';
        else if (t === 'inlineStr') val = unxml((inner.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map((x) => x.replace(/<t[^>]*>|<\/t>/g, '')).join(''));
        else if (t === 'str' || t === 'e') val = unxml(v || '');
        else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
        else if (v != null) val = dateStyle[s] && /^-?\d+(\.\d+)?$/.test(v) ? serialToDate(v, d1904) : v;
        const ci = ref ? colIndex(ref) : row.length;
        while (row.length < ci) row.push('');
        row[ci] = val;
      }
      rows.push(row);
    }
    return {name, rows};
  });
}

// Two looks. theme 'dark' (the default, for the screen): black cells, gold header, ivory text, no grid lines; every
// empty cell to the far right and bottom is black too, so the sheet opens black, not white. theme 'print' (for your
// tax accountant and the printer): plain white, bold header on a light fill, landscape, fit to the page width.
export const THEMES = {
  dark: {font: 'Apple SD Gothic Neo', ink: 'FFEEE6D8', head: 'FFF0B566', bg: 'FF0A0908', headBg: 'FF16130F', line: 'FFD6892A', tab: 'FFD6892A', grid: false},
  print: {font: '맑은 고딕', ink: 'FF16130F', head: 'FF16130F', bg: null, headBg: 'FFF1ECE3', line: 'FF8A7F70', tab: null, grid: true},
  sheets: {font: 'Pretendard', ink: 'FF16130F', head: 'FFF0B566', bg: null, headBg: 'FF14110E', line: 'FFD6892A', tab: 'FFD6892A', grid: true},
};

function stylesXml(t) {
  const fill = (rgb) => (rgb ? `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>` : '<fill><patternFill patternType="none"/></fill>');
  // fills: 0 none, 1 gray125 (required), 2 body, 3 header, 4 subtotal. borders: 0 none, 1 header bottom, 2 total top+bottom
  const body = t.bg ? 2 : 0;
  const subFill = t.bg ? 3 : 4;
  const xf = (numFmt, font, fillId, border, align = '') => `<xf numFmtId="${numFmt}" fontId="${font}" fillId="${fillId}" borderId="${border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1"${numFmt ? ' applyNumberFormat="1"' : ''}${align ? ` applyAlignment="1"><alignment ${align}/></xf>` : '/>'}`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts><fonts count="3"><font><sz val="11"/><color rgb="${t.ink}"/><name val="${t.font}"/></font><font><b/><sz val="11"/><color rgb="${t.head}"/><name val="${t.font}"/></font><font><b/><sz val="11"/><color rgb="${t.ink}"/><name val="${t.font}"/></font></fonts><fills count="5">${fill(null)}<fill><patternFill patternType="gray125"/></fill>${fill(t.bg)}${fill(t.headBg)}${fill('FFFBF6EE')}</fills><borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="${t.line}"/></bottom><diagonal/></border><border><left/><right/><top style="thin"><color rgb="${t.line}"/></top><bottom style="double"><color rgb="${t.line}"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="${body}" borderId="0"/></cellStyleXfs><cellXfs count="6">${xf(0, 0, body, 0)}${xf(0, 1, 3, 1, 'vertical="center"')}${xf(3, 0, body, 0)}${xf(164, 0, body, 0)}${xf(10, 0, body, 0)}${xf(3, 2, subFill, 2)}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}

export function writeXlsx(sheets, {theme = 'dark'} = {}) {
  const t = THEMES[theme] || THEMES.dark;
  const files = [];
  const safeName = (n, i) => (String(n).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || `Sheet${i + 1}`);
  const names = sheets.map((s, i) => safeName(s.name, i));
  files.push({name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`});
  files.push({name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`});
  // print: repeat the header row on every printed page
  const printTitles = theme === 'print' ? `<definedNames>${names.map((n, i) => `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${esc(n).replace(/'/g, "''")}'!$1:$1</definedName>`).join('')}</definedNames>` : '';
  files.push({name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${printTitles}</workbook>`});
  files.push({name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`});
  files.push({name: 'xl/styles.xml', data: stylesXml(t)});
  sheets.forEach((s, i) => {
    const rows = s.rows || [];
    const ncol = Math.max(1, ...rows.map((r) => r.length));
    const cellLen = (v) => {
      const s = v && typeof v === 'object' ? String(v.v ?? v.f ?? '') : String(v ?? '');
      return [...s].reduce((w, ch) => w + (ch.charCodeAt(0) > 0x2e80 ? 2 : 1), 0) + 2;
    };
    const widths = s.widths || Array.from({length: ncol}, (_, c) => Math.min(60, Math.max(8, ...rows.slice(0, 200).map((r) => cellLen(r[c])))));
    const dark = !!t.bg;
    // dark: every row carries the black style, so empty cells inside the table are black as well
    const rowAttr = (ri) => (dark ? ` s="${ri === 0 ? 1 : 0}" customFormat="1"` : '') + (ri === 0 ? ' ht="24" customHeight="1"' : '');
    const body = rows.map((r, ri) => `<row r="${ri + 1}"${rowAttr(ri)}>${r.map((v, ci) => {
      const ref = colName(ci) + (ri + 1);
      if (v === null || v === undefined || v === '') return dark || ri === 0 ? `<c r="${ref}" s="${ri === 0 ? 1 : 0}"/>` : '';
      if (v && typeof v === 'object' && v.f) {
        const sid = v.bold ? 5 : v.pct ? 4 : (typeof v.v === 'number' && !Number.isInteger(v.v) ? 3 : 2);
        const cached = v.v !== undefined && v.v !== null ? `<v>${typeof v.v === 'number' ? v.v : esc(v.v)}</v>` : '';
        return `<c r="${ref}" s="${sid}"><f>${esc(String(v.f).replace(/^=/, ''))}</f>${cached}</c>`;
      }
      if (v && typeof v === 'object' && 'v' in v) {
        const val = v.v;
        if (typeof val === 'number' && Number.isFinite(val)) return `<c r="${ref}" s="${v.bold ? 5 : v.pct ? 4 : Number.isInteger(val) ? 2 : 3}"><v>${val}</v></c>`;
        return `<c r="${ref}" t="inlineStr" s="${v.bold ? 5 : 0}"><is><t xml:space="preserve">${esc(val ?? '')}</t></is></c>`;
      }
      if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}" s="${ri === 0 ? 1 : Number.isInteger(v) ? 2 : 3}"><v>${v}</v></c>`;
      return `<c r="${ref}" t="inlineStr" s="${ri === 0 ? 1 : 0}"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    }).join('')}</row>`).join('');
    // dark: style every column out to the last one Excel has, so the empty sheet around the table is black
    const cols = widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"${dark ? ' style="0"' : ''}/>`).join('') + (dark ? `<col min="${widths.length + 1}" max="16384" width="10" style="0"/>` : '');
    const sheetPr = `<sheetPr>${t.tab ? `<tabColor rgb="${t.tab}"/>` : ''}${theme === 'print' ? '<pageSetUpPr fitToPage="1"/>' : ''}</sheetPr>`;
    const fmtPr = '<sheetFormatPr defaultRowHeight="18" customHeight="1"/>';
    const page = theme === 'print' ? '<printOptions gridLines="0"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>' : '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>';
    files.push({name: `xl/worksheets/sheet${i + 1}.xml`, data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${sheetPr}<sheetViews><sheetView workbookViewId="0"${t.grid ? '' : ' showGridLines="0"'}${i === 0 ? ' tabSelected="1"' : ''}>${rows.length > 1 ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ''}</sheetView></sheetViews>${fmtPr}<cols>${cols}</cols><sheetData>${body}</sheetData>${page}</worksheet>`});
  });
  return writeZip(files);
}
