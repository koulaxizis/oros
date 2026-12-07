// RPP-RT wave RT2: who has the .rpp open (the lock beside it, Reaper
// Daemon's heartbeat) and the conflict copy's name (studio/rpp.js 1.4.0).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../studio/rpp.js");

const NOW = Date.parse("2026-12-07T20:00:00Z");

test("RT2: the lock lies beside the .rpp and says who and when", () => {
  assert.equal(R.lockPath("/internal/Drive/PC/Songs/K3.rpp"), "/internal/Drive/PC/Songs/K3.rpp.oros-lock");
  const j = JSON.parse(R.lockText("studio", "dev1", "computer", NOW - 1000, NOW));
  assert.deepEqual(j, { by: "studio", device: "dev1", name: "computer", at: NOW - 1000, beat: NOW });
  assert.equal(JSON.parse(R.lockText("anything", "d", "", 1, 2)).by, "studio");
  assert.equal(R.LOCK_BEAT, 60000);
  assert.equal(R.LOCK_FRESH, 300000);
});

test("RT2: a lock is fresh for 5 minutes; our own lock never blocks", () => {
  const mine = R.lockText("studio", "me", "", NOW, NOW - 60000);
  assert.deepEqual(R.lockState(mine, "me", NOW), { fresh: true, mine: true, by: "studio", device: "me", name: "", age: 60000 });
  const other = R.lockState(R.lockText("studio", "other", "phone", NOW, NOW - 4 * 60000), "me", NOW);
  assert.equal(other.fresh, true); assert.equal(other.mine, false); assert.equal(other.name, "phone");
  const stale = R.lockState(R.lockText("studio", "other", "", NOW, NOW - 6 * 60000), "me", NOW);
  assert.equal(stale.fresh, false);
  // REAPER's lock (the RT3 script): seconds or ISO times are read too
  const rp = R.lockState(JSON.stringify({ by: "reaper", device: "ckDesktop", beat: Math.floor((NOW - 30000) / 1000) }), "me", NOW);
  assert.equal(rp.fresh, true); assert.equal(rp.by, "reaper"); assert.equal(rp.mine, false);
  assert.equal(R.lockState(JSON.stringify({ by: "reaper", beat: "2026-12-07T19:58:00Z" }), "me", NOW).fresh, true);
  // a REAPER lock is never "mine", even with the same device name
  assert.equal(R.lockState(JSON.stringify({ by: "reaper", device: "me", beat: NOW }), "me", NOW).mine, false);
  // not a lock
  for (const bad of ["", "{", "[]", "null", JSON.stringify({ by: "x", beat: NOW })]) assert.equal(R.lockState(bad, "me", NOW), null);
  // no time: never fresh; a clock far in the future: not fresh
  assert.equal(R.lockState(JSON.stringify({ by: "reaper" }), "me", NOW).fresh, false);
  assert.equal(R.lockState(JSON.stringify({ by: "reaper", beat: NOW + 10 * 60000 }), "me", NOW).fresh, false);
});

test("RT2: Reaper Daemon's heartbeat counts only for this .rpp and when fresh", () => {
  const hb = { loaded_at: "2026-12-07T19:00:00Z", bridge_version: 3, project_name: "Γκρίνια και κακό - Claude MIDI.rpp", alive_at: "2026-12-07T19:58:30Z" };
  const p = "/internal/Drive/ckDesktop/Music/Γκρίνια και κακό - Claude MIDI.rpp";
  assert.equal(R.beatState(JSON.stringify(hb), p, NOW).fresh, true);
  // the name in another Unicode form or case is the same file
  assert.equal(R.beatState(JSON.stringify(Object.assign({}, hb, { project_name: hb.project_name.normalize("NFD").toUpperCase() })), p, NOW).fresh, true);
  // a full Windows path as the name
  assert.equal(R.beatState(JSON.stringify(Object.assign({}, hb, { project_name: "C:\\Users\\x\\Music\\Γκρίνια και κακό - Claude MIDI.rpp" })), p, NOW).fresh, true);
  assert.equal(R.beatState(JSON.stringify(Object.assign({}, hb, { project_name: "Kithares3.rpp" })), p, NOW).fresh, false);
  assert.equal(R.beatState(JSON.stringify(Object.assign({}, hb, { alive_at: "2026-12-07T16:22:19Z" })), p, NOW).fresh, false);
  assert.equal(R.beatState(JSON.stringify({ alive_at: hb.alive_at }), p, NOW).fresh, false);
  assert.equal(R.beatState("nope", p, NOW), null);
});

test("RT2: the conflict copy is named as vault.js names its copies", () => {
  const d = new Date(2026, 11, 7, 9, 5, 3);
  assert.equal(R.conflictName("/internal/Drive/PC/K3/Kithares3.rpp", d, 0), "/internal/Drive/PC/K3/Kithares3 (conflict 20261207-090503).rpp");
  assert.equal(R.conflictName("/internal/Drive/PC/K3/Kithares3.rpp", d, 2), "/internal/Drive/PC/K3/Kithares3 (conflict 20261207-090503-2).rpp");
});
