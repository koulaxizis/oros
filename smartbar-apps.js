// ============================================================
// orOS — smartbar-apps.js (smart top bar SB5, v1.1.0)
// ------------------------------------------------------------
// The smart top bar's cards of other apps, loaded by smartbar.js the
// first time one of them is ticked (so start-up stays as it was).
// Every card reads the app's own Today provider through
// orosToday.agenda(app, days): the same clean rows as the Today
// summary, whatever Today's own on/off says, since the person ticked
// the card. Read-only. Pure part unit-tested (tests/smartbar.test.js).
//   Habits, Plants, Chores, Kanban   how many are due today or late
//   Timesheet timer                  live time while it runs
//   Overdue invoices                 a count only (hidden under
//                                    Sensitive work, like meals, the
//                                    book and trip names)
//   Next trip                        Today / Tomorrow / in N days
//   Today's meals, the book you are reading   today's line
// Cards of the device itself (OWN, not from an agenda):
//   Screen time (STC-1)   today's total; tap: the apps, longest first
//                         (names hidden under Sensitive work, locked
//                         apps never listed); off = no card
//   Storage (STORE-1)     free space: the disk orOS's data is on where
//                         the orOS USB / Portable host reports it
//                         (<html data-oros-sys-disk="free total">),
//                         else the browser's own estimate for orOS;
//                         the warning colour under 10 %
//   Exchange rate (RATES-1)  the Unit Converter's currency pair from the
//                         ECB rates the Calculator / Unit Converter
//                         already keeps (oros-units-rates): nothing new
//                         is fetched; a tap opens the converter on it
//   Mail (MAILCARD-1)     unread in the Inboxes (the count Mail keeps on
//                         this device); tap: a peek with the unread
//                         messages first and Starred one tap away, a
//                         row opens the message in Mail. Read only, from
//                         Mail's own cache (IndexedDB "oros-mail",
//                         opened without a version and closed at once,
//                         never the "keys" / "creds" stores). Nothing
//                         under Sensitive work or while Mail is locked.
// ============================================================
(function (root) {
  "use strict";

  // SB5: cards read from another app's own Today provider
  // (orosToday.agenda(app, days): the same clean rows as the summary,
  // whatever Today's own on/off says, since the person ticked the card).
  var AGENDA = { habits: ["habits", 1], plants: ["plants", 1], chores: ["chores", 1], timer: ["timesheet", 1],
                 invoices: ["invoices", 7], trip: ["travel", 31], kanban: ["kanban", 1], meal: ["meals", 1],
                 reading: ["library", 1],
                 // CARDS-2 (v1.16.0): other apps' Today rows, the next thing first
                 bday: ["contacts", 7], crm: ["crm", 1], shop: ["shop", 1], forms: ["forms", 1], pets: ["petcare", 1],
                 garage: ["garage", 30], letters: ["newsletter", 7], publish: ["publish", 7],
                 baby: ["baby", 1], health: ["health", 1], cycle: ["cycle", 1],
                 // PAY-1 (smart cards 32): Billing's received invoices to pay, 7 days
                 pay: ["invoices", 7] };
  // CARDS-2: personal apps: the bar says only how many and opens the app,
  // never a row's words; hidden under Sensitive work (off until ticked).
  var PERSONAL = { baby: 1, health: 1, cycle: 1 };
  var NEXT = { bday: 1, crm: 1, shop: 1, forms: 1, pets: 1, garage: 1, letters: 1, publish: 1, baby: 1, health: 1, cycle: 1 };
  function dayGap(a, b) {               // whole days from YYYY-MM-DD a to b
    var pa = a.split("-"), pb = b.split("-");
    return Math.round((Date.UTC(+pb[0], +pb[1] - 1, +pb[2]) - Date.UTC(+pa[0], +pa[1] - 1, +pa[2])) / 86400000);
  }
  var YMD = /^\d{4}-\d{2}-\d{2}$/;
  // SB5: one app's agenda rows (today/agg.js cleanRow) → what its card says.
  //   habits / plants / chores / kanban: { n, first } of the tasks due
  //     today or late (kanban: also cards that start today);
  //   invoices: { n, first } of the late tasks (unpaid invoices and bills
  //     past their day; recurring reminders without a day are left out);
  //   trip: { days, row } of the next trip day (a departure, or a trip
  //     running today), up to the horizon;
  //   meal / reading / timer: { row } of the first info line of today
  //     (timer: the "run" line only, a timer that runs now).
  //   → null when there is nothing to say.
  // PEEK-AG (wave 2): the rows a count card or a next card stands for,
  // in its order (the panel lists them); [] when it says nothing.
  var COUNT = { habits: 1, plants: 1, chores: 1, kanban: 1, invoices: 1 };
  function agendaRows(kind, rows, today) {
    if (!Array.isArray(rows) || !YMD.test(today || "")) return [];
    var ok = rows.filter(function (r) { return r && typeof r === "object" && typeof r.title === "string" && r.title; });
    function due(r) { return YMD.test(r.due || "") ? r.due : today; }
    if (COUNT[kind]) {
      var late = kind === "invoices";
      return ok.filter(function (r) {
        if (r.kind === "info") return false;
        if (late) return r.kind === "task" && YMD.test(r.due || "") && r.due < today;
        if (r.kind === "task") return due(r) <= today;
        return kind === "kanban" && r.kind === "event" && due(r) === today;
      });
    }
    // CARDS-2: tasks due today or late (oldest first), then events from
    // today on (soonest first), then today's info lines.
    if (NEXT[kind]) {
      var tasks = ok.filter(function (r) { return r.kind === "task" && due(r) <= today; })
        .sort(function (a, b) { return due(a) < due(b) ? -1 : due(a) > due(b) ? 1 : String(a.time || "") < String(b.time || "") ? -1 : 0; });
      var evs = ok.filter(function (r) { return r.kind === "event" && YMD.test(r.due || "") && r.due >= today; })
        .sort(function (a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : String(a.time || "") < String(b.time || "") ? -1 : 0; });
      var infos = ok.filter(function (r) { return r.kind === "info" && due(r) === today; });
      return tasks.concat(evs, infos);
    }
    return [];
  }
  function agendaCard(kind, rows, today) {
    if (!Array.isArray(rows) || !YMD.test(today || "")) return null;
    var ok = rows.filter(function (r) { return r && typeof r === "object" && typeof r.title === "string" && r.title; });
    function due(r) { return YMD.test(r.due || "") ? r.due : today; }
    if (COUNT[kind]) {
      var hit = agendaRows(kind, rows, today);
      return hit.length ? { n: hit.length, first: hit[0] } : null;
    }
    if (kind === "trip") {
      var best = null;
      ok.forEach(function (r) {
        if (r.kind !== "event" || !r.target || r.target.tab !== "" || !YMD.test(r.due || "") || r.due < today) return;
        if (!best || r.due < best.due) best = r;
      });
      return best ? { days: dayGap(today, best.due), row: best } : null;
    }
    //   → { n, first, days } (days from today to first's day, 0 = today)
    if (NEXT[kind]) {
      var all = agendaRows(kind, rows, today);
      if (!all.length) return null;
      return { n: all.length, first: all[0], days: all[0].kind === "event" ? Math.max(0, dayGap(today, all[0].due)) : 0 };
    }
    if (kind === "meal" || kind === "reading" || kind === "timer") {
      var line = ok.filter(function (r) { return r.kind === "info" && due(r) === today && (kind !== "timer" || r.id === "run"); })[0];
      return line ? { row: line } : null;
    }
    return null;
  }

  // RECENT-1 (21): Files' own device-local journal ("oros-files-recents"),
  // as the overview reads it (shell ovRecentsFrom): only paths under
  // /internal, never "..", never Trash. → [{ path, name, at }], newest first.
  function recentFiles(raw, max) {
    var list;
    try { list = JSON.parse(raw); } catch (e) { return []; }
    if (!Array.isArray(list)) return [];
    var out = [], seen = {};
    for (var i = 0; i < list.length && out.length < (max || 5); i++) {
      var e = list[i];
      if (!e || typeof e.p !== "string" || e.p.length > 1024) continue;
      var p = e.p.replace(/\/+$/, "");
      if (p.indexOf("/internal/") !== 0 || /(^|\/)\.\.?(\/|$)/.test(p) || p.indexOf("/internal/.trash") === 0 || seen[p]) continue;
      seen[p] = 1;
      out.push({ path: p, name: p.slice(p.lastIndexOf("/") + 1), at: typeof e.at === "number" && isFinite(e.at) ? e.at : 0 });
    }
    return out;
  }
  // BABY-SB (18): each child of Baby (own data, core = orosBabyCore):
  // how long since the last feed (or a feed running), asleep for how long
  // or awake since when. Times only. → [{ kid, name, feedAgo, feeding,
  // asleep, sleepFor, awakeFor }] (ms, null when unknown), at most 3.
  function babyNow(data, core, now) {
    if (!data || !core || typeof core.liveKids !== "function") return [];
    var out = [];
    try {
      core.liveKids(data).slice(0, 3).forEach(function (k) {
        var run = core.running(data, k.id), feeding = run.some(function (e) { return e.t === "feed"; });
        var sl = run.filter(function (e) { return e.t === "sleep"; })[0];
        var f = core.lastOf(data, k.id, ["feed", "bottle", "solid"], now), wk = core.lastWake(data, k.id, now);
        out.push({ kid: k.id, name: k.n, feeding: feeding, feedAgo: f ? Math.max(0, now - f.ts) : null,
                   asleep: !!sl, sleepFor: sl ? Math.max(0, now - sl.ts) : null, awakeFor: !sl && wk !== null ? Math.max(0, now - wk) : null });
      });
    } catch (e) { return []; }
    return out;
  }
  // ROOM-SB (28): the apps that take most of orOS's shared app space
  // (localStorage, R30), from Device Info's own keyOwner/sizeByOwner
  // (core = window.DeviceCore); "_other" (not orOS) left out. Lengths
  // only, never a value. → [{ owner, bytes, pct }] (pct of the limit)
  function roomRows(entries, core, ids, slices, limitChars, max) {
    if (!core || typeof core.sizeByOwner !== "function" || !Array.isArray(entries) || !(limitChars > 0)) return [];
    var rows = [];
    try { rows = core.sizeByOwner(entries, ids || [], slices || {}); } catch (e) { rows = []; }
    return rows.filter(function (r) { return r && r.owner !== "_other" && r.bytes >= 20480; }).slice(0, max || 5)   // under 20 KB says nothing
      .map(function (r) { return { owner: r.owner, bytes: r.bytes, pct: Math.round(r.bytes / 2 / limitChars * 1000) / 10 }; });
  }
  // WISH-1 (11): a birthday or an anniversary of today in Contacts →
  // who to wish and how: { name, type, phone, email } | null. The row id
  // is contacts/today.js "<contact>:<event index>:<day>". Mobile first.
  function wishOf(data, row, today) {
    if (!data || !Array.isArray(data.contacts) || !row || row.due !== today || !row.target || typeof row.target.contact !== "string") return null;
    var m = /^(.+):(\d+):(\d{4}-\d{2}-\d{2})$/.exec(String(row.id || ""));
    if (!m || m[1] !== row.target.contact) return null;
    var gone = (Array.isArray(data.deleted) ? data.deleted : []).some(function (x) { return x && x.id === m[1]; });
    var c = null;
    if (!gone) data.contacts.forEach(function (x) { if (x && x.id === m[1]) c = x; });
    var ev = c && Array.isArray(c.events) ? c.events[+m[2]] : null;
    if (!ev || (ev.type !== "birthday" && ev.type !== "anniversary")) return null;
    var str = function (v, n) { return typeof v === "string" ? v.trim().slice(0, n) : ""; };
    var phones = (Array.isArray(c.phones) ? c.phones : []).filter(function (p) { return p && /\d{3}/.test(str(p.v, 40)); });
    var mob = phones.filter(function (p) { return p.type === "mobile"; })[0] || phones[0];
    var em = (Array.isArray(c.emails) ? c.emails : []).filter(function (e) { return e && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(str(e.v, 120)); })[0];
    var name = str(c.given, 60) || str(c.nickname, 60) || str(c.name, 60) || str(c.org, 60);
    if (!mob && !em) return null;
    return { name: name, type: ev.type, phone: mob ? str(mob.v, 40).replace(/[^\d+]/g, "") : "", email: em ? str(em.v, 120) : "" };
  }
  // The link for it: an SMS on a touch screen, else an e-mail (either
  // when only one is known). body = the wish, already in the person's language.
  function wishHref(w, body, subject, touch) {
    if (!w) return "";
    var sms = w.phone ? "sms:" + w.phone + "?body=" + encodeURIComponent(body) : "";
    var mail = w.email ? "mailto:" + encodeURIComponent(w.email).replace(/%40/g, "@") + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body) : "";
    return touch ? (sms || mail) : (mail || sms);
  }

  // STC-1: seconds → "1 h 5 min" with the Screen time strings.
  function durOf(secs, t) {
    var m = Math.max(0, Math.floor(secs / 60));
    if (m < 60) return t("st.fmt.m").replace("{m}", m);
    if (m % 60 === 0) return t("st.fmt.h").replace("{h}", m / 60);
    return t("st.fmt.hm").replace("{h}", Math.floor(m / 60)).replace("{m}", m % 60);
  }
  // STC-1: the peek's rows: real apps (never the desktop, Sensitive work
  // or a locked app), longest first, at most `max`; pct of the longest.
  function screenRows(apps, locked, max) {
    var list = (Array.isArray(apps) ? apps : []).filter(function (a) {
      return a && typeof a.id === "string" && a.id.charAt(0) !== "~" && a.secs >= 60 && !(locked && locked(a.id));
    });
    var top = list.length ? list[0].secs : 0;
    return list.slice(0, max || 8).map(function (a) { return { id: a.id, name: a.name || a.id, secs: a.secs, pct: top ? Math.max(4, Math.round(a.secs / top * 100)) : 0 }; });
  }

  // STORE-1: the host's "free total" (bytes), else the browser's
  // estimate { usage, quota } → { free, total, pct, low, host } or null.
  var LOW_PCT = 10;
  function storageOf(attr, est) {
    var m = /^(\d{1,16}) (\d{1,16})$/.exec(String(attr || ""));
    var free, total, host = false;
    if (m && +m[2] > 0 && +m[1] <= +m[2]) { free = +m[1]; total = +m[2]; host = true; }
    else if (est && typeof est.quota === "number" && est.quota > 0 && typeof est.usage === "number" && est.usage >= 0) {
      total = est.quota; free = Math.max(0, est.quota - est.usage);
    } else return null;
    var pct = Math.round(free / total * 1000) / 10;
    return { free: free, total: total, pct: pct, low: pct < LOW_PCT, host: host };
  }
  // Bytes → "183 GB", "7,4 GB", "512 MB" (decimal units, the language's mark).
  function bytesOf(n, loc) {
    var u = n >= 1e12 ? ["TB", 1e12] : n >= 1e9 ? ["GB", 1e9] : ["MB", 1e6];
    var v = n / u[1], d = v >= 100 ? 0 : 1;
    var s;
    try { s = v.toLocaleString(loc || "en", { maximumFractionDigits: d, minimumFractionDigits: 0 }); }
    catch (e) { s = String(Math.round(v * (d ? 10 : 1)) / (d ? 10 : 1)); }
    return s + " " + u[0];
  }

  // RATES-1: the converter's pair (oros-units-prefs pairs.currency,
  // default EUR → USD) with the stored ECB rates (EUR-based) →
  // { f, t, v, date } or null.
  var CUR_RE = /^[A-Z]{3}$/;
  function ratePair(rates, prefs) {
    if (!rates || typeof rates !== "object" || rates.base !== "EUR" || !rates.rates || typeof rates.rates !== "object") return null;
    var p = prefs && prefs.pairs && prefs.pairs.currency;
    var f = p && CUR_RE.test(p.f) ? p.f : "EUR", to = p && CUR_RE.test(p.t) ? p.t : "USD";
    if (f === to) { f = "EUR"; to = "USD"; }
    var r = function (c) { var v = c === "EUR" ? 1 : rates.rates[c]; return typeof v === "number" && isFinite(v) && v > 0 ? v : null; };
    var a = r(f), b = r(to);
    if (!a || !b) return null;
    return { f: f, t: to, v: b / a, date: /^\d{4}-\d{2}-\d{2}$/.test(rates.date || "") ? rates.date : "" };
  }
  // 1.0842, 162.35, 0.0061: 2 decimals from 100 up, else 4.
  function rateText(v, loc) {
    var d = v >= 100 ? 2 : 4;
    try { return v.toLocaleString(loc || "en", { maximumFractionDigits: d }); }
    catch (e) { return String(Math.round(v * 1e4) / 1e4); }
  }

  // MAILCARD-1 (pure): the living accounts of oros-mail-data (as
  // mail/today.js), the unread count of their Inboxes, and the peek's rows.
  var ACCT_RE = /^[a-z0-9]{6,40}$/;
  function mailAccounts(data) {
    if (!data || typeof data !== "object" || !Array.isArray(data.accounts)) return [];
    var tombs = data.tombs && typeof data.tombs === "object" ? data.tombs : {};
    return data.accounts.filter(function (a) {
      return a && typeof a.id === "string" && ACCT_RE.test(a.id) && typeof a.email === "string" &&
        !(typeof tombs[a.id] === "number" && typeof a.m === "number" && tombs[a.id] >= a.m);
    });
  }
  function mailUnread(accts, folders) {
    var n = 0;
    accts.forEach(function (a) {
      var rec = folders && folders[a.id];
      (rec && Array.isArray(rec.list) ? rec.list : []).forEach(function (f) {
        if (f && f.name === "INBOX" && typeof f.unseen === "number" && f.unseen > 0) n += Math.floor(f.unseen);
      });
    });
    return n;
  }
  // heads { acctId: { msgs } } → rows { acct, uid, who, subj, date, seen }:
  // "unread" = the unread ones, newest first; "starred" = \Flagged ones.
  function mailRows(accts, heads, mode, max) {
    var out = [];
    accts.forEach(function (a) {
      var rec = heads && heads[a.id];
      (rec && Array.isArray(rec.msgs) ? rec.msgs : []).forEach(function (m) {
        if (!m || typeof m.uid !== "number" || m.uid <= 0) return;
        var fl = Array.isArray(m.flags) ? m.flags : [];
        if (fl.indexOf("\\Deleted") >= 0) return;
        var seen = fl.indexOf("\\Seen") >= 0, star = fl.indexOf("\\Flagged") >= 0;
        if (mode === "starred" ? !star : seen) return;
        var from = m.from && typeof m.from === "object" ? m.from : {};
        out.push({ acct: a.id, uid: m.uid, who: String(from.name || from.addr || "").slice(0, 80),
                   subj: typeof m.subj === "string" ? m.subj.slice(0, 200) : "", date: typeof m.date === "number" ? m.date : 0, seen: seen });
      });
    });
    out.sort(function (x, y) { return (y.date - x.date) || (y.uid - x.uid); });
    return out.slice(0, max || 8);
  }

  // MAIL-ACT icons (fixed markup): an open envelope, an archive box.
  var MAIL_IC = {
    read: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l9-6 9 6v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 9l9 6 9-6"/></svg>',
    archive: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"/></svg>'
  };
  // Icons: fixed markup, never data.
  var IC = {
    habits: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l4 4L20 5"/><path d="M4 20h16"/></svg>',
    plants: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21v-9"/><path d="M12 12c0-4 3-7 8-7 0 5-3 8-8 7z"/><path d="M12 14c0-3-2.5-5.5-7-5.5 0 4 2.5 6 7 5.5z"/></svg>',
    chores: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l6-6"/><path d="M14.5 3.5l6 6-6 6-6-6z"/></svg>',
    timer: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4h3M9 2.5h6"/><path d="M19 5l1.5 1.5"/></svg>',
    invoices: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>',
    trip: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 13.5l19-7-7 19-2.5-8z"/></svg>',
    kanban: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4" width="17" height="16" rx="2.5"/><path d="M9.5 4v16M15 4v16"/></svg>',
    meal: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10"/><path d="M17 21V3c-2 1.5-3 4-3 7v3h3"/></svg>',
    reading: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5.5c3-1.5 6-1.5 9 .5 3-2 6-2 9-.5V19c-3-1.5-6-1.5-9 .5-3-2-6-2-9-.5z"/><path d="M12 6v13.5"/></svg>',
    screen: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 7v5l3 2"/><path d="M20.5 12a8.5 8.5 0 1 1-2.5-6"/><path d="M20.5 4v4h-4"/></svg>'
  };
  IC.storage = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>';
  // The cards that are not an app's agenda (OWN): their kinds.
  IC.rates = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h13l-3.5-3.5M20 16H7l3.5 3.5"/></svg>';
  IC.ai = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2.5"/><path d="M10 10h4v4h-4zM9 2.5V6M15 2.5V6M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5"/></svg>';
  IC.claude = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/></svg>';
  IC.mail = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.5 7l8.5 6 8.5-6"/></svg>';
  // CARDS-2 icons
  IC.feeds = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 11a8 8 0 0 1 8 8M5 5a14 14 0 0 1 14 14"/><circle cx="6" cy="18" r="1.2"/></svg>';
  IC.recent = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M12 12v3l2 1"/></svg>';
  IC.bday = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21h16v-8H4zM4 16c2 1.5 4 1.5 6 0s4-1.5 6 0 3 1 4 0M12 13V9M12 6.5V6"/></svg>';
  IC.crm = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M3 20a6 6 0 0 1 12 0M16 4.5a3.5 3.5 0 0 1 0 7M21 20a6 6 0 0 0-3.5-5.5"/></svg>';
  IC.shop = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16l-1.5 12h-13zM9 7a3 3 0 0 1 6 0"/></svg>';
  IC.forms = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>';
  IC.pets = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="10" r="1.8"/><circle cx="10" cy="6" r="1.8"/><circle cx="14" cy="6" r="1.8"/><circle cx="18" cy="10" r="1.8"/><path d="M8 17c0-3 2-5 4-5s4 2 4 5c0 2-2 3-4 2-2 1-4 0-4-2z"/></svg>';
  IC.garage = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 16V11l2-5h10l2 5v5M3 16h18v3H3zM5 11h14"/><circle cx="7.5" cy="13.5" r=".6"/><circle cx="16.5" cy="13.5" r=".6"/></svg>';
  IC.letters = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l18-7-7 18-3-8z"/><path d="M11 14l10-10"/></svg>';
  IC.publish = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19V5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h12"/></svg>';
  IC.baby = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M9 11h.01M15 11h.01M9.5 15a3.5 3.5 0 0 0 5 0"/></svg>';
  IC.health = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/></svg>';
  IC.cycle = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16"/></svg>';
  IC.alarm = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="7"/><path d="M12 10v3l2 1.5M5 4L2.5 6.5M19 4l2.5 2.5"/></svg>';
  IC.bill = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>';
  IC.pay = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10.5h18M7 15h3"/></svg>';
  IC.cloud = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 9.5a4 4 0 0 1-.5 8.5z"/><path d="M12 11v3M12 16.5v.01"/></svg>';
  var OWN = { screen: 1, storage: 1, rates: 1, mail: 1, ai: 1, claude: 1, budget: 1, alarm: 1, bill: 1, cloud: 1, feeds: 1, recent: 1 };
  var PEEKS = { screen: 1, mail: 1, ai: 1, claude: 1, budget: 1, feeds: 1, alarm: 1, storage: 1, baby: 1, recent: 1, pay: 1 };
  // PEEK-AG (wave 2): the cards of other apps' Today rows open a list of
  // those rows (never the personal ones, which show a count only).
  var AG_PEEK = { habits: 1, plants: 1, chores: 1, kanban: 1, invoices: 1, bday: 1, crm: 1, shop: 1, forms: 1, pets: 1, garage: 1, letters: 1, publish: 1 };
  Object.keys(AG_PEEK).forEach(function (k) { PEEKS[k] = 1; });

  // CLAUDE-CARD (Chris 2026-12-08 card "Claude card without limits"): what
  // Claude did through orOS Gate today, from the Gate's own lists:
  //   pref  = localStorage "oros-gate" { on }
  //   log   = "oros-gate-log" [{ t, n (tool), a [app ids], k, ok }] (this device)
  //   chg   = "oros-gate-changes" [{ t, app, n, done? }] (synced: every device)
  //   wait  = orosGate.waiting().length (questions waiting for the owner's yes)
  //   from  = the start of today (ms)
  //   now   = now (ms), optional: paused when pref.hold > now (CLAUDE-W)
  // Claude's usage limits (5-hour, weekly) reach orOS from nowhere: the
  // peek only links claude.ai's own page.
  //   → { wait, calls, fail, changes, last: { t, n } | null, apps: [ids] [, paused: true] } | null
  function claudeSummary(pref, log, chg, wait, from, now) {
    if (!pref || typeof pref !== "object" || pref.on !== true) return null;
    var ok = function (e) { return e && typeof e === "object" && typeof e.t === "number" && e.t >= from; };
    var calls = 0, fail = 0, last = null, apps = {};
    (Array.isArray(log) ? log : []).forEach(function (e) {
      if (!ok(e) || typeof e.n !== "string") return;
      calls++;
      if (!e.ok) fail++;
      if (!last || e.t >= last.t) last = { t: e.t, n: e.n };
      (Array.isArray(e.a) ? e.a : []).forEach(function (id) { if (typeof id === "string" && /^[a-z0-9_-]{1,40}$/.test(id)) apps[id] = 1; });
    });
    var changes = (Array.isArray(chg) ? chg : []).filter(function (e) { return ok(e) && !e.done; }).length;
    var w = typeof wait === "number" && isFinite(wait) && wait > 0 ? Math.floor(wait) : 0;
    var paused = typeof now === "number" && typeof pref.hold === "number" && pref.hold > now;
    if (!w && !calls && !changes && !paused) return null;
    var out = { wait: w, calls: calls, fail: fail, changes: changes, last: last, apps: Object.keys(apps).sort() };
    if (paused) out.paused = true;
    return out;
  }
  var CLAUDE_USAGE = "https://claude.ai/settings/usage";

  // BUD-CARD (Chris 2026-12-08: "the card shows only expenses, no income
  // or balance"): the month of Budget's own data (oros-budget-data; deleted
  // rows left out): income, expenses, net, last month's, and the accounts'
  // balance today through Budget's own core (budget/plan.js netWorth, loaded
  // by the shell; accounts in another currency left out, `other` counts them).
  //   → { cur, inc, out, net, n, prev: { inc, out }, bal: cents | null, acc: [{ n, a }], other } | null
  function budgetCard(data, ym, today, plan) {
    if (!data || typeof data !== "object" || !Array.isArray(data.tx)) return null;
    var tombs = data.tombs && typeof data.tombs === "object" ? data.tombs : {};
    var live = function (pre) { return function (x) { if (!x || typeof x !== "object") return false; var tb = tombs[pre + ":" + x.id]; return !(typeof tb === "number" && tb >= (x.m || 0)); }; };
    var tx = data.tx.filter(live("tx")).filter(function (x) { return typeof x.a === "number" && isFinite(x.a) && typeof x.d === "string"; });
    if (!tx.length && !(Array.isArray(data.acc) && data.acc.length)) return null;
    var pm = (function () { var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1; if (m < 1) { y--; m = 12; } return y + "-" + (m < 10 ? "0" : "") + m; })();
    var r = { inc: 0, out: 0, n: 0, prev: { inc: 0, out: 0 } };
    // WEEK-1: expenses of the last 7 days, oldest first, ending today
    var wkDays = weekDays(today), wk = wkDays.map(function () { return 0; });
    tx.forEach(function (x) {
      var mk = x.d.slice(0, 7), a = Math.round(x.a);
      if (x.k !== "i" && x.k !== "o") return;
      var wi = x.k === "o" ? wkDays.indexOf(x.d.slice(0, 10)) : -1;
      if (wi !== -1) wk[wi] += a;
      if (mk === ym) { r.n++; if (x.k === "i") r.inc += a; else r.out += a; }
      else if (mk === pm) { if (x.k === "i") r.prev.inc += a; else r.prev.out += a; }
    });
    var cur = data.set && typeof data.set.cur === "string" && /^[A-Z]{3}$/.test(data.set.cur) ? data.set.cur : "EUR";
    var accs = (Array.isArray(data.acc) ? data.acc : []).filter(live("acc")).filter(function (a) { return typeof a.id === "string"; });
    var bal = null, acc = [], other = 0;
    if (accs.length && plan && typeof plan.netWorth === "function") {
      var d = { acc: accs, tx: tx, xfer: (Array.isArray(data.xfer) ? data.xfer : []).filter(live("xfer")), adj: Array.isArray(data.adj) ? data.adj : [],
                loan: (Array.isArray(data.loan) ? data.loan : []).filter(live("loan")), lpay: (Array.isArray(data.lpay) ? data.lpay : []).filter(live("lpay")) };
      var w = null;
      try { w = plan.netWorth(d, today, cur, null); } catch (e) { w = null; }
      if (w && typeof w.tot === "number" && isFinite(w.tot)) {
        bal = Math.round(w.tot);
        other = Array.isArray(w.missing) ? w.missing.length : 0;
        accs.forEach(function (a) {
          if ((a.cur || cur) !== cur || typeof w.bal[a.id] !== "number") return;
          acc.push({ n: typeof a.n === "string" ? a.n : "", a: Math.round(w.bal[a.id]) });
        });
        acc.sort(function (x, y) { return y.a - x.a || (x.n < y.n ? -1 : 1); });
      }
    }
    if (!r.n && bal === null) return null;
    return { cur: cur, inc: r.inc, out: r.out, net: r.inc - r.out, n: r.n, prev: r.prev, bal: bal, acc: acc, other: other, wk: wk, wkDays: wkDays };
  }
  // WEEK-1: the 7 days ending on `today` ("YYYY-MM-DD"), oldest first.
  function weekDays(today) {
    var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(today || ""));
    if (!m) return [];
    var out = [], p2 = function (n) { return (n < 10 ? "0" : "") + n; };
    for (var i = 6; i >= 0; i--) {
      var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] - i));
      out.push(d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1) + "-" + p2(d.getUTCDate()));
    }
    return out;
  }

  // NEWCARDS-1 (v1.15.0): three cards that speak only when they matter.
  // alarmCard: the next alarm of Time (oros-alarms) in the next 24 h; a
  // kitchen timer's alarm ("tmr-…") and the running Pomodoro leg's (its
  // end = pmEnd) belong to their own pills, not here.
  //   → { at, label, daily } | null
  var ALARM_AHEAD = 86400000;
  // alarmsAhead: all of them, soonest first, with id (the panel's list).
  function alarmsAhead(list, now, pmEnd) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (a) {
      if (!a || typeof a !== "object" || a.state !== "pending" || typeof a.at !== "number" || !isFinite(a.at)) return;
      if (typeof a.id === "string" && a.id.indexOf("tmr-") === 0) return;
      if (typeof pmEnd === "number" && Math.abs(a.at - pmEnd) < 5000) return;
      if (a.at <= now || a.at - now > ALARM_AHEAD) return;
      out.push({ id: typeof a.id === "string" ? a.id : "", at: a.at, label: typeof a.label === "string" ? a.label.slice(0, 60) : "", daily: a.repeat === "daily" });
    });
    return out.sort(function (x, y) { return x.at - y.at; });
  }
  function alarmCard(list, now, pmEnd) {
    var a = alarmsAhead(list, now, pmEnd)[0];
    return a ? { at: a.at, label: a.label, daily: a.daily } : null;
  }
  // billCard: Budget's next recurring expense in the next 14 days
  // (plan.subscriptions, the same list as Budget's Subscriptions).
  //   → { n, next, days, a, cur, more } | null (more = others in 7 days)
  var BILL_DAYS = 14;
  function billCard(data, today, plan) {
    if (!data || typeof data !== "object" || !Array.isArray(data.rec) || !plan || typeof plan.subscriptions !== "function") return null;
    var subs = null;
    try { subs = plan.subscriptions({ rec: data.rec, tombs: data.tombs || {} }, today); } catch (e) { subs = null; }
    if (!subs || !Array.isArray(subs.list)) return null;
    var td = Date.parse(today + "T00:00:00Z");
    var soon = subs.list.map(function (x) { return { x: x, days: Math.round((Date.parse(x.next + "T00:00:00Z") - td) / 86400000) }; })
      .filter(function (o) { return o.days >= 0 && o.days <= BILL_DAYS && typeof o.x.r.a === "number"; });
    if (!soon.length) return null;
    var f = soon[0];
    var cur = data.set && typeof data.set.cur === "string" && /^[A-Z]{3}$/.test(data.set.cur) ? data.set.cur : "EUR";
    return { id: String(f.x.r.id || ""), n: typeof f.x.r.n === "string" ? f.x.r.n.slice(0, 40) : "", next: f.x.next, days: f.days, a: Math.round(f.x.r.a), cur: cur,
             more: soon.filter(function (o) { return o !== f && o.days <= 7; }).length };
  }
  // PAY-1 (smart cards 32, Chris 2026-12-13): what you have to pay in the
  // next 7 days in one card: Budget's subscriptions and repeating charges
  // (plan.subscriptions, as billCard) and Billing's received invoices
  // still to pay (its Today rows with target.bill; late ones too). Money
  // owed TO you is not a payment and stays out.
  //   data: Budget's data (or null), plan: OrosBudgetPlan, invRows: Billing's Today rows
  //   → { n, late, items: [{ src: "sub" | "bill", title, days, a?, cur?, id?, text?, row? }], sum: { a, cur } | null } | null
  var PAY_DAYS = 7;
  function payCard(data, today, plan, invRows) {
    if (!YMD.test(today || "")) return null;
    var items = [];
    if (data && typeof data === "object" && Array.isArray(data.rec) && plan && typeof plan.subscriptions === "function") {
      var subs = null;
      try { subs = plan.subscriptions({ rec: data.rec, tombs: data.tombs || {} }, today); } catch (e) { subs = null; }
      var cur = data.set && typeof data.set.cur === "string" && /^[A-Z]{3}$/.test(data.set.cur) ? data.set.cur : "EUR";
      (subs && Array.isArray(subs.list) ? subs.list : []).forEach(function (x) {
        if (!x || !x.r || !YMD.test(x.next || "") || typeof x.r.a !== "number" || !isFinite(x.r.a)) return;
        var d = dayGap(today, x.next);
        if (d < 0 || d > PAY_DAYS) return;
        items.push({ src: "sub", id: String(x.r.id || ""), title: typeof x.r.n === "string" ? x.r.n.slice(0, 40) : "", days: d, a: Math.round(Math.abs(x.r.a)), cur: cur });
      });
    }
    (Array.isArray(invRows) ? invRows : []).forEach(function (r) {
      if (!r || r.kind !== "task" || !r.target || typeof r.target.bill !== "string" || typeof r.title !== "string" || !YMD.test(r.due || "")) return;
      var d = dayGap(today, r.due);
      if (d > PAY_DAYS) return;
      items.push({ src: "bill", title: r.title, days: d, text: typeof r.text === "string" ? r.text : "", row: r });
    });
    if (!items.length) return null;
    items.sort(function (a, b) { return a.days - b.days || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0); });
    var sum = null;
    items.forEach(function (i) { if (i.src === "sub") sum = sum ? { a: sum.a + i.a, cur: sum.cur } : { a: i.a, cur: i.cur }; });
    return { n: items.length, late: items.filter(function (i) { return i.days < 0; }).length, items: items, sum: sum };
  }
  // feedsCard (CARDS-2): unread articles of the feeds you follow, from
  // Reader's device store heads [{ id, feed, date, title }] and its synced
  // read state (core.isRead); newest first. → { n, top: [≤5 heads] } | null
  function feedsCard(data, heads, core) {
    if (!data || !Array.isArray(data.feeds) || !data.feeds.length || !Array.isArray(heads) || !core || typeof core.isRead !== "function") return null;
    var live = {};
    data.feeds.forEach(function (f) { if (f && typeof f.id === "string") live[f.id] = 1; });
    var un = heads.filter(function (h) {
      if (!h || typeof h.id !== "string" || !live[h.feed] || typeof h.date !== "number") return false;
      try { return !core.isRead(data, h); } catch (e) { return false; }
    }).sort(function (a, b) { return b.date - a.date; });
    return un.length ? { n: un.length, top: un.slice(0, 5) } : null;
  }
  // cloudCard: sync only when something needs you: changes kept for your
  // yes (held), the last sync failed, changes not uploaded for 30 min,
  // the cloud 90 % full. Not signed in = nothing.
  //   o = { on, held, failAt, okAt, dirtySince, space: { used, allocated }, now }
  //   → { why: "held" | "fail" | "dirty" | "full", n, pct } | null
  var CLOUD_DIRTY_MS = 1800000;
  function cloudCard(o) {
    if (!o || !o.on) return null;
    var pct = o.space && o.space.allocated > 0 ? Math.round(o.space.used / o.space.allocated * 100) : null;
    if (o.held > 0) return { why: "held", n: o.held, pct: pct };
    if (o.failAt && o.failAt > (o.okAt || 0)) return { why: "fail", n: 0, pct: pct };
    if (o.dirtySince && o.now - o.dirtySince >= CLOUD_DIRTY_MS) return { why: "dirty", n: Math.floor((o.now - o.dirtySince) / 60000), pct: pct };
    if (pct !== null && pct >= 90) return { why: "full", n: 0, pct: pct };
    return null;
  }

  // AI-BAL (moved here from smartbar.js, AI-USE 1.5.0): the Assistant's
  // use this month on the person's own keys, from its device-local prefs
  // (oros-assistant-prefs):
  //   usage { "YYYY-MM": { pid: { i, o, ws?, usd?, nx? } } }  tokens; usd =
  //     Claude's estimated cost from its list prices (nx: some answers had
  //     no known price)
  //   srch { "YYYY-MM": { tavily } }   searches of Tavily's free 1,000
  //   bal { pid: { used, of, per, at } }   what a service itself says
  //     (OpenRouter: per "key" = the key's limit, "credits" = the account,
  //     "month" = only this month's spend, of = 0)
  //   cap   the person's own monthly budget in US $ (0 = none)
  // Local models (on this computer or in the browser) never count.
  //   → { v: "bal" | "usd" | "tok" | "tav", tok, ws, usd, nx, cap, tav,
  //       bal: { pid, used, of, per, at } | null, provs: [{ pid, tok, usd, nx, ws }],
  //       near (80 % or more of a limit), over (all of it) } | null
  var AI_LOCAL = { local: 1, webllm: 1, browser: 1 };
  var TAVILY_FREE = 1000;                  // Tavily's free searches a month
  var BAL_MS = 31 * 86400000;              // a service's figure older than a month is not shown
  function aiSummary(prefs, mk, now) {
    if (!prefs || typeof prefs !== "object") return null;
    var n = function (v) { return typeof v === "number" && isFinite(v) && v > 0 ? v : 0; };
    var u = prefs.usage && prefs.usage[mk], sr = prefs.srch && prefs.srch[mk];
    var provs = [], tok = 0, ws = 0, usd = 0, nx = false;
    if (u && typeof u === "object") Object.keys(u).sort().forEach(function (pid) {
      var r = u[pid];
      if (AI_LOCAL[pid] || !r || typeof r !== "object") return;
      var p = { pid: pid, tok: Math.round(n(r.i) + n(r.o)), usd: n(r.usd), nx: r.nx === 1, ws: Math.round(n(r.ws)) };
      if (!p.tok && !p.usd) return;
      provs.push(p);
      tok += p.tok; ws += p.ws; usd += p.usd;
      if (p.usd && p.nx) nx = true;
    });
    var tav = sr && typeof sr === "object" ? Math.floor(n(sr.tavily)) : 0;
    var bal = null;
    if (prefs.bal && typeof prefs.bal === "object") Object.keys(prefs.bal).sort().forEach(function (pid) {
      var b = prefs.bal[pid];
      if (AI_LOCAL[pid] || !b || typeof b !== "object" || typeof b.used !== "number" || !isFinite(b.used) || b.used < 0) return;
      var at = n(b.at);
      if (!at || (now && now - at > BAL_MS) || (bal && bal.at >= at)) return;
      bal = { pid: pid, used: b.used, of: n(b.of), per: b.per === "key" || b.per === "credits" ? b.per : "month", at: at };
    });
    var cap = n(prefs.cap);
    usd = Math.round(usd * 1e6) / 1e6;
    if (!tok && !tav && !bal && !usd) return null;
    var frac = bal && bal.of ? bal.used / bal.of : (usd && cap ? usd / cap : 0);
    var tfrac = tav / TAVILY_FREE;
    return { v: bal ? "bal" : (usd ? "usd" : (tok ? "tok" : "tav")), tok: tok, ws: ws, usd: usd, nx: nx, cap: cap, tav: tav, bal: bal, provs: provs,
             near: frac >= 0.8 || tfrac >= 0.8, over: frac >= 1 || tfrac >= 1 };
  }
  // 950 · 12.4k · 182k · 1.2M
  function compact(n) {
    n = Math.max(0, Math.round(Number(n) || 0));
    if (n < 1000) return String(n);
    if (n < 100000) return (Math.round(n / 100) / 10).toString().replace(/\.0$/, "") + "k";
    if (n < 1000000) return Math.round(n / 1000) + "k";
    return (Math.round(n / 100000) / 10).toString().replace(/\.0$/, "") + "M";
  }
  // US dollars the short way the bar has room for: $0.04 · $4.10 · $20 · $1,240
  function usdText(v, loc, whole) {
    v = Math.max(0, Number(v) || 0);
    var d = whole && v === Math.round(v) ? 0 : 2;
    try { return v.toLocaleString(loc, { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", minimumFractionDigits: d, maximumFractionDigits: d }); }
    catch (e) { return "$" + v.toFixed(d); }
  }
  // The Assistant's services by their short names (the shell has no core).
  var AI_NAMES = { anthropic: "Claude", openai: "ChatGPT", gemini: "Gemini", mistral: "Mistral", openrouter: "OpenRouter", groq: "Groq",
                   cerebras: "Cerebras", github: "GitHub Models", cohere: "Cohere", huggingface: "Hugging Face", sambanova: "SambaNova",
                   pollinations: "Pollinations" };
  function aiName(pid) { return AI_NAMES[pid] || String(pid || ""); }

  // api (from smartbar.js): { t, call, strict, appName, clock, ymdOf,
  //   ttl, host(), kinds() (the ticked kinds), repaint(kinds), peek(kind) }
  function make(api) {
    var t = api.t, call = api.call, strict = api.strict, appName = api.appName, clock = api.clock, ymdOf = api.ymdOf;
    var ag = {};                       // app → { rows, at, busy }
    var tsRaw = null, tsRun = null;    // the Timesheet timer, parsed only when its data changes
    function cardOf(kind, now) {
      var a = AGENDA[kind], c = ag[a[0]];
      refreshAgenda(a[0], a[1], false);
      if (!c) return null;
      return call(function () { return agendaCard(kind, c.rows, ymdOf(new Date(now))); }) || null;
    }
    function opener(kind, row) {
      var app = AGENDA[kind][0];
      return function () {
        if (row && row.target && root.orosToday && root.orosToday.open) root.orosToday.open(app, row.target);
        else api.host().open(app);
      };
    }
    // PEEK-AG: a card's tap opens its list panel when it has one.
    function peekOr(kind, fn) { return function () { if (!AG_PEEK[kind] || !api.peek || !api.peek(kind)) fn(); }; }
    function countCard(kind, now) {
      var c = cardOf(kind, now);
      if (!c) return null;
      var app = AGENDA[kind][0], first = kind === "invoices" ? "" : c.first.title;
      var more = c.n > 1 ? t("sb.list.more").replace("{n}", c.n - 1) : "";
      var tip = (first ? t("sb.list.tip").replace("{t}", first).replace("{more}", more) : t("sb.invoices.tip").replace("{n}", c.n)) + " · " + appName(app);
      return { v: String(c.n), l: t("sb." + kind + (c.n === 1 ? ".one" : ".label")), cls: kind === "invoices" ? "sb-soon" : "",
               tip: tip, go: peekOr(kind, opener(kind, c.n === 1 ? c.first : null)) };
    }
    // CARDS-2: the next thing: when (an event ahead) or how many, then what.
    function nextCard(kind, now) {
      if (PERSONAL[kind] && strict()) return null;
      var app = AGENDA[kind][0];
      if (appLocked(app)) return null;
      var c = cardOf(kind, now);
      if (!c) return null;
      var when = c.days === 0 ? "" : (c.days === 1 ? t("sb.trip.tomorrow") : t("sb.trip.in").replace("{n}", c.days));
      var more = c.n > 1 ? t("sb.list.more").replace("{n}", c.n - 1) : "";
      if (PERSONAL[kind]) {
        return { v: String(c.n), l: t("sb.ag." + kind), cls: "", tip: t("sb.ag." + kind) + " · " + appName(app),
                 go: function () { if (kind !== "baby" || !api.peek || !api.peek("baby")) api.host().open(app); } };
      }
      var title = c.first.title.slice(0, 80);
      return { v: when || (c.n > 1 ? String(c.n) : title), l: when || c.n > 1 ? title : "", cls: (when ? "" : "sb-txt") + (c.first.kind === "task" && due0(c.first) < ymdOf(new Date(now)) ? " sb-soon" : ""),
               u: 0, tip: title + (c.first.text ? " · " + String(c.first.text).slice(0, 80) : "") + (when ? " · " + when : "") + (more ? " · " + more : "") + " · " + appName(app),
               go: peekOr(kind, opener(kind, c.n === 1 || when ? c.first : null)) };
    }
    function due0(r) { return /^\d{4}-\d{2}-\d{2}$/.test(r.due || "") ? r.due : "9999"; }
    function lineCard(kind, now) {
      var c = cardOf(kind, now);
      if (!c) return null;
      var app = AGENDA[kind][0];
      return { v: c.row.title, l: "", cls: "sb-txt", tip: c.row.title + (c.row.text ? " · " + c.row.text : "") + " · " + appName(app),
               go: opener(kind, c.row) };
    }
    // The running Timesheet entry, from its own core (loaded with its
    // provider), parsed again only when the stored text changes.
    function timerRun() {
      var C = root.orosTimesheetCore;
      if (!C) return null;
      var raw = null;
      try { raw = localStorage.getItem(C.STORAGE_KEY); } catch (e) {}
      if (raw !== tsRaw) {
        tsRaw = raw;
        tsRun = call(function () { var d = raw ? C.parse(raw) : null; return d ? C.running(d)[0] || null : null; }) || null;
      }
      return tsRun && typeof tsRun.s === "number" ? tsRun : null;
    }
    function wantsAgenda(app) {
      return api.kinds().some(function (k) { return AGENDA[k] && AGENDA[k][0] === app; });
    }
    function refreshAgenda(app, days, force) {
      var c = ag[app], now = Date.now();
      if (!(root.orosToday && root.orosToday.agenda) || !wantsAgenda(app)) return;
      if (c && (c.busy || (!force && now - c.at < api.ttl))) return;
      c = ag[app] = c || { rows: null, at: 0, busy: false };
      c.busy = true;
      root.orosToday.agenda(app, days).then(function (rows) {
        c.busy = false; c.at = Date.now(); c.rows = Array.isArray(rows) ? rows : [];
        api.repaint(Object.keys(AGENDA).filter(function (k) { return AGENDA[k][0] === app; }));
      }, function () { c.busy = false; c.at = Date.now(); });
    }
    function agendaStale() { Object.keys(ag).forEach(function (a) { ag[a].at = 0; }); }
    function appLocked(id) {
      var L = root.orosLock;
      return !!call(function () { return L && L.apps && L.apps.state(id); });
    }
    // STC-1: Screen time's own numbers for today (device-local, read only).
    function screenUse() {
      var S = root.orosScreenTime;
      return S && typeof S.todayUse === "function" ? call(function () { return S.todayUse(); }) : null;
    }
    function openScreenTime() {
      call(function () { root.__orosOpenAt("settings", { section: "screentime" }); });
    }
    // STORE-1: the browser's estimate, asked at most every 10 minutes.
    var est = null, estAt = 0, estBusy = false;
    function estimate() {
      var S = root.navigator && root.navigator.storage;
      if (estBusy || !S || typeof S.estimate !== "function" || (est && Date.now() - estAt < 600000)) return est;
      estBusy = true;
      S.estimate().then(function (e) {
        estBusy = false; estAt = Date.now();
        est = e && typeof e === "object" ? { usage: e.usage, quota: e.quota } : null;
        api.repaint(["storage"]);
      }, function () { estBusy = false; estAt = Date.now(); });
      return est;
    }
    // MAILCARD-1: Mail's cache, read without a version (nothing is
    // created on a device without Mail) and closed at once.
    var mailFolders = null, mailAt = 0, mailBusy = false, mailTab = "unread";
    function mailOff() {
      if (strict()) return true;
      var L = root.orosLock;
      return !!call(function () { return L && L.apps && L.apps.state("mail"); });
    }
    function mailData() { try { return JSON.parse(localStorage.getItem("oros-mail-data") || "null"); } catch (e) { return null; } }
    function mailDb(stores, keys, done) {
      var idb = null, rq;
      try { idb = root.indexedDB; } catch (e) {}
      if (!keys.length || !idb || typeof idb.open !== "function") { done({}); return; }
      try { rq = idb.open("oros-mail"); } catch (e) { done({}); return; }
      rq.onupgradeneeded = function () { try { rq.transaction.abort(); } catch (e) {} };
      rq.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); done({}); };
      rq.onblocked = function () { done({}); };
      rq.onsuccess = function () {
        var db = rq.result, out = {}, left = keys.length;
        db.onversionchange = function () { db.close(); };
        if (!db.objectStoreNames.contains(stores)) { db.close(); done({}); return; }
        var one = function () { if (--left === 0) { db.close(); done(out); } };
        try {
          var st = db.transaction(stores, "readonly").objectStore(stores);
          keys.forEach(function (k) {
            var g = st.get(k[1]);
            g.onsuccess = function () { if (g.result) out[k[0]] = g.result; one(); };
            g.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); one(); };
          });
        } catch (e) { db.close(); done({}); }
      };
    }
    function mailRefresh() {
      if (mailBusy || Date.now() - mailAt < api.ttl) return;
      var accts = mailAccounts(mailData());
      mailBusy = true;
      mailDb("folders", accts.map(function (a) { return [a.id, a.id]; }), function (recs) {
        mailBusy = false; mailAt = Date.now(); mailFolders = recs;
        api.repaint(["mail"]);
      });
    }
    // WEEK-1 (v1.15.0): seven small bars, today last; vals = numbers,
    // days = "YYYY-MM-DD"; fmt(v) = the figure in each bar's label.
    function week(p, kit, title, vals, days, fmt) {
      if (!vals || vals.length !== 7 || !days || days.length !== 7) return;
      var max = Math.max.apply(null, vals.concat([0]));
      if (!(max > 0)) return;
      var L = locNow(), wd;
      try { wd = new Intl.DateTimeFormat(L, { weekday: "narrow", timeZone: "UTC" }); } catch (e) { wd = null; }
      p.appendChild(kit.el("div", "pk-sec", title));
      var w = kit.el("div", "pk-week");
      w.setAttribute("role", "img");
      var lab = [];
      vals.forEach(function (v, i) {
        var d = new Date(days[i] + "T12:00:00Z"), name = wd ? wd.format(d) : days[i].slice(8);
        var c = kit.el("span", "pk-wd" + (i === 6 ? " pk-today" : ""));
        var b = kit.el("span", "pk-wb");
        b.style.setProperty("height", Math.max(v > 0 ? 6 : 0, Math.round(v / max * 100)) + "%");
        c.appendChild(b);
        c.appendChild(kit.el("small", null, name));
        c.title = days[i] + ": " + fmt(v);
        lab.push(days[i] + " " + fmt(v));
        w.appendChild(c);
      });
      w.setAttribute("aria-label", title + ": " + lab.join(", "));
      p.appendChild(w);
    }
    // CARDS-2 feeds: Reader's article heads from its own IndexedDB, read
    // at most every 5 minutes and only when that store already exists
    // (opening a missing one would create it empty, without its stores).
    var fd = { heads: null, at: 0, busy: false, loading: false };
    function feedsNow() {
      var raw = null;
      try { raw = JSON.parse(localStorage.getItem("oros-feeds-data") || "null"); } catch (e) {}
      if (!raw || !Array.isArray(raw.feeds) || !raw.feeds.length) return null;
      var core = root.orosFeedsCore;
      if (!core) {
        if (!fd.loading && typeof api.script === "function") { fd.loading = true; api.script("feeds/core.js", function () { api.repaint(["feeds"]); }, function () {}); }
        return null;
      }
      if (!fd.busy && Date.now() - fd.at > 300000) loadHeads();
      return feedsCard(raw, fd.heads, core);
    }
    function loadHeads() {
      var I = root.indexedDB;
      fd.busy = true; fd.at = Date.now();
      if (!I || typeof I.databases !== "function") { fd.busy = false; return; }
      I.databases().then(function (list) {
        if (!(list || []).some(function (d) { return d && d.name === "oros-feeds"; })) { fd.busy = false; fd.heads = []; return; }
        var req = I.open("oros-feeds");
        req.onsuccess = function () {
          var d = req.result;
          if (!d.objectStoreNames.contains("heads")) { d.close(); fd.busy = false; return; }
          var g = d.transaction(["heads"], "readonly").objectStore("heads").getAll();
          g.onsuccess = function () {
            fd.heads = (g.result || []).map(function (h) { return h && { id: h.id, feed: h.feed, date: h.date, title: String(h.title || "").slice(0, 160) }; });
            fd.busy = false; d.close(); api.repaint(["feeds"]);
          };
          g.onerror = function () { fd.busy = false; d.close(); };
        };
        req.onerror = function () { fd.busy = false; };
        req.onupgradeneeded = function () { try { req.transaction.abort(); } catch (e) {} };
      }, function () { fd.busy = false; });
    }
    function openAlarms() {
      if (typeof root.__orosOpenTime === "function") call(function () { root.__orosOpenTime("alarms"); }); else api.host().open("time");
    }
    function alarmsNow(now) {
      var read = function (k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
      var pm = read("oros-time-pmrun");
      return alarmsAhead(read("oros-alarms"), now, pm && typeof pm.end === "number" ? pm.end : null);
    }
    // NEWCARDS-2 (8): the alarms of the next 24 h, each skippable once
    // (a daily one rings again tomorrow, a once one goes) with Undo while
    // the panel is open. Through orosAlarms, so the change syncs.
    var skipped = [];                                  // [{ was, at }] this panel only
    function hm(at) {
      try { return new Date(at).toLocaleTimeString(locNow(), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); } catch (e) { return ""; }
    }
    var FILL = {
      alarm: function (p, kit) {
        var A = root.orosAlarms, now = Date.now(), list = alarmsNow(now).slice(0, 4);
        if (!list.length && !skipped.length) return false;
        var again = function () { p.textContent = ""; if (!FILL.alarm(p, kit)) kit.close(); call(function () { api.repaint(["alarm"]); }); };
        p.appendChild(kit.el("div", "pk-sec", t("sb.alarm.next")));
        list.forEach(function (a) {
          var r = kit.el("div", "pk-row pk-st");
          r.appendChild(kit.el("span", "pk-w", hm(a.at) + (a.label ? " · " + a.label : "")));
          if (A && typeof A.skip === "function" && a.id) {
            var b = kit.pbtn("pk-act", t(a.daily ? "sb.alarm.skip" : "sb.alarm.off"), function () {
              var was = call(function () { return A.skip(a.id); });
              if (was) skipped.push({ was: was, at: a.at });
              again();
            }, t(a.daily ? "sb.alarm.skipL" : "sb.alarm.offL").replace("{t}", hm(a.at)));
            r.appendChild(b);
          }
          p.appendChild(r);
        });
        skipped.forEach(function (x, i) {
          var r = kit.el("div", "pk-row pk-st pk-done");
          r.appendChild(kit.el("span", "pk-w", t("sb.alarm.skipped").replace("{t}", hm(x.at)) + (x.was.label ? " · " + x.was.label : "")));
          if (x.at > now) r.appendChild(kit.pbtn("pk-act", t("sb.alarm.undo"), function () {
            call(function () { A.restore(x.was); });
            skipped.splice(i, 1);
            again();
          }));
          p.appendChild(r);
        });
        p.appendChild(kit.pbtn("pk-open", t("pk.open").replace("{app}", appName("time") || "Time"), function () { kit.close(); openAlarms(); }));
        return true;
      },
      feeds: function (p, kit) {
        var f = feedsNow();
        if (!f) return false;
        p.appendChild(kit.el("div", "pk-sec", t("sb.feeds.newest")));
        var L = locNow();
        f.top.forEach(function (h) {
          var r = kit.pbtn("pk-row pk-st", null, function () { kit.close(); call(function () { root.__orosOpenAt("feeds", { item: h.id }); }); }, h.title);
          r.appendChild(kit.el("span", "pk-w", h.title || "—"));
          var when = "";
          try { when = new Date(h.date).toLocaleDateString(L, { day: "numeric", month: "short" }); } catch (e) {}
          r.appendChild(kit.el("span", "pk-t", when));
          p.appendChild(r);
        });
        p.appendChild(kit.pbtn("pk-open", t("pk.open").replace("{app}", appName("feeds") || "Reader"), function () { kit.open("feeds"); }));
        return true;
      },
      // BUD-CARD: the month, the accounts, and straight to the entries.
      budget: function (p, kit) {
        var b = budNow();
        if (!b) return false;
        var L = locNow(), m = function (c, sign) { return (sign && c > 0 ? "+" : "") + api.money(c, b.cur, L); };
        p.appendChild(kit.el("div", "pk-sec", t("sb.bud.month")));
        function row(name, val, fn, cls) {
          var r = fn ? kit.pbtn("pk-row pk-st", null, fn, name + ": " + val) : kit.el("div", "pk-row pk-st");
          if (!fn) r.style.setProperty("cursor", "default");
          r.appendChild(kit.el("span", "pk-w", name));
          var tv = kit.el("span", "pk-t" + (cls ? " " + cls : ""), val);
          r.appendChild(tv);
          p.appendChild(r);
        }
        var list = function (k) { return function () { kit.close(); call(function () { root.__orosOpenAt("budget", { list: k, mk: budYm() }); }); }; };
        row(t("sb.bud.in"), m(b.inc), list("i"));
        row(t("sb.bud.out"), m(b.out), list("o"));
        row(t("sb.bud.net"), m(b.net, true), list("all"));
        var pv = [];
        if (b.prev.inc) pv.push("+" + api.money(b.prev.inc, b.cur, L));
        if (b.prev.out) pv.push("−" + api.money(b.prev.out, b.cur, L));
        if (pv.length) row(t("sb.bud.prev"), pv.join(" · "));
        week(p, kit, t("sb.week.out"), b.wk, b.wkDays, function (c) { return api.money(c, b.cur, L); });
        if (b.bal !== null) {
          p.appendChild(kit.el("div", "pk-sec", t("sb.bud.accs")));
          b.acc.slice(0, 5).forEach(function (a) { row(a.n || "—", m(a.a)); });
          if (b.acc.length > 1) row(t("sb.bud.total"), m(b.bal) + (b.other ? " · " + t("sb.bud.other").replace("{n}", b.other) : ""));
        }
        p.appendChild(kit.pbtn("pk-open", t("pk.open").replace("{app}", appName("budget") || "Budget"), function () { kit.open("budget"); }));
        return true;
      },
      // CLAUDE-CARD: the approvals waiting, today's requests and changes,
      // the last one, and claude.ai's own page for the usage limits.
      // CLAUDE-W: the desktop widget's block in place of the waiting and changes rows
      claude: function (p, kit) {
        var c = claudeNow();
        var blk = call(function () { return root.orosWidgets.claudeBlock({ close: function () { kit.close(); } }); }) || null;
        p.appendChild(kit.el("div", "pk-sec", t("sb.claude.title")));
        var L = locNow();
        function row(name, val, fn, label) {
          var r = fn ? kit.pbtn("pk-row pk-st", null, fn, label || name + ": " + val) : kit.el("div", "pk-row pk-st");
          if (!fn) r.style.setProperty("cursor", "default");
          r.appendChild(kit.el("span", "pk-w", name));
          r.appendChild(kit.el("span", "pk-t", val));
          p.appendChild(r);
        }
        var gate = function (what) { return function () { kit.close(); call(function () { root.__orosOpenAt("settings", { section: "services", item: what }); }); }; };
        if (c) {
          if (c.wait && !blk) row(t("sb.claude.wait"), numText(c.wait, L), gate("gate-wait"));
          row(t("sb.claude.calls"), numText(c.calls, L) + (c.fail ? " · " + t("sb.claude.fail").replace("{n}", numText(c.fail, L)) : ""));
          if (c.changes && !blk) row(t("sb.claude.changes"), numText(c.changes, L), gate("gate"));
          if (c.last) row(t("sb.claude.last"), (call(function () { return new Date(c.last.t).toLocaleTimeString(L, { hour: "2-digit", minute: "2-digit" }); }) || "") + " · " + c.last.n);
          if (c.apps.length && !strict()) row(t("sb.claude.apps"), c.apps.map(function (id) { return appName(id) || id; }).join(", "));
        }
        if (blk) p.appendChild(blk);
        p.appendChild(kit.el("div", "pk-empty", t("sb.claude.limits")));
        p.appendChild(kit.pbtn("pk-open", t("sb.claude.usage"), function () {
          kit.close();
          call(function () { root.open(CLAUDE_USAGE, "_blank", "noopener,noreferrer"); });
        }));
        return true;
      },
      // AI-BAL: one line per service used this month, what a service
      // itself says, the free searches and the own budget; numbers only.
      ai: function (p, kit) {
        var now = Date.now(), a = aiNow(now), q = aiqNow(now);
        if (!a && !q) return false;
        var L = locNow(), money = !strict();
        function line(name, val, frac) {
          var r = kit.el("div", "pk-row pk-st");
          r.style.setProperty("cursor", "default");
          r.appendChild(kit.el("span", "pk-w", name));
          var tv = kit.el("span", "pk-t", val);           // a long value wraps under the name, right-aligned
          tv.style.setProperty("flex", "1 1 55%");
          tv.style.setProperty("text-align", "right");
          tv.style.setProperty("overflow-wrap", "anywhere");
          r.appendChild(tv);
          if (typeof frac === "number") {
            var bar = kit.el("span", "pk-bar"), fill = kit.el("span", "");
            fill.style.setProperty("width", Math.max(2, Math.min(100, Math.round(frac * 100))) + "%");
            bar.appendChild(fill);
            r.appendChild(bar);
          }
          p.appendChild(r);
          return r;
        }
        // AIQ-1: each source's limit, what is left, when it resets, as of when
        if (q) {
          p.appendChild(kit.el("div", "pk-sec", t("aiq.sec")));
          q.pies.forEach(function (x, i) {
            var w = q.views[i];
            var hide = x.none || (x.src === "api" && !money);
            line(w.name, hide ? w.note : [w.big, w.used].filter(Boolean).join(" · "), hide || x.pct === null ? undefined : x.pct);
            var more = [w.reset, w.asOf, hide ? "" : w.note].filter(Boolean).join(" · ");
            if (more) p.appendChild(kit.el("div", "pk-empty", more));
          });
          var busy = q.R.busy();
          var rb = kit.pbtn("pk-open", t(busy ? "aiq.refreshing" : "aiq.refresh"), function () {
            q.R.refresh(true);
            rb.disabled = true;
            rb.textContent = t("aiq.refreshing");
          });
          rb.disabled = busy;
          p.appendChild(rb);
          p.appendChild(kit.pbtn("pk-open", t("aiq.settings"), function () {
            kit.close();
            call(function () { root.__orosOpenAt("settings", { section: "services" }); });
          }));
        }
        if (!a) return true;
        p.appendChild(kit.el("div", "pk-sec", t("sb.ai.title")));
        a.provs.forEach(function (x) {
          var v = t("sb.ai.tok").replace("{n}", compact(x.tok));
          if (money && x.usd) v += " · ≈ " + usdText(x.usd, L) + (x.nx ? "+" : "");
          if (x.ws) v += " · " + t("sb.ai.web").replace("{n}", numText(x.ws, L));
          line(aiName(x.pid), v);
        });
        if (money && a.bal) {
          line(t(a.bal.of ? (a.bal.per === "key" ? "sb.ai.balKey" : "sb.ai.balCred") : "sb.ai.balMonth").replace("{name}", aiName(a.bal.pid)),
               (a.bal.of ? usdText(a.bal.used, L) + " / " + usdText(a.bal.of, L, true) : usdText(a.bal.used, L)) +
               " · " + t("sb.ai.asOf").replace("{at}", whenText(a.bal.at, L)), a.bal.of ? a.bal.used / a.bal.of : undefined);
        }
        if (money && a.cap) line(t("sb.ai.cap"), (a.usd ? "≈ " + usdText(a.usd, L) : usdText(0, L)) + " / " + usdText(a.cap, L, true), a.usd / a.cap);
        if (a.tav) line("Tavily", t("sb.ai.srch").replace("{n}", numText(a.tav, L)).replace("{max}", numText(TAVILY_FREE, L)), a.tav / TAVILY_FREE);
        if (money && (a.usd || a.cap)) p.appendChild(kit.el("div", "pk-empty", t("sb.ai.estNote")));
        p.appendChild(kit.pbtn("pk-open", t("pk.open").replace("{app}", appName("assistant") || "Assistant"), function () { kit.open("assistant"); }));
        return true;
      },
      mail: function (p, kit) {
        if (mailOff()) return false;
        var accts = mailAccounts(mailData());
        if (!accts.length) return false;
        var tabs = kit.el("div", "pk-tabs");
        tabs.setAttribute("role", "group");
        ["unread", "starred"].forEach(function (k) {
          var b = kit.pbtn("pk-tab" + (mailTab === k ? " on" : ""), t("sb.mail." + k), function () {
            mailTab = k; p.textContent = ""; FILL.mail(p, kit);
            var f = p.querySelector(".pk-tab.on"); if (f) f.focus();
          });
          b.setAttribute("aria-pressed", mailTab === k ? "true" : "false");
          tabs.appendChild(b);
        });
        p.appendChild(tabs);
        var box = kit.el("div", "pk-mail");
        box.appendChild(kit.el("div", "pk-empty", t("sb.mail.loading")));
        p.appendChild(box);
        var tab = mailTab;
        mailDb("heads", accts.map(function (a) { return [a.id, a.id + "|INBOX"]; }), function (heads) {
          if (!box.isConnected || tab !== mailTab || mailOff()) return;
          box.textContent = "";
          var rows = mailRows(accts, heads, tab, 8);
          rows.forEach(function (r) {
            // MAIL-ACT (wave 2, 27): Read and Archive hand the message to
            // Mail ({ act }), which does it with its own code and Undo.
            var line = kit.el("div", "pk-row pk-mrow"), what = (r.who ? r.who + ": " : "") + (r.subj || t("sb.mail.nosubj"));
            var mail = function (act) { return function () { kit.close(); call(function () { root.__orosOpenAt("mail", act ? { acct: r.acct, folder: "INBOX", uid: r.uid, act: act } : { acct: r.acct, folder: "INBOX", uid: r.uid }); }); }; };
            var b = kit.pbtn("pk-lnk pk-msg" + (r.seen ? "" : " pk-unread"), null, mail(""), what);
            b.appendChild(kit.el("span", "pk-who", r.who || "—"));
            b.appendChild(kit.el("span", "pk-w", r.subj || t("sb.mail.nosubj")));
            line.appendChild(b);
            var ib = function (ic, k, act) {             // icon buttons: the subject keeps the room on a phone
              var x = kit.pbtn("pk-act pk-ic", null, mail(act), t(k + "L").replace("{m}", what));
              x.title = t(k); x.innerHTML = ic;          // static icon
              line.appendChild(x);
            };
            if (!r.seen) ib(MAIL_IC.read, "sb.mail.read", "read");
            ib(MAIL_IC.archive, "sb.mail.archive", "archive");
            box.appendChild(line);
          });
          if (!rows.length) box.appendChild(kit.el("div", "pk-empty", t(tab === "starred" ? "sb.mail.nostar" : "sb.mail.none")));
        });
        p.appendChild(kit.pbtn("pk-open", t("pk.open").replace("{app}", appName("mail") || "Mail"), function () { kit.open("mail"); }));
        return true;
      },
      screen: function (p, kit) {
        var u = screenUse();
        if (!u || !u.on) return false;
        var h = kit.el("div", "pk-h");
        var tx = kit.el("div");
        tx.appendChild(kit.el("b", null, durOf(u.total, t)));
        tx.appendChild(kit.el("small", null, t("sb.screen.today")));
        h.appendChild(tx);
        p.appendChild(h);
        if (strict()) p.appendChild(kit.el("div", "pk-empty", t("sb.screen.hidden")));
        else {
          var rows = screenRows(u.apps, appLocked, 8);
          rows.forEach(function (r) {
            var b = kit.pbtn("pk-row pk-st", null, function () { kit.open(r.id); }, r.name + ": " + durOf(r.secs, t));
            b.appendChild(kit.el("span", "pk-w", r.name));
            b.appendChild(kit.el("span", "pk-t", durOf(r.secs, t)));
            var bar = kit.el("span", "pk-bar");
            var fill = kit.el("span");
            fill.style.setProperty("width", r.pct + "%");
            bar.appendChild(fill);
            b.appendChild(bar);
            p.appendChild(b);
          });
          if (!rows.length) p.appendChild(kit.el("div", "pk-empty", t("sb.screen.none")));
          var snap = call(function () { return root.orosScreenTime.snapshot(); });
          if (snap && Array.isArray(snap.days)) {
            var by = {}; snap.days.forEach(function (d) { if (d && typeof d.day === "string") by[d.day] = +d.total || 0; });
            var wds = weekDays(ymdOf(new Date()));
            week(p, kit, t("sb.week.screen"), wds.map(function (d) { return by[d] || 0; }), wds, function (v) { return durOf(v, t); });
          }
        }
        p.appendChild(kit.pbtn("pk-open", t("sb.screen.open"), function () { kit.close(); openScreenTime(); }));
        return true;
      }
    };
    // RECENT-1 (wave 2, 21): the five newest files, each opening in Files.
    // PAY-1: the card's data now: Budget's part unless Budget is locked,
    // Billing's unless Billing is locked; nothing under Sensitive work.
    function payNow() {
      if (strict()) return null;
      var raw = null, c = null;
      if (!appLocked("budget")) { try { raw = JSON.parse(localStorage.getItem("oros-budget-data") || "null"); } catch (e) {} }
      if (!appLocked("invoices")) { refreshAgenda("invoices", 7, false); c = ag.invoices; }
      return call(function () { return payCard(raw, ymdOf(new Date()), root.OrosBudgetPlan || null, c && c.rows); }) || null;
    }
    FILL.pay = function (p, kit) {
      var pc = payNow();
      if (!pc) return false;
      var L = locNow(), H = root.orosToday, today = ymdOf(new Date());
      p.appendChild(kit.el("div", "pk-sec", t("sb.pay.title")));
      pc.items.slice(0, 7).forEach(function (i) {
        var row = kit.el("div", "pk-row pk-st");
        var go = kit.pbtn("pk-lnk", null, function () {
          kit.close();
          if (i.src === "sub") call(function () { root.__orosOpenAt("budget", { sub: i.id }); });
          else if (H && H.open && i.row.target) call(function () { H.open("invoices", i.row.target); });
          else api.host().open("invoices");
        }, i.title || t("sb.bill.unnamed"));
        go.appendChild(kit.el("span", "pk-w", (i.title || t("sb.bill.unnamed")) + " · " + (i.src === "sub" ? api.money(i.a, i.cur, L) : (i.text || appName("invoices")))));
        var when = i.days < 0 ? t("sb.ag.late") : i.days === 0 ? t("sb.ag.today") : i.days === 1 ? t("sb.trip.tomorrow") : t("sb.trip.in").replace("{n}", i.days);
        go.appendChild(kit.el("span", "pk-t" + (i.days < 0 ? " pk-late" : ""), when));
        row.appendChild(go);
        p.appendChild(row);
      });
      if (pc.items.length > 7) p.appendChild(kit.el("div", "pk-empty", t("sb.list.more").replace("{n}", pc.items.length - 7).trim()));
      if (pc.sum) p.appendChild(kit.el("div", "pk-row", t("sb.pay.subs").replace("{a}", api.money(pc.sum.a, pc.sum.cur, L))));
      var srcs = {};
      pc.items.forEach(function (i) { srcs[i.src] = 1; });
      if (srcs.sub) p.appendChild(kit.pbtn("pk-open", t("pk.open").replace("{app}", appName("budget") || "Budget"), function () { kit.open("budget"); }));
      if (srcs.bill) p.appendChild(kit.pbtn("pk-open", t("pk.open").replace("{app}", appName("invoices") || "Billing"), function () { kit.open("invoices"); }));
      return true;
    };
    FILL.recent = function (p, kit) {
      if (strict() || appLocked("files")) return false;
      var raw = null;
      try { raw = localStorage.getItem("oros-files-recents"); } catch (e) {}
      var l = recentFiles(raw, 5);
      if (!l.length) return false;
      var L = locNow(), today = ymdOf(new Date());
      p.appendChild(kit.el("div", "pk-sec", t("sb.k.recent")));
      l.forEach(function (f) {
        var r = kit.pbtn("pk-row pk-st", null, function () { kit.close(); call(function () { root.__orosOpenAt("files", { path: f.path }); }); }, f.name);
        r.appendChild(kit.el("span", "pk-w", f.name));
        var when = "";
        try { var d = new Date(f.at); when = ymdOf(d) === today ? d.toLocaleTimeString(L, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : d.toLocaleDateString(L, { day: "numeric", month: "short" }); } catch (e) {}
        if (f.at) r.appendChild(kit.el("span", "pk-t", when));
        p.appendChild(r);
      });
      p.appendChild(kit.pbtn("pk-open", t("sb.recent.all"), function () { kit.close(); call(function () { root.__orosOpenAt("files", { view: "recent" }); }); }));
      return true;
    };
    // BABY-SB (wave 2, 18): each child's last feed and sleep, and the quick
    // buttons, which Baby runs with its own dialog or Undo ({ kid, quick }).
    // A tap on the card only (Baby is personal: never words in the bar).
    var bc = { busy: false };
    FILL.baby = function (p, kit) {
      if (strict() || appLocked("baby")) return false;
      var C = root.orosBabyCore;
      if (!C) {
        if (!bc.busy && typeof api.script === "function") { bc.busy = true; api.script("baby/core.js", function () { bc.busy = false; if (p.isConnected) { p.textContent = ""; if (!FILL.baby(p, kit)) kit.close(); } }, function () { bc.busy = false; }); }
        p.appendChild(kit.el("div", "pk-empty", t("sb.mail.loading")));
        return true;
      }
      var data = null;
      try { data = C.parse(localStorage.getItem(C.STORAGE_KEY)); } catch (e) {}
      var kids = babyNow(data, C, Date.now());
      if (!kids.length) return false;
      var ago = function (ms) { return durOf(Math.round(ms / 1000), t); };
      kids.forEach(function (k) {
        p.appendChild(kit.el("div", "pk-sec", k.name));
        var r1 = kit.el("div", "pk-row pk-st");
        r1.appendChild(kit.el("span", "pk-w", t("sb.baby.feed")));
        r1.appendChild(kit.el("span", "pk-t", k.feeding ? t("sb.baby.feeding") : k.feedAgo !== null ? t("sb.baby.ago").replace("{d}", ago(k.feedAgo)) : "–"));
        p.appendChild(r1);
        var r2 = kit.el("div", "pk-row pk-st");
        r2.appendChild(kit.el("span", "pk-w", t(k.asleep ? "sb.baby.asleep" : "sb.baby.awake")));
        r2.appendChild(kit.el("span", "pk-t", k.asleep ? ago(k.sleepFor) : k.awakeFor !== null ? ago(k.awakeFor) : "–"));
        p.appendChild(r2);
        var row = kit.el("div", "pk-btns");
        var go = function (q) { return function () { kit.close(); call(function () { root.__orosOpenAt("baby", { kid: k.kid, quick: q }); }); }; };
        if (!k.feeding) row.appendChild(kit.pbtn("pk-act", t("sb.baby.qFeed"), go("feed")));
        row.appendChild(kit.pbtn("pk-act", t("sb.baby.qBottle"), go("bottle")));
        row.appendChild(kit.pbtn("pk-act", t(k.asleep ? "sb.baby.qWake" : "sb.baby.qSleep"), go("sleep")));
        row.appendChild(kit.pbtn("pk-act", t("sb.baby.qDiaper"), go("diaper")));
        p.appendChild(row);
      });
      p.appendChild(kit.pbtn("pk-open", t("pk.open").replace("{app}", appName("baby") || "Baby"), function () { kit.open("baby"); }));
      return true;
    };
    // ROOM-SB (wave 2, 28): the free space, how full orOS's shared app
    // space is, the apps that take most of it, and Settings › Device
    // (space per app, where caches and copies are cleared).
    var dc = { busy: false };
    function roomEntries() {
      var out = [];
      try {
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          if (k !== null) out.push({ key: k, len: (localStorage.getItem(k) || "").length });
        }
      } catch (e) { out = []; }
      return out;
    }
    FILL.storage = function (p, kit) {
      var st = STATE.storage(Date.now());
      if (!st) return false;
      p.appendChild(kit.el("div", "pk-sec", t("sb.k.storage")));
      var r0 = kit.el("div", "pk-row pk-st");
      r0.appendChild(kit.el("span", "pk-w", st.tip));
      p.appendChild(r0);
      // measured now (lengths only), never orosRoomCheck: no notice, no clean-up from here
      var ents = roomEntries(), lim = root.__orosRoom && root.__orosRoom.limit > 0 ? root.__orosRoom.limit : 5242880;
      var used = ents.reduce(function (a, e) { return a + e.key.length + e.len; }, 0);
      var room = ents.length ? { limit: lim, pct: Math.min(100, Math.round(used / lim * 1000) / 10) } : null;
      if (room) {
        var L = locNow();
        var r = kit.el("div", "pk-row pk-st");
        r.appendChild(kit.el("span", "pk-w", t("sb.room.title")));
        r.appendChild(kit.el("span", "pk-t" + (room.pct >= 80 ? " pk-late" : ""), (call(function () { return room.pct.toLocaleString(L, { maximumFractionDigits: 0 }); }) || String(Math.round(room.pct))) + " %"));
        var bar = kit.el("span", "pk-bar"), fill = kit.el("span", "");
        fill.style.width = Math.min(100, Math.max(2, room.pct)) + "%";
        bar.appendChild(fill); r.appendChild(bar);
        p.appendChild(r);
        var core = root.DeviceCore;
        if (!core && !dc.busy && typeof api.script === "function") { dc.busy = true; api.script("device/core.js", function () { dc.busy = false; if (p.isConnected) { p.textContent = ""; FILL.storage(p, kit); } }, function () { dc.busy = false; }); }
        var slices = null;
        try { slices = JSON.parse(localStorage.getItem("oros-slices") || "null"); } catch (e) {}
        var ids = call(function () { return api.host().appIds(); }) || [];
        var rows = roomRows(ents, core, ids, slices, room.limit, 5);
        if (rows.length) {
          p.appendChild(kit.el("div", "pk-sec", t("sb.room.most")));
          rows.forEach(function (x) {
            var name = x.owner === "_shell" ? "orOS" : x.owner === "_pet" ? t("sb.room.pet") : (appName(x.owner) || x.owner);
            var rr = kit.el("div", "pk-row pk-st");
            rr.appendChild(kit.el("span", "pk-w", name));
            rr.appendChild(kit.el("span", "pk-t", bytesOf(x.bytes, L) + " · " + (call(function () { return x.pct.toLocaleString(L, { maximumFractionDigits: 1 }); }) || x.pct) + " %"));
            p.appendChild(rr);
          });
        }
      }
      p.appendChild(kit.pbtn("pk-open", t("sb.room.manage"), function () { kit.close(); call(function () { root.__orosOpenAt("settings", { section: "device" }); }); }));
      return true;
    };
    // PEEK-AG (wave 2): a card of other apps' Today rows opens the rows it
    // stands for (at most 6): a tap opens one, `Done` hands a task to its
    // app (orosToday.done: the app ticks it with its own code, as from
    // Today), and a birthday of today offers `Send wishes` (WISH-1).
    function agWhen(r, today) {
      if (!YMD.test(r.due || "")) return r.time || "";
      var d = dayGap(today, r.due);
      if (d < 0) return t("sb.ag.late");
      var w = d === 0 ? (r.time || t("sb.ag.today")) : d === 1 ? t("sb.trip.tomorrow") : t("sb.trip.in").replace("{n}", d);
      return d > 0 && r.time ? w + " " + r.time : w;
    }
    function touchy() { return !!call(function () { return root.matchMedia("(pointer: coarse)").matches; }); }
    function sendWish(w) {
      var body = t(w.type === "birthday" ? "sb.wish.bday" : "sb.wish.anniv");
      body = w.name ? body.replace("{name}", w.name) : body.replace(/,?\s*\{name\}/, "");
      var subject = t(w.type === "birthday" ? "sb.wish.bdayS" : "sb.wish.annivS");
      var md = null;
      try { md = JSON.parse(localStorage.getItem("oros-mail-data") || "null"); } catch (e) {}
      var touch = touchy();
      // orOS Mail with an account: write there (as Contacts does), unless
      // a touch screen with a phone number, where a text message fits.
      if (w.email && md && Array.isArray(md.accounts) && md.accounts.length && !(touch && w.phone) && typeof root.__orosOpenAt === "function" && !appLocked("mail")) {
        call(function () { root.__orosOpenAt("mail", { compose: { to: w.email, subject: subject, body: body } }); });
        return;
      }
      var href = wishHref(w, body, subject, touch);
      if (href && typeof root.__orosExtOpen === "function") call(function () { root.__orosExtOpen(href); });
    }
    function agendaFill(kind, p, kit) {
      var app = AGENDA[kind][0], c = ag[app];
      if (!c || !c.rows || appLocked(app)) return false;
      var today = ymdOf(new Date()), rows = agendaRows(kind, c.rows, today);
      if (!rows.length) return false;
      var H = root.orosToday, cd = null;
      if (kind === "bday") { try { cd = JSON.parse(localStorage.getItem("oros-contacts-data") || "null"); } catch (e) {} }
      p.appendChild(kit.el("div", "pk-sec", t("sb.k." + kind)));
      rows.slice(0, 6).forEach(function (r) {
        var row = kit.el("div", "pk-row pk-st");
        var go = kit.pbtn("pk-lnk", null, function () { kit.close(); opener(kind, r)(); }, r.title);
        go.appendChild(kit.el("span", "pk-w", r.title));
        var when = agWhen(r, today);
        if (when) go.appendChild(kit.el("span", "pk-t" + (when === t("sb.ag.late") ? " pk-late" : ""), when));
        row.appendChild(go);
        if (r.done && H && typeof H.done === "function" && r.kind === "task") {
          row.appendChild(kit.pbtn("pk-act", t("sb.ag.done"), function () {
            kit.close();
            call(function () { H.done(app, r.done); });
            agendaStale();
          }, t("sb.ag.doneL").replace("{t}", r.title)));
        }
        var w = cd ? wishOf(cd, r, today) : null;
        if (w) row.appendChild(kit.pbtn("pk-act", t("sb.wish.send"), function () { kit.close(); sendWish(w); }, t("sb.wish.sendL").replace("{name}", w.name || r.title)));
        p.appendChild(row);
      });
      if (rows.length > 6) p.appendChild(kit.el("div", "pk-empty", t("sb.list.more").replace("{n}", rows.length - 6).trim()));
      p.appendChild(kit.pbtn("pk-open", t("pk.open").replace("{app}", appName(app) || app), function () { kit.open(app); }));
      return true;
    }
    Object.keys(AG_PEEK).forEach(function (k) { FILL[k] = function (p, kit) { return agendaFill(k, p, kit); }; });
    // AI-BAL helpers
    function locNow() { return call(function () { return root.orosI18n.locale(api.host().lang ? api.host().lang() : "en"); }) || undefined; }
    function numText(x, L) { return call(function () { return x.toLocaleString(L); }) || String(x); }
    function whenText(ms, L) {
      return call(function () { return new Date(ms).toLocaleString(L, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }) || "";
    }
    // NOAI-2: with «No AI» (shell.js orosNoAI) no AI or Claude card in the bar.
    function noAI() { var N = root.orosNoAI; return !!call(function () { return N && N.on(); }); }
    call(function () { root.addEventListener("oros-noai", function () { api.repaint(["ai", "claude"]); }); });
    function aiNow(now) {
      if (noAI() || appLocked("assistant")) return null;            // nothing while the Assistant is locked or hidden
      var prefs = null;
      try { prefs = JSON.parse(localStorage.getItem("oros-assistant-prefs") || "null"); } catch (e) {}
      return aiSummary(prefs, ymdOf(new Date(now)).slice(0, 7), now);
    }
    // AIQ-1: the four limits (aiquota.js, loaded once from the precache;
    // its changes repaint the card). → { pies, views, tight } | null
    var aiqSt = { busy: false, hooked: false };
    function aiqNow(now) {
      if (noAI()) return null;
      var Q = root.orosAIQuota;
      if (!Q) {
        if (!aiqSt.busy && typeof api.script === "function") {
          aiqSt.busy = true;
          api.script("aiquota.js", function () { aiqSt.busy = false; api.repaint(["ai"]); }, function () { aiqSt.busy = false; });
        }
        return null;
      }
      var R = call(function () { return Q.get(); });
      if (!R) return null;
      if (!aiqSt.hooked) { aiqSt.hooked = true; R.on(function () { api.repaint(["ai"]); }); }
      var L = locNow(), st = strict();
      var pies = R.pies();
      var views = pies.map(function (p) { return Q.view(p, t, now, { loc: L, strict: st, money: function (v) { return usdText(v, L); } }); });
      var tight = Q.tightest(pies.filter(function (p) { return !(st && p.src === "api"); }));
      return { Q: Q, R: R, pies: pies, views: views, tight: tight, L: L };
    }
    // NEWCARDS-1: sync events since the bar loaded, and the cloud's space
    // asked at most every 30 minutes (never on a metered phone's every tick).
    var cloudSt = { failAt: 0, okAt: 0, dirtySince: 0, space: null, spaceAt: 0, hooked: false, busy: false };
    function hookCloud(S) {
      if (cloudSt.hooked || !S || typeof S.onAutoSync !== "function") return;
      cloudSt.hooked = true;
      call(function () {
        S.onAutoSync(function (kind) {
          if (kind === "fail") cloudSt.failAt = Date.now();
          else if (kind !== "start") cloudSt.okAt = Date.now();
          api.repaint(["cloud"]);
        });
        if (typeof S.onHeld === "function") S.onHeld(function () { api.repaint(["cloud"]); });
      });
    }
    function spaceOf(S) {
      if (cloudSt.busy || Date.now() - cloudSt.spaceAt < 1800000 || typeof S.cloudSpace !== "function") return;
      cloudSt.busy = true; cloudSt.spaceAt = Date.now();
      var pr = call(function () { return S.cloudSpace(); });
      if (!pr || typeof pr.then !== "function") { cloudSt.busy = false; return; }
      pr.then(function (sp) { cloudSt.busy = false; cloudSt.space = sp && sp.allocated > 0 ? { used: +sp.used || 0, allocated: +sp.allocated } : null; api.repaint(["cloud"]); },
              function () { cloudSt.busy = false; });
    }
    function claudeNow() {
      if (noAI()) return null;
      var read = function (k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
      var G = root.orosGate, d = new Date();
      var w = call(function () { return G.waiting().length; }) || 0;
      return claudeSummary(read("oros-gate"), read("oros-gate-log"), read("oros-gate-changes"), w,
        new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), d.getTime());
    }
    function budYm() { return ymdOf(new Date()).slice(0, 7); }
    function budNow() {
      if (strict() || appLocked("budget")) return null;
      var raw = null;
      try { raw = JSON.parse(localStorage.getItem("oros-budget-data") || "null"); } catch (e) {}
      var today = ymdOf(new Date());
      return budgetCard(raw, today.slice(0, 7), today, root.OrosBudgetPlan || null);
    }
    var gateHooked = false;
    var STATE = {
      // BUD-CARD: the balance where there are accounts, else the month's
      // net; income and expenses beside it. Hidden under Sensitive work.
      budget: function () {
        var b = budNow();
        if (!b) return null;
        var L = locNow(), short = function (c) { return api.money(c, b.cur, L); };
        var v = b.bal !== null ? short(b.bal) : (b.net > 0 ? "+" : "") + short(b.net);
        var l = "+" + short(b.inc) + " −" + short(b.out);
        var tip = t("sb.bud.tip").replace("{i}", short(b.inc)).replace("{o}", short(b.out)).replace("{n}", (b.net > 0 ? "+" : "") + short(b.net)) +
          (b.bal !== null ? " · " + t("sb.bud.balTip").replace("{b}", short(b.bal)) : "") + " · " + (appName("budget") || "Budget");
        // LIMIT-NOTE: one notice a day while the balance is below zero (no amount in it)
        var n = b.bal !== null && b.bal < 0 ? { key: "bud-neg-" + ymdOf(new Date()), title: t("sb.note.budNeg"), body: t("sb.note.budNegB"), link: "budget:all" } : null;
        return { v: v, l: l, cls: b.bal !== null ? (b.bal < 0 ? "sb-soon" : "") : (b.net < 0 ? "sb-soon" : ""), tip: tip, n: n,
                 go: function () { if (!api.peek || !api.peek("budget")) api.host().open("budget"); } };
      },
      // CLAUDE-CARD: approvals waiting first (accent), else today's requests.
      claude: function () {
        if (!gateHooked && root.orosGate && typeof root.orosGate.onChange === "function") {
          gateHooked = true;
          call(function () { root.orosGate.onChange(function () { api.repaint(["claude"]); }); });
        }
        var c = claudeNow();
        if (!c) return null;
        var L = locNow(), go = function () { if (!api.peek || !api.peek("claude")) call(function () { root.__orosOpenAt("settings", { section: "services", item: c.wait ? "gate-wait" : "gate" }); }); };
        var tip = t("sb.claude.tip").replace("{n}", numText(c.calls, L)).replace("{c}", numText(c.changes, L)).replace("{w}", numText(c.wait, L));
        if (c.wait) return { v: numText(c.wait, L), l: t(c.wait === 1 ? "sb.claude.wait1" : "sb.claude.waitN"), cls: "sb-now", u: 1, tip: tip, go: go };
        // CLAUDE-W: the pause shows, so a forgotten pause is not missed
        if (c.paused) return { v: t("sb.claude.pausedV"), l: t("sb.claude.paused"), cls: "sb-soon", tip: t("sb.claude.paused") + " · " + tip, go: go };
        if (!c.calls) return { v: numText(c.changes, L), l: t("sb.claude.chg"), tip: tip, go: go };
        return { v: numText(c.calls, L), l: t("sb.claude.label"), tip: tip, go: go };
      },
      // AI-BAL: "$3.20/$10" where the service says it, "≈ $4.10/$20" from
      // Claude's list prices against the own budget, else tokens; money
      // hides under Sensitive work (tokens then).
      ai: function (now) {
        // AIQ-1: the source with the least left, by name, and when it resets
        var q = aiqNow(now);
        if (q && q.tight) {
          var tp = q.tight, tv = q.views[q.pies.indexOf(tp)], lv = q.Q.level(tp);
          var until = tp.resetAt > now ? q.Q.untilText(tp.resetAt - now, t) : "";
          var tips = q.pies.map(function (p, i) {
            var w = q.views[i];
            return w.name + ": " + ([w.big, w.used, w.reset].filter(Boolean).join(", ") || w.note);
          });
          var nk = lv ? { key: "aiq-" + tp.src + "-" + (lv === "over" ? 100 : 80) + "-" + (tp.resetAt || ymdOf(new Date(now))),
                          title: t(lv === "over" ? "aiq.noteOver" : "aiq.noteNear").replace("{name}", tv.name),
                          body: [tv.big, tv.reset].filter(Boolean).join(" · ") } : null;
          return { v: t("aiq.short." + tp.src) + " " + tp.left + "%", l: until ? t("aiq.chip").replace("{d}", until) : t("aiq.chip0"),
                   cls: lv === "over" ? "sb-now" : (lv === "near" ? "sb-soon" : ""), u: lv === "over" ? 1 : 0, tip: tips.join(" · "), n: nk,
                   go: function () { if (!api.peek || !api.peek("ai")) call(function () { root.__orosOpenAt("settings", { section: "services" }); }); } };
        }
        var a = aiNow(now);
        if (!a) return null;
        var L = locNow(), money = !strict(), v = a.v, val, lab;
        if (!money && (v === "bal" || v === "usd")) v = a.tok ? "tok" : (a.tav ? "tav" : "");
        if (v === "bal") {
          val = a.bal.of ? usdText(a.bal.used, L) + "/" + usdText(a.bal.of, L, true) : usdText(a.bal.used, L);
          lab = aiName(a.bal.pid);
        } else if (v === "usd") {
          val = "≈" + usdText(a.usd, L) + (a.cap ? "/" + usdText(a.cap, L, true) : "");
          lab = a.provs.length === 1 ? aiName(a.provs[0].pid) : t("sb.ai.est");
        } else if (v === "tok") {
          val = compact(a.tok);
          lab = t("sb.ai.label");
        } else if (v === "tav") {
          val = numText(a.tav, L) + "/" + numText(TAVILY_FREE, L);
          lab = t("sb.ai.searches");
        } else return null;
        if (a.near && a.tav >= TAVILY_FREE * 0.8 && v !== "tav") lab = t("sb.ai.near").replace("{n}", numText(a.tav, L)).replace("{max}", numText(TAVILY_FREE, L));
        var tip = t("sb.ai.tip").replace("{app}", appName("assistant") || "Assistant").replace("{n}", numText(a.tok, L)) +
          (a.ws ? " · " + t("sb.ai.web").replace("{n}", numText(a.ws, L)) : "") +
          (a.tav ? " · " + t("sb.ai.srch").replace("{n}", numText(a.tav, L)).replace("{max}", numText(TAVILY_FREE, L)) : "") +
          (money && a.usd ? " · " + t("sb.ai.estTip").replace("{usd}", usdText(a.usd, L)) : "");
        // LIMIT-NOTE (v1.15.0): one notice a month at 80 % and one at 100 %
        var mk = ymdOf(new Date(now)).slice(0, 7);
        var n = a.over || a.near ? { key: "ai" + (a.over ? 100 : 80) + "-" + mk, title: t(a.over ? "sb.note.aiOver" : "sb.note.aiNear"),
                                     body: (lab ? lab + ": " : "") + val } : null;
        return { v: val, l: lab, cls: a.over && money ? "sb-now" : (a.near ? "sb-soon" : ""), u: a.over ? 1 : 0, tip: tip, n: n,
                 go: function () { if (!api.peek || !api.peek("ai")) api.host().open("assistant"); } };
      },
      bday: function (now) { return nextCard("bday", now); },
      crm: function (now) { return strict() ? null : nextCard("crm", now); },
      shop: function (now) { return strict() ? null : nextCard("shop", now); },
      forms: function (now) { return nextCard("forms", now); },
      pets: function (now) { return nextCard("pets", now); },
      garage: function (now) { return nextCard("garage", now); },
      letters: function (now) { return nextCard("letters", now); },
      publish: function (now) { return nextCard("publish", now); },
      // RECENT-1: the newest file you worked on in Files (7 days); names
      // hide under Sensitive work and while Files is locked.
      recent: function (now) {
        if (strict() || appLocked("files")) return null;
        var raw = null;
        try { raw = localStorage.getItem("oros-files-recents"); } catch (e) {}
        var l = recentFiles(raw, 5).filter(function (f) { return now - f.at < 7 * 86400000; });
        if (!l.length) return null;
        return { v: l[0].name.slice(0, 40), l: "", cls: "sb-txt", tip: t("sb.recent.tip").replace("{f}", l[0].name.slice(0, 80)) + " · " + (appName("files") || "Files"),
                 go: function () { if (!api.peek || !api.peek("recent")) call(function () { root.__orosOpenAt("files", { path: l[0].path }); }); } };
      },
      // BABY-SB: with nothing due today, the time since the last feed (a
      // number, never a name or a word of Baby's), so the panel is a tap away.
      baby: function (now) {
        var c = nextCard("baby", now);
        if (c || strict() || appLocked("baby")) return c;
        var C = root.orosBabyCore;
        if (!C) { if (!bc.busy && typeof api.script === "function") { bc.busy = true; api.script("baby/core.js", function () { bc.busy = false; api.repaint(["baby"]); }, function () { bc.busy = false; }); } return null; }
        var data = null;
        try { data = C.parse(localStorage.getItem(C.STORAGE_KEY)); } catch (e) {}
        var k = babyNow(data, C, now)[0];
        if (!k) return null;
        var v = k.feeding ? t("sb.baby.feeding") : k.feedAgo !== null ? durOf(Math.round(k.feedAgo / 60000) * 60, t) : "–";
        return { v: v, l: k.feeding ? "" : t("sb.baby.since"), cls: "",
                 tip: t("sb.baby.feed") + ": " + (k.feeding || k.feedAgo === null ? v : t("sb.baby.ago").replace("{d}", v)) + " · " + appName("baby"),
                 go: function () { if (!api.peek || !api.peek("baby")) api.host().open("baby"); } };
      },
      health: function (now) { return nextCard("health", now); },
      cycle: function (now) { return nextCard("cycle", now); },
      habits: function (now) { return countCard("habits", now); },
      plants: function (now) { return countCard("plants", now); },
      chores: function (now) { return countCard("chores", now); },
      kanban: function (now) { return countCard("kanban", now); },
      invoices: function (now) { return strict() ? null : countCard("invoices", now); },
      trip: function (now) {
        var c = cardOf("trip", now);
        if (!c) return null;
        var when = c.days <= 0 ? t("sb.trip.today") : (c.days === 1 ? t("sb.trip.tomorrow") : t("sb.trip.in").replace("{n}", c.days));
        var name = strict() ? t("sb.event.hidden") : c.row.title;
        return { v: when, l: name, cls: c.days <= 0 ? "sb-now" : (c.days === 1 ? "sb-soon" : ""),
                 tip: t("sb.trip.tip").replace("{t}", name).replace("{w}", when).replace("{app}", appName("travel")), go: opener("trip", c.row) };
      },
      meal: function (now) { return strict() ? null : lineCard("meal", now); },
      reading: function (now) { return strict() ? null : lineCard("reading", now); },
      // MAILCARD-1: a count only (never a sender or a subject in the bar).
      mail: function () {
        if (mailOff()) return null;
        mailRefresh();
        var n = mailFolders ? mailUnread(mailAccounts(mailData()), mailFolders) : 0;
        if (!n) return null;
        var v = n > 999 ? "999+" : String(n);
        return { v: v, l: t(n === 1 ? "sb.mail.one" : "sb.mail.label"), tip: t("sb.mail.tip").replace("{n}", v).replace("{app}", appName("mail") || "Mail"),
                 go: function () { if (!api.peek || !api.peek("mail")) api.host().open("mail"); } };
      },
      // RATES-1: hidden under Sensitive work, like the money cards.
      rates: function () {
        if (strict()) return null;
        var read = function (k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
        var r = ratePair(read("oros-units-rates"), read("oros-units-prefs"));
        if (!r) return null;
        var loc = call(function () { return root.orosI18n.locale(api.host().lang ? api.host().lang() : "en"); }) || undefined;
        var v = rateText(r.v, loc), app = appName("units") || appName("calculator");
        return { v: v, l: r.f + " → " + r.t,
                 tip: t("sb.rates.tip").replace("{f}", r.f).replace("{v}", v).replace("{t}", r.t).replace("{d}", r.date || "—").replace("{app}", app),
                 go: function () { call(function () { root.__orosOpenAt("units", { cat: "currency", from: r.f, to: r.t, value: 1 }); }); } };
      },
      // STORE-1: free space; the warning colour under 10 %.
      storage: function () {
        var attr = call(function () { return root.document.documentElement.getAttribute("data-oros-sys-disk"); });
        var s = storageOf(attr, attr ? null : estimate());
        if (!s) return null;
        var loc = call(function () { return root.orosI18n.locale(api.host().lang ? api.host().lang() : "en"); }) || undefined;
        var f = bytesOf(s.free, loc), tot = bytesOf(s.total, loc);
        var pct = call(function () { return s.pct.toLocaleString(loc, { maximumFractionDigits: 0 }); }) || String(Math.round(s.pct));
        return { v: f, l: t(s.low ? "sb.storage.low" : "sb.storage.label"), cls: s.low ? "sb-soon" : "",
                 tip: t(s.host ? "sb.storage.tip.disk" : "sb.storage.tip").replace("{f}", f).replace("{t}", tot).replace("{p}", pct),
                 go: function () { if (!api.peek || !api.peek("storage")) call(function () { root.__orosOpenAt("settings", { section: "system", item: "about-device" }); }); } };
      },
      // NEWCARDS-1: the next alarm (24 h), the next bill (14 days), sync trouble.
      alarm: function (now) {
        var read = function (k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
        var pm = read("oros-time-pmrun");
        var a = alarmCard(read("oros-alarms"), now, pm && typeof pm.end === "number" ? pm.end : null);
        if (!a) return null;
        var L = locNow(), hm = "";
        try { hm = new Date(a.at).toLocaleTimeString(L, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); } catch (e) { hm = ymdOf(new Date(a.at)); }
        var mins = Math.round((a.at - now) / 60000), inTxt = mins < 60 ? t("sb.alarm.inM").replace("{n}", mins) : t("sb.alarm.inH").replace("{n}", Math.round(mins / 60));
        return { v: hm, l: a.label || inTxt, cls: mins <= 10 ? "sb-soon" : "",
                 tip: t("sb.alarm.tip").replace("{t}", hm).replace("{w}", inTxt) + (a.label ? " · " + a.label : "") + " · " + (appName("time") || "Time"),
                 go: function () { if (!api.peek || !api.peek("alarm")) openAlarms(); } };
      },
      bill: function () {
        if (strict() || appLocked("budget")) return null;
        var raw = null;
        try { raw = JSON.parse(localStorage.getItem("oros-budget-data") || "null"); } catch (e) {}
        var b = billCard(raw, ymdOf(new Date()), root.OrosBudgetPlan || null);
        if (!b) return null;
        var L = locNow(), amt = api.money(b.a, b.cur, L);
        var when = b.days === 0 ? t("sb.trip.today") : (b.days === 1 ? t("sb.trip.tomorrow") : t("sb.trip.in").replace("{n}", b.days));
        var name = b.n || t("sb.bill.unnamed");
        return { v: when, l: name + " · " + amt + (b.more ? " +" + b.more : ""), cls: b.days <= 1 ? "sb-soon" : "",
                 tip: t("sb.bill.tip").replace("{n}", name).replace("{a}", amt).replace("{w}", when) + (b.more ? " · " + t("sb.bill.more").replace("{n}", b.more) : "") + " · " + (appName("budget") || "Budget"),
                 go: function () { call(function () { root.__orosOpenAt("budget", { sub: b.id }); }); } };
      },
      // PAY-1: what to pay in 7 days; a money card (Sensitive work hides it).
      pay: function () {
        var p = payNow();
        if (!p) return null;
        var L = locNow(), n = numText(p.n, L);
        var tip = t("sb.pay.tip").replace("{n}", n) + (p.late ? " · " + t("sb.pay.lateN").replace("{n}", numText(p.late, L)) : "") +
                  (p.sum ? " · " + t("sb.pay.subs").replace("{a}", api.money(p.sum.a, p.sum.cur, L)) : "");
        return { v: n, l: t(p.late ? "sb.pay.late" : "sb.pay.label"), cls: p.late ? "sb-now" : (p.items[0].days <= 1 ? "sb-soon" : ""), tip: tip,
                 go: function () { if (!api.peek || !api.peek("pay")) api.host().open(p.items[0].src === "bill" ? "invoices" : "budget"); } };
      },
      feeds: function () {
        if (appLocked("feeds")) return null;
        var f = feedsNow();
        if (!f) return null;
        var L = locNow(), n = numText(f.n, L);
        return { v: n, l: t(f.n === 1 ? "sb.feeds.one" : "sb.feeds.label"), tip: t("sb.feeds.tip").replace("{n}", n) + " · " + (appName("feeds") || "Reader"),
                 go: function () { if (!api.peek || !api.peek("feeds")) api.host().open("feeds"); } };
      },
      cloud: function (now) {
        var S = root.orosSync;
        var on = !!call(function () { return S.isConnected(); });
        if (!on) return null;
        hookCloud(S);
        var dirty = !!call(function () { return S.isDirty(); });
        if (dirty && !cloudSt.dirtySince) cloudSt.dirtySince = now;
        if (!dirty) cloudSt.dirtySince = 0;
        spaceOf(S);
        var c = cloudCard({ on: on, held: (call(function () { return S.heldSlices().length; }) || 0), failAt: cloudSt.failAt, okAt: cloudSt.okAt,
                            dirtySince: cloudSt.dirtySince, space: cloudSt.space, now: now });
        if (!c) return null;
        var L = locNow(), v, lab = t("sb.cloud." + c.why);
        if (c.why === "held") v = numText(c.n, L);
        else if (c.why === "dirty") v = c.n >= 60 ? t("sb.cloud.hrs").replace("{n}", Math.round(c.n / 60)) : t("sb.cloud.mins").replace("{n}", c.n);
        else if (c.why === "full") v = c.pct + " %";
        else v = "!";
        return { v: v, l: lab, cls: c.why === "fail" || c.why === "held" ? "sb-now" : "sb-soon", u: c.why === "held" ? 1 : 0,
                 tip: t("sb.cloud.tip." + c.why).replace("{n}", c.n).replace("{p}", c.pct === null ? "" : c.pct),
                 go: function () { call(function () { root.__orosOpenAt("settings", { section: "sync" }); }); } };
      },
      // STC-1: only while Screen time is on and today has a minute.
      screen: function () {
        var u = screenUse();
        if (!u || !u.on || u.total < 60) return null;
        var d = durOf(u.total, t);
        return { v: d, l: t("sb.screen.label"), tip: t("sb.screen.tip").replace("{d}", d),
                 go: function () { if (!api.peek || !api.peek("screen")) openScreenTime(); } };
      },
      timer: function (now) {
        var c = cardOf("timer", now), run = c ? timerRun() : null;
        if (!c || (root.orosTimesheetCore && !run)) return null;   // stopped since the last read
        var left = run ? clock(Math.max(0, now - run.s)) : c.row.title;
        var p = c.row.text || "";
        return { v: left, l: p, cls: "sb-soon",
                 tip: t("sb.timer.tip").replace("{r}", left).replace("{p}", p || "—").replace("{app}", appName("timesheet")), go: opener("timer", c.row) };
      }
    };
    return {
      state: function (kind, now) { return STATE[kind] ? STATE[kind](now) : null; },
      icon: function (kind) { return IC[kind] || ""; },
      stale: agendaStale,
      canPeek: function (kind) { return !!PEEKS[kind] && !!STATE[kind] && !!STATE[kind](Date.now()); },
      fill: function (kind, panel, kit) { if (kind === "alarm") skipped = []; return FILL[kind] ? FILL[kind](panel, kit) : false; }
    };
  }

  var EXP = { VER: "1.1.0", AGENDA: AGENDA, OWN: OWN, KINDS: Object.keys(AGENDA).concat(Object.keys(OWN)), agendaCard: agendaCard, agendaRows: agendaRows, wishOf: wishOf, wishHref: wishHref, roomRows: roomRows, babyNow: babyNow, recentFiles: recentFiles, AG_PEEK: AG_PEEK, dayGap: dayGap,
              durOf: durOf, screenRows: screenRows, storageOf: storageOf, bytesOf: bytesOf, LOW_PCT: LOW_PCT,
              ratePair: ratePair, rateText: rateText, aiSummary: aiSummary, budgetCard: budgetCard, weekDays: weekDays, alarmCard: alarmCard, alarmsAhead: alarmsAhead, billCard: billCard, payCard: payCard, PAY_DAYS: PAY_DAYS, cloudCard: cloudCard, feedsCard: feedsCard, claudeSummary: claudeSummary, CLAUDE_USAGE: CLAUDE_USAGE, compact: compact, usdText: usdText, aiName: aiName, TAVILY_FREE: TAVILY_FREE, mailAccounts: mailAccounts, mailUnread: mailUnread, mailRows: mailRows, make: make };
  if (typeof module !== "undefined" && module.exports) module.exports = EXP;
  root.orosSmartBarApps = EXP;
})(typeof window !== "undefined" ? window : globalThis);
