// Πίνακας proposal 15 (BR-TODAY-73): pre-orders per title beside the print run.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const L = require("../today/layout.js");
const C = require("../publish/core.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function loadExt(data) {
  const store = { "oros-shop-data": JSON.stringify(data) };
  const win = { OrosSignal: require("../today/signal.js"), parent: {} };
  vm.runInNewContext(read("today/ext.js"), { window: win, localStorage: { getItem: (k) => (k in store ? store[k] : null) } });
  return win.OrosTodayExt;
}

test("Publishing keeps a title's print run, only when set", () => {
  const one = (run) => C.normalize({ ver: 1, titles: [Object.assign({ id: "t1aaaaaa", m: 1, t: "Βιβλίο", fmts: [] }, run === undefined ? {} : { run })] }).titles[0];
  assert.equal(one(300).run, 300);
  [undefined, 0, -5, 2e6, "x"].forEach((v) => assert.equal("run" in one(v), false, String(v)));
});

test("the provider lists titles with a shop product and their run", () => {
  const P = require("../publish/today.js");
  const d = { titles: [
    { id: "a1", t: "Α", run: 300, rel: "2027-02-01", fmts: [{ id: "f1", wp: { a: "acc", id: 81 } }, { id: "f2" }] },
    { id: "b1", t: "Β", fmts: [{ id: "f3" }] },
    { id: "c1", t: "Γ", fmts: [{ id: "f4", wp: { a: "acc", id: 90 } }] }] };
  const r = P.runs({ readJSON: () => d });
  assert.deepEqual(r, [{ id: "a1", t: "Α", run: 300, rel: "2027-02-01", pids: [81] }, { id: "c1", t: "Γ", run: 0, rel: "", pids: [90] }]);
  assert.deepEqual(P.runs({ readJSON: () => null }), []);
});

test("ext.preorders joins the pre-order titles with their copies", () => {
  const X = loadExt({ v: 1, shops: { s1: { m: 9, x: { site: "g.example",
    dates: { pre: [{ id: 81, n: "Α", r: "2027-02-01", pe: "2027-01-25", st: "preorder" }, { id: 82, n: "Old", r: "2026-01-01", st: "released" }, { id: 83, n: "Β", r: "", st: "tba" }] },
    titles: { rows: [{ id: 81, n: "Α", q: 34, o: 30 }] } } } } });
  const r = JSON.parse(JSON.stringify(X.preorders({ res: { apps: [] } })));
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].rows.map((x) => [x.n, x.q, x.o, x.st]), [["Α", 34, 30, "preorder"], ["Β", 0, 0, "tba"]]);
});

test("the widget is on the board, reads only, opens Publishing or Shop", () => {
  assert.deepEqual(L.WIDGETS.pre.sizes, ["S", "M", "L", "F"]);
  assert.equal(L.PROFILES.all.indexOf("pre"), L.PROFILES.all.indexOf("titles") + 1);
  assert.equal(L.PROFILES.shop.indexOf("pre"), L.PROFILES.shop.indexOf("titles") + 1);
  assert.ok(L.inTab("pre", "shop") && !L.inTab("pre", "money"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposal 15 (BR-TODAY-73)"), j = tj.indexOf("  // Πίνακας W7: the shell's command bar");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|H\.act\(/);
  assert.match(w, /H\.open\("publish", \{ title: ti\.id \}\)/);
  assert.match(w, /H\.open\("shop", \{ shop: s\.acct, view: "products" \}\)/);
  assert.match(tj, /localStorage\.getItem\("oros-today-pre"\)/);
  assert.match(tj, /if \(id === "pre"\) return preWidget\(it, res\);/);
  assert.match(read("today/host.js"), /    runs: runs,/);
  assert.match(read("publish/app.js"), /field\(t\("f\.run"\), runIn\)/);
});

test("strings in EN, EL and DE; help in three languages; Bible", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["w.pre", "d.pre", "pr.copies", "pr.orders", "pr.run", "pr.noRun", "pr.rel", "pr.tba", "pr.end", "pr.row", "pr.over", "pr.setRun"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " EN+EL");
    assert.ok(de.indexOf('"' + k + '":') > 0, k + " DE");
  });
  const pa = read("publish/app.js");
  assert.equal(pa.split('"f.run":').length - 1, 2);
  assert.match(read("i18n/de/publish.js"), /"f\.run":/);
  assert.match(read("today/help.en.txt"), /`Pre-orders`/);
  assert.match(read("today/help.el.txt"), /`Προπαραγγελίες`/);
  assert.match(read("i18n/de/help/today.txt"), /`Vorbestellungen`/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-73 · Πίνακας proposal 15/);
});
