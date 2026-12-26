// Atelier wave 3 of the Canva-level plan: the Greek occasion sets
// (atelier/templates-sets.js, SETS-1) and Styles / Other style
// (atelier/restyle.js, RESTYLE-1). Text heights are measured with the
// real Noto fonts, in English and Greek.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const T = require(path.join(ROOT, "designkit/text.js"));
require(path.join(ROOT, "designkit/model.js"));
require(path.join(ROOT, "designkit/fx.js"));
const AX = require(path.join(ROOT, "atelier/ax.js"));
const TPL = require(path.join(ROOT, "atelier/templates.js"));
require(path.join(ROOT, "atelier/templates-more.js"));
require(path.join(ROOT, "atelier/templates-sets.js"));
const RS = require(path.join(ROOT, "atelier/restyle.js"));

T.allKeys().forEach((k) => {
  const b = fs.readFileSync(path.join(ROOT, "vendor/noto", T.fontFile(k)));
  T.register(k, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
});

const SETS = TPL.list.filter((t) => t.cat === "sets");

test("thirty occasions, each a post, a story and a printed piece, in the first category", () => {
  assert.equal(TPL.SETS.length, 30);
  assert.equal(SETS.length, 90);
  assert.equal(TPL.CATS[0][0], "sets");
  assert.ok(TPL.CATS[0][1] && TPL.CATS[0][2]);
  TPL.SETS.forEach((s) => {
    const mine = SETS.filter((t) => t.set === s);
    assert.deepEqual(mine.map((t) => t.id.split("-").pop()).slice(0, 2), ["post", "story"], s);
    assert.equal(mine.length, 3, s);
  });
  const ids = TPL.list.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, "ids are unique in the library");
  SETS.forEach((t) => {
    assert.ok(t.en && t.el && t.tags.en && t.tags.el, t.id);
    assert.ok(t.pages[0].items.length <= 120, t.id + ": not too many elements");
  });
});

test("every set text exists in English and Greek", () => {
  const src = read("atelier/templates-sets.js");
  const i = src.indexOf("  var S = {"), j = src.indexOf("\n  };\n", i);
  const S = new Function("return " + src.slice(i + "  var S = ".length, j + 4).replace(/;\s*$/, ""))();
  assert.deepEqual(Object.keys(S.el).sort(), Object.keys(S.en).sort());
  Object.keys(S.en).forEach((k) => assert.ok(String(S.en[k]).trim() && String(S.el[k]).trim(), k));
});

test("the texts of every set template are on the page and do not overlap, in English and Greek", () => {
  ["en", "el"].forEach((lang) => {
    SETS.forEach((tpl) => {
      const d = AX.fromTemplate(tpl, lang, 1);
      const texts = d.items.filter((it) => it.ax && it.ax.k === "text").sort((a, b) => a.y - b.y);
      assert.equal(texts.length, 4, tpl.id);
      texts.forEach((it, k) => {
        assert.ok(it.x >= 0 && it.x + it.w <= d.setup.w + 0.5, tpl.id + " " + lang + ": inside across");
        // above the bottom Greek key band where there is one
        const floor = d.setup.h - (/march25|oct28/.test(tpl.set) ? Math.min(d.setup.w, d.setup.h) * 0.152 : 0);
        assert.ok(it.y >= 0 && it.y + it.h <= floor + 0.5, tpl.id + " " + lang + ": text " + (k + 1) + " inside the page");
        if (k) assert.ok(texts[k - 1].y + texts[k - 1].h <= it.y + 1, tpl.id + " " + lang + ": text " + k + " overlaps text " + (k + 1));
      });
    });
  });
});

test("the icons the sets use are in the bundled library", () => {
  const ICONS = require(path.join(ROOT, "atelier/library/icons.js"));
  const have = new Set(ICONS.list.map((e) => e[0]));
  SETS.forEach((tpl) => tpl.pages[0].items.filter((s) => s.k === "icon").forEach((s) => assert.ok(have.has(s.ico), tpl.id + ": " + s.ico)));
});

