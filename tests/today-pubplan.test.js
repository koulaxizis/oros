// Πίνακας proposal 25 (BR-TODAY-83): Publishing's titles in the works.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("the provider: late titles first, then the next step, release only without steps", () => {
  globalThis.OrosPublishCore = require("../publish/core.js");
  globalThis.OrosPublishFeed = require("../publish/feed.js");
  try {
    const P = require("../publish/today.js");
    const raw = { ver: 1, titles: [
      { id: "tit001", m: 1, t: "Next", st: "prod", rel: "2027-03-01", plan: [
        { id: "stp001", k: "ed", d: "2026-12-01", done: 1 }, { id: "stp002", k: "cov", d: "2027-01-10", done: 0 }, { id: "stp003", k: "print", d: "2027-02-08", done: 0 }] },
      { id: "tit002", m: 1, t: "Late", st: "prod", rel: "2027-01-20", plan: [
        { id: "stp011", k: "p1", d: "2026-12-10", done: 0 }, { id: "stp012", k: "x", n: "Index", d: "2026-12-15", done: 0 }, { id: "stp013", k: "print", d: "2026-12-30", done: 0 }] },
      { id: "tit003", m: 1, t: "Out", st: "oop", rel: "2027-05-01", plan: [{ id: "stp021", k: "ed", d: "2026-12-01", done: 0 }] },
      { id: "tit004", m: 1, t: "Done long ago", st: "out", rel: "2025-01-01", plan: [] },
      { id: "tit005", m: 1, t: "Kanban", st: "prod", rel: "2027-02-01", kb: { b: "brd001", c: "crd001" }, plan: [{ id: "stp031", k: "ed", d: "2026-12-01", done: 0 }] }] };
    const r = P.stages({ readJSON: () => raw, today: "2026-12-21", lang: "el" });
    assert.deepEqual(r.map((x) => x.id), ["tit002", "tit001", "tit005"]);
    assert.deepEqual(r[0], { id: "tit002", t: "Late", st: "prod", rel: "2027-01-20", done: 0, total: 3, late: 2,
      lk: { s: "Διορθώσεις 1", d: "2026-12-10" }, nx: { s: r[0].nx.s, d: "2026-12-30" }, kb: 0 });
    assert.deepEqual(r[1].nx, { s: "Έτοιμο εξώφυλλο", d: "2027-01-10" });
    assert.equal(r[1].done, 1);
    assert.equal(r[2].kb, 1);
    assert.equal(r[2].nx, null);
    assert.equal(r[2].late, 0);
    assert.deepEqual(P.stages({ readJSON: () => null, today: "2026-12-21", lang: "en" }), []);
  } finally { delete globalThis.OrosPublishCore; delete globalThis.OrosPublishFeed; }
});

test("the widget is on the board, reads only, opens the title", () => {
  assert.deepEqual(L.WIDGETS.pubplan.sizes, ["S", "M", "L"]);
  assert.equal(L.PROFILES.all.indexOf("pubplan"), L.PROFILES.all.indexOf("news") + 1);
  assert.equal(L.PROFILES.shop.indexOf("pubplan"), L.PROFILES.shop.indexOf("consign") + 1);
  assert.equal(L.PROFILES.creator.indexOf("pubplan"), L.PROFILES.creator.indexOf("news") + 1);
  assert.ok(L.inTab("pubplan", "work") && L.inTab("pubplan", "shop") && !L.inTab("pubplan", "money"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposal 25 (BR-TODAY-83)"), j = tj.indexOf("  // ---------- Πίνακας proposal 24 (BR-TODAY-82)");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|H\.act\(/);
  assert.match(w, /H\.open\("publish", \{ title: x\.id \}\)/);
  assert.match(read("today/host.js"), /pubStages: pubStages/);
});
