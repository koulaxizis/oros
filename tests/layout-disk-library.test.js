// Layout Home's library (LY-LIB, Chris 2026-12-11): Home also lists the
// .oroslayout files saved in the folders of the orOS disk, on this
// device and in the cloud only (orOS Drive, VD-OD), by project; a file
// opens as a Layout document the first time (setup.ext.src) and that
// document afterwards. The scan (layout/io.js diskLibrary) runs here on
// a fake disk and vault; the Home wiring is checked by reading.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const io = read("layout/io.js"), ly = read("layout/layout.js"), de = read("i18n/de/layout.js"), css = read("layout/layout.css");

// io.js's library block, run with a fake disk and vault
function library(tree, cloud, stats) {
  const a = io.indexOf("  // ---------- Home's library (LY-LIB)"), b = io.indexOf("  // ---------- Images ----------");
  assert.ok(a > 0 && b > a, "the block is there");
  const disk = {
    ls: (p) => Promise.resolve(tree[p] || []),
    stat: (p) => Promise.resolve(stats[p] || { size: 10, mtime: 5 })
  };
  const vault = { remoteOnly: (pre) => cloud.filter((e) => e.path.indexOf(pre + "/") === 0), odReady: () => Promise.resolve() };
  const window = { orosVault: vault, parent: null };
  window.parent = window;
  const M = { cmpStr: (x, y) => (x < y ? -1 : x > y ? 1 : 0), needsNewer: () => false, maxM: (d) => d.m || 0 };
  const LY = { data: () => ({ docs: [] }) };
  const lsOf = (fsx, p) => Promise.resolve(fsx.ls(p)).then((en) => (en || []).filter((e) => e.name.charAt(0) !== "."));
  // eslint-disable-next-line no-new-func
  const f = new Function("window", "M", "LY", "diskFs", "lsOf", "ROOT", "SKIP_DIRS", "PKG_RE", "openFile", "el", "t",
    io.slice(a, b) + "\nreturn { diskLibrary: diskLibrary, libDocOf: libDocOf };");
  return f(window, M, LY, () => disk, lsOf, "/internal", ["/internal/Trash", "/internal/Layout"], /\.oroslayout$/i, null, null, (k) => k);
}

test("LY-LIB: packages on the device and in the cloud only, Layout's own files and the Trash left out", async () => {
  const tree = {
    "/internal": [{ name: "Drive", dir: true }, { name: "Layout", dir: true }, { name: "Trash", dir: true }, { name: ".trash", dir: true }, { name: "loose.oroslayout" }],
    "/internal/Drive": [{ name: "PC", dir: true }],
    "/internal/Drive/PC": [{ name: "Books", dir: true }],
    "/internal/Drive/PC/Books": [{ name: "Book A", dir: true }, { name: "notes.txt" }],
    "/internal/Drive/PC/Books/Book A": [{ name: "Layout", dir: true }, { name: "draft.docx" }],
    "/internal/Drive/PC/Books/Book A/Layout": [{ name: "Book A - BODY.oroslayout" }, { name: "Book A - COVER.OROSLAYOUT" }],
    "/internal/Layout": [{ name: "Book A - BODY · doc-1.oroslayout" }],
    "/internal/Trash": [{ name: "old.oroslayout" }]
  };
  const cloud = [
    { path: "/internal/Drive/PC/Books/Book B/Layout/Book B - eBook.oroslayout", s: 64e6, m: 9 },
    { path: "/internal/Drive/PC/Books/Book B/cover.png", s: 1, m: 1 },
    { path: "/internal/Drive/PC/Books/Book A/Layout/Book A - BODY.oroslayout", s: 1, m: 1 },
    { path: "/internal/Drive/PC/.hidden/x.oroslayout", s: 1, m: 1 },
    { path: "/internal/Layout/y.oroslayout", s: 1, m: 1 }
  ];
  const L = library(tree, cloud, { "/internal/Drive/PC/Books/Book A/Layout/Book A - BODY.oroslayout": { size: 2048, mtime: 7 } });
  const list = await L.diskLibrary(true);
  assert.deepEqual(list.map((e) => e.path), [
    "/internal/Drive/PC/Books/Book A/Layout/Book A - BODY.oroslayout",
    "/internal/Drive/PC/Books/Book A/Layout/Book A - COVER.OROSLAYOUT",
    "/internal/Drive/PC/Books/Book B/Layout/Book B - eBook.oroslayout",
    "/internal/loose.oroslayout"
  ]);
  const body = list[0], ebook = list[2];
  assert.deepEqual([body.name, body.s, body.m, body.cloud], ["Book A - BODY", 2048, 7, false], "a device file: its size and time");
  assert.deepEqual([ebook.name, ebook.s, ebook.m, ebook.cloud, ebook.dir], ["Book B - eBook", 64e6, 9, true, "/internal/Drive/PC/Books/Book B/Layout"], "a cloud-only file: named, nothing downloaded");
  assert.equal(list[1].name, "Book A - COVER", "the extension in any case");
  // kept for 30 s, a fresh look on request
  tree["/internal/Drive/PC/Books/Book A/Layout"].push({ name: "Book A - eBook.oroslayout" });
  assert.equal((await L.diskLibrary(false)).length, 4);
  assert.equal((await L.diskLibrary(true)).length, 5);
});

