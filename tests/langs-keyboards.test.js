// orOS — tests for LANG-DL wave Λ3: keyboards and emoji names of the
// languages for your texts (osk.js, typing/, emoji.js, settings/langs.js).
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const MODELS = path.join(ROOT, "..", "oros-models");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
function fresh(p) { const f = require.resolve(path.join(ROOT, p)); delete require.cache[f]; return require(f); }

// A small French layout in the shape of oros-models keyboard/fr.json.
const FR = {
  ver: 1, code: "fr", name: "Français (AZERTY)", short: "FR", source: "xkeyboard-config",
  osk: {
    rows: [["é", "è", "ç", "à"], ["a", "z", "e", "r", "t", "y", "u", "i", "o", "p", "^"],
           ["q", "s", "d", "f", "g", "h", "j", "k", "l", "m", "ù"], ["w", "x", "c", "v", "b", "n"]],
    shifted: { "^": "¨" }, dead: { "^": "circ", "¨": "dial" },
    combine: { circ: { e: "ê", E: "Ê", a: "â" }, dial: { e: "ë", i: "ï" } }
  }
};
function realOrFixture(code) {
  const f = path.join(MODELS, "keyboard", code + ".json");
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
}

test("on-screen keyboard: a downloaded layout is checked, joins the layouts and types its accents", () => {
  const O = fresh("osk.js");
  assert.equal(O.fromPack(null), null);
  assert.equal(O.fromPack({ ver: 2, osk: FR.osk, name: "x", short: "x" }), null);
  assert.equal(O.fromPack(Object.assign({}, FR, { name: "" })), null, "a name is needed");
  assert.equal(O.fromPack(Object.assign({}, FR, { osk: Object.assign({}, FR.osk, { rows: [["<"], ["a"]] }) })), null, "no markup characters");
  assert.equal(O.fromPack(Object.assign({}, FR, { osk: Object.assign({}, FR.osk, { rows: [["abc"], ["a"]] }) })), null, "one key, one letter (two at most)");
  assert.equal(O.fromPack(Object.assign({}, FR, { osk: Object.assign({}, FR.osk, { rows: [["a"]] }) })), null, "two rows at least");
  const L = O.fromPack(Object.assign({}, FR, { osk: Object.assign({}, FR.osk, { dead: { "^": "circ", "x": "Bad Name" } }) }));
  assert.deepEqual(L.dead, { "^": "circ" }, "dead keys by a plain name only");

  assert.equal(O.register("en", FR), false, "English and Greek stay built in");
  assert.equal(O.register("fr", FR), true);
  assert.ok(O.LAYOUT_IDS.indexOf("fr") !== -1);
  assert.deepEqual(O.defaultLayouts(), ["en", "el", "fr"], "an added language's keyboard is on by default");
  const rows = O.keyRows("fr", "abc", 0);
  assert.equal(rows.length, 5, "four letter rows and the bottom row");
  assert.equal(rows[3][0].k, "shift", "Shift and Backspace go on the last letter row");
  assert.equal(rows[3][rows[3].length - 1].k, "back");
  assert.deepEqual(rows[1][10], { k: "dead", v: "circ" });
  assert.equal(O.keyRows("fr", "abc", 1)[0][0].v, "É", "Shift gives the capital");
  assert.deepEqual(O.keyRows("fr", "abc", 1)[1][10], { k: "dead", v: "dial" }, "Shift on ^ is ¨");
  assert.equal(O.combine("circ", "e", "fr"), "ê");
  assert.equal(O.combine("circ", "x", "fr"), "^x");
  assert.equal(O.combine("circ", " ", "fr"), "^");
  assert.equal(O.combine("tonos", "α"), "ά", "Greek is unchanged");
  assert.equal(O.deadChar("dial", "fr"), "¨");

  // prefs: a chosen list gets the new one only when asked; Settings lists it
  let p = O.withLayout({ v: 1 }, "en", "fr", false);
  assert.deepEqual(p.layouts, ["en", "el"]);
  assert.deepEqual(O.listed(p, "en"), ["en", "el", "fr"]);
  p = O.withLayout(p, "en", "fr", true);
  assert.deepEqual(p.layouts, ["en", "el", "fr"]);
  // German is built in and only offered once its language is added
  assert.deepEqual(O.listed({ v: 1 }, "en"), ["en", "el", "fr"]);
  O.register("de");
  assert.deepEqual(O.listed({ v: 1 }, "en"), ["en", "el", "de", "fr"]);
  O.unregister("de");
  assert.ok(O.LAYOUTS.de, "German's layout itself stays");

  // a removed language: its layout goes, the choice is kept for its return
  O.unregister("fr");
  assert.equal(O.LAYOUTS.fr, undefined);
  assert.deepEqual(O.layoutsOf({ v: 1, layouts: ["el", "fr"] }, "en"), ["el"]);
  assert.deepEqual(O.withLayout({ v: 1, layouts: ["el", "fr"] }, "en", "en", true).layouts, ["en", "el", "fr"]);
});

