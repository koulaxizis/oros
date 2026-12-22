// VIS-1 (Π21): the audio visualizer (audioviz.js) and its wiring in
// Studio (Views › Visualizer, master output) and Music (Now playing).
// The pure part runs here; the browser run lives in the project's
// /mnt/project-files/visualizer/tools/e2e-vis.js.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const A = require(path.join(ROOT, "audioviz.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("modes, symmetries, palettes; options are clamped and fall back", () => {
  assert.deepStrictEqual(A.MODES, ["bars", "wave", "circle", "particles"]);
  assert.deepStrictEqual(A.SYMS, [1, 2, 4, 8]);
  assert.deepStrictEqual(A.normOpts(null), { mode: "bars", react: 60, chaos: 20, trails: 35, sym: 1, pal: "accent" });
  const o = A.normOpts({ mode: "disco", react: 500, chaos: -3, trails: "x", sym: 3, pal: "neon" });
  assert.deepStrictEqual(o, { mode: "bars", react: 100, chaos: 0, trails: 35, sym: 1, pal: "accent" });
  assert.strictEqual(A.normOpts({ sym: "8", mode: "circle" }).sym, 8);
});

test("labels: EN and EL only, with the same keys; unknown language = English", () => {
  assert.deepStrictEqual(Object.keys(A.STR).sort(), ["el", "en"]);
  assert.deepStrictEqual(Object.keys(A.STR.el).sort(), Object.keys(A.STR.en).sort());
  assert.strictEqual(A.label("particles", "el"), "Σωματίδια");
  assert.strictEqual(A.label("symN", "el", { n: 4 }), "4×");
  assert.strictEqual(A.label("full", "fr"), "Full screen");
});

test("photosensitivity: at most 3 glows in any second", () => {
  let s = null, n = 0;
  const starts = [];
  for (let t = 0; t < 5000; t += 16) {            // a beat every frame: the worst case
    const r = A.flashGate(s, t);
    s = r.s;
    if (r.ok) { n++; starts.push(t); }
  }
  for (let i = 3; i < starts.length; i++) assert.ok(starts[i] - starts[i - 3] >= 1000, "4 glows within a second at " + starts[i]);
  assert.ok(n <= 16, String(n));
  assert.ok(A.FLASH_GAP >= 334 && A.GLOW_MAX <= 0.25);
});

test("colours never white, alpha capped", () => {
  A.PALS.forEach((p) => A.palette(p, "#ffffff").forEach((c) => assert.ok(c[2] <= A.L_MAX, p)));
  assert.match(A.hsla([0, 0, 100], 0, 5), /,66%,0\.900\)$/);
  const acc = A.palette("accent", "#d4af37");
  assert.ok(acc[0][0] >= 40 && acc[0][0] <= 50, JSON.stringify(acc));
});

test("bands follow the bins; level, beat and trails", () => {
  const f = new Uint8Array(1024);                 // 48 kHz: 23.4 Hz a bin
  for (let i = 1; i < 6; i++) f[i] = 255;         // 23..140 Hz
  const b = A.bands(f, 48, 48000);
  assert.strictEqual(b.length, 48);
  assert.ok(b[0] === 1 && b[47] === 0, JSON.stringify(b.slice(0, 4)));
  assert.deepStrictEqual(A.bands(null, 3), [0, 0, 0]);
  assert.strictEqual(A.level(new Uint8Array(4)), 0);
  let s = null, hits = 0;
  for (let t = 0; t < 4000; t += 33) {             // a kick every 500 ms
    const x = t % 500 < 40 ? 0.9 : 0.2;
    const r = A.beat(s, x, t, 60); s = r.s; if (r.hit) hits++;
  }
  assert.ok(hits >= 6 && hits <= 8, String(hits));
  let q = null, quiet = 0;
  for (let t = 0; t < 3000; t += 33) { const r = A.beat(q, 0.3, t, 100); q = r.s; if (r.hit) quiet++; }
  assert.strictEqual(quiet, 0);
  assert.strictEqual(A.fadeAlpha(0), 1);
  assert.ok(A.fadeAlpha(100) >= 0.08 && A.fadeAlpha(100) < 0.1);
});

