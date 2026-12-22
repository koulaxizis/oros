// Graphics packs (Atelier wave PK-1, the Canva-level plan wave 1):
// designkit/packs.js (catalog, checks, search), the icon element that
// carries its own outlines (atelier/ax.js iconOwn, draw.js, webout.js),
// the selection's colours (colorsOf, recolorItem) and the panel's wiring.
// With OROS_MODELS=<koulaxizis/oros-models checkout> the mirror's files
// are checked against the catalog too.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const PK = require(path.join(ROOT, "designkit/packs.js"));
const MEDIA = require(path.join(ROOT, "designkit/media.js"));
const T = require(path.join(ROOT, "designkit/text.js"));
const AX = require(path.join(ROOT, "atelier/ax.js"));
const WB = require(path.join(ROOT, "atelier/webout.js"));

T.allKeys().forEach((k) => {
  const b = fs.readFileSync(path.join(ROOT, "vendor/noto", T.fontFile(k)));
  T.register(k, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
});

test("catalog: every pack is pinned by size and SHA-256 and every set names real packs", () => {
  const ids = Object.keys(PK.PACKS);
  assert.ok(ids.length >= 10, "the packs of wave 1");
  ids.forEach((id) => {
    const p = PK.PACKS[id];
    assert.match(p.file, /^[a-z0-9-]+\.json$/, id);
    assert.match(p.sha, /^[0-9a-f]{64}$/, id);
    assert.ok(p.size > 1000 && p.count > 100, id);
    assert.ok(["mono", "color"].includes(p.kind), id);
    assert.ok(["MIT", "ISC"].includes(p.lic), id + ": only licences free for any use");
    assert.match(p.url, /^https:\/\//, id);
  });
  PK.SETS.forEach((s) => s.packs.forEach((id) => assert.ok(PK.PACKS[id], s.id + " → " + id)));
  assert.equal(PK.MIRROR, "https://koulaxizis.github.io/oros-models/assets/");
});

test("mirror files match the catalog (OROS_MODELS checkout)", { skip: !process.env.OROS_MODELS }, () => {
  const dir = path.join(process.env.OROS_MODELS, "assets");
  Object.keys(PK.PACKS).forEach((id) => {
    const P = PK.PACKS[id], buf = fs.readFileSync(path.join(dir, P.file));
    assert.equal(buf.length, P.size, id);
    assert.equal(crypto.createHash("sha256").update(buf).digest("hex"), P.sha, id);
    const pack = PK.checkPack(JSON.parse(buf.toString("utf8")), id);
    assert.ok(pack, id);
    assert.equal(pack.items.length, P.count, id);
    if (pack.kind === "mono") pack.items.forEach((it) => assert.ok(PK.iconExt(pack, it), id + " " + it[0]));
    else pack.items.forEach((it) => assert.doesNotMatch(it[3], /<script|on[a-z]+=|javascript:/i, id + " " + it[0]));
  });
});

test("normIcon keeps only checked path data", () => {
  assert.deepEqual(PK.normIcon({ v: 24, f: 0, p: ["M3 12h18", "M12 3v18"] }), { f: 0, p: ["M3 12h18", "M12 3v18"], v: 24 });
  assert.deepEqual(PK.normIcon({ v: 256, f: 7, p: ["M0 0L1 1Z"] }), { f: 1, p: ["M0 0L1 1Z"], v: 256 });
  assert.equal(PK.normIcon({ v: 24, p: ['M0 0"/><script>alert(1)</script>'] }), null, "markup is never path data");
  assert.equal(PK.normIcon({ v: 24, p: ["M0 0 url(x)"] }), null);
  assert.equal(PK.normIcon({ v: 23, p: ["M0 0"] }), null, "unknown box");
  assert.equal(PK.normIcon({ v: 24, p: [] }), null);
  assert.equal(PK.normIcon({ v: 24, p: ["M0 0" + " L1 1".repeat(800)] }), null, "too long for one path");
  assert.equal(PK.normIcon(null), null);
  assert.equal(PK.normIcon([1]), null);
});

test("search: every word must match, Greek through synonyms, names first", () => {
  const pack = { v: 1, id: "x", kind: "mono", vb: 24, mode: "s", cats: ["a", "b"], items: [
    ["heart-broken", 0, "heart broken love sad", ["M0 0"]],
    ["heart", 1, "heart love like", ["M0 0"]],
    ["star", 1, "star favourite", ["M0 0"]]
  ] };
  assert.deepEqual(PK.search(pack, "heart").map((i) => i[0]), ["heart", "heart-broken"]);
  assert.deepEqual(PK.search(pack, "heart sad").map((i) => i[0]), ["heart-broken"]);
  assert.deepEqual(PK.search(pack, "").length, 3);
  assert.deepEqual(PK.search(pack, "heart", { cat: 0 }).map((i) => i[0]), ["heart-broken"]);
  const syn = (w) => (w === PK.fold("καρδιά") ? ["heart"] : []);
  assert.deepEqual(PK.search(pack, "Καρδιά", { syn }).map((i) => i[0]), ["heart", "heart-broken"]);
  assert.equal(PK.fold("Καρδιάς"), "καρδιασ");
  assert.deepEqual(PK.search(pack, "lov").map((i) => i[0]).sort(), ["heart", "heart-broken"], "word starts match");
});

test("checkPack refuses anything that is not a pack of that id", () => {
  assert.equal(PK.checkPack({ v: 1, id: "a", kind: "mono", items: [], cats: [] }, "b"), null);
  assert.equal(PK.checkPack({ v: 2, id: "a", kind: "mono", items: [], cats: [] }, "a"), null);
  assert.equal(PK.checkPack({ v: 1, id: "a", kind: "font", items: [], cats: [] }, "a"), null);
  assert.ok(PK.checkPack({ v: 1, id: "a", kind: "color", items: [], cats: [] }, "a"));
});

test("a pack icon carries its own outlines and draws without the pack", () => {
  const d = AX.newDesign({ name: "Packs", w: 800, h: 600, bg: "#ffffff" }, 1);
  const pg = d.pages[0].id;
  const pack = { v: 1, id: "phosphor-fill", kind: "mono", vb: 256, mode: "f", sw: 0, cats: ["x"], items: [["heart", 0, "heart", ["M128 32L224 224H32Z"]]] };
  const ip = PK.iconExt(pack, pack.items[0]);
  const cr = MEDIA.normCredit({ src: "orospacks", id: "orospacks:phosphor-fill/heart", kind: "icon", title: "heart", author: "Phosphor Icons", page: "https://phosphoricons.com", lic: "permissive", licUrl: PK.MIRROR + "LICENSE-phosphor.txt" });
  assert.ok(cr, "the packs have a credit source");
  const it = AX.addItem(d, pg, { k: "icon", ico: "pk-heart", sc: "#ff0000", x: 10, y: 10, w: 100, h: 100, sw: 0, ext: { ip }, cr }, 1);
  assert.ok(it);
  assert.equal(it.ax.ico, "pk-heart");
  assert.deepEqual(AX.iconOwn(it), ip);
  assert.equal(it.ax.cr.src, "orospacks");
  const svg = WB.svgFile(d, pg, { fonts: false }, {}).svg;
  assert.match(svg, /<path d="M128 32L224 224H32Z"\/>/);
  assert.match(svg, /fill="#ff0000" stroke="none"/);
  // a changed outline is not drawn
  it.ext.ip.p = ['M0 0"/><script>'];
  assert.equal(AX.iconOwn(it), null);
  assert.doesNotMatch(WB.svgFile(d, pg, { fonts: false }, {}).svg, /script/);
  // MEDIA: the packs are never a search source
  assert.ok(!MEDIA.sourcesFor("icon", {}).includes("orospacks"));
});

test("colours of a selection and changing one everywhere in it", () => {
  const d = AX.newDesign({ name: "C", w: 400, h: 400, bg: "#ffffff" }, 1);
  const pg = d.pages[0].id;
  const a = AX.addItem(d, pg, { k: "shape", shp: "rect", fc: "#F8312F", sc: "#000000", sw: 1, w: 10, h: 10 }, 1);
  const b = AX.addItem(d, pg, { k: "shape", shp: "circle", fc: "#f8312f", w: 10, h: 10 }, 1);
  const c = AX.addItem(d, pg, { k: "shape", shp: "rect", g: { a: "#ca0b4a", b: "#f8312f", ang: 90 }, w: 10, h: 10 }, 1);
  assert.deepEqual(AX.colorsOf([a, b, c]), ["#f8312f", "#000000", "#ca0b4a"]);
  [a, b, c].forEach((x) => AX.recolorItem(x, "#F8312F", "#00AA00"));
  assert.equal(a.ax.fc, "#00aa00"); assert.equal(b.ax.fc, "#00aa00"); assert.equal(c.ax.g.b, "#00aa00");
  assert.equal(a.ax.sc, "#000000", "other colours stay");
  assert.equal(AX.recolorItem(a, "#123456", "#654321"), false, "nothing to change");
  assert.equal(AX.recolorItem(a, "red", "#654321"), false, "only #rrggbb");
});

test("wiring: scripts loaded, strings in three languages, the panel uses the checks", () => {
  const html = read("atelier/index.html");
  assert.match(html, /designkit\/packs\.js/);
  assert.match(html, /<script src="packs\.js/);
  const ui = read("atelier/packs.js");
  assert.match(ui, /PK\.iconExt\(pack, item\)/, "icons go through the check");
  assert.match(ui, /sanitizeSvg\(item\[3\]\)/, "emoji thumbnails are sanitized pictures");
  assert.doesNotMatch(ui, /innerHTML\s*=\s*[^"\s]/, "no markup from a pack");
  const de = read("i18n/de/atelier.js");
  const keys = ui.match(/"pk\.[a-zA-Z.-]+":/g).map((k) => k.slice(1, -2));
  new Set(keys).forEach((k) => assert.ok(de.includes('"' + k + '"'), "German: " + k));
  ["ctx.colors", "ctx.colorOne", "ctx.colorsHint"].forEach((k) => {
    assert.ok(read("atelier/core.js").includes('"' + k + '"'));
    assert.ok(de.includes('"' + k + '"'), "German: " + k);
  });
});
