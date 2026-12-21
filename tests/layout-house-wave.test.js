// House style wave (shared inbox chat-20261212-7 #2/#4, -8, -9, -10):
// a house style's pages are front, body or back by what is on them
// (or by hand, pagerole) every time it is used; a house style can be
// learned again; empty and picture pages are no front or back matter;
// the works' names become fields; contents numbers right-aligned with
// dot leaders; house jobs wait for an open window instead of "busy".
// Synthetic books only.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const { book } = require("./layout-books.js");
const T = require(path.join(ROOT, "designkit/text.js"));
const M = require(path.join(ROOT, "designkit/model.js"));
const H = require(path.join(ROOT, "layout/house.js"));
const A = require(path.join(ROOT, "layout/autolay.js"));
const PRO = require(path.join(ROOT, "layout/pro.js"));
const C = require(path.join(ROOT, "layout/commands.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const textOf = (p) => (p.runs || []).map((r) => r.t || "").join("");

function run(d, list) { const c = C.check(list); assert.ok(c.ok, c.err); const env = { notes: [] }; let n = 0; c.steps.forEach((s) => { n += C.apply(d, s, env); }); return { n, env }; }
function house() { return H.learn([book("One", 3, 11, { isbn: 1 }), book("Two", 2, 11, { isbn: 1 })], { now: 5, name: "Prose" }).doc; }
const roles = (d) => H.pageRoles(d).map((r) => ({ front: "F", body: "B", back: "K" })[r.role]).join("");

test("a learned house style: its pages' parts as before", () => {
  const d = house();
  assert.equal(roles(d), "FFBK");
  assert.equal(H.canon(d, 9), d);   // nothing to change
});

test("a house style edited by hand: a sample chapter and no body page mark still splits front, body, back", () => {
  const d = house(), ro = H.houseOf(d).roles, order = M.pagesInOrder(d);
  // the body page loses its mark and gets a sample chapter over two pages
  delete order[2].ext.hs;
  const sid = "st-sample";
  d.stories.push({ id: sid, m: 1, paras: [{ ps: ro.title, runs: [{ t: "Δείγμα" }] }].concat(Array.from({ length: 14 }, (_, k) => ({ ps: ro.body, runs: [{ t: "λέξεις ".repeat(60) + k }] }))) });
  const p2 = { id: "pg-x2", m: 1, pos: (order[2].pos + order[3].pos) / 2, ms: order[2].ms };
  d.pages.push(p2);
  const fr = (pg, seq) => ({ id: "it-s" + seq, m: 1, t: "text", pg, x: 50, y: 50, w: 300, h: 500, story: sid, seq, z: 1 });
  d.items.push(fr(order[2].id, 1), fr(p2.id, 2));
  let nd = M.normDoc(d);
  assert.equal(roles(nd), "FFBBK");
  // the second sample page emptied: it is no body page any more
  nd.items = nd.items.filter((it) => it.id !== "it-s2");
  assert.equal(roles(nd), "FFBKK");
  // by hand
  const r = run(nd, [{ op: "pagerole", pages: "4", role: "body" }, { op: "pagerole", pages: "5", role: "back" }]);
  assert.equal(r.n, 2);
  assert.equal(roles(nd), "FFBBK");
  assert.equal(M.pagesInOrder(nd)[3].ext.hsr, "body");
  // canon: front pages, one empty body page, back pages
  const c = H.canon(nd, 9);
  assert.equal(roles(c), "FFBK");
  assert.ok(!c.items.some((it) => it.story === sid));
  assert.equal(M.pagesInOrder(c).filter((p) => p.ext && p.ext.hs === "body").length, 1);
  // house_pages copies the parts
  const bk = M.normDoc(M.newDoc({ name: "B", pages: 3 }, 1));
  const out = PRO.housePages(bk, nd, {}, { where: "both" }, 9);
  assert.equal(out.front, 2);
  assert.equal(out.back, 1);
  // read back: each page's part
  const o = C.outline(nd);
  assert.equal(o.page_list[3].part, "body (set)");
  assert.equal(o.page_list[0].part, "front");
  run(nd, [{ op: "pagerole", pages: "4-5", role: "auto" }]);
  assert.equal(M.pagesInOrder(nd)[3].ext.hsr, undefined);
  assert.equal(roles(nd), "FFBKK");
});

test("no body page and no titles: everything is front matter, as before", () => {
  const d = house();
  M.pagesInOrder(d).forEach((p) => { delete p.ext.hs; });
  d.items = d.items.filter((it) => it.pg === M.pagesInOrder(d)[0].id || M.find(d.masters, it.pg));
  assert.ok(/^F+$/.test(roles(M.normDoc(d))));
});

test("learning: empty and picture pages are no front or back matter; a house style learns again", () => {
  // all pages empty but the body: no front or back pages
  const b = book("Empty", 2, 11, { isbn: 1 }), keep = new Set();
  b.stories.forEach((s) => { if (/^st-c\d/.test(s.id)) keep.add(s.id); });
  b.items = b.items.filter((it) => it.t !== "text" || keep.has(it.story));
  const s = H.study(M.normDoc(b));
  assert.equal(s.front.length, 0);
  assert.equal(s.back.length, 0);
  // picture pages at the end are no back matter
  const p = book("Pics", 2, 11, { isbn: 1 }), last = M.pagesInOrder(p).slice(-1)[0];
  for (let k = 0; k < 3; k++) {
    const pg = { id: "pg-pic" + k, m: 1, pos: last.pos + 1 + k, ms: last.ms };
    p.pages.push(pg);
    p.items.push({ id: "it-pic" + k, m: 1, t: "img", pg: pg.id, x: 0, y: 0, w: p.setup.w, h: p.setup.h, a: "a".repeat(64) + ".jpg", iw: 800, ih: 1200, z: 1 });
  }
  const sp = H.study(M.normDoc(p));
  assert.ok(!sp.back.some((id) => /^pg-pic/.test(id)), JSON.stringify(sp.back));
  // a house style is learned again from itself (its roles, its parts)
  const hs = house();
  const again = H.learn([hs], { now: 7, name: "Prose 2" });
  assert.ok(again && again.doc);
  assert.equal(again.report.front, 2);
  assert.equal(H.houseOf(again.doc).roles.title, H.houseOf(hs).roles.title);
});

test("learning: the work's author, title and subtitle become fields", () => {
  const b = book("Ο φάρος", 2, 11, { isbn: 1 });
  b.stories.find((s) => s.id === "st-copy").paras.push({ ps: "ps-nt", runs: [{ t: "Κείμενο: Μαρία Παπαδοπούλου" }] });
  const res = H.learn([b], { now: 5, name: "H", metas: { [b.id]: { author: "Μαρία Παπαδοπούλου", title: "Ο φάρος" } } });
  const all = res.doc.stories.map((s) => s.paras.map(textOf).join("\n")).join("\n");
  assert.match(all, /Κείμενο: \{author\}/);
  assert.doesNotMatch(all, /Μαρία Παπαδοπούλου/);
  assert.ok(res.report.names >= 1);
});

test("contents: numbers end at the right edge with dot leaders", () => {
  const d = M.normDoc(M.newDoc({ name: "t", w: 400, h: 600, pages: 1, facing: 0 }, 1));
  run(d, [{ op: "defstyle", name: "Entry", right_tab: "dots" }]);
  const ps = d.pstyles.find((s) => s.name === "Entry");
  assert.equal(ps.ext.tabr, ".");
  assert.equal(C.outline(d).paragraph_styles.find((s) => s.name === "Entry").right_tab, "dots");
  d.stories.push({ id: "st-t", m: 1, h: [], paras: [{ ps: ps.id, runs: [{ t: "Κεφάλαιο πρώτο\t12" }] }] });
  d.items.push({ id: "it-t", m: 1, t: "text", pg: M.pagesInOrder(d)[0].id, x: 50, y: 50, w: 300, h: 200, story: "st-t", seq: 1, z: 1 });
  const L = require(path.join(ROOT, "designkit/render.js")).computeLayout(M.normDoc(d));
  const runs = L.frames["it-t"].lines[0].runs, num = runs[runs.length - 1], lead = runs.find((r) => /^\.{3,}$/.test(r.t));
  assert.equal(num.t, "12");
  assert.ok(Math.abs(num.x + num.w - 300) < 0.6, num.x + num.w);
  assert.ok(lead && lead.o === undefined);
  run(d, [{ op: "defstyle", name: "Entry", right_tab: "off" }]);
  assert.equal(ps.ext.tabr, "");
  // layout_book's contents (a tab between title and number) get the right tab
  const h = house(), toc = h.stories.find((s) => s.ext && s.ext.hs === "toc");
  if (toc) {
    A.toc(h);
    const eps = toc.paras.slice(1).map((p) => p.ps)[0];
    if (eps) assert.equal(T.resolvePs(T.byId(h.pstyles), eps).tabr, ".");
  }
});

test("house jobs wait their turn; a report does not hold the next; brk in free frames is documented", () => {
  const ly = read("layout/layout.js"), ui = read("layout/houseui.js");
  assert.match(ly, /function houseTurn\(rq\)/);
  assert.match(ly, /houseTurn\(tg\.house\);/);
  assert.doesNotMatch(ly, /assistBack\(tg\.house\)\(\{ failed: 1, why: "busy" \}\)/);
  assert.equal((ui.match(/classList\.add\("rb-rep"\)/g) || []).length, 2);
  assert.match(C.GUIDE, /in a free frame that is not chained there is nowhere to go/);
  assert.match(ui, /byName\(docs, n\) \|\| byName\(hsDocs, n\)/);
});
