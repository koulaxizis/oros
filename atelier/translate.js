// ============================================================
// orOS Atelier — translate.js: Translate the design (DTR-1, the
// Canva-level plan wave 7, part B7)
// A Greek copy of an English design, or an English copy of a Greek
// one, translated on this device by orOS's own translation engine
// (translate/engine.js: Mozilla's Firefox Translations models with
// the Bergamot translator, downloaded once after a yes, the text
// never leaves the device). English and Greek only.
//   - the original stays as it is; the copy is saved next to it (same
//     folder), named "<name> (Ελληνικά)" / "<name> (English)", and
//     opened
//   - every text element is translated line by line (its line breaks
//     kept); a text with styled words (bold or colour on some words,
//     ext.runs) keeps its main look only; its height follows the new
//     words; tables, charts and texts in pictures stay as they are
//   - afterwards Check the design shows what no longer fits
// Pure part (direction, segments, apply) is unit-tested.
// Exposes window.AtelierTranslate (browser) or module.exports.
// ============================================================
(function (root) {
  "use strict";

  var GREEK = /[\u0370-\u03ff\u1f00-\u1fff]/g, LATIN = /[A-Za-z]/g;
  function texts(doc) {
    return (doc.items || []).filter(function (it) { return it.ax && it.ax.k === "text" && String(it.ax.tx || "").trim(); });
  }
  // the design's language by its letters: "el", "en", or "" (no words)
  function langOf(doc) {
    var g = 0, l = 0;
    texts(doc).forEach(function (it) {
      var s = String(it.ax.tx);
      g += (s.match(GREEK) || []).length;
      l += (s.match(LATIN) || []).length;
    });
    if (!g && !l) return "";
    return g >= l ? "el" : "en";
  }
  function other(lang) { return lang === "el" ? "en" : "el"; }
  // → { segs: [line], map: [{ id, lines: [index into segs or -1] }] }
  function segments(doc) {
    var segs = [], map = [];
    texts(doc).forEach(function (it) {
      var lines = String(it.ax.tx).split("\n").map(function (ln) {
        if (!ln.trim()) return -1;
        segs.push(ln);
        return segs.length - 1;
      });
      map.push({ id: it.id, src: String(it.ax.tx).split("\n"), lines: lines });
    });
    return { segs: segs, map: map };
  }
  // outs: translated lines (same order as segs) → how many texts changed
  function apply(doc, sg, outs, env) {
    env = env || {};
    var byId = {}, n = 0;
    (doc.items || []).forEach(function (it) { byId[it.id] = it; });
    sg.map.forEach(function (m) {
      var it = byId[m.id];
      if (!it) return;
      var tx = m.lines.map(function (k, i) {
        if (k < 0) return m.src[i];
        var v = String(outs[k] == null ? "" : outs[k]).replace(/[\r\n]+/g, " ").trim();
        return v || m.src[i];
      }).join("\n").slice(0, 5000);
      if (tx === it.ax.tx) return;
      it.ax.tx = tx;
      if (it.ext && it.ext.runs) delete it.ext.runs;
      if (env.textHeight) it.h = env.textHeight(it);
      if (env.touch) env.touch(it);
      n++;
    });
    return n;
  }
  var SUFFIX = { el: "\u0395\u03bb\u03bb\u03b7\u03bd\u03b9\u03ba\u03ac", en: "English" };
  function nameFor(name, to) {
    var base = String(name || "").replace(/\s*\((English|\u0395\u03bb\u03bb\u03b7\u03bd\u03b9\u03ba\u03ac)\)\s*$/, "");
    return (base + " (" + SUFFIX[to] + ")").slice(0, 120);
  }

  var api = { langOf: langOf, other: other, segments: segments, apply: apply, nameFor: nameFor };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  root.AtelierTranslate = api;

  // ---------- the panel (browser) ----------
  var AT = root.AT;
  if (!AT) return;
  var t = AT.t, el = AT.el, M = AT.M;
  var STR = {
    en: {
      "tr.h": "Translate the design",
      "tr.hint": "Makes a copy in the other language, translated on this device: the text never leaves it. The original stays as it is.",
      "tr.toEl": "Make a Greek copy", "tr.toEn": "Make an English copy",
      "tr.none": "This design has no words to translate.",
      "tr.ask": "Translating needs orOS's translation files for this direction once: about {mb} MB, kept on this device. Download them now?",
      "tr.get": "Downloading the translation files… {p}%",
      "tr.working": "Translating {i} of {n}…",
      "tr.done": "Translated {n} texts into a new copy.",
      "tr.check": "Longer words may no longer fit: Check the design shows where.",
      "tr.fail": "Could not translate: {why}",
      "tr.unsupported": "This browser cannot run the translation engine.",
      "tr.yes": "Download", "tr.stop": "Stop"
    },
    el: {
      "tr.h": "Μετάφραση σχεδίου",
      "tr.hint": "Φτιάχνει αντίγραφο στην άλλη γλώσσα, μεταφρασμένο σε αυτή τη συσκευή: το κείμενο δεν φεύγει από αυτήν. Το αρχικό μένει όπως είναι.",
      "tr.toEl": "Φτιάξε ελληνικό αντίγραφο", "tr.toEn": "Φτιάξε αγγλικό αντίγραφο",
      "tr.none": "Αυτό το σχέδιο δεν έχει λέξεις για μετάφραση.",
      "tr.ask": "Η μετάφραση θέλει μία φορά τα αρχεία μετάφρασης του orOS για αυτή την κατεύθυνση: περίπου {mb} MB, μένουν σε αυτή τη συσκευή. Να κατέβουν τώρα;",
      "tr.get": "Κατεβαίνουν τα αρχεία μετάφρασης… {p}%",
      "tr.working": "Μετάφραση {i} από {n}…",
      "tr.done": "Μεταφράστηκαν {n} κείμενα σε νέο αντίγραφο.",
      "tr.check": "Μεγαλύτερες λέξεις μπορεί να μη χωράνε πια: ο Έλεγχος σχεδίου δείχνει πού.",
      "tr.fail": "Δεν έγινε η μετάφραση: {why}",
      "tr.unsupported": "Αυτός ο browser δεν μπορεί να τρέξει τη μηχανή μετάφρασης.",
      "tr.yes": "Λήψη", "tr.stop": "Διακοπή"
    }
  };
  AT.addStrings(STR);

  var engP = null;
  function engine() {
    if (root.OrosTranslate) return Promise.resolve(root.OrosTranslate);
    if (!engP) {
      var v = (document.querySelector('script[src*="translate.js?v="]') || {}).src || "", m = v.match(/[?&]v=([^&#]+)/);
      engP = new Promise(function (ok, fail) {
        var s = document.createElement("script");
        s.src = "../translate/engine.js" + (m ? "?v=" + m[1] : "");
        s.onload = function () { if (root.OrosTranslate) ok(root.OrosTranslate); else fail(new Error("engine-load")); };
        s.onerror = function () { fail(new Error("engine-load")); };
        document.head.appendChild(s);
      });
      engP.catch(function () { engP = null; });
    }
    return engP;
  }
  function why(e) { return e && e.code === "unsupported" ? t("tr.unsupported") : String(e && (e.code || e.message) || e || "").slice(0, 120); }

  // in place on a copy of doc (o.signal, o.status(text)) → n texts changed
  function translateDoc(doc, to, o) {
    o = o || {};
    var from = other(to), sg = segments(doc);
    if (!sg.segs.length) return Promise.resolve(0);
    var status = o.status || function () {};
    return engine().then(function (E) {
      return E.status(from, to).then(function (st) {
        if (st.ok) return E;
        return (o.ask ? o.ask(st.mb) : Promise.resolve(true)).then(function (yes) {
          if (!yes) { var e = new Error("cancelled"); e.code = "cancelled"; throw e; }
          return E.install(from, to, {
            progress: function (f) { status(t("tr.get", { p: Math.round((f || 0) * 100) })); },
            cancelled: function () { return !!(o.signal && o.signal.aborted); }
          }).then(function () { return E; });
        });
      });
    }).then(function (E) {
      return E.translateMany(sg.segs, {
        from: from, to: to, engine: "bergamot",
        progress: function (d, n) { status(t("tr.working", { i: d, n: n })); },
        cancelled: function () { return !!(o.signal && o.signal.aborted); }
      });
    }).then(function (res) {
      var nw = Date.now();
      return apply(doc, sg, res.map(function (r) { return r && r.text; }), {
        textHeight: function (it) { var n = M.normItem(it); return n && root.AtelierAX ? root.AtelierAX.textHeight(n) : it.h; },
        touch: function (it) { M.touch(it, nw); }
      });
    });
  }

  function askMb(mb) {
    return new Promise(function (resolve) {
      var yes = false;
      AT.openDialog(t("tr.h"), function (body, close) {
        body.appendChild(el("p", "", t("tr.ask", { mb: mb })));
        var act = el("div", "dlg-actions");
        var n = el("button", "btn", t("btn.cancel")); n.type = "button"; n.addEventListener("click", close);
        var y = el("button", "btn primary", t("tr.yes")); y.type = "button"; y.addEventListener("click", function () { yes = true; close(); });
        act.appendChild(n); act.appendChild(y); body.appendChild(act);
        AT.$("dlg").addEventListener("close", function () { resolve(yes); }, { once: true });
      });
    });
  }

  function makeCopy(to) {
    var src = AT.doc;
    if (!src) return;
    var copy = JSON.parse(JSON.stringify(src));
    var ctl = new AbortController(), stat = null, done = false;
    function openStatus() {
      AT.openDialog(t("tr.h"), function (body, close) {
        stat = el("p", "hint", "…");
        body.appendChild(stat);
        var act = el("div", "dlg-actions"), b = el("button", "btn", t("tr.stop"));
        b.type = "button"; b.addEventListener("click", function () { ctl.abort(); close(); });
        act.appendChild(b); body.appendChild(act);
        AT.$("dlg").addEventListener("close", function () { if (!done) ctl.abort(); }, { once: true });
      });
    }
    var asked = false;
    translateDoc(copy, to, {
      signal: ctl.signal,
      ask: function (mb) { asked = true; return askMb(mb).then(function (y) { if (y) openStatus(); return y; }); },
      status: function (s) { if (!stat && !asked) openStatus(); if (stat) stat.textContent = s; }
    }).then(function (n) {
      done = true;
      if (AT.$("dlg").open) AT.$("dlg").close();
      if (!n) { AT.toast(t("tr.none")); return; }
      copy.name = nameFor(AT.docTitle(src), to);
      var ids = AT.addCopies([copy], src.id);
      if (ids[0]) AT.openDoc(ids[0]);
      AT.toast(t("tr.done", { n: n }) + " " + t("tr.check"));
    }, function (e) {
      done = true;
      if (AT.$("dlg").open) AT.$("dlg").close();
      if (e && e.code === "cancelled") return;
      AT.toast(t("tr.fail", { why: why(e) }));
    });
  }

  function section(body, sec) {
    var doc = AT.doc;
    if (!doc) return;
    var s = sec(t("tr.h"));
    s.appendChild(el("p", "hint", t("tr.hint")));
    var lang = langOf(doc);
    if (!lang) { s.appendChild(el("p", "hint", t("tr.none"))); body.appendChild(s); return; }
    var to = other(lang);
    var b = el("button", "btn small block", t(to === "el" ? "tr.toEl" : "tr.toEn")); b.type = "button";
    b.addEventListener("click", function () { makeCopy(to); });
    s.appendChild(b);
    body.appendChild(s);
  }
  AT.translateDesign = { section: section, translateDoc: translateDoc };
})(typeof window !== "undefined" ? window : this);
