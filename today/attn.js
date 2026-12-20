// ============================================================
// orOS Πίνακας W1a — «Προσοχή» and the feed folder (Today app side)
// ------------------------------------------------------------
// Draws the attention widget and the feed-folder widget; the logic is
// today/signal.js (OrosSignal, contract v1). today/today.js calls
//   OrosTodayAttn.widget(it, ctx), .feedsWidget(it, ctx),
//   .settings(body, ctx), .refreshFeeds(force)
// with ctx = { t, el, shellOf, iconFor, host, toast, render, res }.
//   - every text goes through textContent; the only markup is the
//     app's own static SVG
//   - an outside link opens in a new tab with noopener,noreferrer;
//     an orOS row opens its app (host.open), nothing is written
//   - device-local state "oros-today-attn" (R10, never synced):
//     privacy areas, «Κρύψε τα ποσά», the feed folder, web feeds;
//     W5: snoozes / «ξέρω» and muted sources live in the shell's
//     synced "today" slice (host.attn / host.setAttn, BR-TODAY-26)
//     and follow the person to every device
//   - the feed folder is read from the orOS disk (parent orosFS):
//     <folder>/*.json, one file per producer, at most 50 files, each
//     at most 512 KB, when Πίνακας opens and every 5 minutes after
//   - W3: feeds from a web address (https, the person's choice, at
//     most 10): read with fetch (no cookies, no referrer, the
//     browser's cache revalidates with ETag), every 5/15/30/60
//     minutes while Πίνακας shows, kept in memory only; and the
//     sites' attention lists (today/ext.js, orOS Connect digest)
// Exposed as window.OrosTodayAttn.
// ============================================================
(function () {
  "use strict";
  var S = window.OrosSignal;
  if (!S) return;

  var KEY = "oros-today-attn";
  var FEED_EVERY_MS = 5 * 60 * 1000;
  var FEED_FILES_MAX = 50;
  var LEVEL_HEAD = { now: "a.now", soon: "a.soon", deadline: "a.deadline", fyi: "a.fyi" };

  function parentWin() {
    try { return (window.parent && window.parent !== window) ? window.parent : null; } catch (e) { return null; }
  }
  // Snoozes, «ξέρω» and mutes live in the shell's synced "today" slice
  // (W5, BR-TODAY-26), so they follow the person to every device; the
  // rest (areas, privacy, web feeds) stays on this device. Since W14
  // (BR-TODAY-35) the feed folder is the slice's `feed` too: set once,
  // read on every device; a device's own older choice is handed over
  // once when no device has set one yet.
  // The first time, what this device had is handed over once.
  var MOVED_KEY = "oros-today-attn-moved";
  function hostAttn() {
    var p = parentWin();
    try { var h = p && p.orosToday; return h && typeof h.attn === "function" && typeof h.setAttn === "function" ? h : null; } catch (e) { return null; }
  }
  function hostFeed() {
    var p = parentWin();
    try { var h = p && p.orosToday; return h && typeof h.settings === "function" && typeof h.setSetting === "function" ? h : null; } catch (e) { return null; }
  }
  // The synced folder (string), or null when the shell has none to give.
  function syncedFolder() {
    var H = hostFeed();
    if (!H) return null;
    try { var f = H.settings().feed; return f && f.m > 0 && typeof f.v === "string" ? f.v : null; } catch (e) { return null; }
  }
  function setSyncedFolder(v) {
    var H = hostFeed();
    if (!H) return false;
    try { return H.setSetting("feed", v) !== false; } catch (e) { return false; }
  }
  // Before each read: what another device set wins over this device's copy.
  function followFolder() {
    var f = syncedFolder();
    if (f === null) {
      if (state.folder && setSyncedFolder(state.folder)) return;   // hand over once
      return;
    }
    if (f !== state.folder) { state = S.setFolder(state, f); writeLocal(state); }
  }
  function readLocal() {
    try { return S.normState(JSON.parse(localStorage.getItem(KEY))); } catch (e) { return S.normState(null); }
  }
  function writeLocal(st) {
    try { localStorage.setItem(KEY, JSON.stringify(S.normState(st))); return true; } catch (e) { return false; }
  }
  function load() {
    var st = readLocal(), H = hostAttn();
    if (!H) return st;
    try {
      var a = H.attn();
      if (localStorage.getItem(MOVED_KEY) !== "1") {
        var s = {}, mute = {};
        Object.keys(a.s).forEach(function (k) { s[k] = a.s[k]; });
        Object.keys(st.s).forEach(function (k) { if (!s[k]) s[k] = st.s[k]; });
        Object.keys(a.mute).concat(Object.keys(st.mute)).forEach(function (k) { mute[k] = 1; });
        if (H.setAttn(s, mute)) {
          st.s = {}; st.mute = {};
          if (writeLocal(st)) localStorage.setItem(MOVED_KEY, "1");
          a = H.attn();
        }
      }
      st.s = a.s; st.mute = a.mute;
      return S.normState(st);
    } catch (e) { return st; }
  }
  function save(st) {
    var n = S.normState(st), H = hostAttn();
    if (!H || localStorage.getItem(MOVED_KEY) !== "1") return writeLocal(n);
    var ok = false;
    try { ok = H.setAttn(n.s, n.mute); } catch (e) {}
    var local = S.normState(n);
    local.s = {}; local.mute = {};
    return writeLocal(local) && ok;
  }
  var state = load();
  var shownOpen = {};                    // session: which item's «Γιατί» is open
  var showFolded = false, showForgot = false;

  // ---------- Feed folder ----------
  var feeds = { folder: "", at: 0, list: [], busy: null };
  function fsApi() {
    var p = parentWin();
    try { var f = p && p.orosFS; return f && typeof f.ls === "function" && typeof f.readText === "function" ? f : null; } catch (e) { return null; }
  }
  // → Promise; ctx.render() is called when something new was read.
  function refreshFeeds(force, onDone) {
    followFolder();
    var folder = state.folder, F = fsApi();
    if (!folder || !F) { feeds = { folder: folder, at: Date.now(), list: [], busy: null, none: !F }; return Promise.resolve(false); }
    if (feeds.busy) return feeds.busy;
    if (!force && feeds.folder === folder && Date.now() - feeds.at < FEED_EVERY_MS) return Promise.resolve(false);
    var dir = "/internal/" + folder;
    feeds.busy = Promise.resolve().then(function () { return F.ls(dir); }).then(function (list) {
      var files = (list || []).filter(function (e) { return e && !e.dir && /\.json$/i.test(e.name || "") && e.name.charAt(0) !== "."; }).slice(0, FEED_FILES_MAX);
      return files.reduce(function (pr, e) {
        return pr.then(function (out) {
          var path = dir + "/" + e.name;
          var stat = typeof F.stat === "function" ? Promise.resolve().then(function () { return F.stat(path); }).catch(function () { return null; }) : Promise.resolve(null);
          return stat.then(function (st) {
            if (st && st.size > S.FEED_MAX_BYTES) { out.push({ file: e.name, feed: { ok: false, err: "size" } }); return out; }
            return Promise.resolve().then(function () { return F.readText(path); }).then(function (txt) {
              out.push({ file: e.name, feed: S.parseFeed(String(txt || "")) });
              return out;
            }, function () { out.push({ file: e.name, feed: { ok: false, err: "read" } }); return out; });
          });
        });
      }, Promise.resolve([]));
    }, function () { return null; }).then(function (out) {
      feeds = { folder: folder, at: Date.now(), list: out || [], busy: null, missing: out === null };
      if (onDone) onDone();
      return true;
    }, function () { feeds.busy = null; return false; });
    return feeds.busy;
  }
  // ---------- Feeds from a web address (W3) ----------
  var web = {};                        // url → { at, feed | err, code, busy }
  var WEB_TIMEOUT_MS = 20000;
  function readUrl(u) {
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, WEB_TIMEOUT_MS) : 0;
    return fetch(u, { credentials: "omit", cache: "no-cache", redirect: "follow", referrerPolicy: "no-referrer", mode: "cors",
                      headers: { Accept: "application/json" }, signal: ctl ? ctl.signal : undefined })
      .then(function (r) {
        if (!r.ok) return { ok: false, err: "http", code: r.status };
        if (r.url && !S.normFeedUrl(r.url)) return { ok: false, err: "http", code: 0 };
        var len = Number(r.headers.get("content-length"));
        if (len > S.FEED_MAX_BYTES) return { ok: false, err: "size" };
        return r.text().then(function (txt) { return S.parseFeed(String(txt || "")); });
      })
      .then(function (f) { clearTimeout(timer); return f; }, function () { clearTimeout(timer); return { ok: false, err: "net" }; });
  }
  // force: Refresh (each address at most once a minute).
  function refreshUrls(force, onDone) {
    if (typeof fetch !== "function") return Promise.resolve(false);
    var now = Date.now(), jobs = [];
    var keep = {};
    state.urls.forEach(function (x) {
      keep[x.u] = 1;
      var w = web[x.u] || {};
      if (w.busy) return;
      var due = force ? !(w.at > 0) || now - w.at >= 60000 : S.urlDue(w.at, x.e, now);
      if (!due) return;
      w.busy = true;
      web[x.u] = w;
      jobs.push(readUrl(x.u).then(function (f) {
        web[x.u] = { at: Date.now(), feed: f.ok ? f : (w.feed || null), err: f.ok ? "" : f.err, code: f.code || 0 };
      }));
    });
    Object.keys(web).forEach(function (u) { if (!keep[u]) delete web[u]; });
    if (!jobs.length) return Promise.resolve(false);
    return Promise.all(jobs).then(function () { if (onDone) onDone(); return true; });
  }
  function feedItems(ctx) {
    var out = feeds.list.filter(function (x) { return x.feed && x.feed.ok; }).map(function (x) { return x.feed.items; });
    state.urls.forEach(function (x) { var w = web[x.u]; if (w && w.feed && w.feed.ok) out.push(w.feed.items); });
    var E = window.OrosTodayExt;
    if (E && ctx) { try { out = out.concat(E.signals(ctx)); } catch (e) {} }
    return out;
  }

  // ---------- Formatting ----------
  function money(ctx, a) {
    if (!a) return "";
    if (state.hide) return "•••";
    try {
      return a.currency ? new Intl.NumberFormat(ctx.locale(), { style: "currency", currency: a.currency }).format(a.value)
                        : new Intl.NumberFormat(ctx.locale(), { maximumFractionDigits: 2 }).format(a.value);
    } catch (e) { return String(a.value) + (a.currency ? " " + a.currency : ""); }
  }
  function dueText(ctx, due, today) {
    if (!due) return "";
    var day = S.dueDay(due);
    var tm = due.length > 10 ? (function () {
      try { return new Date(Date.parse(due)).toLocaleTimeString(ctx.locale(), { hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; }
    })() : "";
    var d;
    if (day === today) d = ctx.t("today");
    else {
      try { d = new Date(Date.parse(day + "T12:00:00")).toLocaleDateString(ctx.locale(), { weekday: "short", day: "numeric", month: "short" }); }
      catch (e) { d = day; }
    }
    return tm ? d + " " + tm : d;
  }
  function when(ctx, iso) {
    try { return new Date(Date.parse(iso)).toLocaleString(ctx.locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }
    catch (e) { return iso; }
  }
  function button(ctx, cls, text, onClick) {
    var b = ctx.el("button", cls, text);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }

  // ---------- Opening an item ----------
  function openItem(ctx, s) {
    var a = s.action;
    if (a && a.kind === "app") { var H = ctx.host(); if (H) H.open(a.app, a.target); return; }
    var url = a && a.kind === "url" ? a.url : s.link;
    if (url) { try { window.open(url, "_blank", "noopener,noreferrer"); } catch (e) {} }
  }

  // ---------- «Προσοχή» ----------
  // Πίνακας W6 (BR-TODAY-27): orOS's own rows carry the actions their
  // app offers (agg.js ACTS, already cleaned): the first is a button on
  // the line, all of them in «⋯». Each app does the work itself.
  var rowActs = {};
  // Πίνακας W19 (BR-TODAY-46): the keys x (known) and s (tomorrow) of
  // each line drawn, by its key.
  var keyActs = {};
  function actsFrom(res) {
    var map = {}, g = res && res.groups || {};
    function one(r) {
      if (!r || !Array.isArray(r.acts) || !r.acts.length || typeof r.app !== "string") return;
      var rid = String(r.id == null ? "" : r.id).replace(/[^A-Za-z0-9._:-]/g, "_").slice(0, 60);
      if (rid) map[r.app + ":" + rid] = r.acts.filter(function (a) { return a && a.k !== "open"; });
    }
    (g.overdue || []).forEach(one);
    (g.today || []).forEach(one);
    (g.soon || []).forEach(function (d) { (d && d.rows || []).forEach(one); });
    return map;
  }
  // Πίνακας W21 (BR-TODAY-48): the tasks Today can tick (the app does it,
  // through its own receiver), by the same key as rowActs.
  function doneFrom(res) {
    var map = {}, g = res && res.groups || {};
    function one(r) {
      if (!r || !r.done || r.kind !== "task" || typeof r.app !== "string") return;
      var rid = String(r.id == null ? "" : r.id).replace(/[^A-Za-z0-9._:-]/g, "_").slice(0, 60);
      if (rid) map[r.app + ":" + rid] = { app: r.app, done: r.done };
    }
    (g.overdue || []).forEach(one);
    (g.today || []).forEach(one);
    return map;
  }
  var rowDone = {};
  // W21: on a touch screen a line swipes: right = done (a task Today can
  // tick) or «Το ξέρω», left = «Αύριο». Past SWIPE_PX it acts; less springs
  // back. Mouse and pen are left alone; the page still scrolls up and down.
  var SWIPE_PX = 80;
  function swipe(li, onRight, onLeft, labels) {
    var x0 = 0, y0 = 0, dx = 0, on = false, moved = false, id = null, swiped = 0;
    // the click that follows a swipe does not open the line
    li.addEventListener("click", function (ev) { if (Date.now() - swiped < 500) { ev.stopPropagation(); ev.preventDefault(); } }, true);
    function reset() { li.style.transform = ""; li.classList.remove("swiping", "sw-r", "sw-l"); li.removeAttribute("data-swipe"); on = false; id = null; }
    li.addEventListener("pointerdown", function (e) {
      if (e.pointerType !== "touch" || e.target.closest(".attn-det, .attn-more, .attn-act")) return;
      x0 = e.clientX; y0 = e.clientY; dx = 0; on = true; moved = false; id = e.pointerId;
    });
    li.addEventListener("pointermove", function (e) {
      if (!on || e.pointerId !== id) return;
      var mx = e.clientX - x0, my = e.clientY - y0;
      if (!moved) {
        if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { reset(); return; }   // a scroll
        if (Math.abs(mx) < 10) return;
        moved = true;
        try { li.setPointerCapture(id); } catch (err) {}
        li.classList.add("swiping");
      }
      dx = mx;
      li.style.transform = "translateX(" + Math.max(-140, Math.min(140, dx)) + "px)";
      li.classList.toggle("sw-r", dx > 0);
      li.classList.toggle("sw-l", dx < 0);
      li.setAttribute("data-swipe", dx > 0 ? labels.r : labels.l);
    });
    function end(e) {
      if (!on || (e && e.pointerId !== id)) return;
      var d = dx, was = moved;
      reset();
      if (!was) return;
      swiped = Date.now();
      if (d >= SWIPE_PX) onRight();
      else if (d <= -SWIPE_PX) onLeft();
    }
    li.addEventListener("pointerup", end);
    li.addEventListener("pointercancel", function () { reset(); });
  }
  function runAct(ctx, a) {
    var H = ctx.host();
    if (H && typeof H.act === "function") H.act(a);
  }
  var GROUP_MIN = 3, openSrc = {};       // session: which source groups are open
  function srcGroup(ctx, level, src, items, today) {
    var li = ctx.el("li", "row attn-src");
    var k = level + "|" + src, open = !!openSrc[k];
    var b = ctx.el("button", "open attn-src-btn");
    b.type = "button";
    b.setAttribute("aria-expanded", open ? "true" : "false");
    var chev = ctx.el("span", "attn-chev", open ? "▾" : "▸");
    chev.setAttribute("aria-hidden", "true");
    b.appendChild(chev);
    var tx = ctx.el("span", "txt");
    tx.appendChild(ctx.el("span", "r-title", src + " · " + items.length));
    tx.appendChild(ctx.el("span", "r-meta", items[0].title));
    b.appendChild(tx);
    li.appendChild(b);
    var inner = ctx.el("ul", "rows attn-src-list");
    inner.hidden = !open;
    items.forEach(function (s) { inner.appendChild(itemEl(ctx, s, today)); });
    li.appendChild(inner);
    b.addEventListener("click", function () {
      var o = inner.hidden;
      inner.hidden = !o;
      if (o) openSrc[k] = 1; else delete openSrc[k];
      b.setAttribute("aria-expanded", o ? "true" : "false");
      chev.textContent = o ? "▾" : "▸";
    });
    return li;
  }
  function itemEl(ctx, s, today) {
    var li = ctx.el("li", "row attn-row lv-" + s.level);
    var b = ctx.el("button", "open");
    b.type = "button";
    if (s.app) b.appendChild(ctx.iconFor(s.app));
    else { var dot = ctx.el("span", "ico attn-dot"); dot.setAttribute("aria-hidden", "true"); b.appendChild(dot); }
    var tx = ctx.el("span", "txt");
    tx.appendChild(ctx.el("span", "r-title", s.title));
    var meta = ctx.el("span", "r-meta");
    var bits = [s.source];
    var dt = dueText(ctx, s.due, today);
    if (dt) bits.push(dt);
    if (s.amount) bits.push(money(ctx, s.amount));
    meta.textContent = bits.join(" · ");
    tx.appendChild(meta);
    b.appendChild(tx);
    var canOpen = (s.action && (s.action.kind === "app" || s.action.kind === "url")) || s.link;
    if (canOpen) b.addEventListener("click", function () { openItem(ctx, s); });
    else b.disabled = true;
    li.appendChild(b);
    var acts0 = s.producer === "oros" && rowActs[s.id] ? rowActs[s.id] : [];
    if (acts0.length) {
      var qa = button(ctx, "top-act attn-act", ctx.t("act." + acts0[0].k), function () { runAct(ctx, acts0[0]); });
      qa.setAttribute("aria-label", ctx.t("act." + acts0[0].k) + ": " + s.title);
      li.appendChild(qa);
    }
    var more = ctx.el("button", "ask attn-more");
    more.type = "button";
    more.textContent = "⋯";
    more.title = ctx.t("a.menu");
    more.setAttribute("aria-label", ctx.t("a.menuOf", { t: s.title }));
    var open = !!shownOpen[s.key];
    more.setAttribute("aria-expanded", open ? "true" : "false");
    li.appendChild(more);
    var box = ctx.el("div", "det attn-det");
    box.hidden = !open;
    if (s.why) {
      var w = ctx.el("div", "attn-why");
      w.appendChild(ctx.el("strong", "", ctx.t("a.why") + " "));
      w.appendChild(document.createTextNode(s.why));
      box.appendChild(w);
    }
    var acts = ctx.el("div", "det-acts");
    if (s.action && s.action.kind !== "app") acts.appendChild(button(ctx, "det-act", s.action.label, function () { openItem(ctx, s); }));
    acts0.forEach(function (a) { acts.appendChild(button(ctx, "det-act", ctx.t("act." + a.k), function () { runAct(ctx, a); })); });
    function done(st, msg) { state = st; if (!save(state)) ctx.toast(ctx.t("s.fail")); else ctx.toast(msg); ctx.render(); }
    li.setAttribute("data-k", s.key);
    keyActs[s.key] = {
      x: function () { done(S.snooze(state, s, "change", today), ctx.t("a.hidKnown")); },
      s: function () { done(S.snooze(state, s, "tomorrow", today), ctx.t("a.hidTomorrow")); }
    };
    var tick = s.producer === "oros" ? rowDone[s.id] : null;
    swipe(li, function () {
      var H = ctx.host();
      if (tick && H && typeof H.done === "function") H.done(tick.app, tick.done);
      else keyActs[s.key].x();
    }, function () { keyActs[s.key].s(); }, { r: ctx.t(tick ? "sw.done" : "a.known"), l: ctx.t("a.tomorrow") });
    acts.appendChild(button(ctx, "det-act", ctx.t("a.tomorrow"), function () { done(S.snooze(state, s, "tomorrow", today), ctx.t("a.hidTomorrow")); }));
    acts.appendChild(button(ctx, "det-act", ctx.t("a.monday"), function () { done(S.snooze(state, s, "monday", today), ctx.t("a.hidMonday")); }));
    acts.appendChild(button(ctx, "det-act", ctx.t("a.known"), function () { done(S.snooze(state, s, "change", today), ctx.t("a.hidKnown")); }));
    acts.appendChild(button(ctx, "det-act", ctx.t("a.notMe", { s: s.source }), function () { done(S.mute(state, s.source, true), ctx.t("a.muted", { s: s.source })); }));
    box.appendChild(acts);
    li.appendChild(box);
    more.addEventListener("click", function () {
      var o = box.hidden;
      box.hidden = !o;
      more.setAttribute("aria-expanded", o ? "true" : "false");
      if (o) shownOpen[s.key] = 1; else delete shownOpen[s.key];
    });
    return li;
  }

  // Πίνακας W22 (BR-TODAY-37): a tab keeps the signals of its areas.
  function inTab(ctx, lists, tab) {
    tab = tab || ctx.tab;
    if (!tab || tab === "all" || typeof ctx.inTab !== "function") return lists;
    return lists.map(function (l) { return (l || []).filter(function (s) { return ctx.inTab(s && s.area, tab); }); });
  }
  // How many signals each tab holds (the tab bar's counts): what the
  // tab's Attention would list, snoozed, muted and closed areas left out.
  function counts(ctx) {
    var res = ctx.res;
    if (!res || !S) return null;
    var own = S.fromRows(res, { late1: "", lateN: "", today: "", soon: "", open: "" });
    var lists = [own].concat(feedItems(ctx));
    var st = S.prune(load(), res.today), out = {};
    ["all", "money", "work", "shop", "life"].forEach(function (id) {
      out[id] = S.rank(inTab(ctx, lists, id), st, res.today).total;
    });
    return out;
  }

  // Πίνακας W20 (BR-TODAY-47): how many lines of Needs you are «Τώρα»
  // (every tab, snoozed and muted left out) for the headline.
  function nowCount(ctx) {
    var res = ctx.res;
    if (!res || !S) return 0;
    var own = S.fromRows(res, { late1: "", lateN: "", today: "", soon: "", open: "" });
    return S.rank([own].concat(feedItems(ctx)), S.prune(load(), res.today), res.today).now.length;
  }

  // Πίνακας 11 + 14 (BR-TODAY-49): the orOS tasks this tab's Needs you
  // holds (snoozed ones too: they were dealt with here), so Overdue,
  // Today and Coming up leave them out. A closed area or a muted source
  // is not covered: those tasks stay in their lists.
  function covered(ctx) {
    var res = ctx.res, out = {};
    if (!res || !S) return out;
    var st = S.normState(load());
    inTab(ctx, [S.fromRows(res, { late1: "", lateN: "", today: "", soon: "", open: "" })])[0].forEach(function (s) {
      if (s.area && !S.areaOn(st, s.area)) return;
      if (st.mute[s.source]) return;
      out[s.id] = 1;
    });
    return out;
  }

  // W18: names of the sources (sites, feed files, web addresses) whose
  // last read is older than a day, each with its time.
  function staleSources(ctx) {
    var out = [], now = Date.now(), X = window.OrosTodayExt, DAY = 864e5;
    if (X && typeof X.staleSites === "function") X.staleSites(ctx).forEach(function (s) { out.push(s.site + " (" + X.when(ctx, s.m) + ")"); });
    feeds.list.forEach(function (x) {
      if (x.feed && x.feed.ok && S.stale(x.feed, now, "file", DAY / 1000)) out.push(x.feed.name + " (" + when(ctx, x.feed.updated) + ")");
    });
    Object.keys(web).forEach(function (u) {
      var f = web[u] && web[u].feed;
      if (f && f.ok && S.stale(f, now, "url", DAY / 1000)) out.push(f.name + " (" + when(ctx, f.updated) + ")");
    });
    return out;
  }

  function widget(it, ctx) {
    var res = ctx.res, today = res.today;
    var own = S.fromRows(res, {
      late1: ctx.t("late1"), lateN: ctx.t("lateN", { n: "{n}" }), today: ctx.t("a.dueToday"),
      soon: ctx.t("a.dueSoon"), open: ctx.t("act.open")
    });
    state = S.prune(load(), today);
    rowActs = actsFrom(res);
    keyActs = {};
    rowDone = doneFrom(res);
    var r = S.rank(inTab(ctx, [own].concat(feedItems(ctx))), state, today);
    var box = ctx.shellOf(it);
    box.className += " group attn";
    var head = ctx.el("div", "group-head attn-head");
    head.appendChild(ctx.el("span", "", ctx.t("w.attn")));
    head.appendChild(ctx.el("span", "count", String(r.total)));
    var sp = ctx.el("span", "attn-sp");
    head.appendChild(sp);
    var hide = button(ctx, "det-act attn-hide", state.hide ? ctx.t("a.showAmounts") : ctx.t("a.hideAmounts"), function () {
      state = S.setHide(state, !state.hide);
      save(state);
      ctx.render();
    });
    hide.setAttribute("aria-pressed", state.hide ? "true" : "false");
    head.appendChild(hide);
    box.appendChild(head);
    if (!r.total) box.appendChild(ctx.el("div", "more", ctx.t("a.none")));
    // Πίνακας W23 (BR-TODAY-38): the simple view lists at most ctx.max
    // lines, the most urgent first, then one button for the rest.
    var budget = ctx.max > 0 ? ctx.max : Infinity, cut = 0;
    function cap(list) {
      if (budget === Infinity) return list;
      var keep = list.slice(0, Math.max(0, budget));
      cut += list.length - keep.length;
      budget -= keep.length;
      return keep;
    }
    function section(level, list, extra) {
      list = cap(list);
      if (budget !== Infinity) extra = null;
      if (!list.length && !extra) return;
      box.appendChild(ctx.el("div", "day-head attn-lv lv-" + level, ctx.t(LEVEL_HEAD[level])));
      var ul = ctx.el("ul", "rows");
      // Πίνακας item 18 (BR-TODAY-52): GROUP_MIN or more lines from one
      // source fold under one line «Waymark · 6» at the first one's place.
      // orOS's own tasks stay one per line (each is something to do).
      var per = {}, done = {};
      list.forEach(function (s) { if (s.producer !== "oros") per[s.source] = (per[s.source] || 0) + 1; });
      list.forEach(function (s) {
        if (s.producer === "oros" || per[s.source] < GROUP_MIN) { ul.appendChild(itemEl(ctx, s, today)); return; }
        if (done[s.source]) return;
        done[s.source] = 1;
        ul.appendChild(srcGroup(ctx, level, s.source, list.filter(function (x) { return x.source === s.source; }), today));
      });
      box.appendChild(ul);
      if (extra) box.appendChild(extra);
    }
    var foldBtn = null;
    if (r.folded.length) {
      var foldList = ctx.el("ul", "rows");
      r.folded.forEach(function (s) { foldList.appendChild(itemEl(ctx, s, today)); });
      foldList.hidden = !showFolded;
      foldBtn = ctx.el("div", "attn-fold");
      var fb = button(ctx, "det-act", ctx.t(showFolded ? "a.foldHide" : "a.foldShow", { n: r.folded.length }), function () {
        showFolded = !showFolded;
        foldList.hidden = !showFolded;
        fb.textContent = ctx.t(showFolded ? "a.foldHide" : "a.foldShow", { n: r.folded.length });
        fb.setAttribute("aria-expanded", showFolded ? "true" : "false");
      });
      fb.setAttribute("aria-expanded", showFolded ? "true" : "false");
      foldBtn.appendChild(fb);
      foldBtn.appendChild(foldList);
    }
    section("now", r.now, foldBtn);
    if (!ctx.focus) ["soon", "deadline", "fyi"].forEach(function (lv) {
      section(lv, r.rest.filter(function (s) { return s.level === lv; }));
    });
    if (budget !== Infinity) {
      cut += r.folded.length + r.forgotten.length;
      if (cut && typeof ctx.showAll === "function") {
        var mw = ctx.el("div", "attn-fold attn-cut");
        mw.appendChild(button(ctx, "det-act", ctx.t("a.cutN", { n: cut }), function () { ctx.showAll(); }));
        box.appendChild(mw);
      }
    }
    // «Ξεχασμένα» (W4b): folded under one button, after the rest.
    if (r.forgotten.length && !ctx.focus && budget === Infinity) {
      box.appendChild(ctx.el("div", "day-head attn-lv lv-forgot", ctx.t("a.forgot")));
      var fl = ctx.el("ul", "rows");
      r.forgotten.forEach(function (s) { fl.appendChild(itemEl(ctx, s, today)); });
      fl.hidden = !showForgot;
      var fw = ctx.el("div", "attn-fold");
      var fgb = button(ctx, "det-act", ctx.t("a.forgotN", { n: r.forgotten.length }), function () {
        showForgot = !showForgot;
        fl.hidden = !showForgot;
        fgb.setAttribute("aria-expanded", showForgot ? "true" : "false");
      });
      fgb.setAttribute("aria-expanded", showForgot ? "true" : "false");
      fw.appendChild(fgb);
      fw.appendChild(fl);
      box.appendChild(fw);
    }
    if (r.hidden || r.off) {
      var foot = ctx.el("div", "more attn-foot");
      var bits = [];
      if (r.hidden) bits.push(ctx.t("a.hidden", { n: r.hidden }));
      if (r.off) bits.push(ctx.t("a.off", { n: r.off }));
      foot.appendChild(document.createTextNode(bits.join(" · ") + " "));
      if (r.hidden) foot.appendChild(button(ctx, "det-act", ctx.t("a.showAll"), function () {
        var n = S.normState(state);
        n.s = {};
        n.mute = {};
        state = n;
        save(state);
        ctx.render();
      }));
      box.appendChild(foot);
    }
    // Πίνακας W18 (BR-TODAY-45): sources not read for over a day are
    // named under the list, with one Refresh (their lines may be old).
    var old = staleSources(ctx);
    if (old.length) {
      var sw = ctx.el("div", "attn-stale");
      sw.appendChild(ctx.el("span", "more late", ctx.t("a.stale", { l: old.join(", ") })));
      var X = window.OrosTodayExt;
      if (X && typeof X.refreshBtn === "function") sw.appendChild(X.refreshBtn(ctx));
      box.appendChild(sw);
    }
    return box;
  }

  // A site's «signals» widget (W3): its items with the same snoozes,
  // «ξέρω» and mutes as «Προσοχή» (one key), most urgent first.
  function rows(ctx, list) {
    var today = ctx.res ? ctx.res.today : "";
    state = S.prune(load(), today);
    var r = S.rank([list], state, today);
    var all = r.now.concat(r.folded, r.rest, r.forgotten);
    if (!all.length) return null;
    var ul = ctx.el("ul", "rows");
    all.forEach(function (s) { ul.appendChild(itemEl(ctx, s, today)); });
    return ul;
  }

  // ---------- Feed folder widget ----------
  var ERR = { size: "f.eSize", json: "f.eJson", shape: "f.eShape", version: "f.eVersion", producer: "f.eProducer", updated: "f.eUpdated", read: "f.eRead" };
  function folderForm(ctx, onSaved) {
    var form = ctx.el("form", "attn-folder");
    var uid = "af" + Math.random().toString(36).slice(2, 8);
    var lab = ctx.el("label", "", ctx.t("f.folder"));
    lab.htmlFor = uid;
    var inp = ctx.el("input");
    inp.id = uid;
    inp.type = "text";
    inp.value = state.folder;
    inp.placeholder = "Claude/…/attention";
    inp.setAttribute("autocomplete", "off");
    inp.setAttribute("spellcheck", "false");
    var ok = ctx.el("button", "det-act", ctx.t("f.save"));
    ok.type = "submit";
    form.appendChild(lab);
    form.appendChild(inp);
    form.appendChild(ok);
    form.appendChild(ctx.el("span", "hint", ctx.t("f.hint")));
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var v = S.normFolder(inp.value);
      if (inp.value.trim() && !v) { ctx.toast(ctx.t("f.bad")); return; }
      state = S.setFolder(state, v);
      save(state);
      setSyncedFolder(state.folder);
      refreshFeeds(true, ctx.render);
      if (onSaved) onSaved();
      ctx.render();
    });
    return form;
  }
  // noForm (item 19): the card lists the addresses; adding is in Settings.
  function urlSection(ctx, noForm) {
    var sec = ctx.el("div", "attn-urls");
    sec.appendChild(ctx.el("div", "day-head", ctx.t("u.title")));
    var now = Date.now();
    if (!state.urls.length) sec.appendChild(ctx.el("div", "more", ctx.t("u.none")));
    var ul = ctx.el("ul", "rows");
    state.urls.forEach(function (x) {
      var w = web[x.u] || {};
      var li = ctx.el("li", "row");
      var tx = ctx.el("div", "txt feed-txt");
      var f = w.feed && w.feed.ok ? w.feed : null;
      tx.appendChild(ctx.el("span", "r-title", f ? f.name : x.u));
      var bits = [];
      if (f) {
        var st = S.stale(f, now, "url");
        bits.push(ctx.t(st ? "f.stale" : "f.fresh", { w: when(ctx, f.updated) }), ctx.t("f.items", { n: f.items.length }));
      }
      if (w.err) bits.push(ctx.t("f.unread") + ": " + (w.err === "net" ? ctx.t("u.eNet") : w.err === "http" ? ctx.t("u.eHttp", { c: w.code || "?" }) : ctx.t(ERR[w.err] || "f.eShape")));
      else if (!f) bits.push(ctx.t("u.wait"));
      bits.push(ctx.t("u.min", { n: x.e }));
      var late = w.err || (f && S.stale(f, now, "url"));
      tx.appendChild(ctx.el("span", "r-meta" + (late ? " late" : ""), bits.join(" · ")));
      if (f) tx.appendChild(ctx.el("span", "r-meta attn-path", x.u));
      li.appendChild(tx);
      var del = button(ctx, "ask", "×", function () {
        state = S.dropUrl(state, x.u);
        save(state);
        delete web[x.u];
        ctx.render();
      });
      del.setAttribute("aria-label", ctx.t("u.del", { u: x.u }));
      del.title = ctx.t("u.del", { u: x.u });
      li.appendChild(del);
      ul.appendChild(li);
    });
    sec.appendChild(ul);
    if (noForm) return sec;
    var form = ctx.el("form", "attn-folder attn-url");
    var uid = "au" + Math.random().toString(36).slice(2, 8);
    var lab = ctx.el("label", "", ctx.t("u.addr"));
    lab.htmlFor = uid;
    var inp = ctx.el("input");
    inp.id = uid;
    inp.type = "url";
    inp.placeholder = "https://…/attention.json";
    inp.setAttribute("autocomplete", "off");
    inp.setAttribute("spellcheck", "false");
    var sel = ctx.el("select");
    sel.setAttribute("aria-label", ctx.t("u.every"));
    S.URL_EVERY.forEach(function (m) {
      var o = ctx.el("option", "", ctx.t("u.min", { n: m }));
      o.value = String(m);
      if (m === 15) o.selected = true;
      sel.appendChild(o);
    });
    var ok = ctx.el("button", "det-act", ctx.t("u.add"));
    ok.type = "submit";
    form.appendChild(lab);
    form.appendChild(inp);
    form.appendChild(sel);
    form.appendChild(ok);
    form.appendChild(ctx.el("span", "hint", ctx.t("u.hint")));
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var u = S.normFeedUrl(inp.value);
      if (!u) { ctx.toast(ctx.t("u.bad")); return; }
      var known = state.urls.some(function (x) { return x.u === u; });
      if (!known && state.urls.length >= S.URLS_MAX) { ctx.toast(ctx.t("u.full")); return; }
      state = S.setUrl(state, u, +sel.value);
      save(state);
      ctx.toast(ctx.t("u.added", { u: u }));
      delete web[u];
      refreshUrls(false, ctx.render);
      ctx.render();
    });
    sec.appendChild(form);
    return sec;
  }
  function feedsWidget(it, ctx) {
    var box = ctx.shellOf(it);
    box.className += " group feeds";
    var head = ctx.el("div", "group-head");
    head.appendChild(ctx.el("span", "", ctx.t("w.feeds")));
    box.appendChild(head);
    followFolder();
    // Πίνακας item 19 (BR-TODAY-52): the folder and the web addresses are
    // set in Settings › Sources; the card only shows what it reads.
    function toSettings() {
      var a = ctx.el("div", "det-acts");
      if (typeof ctx.openSources === "function") a.appendChild(button(ctx, "det-act", ctx.t("f.settings"), function () { ctx.openSources(); }));
      return a;
    }
    if (!state.folder) {
      box.appendChild(ctx.el("div", "more", ctx.t("f.none")));
      if (state.urls.length) box.appendChild(urlSection(ctx, true));
      box.appendChild(toSettings());
      return box;
    }
    var line = ctx.el("div", "more attn-path", ctx.t("f.reads", { p: state.folder }));
    box.appendChild(line);
    if (feeds.none) box.appendChild(ctx.el("div", "more", ctx.t("f.noDisk")));
    else if (feeds.missing) box.appendChild(ctx.el("div", "more", ctx.t("f.missing")));
    else if (feeds.folder === state.folder && !feeds.list.length && feeds.at) box.appendChild(ctx.el("div", "more", ctx.t("f.empty")));
    var ul = ctx.el("ul", "rows");
    var now = Date.now();
    feeds.list.forEach(function (x) {
      var li = ctx.el("li", "row");
      var tx = ctx.el("div", "txt feed-txt");
      if (x.feed.ok) {
        var st = S.stale(x.feed, now, "file");
        tx.appendChild(ctx.el("span", "r-title", x.feed.name));
        tx.appendChild(ctx.el("span", "r-meta" + (st ? " late" : ""),
          ctx.t(st ? "f.stale" : "f.fresh", { w: when(ctx, x.feed.updated) }) + " · " + ctx.t("f.items", { n: x.feed.items.length })));
      } else {
        tx.appendChild(ctx.el("span", "r-title", x.file));
        tx.appendChild(ctx.el("span", "r-meta late", ctx.t("f.unread") + ": " + ctx.t(ERR[x.feed.err] || "f.eShape")));
      }
      li.appendChild(tx);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    if (state.urls.length) box.appendChild(urlSection(ctx, true));
    box.appendChild(toSettings());
    return box;
  }

  // ---------- Settings section ----------
  // part (Πίνακας W16): "attn" = what Needs you shows, "src" = where it
  // reads from (feed folder, web addresses); none = both.
  function settings(body, ctx, part) {
    if (part !== "src") {
      body.appendChild(ctx.el("div", "set-sub", ctx.t("s.attn")));
      body.appendChild(ctx.check(ctx.t("a.hideAmounts"), ctx.t("s.hideHint"), !!state.hide, function (v) {
        state = S.setHide(state, v); save(state); ctx.render();
      }));
      // The areas as chips (W16): one tap switches an area on or off.
      var ar = ctx.el("div", "set-row set-chips");
      ar.appendChild(ctx.el("span", "hint", ctx.t("s.areasHint")));
      var chips = ctx.el("div", "det-acts");
      S.AREAS.forEach(function (a) {
        var c = button(ctx, "det-act area-chip", ctx.t("ar." + a), function () {
          var on = !S.areaOn(state, a);
          state = S.setArea(state, a, on); save(state);
          c.setAttribute("aria-pressed", on ? "true" : "false");
          ctx.render();
        });
        c.setAttribute("aria-pressed", S.areaOn(state, a) ? "true" : "false");
        chips.appendChild(c);
      });
      ar.appendChild(chips);
      body.appendChild(ar);
      var muted = Object.keys(state.mute);
      if (muted.length) {
        var row = ctx.el("div", "set-row");
        row.appendChild(ctx.el("span", "hint", ctx.t("s.mutedN", { l: muted.join(", ") })));
        var b = button(ctx, "det-act", ctx.t("a.showAll"), function () {
          var n = S.normState(state); n.mute = {}; state = n; save(state); b.remove(); ctx.render();
        });
        row.appendChild(b);
        body.appendChild(row);
      }
    }
    if (part !== "attn") {
      body.appendChild(folderForm(ctx));
      body.appendChild(urlSection(ctx));
    }
  }

  window.OrosTodayAttn = {
    widget: widget, feedsWidget: feedsWidget, settings: settings, rows: rows, counts: counts,
    refreshFeeds: refreshFeeds, refreshUrls: refreshUrls, state: function () { return S.normState(state); },
    nowCount: nowCount, covered: covered,
    keyAct: function (k, which) { var a = keyActs[k]; if (!a || !a[which]) return false; a[which](); return true; }
  };
})();
