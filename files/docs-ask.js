// ============================================================
// orOS Files — docs-ask.js: ask the Archive's documents (DOCS-ASK E2).
// Pure: no DOM, no storage, no network. Loaded by docs.js on first use.
// ------------------------------------------------------------
// The question is answered on the device first: the passages of the
// documents that hold its words, each with its page (the stored text
// keeps a form feed between pages, docs-text.js). Only when the person
// asks Claude do some of them leave the device, and only those of
// documents that may reach an AI (never private or sensitive ones).
//
// passages(text, max)    -> [{ pg, s }] the text cut into passages of
//                           about `max` characters (default 900), never
//                           across a page; pg counts from 1.
// terms(q)               -> the folded words that count (2+ letters,
//                           digits, no common words).
// rank(q, docs, opts)    -> [{ id, title, pg, s, score, ai }] the best
//                           passages, best first. docs: [{ id, title,
//                           text, ai }] (ai false: stays on the device).
//                           opts { n: 8, perDoc: 3 }.
// request(q, hits, lang) -> the request for Claude: the question, the
//                           numbered passages with their document and
//                           page, and how to answer (only from them,
//                           cite [n], say when it is not there). Only
//                           hits with ai true; null when none.
// cites(answer)          -> [n, …] the passage numbers an answer cites.
// UMD: window.OrosDocsAsk, or module.exports in Node.
// ============================================================
(function (root) {
  "use strict";

  var MAX = 900, MAX_Q = 500, MAX_PROMPT_HITS = 10;
  // Words that say little on their own (folded, without accents).
  // i18n-inline-ok: Greek stopwords are search data; the request text is an { en, el } table.
  var STOP = {};
  ("και να το τα της την τον των του στο στη στην στον στα στις στους με σε για απο από ειναι είναι ηταν θα δεν μη μην " +
   "ποτε ποιο ποια ποιος ποιες ποιοι τι πως πού που ποσο ποσα ποση αν η ο οι ενα μια μου σου μας σας τους ως οτι " +
   "εχω εχει εχουν μπορω μπορει πρεπει ολα ολοι αυτο αυτη αυτα ειμαι " +
   "the a an and or of to in on at for by with from is are was were be been do does did can could should would will " +
   "what when where which who whom why how my me i you your our it its this that these those not no yes if than then there")
    .split(" ").forEach(function (w) { if (w) STOP[fold(w)] = 1; });

  function fold(x) {
    var s = String(x == null ? "" : x).toLowerCase();
    if (s.normalize) s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return s.replace(/\u03c2/g, "\u03c3");
  }
  function words(s) { return fold(s).split(/[^0-9a-z\u03b1-\u03c9\u00df-\u00ff]+/).filter(Boolean); }

  // ---------- passages ----------
  function cut(page, max) {
    var out = [], cur = "";
    var paras = page.split(/\n{2,}|\n(?=\S)/).map(function (p) { return p.replace(/\s+/g, " ").trim(); }).filter(Boolean);
    function push() { if (cur) out.push(cur); cur = ""; }
    paras.forEach(function (p) {
      while (p.length > max) {
        // a long paragraph: at the last sentence end (or space) before max
        var at = Math.max(p.lastIndexOf(". ", max), p.lastIndexOf("; ", max), p.lastIndexOf("· ", max));
        if (at < max / 3) at = p.lastIndexOf(" ", max);
        if (at < max / 3) at = max;
        var head = p.slice(0, at + 1).trim();
        p = p.slice(at + 1).trim();
        if (cur && cur.length + 1 + head.length > max) push();
        cur = cur ? cur + " " + head : head;
        push();
      }
      if (!p) return;
      if (cur && cur.length + 1 + p.length > max) push();
      cur = cur ? cur + " " + p : p;
    });
    push();
    return out;
  }
  function passages(text, max) {
    var m = max > 100 ? max : MAX, out = [];
    String(text == null ? "" : text).split("\f").forEach(function (pg, i) {
      cut(pg, m).forEach(function (s) { out.push({ pg: i + 1, s: s }); });
    });
    return out;
  }

  // ---------- ranking ----------
  function terms(q) {
    var seen = {};
    return words(String(q == null ? "" : q).slice(0, MAX_Q)).filter(function (w) {
      if (seen[w] || STOP[w]) return false;
      if (w.length < 2 && !/^\d+$/.test(w)) return false;
      seen[w] = 1;
      return true;
    });
  }
  // Greek and English change their endings (καταγγελία, καταγγελίας,
  // καταγγείλει): a word matches a term on its start, a little shorter
  // than the term for long words. Numbers match whole.
  function stemOf(t) {
    if (/^\d+$/.test(t)) return t;
    return t.length >= 7 ? t.slice(0, t.length - 2) : t.length >= 5 ? t.slice(0, t.length - 1) : t;
  }
  function score(stems, ws) {
    var hit = 0, sum = 0;
    stems.forEach(function (st) {
      var n = 0;
      for (var i = 0; i < ws.length; i++) {
        var w = ws[i];
        if (/^\d+$/.test(st) ? w === st : w.indexOf(st) === 0) n++;
      }
      if (n) { hit++; sum += 1 + Math.log(n); }
    });
    if (!hit) return 0;
    // every term found counts most; a long passage does not win by length
    return hit * hit * 10 + sum - ws.length / 400;
  }
  function rank(q, docs, opts) {
    opts = opts || {};
    var n = opts.n > 0 ? opts.n : 8, perDoc = opts.perDoc > 0 ? opts.perDoc : 3;
    var stems = terms(q).map(stemOf);
    if (!stems.length) return [];
    var all = [];
    (docs || []).forEach(function (d) {
      if (!d || typeof d.id !== "string") return;
      var title = String(d.title || "");
      var tScore = score(stems, words(title)) ? 2 : 0;
      var mine = [];
      passages(d.text).forEach(function (p) {
        var sc = score(stems, words(p.s));
        if (sc > 0) mine.push({ id: d.id, title: title, pg: p.pg, s: p.s, score: sc + tScore, ai: d.ai !== false });
      });
      mine.sort(byScore);
      all = all.concat(mine.slice(0, perDoc));
    });
    all.sort(byScore);
    return all.slice(0, n);
  }
  function byScore(a, b) { return b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : a.pg - b.pg); }

  // ---------- the request for Claude ----------
  var WORDS = {
    en: {
      intro: "Answer my question using only the passages below, from my own documents.",
      rules: "Rules: use only these passages; after each claim cite its passage as [n]; if the passages do not answer the question, say so plainly and do not guess; answer in the language of my question; quote dates, amounts and deadlines exactly as written.",
      q: "Question:", p: "Passages:", page: "page"
    },
    el: {
      intro: "Απάντησε στην ερώτησή μου μόνο με τα παρακάτω αποσπάσματα από δικά μου έγγραφα.",
      rules: "Κανόνες: χρησιμοποίησε μόνο αυτά τα αποσπάσματα· μετά από κάθε ισχυρισμό γράψε το απόσπασμα ως [n]· αν τα αποσπάσματα δεν απαντούν, πες το καθαρά και μη μαντέψεις· απάντησε στη γλώσσα της ερώτησής μου· γράψε ημερομηνίες, ποσά και προθεσμίες ακριβώς όπως είναι γραμμένα.",
      q: "Ερώτηση:", p: "Αποσπάσματα:", page: "σελίδα"
    }
  };
  function request(q, hits, lang) {
    var W = WORDS[String(lang || "").slice(0, 2)] || WORDS.en;
    var go = (hits || []).filter(function (h) { return h && h.ai; }).slice(0, MAX_PROMPT_HITS);
    var question = String(q == null ? "" : q).replace(/\s+/g, " ").trim().slice(0, MAX_Q);
    if (!go.length || !question) return null;
    var lines = [W.intro, W.rules, "", W.q + " " + question, "", W.p];
    go.forEach(function (h, i) {
      var t = String(h.title || "").replace(/[\[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
      lines.push("[" + (i + 1) + "] " + t + ", " + W.page + " " + h.pg + ":");
      lines.push(String(h.s).replace(/\s+/g, " ").trim());
    });
    return lines.join("\n");
  }
  function cites(answer) {
    var out = [], re = /\[(\d{1,2})\]/g, m;
    var s = String(answer == null ? "" : answer);
    while ((m = re.exec(s))) { var n = +m[1]; if (n >= 1 && out.indexOf(n) === -1) out.push(n); }
    return out;
  }

  var API = { MAX: MAX, MAX_PROMPT_HITS: MAX_PROMPT_HITS, passages: passages, terms: terms, rank: rank, request: request, cites: cites };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.OrosDocsAsk = API;
})(typeof window !== "undefined" ? window : this);
