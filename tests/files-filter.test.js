// L7 FILTER (Chris 2026-12-12, «L1–L9 after F1–F4»): filter the open
// folder by name pattern and kind; select shown, invert.
// Run: node --test tests/
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const C = require("../files/files-core.js");

const ROOT = path.join(__dirname, "..");
const SRC = fs.readFileSync(path.join(ROOT, "files", "files.js"), "utf8");

test("patterns: wildcards, parts, case and accents", () => {
  assert.equal(C.globMatch("*.JPG", "img_1.jpg"), true);
  assert.equal(C.globMatch("img_?.jpg", "IMG_1.jpg"), true);
  assert.equal(C.globMatch("img_?.jpg", "IMG_12.jpg"), false);
  assert.equal(C.globMatch("ταξ", "Ταξίδι.pdf"), true, "accents and case ignored");
  assert.equal(C.globMatch("*.pdf; *.txt", "a.txt"), true);
  assert.equal(C.globMatch("*.pdf, *.txt", "a.mp3"), false);
  assert.equal(C.globMatch("a.b", "axb"), false, "a dot is a dot");
  assert.equal(C.globMatch("(1)", "photo (1).jpg"), true);
  assert.equal(C.globMatch("", "x"), true);
  assert.equal(C.globMatch(" ; ", "x"), true);
});

test("kinds and the filtered list", () => {
  assert.equal(C.kindOf("a.JPG"), "image");
  assert.equal(C.kindOf("a.flac"), "audio");
  assert.equal(C.kindOf("a.mkv"), "video");
  assert.equal(C.kindOf("a.rpp"), "doc");
  assert.equal(C.kindOf("a.7z"), "archive");
  assert.equal(C.kindOf("a.xyz"), "other");
  assert.equal(C.kindOf("Music", true), "folder");
  const list = [{ name: "a.jpg" }, { name: "b.mp3" }, { name: "Photos", dir: true }, { name: "ckDesktop", dir: true, disp: "Υπολογιστής" }];
  assert.deepEqual(C.filterEntries(list, { kind: "audio" }).map((e) => e.name), ["b.mp3"]);
  assert.deepEqual(C.filterEntries(list, { q: "*.jpg" }).map((e) => e.name), ["a.jpg"]);
  assert.deepEqual(C.filterEntries(list, { q: "υπολ" }).map((e) => e.name), ["ckDesktop"], "shown names count");
  assert.deepEqual(C.filterEntries(list, { q: "ckdesk", kind: "folder" }).map((e) => e.name), ["ckDesktop"], "real names too");
  assert.equal(C.filterEntries(list, {}).length, 4);
});

test("wired: refresh filters, selection pruned, keys, reset on navigate, DE strings", () => {
  assert.match(SRC, /if \(filtActive\(\)\) sorted = CORE\.filterEntries\(sorted, filt\);/);
  assert.match(SRC, /if \(!shownP\[sp\]\) delete selectedPaths\[sp\]/);
  assert.match(SRC, /tabNote\(path\);\s*filtReset\(\);/);
  assert.match(SRC, /fk\(e, "filter"\)/);
  assert.match(SRC, /!e\.shiftKey && k === "s"/);
  assert.match(SRC, /e\.shiftKey && k === "i"/);
  const de = fs.readFileSync(path.join(ROOT, "i18n", "de", "files.js"), "utf8");
  for (const k of new Set([...SRC.matchAll(/"(filter\.[a-zA-Z]+)":/g)].map((m) => m[1]).concat(["kb.filter"]))) assert.ok(de.includes('"' + k + '"'), k);
});
