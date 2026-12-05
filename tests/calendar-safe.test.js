// CAL-SAFE (2026-12-04): Calendar never writes over a stored calendar
// it could not read. On 2026-11-29 an orOS update left calendar/occur.js
// unloaded for one Calendar start; loadState threw, reset to the three
// seed labels and wrote that over DATA_KEY, and sync carried the empty
// calendar to every device. Checked in the real page too (Playwright,
// occur.js blocked: the stored 262 events stay, the banner shows).
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const js = read("calendar/calendar.js");

function body(name) {
  const at = js.indexOf("function " + name + "(");
  assert.ok(at > 0, name + " exists");
  let i = js.indexOf("{", at), depth = 0;
  for (let j = i; j < js.length; j++) {
    if (js[j] === "{") depth++;
    else if (js[j] === "}" && --depth === 0) return js.slice(i, j + 1);
  }
  throw new Error("unbalanced " + name);
}

test("loadState: a missing occur.js or an unreadable blob marks the page read-only and writes nothing", () => {
  const b = body("loadState");
  assert.match(b, /if \(raw && !OCC\) throw/);
  assert.match(b, /loadBroken = true;/);
  assert.match(b, /localStorage\.setItem\(RESCUE_KEY, raw\)/);
  assert.match(b, /if \(!loadBroken\) writeStore\(\);/);
  assert.doesNotMatch(b.replace("if (!loadBroken) writeStore();", "").replace(/\/\/[^\n]*/g, ""), /writeStore\(\)/);
  // OCC is read before the boot calls loadState.
  assert.ok(js.indexOf("var OCC = window.OrosCalOccur;") < js.indexOf("\n  loadState();\n"));
});

test("read-only page: no store write, no save, no sync result, no live slice", () => {
  assert.match(body("writeStore"), /^\{\s*if \(loadBroken\) return false;/);
  assert.match(body("saveState"), /^\{\s*if \(loadBroken\) \{[^}]*return; \}/);
  assert.match(body("setFromSync"), /^\{\s*if \(loadBroken\) return;/);
  assert.match(js, /if \(!loadBroken && syncApi && typeof syncApi\.registerSlice === "function"\) \{\s*syncApi\.registerSlice\(\s*"calendar",/);
  assert.match(js, /\n  loadState\(\);\n  applyI18n\(\);\n  showLoadBroken\(\);/);
});

test("the banner is built with textContent and is in English, Greek and German", () => {
  const b = body("showLoadBroken");
  assert.doesNotMatch(b, /innerHTML/);
  for (const k of ["load.broken", "load.reload"]) {
    assert.strictEqual(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(read("i18n/de/calendar.js").includes('"' + k + '":'), k + " in DE");
  }
});
