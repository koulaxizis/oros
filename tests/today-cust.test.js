// Πίνακας proposal 12 (BR-TODAY-66): your own cards, one number or one list.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("own cards: ids u:1..u:12, first free id, kept through parse, every tab", () => {
  assert.ok(L.isCust("u:1") && L.isCust("u:12"));
  assert.ok(!L.isCust("u:0") && !L.isCust("u:13") && !L.isCust("u:a") && !L.isCust("x:u:1"));
  let l = L.defaults();
  const ids = [];
  for (let i = 0; i < L.CUST_MAX; i++) { const r = L.newCust(l); l = r.l; ids.push(r.id); }
  assert.equal(ids[0], "u:1");
  assert.equal(ids[11], "u:12");
  assert.equal(L.newCust(l), null);
  l = L.remove(l, "u:3");
  assert.equal(L.newCust(l).id, "u:3");
  assert.ok(L.ids(L.parse(JSON.stringify(l))).includes("u:12"));
  assert.ok(L.inTab("u:1", "money") && L.inTab("u:1", "life"));
  assert.ok(!L.hidden(l).some(L.isCust));
});

test("own card options are cleaned: s, k, a, d only, valid values", () => {
  let l = L.newCust(L.defaults()).l;
  l = L.setOpt(l, "u:1", "s", "n");
  l = L.setOpt(l, "u:1", "k", "g:habit:w:h1");
  const it = () => L.norm(l).items.find((x) => x.id === "u:1");
  assert.deepEqual(it().o, { s: "n", k: "g:habit:w:h1" });
  const raw = JSON.parse(JSON.stringify(l));
  raw.items.find((x) => x.id === "u:1").o = { s: "x", k: "<b>", a: "To Do", d: "30", evil: "1" };
  assert.equal(L.norm(raw).items.find((x) => x.id === "u:1").o, undefined);
  raw.items.find((x) => x.id === "u:1").o = { s: "l", a: "todo", d: "14" };
  assert.deepEqual(L.norm(raw).items.find((x) => x.id === "u:1").o, { s: "l", a: "todo", d: "14" });
});

test("the card reads only: no storage, no innerHTML, no fetch; opens the app", () => {
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposal 12 (BR-TODAY-66)"), j = tj.indexOf("  // Πίνακας W7: the shell's command bar");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|sessionStorage|innerHTML|fetch\(|H\.act\(|setSetting/);
  assert.match(w, /H\.open\(x\.app\)/);
  assert.match(w, /H\.open\(app\)/);
  assert.match(w, /H\.days\(14\)/);
  assert.match(tj, /if \(L\.isCust\(id\)\) return custWidget\(it, res\);/);
  assert.match(tj, /custTools\(it, more\);/);
  assert.match(tj, /var n = L\.newCust\(layout\);/);
  assert.match(tj, /!on\.some\(L\.isCust\)/);
});

test("strings in EN, EL and DE; help in three languages; Bible", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["w.cust", "d.cust", "cu.what", "cu.num", "cu.list", "cu.app", "cu.days", "cu.pick", "cu.d0", "cu.d7", "cu.d14", "cu.listOf",
   "cu.g.money", "cu.g.per", "cu.g.count", "cu.late", "cu.today", "cu.week", "cu.unset", "cu.gone", "cu.none", "cu.moreN"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " EN+EL");
    assert.ok(de.indexOf('"' + k + '":') > 0, k + " DE");
  });
  assert.match(read("today/help.en.txt"), /`Your own card`/);
  assert.match(read("today/help.el.txt"), /`Δική σου κάρτα`/);
  assert.match(read("i18n/de/help/today.txt"), /`Deine eigene Karte`/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-66 · Πίνακας proposal 12/);
});
