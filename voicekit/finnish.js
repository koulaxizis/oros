// ============================================================
// orOS voices — Finnish text to phonemes (voicekit/finnish.js, v1.0.0)
// Turns Finnish text into the IPA phonemes a Piper voice was trained on
// (the Finnish Piper voices learned espeak-ng's phonemes). Finnish is
// written as it is said: the stress is always on the first syllable, a
// light one on the third of longer words, doubled letters are long.
// Written here, MIT like the rest of orOS: espeak-ng (GPL-3.0) is never
// shipped or loaded. tests/voicekit-langs.test.js checks the output
// against words that espeak-ng phonemized (tests/fixtures/voicekit-fi.tsv).
//   FinnishVoice.words(text)      → numbers and symbols spelled out
//   FinnishVoice.word(w)          → the phonemes of one word ("kˈukːa")
//   FinnishVoice.sentences(text)  → [{ text, ph }], one per sentence
// Pure: no DOM, no network. UMD: module.exports in Node,
// window.FinnishVoice in the browser and in workers.
// i18n-inline-ok: the Finnish words here are data (number words, short words), not text to translate.
// ============================================================
(function (root) {
  "use strict";

  var P = "ˈ", S = "ˌ";
  var VOW = "aeiouyäöå";
  var VPH = { a: "a", e: "e", i: "i", o: "o", u: "u", y: "y", "ä": "æ", "ö": "ø", "å": "o" };
  var STOP = "kptbdg";
  // two vowels that make one syllable
  var DIPH = { ai: 1, ei: 1, oi: 1, ui: 1, yi: 1, "äi": 1, "öi": 1, au: 1, eu: 1, ou: 1, iu: 1, ey: 1, iy: 1, "äy": 1,
    "öy": 1, ie: 1, uo: 1, "yö": 1 };
  function isV(c) { return !!c && VOW.indexOf(c) >= 0; }

  // the word → syllables of { on (consonants before), nuc (vowel letters), coda }
  function units(low) {
    var u = [], n = low.length;
    for (var i = 0; i < n; i++) {
      var c = low[i], nx = low[i + 1];
      if (isV(c)) {
        if (nx === c) { u.push({ v: true, l: c, long: true }); i++; continue; }
        u.push({ v: true, l: c });
        continue;
      }
      if (c === "n" && nx === "g") { u.push({ ph: "ŋŋ" }); i++; continue; }
      if (c === "n" && nx === "k") { u.push({ ph: "ŋ" }); continue; }
      if (c === "n" && (nx === "p" || nx === "b" || nx === "m")) { u.push({ ph: "m" }); continue; }   // enpä → ˈempæ
      if (nx === c && STOP.indexOf(c) >= 0) { u.push({ ph: (c === "g" ? "ɡ" : c) + "ː" }); i++; continue; }
      if (c === "q") { u.push({ ph: "k" }); continue; }
      if (c === "x") { u.push({ ph: "ks" }); continue; }
      if (c === "z") { u.push({ ph: "ts" }); continue; }
      if (c === "c") { u.push({ ph: "k" }); continue; }
      if (c === "w") { u.push({ ph: "v" }); continue; }
      if (c === "š") { u.push({ ph: "ʃ" }); continue; }
      if (c === "ž") { u.push({ ph: "ʒ" }); continue; }
      if (c === "g") { u.push({ ph: "ɡ" }); continue; }
      if (/[a-z]/.test(c)) { u.push({ ph: c }); continue; }
      var b = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (/[a-z]/.test(b)) u.push(isV(b) ? { v: true, l: b } : { ph: b });
    }
    // join vowels into nuclei: a long vowel stands alone; two different vowels join when they make a diphthong
    var out = [];
    for (var k = 0; k < u.length; k++) {
      var x = u[k];
      if (!x.v) { out.push(x); continue; }
      var prev = out[out.length - 1];
      if (prev && prev.nuc && !prev.long && prev.nuc.length === 1 && !x.long && DIPH[prev.nuc + x.l] &&
        // ie uo yö are diphthongs only in the first syllable
        (!/^(ie|uo|yö)$/.test(prev.nuc + x.l) || prev.first)) {
        prev.nuc += x.l; continue;
      }
      out.push({ nuc: x.l, long: !!x.long, first: !out.some(function (o) { return o.nuc; }) });
    }
    return out;
  }

  function wordCore(low) {
    var u = units(low);
    var nucs = u.filter(function (x) { return x.nuc; });
    var count = nucs.length, seen = 0, s = "";
    for (var i = 0; i < u.length; i++) {
      var x = u[i];
      if (!x.nuc) { s += x.ph; continue; }
      var idx = seen++;
      var ph = x.nuc.split("").map(function (c) { return VPH[c] || c; }).join("");
      if (x.long) ph += "ː";
      // an unstressed short i (not in a diphthong) is lax: ɪ
      var mark = idx === 0 ? P : (idx % 2 === 0 && count >= 4 && idx < count - 1) ? S : "";
      // (not with a light stress, nor before another vowel; a long one too: pˈirtːɪːn)
      var nextU = u[i + 1];
      if (idx > 0 && !mark && x.nuc === "i" && !(nextU && nextU.nuc)) ph = x.long ? "ɪː" : "ɪ";
      if (mark) {
        // the mark goes before the syllable's own consonant (kˈan.taj.ˌa.nɪ → the vowel's onset stays left)
        s += mark;
      }
      s += ph;
    }
    return s;
  }

  function word(w) {
    var low = String(w || "").toLowerCase().normalize("NFC");
    if (!/[a-zäöå]/.test(low)) return "";
    return wordCore(low);
  }

  // ---------- numbers ----------
  var ONES = ["nolla", "yksi", "kaksi", "kolme", "neljä", "viisi", "kuusi", "seitsemän", "kahdeksan", "yhdeksän", "kymmenen"];
  function num(n) {
    if (n <= 10) return ONES[n];
    if (n < 20) return ONES[n - 10] + "toista";
    if (n < 100) { var t = Math.floor(n / 10), o = n % 10; return ONES[t] + "kymmentä" + (o ? ONES[o] : ""); }
    if (n < 1000) { var h = Math.floor(n / 100), r = n % 100; return (h === 1 ? "sata" : ONES[h] + "sataa") + (r ? num(r) : ""); }
    if (n < 1e6) { var th = Math.floor(n / 1000), r2 = n % 1000; return (th === 1 ? "tuhat" : num(th) + "tuhatta") + (r2 ? " " + num(r2) : ""); }
    if (n < 1e9) { var mi = Math.floor(n / 1e6), r3 = n % 1e6; return (mi === 1 ? "miljoona" : num(mi) + " miljoonaa") + (r3 ? " " + num(r3) : ""); }
    return String(n).split("").map(function (d) { return ONES[+d]; }).join(" ");
  }
  function number(s) {
    if (typeof s === "number") return num(Math.floor(Math.abs(s)));
    var t = String(s).replace(/[\s.](?=\d{3}(\D|$))/g, "");
    var m = t.split(",");
    var out = num(parseInt(m[0], 10) || 0);
    if (m[1]) out += " pilkku " + m[1].split("").map(function (d) { return ONES[+d]; }).join(" ");
    return out;
  }
  var SHORT = [[/\besim\./g, "esimerkiksi"], [/\bjne\./g, "ja niin edelleen"], [/\bns\./g, "niin sanottu"], [/\bnk\./g, "niin kutsuttu"],
    [/\bmm\./g, "muun muassa"], [/\bklo\b/g, "kello"], [/\bn\.\s?(?=\d)/g, "noin "]];
  var SYM = { "€": " euroa", "$": " dollaria", "%": " prosenttia", "&": " ja ", "+": " plus ", "=": " on ", "°": " astetta" };

  function words(text) {
    var t = String(text || "").normalize("NFC");
    SHORT.forEach(function (r) { t = t.replace(r[0], r[1]); });
    t = t.replace(/\b(\d{1,2})[.:](\d{2})\b/g, function (m, h, mi) { return num(+h) + (+mi ? " " + num(+mi) : ""); });
    t = t.replace(/[€$%&+=°]/g, function (c) { return SYM[c]; });
    t = t.replace(/\d+(?:[.,]\d+)*/g, function (m) { return " " + number(m) + " "; });
    return t.replace(/[ \t]+/g, " ").trim();
  }

  var LIGHT = {};
  "ja on ei se että kun kuin jos niin mutta tai vaan".split(" ").forEach(function (w) { LIGHT[w] = 1; });

  var LETTERS = /[A-Za-zÄÖÅäöåŠŽšž]+/g;
  // Letters of other languages (a name like Zürich, Kraków, Brontë) are
  // read as their plain letter: the voice has no sound for their marks.
  var OWN = "abcdefghijklmnopqrstuvwxyzäöåšž", FOLD = { "ß": "ss", "ł": "l", "ø": "o", "æ": "ae", "œ": "oe", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };
  function fold(text) {
    return String(text || "").normalize("NFC").replace(/\p{L}/gu, function (c) {
      var l = c.toLowerCase();
      if (OWN.indexOf(l) !== -1) return c;
      var f = FOLD[l] || l.normalize("NFD").replace(/\p{M}/gu, "");
      return c === l ? f : f.toUpperCase();
    });
  }
  function sentences(text) {
    var t = words(fold(text));
    if (!t.trim()) return [];
    var list = t.match(/[^.!?…]+[.!?…]*["»«“”)]*/g) || [];
    var out = [];
    list.forEach(function (raw) {
      var s = raw.trim();
      if (!/[A-Za-zÄÖÅäöå]/.test(s)) return;
      var ph = s.replace(LETTERS, function (w) {
        var low = w.toLowerCase(), p = word(w);
        if (LIGHT[low]) p = p.replace(/[ˈˌ]/g, "");
        return p;
      })
        .replace(/[«»"“”„()\[\]]/g, "")
        .replace(/[;:–—]/g, ",")
        .replace(/…/g, ".")
        .replace(/[^\p{L}\p{M}ˈˌː ,.!?]/gu, " ")
        .replace(/\s+/g, " ")
        .replace(/\s+([,.!?])/g, "$1")
        .replace(/n (?=[ˈˌ]?k)/g, "ŋ ")          // n before k across words: ŋ (oleŋ kˈotona)
        .trim();
      out.push({ text: s, ph: ph });
    });
    return out;
  }

  var api = { word: word, words: words, sentences: sentences, number: number };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.FinnishVoice = api;
})(typeof self !== "undefined" ? self : this);
