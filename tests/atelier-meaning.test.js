// Search by meaning in Atelier (wave ATM-1, the Canva-level plan wave
// 2): atelier/meaning.js on the shell's model (semantic.js), the texts
// it reads of templates, icons and pack items, and the pack vectors
// made ahead (designkit/packs.js vectors, oros-models make-e5.js).
// With OROS_MODELS=<koulaxizis/oros-models checkout> the mirror's .e5
// files are checked against the catalog too. The model itself runs in
// the E2E (Chromium), not here.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const PK = require(path.join(ROOT, "designkit/packs.js"));
const CORE = require(path.join(ROOT, "semantic-core.js"));

test("semantic.js works from an app folder and lends its model without turning the shell's switch on", () => {
  const sem = read("semantic.js");
  assert.match(sem, /var BASE = /);
  assert.match(sem, /url: BASE \+ "vendor\/ort\/ort\.wasm\.min\.js"/);
  assert.match(sem, /fetch\(BASE \+ "semantic-core\.js"/);
  assert.match(sem, /if \(!\(opt && opt\.quiet\)\) setOn\(true\)/);
  assert.match(sem, /passages: passagesOf, query: queryOf, rank: CORE\.rank, hash: CORE\.hash/);
  // the folder rule: only "../" steps in front of semantic.js count
  const re = /^((?:\.\.\/)+)semantic\.js(?:[?#]|$)/;
  assert.equal(re.exec("../semantic.js?v=1")[1], "../");
  assert.equal(re.exec("semantic.js?v=1"), null);
  assert.equal(re.exec("https://x.org/semantic.js"), null);
});

test("Atelier loads the engine only when searching, keeps its own index local and in the factory reset", () => {
  const m = read("atelier/meaning.js"), html = read("atelier/index.html"), shell = read("shell.js");
  assert.match(html, /<script src="meaning\.js\?v=/);
  assert.ok(!/semantic\.js/.test(html), "the engine is not loaded with the page");
  assert.match(m, /script\("\.\.\/semantic\.js"\)/);
  assert.match(m, /M\.install\(function \(p\) \{ dl\.p = p; \}, null, \{ quiet: true \}\)/);
  assert.match(m, /DB_NAME = "oros-atelier-meaning"/);
  assert.match(shell, /"oros-atelier-meaning", "oros-packs"/);
  assert.doesNotMatch(m, /innerHTML\s*=\s*[^"\s]/, "no markup from texts");
  assert.doesNotMatch(m, /fetch\(/, "nothing is sent: only the engine fetches its model");
});

test("strings in English and Greek, and the three searches use it", () => {
  const m = read("atelier/meaning.js");
  const keys = m.match(/"mn\.[a-zA-Z]+":/g).map((k) => k.slice(1, -2));
  new Set(keys).forEach((k) => assert.strictEqual(keys.filter((x) => x === k).length, 2, "EN and EL: " + k));
  assert.match(read("atelier/core.js"), /AT\.meaning\.block\(host, st\.q,/);
  assert.match(read("atelier/panels.js"), /AT\.meaning\.block\(host, iconQuery,/);
  assert.match(read("atelier/packs.js"), /AT\.meaning\.block\(host, st\.q,/);
  assert.match(read("atelier/packs.js"), /PK\.vectors\(id\)/);
});

test("the texts read: an item's name and words, the same formula as make-e5.js", () => {
  const packs = read("atelier/packs.js"), panels = read("atelier/panels.js"), core = read("atelier/core.js");
  assert.match(packs, /return \[String\(item\[0\]\)\.replace\(\/-\/g, " "\), item\[2\]\]\.filter\(Boolean\)\.join\("\. "\);/);
  assert.match(panels, /return \[e\[0\]\.replace\(\/-\/g, " "\), e\[2\], e\[3\]\]\.filter\(Boolean\)\.join\("\. "\);/);
  assert.match(core, /\[tpl\.en, tpl\.el, c\[1\], c\[2\], tpl\.tags \? tpl\.tags\.en : "", tpl\.tags \? tpl\.tags\.el : ""\]/);
  if (process.env.OROS_MODELS) {
    const mk = fs.readFileSync(path.join(process.env.OROS_MODELS, "assets/make-e5.js"), "utf8");
    assert.match(mk, /return \[String\(item\[0\]\)\.replace\(\/-\/g, " "\), item\[2\]\]\.filter\(Boolean\)\.join\("\. "\);/);
  }
});

test("pack vectors: pinned per pack, one 384-byte vector an item", () => {
  Object.keys(PK.PACKS).forEach((id) => {
    const P = PK.PACKS[id];
    if (!P.e5) return;
    assert.equal(P.e5.file, id + ".e5");
    assert.match(P.e5.sha, /^[0-9a-f]{64}$/);
    assert.equal(P.e5.size, P.count * 384, id);
  });
  assert.equal(typeof PK.vectors, "function");
  const src = read("designkit/packs.js");
  assert.match(src, /buf\.byteLength !== E\.size \|\| E\.size !== P\.count \* 384/);
  assert.match(src, /h !== E\.sha/);
});

test("mirror .e5 files match the catalog (OROS_MODELS checkout)", { skip: !process.env.OROS_MODELS }, () => {
  const dir = path.join(process.env.OROS_MODELS, "assets");
  const idx = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
  Object.keys(PK.PACKS).forEach((id) => {
    const P = PK.PACKS[id];
    assert.ok(P.e5, id + " has vectors");
    assert.deepEqual(idx.packs[id].e5, P.e5, id);
    const buf = fs.readFileSync(path.join(dir, P.e5.file));
    assert.equal(buf.length, P.e5.size);
    assert.equal(crypto.createHash("sha256").update(buf).digest("hex"), P.e5.sha);
    // packed like semantic-core.pack: the largest number of each vector is ±127
    const v = new Int8Array(buf.buffer, buf.byteOffset, 384);
    assert.equal(Math.max(...Array.from(v, Math.abs)), 127);
  });
});

test("ranking packed vectors: the closest text first (semantic-core.rank)", () => {
  const a = new Float32Array(384), b = new Float32Array(384), c = new Float32Array(384);
  a[0] = 1; b[0] = 0.9; b[1] = 0.1; c[1] = 1;
  const out = CORE.rank(a, [{ k: "near", v: [CORE.pack(b)] }, { k: "far", v: [CORE.pack(c)] }], { max: 48, spread: 0.07, floor: 0.5 });
  assert.deepEqual(out.map((x) => x.k), ["near"]);
});
