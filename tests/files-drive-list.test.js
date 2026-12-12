// DRV-LIST (2026-12-12): Files › Drive › <computer> showed only the
// folders that were on this device's disk; the cloud-only files of
// orOS Drive (vault.js VD-OD) were missing. The plain view now hands a
// Drive folder with cloud-only files to the orOS Drive place, and that
// place waits for the cloud-only list (VD-ODB) before listing.
// Run: node --test tests/
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const FILES = fs.readFileSync(path.join(ROOT, "files/files.js"), "utf8");
const DRIVE = fs.readFileSync(path.join(ROOT, "files/drive.js"), "utf8");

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

// driveHandoff with its closure stubbed: returns what it opened.
function run(path, od, opts) {
  opts = opts || {};
  const opened = [];
  const sb = {
    ROOT: "/internal", renderToken: 7, view: opts.view || "files", cwd: path,
    searchQuery: opts.search === undefined ? null : opts.search,
    placeActive: () => !!opts.place,
    drv: () => ({ enter: (p) => opened.push(p) }),
    vaultApi: () => opts.noVault ? null : {
      driveRoot: "/internal/Drive",
      odReady: () => new Promise((ok) => setTimeout(ok, 5)),
      remoteOnly: (pre) => od.filter((p) => p === pre || p.indexOf(pre + "/") === 0).map((p) => ({ path: p }))
    }
  };
  vm.createContext(sb);
  vm.runInContext(fnSource(FILES, "driveHandoff") + "; this.f = driveHandoff;", sb);
  sb.f(path, opts.token === undefined ? 7 : opts.token);
  return new Promise((ok) => setTimeout(() => ok(opened), 30));
}

const OD = ["/internal/Drive/ckDesktop/Music/Projects/a.rpp", "/internal/Drive/ckDesktop/Videos/v.mp4"];

test("a Drive folder with cloud-only files opens in the orOS Drive place", async () => {
  assert.deepEqual(await run("/internal/Drive/ckDesktop", OD), ["/internal/Drive/ckDesktop"]);
  assert.deepEqual(await run("/internal/Drive", OD), ["/internal/Drive"]);
  assert.deepEqual(await run("/internal/Drive/ckDesktop/Music", OD), ["/internal/Drive/ckDesktop/Music"]);
});

test("folders outside Drive, or all on this device, stay in the plain view", async () => {
  assert.deepEqual(await run("/internal/Documents", OD), []);
  assert.deepEqual(await run("/internal/Drivex", OD), []);
  assert.deepEqual(await run("/internal/Drive/ckDesktop/Desktop", OD), []);
  assert.deepEqual(await run("/internal/Drive/ckDesktop", [], {}), []);
  assert.deepEqual(await run("/internal/Drive/ckDesktop", OD, { noVault: true }), []);
});

test("a view that moved on before the list was read is left alone", async () => {
  assert.deepEqual(await run("/internal/Drive/ckDesktop", OD, { token: 6 }), [], "newer render");
  assert.deepEqual(await run("/internal/Drive/ckDesktop", OD, { view: "trash" }), []);
  assert.deepEqual(await run("/internal/Drive/ckDesktop", OD, { search: "x" }), []);
  assert.deepEqual(await run("/internal/Drive/ckDesktop", OD, { place: true }), []);
});

test("refresh hands over after listing; drive.js waits for the cloud-only list", () => {
  assert.match(fnSource(FILES, "refresh"), /fillStats\(sorted, token\);\s*driveHandoff\(cwd, token\);/);
  const load = fnSource(DRIVE, "load");
  assert.match(load, /odReady\(\)/);
  assert.match(load, /ready\.then\(listRows\)/);
});
