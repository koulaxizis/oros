// orOS quality gate, Σ10 (Wave C of the 2026-12 study): how much each
// app's own JavaScript grows in a pull request. CI only, never shipped,
// no browser: it reads two git trees.
//
// For every app of apps.json (type "internal") the bytes of the .js
// files under its folder (the folder of its url, e.g. "studio/") are
// summed in the base ref and in HEAD. An app whose JS grows by more
// than 10 % AND by more than 20 KB gets a ::warning:: annotation and a
// line in the job summary; nothing fails (growth can be intended: say
// why in the PR). A new app is listed with its size. Shared folders
// (designkit/, the root scripts) are not any one app's and are left
// out; budget.js covers what an app downloads on first open.
//
// Usage: node .github/qa/app-growth.js --base origin/main [--head HEAD] [--out file.json]
"use strict";

const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");
const SLACK = 0.10;            // 10 %
const MIN_BYTES = 20 * 1024;   // and at least 20 KB, so a tiny app adding a line is not news

function git(args) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

// The app folders of an apps.json text: [{ id, dir }].
function appDirs(appsJson) {
  const j = JSON.parse(appsJson);
  return (j.apps || []).filter((a) => a && a.type === "internal" && typeof a.url === "string")
    .map((a) => ({ id: a.id, dir: a.url.split(/[?#]/)[0].replace(/^\.\//, "").replace(/[^/]*$/, "") }))
    .filter((a) => a.dir && a.dir !== "/" && !a.dir.startsWith("http"));
}

// `git ls-tree -r -l` text → { path: bytes } of .js files.
function jsSizes(lsTree) {
  const out = {};
  lsTree.split("\n").forEach((line) => {
    const m = /^\d+ blob [0-9a-f]+\s+(\d+)\t(.+)$/.exec(line);
    if (m && /\.js$/i.test(m[2])) out[m[2]] = +m[1];
  });
  return out;
}

// Sum per app: { id: bytes }. A folder inside another app's folder
// counts for the deeper app only.
function perApp(dirs, sizes) {
  const sorted = dirs.slice().sort((a, b) => b.dir.length - a.dir.length);
  const total = {};
  dirs.forEach((d) => { total[d.id] = 0; });
  Object.keys(sizes).forEach((p) => {
    const d = sorted.find((x) => p.startsWith(x.dir));
    if (d) total[d.id] += sizes[p];
  });
  return total;
}

// → { grew: [{ id, base, head, pct }], added: [{ id, head }], rows: [...] }
function compare(base, head, opts) {
  opts = opts || {};
  const slack = opts.slack == null ? SLACK : opts.slack, min = opts.min == null ? MIN_BYTES : opts.min;
  const grew = [], added = [], rows = [];
  Object.keys(head).sort().forEach((id) => {
    const h = head[id], b = base[id];
    if (b === undefined) { if (h > 0) added.push({ id, head: h }); return; }
    const pct = b > 0 ? (h - b) / b : (h > 0 ? 1 : 0);
    const row = { id, base: b, head: h, pct };
    rows.push(row);
    if (h - b > min && pct > slack) grew.push(row);
  });
  grew.sort((x, y) => (y.head - y.base) - (x.head - x.base));
  return { grew, added, rows };
}

function kb(n) { return (n / 1024).toFixed(n >= 10240 ? 0 : 1) + " KB"; }

function main() {
  const argv = process.argv.slice(2);
  const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  const baseRef = arg("--base", "origin/main"), headRef = arg("--head", "HEAD"), outFile = arg("--out", null);
  const headDirs = appDirs(git(["show", headRef + ":apps.json"]));
  let baseDirs;
  try { baseDirs = appDirs(git(["show", baseRef + ":apps.json"])); }
  catch (e) { console.log("::notice::app-growth: no base " + baseRef + ", nothing to compare"); return; }
  const base = perApp(baseDirs, jsSizes(git(["ls-tree", "-r", "-l", baseRef])));
  const head = perApp(headDirs, jsSizes(git(["ls-tree", "-r", "-l", headRef])));
  const r = compare(base, head);
  let md = "### App JavaScript size (Σ10)\n\n";
  if (!r.grew.length && !r.added.length) md += "No app's own JS grew by more than 10 % and 20 KB.\n";
  r.grew.forEach((g) => {
    const msg = g.id + ": its own JS grew " + Math.round(g.pct * 100) + " % (" + kb(g.base) + " → " + kb(g.head) + "). Intended? Say why in the PR.";
    console.log("::warning title=App size (Σ10)::" + msg);
    md += "- ⚠️ " + msg + "\n";
  });
  r.added.forEach((a) => { md += "- New app " + a.id + ": " + kb(a.head) + " of JS\n"; });
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
  else process.stdout.write(md);
  if (outFile) fs.writeFileSync(outFile, JSON.stringify({ base: baseRef, head: headRef, ...r }, null, 1));
}

if (require.main === module) main();
module.exports = { appDirs, jsSizes, perApp, compare, SLACK, MIN_BYTES };
