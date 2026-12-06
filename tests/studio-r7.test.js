// STUDIO-DAW R7: views (screensets), the track menu and exact track colours.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "studio/core.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("normViews: always five slots, values bounded", () => {
  const v = C.normViews([{ n: "Mix", z: 40, x: -3, y: 120.6, k: true, m: 1, e: "p" }, "x", { z: "big" }]);
  assert.equal(v.length, C.VIEWS);
  assert.deepEqual(v[0], { n: "Mix", z: 40, x: 0, y: 121, k: true, m: false, f: false, l: false, e: "p" });
  assert.deepEqual(v.slice(1), [null, null, null, null]);
  assert.deepEqual(C.normViews(null), [null, null, null, null, null]);
});

test("shades: a folder's tracks lighter to darker around its colour; hex round trip", () => {
  for (const c of C.COLORS) assert.equal(C.hslHex(...C.hexHsl(c)), c, c);
  const s = C.shades("#e06c75", 3);
  assert.equal(s[1], "#e06c75");
  assert.ok(C.hexHsl(s[0])[2] > C.hexHsl(s[1])[2] && C.hexHsl(s[2])[2] < C.hexHsl(s[1])[2]);
  assert.deepEqual(C.shades("#4fc4cf", 1), ["#4fc4cf"]);
  assert.equal(C.normTrack({ id: "taaa0001", m: 1, p: "pabc0001", color: "#e06c75", rgb: C.shades("#e06c75", 2)[0] }).rgb, C.shades("#e06c75", 2)[0]);
});

test("Studio: the track menu, exact colours, views, strings, help", () => {
  const js = read("studio/studio.js"), html = read("studio/index.html"), de = read("i18n/de/studio.js");
  for (const id of ["vw-btn", "vw-dlg", "vw-list", "vw-close", "track-rgb", "track-rgb-any"]) assert.ok(html.includes('id="' + id + '"'), id);
  assert.match(js, /var hd = e\.target\.closest && e\.target\.closest\("\.row\.track > \.head"\);/);
  assert.match(js, /setTrack\(tr\.id, \{ color: v, rgb: undefined \}\)/, "a swatch replaces an exact colour");
  assert.match(js, /views: C\.normViews\(p\.views\)/);
  assert.match(js, /run: function \(\) \{ return sel\(\) \? clipMenuAtSel\(\) : trackMenuAtSel\(\); \}/);
  for (let i = 1; i <= 5; i++) assert.ok(js.includes('{ id: "view' + i + '"') && js.includes('{ id: "viewSave' + i + '"'), "view " + i);
  const keys = [...new Set((js.match(/"(trm|vw)\.[a-zA-Z]+"/g) || []).map((s) => s.slice(1, -1)))].concat(["trm.exact", "vw.btn", "vw.title", "vw.hint", "ac.views", "ac.view1", "ac.viewSave5", "ac.tMenu"]);
  for (const k of new Set(keys)) {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  }
  assert.ok(read("studio/help.en.txt").includes("## Views and track colours"));
  assert.ok(read("studio/help.el.txt").includes("## Όψεις και χρώματα καναλιών"));
  assert.ok(read("i18n/de/help/studio.txt").includes("## Ansichten und Spurfarben"));
});
