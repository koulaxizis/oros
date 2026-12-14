// L9 HIDDEN + CUT LOOK (Chris 2026-12-12, «L1–L9 after F1–F4»): hidden
// files out of the list unless shown; cut items look faded.
// Run: node --test tests/
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const C = require("../files/files-core.js");

const ROOT = path.join(__dirname, "..");
const SRC = fs.readFileSync(path.join(ROOT, "files", "files.js"), "utf8");
const CSS = fs.readFileSync(path.join(ROOT, "files", "files.css"), "utf8");

test("which names are hidden", () => {
  for (const n of [".git", ".song.rpp.oros-lock", "notes.txt~", "desktop.ini", "Thumbs.db", "$RECYCLE.BIN",
    "Γκρίνια - ΔΟΚΙΜΗ.rpp.oros-lock", "song.rpp (conflict 2026-12-12 20.10).oros-lock", "song.rpp.oros-studio-lock"]) assert.equal(C.isHiddenName(n), true, n);
  for (const n of ["song.rpp", "a.oros-locks", "desktop.ini.txt", "ΔΟΚΙΜΗ.rpp-bak", "", "x.lock"]) assert.equal(C.isHiddenName(n), false, n || "(empty)");
});

test("wired: list, tree, second folder, Ctrl+H, chip, cut look, DE strings", () => {
  assert.match(SRC, /if \(!prefs\.hidden\) sorted = sorted\.filter\(function \(x\) \{ if \(!CORE\.isHiddenName\(x\.name\)\) return true; hiddenCount\+\+; return false; \}\);/);
  assert.match(SRC, /if \(filtActive\(\) \|\| hiddenCount\) \{/);
  assert.match(SRC, /e\.dir && !\(path === ROOT && drv\(\) && join\(path, e\.name\) === drv\(\)\.root\(\)\) && \(prefs\.hidden \|\| !CORE\.isHiddenName\(e\.name\)\)/);
  assert.match(SRC, /\(prefs\.hidden \|\| !CORE\.isHiddenName\(e\.name\)\); \}\)\);/);
  assert.match(SRC, /\(e\.key \|\| ""\)\.toLowerCase\(\) !== "h"/);
  assert.match(CSS, /\.entry\.hidden-item \{ opacity: \.6; \}/);
  assert.match(CSS, /\.entry\.cut \.ename \{ font-style: italic; \}/);
  assert.match(CSS, /\.entry\.cut \{ opacity: \.5; \}/);
  const de = fs.readFileSync(path.join(ROOT, "i18n", "de", "files.js"), "utf8");
  for (const k of new Set([...SRC.matchAll(/"(hidden\.[a-zA-Z]+)":/g)].map((m) => m[1]))) assert.ok(de.includes('"' + k + '"'), k);
});
