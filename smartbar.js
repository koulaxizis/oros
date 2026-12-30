// ============================================================
// orOS — smartbar.js (smart top bar, v1.10.0)
// ------------------------------------------------------------
// A shell component, like widgets.js: it runs IN the shell document
// and keeps its own device-local storage. shell.js calls attach() once
// at boot (not in a single app, not on a till-only device), tick()
// every second from its clock and refresh() when the language changes.
// A bundle without this file draws exactly what it drew before.
//
//   Chips the person ticks (event, focus, tasks, water, spent, till;
//   the other apps' cards in smartbar-apps.js), and live pills while a
//   timer, the stopwatch or a recording runs (smartbar-live.js). Each
//   shows only with something to say; money and event titles hide under
//   Sensitive work; a click opens its app (the event chip and the
//   shell's weather chip first open a peek panel, PEEK-1, v1.4.0: the
//   month + today's rows / the days ahead, with "Open Calendar /
//   Weather" inside). The "ai" card (AI-USE, v1.5.0; AI-BAL, v1.14.0,
//   now in smartbar-apps.js with a peek): what the Assistant used this
//   month on the person's own keys, as "$used/$limit" where the service
//   says it (OpenRouter), Claude's estimated cost against an own budget,
//   or tokens; never local models. The "battery" card (BAT-1,
//   v1.6.0): percent and charging where the browser reports a battery;
//   a tap opens Quick settings. The "playing" card (NOWPLAY-1, v1.7.0):
//   what Music, Podcasts, Radio or the Sound Mixer plays; a tap opens a
//   peek with Previous / Play-Pause / Next. preview(kind) (GALLERY-1,
//   v1.8.0) gives widgets.js's one widget gallery a card's icon and
//   text as it would show now. With "Cards in the Dock" (DOCK-CARDS,
//   v1.9.0, launcher.js cardSlot) the row sits at the end of a bottom
//   Dock on wide windows and its peeks open upwards. Zones (SBZ-1,
//   v1.10.0): a card can sit left (after the menu button), in the centre
//   or right (default) on windows of ZONE_W and more, never in the Dock
//   (there: left, centre, right in a row); the look "islands" floats the
//   left side, the centre and the right side as separate rounded groups.
//   Island (ISLAND-1, v1.12.0, video ideas 2026-11-23 #20): off by
//   default; on windows of ISLAND_W and more (never in the Dock) the live
//   pills and what plays sit together in one pill at the top centre
//   (#sb-island); smartbar-island.js, loaded only then, paints the
//   media part: a thin line with the current synced lyric or the title,
//   growing on hover or tap into cover, progress and controls.
//   fitBar() folds the last chips
//   into #sb-more ("+N") before the date goes; on a phone (<= 600 px)
//   all fold. Full list: help/topics/appearance.en.txt "Smart top bar".
//
// oros-smartbar (device-local; since LOOK-1 shared between computers by
// the shell's "look" slice, phones keep their own):
//   { v:1, list:["event",…] (order), look?, live:false? (no pills),
//     zones?: { <kind>: "l" | "c" } (SBZ-1; right when absent),
//     island?: true (ISLAND-1) }
// Reads only (the live pills' pause button excepted). Pure logic is
// unit-tested in node (tests/smartbar.test.js).
// ============================================================
(function (root) {
  "use strict";

  var VER = "1.18.1";
  var KEY = "oros-smartbar";
  var KINDS = ["event", "focus", "tasks", "water", "budget", "sales",
               "habits", "plants", "chores", "timer", "invoices", "trip", "kanban", "meal", "reading", "continue", "ai", "battery", "playing", "screen", "storage", "rates", "mail", "claude", "alarm", "bill", "cloud",
               "bday", "crm", "shop", "forms", "pets", "garage", "letters", "publish", "baby", "health", "cycle", "feeds", "recent", "pay"];
  var MONEY = { budget: 1, sales: 1, invoices: 1, rates: 1, bill: 1, crm: 1, shop: 1, pay: 1 };
  // SB5: the cards of other apps live in smartbar-apps.js, loaded the
  // first time one of them is ticked (start-up stays as it was).
  var APPS = { habits: 1, plants: 1, chores: 1, timer: 1, invoices: 1, trip: 1, kanban: 1, meal: 1, reading: 1, screen: 1, storage: 1, rates: 1, mail: 1, ai: 1, claude: 1, budget: 1, alarm: 1, bill: 1, cloud: 1,
               bday: 1, crm: 1, shop: 1, forms: 1, pets: 1, garage: 1, letters: 1, publish: 1, baby: 1, health: 1, cycle: 1, feeds: 1, recent: 1, pay: 1 };
  // Peek panels painted by smartbar-apps.js (STC-1 Screen time, MAILCARD-1 Mail).
  var APP_PEEK = { screen: 1, mail: 1, ai: 1, claude: 1, budget: 1, feeds: 1, alarm: 1, storage: 1, baby: 1, recent: 1, pay: 1,
                   // PEEK-AG (wave 2): the cards of other apps' Today rows
                   habits: 1, plants: 1, chores: 1, kanban: 1, invoices: 1, bday: 1, crm: 1, shop: 1, forms: 1, pets: 1, garage: 1, letters: 1, publish: 1 };
  var LIVE = ["rec", "tmr", "sw"];          // SB-LIVE pills, in this order, before the chips
  var LOOKS = ["", "glass", "midnight", "solid", "islands"];   // SB3: "" = the classic bar; SBZ-1 "islands"
  var ZONES = ["l", "c", "r"];              // SBZ-1: left (after the menu button), centre, right (default)
  var ZONE_W = 1000;                        // zones only on windows at least this wide, never in the Dock
  var ISLAND_W = 760;                       // ISLAND-1: the island only on windows at least this wide
  var FOLD_W = 600;                         // ≤ this width: every chip folds into the button
  var SOON_MIN = 60;                       // countdown from this many minutes before
  var TODAY_MS = 120000;                   // the summary is rebuilt at most every 2 min
  var HM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
  var CONT_MS = 7200000;                   // CONT-1 W2: another device's item shows here for 2 h

  // ---------- 1. Model (pure) ----------
  function norm(v) {
    if (!v || typeof v !== "object" || !Array.isArray(v.list)) return null;
    var out = [];
    v.list.forEach(function (k) { if (KINDS.indexOf(k) !== -1 && out.indexOf(k) === -1) out.push(k); });
    var o = { v: 1, list: out };
    if (typeof v.look === "string" && v.look && LOOKS.indexOf(v.look) !== -1) o.look = v.look;
    if (v.live === false) o.live = false;
    // SBZ-1: { kind: "l" | "c" } for chips not on the right (the default)
    if (v.zones && typeof v.zones === "object" && !Array.isArray(v.zones)) {
      var z = {};
      out.forEach(function (k) { if (v.zones[k] === "l" || v.zones[k] === "c") z[k] = v.zones[k]; });
      if (Object.keys(z).length) o.zones = z;
    }
    if (v.island === true) o.island = true;      // ISLAND-1
    // CARD-MENU (v1.15.0): { kind: "YYYY-MM-DD" } = hidden for that day
    if (v.hide && typeof v.hide === "object" && !Array.isArray(v.hide)) {
      var hd = {};
      out.forEach(function (k) { if (typeof v.hide[k] === "string" && /^\d{4}-\d\d-\d\d$/.test(v.hide[k])) hd[k] = v.hide[k]; });
      if (Object.keys(hd).length) o.hide = hd;
    }
    return o;
  }
  function hiddenToday(stored, kind, ymd) { return !!(stored && stored.hide && stored.hide[kind] === ymd); }
  function zoneOf(stored, kind) { return stored && stored.zones && stored.zones[kind] || "r"; }
  // The zones with the row's kinds in order: { l: [], c: [], r: [] }.
  // Live pills always stay on the right; off (narrow, the Dock) = all right.
  function zonesOf(stored, rowList, on) {
    var out = { l: [], c: [], r: [] };
    rowList.forEach(function (k) { out[on && LIVE.indexOf(k) === -1 ? zoneOf(stored, k) : "r"].push(k); });
    return out;
  }
  function liveOf(stored) { return !(stored && stored.live === false); }
  // ISLAND-1: the island shows when it is on, the window is wide enough
  // and the row is in the top bar (not in the Dock).
  function islandOf(stored) { return !!(stored && stored.island === true); }
  function islandShown(stored, width, inDockNow) { return islandOf(stored) && !inDockNow && (width || 0) >= ISLAND_W; }
  // With the island: the live pills go into it and the "playing" card
  // leaves the row (the island shows what plays). → { row: [], isl: [] }
  // ISL-2 (Chris 2026-12-21): with the look "islands" each group of the
  // bar floats on its own: the menu with its actions (Internet, Tor on
  // the USB), the open apps (orOS's switcher and the USB's program
  // windows), the cards (one island; the centre zone and ISLAND-1 keep
  // theirs), the status icons, and the clock with Quick settings.
  // → the group of a direct child of .bar-left / .bar-right by its id.
  var ISL_GROUP = { "btn-menu": "menu", "oros-web-btn": "menu", "oros-tor-btn": "menu",
                    "mt-btn": "apps", "oros-win-bar": "apps", "sb-zone-l": "cardsl", "sb-row": "cards",
                    "bar-time": "clock", "bar-date": "clock", "qs-btn": "clock", "oros-system-btn": "clock" };
  var ISL_ORDER = { menu: 1, apps: 2, cardsl: 3, cards: 1, tray: 2, clock: 3 };
  var ISL_LEFT = ["oros-web-btn", "oros-tor-btn", "oros-win-bar"];   // moved after the menu button
  function islGroup(id) { return Object.prototype.hasOwnProperty.call(ISL_GROUP, id || "") ? ISL_GROUP[id] : "tray"; }
  // Members in bar order (sorted by ISL_ORDER, then as they stand),
  // each { g, w } (w: shown width) → the indexes that start a group
  // after another shown group in the same side, and the runs to paint
  // as [{ g, from, to }] over the shown ones.
  function islRuns(items) {
    var runs = [], gaps = [];
    items.forEach(function (it, i) {
      if (!(it.w > 0)) return;
      var last = runs[runs.length - 1];
      if (last && last.g === it.g) { last.to = i; return; }
      if (last) gaps.push(i);
      runs.push({ g: it.g, from: i, to: i });
    });
    return { runs: runs, gaps: gaps };
  }
  // CENTRE-FIT (Chris 2026-12-27: the music island covered the cards):
  // the island and the centre zone float at the bar's centre, outside
  // the flow, so the fit must keep both sides clear of them. need = the
  // width kept free at the centre (0 = nothing there); gap = room on
  // each side. → does the bar fit? / how wide may the island grow?
  var CENTRE_GAP = 8;
  var ISLAND_MIN = 200;                    // the island keeps at least this much at the centre
  function centreFits(avail, leftW, rightW, need, gap) {
    if (!(need > 0)) return leftW + rightW + 4 <= avail;
    var half = avail / 2 - need / 2 - (gap || 0);
    return leftW <= half && rightW <= half;
  }
  function centreRoom(avail, leftW, rightW, gap) {
    var side = Math.min(avail / 2 - leftW, avail / 2 - rightW) - (gap || 0);
    return Math.max(0, Math.floor(side * 2));
  }
  function islandSplit(rowList, on) {
    if (!on) return { row: rowList.slice(), isl: [] };
    return { row: rowList.filter(function (k) { return LIVE.indexOf(k) === -1 && k !== "playing"; }),
             isl: rowList.filter(function (k) { return LIVE.indexOf(k) !== -1; }) };
  }
  function lookOf(stored) { return stored && stored.look || ""; }
  function parse(raw) {
    try { return norm(JSON.parse(raw)); } catch (e) { return null; }
  }
  function listOf(stored) { return stored ? stored.list.slice() : []; }
  // A chip switched on goes to the end; off takes it out.
  function toggle(list, kind, on) {
    var out = list.filter(function (k) { return k !== kind; });
    if (on && KINDS.indexOf(kind) !== -1) out.push(kind);
    return out;
  }
  // Move a chip one place left (-1) or right (+1).
  function step(list, kind, dir) {
    var i = list.indexOf(kind), j = i + (dir < 0 ? -1 : 1);
    if (i === -1 || j < 0 || j >= list.length) return list.slice();
    var out = list.slice();
    out[i] = out[j]; out[j] = kind;
    return out;
  }
  function mins(hm) { var m = HM_RE.exec(hm || ""); return m ? +m[1] * 60 + +m[2] : null; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }

  // The next timed row of today: one still running (time ≤ now < end)
  // or the first one ahead. Rows of sensitive apps are skipped.
  //   rows   today's rows of the summary (each { app, time, end, title, kind })
  //   nowMin minutes since midnight
  //   hidden { appId: true } for apps kept out of the bar
  // → { row, start, end, now: bool, left: minutes to start } | null
  function nextEvent(rows, nowMin, hidden) {
    var best = null;
    (rows || []).forEach(function (r) {
      if (!r || r.kind === "info" || (hidden && hidden[r.app])) return;
      var s = mins(r.time);
      if (s === null) return;
      var e = mins(r.end);
      var running = e !== null ? (s <= nowMin && nowMin < e) : (s <= nowMin && nowMin < s + 1);
      if (!running && s < nowMin) return;
      var cand = { row: r, start: s, end: e, now: running, left: Math.max(0, s - nowMin) };
      if (!best || (cand.now && !best.now) || (cand.now === best.now && cand.start < best.start)) best = cand;
    });
    return best;
  }
  // JOIN-1 (wave 2, 22): the online meeting of an event row: an https
  // address in its place (row.text), else one of a known meeting service
  // in its first note line (row.more). → the URL, or "".
  var MEET_HOSTS = /(^|\.)(meet\.google\.com|zoom\.us|zoom\.com|teams\.microsoft\.com|teams\.live\.com|meet\.jit\.si|jitsi\.org|whereby\.com|webex\.com|gotomeeting\.com|meet\.goto\.com|discord\.gg|bigbluebutton\.org|chime\.aws|skype\.com)$/i;
  function joinLinkOf(row) {
    if (!row || typeof row !== "object") return "";
    var pick = function (txt, anyHost) {
      var m = String(txt || "").match(/https:\/\/[^\s<>"'()]+/g) || [];
      for (var i = 0; i < m.length; i++) {
        var u = m[i].replace(/[.,;:!?]+$/, ""), h = "";
        try { h = new URL(u).hostname; } catch (e) { continue; }
        if (h && (anyHost || MEET_HOSTS.test(h)) && u.length <= 500) return u;
      }
      return "";
    };
    var u = pick(row.text, true);
    (Array.isArray(row.more) ? row.more : []).forEach(function (x) { if (!u) u = pick(x, false); });
    return u;
  }
  // Late tasks + today's tasks (+ the rows the summary folded away).
  function taskCount(g) {
    if (!g) return 0;
    var n = 0;
    (g.overdue || []).forEach(function (r) { if (r && r.kind === "task") n++; });
    (g.today || []).forEach(function (r) { if (r && r.kind === "task") n++; });
    var more = g.overdueMore || {};
    Object.keys(more).forEach(function (k) { n += +more[k] || 0; });
    return n;
  }
  // The Pomodoro leg (oros-time-pmrun) → { phase, left: ms } | null.
  function focusOf(raw, now) {
    var r = null;
    try { r = JSON.parse(raw); } catch (e) { return null; }
    if (!r || typeof r !== "object" || typeof r.end !== "number" || !isFinite(r.end)) return null;
    var left = r.end - now;
    if (left <= 0 || left > 6 * 3600000) return null;   // over, or not a Pomodoro leg
    return { phase: r.phase === "break" ? "break" : "work", left: left };
  }
  // FOCUS-GOAL (29): today's Focus sessions and the daily goal from Time's
  // data (pmDays, pmGoal) plus legs the desktop timer saw end while Time
  // was closed (pmrun.done) → { n, goal } | null without a goal.
  function focusDay(rawData, rawRun, ymd) {
    var d = null, r = null;
    try { d = JSON.parse(rawData); } catch (e) {}
    try { r = JSON.parse(rawRun); } catch (e) {}
    var g = d && typeof d.pmGoal === "number" && isFinite(d.pmGoal) ? Math.min(20, Math.floor(d.pmGoal)) : 0;
    if (g < 1) return null;
    var n = d.pmDays && typeof d.pmDays === "object" && typeof d.pmDays[ymd] === "number" ? Math.max(0, Math.floor(d.pmDays[ymd])) : 0;
    if (r && typeof r.done === "number" && r.done >= 1 && r.done < 100) n += Math.floor(r.done);
    return { n: n, goal: g };
  }
  // CARDS-READ (30): what the cards say, for the Gate and the Assistant.
  // kind → the app whose data it shows ("" = the device itself). Kinds
  // not listed are never given out: personal ones (baby, health, cycle),
  // the AI and Claude cards, what plays, screen time, continue.
  var CARD_APP = { event: "calendar", focus: "time", alarm: "time", tasks: "todo", water: "water", budget: "budget", bill: "budget",
                   sales: "shop", shop: "shop", habits: "habits", plants: "plants", chores: "chores", timer: "timesheet", invoices: "invoices",
                   trip: "travel", kanban: "kanban", meal: "meals", reading: "library", mail: "mail", bday: "contacts", crm: "crm",
                   forms: "forms", pets: "petcare", garage: "garage", letters: "newsletter", publish: "publish", feeds: "feeds",
                   recent: "files", pay: "budget", battery: "", storage: "", cloud: "", rates: "" };
  // HOME-CARDS: the home screen strip's order: the bar's row, only the
  // cards that have something to say (shown), urgent ones first, each once.
  function homeOrder(row, shown, urgent) {
    var seen = {}, on = {};
    (shown || []).forEach(function (k) { on[k] = 1; });
    var ks = (row || []).filter(function (k) { if (!on[k] || seen[k]) return false; seen[k] = 1; return true; });
    var u = urgent || {};
    return ks.filter(function (k) { return u[k]; }).concat(ks.filter(function (k) { return !u[k]; }));
  }
  // cards [{ kind, v, l, tip, urgent }] → those whose app is in allowed
  // (ids), in the same order, each with its app.
  function cardsFor(cards, allowed) {
    var ok = {};
    (Array.isArray(allowed) ? allowed : []).forEach(function (id) { ok[String(id)] = 1; });
    return (Array.isArray(cards) ? cards : []).filter(function (c) {
      return c && Object.prototype.hasOwnProperty.call(CARD_APP, c.kind) && (CARD_APP[c.kind] === "" || ok[CARD_APP[c.kind]]);
    }).map(function (c) {
      var o = { kind: c.kind, app: CARD_APP[c.kind] || "device", value: String(c.v || "") };
      if (c.l) o.label = String(c.l);
      if (c.tip) o.detail = String(c.tip);
      if (c.urgent) o.urgent = true;
      return o;
    });
  }
  // mm:ss (h:mm:ss over an hour) of a span in ms, counting up to the next second.
  function clock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return (h ? h + ":" + pad(m) : String(m)) + ":" + pad(s % 60);
  }
  // This month's expenses in Budget's data, in cents. Deleted entries
  // (a tomb at or after the row's m) do not count.
  //   → { cents, cur, n } | null when Budget has no entries
  function monthSpent(data, ym) {
    if (!data || typeof data !== "object" || !Array.isArray(data.tx)) return null;
    var tombs = data.tombs && typeof data.tombs === "object" ? data.tombs : {};
    var cents = 0, n = 0, any = false;
    data.tx.forEach(function (x) {
      if (!x || typeof x !== "object" || typeof x.a !== "number" || !isFinite(x.a)) return;
      var tb = tombs["tx:" + x.id];
      if (typeof tb === "number" && tb >= (x.m || 0)) return;
      any = true;
      if (x.k !== "o" || typeof x.d !== "string" || x.d.slice(0, 7) !== ym) return;
      cents += Math.round(x.a); n++;
    });
    if (!any) return null;
    var cur = data.set && typeof data.set.cur === "string" && /^[A-Z]{3}$/.test(data.set.cur) ? data.set.cur : "EUR";
    return { cents: cents, cur: cur, n: n };
  }
  // Money for the bar: whole units from 1,000 up ("€1,240"), cents below.
  function money(cents, cur, locale) {
    var big = Math.abs(cents) >= 100000;
    try {
      return new Intl.NumberFormat(locale || "en-GB", { style: "currency", currency: cur,
        minimumFractionDigits: big ? 0 : 2, maximumFractionDigits: big ? 0 : 2 }).format(cents / 100);
    } catch (e) {
      return (cents / 100).toFixed(big ? 0 : 2) + " " + cur;
    }
  }
  // SB-LIVE: anything running? (raw text, so nothing loads before it does)
  function liveWanted(rawTimers, rawSw, rec) {
    return !!rec || /"st":"run"/.test(rawTimers || "") || /"run":true/.test(rawSw || "");
  }
  function rowOf(stored) { return (liveOf(stored) ? LIVE.slice() : []).concat(listOf(stored)); }
  function ymdOf(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }

  // PEEK-1: today's rows for the event peek: timed ones by time, then
  // the rest; never a sensitive app's row; at most `max`.
  //   rows   the summary's today rows; hidden { appId: true }
  function peekRows(rows, hidden, max) {
    var ok = (rows || []).filter(function (r) { return r && typeof r.title === "string" && r.title && !(hidden && hidden[r.app]) && r.kind !== "info"; });
    ok.sort(function (a, b) {
      var ma = mins(a.time), mb = mins(b.time);
      if (ma === null && mb === null) return 0;
      if (ma === null) return 1;
      if (mb === null) return -1;
      return ma - mb;
    });
    return ok.slice(0, max || 6);
  }
  // "24° / 15°", "24°" or "" (null temperatures left out).
  function hiLo(max, min) {
    var a = typeof max === "number" && isFinite(max) ? Math.round(max) + "°" : "";
    var b = typeof min === "number" && isFinite(min) ? Math.round(min) + "°" : "";
    return a && b ? a + " / " + b : (a || b);
  }

  // BAT-1: what the battery card says, from navigator.getBattery()'s
  // { level 0–1, charging, chargingTime }. A computer on mains power
  // reports a full battery that charges in 0 s: no card then.
  //   → { pct, charging, low } | null
  var BAT_LOW = 20;
  function batteryCard(b) {
    if (!b || typeof b.level !== "number" || !isFinite(b.level) || b.level < 0 || b.level > 1) return null;
    var pct = Math.round(b.level * 100), charging = b.charging === true;
    if (pct === 100 && charging && b.chargingTime === 0) return null;
    return { pct: pct, charging: charging, low: !charging && pct <= BAT_LOW };
  }

  // NOWPLAY-1: the player for the card: the one that plays, else none.
  //   list = the shell's players [{ id, name, playing, title }]
  //   → { m, what, sub } | null (what = the title's first part)
  function playingOf(list) {
    var m = (Array.isArray(list) ? list : []).filter(function (x) { return x && x.playing; })[0];
    if (!m) return null;
    var parts = String(m.title || "").split(" · ");
    return { m: m, what: parts[0] || String(m.name || ""), sub: parts.slice(1).join(" · ") };
  }

  var model = { VER: VER, KEY: KEY, playingOf: playingOf, batteryCard: batteryCard, BAT_LOW: BAT_LOW, peekRows: peekRows, hiLo: hiLo, KINDS: KINDS, MONEY: MONEY, SOON_MIN: SOON_MIN,
                norm: norm, parse: parse, listOf: listOf, toggle: toggle, step: step, mins: mins,
                nextEvent: nextEvent, joinLinkOf: joinLinkOf, taskCount: taskCount, focusOf: focusOf, focusDay: focusDay, cardsFor: cardsFor, homeOrder: homeOrder, CARD_APP: CARD_APP, clock: clock,
                monthSpent: monthSpent, money: money, ymdOf: ymdOf, LOOKS: LOOKS, lookOf: lookOf, APPS: APPS,
                LIVE: LIVE, liveOf: liveOf, rowOf: rowOf, liveWanted: liveWanted,
                ZONES: ZONES, ZONE_W: ZONE_W, zoneOf: zoneOf, zonesOf: zonesOf, hiddenToday: hiddenToday,
                ISLAND_W: ISLAND_W, islandOf: islandOf, islandShown: islandShown, islandSplit: islandSplit,
                islGroup: islGroup, islRuns: islRuns, ISL_ORDER: ISL_ORDER, ISL_LEFT: ISL_LEFT,
                CENTRE_GAP: CENTRE_GAP, ISLAND_MIN: ISLAND_MIN, centreFits: centreFits, centreRoom: centreRoom };
  if (typeof module !== "undefined" && module.exports) module.exports = model;
  if (typeof document === "undefined") return;

  // ---------- 2. Shell side ----------
  var doc = document;
  var host = null, box = null, chips = {}, more = null, pop = null;
  var todayCache = null, todayAt = 0, todayBusy = false, posLoad = 0;
  var apps = null, appsLoad = 0;     // SB5: smartbar-apps.js, once loaded
  var live = null, liveLoad = 0, recLive = null;   // SB-LIVE: smartbar-live.js; Capture's recording

  function t(k) { return typeof root.t === "function" ? root.t(k) : k; }
  function call(fn) { try { return fn(); } catch (e) { return undefined; } }
  function lang() { return call(function () { return host.lang(); }) || "en"; }
  function loc() { return call(function () { return root.orosI18n.locale(lang()); }) || (lang() === "el" ? "el-GR" : "en-GB"); }
  function appName(id) { return call(function () { return host.appName(id); }) || id; }
  function strict() { return !!call(function () { return host.strict(); }); }
  function stored() { try { return parse(localStorage.getItem(KEY)); } catch (e) { return null; } }
  function list() { return listOf(stored()); }
  function row() { return rowOf(stored()); }
  function save(l, look, live, zones, island) {
    var o = { v: 1, list: l }, cur = stored();
    var lk = look === undefined ? lookOf(cur) : look;
    if (lk) o.look = lk;
    if ((live === undefined ? liveOf(cur) : live) === false) o.live = false;
    var zs = zones === undefined ? (cur && cur.zones) : zones;
    if (zs) { var nz = norm({ list: l, zones: zs }); if (nz && nz.zones) o.zones = nz.zones; }
    if (island === undefined ? islandOf(cur) : island) o.island = true;   // ISLAND-1
    if (cur && cur.hide) {                                                 // CARD-MENU: today's only
      var td = ymdOf(new Date()), hd = {};
      l.forEach(function (k) { if (cur.hide[k] === td) hd[k] = td; });
      if (Object.keys(hd).length) o.hide = hd;
    }
    try { localStorage.setItem(KEY, JSON.stringify(o)); }
    catch (e) { call(function () { host.toast(t("sb.savefail")); }); }
    applyLook();
    render();
    call(function () { host.changed(); });
  }
  function readJSON(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }

  // Icons: fixed markup, never data.
  var IC = {
    event: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
    focus: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M10 2.5h4"/></svg>',
    playing: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/></svg>',
    battery: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="7" width="17" height="10" rx="2.5"/><path d="M22 10.5v3"/></svg>',
    tasks: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M8 12l3 3 5-6"/></svg>',
    continue: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="12" height="9" rx="1.5"/><rect x="15.5" y="9" width="6" height="11" rx="1.5"/><path d="M5 18h7M10.5 14.5l3 3-3 3"/></svg>',
    water: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/></svg>',
    budget: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M16 12.5h2M3 10h18"/></svg>',
    // Sparkles: "smart cards". Never a stack of squares, which is the
    // open-apps button (shell.js 10c) right beside it on a phone.
    more: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3l1.9 5.1L17 10l-5.1 1.9L10 17l-1.9-5.1L3 10l5.1-1.9z"/><path d="M18 14l.9 2.1L21 17l-2.1.9L18 20l-.9-2.1L15 17l2.1-.9z"/></svg>',
    sales: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h16l-1.5 11h-13z"/><path d="M8.5 9V7a3.5 3.5 0 0 1 7 0v2"/></svg>'
  };

  var CSS = [
    "#sb-row { display: inline-flex; align-items: center; gap: 2px; min-width: 0; }",
    "#sb-row[hidden], .sb-chip[hidden] { display: none !important; }",
    ".sb-chip { display: inline-flex; align-items: center; gap: 5px; min-height: 44px; padding: 0 8px; background: transparent;",
    "  border: none; border-radius: 8px; color: var(--text); font: inherit; font-size: 12.5px; font-weight: 600;",
    "  font-variant-numeric: tabular-nums; white-space: nowrap; cursor: pointer; }",
    ".sb-chip:focus-visible { background: var(--accent-soft); outline: none; }",
    // Touch screens keep :hover on the last tapped button: hover only where it is real.
    "@media (hover: hover) { .sb-chip:hover { background: var(--accent-soft); } }",
    ".sb-chip svg { display: block; flex-shrink: 0; pointer-events: none; color: var(--accent); }",
    ".sb-chip .sb-v { pointer-events: none; }",
    ".sb-chip .sb-l { pointer-events: none; font-weight: 500; color: var(--text-dim); max-width: 16ch; overflow: hidden; text-overflow: ellipsis; }",
    ".sb-chip.sb-soon .sb-v { color: var(--accent); }",
    ".sb-chip.sb-txt .sb-v { max-width: 22ch; overflow: hidden; text-overflow: ellipsis; }",
    ".sb-chip.sb-now { background: var(--accent-soft); }",
    "#oros-bar.bar-tight .sb-chip { padding: 0 5px; }",
    "@media (max-width: 760px) { .sb-chip .sb-l { display: none; } }",
    "body.solo-mode #sb-row, body.till-mode #sb-row { display: none !important; }",
    // SBZ-1: the left and centre zones (wide windows only, see ZONE_W)
    "#sb-zone-l, #sb-zone-c { display: inline-flex; align-items: center; gap: 2px; min-width: 0; overflow: hidden; }",
    "#sb-zone-l { max-width: 30vw; }",
    "#sb-zone-c { position: absolute; left: 50%; top: env(safe-area-inset-top, 0px); bottom: 0; transform: translateX(-50%); max-width: 32vw; }",
    "#sb-zone-l[hidden], #sb-zone-c[hidden] { display: none !important; }",
    "body.solo-mode :is(#sb-zone-l, #sb-zone-c), body.till-mode :is(#sb-zone-l, #sb-zone-c) { display: none !important; }",
    // The fold button and its panel (the chips that are not in the bar).
    ".sb-chip.sb-more { gap: 3px; padding: 0 6px; }",
    ".sb-chip.sb-more .sb-v { font-size: 11.5px; }",
    "#oros-bar.bar-tight .sb-chip.sb-more { padding: 0 3px; gap: 2px; min-width: 32px; justify-content: center; }",
    ".sb-chip.sb-more[aria-expanded=\"true\"] { background: var(--accent-soft); }",
    "html.barwin .sb-chip.sb-more { display: none !important; }",
    "#sb-pop { position: fixed; z-index: 1200; top: calc(46px + env(safe-area-inset-top, 0px)); right: 8px; width: 340px;",
    "  max-height: calc(100dvh - 60px - env(safe-area-inset-top, 0px)); overflow: auto; box-sizing: border-box; padding: 8px;",
    "  background: var(--panel-bg, var(--bar-bg)); color: var(--text); border: 1px solid var(--border); border-radius: 18px;",
    "  box-shadow: 0 10px 34px var(--shadow, rgba(0,0,0,.4)); font-size: 14px; }",
    ".sb-card { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 52px; padding: 6px 12px; box-sizing: border-box;",
    "  border: none; border-radius: 12px; background: transparent; color: var(--text); font: inherit; text-align: left; cursor: pointer; }",
    ".sb-card + .sb-card { margin-top: 2px; }",
    ".sb-card:hover, .sb-card:focus-visible { background: var(--accent-soft); outline: none; }",
    ".sb-card svg { flex: none; color: var(--accent); width: 18px; height: 18px; }",
    ".sb-card .sb-ct { min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }",
    ".sb-card b { font-size: 14px; font-variant-numeric: tabular-nums; }",
    ".sb-card small { font-size: 12px; color: var(--text-dim); overflow-wrap: anywhere; }",
    ".sb-card.sb-soon b { color: var(--accent); }",
    "@media (max-width: 480px) { #sb-pop { left: 6px; right: 6px; width: auto; } }",
    // STRIP-1 (v1.15.0): on a phone the folded cards are a strip you swipe
    "#sb-pop.sb-strip { left: 0; right: 0; width: auto; display: flex; gap: 8px; overflow-x: auto; overflow-y: hidden; max-height: none;",
    "  padding: 8px 10px 10px; border-radius: 0 0 18px 18px; border-top: none; scroll-snap-type: x mandatory; overscroll-behavior-x: contain; }",
    "#sb-pop.sb-strip > * { flex: 0 0 auto; width: 44%; max-width: 190px; scroll-snap-align: start; margin: 0 !important; }",
    "#sb-pop.sb-strip .sb-card { flex-direction: column; align-items: flex-start; gap: 6px; min-height: 84px; padding: 10px 12px;",
    "  background: var(--accent-soft); -webkit-touch-callout: none; user-select: none; }",
    "#sb-pop.sb-strip > :not(.sb-card) .sb-card { width: 100%; }",
    "#sb-pop.sb-strip .sb-card small { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }",
    // HOME-CARDS (v1.17.0): the strip above the icons of the phone home screen
    "#sb-home { display: flex; gap: 8px; overflow-x: auto; overflow-y: hidden; scroll-snap-type: x mandatory; overscroll-behavior-x: contain;",
    "  padding: 2px 0 6px; scrollbar-width: none; }",
    "#sb-home::-webkit-scrollbar { display: none; }",
    "#sb-home > * { flex: 0 0 auto; width: 44%; max-width: 190px; scroll-snap-align: start; margin: 0 !important; }",
    "#sb-home .sb-card { flex-direction: column; align-items: flex-start; gap: 6px; min-height: 84px; padding: 10px 12px; box-sizing: border-box;",
    "  border: 1px solid var(--border); border-radius: 14px; background: color-mix(in srgb, var(--panel-bg) 86%, transparent);",
    "  -webkit-touch-callout: none; user-select: none; box-shadow: 0 2px 8px var(--shadow); }",
    "#sb-home > :not(.sb-card) .sb-card { width: 100%; }",
    "#sb-home .sb-card small { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }",
    // PEEK-1: the peek panel (same frame as #sb-pop)
    "#sb-peek { position: fixed; z-index: 1200; top: calc(46px + env(safe-area-inset-top, 0px)); right: 8px; width: 340px;",
    "  max-height: calc(100dvh - 60px - env(safe-area-inset-top, 0px)); overflow: auto; box-sizing: border-box; padding: 10px;",
    "  background: var(--panel-bg, var(--bar-bg)); color: var(--text); border: 1px solid var(--border); border-radius: 18px;",
    "  box-shadow: 0 10px 34px var(--shadow, rgba(0,0,0,.4)); font-size: 14px; }",
    "@media (max-width: 480px) { #sb-peek { left: 6px; right: 6px; width: auto; } }",
    "#sb-peek .pk-week { display: flex; gap: 6px; align-items: stretch; height: 70px; padding: 2px 10px 6px; }",
    "#sb-peek .pk-wd { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 3px; min-width: 0; }",
    "#sb-peek .pk-wb { display: block; width: 100%; max-width: 22px; max-height: calc(100% - 16px); border-radius: 3px 3px 0 0; background: var(--text-dim); opacity: .5; }",
    "#sb-peek .pk-today .pk-wb { background: var(--accent); opacity: 1; } #sb-peek .pk-wd small { font-size: 10.5px; line-height: 13px; color: var(--text-dim); }",
    "@keyframes sb-pulse { 0% { box-shadow: 0 0 0 0 var(--accent); } 70% { box-shadow: 0 0 0 8px transparent; } 100% { box-shadow: 0 0 0 0 transparent; } }",
    ".sb-chip.sb-pulse { animation: sb-pulse 1.4s ease-out 1; } @media (prefers-reduced-motion: reduce) { .sb-chip.sb-pulse { animation: none; } }",
    "#sb-peek.sb-menu { width: 260px; } #sb-peek .pk-mi { width: 100%; text-align: start; } #sb-peek .pk-mi.on::after { content: \"\u2713\"; margin-inline-start: auto; color: var(--accent); }",
    ".pk-h { display: flex; align-items: center; gap: 10px; padding: 2px 6px 8px; }",
    ".pk-h svg { width: 30px; height: 30px; flex: none; color: var(--accent); }",
    ".pk-h b { font-size: 22px; font-variant-numeric: tabular-nums; }",
    ".pk-h small { display: block; color: var(--text-dim); font-size: 12px; overflow-wrap: anywhere; }",
    ".pk-day { display: grid; grid-template-columns: minmax(0, 1fr) 26px auto 44px; align-items: center; gap: 8px; min-height: 40px; padding: 0 6px;",
    "  border-radius: 10px; font-variant-numeric: tabular-nums; }",
    ".pk-day + .pk-day { border-top: 1px solid color-mix(in srgb, var(--border) 60%, transparent); }",
    ".pk-day svg { width: 22px; height: 22px; color: var(--accent); }",
    ".pk-hours { display: flex; gap: 4px; overflow-x: auto; padding: 2px 2px 8px; scrollbar-width: thin; }",
    ".pk-hr { flex: 1 0 40px; display: flex; flex-direction: column; align-items: center; gap: 2px; font-variant-numeric: tabular-nums; }",
    ".pk-hr small { font-size: 11px; color: var(--text-dim); }",
    ".pk-hr svg { width: 20px; height: 20px; color: var(--accent); }",
    ".pk-rainsoon { color: var(--accent); font-weight: 700; }",
    ".pk-day .pk-pop { color: var(--text-dim); font-size: 12px; text-align: right; }",
    ".pk-day .pk-d { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
    ".pk-nav { display: flex; align-items: center; justify-content: space-between; padding: 0 2px 4px; font-weight: 700; }",
    ".pk-nav button { min-width: 44px; min-height: 40px; border: none; border-radius: 10px; background: transparent; color: var(--text); font: inherit; font-size: 18px; cursor: pointer; }",
    ".pk-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; text-align: center; font-variant-numeric: tabular-nums; }",
    ".pk-wd { font-size: 11px; color: var(--text-dim); padding: 2px 0; }",
    ".pk-grid button { min-height: 36px; border: none; border-radius: 9px; background: transparent; color: var(--text); font: inherit; font-size: 13px; cursor: pointer; padding: 0; }",
    ".pk-grid button.pk-out { color: var(--text-dim); opacity: .55; }",
    ".pk-grid button.pk-now { background: var(--accent); color: var(--accent-ink, var(--bg)); font-weight: 700; }",
    ".pk-sec { margin: 10px 6px 4px; font-size: 12px; font-weight: 700; color: var(--text-dim); text-transform: uppercase; letter-spacing: .04em; }",
    ".pk-row { display: flex; align-items: baseline; gap: 10px; width: 100%; min-height: 44px; padding: 6px; box-sizing: border-box; border: none;",
    "  border-radius: 10px; background: transparent; color: var(--text); font: inherit; text-align: left; cursor: pointer; }",
    ".pk-row .pk-t { flex: none; width: 46px; color: var(--accent); font-variant-numeric: tabular-nums; font-size: 13px; }",
    ".pk-row .pk-w { min-width: 0; overflow-wrap: anywhere; }",
    ".pk-row .pk-a { margin-left: auto; flex: none; color: var(--text-dim); font-size: 12px; }",
    ".pk-empty { padding: 6px; color: var(--text-dim); font-size: 13px; }",
    // STC-1: a Screen time row, its time on the right and a bar under it
    ".pk-row.pk-st { flex-wrap: wrap; row-gap: 4px; }",
    ".pk-row.pk-st .pk-t { margin-left: auto; width: auto; color: var(--text-dim); }",
    ".pk-bar { flex: 0 0 100%; height: 4px; border-radius: 2px; background: var(--accent-soft); overflow: hidden; }",
    ".pk-bar > span { display: block; height: 100%; border-radius: 2px; background: var(--accent); }",
    // NEWCARDS-2: a small action at the end of a row (Skip, Undo, +1, Done)
    ".pk-row .pk-act { margin-left: auto; flex: none; min-height: 36px; min-width: 44px; padding: 0 12px; border: 1px solid var(--border); border-radius: 9px;",
    "  background: transparent; color: var(--accent); font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; }",
    ".pk-row.pk-done .pk-w { color: var(--text-dim); }",
    ".pk-row:has(.pk-act) { align-items: center; cursor: default; }",
    ".pk-btns { display: flex; flex-wrap: wrap; gap: 6px; padding: 4px 6px; }",
    ".pk-btns .pk-act { flex: 1 1 auto; min-height: 44px; border: 1px solid var(--border); border-radius: 10px; background: transparent; color: var(--accent); font: inherit; font-weight: 700; cursor: pointer; }",
    ".pk-row .pk-lnk { flex: 1 1 auto; min-width: 0; min-height: 36px; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; padding: 4px 6px; margin: -4px 0 -4px -6px; border: none; border-radius: 8px;",
    "  background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }",
    ".pk-row .pk-lnk .pk-t { margin-left: auto; color: var(--text-dim); font-size: 13px; }",
    ".pk-row .pk-t.pk-late { color: var(--danger, #e5484d); }",
    // MAILCARD-1: Unread / Starred, one message per row
    ".pk-tabs { display: flex; gap: 4px; margin: 0 0 6px; }",
    ".pk-tab { flex: 1 1 0; min-height: 40px; border: 1px solid var(--border); border-radius: 9px; background: transparent; color: var(--text); font: inherit; font-size: 13px; cursor: pointer; }",
    ".pk-tab.on { background: var(--accent-soft); border-color: var(--accent); font-weight: 700; }",
    ".pk-row.pk-msg, .pk-lnk.pk-msg { flex-direction: column; align-items: stretch; flex-wrap: nowrap; gap: 2px; }",
    ".pk-row.pk-mrow { align-items: center; gap: 6px; }",
    ".pk-mrow .pk-act.pk-ic { padding: 0; width: 40px; min-width: 40px; display: inline-flex; align-items: center; justify-content: center; }",
    ".pk-msg .pk-who { font-size: 12px; color: var(--text-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
    ".pk-msg .pk-w { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
    ".pk-msg.pk-unread .pk-who, .pk-msg.pk-unread .pk-w { font-weight: 700; color: var(--text); }",
    ".pk-open { display: block; width: 100%; min-height: 44px; margin-top: 8px; border: 1px solid var(--border); border-radius: 12px;",
    "  background: transparent; color: var(--accent); font: inherit; font-weight: 700; cursor: pointer; }",
    ".pk-mt { font-size: 16px !important; overflow-wrap: anywhere; }",
    ".pk-ctl { display: flex; justify-content: center; gap: 14px; padding: 6px 0 2px; }",
    ".pk-mb { width: 48px; height: 48px; border: none; border-radius: 50%; background: transparent; color: var(--text); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; padding: 0; }",
    ".pk-mb svg { width: 22px; height: 22px; }",
    ".pk-mb.pk-play { background: var(--accent); color: var(--accent-ink, var(--bg)); }",
    "#sb-peek .pk-mb.pk-play:hover, #sb-peek .pk-mb.pk-play:focus-visible { background: var(--accent); outline: 2px solid var(--text); outline-offset: 2px; }",
    "#sb-peek button:hover, #sb-peek button:focus-visible { background: var(--accent-soft); outline: none; }",
    "#sb-peek .pk-grid button.pk-now:hover, #sb-peek .pk-grid button.pk-now:focus-visible { background: var(--accent); outline: 2px solid var(--text); outline-offset: -2px; }",
    // SB3 looks: the bar floats as a rounded pill inside its own 40 px
    // (nothing below moves). Never under high contrast.
    "html[data-oros-bar]:not([data-oros-contrast=\"high\"]) #oros-bar { background: transparent; border-bottom-color: transparent; box-shadow: none;",
    "  backdrop-filter: none; -webkit-backdrop-filter: none; }",
    "html[data-oros-bar]:not([data-oros-contrast=\"high\"]) #oros-bar::before { content: \"\"; position: absolute; z-index: -1; pointer-events: none;",
    "  left: 4px; right: 4px; top: calc(env(safe-area-inset-top, 0px) + 3px); bottom: 3px; border-radius: 14px; border: 1px solid var(--border); }",
    "html[data-oros-bar=\"glass\"]:not([data-oros-contrast=\"high\"]) #oros-bar::before { background: color-mix(in srgb, var(--bar-bg) 58%, transparent);",
    "  backdrop-filter: blur(18px) saturate(1.5); -webkit-backdrop-filter: blur(18px) saturate(1.5);",
    "  border-color: color-mix(in srgb, var(--text) 16%, transparent); box-shadow: 0 6px 20px var(--shadow), inset 0 1px 0 color-mix(in srgb, #fff 18%, transparent); }",
    "html[data-oros-bar=\"midnight\"]:not([data-oros-contrast=\"high\"]) #oros-bar { --text: #e9edf5; --text-dim: #a3adbd; --accent-soft: rgba(255, 255, 255, 0.09); color: #e9edf5; }",
    "html[data-oros-bar=\"midnight\"]:not([data-oros-contrast=\"high\"]) #oros-bar::before { background: rgba(10, 13, 20, 0.94);",
    "  border-color: rgba(255, 255, 255, 0.08); box-shadow: 0 6px 22px rgba(0, 0, 0, 0.35); }",
    "html[data-oros-bar=\"solid\"]:not([data-oros-contrast=\"high\"]) #oros-bar::before { background: var(--panel-bg); box-shadow: 0 2px 10px var(--shadow); }",
    // The system's "less transparency" reaches the bar through the shell's
    // data-oros-transparency (style.css), which "Keep the glass" can overrule.
    // SBZ-1 "islands": no strip. ISL-2: each group of the bar floats as
    // its own island, painted by islPaint() under the buttons (#sb-isl);
    // the centre zone keeps its own island.
    "html[data-oros-bar=\"islands\"]:not([data-oros-contrast=\"high\"]) #oros-bar::before { display: none; }",
    "#sb-isl { position: absolute; inset: 0; z-index: -1; pointer-events: none; }",
    "html:not([data-oros-bar=\"islands\"]) #sb-isl, html[data-oros-contrast=\"high\"] #sb-isl { display: none; }",
    "#sb-isl > i, html[data-oros-bar=\"islands\"]:not([data-oros-contrast=\"high\"]) #oros-bar #sb-zone-c:not([hidden]) {",
    "  position: absolute; background: color-mix(in srgb, var(--bar-bg) 82%, transparent); border: 1px solid var(--border); border-radius: 14px;",
    "  box-shadow: 0 4px 16px var(--shadow); box-sizing: border-box;",
    "  backdrop-filter: blur(14px) saturate(1.4); -webkit-backdrop-filter: blur(14px) saturate(1.4); }",
    "html[data-oros-bar=\"islands\"]:not([data-oros-contrast=\"high\"]) #oros-bar #sb-zone-c { padding: 0 6px; height: 34px; top: calc(env(safe-area-inset-top, 0px) + 3px); bottom: auto; }",
    // ISL-3: "less transparency" makes the islands solid in the islands look
    // only, and outweighs the island rule above (one more attribute), so the
    // centre island turns solid too; other looks keep their centre zone.
    "html[data-oros-transparency][data-oros-bar=\"islands\"]:not([data-oros-contrast=\"high\"]) :is(#sb-isl > i, #oros-bar #sb-zone-c:not([hidden])) { background: var(--panel-bg); backdrop-filter: none; -webkit-backdrop-filter: none; }",
    "html[data-oros-bar=\"islands\"]:not([data-oros-contrast=\"high\"]) #oros-bar [data-isl-gap] { margin-left: 20px !important; }",
    // Room between the two sides (inside the right side, so the bar's
    // fit counts it); on a tight bar Internet and Tor keep their icons.
    "html[data-oros-bar=\"islands\"]:not([data-oros-contrast=\"high\"]) #oros-bar .bar-right { padding-left: 16px; }",
    "html[data-oros-bar=\"islands\"]:not([data-oros-contrast=\"high\"]) #oros-bar.bar-tight :is(#oros-web-btn, #oros-tor-btn) > span { display: none; }",
    "@media (max-width: 600px) { html[data-oros-bar=\"islands\"]:not([data-oros-contrast=\"high\"]) #oros-bar [data-isl-gap] { margin-left: 14px !important; } }",
    // ISLAND-1: one dark pill at the top centre that grows when opened;
    // it keeps its own dark colours (like the Midnight bar) in every
    // theme; high contrast gives it the theme's colours and a border.
    "#sb-island { position: absolute; z-index: 5; left: 50%; top: calc(env(safe-area-inset-top, 0px) + 4px); transform: translateX(-50%);",
    "  display: flex; flex-direction: row; align-items: center; gap: 4px; min-width: 120px; max-width: min(34vw, 420px, var(--sbi-room, 420px)); box-sizing: border-box;",
    "  padding: 0 6px; border-radius: 16px; background: var(--sbi-bg, rgba(8, 10, 16, 0.96)); color: var(--text); box-shadow: 0 6px 22px rgba(0, 0, 0, 0.35);",
    "  --text: #eef1f7; --text-dim: #aab3c2; --accent-soft: rgba(255, 255, 255, 0.10); --border: rgba(255, 255, 255, 0.14);",
    "  transition: max-width var(--oros-pop-ms, 200ms) var(--oros-pop-ease, ease), border-radius var(--oros-pop-ms, 200ms) ease; }",
    "#sb-island[hidden] { display: none !important; }",
    "#sb-island.open { flex-direction: column; align-items: stretch; max-width: min(92vw, 380px); width: 380px; border-radius: 22px; padding: 0 10px 10px; }",
    "#sb-island .sbi-media { min-width: 0; flex: 1 1 auto; }",
    "#sb-island .sbi-live { display: flex; align-items: center; justify-content: center; gap: 2px; min-height: 32px; }",
    "#sb-island .sbi-live[hidden] { display: none; }",
    "#sb-island :is(.sb-chip, .sb-stop) { min-height: 32px; }",
    "#sb-island .sb-live::before { top: 3px; bottom: 3px; }",
    "#sb-island .sbi-media[hidden] { display: none; }",
    "#sb-island .sbi-line { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; min-height: 32px; padding: 0 6px;",
    "  border: none; border-radius: 14px; background: transparent; color: inherit; font: inherit; font-size: 12.5px; cursor: pointer; }",
    "#sb-island .sbi-line:focus-visible { outline: 2px solid #eef1f7; outline-offset: -2px; }",
    "#sb-island .sbi-txt { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }",
    "#sb-island.open .sbi-txt { white-space: normal; text-align: center; }",
    "#sb-island .sbi-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: #aab3c2; }",
    "#sb-island .sbi-dot.on { background: var(--sbi-tint, #4ade80); }",
    "#sb-island .sbi-panel[hidden] { display: none; }",
    "#sb-island .sbi-panel { padding-top: 4px; font-size: 13px; }",
    "#sb-island .sbi-top { display: flex; align-items: center; gap: 12px; }",
    "#sb-island .sbi-cover { flex: none; width: 56px; height: 56px; border-radius: 12px; object-fit: cover; background: rgba(255, 255, 255, 0.08); }",
    "#sb-island .sbi-tx { min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }",
    "#sb-island .sbi-t { font-size: 15px; overflow-wrap: anywhere; }",
    "#sb-island .sbi-a { color: var(--text-dim); font-size: 12px; overflow-wrap: anywhere; }",
    "#sb-island .sbi-prog { height: 4px; margin: 12px 2px 4px; border-radius: 2px; background: rgba(255, 255, 255, 0.16); overflow: hidden; }",
    "#sb-island .sbi-prog > span { display: block; height: 100%; border-radius: 2px; background: var(--sbi-tint, #eef1f7); }",
    "#sb-island .sbi-time { display: flex; justify-content: space-between; padding: 0 2px; color: var(--text-dim); font-size: 11.5px; font-variant-numeric: tabular-nums; }",
    "#sb-island .sbi-ctl { display: flex; justify-content: center; gap: 14px; padding: 6px 0 2px; }",
    "#sb-island .sbi-b { width: 44px; height: 44px; border: none; border-radius: 50%; background: transparent; color: inherit; cursor: pointer;",
    "  display: inline-flex; align-items: center; justify-content: center; padding: 0; }",
    "#sb-island .sbi-b svg { width: 22px; height: 22px; }",
    "#sb-island .sbi-b.sbi-play { background: var(--sbi-tint, #eef1f7); color: var(--sbi-tint-ink, #0b0e14); }",
    "#sb-island .sbi-open { display: block; width: 100%; min-height: 40px; margin-top: 8px; border: 1px solid var(--border); border-radius: 12px;",
    "  background: transparent; color: inherit; font: inherit; font-weight: 700; cursor: pointer; }",
    "@media (hover: hover) { #sb-island :is(.sbi-b, .sbi-open):hover { background: var(--accent-soft); } #sb-island .sbi-b.sbi-play:hover { background: var(--sbi-tint, #fff); filter: brightness(1.08); } }",
    "#sb-island :is(.sbi-b, .sbi-open):focus-visible { outline: 2px solid #eef1f7; outline-offset: 2px; }",
    "html[data-oros-contrast=\"high\"] #sb-island { background: var(--bg); color: var(--text); border: 2px solid var(--text); box-shadow: none; --text: inherit; --text-dim: inherit; }",
    "@media (prefers-reduced-motion: reduce) { #sb-island { transition: none; } }",
    "html[data-oros-motion] #sb-island { transition: none; }",
    "body.solo-mode #sb-island, body.till-mode #sb-island { display: none !important; }"
  ].join("\n");

  function applyLook() {
    var lk = lookOf(stored()), h = doc.documentElement;
    if (lk) h.setAttribute("data-oros-bar", lk); else h.removeAttribute("data-oros-bar");
    islSet(lk === "islands");
  }

  // ---------- ISL-2: the islands, one per group ----------
  // The buttons stay where every part of orOS (and the USB's extension)
  // put them; only the menu's actions and the USB's program windows move
  // after the menu button while the look is on (and back after it). Each
  // group gets a flex order, its first shown button a gap, and #sb-isl
  // one rounded island under each run of shown buttons, measured again
  // whenever a button comes, goes or changes size.
  var isl = null;
  function islSides() {
    var bar = doc.getElementById("oros-bar");
    return bar ? { bar: bar, l: bar.querySelector(".bar-left"), r: bar.querySelector(".bar-right") } : null;
  }
  function islSet(on) {
    if (on && !isl) {
      var sd = islSides();
      if (!sd || !sd.l || !sd.r) return;
      var layer = doc.createElement("div");
      layer.id = "sb-isl";
      layer.setAttribute("aria-hidden", "true");
      sd.bar.insertBefore(layer, sd.bar.firstChild);
      isl = { sd: sd, layer: layer, raf: 0, seen: [] };
      var q = function () { islQueue(); };
      isl.mo = root.MutationObserver ? new root.MutationObserver(function () { islMove(); islWatch(); q(); }) : null;
      if (isl.mo) { isl.mo.observe(sd.l, { childList: true }); isl.mo.observe(sd.r, { childList: true }); }
      isl.ro = root.ResizeObserver ? new root.ResizeObserver(q) : null;
      isl.onResize = q;
      root.addEventListener("resize", q);
      islMove();
      islWatch();
      islPaint();
    } else if (!on && isl) {
      var o = isl;
      isl = null;
      if (o.mo) o.mo.disconnect();
      if (o.ro) o.ro.disconnect();
      root.removeEventListener("resize", o.onResize);
      if (o.raf) root.cancelAnimationFrame(o.raf);
      o.layer.remove();
      islBack(o.sd);
      [o.sd.l, o.sd.r].forEach(function (side) {
        Array.prototype.forEach.call(side.children, function (c) { c.style.order = ""; c.removeAttribute("data-isl-gap"); });
      });
    }
  }
  // The menu's actions and the program windows go after the menu button.
  function islMove() {
    if (!isl) return;
    ISL_LEFT.forEach(function (id) {
      var e = doc.getElementById(id);
      if (e && e.parentNode === isl.sd.r) isl.sd.l.appendChild(e);
    });
  }
  // …and back where the USB's extension put them: windows before its
  // tray icons, Internet and Tor before its System button.
  function islBack(sd) {
    ISL_LEFT.forEach(function (id) {
      var e = doc.getElementById(id);
      if (!e || e.parentNode !== sd.l) return;
      var before = doc.getElementById(id === "oros-win-bar" ? "oros-tray-bar" : "oros-system-btn");
      if (before && before.parentNode === sd.r) sd.r.insertBefore(e, before); else sd.r.appendChild(e);
    });
  }
  function islWatch() {
    if (!isl || !isl.ro) return;
    isl.ro.disconnect();
    [isl.sd.l, isl.sd.r].forEach(function (side) {
      isl.ro.observe(side);
      Array.prototype.forEach.call(side.children, function (c) { isl.ro.observe(c); });
    });
  }
  function islQueue() {
    if (!isl || isl.raf) return;
    isl.raf = root.requestAnimationFrame(function () { if (isl) { isl.raf = 0; islPaint(); } });
  }
  function islPaint() {
    if (!isl) return;
    var b = isl.sd.bar.getBoundingClientRect(), PAD = 6, H = 34;
    var top = Math.round(b.height - 37), boxes = [], refit = false;
    [isl.sd.l, isl.sd.r].forEach(function (side) {
      var items = Array.prototype.map.call(side.children, function (c, i) {
        var g = islGroup(c.id);
        var ord = String(ISL_ORDER[g] || 2);
        if (c.style.order !== ord) c.style.order = ord;
        return { el: c, g: g, o: ISL_ORDER[g] || 2, i: i };
      });
      items.sort(function (x, y) { return x.o - y.o || x.i - y.i; });
      items.forEach(function (it) {
        var r = it.el.getBoundingClientRect();
        it.r = r;
        it.w = it.el.hidden || it.el.id === "sb-isl" ? 0 : r.width;
      });
      var res = islRuns(items);
      items.forEach(function (it, i) {
        var gap = res.gaps.indexOf(i) !== -1;
        if (gap === it.el.hasAttribute("data-isl-gap")) return;
        if (gap) it.el.setAttribute("data-isl-gap", ""); else it.el.removeAttribute("data-isl-gap");
        refit = true;
      });
      res.runs.forEach(function (run) {
        var x0 = Infinity, x1 = -Infinity;
        for (var i = run.from; i <= run.to; i++) {
          var it = items[i];
          if (!(it.w > 0)) continue;
          x0 = Math.min(x0, it.r.left); x1 = Math.max(x1, it.r.right);
        }
        if (x1 > x0) boxes.push([Math.round(x0 - b.left - PAD), Math.round(x1 - x0 + 2 * PAD), run.g]);
      });
    });
    // A gap that came or went changes the bar's width: fit it again (the
    // islands are measured once more when the fit has moved things).
    if (refit && host) { call(function () { host.fit(); }); setTimeout(islQueue, 200); }
    var sig = top + ":" + boxes.join(";");
    if (isl.layer.getAttribute("data-sig") === sig) return;
    isl.layer.setAttribute("data-sig", sig);
    while (isl.layer.children.length > boxes.length) isl.layer.lastChild.remove();
    boxes.forEach(function (bx, i) {
      var e = isl.layer.children[i];
      if (!e) { e = doc.createElement("i"); isl.layer.appendChild(e); }
      e.setAttribute("data-g", bx[2]);
      e.style.cssText = "left:" + bx[0] + "px;width:" + bx[1] + "px;top:" + top + "px;height:" + H + "px";
    });
  }

  function injectCss() {
    if (doc.getElementById("sb-css")) return;
    var s = doc.createElement("style");
    s.id = "sb-css";
    s.textContent = CSS;
    doc.head.appendChild(s);
  }

  function isLive(kind) { return LIVE.indexOf(kind) !== -1; }
  // CARD-MENU: right-click, or a long press on a touch screen, runs fn;
  // → held(): true once after a long press (the click that follows it
  // must not open the app).
  function menuHook(b, kind, fn) {
    var pressed = 0, pt = 0, ran = 0;
    if (isLive(kind)) return function () { return false; };
    var once = function () { if (Date.now() - ran < 800) return; ran = Date.now(); fn(); };   // a long press also fires contextmenu
    b.addEventListener("contextmenu", function (e) { e.preventDefault(); e.stopPropagation(); once(); });
    b.addEventListener("pointerdown", function (e) {
      if (e.pointerType !== "touch") return;
      clearTimeout(pt);
      pt = setTimeout(function () { pressed = 1; once(); }, 550);
    });
    ["pointerup", "pointercancel", "pointerleave", "pointermove"].forEach(function (ev) {
      b.addEventListener(ev, function (e) { if (ev !== "pointermove" || Math.abs(e.movementX) + Math.abs(e.movementY) > 6) clearTimeout(pt); });
    });
    return function () { if (pressed) { pressed = 0; return true; } return false; };
  }
  // el: what the fit folds; btn: what opens the app (a live pill's el is its group)
  function makeChip(kind) {
    var b = doc.createElement("button");
    b.type = "button";
    b.className = "sb-chip";
    b.setAttribute("data-sb", kind);
    b.innerHTML = icon(kind);                          // fixed markup, never data
    var v = doc.createElement("span"); v.className = "sb-v";
    var l = doc.createElement("span"); l.className = "sb-l";
    b.appendChild(v); b.appendChild(l);
    var held = menuHook(b, kind, function () { cardMenu(kind, b); });
    b.addEventListener("click", function (e) { e.stopPropagation(); if (held()) return; go(kind); });
    var c = { el: b, btn: b, v: v, l: l, key: "", go: null, stop: null, sb: null, icon: icon(kind) ? 1 : 0 };
    if (live && isLive(kind)) live.wrap(c, kind, halt);
    c.el.hidden = true;
    return c;
  }

  // ---------- The fold button and its panel ----------
  function folded() { return (root.innerWidth || 0) <= FOLD_W; }
  function makeMore() {
    var b = doc.createElement("button");
    b.type = "button";
    b.className = "sb-chip sb-more";
    b.innerHTML = IC.more;
    var v = doc.createElement("span"); v.className = "sb-v";
    b.appendChild(v);
    b.hidden = true;
    b.setAttribute("aria-haspopup", "dialog");
    b.setAttribute("aria-expanded", "false");
    b.addEventListener("click", function (e) { e.stopPropagation(); if (pop) closePop(true); else openPop(); });
    return { el: b, v: v };
  }
  // The chips the bar has no room for, that have something to say.
  function foldedKinds() {
    return Object.keys(chips).filter(function (k) { var c = chips[k]; return c.key !== "" && c.el.hasAttribute("data-sb-drop"); })
      .sort(function (a, b) { var r = row(); return r.indexOf(a) - r.indexOf(b); });
  }
  function paintMore() {
    if (!more) return;
    var ks = locked() ? [] : foldedKinds(), n = ks.length;
    var all = n && n === Object.keys(chips).filter(function (k) { return chips[k].key !== ""; }).length;
    var txt = n ? (all ? String(n) : "+" + n) : "";
    if (more.v.textContent !== txt) more.v.textContent = txt;
    var tip = t("sb.more.tip").replace("{n}", n);
    if (more.el.title !== tip) { more.el.title = tip; more.el.setAttribute("aria-label", tip); }
    if (more.el.hidden !== !n) more.el.hidden = !n;
    if (!n) closePop();
    else if (pop) fillPop(ks);
    paintHome();
  }
  // One card (the folded panel, the phone home screen): the chip's text,
  // painted with textContent; the icon is the shell's own static SVG.
  function makeCard(k, onMenu, onGo) {
    var c = chips[k], b = doc.createElement("button");
    b.type = "button";
    b.className = "sb-card" + (/\bsb-soon\b|\bsb-now\b/.test(c.btn.className) ? " sb-soon" : "");
    b.setAttribute("data-sb", k);
    b.innerHTML = icon(k);
    var box2 = doc.createElement("span"); box2.className = "sb-ct";
    var val = c.v.textContent + (c.l.textContent && !c.l.hidden ? " " + c.l.textContent : "");
    var tip = c.btn.title || "";
    if (tip.indexOf(c.v.textContent) === 0) tip = tip.slice(c.v.textContent.length).replace(/^[\s·:]+/, "");
    if (c.l.textContent && !c.l.hidden && tip.indexOf(c.l.textContent) === 0) tip = tip.slice(c.l.textContent.length).replace(/^[\s·:]+/, "");   // said once
    var v = doc.createElement("b"); v.textContent = val;      // textContent: never HTML
    var l = doc.createElement("small"); l.textContent = tip;
    box2.appendChild(v); box2.appendChild(l); b.appendChild(box2);
    var held = menuHook(b, k, onMenu);
    b.addEventListener("click", function (e) { e.stopPropagation(); if (held()) return; onGo(); });
    return b;
  }
  function fillPop(ks) {
    var sig = ks.map(function (k) { return k + "\u0001" + chips[k].key + "\u0001" + (chips[k].stop ? 1 : 0); }).join("\u0002");
    if (pop.getAttribute("data-sig") === sig) return;
    pop.setAttribute("data-sig", sig);
    var had = doc.activeElement && pop.contains(doc.activeElement) ? doc.activeElement.getAttribute("data-sb") : null;
    var hadStop = had && /sb-stop/.test(doc.activeElement.className);
    while (pop.firstChild) pop.removeChild(pop.firstChild);
    ks.forEach(function (k) {
      var c = chips[k];
      var b = makeCard(k, function () { closePop(); cardMenu(k, more && more.el); }, function () { closePop(); go(k); });
      pop.appendChild(c.stop && live ? live.row(b, k, c, halt) : b);
    });
    var f = had && pop.querySelector((hadStop ? ".sb-stop" : ".sb-card") + '[data-sb="' + had + '"]');
    if (f) f.focus();
  }
  function onPopKey(e) { if (e.key === "Escape" && pop) { e.preventDefault(); closePop(true); } }
  function onPopDown(e) {
    if (!pop || pop.contains(e.target) || (more && more.el.contains(e.target))) return;
    closePop();
  }
  function openPop() {
    if (pop || !more) return;
    var ks = foldedKinds();
    if (!ks.length) return;
    pop = doc.createElement("div");
    pop.id = "sb-pop";
    if (folded()) pop.className = "sb-strip";          // STRIP-1: a row of cards under the bar on a phone
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", t("sb.more.title"));
    doc.body.appendChild(pop);
    more.el.setAttribute("aria-expanded", "true");
    doc.addEventListener("keydown", onPopKey, true);
    doc.addEventListener("mousedown", onPopDown, true);
    doc.addEventListener("touchstart", onPopDown, true);
    fillPop(ks);
    var first = pop.querySelector(".sb-card");
    if (first) first.focus();
  }
  function closePop(focusBtn) {
    if (!pop) return;
    pop.remove();
    pop = null;
    doc.removeEventListener("keydown", onPopKey, true);
    doc.removeEventListener("mousedown", onPopDown, true);
    doc.removeEventListener("touchstart", onPopDown, true);
    if (more) { more.el.setAttribute("aria-expanded", "false"); if (focusBtn) more.el.focus(); }
  }

  // HOME-CARDS (v1.17.0): on the phone home screen (launcher.js DOCK-HOME,
  // homeSlot) every card that has something to say sits in a strip you
  // swipe, above the icons. Same cards as the bar: nothing behind the
  // screen lock, nothing Sensitive work or a card's own rules hide.
  var homeEl = null;
  function homeSlot() { return call(function () { return root.orosLauncher.homeSlot(); }) || null; }
  function homeKinds() {
    return homeOrder(row(), Object.keys(chips).filter(function (k) { return chips[k].key !== ""; }), urgent);
  }
  function paintHome() {
    var slot = host && box && !locked() ? homeSlot() : null;
    var ks = slot ? homeKinds() : [];
    if (!ks.length) { if (homeEl) { homeEl.remove(); homeEl = null; } return; }
    if (!homeEl) {
      homeEl = doc.createElement("div");
      homeEl.id = "sb-home";
      homeEl.setAttribute("role", "region");
    }
    if (homeEl.parentNode !== slot) slot.appendChild(homeEl);
    homeEl.setAttribute("aria-label", t("sb.more.title"));
    var sig = ks.map(function (k) { return k + "\u0001" + chips[k].key + "\u0001" + (chips[k].stop ? 1 : 0); }).join("\u0002");
    if (homeEl.getAttribute("data-sig") === sig) return;
    homeEl.setAttribute("data-sig", sig);
    var had = doc.activeElement && homeEl.contains(doc.activeElement) ? doc.activeElement.getAttribute("data-sb") : null;
    var x = homeEl.scrollLeft;
    while (homeEl.firstChild) homeEl.removeChild(homeEl.firstChild);
    ks.forEach(function (k) {
      var c = chips[k], b = makeCard(k, function () { cardMenu(k, b); }, function () { go(k); });
      homeEl.appendChild(c.stop && live ? live.row(b, k, c, halt) : b);
    });
    homeEl.scrollLeft = x;
    var f = had && homeEl.querySelector('.sb-card[data-sb="' + had + '"]');
    if (f) f.focus();
  }

  // BAT-1: navigator.getBattery() once, the first time the card is on.
  var bat = null, batAsked = false;
  function watchBattery() {
    if (batAsked) return;
    batAsked = true;
    var nav = root.navigator;
    if (!nav || typeof nav.getBattery !== "function") return;
    call(function () {
      nav.getBattery().then(function (b) {
        var up = function () {
          bat = { level: b.level, charging: b.charging, chargingTime: b.chargingTime };
          if (chips.battery) chips.battery.key = "";
          paint(false);
        };
        ["levelchange", "chargingchange", "chargingtimechange"].forEach(function (ev) { b.addEventListener(ev, up); });
        up();
      }, function () {});
    });
  }

  // ---------- PEEK-1: peek panels ----------
  // One panel at a time, under the bar like #sb-pop. The weather chip is
  // the shell's (#wx-chip); the event peek is the event chip's. Data is
  // painted with textContent; the icons are the shell's own static SVG.
  var peekEl = null, peekKind = "", peekFrom = null, peekAt = null;
  function el(tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function pbtn(cls, text, fn, label) {
    var b = el("button", cls, text);
    b.type = "button";
    if (label) b.setAttribute("aria-label", label);
    b.addEventListener("click", function (e) { e.stopPropagation(); fn(e); });
    return b;
  }
  function onPeekKey(e) { if (e.key === "Escape" && peekEl) { e.preventDefault(); closePeek(true); } }
  function onPeekDown(e) {
    if (!peekEl || peekEl.contains(e.target) || (peekFrom && peekFrom.contains(e.target))) return;
    closePeek();
  }
  function closePeek(refocus) {
    if (!peekEl) return;
    peekEl.remove();
    peekEl = null;
    doc.removeEventListener("keydown", onPeekKey, true);
    doc.removeEventListener("mousedown", onPeekDown, true);
    doc.removeEventListener("touchstart", onPeekDown, true);
    var from = peekFrom;
    peekFrom = null; peekKind = "";
    if (from) { from.setAttribute("aria-expanded", "false"); if (refocus && doc.contains(from)) from.focus(); }
  }
  function openApp(id) { closePeek(); call(function () { host.open(id); }); }
  function fillWeather(p, w) {
    var l = loc();
    var h = el("div", "pk-h");
    var ic = el("span");
    ic.innerHTML = w.icon || "";                       // the shell's own static icon
    h.appendChild(ic);
    var tx = el("div");
    tx.appendChild(el("b", null, Math.round(w.temp) + "°"));
    tx.appendChild(el("small", null, w.place || ""));
    h.appendChild(tx);
    p.appendChild(h);
    // RAIN-1 (wave 2, 23): rain in the next hour, then the next hours.
    var hrs = Array.isArray(w.hours) ? w.hours : [];
    var soon = hrs.slice(0, 2).reduce(function (m, x) { return typeof x.pop === "number" && x.pop > m ? x.pop : m; }, -1);
    if (hrs.length) {
      p.appendChild(el("div", "pk-empty" + (soon >= 50 ? " pk-rainsoon" : ""), soon >= 50 ? t("pk.rainHour").replace("{n}", Math.round(soon)) : soon >= 0 ? t("pk.dryHour") : ""));
      var strip = el("div", "pk-hours");
      strip.setAttribute("role", "list");
      hrs.slice(0, 8).forEach(function (x) {
        var c = el("div", "pk-hr");
        c.setAttribute("role", "listitem");
        c.appendChild(el("small", null, x.t));
        var hi = el("span");
        hi.innerHTML = x.icon || "";                    // static icon
        hi.setAttribute("aria-hidden", "true");
        c.appendChild(hi);
        c.appendChild(el("b", null, typeof x.temp === "number" ? Math.round(x.temp) + "°" : "–"));
        c.appendChild(el("small", "pk-pop", typeof x.pop === "number" && x.pop >= 10 ? Math.round(x.pop) + "%" : ""));
        c.setAttribute("aria-label", x.t + ": " + (typeof x.temp === "number" ? Math.round(x.temp) + "°" : "") + (typeof x.pop === "number" && x.pop >= 10 ? ", " + t("pk.rain").replace("{n}", Math.round(x.pop)) : ""));
        strip.appendChild(c);
      });
      p.appendChild(strip);
    }
    var today = ymdOf(new Date());
    w.days.forEach(function (d) {
      var dt = new Date(+d.date.slice(0, 4), +d.date.slice(5, 7) - 1, +d.date.slice(8, 10));
      var name = d.date === today ? t("pk.today") : dt.toLocaleDateString(l, { weekday: "long" });
      var r = el("div", "pk-day");
      r.appendChild(el("span", "pk-d", name));
      var di = el("span");
      di.innerHTML = d.icon || "";                     // static icon
      di.setAttribute("aria-hidden", "true");
      r.appendChild(di);
      r.appendChild(el("span", null, hiLo(d.max, d.min)));
      r.appendChild(el("span", "pk-pop", typeof d.pop === "number" && d.pop >= 10 ? Math.round(d.pop) + "%" : ""));
      r.setAttribute("aria-label", name + ": " + hiLo(d.max, d.min) + (typeof d.pop === "number" && d.pop >= 10 ? ", " + t("pk.rain").replace("{n}", Math.round(d.pop)) : ""));
      p.appendChild(r);
    });
    p.appendChild(pbtn("pk-open", t("pk.open").replace("{app}", appName("weather") || "Weather"), function () { openApp("weather"); }));
  }
  function monthOf(y, m) {
    var W = root.orosWidgets && root.orosWidgets.model;
    return W && typeof W.monthGrid === "function" ? W.monthGrid(y, m) : [];
  }
  function fillEvent(p) {
    var now = new Date(), today = ymdOf(now), l = loc();
    if (!peekAt) peekAt = { y: now.getFullYear(), m: now.getMonth() };
    // JOIN-1 (wave 2, 22): the next event of today first, with `Join` for
    // an online meeting and `Route` for a place (Maps gives the time to
    // leave). Never under Sensitive work.
    var nx = !strict() && todayCache && todayCache.groups ? (function () {
      var hid = {};
      (todayCache.apps || []).forEach(function (a) { if (a.sensitive) hid[a.id] = true; });
      return nextEvent(todayCache.groups.today, now.getHours() * 60 + now.getMinutes(), hid);
    })() : null;
    if (nx) {
      var nr = nx.row, link = joinLinkOf(nr), route = (nr.acts || []).filter(function (a) { return a && a.k === "route"; })[0];
      p.appendChild(el("div", "pk-sec", t(nx.now ? "sb.event.now" : "sb.join.next")));
      var line = el("div", "pk-row pk-st");
      var go = pbtn("pk-lnk", null, function () { closePeek(); call(function () { root.orosToday.open(nr.app, nr.target); }); }, (nr.time || "") + " " + nr.title);
      go.appendChild(el("span", "pk-t", nr.time || ""));
      go.appendChild(el("span", "pk-w", nr.title));
      line.appendChild(go);
      if (link) line.appendChild(pbtn("pk-act", t("sb.join.join"), function () {
        closePeek();
        try { var w = root.open(link, "_blank", "noopener,noreferrer"); if (w) w.opener = null; } catch (e) {}
      }, t("sb.join.joinL").replace("{t}", nr.title)));
      if (route && !link) line.appendChild(pbtn("pk-act", t("sb.join.route"), function () {
        closePeek(); call(function () { root.orosToday.act(route); });
      }, t("sb.join.routeL").replace("{t}", nr.title)));
      p.appendChild(line);
    }
    var nav = el("div", "pk-nav");
    var title = new Date(peekAt.y, peekAt.m, 1).toLocaleDateString(l, { month: "long", year: "numeric" });
    function shift(n) {
      var d = new Date(peekAt.y, peekAt.m + n, 1);
      peekAt = { y: d.getFullYear(), m: d.getMonth() };
      repaintPeek(n < 0 ? ".pk-prev" : ".pk-next");
    }
    nav.appendChild(pbtn("pk-prev", "‹", function () { shift(-1); }, t("wg.prev")));
    nav.appendChild(el("span", null, title));
    nav.appendChild(pbtn("pk-next", "›", function () { shift(1); }, t("wg.next")));
    p.appendChild(nav);
    var g = el("div", "pk-grid");
    for (var i = 0; i < 7; i++) {                     // 1 Jan 2024 is a Monday
      var wd = el("span", "pk-wd", new Date(2024, 0, 1 + i).toLocaleDateString(l, { weekday: "narrow" }));
      wd.setAttribute("aria-hidden", "true");
      g.appendChild(wd);
    }
    monthOf(peekAt.y, peekAt.m).forEach(function (week) {
      week.forEach(function (c) {
        var long = new Date(c.y, c.m, c.d).toLocaleDateString(l, { weekday: "long", day: "numeric", month: "long" });
        var b = pbtn((c.out ? "pk-out" : "") + (c.ymd === today ? " pk-now" : ""), c.d, function () {
          closePeek(); call(function () { host.openDay(c.ymd); });
        }, long);
        if (c.ymd === today) b.setAttribute("aria-current", "date");
        g.appendChild(b);
      });
    });
    p.appendChild(g);
    p.appendChild(el("div", "pk-sec", t("pk.today")));
    var res = todayCache, hidden = {};
    ((res && res.apps) || []).forEach(function (a) { if (a.sensitive) hidden[a.id] = true; });
    var rows = peekRows(res && res.groups && res.groups.today, hidden, 6);
    var st = strict();
    rows.forEach(function (r) {
      var what = st ? t("sb.event.hidden") : r.title, app = appName(r.app) || r.app;
      var b = pbtn("pk-row", null, function () {
        closePeek(); call(function () { root.orosToday.open(r.app, r.target); });
      }, (r.time ? r.time + " " : "") + what + " · " + app);
      b.appendChild(el("span", "pk-t", r.time || ""));
      b.appendChild(el("span", "pk-w", what));
      b.appendChild(el("span", "pk-a", app));
      p.appendChild(b);
    });
    if (!rows.length) p.appendChild(el("div", "pk-empty", t("pk.none")));
    p.appendChild(pbtn("pk-open", t("pk.open").replace("{app}", appName("calendar") || "Calendar"), function () { openApp("calendar"); }));
  }
  // NOWPLAY-1: what plays, with Previous / Play-Pause / Next and Open.
  var IC_PREV = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="2.5" height="14" rx="1"/><path d="M19 5.8v12.4a.8.8 0 0 1-1.2.7L9 12.7a.8.8 0 0 1 0-1.4l8.8-6.2a.8.8 0 0 1 1.2.7z"/></svg>';
  var IC_NEXT = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="16.5" y="5" width="2.5" height="14" rx="1"/><path d="M5 5.8v12.4a.8.8 0 0 0 1.2.7l8.8-6.2a.8.8 0 0 0 0-1.4L6.2 5.1A.8.8 0 0 0 5 5.8z"/></svg>';
  var IC_PLAY = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
  var IC_PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
  var mediaShown = null;               // the player the panel shows (kept while it pauses)
  // DRINK-1 (wave 2, 25): Water's day in a panel: how far, the last
  // seven days, and `+1 glass`, which Water itself adds (its { sip:
  // "glass" } link, the phone widget's, with Undo there).
  function waterNow() {
    var C = root.orosWaterCore;
    if (!C) return null;
    var data = null;
    try { data = C.parse(localStorage.getItem(C.STORAGE_KEY)); } catch (e) {}
    return data && C.hasAny(data) ? { C: C, data: data } : null;
  }
  function fillWater(p) {
    var w = waterNow();
    if (!w) return false;
    var C = w.C, data = w.data, day = ymdOf(new Date()), L = lang();
    var tot = C.dayTotal(data, day), goal = C.goalFor(data, day);
    p.appendChild(el("div", "pk-sec", appName("water") || "Water"));
    var r = el("div", "pk-row pk-st");
    r.appendChild(el("span", "pk-w", t("sb.water.today")));
    r.appendChild(el("span", "pk-t", C.fmtAmount(tot, data.prefs, L) + (goal ? " / " + C.fmtAmount(goal, data.prefs, L) : "")));
    if (goal) {
      var bar = el("span", "pk-bar"), fill = el("span", "");
      fill.style.width = Math.min(100, Math.round(tot / goal * 100)) + "%";
      bar.appendChild(fill); r.appendChild(bar);
    }
    p.appendChild(r);
    var days = [];
    for (var i = 6; i >= 0; i--) days.push(C.addDays(day, -i));
    var wk = el("div", "pk-week");
    wk.setAttribute("role", "img");
    var top = Math.max(goal || 0, 1);
    days.forEach(function (d) { top = Math.max(top, C.dayTotal(data, d)); });
    wk.setAttribute("aria-label", t("sb.week.water") + ": " + days.map(function (d) { return C.fmtAmount(C.dayTotal(data, d), data.prefs, L); }).join(", "));
    days.forEach(function (d, j) {
      var c = el("span", "pk-wd" + (j === 6 ? " pk-today" : "")), b = el("span", "pk-wb");
      var v = C.dayTotal(data, d);
      b.style.height = Math.max(v ? 8 : 2, Math.round(v / top * 100)) + "%";
      c.appendChild(b);
      var nm = "";
      try { nm = new Date(d + "T12:00:00").toLocaleDateString(loc(), { weekday: "narrow" }); } catch (e) {}
      c.appendChild(el("small", null, nm));
      wk.appendChild(c);
    });
    p.appendChild(wk);
    p.appendChild(pbtn("pk-open", t("sb.water.add"), function () {
      closePeek();
      call(function () { root.__orosOpenAt("water", { sip: "glass" }); });
    }));
    p.appendChild(pbtn("pk-open", t("pk.open").replace("{app}", appName("water") || "Water"), function () { openApp("water"); }));
    return true;
  }
  // TICK-1 (wave 2, 24): the tasks of the Tasks card (late and today, from
  // the Today summary) in a panel; `Done` hands one to its app as Today's
  // own tick does (orosToday.done: the app ticks it, Undo there). Never
  // under Sensitive work, never a row of an app kept out of search.
  function taskRows() {
    var res = todayCache, g = res && res.groups;
    if (!g || strict()) return [];
    var hidden = {};
    (res.apps || []).forEach(function (a) { if (a && a.sensitive) hidden[a.id] = 1; });
    return (g.overdue || []).map(function (r) { return { r: r, late: true }; })
      .concat((g.today || []).map(function (r) { return { r: r, late: false }; }))
      .filter(function (x) { return x.r && x.r.kind === "task" && typeof x.r.title === "string" && !hidden[x.r.app]; });
  }
  function fillTasks(p) {
    var list = taskRows(), H = root.orosToday;
    if (!list.length || !H) return false;
    p.appendChild(el("div", "pk-sec", t("sb.k.tasks")));
    list.slice(0, 8).forEach(function (x) {
      var r = x.r, row = el("div", "pk-row pk-st");
      var go = pbtn("pk-lnk", null, function () { closePeek(); call(function () { H.open(r.app, r.target); }); }, r.title);
      go.appendChild(el("span", "pk-w", r.title));
      var when = x.late ? t("sb.ag.late") : (r.time || "");
      if (when) go.appendChild(el("span", "pk-t" + (x.late ? " pk-late" : ""), when));
      row.appendChild(go);
      if (r.done && typeof H.done === "function") row.appendChild(pbtn("pk-act", t("sb.ag.done"), function () {
        closePeek();
        call(function () { H.done(r.app, r.done); });
        todayAt = 0;
      }, t("sb.ag.doneL").replace("{t}", r.title)));
      p.appendChild(row);
    });
    var n = taskCount(todayCache.groups);
    if (n > Math.min(8, list.length)) p.appendChild(el("div", "pk-empty", t("sb.list.more").replace("{n}", n - Math.min(8, list.length)).trim()));
    p.appendChild(pbtn("pk-open", t("pk.open").replace("{app}", appName("today") || "Today"), function () { openApp("today"); }));
    return true;
  }
  // FOCUS-SB (wave 2, 26): the Pomodoro leg in a panel, with the Focus
  // timer card's own actions (orosWidgets.pm: the same record and alarm).
  function pmState() { return call(function () { return root.orosWidgets.pm.now(); }) || null; }
  function fillFocus(p) {
    var s = pmState(), W = root.orosWidgets;
    if (!s || !W || !W.pm) return false;
    p.appendChild(el("div", "pk-sec", t(s.phase === "break" ? "sb.focus.break" : "sb.focus.work")));
    var r = el("div", "pk-row pk-st");
    r.appendChild(el("span", "pk-w pk-mt", clock(s.left)));
    r.appendChild(el("span", "pk-t", t(s.mode === "run" ? (s.phase === "break" ? "sb.focus.break" : "sb.focus.work") : s.mode === "pause" ? "wg.pomo.paused" : "wg.pomo.ready")));
    p.appendChild(r);
    var day = null;
    try { day = focusDay(localStorage.getItem("oros-time-data"), localStorage.getItem("oros-time-pmrun"), ymdOf(new Date())); } catch (e) {}
    if (day) p.appendChild(el("div", "pk-row", t(day.n >= day.goal ? "sb.focus.met" : "sb.focus.goal").replace("{n}", day.n).replace("{g}", day.goal)));
    var row = el("div", "pk-btns");
    var act = function (what) { return function () { call(function () { W.pm.act(what); }); setTimeout(function () { repaintPeek(".pk-btns button"); }, 50); }; };
    row.appendChild(pbtn("pk-act", t(s.mode === "run" ? "wg.pomo.pause" : s.mode === "pause" ? "wg.pomo.resume" : "wg.pomo.start"), act(s.mode === "run" ? "pause" : "start")));
    if (s.mode !== "idle") {
      row.appendChild(pbtn("pk-act", "−5", act("minus"), t("wg.pomo.minus")));
      row.appendChild(pbtn("pk-act", "+5", act("plus"), t("wg.pomo.plus")));
    }
    row.appendChild(pbtn("pk-act", t("wg.pomo.skip"), act("skip"), t("wg.pomo.skipTo").replace("{p}", t(s.phase === "work" ? "wg.pomo.break" : "wg.pomo.work"))));
    p.appendChild(row);
    p.appendChild(pbtn("pk-open", t("pk.open").replace("{app}", appName("time") || "Time"), function () { openApp("time"); }));
    return true;
  }
  function fillMedia(p) {
    var list = call(function () { return host.media(); }) || [];
    var m = null;
    if (mediaShown) list.forEach(function (x) { if (x && x.id === mediaShown) m = x; });
    if (!m) { var pl = playingOf(list); m = pl ? pl.m : null; }
    if (!m) return false;
    mediaShown = m.id;
    var parts = String(m.title || "").split(" · "), st = strict();
    // COVERTINT-1: the player takes the cover's colours (contrast checked in the shell)
    var tn = st ? null : call(function () { return host.tint ? host.tint(m.title) : null; });
    [["--panel-bg", "bg"], ["--text", "ink"], ["--text-dim", "dim"], ["--accent", "tint"], ["--accent-ink", "tintInk"], ["--accent-soft", "soft"], ["--border", "border"]].forEach(function (v) {
      if (tn && typeof tn.bg === "string") p.style.setProperty(v[0], tn[v[1]]); else p.style.removeProperty(v[0]);
    });
    var h = el("div", "pk-h");
    var tx = el("div");
    tx.appendChild(el("b", "pk-mt", st ? m.name : (parts[0] || m.name)));
    tx.appendChild(el("small", null, st ? "" : [parts.slice(1).join(" · "), m.name].filter(Boolean).join(" · ")));
    h.appendChild(tx);
    p.appendChild(h);
    var ctl = el("div", "pk-ctl");
    var again = function (sel) { setTimeout(function () { repaintPeek(sel); }, 250); };
    function cb(cls, ic, label, fn) { var b = pbtn(cls, null, fn, label); b.innerHTML = ic; ctl.appendChild(b); }   // static icons
    if (typeof m.prev === "function") cb("pk-mb pk-prev", IC_PREV, t("wg.media.prev") + " · " + m.name, function () { m.prev(); again(".pk-prev"); });
    cb("pk-mb pk-play", m.playing ? IC_PAUSE : IC_PLAY, t(m.playing ? "qs.pause" : "qs.play") + " · " + m.name, function () { m.toggle(); again(".pk-play"); });
    if (typeof m.next === "function") cb("pk-mb pk-next", IC_NEXT, t("wg.media.next") + " · " + m.name, function () { m.next(); again(".pk-next"); });
    p.appendChild(ctl);
    p.appendChild(pbtn("pk-open", t("pk.open").replace("{app}", m.name), function () { closePeek(); call(function () { m.open(); }); }));
    return true;
  }
  function repaintPeek(focusSel) {
    if (!peekEl) return;
    while (peekEl.firstChild) peekEl.removeChild(peekEl.firstChild);
    if (peekKind === "menu") {
      fillMenu(peekEl);
    } else if (peekKind === "media") {
      if (!fillMedia(peekEl)) { closePeek(); return; }
    } else if (peekKind === "focus") {
      if (!fillFocus(peekEl)) { closePeek(); return; }
    } else if (peekKind === "tasks") {
      if (!fillTasks(peekEl)) { closePeek(); return; }
    } else if (peekKind === "water") {
      if (!fillWater(peekEl)) { closePeek(); return; }
    } else if (peekKind === "weather") {
      var w = call(function () { return host.weather(); });
      if (!w || !Array.isArray(w.days) || !w.days.length) { closePeek(); return; }
      fillWeather(peekEl, w);
    } else if (APP_PEEK[peekKind]) {
      if (!apps || !call(function () { return apps.fill(peekKind, peekEl, peekKit); })) { closePeek(); return; }
    } else fillEvent(peekEl);
    var f = (focusSel && peekEl.querySelector(focusSel)) || peekEl.querySelector("button");
    if (f) f.focus();
  }
  // → true when a panel opened (or the same one closed); false when there
  // is nothing to show, so the caller opens the app as before.
  // What smartbar-apps.js may use to paint its peeks.
  var peekKit = { el: el, pbtn: function (cls, text, fn, label) { return pbtn(cls, text, fn, label); },
                  close: function () { closePeek(); }, open: function (id) { openApp(id); } };
  function peek(kind, from) {
    if (!host || (kind !== "weather" && kind !== "event" && kind !== "media" && kind !== "water" && kind !== "tasks" && kind !== "focus" && !APP_PEEK[kind]) || locked()) return false;
    if (kind === "focus" && !pmState()) return false;
    if (kind === "tasks" && !taskRows().length) return false;
    if (kind === "water" && (!waterNow() || appLockedHere("water"))) return false;
    if (APP_PEEK[kind] && !(apps && call(function () { return apps.canPeek(kind); }))) return false;
    if (peekEl && peekKind === kind) { closePeek(true); return true; }
    closePeek();
    closePop();
    if (kind === "weather") {
      var w = call(function () { return host.weather(); });
      if (!w || !Array.isArray(w.days) || !w.days.length) return false;
    }
    if (kind === "media" && !playingOf(call(function () { return host.media(); }))) return false;
    peekKind = kind;
    peekAt = null;
    mediaShown = null;
    peekFrom = from || null;
    peekEl = el("div");
    peekEl.id = "sb-peek";
    peekEl.setAttribute("role", "dialog");
    peekEl.setAttribute("aria-label", kind === "weather" ? (appName("weather") || "Weather") : kind === "media" ? t("sb.k.playing") :
      APP_PEEK[kind] ? t("sb.k." + kind) : kind === "water" ? (appName("water") || "Water") : kind === "tasks" ? t("sb.k.tasks") : kind === "focus" ? t("sb.k.focus") : (appName("calendar") || "Calendar"));
    doc.body.appendChild(peekEl);
    placeUp(peekEl, peekFrom);
    if (peekFrom) peekFrom.setAttribute("aria-expanded", "true");
    doc.addEventListener("keydown", onPeekKey, true);
    doc.addEventListener("mousedown", onPeekDown, true);
    doc.addEventListener("touchstart", onPeekDown, true);
    repaintPeek();
    return true;
  }

  // CARD-MENU (v1.15.0): a card's own menu in the peek panel: hide it for
  // today, move it (zone, earlier, later), take it off, the bar's settings.
  var menuKind = "";
  function cardMenu(kind, from) {
    if (!host || locked() || isLive(kind)) return;
    if (peekEl && peekKind === "menu" && menuKind === kind) { closePeek(true); return; }
    closePeek(); closePop();
    menuKind = kind; peekKind = "menu"; peekFrom = from || null;
    peekEl = el("div"); peekEl.id = "sb-peek"; peekEl.className = "sb-menu";
    peekEl.setAttribute("role", "dialog");
    peekEl.setAttribute("aria-label", t("sb.menu.title").replace("{card}", t("sb.k." + kind)));
    doc.body.appendChild(peekEl);
    placeUp(peekEl, peekFrom);
    doc.addEventListener("keydown", onPeekKey, true);
    doc.addEventListener("mousedown", onPeekDown, true);
    doc.addEventListener("touchstart", onPeekDown, true);
    repaintPeek();
  }
  function fillMenu(p) {
    var k = menuKind, l = list(), cur = stored(), i = l.indexOf(k);
    p.appendChild(el("div", "pk-sec", t("sb.k." + k)));
    function item(text, fn, on) {
      var b = pbtn("pk-row pk-mi" + (on ? " on" : ""), text, function () { closePeek(true); fn(); });
      if (on) b.setAttribute("aria-current", "true");
      p.appendChild(b);
    }
    item(t("sb.menu.hide"), function () {
      var o = cur || { v: 1, list: l };
      o.hide = {}; o.hide[k] = ymdOf(new Date());
      try { localStorage.setItem(KEY, JSON.stringify(norm(o))); } catch (e) {}
      paint(true);
      call(function () { host.fit(); });
      call(function () { host.toast(t("sb.menu.hidden").replace("{card}", t("sb.k." + k))); });
    });
    if (zonesWide && !inDock()) {
      var z = zoneOf(cur, k);
      ZONES.forEach(function (zz) {
        item(t("sb.menu.z" + zz), function () {
          var nz = {}; Object.keys((cur && cur.zones) || {}).forEach(function (x) { nz[x] = cur.zones[x]; });
          if (zz === "r") delete nz[k]; else nz[k] = zz;
          save(l, undefined, undefined, nz);
        }, z === zz);
      });
    }
    if (i > 0) item(t("sb.menu.earlier"), function () { save(step(l, k, -1)); });
    if (i !== -1 && i < l.length - 1) item(t("sb.menu.later"), function () { save(step(l, k, 1)); });
    item(t("sb.menu.remove"), function () { save(toggle(l, k, false)); });
    item(t("sb.menu.settings"), function () { call(function () { root.__orosOpenAt("settings", { section: "appearance", item: "smartbar" }); }); });
    return true;
  }

  // DOCK-CARDS (v1.9.0): launcher.js offers a holder at the end of a
  // bottom Dock when "Cards in the Dock" is on and the window is wide;
  // the row lives there, else in the top bar.
  function dockSlot() { return call(function () { return root.orosLauncher.cardSlot(); }) || null; }
  function inDock() { return !!(box && box.parentNode && box.parentNode.id === "ld-cards"); }
  // A peek opened from a chip in the Dock opens upwards, over the chip.
  function placeUp(panel, from) {
    if (!inDock() || !from || !from.getBoundingClientRect) return;
    var r = from.getBoundingClientRect(), H = root.innerHeight || 0, W = root.innerWidth || 0;
    panel.style.top = "auto";
    panel.style.bottom = Math.max(8, Math.round(H - r.top + 8)) + "px";
    panel.style.right = Math.max(8, Math.round(W - r.right)) + "px";
    panel.style.maxHeight = Math.max(160, Math.round(r.top - 16)) + "px";
  }
  function render() {
    if (!host) return;
    var bar = doc.querySelector("#oros-bar .bar-right");
    if (!bar) return;
    var slot = dockSlot();
    // ISLAND-1: the live pills (and what plays) move into the island.
    var islOn = islandShown(stored(), root.innerWidth, !!slot || barWin());
    var sp = islandSplit(row(), islOn), l = sp.row, isl = sp.isl;
    islandHolder(islOn);
    if (!l.length && !isl.length) {
      closePop();
      if (box) { box.remove(); box = null; chips = {}; more = null; }
      paintHome();
      call(function () { host.fit(); });
      paintIsland();
      return;
    }
    if (!box) {
      box = doc.createElement("div");
      box.id = "sb-row";
      more = makeMore();
    }
    if (slot && box.parentNode !== slot) { closePop(); closePeek(); slot.appendChild(box); }
    else if (!slot && box.parentNode !== bar) { closePop(); closePeek(); bar.insertBefore(box, bar.firstChild); }
    Object.keys(chips).forEach(function (k) { if (l.indexOf(k) === -1 && isl.indexOf(k) === -1) { chips[k].el.remove(); delete chips[k]; } });
    isl.forEach(function (k) {
      if (!chips[k]) chips[k] = makeChip(k);
      islLive.appendChild(chips[k].el);
      chips[k].key = "";
    });
    // SBZ-1: left / centre zones on wide windows, never in the Dock (there
    // the cards keep the order left, centre, right) or on a phone.
    zonesWide = zonesOn(slot);
    var zs = zonesOf(stored(), l, zonesWide);
    if (islOn) { zs.r = zs.c.concat(zs.r); zs.c = []; }   // ISLAND-1: the island holds the centre
    var boxes = { l: zoneBox("l", zs.l.length), c: zoneBox("c", zs.c.length), r: box };
    var dz = slot ? zonesOf(stored(), l, true) : null;
    (dz ? [["r", dz.l.concat(dz.c, dz.r)]] : [["l", zs.l], ["c", zs.c], ["r", zs.r]]).forEach(function (z) {
      z[1].filter(isLive).concat(urgentFirst(z[1].filter(function (k) { return !isLive(k); }))).forEach(function (k) {
        if (!chips[k]) chips[k] = makeChip(k);
        (boxes[z[0]] || box).appendChild(chips[k].el);   // list order inside each zone
        chips[k].key = "";
        if (folded() && !isLive(k)) chips[k].el.setAttribute("data-sb-drop", "1");
      });
    });
    box.appendChild(more.el);                          // always last
    paint(true);
  }
  // ---------- ISLAND-1: one pill at the top centre ----------
  // #sb-island holds the live pills (.sbi-live, the same chips as in the
  // row) and the media part that smartbar-island.js paints. It lives in
  // #oros-bar; on a phone, a narrow window or with the Dock's cards it
  // goes and the bar is as before.
  var islEl = null, islLive = null, islMod = null, islLoad = 0;
  function islandHolder(on) {
    if (!on) {
      if (islEl) { call(function () { if (islMod) islMod.close(); }); islEl.remove(); islEl = null; islLive = null; }
      return;
    }
    if (!islEl) {
      islEl = doc.createElement("div");
      islEl.id = "sb-island";
      islLive = doc.createElement("div");
      islLive.className = "sbi-live";
      islEl.appendChild(islLive);
      var barEl = doc.getElementById("oros-bar");
      if (barEl) barEl.appendChild(islEl);
    }
    if (!islMod) loadIsland();
    else call(function () { islMod.mount(islEl); });
  }
  function loadIsland() {
    if (islLoad || islMod) return;
    islLoad = 1;
    script("smartbar-island.js", function () {
      islMod = call(function () {
        return root.orosSmartBarIsland.make({ t: t, call: call, host: hostFn, strict: strict, appName: appName, el: el,
          icons: { prev: IC_PREV, next: IC_NEXT, play: IC_PLAY, pause: IC_PAUSE } });
      }) || null;
      if (!islMod) { islLoad = 0; return; }
      if (islEl) call(function () { islMod.mount(islEl); });
      paintIsland();
    }, function () { islLoad = 0; });
  }
  // The island shows while a live pill or the media part has something.
  function paintIsland() {
    if (!islEl) return;
    var lk = locked();
    var media = !lk && islMod ? !!call(function () { return islMod.paint(Date.now()); }) : false;
    if (lk && islMod) call(function () { islMod.close(); });
    var liveShown = !lk && Array.prototype.some.call(islLive.children, function (c) { return !c.hidden; });
    islLive.hidden = !liveShown;
    var show = media || liveShown;
    if (islEl.hidden === show) { islEl.hidden = !show; call(function () { host.fit(); }); }   // CENTRE-FIT: the sides make room
  }
  // SBZ-1 zones: on when the bar is not in the Dock, not folded, wide.
  var zonesWide = false;
  function zonesOn(slot) { return !slot && !folded() && (root.innerWidth || 0) >= ZONE_W; }
  function zoneBox(z, n) {
    var id = "sb-zone-" + z, b = doc.getElementById(id);
    if (!n) { if (b) b.hidden = true; return b; }
    if (!b) {
      b = doc.createElement("div");
      b.id = id;
      var barEl = doc.getElementById("oros-bar");
      if (z === "l") { var left = barEl && barEl.querySelector(".bar-left"); if (left) left.appendChild(b); }
      else if (barEl) barEl.appendChild(b);
    }
    b.hidden = false;
    return b;
  }

  // One chip: { v (value), l (label beside it on wide screens),
  // tip (plain text title), cls, go } or null (hidden).
  var STATE = {
    event: function (now) {
      var g = todayCache && todayCache.groups;
      if (!g) return null;
      var hidden = {};
      (todayCache.apps || []).forEach(function (a) { if (a.sensitive) hidden[a.id] = true; });
      var d = new Date(now), nowMin = d.getHours() * 60 + d.getMinutes();
      var ev = nextEvent(g.today, nowMin, hidden);
      if (!ev) return null;
      var r = ev.row, title = strict() ? t("sb.event.hidden") : r.title;
      var narrow = (root.innerWidth || 0) <= 480;          // a phone: "20′" instead of "in 20 min"
      var v = ev.now ? t("sb.event.now") : (ev.left <= SOON_MIN ? t(narrow ? "sb.event.short" : "sb.event.in").replace("{n}", Math.max(1, ev.left)) : r.time);
      var app = appName(r.app);
      return {
        v: v, l: title, cls: ev.now ? "sb-now" : (ev.left <= SOON_MIN ? "sb-soon" : ""), u: ev.now ? 1 : 0,
        tip: t("sb.event.tip").replace("{t}", title).replace("{h}", r.time + (r.end ? "–" + r.end : "")).replace("{app}", app),
        go: function () { peek("event", chips.event && chips.event.btn); }   // PEEK-1
      };
    },
    focus: function (now) {
      var raw = null, day = null;
      try { raw = localStorage.getItem("oros-time-pmrun"); day = focusDay(localStorage.getItem("oros-time-data"), raw, ymdOf(new Date(now))); } catch (e) {}
      var f = raw ? focusOf(raw, now) : null, go = function () { if (!peek("focus", chips.focus && chips.focus.btn)) host.open("time"); };
      var gl = day ? " · " + t("sb.focus.goal").replace("{n}", day.n).replace("{g}", day.goal) : "";
      // FOCUS-SB: a paused leg stays on the bar, so it can be resumed here.
      var pm = !f && raw ? pmState() : null;
      if (pm && pm.mode === "pause") {
        var pl = clock(pm.left);
        return { v: pl, l: t("wg.pomo.paused"), cls: "", tip: t("sb.focus.tip").replace("{p}", t("wg.pomo.paused")).replace("{r}", pl).replace("{app}", appName("time")) + gl, go: go };
      }
      // FOCUS-GOAL: no leg running, a goal set → today's count of the goal
      if (!f && day) return { v: day.n + "/" + day.goal, l: t("sb.focus.today"), cls: day.n >= day.goal ? "" : "sb-soon",
                              tip: t("sb.focus.goal").replace("{n}", day.n).replace("{g}", day.goal) + " · " + appName("time"), go: go };
      if (!f) return null;
      var ph = t(f.phase === "break" ? "sb.focus.break" : "sb.focus.work"), left = clock(f.left);
      return { v: left, l: ph, cls: f.phase === "work" ? "sb-soon" : "",
               tip: t("sb.focus.tip").replace("{p}", ph).replace("{r}", left).replace("{app}", appName("time")) + gl, go: go };
    },
    // NOWPLAY-1: only while something plays; the title hides under
    // Sensitive work (the app's name stays).
    playing: function () {
      var p = playingOf(call(function () { return host.media(); }));
      if (!p) return null;
      var app = p.m.name || "", what = strict() ? app : p.what;
      return { v: what, l: strict() ? "" : app, cls: "sb-txt",
               tip: t("sb.play.tip").replace("{t}", what).replace("{app}", app),
               go: function () { peek("media", chips.playing && chips.playing.btn); } };
    },
    // BAT-1: the battery the browser reports, read once and then followed
    // through its own events (no polling).
    battery: function () {
      watchBattery();
      var c = batteryCard(bat);
      if (!c) return null;
      var state = t(c.charging ? "sb.bat.charging" : (c.low ? "sb.bat.low" : "sb.bat.label"));
      return { v: c.pct + "%", l: c.charging || c.low ? state : "", cls: c.low ? "sb-soon" : (c.charging ? "sb-now" : ""), u: c.low ? 1 : 0,
               tip: t("sb.bat.tip").replace("{n}", c.pct).replace("{s}", state),
               go: function () { call(function () { root.orosQS.open(); }); } };
    },
    tasks: function () {
      var g = todayCache && todayCache.groups;
      var n = taskCount(g);
      if (!n) return null;
      return { v: String(n), l: t(n === 1 ? "sb.tasks.one" : "sb.tasks.n"),
               tip: t("sb.tasks.tip").replace("{n}", n).replace("{app}", appName("today")), go: function () { if (!peek("tasks", chips.tasks && chips.tasks.btn)) host.open("today"); } };
    },
    // CONT-1 W2: the newest item of another device (shell orosContinueUi:
    // never the sensitive apps, nothing under Sensitive work), 2 h.
    continue: function (now) {
      var U = root.orosContinueUi;
      if (!U || strict()) return null;
      var it = (call(function () { return U.items(1); }) || [])[0];
      if (!it || now - it.at > CONT_MS) return null;
      return { v: it.title, l: "", cls: "sb-txt", tip: it.tip,
               go: function () { U.open(it.dev, it.app); } };
    },
    water: function (now) {
      var C = root.orosWaterCore;
      if (!C) return null;
      var data = null;
      try { data = C.parse(localStorage.getItem(C.STORAGE_KEY)); } catch (e) {}
      if (!data || !C.hasAny(data)) return null;
      var day = ymdOf(new Date(now));                 // water/core.js dayKey: the same YYYY-MM-DD
      var tot = C.dayTotal(data, day), goal = C.goalFor(data, day), L = lang();
      var a = C.amount(tot, data.prefs, L), gl = C.fmtAmount(goal, data.prefs, L);
      return { v: a + " / " + gl, l: "", cls: goal && tot >= goal ? "sb-soon" : "",
               tip: t("sb.water.tip").replace("{a}", C.fmtAmount(tot, data.prefs, L)).replace("{g}", gl).replace("{app}", appName("water")),
               go: function () { if (!peek("water", chips.water && chips.water.btn)) host.open("water"); } };
    },
    sales: function (now) {
      if (strict()) return null;
      var P = root.OrosStockPosCore;
      if (!P) { loadPos(); return null; }
      var data = readJSON("oros-stock-data");
      if (!data || !Array.isArray(data.sales)) return null;
      var rep = call(function () { return P.zReport(data, ymdOf(new Date(now))); });
      if (!rep || !rep.n) return null;
      var cur = data.settings && typeof data.settings.cur === "string" && /^[A-Z]{3}$/.test(data.settings.cur) ? data.settings.cur : "EUR";
      var a = money(rep.g, cur, loc());
      return { v: a, l: t("sb.sales.label"), tip: t("sb.sales.tip").replace("{a}", a).replace("{n}", rep.n).replace("{app}", appName("stock")),
               go: function () { host.open("stock"); } };
    }
  };

  // SB-LIVE pills: smartbar-live.js
  LIVE.forEach(function (k) {
    STATE[k] = function (now) {
      if (!live) {
        var tr = null, sr = null;
        try { tr = localStorage.getItem("oros-time-timers"); sr = localStorage.getItem("oros-time-sw"); } catch (e) {}
        if (liveWanted(tr, sr, recLive)) loadLive();
        return null;
      }
      return live.state(k, now);
    };
  });
  function loadLive() {
    if (liveLoad || live) return;
    liveLoad = 1;
    script("smartbar-live.js", function () {
      live = call(function () {
        return root.orosSmartBarLive.make({ t: t, call: call, appName: appName, clock: clock, readJSON: readJSON, host: hostFn,
          rec: function (v) { if (v !== undefined) recLive = v; return recLive; }, repaint: repaint });
      }) || null;
      if (!live) { liveLoad = 0; return; }
      LIVE.forEach(function (k) { if (chips[k]) { chips[k].el.remove(); delete chips[k]; } });
      render();
    }, function () { liveLoad = 0; });
  }
  Object.keys(APPS).forEach(function (k) {
    STATE[k] = function (now) {
      if (!apps) { loadApps(); return null; }
      return apps.state(k, now);
    };
  });
  // The other apps' cards: their own file, loaded once from the precache.
  // One of the bar's own files, once, from the precache.
  function script(src, ok, fail) {
    var s = doc.createElement("script");
    s.src = src + "?v=" + (call(function () { return host.version(); }) || "");
    s.onload = ok; s.onerror = fail;
    doc.head.appendChild(s);
  }
  function hostFn() { return host; }
  // The desktop bar window (orOS USB) is only as tall as the bar: no island there.
  function barWin() { return !!call(function () { return host.barwin(); }); }
  function repaint(kinds) { kinds.forEach(function (k) { if (chips[k]) chips[k].key = ""; }); paint(true); }
  function loadApps() {
    if (appsLoad || apps) return;
    appsLoad = 1;
    script("smartbar-apps.js", function () {
      apps = call(function () {
        return root.orosSmartBarApps.make({
          t: t, call: call, strict: strict, appName: appName, clock: clock, ymdOf: ymdOf, ttl: TODAY_MS, money: money, script: script,
          host: hostFn, kinds: function () { return Object.keys(chips); }, repaint: repaint,
          peek: function (k) { return peek(k, chips[k] && chips[k].btn); }
        });
      }) || null;
      if (!apps) { appsLoad = 0; return; }
      Object.keys(chips).forEach(function (k) { if (APPS[k] && !chips[k].icon) setIcon(chips[k], k); });
      paint(true);
    }, function () { appsLoad = 0; });
  }
  function icon(kind) { return IC[kind] || (apps && apps.icon(kind)) || (live && live.icon(kind)) || ""; }
  function setIcon(c, kind) {
    var svg = icon(kind);
    if (!svg) return;
    var old = c.btn.querySelector("svg");
    if (old) old.remove();
    c.btn.insertAdjacentHTML("afterbegin", svg);   // fixed markup, never data
    c.icon = 1;
  }

  function halt(kind) {
    var c = chips[kind];
    if (c && typeof c.halt === "function") call(c.halt);
    if (chips[kind]) chips[kind].key = "";
    paint(true);
  }

  // Stock's till rules come from its own file, loaded once from the
  // precache the first time the Till chip is on (like the QR encoder).
  function loadPos() {
    if (posLoad || root.OrosStockPosCore) return;
    posLoad = 1;
    script("stock/pos-core.js", function () { repaint(["sales"]); }, function () { posLoad = 0; });
  }

  function wantsToday() { return !!(chips.event || chips.tasks); }
  function refreshToday(force) {
    var now = Date.now();
    if (todayBusy || !wantsToday() || !(root.orosToday && root.orosToday.build)) return;
    if (!force && todayCache && now - todayAt < TODAY_MS) return;
    todayBusy = true;
    root.orosToday.build().then(function (res) {
      todayBusy = false; todayAt = Date.now(); todayCache = res; paint(true);
    }, function () { todayBusy = false; todayAt = Date.now(); });
  }

  function go(kind) {
    var c = chips[kind];
    if (c && typeof c.go === "function") call(c.go);
  }

  // Paint every chip whose text changed. A chip the fit hid
  // (data-sb-drop) stays hidden until the shell fits the bar again; the
  // bar's ResizeObserver runs that fit whenever a chip changes width.
  function locked() { return !!call(function () { return root.orosLock.isLocked(); }); }
  function appLockedHere(id) { return !!call(function () { var L = root.orosLock; return L && L.apps && L.apps.state(id); }); }
  function paint(force) {
    paintIsland();
    if (!host || !box) return;
    // Behind the screen lock the chips go (the desktop bar window has no
    // lock screen over it).
    var lk = locked();
    if (box.hidden !== lk) { box.hidden = lk; force = true; call(function () { host.fit(); }); }
    if (lk) { closePop(); closePeek(); paintHome(); return; }
    refreshToday(false);
    var now = Date.now(), changed = false, st = stored(), td = ymdOf(new Date(now)), reorder = false;
    if (force || now - focusAt > 5000) { focusAt = now; focusHid = call(function () { return root.orosFocus.cardsHidden(now); }) || []; }
    var fh = focusHid;                                                   // FOCUS-CARDS: read at most every 5 s
    Object.keys(chips).forEach(function (k) {
      var c = chips[k], s = hiddenToday(st, k, td) || fh.indexOf(k) !== -1 ? null : call(function () { return STATE[k](now); }) || null;
      var key = s ? [s.v, s.l, s.cls, s.tip].join("\u0001") : "";
      var u = !!(s && s.u && !isLive(k));                    // URGENT-1: urgent cards go first, pulse once
      if (s && s.n) note(k, s.n);
      if (u !== !!urgent[k]) { if (u) { urgent[k] = 1; pulse(c); } else delete urgent[k]; reorder = true; }
      c.go = s ? s.go : null;
      if (c.sb) live.paintStop(c, s);
      if (!force && key === c.key) return;
      if (s && c.sb && c.key === "" && c.el.hasAttribute("data-sb-drop")) changed = true;   // a new live pill: refit
      c.key = key;
      if (!s) { if (!c.el.hidden) { c.el.hidden = true; changed = true; } return; }
      if (c.v.textContent !== s.v) c.v.textContent = s.v;      // textContent: never HTML
      if (c.l.textContent !== (s.l || "")) c.l.textContent = s.l || "";
      c.l.hidden = !s.l;
      c.btn.className = "sb-chip" + (s.cls ? " " + s.cls : "");
      if (c.btn.title !== s.tip) { c.btn.title = s.tip; c.btn.setAttribute("aria-label", s.tip); }
      if (c.el.hidden && !c.el.hasAttribute("data-sb-drop")) { c.el.hidden = false; changed = true; }
    });
    paintMore();
    // A card's own peek goes with its card (Sensitive work, an app lock);
    // the alarm panel stays after its last alarm was skipped, for Undo.
    if (peekEl && APP_PEEK[peekKind] && peekKind !== "alarm" && chips[peekKind] && chips[peekKind].key === "") closePeek();
    if (peekEl && peekKind === "focus") {        // FOCUS-SB: the open panel's time ticks too
      var pmt = peekEl.querySelector(".pk-mt"), pms = pmt && pmState();
      if (pms && pmt.textContent !== clock(pms.left)) pmt.textContent = clock(pms.left);
    }   // the alarm panel keeps its Undo
    if (changed) call(function () { host.fit(); });
    if (reorder) setTimeout(function () { if (host && box) { render(); call(function () { host.fit(); }); } }, 0);
    paintIsland();
  }
  // URGENT-1 (v1.15.0): { kind: 1 } for cards that need you now (an event
  // running, approvals waiting, a limit used up, a low battery). They sit
  // first in their zone and pulse once when they turn urgent.
  var urgent = {};
  var focusAt = 0, focusHid = [];
  // LIMIT-NOTE (v1.15.0): a card that passes a limit leaves one notice in
  // the notification centre ({ key, title, body?, link? }; the key holds
  // the month or the day, so it says it once). Nothing under Sensitive work.
  var noted = {};
  function note(kind, n) {
    if (!n || typeof n.key !== "string" || noted[n.key] || strict()) return;
    var N = root.orosNotifs;
    if (!N || typeof N.emit !== "function" || typeof N.getState !== "function" || !N.getState().ready) return;
    noted[n.key] = 1;
    call(function () { N.emit({ ns: "system", key: "sb:" + n.key, type: "reminder", title: n.title, body: n.body || "", deepLink: n.link || null }); });
  }
  function urgentFirst(ks) { return ks.filter(function (k) { return urgent[k]; }).concat(ks.filter(function (k) { return !urgent[k]; })); }
  function pulse(c) {
    var b = c.btn;
    b.classList.remove("sb-pulse");
    void b.offsetWidth;
    b.classList.add("sb-pulse");
    setTimeout(function () { b.classList.remove("sb-pulse"); }, 1600);
  }

  function attach(h) {
    if (host || !h) return;
    host = h;
    injectCss();
    applyLook();
    render();
    if (root.orosToday && root.orosToday.onChange) root.orosToday.onChange(function () { todayAt = 0; if (apps) apps.stale(); refreshToday(true); paint(false); });
    doc.addEventListener("oros-dock-cards", function () { render(); call(function () { host.fit(); }); });
    doc.addEventListener("oros-home-cards", function () { if (homeEl) homeEl.removeAttribute("data-sig"); paintHome(); });
    // SBZ-1: crossing the zone width moves the chips between the zones.
    var rz = 0;
    root.addEventListener("resize", function () {
      clearTimeout(rz);
      rz = setTimeout(function () {
        var isl = islandShown(stored(), root.innerWidth, !!dockSlot() || barWin());
        if (zonesOn(dockSlot()) !== zonesWide || isl !== !!islEl) { render(); call(function () { host.fit(); }); }
      }, 150);
    });
  }

  root.orosSmartBar = {
    VER: VER,
    model: model,
    attach: attach,
    tick: function () { paint(false); },
    // LOOK-1: the stored chips and look changed elsewhere (a pull from
    // another computer): show them as a save here would.
    reload: function () {
      if (!host) return;
      applyLook();
      render();
      call(function () { host.fit(); });
    },
    // Settings › Appearance › Top bar
    snapshot: function () {
      if (!host) return null;
      var l = list();
      var names = KINDS.map(function (k) { return { id: k, name: t("sb.k." + k), on: l.indexOf(k) !== -1, money: !!MONEY[k] }; });
      names.sort(function (a, b) {
        var ia = l.indexOf(a.id), ib = l.indexOf(b.id);
        if (ia === -1 && ib === -1) return KINDS.indexOf(a.id) - KINDS.indexOf(b.id);
        if (ia === -1) return 1;
        if (ib === -1) return -1;
        return ia - ib;
      });
      var st = stored(), zones = {};
      l.forEach(function (k) { zones[k] = zoneOf(st, k); });
      return { list: names, look: lookOf(st), looks: LOOKS.slice(), live: liveOf(st), zones: zones, zoneW: ZONE_W,
               island: islandOf(st), islandW: ISLAND_W };
    },
    // CARD-SETS (smart cards 31): an Automations step shows exactly these
    // cards (known kinds, in this order) on this device. → false when
    // none of them is a card.
    showOnly: function (kinds) {
      if (!host) return false;
      var l = [];
      (Array.isArray(kinds) ? kinds : []).forEach(function (k) { if (KINDS.indexOf(k) !== -1 && l.indexOf(k) === -1) l.push(k); });
      if (!l.length) return false;
      save(l);
      return true;
    },
    setLive: function (on) {
      if (!host) return;
      save(list(), undefined, !!on);
    },
    // QS-REC-1: the running recording's handle for Quick settings, or null
    recNow: function () { return recLive; },
    // ISLAND-1: the island on / off (this device)
    setIsland: function (on) {
      if (!host) return;
      save(list(), undefined, undefined, undefined, !!on);
      call(function () { host.fit(); });
    },
    // Screen Capture's recording { state() → { ms, paused }, stop() } | null, in memory
    live: function (kind, h) {
      if (kind !== "rec") return;
      recLive = h && typeof h.state === "function" && typeof h.stop === "function" ? h : null;
      if (chips.rec) chips.rec.key = "";
      paint(true);
    },
    // SB3: "" (classic), glass, midnight, solid; device-local like the chips
    setLook: function (look) {
      if (!host || LOOKS.indexOf(look) === -1) return;
      save(list(), look);
    },
    // SBZ-1: where a card sits in the top bar: "l" | "c" | "r"
    setZone: function (kind, zone) {
      if (!host || KINDS.indexOf(kind) === -1 || ZONES.indexOf(zone) === -1) return;
      var st = stored(), z = {};
      if (st && st.zones) Object.keys(st.zones).forEach(function (k) { z[k] = st.zones[k]; });
      if (zone === "r") delete z[kind]; else z[kind] = zone;
      save(list(), undefined, undefined, z);
    },
    wants: function (kind) { return !!host && list().indexOf(kind) !== -1; },
    // GALLERY-1: what a card would show now, for widgets.js's gallery:
    // its fixed icon and the same text as the chip (null when locked).
    // A card with nothing to say gives v "" and the gallery says so.
    // CARDS-READ (30): the cards shown now, in the bar's order (a card
    // folded behind "+N" counts, live pills and cards hidden for today or
    // by a focus mode do not), only those of the apps in allowed; null
    // without a bar or behind the screen lock. The same text as the chip,
    // so Sensitive work and app locks hide the same things.
    cards: function (allowed) {
      if (!host || !box || locked()) return null;
      var shown = [], seen = {};
      Array.prototype.forEach.call(box.querySelectorAll(".sb-chip[data-sb]"), function (n) {
        var k = n.getAttribute("data-sb"), c = chips[k];
        if (!c || c.key === "" || isLive(k) || seen[k]) return;
        seen[k] = 1;
        shown.push({ kind: k, v: c.v.textContent, l: c.l.hidden ? "" : c.l.textContent, tip: c.btn.title, urgent: !!urgent[k] });
      });
      return cardsFor(shown, allowed);
    },
    preview: function (kind) {
      if (!host || KINDS.indexOf(kind) === -1 || locked()) return null;
      var s = call(function () { return STATE[kind] ? STATE[kind](Date.now()) : null; }) || null;
      return { icon: icon(kind), v: s ? String(s.v || "") : "", l: s ? String(s.l || "") : "" };
    },
    // PEEK-1: open the "weather" or "event" peek panel under `from`
    peek: function (kind, from) { return peek(kind, from); },
    set: function (kind, on) {
      if (!host || KINDS.indexOf(kind) === -1) return;
      save(toggle(list(), kind, !!on));
    },
    move: function (kind, dir) {
      if (!host || KINDS.indexOf(kind) === -1) return;
      save(step(list(), kind, dir));
    },
    // CENTRE-FIT: the width the fit keeps free at the bar's centre (the
    // shown island at its smallest, the centre zone as it stands), and
    // afterwards the room the island may take there.
    centreNeed: function () {
      var need = 0;
      if (islEl && !islEl.hidden) need = Math.max(need, ISLAND_MIN);
      var zc = doc.getElementById("sb-zone-c");
      if (zc && !zc.hidden && zc.offsetParent !== null) need = Math.max(need, Math.ceil(zc.getBoundingClientRect().width));
      return need;
    },
    centreRoom: function (px) {
      if (!islEl) return;
      var v = Math.max(ISLAND_MIN, Math.floor(+px || 0)) + "px";
      if (islEl.style.getPropertyValue("--sbi-room") !== v) islEl.style.setProperty("--sbi-room", v);
    },
    // fitBar(): show every chip again before measuring …
    // On a phone every chip folds into the button at once.
    fitReset: function () {
      var f = folded(), keep = "";
      // on a phone the first live pill stays in the bar
      if (f) LIVE.some(function (k) { if (chips[k] && chips[k].key !== "") { keep = k; return true; } return false; });
      Object.keys(chips).forEach(function (k) {
        var c = chips[k];
        if (f && k !== keep) { c.el.setAttribute("data-sb-drop", "1"); c.el.hidden = true; return; }
        c.el.removeAttribute("data-sb-drop");
        c.el.hidden = c.key === "";
      });
      paintMore();
    },
    // … then fold the last shown chip, one at a time, while the bar does
    // not fit. keep = how many shown chips it leaves (the shell keeps the
    // first one until its last fit level). false = nothing left to hide.
    fitDrop: function (keep) {
      if (!box || inDock()) return false;           // DOCK-CARDS: the Dock is not the bar's to fit
      var shown = Array.prototype.filter.call(box.children, function (el) { return !el.hidden && !(more && el === more.el); });
      if (shown.length <= Math.max(0, keep || 0)) return false;
      var last = shown[shown.length - 1];
      last.hidden = true;
      last.setAttribute("data-sb-drop", "1");
      paintMore();
      return true;
    },
    refresh: function () {
      if (!host) return;
      todayAt = 0;
      if (apps) apps.stale();
      closePop();
      closePeek();
      Object.keys(chips).forEach(function (k) { chips[k].key = ""; });
      render();
    }
  };
  // A chosen look shows from the first paint, before the shell attaches.
  if (lookOf(stored())) { injectCss(); applyLook(); }
})(typeof window !== "undefined" ? window : globalThis);
