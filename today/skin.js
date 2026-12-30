// ============================================================
// orOS Πίνακας — quiet hours, stillness, the Village view and Claude
// beside orOS (BR-TODAY-93, OrosTodaySkin v1.0.0)
// ------------------------------------------------------------
// Chris 2026-12-27: «Να είναι πλήρως ισότιμα. Το ένα είναι
// "εναλλακτικό skin" του άλλου.» Wave 3 of the shared list
// (Claude/Κοινό/shared/office/PARITY.md):
//   - P30 quiet hours (from–to, may cross midnight) and 🍃 stillness,
//     in the Dashboard's settings, on this device. Quiet hours keep the
//     morning news and the day's reminder away; stillness stops every
//     motion on the Dashboard and the «new» glow;
//   - P26 the visit clock behind the morning news and the «new since
//     your last visit» glow: a visit starts when the Dashboard opens
//     after 30 minutes away; what came after the visit before is new;
//     the morning news shows once a day, outside the quiet hours
//     (the card is OrosTodayOffice's «morning»);
//   - P35 the Dashboard view or the Village view, per device (settings
//     and a header button). The Village view frames the Village page
//     at the https address set here (sandboxed, no referrer); a page
//     that will not be framed is opened beside orOS instead;
//   - P36 the Village's split protocol (inbox/orOS.md
//     koulaxizis-20261223-village-split): after the frame loads, orOS
//     posts {type:"oros:hello", split:true} to the Village's origin
//     only; {type:"oros:open-split", url, side} is taken only from that
//     frame and that origin, and only for an https://claude.ai/code/…
//     link, which opens in a window on that half of the screen
//     (claude.ai cannot be framed). The Dashboard's own thread links
//     open the same way.
// Nothing is synced: the choice is the device's, as the layout is.
// Plain text only (textContent). EN + EL. The pure part (module.exports
// in node) is tested in tests/today-skin.test.js.
// ============================================================
(function (root) {
  "use strict";

  // ---------- 1. Pure part ----------
  var VERSION = "1.0.0";
  var KEY = "oros-today-skin";
  var VISIT_GAP = 30 * 60000;
  function hm(s) {
    var m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s || ""));
    return m ? +m[1] * 60 + +m[2] : -1;
  }
  function https(u) {
    if (typeof u !== "string" || !u || u.length > 500) return "";
    try { var x = new URL(u.trim()); return x.protocol === "https:" && !x.username && !x.password && x.hostname ? x.href : ""; } catch (e) { return ""; }
  }
  function originOf(u) { u = https(u); try { return u ? new URL(u).origin : ""; } catch (e) { return ""; } }
  // P36: only a Claude Code thread or session link opens beside orOS.
  function splitUrl(u) {
    u = https(u);
    if (!u) return "";
    var x = new URL(u);
    return x.hostname === "claude.ai" && !x.port && (x.pathname === "/code" || x.pathname.indexOf("/code/") === 0) ? x.href : "";
  }
  function ymdOf(ms) {
    var d = new Date(ms);
    return d.getFullYear() + "-" + (d.getMonth() < 9 ? "0" : "") + (d.getMonth() + 1) + "-" + (d.getDate() < 10 ? "0" : "") + d.getDate();
  }
  function clean(o) {
    var x = { quiet: false, from: "22:00", to: "08:00", still: false, view: "dashboard", village: "", seen: 0, prev: 0, morning: "" };
    if (!o || typeof o !== "object") return x;
    if (o.quiet === true) x.quiet = true;
    if (hm(o.from) >= 0) x.from = o.from;
    if (hm(o.to) >= 0) x.to = o.to;
    if (o.still === true) x.still = true;
    if (o.view === "village") x.view = "village";
    x.village = https(o.village);
    if (typeof o.seen === "number" && o.seen > 0) x.seen = o.seen;
    if (typeof o.prev === "number" && o.prev > 0 && o.prev <= x.seen) x.prev = o.prev;
    if (typeof o.morning === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.morning)) x.morning = o.morning;
    return x;
  }
  // P30: quiet hours on the device's clock; from = to means none.
  function quietNow(s, d) {
    if (!s || !s.quiet) return false;
    var f = hm(s.from), t = hm(s.to), m = d.getHours() * 60 + d.getMinutes();
    if (f < 0 || t < 0 || f === t) return false;
    return f < t ? m >= f && m < t : m >= f || m < t;
  }
  // P26: a visit starts after 30 minutes away; prev = when the visit
  // before began, so what came after it is new.
  function visit(s, now) {
    var x = clean(s);
    if (!x.seen || now - x.seen > VISIT_GAP) x.prev = x.seen;
    x.seen = now;
    return x;
  }
  function isNew(s, ms, ymd) {
    if (!s || !s.prev) return false;
    if (typeof ms === "number" && ms > s.prev) return true;
    return typeof ymd === "string" && /^\d{4}-\d{2}-\d{2}$/.test(ymd) && ymd > ymdOf(s.prev);
  }
  function morningDue(s, d) { return !quietNow(s, d) && (!s || s.morning !== ymdOf(d.getTime())); }
  // P26: the morning news from the queue (OrosTodayOffice.core.queue)
  // and the overview rows: what is new since the visit before.
  function news(s, items, rows) {
    var fresh = (items || []).filter(function (x) { return isNew(s, x.checked || 0, x.since); });
    var wrote = (rows || []).filter(function (r) { return r.file && isNew(s, r.updated, ""); });
    return { items: fresh, wrote: wrote, waiting: (items || []).filter(function (x) { return x.tab !== "out"; }).length };
  }
  // P36: a window on one half of the screen.
  function sideRect(scr, side) {
    var aw = Math.max(320, Math.round((scr && scr.availWidth) || 1280)), ah = Math.max(320, Math.round((scr && scr.availHeight) || 800));
    var al = Math.round((scr && scr.availLeft) || 0), at = Math.round((scr && scr.availTop) || 0);
    var w = Math.max(320, Math.floor(aw / 2));
    return { left: side === "left" ? al : al + aw - w, top: at, width: w, height: ah };
  }
  // P36: the messages; null when not one to act on.
  function hello() { return { type: "oros:hello", split: true }; }
  function takeSplit(data) {
    if (!data || typeof data !== "object" || data.type !== "oros:open-split") return null;
    var u = splitUrl(data.url);
    return u ? { url: u, side: data.side === "left" ? "left" : "right" } : null;
  }
  var core = { VERSION: VERSION, KEY: KEY, VISIT_GAP: VISIT_GAP, hm: hm, https: https, originOf: originOf, splitUrl: splitUrl,
               clean: clean, quietNow: quietNow, visit: visit, isNew: isNew, morningDue: morningDue, news: news,
               sideRect: sideRect, hello: hello, takeSplit: takeSplit, ymdOf: ymdOf };
  if (typeof module !== "undefined" && module.exports) module.exports = core;
  if (!root || !root.document) return;

  // ---------- 2. Words (EN + EL) ----------
  var W = {
    en: {
      "sk.head": "Quiet and view",
      "sk.quiet": "Quiet hours", "sk.quietHint": "No morning news and no reminder of old items in these hours. On this device.",
      "sk.from": "From", "sk.to": "To",
      "sk.still": "🍃 Stillness", "sk.stillHint": "No motion on the Dashboard and no glow on what is new.",
      "sk.view": "View", "sk.viewHint": "The Dashboard, or the Village page in its place. On this device.",
      "sk.dash": "Dashboard", "sk.vil": "Village",
      "sk.addr": "Village address", "sk.addrHint": "The https address of the Village page.",
      "sk.bad": "Only an https address.",
      "sk.toVil": "Village view", "sk.toDash": "Dashboard view",
      "sk.noAddr": "Set the Village page's address first (https).", "sk.save": "Save",
      "sk.blank": "Blank? Its page may not open inside another page.", "sk.beside": "Open beside orOS",
      "sk.split": "Claude opens beside orOS: claude.ai does not open inside another page."
    },
    el: {
      "sk.head": "Ησυχία και εμφάνιση",
      "sk.quiet": "Ώρες ησυχίας", "sk.quietHint": "Χωρίς πρωινά νέα και χωρίς υπενθύμιση για παλιά θέματα αυτές τις ώρες. Σε αυτή τη συσκευή.",
      "sk.from": "Από", "sk.to": "Έως",
      "sk.still": "🍃 Ηρεμία", "sk.stillHint": "Καμία κίνηση στον Πίνακα και καμία λάμψη σε ό,τι είναι νέο.",
      "sk.view": "Προβολή", "sk.viewHint": "Ο Πίνακας ή η σελίδα του Χωριού στη θέση του. Σε αυτή τη συσκευή.",
      "sk.dash": "Πίνακας", "sk.vil": "Χωριό",
      "sk.addr": "Διεύθυνση του Χωριού", "sk.addrHint": "Η διεύθυνση https της σελίδας του Χωριού.",
      "sk.bad": "Μόνο διεύθυνση https.",
      "sk.toVil": "Προβολή Χωριού", "sk.toDash": "Προβολή Πίνακα",
      "sk.noAddr": "Βάλε πρώτα τη διεύθυνση της σελίδας του Χωριού (https).", "sk.save": "Αποθήκευση",
      "sk.blank": "Κενό; Η σελίδα του ίσως δεν ανοίγει μέσα σε άλλη σελίδα.", "sk.beside": "Άνοιξε δίπλα στο orOS",
      "sk.split": "Ο Claude ανοίγει δίπλα στο orOS: το claude.ai δεν ανοίγει μέσα σε άλλη σελίδα."
    }
  };
  var LANG = root.orosI18n ? root.orosI18n.lang() : (document.documentElement.lang === "el" ? "el" : "en");
  function t(k) { return (W[LANG] && W[LANG][k]) || W.en[k] || k; }

  // ---------- 3. State on this device ----------
  function read() { try { return clean(JSON.parse(localStorage.getItem(KEY) || "null")); } catch (e) { return clean(null); } }
  function write(s) { try { localStorage.setItem(KEY, JSON.stringify(clean(s))); return true; } catch (e) { return false; } }
  var state = visit(read(), Date.now());
  write(state);
  function get() { return state; }
  function set(patch) {
    Object.keys(patch).forEach(function (k) { state[k] = patch[k]; });
    state = clean(state);
    write(state);
    apply();
  }
  // Another tab of this device changed it.
  root.addEventListener("storage", function (e) { if (e && e.key === KEY) { var s = read(); s.prev = state.prev; state = s; apply(); } });
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // ---------- 4. P36: Claude beside orOS ----------
  function beside(u, side) {
    var url = splitUrl(u) || https(u);
    if (!url) return false;
    var r = sideRect(root.screen, side === "left" ? "left" : "right");
    try {
      root.open(url, "_blank", "popup=yes,noopener,noreferrer,left=" + r.left + ",top=" + r.top + ",width=" + r.width + ",height=" + r.height);
      return true;
    } catch (e) { return false; }
  }

  // ---------- 5. P35: the Village view ----------
  var frameBox = null, frameEl = null;
  function onMessage(e) {
    if (!frameEl || !e || e.source !== frameEl.contentWindow) return;
    if (e.origin !== originOf(state.village)) return;
    var x = takeSplit(e.data);
    if (x) beside(x.url, x.side);
  }
  root.addEventListener("message", onMessage);
  function villageBox() {
    var box = el("section", "sk-vil");
    box.setAttribute("aria-label", t("sk.vil"));
    if (!state.village) {
      box.appendChild(el("p", "more", t("sk.noAddr")));
      var row = el("div", "sk-addr");
      var inp = el("input", "vg-in");
      inp.type = "url"; inp.maxLength = 500; inp.placeholder = "https://";
      inp.setAttribute("aria-label", t("sk.addr"));
      var msg = el("div", "more");
      var go = el("button", "txt-btn", t("sk.save"));
      go.type = "button";
      go.addEventListener("click", function () {
        if (!https(inp.value)) { msg.textContent = t("sk.bad"); inp.focus(); return; }
        set({ village: inp.value.trim() });
      });
      row.appendChild(inp); row.appendChild(go);
      box.appendChild(row); box.appendChild(msg);
      return box;
    }
    var f = el("iframe", "sk-frame");
    f.title = t("sk.vil");
    f.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms");
    f.setAttribute("referrerpolicy", "no-referrer");
    f.setAttribute("loading", "eager");
    var origin = originOf(state.village);
    f.addEventListener("load", function () {
      try { f.contentWindow.postMessage(hello(), origin); } catch (e) {}
    });
    f.src = state.village;
    frameEl = f;
    box.appendChild(f);
    var foot = el("div", "sk-foot");
    foot.appendChild(el("span", "more", t("sk.blank")));
    var b = el("button", "txt-btn", t("sk.beside"));
    b.type = "button";
    b.addEventListener("click", function () { beside(state.village, "right"); });
    foot.appendChild(b);
    box.appendChild(foot);
    return box;
  }
  var viewBtn = null;
  function paintBtn() {
    if (!viewBtn) return;
    var v = state.view === "village", label = v ? t("sk.toDash") : t("sk.toVil");
    viewBtn.textContent = v ? "📊" : "🏘";
    viewBtn.setAttribute("aria-label", label);
    viewBtn.title = label;
    viewBtn.setAttribute("aria-pressed", v ? "true" : "false");
  }
  function apply() {
    var de = document.documentElement;
    de.classList.toggle("td-still", !!state.still);
    var main = document.getElementById("main");
    var want = state.view === "village";
    if (want && (!frameBox || frameBox.getAttribute("data-src") !== state.village)) {
      if (frameBox) frameBox.remove();
      frameEl = null;
      frameBox = villageBox();
      frameBox.setAttribute("data-src", state.village);
      if (main && main.parentNode) main.parentNode.insertBefore(frameBox, main.nextSibling);
    }
    if (!want && frameBox) { frameBox.remove(); frameBox = null; frameEl = null; }
    if (main) main.hidden = want;
    de.classList.toggle("td-village", want);
    paintBtn();
  }
  function header() {
    var setBtn = document.getElementById("set-btn");
    if (!setBtn || document.getElementById("view-btn")) return;
    viewBtn = el("button", "icon-btn sk-view");
    viewBtn.type = "button";
    viewBtn.id = "view-btn";
    viewBtn.addEventListener("click", function () { set({ view: state.view === "village" ? "dashboard" : "village" }); });
    setBtn.parentNode.insertBefore(viewBtn, setBtn);
  }

  // ---------- 6. P30 + P35: the settings rows ----------
  // check(label, hint, value, onChange) is the Dashboard's own row;
  // redraw repaints the cards (the glow follows stillness).
  function settings(pane, check, redraw) {
    function set2(o) { set(o); if (typeof redraw === "function") redraw(); }
    pane.appendChild(el("div", "set-sub", t("sk.head")));
    pane.appendChild(check(t("sk.quiet"), t("sk.quietHint"), state.quiet, function (v) { set2({ quiet: v }); }));
    var r = el("div", "set-row sk-times");
    [["from", "sk.from"], ["to", "sk.to"]].forEach(function (p) {
      var lab = el("label", "", t(p[1]) + " ");
      var inp = el("input");
      inp.type = "time"; inp.value = state[p[0]]; inp.step = 300;
      inp.addEventListener("change", function () { if (hm(inp.value) >= 0) { var o = {}; o[p[0]] = inp.value; set2(o); } });
      lab.appendChild(inp);
      r.appendChild(lab);
    });
    pane.appendChild(r);
    pane.appendChild(check(t("sk.still"), t("sk.stillHint"), state.still, function (v) { set2({ still: v }); }));
    var vr = el("div", "set-row");
    var vl = el("label");
    vl.htmlFor = "sk-view";
    vl.appendChild(document.createTextNode(t("sk.view")));
    vl.appendChild(el("span", "hint", t("sk.viewHint")));
    var sel = el("select");
    sel.id = "sk-view";
    [["dashboard", "sk.dash"], ["village", "sk.vil"]].forEach(function (o) {
      var op = el("option", "", t(o[1]));
      op.value = o[0];
      if (state.view === o[0]) op.selected = true;
      sel.appendChild(op);
    });
    sel.addEventListener("change", function () { set({ view: sel.value }); });
    vr.appendChild(vl); vr.appendChild(sel);
    pane.appendChild(vr);
    var ar = el("div", "set-row sk-addr-row");
    var al = el("label");
    al.htmlFor = "sk-addr";
    al.appendChild(document.createTextNode(t("sk.addr")));
    var hint = el("span", "hint", t("sk.addrHint"));
    al.appendChild(hint);
    var ai = el("input");
    ai.id = "sk-addr"; ai.type = "url"; ai.maxLength = 500; ai.placeholder = "https://"; ai.value = state.village;
    ai.addEventListener("change", function () {
      var v = ai.value.trim();
      if (v && !https(v)) { hint.textContent = t("sk.bad"); return; }
      hint.textContent = t("sk.addrHint");
      set({ village: v });
    });
    ar.appendChild(al); ar.appendChild(ai);
    pane.appendChild(ar);
  }

  function boot() { header(); apply(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  root.OrosTodaySkin = {
    VERSION: VERSION, core: core, get: get, set: set, settings: settings, beside: beside, t: t,
    quiet: function () { return quietNow(state, new Date()); },
    still: function () { return !!state.still; },
    isNew: function (ms, ymd) { return !state.still && isNew(state, ms, ymd); },
    morningDue: function () { return morningDue(state, new Date()); },
    morningSeen: function () { set({ morning: ymdOf(Date.now()) }); }
  };
})(typeof window !== "undefined" ? window : globalThis);
