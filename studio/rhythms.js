// ============================================================
// orOS Studio — Rhythms (studio/rhythms.js, BYHAND-1 / MUSIC-RHY)
// ΑΥΤ-4 (Chris 2026-12-21: with no AI the user does everything by
// hand): NULL JSFX's rhythm reference, the same nullfx/rhythms.json the
// Assistant's and orOS Gate's music_rhythms read, as a window of its
// own: find a rhythm by name, style or meter, see its meter, grouping,
// tempo, percussion grooves, Drum Machine kit pattern, bass and strum
// parts, and the band of its style. Read only, beta: every pattern is
// a starting point to check by ear.
// Loaded by studio.js on the first open (Studio size budget).
//   open({ lang, url }) → shows the window (a <dialog>).
//   filter(data, { q, style, meter }) → the matching rhythms (pure).
// Everything from the file goes in as text (textContent); only https
// sources become links. UMD: window.StudioRhythms or module.exports.
// ============================================================
(function (root) {
  "use strict";

  var STR = {
    en: {
      title: "Rhythms", find: "Find a rhythm (name, region)", style: "Style", meter: "Meter", all: "All",
      none: "No rhythm matches.", count: "{n} rhythms", beta: "Beta: every pattern is a starting point to check by ear (NULL JSFX rhythm reference).",
      region: "Region", grouping: "Grouping", tempo: "Tempo", bpm: "{a}–{b} quarter notes per minute", steps: "{n} steps, {p} per beat",
      confidence: "Sources agree", c_high: "well", c_medium: "partly", c_low: "little",
      grooves: "Percussion (NULL Percussion)", kit: "Drum kit (NULL Drum Machine)", parts: "Bass and strum",
      codes: "Steps: . off, x hit, X accent, g ghost, m mute, s slap, l long. Kit: f flam, r roll.",
      band: "The band", instruments: "Instruments", roles: "Who plays what", melody: "Melody", nulljsfx: "With NULL JSFX",
      sources: "Sources", close: "Close", fail: "The rhythm reference could not be read. Check the connection and try again.", back: "All rhythms"
    },
    el: {
      title: "Ρυθμοί", find: "Βρες ρυθμό (όνομα, περιοχή)", style: "Ύφος", meter: "Μέτρο", all: "Όλα",
      none: "Κανένας ρυθμός δεν ταιριάζει.", count: "{n} ρυθμοί", beta: "Δοκιμαστικό: κάθε μοτίβο είναι αφετηρία που ελέγχεται με το αυτί (οδηγός ρυθμών του NULL JSFX).",
      region: "Περιοχή", grouping: "Ομαδοποίηση", tempo: "Τέμπο", bpm: "{a}–{b} τέταρτα το λεπτό", steps: "{n} βήματα, {p} ανά χτύπο",
      confidence: "Συμφωνία πηγών", c_high: "μεγάλη", c_medium: "μερική", c_low: "μικρή",
      grooves: "Κρουστά (NULL Percussion)", kit: "Ντραμς (NULL Drum Machine)", parts: "Μπάσο και πενιά",
      codes: "Βήματα: . παύση, x χτύπημα, X τονισμένο, g αχνό, m σβηστό, s slap, l μακρύ. Ντραμς: f flam, r roll.",
      band: "Η μπάντα", instruments: "Όργανα", roles: "Ποιος παίζει τι", melody: "Μελωδία", nulljsfx: "Με το NULL JSFX",
      sources: "Πηγές", close: "Κλείσιμο", fail: "Ο οδηγός ρυθμών δεν διαβάστηκε. Έλεγξε τη σύνδεση και δοκίμασε ξανά.", back: "Όλοι οι ρυθμοί"
    },
    de: {
      title: "Rhythmen", find: "Einen Rhythmus finden (Name, Region)", style: "Stil", meter: "Takt", all: "Alle",
      none: "Kein Rhythmus passt.", count: "{n} Rhythmen", beta: "Beta: Jedes Muster ist ein Ausgangspunkt, nach Gehör zu prüfen (Rhythmus-Referenz von NULL JSFX).",
      region: "Region", grouping: "Gruppierung", tempo: "Tempo", bpm: "{a}–{b} Viertel pro Minute", steps: "{n} Schritte, {p} pro Schlag",
      confidence: "Quellen stimmen überein", c_high: "gut", c_medium: "teilweise", c_low: "wenig",
      grooves: "Perkussion (NULL Percussion)", kit: "Schlagzeug (NULL Drum Machine)", parts: "Bass und Anschlag",
      codes: "Schritte: . aus, x Schlag, X Akzent, g Ghost, m gedämpft, s Slap, l lang. Kit: f Flam, r Wirbel.",
      band: "Die Band", instruments: "Instrumente", roles: "Wer spielt was", melody: "Melodie", nulljsfx: "Mit NULL JSFX",
      sources: "Quellen", close: "Schließen", fail: "Die Rhythmus-Referenz konnte nicht gelesen werden. Prüfe die Verbindung und versuche es erneut.", back: "Alle Rhythmen"
    }
  };

  function isObj(x) { return !!x && typeof x === "object" && !Array.isArray(x); }
  function fold(x) { return String(x == null ? "" : x).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ς/g, "σ"); }
  function str(x, max) { return typeof x === "string" ? x.slice(0, max || 400) : typeof x === "number" ? String(x) : ""; }

  // The rhythms that match a query, a style and a meter (the same
  // matching as the Assistant's music_rhythms, assistant/core.js).
  function filter(data, o) {
    if (!isObj(data) || !Array.isArray(data.rhythms)) return [];
    o = o || {};
    var q = fold(o.q || "").trim(), st = String(o.style || ""), me = String(o.meter || "");
    return data.rhythms.filter(function (r) {
      if (!isObj(r) || typeof r.id !== "string") return false;
      if (q && [r.id, r.name, r.name_el, r.region].map(fold).join(" | ").indexOf(q) < 0) return false;
      if (st && r.style !== st) return false;
      if (me && String(r.meter || "") !== me) return false;
      return true;
    });
  }
  function meters(data) {
    var seen = {};
    (isObj(data) && Array.isArray(data.rhythms) ? data.rhythms : []).forEach(function (r) { if (isObj(r) && typeof r.meter === "string") seen[r.meter] = 1; });
    return Object.keys(seen).sort(function (a, b) { return parseInt(a, 10) - parseInt(b, 10) || (a < b ? -1 : a > b ? 1 : 0); });
  }

  var data = null, loading = null;
  function load(url) {
    if (data) return Promise.resolve(data);
    if (loading) return loading;
    loading = fetch(url, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (j) {
      if (!isObj(j) || !Array.isArray(j.rhythms) || !isObj(j.styles)) throw new Error("format");
      data = j; loading = null; return j;
    }, function (e) { loading = null; throw e; });
    return loading;
  }

  function open(o) {
    o = o || {};
    var doc = root.document, lang = STR[o.lang] ? o.lang : "en";
    var T = function (k, v) {
      var s = STR[lang][k] || STR.en[k] || k;
      if (v) Object.keys(v).forEach(function (n) { s = s.split("{" + n + "}").join(String(v[n])); });
      return s;
    };
    function el(tag, cls, text) {
      var n = doc.createElement(tag);
      if (cls) n.className = cls;
      if (text != null && text !== "") n.textContent = text;
      return n;
    }
    function nameOf(x) { return str(lang === "el" && x.name_el ? x.name_el : x.name, 120) || str(x.id, 60); }

    var dlg = el("dialog", "wide rh-dlg");
    dlg.setAttribute("aria-labelledby", "rh-title");
    var head = el("div", "dlg-head");
    var h = el("h2", null, T("title")); h.id = "rh-title";
    head.appendChild(h);
    head.appendChild(el("span", "spacer"));
    var x = el("button", "chip", T("close")); x.type = "button";
    x.addEventListener("click", function () { dlg.close(); });
    head.appendChild(x);
    dlg.appendChild(head);
    var body = el("div", "rh-body");
    dlg.appendChild(body);
    doc.body.appendChild(dlg);
    dlg.addEventListener("close", function () { if (dlg.parentNode) dlg.parentNode.removeChild(dlg); });
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");

    var state = { q: "", style: "", meter: "", pick: null };

    function row(dl, k, v) {
      if (!v) return;
      dl.appendChild(el("dt", null, T(k)));
      dl.appendChild(el("dd", null, v));
    }
    function grid(title, tracks) {
      if (!isObj(tracks) || !Object.keys(tracks).length) return null;
      var box = el("div", "rh-grid");
      box.appendChild(el("h3", null, title));
      var w = 0;
      Object.keys(tracks).forEach(function (k) { w = Math.max(w, k.length); });
      var pre = el("pre", "rh-steps", Object.keys(tracks).slice(0, 24).map(function (k) {
        return (k.replace(/_/g, " ") + "            ").slice(0, w + 2) + str(tracks[k], 64);
      }).join("\n"));
      box.appendChild(pre);
      return box;
    }

    function drawOne(r) {
      body.textContent = "";
      var back = el("button", "link-btn", "‹ " + T("back")); back.type = "button";
      back.addEventListener("click", function () { state.pick = null; draw(); });
      body.appendChild(back);
      body.appendChild(el("h2", "rh-name", nameOf(r)));
      var dl = el("dl", "rh-facts");
      row(dl, "region", str(r.region));
      row(dl, "meter", str(r.meter, 40));
      row(dl, "grouping", str(r.grouping, 60));
      if (Array.isArray(r.tempo) && r.tempo.length === 2) row(dl, "tempo", T("bpm", { a: +r.tempo[0] || 0, b: +r.tempo[1] || 0 }));
      if (r.confidence && STR.en["c_" + r.confidence]) row(dl, "confidence", T("c_" + r.confidence));
      body.appendChild(dl);
      if (r.steps) body.appendChild(el("p", "hint small", T("steps", { n: +r.steps || 0, p: +r.steps_per_beat || 4 })));
      if (r.note) body.appendChild(el("p", "hint small", str(r.note)));
      [grid(T("grooves"), r.tracks), grid(T("kit"), r.kit), grid(T("parts"), r.parts)].forEach(function (g) { if (g) body.appendChild(g); });
      body.appendChild(el("p", "hint small", T("codes")));
      var s = data.styles && isObj(data.styles[r.style]) ? data.styles[r.style] : null;
      if (s) {
        body.appendChild(el("h3", null, T("band") + ": " + nameOf(s)));
        var bl = el("dl", "rh-facts");
        if (Array.isArray(s.instruments)) row(bl, "instruments", s.instruments.slice(0, 20).map(function (i) { return str(i, 120); }).join(" · "));
        row(bl, "roles", str(s.roles, 1200));
        row(bl, "melody", str(s.melody, 1200));
        row(bl, "nulljsfx", str(s.null_jsfx, 1200));
        body.appendChild(bl);
      }
      var src = [].concat(Array.isArray(r.sources) ? r.sources : [], s && Array.isArray(s.sources) ? s.sources : [])
        .filter(function (u) { return typeof u === "string"; });
      if (src.length) {
        body.appendChild(el("h3", null, T("sources")));
        var ul = el("ul", "rh-src");
        src.slice(0, 20).forEach(function (u) {
          var li = el("li");
          if (/^https:\/\/[^\s"'<>\\]+$/.test(u)) {
            var a = el("a", null, u.replace(/^https:\/\//, "").slice(0, 90));
            a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer";
            li.appendChild(a);
          } else li.textContent = u.slice(0, 160);
          ul.appendChild(li);
        });
        body.appendChild(ul);
      }
      body.appendChild(el("p", "hint small", T("beta")));
    }

    function draw() {
      if (state.pick) { drawOne(state.pick); return; }
      body.textContent = "";
      var bar = el("div", "rh-bar");
      var q = el("input"); q.type = "search"; q.id = "rh-q"; q.placeholder = T("find"); q.setAttribute("aria-label", T("find")); q.value = state.q;
      bar.appendChild(q);
      function sel(id, label, opts, cur) {
        var s = el("select"); s.id = id; s.setAttribute("aria-label", label);
        var a = el("option", null, label + ": " + T("all")); a.value = ""; s.appendChild(a);
        opts.forEach(function (p) { var op = el("option", null, p[1]); op.value = p[0]; if (p[0] === cur) op.selected = true; s.appendChild(op); });
        bar.appendChild(s);
        return s;
      }
      var st = sel("rh-style", T("style"), Object.keys(data.styles).map(function (k) { return [k, nameOf(data.styles[k] || {})]; }), state.style);
      var me = sel("rh-meter", T("meter"), meters(data).map(function (m) { return [m, m]; }), state.meter);
      body.appendChild(bar);
      var info = el("p", "hint small");
      info.setAttribute("role", "status");
      body.appendChild(info);
      var list = el("ul", "rh-list");
      body.appendChild(list);
      function fill() {
        list.textContent = "";
        var hits = filter(data, state);
        info.textContent = hits.length ? T("count", { n: hits.length }) : T("none");
        hits.forEach(function (r) {
          var li = el("li");
          var b = el("button", "rh-item"); b.type = "button";
          b.appendChild(el("strong", null, nameOf(r)));
          b.appendChild(el("span", "hint small", [str(r.meter, 40), str(r.grouping, 60), Array.isArray(r.tempo) ? (+r.tempo[0] || 0) + "–" + (+r.tempo[1] || 0) : ""].filter(Boolean).join(" · ")));
          b.addEventListener("click", function () { state.pick = r; draw(); });
          li.appendChild(b);
          list.appendChild(li);
        });
      }
      q.addEventListener("input", function () { state.q = q.value.slice(0, 80); fill(); });
      st.addEventListener("change", function () { state.style = st.value; fill(); });
      me.addEventListener("change", function () { state.meter = me.value; fill(); });
      fill();
      body.appendChild(el("p", "hint small", T("beta")));
      try { q.focus(); } catch (e) {}
    }

    body.appendChild(el("p", "hint", "…"));
    load(o.url || "nullfx/rhythms.json").then(draw, function () {
      body.textContent = "";
      body.appendChild(el("p", "hint", T("fail")));
    });
    return dlg;
  }

  var api = { open: open, filter: filter, meters: meters, STR: STR };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.StudioRhythms = api;
})(typeof window !== "undefined" ? window : this);
