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
  assert.deepEqual(R.lockState(mine, "me", NOW), { fresh: true, mine: true, by: "studio", device: "me", at: NOW, name: "", age: 60000 });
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

test("RT-LOCK2: Studio has its own lock file, REAPER keeps its own", () => {
  assert.equal(R.studioLockPath("/internal/Drive/PC/Songs/K3.rpp"), "/internal/Drive/PC/Songs/K3.rpp.oros-studio-lock");
  assert.notEqual(R.studioLockPath("/a.rpp"), R.lockPath("/a.rpp"));
});

test("RT-LOCK2: who else has the song open, from both files", () => {
  const S = Math.floor(NOW / 1000);
  const reaper = (at, beat) => JSON.stringify({ by: "reaper", device: "ckDesktop", name: "REAPER", at: at, beat: beat });
  // nobody, or only our own Studio lock
  assert.equal(R.elsewhere(null, null, "me", NOW), null);
  assert.equal(R.elsewhere(null, R.lockText("studio", "me", "", NOW, NOW), "me", NOW), null);
  // REAPER opened it a minute ago (seconds, as the Lua script writes them)
  assert.deepEqual(R.elsewhere(reaper(S - 60, S - 10), null, "me", NOW), { by: "reaper", who: "REAPER" });
  // REAPER's lock is stale: closed or crashed
  assert.equal(R.elsewhere(reaper(S - 3600, S - 600), null, "me", NOW), null);
  // Chris's case 2026-12-12: Studio opened the song and wrote its own lock,
  // but REAPER had it open before (its lock arrived late): REAPER keeps it
  assert.deepEqual(R.elsewhere(reaper(S - 120, S - 5), R.lockText("studio", "me", "", NOW - 60000, NOW), "me", NOW), { by: "reaper", who: "REAPER" });
  // Take over: the REAPER session open then no longer counts …
  assert.equal(R.elsewhere(reaper(S - 120, S - 5), null, "me", NOW, { since: NOW - 30000 }), null);
  // … but a REAPER that opened the song after the takeover does
  assert.deepEqual(R.elsewhere(reaper(S - 10, S - 5), null, "me", NOW, { since: NOW - 30000 }), { by: "reaper", who: "REAPER" });
  // Studio on another device (its own file, or the old shared file)
  assert.deepEqual(R.elsewhere(null, R.lockText("studio", "phone1", "Phone", NOW, NOW - 1000), "me", NOW), { by: "studio", who: "Phone" });
  assert.deepEqual(R.elsewhere(R.lockText("studio", "phone1", "Phone", NOW, NOW - 1000), null, "me", NOW), { by: "studio", who: "Phone" });
  assert.equal(R.elsewhere(null, R.lockText("studio", "phone1", "Phone", NOW, NOW - 10 * 60000), "me", NOW), null);
  // junk in either file blocks nothing
  assert.equal(R.elsewhere("{", "nope", "me", NOW), null);
});

test("RT-LOCK2: a takeover says so in Studio's lock, so REAPER's script gives way", () => {
  assert.equal(JSON.parse(R.lockText("studio", "me", "", NOW, NOW, true)).took, 1);
  assert.equal("took" in JSON.parse(R.lockText("studio", "me", "", NOW, NOW)), false);
});
