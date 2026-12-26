// ============================================================
// orOS — commands/bar.js (command bar, shell side, v1.6.0)
// Loaded by shell.js on first use (with commands/core.js and
// calendar/quickadd.js), never at boot. A small bar in the middle of
// the screen, over whatever is open (Ctrl+Alt+Shift+K):
//   1. the command, when the line is one ("New event · Sun 18/10 ·
//      10:00 · Dentist → Calendar"); Enter runs it;
//   2. (1.2.0, Quick window) "Add task: «…»" when the line is no
//      command and To-Do is installed; Enter adds it at once (To-Do
//      writes it and offers Undo). An app whose name is the whole line
//      comes before it;
//   3. the apps whose name matches; Enter opens the first;
//   4. (1.2.0) "In your data": up to DATA_MAX hits of the universal
//      search, only the apps switched on for search on this device;
//   5. "Ask the Assistant: «…»" when the Assistant is installed.
// An answer (calc, unit conversion) is a command row whose Enter copies.
// With the field empty: (1.3.0, Quick window: #quick, #quick-win) "Today": late tasks and
// today's rows of the Today summary (its own apps and switches), at
// most TODAY_MAX, then "All of today"; then the last commands run
// (device-local, newest first); a click puts one back in the field to
// look at before Enter.
// Escape or a click outside closes it. The menu search field shows the
// same command row (shell.js); this bar is the quick way in from an app.
// Text only through textContent; the line is never run.
// window.orosCmdBar.open(host, text?)  host = {
//   lang(), parse(q) → cmd|null, describe(cmd) → {verb, detail},
//   appName(id), apps(q) → [{ id, name }], run(cmd, q), openApp(id),
//   ask: null | function (q), history() → [line], forget(),
//   addTask: null | function (q), data: null | function (q) →
//   Promise<[{ app, title, snippet, open() }]>, today: null |
//   function () → Promise<null | { rows: [{ title, time, text, late,
//   app, open() }], all() }>, closed(acted),
//   full: true = fill the window (the Quick window), caret: true = the
//   caret at the end of text instead of selecting it (1.4.0),
//   voice: null | function () (1.6.0, VCMD-1: a microphone button) }
// closed(true) after a row ran, closed(false) when dismissed.
//
// Prefixes (1.5.0, Π15, Chris 2026-12-22 «Ναι, όπως στο σχέδιο»): a
// first character picks what the bar looks in. It turns into a chip in
// front of the field; Backspace in an empty field (caret at the start)
// takes it away. A prefix whose host part is missing is not offered.
//   /  files: names and tags (host.scoped("files", q), the Files
//      search provider; the menu's "Search in" switch counts)
//   >  settings: Quick settings switches (host.switches(): Enter
//      switches one and the bar stays open), then the Settings find
//      list (host.scoped("settings", q))
//   :  emoji by name, English or Greek (host.emoji(q)); Enter copies
//   @  time in a city or a time zone (host.zones(q)): its time and the
//      difference to this device; Enter copies the line
//   =  calculation (host.parse: the same answer as without the
//      prefix, made explicit); Enter copies
//   ?  help topics (host.scoped("help", q))
// With the field empty and no chip, one hint row shows the prefixes
// (a tap picks one). host.scoped(id, q) → Promise<[{ app, title,
// snippet, open() }]>, host.switches() → [{ id, label, on, toggle() }],
// host.emoji(q) → Promise<[{ e, name }]>, host.zones(q) →
// Promise<[{ label, tz }]>, host.copy(text). The model (prefixOf,
// zoneLine) is unit-tested in node (tests/cmd-prefix.test.js).
// Nothing is stored: the recent commands stay as they were.
// ============================================================
(function (root) {
  "use strict";

  function micSvg() {
    var NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg");
    [["width", "20"], ["height", "20"], ["viewBox", "0 0 24 24"], ["fill", "none"], ["stroke", "currentColor"], ["stroke-width", "2.2"],
     ["stroke-linecap", "round"], ["stroke-linejoin", "round"], ["aria-hidden", "true"]].forEach(function (a) { s.setAttribute(a[0], a[1]); });
    [["rect", { x: 9, y: 2, width: 6, height: 12, rx: 3 }], ["path", { d: "M5 11a7 7 0 0 0 14 0" }], ["line", { x1: 12, y1: 18, x2: 12, y2: 22 }]].forEach(function (p) {
      var e = document.createElementNS(NS, p[0]);
      Object.keys(p[1]).forEach(function (k) { e.setAttribute(k, String(p[1][k])); });
      s.appendChild(e);
    });
    return s;
  }

  // ---------- Model (pure) ----------
  var PREFIX = { "/": "files", ">": "settings", ":": "emoji", "@": "time", "=": "calc", "?": "help" };
  var PREFIX_ORDER = ["/", ">", ":", "@", "=", "?"];
  // "@tokyo" → { p: "@", mode: "time", rest: "tokyo" }; null without one.
  function prefixOf(v) {
    v = String(v == null ? "" : v);
    var c = v.charAt(0);
    if (!Object.prototype.hasOwnProperty.call(PREFIX, c)) return null;
    return { p: c, mode: PREFIX[c], rest: v.slice(1).replace(/^\s+/, "") };
  }
  // Minutes east of UTC of zone tz at ms (Intl, no table of our own).
  function zoneOffset(tz, ms) {
    var f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric",
                                               day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
    var p = {};
    f.formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = Number(x.value); });
    var asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
    return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000);
  }
  // The difference of a zone to here, in words of L (h, min, same,
  // zAhead, zBehind): "+7 h", "−2 h 30 min".
  function diffText(min, L) {
    if (!min) return L.same;
    var a = Math.abs(min), h = Math.floor(a / 60), m = a % 60;
    var d = (h ? h + " " + L.h : "") + (h && m ? " " : "") + (m ? m + " " + L.min : "");
    return (min > 0 ? L.zAhead : L.zBehind).replace("{d}", d);
  }
  // One row of the "@" list: { time "14:32", day "Tue 23 Dec" (only when
  // the day there is not today here), diff } at ms, here = minutes east
  // of UTC on this device (−getTimezoneOffset()).
  function zoneLine(tz, ms, here, lang, L) {
    var loc = lang === "el" ? "el-GR" : "en-GB";
    var time = new Intl.DateTimeFormat(loc, { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
    var dayOf = function (o) {
      return new Intl.DateTimeFormat(loc, { timeZone: o.tz, weekday: "short", day: "numeric", month: "short" }).format(new Date(ms));
    };
    var off = zoneOffset(tz, ms), there = new Date(ms + off * 60000), mine = new Date(ms + here * 60000);
    var sameDay = there.getUTCFullYear() === mine.getUTCFullYear() && there.getUTCMonth() === mine.getUTCMonth() &&
                  there.getUTCDate() === mine.getUTCDate();
    return { time: time, day: sameDay ? "" : dayOf({ tz: tz }), diff: diffText(off - here, L) };
  }
  var model = { PREFIX: PREFIX, PREFIX_ORDER: PREFIX_ORDER, prefixOf: prefixOf, zoneOffset: zoneOffset,
                diffText: diffText, zoneLine: zoneLine };
  if (typeof module !== "undefined" && module.exports) module.exports = model;
  if (typeof document === "undefined") return;

  var STR = {
    en: { label: "Command or search", ph: "Type a command or an app… e.g. dentist tomorrow 10",
          ask: "Ask the Assistant: «{q}»", none: "Nothing found. Try “buy milk” or “spent 12€ coffee”.",
          close: "Close", apps: "Apps", recent: "Recent commands", forget: "Clear the list",
          task: "Add task: «{q}»", data: "In your data", busy: "Searching…",
          today: "Today", late: "Overdue", all: "All of today",
          hint: "Start with", m_files: "Files", m_settings: "Settings", m_emoji: "Emoji", m_time: "Time in a city",
          m_calc: "Calculate", m_help: "Help",
          ph_files: "File name or tag…", ph_settings: "Find a setting or a switch…", ph_emoji: "Emoji name… e.g. heart, cat",
          ph_time: "City or time zone… e.g. tokyo", ph_calc: "Calculation… e.g. 12*3+4", ph_help: "Search the guide…",
          unchip: "Remove «{m}»", on: "On", off: "Off", quick: "Quick settings", sw: "Enter switches",
          cpHint: "Enter copies", same: "same time as here", zAhead: "{d} ahead", zBehind: "{d} behind", h: "h", min: "min",
          nocalc: "Type a calculation, e.g. 12*3+4 or (120+80)*24%", typeMore: "Keep typing to search.",
          nothing: "Nothing found.", mic: "Say a command (Ctrl+Alt+Shift+/)" },
    el: { label: "Εντολή ή αναζήτηση", ph: "Γράψε μια εντολή ή εφαρμογή… π.χ. οδοντίατρος αύριο 10",
          ask: "Ρώτα τον Βοηθό: «{q}»", none: "Δεν βρέθηκε τίποτα. Δοκίμασε «γάλα στη λίστα» ή «ξόδεψα 12€ καφές».",
          close: "Κλείσιμο", apps: "Εφαρμογές", recent: "Πρόσφατες εντολές", forget: "Καθαρισμός λίστας",
          task: "Προσθήκη εργασίας: «{q}»", data: "Στα δεδομένα σου", busy: "Αναζήτηση…",
          today: "Σήμερα", late: "Εκπρόθεσμο", all: "Όλη η μέρα στο Σήμερα",
          hint: "Ξεκίνα με", m_files: "Αρχεία", m_settings: "Ρυθμίσεις", m_emoji: "Emoji", m_time: "Ώρα σε πόλη",
          m_calc: "Υπολογισμός", m_help: "Βοήθεια",
          ph_files: "Όνομα αρχείου ή ετικέτα…", ph_settings: "Βρες μια ρύθμιση ή έναν διακόπτη…", ph_emoji: "Όνομα emoji… π.χ. καρδιά, γάτα",
          ph_time: "Πόλη ή ζώνη ώρας… π.χ. τόκιο", ph_calc: "Πράξη… π.χ. 12*3+4", ph_help: "Αναζήτηση στον οδηγό…",
          unchip: "Αφαίρεση «{m}»", on: "Ενεργό", off: "Ανενεργό", quick: "Γρήγορες ρυθμίσεις", sw: "Το Enter αλλάζει",
          cpHint: "Το Enter αντιγράφει", same: "ίδια ώρα με εδώ", zAhead: "{d} μπροστά", zBehind: "{d} πίσω", h: "ώ.", min: "λεπ.",
          nocalc: "Γράψε μια πράξη, π.χ. 12*3+4 ή (120+80)*24%", typeMore: "Συνέχισε να γράφεις για αναζήτηση.",
          nothing: "Δεν βρέθηκε τίποτα.", mic: "Πες μια εντολή (Ctrl+Alt+Shift+/)" }
  };

  var CSS = [
    "#oros-cmdbar{position:fixed;inset:0;z-index:10040;background:rgba(0,0,0,.35);display:flex;justify-content:center;",
    "align-items:flex-start;padding:12vh 16px 16px;box-sizing:border-box}",
    "#oros-cmdbar .cb-card{width:min(600px,100%);max-height:76vh;display:flex;flex-direction:column;background:var(--panel-bg);",
    "color:var(--text);border:1px solid var(--border);border-radius:12px;box-shadow:0 12px 34px var(--shadow);overflow:hidden}",
    "#oros-cmdbar .cb-field{display:flex;align-items:center;gap:8px;padding:0 0 0 12px;border-bottom:1px solid var(--border)}",
    "#oros-cmdbar input{box-sizing:border-box;flex:1;min-width:0;width:100%;min-height:52px;padding:0 16px 0 4px;border:none;",
    "background:transparent;color:var(--text);font:inherit;font-size:16px;outline:none}",
    "#oros-cmdbar .cb-mic{flex:none;width:52px;min-height:52px;border:none;background:transparent;color:var(--text-dim);cursor:pointer;display:flex;align-items:center;justify-content:center}",
    "#oros-cmdbar .cb-mic:hover,#oros-cmdbar .cb-mic:focus-visible{color:var(--accent)}",
    "#oros-cmdbar .cb-chip{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;min-height:32px;max-width:45%;padding:0 10px;",
    "border:1px solid var(--accent);border-radius:999px;background:var(--accent-soft);color:var(--text);font:inherit;font-size:13px;cursor:pointer}",
    "#oros-cmdbar .cb-chip b{color:var(--accent);font-weight:700}",
    "#oros-cmdbar .cb-chip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    "#oros-cmdbar .cb-hint{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:6px 10px 8px;font-size:12px;color:var(--text-dim)}",
    "#oros-cmdbar .cb-pre{min-height:36px;padding:0 10px;border:1px solid var(--border);border-radius:999px;background:transparent;",
    "color:var(--text);font:inherit;font-size:13px;cursor:pointer}",
    "#oros-cmdbar .cb-pre b{color:var(--accent);margin-right:4px}",
    "#oros-cmdbar .cb-pre:hover,#oros-cmdbar .cb-pre:focus-visible,#oros-cmdbar .cb-chip:focus-visible{background:var(--accent-soft);outline:none}",
    "#oros-cmdbar .cb-sw .cb-state{flex:0 0 auto;font-size:12px;padding:2px 8px;border-radius:999px;border:1px solid var(--border)}",
    "#oros-cmdbar .cb-sw.cb-on .cb-state{background:var(--accent);border-color:var(--accent);color:var(--accent-ink,#fff)}",
    "#oros-cmdbar .cb-emo .cb-glyph{font-size:22px;line-height:1;width:28px;text-align:center;flex:0 0 auto}",
    "#oros-cmdbar .cb-list{overflow-y:auto;padding:6px}",
    "#oros-cmdbar .cb-row{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:6px 10px;box-sizing:border-box;",
    "border:none;border-radius:8px;background:transparent;color:var(--text);font:inherit;font-size:14px;text-align:left;cursor:pointer}",
    "#oros-cmdbar .cb-row[aria-selected=true]{background:var(--accent-soft)}",
    "#oros-cmdbar .cb-row .cb-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}",
    "#oros-cmdbar .cb-row .cb-verb{font-weight:600}",
    "#oros-cmdbar .cb-row .cb-detail{color:var(--text-dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    "#oros-cmdbar .cb-row .cb-app{flex:0 0 auto;font-size:12px;color:var(--text-dim);max-width:40%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    "#oros-cmdbar .cb-row.cb-cmd .cb-verb{color:var(--accent)}",
    "#oros-cmdbar .cb-head{margin:6px 10px 2px;font-size:12px;color:var(--text-dim)}",
    "#oros-cmdbar .cb-none{margin:10px;font-size:13px;color:var(--text-dim)}",
    "#oros-cmdbar .cb-past .cb-verb{font-weight:400;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    "#oros-cmdbar .cb-forget .cb-verb{font-weight:400;font-size:13px;color:var(--text-dim)}",
    "#oros-cmdbar .cb-cmd .cb-verb{overflow-wrap:anywhere}",
    "#oros-cmdbar .cb-hit .cb-verb{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    "#oros-cmdbar.cb-full{padding:0;background:var(--panel-bg)}",
    "#oros-cmdbar.cb-full .cb-card{width:100%;max-height:100%;height:100%;border:none;border-radius:0;box-shadow:none}",
    "@media (max-width:480px){#oros-cmdbar{padding-top:8px}}"
  ].join("");

  var box = null;
  var DATA_MAX = 6;
  var TODAY_MAX = 5;

  function style() {
    if (document.getElementById("oros-cmdbar-css")) return;
    var s = document.createElement("style");
    s.id = "oros-cmdbar-css";
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function open(host, text) {
    if (box) { var i0 = box.querySelector("input"); if (i0) { i0.focus(); i0.select(); } return; }
    style();
    // en / el here; another language from the "commands" pack (the shell loads it).
    var I = window.orosI18n, code = I ? I.lang() : host.lang();
    var L = (code === "en" || code === "el") ? STR[code] : I && I.known(code) ? I.table(STR, "commands", code) : STR.en;
    Object.keys(STR.en).forEach(function (k) { if (!L[k]) L[k] = STR.en[k]; });   // a pack older than 1.2.0
    var prevFocus = document.activeElement;
    box = el("div");
    box.id = "oros-cmdbar";
    if (host.full) box.className = "cb-full";   // the Quick window: the bar is the whole page
    var card = el("div", "cb-card");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-label", L.label);
    var input = el("input");
    input.type = "text";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.placeholder = L.ph;
    input.setAttribute("aria-label", L.label);
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-expanded", "true");
    input.setAttribute("aria-controls", "cb-list");
    input.value = typeof text === "string" ? text : "";
    var list = el("div", "cb-list");
    list.id = "cb-list";
    list.setAttribute("role", "listbox");
    // 1.5.0: the prefix chip sits in front of the field.
    var field = el("div", "cb-field");
    var chip = el("button", "cb-chip");
    chip.type = "button";
    chip.hidden = true;
    field.appendChild(chip);
    field.appendChild(input);
    // 1.6.0 (VCMD-1): a microphone when the shell can listen; it closes
    // the bar and the spoken line comes back into a new one.
    if (host.voice) {
      var mic = el("button", "cb-mic");
      mic.type = "button";
      mic.title = L.mic;
      mic.setAttribute("aria-label", L.mic);
      mic.appendChild(micSvg());
      mic.addEventListener("click", function (e) { e.stopPropagation(); close(); host.voice(); });
      field.appendChild(mic);
    }
    card.appendChild(field);
    card.appendChild(list);
    box.appendChild(card);

    var rows = [], sel = 0, token = 0, acted = false;

    // 1.5.0: the prefix chip ({ p, mode }) or null; a prefix whose host
    // part is missing is neither taken nor offered.
    var mode = null;
    var MODE_OK = { files: !!host.scoped, settings: !!(host.switches || host.scoped), emoji: !!host.emoji,
                    time: !!host.zones, calc: true, help: !!host.scoped };
    function setMode(p) {
      mode = p ? { p: p, mode: PREFIX[p] } : null;
      chip.hidden = !mode;
      chip.textContent = "";
      if (mode) {
        chip.appendChild(el("b", "", p));
        chip.appendChild(el("span", "", L["m_" + mode.mode]));
        chip.setAttribute("aria-label", L.unchip.replace("{m}", L["m_" + mode.mode]));
        chip.title = chip.getAttribute("aria-label");
      }
      input.placeholder = mode ? L["ph_" + mode.mode] : L.ph;
    }
    // A prefix typed (or handed over) at the start becomes the chip.
    function takePrefix() {
      if (mode) return;
      var pr = prefixOf(input.value);
      if (!pr || !MODE_OK[pr.mode]) return;
      setMode(pr.p);
      input.value = pr.rest;
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) {}
    }
    chip.addEventListener("click", function (e) { e.stopPropagation(); setMode(null); paint(); input.focus(); });
    input.addEventListener("keydown", function (e) {
      if (e.key !== "Backspace" || !mode || input.selectionStart !== 0 || input.selectionEnd !== 0) return;
      e.preventDefault();
      setMode(null);
      paint();
    });

    function row(cls, verb, detail, app, fn, at) {
      var b = el("button", "cb-row" + (cls ? " " + cls : ""));
      b.type = "button";
      b.tabIndex = -1;
      b.id = "cb-r" + rows.length;
      b.setAttribute("role", "option");
      var main = el("span", "cb-main");
      main.appendChild(el("span", "cb-verb", verb));
      if (detail) main.appendChild(el("span", "cb-detail", detail));
      b.appendChild(main);
      if (app) b.appendChild(el("span", "cb-app", app));
      b.addEventListener("click", function (e) { e.stopPropagation(); fn(); });
      b.addEventListener("mousemove", function () { pick(rows.indexOf(b)); });
      (at || list).appendChild(b);
      rows = Array.prototype.slice.call(list.querySelectorAll(".cb-row"));
      return b;
    }
    function short(q) { return q.length > 60 ? q.slice(0, 59) + "…" : q; }
    // i18n-inline-ok: Greek folding (final ς = σ) is matching data, not UI text
    function fold(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ς/g, "σ").trim(); }

    function pick(i) {
      if (!rows.length) { input.removeAttribute("aria-activedescendant"); return; }
      sel = Math.max(0, Math.min(i, rows.length - 1));
      rows.forEach(function (r, j) { r.setAttribute("aria-selected", String(j === sel)); });
      input.setAttribute("aria-activedescendant", rows[sel].id);
      try { rows[sel].scrollIntoView({ block: "nearest" }); } catch (e) {}
    }

    function paint() {
      list.textContent = "";
      rows = [];
      token++;
      takePrefix();
      var q = input.value.trim();
      if (mode) { paintMode(q); pick(0); return; }
      if (!q) {
        // 1.5.0: one hint row with the prefixes; a tap picks one.
        var hint = el("div", "cb-hint");
        hint.appendChild(el("span", "", L.hint));
        PREFIX_ORDER.forEach(function (p) {
          if (!MODE_OK[PREFIX[p]]) return;
          var b = el("button", "cb-pre");
          b.type = "button";
          b.tabIndex = -1;
          b.appendChild(el("b", "", p));
          b.appendChild(document.createTextNode(L["m_" + PREFIX[p]]));
          b.addEventListener("click", function (e) { e.stopPropagation(); setMode(p); paint(); input.focus(); });
          hint.appendChild(b);
        });
        list.appendChild(hint);
        if (host.today) {
          var todayAt = el("div", "cb-data");
          list.appendChild(todayAt);
          fillToday(todayAt);
        }
        var past = host.history ? host.history() : [];
        if (past.length) {
          list.appendChild(el("div", "cb-head", L.recent));
          past.forEach(function (line) {
            row("cb-past", line, "", "", function () { input.value = line; paint(); input.focus(); });
          });
          row("cb-forget", L.forget, "", "", function () { if (host.forget) host.forget(); paint(); input.focus(); });
        }
        pick(0);
        return;
      }
      var cmd = host.parse(q);
      if (cmd) {
        var d = host.describe(cmd);
        row("cb-cmd", d.verb + (cmd.kind === "open" ? " " + host.appName(cmd.app) : ""), d.detail,
            cmd.kind === "open" ? "" : d.hint || "→ " + host.appName(cmd.app), function () { done(); host.run(cmd, q); });
      }
      var apps = host.apps(q).slice(0, 6);
      var exact = apps.length && fold(apps[0].name) === fold(q);
      function appRows() {
        if (!apps.length) return;
        list.appendChild(el("div", "cb-head", L.apps));
        apps.forEach(function (a) { row("", a.name, "", "", function () { done(); host.openApp(a.id); }); });
      }
      if (exact) appRows();
      if (!cmd && host.addTask && q.length <= 300) {
        row("cb-cmd cb-task", L.task.replace("{q}", short(q)), "", "", function () { done(); host.addTask(q); });
      }
      if (!exact) appRows();
      var dataAt = null;
      if (host.data) {
        dataAt = el("div", "cb-data");
        list.appendChild(dataAt);
        fillData(q, dataAt, host.data, L.data, L.none);
      }
      if (host.ask) row("cb-ask", L.ask.replace("{q}", short(q)), "", "",
                        function () { done(); host.ask(q); });
      if (!rows.length && !dataAt) list.appendChild(el("p", "cb-none", L.none));
      pick(0);
    }

    // 1.5.0: what the bar shows under a prefix chip.
    function paintMode(q) {
      var m = mode.mode, at;
      if (m === "calc") {
        var cmd = q ? host.parse(q) : null;
        if (cmd && (cmd.kind === "calc" || cmd.kind === "convert")) {
          var d = host.describe(cmd);
          row("cb-cmd", d.verb, d.detail, L.cpHint, function () { done(); host.run(cmd, q); });
        } else list.appendChild(el("p", "cb-none", L.nocalc));
        return;
      }
      if (m === "settings" && host.switches) {
        var sws = [], fq = fold(q);
        try { sws = host.switches() || []; } catch (e) { sws = []; }
        sws = sws.filter(function (w) { return w && typeof w.toggle === "function" && (!fq || fold(w.label).indexOf(fq) >= 0); });
        if (sws.length) {
          list.appendChild(el("div", "cb-head", L.quick + " · " + L.sw));
          sws.forEach(swRow);
        }
      }
      if (m === "files" || m === "help" || m === "settings") {
        if (host.scoped && q.length >= 2) {
          at = el("div", "cb-data");
          list.appendChild(at);
          fillData(q, at, function (x) { return host.scoped(m, x); }, L["m_" + m], L.nothing);
        } else if (!rows.length) list.appendChild(el("p", "cb-none", L.typeMore));
        return;
      }
      if (!q) { list.appendChild(el("p", "cb-none", L["ph_" + m])); return; }
      at = el("div", "cb-data");
      list.appendChild(at);
      if (m === "emoji") {
        fillData(q, at, function (x) {
          return host.emoji(x).then(function (l) {
            return (Array.isArray(l) ? l : []).slice(0, 20).map(function (it) {
              var e = String(it.e || "");
              return { glyph: e, title: String(it.name || ""), app: "", open: function () { host.copy(e); } };
            });
          });
        }, L.cpHint, L.nothing);
        return;
      }
      // m === "time"
      fillData(q, at, function (x) {
        return host.zones(x).then(function (l) {
          var now = Date.now(), here = -new Date(now).getTimezoneOffset(), lang = host.lang() === "el" ? "el" : "en";
          return (Array.isArray(l) ? l : []).slice(0, 8).map(function (z) {
            var ln;
            try { ln = zoneLine(z.tz, now, here, lang, L); } catch (e) { return null; }
            var title = String(z.label || z.tz) + " · " + ln.time;
            return { title: title, snippet: [ln.day, ln.diff, z.label === z.tz ? "" : z.tz].filter(Boolean).join(" · "),
                     app: "", open: function () { host.copy(title); } };
          }).filter(Boolean);
        });
      }, L.cpHint, L.nothing);
    }
    // A Quick settings switch: Enter (or a tap) switches it and the bar
    // stays open with the new state.
    function swRow(w) {
      var b = row("cb-sw" + (w.on ? " cb-on" : ""), String(w.label || ""), "", "", function () {
        var i = rows.indexOf(b);
        try { w.toggle(); } catch (e) {}
        setTimeout(function () { if (!box) return; paint(); pick(i); input.focus(); }, 60);
      });
      b.appendChild(el("span", "cb-state", w.on ? L.on : L.off));
      return b;
    }

    // The data rows come later (providers load on the first search);
    // a newer line, or a closed bar, drops an older answer.
    // fetch(q) → Promise<[{ title, snippet, app, glyph?, open() }]>.
    function fillData(q, at, fetch, head, noneText) {
      var my = token;
      var p;
      try { p = fetch(q); } catch (e) { p = null; }
      if (!p || typeof p.then !== "function") return;
      var wait = setTimeout(function () {
        if (my === token && box && !at.firstChild) at.appendChild(el("div", "cb-head", L.busy));
      }, 300);
      p.then(function (hits) {
        clearTimeout(wait);
        if (my !== token || !box || !at.isConnected) return;
        at.textContent = "";
        hits = Array.isArray(hits) ? hits.slice(0, DATA_MAX) : [];
        var keep = rows[sel];
        rows = Array.prototype.slice.call(list.querySelectorAll(".cb-row"));
        if (hits.length) {
          if (head) at.appendChild(el("div", "cb-head", head));
          hits.forEach(function (h) {
            var b = row("cb-hit" + (h.glyph ? " cb-emo" : ""), String(h.title || ""), String(h.snippet || ""), String(h.app || ""),
                function () { done(); h.open(); }, at);
            if (h.glyph) b.insertBefore(el("span", "cb-glyph", String(h.glyph)), b.firstChild);
          });
        }
        var none = list.querySelector(".cb-none");
        if (none && rows.length) none.parentNode.removeChild(none);
        if (!rows.length && !none) list.appendChild(el("p", "cb-none", noneText));
        pick(keep && rows.indexOf(keep) >= 0 ? rows.indexOf(keep) : 0);
      }, function () { clearTimeout(wait); if (my === token) at.textContent = ""; });
    }

    // "Today" rows: asked once per bar, painted again when the field
    // is emptied; a line typed meanwhile drops the answer.
    var todayP = null;
    function fillToday(at) {
      var my = ++token;
      if (!todayP) {
        try { todayP = host.today(); } catch (e) { todayP = null; }
        if (!todayP || typeof todayP.then !== "function") { todayP = null; host.today = null; return; }
      }
      todayP.then(function (t) {
        if (my !== token || !box || !at.isConnected) return;
        var list2 = t && Array.isArray(t.rows) ? t.rows.slice(0, TODAY_MAX) : [];
        if (!list2.length) return;
        var keep = rows[sel];
        at.appendChild(el("div", "cb-head", L.today));
        list2.forEach(function (r) {
          var detail = [r.late ? L.late : r.time ? String(r.time) : "", String(r.text || "")].filter(Boolean).join(" · ");
          row("cb-hit", String(r.title || ""), detail, String(r.app || ""), function () { done(); r.open(); }, at);
        });
        if (typeof t.all === "function") row("cb-past", L.all, "", "", function () { done(); t.all(); }, at);
        rows = Array.prototype.slice.call(list.querySelectorAll(".cb-row"));
        pick(keep && rows.indexOf(keep) >= 0 ? rows.indexOf(keep) : 0);
      }, function () {});
    }

    function done() { acted = true; close(); }

    function close() {
      if (!box) return;
      token++;
      window.removeEventListener("keydown", onKey, true);
      if (box.parentNode) box.parentNode.removeChild(box);
      box = null;
      try { if (prevFocus && prevFocus.focus && document.contains(prevFocus)) prevFocus.focus(); } catch (e) {}
      if (host.closed) { try { host.closed(acted); } catch (e) {} }
    }

    function onKey(e) {
      if (!box) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
      if (e.key === "ArrowDown") { e.preventDefault(); pick(sel + 1); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); pick(sel - 1); return; }
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        if (rows[sel]) rows[sel].click();
        return;
      }
      if (e.key === "Tab") { e.preventDefault(); input.focus(); return; }
      // Its own shortcut again (Ctrl+Alt+Shift+K, or the key the person
      // gave it) closes; other shell shortcuts wait.
      if ((e.ctrlKey || e.metaKey) && e.altKey && e.shiftKey) {
        var S = window.orosShortcuts, own = S && typeof S.code === "function" ? S.code("cmdbar") : "KeyK";
        if (own && e.code === own) { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
        e.stopImmediatePropagation();
      }
    }

    input.addEventListener("input", paint);
    box.addEventListener("click", function (e) { if (e.target === box) close(); e.stopPropagation(); });
    document.body.appendChild(box);
    window.addEventListener("keydown", onKey, true);
    paint();
    input.focus();
    // host.caret (Πίνακας W7): the text was being typed elsewhere, so
    // the caret goes to its end and typing goes on; else it is selected.
    try { if (host.caret) input.setSelectionRange(input.value.length, input.value.length); else input.select(); } catch (e) {}
  }

  window.orosCmdBar = { open: open, isOpen: function () { return !!box; } };
})(typeof window !== "undefined" ? window : globalThis);
