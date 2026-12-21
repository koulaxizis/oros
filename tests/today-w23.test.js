// Πίνακας W23 (BR-TODAY-38): simple view.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const js = read("today/today.js"), at = read("today/attn.js"), de = read("i18n/de/today.js");

test("simple view is decided once per device", () => {
  assert.match(js, /var SIMPLE_KEY = "oros-today-simple";/);
  assert.match(js, /var SIMPLE_IDS = \["cmd", "attn", "overdue", "today", "soon"\];/);
  assert.match(js, /localStorage\.setItem\(SIMPLE_KEY, used \? "0" : "1"\)/);
  assert.match(js, /\["oros-today-layout", "oros-today-sets", "oros-today-tab", "oros-today-tips"\]/);
  assert.match(js, /function isSimple\(\) \{ return simple && !editing && sets\.mode !== "focus"; \}/);
});

test("simple view draws few widgets, no tabs, and a way out", () => {
  assert.match(js, /if \(isSimple\(\) && SIMPLE_IDS\.indexOf\(it\.id\) < 0\) return;/);
  assert.match(js, /if \(editing \|\| sets\.mode === "focus" \|\| isSimple\(\)\) return null;/);
  assert.match(js, /max: isSimple\(\) \? 5 : 0,/);
  assert.match(js, /"simple-more"/);
  assert.match(js, /check\(t\("sv\.on"\), t\("sv\.onHint"\), simple,/);
});

test("Attention caps its lines and offers the rest", () => {
  assert.match(at, /var budget = ctx\.max > 0 \? ctx\.max : Infinity, cut = 0;/);
  assert.match(at, /cut \+= r\.folded\.length \+ r\.forgotten\.length;/);
  assert.match(at, /ctx\.t\("a\.cutN", \{ n: cut \}\)/);
});

test("strings in EN, EL and DE", () => {
  ["sv.more", "sv.on", "sv.onHint", "sv.off", "a.cutN"].forEach((k) => {
    assert.strictEqual(js.split('"' + k + '": "').length, 3, k);
    assert.ok(de.indexOf('"' + k + '"') >= 0, k + " DE");
  });
});
