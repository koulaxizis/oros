// Layout finds a document's own fonts in the font folders of the orOS
// disk (LY-FONTDIR, Chris 2026-12-11: "we must use the fonts we
// already had"). A font a print PDF names that is not in the font
// library is looked for in folders named Fonts / Γραμματοσειρές /
// Schriften / Polices (on this device or in the cloud only); a file
// whose name starts like the font is read, and it joins the library
// only when its family is the one asked for and it can be kept.
// layout/io.js's library walk and fontsFromFolders run here on a fake
// disk with real font files and designkit/fonts.js's own checks.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const io = read("layout/io.js"), ly = read("layout/layout.js"), de = read("i18n/de/layout.js"), core = read("assistant/core.js");
const DKF = require("../designkit/fonts.js");
const buf = (f) => { const b = fs.readFileSync(path.join(ROOT, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };

// a stored (method 0) zip, enough for unzipFiles
function zipOf(entries) {
  const parts = [], cen = [];
  let off = 0;
  for (const [name, data] of entries) {
    const nb = Buffer.from(name, "utf8"), d = Buffer.from(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(0, 8); lh.writeUInt32LE(d.length, 18); lh.writeUInt32LE(d.length, 22); lh.writeUInt16LE(nb.length, 26);
    parts.push(lh, nb, d);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(0, 10); ch.writeUInt32LE(d.length, 20); ch.writeUInt32LE(d.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    cen.push(ch, nb);
    off += 30 + nb.length + d.length;
  }
  const cd = Buffer.concat(cen), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  const all = Buffer.concat([...parts, cd, end]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
}

function setup(tree, cloud, files) {
  const a = io.indexOf("  // ---------- Home's library (LY-LIB)"), b = io.indexOf("  // ---------- Images ----------");
  const c = io.indexOf("  // LY-FONTDIR (Chris 2026-12-11)"), d = io.indexOf("  function matchFonts(names)");
  assert.ok(a > 0 && b > a && c > 0 && d > c, "the blocks are there");
  const disk = { ls: (p) => Promise.resolve(tree[p] || []), stat: () => Promise.resolve({ size: 10, mtime: 5 }) };
  const vault = { remoteOnly: (pre) => cloud.filter((e) => e.path.indexOf(pre + "/") === 0), odReady: () => Promise.resolve() };
  const window = { orosVault: vault, parent: null, LY_IDML: require("../layout/idml.js") };
  window.parent = window;
  const M = { cmpStr: (x, y) => (x < y ? -1 : x > y ? 1 : 0), needsNewer: () => false, maxM: () => 0 };
  const reads = [], kept = [];
  const LY = {
    data: () => ({ docs: [] }),
    diskFile: (p) => { reads.push(p); return Promise.resolve(files[p] ? new Blob([files[p]]) : null); }
  };
  const F = Object.assign({}, DKF, {
    importFile: (blob) => blob.arrayBuffer().then((ab) => { const r = DKF.check(ab); kept.push(r.info.family); return { family: r.info.family }; })
  });
  const lsOf = (fsx, p) => Promise.resolve(fsx.ls(p)).then((en) => (en || []).filter((e) => e.name.charAt(0) !== "."));
  // eslint-disable-next-line no-new-func
  const f = new Function("window", "M", "LY", "F", "diskFs", "lsOf", "ROOT", "SKIP_DIRS", "PKG_RE", "openFile", "el", "t",
    io.slice(a, b) + io.slice(c, d) + "\nreturn { fontsFromFolders: fontsFromFolders, note: function () { return fontDirNote; }, alias: function () { return fontAlias; }, fonts: function () { return libFonts; }, diskLibrary: diskLibrary };");
  const api = f(window, M, LY, F, () => disk, lsOf, "/internal", ["/internal/Trash", "/internal/Layout"], /\.oroslayout$/i, null, null, (k) => k);
  return Object.assign(api, { reads, kept });
}

const tree = {
  "/internal": [{ name: "Drive", dir: true }, { name: "Fonts", dir: true }],
  "/internal/Fonts": [{ name: "a".repeat(64) + ".ttf" }],
  "/internal/Drive": [{ name: "PC", dir: true }],
  "/internal/Drive/PC": [{ name: "Documents", dir: true }],
  "/internal/Drive/PC/Documents": [{ name: "Γραμματοσειρές", dir: true }, { name: "Books", dir: true }],
  "/internal/Drive/PC/Documents/Γραμματοσειρές": [{ name: "WinFonts", dir: true }, { name: "NotoSansMono-Bold.ttf" }, { name: "readme.txt" }],
  "/internal/Drive/PC/Documents/Γραμματοσειρές/WinFonts": [{ name: "NotoSansMono-Fake.ttf" }, { name: "Other.ttf" }],
  "/internal/Drive/PC/Documents/Books": [{ name: "stray.ttf" }]
};
const cloud = [
  { path: "/internal/Drive/PC/Documents/Γραμματοσειρές/WinFonts/NotoSerif-Cloud.ttf", s: 1, m: 1 },
  { path: "/internal/Drive/PC/Documents/Books/cloud-stray.ttf", s: 1, m: 1 }
];
const files = {
  "/internal/Drive/PC/Documents/Γραμματοσειρές/NotoSansMono-Bold.ttf": buf("vendor/noto/NotoSansMono-Bold.ttf"),
  "/internal/Drive/PC/Documents/Γραμματοσειρές/WinFonts/NotoSansMono-Fake.ttf": buf("tests/fixtures/fonts/noto-serif-sub.ttf"),
  "/internal/Drive/PC/Documents/Γραμματοσειρές/WinFonts/NotoSerif-Cloud.ttf": buf("tests/fixtures/fonts/noto-serif-sub.ttf")
};

test("LY-FONTDIR: only font folders count, on the device and in the cloud only; orOS's own library is not one", async () => {
  const S = setup(tree, cloud, files);
  await S.diskLibrary(true);
  assert.deepEqual(S.fonts().map((e) => e.path + (e.cloud ? " (cloud)" : "")), [
    "/internal/Drive/PC/Documents/Γραμματοσειρές/NotoSansMono-Bold.ttf",
    "/internal/Drive/PC/Documents/Γραμματοσειρές/WinFonts/NotoSansMono-Fake.ttf",
    "/internal/Drive/PC/Documents/Γραμματοσειρές/WinFonts/NotoSerif-Cloud.ttf (cloud)",
    "/internal/Drive/PC/Documents/Γραμματοσειρές/WinFonts/Other.ttf"
  ]);
});

test("LY-FONTDIR: a file joins the library only when its family is the one the PDF names", async () => {
  const S = setup(tree, cloud, files);
  const more = await S.fontsFromFolders(["ABCDEF+NotoSansMono-Bold", "NotoSerif-Regular", "Missing-Font"], []);
  assert.equal(more, true);
  assert.deepEqual(S.kept, ["Noto Sans Mono", "Noto Serif"], "the right family from the device and from the cloud");
  assert.ok(!S.reads.some((p) => /Other\.ttf|stray/.test(p)), "files whose names do not look like the font are not read");
  assert.ok(S.reads.includes("/internal/Drive/PC/Documents/Γραμματοσειρές/WinFonts/NotoSansMono-Fake.ttf"), "a look-alike name is read");
  assert.equal(S.kept.filter((k) => k === "Noto Serif").length, 1, "the look-alike (another family) is not kept for Noto Sans Mono");
  assert.deepEqual(S.note(), { added: ["Noto Sans Mono", "Noto Serif"], ps: [] });
});

test("LY-FONTDIR: a font inside a zip in the font folder (a download as it came)", async () => {
  const t2 = JSON.parse(JSON.stringify(tree));
  t2["/internal/Drive/PC/Documents/Γραμματοσειρές"].push({ name: "FreePsd_1804138_FONT_some_font.zip" }, { name: "broken.zip" });
  const f2 = Object.assign({}, files, {
    "/internal/Drive/PC/Documents/Γραμματοσειρές/FreePsd_1804138_FONT_some_font.zip": zipOf([["__MACOSX/._NotoSansMono-Bold.ttf", Buffer.from("x")], ["fonts/NotoSansMono-Bold.ttf", Buffer.from(buf("vendor/noto/NotoSansMono-Bold.ttf"))], ["readme.txt", Buffer.from("hi")]]),
    "/internal/Drive/PC/Documents/Γραμματοσειρές/broken.zip": new ArrayBuffer(10)
  });
  delete f2["/internal/Drive/PC/Documents/Γραμματοσειρές/NotoSansMono-Bold.ttf"];
  t2["/internal/Drive/PC/Documents/Γραμματοσειρές"] = t2["/internal/Drive/PC/Documents/Γραμματοσειρές"].filter((e) => e.name !== "NotoSansMono-Bold.ttf");
  const S = setup(t2, [], f2);
  assert.equal(await S.fontsFromFolders(["NotoSansMono-Bold"], []), true);
  assert.deepEqual(S.kept, ["Noto Sans Mono"]);
});

// a copy of a font whose PostScript name (name ID 6) is another one,
// as fonts whose PDF name is not their family name
function renamedPs(file, from, to) {
  assert.equal(from.length, to.length);
  const b = Buffer.from(fs.readFileSync(path.join(ROOT, file)));
  for (const enc of [(x) => Buffer.from(x, "latin1"), (x) => Buffer.from(x, "utf16le").swap16()]) {
    const f = enc(from), t = enc(to);
    let i = b.indexOf(f);
    while (i >= 0) { t.copy(b, i); i = b.indexOf(f, i + 1); }
  }
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}

test("LY-FONTDIR2: every font in a zip counts, whatever the zip and file are called; a PostScript name finds its family", async () => {
  const odd = renamedPs("vendor/noto/NotoSansMono-Bold.ttf", "NotoSansMono-Bold", "NF-OddMonoTe-Bold");
  assert.equal(DKF.info(odd).ps, "NF-OddMonoTe-Bold");
  const t2 = { "/internal": [{ name: "Fonts", dir: true }, { name: "Drive", dir: true }], "/internal/Drive": [{ name: "Fonts", dir: true }],
    "/internal/Drive/Fonts": [{ name: "FreePsdVn.com_1804138_FONT_shop_1505137.zip" }] };
  const f2 = { "/internal/Drive/Fonts/FreePsdVn.com_1804138_FONT_shop_1505137.zip": zipOf([["some font/OLF.ttf", Buffer.from(odd)], ["some font/other.ttf", Buffer.from(buf("tests/fixtures/fonts/noto-serif-sub.ttf"))]]) };
  const S = setup(t2, [], f2);
  assert.equal(await S.fontsFromFolders(["ABCDEF+NF-OddMonoTe-Bold", "NotoSerif-Regular"], []), true);
  assert.deepEqual(S.kept.sort(), ["Noto Sans Mono", "Noto Serif"]);
  assert.deepEqual(S.alias(), { "ABCDEF+NF-OddMonoTe-Bold": "Noto Sans Mono" }, "match() looks the PDF name up by its family");
  assert.match(io, /F\.match\(fontAlias\[nm\] \|\| nm, lib/);
});

test("LY-FONTDIR: a family already in the library is not looked for", async () => {
  const S = setup(tree, cloud, files);
  const lib = [{ file: "b".repeat(64) + ".ttf", family: "Noto Sans Mono", fb: "mono", b: 1, i: 0 }];
  const more = await S.fontsFromFolders(["NotoSansMono-Bold"], lib);
  assert.equal(more, false);
  assert.deepEqual(S.reads, []);
});

test("LY-FONTDIR: wired into matchFonts and the rebuild report, strings in three languages", () => {
  assert.match(io, /return fontsFromFolders\(names\.slice\(0, 60\), lib0\)/);
  assert.match(io, /res\.report\.fontDir = fontDirNote/);
  assert.match(io, /if \(c\.err === "outlines"\) ps\[fam\] = 1/, "a PostScript-only family is reported, not kept");
  assert.match(core, /o\.fontsFromFolder = /);
  assert.match(core, /o\.fontsNeedTrueType = /);
  for (const k of ["rb.fontDir", "rb.fontPs"]) {
    assert.equal(ly.split('"' + k + '"').length - 1, 2, k + " in English and Greek");
    assert.ok(de.includes('"' + k + '"'), k + " in German");
  }
});
