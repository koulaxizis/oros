// FBP (Greek fixed book price, ν. 4549/2018; shared inbox
// glarolykoi-20261221-fixed-book-price, Chris 2026-12-21 «Όλα, W1–W4»):
// publish/core.js fixedPrice / fpFloor / fpList, the same window in
// Gate's publish_titles (gate/gate.js fpWindow), the title's new fields
// relp / fpx surviving sync, and change_item release_month / fixed_price.
// Run: node --test tests/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../publish/core.js");
const G = require("../gate/gate.js");
const E = require("../assistant/edits.js");
require("../assistant/edits4.js");   // the Publishing change module

test("18 months from the release month: until the last day of month 17, free the next day", () => {
  const w = C.fixedPrice({ rel: "2025-07-15", st: "out" }, "2026-12-21");
  assert.deepEqual(w, { st: "in", until: "2026-12-31", free: "2027-01-01", from: "2025-07-01", noMonth: false, floor: 0.9 });
  assert.equal(C.fixedPrice({ rel: "2025-07-15", st: "out" }, "2026-12-31").st, "in");
  assert.equal(C.fixedPrice({ rel: "2025-07-15", st: "out" }, "2027-01-01").st, "free");
  // the register's rows (Claude/Γλαρόλυκοι/compliance/enaia-timi-vivliou-mitroo.md)
  const rows = [["2025-08-01", "2027-01-31"], ["2025-12-01", "2027-05-31"], ["2026-02-01", "2027-07-31"],
                ["2026-06-01", "2027-11-30"], ["2026-10-01", "2028-03-31"], ["2026-12-01", "2028-05-31"]];
  rows.forEach(([rel, until]) => assert.equal(C.fixedPrice({ rel, st: "out" }, "2026-12-21").until, until, rel));
  // a leap February at the end
  assert.equal(C.fixedPrice({ rel: "2026-09-10", st: "prod" }, "2026-12-21").until, "2028-02-29");
});

test("only the year known: from January, month missing; outside and no window", () => {
  const y = C.fixedPrice({ rel: "2026-05-01", relp: "y", st: "out" }, "2026-12-21");
  assert.equal(y.until, "2027-06-30");
  assert.equal(y.noMonth, true);
  assert.equal(C.fixedPrice({ rel: "2026-05-01", fpx: "issn", st: "out" }, "2026-12-21").st, "exempt");
  assert.equal(C.fixedPrice({ rel: "2026-05-01", fpx: "free", st: "out" }, "2026-12-21").st, "exempt");
  assert.equal(C.fixedPrice({ rel: "", st: "out" }, "2026-12-21").st, "none");
  assert.equal(C.fixedPrice({ rel: "2026-05-01", st: "idea" }, "2026-12-21").st, "none");
  assert.equal(C.fixedPrice({ rel: "2026-05-01", st: "out", mt: { k: "single" } }, "2026-12-21").st, "none");
});

test("the lowest price to the public: 90%, rounded up to the cent", () => {
  assert.equal(C.fpFloor(15), 13.5);
  assert.equal(C.fpFloor(13.99), 12.6);
  assert.equal(C.fpFloor(12.5), 11.25);
  assert.equal(C.fpFloor(0), 0);
  const d = C.normalize({ titles: [
    { id: "a1", m: 1, t: "Άμμος", st: "out", rel: "2026-06-01", fmts: [{ id: "f1", k: "pb", isbn: "9786185321001", price: 15 }, { id: "f2", k: "eb", price: 6.99 }] },
    { id: "a2", m: 1, t: "Παλιό", st: "out", rel: "2024-01-01", fmts: [{ id: "f3", k: "pb", isbn: "9786185321018", price: 10 }] }
  ] });
  const l = C.fpList(d, "2026-12-21");
  assert.deepEqual(l.map((x) => [x.fmt, x.floor, x.until]), [["f1", 13.5, "2027-11-30"], ["f2", 6.3, "2027-11-30"]]);
});

