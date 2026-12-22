// orOS Layout T6 (chat-20261212-2, LAYOUT_CASE_STUDY §10): Greek
// hyphenation that leaves a word whole where it could be read two
// ways, and the document's hyphenation exceptions (setup.ext.hyx),
// set in Document setup or with the Gate command `hyphenation`, read
// back as hyph_exceptions. Synthetic words only.
// Run: node --test tests/layout-hyphenation.test.js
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
const cut = (w, list) => { const at = list ? T.hyphenWord(w, list) : T.hyphenGreek(w); let s = "", f = 0; at.concat([w.length]).forEach((o) => { s += (s ? "-" : "") + w.slice(f, o); f = o; }); return s; };

// a synthetic list: each word written with the breaks grammar allows;
// a break the rules make that is not in it is wrong (the rules may
// leave out allowed ones)
const LIST = ["τί-τλος", "υπό-τι-τλος", "πέμ-πτη", "σύμ-πτω-ση", "παν-τζού-ρι", "κέ-ντρο", "συ-γκρί-νω", "συ-μπλη-ρώ-νω", "λαϊ-κός", "ευ-ρω-παϊ-κός", "κο-ροϊ-δεύω",
  "τάι-σμα", "χάι-δε-ψε", "βά-σε-ων", "τα-μεί-ου", "μι-λά-ει", "ιδέ-ες", "ο-μι-λί-ες", "νε-ό-τε-ρος", "χρε-ώ-σεις", "προ-έ-λεγ-χος", "δια-βά-ζω", "ποιό-τη-τα",
  "προη-γού-με-νος", "βοη-θός", "αραι-ός", "δι-καιώ-μα-τα", "άν-θρω-πος", "θά-λασ-σα", "αυ-το-κί-νη-το", "ευ-χα-ρι-στώ", "πε-ντά-ρα", "σχο-λεί-ο", "πρω-ι-νός", "πραΰ-νω",
  "κα-λη-μέ-ρα", "ελευ-θε-ρί-α", "άτλα-ντας", "εκ-δό-σε-ων", "γρα-φεί-ου"];
function wrong(list, fn) {
  let n = 0;
  list.forEach((x) => {
    const w = x.replace(/-/g, ""), ok = new Set(); let k = 0;
    for (const ch of x) { if (ch === "-") ok.add(k); else k++; }
    fn(w).forEach((o) => { if (!ok.has(o)) n++; });
  });
  return n;
}

test("the rules: no wrong break on the synthetic list", () => {
  assert.equal(wrong(LIST, T.hyphenGreek), 0);
  assert.equal(cut("τίτλος"), "τί-τλος");
  assert.equal(cut("πέμπτη"), "πέμ-πτη");
  assert.equal(cut("κέντρο"), "κέ-ντρο");
  assert.equal(cut("λαϊκός"), "λαϊ-κός");
  assert.equal(cut("τάισμα"), "τάι-σμα");
  assert.equal(cut("βάσεων"), "βά-σεων", "ε-ω: neither accented, left whole");
  assert.equal(cut("ταμείου"), "τα-μεί-ου");
  assert.equal(cut("νεότερος"), "νε-ό-τε-ρος");
  assert.equal(cut("διαβάζω"), "δια-βά-ζω", "no cut after an unaccented ι");
  assert.equal(cut("προηγούμενος"), "προη-γού-με-νος");
  assert.equal(cut("ΤΑΜΕΙΟΥ"), "ΤΑ-ΜΕΙΟΥ", "capitals: no accents, so the vowels stay");
});

test("exceptions: breaks only where written, never without a hyphen, any case or accent", () => {
  assert.equal(cut("προϊστάμενος", ["προ-ϊ-στά-με-νος"]), "προ-ϊ-στά-με-νος");
  assert.equal(cut("ΠΡΟΪΣΤΑΜΕΝΟΣ", ["προ-ϊ-στά-με-νος"]), "ΠΡΟ-Ϊ-ΣΤΑ-ΜΕ-ΝΟΣ");
  assert.equal(cut("αυτοκίνητο", ["Αυτοκίνητο"]), "αυτοκίνητο");
  assert.equal(cut("αυτοκίνητο", ["άλλη"]), "αυ-το-κί-νη-το", "other words: the rules");
  assert.equal(T.hyxEntry("word"), null, "Greek only");
  assert.equal(T.hyxEntry("α".repeat(65)), null, "up to 64 letters");
  assert.deepEqual(T.hyxEntry("πέμ--πτη-").at, [3]);
});

