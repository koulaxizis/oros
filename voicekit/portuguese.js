// ============================================================
// orOS voices — Portuguese text to phonemes (voicekit/portuguese.js, v1.0.0)
// Turns European Portuguese text into the IPA phonemes a Piper voice was
// trained on (the Portuguese Piper voices learned espeak-ng's phonemes).
// Written here from Portuguese spelling rules, MIT like the rest of orOS:
// espeak-ng (GPL-3.0) is never shipped or loaded. tests/voicekit-langs.test.js
// checks the output against words that espeak-ng phonemized
// (tests/fixtures/voicekit-pt.tsv). Unstressed vowels are reduced as in
// Portugal (a ɐ, e ɨ, o u); whether a stressed e or o is open is not
// written, so the closed one is said unless the spelling shows it.
//   PortugueseVoice.words(text)      → numbers and symbols spelled out
//   PortugueseVoice.word(w)          → the phonemes of one word ("kˈazɐ")
//   PortugueseVoice.sentences(text)  → [{ text, ph }], one per sentence
// Pure: no DOM, no network. UMD: module.exports in Node,
// window.PortugueseVoice in the browser and in workers.
// i18n-inline-ok: the Portuguese words here are data (number words, short words), not text to translate.
// ============================================================
(function (root) {
  "use strict";

  var P = "ˈ", S = "ˌ";
  var VOW = "aeiouáéíóúâêôãõàü";
  var ACC = { "á": "a", "é": "ɛ", "í": "i", "ó": "ɔ", "ú": "u", "â": "ɐ", "ê": "e", "ô": "o", "ã": "ɐ̃", "õ": "õ", "à": "a", "ü": "u" };
  function isV(c) { return !!c && VOW.indexOf(c) >= 0; }
  function front(c) { return !!c && "eiéíêè".indexOf(c) >= 0; }
  var VOICELESS = /^(?:p|t|k|f|s|ʃ|tʃ)$/;

  // letters → [{ ph, v, l (vowel letter), acc, nas (nasal coda follows) }]
  function segs(low) {
    var out = [], n = low.length;
    for (var i = 0; i < n; i++) {
      var c = low[i], nx = low[i + 1];
      if (isV(c)) {
        var base = ACC[c] ? c.normalize("NFD")[0] : c;
        var seg = { v: true, l: base, acc: !!ACC[c] && c !== "ü" && c !== "à", ph: ACC[c] || c };
        // a vowel before m n that is not followed by a vowel is nasal
        if ((nx === "m" || nx === "n") && !isV(low[i + 2]) && low[i + 2] !== "h") { seg.nas = nx; i++; }
        out.push(seg);
        continue;
      }
      if (c === "h") continue;
      if (c === "c") {
        if (nx === "h") { out.push({ ph: "ʃ" }); i++; continue; }
        out.push({ ph: front(nx) ? "s" : "k" }); continue;
      }
      if (c === "ç") { out.push({ ph: "s" }); continue; }
      if (c === "g") {
        if (front(nx)) { out.push({ ph: "ʒ" }); continue; }
        if (nx === "u" && front(low[i + 2])) { out.push({ ph: "ɡ" }); i++; continue; }
        out.push({ ph: "ɡ" }); continue;
      }
      if (c === "q") { out.push({ ph: "k" }); if (nx === "u") { if (!front(low[i + 2])) out.push({ ph: "w" }); i++; } continue; }
      if (c === "j") { out.push({ ph: "ʒ" }); continue; }
      if (c === "l" && nx === "h") { out.push({ ph: "ʎ" }); i++; continue; }
      if (c === "n" && nx === "h") { out.push({ ph: "ɲ" }); i++; continue; }
      if (c === "r") {
        if (nx === "r") { out.push({ ph: "ʁ" }); i++; continue; }
        var prev = out[out.length - 1];
        if (i === 0 || (prev && /^[nls]$/.test(prev.ph)) || (prev && prev.nas)) { out.push({ ph: "ʁ" }); continue; }
        out.push({ ph: isV(nx) ? "ɾ" : "ɹ", coda: !isV(nx) }); continue;
      }
      if (c === "s") {
        if (nx === "s") { out.push({ ph: "s" }); i++; continue; }
        var pv = out[out.length - 1];
        if (pv && pv.v && isV(nx)) { out.push({ ph: "z" }); continue; }
        out.push({ ph: "S" }); continue;        // decided below: s ʃ ʒ
      }
      if (c === "z") { out.push({ ph: isV(nx) ? "z" : "S" }); continue; }
      if (c === "x") { out.push({ ph: "ʃ" }); continue; }
      if (c === "y") { out.push({ v: true, l: "i", ph: "i" }); continue; }
      if (c === "w") { out.push({ ph: "w" }); continue; }
      if (c === "k") { out.push({ ph: "k" }); continue; }
      if (/[bdfmnptvl]/.test(c)) { if (nx === c) i++; out.push({ ph: c }); continue; }
    }
    // s at the end or before a consonant: ʃ (before a voiced one ʒ); at the start: s
    for (var k = 0; k < out.length; k++) {
      if (out[k].ph !== "S") continue;
      var nxs = out[k + 1];
      if (k === 0 && nxs && nxs.v) out[k].ph = "s";
      else if (!nxs) out[k].ph = "ʃ";
      else if (nxs.v) out[k].ph = "s";
      else out[k].ph = VOICELESS.test(nxs.ph) ? "ʃ" : "ʒ";
    }
    return out;
  }

  function stressOf(low, s, vix) {
    for (var k = 0; k < vix.length; k++) if (s[vix[k]].acc && "ãõ".indexOf(s[vix[k]].ph[0]) < 0 && s[vix[k]].ph !== "ɐ̃" && s[vix[k]].ph !== "õ") return k;
    // ã õ carry the stress when nothing else is marked (irmã, limões)
    for (var j = 0; j < vix.length; j++) if (s[vix[j]].ph === "ɐ̃" || s[vix[j]].ph === "õ") return j;
    if (vix.length < 2) return 0;
    // ending in a e o (+s), am em ens: the one before the last; else the last
    if (/(?:[aeo]s?|am|em|ens)$/.test(low)) return vix.length - 2;
    return vix.length - 1;
  }

  // vowels next to each other: i u after a vowel are glides (mais, meu)
  function nuclei(s) {
    var vix = [];
    for (var i = 0; i < s.length; i++) {
      if (!s[i].v) continue;
      var prev = vix.length ? s[vix[vix.length - 1]] : null;
      if (prev && vix[vix.length - 1] === i - 1 && (s[i].l === "i" || s[i].l === "u") && !s[i].acc && !prev.nas) {
        s[i].glide = true; continue;
      }
      vix.push(i);
    }
    return vix;
  }

  function wordCore(low) {
    var s = segs(low), vix = nuclei(s);
    if (!vix.length) return P + s.map(function (x) { return x.ph; }).join("");
    var st = stressOf(low, s, vix);
    vix.forEach(function (ix, k) {
      var x = s[ix], last = k === vix.length - 1, final = ix === s.length - 1 || (ix === s.length - 2 && s[s.length - 1].ph === "ʃ");
      if (x.acc) return;
      if (k === st) {
        // stressed and not marked: a e o are open before a single consonant + a final a (era, terra), else closed
        if (x.l === "a") x.ph = x.nas ? "ɐ̃" : "a";
        if (x.l === "e") x.ph = "e";
        if (x.l === "o") x.ph = "o";
        return;
      }
      if (x.nas) { x.ph = x.l === "a" ? "ɐ̃" : x.l === "e" ? "ẽ" : x.l === "o" ? "õ" : x.l === "i" ? "ĩ" : "ũ"; return; }
      // unstressed: a ɐ, e ɨ (at the start i), o u (at the end ʊ)
      if (x.l === "a") x.ph = "ɐ";
      else if (x.l === "e") x.ph = k === 0 && ix === 0 ? (s[ix + 1] && s[ix + 1].ph === "ʃ" ? "ɨ" : "i") : "ɨ";
      else if (x.l === "o") x.ph = final ? "ʊ" : "u";
      void last;
    });
    // nasal codas: ão õe ãe; em at the end eɪŋ; am at the end ɐ̃ʊ̃; other nasal vowels take ŋ before a stop
    var out = "";
    for (var i = 0; i < s.length; i++) {
      var x = s[i], k2 = vix.indexOf(i);
      if (k2 >= 0) {
        if (k2 === st) out += P;
        // espeak-ng gives the first syllable a light stress whenever the main one is later
        else if (k2 === 0 && st >= 1 && !(i === 0 && x.l === "e" && s[1] && s[1].ph === "ʃ")) out += S;
      }
      var ph = x.ph;
      // es- at the start, unstressed: only ʃ (estava ʃtˈavɐ)
      if (i === 0 && x.v && x.l === "e" && k2 !== st && s[1] && s[1].ph === "ʃ") continue;
      if (x.glide) ph = x.l === "i" ? "ɪ" : "ʊ";
      if (x.v && (x.ph === "ɐ̃" || x.l === "a" && x.ph === "ɐ̃") && s[i + 1] && s[i + 1].v && s[i + 1].l === "o") { ph = "ɐ̃ʊ̃"; i++; out += ph; continue; }
      if (x.v && x.ph === "õ" && s[i + 1] && s[i + 1].l === "e") { ph = "õɪ̃"; i++; out += ph; continue; }
      if (x.nas) {
        // nasal vowels as espeak-ng writes them: eɪŋ ũŋ ɐ̃ŋ iŋ oŋ (m before p b), am at the end ɐ̃ʊ̃
        var end = i === s.length - 1 || (i === s.length - 2 && s[s.length - 1].ph === "ʃ");
        var nx2 = s[i + 1], lab = nx2 && /^[pb]$/.test(nx2.ph) ? "m" : "ŋ";
        if (end && x.l === "a" && x.nas === "m") ph = "ɐ̃ʊ̃";
        else if (x.l === "e") ph = "eɪ" + lab;
        else if (x.l === "u") ph = "ũ" + lab;
        else if (x.l === "a") ph = "ɐ̃" + lab;
        else ph = x.l + lab;
      }
      out += ph;
    }
    return out;
  }

  function word(w) {
    var low = String(w || "").toLowerCase().normalize("NFC").replace(/['’]/g, "");
    if (!/[a-záéíóúâêôãõçà]/.test(low)) return "";
    if (LEX[low]) return LEX[low];
    return wordCore(low);
  }
  var LEX = { e: "ˈi", o: "ˈu", a: "ˈɐ", os: "ˈuʃ", as: "ˈɐʃ", de: "dˈɨ", do: "dˈu", dos: "dˈuʃ", da: "dˈɐ", das: "dˈɐʃ",
    que: "kˈɨ", se: "sˈɨ", me: "mˈɨ", te: "tˈɨ", lhe: "ʎˈɨ", no: "nˈu", na: "nˈɐ", nos: "nˈuʃ", com: "kˈom", por: "pˈuɹ",
    um: "ˈũŋ", uma: "ˈumɐ", "é": "ˈɛ", "não": "nˈɐ̃ʊ̃", para: "pˈɐɾɐ", eu: "ˈeʊ", ou: "ˈow", muito: "mwˈiŋtʊ", mas: "mˈɐʃ", nas: "nˈɐʃ",
    ser: "sˈɨɹ", ter: "tˈɨɹ", ha: "ˈɐ", "há": "ˈa" };

  // ---------- numbers ----------
  var ONES = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze",
    "treze", "catorze", "quinze", "dezasseis", "dezassete", "dezoito", "dezanove"];
  var TENS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
  var HUN = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];
  function num(n) {
    if (n < 20) return ONES[n];
    if (n < 100) { var o = n % 10; return TENS[Math.floor(n / 10)] + (o ? " e " + ONES[o] : ""); }
    if (n === 100) return "cem";
    if (n < 1000) { var r = n % 100; return HUN[Math.floor(n / 100)] + (r ? " e " + num(r) : ""); }
    if (n < 1e6) { var th = Math.floor(n / 1000), r2 = n % 1000; return (th === 1 ? "mil" : num(th) + " mil") + (r2 ? (r2 < 100 || r2 % 100 === 0 ? " e " : " ") + num(r2) : ""); }
    if (n < 1e9) { var mi = Math.floor(n / 1e6), r3 = n % 1e6; return (mi === 1 ? "um milhão" : num(mi) + " milhões") + (r3 ? " " + num(r3) : ""); }
    return String(n).split("").map(function (d) { return ONES[+d]; }).join(" ");
  }
  function number(s) {
    if (typeof s === "number") return num(Math.floor(Math.abs(s)));
    var t = String(s).replace(/[\s.](?=\d{3}(\D|$))/g, "");
    var m = t.split(",");
    var out = num(parseInt(m[0], 10) || 0);
    if (m[1]) out += " vírgula " + m[1].split("").map(function (d) { return ONES[+d]; }).join(" ");
    return out;
  }
  var SHORT = [[/\bp\.\s?ex\./gi, "por exemplo"], [/\betc\./g, "etcétera"], [/\bSr\./g, "senhor"], [/\bSra\./g, "senhora"],
    [/\bDr\./g, "doutor"], [/\bpág\./g, "página"], [/\bn\.º\s?/g, "número "]];
  var SYM = { "€": " euros", "$": " dólares", "%": " por cento", "&": " e ", "+": " mais ", "=": " igual a ", "°": " graus" };

  function words(text) {
    var t = String(text || "").normalize("NFC");
    SHORT.forEach(function (r) { t = t.replace(r[0], r[1]); });
    t = t.replace(/\b(\d{1,2})[:h](\d{2})\b/g, function (m, h, mi) { return num(+h) + (+mi ? " e " + num(+mi) : ""); });
    t = t.replace(/[€$%&+=°]/g, function (c) { return SYM[c]; });
    t = t.replace(/\d+(?:[.,]\d+)*/g, function (m) { return " " + number(m) + " "; });
    return t.replace(/[ \t]+/g, " ").trim();
  }

  var LIGHT = {};
  "o a os as e de do da dos das que se me te lhe no na nos nas um com por em ao à".split(" ").forEach(function (w) { LIGHT[w] = 1; });

  var LETTERS = /[A-Za-zÁÉÍÓÚÂÊÔÃÕÇÀáéíóúâêôãõçàü'’]+/g;
  // Letters of other languages (a name like Zürich, Kraków, Brontë) are
  // read as their plain letter: the voice has no sound for their marks.
  var OWN = "abcdefghijklmnopqrstuvwxyzáéíóúâêôãõçàü", FOLD = { "ß": "ss", "ł": "l", "ø": "o", "æ": "ae", "œ": "oe", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };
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
      if (!/[A-Za-zÁÉÍÓÚÂÊÔÃÕÇÀáéíóúâêôãõçà]/.test(s)) return;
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
        // a final ʃ before a vowel in the next word: z (anos e → ˈɐnuz i)
        .replace(/ʃ (?=[ˈˌ]?[aeiouɐɨɛɔ])/g, "z ")
        .trim();
      out.push({ text: s, ph: ph });
    });
    return out;
  }

  var api = { word: word, words: words, sentences: sentences, number: number };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PortugueseVoice = api;
})(typeof self !== "undefined" ? self : this);
