// Layout Gate gaps Ζ1–Ζ6 (Chris 2026-11-30, «Στην καρδιά του βυθού»
// cover with Gate 0myb3ry, orOS 9.50).
// Ζ1: picture with path was "bad" every time. The Assistant checks the
// commands and hands the checked list to Layout (assistant.js runEdit),
// whose assist.js checks it again; the checked picture step carries
// offset_x/offset_y -9999 ("as it is"), outside lo..hi, so the second
// check refused it. check(check(x).steps) must pass and give the same steps.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const M = require(path.join(ROOT, "designkit/model.js"));
const PRO = require(path.join(ROOT, "layout/pro.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));

function steps(list) { const c = CMD.check(list); assert.ok(c.ok, c.err); return c.steps; }
// what Layout's assist.js does with the list the Assistant sends
function inLayout(list) { const sent = JSON.parse(JSON.stringify(steps(list))); const c = CMD.check(sent); assert.ok(c.ok, c.err); return c.steps; }
const fr = (d, id) => CMD.outline(d).frames.filter((f) => f.id === id)[0];
const BOOK = "Claude/Γλαρόλυκοι/Στην καρδιά του βυθού/";

test("Ζ1 a checked command list passes Layout's second check unchanged", () => {
  const lists = [
    [{ op: "picture", frame: "it-cov", path: BOOK + "print-anaptygma-exo-v10-rachi3.jpg" }],
    [{ op: "picture", frame: "it-cov", path: BOOK + "print-anaptygma-exo-v10-rachi3.jpg", fit: "fill" }],
    [{ op: "picture", frame: "it-cov", flip: "h" }],
    [{ op: "picture", frame: "it-cov", offset_x: -3, offset_y: 2 }],
    [{ op: "shape", page: 1, kind: "line", x: 10, y: 10, w: 50, h: 0 }],
    [{ op: "shape", page: 1, kind: "line", x1: 1, y1: 2, x2: 30, y2: 40 }],
    [{ op: "place", page: 1, path: BOOK + "logo.png" }],
    [{ op: "framemod", frame: "it-a", x: -3, y: -1 }]
  ];
  lists.forEach((l) => {
    const once = steps(l), twice = inLayout(l);
    assert.deepEqual(twice, once, JSON.stringify(l));
  });
});

test("Ζ1 every field's own default passes the check (no 'as it is' sentinel is refused)", () => {
  Object.keys(CMD.CATALOG).forEach((op) => {
    const args = CMD.CATALOG[op].args;
    Object.keys(args).forEach((k) => {
      const s = args[k];
      if ((s.t !== "num" && s.t !== "int") || s.def === undefined || s.req) return; // a required field must be given in lo..hi
      const r = CMD.check([{ op: op, [k]: s.def }]);
      assert.ok(!(r.err || "").includes(k + " " + JSON.stringify(s.def) + " is not allowed"), op + "." + k + ": " + r.err);
    });
  });
});

function cover() {
  const d = PRO.makeDoc(steps([{ op: "create", title: "Στην καρδιά του βυθού", w: 363, h: 250, n: 1 }])[0], 10);
  const pg = M.pagesInOrder(d)[0];
  d.items.push({ id: "it-cov", m: 1, t: "img", pg: pg.id, x: -8.5, y: -8.5, w: 1046, h: 726, a: "a".repeat(64) + ".jpg", nm: "print-anaptygma-exo-v9.jpg",
    iw: 4400, ih: 3050, fit: "custom", ix: -12, iy: -6, isc: 0.24, r: 0, z: 1,
    ext: { alt: "Ο βυθός με τα ψάρια", adj: { bc: { b: 6, c: 4 } }, fx: { sh: { x: 2, y: 2, b: 4, o: 40 } } } });
  return d;
}

test("Ζ1 picture path in a folder with Greek and spaces: new file, same place, effects and alt (read-back)", () => {
  const d = cover();
  const was = fr(d, "it-cov");
  const st = inLayout([{ op: "picture", frame: "it-cov", path: BOOK + "print-anaptygma-exo-v10-rachi3.jpg" }])[0];
  assert.equal(st.path, BOOK + "print-anaptygma-exo-v10-rachi3.jpg");
  assert.equal(PRO.normPath(st.path).indexOf("Γλαρόλυκοι/Στην καρδιά του βυθού/") >= 0, true, "the path keeps its Greek and spaces");
  const n = CMD.apply(d, st, { now: 50, notes: [], pic: { a: "b".repeat(64) + ".jpg", iw: 4400, ih: 3050, nm: "print-anaptygma-exo-v10-rachi3.jpg" } });
  assert.equal(n, 1);
  const now = fr(d, "it-cov");
  assert.equal(now.file, "print-anaptygma-exo-v10-rachi3.jpg");
  assert.deepEqual([now.x_mm, now.y_mm, now.w_mm, now.h_mm, now.fit], [was.x_mm, was.y_mm, was.w_mm, was.h_mm, was.fit]);
  assert.deepEqual([now.offset_x_mm, now.offset_y_mm, now.scale_percent], [was.offset_x_mm, was.offset_y_mm, was.scale_percent], "same crop");
  assert.equal(now.alt, "Ο βυθός με τα ψάρια");
  assert.deepEqual(now.effects, was.effects);
  assert.deepEqual(now.adj, was.adj);
  // a picture step with only path changes nothing else (offset "as it is")
  const it = M.find(d.items, "it-cov");
  assert.deepEqual([it.ix, it.iy, it.isc], [-12, -6, 0.24]);
});

// ---------- Ζ2: "bad" says which command, which field and why ----------
const fs = require("fs");
const vm = require("vm");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("Ζ2 a refused list names the command, the field and why", () => {
  const r = CMD.check([{ op: "rename", title: "x" }, { op: "picture", frame: "it-a", offset_x: 99999 }]);
  assert.equal(r.ok, false);
  assert.match(r.err, /^command 2 picture: offset_x 99999 is not allowed/);
  assert.match(CMD.check([{ op: "picture", frame: "it-a", fit: "squash" }]).err, /^command 1 picture: fit "squash" is not allowed/);
  assert.match(CMD.check([{ op: "picture", frame: "it-a", path: "Claude/a.pdf" }]).err, /picture: path is a picture file/);
});

test("Ζ2 reason codes read as plain words", () => {
  assert.equal(CMD.failNote(0, "picture", "unreadable", BOOK + "a.jpg"),
    "command 1 picture: file not found in Claude's folders on this device, or it could not be read: " + BOOK + "a.jpg");
  assert.match(CMD.failNote(2, "place", "outside", "Documents/a.png"), /^command 3 place: path not allowed: the file is not inside Claude's folders: Documents\/a\.png$/);
  ["bad", "busy", "gone", "outside", "noFolders", "unreadable", "undecodable", "tooBig", "timeout", "cancelled", "skipped", "error"].forEach((c) => assert.notEqual(CMD.why(c), c, c));
  assert.equal(CMD.why("someNewCode"), "someNewCode", "an unknown code stays as it is");
});

function proBox(read0) {
  const win = {
    LY: { M: {}, now: () => 1, data: () => ({ docs: [] }) },
    LayoutPro: { natSort: (x) => x, PIC: /\.(jpe?g|png)$/i, normPath: (x) => x },
    LayoutCommands: { apply: () => 1, why: CMD.why },
    orosDK: { assets: {} },
    orosLocal: { read: read0 },
    localStorage: { getItem: () => null }
  };
  win.window = win; win.parent = win;
  const ctx = vm.createContext(Object.assign(win, { Promise, JSON, Object, Array, String, RegExp, Math, Blob: function () {}, File: function () {} }));
  vm.runInContext(read("layout/proassist.js"), ctx);
  return win.LY.pro;
}

test("Ζ2 a skipped step's note says why in words; a stopping error carries its command", async () => {
  const notes = [];
  const r = await proBox(() => Promise.reject({ why: "notAllowedRoot" })).prepare({}, [{ op: "retext" }, { op: "placepage", path: "local:Vythos/a.pdf" }], {}, notes, {});
  assert.equal(r.skipped, 1);
  assert.match(notes[0], /^skipped step 2 \(placepage\): notAllowedRoot: local:Vythos\/a\.pdf \(that path is not inside a folder the owner opened for Claude\)$/);
  await assert.rejects(proBox(() => Promise.reject({ why: "timeout" })).prepare({}, [{ op: "retext" }, { op: "placepage", path: "local:Vythos/a.pdf" }], {}, [], {}),
    (e) => e.why === "timeout" && e.step === 2 && e.op === "placepage");
});

test("Ζ2 wiring: Layout's report, the Gate's answer and the Assistant card carry the reason", () => {
  const as = read("layout/assist.js"), ast = read("assistant/assistant.js"), pa = read("layout/proassist.js");
  assert.match(as, /else if \(!chk\.ok\) no\.notes = \[String\(chk\.err \|\| C\.why\("bad"\)\)\.slice\(0, 600\)\];/);
  assert.match(as, /if \(why && e\.step > 0\) notes\.push\(C\.failNote\(e\.step - 1, e\.op, why, e\.path\)/);
  assert.match(pa, /if \(e && typeof e === "object" && !e\.step\) \{ e\.step = i \+ 1; e\.op = st\.op; \}/);
  assert.match(pa, /function \(e\) \{ throw e && e\.why \? e : \{ why: "undecodable", path: path \}; \}/);
  // the gate's answer (and so change_history's edit job) puts the first note in the reason
  assert.match(ast, /if \(!said && notes\.length && \/\^\(bad\|gone\|error\|skipped\)\$\/\.test\(why\)\) said = ": " \+ notes\.shift\(\);/);
  assert.match(ast, /j\.result = String\(res && res\.c \|\| ""\)\.slice\(0, 700\);/);
});

// ---------- Ζ4: group make | ungroup; a deleted symbol's placements are not grouped ----------
const SY = require(path.join(ROOT, "layout/symbols.js"));
function shapes(n) {
  const d = PRO.makeDoc(steps([{ op: "create", title: "Εξώφυλλο", w: 363, h: 250, n: 2 }])[0], 10);
  for (let i = 0; i < n; i++) CMD.apply(d, steps([{ op: "shape", page: 1, x: 10 + 20 * i, y: 10, w: 15, h: 15, fill: "#003366" }])[0], { now: 20, notes: [] });
  return d;
}
const run1 = (d, cmd, notes) => CMD.apply(d, inLayout([cmd])[0], { now: 60, notes: notes || [] });

test("Ζ4 group make and ungroup by frames or by the group's id (read-back)", () => {
  const d = shapes(3), ids = d.items.map((x) => x.id);
  assert.equal(run1(d, { op: "group", frame: ids.slice(0, 2).join(",") }), 2);
  const g = fr(d, ids[0]).group;
  assert.ok(g);
  assert.equal(fr(d, ids[1]).group, g);
  assert.equal(fr(d, ids[2]).group, undefined);
  assert.deepEqual(CMD.outline(d).groups, [{ id: g, page: 1, frames: ids.slice(0, 2) }]);
  // a frame moves from its group into a new one
  assert.equal(run1(d, { op: "group", frame: ids[1] + "," + ids[2] }), 2);
  assert.notEqual(fr(d, ids[1]).group, g);
  // ungroup by group id
  const g2 = fr(d, ids[2]).group;
  assert.equal(run1(d, { op: "group", act: "ungroup", group: g2 }), 2);
  assert.equal(fr(d, ids[1]).group, undefined); assert.equal(fr(d, ids[2]).group, undefined);
  // ungroup by frame
  assert.equal(run1(d, { op: "group", act: "ungroup", frame: ids[0] }), 1);
  assert.deepEqual(CMD.outline(d).groups, []);
});

test("Ζ4 checks and notes: at least 2 frames, one page, locked frames stay out", () => {
  assert.match(CMD.check([{ op: "group", frame: "it-a" }]).err, /at least 2 frame ids/);
  assert.match(CMD.check([{ op: "group", act: "ungroup" }]).err, /needs frame .* or group/);
  assert.match(CMD.check([{ op: "group", group: "gr-x" }]).err, /make takes frame ids, not group/);
  const d = shapes(2), ids = d.items.map((x) => x.id), notes = [];
  d.items[1].pg = M.pagesInOrder(d)[1].id;
  assert.equal(run1(d, { op: "group", frame: ids.join(",") }, notes), 0);
  assert.match(notes[0], /different pages/);
  d.items[1].pg = d.items[0].pg; d.items[1].lock = 1;
  const n2 = [];
  assert.equal(run1(d, { op: "group", frame: ids.join(",") }, n2), 0);
  assert.match(n2[0], /fewer than 2 frames/);
  const n3 = [];
  assert.equal(run1(d, { op: "group", act: "ungroup", frame: "it-nope" }, n3), 0);
  assert.match(n3[0], /no such frame: it-nope/);
});

test("Ζ4 ungrouping a symbol's placement detaches it (never splits it); deleting a symbol ungroups its placements (point 44)", () => {
  const d = shapes(2), ids = d.items.map((x) => x.id);
  assert.ok(run1(d, { op: "symbol", act: "make", name: "Σήμα", frame: ids.join(",") }) > 0);
  assert.ok(run1(d, { op: "symbol", act: "place", name: "Σήμα", page: 2, x: 20, y: 20 }) > 0);
  const placed = d.items.filter((x) => x.pg === M.pagesInOrder(d)[1].id);
  assert.equal(new Set(placed.map((x) => x.grp)).size, 1);
  assert.equal(SY.instances(d, "Σήμα").length, 2);
  // group make refuses a placement
  const nm = [];
  assert.equal(run1(d, { op: "group", frame: ids.join(",") }, nm), 0);
  assert.match(nm[0], /symbol's placement/);
  // ungroup the first placement: detached, plain, not grouped; the other placement stays
  const notes = [];
  assert.equal(run1(d, { op: "group", act: "ungroup", frame: ids[0] }, notes), 2);
  assert.match(notes.join(" "), /detached first/);
  assert.ok(ids.every((id) => !fr(d, id).group && !fr(d, id).symbol));
  assert.equal(SY.instances(d, "Σήμα").length, 1);
  // delete the symbol: the other placement is plain and not grouped
  assert.ok(run1(d, { op: "symbol", act: "delete", name: "Σήμα" }) > 0);
  placed.forEach((x) => { assert.equal(fr(d, x.id).group, undefined, "no group left"); assert.equal(fr(d, x.id).symbol, undefined); });
  assert.deepEqual(CMD.outline(d).groups, []);
});

test("Ζ4 the guide names the group command and its fields", () => {
  assert.ok(CMD.ORDER.indexOf("group") >= 0);
  assert.match(CMD.GUIDE, /\ngroup: act make = the frames `frame`/);
  assert.match(CMD.GUIDE, /act ungroup = the frames `frame` or every frame of group `group`/);
});

// ---------- Ζ5: pagesize → the document's trim; trim with an anchor; a cover's spine ----------
const MM = 72 / 25.4;
const mmOf = (v) => Math.round(v / MM * 100) / 100;

test("Ζ5 pagesize on every page makes that size the document's trim (read-back)", () => {
  const d = PRO.makeDoc(steps([{ op: "create", title: "Ανάπτυγμα", w: 365, h: 250, n: 2 }])[0], 10);
  CMD.apply(d, inLayout([{ op: "frame", page: 1, x: 10, y: 10, w: 50, h: 20, lines: ["Βυθός"] }])[0], { now: 20, notes: [] });
  const x0 = d.items[0].x;
  // one page only: the document stays 365
  assert.equal(CMD.apply(d, inLayout([{ op: "pagesize", pages: "1", w: 363, h: 250 }])[0], { now: 30, notes: [] }), 1);
  assert.equal(CMD.outline(d).trim_mm.w, 365);
  // every page: 363 is the document's trim, no page keeps a size of its own
  CMD.apply(d, inLayout([{ op: "pagesize", pages: "1-2", w: 363, h: 250 }])[0], { now: 40, notes: [] });
  const o = CMD.outline(d);
  assert.deepEqual(o.trim_mm, { w: 363, h: 250 });
  assert.ok(M.pagesInOrder(d).every((p) => !(p.ext && p.ext.sz)));
  assert.equal(d.items[0].x, x0, "frames stay where they are");
});

test("Ζ5 trim w h with anchor left | centre | right", () => {
  const make = () => {
    const d = PRO.makeDoc(steps([{ op: "create", title: "Βιβλίο", w: 140, h: 210, n: 2 }])[0], 10);
    CMD.apply(d, inLayout([{ op: "frame", page: 1, x: 20, y: 30, w: 50, h: 20, lines: ["α"] }])[0], { now: 20, notes: [] });
    return d;
  };
  const xs = {};
  ["left", "centre", "right"].forEach((a) => {
    const d = make();
    assert.ok(CMD.apply(d, inLayout([{ op: "trim", w: 150, h: 220, anchor: a }])[0], { now: 30, notes: [] }) > 0);
    assert.deepEqual(CMD.outline(d).trim_mm, { w: 150, h: 220 });
    xs[a] = mmOf(d.items[0].x);
    assert.equal(mmOf(d.items[0].y), 30, "v_anchor top by default");
  });
  assert.deepEqual(xs, { left: 20, centre: 25, right: 30 });
  const d = make();
  CMD.apply(d, inLayout([{ op: "trim", w: 140, h: 230, v_anchor: "bottom" }])[0], { now: 30, notes: [] });
  assert.equal(mmOf(d.items[0].y), 50);
  assert.match(CMD.check([{ op: "trim", w: 150 }]).err, /h is missing/);
});

function coverDoc() {
  const d = PRO.makeDoc(steps([{ op: "create", cover: true, title: "Στην καρδιά του βυθού", w: 180, h: 250, book_pages: 100, paper: "silk150", mm: 3 }])[0], 10);
  const pg = M.pagesInOrder(d)[0];
  // one picture for the whole spread, bleed to bleed
  d.items.push({ id: "it-bg", m: 1, t: "img", pg: pg.id, x: -3 * MM, y: -3 * MM, w: d.setup.w + 6 * MM, h: 256 * MM, a: "a".repeat(64) + ".jpg", nm: "anaptygma.jpg",
    iw: 4400, ih: 3050, fit: "fill", ix: 0, iy: 0, isc: 1, z: 1, ext: { alt: "Ο βυθός" } });
  return d;
}
// where a picture pixel (u, v in the file) lands on the page, in mm
function pixelAt(it, u) { const sc = it.fit === "custom" ? it.isc : Math.max(it.w / it.iw, it.h / it.ih); const rx = it.fit === "custom" ? it.ix : (it.w - it.iw * sc) / 2; return mmOf(it.x + rx + u * sc); }

test("Ζ5 spine: the front moves, the spine stays centred, guides follow; a picture across asks first", () => {
  const d = coverDoc(), W0 = mmOf(d.setup.w), sp0 = d.setup.ext.cover.spine;
  assert.equal(sp0, 6.3);
  const title = d.items.filter((x) => x.rot === 90)[0], front = d.items.filter((x) => x.t === "text" && !x.rot && mmOf(x.x) > 186)[0];
  const tx = mmOf(title.x + title.w / 2), fx = mmOf(front.x);
  const notes = [];
  assert.equal(CMD.apply(d, inLayout([{ op: "spine", mm: 9 }])[0], { now: 30, notes }), 0);
  assert.match(notes[0], /run across the spine: it-bg; send background stretch or crop/);
  assert.equal(mmOf(d.setup.w), W0, "nothing changed");
  // stretch
  assert.ok(CMD.apply(d, inLayout([{ op: "spine", mm: 9, background: "stretch" }])[0], { now: 40, notes: [] }) > 0);
  const dd = 9 - sp0;
  assert.equal(mmOf(d.setup.w), Math.round((W0 + dd) * 100) / 100);
  assert.equal(d.setup.ext.cover.spine, 9);
  assert.equal(mmOf(front.x), Math.round((fx + dd) * 100) / 100, "the front cover's text moved by the difference");
  assert.equal(mmOf(title.x + title.w / 2), Math.round((tx + dd / 2) * 100) / 100, "the spine title stays centred");
  assert.equal(mmOf(title.h), 9, "and takes the new spine's width");
  assert.deepEqual(d.guides.map((g) => mmOf(g.p)).sort((a, b) => a - b), [180, 189], "fold guides at the new spine");
  assert.equal(mmOf(M.find(d.items, "it-bg").w), Math.round((W0 + 6 + dd) * 100) / 100, "the background stretched");
  // book_pages with paper
  assert.ok(CMD.apply(d, inLayout([{ op: "spine", book_pages: 120, paper: "silk150", background: "stretch" }])[0], { now: 50, notes: [] }) > 0);
  assert.equal(d.setup.ext.cover.spine, 7.4);
  assert.equal(d.setup.ext.cover.pages, 120);
  assert.match(CMD.check([{ op: "spine" }]).err, /spine needs mm/);
  assert.match(CMD.check([{ op: "spine", book_pages: 120 }]).err, /needs paper/);
});

test("Ζ5 spine crop: the spread picture is cut at the spine; back and front keep their pixels", () => {
  const d = coverDoc(), bg = M.find(d.items, "it-bg");
  const back0 = pixelAt(bg, 100), front0 = pixelAt(bg, 4300);
  const notes = [];
  assert.ok(CMD.apply(d, inLayout([{ op: "spine", mm: 9, background: "crop" }])[0], { now: 30, notes, idf: () => "it-front" }) > 0);
  assert.match(notes.join(" "), /it-bg was cut at the spine's middle: it-bg = the back cover's part, it-front = the front cover's/);
  const L = M.find(d.items, "it-bg"), R = M.find(d.items, "it-front"), dd = 9 - 6.3;
  assert.equal(pixelAt(L, 100), back0, "the back cover's pixels stay");
  assert.equal(pixelAt(R, 4300), Math.round((front0 + dd) * 100) / 100, "the front cover's pixels move with the front");
  assert.equal(mmOf(L.x), -3); assert.equal(mmOf(R.x + R.w), mmOf(d.setup.w) + 3, "to the bleed on both sides");
  assert.equal(mmOf(L.x + L.w), mmOf(R.x), "the halves meet at the new spine's middle");
  assert.equal(R.ext.alt, "Ο βυθός"); assert.equal(R.a, L.a);
  // not a cover
  const n2 = [];
  assert.equal(CMD.apply(shapes(1), inLayout([{ op: "spine", mm: 9 }])[0], { now: 30, notes: n2 }), 0);
  assert.match(n2[0], /not a cover spread/);
});
