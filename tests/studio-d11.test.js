// STUDIO-DAW D11: project safety. Backups every 5 minutes on the orOS disk
// (the newest 20), restored as one Undo step; Undo and Redo kept across reloads.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const C = require("../studio/core.js");

const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("a backup's place and name; the oldest go past 20", () => {
  assert.strictEqual(C.backupDir({ id: "pabc12345", name: "Γκρίνια και κακό" }), "/internal/Studio/backups/Γκρίνια-και-κακό-pabc12345");
  assert.strictEqual(C.backupDir({ id: "pabc12345", name: "a/../b" }), "/internal/Studio/backups/ab-pabc12345", "no way out of the folder");
  assert.strictEqual(C.backupName(new Date(2026, 11, 6, 9, 5, 3)), "2026-12-06_09-05-03.json");
  const names = [];
  for (let i = 0; i < 23; i++) names.push("2026-12-06_10-" + String(i).padStart(2, "0") + "-00.json");
  assert.deepStrictEqual(C.backupsToDrop(names.concat(["notes.txt"])), names.slice(0, 3));
  assert.deepStrictEqual(C.backupsToDrop(names.slice(0, 5)), []);
});

test("a backup holds the song as Undo keeps it, and reads back only for that song", () => {
  const P = "pabc12345";
  const snap = JSON.stringify({ project: { id: P, name: "S", bpm: 90, sig: 4, vol: 0, loop: { on: false, a: 0, b: 0 }, fx: [] },
    tracks: [{ id: "tabc12345", p: P, name: "Keys", color: "#3584e4", vol: 0, pan: 0, mute: false, solo: false, ord: 0, fx: [] }],
    sources: [], clips: [{ id: "cabc12345", p: P, t: "tabc12345", at: 0, off: 0, len: 2, gain: 0, fi: 0, fo: 0, n: [[60, 0, 1, 100]] }] });
  const body = C.backupBody(snap, "2026-12-06T09:05:03Z");
  assert.strictEqual(JSON.parse(body).format, "orosstudiobackup");
  assert.strictEqual(C.parseBackup(body, P), snap);
  assert.strictEqual(C.parseBackup(body, "pother1234"), null, "another song's backup is not restored here");
  assert.strictEqual(C.parseBackup("{", P), null);
  const bad = JSON.parse(body); bad.song.clips[0].p = "pother1234";
  assert.strictEqual(C.parseBackup(JSON.stringify(bad), P), null, "a row of another song spoils it");
});

test("Studio writes backups, restores them as one step, and keeps Undo on this device", () => {
  const st = read("studio/studio.js"), html = read("studio/index.html");
  assert.match(st, /var BK_MS = 5 \* 60 \* 1000/);
  assert.match(st, /edit\(function \(\) \{ restore\(snap\); \}\);/);
  assert.match(st, /indexedDB\.open\(UH_DB, 1\)/);
  assert.match(st, /rec\.at !== snapshot\(\)\) return;/, "the history comes back only onto the same state");
  assert.match(st, /keepSoon\(\);/);
  ["bk-sec", "bk-btn", "bk-dlg", "bk-list", "bk-now"].forEach(id => assert.ok(html.includes('id="' + id + '"'), id));
  ["sb.title", "sb.hint", "sb.open", "sb.restore", "sb.restored", "sb.bad"].forEach(k =>
    assert.strictEqual(st.split('"' + k + '":').length - 1, 2, k + " in EN and EL"));
});

test("no translation key is written twice in one language", () => {
  const st = read("studio/studio.js");
  const a = st.indexOf("    en: {"), b = st.indexOf("    el: {");
  [st.slice(a, b), st.slice(b, st.indexOf("\n    }", b + 10))].forEach((block, i) => {
    const seen = {}, dup = [];
    (block.match(/"[a-zA-Z0-9_.]+":/g) || []).forEach(k => { if (seen[k]) dup.push(k); seen[k] = 1; });
    assert.deepStrictEqual(dup, [], (i ? "EL" : "EN") + " duplicates");
  });
});
