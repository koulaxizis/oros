#!/usr/bin/env node
// DL-VER: keeps download/index.html on the latest releases of the companion
// repos (Chris 2026-11-30: "when new versions come out, everything is
// updated"). For every link to
//   https://github.com/koulaxizis/<repo>/releases/download/v<old>/<file>
// of oros-portable, oros-usb and oros-drive it swaps <old> for the latest
// release's version (in the tag and the file name) when that release has
// the file, updates the version label of the same paragraph ("Version",
// "Έκδοση", "Beta") and the size right after the link ("about 210 MB",
// "περίπου 1,5 GB"). A file the latest release does not carry keeps its
// old link, so the page never points at a missing download.
//
//   node tools/download-versions.js            (asks the GitHub API)
//   node tools/download-versions.js --check    (exit 1 when out of date)
//
// .github/workflows/download-versions.yml runs it every few hours and
// commits the page when it changed. tests/download-versions.test.js covers
// update() with fixed release data.
'use strict';
const fs = require('fs');
const path = require('path');

const REPOS = ['oros-portable', 'oros-usb', 'oros-drive'];
const PAGE = path.join(__dirname, '..', 'download', 'index.html');
const LINK = /https:\/\/github\.com\/koulaxizis\/(oros-portable|oros-usb|oros-drive)\/releases\/download\/v([0-9][0-9A-Za-z.-]*)\/([^"<>\s]+)/g;

function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// "about 210 MB" / "περίπου 1,5 GB" from bytes, rounded like the page does.
function sizeText(bytes, greek) {
  const mb = bytes / 1048576;
  let n, unit;
  if (mb >= 1000) { n = (Math.round(mb / 1024 * 10) / 10).toFixed(1); unit = 'GB'; if (greek) n = n.replace('.', ','); }
  else { n = String(mb >= 50 ? Math.round(mb / 5) * 5 : Math.max(1, Math.round(mb))); unit = 'MB'; }
  return (greek ? 'περίπου ' : 'about ') + n + ' ' + unit; // i18n-inline-ok: the downloads page's own Greek words, matched as data
}

// releases: { repo: { version: '0.10.1', assets: { name: bytes } } }
function update(html, releases) {
  // one paragraph (or table cell row) at a time, so labels follow their links
  return html.replace(/<p\b[^>]*>[\s\S]*?<\/p>/g, (para) => {
    const bumps = new Map(); // old version -> new version
    let out = para.replace(LINK, (url, repo, oldV, file) => {
      const rel = releases[repo];
      if (!rel || rel.version === oldV) return url;
      const newFile = file.split(oldV).join(rel.version);
      if (!(newFile in rel.assets)) return url;
      bumps.set(oldV, rel.version);
      return url.replace('/v' + oldV + '/', '/v' + rel.version + '/').replace(file, newFile) + '\u0000' + rel.assets[newFile];
    });
    // the size right after each moved link: "...">label</a> (zip, about 525 MB)
    out = out.replace(/\u0000(\d+)("[^>]*>[\s\S]*?<\/a>[^<(]{0,60}\([^)]*?)(about|περίπου) [0-9]+(?:[.,][0-9])? [MG]B/g, // i18n-inline-ok: the downloads page's own Greek words, matched as data
      (m, bytes, mid, word) => mid + sizeText(+bytes, word === 'περίπου')); // i18n-inline-ok: the downloads page's own Greek words, matched as data
    out = out.replace(/\u0000\d+/g, '');
    for (const [o, n] of bumps) {
      out = out.replace(new RegExp('(<b>(?:Version|Έκδοση|Beta) )' + esc(o) + '(?=[ :(<])', 'g'), '$1' + n); // i18n-inline-ok: the downloads page's own Greek words, matched as data
    }
    return out;
  });
}

async function latest(repo) {
  const headers = { 'Accept': 'application/vnd.github+json', 'User-Agent': 'oros-download-versions' };
  if (process.env.GH_TOKEN || process.env.GITHUB_TOKEN) headers.Authorization = 'Bearer ' + (process.env.GH_TOKEN || process.env.GITHUB_TOKEN);
  const r = await fetch('https://api.github.com/repos/koulaxizis/' + repo + '/releases/latest', { headers });
  if (!r.ok) throw new Error(repo + ': ' + r.status);
  const j = await r.json();
  const assets = {};
  for (const a of j.assets || []) assets[a.name] = a.size;
  return { version: String(j.tag_name).replace(/^v/, ''), assets };
}

async function main() {
  const releases = {};
  for (const repo of REPOS) releases[repo] = await latest(repo);
  const html = fs.readFileSync(PAGE, 'utf8');
  const next = update(html, releases);
  if (next === html) { console.log('download page is on the latest releases'); return; }
  if (process.argv.includes('--check')) { console.log('download page is out of date'); process.exit(1); }
  fs.writeFileSync(PAGE, next);
  console.log('download page updated to ' + REPOS.map(r => r + ' ' + releases[r].version).join(', '));
}

module.exports = { update, sizeText };
if (require.main === module) main().catch(e => { console.error(e.message); process.exit(2); });
