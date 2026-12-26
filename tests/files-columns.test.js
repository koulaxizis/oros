// Π14 (Chris 2026-12-22, «Ναι, και τα τρία»): Files columns view (F-C1),
// Files' own keys in Settings › Keyboard shortcuts (F-C2) and the
// second folder extras (F-C3).
// Run: node --test tests/
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const SRC = fs.readFileSync(path.join(ROOT, "files", "files.js"), "utf8");
const CSS = fs.readFileSync(path.join(ROOT, "files", "files.css"), "utf8");
const SET = fs.readFileSync(path.join(ROOT, "settings", "settings.js"), "utf8");
const SETCORE = fs.readFileSync(path.join(ROOT, "settings", "core.js"), "utf8");
const K = require(path.join(ROOT, "files", "keys-core.js"));

function fnSource(src, name) {
  const i = src.indexOf("function " + name + "(");
  assert.ok(i >= 0, name + " exists");
  let depth = 0, j = src.indexOf("{", i);
  for (let k = j; k < src.length; k++) {
    if (src[k] === "{") depth++;
    else if (src[k] === "}" && --depth === 0) return src.slice(i, k + 1);
  }
  throw new Error("unterminated " + name);
}
function store() {
  const m = {};
  return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; }, m };
}
const ev = (code, mods) => Object.assign({ code, key: "", ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }, mods || {});

// ---------- F-C2 keys ----------
test("key events read as combos by the physical key", () => {
  assert.equal(K.comboOf(ev("KeyL", { ctrlKey: true })), "Ctrl+L");
  assert.equal(K.comboOf(ev("KeyN", { metaKey: true, shiftKey: true })), "Ctrl+Shift+N", "Cmd counts as Ctrl");
  assert.equal(K.comboOf(ev("F3")), "F3");
  assert.equal(K.comboOf(ev("Enter", { altKey: true })), "Alt+Enter");
  assert.equal(K.comboOf(ev("KeyT", { altKey: true, key: "τ" })), "Alt+T", "a Greek layout still says T");
  assert.equal(K.comboOf(ev("ShiftLeft", { shiftKey: true })), "", "a modifier alone is no combo");
  assert.equal(K.canon("shift+ctrl+n"), "", "names are case sensitive");
  assert.equal(K.canon("Shift+Ctrl+n"), "Ctrl+Shift+N");
  assert.equal(K.canon("Ctrl+Ctrl+N"), "");
});

test("what cannot be a Files key, and why", () => {
  assert.equal(K.refuse("Ctrl+Alt+Shift+K"), "shell");
  assert.equal(K.refuse("K"), "plain");
  assert.equal(K.refuse("Shift+K"), "plain", "typing jumps to a name");
  assert.equal(K.refuse("Enter"), "plain");
  assert.equal(K.refuse("Ctrl+C"), "fixed");
  assert.equal(K.refuse("Ctrl+Z"), "fixed");
  assert.equal(K.refuse("Ctrl+T"), "browser");
  assert.equal(K.refuse("F12"), "browser");
  assert.equal(K.refuse("Ctrl+B"), "");
  assert.equal(K.refuse("F4"), "");
  assert.equal(K.refuse("Alt+K"), "");
  for (const d of K.DEFS) assert.equal(K.refuse(d.def), "", d.id + " default is allowed");
  const defs = K.DEFS.map((d) => d.def);
  assert.equal(new Set(defs).size, defs.length, "no two defaults share a combo");
  for (const d of K.DEFS) assert.ok(d.en && d.el, d.id + " has EN and EL");
});

test("changing, clashing, swapping, turning off and back to the default", () => {
  let r = K.set({}, "rename", "F4");
  assert.ok(r.ok);
  assert.deepEqual(r.map, { rename: "F4" });
  r = K.set(r.map, "pane", "F4");
  assert.equal(r.ok, false);
  assert.equal(r.why, "taken");
  assert.equal(r.taken, "rename");
  r = K.set({ rename: "F4" }, "pane", "F4", true);
  assert.ok(r.ok);
  const tab = Object.fromEntries(K.table(r.map).map((x) => [x.id, x.combo]));
  assert.equal(tab.pane, "F4");
  assert.equal(tab.rename, "F3", "the other one takes this one's key");
  assert.equal(K.set({}, "rename", "Ctrl+V").why, "fixed");
  assert.equal(K.set({}, "rename", "Ctrl+Alt+Shift+R").why, "shell");
  r = K.set({}, "path", "");
  assert.deepEqual(r.map, { path: "" }, "off is kept");
  r = K.set(r.map, "path", "Ctrl+L");
  assert.deepEqual(r.map, {}, "the default leaves the map");
  assert.equal(K.set({}, "nope", "F4").ok, false);
});

