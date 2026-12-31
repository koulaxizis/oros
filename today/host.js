// ============================================================
// orOS Today — shell side (v1.0.0)
// Runs in the SHELL window (index.html loads it after
// notifications.js, with today/agg.js before it). It
//   - keeps the synced settings slice "today" (oros-today-data):
//     on/off, start hour, which apps, "quiet the morning reminders
//     the summary covers"
//   - loads the apps' today.js providers (apps.json "today") the
//     first time a summary is built, from the precache
//   - builds the summary (today/agg.js) for the Today app and for
//     the daily notice
//   - once a day, from the start hour (default 06:00) and only after
//     the unlock and the first sync merge, posts ONE notice
//     (ns "today", key "day-<ymd>": the synced inbox shows it once on
//     every device) when something is late or due today
// Reads only. It never writes another app's data; its own writes
// are the settings slice and the device-local "oros-today-local"
// { last: "YYYY-MM-DD", sent: bool } (the day it decided, and
// whether the notice is in the inbox).
// Runs on the shell's clock tick (window.orosToday.tick, throttled
// by the shell): no timer of its own. orOS closed = nothing fires;
// the first open after the start hour catches up (honest limit).
// ============================================================
(function (root) {
  "use strict";
  var A = root.OrosTodayAgg;
  if (!A) return;                               // stale bundle without agg.js

  var KEY = "oros-today-data";
  var LOCAL_KEY = "oros-today-local";
  var LOAD_MS = 3000;
  var bootAt = Date.now();
  var sync = { at: 0, failAt: 0 };
  var emptyAt = 0;
  var building = null;
  var listeners = [];

  function env() { return root.orosTodayEnv || null; }
  function lang() { var e = env(); try { return e && e.lang() === "el" ? "el" : "en"; } catch (x) { return "en"; } }
  // The full code (a pack language included) for the notice text; the
  // providers keep getting "el" / "en" (ctx.lang).
  function fullLang() {
    var I = root.orosI18n;
    if (I) { try { return I.lang(); } catch (x) {} }
    return lang();
  }
  function S() { return root.orosSync || null; }

  // ---------- Settings slice ----------
  function read() {
    try { return A.normData(JSON.parse(localStorage.getItem(KEY))); }
    catch (e) { return A.normData(null); }
  }
  function write(d) {
    try { localStorage.setItem(KEY, JSON.stringify(A.normData(d))); return true; }
    catch (e) { return false; }
  }
  function sliceGet() { return read(); }
  function sliceSet(d) {                        // R6: a pull never marks dirty
    if (!d || typeof d !== "object") return;
    var before = JSON.stringify(read());
    var next = A.normData(d);
    if (JSON.stringify(next) === before) return;
    write(next);
    changed("settings");
  }
  function setSetting(name, value, appId) {
    var cur = read();
    var next = A.setField(cur, name, value, Date.now(), appId);
    if (JSON.stringify(next) === JSON.stringify(cur)) return true;
    if (!write(next)) return false;
    var s = S();
    if (s && typeof s.markDirty === "function") s.markDirty();
    changed("settings");
    return true;
  }
  // The Dashboard's snoozes, «ξέρω» and mutes (W5, BR-TODAY-26): kept
  // in this synced slice so they follow the person to every device.
  function attn() { return A.attnOf(read()); }
  function setAttn(st, mute) {
    var cur = read();
    var next = A.setAttn(cur, st, mute, Date.now());
    if (JSON.stringify(next) === JSON.stringify(cur)) return true;
    if (!write(next)) return false;
    var s = S();
    if (s && typeof s.markDirty === "function") s.markDirty();
    return true;                                // the Dashboard draws itself
  }
  // BR-TODAY-96: the office queue's marks and the Village look's
  // settings, in the same synced slice.
  function save(next, cur) {
    if (JSON.stringify(next) === JSON.stringify(cur)) return true;
    if (!write(next)) return false;
    var s = S();
    if (s && typeof s.markDirty === "function") s.markDirty();
    return true;
  }
  function marks() { return A.marksOf(read()); }
  function setMarks(m) { var cur = read(); return save(A.setMarks(cur, m, Date.now()), cur); }
  function vk() { return A.vkOf(read()); }
  function setVk(patch) { var cur = read(); return save(A.setVk(cur, patch, Date.now()), cur); }
  function registerSlice() {
    var s = S();
    if (!s || typeof s.registerSlice !== "function") { setTimeout(registerSlice, 100); return; }
    // No storage key: this module is always live in the shell (like
    // the inbox), a closed-app proxy is never needed.
    s.registerSlice("today", sliceGet, sliceSet, null, A.merge);
    if (typeof s.onAutoSync === "function") {
      s.onAutoSync(function (kind) {
        if (kind === "done") { sync.at = Date.now(); changed("sync"); }
        else if (kind === "fail") sync.failAt = Date.now();
      });
    }
  }

  function readLocal() {
    try {
      var o = JSON.parse(localStorage.getItem(LOCAL_KEY));
      if (o && typeof o === "object") {
        var eve = A.isYmd(o.eve) ? o.eve : "";            // W10: the day the evening notice was decided
        if (A.isYmd(o.last)) return eve ? { last: o.last, sent: o.sent === true, eve: eve } : { last: o.last, sent: o.sent === true };
        if (eve) return { last: "", sent: false, eve: eve };
      }
    } catch (e) {}
    return { last: "", sent: false };
  }
  function writeLocal(o) {
    var v = { last: o.last || "", sent: !!o.sent };
    if (A.isYmd(o.eve)) v.eve = o.eve;
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(v)); } catch (e) {}
  }

  function changed(why) {
    listeners.slice().forEach(function (fn) { try { fn(why); } catch (e) {} });
  }

  // ---------- Apps and providers ----------
  function allApps() {
    var e = env();
    try { return e ? e.apps() : []; } catch (x) { return []; }
  }
  function todayApps() {
    return allApps().filter(function (a) { return A.todayFiles(a).length > 0; });
  }
  var loading = {};
  function loadOne(src) {
    if (loading[src]) return loading[src];
    loading[src] = new Promise(function (resolve) {
      var s = document.createElement("script");
      s.src = src;
      s.async = false;
      s.onload = s.onerror = function () { resolve(); };
      setTimeout(resolve, LOAD_MS);             // a missing file never holds the rest back
      document.head.appendChild(s);
    });
    return loading[src];
  }
  function loadApp(app, version) {
    var files = A.todayFiles(app), p = Promise.resolve();
    files.forEach(function (f) {
      var src = f + (version ? "?v=" + encodeURIComponent(version) : "");
      p = p.then(function () { return loadOne(src); });   // in the listed order
    });
    return p;
  }
  function provider(id) {
    var list = root.orosTodayProviders || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }

  // Sensitive work (STRICT-1): providers that name people, files or
  // documents give plain lines instead while it is on (ctx.strict).
  function strictOn() {
    try { var S = root.orosStrict; return !!(S && typeof S.level === "function" && S.level()); } catch (e) { return false; }
  }

  function readRaw(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function readJSON(key) {
    try { return JSON.parse(readRaw(key)); } catch (e) { return null; }
  }

  // ---------- Building ----------
  // → Promise<{ today, lang, groups, facts, counts, apps: [{ id, name, sensitive, on }], at }>
  // notice = true: the daily notice (APPLOCK-1: never an app set as
  // locked, even when it is open in this tab).
  function build(notice) {
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), apps = todayApps(), now = Date.now(), today = A.ymdOf(new Date(now)), l = lang();
    var on = {}, facts = {};
    apps.forEach(function (a) { on[a.id] = A.appOn(data, a.id); });
    return Promise.all(apps.filter(function (a) { return on[a.id]; }).map(function (a) {
      return loadApp(a, version);
    })).then(function () {
      var ctx = { today: today, horizon: A.HORIZON, now: now, lang: l, readJSON: readJSON, readRaw: readRaw,
                  addDays: A.addDays, diff: A.diff, strict: strictOn() };
      var en = function (id) { return !!on[id]; };
      facts = A.collectFacts(root.orosTodayProviders, ctx, en, notice === true);   // BR-TODAY-16
      return A.run(root.orosTodayProviders, ctx, { enabled: en, lockSet: notice === true });
    }).then(function (res) {
      var order = apps.map(function (a) { return a.id; });
      var g = A.trim(A.group(res.rows, today, A.HORIZON, order));
      return {
        today: today, lang: l, at: now,
        groups: g,
        facts: facts,
        counts: A.counts(g),
        apps: apps.map(function (a) {
          return { id: a.id, name: a.name, sensitive: a.searchOff === true, on: !!on[a.id] };
        })
      };
    });
  }

  // One app's rows over the next `days` days (1–31), for the
  // Assistant's app_summary tool (assistant/summary.js agenda). Same
  // provider and clean rows as the summary, whatever Today's own
  // on/off says (the Assistant asks with its own permissions).
  // → Promise<[row]> ([] when the app has no provider).
  // The Assistant and orOS Gate never read Passwords (their NEVER
  // lists): its expiry rows (PW-K4) stay in Today and the smart bar.
  var NEVER_AGENDA = { passwords: 1, assistant: 1 };
  function agenda(appId, days) {
    appId = String(appId || "");
    if (NEVER_AGENDA[appId]) return Promise.resolve([]);
    days = Math.max(1, Math.min(31, Math.floor(Number(days)) || 7));
    var app = null;
    todayApps().forEach(function (a) { if (a.id === appId) app = a; });
    if (!app) return Promise.resolve([]);
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var now = Date.now(), today = A.ymdOf(new Date(now));
    return loadApp(app, version).then(function () {
      var p = provider(appId);
      if (!p) return [];
      var ctx = { today: today, horizon: days, now: now, lang: lang(), readJSON: readJSON, readRaw: readRaw,
                  addDays: A.addDays, diff: A.diff, strict: strictOn() };
      return A.run([p], ctx, { lockSet: true }).then(function (res) { return res.rows; });   // APPLOCK-1: the Assistant never reads a locked app
    });
  }
  // The week ahead at a glance (T3, BR-TODAY-17): how many rows each
  // switched-on app has from tomorrow to `days` days on (1–14), top
  // lines left out. Same providers and switches as the summary.
  // → Promise<[{ id, name, n }]>, the apps in the summary's order.
  function week(days) {
    days = Math.max(1, Math.min(14, Math.floor(Number(days)) || 7));
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), apps = todayApps(), now = Date.now(), today = A.ymdOf(new Date(now)), on = {};
    apps.forEach(function (a) { on[a.id] = A.appOn(data, a.id); });
    return Promise.all(apps.filter(function (a) { return on[a.id]; }).map(function (a) { return loadApp(a, version); })).then(function () {
      var ctx = { today: today, horizon: days, now: now, lang: lang(), readJSON: readJSON, readRaw: readRaw,
                  addDays: A.addDays, diff: A.diff, strict: strictOn() };
      return A.run(root.orosTodayProviders, ctx, { enabled: function (id) { return !!on[id]; } });
    }).then(function (res) {
      var n = {}, last = A.addDays(today, days);
      res.rows.forEach(function (r) {
        if (r.kind === "info" || !r.due || r.due <= today || r.due > last) return;
        n[r.app] = (n[r.app] || 0) + 1;
      });
      return apps.filter(function (a) { return n[a.id]; }).map(function (a) { return { id: a.id, name: a.name, n: n[a.id] }; });
    });
  }
  // Πίνακας proposal 9 (BR-TODAY-65): the week at a glance. The rows
  // (clean, as the summary has them) of today and the next `days` days
  // (1–14), with the late tasks under today; top lines and rows with no
  // day are left out. Same providers and switches as the summary.
  // → Promise<{ today, rows: [row] }>
  function days(n) {
    n = Math.max(1, Math.min(14, Math.floor(Number(n)) || 6));
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), apps = todayApps(), now = Date.now(), today = A.ymdOf(new Date(now)), on = {};
    apps.forEach(function (a) { on[a.id] = A.appOn(data, a.id); });
    return Promise.all(apps.filter(function (a) { return on[a.id]; }).map(function (a) { return loadApp(a, version); })).then(function () {
      var ctx = { today: today, horizon: n, now: now, lang: lang(), readJSON: readJSON, readRaw: readRaw,
                  addDays: A.addDays, diff: A.diff, strict: strictOn() };
      return A.run(root.orosTodayProviders, ctx, { enabled: function (id) { return !!on[id]; } });
    }).then(function (res) {
      var last = A.addDays(today, n);
      return { today: today, rows: res.rows.filter(function (r) {
        if (r.kind === "info" || !r.due || r.due > last) return false;
        return r.due >= today || r.kind === "task";
      }) };
    });
  }
  // Πίνακας proposal 14 (BR-TODAY-69): the orders to send, read live
  // from each WooCommerce shop in Connected services (GET /orders,
  // status processing, read only, at most every 5 minutes unless asked).
  // No customer's name, address, email or phone: number, date, items,
  // total. Stock records the sale (stock down) and marks it completed,
  // each on its own button there. Never under Sensitive work.
  // → Promise<null | { strict: true } | { shops: [{ acct, name, err?, list: [order], more }] }>
  var SHIP_MS = 5 * 60000, SHIP_MAX = 20, shipMemo = null;
  function shipText(v, n) { return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f<>]+/g, " ").trim().slice(0, n) : ""; }
  function shipOrder(o) {
    if (!o || typeof o !== "object" || !(typeof o.id === "number" && o.id > 0 && o.id < 1e12)) return null;
    var n = 0;
    (Array.isArray(o.line_items) ? o.line_items : []).slice(0, 100).forEach(function (l) {
      if (l && typeof l.quantity === "number" && l.quantity > 0 && l.quantity <= 1e6) n += l.quantity;
    });
    var tot = Math.round(parseFloat(o.total) * 100);
    return { id: o.id, no: shipText(String(o.number || o.id), 30), at: shipText(String(o.date_created || ""), 16).replace("T", " "),
             n: n, total: isFinite(tot) ? tot : 0, cur: /^[A-Z]{3}$/.test(o.currency || "") ? o.currency : "EUR" };
  }
  // OPEN-1: the hosts of the person's connected sites (Links), for the
  // Dashboard's check of a `web` target, and the admin page of a shop
  // order (the same post.php form Publish uses; WooCommerce HPOS
  // forwards it to its own order screen).
  function siteHost(a) {
    try { return a && a.d !== 1 && a.site ? new URL(/^https?:\/\//.test(a.site) ? a.site : "https://" + a.site).hostname.toLowerCase().replace(/^www\./, "") : ""; } catch (e) { return ""; }
  }
  function sites() {
    var Lk = root.orosLinks, out = [];
    try { (Lk && typeof Lk.list === "function" ? Lk.list() || [] : []).forEach(function (a) { var h = siteHost(a); if (h && out.indexOf(h) < 0) out.push(h); }); } catch (e) {}
    return out;
  }
  // The connected WooCommerce site's https base, "" for any other account.
  function wooBase(acct) {
    var Lk = root.orosLinks, a = null;
    try { a = Lk && typeof Lk.get === "function" ? Lk.get(String(acct)) : null; } catch (e) { a = null; }
    var h = a && a.p === "woo" ? siteHost(a) : "";
    if (!h) return "";
    var base = String(a.site).replace(/\/+$/, "");
    if (!/^https:\/\//.test(base)) base = "https://" + base.replace(/^http:\/\//, "");
    return base;
  }
  function orderUrl(acct, id) {
    if (!(typeof id === "number" && id > 0 && id < 1e12)) return "";
    var base = wooBase(acct);
    return base ? base + "/wp-admin/post.php?post=" + id + "&action=edit" : "";
  }
  // OPEN-2 (Chris 2026-12-31): a coupon in the shop's own coupon list
  // (WooCommerce, searched by its code), or the list itself.
  function couponUrl(acct, code) {
    var base = wooBase(acct);
    if (!base) return "";
    var c = typeof code === "string" ? code.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 60) : "";
    return base + "/wp-admin/edit.php?post_type=shop_coupon" + (c ? "&s=" + encodeURIComponent(c) : "");
  }
  // OPEN-1 `oros`: an app and the item's title. Gate refs live only for
  // a session, so the item is found again by its title in that app's
  // search; no hit opens the app itself.
  function openItem(appId, title) {
    appId = String(appId || "");
    if (!A.ID_RE.test(appId)) return Promise.resolve(false);
    var q = String(title || "").trim().slice(0, 120);
    if (!q || typeof root.orosAssistSearch !== "function" || typeof root.orosAssistOpen !== "function") { open(appId); return Promise.resolve(true); }
    function fold(v) { return String(v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim(); }
    return Promise.resolve(root.orosAssistSearch(q, [appId])).then(function (groups) {
      var hits = [];
      (Array.isArray(groups) ? groups : []).forEach(function (g) { if (g && g.id === appId && Array.isArray(g.hits)) hits = hits.concat(g.hits); });
      var h = hits.filter(function (x) { return x && fold(x.title) === fold(q); })[0] || hits[0];
      if (h) root.orosAssistOpen(appId, h.target === undefined ? null : h.target);
      else open(appId);
      return true;
    }, function () { open(appId); return true; });
  }
  function ship(fresh) {
    if (strictOn()) return Promise.resolve({ strict: true });
    var Lk = root.orosLinks, accts = [];
    try { accts = Lk && typeof Lk.list === "function" ? (Lk.list("woo") || []).filter(function (a) { return a && a.id && a.d !== 1; }) : []; } catch (e) { accts = []; }
    if (!accts.length) return Promise.resolve(null);
    if (!fresh && shipMemo && Date.now() - shipMemo.at < SHIP_MS) return Promise.resolve(shipMemo.v);
    var path = "/orders?status=processing&per_page=" + (SHIP_MAX + 1) + "&orderby=date&order=asc";
    return Promise.all(accts.slice(0, 5).map(function (a) {
      var one = { acct: String(a.id), name: shipText(a.name || String(a.site || "").replace(/^https?:\/\//, ""), 80), list: [], more: false };
      return Lk.hasKeys(a.id).then(function (ok) {
        if (!ok) { one.err = "keys"; return one; }
        return Lk.call(a.id, [{ m: "GET", path: path }]).then(function (res) {
          var x = res && res[0];
          if (!x || Lk.statusCode(x)) { one.err = "read"; return one; }
          var list = (Array.isArray(x.data) ? x.data : []).map(shipOrder).filter(Boolean);
          one.more = list.length > SHIP_MAX;
          one.list = list.slice(0, SHIP_MAX);
          return one;
        });
      }).then(null, function () { one.err = "read"; return one; });
    })).then(function (shops) {
      var v = { shops: shops };
      shipMemo = { at: Date.now(), v: v };
      return v;
    });
  }
  // Πίνακας W9 (BR-TODAY-30): the inputs of the cash forecast, from the
  // Budget and Billing providers' cash(ctx, days) (read-only), when
  // they are switched on in the summary. Never under Sensitive work.
  // → Promise<null | { strict: true } | { cur, start, other, moves, late }>
  // only (W11): the app ids the reader may read; others are left out.
  // Budget and Billing give the days; Shop (creators' dues) and
  // Timesheet (to invoice) only "possible" amounts (item 17).
  var CASH_APPS = ["budget", "invoices", "shop", "timesheet"];
  function cash(days, only) {
    days = Math.max(7, Math.min(90, Math.floor(Number(days)) || 30));
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), now = Date.now(), today = A.ymdOf(new Date(now));
    var apps = todayApps().filter(function (a) {
      return CASH_APPS.indexOf(a.id) >= 0 && A.appOn(data, a.id) && (!Array.isArray(only) || only.indexOf(a.id) >= 0);
    });
    if (!apps.some(function (a) { return a.id === "budget" || a.id === "invoices"; })) return Promise.resolve(null);
    if (strictOn()) return Promise.resolve({ strict: true });
    return Promise.all(apps.map(function (a) { return loadApp(a, version); })).then(function () {
      var ctx = { today: today, horizon: days, now: now, lang: lang(), readJSON: readJSON, readRaw: readRaw,
                  addDays: A.addDays, diff: A.diff, strict: false };
      function ask(id) {
        var on = apps.some(function (a) { return a.id === id; }), p = on ? provider(id) : null;
        if (!p || typeof p.cash !== "function") return null;
        try { return p.cash(ctx, days); } catch (x) { return null; }
      }
      var b = ask("budget");
      ctx.cur = b && b.cur ? b.cur : "EUR";
      var iv = ask("invoices");
      if (!b && !iv) return null;
      // possible amounts in the main currency only
      var sh = ask("shop"), ts = ask("timesheet"), cur = ctx.cur;
      var maybe = { in: ts && ts.maybeIn && ts.maybeIn[cur] > 0 ? ts.maybeIn[cur] : 0,
                    out: sh && sh.maybeOut && sh.maybeOut[cur] > 0 ? sh.maybeOut[cur] : 0 };
      return { cur: ctx.cur, start: b ? b.start : null, other: b ? b.other : 0,
               moves: (b && b.moves || []).concat(iv && iv.moves || []),
               late: iv ? iv.late : { in: 0, out: 0 }, maybe: maybe, today: today };
    });
  }
  // Πίνακας W26 (BR-TODAY-40): the figures of the number row and the
  // charts, from the Budget, Billing and Shop providers' stats(ctx)
  // (read-only), when they are on in the summary. Never under
  // Sensitive work. → Promise<null | { strict: true } | { budget?, invoices?, shop? }>
  // Πίνακας proposal 3 (BR-TODAY-62): the Focus card's figures, from
  // Timesheet's provider focus(ctx) (read-only), when Timesheet is on
  // in the summary. → Promise<null | { run, ms, goal }>
  function timer() {
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), now = Date.now(), today = A.ymdOf(new Date(now));
    var app = todayApps().filter(function (a) { return a.id === "timesheet" && A.appOn(data, a.id); })[0];
    if (!app) return Promise.resolve(null);
    return loadApp(app, version).then(function () {
      var p = provider("timesheet");
      if (!p || typeof p.focus !== "function") return null;
      var ctx = { today: today, now: now, lang: lang(), readJSON: readJSON, readRaw: readRaw,
                  addDays: A.addDays, diff: A.diff, strict: strictOn() };
      try { return p.focus(ctx); } catch (x) { return null; }
    });
  }
  // Πίνακας proposal 26 (BR-TODAY-72): Timesheet's time still to
  // invoice per client (provider unbilled(ctx)). Never under Sensitive work.
  // → Promise<null | { strict: true } | { cur, rows: [{ cid, name, ms, amount, since, n }] }>
  function unbilled() {
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), now = Date.now(), today = A.ymdOf(new Date(now));
    var app = todayApps().filter(function (a) { return a.id === "timesheet" && A.appOn(data, a.id); })[0];
    if (!app) return Promise.resolve(null);
    if (strictOn()) return Promise.resolve({ strict: true });
    return loadApp(app, version).then(function () {
      var p = provider("timesheet");
      if (!p || typeof p.unbilled !== "function") return null;
      var ctx = { today: today, now: now, lang: lang(), readJSON: readJSON, readRaw: readRaw,
                  addDays: A.addDays, diff: A.diff, strict: false };
      try { return p.unbilled(ctx); } catch (x) { return null; }
    });
  }
  // Πίνακας proposal 15 (BR-TODAY-73): Publishing's titles with their
  // shop products and print run (provider runs(ctx)), or [].
  function runs() {
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), now = Date.now(), today = A.ymdOf(new Date(now));
    var app = todayApps().filter(function (a) { return a.id === "publish" && A.appOn(data, a.id); })[0];
    if (!app) return Promise.resolve([]);
    return loadApp(app, version).then(function () {
      var p = provider("publish");
      if (!p || typeof p.runs !== "function") return [];
      var ctx = { today: today, now: now, lang: lang(), readJSON: readJSON, readRaw: readRaw, strict: false };
      try { return p.runs(ctx) || []; } catch (x) { return []; }
    });
  }
  // Πίνακας proposal 16 (BR-TODAY-74): Stock's products that run out
  // soon (provider runout(ctx)), or null when Stock is off. Names of
  // products only, nothing hidden under Sensitive work.
  function runout() {
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), now = Date.now(), today = A.ymdOf(new Date(now));
    var app = todayApps().filter(function (a) { return a.id === "stock" && A.appOn(data, a.id); })[0];
    if (!app) return Promise.resolve(null);
    return loadApp(app, version).then(function () {
      var p = provider("stock");
      if (!p || typeof p.runout !== "function") return null;
      var ctx = { today: today, now: now, lang: lang(), readJSON: readJSON, readRaw: readRaw, strict: false };
      try { return p.runout(ctx) || []; } catch (x) { return null; }
    });
  }
  // Πίνακας proposal 31 (BR-TODAY-76): the next VAT and EFKA days with
  // an estimate (Billing's provider tax(ctx), Budget's efka(ctx)), or
  // null when Billing is off. Amounts only, no names.
  function tax(vp) {
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), now = Date.now(), today = A.ymdOf(new Date(now));
    var apps = todayApps().filter(function (a) { return (a.id === "invoices" || a.id === "budget") && A.appOn(data, a.id); });
    var inv = apps.filter(function (a) { return a.id === "invoices"; })[0], bud = apps.filter(function (a) { return a.id === "budget"; })[0];
    if (!inv) return Promise.resolve(null);
    var ctx = { today: today, now: now, lang: lang(), readJSON: readJSON, readRaw: readRaw,
                addDays: A.addDays, diff: A.diff, strict: false, vp: vp === "m" || vp === "off" ? vp : "q" };
    return Promise.all([loadApp(inv, version), bud ? loadApp(bud, version) : null]).then(function () {
      var p = provider("invoices"), b = bud ? provider("budget") : null, out = null;
      if (!p || typeof p.tax !== "function") return null;
      try { out = p.tax(ctx); } catch (x) { return null; }
      if (out && b && typeof b.efka === "function") {
        try { out.ef = b.efka(ctx); } catch (x) { out.ef = null; }
      }
      return out;
    });
  }
  // Πίνακας proposal 27 (BR-TODAY-77): this device's sync state
  // (shell orosMonitor.syncInfo: counts and times only), and fn() on
  // each change of it (returns the unsubscribe).
  function syncInfo() {
    try { return window.orosMonitor && typeof window.orosMonitor.syncInfo === "function" ? window.orosMonitor.syncInfo() : null; } catch (x) { return null; }
  }
  function onSync(fn) {
    try { if (window.orosMonitor && typeof window.orosMonitor.onChange === "function") return window.orosMonitor.onChange(fn); } catch (x) {}
    return function () {};
  }
  // BR-TODAY-90 (Chris 2026-12-27, «the Dashboard keeps up with the new
  // features»): the Automations runs of the last 7 days on this device,
  // from the same list the Automations app's Recent and orOS Gate's
  // app_summary automations read (orosAutomations.log, the last 50 runs
  // here). Per day: runs and the ones that went wrong; the wrong ones
  // with their rule's name (none during Sensitive work), what came of
  // it and when; rules on and in all. Never what a step said.
  // → null without Automations.
  var AUTO_FAIL = { skip: 1, outErr: 1, moveErr: 1, sumBad: 1, oldBridge: 1 };
  var AUTO_LOG_MAX = 50;
  function autoRuns() {
    var H = root.orosAutomations, C = root.OrosAutoCore, log = [], rules = [], byId = {};
    if (!H || typeof H.log !== "function") return null;
    try { log = H.log(); } catch (x) { return null; }
    if (!Array.isArray(log)) log = [];
    try { var d = readJSON("oros-automations-data"); rules = C && typeof C.normalize === "function" ? C.normalize(d).rules : []; } catch (x) { rules = []; }
    if (!Array.isArray(rules)) rules = [];
    rules.forEach(function (r) { if (r && typeof r.id === "string") byId[r.id] = r; });
    var hide = strictOn(), now = Date.now(), today = A.ymdOf(new Date(now)), from = A.addDays(today, -6), days = [], at = {};
    for (var i = 0; i < 7; i++) { var dd = A.addDays(from, i); at[dd] = i; days.push({ d: dd, n: 0, f: 0 }); }
    var fails = [], runs = 0, oldest = 0;
    log.forEach(function (x) {
      if (!x || typeof x.r !== "string" || typeof x.at !== "number" || typeof x.w !== "string") return;
      var t = typeof x.t === "number" ? x.t : x.at, day = A.ymdOf(new Date(t));
      oldest = t;
      if (!Object.prototype.hasOwnProperty.call(at, day)) return;
      var bad = AUTO_FAIL[x.w] === 1, slot = days[at[day]];
      slot.n++; runs++;
      if (!bad) return;
      slot.f++;
      var r = byId[x.r];
      fails.push({ r: r ? x.r.slice(0, 40) : "", n: hide ? "" : String(r ? r.name || "" : x.n || "").slice(0, 80), w: x.w, t: t });
    });
    return { on: rules.filter(function (r) { return r && r.on; }).length, total: rules.length, runs: runs, fail: fails.length,
             days: days, fails: fails.slice(0, 20), full: log.length >= AUTO_LOG_MAX && !!oldest && A.ymdOf(new Date(oldest)) >= from, strict: hide };
  }
  // BR-TODAY-90: the notification inbox in the groups it shows since
  // NOTIF-GRP (orosNotifs.groups: by app, or by program name), unread
  // first; names and counts only, never a notice's text. null without it.
  function notifGroups() {
    var N = root.orosNotifs, g = null;
    if (!N || typeof N.groups !== "function") return null;
    try { g = N.groups(); } catch (x) { return null; }
    if (!Array.isArray(g)) return null;
    var out = g.filter(function (x) { return x && typeof x.key === "string" && typeof x.n === "number" && x.n > 0; }).map(function (x) {
      return { key: x.key.slice(0, 90), label: String(x.label || "").slice(0, 60), n: Math.floor(x.n), unread: typeof x.unread === "number" && x.unread > 0 ? Math.floor(x.unread) : 0,
               last: typeof x.last === "number" ? x.last : 0 };
    });
    out.sort(function (a, b) { return (b.unread > 0) - (a.unread > 0) || b.last - a.last; });
    return out.slice(0, 30);
  }
  function openNotifs(key) {
    var N = root.orosNotifs;
    try { if (N && typeof N.openPanel === "function") N.openPanel(typeof key === "string" ? key : ""); } catch (x) {}
  }
  // Πίνακας proposal 22 (BR-TODAY-80): Stock's consignment shops
  // (provider consign(ctx)), or null when Stock is off.
  function consign() {
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), now = Date.now(), today = A.ymdOf(new Date(now));
    var app = todayApps().filter(function (a) { return a.id === "stock" && A.appOn(data, a.id); })[0];
    if (!app) return Promise.resolve(null);
    return loadApp(app, version).then(function () {
      var p = provider("stock");
      if (!p || typeof p.consign !== "function") return null;
      var ctx = { today: today, now: now, lang: lang(), readJSON: readJSON, readRaw: readRaw, strict: false };
      try { return p.consign(ctx) || []; } catch (x) { return null; }
    });
  }
  // Πίνακας proposal 32 (BR-TODAY-86): the week report. This week from
  // Monday to today (on Sunday the whole week) against all of last week:
  // money in and out (Budget range), invoiced (Billing stats wk), shop
  // orders and sales (Store Pulse daily series), hours tracked
  // (Timesheet range), habit check-ins this week (Habits stats). Each
  // part only when its app is on; { strict: true } during Sensitive work.
  var REPORT_APPS = ["budget", "invoices", "shop", "timesheet", "habits"];
  function weekReport() {
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), now = Date.now(), today = A.ymdOf(new Date(now));
    var apps = todayApps().filter(function (a) { return REPORT_APPS.indexOf(a.id) >= 0 && A.appOn(data, a.id); });
    if (!apps.length) return Promise.resolve(null);
    if (strictOn()) return Promise.resolve({ strict: true });
    var wd = new Date(today + "T12:00:00").getDay(), mon = A.addDays(today, -((wd + 6) % 7));
    var pmon = A.addDays(mon, -7), psun = A.addDays(mon, -1), on = {};
    apps.forEach(function (a) { on[a.id] = true; });
    return Promise.all(apps.map(function (a) { return loadApp(a, version); })).then(function () {
      var ctx = { today: today, now: now, lang: lang(), readJSON: readJSON, readRaw: readRaw,
                  addDays: A.addDays, diff: A.diff, strict: false };
      var out = { today: today, from: mon, to: A.addDays(mon, 6), pfrom: pmon, pto: psun, sun: wd === 0 }, any = false;
      function call(id, fn, args) {
        var p = on[id] ? provider(id) : null;
        if (!p || typeof p[fn] !== "function") return null;
        try { return p[fn].apply(p, [ctx].concat(args || [])); } catch (x) { return null; }
      }
      var b = call("budget", "range", [mon, today]), pb = call("budget", "range", [pmon, psun]);
      if (b && pb) { out.money = { cur: b.cur, i: b.i, o: b.o, pi: pb.i, po: pb.o }; any = true; }
      var inv = call("invoices", "stats");
      if (inv && Array.isArray(inv.wk) && inv.wk.length >= 2) {
        var w0 = inv.wk[inv.wk.length - 1], w1 = inv.wk[inv.wk.length - 2];
        if (w0 && w0.w === mon && w1 && w1.w === pmon) { out.inv = { cur: inv.cur, a: w0.a, p: w1.a }; any = true; }
      }
      var sh = call("shop", "stats");
      if (sh && Array.isArray(sh.shops)) {
        var o = { cur: "", o: 0, g: 0, po: 0, pg: 0, n: 0 };
        sh.shops.forEach(function (x) {
          var d = x && x.daily;
          if (!d || typeof d.s !== "string" || !Array.isArray(d.g)) return;
          if (o.cur && x.cur && x.cur !== o.cur) return;              // one currency
          o.cur = x.cur || o.cur || "EUR";
          o.n++;
          for (var i = 0; i < d.g.length; i++) {
            var day = A.addDays(d.s, i);
            if (day >= mon && day <= today) { o.g += Number(d.g[i]) || 0; o.o += Number(d.o[i]) || 0; }
            else if (day >= pmon && day <= psun) { o.pg += Number(d.g[i]) || 0; o.po += Number(d.o[i]) || 0; }
          }
        });
        if (o.n) { out.shop = o; any = true; }
      }
      var ts = call("timesheet", "range", [mon, today]), pts = call("timesheet", "range", [pmon, psun]);
      if (ts && pts && (ts.ms || pts.ms)) { out.hours = { ms: ts.ms, p: pts.ms }; any = true; }
      var hb = call("habits", "stats");
      if (hb && Array.isArray(hb.list) && hb.list.length) {
        var n = 0;
        hb.list.forEach(function (h) { if (!h.num) n += h.w || 0; });
        out.habits = { n: n, of: hb.list.filter(function (h) { return !h.num; }).length };
        any = true;
      }
      return any ? out : null;
    });
  }
  // Πίνακας proposal 30 (BR-TODAY-85): renewals and expiries in the next
  // `days` days (7–120, default 60) and late ones: Garage renewals (KTEO,
  // insurance, road tax: alert keys "r…"), Files documents, Passwords
  // expiries (kind and date only), each through its own Today provider
  // with that horizon (same switches, Sensitive work and locks as the
  // summary), plus Budget's yearly expenses (OrosBudgetFeed). Rows
  // [{ app, name, key, due, title, a, cur, target }] by day (≤ 30).
  var RENEW_APPS = ["garage", "files", "passwords", "budget"];
  function renewals(days) {
    days = Math.max(7, Math.min(120, Math.floor(Number(days)) || 60));
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), now = Date.now(), today = A.ymdOf(new Date(now)), last = A.addDays(today, days), on = {}, names = {};
    var apps = todayApps().filter(function (a) { return RENEW_APPS.indexOf(a.id) >= 0 && A.appOn(data, a.id); });
    if (!apps.length) return Promise.resolve(null);
    apps.forEach(function (a) { on[a.id] = true; names[a.id] = String(a.name || a.id).slice(0, 60); });
    var strict = strictOn();
    return Promise.all(apps.map(function (a) { return loadApp(a, version); })).then(function () {
      var ctx = { today: today, horizon: days, now: now, lang: lang(), readJSON: readJSON, readRaw: readRaw,
                  addDays: A.addDays, diff: A.diff, strict: strict };
      var provs = (root.orosTodayProviders || []).filter(function (p) { return p && p.id !== "budget" && on[p.id]; });
      return A.run(provs, ctx, { enabled: function (id) { return !!on[id]; } });
    }).then(function (res) {
      var out = [];
      res.rows.forEach(function (r) {
        if (r.kind === "info" || !r.due || r.due > last) return;
        if (r.app === "garage" && r.id.charAt(0) !== "r") return;       // renewals, not service plans
        out.push({ app: r.app, name: names[r.app], key: r.key, due: r.due, title: r.title, a: 0, cur: "", target: r.target });
      });
      var F = root.OrosBudgetFeed, b = on.budget ? readJSON("oros-budget-data") : null;
      if (F && b && typeof b === "object" && Array.isArray(b.rec)) {
        var tombs = b.tombs && typeof b.tombs === "object" ? b.tombs : {};
        var cur = b.set && typeof b.set.cur === "string" && /^[A-Z]{3}$/.test(b.set.cur) ? b.set.cur : "EUR";
        b.rec.forEach(function (r) {
          if (!r || typeof r !== "object" || r.f !== "y" || r.k !== "o" || typeof r.id !== "string" || typeof r.a !== "number" || !(r.a > 0)) return;
          if (Object.prototype.hasOwnProperty.call(tombs, "rec:" + r.id)) return;
          var occ = [];
          try { occ = F.occurrences(r, today, last); } catch (x) {}
          if (!occ.length) return;
          var n = typeof r.n === "string" && r.n.trim() ? r.n.trim().slice(0, 140) : F.catNameOf(b, r.c, lang());
          out.push({ app: "budget", name: names.budget, key: "budget:" + r.id, due: occ[0], title: n || names.budget,
                     a: Math.round(r.a), cur: cur, target: { rec: r.id } });
        });
      }
      out.sort(function (x, y) { return x.due < y.due ? -1 : x.due > y.due ? 1 : (x.key < y.key ? -1 : 1); });
      return { today: today, days: days, rows: out.slice(0, 30) };
    }, function () { return null; });
  }
  // Πίνακας proposal 29 (BR-TODAY-84): the Studio projects and Layout
  // documents changed last, through each app's own search provider
  // (studio/search.js, layout/search.js: names and change times; the
  // text is dropped): [{ app, name, id, t, when }] newest first (≤ 12); null when both are off;
  // { strict: true } during Sensitive work (it names documents).
  var RECENT_APPS = ["studio", "layout"];
  function recentWork() {
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read();
    var apps = allApps().filter(function (a) {
      return RECENT_APPS.indexOf(a.id) >= 0 && a.type === "internal" && A.appOn(data, a.id) &&
        typeof a.url === "string" && /^[a-z0-9_-]+\/$/.test(a.url);
    });
    if (!apps.length) return Promise.resolve(null);
    if (strictOn()) return Promise.resolve({ strict: true });
    return Promise.all(apps.map(function (a) {
      return loadOne(a.url + "search.js" + (version ? "?v=" + encodeURIComponent(version) : "")).then(function () {
        var list = root.orosSearchProviders || [], p = null;
        for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === a.id) p = list[i];
        if (!p || typeof p.search !== "function") return [];
        var hits = [];
        try { hits = p.search({ q: "", lang: lang(), readJSON: readJSON, readRaw: readRaw }) || []; } catch (x) { return []; }
        return (Array.isArray(hits) ? hits : []).filter(function (h) {
          return h && typeof h.id === "string" && h.id.length <= 64 && typeof h.when === "number" && h.when > 0;
        }).map(function (h) {
          return { app: a.id, name: String(a.name || a.id).slice(0, 60), id: h.id, t: String(h.title || "").slice(0, 120), when: h.when };
        });
      });
    })).then(function (all) {
      var out = [].concat.apply([], all);
      out.sort(function (x, y) { return y.when - x.when; });
      return out.slice(0, 12);
    }, function () { return null; });
  }
  // BENCH-1 (village list Λ16, Writer for Λ49): the project bench, today/bench.js over
  // the Studio, Montage, Layout and Writer data (names, times, counts; never
  // contents): { projects, shelf, n } (bench.js bench()); null when the
  // three are off; { strict: true } during Sensitive work (it names projects).
  var BENCH_APPS = ["studio", "montage", "layout", "writer"];
  function benchWork() {
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), v = version ? "?v=" + encodeURIComponent(version) : "";
    var on = allApps().filter(function (a) { return BENCH_APPS.indexOf(a.id) >= 0 && a.type === "internal" && A.appOn(data, a.id); }).map(function (a) { return a.id; });
    if (!on.length) return Promise.resolve(null);
    if (strictOn()) return Promise.resolve({ strict: true });
    return Promise.all([loadOne("today/bench.js" + v), on.indexOf("montage") >= 0 ? loadOne("montage/core.js" + v) : null]).then(function () {
      var B = root.OrosBench;
      if (!B || typeof B.bench !== "function") return null;
      return B.bench({ readJSON: readJSON, now: Date.now(), apps: on, montage: root.MontageCore || null });
    }, function () { return null; });
  }
  // Πίνακας proposal 25 (BR-TODAY-83): Publishing's titles in the works
  // (provider stages(ctx)); null when it is off.
  function pubStages() {
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), now = Date.now(), today = A.ymdOf(new Date(now));
    var app = todayApps().filter(function (a) { return a.id === "publish" && A.appOn(data, a.id); })[0];
    if (!app) return Promise.resolve(null);
    return loadApp(app, version).then(function () {
      var p = provider("publish");
      if (!p || typeof p.stages !== "function") return null;
      var ctx = { today: today, now: now, lang: lang(), readJSON: readJSON, readRaw: readRaw, strict: false };
      try { return { today: today, v: p.stages(ctx) || [] }; } catch (x) { return null; }
    });
  }
  // Πίνακας proposal 24 (BR-TODAY-82): Newsletter's next send and new
  // subscribers per list (provider pulse(ctx)); null when it is off.
  function newsPulse() {
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), now = Date.now(), today = A.ymdOf(new Date(now));
    var app = todayApps().filter(function (a) { return a.id === "newsletter" && A.appOn(data, a.id); })[0];
    if (!app) return Promise.resolve(null);
    return loadApp(app, version).then(function () {
      var p = provider("newsletter");
      if (!p || typeof p.pulse !== "function") return null;
      var ctx = { today: today, now: now, lang: lang(), readJSON: readJSON, readRaw: readRaw, strict: false };
      try { return p.pulse(ctx); } catch (x) { return null; }
    });
  }
  // Πίνακας proposal 23 (BR-TODAY-81): mail from clients per account,
  // counts only (Mail's provider clients(ctx)); null when Mail is off,
  // { strict: true } under Sensitive work.
  function mailClients() {
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), now = Date.now(), today = A.ymdOf(new Date(now));
    var app = todayApps().filter(function (a) { return a.id === "mail" && A.appOn(data, a.id); })[0];
    if (!app) return Promise.resolve(null);
    if (strictOn()) return Promise.resolve({ strict: true });
    return loadApp(app, version).then(function () {
      var p = provider("mail");
      if (!p || typeof p.clients !== "function") return null;
      var ctx = { today: today, now: now, lang: lang(), readJSON: readJSON, readRaw: readRaw, strict: false };
      try { return Promise.resolve(p.clients(ctx)).then(function (r) { return r || []; }, function () { return null; }); } catch (x) { return null; }
    });
  }
  // Πίνακας proposal 28 (BR-TODAY-78): Claude's changes through orOS
  // Gate since the start of today, from every device (orosGate.changes,
  // synced), newest first: when, which app, which tool, how many items,
  // from which device, undone or can be undone. null without the Gate.
  function gateChanges() {
    var G = root.orosGate, l = [], names = {};
    if (!G || typeof G.changes !== "function") return null;
    try { l = G.changes(); } catch (x) { return null; }
    try { (typeof G.apps === "function" ? G.apps() : []).forEach(function (a) { if (a && a.id) names[a.id] = String(a.name || ""); }); } catch (x) {}
    // Undo is offered only where Settings shows the change list (the Gate
    // is on on this device).
    var pref = readJSON("oros-gate"), here = !!(pref && pref.on === true);
    var d = new Date(), from = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    return (Array.isArray(l) ? l : []).filter(function (e) { return e && typeof e.t === "number" && e.t >= from && typeof e.id === "string"; })
      .slice(0, 40).map(function (e) {
        var app = typeof e.app === "string" ? e.app.slice(0, 40) : "";
        return { id: e.id.slice(0, 30), t: e.t, app: app, name: (names[app] || app).slice(0, 60), n: typeof e.n === "string" ? e.n.slice(0, 40) : "",
                 k: typeof e.k === "number" && e.k > 0 ? Math.floor(e.k) : 0, dv: typeof e.dv === "string" ? e.dv.slice(0, 40) : "",
                 done: !!e.done, undo: here && !!e.undo };
      });
  }
  // ---------- Πίνακας Λ5–Λ28 (BR-TODAY-88, Chris 2026-12-23 «Ναι σε όλα») ----------
  // The rows the Village (Claude/Κοινό/shared/office) shows too, from
  // orOS's own apps: each runs one provider method with the summary's
  // switches; null when that app is off or has no such method.
  function provCall(appId, fn, args) {
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), now = Date.now(), today = A.ymdOf(new Date(now));
    var app = todayApps().filter(function (a) { return a.id === appId && A.appOn(data, a.id); })[0];
    if (!app) return Promise.resolve(null);
    return loadApp(app, version).then(function () {
      var p = provider(appId);
      if (!p || typeof p[fn] !== "function") return null;
      var ctx = { today: today, now: now, lang: lang(), readJSON: readJSON, readRaw: readRaw,
                  addDays: A.addDays, diff: A.diff, strict: strictOn() };
      try { return p[fn].apply(p, [ctx].concat(args || [])); } catch (x) { return null; }
    });
  }
  // Λ26: Kanban's boards (provider boards). Names stay out under
  // Sensitive work (a board may be named after a client).
  function boards() {
    return provCall("kanban", "boards").then(function (l) {
      if (!Array.isArray(l)) return null;
      if (!strictOn()) return l;
      return l.map(function (b, i) { return { id: b.id, name: "", n: i + 1, cols: b.cols.map(function (c) { return { id: c.id, n: "", k: c.k }; }), late: b.late, today: b.today }; });
    });
  }
  // Λ24: the Sticky Notes on the fridge (provider notes); their text
  // stays out under Sensitive work (only how many).
  function stickyNotes() {
    return provCall("stickies", "notes").then(function (l) {
      if (!Array.isArray(l)) return null;
      return strictOn() ? { strict: true, n: l.length } : { list: l };
    });
  }
  // Λ25: Timesheet's hours of this week, Monday → Sunday, and the daily
  // goal (provider days). No score.
  function tsWeek() {
    var d = new Date(), wd = (d.getDay() + 6) % 7, today = A.ymdOf(d), mon = A.addDays(today, -wd), sun = A.addDays(mon, 6);
    return provCall("timesheet", "days", [mon, sun]).then(function (o) {
      return o && typeof o === "object" ? { today: today, from: mon, to: sun, days: o.days || {}, goal: o.goal || 0 } : null;
    });
  }
  // Λ9: Calendar's own events of the next `days` days (provider next);
  // titles and places stay out under Sensitive work.
  function nextEvents(days) {
    return provCall("calendar", "next", [days]).then(function (l) {
      if (!Array.isArray(l)) return null;
      if (!strictOn()) return l;
      return l.map(function (x) { return { id: x.id, date: x.date, start: x.start, end: x.end, title: "", place: "", note: "", label: x.label, occ: x.occ }; });
    });
  }
  // Λ22: the next break of Settings › Screen time › Breaks (BRK-1,
  // device-local "oros-breaks", read only): minutes of use left until
  // the eyes and the stand-up reminders, -1 for one that is off; null
  // when both are off or the timer is not loaded on this device.
  function breakNext() {
    var raw = readJSON("oros-breaks"), B = root.OrosBreaks;
    if (!raw || typeof raw !== "object" || (raw.eyes !== true && raw.stand !== true)) return null;
    if (!B || typeof B.left !== "function") return null;
    try { var l = B.left(raw); return { eyes: typeof l.eyes === "number" ? l.eyes : -1, stand: typeof l.stand === "number" ? l.stand : -1, every: typeof raw.every === "number" ? raw.every : 0 }; } catch (x) { return null; }
  }
  // Λ8: the Gate approvals waiting for the owner (GATE-INBOX,
  // orosGate.waiting): kind, tool, app, how many, when asked; no
  // paths or reasons. null without the Gate.
  function gateWaiting() {
    var G = root.orosGate, l = [];
    if (!G || typeof G.waiting !== "function") return null;
    try { l = G.waiting(); } catch (x) { return null; }
    var pref = readJSON("oros-gate");
    if (!(pref && pref.on === true)) return null;
    return (Array.isArray(l) ? l : []).slice(0, 30).map(function (it) {
      return { id: String(it.id || "").slice(0, 40), kind: it.kind === "folder" || it.kind === "delete" ? it.kind : "screen",
               tool: typeof it.tool === "string" ? it.tool.slice(0, 40) : "", app: typeof it.app === "string" ? it.app.slice(0, 40) : "",
               n: typeof it.n === "number" && it.n > 0 ? Math.floor(it.n) : 0, asked: typeof it.asked === "number" ? it.asked : 0,
               exp: typeof it.exp === "number" ? it.exp : 0 };
    });
  }
  var STATS_APPS = ["budget", "invoices", "shop", "habits"];
  function stats() {
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var data = read(), now = Date.now(), today = A.ymdOf(new Date(now));
    var apps = todayApps().filter(function (a) { return STATS_APPS.indexOf(a.id) >= 0 && A.appOn(data, a.id); });
    if (!apps.length) return Promise.resolve(null);
    if (strictOn()) return Promise.resolve({ strict: true });
    return Promise.all(apps.map(function (a) { return loadApp(a, version); })).then(function () {
      var ctx = { today: today, now: now, lang: lang(), readJSON: readJSON, readRaw: readRaw,
                  addDays: A.addDays, diff: A.diff, strict: false };
      var out = {}, any = false;
      ["budget", "invoices", "shop", "habits"].forEach(function (id) {
        if (!apps.some(function (a) { return a.id === id; })) return;
        var p = provider(id), r = null;
        if (p && typeof p.stats === "function") { try { r = p.stats(ctx); } catch (x) { r = null; } }
        if (id === "budget" && r && r.cur) ctx.cur = r.cur;
        if (r) { out[id] = r; any = true; }
      });
      return any ? out : null;
    });
  }
  function agendaApps() {
    return todayApps().map(function (a) { return a.id; }).filter(function (id) { return !NEVER_AGENDA[id]; });
  }

  function open(appId, target) {
    appId = String(appId || "");
    if (!A.ID_RE.test(appId)) return;
    var p = provider(appId);
    if (p && typeof p.open === "function") {
      try { p.open(target === undefined ? null : target, root); return; } catch (e) {}
    }
    if (typeof root.__orosOpenAt === "function") root.__orosOpenAt(appId, target === undefined ? null : target);
  }

  // "Done": the app itself does the write, with its own code, when it
  // receives { done } (To-Do: the tick; Plant Care: logTask). Today
  // only opens it.
  function done(appId, payload) {
    appId = String(appId || "");
    if (!A.ID_RE.test(appId) || payload === null || typeof payload !== "object") return;
    if (typeof root.__orosOpenAt === "function") root.__orosOpenAt(appId, { done: payload });
  }

  // A suggested action (BR-TODAY-15): an action Today cleaned
  // (OrosTodayAgg.cleanAct). "open" goes through the app's Today
  // provider like a row's title; "at" straight to the app's own
  // __orosOpenAt receiver. The app does the work with its own code
  // (a dialog, or a change with Undo); Today never writes.
  function act(a) {
    var c = A.cleanAct(a, a && a.app);
    if (!c) return;
    if (c.via === "open") { open(c.app, c.target); return; }
    if (typeof root.__orosOpenAt === "function") root.__orosOpenAt(c.app, c.target);
  }

  // ---------- The daily notice ----------
  function isSettled(now) {
    var s = S(), connected = false, unlocked = false;
    try { connected = !!(s && s.isConnected()); } catch (e) {}
    try { unlocked = !!(s && s.hasPassphrase()); } catch (e) {}
    return A.settled({
      connected: connected, unlocked: unlocked, online: navigator.onLine !== false,
      now: now, bootAt: bootAt, syncAt: sync.at, failAt: sync.failAt
    });
  }
  function registered() {
    var list = allApps();
    for (var i = 0; i < list.length; i++) if (list[i].id === "today") return true;
    return false;
  }
  function inboxHas(key) {
    var N = root.orosNotifs;
    try {
      var items = N.getSlice().items;
      for (var i = 0; i < items.length; i++) if (items[i].dedupKey === key) return true;
    } catch (e) {}
    return false;
  }
  function tick() {
    if (building || !registered()) return;
    var N = root.orosNotifs;
    if (!(N && typeof N.emit === "function")) return;
    var data = read(), local = readLocal(), now = Date.now();
    eveTick(N, data, local, now);
    var step = A.decide({
      on: data.on.v, hour: data.hour.v, now: now, last: local.last,
      settled: isSettled(now), emptyAt: emptyAt, syncAt: sync.at
    });
    if (step !== "build") return;
    building = build(true).then(function (res) {
      if (res.today !== A.ymdOf(new Date())) return;      // midnight passed while building
      if (!A.worthNotice(res.counts)) { emptyAt = Date.now(); return; }
      return firstNames(res, data).then(function (names) {
        var txt = A.noticeText(res.counts, fullLang(), names);
        var id = N.emit({
          ns: "today",
          key: "day-" + res.today,
          type: "reminder",
          title: txt.title,
          body: txt.body,
          deepLink: "today:" + res.today
        });
        writeLocal({ last: res.today, sent: !!id || inboxHas("today:day-" + res.today), eve: readLocal().eve });
      });
    }).then(function () { building = null; }, function () { building = null; emptyAt = Date.now(); });
  }

  // ---------- W10 (BR-TODAY-31): names in the notices ----------
  // The first three of «ΤΩΡΑ» (today/signal.js, loaded on first need
  // from the precache), with the Dashboard's synced snoozes and mutes
  // and this device's privacy areas. Never a sensitive app's row (an
  // app kept out of search), never under Sensitive work, never with
  // "Name the first three" off. → Promise<[title]>
  function signals() {
    if (root.OrosSignal) return Promise.resolve(root.OrosSignal);
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    return loadOne("today/signal.js" + (version ? "?v=" + encodeURIComponent(version) : "")).then(function () { return root.OrosSignal || null; });
  }
  function attnStateFor(Sg) {
    var loc = readJSON("oros-today-attn"), sy = attn();
    loc = loc && typeof loc === "object" ? loc : {};
    return Sg.normState({ areas: loc.areas, s: sy.s, mute: sy.mute });
  }
  function hiddenApps(res) {
    var off = {};
    (res.apps || []).forEach(function (a) { if (a.sensitive) off[a.id] = 1; });
    return off;
  }
  function firstNames(res, data) {
    if (!A.namesOf(data) || strictOn()) return Promise.resolve([]);
    return signals().then(function (Sg) {
      if (!Sg) return [];
      var off = hiddenApps(res), plain = {}, g = res.groups || {};
      // The row's own title (a signal's title also carries its detail line).
      (g.overdue || []).concat(g.today || []).forEach(function (r) {
        if (r && r.app) plain[r.app + ":" + String(r.id == null ? "" : r.id).replace(/[^A-Za-z0-9._:-]/g, "_").slice(0, 60)] = r.title;
      });
      var r = Sg.rank([Sg.fromRows(res, {})], attnStateFor(Sg), res.today);
      return r.now.filter(function (x) { return x.app && !off[x.app]; }).slice(0, A.NOTICE_NAMES).map(function (x) { return plain[x.id] || x.title; });
    }, function () { return []; });
  }
  function eveNames(res, rows, data) {
    if (!A.namesOf(data) || strictOn()) return Promise.resolve([]);
    return signals().then(function (Sg) {
      if (!Sg) return [];
      var off = hiddenApps(res), st = attnStateFor(Sg), names = {};
      (res.apps || []).forEach(function (a) { names[a.id] = a.name; });
      return rows.filter(function (r) {
        return r.app && !off[r.app] && Sg.areaOn(st, Sg.APP_AREA[r.app]) && !st.mute[names[r.app] || r.app];
      }).slice(0, A.NOTICE_NAMES).map(function (r) { return r.title + (r.time ? " " + r.time : ""); });
    }, function () { return []; });
  }
  // The evening notice: off by default (Settings of the Dashboard),
  // once a day from the evening hour (0 = no evening view, no notice),
  // only when something is on tomorrow. ns "today", key "eve-<ymd>".
  var eveBusy = false;
  function eveTick(N, data, local, now) {
    var hour = A.eveOf(data), today = A.ymdOf(new Date(now));
    if (eveBusy || !data.on.v || !A.nightOf(data) || !hour || local.eve === today) return;
    if (new Date(now).getHours() < hour || !isSettled(now)) return;
    eveBusy = true;
    build(true).then(function (res) {
      if (res.today !== A.ymdOf(new Date())) { eveBusy = false; return; }
      var rows = A.tomorrowRows(res);
      return eveNames(res, rows, data).then(function (names) {
        eveBusy = false;
        var txt = A.eveText(rows, fullLang(), names), cur = readLocal();
        if (txt) N.emit({ ns: "today", key: "eve-" + res.today, type: "reminder", title: txt.title, body: txt.body,
                          deepLink: "today:" + A.addDays(res.today, 1) });
        writeLocal({ last: cur.last, sent: cur.sent, eve: res.today });
      });
    }).then(null, function () { eveBusy = false; });
  }

  // The manual unlock pulls directly (no auto-sync event): the shell
  // calls this when that pull ends.
  function syncSettled(ok) {
    if (ok === false) sync.failAt = Date.now();
    else { sync.at = Date.now(); changed("sync"); }
  }

  // Should the shell's own morning reminder for `ns` stay quiet?
  // Only when Today is on, the "quiet the morning reminders" setting is
  // on and that app is in the summary, and then:
  //   - today's summary notice is in the inbox → quiet;
  //   - today is decided without a notice (empty day, notices off) → ring;
  //   - not decided yet, from the start hour on → hold (the reminder
  //     engines simply try again on a later tick), while the summary is
  //     being built or is about to be, and never longer than
  //     SYNC_WAIT_MS after the boot (a locked device does not hold the
  //     reminders back for good).
  function absorbs(ns) {
    ns = String(ns || "");
    if (!A.ID_RE.test(ns)) return false;
    var data = read();
    if (!data.on.v || !data.absorb.v || !A.appOn(data, ns) || !registered()) return false;
    var mine = false, list = todayApps();
    for (var i = 0; i < list.length; i++) if (list[i].id === ns) mine = true;
    if (!mine) return false;
    var now = Date.now(), d = new Date(now), today = A.ymdOf(d), local = readLocal();
    if (local.last === today) return local.sent;
    if (d.getHours() < data.hour.v) return false;
    if (emptyAt && A.ymdOf(new Date(emptyAt)) === today) return false;   // nothing to say today (yet)
    return !!building || now - bootAt < A.SYNC_WAIT_MS;
  }

  function onChange(fn) {
    if (typeof fn !== "function") return function () {};
    listeners.push(fn);
    return function () {
      var i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  }

  // ---------- W11 (BR-TODAY-32): the whole Dashboard for a reader ----------
  // app_summary "dashboard" (orOS Gate and the Assistant): what the
  // Dashboard shows now, only rows of the apps in `ids` (the apps that
  // reader may read): «ΤΩΡΑ» ranked as the Dashboard ranks it (snoozes,
  // mutes, privacy areas), what is late, today, the next days, and the
  // 30-day cash when Budget or Billing may be read. The Dashboard's
  // Hide amounts leaves the cash amounts out. Read only, only while orOS
  // is open (never from the closed copy). → Promise<object>
  var BOARD_NOW = 10, BOARD_ROWS = 40, BOARD_DAY = 15;
  function boardRow(r) {
    var o = { app: r.app, kind: r.kind, title: r.title };
    if (r.text) o.text = r.text;
    if (r.time) o.time = r.time;
    if (r.end) o.end = r.end;
    if (r.due) o.due = r.due;
    return o;
  }
  function cashCalc() {
    if (root.OrosTodayCash) return Promise.resolve(root.OrosTodayCash);
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    return loadOne("today/cash.js" + (version ? "?v=" + encodeURIComponent(version) : "")).then(function () { return root.OrosTodayCash || null; });
  }
  function board(ids) {
    var allow = {};
    (Array.isArray(ids) ? ids : []).forEach(function (id) { if (typeof id === "string") allow[id] = 1; });
    return build(false).then(function (res) {
      var g = res.groups || {};
      function keep(r) { return r && allow[r.app]; }
      var late = (g.overdue || []).filter(keep), today = (g.today || []).filter(keep);
      var soon = (g.soon || []).map(function (d) { return { day: d.day, rows: (d.rows || []).filter(keep) }; })
        .filter(function (d) { return d.rows.length; });
      var mine = { today: res.today, apps: res.apps, groups: { overdue: late, today: today, soon: soon } };
      var plain = {};
      late.concat(today).forEach(function (r) {
        plain[r.app + ":" + String(r.id == null ? "" : r.id).replace(/[^A-Za-z0-9._:-]/g, "_").slice(0, 60)] = r.title;
      });
      var loc = readJSON("oros-today-attn"), hide = !!(loc && typeof loc === "object" && loc.hide);
      var wantCash = allow.budget || allow.invoices;
      return Promise.all([
        signals().then(null, function () { return null; }),
        wantCash ? cash(30, Object.keys(allow)) : Promise.resolve(null),
        wantCash ? cashCalc().then(null, function () { return null; }) : Promise.resolve(null)
      ]).then(function (all) {
        var Sg = all[0], cin = all[1], C = all[2], out = { day: res.today };
        if (Sg) {
          var r = Sg.rank([Sg.fromRows(mine, { late1: "1 day late", lateN: "{n} days late", today: "due today", soon: "coming up" })], attnStateFor(Sg), res.today);
          out.now = r.now.concat(r.folded).slice(0, BOARD_NOW).map(function (x) {
            var o = { app: x.app, title: plain[x.id] || x.title };
            if (x.why) o.why = x.why;
            if (x.due) o.due = x.due;
            return o;
          });
          if (r.forgotten.length) out.forgotten = r.forgotten.length;
          if (r.hidden) out.snoozed_or_muted = r.hidden;
        }
        out.late = late.slice(0, BOARD_ROWS).map(boardRow);
        out.today = today.slice(0, BOARD_ROWS).map(boardRow);
        out.next_days = soon.map(function (d) { return { day: d.day, items: d.rows.slice(0, BOARD_DAY).map(boardRow) }; });
        if (cin && cin.strict) out.cash = "hidden during Sensitive work";
        else if (cin && C) {
          var f = C.forecast(cin, res.today, 30);
          if (f && hide) out.cash = { hidden_amounts: true, below_zero_on: f.neg || undefined, moves: f.next.length };
          else if (f) out.cash = { currency: f.cur, now: f.known ? f.start / 100 : undefined, in_30_days: f.end / 100, lowest: f.low.a / 100,
            lowest_on: f.low.d, below_zero_on: f.neg || undefined, money_in: f.ins / 100, money_out: f.outs / 100,
            late_owed_to_owner: f.late.in / 100, late_to_pay: f.late.out / 100,
            next: f.next.map(function (m) { return { day: m.d, amount: m.a / 100, what: m.t, app: m.app }; }) };
        }
        var used = {};
        late.concat(today).forEach(function (r) { used[r.app] = 1; });
        soon.forEach(function (d) { d.rows.forEach(function (r) { used[r.app] = 1; }); });
        if (out.cash && typeof out.cash === "object") { if (allow.budget) used.budget = 1; if (cin && cin.moves && cin.moves.some(function (m) { return m.app === "invoices"; })) used.invoices = 1; }
        out.apps = Object.keys(used).sort();
        out.note = "What the owner's Dashboard shows now (only apps you may read): now = what needs them first, in the Dashboard's order. Read only.";
        return out;
      });
    });
  }

  // ---------- W12 (BR-TODAY-33): AI use for the Dashboard ----------
  // The smart bar's own AI-BAL and CLAUDE-CARD figures (smartbar-apps.js
  // aiSummary / claudeSummary, loaded from the precache on first need):
  // the Assistant's use this month on the person's own keys (nothing
  // while the Assistant is locked) and Claude's requests through orOS
  // Gate today. Money is left out under Sensitive work. Device-local,
  // read only. → Promise<null | { ai, claude, money, usage }>
  function aiUse() {
    var e = env(), version = "";
    try { version = e ? e.version : ""; } catch (x) {}
    var P = root.orosSmartBarApps;
    var p = P ? Promise.resolve(P) : loadOne("smartbar-apps.js" + (version ? "?v=" + encodeURIComponent(version) : "")).then(function () { return root.orosSmartBarApps || null; });
    return p.then(function (B) {
      if (!B || typeof B.aiSummary !== "function") return null;
      var now = Date.now(), d = new Date(now), locked = false;
      try { locked = !!(root.orosLock && root.orosLock.apps && root.orosLock.apps.state("assistant")); } catch (x) { locked = false; }
      var ai = locked ? null : B.aiSummary(readJSON("oros-assistant-prefs"), A.ymdOf(d).slice(0, 7), now);
      var wait = 0;
      try { wait = root.orosGate && typeof root.orosGate.waiting === "function" ? root.orosGate.waiting().length : 0; } catch (x) { wait = 0; }
      var cl = typeof B.claudeSummary === "function" ? B.claudeSummary(readJSON("oros-gate"), readJSON("oros-gate-log"), readJSON("oros-gate-changes"), wait,
        new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) : null;
      if (!ai && !cl) return null;
      return { ai: ai, claude: cl, money: !strictOn(), usage: B.CLAUDE_USAGE || "", free: B.TAVILY_FREE || 1000,
               names: ai ? ai.provs.map(function (x) { return typeof B.aiName === "function" ? B.aiName(x.pid) : x.pid; }) : [],
               bname: ai && ai.bal && typeof B.aiName === "function" ? B.aiName(ai.bal.pid) : "" };
    }, function () { return null; });
  }

  root.orosToday = {
    VERSION: "1.0.0",
    build: build,
    agenda: agenda,
    agendaApps: agendaApps,
    week: week,
    days: days,
    open: open,
    done: done,
    act: act,
    tick: tick,
    absorbs: absorbs,
    syncSettled: syncSettled,
    onChange: onChange,
    settings: function () { return read(); },
    setSetting: setSetting,
    attn: attn,
    setAttn: setAttn,
    marks: marks,
    setMarks: setMarks,
    vk: vk,
    setVk: setVk,
    cash: cash,
    stats: stats,
    timer: timer,
    unbilled: unbilled,
    runs: runs,
    runout: runout,
    tax: tax,
    syncInfo: syncInfo,
    onSync: onSync,
    gateChanges: gateChanges,
    autoRuns: autoRuns,           // BR-TODAY-90
    notifGroups: notifGroups,     // BR-TODAY-90
    openNotifs: openNotifs,       // BR-TODAY-90
    consign: consign,
    mailClients: mailClients,
    newsPulse: newsPulse,
    pubStages: pubStages,
    recentWork: recentWork,
    benchWork: benchWork,   // BENCH-1
    renewals: renewals,
    weekReport: weekReport,
    board: board,
    aiUse: aiUse,
    ship: ship,
    sites: sites, orderUrl: orderUrl, couponUrl: couponUrl, openItem: openItem,   // OPEN-1, OPEN-2
    boards: boards,
    stickyNotes: stickyNotes,
    tsWeek: tsWeek,
    nextEvents: nextEvents,
    breakNext: breakNext,
    gateWaiting: gateWaiting,
    strict: function () { return strictOn(); },   // Πίνακας proposal 10: names hide under Sensitive work
    askText: A.askText
  };
  registerSlice();
})(window);
