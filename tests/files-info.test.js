// L3 INFO (Chris 2026-12-12, «L1–L9 after F1–F4»): an information panel
// for the selection or the open folder (kind, size, place, date, tags,
// sync, preview, SHA-256 on request), device-local on/off.
// Run: node --test tests/
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const SRC = fs.readFileSync(path.join(ROOT, "files", "files.js"), "utf8");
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

test("the panel shows the selection, several items, or the open folder", () => {
  const sb = {
    sel: [], lastEntries: [{ name: "a.txt", size: 5 }, { name: "Sub", dir: true }],
    ROOT: "/internal", cwd: "/internal/Docs", view: "files",
    t: (k) => (k === "tree.root" ? "Files" : k),
    baseName: (p) => p.split("/").pop(),
    entryPath: (e) => "/internal/Docs/" + e.name,
  };
  sb.selectionCount = () => sb.sel.length;
  sb.selectionPrimary = () => (sb.sel.length ? { path: sb.sel[0], name: sb.baseName(sb.sel[0]) } : null);
  vm.createContext(sb);
  vm.runInContext(fnSource(SRC, "infoTarget"), sb);
  let tg = sb.infoTarget();
  assert.equal(tg.here, true);
  assert.equal(tg.path, "/internal/Docs");
  assert.equal(tg.e.dir, true);
  sb.sel = ["/internal/Docs/a.txt"];
  tg = sb.infoTarget();
  assert.equal(tg.e.size, 5, "the listed entry carries its size");
  sb.sel = ["/internal/Docs/a.txt", "/internal/Docs/Sub"];
  assert.deepEqual({ ...sb.infoTarget() }, { many: 2 });
  sb.sel = []; sb.view = "recent";
  assert.equal(sb.infoTarget(), null, "nothing to show outside a folder");
});

test("the panel is wired: toolbar, row menu, Alt+Enter, safe DOM, DE strings", () => {
  const de = fs.readFileSync(path.join(ROOT, "i18n", "de", "files.js"), "utf8");
  const paint = fnSource(SRC, "infoPaint");
  assert.doesNotMatch(paint, /innerHTML/, "built with createElement/textContent");
  assert.match(paint, /drv\(\)/, "Drive sync mark");
  assert.match(paint, /tagsFor\(path\)/);
  // HASH-1: the checksum row (Compute, Compare with…, parts over HASH_MAX)
  const hf = fnSource(SRC, "hashFile");
  assert.match(hf, /crypto\.subtle\.digest\(SUBTLE\[algo\]/, "the browser's own SHA up to HASH_MAX");
  assert.match(hf, /blob\.size <= HASH_MAX/);
  assert.match(hf, /blob\.slice\(at, end\)/, "bigger files and MD5 in parts");
  assert.match(hf, /job\.stop/, "Stop ends it");
  const row = fnSource(SRC, "infoHashRow");
  assert.doesNotMatch(row, /innerHTML/);
  assert.match(row, /H\.detect\(text\)/);
  assert.match(row, /H\.same\(hex, want\.hex\)/);
  assert.match(SRC, /mkItem\("", "menu\.checksum"/, "Checksum… in the row menu");
  assert.ok(de.includes('"menu.checksum"'));
  assert.match(SRC, /mkItem\(INFO_SVG, "act\.info"/);
  assert.match(SRC, /e\.key !== "Enter" \|\| !e\.altKey/);
  assert.match(fnSource(SRC, "updateActionButtons"), /infoPaintSoon\(\)/);
  assert.match(fnSource(SRC, "infoToggle"), /savePrefs\(\)/, "on/off remembered on this device");
  const keys = [...SRC.matchAll(/"(info\.[a-zA-Z]+)":/g)].map((m) => m[1]);
  assert.ok(keys.length >= 15);
  for (const k of new Set(keys.concat(["act.info"]))) assert.ok(de.includes('"' + k + '"'), k);
});
