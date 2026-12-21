// PACKS-1 (ΑΥΤ-2): everything for use without internet in one click.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const P = require("../packs.js");
const D = JSON.parse(read("packs.json"));

test("packs.json: each pack has a name and text in three languages, real apps and files", () => {
  const ids = new Set();
  assert.ok(D.packs.length >= 7);
  for (const p of D.packs) {
    assert.match(p.id, /^[a-z][a-z0-9-]+$/);
    assert.ok(!ids.has(p.id), p.id); ids.add(p.id);
    for (const l of ["en", "el", "de"]) { assert.ok(p.name[l], p.id + " name " + l); assert.ok(p.what[l], p.id + " what " + l); }
    for (const a of p.apps) assert.ok(fs.existsSync(path.join(ROOT, a, "index.html")), p.id + ": app " + a);
    for (const m of ["vision", "large"]) for (const id of p[m] || []) assert.match(id, /^[a-z0-9][a-z0-9._-]+$/);
    for (const pair of p.translate || []) assert.match(pair, /^[a-z]{2}-[a-z]{2}$/);
    assert.ok((p.vision || []).length + (p.large || []).length + (p.translate || []).length + (p.local || []).length + (p.hosted || []).length > 0, p.id);
    for (const h of p.hosted || []) { assert.ok(D.mirrors[h.m], p.id + ": mirror " + h.m); assert.match(h.p, /^[a-z0-9][a-z0-9._\/-]+$/); assert.ok(!h.p.includes("..")); assert.ok(h.size > 0); assert.match(h.sha, /^[0-9a-f]{64}$/); }
  }
  for (const m of Object.values(D.mirrors)) assert.match(m, /^https:\/\/koulaxizis\.github\.io\/oros-(models(-vision|-large)?|tools)\/([a-z]+\/)?$/);
});

