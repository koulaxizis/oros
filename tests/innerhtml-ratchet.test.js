// SH-10 (security hardening, 2026-12-04): a ratchet on HTML written from
// non-literal values (x.innerHTML = value, outerHTML, +=). The count per
// file may only go down. A new one needs escaping or DOM building
// (textContent, el()), or, when the value is truly fixed markup (icons,
// already-escaped strings), a deliberate raise of that file's number in
// tests/innerhtml-baseline.json in the same PR, so a reviewer sees it.
// Run: node --test tests/innerhtml-ratchet.test.js
// Refresh after removing some: node tests/innerhtml-ratchet.test.js --write
"use strict";
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const ROOT = path.join(__dirname, "..");
const BASE = path.join(__dirname, "innerhtml-baseline.json");
const RE = /\.(innerHTML|outerHTML)\s*\+?=\s*(?!\s*["'`]|\s*$)/;

function counts() {
  const files = execSync('git ls-files "*.js"', { cwd: ROOT }).toString().split("\n")
    .filter((f) => f && !/^(tests|vendor|\.github)\/|\.min\.js$|\/vendor\//.test(f));
  const out = {};
  files.forEach((f) => {
    let n = 0;
    fs.readFileSync(path.join(ROOT, f), "utf8").split("\n").forEach((l) => { if (RE.test(l) && !/^\s*\/\//.test(l)) n++; });
    if (n) out[f] = n;
  });
  return out;
}

if (require.main === module && process.argv.includes("--write")) {
  fs.writeFileSync(BASE, JSON.stringify(counts(), null, 1) + "\n");
  console.log("written " + BASE);
} else {
  const test = require("node:test");
  const assert = require("node:assert/strict");
  test("no new innerHTML/outerHTML from a non-literal value", () => {
    const base = JSON.parse(fs.readFileSync(BASE, "utf8"));
    const now = counts();
    const over = Object.keys(now).filter((f) => now[f] > (base[f] || 0))
      .map((f) => f + ": " + now[f] + " (was " + (base[f] || 0) + ")");
    assert.deepEqual(over, [], "HTML from values grew; escape it or build DOM nodes (see the comment on top)");
  });
}
