// MAG-1 (ΠΡΦ-7 wave B): the screen magnifier (magnifier.js) and its
// wiring in shell.js, Settings and Quick settings.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const M = require("../magnifier.js");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("steps: up from off goes to the last zoom, down past the smallest turns off", () => {
  assert.deepStrictEqual(M.STEPS, [1.5, 2, 3, 4, 6, 8]);
  assert.strictEqual(M.stepUp(0, 4), 4);
  assert.strictEqual(M.stepUp(0, 5), 2, "an unknown last zoom = 2");
  assert.strictEqual(M.stepUp(2), 3);
  assert.strictEqual(M.stepUp(8), 8);
  assert.strictEqual(M.stepDown(3), 2);
  assert.strictEqual(M.stepDown(1.5), 0);
  assert.strictEqual(M.canonZoom(5), 0);
  // shell.js keeps the same steps
  assert.ok(read("shell.js").includes("var A11Y_MAGS = [1.5, 2, 3, 4, 6, 8];"));
});

test("origin: the point looked at, kept on the screen", () => {
  assert.deepStrictEqual(M.originFor(100, 50, 1280, 800), { x: 100, y: 50 });
  assert.deepStrictEqual(M.originFor(-5, 900, 1280, 800), { x: 0, y: 800 });
  assert.deepStrictEqual(M.originFor("x", null, 1280, 800), { x: 0, y: 0 });
});

test("a point in a frame lands on the screen through the frame's own scale", () => {
  // a 400 px wide frame drawn 800 px wide at (100, 60) by the magnifier at 2×
  assert.deepStrictEqual(M.frameToScreen({ left: 100, top: 60, width: 800, height: 600 }, 400, 300, 10, 20), { x: 120, y: 100 });
  assert.deepStrictEqual(M.frameToScreen({ left: 0, top: 0, width: 320, height: 200 }, 320, 200, 5, 7), { x: 5, y: 7 });
});

test("a long box is looked at from its start, a small one at its centre", () => {
  assert.deepStrictEqual(M.boxPoint({ left: 10, top: 10, width: 40, height: 20 }, 2, 1000), { x: 30, y: 20 });
  // 1000 px screen at 4× shows 250 px: a 900 px field is shown from its left part
  assert.deepStrictEqual(M.boxPoint({ left: 50, top: 0, width: 900, height: 30 }, 4, 1000), { x: 175, y: 15 });
});

test("wiring: shell, Settings, Quick settings, keys and help", () => {
  const sh = read("shell.js");
  assert.ok(/id: "magin", code: "Equal"/.test(sh) && /id: "magout", code: "Minus"/.test(sh));
  assert.ok(/case "magnifier":/.test(sh) && /case "magFocus":/.test(sh));
  assert.ok(sh.includes('sc.src = "magnifier.js?v=" + APP_VERSION;'), "loaded on demand only");
  assert.ok(!/<script[^>]+magnifier\.js/.test(read("index.html")), "not at start-up");
  const tr = read("translations.js");
  for (const k of ["sc.desc.magin", "sc.desc.magout", "qs.mag", "qs.mag.more", "qs.mag.dec"])
    assert.strictEqual(tr.split('"' + k + '":').length - 1, 2, k + " EN + EL");
  const sc = read("settings/core.js");
  for (const k of ["ac.mag", "ac.mag.on", "ac.mag.hint", "ac.mag.zoom", "ac.mag.focus", "ac.mag.focus.hint", "w.magnifier"])
    assert.strictEqual(sc.split('"' + k + '":').length - 1, 2, k + " EN + EL");
  assert.ok(read("qsettings.js").includes('host.a11y.set("magnifier", "toggle")'));
  for (const l of ["en", "el"]) {
    assert.ok(read("help/topics/shortcuts." + l + ".txt").includes("[[Ctrl+Alt+Shift+=]]"));
    assert.ok(read("settings/help." + l + ".txt").includes("[[Ctrl+Alt+Shift+-]]"));
  }
});
