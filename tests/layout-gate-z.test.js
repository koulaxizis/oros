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
      if ((s.t !== "num" && s.t !== "int") || s.def === undefined) return;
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
