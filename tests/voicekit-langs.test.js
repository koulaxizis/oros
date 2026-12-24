// orOS voices for the languages added on demand (LANG-DL Λ4): text to
// phonemes for Spanish, Italian, Portuguese, Romanian, Finnish,
// Hungarian, Czech, Polish and Albanian (voicekit/<language>.js) and
// their voices in voicekit/voicekit.js. Like German, the phonemes are
// checked against what espeak-ng 1.52 gives the same words
// (tests/fixtures/voicekit-<code>.tsv), because the Piper voices learned
// espeak-ng's phonemes; espeak-ng itself is never part of orOS.
// The bars sit a little under what the rules reach today. "sounds"
// leaves out stress marks, length, doubled letters and the vowel
// qualities espeak-ng guesses from a dictionary (e/ɛ, o/ɔ, i/ɪ, u/ʊ, l/ɫ):
// the voice still says those words clearly. Italian, Portuguese and
// Albanian put stress and open vowels where spelling does not show them,
// so their exact bar is low.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const fs = require("fs");

const ROOT = path.join(__dirname, "..");
const V = require(path.join(ROOT, "voicekit", "voicekit.js"));
const R = require(path.join(ROOT, "readaloud.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const strip = (s) => s.replace(/[ˈˌː]/g, "").replace(/ʲ+/g, "ʲ").replace(/ɛ/g, "e").replace(/ɔ/g, "o")
  .replace(/ɪ/g, "i").replace(/ʊ/g, "u").replace(/ɫ/g, "l").replace(/(.)\1/g, "$1");

const LANGS = {
  es: { g2p: "spanish", glob: "SpanishVoice", voice: "es-davefx", exact: 0.97, sounds: 0.98 },
  it: { g2p: "italian", glob: "ItalianVoice", voice: "it-paola", exact: 0.60, sounds: 0.86 },
  pt: { g2p: "portuguese", glob: "PortugueseVoice", voice: "pt-tugao", exact: 0.45, sounds: 0.60 },
  ro: { g2p: "romanian", glob: "RomanianVoice", voice: "ro-mihai", exact: 0.70, sounds: 0.86 },
  fi: { g2p: "finnish", glob: "FinnishVoice", voice: "fi-harri", exact: 0.95, sounds: 0.97 },
  hu: { g2p: "hungarian", glob: "HungarianVoice", voice: "hu-anna", exact: 0.93, sounds: 0.95 },
  cs: { g2p: "czech", glob: "CzechVoice", voice: "cs-jirka", exact: 0.95, sounds: 0.95 },
  pl: { g2p: "polish", glob: "PolishVoice", voice: "pl-gosia", exact: 0.88, sounds: 0.88 },
  sq: { g2p: "albanian", glob: "AlbanianVoice", voice: "sq-edon", exact: 0.37, sounds: 0.74 }
};
const mod = (c) => require(path.join(ROOT, "voicekit", LANGS[c].g2p + ".js"));

for (const c of Object.keys(LANGS)) {
  const L = LANGS[c];
  test(`${c}: the fixture words sound as espeak-ng says them (${L.exact * 100}% exactly, ${L.sounds * 100}% the same sounds)`, () => {
    const G = mod(c);
    const rows = read(`tests/fixtures/voicekit-${c}.tsv`).split("\n").filter((l) => l && l[0] !== "#").map((l) => l.split("\t"));
    assert.ok(rows.length >= 1400);
    let exact = 0, sounds = 0;
    const bad = [];
    for (const [w, e] of rows) {
      const g = G.word(w).normalize("NFD"), want = (e || "").normalize("NFD");
      if (g === want) exact++; else bad.push(w + "=" + g + "≠" + want);
      if (strip(g) === strip(want)) sounds++;
    }
    const a = exact / rows.length, b = sounds / rows.length;
    assert.ok(a >= L.exact, `exact only ${(a * 100).toFixed(1)}%; first misses: ${bad.slice(0, 8).join(" ")}`);
    assert.ok(b >= L.sounds, `sounds only ${(b * 100).toFixed(1)}%`);
  });

  test(`${c}: the voice is known, free for any use, from oros-voices, and every phoneme is one it has`, () => {
    const v = V.VOICES[L.voice];
    assert.ok(v, L.voice);
    assert.equal(v.lang, c);
    assert.equal(v.g2p, L.g2p);
    assert.equal(V.G2P[L.g2p], L.glob);
    assert.equal(V.forLang(c), L.voice);
    assert.ok(v.free && /^(CC0|CC BY 4\.0)$/.test(v.licence), v.licence);
    assert.equal(v.mirror, V.VOICES_MIRROR);
    const files = V.filesOf(L.voice);
    assert.equal(files.length, 2);
    for (const f of files) assert.match(f.sha, /^[0-9a-f]{64}$/);
    // the phonemes of a text with numbers, signs and names of other languages
    const G = mod(c);
    const s = G.sentences("12 345 € 50%. Zürich, Kraków, Brontë, São Paulo, Dvořák, Łódź, straße.");
    assert.ok(s.length >= 1);
    for (const x of s) {
      assert.ok(x.text && typeof x.ph === "string" && x.ph.length);
      assert.ok(!/[A-Z0-9<>=()]/.test(x.ph), x.ph);
      assert.ok(!/[\u0300-\u0302\u0304-\u036f]/.test(x.ph.normalize("NFD").replace(/[\u0303\u0329\u030a\u032f\u031d]/g, "")), x.ph);
    }
    assert.equal(typeof G.number, "function");
  });
}

test("each voice of the catalogue's languages has rules; the voice list stays one per language", () => {
  for (const [id, v] of Object.entries(V.VOICES)) {
    assert.ok(V.G2P[v.g2p] || v.kokoro || v.g2p === undefined, id + " " + v.g2p);
    if (v.g2p) assert.ok(fs.existsSync(path.join(ROOT, "voicekit", v.g2p + ".js")), v.g2p);
  }
});

test("Read aloud: every voice language is one it reads, with a sample sentence", () => {
  for (const c of Object.keys(LANGS)) {
    assert.ok(R.VOICE_LANGS.includes(c), c);
    assert.ok(R.SAMPLES[c], c);
  }
});

test("Read aloud: Latin text with no lang attribute reads in the added language it looks like", () => {
  const all = Object.keys(LANGS);
  const T = {
    es: "El niño está en la casa y no quiere salir con sus amigos.",
    it: "Il ragazzo è nella casa e non vuole uscire con gli amici.",
    pt: "O menino está em casa e não quer sair com os amigos.",
    ro: "Băiatul este în casă și nu vrea să iasă cu prietenii.",
    fi: "Poika on kotona ja hän ei halua lähteä ystävien kanssa.",
    hu: "A fiú otthon van, és nem akar elmenni a barátaival.",
    cs: "Chlapec je doma a nechce jít ven s přáteli, protože prší.",
    pl: "Chłopiec jest w domu i nie chce wyjść z przyjaciółmi.",
    sq: "Djali është në shtëpi dhe nuk do të dalë me shokët."
  };
  for (const [c, s] of Object.entries(T)) {
    assert.equal(R.langOf(s, "", "en", all), c, c);
    assert.equal(R.langOf(s, "", "en", [c]), c, c + " alone");
  }
  // not added: as before (English, or German)
  assert.equal(R.langOf(T.es, "", "en", []), "en");
  assert.equal(R.langOf(T.es, "", "en"), "en");
  // English and German stay themselves with every language added
  assert.equal(R.langOf("The boy is at home and does not want to go out with his friends.", "", "en", all), "en");
  assert.equal(R.langOf("Das ist nicht gut, und ich weiß es.", "", "en", all), "de");
  assert.equal(R.langOf("Schöne Grüße", "", "en", ["fi", "hu"]), "de");
  // a lang attribute still wins, Greek is still Greek
  assert.equal(R.langOf(T.es, "it", "en", all), "it");
  assert.equal(R.langOf("Καλημέρα κόσμε", "", "en", all), "el");
});
