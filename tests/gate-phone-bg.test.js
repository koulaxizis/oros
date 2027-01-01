// PHONE-BG (Chris 2027-01-01 «να είμαστε σίγουροι πάντα ότι το orOS
// δουλεύει στο κινητό στο background, ότι συγχρονίζει κανονικά, περνάει
// τις αλλαγές, ότι διαβάζεται»): the permanent checks for the background
// orOS on an Android phone (GATE-PHONE). The live side is the weekly
// routine «⏲📱 Εβδομαδιαίος έλεγχος orOS στο κινητό»; here:
// - Q-PHONE (11.68.01): a queued files_write whose file is as the cloud
//   has it goes at once, without a whole pass; after one wait ran out the
//   next ones wait only a few seconds (50 changes stuck for 5 days);
// - PHONE-BG: a live read or write of ONE file on a phone that has not
//   ended a whole pass is answered when that file is fresh (it refused
//   every read, even of the files it had just written); a folder list, a
//   move and a deletion still wait;
// - PHONE-BG: change_history says how the answering orOS is doing
//   (this_orOS), which the weekly routine reads.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SRC = fs.readFileSync(path.join(__dirname, "..", "gate", "gate.js"), "utf8");
const slice = (a, b) => { const i = SRC.indexOf(a), j = SRC.indexOf(b, i); assert.ok(i > 0 && j > i, a); return SRC.slice(i, j); };

// the fresh / synced helpers of gate.js, as gate-append.test.js runs them
function kit(status, pathFresh) {
  const head = slice("  var PAGE_T0 = Date.now()", "  var STALE_TXT");
  const syncs = [];
  const root = { orosVault: { status: () => status.now, sync: (r) => { syncs.push(r); return Promise.resolve(); } },
    OrosClaudeFiles: { normPath: (p) => (p ? "/internal/" + p : "") }, orosSync: { isConnected: () => true } };
  if (pathFresh) root.orosVault.pathFresh = pathFresh;
  const localStorage = { getItem: () => null };
  const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const FILE_WRITE = ["files_write", "files_move", "files_delete"];
  const k = new Function("root", "isObj", "localStorage", "FILE_WRITE", head + "; return { vaultFresh, syncedSoon, syncedHere, fileFresh };")(root, isObj, localStorage, FILE_WRITE);
  return Object.assign(k, { syncs });
}
const NOT_SYNCED = () => ({ now: { usable: true, busy: true, lastOkAt: 0, lastOkStartAt: 0, lastFailed: -1 } });

test("PHONE-BG Q-PHONE: a queued files_write whose file is fresh goes at once on a phone that never ended a pass", async () => {
  const asked = [];
  const K = kit(NOT_SYNCED(), (p) => { asked.push(p); return Promise.resolve("fresh"); });
  assert.equal(K.syncedHere(), false, "a whole pass never ended here");
  const t0 = Date.now();
  for (let i = 0; i < 50; i++) assert.equal(await K.vaultFresh({ n: "files_write", a: { path: "Claude/Κοινό/runs/r" + i + ".json" } }), true);
  assert.ok(Date.now() - t0 < 2000, "50 queued writes in seconds, not 50 minutes");
  assert.equal(asked.length, 50);
  assert.equal(asked[0], "/internal/Claude/Κοινό/runs/r0.json");
});

test("PHONE-BG Q-PHONE: a stale file, a move and a deletion still wait for the pass; after one miss the next waits are short", async () => {
  const K = kit(NOT_SYNCED(), () => Promise.resolve("stale"));
  assert.equal(await K.syncedSoon(0), false, "the first wait runs out");
  const t0 = Date.now();
  assert.equal(await K.vaultFresh({ n: "files_write", a: { path: "Claude/a.md" } }), false, "stale: not written without the pass");
  assert.equal(await K.vaultFresh({ n: "files_move", a: { from: "Claude/a.md", to: "Claude/b.md" } }), false);
  assert.equal(await K.vaultFresh({ n: "files_delete", a: { paths: ["Claude/a.md"] } }), false);
  assert.ok(Date.now() - t0 < 12000, "each waits only the short time after a miss (" + (Date.now() - t0) + " ms)");
  assert.ok(K.syncs.includes("gate"), "a pass is asked for");
  assert.match(SRC, /SYNCED_GAP_MS = 5 \* 60000, SYNCED_SHORT_MS = 3000/);
  assert.match(SRC, /if \(syncedMissAt && Date\.now\(\) - syncedMissAt < SYNCED_GAP_MS\) ms = Math\.min\(ms, SYNCED_SHORT_MS\);/);
});

