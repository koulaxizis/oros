// ============================================================
// orOS voices — Albanian text to phonemes (voicekit/albanian.js, v1.0.0)
// Turns Albanian text into the IPA phonemes a Piper voice was trained on
// (the Albanian Piper voice learned espeak-ng's phonemes). Albanian is
// written as it is said; the stress mostly falls on the syllable before
// the last. Written here, MIT like the rest of orOS: espeak-ng (GPL-3.0)
// is never shipped or loaded. tests/voicekit-langs.test.js checks the
// output against words that espeak-ng phonemized
// (tests/fixtures/voicekit-sq.tsv).
//   AlbanianVoice.words(text)      → numbers and symbols spelled out
//   AlbanianVoice.word(w)          → the phonemes of one word ("bˈukə")
//   AlbanianVoice.sentences(text)  → [{ text, ph }], one per sentence
// Pure: no DOM, no network. UMD: module.exports in Node,
// window.AlbanianVoice in the browser and in workers.
// i18n-inline-ok: the Albanian words here are data (number words, short words), not text to translate.
// ============================================================
(function (root) {
  "use strict";

  var P = "ˈ", S = "ˌ";
  var V = { a: "a", e: "ɛ", "ë": "ə", i: "i", o: "ɔ", u: "u", y: "y" };
  var DI = [["dh", "ð"], ["th", "θ"], ["gj", "dʑ"], ["nj", "ɲ"], ["sh", "ʃ"], ["xh", "dʒ"], ["zh", "ʒ"], ["rr", "R"], ["ll", "ll"]];
  var ONE = { b: "b", c: "ts", "ç": "tʃ", d: "d", f: "f", g: "ɡ", h: "h", j: "j", k: "k", l: "ɫ", m: "m", n: "n", p: "p",
    q: "tɕ", r: "r", s: "s", t: "t", v: "v", w: "v", x: "dz", z: "z" };
  function isV(c) { return !!c && V[c] != null; }

  function segs(low) {
    var out = [];
    for (var i = 0; i < low.length;) {
      var c = low[i];
      if (isV(c)) { out.push({ v: true, ph: V[c], l: c }); i++; continue; }
      var hit = null;
      for (var k = 0; k < DI.length; k++) if (low.substr(i, 2) === DI[k][0]) { hit = DI[k]; break; }
      if (hit) { out.push({ ph: hit[1] }); i += 2; continue; }
      if (ONE[c]) {
        // l before j: plain l (mjeljeje)
        out.push({ ph: c === "l" && low[i + 1] === "j" ? "l" : ONE[c] }); i++; continue;
      }
      var b = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (isV(b)) out.push({ v: true, ph: V[b], l: b }); else if (ONE[b]) out.push({ ph: ONE[b] });
      i++;
    }
    // rr: r, and ər at the start of a word (rrugë ərˈuɡə)
    for (var r = 0; r < out.length; r++) if (out[r].ph === "R") out[r].ph = "r";
    if (low.slice(0, 2) === "rr") out.unshift({ v: true, ph: "ə", l: "ë", lead: true });
    // i before e after a consonant: j (qiellore tɕjɛllˈɔrɛ); i after a and before a consonant: ɪ (bajamta)
    for (var g = 1; g < out.length - 1; g++) {
      if (out[g].v && out[g].l === "i" && out[g + 1].v && out[g + 1].l === "e" && !out[g - 1].v) { out[g].ph = "j"; out[g].v = false; }
    }
    // n before k g: ŋ
    for (var q = 0; q < out.length - 1; q++) if (out[q].ph === "n" && /^[kɡ]$/.test(out[q + 1].ph)) out[q].ph = "ŋ";
    return out;
  }

  function wordCore(low) {
    var s = segs(low);
    var vix = [];
    s.forEach(function (x, i) { if (x.v) vix.push(i); });
    if (!vix.length) return P + s.map(function (x) { return x.ph; }).join("");
    var first = s[0] && s[0].lead ? 1 : 0;
    var n = vix.length;
    var st = n - first >= 2 ? n - 2 : n - 1;
    // endings said on the last syllable
    // a word that ends in a consonant is said on its last syllable, unless the ending is
    // an article or plural (-in -it -et -ën -n -t -sh -s): then the stem's
    var lastS = s[s.length - 1];
    if (n - first >= 2 && !lastS.v && !/(?:in|it|et|ën|ut|un|n|t|sh|s|ve|ra|ja|ni|ri|ja)$/.test(low)) st = n - 1;
    if (/(?:on|oj|ojn|ezh|ant|ist|az|ues|esh|im|as|ar|or)$/.test(low) && n - first >= 2) st = n - 1;
    if (st < first) st = first;
    var out = "";
    for (var i = 0; i < s.length; i++) {
      var k = vix.indexOf(i), ph = s[i].ph;
      if (k >= 0) {
        if (k === st) {
          out += P;
          if (ph === "ə") ph = "ʌ";
          // a stressed e in an open syllable is close: e (lˈepɛ, dyʃɔhˈeʃɑ)
          if (ph === "ɛ") { var a = s[i + 1], b2 = s[i + 2]; if (a && !a.v && (!b2 || b2.v)) ph = "e"; }
        } else if (k > first && k % 2 === first % 2 && st - k >= 2) out += S;
        else if (k === first && st - k >= 2) out += S;
        // a final unstressed a: ɑ
        if (ph === "a" && i === s.length - 1 && k !== st) ph = "ɑ";
      }
      out += ph;
    }
    return out;
  }

  function word(w) {
    var low = String(w || "").toLowerCase().normalize("NFC").replace(/['’]/g, "");
    if (!/[a-zëç]/.test(low)) return "";
    return wordCore(low);
  }

  // ---------- numbers ----------
  var ONES = ["zero", "një", "dy", "tre", "katër", "pesë", "gjashtë", "shtatë", "tetë", "nëntë", "dhjetë"];
  var TENS = ["", "dhjetë", "njëzet", "tridhjetë", "dyzet", "pesëdhjetë", "gjashtëdhjetë", "shtatëdhjetë", "tetëdhjetë", "nëntëdhjetë"];
  function num(n) {
    if (n <= 10) return ONES[n];
    if (n < 20) return ONES[n - 10] + "mbëdhjetë";
    if (n < 100) { var o = n % 10; return TENS[Math.floor(n / 10)] + (o ? " e " + ONES[o] : ""); }
    if (n < 1000) { var h = Math.floor(n / 100), r = n % 100; return (h === 1 ? "njëqind" : ONES[h] + "qind") + (r ? " e " + num(r) : ""); }
    if (n < 1e6) { var th = Math.floor(n / 1000), r2 = n % 1000; return (th === 1 ? "një mijë" : num(th) + " mijë") + (r2 ? " e " + num(r2) : ""); }
    if (n < 1e9) { var mi = Math.floor(n / 1e6), r3 = n % 1e6; return num(mi) + " milion" + (r3 ? " e " + num(r3) : ""); }
    return String(n).split("").map(function (d) { return ONES[+d]; }).join(" ");
  }
  function number(s) {
    if (typeof s === "number") return num(Math.floor(Math.abs(s)));
    var t = String(s).replace(/[\s.](?=\d{3}(\D|$))/g, "");
    var m = t.split(",");
    var out = num(parseInt(m[0], 10) || 0);
    if (m[1]) out += " presje " + m[1].split("").map(function (d) { return ONES[+d]; }).join(" ");
    return out;
  }
  var SHORT = [[/\bp\.sh\./g, "për shembull"], [/\betj\./g, "etj"], [/\bnr\.\s?(?=\d)/g, "numri "], [/\bz\./g, "zoti"], [/\bznj\./g, "zonja"]];
  var SYM = { "€": " euro", "$": " dollarë", "%": " përqind", "&": " dhe ", "+": " plus ", "=": " baraz ", "°": " gradë" };

  function words(text) {
    var t = String(text || "").normalize("NFC");
    SHORT.forEach(function (r) { t = t.replace(r[0], r[1]); });
    t = t.replace(/\b(\d{1,2}):(\d{2})\b/g, function (m, h, mi) { return num(+h) + " e " + num(+mi); });
    t = t.replace(/[€$%&+=°]/g, function (c) { return SYM[c]; });
    t = t.replace(/\d+(?:[.,]\d+)*/g, function (m) { return " " + number(m) + " "; });
    return t.replace(/[ \t]+/g, " ").trim();
  }

  var LIGHT = {};
  "dhe në me nga e të i u që për së do po".split(" ").forEach(function (w) { LIGHT[w] = 1; });

  var LETTERS = /[A-Za-zËÇëç'’]+/g;
  // Letters of other languages (a name like Zürich, Kraków, Brontë) are
  // read as their plain letter: the voice has no sound for their marks.
  var OWN = "abcdefghijklmnopqrstuvwxyzçë", FOLD = { "ß": "ss", "ł": "l", "ø": "o", "æ": "ae", "œ": "oe", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };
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
      if (!/[A-Za-zËÇëç]/.test(s)) return;
      var ph = s.replace(LETTERS, function (w) {
        var low = w.toLowerCase(), p = word(w);
        if (LIGHT[low]) p = p.replace(/[ˈˌ]/g, "").replace(/ʌ/g, "ə");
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
  else root.AlbanianVoice = api;
})(typeof self !== "undefined" ? self : this);