test("on-screen keyboard: every layout in oros-models is usable (when checked out alongside)", (t) => {
  if (!fs.existsSync(path.join(MODELS, "keyboard"))) return t.skip("oros-models not checked out");
  const O = fresh("osk.js");
  for (const f of fs.readdirSync(path.join(MODELS, "keyboard")).filter((x) => /^[a-z]{2,3}\.json$/.test(x))) {
    const code = f.slice(0, -5), d = realOrFixture(code);
    const L = O.fromPack(d);
    assert.ok(L, code + " parses");
    assert.ok(L.rows.every((r) => r.length <= 13), code + ": a row fits a 360 px screen (13 keys at most)");
    assert.ok(O.register(code, d));
    const keys = O.keyRows(code, "abc", 0);
    assert.ok(keys.length >= 3, code);
  }
  assert.equal(O.combine("caron", "s", "cs"), "š");
  assert.equal(O.keyRows("tr", "abc", 1)[1][10].v, "İ", "Turkish i takes a dot in capitals");
  assert.equal(O.keyRows("ar", "abc", 0)[2][5].v, "لا", "the Arabic lam-alef key types both letters");
});

test("Typing Tutor: a downloaded layout and its practice material are checked", () => {
  const K = fresh("typing/layouts.js");
  const d = realOrFixture("fr");
  const T = { ver: 1, name: "Français", short: "FR", typing: { iso: true, rows: K.LAYOUTS.de.rows, keys: K.LAYOUTS.de.keys, dead: {},
    words: ["le", "la", "<b>", "été", "x".repeat(60)], sentences: ["Il fait beau."], texts: [{ id: "a1", a: "Hugo", w: "W", y: 1829, t: "Un texte assez long pour compter." }, { id: "../x", t: "x".repeat(40) }] } };
  assert.equal(K.fromPack("de", T), null, "German keeps its built-in layout");
  assert.equal(K.fromPack("fr", { ver: 1, name: "x", short: "x", typing: { rows: [[]], keys: {} } }), null);
  assert.equal(K.fromPack("fr", { ver: 1, name: "x", short: "x", typing: Object.assign({}, T.typing, { rows: [["KeyQ"], ["Evil"], ["KeyA"], ["KeyZ"]] }) }), null, "only known keys");
  const P = K.packPractice("fr", T);
  assert.deepEqual(P.words, ["le", "la", "été"]);
  assert.deepEqual(P.texts.map((x) => x.id), ["fr-a1"]);
  assert.equal(P.texts[0].l, "fr");
  if (!d) return;
  const L = K.register("fr", d);
  assert.ok(L && L.pack);
  assert.ok(K.LAYOUT_IDS.indexOf("fr") !== -1);
  assert.deepEqual(K.strokes("fr", "ê"), [{ code: "BracketLeft", shift: false }, { code: "KeyE", shift: false }]);
  assert.deepEqual(K.strokes("fr", "é"), [{ code: "Digit2", shift: false }]);
  assert.deepEqual(K.cap("fr", "BracketLeft"), ["^", "¨"]);
  assert.equal(K.guess("KeyQ", "a", false), "fr", "a French keyboard is told apart");
  const PP = K.packPractice("fr", d);
  assert.ok(PP.words.length >= 300 && PP.texts.length >= 3, "words and passages from public-domain literature");
  for (const x of PP.texts) assert.ok(Array.from(x.t).every((c) => K.strokes("fr", c)), x.id + " is typeable on AZERTY");
});

test("Typing Tutor: progress on a downloaded layout is kept and synced (TYPING v1)", () => {
  const C = fresh("typing/core.js");
  assert.ok(C.okLay("fr") && C.okLay("elp") && !C.okLay("FR") && !C.okLay("x_y"));
  const a = C.normalize({ set: { m: 2, lay: "ru" }, prog: { "ru|h1": { s: 3, w: 40, a: 98, m: 2 } } });
  const b = C.normalize({ prog: { "ru|h1": { s: 1, w: 50, a: 90, m: 3 } } });
  const m = C.merge(a, b);
  assert.deepEqual(m.prog["ru|h1"], { s: 3, w: 50, a: 98, m: 3 });
  assert.deepEqual(C.merge(m, m), m);
});

