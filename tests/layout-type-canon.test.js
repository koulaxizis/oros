// Layout typography base, waves T1 and T2 (inbox chat-20261212-2
// sources 5 and 7): the GFS pair (GFS Didot + GFS Neohellenic from
// Fontsource) and margin canons from the page's own proportions
// (Van de Graaf, twelfths, Tschichold 2:3:4:6) in starters, in orOS
// Gate's create (with or without a starter) and in the New book
// wizard, with every string in English, Greek and German.
// Run: node --test tests/layout-type-canon.test.js
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const S = require(path.join(ROOT, "layout/starters.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));
const PRO = require(path.join(ROOT, "layout/pro.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const MM = 72 / 25.4;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || "") + " " + a + " ≠ " + b);

test("T2: the canons follow the page's proportions", () => {
  const v = S.canon("vdg", 140, 210);
  near(v.i, 140 / 9, 1e-9); near(v.t, 210 / 9, 1e-9); near(v.o, 280 / 9, 1e-9); near(v.b, 420 / 9, 1e-9);
  const w = S.canon("twelfths", 120, 180);
  near(w.i, 10, 1e-9); near(w.t, 15, 1e-9); near(w.o, 20, 1e-9); near(w.b, 30, 1e-9);
  // on a 2:3 page Tschichold's 2:3:4:6 is Van de Graaf
  const ts = S.canon("tschichold", 140, 210);
  ["t", "b", "i", "o"].forEach((k) => near(ts[k], v[k], 1e-9, k));
  // on a square page it is not (the head and foot keep 3:6 of 1/9 of the width)
  const sq = S.canon("tschichold", 210, 210);
  near(sq.t, 35, 1e-9); near(sq.b, 70, 1e-9);
  assert.equal(S.canon("golden", 100, 100), null);
});

test("T2: create takes canon with or without a starter; t b i o given still win", () => {
  const chk = CMD.check([{ op: "create", w: 140, h: 210, canon: "vdg", facing: 1 }]);
  assert.equal(chk.ok, true, chk.err);
  const d = PRO.makeDoc(chk.steps[0], 7);
  near(d.setup.mi / MM, 140 / 9, 0.01, "inside"); near(d.setup.mt / MM, 210 / 9, 0.01, "head");
  near(d.setup.mo / MM, 280 / 9, 0.01, "outside"); near(d.setup.mb / MM, 420 / 9, 0.01, "foot");
  // in cm: the same page, the same margins in mm
  const cm = PRO.makeDoc(CMD.check([{ op: "create", w: 14, h: 21, u: "cm", canon: "vdg" }]).steps[0], 7);
  near(cm.setup.mi / MM, 140 / 9, 0.01, "cm inside");
  // the guide's words: margins "vdg" or "canon twelfths"
  const al = CMD.check([{ op: "create", w: 120, h: 180, margins: "canon twelfths", o: 25 }]);
  assert.equal(al.ok, true, al.err);
  const d2 = PRO.makeDoc(al.steps[0], 7);
  near(d2.setup.mi / MM, 10, 0.01); near(d2.setup.mo / MM, 25, 0.01, "o given wins");
  // a starter takes the canon too
  const st = PRO.makeDoc(CMD.check([{ op: "create", w: 140, h: 210, starter: "novel", margins: "vdg" }]).steps[0], 7);
  near(st.setup.mb / MM, 420 / 9, 0.01, "starter foot");
  assert.match(CMD.check([{ op: "create", w: 100, h: 100, canon: "golden" }]).err || "", /canon/);
});

test("T1: the gfs pair names GFS Didot and GFS Neohellenic, free Fontsource families", () => {
  const d = PRO.makeDoc(CMD.check([{ op: "create", w: 140, h: 210, starter: "novel", pair: "gfs" }]).steps[0], 7);
  const ids = d.setup.ext.fonts.map((f) => f.id).sort();
  assert.deepEqual(ids, ["fs_gfs_didot", "fs_gfs_neohellenic"]);
  const fams = new Set(d.pstyles.map((s) => s.ext && s.ext.fam).filter(Boolean));
  assert.ok(fams.has("fs_gfs_didot") && fams.has("fs_gfs_neohellenic"), [...fams].join(","));
  // the Didot stands in with a serif (its italic and bold), the Neohellenic with a sans
  const p = S.PAIRS.find((x) => x.id === "gfs");
  assert.equal(p.text.fb, "serif"); assert.equal(p.accent.fb, "sans");
});

test("T1/T2: every string in English, Greek and German; the wizard offers the canons", () => {
  const LY = read("layout/layout.js"), DE = read("i18n/de/layout.js"), AS = read("assistant/assistant.js"), ADE = read("i18n/de/assistant.js");
  ["start.pair.gfs", "start.m.vdg", "start.m.twelfths", "start.m.tschichold"].forEach((k) => {
    assert.equal(LY.split('"' + k + '"').length - 1, 2, k + " EN+EL");
    assert.ok(DE.includes('"' + k + '"'), k + " DE");
  });
  ["ed.v.pair.gfs", "ed.f.canon", "ed.v.canon.vdg", "ed.v.canon.twelfths", "ed.v.canon.tschichold"].forEach((k) => {
    assert.equal(AS.split('"' + k + '"').length - 1, 2, k + " EN+EL");
    assert.ok(ADE.includes('"' + k + '"'), k + " DE");
  });
  const UI = read("layout/startui.js");
  ["vdg", "twelfths", "tschichold"].forEach((c) => assert.ok(UI.includes('["' + c + '", t("start.m.' + c + '")]'), c));
  assert.match(CMD.GUIDE || "", /canon vdg\|twelfths\|tschichold/);
});

test("T1: a free family with only a regular face: its italic is the fallback's italic, never the regular upright", async () => {
  const T = require(path.join(ROOT, "designkit/text.js"));
  const buf = (f) => { const b = fs.readFileSync(path.join(ROOT, "vendor/noto", f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
  const SERIF = buf("NotoSerif-Regular.ttf"), SANS = buf("NotoSans-Regular.ttf");
  T.register("serif-r", SERIF); T.register("serif-i", buf("NotoSerif-Italic.ttf")); T.register("sans-r", SANS);
  const asked = [];
  T.setFetcher((u) => { asked.push(u); return Promise.resolve(u === "u/didot-r" ? SANS : null); });
  try {
    assert.equal(T.registerFamily("fs_only_r", { urls: { r: ["u/didot-r"], i: [], b: [], bi: [] }, fallback: "serif", only: 1 }), true);
    await T.load(["fs_only_r-r", "fs_only_r-i"]);
    assert.ok(T.isLoaded("fs_only_r-r"));
    assert.equal(T.isLoaded("fs_only_r-i"), false);
    assert.deepEqual(asked, ["u/didot-r"], "no request for a face it does not have");
    const w = (k) => T.measure(k, "Αγάπη και θάλασσα", 12);
    assert.ok(Math.abs(w("fs_only_r-i") - w("serif-i")) < 1e-9, "italic measured as the fallback's italic");
    assert.ok(Math.abs(w("fs_only_r-r") - w("sans-r")) < 1e-9);
    // a family without only keeps the old way (a missing face is its regular one)
    T.registerFamily("fs_old_way", { urls: { r: ["u/didot-r"] }, fallback: "serif" });
    await T.load(["fs_old_way-i"]);
    assert.ok(T.isLoaded("fs_old_way-i"));
  } finally { T.setFetcher(null); }
  // designkit/fonts.js marks GFS Didot so
  assert.match(read("designkit/fonts.js"), /FS_ONLY = \{ fs_gfs_didot: \["r"\] \}/);
});