test("LY-LIB: opening a file marks its document; Home lists by project, the strings in three languages", () => {
  assert.match(io, /if \(libMark\) \{ doc\.setup\.ext = doc\.setup\.ext \|\| \{\}; doc\.setup\.ext\.src = libMark\.path; doc\.setup\.ext\.srcm = libMark\.m; \}/);
  assert.match(io, /diskLibrary: diskLibrary, openFromDisk: openFromDisk, libDocOf: libDocOf/);
  assert.match(io, /e\.m > was/, "a file changed since asks first");
  assert.match(ly, /if \(!homeFolder\) renderLibrary\(host, ""\);/);
  assert.match(ly, /renderLibrary\(host, q\); return;/, "the search finds library files too");
  assert.match(ly, /\/\^layout\$\/i\.test/, "a folder named Layout belongs to the project above it");
  assert.match(ly, /LY\.diskFile = diskFile;/);
  assert.match(css, /\.lib-file \{[^}]*min-height: 44px/);
  const keys = ["title", "hint", "n", "n1", "files", "files1", "refresh", "cloud", "here", "opening", "fetching", "cant", "newerTitle", "newer", "openCopy", "bringNew"];
  keys.forEach((k) => {
    const re = new RegExp('"dlib\\.' + k + '": "');
    assert.equal((ly.match(new RegExp(re, "g")) || []).length, 2, "EN and EL: " + k);
    assert.match(de, re, "DE: " + k);
  });
});

test("LY-RBQ: rebuilds from the Assistant or Gate wait their turn; a rebuild's report does not block the next", () => {
  assert.match(ly, /rbChain = rbChain\.then\(function \(\) \{/);
  assert.match(ly, /if \(rbWaiting >= OUT_MAX\) \{ assistBack\(rq\)\(\{ failed: 1, why: "busy" \}\); return; \}/);
  assert.match(ly, /if \(busyDlg\(\)\) \{ toast\(t\("ly\.busy"\)\); assistBack\(tg\.rebuild\)/);
  assert.match(ly, /contains\("rb-rep"\)/);
  assert.match(io, /body\.parentNode\.classList\.add\("rb-rep"\)/);
});

test("L5: a request from the Assistant or Gate reads the document files again first (another orOS on this device writes them too)", () => {
  assert.match(ly, /targetChain = targetChain\.then\(function \(\) \{ return diskRescan\(\); \}\)\.then\(function \(\) \{ openTargetNow\(tg\); \}/);
  assert.match(ly, /function diskRescan\(\) \{\n    if \(!disk \|\| !diskReady\) return Promise\.resolve\(\);/);
  assert.match(ly, /!tg\.openFile && !tg\.placeImage && disk && diskReady/);
});
