// STUDIO-DAW E5: transients. transient.js finds the hits in a sound;
// a clip is cut at them, the hits are moved onto the grid (audio quantize),
// or written as MIDI drum notes (drum replace).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const S = require(path.join(ROOT, "studio/core.js"));
const TR = require(path.join(ROOT, "studio/transient.js"));
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, (msg || "") + " " + a + " vs " + b);
const origin = (c) => c.at - c.off / S.clipRate(c);

// decaying noise bursts at known times over a quiet hiss (a seeded noise: the same every run)
function drums(sr, hits, amps, sec) {
  const n = Math.round(sr * sec), x = new Float32Array(n);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
  for (let i = 0; i < n; i++) x[i] = 0.001 * rnd();
  hits.forEach((t, k) => {
    const s = Math.round(t * sr);
    for (let i = 0; i < sr * 0.2 && s + i < n; i++) x[s + i] += amps[k] * Math.exp(-i / (sr * 0.04)) * rnd();
  });
  return x;
}

test("hits are found a millisecond before each attack, with their level", () => {
  const sr = 48000, hits = [0.25, 0.5, 0.75, 1.0, 1.37, 2.125], amps = [1, 0.5, 0.8, 0.3, 1, 0.4];
  const o = TR.onsets(drums(sr, hits, amps, 2.5), sr, { sens: 3 });
  assert.equal(o.length, hits.length);
  o.forEach((h, k) => {
    near(h.i / sr, hits[k] - TR.PRE_MS / 1000, 0.0006, "hit " + k);
    assert.ok(h.v > amps[k] * 0.6 && h.v <= 1, "level " + k + " " + h.v);
  });
  // two hits closer than the gap are one; a steady tone has none; too short a sound has none
  assert.equal(TR.onsets(drums(sr, [0.5, 0.53], [1, 1], 1), sr, { sens: 3, gap: 60 }).length, 1);
  const tone = new Float32Array(sr); for (let i = 0; i < sr; i++) tone[i] = 0.5 * Math.sin(2 * Math.PI * 220 * i / sr);
  assert.equal(TR.onsets(tone, sr, { sens: 5 }).length, 0);
  assert.deepEqual(TR.onsets(new Float32Array(100), sr), []);
  // a quiet hit far under the loudest goes with sensitivity 1, stays with 5
  const quiet = drums(sr, [0.3, 0.8], [1, 0.01], 1.2);
  assert.equal(TR.onsets(quiet, sr, { sens: 1 }).length, 1);
  assert.equal(TR.onsets(quiet, sr, { sens: 5 }).length, 2);
  const m = TR.mono([Float32Array.from([1, 0]), Float32Array.from([0, 1])]);
  assert.deepEqual(Array.from(m), [0.5, 0.5]);
});

test("split at the hits and quantize: pieces move onto the grid and run into each other", () => {
  let n = 0;
  const id = () => "cnew" + String(++n).padStart(5, "0");
  const c = { id: "cdrum0001", t: "t", s: "s", at: 0, off: 0, len: 2, fi: 0, fo: 0, gain: 0 };
  const parts = S.splitAtTimes(c, [1.019, 0.499, 1.499], id);
  assert.deepEqual(parts.map((x) => [x.at, x.len]), [[0, 0.499], [0.499, 0.52], [1.019, 0.48], [1.499, 0.501]]);
  parts.forEach((x) => near(origin(x), 0, 1e-9, "the same sound in place"));
  const q = S.quantizeSlices(parts.map((x, i) => ({ c: x, hit: i > 0 })), (t) => Math.round(t / 0.5) * 0.5, 100, 2);
  near(q[2].at + S.TR_PRE, 1, 1e-9, "the late hit lands on the grid");
  near(q[2].off, 1.019, 1e-9, "with its own sound");
  q.slice(0, -1).forEach((x, i) => {
    near(S.clipEnd(x), q[i + 1].at + S.TR_PRE, 1e-9, "piece " + i + " runs into the next");
    near(x.fo, S.TR_PRE, 1e-9); near(q[i + 1].fi, S.TR_PRE, 1e-9);
  });
  assert.equal(q[0].at, 0, "the clip's start is not a hit and stays");
  // half strength: half way
  const h = S.quantizeSlices(parts.map((x, i) => ({ c: x, hit: i > 0 })), (t) => Math.round(t / 0.5) * 0.5, 50, 2);
  near(h[2].at + S.TR_PRE, 1.01, 1e-9);
  // the file ends: a piece cannot grow past it
  const short = S.quantizeSlices([{ c: Object.assign({}, c, { len: 0.4 }), hit: false }, { c: Object.assign({}, c, { id: "cx", at: 0.9, off: 0.9, len: 0.1 }), hit: true }],
    (t) => Math.round(t), 0, 0.45);
  near(S.clipEnd(short[0]), 0.45, 1e-9);
});

test("hits to MIDI drums: one note each, velocity from the level", () => {
  const dc = S.drumClip([{ t: 2, v: 1 }, { t: 2.5, v: 0.25 }, { t: 3, v: 0 }], 38, true);
  assert.equal(dc.at, 2);
  assert.deepEqual(dc.n.map((q) => [q[0], q[1], q[3]]), [[38, 0, 127], [38, 0.5, 74], [38, 1, 20]]);
  near(dc.len, 1.1, 1e-9);
  assert.deepEqual(S.drumClip([{ t: 1, v: 0.3 }], 36, false).n[0][3], 100);
  assert.equal(S.drumClip([], 36, true), null);
});

test("Studio: Transients… on the clip bar, its dialog, strings and help", () => {
  const js = read("studio/studio.js"), html = read("studio/index.html");
  assert.match(html, /<button type="button" id="tx-btn" class="chip" data-i18n="tx\.btn" hidden>/);
  assert.match(html, /<dialog id="tx-dlg" aria-labelledby="tx-title">/);
  assert.match(js, /lazyScript\("transient\.js", "StudioTransient"\)/);
  assert.match(js, /parts = C\.quantizeSlices\(/);
  assert.match(js, /nt = addTrack\(C\.clipLine\(\(from \? from\.name : ""\) \+ " · " \+ t\("tx\.midiTrack"\), 60\), "drums"\);/);
  assert.match(read("studio/studio.css"), /\.clip \.tx-mark \{/);
  const ids = (html.match(/id="[^"]+"/g) || []);
  assert.equal(ids.length, new Set(ids).size, "no id twice in Studio's page");
  const de = read("i18n/de/studio.js");
  (js.match(/t\("tx\.[a-zA-Z]+"/g) || []).map((x) => x.slice(3, -1))
    .concat(["tx.title", "tx.sens", "tx.qSec", "tx.grid", "tx.strength", "tx.dSec", "tx.note", "tx.vel", "tx.split", "tx.quant", "tx.midi", "tx.splitDone", "tx.quantDone",
      "tx.d.kick", "tx.d.snare", "tx.d.rim", "tx.d.clap", "tx.d.hat", "tx.d.ohat", "tx.d.tom1", "tx.d.tom2", "tx.d.tom3", "tx.d.crash", "tx.d.ride"]).forEach((k) => {
      assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
      assert.ok(de.includes('"' + k + '":'), k + " in DE");
    });
  ["studio/help.en.txt", "studio/help.el.txt", "i18n/de/help/studio.txt"].forEach((f) => assert.match(read(f), /^## Transient(s|en)$/m, f));
});
