// L4 BATCH RENAME (Chris 2026-12-12, «L1–L9 after F1–F4»): rename several
// items at once (replace, add, number, change case) with a live list;
// conflicts stop it, rings go through a temporary name, one Undo.
// Run: node --test tests/
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const C = require("../files/files-core.js");

const ROOT = path.join(__dirname, "..");
const SRC = fs.readFileSync(path.join(ROOT, "files", "files.js"), "utf8");

test("new names: replace, add, number, case, extension kept", () => {
  const rep = { mode: "replace", find: "img", repl: "Photo", keepExt: true };
  assert.equal(C.batchName("IMG_001.JPG", false, rep, 0), "Photo_001.JPG");
  assert.equal(C.batchName("img.img", false, rep, 0), "Photo.img", "the extension stays");
  assert.equal(C.batchName("IMG_1.jpg", false, { ...rep, matchCase: true }, 0), "IMG_1.jpg");
  assert.equal(C.batchName("a.b", false, { mode: "replace", find: ".", repl: "$&", keepExt: false }, 0), "a$&b", "plain text, no patterns");
  assert.equal(C.batchName("note.txt", false, { mode: "add", text: "2026 ", where: "start", keepExt: true }, 0), "2026 note.txt");
  assert.equal(C.batchName("Folder.v2", true, { mode: "add", text: "-old", where: "end", keepExt: true }, 0), "Folder.v2-old", "folders have no extension");
  const num = { mode: "number", tpl: "Ταξίδι {n}", start: 1, pad: 2, keepExt: true };
  assert.equal(C.batchName("x.jpg", false, num, 4), "Ταξίδι 05.jpg");
  assert.equal(C.batchName("x.jpg", false, { mode: "number", tpl: "{name} {n}", start: 1, pad: 1, keepExt: true }, 0), "x 1.jpg");
  assert.equal(C.batchName("x.jpg", false, { mode: "number", tpl: "Trip", start: 7, pad: 1, keepExt: true }, 0), "Trip 7.jpg");
  assert.equal(C.batchName("hello world-foo.TXT", false, { mode: "case", caseKind: "title", keepExt: true }, 0), "Hello World-Foo.TXT");
  assert.equal(C.batchName("ΚΑΛΗΜΕΡΑ ΣΑΣ.txt", false, { mode: "case", caseKind: "lower", keepExt: true }, 0), "καλημερα σας.txt");
  assert.equal(C.batchName("a.txt", false, { mode: "case", caseKind: "upper", keepExt: false }, 0), "A.TXT");
  assert.equal(C.batchName("a.txt", false, { mode: "replace", find: "" }, 0), "a.txt");
});

test("conflicts: not allowed, twice, taken; names freed by the batch are free", () => {
  const items = [{ dir: "/d", name: "a" }, { dir: "/d", name: "b" }, { dir: "/d", name: "c" }];
  assert.deepEqual(C.batchCheck(items, ["x", "X", "c"], { "/d": [] }), ["dup", "dup", "same"], "case-blind twice");
  assert.deepEqual(C.batchCheck(items, ["z", "b2", "a/b"], { "/d": ["Z"] }, /[\\/]/), ["taken", "ok", "bad"]);
  assert.deepEqual(C.batchCheck(items, ["b", "c", "d"], { "/d": [] }), ["ok", "ok", "ok"], "a chain is fine");
  assert.deepEqual(C.batchCheck(items, ["c", "b", "c"], { "/d": [] }), ["taken", "same", "same"], "an item that stays keeps its name");
  assert.deepEqual(C.batchCheck([{ dir: "/d", name: "a" }], ["A"], { "/d": [] }), ["ok"], "own case change");
  assert.deepEqual(C.batchCheck([{ dir: "/x", name: "a" }, { dir: "/y", name: "b" }], ["n", "n"], {}), ["ok", "ok"], "other folders");
  assert.deepEqual(C.batchCheck([{ dir: "/r", name: "a" }], [".trash"], {}, null, (d, n) => d === "/r" && n === ".trash"), ["bad"]);
});

test("steps: chains in order, rings through a temporary name, undo unwinds", () => {
  assert.deepEqual(C.batchSteps([["/d/p3", "/d/p2"], ["/d/p4", "/d/p3"]]), [["/d/p3", "/d/p2"], ["/d/p4", "/d/p3"]]);
  assert.deepEqual(C.batchSteps([["/d/p4", "/d/p3"], ["/d/p3", "/d/p2"]]), [["/d/p3", "/d/p2"], ["/d/p4", "/d/p3"]]);
  const ring = C.batchSteps([["/d/a", "/d/b"], ["/d/b", "/d/a"]]);
  assert.equal(ring.length, 3);
  assert.match(ring[0][1], /^\/d\/\.oros-rename-.*-a$/);
  // simulate the moves and the undo on a set of names
  const run = (steps, set) => { for (const [f, t] of steps) { assert.ok(set.has(f) && !set.has(t), f + "→" + t); set.delete(f); set.add(t); } return set; };
  const s = run(ring, new Set(["/d/a", "/d/b"]));
  assert.deepEqual([...s].sort(), ["/d/a", "/d/b"]);
  run(C.undoPairs(ring), s);
  assert.deepEqual(C.batchSteps([["/d/a", "/d/A"]]), [["/d/a", "/d/A"]], "case change in place");
});

test("wired: Rename with several items, row menu, one Undo, DE strings", () => {
  assert.match(SRC, /if \(selectionCount\(\) > 1\) batchOpen\(\); else openNameDialog\("rename"\)/);
  assert.match(SRC, /many \? "batch\.menu" : "menu\.rename"/);
  assert.match(SRC, /\$\("rename"\)\.disabled = \(n < 1/);
  assert.match(SRC, /undoNote\(failed \? tfmt\("batch\.part"[\s\S]{0,80}\{ k: "mv", pairs: done \}/);
  assert.match(SRC, /opStart\("rename"/);
  const de = fs.readFileSync(path.join(ROOT, "i18n", "de", "files.js"), "utf8");
  const keys = [...SRC.matchAll(/"(batch\.[a-zA-Z0-9]+)":/g)].map((m) => m[1]);
  assert.ok(keys.length >= 30);
  for (const k of new Set(keys.concat(["ops.rename"]))) assert.ok(de.includes('"' + k + '"'), k);
});