test("the layout follows the document's list (setup.ext.hyx)", () => {
  const ps = [{ id: "p", m: 1, name: "P", font: "serif", size: 10, lead: 12, align: "j", ext: { hyph: 1 } }];
  const paras = [{ ps: "p", runs: [{ t: "αυτοκίνητο αυτοκίνητο αυτοκίνητο αυτοκίνητο αυτοκίνητο αυτοκίνητο αυτοκίνητο αυτοκίνητο" }] }];
  const ends = (hyx) => T.layoutChain({ paras }, [{ id: "a", w: 75, h: 9000 }], { ps, cs: [], hyx }).frames.a.lines.filter((l) => l.runs[l.runs.length - 1].t === "-").length;
  assert.ok(ends(null) > 0, "the word breaks by the rules");
  assert.equal(ends(["αυτοκίνητο"]), 0, "never, with the list");
  // the renderer passes the document's list
  const d = M.normDoc(M.newDoc({ name: "t", w: 200, h: 600, pages: 1, facing: 0 }, 1));
  d.pstyles.push(Object.assign({}, ps[0], { id: "ps-h", name: "H", base: "ps-base" }));
  d.stories.push({ id: "st-h", m: 1, h: [], paras: [{ ps: "ps-h", runs: paras[0].runs }] });
  d.items.push({ id: "it-h", m: 1, t: "text", pg: M.pagesInOrder(d)[0].id, x: 20, y: 20, w: 75, h: 500, story: "st-h", seq: 0, z: 1 });
  const hy = (doc) => R.computeLayout(doc).frames["it-h"].lines.filter((l) => l.runs[l.runs.length - 1].t === "-").length;
  assert.ok(hy(d) > 0);
  d.setup.ext = { hyx: ["αυτοκίνητο"] };
  assert.equal(hy(M.normDoc(d)), 0);
});

test("Gate: hyphenation add, remove, clear; notes; the cap; read back", () => {
  const d = M.normDoc(M.newDoc({ name: "t", w: 400, h: 600, pages: 1, facing: 0 }, 1));
  const run = (st) => { const c = C.check([Object.assign({ op: "hyphenation" }, st)]); assert.ok(c.ok, c.err); const env = { notes: [] }; return { n: C.apply(d, c.steps[0], env), notes: env.notes }; };
  let r = run({ words: ["πέμ-πτη", "Αυτοκίνητο", "word"] });
  assert.equal(r.n, 1);
  assert.deepEqual(d.setup.ext.hyx, ["πέμ-πτη", "Αυτοκίνητο"]);
  assert.deepEqual(r.notes, ["hyxBad"]);
  r = run({ words: ["ΠΕΜ-ΠΤΗ"] });
  assert.deepEqual(d.setup.ext.hyx, ["Αυτοκίνητο", "ΠΕΜ-ΠΤΗ"], "the same word again replaces it");
  assert.equal(run({ words: ["ΠΕΜ-ΠΤΗ"] }).n, 0, "no change, nothing written");
  assert.deepEqual(C.outline(d).hyph_exceptions, ["Αυτοκίνητο", "ΠΕΜ-ΠΤΗ"]);
  run({ act: "remove", words: ["πεμπτη"] });
  assert.deepEqual(d.setup.ext.hyx, ["Αυτοκίνητο"]);
  run({ act: "clear" });
  assert.equal(d.setup.ext, undefined);
  assert.equal(C.check([{ op: "hyphenation", words: [] }]).ok, false);
  // 400 words at most: the newest stay out
  const many = []; for (let i = 0; i < 405; i++) many.push("λέξη" + "αβγδεζηθικλμνξοπρστυφχψω"[i % 24] + "αβγδεζηθικλμνξοπρστυφχψω"[Math.floor(i / 24) % 24]);
  run({ words: many.slice(0, 300) });
  r = run({ words: many.slice(300) });
  assert.equal(d.setup.ext.hyx.length, 400);
  assert.deepEqual(r.notes, ["hyxFull"]);
  assert.ok(M.normDoc(d).setup.ext.hyx.length === 400, "setup.ext stays within its size limit");
});

test("strings EN/EL/DE, the setup dialog and the guide", () => {
  ["hyx.title", "hyx.hint", "hyx.left"].forEach((k) => {
    assert.equal((read("layout/layout.js").match(new RegExp('"' + k.replace(".", "\\.") + '":', "g")) || []).length, 2, k);
    assert.equal((read("i18n/de/layout.js").match(new RegExp('"' + k.replace(".", "\\.") + '":', "g")) || []).length, 1, k);
  });
  ["ed.op.hyphenation", "ed.f.words", "ed.v.act.clear", "ed.note.hyxBad", "ed.note.hyxFull"].forEach((k) => {
    assert.equal((read("assistant/assistant.js").match(new RegExp('"' + k.replace(/\./g, "\\.") + '":', "g")) || []).length, 2, k);
    assert.equal((read("i18n/de/assistant.js").match(new RegExp('"' + k.replace(/\./g, "\\.") + '":', "g")) || []).length, 1, k);
  });
  assert.match(read("layout/panels.js"), /hyx\.addEventListener\("change"/);
  assert.match(read("layout/commands.js"), /\\nhyphenation: the document's hyphenation exceptions/);
});
