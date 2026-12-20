// Πίνακας W13 (Chris 2026-12-20): the Dashboard at the start (DASH-START,
// shell.js, a setting of this device, off until turned on) and first in a
// fresh Dock (DASH-DOCK, launcher.js 1.13.0, in memory only).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const SHELL = read("shell.js");

function cut(src, name) {
  const i = src.indexOf("  function " + name + "(");
  if (i < 0) throw new Error("missing function " + name);
  let depth = 0, j = src.indexOf("{", i);
  for (; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) break;
  }
  return src.slice(i, j + 1);
}

test("DASH-START: off until turned on, kept with the greeting on this device", () => {
  const on = cut(SHELL, "dashStartOn"), set = cut(SHELL, "dashStartSet");
  assert.match(on, /!!greetRead\(\)\.dash/);
  assert.match(set, /g\.dash = 1/);
  assert.match(set, /delete g\.dash/);
  assert.match(SHELL, /greet: SOLO \? null : \{ on: greetOn\(\), dash: dashStartOn\(\) \}/);
  assert.match(SHELL, /case "dashstart":\s+dashStartSet\(!!value\)/);
});

test("DASH-START: never on a first start, the tour, over an app or a link, locked or in a single app", () => {
  const f = cut(SHELL, "dashMaybe");
  assert.match(f, /SOLO \|\| !dashStartOn\(\) \|\| !hasApp\("today"\)/);
  assert.match(f, /tour \|\| first \|\| tourBox \|\| profilesBusy/);
  assert.match(f, /state\.running \|\| late\.open/);
  assert.match(f, /isLocked/);
  assert.match(f, /openAppById\("today"\)/);
  assert.match(cut(SHELL, "greetStart"), /setTimeout\(dashMaybe, 500\)/);
});

test("DASH-START: the setting is in Settings › Appearance in EN, EL and DE", () => {
  const core = read("settings/core.js"), ui = read("settings/settings.js"), de = read("i18n/de/settings.js");
  assert.match(core, /\["dashstart", "appearance", "a\.dashstart"\]/);
  assert.equal((core.match(/"a\.dashstart":/g) || []).length, 2);
  assert.equal((core.match(/"a\.dashstart\.hint":/g) || []).length, 2);
  assert.match(de, /"a\.dashstart":/);
  assert.match(de, /"a\.dashstart\.hint":/);
  assert.match(ui, /set\("dashstart", v\)/);
});

test("DASH-DOCK: launcher 1.13.0 starts a device with no data with the Dashboard first in the Dock", () => {
  const src = read("launcher.js");
  assert.match(src, /var VER = "1\.13\.0"/);
  assert.match(src, /var FRESH = \{ items: \[\{ id: "today", desk: null, dock: 0, mtime: 0 \}\] \};/);
  assert.match(src, /if \(!raw\) parsed = FRESH;/);
  const L = require(path.join(ROOT, "launcher.js"));
  // The default is an ordinary, oldest item: any real choice (mtime > 0) wins the merge.
  const fresh = L.normalize({ items: [{ id: "today", desk: null, dock: 0, mtime: 0 }] });
  assert.deepEqual(L.list(fresh, "dock"), ["today"]);
  const mine = L.normalize({ items: [{ id: "today", desk: null, dock: null, mtime: 5 }, { id: "notes", desk: null, dock: 0, mtime: 5 }] });
  assert.deepEqual(L.list(L.merge(fresh, mine), "dock"), ["notes"], "a removed Dashboard stays removed");
});