test("packs.json: local files match the files (else run node .github/scripts/packs.js)", () => {
  for (const p of D.packs) for (const l of p.local || []) {
    assert.match(l.p, /^vendor\/(ort|tesseract|bergamot)\//, l.p);
    const b = fs.readFileSync(path.join(ROOT, l.p));
    assert.equal(l.size, b.length, l.p + ": run node .github/scripts/packs.js");
    assert.equal(l.sha, crypto.createHash("sha256").update(b).digest("hex"), l.p + ": run node .github/scripts/packs.js");
  }
});

const SHA = "a".repeat(64), SHB = "b".repeat(64);
const IDX = {
  vision: { models: {
    m1: { files: { "onnx/a.onnx": { size: 10, sha: SHA }, "big.bin": { size: 30, sha: SHB, parts: [{ size: 20, sha: SHA }, { size: 10, sha: SHB }] },
                   "../evil": { size: 1, sha: SHA }, "/abs": { size: 1, sha: SHA } } },
    "bad/id": { files: { "x": { size: 1, sha: SHA } } }
  } },
  large: { models: { m2: { files: { "w.onnx": { size: 5, sha: SHA } } } } },
  translate: { pairs: { "el-en": { folder: "spring-2024_X", files: { model: { n: "model.elen.bin", gz: 7, size: 9, sha: SHA } } } } }
};
const MIR = { vision: "https://v.test/", large: "https://l.test/", translate: "https://t.test/translate/" };

test("plan: mirror files, parts, translation .gz and local files; nothing outside the folders", () => {
  const files = P.plan({ vision: ["m1", "bad/id", "nope"], large: ["m2"], translate: ["el-en", "xx"], local: [{ p: "vendor/ort/a.wasm", size: 4, sha: SHA }, { p: "../x", size: 1 }, { p: "app.js", size: 1 }] },
    IDX, "https://site.test/", MIR);
  assert.deepEqual(files.map((f) => f.url), [
    "https://v.test/m1/onnx/a.onnx", "https://v.test/m1/big.bin.part00", "https://v.test/m1/big.bin.part01",
    "https://l.test/m2/w.onnx", "https://t.test/translate/el-en/spring-2024_X/model.elen.bin.gz", "https://site.test/vendor/ort/a.wasm"]);
  assert.deepEqual(files.map((f) => f.size), [10, 20, 10, 5, 7, 4]);
  assert.equal(files[4].sha, null);
  assert.equal(files[1].sha, SHA);
  assert.deepEqual(P.plan({ vision: ["m1"] }, {}, "https://site.test/", MIR), []);
});

test("all() keeps one copy of a shared file; status counts what is kept", () => {
  const a = [{ url: "u1", size: 10 }, { url: "u2", size: 5 }], b = [{ url: "u2", size: 5 }, { url: "u3", size: 1 }];
  const u = P.all([a, b]);
  assert.deepEqual(u.map((f) => f.url), ["u1", "u2", "u3"]);
  assert.deepEqual(P.status(u, new Set(["u2"])), { n: 3, have: 1, bytes: 16, haveBytes: 5 });
  assert.equal(P.key("https://x/a.js?v=1#h"), "https://x/a.js");
  assert.equal(P.partUrl("u", 3), "u.part03");
});

test("packs.js stores only checked files and runs nothing it downloads", () => {
  const src = read("packs.js");
  assert.ok(!/\beval\(|new Function|importScripts|innerHTML/.test(src));
  assert.match(src, /buf\.byteLength !== f\.size/);
  assert.match(src, /h !== f\.sha/);
  assert.match(src, /"X-Oros-Sha": mark\(f\)/);
  assert.match(src, /packs-index\//, "the mirrors' index copies live under keys no app asks for");
});

test("sw.js answers kept files first, keeps the cache across releases, and checks vendor files against packs.json", () => {
  const sw = read("sw.js");
  assert.match(sw, /var PACK_CACHE = "oros-packs";/);
  assert.match(sw, /STATUS_CACHE, PACK_CACHE\];/);
  assert.ok(sw.indexOf("if (packFetch(event, request, url)) return;") < sw.indexOf("if (isTileHost(url.hostname)) {\n    event.respondWith"));
  assert.match(sw, /packLocal\.get\(key\) === mk/);
  assert.match(sw, /m\.t === "oros-packs-changed"/);
});

test("Settings › Tools › Without internet: three languages, text only, a tap downloads", () => {
  const src = read("settings/tools.js");
  const vm = require("node:vm");
  const w = {};
  vm.runInNewContext(src, { window: w, document: {}, navigator: {}, Promise, JSON });
  const S = w.SettingsTools.STRINGS;
  const ks = Object.keys(S.en).filter((k) => k.startsWith("tl.off")).sort();
  assert.ok(ks.length > 20);
  assert.deepEqual(Object.keys(S.el).filter((k) => k.startsWith("tl.off")).sort(), ks);
  let de = null;
  new Function("orosPack", read("i18n/de/settings.js"))((c, a, t) => { de = t; });
  ks.forEach((k) => assert.ok(de[k], "de: " + k));
  assert.ok(!/innerHTML/.test(src));
  assert.match(src, /offGet\(ctx, \[p\.id\]\)/);
  assert.match(read("settings/settings.js"), /openHelpTopic: openHelpTopic, act: act \}/);
});

test("the shell refreshes kept packs once a day, only where packs were kept", () => {
  const sh = read("shell.js");
  const i = sh.indexOf("PACKS-1 (ΑΥΤ-2)");
  assert.ok(i > 0);
  const part = sh.slice(i, i + 900);
  assert.match(part, /getItem\("oros-packs-kept"\)/);
  assert.match(part, /DAY_MS/);
  assert.match(part, /navigator\.onLine/);
});

test("on orOS Portable / USB the files live once on the stick and sw.js reads them from the launcher", () => {
  const src = read("packs.js"), sw = read("sw.js");
  assert.match(src, /__oros-portable/);
  assert.match(src, /"X-Oros-Where": "stick"/);
  assert.match(src, /stickCall\("get", \{ files: list \}\)/);
  assert.match(src, /h !== "localhost" && h !== "127\.0\.0\.1"/, "only the launcher's own address asks the launcher");
  assert.match(sw, /hit\.headers\.get\("X-Oros-Where"\) === "stick"/);
  assert.match(sw, /"\/__oros\/packs\/f\/" \+ key\.replace/);
});
