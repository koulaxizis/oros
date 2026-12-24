// ============================================================
// orOS voices — Polish text to phonemes (voicekit/polish.js, v1.0.0)
// Turns Polish text into the IPA phonemes a Piper voice was trained on
// (the Polish Piper voices learned espeak-ng's phonemes). Polish is
// written as it is said: the stress is on the syllable before the last,
// i softens the consonant before it, ą ę are nasal, consonants lose their
// voice at the end and before a voiceless one. Written here, MIT like the
// rest of orOS: espeak-ng (GPL-3.0) is never shipped or loaded.
// tests/voicekit-langs.test.js checks the output against words that
// espeak-ng phonemized (tests/fixtures/voicekit-pl.tsv).
//   PolishVoice.words(text)      → numbers and symbols spelled out
//   PolishVoice.word(w)          → the phonemes of one word ("dˈɔbrɨ")
//   PolishVoice.sentences(text)  → [{ text, ph }], one per sentence
// Pure: no DOM, no network. UMD: module.exports in Node,
// window.PolishVoice in the browser and in workers.
// i18n-inline-ok: the Polish words here are data (number words, short words), not text to translate.
// ============================================================
(function (root) {
  "use strict";

  var P = "ˈ", S = "ˌ";
  var V = { a: "a", e: "ɛ", i: "i", o: "ɔ", u: "u", "ó": "u", y: "ɨ", "ą": "ɔ̃", "ę": "ɛ̃" };
  var DI = [["dzi", "dʑ", 1], ["dż", "dʒ"], ["dź", "dʑ"], ["dz", "dʑ"], ["sz", "ʃ"], ["cz", "tʃ"], ["rz", "ʒ", 0, 1],
    ["ch", "x"], ["si", "ɕ", 1], ["zi", "ʑ", 1], ["ci", "tɕ", 1], ["ni", "ɲ", 1]];
  var ONE = { b: "b", c: "ts", "ć": "tɕ", d: "d", f: "f", g: "ɡ", h: "x", j: "j", k: "k", l: "l", "ł": "w", m: "m", n: "n",
    "ń": "ɲ", p: "p", q: "k", r: "r", s: "s", "ś": "ɕ", t: "t", v: "v", w: "v", x: "ks", z: "z", "ź": "ʑ", "ż": "ʒ" };
  var DEV = { b: "p", d: "t", "ɡ": "k", v: "f", z: "s", "ʒ": "ʃ", "ʑ": "ɕ", dz: "ts", "dʑ": "tɕ", "dʒ": "tʃ" };
  var VOICELESS = /^(?:p|t|k|f|s|ʃ|ɕ|x|ts|tʃ|tɕ)$/;
  var SOFTEN_I = { p: "pʲ", b: "bj", m: "mʲ", f: "fʲ", v: "vʲ", k: "kʲ", "ɡ": "ɡʲ", x: "xʲ", l: "l", r: "rj", t: "tj", d: "dj" };
  function isV(c) { return !!c && V[c] != null; }

  function segs(low) {
    var out = [];
    for (var i = 0; i < low.length;) {
      var c = low[i];
      if (isV(c)) {
        // au eu: the u is a glide
        if (c === "u" && out.length && out[out.length - 1].v && /^[aɛ]$/.test(out[out.length - 1].ph)) { out.push({ ph: "w" }); i++; continue; }
        out.push({ v: true, ph: V[c], nasal: c === "ą" || c === "ę" }); i++; continue;
      }
      var hit = null;
      for (var k = 0; k < DI.length; k++) if (low.substr(i, DI[k][0].length) === DI[k][0]) { hit = DI[k]; break; }
      if (hit) {
        var len = hit[0].length;
        if (hit[2]) {
          // si zi ci dzi ni: before a vowel the i only softens; else it is a vowel too
          if (isV(low[i + len])) { out.push({ ph: hit[1] === "ɲ" ? "ɲʲ" : hit[1] }); i += len; continue; }
          out.push({ ph: hit[1] }); i += len - 1; continue;
        }
        out.push({ ph: hit[1], rz: !!hit[3] }); i += len; continue;
      }
      if (ONE[c]) {
        // another consonant + i + vowel: the consonant softens and the i goes (miasto mʲˈastɔ)
        if (low[i + 1] === "i" && isV(low[i + 2]) && SOFTEN_I[ONE[c]]) {
          var sp = SOFTEN_I[ONE[c]];
          if (sp.length === 2 && sp[1] === "j") { out.push({ ph: sp[0] }); out.push({ ph: "j" }); }
          else out.push({ ph: sp });
          i += 2; continue;
        }
        // b d t before an i: softened too (bʲˈiŋka, tʲitˈɔizm)
        if (low[i + 1] === "i" && /^[bdt]$/.test(ONE[c])) { out.push({ ph: ONE[c] + "ʲ" }); i++; continue; }
        out.push({ ph: ONE[c] }); i++; continue;
      }
      i++;
    }
    // ą ę: before a stop or affricate a nasal consonant; at the end ę is plain ɛ
    for (var n = 0; n < out.length; n++) {
      var x = out[n];
      if (!x.nasal) continue;
      var nx = out[n + 1], base = x.ph === "ɔ̃" ? "ɔ" : "ɛ";
      if (!nx) { if (base === "ɛ") x.ph = "ɛ"; continue; }
      var f = nx.ph.replace("ʲ", "");
      if (/^[pb]$/.test(f)) { x.ph = base; out.splice(n + 1, 0, { ph: "m" }); }
      else if (/^(?:t|d|ts|dz|tʃ|dʒ)$/.test(f)) { x.ph = base; out.splice(n + 1, 0, { ph: "n" }); }
      else if (/^[kɡ]$/.test(f)) { x.ph = base; out.splice(n + 1, 0, { ph: "ŋ" }); }
      else if (/^(?:tɕ|dʑ|ɕ)$/.test(f)) { x.ph = base; out.splice(n + 1, 0, { ph: "ɲ" }); }
      else if (/^[lw]$/.test(f)) x.ph = base;
    }
    // n before k g: ŋ
    for (var q = 0; q < out.length - 1; q++) if (out[q].ph === "n" && /^[kɡ]/.test(out[q + 1].ph)) out[q].ph = "ŋ";
    // rz and w after a voiceless consonant lose their voice (chrząszcz xʃˈɔ̃ʃtʃ, twój tfˈuj)
    for (var r = 1; r < out.length; r++) {
      if (VOICELESS.test(out[r - 1].ph) && (out[r].rz || out[r].ph === "ʒ" && out[r].rz) ) out[r].ph = "ʃ";
      if (VOICELESS.test(out[r - 1].ph) && out[r].ph === "v") out[r].ph = "f";
    }
    // a voiced consonant before a voiceless one, and at the end, loses its voice
    for (var e = out.length - 2; e >= 0; e--) {
      if (!out[e].v && DEV[out[e].ph] && VOICELESS.test(out[e + 1].ph)) out[e].ph = DEV[out[e].ph];
    }
    for (var z = out.length - 1; z >= 0 && !out[z].v && (DEV[out[z].ph] || VOICELESS.test(out[z].ph)); z--) if (DEV[out[z].ph]) out[z].ph = DEV[out[z].ph];
    return out;
  }

  function wordCore(low) {
    var s = segs(low);
    var vix = [];
    s.forEach(function (x, i) { if (x.v) vix.push(i); });
    var st = vix.length >= 2 ? vix.length - 2 : 0;
    var out = "";
    for (var i = 0; i < s.length; i++) {
      var k = vix.indexOf(i);
      if (k >= 0) {
        if (k === st) out += P;
        else if (k % 2 === 0 && st - k >= 2) out += S;
      }
      out += s[i].ph;
    }
    if (!vix.length) out = P + out;
    return out;
  }

  function word(w) {
    var low = String(w || "").toLowerCase().normalize("NFC");
    if (!/[a-ząćęłńóśźż]/.test(low)) return "";
    return wordCore(low);
  }

  // ---------- numbers ----------
  var ONES = ["zero", "jeden", "dwa", "trzy", "cztery", "pięć", "sześć", "siedem", "osiem", "dziewięć", "dziesięć",
    "jedenaście", "dwanaście", "trzynaście", "czternaście", "piętnaście", "szesnaście", "siedemnaście", "osiemnaście",
    "dziewiętnaście"];
  var TENS = ["", "", "dwadzieścia", "trzydzieści", "czterdzieści", "pięćdziesiąt", "sześćdziesiąt", "siedemdziesiąt",
    "osiemdziesiąt", "dziewięćdziesiąt"];
  var HUN = ["", "sto", "dwieście", "trzysta", "czterysta", "pięćset", "sześćset", "siedemset", "osiemset", "dziewięćset"];
  function num(n) {
    if (n < 20) return ONES[n];
    if (n < 100) { var o = n % 10; return TENS[Math.floor(n / 10)] + (o ? " " + ONES[o] : ""); }
    if (n < 1000) { var r = n % 100; return HUN[Math.floor(n / 100)] + (r ? " " + num(r) : ""); }
    if (n < 1e6) {
      var th = Math.floor(n / 1000), r2 = n % 1000, last = th % 10, teen = th % 100 >= 12 && th % 100 <= 14;
      var w = th === 1 ? "tysiąc" : num(th) + (last >= 2 && last <= 4 && !teen ? " tysiące" : " tysięcy");
      return w + (r2 ? " " + num(r2) : "");
    }
    if (n < 1e9) { var mi = Math.floor(n / 1e6), r3 = n % 1e6; return (mi === 1 ? "milion" : num(mi) + " milionów") + (r3 ? " " + num(r3) : ""); }
    return String(n).split("").map(function (d) { return ONES[+d]; }).join(" ");
  }
  function number(s) {
    if (typeof s === "number") return num(Math.floor(Math.abs(s)));
    var t = String(s).replace(/[\s.](?=\d{3}(\D|$))/g, "");
    var m = t.split(",");
    var out = num(parseInt(m[0], 10) || 0);
    if (m[1]) out += " przecinek " + m[1].split("").map(function (d) { return ONES[+d]; }).join(" ");
    return out;
  }
  var SHORT = [[/\bnp\./g, "na przykład"], [/\bitd\./g, "i tak dalej"], [/\bitp\./g, "i tym podobne"], [/\btzn\./g, "to znaczy"],
    [/\bok\.\s?(?=\d)/g, "około "], [/\bnr\s?(?=\d)/g, "numer "], [/\bzł\b/g, "złotych"], [/\bgodz\./g, "godzina"]];
  var SYM = { "€": " euro", "$": " dolarów", "%": " procent", "&": " i ", "+": " plus ", "=": " równa się ", "°": " stopni" };

  function words(text) {
    var t = String(text || "").normalize("NFC");
    SHORT.forEach(function (r) { t = t.replace(r[0], r[1]); });
    t = t.replace(/\b(\d{1,2}):(\d{2})\b/g, function (m, h, mi) { return num(+h) + " " + num(+mi); });
    t = t.replace(/[€$%&+=°]/g, function (c) { return SYM[c]; });
    t = t.replace(/\d+(?:[.,]\d+)*/g, function (m) { return " " + number(m) + " "; });
    return t.replace(/[ \t]+/g, " ").trim();
  }

  var LIGHT = {};
  "się i a w z o u na do od po za we ze to że nie by mi ci go mu je jest".split(" ").forEach(function (w) { LIGHT[w] = 1; });

  var LETTERS = /[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]+/g;
  // Letters of other languages (a name like Zürich, Kraków, Brontë) are
  // read as their plain letter: the voice has no sound for their marks.
  var OWN = "abcdefghijklmnopqrstuvwxyząćęłńóśźż", FOLD = { "ß": "ss", "ł": "l", "ø": "o", "æ": "ae", "œ": "oe", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };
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
      if (!/[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]/.test(s)) return;
      var ph = s.replace(LETTERS, function (w) {
        var low = w.toLowerCase();
        if (low === "w") return "v";
        if (low === "z") return "z";
        var p = word(w);
        if (LIGHT[low]) p = p.replace(/[ˈˌ]/g, "");
        return p;
      })
        .replace(/[«»"“”„()\[\]]/g, "")
        .replace(/[;:–—]/g, ",")
        .replace(/…/g, ".")
        .replace(/[^\p{L}\p{M}ˈˌː ,.!?]/gu, " ")
        .replace(/\s+/g, " ")
        .replace(/\s+([,.!?])/g, "$1")
        // the prepositions w z before a voiceless sound: f s (f krakˈɔvʲɛ)
        .replace(/(^| )v (?=[ˈˌ]?(?:p|t|k|f|s|ʃ|ɕ|x|ts|tʃ|tɕ))/g, "$1f ")
        .replace(/(^| )z (?=[ˈˌ]?(?:p|t|k|f|ʃ|ɕ|x|ts|tʃ|tɕ))/g, "$1s ")
        .trim();
      out.push({ text: s, ph: ph });
    });
    return out;
  }

  var api = { word: word, words: words, sentences: sentences, number: number };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PolishVoice = api;
})(typeof self !== "undefined" ? self : this);
