// Atelier → Canva-level plan, wave 4: Check the design (DCHK-1), Ask
// Atelier (ASK-1), Design from a description v2 (MD-2) and pack icons
// through orOS Gate (PK-G).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
require(path.join(ROOT, "designkit/text.js"));
const M = require(path.join(ROOT, "designkit/model.js"));
require(path.join(ROOT, "designkit/fx.js"));
const AX = require(path.join(ROOT, "atelier/ax.js"));
const TPL = require(path.join(ROOT, "atelier/templates.js"));
global.ATELIER_TEMPLATES = TPL;
require(path.join(ROOT, "atelier/templates-more.js"));
require(path.join(ROOT, "atelier/templates-sets.js"));
const CK = require(path.join(ROOT, "atelier/check.js"));
const CH = require(path.join(ROOT, "atelier/chat.js"));
const CMD = require(path.join(ROOT, "atelier/commands.js"));
const AIT = require(path.join(ROOT, "atelier/aitext.js"));
const MD = require(path.join(ROOT, "atelier/magicdesign.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const kinds = (d) => CK.run(d).map((f) => f.k).sort();

function design(unit) {
  const d = AX.newDesign({ name: "Check", w: unit === "mm" ? M.fromUnit(210, "mm") : 1080, h: unit === "mm" ? M.fromUnit(297, "mm") : 1080, unit: unit || "px", pages: 1 }, 1000);
  return { d, pg: M.pagesInOrder(d)[0].id, add: (spec) => AX.addItem(d, M.pagesInOrder(d)[0].id, spec, 1000) };
}

test("check: a good design has nothing to say", () => {
  const { d, add } = design();
  add({ k: "text", tx: "Summer sale", size: 96, fc: "#111111", x: 80, y: 80, w: 900 });
  add({ k: "text", tx: "All summer long", size: 40, fc: "#333333", x: 80, y: 300, w: 900 });
  assert.deepEqual(CK.run(M.normDoc(d)), []);
});

test("check: contrast, small, outside, off the page, empty, overlap", () => {
  const { d, add } = design();
  const pale = add({ k: "text", tx: "Pale words", size: 40, fc: "#dddddd", x: 80, y: 80, w: 600 }).id;
  const tiny = add({ k: "text", tx: "Fine print", size: 12, fc: "#111111", x: 80, y: 900, w: 600 }).id;
  const out = add({ k: "icon", ico: "star", sc: "#111111", x: 1000, y: 500, w: 200, h: 200 }).id;
  const gone = add({ k: "shape", shp: "rect", fc: "#ff0000", x: 2000, y: 2000, w: 100, h: 100 }).id;
  const empty = add({ k: "text", tx: "  ", size: 40, x: 80, y: 600, w: 300 }).id;
  add({ k: "text", tx: "First", size: 60, fc: "#111111", x: 400, y: 400, w: 400 });
  add({ k: "text", tx: "Second", size: 60, fc: "#111111", x: 420, y: 410, w: 400 });
  const doc = M.normDoc(d);
  const f = CK.run(doc), by = (k) => f.filter((x) => x.k === k);
  assert.deepEqual(kinds(doc), ["contrast", "empty", "offpage", "outside", "overlap", "small"]);
  assert.equal(by("contrast")[0].id, pale);
  assert.ok(by("contrast")[0].v < 2);
  assert.equal(by("small")[0].id, tiny);
  assert.equal(by("outside")[0].id, out);
  assert.equal(by("offpage")[0].id, gone);
  assert.equal(by("empty")[0].id, empty);
  assert.equal(by("overlap")[0].fix, false);
  // Fix every fixable one: nothing fixable stays
  const env = { textHeight: (it) => AX.textHeight(M.normItem(it) || it), touch: () => {} };
  f.filter((x) => x.fix).forEach((x) => assert.ok(CK.fix(doc, x, env), x.k));
  const after = CK.run(M.normDoc(doc));
  assert.deepEqual(after.map((x) => x.k), ["overlap"]);
  const it = doc.items.find((x) => x.id === pale);
  assert.ok(CK.ratio(it.ax.fc, "#ffffff") >= 4.5);
  assert.ok(!doc.items.some((x) => x.id === gone || x.id === empty));
  const ic = doc.items.find((x) => x.id === out);
  assert.ok(ic.x + ic.w <= 1080);
  assert.equal(doc.items.find((x) => x.id === tiny).ax.size, CK.minSize(doc));
});

test("check: what is behind a text (shape, gradient, photo, see-through)", () => {
  const { d, add } = design();
  add({ k: "shape", shp: "rect", fc: "#0b1f3a", x: 0, y: 0, w: 1080, h: 500 });
  const onNavy = add({ k: "text", tx: "White on navy", size: 60, fc: "#ffffff", x: 80, y: 100, w: 800 }).id;
  const darkOnNavy = add({ k: "text", tx: "Dark on navy", size: 60, fc: "#1d3557", x: 80, y: 300, w: 800 }).id;
  add({ k: "photo", a: "a".repeat(64) + ".jpg", nm: "x.jpg", iw: 800, ih: 600, x: 0, y: 600, w: 1080, h: 480 });
  add({ k: "text", tx: "On a photo", size: 60, fc: "#777777", x: 80, y: 800, w: 800 });
  const doc = M.normDoc(d);
  const f = CK.run(doc);
  assert.ok(!f.some((x) => x.id === onNavy));
  const dk = f.find((x) => x.id === darkOnNavy);
  assert.equal(dk.k, "contrast");
  assert.equal(f.filter((x) => x.k === "contrast").length, 1, "over a photo it says nothing");
  // the fix picks a design colour that reads on navy (the white)
  CK.fix(doc, dk, {});
  assert.equal(doc.items.find((x) => x.id === darkOnNavy).ax.fc, "#ffffff");
  // a gradient counts both ends
  const g = design();
  g.add({ k: "shape", shp: "rect", fc: "#ffffff", g: { a: "#ffffff", b: "#06b6d4", ang: 90 }, x: 0, y: 0, w: 1080, h: 1080 });
  g.add({ k: "text", tx: "White on a gradient", size: 40, fc: "#ffffff", x: 80, y: 80, w: 800 });
  assert.deepEqual(kinds(M.normDoc(g.d)), ["contrast"]);
});

test("check: print photos under 150 dpi and print sizes", () => {
  const { d, add } = design("mm");
  const W = d.setup.w;
  add({ k: "photo", a: "a".repeat(64) + ".jpg", nm: "small.jpg", iw: 600, ih: 400, x: 0, y: 0, w: W, h: W * 2 / 3 });
  add({ k: "photo", a: "b".repeat(64) + ".jpg", nm: "big.jpg", iw: 4000, ih: 3000, x: 0, y: 400, w: 200, h: 150 });
  add({ k: "text", tx: "Six and a half", size: 6.5, fc: "#000000", x: 40, y: 700, w: 300 });
  const f = CK.run(M.normDoc(d));
  assert.deepEqual(f.map((x) => x.k), ["lowres"]);
  assert.equal(f[0].fix, false);
  assert.ok(f[0].v < 150);
});

test("check: the Greek occasion sets read well in both languages", () => {
  const bad = [];
  TPL.list.filter((tp) => tp.cat === "sets").forEach((tp) => ["en", "el"].forEach((lang) => {
    CK.run(AX.fromTemplate(tp, lang, 1)).forEach((f) => bad.push(tp.id + " " + lang + " " + f.k + " " + f.v));
  }));
  assert.deepEqual(bad, []);
});

test("ask: the prompt carries the catalog, the design, the selection and the turns", () => {
  const { d, add } = design();
  const id = add({ k: "text", tx: "Summer sale", size: 96, x: 80, y: 80, w: 900 }).id;
  const p = CH.prompt({ doc: CMD.outline(M.normDoc(d), null), selected: [id], turns: [{ q: "bigger title", say: "Made it 120." }], q: "a little smaller", lang: "el" });
  assert.ok(p.system.includes(CMD.GUIDE));
  assert.ok(p.system.includes("in Greek"));
  assert.ok(p.system.includes("\"steps\""));
  assert.ok(p.user.includes("Summer sale") && p.user.includes(id));
  assert.ok(p.user.includes("Earlier request: bigger title"));
  assert.ok(p.user.trim().endsWith("Request: a little smaller"));
  const fix = CH.prompt({ doc: {}, q: "x", fix: "command 1 unknown op" });
  assert.ok(fix.user.includes("were refused: command 1 unknown op"));
  // only the last turns go
  const many = CH.prompt({ doc: {}, q: "x", turns: Array.from({ length: 9 }, (_, i) => ({ q: "q" + i, say: "s" })) });
  assert.equal((many.user.match(/Earlier request/g) || []).length, CH.MAX_TURNS);
});

test("ask: answers are checked like the Assistant's", () => {
  const ok = CH.parse('Sure! {"say": "Bigger now.", "steps": [{"op": "textstyle", "what": "text", "size": 120}]}', AIT.firstJson);
  assert.equal(ok.say, "Bigger now.");
  assert.equal(ok.steps.length, 1);
  assert.equal(ok.steps[0].op, "textstyle");
  assert.deepEqual(CH.parse('{"say": "It is a poster.", "steps": []}', AIT.firstJson), { say: "It is a poster.", steps: [] });
  assert.ok(CH.parse('{"say": "x", "steps": [{"op": "explode"}]}', AIT.firstJson).err);
  assert.ok(CH.parse('{"say": "gone", "steps": [{"op": "delete"}]}', AIT.firstJson).err.includes("delete"));
  assert.ok(CH.parse("I cannot do that", AIT.firstJson).err);
});

test("PK-G: add icon takes a downloaded pack's icon with its outlines and credit", () => {
  const { d } = design();
  const doc = M.normDoc(d);
  const ip = { v: 24, f: 0, p: ["M2 2L22 22"] };
  const env = { now: 5000, newId: M.newId, normItem: M.normItem, notes: [], addItem: AX.addItem,
    findIcon: () => ({ ico: "pk-rocket", ext: { ip }, sw: 2, cr: { src: "orospacks", id: "orospacks:tabler-line/rocket" } }) };
  const st = CMD.check([{ op: "add", what: "icon", icon: "rocket" }]).steps[0];
  assert.equal(CMD.apply(doc, st, env), 1);
  const it = doc.items.find((x) => x.ax && x.ax.k === "icon");
  assert.equal(it.ax.ico, "pk-rocket");
  assert.deepEqual(it.ext.ip, ip);
  // a plain id still works
  const d2 = M.normDoc(design().d);
  CMD.apply(d2, st, Object.assign({}, env, { findIcon: () => "star" }));
  assert.equal(d2.items.find((x) => x.ax && x.ax.k === "icon").ax.ico, "star");
  const src = read("atelier/assist.js");
  assert.ok(src.includes("AT.packIcon(w)") && src.includes("AT.packsReady()"));
  assert.ok(read("atelier/packs.js").includes("AT.packIcon = function"));
});

test("MD-2: the Greek occasions and search by meaning pick the templates", () => {
  assert.deepEqual(MD.guessCats("Πασχαλινή ανάρτηση"), ["social", "sets"]);
  assert.deepEqual(MD.guessCats("Καθαρά Δευτέρα φυλλάδιο"), ["flyer", "sets"]);
  const all = Object.values(MD.CAT_WORDS).flat().join(" ");
  ["beitrag", "plakat", "einladung", "speisekarte", "lebenslauf"].forEach((w) => assert.ok(!all.includes(w), "no German: " + w));
  // a named occasion: its own set first, in the format named
  const first = (q) => MD.pickTemplates(q, TPL.list, 3)[0].id;
  assert.equal(first("Πασχαλινή ανάρτηση για το Instagram"), "set-easter-post");
  assert.equal(first("An Easter story"), "set-easter-story");
  assert.equal(first("πρόσκληση για βάφτιση"), "set-baptism-invite");
  assert.equal(first("Καθαρά Δευτέρα φυλλάδιο"), "set-cleanmonday-flyer");
  assert.equal(first("αφίσα για την 28η Οκτωβρίου"), "set-oct28-poster");
  assert.equal(first("χρόνια πολλά για τη γιορτή της Μαρίας"), "set-nameday-post");
  assert.equal(MD.guessOccasion("a coffee shop menu"), "");
  assert.equal(MD.guessOccasion("a bakery opening"), "opening");
  assert.equal(first("αφίσα για παρουσίαση βιβλίου"), "set-bookevent-poster");
  assert.equal(first("πρόσκληση για τα γενέθλια της Σοφίας"), "set-birthday-invite");
  // what search by meaning ranked first comes in, never twice
  const near = MD.pickTemplates("something nice", TPL.list, 3, ["set-oct28-poster", "menu-cafe"]);
  assert.deepEqual(near.slice(0, 2).map((x) => x.id), ["set-oct28-poster", "menu-cafe"]);
  assert.equal(new Set(near.map((x) => x.id)).size, 3);
  const src = read("atelier/magicdesign.js");
  assert.ok(src.includes("AT.restyle.onCopy(d, i, desc"));
  assert.ok(src.includes("AT.ai.pick(AT.ai.conf())"));
  assert.ok(read("atelier/restyle.js").includes("function onCopy(d, k, seed, colours)"));
});

test("wiring: scripts, AI tab, Download, strings EN = EL, help, Bible", () => {
  const html = read("atelier/index.html");
  const at = (f) => html.indexOf('src="' + f + "?");
  assert.ok(at("check.js") > at("magicdesign.js") && at("chat.js") > at("check.js") && at("assist.js") > 0 && at("chat.js") > at("assist.js"));
  const ai = read("atelier/ai.js");
  assert.ok(ai.includes("AT.chat.section(body)") && ai.includes("AT.check.section(body)"));
  assert.ok(read("atelier/io.js").includes("AT.check.count(doc)") && read("atelier/io.js").includes("AT.check.line(found, close)"));
  assert.ok(read("atelier/assist.js").includes("rq.onDone"));
  for (const f of ["atelier/check.js", "atelier/chat.js"]) {
    const s = read(f), en = s.slice(s.indexOf("en: {"), s.indexOf("el: {")), el = s.slice(s.indexOf("el: {"), s.indexOf("AT.addStrings"));
    const keys = (x) => (x.match(/"((?:ck|ask)\.[a-z0-9.]+)":/gi) || []).sort();
    assert.ok(keys(en).length > 8, f);
    assert.deepEqual(keys(el), keys(en), f);
  }
  const md = read("atelier/magicdesign.js");
  ["md.noAi", "md.finding", "md.makingNo"].forEach((k) => assert.equal(md.split('"' + k + '": ').length - 1, 2, k));
  assert.ok(read("atelier/help.en.txt").includes("**Ask Atelier.**") && read("atelier/help.en.txt").includes("**Check the design.**"));
  assert.ok(read("atelier/help.el.txt").includes("**Ζήτα από το Ατελιέ.**") && read("atelier/help.el.txt").includes("**Έλεγχος σχεδίου.**"));
  const bible = read("OROS_BIBLE.md");
  ["ASK-1 · Ask Atelier", "DCHK-1 · Check the design", "MD-2 · Design from a description v2", "PK-G · Pack icons through orOS Gate"].forEach((k) => assert.ok(bible.includes(k), k));
});
