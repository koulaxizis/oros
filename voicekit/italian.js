// ============================================================
// orOS voices — Italian text to phonemes (voicekit/italian.js, v1.0.0)
// Turns Italian text into the IPA phonemes a Piper voice was trained on
// (the Italian Piper voices learned espeak-ng's phonemes). Written here
// from Italian spelling rules, MIT like the rest of orOS: espeak-ng
// itself (GPL-3.0) is never shipped or loaded. tests/voicekit-langs.test.js
// checks the output against words that espeak-ng phonemized
// (tests/fixtures/voicekit-it.tsv). Italian spelling does not show where
// the stress falls or whether an e or o is open, so those follow the
// usual patterns (the one before the last syllable; known endings).
//   ItalianVoice.words(text)      → numbers and symbols spelled out
//   ItalianVoice.word(w)          → the phonemes of one word ("kˈaza")
//   ItalianVoice.sentences(text)  → [{ text, ph }], one per sentence
// Pure: no DOM, no network. UMD: module.exports in Node,
// window.ItalianVoice in the browser and in workers.
// i18n-inline-ok: the Italian words here are data (number words, endings, short words), not text to translate.
// ============================================================
(function (root) {
  "use strict";

  var P = "ˈ", S = "ˌ";
  var VOW = "aeiouàèéìíòóùú";
  var BASE = { "à": "a", "è": "e", "é": "e", "ì": "i", "í": "i", "ò": "o", "ó": "o", "ù": "u", "ú": "u" };
  function isV(c) { return !!c && VOW.indexOf(c) >= 0; }
  function front(c) { return !!c && "eièéìí".indexOf(c) >= 0; }

  // endings whose stress falls on the third syllable from the end
  var ANTE = /(?:abile|ibile|evole|issimo|issima|issimi|issime|ico|ica|ici|iche|ologo|ologa|ofono|ografo|ometro|esimo|esima|ulo|ula|ere|olo|ola)$/;
  // the ending -ere of a verb is stressed when its stem is short (vedere, dovere): only these
  var ERE_STRESSED = { vedere: 1, dovere: 1, potere: 1, volere: 1, sapere: 1, avere: 1, tenere: 1, parere: 1, valere: 1,
    cadere: 1, sedere: 1, piacere: 1, tacere: 1, giacere: 1, rimanere: 1, ottenere: 1, mantenere: 1, sostenere: 1,
    trattenere: 1, appartenere: 1, contenere: 1, godere: 1, persuadere: 1, dolere: 1, possedere: 1, provvedere: 1,
    prevedere: 1, piacere_: 1, dispiacere: 1, bere: 1, sere: 1, mestiere: 1, pensiere: 1, cavaliere: 1, maniere: 1,
    preghiere: 1, bandiere: 1, frontiere: 1, miniere: 1, carriere: 1, primavere: 1, sere_: 1, intere: 1, vere: 1,
    sincere: 1, severe: 1, nere: 1, fiere: 1, schiere: 1, preferire: 1, cere: 1 };

  // letters → [{ ph, v, acc, len (a doubled stop) }]
  function segs(low) {
    var out = [], n = low.length;
    function at(k) { return k < n ? low[k] : ""; }
    for (var i = 0; i < n; i++) {
      var c = low[i], nx = at(i + 1), dbl = nx === c && !isV(c);
      if (isV(c)) { out.push({ ph: BASE[c] || c, v: true, acc: !!BASE[c], grave: c === "è" || c === "ò" }); continue; }
      if (c === "h") continue;
      if (c === "'" || c === "’") continue;
      if (c === "c" || c === "g") {
        var soft = c === "c" ? "tʃ" : "dʒ", hard = c === "c" ? "k" : "ɡ";
        var j = dbl ? i + 2 : i + 1;
        if (c === "g" && !dbl && nx === "l" && at(i + 2) === "i") {                 // gli → ʎ
          out.push({ ph: "ʎ" }); i += isV(at(i + 3)) ? 2 : 1; continue;
        }
        if (c === "g" && !dbl && nx === "n") { out.push({ ph: "ɲɲ" }); i++; continue; }  // gn → ɲɲ
        if (front(at(j))) {
          out.push({ ph: soft, len: dbl });
          i = j - 1;
          // ci/gi before another vowel: the i only softens (ciao, giorno)
          if ((at(j) === "i") && isV(at(j + 1)) && at(j + 1) !== "i") i = j;
          continue;
        }
        if (at(j) === "h") { out.push({ ph: hard, len: dbl }); i = j; continue; }
        out.push({ ph: hard, len: dbl }); if (dbl) i++; continue;
      }
      if (c === "s" && nx === "c" && front(at(i + 2))) {                           // sce sci → ʃ
        out.push({ ph: "ʃ" }); i++;
        if (at(i + 1) === "i" && isV(at(i + 2))) i++;
        continue;
      }
      if (c === "q") { out.push({ ph: "k" }); if (nx === "u") { out.push({ ph: "w" }); i++; } continue; }
      if (c === "z") {
        // initial z and zz between vowels: dz in a few, ts in most; espeak says dz at the start
        var ph = i === 0 ? "dz" : "ts";
        out.push({ ph: ph, len: dbl || (i > 0 && isV(at(i - 1)) && isV(nx)) });
        if (dbl) i++;
        continue;
      }
      if (c === "s") {
        if (dbl) { out.push({ ph: "ss" }); i++; continue; }
        // between vowels and before a voiced consonant: z (casa, sbaglio)
        if ((i > 0 && isV(at(i - 1)) && isV(nx)) || /[bdgvlmnr]/.test(nx)) { out.push({ ph: "z" }); continue; }
        out.push({ ph: "s" }); continue;
      }
      if (c === "x") { out.push({ ph: "ks" }); continue; }
      if (c === "j") { out.push({ ph: isV(nx) ? "j" : "i", v: !isV(nx) }); continue; }
      if (c === "y") { out.push({ ph: "i", v: true }); continue; }
      if (c === "w") { out.push({ ph: "w" }); continue; }
      if (c === "k") { out.push({ ph: "k" }); continue; }
      if ("bdfptv".indexOf(c) >= 0) { out.push({ ph: c === "g" ? "ɡ" : c, len: dbl }); if (dbl) i++; continue; }
      if ("lmnr".indexOf(c) >= 0) { out.push({ ph: dbl ? c + c : c }); if (dbl) i++; continue; }
      var b = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (b && b !== c && /[a-z]/.test(b)) { out.push({ ph: b, v: isV(b) }); }
    }
    return out;
  }

  function nuclei(s) {
    var g = [];
    for (var i = 0; i < s.length; i++) if (s[i].v) g.push(i);
    return g;
  }

  function stressAt(low, s, vs) {
    for (var k = 0; k < vs.length; k++) if (s[vs[k]].acc) return k;
    if (vs.length < 2) return 0;
    // -ia -io -ie after a consonant count as two syllables: the one before stays stressed (famˈiʎa is gli, so not here)
    // a word cut short ends in a consonant: the last syllable (cammin, aver, ancor)
    var last = s[s.length - 1];
    if (!last.v && vs.length >= 2 && /^[nrl]$/.test(last.ph) && !/(?:eran|ano|ero)$/.test(low)) return vs.length - 1;
    if (vs.length >= 3 && ERE_STRESSED[low] == null && ANTE.test(low)) {
      // -ico -ica: on the third from the end only in longer words (polˈitiko, but amˈiko)
      if (!/(?:ico|ica|ici|iche)$/.test(low) || vs.length >= 4) return vs.length - 3;
    }
    return vs.length - 2;
  }

  function wordCore(low) {
    var s = segs(low), vs = nuclei(s);
    if (!vs.length) return s.map(function (x) { return x.ph; }).join("");
    var st = stressAt(low, s, vs);
    var si = vs[st];
    // u/i before a vowel: uo → wɔ (uomo, nuovo), qu already w
    s.forEach(function (x, i) {
      if (!x.v || x.acc) return;
      var nxt = s[i + 1];
      if (x.ph === "u" && nxt && nxt.v && nxt.ph === "o" && i + 1 === si && (i === 0 || !s[i - 1].v)) { x.ph = "w"; x.v = false; }
      if (x.ph === "i" && nxt && nxt.v && i + 1 === si && i > 0 && !s[i - 1].v && /[mnlrpbtdfvsz]/.test(s[i - 1].ph[0])) {
        // ie uo after a consonant before the stress: jɛ (vien, siamo)
        x.ph = "j"; x.v = false;
      }
    });
    vs = nuclei(s);
    st = vs.indexOf(si);
    if (st < 0) st = vs.length - 1;
    // the stressed e and o: open before two consonants in known endings, after j and w, and when written è ò
    var sv = s[si];
    if (sv.ph === "e" || sv.ph === "o") {
      var open = sv.grave;
      var tail = low.slice(-5);
      if (!sv.acc) {
        if (/(?:ento|enti|enta|ente|enza|enze|ello|ella|elli|elle|ezzo|ezza|esto|estra|otto|otte|olto|orso|orno|osto)$/.test(low) && sv.ph === "e") open = /(?:ento|enti|enta|ente|enza|enze|ello|elli|elle)$/.test(low);
        if (sv.ph === "o" && /(?:otto|otte|otti|orio|oria|uomo|uovo|uono|uore|ollo|olla|ondo)$/.test(low)) open = !/ondo$/.test(low);
        var prev = s[si - 1];
        if (prev && (prev.ph === "j" || (prev.ph === "w" && !(s[si - 2] && s[si - 2].ph === "k")))) open = true;
        if (/(?:etto|etta|ezza|ezze|esco|esca|ese|oso|osa|ore|one|oni|ona|ione)$/.test(low)) open = false;
      }
      if (open) sv.ph = sv.ph === "e" ? "ɛ" : "ɔ";
      void tail;
    }
    var out = "";
    for (var i = 0; i < s.length; i++) {
      var x = s[i];
      if (i === si) out += P;
      var ph = x.ph;
      if (x.len) ph += "ː";
      // an unstressed i at the end: ɪ
      if (x.v && ph === "i" && i === s.length - 1 && i !== si && vs.length > 1) ph = s[i - 1] && s[i - 1].v ? (s[i - 1].ph === "a" ? "j" : "i") : "ɪ";
      out += ph;
    }
    return out;
  }

  function word(w) {
    var low = String(w || "").toLowerCase().normalize("NFC").replace(/[’']/g, "");
    if (!/[a-zàèéìíòóùú]/.test(low)) return "";
    if (LEX[low]) return LEX[low];
    return wordCore(low);
  }

  var LEX = { e: "ˈe", "è": "ˈɛ", o: "ˈɔ", ho: "ˈɔ", ha: "ˈa", hanno: "ˈanno", hai: "ˈai", gli: "ʎˈi",
    io: "ˈio", mio: "mˈio", tuo: "tˈuo", suo: "sˈuo", mia: "mˈia", tua: "tˈua", sua: "sˈua", poi: "pˈɔi",
    dio: "dˈio", via: "vˈia", zio: "dzˈio", ciao: "tʃˈao", sei: "sˈɛi", lei: "lˈɛi", bene: "bˈɛne", sette: "sˈɛtːe",
    dieci: "djˈɛtʃɪ", nove: "nˈɔve", otto: "ˈɔtːo", due: "dˈue", tre: "trˈe", uno: "ˈuno", quattro: "kwˈatːro",
    cinque: "tʃˈinkwe", sono: "sˈono", essere: "ˈɛssere", era: "ˈɛra", erano: "ˈɛrano", questo: "kwˈesto",
    quello: "kwˈello", quella: "kwˈella", bello: "bˈɛllo", bella: "bˈɛlla", casa: "kˈaza", cosa: "kˈɔza",
    rosa: "rˈɔza", notte: "nˈɔtːe", donna: "dˈɔnna", uomo: "wˈɔmo", nuovo: "nwˈɔvo", buono: "bwˈɔno", cuore: "kwˈɔre" };

  // ---------- numbers ----------
  var ONES = ["zero", "uno", "due", "tre", "quattro", "cinque", "sei", "sette", "otto", "nove", "dieci", "undici",
    "dodici", "tredici", "quattordici", "quindici", "sedici", "diciassette", "diciotto", "diciannove"];
  var TENS = ["", "", "venti", "trenta", "quaranta", "cinquanta", "sessanta", "settanta", "ottanta", "novanta"];
  function num(n) {
    if (n < 20) return ONES[n];
    if (n < 100) { var o = n % 10, t = TENS[Math.floor(n / 10)]; if (o === 1 || o === 8) t = t.slice(0, -1); return t + (o ? (o === 3 ? "tré" : ONES[o]) : ""); }
    if (n < 1000) { var h = Math.floor(n / 100), r = n % 100; return (h === 1 ? "cento" : ONES[h] + "cento") + (r ? " " + num(r) : ""); }
    if (n < 1e6) { var th = Math.floor(n / 1000), r2 = n % 1000; return (th === 1 ? "mille" : num(th) + " mila") + (r2 ? " " + num(r2) : ""); }
    if (n < 1e9) { var mi = Math.floor(n / 1e6), r3 = n % 1e6; return (mi === 1 ? "un milione" : num(mi) + " milioni") + (r3 ? " " + num(r3) : ""); }
    return String(n).split("").map(function (d) { return ONES[+d]; }).join(" ");
  }
  function number(s) {
    if (typeof s === "number") return num(Math.floor(Math.abs(s)));
    var t = String(s).replace(/\.(?=\d{3}(\D|$))/g, "");
    var m = t.split(",");
    var out = num(parseInt(m[0], 10) || 0);
    if (m[1]) out += " virgola " + m[1].split("").map(function (d) { return ONES[+d]; }).join(" ");
    return out;
  }
  var SHORT = [[/\becc\./g, "eccetera"], [/\bsig\./gi, "signor"], [/\bsig\.ra\b/gi, "signora"], [/\bdott\./gi, "dottor"],
    [/\bpag\./gi, "pagina"], [/\bn\.\s?(?=\d)/g, "numero "]];
  var SYM = { "€": " euro", "$": " dollari", "%": " per cento", "&": " e ", "+": " più ", "=": " uguale ", "°": " gradi" };

  function words(text) {
    var t = String(text || "").normalize("NFC");
    SHORT.forEach(function (r) { t = t.replace(r[0], r[1]); });
    t = t.replace(/\b(\d{1,2}):(\d{2})\b/g, function (m, h, mi) { return num(+h) + (+mi ? " e " + num(+mi) : ""); });
    t = t.replace(/[€$%&+=°]/g, function (c) { return SYM[c]; });
    t = t.replace(/\d+(?:[.,]\d+)*/g, function (m) { return " " + number(m) + " "; });
    // l'amico, dell'anno: the article joins the word
    t = t.replace(/\b([A-Za-zÀ-ÿ]+)['’](?=[A-Za-zÀ-ÿ])/g, "$1");
    return t.replace(/[ \t]+/g, " ").trim();
  }

  var LIGHT = {};
  ("il lo la i gli le un uno una di a da in con su per tra fra e o ma se che del dello della dei degli delle " +
    "al allo alla ai agli alle dal dalla dai nel nello nella nei negli nelle sul sulla mi ti si ci vi ne non").split(" ")
    .forEach(function (w) { LIGHT[w] = 1; });

  var LETTERS = /[A-Za-zÀ-ÿ]+/g;
  // Letters of other languages (a name like Zürich, Kraków, Brontë) are
  // read as their plain letter: the voice has no sound for their marks.
  var OWN = "abcdefghijklmnopqrstuvwxyzàèéìíîòóùú", FOLD = { "ß": "ss", "ł": "l", "ø": "o", "æ": "ae", "œ": "oe", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };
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
      if (!/[A-Za-zÀ-ÿ]/.test(s)) return;
      var ph = s.replace(LETTERS, function (w) {
        var low = w.toLowerCase(), p = word(w);
        if (LIGHT[low]) p = p.replace(/[ˈˌ]/g, "").replace(/i$/, "ɪ");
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
  else root.ItalianVoice = api;
})(typeof self !== "undefined" ? self : this);
