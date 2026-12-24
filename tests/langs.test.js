// LANG-DL (Λ1): languages for your texts. langs.js reads the oros-models
// catalogue (languages/index.json) with strict checks; English and Greek
// are never listed; Settings › Language & search draws it from
// settings/langs.js (loaded on first open), every string in English and
// Greek, nothing as HTML, nothing downloaded without a tap.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const L = require("../langs.js");
const C = require("../settings/core.js");

const SHA = "a".repeat(64);
const CAT = {
  version: 1,
  languages: [
    { code: "it", name: { en: "Italian", el: "Ιταλικά" }, own: "Italiano", parts: {
      translate: { pairs: ["it-en", "en-it", "fr-en", "bad"], bytes: 53e6, licence: "MPL-2.0", source: "Mozilla" },
      spell: { files: [{ p: "spell/it/it.dic", size: 1000, sha: SHA }, { p: "../x", size: 1, sha: SHA }, { p: "spell/it/it.aff", size: 5, sha: "nope" }], licence: "GPL-3.0", source: "LibreOffice" },
      magic: { files: [{ p: "x", size: 1, sha: SHA }] }
    } },
    { code: "de", name: { en: "German", el: "Γερμανικά" }, own: "Deutsch", parts: {
      voice: { voices: [{ id: "de-thorsten", name: "Thorsten", bytes: 63e6, licence: "CC0-1.0", source: "Piper" }, { id: "<script>" }] } } },
    { code: "el", name: { en: "Greek" }, parts: { translate: { pairs: ["el-en"] } } },
    { code: "en", parts: { translate: { pairs: ["en-el"] } } },
    { code: "it", parts: { translate: { pairs: ["it-en"] } } },
    { code: "x-y", parts: { translate: { pairs: ["x-en"] } } },
    { code: "fr", name: { en: "French" }, parts: {} }
  ]
};

test("parse keeps only checked parts, never English or Greek, each code once", () => {
  const l = L.parse(CAT);
  assert.deepEqual(l.map((x) => x.code), ["it", "de"]);
  const it = l[0];
  assert.deepEqual(it.parts.translate.pairs, ["it-en", "en-it"], "only pairs of this language");
  assert.deepEqual(it.parts.spell.files, [{ p: "spell/it/it.dic", size: 1000, sha: SHA }], "no .., a real SHA-256");
  assert.equal(it.parts.spell.bytes, 1000);
  assert.ok(!it.parts.magic, "unknown parts are left out");
  assert.deepEqual(l[1].parts.voice.voices.map((v) => v.id), ["de-thorsten"]);
  assert.equal(L.parse(null).length, 0);
  assert.equal(L.parse({ languages: "x" }).length, 0);
});

test("labels, search and sizes", () => {
  const [it, de] = L.parse(CAT);
  assert.equal(L.label(it, "el"), "Italiano · Ιταλικά");
  assert.equal(L.label(de, "en"), "Deutsch · German");
  assert.ok(L.matches(it, "ιταλ") && L.matches(it, "ITALIANO") && L.matches(it, "it") && L.matches(it, ""));
  assert.ok(L.matches(it, "ιταλικα"), "accents aside");
  assert.ok(!L.matches(de, "ital"));
  assert.equal(L.bytes(it), 53e6 + 1000);
  assert.equal(L.bytes(it, ["spell"]), 1000);
});

test("the catalogue in oros-models parses whole, when it is checked out next to orOS", (t) => {
  const p = path.join(ROOT, "..", "oros-models", "languages", "index.json");
  if (!fs.existsSync(p)) { t.skip("oros-models not checked out"); return; }
  const raw = JSON.parse(fs.readFileSync(p, "utf8"));
  const l = L.parse(raw);
  assert.equal(l.length, raw.languages.length);
  assert.ok(l.every((x) => x.parts.translate && x.name.el && x.own));
  assert.ok(l.find((x) => x.code === "de").parts.voice);
  const V = require("../voicekit/voicekit.js");
  l.forEach((x) => (x.parts.voice ? x.parts.voice.voices : []).forEach((v) => assert.ok(V.VOICES[v.id], v.id + " is a voice orOS knows")));
});