test("restyle: 24 palettes of five colours dark to light, 12 font pairs with Greek, 288 looks", () => {
  assert.equal(RS.PALETTES.length, 24);
  RS.PALETTES.forEach((p) => {
    assert.equal(p.c.length, 5, p.id);
    assert.ok(RS.STR.en["rs.p." + p.id] && RS.STR.el["rs.p." + p.id], p.id);
    p.c.forEach((c) => assert.match(c, /^#[0-9a-f]{6}$/));
    const L = p.c.map(RS.lum);
    // the darkest and the lightest are readable on each other
    assert.ok((Math.max(...L) + 0.05) / (Math.min(...L) + 0.05) >= 7, p.id + ": contrast");
  });
  assert.equal(RS.PAIRS.length, 12);
  RS.PAIRS.forEach((f) => [f.head, f.body].forEach((id) => assert.ok(/^(serif|sans|fs_[a-z0-9]+(_[a-z0-9]+)*)$/.test(id), f.id + " " + id)));
  const o = RS.order("ds-abc");
  assert.equal(o.length, 288);
  assert.equal(new Set(o.map((x) => x.join())).size, 288);
  assert.deepEqual(RS.order("ds-abc"), o, "the same design walks the same order");
  assert.notDeepEqual(RS.order("ds-xyz"), o);
});

test("restyle keeps light on dark, leaves photos and locked elements, heads and body by size", () => {
  const d = { items: [
    { id: "bg", pg: "p", ax: { k: "shape", bg: 1, fc: "#ffffff" }, lock: 1 },
    { id: "a", pg: "p", ax: { k: "text", fc: "#111111", size: 90, font: "sans" } },
    { id: "b", pg: "p", ax: { k: "text", fc: "#ff0000", size: 30, font: "sans" } },
    { id: "c", pg: "p", ax: { k: "text", fc: "#111111", size: 28, font: "sans" } },
    { id: "s", pg: "p", ax: { k: "shape", fc: "#ff0000", g: { a: "#ff0000", b: "#ffffff" } } },
    { id: "ph", pg: "p", ax: { k: "photo", fc: "#123456" } },
    { id: "lk", pg: "p", lock: 1, ax: { k: "shape", fc: "#00ff00" } }
  ] };
  const pal = RS.PALETTES.find((p) => p.id === "aegean").c;
  const fonts = {}, touched = [];
  const n = RS.restyle(d, pal, RS.PAIRS.find((f) => f.id === "didot"), (it, id) => { fonts[it.id] = id; it.ax.font = id; }, (it) => touched.push(it.id));
  const by = (id) => d.items.find((x) => x.id === id).ax;
  assert.equal(by("bg").fc, "#f8fbff", "the lightest stays the lightest (the background, locked, still changes)");
  assert.equal(by("a").fc, "#0b2545", "the darkest stays the darkest");
  assert.equal(by("ph").fc, "#123456", "a photo keeps its colours");
  assert.equal(by("lk").fc, "#00ff00", "a locked element keeps its colours");
  assert.equal(by("s").g.b, "#f8fbff");
  assert.equal(fonts.a, "fs_gfs_didot", "the big text is a heading");
  assert.equal(fonts.b, "sans");
  assert.equal(fonts.c, "sans");
  assert.ok(n >= 4 && touched.indexOf("ph") < 0);
  // colours only
  const before = JSON.stringify(d);
  RS.restyle(d, null, null, () => assert.fail("no font"), null);
  assert.equal(JSON.stringify(d), before, "nothing to put on: nothing changes");
});

test("loaded with the app, in the Templates panel, strings EN and EL, help", () => {
  const html = read("atelier/index.html"), rs = read("atelier/restyle.js");
  assert.match(html, /<script src="templates-more\.js\?v=[^"]+"><\/script>\s*<script src="templates-sets\.js\?v=/);
  assert.match(html, /<script src="restyle\.js\?v=/);
  assert.match(read("atelier/panels.js"), /if \(AT\.restyle && AT\.doc\) AT\.restyle\.section\(body\);/);
  assert.deepEqual(Object.keys(RS.STR.el).sort(), Object.keys(RS.STR.en).sort(), "EN and EL");
  assert.doesNotMatch(rs, /innerHTML/);
  assert.match(rs, /if \(!n\) return false;/, "nothing changed: no undo step");
  assert.match(read("atelier/help.en.txt"), /\*\*Other style\.\*\*/);
  assert.match(read("atelier/help.el.txt"), /\*\*Άλλο στυλ\.\*\*/);
  assert.match(read("atelier/help.en.txt"), /\*\*Greek occasions\.\*\*/);
  assert.match(read("atelier/help.el.txt"), /\*\*Ελληνικές γιορτές\.\*\*/);
});
