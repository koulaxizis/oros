// The Dock as home-screen icons (DOCK-HOME, launcher.js 1.11.0, Chris
// 2026-12-08): the Dock's apps travel to every device; on a phone they
// are big icons on the desktop (Dock first, then the desktop shortcuts,
// each app once), a tablet picks the bar or the icons, a computer keeps
// the bar. Nothing new is synced. Pure model + wiring.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const M = require(path.join(ROOT, "launcher.js"));
const R = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const L = R("launcher.js");
const plain = (x) => JSON.parse(JSON.stringify(x));
const ids = (es) => es.map((e) => (e.group ? e.group + ":" + e.ids.join("+") : e.app) + "@" + e.place);

test("deviceKind: a fine pointer is a computer; else the screen's short side", () => {
  assert.equal(M.deviceKind(1920, 1080, true), "computer");
  assert.equal(M.deviceKind(390, 844, true), "computer", "a phone with a mouse is treated as a computer");
  assert.equal(M.deviceKind(360, 740, false), "phone");
  assert.equal(M.deviceKind(740, 360, false), "phone", "a phone on its side");
  assert.equal(M.deviceKind(599, 900, false), "phone");
  assert.equal(M.deviceKind(600, 960, false), "tablet");
  assert.equal(M.deviceKind(1280, 800, false), "tablet");
  assert.equal(M.deviceKind(0, 0, false), "tablet", "unknown size: the tablet (its own choice)");
  assert.equal(M.PHONE_MAX, 600);
});

test("viewFor: phone icons, computer bar, tablet icons until it chooses the bar", () => {
  assert.equal(M.viewFor("phone", null), "icons");
  assert.equal(M.viewFor("phone", "dock"), "icons", "a phone has no choice (Chris Q2)");
  assert.equal(M.viewFor("computer", null), "dock");
  assert.equal(M.viewFor("computer", "icons"), "dock");
  assert.equal(M.viewFor("tablet", null), "icons");
  assert.equal(M.viewFor("tablet", "icons"), "icons");
  assert.equal(M.viewFor("tablet", "dock"), "dock");
  assert.equal(M.viewFor("tablet", "junk"), "icons");
  assert.deepEqual(M.VIEWS, ["dock", "icons"]);
});

test("homeEntries: the Dock first in its order, then desktop shortcuts not already there", () => {
  const d = { ver: 1, items: [
    { id: "notes", desk: 1, dock: 2, mtime: 1 },
    { id: "mail", desk: null, dock: 1, mtime: 1 },
    { id: "files", desk: 2, dock: null, mtime: 1 },
    { id: "todo", desk: 0.5, dock: null, mtime: 1 },
    { id: "gone", desk: null, dock: null, mtime: 9 }          // a tombstone shows nowhere
  ] };
  assert.deepEqual(ids(M.homeEntries(d)), ["mail@dock", "notes@dock", "todo@desk", "files@desk"]);
  assert.deepEqual(ids(M.homeEntries({ ver: 1, items: [] })), []);
  assert.deepEqual(ids(M.homeEntries(null)), []);
});

test("homeEntries: a Dock group is one folder; its members never show again as shortcuts", () => {
  let d = { ver: 1, items: ["a", "b", "c"].map((id, i) => ({ id, desk: i === 1 ? 1 : null, dock: i + 1, mtime: 1 }))
    .concat([{ id: "x", desk: 2, dock: null, mtime: 1 }]) };
  d = M.groupAdd(d, "b", { app: "a" }, "g1", "Work", 10);
  assert.deepEqual(ids(M.homeEntries(d)), ["g1:a+b@dock", "c@dock", "x@desk"]);
  const g = M.homeEntries(d)[0];
  assert.equal(g.name, "Work");
});

