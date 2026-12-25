// Quick settings: Pick a colour (QS-PICK-1, Soffitta wave 2 tool 2,
// Chris 2026-12-20).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const Q = require(path.join(ROOT, "qsettings.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("only a colour ever comes out of pickHex", () => {
  assert.equal(Q.pickHex("#1A2B3C"), "#1a2b3c");
  assert.equal(Q.pickHex("abc"), "#aabbcc");
  assert.equal(Q.pickHex("rgb(255, 0, 16)"), "#ff0010");
  assert.equal(Q.pickHex("rgba(1,2,3,0.5)"), "#010203");
  for (const bad of ["", null, undefined, "red", "#12345", "rgb(256,0,0)", "#123456;background:url(x)", "url(#123456)", "expression(1)"]) {
    assert.equal(Q.pickHex(bad), null, String(bad));
  }
});

test("HEX, RGB and HSL as CSS writes them", () => {
  assert.deepEqual(Q.pickFormats("#1a2b3c"), { hex: "#1A2B3C", rgb: "rgb(26, 43, 60)", hsl: "hsl(210, 40%, 17%)" });
  assert.deepEqual(Q.pickFormats("#ffffff"), { hex: "#FFFFFF", rgb: "rgb(255, 255, 255)", hsl: "hsl(0, 0%, 100%)" });
  assert.deepEqual(Q.pickFormats("#ff0000"), { hex: "#FF0000", rgb: "rgb(255, 0, 0)", hsl: "hsl(0, 100%, 50%)" });
  assert.deepEqual(Q.pickFormats("#00ff80"), { hex: "#00FF80", rgb: "rgb(0, 255, 128)", hsl: "hsl(150, 100%, 50%)" });
  assert.equal(Q.pickFormats("nope"), null);
});

test("the last 8 colours: newest first, each once, junk dropped", () => {
  assert.deepEqual(Q.pickList(null, "#000"), ["#000000"]);
  assert.deepEqual(Q.pickList('["#fff","x",{"a":1},"#FFFFFF"]', "#000"), ["#000000", "#ffffff"]);
  assert.deepEqual(Q.pickList('["#111111","#222222"]', "#222222"), ["#222222", "#111111"]);
  assert.deepEqual(Q.pickList("{not json", null), []);
  assert.deepEqual(Q.pickList('{"a":1}', null), []);
  const many = JSON.stringify(Array.from({ length: 12 }, (_, i) => "#0000" + (10 + i)));
  assert.equal(Q.pickList(many, "#ffffff").length, 8);
});

test("the pill, its menu and the shell's toast are wired; colours reach styles only through pickHex", () => {
  const qs = read("qsettings.js");
  assert.match(qs, /parts\.pick = pill\(IC\.drop, function \(\) \{ close\(\); pickColour\(\); \}/, "closes in the same click, keeps its permission");
  assert.match(qs, /function pickOk\(\) \{ return typeof root\.EyeDropper === "function"; \}/);
  assert.match(qs, /parts\.pick\.box\.hidden = !ok;/);
  assert.match(qs, /var h = pickHex\(r && r\.sRGBHex\);\s+if \(!h\) return;/);
  assert.match(qs, /var PICK_KEY = "oros-qs-colours";/);
  // Every style colour is from pickRecent (pickList → pickHex) or pickFormats.
  assert.match(qs, /parts\.pickBig\.style\.backgroundColor = f\.hex;/);
  assert.match(qs, /b\.style\.backgroundColor = c;/);
  assert.match(qs, /b\.firstChild\.textContent = f\[k\];/);
  const sh = read("shell.js");
  assert.match(sh, /toast: function \(kind, msg\) \{ scToast\(kind === "ok" \? "" : kind, msg\); \},/);
  const tr = read("translations.js");
  for (const k of ["qs.pick", "qs.pick.more", "qs.pick.copy", "qs.pick.copied", "qs.pick.nocopy", "qs.pick.none", "qs.pick.recent", "qs.pick.again"]) {
    assert.equal(tr.split('"' + k + '":').length - 1, 2, k);
  }
  assert.match(read("help/topics/appearance.en.txt"), /`Pick a colour`/);
  assert.match(read("help/topics/appearance.el.txt"), /`Επιλογή χρώματος`/);
});

// QS-SHADE (Soffitta round 2): five shades, lightest first, only #rrggbb.
test("pickShades: 50/25 % white, the colour, 25/50 % black", function () {
  assert.deepEqual(Q.pickShades("#000000"), ["#808080", "#404040", "#000000", "#000000", "#000000"]);
  assert.deepEqual(Q.pickShades("#ffffff"), ["#ffffff", "#ffffff", "#ffffff", "#bfbfbf", "#808080"]);
  var sh = Q.pickShades("#1A2B3C");
  assert.equal(sh.length, 5);
  assert.equal(sh[2], "#1a2b3c");
  sh.forEach(function (c) { assert.match(c, /^#[0-9a-f]{6}$/); });
  assert.equal(Q.pickShades("red; background:url(x)"), null);
  assert.equal(Q.pickShades(null), null);
});
