// STUDIO-DAW E8: a native instrument made from an instrument plugin.
// orOS Bridge is faked here: it "plays" a decaying sine per note.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const A = require(path.join(ROOT, "studio/autosample.js"));
const SFZ = require(path.join(ROOT, "studio/sfz.js"));

test("plan covers every key once per velocity layer", () => {
  const p = A.plan({ lo: 36, hi: 84, step: 3, layers: 3 });
  assert.equal(p.length, 17 * 3);
  for (let v = 1; v <= 127; v += 7) {
    for (let k = 0; k <= 127; k++) {
      const hits = p.filter((r) => k >= r.lokey && k <= r.hikey && v >= r.lovel && v <= r.hivel);
      assert.equal(hits.length, 1, "key " + k + " vel " + v);
    }
  }
  assert.equal(p[0].lokey, 0);
  assert.equal(p[p.length - 1].hikey, 127);
  assert.ok(p.every((r) => r.vel >= r.lovel && r.vel <= r.hivel && r.key >= r.lokey && r.key <= r.hikey));
  // the top key is always played, also when the step does not land on it
  const q = A.plan({ lo: 60, hi: 70, step: 4, layers: 1 });
  assert.deepEqual(q.map((r) => r.key), [60, 64, 68, 70]);
  // swapped and out-of-range input is clamped
  const s = A.plan({ lo: 200, hi: -5, step: 99, layers: 9 });
  assert.equal(s[0].key, 0);
  assert.equal(A.layers(9).length, 4);
  assert.ok(A.plan({ lo: 0, hi: 127, step: 1, layers: 4 }).length <= A.MAX_NOTES);
});

test("tailEnd cuts the silence after the release and keeps 20 ms", () => {
  const sr = 1000, c = new Float32Array(2000);
  for (let i = 0; i < 500; i++) c[i] = Math.sin(i) * (1 - i / 500);
  const end = A.tailEnd([c, c], sr, -60);
  assert.ok(end > 400 && end <= 520, String(end));
  assert.equal(A.tailEnd([new Float32Array(2000)], sr), 20);
  assert.equal(A.peakDb([new Float32Array(4)]), -Infinity);
  assert.ok(Math.abs(A.peakDb([Float32Array.from([0.5, -1])])) < 1e-9);
});

