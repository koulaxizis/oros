// Layout E4 (Chris 2026-11-29): charstyle (a character style on words,
// or off), defstyle small caps / superscript / subscript, GREP styles
// and the next style, Greek all caps without accents (and the EPUB
// written in capitals), each read back by read_in_app.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const T = require(path.join(ROOT, "designkit/text.js"));
const PRO = require(path.join(ROOT, "layout/pro.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

function steps(list) { const c = CMD.check(list); assert.ok(c.ok, c.err); return c.steps; }
function bad(list, re) { const c = CMD.check(list); assert.equal(c.ok, false); assert.match(c.err, re); }
function run(d, list, now) { let n = 0; steps(list).forEach((st) => { n += CMD.apply(d, st, { now: now || 50, notes: [] }); }); return n; }
function book() {
  const d = PRO.makeDoc(steps([{ op: "create", title: "Βυθός", w: 140, h: 210, n: 1 }])[0], 10);
  run(d, [{ op: "frame", page: 1, x: 10, y: 20, w: 100, h: 80, lines: ["Η Ελένη είδε την Ελένη στο Βυθό.", "Το H2O και ο 1ος."] }], 20);
  return d;
}
function storyOf(d) { const f = d.items.filter((x) => x.t === "text").pop(); return d.stories.filter((s) => s.id === f.story)[0]; }

test("E4 defstyle: small caps, superscript, subscript on a character style; read back with every field", () => {
  const d = book();
  assert.equal(run(d, [{ op: "defstyle", kind: "char", name: "Ονόματα", smallcaps: "on", color: "cmyk(0,100,100,0)", bold: "on", track: 20 },
    { op: "defstyle", kind: "char", name: "Εκθέτης", position: "sup" }, { op: "defstyle", kind: "char", name: "Δείκτης", position: "sub" }]), 3);
  const o = CMD.outline(d);
  const by = (n) => o.character_styles.filter((c) => c.name === n)[0];
  assert.deepEqual([by("Ονόματα").smallcaps, by("Ονόματα").b, by("Ονόματα").track, by("Ονόματα").color], [true, 1, 20, "C0 100 100 0"]);
  assert.equal(by("Εκθέτης").position, "sup");
  assert.equal(by("Δείκτης").position, "sub");
  run(d, [{ op: "defstyle", kind: "char", name: "Εκθέτης", position: "normal" }]);
  assert.ok(!CMD.outline(d).character_styles.filter((c) => c.name === "Εκθέτης")[0].position);
  // the engine draws them: small caps smaller, superscript raised
  const cs = d.cstyles.filter((c) => c.name === "Ονόματα")[0];
  const csMap = {}; d.cstyles.forEach((c) => { csMap[c.id] = c; });
  const ps = T.resolvePs(Object.fromEntries(d.pstyles.map((p) => [p.id, p])), "ps-base");
  assert.equal(T.runAttrs(ps, T.resolveCs(csMap, cs.id), { t: "x", cs: cs.id }).sc, 1);
});

test("E4 charstyle: on the words, whole words and case, off again; one story", () => {
  const d = book(), st = storyOf(d);
  run(d, [{ op: "defstyle", kind: "char", name: "Ονόματα", smallcaps: "on" }, { op: "defstyle", kind: "char", name: "Δείκτης", position: "sub" }]);
  const cs = d.cstyles.filter((c) => c.name === "Ονόματα")[0];
  assert.equal(run(d, [{ op: "charstyle", find: "ελένη", style: "Ονόματα", word: true }], 60), 2);
  assert.deepEqual(st.paras[0].runs.filter((r) => r.cs === cs.id).map((r) => r.t), ["Ελένη", "Ελένη"]);
  assert.equal(st.m, 60);
  assert.equal(run(d, [{ op: "charstyle", find: "ελένη", style: "Ονόματα", cs: true }], 61), 0, "same case: no match");
  assert.equal(run(d, [{ op: "charstyle", find: "2", style: "Δείκτης", frame: d.items.filter((x) => x.t === "text").pop().id }], 62), 1);
  const o = CMD.outline(d);
  assert.ok(o.stories[0].paragraphs[1].runs.some((r) => r.style === "Δείκτης" && r.text === "2"), "read back");
  // off: the words, then a style everywhere
  assert.equal(run(d, [{ op: "charstyle", find: "Ελένη", remove: true }], 70), 2);
  assert.ok(!st.paras[0].runs.some((r) => r.cs));
  run(d, [{ op: "charstyle", find: "Βυθό", style: "Ονόματα" }], 80);
  assert.equal(run(d, [{ op: "charstyle", style: "Ονόματα", remove: true }], 90), 1);
  const notes = [];
  CMD.apply(d, steps([{ op: "charstyle", find: "x", style: "Κανένα" }])[0], { now: 95, notes });
  assert.deepEqual(notes, ["noStyle"]);
  bad([{ op: "charstyle", style: "Ονόματα" }], /needs find/);
  bad([{ op: "charstyle", find: "x" }], /needs style/);
});

test("E4 defstyle: GREP styles and the next style on paragraph styles; read back", () => {
  const d = book();
  run(d, [{ op: "defstyle", kind: "char", name: "Αριθμοί", bold: "on" }, { op: "defstyle", name: "Σώμα", size: 11 }, { op: "defstyle", name: "Τίτλος", size: 18, next: "Σώμα" }]);
  assert.equal(run(d, [{ op: "defstyle", name: "Σώμα", grep: "\\d+", grep_cs: "Αριθμοί" }]), 1);
  assert.equal(run(d, [{ op: "defstyle", name: "Σώμα", grep: "\\d+", grep_cs: "Αριθμοί" }]), 0, "the same rule again changes nothing");
  const o = CMD.outline(d), ps = (n) => o.paragraph_styles.filter((p) => p.name === n)[0];
  assert.deepEqual(ps("Σώμα").grep, [{ grep: "\\d+", character_style: "Αριθμοί" }]);
  assert.equal(ps("Τίτλος").next, "Σώμα");
  // the engine cuts the runs at the matches
  const body = d.pstyles.filter((p) => p.name === "Σώμα")[0];
  assert.ok(T.grepRuns([{ t: "Το 2026 και 7" }], body.ext.grep).some((r) => r.cs && r.t === "2026"));
  run(d, [{ op: "defstyle", name: "Σώμα", grep_clear: true }, { op: "defstyle", name: "Τίτλος", next: "none" }]);
  const o2 = CMD.outline(d);
  assert.ok(!o2.paragraph_styles.filter((p) => p.name === "Σώμα")[0].grep && !o2.paragraph_styles.filter((p) => p.name === "Τίτλος")[0].next);
  bad([{ op: "defstyle", name: "Σώμα", grep: "\\d+" }], /needs grep_cs/);
  bad([{ op: "defstyle", name: "Σώμα", grep: "x*", grep_cs: "Αριθμοί" }], /never matches nothing/);
  bad([{ op: "defstyle", name: "Σώμα", grep: "(", grep_cs: "Αριθμοί" }], /regular expression/);
  bad([{ op: "defstyle", kind: "char", name: "Χ", next: "Σώμα" }], /for paragraph styles/);
  // a paragraph style's colour, caps and tracking read back
  run(d, [{ op: "defstyle", name: "Τίτλος", color: "Black", caps: "on", track: 50 }]);
  const t = CMD.outline(d).paragraph_styles.filter((p) => p.name === "Τίτλος")[0];
  assert.deepEqual([t.color, t.caps, t.track], ["Black", 1, 50]);
});

test("E4 Greek all caps: no accents, a dialytika where two vowels stay apart, and so in the EPUB", () => {
  assert.equal(T.capsText("Ελένη"), "ΕΛΕΝΗ");
  assert.equal(T.capsText("τσάι και ρολόι"), "ΤΣΑΪ ΚΑΙ ΡΟΛΟΪ");
  assert.equal(T.capsText("κοροΐδο, Μαΐου, άυλος"), "ΚΟΡΟΪΔΟ, ΜΑΪΟΥ, ΑΫΛΟΣ");
  assert.equal(T.capsText("Ούτε"), "ΟΥΤΕ");
  const e = read("layout/epub.js");
  assert.match(e, /var cap = function \(x\) \{ return a\.caps && T\.capsText \? T\.capsText\(x\) : x; \};/);
  assert.match(e, /html \+= piece\(cap\(txt\.slice\(pos\)\)\);/);
  assert.ok(CMD.GUIDE.indexOf("\ncharstyle:") > 0 && /smallcaps on\|off/.test(CMD.GUIDE) && /grep with grep_cs/.test(CMD.GUIDE));
});
