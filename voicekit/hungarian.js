// ============================================================
// orOS voices — Hungarian text to phonemes (voicekit/hungarian.js, v1.0.0)
// Turns Hungarian text into the IPA phonemes a Piper voice was trained on
// (the Hungarian Piper voices learned espeak-ng's phonemes). Hungarian is
// written as it is said: the stress is on the first syllable, an accent
// makes a vowel long, a doubled letter a long consonant. Written here,
// MIT like the rest of orOS: espeak-ng (GPL-3.0) is never shipped or
// loaded. tests/voicekit-langs.test.js checks the output against words
// that espeak-ng phonemized (tests/fixtures/voicekit-hu.tsv).
//   HungarianVoice.words(text)      → numbers and symbols spelled out
//   HungarianVoice.word(w)          → the phonemes of one word ("sˈeːp")
//   HungarianVoice.sentences(text)  → [{ text, ph }], one per sentence
// Pure: no DOM, no network. UMD: module.exports in Node,
// window.HungarianVoice in the browser and in workers.
// i18n-inline-ok: the Hungarian words here are data (number words, short words), not text to translate.
// ============================================================
(function (root) {
  "use strict";

  var P = "ˈ";
  var V = { a: "ɑ", "á": "aː", e: "ɛ", "é": "eː", i: "i", "í": "iː", o: "o", "ó": "oː", "ö": "ø", "ő": "øː", "õ": "øː",
    u: "u", "ú": "uː", "ü": "y", "ű": "yː", "û": "yː", y: "i" };
  // longest first
  var DI = [["dzs", "dʒ"], ["cs", "tʃ"], ["dz", "dz"], ["gy", "ɟ"], ["ly", "j"], ["ny", "ɲ"], ["sz", "s"], ["ty", "c"],
    ["zs", "ʒ"], ["ch", "x"]];
  var ONE = { b: "b", c: "ts", d: "d", f: "f", g: "ɡ", h: "h", j: "j", k: "k", l: "l", m: "m", n: "n", p: "p", q: "k",
    r: "r", s: "ʃ", t: "t", v: "v", w: "v", x: "ks", z: "z" };
  var STOPLIKE = /^(?:[bdɡkptc]|ɟ|ts|tʃ|dʒ|dz)$/;

  function letters(low) {
    var out = [];
    for (var i = 0; i < low.length;) {
      var c = low[i];
      if (V[c] && !(c === "y" && out.length && /[gltn]/.test(low[i - 1]))) { out.push({ v: true, ph: V[c] }); i++; continue; }
      var hit = null;
      for (var k = 0; k < DI.length; k++) if (low.substr(i, DI[k][0].length) === DI[k][0]) { hit = DI[k]; break; }
      // a doubled digraph: ssz, ggy, nny, tty, lly, ccs, zzs
      if (!hit && low[i + 1]) {
        for (var d = 0; d < DI.length; d++) {
          var di = DI[d][0];
          if (di.length === 2 && low[i] === di[0] && low.substr(i + 1, 2) === di) { hit = [low.substr(i, 3), DI[d][1], true]; break; }
        }
      }
      if (hit) { out.push({ ph: hit[1], dbl: !!hit[2] }); i += hit[0].length; continue; }
      if (ONE[c]) {
        if (low[i + 1] === c) { out.push({ ph: ONE[c], dbl: true }); i += 2; continue; }
        out.push({ ph: ONE[c] }); i++; continue;
      }
      var b = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (V[b]) out.push({ v: true, ph: V[b] }); else if (ONE[b]) out.push({ ph: ONE[b] });
      i++;
    }
    return out;
  }

  function wordCore(low) {
    var s = letters(low);
    // sounds that meet: t + s → tʃː, sz + s → ʃ, n before k g → ŋ
    for (var i = 0; i < s.length - 1; i++) {
      var a = s[i], b = s[i + 1];
      if (a.ph === "t" && !a.dbl && b.ph === "ʃ") { a.ph = "tʃ"; a.dbl = true; s.splice(i + 1, 1); continue; }
      if (a.ph === "s" && b.ph === "ʃ") { s.splice(i, 1); i--; continue; }
      // a voiced sound before a voiceless stop turns voiceless (azt → ˈɑst, mondta → mˈontːɑ)
      if (b.ph === "t" && (a.ph === "z" || a.ph === "d")) {
        if (a.ph === "d") { a.ph = "t"; a.dbl = true; s.splice(i + 1, 1); i--; continue; }
        a.ph = "s";
      }
      // d gy + j → a long ɟ (tudja tˈuɟːɑ; after n a short one: mˈonɟɑ)
      if (b.ph === "j" && (a.ph === "d" || a.ph === "ɟ")) {
        a.ph = "ɟ"; a.dbl = !(s[i - 1] && s[i - 1].ph === "n"); s.splice(i + 1, 1); continue;
      }
      // t + j → cː (látja), n + j → ɲɲ (menjen), l + j → ʎj (teljes)
      if (b.ph === "j" && a.ph === "t") { a.ph = "c"; a.dbl = true; s.splice(i + 1, 1); continue; }
      if (b.ph === "j" && a.ph === "n") { a.ph = "ɲ"; a.dbl = true; s.splice(i + 1, 1); continue; }
      if (b.ph === "j" && a.ph === "l") { a.ph = "ʎ"; continue; }
      // t + sz → a long ts (tetszik)
      if (a.ph === "t" && b.ph === "s") { a.ph = "ts"; a.dbl = true; s.splice(i + 1, 1); continue; }
      // a long l before another consonant is short (állt)
      if (a.dbl && a.ph === "l" && !b.v) a.dbl = false;
      // gy + s → tʃː (nagysád)
      if (a.ph === "ɟ" && b.ph === "ʃ") { a.ph = "tʃ"; a.dbl = true; s.splice(i + 1, 1); continue; }
    }
    var out = "", marked = false;
    for (var j = 0; j < s.length; j++) {
      var x = s[j];
      if (x.v && !marked) { out += P; marked = true; }
      if (x.dbl) out += STOPLIKE.test(x.ph) ? x.ph + "ː" : x.ph + x.ph;
      else out += x.ph;
    }
    if (!marked) out = P + out;
    return out;
  }

  function word(w) {
    var low = String(w || "").toLowerCase().normalize("NFC");
    if (!/[a-záéíóöőúüű]/.test(low)) return "";
    return wordCore(low);
  }

  // ---------- numbers ----------
  var ONES = ["nulla", "egy", "kettő", "három", "négy", "öt", "hat", "hét", "nyolc", "kilenc"];
  var TENS = ["", "tizen", "huszon", "harminc", "negyven", "ötven", "hatvan", "hetven", "nyolcvan", "kilencven"];
  var TENS0 = ["", "tíz", "húsz"];
  function num(n) {
    if (n < 10) return ONES[n];
    if (n < 100) { var t = Math.floor(n / 10), o = n % 10; return o ? TENS[t] + ONES[o] : (TENS0[t] || TENS[t]); }
    if (n < 1000) { var h = Math.floor(n / 100), r = n % 100; return (h === 1 ? "" : (h === 2 ? "két" : ONES[h])) + "száz" + (r ? num(r) : ""); }
    if (n < 1e6) { var th = Math.floor(n / 1000), r2 = n % 1000; return (th === 1 ? "ezer" : num(th).replace(/kettő$/, "két") + "ezer") + (r2 ? " " + num(r2) : ""); }
    if (n < 1e9) { var mi = Math.floor(n / 1e6), r3 = n % 1e6; return num(mi).replace(/kettő$/, "két") + " millió" + (r3 ? " " + num(r3) : ""); }
    return String(n).split("").map(function (d) { return ONES[+d]; }).join(" ");
  }
  function number(s) {
    if (typeof s === "number") return num(Math.floor(Math.abs(s)));
    var t = String(s).replace(/[\s.](?=\d{3}(\D|$))/g, "");
    var m = t.split(",");
    var out = num(parseInt(m[0], 10) || 0);
    if (m[1]) out += " egész " + m[1].split("").map(function (d) { return ONES[+d]; }).join(" ");
    return out;
  }
  var SHORT = [[/\bpl\./g, "például"], [/\bstb\./g, "satöbbi"], [/\bkb\./g, "körülbelül"], [/\bill\./g, "illetve"],
    [/\bdr\./gi, "doktor"], [/\bút\b/g, "út"]];
  var SYM = { "€": " euró", "$": " dollár", "%": " százalék", "&": " és ", "+": " plusz ", "=": " egyenlő ", "°": " fok" };

  function words(text) {
    var t = String(text || "").normalize("NFC");
    SHORT.forEach(function (r) { t = t.replace(r[0], r[1]); });
    t = t.replace(/\b(\d{1,2}):(\d{2})\b/g, function (m, h, mi) { return num(+h) + " óra" + (+mi ? " " + num(+mi) : ""); });
    t = t.replace(/[€$%&+=°]/g, function (c) { return SYM[c]; });
    t = t.replace(/\d+(?:[.,]\d+)*/g, function (m) { return " " + number(m) + " "; });
    return t.replace(/[ \t]+/g, " ").trim();
  }

  // the articles and a few short words have no stress of their own in a sentence
  var LIGHT = { a: 1, az: 1, de: 1, "és": 1, s: 1, is: 1, hogy: 1, ha: 1 };

  var LETTERS = /[A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüűõû]+/g;
  // Letters of other languages (a name like Zürich, Kraków, Brontë) are
  // read as their plain letter: the voice has no sound for their marks.
  var OWN = "abcdefghijklmnopqrstuvwxyzáéíóöőúüű", FOLD = { "ß": "ss", "ł": "l", "ø": "o", "æ": "ae", "œ": "oe", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };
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
      if (!/[A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű]/.test(s)) return;
      var ph = s.replace(LETTERS, function (w) {
        var low = w.toLowerCase(), p = word(w);
        if (LIGHT[low]) p = p.replace(/ˈ/g, "");
        return p;
      })
        .replace(/[«»"“”„()\[\]]/g, "")
        .replace(/[;:–—]/g, ",")
        .replace(/…/g, ".")
        .replace(/[^\p{L}\p{M}ˈˌː ,.!?]/gu, " ")
        .replace(/\s+/g, " ")
        .replace(/\s+([,.!?])/g, "$1")
        .trim();
      out.push({ text: s, ph: ph });
    });
    return out;
  }

  var api = { word: word, words: words, sentences: sentences, number: number };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.HungarianVoice = api;
})(typeof self !== "undefined" ? self : this);
