// ============================================================
// orOS Atelier — chat.js: Ask Atelier (ASK-1, the Canva-level plan
// wave 4, part B2)
// The AI tab's first box: say what should change in the open design
// ("make the title bigger and the background navy", "a story size
// copy", "replace 2025 with 2026") and the AI set up in the Assistant
// app answers with the same commands the Assistant uses through orOS
// Gate (atelier/commands.js: a fixed catalog, never code), so the two
// can do exactly the same. Atelier checks them (commands.js check),
// applies them with assist.js (one step: the toast's Undo, or the
// Undo in the answer, brings the design back) and shows what changed.
//   - sent to the AI: the request, the last few turns, the open
//     design's outline (commands.js outline: sizes, texts, colours,
//     fonts, file names; no pictures) and which elements are selected;
//     the request goes from this device to the provider the person
//     chose, like every other AI box in Atelier
//   - a refused command list is sent back once with the reason, so
//     the model can correct it; delete is never taken from the chat
//     (a design is deleted by hand)
// Pure part (prompt, parse) is unit-tested; the panel needs a browser.
// Exposes window.AtelierChat (browser) or module.exports.
// ============================================================
(function (root) {
  "use strict";

  var C = typeof module !== "undefined" && module.exports ? require("./commands.js") : root.AtelierCommands;
  var MAX_TURNS = 4, MAX_SAY = 600;
  var SEL = "Elements are picked with ids (element ids from the design below, comma separated), pages (\"\" all, odd, even, first, last or positions like 2-4,6; 1 = the first page), " +
    "what (\"\" every element but page backgrounds, or text, photo, video, shape, icon, line, table, chart, bg) and has (words in the text or a photo's file name); " +
    "a locked element is moved or removed only when named by id. Lengths are in the design's own unit (px, or mm for print). Leave a field out to keep it as it is.";
  var NO_OPS = ["delete"];

  // the request for the model → { system, user }
  // o: { doc outline, selected: [ids], turns: [{ q, say }], q, lang: "en"|"el", fix: refusal text }
  function prompt(o) {
    var lang = o.lang === "el" ? "Greek" : "English";
    var system = "You change one design in orOS Atelier, a design app, for the person using it. " +
      "Answer with one JSON object only, no other text: {\"say\": \"one or two short sentences to the person, in " + lang + ", saying what you changed or answering their question\", \"steps\": [commands]}. " +
      "Each command is an object {\"op\": name, …fields}. Use only these commands and fields; steps is [] when nothing should change (a question, or something these commands cannot do: then say so). " +
      "Never delete the design. Keep what the person did not ask to change. Write new texts in the language the person writes in.\n" +
      SEL + "\n" + C.GUIDE;
    var parts = [];
    (o.turns || []).slice(-MAX_TURNS).forEach(function (tn) { parts.push("Earlier request: " + tn.q + "\nYour answer then: " + tn.say); });
    parts.push("The design now (JSON):\n" + JSON.stringify(o.doc));
    if (o.selected && o.selected.length) parts.push("Selected elements (\"this\", \"it\"): " + o.selected.join(", "));
    parts.push("Request: " + o.q);
    if (o.fix) parts.push("Your last commands were refused: " + o.fix + ". Send the corrected JSON.");
    return { system: system, user: parts.join("\n\n") };
  }

  // the model's answer → { say, steps } (checked) | { say, err }
  function parse(answer, firstJson) {
    var j = firstJson(answer);
    if (!j || typeof j !== "object") return { say: "", err: "the answer was not the JSON object asked for" };
    var say = typeof j.say === "string" ? j.say.replace(/\s+/g, " ").trim().slice(0, MAX_SAY) : "";
    var list = Array.isArray(j.steps) ? j.steps : [];
    if (!list.length) return { say: say, steps: [] };
    var bad = list.filter(function (s) { return s && NO_OPS.indexOf(s.op) >= 0; });
    if (bad.length) return { say: say, err: "delete is not allowed here" };
    var chk = C.check(list);
    if (!chk.ok) return { say: say, err: chk.err };
    return { say: say, steps: chk.steps };
  }

  var api = { prompt: prompt, parse: parse, MAX_TURNS: MAX_TURNS };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  root.AtelierChat = api;

  // ---------- the panel (browser) ----------
  var AT = root.AT;
  if (!AT || !C) return;
  var t = AT.t, el = AT.el;
  var STR = {
    en: {
      "ask.h": "Ask Atelier",
      "ask.hint": "Say what should change in this design, in your own words. The AI you chose in the Assistant does it, and Undo takes it back.",
      "ask.ph": "e.g. make the title bigger and the background navy",
      "ask.go": "Do it", "ask.stop": "Stop", "ask.asking": "Asking {name}…",
      "ask.sent": "This request and the design's texts, colours and sizes (no pictures) go to {name}, straight from this device.",
      "ask.n": "{n} changes", "ask.n1": "1 change", "ask.n0": "Nothing changed.",
      "ask.bad": "The AI's answer could not be used. Try saying it another way.",
      "ask.undo": "Undo", "ask.undone": "Undone", "ask.clear": "Clear the conversation",
      "ask.you": "You", "ask.ai": "Atelier",
      "ask.ex1": "Make the title bigger", "ask.ex2": "Put the brand colours on", "ask.ex3": "Add a story size copy"
    },
    el: {
      "ask.h": "Ζήτα από το Ατελιέ",
      "ask.hint": "Γράψε με δικά σου λόγια τι να αλλάξει σε αυτό το σχέδιο. Το κάνει το AI που διάλεξες στον Βοηθό και η Αναίρεση το παίρνει πίσω.",
      "ask.ph": "π.χ. κάνε τον τίτλο μεγαλύτερο και το φόντο σκούρο μπλε",
      "ask.go": "Κάν' το", "ask.stop": "Διακοπή", "ask.asking": "Ρωτάω το {name}…",
      "ask.sent": "Το αίτημα και τα κείμενα, τα χρώματα και τα μεγέθη του σχεδίου (όχι οι εικόνες) πάνε στο {name}, κατευθείαν από αυτή τη συσκευή.",
      "ask.n": "{n} αλλαγές", "ask.n1": "1 αλλαγή", "ask.n0": "Δεν άλλαξε τίποτα.",
      "ask.bad": "Η απάντηση του AI δεν μπόρεσε να χρησιμοποιηθεί. Δοκίμασε να το πεις αλλιώς.",
      "ask.undo": "Αναίρεση", "ask.undone": "Αναιρέθηκε", "ask.clear": "Καθαρισμός συζήτησης",
      "ask.you": "Εσύ", "ask.ai": "Ατελιέ",
      "ask.ex1": "Κάνε τον τίτλο μεγαλύτερο", "ask.ex2": "Βάλε τα χρώματα της επωνυμίας", "ask.ex3": "Πρόσθεσε αντίγραφο σε μέγεθος story"
    }
  };
  AT.addStrings(STR);
  var AIT = root.AtelierAIText;

  // one conversation per design, this session only
  var talks = {}, draft = "", st = { busy: false, ctl: null, doc: null, name: "" };
  function talk(id) { return talks[id] || (talks[id] = []); }
  function selected() { return AT.ed && AT.ed.sel ? AT.ed.sel.slice(0, 20) : []; }

  function ask(q) {
    var doc = AT.doc;
    if (!doc || st.busy || !q) return;
    AT.ai.need(function (cf) {
      if (!AT.doc || AT.doc.id !== doc.id) return;
      var my = new AbortController(), list = talk(doc.id);
      var turn = { q: q, say: "", n: -1, tok: "", err: "" };
      list.push(turn);
      st = { busy: true, ctl: my, doc: doc.id, name: cf.name };
      draft = "";
      AT.renderDrawer();
      var base = { doc: C.outline(AT.doc, null), selected: selected(), turns: list.slice(0, -1).filter(function (x) { return x.say; }), q: q, lang: AT.LANG };
      function once(fix) {
        var p = prompt(Object.assign({ fix: fix }, base));
        return AT.ai.ask(cf, p.system, p.user, my.signal, null).then(function (txt) { return parse(txt, AIT.firstJson); });
      }
      once("").then(function (r) { return r.err ? once(r.err) : r; }).then(function (r) {
        if (my.signal.aborted) return;
        turn.say = r.say;
        if (r.err) { turn.err = t("ask.bad"); return; }
        if (!r.steps.length) { turn.n = 0; return; }
        return new Promise(function (done) {
          AT.assist.edit({ key: "", docs: [doc.id], steps: r.steps, onDone: function (rep) {
            if (rep && rep.ok) { turn.n = (rep.n || 0) + (rep.made || 0); turn.tok = rep.tok || ""; }
            else turn.err = t("ask.bad");
            done();
          } });
        });
      }, function (e) {
        if (!my.signal.aborted) turn.err = AT.ai.errText(e, cf);
      }).then(function () {
        if (st.ctl === my) st = { busy: false, ctl: null, doc: null, name: "" };
        if (my.signal.aborted && !turn.say && turn.n < 0) list.splice(list.indexOf(turn), 1);
        AT.renderDrawer();
      });
    });
  }
  function undoTurn(turn) {
    if (!turn.tok) return;
    var tok = turn.tok;
    turn.tok = "";
    turn.undone = true;
    AT.assist.undo({ tok: tok }).then(function () { AT.renderDrawer(); });
  }

  function section(body) {
    var doc = AT.doc;
    if (!doc) return;
    var s = el("div", "pn-sec ch-sec");
    s.appendChild(el("div", "pn-h", t("ask.h")));
    var list = talk(doc.id);
    if (!list.length) s.appendChild(el("p", "hint", t("ask.hint")));
    var log = el("div", "ch-log");
    log.setAttribute("aria-live", "polite");
    list.forEach(function (tn) {
      var me = el("div", "ch-msg ch-me");
      me.appendChild(el("span", "ch-who", t("ask.you")));
      me.appendChild(el("span", "ch-tx", tn.q));
      log.appendChild(me);
      if (!tn.say && !tn.err && tn.n < 0) return;
      var ai = el("div", "ch-msg ch-ai");
      ai.appendChild(el("span", "ch-who", t("ask.ai")));
      if (tn.say) ai.appendChild(el("span", "ch-tx", tn.say));
      if (tn.err) ai.appendChild(el("span", "ch-tx ai-err", tn.err));
      else if (tn.n >= 0) {
        var row = el("span", "ch-n", tn.undone ? t("ask.undone") : tn.n === 1 ? t("ask.n1") : tn.n ? t("ask.n", { n: tn.n }) : t("ask.n0"));
        ai.appendChild(row);
        if (tn.tok) {
          var u = el("button", "btn small", t("ask.undo")); u.type = "button";
          u.addEventListener("click", function () { undoTurn(tn); });
          ai.appendChild(u);
        }
      }
      log.appendChild(ai);
    });
    if (list.length) s.appendChild(log);
    var busy = st.busy && st.doc === doc.id;
    var ta = el("textarea", "inp ai-ta"); ta.rows = 2; ta.maxLength = 1000; ta.placeholder = t("ask.ph"); ta.value = draft;
    ta.setAttribute("aria-label", t("ask.h"));
    ta.disabled = busy;
    ta.addEventListener("input", function () { draft = ta.value; });
    ta.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); go.click(); } });
    s.appendChild(ta);
    if (!list.length) {
      var ex = el("div", "ch-ex");
      ["ask.ex1", "ask.ex2", "ask.ex3"].forEach(function (k) {
        var b = el("button", "chip-btn", t(k)); b.type = "button";
        b.addEventListener("click", function () { ask(t(k)); });
        ex.appendChild(b);
      });
      s.appendChild(ex);
    }
    var row2 = el("div", "ch-row");
    var go = el("button", "btn primary", busy ? t("ask.asking", { name: st.name }) : t("ask.go")); go.type = "button";
    go.disabled = busy;
    go.addEventListener("click", function () { var q = ta.value.trim(); if (!q) { ta.focus(); return; } ask(q); });
    row2.appendChild(go);
    if (busy) {
      var stop = el("button", "btn", t("ask.stop")); stop.type = "button";
      stop.addEventListener("click", function () { if (st.ctl) st.ctl.abort(); });
      row2.appendChild(stop);
    } else if (list.length) {
      var cl = el("button", "btn small", t("ask.clear")); cl.type = "button";
      cl.addEventListener("click", function () { talks[doc.id] = []; AT.renderDrawer(); });
      row2.appendChild(cl);
    }
    s.appendChild(row2);
    var cf = AT.ai.conf && AT.ai.conf();
    if (cf && cf.p && !cf.p.device) s.appendChild(el("p", "hint ai-note", t("ask.sent", { name: cf.name })));
    body.appendChild(s);
    if (busy) return;
    if (document.activeElement === document.body && list.length) setTimeout(function () { ta.focus(); }, 0);
  }
  AT.chat = { section: section, ask: ask };
})(typeof window !== "undefined" ? window : this);
