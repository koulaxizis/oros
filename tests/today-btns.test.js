// Πίνακας P2 (BR-TODAY-57, Chris 2026-12-21): the person's own action
// buttons, synced in the "today" slice, run through the command bar.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const A = require("../today/agg.js");
const L = require("../today/layout.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("btns: set, read, cleaned, capped, newest wins, older slices keep their bytes", () => {
  const plain = A.normData(null);
  assert.ok(!("btns" in plain), "no field until one is set");
  let d = A.setField(null, "btns", [{ l: "Νερό", q: "ένα ποτήρι νερό" }], 1000);
  assert.deepEqual(A.btnsOf(d), [{ l: "Νερό", q: "ένα ποτήρι νερό" }]);
  assert.deepEqual(A.btnsOf(A.setField(d, "btns", [{ l: "x\n", q: "y" }], 2000)), A.btnsOf(d), "control characters refused");
  assert.deepEqual(A.btnsOf(A.setField(d, "btns", [{ l: " x", q: "y" }], 2000)), A.btnsOf(d), "untrimmed refused");
  assert.deepEqual(A.btnsOf(A.setField(d, "btns", [{ l: "x", q: "y", extra: 1 }], 2000)), A.btnsOf(d), "no extra keys");
  const many = Array.from({ length: 13 }, (_, i) => ({ l: "b" + i, q: "open budget" }));
  assert.deepEqual(A.btnsOf(A.setField(d, "btns", many, 2000)), A.btnsOf(d), "at most 12");
  const cleared = A.setField(d, "btns", [], 3000);
  assert.deepEqual(A.btnsOf(cleared), []);
  assert.deepEqual(A.btnsOf(A.merge(d, cleared)), [], "the newer list wins, also when empty");
  assert.deepEqual(A.btnsOf(A.merge(cleared, d)), []);
  assert.equal(A.setField(d, "btns", [{ l: "Νερό", q: "ένα ποτήρι νερό" }], 5000).btns.m, 1000, "the same list is no change");
});

test("the widget is in the layout and every tab, after quick entry", () => {
  assert.ok(L.WIDGETS.btns);
  assert.equal(L.PROFILES.all.indexOf("btns"), L.PROFILES.all.indexOf("quick") + 1);
  for (const tab of ["all", "money", "work", "shop", "life"]) assert.ok(L.inTab("btns", tab));
});

test("a tap runs the words through the command bar, never AI, never a write of its own", () => {
  const sh = read("shell.js");
  const i = sh.indexOf("  window.__orosRunCommand = function (text) {");
  const fn = sh.slice(i, sh.indexOf("  };", i));
  assert.ok(i > 0);
  assert.match(fn, /var cmd = cmdParse\(q\);\n      if \(cmd && cmd\.kind !== "convert"\) cmdRun\(cmd\);\n      else openCmdBar\(q\);/);
  assert.match(fn, /var q = cmdClean\(text\);/);
  const tj = read("today/today.js");
  const w = tj.slice(tj.indexOf("function btnsWidget"), tj.indexOf("// Πίνακας W7: the shell's command bar"));
  assert.match(w, /w\.__orosRunCommand\(b\.q\)/);
  assert.match(tj, /H\.setSetting\("btns", list\)/);
  assert.doesNotMatch(w, /innerHTML|fetch\(/);
  assert.match(tj, /if \(id === "btns"\) return btnsWidget\(it\);/);
});

test("strings, help and Bible", () => {
  const tj = read("today/today.js");
  assert.ok(tj.includes('"w.btns": "My actions"') && tj.includes('"w.btns": "Οι ενέργειές μου"'));
  assert.ok(read("i18n/de/today.js").includes('"w.btns": "Meine Aktionen"'));
  assert.ok(read("today/help.en.txt").includes("`My actions`"));
  assert.ok(read("today/help.el.txt").includes("`Ενέργειές μου`"));
  assert.ok(read("i18n/de/help/today.txt").includes("`Meine Aktionen`"));
  assert.ok(read("OROS_BIBLE.md").includes("BR-TODAY-57"));
});
