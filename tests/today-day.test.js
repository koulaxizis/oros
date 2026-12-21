// Πίνακας items 15 + 16 (BR-TODAY-50): Your day on one line, empty cards fold.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const js = read("today/today.js"), de = read("i18n/de/today.js");

test("Your day: To-Do and Kanban only, three chips then +N", () => {
  assert.match(js, /var PLAN_APPS = \["todo", "kanban"\], CHIPS_MAX = 3;/);
  assert.match(js, /\.filter\(function \(r\) \{ return PLAN_APPS\.indexOf\(r\.app\) >= 0; \}\)/);
  assert.match(js, /"plan-chip plan-more", "\+" \+ \(todo\.length - CHIPS_MAX\)/);
  assert.equal(js.split('"ag.moreN": "').length, 3);
  assert.ok(de.indexOf('"ag.moreN": "') >= 0);
});

test("empty cards fold to the end; cmd, Needs you and Today stay", () => {
  assert.match(js, /var EMPTY_OK = \["cmd", "attn", "today"\];/);
  assert.match(js, /if \(node && !b\.group && EMPTY_OK\.indexOf\(it\.id\) < 0 && node\.querySelector\("\.w-none"\)\) \{/);
  // BR-TODAY-54 P1: they now go into one «Ήσυχα» line unless opened on this page
  assert.match(js, /if \(ui\.openEmpty && ui\.openEmpty\[x\[1\]\.id\]\) put\(win\(x\[0\], x\[1\]\), "", x\[1\]\);/);
  assert.match(js, /if \(quiet\.length\) put\(quietStrip\(quiet\)\);/);
  assert.match(js, /var DEDUPE_IDS = \["overdue", "today", "soon", "todos"\];/);
  ["none.\" + it.id", "ag.none", "ow.nothing", "ai.none"].forEach((k) => assert.ok(new RegExp('w-none", t\\("' + k.replace(/[.+]/g, "\\$&")).test(js), k));
});

test("help and Bible", () => {
  assert.ok(read("today/help.en.txt").indexOf("on one line: the first three") >= 0);
  assert.ok(read("today/help.el.txt").indexOf("σε μία γραμμή: τις τρεις πρώτες") >= 0);
  assert.ok(read("i18n/de/help/today.txt").indexOf("in einer Zeile: die ersten drei") >= 0);
  assert.ok(read("OROS_BIBLE.md").indexOf("BR-TODAY-50") >= 0);
});
