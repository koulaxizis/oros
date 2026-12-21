// orOS Layout T4 (chat-20261212-2, LAYOUT_CASE_STUDY §10): the
// composer allows at most `hyl` lines in a row that end in a hyphen
// (paragraph style ext.hyl, 0 = no limit, unset = 2), in the
// line-by-line breaker and in the paragraph composer, and preflight
// warns of rivers (white gaps lining up down four lines or more).
// Synthetic text only.
// Run: node --test tests/layout-composer.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const T = require(path.join(ROOT, "designkit/text.js"));
const M = require(path.join(ROOT, "designkit/model.js"));
const R = require(path.join(ROOT, "designkit/render.js"));
const C = require(path.join(ROOT, "layout/commands.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
T.allKeys().forEach((k) => {
  const b = fs.readFileSync(path.join(ROOT, "vendor/noto", T.fontFile(k)));
  T.register(k, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
});

const words = "καλημέρα θάλασσα άνθρωπος αυτοκίνητο ευχαριστώ πολυκατοικία ανεξαρτησία καταστροφή επιστήμονας δημοσιογράφος και το να με σε μια παραθαλάσσιο κυβερνήτης ελευθερία".split(" ");
const text = (n, k) => { const a = []; for (let i = 0; i < n; i++) a.push(words[(i * 7 + k) % words.length]); return a.join(" ") + "."; };
const P = (ext) => ({ id: "p", m: 1, name: "P", font: "serif", size: 10, lead: 12, align: "j", ext: Object.assign({ hyph: 1 }, ext) });
function lay(ext, w) {
  const paras = [];
  for (let k = 0; k < 12; k++) paras.push({ ps: "p", runs: [{ t: text(80, k) }] });
  return T.layoutChain({ paras }, [{ id: "a", w: w || 130, h: 200000 }], { ps: [P(ext)], cs: [] }).frames.a.lines;
}
// hyphenated line ends, the longest run of them in one paragraph,
// how many runs of three
function stats(lines) {
  let hy = 0, run = 0, max = 0, threes = 0, p = -1;
  lines.forEach((l) => {
    if (l.p !== p) { run = 0; p = l.p; }
    if (l.runs.length && l.runs[l.runs.length - 1].t === "-") { hy++; run++; max = Math.max(max, run); if (run === 3) threes++; } else run = 0;
  });
  return { lines: lines.length, hy, max, threes };
}
const letters = (ls) => ls.map((l) => l.runs.map((r) => r.t).join("")).join("").replace(/[-\s]/g, "");

test("line by line: at most two hyphens in a row unless the style says otherwise", () => {
  const free = stats(lay({ hyl: 0 })), def = stats(lay({})), one = stats(lay({ hyl: 1 }));
  assert.ok(free.max >= 3 && free.threes > 0, "without a limit the text has runs of three or more");
  assert.equal(def.max, 2);
  assert.equal(def.threes, 0);
  assert.ok(def.hy < free.hy, "fewer hyphens");
  assert.equal(one.max, 1);
  // the same pages: a handful of lines more at most (36 lines a page)
  assert.ok(def.lines - free.lines <= 36, def.lines + " vs " + free.lines);
  assert.equal(letters(lay({})), letters(lay({ hyl: 0 })), "every letter is still there");
});

test("paragraph composer: the same limit, and the best breaks under it", () => {
  const free = stats(lay({ hyl: 0, comp: "p" })), def = stats(lay({ comp: "p" })), two = stats(lay({ comp: "p", hyl: 3 }));
  assert.ok(free.max >= 3);
  assert.equal(def.max, 2);
  assert.equal(def.threes, 0);
  assert.ok(def.hy < free.hy);
  assert.ok(two.max <= 3);
  assert.ok(Math.abs(def.lines - free.lines) <= 36, def.lines + " vs " + free.lines);
  assert.equal(letters(lay({ comp: "p" })), letters(lay({ comp: "p", hyl: 0 })));
});

test("hyl: inherited, clamped to 0-9, kept by normalizing", () => {
  const doc = M.newDoc({ name: "C", w: 400, h: 600, pages: 1 }, 1);
  doc.pstyles.push({ id: "ps-x", m: 1, name: "X", base: "ps-base", ext: { hyph: 1, hyl: 1 } });
  doc.pstyles.push({ id: "ps-y", m: 1, name: "Y", base: "ps-x", ext: { orph: 2 } });
  doc.pstyles.push({ id: "ps-z", m: 1, name: "Z", base: "ps-x", ext: { hyl: 40 } });
  const nd = M.normDoc(doc), by = T.byId(nd.pstyles);
  assert.equal(T.resolvePs(by, "ps-y").hyl, 1);
  assert.equal(T.resolvePs(by, "ps-z").hyl, 9);
  assert.equal(T.resolvePs(by, "ps-base").hyl, undefined, "unset: the composers allow 2");
  assert.equal(M.find(nd.pstyles, "ps-x").ext.hyl, 1);
});

test("defstyle hyph_lines sets the limit (0 = none, -1 leaves it)", () => {
  const d = M.normDoc(M.newDoc({ name: "t", w: 400, h: 600, pages: 1, facing: 0 }, 1));
  const run = (list) => { const c = C.check(list); assert.ok(c.ok, c.err); const env = { notes: [] }; let n = 0; c.steps.forEach((s) => { n += C.apply(d, s, env); }); return n; };
  run([{ op: "defstyle", name: "Prose", hyph: "on", hyph_lines: 3 }]);
  const st = () => d.pstyles.filter((s) => s.name === "Prose")[0];
  assert.equal(st().ext.hyl, 3);
  run([{ op: "defstyle", name: "Prose", size: 11 }]);
  assert.equal(st().ext.hyl, 3, "-1 (not given) leaves it");
  run([{ op: "defstyle", name: "Prose", hyph_lines: 0 }]);
  assert.equal(st().ext.hyl, 0);
  assert.equal(C.check([{ op: "defstyle", name: "Prose", hyph_lines: 12 }]).ok, false);
  assert.match(read("layout/commands.js"), /hyph_lines 0-9/);
});

// a line of words at the given x positions (8 pt words, 10 pt text)
const ln = (y, xs) => ({ col: 0, frame: "it-t", y, h: 12, runs: xs.map((x) => ({ x, y, t: "λέξη", key: "serif-r", w: 30, size: 10 })) });

test("rivers: gaps lining up down four lines are one river; three lines are not", () => {
  const river = [ln(10, [0, 36, 90]), ln(22, [0, 37, 91]), ln(34, [0, 35, 89]), ln(46, [0, 36, 90])];
  // gaps 30-36 / 66-90 line up: the first is narrow (0.6 em), both count
  assert.equal(R.rivers(river), 2);
  assert.equal(R.rivers(river.slice(0, 3)), 0);
  // the gaps wander off: none
  const off = [ln(10, [0, 50, 110]), ln(22, [40, 76, 130]), ln(34, [0, 50, 110]), ln(46, [40, 76, 130])];
  assert.equal(R.rivers(off), 0);
  // ordinary spaces (under 0.4 em) never make one
  const tight = [0, 1, 2, 3].map((k) => ln(10 + 12 * k, [0, 33, 66]));
  assert.equal(R.rivers(tight), 0);
  // a new column breaks the chain
  const cols = river.map((l, i) => Object.assign({}, l, { col: i < 2 ? 0 : 1 }));
  assert.equal(R.rivers(cols), 0);
});

test("preflight: one warning per frame, n rivers, with EN/EL/DE text and in the guide", () => {
  const d = M.normDoc(M.newDoc({ name: "t", w: 400, h: 600, pages: 1, facing: 0 }, 1));
  const pg = M.pagesInOrder(d)[0];
  d.stories.push({ id: "st-t", m: 1, h: [], paras: [{ ps: "ps-base", runs: [{ t: "λέξη λέξη λέξη" }] }] });
  d.items.push({ id: "it-t", m: 1, t: "text", pg: pg.id, x: 40, y: 40, w: 200, h: 200, story: "st-t", seq: 0, z: 1 });
  const L = { frames: { "it-t": { lines: [ln(10, [0, 36, 90]), ln(22, [0, 37, 91]), ln(34, [0, 35, 89]), ln(46, [0, 36, 90])] } }, overset: {} };
  const pf = R.preflight(d, L, {}).filter((p) => p.code === "river");
  assert.equal(pf.length, 1);
  assert.equal(pf[0].n, 2);
  assert.equal(pf[0].sev, "warn");
  assert.match(read("layout/layout.js"), /"pf\.river": "Rivers \(\{n\}\):/);
  assert.match(read("layout/layout.js"), /"pf\.river": "«Ποτάμια» \(\{n\}\):/);
  assert.match(read("i18n/de/layout.js"), /"pf\.river": "Gießbäche \(\{n\}\):/);
  ["layout/layout.js", "i18n/de/layout.js"].forEach((f) => assert.ok((read(f).match(/"sty\.hyl":/g) || []).length >= (f.startsWith("i18n") ? 1 : 2), f));
  ["assistant/assistant.js", "i18n/de/assistant.js"].forEach((f) => assert.ok((read(f).match(/"ed\.f\.hyph_lines":/g) || []).length >= (f.startsWith("i18n") ? 1 : 2), f));
  assert.match(read("layout/panels.js"), /optNum\(st\.ext, "hyl", 0, 9\)/);
});
