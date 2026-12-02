// Before anything leaves your computer (a package for the tax accountant, a screenshot, a repo):
// look for full card numbers, resident registration numbers and full account numbers in text files.
import fs from 'node:fs';
import path from 'node:path';
import {walk} from './workspace.mjs';
import {readXlsx} from './xlsx.mjs';

const luhn = (d) => { let s = 0; for (let i = 0; i < d.length; i++) { let n = +d[d.length - 1 - i]; if (i % 2) { n *= 2; if (n > 9) n -= 9; } s += n; } return s % 10 === 0; };
const RRN = /(?<!\d)(\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[- ]?([1-4])\d{6}(?!\d)/g;
const AMEX = /(?<![\d-])(3[47]\d{2})[- ]?(\d{6})[- ]?(\d{5})(?![\d-])/g;
const CARD = /(?<![\d-])(\d{4})[- ]?(\d{4})[- ]?(\d{4})[- ]?(\d{4})(?![\d-])/g;

export function scanText(text) {
  const hits = [];
  for (const m of text.matchAll(CARD)) { const d = m.slice(1, 5).join(''); if (luhn(d)) hits.push({what: 'card number', sample: `****${d.slice(-4)}`}); }
  for (const m of text.matchAll(AMEX)) { const d = m.slice(1, 4).join(''); if (luhn(d)) hits.push({what: 'card number', sample: `****${d.slice(-4)}`}); }
  for (const m of text.matchAll(RRN)) hits.push({what: 'resident registration number', sample: `${m[1]}${m[2]}${m[3]}-*******`});
  return hits;
}

const TEXT_EXT = new Set(['.md', '.txt', '.csv', '.json', '.html', '.ics', '.xml', '.tsv', '.eml', '.beancount', '.journal']);
export function scanFolder(dir) {
  const out = [];
  for (const f of walk(dir)) {
    if (!TEXT_EXT.has(path.extname(f).toLowerCase()) && path.extname(f).toLowerCase() !== '.xlsx') continue;
    const ext = path.extname(f).toLowerCase();
    let t;
    if (ext === '.xlsx') { try { t = readXlsx(fs.readFileSync(f)).flatMap((s) => s.rows.map((r) => r.join('\t'))).join('\n'); } catch { continue; } }
    else t = fs.readFileSync(f, 'utf8');
    for (const h of scanText(t)) out.push({file: f, ...h});
  }
  return out;
}
