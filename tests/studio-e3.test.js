// STUDIO-DAW E3: a sidechain key on any effect (the key follower: the
// key's level moves one of its sliders) and effects in parallel (a slot
// runs beside the one before it, their outputs added, delays lined up).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const S = require(path.join(ROOT, "studio/core.js"));
const CMD = require(path.join(ROOT, "studio/commands.js"));
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= (eps || 1e-6), (msg || "") + " " + a + " vs " + b);

test("pl and km are kept and bounded on an effect", () => {
  const fx = S.normFx([
    { u: "fa0000001", id: "channel_utility", on: true, s: {}, pl: 1, km: { i: 2, d: -150, a: 900, r: 0 } },
    { u: "fa0000002", id: "channel_utility", on: true, s: {}, pl: 2, km: { i: 2, d: 0 } },
    { u: "fa0000003", id: "channel_utility", on: true, s: {}, km: { i: 70, d: 10 } },
    { u: "fa0000004", id: "channel_utility", on: true, s: {}, km: { i: 3, d: 20.4 } }]);
  assert.equal(fx[0].pl, 1);
  assert.deepEqual(fx[0].km, { i: 2, d: -100, a: 500, r: 1 });
  assert.equal(fx[1].pl, undefined); assert.equal(fx[1].km, undefined, "depth 0 is no follower");
  assert.equal(fx[2].km, undefined, "slider past 64");
  assert.deepEqual(fx[3].km, { i: 3, d: 20, a: S.KM_ATTACK, r: S.KM_RELEASE });
});

test("parallel groups: a slot joins the one before only when both are audio effects", () => {
  const can = (x) => x.id !== "drum_machine";
  const list = [{ id: "a", on: true }, { id: "b", on: true, pl: 1 }, { id: "c", on: false, pl: 1 }, { id: "d", on: true },
    { id: "drum_machine", on: true, pl: 1 }, { id: "e", on: true, pl: 1 }];
  assert.deepEqual(S.fxGroups(list, can), [[0, 1, 2], [3], [4], [5]]);
  const lat = { a: 10, b: 40, c: 500, d: 5, drum_machine: 0, e: 7 };
  assert.equal(S.groupLatency(list, can, (x) => lat[x.id]), 40 + 5 + 0 + 7, "a group takes its slowest branch that is on");
  assert.deepEqual(S.fxGroups([{ id: "a", pl: 1 }], can), [[0]], "the first slot starts a group");
});

function proc() {
  let Proc = null;
  const posted = [];
  globalThis.sampleRate = 48000;
  globalThis.currentTime = 0;
  globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage: (m) => posted.push(m) }; } };
  globalThis.registerProcessor = (name, cls) => { Proc = cls; };
  require(path.join(ROOT, "studio/nullfx/runtime/eel-rt.js"));
  require(path.join(ROOT, "studio/nullfx/runtime/null-fx.js"));
  require(path.join(ROOT, "studio/nullfx/fx/channel_utility.js"));
  require(path.join(ROOT, "studio/nullfx/fx/limiter.js"));
  delete require.cache[require.resolve(path.join(ROOT, "studio/fxchain.worklet.js"))];
  require(path.join(ROOT, "studio/fxchain.worklet.js"));
  return { Proc, posted };
}
function done() { delete globalThis.registerProcessor; delete globalThis.AudioWorkletProcessor; delete globalThis.sampleRate; delete globalThis.currentTime; }
// Channel Utility: slider 2 = input gain (dB, -12..18); slider 6 = DC block mix, 0 so a steady level passes
const U = (uid, g, extra) => Object.assign({ uid, id: "channel_utility", sliders: { 2: g, 6: 0 }, key: 0 }, extra || {});
const blk = (v) => [new Float32Array(128).fill(v), new Float32Array(128).fill(v)];
const db = (x) => Math.pow(10, x / 20);

test("parallel in the chain processor: branches hear the same input, their outputs add up", () => {
  const { Proc } = proc();
  const p = new Proc({ processorOptions: { chain: [U("fa", -6), U("fb", 0, { par: true }), U("fc", 0)] } });
  const run = (n) => { const out = blk(0); for (let i = 0; i < n; i++) p.process([blk(0.5)], [out], {}); return out[0][127]; };
  near(run(40), 0.5 * (db(-6) + 1), 1e-5, "-6 dB beside 0 dB");
  p.onMessage({ type: "bypass", uid: "fa", on: true });
  near(run(10), 0.5, 1e-6, "a bypassed branch drops out of the sum");
  p.onMessage({ type: "bypass", uid: "fb", on: true });
  near(run(10), 0.5, 1e-6, "a group with every branch off passes its sound on");
  // without par: in series, as before
  p.onMessage({ type: "chain", chain: [U("fa", -6), U("fb", 0), U("fc", 0)] });
  p.onMessage({ type: "bypass", uid: "fa", on: false });
  near(run(10), 0.5 * db(-6), 1e-5);
  done();
});

test("parallel: a branch with less delay waits for the slowest, from the first block", () => {
  const { Proc, posted } = proc();
  const p = new Proc({ processorOptions: { chain: [{ uid: "fl", id: "limiter", sliders: { 5: 2 }, key: 0 }, U("fb", 0, { par: true })] } });
  const imp = new Float32Array(128); imp[0] = 0.25;
  const got = [];
  for (let b = 0; b < 3; b++) { const o = blk(0); p.process([b ? blk(0) : [imp, imp.slice()]], [o], {}); got.push(...o[0]); }
  const pdc = posted.filter((m) => m.type === "pdc").pop().samples;
  assert.equal(pdc, 96, "2 ms at 48 kHz: the group's delay is its slowest branch");
  const hits = got.map((v, i) => [i, v]).filter((x) => Math.abs(x[1]) > 1e-4);
  assert.equal(hits.length, 1, "both branches land on the same sample");
  assert.equal(hits[0][0], pdc);
  near(hits[0][1], 0.5, 0.01);
  done();
});

