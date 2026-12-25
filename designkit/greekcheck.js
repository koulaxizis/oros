// ============================================================
// orOS designkit — greekcheck.js: Greek typography checks (T3,
// inbox chat-20261212-2 sources 1 and 2: the W3C Greek layout
// requirements, grek-lreq, and the Kallipos guide for Greek books).
// Checks only: nothing here ever changes a word (Chris, GL-L5-GAPS
// 13). Each finding says where it is and what the usual form is; the
// person (or Claude through orOS Gate) decides.
//   check(text) → [{ rule, at, len, ex }] for one paragraph's text
//     rule: quotes     straight " or “ ” outside «» (Greek quotes are
//                      «…» with “…” inside)
//           apos       a straight ' in elision (σ' αγαπώ → σ’)
//           qmark      ? after a Greek word (the Greek question mark is ;)
//           space      a space before , . ; · : ! » ) or after « (
//           caps       an accent in a word written in capitals
//           nu         a final -ν missing before a vowel or κ π τ ξ ψ
//                      μπ ντ γκ τσ τζ (τη, στη, δε, αυτή; not μη,
//                      which stays short before a word it negates)
//           nu2        a final -ν kept before another consonant
//                      (την, στην, αυτήν): many houses drop it
//           num        1,234.5 (Greek groups with . and writes the
//                      decimal with ,)
//           abbr       κλπ, κ.λ.π., πχ, π.χ (κ.λπ., π.χ.)
//           dash       a hyphen between spaces (– or —)
//           ellipsis   three full stops (…)
//           mixed      Greek and Latin letters in one word (a Latin A
//                      that looks Greek)
//           spaces     two or more spaces between words
//   greekText(text) → true when Greek letters outnumber Latin ones
//   RULES: the rule names in the order the checks report them
// i18n-inline-ok: Greek words and letters in the checks are data (no UI text)
// Pure, no DOM. Exposes orosDK.greek (browser) or module.exports.
// ============================================================
(function (root) {
  "use strict";

  var RULES = ["quotes", "apos", "qmark", "space", "caps", "nu", "nu2", "num", "abbr", "dash", "ellipsis", "mixed", "spaces"];
  var GR = "\u0370-\u03ff\u1f00-\u1fff";
  var GRL = "[" + GR + "]";
  var LET = "[" + GR + "A-Za-z\u00c0-\u024f]";
  var CAP_ACC = /[\u0386\u0388\u0389\u038a\u038c\u038e\u038f]/;
  var CAPS = /^[\u0386\u0388-\u03ab]+$/;
  // what keeps a final -ν: a vowel, κ π τ ξ ψ, and the pairs μπ ντ γκ τσ τζ
  var KEEP = /^([αεηιουωάέήίόύώϊϋΐΰ]|[κπτξψ]|μπ|ντ|γκ|τσ|τζ)/i;
  var EX = 24;

  function excerpt(text, at, len) {
    var a = Math.max(0, at - 10), b = Math.min(text.length, at + len + 10);
    return (a > 0 ? "…" : "") + text.slice(a, b).replace(/\s+/g, " ") + (b < text.length ? "…" : "");
  }
  function greekText(text) {
    var s = String(text || "");
    var g = (s.match(new RegExp(GRL, "g")) || []).length, l = (s.match(/[A-Za-z]/g) || []).length;
    return g > 0 && g >= l;
  }
  function check(text) {
    var s = String(text || ""), out = [];
    function add(rule, at, len) { out.push({ rule: rule, at: at, len: len, ex: excerpt(s, at, len).slice(0, EX + 18) }); }
    function each(re, rule, fix) {
      re.lastIndex = 0;
      var m;
      while ((m = re.exec(s))) {
        var at = m.index + (fix ? fix(m) : 0), len = fix ? m[0].length - fix(m) : m[0].length;
        add(rule, at, len);
        if (m[0].length === 0) re.lastIndex++;
      }
    }
    // quotes: straight double quotes; curly ones outside «»
    var depth = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (c === "\u00ab") depth++;
      else if (c === "\u00bb") depth = Math.max(0, depth - 1);
      else if (c === "\"" || ((c === "\u201c" || c === "\u201d") && depth === 0)) add("quotes", i, 1);
    }
    // a straight apostrophe after a Greek letter (elision)
    each(new RegExp(GRL + "'(?=\\s|$|" + GRL + ")", "g"), "apos", function () { return 1; });
    each(new RegExp(GRL + "\\?", "g"), "qmark", function () { return 1; });
    // a middle dot between spaces before a capital or a number is a
    // separator ("Γλαρόλυκοι · Ποίηση", T8), not a raised stop
    each(/[ \u00a0]+(?=[,.;\u00b7\u0387:!\u00bb)])(?![\u00b7\u0387][ \u00a0]+[\p{Lu}\p{N}])/gu, "space");
    each(/[\u00ab(][ \u00a0]+/g, "space");
    // a word in capitals with an accent
    var w = new RegExp(GRL + "+", "g"), m;
    while ((m = w.exec(s))) if (m[0].length >= 2 && CAPS.test(m[0]) && CAP_ACC.test(m[0])) add("caps", m.index, m[0].length);
    // the final -ν
    var nu = new RegExp("(^|[^" + GR + "A-Za-z])(τη|στη|δε|αυτή|Τη|Στη|Δε|Αυτή)([ \\u00a0]+)(" + GRL + "+)", "g");
    while ((m = nu.exec(s))) {
      if (KEEP.test(m[4])) add("nu", m.index + m[1].length, m[2].length);
      nu.lastIndex = m.index + m[1].length + m[2].length;
    }
    var nu2 = new RegExp("(^|[^" + GR + "A-Za-z])(την|στην|αυτήν|Την|Στην|Αυτήν)([ \\u00a0]+)(" + GRL + "+)", "g");
    while ((m = nu2.exec(s))) {
      if (!KEEP.test(m[4]) && /^[βγδζθλμνρσςφχ]/i.test(m[4])) add("nu2", m.index + m[1].length, m[2].length);
      nu2.lastIndex = m.index + m[1].length + m[2].length;
    }
    each(/\b\d{1,3}(,\d{3})+\.\d+\b/g, "num");
    each(new RegExp("(^|[^" + GR + "A-Za-z.])(κλπ|κ\\.λ\\.π\\.?|πχ|π\\.χ(?!\\.))(?![" + GR + "A-Za-z])", "g"), "abbr", function (x) { return x[1].length; });
    each(/[ \u00a0]-[ \u00a0]/g, "dash", function () { return 1; });
    each(/(^|[^.])\.\.\.(?!\.)/g, "ellipsis", function (x) { return x[1].length; });
    var word = new RegExp(LET + "+", "g");
    while ((m = word.exec(s))) {
      var g = new RegExp(GRL).test(m[0]), l = /[A-Za-z]/.test(m[0]);
      if (g && l) add("mixed", m.index, m[0].length);
    }
    each(/\S[ \u00a0]{2,}(?=\S)/g, "spaces", function () { return 1; });
    out.sort(function (a, b) { return a.at - b.at || RULES.indexOf(a.rule) - RULES.indexOf(b.rule); });
    return out;
  }

  var api = { RULES: RULES, check: check, greekText: greekText };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else { root.orosDK = root.orosDK || {}; root.orosDK.greek = api; }
})(typeof window !== "undefined" ? window : this);