test("relp and fpx survive normalize and merge; bad values are dropped", () => {
  const a = C.normalize({ titles: [{ id: "a1", m: 2, t: "X", rel: "2026-01-01", relp: "y", fpx: "issn" }] });
  assert.equal(a.titles[0].relp, "y");
  assert.equal(a.titles[0].fpx, "issn");
  const b = C.normalize({ titles: [{ id: "a1", m: 1, t: "X", rel: "2026-01-01", relp: "m", fpx: "other" }] });
  assert.equal(b.titles[0].relp, undefined);
  assert.equal(b.titles[0].fpx, undefined);
  assert.deepEqual(C.merge(a, b), C.merge(b, a));
  assert.equal(C.merge(a, b).titles[0].fpx, "issn");
});

test("Gate's publish_titles window equals Publishing's for every month of three years", () => {
  for (let y = 2025; y <= 2027; y++) for (let m = 1; m <= 12; m++) {
    const rel = y + "-" + String(m).padStart(2, "0") + "-15";
    for (const today of ["2026-12-21", "2028-06-01", "2029-12-31"]) {
      for (const relp of [undefined, "y"]) {
        const x = { id: "a", t: "X", st: "out", rel, relp };
        const c = C.fixedPrice(x, today), g = G.fpWindow(x, today);
        assert.equal(g.until, c.until, rel);
        assert.equal(g.free_from, c.free, rel);
        assert.equal(g.state, c.st === "in" ? "inside" : "free", rel + " " + today);
        assert.equal(!!g.month_missing, c.noMonth);
      }
    }
  }
  const r = G.publishTitles({ titles: [
    { id: "a1", m: 1, t: "Μ", st: "out", rel: "2026-01-01", fpx: "issn" },
    { id: "a2", m: 1, t: "Ν", st: "out", rel: "2026-01-01", relp: "y", fmts: [{ id: "f", k: "pb", price: 13.99 }] }
  ] }, {}, null, "2026-12-21").data.titles;
  assert.deepEqual(r[0].fixed_price, { state: "outside", why: "magazine" });
  assert.deepEqual(r[1].fixed_price, { state: "inside", until: "2027-06-30", free_from: "2027-07-01", floor_pct: 90, month_missing: true });
  assert.equal(r[1].formats[0].lowest_public_price, "12.60");
});

const NOW = 1790000000000;
function data() {
  const d = C.put(C.empty(), "titles", { id: "t1", t: "Ψίθυρος", st: "out", rel: "2026-03-10", fmts: [{ id: "f1", k: "pb", price: 15 }] }, NOW - 1000);
  return JSON.parse(JSON.stringify(d));
}
function change(d, set) {
  const ch = E.normArgs(Object.assign({ ref: "r1", action: "update" }, set));
  if (!ch.ok) return ch;
  const p = E.plan("publish", d, { title: "t1" }, ch, NOW);
  if (!p.ok) return p;
  return E.apply("publish", d, { title: "t1" }, ch, NOW, p.before);
}
const title = (d) => C.find(C.normalize(d), "titles", "t1");

test("change_item: release_month YYYY-MM or YYYY, fixed_price applies / magazine / free", () => {
  let d = data();
  const step = (set) => { const r = change(d, set); assert.equal(r.ok, true, r.err); d = r.data; };
  step({ release_month: "2026" });
  assert.equal(title(d).rel, "2026-01-01");
  assert.equal(title(d).relp, "y");
  step({ release_month: "2026-02" });
  assert.equal(title(d).rel, "2026-02-01");
  assert.equal(title(d).relp, undefined);
  step({ release_month: "2026" });
  step({ date: "2026-02-14" });
  assert.equal(title(d).relp, undefined, "a whole date clears year only");
  step({ fixed_price: "magazine" });
  assert.equal(title(d).fpx, "issn");
  step({ fixed_price: "applies" });
  assert.equal(title(d).fpx, undefined);
  assert.equal(change(d, { release_month: "02/2026" }).ok, false);
  assert.equal(change(d, { fixed_price: "maybe" }).ok, false);
  assert.equal(change(d, { release_month: "2026-02", date: "2026-02-01" }).ok, false);
});