test("symmetry copies; canvas size cap; file name", () => {
  assert.strictEqual(A.copies(1, false, 800, 400).length, 1);
  assert.deepStrictEqual(A.copies(2, false, 800, 400).map((c) => c.sy), [1, -1]);
  assert.strictEqual(A.copies(8, false, 800, 400).length, 8);
  assert.strictEqual(A.copies(8, true, 800, 400).length, 8);
  assert.strictEqual(A.copies(3, true, 1, 1).length, 1);
  const f = A.fit(3000, 2000, 3);
  assert.ok(f.w * f.h <= 2.4e6 + 5000, JSON.stringify(f));
  assert.strictEqual(A.fit(400, 300, 3).r, 1.5);
  assert.strictEqual(A.fileName(new Date(2026, 11, 22, 9, 5, 3)), "visualizer-2026-12-22-090503.png");
});

test("reduced motion: the system setting or orOS's own", () => {
  const doc = (attr, mq) => ({ documentElement: { hasAttribute: (n) => attr && n === "data-oros-motion" }, defaultView: { matchMedia: () => ({ matches: mq }) } });
  assert.strictEqual(A.reducedMotion(doc(true, false)), true);
  assert.strictEqual(A.reducedMotion(doc(false, true)), true);
  assert.strictEqual(A.reducedMotion(doc(false, false)), false);
});

test("fromAnalyser reads byte arrays of any realm", () => {
  const an = { frequencyBinCount: 4, fftSize: 8, context: { sampleRate: 44100 },
    getByteFrequencyData: (a) => a.fill(7), getByteTimeDomainData: (a) => a.fill(128) };
  const fr = A.fromAnalyser(an, () => false)();
  assert.strictEqual(fr.live, false);
  assert.strictEqual(fr.f[3], 7);
  assert.strictEqual(fr.w.length, 8);
  assert.strictEqual(fr.rate, 44100);
  assert.strictEqual(A.fromAnalyser(null)(), null);
});

test("the kit writes text only through textContent; markup only from its own icons", () => {
  const src = read("audioviz.js");
  const inner = src.match(/\.innerHTML\s*=\s*[^;]+;/g) || [];
  inner.forEach((m) => assert.match(m, /= ICON\[/, m));
  assert.ok(!/\beval\(|new Function/.test(src));
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon/.test(src), "nothing is sent");
});

test("Studio: Visualizer chip + action, own analyser after the master tap, unhooked on close", () => {
  const html = read("studio/index.html"), js = read("studio/studio.js");
  assert.match(html, /id="vz-btn"[^>]*data-i18n="vz.btn"/);
  assert.match(js, /\{ id: "visualizer", g: "vw"/);
  assert.match(js, /"ac\.visualizer": "Visualizer", "vz\.btn": "Visualizer"/);
  assert.match(js, /"ac\.visualizer": "Οπτικοποίηση", "vz\.btn": "Οπτικοποίηση"/);
  assert.match(js, /analyser\.connect\(vzAn\)/);
  assert.match(js, /analyser\.disconnect\(vzAn\)/);
  assert.match(js, /"\.\.\/audioviz\.js" \+ q/);
  assert.ok(!/vzAn\.connect\(/.test(js), "the visualizer's analyser goes nowhere: the sound is unchanged");
});

test("Music: Visualizer button in the full player, the light show keeps its tap", () => {
  const js = read("music/music.js");
  assert.match(js, /"vz\.btn": "Visualizer"/);
  assert.match(js, /"vz\.btn": "Οπτικοποίηση"/);
  assert.match(js, /fp-vzp-btn/);
  assert.match(js, /"\.\.\/audioviz\.js" \+ q/);
  assert.match(js, /if \(!vzpWin\) H\.viz\(false\)/);
});

test("help EN + EL in Studio and Music", () => {
  ["studio", "music"].forEach((app) => {
    assert.match(read(app + "/help.en.txt"), /^## Visualizer$/m, app);
    assert.match(read(app + "/help.el.txt"), /^## Οπτικοποίηση$/m, app);
  });
});
