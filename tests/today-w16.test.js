// Πίνακας W16 (BR-TODAY-43): settings in tabs, a search over them, areas as chips.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const js = read("today/today.js"), attn = read("today/attn.js"), de = read("i18n/de/today.js");

test("strings in EN, EL and DE", () => {
  ["sg.gen", "sg.src", "sg.notes", "sg.find", "sg.none"].forEach((k) => {
    assert.strictEqual(js.split('"' + k + '": "').length, 3, k);
    assert.ok(de.indexOf('"' + k + '": "') >= 0, k + " DE");
  });
});

test("four panes, every row in one of them", () => {
  assert.match(js, /var PANES = \[\["gen", gen\], \["attn", attn\], \["src", src\], \["notes", notes\]\];/);
  const body = js.slice(js.indexOf("  function settingsDialog() {"), js.indexOf("// ---------- 5. Keyboard"));
  assert.ok(body.indexOf("body.appendChild") < 0, "no row outside a pane");
  assert.match(body, /OrosTodayAttn\.settings\(attn, attnCtx\(\), "attn"\)/);
  assert.match(body, /OrosTodayAttn\.settings\(src, attnCtx\(\), "src"\)/);
  assert.match(body, /setTabs\(body, PANES\);/);
});

test("tabs are a keyboard tablist and the search ignores case and accents", () => {
  assert.match(js, /bar\.setAttribute\("role", "tablist"\);/);
  assert.match(js, /e\.key === "ArrowRight" \? i \+ 1 : e\.key === "ArrowLeft" \? i - 1/);
  assert.match(js, /normalize\("NFD"\)\.replace\(\/\[\\u0300-\\u036f\]\/g, ""\)/);
  assert.match(js, /none\.hidden = !q \|\| hits > 0;/);
  assert.match(read("today/today.css"), /#set-body \[hidden\] \{ display: none; \}/);
});

test("Attention settings split in two parts, areas as chips", () => {
  assert.match(attn, /function settings\(body, ctx, part\) \{/);
  assert.match(attn, /if \(part !== "src"\) \{/);
  assert.match(attn, /if \(part !== "attn"\) \{/);
  assert.match(attn, /"det-act area-chip"/);
  assert.match(attn, /c\.setAttribute\("aria-pressed", S\.areaOn\(state, a\) \? "true" : "false"\);/);
});

test("help and Bible", () => {
  assert.ok(read("today/help.en.txt").indexOf("four tabs") >= 0);
  assert.ok(read("today/help.el.txt").indexOf("τέσσερις καρτέλες") >= 0);
  assert.ok(read("i18n/de/help/today.txt").indexOf("vier Reiter") >= 0);
  assert.ok(read("OROS_BIBLE.md").indexOf("BR-TODAY-43") >= 0);
});