test("emoji: a language's names join the search, nothing else", () => {
  const E = fresh("emoji.js");
  const g = E.rows({ v: 1, groups: [{ id: "smileys", rows: "😀\tgrinning face\tπλατύ χαμόγελο\thappy\n🐱\tcat face\tγάτα\tpet" }] });
  assert.equal(E.extra(g, { ver: 1, rows: "😀\tvisage rieur\tcontent sourire\n🐶\tchien\t\nbad line\n🐱\t\tchat" }), 1, "only emoji the list has, only rows with a name");
  assert.deepEqual(E.search(g, "sourire").map((x) => x.e), ["😀"]);
  assert.deepEqual(E.search(g, "visage rieur").map((x) => x.e), ["😀"]);
  assert.deepEqual(E.search(g, "chat"), []);
  assert.equal(E.nameOf(g[0].list[0], "el"), "πλατύ χαμόγελο", "the name shown stays English or Greek");
  assert.equal(E.extra(g, { ver: 2, rows: "😀\tx" }), 0);
  assert.equal(E.extra(g, { ver: 1, rows: "x".repeat(900000) }), 0, "an oversized file counts for nothing");
});

test("emoji: every language's names in oros-models load (when checked out alongside)", (t) => {
  const dir = path.join(MODELS, "emoji");
  if (!fs.existsSync(dir)) return t.skip("oros-models not checked out");
  const E = fresh("emoji.js");
  global.window = undefined;
  const base = {};
  new Function("root", read("emoji/data.js").replace("(typeof window !== \"undefined\" ? window : globalThis)", "(root)"))(base);
  for (const f of fs.readdirSync(dir).filter((x) => /^[a-z]{2}\.json$/.test(x))) {
    const g = E.rows(base.OROS_EMOJI);
    const n = E.extra(g, JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
    assert.ok(n > 1500, f + ": " + n + " emoji named");
  }
  const g = E.rows(base.OROS_EMOJI);
  E.extra(g, JSON.parse(fs.readFileSync(path.join(dir, "ru.json"), "utf8")));
  assert.ok(E.search(g, "кошка").some((x) => x.e === "🐈"), "кошка finds 🐈");
});

test("catalogue: keyboards and emoji names are parts, the keyboard says if Typing Tutor has it", () => {
  const L = fresh("langs.js");
  const j = { languages: [{ code: "pl", name: { en: "Polish", el: "Πολωνικά" }, own: "Polski", parts: {
    keyboard: { files: [{ p: "keyboard/pl.json", size: 318, sha: "a".repeat(64) }], typing: false, licence: "MIT", source: "x" },
    emoji: { files: [{ p: "emoji/pl.json", size: 9, sha: "b".repeat(64) }] } } }] };
  const l = L.parse(j)[0];
  assert.equal(l.parts.keyboard.typing, false);
  assert.ok(l.parts.emoji);
  const idx = path.join(MODELS, "languages", "index.json");
  if (fs.existsSync(idx)) {
    const all = L.parse(JSON.parse(fs.readFileSync(idx, "utf8")));
    assert.ok(all.filter((x) => x.parts.keyboard).length >= 15);
    assert.equal(all.filter((x) => x.parts.emoji).length, 20);
    assert.equal(all.find((x) => x.code === "ar").parts.keyboard.typing, false);
  }
});

test("wiring: the shell reads the chosen keyboards and names, Settings tells it; data stays data", () => {
  const osk = read("osk.js"), emo = read("emoji.js"), app = read("typing/app.js"), sl = read("settings/langs.js"), langs = read("langs.js");
  assert.match(osk, /if \(chosenNow\(\)\.length\) loadPacks\(false\)/, "langs.js loads at start only when a keyboard was added");
  assert.match(osk, /L\.json\(l, "keyboard"\)/);
  assert.match(osk, /else b\.textContent = lab\.text;/, "key labels are text (icons are the file's own SVG)");
  assert.match(emo, /L\.json\(l, "emoji"\)/);
  assert.match(app, /L\.json\(l, "keyboard"\)/);
  assert.match(app, /loadKeyboards\(\);/);
  assert.match(sl, /\["orosOsk", "orosEmoji"\]/);
  assert.match(langs, /if \(hexOf\(h\) !== f\.sha\) throw err\("sha"\)/, "every file is checked by SHA-256 before it is read");
  for (const [n, s] of [["osk.js", osk], ["emoji.js", emo], ["typing/layouts.js", read("typing/layouts.js")], ["langs.js", langs]]) {
    assert.doesNotMatch(s, /\beval\(|new Function\(/, n + ": nothing in a downloaded file runs");
  }
  assert.doesNotMatch(read("sync.js"), /oros-langs/, "the choice of languages stays on the device");
  // strings
  assert.match(sl, /"lg\.part\.keyboardOsk": "On-screen keyboard"/);
  assert.match(sl, /"lg\.part\.keyboardOsk": "Πληκτρολόγιο οθόνης"/);
  assert.match(read("translations.js"), /"osk\.deadKey":\s+"Πλήκτρο σημαδιού/);
});
