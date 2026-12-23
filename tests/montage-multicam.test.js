// Montage multicam (MC-1, ΠΡΦ-6 wave B): model, plans, To clips, sync by sound.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const fs = require("fs");
const C = require(path.join(__dirname, "..", "montage/core.js"));
const MC = require(path.join(__dirname, "..", "montage/multicam.js"));

const T0 = 1760000000000;
const H = (c) => c.repeat(64);
const A = H("a") + ".mp4", B = H("b") + ".mp4", D = H("d") + ".webm", PIC = H("c") + ".jpg";
const proj = (d) => d.projects.p1;
const J = (x) => JSON.stringify(x);
const near = (a, b, e) => assert.ok(Math.abs(a - b) < (e || 1e-6), a + " ≈ " + b);

// a 0-20 s clip of camera A, with B (started 3 s earlier: off 3, 30 s long) and D (started 5 s later: off −5, 12 s long)
function base(extra) {
  let d = C.newProject(C.merge(null, null), { name: "Talk" }, T0, "p1");
  d = C.addItem(d, "p1", { id: "i1", k: "image", tr: "main", src: PIC, d: 2 }, T0 + 1);
  d = C.addItem(d, "p1", Object.assign({ id: "v1", k: "video", tr: "main", src: A, len: 20, in: 0, out: 20, vol: 80 }, extra || {}), T0 + 2);
  d = C.makeMc(d, "p1", "v1", [{ src: B, off: 3, len: 30 }, { src: D, off: -5, len: 12 }], T0 + 3);
  return d;
}

test("model: angle 0 is the clip, cuts normalised, older copies see a plain video", () => {
  let d = base({ sp: 2, rv: true });
  let v = proj(d).items.v1;
  assert.deepEqual(v.mc.an[0], { src: A, off: 0, len: 20 });
  assert.equal(v.sp, 1); assert.equal(v.rv, undefined);
  d = C.setItem(d, "p1", "v1", { mc: Object.assign({}, v.mc, { cut: [{ t: 8, a: 2 }, { t: 4, a: 1 }, { t: 4.0001, a: 1 }, { t: 6, a: 1 }, { t: 9, a: 7 }, { t: "x", a: 1 }, { t: 12, a: 0 }], au: 1 }) }, T0 + 4);
  v = proj(d).items.v1;
  assert.deepEqual(v.mc.cut, [{ t: 4, a: 1 }, { t: 8, a: 2 }, { t: 12, a: 0 }]);
  assert.equal(v.mc.au, 1);
  assert.equal(C.mcAngle(v.mc, 3.9), 0); assert.equal(C.mcAngle(v.mc, 4), 1); assert.equal(C.mcAngle(v.mc, 13), 0);
  assert.equal(J(C.merge(d, d)), J(d));
  // one camera only, or an overlay clip: no multicam
  assert.equal(proj(C.setItem(d, "p1", "v1", { mc: { an: [{}], cut: [] } }, T0 + 5)).items.v1.mc, undefined);
  // every camera's file counts as used
  assert.deepEqual(C.mediaOf(proj(d)), [A, B, D, PIC].sort());
  // a cut at the same time replaces, null removes
  assert.deepEqual(C.mcCut(v.mc, 8.001, 1).filter((c) => c.t > 7).map((c) => c.a), [0, 1]);
  assert.deepEqual(C.mcCut(v.mc, 8, null).map((c) => c.t), [4, 12]);
});

