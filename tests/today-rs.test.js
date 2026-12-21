// Πίνακας proposal 21 (BR-TODAY-71): creators' shares, Paid → Budget.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function loadExt(data, locked) {
  const store = { "oros-shop-data": JSON.stringify(data) };
  const parent = { orosLock: { apps: { allowed: (id) => !(locked && id === "shop") } } };
  const win = { OrosSignal: require("../today/signal.js") };
  win.parent = parent;
  const ctx = { window: win, localStorage: { getItem: (k) => (k in store ? store[k] : null) } };
  vm.runInNewContext(read("today/ext.js"), ctx);
  return win.OrosTodayExt;
}

test("ext.splits: each shop's creators, owed first; nothing while Shop is locked or off", () => {
  const data = { v: 1, shops: {
    b: { m: 5, cur: "EUR", x: { site: "b.example", splits: { since: "2026-01-01", rows: [{ n: "Anna", inc: 1000, pay: 1000, rem: 0 }, { n: "Kostas", inc: 5000, pay: 1000, rem: 4000 }, { n: "", rem: 9 }] } } },
    a: { m: 3, x: { site: "a.example" } },
    c: { m: 3, cur: "eur", x: { splits: { rows: [{ n: "Zoe", rem: 100 }] } } }
  } };
  const X = loadExt(data, false);
  const r = JSON.parse(JSON.stringify(X.splits({ res: { apps: [{ id: "shop", on: true }] } })));
  assert.equal(r.length, 2);
  assert.equal(r[0].acct, "b");
  assert.deepEqual(r[0].rows.map((x) => x.n), ["Kostas", "Anna"]);
  assert.equal(r[0].cur, "EUR");
  assert.equal(r[1].cur, "");                 // not a currency code
  assert.equal(r[1].site, "");
  assert.equal(X.splits({ res: { apps: [{ id: "shop", on: false }] } }).length, 0);
  assert.equal(loadExt(data, true).splits({ res: { apps: [] } }).length, 0);
});

test("the widget is on the board, reads only; Paid opens Budget with the amount", () => {
  assert.deepEqual(L.WIDGETS.rs.sizes, ["S", "M", "L", "F"]);
  assert.equal(L.PROFILES.all.indexOf("rs"), L.PROFILES.all.indexOf("owed") + 1);
  assert.equal(L.PROFILES.shop.indexOf("rs"), L.PROFILES.shop.indexOf("owed") + 1);
  assert.ok(L.inTab("rs", "money") && L.inTab("rs", "shop") && !L.inTab("rs", "life"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposal 21 (BR-TODAY-71)"), j = tj.indexOf("  // Πίνακας W7: the shell's command bar");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|H\.act\(/);
  assert.match(w, /H\.open\("budget", \{ newTx: \{ n: t\("rs\.note", \{ n: r\.n \}\), a: r\.rem \} \}\)/);
  assert.match(w, /H\.open\("shop", \{ shop: s\.acct, view: "partners", q: r\.n \}\)/);
  assert.match(w, /if \(H\.strict && H\.strict\(\)\)/);
  assert.match(w, /cashMoney\(r\.rem, cur\)/);
  assert.match(tj, /localStorage\.getItem\("oros-today-rs"\)/);
  assert.match(tj, /if \(id === "rs"\) return rsWidget\(it, res\);/);
  const bj = read("budget/budget.js");
  assert.match(bj, /x\.newTx\.a >= 1 && x\.newTx\.a <= 1e11 \? Math\.round\(x\.newTx\.a\) : 0;/);
  assert.match(bj, /txDialog\(null, nn \|\| na \? \{ k: "o", n: nn, a: na \} : null\);/);
});

test("strings in EN, EL and DE; help in three languages; Bible", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["w.rs", "d.rs", "rs.owed", "rs.none", "rs.paid", "rs.paidTo", "rs.row", "rs.payd", "rs.note", "rs.more", "rs.hint"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " EN+EL");
    assert.ok(de.indexOf('"' + k + '":') > 0, k + " DE");
  });
  assert.match(read("today/help.en.txt"), /`Creators' shares`/);
  assert.match(read("today/help.el.txt"), /`Μερίδια δημιουργών`/);
  assert.match(read("i18n/de/help/today.txt"), /`Anteile der Urheber`/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-71 · Πίνακας proposal 21/);
});
