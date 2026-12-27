// Tests for gamekit/gamepad.js (PAD-1) and gamekit/palette.js (CB-1):
// controller buttons become the keys every game knows, held directions
// repeat, and the colour-blind switch stays on this device.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
global.localStorage = memStore();
global.window = undefined;
const P = require("../gamekit/gamepad.js");
const C = require("../gamekit/palette.js");

function pad(btns, axes) {
  const buttons = [];
  for (let i = 0; i < 17; i++) buttons.push({ pressed: btns.includes(i), value: btns.includes(i) ? 1 : 0 });
  return { id: "Test pad", buttons, axes: axes || [0, 0, 0, 0] };
}

test("gamepad: standard buttons map to the logical names", () => {
  assert.deepEqual(P.pressed(pad([0])), ["a"]);
  assert.deepEqual(P.pressed(pad([1, 2, 3])), ["b", "x", "y"]);
  assert.deepEqual(P.pressed(pad([12, 13, 14, 15])), ["up", "down", "left", "right"]);
  assert.deepEqual(P.pressed(pad([4, 5, 8, 9])), ["lb", "rb", "select", "start"]);
  assert.deepEqual(P.pressed(pad([6, 7, 10, 11, 16])), []);   // triggers, sticks, home: nothing
  assert.deepEqual(P.pressed(null), []);
  // an analogue trigger-style value counts past half way
  const p = pad([]); p.buttons[0] = { pressed: false, value: 0.8 };
  assert.deepEqual(P.pressed(p), ["a"]);
});

test("gamepad: the left stick is one clear direction, with a dead zone", () => {
  assert.deepEqual(P.pressed(pad([], [0.3, -0.4])), []);
  assert.deepEqual(P.pressed(pad([], [-0.9, 0.2])), ["left"]);
  assert.deepEqual(P.pressed(pad([], [0.6, 0.9])), ["down"]);
  assert.deepEqual(P.pressed(pad([], [0.1, -1])), ["up"]);
  // D-pad and stick the same way: one name, not two
  assert.deepEqual(P.pressed(pad([15], [1, 0])), ["right"]);
});

test("gamepad: a press fires once, a held direction repeats", () => {
  const step = P.repeater();
  assert.deepEqual(step(["a"], 0), ["a"]);
  assert.deepEqual(step(["a"], 1000), []);          // held A does not repeat
  assert.deepEqual(step([], 1010), []);
  assert.deepEqual(step(["a"], 1020), ["a"]);       // pressed again
  assert.deepEqual(step(["left"], 2000), ["left"]);
  assert.deepEqual(step(["left"], 2200), []);       // before the first repeat
  assert.deepEqual(step(["left"], 2290), ["left"]); // 280 ms
  assert.deepEqual(step(["left"], 2350), []);
  assert.deepEqual(step(["left"], 2380), ["left"]); // then every 90 ms
  assert.deepEqual(step(["left", "x"], 2400), ["x"]);
  assert.deepEqual(step([], 2410), []);
});

test("gamepad: every logical name has a key, Y is Ctrl+Z", () => {
  for (const n of ["up", "down", "left", "right", "a", "b", "x", "y", "start", "select"]) assert.ok(P.KEYS[n].code, n);
  assert.equal(P.KEYS.y.ctrl, true);
  assert.equal(P.KEYS.x.code, "Space");
  assert.equal(P.KEYS.start.code, "KeyP");
});

test("gamepad and palette: switches stay on this device", () => {
  assert.equal(P.enabled(), true);                  // on at first
  P.set(false); assert.equal(localStorage.getItem("oros-games-pad"), "0"); assert.equal(P.enabled(), false);
  P.set(true); assert.equal(localStorage.getItem("oros-games-pad"), null); assert.equal(P.enabled(), true);
  assert.equal(C.enabled(), false);                 // off at first
  assert.deepEqual(C.pick(["#f00", "#0f0"]), ["#f00", "#0f0"]);
  C.set(true); assert.equal(localStorage.getItem("oros-games-cb"), "1");
  assert.deepEqual(C.pick(["#f00", "#0f0"]), ["#E69F00", "#56B4E9"]);
  C.set(false); assert.equal(C.enabled(), false);
  assert.equal(C.COLOURS.length, 8);
  // the keys are device-local: sync must never carry them
  const syncSrc = fs.readFileSync(path.join(__dirname, "..", "sync.js"), "utf8");
  assert.ok(!syncSrc.includes("oros-games-pad") && !syncSrc.includes("oros-games-cb"));
});

test("every game loads the controller and the palette only when needed", () => {
  const root = path.join(__dirname, "..");
  const games = JSON.parse(fs.readFileSync(path.join(root, "apps.json"), "utf8")).apps
    .filter((a) => a.category === "Games").map((a) => a.id);
  assert.ok(games.length >= 50);
  for (const g of games) {
    const html = fs.readFileSync(path.join(root, g, "index.html"), "utf8");
    if (g === "gamecenter") {
      // the switches need both APIs at once
      assert.match(html, /gamekit\/gamepad\.js/, g);
      assert.match(html, /gamekit\/palette\.js/, g);
      continue;
    }
    // QA first-open budget: one small loader, nothing else up front
    assert.match(html, /<script src="\.\.\/gamekit\/extras\.js\?v=[^"]+"><\/script>/, g);
    assert.ok(!/gamekit\/(gamepad\.js|palette\.js|palette\.css)/.test(html), g);
  }
  const ex = fs.readFileSync(path.join(root, "gamekit", "extras.js"), "utf8");
  for (const k of ['add("gamepad.js")', 'add("palette.css")', 'add("palette.js")', '"gamepadconnected"', 'get("oros-games-pad") === "0"', 'get("oros-games-cb") !== "1"']) assert.ok(ex.includes(k), k);
  // the stylesheet goes last in <head>, so its colours win over the game's
  assert.match(ex, /\(doc\.head \|\| doc\.documentElement\)\.appendChild\(n\)/);
});
