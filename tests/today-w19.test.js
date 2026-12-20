// Πίνακας W19 (BR-TODAY-46): j/k, x, s, / and ? on the Dashboard.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const js = read("today/today.js"), attn = read("today/attn.js"), de = read("i18n/de/today.js");

test("keys only when nothing is typed, no dialog, no modifiers, not in Customise", () => {
  assert.match(js, /var KEYS = \["j", "k", "x", "s", "\/", "\?"\];/);
  assert.match(js, /if \(e\.ctrlKey \|\| e\.metaKey \|\| e\.altKey \|\| e\.defaultPrevented\) return;/);
  assert.match(js, /typing\(e\.target\) \|\| document\.querySelector\("dialog\[open\]"\) \|\| editing\) return;/);
  assert.match(js, /\/\^\(INPUT\|TEXTAREA\|SELECT\)\$\/\.test\(t0\.tagName\)/);
  assert.match(js, /wireKeys\(\);/);
});

test("x and s act on the line of Needs you through Attention", () => {
  assert.match(attn, /x: function \(\) \{ done\(S\.snooze\(state, s, "change", today\), ctx\.t\("a\.hidKnown"\)\); \}/);
  assert.match(attn, /s: function \(\) \{ done\(S\.snooze\(state, s, "tomorrow", today\), ctx\.t\("a\.hidTomorrow"\)\); \}/);
  assert.match(attn, /keyAct: function \(k, which\)/);
  assert.match(js, /A\.keyAct\(li\.getAttribute\("data-k"\), e\.key\)/);
});

test("the keys dialog is text only, in EN, EL and DE", () => {
  const body = js.slice(js.indexOf("function keysDialog()"), js.indexOf("function wireKeys()"));
  assert.ok(body.indexOf("innerHTML") < 0);
  ["ky.title", "ky.jk", "ky.enter", "ky.x", "ky.s", "ky.slash", "ky.q"].forEach((k) => {
    assert.equal(js.split('"' + k + '": "').length, 3, k);
    assert.ok(de.indexOf('"' + k + '": "') >= 0, k + " DE");
  });
});

test("help and Bible", () => {
  assert.ok(read("today/help.en.txt").indexOf("[[J]] and [[K]]") >= 0);
  assert.ok(read("today/help.el.txt").indexOf("[[J]] και [[K]]") >= 0);
  assert.ok(read("i18n/de/help/today.txt").indexOf("[[J]] und [[K]]") >= 0);
  assert.ok(read("OROS_BIBLE.md").indexOf("BR-TODAY-46") >= 0);
});