test("Settings: a card in Language & search, loaded on first open, strings in English and Greek", () => {
  const APP = read("settings/settings.js"), MOD = read("settings/langs.js");
  assert.match(APP, /secTextLangs\(host\);/);
  assert.match(APP, /loadScript\("langs\.js"\)/);
  assert.match(MOD, /loadScript\("\.\.\/langs\.js"\)/);
  assert.ok(!read("settings/index.html").includes("langs.js"), "not loaded at start-up");
  assert.equal(C.findItem("textlangs")[1], "language");
  const sandbox = { SettingsCore: null };
  new Function("window", "document", MOD)(sandbox, {});
  const S = sandbox.SettingsLangs.STRINGS;
  assert.deepEqual(Object.keys(S.el).sort(), Object.keys(S.en).sort());
  [...MOD.matchAll(/t\("(lg\.[a-zA-Z.]*[a-zA-Z])"/g)].forEach((m) => assert.ok(S.en[m[1]] || C.STRINGS.en[m[1]], m[1]));
  L.PARTS.forEach((k) => assert.ok(S.en["lg.part." + k] && S.el["lg.part." + k], k));
  ["lg.title", "lg.loading"].forEach((k) => assert.ok(C.STRINGS.en[k] && C.STRINGS.el[k], k));
});

test("safe: text only, downloads only on a tap, the choice stays on this device", () => {
  const MOD = read("settings/langs.js"), LJ = read("langs.js");
  [MOD, LJ].forEach((s) => assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|eval\(|new Function/.test(s)));
  assert.match(MOD, /function add\(ctx, lang\)/);
  assert.ok(!/navigator\.language/.test(LJ + MOD), "nothing follows the browser's language");
  assert.match(LJ, /"oros-langs"/);
  assert.ok(!read("sync.js").includes("oros-langs"), "never synced");
});

test("Λ2: OCR parts keep their Tesseract code, plain files have addresses, apps ask ready()", () => {
  const l = L.parse({ languages: [{ code: "it", name: { en: "Italian", el: "Ιταλικά" }, parts: {
    ocr: { tess: "ita", files: [{ p: "ocr/ita.traineddata.gz", size: 9, sha: SHA }] },
    spell: { files: [{ p: "spell/it/it.aff", size: 3, sha: SHA }] } } },
    { code: "zh", parts: { ocr: { tess: "chi_sim<", files: [{ p: "ocr/chi_sim.traineddata.gz", size: 9, sha: SHA }] } } }] });
  assert.equal(l[0].parts.ocr.tess, "ita");
  assert.equal(l[1].parts.ocr.tess, undefined, "a strange code is dropped");
  assert.deepEqual(L.filesOf(l[0], "spell"), [{ url: L.MODELS + "spell/it/it.aff", size: 3, sha: SHA }]);
  assert.deepEqual(L.filesOf(l[0], "translate"), []);
  assert.match(read("langs.js"), /api\.ready = function \(part\)/);
});

test("Λ2: Writer checks a downloaded language, the worker checks every file, Scanner reads it with English and Greek", () => {
  const W = read("writer/writer.js"), SW = read("writer/spell-worker.js"), SC = read("scanpdf/scanpdf.js");
  assert.match(W, /function cleanLang\(v\) \{ return DOC_LANGS\.indexOf\(v\) !== -1 \|\| \/\^\[a-z\]\{2,3\}\$\/\.test/);
  assert.match(W, /L\.ready\('spell'\)/);
  assert.match(W, /'oros-langs-asked'/, "the offer is made once per language");
  assert.match(SW, /f\.url\.indexOf\(MODELS\) === 0/, "only orOS's own copy");
  assert.match(SW, /if \(hex\(d\) !== f\.sha\) throw new Error\("hash"\)/);
  assert.match(SC, /L\.ready\("ocr"\)/);
  assert.match(SC, /"https:\/\/koulaxizis\.github\.io\/oros-models\/ocr"/);
  const SCC = require("../scanpdf/core.js");
  assert.equal(SCC.readPrefs({ ocr: "ita+eng+ell" }).ocr, "ita+eng+ell");
  assert.equal(SCC.readPrefs({ ocr: "ita;rm" }).ocr, "ell+eng");
  assert.equal(SCC.readPrefs({ ocr: "eng" }).ocr, "eng");
});

test("Λ2: the spell checker reads AF flag aliases", () => {
  const WS = require("../writer/spell.js");
  const aff = "SET UTF-8\nAF 2\nAF A # 1\nAF AB # 2\nSFX A Y 1\nSFX A 0 s .\nSFX B Y 1\nSFX B 0 ed .\n";
  const d = new WS.Dictionary(aff, "2\nwalk/2\ncat/1\n");
  assert.ok(d.spell("walks") && d.spell("walked") && d.spell("cats"));
  assert.ok(!d.spell("cated"));
});

test("Λ5: a change tells orOS USB's System extension, and its Languages shelf opens Settings at Language & search", () => {
  const LJ = read("langs.js"), SH = read("shell.js");
  assert.match(LJ, /root\.document\.dispatchEvent\(new root\.CustomEvent\("oros-langs-changed"\)\)/);
  assert.match(SH, /setAttribute\("data-oros-app-open-at", "1"\)/);
  assert.match(SH, /if \(id === "settings\/language"\) \{ if \(hasApp\("settings"\)\) window\.__orosOpenAt\("settings", \{ section: "language" \}\); return; \}/);
});
