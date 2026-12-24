// ============================================================
// orOS voices — Czech text to phonemes (voicekit/czech.js, v1.0.0)
// Turns Czech text into the IPA phonemes a Piper voice was trained on
// (the Czech Piper voices learned espeak-ng's phonemes). Czech is written
// as it is said: the stress is on the first syllable, an accent makes a
// vowel long, ě di ti ni soften the consonant before. Written here, MIT
// like the rest of orOS: espeak-ng (GPL-3.0) is never shipped or loaded.
// tests/voicekit-langs.test.js checks the output against words that
// espeak-ng phonemized (tests/fixtures/voicekit-cs.tsv).
//   CzechVoice.words(text)      → numbers and symbols spelled out
//   CzechVoice.word(w)          → the phonemes of one word ("dˈobriː")
//   CzechVoice.sentences(text)  → [{ text, ph }], one per sentence
// Pure: no DOM, no network. UMD: module.exports in Node,
// window.CzechVoice in the browser and in workers.
// i18n-inline-ok: the Czech words here are data (number words, short words), not text to translate.
// ============================================================
(function (root) {
  "use strict";

  var P = "ˈ", S = "ˌ";
  var V = { a: "a", "á": "aː", e: "e", "é": "eː", "ě": "e", i: "i", "í": "iː", o: "o", "ó": "oː", u: "u", "ú": "uː",
    "ů": "uː", y: "i", "ý": "iː" };
  var C = { b: "b", c: "ts", "č": "tʃ", d: "d", "ď": "ɟ", f: "f", g: "ɡ", h: "h", j: "j", k: "k", l: "l", m: "m", n: "n",
    "ň": "ɲ", p: "p", q: "k", r: "r", "ř": "r̝", s: "s", "š": "ʃ", t: "t", "ť": "c", v: "v", w: "v", x: "ks", z: "z", "ž": "ʒ" };
  var DEVOICE = { b: "p", d: "t", "ɟ": "c", "ɡ": "k", v: "f", z: "s", "ʒ": "ʃ", h: "x", "r̝": "r̝̊" };
  var SOFT = { d: "ɟ", t: "c", n: "ɲ" };

  function segs(low) {
    var out = [];
    for (var i = 0; i < low.length; i++) {
      var c = low[i], nx = low[i + 1];
      if (c === "c" && nx === "h") { out.push({ ph: "x" }); i++; continue; }
      if ((c === "o" && nx === "u") || (c === "a" && nx === "u") || (c === "e" && nx === "u")) {
        out.push({ v: true, ph: c + "ʊ" }); i++; continue;
      }
      if (V[c] != null) {
        var prev = out[out.length - 1];
        // ě, and i í after d t n, soften the consonant: ɟe ce ɲe; after b p v f: je; after m: ɲe
        if (c === "ě" && prev && !prev.v) {
          if (SOFT[prev.ph]) prev.ph = SOFT[prev.ph];
          else if (prev.ph === "m") out.push({ ph: "ɲ" });
          else if (/^[bpvf]$/.test(prev.ph)) out.push({ ph: "j" });
        }
        if ((c === "i" || c === "í") && prev && SOFT[prev.ph]) prev.ph = SOFT[prev.ph];
        out.push({ v: true, ph: V[c] });
        continue;
      }
      if (C[c]) { out.push({ ph: C[c] }); continue; }
      var b = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (V[b] != null) out.push({ v: true, ph: V[b] }); else if (C[b]) out.push({ ph: C[b] });
    }
    // r and l between consonants (or after one at the end) carry the syllable: r̩ l̩
    for (var k = 0; k < out.length; k++) {
      var x = out[k];
      if ((x.ph === "r" || x.ph === "l") && k > 0 && !out[k - 1].v && (k === out.length - 1 || !out[k + 1].v)) {
        x.ph += "̩"; x.v = true; x.syl = true;
      }
      if (x.ph === "n" && out[k + 1] && (out[k + 1].ph === "k" || out[k + 1].ph === "ɡ")) x.ph = "ŋ";
    }
    // a voiced consonant before a voiceless one is said voiceless (všechno fʃˈexno, lidstvo lˈitstvo),
    // ř after a voiceless one too (tři tr̝̊ˈi); ej before a consonant is one sound (nejsou nˈeɪsoʊ)
    var VOICELESS = /^(?:p|t|c|k|f|s|ʃ|x|ts|tʃ)$/;
    for (var q = out.length - 2; q >= 0; q--) {
      var y = out[q], z = out[q + 1];
      if (!y.v && DEVOICE[y.ph] && y.ph !== "h" && y.ph !== "r̝" && VOICELESS.test(z.ph)) y.ph = DEVOICE[y.ph];
      if (z.ph === "r̝" && VOICELESS.test(y.ph)) z.ph = "r̝̊";
      if (y.v && y.ph === "e" && z.ph === "j" && (!out[q + 2] || !out[q + 2].v)) { y.ph = "eɪ"; out.splice(q + 1, 1); }
    }
    // a voiced consonant at the end of a word is said voiceless
    for (var e = out.length - 1; e >= 0 && !out[e].v; e--) if (DEVOICE[out[e].ph] && out[e].ph !== "v" && out[e].ph !== "r̝") out[e].ph = DEVOICE[out[e].ph];   // (not v, ř: espeak keeps them)
    return out;
  }

  function wordCore(low) {
    var s = segs(low);
    var count = s.filter(function (x) { return x.v; }).length;
    var seen = 0, out = "";
    for (var i = 0; i < s.length; i++) {
      var x = s[i];
      if (x.v) {
        var idx = seen++;
        if (idx === 0) out += x.syl ? "" : P;
        else if (idx % 2 === 0 && count >= 4 && idx < count - 1) out += S;
        if (idx === 0 && x.syl) out += "ˈ";
      }
      out += x.ph;
    }
    if (!count) out = P + out;
    return out;
  }

  function word(w) {
    var low = String(w || "").toLowerCase().normalize("NFC");
    if (!/[a-záčďéěíňóřšťúůýž]/.test(low)) return "";
    return wordCore(low);
  }

  // ---------- numbers ----------
  var ONES = ["nula", "jedna", "dva", "tři", "čtyři", "pět", "šest", "sedm", "osm", "devět", "deset", "jedenáct",
    "dvanáct", "třináct", "čtrnáct", "patnáct", "šestnáct", "sedmnáct", "osmnáct", "devatenáct"];
  var TENS = ["", "", "dvacet", "třicet", "čtyřicet", "padesát", "šedesát", "sedmdesát", "osmdesát", "devadesát"];
  var HUN = ["", "sto", "dvě stě", "tři sta", "čtyři sta", "pět set", "šest set", "sedm set", "osm set", "devět set"];
  function num(n) {
    if (n < 20) return ONES[n];
    if (n < 100) { var o = n % 10; return TENS[Math.floor(n / 10)] + (o ? " " + ONES[o] : ""); }
    if (n < 1000) { var r = n % 100; return HUN[Math.floor(n / 100)] + (r ? " " + num(r) : ""); }
    if (n < 1e6) {
      var th = Math.floor(n / 1000), r2 = n % 1000;
      var w = th === 1 ? "tisíc" : th < 5 ? (th === 2 ? "dva" : num(th)) + " tisíce" : num(th) + " tisíc";
      return w + (r2 ? " " + num(r2) : "");
    }
    if (n < 1e9) { var mi = Math.floor(n / 1e6), r3 = n % 1e6; return (mi === 1 ? "milion" : num(mi) + (mi < 5 ? " miliony" : " milionů")) + (r3 ? " " + num(r3) : ""); }
    return String(n).split("").map(function (d) { return ONES[+d]; }).join(" ");
  }
  function number(s) {
    if (typeof s === "number") return num(Math.floor(Math.abs(s)));
    var t = String(s).replace(/[\s.](?=\d{3}(\D|$))/g, "");
    var m = t.split(",");
    var out = num(parseInt(m[0], 10) || 0);
    if (m[1]) out += " celá " + m[1].split("").map(function (d) { return ONES[+d]; }).join(" ");
    return out;
  }
  var SHORT = [[/\bnapř\./g, "například"], [/\batd\./g, "a tak dále"], [/\btzn\./g, "to znamená"], [/\btj\./g, "to jest"],
    [/\bč\.\s?(?=\d)/g, "číslo "], [/\bstr\.\s?(?=\d)/g, "strana "], [/\bKč\b/g, "korun"]];
  var SYM = { "€": " eur", "$": " dolarů", "%": " procent", "&": " a ", "+": " plus ", "=": " rovná se ", "°": " stupňů" };

  function words(text) {
    var t = String(text || "").normalize("NFC");
    SHORT.forEach(function (r) { t = t.replace(r[0], r[1]); });
    t = t.replace(/\b(\d{1,2}):(\d{2})\b/g, function (m, h, mi) { return num(+h) + " hodin" + (+mi ? " " + num(+mi) : ""); });
    t = t.replace(/[€$%&+=°]/g, function (c) { return SYM[c]; });
    t = t.replace(/\d+(?:[.,]\d+)*/g, function (m) { return " " + number(m) + " "; });
    return t.replace(/[ \t]+/g, " ").trim();
  }

  // one-letter prepositions lean on the next word; short words lose their stress
  var LEAN = { v: "v", s: "s", k: "k", z: "z", u: "u", o: "o", a: "a", i: "i" };
  var LIGHT = {};
  "se si a i je to na do od po za ve ze ke ku že by jsem jsi jsme jste jsou bych".split(" ").forEach(function (w) { LIGHT[w] = 1; });

  var LETTERS = /[A-Za-zÁČĎÉĚÍŇÓŘŠŤÚŮÝŽáčďéěíňóřšťúůýž]+/g;
  // Letters of other languages (a name like Zürich, Kraków, Brontë) are
  // read as their plain letter: the voice has no sound for their marks.
  var OWN = "abcdefghijklmnopqrstuvwxyzáčďéěíňóřšťúůýž", FOLD = { "ß": "ss", "ł": "l", "ø": "o", "æ": "ae", "œ": "oe", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };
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
      if (!/[A-Za-zÁČĎÉĚÍŇÓŘŠŤÚŮÝŽáčďéěíňóřšťúůýž]/.test(s)) return;
      var ph = s.replace(LETTERS, function (w) {
        var low = w.toLowerCase();
        if (LEAN[low] && low.length === 1 && "vszk".indexOf(low) >= 0) return LEAN[low];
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
        .trim();
      out.push({ text: s, ph: ph });
    });
    return out;
  }

  var api = { word: word, words: words, sentences: sentences, number: number };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CzechVoice = api;
})(typeof self !== "undefined" ? self : this);
