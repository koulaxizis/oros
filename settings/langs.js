// ============================================================
// orOS Settings › Language & search › Languages for your texts
// (settings/langs.js, LANG-DL wave Λ1)
// orOS speaks English and Greek; here a person adds another language
// for what works on text: translation and a reading voice now, spell
// checking, text recognition, keyboards and emoji names in the next
// waves. One button per language brings everything it has; "Choose"
// lets the person untick a part first. Nothing downloads by itself.
// The list is ../langs.js (the oros-models catalogue). Loaded by
// settings/settings.js the first time Language & search opens
// (Settings size budget). Nothing from the catalogue is inserted as
// HTML: textContent only. Strings used only here are added to
// SettingsCore's tables on load.
// ============================================================
(function () {
  "use strict";

  var STR = {
    en: {
      "lg.hint": "orOS always has English and Greek. Add another language and orOS can work with texts in it on this device: translation, spell checking in Writer, text recognition in Scanner & PDF the on-screen keyboard and Typing Tutor, emoji search and, where there is a voice, reading aloud. Nothing is downloaded until you ask, and each file is checked before it is kept.",
      "lg.find": "Find a language",
      "lg.find.ph": "Italian, Italiano, it…",
      "lg.mine": "On this device",
      "lg.more": "More languages",
      "lg.none": "No language matches.",
      "lg.fail": "The list of languages could not be read. It needs the internet once; check the connection and open Language & search again.",
      "lg.add": "Add ({mb})",
      "lg.addRest": "Add the rest ({mb})",
      "lg.remove": "Remove",
      "lg.removeSure": "Remove it",
      "lg.choose": "Choose",
      "lg.chooseHide": "Close",
      "lg.stop": "Stop",
      "lg.busy": "Downloading {name}: {pct}%",
      "lg.part.translate": "Translation",
      "lg.part.voice": "Reading voice",
      "lg.part.spell": "Spell checking",
      "lg.part.ocr": "Text recognition",
      "lg.part.keyboard": "Keyboard",
      "lg.part.keyboardOsk": "On-screen keyboard",
      "lg.part.emoji": "Emoji names",
      "lg.part.size": "{name} {mb}",
      "lg.part.have": "{name} ✓",
      "lg.part.licence": "{name}: {source}, licence {licence}",
      "lg.voice.later": "Reading voice: not in this version of orOS yet",
      "lg.state.all": "Everything on this device",
      "lg.state.some": "Partly on this device",
      "lg.trEl": "Translation also brings Greek ↔ English when it is missing, so Greek ↔ {name} works without internet.",
      "lg.fail.download": "Something could not be downloaded. Check the connection and try again: what arrived is kept.",
      "lg.fail.hash": "A file did not arrive whole, so it was not kept. Try again.",
      "lg.fail.quota": "The device ran out of space. Free some space and try again.",
      "lg.fail.cancelled": "Stopped. What arrived is kept.",
      "lg.call": "Would you like orOS itself (menus, buttons, help) in another language? That is the work of volunteers: see Help translate below."
    },
    el: {
      "lg.hint": "Το orOS έχει πάντα αγγλικά και ελληνικά. Πρόσθεσε μια άλλη γλώσσα και το orOS δουλεύει κείμενα σε αυτήν στη συσκευή: μετάφραση, ορθογράφο στον Writer, αναγνώριση κειμένου στο Scanner & PDF το πληκτρολόγιο οθόνης και το Typing Tutor, αναζήτηση emoji και, όπου υπάρχει φωνή, ανάγνωση φωναχτά. Τίποτα δεν κατεβαίνει αν δεν το ζητήσεις, και κάθε αρχείο ελέγχεται πριν κρατηθεί.",
      "lg.find": "Βρες γλώσσα",
      "lg.find.ph": "Ιταλικά, Italiano, it…",
      "lg.mine": "Σε αυτή τη συσκευή",
      "lg.more": "Περισσότερες γλώσσες",
      "lg.none": "Καμία γλώσσα δεν ταιριάζει.",
      "lg.fail": "Η λίστα των γλωσσών δεν διαβάστηκε. Θέλει internet μία φορά· έλεγξε τη σύνδεση και άνοιξε ξανά το Γλώσσα & αναζήτηση.",
      "lg.add": "Προσθήκη ({mb})",
      "lg.addRest": "Πρόσθεσε τα υπόλοιπα ({mb})",
      "lg.remove": "Αφαίρεση",
      "lg.removeSure": "Αφαίρεσέ τη",
      "lg.choose": "Επιλογή",
      "lg.chooseHide": "Κλείσιμο",
      "lg.stop": "Διακοπή",
      "lg.busy": "Κατεβαίνουν τα {name}: {pct}%",
      "lg.part.translate": "Μετάφραση",
      "lg.part.voice": "Φωνή ανάγνωσης",
      "lg.part.spell": "Ορθογράφος",
      "lg.part.ocr": "Αναγνώριση κειμένου",
      "lg.part.keyboard": "Πληκτρολόγιο",
      "lg.part.keyboardOsk": "Πληκτρολόγιο οθόνης",
      "lg.part.emoji": "Ονόματα emoji",
      "lg.part.size": "{name} {mb}",
      "lg.part.have": "{name} ✓",
      "lg.part.licence": "{name}: {source}, άδεια {licence}",
      "lg.voice.later": "Φωνή ανάγνωσης: όχι ακόμη σε αυτή την έκδοση του orOS",
      "lg.state.all": "Όλα στη συσκευή",
      "lg.state.some": "Μέρος στη συσκευή",
      "lg.trEl": "Η μετάφραση φέρνει και ελληνικά ↔ αγγλικά αν λείπουν, ώστε ελληνικά ↔ {name} να δουλεύουν χωρίς internet.",
      "lg.fail.download": "Κάτι δεν κατέβηκε. Έλεγξε τη σύνδεση και δοκίμασε ξανά: ό,τι ήρθε κρατιέται.",
      "lg.fail.hash": "Ένα αρχείο δεν ήρθε ολόκληρο, γι' αυτό δεν κρατήθηκε. Δοκίμασε ξανά.",
      "lg.fail.quota": "Η συσκευή γέμισε. Ελευθέρωσε χώρο και δοκίμασε ξανά.",
      "lg.fail.cancelled": "Σταμάτησε. Ό,τι ήρθε κρατιέται.",
      "lg.call": "Θα ήθελες το ίδιο το orOS (μενού, κουμπιά, βοήθεια) σε άλλη γλώσσα; Αυτό το κάνουν εθελοντές: δες το Βοήθεια στη μετάφραση πιο κάτω."
    }
  };
  var C0 = window.SettingsCore;
  if (C0 && C0.STRINGS) {
    ["en", "el"].forEach(function (l) {
      Object.keys(STR[l]).forEach(function (k) { if (!(k in C0.STRINGS[l])) C0.STRINGS[l][k] = STR[l][k]; });
    });
  }

  // Module state (memory only).
  var st = { L: null, list: null, failed: false, loading: false, status: {}, q: "", open: {}, pick: {},
             busy: "", pct: 0, stop: false, msg: "", msgFor: "" };
  // A keyboard with no Typing Tutor course (Arabic, Polish) is the
  // on-screen keyboard only.
  function partName(t, lang, k) {
    return t(k === "keyboard" && lang.parts.keyboard && lang.parts.keyboard.typing === false ? "lg.part.keyboardOsk" : "lg.part." + k);
  }
  // "12 MB", or "40 KB" for the small parts (keyboards, emoji names)
  function mb(n) { n = n || 0; return n < 1e6 ? Math.max(1, Math.round(n / 1e3)) + " KB" : Math.round(n / 1e6) + " MB"; }

  function load(ctx) {
    if (st.list || st.loading) return;
    st.loading = true; st.failed = false;
    ctx.loadScript("../langs.js").then(function () {
      st.L = window.OrosLangs;
      return st.L.load();
    }).then(function (list) {
      st.list = list;
      // what is on the device (also what Text Tools or Read aloud downloaded before)
      return Promise.all(list.map(function (l) { return refresh(l); }));
    }).then(null, function () { st.failed = true; }).then(function () { st.loading = false; ctx.render(); });
  }
  function refresh(lang) {
    return st.L.status(lang).then(function (s) { st.status[lang.code] = s; }, function () {});
  }
  function partsOf(lang) { return st.L.PARTS.filter(function (k) { return lang.parts[k]; }); }
  function missing(lang) {
    var s = st.status[lang.code] || {};
    return partsOf(lang).filter(function (k) { return !(s[k] && (s[k].have || s[k].none)); });
  }
  function had(lang) {
    var s = st.status[lang.code] || {};
    return partsOf(lang).filter(function (k) { return s[k] && s[k].have; });
  }
  function picked(lang) {
    var p = st.pick[lang.code];
    return missing(lang).filter(function (k) { return !p || p[k] !== false; });
  }

  function add(ctx, lang) {
    var parts = picked(lang);
    if (!parts.length) return;
    st.busy = lang.code; st.pct = 0; st.stop = false; st.msg = ""; st.msgFor = "";
    ctx.render();
    var last = 0;
    st.L.add(lang, parts, {
      ui: ctx.LANG,
      progress: function (f) {
        st.pct = Math.floor(f * 100);
        var b = document.querySelector("[data-k=lg-progress]");
        if (b) { b.value = st.pct; b.setAttribute("aria-valuetext", st.pct + "%"); }
        if (Date.now() - last > 1500) { last = Date.now(); var line = document.querySelector("[data-k=lg-busy]"); if (line) line.textContent = ctx.t("lg.busy", { name: nameOf(ctx, lang), pct: st.pct }); }
      },
      cancelled: function () { return st.stop; }
    }).then(null, function (e) {
      var c = e && e.code;
      st.msg = ctx.t("lg.fail." + (c === "hash" || c === "quota" || c === "cancelled" ? c : "download"));
      st.msgFor = lang.code;
    }).then(function () { return refresh(lang); }).then(tellShell).then(function () {
      st.busy = ""; st.open[lang.code] = false; delete st.pick[lang.code]; ctx.render();
    });
  }
  function remove(ctx, lang) {
    st.busy = lang.code; st.pct = -1; st.msg = "";
    ctx.render();
    st.L.remove(lang, had(lang)).then(null, function () {}).then(function () { return refresh(lang); }).then(tellShell).then(function () {
      st.busy = ""; ctx.render();
    });
  }
  // The on-screen keyboard and the emoji picker live in the shell: they
  // take the keyboards and emoji names chosen now (Λ3).
  function tellShell() {
    var w = null;
    try { w = window.parent && window.parent !== window ? window.parent : null; } catch (e) {}
    if (!w) return null;
    var jobs = [];
    ["orosOsk", "orosEmoji"].forEach(function (n) {
      try { if (w[n] && typeof w[n].reload === "function") jobs.push(Promise.resolve(w[n].reload()).then(null, function () {})); } catch (e) {}
    });
    return Promise.all(jobs);
  }
  // in running text: Greek writes language names in small letters
  function nameOf(ctx, lang) { return ctx.LANG === "el" ? lang.name.el.toLocaleLowerCase("el") : lang.name.en; }
  function sortName(ctx, lang) { return ctx.LANG === "el" ? lang.name.el : lang.name.en; }

  function partLine(ctx, lang) {
    var t = ctx.t, s = st.status[lang.code] || {}, bits = [];
    partsOf(lang).forEach(function (k) {
      var nm = partName(t, lang, k), x = s[k];
      if (x && x.none) bits.push(t("lg.voice.later"));
      else bits.push(x && x.have ? t("lg.part.have", { name: nm }) : t("lg.part.size", { name: nm, mb: mb(lang.parts[k].bytes) }));
    });
    return bits.join(" · ");
  }

  function langRow(host, ctx, lang) {
    var t = ctx.t, el = ctx.el, have = had(lang), miss = missing(lang), ctl = null;
    var stateTxt = have.length ? (miss.length ? t("lg.state.some") : t("lg.state.all")) + ". " : "";
    if (!st.busy) {
      var btns = [];
      if (miss.length) {
        var size = mb(st.L.bytes(lang, picked(lang)));
        var a = ctx.button(t(have.length ? "lg.addRest" : "lg.add", { mb: size }), "lg-add-" + lang.code, function () { add(ctx, lang); });
        if (!picked(lang).length) a.disabled = true;
        btns.push(a);
        if (miss.length > 1) btns.push(ctx.button(t(st.open[lang.code] ? "lg.chooseHide" : "lg.choose"), "lg-choose-" + lang.code, function () {
          st.open[lang.code] = !st.open[lang.code]; ctx.render();
        }));
      }
      if (have.length) btns.push(ctx.confirmBtn(t("lg.remove"), t("lg.removeSure"), "lg-remove-" + lang.code, function () { remove(ctx, lang); }, "danger"));
      ctl = ctx.actions.apply(null, btns);
    }
    var r = ctx.row(st.L.label(lang, ctx.LANG), ctl, { hint: stateTxt + partLine(ctx, lang) });
    r.setAttribute("lang", lang.code);
    if (st.open[lang.code] && !st.busy) {
      var box = el("div", "checks");
      miss.forEach(function (k) {
        var lab = el("label", "check"), cb = el("input");
        cb.type = "checkbox";
        cb.checked = !(st.pick[lang.code] && st.pick[lang.code][k] === false);
        cb.setAttribute("data-k", "lg-pick-" + lang.code + "-" + k);
        cb.addEventListener("change", function () {
          (st.pick[lang.code] = st.pick[lang.code] || {})[k] = cb.checked;
          ctx.render();
        });
        lab.appendChild(cb);
        lab.appendChild(el("span", null, t("lg.part.size", { name: partName(t, lang, k), mb: mb(lang.parts[k].bytes) })));
        box.appendChild(lab);
      });
      r.appendChild(box);
      var info = el("div", "hint");
      partsOf(lang).forEach(function (k) {
        var p = lang.parts[k];
        if (p.source || p.licence) info.appendChild(el("div", null, t("lg.part.licence", { name: partName(t, lang, k), source: p.source || "—", licence: p.licence || "—" })));
      });
      if (lang.parts.translate && ctx.LANG === "el") info.appendChild(el("div", null, t("lg.trEl", { name: nameOf(ctx, lang) })));
      r.appendChild(info);
    }
    if (st.busy === lang.code && st.pct >= 0) {
      var line = el("p", "hint", t("lg.busy", { name: nameOf(ctx, lang), pct: st.pct }));
      line.setAttribute("role", "status");
      line.setAttribute("data-k", "lg-busy");
      var pr = el("progress");
      pr.max = 100; pr.value = st.pct; pr.setAttribute("data-k", "lg-progress");
      pr.setAttribute("aria-label", t("lg.busy", { name: nameOf(ctx, lang), pct: st.pct }));
      r.appendChild(line); r.appendChild(pr);
      r.appendChild(ctx.actions(ctx.button(t("lg.stop"), "lg-stop", function () { st.stop = true; })));
    }
    if (st.msg && st.msgFor === lang.code) {
      var m = el("p", "hint warn", st.msg);
      m.setAttribute("role", "alert");
      r.appendChild(m);
    }
    host.appendChild(r);
  }

  function draw(host, ctx) {
    var t = ctx.t, el = ctx.el;
    var c = ctx.card(t("lg.title"), "device");
    c.setAttribute("data-k", "lg");
    c.appendChild(el("p", "hint", t("lg.hint")));
    host.appendChild(c);
    if (!st.list) {
      c.appendChild(el("p", "hint", t(st.failed ? "lg.fail" : "lg.loading")));
      if (!st.loading && !st.failed) load(ctx);
      return;
    }
    var q = el("input", "rp-q");
    q.type = "search"; q.id = "f-lg-q"; q.value = st.q; q.placeholder = t("lg.find.ph");
    q.autocomplete = "off"; q.setAttribute("data-k", "lg-q"); q.setAttribute("aria-label", t("lg.find"));
    q.addEventListener("input", function () {
      st.q = q.value;
      ctx.render();
      var again = document.getElementById("f-lg-q");
      if (again) { again.focus(); try { again.setSelectionRange(again.value.length, again.value.length); } catch (e) {} }
    });
    c.appendChild(q);
    var mine = st.L.mine(), shown = st.list.filter(function (l) { return st.L.matches(l, st.q); });
    var a = shown.filter(function (l) { return mine[l.code] || had(l).length; });
    var b = shown.filter(function (l) { return a.indexOf(l) === -1; });
    // the order of the person's language
    var coll = typeof Intl !== "undefined" && Intl.Collator ? new Intl.Collator(ctx.LANG).compare : function (x, y) { return x < y ? -1 : x > y ? 1 : 0; };
    function byName(x, y) { return coll(sortName(ctx, x), sortName(ctx, y)); }
    a.sort(byName); b.sort(byName);
    if (a.length) {
      c.appendChild(el("h4", null, t("lg.mine")));
      a.forEach(function (l) { langRow(c, ctx, l); });
    }
    if (b.length) {
      if (a.length) c.appendChild(el("h4", null, t("lg.more")));
      b.forEach(function (l) { langRow(c, ctx, l); });
    }
    if (!shown.length) c.appendChild(el("p", "hint", t("lg.none")));
    c.appendChild(el("p", "hint", t("lg.call")));
  }

  window.SettingsLangs = { draw: draw, STRINGS: STR, _st: st };
})();
