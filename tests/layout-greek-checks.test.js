// Layout typography base, wave T3 (inbox chat-20261212-2 sources 1
// and 2: grek-lreq and the Kallipos guide): Greek typography checks
// in preflight (designkit/greekcheck.js), per frame and rule, in the
// read-back greek_checks and the export report; switched by
// setup.ext.pf.gr (Print checks dialog, setup greek_checks). Checks
// only: the text is never changed.
// Run: node --test tests/layout-greek-checks.test.js
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const G = require(path.join(ROOT, "designkit/greekcheck.js"));
const M = require(path.join(ROOT, "designkit/model.js"));
const R = require(path.join(ROOT, "designkit/render.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));
const PRO = require(path.join(ROOT, "layout/pro.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

// 20 known mistakes, each a different place
const BAD = [
  ["Είπε \"καλημέρα\" και έφυγε.", ["quotes", "quotes"]],
  ["Μου είπε “φύγε” χθες.", ["quotes", "quotes"]],
  ["Σ'αγαπώ πολύ.", ["apos"]],
  ["Τι κάνεις?", ["qmark"]],
  ["Ήρθε , είδε .", ["space", "space"]],
  ["« Καλά» είπε.", ["space"]],
  ["ΚΕΦΆΛΑΙΟ ΠΡΏΤΟ", ["caps", "caps"]],
  ["Είδα τη αγορά και δε ξέρω.", ["nu", "nu"]],
  ["Πήγα στην θάλασσα.", ["nu2"]],
  ["Κόστισε 1,234.50 ευρώ.", ["num"]],
  ["Μήλα κλπ και πχ αχλάδια.", ["abbr", "abbr"]],
  ["Ήρθε - και έφυγε...", ["dash", "ellipsis"]],
  ["Ο Aλέξανδρος ήρθε.", ["mixed"]],
  ["Δύο  κενά."], 
];
BAD[BAD.length - 1][1] = ["spaces"];
const GOOD = "«Είπε “ναι”» και σ’ αγαπώ. Τι κάνεις; Τη Δευτέρα, την Κυριακή, τον Πέτρο, την ώρα, μη ανακοινώσιμος, δεν ξέρω, π.χ. αυτό, κ.λπ. Ώρα 10.30, 21.12.2026, 1.234,50 € — ΑΘΗΝΑ Ή ΘΕΣΣΑΛΟΝΙΚΗ… Τέλος.";

test("T3: the checker finds every known mistake and nothing in correct Greek", () => {
  let n = 0;
  BAD.forEach(([t, want]) => {
    const got = G.check(t).map((f) => f.rule);
    assert.deepEqual(got, want, t);
    n += got.length;
  });
  assert.ok(n >= 20, "mistakes " + n);
  assert.deepEqual(G.check(GOOD), [], JSON.stringify(G.check(GOOD)));
  // each finding says where it is
  const f = G.check("Τι κάνεις?")[0];
  assert.equal(f.at, 9); assert.equal(f.len, 1); assert.match(f.ex, /κάνεις\?/);
  assert.equal(G.greekText("Καλημέρα κόσμε, hello"), true);
  assert.equal(G.greekText("Hello world"), false);
});

function docWith(paras, lang) {
  const d = M.normDoc(M.newDoc({ name: "x", w: 300, h: 400, pages: 2, facing: 0 }, 1)), pg = M.pagesInOrder(d);
  d.stories.push({ id: "st-a", m: 1, h: [], paras: paras.map((t) => ({ ps: "ps-base", runs: [{ t }] })) });
  d.items.push({ id: "it-1", m: 1, t: "text", pg: pg[0].id, x: 20, y: 30, w: 260, h: 340, story: "st-a", seq: 1, z: 1 });
  if (lang) d.setup.ext = Object.assign(d.setup.ext || {}, { lang });
  return M.normDoc(d);
}

test("T3: preflight warns per frame and rule, with how many and examples; the text stays as it was", () => {
  const paras = ["Τι κάνεις?", "Και εσύ τι θέλεις?", "Πήγα στην θάλασσα.", "Καλά."];
  const d = docWith(paras);
  const before = JSON.stringify(d.stories);
  const pf = R.preflight(d, R.computeLayout(d), {});
  const q = pf.find((x) => x.code === "gr_qmark");
  assert.ok(q, JSON.stringify(pf));
  assert.equal(q.sev, "warn"); assert.equal(q.id, "it-1"); assert.equal(q.n, 2);
  assert.match(q.chars, /κάνεις\?.*·.*θέλεις\?/);
  assert.ok(pf.find((x) => x.code === "gr_nu2"));
  assert.equal(JSON.stringify(d.stories), before, "checks only");
  // an English document has none; switched off has none
  assert.equal(R.preflight(docWith(paras, "en"), R.computeLayout(docWith(paras, "en")), {}).filter((x) => /^gr_/.test(x.code)).length, 0);
  const off = docWith(paras); off.setup.ext = Object.assign(off.setup.ext || {}, { pf: { gr: 0 } });
  assert.equal(R.preflight(off, R.computeLayout(off), {}).filter((x) => /^gr_/.test(x.code)).length, 0);
  assert.equal(R.pfOf(off).gr, false);
  assert.equal(R.pfOf(d).gr, true);
});

test("T3: orOS Gate: setup greek_checks off | on, read-back greek_checks by story and paragraph", () => {
  const d = docWith(["Τι κάνεις?", "Καλά."]);
  const rb = PRO.outline(d, {}).greek_checks;
  assert.equal(rb.on, true); assert.equal(rb.total, 1); assert.deepEqual(rb.by_rule, { qmark: 1 });
  assert.deepEqual(rb.first[0], { story: "st-a", para: 1, rule: "qmark", text: "Τι κάνεις?" });
  const chk = CMD.check([{ op: "setup", greek_checks: "off" }]);
  assert.equal(chk.ok, true, chk.err);
  assert.equal(PRO.setSetup(d, chk.steps[0], 9, {}, []), 1);
  assert.equal(d.setup.ext.pf.gr, 0);
  assert.equal(PRO.outline(d, {}).greek_checks.on, false);
  assert.equal(PRO.setSetup(d, CMD.check([{ op: "setup", greek_checks: "on" }]).steps[0], 10, {}, []), 1);
  assert.equal(d.setup.ext && d.setup.ext.pf, undefined);
  assert.equal(PRO.setSetup(d, CMD.check([{ op: "setup", greek_checks: "on" }]).steps[0], 11, {}, []), 0, "no change");
  assert.match(CMD.GUIDE, /greek_checks on \| off/);
});

test("T3: every message in English, Greek and German; Layout loads the checker; the dialog and the report carry it", () => {
  const LY = read("layout/layout.js"), DE = read("i18n/de/layout.js"), AS = read("assistant/assistant.js"), ADE = read("i18n/de/assistant.js");
  G.RULES.forEach((r) => {
    const k = '"pf.gr_' + r + '"';
    assert.equal(LY.split(k).length - 1, 2, k + " EN+EL");
    assert.ok(DE.includes(k), k + " DE");
  });
  assert.equal(LY.split('"pc.gr"').length - 1, 2); assert.ok(DE.includes('"pc.gr"'));
  ["ed.f.greek_checks", "ed.v.greek_checks.on", "ed.v.greek_checks.off"].forEach((k) => {
    assert.equal(AS.split('"' + k + '"').length - 1, 2, k); assert.ok(ADE.includes('"' + k + '"'), k + " DE");
  });
  const html = read("layout/index.html");
  assert.ok(html.indexOf("designkit/greekcheck.js") > html.indexOf("designkit/render.js"));
  assert.match(read("layout/panels.js"), /c: x\.chars \|\| ""/);
  assert.match(read("layout/proof.js"), /t\("pc\.gr"\)/);
  assert.match(read("layout/pdfout.js"), /o\.n = p\.n; o\.ex = p\.chars/);
});

test("a middle dot between spaces before a capital is a separator, not a raised stop with a space (T8)", () => {
  assert.deepEqual(G.check("Γλαρόλυκοι · Ποίηση 13×20").map((f) => f.rule), []);
  assert.deepEqual(G.check("Τόμος · 2").map((f) => f.rule), []);
  // a space before a raised stop in running text is still found
  assert.deepEqual(G.check("Ήρθε · και έφυγε.").map((f) => f.rule), ["space"]);
});