test("PHONE-BG: a live call for one fresh file runs on a phone that has not ended a pass; lists, moves and deletions do not", () => {
  const live = slice("var notSynced = (FILE_READ", "function callRun(");
  assert.match(SRC, /var ONE_FILE = \["files_read", "file_hash", "files_write"\], ONE_FILE_MS = 8000;/);
  assert.match(live, /var oneOk = notSynced && ONE_FILE\.indexOf\(q\.n\) >= 0 \? fileFresh\(q\.a, ONE_FILE_MS\) : Promise\.resolve\(false\);/);
  assert.match(live, /oneOk\.then\(function \(ok\) \{ if \(ok\) notSynced = false; \}, function \(\) \{\}\)/, "an error keeps it not synced");
  assert.match(live, /return notSynced \? true : driveMiss\(q\.n, q\.a\);/, "a Drive path the phone does not list still goes elsewhere");
  const one = SRC.match(/var ONE_FILE = \[([^\]]*)\]/)[1];
  for (const n of ["files_list", "files_move", "files_delete"]) assert.ok(!one.includes('"' + n + '"'), n + " waits for the pass");
});

test("PHONE-BG: fileFresh of a file the phone wrote is fresh; an error or no answer is never fresh", async () => {
  const K = kit(NOT_SYNCED(), () => Promise.resolve("fresh"));
  assert.equal(await K.fileFresh({ path: "Claude/orOS/tests/phone-bg/probe.md" }, 8000), true);
  assert.equal(await kit(NOT_SYNCED(), () => Promise.reject(new Error("offline"))).fileFresh({ path: "Claude/a.md" }, 1000), false);
  assert.equal(await kit(NOT_SYNCED(), () => new Promise(() => {})).fileFresh({ path: "Claude/a.md" }, 30), false);
});

// this_orOS in change_history
function health(env) {
  const code = slice("  function hostHealth() {", "  function callRun(");
  const root = { orosVault: env.vault === null ? undefined : { status: () => env.vault } };
  const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  return new Function("root", "isObj", "whoAmI", "HOST", "syncedHere", "fcState", "hadVault",
    code + "; return { hostHealth, hostHealthAdd };")(root, isObj, () => env.who, env.host, () => env.synced, () => env.fc || {}, () => !!env.had);
}

test("PHONE-BG this_orOS: a background phone that never ended a pass says so, with the numbers the routine checks", () => {
  const H = health({ who: { dv: "ckMobile", v: "11.68.02", k: "tray" }, host: { phone: true }, synced: false,
    vault: { usable: true, busy: true, lastOkAt: 0, lastFailed: -1, queued: 3, heldDeletes: 0, lastError: "" }, fc: { at: Date.parse("2026-12-27T21:58:00Z") } });
  const o = H.hostHealth();
  assert.equal(o.device, "ckMobile");
  assert.equal(o.version, "11.68.02");
  assert.equal(o.runs, "phone, in the background");
  assert.equal(o.disk_synced, false);
  assert.equal(o.files_copy_of, "2026-12-27T21:58:00.000Z");
  assert.deepEqual(o.sync, { running: true, last_whole_pass: null, files_not_applied: null, uploads_waiting: 3, deletions_held: 0, last_error: "" });
});

test("PHONE-BG this_orOS: added to change_history's JSON, the rest kept; a text answer gets a line; no file names", () => {
  const H = health({ who: { dv: "ckDesktop", v: "11.68.02", k: "screen" }, host: { phone: false }, synced: true,
    vault: { usable: true, busy: false, lastOkAt: Date.parse("2027-01-01T16:00:00Z"), lastFailed: 0, queued: 0, heldDeletes: 2, lastError: "x".repeat(400) } });
  const res = { ok: true, c: JSON.stringify({ changes: [{ id: "c1" }], note: "Only this device" }), extra: 1 };
  const out = H.hostHealthAdd(res);
  assert.notEqual(out, res, "a new answer; the old one is not changed");
  const j = JSON.parse(out.c);
  assert.deepEqual(j.changes, [{ id: "c1" }]);
  assert.equal(j.note, "Only this device");
  assert.equal(j.this_orOS.runs, "on screen");
  assert.equal(j.this_orOS.sync.last_whole_pass, "2027-01-01T16:00:00.000Z");
  assert.equal(j.this_orOS.sync.deletions_held, 2);
  assert.equal(j.this_orOS.sync.last_error.length, 160, "the error is cut");
  assert.equal(out.extra, 1);
  const txt = H.hostHealthAdd({ ok: true, c: "No changes." });
  assert.match(txt.c, /^No changes\.\n\[this orOS\] \{/);
  assert.deepEqual(Object.keys(j.this_orOS).sort(), ["device", "disk_synced", "files_copy_of", "runs", "sync", "version"]);
  const local = health({ who: { dv: "x", v: "", k: "back" }, host: {}, synced: true, vault: null, had: false }).hostHealth();
  assert.deepEqual(local.sync, { local_only: true });
  assert.equal(local.runs, "window not on screen");
  const out2 = health({ who: { dv: "x", v: "", k: "tray" }, host: { phone: false }, synced: false, vault: { usable: false }, had: true }).hostHealth();
  assert.deepEqual(out2.sync, { signed_in: false });
  assert.equal(out2.runs, "in the background");
});

test("PHONE-BG: change_history answers carry this_orOS; other tools do not", () => {
  const call = slice("  function callRun(sock, q, done) {", "/* ---------- API for Settings");
  assert.match(call, /if \(res && res\.ok && q\.n === "change_history"\) res = hostHealthAdd\(res\);/);
});