test("sfz text loads in Studio's SFZ reader", () => {
  const p = A.plan({ lo: 48, hi: 72, step: 12, layers: 2 });
  const txt = A.sfz("My\nSynth", p.map((r) => Object.assign({ file: "n" + r.key + "-v" + r.vel + ".wav" }, r)));
  assert.ok(!/My\nSynth/.test(txt));
  assert.ok(/for the owner's own use/.test(txt));
  const parsed = SFZ.parse(txt);
  const regions = parsed.regions || parsed;
  assert.equal(regions.length, p.length);
  assert.equal(regions[0].sample, "n48-v64.wav");
});

test("estimate counts notes, time and 24-bit stereo size", () => {
  const e = A.estimate(new Array(10), 2, 3, 48000);
  assert.equal(e.notes, 10);
  assert.equal(e.seconds, 50);
  assert.equal(e.mb, 14.4);
});

function fakeBridge(opts) {
  const log = [];
  return {
    log,
    open(p, sr, block) { log.push(["open", p, sr, block]); return Promise.resolve({ h: 7, latency: 32, instrument: true }); },
    setState(h, s) { log.push(["state", h, s]); return Promise.resolve(); },
    reset(h) { log.push(["reset", h]); return Promise.resolve(); },
    renderAll(h, ins, ev, len, lat, block) {
      log.push(["render", h, ev, len, lat, block]);
      const key = ev[0][2], off = ev[1][0], L = new Float32Array(len), R = new Float32Array(len);
      if (!opts.silent) for (let i = 0; i < off + 100; i++) { L[i] = 0.5 * Math.sin(i * key / 1000); R[i] = L[i]; }
      return Promise.resolve(opts.mono ? [L] : [L, R]);
    },
    close(h) { log.push(["close", h]); }
  };
}

test("run plays each note through the plugin and trims it", async () => {
  const BR = fakeBridge({}), items = A.plan({ lo: 60, hi: 64, step: 4, layers: 2 }), steps = [];
  const res = await A.run(BR, { plugin: "x.clap", state: "c3RhdGU=", sr: 1000, hold: 1, tail: 2, items }, (d, n) => steps.push([d, n]));
  assert.equal(res.silent, false);
  assert.equal(res.notes.length, items.length);
  assert.deepEqual(steps[steps.length - 1], [items.length, items.length]);
  assert.deepEqual(BR.log[0], ["open", "x.clap", 1000, 4096]);
  assert.deepEqual(BR.log[1], ["state", 7, "c3RhdGU="]);
  const renders = BR.log.filter((l) => l[0] === "render");
  assert.equal(renders.length, items.length);
  assert.deepEqual(renders[0][2], [[0, 0x90, 60, items[0].vel], [1000, 0x80, 60, 0]]);
  assert.equal(renders[0][3], 3000);
  assert.equal(renders[0][4], 32);
  assert.equal(BR.log.filter((l) => l[0] === "reset").length, items.length);
  assert.deepEqual(BR.log[BR.log.length - 1], ["close", 7]);
  const n = res.notes[0];
  assert.equal(n.chans.length, 2);
  assert.ok(n.chans[0].length > 1000 && n.chans[0].length < 1200, String(n.chans[0].length));
  assert.equal(n.chans[0][n.chans[0].length - 1], 0);
});

test("run reports a silent plugin, copies mono, and stops when cancelled", async () => {
  const items = A.plan({ lo: 60, hi: 60, step: 1, layers: 1 });
  const quiet = await A.run(fakeBridge({ silent: true }), { plugin: "p", state: "", sr: 1000, hold: 0.5, tail: 0.5, items });
  assert.equal(quiet.silent, true);
  const BRm = fakeBridge({ mono: true });
  const mono = await A.run(BRm, { plugin: "p", state: "", sr: 1000, hold: 0.5, tail: 0.5, items });
  assert.equal(mono.notes[0].chans.length, 2);
  assert.ok(!BRm.log.some((l) => l[0] === "state"));
  const BRc = fakeBridge({});
  await assert.rejects(A.run(BRc, { plugin: "p", sr: 1000, hold: 0.5, tail: 0.5, items, cancelled: () => true }), /cancelled/);
  assert.deepEqual(BRc.log[BRc.log.length - 1], ["close", 7]);
});

test("Studio UI: button, dialog, strings in EN, EL and DE, help", () => {
  const html = read("studio/index.html"), js = read("studio/studio.js"), de = read("i18n/de/studio.js");
  for (const id of ["track-as", "as-dlg", "as-name", "as-lo", "as-hi", "as-step", "as-vel", "as-hold", "as-tail", "as-est", "as-said", "as-stop", "as-go", "as-close"])
    assert.ok(html.includes('id="' + id + '"'), id);
  assert.ok(html.includes('src="autosample.js') === false, "autosample.js is loaded lazily");
  assert.ok(/lazyScript\("autosample\.js/.test(js));
  const keys = [...new Set((js.match(/"sa\.[a-zA-Z0-9]+"/g) || []).map((s) => s.slice(1, -1)))];
  assert.ok(keys.length >= 20, String(keys.length));
  for (const k of keys) {
    const n = js.split('"' + k + '":').length - 1;
    assert.equal(n, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  }
  assert.ok(read("studio/help.en.txt").includes("## Make a native instrument from a plugin"));
  assert.ok(read("studio/help.el.txt").includes("## Εγγενές όργανο από plugin"));
  assert.ok(read("i18n/de/help/studio.txt").includes("## Natives Instrument aus einem Plugin"));
  // never shared: the samples go to the instruments folder through StudioSounds.save
  assert.ok(/SND\.save\(/.test(js.slice(js.indexOf("function runAutosample"), js.indexOf("function runAutosample") + 6000)));
});
