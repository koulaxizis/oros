// Layout E2 (Chris 2026-11-29): the barcode command, an ISBN as a
// vector EAN-13 (with an EAN-5 price code), at least 80 % with its
// quiet zones, the ISBN from the linked Publishing title and never
// made up, read back by read_in_app.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PRO = require(path.join(ROOT, "layout/pro.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));
const CV = require(path.join(ROOT, "designkit/cover.js"));

const MM = 72 / 25.4;
function steps(list) { const c = CMD.check(list); assert.ok(c.ok, c.err); return c.steps; }
function bad(list, re) { const c = CMD.check(list); assert.equal(c.ok, false); assert.match(c.err, re); }
function book(name) { const d = PRO.makeDoc(steps([{ op: "create", title: name || "Βυθός", w: 140, h: 210, n: 2 }])[0], 10); return d; }
const PUB = { titles: [{ id: "t1", m: 5, t: "Στην καρδιά του βυθού", fmts: [{ id: "f1", k: "eb", isbn: "978-618-5321-01-7" }, { id: "f2", k: "pb", isbn: "978-618-5321-00-0" }] }] };

test("E2 barcode: the checks (valid ISBN, 5-digit price code, never under 80 %)", () => {
  bad([{ op: "barcode", isbn: "978-618-5321-00-1" }], /not a valid ISBN/);
  bad([{ op: "barcode", isbn: "9786185321000", price_code: "9000" }], /price_code is 5 digits/);
  bad([{ op: "barcode", isbn: "9786185321000", w: 29 }], /at least 80% of its size: w 29\.9 mm/);
  bad([{ op: "barcode", isbn: "9786185321000", price_code: "90000", w: 44 }], /w 44\.4 mm/);
  bad([{ op: "barcode", isbn: "9786185321000", h: 20 }], /h 24 mm/);
  assert.ok(CMD.check([{ op: "barcode", isbn: "ISBN 978-618-5321-00-0", w: 29.9 }]).ok);
  assert.ok(CMD.check([{ op: "barcode", isbn: "0-306-40615-2" }]).ok, "an ISBN-10 is taken as its ISBN-13");
});

test("E2 barcode: a vector EAN-13 with its quiet zones, black ink on white, read back", () => {
  const d = book();
  const [st] = steps([{ op: "barcode", isbn: "978-618-5321-00-0", page: 2, x: 20, y: 150 }]);
  const n = CMD.apply(d, st, { now: 50, pub: null });
  assert.equal(n, 6, "white box, ISBN line, bars, the digits in three places");
  const bars = d.items.filter((x) => x.ext && x.ext.bc)[0];
  assert.equal(bars.t, "path");
  assert.equal(bars.d, CV.barsPath("9786185321000", 22.6 / 24.2));
  assert.ok((bars.d.match(/Z/g) || []).length >= 25, "bars as one vector outline");
  const box = d.items.filter((x) => x.grp === bars.grp && x.t === "rect")[0];
  assert.ok(Math.abs(box.w / MM - 37.29) < 0.01 && Math.abs(box.h / MM - 30) < 0.01, "100 %: 37.29 × 30 mm");
  assert.ok(Math.abs((bars.x - box.x) / MM - 11 * 0.33) < 0.01, "11 modules of quiet zone on the left");
  assert.ok(Math.abs((box.x + box.w - bars.x - bars.w) / MM - 7 * 0.33) < 0.01, "7 on the right");
  const black = d.swatches.filter((w) => w.id === bars.fill)[0];
  assert.deepEqual([black.mode, black.v], ["cmyk", [0, 0, 0, 100]]);
  const texts = d.items.filter((x) => x.grp === bars.grp && x.t === "text").map((x) => d.stories.filter((s) => s.id === x.story)[0].paras[0].runs[0].t);
  assert.deepEqual(texts, ["ISBN 978-618-5321-00-0", "9", "786185", "321000"]);
  const o = CMD.outline(d);
  assert.equal(o.barcodes.length, 1);
  assert.deepEqual([o.barcodes[0].page, o.barcodes[0].isbn, o.barcodes[0].x_mm, o.barcodes[0].y_mm, o.barcodes[0].w_mm, o.barcodes[0].h_mm, o.barcodes[0].scale_percent], [2, "9786185321000", 20, 150, 37.3, 30, 100]);
  assert.equal(o.barcodes[0].frames.length, 6);
});

test("E2 barcode: price code, scale, the ISBN from Publishing and never made up", () => {
  const d = book("Στην καρδιά του βυθού");
  // the document's name matches a Publishing title: its paperback's ISBN
  const notes = [];
  const [st] = steps([{ op: "barcode", price_code: "90000", w: 50 }]);
  assert.equal(CMD.apply(d, st, { now: 50, pub: PUB, notes }), 8, "with the add-on's digits and bars");
  const bars = d.items.filter((x) => x.ext && x.ext.bc)[0];
  assert.deepEqual([bars.ext.bc.isbn, bars.ext.bc.add, bars.ext.bc.sc], ["9786185321000", "90000", 90]);
  const box = d.items.filter((x) => x.grp === bars.grp && x.t === "rect")[0];
  assert.ok(Math.abs(box.w / MM - 50) < 0.01);
  assert.ok(d.pstyles.some((p) => p.name === "Barcode digits 90%" && p.font === "mono"));
  // linked by setup.ext.pub wins over the name
  const d2 = book("Άλλο");
  d2.setup.ext = { pub: "t1" };
  assert.equal(PRO.pubIsbn(d2, PUB), "978-618-5321-00-0");
  // an ISBN that is not the linked title's is refused
  const n2 = [];
  const [other] = steps([{ op: "barcode", isbn: "9789605000004" }]);
  assert.equal(CMD.apply(d2, other, { now: 60, pub: PUB, notes: n2 }), 0);
  assert.deepEqual(n2, ["isbnDiffers"]);
  // no title and no isbn: nothing
  const d3 = book("Χωρίς τίτλο"), n3 = [];
  const [none] = steps([{ op: "barcode" }]);
  assert.equal(CMD.apply(d3, none, { now: 70, pub: PUB, notes: n3 }), 0);
  assert.deepEqual(n3, ["noIsbn"]);
  assert.equal(d3.items.filter((x) => x.ext && x.ext.bc).length, 0);
  // default place: 15 mm from the bottom right corner of the page
  const d4 = book();
  CMD.apply(d4, steps([{ op: "barcode", isbn: "9786185321000" }])[0], { now: 80, pub: null });
  const b4 = d4.items.filter((x) => x.t === "rect" && x.grp).pop();
  assert.ok(Math.abs((140 * MM - b4.x - b4.w) / MM - 15) < 0.01 && Math.abs((210 * MM - b4.y - b4.h) / MM - 15) < 0.01);
  assert.ok(CMD.GUIDE.indexOf("\nbarcode:") > 0);
});
