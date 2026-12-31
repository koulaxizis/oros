// ============================================================
// orOS Automations — shell side (wave A1)
// Runs in the SHELL window (index.html late bundle, after
// automations/core.js). It
//   - owns the synced slice "automations" (oros-automations-data):
//     the rules; the app edits them through window.orosAutomations;
//   - on the shell's clock tick (window.orosAutomations.tick, throttled
//     by the shell, no timer of its own) runs every rule that is due;
//   - a run = ONE notice (ns "automations", key = the run's key, so the
//     synced inbox runs it once on every device, AUTO-3). Its text is
//     the rule's "notify" lines; when the rule has other actions the
//     notice says what a tap does, and the tap (deep link
//     "automations:run:<key>", key = "<ruleId>@<when>") opens the receiving app's prefill
//     through its existing bridge (AUTO-2: nothing written elsewhere
//     until the person saves it there);
//   - keeps device-local "oros-automations-local" { done: {ruleId: key} }
//     (the last run this device handled) and "oros-automations-log"
//     (the last 50 runs on this device, for the app's Recent list).
// orOS closed = nothing runs; the next open runs a missed run once if
// it is under 36 hours old (honest limit, like Today).
// ============================================================
(function (root) {
  "use strict";
  var C = root.OrosAutoCore;
  if (!C) return;                                // stale bundle without core.js

  var KEY = "oros-automations-data";
  var LOCAL_KEY = "oros-automations-local";
  var LOG_KEY = "oros-automations-log";
  var LOG_MAX = 50;
  var SAID_KEY = "oros-automations-said";       // device-local: what a signal run said, for its tap
  var SAID_MAX = 50;
  var DAY_CAP = 20;                              // signal runs per rule per day on this device
  var REF_KEY = "oros-automations-ref";          // device-local: the file a bridge.* run is about (item 25)
  var REF_MAX = 50;
  var SEEN_MAX = 200;                            // BR-EV-2: signal runs remembered on this device
  var bootAt = Date.now();
  var listeners = [];

  function S() { return root.orosSync || null; }
  function env() { return root.orosTodayEnv || null; }
  function lang() {
    var I = root.orosI18n, l = "";
    if (I) { try { l = I.lang(); } catch (x) {} }
    if (!l) { var e = env(); try { l = e ? e.lang() : ""; } catch (x) {} }
    return l || "en";
  }

  // ---------- Synced slice ----------
  function read() {
    try { return C.normalize(JSON.parse(localStorage.getItem(KEY))); }
    catch (e) { return C.empty(); }
  }
  function write(d) {
    try { localStorage.setItem(KEY, C.serialize(d)); return true; }
    catch (e) { return false; }
  }
  function sliceGet() { return read(); }
  function sliceSet(d) {                          // R6: a pull never marks dirty
    if (!d || typeof d !== "object") return;
    var cur = read(), next = C.merge(cur, d);
    if (C.serialize(next) === C.serialize(cur)) return;
    write(next);
    changed("rules");
  }
  // The app's edits: → true when saved (false = storage full).
  function save(next) {
    var cur = read(), clean = C.normalize(next);
    if (C.serialize(clean) === C.serialize(cur)) return true;
    if (!write(clean)) return false;
    var s = S();
    if (s && typeof s.markDirty === "function") s.markDirty();
    changed("rules");
    return true;
  }
  function registerSlice() {
    var s = S();
    if (!s || typeof s.registerSlice !== "function") { setTimeout(registerSlice, 100); return; }
    // No storage-key proxy: this module is always live in the shell.
    s.registerSlice("automations", sliceGet, sliceSet, null, C.merge);
  }

  function changed(why) { listeners.slice().forEach(function (fn) { try { fn(why); } catch (e) {} }); }
  function onChange(fn) {
    if (typeof fn !== "function") return function () {};
    listeners.push(fn);
    return function () { var i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
  }

  // ---------- Device-local state ----------
  function readLocal() {
    try {
      var o = JSON.parse(localStorage.getItem(LOCAL_KEY));
      var done = {};
      if (o && o.done && typeof o.done === "object") {
        Object.keys(o.done).forEach(function (k) {
          if (C.ID_RE.test(k) && typeof o.done[k] === "string" && o.done[k].length <= 90) done[k] = o.done[k];
        });
      }
      var day = o && typeof o.day === "string" ? o.day : "", cnt = {};
      if (o && o.cnt && typeof o.cnt === "object") {
        Object.keys(o.cnt).forEach(function (k) { if (C.ID_RE.test(k) && typeof o.cnt[k] === "number") cnt[k] = o.cnt[k]; });
      }
      var lk = {};                              // SB2: the last signal run this device handled, per rule
      if (o && o.lk && typeof o.lk === "object") {
        Object.keys(o.lk).forEach(function (k) { if (C.ID_RE.test(k) && typeof o.lk[k] === "string" && o.lk[k].length <= 90) lk[k] = o.lk[k]; });
      }
      // BR-EV-2: the last signal runs this device handled (any rule), so a
      // state the shell watches (several overdue invoices) is one run each
      var sk = o && Array.isArray(o.sk) ? o.sk.filter(function (k) { return typeof k === "string" && k.length <= 90; }).slice(-SEEN_MAX) : [];
      return { done: done, day: day, cnt: cnt, lk: lk, sk: sk };
    } catch (e) { return { done: {}, day: "", cnt: {}, lk: {}, sk: [] }; }
  }
  function writeLocal(o) { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(o)); } catch (e) {} }
  function readLog() {
    try {
      var a = JSON.parse(localStorage.getItem(LOG_KEY));
      return Array.isArray(a) ? a.filter(function (x) {
        return x && typeof x.r === "string" && typeof x.at === "number" && typeof x.k === "string";
      }).slice(0, LOG_MAX) : [];
    } catch (e) { return []; }
  }
  // what: "sent" | "off" (notices off) | "skip" (an app is missing) | "run" (tapped) | "late"
  //       | "outErr" (a push or webhook step was not delivered)
  function log(rule, key, at, what) {
    var a = readLog();
    a.unshift({ r: rule.id, n: rule.name || "", k: key, at: at, t: Date.now(), w: what });
    try { localStorage.setItem(LOG_KEY, JSON.stringify(a.slice(0, LOG_MAX))); } catch (e) {}
    changed("log");
  }

  // ---------- Apps ----------
  function installed() {
    var e = env();
    try { return e ? e.apps().map(function (a) { return a.id; }) : []; } catch (x) { return []; }
  }
  function appName(id) {
    var e = env();
    try {
      var list = e ? e.apps() : [];
      for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].name;
    } catch (x) {}
    // NOTIF-TASK K1: notice sources that are not apps (rules made from
    // a notice's «Always do this»): programs on the computer, orOS itself.
    if (id === "system") return "orOS";
    if (id === "programs" && typeof root.t === "function") { var pg = root.t("notifs.grp.programs"); if (pg && pg !== "notifs.grp.programs") return pg; }
    return id;
  }
  function registered() { return installed().indexOf("automations") >= 0; }

  // ---------- Running ----------
  function inboxHas(dedupKey) {
    var N = root.orosNotifs;
    try {
      var items = N.getSlice().items;
      for (var i = 0; i < items.length; i++) if (items[i].dedupKey === dedupKey) return true;
    } catch (e) {}
    return false;
  }
  function tick() {
    if (!registered()) return;
    routinesTick();
    var N = root.orosNotifs;
    if (!(N && typeof N.emit === "function")) return;
    var data = read(), local = readLocal(), now = Date.now(), apps = installed(), l = lang(), touched = false;
    data.rules.forEach(function (rule) {
      var d = C.due(rule, now, local.done[rule.id] || "", bootAt);
      if (!d) return;
      local.done[rule.id] = d.key;
      touched = true;
      runLocal(rule);                                          // SB2: pause / chime on every device
      var arch = (rule["do"] || []).filter(function (a) { return a.a === "archive"; });
      if (arch.length) tidyAdd(arch.map(function (a) { return { r: rule.id, k: d.key, s: a, rank: 4 }; }));   // FILES-1: each computer its own folders
      if (C.quiet(rule)) return;                               // FILES-1: only file and local steps, no notice (the outcome is logged)
      if (inboxHas("automations:" + d.key)) return;           // another device ran it
      if (!C.runnable(rule, apps, C.destOf(data))) { log(rule, d.key, d.at, "skip"); return; }   // AUTO-5
      var txt = C.notice(rule, d.at, l, appName);
      var id = N.emit({
        ns: "automations",
        key: d.key,
        type: "reminder",
        title: txt.title,
        body: txt.body,
        deepLink: C.pending(rule).length ? "automations:run:" + d.key : "automations:open"
      });
      log(rule, d.key, d.at, id ? (d.late ? "late" : "sent") : "off");
      if (id) sendOut(rule, d.key, d.at, l, "");
      if (id) runSelf(rule, d.key);
    });
    // Forget rules that are gone, so the record stays small.
    Object.keys(local.done).forEach(function (k) { if (!C.find(data, k)) { delete local.done[k]; touched = true; } });
    if (touched) writeLocal(local);
    watch(data, now);
  }

  // ---------- SB2: steps this device does by itself ----------
  // pause = everything that plays in orOS (the shell's
  // __orosPauseAll: music, podcasts, radio, Sound Mixer); sound = a
  // short two-note chime (Web Audio, quiet; never while a focus mode keeps Automations silent).
  function runLocal(rule) {
    (rule && rule["do"] || []).forEach(function (a) {
      if (a.a === "pause" && typeof root.__orosPauseAll === "function") { try { root.__orosPauseAll(); } catch (e) {} }
      if (a.a === "sound") chime();
      if (a.a === "focus") focusStep(a);
      if (a.a === "mix") mixStep(a);
      if (a.a === "cards" && root.orosSmartBar && typeof root.orosSmartBar.showOnly === "function") {   // CARD-SETS
        try { root.orosSmartBar.showOnly(a.kinds); } catch (e) {}
      }
    });
  }
  // Focus F4 (D5): turn a focus mode on or off. At most once a minute on
  // this device, so two rules that start each other's mode cannot ping-pong.
  var focusAt = 0;
  function focusStep(a) {
    var F = root.orosFocus, now = Date.now();
    if (!F || typeof F.start !== "function" || now - focusAt < 60000) return;
    focusAt = now;
    try {
      if (a.mode === "off") F.stop();
      else F.start(a.mode, { until: a.min ? now + a.min * 60000 : 0 });
    } catch (e) {}
  }
  // MIX-M4: play the Sound Mixer's desk mix or a saved one on
  // this device (the engine lives in this window, so it keeps playing
  // when no app is open). Reads the Mixer's data, never writes it.
  // "off" pauses only what an Automations step started.
  function mixStep(a) {
    var N = root.orosNotifs;
    try { if (a.mix !== "off" && N && N.silent && N.silent("automations")) return; } catch (e) {}
    var rd = function (k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
    var prefs = rd("oros-mixer-prefs") || {}, mix = null, label = a.name || "";
    if (a.mix === "desk") mix = prefs.mix;
    else if (a.mix.indexOf("s:") === 0) {
      var d = rd("oros-mixer-data"), id = a.mix.slice(2), tombs = d && d.tombs && typeof d.tombs === "object" ? d.tombs : {};
      ((d && Array.isArray(d.mixes)) ? d.mixes : []).forEach(function (x) {
        if (x && x.id === id && x.mix && !(tombs[id] >= x.m)) { mix = x.mix; label = String(x.name || label).slice(0, 40); }
      });
    }
    withMixer(function (h) {
      try {
        if (a.mix === "off") { if (h.state().playing && h.state().by === "auto") h.pause(); return; }
        var o = { vol: typeof prefs.vol === "number" ? prefs.vol : 70, mute: 0, label: label, by: "auto" };
        if (a.min) o.until = Date.now() + a.min * 60000;
        if (!mix || typeof mix !== "object") return;
        o.mix = JSON.parse(JSON.stringify(mix));
        h.play(o);
      } catch (e) {}
    });
  }
  function withMixer(done) {
    if (root.__orosMixerHost) { done(root.__orosMixerHost); return; }
    if (typeof document === "undefined") return;
    var tag = document.querySelector("script[data-oros-mixer]"), sc = tag || document.createElement("script");
    sc.addEventListener("load", function () { if (root.__orosMixerHost) done(root.__orosMixerHost); });
    if (tag) return;
    var v = (document.querySelector('script[src*="automations/host.js"]') || {}).src || "";
    var m = /[?&]v=([^&#]+)/.exec(v);
    sc.setAttribute("data-oros-mixer", "1");
    sc.src = "mixer/engine.js" + (m ? "?v=" + m[1] : "");
    document.head.appendChild(sc);
  }
  var audio = null;
  function chime() {
    var N = root.orosNotifs;
    try { if (N && (N.silent ? N.silent("automations") : (N.dnd && N.dnd().on))) return; } catch (e) {}
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return;
    try {
      audio = audio || new AC();
      if (audio.state === "suspended" && audio.resume) audio.resume();
      var t0 = audio.currentTime + 0.02;
      [[880, 0], [1318.5, 0.18]].forEach(function (n) {
        var o = audio.createOscillator(), g = audio.createGain();
        o.type = "sine"; o.frequency.value = n[0];
        g.gain.setValueAtTime(0.0001, t0 + n[1]);
        g.gain.exponentialRampToValueAtTime(0.18, t0 + n[1] + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + n[1] + 0.6);
        o.connect(g); g.connect(audio.destination);
        o.start(t0 + n[1]); o.stop(t0 + n[1] + 0.65);
      });
    } catch (e) {}
  }

  // ---------- SB2: what the shell watches itself ----------
  // Only while a rule that is on asks for it, on the clock tick (30 s
  // throttle). event.soon: timed rows of today's summary (Today,
  // rebuilt at most every 2 minutes), never rows of apps kept out of
  // search; goal.spent: this month's expenses in Budget; goal.sales:
  // today's till sales in Stock (stock/pos-core.js, loaded once). Each
  // is a signal; matches() compares it with the rule's minutes or amount,
  // and the signal's key (the row and day, the month, the day) makes it
  // one run.
  var todayRes = null, todayAt = 0, todayBusy = false, posLoad = 0;
  function wants(data) {
    var o = {};
    data.rules.forEach(function (r) { if (r.on && r.when.t === "event" && /^(event\.soon|event\.ahead|sync\.|goal\.|invoices\.overdue$|todo\.open$|mail\.noreply$|claude\.run$)/.test(r.when.ev)) o[r.when.ev] = true; });
    return o;
  }
  function strictOn() { try { return !!(root.orosStrict && root.orosStrict.level()); } catch (e) { return false; } }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function money(cents, cur) {
    var I = root.orosI18n, loc = "en-GB";
    try { loc = I ? I.locale(lang()) : loc; } catch (e) {}
    try { return new Intl.NumberFormat(loc, { style: "currency", currency: cur }).format(cents / 100); }
    catch (e) { return (cents / 100).toFixed(2) + " " + cur; }
  }
  function readJSON(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function watch(data, now) {
    var w = wants(data);
    if (w["event.soon"]) watchSoon(now);
    if (w["event.ahead"]) watchAhead(data, now);
    if (w["todo.open"]) watchTodoOpen(now);
    if (w["mail.noreply"]) watchNoReply(now);
    if (w["claude.run"]) watchClaude(now);
    if (w["sync.error"] || w["sync.conflict"]) watchSync(w, now);
    if (w["goal.spent"]) {
      var SB = root.orosSmartBar && root.orosSmartBar.model;
      var d = new Date(now), ym = d.getFullYear() + "-" + pad(d.getMonth() + 1);
      var sp = SB ? SB.monthSpent(readJSON("oros-budget-data"), ym) : null;
      if (sp) signal("event", "goal.spent", "spent:" + ym, strictOn() ? "" : money(sp.cents, sp.cur), null, sp.cents);
    }
    if (w["invoices.overdue"]) {
      // BR-EV-2: documents that became overdue (invoices/core.js, in the
      // shell bundle); the amount stays out in sensitive work mode.
      var quiet = strictOn();
      C.overdueList(root.OrosInvoicesCore, readJSON("oros-invoices-data"), C.ymdOf(now)).forEach(function (x) {
        var said = [x.num, x.party, quiet ? "" : money(x.bal, x.cur)].filter(Boolean).join(" \u00b7 ");
        signal("event", "invoices.overdue", x.key, said, null, x.late);
      });
    }
    if (w["goal.sales"]) {
      var P = root.OrosStockPosCore;
      if (!P) { loadPos(); return; }
      var st = readJSON("oros-stock-data");
      if (!st || !Array.isArray(st.sales)) return;
      var ymd = C.ymdOf(now), rep = null;
      try { rep = P.zReport(st, ymd); } catch (e) { rep = null; }
      if (!rep || !rep.n) return;
      var cur = st.settings && /^[A-Z]{3}$/.test(st.settings.cur || "") ? st.settings.cur : "EUR";
      signal("event", "goal.sales", "sales:" + ymd, strictOn() ? "" : money(rep.g, cur), null, rep.g);
    }
  }
  function loadPos() {
    if (posLoad) return;
    posLoad = 1;
    var s = document.createElement("script");
    var v = (document.querySelector('script[src*="automations/host.js"]') || {}).src || "";
    var m = /[?&]v=([^&#]+)/.exec(v);
    s.src = "stock/pos-core.js" + (m ? "?v=" + m[1] : "");
    s.onerror = function () { posLoad = 0; };
    document.head.appendChild(s);
  }
  // Β3 event.ahead: Calendar's own agenda (orosToday.agenda, the same
  // provider as the summary: switches, locks and Sensitive work hold),
  // read at most once an hour, as far ahead as the widest rule asks.
  var aheadRes = null, aheadAt = 0, aheadBusy = false;
  function watchAhead(data, now) {
    var T = root.orosToday;
    if (!T || typeof T.agenda !== "function") return;
    var days = 1;
    data.rules.forEach(function (r) { if (r.on && r.when.t === "event" && r.when.ev === "event.ahead") days = Math.max(days, r.when.days || C.AHEAD_DEF); });
    if (!aheadBusy && (!aheadRes || now - aheadAt > 3600000 || aheadRes.days < days || aheadRes.day !== C.ymdOf(now))) {
      aheadBusy = true;
      var want = Math.min(31, days);
      T.agenda("calendar", want).then(function (rows) {
        aheadBusy = false; aheadAt = Date.now(); aheadRes = { days: want, day: C.ymdOf(Date.now()), rows: Array.isArray(rows) ? rows : [] };
        aheadSignals(Date.now());
      }, function () { aheadBusy = false; aheadAt = Date.now(); });
      return;
    }
    aheadSignals(now);
  }
  function aheadSignals(now) {
    var res = aheadRes;
    if (!res) return;
    var today = C.ymdOf(now), t0 = Date.parse(today + "T12:00:00"), quiet = strictOn();
    res.rows.forEach(function (r) {
      if (!r || r.kind === "info" || typeof r.due !== "string" || r.due <= today || typeof r.key !== "string") return;
      var left = Math.round((Date.parse(r.due + "T12:00:00") - t0) / 86400000);
      if (!(left >= 1)) return;
      signal("event", "event.ahead", "ahead:" + r.key + ":" + r.due, quiet ? "" : String(r.title || "") + " \u00b7 " + r.due, null, left);
    });
  }
  // Β7 todo.open: To-Do's own slice, read at most every 10 minutes (as
  // the shell's due reminders read it; nothing is written).
  var openAt = 0;
  function watchTodoOpen(now) {
    if (now - openAt < 600000) return;
    openAt = now;
    C.todoOpenList(readJSON("oros-todo-data"), now).forEach(function (x) {
      signal("event", "todo.open", x.key, x.text, null, x.n);
    });
  }
  // B4 mail.noreply: the device-local list mail.js fills when it sends
  // (read-only here), at most every 10 minutes.
  var noReplyAt = 0;
  // NOTIF-TASK K4: Claude's routine runs (CR-1 run files on the orOS
  // disk), read every 10 minutes while a rule follows claude.run;
  // automations/claude.js is loaded the first time (same ?v as this file).
  var crAt = 0, crBusy = false, crLoad = 0;
  var CLAUDE_EV_MAX = 36 * 3600000;
  function claudeRuns(cb) {
    if (root.OrosClaudeRoutines) return cb(root.OrosClaudeRoutines);
    if (crLoad) return;
    crLoad = 1;
    var v = (document.querySelector('script[src*="automations/host.js"]') || {}).src || "";
    var m = /[?&]v=([^&#]+)/.exec(v);
    var sc = document.createElement("script");
    sc.src = "automations/claude.js" + (m ? "?v=" + m[1] : "");
    sc.onload = function () { if (root.OrosClaudeRoutines) cb(root.OrosClaudeRoutines); };
    sc.onerror = function () { crLoad = 0; };
    document.head.appendChild(sc);
  }
  function watchClaude(now) {
    var F = root.orosFS;
    if (crBusy || now - crAt < 600000 || !F || typeof F.ls !== "function") return;
    crBusy = true;
    crAt = now;
    claudeRuns(function (CR) {
      CR.loadAll(F).then(function (x) {
        crBusy = false;
        claudeSignals(x && x.runs, Date.now());
      }, function () { crBusy = false; });
    });
    if (!root.OrosClaudeRoutines && crLoad) setTimeout(function () { if (!root.OrosClaudeRoutines) crBusy = false; }, 15000);
  }
  function claudeSignals(runs, now) {
    (Array.isArray(runs) ? runs : []).forEach(function (r) {
      var l = r && r.last;
      if (!l || (l.out !== "findings" && l.out !== "failed") || !l.at || now - l.at > CLAUDE_EV_MAX || l.at > now + 600000) return;
      var text = [r.name, r.project, l.line].filter(function (x) { return x; }).join(" \u00b7 ");
      signal("event", "claude.run", "claude:" + r.key + ":" + l.at, text, l.url ? { url: l.url } : null);
    });
  }
  function watchNoReply(now) {
    if (now - noReplyAt < 600000) return;
    noReplyAt = now;
    C.noReplyList(readJSON(C.AWAIT_KEY), now).forEach(function (x) {
      signal("event", "mail.noreply", x.key, x.text, null, x.n);
    });
  }
  // Γ5/Β13: what file sync already records on this device. sync.error:
  // an error and no success for 15 minutes, once a day; sync.conflict:
  // each conflict copy the vault made (FILES-V, { path: hash }).
  function watchSync(w, now) {
    var V = root.orosVault, st = null;
    try { st = V && V.status ? V.status() : null; } catch (e) { st = null; }
    if (w["sync.error"] && st && st.usable && st.lastError && now - (st.lastOkAt || 0) > 15 * 60000) {
      signal("event", "sync.error", "syncerr:" + C.ymdOf(now), strictOn() ? "" : String(st.lastError).slice(0, 120), null, 0);
    }
    if (w["sync.conflict"]) {
      // The copies already there when a rule first watches on this
      // device are its baseline (like stock.low): only new ones count.
      var cm = readJSON("oros-vault-conflicts"), BK = "oros-automations-conflict-base", base = readJSON(BK), fresh = !base;
      if (!cm || typeof cm !== "object") cm = {};
      if (!base || typeof base !== "object") base = {};
      var keys = Object.keys(cm).slice(0, 200), next = {};
      keys.forEach(function (path) {
        var k = "conflict:" + path + ":" + String(cm[path]).slice(0, 64);
        next[k] = 1;
        if (fresh || base[k]) return;
        var name = path.slice(path.lastIndexOf("/") + 1);
        signal("event", "sync.conflict", k, strictOn() ? "" : name, null, 0);
      });
      if (fresh || keys.length !== Object.keys(base).length || keys.some(function (p) { return !base["conflict:" + p + ":" + String(cm[p]).slice(0, 64)]; })) {
        try { localStorage.setItem(BK, JSON.stringify(next)); } catch (e) {}
      }
    }
  }
  function watchSoon(now) {
    var T = root.orosToday;
    if (!T || typeof T.build !== "function") return;
    if (!todayBusy && (!todayRes || now - todayAt > 120000)) {
      todayBusy = true;
      T.build().then(function (res) { todayBusy = false; todayAt = Date.now(); todayRes = res; soonSignals(Date.now()); },
        function () { todayBusy = false; todayAt = Date.now(); });
    }
    soonSignals(now);
  }
  // Minutes from this minute to today's HH:MM, counted in real time,
  // so the night the clocks change still counts right: in March 03:02
  // does not exist and is 04:02 (3 min after 02:59); in October the
  // hour 03:00-03:59 comes twice and the second pass is tried too.
  // -1 when it is past or more than SOON_MAX away.
  function soonLeft(d, h, mi, base) {
    var at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, mi).getTime();
    var tries = [at], again = new Date(at + 3600000);
    if (again.getHours() === h && again.getMinutes() === mi) tries.push(again.getTime());
    for (var i = 0; i < tries.length; i++) {
      var left = Math.round((tries[i] - base) / 60000);
      if (left >= 0 && left <= C.SOON_MAX) return left;
    }
    return -1;
  }
  function soonSignals(now) {
    var res = todayRes;
    if (!res || !res.groups || res.today !== C.ymdOf(now)) return;
    var hidden = {};
    (res.apps || []).forEach(function (a) { if (a.sensitive) hidden[a.id] = true; });
    var d = new Date(now), base = now - now % 60000, quiet = strictOn();
    (res.groups.today || []).forEach(function (r) {
      if (!r || r.kind === "info" || hidden[r.app] || C.BLOCKED_APPS[r.app]) return;
      var m = /^(\d{2}):(\d{2})$/.exec(r.time || "");
      if (!m) return;
      var left = soonLeft(d, +m[1], +m[2], base);
      if (left < 0) return;
      signal("event", "event.soon", "soon:" + r.key + ":" + res.today + ":" + r.time, quiet ? "" : r.title + " · " + r.time, null, left);
    });
  }

  // ---------- Wave A5: steps that leave the device ----------
  // Only the device whose notice claimed the run (the synced inbox
  // holds it) sends, and only to an address the person allowed in the
  // editor (C.outbound returns null otherwise). No cookies, no
  // referrer, no redirects; a failure is logged, never retried.
  function sendOut(rule, key, at, l, said) {
    if (typeof fetch !== "function") return;
    C.outSteps(rule).forEach(function (a) {
      var q = C.outbound(a, rule, at, l, said);
      if (!q) return;
      try {
        fetch(q.url, { method: q.method, headers: q.headers, body: q.body, mode: "cors", credentials: "omit", cache: "no-store",
                       redirect: "error", referrerPolicy: "no-referrer", keepalive: true })
          .then(function (res) { if (!res.ok) log(rule, key, at, "outErr"); }, function () { log(rule, key, at, "outErr"); });
      } catch (e) { log(rule, key, at, "outErr"); }
    });
  }

  // ---------- Wave A2: rules that follow what happens (BR-EV) ----------
  // A signal = a notice another app posted on THIS device (notifications.js
  // calls notice() after its own emit; notices pulled from another
  // device do not come here, that device ran them) or an app's event
  // (window.orosEvents.emit). Each matching rule posts one notice keyed
  // by the signal's own key, so the synced inbox runs it once.
  function readSaid() {
    try { var o = JSON.parse(localStorage.getItem(SAID_KEY)); return o && typeof o === "object" ? o : {}; }
    catch (e) { return {}; }
  }
  function keepSaid(key, text) {
    var o = readSaid(), ks;
    o[key] = String(text || "").slice(0, 300);
    ks = Object.keys(o);
    while (ks.length > SAID_MAX) { delete o[ks.shift()]; }
    try { localStorage.setItem(SAID_KEY, JSON.stringify(o)); } catch (e) {}
  }
  function saidFor(key) { var t = readSaid()[key]; return typeof t === "string" ? t : ""; }
  // Item 25: { bridge: <file key>, name, kind, size } of a bridge.* run,
  // kept on this device for the tap (the file is on this computer only).
  function readRefs() {
    try { var o = JSON.parse(localStorage.getItem(REF_KEY)); return o && typeof o === "object" ? o : {}; }
    catch (e) { return {}; }
  }
  function keepRef(key, ref) {
    if (!ref || typeof ref.bridge !== "string" || !/^[0-9a-f]{16}$/.test(ref.bridge)) return;
    var name = typeof ref.name === "string" ? ref.name.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 255) : "";
    if (!name) return;
    var o = readRefs(), ks;
    o[key] = { bridge: ref.bridge, name: name, kind: ["pdf", "image"].indexOf(ref.kind) >= 0 ? ref.kind : "other",
               size: typeof ref.size === "number" && ref.size >= 0 ? Math.floor(ref.size) : 0 };
    ks = Object.keys(o);
    while (ks.length > REF_MAX) { delete o[ks.shift()]; }
    try { localStorage.setItem(REF_KEY, JSON.stringify(o)); } catch (e) {}
  }
  function refFor(key) { var r = readRefs()[String(key || "")]; return r && typeof r === "object" ? r : null; }
  function signal(kind, name, key, text, ref, num) {
    if (!registered()) return 0;
    if (kind !== "notice" && kind !== "event") return 0;
    if (typeof name !== "string" || typeof key !== "string" || !key) return 0;
    if (kind === "notice" && (name === "automations" || C.BLOCKED_APPS[name])) return 0;   // AUTO-4, no loops
    var N = root.orosNotifs;
    if (!(N && typeof N.emit === "function")) return 0;
    var said = typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    var sig = { kind: kind, name: name, key: key, text: said };
    if (typeof num === "number" && isFinite(num)) sig.n = num;
    if (ref && C.bridgeEvent(name) && typeof ref.folder === "string") sig.dir = ref.folder.slice(0, 1024);   // DIR-1
    if (ref && ref.att === true) sig.att = true;                                                              // B4 mail.in
    var link = ref && typeof ref.url === "string" && /^https:\/\/claude\.ai\//.test(ref.url) ? ref.url.slice(0, 400) : "";   // K4
    var data = read(), local = readLocal(), now = Date.now(), apps = installed(), l = lang(), n = 0, jobs = [];
    var today = C.ymdOf(now);
    if (local.day !== today) { local.day = today; local.cnt = {}; }
    data.rules.forEach(function (rule) {
      var rk = C.matches(rule, sig, now);
      if (!rk || local.lk[rule.id] === rk || local.sk.indexOf(rk) >= 0) return;   // SB2: this device already handled it
      local.lk[rule.id] = rk;
      local.sk.push(rk);
      if (local.sk.length > SEEN_MAX) local.sk.splice(0, local.sk.length - SEEN_MAX);
      runLocal(rule);                                          // SB2: pause / chime here
      var tj = ref && C.bridgeEvent(name) ? tidyJobs(rule, rk, ref) : [];
      jobs = jobs.concat(tj);                                  // FILES-1: the Bridge moves it, no tap
      if (C.quiet(rule)) { if (tj.length) n++; return; }       // and a rule of only such steps posts no notice (the outcome is logged)
      if (inboxHas("automations:" + rk)) return;
      if ((local.cnt[rule.id] || 0) >= DAY_CAP) return;
      local.cnt[rule.id] = (local.cnt[rule.id] || 0) + 1;
      if (!C.runnable(rule, apps, C.destOf(data))) { log(rule, rk, now, "skip"); return; }
      keepSaid(rk, said);
      if (ref && C.bridgeEvent(name)) keepRef(rk, ref);
      if (ref && typeof ref.day === "string" && C.validYmd(ref.day)) keepSaid(rk + "#day", ref.day);   // Β9
      var txt = C.notice(rule, now, l, appName, said);
      var cand = { ns: "automations", key: rk, type: "reminder", title: txt.title, body: txt.body,
                   deepLink: C.pending(rule).length ? "automations:run:" + rk : "automations:open" };
      if (link) cand.url = link;                               // K4: the bell's «Open the thread»
      var id = N.emit(cand);
      log(rule, rk, now, id ? "sent" : "off");
      if (id) sendOut(rule, rk, now, l, said);
      n++;
    });
    Object.keys(local.lk).forEach(function (k) { if (!C.find(data, k)) delete local.lk[k]; });
    writeLocal(local);
    if (jobs.length) tidyAdd(jobs.sort(function (a, b) { return a.rank - b.rank; }));
    return n;
  }
  var events = {
    // apps: window.parent.orosEvents.emit(name, key, text, extra). Unknown
    // names do nothing. extra.day ("YYYY-MM-DD", Β9: base.add's date) is
    // the day To-Do steps with "@-N" count from.
    emit: function (name, key, text, extra) {
      if (C.EVENTS.indexOf(name) < 0) return 0;
      var day = extra && typeof extra === "object" && C.validYmd(extra.day) ? extra.day : "";
      var ref = day ? { day: day } : null;
      if (extra && extra.att === true && name === "mail.in") ref = { att: true };   // B4
      return signal("event", name, String(key || "").slice(0, 200), text, ref);
    },
    names: function () { return C.EVENTS.slice(); }
  };

  // Do one action now (a tap in the app or on the notice is the
  // person's go-ahead). → true when a receiving app was opened (or, for
  // a file step, its reading started). key = the run, for a file step.
  // AS-RT wave 4: "routine" steps run by themselves on the device that
  // sent the notice (never on the others: the inbox has it there).
  function runSelf(rule, key) {
    (rule && rule["do"] || []).forEach(function (a) { if (a.a === "routine") routineStep(a, key); });
  }
  function routineStep(a, key) {
    var H = root.orosRoutineHost;
    function go(h) { return !!(h && typeof h.runAuto === "function" && h.runAuto(a.r, String(key || ""))); }
    if (H) return go(H);
    routinesTick();
    setTimeout(function () { go(root.orosRoutineHost); }, 2000);
    return true;
  }
  function runAction(action, at, said, key) {
    if (action && C.LOCAL[action.a]) { runLocal({ "do": [action] }); return true; }
    if (action && action.a === "archive") {           // FILES-1: Run (Β5) on this computer
      var rid = String(key || "").split("@")[0];
      if (!C.find(read(), rid)) return false;
      tidyAdd([{ r: rid, k: key || "now" + Date.now(), s: action, rank: 4 }]);
      return true;
    }
    if (action && C.SELF && C.SELF[action.a]) return routineStep(action, key || "now" + Date.now());
    var c = C.call(action, at || Date.now(), lang(), C.from(lang()), said, key ? saidFor(key + "#day") : "", C.destOf(read()));   // K2: a task goes where tasks go
    if (c && (c.fn === "bridgeFile" || c.fn === "bridgePrint")) return fileStep(c, refFor(key));
    if (!c || installed().indexOf(c.app) < 0) return false;
    if (c.fn === "calendarNew") {
      if (typeof root.__orosOpenCalendarNew !== "function") return false;
      root.__orosOpenCalendarNew(c.arg);
      return true;
    }
    if (c.fn === "budgetNew") return typeof root.__orosOpenBudgetNew === "function" && root.__orosOpenBudgetNew(c.arg) !== false;
    if (typeof root.__orosOpenAt !== "function") return false;
    root.__orosOpenAt(c.app, c.arg);
    return true;
  }
  // ---------- Item 25: the file a bridge.* run is about ----------
  var FILE_TARGET = {
    scanpdf: function (tok) { return { openFile: { token: tok } }; },
    files: function (tok, f) { return { importFile: { token: tok, name: f.name } }; },
    invoices: function (tok) { return { importPdf: { token: tok } }; }
  };
  // Words in core.js STRINGS ("file.*", every language with them).
  function fileSay(k, o) {
    var S0 = C.STRINGS, tb = S0[lang()] || S0.en, s = tb["file." + k] || S0.en["file." + k] || "";
    s = s.replace("{name}", o && o.name ? o.name : "").replace("{dir}", o && o.name ? o.name : "");
    var N = root.orosNotifs;
    try { if (N && typeof N.transient === "function") N.transient({ ns: "automations", title: s }); } catch (e) {}
  }
  function errKey(e) {
    var c = e && e.code;
    if (c === "changed" || c === "notfound") return "gone";
    if (c === "toolarge") return "big";
    return "off";
  }
  function fileStep(c, ref) {
    if (!ref) { fileSay("none"); return false; }
    var go = function (W) {
      if (c.fn === "bridgePrint") {
        W.print(ref).then(function () { fileSay("printed", ref); },
          function (e) { fileSay(e && (e.code === "noapp" || e.code === "failed") ? "noprint" : errKey(e)); });
        return;
      }
      if (installed().indexOf(c.app) < 0 || !FILE_TARGET[c.app]) return;
      W.readFile(ref).then(function (file) {
        var F = root.orosFileOpen, tok = F && typeof F.hand === "function" ? F.hand(file) : "";
        if (!tok || typeof root.__orosOpenAt !== "function") return;
        root.__orosOpenAt(c.app, FILE_TARGET[c.app](tok, file));
      }, function (e) { fileSay(errKey(e)); });
    };
    bridge().then(go, function () { fileSay("off"); });
    return true;
  }
  // ---------- FILES-1: file rules that orOS Bridge carries out ----------
  // move / verify (after a bridge.* event, for that file) and archive (a
  // timed rule) run here by themselves, one at a time, through Bridge
  // 0.19.0, which never deletes or replaces and takes at most 30 moves a
  // minute; a job it refused for the cap waits its turn ("nb"). The
  // queue is device-local (the files are on this computer) and keeps at
  // most TIDY_MAX jobs; the Bridge keeps the log and the undo.
  var TIDY_Q = "oros-automations-tidyq", TIDY_MAX = 300;
  var tidyBusy = false, tidyTimer = null, spent = {}, spentN = 0, limitSaid = 0, pickSaid = {};
  function readQ() {
    try { var a = JSON.parse(localStorage.getItem(TIDY_Q)); return Array.isArray(a) ? a.filter(function (j) { return j && typeof j.r === "string" && j.s; }) : []; }
    catch (e) { return []; }
  }
  function writeQ(q) { try { localStorage.setItem(TIDY_Q, JSON.stringify(q.slice(-TIDY_MAX))); } catch (e) {} }
  // The jobs one bridge.* run gives: its move and verify steps that fit the file.
  function tidyJobs(rule, rk, ref) {
    var f = { key: String(ref.bridge || ""), name: String(ref.name || ""), sub: typeof ref.sub === "string" ? ref.sub : "",
              top: typeof ref.top === "string" ? ref.top : String(ref.folder || ""), mtime: typeof ref.mtime === "number" ? ref.mtime : 0 };
    if (!/^[0-9a-f]{16}$/.test(f.key) || !f.name) return [];
    return (rule["do"] || []).filter(function (a) {
      return a.a === "verify" ? /\.sha256$/i.test(f.name) : a.a === "move" && C.fits(a, f);
    }).map(function (a) { return { r: rule.id, k: rk, s: a, f: f, rank: C.tidyRank(a) }; });
  }
  function tidyAdd(jobs) {
    if (!jobs.length) return;
    writeQ(readQ().concat(jobs));
    tidyPump();
  }
  function tidyPump() {
    if (tidyBusy) return;
    var q = readQ(), now = Date.now(), i = -1, soon = 0;
    for (var x = 0; x < q.length; x++) {
      if (!(q[x].nb > now)) { i = x; break; }
      soon = soon ? Math.min(soon, q[x].nb) : q[x].nb;
    }
    if (i < 0) {
      if (soon && !tidyTimer) tidyTimer = setTimeout(function () { tidyTimer = null; tidyPump(); }, Math.max(1000, soon - now));
      return;
    }
    var job = q.splice(i, 1)[0];
    writeQ(q);
    tidyBusy = true;
    var done = function () { tidyBusy = false; setTimeout(tidyPump, 0); };
    bridge().then(function (W) { return tidyOne(W, job); }).then(done, done);
  }
  function again(job, wait) {
    job.nb = Date.now() + Math.max(1000, wait || 60000);
    writeQ([job].concat(readQ()));
    if (Date.now() - limitSaid > 10 * 60000) { limitSaid = Date.now(); fileSay("limit"); }
  }
  function tidySay(k, o) {
    var S0 = C.STRINGS, tb = S0[lang()] || S0.en, s0 = tb["file." + k] || S0.en["file." + k] || "";
    Object.keys(o || {}).forEach(function (n) { s0 = s0.replace("{" + n + "}", String(o[n])); });
    return s0;
  }
  function tidyOne(W, job) {
    var rule = C.find(read(), job.r), step = C.cleanAction(job.s);
    if (!rule || !rule.on || !step || typeof W.move !== "function") return null;   // turned off or changed meanwhile
    return W.connect().then(function (st) {
      if (st !== "ok") return null;                    // no Bridge here (or folders off on this device): nothing to do
      if (!W.files()) { log(rule, job.k, Date.now(), "oldBridge"); return null; }
      return W.folders();
    }).then(function (list) {
      if (!list) return null;
      var paths = list.map(function (f) { return f.path; });
      if (step.a === "verify") {
        return W.check(job.f.key).then(function (res) {
          var name = res && res.name || job.f.name, r = res && res.result;
          var N = root.orosNotifs;
          if (r === "bad" && N && typeof N.emit === "function") {   // kept in the bell: a damaged download
            N.emit({ ns: "automations", key: "sum:" + job.f.key, type: "reminder", title: rule.name || C.word(lang(), "tpl.checksum"),
                     body: tidySay("sumBad", { name: name }), deepLink: "automations:open" });
          } else if (N && typeof N.transient === "function") {
            try { N.transient({ ns: "automations", title: tidySay(r === "ok" ? "sumOk" : "sumNo", { name: name }) }); } catch (e) {}
          }
          log(rule, job.k, Date.now(), r === "ok" ? "sumOk" : r === "bad" ? "sumBad" : "sumNo");
        }, function () { log(rule, job.k, Date.now(), "moveErr"); });
      }
      if (step.a === "move") return tidyMove(W, rule, job, step, paths);
      if (step.a === "archive") return tidyArchive(W, rule, job, step, paths);
      return null;
    });
  }
  function pickMissing(rule, job, dir) {
    log(rule, job.k, Date.now(), "pick");
    if (pickSaid[rule.id]) return;
    pickSaid[rule.id] = 1;
    fileSay("pick", { name: C.dirShown(dir, lang()) });
  }
  function tidyMove(W, rule, job, step, paths) {
    if (!step.copy && spent[job.f.key]) return null;            // an earlier rule moved this file already
    var folder = C.pickDir(step.dir, paths, job.f.top);
    if (!folder) { pickMissing(rule, job, step.dir); return null; }
    var sub = C.destSub(step, job.f, Date.now());
    if (sub === null) return null;
    return W.move({ key: job.f.key, to: { folder: folder, sub: sub }, copy: !!step.copy, rule: rule.id }).then(function () {
      if (!step.copy) { spent[job.f.key] = 1; if (++spentN > 500) { spent = {}; spentN = 0; } }
      log(rule, job.k, Date.now(), step.copy ? "copied" : "moved");
      changed("moves");
    }, function (e) { tidyErr(rule, job, e); });
  }
  function tidyErr(rule, job, e) {
    var c = e && e.code;
    if (c === "limit") { again(job, e.wait); return; }
    if (c === "notfound" || c === "changed" || c === "same") { log(rule, job.k, Date.now(), "moveSkip"); return; }
    if (c === "badfolder") { pickMissing(rule, job, job.s.dir || ""); return; }
    log(rule, job.k, Date.now(), "moveErr");
    var N = root.orosNotifs;
    try { if (N && typeof N.transient === "function") N.transient({ ns: "automations", title: tidySay("moveErr", { name: job.f ? job.f.name : "", why: c || "?" }) }); } catch (x) {}
  }
  // archive: the files of the folder (and one level down) not changed for
  // `days`, ARCHIVE_RUN at most a run, into the archive folder (its own
  // first folder left out, so nothing is archived twice).
  function tidyArchive(W, rule, job, step, paths) {
    var folder = C.pickDir(step.dir, paths, "");
    if (!folder) { pickMissing(rule, job, step.dir); return null; }
    var now = Date.now(), first = (C.destSub(step, { name: "x", mtime: now }, now) || "").split("/")[0];
    var from = step.from || "";
    return W.list({ folder: folder, sub: from, before: now - step.days * 86400000, depth: step.depth === 1 ? 1 : 0, skip: first ? [first] : [] }).then(function (files) {
      var left = files.filter(function (f) { return f && typeof f.name === "string" && String(f.sub || "").split("/")[0] !== first; }).slice(0, C.ARCHIVE_RUN), moved = 0;
      function next() {
        var f = left.shift();
        if (!f) { if (moved) { log(rule, job.k, Date.now(), "moved"); changed("moves"); } return null; }
        var rel = String(f.sub || "");
        if (from && rel.indexOf(from) === 0) rel = rel.slice(from.length).replace(/^\//, "");
        var sub = C.destSub(step, { name: f.name, mtime: f.mtime, sub: rel }, now);
        if (sub === null) return next();
        return W.move({ folder: folder, sub: f.sub || "", name: f.name, size: f.size, mtime: f.mtime, to: { folder: folder, sub: sub }, rule: rule.id })
          .then(function () { moved++; return next(); }, function (e) {
            if (e && e.code === "limit") { again(job, e.wait); return null; }   // the rest on its next turn
            return next();
          });
      }
      return next();
    }, function () { log(rule, job.k, Date.now(), "moveErr"); });
  }

  // automations/bridge.js, loaded on first use (or at start when on)
  var bridgeLoad = null;
  function bridge() {
    if (root.orosBridgeWatch) return Promise.resolve(root.orosBridgeWatch);
    if (!bridgeLoad) {
      bridgeLoad = new Promise(function (resolve, reject) {
        var s = document.createElement("script");
        var v = (document.querySelector('script[src*="automations/host.js"]') || {}).src || "";
        var m = /[?&]v=([^&#]+)/.exec(v);
        s.src = "automations/bridge.js" + (m ? "?v=" + m[1] : "");
        s.onload = function () { root.orosBridgeWatch ? resolve(root.orosBridgeWatch) : reject(new Error("bridge")); };
        s.onerror = function () { bridgeLoad = null; reject(new Error("bridge")); };
        document.head.appendChild(s);
      });
    }
    return bridgeLoad;
  }

  // AS-RT (Chris 2026-11-28): the Assistant's routines get the same
  // clock. assistant/routines.js + assistant/rthost.js load the first
  // time the Assistant's synced data holds a routine; the host does the
  // rest (once a minute, one run at a time, a hidden Assistant frame).
  var rtLoad = 0;
  function hasRoutines() {
    try {
      var d = JSON.parse(localStorage.getItem("oros-assistant-data") || "null");
      var rt = d && d.rt && typeof d.rt === "object" ? d.rt : null;
      return !!rt && Object.keys(rt).some(function (k) { return rt[k] && typeof rt[k] === "object" && !rt[k].del; });
    } catch (e) { return false; }
  }
  function routinesTick() {
    var H = root.orosRoutineHost;
    if (H) { H.tick(); return; }
    if (rtLoad || !hasRoutines()) return;
    rtLoad = 1;
    var v = (document.querySelector('script[src*="automations/host.js"]') || {}).src || "";
    var m = /[?&]v=([^&#]+)/.exec(v), q = m ? "?v=" + m[1] : "";
    function add(src, next) {
      var s = document.createElement("script");
      s.src = src + q;
      s.onload = next;
      s.onerror = function () { rtLoad = 0; };
      document.head.appendChild(s);
    }
    add("assistant/routines.js", function () {
      add("assistant/rthost.js", function () { if (root.orosRoutineHost) root.orosRoutineHost.tick(); });
    });
  }

  // The notice's deep link: one action → straight to it; several →
  // the app's run sheet, one button each.
  function openRun(key) {
    key = String(key || "");
    var rule = C.find(read(), key.split("@")[0]);
    if (typeof root.__orosOpenAt !== "function") return;
    if (!rule) { root.__orosOpenAt("automations", null); return; }
    var acts = C.pending(rule), at = keyTime(key) || Date.now(), said = saidFor(key);
    if (acts.length === 1 && runAction(acts[0], at, said, key)) { log(rule, key, at, "run"); return; }
    root.__orosOpenAt("automations", { run: { r: rule.id, k: key, at: at } });
  }
  // "r…@202611041830" → that local moment.
  function keyTime(key) {
    var m = /@(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?$/.exec(String(key || ""));
    if (!m) return 0;
    return new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 12, m[5] ? +m[5] : 0).getTime();
  }

  root.orosAutomations = {
    VERSION: "1.4.0",
    rules: function () { return read(); },
    // NOTIF-TASK K2: where the "task" step sends a task (this person's
    // choice, synced with the rules). set → false when it was not saved.
    dest: function () { return C.destOf(read()); },
    setDest: function (dest) { return save(C.setDest(read(), dest, Date.now())) !== false; },
    save: save,
    tick: tick,
    runAction: runAction,
    openRun: openRun,
    signal: signal,
    bridge: bridge,
    tidyQueue: function () { return readQ(); },
    claudeSignals: claudeSignals,                 // K4: tests hand run files in
   // FILES-1: jobs waiting for the Bridge on this computer
    notice: function (ns, key, text) { return signal("notice", ns, key, text); },
    said: saidFor,
    log: readLog,
    noteRun: function (ruleId, key, at) {
      var rule = C.find(read(), String(ruleId || ""));
      if (rule) log(rule, String(key || "manual"), typeof at === "number" ? at : Date.now(), "run");
    },
    installed: installed,
    appName: appName,
    onChange: onChange,
    routines: function () { routinesTick(); return root.orosRoutineHost || null; },
    // RULE-KEEP: a rule proposed through orOS Gate goes straight into the
    // list, always off. → its id, or "" (refused: a bad rule). Outward
    // addresses lose their allow mark: only the person allows them, in the editor.
    addOff: function (raw) {
      var draft = JSON.parse(JSON.stringify(raw || {}));
      delete draft.id;
      draft.on = false;
      draft.src = "gate";
      (Array.isArray(draft["do"]) ? draft["do"] : []).forEach(function (a) { if (a) delete a.ok; });
      var res = C.put(read(), draft, Date.now());
      if (!res.rule || res.rule.on) return "";
      if (save(res.data) === false) return "";
      return res.rule.id;
    }
  };
  root.orosEvents = events;
  registerSlice();
  if (readQ().length) setTimeout(tidyPump, 5000);   // FILES-1: jobs that waited for the cap when orOS closed
  // Item 25: folders on this computer, when the person turned them on here
  try { var bw = JSON.parse(localStorage.getItem("oros-bridge-watch")); if (bw && bw.on) setTimeout(function () { bridge().then(null, function () {}); }, 3000); }
  catch (e) {}
})(window);
