'use strict';
// STAMP-1 (Chris 2026-12-25, trip automations Β1): the stamp commit a PR gets
// when it is first in the merge queue, written by .github/workflows/stamp.yml
// from a ```stamp block in the PR body instead of by hand. The block:
//
//   ```stamp
//   bump: minor                       (or patch; a major bump is never done here)
//   title: Dashboard: Project bench   (the Bible XII heading, after "orOS X —")
//   en: **Dashboard: Project bench.** One line for What's new in English.
//   el: **Πίνακας: Πάγκος έργων.** The same line in Greek.
//   bible: - **Changes:** … (optional; more lines may follow, each starting with "- ")
//   precache: today/bench.js, montage/core.js   (optional; files to add to sw.js PRECACHE_URLS)
//   ```
//
// It writes shell.js APP_VERSION (main's number +1 patch or +1 minor), the
// What's new entries EN + EL, one Bible Part XII entry at the end of the file
// and the precache lines. It never touches CACHE_VERSION or ?v (bump-version.yml
// does those on main). Pure functions are exported for tests/stamp.test.js;
// `node stamp.js <notes file> <main shell.js> <pr number>` stamps the working tree.

const fs = require('fs');
const path = require('path');

const KEYS = ['bump', 'title', 'en', 'el', 'bible', 'precache'];

function parseNotes(body) {
  const m = /(?:^|\n)```stamp[ \t]*\n([\s\S]*?)\n```/.exec(String(body || '').replace(/\r\n/g, '\n'));
  if (!m) return { error: 'no ```stamp block in the PR body' };
  const o = { bible: [] };
  let last = '';
  for (const raw of m[1].split('\n')) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) continue;
    const k = /^([a-z]+):\s?(.*)$/.exec(line);
    if (k && KEYS.includes(k[1])) {
      last = k[1];
      if (last === 'bible') { if (k[2].trim()) o.bible.push(k[2].trim()); }
      else o[last] = k[2].trim();
    } else if (last === 'bible' && /^\s*- /.test(line)) o.bible.push(line.trim());
    else return { error: 'unknown line in the stamp block: ' + line.slice(0, 80) };
  }
  if (o.bump !== 'patch' && o.bump !== 'minor') return { error: 'bump must be patch or minor (a major bump waits for Chris)' };
  for (const k of ['title', 'en', 'el']) if (!o[k]) return { error: 'missing ' + k + ':' };
  o.precache = (o.precache || '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const p of o.precache) {
    if (!/^[A-Za-z0-9_./-]+$/.test(p) || p.includes('..') || p.startsWith('/')) return { error: 'bad precache path: ' + p };
  }
  return { notes: o };
}

function versionIn(shell) {
  const m = /var APP_VERSION = "(\d+)\.(\d{2})\.(\d{2})"/.exec(shell || '');
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
const fmt = (v) => v[0] + '.' + String(v[1]).padStart(2, '0') + '.' + String(v[2]).padStart(2, '0');

function nextVersion(mainShell, bump) {
  const v = versionIn(mainShell);
  if (!v) return { error: 'APP_VERSION not found in main shell.js' };
  const n = bump === 'minor' ? [v[0], v[1] + 1, 0] : [v[0], v[1], v[2] + 1];
  if (n[1] > 99 || n[2] > 99) return { error: 'the next number would be ' + n.join('.') + ': that is a major bump, which waits for Chris' };
  return { version: fmt(n) };
}

function setShell(shell, ver) {
  const out = shell.replace(/var APP_VERSION = "[^"]+"/, 'var APP_VERSION = "' + ver + '"');
  if (out === shell && !shell.includes('"' + ver + '"')) throw new Error('APP_VERSION line not found');
  return out;
}

// The new entry goes above the first "## Version" / "## Έκδοση" heading.
function addWhatsNew(text, ver, line, lang) {
  const head = lang === 'el' ? '## Έκδοση ' : '## Version ';
  if (text.includes(head + ver + '\n')) return text;          // already stamped
  const i = text.indexOf('\n' + head);
  const entry = head + ver + '\n- ' + line + '\n\n';
  if (i < 0) return text.replace(/\s*$/, '\n\n') + entry;
  return text.slice(0, i + 1) + entry + text.slice(i + 1);
}

function addBible(text, date, ver, title, pr, lines) {
  const head = '### ' + date + ' — orOS ' + ver + ' — ';
  if (text.includes(head)) return text;
  const body = lines.length ? lines : ['- **Changes:** see PR #' + pr + '.'];
  return text.replace(/\s*$/, '\n\n') + head + title + ' (#' + pr + ')\n' + body.join('\n') + '\n';
}

// A path goes after the last precache line of its own folder, else before "bundle.js".
function addPrecache(sw, paths) {
  const start = sw.indexOf('var PRECACHE_URLS = [');
  const end = sw.indexOf('\n];', start);
  if (start < 0 || end < 0) throw new Error('PRECACHE_URLS not found in sw.js');
  let list = sw.slice(start, end).split('\n');
  for (const p of paths) {
    if (list.some((l) => l.trim() === JSON.stringify(p) + ',')) continue;
    const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : null;
    let at = -1;
    if (dir) list.forEach((l, i) => { const m = /^\s*"([^"]+)",?$/.exec(l); if (m && m[1].startsWith(dir)) at = i; });
    if (at < 0) { at = list.findIndex((l) => l.trim() === '"bundle.js",') - 1; }
    if (at < -1) at = list.length - 1;
    list.splice(at + 1, 0, '  ' + JSON.stringify(p) + ',');
  }
  return sw.slice(0, start) + list.join('\n') + sw.slice(end);
}

function athensDate(now) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now || new Date());
}

function stampTree(root, notes, mainShell, pr, now) {
  const nv = nextVersion(mainShell, notes.bump);
  if (nv.error) return nv;
  const ver = nv.version;
  const rw = (f, fn) => { const p = path.join(root, f); fs.writeFileSync(p, fn(fs.readFileSync(p, 'utf8'))); };
  rw('shell.js', (t) => setShell(t, ver));
  rw('help/topics/whatsnew.en.txt', (t) => addWhatsNew(t, ver, notes.en, 'en'));
  rw('help/topics/whatsnew.el.txt', (t) => addWhatsNew(t, ver, notes.el, 'el'));
  rw('OROS_BIBLE.md', (t) => addBible(t, athensDate(now), ver, notes.title, pr, notes.bible));
  if (notes.precache.length) rw('sw.js', (t) => addPrecache(t, notes.precache));
  return { version: ver };
}

module.exports = { parseNotes, nextVersion, setShell, addWhatsNew, addBible, addPrecache, athensDate, stampTree };

if (require.main === module) {
  const [notesFile, mainShellFile, pr] = process.argv.slice(2);
  const p = parseNotes(fs.readFileSync(notesFile, 'utf8'));
  if (p.error) { console.error(p.error); process.exit(2); }
  for (const f of p.notes.precache) {
    if (!fs.existsSync(path.join(process.cwd(), f))) { console.error('precache file is not in the branch: ' + f); process.exit(2); }
  }
  const r = stampTree(process.cwd(), p.notes, fs.readFileSync(mainShellFile, 'utf8'), pr);
  if (r.error) { console.error(r.error); process.exit(2); }
  process.stdout.write(r.version + '\n');
}
