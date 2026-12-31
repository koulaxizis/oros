// ============================================================
// orOS Settings — App logic (v1.0.0)
// One place for the system settings that used to sit under the
// app list in the menu: appearance, menu apps, notifications, sync,
// backups, language and search, system.
//   - owns NO data: every value is read from the shell
//     (window.parent.orosSettings.get) and every change goes back
//     through it (set / act), so the shell stamps, saves and syncs
//     exactly as the menu does. Notifications and the screen pet are
//     read and written through their own shell modules (orosNotifs,
//     orosPet via set("pet")).
//   - no synced slice, no localStorage. The open section is kept in
//     sessionStorage ("oros-settings-ui") so a language switch, which
//     reloads open apps, comes back to the same page.
//   - repaints when the shell says something changed (onChange): a
//     pull from another device, a sync message, the language button.
//   - text is set with textContent only; the only markup written is
//     the app's own static SVG icons.
// Sections:
//   1. Constants, i18n, helpers
//   2. Shell access
//   3. Widgets
//   4. Section: Appearance
//   4a. Section: Accessibility
//   4b. Section: Menu (which apps the menu lists)
//   5. Section: Notifications
//   6. Section: Sync
//  6b. Section: Screen lock (window.parent.orosLock)
//   7. Section: Backups
//   8. Section: Language & search
//  8b. Section: Opening files
//  8c. Section: Connected services (window.parent.orosLinks)
//   9. Section: System
//  10. Navigation + render
//  10b. Search settings
//  11. Keyboard (Contract Β) + palette
//  12. Wiring & boot
// ============================================================
(function () {
  "use strict";

  (function () {
    var m = (document.currentScript && document.currentScript.src || "").match(/[?&]v=([^&#]+)/);
    console.log("settings.js v" + (m ? m[1] : "?") + " boot");
  })();

  var C = window.SettingsCore;
  var UI_KEY = "oros-settings-ui";
  // Why a moving wallpaper is still now (vizkit.js / wxdesk.js still reasons, VIZ-SLOW).
  var WP_STILL = ["reduced", "saver", "battery", "slow"];
  var NARROW = "(max-width: 719px)";
  // The open call for volunteer translators (LANG-0): the guide in the repository.
  var TR_CALL_URL = "https://github.com/koulaxizis/oros/blob/main/docs/translate/README.md";

  // ---------- 1. Constants, i18n, helpers ----------
  function parentWin() {
    try { return (window.parent && window.parent !== window) ? window.parent : null; }
    catch (e) { return null; }
  }
  function appLang() {
    try {
      var p = parentWin();
      if (window.orosI18n) return window.orosI18n.lang();
      if (p && (p.orosLang === "el" || p.orosLang === "en")) return p.orosLang;
      return localStorage.getItem("oros-lang") === "el" ? "el" : "en";
    } catch (e) { return "en"; }
  }
  var LANG = appLang();
  function t(key, vars) { return C.t(LANG, key, vars); }
  function $(id) { return document.getElementById(id); }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  var ICON = {
    ip_notes: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>',
    ip_music: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
    ip_chess: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="6" r="2.6"/><path d="M10 9.5h4l1.6 8.5H8.4z"/><path d="M6.5 21h11"/></svg>',
    appearance: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18c1 0 1.5-.7 1.5-1.5 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.8.7-1.5 1.5-1.5H16a5 5 0 0 0 5-5c0-4.4-4-7.8-9-7.8z"/><circle cx="7.5" cy="11.5" r="1" fill="currentColor"/><circle cx="10.5" cy="7.5" r="1" fill="currentColor"/><circle cx="15.5" cy="7.5" r="1" fill="currentColor"/></svg>',
    accessibility: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="4.5" r="1.5"/><path d="M5 8l7 1.5L19 8M12 9.5V14M9 21l3-7 3 7"/></svg>',
    notifications: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/></svg>',
    sync: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.5 19a4.5 4.5 0 1 0-1.4-8.8A6 6 0 0 0 4.5 12 3.5 3.5 0 0 0 6 19z"/><rect x="9.5" y="13" width="5" height="4" rx="1"/><path d="M10.5 13v-1.2a1.5 1.5 0 0 1 3 0V13"/></svg>',
    language: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
    system: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    fonts: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 19 8.5 5h1L15 19M5.2 14h7.6"/><path d="M21 19v-5.5a2.75 2.75 0 0 0-5.5 0M21 16.2c-1-.9-5.6-1.2-5.6 1.2 0 2.4 4.4 2 5.6-.6"/></svg>',
    screentime: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 2.5h11"/><path d="M6.5 21.5h11"/><path d="M7.5 2.5v3.2a4.5 4.5 0 0 0 1.6 3.4L12 12l2.9-2.9a4.5 4.5 0 0 0 1.6-3.4V2.5"/><path d="M7.5 21.5v-3.2a4.5 4.5 0 0 1 1.6-3.4L12 12l2.9 2.9a4.5 4.5 0 0 1 1.6 3.4v3.2"/></svg>',
    apps: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 17.5h7M17.5 14v7"/></svg>',
    lock: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1" fill="currentColor"/></svg>',
    services: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>',
    chevron: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>',
    eye: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    eyeOff: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.1 3.9M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>',
    plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    close: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'
  };

  // ---------- 2. Shell access ----------
  function shell() {
    var p = parentWin();
    try { return (p && p.orosSettings && p.orosSettings.v >= 1) ? p.orosSettings : null; }
    catch (e) { return null; }
  }
  function notifs() {
    var p = parentWin();
    try {
      var N = p && p.orosNotifs;
      return (N && typeof N.getSetting === "function" && typeof N.setSetting === "function") ? N : null;
    } catch (e) { return null; }
  }
  function snap() {
    var S = shell();
    try { return S ? S.get() : null; } catch (e) { return null; }
  }
  function set(name, value) {
    var S = shell();
    if (S) S.set(name, value);
    render();
  }
  function act(name, arg) {
    var S = shell();
    if (S) S.act(name, arg);
    render();
  }
  function appName(id) {
    var p = parentWin(), k = "app." + id;
    try {
      var v = p && typeof p.t === "function" ? p.t(k) : k;
      return v === k ? id : v;
    } catch (e) { return id; }
  }

  // ---------- 3. Widgets ----------
  // A setting row: label (+ hint) on the left, the control on the
  // right (stacked under it on narrow screens), and where it applies.
  function row(label, control, opts) {
    opts = opts || {};
    var r = el("div", "row" + (opts.stack ? " stack" : ""));
    var head = el("div", "row-head");
    var lab = el(opts.forId ? "label" : "div", "row-label", label);
    if (opts.forId) lab.htmlFor = opts.forId;
    head.appendChild(lab);
    if (opts.scope) head.appendChild(scopeBadge(opts.scope));
    r.appendChild(head);
    if (opts.hint) r.appendChild(el("div", "hint", opts.hint));
    if (control) {
      var c = el("div", "row-ctl");
      c.appendChild(control);
      r.appendChild(c);
    }
    return r;
  }

  // LOOK-1: "computers" (the shell's look slice) reads "This device"
  // on a phone or tablet and while the switch is off here.
  var lookNow = null;
  function scopeBadge(name) {
    var scope = C.scopeOf(name);
    if (scope === "computers" && !(lookNow && lookNow.active)) scope = "device";
    var b = el("span", "scope scope-" + scope, t("scope." + scope));
    b.title = t("scope." + scope + ".title");
    return b;
  }

  function card(title, scope) {
    var c = el("section", "card");
    if (title) {
      var h = el("div", "card-head");
      h.appendChild(el("h3", null, title));
      if (scope) h.appendChild(scopeBadge(scope));
      c.appendChild(h);
    }
    return c;
  }

  function switchBtn(on, key, onToggle, label) {
    var b = el("button", "switch");
    b.type = "button";
    b.setAttribute("role", "switch");
    b.setAttribute("aria-checked", on ? "true" : "false");
    b.setAttribute("data-k", key);
    if (label) b.setAttribute("aria-label", label);
    b.appendChild(el("span", "knob"));
    b.addEventListener("click", function () { onToggle(!on); });
    return b;
  }

  function segmented(options, current, key, onPick, label) {
    var g = el("div", "seg");
    g.setAttribute("role", "radiogroup");
    if (label) g.setAttribute("aria-label", label);
    options.forEach(function (o) {
      var b = el("button", "seg-btn" + (o.value === current ? " on" : ""), o.label);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", o.value === current ? "true" : "false");
      b.setAttribute("data-k", key + ":" + o.value);
      b.addEventListener("click", function () { if (o.value !== current) onPick(o.value); });
      g.appendChild(b);
    });
    return g;
  }

  function select(options, current, key, onPick) {
    var s = el("select", "sel");
    s.id = "f-" + key;
    s.setAttribute("data-k", key);
    options.forEach(function (o) {
      var op = el("option", null, o.label);
      op.value = String(o.value);
      if (String(o.value) === String(current)) op.selected = true;
      s.appendChild(op);
    });
    s.addEventListener("change", function () { onPick(s.value); });
    return s;
  }

  function button(label, key, onClick, cls) {
    var b = el("button", "btn" + (cls ? " " + cls : ""), label);
    b.type = "button";
    b.setAttribute("data-k", key);
    b.addEventListener("click", onClick);
    return b;
  }

  function actions() {
    var a = el("div", "actions");
    for (var i = 0; i < arguments.length; i++) if (arguments[i]) a.appendChild(arguments[i]);
    return a;
  }

  // Two taps to confirm: the first arms the button (danger look and
  // a new label) for 10 s, the second runs. Survives repaints.
  var armed = { key: null, until: 0, timer: null };
  function confirmBtn(label, armedLabel, key, run, cls) {
    var isArmed = armed.key === key && Date.now() < armed.until;
    var b = button(isArmed ? armedLabel : label, key, function () {
      if (armed.key === key && Date.now() < armed.until) {
        armed.key = null;
        clearTimeout(armed.timer);
        run();
        return;
      }
      armed.key = key;
      armed.until = Date.now() + 10000;
      clearTimeout(armed.timer);
      armed.timer = setTimeout(function () { armed.key = null; render(); }, 10000);
      render();
    }, (cls || "") + (isArmed ? " armed" : ""));
    return b;
  }

  // Your name (ME v1, shell.js): saved when the field is left or Enter
  // is pressed, so a repaint never takes the field away while typing.
  function secMe(host, me, greet, tips) {
    var c = card(t("a.me"), "me");
    var box = el("div", "dav-field");
    var inp = el("input");
    inp.id = "f-me-name";
    inp.type = "text";
    inp.autocomplete = "off";
    inp.maxLength = me.max || 40;
    inp.value = me.name || "";
    inp.placeholder = t("a.me.ph");
    inp.setAttribute("aria-label", t("a.me"));
    inp.setAttribute("aria-describedby", "f-me-hint");
    inp.setAttribute("data-k", "me:name");
    inp.addEventListener("change", function () { set("me:name", inp.value); });
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") inp.blur(); });
    box.appendChild(inp);
    c.appendChild(box);
    var h = el("p", "hint", t("a.me.hint"));
    h.id = "f-me-hint";
    c.appendChild(h);
    // GREET-1: the greeting at the first start of the day (this device)
    if (greet) {
      c.appendChild(row(t("a.greet"), switchBtn(!!greet.on, "greet", function (v) { set("greet", v); }, t("a.greet")),
        { scope: "greet", hint: t("a.greet.hint") }));
      // DASH-START (Πίνακας W13): open the Dashboard at every start (this device)
      c.appendChild(row(t("a.dashstart"), switchBtn(!!greet.dash, "dashstart", function (v) { set("dashstart", v); }, t("a.dashstart")),
        { scope: "dashstart", hint: t("a.dashstart.hint") }));
    }
    // TIP-1: a tip the first time an app opens (this device)
    if (tips) {
      c.appendChild(row(t("a.tips"), switchBtn(!!tips.on, "tips", function (v) { set("tips", v); }, t("a.tips")),
        { scope: "tips", hint: t("a.tips.hint") }));
    }
    host.appendChild(c);
  }

  // Icon packs (ICONPACK-1, ICONPACK-2): eight previews, the same three sample apps
  // in each; the look comes from ../iconpacks.css (.ip-prev[data-pack]).
  function ownId(o) { return "own." + o.shape + "." + o.fill + "." + o.line; }
  function secIcons(host, ic) {
    var c = card(t("a.icons"), "icons");
    var grid = el("div", "ip-grid");
    grid.setAttribute("role", "radiogroup");
    grid.setAttribute("aria-label", t("a.icons"));
    ic.packs.forEach(function (id) {
      var on = id === ic.pack;
      var b = el("button", "ip-prev" + (on ? " on" : ""));
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.setAttribute("data-pack", id);
      b.setAttribute("data-k", "icons:" + id);
      var own = id === "own" && ic.own;                // ICONPACK-3: the preview shows the current choices
      if (own) ["shape", "fill", "line"].forEach(function (k) { b.setAttribute("data-ic-" + k, own[k]); });
      var row3 = el("span", "ip-tiles");
      row3.setAttribute("aria-hidden", "true");
      [["ip_notes", "office", "2"], ["ip_music", "sound", "7"], ["ip_chess", "games", "10"]].forEach(function (x) {
        var id = x[0], tl = el("span", "ld-tile");
        tl.setAttribute("data-cat", x[1]);
        tl.setAttribute("data-hue", x[2]);
        tl.innerHTML = ICON[id];                     // static icon
        row3.appendChild(tl);
      });
      b.appendChild(row3);
      b.appendChild(el("span", "ip-name", t("a.icons." + id)));
      b.addEventListener("click", function () { set("icons", own ? ownId(own) : id); });
      grid.appendChild(b);
    });
    c.appendChild(grid);
    if (ic.pack === "own" && ic.own && ic.choices) {   // ICONPACK-3: shape, fill, lines
      ["shape", "fill", "line"].forEach(function (k) {
        var opts = ic.choices[k].map(function (v) { return { value: v, label: t("a.icons.own." + k + "." + v) }; });
        c.appendChild(row(t("a.icons.own." + k), segmented(opts, ic.own[k], "icons:own:" + k, function (v) {
          var next = { shape: ic.own.shape, fill: ic.own.fill, line: ic.own.line };
          next[k] = v;
          set("icons", ownId(next));
        }, t("a.icons.own." + k)), { stack: true }));
      });
    }
    c.appendChild(el("p", "hint", t("a.icons.hint")));
    host.appendChild(c);
  }

  // WPACC-1: Accent from wallpaper (this device), under the skins.
  function secWpAccent(c, w) {
    c.appendChild(row(t("a.wpacc"), switchBtn(!!w.on, "wpaccent:on",
      function (v) { set("wpaccent:on", v); }, t("a.wpacc")), { hint: t("a.wpacc.hint") }));
    if (!w.on) return;
    if (w.high) { c.appendChild(el("p", "hint", t("a.wpacc.high"))); return; }
    if (w.none) { c.appendChild(el("p", "hint", t("a.wpacc.none"))); return; }
    if (w.sw.length < 2) return;                       // one colour: nothing to pick
    var g = el("div", "swatches");
    g.setAttribute("role", "radiogroup");
    g.setAttribute("aria-label", t("a.wpacc.pick"));
    w.sw.forEach(function (k, i) {                    // k.color: a #rrggbb the shell fitted
      var on = i === w.pick, b = el("button", "swatch" + (on ? " on" : ""));
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.setAttribute("data-k", "wpaccent:pick:" + i);
      var name = t("a.wpacc.n").replace("{n}", String(i + 1));
      b.title = name;
      b.setAttribute("aria-label", name);
      if (/^#[0-9a-f]{6}$/.test(k.color)) b.style.background = k.color;
      b.addEventListener("click", function () { set("wpaccent:pick", i); });
      g.appendChild(b);
    });
    c.appendChild(el("p", "hint", t("a.wpacc.pick")));
    c.appendChild(g);
  }

  // ---------- 4. Section: Appearance ----------
  // YOURS-1 (video ideas 2026-11-23 #9): "Make it yours", the look of
  // orOS on one card with a live preview: wallpaper, colour, bar, Dock,
  // motion, interface sounds and the lock screen. Every choice is the
  // same setting as in its own place (below, and Screen lock), so both
  // stay in step; the controls here carry "y-" keys so focus stays put.
  var yoursFeel = null, yoursPlayAt = 0;   // the motion feel the preview last showed, when it changed
  function secYours(host, s) {
    var c = card(t("my.title"));
    c.id = "my-card";
    c.appendChild(el("p", "hint", t("my.hint")));
    c.appendChild(yoursPreview(s));
    // Wallpaper and colour: one picker each, their own cards below
    // (YOURS-2, Chris 2026-11-23: the strip and the swatches here showed
    // the same choices twice). These buttons take you there, to the
    // choice that is on.
    if (s.wallpapers) c.appendChild(row(t("a.wallpaper"), button(t("my.wall"), "y-wall-go", function () {
      yoursGo("wall-card", ".wall.on", "f-wall-find");
    })));
    if (s.skins) c.appendChild(row(t("my.colour"), button(t("my.skin"), "y-skin-go", function () {
      yoursGo("skin-card", ".swatch.on", null);
    })));
    if (s.menuIcon) {
      var ymi = select(s.menuIcon.choices.map(function (v) { return { value: v, label: t("a.menuicon." + v) }; }), s.menuIcon.now, "y-menuicon",
        function (v) { set("menuicon", v); });
      c.appendChild(row(t("a.menuicon"), ymi, { forId: ymi.id }));
    }
    // The top bar's look
    if (s.smartbar && s.smartbar.looks) {
      var ls = select(s.smartbar.looks.map(function (v) { return { value: v, label: t("sb.look." + (v || "classic")) }; }),
        s.smartbar.look || "", "y-sblook", function (v) { set("smartbar-look", v); });
      c.appendChild(row(t("sb.look"), ls, { forId: ls.id }));
    }
    // The Dock: on, and which edge
    if (s.dock && s.dock.view !== "icons") {        // DOCK-HOME: shown as icons, there is no bar to turn on
      c.appendChild(row(t("k.dock"), switchBtn(!!s.dock.on, "y-dock", function (v) { set("dock:on", v); }, t("k.dock"))));
      if (s.dock.on && s.dock.positions && s.dock.positions.length) {
        c.appendChild(row(t("k.pos"), segmented(s.dock.positions.map(function (k) { return { value: k, label: t("k.pos." + k) }; }),
          s.dock.pos, "y-dockpos", function (v) { set("dock:pos", v); }, t("k.pos")), { stack: true }));
      }
    }
    // Motion
    if (s.zoom && s.zoom.feels) {
      var fs = select(s.zoom.feels.map(function (f) { return { value: f, label: t("a.feel." + f) }; }), s.zoom.feel, "y-feel",
        function (v) { set("feel", v); });
      c.appendChild(row(t("a.feel"), fs, { forId: fs.id }));
    }
    // Interface sounds
    if (s.uisounds) {
      var u = s.uisounds;
      c.appendChild(row(t("us.on"), switchBtn(!!u.on, "y-uisnd", function (v) { set("uisnd:on", v); }, t("us.on"))));
      if (u.on && u.packs) {
        var ps = select(u.packs.map(function (p) { return { value: p, label: t("us.pack." + p) }; }), u.pack, "y-uipack",
          function (v) { set("uisnd:pack", v); set("uisnd:try", 1); });
        c.appendChild(row(t("us.pack"), ps, { forId: ps.id }));
      }
    }
    // The lock screen's look (only while the lock is on)
    var L = lockApi(), k = null;
    try { k = L ? L.snapshot() : null; } catch (e) { k = null; }
    if (k && k.on) {
      c.appendChild(row(t("l.look"), select([
        { value: "wall", label: t("l.look.wall") }, { value: "plain", label: t("l.look.plain") }
      ], k.look === "plain" ? "plain" : "wall", "y-lklook", function (v) { L.option("look", v); render(); }), { forId: "f-y-lklook" }));
    } else if (L) {
      c.appendChild(actions(button(t("my.lock"), "y-lock", function () { current = "lock"; saveUi(); render(); $("page").scrollTop = 0; })));
    }
    host.appendChild(c);
  }
  // YOURS-2: scroll to a card of this page and focus its chosen item
  // (else the field `alt`, else the card's first button).
  function yoursGo(cardId, onSel, alt) {
    var g = $(cardId);
    if (!g) return;
    if (typeof g.scrollIntoView === "function") g.scrollIntoView({ block: "start" });
    var f = g.querySelector(onSel) || (alt && $(alt)) || g.querySelector("button");
    if (f) { try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } }
  }
  // A small desktop: the wallpaper, the top bar in its look, an app
  // window in the accent (it opens again when the motion feel changes)
  // and the Dock at its edge.
  function yoursPreview(s) {
    var w = null;
    (s.wallpapers || []).forEach(function (x) { if (x.id === s.wallpaper) w = x; });
    var p = el("div", "my-prev");
    p.setAttribute("role", "img");
    p.setAttribute("aria-label", t("my.preview"));
    if (w && w.css) { p.style.background = w.css; p.style.backgroundSize = "cover"; p.style.backgroundPosition = "center"; }
    var look = (s.smartbar && s.smartbar.look) || "classic";
    var bar = el("div", "my-bar my-bar-" + look);
    ["l", "c", "r"].forEach(function (z) {
      var g = el("span", "my-bar-" + z);
      for (var i = 0; i < (z === "r" ? 3 : 1); i++) g.appendChild(el("i"));
      bar.appendChild(g);
    });
    p.appendChild(bar);
    var feel = (s.zoom && s.zoom.feel) || "lively";
    var win = el("div", "my-win my-feel-" + feel);
    win.appendChild(el("b"));
    win.appendChild(el("i"));
    win.appendChild(el("i"));
    if (yoursFeel !== null && yoursFeel !== feel) yoursPlayAt = Date.now();
    yoursFeel = feel;
    var since = Date.now() - yoursPlayAt;
    if (since < 700) {             // a repaint right after the change goes on with the same play
      win.classList.add("my-play");
      win.style.setProperty("animation-delay", -since + "ms");
    }
    p.appendChild(win);
    if (s.dock && s.dock.on) {
      var dock = el("div", "my-dock my-dock-" + (s.dock.pos || "bottom"));
      for (var j = 0; j < 5; j++) dock.appendChild(el("i"));
      p.appendChild(dock);
    }
    return p;
  }

  // GLASS-1 (Π16): how see-through the panels of orOS are, and their tint,
  // with a small preview over the wallpaper in use.
  function secGlass(host, g, s) {
    var c = card(t("a.glass"), "glass");
    c.id = "glass-card";
    var strengths = g.strengths.map(function (v) {
      return { value: v, label: v === "auto" ? t("a.glass.auto") + " (" + t(g.skin ? "a.glass." + g.skin : "a.glass.usual") + ")" : t("a.glass." + v) };
    });
    var ss = select(strengths, g.strength, "glass-strength", function (v) { set("glass:strength", v); });
    c.appendChild(row(t("a.glass.strength"), ss, { forId: ss.id }));
    if (g.now && g.now !== "off") {
      var ts = select(g.tints.map(function (v) { return { value: v, label: t("a.glass.tint." + v) }; }), g.tint, "glass-tint",
        function (v) { set("glass:tint", v); });
      c.appendChild(row(t("a.glass.tint"), ts, { forId: ts.id }));
    }
    c.appendChild(glassPreview(g, s));
    c.appendChild(el("p", "hint", t(g.solid ? "a.glass.solid" : "a.glass.hint")));
    host.appendChild(c);
  }
  function glassPreview(g, s) {
    var w = null;
    (s.wallpapers || []).forEach(function (x) { if (x.id === s.wallpaper) w = x; });
    var p = el("div", "gl-prev");
    p.setAttribute("role", "img");
    p.setAttribute("aria-label", t("a.glass.preview"));
    if (w && w.css) { p.style.background = w.css; p.style.backgroundSize = "cover"; p.style.backgroundPosition = "center"; }
    p.appendChild(el("span", "gl-dots"));
    // Classes only (the shell paints the real panels; this is close to them).
    var look = !g.now ? "usual" : (g.solid || g.now === "off") ? "solid" : g.now + " gl-t-" + g.tint;
    var pane = el("div", "gl-pane gl-" + look, t("a.glass.sample"));
    p.appendChild(pane);
    return p;
  }

  function secAppearance(host, s) {
    secYours(host, s);
    // LOOK-1: the same look on every computer (computers only)
    if (s.look && s.look.here) {
      var cl = card(t("a.look"), "look");
      cl.id = "look-card";
      cl.appendChild(row(t("a.look.on"), switchBtn(!!s.look.on, "look", function (v) { set("look", v); }, t("a.look.on")),
        { hint: t(s.look.on ? "a.look.hint" : "a.look.off") }));
      host.appendChild(cl);
    }
    if (s.glass) secGlass(host, s.glass, s);
    var c1 = card(t("a.theme"), "theme");
    c1.appendChild(segmented([
      { value: "dark", label: t("a.dark") }, { value: "light", label: t("a.light") }
    ], s.theme, "theme", function (v) { set("theme", v); }, t("a.theme")));
    host.appendChild(c1);

    if (s.night) secNight(host, s.night);

    var c2 = card(t("a.skin"), "skin");
    c2.id = "skin-card";                       // YOURS-2: "Make it yours" scrolls here
    var sw = el("div", "swatches");
    sw.setAttribute("role", "radiogroup");
    sw.setAttribute("aria-label", t("a.skin"));
    s.skins.forEach(function (k) {
      var b = el("button", "swatch" + (k.id === s.skin ? " on" : ""));
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", k.id === s.skin ? "true" : "false");
      b.setAttribute("data-k", "skin:" + k.id);
      b.title = k.name;
      b.setAttribute("aria-label", k.name);
      b.style.background = k.color;
      b.addEventListener("click", function () { set("skin", k.id); });
      sw.appendChild(b);
    });
    c2.appendChild(sw);
    // MENUICON-1: the menu button's icon (this device; the bar shows it at once)
    if (s.menuIcon) {
      var mi = select(s.menuIcon.choices.map(function (v) { return { value: v, label: t("a.menuicon." + v) }; }), s.menuIcon.now, "menuicon",
        function (v) { set("menuicon", v); });
      c2.appendChild(row(t("a.menuicon"), mi, { forId: mi.id, scope: "menuicon" }));
    }
    if (s.wpaccent) secWpAccent(c2, s.wpaccent);
    host.appendChild(c2);

    if (s.icons) secIcons(host, s.icons);

    var c3 = card(t("a.wallpaper"), "wallpaper");
    c3.id = "wall-card";                       // YOURS-2: "Make it yours" scrolls here
    // WPDIR-1: find a wallpaper by name (here only) and Random
    var wfind = el("input", "wall-find");
    wfind.type = "search";
    wfind.id = "f-wall-find";
    wfind.setAttribute("data-k", "wall:find");
    wfind.placeholder = t("a.wallpaper.find");
    wfind.setAttribute("aria-label", t("a.wallpaper.find"));
    wfind.autocomplete = "off";
    wfind.value = wallQuery;
    var wtop = el("div", "wall-top");
    wtop.appendChild(wfind);
    wtop.appendChild(button(t("a.wallpaper.random"), "wallpaper:random", function () { set("wallpaper:random", 1); }));
    c3.appendChild(wtop);
    var grid = el("div", "walls");
    grid.setAttribute("role", "radiogroup");
    grid.setAttribute("aria-label", t("a.wallpaper"));
    s.wallpapers.forEach(function (w) {
      var make = w.id === "custom" && !w.css;
      var b = el("button", "wall" + (w.id === s.wallpaper ? " on" : "") + (make ? " make" : ""));
      b.type = "button";
      b.setAttribute("data-k", "wall:" + w.id);
      var sugg = !make && w.id === s.suggested;          // SKIN-WP
      if (sugg) b.classList.add("sugg");
      var name = make ? t("a.wallpaper.make") : w.name + (sugg ? " · " + t("a.wallpaper.sugg") : "");
      b.title = name;
      b.setAttribute("aria-label", name);
      if (make) b.innerHTML = ICON.plus;               // static icon
      else {
        b.setAttribute("role", "radio");
        b.setAttribute("aria-checked", w.id === s.wallpaper ? "true" : "false");
        b.style.background = w.css;                    // shell's own CSS
        b.style.backgroundSize = "cover";
        b.style.backgroundPosition = "center";
      }
      b.addEventListener("click", function () { set("wallpaper", w.id); });
      b.setAttribute("data-name", (make ? t("a.wallpaper.make") : w.name || "").toLowerCase());
      grid.appendChild(b);
    });
    c3.appendChild(grid);
    var wnone = el("p", "hint", t("a.wallpaper.find.none"));
    c3.appendChild(wnone);
    function wallFilter() {
      wallQuery = wfind.value;
      var q = wallQuery.trim().toLowerCase(), n = 0;
      [].forEach.call(grid.children, function (b) {
        var hit = !q || b.getAttribute("data-name").indexOf(q) !== -1;
        b.hidden = !hit;
        if (hit) n++;
      });
      wnone.hidden = n > 0;
    }
    wfind.addEventListener("input", wallFilter);
    wallFilter();
    if (s.viz) {                                       // Light show (VIZWALL-1): the style
      var vst = (s.viz.styles || ["glow"]).map(function (v) { return { value: v, label: t("a.wallpaper.viz." + v) }; });
      c3.appendChild(row(t("a.wallpaper.viz.style"), segmented(vst, s.viz.style, "wpviz:style",
        function (v) { set("wpviz:style", v); }, t("a.wallpaper.viz.style")), { stack: true }));
      c3.appendChild(el("p", "hint", t("a.wallpaper.viz.hint")));
      if (WP_STILL.indexOf(s.viz.still) >= 0) c3.appendChild(el("p", "hint wp-still", t("a.wallpaper.still." + s.viz.still)));   // VIZ-SLOW
      else if (s.viz.calm) c3.appendChild(el("p", "hint wp-still", t("a.wallpaper.viz.calm")));   // MU-VIZ-BEAT
    }
    if (s.land) {                                      // Living land: style, motion, another shape
      var lst = (s.land.styles || ["islands"]).map(function (v) { return { value: v, label: t("a.wallpaper.land." + v) }; });
      c3.appendChild(row(t("a.wallpaper.land.style"), segmented(lst, s.land.style, "wpland:style",
        function (v) { set("wpland:style", v); }, t("a.wallpaper.land.style")), { stack: true }));
      c3.appendChild(row(t("a.wallpaper.land.motion"), switchBtn(!!s.land.motion, "wpland:motion",
        function (v) { set("wpland:motion", v); }, t("a.wallpaper.land.motion")), { hint: t("a.wallpaper.land.motion.hint") }));
      c3.appendChild(row(t("a.wallpaper.land.light"), switchBtn(s.land.light !== false, "wpland:light",
        function (v) { set("wpland:light", v); }, t("a.wallpaper.land.light")), { hint: t("a.wallpaper.land.light.hint") }));
      c3.appendChild(actions(button(t("a.wallpaper.land.new"), "wpland:new", function () { set("wpland:new", 1); })));
      c3.appendChild(el("p", "hint", t("a.wallpaper.land.hint")));
    }
    if (s.wxdesk) {                                    // WX-DESK-1: weather on the desktop (this device)
      c3.appendChild(row(t("a.wallpaper.wx"), switchBtn(!!s.wxdesk.on, "wxdesk:on",
        function (v) { set("wxdesk:on", v); }, t("a.wallpaper.wx")), { hint: t("a.wallpaper.wx.hint") }));
      if (s.wxdesk.on && s.wxdesk.none) c3.appendChild(el("p", "hint", t("a.wallpaper.wx.none")));
      else if (s.wxdesk.on && WP_STILL.indexOf(s.wxdesk.still) >= 0) c3.appendChild(el("p", "hint wp-still", t("a.wallpaper.still." + s.wxdesk.still)));   // VIZ-SLOW
    }
    if (s.suggested) c3.appendChild(el("p", "hint", t("a.wallpaper.hint")));
    if (s.wpdir) secWpDir(c3, s.wpdir);                // WPDIR-1
    host.appendChild(c3);

    if (s.me) secMe(host, s.me, s.greet, s.tips);

    if (s.seasonal) secSeasonal(host, s.seasonal);

    // DOCK-CARDS + structure review 9 (Chris 2026-11-22): one choice of
    // bars instead of a Dock switch. "One bar at the bottom" turns the
    // Dock on at the bottom and puts the top bar's cards in it (wide
    // screens; elsewhere they stay in the top bar).
    if (s.dock && typeof s.dock.cards === "boolean" && s.dock.view !== "icons") {   // DOCK-HOME: no bar shown as icons
      var cbar = card(t("k.bars"), "dock");
      var barsNow = s.dock.cards && s.dock.on ? "one" : "two";
      cbar.appendChild(row(t("k.bars"), segmented([{ value: "two", label: t("k.bars.two") }, { value: "one", label: t("k.bars.one") }],
        barsNow, "bars", function (v) { set("bars", v); }, t("k.bars")), { stack: true, hint: t("k.bars.hint") }));
      host.appendChild(cbar);
    }

    if (s.dock) {
      var d = s.dock;
      var c5 = card(t("k.dock"), "dock");
      // DOCK-HOME (launcher 1.11.0): a tablet picks the bar or icons on the
      // desktop; a phone always shows icons, so only the bar's rows go.
      var asIcons = d.view === "icons";
      if (d.views && d.views.length) {
        c5.appendChild(row(t("k.view"), segmented(d.views.map(function (k) {
          return { value: k, label: t("k.view." + k) };
        }), d.view, "dock:view", function (v) { set("dock:view", v); }, t("k.view")), { stack: true, hint: t("k.view.hint") }));
      } else if (asIcons) c5.appendChild(el("p", "hint", t("k.view.phone")));
      if (!asIcons) c5.appendChild(row(t("k.on"), switchBtn(d.on, "dock:on", function (v) { set("dock:on", v); }, t("k.on"))));
      // BADGE-1: counts on the Dock and desktop shortcuts (also with the Dock off)
      if (typeof d.badges === "boolean") c5.appendChild(row(t("k.badges"), switchBtn(d.badges, "dock:badges", function (v) { set("dock:badges", v); }, t("k.badges")), { hint: t("k.badges.hint") }));
      if (asIcons && !d.pinned) c5.appendChild(el("p", "hint", t("k.empty")));
      if (d.on && !asIcons) {
        var sizeRow = row(t("k.size"), null);
        sizeRow.appendChild(segmented(["s", "m", "l"].map(function (k) {
          return { value: k, label: t("k.size." + k) };
        }), d.size, "dock:size", function (v) { set("dock:size", v); }, t("k.size")));
        c5.appendChild(sizeRow);
        if (d.pos && d.positions && d.positions.length) {      // launcher 1.6.0: which edge
          c5.appendChild(row(t("k.pos"), segmented(d.positions.map(function (k) {
            return { value: k, label: t("k.pos." + k) };
          }), d.pos, "dock:pos", function (v) { set("dock:pos", v); }, t("k.pos")),
            { stack: true, hint: d.side && d.side !== d.pos ? t("k.pos.narrow") : t("k.pos.hint") }));
        }
        if (d.style && d.styles && d.styles.length) {
          var stRow = row(t("k.style"), select(d.styles.map(function (k) {
            return { value: k, label: t("k.style." + k) };
          }), d.style, "dock:style", function (v) { set("dock:style", v); }), { forId: "f-dock:style" });
          c5.appendChild(stRow);
        }
        if (d.fine) {
          if (d.hover && d.hovers && d.hovers.length) {
            c5.appendChild(row(t("k.hover"), select(d.hovers.map(function (k) {
              return { value: k, label: t("k.hover." + k) };
            }), d.hover, "dock:hover", function (v) { set("dock:hover", v); }), { forId: "f-dock:hover" }));
          } else {
            c5.appendChild(row(t("k.magnify"), switchBtn(d.magnify, "dock:magnify", function (v) { set("dock:magnify", v); }, t("k.magnify"))));
          }
        }
        c5.appendChild(row(t("k.autohide"), switchBtn(d.autohide, "dock:autohide", function (v) { set("dock:autohide", v); }, t("k.autohide"))));
        c5.appendChild(row(t("k.over"), switchBtn(d.over, "dock:over", function (v) { set("dock:over", v); }, t("k.over"))));
        if (!d.pinned) c5.appendChild(el("p", "hint", t("k.empty")));
      }
      host.appendChild(c5);
    }

    // GALLERY-1 + structure review 8 (Chris 2026-11-22): the widget
    // gallery is the one place to add, remove and order desktop widgets
    // and top bar cards; here only the button that opens it.
    if (s.widgets || s.smartbar) {
      var cw = card(t("g.title"), "widgets");
      cw.appendChild(el("p", "hint", t("g.hint")));
      cw.appendChild(button(t("g.gallery"), "widgets.gallery", function () { act("widgets.gallery"); }, "primary"));
      host.appendChild(cw);
    }

    // Smart top bar (smartbar.js through the shell; none in a single app):
    // how it looks and the live pills; its cards are in the gallery.
    if (s.smartbar) {
      var cb2 = card(t("sb.title"), "smartbar");
      // SB-LIVE: timers, stopwatch and recording show by themselves
      if (typeof s.smartbar.live === "boolean") {
        cb2.appendChild(row(t("sb.live"), switchBtn(s.smartbar.live, "smartbar-live", function (v) { set("smartbar-live", v); }, t("sb.live")),
          { hint: t("sb.live.hint") }));
      }
      cb2.appendChild(el("p", "hint", t("sb.money")));
      if (s.smartbar.looks) {
        var lsel = select(s.smartbar.looks.map(function (v) { return { value: v, label: t("sb.look." + (v || "classic")) }; }),
          s.smartbar.look || "", "smartbar-look", function (v) { set("smartbar-look", v); });
        cb2.appendChild(row(t("sb.look"), lsel, { forId: lsel.id }));
        cb2.appendChild(el("p", "hint", t("sb.look.hint")));
      }
      // ISLAND-1: live pills and what plays in one pill at the top centre
      if (typeof s.smartbar.island === "boolean") {
        cb2.appendChild(row(t("sb.island"), switchBtn(s.smartbar.island, "smartbar-island", function (v) { set("smartbar-island", v); }, t("sb.island")),
          { scope: "sb-island", hint: t("sb.island.hint") }));
      }
      // SBZ-1: where each card sits (left / centre / right) on wide windows.
      if (s.smartbar.zones) {
        var onCards = s.smartbar.list.filter(function (k) { return k.on; });
        if (onCards.length) {
          cb2.appendChild(el("h4", "sub", t("sb.zones")));
          cb2.appendChild(el("p", "hint", t("sb.zones.hint")));
          onCards.forEach(function (k) {
            cb2.appendChild(row(k.name, segmented(["l", "c", "r"].map(function (z) {
              return { value: z, label: t("sb.zone." + z) };
            }), s.smartbar.zones[k.id] || "r", "smartbar-zone:" + k.id, function (v) { set("smartbar-zone:" + k.id, v); }, k.name), { stack: true }));
          });
        }
      }
      host.appendChild(cb2);
    }

    // ZOOM-1: apps grow out of their icon and shrink back (this device)
    if (s.zoom) {
      var cz = card(null);
      cz.appendChild(row(t("a.zoom"), switchBtn(!!s.zoom.on, "zoom", function (v) { set("zoom", v); }, t("a.zoom")),
        { scope: "zoom", hint: t("a.zoom.hint") }));
      // FEEL-1: Calm / Lively / Bouncy for the zoom, menus and panels.
      if (s.zoom.feels) {
        var fs = select(s.zoom.feels.map(function (f) { return { value: f, label: t("a.feel." + f) }; }), s.zoom.feel, "feel",
          function (v) { set("feel", v); });
        cz.appendChild(row(t("a.feel"), fs, { forId: fs.id, hint: t("a.feel.hint") }));
      }
      host.appendChild(cz);
    }

    if (s.pet.available) {
      var c4 = card(null);
      c4.appendChild(row(t("a.pet"), switchBtn(s.pet.on, "pet", function (v) { set("pet", v); }, t("a.pet")),
        { scope: "pet", hint: t("a.pet.hint") }));
      host.appendChild(c4);
    }
  }

  // Night Light (nightlight.js through the shell, NIGHT-1): on/off,
  // when (sunset to sunrise for the Weather app's place, own hours,
  // always) and the warmth. Stays on this device.
  function nlTime(ms) {
    var d = new Date(ms), h = d.getHours(), m = d.getMinutes();
    return (h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m;
  }
  function secNight(host, n) {
    var c = card(t("nl.title"), "night");
    c.appendChild(row(t("nl.on"), switchBtn(n.on, "night:on", function (v) { set("night:on", v); }, t("nl.on")),
      { hint: t("nl.hint") }));
    if (n.on) {
      c.appendChild(segRow(t("nl.when"), segmented(["sun", "times", "always"].map(function (k) {
        return { value: k, label: t("nl.sched." + k) };
      }), n.sched, "night:sched", function (v) { set("night:sched", v); }, t("nl.when")), { stack: true }));
      if (n.sched === "sun") {
        var sunTxt;
        if (!n.sun) sunTxt = t("nl.sun.none", { from: n.fallback.from, to: n.fallback.to });
        else if (n.sun.polar) sunTxt = t(n.sun.polar === "day" ? "nl.sun.polarday" : "nl.sun.polarnight");
        else sunTxt = t(n.sun.place ? "nl.sun.at" : "nl.sun.here", { place: n.sun.place, set: nlTime(n.sun.set), rise: nlTime(n.sun.rise) });
        c.appendChild(el("p", "hint", sunTxt));
      }
      if (n.sched === "times") {
        var hours = (n.hours || []).map(function (h) { return { value: h, label: h }; });
        var pr = el("div", "pair");
        var fl = el("label", "pair-label", t("n.from"));
        fl.htmlFor = "f-night:from";
        pr.appendChild(fl);
        pr.appendChild(select(hours, n.from, "night:from", function (v) { set("night:from", v); }));
        var tl = el("label", "pair-label", t("n.to"));
        tl.htmlFor = "f-night:to";
        pr.appendChild(tl);
        pr.appendChild(select(hours, n.to, "night:to", function (v) { set("night:to", v); }));
        c.appendChild(pr);
      }
      var wr = el("div", "range");
      var w = el("input");
      w.type = "range"; w.min = "0"; w.max = "100"; w.step = "5";
      w.id = "f-night:warmth";
      w.setAttribute("data-k", "night:warmth");
      w.value = String(n.warmth);
      var wv = el("span", "range-val", n.warmth + "%");
      w.addEventListener("input", function () { wv.textContent = w.value + "%"; });
      w.addEventListener("change", function () { set("night:warmth", Number(w.value)); });
      wr.appendChild(w);
      wr.appendChild(wv);
      c.appendChild(row(t("nl.warmth"), wr, { forId: "f-night:warmth" }));
      var now = n.active ? (n.until ? t("nl.now.until", { t: nlTime(n.until) }) : t("nl.now.on"))
        : (n.until ? t("nl.now.next", { t: nlTime(n.until) }) : "");
      if (now) c.appendChild(el("p", "hint", now));
      if (n.gamma) c.appendChild(el("p", "hint", t("nl.gamma")));
    }
    host.appendChild(c);
  }

  // ---------- 4a. Section: Accessibility ----------
  // Text size, high contrast, the focus ring, the colour filter, the
  // pointer size (shell.js 5e, a11yfx.js) and Read aloud (READ-1). All stay on this device;
  // older shells send no s.a11y.
  function secAccessibility(host, s) {
    var a = s.a11y;
    if (!a) { host.appendChild(el("p", "hint card-note", t("noShell"))); return; }
    var c1 = card(t("ac.size"), "a11y");
    c1.appendChild(segmented(a.sizes.map(function (n) {
      return { value: n, label: n + "%" };
    }), a.size, "textSize", function (v) { set("textSize", v); }, t("ac.size")));
    c1.appendChild(el("p", "hint", t("ac.size.hint")));
    if (a.capped) c1.appendChild(el("p", "hint", t("ac.size.capped")));
    host.appendChild(c1);

    var c2 = card(t("ac.contrast"), "a11y");
    c2.appendChild(segmented(["auto", "on", "off"].map(function (k) {
      return { value: k, label: t("ac.contrast." + k) };
    }), a.contrast, "contrast", function (v) { set("contrast", v); }, t("ac.contrast")));
    c2.appendChild(el("p", "hint", t("ac.contrast.hint")));
    if (a.contrast === "auto" && a.high) c2.appendChild(el("p", "hint", t("ac.contrast.now")));
    if (a.forced) c2.appendChild(el("p", "hint", t("ac.forced")));
    host.appendChild(c2);

    var c3 = card(null);
    c3.appendChild(row(t("ac.focus"), switchBtn(a.focus, "focusRing", function (v) { set("focusRing", v); }, t("ac.focus")),
      { scope: "a11y", hint: t("ac.focus.hint") }));
    host.appendChild(c3);

    // Reduce motion and transparency (W2); an older shell sends no motion.
    if ("motion" in a) {
      var c7 = card(null);
      c7.appendChild(row(t("ac.motion"), switchBtn(a.motion, "reduceMotion", function (v) { set("reduceMotion", v); }, t("ac.motion")),
        { scope: "a11y", hint: t("ac.motion.hint") }));
      if (a.motionSys) c7.appendChild(el("p", "hint", t("ac.motion.sys")));
      c7.appendChild(row(t("ac.transp"), switchBtn(a.transp, "reduceTransparency", function (v) { set("reduceTransparency", v); }, t("ac.transp")),
        { scope: "a11y", hint: t("ac.transp.hint") }));
      // GLASS-KEEP: while the system asks for less transparency, the
      // person may keep the glass (an older shell sends no glass).
      if (a.transpSys && "glass" in a) {
        c7.appendChild(row(t("ac.glass"), switchBtn(a.glass, "keepGlass", function (v) { set("keepGlass", v); }, t("ac.glass")),
          { scope: "a11y", hint: t("ac.glass.hint") }));
      } else if (a.transpSys) c7.appendChild(el("p", "hint", t("ac.transp.sys")));
      host.appendChild(c7);
    }

    // Colour filter and pointer size (a11yfx.js); an older bundle sends no fx.
    if (a.fx) {
      var c5 = card(t("ac.filter"), "a11y");
      c5.appendChild(row(t("ac.filter.pick"), select(a.filters.map(function (k) {
        return { value: k, label: t("ac.filter." + k) };
      }), a.filter, "colourFilter", function (v) { set("colourFilter", v); }), { forId: "f-colourFilter" }));
      // Sample colours: the pairs each filter is about, under the filter.
      var sw = el("div", "a11y-swatches");
      sw.setAttribute("role", "img");
      sw.setAttribute("aria-label", t("ac.filter.sample"));
      for (var si = 1; si <= 6; si++) sw.appendChild(el("span", "a11y-sw a11y-sw" + si));
      c5.appendChild(sw);
      if (a.filter !== "off" && a.filter !== "invert") {
        c5.appendChild(segRow(t("ac.filter.strength"), segmented(a.strengths.map(function (n) {
          return { value: n, label: n + "%" };
        }), a.strength, "filterStrength", function (v) { set("filterStrength", v); }, t("ac.filter.strength"))));
      }
      c5.appendChild(el("p", "hint", t("ac.filter.hint")));
      host.appendChild(c5);

      if (a.fine) {
        var c6 = card(t("ac.pointer"), "a11y");
        c6.appendChild(segmented(a.pointers.map(function (k) {
          return { value: k, label: t("ac.pointer." + k) };
        }), a.pointer, "pointerSize", function (v) { set("pointerSize", v); }, t("ac.pointer")));
        c6.appendChild(el("p", "hint", t("ac.pointer.hint")));
        host.appendChild(c6);
      }
    }

    // MAG-1: the magnifier (magnifier.js); an older shell sends no mag.
    if ("mag" in a && a.mags) {
      var cm = card(t("ac.mag"), "a11y");
      var mdec = LANG === "en" ? "." : ",";
      cm.appendChild(row(t("ac.mag.on"), switchBtn(!!a.mag, "magOn", function (v) { set("magnifier", v ? a.magLast : 0); }, t("ac.mag.on")),
        { hint: t("ac.mag.hint") }));
      cm.appendChild(segRow(t("ac.mag.zoom"), segmented(a.mags.map(function (n) {
        return { value: n, label: String(n).replace(".", mdec) + "\u00d7" };
      }), a.mag || a.magLast, "magZoom", function (v) { set("magnifier", Number(v)); }, t("ac.mag.zoom"))));
      cm.appendChild(row(t("ac.mag.focus"), switchBtn(a.magFocus, "magFocus", function (v) { set("magFocus", v); }, t("ac.mag.focus")),
        { hint: t("ac.mag.focus.hint") }));
      host.appendChild(cm);
    }

    // READ-1: Read aloud (shell.js window.orosRead, readaloud.js), off by
    // default, this device only; older shells send no s.read.
    var r = s.read;
    if (r) {
      var c7 = card(t("ac.read"), "read");
      c7.appendChild(row(t("ac.read.on"), switchBtn(r.on, "readAloud", function (v) { set("readAloud", v); }, t("ac.read.on")),
        { hint: t("ac.read.hint") }));
      if (r.on) {
        var dec = LANG === "en" ? "." : ",";
        c7.appendChild(segRow(t("ac.read.rate"), segmented(r.rates.map(function (n) {
          return { value: n, label: String(n).replace(".", dec) + "\u00d7" };
        }), r.rate, "readRate", function (v) { set("readRate", v); }, t("ac.read.rate"))));
      }
      // W2: a voice per language, from this device's own voices, with Test
      if (r.on && r.voices && r.voices.length) {
        r.voices.forEach(function (g) {
          // VOICE-1: orOS's own natural voice for this language, if there is one
          var nv = (r.natural || []).filter(function (n) { return n.lang === g.lang; })[0] || null;
          // VOICE-3: a language may have more than one (English: Heart, Michael)
          var natOpt = !nv ? [] : (nv.voices || [{ id: nv.id, name: nv.name, ready: nv.ready }]).filter(function (v) { return v.ready; })
            .map(function (v) { return { value: "oros:" + v.id, label: t("ac.read.nat.opt", { name: v.name }) }; });
          var vr = row(voiceLabel(g.lang), null, g.list.length || natOpt.length ? null : { hint: t("ac.read.novoices") });
          if (g.list.length || natOpt.length) {
            var opts = [{ value: "", label: t("ac.read.auto") }].concat(natOpt, g.list.map(function (v) {
              return { value: v.uri, label: v.name + (v.lang ? " (" + v.lang + ")" : "") };
            }));
            var sel = select(opts, g.pick, "readVoice-" + g.lang, function (val) { set("readVoice", { lang: g.lang, uri: val }); });
            sel.setAttribute("aria-label", voiceLabel(g.lang));
            vr.appendChild(actions(sel, button(t("ac.read.test"), "readTest-" + g.lang, function () { act("read.test", g.lang); })));
          }
          c7.appendChild(vr);
          if (nv) c7.appendChild(natRow(nv));
        });
        c7.appendChild(el("p", "hint", t("ac.read.voices.hint")));
      }
      if (!r.available) c7.appendChild(el("p", "hint", t("ac.read.none")));
      if (r.strict) c7.appendChild(el("p", "hint", t("ac.read.strict")));
      host.appendChild(c7);
    }

    // LANG-DL Λ4: a language added in Settings › Languages has no label of
    // its own: "Spanish voice" / "Φωνή για ισπανικά" from the browser's names.
    function voiceLabel(l) {
      if (/^(en|el|de)$/.test(l)) return t("ac.read.voice." + l);
      var nm = l;
      try { nm = new Intl.DisplayNames([LANG], { type: "language" }).of(l) || l; } catch (e) {}
      return t("ac.read.voice.x", { name: LANG === "el" ? nm.toLocaleLowerCase("el") : nm });
    }
    // VOICE-1: download, progress and removal of a natural voice. The
    // licence is said before the download (CC BY-NC 4.0 for Joy, CC0 for Thorsten).
    function natRow(nv) {
      var free = nv.free ? ".free" : "";   // VOICE-2: a voice free for any use (CC0) says so
      var hint = nv.err ? t("ac.read.nat.err") : nv.ready ? t("ac.read.nat.ready" + free, { licence: nv.licence })
        : t("ac.read.nat.hint" + free, { mb: nv.mb, licence: nv.licence });
      var nr = row(t(nv.many ? "ac.read.nat.many" : "ac.read.nat", { name: nv.name }), null, { hint: hint });
      var btns;
      if (nv.pct != null) {
        btns = actions(el("span", "hint", t("ac.read.nat.pct", { pct: nv.pct })),
          button(t("ac.read.nat.cancel"), "readNatCancel-" + nv.lang, function () { act("read.natCancel"); }));
      } else if (nv.ready) {
        btns = actions(button(t("ac.read.nat.remove"), "readNatRemove-" + nv.lang, function () { act("read.natRemove", nv.lang); }));
      } else {
        btns = actions(button(t("ac.read.nat.get", { mb: nv.mb }), "readNatGet-" + nv.lang, function () { act("read.natGet", nv.lang); }, "primary"));
      }
      nr.appendChild(btns);
      return nr;
    }

    // FM-5: the font of orOS (chosen on a font's page in Fonts)
    if ("font" in a) {
      var c4 = card(t("ac.font"), "a11y");
      var fr = row(a.font ? a.font.name : t("ac.font.nunito"), null, { hint: t("ac.font.hint") });
      c4.appendChild(fr);
      var fb = [button(t("ac.font.choose"), "ac.font.choose", function () { go("fonts", true); })];
      if (a.font) fb.push(button(t("ac.font.back"), "ac.font.back", function () { set("uiFont", null); }));
      c4.appendChild(actions.apply(null, fb));
      host.appendChild(c4);
    }
  }

  // Seasonal decorations (seasonal.js through the shell): a main
  // switch, motion, amount, the Christmas piece, and per event a
  // switch and "Try it now" (which closes Settings to show it).
  function segRow(label, seg, opts) {    // like the Dock's Size row
    var r = row(label, null, opts);
    r.appendChild(seg);
    return r;
  }
  function secSeasonal(host, z) {
    var c = card(t("z.title"), "seasonal");
    // Off turns everything under it off too: a kept or previewed
    // decoration stops, and the rows below hide until it is on again
    // (their values stay, so turning it back on brings them back).
    c.appendChild(row(t("z.on"), switchBtn(z.on, "seasonal:on", function (v) {
      set("seasonal:on", v);
      if (!v && z.showing && z.showing.mode !== "auto") act("seasonal.stop");
    }, t("z.on")), { hint: t("z.hint") }));
    if (z.on && z.showing && z.showing.mode !== "auto") {
      var msg = z.showing.mode === "kept" ? t("z.kept", { name: z.showing.name, until: z.showing.until })
                                          : t("z.previewing", { name: z.showing.name });
      var pr = row(msg, actions(
        z.showing.mode === "preview" ? button(t("z.keep"), "seasonal.keep", function () { act("seasonal.keep"); }, "primary") : null,
        button(t("z.stop"), "seasonal.stop", function () { act("seasonal.stop"); })), { stack: true });
      c.appendChild(pr);
    }
    if (z.on) {
      c.appendChild(segRow(t("z.motion"), segmented([
        { value: "auto", label: t("z.motion.auto") }, { value: "still", label: t("z.motion.still") }
      ], z.motion, "seasonal:motion", function (v) { set("seasonal:motion", v); }, t("z.motion")),
        { hint: z.reduced ? t("z.reduced") : (z.lowBattery ? t("z.battery") : (z.slow ? t("z.slow") : null)) }));
      c.appendChild(segRow(t("z.amount"), segmented(["low", "mid", "high"].map(function (k) {
        return { value: k, label: t("z.amount." + k) };
      }), z.amount, "seasonal:amount", function (v) { set("seasonal:amount", v); }, t("z.amount"))));
      c.appendChild(segRow(t("z.xmas"), segmented([
        { value: "tree", label: t("z.xmas.tree") }, { value: "boat", label: t("z.xmas.boat") }
      ], z.xmas, "seasonal:xmas", function (v) { set("seasonal:xmas", v); }, t("z.xmas"))));
      if (z.easter) {
        c.appendChild(segRow(t("z.easter"), segmented([
          { value: "orthodox", label: t("z.easter.orthodox") }, { value: "western", label: t("z.easter.western") }
        ], z.easter, "seasonal:easter", function (v) { set("seasonal:easter", v); }, t("z.easter"))));
      }
      if (z.todayEvent) {
        c.appendChild(row(z.hidden ? t("z.hidden") : t("z.today", { name: z.todayEvent.name }), actions(
          button(z.hidden ? t("z.showToday") : t("z.hideToday"), "seasonal.hide",
            function () { act("seasonal.hide", !z.hidden); }))));
      }
    }
    function evRow(ev) {
      var when = ev.id === "birthday" && !ev.from ? t("z.bday.unset")
               : (ev.one ? ev.from : ev.from + " – " + ev.to);
      var r = row(ev.name, switchBtn(ev.on, "seasonal:ev." + ev.id, function (v) { set("seasonal:ev." + ev.id, v); }, ev.name),
        { hint: when + (ev.now ? " · " + t("z.now") : "") });
      if (ev.id === "birthday" && z.bday !== undefined) r.appendChild(bdayPicker(z.bday));
      r.appendChild(actions(button(t("z.try"), "seasonal.preview:" + ev.id, function () { act("seasonal.preview", ev.id); })));
      c.appendChild(r);
    }
    if (!z.on) { host.appendChild(c); return; }
    c.appendChild(el("h4", "sub", t("z.events")));
    z.events.filter(function (ev) { return !ev.season; }).forEach(evRow);
    var seasons = z.events.filter(function (ev) { return ev.season; });
    if (seasons.length) {
      c.appendChild(el("h4", "sub", t("z.seasons")));
      c.appendChild(el("p", "hint", t("z.seasons.hint")));
      seasons.forEach(evRow);
    }
    host.appendChild(c);
  }

  // Day + month of the birthday ("MM-DD", no year). Saved once both
  // are picked; both empty clears it. The day is clamped to the month.
  var MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  function bdayPicker(cur) {
    var wrap = el("div", "actions");
    var m0 = cur ? +cur.slice(0, 2) : 0, d0 = cur ? +cur.slice(3) : 0;
    var day = select([{ value: "", label: t("z.bday.day") }].concat(Array.apply(null, Array(31)).map(function (x, i) {
      return { value: String(i + 1), label: String(i + 1) };
    })), d0 ? String(d0) : "", "seasonal:bday:d", save);
    var months = t("z.months").split(",");
    var mon = select([{ value: "", label: t("z.bday.month") }].concat(months.map(function (n, i) {
      return { value: String(i + 1), label: n };
    })), m0 ? String(m0) : "", "seasonal:bday:m", save);
    day.setAttribute("aria-label", t("z.bday.day"));
    mon.setAttribute("aria-label", t("z.bday.month"));
    function save() {
      var m = +mon.value, d = +day.value;
      if (!m && !d) { set("seasonal:bday", ""); return; }
      if (!m || !d) return;                        // wait for the other half
      d = Math.min(d, MONTH_DAYS[m - 1]);
      set("seasonal:bday", (m < 10 ? "0" : "") + m + "-" + (d < 10 ? "0" : "") + d);
    }
    wrap.appendChild(day);
    wrap.appendChild(mon);
    return wrap;
  }

  // ---------- 4b. Section: Menu (which apps the menu lists) ----------
  var menuFilter = "";       // memory only: the list's find field

  function secMenu(host, s) {
    var c = card(t("m.apps"), "menu");
    if (!s.menu) {
      c.appendChild(el("p", "hint", t("m.none")));
      host.appendChild(c);
      return;
    }
    var total = s.menu.length;
    var shownN = s.menu.filter(function (a) { return a.shown; }).length;
    c.appendChild(el("p", "hint", t("m.hint")));
    var showAll = button(t("m.showAll"), "m.showAll", function () { act("menu.showAll"); });
    var hideAll = button(t("m.hideAll"), "m.hideAll", function () { act("menu.hideAll"); });
    showAll.disabled = shownN === total;
    hideAll.disabled = shownN === 0;
    if (s.menuProfiles) {
      // Home, Work, School…: the first-run screen, over the current menu.
      var prof = button(t("m.profiles"), "m.profiles", function () { act("menu.profiles"); });
      c.appendChild(actions(showAll, hideAll, prof));
    } else c.appendChild(actions(showAll, hideAll));
    c.appendChild(el("p", "m-count", t("m.count", { n: shownN, total: total })));

    var find = el("input", "m-find");
    find.type = "text";
    find.id = "f-menu-find";
    find.autocomplete = "off";
    find.spellcheck = false;
    find.placeholder = t("m.filter");
    find.setAttribute("aria-label", t("m.filter"));
    find.setAttribute("data-k", "menu-find");
    find.value = menuFilter;
    find.addEventListener("input", function () { menuFilter = find.value; render(); });
    find.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && find.value) {
        e.preventDefault();
        e.stopPropagation();
        menuFilter = "";
        render();
      }
    });
    c.appendChild(find);

    var groups = C.menuGroups(s.menu, menuFilter, LANG);
    if (!groups.length) c.appendChild(el("p", "hint", t("m.filter.none")));
    groups.forEach(function (g) {
      c.appendChild(el("h4", "m-cat", g.name));
      var list = el("div", "checks");
      g.apps.forEach(function (a) {
        var lab = el("label", "check");
        var cb = el("input");
        cb.type = "checkbox";
        cb.checked = !!a.shown;
        cb.setAttribute("data-k", "menu:" + a.id);
        cb.addEventListener("change", function () { set("menu:" + a.id, cb.checked); });
        lab.appendChild(cb);
        lab.appendChild(el("span", null, a.name));
        lab.title = a.name;
        list.appendChild(lab);
      });
      c.appendChild(list);
    });
    host.appendChild(c);
  }

  // ---------- 5. Section: Notifications ----------
  // [{ id, name }] of Ringtone Composer (shell, stickies/host.js)
  function melodyList() {
    var p = parentWin();
    try { return p && p.orosMelodies && typeof p.orosMelodies.list === "function" ? p.orosMelodies.list() : []; }
    catch (e) { return []; }
  }

  function nSet(name, value) {
    var N = notifs();
    if (N) N.setSetting(name, value);
    render();
  }

  function secNotifications(host, s) {
    var N = notifs();
    if (!N) { host.appendChild(el("p", "hint", t("n.none"))); return; }
    var on = !!N.getSetting("enabled", true);

    var c1 = card(null);
    c1.appendChild(row(t("n.enabled"), switchBtn(on, "n.enabled", function (v) { nSet("enabled", v); }, t("n.enabled")),
      { scope: "notifications" }));
    c1.appendChild(actions(button(t("n.test"), "n.test", function () {
      N.fireToast({ id: "test_" + Date.now(), ns: "system", type: "test",
                    title: t("n.test.title"), body: t("n.test.body") }, false);
    })));
    host.appendChild(c1);
    secPhoneReminders(host);
    secWebPush(host);
    secComputer(host, N);

    var c2 = card(null);
    c2.appendChild(row(t("n.position"), select(C.POSITIONS.map(function (p) {
      return { value: p, label: t("n.pos." + p) };
    }), N.getSetting("position", "bottom-right"), "n.position", function (v) { nSet("position", v); }),
      { forId: "f-n.position" }));
    c2.appendChild(row(t("n.style"), select(C.STYLES.map(function (v) {
      return { value: v, label: v.charAt(0).toUpperCase() + v.slice(1) };
    }), N.getSetting("style", "oros"), "n.style", function (v) { nSet("style", v); }),
      { forId: "f-n.style" }));
    // the built-in sounds, then the Ringtone Composer melodies ("rt:<id>")
    var sndCur = String(N.getSetting("sound", "none")), sndOpts = C.SOUNDS.map(function (v) {
      return { value: v, label: t("n.sound." + v) };
    });
    melodyList().forEach(function (m) { sndOpts.push({ value: "rt:" + m.id, label: t("n.sound.rt", { name: m.name || "…" }) }); });
    if (/^rt:/.test(sndCur) && !sndOpts.some(function (o) { return o.value === sndCur; })) sndOpts.push({ value: sndCur, label: t("n.sound.gone") });
    c2.appendChild(row(t("n.sound"), select(sndOpts, sndCur, "n.sound", function (v) { nSet("sound", v); }),
      { forId: "f-n.sound" }));

    var volWrap = el("div", "range");
    var vol = el("input");
    vol.type = "range"; vol.min = "0"; vol.max = "1"; vol.step = "0.05";
    vol.id = "f-n.volume";
    vol.setAttribute("data-k", "n.volume");
    var v0 = Number(N.getSetting("soundVolume", 0.7));
    vol.value = String(isFinite(v0) ? v0 : 0.7);
    var pct = el("span", "range-val", Math.round(Number(vol.value) * 100) + "%");
    vol.addEventListener("input", function () { pct.textContent = Math.round(Number(vol.value) * 100) + "%"; });
    vol.addEventListener("change", function () { nSet("soundVolume", Number(vol.value)); });
    volWrap.appendChild(vol);
    volWrap.appendChild(pct);
    c2.appendChild(row(t("n.volume"), volWrap, { forId: "f-n.volume" }));

    c2.appendChild(row(t("n.duration"), select(C.DURATIONS.map(function (d) {
      return { value: d, label: (d / 1000) + " s" };
    }), N.getSetting("duration", 5000), "n.duration", function (v) { nSet("duration", parseInt(v, 10)); }),
      { forId: "f-n.duration" }));
    host.appendChild(c2);
    if (s && s.uisounds) secUiSounds(host, s.uisounds);

    secFocus(host, N);
    if (s && s.gamemode) secGameMode(host, s.gamemode);

    var known = (typeof N.getKnownApps === "function") ? N.getKnownApps() : [];
    if (known.length) {
      var c4 = card(t("n.apps"));
      var list = el("div", "checks");
      known.forEach(function (id) {
        var lab = el("label", "check");
        var cb = el("input");
        cb.type = "checkbox";
        cb.checked = !!N.getAppToggle(id);
        cb.setAttribute("data-k", "n.app:" + id);
        cb.addEventListener("change", function () {
          N.setAppToggle(id, cb.checked);
          render();
        });
        lab.appendChild(cb);
        lab.appendChild(el("span", null, id === "system" ? "orOS" : id === "discover" ? t("n.discover") : id === "programs" ? t("n.programs") : appName(id)));
        list.appendChild(lab);
      });
      c4.appendChild(list);
      host.appendChild(c4);
    }
  }

  // Interface sounds (UISND-1, shell): off by default, this device only;
  // three packs from oros-sounds, a volume and a Try button.
  function secUiSounds(host, u) {
    var c = card(t("us.title"), "uisounds");
    c.appendChild(el("p", "hint", t("us.hint")));
    c.appendChild(row(t("us.on"), switchBtn(!!u.on, "uisnd:on", function (v) { set("uisnd:on", v); }, t("us.on"))));
    if (u.on) {
      var ps = select(u.packs.map(function (p) { return { value: p, label: t("us.pack." + p) }; }), u.pack, "uisnd-pack",
        function (v) { set("uisnd:pack", v); });
      c.appendChild(row(t("us.pack"), ps, { forId: ps.id }));
      var wrap = el("div", "range");
      var vol = el("input");
      vol.type = "range"; vol.min = "0"; vol.max = "100"; vol.step = "5";
      vol.id = "f-uisnd-vol";
      vol.setAttribute("data-k", "uisnd:vol");
      vol.value = String(u.vol);
      var pct = el("span", "range-val", u.vol + "%");
      vol.addEventListener("input", function () { pct.textContent = vol.value + "%"; });
      vol.addEventListener("change", function () { set("uisnd:vol", Number(vol.value)); });
      wrap.appendChild(vol);
      wrap.appendChild(pct);
      c.appendChild(row(t("us.vol"), wrap, { forId: "f-uisnd-vol" }));
      c.appendChild(actions(button(t("us.try"), "uisnd:try", function () { set("uisnd:try", true); })));
    }
    host.appendChild(c);
  }

  // Game mode (GAMEMODE-1): off by default, this device only. While a
  // game from the Games category runs full screen, notifications stay
  // silent and the top bar and the Dock step aside.
  function secGameMode(host, g) {
    var c = card(t("gm.title"), "gamemode");
    c.appendChild(el("p", "hint", t("gm.hint")));
    var r = row(t("gm.on"), switchBtn(!!g.on, "gamemode", function (v) { set("gamemode", v); }, t("gm.on")));
    if (g.on) r.appendChild(el("div", "hint", t(g.active ? "gm.now.on" : "gm.now.off")));
    c.appendChild(r);
    host.appendChild(c);
  }

  // Focus modes (FOCUS-1, focus.js in the shell). Do Not Disturb and
  // quiet hours became modes (Chris 2026-11-17, D2): quiet hours are
  // the Sleep mode's schedule. The active mode holds on all devices
  // (D1). Mode names are the person's text: textContent / value only.
  var focusSel = "dnd";
  function focusApi() {
    var p = parentWin();
    try { var F = p && p.orosFocus; return (F && typeof F.list === "function") ? F : null; } catch (e) { return null; }
  }
  function secFocus(host, N) {
    var F = focusApi();
    var q = C.readQuiet(N.getSetting("quietHours", {}));
    var c3 = card(t("n.focus"), "notifications");
    if (F) c3.appendChild(el("p", "hint", t("n.focus.hint")));
    if (F) {
      var a = F.active();
      var nowTxt = !a ? t("n.focus.none")
        : a.until ? t("n.focus.until", { name: a.name, t: linkTime(a.until) })
        : t("n.focus.on", { name: a.name });
      if (a && a.by !== "manual") nowTxt += " · " + t("n.focus.by." + a.by);
      var nowRow = row(t("n.focus.now"), a ? button(t("n.focus.stop"), "n.focus.stop", function () { F.stop(); render(); }) : null);
      nowRow.appendChild(el("div", "hint", nowTxt));
      c3.appendChild(nowRow);
    }
    // The Sleep schedule = quiet hours (old devices keep reading it).
    c3.appendChild(row(t("n.quiet"), switchBtn(q.enabled, "n.quiet", function (v) {
      nSet("quietHours", C.quietValue(v, q.start, q.end));
    }, t("n.quiet")), { hint: t(F ? "n.quiet.hint2" : "n.quiet.hint") }));
    var hours = [];
    for (var h = 0; h <= 23; h++) hours.push({ value: h, label: C.hourLabel(h) });
    var qRow = el("div", "pair");
    var fromLab = el("label", "pair-label", t("n.from"));
    fromLab.htmlFor = "f-n.from";
    qRow.appendChild(fromLab);
    qRow.appendChild(select(hours, q.start, "n.from", function (v) {
      nSet("quietHours", C.quietValue(q.enabled, parseInt(v, 10), q.end));
    }));
    var toLab = el("label", "pair-label", t("n.to"));
    toLab.htmlFor = "f-n.to";
    qRow.appendChild(toLab);
    qRow.appendChild(select(hours, q.end, "n.to", function (v) {
      nSet("quietHours", C.quietValue(q.enabled, q.start, parseInt(v, 10)));
    }));
    c3.appendChild(qRow);
    host.appendChild(c3);
    if (!F) return;

    // One mode at a time: pick it, start it, change it.
    var modes = F.list();
    if (!modes.some(function (m) { return m.id === focusSel; })) focusSel = modes[0].id;
    var m = modes.filter(function (x) { return x.id === focusSel; })[0];
    var c5 = card(t("n.focus.modes"));
    c5.appendChild(row(t("n.focus.mode"), select(modes.map(function (x) {
      return { value: x.id, label: x.name };
    }), focusSel, "n.focus.mode", function (v) { focusSel = v; render(); }), { forId: "f-n.focus.mode" }));
    var running = a && a.id === m.id;
    c5.appendChild(actions(
      running ? button(t("n.focus.stop"), "n.focus.stop2", function () { F.stop(); render(); })
              : button(t("n.focus.start"), "n.focus.start", function () { F.start(m.id, { until: 0 }); render(); }, "primary"),
      modes.length - 4 < F.model.MAX_OWN ? button(t("n.focus.add"), "n.focus.add", function () {
        var id = F.add(t("n.focus.newname", { n: modes.length - 3 }), "star");
        if (id) focusSel = id;
        render();
      }) : null));

    var nameIn = el("input");
    nameIn.id = "f-n.focus.name";
    nameIn.type = "text";
    nameIn.maxLength = 40;
    nameIn.autocomplete = "off";
    nameIn.setAttribute("data-k", "n.focus.name");
    nameIn.value = m.own || "";
    nameIn.placeholder = m.builtin ? t("n.focus.m." + m.id) : "";
    nameIn.addEventListener("change", function () { F.edit(m.id, { name: nameIn.value }); render(); });
    var nameBox = el("div", "pass-row");
    nameBox.appendChild(nameIn);
    c5.appendChild(row(t("n.focus.name"), nameBox, { forId: "f-n.focus.name", hint: m.builtin ? t("n.focus.name.hint") : null }));
    c5.appendChild(row(t("n.focus.icon"), select(F.model.ICONS.map(function (ic) {
      return { value: ic, label: t("n.focus.ic." + ic) };
    }), m.icon, "n.focus.icon", function (v) { F.edit(m.id, { icon: v }); render(); }), { forId: "f-n.focus.icon" }));

    focusWhen(c5, F, m);
    focusHide(c5, F, m);

    if (m.locked) {
      c5.appendChild(row(t("n.focus.allow"), null, { hint: t("n.focus.allow.none") }));
    } else {
      var known = (typeof N.getKnownApps === "function") ? N.getKnownApps() : [];
      var allowRow = row(t("n.focus.allow"), null, { hint: t("n.focus.allow.hint") });
      var list = el("div", "checks");
      known.forEach(function (id) {
        var lab = el("label", "check");
        var cb = el("input");
        cb.type = "checkbox";
        cb.checked = m.allow.indexOf(id) >= 0;
        cb.setAttribute("data-k", "n.focus.allow:" + id);
        cb.addEventListener("change", function () {
          var next = m.allow.filter(function (x) { return x !== id; });
          if (cb.checked) next.push(id);
          F.edit(m.id, { allow: next });
          render();
        });
        lab.appendChild(cb);
        lab.appendChild(el("span", null, id === "system" ? "orOS" : id === "discover" ? t("n.discover") : id === "programs" ? t("n.programs") : appName(id)));
        list.appendChild(lab);
      });
      allowRow.appendChild(list);
      c5.appendChild(allowRow);
    }
    if (!m.builtin) {
      c5.appendChild(actions(confirmBtn(t("n.focus.remove"), t("n.focus.remove.sure"), "n.focus.remove", function () {
        F.remove(m.id);
        focusSel = "dnd";
        render();
      }, "danger")));
    }
    host.appendChild(c5);
    focusDigest(host, F, N);
  }

  // The notification summary (Focus F4, D4): the chosen apps' notices
  // wait quietly in the bell; at each chosen time one notice counts them.
  function focusDigest(host, F, N) {
    if (typeof F.digest !== "function") return;
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    var d = F.digest();
    var c6 = card(t("n.focus.sum"));
    c6.appendChild(row(t("n.focus.sum"), switchBtn(d.on, "n.focus.sum", function (v) {
      F.setDigest({ on: v, times: v && !d.times.length ? [36] : d.times });
      render();
    }, t("n.focus.sum")), { hint: t("n.focus.sum.hint") }));
    if (d.on) {
      var halves = [];
      for (var i = 0; i < 48; i++) halves.push({ value: i, label: pad(Math.floor(i / 2)) + ":" + (i % 2 ? "30" : "00") });
      var tr = row(t("n.focus.sum.times"), null);
      var tl = el("div", "sum-times");
      d.times.forEach(function (h, k) {
        var one = el("div", "sum-time");
        var s1 = select(halves, h, "n.focus.sum.t" + k, function (v) {
          var next = d.times.slice();
          next[k] = parseInt(v, 10);
          F.setDigest({ times: next });
          render();
        });
        s1.setAttribute("aria-label", t("n.focus.sum.times") + " " + (k + 1));
        one.appendChild(s1);
        var rm = button("×", "n.focus.sum.rm" + k, function () {
          F.setDigest({ times: d.times.filter(function (x, j) { return j !== k; }) });
          render();
        });
        rm.setAttribute("aria-label", t("n.focus.sum.rm"));
        one.appendChild(rm);
        tl.appendChild(one);
      });
      tr.appendChild(tl);
      c6.appendChild(tr);
      if (d.times.length < F.model.MAX_TIMES) {
        c6.appendChild(actions(button(t("n.focus.sum.add"), "n.focus.sum.add", function () {
          var next = d.times.slice(), h2 = d.times.length ? (d.times[d.times.length - 1] + 8) % 48 : 36;
          while (next.indexOf(h2) >= 0) h2 = (h2 + 1) % 48;
          next.push(h2);
          F.setDigest({ times: next });
          render();
        })));
      }
      var known = (typeof N.getKnownApps === "function") ? N.getKnownApps() : [];
      var ar = row(t("n.focus.sum.apps"), null, { hint: t("n.focus.sum.apps.hint") });
      var al = el("div", "checks");
      known.filter(function (id) { return id !== "system"; }).forEach(function (id) {
        var lab = el("label", "check");
        var cb = el("input");
        cb.type = "checkbox";
        cb.checked = d.apps.indexOf(id) >= 0;
        cb.setAttribute("data-k", "n.focus.sum.app:" + id);
        cb.addEventListener("change", function () {
          var next = d.apps.filter(function (x) { return x !== id; });
          if (cb.checked) next.push(id);
          F.setDigest({ apps: next });
          render();
        });
        lab.appendChild(cb);
        lab.appendChild(el("span", null, id === "discover" ? t("n.discover") : id === "programs" ? t("n.programs") : appName(id)));
        al.appendChild(lab);
      });
      ar.appendChild(al);
      c6.appendChild(ar);
      if (!d.times.length || !d.apps.length) c6.appendChild(el("div", "hint", t("n.focus.sum.empty")));
    }
    c6.appendChild(el("p", "hint", t("n.focus.sum.end")));
    host.appendChild(c6);
  }

  // What a mode hides while it runs (Focus F3, D3: the desktop and the
  // Dock only; the menu and search still find every app).
  function focusHide(c5, F, m) {
    var p = parentWin();
    var hide = m.hide || { widgets: [], apps: [] };
    var put = function (k, id, on) {
      var next = { widgets: hide.widgets.slice(), apps: hide.apps.slice(), cards: (hide.cards || []).slice() };
      next[k] = next[k].filter(function (x) { return x !== id; });
      if (on) next[k].push(id);
      F.edit(m.id, { hide: next });
      render();
    };
    var box = function (k, id, label) {
      var lab = el("label", "check");
      var cb = el("input");
      cb.type = "checkbox";
      cb.checked = (hide[k] || []).indexOf(id) >= 0;
      cb.setAttribute("data-k", "n.focus.hide." + k + ":" + id);
      cb.addEventListener("change", function () { put(k, id, cb.checked); });
      lab.appendChild(cb);
      lab.appendChild(el("span", null, label));
      return lab;
    };
    var ws = null, pl = null;
    try { ws = p && p.orosWidgets && p.orosWidgets.snapshot(); } catch (e) {}
    try { pl = p && p.orosLauncher && typeof p.orosLauncher.placed === "function" ? p.orosLauncher.placed() : null; } catch (e) {}
    var wl = el("div", "checks");
    var wNames = {};
    ((ws && ws.list) || []).forEach(function (w) { wNames[w.id] = w.name; });
    var kinds = ((ws && ws.list) || []).filter(function (w) { return w.on; }).map(function (w) { return w.id; });
    hide.widgets.forEach(function (k) { if (kinds.indexOf(k) < 0) kinds.push(k); });
    kinds.forEach(function (k) { wl.appendChild(box("widgets", k, wNames[k] || k)); });
    var ids = [];
    if (pl) pl.desk.concat(pl.dock).forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); });
    hide.apps.forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); });
    var al = el("div", "checks");
    ids.forEach(function (id) { al.appendChild(box("apps", id, appName(id))); });
    // FOCUS-CARDS: the smart bar's cards (the ones on, and any already hidden)
    var sb = null;
    try { sb = p && p.orosSmartBar && p.orosSmartBar.snapshot(); } catch (e) {}
    var cNames = {}, cards = [];
    ((sb && sb.list) || []).forEach(function (c) { cNames[c.id] = c.name; if (c.on) cards.push(c.id); });
    (hide.cards || []).forEach(function (k) { if (cards.indexOf(k) < 0) cards.push(k); });
    var cl = el("div", "checks");
    cards.forEach(function (k) { cl.appendChild(box("cards", k, cNames[k] || k)); });
    var r = row(t("n.focus.hide"), null, { hint: t("n.focus.hide.hint") });
    if (kinds.length) { r.appendChild(el("div", "hint", t("n.focus.hide.widgets"))); r.appendChild(wl); }
    if (ids.length) { r.appendChild(el("div", "hint", t("n.focus.hide.apps"))); r.appendChild(al); }
    if (cards.length) { r.appendChild(el("div", "hint", t("n.focus.hide.cards"))); r.appendChild(cl); }
    if (!kinds.length && !ids.length && !cards.length) r.appendChild(el("div", "hint", t("n.focus.hide.none")));
    c5.appendChild(r);
  }

  // When a mode turns on by itself (Focus F2): a weekly schedule
  // (Sleep: the quiet hours above) and a Calendar event.
  function focusWhen(c5, F, m) {
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    if (m.id === "sleep") {
      c5.appendChild(row(t("n.focus.sched"), null, { hint: t("n.focus.sched.sleep") }));
    } else {
      var sc = m.sched || { on: false, days: [1, 2, 3, 4, 5], from: 18, to: 34 };
      var put = function (patch) {
        var next = { on: sc.on, days: sc.days.slice(), from: sc.from, to: sc.to };
        Object.keys(patch).forEach(function (k) { next[k] = patch[k]; });
        F.edit(m.id, { sched: next });
        render();
      };
      c5.appendChild(row(t("n.focus.sched"), switchBtn(sc.on, "n.focus.sched", function (v) { put({ on: v }); }, t("n.focus.sched")),
        { hint: t("n.focus.sched.hint") }));
      if (sc.on) {
        var lang = document.documentElement.lang || undefined;
        var dl = el("div", "checks");
        dl.setAttribute("role", "group");
        dl.setAttribute("aria-label", t("n.focus.days"));
        [1, 2, 3, 4, 5, 6, 0].forEach(function (d) {
          var lab = el("label", "check");
          var cb = el("input");
          cb.type = "checkbox";
          cb.checked = sc.days.indexOf(d) >= 0;
          cb.setAttribute("data-k", "n.focus.day:" + d);
          cb.addEventListener("change", function () {
            var next = sc.days.filter(function (x) { return x !== d; });
            if (cb.checked) next.push(d);
            put({ days: next });
          });
          lab.appendChild(cb);
          // 2026-11-15 was a Sunday: the browser names the day
          lab.appendChild(el("span", null, new Date(2026, 10, 15 + d).toLocaleDateString(lang, { weekday: "short" })));
          dl.appendChild(lab);
        });
        c5.appendChild(row(t("n.focus.days"), dl));
        var halves = [];
        for (var i = 0; i < 48; i++) halves.push({ value: i, label: pad(Math.floor(i / 2)) + ":" + (i % 2 ? "30" : "00") });
        var pr = el("div", "pair");
        var fl = el("label", "pair-label", t("n.from"));
        fl.htmlFor = "f-n.focus.from";
        pr.appendChild(fl);
        pr.appendChild(select(halves, sc.from, "n.focus.from", function (v) { put({ from: parseInt(v, 10) }); }));
        var tl = el("label", "pair-label", t("n.to"));
        tl.htmlFor = "f-n.focus.to";
        pr.appendChild(tl);
        pr.appendChild(select(halves, sc.to, "n.focus.to", function (v) { put({ to: parseInt(v, 10) }); }));
        c5.appendChild(pr);
        if (!sc.days.length || sc.from === sc.to) c5.appendChild(el("div", "hint", t("n.focus.sched.empty")));
        else if (sc.to < sc.from) c5.appendChild(el("div", "hint", t("n.focus.sched.night")));
      }
    }
    var ca = m.cal || { on: false, label: "", word: "" };
    var putCal = function (patch) {
      var next = { on: ca.on, label: ca.label, word: ca.word };
      Object.keys(patch).forEach(function (k) { next[k] = patch[k]; });
      F.edit(m.id, { cal: next });
      render();
    };
    c5.appendChild(row(t("n.focus.cal"), switchBtn(ca.on, "n.focus.cal", function (v) { putCal({ on: v }); }, t("n.focus.cal")),
      { hint: t("n.focus.cal.hint") }));
    if (ca.on) {
      var labels = (typeof F.calLabels === "function" ? F.calLabels() : []);
      var opts = [{ value: "", label: t("n.focus.cal.anylabel") }].concat(labels.map(function (l) { return { value: l.id, label: l.name }; }));
      c5.appendChild(row(t("n.focus.cal.label"), select(opts, ca.label, "n.focus.cal.label", function (v) { putCal({ label: v }); }),
        { forId: "f-n.focus.cal.label" }));
      var wIn = el("input");
      wIn.id = "f-n.focus.cal.word";
      wIn.type = "text";
      wIn.maxLength = 40;
      wIn.autocomplete = "off";
      wIn.setAttribute("data-k", "n.focus.cal.word");
      wIn.value = ca.word || "";
      wIn.placeholder = t("n.focus.cal.word.ph");
      wIn.addEventListener("change", function () { putCal({ word: wIn.value }); });
      var wBox = el("div", "pass-row");
      wBox.appendChild(wIn);
      c5.appendChild(row(t("n.focus.cal.word"), wBox, { forId: "f-n.focus.cal.word", hint: t("n.focus.cal.word.hint") }));
      if (!ca.label && !ca.word) c5.appendChild(el("div", "hint", t("n.focus.cal.empty")));
    }
  }

  // In the orOS Android app only (BR-PHONE v3): the phone rings
  // Clock alarms, Water and To-Do reminders even when orOS is closed.
  var phoneOff = null;
  function inBrowserTab() {
    try { return (window.top || window).matchMedia("(display-mode: browser)").matches; } catch (e) { return false; }
  }
  function phone() {
    var p = parentWin();
    try { return p && p.orosPhone && p.orosPhone.available() ? p.orosPhone : null; } catch (e) { return null; }
  }
  function secPhoneReminders(host) {
    var P = phone();
    if (!P) return;
    if (!phoneOff) phoneOff = P.onChange(function () { render(); });
    var st = P.state() || {};
    if (!st.reminders) return;                 // an app too old for reminders
    var on = P.enabled("reminders");
    var c = card(null);
    c.appendChild(row(t("n.phone"), switchBtn(on, "n.phone", function (v) {
      P.setEnabled("reminders", v);
      if (v && st.reminders !== "granted") P.askPermission("reminders");
      render();
    }, t("n.phone")), { hint: t("n.phone.hint") }));
    if (on && st.reminders !== "granted") {
      c.appendChild(actions(button(t("n.phone.allow"), "n.phone.allow", function () { P.askPermission("reminders"); })));
    } else if (on && !st.exact) {
      c.appendChild(el("div", "hint", t("n.phone.exact")));
      c.appendChild(actions(button(t("n.phone.allow"), "n.phone.exact", function () { P.askPermission("reminders"); })));
    }
    // What the phone holds right now: how many, of them from Calendar, and the next one.
    var ls = on && P.lastSync ? P.lastSync("reminders") : null;
    if (ls && ls.at) {
      var lang = document.documentElement.lang || undefined;
      var fmt = function (ms) { return new Date(ms).toLocaleString(lang, { dateStyle: "short", timeStyle: "short" }); };
      c.appendChild(el("div", "hint", t("n.phone.status", { n: ls.n, cal: ls.cal || 0, when: fmt(ls.at) }) +
        (ls.next && ls.next.at ? " · " + t("n.phone.next", { title: ls.next.t || "?", when: fmt(ls.next.at) }) : "")));
    }
    host.appendChild(c);
  }

  // Notifications with orOS closed (webpush.js): optional, off by
  // default, per device; hidden in the Android app (it rings itself).
  var pushOff = null, pushNote = "", pushCode = "";
  function webPush() {
    var p = parentWin();
    try { return p && p.orosPush && typeof p.orosPush.enable === "function" ? p.orosPush : null; } catch (e) { return null; }
  }
  function isBrave() {
    try { return !!(navigator.brave && typeof navigator.brave.isBrave === "function"); } catch (e) { return false; }
  }
  // NOTIF-OS (Chris 2026-11-28): the device's own notifications. Under
  // orOS on a computer the tray shows them; private apps go without text
  // unless allowed; the tray can keep orOS running for reminders while
  // every window is closed (installed copies, off by default).
  var bgNotif = null, bgNotifAt = 0, bgNotifNote = "";
  function secComputer(host, N) {
    var c = card(null);
    var D = typeof N.desk === "function" ? N.desk() : { ok: false, origin: false };
    c.appendChild(row(t("n.os"), switchBtn(N.getSetting("osNotify", true) !== false, "n.os", function (v) { nSet("osNotify", v); }, t("n.os")),
      { hint: t(D.ok ? "n.os.hint.desk" : "n.os.hint.web") }));
    c.appendChild(row(t("n.os.private"), switchBtn(N.getSetting("osShowPrivate", false) === true, "n.os.private", function (v) { nSet("osShowPrivate", v); }, t("n.os.private")),
      { hint: t("n.os.private.hint") }));
    if ((D.origin || D.phone) && typeof N.bgState === "function") {
      if (Date.now() - bgNotifAt > 5000) {
        bgNotifAt = Date.now();
        N.bgState().then(function (st) {
          var was = JSON.stringify(bgNotif);
          bgNotif = st;
          if (JSON.stringify(st) !== was) render();
        });
      }
      if (bgNotif && bgNotif.can) {
        // GATE-PHONE GP-3: in the orOS Android app, its hidden orOS
        var bk = bgNotif.phone ? "n.os.bg.phone" : "n.os.bg";
        c.appendChild(row(t(bk), switchBtn(bgNotif.on && !(bgNotif.phone && strictLevel()), bk, function (v) {
          bgNotifNote = "";
          N.bgSet(v).then(function (ok) {
            if (ok) bgNotif = { can: true, on: !!v, phone: bgNotif.phone };
            else bgNotifNote = "n.os.bg.failed";
            bgNotifAt = 0;
            render();
          }, function (e) {
            var m = String(e && e.message || "");
            bgNotifNote = m === "gh-nosync" ? "gt.host.phone.nosync" : m === "gh-strict" ? "gt.host.strict" : "n.os.bg.failed";
            bgNotifAt = 0;
            render();
          });
        }, t(bk)), { hint: t(bk + ".hint") }));
        if (bgNotifNote) c.appendChild(el("div", "hint", t(bgNotifNote)));
      } else if (bgNotif && bgNotif.why) {
        // PUSH-DESK: no Web Push here (the relay serves useoros.online),
        // so say where reminders with orOS closed come from instead.
        c.appendChild(row(t("n.os.bg"), el("span", "hint", t("n.os.bg." + bgNotif.why)), {}));
      }
    }
    host.appendChild(c);
  }

  // The relay's and the browser's codes as words; an unknown one keeps
  // its code after "Not available right now" (it tells what to fix).
  function pushNoteFor(code) {
    if (code === "denied") return "n.push.denied";
    if (code === "unsupported" || code === "nosubscribe") return "n.push.unsupported";
    if (code === "origin" || code === "desk") return "n.push.origin";
    if (code === "network") return "n.push.network";
    if (code === "rate") return "n.push.rate";
    return "n.push.unavailable";
  }
  function secWebPush(host) {
    var W = webPush();
    if (!W || phone() || (W.local && W.local())) return;   // orOS on the computer: secComputer
    if (!pushOff) pushOff = W.onChange(function () { render(); });
    var c = card(null);
    if (!W.supported()) {
      c.appendChild(row(t("n.push"), el("span", "hint", t("n.push.unsupported")), {}));
      if (isBrave()) c.appendChild(el("div", "hint", t("n.push.brave")));
      host.appendChild(c);
      return;
    }
    var st = W.state();
    c.appendChild(row(t("n.push"), switchBtn(st.on, "n.push", function (v) {
      pushNote = ""; pushCode = "";
      (v ? W.enable() : W.disable()).catch(function (e) {
        var code = e && e.code;
        pushNote = pushNoteFor(code);
        pushCode = pushNote === "n.push.unavailable" && typeof code === "string" ? code.replace(/[^a-z-]/g, "").slice(0, 20) : "";
        render();
      }).then(function () { render(); });
    }, t("n.push")), { hint: t("n.push.hint") }));
    c.appendChild(el("div", "hint", t("n.push.desktop")));
    if (st.on && st.at) {
      c.appendChild(el("div", "hint", t("n.push.status", { n: st.n,
        when: new Date(st.at).toLocaleString(document.documentElement.lang || undefined, { dateStyle: "short", timeStyle: "short" }) })));
    }
    if (st.on && st.err && st.err !== "rate") c.appendChild(el("div", "hint", t("n.push.failed")));
    // The relay's code ("nopush", "rate", "network"…) tells what to fix.
    if (pushNote) c.appendChild(el("div", "hint", t(pushNote) + (pushCode && pushNote === "n.push.unavailable" ? " (" + pushCode + ")" : "")));
    // Brave turns its push service off by default (it runs through Google).
    if (pushNote === "n.push.unsupported" && isBrave()) c.appendChild(el("div", "hint", t("n.push.brave")));
    var devs = W.devices ? W.devices() : [];
    if (devs.length) {
      var dl = el("div", "checks");
      c.appendChild(el("div", "hint", t("n.push.devices")));
      devs.forEach(function (d) {
        var line = el("div", "pair");
        line.appendChild(el("span", "pair-label", (d.name || "?") + (d.self ? " (" + t("n.push.this") + ")" : "")));
        line.appendChild(button(t("n.push.remove"), "n.push.remove:" + d.id, function () {
          W.remove(d.id).then(function () { render(); });
        }));
        dl.appendChild(line);
      });
      c.appendChild(dl);
    }
    if (st.on) {
      c.appendChild(actions(button(t("n.push.test"), "n.push.test", function () {
        W.test(t("n.push.test.title"), t("n.push.test.body")).then(function () {
          pushNote = "n.push.test.sent"; render();
        }, function (e) {
          pushNote = pushNoteFor(e && e.code);
          pushCode = pushNote === "n.push.unavailable" && e && typeof e.code === "string" ? e.code.replace(/[^a-z-]/g, "").slice(0, 20) : "";
          render();
        });
      })));
    }
    host.appendChild(c);
  }

  // orOS Gate (gate.js, BR-GATE): Claude reads the apps set to Read,
  // through this device while orOS is open. Off by default, per device.
  var gateHost = null, gateHostAsked = 0, gateHostBusy = false;   // GATE-HOST: this computer's background Gate (orOS Portable / USB)
  var gateOff = null, gateNote = "", gateInfo = null, gateLogOpen = false, gateChgOpen = false, gateUndoMsg = "", gateJoin = null, gateWatch = null, gatePre = "", gateNoSync = false, gateSens = "", gateFind = "";
  // The join code as a QR (qr/qr-encode.js): an <svg> of dark squares on white.
  function gateQr(text) {
    var Q = window.orosQR;
    if (!Q || typeof Q.encode !== "function") return null;
    var mods;
    try { mods = Q.encode(text, { ecl: "M" }).modules; } catch (e) { return null; }
    var n = mods.length, q = 4, size = n + q * 2, d = "";
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (mods[y][x]) d += "M" + (x + q) + " " + (y + q) + "h1v1h-1z";
    var ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 " + size + " " + size);
    svg.setAttribute("class", "gt-qr");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", t("gt.invite.qr"));
    var bg = document.createElementNS(ns, "rect");
    bg.setAttribute("width", size); bg.setAttribute("height", size); bg.setAttribute("fill", "#ffffff");
    var path = document.createElementNS(ns, "path");
    path.setAttribute("d", d); path.setAttribute("fill", "#000000");
    svg.appendChild(bg); svg.appendChild(path);
    return svg;
  }
  // While a join code is shown, ask the relay every 3 s whether a new
  // device came in, and say so here (the joining device says it too).
  function gateWatchJoin(G) {
    clearTimeout(gateWatch);
    if (!gateJoin || gateJoin.exp <= Date.now() || typeof gateJoin.devices !== "number") return;
    gateWatch = setTimeout(function () {
      G.info().then(function (d) {
        if (!gateJoin) return;
        if (d && typeof d.devices === "number" && d.devices > gateJoin.devices) {
          gateJoin = null; gateNote = "gt.invite.done"; gateInfo = d; render();
          return;
        }
        gateWatchJoin(G);
      }, function () { gateWatchJoin(G); });
    }, 3000);
  }
  function gateApi() {
    var p = parentWin();
    try { return p && p.orosGate && typeof p.orosGate.enable === "function" ? p.orosGate : null; } catch (e) { return null; }
  }
  // Undo one of Claude's changes and say how it went (the list's Undo,
  // and the Dashboard's Undo: { section: "services", item: "gate", undo: id }, Πίνακας
  // proposal 28).
  function gateUndoRun(G, id) {
    Promise.resolve(G.undo(id)).then(function (r) {
      r = r || { ok: false };
      gateNote = "";
      gateChgOpen = true;
      if (!r.ok) gateUndoMsg = r.later ? t("gt.undo.later") : t("gt.undo.fail");
      else gateUndoMsg = r.kept ? t("gt.undo.kept", { n: r.n, k: r.kept }) : t("gt.undo.done", { n: r.n });
      render();
    }, function () { gateChgOpen = true; gateUndoMsg = t("gt.undo.fail"); render(); });
  }
  function gateUndoTarget(tg) {
    if (!tg || typeof tg !== "object" || tg.section !== "services" || tg.item !== "gate" || typeof tg.undo !== "string" || !/^[a-z0-9]{4,30}$/.test(tg.undo)) return;
    var G = gateApi();
    gateChgOpen = true;
    if (!G || typeof G.canUndo !== "function" || !G.canUndo(tg.undo)) { gateUndoMsg = t("gt.undo.fail"); setTimeout(render, 0); return; }
    gateUndoRun(G, tg.undo);
  }
  function gateItems(n) { return n === 1 ? t("gt.log.item1") : t("gt.log.items", { n: n }); }
  function gateWhen(ms) {
    return new Date(ms).toLocaleString(document.documentElement.lang || undefined, { dateStyle: "short", timeStyle: "short" });
  }
  // STRUCT-1/7: a closed «More options» part at the end of a card; it
  // keeps its open state across repaints (memory only).
  var moreOpen = {};
  function moreBox(key) {
    var box = el("details", "more-opts");
    box.open = !!moreOpen[key];
    box.addEventListener("toggle", function () { moreOpen[key] = box.open; });
    var sum = el("summary", null, t("more.opts"));
    sum.setAttribute("data-k", "more:" + key);
    box.appendChild(sum);
    var body = el("div", "more-body");
    box.appendChild(body);
    return { box: box, body: body };
  }
  // GATE-INBOX (Chris 2026-11-29): every question Claude left for the owner
  // (folder requests, deletions, work for the screen), from every project,
  // with Approve / Refuse and «Approve all» per group. The list comes from
  // the gate (gate.js waiting); answering here answers on every device.
  var gateWaitMsg = "", gateWaitAsked = 0, gateWaitBusy = false;
  function gateWaitInto(c, G, st) {
    var list = G.waiting() || [];
    if (Date.now() - gateWaitAsked > 30000) { gateWaitAsked = Date.now(); try { G.waitingRefresh(); } catch (e) {} }
    var box = el("div", "gt-wait");
    box.id = "gt-wait";
    box.appendChild(el("div", "pair-label", t("gt.wait.title") + (list.length ? " (" + list.length + ")" : "")));
    box.appendChild(el("div", "hint", t("gt.wait.hint")));
    if (gateWaitMsg) box.appendChild(el("div", "hint", gateWaitMsg));
    if (!list.length) {
      box.appendChild(el("div", "hint", t(st.conn === "on" || G.waitingAt() ? "gt.wait.none" : "gt.wait.offline")));
      c.appendChild(box);
      return;
    }
    var answer = function (ids, yes) {
      if (gateWaitBusy) return;
      gateWaitBusy = true; gateWaitMsg = t("gt.wait.busy"); render();   // GATE-YES: something happens at once
      G.waitingAnswer(ids, yes).then(function (done) {
        // GATE-YES: and why the ones not done are still waiting
        var w = done && done.why || {}, msg = [t("gt.wait.done", { n: (done || []).length })];
        ["held", "elsewhere", "busy", "later"].forEach(function (k) { if (w[k]) msg.push(t("gt.wait.left." + k, { n: w[k] })); });
        gateWaitBusy = false; gateWaitMsg = msg.join(" "); render();
      }, function () { gateWaitBusy = false; gateWaitMsg = t("gt.wait.fail"); render(); });
    };
    var when = function (ms) { return ms ? gateWhen(ms) : "…"; };
    ["folder", "delete", "labels", "screen"].forEach(function (kind) {
      var items = list.filter(function (it) { return it.kind === kind; });
      if (!items.length) return;
      var gh = el("div", "gt-wait-head");
      gh.appendChild(el("h5", "sub", t("gt.wait.g." + kind) + " · " + items.length));
      // «Approve all» per group; a deletion group asks twice (armed button)
      if (items.length > 1) gh.appendChild(confirmBtn(t("gt.wait.all", { n: items.length }), t("gt.wait.allSure", { n: items.length }), "gt.wait.all:" + kind,
        function () { answer(items.map(function (it) { return it.id; }), true); }));
      box.appendChild(gh);
      items.forEach(function (it) {
        var r = el("div", "gt-wait-row");
        var what = kind === "folder" ? t(it.write ? "gt.wait.k.write" : "gt.wait.k.read")
          : kind === "delete" ? (it.tool === "files_delete" ? t("gt.wait.k.delFiles", { n: it.n || 0 }) : t("gt.wait.k.del", { n: it.n || 0, app: appLabel(it.app) }))
          : kind === "labels" ? (it.n >= 2 ? t("gt.wait.k.lblMany", { n: it.n, app: appLabel(it.app) }) : t("gt.wait.k.lblMake", { app: appLabel(it.app) }))   // GATE-LBL
          : t("gt.wait.k.screen", { tool: it.tool, app: appLabel(it.app) });
        r.appendChild(el("div", "gt-wait-what", what));
        var detail = kind === "folder" ? it.path : kind === "labels" ? (it.names || []).join(", ") : it.paths && it.paths.length ? it.paths.join(", ") + (it.n > it.paths.length ? " …" : "") : it.what || "";
        if (detail) r.appendChild(el("div", "gt-wait-path", detail));
        if (it.rm) r.appendChild(el("div", "hint", t("gt.wait.rm")));   // GATE-YES
        if (kind === "labels") r.appendChild(el("div", "hint", t(it.mk ? "gt.wait.lblHint" : "gt.wait.lblHintMany")));   // GATE-LBL
        if (it.by) r.appendChild(el("div", "hint", t("gt.wait.by", { who: it.by })));
        if (it.why) r.appendChild(el("div", "hint", t("gt.wait.why", { why: it.why })));
        r.appendChild(el("div", "hint", t("gt.wait.when", { when: when(it.asked), exp: when(it.exp) })));
        var yes = kind === "delete" ? confirmBtn(t("gt.wait.yesDel"), t("gt.wait.delSure"), "gt.wait.yes:" + it.id, function () { answer([it.id], true); }, "danger")
          : button(t("gt.wait.yes"), "gt.wait.yes:" + it.id, function () { answer([it.id], true); });
        var no = button(t("gt.wait.no"), "gt.wait.no:" + it.id, function () { answer([it.id], false); });
        yes.disabled = no.disabled = gateWaitBusy;
        r.appendChild(actions(yes, no));
        box.appendChild(r);
      });
    });
    c.appendChild(box);
    try { G.waitingSeen(list.map(function (it) { return it.id; })); } catch (e) {}
  }
  function appLabel(id) {
    var s = String(id || ""), G = gateApi(), hit = null;
    if (!s) return "orOS";
    try { hit = (G && typeof G.apps === "function" ? G.apps() : []).filter(function (a) { return a.id === s; })[0]; } catch (e) { hit = null; }
    return hit && hit.name ? hit.name : s.charAt(0).toUpperCase() + s.slice(1);
  }
  // STRUCT-2: the Gate is the last part of the «Assistant and Claude» card.
  function gateInto(c, G) {
    var st = G.state();
    var gh = el("div", "card-head");
    gh.appendChild(el("h4", "sub", t("gt.title")));
    gh.appendChild(scopeBadge("gate"));
    c.appendChild(gh);
    c.appendChild(row(t("gt.switch"), switchBtn(st.on, "gt.switch", function (v) {
      gateNote = ""; gateInfo = null;
      (v ? G.enable() : G.disable()).then(function () { render(); }, function (e) { gateNote = e && e.code === "norelay" ? "gt.relay.need" : e && e.code === "helper" ? "gt.helper" : "gt.fail"; render(); });
    }, t("gt.switch")), { hint: t("gt.hint") }));
    if (gateNote) c.appendChild(el("div", "hint", t(gateNote)));
    // STRUCT-1 (structure review, Chris 2026-11-22): the essentials stay in
    // view; the rest of the Gate sits under one «More options» at the end.
    var mo = moreBox("gate"), m = mo.body;
    // STRUCT-4: the relay has one field for all of orOS (the «orOS relay»
    // card below); the Gate says which one it runs on and links there.
    if (typeof G.relayInfo === "function") {
      var ri = G.relayInfo(), need = !st.on && !ri.mine;
      (need ? c : m).appendChild(el("div", "hint", need ? t("gt.relay.need") : t("gt.relay.now." + ri.kind, { url: ri.url })));
      (need ? c : m).appendChild(linkRow(t("rl.goto"), "rl-goto", function () {
        var f = $("f-rl-url");
        if (f) { if (typeof f.scrollIntoView === "function") f.scrollIntoView({ block: "center" }); f.focus(); }
      }));
    }
    if (!st.on && typeof G.join === "function") {
      // Another device of the owner already has the gate: join it.
      var jn = el("input", "dav-input");
      jn.id = "f-gt-join";
      jn.type = "text";
      jn.maxLength = 12;
      jn.autocomplete = "off";
      jn.spellcheck = false;
      jn.placeholder = "XXXX-XXXX";
      if (!gatePre && typeof G.takeJoin === "function") gatePre = G.takeJoin() || "";
      if (gatePre) jn.value = gatePre.slice(0, 4) + "-" + gatePre.slice(4);
      m.appendChild(row(t("gt.join"), jn, { hint: t("gt.join.hint"), forId: "f-gt-join", stack: true }));
      if (gatePre) m.appendChild(el("div", "hint", t("gt.join.scanned")));
      var sendJoin = function () {
        gateNote = "";
        G.join(jn.value).then(function () { gatePre = ""; gateNote = "gt.join.ok"; gateInfo = null; render(); },
          function (e) { gateNote = e && e.code === "nojoin" ? "gt.join.bad" : e && e.code === "full" ? "gt.join.full" : "gt.fail"; render(); });
      };
      jn.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); sendJoin(); } });
      m.appendChild(actions(button(t("gt.join.go"), "gt.join.go", sendJoin)));
    }
    if (st.on) {
      c.appendChild(el("div", "hint", t("gt.conn." + (["on", "connecting", "other", "gone"].indexOf(st.conn) >= 0 ? st.conn : "connecting"))));
      if (typeof G.waiting === "function") gateWaitInto(c, G, st);   // GATE-INBOX
      var url = el("input", "dav-input");
      url.id = "f-gt-url";
      url.type = "text";
      url.readOnly = true;
      url.value = G.relayUrl();
      c.appendChild(row(t("gt.url"), url, { hint: t("gt.url.hint"), forId: "f-gt-url", stack: true }));
      if (st.gid) c.appendChild(el("div", "hint", t("gt.gid", { id: st.gid })));
      if (st.moved) c.appendChild(el("div", "hint", t("gt.moved")));
      c.appendChild(actions(button(t("gt.copy"), "gt.copy", function () {
        var done = function () { gateNote = "gt.copied"; render(); };
        try { navigator.clipboard.writeText(G.relayUrl()).then(done, function () { url.select(); }); } catch (e) { url.select(); }
      })));
      if (typeof G.invite === "function") {
        if (gateJoin && gateJoin.exp > Date.now()) {
          m.appendChild(el("div", "hint", t("gt.invite.code", { code: gateJoin.code.slice(0, 4) + "-" + gateJoin.code.slice(4) })));
          var qr = typeof G.joinLink === "function" ? gateQr(G.joinLink(gateJoin.code)) : null;
          if (qr) {
            var qb = el("div", "gt-qr-box");
            qb.appendChild(qr);
            m.appendChild(qb);
            m.appendChild(el("div", "hint", t("gt.invite.qr.hint")));
          }
          m.appendChild(el("div", "hint", t("gt.invite.wait")));
        }
        // With orOS sync on, the owner's devices join by themselves: the
        // code and QR stay behind a small link for a device without sync.
        var synced = typeof G.syncOn === "function" && G.syncOn();
        m.appendChild(el("div", "hint", t(synced ? "gt.seat.sync" : "gt.seat")));
        if (!synced || gateNoSync || gateJoin) {
          m.appendChild(actions(button(t("gt.invite"), "gt.invite", function () {
            gateNote = "";
            G.invite().then(function (d) { gateJoin = d; render(); gateWatchJoin(G); },
              function (e) { gateNote = e && e.code === "full" ? "gt.join.full" : "gt.fail"; render(); });
          })));
        } else {
          m.appendChild(actions(button(t("gt.nosync"), "gt.nosync", function () { gateNoSync = true; render(); })));
        }
      }
      if (typeof G.pair === "function") {
        var pc = el("input", "dav-input");
        pc.id = "f-gt-pair";
        pc.type = "text";
        pc.maxLength = 12;
        pc.autocomplete = "off";
        pc.spellcheck = false;
        pc.placeholder = "XXXX-XXXX";
        m.appendChild(row(t("gt.pair"), pc, { hint: t("gt.pair.hint"), forId: "f-gt-pair", stack: true }));
        var sendPair = function () {
          G.pair(pc.value).then(function () { gateNote = "gt.pair.ok"; gateInfo = null; render(); },
            function (e) { gateNote = e && e.code === "nopair" ? "gt.pair.bad" : e && e.code === "rate" ? "gt.pair.rate" : "gt.fail"; render(); });
        };
        pc.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); sendPair(); } });
        m.appendChild(actions(button(t("gt.pair.go"), "gt.pair.go", sendPair)));
      }
      c.appendChild(el("div", "hint", t("gt.apps.hint")));
      // One box per app, the same in every column: the name and its read
      // switch, and for an app Claude can change a second line «May change»
      // (turning it on turns reading on too). Find field and bulk buttons
      // act on the apps shown; never-apps are not in G.apps() at all.
      var all = G.apps();
      var nOn = all.filter(function (a) { return a.read; }).length;
      var nW = all.filter(function (a) { return a.write; }).length;
      c.appendChild(el("p", "m-count", t("gt.count", { n: nOn, m: all.length, w: nW })));
      var gf = el("input", "m-find");
      gf.type = "text";
      gf.id = "f-gt-find";
      gf.autocomplete = "off";
      gf.spellcheck = false;
      gf.placeholder = t("gt.find");
      gf.setAttribute("aria-label", t("gt.find"));
      gf.setAttribute("data-k", "gt-find");
      gf.value = gateFind;
      gf.addEventListener("input", function () { gateFind = gf.value; render(); });
      gf.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && gf.value) { e.preventDefault(); e.stopPropagation(); gateFind = ""; render(); }
      });
      c.appendChild(gf);
      var shownApps = C.gateFilter(all, gateFind);
      var bulk = function (action) {
        var lv = C.gateBulk(C.gateFilter(G.apps(), gateFind), action, G.never);
        if (!Object.keys(lv).length) return;
        var r = typeof G.setApps === "function" ? G.setApps(lv) : -1;
        if (r < 0) gateNote = "gt.fail";
        render();
      };
      var bOn = confirmBtn(t("gt.all.on"), t("gt.all.on.sure"), "gt.all.on", function () { bulk("on"); });
      var bOff = button(t("gt.all.off"), "gt.all.off", function () { bulk("off"); });
      var bW = confirmBtn(t("gt.all.write"), t("gt.all.write.sure"), "gt.all.write", function () { bulk("write"); });
      var bR = button(t("gt.all.read"), "gt.all.read", function () { bulk("read"); });
      bOn.disabled = !shownApps.some(function (a) { return !a.read; });
      bOff.disabled = !shownApps.some(function (a) { return a.read; });
      bW.disabled = !shownApps.some(function (a) { return a.canWrite && !a.write; });
      bR.disabled = !shownApps.some(function (a) { return a.write; });
      c.appendChild(actions(bOn, bOff, bW, bR));
      if (gateFind.trim() && shownApps.length) c.appendChild(el("div", "hint", t("gt.all.shown", { n: shownApps.length })));
      if (!shownApps.length) c.appendChild(el("p", "hint", t("gt.find.none", { q: gateFind.trim() })));
      // The personal apps (5.90.00) last, in their own grid under their
      // warning; a bulk button never turns one on (each needs its warning).
      var boxOf = function (a) {
        var box = el("div", "gt-app" + (a.read ? " on" : "") + (a.sensitive ? " sens" : ""));
        var line = el("div", "gt-line");
        var nm = el("span", "gt-name", a.sensitive ? a.name + " · " + t("gt.sens.tag") : a.name);
        nm.title = a.name;
        line.appendChild(nm);
        line.appendChild(switchBtn(a.read, "gt.app:" + a.id, function (v) {
          // A personal app: the switch first shows the warning; only
          // «Allow anyway» turns it on.
          if (v && a.sensitive) { gateSens = a.id; render(); return; }
          if (gateSens === a.id) gateSens = "";
          if (!G.setApp(a.id, v ? "read" : false)) gateNote = "gt.fail";
          render();
        }, t("gt.read", { app: a.name })));
        box.appendChild(line);
        if (a.sensitive && gateSens === a.id && !a.read) {
          box.classList.add("warn");
          var wb = el("div", "gt-sens-warn");
          wb.setAttribute("role", "alert");
          wb.appendChild(el("div", "hint", t("gt.sens.warn", { app: a.name })));
          wb.appendChild(actions(
            button(t("gt.sens.yes"), "gt.sens.yes:" + a.id, function () {
              gateSens = "";
              if (!G.setApp(a.id, "read")) gateNote = "gt.fail";
              render();
            }, "danger"),
            button(t("gt.sens.no"), "gt.sens.no:" + a.id, function () { gateSens = ""; render(); })));
          box.appendChild(wb);
        }
        if (a.canWrite) {
          var wl = el("div", "gt-line gt-sub");
          wl.appendChild(el("span", "gt-name", t("gt.change")));
          wl.appendChild(switchBtn(a.write, "gt.write:" + a.id, function (v) {
            if (!G.setApp(a.id, v ? "write" : "read")) gateNote = "gt.fail";
            render();
          }, t("gt.write", { app: a.name })));
          box.appendChild(wl);
        }
        return box;
      };
      var plain = shownApps.filter(function (a) { return !a.sensitive; });
      var pers = shownApps.filter(function (a) { return a.sensitive; });
      if (plain.length) {
        var list = el("div", "gt-apps");
        plain.forEach(function (a) { list.appendChild(boxOf(a)); });
        c.appendChild(list);
      }
      if (pers.length) {
        c.appendChild(el("div", "hint gt-sens-head", t("gt.sens.head")));
        var plist = el("div", "gt-apps");
        pers.forEach(function (a) { plist.appendChild(boxOf(a)); });
        c.appendChild(plist);
      }
      // GATE-FILES (F1): the folders of the orOS disk Claude may use with
      // the files_* tools (Files must be on above; «May change» for writes).
      if (typeof G.folders === "function" && typeof G.setFolders === "function") {
        var fl = G.folders() || [];
        var fb = el("div", "gt-folders");
        fb.appendChild(el("div", "pair-label", t("gt.fold.title")));
        fb.appendChild(el("div", "hint", t("gt.fold.hint")));
        if (!fl.length) fb.appendChild(el("div", "hint", t("gt.fold.none")));
        var afl = typeof G.appFolders === "function" ? G.appFolders() : [];   // GATE-PL9
        fl.forEach(function (f) {
          var ln = el("div", "gt-chg-row");
          ln.appendChild(el("span", "", f.replace(/^\/internal\/?/, "") || "/"));
          if (afl.indexOf(f) >= 0) ln.appendChild(el("span", "hint", t("gt.fold.app")));
          ln.appendChild(button(t("gt.fold.rm"), "gt.fold.rm:" + f, function () {
            G.setFolders(fl.filter(function (x) { return x !== f; })).then(function () { render(); }, function () { gateNote = "gt.fail"; render(); });
          }, "btn-sm"));
          fb.appendChild(ln);
        });
        var fi = el("input", "dav-input");
        fi.id = "f-gt-fold";
        fi.type = "text";
        fi.autocomplete = "off";
        fi.spellcheck = false;
        fi.placeholder = "Drive/ckdesktop/Τιμολόγια";   // i18n-inline-ok: an example path, the same in every language
        var addF = function () {
          var v = fi.value.trim();
          if (!v) return;
          G.setFolders(fl.concat([v])).then(function (next) {
            gateNote = next && next.length > fl.length ? "" : "gt.fold.bad";
            render();
          }, function () { gateNote = "gt.fail"; render(); });
        };
        fi.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); addF(); } });
        fb.appendChild(row(t("gt.fold.add"), fi, { hint: t("gt.fold.addHint"), forId: "f-gt-fold", stack: true }));
        fb.appendChild(actions(button(t("gt.fold.go"), "gt.fold.go", addF)));
        // F2: the closed copy (Dropbox), its quota, and dropping it now
        if (typeof G.fileCopyInfo === "function" && fl.length) {
          var fi2 = G.fileCopyInfo(), MB = 1048576;
          fb.appendChild(el("div", "hint", fi2.at ? t("gt.fcopy.at", { when: gateWhen(fi2.at), used: Math.round(fi2.used / MB), quota: Math.round(fi2.quota / MB) }) : t("gt.fcopy.none")));
          if (fi2.err === "scope") fb.appendChild(el("div", "hint", t("gt.fcopy.scope")));
          if (fi2.err === "full") fb.appendChild(el("div", "hint", t("gt.fcopy.full")));
          var qi = el("input", "dav-input");
          qi.id = "f-gt-fquota";
          qi.type = "number";
          qi.min = "50";
          qi.step = "50";
          qi.value = String(Math.round(fi2.quota / MB));
          fb.appendChild(row(t("gt.fcopy.quota"), qi, { hint: t("gt.fcopy.quotaHint"), forId: "f-gt-fquota", stack: true }));
          fb.appendChild(actions(
            button(t("gt.fcopy.save"), "gt.fcopy.save", function () {
              var v = Math.floor(+qi.value || 0);
              gateNote = v >= 50 && G.setQuota(v * MB) ? "gt.fcopy.saved" : "gt.fcopy.bad";
              render();
            }),
            confirmBtn(t("gt.fcopy.drop"), t("gt.fcopy.dropSure"), "gt.fcopy.drop", function () {
              G.dropCopy().then(function () { gateNote = "gt.fcopy.dropped"; render(); }, function () { gateNote = "gt.fail"; render(); });
            })));
        }
        m.appendChild(fb);
        localSection(m, G);
      }
      // GL-7 (Chris 2026-11-21): update orOS on the other devices from here (the phone)
      if (typeof G.askUpdate === "function") {
        var ub = el("div", "gt-folders");
        ub.appendChild(el("div", "pair-label", t("gt.upd.title")));
        ub.appendChild(el("div", "hint", updMsg || t("gt.upd.hint")));
        ub.appendChild(button(t("gt.upd.btn"), "gt.upd.btn", function () { updMsg = t(G.askUpdate() ? "gt.upd.sent" : "gt.upd.off"); render(); }, "btn-sm"));
        m.appendChild(ub);
      }
      // GATE-HOST (PEND-1 wave 2): an installed orOS Portable or orOS USB
      // keeps the Gate open in the background while every window is closed.
      if (G.host && typeof G.host.state === "function") {
        if (!gateHostAsked || (!gateHost && Date.now() - gateHostAsked > 5000)) {   // GATE-PHONE: the phone bridge may answer after the first look
          gateHostAsked = Date.now();
          G.host.state().then(function (h) { gateHost = h; if (h) render(); });
        }
        if (gateHost && gateHost.can) {
          var strict = strictLevel();
          var hl = el("div", "pair");
          var usb = !gateHost.bg;                       // orOS USB: only the lock rule (its window never closes)
          var ph = !!gateHost.phone;                    // GATE-PHONE: the orOS Android app's hidden orOS
          var hk = ph ? "gt.host.phone" : usb ? "gt.host.usb" : "gt.host";
          hl.appendChild(el("span", "pair-label", t(hk)));
          var hs = switchBtn(!!gateHost.on && !strict, hk, function (v) {
            if (gateHostBusy) return;
            gateHostBusy = true;
            G.host.set(v).then(function (h) {
              gateHostBusy = false;
              if (h && h.err) gateNote = h.err === "gh-nosync" ? "gt.host.phone.nosync" : h.err === "gh-strict" ? "gt.host.strict" : "gt.host.phone.fail";
              else if (!h) gateNote = ph ? "gt.host.phone.fail" : "gt.fail";
              if (h) gateHost = h;
              render();
            });
          }, t(hk));
          if (strict) hs.disabled = true;
          hl.appendChild(hs);
          m.appendChild(hl);
          m.appendChild(el("div", "hint", ph
            ? t("gt.host.phone.hint") + " " + (strict ? t("gt.host.strict") : gateHost.on ? (gateHost.running ? t("gt.host.phone.running") : t("gt.host.phone.starting")) : t("gt.host.phone.off"))
            : usb
            ? t("gt.host.usb.hint") + " " + (strict ? t("gt.host.strict") : gateHost.on ? t("gt.host.usb.on") : t("gt.host.usb.off"))
            : t("gt.host.hint") + " " + (strict ? t("gt.host.strict") : gateHost.on ? (gateHost.running ? t("gt.host.running") : t("gt.host.waiting")) : t("gt.host.off"))));
          // GATE-PHONE GP-2: when it last answered, a warning after 10 quiet
          // minutes, and Android's own "no battery limits" question
          if (ph && gateHost.on && !strict) {
            var quiet = gateHost.seen ? Date.now() - gateHost.seen : 0;
            if (gateHost.seen) m.appendChild(el("div", quiet > 600000 ? "hint warn" : "hint",
              t(quiet > 600000 ? "gt.host.phone.quiet" : "gt.host.phone.seen", { when: gateWhen(gateHost.seen) })));
            if (!gateHost.batt && typeof G.host.battery === "function") {
              m.appendChild(el("div", "hint", t("gt.host.phone.batt.hint")));
              m.appendChild(button(t("gt.host.phone.batt"), "gt.host.phone.batt", function () {
                if (!G.host.battery()) { gateNote = "gt.host.phone.fail"; render(); return; }
                // Android's question covers orOS: read the answer when orOS is back on screen
                var back = function () {
                  if (document.hidden) return;
                  document.removeEventListener("visibilitychange", back);
                  setTimeout(function () { gateHost = null; gateHostAsked = 0; render(); }, 1500);
                };
                document.addEventListener("visibilitychange", back);
              }, "btn-sm"));
            }
          }
        }
      }
      var writers = G.apps().filter(function (a) { return a.write; }).map(function (a) { return a.name; });
      if (writers.length) {
        // One rule (5.78.00): no write window; changes can be paused.
        c.appendChild(el("div", "hint", (st.hold ? (st.hold >= 8e15 ? t("gt.hold.on.long") : t("gt.hold.on", { when: gateWhen(st.hold) }))
          : t("gt.hold.off", { apps: writers.join(", ") })) + " " + t("gt.hold.hint")));
        var setHold = function (min) { if (!G.setPause(min)) gateNote = "gt.fail"; render(); };
        c.appendChild(st.hold ? actions(button(t("gt.hold.end"), "gt.hold.end", function () { setHold(0); }))
          : actions(button(t("gt.hold.60"), "gt.hold.60", function () { setHold(60); }),
                    button(t("gt.hold.240"), "gt.hold.240", function () { setHold(240); }),
                    button(t("gt.hold.inf"), "gt.hold.inf", function () { setHold(Infinity); })));
        var PP = window.orosPush;
        m.appendChild(el("div", "hint", PP && PP.enabled && PP.enabled() ? t("gt.push.on") : t("gt.push.off")));
        // The daily email (5.79.00): from the owner's Mail account to itself.
        if (typeof G.digest === "function") {
          var dg = G.digest();
          var dl = el("div", "pair");
          dl.appendChild(el("span", "pair-label", t("gt.dig")));
          dl.appendChild(switchBtn(dg.on, "gt.dig", function (v) { if (!G.setDigest({ on: v })) gateNote = "gt.fail"; render(); }, t("gt.dig")));
          m.appendChild(dl);
          if (dg.on && dg.accounts.length > 1) {
            m.appendChild(row(t("gt.dig.acct"), select(dg.accounts.map(function (a) { return { value: a.id, label: a.email }; }),
              dg.acct || dg.accounts[0].id, "gt-dig-acct", function (v) { if (!G.setDigest({ acct: v })) gateNote = "gt.fail"; render(); }), { forId: "f-gt-dig-acct" }));
          }
          m.appendChild(el("div", "hint", !dg.on ? t("gt.dig.off") : !dg.accounts.length ? t("gt.dig.nomail") :
            t("gt.dig.hint", { addr: (dg.accounts.filter(function (a) { return a.id === dg.acct; })[0] || dg.accounts[0]).email }) +
            (dg.at ? " " + t("gt.dig.last", { when: gateWhen(dg.at) }) : "") + (dg.fails ? " " + t("gt.dig.fail", { n: dg.fails }) : "")));
        }
      }
      // Claude's changes from every device (synced), with Undo: a
      // section that starts closed (6.05.01) and keeps its state across
      // repaints; one compact line per change, Undo small at its end.
      var chg = typeof G.changes === "function" ? G.changes().slice(0, 30) : [];
      if (chg.length) {
        var all = G.changes().length;
        var box = el("details", "gt-chg");
        box.open = gateChgOpen;
        box.addEventListener("toggle", function () { gateChgOpen = box.open; });
        var sum = el("summary", null, t("gt.chg.sum", { n: all }));
        sum.setAttribute("data-k", "gt.chg");
        box.appendChild(sum);
        var list = el("div", "gt-chg-list");
        chg.forEach(function (e) {
          var ln = el("div", "gt-chg-row");
          ln.appendChild(el("span", "hint", gateWhen(e.t) + " · " + e.n + " · " + gateItems(e.k || 0) +
            (e.dv ? " · " + e.dv : "") + (e.done ? " · " + t("gt.chg.undone") : "")));
          if (e.undo) {
            ln.appendChild(button(t("gt.undo"), "gt.undo:" + e.id, function () {
              // a change made with the Assistant's tools answers later (a Promise)
              gateUndoRun(G, e.id);
            }, "btn-sm"));
          }
          list.appendChild(ln);
        });
        box.appendChild(list);
        if (gateUndoMsg) box.appendChild(el("div", "hint", gateUndoMsg));
        c.appendChild(box);
      }
      c.appendChild(el("div", "hint", t("gt.never")));
      if (!gateInfo) {
        gateInfo = { links: null };
        G.info().then(function (d) { gateInfo = d || { links: 0 }; render(); }, function () { gateInfo = { links: -1 }; render(); });
      }
      if (gateInfo.links !== null) {
        m.appendChild(el("div", "hint", gateInfo.links < 0 ? t("gt.info.fail") :
          t("gt.links", { n: gateInfo.links }) + (gateInfo.last ? " · " + t("gt.last", { when: gateWhen(gateInfo.last) }) : "") +
          (typeof gateInfo.devices === "number" ? " · " + t("gt.devs", { n: gateInfo.devices }) : "")));
      }
      m.appendChild(el("div", "hint", t("gt.shared")));
      m.appendChild(el("div", "hint", t("gt.closed")));
      c.appendChild(actions(
        confirmBtn(t("gt.revoke"), t("gt.revoke.sure"), "gt.revoke", function () {
          G.revoke().then(function () { gateInfo = null; gateNote = "gt.revoked"; render(); }, function () { gateNote = "gt.fail"; render(); });
        })
      ));
      m.appendChild(actions(button(t(gateLogOpen ? "gt.log.hide" : "gt.log"), "gt.log", function () { gateLogOpen = !gateLogOpen; render(); })));
      if (gateLogOpen) {
        var log = G.log().slice(0, 50);
        if (!log.length) m.appendChild(el("p", "msg msg-dim", t("gt.log.none")));
        log.forEach(function (e) {
          var ln = el("div", "hint", e.lp ? gateWhen(e.t) + " · " + t("gt.loc.log." + e.n.slice(6)) + " · " + e.lp + (e.n === "local-list" ? "" : " · " + Math.max(1, Math.round((e.sz || 0) / 1024)) + " KB") + (e.c ? " · " + e.c : "")
            : gateWhen(e.t) + " · " + e.n + (e.a && e.a.length ? " · " + e.a.join(", ") : "") + " · " + (e.ok ? gateItems(e.k || 0) : t("gt.log.refused")));
          m.appendChild(ln);
        });
        if (log.length) m.appendChild(actions(button(t("gt.log.clear"), "gt.log.clear", function () { G.clearLog(); })));
      }
    }
    if (!st.on && typeof G.relayInfo === "function" && !G.relayInfo().mine) mo.box.open = true;   // the relay field is the step that is missing
    if (m.childNodes.length) c.appendChild(mo.box);
  }

  // LOCAL-GONE (Chris 2026-11-27): the local folders for Claude (LOCAL-1,
  // TRAY-2: by the browser's folder picker or a computer path) are gone;
  // orOS Drive mirrors the computer's folders into /internal/Drive, which
  // Claude reaches as Claude's folders. What stays here: Layout's proofs
  // and PDFs among Claude's folders.
  var updMsg = "";
  function localSection(c, G) {
    var box = el("div", "gt-folders");
    // proofs and PDFs back to Claude (files_link reads Claude's folders)
    var fl = G.folders(), want = ["/internal/Layout/Proofs", "/internal/Layout/PDF"];
    if (!want.every(function (w) { return fl.some(function (f) { return f === w || w.indexOf(f + "/") === 0; }); })) {
      box.appendChild(el("div", "hint", t("gt.loc.proofsHint")));
      box.appendChild(actions(button(t("gt.loc.proofs"), "gt.loc.proofs", function () {
        G.setFolders(fl.concat(want.filter(function (w) { return !fl.some(function (f) { return f === w || w.indexOf(f + "/") === 0; }); }))).then(function () { render(); }, function () { gateNote = "gt.fail"; render(); });
      })));
    }
    if (box.childNodes.length) c.appendChild(box);
  }

  // CLAUDE-1: Claude in a window, and Claude desktop. On orOS USB and
  // orOS Portable the System extension installs it (C.claudeDesk reads
  // its data-oros-sys-claude attributes on the shell's page; the event
  // "oros-claude" asks it to "install", "open" or "remove"); elsewhere
  // a computer gets Anthropic's download page.
  var claudeWatch = false;
  function claudeDoc() {
    var p = parentWin();
    try { return p ? p.document : null; } catch (e) { return null; }
  }
  function claudeAsk(what) {
    var d = claudeDoc();
    try { d.dispatchEvent(new d.defaultView.CustomEvent("oros-claude", { detail: what })); } catch (e) {}
  }
  // HELPER-1: who helps with the data, the Assistant, Claude (through
  // orOS Gate) or both. Synced; gate/gate.js keeps it and acts on it.
  var helperAsk = "";
  function helperInto(c, G) {
    var cur = G.helper();
    c.appendChild(el("p", "hint", t("hp.hint")));
    c.appendChild(row(t("hp.title"), segmented(C.HELPER_OPTS.map(function (v) { return { value: v, label: t("hp." + v) }; }), helperAsk || cur, "hp", function (v) {
      if (v === "assistant" && G.state().on) { helperAsk = v; render(); return; }
      helperAsk = "";
      if (!G.setHelper(v)) gateNote = "gt.fail";
      render();
    }, t("hp.title")), { stack: true }));
    if (helperAsk === "assistant") {
      c.appendChild(el("p", "msg msg-dim", t("hp.sure")));
      c.appendChild(actions(
        button(t("hp.sure.yes"), "hp.sure.yes", function () { helperAsk = ""; if (!G.setHelper("assistant")) gateNote = "gt.fail"; render(); }, "primary"),
        button(t("hp.sure.no"), "hp.sure.no", function () { helperAsk = ""; render(); })));
    } else {
      c.appendChild(el("p", "hint", t("hp.now." + cur)));
    }
  }
  function claudeInto(c) {
    var d = claudeDoc(), de = d && d.documentElement;
    if (de && !claudeWatch && typeof MutationObserver === "function") {
      claudeWatch = true;
      try {
        new MutationObserver(function () { render(); })
          .observe(de, { attributes: true, attributeFilter: ["data-oros-sys-claude", "data-oros-sys-claude-why"] });
      } catch (e) {}
    }
    var info = C.claudeDesk(de ? de.getAttribute("data-oros-sys-claude") : null,
      de ? de.getAttribute("data-oros-sys-claude-why") : null, navigator.userAgent, !!phone());
    c.appendChild(el("h4", "sub", t("cl.title")));
    c.appendChild(el("p", "hint", t("cl.hint")));
    c.appendChild(actions(button(t("cl.web"), "cl.web", function () {
      window.open(C.CLAUDE_WEB, "_blank", "noopener");
    }, info.kind === "sys" && info.state === "ready" ? null : "primary")));
    if (info.kind === "phone") {
      c.appendChild(el("p", "hint", t("cl.phone")));
    } else {
      c.appendChild(el("h4", "sub", t("cl.desk")));
      if (info.kind === "sys") {
        if (info.state === "ready") {
          c.appendChild(el("p", "hint", t("cl.sys.ready")));
          c.appendChild(actions(
            button(t("cl.sys.open"), "cl.sys.open", function () { claudeAsk("open"); }, "primary"),
            confirmBtn(t("cl.sys.remove"), t("cl.sys.remove.sure"), "cl.sys.remove", function () { claudeAsk("remove"); })));
        } else if (info.state === "busy") {
          c.appendChild(el("p", "msg msg-dim", t("cl.sys.busy")));
        } else {
          if (info.state === "none") c.appendChild(el("p", "hint", t("cl.sys.none")));
          if (info.why) c.appendChild(el("p", info.why === "fail" || info.why === "net" ? "msg msg-err" : "hint", t("cl.why." + info.why)));
          if (info.state === "none") c.appendChild(actions(button(t("cl.sys.install"), "cl.sys.install", function () { claudeAsk("install"); })));
        }
      } else {
        c.appendChild(el("p", "hint", t("cl.get." + info.os)));
        var a = el("a", "btn", t("cl.get"));
        a.href = C.CLAUDE_DL;
        a.target = "_blank";
        a.rel = "noopener";
        c.appendChild(actions(a));
      }
    }
    c.appendChild(el("p", "hint", t("cl.gate")));
  }
  // STRUCT-2 (structure review, Chris 2026-11-22): one card «Assistant and
  // Claude»: who helps on top; Claude (window, desktop app) and orOS Gate
  // under it, only while the choice includes Claude.
  function secAiCard(host) {
    var G = gateApi();
    var hasHelper = !!(G && typeof G.helper === "function");
    if (G && !gateOff) gateOff = G.onChange(function () { render(); });
    var c = card(t("aic.title"), hasHelper ? "helper" : null);
    if (hasHelper) helperInto(c, G);
    if (!hasHelper || G.helper() !== "assistant") {
      claudeInto(c);
      if (G) gateInto(c, G);
    }
    host.appendChild(c);
  }

  // In the orOS Android app only (BR-PHONE v5): Health Connect.
  function secPhoneHealth(host) {
    var P = phone();
    if (!P) return;
    if (!phoneOff) phoneOff = P.onChange(function () { render(); });
    var st = P.state() || {};
    if (!st.health) return;                    // an app too old for Health Connect
    var on = P.enabled("health");
    var c = card(t("v.hc"));
    if (st.health === "unavailable") { c.appendChild(el("p", "hint", t("v.hc.none"))); host.appendChild(c); return; }
    c.appendChild(row(t("v.hc"), switchBtn(on, "v.hc", function (v) {
      P.setEnabled("health", v);
      if (v && st.health !== "granted") P.askPermission("health");
      render();
    }, t("v.hc")), { hint: t("v.hc.hint") }));
    if (on && st.health === "update") {
      c.appendChild(el("div", "hint", t("v.hc.update")));
      c.appendChild(actions(button(t("v.hc.install"), "v.hc.install", function () { P.askPermission("health"); })));
    } else if (on && st.health !== "granted") {
      if (st.health === "some") c.appendChild(el("div", "hint", t("v.hc.some")));
      c.appendChild(actions(button(t("v.hc.allow"), "v.hc.allow", function () { P.askPermission("health"); })));
    }
    var info = on && P.healthInfo ? P.healthInfo() : null;
    if (info && info.at) {
      var d = new Date(info.at);
      c.appendChild(el("div", "hint", t("v.hc.last", {
        when: d.toLocaleString(document.documentElement.lang || undefined, { dateStyle: "short", timeStyle: "short" }),
        steps: info.steps | 0, water: info.water | 0, wo: info.workouts | 0 })));
    }
    host.appendChild(c);
  }

  // ---------- 6. Section: Sync ----------
  // The passphrase lives only in this field and in the shell call;
  // it survives repaints in memory and is cleared once used.
  var pass = { value: "", shown: false, remember: null };
  // WebDAV W2: the server form. The password stays in memory only
  // until it is handed to the shell.
  // W4: move = the same form moves this device's Dropbox cloud.
  var dav = { open: false, move: false, url: "", user: "", pass: "", dir: "orOS", relay: false };

  function davInput(key, label, type, ph, auto) {
    var wrap = el("div", "dav-field");
    var lab = el("label", "row-label", label);
    lab.htmlFor = "f-dav-" + key;
    wrap.appendChild(lab);
    var inp = el("input");
    inp.id = "f-dav-" + key;
    inp.type = type;
    inp.autocomplete = auto;
    inp.spellcheck = false;
    inp.setAttribute("autocapitalize", "off");
    if (ph) inp.placeholder = ph;
    inp.value = dav[key];
    inp.setAttribute("data-k", "dav-" + key);
    inp.addEventListener("input", function () { dav[key] = inp.value; });
    wrap.appendChild(inp);
    return wrap;
  }

  // W3: "Sign in with Nextcloud" (Login Flow v2: no password typed
  // here). The relay is asked for only when a server needs it (STRUCT-5).
  function davForm(y) {
    var form = el("form", "pass dav-form");
    form.setAttribute("autocomplete", "off");
    if (dav.move) form.appendChild(el("div", "hint", t("y.move.dav.hint")));
    form.appendChild(el("div", "hint", t("y.dav.hint")));
    form.appendChild(davInput("url", t("y.dav.url"), "url", t("y.dav.url.ph"), "url"));
    form.appendChild(davInput("dir", t("y.dav.dir"), "text", "orOS", "off"));
    // STRUCT-5: no relay switch; the shell asks once when a server needs it.
    if (y.ncAvailable) {
      form.appendChild(actions(y.ncWaiting
        ? button(t("y.dav.nc.cancel"), "y.dav.nc.cancel", function () { act("sync.cancelNc"); })
        : button(t("y.dav.nc"), "y.dav.nc", function () {
            act("sync.connectNc", { url: dav.url, dir: dav.dir, relay: dav.relay, move: dav.move });
          })));
      form.appendChild(el("div", "hint", t("y.dav.nc.hint")));
    }
    form.appendChild(davInput("user", t("y.dav.user"), "text", "", "username"));
    form.appendChild(davInput("pass", t("y.dav.pass"), "password", "", "current-password"));
    var go = el("button", "btn primary", t(dav.move ? "y.move.go" : "y.dav.go"));
    go.type = "submit";
    go.setAttribute("data-k", dav.move ? "y.move.go" : "y.dav.go");
    form.appendChild(actions(go, button(t("y.dav.cancel"), "y.dav.cancel", function () {
      dav.open = false;
      dav.move = false;
      dav.pass = "";
      render();
    })));
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var arg = { url: dav.url, user: dav.user, pass: dav.pass, dir: dav.dir, relay: dav.relay };
      dav.pass = "";
      act(dav.move ? "sync.moveDav" : "sync.connectDav", arg);
    });
    return form;
  }

  // PAIR-1: Add a browser. The shell runs the exchange (pair.js); this
  // page shows its state (y.pair) and asks through act("sync.pair.*").
  // pairUi.code is what the person types on the signed-in device.
  var pairUi = { open: false, code: "", scan: null, camErr: false };
  var SVGNS = "http://www.w3.org/2000/svg";
  function pairQrSvg(rows) {
    var n = rows.length, m = 2, sz = n + 2 * m, d = "";
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) if (rows[y].charAt(x) === "1") d += "M" + (x + m) + " " + (y + m) + "h1v1h-1z";
    }
    var svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", "0 0 " + sz + " " + sz);
    svg.setAttribute("class", "pair-qr");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", t("y.pair.qr"));
    svg.setAttribute("shape-rendering", "crispEdges");
    var bg = document.createElementNS(SVGNS, "rect");
    bg.setAttribute("width", String(sz)); bg.setAttribute("height", String(sz)); bg.setAttribute("fill", "#fff");
    svg.appendChild(bg);
    var path = document.createElementNS(SVGNS, "path");
    path.setAttribute("d", d); path.setAttribute("fill", "#000");
    svg.appendChild(path);
    return svg;
  }
  function pairErr(e) {
    var k = "y.pair.err." + e;
    var v = t(k);
    return v === k ? t("y.pair.err.net") : v;
  }
  function pairMsg(kind, text) {
    var m = el("div", "msg msg-" + kind, text);
    m.setAttribute("role", "status");
    return m;
  }
  function pairCheckLine(p, key) {
    var w = el("div", "pair-check");
    w.appendChild(el("div", "hint", t(key, { dev: p.dev || "?" })));
    var n = el("div", "pair-num", p.check);
    n.setAttribute("data-k", "pair-num");
    w.appendChild(n);
    return w;
  }
  // The new browser: QR + code while waiting, then the number.
  function pairNewCard(y) {
    var p = y.pair, c = card(t("y.pair.new"));
    c.setAttribute("data-k", "pair-new");
    if (p.phase === "opening") c.appendChild(pairMsg("dim", t("y.pair.opening")));
    if (p.phase === "wait") {
      c.appendChild(el("p", "hint", t("y.pair.new.hint")));
      var box = el("div", "pair-show");
      if (p.qr && p.qr.length) box.appendChild(pairQrSvg(p.qr));
      var code = el("div", "pair-code", p.code);
      code.setAttribute("data-k", "pair-code");
      box.appendChild(code);
      c.appendChild(box);
      c.appendChild(pairMsg("dim", t("y.pair.wait")));
    }
    if (p.phase === "peer") c.appendChild(pairCheckLine(p, "y.pair.peer"));
    if (p.phase === "adopting") c.appendChild(pairMsg("dim", t("y.pair.adopting")));
    if (p.phase === "done") c.appendChild(pairMsg("ok", t("y.pair.done.new")));
    if (p.phase === "error") c.appendChild(pairMsg("err", pairErr(p.err)));
    if (p.phase !== "done") {
      var rl = el("label", "check");
      var rc = el("input");
      rc.type = "checkbox";
      rc.setAttribute("data-k", "pair-session");
      rc.checked = !!p.session;
      rc.disabled = p.phase === "adopting";
      rc.addEventListener("change", function () { act("sync.pair.session", { on: rc.checked }); });
      rl.appendChild(rc);
      rl.appendChild(el("span", null, t("y.pair.session")));
      c.appendChild(rl);
      c.appendChild(el("div", "hint", t("y.pair.session.hint")));
    }
    c.appendChild(actions(
      p.phase === "error" ? button(t("y.pair.again"), "y.pair.again", function () { act("sync.pair.new", { session: p.session }); }, "primary") : null,
      button(t(p.phase === "done" ? "y.pair.close" : "y.pair.cancel"), "y.pair.cancel", function () { act("sync.pair.cancel"); })));
    return c;
  }
  function pairScanStop() {
    var sc = pairUi.scan;
    pairUi.scan = null;
    if (!sc) return;
    sc.stop = true;
    try { sc.stream.getTracks().forEach(function (tr) { tr.stop(); }); } catch (e) {}
  }
  function pairCanScan() {
    return typeof window.BarcodeDetector === "function" && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }
  // Camera scan of the new browser's QR (BarcodeDetector, Chrome on
  // Android); the code goes straight to "Connect".
  function pairScanStart() {
    if (pairUi.scan || !pairCanScan()) return;
    pairUi.camErr = false;
    var sc = { stop: false, stream: null, video: null };
    pairUi.scan = sc;
    var det;
    try { det = new window.BarcodeDetector({ formats: ["qr_code"] }); } catch (e) { pairUi.scan = null; pairUi.camErr = true; render(); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false }).then(function (stream) {
      if (sc.stop) { stream.getTracks().forEach(function (tr) { tr.stop(); }); return; }
      sc.stream = stream;
      render();
      (function tick() {
        if (sc.stop) return;
        var v = sc.video;
        if (!v || v.readyState < 2) { setTimeout(tick, 200); return; }
        det.detect(v).then(function (codes) {
          if (sc.stop) return;
          var hit = (codes || []).map(function (x) { return String(x.rawValue || ""); })
            .filter(function (x) { return /[#&]pair=/.test(x); })[0];
          if (hit) {
            pairScanStop();
            pairUi.code = "";
            act("sync.pair.join", { code: hit });
            return;
          }
          setTimeout(tick, 250);
        }, function () { setTimeout(tick, 400); });
      })();
    }, function () {
      pairUi.scan = null;
      pairUi.camErr = true;
      render();
    });
    render();
  }
  // LINK-1: a sign-in link. The shell makes it (pair.js sendLink) and
  // this page shows the link and the code (y.link), or, on the new
  // browser, asks for the code (y.linkIn). linkUi holds what is typed.
  var linkUi = { code: "", note: "" };
  function linkTime(ms) {
    try { return new Date(ms).toLocaleTimeString(LANG === "el" ? "el-GR" : "en-GB", { hour: "2-digit", minute: "2-digit" }); }
    catch (e) { return ""; }
  }
  function linkSendPart(c, y) {
    var p = y.link;
    if (p.phase === "making") c.appendChild(pairMsg("dim", t("y.link.making")));
    if (p.phase === "ready") {
      c.appendChild(el("p", "hint", t("y.link.ready", { time: linkTime(p.exp) })));
      var url = el("input", "dav-input");
      url.id = "f-link-url";
      url.type = "text";
      url.readOnly = true;
      url.value = p.url;
      url.setAttribute("data-k", "link-url");
      url.setAttribute("aria-label", t("y.link.url"));
      c.appendChild(url);
      var box = el("div", "pair-show");
      box.appendChild(el("div", "hint", t("y.link.code")));
      var code = el("div", "pair-code", p.code);
      code.setAttribute("data-k", "link-code");
      box.appendChild(code);
      c.appendChild(box);
      c.appendChild(el("div", "hint warn", t("y.link.warn")));
      var mail = el("a", "btn", t("y.link.mail"));
      mail.setAttribute("data-k", "y.link.mail");
      mail.href = "mailto:?subject=" + encodeURIComponent(t("y.link.mail.subject")) +
        "&body=" + encodeURIComponent(t("y.link.mail.body", { time: linkTime(p.exp) }) + "\n\n" + p.url);
      mail.target = "_blank";
      mail.rel = "noopener";
      c.appendChild(actions(
        button(t("y.link.copy"), "y.link.copy", function () {
          var done = function () { linkUi.note = "y.link.copied"; render(); };
          try { navigator.clipboard.writeText(p.url).then(done, function () { url.select(); }); } catch (e) { url.select(); }
        }, "primary"),
        typeof navigator.share === "function" ? button(t("y.link.share"), "y.link.share", function () {
          try { navigator.share({ title: t("y.link.mail.subject"), url: p.url }).catch(function () {}); } catch (e) {}
        }) : null,
        mail));
      if (linkUi.note) c.appendChild(pairMsg("ok", t(linkUi.note)));
    }
    if (p.phase === "used") c.appendChild(pairMsg("ok", t("y.link.used")));
    if (p.phase === "gone") c.appendChild(pairMsg("dim", t("y.link.gone")));
    if (p.phase === "error") c.appendChild(pairMsg("err", t("y.link.err." + (p.err === "pair-locked" || p.err === "rate" ? p.err : "net"))));
    c.appendChild(actions(
      p.phase === "gone" || p.phase === "error" ? button(t("y.link.again"), "y.link.again", function () { linkUi.note = ""; act("sync.link.make"); }, "primary") : null,
      button(t(p.phase === "ready" || p.phase === "making" ? "y.link.cancel" : "y.pair.close"), "y.link.cancel", function () {
        linkUi.note = "";
        act("sync.link.cancel");
      })));
    return c;
  }
  // The new browser opened a sign-in link: type the code, then in.
  function linkInCard(y, st) {
    var L = y.linkIn, c = card(t("y.link.in"));
    c.setAttribute("data-k", "link-in");
    if (L.phase === "code" && st !== "off") {
      // Already signed in here: the link is not used (and stays for the
      // browser it was meant for until it expires).
      c.appendChild(pairMsg("err", t("y.link.err.pair-connected")));
      c.appendChild(actions(button(t("y.pair.close"), "y.link.close", function () { act("sync.link.close"); })));
      return c;
    }
    if (L.phase === "code") {
      var form = el("form", "pass");
      form.setAttribute("autocomplete", "off");
      form.appendChild(el("p", "hint", t("y.link.in.hint")));
      var lab = el("label", "row-label", t("y.link.in.code"));
      lab.htmlFor = "f-link-code";
      form.appendChild(lab);
      var inp = el("input", "pair-in");
      inp.id = "f-link-code";
      inp.type = "text";
      inp.autocomplete = "off";
      inp.spellcheck = false;
      inp.setAttribute("autocapitalize", "characters");
      inp.setAttribute("data-k", "link-code-in");
      inp.placeholder = "XXXX-XXXX";
      inp.maxLength = 12;
      inp.value = linkUi.code;
      inp.addEventListener("input", function () { linkUi.code = inp.value; });
      form.appendChild(inp);
      if (L.err === "pass") form.appendChild(pairMsg("err", t("y.link.err.pass")));
      var rl = el("label", "check");
      var rc = el("input");
      rc.type = "checkbox";
      rc.setAttribute("data-k", "link-session");
      rc.checked = !!L.session;
      rc.addEventListener("change", function () { act("sync.link.session", { on: rc.checked }); });
      rl.appendChild(rc);
      rl.appendChild(el("span", null, t("y.pair.session")));
      form.appendChild(rl);
      form.appendChild(el("div", "hint", t("y.pair.session.hint")));
      var go = el("button", "btn primary", t("y.link.in.go"));
      go.type = "submit";
      go.setAttribute("data-k", "y.link.in.go");
      form.appendChild(actions(go, button(t("y.pair.cancel"), "y.link.close", function () { linkUi.code = ""; act("sync.link.close"); })));
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var code = linkUi.code;
        linkUi.code = "";
        act("sync.link.open", { code: code });
      });
      c.appendChild(form);
      return c;
    }
    if (L.phase === "opening") c.appendChild(pairMsg("dim", t("y.link.opening")));
    if (L.phase === "adopting") c.appendChild(pairMsg("dim", t("y.pair.adopting")));
    if (L.phase === "done") c.appendChild(pairMsg("ok", t("y.pair.done.new")));
    if (L.phase === "error") {
      var k = "y.link.err." + L.err, v = t(k);
      c.appendChild(pairMsg("err", v === k ? t("y.link.err.net") : v));
    }
    if (L.phase === "done" || L.phase === "error") {
      c.appendChild(actions(button(t("y.pair.close"), "y.link.close", function () { act("sync.link.close"); })));
    }
    return c;
  }
  // The signed-in device: type or scan the code, then approve.
  function pairOldCard(y) {
    var p = y.pair && y.pair.role === "old" ? y.pair : null;
    if (!p && y.pairPrefill && !pairUi.open) { pairUi.open = true; pairUi.code = y.pairPrefill; act("sync.pair.clear"); }
    var c = card(t("y.pair.add"));
    c.setAttribute("data-k", "pair-add");
    if (!p && !pairUi.open && y.link) return linkSendPart(c, y);
    if (!p && !pairUi.open) {
      c.appendChild(el("p", "hint", t("y.pair.add.hint")));
      var noLink = !!strictLevel();      // Sensitive work: no sign-in link (QR and code stay)
      c.appendChild(actions(button(t("y.pair.add"), "y.pair.add", function () { pairUi.open = true; render(); var f = $("f-pair-code"); if (f) f.focus(); }),
        noLink ? null : button(t("y.link.make"), "y.link.make", function () { linkUi.note = ""; act("sync.link.make"); })));
      c.appendChild(el("div", "hint", t(noLink ? "y.link.strict" : "y.link.what")));
      return c;
    }
    if (!p) {
      var form = el("form", "pass");
      form.setAttribute("autocomplete", "off");
      var lab = el("label", "row-label", t("y.pair.enter"));
      lab.htmlFor = "f-pair-code";
      form.appendChild(lab);
      var inp = el("input", "pair-in");
      inp.id = "f-pair-code";
      inp.type = "text";
      inp.autocomplete = "off";
      inp.spellcheck = false;
      inp.setAttribute("autocapitalize", "characters");
      inp.setAttribute("data-k", "pair-in");
      inp.placeholder = "XXXX-XXXX-XXXX";
      inp.maxLength = 20;
      inp.value = pairUi.code;
      inp.addEventListener("input", function () { pairUi.code = inp.value; });
      form.appendChild(inp);
      if (pairUi.scan && pairUi.scan.stream) {
        var v = el("video", "pair-cam");
        v.muted = true;
        v.setAttribute("playsinline", "");
        v.autoplay = true;
        v.srcObject = pairUi.scan.stream;
        pairUi.scan.video = v;
        form.appendChild(v);
      }
      if (pairUi.camErr) form.appendChild(pairMsg("err", t("y.pair.err.cam")));
      var go = el("button", "btn primary", t("y.pair.connect"));
      go.type = "submit";
      go.setAttribute("data-k", "y.pair.connect");
      form.appendChild(actions(go,
        pairCanScan() ? button(t(pairUi.scan ? "y.pair.scan.stop" : "y.pair.scan"), "y.pair.scan", function () {
          if (pairUi.scan) { pairScanStop(); render(); } else pairScanStart();
        }) : null,
        button(t("y.pair.cancel"), "y.pair.cancel", function () { pairScanStop(); pairUi.open = false; pairUi.code = ""; render(); })));
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        pairScanStop();
        var code = pairUi.code;
        pairUi.code = "";
        act("sync.pair.join", { code: code });
      });
      c.appendChild(form);
      return c;
    }
    pairScanStop();
    if (p.phase === "connecting") c.appendChild(pairMsg("dim", t("y.pair.connecting")));
    if (p.phase === "approve") {
      c.appendChild(pairCheckLine(p, "y.pair.approve.q"));
      c.appendChild(el("div", "hint warn", t("y.pair.approve.warn")));
    }
    if (p.phase === "sending") c.appendChild(pairMsg("dim", t("y.pair.sending")));
    if (p.phase === "done") c.appendChild(pairMsg("ok", t("y.pair.done.old")));
    if (p.phase === "error") c.appendChild(pairMsg("err", pairErr(p.err)));
    c.appendChild(actions(
      p.phase === "approve" ? button(t("y.pair.approve"), "y.pair.approve", function () { act("sync.pair.approve"); }, "primary") : null,
      button(t(p.phase === "done" || p.phase === "error" ? "y.pair.close" : "y.pair.cancel"), "y.pair.cancel", function () {
        pairUi.open = false;
        act("sync.pair.cancel");
      })));
    return c;
  }

  function secSync(host, s) {
    var y = s.sync;
    var st = C.syncState(y);
    // The form connects while off and moves while on; a change of
    // state (connected, moved) closes it.
    var formFor = st === "off" ? "connect" : st === "locked" ? "" : "move";
    if (dav.open && formFor !== (dav.move ? "move" : "connect")) { dav.open = false; dav.move = false; dav.pass = ""; }
    if (dav.move && y.provider !== "dropbox") { dav.open = false; dav.move = false; dav.pass = ""; }
    var ym = null, cpp = null;   // STRUCT-7: «More options» and its hand sync card (connected only)
    var c1 = card(null);
    var status = el("div", "status status-" + st);
    status.appendChild(el("span", "dot"));
    var txt = el("div", "status-txt");
    txt.appendChild(el("div", "status-main",
      st === "off" ? t("y.status.off") : st === "locked" ? t("y.status.locked") :
      st === "dirty" ? t("y.status.dirty") : t("y.status.on")));
    if (y.email) {
      txt.appendChild(el("div", "hint",
        t(y.provider === "webdav" ? "y.via.webdav" : "y.via.dropbox", { who: y.email })));
    }
    status.appendChild(txt);
    c1.appendChild(status);
    var sgc = st !== "off" ? signalCard(y) : null;
    if (sgc) host.appendChild(sgc);
    var hdc = heldCard(y);                    // SY-HOLD
    if (hdc) host.appendChild(hdc);
    var dhc = st !== "off" ? delHeldCard(y) : null;   // DEL-BRAKE (Σ1)
    if (dhc) host.appendChild(dhc);
    var mbc = mergeBrokenCard(y);             // MERGE-NOTE (Σ4)
    if (mbc) host.appendChild(mbc);
    var iwc = importWaitCard(y);              // SY-IMP
    if (iwc) host.appendChild(iwc);

    if (st === "off") {
      if (y.available) {
        c1.appendChild(el("p", "hint", t("y.connect.hint")));
        if ((y.pair && y.pair.role === "new") || y.linkIn) {
          // PAIR-1 / LINK-1: the pairing or link card below replaces the buttons.
        } else if (dav.open && y.davAvailable) {
          c1.appendChild(davForm(y));
        } else {
          c1.appendChild(actions(
            button(t("y.connect"), "y.connect", function () { act("sync.connect"); }, "primary"),
            y.davAvailable ? button(t("y.dav"), "y.dav", function () {
              dav.open = true;
              render();
              var f = $("f-dav-url");
              if (f) f.focus();
            }) : null));
          if (y.pairAvailable) {
            c1.appendChild(actions(button(t("y.pair.new"), "y.pair.new", function () { act("sync.pair.new", { session: false }); })));
            c1.appendChild(el("div", "hint", t("y.pair.new.what")));
          }
        }
      }
    } else if (st === "locked") {
      var form = el("form", "pass");
      form.setAttribute("autocomplete", "off");
      var lab = el("label", "row-label", t("y.pass"));
      lab.htmlFor = "f-pass";
      form.appendChild(lab);
      var ir = el("div", "pass-row");
      var inp = el("input");
      inp.id = "f-pass";
      inp.type = pass.shown ? "text" : "password";
      inp.autocomplete = "off";
      inp.spellcheck = false;
      inp.placeholder = t("y.pass.ph");
      inp.value = pass.value;
      inp.setAttribute("data-k", "pass");
      inp.addEventListener("input", function () { pass.value = inp.value; });
      ir.appendChild(inp);
      var eye = el("button", "eye");
      eye.type = "button";
      eye.setAttribute("data-k", "pass-eye");
      eye.innerHTML = pass.shown ? ICON.eyeOff : ICON.eye;   // static icon
      eye.setAttribute("aria-label", t(pass.shown ? "y.pass.hide" : "y.pass.show"));
      eye.title = eye.getAttribute("aria-label");
      eye.addEventListener("click", function () {
        pass.shown = !pass.shown;
        render();
        var f = $("f-pass");
        if (f) f.focus();
      });
      ir.appendChild(eye);
      form.appendChild(ir);
      form.appendChild(el("div", "hint", t("y.pass.hint", { n: y.minPass })));
      var rl = el("label", "check");
      var rc = el("input");
      rc.type = "checkbox";
      rc.setAttribute("data-k", "pass-remember");
      rc.checked = pass.remember === null ? y.hasVault : pass.remember;
      rc.addEventListener("change", function () { pass.remember = rc.checked; });
      rl.appendChild(rc);
      rl.appendChild(el("span", null, t("y.remember")));
      form.appendChild(rl);
      var go = el("button", "btn primary", t("y.unlock"));
      go.type = "submit";
      go.setAttribute("data-k", "y.unlock");
      form.appendChild(actions(go));
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var pw = pass.value;
        var remember = pass.remember === null ? y.hasVault : pass.remember;
        pass.value = "";
        pass.shown = false;
        act("sync.unlock", { pw: pw, remember: remember });
      });
      c1.appendChild(form);
    } else {
      // STRUCT-7 (structure review, Chris 2026-11-22): connected, the page
      // shows the status, Add a browser and Cloud backups; sending and
      // getting by hand, the interval, space, clean-up, moving to another
      // cloud, the passphrase and Disconnect sit under «More options».
      ym = moreBox("sync");
      cpp = card(null);
      cpp.appendChild(actions(
        button(t("y.pull"), "y.pull", function () { act("sync.pull"); }),
        button(t("y.push"), "y.push", function () { act("sync.push"); })));
      // WebDAV W4: move this cloud to the other provider.
      if (y.moveAvailable && dav.move && dav.open) {
        cpp.appendChild(davForm(y));
        ym.box.open = true;
      } else if (y.moveAvailable && y.provider === "dropbox" && y.davAvailable) {
        cpp.appendChild(actions(button(t("y.move.dav"), "y.move.dav", function () {
          dav.open = true;
          dav.move = true;
          render();
          var f = $("f-dav-url");
          if (f) f.focus();
        })));
      } else if (y.moveAvailable && y.provider === "webdav") {
        cpp.appendChild(actions(button(t("y.move.db"), "y.move.db", function () { act("sync.moveDb"); })));
        cpp.appendChild(el("div", "hint", t("y.move.db.hint")));
      }
    }
    if (y.msg && y.msg.text) {
      var m = el("div", "msg msg-" + (y.msg.kind === "err" ? "err" : y.msg.kind === "ok" ? "ok" : "dim"), y.msg.text);
      m.setAttribute("role", "status");
      c1.appendChild(m);
    }
    host.appendChild(c1);
    if (y.pair && y.pair.role === "new" && (st === "off" || y.pair.phase === "done" || y.pair.phase === "adopting")) host.appendChild(pairNewCard(y));
    if (y.linkIn && !(y.pair && y.pair.role === "new")) host.appendChild(linkInCard(y, st));

    if (st === "on" || st === "dirty") {
      if (y.pairAvailable) host.appendChild(pairOldCard(y));
      if (y.canRestore) host.appendChild(backupsCard(y));
      var mb = ym ? ym.body : host;
      if (cpp) mb.appendChild(cpp);
      var c2 = card(null);
      c2.appendChild(row(t("y.interval"), select(y.intervals.map(function (n) {
        return { value: n, label: C.intervalLabel(LANG, n) };
      }), y.interval, "y.interval", function (v) { set("syncInterval", parseInt(v, 10)); }),
        { scope: "syncInterval", forId: "f-y.interval" }));
      mb.appendChild(c2);

      if (y.canSpace) mb.appendChild(spaceCard(y));
      if (y.canClean) mb.appendChild(cleanCard(y));

      var c3 = card(null);
      c3.appendChild(actions(
        button(t("y.changePass"), "y.changePass", function () { act("sync.changePass"); }),
        button(t(y.hasVault ? "y.forgetVault" : "y.forget"), "y.forget", function () { act("sync.forget"); }),
        confirmBtn(t("y.disconnect"), t("y.disconnect.confirm"), "y.disconnect", function () {
          act("sync.disconnect");
        }, "danger")));
      if (y.paired) c3.appendChild(el("div", "hint", t("y.paired")));
      mb.appendChild(c3);
      if (ym) host.appendChild(ym.box);
    }
    host.appendChild(caldavCard());
  }

  // ---------- 6a-2. Calendars and contacts (CalDAV / CardDAV, wave 2) ----------
  // The account lives in davkit.js (window.OrosDav, loaded by this
  // page): device-local, the app password never leaves this device
  // except to the person's own server (and through the relay only when
  // they turn it on). Nothing is saved before the server has passed
  // the probe.
  var cd = { open: false, url: "", user: "", pass: "", relay: false, busy: false, msg: null };
  var CD_ERRS = ["url", "auth", "unreachable", "notdav", "none", "readonly", "conditions", "etag", "moved", "relay-target", "too-big",
                 "notnc", "login-expired", "cancelled"];

  function cdApi() { return window.OrosDav && window.OrosDav.v >= 1 ? window.OrosDav : null; }
  // davkit.js loads only when the Sync section is first drawn (the
  // Settings first-open budget, .github/qa/budget.json).
  var CD_V = (function () {
    var m = (document.currentScript && document.currentScript.src || "").match(/[?&]v=([^&#]+)/);
    return m ? m[1] : "";
  })();
  var cdLoading = 0;   // 0 not asked, 1 loading, 2 failed
  function cdLoad() {
    if (cdLoading) return;
    cdLoading = 1;
    var sc = document.createElement("script");
    sc.src = "../davkit.js" + (CD_V ? "?v=" + encodeURIComponent(CD_V) : "");
    sc.onload = function () { render(); };
    sc.onerror = function () { cdLoading = 2; render(); };
    document.head.appendChild(sc);
  }
  function cdErr(e) {
    var code = String((e && e.message) || "").replace(/^cd-/, "");
    return { kind: "err", key: CD_ERRS.indexOf(code) >= 0 ? "cd.err." + code : "cd.err.other" };
  }
  function cdInput(key, label, type, ph, auto) {
    var wrap = el("div", "dav-field");
    var lab = el("label", "row-label", label);
    lab.htmlFor = "f-cd-" + key;
    wrap.appendChild(lab);
    var inp = el("input");
    inp.id = "f-cd-" + key;
    inp.type = type;
    inp.autocomplete = auto;
    inp.spellcheck = false;
    inp.setAttribute("autocapitalize", "off");
    if (ph) inp.placeholder = ph;
    inp.maxLength = key === "url" ? 500 : 200;
    inp.value = cd[key];
    inp.setAttribute("data-k", "cd-" + key);
    inp.addEventListener("input", function () { cd[key] = inp.value; });
    wrap.appendChild(inp);
    return wrap;
  }
  function cdKind(c) {
    if (c.kind === "card") return t("cd.kind.card");
    var ev = c.comps.indexOf("VEVENT") >= 0, td = c.comps.indexOf("VTODO") >= 0;
    return t(ev && td ? "cd.kind.both" : ev ? "cd.kind.cal" : "cd.kind.todo");
  }
  function cdForm(D) {
    var form = el("form", "pass dav-form");
    form.setAttribute("autocomplete", "off");
    form.appendChild(cdInput("url", t("cd.url"), "url", t("cd.url.ph"), "url"));
    // STRUCT-5: no relay switch; orOS asks once when the server needs it.
    // W6: Nextcloud Login Flow v2 (davkit ncLogin): no password typed here.
    form.appendChild(actions(cd.ncWait
      ? button(t("cd.nc.cancel"), "cd.nc.cancel", function () { D.ncCancel(); })
      : button(t("cd.nc"), "cd.nc", function () { cdNextcloud(D); })));
    form.appendChild(el("div", "hint", t("cd.nc.hint")));
    form.appendChild(el("div", "row-label", t("cd.or")));
    form.appendChild(cdInput("user", t("cd.user"), "text", "", "username"));
    form.appendChild(cdInput("pass", t("cd.pass"), "password", "", "current-password"));
    var go = el("button", "btn primary", t(cd.busy ? "cd.working" : "cd.go"));
    go.type = "submit";
    go.setAttribute("data-k", "cd.go");
    if (cd.busy) go.disabled = true;
    form.appendChild(actions(go, button(t("cd.cancel"), "cd.cancel", function () {
      if (cd.ncWait) D.ncCancel();
      cd.open = false; cd.pass = ""; cd.msg = null; render();
    })));
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (cd.busy) return;
      var pass = cd.pass;
      cd.pass = "";
      cd.busy = true;
      cd.msg = { kind: "dim", key: "cd.working" };
      render();
      var R = relayApi(), relay = !!(R && R.allowed(cd.url));
      var done = function () { cd.busy = false; cd.open = false; cd.msg = { kind: "ok", key: "cd.ok" }; render(); };
      var failed = function (e) { cd.busy = false; cd.msg = cdErr(e); render(); };
      D.connect({ url: cd.url, user: cd.user, relay: relay }, pass).then(done, function (e) {
        // STRUCT-5: the browser could not reach the server: ask once.
        if (relay || !R || !cdNeedsRelay(e)) { failed(e); return; }
        R.ask(cd.url).then(function (ok) {
          if (!ok) { failed(e); return; }
          D.connect({ url: cd.url, user: cd.user, relay: true }, pass).then(done, failed);
        });
      });
    });
    return form;
  }
  // The window opens on the click (no pop-up blocker), the server's
  // page goes into it once Nextcloud answers.
  function cdNextcloud(D) {
    if (cd.busy) return;
    var w = null;
    try { w = window.open("about:blank", "_blank"); } catch (e) { w = null; }
    try { if (w) w.opener = null; } catch (e) {}
    cd.busy = true;
    cd.ncWait = true;
    cd.msg = { kind: "dim", key: "cd.working" };
    render();
    var R = relayApi(), relay = !!(R && R.allowed(cd.url));
    D.ncLogin({ url: cd.url, relay: relay }, function (url) {
      cd.msg = { kind: "dim", key: "cd.nc.wait" };
      render();
      if (w && !w.closed) w.location.href = url;
      else window.open(url, "_blank", "noopener");
    }).then(function () {
      cd.busy = false; cd.ncWait = false; cd.open = false; cd.msg = { kind: "ok", key: "cd.ok" }; render();
    }, function (e) {
      try { if (w && !w.closed && w.location.href === "about:blank") w.close(); } catch (x) {}
      cd.busy = false; cd.ncWait = false;
      if (relay || !R || !cdNeedsRelay(e)) { cd.msg = cdErr(e); render(); return; }
      R.ask(cd.url).then(function (ok) { cd.msg = ok ? { kind: "dim", key: "cd.nc.again" } : cdErr(e); render(); });
    });
  }
  // A CalDAV/CardDAV error the relay may cure (the browser was not let in).
  function cdNeedsRelay(e) {
    var code = String((e && e.message) || "").replace(/^cd-/, "");
    return navigator.onLine !== false && (code === "unreachable" || code === "etag");
  }
  // W6: the shell's background pass (shell.js 10e) and its last result.
  function cdBgInfo() {
    var p = parentWin();
    try { return p && typeof p.__orosDavBg === "function" ? p.__orosDavBg() : null; } catch (e) { return null; }
  }
  function cdTime(at) {
    var d = new Date(at), now = new Date();
    var hm = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
    if (d.toDateString() === now.toDateString()) return hm;
    try { return d.toLocaleDateString(LANG === "el" ? "el-GR" : "en-GB", { day: "numeric", month: "short" }) + " " + hm; }
    catch (e) { return hm; }
  }
  function cdBgBlock() {
    var b = cdBgInfo();
    if (!b) return null;
    var wrap = el("div", "cd-bg");
    var lab = el("label", "check");
    var cb = el("input");
    cb.type = "checkbox";
    cb.setAttribute("data-k", "cd-bg");
    cb.checked = !b.off;
    cb.addEventListener("change", function () {
      act("caldav.bg", { on: cb.checked });
      render();
    });
    lab.appendChild(cb);
    lab.appendChild(el("span", null, t("cd.bg")));
    wrap.appendChild(lab);
    wrap.appendChild(el("div", "hint", t("cd.bg.hint")));
    if (b.off) return wrap;
    var ids = ["calendar", "contacts", "todo"].filter(function (id) { return b.apps[id] && b.apps[id].at; });
    if (!ids.length) wrap.appendChild(el("div", "hint", t("cd.bg.never")));
    ids.forEach(function (id) {
      var r = b.apps[id], v = { app: t("cd.app." + id), time: cdTime(r.at) };
      var line = el("div", r.err ? "hint warn" : "hint", t(r.err ? "cd.bg.err" : r.held ? "cd.bg.held" : "cd.bg.ok", v));
      line.setAttribute("data-k", "cd-bg-" + id);
      wrap.appendChild(line);
    });
    return wrap;
  }
  function caldavCard() {
    var D = cdApi();
    var c = card(t("cd.title"), "caldav");
    c.appendChild(el("p", "hint", t("cd.hint")));
    if (!D) {
      if (cdLoading === 2) c.appendChild(el("p", "msg msg-err", t("cd.err.other")));
      else { cdLoad(); c.appendChild(el("p", "hint", t("cd.working"))); }
      return c;
    }
    var a = D.load();
    if (!a) {
      if (cd.open) c.appendChild(cdForm(D));
      else c.appendChild(actions(button(t("cd.connect"), "cd.connect", function () {
        cd.open = true; cd.msg = null; render();
        var f = $("f-cd-url"); if (f) f.focus();
      }, "primary")));
    } else {
      var host = a.conf.url;
      try { host = new URL(a.conf.url).host; } catch (e) {}
      var st = el("div", "status status-on");
      st.appendChild(el("span", "dot"));
      var tx = el("div", "status-txt");
      tx.appendChild(el("div", "status-main", t("cd.on", { host: host, user: a.conf.user })));
      if (a.conf.relay) tx.appendChild(el("div", "hint", t("cd.via.relay")));
      st.appendChild(tx);
      c.appendChild(st);
      c.appendChild(el("div", "row-label", t("cd.found")));
      if (!a.cols.length) c.appendChild(el("p", "hint", t("cd.none")));
      var ul = el("ul", "cd-cols");
      a.cols.forEach(function (col) {
        var li = el("li", "hint");
        li.textContent = (col.name || t("cd.noname")) + " \u00b7 " + cdKind(col) + (col.readOnly ? " \u00b7 " + t("cd.ro") : "");
        ul.appendChild(li);
      });
      c.appendChild(ul);
      c.appendChild(el("p", "hint", t("cd.next")));
      var bg = cdBgBlock();
      if (bg) c.appendChild(bg);
      var chk = button(t(cd.busy ? "cd.working" : "cd.refresh"), "cd.refresh", function () {
        cd.busy = true; cd.msg = null; render();
        D.refresh().then(function () { cd.busy = false; render(); }, function (e) { cd.busy = false; cd.msg = cdErr(e); render(); });
      });
      if (cd.busy) chk.disabled = true;
      c.appendChild(actions(chk, confirmBtn(t("cd.disconnect"), t("cd.disconnect.confirm"), "cd.disconnect", function () {
        D.disconnect(); cd.msg = null; render();
      }, "danger")));
    }
    if (cd.msg) {
      var m = el("p", "msg msg-" + cd.msg.kind, t(cd.msg.key));
      m.setAttribute("role", "status");
      c.appendChild(m);
    }
    return c;
  }

  // VD-GC: unused copies in the cloud. Check changes nothing; the
  // clean-up runs only on a second tap, and only on what Check found.
  function bytesLabel(n) {
    n = +n || 0;
    if (n < 1048576) return Math.max(n ? 1 : 0, Math.round(n / 1024)) + " KB";
    if (n < 1073741824) return (n / 1048576).toFixed(1) + " MB";
    return (n / 1073741824).toFixed(2) + " GB";
  }
  // SPACE-1: how much room the cloud account has left (the whole
  // Dropbox account, or this account on the WebDAV/Nextcloud server).
  // The shell asks the cloud when this card shows and keeps the answer
  // for a few minutes; Refresh asks again.
  function spPct(pct) {   // the bar's length: a clamped 0-100 %, at least 2 % when anything is used
    pct = +pct || 0;
    return (pct > 0 ? Math.max(2, Math.min(100, pct)) : 0).toFixed(1) + "%";
  }
  function spaceCard(y) {
    var c = card(t("y.space"));
    var s = y.space;
    if (!s || s.stale) act("sync.space");
    c.appendChild(el("p", "hint", t(y.provider === "webdav" ? "y.space.hint.dav" : "y.space.hint.db")));
    var known = s && typeof s.used === "number";
    if (s && known && typeof s.total === "number" && s.total > 0) {
      var pct = Math.max(0, Math.min(100, s.used / s.total * 100));
      var low = pct >= 90;
      var bar = el("div", "sp-bar" + (low ? " low" : ""));
      bar.setAttribute("role", "meter");
      bar.setAttribute("aria-valuemin", "0");
      bar.setAttribute("aria-valuemax", "100");
      bar.setAttribute("aria-valuenow", String(Math.round(pct)));
      bar.setAttribute("aria-label", t("y.space"));
      var fill = el("span", "sp-fill");
      fill.style.width = spPct(pct);
      bar.appendChild(fill);
      c.appendChild(bar);
      var main = el("div", "sp-free", t("y.space.free", { free: bytesLabel(typeof s.free === "number" ? s.free : s.total - s.used) }));
      main.setAttribute("data-k", "y.space.free");
      c.appendChild(main);
      c.appendChild(el("div", "hint", t("y.space.used", { used: bytesLabel(s.used), total: bytesLabel(s.total), pct: Math.round(pct) })));
      if (low) c.appendChild(el("div", "hint warn", t("y.space.low")));
    } else if (s && known) {
      c.appendChild(el("div", "hint", t("y.space.used.only", { used: bytesLabel(s.used) })));
      c.appendChild(el("div", "hint", t("y.space.nolimit")));
    } else if (s && typeof s.free === "number") {
      c.appendChild(el("div", "sp-free", t("y.space.free", { free: bytesLabel(s.free) })));
    } else if (s && s.none) {
      c.appendChild(el("div", "hint", t("y.space.none")));
    }
    if (s && s.err) c.appendChild(el("div", "msg msg-err", s.err));
    if (!s || s.busy) c.appendChild(el("div", "hint", t("y.space.checking")));
    var b = button(t("y.space.refresh"), "y.space.refresh", function () { act("sync.space", { force: true }); });
    if (!s || s.busy) b.disabled = true;
    c.appendChild(actions(b));
    return c;
  }
  function cleanCard(y) {
    var c = card(t("y.clean"));
    var days = y.cleanDays || 30;
    c.appendChild(el("p", "hint", t("y.clean.hint", { days: days })));
    var k = y.clean || {}, u = k.usage, r = k.result;
    if (r) {
      var done = el("div", "msg msg-ok", t("y.clean.done", { n: r.removed, size: bytesLabel(r.bytes) }));
      done.setAttribute("role", "status");
      c.appendChild(done);
      if (r.healed) c.appendChild(el("div", "hint", t("y.clean.healed", { n: r.healed })));
      if (r.stopped) c.appendChild(el("div", "msg msg-dim", t("y.clean.stopped")));
      if (r.lost && r.lost.length) {
        c.appendChild(el("div", "msg msg-err", t("y.clean.lost", { list: r.lost.join(", ") })));
      }
    }
    if (k.code) {
      var code = k.code.replace(/^clean-/, "");
      var key = code === "no-manifest" || code === "mismatch" ? "y.clean.hold." + code : "y.clean.err." + code;
      c.appendChild(el("div", "msg msg-err", t(key)));
    } else if (k.err) {
      c.appendChild(el("div", "msg msg-err", k.err));
    }
    if (k.busy === "check") c.appendChild(el("div", "hint", t("y.clean.checking")));
    if (u && k.busy !== "check") {
      c.appendChild(el("div", "hint", t("y.clean.used", { n: u.files, size: bytesLabel(u.fileBytes) })));
      c.appendChild(el("div", "hint", t("y.clean.unused", { n: u.unused, size: bytesLabel(u.unusedBytes) })));
      if (u.missing) c.appendChild(el("div", "hint", t("y.clean.missing", { n: u.missing })));
      if (u.hold) {
        c.appendChild(el("div", "msg msg-err", t("y.clean.hold." + (u.hold === "no-manifest" ? "no-manifest" : "mismatch"))));
      } else if (u.free > 0) {
        c.appendChild(el("div", "hint", t("y.clean.free", { n: u.free, size: bytesLabel(u.freeBytes) })));
        if (u.unused > u.free) c.appendChild(el("div", "hint", t("y.clean.young", { days: days })));
      } else {
        c.appendChild(el("div", "hint", t(u.unused ? "y.clean.young" : "y.clean.none", { days: days })));
      }
      // VD-SETTLE: when the first young copy may go, and which files
      // this device sent most often (names as plain text)
      if (!u.hold && u.nextFreeAt > 0 && !(u.free > 0)) {
        var nd = new Date(u.nextFreeAt);
        if (!isNaN(nd.getTime())) {
          c.appendChild(el("div", "hint", t("y.clean.next", {
            date: nd.toLocaleDateString(LANG === "el" ? "el-GR" : "en-GB", { day: "numeric", month: "long" }) })));
        }
      }
      if (u.sentMost && u.sentMost.length) {
        c.appendChild(el("div", "hint", t("y.clean.sent")));
        var ul = el("ul", "hint");
        u.sentMost.forEach(function (e) {
          ul.appendChild(el("li", "", t("y.clean.sent.item", { name: String(e.name), n: +e.n || 0, size: bytesLabel(e.bytes) })));
        });
        c.appendChild(ul);
      }
    }
    c.appendChild(el("p", "hint", t("y.clean.settle")));
    var btns = [];
    if (k.busy === "clean") {
      var pg = k.progress;
      if (pg && pg.total > 0) {
        c.appendChild(el("div", "hint", t("y.clean.progress", { done: Math.min(+pg.done || 0, pg.total), total: pg.total })));
      }
      c.appendChild(el("div", "hint", t("y.clean.keepopen")));
      var w = button(t("y.clean.running"), "y.clean.run", function () {});
      w.disabled = true;
      btns.push(w);
    } else {
      var chk = button(t("y.clean.check"), "y.clean.check", function () { act("sync.clean.check"); });
      if (k.busy) chk.disabled = true;
      btns.push(chk);
      if (u && !u.hold && u.free > 0 && !k.busy) {
        btns.push(confirmBtn(t("y.clean.run", { size: bytesLabel(u.freeBytes) }),
          t("y.clean.run.confirm", { n: u.free }), "y.clean.run", function () { act("sync.clean.run"); }, "danger"));
      }
    }
    c.appendChild(actions.apply(null, btns));
    return c;
  }

  // A43: the cloud's daily backups, newest first, each with Restore
  // (two taps). A backup sealed with an older passphrase asks for it
  // here; that field, like the unlock one, lives only in memory.
  var oldPass = { value: "" };
  function backupsCard(y) {
    var c = card(t("y.backups"));
    c.appendChild(el("p", "hint", t("y.backups.hint")));
    var b = y.backups;
    if (!b) {
      c.appendChild(actions(button(t("y.backups.show"), "y.backups.show", function () { act("sync.backups.load"); })));
      return c;
    }
    if (b.err) c.appendChild(el("div", "msg msg-err", b.err));
    if (b.loading && !b.list.length) c.appendChild(el("div", "hint", t("y.backups.loading")));
    else if (!b.list.length && !b.err) c.appendChild(el("div", "hint", t("y.backups.none")));
    var locale = LANG === "el" ? "el-GR" : "en-GB";
    b.list.forEach(function (e, i) {
      var d = new Date(e.at);
      var when = isNaN(d.getTime()) ? e.name : d.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
      var size = e.size > 0 ? (e.size < 1048576 ? Math.max(1, Math.round(e.size / 1024)) + " KB"
                                                 : (e.size / 1048576).toFixed(1) + " MB") : "";
      var r = el("div", "row backup-row");
      var head = el("div", "row-head");
      head.appendChild(el("div", "row-label", when));
      r.appendChild(head);
      if (size) r.appendChild(el("div", "hint", size));
      var ctl = el("div", "row-ctl");
      if (y.restoring === e.name) {
        var w = button(t("y.backups.restoring"), "y.restore:" + i, function () {});
        w.disabled = true;
        ctl.appendChild(w);
      } else {
        var rb = confirmBtn(t("y.backups.restore"), t("y.backups.restore.confirm"), "y.restore:" + i, function () {
          act("sync.restore", { name: e.name });
        });
        if (y.restoring) rb.disabled = true;
        ctl.appendChild(rb);
      }
      r.appendChild(ctl);
      if (y.oldPassFor === e.name && !y.restoring) r.appendChild(oldPassForm(e.name));
      c.appendChild(r);
    });
    return c;
  }
  function oldPassForm(name) {
    var form = el("form", "pass");
    form.setAttribute("autocomplete", "off");
    var lab = el("label", "row-label", t("y.backups.old"));
    lab.htmlFor = "f-oldpass";
    form.appendChild(lab);
    var inp = el("input");
    inp.id = "f-oldpass";
    inp.type = "password";
    inp.autocomplete = "off";
    inp.spellcheck = false;
    inp.value = oldPass.value;
    inp.setAttribute("data-k", "oldpass");
    inp.addEventListener("input", function () { oldPass.value = inp.value; });
    var ir = el("div", "pass-row");
    ir.appendChild(inp);
    form.appendChild(ir);
    var go = el("button", "btn primary", t("y.backups.old.go"));
    go.type = "submit";
    go.setAttribute("data-k", "y.backups.old.go");
    form.appendChild(actions(go));
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var pw = oldPass.value;
      oldPass.value = "";
      if (pw) act("sync.restore", { name: name, old: pw });
    });
    return form;
  }

  // ---------- 6b. Section: Screen lock ----------
  // The lock lives in the shell (lock.js, window.parent.orosLock): it
  // keeps only a slow hash on this device. The typed PIN / passphrase
  // stays in `lk` until it is handed over, then it is cleared.
  var lk = { mode: null, kind: "pin", a: "", b: "", cur: "", bio: "", msg: null, bioMsg: null, bioSlow: false, bioT: null,
             appPend: null, appCur: "", appMsg: null };

  function lockApi() {
    var p = parentWin();
    try { var L = p && p.orosLock; return (L && L.v >= 1 && typeof L.snapshot === "function") ? L : null; }
    catch (e) { return null; }
  }
  function lockClear() { lk.a = ""; lk.b = ""; lk.cur = ""; lk.bio = ""; }
  function lockMsg(kind, key, vars) { lk.msg = { kind: kind, key: key, vars: vars || null }; }
  function lockResult(r, okKey) {
    if (r && r.ok) {
      lk.mode = null;
      lockClear();
      lockMsg("ok", okKey);
    } else {
      var code = (r && r.code) || "crypto";
      lk.cur = "";
      if (code === "wait") lockMsg("err", "l.msg.wait", { n: Math.max(1, Math.ceil((r.wait || 0) / 60000)) });
      else lockMsg("err", "l.msg." + (/^(wrong|pin|short|long|storage|busy|strict|strict-pass|duress)$/.test(code) ? code : "crypto"));
    }
    render();
  }

  function lockField(key, label, kind) {
    var wrap = el("div", "dav-field");
    var lab = el("label", "row-label", label);
    lab.htmlFor = "f-lk-" + key;
    wrap.appendChild(lab);
    var inp = el("input");
    inp.id = "f-lk-" + key;
    inp.type = "password";
    inp.autocomplete = "off";
    inp.spellcheck = false;
    inp.setAttribute("autocapitalize", "off");
    if (kind === "pin") {
      inp.inputMode = "numeric";
      inp.maxLength = 12;
      inp.setAttribute("pattern", "[0-9]*");
    } else {
      inp.maxLength = 256;
    }
    inp.value = lk[key];
    inp.setAttribute("data-k", "lk-" + key);
    inp.addEventListener("input", function () { lk[key] = inp.value; });
    wrap.appendChild(inp);
    return wrap;
  }

  // mode "on" / "change": kind + new secret twice (+ the current one).
  // mode "off": the current one.
  function lockForm(L, k) {
    var form = el("form", "pass dav-form");
    form.setAttribute("autocomplete", "off");
    var curKind = k.kind || "pin";
    if (lk.mode !== "on") form.appendChild(lockField("cur", t("l.current." + curKind), curKind));
    if (lk.mode !== "off") {
      if (strictLevel() === "hard") lk.kind = "pass";    // Hardcore: a passphrase only
      else {
        var kr = row(t("l.kind"), null);
        kr.appendChild(segmented([
          { value: "pin", label: t("l.kind.pin") }, { value: "pass", label: t("l.kind.pass") }
        ], lk.kind, "lk-kind", function (v) { lk.kind = v; lk.a = ""; lk.b = ""; lk.msg = null; render(); }, t("l.kind")));
        form.appendChild(kr);
      }
      form.appendChild(lockField("a", t("l.new." + lk.kind), lk.kind));
      form.appendChild(lockField("b", t("l.again"), lk.kind));
    }
    var go = el("button", "btn " + (lk.mode === "off" ? "danger" : "primary"),
      t(lk.mode === "on" ? "l.turnOn" : lk.mode === "off" ? "l.turnOff" : "l.save"));
    go.type = "submit";
    go.setAttribute("data-k", "lk-go");
    if (k.busy) go.disabled = true;
    form.appendChild(actions(go, button(t("l.cancel"), "lk-cancel", function () {
      lk.mode = null;
      lk.msg = null;
      lockClear();
      render();
    })));
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (lockApi() !== L || L.snapshot().busy) return;
      if (lk.mode !== "off") {
        var why = L.core.secretProblem(lk.kind, lk.a);
        if (why !== "ok") { lockMsg("err", "l.msg." + why); render(); return; }
        if (lk.a !== lk.b) { lockMsg("err", "l.msg.mismatch"); lk.b = ""; render(); return; }
      }
      var mode = lk.mode, kind = lk.kind, a = lk.a, cur = lk.cur;
      lockClear();
      lockMsg("dim", "l.msg.working");
      render();
      var p = mode === "on" ? L.enable(kind, a) : mode === "off" ? L.disable(cur) : L.change(cur, kind, a);
      p.then(function (r) { lockResult(r, mode === "on" ? "l.msg.on" : mode === "off" ? "l.msg.off" : "l.msg.changed"); },
             function () { lockResult(null); });
    });
    return form;
  }

  function secLock(host, s) {
    var L = lockApi();
    var c1 = card(null);
    c1.appendChild(el("p", "hint", t("l.intro")));
    if (!L || !L.available()) {
      c1.appendChild(el("p", "msg msg-err", t("l.na")));
      host.appendChild(c1);
      return;
    }
    var k = L.snapshot();
    if (lk.mode === "on" && k.on) lk.mode = null;
    if ((lk.mode === "change" || lk.mode === "off") && !k.on) lk.mode = null;
    var sr = row(t("l.status"), null, { scope: "lock" });
    sr.appendChild(el("div", "version", t(!k.on ? "l.status.off" : k.kind === "pass" ? "l.status.pass" : "l.status.pin")));
    c1.appendChild(sr);
    var strict = strictLevel();
    if (lk.mode === "off" && strict) lk.mode = null;
    if (lk.mode) {
      c1.appendChild(lockForm(L, k));
    } else if (!k.on) {
      c1.appendChild(actions(button(t("l.turnOn"), "lk-on", function () {
        lk.mode = "on"; lk.kind = "pin"; lk.msg = null; lockClear(); render();
        var f = $("f-lk-a"); if (f) f.focus();
      }, "primary")));
    } else {
      c1.appendChild(actions(
        button(t("l.lockNow"), "lk-now", function () { L.lock(); }, "primary"),
        button(t("l.change"), "lk-change", function () {
          lk.mode = "change"; lk.kind = k.kind || "pin"; lk.msg = null; lockClear(); render();
          var f = $("f-lk-cur"); if (f) f.focus();
        }),
        strict ? null : button(t("l.turnOff"), "lk-off", function () {
          lk.mode = "off"; lk.msg = null; lockClear(); render();
          var f = $("f-lk-cur"); if (f) f.focus();
        })));
    }
    if (strict) {
      var sl = el("p", "hint", t(strict === "hard" ? "l.strict.hard" : "l.strict"));
      sl.appendChild(document.createTextNode(" "));
      var sb = el("button", "linkish", t("s.sensitive"));
      sb.type = "button";
      sb.setAttribute("data-k", "lk-strict");
      sb.addEventListener("click", function () { go("sensitive", true); });
      sl.appendChild(sb);
      c1.appendChild(sl);
    }
    if (lk.msg) c1.appendChild(el("p", "msg msg-" + lk.msg.kind, t(lk.msg.key, lk.msg.vars)));
    host.appendChild(c1);

    if (k.on) {
      var c2 = card(t("l.when"));
      c2.appendChild(el("p", "hint", t("l.start")));
      var caps = strict ? (strictApi() && strictApi().caps(strict)) : null;
      var idles = caps ? k.idles.filter(function (m) { return m > 0 && m <= caps.idle; }) : k.idles;
      if (idles.indexOf(k.idle) === -1) idles = idles.concat([k.idle]);
      c2.appendChild(row(t("l.idle"), select(idles.map(function (m) {
        return { value: m, label: m ? t("l.idle.min", { n: m }) : t("l.idle.never") };
      }), k.idle, "lk-idle", function (v) { L.option("idle", Number(v)); render(); }), { forId: "f-lk-idle" }));
      var hsw = switchBtn(k.hidden, "lk-hidden", function (v) { L.option("hidden", v); render(); }, t("l.hidden"));
      if (caps && caps.hidden) hsw.disabled = true;     // Sensitive work keeps it on
      c2.appendChild(row(t("l.hidden"), hsw, { hint: t("l.hidden.hint") }));
      // LOCKLOOK-1: the person's own wallpaper blurred behind the lock, or plain.
      c2.appendChild(row(t("l.look"), select([
        { value: "wall", label: t("l.look.wall") }, { value: "plain", label: t("l.look.plain") }
      ], k.look === "plain" ? "plain" : "wall", "lk-look", function (v) { L.option("look", v); render(); }),
        { forId: "f-lk-look", hint: t("l.look.hint") }));
      host.appendChild(c2);
      if (k.info) secLockInfo(host, L, k, strict);
      if (L.apps) secLockApps(host, L, k, s, strict);
    }

    if (k.on && strict !== "hard" && L.bio && typeof L.bio.state === "function" && L.bio.state().linked) secLockBio(host, L, k);

    var c3 = card(null);
    c3.appendChild(el("p", "hint", t("l.honest")));
    c3.appendChild(el("p", "hint", t("l.forgot")));
    host.appendChild(c3);
  }

  // Lock-screen info (APPLOCK-1 wave 4, idea 13): off by default; the
  // next event's time, music buttons, the number of notices. lock.js
  // hides it all under Sensitive work and on a till.
  function secLockInfo(host, L, k, strict) {
    var c = card(t("l.info"), "lock-info");
    c.appendChild(el("p", "hint", t("l.info.hint")));
    [["ev", "l.info.ev"], ["mu", "l.info.mu"], ["nc", "l.info.nc"], ["lt", "l.info.lt"]].forEach(function (x) {
      var sw = switchBtn(!!k.info[x[0]], "lk-info-" + x[0], function (v) {
        var o = {}; o[x[0]] = !!v; L.option("info", o); render();
      }, t(x[1]));
      c.appendChild(row(t(x[1]), sw, x[0] === "nc" && k.look !== "plain" ? { hint: t("l.info.ncLook") } : null));
    });
    if (strict) c.appendChild(el("p", "hint", t("l.info.strict")));
    host.appendChild(c);
  }

  // App lock (APPLOCK-1, lock.js orosLock.apps): which apps ask the PIN
  // even while orOS is unlocked, and whether the lock covers all of orOS
  // or only them. Locking an app needs nothing; opening one up again
  // needs the current PIN / passphrase (lk.appCur, cleared after use).
  function lockAppResult(r, okKey, vars) {
    lk.appCur = "";
    if (r && r.ok) { lk.appPend = null; lk.appMsg = { kind: "ok", key: okKey, vars: vars || null }; }
    else {
      var code = (r && r.code) || "crypto";
      if (code === "wait") lk.appMsg = { kind: "err", key: "l.msg.wait", vars: { n: Math.max(1, Math.ceil((r.wait || 0) / 60000)) } };
      else lk.appMsg = { kind: "err", key: "l.msg." + (/^(wrong|storage|busy)$/.test(code) ? code : "crypto") };
    }
    render();
  }
  function secLockApps(host, L, k, s, strict) {
    var c = card(t("l.apps"), "lock-apps");
    c.appendChild(el("p", "hint", t("l.apps.hint")));
    // Scope: all of orOS, or only the chosen apps.
    var sr = row(t("l.scope"), null, { hint: t(k.scope === "apps" ? "l.scope.apps.hint" : "l.scope.all.hint") });
    var seg = segmented([
      { value: "all", label: t("l.scope.all") }, { value: "apps", label: t("l.scope.apps") }
    ], k.scope || "all", "lk-scope", function (v) { L.option("scope", v); render(); }, t("l.scope"));
    if (strict) Array.prototype.forEach.call(seg.querySelectorAll("button"), function (b) { b.disabled = true; });
    sr.appendChild(seg);
    c.appendChild(sr);
    var names = {};
    (s && Array.isArray(s.menu) ? s.menu : []).forEach(function (a) { if (a && typeof a.id === "string") names[a.id] = String(a.name || a.id); });
    var st = L.apps.list(), free = L.apps.free || [];
    if (st.broken) c.appendChild(el("p", "msg msg-err", t("l.apps.broken")));
    var ids = Object.keys(st.apps).sort(function (a, b) { return String(names[a] || a).localeCompare(String(names[b] || b)); });
    if (!ids.length) c.appendChild(el("p", "hint", t("l.apps.none")));
    ids.forEach(function (id) {
      var hid = st.apps[id] === "hide";
      var r = row(names[id] || id, null, { scope: "lock-app:" + id, hint: t(hid ? "l.apps.isHidden" : "l.apps.isLocked") });
      var pend = function (value) {
        return function () {
          lk.appPend = { id: id, value: value };
          lk.appCur = "";
          lk.appMsg = null;
          render();
          var f = $("f-lk-appcur"); if (f) f.focus();
        };
      };
      // W2: hiding needs nothing; showing it in the lists again needs the PIN.
      var btns = el("div", "actions");
      btns.appendChild(hid ? button(t("l.apps.unhide"), "lk-app-show:" + id, pend("lock"))
        : button(t("l.apps.hide"), "lk-app-hide:" + id, function () {
            L.apps.set(id, "hide").then(function (x) { lockAppResult(x, "l.apps.hidden", { app: names[id] || id }); },
                                        function () { lockAppResult(null); });
          }));
      btns.appendChild(button(t("l.apps.remove"), "lk-app-off:" + id, pend("")));
      r.appendChild(btns);
      c.appendChild(r);
    });
    if (lk.appPend && (st.apps[lk.appPend.id] || st.broken)) {
      var form = el("form", "pass dav-form");
      form.setAttribute("autocomplete", "off");
      var kind = k.kind || "pin";
      form.appendChild(el("p", "hint", t(lk.appPend.value === "lock" ? "l.apps.askShow" : "l.apps.askPin", { app: names[lk.appPend.id] || lk.appPend.id })));
      var wrap = el("div", "dav-field");
      var lab = el("label", "row-label", t("l.current." + kind));
      lab.htmlFor = "f-lk-appcur";
      wrap.appendChild(lab);
      var inp = el("input");
      inp.id = "f-lk-appcur";
      inp.type = "password";
      inp.autocomplete = "off";
      inp.spellcheck = false;
      inp.setAttribute("autocapitalize", "off");
      if (kind === "pin") { inp.inputMode = "numeric"; inp.maxLength = 12; inp.setAttribute("pattern", "[0-9]*"); }
      else inp.maxLength = 256;
      inp.setAttribute("data-k", "lk-appcur");
      inp.addEventListener("input", function () { lk.appCur = inp.value; });
      wrap.appendChild(inp);
      form.appendChild(wrap);
      var go = el("button", "btn primary", t(lk.appPend.value === "lock" ? "l.apps.unhide" : "l.apps.removeGo"));
      go.type = "submit";
      go.setAttribute("data-k", "lk-app-go");
      form.appendChild(actions(go, button(t("l.cancel"), "lk-app-cancel", function () { lk.appPend = null; lk.appCur = ""; render(); })));
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        if (lockApi() !== L || !lk.appPend) return;
        var p = lk.appPend, cur = lk.appCur;
        lk.appCur = "";
        L.apps.set(p.id, p.value, cur).then(function (r) { lockAppResult(r, p.value === "lock" ? "l.apps.shown" : "l.apps.removed", { app: names[p.id] || p.id }); },
                                            function () { lockAppResult(null); });
      });
      c.appendChild(form);
    }
    // Add one: every installed app not locked yet (Settings never).
    var opts = [{ value: "", label: t("l.apps.pick") }];
    Object.keys(names).filter(function (id) { return !st.apps[id] && free.indexOf(id) === -1; })
      .sort(function (a, b) { return names[a].localeCompare(names[b]); })
      .forEach(function (id) { opts.push({ value: id, label: names[id] }); });
    var pick = { v: "" };
    var add = row(t("l.apps.add"), select(opts, "", "lk-app-add", function (v) { pick.v = v; }), { forId: "f-lk-app-add" });
    c.appendChild(add);
    c.appendChild(actions(
      button(t("l.apps.lock"), "lk-app-lock", function () {
        var id = pick.v || ($("f-lk-app-add") || {}).value;
        if (!id) return;
        L.apps.set(id, "lock").then(function (r) { lockAppResult(r, "l.apps.locked", { app: names[id] || id }); },
                                    function () { lockAppResult(null); });
      }, "primary"),
      button(t("l.apps.hide"), "lk-app-addhide", function () {
        var id = pick.v || ($("f-lk-app-add") || {}).value;
        if (!id) return;
        L.apps.set(id, "hide").then(function (r) { lockAppResult(r, "l.apps.hidden", { app: names[id] || id }); },
                                    function () { lockAppResult(null); });
      }),
      ids.length ? button(t("l.apps.now"), "lk-app-now", function () { L.apps.relock(); lk.appMsg = { kind: "ok", key: "l.apps.nowDone" }; render(); }) : null));
    if (lk.appMsg) c.appendChild(el("p", "msg msg-" + lk.appMsg.kind, t(lk.appMsg.key, lk.appMsg.vars)));
    c.appendChild(el("p", "hint", t("l.apps.honest")));
    host.appendChild(c);
  }

  // Fingerprint or face on this phone (LK-BIO): only in the orOS app and
  // in orOS Passwords on Android, where the app keeps the secret.
  function lockBioDate(at) {
    try { return new Date(at).toLocaleDateString(LANG === "el" ? "el-GR" : "en-GB", { day: "numeric", month: "long", year: "numeric" }); }
    catch (e) { return new Date(at).toDateString(); }
  }
  function lockBioResult(r, pc) {
    if (r && r.ok) { lk.bio = ""; lk.bioMsg = { kind: "ok", key: pc ? "l.bio.doneOnPc" : "l.bio.doneOn" }; render(); return; }
    var c = (r && r.code) || "failed";
    lk.bio = "";
    if (c === "cancel") lk.bioMsg = null;
    else if (c === "wait") lk.bioMsg = { kind: "err", key: "l.msg.wait", vars: { n: Math.max(1, Math.ceil((r.wait || 0) / 60000)) } };
    else if (c === "wrong") lk.bioMsg = { kind: "err", key: "l.msg.wrong" };
    else lk.bioMsg = { kind: "err", key: "l.bio.err." + (/^(lockout|invalidated|timeout|unavailable|storage|busy)$/.test(c) ? c : "failed") };
    render();
  }
  // kind: "phone" (the orOS app on Android), "hello" (Windows Hello) or
  // "finger" (fprintd on Linux), through the System extension.
  function secLockBio(host, L, k) {
    var st = L.bio.state(), kind = st.kind || "phone", pc = kind !== "phone";
    var c = card(t(kind === "hello" ? "l.bio.hello" : kind === "finger" ? "l.bio.finger" : "l.bio"));
    c.appendChild(el("p", "hint", t(pc ? "l.bio.text." + kind : "l.bio.text")));
    if (st.can === null) {
      // An app from before this feature never answers: say so after a moment.
      if (!lk.bioT) {
        L.bio.refresh();
        lk.bioT = setTimeout(function () { lk.bioSlow = true; render(); }, 4000);
      }
      c.appendChild(el("p", "msg msg-dim", t(pc ? (lk.bioSlow ? "l.bio.updatePc" : "l.bio.waitPc") : (lk.bioSlow ? "l.bio.update" : "l.bio.wait"))));
    } else if (st.can !== "ok") {
      c.appendChild(el("p", "msg msg-dim", t(pc && (st.can === "none" || st.can === "no-hw") ? "l.bio.can." + st.can + "." + kind : "l.bio.can." + st.can)));
    } else if (st.on) {
      var sr = row(t("l.status"), null, { scope: "lock-bio" });
      sr.appendChild(el("div", "version", t(pc ? "l.bio.isOnPc" : "l.bio.isOn", { d: lockBioDate(st.at) })));
      c.appendChild(sr);
      if (st.due === "days") c.appendChild(el("p", "hint", t(k.kind === "pass" ? "l.bio.daysPass" : "l.bio.days")));
      c.appendChild(actions(button(t("l.bio.off"), "lk-bio-off", function () {
        L.bio.disable();
        lk.bioMsg = { kind: "ok", key: pc ? "l.bio.doneOffPc" : "l.bio.doneOff" };
        render();
      }, "danger")));
    } else {
      var form = el("form", "pass dav-form");
      form.setAttribute("autocomplete", "off");
      form.appendChild(lockField("bio", t("l.current." + (k.kind || "pin")), k.kind || "pin"));
      form.appendChild(el("p", "hint", t(pc ? "l.bio.pinHint." + kind : "l.bio.pinHint")));
      var go = el("button", "btn primary", t(pc ? "l.bio.onPc" : "l.bio.on"));
      go.type = "submit";
      go.setAttribute("data-k", "lk-bio-on");
      if (k.busy) go.disabled = true;
      form.appendChild(actions(go));
      // One tap: the prompt opens at once (a phone needs the tap), then
      // the PIN is checked.
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        if (lockApi() !== L || L.snapshot().busy) return;
        var cur = lk.bio;
        if (!cur) { var f = $("f-lk-bio"); if (f) f.focus(); return; }
        lk.bio = "";
        lk.bioMsg = { kind: "dim", key: pc ? "l.bio.workingPc" : "l.bio.working" };
        var p = L.bio.enable(cur);
        render();
        p.then(function (r) { lockBioResult(r, pc); }, function () { lockBioResult(null, pc); });
      });
      c.appendChild(form);
    }
    if (lk.bioMsg) c.appendChild(el("p", "msg msg-" + lk.bioMsg.kind, t(lk.bioMsg.key, lk.bioMsg.vars)));
    host.appendChild(c);
  }

  // ---------- 6b2. Section: Sensitive work (lock.js window.orosStrict) ----------
  // One switch for work that must not leak, on this device only: Normal
  // or Hardcore. The list shows what turning it on needs and changes;
  // turning it off asks for the lock's PIN or passphrase and brings the
  // earlier lock times and push back. The typed secret stays in `sv.cur`
  // only until it is handed over.
  var sv = { level: "on", off: false, cur: "", msg: null, dz: false, dzCur: "", dzA: "", dzB: "", dzCloud: false, dzMsg: null,
    tv: false, tvPass: "", tvMsg: null, dm: false, dmCur: "", dmDays: 7, dmMsg: null };
  var SV_ITEMS = ["lock", "lockPass", "lockTimes", "remember", "push", "bio", "davRelay", "backup", "passLen", "worker"];

  function strictApi() {
    var p = parentWin();
    try { var S = p && p.orosStrict; return (S && S.v >= 1 && typeof S.check === "function") ? S : null; }
    catch (e) { return null; }
  }
  function strictLevel() {
    var S = strictApi();
    try { return S ? S.level() : null; } catch (e) { return null; }
  }
  function svMsg(kind, key, vars) { sv.msg = { kind: kind, key: key, vars: vars || null }; }
  function openHelpTopic(id) {
    var p = parentWin();
    try { if (p && p.orosHelp && typeof p.orosHelp.open === "function") p.orosHelp.open("t/" + id); } catch (e) {}
  }

  function svChecklist(S, level) {
    var res = S.check(level), caps = S.caps(level) || {};
    var ul = el("ul", "sv-list");
    res.items.forEach(function (it) {
      if (SV_ITEMS.indexOf(it.id) === -1) return;
      var li = el("li", "sv-item sv-" + it.state);
      li.setAttribute("data-k", "sv-item:" + it.id);
      li.appendChild(el("span", "sv-text", t("sv.i." + it.id, { n: caps.idle || 2 })));
      li.appendChild(el("span", "sv-state", t("sv.st." + it.state)));
      if (it.state === "need" || it.state === "advice") {
        var to = it.id === "lock" || it.id === "lockPass" ? "lock"
               : it.id === "backup" ? "backup"
               : it.id === "davRelay" || it.id === "passLen" ? "sync" : null;
        if (to) {
          var b = el("button", "linkish", t("sv.goto." + to));
          b.type = "button";
          b.setAttribute("data-k", "sv-goto:" + it.id);
          b.addEventListener("click", function () { go(to, true); });
          li.appendChild(b);
        }
        if (it.id === "worker") li.appendChild(el("span", "hint", t("sv.worker.hint")));
      }
      ul.appendChild(li);
    });
    return { ul: ul, ready: res.ready };
  }

  // Security checkup (STRICT-6, orosStrict.audit): live, mode on or off.
  var AUDIT_GO = { lock: "lock", lockPass: "lock", auditIdle: "lock", auditHidden: "lock", auditBio: "lock",
    auditNoSync: "sync", remember: "sync", passLen: "sync", auditCloud: "sync", davRelay: "sync",
    push: "notifications", backup: "backup" };
  function secAudit(host, S) {
    var res;
    try { res = S.audit(); } catch (e) { return; }
    if (!res || !Array.isArray(res.items)) return;
    var ca = card(t("sv.audit"));
    ca.setAttribute("data-k", "sv-audit");
    ca.appendChild(el("p", "hint", t("sv.audit.text")));
    ca.appendChild(el("p", "sv-audit-sum" + (res.advice ? " warn" : ""), res.advice ? t("sv.audit.n", { n: res.advice }) : t("sv.audit.none")));
    var order = { advice: 0, check: 1, info: 2, ok: 3 };
    var ul = el("ul", "sv-list");
    res.items.slice().sort(function (x, y) { return order[x.state] - order[y.state]; }).forEach(function (it) {
      var li = el("li", "sv-item sv-" + (it.state === "advice" ? "need" : it.state === "ok" ? "ok" : "advice"));
      li.setAttribute("data-k", "sv-audit:" + it.id);
      li.appendChild(el("span", "sv-text", t("sv.i." + it.id)));
      li.appendChild(el("span", "sv-state", t("sv.st.a." + it.state)));
      var to = AUDIT_GO[it.id];
      if (to && it.state !== "ok") {
        var b = el("button", "linkish", t("sv.goto." + to));
        b.type = "button";
        b.setAttribute("data-k", "sv-audit-go:" + it.id);
        b.addEventListener("click", function () { go(to, true); });
        li.appendChild(b);
      }
      var why = it.state !== "ok" && it.id.indexOf("audit") === 0 ? t("sv.why." + it.id) : "";
      if (why && why !== "sv.why." + it.id) li.appendChild(el("span", "hint", why));
      ul.appendChild(li);
    });
    ca.appendChild(ul);
    host.appendChild(ca);
  }

  function secSensitive(host) {
    var S = strictApi(), L = lockApi();
    var c1 = card(null);
    c1.appendChild(el("p", "hint", t("sv.intro")));
    if (!S || !L || !L.available()) {
      c1.appendChild(el("p", "msg msg-err", t("l.na")));
      host.appendChild(c1);
      return;
    }
    var cur = strictLevel(), k = L.snapshot();
    var sr = row(t("sv.status"), null, { scope: "sensitive" });
    sr.appendChild(el("div", "version", t(cur === "hard" ? "sv.status.hard" : cur ? "sv.status.on" : "sv.status.off")));
    c1.appendChild(sr);

    if (!cur || cur === "on") {
      var pick = cur === "on" ? "hard" : sv.level;
      if (!cur) {
        var lr = row(t("sv.level"), null);
        lr.appendChild(segmented([
          { value: "on", label: t("sv.level.on") }, { value: "hard", label: t("sv.level.hard") }
        ], sv.level, "sv-level", function (v) { sv.level = v; sv.msg = null; render(); }, t("sv.level")));
        c1.appendChild(lr);
      }
      c1.appendChild(el("p", "hint", t(pick === "hard" ? "sv.hard.text" : "sv.on.text")));
      c1.appendChild(el("h3", "sv-head", t("sv.check")));
      var chk = svChecklist(S, pick);
      c1.appendChild(chk.ul);
      var onBtn = el("button", "btn " + (pick === "hard" ? "danger" : "primary"), t(pick === "hard" ? "sv.turnOnHard" : "sv.turnOn"));
      onBtn.type = "button";
      onBtn.setAttribute("data-k", "sv-on");
      if (!chk.ready || k.busy) onBtn.disabled = true;
      onBtn.addEventListener("click", function () {
        if (strictApi() !== S) return;
        svMsg("dim", "l.msg.working");
        render();
        S.enable(pick).then(function (r) {
          if (r && r.ok) { sv.off = false; svMsg("ok", pick === "hard" ? "sv.msg.hard" : "sv.msg.on"); }
          else svMsg("err", "sv.msg." + (/^(need|lower|storage)$/.test(r && r.code) ? r.code : "err"));
          render();
        }, function () { svMsg("err", "sv.msg.err"); render(); });
      });
      c1.appendChild(actions(onBtn));
      if (!chk.ready) c1.appendChild(el("p", "hint", t("sv.msg.need")));
    } else {
      c1.appendChild(el("p", "hint", t("sv.hard.text")));
    }

    if (cur) {
      if (sv.off) {
        var form = el("form", "pass dav-form");
        form.setAttribute("autocomplete", "off");
        var kind = k.kind || "pin";
        var wrap = el("div", "dav-field");
        var lab = el("label", "row-label", t("l.current." + kind));
        lab.htmlFor = "f-sv-cur";
        wrap.appendChild(lab);
        var inp = el("input");
        inp.id = "f-sv-cur";
        inp.type = "password";
        inp.autocomplete = "off";
        inp.spellcheck = false;
        inp.setAttribute("autocapitalize", "off");
        if (kind === "pin") { inp.inputMode = "numeric"; inp.maxLength = 12; inp.setAttribute("pattern", "[0-9]*"); }
        else inp.maxLength = 256;
        inp.value = sv.cur;
        inp.setAttribute("data-k", "sv-cur");
        inp.addEventListener("input", function () { sv.cur = inp.value; });
        wrap.appendChild(inp);
        form.appendChild(wrap);
        var go2 = el("button", "btn danger", t("sv.turnOff"));
        go2.type = "submit";
        go2.setAttribute("data-k", "sv-off-go");
        if (k.busy) go2.disabled = true;
        form.appendChild(actions(go2, button(t("l.cancel"), "sv-off-cancel", function () {
          sv.off = false; sv.cur = ""; sv.msg = null; render();
        })));
        form.addEventListener("submit", function (e) {
          e.preventDefault();
          if (strictApi() !== S || L.snapshot().busy) return;
          var secret = sv.cur;
          sv.cur = "";
          svMsg("dim", "l.msg.working");
          render();
          S.disable(secret).then(function (r) {
            if (r && r.ok) { sv.off = false; svMsg("ok", r.push === "failed" ? "sv.msg.offPush" : "sv.msg.off"); }
            else if (r && r.code === "wait") svMsg("err", "l.msg.wait", { n: Math.max(1, Math.ceil((r.wait || 0) / 60000)) });
            else svMsg("err", "l.msg." + (/^(wrong|busy|storage)$/.test(r && r.code) ? r.code : "crypto"));
            render();
          }, function () { svMsg("err", "sv.msg.err"); render(); });
        });
        c1.appendChild(form);
      } else {
        c1.appendChild(actions(button(t("sv.turnOff"), "sv-off", function () {
          sv.off = true; sv.cur = ""; sv.msg = null; render();
          var f = $("f-sv-cur"); if (f) f.focus();
        })));
      }
    }
    if (sv.msg) c1.appendChild(el("p", "msg msg-" + sv.msg.kind, t(sv.msg.key, sv.msg.vars)));
    host.appendChild(c1);
    if (typeof S.audit === "function") secAudit(host, S);

    if (cur) secSensitiveMore(host, S, L, k);

    // SOS (window.orosSOS): only when this orOS has it.
    if (typeof S.sosAvailable === "function" && S.sosAvailable()) {
      var c2 = card(t("sv.sos"));
      c2.appendChild(el("p", "hint", t("sv.sos.text")));
      c2.appendChild(actions(button(t("sv.sos.open"), "sv-sos", function () { S.sos(); }, "danger")));
      host.appendChild(c2);
    }

    // Claude's closed copy (Gate, GATE-FILES F2): while the mode is on
    // this device stops refreshing it; here it can also be dropped now.
    var G = gateApi(), gs = null;
    try { gs = G && typeof G.dropCopy === "function" && typeof G.state === "function" ? G.state() : null; } catch (e) { gs = null; }
    if (gs && gs.on) {
      var cg = card(t("sv.gate"));
      cg.appendChild(el("p", "hint", t(cur ? "sv.gate.on" : "sv.gate.off")));
      // STRUCT-1: deleting the copy now lives in one place, orOS Gate › More options.
      cg.appendChild(linkRow(t("sv.gate.goto"), "sv-gate-goto", function () { moreOpen.gate = true; go("services", true); }));
      host.appendChild(cg);
    }

    var c3 = card(null);
    c3.appendChild(el("p", "hint", t("sv.honest")));
    c3.appendChild(actions(button(t("sv.help"), "sv-help", function () { openHelpTopic("sensitive"); })));
    host.appendChild(c3);
  }

  // Panic lock, duress PIN and the discreet tab (STRICT-2), while the
  // mode is on. Typed secrets stay in `sv` only until handed over.
  function svField(key, label, kind) {
    var wrap = el("div", "dav-field");
    var lab = el("label", "row-label", label);
    lab.htmlFor = "f-sv-" + key;
    wrap.appendChild(lab);
    var inp = el("input");
    inp.id = "f-sv-" + key;
    inp.type = "password";
    inp.autocomplete = "off";
    inp.spellcheck = false;
    inp.setAttribute("autocapitalize", "off");
    if (kind === "pin") { inp.inputMode = "numeric"; inp.maxLength = 12; inp.setAttribute("pattern", "[0-9]*"); }
    else inp.maxLength = 256;
    inp.value = sv[key];
    inp.setAttribute("data-k", "sv-" + key);
    inp.addEventListener("input", function () { sv[key] = inp.value; });
    wrap.appendChild(inp);
    return wrap;
  }
  function secSensitiveMore(host, S, L, k) {
    var kind = k.kind || "pin";
    var cp = card(t("sv.panic"));
    cp.appendChild(el("p", "hint", t("sv.panic.text")));
    cp.appendChild(actions(button(t("l.lockNow"), "sv-lock", function () { L.lock(); }, "primary")));
    host.appendChild(cp);

    if (S.duress && typeof S.duress.state === "function") {
      var ds = S.duress.state();
      var cd = card(t("sv.dz"));
      cd.appendChild(el("p", "hint", t(kind === "pass" ? "sv.dz.textPass" : "sv.dz.text")));
      var sr = row(t("sv.state"), null);
      sr.appendChild(el("div", "version", t(!ds.on ? "sv.dz.off" : ds.cloud ? "sv.dz.onCloud" : "sv.dz.onDevice")));
      cd.appendChild(sr);
      if (sv.dz) {
        var form = el("form", "pass dav-form");
        form.setAttribute("autocomplete", "off");
        form.appendChild(svField("dzCur", t("l.current." + kind), kind));
        form.appendChild(svField("dzA", t(kind === "pass" ? "sv.dz.newPass" : "sv.dz.newPin"), kind));
        form.appendChild(svField("dzB", t("l.again"), kind));
        var cr = el("label", "sv-check");
        var cb = el("input");
        cb.type = "checkbox";
        cb.checked = sv.dzCloud;
        cb.setAttribute("data-k", "sv-dz-cloud");
        cb.addEventListener("change", function () { sv.dzCloud = cb.checked; render(); });
        cr.appendChild(cb);
        cr.appendChild(el("span", null, t("sv.dz.cloud")));
        form.appendChild(cr);
        form.appendChild(el("p", "hint" + (sv.dzCloud ? " warn" : ""), t(sv.dzCloud ? "sv.dz.cloud.warn" : "sv.dz.device")));
        var go = el("button", "btn danger", t("sv.dz.save"));
        go.type = "submit";
        go.setAttribute("data-k", "sv-dz-go");
        if (k.busy) go.disabled = true;
        form.appendChild(actions(go, button(t("l.cancel"), "sv-dz-cancel", function () {
          sv.dz = false; sv.dzCur = sv.dzA = sv.dzB = ""; sv.dzMsg = null; render();
        })));
        form.addEventListener("submit", function (e) {
          e.preventDefault();
          if (strictApi() !== S || L.snapshot().busy) return;
          if (sv.dzA !== sv.dzB) { sv.dzB = ""; sv.dzMsg = { kind: "err", key: "l.msg.mismatch" }; render(); return; }
          var cur2 = sv.dzCur, a = sv.dzA, cloud = sv.dzCloud;
          sv.dzCur = sv.dzA = sv.dzB = "";
          sv.dzMsg = { kind: "dim", key: "l.msg.working" };
          render();
          S.duress.set(cur2, a, cloud).then(function (r) {
            if (r && r.ok) { sv.dz = false; sv.dzMsg = { kind: "ok", key: cloud ? "sv.dz.doneCloud" : "sv.dz.done" }; }
            else if (r && r.code === "wait") sv.dzMsg = { kind: "err", key: "l.msg.wait", vars: { n: Math.max(1, Math.ceil((r.wait || 0) / 60000)) } };
            else if (r && r.code === "same") sv.dzMsg = { kind: "err", key: "sv.dz.same" };
            else sv.dzMsg = { kind: "err", key: "l.msg." + (/^(wrong|pin|short|long|storage|busy)$/.test(r && r.code) ? r.code : "crypto") };
            render();
          }, function () { sv.dzMsg = { kind: "err", key: "sv.msg.err" }; render(); });
        });
        cd.appendChild(form);
      } else {
        cd.appendChild(actions(
          button(t(ds.on ? "sv.dz.change" : "sv.dz.set"), "sv-dz", function () {
            sv.dz = true; sv.dzCloud = ds.cloud; sv.dzCur = sv.dzA = sv.dzB = ""; sv.dzMsg = null; render();
            var f = $("f-sv-dzCur"); if (f) f.focus();
          }, ds.on ? null : "primary"),
          ds.on ? button(t("sv.dz.remove"), "sv-dz-rm", function () { S.duress.clear(); sv.dzMsg = { kind: "ok", key: "sv.dz.removed" }; render(); }) : null));
      }
      if (sv.dzMsg) cd.appendChild(el("p", "msg msg-" + sv.dzMsg.kind, t(sv.dzMsg.key, sv.dzMsg.vars)));
      cd.appendChild(el("p", "hint", t("sv.dz.honest")));
      host.appendChild(cd);
    }

    // Travel mode (STRICT-3): the sync passphrase, then two taps.
    if (typeof S.travel === "function") {
      var ct = card(t("sv.tv"));
      ct.appendChild(el("p", "hint", t("sv.tv.text")));
      if (sv.tv) {
        var tf = el("form", "pass dav-form");
        tf.setAttribute("autocomplete", "off");
        tf.appendChild(svField("tvPass", t("sv.tv.pass"), "pass"));
        tf.appendChild(el("p", "hint warn", t("sv.tv.warn")));
        tf.appendChild(actions(
          confirmBtn(t("sv.tv.go"), t("sv.tv.confirm"), "sv-tv-go", function () {
            if (strictApi() !== S) return;
            var pw = sv.tvPass;
            sv.tvPass = "";
            sv.tvMsg = { kind: "dim", key: "sv.tv.working" };
            render();
            S.travel(pw).then(function (r) {
              if (r && r.ok) { sv.tvMsg = { kind: "ok", key: "sv.tv.done" }; render(); return; }
              sv.tvMsg = { kind: "err", key: "sv.tv.err." + (/^(nosync|wrong|cantcheck|unsynced|busy)$/.test(r && r.code) ? r.code : "off") };
              render();
            }, function () { sv.tvMsg = { kind: "err", key: "sv.tv.err.unsynced" }; render(); });
          }, "danger"),
          button(t("l.cancel"), "sv-tv-cancel", function () { sv.tv = false; sv.tvPass = ""; sv.tvMsg = null; render(); })));
        tf.addEventListener("submit", function (e) { e.preventDefault(); });
        ct.appendChild(tf);
      } else {
        ct.appendChild(actions(button(t("sv.tv.start"), "sv-tv", function () {
          sv.tv = true; sv.tvPass = ""; sv.tvMsg = null; render();
          var f = $("f-sv-tvPass"); if (f) f.focus();
        })));
      }
      if (sv.tvMsg) ct.appendChild(el("p", "msg msg-" + sv.tvMsg.kind, t(sv.tvMsg.key)));
      ct.appendChild(el("p", "hint", t("sv.tv.back")));
      host.appendChild(ct);
    }

    // Dead-man switch (STRICT-3): days without an unlock, then this
    // device is erased the next time orOS runs. The lock's secret first.
    if (S.deadman && typeof S.deadman.state === "function") {
      var dst = S.deadman.state();
      var cm = card(t("sv.dm"));
      cm.appendChild(el("p", "hint", t("sv.dm.text")));
      var mr = row(t("sv.state"), null);
      mr.appendChild(el("div", "version", dst.on ? t("sv.dm.on", { n: dst.days }) : t("sv.dz.off")));
      cm.appendChild(mr);
      if (sv.dm) {
        var mf = el("form", "pass dav-form");
        mf.setAttribute("autocomplete", "off");
        var opts = [{ value: 0, label: t("sv.dm.never") }].concat(S.deadman.days.map(function (n) { return { value: n, label: t("sv.dm.days", { n: n }) }; }));
        var dr = row(t("sv.dm.after"), select(opts, sv.dmDays, "sv-dm-days", function (v) { sv.dmDays = Number(v) || 0; }));
        mf.appendChild(dr);
        mf.appendChild(svField("dmCur", t("l.current." + kind), kind));
        var mg = el("button", "btn primary", t("sv.dm.save"));
        mg.type = "submit";
        mg.setAttribute("data-k", "sv-dm-go");
        if (k.busy) mg.disabled = true;
        mf.appendChild(actions(mg, button(t("l.cancel"), "sv-dm-cancel", function () { sv.dm = false; sv.dmCur = ""; sv.dmMsg = null; render(); })));
        mf.addEventListener("submit", function (e) {
          e.preventDefault();
          if (strictApi() !== S || L.snapshot().busy) return;
          var cur3 = sv.dmCur, n = sv.dmDays;
          sv.dmCur = "";
          sv.dmMsg = { kind: "dim", key: "l.msg.working" };
          render();
          S.deadman.set(cur3, n).then(function (r) {
            if (r && r.ok) { sv.dm = false; sv.dmMsg = { kind: "ok", key: n ? "sv.dm.done" : "sv.dm.offDone", vars: { n: n } }; }
            else if (r && r.code === "wait") sv.dmMsg = { kind: "err", key: "l.msg.wait", vars: { n: Math.max(1, Math.ceil((r.wait || 0) / 60000)) } };
            else sv.dmMsg = { kind: "err", key: "l.msg." + (/^(wrong|storage|busy)$/.test(r && r.code) ? r.code : "crypto") };
            render();
          }, function () { sv.dmMsg = { kind: "err", key: "sv.msg.err" }; render(); });
        });
        cm.appendChild(mf);
      } else {
        cm.appendChild(actions(button(t(dst.on ? "sv.dz.change" : "sv.dm.set"), "sv-dm", function () {
          sv.dm = true; sv.dmDays = dst.on ? dst.days : 7; sv.dmCur = ""; sv.dmMsg = null; render();
        }, dst.on ? null : "primary")));
      }
      if (sv.dmMsg) cm.appendChild(el("p", "msg msg-" + sv.dmMsg.kind, t(sv.dmMsg.key, sv.dmMsg.vars)));
      cm.appendChild(el("p", "hint", t("sv.dm.honest")));
      host.appendChild(cm);
    }

    if (typeof S.discreet === "function") {
      var cx = card(t("sv.disc"));
      cx.appendChild(row(t("sv.disc.switch"), switchBtn(S.discreet(), "sv-disc", function (v) { S.discreet(v); render(); }, t("sv.disc.switch")),
        { hint: t("sv.disc.hint") }));
      host.appendChild(cx);
    }
  }

  // ---------- 6c. Section: Users ----------
  // Several people on one orOS Portable / orOS USB (the launcher's users,
  // oros-portable users.go). The shell asks the launcher
  // (window.parent.orosUsers); every change goes through orosUsers.call,
  // which refreshes the shell's state and repaints this page. Typed
  // passwords stay in `us.f` only until they are sent, then are cleared.
  // Elsewhere (useoros.online, Android) the page explains browser
  // profiles and Android users instead.
  var us = { mode: null, id: null, f: {}, msg: null, code: null, codeKind: null, sizes: null, sizing: false, busy: false };
  // An encrypted user (oros-portable vault.go): only their own password or
  // recovery code opens their files.
  function usLocked(u) { return !!u && (u.vault === "on" || u.vault === "off-pending" || u.vault === "pending"); }

  function usersApi() {
    var p = parentWin();
    try { var U = p && p.orosUsers; return (U && U.v >= 1 && typeof U.call === "function") ? U : null; }
    catch (e) { return null; }
  }
  function usMsg(kind, key, vars) { us.msg = { kind: kind, key: key, vars: vars || null }; }
  function usOpen(mode, id) {
    us.mode = mode; us.id = id || null; us.f = {}; us.msg = null;
    render();
    var f = document.querySelector("#users-form input");
    if (f) f.focus();
  }
  function usBytes(n) {
    n = Number(n) || 0;
    if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + " KB";
    if (n < 1024 * 1024 * 1024) return Math.round(n / (1024 * 1024)) + " MB";
    return (n / (1024 * 1024 * 1024)).toFixed(1) + " GB";
  }
  function usField(key, label, kind) {
    var wrap = el("div", "dav-field");
    var lab = el("label", "row-label", label);
    lab.htmlFor = "f-us-" + key;
    wrap.appendChild(lab);
    var inp = el("input");
    inp.id = "f-us-" + key;
    inp.type = kind === "text" ? "text" : "password";
    inp.autocomplete = kind === "text" ? "off" : "new-password";
    inp.spellcheck = false;
    inp.setAttribute("autocapitalize", kind === "text" ? "words" : "off");
    inp.maxLength = kind === "text" ? 40 : 256;
    inp.value = us.f[key] || "";
    inp.setAttribute("data-k", "us-" + key);
    inp.addEventListener("input", function () { us.f[key] = inp.value; });
    wrap.appendChild(inp);
    return wrap;
  }
  function usAnswer(r, okKey, vars) {
    us.busy = false;
    if (r && r.ok) {
      if (r.code) { us.code = String(r.code); us.codeKind = us.mode === "vaultOn" ? "vault" : null; }
      us.mode = null; us.id = null; us.f = {}; us.sizes = null;
      usMsg("ok", okKey, vars);
    } else {
      var code = (r && r.error) || "bad";
      if (code === "wait" || (code === "wrong" && r.wait)) {
        usMsg("err", "u.err.wait", { n: Math.max(1, Math.ceil((r.wait || 0) / 60000)) });
      } else {
        usMsg("err", "u.err." + (/^(password|name|taken|wrong|full|busy|self|first|denied|network|vault|novault)$/.test(code) ? code : "bad"));
      }
      ["auth", "old"].forEach(function (k) { us.f[k] = ""; });
    }
    render();
  }
  // Each form: which fields, which call, what it sends.
  function usForm(U, st, who) {
    var form = el("form", "pass dav-form");
    form.id = "users-form";
    form.setAttribute("autocomplete", "off");
    var m = us.mode, name = who ? who.name : "";
    if (m === "first") {
      form.appendChild(usField("oname", t("u.f.yourName"), "text"));
      form.appendChild(usField("opw", t("u.f.yourPass")));
      form.appendChild(usField("opw2", t("u.f.again")));
    }
    if (m === "first" || m === "add") {
      form.appendChild(usField("name", t("u.f.name"), "text"));
      form.appendChild(usField("pw", t("u.f.pass")));
      form.appendChild(usField("pw2", t("u.f.again")));
    }
    if (m === "rename") form.appendChild(usField("name", t("u.f.newName"), "text"));
    if (m === "pw") form.appendChild(usField("old", t("u.f.old")));
    if (m === "pw" || m === "reset") {
      form.appendChild(usField("pw", t("u.f.new")));
      form.appendChild(usField("pw2", t("u.f.again")));
    }
    if (m === "remove") form.appendChild(el("p", "hint", t("u.removeWarn", { name: name })));
    if (m === "remove" && usLocked(who)) form.appendChild(el("p", "hint warn", t("u.vault.removeWarn", { name: name })));
    if (m === "vaultOn") form.appendChild(el("p", "hint", t("u.vault.onWarn")));
    if (m === "vaultOff") form.appendChild(el("p", "hint", t("u.vault.offWarn")));
    if (m === "vaultOn" || m === "vaultOff") form.appendChild(usField("vpw", t("u.f.old")));
    if (m === "owner") form.appendChild(el("p", "hint", t("u.ownerWarn", { name: name })));
    if (m === "add" || m === "reset" || m === "remove" || m === "owner" || m === "guest") {
      form.appendChild(usField("auth", t("u.f.auth")));
    }
    if (m !== "remove" && m !== "owner" && m !== "guest" && m !== "rename" && m !== "vaultOn" && m !== "vaultOff") form.appendChild(el("p", "hint", t("u.f.hint")));
    var goKey = { first: "u.go.add", add: "u.go.add", remove: "u.go.remove", owner: "u.go.owner",
      guest: st.guest ? "u.go.guestOff" : "u.go.guestOn", vaultOn: "u.go.vaultOn", vaultOff: "u.go.vaultOff" }[m] || "u.go.save";
    var go = el("button", "btn " + (m === "remove" ? "danger" : "primary"), t(goKey));
    go.type = "submit";
    go.setAttribute("data-k", "us-go");
    if (us.busy) go.disabled = true;
    form.appendChild(actions(go, button(t("u.cancel"), "us-cancel", function () {
      us.mode = null; us.id = null; us.f = {}; us.msg = null; render();
    })));
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (us.busy) return;
      var f = us.f, body = null, name2 = String(f.name || "").trim();
      function bad(key) { usMsg("err", key); render(); }
      if (m === "first" && !String(f.oname || "").trim()) return bad("u.err.name");
      if (m === "first" && !C.usersPassOk(f.opw)) return bad("u.err.password");
      if (m === "first" && f.opw !== f.opw2) return bad("u.err.mismatch");
      if ((m === "first" || m === "add" || m === "rename") && !name2) return bad("u.err.name");
      if (m === "first" || m === "add" || m === "pw" || m === "reset") {
        if (!C.usersPassOk(f.pw)) return bad("u.err.password");
        if (f.pw !== f.pw2) return bad("u.err.mismatch");
      }
      var call = "", okKey = "u.ok.saved", vars = null;
      if (m === "first") { call = "add"; body = { name: name2, password: f.pw, ownerName: f.oname, ownerPassword: f.opw }; okKey = "u.ok.add"; vars = { name: name2 }; }
      else if (m === "add") { call = "add"; body = { name: name2, password: f.pw, auth: f.auth }; okKey = "u.ok.add"; vars = { name: name2 }; }
      else if (m === "rename") { call = "rename"; body = { id: us.id, name: name2 }; }
      else if (m === "pw") { call = "password"; body = { id: us.id, old: f.old, password: f.pw }; }
      else if (m === "reset") { call = "password"; body = { id: us.id, auth: f.auth, password: f.pw }; }
      else if (m === "remove") { call = "remove"; body = { id: us.id, auth: f.auth }; okKey = "u.ok.removed"; }
      else if (m === "owner") { call = "owner"; body = { id: us.id, auth: f.auth }; }
      else if (m === "guest") { call = "guest"; body = { on: !st.guest, auth: f.auth }; }
      else if (m === "vaultOn") { call = "vault"; body = { on: true, password: f.vpw }; okKey = "u.ok.vaultOn"; }
      else if (m === "vaultOff") { call = "vault"; body = { on: false, password: f.vpw }; okKey = "u.ok.vaultOff"; }
      if (!call) return;
      us.f = {};
      us.busy = true;
      render();
      U.call(call, body).then(function (r) { usAnswer(r, okKey, vars); }, function () { usAnswer(null); });
    });
    return form;
  }

  function secUsers(host, s) {
    var U = usersApi(), st = s && s.users;
    var c1 = card(null);
    c1.appendChild(el("p", "hint", t("u.intro")));
    if (!U || !st) {
      c1.appendChild(el("p", "hint", t("u.web")));
      host.appendChild(c1);
      return;
    }
    host.appendChild(c1);

    if (us.code) {
      var cc = card(t("u.code.title"));
      cc.appendChild(el("p", "hint", t(us.codeKind === "vault" ? "u.vault.codeHint" : "u.code.hint")));
      cc.appendChild(el("p", "users-code", us.code));
      cc.appendChild(actions(button(t("u.code.ok"), "us-code-ok", function () { us.code = null; us.codeKind = null; us.msg = null; render(); }, "primary")));
      host.appendChild(cc);
    }

    var users = st.users || [], me = st.me || null;
    var byId = {};
    users.forEach(function (u) { byId[u.id] = u; });
    var c2 = card(st.enabled ? t("u.list") : null, "users");
    if (!st.enabled) {
      c2.appendChild(el("p", "hint", t("u.none")));
      if (us.mode === "first") c2.appendChild(usForm(U, st, null));
      else c2.appendChild(actions(button(t("u.add"), "us-first", function () { usOpen("first"); }, "primary")));
    } else {
      if (us.sizes === null && !us.sizing) {
        us.sizing = true;
        U.call("sizes").then(function (r) { us.sizing = false; us.sizes = r && !r.error ? r : {}; render(); },
          function () { us.sizing = false; us.sizes = {}; });
      }
      var owner = !!(me && me.owner);
      users.forEach(function (u) {
        var label = u.name + (u.owner ? " · " + t("u.owner") : "") + (u.vault === "on" || u.vault === "off-pending" ? " · " + t("u.encrypted") : "") +
          (me && me.id === u.id ? " · " + t("u.you") : "");
        var opts = {};
        if (us.sizes && us.sizes[u.id]) opts.hint = t("u.size", { n: usBytes(us.sizes[u.id]) });
        if (owner && !(me && me.id === u.id) && usLocked(u)) opts.hint = (opts.hint ? opts.hint + " · " : "") + t("u.vault.noReset");
        var r = row(label, null, opts);
        var mine = me && me.id === u.id;
        var btns = [];
        if (mine) {
          btns.push(button(t("u.myPassword"), "us-pw", function () { usOpen("pw", u.id); }));
          btns.push(button(t("u.rename"), "us-rename", function () { usOpen("rename", u.id); us.f.name = u.name; render(); }));
        } else if (owner) {
          if (!usLocked(u)) btns.push(button(t("u.reset"), "us-reset:" + u.id, function () { usOpen("reset", u.id); }));
          btns.push(button(t("u.rename"), "us-rename:" + u.id, function () { usOpen("rename", u.id); us.f.name = u.name; render(); }));
          btns.push(button(t("u.makeOwner"), "us-owner:" + u.id, function () { usOpen("owner", u.id); }));
          if (!u.first) btns.push(button(t("u.remove"), "us-remove:" + u.id, function () { usOpen("remove", u.id); }, "danger"));
        }
        if (btns.length && us.id !== u.id) r.appendChild(actions.apply(null, btns));
        c2.appendChild(r);
        if (us.mode && us.id === u.id) c2.appendChild(usForm(U, st, u));
      });
      if (owner) {
        if (us.mode === "add") c2.appendChild(usForm(U, st, null));
        else if (users.length < (st.max || 8)) c2.appendChild(actions(button(t("u.add"), "us-add", function () { usOpen("add"); })));
      }
      if (me) {
        c2.appendChild(row(t("u.signOut"), actions(button(t("u.signOut"), "us-signout", function () { U.signOut(); }, "primary")),
          { hint: t("u.signOut.hint") }));
      }
    }
    if (us.msg) c2.appendChild(el("p", "msg msg-" + us.msg.kind, t(us.msg.key, us.msg.vars)));
    host.appendChild(c2);

    if (st.enabled && me && me.owner) {
      var c3 = card(t("u.guest"));
      c3.appendChild(row(t("u.guest"), switchBtn(!!st.guest, "us-guest", function () { usOpen("guest"); }, t("u.guest")),
        { hint: t("u.guest.hint") }));
      if (us.mode === "guest") c3.appendChild(usForm(U, st, null));
      host.appendChild(c3);
    }

    // Encrypt my files: orOS USB, a signed-in user other than the first.
    if (st.enabled && st.vault && me && !me.guest) {
      var c5 = card(t("u.vault"));
      c5.appendChild(el("p", "hint", t("u.vault.hint")));
      if (me.first) {
        c5.appendChild(el("p", "hint", t("u.vault.first")));
      } else {
        var vs = me.vault || "";
        var stateKey = { pending: "u.vault.pending", on: "u.vault.on", "off-pending": "u.vault.offPending",
          failed: me.vaultError === "space" ? "u.vault.failedSpace" : "u.vault.failed" }[vs] || "u.vault.off";
        var vBtn = vs === "on" ? button(t("u.vault.turnOff"), "us-vault-off", function () { usOpen("vaultOff", null); })
          : vs === "pending" ? button(t("u.vault.cancel"), "us-vault-off", function () { usOpen("vaultOff", null); })
          : vs === "off-pending" ? button(t("u.vault.keep"), "us-vault-on", function () { usOpen("vaultOn", null); }, "primary")
          : button(t("u.vault.turnOn"), "us-vault-on", function () { usOpen("vaultOn", null); }, "primary");
        c5.appendChild(row(t("u.vault"), us.mode === "vaultOn" || us.mode === "vaultOff" ? null : actions(vBtn),
          { hint: t(stateKey) }));
        if (us.mode === "vaultOn" || us.mode === "vaultOff") c5.appendChild(usForm(U, st, me));
      }
      host.appendChild(c5);
    }

    var c4 = card(null);
    c4.appendChild(el("p", "hint", t("u.honest")));
    host.appendChild(c4);
  }

  // ---------- 7. Section: Backups ----------
  function secBackup(host, s) {
    var b = s.backup;
    if (b.folderSupported) {
      var c1 = card(null);
      c1.appendChild(row(t("b.auto"), select(["off", "daily", "weekly", "monthly"].map(function (v) {
        return { value: v, label: t("b.auto." + v) };
      }), b.autoexport, "b.auto", function (v) { set("autoexport", v); }),
        { scope: "autoexport", forId: "f-b.auto" }));
      var fr = row(t("b.folder"), null, { scope: "folder", hint: t("b.folder.hint") });
      fr.appendChild(el("div", "folder" + (b.lapsed ? " lapsed" : ""),
        b.folder ? b.folder : t("b.folder.none")));
      if (b.lapsed) fr.appendChild(el("div", "hint warn", t("b.folder.lapsed")));
      // The picker and the permission prompt need this very click.
      fr.appendChild(actions(
        b.folder && b.lapsed ? button(t("b.folder.reconnect"), "b.reconnect", function () { act("backup.reconnectFolder"); }, "primary") : null,
        b.folder ? button(t("b.folder.stop"), "b.stop", function () { act("backup.stopFolder"); })
                 : button(t("b.folder.choose"), "b.choose", function () { act("backup.chooseFolder"); }, "primary")));
      c1.appendChild(fr);
      host.appendChild(c1);
    } else {
      host.appendChild(el("p", "hint card-note", t("b.noFolder")));
    }

    var c2 = card(null);
    // BK-E: the switch only asks; the shell's passphrase dialog turns
    // it on once the key is stored.
    c2.appendChild(row(t("b.enc"), switchBtn(!!b.encrypt, "b.enc", function (v) { act("backup.encrypt", v); }, t("b.enc")),
      { scope: "backupenc", hint: t("b.enc.hint") }));
    if (b.encLost) {
      c2.appendChild(el("div", "hint warn", t("b.enc.lost")));
      c2.appendChild(actions(button(t("b.enc.set"), "b.enc.set", function () { act("backup.encryptPass"); }, "primary")));
    } else if (b.encrypt) {
      c2.appendChild(actions(button(t("b.enc.change"), "b.enc.change", function () { act("backup.encryptPass"); })));
    }
    c2.appendChild(actions(
      button(t("b.export"), "b.export", function () { act("backup.export"); }, "primary"),
      button(t("b.import"), "b.import", function () { act("backup.import"); }),
      b.folderSupported && b.folder && b.autoexport !== "off"
        ? button(t("b.now"), "b.now", function () { act("backup.now"); }) : null));
    c2.appendChild(el("p", "hint", t(b.encrypt ? "b.hint.enc" : "b.hint")));
    host.appendChild(c2);
  }

  // ---------- 8. Section: Language & search ----------
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var v = window.orosI18n && window.orosI18n.ver;
      var sc = document.createElement("script");
      sc.src = src + (v ? "?v=" + encodeURIComponent(v) : "");
      sc.onload = resolve; sc.onerror = reject;
      document.head.appendChild(sc);
    });
  }
  // Open across a language switch (Try it reloads this frame).
  var TR_KEY = "oros-settings-tr";
  function openTranslate() {
    try { sessionStorage.setItem(TR_KEY, "1"); } catch (e) {}
    var go2 = function () {
      window.SettingsTranslate.open({
        t: t,
        setLang: function (code) { set("lang", code); },
        onClose: function () { try { sessionStorage.removeItem(TR_KEY); } catch (e) {} }
      });
    };
    if (window.SettingsTranslate) { go2(); return; }
    loadScript("../i18n-tables.js").then(function () { return loadScript("translate.js"); }).then(go2, function () {});
  }

  function secLanguage(host, s) {
    var c1 = card(t("l.lang"), "lang");
    // Each language under its own name; a pack language that is not
    // complete yet says so (the rest shows in English).
    var langs = Array.isArray(s.langs) && s.langs.length ? s.langs
      : [{ code: "en", name: "English" }, { code: "el", name: "Ελληνικά" }];
    c1.appendChild(segmented(langs.map(function (l) {
      return { value: l.code, label: l.name };
    }), s.lang, "lang", function (v) { set("lang", v); }, t("l.lang")));
    langs.forEach(function (l) {
      if (l.code === s.lang && l.partial) c1.appendChild(el("p", "hint", t("l.lang.partial")));
    });
    host.appendChild(c1);

    secTextLangs(host);
    if (s.osk) secOsk(host, s.osk);
    if (textRepl()) secTextRepl(host);

    // Help translate (settings/translate.js, loaded on demand). With no
    // pack language yet (LANG-0: orOS itself speaks English and Greek),
    // the card is the open call: how a volunteer starts a language.
    if (window.orosI18n && window.orosI18n.LANGS.some(function (l) { return l.code !== "en" && l.code !== "el"; })) {
      var ct = card(t("tr.title"), "device");
      ct.appendChild(el("p", "hint", t("tr.card.hint")));
      ct.appendChild(actions(button(t("tr.open"), "tr.open", openTranslate)));
      host.appendChild(ct);
    } else {
      var cc = card(t("tr.title"), "device");
      cc.appendChild(el("p", "hint", t("tr.call.hint")));
      var how = el("a", "btn", t("tr.call.how"));
      how.href = TR_CALL_URL;
      how.target = "_blank";
      how.rel = "noopener";
      cc.appendChild(actions(how));
      host.appendChild(cc);
    }

    var c2 = card(t("l.search"), "search");
    c2.appendChild(el("p", "hint", s.search.length ? t("l.search.hint") : t("l.search.none")));
    if (s.search.length) {
      var list = el("div", "checks");
      s.search.forEach(function (a) {
        var lab = el("label", "check");
        var cb = el("input");
        cb.type = "checkbox";
        cb.checked = !!a.on;
        cb.setAttribute("data-k", "search:" + a.id);
        cb.addEventListener("change", function () { set("search:" + a.id, cb.checked); });
        lab.appendChild(cb);
        lab.appendChild(el("span", null, a.name));
        list.appendChild(lab);
      });
      c2.appendChild(list);
    }
    host.appendChild(c2);
    secMeaning(host);

    if (window.OrosTranslate) secTranslation(host);
    else txLoad();
  }

  // LANG-DL (Λ1): Languages for your texts. settings/langs.js loads on
  // the first open only (Settings size budget) and draws the card from
  // ../langs.js (the oros-models catalogue) with these helpers.
  var lgLoad = null;
  function lgCtx() {
    return { LANG: LANG, t: t, el: el, card: card, row: row, actions: actions, button: button,
             confirmBtn: confirmBtn, render: render, loadScript: loadScript };
  }
  function secTextLangs(host) {
    if (window.SettingsLangs) { window.SettingsLangs.draw(host, lgCtx()); return; }
    var c = card(t("lg.title"), "device");
    var wait = el("p", "hint", t("lg.loading"));
    c.appendChild(wait);
    host.appendChild(c);
    if (!lgLoad) {
      lgLoad = loadScript("langs.js");
      lgLoad.then(function () { render(); }, function () { lgLoad = null; wait.textContent = t("dv.loadFail"); });
    }
  }

  // Search by meaning (MEANING-1, the shell's semantic.js through
  // window.parent.orosMeaningLoad): one switch, this device only. On
  // downloads the model once (size shown first, progress, Cancel);
  // Off removes the model and the index (two taps).
  var mn = { M: null, loading: false, on: false, count: null, prog: -1, err: "", stop: false, counting: false };
  function meaningApi() {
    if (mn.M || mn.loading) return;
    var p = parentWin();
    if (!p || typeof p.orosMeaningLoad !== "function") return;
    mn.loading = true;
    p.orosMeaningLoad().then(function (M) {
      mn.M = M; mn.on = M.on();
      return M.count();
    }).then(function (n) { mn.count = n; }, function () { mn.err = "load"; })
      .then(function () { mn.loading = false; render(); });
  }
  function secMeaning(host) {
    var p = parentWin();
    if (!p || typeof p.orosMeaningLoad !== "function") return;
    var c = card(t("mn.title"), "device");
    c.appendChild(el("p", "hint", t("mn.hint")));
    if (!mn.M) {
      meaningApi();
      host.appendChild(c);
      return;
    }
    var M = mn.M;
    if (mn.prog >= 0) {
      c.appendChild(row(t("mn.getting", { p: Math.round(mn.prog * 100) }), button(t("mn.cancel"), "mn.cancel", function () { mn.stop = true; })));
    } else if (!mn.on) {
      c.appendChild(row(t("mn.switch"), switchBtn(false, "mn.on", function () {
        mn.prog = 0; mn.err = ""; mn.stop = false;
        render();
        var last = 0;
        M.install(function (f) {
          mn.prog = f;
          if (Date.now() - last > 400) { last = Date.now(); render(); }
        }, function () { return mn.stop; }).then(function () {
          mn.on = true; mn.prog = -1; mn.count = 0;
          if (p && typeof p.orosMeaningSync === "function") p.orosMeaningSync();
          render();
        }, function (e) {
          mn.prog = -1;
          mn.err = e && e.code === "cancelled" ? "" : (e && e.code) || "download";
          render();
        });
      }, t("mn.switch")), { hint: t("mn.size", { mb: M.MB }) }));
      if (mn.err) c.appendChild(el("p", "hint warn", t("mn.err." + (mn.err === "hash" || mn.err === "quota" ? mn.err : "download"))));
    } else {
      if (!mn.counting) {                // the index grows while Settings is open
        mn.counting = true;
        M.count().then(function (n) {
          setTimeout(function () { mn.counting = false; }, 3000);
          if (n !== mn.count) { mn.count = n; render(); }
        }, function () { mn.counting = false; });
      }
      // Turning the switch off arms "Turn off and remove" (second tap removes).
      c.appendChild(row(t("mn.switch"), switchBtn(true, "mn.on", function () {
        armed.key = "mn.remove"; armed.until = Date.now() + 10000;
        render();
      }, t("mn.switch")),
        { hint: t("mn.count", { n: mn.count == null ? "…" : mn.count }) }));
      c.appendChild(actions(confirmBtn(t("mn.remove"), t("mn.removeSure"), "mn.remove", function () {
        M.remove().then(function () { mn.on = false; mn.count = null; render(); });
      }, "danger")));
    }
    host.appendChild(c);
  }

  // translate/engine.js loads only when this section first shows, so
  // Settings opens without it (first-open budget).
  var txLoading = false;
  function txLoad() {
    if (txLoading) return;
    txLoading = true;
    loadScript("../translate/engine.js").then(function () {
      if (window.OrosTranslate) render();
    }, function () {});
  }

  // Translation on this device (translate/engine.js, Bible TRANSLATE):
  // the downloaded languages with their size, Remove (two taps), the
  // device-local "use the Assistant's AI" switch and a way to Text Tools.
  var txList = null, txBusy = false;
  function secTranslation(host) {
    var TR = window.OrosTranslate;
    var c = card(t("tx.title"), "device");
    c.appendChild(el("p", "hint", t("tx.hint")));
    if (txList === null) {
      if (!txBusy) {
        txBusy = true;
        TR.installed().then(function (l) { txList = l; }, function () { txList = []; })
          .then(function () { txBusy = false; render(); });
      }
    } else if (!txList.length) {
      c.appendChild(el("p", "hint", t("tx.none")));
    } else {
      txList.forEach(function (x) {
        var ab = x.pair.split("-");
        var r = row(t("tx.row", { a: TR.name(ab[0], LANG), b: TR.name(ab[1], LANG), mb: x.mb }),
          confirmBtn(t("tx.remove"), t("tx.removeSure"), "tx:" + x.pair, function () {
            TR.remove(x.pair).then(function () { txList = null; render(); }, function () { txList = null; render(); });
          }, "danger"));
        c.appendChild(r);
      });
    }
    var on = TR.ai.on();
    c.appendChild(row(t("tx.ai"), switchBtn(on, "tx.ai", function (v) { TR.ai.set(v); render(); }, t("tx.ai")),
      { hint: t("tx.ai.hint") }));
    c.appendChild(actions(button(t("tx.open"), "tx.open", function () {
      var p = parentWin();
      if (p && typeof p.__orosOpenAt === "function") { p.__orosOpenAt("texttools", { group: "translate" }); return; }
      act("openApp", "texttools");
    })));
    host.appendChild(c);
  }

  // On-screen keyboard (osk.js through the shell; never on phones,
  // where the snapshot is null): when it shows, and its layouts.
  function secOsk(host, o) {
    var c = card(t("o.title"), "osk");
    c.appendChild(segRow(t("o.mode"), segmented(o.modes.map(function (m) {
      return { value: m, label: t("o.mode." + m) };
    }), o.mode, "osk:mode", function (v) { set("osk:mode", v); }, t("o.mode")), { stack: true }));
    c.appendChild(el("p", "hint", t("o.hint." + o.mode)));
    if (!o.touch && o.mode === "off") c.appendChild(el("p", "hint", t("o.notouch")));
    if (o.mode !== "off") {
      var list = el("div", "checks");
      var on = o.layouts.filter(function (l) { return l.on; }).length;
      o.layouts.forEach(function (l) {
        var lab = el("label", "check");
        var cb = el("input");
        cb.type = "checkbox";
        cb.checked = !!l.on;
        cb.disabled = !!l.on && on === 1;          // one always stays on
        cb.setAttribute("data-k", "osk:layout:" + l.id);
        cb.addEventListener("change", function () { set("osk:layout:" + l.id, cb.checked); });
        lab.appendChild(cb);
        lab.appendChild(el("span", null, l.name));
        list.appendChild(lab);
      });
      c.appendChild(row(t("o.layouts"), null, { stack: true }));
      c.appendChild(list);
      c.appendChild(el("p", "hint", t("o.layouts.hint")));
    }
    host.appendChild(c);
  }

  // Text replacements (textrepl.js in the shell, TEXTREPL-1): codes and
  // their texts, synced. The editor keeps its draft here so a repaint
  // (a sync, another setting) never takes what is being typed. It is
  // marked data-oros-noexpand (and Settings is never wired anyway), so
  // typing a code into the text never replaces it.
  function textRepl() {
    var p = parentWin();
    try {
      var R = p && p.orosTextRepl;
      return (R && typeof R.list === "function" && typeof R.put === "function") ? R : null;
    } catch (e) { return null; }
  }
  var rpDraft = { id: "", k: "", t: "", err: "" }, rpQ = "", rpMsg = null, rpBusy = false;
  function secTextRepl(host) {
    var R = textRepl();
    var c = card(t("rp.title"), "textrepl");
    c.setAttribute("data-oros-noexpand", "");
    c.appendChild(el("p", "hint", t("rp.hint")));
    c.appendChild(el("p", "hint", t("rp.hint.ph")));
    if (R.paused && R.paused()) c.appendChild(el("p", "hint warn", t("rp.paused")));

    // The form: code + text, Add (or Save / Cancel while editing).
    var form = el("div", "rp-form");
    var code = el("input");
    code.id = "f-rp-code";
    code.type = "text";
    code.autocomplete = "off";
    code.spellcheck = false;
    code.maxLength = (R.limits && R.limits.code) || 32;
    code.placeholder = t("rp.code.ph");
    code.value = rpDraft.k;
    code.setAttribute("data-k", "rp:code");
    code.addEventListener("input", function () { rpDraft.k = code.value; });
    form.appendChild(labelled(t("rp.code"), "rp-code", code));
    var text = el("textarea");
    text.id = "f-rp-text";
    text.rows = 3;
    text.maxLength = (R.limits && R.limits.text) || 4000;
    text.placeholder = t("rp.text.ph");
    text.value = rpDraft.t;
    text.setAttribute("data-k", "rp:text");
    text.addEventListener("input", function () { rpDraft.t = text.value; });
    form.appendChild(labelled(t("rp.text"), "rp-text", text));
    if (rpDraft.err) {
      var err = el("p", "msg msg-err", t("rp.err." + rpDraft.err));
      err.setAttribute("role", "alert");
      form.appendChild(err);
    }
    function save() {
      var why = R.put({ id: rpDraft.id || undefined, k: rpDraft.k, t: rpDraft.t });
      rpDraft = why ? { id: rpDraft.id, k: rpDraft.k, t: rpDraft.t, err: why } : { id: "", k: "", t: "", err: "" };
      render();
      if (!why) { var f = $("f-rp-code"); if (f) f.focus(); }
    }
    code.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); text.focus(); } });
    form.appendChild(actions(
      button(rpDraft.id ? t("rp.save") : t("rp.add"), "rp:save", save, "primary"),
      rpDraft.id ? button(t("rp.cancel"), "rp:cancel", function () { rpDraft = { id: "", k: "", t: "", err: "" }; render(); }) : null));
    c.appendChild(form);

    // The list: search once there are more than 8, then one row each.
    var all = R.list(""), dup = R.dupes ? R.dupes() : {};
    if (all.length > 8) {
      var q = el("input", "rp-q");
      q.type = "search";
      q.id = "f-rp-q";
      q.placeholder = t("rp.search");
      q.setAttribute("aria-label", t("rp.search"));
      q.value = rpQ;
      q.setAttribute("data-k", "rp:q");
      q.addEventListener("input", function () { rpQ = q.value; render(); });
      c.appendChild(q);
    }
    var shown = rpQ ? R.list(rpQ) : all;
    if (!all.length) c.appendChild(el("p", "hint", t("rp.empty")));
    else if (!shown.length) c.appendChild(el("p", "hint", t("rp.nomatch")));
    var ul = el("ul", "rp-list");
    shown.forEach(function (it) {
      var li = el("li", "rp-item");
      var head = el("div", "rp-main");
      head.appendChild(el("code", "rp-code", it.k));
      var one = it.t.replace(/\s+/g, " ").trim();
      head.appendChild(el("span", "rp-text", one.length > 90 ? one.slice(0, 89) + "…" : one));
      li.appendChild(head);
      if (dup[it.k]) li.appendChild(el("p", "hint warn", t("rp.dupe")));
      li.appendChild(actions(
        button(t("rp.edit"), "rp:edit:" + it.id, function () {
          rpDraft = { id: it.id, k: it.k, t: it.t, err: "" };
          render();
          var f = $("f-rp-text"); if (f) f.focus();
        }, "btn-sm"),
        confirmBtn(t("rp.del"), t("rp.del.confirm"), "rp:del:" + it.id, function () {
          R.remove(it.id);
          if (rpDraft.id === it.id) rpDraft = { id: "", k: "", t: "", err: "" };
          render();
        }, "btn-sm danger")));
      ul.appendChild(li);
    });
    if (shown.length) c.appendChild(ul);
    if (all.length) c.appendChild(el("p", "hint", t("rp.count", { n: all.length, max: (R.limits && R.limits.live) || 500 })));

    // W2 (card 5): our own file out; our file, Gboard or macOS/iOS in
    // (merge only: nothing here is replaced or deleted).
    if (typeof R.importText === "function") {
      var io = el("div", "rp-io");
      io.appendChild(el("p", "hint", t("rp.io.hint")));
      if (rpMsg) {
        var m = el("p", "msg " + rpMsg.cls, rpMsg.text);
        m.setAttribute("role", "status");
        io.appendChild(m);
      }
      var bImp = button(t("rp.import"), "rp:import", rpImport, "btn-sm");
      if (rpBusy) bImp.disabled = true;
      io.appendChild(actions(
        all.length ? button(t("rp.export"), "rp:export", rpExport, "btn-sm") : null, bImp));
      c.appendChild(io);
    }
    c.appendChild(el("p", "hint", t("rp.never")));
    host.appendChild(c);
  }
  function rpDialog() {
    var p = parentWin();
    try { return p && p.orosDialog; } catch (e) { return null; }
  }
  function rpExport() {
    var R = textRepl(), D = rpDialog();
    if (!R) return;
    var text = R.exportText(), name = "orOS-text-replacements.json";
    var ok = function (r) { if (r && r.ok) { rpMsg = { cls: "msg-ok", text: t("rp.export.ok", { f: name }) }; render(); } };
    var fail = function () { rpMsg = { cls: "msg-err", text: t("rp.export.fail") }; render(); };
    if (D && typeof D.saveFile === "function") { D.saveFile({ text: text, filename: name, mime: "application/json" }).then(ok, fail); return; }
    try {
      var a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      ok({ ok: true });
    } catch (e) { fail(); }
  }
  // A file's text: Gboard's export is a zip with dictionary.txt in it.
  var RP_MAX = 2 * 1024 * 1024;
  function rpRead(file) {
    if (!file) return Promise.resolve(null);
    if (file.size > 20 * 1024 * 1024) return Promise.reject(new Error("big"));
    return file.slice(0, 4).arrayBuffer().then(function (ab) {
      var b = new Uint8Array(ab);
      if (!(b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4)) {
        if (file.size > RP_MAX) throw new Error("big");
        return file.text();
      }
      return (window.orosZipIn ? Promise.resolve() : loadScript("../designkit/zipin.js")).then(function () {
        return window.orosZipIn.list(file);
      }).then(function (entries) {
        var e = (entries || []).filter(function (x) { return /(^|\/)dictionary\.txt$/i.test(x.name); })[0];
        if (!e) throw new Error("none");
        return e.get(RP_MAX).then(function (blob) { return blob.text(); });
      });
    });
  }
  function rpImport() {
    var R = textRepl(), D = rpDialog();
    if (!R || rpBusy) return;
    var pick = D && typeof D.openFile === "function" ? D.openFile(".json,.txt,.plist,.zip,application/json,text/plain,application/zip,application/x-plist")
      : Promise.resolve(null);
    pick.then(function (file) {
      if (!file) return;
      rpBusy = true; rpMsg = null; render();
      return rpRead(file).then(function (text) {
        var r = R.importText(text || "");
        if (!r.format) rpMsg = { cls: "msg-err", text: t("rp.import.none") };
        else if (r.store) rpMsg = { cls: "msg-err", text: t("rp.err.store") };
        else {
          var parts = [t("rp.import.added", { n: r.added })];
          if (r.same) parts.push(t("rp.import.same", { n: r.same }));
          if (r.kept) parts.push(t("rp.import.kept", { n: r.kept }));
          if (r.full) parts.push(t("rp.import.full", { n: r.full }));
          if (r.bad) parts.push(t("rp.import.bad", { n: r.bad }));
          rpMsg = { cls: r.added ? "msg-ok" : "msg-dim", text: t("rp.import.from." + r.format) + " " + parts.join(" ") };
        }
      }, function () { rpMsg = { cls: "msg-err", text: t("rp.import.none") }; });
    }).then(function () { rpBusy = false; render(); }, function () { rpBusy = false; render(); });
  }

  // ---------- 8b. Section: Opening files ----------
  // Reads and writes the shell's fileopen.js (window.orosFileOpen);
  // the choices stay on this device.
  function fileOpen() {
    var p = parentWin();
    try { return (p && p.orosFileOpen && p.orosFileOpen.v >= 1) ? p.orosFileOpen : null; }
    catch (e) { return null; }
  }

  // Single apps (solo.js): "orOS Notes", "orOS Calendar" … installed on
  // their own. Install opens the app's page in a new tab, where the
  // browser offers its own install (a web page cannot install another).
  function soloApi() {
    var p = parentWin();
    try { return (p && p.orosSolo && p.orosSolo.v >= 1) ? p.orosSolo : null; }
    catch (e) { return null; }
  }
  function secSolo(host) {
    var S = soloApi();
    var c1 = card(t("so.apps"));
    if (!S) {
      c1.appendChild(el("p", "hint", t("so.none")));
      host.appendChild(c1);
      return;
    }
    c1.appendChild(el("p", "hint", t("so.intro")));
    S.ids().forEach(function (id) {
      var b = button(t("so.open"), "solo:" + id, function () {
        var u = S.installUrl ? S.installUrl(id, navigator.userAgent, location.origin, !!phone(), inBrowserTab()) : "/" + id + "/solo.html";
        // Android: an intent to Chrome, so the orOS app does not catch the
        // link; in the orOS app, the app itself opens Chrome.
        if (u.indexOf("intent:") === 0) { try { window.top.location.href = u; } catch (e) { location.href = u; } }
        else window.open(u, "_blank", "noopener");
      });
      b.title = t("so.open.title");
      var r = row(S.nameOf(id, LANG), b);
      // Android: the APK installs next to an installed orOS, which the
      // browser's own install cannot (orOS claims every page of the site)
      if (S.apkUrl && /Android/i.test(navigator.userAgent)) {
        var k = el("a", "btn", t("so.apk"));
        k.href = S.apkHref ? S.apkHref(id, navigator.userAgent, !inBrowserTab(), phone() ? "online.useoros.twa" : "") : S.apkUrl(id);
        k.title = t("so.apk.title");
        k.rel = "noopener";
        b.parentNode.insertBefore(k, b.nextSibling);
      }
      c1.appendChild(r);
    });
    host.appendChild(c1);
    // APPS-M4: updates for the APKs through Koulaxizis Apps, the app
    // manager (Chris 2026-11-19: the one place we point people to)
    if (S.managerHref) {
      var cu = card(t("so.upd"));
      cu.appendChild(el("p", "hint", t("so.upd.hint")));
      var page = el("a", "btn", t("so.upd.page"));
      page.href = S.managerPage;
      page.target = "_blank";
      page.rel = "noopener";
      if (/Android/i.test(navigator.userAgent)) {
        var mg = el("a", "btn", t("so.upd.get"));
        mg.href = S.managerHref(navigator.userAgent, !inBrowserTab(), phone() ? "online.useoros.twa" : "");
        mg.title = t("so.upd.get.title");
        mg.rel = "noopener";
        cu.appendChild(row(t("so.upd.mgr"), mg));
      }
      cu.appendChild(row(t("so.upd.more"), page));
      host.appendChild(cu);
    }
    var c2 = card(t("so.how"));
    ["desktop", "android", "iphone"].forEach(function (k) {
      c2.appendChild(el("p", "hint", t("so.how." + k)));
    });
    host.appendChild(c2);
  }

  // DEF-APPS D1: the choices first (synced, "All devices"), then which
  // app opens what, then the system's "Open with".
  function secFiles(host) {
    var F = fileOpen();
    if (!F) {
      var c0 = card(t("f.status"), "files");
      c0.appendChild(el("p", "hint", t("f.none")));
      host.appendChild(c0);
      return;
    }

    // OPEN-ALL: videos and sounds play in Files' Preview unless an app
    // is chosen here ("" = the Preview, the default).
    var vg = F.viewGroups ? F.viewGroups() : [];
    if (vg.length) {
      var cv = card(t("f.view"), "fopen");
      cv.appendChild(el("p", "hint", t("f.view.hint")));
      vg.forEach(function (g) {
        var opts = [{ value: "", label: t("f.view.preview") }].concat(g.apps.map(function (id) {
          return { value: id, label: appName(id) };
        }));
        var cur = F.choice(g.exts[0]);
        var key = "view:" + g.kind;
        cv.appendChild(row(t("f.kind." + g.kind), select(opts, cur === "view" || cur === "ask" ? "" : cur, key, function (v) {
          F.setChoices(g.exts, v);
          render();
        }), { forId: "f-" + key, hint: g.exts.join("  ") }));
      });
      host.appendChild(cv);
    }

    var gs = F.groups ? F.groups() : F.shared().map(function (ext) { return { exts: [ext], apps: F.appsFor(ext) }; });
    if (gs.length) {
      var c3 = card(t("f.choose"), "fopen");
      c3.appendChild(el("p", "hint", t("f.choose.hint")));
      gs.forEach(function (g) {
        var opts = [{ value: "", label: t("f.ask") }].concat(g.apps.map(function (id) {
          return { value: id, label: appName(id) };
        }));
        var cur = F.choice(g.exts[0]);
        var key = "file:" + g.exts[0].slice(1);
        c3.appendChild(row(g.exts.join("  "), select(opts, cur === "ask" ? "" : cur, key, function (v) {
          if (F.setChoices) F.setChoices(g.exts, v);
          else g.exts.forEach(function (x) { F.setChoice(x, v); });
          render();
        }), { forId: "f-" + key }));
      });
      if (F.resetAll && F.count && F.count() > 0) {
        c3.appendChild(actions(button(t("f.reset"), "f.reset", function () {
          F.resetAll();
          render();
        })));
      }
      host.appendChild(c3);
    }

    var c2 = card(t("f.apps"));
    F.handlers().forEach(function (h) {
      c2.appendChild(row(appName(h.app), null, { hint: h.exts.join("  ") }));
    });
    host.appendChild(c2);

    var c1 = card(t("f.status"), "files");
    c1.appendChild(el("p", "hint", !F.supported() ? t("f.unsupported") : F.installed() ? t("f.ready") : t("f.install")));
    host.appendChild(c1);

    var c4 = card(t("f.how"));
    c4.appendChild(el("p", "hint", t("f.how.hint")));
    ["win", "linux", "mac", "android"].forEach(function (k) {
      c4.appendChild(el("p", "hint", t("f.how." + k)));
    });
    host.appendChild(c4);
  }

  // ---------- 8c. Section: Connected services ----------
  // Everything goes through the shell's orosLinks (links/host.js): the
  // keys are typed here once, handed over and sealed there; this page
  // never stores them and never reads them back.
  function links() {
    var p = parentWin();
    try { return p && p.orosLinks && typeof p.orosLinks.list === "function" ? p.orosLinks : null; }
    catch (e) { return null; }
  }
  // page state (session only): the add form, per-account messages and
  // whether this device holds each account's keys
  var svc = { add: null, keysFor: null, keyForm: { ck: "", cs: "", key: "" }, msg: {}, has: {}, busy: {}, rename: null, off: null,
              wk: {}, wkFor: null, wkForm: "" };
  // the platform's own wording first ("v.err.auth.tol"), else the shop's
  function svcErr(code, p) {
    var k = "v.err." + (code === "keys" ? "keys" : code);
    if (p && p !== "woo") {
      var own = t(k + "." + p);
      if (own !== k + "." + p) return own;
      var gen = t(k + ".svc", { name: pName(p) });       // any other platform, by name
      if (gen !== k + ".svc") return gen;
    }
    var txt = t(k);
    return txt === k ? t("v.err.server") : txt;
  }
  function pName(p) {
    var Lk = links(), x = Lk ? Lk.platforms().filter(function (y) { return y.id === p; })[0] : null;
    return x ? x.name : p;
  }
  function badKeys(p) {
    var own = t("v.err.badkeys." + p);
    return own !== "v.err.badkeys." + p ? own : t("v.err.badkeys");
  }
  function pOf(id) { var Lk = links(), a = Lk && Lk.get(id); return a ? a.p : ""; }
  // WPDIR-1: From a folder (this device): Off / Every day / At each start
  var wallQuery = "";
  function secWpDir(c, d) {
    c.appendChild(el("h4", "sub", t("a.wpdir")));
    var modes = (d.modes || ["", "day", "start"]).map(function (m) { return { value: m, label: t("a.wpdir.mode." + (m || "off")) }; });
    c.appendChild(row(t("a.wpdir.when"), select(modes, d.mode, "wpdir:mode", function (v) { set("wpdir:mode", v); })));
    var dir = textInput("wpdir:dir", d.dir, d.def, function () {}, "text");
    var inp = dir.querySelector("input");
    inp.setAttribute("aria-label", t("a.wpdir.folder"));
    inp.addEventListener("change", function () { set("wpdir:dir", inp.value); });
    c.appendChild(labelled(t("a.wpdir.folder"), "wpdir:dir", dir));
    c.appendChild(actions(button(t("a.wpdir.next"), "wpdir:next", function () { set("wpdir:next", 1); })));
    var msg = d.busy ? "" : d.msg ? t("a.wpdir.msg." + d.msg).replace("{dir}", d.dir).replace("{name}", d.last || "") : "";
    if (msg) c.appendChild(el("p", "hint", msg));
    c.appendChild(el("p", "hint", t("a.wpdir.hint").replace("{dir}", d.dir)));
  }
  function textInput(key, value, ph, onInput, type) {
    var inp = el("input");
    inp.id = "f-" + key;
    inp.type = type || "text";
    inp.autocomplete = "off";
    inp.spellcheck = false;
    if (ph) inp.placeholder = ph;
    inp.value = value || "";
    inp.setAttribute("data-k", key);
    inp.addEventListener("input", function () { onInput(inp.value); });
    var w = el("div", "pass-row");
    w.appendChild(inp);
    return w;
  }
  function labelled(label, key, control) {
    var lab = el("label", "row-label", label);
    lab.htmlFor = "f-" + key;
    var box = el("div", "pass");
    box.appendChild(lab);
    box.appendChild(control);
    return box;
  }
  function refreshKeys(id) {
    var Lk = links();
    if (!Lk) return;
    Lk.hasKeys(id).then(function (h) {
      if (svc.has[id] === h) return;
      svc.has[id] = h;
      render();
    }, function () {});
    // RS-CTR: whether a shop has its contracts key here
    var a = Lk.get(id);
    if (a && a.p === "woo" && typeof Lk.hasRsKey === "function") {
      Lk.hasRsKey(id).then(function (h) {
        if (svc.wk[id] === h) return;
        svc.wk[id] = h;
        render();
      }, function () {});
    }
  }
  // RS-CTR: a WooCommerce shop's contracts key for Revenue Splitter
  // 1.14.2+ (CRM sends the list and reads and marks renewal requests with
  // it; the WooCommerce key stays Read)
  function writeKeyBox(Lk, a, c) {
    if (a.p !== "woo" || typeof Lk.setRsKey !== "function") return;
    var on = svc.wk[a.id] === true;
    c.appendChild(row(t("v.wk"), el("span", "hint", t(on ? "v.wk.on" : "v.wk.off")), { hint: t("v.wk.hint") }));
    if (svc.wkFor === a.id) {
      var f = el("form", "pass");
      f.setAttribute("autocomplete", "off");
      f.appendChild(labelled(t("v.wk.key"), "v-rsk", textInput("v-rsk", svc.wkForm, "rsc_…", function (v) { svc.wkForm = v; }, "password")));
      var ok = el("button", "btn primary", t("v.saveKeys"));
      ok.type = "submit";
      ok.setAttribute("data-k", "v.wk.ok");
      f.appendChild(actions(button(t("v.cancel"), "v.wk.cancel", function () { svc.wkFor = null; svc.wkForm = ""; render(); }), ok));
      f.addEventListener("submit", function (e) {
        e.preventDefault();
        Lk.setRsKey(a.id, svc.wkForm.trim()).then(function () {
          svc.wkFor = null;
          svc.wkForm = "";
          svc.wk[a.id] = true;
          svc.msg[a.id] = { cls: "msg-ok", text: t("v.wk.saved") };
          render();
        }, function (er) {
          svc.msg[a.id] = { cls: "msg-err", text: t(er && er.code === "keys" && er.extra && er.extra.length ? "v.wk.bad" : "v.wk.noFirst") };
          render();
        });
      });
      c.appendChild(f);
      return;
    }
    c.appendChild(actions(
      button(t(on ? "v.wk.change" : "v.wk.add"), "v.wk:" + a.id, function () { svc.wkFor = a.id; svc.wkForm = ""; render(); var x = $("f-v-rsk"); if (x) x.focus(); }),
      on ? confirmBtn(t("v.wk.remove"), t("v.wk.remove.confirm"), "v.wk.rm:" + a.id, function () {
        Lk.setRsKey(a.id, null).then(function () { svc.wk[a.id] = false; render(); }, function () {});
      }) : null
    ));
  }
  function runTest(id) {
    var Lk = links();
    if (!Lk) return;
    svc.busy[id] = true;
    svc.msg[id] = { cls: "msg-dim", text: t("v.checking") };
    render();
    var p = pOf(id);
    Lk.test(id).then(function (code) {
      if (!code && p === "tol") {
        // the probe is the credits balance: show it
        return Lk.call(id, [{ m: "GET", path: "/GetCreditsBalance" }]).then(function (res) {
          var n = res[0] && res[0].data && typeof res[0].data.creditsBalance === "number" ? res[0].data.creditsBalance : null;
          svc.busy[id] = false;
          svc.msg[id] = { cls: "msg-ok", text: t("v.ok.tol", { n: n === null ? "—" : n.toLocaleString(LANG === "el" ? "el-GR" : "en-GB") }) };
          render();
        }, function () { svc.busy[id] = false; svc.msg[id] = { cls: "msg-ok", text: t("v.ok.tol", { n: "—" }) }; render(); });
      }
      svc.busy[id] = false;
      svc.msg[id] = code ? { cls: "msg-err", text: svcErr(code, p) } : { cls: "msg-ok", text: p === "woo" ? t("v.ok") : t("v.ok.svc", { name: pName(p) }) };
      render();
    });
  }
  // STRUCT-4 (structure review, Chris 2026-11-22): one relay address for
  // all of orOS (shell window.orosRelay; empty = orOS's shared relay).
  // Mail, Feeds, orOS Gate and the other apps read it; they have no field
  // of their own any more.
  var relayNote = "";
  function relayApi() {
    var p = parentWin();
    try { return p && p.orosRelay && typeof p.orosRelay.set === "function" ? p.orosRelay : null; } catch (e) { return null; }
  }
  function secRelay(host) {
    var R = relayApi();
    if (!R) return;
    var c = card(t("rl.title"), "relay");
    var own = R.own();
    c.appendChild(el("p", "hint", own ? t("rl.now.own", { url: own }) : t("rl.now.shared")));
    var ru = el("input", "dav-input");
    ru.id = "f-rl-url";
    ru.type = "url";
    ru.autocomplete = "off";
    ru.spellcheck = false;
    ru.placeholder = R.SHARED;
    ru.value = own;
    c.appendChild(row(t("rl.field"), ru, { hint: t("rl.hint"), forId: "f-rl-url", stack: true }));
    if (relayNote) c.appendChild(el("div", "hint", t(relayNote)));
    var G = gateApi();
    var test = function (v) { return G && typeof G.testRelay === "function" ? G.testRelay(v) : Promise.resolve(R.norm(v) !== null); };
    c.appendChild(actions(
      button(t("rl.save"), "rl.save", function () {
        var v = ru.value.trim();
        if (R.norm(v) === null) { relayNote = "gt.relay.bad"; render(); return; }
        var go = function (ok) {
          if (!ok) { relayNote = "gt.relay.bad"; render(); return; }
          var on = G && G.state && G.state().on;
          relayNote = R.set(v) ? (R.own() ? (on ? "gt.relay.saved.on" : "rl.saved") : "rl.cleared") : "gt.fail";
          render();
        };
        if (!v || v.replace(/\/+$/, "") === R.SHARED) go(true); else test(v).then(go);
      }, "primary"),
      button(t("gt.relay.test"), "gt.relay.test", function () {
        test(ru.value.trim() || R.SHARED).then(function (ok) { relayNote = ok ? "gt.relay.ok" : "gt.relay.bad"; render(); });
      }),
      // ΑΥΤ-10: what runs on the relay, what follows yours, and how to run your own (Help › Privacy)
      button(t("rl.help"), "rl.help", function () { openHelpTopic("privacy"); })));
    host.appendChild(c);
  }
  // AIQ-1: how often the AI usage widget and the bar's AI card read the
  // services, the Groq model they watch and the Claude API's monthly
  // budget. The shell stores them (__orosAiqSet, oros-aiquota-data set,
  // slice "aiquota", synced; never a key), last writer wins by m. The
  // keys are accounts below.
  var AIU_KEY = "oros-aiquota-data", AIU_IVS = [0, 5, 15, 30, 60], AIU_MODEL = "openai/gpt-oss-120b";
  var aiu = { model: null, cap: null, msg: "", cc: null, ccBusy: false };
  // AIQ-1 wave 4: Claude Code's status line on this computer. Only the
  // launcher of installed orOS / Portable (localhost:47800) has
  // /__oros/ai-usage/claude/setup; it adds "orOS statusline" to Claude
  // Code's settings only where there is no status line yet.
  function aiuOnPc() {
    var L = window.location;
    return !!L && (L.hostname === "127.0.0.1" || L.hostname === "localhost") && L.port === "47800";
  }
  var AIU_CC = { ours: 1, other: 1, none: 1, added: 1, error: 1, old: 1, network: 1 };
  function aiuClaudeSetup(write) {
    if (typeof fetch !== "function") return;
    aiu.ccBusy = true;
    fetch("/__oros/ai-usage/claude/setup", { method: write ? "POST" : "GET", cache: "no-store", credentials: "same-origin", headers: { "X-Oros-AI": "1" } }).then(function (r) {
      if (r.status === 404) return { state: "old" };
      if (!r.ok) return { state: "error" };
      return r.json();
    }).then(function (j) {
      var st = j && typeof j.state === "string" && AIU_CC[j.state] ? j.state : "error";
      aiu.cc = st; aiu.ccBusy = false; render();
    }, function () { aiu.cc = "network"; aiu.ccBusy = false; render(); });
  }
  function aiuClaudeBlock(c) {
    c.appendChild(el("h4", "sub", t("aiu.cc.title")));
    if (!aiuOnPc()) { c.appendChild(el("p", "hint", t("aiu.cc.notPc"))); return; }
    if (aiu.cc === null) {
      if (!aiu.ccBusy) aiuClaudeSetup(false);
      c.appendChild(el("p", "msg msg-dim", t("aiu.cc.checking")));
      return;
    }
    var st = aiu.cc;
    var ok = st === "ours" || st === "added";
    c.appendChild(el("p", "msg " + (ok ? "msg-ok" : st === "none" || st === "other" ? "msg-dim" : "msg-err"), t("aiu.cc." + st)));
    if (st === "none" || st === "error" || st === "network") {
      var b = button(t(st === "none" ? "aiu.cc.add" : "aiu.cc.retry"), "aiu-cc", function () {
        if (aiu.ccBusy) return;
        aiuClaudeSetup(st === "none");
      }, st === "none" ? "primary" : "");
      if (aiu.ccBusy) b.disabled = true;
      c.appendChild(actions(b));
    }
  }
  function aiuRead() {
    var d = null;
    try { d = JSON.parse(localStorage.getItem(AIU_KEY) || "null"); } catch (e) {}
    if (!d || typeof d !== "object") d = { v: 1, src: {}, set: {} };
    if (!d.src || typeof d.src !== "object") d.src = {};
    if (!d.set || typeof d.set !== "object") d.set = {};
    return d;
  }
  function aiuSet(fields) {
    var p = parentWin();
    try { return !!(p && typeof p.__orosAiqSet === "function" && p.__orosAiqSet(fields)); } catch (e) { return false; }
  }
  function aiuCapNow(set) {
    if (typeof set.cap === "number" && isFinite(set.cap) && set.cap >= 0) return set.cap;
    try { var ap = JSON.parse(localStorage.getItem("oros-assistant-prefs") || "null"); if (ap && typeof ap.cap === "number" && ap.cap > 0) return ap.cap; } catch (e) {}
    return 0;
  }
  function secAiUse(host) {
    var set = aiuRead().set;
    var iv = AIU_IVS.indexOf(set.iv) !== -1 ? set.iv : 15;
    var c = card(t("aiu.title"), "aiquota");
    c.appendChild(el("p", "hint", t("aiu.intro")));
    c.appendChild(row(t("aiu.iv"), select(AIU_IVS.map(function (m) { return { value: m, label: m ? t("aiu.iv.min", { n: m }) : t("aiu.iv.manual") }; }), iv, "aiu-iv", function (v) {
      aiuSet({ iv: parseInt(v, 10) });
      render();
    }), { forId: "f-aiu-iv", hint: t("aiu.iv.hint") }));
    if (aiu.model === null) aiu.model = typeof set.model === "string" ? set.model : AIU_MODEL;
    if (aiu.cap === null) { var cp = aiuCapNow(set); aiu.cap = cp ? String(cp) : ""; }
    var mi = textInput("aiu-model", aiu.model, AIU_MODEL, function (v) { aiu.model = v; });
    c.appendChild(labelled(t("aiu.model"), "aiu-model", mi));
    c.appendChild(el("div", "hint", t("aiu.model.hint")));
    var ci = textInput("aiu-cap", aiu.cap, "0", function (v) { aiu.cap = v; });
    var cin = ci.querySelector("input");
    if (cin) cin.inputMode = "decimal";
    c.appendChild(labelled(t("aiu.cap"), "aiu-cap", ci));
    c.appendChild(el("div", "hint", t("aiu.cap.hint")));
    if (aiu.msg) c.appendChild(el("p", "msg " + (aiu.msg === "aiu.saved" ? "msg-ok" : "msg-err"), t(aiu.msg)));
    c.appendChild(actions(button(t("aiu.save"), "aiu-save", function () {
      var m = String(aiu.model || "").trim() || AIU_MODEL;
      var cap = String(aiu.cap || "").trim().replace(",", ".");
      var cv = cap === "" ? 0 : Number(cap);
      if (!/^[A-Za-z0-9._\/:-]{1,80}$/.test(m)) { aiu.msg = "aiu.err.model"; render(); return; }
      if (!isFinite(cv) || cv < 0 || cv > 1e7) { aiu.msg = "aiu.err.cap"; render(); return; }
      aiu.msg = aiuSet({ model: m, cap: Math.round(cv * 100) / 100 }) ? "aiu.saved" : "aiu.err.save";
      aiu.model = m; aiu.cap = cv ? String(Math.round(cv * 100) / 100) : "";
      render();
    }, "primary")));
    aiuClaudeBlock(c);
    host.appendChild(c);
  }
  // NOAI-1: «No AI», kept by the shell (window.orosNoAI, synced "noai" slice).
  function secNoAi(host) {
    var p = parentWin(), N = null;
    try { N = p && p.orosNoAI; } catch (e) { N = null; }
    if (!N || typeof N.on !== "function") return;
    var on = false;
    try { on = !!N.on(); } catch (e) {}
    var c = card(t("na.title"), "noai");
    c.appendChild(row(t("na.switch"), switchBtn(on, "noai", function (v) {
      try { N.set(v); } catch (e) {}
      render();
    }, t("na.switch")), { hint: t("na.hint") }));
    if (on) c.appendChild(el("p", "msg msg-dim", t("na.on")));
    host.appendChild(c);
  }
  function secServices(host) {
    secPhoneHealth(host);
    secNoAi(host);
    secAiCard(host);
    secRelay(host);
    secAiUse(host);
    var Lk = links();
    if (!Lk) { host.appendChild(el("p", "hint card-note", t("v.unsupported"))); return; }
    var c0 = card(null);
    c0.appendChild(el("p", "hint", t("v.intro")));
    var accts = Lk.list();
    if (!accts.length && !svc.add) c0.appendChild(el("p", "msg msg-dim", t("v.none")));
    if (!svc.add) {
      c0.appendChild(actions(button(t("v.add"), "v.add", function () {
        svc.add = { p: null, q: "", name: "", site: "", ck: "", cs: "", key: "", env: "test", vat: "", db: "", err: "" };
        render();
        var f = $("f-v-q");
        if (f) f.focus();
      }, "primary")));
    }
    host.appendChild(c0);
    if (svc.add) host.appendChild(addCard(Lk));
    var plats = {};
    Lk.platforms().forEach(function (p) { plats[p.id] = p; });
    accts.forEach(function (a) {
      if (!(a.id in svc.has)) { svc.has[a.id] = null; refreshKeys(a.id); }
      host.appendChild(acctCard(Lk, a, plats[a.p]));
    });
  }
  // The service picker: tiles grouped by what they are for, a coloured
  // monogram each (no third-party logos), a search box and how many
  // accounts of that service this orOS already has.
  var SVC_GROUPS = [
    { id: "shop", ps: ["woo", "shopify", "printful", "tol", "ininja", "stripe", "paypal", "ebank"] },
    { id: "mail", ps: ["mlite", "mchimp", "brevo", "buffer"] },
    { id: "crm", ps: ["hubspot", "pdrive", "odoo"] },
    { id: "work", ps: ["todoist", "trello", "github", "notion", "raindrop", "toggl", "clockify", "harvest", "kimai"] },
    { id: "ai", ps: ["cfai", "antadm"] }                  // AIQ-1: AI usage
  ];
  // monogram per service; its brand colour is in settings.css (.svc-mark.m-<id>)
  var SVC_MARK = {
    woo: "Wo", shopify: "Sh", tol: "t", ininja: "IN", stripe: "S", mlite: "ML", mchimp: "M", brevo: "B",
    hubspot: "H", pdrive: "P", odoo: "O", todoist: "Td", trello: "Tr", github: "GH", printful: "PF", buffer: "Bu", notion: "N", raindrop: "R", ebank: "EB", paypal: "PP",
    toggl: "Tg", clockify: "Cl", harvest: "Hv", kimai: "K", cfai: "CF", antadm: "A"
  };
  // platforms with a second secret (Trello's token, PayPal's Secret,
  // Harvest's account id)
  function twoKeys(p) { return p === "trello" || p === "paypal" || p === "harvest"; }
  // a platform's own name for a key field ("Client ID"), else the plain one
  function keyLabel(p, k) { var s = t("v." + k + "." + p); return s === "v." + k + "." + p ? t("v." + k) : s; }
  function svcMark(p, name) {
    var m = SVC_MARK[p];
    var b = el("span", "svc-mark " + (m ? "m-" + p : "plain"), m || String(name || p).charAt(0).toUpperCase());
    b.setAttribute("aria-hidden", "true");
    return b;
  }
  function svcApps(plat) { return (plat.apps || []).map(appName).join(", "); }
  function svcFind(q, plat) {
    q = String(q || "").trim().toLowerCase();
    if (!q) return true;
    var lab = t("v.plat." + plat.id);
    return (plat.name + " " + svcApps(plat) + " " + (lab === "v.plat." + plat.id ? "" : lab) + " " + plat.id).toLowerCase().indexOf(q) >= 0;
  }
  function pickerCard(Lk) {
    var f = svc.add;
    var c = card(t("v.pick"));
    // a platform whose keys an app asks for itself (Enable Banking: Budget › Banks) is not added here
    var plats = Lk.platforms().filter(function (p) { return !p.ownUi; }), byId = {}, count = {};
    plats.forEach(function (p) { byId[p.id] = p; });
    Lk.list().forEach(function (a) { count[a.p] = (count[a.p] || 0) + 1; });
    var srch = el("input", "svc-search");
    srch.id = "f-v-q";
    srch.type = "text";
    srch.autocomplete = "off";
    srch.spellcheck = false;
    srch.placeholder = t("v.pick.search");
    srch.setAttribute("aria-label", t("v.pick.search"));
    srch.setAttribute("data-k", "v-q");
    srch.value = f.q || "";
    c.appendChild(srch);
    var none = el("p", "msg msg-dim svc-none");
    var groups = [], seen = {};
    SVC_GROUPS.forEach(function (g) {
      var ps = g.ps.filter(function (id) { return byId[id]; });
      ps.forEach(function (id) { seen[id] = 1; });
      if (ps.length) groups.push({ id: g.id, ps: ps });
    });
    var rest = plats.filter(function (p) { return !seen[p.id]; }).map(function (p) { return p.id; });
    if (rest.length) groups.push({ id: "other", ps: rest });
    var blocks = [];
    groups.forEach(function (g) {
      var sec = el("div", "svc-group");
      sec.appendChild(el("h4", "svc-group-title", t("v.grp." + g.id)));
      var grid = el("div", "svc-grid");
      var tiles = g.ps.map(function (id) {
        var plat = byId[id];
        var b = el("button", "svc-tile");
        b.type = "button";
        b.setAttribute("data-k", "v.pick:" + id);
        b.appendChild(svcMark(id, plat.name));
        var txt = el("span", "svc-txt");
        txt.appendChild(el("span", "svc-name", plat.name));
        txt.appendChild(el("span", "svc-apps", svcApps(plat)));
        b.appendChild(txt);
        var n = count[id] || 0;
        if (n) b.appendChild(el("span", "svc-on", n > 1 ? t("v.pick.on.n", { n: n }) : t("v.pick.on")));
        b.setAttribute("aria-label", plat.name + ", " + t("v.pick.for", { apps: svcApps(plat) }) + (n ? ", " + (n > 1 ? t("v.pick.on.n", { n: n }) : t("v.pick.on")) : ""));
        b.addEventListener("click", function () {
          f.p = id;
          f.err = "";
          render();
          var nm = $("f-v-name");
          if (nm) nm.focus();
        });
        grid.appendChild(b);
        return { b: b, plat: plat };
      });
      sec.appendChild(grid);
      c.appendChild(sec);
      blocks.push({ sec: sec, tiles: tiles });
    });
    c.appendChild(none);
    // filter in place: no re-render, so typing never loses its place
    function filter() {
      var any = false;
      blocks.forEach(function (bk) {
        var vis = 0;
        bk.tiles.forEach(function (x) { var ok = svcFind(f.q, x.plat); x.b.hidden = !ok; if (ok) vis++; });
        bk.sec.hidden = !vis;
        if (vis) any = true;
      });
      none.hidden = any;
      none.textContent = any ? "" : t("v.pick.none", { q: String(f.q || "").trim() });
    }
    srch.addEventListener("input", function () { f.q = srch.value; filter(); });
    filter();
    c.appendChild(actions(button(t("v.cancel"), "v.cancel", function () { svc.add = null; render(); })));
    return c;
  }
  function addCard(Lk) {
    var f = svc.add;
    if (!f.p) return pickerCard(Lk);
    var c = card(t("v.add"));
    var form = el("form", "pass");
    form.setAttribute("autocomplete", "off");
    form.noValidate = true;                       // "shop.example.gr" is fine: core normalises it
    var chosen = Lk.platforms().filter(function (x) { return x.id === f.p; })[0] || { id: f.p, name: f.p, apps: [] };
    var head = el("div", "svc-chosen");
    head.appendChild(svcMark(chosen.id, chosen.name));
    var ht = el("span", "svc-txt");
    ht.appendChild(el("span", "svc-name", chosen.name));
    ht.appendChild(el("span", "svc-apps", t("v.pick.for", { apps: svcApps(chosen) })));
    head.appendChild(ht);
    head.appendChild(button(t("v.pick.change"), "v.pick.change", function () { f.p = null; f.err = ""; render(); var q = $("f-v-q"); if (q) q.focus(); }));
    form.appendChild(head);
    var pHint = t("v.plat." + f.p + ".hint");
    if (pHint !== "v.plat." + f.p + ".hint") form.appendChild(el("div", "hint", pHint));
    var pName = (Lk.platforms().filter(function (x) { return x.id === f.p; })[0] || {}).name;
    form.appendChild(labelled(t("v.name"), "v-name", textInput("v-name", f.name, f.p === "woo" ? t("v.name.ph") : pName, function (v) { f.name = v; })));
    var platInfo = Lk.platforms().filter(function (x) { return x.id === f.p; })[0] || {};
    var isSite = !!platInfo.site, hasDb = !!platInfo.db;
    if (f.p !== "woo") {
      if (isSite) form.appendChild(labelled(siteLabel(f.p), "v-site", textInput("v-site", f.site, t("v.site.ph." + f.p) === "v.site.ph." + f.p ? t("v.site.ph") : t("v.site.ph." + f.p), function (v) { f.site = v; }, "url")));
      if (hasDb) form.appendChild(labelled(keyLabel(f.p, "db"), "v-db", textInput("v-db", f.db || "", keyLabel(f.p, "db.ph"), function (v) { f.db = v; })));
      if (f.p === "tol") {
        form.appendChild(labelled(t("v.env"), "v-env", select([{ value: "test", label: t("v.env.test") }, { value: "live", label: t("v.env.live") }], f.env, "v-env", function (v) { f.env = v; })));
        var vin = textInput("v-vat", f.vat, t("v.vat.ph"), function (v) { f.vat = v; });
        vin.inputMode = "numeric";
        form.appendChild(labelled(t("v.vat"), "v-vat", vin));
      }
      form.appendChild(el("div", "hint", t("v.keys.hint." + f.p)));
      form.appendChild(labelled(keyLabel(f.p, "key"), "v-key", textInput("v-key", f.key, "", function (v) { f.key = v; }, "password")));
      if (twoKeys(f.p)) form.appendChild(labelled(keyLabel(f.p, "token"), "v-token", textInput("v-token", f.token || "", "", function (v) { f.token = v; }, "password")));
    } else {
      form.appendChild(labelled(t("v.site"), "v-site", textInput("v-site", f.site, t("v.site.ph"), function (v) { f.site = v; }, "url")));
      form.appendChild(el("div", "hint", t("v.keys.hint")));
      form.appendChild(labelled(t("v.ck"), "v-ck", textInput("v-ck", f.ck, "ck_…", function (v) { f.ck = v; }, "password")));
      form.appendChild(labelled(t("v.cs"), "v-cs", textInput("v-cs", f.cs, "cs_…", function (v) { f.cs = v; }, "password")));
    }
    if (f.err) form.appendChild(el("p", "msg msg-err", f.err));
    var go = el("button", "btn primary", f.busy ? t("v.checking") : t("v.save"));
    go.type = "submit";
    go.disabled = !!f.busy;
    go.setAttribute("data-k", "v.save");
    form.appendChild(actions(button(t("v.cancel"), "v.cancel", function () { svc.add = null; render(); }), go));
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (f.busy) return;
      f.busy = true;
      f.err = "";
      render();
      var o = f.p === "tol" ? { p: "tol", name: f.name, env: f.env, vat: f.vat, keys: { key: f.key } }
            : f.p !== "woo" ? { p: f.p, name: f.name, site: isSite ? f.site : undefined, db: hasDb ? f.db || "" : undefined, keys: twoKeys(f.p) ? { key: f.key, token: f.token || "" } : { key: f.key } }
            : { p: f.p, name: f.name, site: f.site, keys: { ck: f.ck, cs: f.cs } };
      Lk.add(o).then(function (id) {
        svc.add = null;
        svc.has[id] = true;
        render();
        runTest(id);
      }, function (er) {
        f.busy = false;
        var code = er && er.code;
        f.err = code === "site" ? t("v.err.site") : code === "vat" ? t("v.err.vat") : code === "db" ? keyLabel(f.p, "err.db")
              : code === "keys" ? badKeys(f.p) : svcErr(code || "save", f.p);
        render();
      });
    });
    c.appendChild(form);
    return c;
  }
  function siteLabel(p) { var k = "v.site." + p; return t(k) === k ? t("v.site") : t(k); }
  function acctCard(Lk, a, plat) {
    var c = card(a.name);
    var info = el("dl", "keys info");
    info.appendChild(el("dt", null, t("v.platform")));
    info.appendChild(el("dd", null, a.platform));
    if (a.site) {
      info.appendChild(el("dt", null, siteLabel(a.p)));
      info.appendChild(el("dd", null, a.site.replace(/^https:\/\//, "")));
    }
    if (a.env) {
      info.appendChild(el("dt", null, t("v.env")));
      info.appendChild(el("dd", null, t("v.env." + a.env)));
    }
    if (a.vat) {
      info.appendChild(el("dt", null, t("v.vat")));
      info.appendChild(el("dd", null, a.vat));
    }
    if (a.db) {
      info.appendChild(el("dt", null, keyLabel(a.p, "db")));
      info.appendChild(el("dd", null, a.db));
    }
    var m = Lk.mode(a.id);
    info.appendChild(el("dt", null, t("v.via")));
    info.appendChild(el("dd", null, t(m ? "v.via." + m : "v.via.none")));
    if (plat && plat.apps.length) {
      info.appendChild(el("dt", null, t("v.used")));
      info.appendChild(el("dd", null, plat.apps.map(appName).join(", ")));
    }
    c.appendChild(info);
    var has = svc.has[a.id];
    // KS-ON: say where the keys come from (sync) or what brings them
    if (has === false) c.appendChild(el("p", "msg msg-dim", t("v.keysMissing") + ". " + t(a.ks === 1 ? "v.keysMissing.ks" : "v.keysMissing.off")));
    if (svc.msg[a.id]) c.appendChild(el("p", "msg " + svc.msg[a.id].cls, svc.msg[a.id].text));

    if (svc.rename === a.id) {
      var rf = el("form", "pass");
      var val = { v: a.name };
      rf.appendChild(labelled(t("v.name"), "v-rn", textInput("v-rn", a.name, "", function (v) { val.v = v; })));
      var ok = el("button", "btn primary", t("v.rename"));
      ok.type = "submit";
      ok.setAttribute("data-k", "v.rn.ok");
      rf.appendChild(actions(button(t("v.cancel"), "v.rn.cancel", function () { svc.rename = null; render(); }), ok));
      rf.addEventListener("submit", function (e) { e.preventDefault(); Lk.edit(a.id, { name: val.v }); svc.rename = null; render(); });
      c.appendChild(rf);
    }
    if (svc.keysFor === a.id) {
      var kf = el("form", "pass");
      kf.setAttribute("autocomplete", "off");
      if (a.p !== "woo") {
        kf.appendChild(el("div", "hint", t("v.keys.hint." + a.p)));
        kf.appendChild(labelled(keyLabel(a.p, "key"), "v-kck", textInput("v-kck", svc.keyForm.key, "", function (v) { svc.keyForm.key = v; }, "password")));
        if (twoKeys(a.p)) kf.appendChild(labelled(keyLabel(a.p, "token"), "v-ktok", textInput("v-ktok", svc.keyForm.token || "", "", function (v) { svc.keyForm.token = v; }, "password")));
      } else {
        kf.appendChild(el("div", "hint", t("v.keys.hint")));
        kf.appendChild(labelled(t("v.ck"), "v-kck", textInput("v-kck", svc.keyForm.ck, "ck_…", function (v) { svc.keyForm.ck = v; }, "password")));
        kf.appendChild(labelled(t("v.cs"), "v-kcs", textInput("v-kcs", svc.keyForm.cs, "cs_…", function (v) { svc.keyForm.cs = v; }, "password")));
      }
      var sk = el("button", "btn primary", t("v.saveKeys"));
      sk.type = "submit";
      sk.setAttribute("data-k", "v.k.ok");
      kf.appendChild(actions(button(t("v.cancel"), "v.k.cancel", function () { svc.keysFor = null; svc.keyForm = { ck: "", cs: "", key: "", token: "" }; render(); }), sk));
      kf.addEventListener("submit", function (e) {
        e.preventDefault();
        Lk.setKeys(a.id, twoKeys(a.p) ? { key: svc.keyForm.key, token: svc.keyForm.token || "" } : a.p !== "woo" ? { key: svc.keyForm.key } : { ck: svc.keyForm.ck, cs: svc.keyForm.cs }).then(function () {
          svc.keysFor = null;
          svc.keyForm = { ck: "", cs: "", key: "", token: "" };
          svc.has[a.id] = true;
          runTest(a.id);
        }, function (er) {
          svc.msg[a.id] = { cls: "msg-err", text: er && er.code === "keys" ? badKeys(a.p) : svcErr(er && er.code, a.p) };
          render();
        });
      });
      c.appendChild(kf);
    }

    writeKeyBox(Lk, a, c);

    // AIQ-1: an Admin key stays on this device and is used only from the PC
    if (plat && plat.noSync) c.appendChild(row(t("v.ks"), null, { hint: t(plat.pc ? "v.ks.pcOnly" : "v.ks.never") }));
    else {
      var can = Lk.canKeySync();
      var ksRow = row(t("v.ks"), switchBtn(a.ks === 1, "v.ks:" + a.id, function (on) {
        if (on && !can) { svc.msg[a.id] = { cls: "msg-dim", text: t("v.ks.needSync") }; render(); return; }
        Lk.setKeySync(a.id, on);
        render();
      }, t("v.ks")), { hint: t("v.ks.hint") });
      c.appendChild(ksRow);
    }

    var acts = actions(
      has !== false ? button(svc.busy[a.id] ? t("v.checking") : t("v.test"), "v.test:" + a.id, function () { if (!svc.busy[a.id]) runTest(a.id); }) : null,
      plat && plat.ownUi ? null : button(t("v.newKeys"), "v.keys:" + a.id, function () { svc.keysFor = a.id; svc.keyForm = { ck: "", cs: "", key: "", token: "" }; render(); var f = $("f-v-kck"); if (f) f.focus(); }, has === false ? "primary" : ""),
      button(t("v.rename"), "v.rn:" + a.id, function () { svc.rename = a.id; render(); var f = $("f-v-rn"); if (f) f.focus(); })
    );
    c.appendChild(acts);
    if (plat) plat.apps.forEach(function (id) {
      c.appendChild(linkRow(t("v.open", { app: appName(id) }), "v.open:" + id, function () {
        // Stock opens straight on its shop panel
        var p = parentWin();
        try { if (id === "stock" && p && typeof p.__orosOpenAt === "function") { p.__orosOpenAt("stock", { view: "shop" }); return; } } catch (e) {}
        act("openApp", id);
      }));
    });
    c.appendChild(el("p", "hint", t("v.remove.hint")));
    c.appendChild(actions(confirmBtn(t("v.remove"), t("v.remove.confirm"), "v.rm:" + a.id, function () {
      Lk.remove(a.id).then(function () { delete svc.has[a.id]; delete svc.msg[a.id]; render(); });
    }, "danger")));
    return c;
  }

  // ---------- 9. Section: System ----------
  function linkRow(label, key, onClick) {
    var b = el("button", "link-row");
    b.type = "button";
    b.setAttribute("data-k", key);
    b.appendChild(el("span", null, label));
    var ch = el("span", "chev");
    ch.innerHTML = ICON.chevron;                        // static icon
    b.appendChild(ch);
    b.addEventListener("click", onClick);
    return b;
  }

  // ---------- System › Continue on your other devices (CONT-1, RS-1) ----------
  // continue.js: the name of this device (synced, shown elsewhere; empty =
  // its kind in the viewer's language), the two switches (this device
  // only) and the devices seen, with Forget. Text through textContent.
  function contKind(k) {
    var key = "ct.kind." + (k || "other"), v = t(key);
    return v === key ? t("ct.kind.other") : v;
  }
  function secContinue(host, ct) {
    var c = card(t("ct.title"), "continue");
    c.appendChild(el("p", "hint", t("ct.hint")));
    if (ct.strict) c.appendChild(el("p", "hint warn", t("ct.strict")));
    c.appendChild(row(t("ct.on"), switchBtn(!!ct.on, "cont:on", function (v) { set("cont:on", v); }, t("ct.on"))));
    c.appendChild(row(t("ct.reopen"), switchBtn(!!ct.reopen, "cont:reopen", function (v) { set("cont:reopen", v); }, t("ct.reopen")),
      { hint: t("ct.reopen.hint") }));
    var box = el("div", "dav-field");
    var inp = el("input");
    inp.id = "f-ct-name";
    inp.type = "text";
    inp.autocomplete = "off";
    inp.maxLength = ct.max || 40;
    inp.value = ct.name || "";
    inp.placeholder = contKind(ct.kind);
    inp.setAttribute("aria-label", t("ct.name"));
    inp.setAttribute("aria-describedby", "f-ct-name-hint");
    inp.setAttribute("data-k", "cont:name");
    inp.addEventListener("change", function () { set("cont:name", inp.value); });
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") inp.blur(); });
    box.appendChild(inp);
    var nr = row(t("ct.name"), box, { forId: "f-ct-name", stack: true });
    var h = el("div", "hint", t("ct.name.hint", { kind: contKind(ct.kind) }));
    h.id = "f-ct-name-hint";
    nr.appendChild(h);
    c.appendChild(nr);
    var devs = (ct.devices || []).filter(function (d) { return !d.self; });
    if (devs.length) {
      c.appendChild(el("h4", "sub", t("ct.devs")));
      devs.forEach(function (d) {
        var when = "";
        try { when = new Date(d.at).toLocaleDateString(LANG === "el" ? "el-GR" : LANG, { day: "numeric", month: "short" }); } catch (e) {}
        c.appendChild(row(d.name || contKind(d.kind), button(t("ct.forget"), "cont:forget", function () { set("cont:forget", d.id); }),
          { hint: t("ct.seen", { date: when }) }));
      });
    }
    host.appendChild(c);
  }

  // ---------- Section: Device (was the Device Info app) ----------
  // ../device/core.js + view.js + view.css and the "device" language
  // pack load on the first open only (Settings size budget);
  // SettingsDevice keeps one live node that each repaint re-attaches.
  var devLoad = null;
  function loadDevice() {
    if (window.SettingsDevice) return Promise.resolve();
    if (devLoad) return devLoad;
    var css = document.createElement("link");
    css.rel = "stylesheet";
    var v = window.orosI18n && window.orosI18n.ver;
    css.href = "../device/view.css" + (v ? "?v=" + encodeURIComponent(v) : "");
    document.head.appendChild(css);
    devLoad = loadScript("../device/core.js").then(function () {
      return new Promise(function (resolve) {
        if (window.orosI18n && typeof window.orosI18n.ensure === "function") window.orosI18n.ensure(LANG, "device", resolve);
        else resolve();
      });
    }).then(function () { return loadScript("../device/view.js"); });
    devLoad.catch(function () { devLoad = null; });
    return devLoad;
  }
  function secDevice(host) {
    var lc = card(null);                                // ST-1: Screen time is its own section
    lc.appendChild(linkRow(t("st.link"), "dv.screentime", function () { go("screentime", true); }));
    host.appendChild(lc);
    if (window.SettingsDevice) { window.SettingsDevice.mount(host); return; }
    var wait = el("p", "hint", t("dv.loading"));
    host.appendChild(wait);
    loadDevice().then(function () {
      // Drawn inside System too (both()): "current" is then "system", so
      // only a host that left the page stops it (SY-Z: the storage notice
      // opens settings/device; it stayed on "Reading this device…").
      if (!host.isConnected) return;
      if (wait.parentNode) wait.parentNode.removeChild(wait);
      window.SettingsDevice.mount(host);
      if (lit && lit.row[1] === "device" && Date.now() < lit.until) lightUp(true);
    }, function () { wait.textContent = t("dv.loadFail"); });
  }

  // ---------- Section: Screen time (ST-1) ----------
  // settings/screentime.js + screentime.css load on the first open only
  // (Settings size budget), like Device and Fonts; the section is drawn
  // there with this page's helpers.
  var stLoad = null;
  function loadScreenTime() {
    if (window.SettingsScreenTime) return Promise.resolve();
    if (stLoad) return stLoad;
    var css = document.createElement("link");
    css.rel = "stylesheet";
    var v = window.orosI18n && window.orosI18n.ver;
    css.href = "screentime.css" + (v ? "?v=" + encodeURIComponent(v) : "");
    document.head.appendChild(css);
    stLoad = loadScript("screentime.js");
    stLoad.catch(function () { stLoad = null; });
    return stLoad;
  }
  function stCtx() {
    return { C: C, LANG: LANG, t: t, el: el, card: card, row: row, switchBtn: switchBtn, actions: actions,
             confirmBtn: confirmBtn, set: set, render: render, select: select, button: button };
  }
  function secScreenTime(host, s) {
    if (window.SettingsScreenTime) { window.SettingsScreenTime.draw(host, s, stCtx()); return; }
    var wait = el("p", "hint", t("st.loading"));
    host.appendChild(wait);
    loadScreenTime().then(function () {
      if (current !== "screentime" || !host.isConnected) return;
      render();
      if (lit && lit.row[1] === "screentime" && Date.now() < lit.until) lightUp(true);
    }, function () { wait.textContent = t("dv.loadFail"); });
  }

  // ---------- System › Tools (TOOLS-1, ΑΥΤ-1) ----------
  // settings/tools.js loads on the first open only (Settings size
  // budget) and draws the part from ../tools.json with these helpers.
  var tlLoad = null;
  function loadTools() {
    if (window.SettingsTools) return Promise.resolve();
    if (tlLoad) return tlLoad;
    tlLoad = loadScript("tools.js");
    tlLoad.catch(function () { tlLoad = null; });
    return tlLoad;
  }
  function tlCtx() {
    return { C: C, LANG: LANG, t: t, el: el, card: card, row: row, actions: actions, button: button,
             linkRow: linkRow, render: render, loadScript: loadScript, openHelpTopic: openHelpTopic, act: act };
  }
  function secTools(host) {
    if (window.SettingsTools) { window.SettingsTools.draw(host, tlCtx()); return; }
    var wait = el("p", "hint", t("tl.loading"));
    host.appendChild(wait);
    loadTools().then(function () {
      if (!host.isConnected) return;
      render();
      if (lit && lit.row[1] === "system" && lit.row[0] === "tools" && Date.now() < lit.until) lightUp(true);
    }, function () { wait.textContent = t("dv.loadFail"); });
  }

  // ---------- Section: Fonts (FM-1) ----------
  // designkit/text.js + fonts.js, Files' core (for the Trash) and
  // settings/fonts.js + fonts.css load on the first open only (Settings
  // size budget); SettingsFonts keeps one live node that each repaint
  // re-attaches.
  var fmLoad = null;
  function loadFonts() {
    if (window.SettingsFonts) return Promise.resolve();
    if (fmLoad) return fmLoad;
    var css = document.createElement("link");
    css.rel = "stylesheet";
    var v = window.orosI18n && window.orosI18n.ver;
    css.href = "fonts.css" + (v ? "?v=" + encodeURIComponent(v) : "");
    document.head.appendChild(css);
    fmLoad = loadScript("../designkit/text.js")
      .then(function () { return loadScript("../designkit/fonts.js"); })
      .then(function () { return window.OrosFilesCore ? null : loadScript("../files/files-core.js"); })
      .then(function () { return loadScript("fonts.js"); });
    fmLoad.catch(function () { fmLoad = null; });
    return fmLoad;
  }
  // FM-5: the font of orOS through the shell (older shells: none)
  function fontsCtx() {
    var s = snap(), ok = !!(s && s.a11y && "font" in s.a11y);
    return { t: t, ui: ok ? {
      get: function () { var x = snap(); return x && x.a11y ? x.a11y.font : null; },
      set: function (v) { set("uiFont", v); }
    } : null };
  }
  function secFonts(host) {
    if (window.SettingsFonts) { window.SettingsFonts.mount(host, fontsCtx()); return; }
    var wait = el("p", "hint", t("fm.loading"));
    host.appendChild(wait);
    loadFonts().then(function () {
      if (current !== "fonts" || !host.isConnected) return;
      if (wait.parentNode) wait.parentNode.removeChild(wait);
      window.SettingsFonts.mount(host, fontsCtx());
      if (lit && lit.row[1] === "fonts" && Date.now() < lit.until) lightUp(true);
    }, function () { wait.textContent = t("fm.loadFail"); });
  }

  // DEVINFO-1: About this device, with Copy details (nothing personal).
  var abStore = null;        // { used, quota } once the browser answered
  function aboutInfo(s) {
    var p = parentWin(), plat = "", standalone = false;
    try { plat = p.document.documentElement.getAttribute("data-oros-sys-platform") || ""; } catch (e) {}
    try { standalone = (p || window).matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; } catch (e) {}
    var sc = window.screen || {};
    return { version: s.version, form: C.formOf(plat, standalone), ua: navigator.userAgent,
             sw: sc.width, sh: sc.height, dpr: (p || window).devicePixelRatio || 1,
             used: abStore ? abStore.used : 0, quota: abStore ? abStore.quota : 0 };
  }
  function secAbout(host, s) {
    var c = card(t("ab.title"));
    c.id = "ab-card";
    c.appendChild(el("p", "hint", t("ab.hint")));
    C.aboutRows(LANG, aboutInfo(s)).forEach(function (r) {
      if (r[0] === "x.version") return;                 // shown just above
      var rw = row(t(r[0]), null);
      rw.appendChild(el("div", "version ab-val", r[1]));
      c.appendChild(rw);
    });
    var cp = button(t("ab.copy"), "ab.copy", function () {
      var txt = C.aboutText(LANG, aboutInfo(s));
      var done = function () { cp.textContent = t("ab.copied"); setTimeout(function () { cp.textContent = t("ab.copy"); }, 1600); };
      try { navigator.clipboard.writeText(txt).then(done, function () {}); } catch (e) {}
    });
    c.appendChild(actions(cp));
    host.appendChild(c);
    if (!abStore && navigator.storage && typeof navigator.storage.estimate === "function") {
      abStore = { used: 0, quota: 0 };
      navigator.storage.estimate().then(function (e) {
        abStore = { used: +e.usage || 0, quota: +e.quota || 0 };
        if (abStore.quota && (current === "system" || current === "device")) render();
      }, function () {});
    }
  }
  // ---------- System › System health (Σ13, Wave C) ----------
  // settings/health.js loads on the first open only (Settings size
  // budget) and draws one card at the top of System; read only.
  var hlLoad = null;
  function loadHealth() {
    if (window.SettingsHealth) return Promise.resolve();
    if (hlLoad) return hlLoad;
    hlLoad = loadScript("health.js");
    hlLoad.catch(function () { hlLoad = null; });
    return hlLoad;
  }
  function hlCtx(s) {
    return { C: C, LANG: LANG, t: t, el: el, card: card, actions: actions, button: button, linkRow: linkRow,
             render: render, go: go, parent: parentWin(), s: s,
             report: function () {
               reportMake();
               setTimeout(function () {
                 var b = document.querySelector('[data-k="x.report"], [data-k="x.report.save"]');
                 if (b && typeof b.scrollIntoView === "function") b.scrollIntoView({ block: "center" });
               }, 0);
             } };
  }
  function secHealth(host, s) {
    if (window.SettingsHealth) { window.SettingsHealth.draw(host, hlCtx(s)); return; }
    var wait = el("p", "hint", t("hl.title") + "…");
    host.appendChild(wait);
    loadHealth().then(function () {
      if (!host.isConnected) return;
      render();
    }, function () { if (wait.parentNode) wait.parentNode.removeChild(wait); });
  }
  function secSystem(host, s) {
    secHealth(host, s);
    var c1 = card(null);
    var vr = row(t("x.version"), null);
    vr.appendChild(el("div", "version", "v" + s.version));
    c1.appendChild(vr);
    c1.appendChild(actions(button(t("x.updates"), "x.updates", function () { act("updates"); })));
    if (s.install) {
      c1.appendChild(row(t("x.install"), null, { hint: t("x.install.hint") }));
      c1.appendChild(actions(button(t("x.install"), "x.install", function () { act("install"); }, "primary")));
    }
    host.appendChild(c1);
    secAbout(host, s);

    var c2 = card(t("x.more"));
    c2.appendChild(linkRow(t("x.device"), "x.device", function () { go("device", true); }));   // was the Device Info app
    c2.appendChild(linkRow(t("x.about"), "x.about", function () { act("info"); }));
    // MEDIA-KIT: the site page (EN/EL only; a pack language opens the English one).
    c2.appendChild(linkRow(t("x.mediakit"), "x.mediakit", function () {
      window.open("../media-kit/?lang=" + (LANG === "el" ? "el" : "en"), "_blank", "noopener");
    }));
    c2.appendChild(linkRow(t("x.sharelinks"), "x.sharelinks", function () { act("shareLinks"); }));
    host.appendChild(c2);

    if (s.shortcuts && s.shortcuts.length) secShortcuts(host, s);
    if (window.OrosFilesKeys) secFilesKeys(host);

    // STRUCT-6: the desktop features under one heading
    if (s.multitask || s.clip || s.pocket || s.cont || s.overview || s.pcfiles) {
      var dh = el("h3", "sec-part", t("x.desk"));
      host.appendChild(dh);
    }
    // Multitasking: on by default on computers, off on phones, this device only.
    if (s.multitask) {
      var mtc = card(t("mt.title"), "multitask");
      mtc.appendChild(row(t("mt.on"), switchBtn(!!s.multitask.on, "multitask", function (v) { set("multitask", v); }, t("mt.on")),
        { hint: t("mt.hint", { n: s.multitask.slots }) }));
      if (s.multitask.on && s.multitask.open) mtc.appendChild(el("p", "hint", t("mt.open", { n: s.multitask.open })));
      host.appendChild(mtc);
    }

    // Clipboard history (cliphist.js, CLIP-1): off by default, this device only.
    if (s.clip) {
      var chc = card(t("ch.title"), "clip");
      if (s.clip.strict) {
        chc.appendChild(el("p", "hint", t("ch.strict")));
      } else {
        chc.appendChild(row(t("ch.on"), switchBtn(!!s.clip.on, "clip", function (v) { set("clip", v); }, t("ch.on")),
          { hint: t("ch.hint") }));
        if (s.clip.on) {
          chc.appendChild(row(t("ch.keep"), segmented([
            { value: "hour", label: t("ch.keep.hour") },
            { value: "day", label: t("ch.keep.day") },
            { value: "week", label: t("ch.keep.week") }
          ], s.clip.keep, "clipKeep", function (v) { set("clipKeep", v); }, t("ch.keep"))));
          chc.appendChild(el("p", "hint", t("ch.count", { n: s.clip.n })));
          chc.appendChild(actions(
            button(t("ch.open"), "ch.open", function () { act("clip.open"); }),
            s.clip.n ? button(t("ch.clear"), "ch.clear", function () { act("clip.clear"); }) : null));
        }
      }
      host.appendChild(chc);
    }

    // The Pocket (POCKET-1): this device only; the count, Open, Empty.
    if (s.pocket) {
      var pkc = card(t("pk.title"), "pocket");
      pkc.appendChild(el("p", "hint", t("pk.hint")));
      if (s.pocket.strict) pkc.appendChild(el("p", "hint", t("pk.strict")));
      else {
        pkc.appendChild(el("p", "hint", s.pocket.n ? t("pk.count", { n: s.pocket.n }) : t("pk.none")));
        if (s.pocket.n) pkc.appendChild(actions(
          button(t("pk.open"), "pk.open", function () { act("pocket.open"); }),
          button(t("pk.clear"), "pk.clear", function () { act("pocket.clear"); })));
      }
      host.appendChild(pkc);
    }
    // CONT-1 + RS-1: continue on other devices, reopen after a restart (this device; on by default)
    if (s.cont) secContinue(host, s.cont);

    // Overview (OV-1): hot corner, this device only, off by default (no Super key: one combo for all, Chris 2026-11-16).
    if (s.overview) {
      var ovc = card(t("ov.title"), "overview");
      ovc.appendChild(el("p", "hint", t("ov.hint")));
      host.appendChild(ovc);
      // HOTC-1: what each corner does when the mouse is pushed into it.
      if (s.overview.corners) {
        var hcc = card(t("hc.title"), "hotcorners");
        hcc.appendChild(el("p", "hint", t("hc.hint")));
        ["tl", "tr", "bl", "br"].forEach(function (c) {
          var hs = select(s.overview.actions.map(function (a) { return { value: a, label: t("hc.a." + (a || "none")) }; }),
            s.overview.corners[c] || "", "hotcorner-" + c, function (v) { set("hotcorner:" + c, v); });
          hcc.appendChild(row(t("hc.c." + c), hs, { forId: hs.id }));
        });
        var hd = select(s.overview.delays.map(function (d) { return { value: d, label: d ? t("hc.ms", { n: d }) : t("hc.now") }; }),
          s.overview.delay, "hotcorner-d", function (v) { set("hotcorner:d", Number(v)); });
        hcc.appendChild(row(t("hc.delay"), hd, { forId: hd.id }));
        host.appendChild(hcc);
      }
    }

    // This computer's files: orOS Portable and the desktop apps only
    // (shell computerFiles(); orOS USB always shows them).
    if (s.pcfiles) {
      var pcc = card(t("pc.title"), "pcfiles");
      pcc.appendChild(row(t("pc.on"), switchBtn(!!s.pcfiles.on, "pcfiles", function (v) { set("pcfiles", v); }, t("pc.on")),
        { hint: t("pc.hint") }));
      host.appendChild(pcc);
    }

    host.appendChild(reportCard());

    host.appendChild(sosCard(s));

    var c4 = card(t("x.reset"));
    c4.classList.add("danger-card");
    c4.appendChild(el("p", "hint", t("x.reset.hint")));
    if (resetting) {
      c4.appendChild(el("p", "msg msg-dim", t("x.reset.working")));
    } else {
      c4.appendChild(actions(confirmBtn(t("x.reset"), t("x.reset.confirm"), "x.reset", function () {
        resetting = true;
        act("reset");
      }, "danger")));
    }
    host.appendChild(c4);
  }
  var resetting = false;

  // SOS-1: erase everywhere. "SOS" typed and (with sync on) the sync
  // passphrase typed again; the shell checks it before anything is
  // touched and then gives 10 s to cancel.
  var sos = { word: "", pass: "" };
  function sosCard(s) {
    var y = s.sync || {};
    var c = card(t("x.sos"));
    c.classList.add("danger-card");
    c.appendChild(el("p", "hint", t("x.sos.hint")));
    var ul = el("ul", "hint");
    ["x.sos.l1", "x.sos.l2", "x.sos.l3", "x.sos.l4"].forEach(function (k) { ul.appendChild(el("li", null, t(k))); });
    c.appendChild(ul);
    c.appendChild(el("p", "msg msg-err", t("x.sos.warn")));
    if (resetting) {
      c.appendChild(el("p", "msg msg-dim", t("x.reset.working")));
      return c;
    }
    if (y.connected && !y.unlocked) {
      c.appendChild(el("p", "msg msg-dim", t("x.sos.locked")));
      return c;
    }
    if (!y.connected) c.appendChild(el("p", "msg msg-dim", t("x.sos.off")));
    c.appendChild(labelled(t("x.sos.type"), "sos-word", textInput("sos-word", sos.word, "SOS", function (v) {
      sos.word = v;
      var b = $("f-sos-go");
      if (b) b.disabled = !sosReady(y);
    })));
    if (y.connected) {
      c.appendChild(labelled(t("x.sos.pass"), "sos-pass", textInput("sos-pass", sos.pass, "", function (v) {
        sos.pass = v;
        var b = $("f-sos-go");
        if (b) b.disabled = !sosReady(y);
      }, "password")));
    }
    var go = button(t("x.sos.go"), "x.sos.go", function () {
      if (!sosReady(y)) return;
      var pw = y.connected ? sos.pass : "";
      sos.word = ""; sos.pass = "";
      act("sos", pw);
    }, "danger");
    go.id = "f-sos-go";
    go.disabled = !sosReady(y);
    c.appendChild(actions(go));
    c.appendChild(el("p", "hint", t("x.sos.next")));
    return c;
  }
  function sosReady(y) {
    return sos.word.trim().toUpperCase() === "SOS" && (!y.connected || sos.pass.length > 0);
  }

  // SOS-1: a reset signal (or a signal this passphrase cannot open)
  // stopped sync on this device; an SOS that this passphrase opens
  // erases the device at once and never shows here.
  function signalCard(y) {
    var sg = y.signal;
    if (!sg || (sg.kind === "sos" && sg.verified)) return null;
    var d = sigDate(sg.n);
    var c = card(t(sg.verified ? "y.sig.reset.title" : "y.sig.closed.title"));
    c.classList.add("danger-card");
    c.appendChild(el("p", "hint", t(sg.verified ? "y.sig.reset.body" : "y.sig.closed.body", { d: d })));
    var keep = sg.kind === "reset" ? button(t("y.sig.keep"), "y.sig.keep", function () { act("sync.signal.keep"); }, "primary") : null;
    c.appendChild(actions(keep,
      confirmBtn(t("y.sig.erase"), t("y.sig.erase.confirm"), "y.sig.erase", function () { act("sync.signal.erase"); }, "danger")));
    if (keep) c.appendChild(el("p", "hint", t("y.sig.keep.hint")));
    return c;
  }
  // SY-HOLD: apps that could not read their data on this device. Their
  // copy here is not uploaded until the person picks one of two:
  // the cloud's copy back here (recommended), or this device's up.
  function heldCard(y) {
    var list = y.held || [];
    if (!list.length) return null;
    var c = card(t("y.held.title"));
    c.classList.add("danger-card");
    c.appendChild(el("p", "hint", t("y.held.body")));
    list.forEach(function (h) {
      var row = el("div", "held-row");
      row.appendChild(el("h4", null, h.label || h.name));
      row.appendChild(el("p", "hint", t(h.why === "fell" ? "y.held.fell" : "y.held.rescue", { d: sigDate(h.at || Date.now()) })));
      var back = h.cloud ? button(t("y.held.cloud"), "y.held.cloud:" + h.name, function () { act("sync.held.cloud", h.name); }, "primary") : null;
      row.appendChild(actions(back,
        confirmBtn(t("y.held.device"), t("y.held.device.confirm"), "y.held.device:" + h.name, function () { act("sync.held.device", h.name); }, h.cloud ? "danger" : "primary")));
      row.appendChild(el("p", "hint", t(h.cloud ? "y.held.hint" : "y.held.nocloud")));
      c.appendChild(row);
    });
    return c;
  }
  // DEL-BRAKE (Σ1): many deletions at once wait for the person. The
  // answer names the set the page showed (sig): a set that changed
  // since waits again.
  function delHeldCard(y) {
    var h = y.delHeld;
    if (!h || !(h.n > 0)) return null;
    var c = card(t("y.del.title"));
    c.classList.add("danger-card");
    c.appendChild(el("p", "hint", t("y.del.body", { n: h.n })));
    var ul = el("ul", "del-list");
    var list = Array.isArray(h.list) ? h.list : [];
    list.slice(0, 20).forEach(function (d) {
      var li = el("li", null, String(d.path || "").replace(/^\/internal\//, "") + " · " + t(d.in === "oros" ? "y.del.oros" : "y.del.here"));
      ul.appendChild(li);
    });
    if (h.n > Math.min(20, list.length)) ul.appendChild(el("li", "hint", t("y.del.more", { n: h.n - Math.min(20, list.length) })));
    c.appendChild(ul);
    c.appendChild(actions(button(t("y.del.keep"), "y.del.keep", function () { act("sync.del.keep", h.sig); }, "primary"),
      confirmBtn(t("y.del.delete"), t("y.del.delete.confirm"), "y.del.delete", function () { act("sync.del.delete", h.sig); }, "danger")));
    c.appendChild(el("p", "hint", t("y.del.hint")));
    return c;
  }
  // MERGE-NOTE (Σ4): apps that do not sync now because their merge threw.
  function mergeBrokenCard(y) {
    var list = y.mergeBroken || [];
    if (!list.length) return null;
    var c = card(t("y.mb.title"));
    c.appendChild(el("p", "hint", t("y.mb.body")));
    list.forEach(function (b) {
      var row = el("div", "held-row");
      row.appendChild(el("h4", null, b.label || b.name));
      if (b.at) row.appendChild(el("p", "hint", t("y.mb.since", { d: sigDate(b.at) })));
      row.appendChild(actions(button(t("y.mb.open"), "y.mb.open:" + b.name, function () { act("openApp", b.name); }, "primary")));
      c.appendChild(row);
    });
    return c;
  }
  // SY-IMP: an imported backup waits for apps that were closed; each
  // one merges it the first time it opens. Open opens the app here.
  function importWaitCard(y) {
    var list = y.importWait || [];
    if (!list.length) return null;
    var c = card(t("y.iw.title"));
    c.appendChild(el("p", "hint", t("y.iw.body")));
    list.forEach(function (w) {
      var row = el("div", "held-row");
      row.appendChild(el("h4", null, w.label || w.name));
      row.appendChild(actions(button(t("y.iw.open"), "y.iw.open:" + w.name, function () { act("openApp", w.name); }, "primary")));
      c.appendChild(row);
    });
    return c;
  }
  function sigDate(n) {
    try {
      return new Date(n).toLocaleString(LANG === "el" ? "el-GR" : "en-GB",
        { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
    } catch (e) { return new Date(n).toISOString(); }
  }

  // "Report a problem": settings/report.js builds one text file (no user
  // data); the person reads it here before it is saved. Under the orOS
  // launcher with the System extension (USB, Portable, desktop apps) the
  // extension adds the computer's own logs and saves one file in
  // Downloads (event "oros-report" → "oros-report-done", string details).
  var rep = { busy: false, text: "", name: "", msg: null };
  function sysReport() {
    var p = parentWin();
    try { return !!(p && p.document.documentElement.getAttribute("data-oros-report") === "1"); }
    catch (e) { return false; }
  }
  function reportMake() {
    var R = window.SettingsReport;
    if (!R || rep.busy) return;
    rep.busy = true; rep.msg = null; render();
    R.gather(parentWin() || window, snap() || {}).then(function (ctx) {
      rep.text = R.build(ctx);
      rep.name = R.fileName(ctx.now);
    }, function () {
      rep.msg = { cls: "msg-err", text: t("x.report.fail") };
    }).then(function () { rep.busy = false; render(); });
  }
  function reportSave() {
    var p = parentWin(), D = null;
    try { D = p && p.orosDialog; } catch (e) {}
    var done = function (r) {
      if (r && r.ok) rep.msg = { cls: "msg-ok", text: t("x.report.saved", { f: rep.name }) };
      render();
    };
    if (D && typeof D.saveFile === "function") {
      D.saveFile({ text: rep.text, filename: rep.name, mime: "text/plain" }).then(done, function () {
        rep.msg = { cls: "msg-err", text: t("x.report.fail") }; render();
      });
      return;
    }
    // Standalone run (no shell): a plain download.
    try {
      var a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([rep.text], { type: "text/plain" }));
      a.download = rep.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      done({ ok: true });
    } catch (e) { rep.msg = { cls: "msg-err", text: t("x.report.fail") }; render(); }
  }
  function reportSaveSys() {
    var p = parentWin();
    if (!p || rep.busy) return;
    rep.busy = true; rep.msg = { cls: "msg-dim", text: t("x.report.sysWorking") }; render();
    var doc = p.document, timer = 0;
    function finish(r) {
      doc.removeEventListener("oros-report-done", onDone);
      clearTimeout(timer);
      rep.busy = false;
      rep.msg = r && r.ok
        ? { cls: "msg-ok", text: t("x.report.sysSaved", { f: String(r.file || "") }) }
        : { cls: "msg-err", text: t("x.report.sysFail", { e: String((r && r.error) || "timeout") }) };
      render();
    }
    function onDone(ev) {
      var r = null;
      try { r = JSON.parse(String(ev.detail)); } catch (e) {}
      finish(r);
    }
    doc.addEventListener("oros-report-done", onDone);
    timer = setTimeout(function () { finish(null); }, 90000);
    doc.dispatchEvent(new p.CustomEvent("oros-report", { detail: JSON.stringify({ text: rep.text }) }));
  }
  function reportCard() {
    var c = card(t("x.report"));
    c.appendChild(el("p", "hint", t("x.report.hint")));
    if (!rep.text) {
      c.appendChild(actions(button(rep.busy ? t("x.report.making") : t("x.report.make"), "x.report", reportMake, "primary")));
    } else {
      c.appendChild(el("p", "hint", t("x.report.check")));
      var pre = el("pre", "report-text", rep.text);
      pre.tabIndex = 0;
      pre.setAttribute("aria-label", t("x.report"));
      c.appendChild(pre);
      var sys = sysReport();
      c.appendChild(actions(
        sys ? button(t("x.report.saveSys"), "x.report.sys", reportSaveSys, "primary") : null,
        button(t("x.report.save"), "x.report.save", reportSave, sys ? "" : "primary"),
        button(t("x.report.again"), "x.report.again", function () { rep.text = ""; rep.msg = null; reportMake(); }),
        confirmBtn(t("x.report.clear"), t("x.report.clearConfirm"), "x.report.clear", function () {
          var p = parentWin();
          try { if (p && p.orosDiag) p.orosDiag.clear(); } catch (e) {}
          rep.text = ""; rep.msg = { cls: "msg-dim", text: t("x.report.cleared") }; render();
        })
      ));
      if (sys) c.appendChild(el("p", "hint", t("x.report.sysHint")));
    }
    if (rep.msg) c.appendChild(el("p", "msg " + rep.msg.cls, rep.msg.text));
    // REPORT-GH: a new GitHub issue with version, browser and language.
    var R = window.SettingsReport;
    if (R && R.issueUrl) {
      c.appendChild(el("p", "hint", t("x.report.ghHint")));
      c.appendChild(actions(button(t("x.report.gh"), "x.report.gh", function () {
        window.open(R.issueUrl(R.quick(parentWin() || window, snap() || {})), "_blank", "noopener");
      })));
    }
    return c;
  }

  // ---------- 10. Navigation + render ----------
  var current = null;        // open section id, or null = the list (narrow)

  function narrow() { return window.matchMedia(NARROW).matches; }

  function loadUi() {
    try {
      var v = JSON.parse(sessionStorage.getItem(UI_KEY) || "null");
      return v ? C.sectionOf(v.section) : null;
    } catch (e) { return null; }
  }
  function saveUi() {
    try { sessionStorage.setItem(UI_KEY, JSON.stringify({ section: current })); } catch (e) {}
  }

  function go(id, focusPage) {
    current = C.resolve(id);
    armed.key = null;
    saveUi();
    render();
    $("page").scrollTop = 0;
    if (focusPage) {
      var h = $("page-title");
      if (h) h.focus();
    }
    toPart(C.partOf(id));
  }

  // STRUCT-6: a part of a section that used to be a section of its own
  // starts with its old name as a heading (id "part-<old id>"), so a
  // deep link to the old id can scroll to it.
  function part(host, id) {
    var h = el("h3", "sec-part", t("s." + id));
    h.id = "part-" + id;
    host.appendChild(h);
  }
  // LOOK-1 / proposal 4 (Chris 2026-11-28): what travels between
  // devices and what stays here, in three groups, folded by default.
  var WS_GROUPS = [["all", 8], ["pc", 1], ["dev", 5]];
  function secWhatSyncs(host, s) {
    var c = card(t("ws.title"));
    c.id = "ws-card";
    var d = el("details", "ws");
    d.appendChild(el("summary", "ws-sum", t("ws.open")));
    d.appendChild(el("p", "hint", t("ws.hint")));
    var pc = !!(s.look && s.look.active);
    WS_GROUPS.forEach(function (g) {
      d.appendChild(el("h4", "sub", t("ws." + g[0])));
      if (g[0] === "pc") d.appendChild(el("p", "hint", t(pc ? "ws.pc.on" : s.look && s.look.here ? "ws.pc.off" : "ws.pc.phone")));
      var ul = el("ul", "ws-list");
      for (var i = 1; i <= g[1]; i++) ul.appendChild(el("li", null, t("ws." + g[0] + "." + i)));
      d.appendChild(ul);
    });
    c.appendChild(d);
    host.appendChild(c);
  }

  function both(first, rest) {
    return function (host, s) {
      first(host, s);
      rest.forEach(function (r) { part(host, r[0]); r[1](host, s); });
    };
  }
  var SECTION_FN = {
    appearance: secAppearance, fonts: secFonts, accessibility: secAccessibility, notifications: secNotifications,
    sync: both(function (host, s) { secSync(host, s); secWhatSyncs(host, s); }, [["backup", secBackup]]),
    lock: both(secLock, [["sensitive", secSensitive], ["users", secUsers]]),
    language: secLanguage,
    apps: both(function (host, s) { part(host, "menu"); secMenu(host, s); }, [["files", secFiles], ["solo", secSolo]]),
    services: secServices,
    system: both(secSystem, [["device", secDevice], ["tools", secTools]]),
    screentime: secScreenTime
  };
  // After a deep link to a folded part: bring its heading into view.
  function toPart(id) {
    if (!id) return;
    setTimeout(function () {
      var h = $("part-" + id);
      if (h && typeof h.scrollIntoView === "function") h.scrollIntoView({ block: "start" });
    }, 0);
  }

  function renderNav(s) {
    var nav = $("nav-list");
    nav.innerHTML = "";
    if (findQ.trim()) { renderFind(nav, s); return; }
    var shown = current || (narrow() ? null : "appearance");
    C.SECTIONS.forEach(function (id) {
      var b = el("button", "nav-item" + (id === shown ? " on" : ""));
      b.type = "button";
      b.setAttribute("data-k", "nav:" + id);
      if (id === shown) b.setAttribute("aria-current", "page");
      var ic = el("span", "nav-ico");
      ic.innerHTML = ICON[id];                           // static icon
      b.appendChild(ic);
      var tx = el("span", "nav-txt");
      tx.appendChild(el("span", "nav-name", t("s." + id)));
      tx.appendChild(el("span", "nav-desc", t("d." + id)));
      b.appendChild(tx);
      if (id === "sync" && s) {
        var st = C.syncState(s.sync);
        b.appendChild(el("span", "nav-dot dot-" + st));
      }
      var ch = el("span", "chev");
      ch.innerHTML = ICON.chevron;                       // static icon
      b.appendChild(ch);
      b.addEventListener("click", function () { go(id, true); });
      nav.appendChild(b);
    });
  }

  // Repaint, keeping focus, caret and scroll (onChange can fire while
  // the user is typing the passphrase or holding a select).
  function render() {
    var s = snap();
    lookNow = s ? s.look || null : null;
    var page = $("page");
    var body = document.body;
    if (!s) {
      body.className = "no-shell";
      page.innerHTML = "";
      page.appendChild(el("p", "hint card-note", t("noShell")));
      $("nav-list").innerHTML = "";
      return;
    }
    var shown = current || (narrow() ? null : "appearance");
    body.className = shown ? "in-page" : "in-list";

    var ae = document.activeElement;
    var keepKey = ae && ae.getAttribute ? ae.getAttribute("data-k") : null;
    var caret = null;
    if (ae && ((ae.tagName === "INPUT" && /^(text|password|search)$/.test(ae.type)) || ae.tagName === "TEXTAREA")) {
      try { caret = [ae.selectionStart, ae.selectionEnd]; } catch (e) {}
    }
    var top = page.scrollTop;

    renderNav(s);
    $("back-btn").hidden = !(narrow() && shown);
    $("title").textContent = shown && narrow() ? t("s." + shown) : t("app");

    page.innerHTML = "";
    if (shown) {
      var h = el("h2", "page-title", t("s." + shown));
      h.id = "page-title";
      h.tabIndex = -1;
      page.appendChild(h);
      var inner = el("div", "page-body");
      SECTION_FN[shown](inner, s);
      page.appendChild(inner);
    }
    page.scrollTop = top;
    if (lit && Date.now() < lit.until) lightUp(false);

    if (keepKey) {
      var again = document.querySelector('[data-k="' + keepKey.replace(/[\x22\\]/g, "") + '"]');
      if (again) {
        again.focus();
        if (caret) { try { again.setSelectionRange(caret[0], caret[1]); } catch (e) {} }
      }
    }
  }

  // ---------- 10b. Search settings ----------
  // A field at the top of the list (core.js FIND, findSettings): the
  // sections and settings that match, in place of the section list.
  // A pick opens the section, scrolls to the setting, lights it up for
  // a moment and focuses its control. The query lives in memory only.
  var findQ = "";
  var lit = null;            // { row: FIND row, until: ms } being lit up
  var litTimer = null;

  // What a FIND row needs from this device (core.js FIND, "need").
  function findOk(s, need) {
    if (need.indexOf("app:") === 0) return (s.apps || []).indexOf(need.slice(4)) !== -1;
    if (need === "phone") return !!phone();
    if (need === "computer") return !!(s.look && s.look.here);      // LOOK-1
    if (need === "textrepl") return !!textRepl();
    if (need === "a11yfx") return !!(s.a11y && s.a11y.fx);
    if (need === "a11yfine") return !!(s.a11y && s.a11y.fx && s.a11y.fine);
    if (need === "a11ymag") return !!(s.a11y && s.a11y.mags);   // MAG-1
    if (need === "push") { var W = webPush(); return !!W && !phone() && !(W.local && W.local()); }
    if (need === "deskbg") return !!(bgNotif && (bgNotif.can || bgNotif.why));
    if (need === "translate") return !!(window.orosI18n && window.orosI18n.LANGS.some(function (l) { return l.code !== "en" && l.code !== "el"; }));
    return !!s[need];
  }

  function renderFind(nav, s) {
    var hits = C.findSettings(LANG, findQ, function (need) { return findOk(s, need); });
    if (!hits.length) {
      var none = el("p", "find-none", t("find.none", { q: findQ.trim() }));
      none.setAttribute("role", "status");
      nav.appendChild(none);
      return;
    }
    hits.forEach(function (h) {
      var b = el("button", "nav-item find-row");
      b.type = "button";
      b.setAttribute("data-k", "find:" + h.id);
      var id = h.section, ic = el("span", "nav-ico");
      ic.innerHTML = ICON[id];                           // static icon
      b.appendChild(ic);
      var tx = el("span", "nav-txt");
      tx.appendChild(el("span", "nav-name", h.title));
      tx.appendChild(el("span", "nav-desc", h.path));
      b.appendChild(tx);
      var ch = el("span", "chev");
      ch.innerHTML = ICON.chevron;                       // static icon
      b.appendChild(ch);
      b.addEventListener("click", function () { findPick(h); });
      b.addEventListener("keydown", function (e) {
        var to = e.key === "ArrowDown" ? b.nextElementSibling : e.key === "ArrowUp" ? (b.previousElementSibling || $("f-find")) : null;
        if (to) { e.preventDefault(); to.focus(); }
      });
      nav.appendChild(b);
    });
  }

  function findPick(h) {
    current = h.section;
    armed.key = null;
    saveUi();
    clearTimeout(litTimer);
    var row = h.item ? C.findItem(h.item) : null;
    lit = row ? { row: row, until: Date.now() + 2600 } : null;
    if (lit) litTimer = setTimeout(function () {
      lit = null;
      var on = document.querySelectorAll(".find-hit");
      for (var i = 0; i < on.length; i++) on[i].classList.remove("find-hit");
    }, 2600);
    render();
    $("page").scrollTop = 0;
    if (!lit || !lightUp(true)) {
      var hd = $("page-title");
      if (hd) hd.focus();
    }
  }

  // The element on the page that shows a label: a card heading, a row
  // label, a button or a link row, matched by its text.
  function labelEl(key) {
    var txt = t(key);
    var all = $("page").querySelectorAll(".card-head h3, .dv-card h3, .row-label, .btn, .link-row > span, .fm-tab");
    for (var i = 0; i < all.length; i++) {
      if (all[i].textContent.trim() !== txt) continue;
      if (key !== "my.title" && all[i].closest("#my-card")) continue;   // YOURS-1: the setting's own place
      var n = all[i];
      if (n.classList.contains("row-label")) return n.closest(".row") || n;
      if (n.tagName === "H3") return n.closest(".card, .dv-card") || n;
      if (n.parentNode && n.parentNode.classList && n.parentNode.classList.contains("link-row")) return n.parentNode;
      return n;
    }
    return null;
  }

  // Light up the setting being found (its label, else the alt label);
  // on the pick itself also scroll to it and focus its control (or the
  // setting itself when it has none). False when it is not on the page.
  function lightUp(first) {
    var row = lit.row;
    var box = labelEl(row[2]) || (row[4] ? labelEl(row[4]) : null);
    if (!box) return false;
    box.classList.add("find-hit");
    if (!first) return true;
    // STRUCT-1/7: a setting under a closed «More options» opens it
    for (var d = box.parentNode; d && d !== document.body; d = d.parentNode) {
      if (d.tagName === "DETAILS" && !d.open) d.open = true;
    }
    try { box.scrollIntoView({ block: "center" }); } catch (e) { box.scrollIntoView(); }
    var ctl = box.tagName === "BUTTON" ? box
      : box.querySelector("button, select, input[type=checkbox], input[type=range]");
    if (!ctl) { ctl = box; box.tabIndex = -1; }
    try { ctl.focus({ preventScroll: true }); } catch (e) { ctl.focus(); }
    return true;
  }

  function findSet(v) {
    findQ = v;
    var f = $("f-find");
    if (f.value !== v) f.value = v;
    $("find-x").hidden = !v;
    renderNav(snap() || {});
  }

  function buildFind() {
    var nav = $("nav");
    var box = el("div", "find");
    box.setAttribute("role", "search");
    var inp = el("input", "find-in");
    inp.type = "search";
    inp.id = "f-find";
    inp.autocomplete = "off";
    inp.spellcheck = false;
    inp.placeholder = t("find");
    inp.setAttribute("aria-label", t("find"));
    inp.setAttribute("aria-controls", "nav-list");
    inp.addEventListener("input", function () { findSet(inp.value); });
    inp.addEventListener("keydown", function (e) {
      var first = $("nav-list").querySelector(".find-row");
      if (e.key === "Escape" && inp.value) { e.preventDefault(); e.stopPropagation(); findSet(""); return; }
      if (e.key === "Enter" && first && !e.isComposing) { e.preventDefault(); first.click(); return; }
      if (e.key === "ArrowDown" && first) { e.preventDefault(); first.focus(); }
    });
    var x = el("button", "find-x");
    x.type = "button";
    x.id = "find-x";
    x.hidden = true;
    x.setAttribute("aria-label", t("find.clear"));
    x.title = t("find.clear");
    x.innerHTML = ICON.close;                          // static icon
    x.addEventListener("click", function () { findSet(""); inp.focus(); });
    box.appendChild(inp);
    box.appendChild(x);
    nav.appendChild(box);
    var list = el("div");
    list.id = "nav-list";
    list.setAttribute("aria-live", "polite");
    nav.appendChild(list);
  }

  // ---------- 10b. Keyboard shortcuts (SC-EDIT, DEF-APPS D2) ----------
  // Every orOS shortcut is Ctrl+Alt+Shift + a key; here the person picks
  // the key (a letter or a digit) or turns one off. A key another
  // shortcut has asks first: Swap gives that one this one's key.
  // The keys follow the person to every device (shell field "keys").
  var scEdit = { id: null, conflict: null };
  function scKeyName(code) { return /^Key[A-Z]$/.test(code) ? code.charAt(3) : /^Digit[0-9]$/.test(code) ? code.charAt(5) : code; }
  function secShortcuts(host, s) {
    var c3 = card(t("x.shortcuts"), "keys");
    c3.appendChild(el("p", "hint", t("sc.hint", { p: s.shortcutsPrefix || "Ctrl+Alt+Shift+" })));
    var changed = false;
    s.shortcuts.forEach(function (k) {
      if (k.code !== k.def) changed = true;
      var editing = scEdit.id === k.id;
      var hint = editing ? (scEdit.conflict
        ? t("sc.taken", { combo: scEdit.conflict.combo, name: scEdit.conflict.label })
        : t("sc.press")) : (k.code ? k.combo : t("sc.off"));
      var box = el("div", "actions sc-ctl");
      if (editing && scEdit.conflict) {
        box.appendChild(button(t("sc.swap"), "sc.swap:" + k.id, function () {
          var c = scEdit.conflict;
          scEdit = { id: null, conflict: null };
          set("shortcut", { id: k.id, code: c.code, swap: true });
        }, "primary"));
      }
      if (editing) {
        box.appendChild(button(t("sc.cancel"), "sc.cancel:" + k.id, function () {
          scEdit = { id: null, conflict: null };
          render();
        }));
      } else {
        box.appendChild(button(t("sc.change"), "sc.change:" + k.id, function () {
          scEdit = { id: k.id, conflict: null };
          render();
        }));
        if (k.code) box.appendChild(button(t("sc.turnoff"), "sc.off:" + k.id, function () {
          set("shortcut", { id: k.id, code: "" });
        }));
        if (k.code !== k.def) {
          var d = button(t("sc.default"), "sc.default:" + k.id, function () {
            set("shortcut", { id: k.id, code: k.def, swap: true });
          });
          d.title = k.defCombo;
          box.appendChild(d);
        }
      }
      var r = row(k.label, box, { hint: hint, stack: true });
      r.setAttribute("data-sc", k.id);
      if (editing) r.classList.add("sc-editing");
      c3.appendChild(r);
    });
    if (changed) {
      c3.appendChild(actions(button(t("sc.resetAll"), "sc.resetAll", function () {
        scEdit = { id: null, conflict: null };
        set("shortcutsReset", true);
      })));
    }
    host.appendChild(c3);
  }
  // While a row waits for its key: a letter or a digit, alone (no
  // Ctrl/Alt/Cmd), takes it; Escape cancels. Nothing else reaches the
  // page or the shell meanwhile.
  function scCapture(e) {
    if (!scEdit.id || scEdit.conflict) return;
    if (e.key === "Escape") {
      e.preventDefault(); e.stopPropagation();
      scEdit = { id: null, conflict: null };
      render();
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    var code = e.code || "";
    if (!/^(Key[A-Z]|Digit[0-9])$/.test(code)) return;
    e.preventDefault(); e.stopPropagation();
    var st = snap(), id = scEdit.id;
    var list = (st && st.shortcuts) || [];
    var other = list.filter(function (k) { return k.code === code && k.id !== id; })[0];
    if (other) {
      scEdit = { id: id, conflict: { code: code, combo: (st.shortcutsPrefix || "Ctrl+Alt+Shift+") + scKeyName(code), label: other.label } };
      render();
      return;
    }
    scEdit = { id: null, conflict: null };
    set("shortcut", { id: id, code: code });
  }

  // ---------- 10c. Files' own keys (Π14 F-C2, files/keys-core.js) ----------
  // F2, F3, Ctrl+L… of the Files app, any combination the browser lets
  // a page have: press the new keys. A combo another Files key has asks
  // first (Swap); orOS's Ctrl+Alt+Shift keys, Files' fixed keys and the
  // browser's own are refused with the reason. Kept on this device.
  var fkEdit = { id: null, conflict: null, why: "" };
  function fkLabel(x) { return LANG === "el" ? x.el : x.en; }
  function secFilesKeys(host) {
    var K = window.OrosFilesKeys, tab = K.table(K.read());
    var c = card(t("fk.title"));
    c.setAttribute("data-fk", "1");
    c.appendChild(el("p", "hint", t("fk.hint")));
    var changed = false;
    tab.forEach(function (k) {
      if (k.combo !== k.def) changed = true;
      var editing = fkEdit.id === k.id, hint;
      if (!editing) hint = k.combo ? K.show(k.combo) : t("sc.off");
      else if (fkEdit.conflict) hint = t("fk.taken", { combo: K.show(fkEdit.conflict.combo), name: fkEdit.conflict.label });
      else if (fkEdit.why) hint = t("fk.why." + fkEdit.why.why, { combo: K.show(fkEdit.why.combo) });
      else hint = t("fk.press");
      var box = el("div", "actions sc-ctl");
      if (editing && fkEdit.conflict) {
        box.appendChild(button(t("sc.swap"), "fk.swap:" + k.id, function () {
          var cf = fkEdit.conflict;
          fkEdit = { id: null, conflict: null, why: "" };
          fkPut(k.id, cf.combo, true);
        }, "primary"));
      }
      if (editing) {
        box.appendChild(button(t("sc.cancel"), "fk.cancel:" + k.id, function () {
          fkEdit = { id: null, conflict: null, why: "" };
          render();
        }));
      } else {
        box.appendChild(button(t("sc.change"), "fk.change:" + k.id, function () {
          fkEdit = { id: k.id, conflict: null, why: "" };
          render();
        }));
        if (k.combo) box.appendChild(button(t("sc.turnoff"), "fk.off:" + k.id, function () { fkPut(k.id, "", false); }));
        if (k.combo !== k.def) {
          var d = button(t("sc.default"), "fk.default:" + k.id, function () { fkPut(k.id, k.def, true); });
          d.title = K.show(k.def);
          box.appendChild(d);
        }
      }
      var r = row(fkLabel(k), box, { hint: hint, stack: true });
      r.setAttribute("data-fk", k.id);
      if (editing) r.classList.add("sc-editing");
      c.appendChild(r);
    });
    if (changed) {
      c.appendChild(actions(button(t("sc.resetAll"), "fk.resetAll", function () {
        fkEdit = { id: null, conflict: null, why: "" };
        K.write({});
        render();
      })));
    }
    host.appendChild(c);
  }
  function fkPut(id, combo, swap) {
    var K = window.OrosFilesKeys;
    var r = K.set(K.read(), id, combo, swap);
    if (r.ok) K.write(r.map);
    render();
    return r;
  }
  function fkCapture(e) {
    var K = window.OrosFilesKeys;
    if (!K || !fkEdit.id || fkEdit.conflict) return;
    if (e.key === "Escape") {
      e.preventDefault(); e.stopImmediatePropagation();
      fkEdit = { id: null, conflict: null, why: "" };
      render();
      return;
    }
    if (/^(Control|Alt|Shift|Meta|AltGraph|OS)$/.test(e.key || "")) return;   // wait for the key itself
    var combo = K.comboOf(e);
    if (!combo) return;
    e.preventDefault(); e.stopImmediatePropagation();
    var id = fkEdit.id, why = K.refuse(combo);
    if (why) { fkEdit = { id: id, conflict: null, why: { why: why, combo: combo } }; render(); return; }
    var r = K.set(K.read(), id, combo, false);
    if (!r.ok && r.why === "taken") {
      var other = K.table(K.read()).filter(function (x) { return x.id === r.taken; })[0];
      fkEdit = { id: id, conflict: { combo: combo, label: other ? fkLabel(other) : r.taken }, why: "" };
      render();
      return;
    }
    fkEdit = { id: null, conflict: null, why: "" };
    if (r.ok) K.write(r.map);
    render();
  }

  // ---------- 11. Keyboard (Contract Β) + palette ----------
  function wireKeyboard() {
    document.addEventListener("keydown", fkCapture, true);
    document.addEventListener("keydown", scCapture, true);
    document.addEventListener("keydown", function (e) {
      if (!(e.ctrlKey || e.metaKey) || !e.altKey || !e.shiftKey) return;
      var p = parentWin();
      if (!(p && p.orosShortcuts && typeof p.orosShortcuts.handle === "function")) return;
      if (p.orosShortcuts.handle(e)) e.stopPropagation();
    }, true);
    // Escape on a phone page goes back to the list (not from a field).
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape" || !narrow() || !current) return;
      var tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      e.preventDefault();
      e.stopPropagation();
      go(null);
    });
  }

  var PAL_VARS = ["--bg", "--bg-desktop", "--bar-bg", "--text", "--text-dim",
                  "--accent", "--accent-hover", "--accent-soft", "--accent-ink",
                  "--panel-bg", "--border", "--shadow", "--danger"];
  function inheritPalette() {
    try {
      var pRoot = window.parent.document.documentElement;
      document.documentElement.setAttribute("data-theme",
        pRoot.getAttribute("data-theme") || "dark");
      var cs = window.parent.getComputedStyle(pRoot);
      PAL_VARS.forEach(function (v) {
        var val = cs.getPropertyValue(v).trim();
        if (val) document.documentElement.style.setProperty(v, val);
      });
    } catch (e) { /* standalone */ }
  }
  function watchPalette() {
    try {
      new MutationObserver(function () { inheritPalette(); }).observe(
        window.parent.document.documentElement,
        { attributes: true, attributeFilter: ["data-skin", "data-theme"] }
      );
    } catch (e) { /* standalone */ }
  }

  // ---------- 12. Wiring & boot ----------
  var unsubscribe = null;

  function boot() {
    document.documentElement.lang = LANG;
    document.title = t("app") + " · orOS";
    $("nav").setAttribute("aria-label", t("sections"));
    var back = $("back-btn");
    back.setAttribute("aria-label", t("back"));
    back.title = t("back");
    back.addEventListener("click", function () { go(null); });

    buildFind();
    inheritPalette();
    watchPalette();
    wireKeyboard();

    // Deep link: the shell staged one before opening us, or pushes one
    // while we are open (orosSettings.open, universal search).
    var target = null;
    try {
      var p = parentWin();
      if (p && typeof p.__orosTakeTarget === "function") target = p.__orosTakeTarget("settings");
    } catch (e) {}
    current = C.sectionOf(target) || loadUi();
    toPart(C.partOf(target && typeof target === "object" ? target.section : target));
    try { if (!target && sessionStorage.getItem(TR_KEY) === "1") { current = "language"; setTimeout(openTranslate, 0); } } catch (e) {}
    gateUndoTarget(target);   // Πίνακας proposal 28: Undo pressed on the Dashboard
    // { section, item }: item = a FIND row id, lit up like a search pick.
    window.__orosOpenAt = function (tg) {
      var id = C.sectionOf(tg);
      if (!id) return;
      var it = tg && typeof tg === "object" && typeof tg.item === "string" ? C.findItem(tg.item) : null;
      if (it && it[1] === id) findPick({ section: id, item: it[0] });
      else go(tg && typeof tg === "object" ? tg.section : tg, true);
      gateUndoTarget(tg);
    };

    var S = shell();
    if (S) unsubscribe = S.onChange(render);
    var LkA = lockApi(), unLock = null;
    if (LkA && typeof LkA.onChange === "function") unLock = LkA.onChange(function () { render(); });
    var Lk = links(), unLinks = null;
    if (Lk && typeof Lk.onChange === "function") unLinks = Lk.onChange(function () { render(); });
    window.addEventListener("pagehide", function () {
      if (unsubscribe) { try { unsubscribe(); } catch (e) {} unsubscribe = null; }
      if (unLinks) { try { unLinks(); } catch (e) {} unLinks = null; }
      if (unLock) { try { unLock(); } catch (e) {} unLock = null; }
    });
    var mq = window.matchMedia(NARROW);
    var onMq = function () { render(); };
    if (typeof mq.addEventListener === "function") mq.addEventListener("change", onMq);
    else if (typeof mq.addListener === "function") mq.addListener(onMq);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") render();
    });
    var startItem = target && typeof target === "object" && typeof target.item === "string" ? C.findItem(target.item) : null;
    if (startItem && startItem[1] === current) findPick({ section: current, item: startItem[0] });
    else render();
  }

  boot();
})();
