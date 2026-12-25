// Atelier wave 6 (Canva-level plan): graphics made by orOS (GFX-1)
// and videos / sounds from open libraries in Sources (MEDIA-AV).
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const G = require("../atelier/graphics.js");
const SVG = require("../layout/svgin.js");
const SIN = require("../atelier/svgin.js");

function table(src, name) {
  const i = src.indexOf("  var " + name + " = {"), j = src.indexOf("\n  };\n", i);
  return new Function("return " + src.slice(i + ("  var " + name + " = ").length, j + 4).replace(/;\s*$/, ""))();
}

test("every graphic is well-formed SVG that becomes shapes with nothing left out", () => {
  assert.ok(G.LIST.length >= 35);
  const ids = new Set();
  G.LIST.forEach(([id, group]) => {
    assert.ok(!ids.has(id), "one id once: " + id); ids.add(id);
    assert.ok(G.GROUPS.includes(group), id);
    const s = G.make(id);
    assert.match(s, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d+" height="\d+" viewBox="0 0 \d+ \d+">/, id);
    assert.doesNotMatch(s, /<script|href|on\w+=|NaN|undefined|Infinity/i, id);
    // no attribute twice on one element (a browser refuses such an SVG)
    (s.match(/<[a-z]+ [^>]*>/g) || []).forEach((tag) => {
      const names = (tag.match(/ ([a-z-]+)="/g) || []).map((x) => x.trim());
      assert.strictEqual(new Set(names).size, names.length, id + ": " + tag.slice(0, 60));
    });
    const pg = SVG.parse(s);
    assert.ok(pg && pg.items.length, id);
    const r = SIN.toSpecs(pg, { x: 0, y: 0, w: 100, h: 100 });
    assert.ok(r && r.specs.length, id);
    assert.strictEqual(r.skipped, 0, id);
    assert.strictEqual(G.make(id), s, "the same graphic every time: " + id);
  });
  G.GROUPS.forEach((g) => assert.ok(G.LIST.some((x) => x[1] === g), g));
  assert.strictEqual(G.make("nothing"), "");
});

test("graphics are sized for the page", () => {
  assert.strictEqual(G.sizeFor("pattern-dots", 1080, 1920), 1920);
  assert.strictEqual(G.sizeFor("frame-thin", 1000, 800), 720);
  assert.strictEqual(G.sizeFor("divider-wave", 1000, 800), 700);
  assert.ok(G.sizeFor("badge-seal", 1000, 1000) < 500);
  assert.strictEqual(G.sizeFor("nothing", 1000, 1000), 0);
});

test("graphics strings: both languages, a name for every Greek motif and group", () => {
  const src = fs.readFileSync(path.join(ROOT, "atelier/graphics.js"), "utf8");
  const STR = table(src, "STR");
  assert.deepStrictEqual(Object.keys(STR.el).sort(), Object.keys(STR.en).sort());
  G.GROUPS.forEach((g) => assert.ok("gx.g." + g in STR.en, g));
  G.LIST.filter((g) => g[1] === "greek").forEach((g) => assert.ok("gx.n." + g[0] in STR.en, g[0]));
  [...src.matchAll(/\bt\("([a-z0-9.]+)"\)/g)].forEach((m) => assert.ok(m[1] in STR.en, m[1]));
  const panels = fs.readFileSync(path.join(ROOT, "atelier/panels.js"), "utf8");
  assert.match(panels, /AT\.graphics\.section\(body, sec\)/);
  const html = fs.readFileSync(path.join(ROOT, "atelier/index.html"), "utf8");
  assert.match(html, /<script src="graphics\.js\?v=/);
});

test("Sources: videos and sounds, ideas in both languages, sounds keep their credit", () => {
  const src = fs.readFileSync(path.join(ROOT, "atelier/sources.js"), "utf8");
  const STR = table(src, "STR");
  const TOPICS = table(src, "TOPICS");
  assert.deepStrictEqual(Object.keys(STR.el).sort(), Object.keys(STR.en).sort());
  assert.match(src, /var KINDS = \["photo", "illus", "icon", "video", "audio"\]/);
  Object.keys(TOPICS).forEach((k) => TOPICS[k].forEach((w) => {
    assert.match(w, /^[a-z ]+$/, "searched in English: " + w);
    assert.ok("src.tp." + w in STR.en, w);
  }));
  ["video", "audio"].forEach((k) => assert.ok("src.k." + k in STR.en, k));
  assert.match(src, /AT\.video\.addFile\(new File\(\[blob\]/);
  const video = fs.readFileSync(path.join(ROOT, "atelier/video.js"), "utf8");
  assert.match(video, /if \(cr\) it\.ax\.acr = cr; else delete it\.ax\.acr;/);
  // ax.js keeps a sound's credit on the background and lists it
  const AX = require("../atelier/ax.js");
  const MEDIA = require("../designkit/media.js");
  const cr = MEDIA.normCredit({ id: "openverse:au1", src: "openverse", kind: "audio", title: "Calm piano", author: "Test Player", lic: "cc0", licVer: "1.0", page: "https://openverse.org/audio/au1" });
  assert.ok(cr);
  const doc = AX.newDesign({ w: 1080, h: 1080 }, 1);
  const bg = doc.items.find((i) => i.ax && i.ax.bg);
  const n = AX.normAx(Object.assign({}, bg.ax, { au: "a".repeat(64) + ".mp3", acr: cr }), bg);
  assert.deepStrictEqual(n.acr, cr);
  assert.strictEqual(AX.normAx(Object.assign({}, bg.ax, { acr: cr }), bg).acr, undefined, "no sound, no sound credit");
  bg.ax = n;
  assert.ok(AX.credits(doc).some((c) => c.id === cr.id));
});
