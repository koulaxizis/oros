// SPACE-1 (Soffitta tools 5 + 2 = orOS P2): Files › Space and Free up space.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const S = require("../files/space-core.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

const files = [
  { p: "/internal/Music/a.mp3", s: 500 },
  { p: "/internal/Music/Live/b.flac", s: 2000 },
  { p: "/internal/Pictures/c.jpg", s: 300 },
  { p: "/internal/notes.txt", s: 10 },
  { p: "/internal2/x", s: 99999 },
  null, { p: 5 }
];

test("a level sums each folder's files, biggest first", () => {
  const t = S.tally(files, "/internal");
  assert.strictEqual(t.bytes, 2810);
  assert.strictEqual(t.files, 4);
  assert.deepStrictEqual(t.rows.map((r) => [r.name, r.dir, r.bytes, r.files]), [
    ["Music", true, 2500, 2], ["Pictures", true, 300, 1], ["notes.txt", false, 10, 1]
  ]);
  assert.strictEqual(t.rows[0].path, "/internal/Music");
  const m = S.tally(files, "/internal/Music/");
  assert.deepStrictEqual(m.rows.map((r) => r.name), ["Live", "a.mp3"]);
  assert.strictEqual(S.tally(files, "/nowhere").rows.length, 0);
});

test("biggest files, bars and what goes with a folder", () => {
  assert.deepStrictEqual(S.biggest(files, "/internal", 2).map((f) => f.s), [2000, 500]);
  assert.strictEqual(S.share(0, 100), 0);
  assert.strictEqual(S.share(1, 100000), 1);
  assert.strictEqual(S.share(50, 100), 50);
  assert.strictEqual(S.share(500, 100), 100);
  const left = S.without(files.filter(Boolean).filter((f) => typeof f.p === "string"), "/internal/Music");
  assert.deepStrictEqual(left.map((f) => f.p), ["/internal/Pictures/c.jpg", "/internal/notes.txt", "/internal2/x"]);
});

test("Free up space sends only known category ids", () => {
  assert.deepStrictEqual(JSON.parse(S.ask("scan", ["temp", "../etc", "temp", "browser", "C:\\Windows"], "r1")), { op: "scan", id: "r1", cats: ["temp", "browser"] });
  assert.deepStrictEqual(JSON.parse(S.ask("cats", ["temp"], "r2")), { op: "cats", id: "r2" });
});

test("answers are matched by id and checked", () => {
  assert.strictEqual(S.answer("{}", "a"), null);
  assert.strictEqual(S.answer("not json", "a"), null);
  assert.strictEqual(S.answer(JSON.stringify({ id: "b", ok: true }), "a"), null);
  assert.deepStrictEqual(S.answer(JSON.stringify({ id: "a", ok: true, cats: ["browser", "evil", "temp"] }), "a").cats, ["temp", "browser"]);
  const a = S.answer(JSON.stringify({ id: "a", ok: true, cats: [
    { id: "temp", files: 3, bytes: 300, skipped: -1, busy: ["firefox", "<img>"] },
    { id: "x", files: 1, bytes: 1 },
    { id: "trash", error: "unavailable" }
  ] }), "a");
  assert.deepStrictEqual(a.cats[0], { id: "temp", files: 3, bytes: 300, skipped: 0, busy: ["firefox"], error: false });
  assert.strictEqual(a.cats.length, 2);
  assert.strictEqual(a.cats[1].error, true);
  assert.deepStrictEqual(S.picked(a.cats, { temp: true, trash: true }), { files: 3, bytes: 300 });
});

test("defaults follow the shared spec: temp, thumbnails and crash reports on", () => {
  assert.deepStrictEqual(S.defaults(["temp", "thumbs", "trash", "crash", "shader", "browser", "x"]),
    { temp: true, thumbs: true, trash: false, crash: true, shader: false, browser: false });
});

test("Files loads Space on demand and writes no paths to the computer", () => {
  const f = read("files/files.js");
  assert.match(f, /var SPACE_SCRIPTS = \["space-core\.js", "space\.js"\];/);
  assert.match(f, /"OrosFilesSpace"\]/);
  assert.match(f, /mkItem\(SPACE_SVG, "menu\.space"/);
  const sp = read("files/space.js");
  assert.match(sp, /CORE\.ask\(op, cats, id\)/);
  for (const m of sp.matchAll(/innerHTML = ([^;]+);/g)) {      // only fixed icons, or emptying
    assert.ok(/^(""|ICON\.\w+|r\.dir \? ICON\.folder : ICON\.file|icon)$/.test(m[1]), m[1]);
  }
  assert.match(read("files/computer.js"), /ctx\.findSpace\(/);
  assert.ok(!read("files/index.html").includes("space.js"), "never at Files' start");
});

test("EN, EL and DE strings", () => {
  const sp = read("files/space.js");
  const en = sp.slice(sp.indexOf("en: {"), sp.indexOf("el: {"));
  const el = sp.slice(sp.indexOf("el: {"), sp.indexOf("if (window.orosI18n) window.orosI18n.table"));
  const de = read("i18n/de/files.js");
  const keys = [...en.matchAll(/"(sp\.[\w.]+)":/g)].map((m) => m[1]);
  assert.ok(keys.length > 50);
  for (const k of keys) {
    assert.ok(el.includes('"' + k + '":'), "el " + k);
    assert.ok(de.includes('"' + k + '":'), "de " + k);
  }
  for (const k of ["tree.space", "tree.spaceFail", "menu.space", "c.space"]) assert.ok(de.includes('"' + k + '":'), k);
});
