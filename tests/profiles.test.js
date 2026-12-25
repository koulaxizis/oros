// First-run profiles (profiles.js): the profile lists stay valid and
// picking never hides anything by default; the launcher's menuPreset
// (mtime 1) always loses to a real choice made on any device.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const P = require(path.join(__dirname, "..", "profiles.js"));
const L = require(path.join(__dirname, "..", "launcher.js"));
const apps = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "apps.json"), "utf8"));
const IDS = (Array.isArray(apps) ? apps : apps.apps).filter((a) => a.type === "internal").map((a) => a.id);

test("every profile id is a real app, no duplicates, sensible size", () => {
  const known = new Set(IDS);
  for (const id of P.BASE) assert.ok(known.has(id), "BASE: " + id);
  assert.deepEqual([...P.ORDER].sort(), Object.keys(P.PROFILES).sort());
  for (const k of P.ORDER) {
    const list = P.PROFILES[k];
    assert.equal(new Set(list).size, list.length, k + " has duplicates");
    for (const id of list) assert.ok(known.has(id), k + ": " + id);
    const shown = P.pick([k], IDS).length;
    assert.ok(shown >= 20 && shown <= IDS.length - 20, k + " shows " + shown);
  }
});

test("every app is in BASE or in at least one profile (APP-LISTS L1)", () => {
  const listed = new Set([...P.BASE, ...Object.values(P.PROFILES).flat()]);
  const missing = IDS.filter((id) => !listed.has(id));
  assert.deepEqual(missing, [], "add these apps to a profile in profiles.js: " + missing.join(", "));
});

test("pick: no profile = everything, in app order; profiles unite", () => {
  assert.deepEqual(P.pick([], IDS), IDS);
  assert.deepEqual(P.pick(null, IDS), IDS);
  assert.deepEqual(P.pick(["nope"], IDS), IDS);
  const home = P.pick(["home"], IDS), work = P.pick(["office"], IDS);
  const both = P.pick(["home", "office"], IDS);
  assert.deepEqual(both, IDS.filter((id) => home.includes(id) || work.includes(id)));
  for (const id of P.BASE) assert.ok(home.includes(id));
  assert.ok(!home.includes("chess"));
  assert.deepEqual(P.pick(["home"], ["zz-not-there", "notes"]), ["notes"]);
});

test("hiddenOf: the complement, in app order", () => {
  assert.deepEqual(P.hiddenOf(IDS, IDS), []);
  assert.deepEqual(P.hiddenOf(["b"], ["a", "b", "c"]), ["a", "c"]);
  assert.deepEqual(P.hiddenOf(null, ["a"]), ["a"]);
});

test("menuPreset: hides only apps without an item, with mtime 1", () => {
  // notes: hidden then shown again on purpose (a real item, mtime 500).
  let d = L.menuSetHidden(L.menuSetHidden(null, ["notes"], true, 400), ["notes"], false, 500);
  d = L.menuPreset(d, ["notes", "chess", "Bad Id"]);
  assert.deepEqual(d.apps, [
    { id: "chess", hidden: true, mtime: 1 },
    { id: "notes", hidden: false, mtime: 500 },
  ]);
  // Same input twice: no change.
  assert.equal(JSON.stringify(L.menuPreset(d, ["chess"])), JSON.stringify(d));
  assert.deepEqual(L.menuPreset(null, []), { ver: 1, apps: [] });
});

test("menuPreset loses every merge to a real choice elsewhere", () => {
  const here = L.menuPreset(null, ["chess", "budget"]);
  // Another device hid chess once and showed it again: it stays shown.
  const there = L.menuSetHidden(L.menuSetHidden(null, ["chess"], true, 90), ["chess"], false, 100);
  for (const m of [L.menuMerge(here, there), L.menuMerge(there, here)]) {
    assert.equal(m.apps.find((a) => a.id === "chess").hidden, false);
    assert.equal(m.apps.find((a) => a.id === "budget").hidden, true);
  }
  // A later real choice here wins over the preset too.
  const later = L.menuSetHidden(here, ["budget"], false, 200);
  assert.equal(later.apps.find((a) => a.id === "budget").hidden, false);
  // Merge is stable: merging again changes nothing (no endless uploads).
  const m = L.menuMerge(here, there);
  assert.equal(JSON.stringify(L.menuMerge(m, here)), JSON.stringify(m));
  assert.equal(JSON.stringify(L.menuMerge(m, there)), JSON.stringify(m));
});

// PRF-1 (profiles study, 2026-12-22): twelve profiles, each with what
// one click also sets up.
test("PRF-1: every profile has its Dock, packs, USB settings and extras, all well formed", () => {
  const known = new Set(IDS);
  const PACKS = new Set(["voices", "dictation", "translate", "ocr", "image", "audio", "search"]);
  const USB = new Set(["lowlatency", "gamemode"]);
  assert.equal(P.ORDER.length, 12);
  assert.deepEqual(Object.keys(P.MORE).sort(), [...P.ORDER].sort());
  for (const k of P.ORDER) {
    const m = P.MORE[k];
    const shown = new Set(P.pick([k], IDS));
    assert.ok(m.dock.length >= 1 && m.dock.length <= 6, k + " dock size");
    for (const id of m.dock) {
      assert.ok(known.has(id), k + " dock: " + id);
      assert.ok(shown.has(id), k + " dock app not in its menu: " + id);
    }
    for (const id of m.packs) assert.ok(PACKS.has(id), k + " pack: " + id);
    for (const id of m.usb) assert.ok(USB.has(id), k + " usb: " + id);
    for (const id of m.extras) assert.match(id, /^[A-Za-z0-9._-]{2,80}$/, k + " extra: " + id);
  }
});

test("PRF-1: dockOf joins in profile order, once each, at most DOCK_MAX", () => {
  assert.deepEqual(P.dockOf([]), []);
  assert.deepEqual(P.dockOf(["nope"]), []);
  assert.deepEqual(P.dockOf(["studio"]), P.MORE.studio.dock);
  // Order follows ORDER, not the order pressed.
  assert.deepEqual(P.dockOf(["video", "studio"]), P.dockOf(["studio", "video"]));
  const all = P.dockOf(P.ORDER);
  assert.equal(all.length, P.DOCK_MAX);
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual(P.known(["games", "x", "home", "games"]), ["home", "games"]);
  assert.deepEqual(P.moreOf(["studio", "games"], "usb"), ["lowlatency", "gamemode"]);
});

test("PRF-1: pinMany adds at the end, keeps what is there, removes nothing", () => {
  let d = L.pin(null, "notes", "dock", true, 10);
  d = L.pin(d, "mail", "dock", true, 11);
  const out = L.pinMany(d, ["studio", "mail", "mixer"], "dock", 20);
  assert.deepEqual(L.list(out, "dock"), ["notes", "mail", "studio", "mixer"]);
  // Again: no change at all (no endless uploads).
  assert.equal(JSON.stringify(L.pinMany(out, ["studio", "mail"], "dock", 30)), JSON.stringify(out));
  assert.deepEqual(L.list(L.pinMany(null, ["Bad Id", "notes"], "dock", 5), "dock"), ["notes"]);
});
