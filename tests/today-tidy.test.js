// Πίνακας items 18–21 (BR-TODAY-52): source groups, feed forms in Settings, no clock, no holes.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const js = read("today/today.js"), attn = read("today/attn.js"), de = read("i18n/de/today.js");
const L = require("../today/layout.js");

test("18: three or more lines of one outside source fold; orOS tasks never", () => {
  assert.match(attn, /var GROUP_MIN = 3, openSrc = \{\};/);
  assert.match(attn, /if \(s\.producer === "oros" \|\| per\[s\.source\] < GROUP_MIN\) \{ ul\.appendChild\(itemEl\(ctx, s, today\)\); return; \}/);
  assert.match(attn, /tx\.appendChild\(ctx\.el\("span", "r-title", src \+ " · " \+ items\.length\)\);/);
  assert.match(attn, /b\.setAttribute\("aria-expanded", open \? "true" : "false"\);/);
});

test("19: the feeds card has no forms; Settings › Sources has them", () => {
  const w = attn.slice(attn.indexOf("function feedsWidget("), attn.indexOf("// ---------- Settings section"));
  assert.ok(w.indexOf("folderForm(ctx)") < 0, "no folder form in the card");
  assert.match(w, /urlSection\(ctx, true\)/);
  assert.match(attn, /if \(noForm\) return sec;/);
  assert.match(js, /openSources: function \(\) \{ setPane = "src"; settingsDialog\(\); \}/);
  assert.equal(js.split('"f.settings": "').length, 3);
  assert.ok(de.indexOf('"f.settings": "') >= 0);
});

test("20: no clock in the default and work profiles", () => {
  ["all", "freelancer", "shop"].forEach((p) => assert.ok(!L.PROFILES[p].includes("clock"), p));
  assert.ok(L.PROFILES.home.includes("clock"));
  assert.ok(!L.ids(L.defaults()).includes("clock"));
});

test("21: a short row is filled to the edge (since BR-TODAY-54 by layout.js pack)", () => {
  const r = L.pack([{ w: 6, h: 10 }, { w: 3, h: 10 }], 12);
  assert.deepEqual(r.places.map((p) => [p.x, p.w]), [[0, 6], [6, 6]]);
  assert.equal(r.gaps, 0);
  assert.match(js, /var res = L\.pack\(cards\.map\(function \(c\) \{ return \{ w: c\.w, h: c\.h, seg: c\.seg \}; \}\), 12\);/);
});

test("help and Bible", () => {
  assert.ok(read("today/help.en.txt").indexOf("glarolykoi.net · 4") >= 0);
  assert.ok(read("today/help.el.txt").indexOf("Ρυθμίσεις › Πηγές") >= 0);
  assert.ok(read("i18n/de/help/today.txt").indexOf("Einstellungen › Quellen") >= 0);
  assert.ok(read("OROS_BIBLE.md").indexOf("BR-TODAY-52") >= 0);
});
