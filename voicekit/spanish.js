// ============================================================
// orOS voices — Spanish text to phonemes (voicekit/spanish.js, v1.0.0)
// Turns Spanish (Castilian) text into the IPA phonemes a Piper voice was
// trained on (the Spanish Piper voices learned espeak-ng's phonemes).
// Written here from Spanish spelling rules, MIT like the rest of orOS:
// espeak-ng itself (GPL-3.0) is never shipped or loaded.
// tests/voicekit-langs.test.js checks the output against words that
// espeak-ng phonemized (tests/fixtures/voicekit-es.tsv).
//   SpanishVoice.words(text)      → numbers and symbols spelled out
//   SpanishVoice.word(w)          → the phonemes of one word ("kˈasa")
//   SpanishVoice.sentences(text)  → [{ text, ph }], one per sentence;
//                                   b d g soften between sounds across
//                                   words, short words lose their stress
// Pure: no DOM, no network. UMD: module.exports in Node,
// window.SpanishVoice in the browser and in workers.
// i18n-inline-ok: the Spanish words here are data (number words, short words), not text to translate.
// ============================================================
(function (root) {
  "use strict";

  var P = "ˈ", S = "ˌ";
  var STRONG = "aeoáéó", WEAK = "iuü", ACC = { "á": "a", "é": "e", "í": "i", "ó": "o", "ú": "u" };

  // ---------- one word ----------
  // letters → [{ ph, v (vowel), w (weak), acc }]
  function segs(low) {
    var out = [], n = low.length;
    function at(k) { return k < n ? low[k] : ""; }
    for (var i = 0; i < n; i++) {
      var c = low[i], nx = at(i + 1), prev = out.length ? out[out.length - 1] : null;
      if ("aeiouáéíóúü".indexOf(c) >= 0) {
        var acc = !!ACC[c], base = ACC[c] || (c === "ü" ? "u" : c);
        out.push({ ph: base, v: true, w: WEAK.indexOf(c) >= 0 && !acc, acc: acc });
        continue;
      }
      if (c === "y") {
        // y is a vowel at the end of a word and alone
        if (!nx || "aeiouáéíóú".indexOf(nx) < 0) { out.push({ ph: "i", v: true, w: true, acc: false, y: true }); continue; }
        out.push({ ph: "ʝ" }); continue;
      }
      if (c === "h") continue;
      if (c === "c") {
        if (nx === "h") { out.push({ ph: "tʃ" }); i++; continue; }
        if ("eiéí".indexOf(nx) >= 0) { out.push({ ph: "θ" }); continue; }
        out.push({ ph: "k" }); continue;
      }
      if (c === "q") { if (nx === "u") i++; out.push({ ph: "k" }); continue; }
      if (c === "g") {
        if ("eiéí".indexOf(nx) >= 0) { out.push({ ph: "x" }); continue; }
        if (nx === "u" && "eiéí".indexOf(at(i + 2)) >= 0) { out.push({ ph: "ɡ" }); i++; continue; }
        out.push({ ph: "ɡ" }); continue;
      }
      if (c === "j") { out.push({ ph: "x" }); continue; }
      if (c === "l" && nx === "l") { out.push({ ph: "ʎ" }); i++; continue; }
      if (c === "r") {
        if (nx === "r") { out.push({ ph: "r" }); i++; continue; }
        var strong = i === 0 || (prev && /^[nls]$/.test(prev.ph));
        out.push({ ph: strong ? "r" : "ɾ" }); continue;
      }
      if (c === "z") { out.push({ ph: "θ" }); continue; }
      if (c === "ñ") { out.push({ ph: "ɲ" }); continue; }
      if (c === "v") { out.push({ ph: "b" }); continue; }
      if (c === "w") { out.push({ ph: "w", glide: true }); continue; }
      if (c === "x") { if (i === 0) out.push({ ph: "s" }); else { out.push({ ph: "k" }); out.push({ ph: "s" }); } continue; }
      // n before g and the j sound: ŋ (tˈɛŋɡo, iŋxˈenjo)
      if (c === "n" && (nx === "g" || nx === "j")) { out.push({ ph: "ŋ" }); continue; }
      // and before f, b, v: m (imfˈanta, kombjˈene)
      if (c === "n" && /[fbv]/.test(nx)) { out.push({ ph: "m" }); continue; }
      if ("bdfklmnpst".indexOf(c) >= 0) { out.push({ ph: c === "b" ? "b" : c === "d" ? "d" : c }); continue; }
      if (c === "k") { out.push({ ph: "k" }); continue; }
      // any other letter (à, ç, ...) said as its base letter
      var b = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (b !== c && b) { i--; low = low.slice(0, i + 1) + b + low.slice(i + 2); n = low.length; }
    }
    return out;
  }

  // vowels → syllable nuclei: a weak vowel next to another vowel is a glide
  function nuclei(s) {
    var groups = [], cur = null;
    for (var i = 0; i < s.length; i++) {
      if (!s[i].v) { cur = null; continue; }
      if (cur) {
        var last = s[cur[cur.length - 1]];
        // two strong vowels, or an accented weak one, start a new syllable;
        // so does a weak vowel after l or r in the first syllable (luˈeɣo, kɾiˈaðo)
        var liquid = groups.length === 1 && cur[0] > 0 && /^[lɾr]$/.test(s[cur[0] - 1].ph) && last.w && cur.length === 1;
        if ((last.w || s[i].w) && !liquid) { cur.push(i); continue; }
      }
      cur = [i];
      groups.push(cur);
    }
    return groups;
  }

  function stressOf(s, groups) {
    for (var g = 0; g < groups.length; g++) {
      for (var k = 0; k < groups[g].length; k++) if (s[groups[g][k]].acc) return g;
    }
    if (groups.length < 2) return 0;
    var last = s[s.length - 1];
    var lastPh = last.v && !last.y ? "v" : last.ph;
    // a word ending in a vowel, n or s: the one before the last
    return lastPh === "v" || lastPh === "n" || lastPh === "s" ? groups.length - 2 : groups.length - 1;
  }

  // the main vowel of a nucleus (the strong one, else the second of two weak, else the accented)
  function head(s, g) {
    if (g.length === 1) return g[0];
    for (var k = 0; k < g.length; k++) if (s[g[k]].acc) return g[k];
    for (var j = 0; j < g.length; j++) if (!s[g[j]].w) return g[j];
    return g[g.length - 1];
  }

  function wordCore(low) {
    var s = segs(low);
    var groups = nuclei(s);
    if (!groups.length) return s.map(function (x) { return x.ph; }).join("");
    var st = stressOf(s, groups);
    var marks = {};
    groups.forEach(function (g, gi) {
      var h = head(s, g);
      g.forEach(function (ix) {
        if (ix === h) return;
        // glides: before the head j w, after it ɪ ʊ
        // (after a written accent the i stays a full i: aβˈeis)
        if (ix > h && s[h].acc) return;
        s[ix].ph = ix < h ? (s[ix].ph === "i" ? "j" : "w") : (s[ix].ph === "i" ? "ɪ" : "ʊ");
      });
      if (gi === st) marks[g[0]] = P;
      // a light stress on the first syllable, and every second one after it, two or more before the main one
      else if (gi % 2 === 0 && st - gi >= 2) marks[g[0]] = S;
    });
    // a stressed e (without a written accent) before n and a consonant is open (ˈɛnte, tˈɛŋɡo)
    var sg = groups[st], sh = head(s, sg);
    if (s[sh].ph === "e" && !s[sh].acc && low !== "mente") {
      var n1 = s[sh + 1], n2 = s[sh + 2];
      if (n1 && /^[nŋ]$/.test(n1.ph) && n2 && !n2.v) s[sh].ph = "ɛ";
    }
    // muy: the u leads
    if (low === "muy") return "mˈuj";
    // the stress mark goes before the syllable's vowels (a glide keeps its place: bwˈenos)
    var out = "";
    for (var i = 0; i < s.length; i++) {
      var m = marks[i];
      if (m) {
        var g = groups.filter(function (x) { return x[0] === i; })[0], h2 = head(s, g);
        for (var k = i; k < h2; k++) out += s[k].ph;
        out += m;
        i = h2;
      }
      out += s[i].ph;
    }
    return out;
  }

  // -mente: both parts keep their stress (finˈalmˈente)
  function word(w) {
    var low = String(w || "").toLowerCase().normalize("NFC");
    if (!/[a-zñáéíóúü]/.test(low)) return "";
    if (LEX[low]) return LEX[low];
    var m = /^(.{3,})mente$/.exec(low);
    if (m) return soften(wordCore(m[1]) + wordCore("mente"));
    return soften(wordCore(low));
  }

  // b d g soften to β ð ɣ after a vowel or a consonant other than a nasal (and l for d)
  function soften(ph, afterSound) {
    var out = "", prev = afterSound || "";
    var chars = Array.from(ph);
    for (var i = 0; i < chars.length; i++) {
      var c = chars[i];
      if (c === "b" || c === "d" || c === "ɡ") {
        var p = prev, nxt = chars[i + 1];
        // hard at the start, after a nasal, and a d at the end of a word or before a consonant
        var hard = !p || p === " " || /[mnŋ]/.test(p) ||
          (c === "d" && (!nxt || nxt === " " || /[bdɡkptmnlfsθx]/.test(nxt)));
        if (!hard) c = { b: "β", d: "ð", "ɡ": "ɣ" }[c];
      }
      out += c;
      if (c !== P && c !== S) prev = c;
    }
    return out;
  }

  // words said their own way
  var LEX = { y: "ˈi", o: "ˈo", u: "ˈu" };

  // ---------- numbers ----------
  var ONES = ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce",
    "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve", "veinte", "veintiuno", "veintidós",
    "veintitrés", "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve"];
  var TENS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
  var HUND = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos",
    "ochocientos", "novecientos"];
  function num(n) {
    if (n < 30) return ONES[n];
    if (n < 100) { var o = n % 10; return TENS[Math.floor(n / 10)] + (o ? " y " + ONES[o] : ""); }
    if (n === 100) return "cien";
    if (n < 1000) { var r = n % 100; return HUND[Math.floor(n / 100)] + (r ? " " + num(r) : ""); }
    if (n < 1e6) { var th = Math.floor(n / 1000), r2 = n % 1000; return (th === 1 ? "mil" : num(th).replace(/uno$/, "un") + " mil") + (r2 ? " " + num(r2) : ""); }
    if (n < 1e9) { var mi = Math.floor(n / 1e6), r3 = n % 1e6; return (mi === 1 ? "un millón" : num(mi).replace(/uno$/, "un") + " millones") + (r3 ? " " + num(r3) : ""); }
    return String(n).split("").map(function (d) { return ONES[+d]; }).join(" ");
  }
  function number(s) {
    if (typeof s === "number") return num(Math.floor(Math.abs(s)));
    var t = String(s).replace(/\.(?=\d{3}(\D|$))/g, "");
    var m = t.split(",");
    var out = num(parseInt(m[0], 10) || 0);
    if (m[1]) out += " coma " + m[1].split("").map(function (d) { return ONES[+d]; }).join(" ");
    return out;
  }

  var SHORT = [[/\bp\.\s?ej\./gi, "por ejemplo"], [/\betc\./g, "etcétera"], [/\bSr\./g, "señor"], [/\bSra\./g, "señora"],
    [/\bDr\./g, "doctor"], [/\bpág\./g, "página"], [/\bnº/gi, "número"]];
  var SYM = { "€": " euros", "$": " dólares", "%": " por ciento", "&": " y ", "+": " más ", "=": " igual a ", "°": " grados" };

  function words(text) {
    var t = String(text || "").normalize("NFC");
    SHORT.forEach(function (r) { t = t.replace(r[0], r[1]); });
    t = t.replace(/\b(\d{1,2}):(\d{2})\b/g, function (m, h, mi) { return num(+h) + (+mi ? " y " + num(+mi) : ""); });
    t = t.replace(/[€$%&+=°]/g, function (c) { return SYM[c]; });
    t = t.replace(/\d+(?:[.,]\d+)*/g, function (m) { return " " + number(m) + " "; });
    return t.replace(/[ \t]+/g, " ").trim();
  }

  // short words without stress of their own inside a sentence
  var LIGHT = {};
  ("el la los las lo le les se me te nos os de del al a en con por para que y e o u ni su sus mi mis tu tus " +
    "sin tan pues mas cuando donde como si").split(" ").forEach(function (w) { LIGHT[w] = 1; });

  var LETTERS = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+/g;

  // Letters of other languages (a name like Zürich, Kraków, Brontë) are
  // read as their plain letter: the voice has no sound for their marks.
  var OWN = "abcdefghijklmnopqrstuvwxyzáéíóúüñ", FOLD = { "ß": "ss", "ł": "l", "ø": "o", "æ": "ae", "œ": "oe", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };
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
      if (!/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(s)) return;
      var ph = s.replace(LETTERS, function (w) {
        var low = w.toLowerCase(), p = wordCore(low);
        if (/^(.{3,})mente$/.test(low)) p = wordCore(low.slice(0, -5)) + wordCore("mente");
        if (LEX[low]) p = LEX[low].replace(/[ˈˌ]/g, "");
        if (LIGHT[low]) p = p.replace(/[ˈˌ]/g, "");
        return p;
      })
        .replace(/[«»"“”„()\[\]¿¡]/g, "")
        .replace(/[;:–—]/g, ",")
        .replace(/…/g, ".")
        .replace(/[^\p{L}\p{M}ˈˌː ,.!?]/gu, " ")
        .replace(/\s+/g, " ")
        .replace(/\s+([,.!?])/g, "$1")
        .trim();
      // b d g soften across words too, but not after a pause
      ph = ph.split(/([,.!?]\s*)/).map(function (part, i) {
        if (i % 2) return part;
        var acc = "", prev = "";
        part.split(" ").forEach(function (w, k) {
          var soft = soften(w, prev);
          acc += (k ? " " : "") + soft;
          var bare = soft.replace(/[ˈˌ]/g, "");
          prev = bare ? bare[bare.length - 1] : prev;
        });
        return acc;
      }).join("");
      out.push({ text: s, ph: ph });
    });
    return out;
  }

  var api = { word: word, words: words, sentences: sentences, number: number };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SpanishVoice = api;
})(typeof self !== "undefined" ? self : this);
