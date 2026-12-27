// GATE-REFKEEP + SUM-PAGE (Koulaxizis 2026-12-27): through orOS Gate,
// refs from app_summary went stale after one or two change calls
// ("unknown ref(s) r22382853 …"): every summary handed out new numbers
// for the same pages, and the trim dropped the lowest numbers first, so a
// summary's fresh refs were gone once the copy's index gave its items new
// ones above them. app_summary now goes through refFor (an item keeps its
// ref) and the trim drops the refs handed out longest ago. Notes listed
// only 200 of 257 pages: offset pages through every row (next_offset).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const S = require("../assistant/summary.js");

function notes(n) {
  const pages = [];
  for (let i = 0; i < n; i++) pages.push({ id: "p" + i, nb: "nb1", title: "Page " + i, mtime: Date.UTC(2026, 11, 1) + i });
  return { notebooks: [{ id: "nb1", name: "Work", pos: 0 }], pages, labels: [] };
}

test("SUM-PAGE: 257 Notes pages come in pages of 200 with next_offset", () => {
  const a = S.normArgs({ app: "notes" }, "2026-12-27");
  assert.equal(a.ok, true);
  assert.equal(a.offset, undefined);
  const first = S.pageItems(S.notesBooks(notes(257), {}), a.offset);
  assert.equal(first.items.length, 200);
  assert.equal(first.listed, 257);
  assert.equal(first.more_items, 57);
  assert.equal(first.next_offset, 200);
  assert.ok(!JSON.stringify(first).includes("_all"), "every row stays out of the answer");
  const b = S.normArgs({ app: "notes", offset: 200 }, "2026-12-27");
  assert.equal(b.offset, 200);
  const rest = S.pageItems(S.notesBooks(notes(257), {}), b.offset);
  assert.equal(rest.items.length, 57);
  assert.equal(rest.items[0].title, first.items.length ? S.notesBooks(notes(257), {})._all[200].title : "");
  assert.equal(rest.next_offset, undefined);
  assert.equal(rest.more_items, undefined);
  assert.equal(rest.offset, 200);
  const all = first.items.concat(rest.items).map((x) => x.target.page);
  assert.equal(new Set(all).size, 257, "every page once");
  assert.equal(S.normArgs({ app: "notes", offset: -1 }, "2026-12-27").ok, false);
  assert.equal(S.normArgs({ app: "notes", offset: 1.5 }, "2026-12-27").ok, false);
  const small = S.pageItems(S.notesBooks(notes(3), {}), 0);
  assert.equal(small.items.length, 3);
  assert.equal(small.next_offset, undefined);
});

test("GATE-REFKEEP: app_summary refs go through refFor and the trim keeps the newest handed out", () => {
  const src = fs.readFileSync(path.join(ROOT, "assistant/assistant.js"), "utf8");
  const sum = src.slice(src.indexOf("function appSummary("), src.indexOf("// GATE-PAR (2026-11-08)"));
  assert.ok(sum.includes("S.pageItems(sum, a.offset)"), "offset pages the rows");
  assert.ok(/it\.ref = refFor\(c, \{ app: app\.id, target: it\.target/.test(sum), "rows through refFor");
  assert.ok(/sum\.ref = refFor\(c,/.test(sum), "CRM's card through refFor");
  assert.ok(!/c\.refN = \(c\.refN \|\| 0\) \+ 1/.test(sum), "no fresh numbers of its own");
  const rf = src.slice(src.indexOf("function refFor(c, rec)"), src.indexOf("function noCreate("));
  assert.ok(/rec\.u = Date\.now\(\)/.test(rf), "refFor stamps when it handed a ref out");
  const trim = src.slice(src.indexOf("function gateRefsTrim("), src.indexOf("function gateRefsSave("));
  assert.ok(/used\(a\) - used\(b\)/.test(trim), "longest unused first");
  const core = fs.readFileSync(path.join(ROOT, "assistant/core.js"), "utf8");
  assert.ok(/offset: \{ type: "integer", minimum: 0, description: "Rows with refs come 200 a call/.test(core), "app_summary takes offset");
});

test("GATE-REFKEEP: the trim rule, run as in assistant.js", () => {
  // the same comparison: refs handed out longest ago go first, then the lowest number
  const refs = { r5: { u: 300 }, r900: { u: 100 }, r901: { u: 100 }, r7: {} };
  const used = (r) => (refs[r] && typeof refs[r].u === "number" ? refs[r].u : 0);
  const order = Object.keys(refs).sort((a, b) => used(a) - used(b) || +a.slice(1) - +b.slice(1));
  assert.deepEqual(order, ["r7", "r900", "r901", "r5"], "r5, just handed out again, goes last");
});
