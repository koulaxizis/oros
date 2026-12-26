// Settings › System › System health (settings/health.js, Σ13 Wave C):
// the pure rows() levels, both languages, and the read-only contract.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const H = require(path.join(ROOT, "settings", "health.js"));
const SRC = fs.readFileSync(path.join(ROOT, "settings", "health.js"), "utf8");
const APP = fs.readFileSync(path.join(ROOT, "settings", "settings.js"), "utf8");
const C = require(path.join(ROOT, "settings", "core.js"));

const NOW = Date.parse("2026-12-26T20:00:00Z");
const byId = (list) => Object.fromEntries(list.map((r) => [r.id, r]));

test("health: strings exist in both languages, none empty", () => {
  assert.deepEqual(Object.keys(H.STRINGS.el).sort(), Object.keys(H.STRINGS.en).sort());
  Object.keys(H.STRINGS.en).forEach((k) => {
    assert.ok(H.STRINGS.en[k].trim() && H.STRINGS.el[k].trim(), k);
    if (k !== "hl.version") assert.notEqual(H.STRINGS.el[k], H.STRINGS.en[k], "untranslated " + k);
  });
  assert.ok(C.STRINGS.en["hl.title"] && C.STRINGS.el["hl.title"]);
  // every level has a name for the dot (aria-label)
  ["ok", "warn", "bad", "off"].forEach((l) => assert.ok(H.STRINGS.en["hl." + l] && H.STRINGS.el["hl." + l]));
});

test("health: a healthy device is all ok", () => {
  const list = H.rows({
    version: "11.16.00", sw: true, room: 1000000, disk: { usage: 2e9, quota: 60e9, persisted: true },
    sync: { connected: true, unlocked: true, okAt: NOW - 120000, backupAt: NOW - 86400000, files: { queued: 0 } },
    gate: { on: true, conn: "on" }, heap: { used: 200e6, limit: 4e9 }, errors: [], online: true
  }, NOW, "en");
  assert.equal(H.worst(list), "ok");
  const r = byId(list);
  assert.match(r.version.text, /^orOS 11\.16\.00 · kept/);
  assert.match(r.sync.text, /2 min ago/);
  assert.equal(r.sync.go, "sync");
  assert.equal(r.room.go, "device");
  assert.equal(r.gate.go, "services");
  assert.equal(r.files.go, "files");
  // every link goes to a real section or folded part
  list.forEach((x) => { if (x.go) assert.ok(C.resolve(x.go), x.go); });
});

test("health: thresholds say warn and bad", () => {
  let r = byId(H.rows({ room: H.ROOM_LIMIT * 0.85 }, NOW, "en"));
  assert.equal(r.room.level, "warn");
  r = byId(H.rows({ room: H.ROOM_LIMIT * 0.97 }, NOW, "el"));
  assert.equal(r.room.level, "bad");
  assert.match(r.room.text, /^Χώρος/);
  r = byId(H.rows({ heap: { used: 3e9, limit: 4e9 } }, NOW, "en"));
  assert.equal(r.memory.level, "warn");
  r = byId(H.rows({ heap: { used: 3.5e9, limit: 4e9 } }, NOW, "en"));
  assert.equal(r.memory.level, "bad");
  r = byId(H.rows({ sw: false, version: "1" }, NOW, "en"));
  assert.equal(r.version.level, "warn");
  r = byId(H.rows({ online: false }, NOW, "en"));
  assert.equal(r.net.level, "warn");
});

test("health: sync states, held apps, old backup, upload errors", () => {
  assert.equal(byId(H.rows({ sync: { connected: false } }, NOW, "en")).sync.level, "off");
  assert.equal(byId(H.rows({ sync: { connected: true, unlocked: false } }, NOW, "en")).sync.level, "bad");
  const r = byId(H.rows({ sync: { connected: true, err: true, okAt: NOW - 3 * 3600000, held: ["Calendar", "Notes"],
    deferred: 2, backupAt: NOW - 20 * 86400000, files: { queued: 3, lastError: "429 too many" } } }, NOW, "en"));
  assert.equal(r.sync.level, "bad");
  assert.match(r.sync.text, /3 h ago/);
  assert.equal(r.held.level, "bad");
  assert.match(r.held.text, /Calendar, Notes/);
  assert.equal(r.merge.level, "ok");
  assert.equal(r.backup.level, "warn");
  assert.match(r.backup.text, /20 days ago/);
  assert.equal(r.files.level, "warn");
  assert.match(r.files.text, /429/);
  assert.equal(byId(H.rows({ sync: { connected: true } }, NOW, "en")).backup.text.indexOf("No backup"), 0);
});

test("health: Gate down for a while is worth a look; errors of the last day count", () => {
  assert.equal(byId(H.rows({ gate: { on: false } }, NOW, "en")).gate.level, "off");
  assert.equal(byId(H.rows({ gate: { on: true, conn: "connecting", down: NOW - 60000 } }, NOW, "en")).gate.level, "ok");
  const g = byId(H.rows({ gate: { on: true, conn: "off", down: NOW - 3600000 } }, NOW, "en")).gate;
  assert.equal(g.level, "warn");
  assert.match(g.text, /60 min ago|1 h ago/);
  const e = byId(H.rows({ errors: [{ t: new Date(NOW - 3600000).toISOString(), n: 3 }, { t: new Date(NOW - 3 * 86400000).toISOString() }] }, NOW, "en")).errors;
  assert.equal(e.level, "warn");
  assert.match(e.text, /^3 error/);
  assert.equal(byId(H.rows({ errors: [] }, NOW, "en")).errors.level, "ok");
});

test("health: read only, text only, loaded on demand", () => {
  assert.doesNotMatch(SRC, /localStorage\.(setItem|removeItem|clear)|innerHTML|insertAdjacentHTML|registerSlice|markDirty/);
  assert.match(APP, /loadScript\("health\.js"\)/);
  assert.match(APP, /function secSystem\(host, s\) \{\n    secHealth\(host, s\);/);
  const idx = fs.readFileSync(path.join(ROOT, "settings", "index.html"), "utf8");
  assert.doesNotMatch(idx, /health\.js/, "not at start-up (size budget)");
  assert.ok(C.FIND.some((f) => f[0] === "health" && f[1] === "system"));
});