test("key follower: any effect's slider moves with the key's level, from its own value", () => {
  const { Proc, posted } = proc();
  const km = { i: 2, d: -20, a: 5, r: 150, min: -12, max: 18 };
  const p = new Proc({ processorOptions: { chain: [U("fa", 0, { key: 1, km })] } });
  const run = (n, key) => { const out = blk(0); for (let i = 0; i < n; i++) p.process([blk(0.5), key != null ? blk(key) : []], [out], {}); return out[0][127]; };
  near(run(20), 0.5, 1e-3, "no key: the slider's own value");
  near(run(400, 1), 0.5 * db(-6), 1e-3, "0 dBFS: depth -20 % of a 30 dB range");
  near(run(1200, db(-30)), 0.5 * db(-3), 1e-3, "-30 dBFS: half of it");
  near(run(1200, db(-80)), 0.5, 1e-3, "under -60 dBFS: nothing (changes under 1/10000 of the range wait)");
  // the page moves the slider: the follower moves from there; nothing is reported back
  p.onMessage({ type: "slider", uid: "fa", i: 2, v: 6 });
  near(run(400, 1), 0.5 * db(0), 1e-3);
  assert.equal(posted.filter((m) => m.type === "sliders").length, 0);
  // clamped to the slider's range
  p.onMessage({ type: "chain", chain: [U("fa", 6, { key: 1, km: Object.assign({}, km, { d: -100 }) })] });
  near(run(400, 1), 0.5 * db(-12), 1e-3);
  // the follower taken away: the slider goes back to its own value
  p.onMessage({ type: "chain", chain: [U("fa", 6, { key: 1 })] });
  near(run(10, 1), 0.5 * db(6), 1e-3);
  done();
});

test("Gate and Assistant: sidechain, keyfollow and parallel on an effect slot", () => {
  const PID = "pe3song01";
  const data = () => S.mergeStudio({
    projects: [{ id: PID, m: 1, name: "Song", bpm: 120, sig: 4, fx: [] }],
    tracks: [{ id: "tbass0001", m: 1, p: PID, name: "Bass", ord: 0, fx: [{ u: "fa0000001", id: "channel_utility", on: true, s: {} }, { u: "fa0000002", id: "channel_utility", on: true, s: {} }] },
      { id: "tkick0001", m: 1, p: PID, name: "Kick", ord: 1, fx: [{ u: "fk0000001", id: "channel_utility", on: true, s: {} }] }],
    sources: [], clips: [], tombs: {}
  }, null);
  const chk = CMD.check([{ op: "fx", tracks: "Bass", slot: 1, sidechain: "Kick", keyfollow: "2:-40" }, { op: "fx", tracks: "Bass", slot: 2, parallel: "on" }]);
  assert.ok(chk.ok, chk.err);
  const w = CMD.work(data(), PID), env = { notes: [], now: 5000 };
  assert.ok(CMD.apply(w, chk.steps[0], env) > 0);
  CMD.apply(w, chk.steps[1], env);
  const fx = S.find(w.data, "tracks", "tbass0001").fx;
  assert.equal(fx[0].sc, "tkick0001");
  assert.deepEqual(fx[0].km, { i: 2, d: -40, a: S.KM_ATTACK, r: S.KM_RELEASE });
  assert.equal(fx[1].pl, 1);
  const o = { fx: CMD.outline(CMD.view(w.data).docs[0]).tracks[0].effects };
  assert.equal(o.fx[0].keyfollow, "2:-40:5:150");
  assert.equal(o.fx[1].parallel, true);
  // a key that would hear itself (Bass already hears Kick) is refused
  const env2 = { notes: [], now: 5000 };
  CMD.apply(w, CMD.check([{ op: "fx", tracks: "Kick", slot: 1, sidechain: "Bass" }]).steps[0], env2);
  assert.ok(env2.notes.includes("keyLoop"));
  assert.equal(S.find(w.data, "tracks", "tkick0001").fx[0].sc, undefined);
  assert.equal(CMD.check([{ op: "fx", tracks: "Bass", slot: 1, keyfollow: "loud" }]).ok, false);
  assert.equal(CMD.check([{ op: "fx", master: "on", slot: 1, sidechain: "Kick" }]).ok, false);
});

test("Studio: the slot's parallel button and key follower, strings and help", () => {
  const fx = read("studio/fx.js");
  assert.match(fx, /if \(prev && g\[prev\.u\] === g\[x\.u\]\) it\.par = true;/);
  assert.match(fx, /key: x\.sc && \(hasKey\(x\.id\) \|\| sl\) \? \+\+n : 0/);
  assert.match(fx, /return C\.groupLatency\(items \|\| \[\], canPar, function \(x\) \{ return known\(x\) \? latencyOf\(x, sr\) : 0; \}\);/);
  assert.match(fx, /if \(x\.pl\) n\.pl = x\.pl;/, "update keeps pl and km");
  assert.match(read("studio/fxchain.worklet.js"), /"studio-fx-chain" \(v1\.[3-9]\.0\)/);
  assert.match(read("studio/studio.css"), /\.fx-slot\.par \{/);
  const js = read("studio/studio.js"), de = read("i18n/de/studio.js");
  (fx.match(/t\("fx\.(par|km)[a-zA-Z]*"/g) || []).map((x) => x.slice(3, -1)).forEach((k) => {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  });
  ["studio/help.en.txt", "studio/help.el.txt", "i18n/de/help/studio.txt"].forEach((f) => assert.match(read(f), /∥/, f));
});
