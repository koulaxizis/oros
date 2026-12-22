// L6 TABS + SECOND FOLDER (Chris 2026-12-12, «L1–L9 after F1–F4»):
// tabs and a second folder beside the list, on a computer.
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

test("tabs open, switch, follow the folder and close", async () => {
  const sb = { prefs: {}, view: "files", cwd: "/r", ROOT: "/r", saved: 0, painted: 0 };
  sb.savePrefs = () => { sb.saved++; };
  sb.tabsPaint = () => { sb.painted++; };
  sb.there = () => Promise.resolve({ dir: true });
  sb.navigate = (p) => { sb.tabNote(p); sb.cwd = p; };
  vm.createContext(sb);
  vm.runInContext(["tabsList", "tabNote", "tabOpen", "tabSwitch", "tabClose"].map((f) => fnSource(SRC, f)).join("\n"), sb);
  sb.tabOpen("/r/a");
  assert.deepEqual(JSON.parse(JSON.stringify(sb.prefs.tabs)), [{ p: "/r" }, { p: "/r/a" }]);
  assert.equal(sb.prefs.tab, 1);
  sb.navigate("/r/a/b");
  assert.equal(sb.prefs.tabs[1].p, "/r/a/b", "the tab follows its folder");
  sb.tabSwitch(0);
  await new Promise((r) => setImmediate(r));
  assert.equal(sb.cwd, "/r");
  assert.equal(sb.prefs.tabs[1].p, "/r/a/b", "the other tab keeps its folder");
  sb.tabOpen("/r/c");
  assert.equal(sb.prefs.tabs.length, 3);
  sb.tabClose(2);
  assert.equal(sb.cwd, "/r/a/b", "closing the shown tab shows a neighbour");
  sb.tabClose(0);
  assert.deepEqual([...sb.prefs.tabs], [], "one tab left = no tabs");
});

test("wired: menu, middle click, F3, drops, computer only", () => {
  assert.match(fnSource(SRC, "navigate"), /tabNote\(path\)/);
  assert.match(SRC, /mkItem\("", "tabs\.openNew", function \(\) \{ tabOpen\(p\.path\); \}\)/);
  assert.match(SRC, /ev\.button !== 1 \|\| !e\.dir/);
  assert.match(SRC, /!fk\(e, "pane"\)/);
  assert.match(fnSource(SRC, "handleDrop"), /if \(paneDrag\) \{/);
  assert.match(fnSource(SRC, "paneDropInto"), /needLocal\(paths\)/);
  assert.match(fnSource(SRC, "paneDropInto"), /performCopy\(paths, dst\); else performMove\(paths, dst\)/);
  assert.doesNotMatch(fnSource(SRC, "panePaint") + fnSource(SRC, "tabsPaint") + fnSource(SRC, "paneIcon"), /innerHTML/);
  assert.match(CSS, /@media \(max-width: 899px\) \{ #pane2, #split-btn \{ display: none !important; \} \}/);
  assert.match(CSS, /@media \(max-width: 719px\) \{ #tabs \{ display: none !important; \} \}/);
  const de = fs.readFileSync(path.join(ROOT, "i18n", "de", "files.js"), "utf8");
  for (const k of new Set([...SRC.matchAll(/"((?:tabs|pane)\.[a-zA-Z]+)":/g)].map((m) => m[1]))) assert.ok(de.includes('"' + k + '"'), k);
});
