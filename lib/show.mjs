// How paths are printed. By default a path is shown relative to where you are, or with your home folder as "~",
// so a screen recording or a pasted log never shows the computer's user name. --full-paths prints them whole.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let FULL = !!process.env.CONNECT_AI_ACCOUNTANT_FULL_PATHS;
export const setFullPaths = (on) => { FULL = !!on; };

const realish = (p) => {
  const abs = path.resolve(String(p));
  try { return fs.realpathSync.native ? fs.realpathSync.native(abs) : fs.realpathSync(abs); } catch { return abs; }
};

export function shown(p, {cwd = process.cwd(), home = os.homedir(), full = FULL} = {}) {
  if (!p) return '';
  const abs = realish(p);
  if (full) return path.resolve(String(p));
  const absCwd = realish(cwd);
  const absHome = home ? realish(home) : '';
  const r = path.relative(absCwd, abs);
  if (r === '') return '.';
  if (!r.startsWith('..') && !path.isAbsolute(r)) return r.split(path.sep).join('/');
  const eq = process.platform === 'win32' ? (a, b) => a.toLowerCase() === b.toLowerCase() : (a, b) => a === b;
  const sw = process.platform === 'win32' ? (a, b) => a.toLowerCase().startsWith(b.toLowerCase()) : (a, b) => a.startsWith(b);
  if (absHome && (eq(abs, absHome) || sw(abs, absHome + path.sep))) return '~' + abs.slice(absHome.length).split(path.sep).join('/');
  return abs.split(path.sep).join('/');
}

// any absolute path inside a longer text (error messages, tool output)
export function maskPaths(text, {home = os.homedir()} = {}) {
  let t = String(text ?? '');
  if (home) {
    t = t.split(home).join('~');
    const rh = realish(home);
    if (rh && rh !== home) t = t.split(rh).join('~');
  }
  return t.replace(/\/(Users|home)\/[^/\s"']+/g, '~').replace(/[A-Za-z]:\\Users\\[^\\\s"']+/g, '~');
}