test("plans: each stretch shows its camera at the right file time; sound from the chosen camera", () => {
  let d = base();
  let v = proj(d).items.v1;
  d = C.setItem(d, "p1", "v1", { in: 2, out: 18, mc: Object.assign({}, v.mc, { cut: [{ t: 4, a: 1 }, { t: 8, a: 2 }, { t: 10, a: 1 }, { t: 15, a: 2 }], au: 1 }) }, T0 + 6);
  const p = proj(d);
  // clip starts at 2 s on the timeline (after the 2 s picture), file time 2
  const at = (t) => C.framePlan(p, t).find((L) => L.k === "video");
  assert.equal(at(3).src, A); near(at(3).st, 3);                 // before the first cut: camera 1 (angle 0)
  assert.equal(at(5).src, B); near(at(5).st, 5 + 3);             // file time 5 → B at 8
  assert.equal(at(9).src, D); near(at(9).st, 9 - 5);             // D covers 5..17
  assert.equal(at(13).src, B);
  // 15..18 on D would be past its end (17): angle 0 instead
  assert.equal(at(17).src, A); near(at(17).st, 17);
  // the length stays
  assert.equal(C.duration(p), 2 + 16);
  // one sound, from B, over the whole clip, volume kept; the pictures are silent
  const snd = C.soundPlan(p);
  assert.equal(snd.length, 1);
  assert.equal(snd[0].src, B); near(snd[0]["in"], 2 + 3); near(snd[0].dur, 16); near(snd[0].start, 2); near(snd[0].vol, 0.8);
  // muted multicam: no sound
  assert.equal(C.soundPlan(proj(C.setItem(d, "p1", "v1", { mu: true }, T0 + 7))).length, 0);
  // sound from D (starts 5 s into the clip's file): it starts later on the timeline
  const sD = C.soundPlan(proj(C.setItem(d, "p1", "v1", { mc: Object.assign({}, proj(d).items.v1.mc, { au: 2 }) }, T0 + 8)))[0];
  near(sD.start, 2 + 3); near(sD["in"], 0); near(sD.dur, 12);
  // the stored project is not touched
  assert.ok(proj(d).items.v1.mc);
});

test("keys and fades follow the stretches; the grid shows every camera, the shown one framed", () => {
  let d = base();
  let v = proj(d).items.v1;
  d = C.setItem(d, "p1", "v1", { fi: 1, fo: 1, mc: Object.assign({}, v.mc, { cut: [{ t: 10, a: 1 }] }), kf: [{ t: 0, o: 0 }, { t: 20, o: 100 }] }, T0 + 9);
  const p = proj(d);
  const L5 = C.framePlan(p, 2 + 5).find((L) => L.k === "video"), L15 = C.framePlan(p, 2 + 15).find((L) => L.k === "video");
  near(L5.alpha, 0.25); near(L15.alpha, 0.75);                    // one ramp across the cut
  assert.equal(L15.src, B);
  // grid at 15 s into the clip: three cameras, camera 2 framed
  const g = C.expandMc(p, { grid: "v1", t: 2 + 15 });
  const ov = Object.values(g.items).filter((i) => i.tr === "ov" && i.op > 0);
  assert.deepEqual(ov.map((i) => i.src), [A, B, D]);
  assert.ok(ov[1].bd && !ov[0].bd);
  assert.equal(ov[2].at, 2 + 5, "D appears when it starts");
  const g2 = C.expandMc(p, { grid: "v1", max: 2, t: 0 });
  assert.equal(Object.values(g2.items).filter((i) => i.tr === "ov" && i.op > 0).length, 2);
  // a plain project passes through untouched
  const plain = proj(C.merge(null, null).projects ? C.newProject(C.merge(null, null), {}, T0, "p1") : null);
  assert.equal(C.expandMc(plain), plain);
});

