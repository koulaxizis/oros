// Search your photos and Find similar in Atelier (wave ATM-2, the
// Canva-level plan wave 2): atelier/photomeaning.js on Files' CLIP
// (files/clip.js), Greek through the translation engine, the index next
// to meaning.js's and the ≈ button of Uploads. CLIP itself runs in the
// E2E (Chromium, real photos), not here.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const CORE = require(path.join(ROOT, "files/clip-core.js"));

test("clip.js starts its worker from its own folder, so Atelier can load it", () => {
  const clip = read("files/clip.js");
  assert.match(clip, /worker = new Worker\(WORKER \+ SELF_V\)/);
  const m = /var WORKER = \(function \(\) \{([\s\S]*?)\}\)\(\);/.exec(clip);
  assert.ok(m, "WORKER");
  const run = (src) => vm.runInNewContext("(function () {" + m[1] + "})()", { document: { currentScript: src == null ? null : { src } } });
  assert.equal(run("https://useoros.online/files/clip.js?v=10.87.00"), "https://useoros.online/files/clip-worker.js");
  assert.equal(run("http://127.0.0.1:8000/files/clip.js"), "http://127.0.0.1:8000/files/clip-worker.js");
  assert.equal(run(null), "clip-worker.js", "no script element: next to the page, as before");
});

test("Atelier loads CLIP and the translator only when searching, and keeps its index local", () => {
  const p = read("atelier/photomeaning.js"), html = read("atelier/index.html"), shell = read("shell.js");
  assert.match(html, /<script src="meaning\.js\?v=[^"]+"><\/script>\s*<script src="photomeaning\.js\?v=/);
  assert.ok(!/clip\.js|clip-core\.js|translate\/engine\.js/.test(html), "nothing loaded with the page");
  assert.match(p, /script\("\.\.\/files\/clip-core\.js"\)/);
  assert.match(p, /script\("\.\.\/files\/clip\.js"\)/);
  assert.match(p, /script\("\.\.\/translate\/engine\.js"\)/);
  assert.match(p, /DB_NAME = "oros-atelier-meaning"/);
  assert.match(shell, /"oros-atelier-meaning"/, "factory reset");
  assert.match(p, /return "c\|" \+ C\.VER \+ "\|"/, "keyed by the model version and the picture id");
  assert.match(p, /c\.value\.length === 512/);
  assert.match(read("atelier/meaning.js"), /c\.value\.length === 384/, "meaning.js leaves the CLIP vectors alone");
  assert.doesNotMatch(p, /innerHTML\s*=\s*[^"\s]/, "no markup from texts");
  assert.doesNotMatch(p, /fetch\(/, "nothing is sent: only the engines fetch their models");
});

test("only pictures on this device are looked at, and vectors of gone ones are dropped", () => {
  const p = read("atelier/photomeaning.js");
  assert.match(p, /!e\.dir && !e\.cloud && A\.ID_RE\.test\(e\.name \|\| ""\)/);
  assert.match(p, /F\.ls\(A\.FOLDER\)/);
  assert.match(p, /if \(!here\[id\]\) gone\.push\(id\)/);
  assert.match(p, /if \(!ids\) \{ ix\.ids = ix\.ids \|\| \[\]; return; \}/, "an unreadable folder drops nothing");
  assert.match(p, /if \(ix\.job \|\| ix\.fresh\) return/, "one pass per drawing of Uploads");
});

test("Greek is put into English first, and a failed translation is tried again", () => {
  const p = read("atelier/photomeaning.js");
  assert.match(p, /tr\.translate\(q, \{ from: "el", to: "en", engine: "bergamot" \}\)/);
  assert.match(p, /if \(!en\.failed\) qCache = /);
  assert.match(p, /if \(!ok \|\| dl\.busy\) \{ offer\(box, draw\)/, "no search while the Greek model is still coming");
  const g = new RegExp(/var GREEK = \/(.*)\/;/.exec(p)[1]);
  assert.ok(g.test("σκύλος στην παραλία") && g.test("ἀγάπη") && !g.test("dog on the beach"));
});

test("Find similar: a near photo passes, an unrelated one does not", () => {
  const p = read("atelier/photomeaning.js");
  const o = /rank\(q, items, (\{ min: [\d.]+, spread: [\d.]+, max: \d+ \})\)/.exec(p);
  assert.ok(o, "similar options");
  const opts = vm.runInNewContext("(" + o[1] + ")");
  // unit vectors with a chosen cosine to the first axis
  const D = 512, at = (c) => { const v = new Float32Array(D); v[0] = c; v[1] = Math.sqrt(1 - c * c); return CORE.pack(v); };
  const q = new Float32Array(D); q[0] = 1;
  const hits = CORE.rank(q, [{ k: "dog2", v: at(0.72) }, { k: "cat", v: at(0.67) }, { k: "city", v: at(0.45) }], opts).map((x) => x.k);
  assert.deepEqual(hits, ["dog2", "cat"]);
});

test("strings in English and Greek, the Uploads part and the ≈ button", () => {
  const p = read("atelier/photomeaning.js"), panels = read("atelier/panels.js");
  const keys = p.match(/"pm\.[a-zA-Z]+":/g).map((k) => k.slice(1, -2));
  new Set(keys).forEach((k) => assert.strictEqual(keys.filter((x) => x === k).length, 2, "EN and EL: " + k));
  assert.match(panels, /PM\.block\(pmHost, upTile\)/);
  assert.match(panels, /if \(!PM \|\| !A\.ID_RE\.test\(id\)\) return b;/, "videos get no ≈");
  assert.match(panels, /cell\.appendChild\(PM\.simButton\(id\)\)/);
  assert.match(p, /b\.setAttribute\("aria-label", t\("pm\.sim"\)\)/);
  assert.match(p, /addEventListener\("click", function \(\) \{ similar\(id\); \}\)/);
  assert.match(read("atelier/atelier.css"), /\.up-sim \{/);
  assert.match(read("atelier/help.en.txt"), /\*\*Search your photos\.\*\*/);
  assert.match(read("atelier/help.el.txt"), /\*\*Ψάξε στις φωτογραφίες σου\.\*\*/);
});
