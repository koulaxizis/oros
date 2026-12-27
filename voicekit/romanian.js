// ============================================================
// orOS voices — Romanian text to phonemes (voicekit/romanian.js, v1.0.0)
// Turns Romanian text into the IPA phonemes a Piper voice was trained on
// (the Romanian Piper voices learned espeak-ng's phonemes). Written here
// from Romanian spelling rules, MIT like the rest of orOS: espeak-ng
// (GPL-3.0) is never shipped or loaded. tests/voicekit-langs.test.js
// checks the output against words that espeak-ng phonemized
// (tests/fixtures/voicekit-ro.tsv). The stress follows the usual pattern:
// the last syllable after a consonant, the one before it after a vowel.
//   RomanianVoice.words(text)      → numbers and symbols spelled out
//   RomanianVoice.word(w)          → the phonemes of one word ("bˈunə")
//   RomanianVoice.sentences(text)  → [{ text, ph }], one per sentence
// Pure: no DOM, no network. UMD: module.exports in Node,
// window.RomanianVoice in the browser and in workers.
// i18n-inline-ok: the Romanian words here are data (number words, short words), not text to translate.
// ============================================================
(function (root) {
  "use strict";

  var P = "ˈ", S = "ˌ";
  var V = { a: "a", "ă": "ə", "â": "ɨ", "î": "ɨ", e: "e", i: "i", o: "o", u: "u", y: "i" };
  function isV(c) { return !!c && V[c] != null; }
  function front(c) { return c === "e" || c === "i"; }

  function segs(low) {
    low = low.replace(/ş/g, "ș").replace(/ţ/g, "ț");
    var out = [], n = low.length;
    for (var i = 0; i < n; i++) {
      var c = low[i], nx = low[i + 1];
      if (isV(c)) { out.push({ v: true, ph: V[c], l: c }); continue; }
      if (c === "c" || c === "g") {
        var hard = c === "c" ? "k" : "ɡ", soft = c === "c" ? "tʃ" : "dʒ";
        if (nx === "h" && front(low[i + 2])) {
          // chi ghi + vowel: kj ɡj (chiar kjˈar); chi at the end: kʲ (ochi)
          if (low[i + 2] === "i" && i + 3 === n) { out.push({ ph: hard + "ʲ" }); i += 2; continue; }
          out.push({ ph: hard }); i++; continue;
        }
        if (front(nx)) {
          // ci gi + another vowel: the i only softens (picioare); ci at the end: tʃʲ
          if (nx === "i" && isV(low[i + 2]) && low[i + 2] !== "i") { out.push({ ph: soft }); i++; continue; }
          if (nx === "i" && i + 2 === n) { out.push({ ph: soft + "ʲ" }); i++; continue; }
          out.push({ ph: soft }); continue;
        }
        out.push({ ph: hard }); continue;
      }
      if (c === "ș") { out.push({ ph: "ʃ" }); continue; }
      if (c === "ț") { out.push({ ph: "ts" }); continue; }
      if (c === "j") { out.push({ ph: "ʒ" }); continue; }
      if (c === "h") { out.push({ ph: "h" }); continue; }
      if (c === "x") { out.push({ ph: "ks" }); continue; }
      if (c === "q") { out.push({ ph: "k" }); continue; }
      if (c === "w") { out.push({ ph: "v" }); continue; }
      if (c === "r") { out.push({ ph: i > 0 && isV(low[i - 1]) && isV(nx) ? "ɾ" : "r" }); continue; }
      if (/[bdfklmnpstvz]/.test(c)) { out.push({ ph: c }); continue; }
      var b = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (isV(b)) out.push({ v: true, ph: V[b], l: b }); else if (/[a-z]/.test(b)) out.push({ ph: b });
    }
    // a final i after a consonant is only a softening: ʲ (ești jˈeʃtʲ, mari)
    var last = out[out.length - 1], before = out[out.length - 2];
    if (last && last.v && last.l === "i" && before && !before.v && out.length > 2) { out.pop(); before.ph += "ʲ"; }
    return out;
  }

  // vowels into syllables: oa ea ia ie io iu ua uă are one (the second leads); ai au ei eu oi ou ui (the first leads)
  var RISING = { oa: 1, ea: 1, ia: 1, ie: 1, io: 1, iu: 1, ua: 1, "uă": 1, eo: 1 };
  var FALLING = { ai: 1, au: 1, ei: 1, eu: 1, oi: 1, ou: 1, ui: 1, "ăi": 1, "ău": 1, "âi": 1, "âu": 1, "îi": 1, ii: 1, iu_: 1 };
  function syllables(s) {
    var g = [];
    for (var i = 0; i < s.length; i++) {
      if (!s[i].v) continue;
      var prev = g[g.length - 1];
      if (prev && prev.end === i - 1 && prev.ix.length === 1) {
        var pair = s[prev.ix[0]].l + s[i].l;
        // -ie at the end is two syllables (mˈie), -iu one that falls (ʃtˈiʊ)
        var atEnd = i === s.length - 1;
        if (atEnd && pair === "ie" && prev.ix[0] > 0 && !s[prev.ix[0] - 1].v) { g.push({ ix: [i], head: i, end: i }); continue; }
        if (atEnd && pair === "iu") { prev.ix.push(i); prev.kind = "f"; prev.end = i; continue; }
        if (RISING[pair]) { prev.ix.push(i); prev.head = i; prev.kind = "r"; prev.end = i; continue; }
        if (FALLING[pair] && !isV2(s, i + 1)) { prev.ix.push(i); prev.kind = "f"; prev.end = i; continue; }
      }
      g.push({ ix: [i], head: i, end: i });
    }
    return g;
  }
  function isV2(s, i) { return !!(s[i] && s[i].v); }

  function wordCore(low) {
    var s = segs(low), g = syllables(s);
    if (!g.length) return P + s.map(function (x) { return x.ph; }).join("");
    var last = s[s.length - 1];
    var st = g.length - 1;
    if (g.length >= 2) {
      var endsVowel = last.v;
      // a final -ea is stressed (vedea), as are -ie -iu after the stem in verbs (știu)
      if (endsVowel) st = g.length - 2;
      // -ă -e -a -i -u: the one before the last; -ul -le -lor endings (articles) keep the stem's stress
      if (!endsVowel && /(?:ul|ului|lor|ilor|elor)$/.test(low)) st = g.length - (/ului$/.test(low) ? 3 : 2);
      if (st < 0) st = 0;
    }
    // glides
    g.forEach(function (sy) {
      if (sy.ix.length < 2) return;
      var a = s[sy.ix[0]], b = s[sy.ix[1]];
      if (sy.kind === "r") {
        if (a.l === "o") a.ph = "ɔ";
        else if (a.l === "i") a.ph = "j";
        else if (a.l === "u") a.ph = "w";
        // ea io: the e and o stay full (pleacă plˈeakə)
      } else {
        if (b.l === "i") b.ph = sy.ix[1] === s.length - 1 && a.l === "o" ? "j" : "ɪ";   // doi dˈoj
        if (b.l === "u") b.ph = "ʊ";
      }
    });
    // ea eu at the start of a word: j (ea jˈa, eu jˈeʊ)
    if (s[0] && s[0].v && s[0].l === "e" && g[0].ix.length === 2) {
      if (s[1].l === "a") { s[0].ph = "j"; } else { s.unshift({ ph: "j" }); }
    }
    var out = "", headAt = {};
    g.forEach(function (sy, k) { headAt[sy.ix[0]] = k; });
    for (var i = 0; i < s.length; i++) {
      var k = headAt[i];
      if (k != null) {
        if (k === st) out += P;
        else if (k % 2 === 0 && st - k >= 2) out += S;
        // a rising pair: the mark comes before the full vowel (kjˈar, plˈeakə)
        if (g[k].kind === "r" && k === st && (s[i].ph === "j" || s[i].ph === "w")) { out = out.slice(0, -1) + s[i].ph + P; continue; }
      }
      out += s[i].ph;
    }
    return out;
  }

  function word(w) {
    var low = String(w || "").toLowerCase().normalize("NFC").replace(/['’-]/g, "");
    if (!/[a-zăâîșțşţ]/.test(low)) return "";
    if (LEX[low]) return LEX[low];
    return wordCore(low);
  }
  var LEX = { ea: "jˈa", eu: "jˈeʊ", el: "jˈel", ei: "jˈeɪ", era: "jeɾˈa", este: "jˈeste", e: "ˈe", "ești": "jˈeʃtʲ",
    ele: "jˈele", lui: "lˈuɪ", mea: "mˈea", ta: "tˈa", sa: "sˈa" };

  // ---------- numbers ----------
  var ONES = ["zero", "unu", "doi", "trei", "patru", "cinci", "șase", "șapte", "opt", "nouă", "zece", "unsprezece",
    "doisprezece", "treisprezece", "paisprezece", "cincisprezece", "șaisprezece", "șaptesprezece", "optsprezece",
    "nouăsprezece"];
  var TENS = ["", "", "douăzeci", "treizeci", "patruzeci", "cincizeci", "șaizeci", "șaptezeci", "optzeci", "nouăzeci"];
  function num(n) {
    if (n < 20) return ONES[n];
    if (n < 100) { var o = n % 10; return TENS[Math.floor(n / 10)] + (o ? " și " + ONES[o] : ""); }
    if (n < 1000) { var h = Math.floor(n / 100), r = n % 100; return (h === 1 ? "o sută" : (h === 2 ? "două" : ONES[h]) + " sute") + (r ? " " + num(r) : ""); }
    if (n < 1e6) { var th = Math.floor(n / 1000), r2 = n % 1000; return (th === 1 ? "o mie" : (th === 2 ? "două" : num(th)) + (th >= 20 ? " de" : "") + " mii") + (r2 ? " " + num(r2) : ""); }
    if (n < 1e9) { var mi = Math.floor(n / 1e6), r3 = n % 1e6; return (mi === 1 ? "un milion" : num(mi) + " milioane") + (r3 ? " " + num(r3) : ""); }
    return String(n).split("").map(function (d) { return ONES[+d]; }).join(" ");
  }
  function number(s) {
    if (typeof s === "number") return num(Math.floor(Math.abs(s)));
    var t = String(s).replace(/[\s.](?=\d{3}(\D|$))/g, "");
    var m = t.split(",");
    var out = num(parseInt(m[0], 10) || 0);
    if (m[1]) out += " virgulă " + m[1].split("").map(function (d) { return ONES[+d]; }).join(" ");
    return out;
  }
  var SHORT = [[/\bdl\./gi, "domnul"], [/\bdna\./gi, "doamna"], [/\betc\./g, "etcetera"], [/\bnr\.\s?(?=\d)/g, "numărul "],
    [/\bpag\./g, "pagina"], [/\bex\./g, "exemplu"]];
  var SYM = { "€": " euro", "$": " dolari", "%": " la sută", "&": " și ", "+": " plus ", "=": " egal ", "°": " grade" };

  function words(text) {
    var t = String(text || "").normalize("NFC");
    SHORT.forEach(function (r) { t = t.replace(r[0], r[1]); });
    t = t.replace(/\b(\d{1,2}):(\d{2})\b/g, function (m, h, mi) { return num(+h) + " și " + num(+mi); });
    t = t.replace(/[€$%&+=°]/g, function (c) { return SYM[c]; });
    t = t.replace(/\d+(?:[.,]\d+)*/g, function (m) { return " " + number(m) + " "; });
    return t.replace(/[ \t]+/g, " ").trim();
  }

  var LIGHT = {};
  "și de la în pe cu din să se nu a o un ce că mai ca am ai".split(" ").forEach(function (w) { LIGHT[w] = 1; });

  var LETTERS = /[A-Za-zĂÂÎȘȚŞŢăâîșțşţ'’-]+/g;
  // Letters of other languages (a name like Zürich, Kraków, Brontë) are
  // read as their plain letter: the voice has no sound for their marks.
  var OWN = "abcdefghijklmnopqrstuvwxyzăâîșşțţ", FOLD = { "ß": "ss", "ł": "l", "ø": "o", "æ": "ae", "œ": "oe", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };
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
      if (!/[A-Za-zĂÂÎȘȚăâîșț]/.test(s)) return;
      var ph = s.replace(LETTERS, function (w) {
        var low = w.toLowerCase(), p = word(w);
        if (LIGHT[low]) p = p.replace(/[ˈˌ]/g, "");
        return p;
      })
        .replace(/[«»"“”„()\[\]]/g, "")
        .replace(/[;:–—]/g, ",")
        .replace(/…/g, ".")
        .replace(/[^\p{L}\p{M}ˈˌːʲ ,.!?]/gu, " ")
        .replace(/\s+/g, " ")
        .replace(/\s+([,.!?])/g, "$1")
        .trim();
      out.push({ text: s, ph: ph });
    });
    return out;
  }

  var api = { word: word, words: words, sentences: sentences, number: number };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RomanianVoice = api;
})(typeof self !== "undefined" ? self : this);