test("homeEntries: okIds and canon (an alias and its home show once)", () => {
  const d = { ver: 1, items: [
    { id: "unitconv", desk: null, dock: 1, mtime: 1 },
    { id: "calculator", desk: 1, dock: null, mtime: 1 },
    { id: "hidden", desk: 2, dock: null, mtime: 1 }
  ] };
  const canon = (id) => (id === "unitconv" ? "calculator" : id);
  assert.deepEqual(ids(M.homeEntries(d, ["unitconv"], ["calculator"], canon)), ["unitconv@dock"]);
  assert.deepEqual(ids(M.homeEntries(d, null, null, canon)), ["unitconv@dock", "hidden@desk"]);
});

test("homeEntries never changes the data (painting writes nothing, so no uploads)", () => {
  const d = M.groupAdd({ ver: 1, items: ["a", "b"].map((id, i) => ({ id, desk: 1, dock: i + 1, mtime: 1 })) }, "b", { app: "a" }, "g1", "", 5);
  const before = JSON.stringify(d);
  M.homeEntries(d, ["a", "b"], ["a", "b"]);
  assert.equal(JSON.stringify(d), before);
});

test("moving a Dock app on the home screen writes the Dock order every device shares (Chris Q1)", () => {
  const d = { ver: 1, items: ["a", "b", "c"].map((id, i) => ({ id, desk: null, dock: i + 1, mtime: 1 })) };
  const out = M.dockMoveTo(d, { app: "c" }, 0, null, 50);
  assert.deepEqual(ids(M.homeEntries(out)), ["c@dock", "a@dock", "b@dock"]);
  const other = M.merge(d, out);                       // another device merges it
  assert.deepEqual(ids(M.homeEntries(other)), ["c@dock", "a@dock", "b@dock"]);
  const gone = M.pin(out, "a", "dock", false, 60);      // removed on the phone: gone from the Dock everywhere
  assert.deepEqual(plain(M.list(M.merge(d, gone), "dock")), ["c", "b"]);
});

test("wiring: a device-local view key, the bar not drawn as icons, Settings, strings", () => {
  assert.match(L, /var VER = "1\.1[2-9]\.0";/);
  assert.match(L, /var VIEW_KEY = "oros-launcher-view";/);
  assert.match(L, /function homeView\(\) \{ return viewFor\(kindNow\(\), storedView\(\)\) === "icons"; \}/);
  assert.match(L, /var ids = p\.on && !homeView\(\) \? shown\("dock"\) : \[\];/);
  assert.match(L, /homeEntries\(load\(\), shown\("dock"\), shown\("desk"\), canonId\)/);
  assert.match(L, /grid\.classList\.toggle\("ld-home", home\);/);
  assert.match(L, /wireIcon\(b, id, en\.place\);/);
  assert.match(L, /view: function \(v\) \{ return VIEWS\.indexOf\(v\) >= 0; \}/);
  assert.match(L, /#ld-desk\.ld-home\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  // the view never enters the synced data or LOOK-1
  assert.doesNotMatch(R("shell.js"), /oros-launcher-view/);
  assert.doesNotMatch(L.slice(L.indexOf("function sliceGet"), L.indexOf("function registerSync")), /VIEW_KEY/);
  const sh = R("shell.js");
  assert.match(sh, /\^dock:\(on\|size\|magnify\|autohide\|over\|style\|hover\|pos\|badges\|cards\|view\)\$/);
  assert.match(sh, /view: p\.view === "icons" \? "icons" : "dock",/);
  const st = R("settings/settings.js");
  assert.match(st, /"dock:view", function \(v\) \{ set\("dock:view", v\); \}/);
  assert.match(st, /t\("k\.view\.phone"\)/);
  const core = R("settings/core.js"), de = R("i18n/de/settings.js");
  assert.match(core, /\["dock-view", "appearance", "k\.view", "k\.dock", null, "dock"\],/);
  for (const k of ["k.view", "k.view.dock", "k.view.icons", "k.view.hint", "k.view.phone", "w.dock-view"]) {
    assert.equal(core.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  }
  const tr = R("translations.js");
  assert.equal(tr.split('"ln.homeLabel":').length - 1, 2, "ln.homeLabel in EN and EL");
  assert.ok(R("i18n/de/shell.js").includes('"ln.homeLabel":'), "ln.homeLabel in DE");
});