test("To clips: the stretches become Main clips and the sound one Music clip; split keeps the cuts", () => {
  let d = base();
  let v = proj(d).items.v1;
  d = C.setItem(d, "p1", "v1", { mc: Object.assign({}, v.mc, { cut: [{ t: 5, a: 1 }, { t: 9, a: 2 }], au: 1 }) }, T0 + 10);
  const before = C.framePlan(proj(d), 2 + 7).find((L) => L.k === "video");
  // split first: both halves keep the cut list and play the same
  const sp = C.split(d, "p1", "v1", 2 + 7, T0 + 11, "v2");
  assert.ok(proj(sp).items.v2.mc);
  assert.equal(C.framePlan(proj(sp), 2 + 10).find((L) => L.k === "video").src, D);
  let n = 0;
  const f = C.mcFlatten(d, "p1", "v1", T0 + 12, () => "n" + (++n));
  const p = proj(f), main = C.trackItems(p, "main");
  assert.deepEqual(main.map((i) => [i.id, i.src]), [["i1", PIC], ["v1", A], ["n1", B], ["n2", D], ["n3", A]], "D ends at 17: camera 1 after");
  assert.ok(main.slice(1).every((i) => i.mu && !i.mc));
  const music = C.trackItems(p, "a1");
  assert.equal(music.length, 1); assert.equal(music[0].src, B); assert.equal(music[0].k, "audio");
  const after = C.framePlan(p, 2 + 7).find((L) => L.k === "video");
  assert.equal(after.src, before.src); near(after.st, before.st);
  assert.equal(C.duration(p), C.duration(proj(d)));
});

test("sync by sound: finds the offset of a camera, says when it is not sure", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const sr = 8000, T = 40, x = new Float32Array(sr * T);
  for (let n = 0; n < 60; n++) {
    const at0 = Math.floor(rnd() * sr * (T - 1)), len = Math.floor(sr * (0.05 + rnd() * 0.3)), amp = 0.2 + rnd() * 0.8;
    for (let i = 0; i < len && at0 + i < x.length; i++) x[at0 + i] += amp * (rnd() * 2 - 1) * Math.exp(-i / (len / 3));
  }
  const cam = (off, gain, noise, secs) => {
    const y = new Float32Array(sr * secs);
    for (let i = 0; i < y.length; i++) { const j = i - Math.round(off * sr); y[i] = (j >= 0 && j < x.length ? x[j] : 0) * gain + noise * (rnd() * 2 - 1); }
    return y;
  };
  const ref = MC.envelope(cam(0, 1, 0.01, 35), sr);
  for (const [off, g, nz] of [[2.345, 0.3, 0.05], [-3.21, 1.5, 0.1]]) {
    const r = MC.offset(ref, MC.envelope(cam(off, g, nz, 30), sr));
    assert.ok(r.sure, JSON.stringify(r)); near(r.off, off, 0.006);
  }
  const noise = new Float32Array(sr * 20).map(() => rnd() * 2 - 1);
  assert.equal(MC.offset(ref, MC.envelope(noise, sr)).sure, false);
  assert.equal(MC.offset(ref, new Float32Array(10)).sure, false);
  // FFT round trip
  const re = Float64Array.from([1, 2, 3, 4, 0, 0, 0, 0]), im = new Float64Array(8);
  MC.fft(re, im, false); MC.fft(re, im, true);
  near(re[2] / 8, 3);
});

test("wiring: Montage loads multicam.js, the tools and strings exist in EN and EL", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "montage/index.html"), "utf8");
  assert.match(html, /<script src="multicam\.js\?v=/);
  const src = fs.readFileSync(path.join(__dirname, "..", "montage/montage.js"), "utf8");
  for (const k of ["tool.mc", "mc.title", "mc.pick", "mc.none", "mc.make", "mc.syncing", "mc.unsure", "mc.nosound", "mc.done", "mc.grid", "mc.cam", "mc.soundFrom", "mc.line", "mc.off", "mc.resync", "mc.flat", "mc.flatDone", "mc.hint", "mc.clip"])
    assert.equal(src.split('"' + k + '":').length - 1, 2, k + " EN + EL");
  assert.match(fs.readFileSync(path.join(__dirname, "..", "montage/help.en.txt"), "utf8"), /## Multicam/);
  assert.match(fs.readFileSync(path.join(__dirname, "..", "montage/help.el.txt"), "utf8"), /## Πολλές κάμερες/);
});
