// Atelier → Canva-level plan, wave 5 part 1: Enlarge with AI and the
// photo's description (PAI-1).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PA = require(path.join(ROOT, "atelier/photoai.js"));
const U = require(path.join(ROOT, "photolab/upscale.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("fit: the factor a picture can get on this device", () => {
  assert.deepEqual(PA.fit(1000, 800, 2), { k: 2, w: 2000, h: 1600 });
  assert.deepEqual(PA.fit(1000, 800, 4), { k: 4, w: 4000, h: 3200 });
  assert.deepEqual(PA.fit(3000, 2000, 4), { k: 2.73, w: 8190, h: 5460 });
  assert.equal(PA.fit(8000, 6000, 2), null, "already as large as allowed");
  assert.deepEqual(PA.fit(3000, 1000, 4, PA.PHONE_LIMIT), { k: 1.37, w: 4110, h: 1370 });
  assert.ok(PA.fit(3000, 1000, 4, PA.PHONE_LIMIT).w <= PA.PHONE_LIMIT * 1.01);
  // the worker takes any factor between 1 and 4
  assert.ok(U.factor(2.73) && U.factor(1.37));
});

test("description: one clean line, read from ext.alt", () => {
  assert.equal(PA.cleanAlt("  A child\n flying   a kite "), "A child flying a kite");
  assert.equal(PA.cleanAlt("x".repeat(1200)).length, 1000);
  assert.equal(PA.altOf({ ext: { alt: "A kite" } }), "A kite");
  assert.equal(PA.altOf({}), "");
  assert.equal(PA.altOf({ ext: { alt: 5 } }), "");
});

test("the web page reads a described photo out, hides one without", () => {
  const W = read("atelier/webout.js");
  assert.ok(W.includes('role="img"\' + at("aria-label", alt)'));
  assert.ok(W.includes("function altOf(it)"));
});

test("wiring: Photo Lab's model and worker, Remove background's runtime, caption flow", () => {
  const s = read("atelier/photoai.js");
  assert.ok(s.includes('new Worker("../photolab/upscale-worker.js"'));
  assert.ok(s.includes('script("../photolab/upscale.js")'));
  assert.ok(s.includes("CUT.filesOf(S, MODEL_MB"));
  assert.ok(s.includes("delete s.model"), "Remove background's own model is not downloaded");
  assert.ok(s.includes('script("../caption/ui.js")') && s.includes('task: "short", confirm: askYes'));
  const html = read("atelier/index.html");
  assert.ok(html.indexOf('src="photoai.js?') > html.indexOf('src="chat.js?'));
  const ai = read("atelier/ai.js");
  assert.ok(ai.includes("AT.photoAI.enlarge(one.id)") && ai.includes("AT.photoAI.altBox(body, one)"));
  assert.ok(read("atelier/check.js").includes('f.k === "lowres" && AT.photoAI'));
  const en = s.slice(s.indexOf("en: {"), s.indexOf("el: {")), el = s.slice(s.indexOf("el: {"), s.indexOf("AT.addStrings"));
  const keys = (x) => (x.match(/"(pa\.[a-zA-Z0-9]+)":/g) || []).sort();
  assert.ok(keys(en).length > 15);
  assert.deepEqual(keys(el), keys(en));
  assert.ok(read("atelier/help.en.txt").includes("**Enlarge with AI.**") && read("atelier/help.el.txt").includes("**Μεγέθυνση με AI.**"));
  assert.ok(read("OROS_BIBLE.md").includes("PAI-1 · Enlarge with AI and the photo's description"));
});
