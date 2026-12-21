// Πίνακας proposal 27 (BR-TODAY-77): sync and orOS Drive state on the Dashboard.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("the shell gives counts and times only", () => {
  const sh = read("shell.js");
  const i = sh.indexOf("    syncInfo: function () {"), j = sh.indexOf("\n    }\n  };", i);
  assert.ok(i > 0 && j > i);
  const f = sh.slice(i, j);
  assert.doesNotMatch(f, /getUserInfo|syncUserEmail|email|heldSlices\(\)\.map|lastError: s/);
  assert.match(f, /held = S && S\.heldSlices \? S\.heldSlices\(\)\.length : 0/);
  assert.match(f, /err: !!state\.syncAutoErr/);
  assert.match(sh, /state\.syncOkAt = Date\.now\(\);/);
  assert.match(sh, /syncOkAt: {8}0,/);
});

test("the widget is on the board, reads only, opens Settings › Sync", () => {
  assert.deepEqual(L.WIDGETS.sync.sizes, ["S", "M", "L"]);
  assert.equal(L.PROFILES.all[L.PROFILES.all.length - 1], "sync");
  assert.ok(L.inTab("sync", "work") && L.inTab("sync", "life") && !L.inTab("sync", "money"));
  const tj = read("today/today.js");
  const i = tj.indexOf("  // ---------- Πίνακας proposal 27 (BR-TODAY-77)"), j = tj.indexOf("  // ---------- Πίνακας proposal 31 (BR-TODAY-76)");
  assert.ok(i > 0 && j > i);
  const w = tj.slice(i, j);
  assert.doesNotMatch(w, /localStorage|innerHTML|fetch\(|H\.act\(|orosSync|reconcile|push\(\)/);
  assert.match(w, /H\.open\("settings", \{ section: "sync" \}\)/);
  assert.match(w, /line\(t\("sy\.fileErr"\), true\)/);
  assert.match(tj, /localStorage\.getItem\("oros-today-sync"\)/);
  assert.match(tj, /if \(id === "sync"\) return syncWidget\(it\);/);
  assert.match(tj, /window\.addEventListener\("pagehide", syOff\);/);
  const h = read("today/host.js");
  assert.match(h, /    syncInfo: syncInfo,\n    onSync: onSync,/);
});

test("strings in EN, EL and DE; help in three languages; Bible", () => {
  const tj = read("today/today.js"), de = read("i18n/de/today.js");
  ["w.sync", "d.sync", "sy.off", "sy.offline", "sy.err", "sy.busy", "sy.ok", "sy.last", "sy.files", "sy.files1", "sy.fileErr",
   "sy.wait", "sy.wait1", "sy.held", "sy.held1", "sy.bk", "sy.bkNone", "sy.open"].forEach((k) => {
    assert.equal(tj.split('"' + k + '":').length - 1, 2, k + " EN+EL");
    assert.ok(de.indexOf('"' + k + '":') > 0, k + " DE");
  });
  assert.match(read("today/help.en.txt"), /`Sync` shows whether/);
  assert.match(read("today/help.el.txt"), /`Συγχρονισμός` δείχνει/);
  assert.match(read("i18n/de/help/today.txt"), /`Synchronisierung` zeigt/);
  assert.match(read("OROS_BIBLE.md"), /BR-TODAY-77 · sync and orOS Drive state/);
});
