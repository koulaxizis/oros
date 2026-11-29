// Layout LY-PICSWAP (Chris 2026-11-29, «Στην καρδιά του βυθού» point 3):
// edit_in_app picture with frame + path replaces the file inside picture
// frames and keeps position, size, fit, crop, corners, flip, colour
// corrections, effects and the bleed fill; the document's Undo (assist.js
// restoreDoc of the copy before) brings the old file back.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const M = require(path.join(ROOT, "designkit/model.js"));
const PRO = require(path.join(ROOT, "layout/pro.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const OLD = "a".repeat(64) + ".jpg", NEW = "c".repeat(64) + ".png", FILL = "d".repeat(64) + ".jpg";

function steps(list) { const c = CMD.check(list); assert.ok(c.ok, c.err); return c.steps; }
function book() {
  const d = PRO.makeDoc(steps([{ op: "create", title: "Βυθός", w: 140, h: 210, n: 2 }])[0], 10);
  const o = M.pagesInOrder(d);
  d.items.push({ id: "it-cov", m: 1, t: "img", pg: o[0].id, x: 10, y: 20, w: 300, h: 400, a: OLD, nm: "cover-v4.jpg", iw: 1500, ih: 2000, fit: "custom", ix: -5, iy: -7, isc: 0.25, r: 4, z: 3,
    ext: { fl: "h", adj: { bc: { b: 10, c: 5 } }, fx: { sh: { x: 2, y: 2, b: 4, o: 50 } }, wpa: [[0, 0]] } });
  d.items.push({ id: "it-bf", m: 1, t: "img", pg: o[1].id, x: -9, y: -9, w: 414, h: 613, a: FILL, nm: "back-bleed.jpg", iw: 1700, ih: 2500, fit: "fill", ix: 0, iy: 0, isc: 1, z: 2,
    ext: { bf: { src: OLD, iw: 1500, ih: 2200, x: 0, y: 0, w: 396.85, h: 595.28, mode: "mirror" } } });
  d.items.push({ id: "it-lock", m: 1, t: "img", pg: o[1].id, x: 0, y: 0, w: 50, h: 50, a: OLD, nm: "x.jpg", iw: 100, ih: 100, fit: "fit", ix: 0, iy: 0, isc: 1, z: 4, lock: 1 });
  return d;
}
const PIC = { a: NEW, iw: 3000, ih: 4000, nm: "cover-v5.png" };

test("check: path takes a frame and a picture file", () => {
  assert.ok(CMD.check([{ op: "picture", frame: "it-cov", path: "Claude/Γλαρόλυκοι/cover-v5.png" }]).ok);
  assert.ok(CMD.check([{ op: "picture", frame: "it-cov", path: "local:Books/cover-v5.jpg" }]).ok);
  assert.match(CMD.check([{ op: "picture", pages: "1", path: "Claude/a.png" }]).err, /needs frame/);
  assert.match(CMD.check([{ op: "picture", frame: "it-cov", path: "Claude/a.pdf" }]).err, /picture file/);
});

test("the new file keeps the frame, its crop, flip, corrections and effects", () => {
  const d = book();
  const st = steps([{ op: "picture", frame: "it-cov", path: "Claude/cover-v5.png" }])[0];
  assert.equal(CMD.apply(JSON.parse(JSON.stringify(d)), st, { now: 50 }), 1, "preview without the file counts the frame");
  const before = JSON.parse(JSON.stringify(d));
  assert.equal(CMD.apply(d, st, { now: 50, pic: PIC }), 1);
  const it = M.find(d.items, "it-cov"), was = M.find(before.items, "it-cov");
  assert.equal(it.a, NEW); assert.equal(it.nm, "cover-v5.png"); assert.equal(it.iw, 3000); assert.equal(it.ih, 4000);
  assert.deepEqual([it.x, it.y, it.w, it.h, it.r, it.fit, it.ix, it.iy], [was.x, was.y, was.w, was.h, was.r, was.fit, was.ix, was.iy]);
  assert.equal(it.isc, 0.125, "the same shown width: isc × old iw / new iw");
  assert.equal(it.ext.fl, "h"); assert.deepEqual(it.ext.adj, was.ext.adj); assert.deepEqual(it.ext.fx, was.ext.fx);
  assert.equal(it.ext.wpa, undefined, "the old file's wrap outline goes");
  // Undo (assist.js) puts the copy before back: the old file again
  assert.equal(M.find(before.items, "it-cov").a, OLD);
});

test("a bleed fill is made again from the new file, else the frame goes back to its trim", () => {
  const d = book();
  const st = steps([{ op: "picture", frame: "it-bf", path: "Claude/back-v5.jpg" }])[0];
  const fill = { a: "e".repeat(64) + ".jpg", iw: 3100, ih: 4200, mode: "mirror", need: { o: { l: 9, t: 9, r: 9, b: 9 } } };
  assert.equal(CMD.apply(d, st, { now: 50, pic: PIC, fills: { "it-bf": fill } }), 1);
  const it = M.find(d.items, "it-bf");
  assert.equal(it.a, fill.a, "the new bleed picture");
  assert.equal(it.ext.bf.src, NEW, "Undo of a later bleed starts from the new file");
  assert.equal(it.ext.bf.mode, "mirror");
  assert.deepEqual([it.x, it.y, it.w, it.h], [-9, -9, 414.85, 613.28]);
  const d2 = book();
  assert.equal(CMD.apply(d2, st, { now: 50, pic: PIC }), 1);
  const it2 = M.find(d2.items, "it-bf");
  assert.equal(it2.a, NEW);
  assert.deepEqual([it2.x, it2.y, it2.w, it2.h, it2.fit], [0, 0, 396.85, 595.28, "fill"]);
  assert.equal(it2.ext, undefined);
});

test("locked frames and other changes in the same command", () => {
  const d = book();
  const st = steps([{ op: "picture", frame: "it-cov,it-lock", path: "Claude/cover-v5.png", flip: "none" }])[0];
  assert.equal(CMD.apply(d, st, { now: 50, pic: PIC }), 2, "the swap and the flip");
  assert.equal(M.find(d.items, "it-lock").a, OLD);
  assert.equal(M.find(d.items, "it-cov").ext.fl, undefined);
});

test("Layout reads the file before the run and the guide names path", () => {
  const pa = read("layout/proassist.js"), as = read("layout/assist.js");
  assert.match(pa, /st\.op === "picture" && st\.path/);
  assert.match(pa, /FILE_OPS = \{[^}]*picture: 1/);
  assert.match(as, /st\.op === "picture" && !!st\.path/);
  assert.match(CMD.GUIDE || read("layout/commands.js"), /path \(with frame\): the file inside those frames becomes this picture/);
});

// LY-PLACE + LY-BLEEDXY (Chris 2026-11-29, second list points 2 and 3)
function bled() {
  const d = PRO.makeDoc(steps([{ op: "create", title: "Βυθός", w: 140, h: 210, n: 3, mm: 3, slug: 5 }])[0], 10);
  d.items.push({ id: "it-t", m: 1, t: "img", pg: M.pagesInOrder(d)[0].id, x: 0, y: 0, w: 100, h: 100, a: OLD, nm: "a.jpg", iw: 100, ih: 100, fit: "fit", ix: 0, iy: 0, isc: 1, z: 5 });
  return d;
}
const MM = 72 / 25.4;
test("place: a free picture frame on top of a page", () => {
  const d = bled();
  const st = steps([{ op: "place", path: "Claude/logo.png", page: 1, x: 100, y: 10, w: 30, fit: "fill" }])[0];
  assert.equal(CMD.apply(JSON.parse(JSON.stringify(d)), st, { now: 50 }), 1, "preview counts the page");
  assert.equal(CMD.apply(d, st, { now: 50, pic: { a: NEW, iw: 300, ih: 150, nm: "logo.png" } }), 1);
  const it = d.items[d.items.length - 1];
  assert.equal(it.t, "img"); assert.equal(it.a, NEW); assert.equal(it.fit, "fill");
  assert.ok(Math.abs(it.w - 30 * MM) < 0.01 && Math.abs(it.h - 15 * MM) < 0.01, "h from the picture's proportions");
  assert.ok(Math.abs(it.x - 100 * MM) < 0.01);
  assert.equal(it.z, 21, "on top of the page's frames");
  assert.equal(CMD.apply(d, steps([{ op: "place", path: "Claude/logo.png", page: 9 }])[0], { now: 50, pic: { a: NEW, iw: 3, ih: 3 }, notes: [] }), 0, "no page 9");
  assert.match(CMD.check([{ op: "place", path: "Claude/a.pdf", page: 1 }]).err, /picture file/);
  assert.match(CMD.check([{ op: "place", page: 1 }]).err, /path is missing/);
});

test("framemod: negative x y into the bleed and slug, order and page", () => {
  const d = bled();
  const it = () => M.find(d.items, "it-t");
  assert.equal(CMD.apply(d, steps([{ op: "framemod", frame: "it-t", x: -3, y: -3, w: 146, h: 216 }])[0], { now: 50 }), 1);
  assert.ok(Math.abs(it().x + 3 * MM) < 0.01 && Math.abs(it().y + 3 * MM) < 0.01, "to the bleed edge");
  assert.ok(Math.abs(it().w - 146 * MM) < 0.01, "trim + 2 × bleed");
  CMD.apply(d, steps([{ op: "framemod", frame: "it-t", x: -50 }])[0], { now: 51 });
  assert.ok(Math.abs(it().x + 8 * MM) < 0.01, "no further than bleed + slug");
  const x0 = it().x;
  CMD.apply(d, steps([{ op: "framemod", frame: "it-t", x: -1, opacity: 50 }])[0], { now: 52 });
  assert.equal(it().x, x0, "-1 still leaves it as it is");
  d.items.push({ id: "it-u", m: 1, t: "img", pg: it().pg, x: 0, y: 0, w: 10, h: 10, a: OLD, iw: 1, ih: 1, fit: "fit", ix: 0, iy: 0, isc: 1, z: 9 });
  assert.equal(CMD.apply(d, steps([{ op: "framemod", frame: "it-t", order: "front" }])[0], { now: 53 }), 1);
  assert.ok(it().z > M.find(d.items, "it-u").z);
  assert.equal(CMD.apply(d, steps([{ op: "framemod", frame: "it-t", order: "front" }])[0], { now: 54 }), 0, "already in front");
  CMD.apply(d, steps([{ op: "framemod", frame: "it-t", order: "backward" }])[0], { now: 55 });
  assert.ok(it().z < M.find(d.items, "it-u").z);
  assert.equal(CMD.apply(d, steps([{ op: "framemod", frame: "it-t", page: 3 }])[0], { now: 56 }), 1);
  assert.equal(it().pg, M.pagesInOrder(d)[2].id);
});

// GATE-ONCE (Chris 2026-11-29 A1): Undo after the document changed since
test("pagesBack: the pages a change removed come back in their places, newer work stays", () => {
  const d = PRO.makeDoc(steps([{ op: "create", title: "Βυθός", w: 140, h: 210, n: 4 }])[0], 10);
  const o = M.pagesInOrder(d);
  d.items.push({ id: "it-sp", m: 1, t: "img", pg: o[2].id, x: 0, y: 0, w: 10, h: 10, a: OLD, iw: 1, ih: 1, fit: "fit", ix: 0, iy: 0, isc: 1, z: 2 });
  const before = JSON.parse(JSON.stringify(d));
  assert.equal(CMD.apply(d, steps([{ op: "delpages", first: 3, last: 4 }])[0], { now: 50 }), 2);
  assert.equal(d.pages.length, 2);
  // the owner works on afterwards: a new frame on page 1
  d.items.push({ id: "it-new", m: 60, t: "img", pg: o[0].id, x: 5, y: 5, w: 10, h: 10, a: NEW, iw: 1, ih: 1, fit: "fit", ix: 0, iy: 0, isc: 1, z: 3 });
  const pb = PRO.pagesBack(d, before, 70);
  assert.equal(pb.n, 2);
  assert.deepEqual(M.pagesInOrder(pb.doc).map((p) => p.id), o.map((p) => p.id), "in their old places");
  assert.ok(M.find(pb.doc.items, "it-sp"), "their frames too");
  assert.ok(M.find(pb.doc.items, "it-new"), "newer work stays");
  assert.equal(pb.doc.tombs[o[2].id], undefined, "no tombstone keeps them away");
  assert.ok(M.find(pb.doc.pages, o[2].id).m >= 70, "newer than the deletion, so a sync keeps them");
  assert.equal(PRO.pagesBack(pb.doc, before, 80).n, 0, "nothing more to bring back");
  const as = read("layout/assist.js");
  assert.match(as, /var pb = P\.pagesBack\(d, s\.before, now0\);/);
  assert.match(as, /back\(key, \{ ok: 1, part: 1, pages: nb \}\);/);
});
