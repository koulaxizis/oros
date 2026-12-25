// GL-L5-SPINE (Γλαρόλυκοι inbox 2026-12-22, Layout 10.78):
// 1. `spine … background stretch` left a back-cover picture that stops
//    exactly at the spine's right fold as it was (a strip of the dark
//    background showed on the spine): a frame that covers the whole
//    spine runs across it, also when it ends at a fold.
// 2. `pages … by_side true`: in a facing document, the pages an insertion
//    moves to the other side get the master of their new side (verso /
//    recto masters), and the new pages the master of the side they land on.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const M = require(path.join(ROOT, "designkit/model.js"));
const PRO = require(path.join(ROOT, "layout/pro.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));
const S = require(path.join(ROOT, "layout/recipesteps.js"));

const MM = 72 / 25.4;
const mmOf = (v) => Math.round(v / MM * 100) / 100;
function steps(list) { const c = CMD.check(list); assert.ok(c.ok, c.err); return c.steps; }

// a cover 150 × 220 mm, no flaps, spine 5.9 mm, bleed 3 mm
function cover() {
  const d = PRO.makeDoc(steps([{ op: "create", cover: true, title: "Δείγμα", w: 150, h: 220, mm: 3 }])[0], 10);
  CMD.apply(d, steps([{ op: "spine", mm: 5.9 }])[0], { now: 11, notes: [] });
  assert.equal(d.setup.ext.cover.spine, 5.9);
  const pg = M.pagesInOrder(d)[0];
  const img = (id, x, w) => ({ id, m: 1, t: "img", pg: pg.id, x: x * MM, y: -3 * MM, w: w * MM, h: 226 * MM, a: "a".repeat(64) + ".jpg", nm: id + ".jpg",
    iw: 2000, ih: 2800, fit: "fill", ix: 0, iy: 0, isc: 1, z: 1, ext: { alt: "υφή" } });
  // the back picture runs from the bleed over the spine to its right fold
  d.items.push(img("it-backtex", -3, 158.9));
  // a back-only picture that stops at the left fold
  d.items.push(img("it-backonly", -3, 153));
  // a front picture that starts at the spine's left fold
  d.items.push(img("it-fronttex", 150, 158.9));
  return d;
}

test("SPINE 1 a picture over back + spine, ending at a fold, runs across the spine and stretches", () => {
  const d = cover(), notes = [];
  assert.equal(CMD.apply(d, steps([{ op: "spine", mm: 6.1 }])[0], { now: 20, notes }), 0);
  assert.match(notes.join(" "), /run across the spine: it-backtex, it-fronttex; send background stretch or crop/);
  assert.ok(CMD.apply(d, steps([{ op: "spine", mm: 6.1, background: "stretch" }])[0], { now: 30, notes: [] }) > 0);
  const f = (id) => M.find(d.items, id);
  assert.equal(mmOf(f("it-backtex").x), -3);
  assert.equal(mmOf(f("it-backtex").w), 159.1, "the back picture reaches the new right fold");
  assert.equal(mmOf(f("it-backonly").w), 153, "a back-only picture stays");
  assert.equal(mmOf(f("it-backonly").x), -3);
  assert.equal(mmOf(f("it-fronttex").x), 150, "the front picture keeps the left fold");
  assert.equal(mmOf(f("it-fronttex").w), 159.1, "and still reaches the bleed");
});

test("SPINE 1 crop cuts a back + spine picture at the spine's middle", () => {
  const d = cover();
  d.items = d.items.filter((x) => x.id === "it-backtex");
  assert.ok(CMD.apply(d, steps([{ op: "spine", mm: 6.1, background: "crop" }])[0], { now: 30, notes: [], idf: () => "it-right" }) > 0);
  const l = M.find(d.items, "it-backtex"), r = M.find(d.items, "it-right");
  assert.ok(l && r, "two frames");
  assert.equal(Math.round((mmOf(l.x + l.w) - 153.05) * 10), 0, "the left one ends at the new spine's middle");
  assert.equal(Math.round(mmOf(r.x + r.w) * 10), 1561, "the right one at the new right fold");
});

// a facing book, 8 pages, verso master B on even pages, recto master C on odd
function book() {
  const d = M.newDoc({ w: 140 * MM, h: 210 * MM, facing: 1, pages: 8 }, 1);
  d.masters.push({ id: "ms-b", m: 1, name: { en: "B-Verso", el: "B-Verso" }, pre: "B" }, { id: "ms-c", m: 1, name: { en: "C-Recto", el: "C-Recto" }, pre: "C" });
  M.pagesInOrder(d).forEach((p, i) => { p.ms = i === 0 ? "ms-a" : M.sideOf(d, i) === "L" ? "ms-b" : "ms-c"; });
  return d;
}
const masters = (d) => M.pagesInOrder(d).map((p) => p.ms);
const sides = (d) => M.pagesInOrder(d).map((p, i) => M.sideOf(d, i));

test("SPINE 2 pages by_side: a page inserted mid-book keeps every later page on its side's master", () => {
  const d = book();
  assert.equal(S.apply(d, { op: "pages", n: 1, at: "after", page: 4, flow: 0, by_side: 1 }, 5), 1);
  const ms = masters(d), sd = sides(d);
  assert.equal(ms.length, 9);
  assert.equal(ms[0], "ms-a", "a master on both sides or the first page only stays");
  for (let i = 1; i < ms.length; i++) assert.equal(ms[i], sd[i] === "L" ? "ms-b" : "ms-c", "page " + (i + 1));
});

test("SPINE 2 without by_side the pages keep their masters (as before)", () => {
  const d = book(), before = masters(d);
  S.apply(d, { op: "pages", n: 1, at: "after", page: 4, flow: 0 }, 5);
  const ms = masters(d);
  assert.deepEqual(ms.slice(0, 4), before.slice(0, 4));
  assert.deepEqual(ms.slice(5), before.slice(4), "the later pages kept theirs");
});

test("SPINE 2 two pages keep the sides; a master used on both sides is left alone", () => {
  const d = book();
  S.apply(d, { op: "pages", n: 2, at: "before", page: 3, flow: 0, by_side: 1 }, 5);
  const ms = masters(d), sd = sides(d);
  for (let i = 1; i < ms.length; i++) assert.equal(ms[i], sd[i] === "L" ? "ms-b" : "ms-c");
  const e = M.newDoc({ w: 140 * MM, h: 210 * MM, facing: 1, pages: 6 }, 1);
  S.apply(e, { op: "pages", n: 1, at: "after", page: 2, flow: 0, by_side: 1 }, 5);
  assert.ok(masters(e).every((m) => m === "ms-a"));
});

test("SPINE 2 the Gate check takes by_side and its guide names it", () => {
  const st = steps([{ op: "pages", n: 1, after: 4, by_side: true }])[0];
  assert.equal(st.by_side, 1);
  assert.match(CMD.guide ? CMD.guide() : JSON.stringify(require(path.join(ROOT, "recipes/share.js")).GUIDE), /by_side true/);
});