test("a stored map is cleaned and read back; events match the person's keys", () => {
  const st = store();
  K.write({ rename: "F4", pane: "Ctrl+C", bogus: "F6", path: "", view: "Alt+V" }, st);
  assert.deepEqual(JSON.parse(st.m["oros-files-keys"]), { rename: "F4", path: "" });
  assert.deepEqual(K.read(st), { rename: "F4", path: "" });
  st.setItem("oros-files-keys", "{bad json");
  assert.deepEqual(K.read(st), {});
  K.write({}, st);
  assert.equal(st.m["oros-files-keys"], undefined, "nothing changed: nothing stored");
  // two ids on one combo from a hand-edited map: the first keeps it
  const t2 = K.table({ rename: "F9", pane: "F9" });
  assert.equal(t2.find((x) => x.id === "pane").combo, "F9");
  assert.equal(t2.find((x) => x.id === "rename").combo, "");
});

test("Files reads its keys through keys-core, the defaults without it", () => {
  const fk = fnSource(SRC, "fk");
  assert.match(fk, /window\.OrosFilesKeys/);
  assert.match(fk, /K\.is\(e, id\)/);
  for (const id of ["info", "rename", "refresh", "path", "tags", "view", "newFolder", "search", "pane", "filter", "hidden"]) {
    assert.ok(SRC.includes('fk(e, "' + id + '")'), id + " is wired");
    assert.ok(K.DEFS.some((d) => d.id === id), id + " is listed");
  }
  assert.match(SRC, /\[\{ id: "rename" \}, "act\.rename"\]/, "the sheet shows the person's keys");
  const html = fs.readFileSync(path.join(ROOT, "files", "index.html"), "utf8");
  assert.ok(html.indexOf("keys-core.js") < html.indexOf('src="files.js'), "keys-core loads before files.js");
  const shtml = fs.readFileSync(path.join(ROOT, "settings", "index.html"), "utf8");
  assert.match(shtml, /\.\.\/files\/keys-core\.js/);
});

