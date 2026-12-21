// Πίνακας proposal 10 (BR-TODAY-67): orOS use, from Screen time on this device.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function shellST(store, now) {
  const ctx = { console, Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } },
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } } };
  ctx.window = ctx;
  ctx.document = { addEventListener: () => {}, querySelectorAll: () => [], hidden: false };
  ctx.addEventListener = () => {};
  ctx.setInterval = () => 1;
  Object.assign(ctx, { Math, JSON, Object, Array, Number, String, isFinite, WeakSet });
  vm.createContext(ctx);
  vm.runInContext(read("device/screentime.js").replace('typeof window !== "undefined" ? window : globalThis', "window"), ctx);
  return ctx.orosScreenTime;
}

test("rangeUse reads the last n days, writes nothing, off says so", () => {
  const now = new Date(2026, 11, 21, 12).getTime();
  const days = { "2026-12-21": { notes: 600, "~desk": 30 }, "2026-12-20": { notes: 300, music: 1200 }, "2026-12-10": { music: 999 } };
  const store = { "oros-screentime": JSON.stringify({ v: 1, on: true, days }) };
  const ST = shellST(store, now);
  const before = store["oros-screentime"];
  const t = ST.rangeUse(1);
  assert.equal(t.on, true);
  assert.equal(t.total, 630);
  assert.deepEqual(t.apps.map((a) => a.id), ["notes", "~desk"]);
  assert.equal(t.apps[1].name, "");
  const w = ST.rangeUse(7);
  assert.equal(w.days.length, 7);
  assert.equal(w.total, 2130);
  assert.deepEqual(w.apps.map((a) => [a.id, a.secs]), [["music", 1200], ["notes", 900], ["~desk", 30]]);
  assert.equal(store["oros-screentime"], before, "nothing written");
  store["oros-screentime"] = JSON.stringify({ v: 1, on: false, days });
  assert.deepEqual(JSON.parse(JSON.stringify(ST.rangeUse(7))), { on: false, total: 0, days: [], apps: [] });
});

test("the widget: on the board next to AI use, reads only, names hide under Sensitive work", () => {
  assert.deepEqual(L.WIDGETS.usage.sizes, ["S", "M", "L", "F"]);
  const all = L.PROFILES.all;
  assert.equal(all.indexOf("usage"), all.indexOf("ai") + 1);
  assert.ok(L.inTab("usage", "work") && L.inTab("usage", "life") && !L.inTab("usage", "money"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposal 10 (BR-TODAY-67)"), j = tj.indexOf("  // ---------- Πίνακας proposal 12 (BR-TODAY-66)");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|setOn|clear\(|setLimit|snapshot/);
  assert.match(w, /S\.rangeUse\(n\)/);
  assert.match(w, /if \(H\.strict && H\.strict\(\)\) \{ box\.appendChild\(el\("div", "more", t\("us\.strict"\)\)\); return box; \}/);
  assert.match(w, /H\.open\("settings", \{ section: "screentime" \}\)/);
  assert.match(tj, /localStorage\.getItem\("oros-today-usage"\)/);
  assert.match(tj, /if \(id === "usage"\) return usageWidget\(it, res\);/);
  assert.match(read("today/host.js"), /strict: function \(\) \{ return strictOn\(\); \}/);
});

test("strings in EN, EL and DE; help; Bible", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["w.usage", "d.usage", "us.set", "us.off", "us.range", "us.today", "us.week", "us.lt1", "us.desk", "us.sens", "us.strict", "us.app", "us.none", "us.local"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " EN+EL");
    assert.ok(de.indexOf('"' + k + '":') > 0, k + " DE");
  });
  assert.match(read("today/help.en.txt"), /`orOS use`/);
  assert.match(read("today/help.el.txt"), /`Χρήση του orOS`/);
  assert.match(read("i18n/de/help/today.txt"), /`orOS-Nutzung`/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-67 · Πίνακας proposal 10/);
});
