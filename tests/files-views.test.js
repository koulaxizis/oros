// L8 VIEWS (Chris 2026-12-12, «L1–L9 after F1–F4»): list/grid and sort
// kept per folder on this device, inherited by subfolders.
// Run: node --test tests/
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const C = require("../files/files-core.js");

const ROOT = path.join(__dirname, "..");
const SRC = fs.readFileSync(path.join(ROOT, "files", "files.js"), "utf8");
const DEF = { l: "list", f: "name", a: true };

test("own view, parent's view, default; places never inherit", () => {
  let v = C.viewSet({}, "/i/Photos", { l: "grid", f: "date", a: false }, DEF, 5);
  assert.deepEqual(v["/i/Photos"], { l: "grid", f: "date", a: false, t: 5 });
  assert.equal(C.viewFor(v, "/i/Photos/2026/May", DEF).v.l, "grid", "subfolders inherit");
  assert.equal(C.viewFor(v, "/i/Photos/2026/May", DEF).from, "/i/Photos");
  assert.equal(C.viewFor(v, "/i/Photosx", DEF).v, DEF, "a name prefix is not a parent");
  assert.equal(C.viewFor(v, "/i", DEF).v, DEF);
  v = C.viewSet(v, "/i/Photos/2026", { l: "grid", f: "date", a: false }, DEF, 6);
  assert.equal(v["/i/Photos/2026"], undefined, "same as inherited = no own entry");
  v = C.viewSet(v, "/i/Photos/2026", { l: "list", f: "name", a: true }, DEF, 7);
  assert.ok(v["/i/Photos/2026"], "differs from the parent: own entry, even if equal to the default");
  v = C.viewSet(v, "@recent", { l: "grid", f: "name", a: true }, DEF, 8);
  assert.equal(C.viewFor(v, "@recent", DEF).v.l, "grid");
  assert.equal(C.viewFor({ "@": { l: "grid" } }, "@trash", DEF).v, DEF);
});

test("moves carry views; the list keeps the newest 300", () => {
  const v = { "/i/A": { l: "grid", f: "name", a: true, t: 1 }, "/i/A/B": { l: "list", f: "size", a: true, t: 2 }, "/i/AB": { l: "grid", f: "name", a: true, t: 3 } };
  const m = C.viewMove(v, "/i/A", "/i/Z");
  assert.deepEqual(Object.keys(m).sort(), ["/i/AB", "/i/Z", "/i/Z/B"]);
  let big = {};
  for (let i = 0; i < C.VIEWS_MAX; i++) big["/i/f" + i] = { l: "grid", f: "name", a: true, t: i + 10 };
  big = C.viewSet(big, "/i/new", { l: "grid", f: "date", a: true }, DEF, 99999);
  assert.equal(Object.keys(big).length, C.VIEWS_MAX);
  assert.ok(big["/i/new"] && !big["/i/f0"], "the oldest goes");
});

test("wired: refresh applies, layout and sort keep, moves carry, DE strings", () => {
  assert.match(SRC, /function refresh\(\) \{\s*viewSync\(\);/);
  assert.match(SRC, /prefs\.layout = layout === "grid" \|\| layout === "columns" \? layout : "list";\s*viewKeep\(\);/);
  assert.match(SRC, /prefs\.sortAsc = true;\s*\}\s*viewKeep\(\);/);
  assert.match(SRC, /tagsCarry\(from, to\); viewCarry\(from, to\); \}/);
  const de = fs.readFileSync(path.join(ROOT, "i18n", "de", "files.js"), "utf8");
  for (const k of ["view.own", "view.how", "view.body", "view.all", "view.forget", "view.grid", "view.list"]) assert.ok(de.includes('"' + k + '"'), k);
});