test("Settings lists Files' keys with the clash check, safely, EN and EL", () => {
  assert.match(SET, /if \(window\.OrosFilesKeys\) secFilesKeys\(host\);/);
  const sec = fnSource(SET, "secFilesKeys"), cap = fnSource(SET, "fkCapture");
  assert.doesNotMatch(sec + cap, /innerHTML/);
  assert.match(cap, /K\.refuse\(combo\)/);
  assert.match(cap, /r\.why === "taken"/);
  assert.match(cap, /stopImmediatePropagation/, "the orOS keys do not fire while a key is picked");
  assert.ok(SET.indexOf('addEventListener("keydown", fkCapture, true)') < SET.indexOf('addEventListener("keydown", scCapture, true)'));
  for (const k of ["fk.title", "fk.hint", "fk.press", "fk.taken", "fk.why.shell", "fk.why.plain", "fk.why.fixed", "fk.why.browser"]) {
    assert.equal(SETCORE.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
  }
});

test("the path field opens only folders under the top", () => {
  const sb = { ROOT: "/internal" };
  vm.createContext(sb);
  vm.runInContext(fnSource(SRC, "pathFromText"), sb);
  assert.equal(sb.pathFromText("/"), "/internal");
  assert.equal(sb.pathFromText(""), "/internal");
  assert.equal(sb.pathFromText("Drive/ckDesktop/Music"), "/internal/Drive/ckDesktop/Music");
  assert.equal(sb.pathFromText("/internal/Notes/"), "/internal/Notes");
  assert.equal(sb.pathFromText("a/../../../b"), "/internal/b", "never above the top");
  assert.equal(sb.pathFromText("a\\b"), "/internal/a/b");
  const pe = fnSource(SRC, "pathEdit");
  assert.doesNotMatch(pe, /innerHTML/);
  assert.match(pe, /listView\(want\)\.then/, "a folder that is not there is not made");
});

// ---------- F-C1 columns ----------
test("the columns are the folders above the open one", () => {
  const sb = { ROOT: "/internal" };
  vm.createContext(sb);
  vm.runInContext(fnSource(SRC, "colsChain"), sb);
  assert.deepEqual([...sb.colsChain("/internal")], []);
  assert.deepEqual([...sb.colsChain("/internal/A")], ["/internal"]);
  assert.deepEqual([...sb.colsChain("/internal/A/B/C")], ["/internal", "/internal/A", "/internal/A/B"]);
  assert.deepEqual([...sb.colsChain("/other/x")], []);
});

test("the view goes list → grid → columns, skipping columns on a narrow screen", () => {
  const sb = { prefs: { layout: "list" }, COLS_MIN: 600, wide: true };
  sb.wideScreen = () => sb.wide;
  vm.createContext(sb);
  vm.runInContext(fnSource(SRC, "nextLayout"), sb);
  assert.equal(sb.nextLayout(), "grid");
  sb.prefs.layout = "grid";
  assert.equal(sb.nextLayout(), "columns");
  sb.prefs.layout = "columns";
  assert.equal(sb.nextLayout(), "list");
  sb.wide = false;
  sb.prefs.layout = "grid";
  assert.equal(sb.nextLayout(), "list");
});

test("picking after a listing: the item asked for, or the first", () => {
  const sb = { colsPick: { path: "/r/b", first: false }, selectedPaths: { "/r/x": true }, anchorIndex: -1 };
  sb.entryPath = (e) => "/r/" + e.name;
  vm.createContext(sb);
  vm.runInContext(fnSource(SRC, "colsApplyPick"), sb);
  sb.colsApplyPick([{ name: "a" }, { name: "b" }]);
  assert.deepEqual({ ...sb.selectedPaths }, { "/r/b": true });
  assert.equal(sb.anchorIndex, 1);
  sb.colsPick = { path: "", first: true };
  sb.colsApplyPick([{ name: "a" }, { name: "b" }]);
  assert.deepEqual({ ...sb.selectedPaths }, { "/r/a": true });
});

test("columns are wired: refresh, selection, ← →, per folder, phone fallback, safe DOM", () => {
  assert.match(fnSource(SRC, "refresh"), /colsPaint\(\);/);
  assert.match(fnSource(SRC, "refresh"), /colsApplyPick\(sorted\);\s*renderEntries\(sorted\);\s*colsFocus\(\);/);
  assert.match(fnSource(SRC, "updateActionButtons"), /colsPreviewSoon\(\)/);
  assert.match(SRC, /colsOn\(\) && \(k === "ArrowLeft" \|\| k === "ArrowRight"\)/);
  assert.match(fnSource(SRC, "colsOn"), /view === "files" && searchQuery === null && wideScreen\(COLS_MIN\)/);
  assert.match(fnSource(SRC, "viewNow"), /prefs\.layout === "columns"/);
  assert.match(fnSource(SRC, "loadPrefs"), /prefs\.layout !== "columns"/);
  for (const f of ["colsPaint", "colsPreview", "colsRow", "colsNote", "colsHost"]) assert.doesNotMatch(fnSource(SRC, f), /innerHTML/, f);
  assert.match(fnSource(SRC, "colsPreview"), /URL\.createObjectURL\(blob\)/);
  assert.match(fnSource(SRC, "colsPvClear"), /revokeObjectURL/);
  assert.match(CSS, /#cols \{ display: contents; \}/);
  assert.match(CSS, /@media \(max-width: 599px\) \{ body\.cols-mode #cols \{ display: contents; \} \.mcol, \.mcol-pv \{ display: none; \} \}/);
});

// ---------- F-C3 second folder ----------
test("swap trades the sides; each keeps its own view", () => {
  const sb = { prefs: { split: { on: true, p: "/r/b" } }, view: "files", cwd: "/r/a", ROOT: "/r", paneSel: { x: true }, went: null };
  sb.paneOn = () => true;
  sb.savePrefs = () => {};
  sb.navigate = (p) => { sb.went = p; };
  vm.createContext(sb);
  vm.runInContext(fnSource(SRC, "paneSwap") + fnSource(SRC, "paneHow"), sb);
  sb.paneSwap();
  assert.equal(sb.prefs.split.p, "/r/a");
  assert.equal(sb.went, "/r/b");
  sb.prefs = { split: { f: "date", a: false }, sortField: "name", sortAsc: true };
  assert.deepEqual({ ...sb.paneHow() }, { f: "date", a: false });
  sb.prefs = { split: {}, sortField: "size", sortAsc: true };
  assert.deepEqual({ ...sb.paneHow() }, { f: "size", a: true }, "without its own order it follows the main list");
  assert.match(fnSource(SRC, "applySort"), /how && how\.f/);
  assert.match(fnSource(SRC, "panePaint"), /paneHow\(\)\);/);
  assert.match(fnSource(SRC, "panePaint"), /"side\.same"/);
  assert.doesNotMatch(fnSource(SRC, "panePaint"), /innerHTML/);
});

test("new Files strings in EN and EL, help EN and EL", () => {
  const keys = ["view.columns", "cols.pick", "cols.more", "cols.noPv", "fk.path", "fk.tags", "fk.view", "fk.where",
    "path.label", "path.missing", "side.swap", "side.same", "side.sort"];
  for (const k of keys) assert.equal(SRC.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
  const en = fs.readFileSync(path.join(ROOT, "files", "help.en.txt"), "utf8");
  const el = fs.readFileSync(path.join(ROOT, "files", "help.el.txt"), "utf8");
  assert.match(en, /`Columns view`/);
  assert.match(el, /`Προβολή στηλών`/);
  assert.match(en, /Keys in Files/);
  assert.match(el, /Πλήκτρα στα Αρχεία/);
});
