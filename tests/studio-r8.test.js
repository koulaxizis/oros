// STUDIO-DAW R8: spectral editing.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "studio/core.js"));
const SP = require(path.join(ROOT, "studio/spectral.js"));
const CMD = require(path.join(ROOT, "studio/commands.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

const sr = 48000;
function tones(n) { const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = 0.4 * Math.sin(2 * Math.PI * 1000 * i / sr) + 0.3 * Math.sin(2 * Math.PI * 5000 * i / sr); return x; }
function level(sig, f, a, b) {         // Goertzel
  let s1 = 0, s2 = 0; const c = 2 * Math.cos(2 * Math.PI * f / sr);
  for (let i = a; i < b; i++) { const s = sig[i] + c * s1 - s2; s2 = s1; s1 = s; }
  return Math.sqrt(s1 * s1 + s2 * s2 - c * s1 * s2) / (b - a);
}

test("apply: the rectangle goes down by its gain, other frequencies and times stay sample for sample", () => {
  const x = tones(sr * 2), y = SP.apply([x], sr, [{ a: 0.5, b: 1.5, lo: 4000, hi: 6000, g: -60 }])[0];
  const A = sr * 0.7 | 0, B = sr * 1.3 | 0;
  assert.ok(level(y, 5000, A, B) / level(x, 5000, A, B) < 0.0011, "5 kHz -60 dB");
  assert.ok(Math.abs(level(y, 1000, A, B) / level(x, 1000, A, B) - 1) < 1e-3, "1 kHz kept");
  for (let i = 0; i < sr * 0.3; i++) assert.equal(y[i], x[i]);
  const up = SP.apply([x], sr, [{ a: 0.5, b: 1.5, lo: 800, hi: 1200, g: 6 }])[0];
  assert.ok(Math.abs(level(up, 1000, A, B) / level(x, 1000, A, B) - Math.pow(10, 6 / 20)) < 0.01, "+6 dB");
  const same = SP.apply([x], sr, [{ a: 0.5, b: 1.5, lo: 20000, hi: 22000, g: -60 }])[0];
  let d = 0; for (let i = 0; i < x.length; i++) d = Math.max(d, Math.abs(same[i] - x[i]));
  assert.ok(d < 1e-5, "nothing there: the sound stays (" + d + ")");
  assert.deepEqual(SP.apply([x], sr, [])[0], x);
});

test("gainAt: soft edges in time and frequency; picture rows map to frequencies", () => {
  const e = [{ a: 1, b: 2, lo: 1000, hi: 2000, g: -20 }];
  assert.equal(SP.gainAt(e, 1.5, 1500), 0.1);
  assert.equal(SP.gainAt(e, 0.5, 1500), 1);
  assert.equal(SP.gainAt(e, 1.5, 4000), 1);
  const g = SP.gainAt(e, 1.5, 950);
  assert.ok(g > 0.1 && g < 1, "the soft edge just outside the band is between");
  const p = SP.picture(tones(sr), sr, 0, 1, 50, 40);
  assert.equal(p.db.length, 2000);
  for (const f of [100, 1000, 5000]) assert.ok(Math.abs(SP.rowFreq(p, SP.freqRow(p, f)) - f) < 1e-6);
});

test("normSp and the Gate's spectral argument; the outline shows them", () => {
  assert.deepEqual(C.normSp([{ a: 2, b: 1, lo: 5000, hi: 300, g: -80 }, { a: 0, b: 1, lo: 1, hi: 2, g: 0 }, { a: 0, b: 0.001, lo: 100, hi: 200, g: -6 }]), [{ a: 1, b: 2, lo: 300, hi: 5000, g: -60 }]);
  const base = { id: "caud0001", m: 1, p: "pabc0001", t: "taaa0001", at: 0, off: 0, len: 4, s: "saaa0001" };
  assert.deepEqual(C.normClip(Object.assign({}, base, { sp: [{ a: 1, b: 2, lo: 300, hi: 600, g: -12 }] })).sp, [{ a: 1, b: 2, lo: 300, hi: 600, g: -12 }]);
  const PID = "pabcdef1";
  const d = C.mergeStudio({ projects: [{ id: PID, m: 1, name: "Song", bpm: 120, sig: 4, fx: [] }], tracks: [{ id: "tvocal01", m: 1, p: PID, name: "Vocals", ord: 0 }],
    sources: [{ id: "svox0001", m: 1, p: PID, name: "Take 1", path: "/internal/Studio/audio/take1.wav", dur: 20 }],
    clips: [{ id: "cvox0001", m: 1, p: PID, t: "tvocal01", s: "svox0001", at: 2, off: 1, len: 8 }], tombs: {} }, null);
  const chk = CMD.check([{ op: "clip", ids: "cvox0001", spectral: "1.2:1.5:3000:6000:-30, junk" }]);
  assert.ok(chk.ok, chk.err);
  const w = CMD.work(d, PID), env = { notes: [], now: 5000, newId: (k) => k + "new0001" };
  chk.steps.forEach((st) => CMD.apply(w, st, env));
  assert.deepEqual(C.find(w.data, "clips", "cvox0001").sp, [{ a: 1.2, b: 1.5, lo: 3000, hi: 6000, g: -30 }]);
  assert.deepEqual(env.notes, ["spEdit"]);
  assert.ok(JSON.stringify(CMD.outline(CMD.view(w.data).docs[0])).includes('"spectral":"1.2:1.5:3000:6000:-30"'));
});

test("Studio: the edited copy feeds playback and the stretcher, the dialog, strings, help", () => {
  const js = read("studio/studio.js"), html = read("studio/index.html"), de = read("i18n/de/studio.js");
  assert.match(js, /var buf = srcBuf\(c\);/);
  assert.match(js, /var src = c\.rv === 1 && a \? reversed\(a, c\.s, srcBuf\(c\)\) : srcBuf\(c\);/);
  assert.match(js, /return ensureSpectral\(\)\.then\(function \(sp\) \{ return ensureStretch0\(full\)/);
  assert.match(js, /lazyScript\("spectral\.js", "StudioSpectral"\)/);
  for (const id of ["spx-btn", "spx-dlg", "spx-cv", "spx-g", "spx-add", "spx-list", "spx-close"]) assert.ok(html.includes('id="' + id + '"'), id);
  const keys = [...new Set((js.match(/"spx\.[a-zA-Z]+"/g) || []).map((s) => s.slice(1, -1)))].concat(["spx.btn", "spx.hint", "spx.cv", "spx.gain", "spx.add", "spx.none", "ac.spectral", "mc.a.spectral"]);
  for (const k of new Set(keys)) {
    assert.equal(js.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  }
  assert.ok(read("studio/help.en.txt").includes("## Spectral editing"));
  assert.ok(read("studio/help.el.txt").includes("## Φασματική επεξεργασία"));
  assert.ok(read("i18n/de/help/studio.txt").includes("## Spektralbearbeitung"));
});
