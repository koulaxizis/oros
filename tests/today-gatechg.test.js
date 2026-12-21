// Πίνακας proposal 28 (BR-TODAY-78): Claude's changes today, with Undo through Settings.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("host.gateChanges: today only, newest first as the Gate gives them, plain fields", () => {
  const h = read("today/host.js");
  const i = h.indexOf("  function gateChanges() {"), j = h.indexOf("  var STATS_APPS", i);
  assert.ok(i > 0 && j > i);
  const now = new Date(), mid = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const ctx = { readJSON: (k) => (k === "oros-gate" ? { on: true } : null), root: { orosGate: {
    changes: () => [
      { id: "abc123", t: mid + 3600e3, app: "budget", n: "budget_add", k: 2, dv: "PC", done: 0, undo: true },
      { id: "abc124", t: mid + 1800e3, app: "kanban", n: "kanban_add_cards", k: 1, dv: "Phone", done: 5, undo: false },
      { id: "old001", t: mid - 1000, app: "budget", n: "budget_add", k: 1, dv: "PC", done: 0, undo: true },
      { t: mid + 10, app: "x" }
    ],
    apps: () => [{ id: "budget", name: "Έσοδα & Έξοδα" }]
  } } };
  vm.createContext(ctx);
  vm.runInContext(h.slice(i, j) + "\nthis.out = gateChanges();", ctx);
  assert.equal(ctx.out.length, 2);
  assert.equal(JSON.stringify(ctx.out[0]), JSON.stringify({ id: "abc123", t: mid + 3600e3, app: "budget", name: "Έσοδα & Έξοδα", n: "budget_add", k: 2, dv: "PC", done: false, undo: true }));
  assert.equal(ctx.out[1].name, "kanban");
  assert.equal(ctx.out[1].done, true);
  const off = Object.assign({}, ctx, { readJSON: () => ({ on: false }) });
  vm.createContext(off);
  vm.runInContext(h.slice(i, j) + "\nthis.out = gateChanges();", off);
  assert.equal(off.out[0].undo, false, "no Undo where the Gate is off");
  const none = { root: {}, readJSON: () => null };
  vm.createContext(none);
  vm.runInContext(h.slice(i, j) + "\nthis.out = gateChanges();", none);
  assert.equal(none.out, null);
  assert.match(h, /    gateChanges: gateChanges,/);
});

test("the widget reads only; Undo goes to Settings, which undoes with the Gate's own code", () => {
  assert.deepEqual(L.WIDGETS.gatechg.sizes, ["S", "M", "L"]);
  assert.equal(L.PROFILES.all.indexOf("gatechg"), L.PROFILES.all.indexOf("usage") + 1);
  assert.ok(L.inTab("gatechg", "work") && !L.inTab("gatechg", "money"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposal 28 (BR-TODAY-78)"), j = tj.indexOf("  // ---------- Πίνακας proposal 27 (BR-TODAY-77)");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|H\.act\(|orosGate|\.undo\(/);
  assert.match(w, /H\.open\("settings", \{ section: "services", item: "gate", undo: e\.id \}\)/);
  assert.match(tj, /localStorage\.getItem\("oros-today-gatechg"\)/);
  assert.match(tj, /if \(id === "gatechg"\) return gatechgWidget\(it\);/);
  const st = read("settings/settings.js");
  assert.match(st, /tg\.section !== "services" \|\| tg\.item !== "gate" \|\| typeof tg\.undo !== "string" \|\| !\/\^\[a-z0-9\]\{4,30\}\$\/\.test\(tg\.undo\)/);
  assert.match(st, /!G\.canUndo\(tg\.undo\)/);
  assert.match(st, /gateUndoTarget\(target\);/);
  assert.match(st, /      gateUndoTarget\(tg\);\n    \};/);
  assert.equal(st.split("Promise.resolve(G.undo(").length - 1, 1, "one undo path for the list and the Dashboard");
});

test("strings in EN, EL and DE; help in three languages; Bible", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["w.gatechg", "d.gatechg", "gc.none", "gc.items", "gc.item1", "gc.undo", "gc.undoFor", "gc.done", "gc.more", "gc.hint", "gc.n", "gc.n1"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " EN+EL");
    assert.ok(de.indexOf('"' + k + '":') > 0, k + " DE");
  });
  assert.match(read("today/help.en.txt"), /`Claude's changes today`/);
  assert.match(read("today/help.el.txt"), /`Αλλαγές του Claude σήμερα`/);
  assert.match(read("i18n/de/help/today.txt"), /`Claudes Änderungen heute`/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-78 · Claude's changes today/);
});
