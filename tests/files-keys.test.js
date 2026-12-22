// L5 KEYS (Chris 2026-12-12, «L1–L9 after F1–F4»): the keyboard of
// desktop file managers in Files.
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

test("back and forward follow the folders opened", () => {
  const sb = { navBack: [], navFwd: [], navFromHist: false, NAV_MAX: 50, view: "files", cwd: "/r" };
  sb.navigate = (p) => { sb.navHistPush(p); sb.view = "files"; sb.cwd = p; };
  vm.createContext(sb);
  vm.runInContext(fnSource(SRC, "navHistPush") + fnSource(SRC, "navStep"), sb);
  sb.navigate("/r/a");
  sb.navigate("/r/a/b");
  sb.navStep(false);
  assert.equal(sb.cwd, "/r/a");
  sb.navStep(false);
  assert.equal(sb.cwd, "/r");
  sb.navStep(false);
  assert.equal(sb.cwd, "/r", "nothing further back");
  sb.navStep(true);
  assert.equal(sb.cwd, "/r/a");
  sb.navigate("/r/c");
  assert.deepEqual([...sb.navFwd], [], "a new folder clears forward");
  sb.navStep(false);
  assert.equal(sb.cwd, "/r/a");
  sb.navigate("/r/a");
  assert.equal(sb.navBack.length, 1, "the same folder is not pushed");
});

test("keys are wired and skip typing, dialogs and the preview", () => {
  assert.match(fnSource(SRC, "navigate"), /navHistPush\(path\)/);
  const busy = fnSource(SRC, "kbBusy");
  assert.match(busy, /typingIn\(e\.target\)/);
  assert.match(busy, /pvOverlay/);
  assert.match(busy, /dialog\[open\], #dbx-pv/);
  for (const re of [/fk\(e, "rename"\)/, /fk\(e, "refresh"\)/, /fk\(e, "newFolder"\)/, /lk === "a"/, /lk === "c" \|\| lk === "x"/, /lk === "v"/, /k === "Backspace"/,
    /k === "\?"/, /e\.button !== 3 && e\.button !== 4/]) assert.match(SRC, re);
  assert.match(fnSource(SRC, "clipPaste"), /needLocal\(c\.paths\)/, "cloud-only files come down first");
  assert.match(fnSource(SRC, "clipPaste"), /performMove\(c\.paths, dst\)/);
  assert.match(SRC, /clip\.cut && clip\.paths\.indexOf\(path\) !== -1 \? " cut"/);
  const de = fs.readFileSync(path.join(ROOT, "i18n", "de", "files.js"), "utf8");
  const keys = [...SRC.matchAll(/"(kb\.[a-zA-Z]+)":/g)].map((m) => m[1]);
  assert.ok(keys.length >= 19);
  for (const k of new Set(keys)) assert.ok(de.includes('"' + k + '"'), k);
  for (const m of SRC.matchAll(/\["[^"]+", "((?:kb|act)\.[a-zA-Z]+)"\]/g)) assert.ok(SRC.includes('"' + m[1] + '":'), m[1]);
});
