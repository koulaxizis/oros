// ============================================================
// orOS — phone bridge (BR-PHONE v1): orOS Contacts and Calendar
// inside the phone's own Contacts, dialer and Calendar apps.
//
// Only inside the orOS Android app (android/, a Trusted Web
// Activity). The app opens a postMessage channel to this page (Chrome
// 115+, origin checked by Chrome against .well-known/assetlinks.json
// "use_as_origin"); the first message carries a MessagePort. In every
// other browser nothing here runs: no port ever arrives.
//
// Direction: orOS → phone as an "orOS" account, and since v2 back:
// edits made on the phone come in as {t:"changes"} (own Calendar
// events and Contacts; feeds stay read-only). Decryption stays in the page:
// the app only ever receives the rows below, never keys or blobs.
// Opt-in per device and per kind (localStorage "oros-phone", never
// synced). Each send is a full snapshot; the app diffs by id + hash.
//
// Pure part (Node-tested in tests/phone.test.js):
//   contactRows(blob) → [{ id, h, given, middle, family, nickname,
//     org, title, phones[{v,t}], emails[{v,t}], addresses[{street,
//     city, region, zip, country, t}], websites[], events[{t, d,
//     label}], note, starred, photo }]
//   eventRows(blob, tz) → [{ id, h, title, desc, loc, allDay,
//     dtstart, dtend, duration, tz, rrule, exdate, remind, color }]
//     color = the event's label colour "#rrggbb" (null: the calendar's)
//   feedRows(store, tz) → the same rows for the Calendar's app feeds
//     and holidays (To-Do, birthdays, Budget, …). Those exist only as
//     Calendar renders them, so the Calendar app (calendar.js
//     phonePublish) writes the days it shows to localStorage
//     "oros-phone-cal-feeds" on this device (never synced):
//     { at, items: [{ k, date, start, end, title, note, color }] }.
// Messages (JSON strings on the port):
//   page → app: {t:"state"} · {t:"contacts"|"calendar", seq, items}
//               {t:"clear", what}
//               {t:"applied", what, refs[, ids]}   (v2: phone changes
//                 taken; ids: orOS id of each new contact by ref)
//               {t:"reminders", seq, items}   (v3: see reminderRows;
//                 v12: also Plants, Pet care, Garage, Chores, CRM,
//                 Billing, Kanban, Sticky Notes, same row shape)
//               {t:"seen", v}                  (v3: orOS on screen)
//               {t:"today", seq, data}         (v4: home-screen widget,
//                 see widgetData; only while the phone has a widget)
//               {t:"agenda", seq, cal, todo}   (v7: Calendar and To-Do
//                 widgets, see agendaData; only while the phone has one)
//               {t:"applied", what:"ticks", refs} (v7: widget ticks taken)
//               {t:"health", seq, since, water, workouts}  (v5: Health
//                 Connect, see healthOut)
//               {t:"af-keys"}                  (v8, PW-AF2: Passwords asks
//                 for the two Keystore public keys)
//               {t:"af-index", seq, idx, names, at, k}  (v8: the sealed fill
//                 lists, passwords/afindex.js; never plain values; v13:
//                 k = the end of the index key sealed for)
//               {t:"clear", what:"af"}         (v8: copies and keys removed)
//               {t:"applied", what:"af-save", refs}  (v8, PW-AF3: logins
//                 to save handed to Passwords)
//               {t:"pw-bio", op:"state"}       (v9, PW-BIO: can this phone
//                 unlock Passwords with a fingerprint or face?)
//               {t:"pw-bio", op:"want", act:"seal"|"open", kid, n, use}  (v9:
//                 announces the intent://<act>?n=<n> (scheme oros-bio)
//                 the page opens next, inside a tap; v11: use "lock" =
//                 the screen lock asks (lock.js), so the prompt says
//                 "Unlock orOS" and "Use PIN"; none = Passwords)
//               {t:"pw-bio", op:"clear", kid}  (v9: the secret for kid
//                 removed; the key too when none is left)
//               (QS-REC-1: state also carries rec, true while the app
//                 records the screen; an app without it cannot record)
//               {t:"af-state"}                 (v10: autofill state only;
//                 the single app "orOS Passwords" has no full state)
//               {t:"clip", op:"set", seq, text, ms}  (v14, PW-CLIP: Passwords
//                 copies a secret; the app marks it sensitive, so Android
//                 shows dots in its copy preview, and clears it after ms
//                 even when orOS is not on screen)
//               {t:"clip", op:"clear", seq}    (v14: clear that copy now)
//               {t:"gate-host", op:"want", n}  (v16: announces the tap's
//                 intent://on?n=<n> (scheme oros-gate), GateHostActivity)
//               {t:"gate-host", op:"on", seq, b, n}  (v16, GATE-PHONE: keep a
//                 hidden orOS open in the app for the Gate while orOS is
//                 closed; b = orosSync.pairBundle(), handed to that orOS
//                 once, sealed with a Keystore key until it took it)
//                 (GP-3: what "gate" | "notify", the use it is turned on for)
//               {t:"gate-host", op:"off", what?, seq}  (v16: stop it and erase
//                 everything it held; GP-3: with what, only that use, the
//                 hidden orOS staying for the other; without what, as
//                 sent under Sensitive work, everything)
//   app → page: {t:"state", v, contacts, calendar, reminders, exact,
//                widgets, wcal, wtodo, health, drive, app}  (drive: the
//                orOS Drive app is installed, DRIVE-APP; widgets, wcal,
//                wtodo: Today, Calendar and To-Do widgets placed)
//               {t:"health-in", steps, water, workouts}  (v5: what other
//                 apps put in Health Connect, see healthIn)
//               {t:"changes", what, items}   (v2: edits made on the phone)
//               {t:"ticks", items:[{ref, l, i, at}]}  (v7: tasks ticked
//                 on the To-Do widget, sent until answered; see tickTask)
//               {t:"af-keys", idx, names, af}  (v8: base64 SPKI public keys)
//               {t:"af-save", items:[{ref, url|app, user, pw, title}]}
//                 (v8, PW-AF3: logins the person chose to save in
//                 another app; sent until answered; see takeSaves)
//               {t:"done", what, seq, added, updated, removed}  (what
//                 "af-index" carries af: {svc, keys, stored, at})
//               {t:"error", what, seq, msg}
//               {t:"pw-bio", op:"state", can, kids, pkg}  (v9: can = ok |
//                 none (no fingerprint or face set up) | no-hw | no-lock
//                 | old (Android 8 or older); kids: vaults with a secret
//                 here; pkg: the package for the intent)
//               {t:"pw-bio", op:"key", n, d}   (v9: the 32-byte secret,
//                 base64, after the fingerprint or face)
//               {t:"pw-bio", op:"fail", n, code}  (v9: cancel | lockout |
//                 invalidated (a new fingerprint: everything removed) |
//                 none (no secret for kid) | failed)
//               {t:"af-state", af, pkg}        (v10: what "state" carries
//                 in af, plus the package for the autofill-setting link)
//               {t:"done"|"error", what:"clip", seq, op}  (v14: the copy
//                 was made or cleared; state and af-state carry clip:true
//                 when the app knows how)
//               state carries gh: {can, on, notify, running, seen, batt} (v16, GATE-PHONE:
//                 can = this app keeps a hidden orOS for the Gate)
// v13 (PW-AF6): in the orOS app with orOS Passwords installed, af-keys
// are orOS Passwords' keys and af carries via:"pass": the orOS app hands
// the sealed copy to orOS Passwords, the phone's only autofill.
// The single app "orOS Passwords" (v10): its top page (solo.js host)
// relays only pw-bio and the autofill rows above (af-keys, af-index,
// af-state, af-save, clear/applied/done/error for af); this file then
// talks through window.parent.__orosSoloHost.bio.
// Exposes window.orosPhone and, under Node, module.exports.
// ============================================================
(function (root) {
  "use strict";

  var PREF_KEY = "oros-phone";
  var KEYS = { contacts: "oros-contacts-data", calendar: "oros-calendar-data" };
  var FEEDS_KEY = "oros-phone-cal-feeds";
  // v12: what the eight more sources read (a change re-sends at once)
  var MORE_KEYS = ["oros-plants-data", "oros-plants-prefs", "oros-plants-hh", "oros-chores-data", "oros-chores-prefs", "oros-chores-hh",
                   "oros-garage-data", "oros-garage-prefs", "oros-garage-notified", "oros-garage-hh", "oros-petcare-data",
                   "oros-petcare-prefs", "oros-petcare-fired", "oros-petcare-hh", "oros-crm-data", "oros-invoices-data",
                   "oros-kanban-data", "oros-stickies-data"];
  var HANDLED_KEY = "oros-phone-rem";    // {dedupKey: at}, reminders given to the app
  var TAKEN_KEY = "oros-phone-taken";    // [[kind:hash, id, at]], phone changes applied lately
  var MAX_TAKEN = 500;
  var MAX_FEED_ROWS = 5000;
  var PERM_URL = { contacts: "intent://contacts#Intent;scheme=oros-permission;package=online.useoros.twa;end",
                   calendar: "intent://calendar#Intent;scheme=oros-permission;package=online.useoros.twa;end",
                   reminders: "intent://reminders#Intent;scheme=oros-permission;package=online.useoros.twa;end",
                   health: "intent://health#Intent;scheme=oros-permission;package=online.useoros.twa;end",
                   // DRIVE-APP: opens the orOS Drive app, or its download.
                   drive: "intent://drive#Intent;scheme=oros-permission;package=online.useoros.twa;end",
                   // PW-AF2: Android's "use orOS as the autofill service" screen.
                   autofill: "intent://autofill#Intent;scheme=oros-permission;package=online.useoros.twa;end" };
  var HEALTH_KEYS = { water: "oros-water-data", fitness: "oros-fitness-data", health: "oros-health-data" };

  /* ---------- pure helpers ---------- */
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  // Sensitive work (STRICT-7): while lock.js's mode is on, what Android
  // shows outside orOS (home-screen widgets, reminders on the lock
  // screen) carries no titles. The app window itself is Chrome's (TWA),
  // so screenshots cannot be blocked from here.
  function strictVeil() {
    try { var S = root && root.orosStrict; return !!(S && typeof S.level === "function" && S.level()); } catch (e) { return false; }
  }
  function veilReminders(items) {
    var title = tx("phone.veil.rem", "Reminder"), body = tx("phone.veil.body", "Open orOS to see it.");
    return items.map(function (r) {
      return { id: r.id, at: r.at, kind: r.kind, ns: r.ns, title: title, body: body, link: r.link };
    });
  }
  function str(v, max) { return (typeof v === "string" ? v : "").slice(0, max); }
  // Words of reminders and workout kinds: the shell's table
  // (translations.js "rem.*" / "ph.*", pack languages from the shell pack);
  // the English given here where it is missing (node tests).
  function tx(key, fb, vars) {
    var f = root && root.t, v = typeof f === "function" ? f(key) : key;
    if (v === key || typeof v !== "string") v = fb;
    if (vars) Object.keys(vars).forEach(function (k) { v = v.split("{" + k + "}").join(String(vars[k])); });
    return v;
  }
  function fnv(s) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return ("0000000" + h.toString(16)).slice(-8);
  }
  function withHash(row) {
    row.h = fnv(JSON.stringify(row));
    return row;
  }
  function tombIds(blob) {
    var dead = {};
    (Array.isArray(blob && blob.deleted) ? blob.deleted : []).forEach(function (d) {
      if (d && typeof d.id === "string") dead[d.id] = d.mtime || 0;
    });
    return dead;
  }
  function alive(e, dead) {
    return !(e.id in dead) || (typeof e.mtime === "number" && e.mtime > dead[e.id]);
  }

  var PHONE_T = { mobile: 1, home: 1, work: 1, main: 1, other: 1 };
  var EMAIL_T = { home: 1, work: 1, other: 1 };
  function typed(list, max, T) {
    var out = [], seen = {};
    (Array.isArray(list) ? list : []).forEach(function (r) {
      var v = r && typeof r.v === "string" ? r.v.trim().slice(0, max) : "";
      if (!v || seen[v.toLowerCase()]) return;
      seen[v.toLowerCase()] = 1;
      out.push({ v: v, t: T && T[r.type] ? r.type : "other" });
    });
    return out;
  }

  function contactRows(blob) {
    var dead = tombIds(blob);
    var rows = [], seen = {};
    (Array.isArray(blob && blob.contacts) ? blob.contacts : []).forEach(function (c) {
      if (!c || typeof c.id !== "string" || !c.id || !alive(c, dead)) return;
      // One phone contact per orOS id, even if the store holds a repeat.
      if (seen[c.id.slice(0, 64)]) return;
      seen[c.id.slice(0, 64)] = 1;
      var row = {
        id: c.id.slice(0, 64),
        given: str(c.given, 60), middle: str(c.middle, 60), family: str(c.family, 60),
        nickname: str(c.nickname, 60), org: str(c.org, 80), title: str(c.jobTitle, 80),
        phones: typed(c.phones, 40, PHONE_T),
        emails: typed(c.emails, 120, EMAIL_T),
        addresses: (Array.isArray(c.addresses) ? c.addresses : []).map(function (a) {
          return a && typeof a === "object" ? {
            street: str(a.street, 120), city: str(a.city, 60), region: str(a.region, 60),
            zip: str(a.zip, 20), country: str(a.country, 60),
            t: a.type === "home" || a.type === "work" ? a.type : "other"
          } : null;
        }).filter(function (a) { return a && (a.street || a.city || a.region || a.zip || a.country); }),
        websites: typed(c.websites, 300, null).map(function (w) { return w.v; }),
        events: (Array.isArray(c.events) ? c.events : []).map(function (ev) {
          if (!ev || typeof ev.day !== "string" || !/^\d{2}-\d{2}$/.test(ev.day)) return null;
          var y = typeof ev.year === "number" && ev.year >= 1000 && ev.year <= 9999 ? ev.year : null;
          return {
            t: ev.type === "birthday" || ev.type === "anniversary" ? ev.type : "other",
            d: (y ? y + "-" : "--") + ev.day,
            label: str(ev.label, 40)
          };
        }).filter(Boolean),
        note: str(c.note, 2000),
        starred: c.starred === true,
        photo: null   // CT-NP: Contacts keeps no photos
      };
      if (!(row.given || row.family || row.nickname || row.org || row.phones.length || row.emails.length)) return;
      rows.push(withHash(row));
    });
    rows.sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    return rows;
  }

  // Calendar → Android CalendarContract fields. Times are computed in
  // the page's local zone, which is the phone's zone (same device),
  // or in the event's own zone when it carries one (`tz`, Calendar
  // wave 5): then EVENT_TIMEZONE is that zone, so Android repeats it
  // at that zone's wall time. Rules come from calendar/occur.js.
  // Looked up on each use: calendar/occur.js is in the late bundle
  // (BOOT-L1, loaded after this file).
  var occNode = null;
  function OCC() {
    if (root && root.OrosCalOccur) return root.OrosCalOccur;
    if (occNode === null) occNode = typeof module !== "undefined" && typeof require === "function" ? require("./calendar/occur.js") : false;
    return occNode || null;
  }
  var FREQ = { D: "DAILY", W: "WEEKLY", M: "MONTHLY", Y: "YEARLY" };
  function parts(ymd) { var p = ymd.split("-"); return [+p[0], +p[1] - 1, +p[2]]; }
  function hm(s) { var p = (s || "00:00").split(":"); return [+p[0], +p[1]]; }
  function localMs(ymd, time) {
    var d = parts(ymd), t = hm(time);
    return new Date(d[0], d[1], d[2], t[0], t[1]).getTime();
  }
  // Wall time in zone z (null: the page's own zone) → ms.
  function zonedMs(ymd, time, z) { return z && OCC() ? OCC().wallToMs(ymd, time, z) : localMs(ymd, time); }
  function utcMidnight(ymd, addDays) {
    var d = parts(ymd);
    return Date.UTC(d[0], d[1], d[2] + (addDays || 0));
  }
  function utcStamp(ms) {
    return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  }
  function eventZone(e) {
    var timed = typeof e.start === "string" && /^\d{2}:\d{2}$/.test(e.start);
    return timed && e.tz && OCC() && OCC().tzValid(e.tz) ? e.tz : null;
  }
  // The Calendar's monthly / yearly rule clamps to the month's last
  // day (Jan 31 → Feb 28 → Mar 31). RFC 5545 skips such months
  // instead, so days 29-31 become "the last of 28…day" (BYSETPOS=-1).
  // Every N, weekdays, Nth / last weekday and COUNT pass as RFC 5545.
  function rrule(e) {
    var r = e.recur;
    if (!r || !FREQ[r.freq]) return null;
    var z = eventZone(e);
    if (OCC()) {
      return OCC().toRrule(e, {
        until: function (u) {
          return e.start ? utcStamp(zonedMs(u, "23:59", z) + 59000) : utcStamp(utcMidnight(u));
        }
      });
    }
    var s = "FREQ=" + FREQ[r.freq];
    if (r.freq === "W" && r.interval === 2) s += ";INTERVAL=2";
    if (typeof r.until === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.until)) {
      s += ";UNTIL=" + (e.start ? utcStamp(localMs(r.until, "23:59") + 59000)
                                : utcStamp(utcMidnight(r.until)));
    }
    return s;
  }

  function hex(c) { return typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c) ? c.toLowerCase() : null; }
  function eventRows(blob, tz) {
    var dead = tombIds(blob);
    var rows = [], colors = {};
    (Array.isArray(blob && blob.labels) ? blob.labels : []).forEach(function (l) {
      if (l && typeof l.id === "string") colors[l.id] = hex(l.color);
    });
    (Array.isArray(blob && blob.events) ? blob.events : []).forEach(function (e) {
      if (!e || typeof e.id !== "string" || !e.id || !alive(e, dead)) return;
      if (typeof e.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return;
      var timed = typeof e.start === "string" && /^\d{2}:\d{2}$/.test(e.start);
      var end = timed && typeof e.end === "string" && /^\d{2}:\d{2}$/.test(e.end) ? e.end : null;
      var dateEnd = typeof e.dateEnd === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.dateEnd) && e.dateEnd >= e.date ? e.dateEnd : null;
      var z = eventZone(e);
      var rule = rrule(e);
      var row = {
        id: e.id.slice(0, 64),
        title: str(e.title, 80), desc: str(e.note, 500), loc: str(e.location, 150),
        allDay: !timed,
        dtstart: timed ? zonedMs(e.date, e.start, z) : utcMidnight(e.date),
        dtend: null, duration: null,
        tz: timed ? (z || tz || "UTC") : "UTC",
        rrule: rule, exdate: null,
        // No Android reminder on the copy: orOS rings Calendar reminders
        // itself (calendarReminders), as some phone Calendar apps never
        // ring events of another account. A reminder added on the phone
        // still comes back (remindIn) and orOS rings it from then on.
        remind: null,
        color: colors[e.labelId] || null
      };
      if (rule) {
        // Series: Android wants DURATION, never DTEND. A series may
        // span days (Calendar wave 5): the duration covers them.
        var span = dateEnd && dateEnd > e.date && OCC() ? OCC().dayNum(dateEnd) - OCC().dayNum(e.date) : 0;
        var mins = 0;
        if (timed) {
          var a = hm(e.start), b = hm(end || e.start);
          mins = span * 1440 + (b[0] * 60 + b[1]) - (a[0] * 60 + a[1]);
          if (!span && !(end && end > e.start)) mins = 0;
          if (mins < 0) mins = 0;
        }
        row.duration = timed ? "P" + (mins * 60) + "S" : "P" + (span + 1) + "D";
        var ex = (e.recur.exdates || []).filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); }).sort();
        if (ex.length) {
          row.exdate = ex.map(function (d) {
            return utcStamp(timed ? zonedMs(d, e.start, z) : utcMidnight(d));
          }).join(",");
        }
      } else if (timed) {
        var endDay = dateEnd || e.date;
        var endMs = zonedMs(endDay, end || (dateEnd ? "00:00" : e.start), z);
        row.dtend = Math.max(endMs, row.dtstart);
      } else {
        row.dtend = utcMidnight(dateEnd || e.date, 1);
      }
      rows.push(withHash(row));
    });
    rows.sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    return rows;
  }

  // Feed rows have no id of their own (calendar.js makes them per
  // render), so the id is a hash of the row's key and day: stable while
  // the source item stays, new when it moves.
  function feedRows(store, tz) {
    var rows = [], seen = {};
    (Array.isArray(store && store.items) ? store.items : []).forEach(function (x) {
      if (rows.length >= MAX_FEED_ROWS || !x || typeof x.k !== "string" || !x.k) return;
      if (typeof x.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x.date)) return;
      var id = "f" + fnv(x.k + "|" + x.date) + fnv(x.date + "|" + x.k);
      if (seen[id]) return;
      seen[id] = 1;
      var timed = typeof x.start === "string" && /^\d{2}:\d{2}$/.test(x.start);
      var end = timed && typeof x.end === "string" && /^\d{2}:\d{2}$/.test(x.end) && x.end > x.start ? x.end : null;
      var start = timed ? localMs(x.date, x.start) : utcMidnight(x.date);
      rows.push(withHash({
        id: id,
        title: str(x.title, 80), desc: str(x.note, 500), loc: "",
        allDay: !timed,
        dtstart: start,
        dtend: timed ? (end ? localMs(x.date, end) : start) : utcMidnight(x.date, 1),
        duration: null,
        tz: timed ? (tz || "UTC") : "UTC",
        rrule: null, exdate: null, remind: null,
        color: hex(x.color)
      }));
    });
    rows.sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    return rows;
  }

  /* ---------- phone → orOS (BR-PHONE v2) ---------- */
  // The app sends what was changed in the phone's "orOS" calendar:
  // { ref, op: "upsert"|"delete", id (orOS id or null for a new row),
  //   title, desc, loc, allDay, dtstart, dtend, duration, rrule, exdate,
  //   remind, orig: { id, at } (an edited / cancelled occurrence of a
  //   series), cancelled }. Times are ms; all-day rows are UTC midnights.
  // A timed event orOS keeps in its own zone (`tz`) comes back as wall
  // times in that zone (z below); everything else in the page's zone.
  function ymdLocal(ms) { var d = new Date(ms); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function ymdUtc(ms) { var d = new Date(ms); return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); }
  function hmLocal(ms) { var d = new Date(ms); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function wallIn(ms, z) {
    if (z && OCC()) return OCC().msToWall(ms, z);
    return { date: ymdLocal(ms), time: hmLocal(ms) };
  }
  function isoSecs(s) {          // "P3600S", "PT1H30M", "P1D", "P1W" → seconds
    var m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(s || "").replace(/^\+/, ""));
    if (!m) { var n = /^P(\d+)S$/.exec(String(s || "")); return n ? +n[1] : 0; }
    return (+m[1] || 0) * 604800 + (+m[2] || 0) * 86400 + (+m[3] || 0) * 3600 + (+m[4] || 0) * 60 + (+m[5] || 0);
  }
  var FREQ_IN = { DAILY: "D", WEEKLY: "W", MONTHLY: "M", YEARLY: "Y" };
  function stampDay(s, allDay, z) {  // "20261014" / "20261014T183000Z" → local (or zone z) YMD
    var m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(String(s || "").trim());
    if (!m) return null;
    if (!m[4] || allDay) return m[1] + "-" + m[2] + "-" + m[3];
    var ms = m[7] ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])
                  : new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
    return wallIn(ms, z).date;
  }
  // Android RRULE → the Calendar's recur through occur.js fromRrule
  // (every N, weekdays, Nth / last weekday, COUNT, UNTIL). A rule orOS
  // cannot hold keeps its FREQ (and weekly INTERVAL 2) only.
  function recurIn(rule, exdate, allDay, start, z) {
    if (!rule) return null;
    var r = null;
    if (OCC() && typeof start === "string") {
      var got = OCC().fromRrule(rule, start, { until: function (v) { return stampDay(v, allDay, z); } });
      if (got.single) return null;
      if (got.recur) r = got.recur;
    }
    if (!r) {
      var p = {};
      String(rule).split(";").forEach(function (kv) { var i = kv.indexOf("="); if (i > 0) p[kv.slice(0, i).toUpperCase()] = kv.slice(i + 1); });
      var f = FREQ_IN[p.FREQ];
      if (!f) return null;
      r = { freq: f, interval: f === "W" && p.INTERVAL === "2" ? 2 : 1, until: p.UNTIL ? stampDay(p.UNTIL, allDay, z) : null, exdates: [] };
    }
    var ex = [];
    String(exdate || "").split(/[,\n]/).forEach(function (x) {
      var d = stampDay(x.replace(/^.*:/, ""), allDay, z);
      if (d && ex.indexOf(d) === -1) ex.push(d);
    });
    r.exdates = ex.sort();
    return r;
  }
  var REMIND_IN = [5, 15, 30, 60, 1440, 4320, 7200, 10080, 20160, 43200];
  function remindIn(m) {
    if (typeof m !== "number" || m < 0) return null;
    var best = REMIND_IN[0];
    REMIND_IN.forEach(function (x) { if (Math.abs(x - m) < Math.abs(best - m)) best = x; });
    return best;
  }
  // One phone row → the Calendar's event fields (no id, label, mtime).
  // z: the zone the stored event keeps (its times come back in it).
  function eventIn(c, z) {
    var allDay = !!c.allDay, start = +c.dtstart;
    if (!isFinite(start)) return null;
    var endMs = isFinite(+c.dtend) && +c.dtend > 0 ? +c.dtend : start + isoSecs(c.duration) * 1000;
    var zz = allDay ? null : (z || null);
    var s = wallIn(start, zz);
    var date = allDay ? ymdUtc(start) : s.date;
    var e = { title: str(c.title, 80), note: str(c.desc, 500), location: str(c.loc, 150),
              date: date, dateEnd: null, start: null, end: null,
              recur: recurIn(c.rrule, c.exdate, allDay, date, zz), remindMin: remindIn(c.remind) };
    if (allDay) {
      var last = endMs > start ? ymdUtc(endMs - 86400000) : e.date;
      if (last > e.date) e.dateEnd = last;
    } else {
      e.start = s.time;
      if (endMs > start) {
        var en = wallIn(endMs, zz);
        if (en.date === e.date) e.end = en.time;
        else { e.dateEnd = en.date; e.end = en.time; }
      }
    }
    return e;
  }
  function newEventId(now) { return now.toString(36) + Math.random().toString(36).slice(2, 7); }
  // Applies phone changes to a Calendar blob. Returns { blob, refs }:
  // the refs the app may now clear. Feed rows ("f…") never come back:
  // their calendar is read-only on the phone.
  function applyCalendarChanges(blob, items, now) {
    var b = blob && typeof blob === "object" ? JSON.parse(JSON.stringify(blob)) : {};
    if (!Array.isArray(b.events)) b.events = [];
    if (!Array.isArray(b.deleted)) b.deleted = [];
    if (b.ver == null) b.ver = 1;
    now = now || Date.now();
    var refs = [];
    function find(id) { for (var i = 0; i < b.events.length; i++) if (b.events[i].id === id) return i; return -1; }
    function tomb(id) {
      b.deleted = b.deleted.filter(function (d) { return d && d.id !== id; });
      b.deleted.push({ id: id, mtime: now });
    }
    (Array.isArray(items) ? items : []).forEach(function (c) {
      if (!c || typeof c.ref !== "string") return;
      if (typeof c.id === "string" && c.id.charAt(0) === "f" && /^f[0-9a-f]{16}$/.test(c.id)) { refs.push(c.ref); return; }
      var orig = c.orig && typeof c.orig.id === "string" ? c.orig : null;
      if (orig) {
        // One occurrence of a series changed or cancelled on the phone:
        // the series skips that day; a changed one becomes its own event.
        var si = find(orig.id);
        if (si !== -1 && b.events[si].recur) {
          var s = b.events[si], sz = eventZone(s);
          var day = s.start ? wallIn(+orig.at, sz).date : ymdUtc(+orig.at);
          var ex = (s.recur.exdates || []).slice();
          if (ex.indexOf(day) === -1) ex.push(day);
          ex.sort();
          s.recur = Object.assign({}, s.recur, { exdates: ex });
          s.mtime = now;
          if (c.op !== "delete" && !c.cancelled) {
            var one = eventIn(c, sz);
            if (one) {
              one.recur = null;
              if (one.remindMin == null) one.remindMin = s.remindMin == null ? null : s.remindMin;
              if (sz && one.start) one.tz = sz;
              b.events.push(Object.assign(one, { id: newEventId(now), labelId: s.labelId || null, mtime: now }));
            }
          }
        }
        refs.push(c.ref);
        return;
      }
      var i = typeof c.id === "string" && c.id ? find(c.id) : -1;
      if (c.op === "delete") {
        if (i !== -1) { b.events.splice(i, 1); tomb(c.id); }
        refs.push(c.ref);
        return;
      }
      var z = i !== -1 ? eventZone(b.events[i]) : null;
      var e = eventIn(c, z);
      if (!e) { refs.push(c.ref); return; }
      if (i !== -1) {
        // The copy carries no reminder, so "none" from the phone keeps orOS's own.
        if (e.remindMin == null) delete e.remindMin;
        var merged = Object.assign({}, b.events[i], e, { mtime: now });
        if (!merged.start || !z) delete merged.tz;
        b.events[i] = merged;
      } else b.events.push(Object.assign(e, { id: newEventId(now), labelId: null, mtime: now }));
      refs.push(c.ref);
    });
    return { blob: b, refs: refs };
  }

  // Phone → orOS Contacts. Rows come in contactRows' shape (t for
  // type); fields only orOS has (labels, relations, IM, website
  // types) are kept from the stored contact. Photos never come in
  // (CT-NP, 2026-10-15).
  // Returns { blob, refs, ids }: ids gives a new contact's orOS id
  // by ref, which the app stores as the row's SOURCE_ID.
  var WEB_T = { home: 1, work: 1, blog: 1, other: 1 };
  function contactIn(c, old) {
    function list(a, max, T) {
      var out = [], seen = {};
      (Array.isArray(a) ? a : []).forEach(function (r) {
        var v = r && typeof r.v === "string" ? r.v.trim().slice(0, max) : "";
        if (!v || seen[v.toLowerCase()]) return;
        seen[v.toLowerCase()] = 1;
        out.push({ v: v, type: T[r.t] ? r.t : "other" });
      });
      return out;
    }
    var oldWeb = {};
    ((old && old.websites) || []).forEach(function (w) { if (w && w.v) oldWeb[w.v] = w.type; });
    var n = {
      given: str(c.given, 60).trim(), middle: str(c.middle, 60).trim(), family: str(c.family, 60).trim(),
      nickname: str(c.nickname, 60).trim(), org: str(c.org, 80).trim(), jobTitle: str(c.title, 80).trim(),
      phones: list(c.phones, 40, PHONE_T),
      emails: list(c.emails, 120, EMAIL_T),
      addresses: (Array.isArray(c.addresses) ? c.addresses : []).map(function (a) {
        if (!a || typeof a !== "object") return null;
        var r = { street: str(a.street, 120).trim(), city: str(a.city, 60).trim(), zip: str(a.zip, 20).trim(),
                  region: str(a.region, 60).trim(), country: str(a.country, 60).trim(),
                  type: a.t === "home" || a.t === "work" ? a.t : "other" };
        return r.street || r.city || r.zip || r.region || r.country ? r : null;
      }).filter(Boolean),
      websites: (Array.isArray(c.websites) ? c.websites : []).map(function (u) {
        u = typeof u === "string" ? u.trim().slice(0, 300) : "";
        return u ? { v: u, type: WEB_T[oldWeb[u]] ? oldWeb[u] : "other" } : null;
      }).filter(Boolean),
      events: (Array.isArray(c.events) ? c.events : []).map(function (ev) {
        // "1990-05-10", "--05-10", "19900510", "1990-05-10T00:00:00Z"
        var m = ev && typeof ev.d === "string" && ev.d.match(/^(\d{4}|-)-?(\d{2})-?(\d{2})/);
        if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31) return null;
        var y = m[1] === "-" ? null : +m[1];
        return {
          day: m[2] + "-" + m[3],
          year: y && y >= 1850 && y <= 2200 ? y : null,
          type: ev.t === "birthday" || ev.t === "anniversary" ? ev.t : "custom",
          label: str(ev.label, 40).trim()
        };
      }).filter(Boolean),
      note: str(c.note, 2000),
      starred: c.starred === true
    };
    if (!(n.given || n.middle || n.family || n.nickname || n.org || n.phones.length || n.emails.length)) return null;
    return n;
  }
  function applyContactChanges(blob, items, now) {
    var b = blob && typeof blob === "object" ? JSON.parse(JSON.stringify(blob)) : {};
    if (!Array.isArray(b.contacts)) b.contacts = [];
    if (!Array.isArray(b.deleted)) b.deleted = [];
    if (b.ver == null) b.ver = 1;
    now = now || Date.now();
    var refs = [], ids = {};
    function find(id) { for (var i = 0; i < b.contacts.length; i++) if (b.contacts[i] && b.contacts[i].id === id) return i; return -1; }
    (Array.isArray(items) ? items : []).forEach(function (c) {
      if (!c || typeof c.ref !== "string") return;
      var i = typeof c.id === "string" && c.id ? find(c.id) : -1;
      refs.push(c.ref);
      if (c.op === "delete") {
        if (i !== -1) {
          b.contacts.splice(i, 1);
          b.deleted = b.deleted.filter(function (d) { return d && d.id !== c.id; });
          b.deleted.push({ id: c.id, mtime: now });
        }
        return;
      }
      var old = i !== -1 ? b.contacts[i] : null;
      var n = contactIn(c, old);
      if (!n) return;
      // CT-NP: a phone photo is never taken (Contacts keeps none)
      if (old) {
        b.contacts[i] = Object.assign({}, old, n, { mtime: now });
      } else {
        var id = newEventId(now);
        b.contacts.push(Object.assign({ id: id }, n, {
          im: [], relations: [], labelIds: [],
          avatar: null, mtime: now
        }));
        ids[c.ref] = id;
      }
    });
    return { blob: b, refs: refs, ids: ids };
  }

  // Repeats of a phone change already applied: same kind and same
  // content (ref included, so two new rows with equal fields differ).
  function takenKey(kind, c) { return kind + ":" + fnv(JSON.stringify(c)); }
  // taken: [[key, id, at]]; only the last TAKEN_MS count, so a later
  // edit back to an earlier state still applies.
  var TAKEN_MS = 10 * 60 * 1000;
  function splitTaken(kind, items, taken, now) {
    var seen = {};
    now = now || Date.now();
    (Array.isArray(taken) ? taken : []).forEach(function (x) {
      if (x && typeof x[0] === "string" && now - (+x[2] || 0) < TAKEN_MS) seen[x[0]] = x[1] || "";
    });
    var out = { fresh: [], refs: [], ids: {} };
    (Array.isArray(items) ? items : []).forEach(function (c) {
      if (!c || typeof c.ref !== "string") return;
      var k = takenKey(kind, c);
      if (k in seen) {
        out.refs.push(c.ref);
        if (seen[k]) out.ids[c.ref] = seen[k];
      } else {
        out.fresh.push(c);
      }
    });
    return out;
  }

  // Reminders for the next REM_HOURS, rung by the Android app even
  // when orOS is closed (BR-PHONE v3). Each row's id is the dedupKey
  // the shell's own engine would give the same reminder ("ns:key"),
  // so the page can leave those to the app. src:
  //   alarms: oros-alarms list ({id, at, label, repeat, state})
  //   water:  { data, core }  (water/core.js parse + reminderDue)
  //   todo:   { data, core }  (todo/core.js dueSummary)
  //   habits: { data, core }  (habits/core.js needsReminder: each
  //           habit's reminder time on the days it still needs)
  //   health: { data, core } (health/core.js alarmsBetween: medicine
  //           doses, doctor's appointments, vaccinations)
  //   lang: "en" | "el"; alarmTitle / todoTitle / habitsTitle /
  //   healthTitle: the shell's words
  //   hours / max (optional): horizon and row cap, REM_HOURS and 100
  //   unless given (Web Push asks for a week, webpush.js)
  var REM_HOURS = 48, TODO_HOUR = 9;
  function reminderRows(src, now) {
    src = src || {};
    var hours = src.hours > 0 && src.hours <= 192 ? src.hours : REM_HOURS;
    var el = src.lang === "el", end = now + hours * 3600000, rows = [], days = Math.ceil(hours / 24) + 1;
    function dayAt(ms, add, h) { var d = new Date(ms); d.setHours(h || 0, 0, 0, 0); d.setDate(d.getDate() + add); return d.getTime(); }
    var alarmTitle = str(src.alarmTitle, 60) || tx("alarm.title", "Alarm");
    (Array.isArray(src.alarms) ? src.alarms : []).forEach(function (a) {
      if (!a || a.state !== "pending" || typeof a.at !== "number" || !isFinite(a.at) || typeof a.id !== "string") return;
      var t = a.at, guard = 0;
      if (a.repeat === "daily") {
        while (t <= now && guard++ < 4000) { var d = new Date(t); d.setDate(d.getDate() + 1); t = d.getTime(); }
      }
      for (var n = 0; n < days && t <= end; n++) {
        if (t > now) rows.push({ id: "time:alarm-" + a.id + "-" + ymdLocal(t), at: t, kind: "alarm", ns: "time",
                                 title: alarmTitle, body: str(a.label, 60) || alarmTitle,
                                 link: a.id.indexOf("tmr-") === 0 ? "time:timer" : "time:alarms" });   // Time wave 5: kitchen timers
        if (a.repeat !== "daily") break;
        var nx = new Date(t); nx.setDate(nx.getDate() + 1); t = nx.getTime();
      }
    });
    var W = src.water;
    if (W && W.core && W.data && typeof W.core.reminderDue === "function") {
      var seen = {}, step = 5 * 60000;
      for (var t = Math.ceil((now + 1) / step) * step; t <= now + 24 * 3600000; t += step) {
        var due = null;
        try { due = W.core.reminderDue(W.data, new Date(t)); } catch (e) { break; }
        if (!due || seen[due.key]) continue;
        seen[due.key] = 1;
        var txt = W.core.reminderText(due, W.data.prefs, el ? "el" : "en");
        rows.push({ id: "water:" + due.key, at: t, kind: "note", ns: "water",
                    title: str(txt.title, 80), body: str(txt.body, 200), link: "system:open:water" });
      }
    }
    var T = src.todo;
    if (T && T.core && T.data && typeof T.core.dueSummary === "function") {
      for (var dd = 0; dd < days; dd++) {
        var at = dayAt(now, dd, TODO_HOUR);
        if (at <= now || at > end) continue;
        var ymd = ymdLocal(at), sum = T.core.dueSummary(T.data, ymd);
        if (!sum || !sum.count) continue;
        rows.push({ id: "todo:due-" + ymd + "-" + sum.count, at: at, kind: "note", ns: "todo",
                    title: str(src.todoTitle, 60) || "To-Do",
                    body: sum.count === 1 ? tx("rem.todo.one", "{n} task is due or overdue", { n: 1 })
                                          : tx("rem.todo.other", "{n} tasks are due or overdue", { n: sum.count }),
                    link: sum.earliestList ? "todo:" + sum.earliestList : "" });
      }
    }
    var HB = src.habits;
    if (HB && HB.core && HB.data && typeof HB.core.needsReminder === "function") {
      var hix = null;
      try { hix = HB.core.index(HB.data); } catch (e) { hix = null; }
      (hix ? HB.core.living(HB.data) : []).forEach(function (h) {
        if (typeof h.rem !== "number") return;
        for (var hd = 0; hd < days; hd++) {
          var hDay = new Date(dayAt(now, hd, 0));
          hDay.setHours(Math.floor(h.rem / 60), h.rem % 60, 0, 0);
          var hAt = hDay.getTime();
          if (hAt <= now || hAt > end) continue;
          var hy = ymdLocal(hAt);
          if (!HB.core.needsReminder(hix, h, hy)) continue;
          rows.push({ id: "habits:" + HB.core.remKey(h.id, hy), at: hAt, kind: "note", ns: "habits",
                      title: str(src.habitsTitle, 60) || tx("app.habits", "Habits"),
                      body: tx("rem.habit", "Time for: {name}", { name: str(h.name, 120) }), link: "habits:0" });
        }
      });
    }
    // Health: medicine doses (a snoozed one at the end of its snooze),
    // doctor's appointments and vaccinations, from the same rules and
    // with the same keys as the shell engine (healthCheckTick), so the
    // inbox notice and the phone's alarm are one.
    var HL = src.health;
    if (HL && HL.core && HL.data && typeof HL.core.alarmsBetween === "function") {
      var hd = null;
      try { hd = HL.core.merge(HL.data, HL.data); } catch (e) { hd = null; }
      var hTitle = str(src.healthTitle, 60) || tx("app.health", "Health");
      var hm2 = function (ms) { var x = new Date(ms); return (x.getHours() < 10 ? "0" : "") + x.getHours() + ":" + (x.getMinutes() < 10 ? "0" : "") + x.getMinutes(); };
      var dm2 = function (ms) { var x = new Date(ms); return x.getDate() + "/" + (x.getMonth() + 1); };
      (hd ? HL.core.alarmsBetween(hd, now, end) : []).forEach(function (r) {
        var body = "", link = "health:meds";
        if (r.k === "dose") {
          var tm = (r.tm < 600 ? "0" : "") + Math.floor(r.tm / 60) + ":" + (r.tm % 60 < 10 ? "0" : "") + (r.tm % 60);
          body = tx("rem.med", "Time for your medicine: {name} ({time})", { name: r.med.n + (r.med.s ? " " + r.med.s : ""), time: tm });
        } else if (r.k === "appt") {
          var a = r.ap, who = a.dr && a.sp ? a.dr + " · " + a.sp : (a.dr || a.sp);
          body = tx("rem.appt", "Doctor's appointment: {who}, {when}", { who: who, when: dm2(a.at) + " " + hm2(a.at) });
          link = "health:appts";
        } else if (r.k === "vax") {
          var p = r.vx.nx.split("-");
          body = r.st === "w" ? tx("rem.vax.week", "Next vaccine dose in a week: {name} ({when})", { name: r.vx.n, when: (+p[2]) + "/" + (+p[1]) })
                              : tx("rem.vax.due", "Next vaccine dose due: {name} ({when})", { name: r.vx.n, when: (+p[2]) + "/" + (+p[1]) });
          link = "health:vax";
        } else return;
        rows.push({ id: "health:" + r.key, at: r.at, kind: "note", ns: "health",
                    title: hTitle, body: str(body, 200), link: link });
      });
    }
    moreRows(src, now, end, days, dayAt, rows);
    rows.sort(function (a, b) { return a.at - b.at || (a.id < b.id ? -1 : 1); });
    return rows.slice(0, src.max > 0 ? src.max : 100);
  }

  // BR-PHONE v12 (gap review proposal 3): eight more apps whose shell
  // engines (shell.js plantsCheckTick, petcareCheckTick, garageCheckTick,
  // choresCheckTick, crmCheckTick, invoicesCheckTick, kanbanCheckTick,
  // stickies/host.js announce) ring while orOS is open. Each row is the
  // notice that engine would give at that moment, with the SAME dedupKey
  // worked out by the same app core, so the phone's ring and the inbox
  // notice are one. The daily ones are rung at the app's own reminder
  // hour (prefs, -1 = off; 09:00 where the app has none); the engines
  // that remember what they said (Garage, Pet care) are run forward day
  // by day from the stored map, as the engine itself would on each day.
  //   plants:   { core, sets: [data], prefs, wx: {data, cache, pref} }
  //   chores:   { core, wheels: [{ data, me }], prefs }
  //   garage:   { core, data (with shared vehicles), prefs, notified }
  //   petcare:  { core, data (with shared pets), prefs, fired }
  //   crm:      { core, data }
  //   invoices: { core, data }   (invoices/core.js parse)
  //   kanban:   { core, data }
  //   stickies: { core, data, title, empty }  (title, empty: the app's words)
  function txn(key, n, fb, vars) {
    var v = { n: n };
    if (vars) Object.keys(vars).forEach(function (k) { v[k] = vars[k]; });
    return tx(key + (n === 1 ? ".one" : ".other"), n === 1 ? fb[0] : fb[1], v);
  }
  // djb2, as shell.js garageHash (Garage keys)
  function djb2(s) {
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }
  // h * 31, as shell.js petcareCheckTick / petcareDoseCheck (Pet care keys)
  function h31(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }
  function andMore(list, cap, sep) {
    var out = list.slice(0, cap).join(sep);
    if (list.length > cap) out += (sep === ", " ? " " : sep) + tx("n.andmore", "and {n} more", { n: list.length - cap });
    return out;
  }
  function moreRows(src, now, end, days, dayAt, rows) {
    var lang = src.lang === "el" ? "el" : "en", lang2 = lang;
    function push(ns, id, at, title, body, link) {
      rows.push({ id: ns + ":" + id, at: at, kind: "note", ns: ns, title: str(title, 80), body: str(body, 200), link: link });
    }
    function each(hour, fn) {
      if (typeof hour !== "number" || hour < 0 || hour > 23) return;
      for (var d = 0; d < days; d++) {
        var at = dayAt(now, d, hour);
        if (at > end) break;
        if (at > now) fn(at, ymdLocal(at));
      }
    }
    function safe(fn) { try { fn(); } catch (e) {} }

    var PL = src.plants;
    if (PL && PL.core && Array.isArray(PL.sets) && PL.sets.length && PL.prefs) safe(function () {
      var C = PL.core, title = tx("app.plants", "Plant Care");
      each(PL.prefs.remind, function (at, ymd) {
        var n = 0, names = [], outWater = false;
        PL.sets.forEach(function (d) { var s = C.summary(d, ymd, PL.prefs.hemi); n += s.n; names = names.concat(s.names); outWater = outWater || s.outWater; });
        if (!n) return;
        var body = tx(names.length === 1 ? "n.plants.one" : "n.plants.other", names.length === 1 ? "Needs care: {names}" : "Need care: {names}",
                      { names: andMore(names, 3, ", ") });
        if (outWater && PL.wx && typeof C.weather === "function") {
          var wx = null;
          try { wx = C.weather(PL.wx.data, PL.wx.cache, PL.wx.pref, ymd, now); } catch (e) {}
          if (wx && wx.rain) body += tx("n.plants.rain", ". Rain today: outdoor plants may not need water.");
        }
        push("plants", "due-" + ymd, at, title, body, "plants:today");
      });
    });

    var CH = src.chores;
    if (CH && CH.core && Array.isArray(CH.wheels) && CH.wheels.length && CH.prefs) safe(function () {
      var C = CH.core, title = tx("app.chores", "Chore Wheel");
      each(CH.prefs.rh, function (at, ymd) {
        var names = [], late = 0, dn = C.localDn(new Date(at));
        CH.wheels.forEach(function (w) { if (!w || !w.me) return; var s = C.summary(w.data, dn, w.me); names = names.concat(s.names); late += s.late; });
        if (!names.length && !late) return;
        var body = names.length ? tx("n.chores.today", "Today: {names}", { names: andMore(names, 3, ", ") }) : "";
        if (late) { var lt = txn("n.chores.late", late, ["{n} late", "{n} late"]); body = body ? body + " · " + lt : lt; }
        push("chores", "today-" + ymd, at, title, body, "chores:today");
      });
    });

    var GA = src.garage;
    if (GA && GA.core && GA.data && Array.isArray(GA.data.vehicles) && GA.data.vehicles.length && GA.prefs) safe(function () {
      var C = GA.core, data = C.merge(GA.data, GA.data), title = tx("app.garage", "Garage");
      var notified = GA.notified && typeof GA.notified === "object" ? GA.notified : {};
      each(GA.prefs.remind, function (at, ymd) {
        var all = C.alerts(data, ymd, GA.prefs), fresh = C.toNotify(all, notified), next = {};
        all.forEach(function (a) { if (Object.prototype.hasOwnProperty.call(notified, a.key)) next[a.key] = notified[a.key]; });
        fresh.forEach(function (a) { next[a.key] = a.step; });
        notified = next;                                // the next day starts from what this one said
        if (!fresh.length) return;
        var lines = fresh.slice(0, 3).map(function (a) { return C.alertLine(a, data, lang2); });
        if (fresh.length > 3) lines.push(tx("n.andmore", "and {n} more", { n: fresh.length - 3 }));
        push("garage", "alerts-" + ymd + "-" + djb2(fresh.map(function (a) { return a.key + ":" + a.step; }).join("|")),
             at, title, lines.join(" · "), "garage:upcoming");
      });
    });

    var PC = src.petcare;
    if (PC && PC.core && PC.data && Array.isArray(PC.data.pets) && PC.data.pets.length && PC.prefs) safe(function () {
      var C = PC.core, data = C.merge(PC.data, PC.data), title = tx("app.petcare", "Pet Health Book");
      var CARE = { bath: 1, nails: 1, brush: 1, teeth: 1, ears: 1, litter: 1, cage: 1, tank: 1 };
      function what(it) {
        if (it.kind === "vacc") return it.label;
        if (it.kind === "deworm") return tx("n.pet.deworm", "deworming");
        if (it.kind === "visit") return tx("n.pet.visit", "recheck");
        if (it.kind === "med") return tx("n.pet.med", "last day: {name}", { name: it.label });
        if (it.kind === "care") return CARE[it.sub] ? tx("n.pet.care." + it.sub, it.sub) : it.sub;
        return tx("n.pet.food", "food runs out");
      }
      function when(d) {
        if (d === 0) return tx("n.today", "today");
        if (d === 1) return tx("n.tomorrow", "tomorrow");
        if (d > 1) return tx("n.indays", "in {n} days", { n: d });
        return txn("n.late", -d, ["{n} day late", "{n} days late"]);
      }
      var fired = PC.fired && typeof PC.fired === "object" ? PC.fired : {};
      each(PC.prefs.remind, function (at, ymd) {
        var res = C.reminders(data, ymd, PC.prefs.lead, fired);
        fired = res.fired;
        if (!res.items.length) return;
        var parts = res.items.slice(0, 4).map(function (it) { return it.pet.name + ": " + what(it) + " " + when(it.diff); });
        if (res.items.length > 4) parts.push(tx("n.andmore", "and {n} more", { n: res.items.length - 4 }));
        push("petcare", "due-" + ymd + "-" + h31(res.items.map(function (it) { return it.key + "@" + it.due; }).join("|")),
             at, title, parts.join(" · "), "petcare:today");
      });
      // Doses (prefs.doses): one notice at each dose time, grouped by time.
      if (PC.prefs.doses && typeof C.dosesDue === "function") {
        var times = {};
        (data.recs || []).forEach(function (r) { if (r && r.k === "med" && Array.isArray(r.tm)) r.tm.forEach(function (hm) { if (/^\d\d:\d\d$/.test(hm)) times[hm] = 1; }); });
        Object.keys(times).sort().forEach(function (hm) {
          var mins = +hm.slice(0, 2) * 60 + (+hm.slice(3));
          for (var d = 0; d < days; d++) {
            var day = new Date(dayAt(now, d, 0)); day.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
            var at = day.getTime();
            if (at > end) break;
            if (at <= now) continue;
            var list = C.dosesDue(data, ymdLocal(at), mins, {}).items.filter(function (it) { return it.tm === hm; });
            if (!list.length) continue;
            var body = list.slice(0, 4).map(function (it) { return it.pet.name + ": " + it.rec.n + (it.rec.ds ? " (" + it.rec.ds + ")" : ""); });
            if (list.length > 4) body.push(tx("n.andmore", "and {n} more", { n: list.length - 4 }));
            push("petcare", "dose-" + list[0].key.slice(-16) + "-" + h31(list.map(function (it) { return it.key; }).join("|")),
                 at, title + " · " + tx("n.pet.dose", "dose {time}", { time: hm }), body.join(" · "),
                 "petcare:" + (list.length === 1 ? list[0].pet.id : "today"));
          }
        });
      }
    });

    // CRM: a follow-up rings on its day at its time (none: 09:00, the
    // To-Do hour; the engine says it from midnight on while orOS runs).
    var CR = src.crm;
    if (CR && CR.core && CR.data && Array.isArray(CR.data.fups) && CR.data.fups.length) safe(function () {
      var C = CR.core, data = C.norm(CR.data);
      data.fups.forEach(function (f) {
        if (!f || f.done || typeof f.d !== "string") return;
        var p = f.d.split("-"), hm = typeof f.t === "string" && /^\d\d:\d\d$/.test(f.t) ? f.t : "";
        var at = new Date(+p[0], +p[1] - 1, +p[2], hm ? +hm.slice(0, 2) : TODO_HOUR, hm ? +hm.slice(3) : 0, 0, 0).getTime();
        if (!(at > now) || at > end) return;
        var txt = C.reminderText(data, f, f.d, lang2);
        push("crm", "fup-" + f.id + "|" + f.d + (f.t || ""), at, txt.title, txt.body, "crm:" + f.id);
      });
    });

    // Billing: documents overdue or due within 2 days, at 09:00.
    var IV = src.invoices;
    if (IV && IV.core && IV.data && typeof IV.core.reminder === "function") safe(function () {
      var title = tx("app.invoices", "Billing");
      each(TODO_HOUR, function (at, ymd) {
        var r = IV.core.reminder(IV.data, ymd, 2);
        if (!r) return;
        var parts = [];
        if (r.late) parts.push(txn("n.inv.late", r.late, ["{n} overdue", "{n} overdue"]));
        if (r.soon) parts.push(txn("n.inv.soon", r.soon, ["{n} due soon", "{n} due soon"]));
        push("invoices", r.key, at, title,
             txn("n.inv.body", r.late + r.soon, ["{parts} (unpaid document)", "{parts} (unpaid documents)"], { parts: parts.join(" · ") }),
             "invoices:" + r.first);
      });
    });

    var KB = src.kanban;
    if (KB && KB.core && KB.data && typeof KB.core.dueCards === "function") safe(function () {
      var title = tx("app.kanban", "Kanban");
      each(TODO_HOUR, function (at, ymd) {
        var s = kanbanDue(KB.core, KB.data, ymd);
        if (!s.count) return;
        push("kanban", "due-" + ymd + "-" + s.count, at, title,
             txn("rem.kanban", s.count, ["{n} card is due or overdue", "{n} cards are due or overdue"]), s.link);
      });
    });

    var ST = src.stickies;
    if (ST && ST.core && ST.data && Array.isArray(ST.data.notes)) safe(function () {
      var C = ST.core, title = str(ST.title, 60) || tx("app.stickies", "Sticky Notes");
      ST.data.notes.forEach(function (n) {
        if (!n || n.faded || !n.ring || typeof n.ring.at !== "number" || !(n.ring.at > now) || n.ring.at > end) return;
        push("stickies", "ring-" + n.id + "-" + n.ring.at, n.ring.at, title,
             (typeof C.firstLine === "function" ? C.firstLine(n.text) : "") || str(ST.empty, 40) || "(empty)", "stickies:" + n.id);
      });
    });
  }
  // Kanban cards due on `ymd` or before, outside each board's last
  // ("Done") column, and the link of the earliest one: the same count
  // for the phone row and shell.js kanbanCheckTick.
  function kanbanDue(core, data, ymd) {
    var list = core.dueCards(data, null, ymd, { skipLast: true }), first = null;
    list.forEach(function (x) { if (!first || x.card.due < first.card.due) first = x; });
    return { count: list.length,
             link: first ? "kanban:" + first.board.id + "/" + first.col.id + "/" + first.card.id : "system:open:kanban" };
  }

  // Home-screen widget (v4): the Today summary (today/host.js build)
  // in a small plain form. Each row keeps its own day ("" = every day,
  // a row with no date of its own), so on the days orOS stays closed
  // the app can still tell a late task from today's and drop the
  // events that are over.
  var WIDGET_ROWS = 30;
  function widgetData(sum) {
    var names = {}, rows = [], g = (sum && sum.groups) || {}, today = sum && sum.today;
    ((sum && sum.apps) || []).forEach(function (a) { if (a && typeof a.id === "string") names[a.id] = str(a.name, 40); });
    function add(r, day) {
      if (!r || rows.length >= WIDGET_ROWS || !str(r.title, 120)) return;
      rows.push({ d: day || "", tm: typeof r.time === "string" ? r.time : "", t: str(r.title, 120),
                  a: names[r.app] || "", k: r.kind === "event" ? "event" : "task" });
    }
    (g.overdue || []).forEach(function (r) { add(r, r.due); });
    (g.today || []).forEach(function (r) { add(r, r.due); });
    (g.soon || []).forEach(function (d) { (d && d.rows || []).forEach(function (r) { add(r, d.day); }); });
    var info = (g.info || [])[0];
    // W5 (BR-TODAY-26): the Dashboard's «ΤΩΡΑ» count for the widget's
    // head = late + due today, the rows past the summary's cut included.
    function len(a) { return Array.isArray(a) ? a.length : 0; }
    function more(n) { return typeof n === "number" && n > 0 && n % 1 === 0 ? n : 0; }
    var now = Math.min(999, len(g.overdue) + more(g.overdueMore) +
      (g.today || []).filter(function (r) { return r && r.kind !== "event"; }).length + more(g.todayMore));
    return { day: typeof today === "string" ? today : "", info: info ? str(info.title, 120) : "", rows: rows, now: now };
  }

  // Calendar and To-Do widgets (v7): the same provider rows Today and
  // the Assistant read (orosToday.agenda), in a small plain form.
  //   cal  [{d, tm, t, s, o}]  day, time ("" = all day), title, place,
  //        o = the event's deep link ("calendar:<id>:<day>"), "" for a
  //        holiday or name day (opens the Calendar)
  //   todo [{l, i, t, s, d, r}] list id, task id, text, list name, due,
  //        r = 1 when the task repeats: the widget's tick then opens
  //        To-Do, which works out the next date itself
  // Rows in day and time order (all day after the timed ones), late
  // tasks first; at most AGENDA_ROWS each. A null input stays null.
  var AGENDA_ROWS = 30, CAL_DAYS = 14, TODO_DAYS = 31, ID_RE = /^[A-Za-z0-9_.-]{1,80}$/;
  function agendaData(cal, todo, todoBlob) {
    function sorted(rows) {
      return (rows || []).filter(function (r) { return r && typeof r.due === "string" && str(r.title, 120); })
        .map(function (r, n) { return { r: r, n: n }; })
        .sort(function (a, b) {
          if (a.r.due !== b.r.due) return a.r.due < b.r.due ? -1 : 1;
          var x = a.r.time || "~", y = b.r.time || "~";
          return x !== y ? (x < y ? -1 : 1) : a.n - b.n;
        }).map(function (x) { return x.r; });
    }
    var out = { cal: null, todo: null };
    if (cal) {
      out.cal = sorted(cal).filter(function (r) { return r.kind === "event" || /^hol:/.test(r.id || ""); })
        .slice(0, AGENDA_ROWS).map(function (r) {
          var tg = r.target || {}, ev = typeof tg.ev === "string" && ID_RE.test(tg.ev) && /^\d{4}-\d{2}-\d{2}$/.test(tg.date || "");
          return { d: r.due, tm: r.time || "", t: str(r.title, 120), s: str(r.text, 80),
                   o: ev ? "calendar:" + tg.ev + ":" + tg.date : "" };
        });
    }
    if (todo) {
      var rec = {};
      ((todoBlob && Array.isArray(todoBlob.lists)) ? todoBlob.lists : []).forEach(function (l) {
        (l && Array.isArray(l.items) ? l.items : []).forEach(function (it) { if (it && it.recurrence) rec[l.id + "/" + it.id] = 1; });
      });
      out.todo = [];
      sorted(todo).forEach(function (r) {
        var dn = r.done || {};
        if (out.todo.length >= AGENDA_ROWS || !ID_RE.test(dn.list || "") || !ID_RE.test(dn.item || "")) return;
        out.todo.push({ l: dn.list, i: dn.item, t: str(r.title, 120), s: str(r.text, 60), d: r.due,
                        r: rec[dn.list + "/" + dn.item] ? 1 : 0 });
      });
    }
    return out;
  }

  // A tick from the To-Do widget (v7), made at `at` while orOS may have
  // been closed. The tick follows To-Do's own stamps (todo.js setDone,
  // TD-3: the "done" field only, stamped never older than the task),
  // and never wins over a change made after it: a task changed in
  // To-Do since (its "done" stamp newer than the tick) is left alone.
  // A repeating task is left to To-Do (the widget opens it for those).
  // → { blob, res: "done"|"gone"|"already"|"newer"|"repeats" }
  var TODO_FIELDS = ["text", "done", "due", "notes", "labels", "info", "recurrence"], TODO_XF = ["prio", "subs", "so", "list"];
  function tickTask(blob, listId, itemId, at, now) {
    // In the list it was in, else wherever it moved since.
    var it = null, lists = (blob && Array.isArray(blob.lists)) ? blob.lists : [];
    [true, false].forEach(function (same) {
      lists.forEach(function (l) {
        if (it || !l || !Array.isArray(l.items) || (same && l.id !== listId)) return;
        l.items.forEach(function (x) { if (!it && x && x.id === itemId) it = x; });
      });
    });
    if (!it) return { blob: blob, res: "gone" };
    if (it.done) return { blob: blob, res: "already" };
    if (it.recurrence) return { blob: blob, res: "repeats" };
    var fm = it.fm && typeof it.fm === "object" ? it.fm : null, mx = 0;
    if (fm) {
      TODO_FIELDS.forEach(function (f) { if (typeof fm[f] === "number" && fm[f] > mx) mx = fm[f]; });
      TODO_XF.forEach(function (f) { var w = it.xf && it.xf[f]; if (typeof w === "number" && w > mx) mx = w; });
    }
    var oldCode = !fm || (it.mtime || 0) > mx;   // todo.js touchedByOldCode: mtime speaks for every field
    function stamp(f) { return oldCode ? (it.mtime || 0) : (typeof fm[f] === "number" ? fm[f] : 0); }
    if (stamp("done") > at) return { blob: blob, res: "newer" };
    var nf = {};
    TODO_FIELDS.forEach(function (f) { nf[f] = stamp(f); });
    var t = Math.max(now, (it.mtime || 0) + 1);
    nf.done = t;
    it.done = true;
    it.fm = nf;
    it.mtime = t;
    return { blob: blob, res: "done" };
  }

  // Health Connect (v5): orOS Water and Workouts go to the phone's
  // Health Connect, and steps, water and workouts that other apps put
  // there come back. HEALTH_DAYS back from now, both ways. Rows that
  // came from Health Connect (ids "hc…") are never sent back.
  var HEALTH_DAYS = 30, DAY_MS = 86400000;
  var HC_WATER_RE = /^hc[0-9a-f]{4,38}$/, HC_ID = /^hc-/;
  function hcHex(ref, n) { return String(ref || "").toLowerCase().replace(/[^0-9a-f]/g, "").slice(0, n); }
  function healthOut(water, fit, now) {
    var since = now - HEALTH_DAYS * DAY_MS, out = { since: since, water: [], workouts: [] };
    (water && Array.isArray(water.sips) ? water.sips : []).forEach(function (s) {
      if (!s || s.del || typeof s.id !== "string" || HC_WATER_RE.test(s.id)) return;
      if (typeof s.ts !== "number" || s.ts < since || s.ts > now + DAY_MS || !(s.ml > 0)) return;
      out.water.push({ id: s.id, at: s.ts, ml: Math.round(s.ml), v: s.m | 0 });
    });
    var tombs = (fit && fit.tombs) || {};
    (fit && Array.isArray(fit.wo) ? fit.wo : []).forEach(function (w) {
      if (!w || typeof w.id !== "string" || HC_ID.test(w.id)) return;
      if (typeof w.st !== "number" || typeof w.en !== "number" || w.en <= w.st || w.st < since) return;
      if ((tombs["wo:" + w.id] || 0) >= (w.m || 0)) return;
      out.workouts.push({ id: w.id, st: w.st, en: w.en, ti: str(w.ti, 80), v: w.m | 0 });
    });
    return out;
  }
  // What came from Health Connect, into the three data blobs. Returns
  // the blobs that changed (null = unchanged). A row the person deleted
  // in orOS (tombstone) is not brought back.
  // Names for a workout from another app that has no title of its
  // own, by the kind the app sends.
  // English here; the shell's words come from translations.js ("ph.hc.*").
  var HC_KINDS = { running: "Running", walking: "Walking", cycling: "Cycling", swimming: "Swimming", hiking: "Hiking",
                   yoga: "Yoga", strength: "Strength training", other: "Workout" };
  function hcKinds() {
    var out = {};
    Object.keys(HC_KINDS).forEach(function (k) { out[k] = tx("ph.hc." + k, HC_KINDS[k]); });
    return out;
  }
  // A reading from Health Connect in Health's storage units, or null:
  //   wt grams · hr bpm · sl minutes asleep (at = bedtime) · bp
  //   systolic, diastolic (a 1 left / 2 right arm, p 1 sitting /
  //   2 standing / 3 lying) · gl tenths of mg/dL (c 1 fasting / 2 before
  //   a meal / 3 after) · o2 %. The ranges are Health's (core SPEC).
  var HC_VITALS_MAX = 3000;
  var HC_RANGE = { wt: [[500, 500000]], hr: [[20, 250]], sl: [[1, 1440]], bp: [[50, 300], [20, 200]],
                   gl: [[100, 10000]], o2: [[50, 100]] };
  function vitalRow(x) {
    if (!x || typeof x !== "object" || !Object.prototype.hasOwnProperty.call(HC_RANGE, x.k)) return null;
    if (typeof x.at !== "number" || !isFinite(x.at) || x.at < 0 || x.at > 4102444800000 || !Array.isArray(x.v)) return null;
    var r = HC_RANGE[x.k], v = [];
    for (var i = 0; i < r.length; i++) {
      var n = Math.round(+x.v[i]);
      if (!(n >= r[i][0] && n <= r[i][1])) return null;
      v.push(n);
    }
    if (x.k === "bp") { if (v[1] >= v[0]) return null; v.push(0); }
    if (x.k === "sl") v.push(0);
    function pick(n, max) { return n === Math.round(n) && n >= 0 && n <= max ? n : 0; }
    return { v: v, c: x.k === "gl" ? pick(x.c, 3) : 0, a: x.k === "bp" ? pick(x.a, 2) : 0, p: x.k === "bp" ? pick(x.p, 3) : 0 };
  }
  function healthIn(blobs, inc, now, names) {
    var res = { water: null, fitness: null, health: null };
    inc = inc || {};
    names = names || {};
    var w = blobs.water && Array.isArray(blobs.water.sips) ? JSON.parse(JSON.stringify(blobs.water)) : null;
    if (w) {
      var have = {}, add = 0;
      w.sips.forEach(function (s) { if (s && s.id) have[s.id] = 1; });
      (Array.isArray(inc.water) ? inc.water : []).forEach(function (x) {
        var id = "hc" + hcHex(x && x.ref, 32), ml = Math.round(+(x && x.ml) || 0);
        if (id.length < 8 || have[id] || typeof x.at !== "number" || ml < 1 || ml > 5000) return;
        have[id] = 1;
        w.sips.push({ id: id, ts: x.at, ml: ml, m: now });
        add++;
      });
      if (add) { w.sips.sort(function (a, b) { return a.id < b.id ? -1 : 1; }); res.water = w; }
    }
    var f = blobs.fitness && typeof blobs.fitness === "object" ? JSON.parse(JSON.stringify(blobs.fitness)) : null;
    if (f || (Array.isArray(inc.workouts) && inc.workouts.length)) {
      f = f || { ver: 1, ex: [], pg: [], wo: [], bm: [], set: null, tombs: {} };
      if (!Array.isArray(f.wo)) f.wo = [];
      var tombs = f.tombs || {}, haveW = {}, addW = 0;
      f.wo.forEach(function (x) { if (x && x.id) haveW[x.id] = 1; });
      (Array.isArray(inc.workouts) ? inc.workouts : []).forEach(function (x) {
        var id = "hc-" + hcHex(x && x.ref, 36);
        if (id.length < 11 || haveW[id] || ("wo:" + id) in tombs) return;
        if (typeof x.st !== "number" || typeof x.en !== "number" || x.en <= x.st) return;
        haveW[id] = 1;
        f.wo.push({ id: id, m: now, d: ymdLocal(x.st), st: x.st, en: x.en,
                    ti: str(x.ti, 60) || str(Object.prototype.hasOwnProperty.call(names, x.kind) ? names[x.kind] : "", 60) || str(names.other, 60), p: "", pd: "", n: "", x: [] });
        addW++;
      });
      if (addW) { f.wo.sort(function (a, b) { return a.id < b.id ? -1 : 1; }); res.fitness = f; }
    }
    var steps = Array.isArray(inc.steps) ? inc.steps : [];
    var vitals = Array.isArray(inc.vitals) ? inc.vitals.slice(0, HC_VITALS_MAX) : [];
    if (steps.length || vitals.length) {
      var h = blobs.health && typeof blobs.health === "object" ? JSON.parse(JSON.stringify(blobs.health))
                                                              : { ver: 1, en: [], ty: [], set: null, tombs: {} };
      if (!Array.isArray(h.en)) h.en = [];
      var ht = h.tombs || {}, byId = {}, ch = 0, today = ymdLocal(now);
      h.en.forEach(function (e, i) { if (e && e.id) byId[e.id] = i; });
      steps.forEach(function (x) {
        if (!x || typeof x.d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x.d)) return;
        var n = Math.round(+x.n || 0);
        if (n < 1 || n > 200000) return;
        var id = "hc-st-" + x.d.replace(/-/g, "");
        var i = byId[id], old = i === undefined ? null : h.en[i];
        if (old && old.v && old.v[0] === n) return;
        if ((ht["en:" + id] || 0) >= (old ? old.m : 0) && ("en:" + id) in ht) return;
        var row = { id: id, m: now, t: "st", at: x.d === today ? now : localMs(x.d, "23:59"), v: [n],
                    c: 0, a: 0, p: 0, n: "", g: [] };
        if (old) h.en[i] = row; else { byId[id] = h.en.length; h.en.push(row); }
        ch++;
      });
      // Readings other apps put in Health Connect (v6): one Health
      // reading each, id "hc-<kind>-<hex of its Health Connect id>",
      // added once (an edit in orOS stays), never over a deletion.
      vitals.forEach(function (x) {
        var v = vitalRow(x);
        if (!v) return;
        var id = "hc-" + x.k + "-" + hcHex(x.ref, 32);
        if (id.length < 3 + x.k.length + 1 + 16 || id in byId || ("en:" + id) in ht) return;
        byId[id] = h.en.length;
        h.en.push({ id: id, m: now, t: x.k, at: Math.round(x.at), v: v.v, c: v.c, a: v.a, p: v.p, n: "", g: [] });
        ch++;
      });
      if (ch) { h.en.sort(function (a, b) { return a.id < b.id ? -1 : 1; }); res.health = h; }
    }
    return res;
  }

  var api = { contactRows: contactRows, eventRows: eventRows, feedRows: feedRows, rrule: rrule, hash: fnv,
              applyCalendarChanges: applyCalendarChanges, eventIn: eventIn,
              applyContactChanges: applyContactChanges, splitTaken: splitTaken, takenKey: takenKey,
              reminderRows: reminderRows, kanbanDue: kanbanDue, widgetData: widgetData, agendaData: agendaData, tickTask: tickTask,
              healthOut: healthOut, healthIn: healthIn };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (!root || !root.document || !root.addEventListener) return;

  /* ---------- bridge (browser only) ---------- */
  // "Add to orOS" from other Android apps (BR-PHONE v2): the app opens
  // /?phone-add=<json> for a new event ({k:"event", date, start, end,
  // dateEnd, title, location, note}) or a .ics / .vcf ({k:"ics"|"vcf",
  // name, text}; a contact from a dialer or messenger comes as a vCard).
  // The parameter leaves the address bar at once; it is handed over
  // when the shell has loaded its apps (ready()).
  // A tap on a reminder the app rang opens /?phone-open=<deepLink>
  // (the shell's notification deep links, e.g. "todo:<list>").
  // The home-screen widget (v4) opens /?phone-quick=<word>: one of
  // QUICK below, nothing else. "cmd" (K3) opens the shell's command
  // bar (BR-CMD) instead of an app, "event" a new Calendar event today.
  // A tick on the To-Do widget of a repeating task opens
  // /?phone-done=<list>/<item>: To-Do ticks it with its own tick, as
  // Today's "Done" does (v7).
  var QUICK = {
    today: ["today", null],
    calendar: ["calendar", null],
    todo: ["todo", null],
    event: ["", "event"],
    cmd: ["", null],
    task: ["todo", { quickAdd: true }],
    water: ["water", { sip: "glass" }],
    note: ["notes", { newPage: true }]
  };
  var phoneAdd = null, phoneOpen = null, phoneQuick = null, phoneDone = null;
  try {
    var qs = new URLSearchParams(root.location.search);
    if (qs.has("phone-add") || qs.has("phone-open") || qs.has("phone-quick") || qs.has("phone-done")) {
      var pd = String(qs.get("phone-done") || "").split("/");
      if (pd.length === 2 && ID_RE.test(pd[0]) && ID_RE.test(pd[1])) phoneDone = { list: pd[0], item: pd[1] };
      try { if (qs.has("phone-add")) phoneAdd = JSON.parse(qs.get("phone-add")); } catch (e) {}
      if (qs.has("phone-open")) phoneOpen = str(qs.get("phone-open"), 200);
      if (Object.prototype.hasOwnProperty.call(QUICK, qs.get("phone-quick"))) phoneQuick = QUICK[qs.get("phone-quick")];
      qs.delete("phone-add");
      qs.delete("phone-open");
      qs.delete("phone-quick");
      qs.delete("phone-done");
      var rest = qs.toString();
      root.history.replaceState(null, "", root.location.pathname + (rest ? "?" + rest : "") + root.location.hash);
    }
  } catch (e) {}
  function deliverAdd(a) {
    if (!a || typeof a !== "object") return;
    var name = str(a.name, 120) || (a.k === "ics" ? "event.ics" : "contact.vcf");
    if (a.k === "event" && typeof root.__orosOpenCalendarNew === "function") {
      root.__orosOpenCalendarNew({ date: a.date, start: a.start || undefined, end: a.end || undefined,
        dateEnd: a.dateEnd || undefined, title: str(a.title, 80), location: str(a.location, 150), note: str(a.note, 500) });
    } else if ((a.k === "ics" || a.k === "vcf") && typeof a.text === "string" && a.text.length < 5000000 &&
               typeof root.__orosOpenAt === "function") {
      if (a.k === "ics") root.__orosOpenAt("calendar", { importIcs: { name: name, text: a.text } });
      else root.__orosOpenAt("contacts", { importVcf: { name: name, text: a.text } });
    }
  }

  var port = null, appState = null, seq = 0, lastSent = {}, listeners = [], timer = null;
  var afKeys = null;   // PW-AF2: {idx, names} public keys from the app, this page only
  var afSolo = null, afPkg = "";   // v10: the single app's autofill state (no appState there)
  // v14 (PW-CLIP): the app copies Passwords' secrets marked sensitive.
  var clipOk = false, clipWait = {};
  // PW-K6 (v15): reading a contactless card's number and expiry.
  var nfcCan = "", nfcWait = null, NFC_MS = 90000;
  function nfcIn(m) {
    if ((m.op !== "card" && m.op !== "fail") || !nfcWait || m.n !== nfcWait.n) return;
    var w = nfcWait;
    nfcWait = null;
    clearTimeout(w.timer);
    var num = typeof m.num === "string" && /^\d{12,19}$/.test(m.num) ? m.num : "";
    if (m.op === "card" && num) {
      w.ok({ num: num, exp: typeof m.exp === "string" && /^(0[1-9]|1[0-2])\/\d\d$/.test(m.exp) ? m.exp : "",
             name: typeof m.name === "string" && /^[A-Za-z][A-Za-z .'-]{1,44}$/.test(m.name) ? m.name : "" });
    } else w.no(new Error("nfc-" + (m.op === "fail" && typeof m.code === "string" && /^[a-z-]{1,20}$/.test(m.code) ? m.code : "unread")));
  }
  // Must run inside a tap (an intent: link opens the app's reading screen).
  function nfcRead() {
    var pkg = afPkg || (bioInfo && bioInfo.pkg) || "";
    if (nfcCan !== "ok" || !BIO_PKG.test(pkg)) return Promise.reject(new Error(nfcCan === "off" ? "nfc-off" : "nfc-unavailable"));
    if (nfcWait) { clearTimeout(nfcWait.timer); nfcWait.no(new Error("nfc-cancel")); nfcWait = null; }
    var n = bioNonce(), url = "intent://card?n=" + n + "#Intent;scheme=oros-nfc;package=" + pkg + ";end";
    return new Promise(function (ok, no) {
      if (!bioSend({ t: "nfc", op: "want", n: n })) { no(new Error("nfc-unavailable")); return; }
      nfcWait = { n: n, ok: ok, no: no, timer: setTimeout(function () {
        if (nfcWait && nfcWait.n === n) { nfcWait = null; no(new Error("nfc-timeout")); }
      }, NFC_MS) };
      var h = port ? null : bioHost();
      if (h) h.go(url);
      else root.location.href = url;
    });
  }
  var CLIP_WAIT_MS = 3000, CLIP_MAX = 100000, GH_WAIT_MS = 8000;
  function clipCan() { var h = bioHost(); return clipOk && (!!port || !!(h && h.available())); }
  function clipDone(m) {
    var w = clipWait[m.seq];
    if (!w) return;
    delete clipWait[m.seq];
    clearTimeout(w.timer);
    w.ok(m.t === "done");
  }

  // Passwords: unlock with fingerprint or face (PW-BIO, v9). The app
  // keeps a 32-byte secret per vault sealed in its Keystore; Passwords
  // (passwords/pmapp.js) asks for it, the app shows Android's prompt
  // (fingerprint or face only) and answers with the secret, which
  // opens the vault key that Passwords keeps wrapped on this device.
  // In the single app "orOS Passwords" the port belongs to its top page
  // (solo.js host), which relays only these messages; this file then
  // talks through window.parent.__orosSoloHost.bio.
  var bioInfo = null;  // {can, kids, pkg} from the app
  var bioWait = null;  // the one request in flight: {n, ok, no, timer}
  var BIO_PKG = /^online\.useoros\.(twa|passwords)$/;
  var BIO_KID = /^[0-9a-f]{24}$/;
  var BIO_CAN = ["ok", "none", "no-hw", "no-lock", "old"];
  var BIO_MS = 180000;
  function bioHost() {
    try {
      var h = root.parent && root.parent !== root ? root.parent.__orosSoloHost : null;
      return h && h.bio && typeof h.bio.available === "function" ? h.bio : null;
    } catch (e) { return null; }
  }
  function bioSend(obj) {
    if (port) return send(obj);
    var h = bioHost();
    return !!(h && h.available() && h.send(obj));
  }
  function bioIn(m) {
    if (m.op === "state") {
      bioInfo = {
        can: BIO_CAN.indexOf(m.can) >= 0 ? m.can : "old",
        kids: (Array.isArray(m.kids) ? m.kids : []).filter(function (k) { return typeof k === "string" && BIO_KID.test(k); }).slice(0, 16),
        pkg: typeof m.pkg === "string" && BIO_PKG.test(m.pkg) ? m.pkg : ""
      };
      emit();
      return;
    }
    if ((m.op !== "key" && m.op !== "fail") || !bioWait || m.n !== bioWait.n) return;
    var w = bioWait;
    bioWait = null;
    clearTimeout(w.timer);
    if (m.op === "key" && typeof m.d === "string" && /^[A-Za-z0-9+/]{43}=$/.test(m.d)) w.ok(m.d);
    else w.no(new Error("bio-" + (/^[a-z-]{1,20}$/.test(m.code) ? m.code : "failed")));
    bioSend({ t: "pw-bio", op: "state" });
  }
  function bioNonce() {
    var b = new Uint8Array(16), s = "";
    root.crypto.getRandomValues(b);
    for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16);
    return s;
  }
  // act "seal": a new secret for vault kid (resolves it, base64);
  // act "open": the secret kept for kid. Must run inside a tap: Chrome
  // opens the app's prompt screen for an intent: link only on a user
  // gesture. The app takes the request only when the "want" with the
  // same one-time n came first over the port.
  function bioAsk(act, kid, use) {
    if (!bioInfo || !bioInfo.pkg || bioInfo.can !== "ok" || !BIO_KID.test(String(kid))) return Promise.reject(new Error("bio-unavailable"));
    if (bioWait) { clearTimeout(bioWait.timer); bioWait.no(new Error("bio-cancel")); bioWait = null; }
    var n = bioNonce(), url = "intent://" + act + "?n=" + n + "#Intent;scheme=oros-bio;package=" + bioInfo.pkg + ";end";
    return new Promise(function (ok, no) {
      var want = { t: "pw-bio", op: "want", act: act, kid: kid, n: n };
      if (use === "lock") want.use = "lock";
      if (!bioSend(want)) { no(new Error("bio-unavailable")); return; }
      bioWait = { n: n, ok: ok, no: no, timer: setTimeout(function () {
        if (bioWait && bioWait.n === n) { bioWait = null; no(new Error("bio-timeout")); }
      }, BIO_MS) };
      var h = port ? null : bioHost();
      if (h) h.go(url);
      else root.location.href = url;
    });
  }
  // The single app: listen to what its top page relays.
  (function () {
    var h = bioHost();
    if (!h || typeof h.listen !== "function") return;
    // The same handler as the orOS app's port; the top page lets
    // through only pw-bio and the autofill rows (solo.js).
    h.listen(function (m) { if (m && typeof m === "object") onAppMessage({ data: JSON.stringify(m) }); });
    // The app's port usually reaches the top page before this frame
    // listens, and the first af-state answer (autofill, PW-CLIP clip:true)
    // is then dropped: ask again now (a later port asks by itself).
    if (h.available()) h.send({ t: "af-state" });
  })();

  function prefs() {
    try {
      var p = JSON.parse(localStorage.getItem(PREF_KEY) || "{}");
      return p && typeof p === "object" ? p : {};
    } catch (e) { return {}; }
  }
  function savePrefs(p) { try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch (e) {} }
  function emit() { listeners.forEach(function (fn) { try { fn(); } catch (e) {} }); }
  function send(obj) {
    if (!port) return false;
    try { port.postMessage(JSON.stringify(obj)); return true; } catch (e) { return false; }
  }
  function zone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch (e) { return "UTC"; }
  }
  function readBlob(kind) {
    try { return JSON.parse(localStorage.getItem(KEYS[kind]) || "null"); } catch (e) { return null; }
  }

  // Send a kind when it is on, allowed by Android, and changed since
  // the last send in this page (the app diffs again, row by row).
  function push(kind, force) {
    if (!lateOk()) return;                      // BOOT-L1: the cores are not in yet
    var p = prefs();
    if (!port || !appState || !p[kind] || appState[kind] !== "granted") return;
    var raw = "";
    try {
      raw = localStorage.getItem(KEYS[kind]) || "";
      if (kind === "calendar") raw += "\n" + (localStorage.getItem(FEEDS_KEY) || "");
    } catch (e) { return; }
    var key = fnv(raw) + ":" + raw.length + ":" + zone();
    if (!force && lastSent[kind] === key) return;
    var blob = readBlob(kind), items;
    if (kind === "contacts") items = contactRows(blob);
    else {
      var feeds = null;
      try { feeds = JSON.parse(localStorage.getItem(FEEDS_KEY) || "null"); } catch (e) {}
      items = eventRows(blob, zone()).concat(feedRows(feeds, zone()));
    }
    if (send({ t: kind, seq: ++seq, items: items })) lastSent[kind] = key;
  }
  // BOOT-L1: the reminder, Today and Health rows need app cores from the
  // shell's late bundle. Until it is in, nothing is handed to Android
  // (a list without them would cancel reminders there); then all at once.
  function lateOk() {
    var L = root && root.orosLate;
    if (L) return !!L.done;
    try { return !(root && root.document && root.document.querySelector("template[data-oros-late]")); } catch (e) { return true; }
  }
  if (root && typeof root.addEventListener === "function") root.addEventListener("oros:late-ready", function () { pushAll(false); });
  // The mode turned on or off: send the widgets and reminders again.
  var veilHooked = false;
  function hookVeil() {
    if (veilHooked) return;
    var S = root && root.orosStrict;
    if (!S || typeof S.onChange !== "function") return;
    veilHooked = true;
    var was = strictVeil();
    try { S.onChange(function () { var now = strictVeil(); if (now !== was) { was = now; pushReminders(true); pushToday(true); pushAgenda(true); } }); } catch (e) {}
  }
  // GATE-PHONE (v16, Chris 2026-12-31 «Προχώρα»): the app keeps a hidden
  // orOS open for the Gate while orOS is closed (android GateHostService).
  // Off by default; never under Sensitive work (turned off at once).
  function ghState(g) {
    if (!g || typeof g !== "object" || g.can !== true) return null;
    var seen = typeof g.seen === "number" && isFinite(g.seen) && g.seen > 0 ? g.seen : 0;
    // GP-2: last asked, no battery limits; GP-3: notify = the phone's
    // notifications from the hidden orOS (its own switch)
    return { can: true, on: g.on === true, notify: g.notify === true, running: g.running === true, seen: seen, batt: g.batt === true };
  }
  var ghWait = [], ghHooked = false;
  function ghSettle() {
    var w = ghWait; ghWait = [];
    w.forEach(function (f) { try { f(appState && appState.gh); } catch (e) {} });
    ghStrictCheck();
  }
  function ghStrict() { try { var S = root && root.orosStrict; return !!(S && typeof S.level === "function" && S.level()); } catch (e) { return false; } }
  function ghStrictCheck() {
    if (!ghHooked) {
      var S = root && root.orosStrict;
      if (S && typeof S.onChange === "function") { ghHooked = true; try { S.onChange(ghStrictCheck); } catch (e) {} }
    }
    var g = appState && appState.gh;
    if (port && g && (g.on || g.notify) && ghStrict()) send({ t: "gate-host", op: "off", seq: ++seq });   // everything off
  }
  function ghAsk(msg) {
    return new Promise(function (ok) {
      if (!send(msg)) { ok(null); return; }
      var done = false, f = function (g) { if (!done) { done = true; clearTimeout(tm); ok(g || null); } };
      var tm = setTimeout(function () { ghWait = ghWait.filter(function (x) { return x !== f; }); f(null); }, GH_WAIT_MS);
      ghWait.push(f);
    });
  }
  function ghSet(on, what) {
    what = what === "notify" ? "notify" : "gate";
    if (!port || !appState || !appState.gh) return Promise.reject(new Error("gh-none"));
    if (!on) return ghAsk({ t: "gate-host", op: "off", what: what, seq: ++seq });
    if (ghStrict()) return Promise.reject(new Error("gh-strict"));
    var S = root && root.orosSync;
    if (!S || typeof S.pairBundle !== "function" || (typeof S.isConnected === "function" && !S.isConnected())) return Promise.reject(new Error("gh-nosync"));
    // Android starts the background service only from the app's own screen:
    // inside this tap, announce a one-time n and open the app's link
    // (GateHostActivity), which waits for the "on" with the same n.
    var n = bioNonce();
    if (!send({ t: "gate-host", op: "want", n: n })) return Promise.reject(new Error("gh-none"));
    try { root.location.href = "intent://on?n=" + n + "#Intent;scheme=oros-gate;package=online.useoros.twa;end"; } catch (e) {}
    return S.pairBundle().then(function (b) {
      return ghAsk({ t: "gate-host", op: "on", what: what, seq: ++seq, b: b, n: n });
    }, function () { throw new Error("gh-nosync"); });
  }
  function pushAll(force) {
    hookVeil(); push("contacts", force); push("calendar", force); pushReminders(force); pushToday(force); pushAgenda(force); pushHealth(force); }

  // Health Connect (v5): the last 30 days of Water and Workouts, sent
  // when they changed and every 15 minutes while orOS is on screen;
  // the app answers with what other apps put in Health Connect
  // ({t:"health-in"}), so steps follow the day.
  function healthOk() { return appState && (appState.health === "granted" || appState.health === "some"); }
  function pushHealth(force) {
    if (!lateOk()) return;                      // BOOT-L1: the cores are not in yet
    if (!port || !prefs().health || !healthOk()) return;
    var now = Date.now(), raw = "";
    try { raw = localStorage.getItem(HEALTH_KEYS.water) + "\n" + localStorage.getItem(HEALTH_KEYS.fitness); } catch (e) { return; }
    var key = fnv(raw) + ":" + raw.length + ":" + Math.floor(now / 900000);
    if (!force && lastSent.health === key) return;
    var water = null, fit = null;
    try {
      var W = root.orosWaterCore;
      water = W && W.parse ? W.parse(localStorage.getItem(HEALTH_KEYS.water)) : JSON.parse(localStorage.getItem(HEALTH_KEYS.water) || "null");
    } catch (e) {}
    try { fit = JSON.parse(localStorage.getItem(HEALTH_KEYS.fitness) || "null"); } catch (e) {}
    var o = healthOut(water, fit, now);
    if (send({ t: "health", seq: ++seq, since: o.since, water: o.water, workouts: o.workouts })) lastSent.health = key;
  }
  // An app that is open holds its data in memory and would write over
  // ours: what is for it waits until it closes (the next answer).
  function appOpen(id) {
    var open = false;
    Array.prototype.forEach.call(document.querySelectorAll("iframe"), function (f) {
      if ((f.getAttribute("src") || "").indexOf("/" + id + "/") >= 0) open = true;
    });
    return open;
  }
  function takeHealth(m) {
    if (!prefs().health) return;
    var blobs = {}, now = Date.now(), W = root.orosWaterCore;
    Object.keys(HEALTH_KEYS).forEach(function (k) {
      if (appOpen(k)) return;
      try {
        var raw = localStorage.getItem(HEALTH_KEYS[k]);
        blobs[k] = k === "water" && W && W.parse ? W.parse(raw) : JSON.parse(raw || "null");
      } catch (e) { blobs[k] = null; }
    });
    var res = healthIn(blobs, {
      water: "water" in blobs ? m.water : [],
      workouts: "fitness" in blobs ? m.workouts : [],
      steps: "health" in blobs ? m.steps : [],
      vitals: "health" in blobs ? m.vitals : []
    }, now, hcKinds());
    var wrote = false;
    try {
      if (res.water) {
        var W = root.orosWaterCore, w = W && W.parse ? W.parse(JSON.stringify(res.water)) : res.water;
        localStorage.setItem(HEALTH_KEYS.water, JSON.stringify(w));
        wrote = true;
      }
      if (res.fitness) { localStorage.setItem(HEALTH_KEYS.fitness, JSON.stringify(res.fitness)); wrote = true; }
      if (res.health) {
        var H = root.OrosHealthCore, h = H && H.merge ? H.merge(H.emptyData(), res.health) : res.health;
        localStorage.setItem(HEALTH_KEYS.health, JSON.stringify(h));
        wrote = true;
      }
    } catch (e) { return; }
    if (wrote) { try { if (root.orosSync && root.orosSync.markDirty) root.orosSync.markDirty(); } catch (e) {} }
    var p = prefs();
    p.healthIn = { at: now, steps: (m.steps || []).length, water: (m.water || []).length, workouts: (m.workouts || []).length,
                   vitals: Array.isArray(m.vitals) ? m.vitals.length : 0 };
    savePrefs(p);
    emit();
  }

  // Home-screen widget (v4): only while the phone has one (the app's
  // state says how many), at most once a minute unless forced, and
  // only when the rows changed.
  var todayAt = 0, todayBusy = false;
  function pushToday(force) {
    if (!lateOk()) return;                      // BOOT-L1: the cores are not in yet
    var T = root.orosToday, now = Date.now();
    if (!port || !appState || !(appState.widgets > 0) || todayBusy) return;
    if (!T || typeof T.build !== "function") return;
    if (!force && now - todayAt < 60000) return;
    todayAt = now;
    if (strictVeil()) {
      var vd = { day: ymdLocal(now), info: tx("phone.veil.widget", "Hidden while Sensitive work is on"), rows: [] }, vk = fnv(JSON.stringify(vd));
      if (force || lastSent.today !== vk) { if (send({ t: "today", seq: ++seq, data: vd })) lastSent.today = vk; }
      return;
    }
    todayBusy = true;
    T.build().then(function (sum) {
      todayBusy = false;
      var data = widgetData(sum), key = fnv(JSON.stringify(data));
      if (!force && lastSent.today === key) return;
      if (send({ t: "today", seq: ++seq, data: data })) lastSent.today = key;
    }, function () { todayBusy = false; });
  }

  // Calendar and To-Do widgets (v7): only while the phone has one,
  // like the Today widget (at most once a minute unless forced, only
  // when the rows changed). Each kind is read only when its widget is
  // placed; the other one goes as null and the app keeps what it had.
  var agendaAt = 0, agendaBusy = false;
  function pushAgenda(force) {
    if (!lateOk()) return;                      // BOOT-L1: the cores are not in yet
    var T = root.orosToday, now = Date.now();
    if (!port || !appState || !(appState.wcal > 0 || appState.wtodo > 0) || agendaBusy) return;
    if (!T || typeof T.agenda !== "function") return;
    if (!force && now - agendaAt < 60000) return;
    agendaAt = now;
    agendaBusy = true;
    var wantCal = appState.wcal > 0, wantTodo = appState.wtodo > 0;
    if (strictVeil()) {
      agendaBusy = false;
      var va = { cal: wantCal ? [{ d: ymdLocal(now), tm: "", t: tx("phone.veil.widget", "Hidden while Sensitive work is on"), s: "", o: "" }] : null,
                 todo: wantTodo ? [] : null }, vk = fnv(JSON.stringify(va));
      if (force || lastSent.agenda !== vk) { if (send({ t: "agenda", seq: ++seq, cal: va.cal, todo: va.todo })) lastSent.agenda = vk; }
      return;
    }
    function rows(on, id, days) { return on ? T.agenda(id, days).then(null, function () { return []; }) : Promise.resolve(null); }
    Promise.all([rows(wantCal, "calendar", CAL_DAYS), rows(wantTodo, "todo", TODO_DAYS)]).then(function (r) {
      agendaBusy = false;
      var blob = null;
      try { if (wantTodo) blob = JSON.parse(localStorage.getItem("oros-todo-data") || "null"); } catch (e) {}
      var data = agendaData(r[0], r[1], blob), key = fnv(JSON.stringify(data));
      if (!force && lastSent.agenda === key) return;
      if (send({ t: "agenda", seq: ++seq, cal: data.cal, todo: data.todo })) lastSent.agenda = key;
    }, function () { agendaBusy = false; });
  }

  // Ticks from the To-Do widget (v7). The app sends them again on
  // every new channel until they are answered, so each is applied at
  // most once (tickTask leaves a done task alone). To-Do open in a
  // frame holds its data in memory: the tick then goes to it, through
  // the same { done } Today's "Done" uses; closed, the tick is written
  // to its stored copy, which sync pushes like any local change.
  function todoFrame() {
    var out = null;
    Array.prototype.forEach.call(document.querySelectorAll("iframe"), function (f) {
      try {
        if (!out && f.contentWindow && /\/todo\//.test(f.contentWindow.location.pathname) &&
            typeof f.contentWindow.__orosOpenAt === "function") out = f.contentWindow;
      } catch (e) {}
    });
    return out;
  }
  function takeTicks(items) {
    var refs = [], blob = null, wrote = false, now = Date.now(), frame = todoFrame();
    try { blob = JSON.parse(localStorage.getItem("oros-todo-data") || "null"); } catch (e) { return; }
    items.slice(0, 200).forEach(function (x) {
      if (!x || typeof x.ref !== "string" || x.ref.length > 200) return;
      refs.push(x.ref);
      if (typeof x.l !== "string" || typeof x.i !== "string" || !ID_RE.test(x.l) || !ID_RE.test(x.i)) return;
      var at = typeof x.at === "number" && x.at > 0 ? Math.min(x.at, now) : now;
      if (frame) {
        try { frame.__orosOpenAt({ done: { list: x.l, item: x.i } }); } catch (e) {}
        return;
      }
      var r = tickTask(blob, x.l, x.i, at, now);
      if (r.res === "done") wrote = true;
    });
    if (wrote) {
      try { localStorage.setItem("oros-todo-data", JSON.stringify(blob)); } catch (e) { return; }
      try { if (root.orosSync && root.orosSync.markDirty) root.orosSync.markDirty(); } catch (e) {}
    }
    send({ t: "applied", what: "ticks", refs: refs });
    if (wrote || frame) { setTimeout(function () { pushAgenda(true); pushToday(true); pushReminders(false); }, frame ? 1500 : 0); }
  }

  // PW-AF3: logins the person asked Android to save in orOS. They go
  // to Passwords through the shell (memory only), which opens each one
  // in its editor; nothing is stored until Save is pressed there.
  function takeSaves(items) {
    var refs = [];
    items.slice(0, 10).forEach(function (x) {
      if (!x || typeof x.ref !== "string" || x.ref.length > 100) return;
      if (typeof root.__orosPwSave !== "function") return;   // the shell is not ready: the app sends it again
      try { root.__orosPwSave({ url: x.url, app: x.app, user: x.user, pw: x.pw, title: x.title }); } catch (e) {}
      refs.push(x.ref);
    });
    if (refs.length) bioSend({ t: "applied", what: "af-save", refs: refs });
  }

  // Reminders (v3): the next 48 hours, worked out here from the
  // same data and rules as the shell's engines, rung by the app.
  // Reminders the shell already showed (in its inbox) are left out.
  // HANDLED_KEY (this device) lists what the app was given, so the
  // shell leaves those to it: no second OS notification, and no late
  // ring of a Clock alarm the phone already rang.
  function reminderSource() {
    var alarms = [], water = null, todo = null, T = root.t;
    try { alarms = JSON.parse(localStorage.getItem("oros-alarms") || "[]"); } catch (e) {}
    try {
      var W = root.orosWaterCore;
      if (W && W.parse) water = { core: W, data: W.parse(localStorage.getItem(W.STORAGE_KEY)) };
    } catch (e) {}
    try {
      if (root.OrosTodoCore) todo = { core: root.OrosTodoCore, data: JSON.parse(localStorage.getItem("oros-todo-data") || "null") };
    } catch (e) {}
    var habits = null;
    try {
      if (root.OrosHabitsCore) habits = { core: root.OrosHabitsCore, data: JSON.parse(localStorage.getItem("oros-habits-data") || "null") };
    } catch (e) {}
    var health = null;
    try {
      if (root.OrosHealthCore) health = { core: root.OrosHealthCore, data: JSON.parse(localStorage.getItem("oros-health-data") || "null") };
    } catch (e) {}
    function tr(k, d) { var v = typeof T === "function" ? T(k) : ""; return v && v !== k ? v : d; }
    var lang = (document.documentElement.lang || "en").slice(0, 2);
    var out = { alarms: alarms, water: water, todo: todo, habits: habits, health: health, lang: lang,
                alarmTitle: tr("alarm.title", ""), todoTitle: tr("app.todo", "To-Do"),
                habitsTitle: tr("app.habits", "Habits"),
                healthTitle: tr("app.health", "Health") };
    moreSource(out);
    return out;
  }
  // v12: the eight more apps, read as their shell engines read them.
  function readLS(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function moreSource(out) {
    var R = root;
    try {
      var PC = R.OrosPlantsCore, PH = R.OrosPlantsHouse;
      if (PC) {
        var sets = [], raw = readLS("oros-plants-data");
        if (PH) PH.readMirror(readLS(PH.MIRROR_KEY)).forEach(function (g) { if (g.own.plants.length) sets.push(g.own); });
        if (raw && Array.isArray(raw.plants) && raw.plants.length) sets.unshift(PC.merge(raw, raw));
        out.plants = { core: PC, sets: sets, prefs: PC.readPrefs(readLS("oros-plants-prefs")),
                       wx: { data: readLS("oros-weatherapp-data"), cache: readLS("oros-weatherapp-cache"), pref: readLS("oros-weather") } };
      }
    } catch (e) {}
    try {
      var CC = R.OrosChoresCore, CHh = R.OrosChoresHouse;
      if (CC) {
        var cp = CC.readPrefs(readLS("oros-chores-prefs")), craw = readLS("oros-chores-data"), wheels = [];
        if (CHh) wheels = CHh.readMirror(readLS(CHh.MIRROR_KEY));
        if (cp.me && craw && Array.isArray(craw.tasks) && craw.tasks.length) wheels.unshift({ data: CC.mergeChores(craw, craw), me: cp.me });
        out.chores = { core: CC, wheels: wheels.filter(function (w) { return w && w.me; }), prefs: cp };
      }
    } catch (e) {}
    try {
      var GC = R.OrosGarageCore;
      if (GC) {
        var graw = readLS("oros-garage-data");
        if (R.OrosGarageHouse) graw = R.OrosGarageHouse.withShared(graw && Array.isArray(graw.vehicles) ? graw : null);
        out.garage = { core: GC, data: graw, prefs: GC.readPrefs(readLS("oros-garage-prefs")), notified: readLS("oros-garage-notified") || {} };
      }
    } catch (e) {}
    try {
      var PCc = R.OrosPetcareCore;
      if (PCc) {
        var praw = readLS("oros-petcare-data");
        if (R.OrosPetcareHouse) praw = R.OrosPetcareHouse.withShared(praw && Array.isArray(praw.pets) ? praw : null);
        out.petcare = { core: PCc, data: praw, prefs: PCc.readPrefs(readLS("oros-petcare-prefs")), fired: readLS("oros-petcare-fired") || {} };
      }
    } catch (e) {}
    try { if (R.OrosCrmCore) out.crm = { core: R.OrosCrmCore, data: readLS("oros-crm-data") }; } catch (e) {}
    try {
      var IC = R.OrosInvoicesCore, iraw = localStorage.getItem("oros-invoices-data");
      if (IC && iraw) out.invoices = { core: IC, data: IC.parse(iraw) };
    } catch (e) {}
    try { if (R.OrosKanbanCore) out.kanban = { core: R.OrosKanbanCore, data: readLS("oros-kanban-data") }; } catch (e) {}
    try {
      var SC = R.StickiesCore, SH = R.orosStickies;
      if (SC) {
        var sdata = readLS("oros-stickies-data");          // stored copy: never flushes an open editor
        out.stickies = { core: SC, data: sdata && typeof SC.merge === "function" ? SC.merge(sdata, null) : sdata,
                         title: SH && typeof SH.text === "function" ? SH.text("note") : "",
                         empty: SH && typeof SH.text === "function" ? SH.text("note.empty") : "" };
      }
    } catch (e) {}
  }
  // Calendar reminders ring here, whether or not the events are also
  // copied to the phone's Calendar (the copies carry no reminder).
  function calendarReminders(now) {
    var P = root.orosPush;
    if (!P || typeof P.calendarRows !== "function") return [];
    var data = null;
    try { data = JSON.parse(localStorage.getItem(KEYS.calendar) || "null"); } catch (e) {}
    try { return P.calendarRows(data, OCC(), now, now + REM_HOURS * 3600000, (document.documentElement.lang || "en").slice(0, 2)); }
    catch (e) { return []; }
  }
  function pushReminders(force) {
    if (!lateOk()) return;                      // BOOT-L1: the cores are not in yet
    var p = prefs();
    if (!port || !appState || !p.reminders || appState.reminders !== "granted") return;
    var now = Date.now(), raw = "";
    try {
      raw = [localStorage.getItem("oros-alarms"), localStorage.getItem("oros-water-data"),
             localStorage.getItem("oros-todo-data"), localStorage.getItem("oros-notifs"),
             localStorage.getItem("oros-habits-data"), localStorage.getItem("oros-calendar-data"),
             localStorage.getItem("oros-health-data")].join("\n") +
            "\n" + MORE_KEYS.map(function (k) { return localStorage.getItem(k); }).join("\n");
    } catch (e) { return; }
    // Water rows depend on the hour too: recheck every 5 minutes.
    var veil = strictVeil();
    var key = fnv(raw) + ":" + raw.length + ":" + Math.floor(now / 300000) + ":" + zone() + (veil ? ":v" : "");
    if (!force && lastSent.reminders === key) return;
    var shown = {};
    try {
      var N = root.orosNotifs, sl = N && N.getSlice && N.getSlice();
      (sl && Array.isArray(sl.items) ? sl.items : []).forEach(function (it) { if (it && it.dedupKey) shown[it.dedupKey] = 1; });
    } catch (e) {}
    var items = reminderRows(reminderSource(), now).concat(calendarReminders(now))
      .filter(function (r) { return !shown[r.id]; })
      .sort(function (a, b) { return a.at - b.at; });
    // v12: the notification settings count here too, as for Web Push
    // (an app switched off in Settings › Notifications never rings).
    try {
      var N2 = root.orosNotifs;
      if (N2 && N2.getAppToggle) items = items.filter(function (r) { return N2.getAppToggle(r.ns); });
      if (N2 && N2.getSetting && !N2.getSetting("enabled", true)) items = [];
    } catch (e) {}
    items = items.slice(0, 100);
    // APPLOCK-1 W3: a locked app's reminder rings without its text.
    try { if (typeof root.__orosLockMask === "function") items = items.map(root.__orosLockMask); } catch (e) {}
    if (veil) items = veilReminders(items);
    if (!send({ t: "reminders", seq: ++seq, items: items })) return;
    lastSent.reminders = key;
    // Settings shows the next one, so a missing reminder can be told apart from a muted one.
    var q = prefs(), cal = items.filter(function (r) { return r.ns === "calendar"; });
    q.remNext = items.length ? { t: String(items[0].title || "").slice(0, 80), at: items[0].at } : null;
    q.remCal = cal.length;
    savePrefs(q);
    var h = handled(), keep = {};
    Object.keys(h).forEach(function (id) { if (h[id] > now - 2 * 86400000) keep[id] = h[id]; });
    items.forEach(function (r) { keep[r.id] = r.at; });
    try { localStorage.setItem(HANDLED_KEY, JSON.stringify(keep)); } catch (e) {}
  }
  function handled() {
    try {
      var h = JSON.parse(localStorage.getItem(HANDLED_KEY) || "{}");
      return h && typeof h === "object" ? h : {};
    } catch (e) { return {}; }
  }

  function onAppMessage(ev) {
    var m = null;
    try { m = JSON.parse(typeof ev.data === "string" ? ev.data : ""); } catch (e) { return; }
    if (!m || typeof m !== "object") return;
    if (m.t === "state") {
      appState = {
        contacts: m.contacts === "granted" ? "granted" : (m.contacts === "denied" ? "denied" : "ask"),
        calendar: m.calendar === "granted" ? "granted" : (m.calendar === "denied" ? "denied" : "ask"),
        reminders: m.reminders === "granted" ? "granted" : (m.reminders === "denied" ? "denied" : (m.reminders === "ask" ? "ask" : "")),
        exact: m.exact === true,
        widgets: Math.max(0, Math.min(50, m.widgets | 0)),
        wcal: Math.max(0, Math.min(50, m.wcal | 0)),
        wtodo: Math.max(0, Math.min(50, m.wtodo | 0)),
        health: ["granted", "some", "ask", "denied", "update", "unavailable"].indexOf(m.health) >= 0 ? m.health : "",
        drive: m.drive === true,
        rec: typeof m.rec === "boolean" ? m.rec : null,   // QS-REC-1: null = an app that cannot record
        app: typeof m.app === "string" ? m.app.slice(0, 20) : "",
        af: afState(m.af),
        gh: ghState(m.gh)
      };
      clipOk = m.clip === true;
      nfcCan = ["ok", "off", "none"].indexOf(m.nfc) >= 0 ? m.nfc : "";
      emit();
      ghSettle();
      pushAll(true);
    } else if (m.t === "pw-bio") {
      bioIn(m);
    } else if (m.t === "nfc") {
      nfcIn(m);
    } else if (m.t === "af-keys") {
      var k1 = typeof m.idx === "string" ? m.idx : "", k2 = typeof m.names === "string" ? m.names : "";
      var B64 = /^[A-Za-z0-9+/]+={0,2}$/;
      afKeys = B64.test(k1) && B64.test(k2) && k1.length < 1200 && k2.length < 1200 && k1 !== k2 ? { idx: k1, names: k2 } : null;
      setAf(afState(m.af));
      emit();
    } else if (m.t === "af-state") {
      setAf(afState(m.af));
      if (typeof m.pkg === "string" && BIO_PKG.test(m.pkg)) afPkg = m.pkg;
      clipOk = m.clip === true;
      nfcCan = ["ok", "off", "none"].indexOf(m.nfc) >= 0 ? m.nfc : "";
      emit();
    } else if (m.t === "done" && m.what === "af-index") {
      setAf(afState(m.af));
      emit();
    } else if (m.t === "error" && (m.what === "af-index" || m.what === "af-keys")) {
      var a0 = appState ? appState.af : afSolo;
      if (!a0) { a0 = afState({}); setAf(a0); }
      a0.err = String(m.msg || "error").slice(0, 120);
      emit();
    } else if ((m.t === "done" || m.t === "error") && m.what === "clip") {
      clipDone(m);
    } else if (m.t === "health-in") {
      takeHealth(m);
    } else if (m.t === "ticks" && Array.isArray(m.items)) {
      takeTicks(m.items);
    } else if (m.t === "af-save" && Array.isArray(m.items)) {
      takeSaves(m.items);
    } else if (m.t === "changes" && (m.what === "calendar" || m.what === "contacts") && Array.isArray(m.items)) {
      takeChanges(m.what, m.items);
    } else if ((m.t === "done" || m.t === "error") && (m.what === "contacts" || m.what === "calendar" || m.what === "reminders" || m.what === "health")) {
      var p = prefs();
      p[m.what + "At"] = Date.now();
      p[m.what + "Err"] = m.t === "error" ? String(m.msg || "error").slice(0, 120) : "";
      if (m.t === "done") p[m.what + "N"] = (m.added | 0) + (m.updated | 0) + (m.kept | 0);
      savePrefs(p);
      if (m.t === "error") lastSent[m.what] = null;
      emit();
    }
  }

  function setAf(a) { if (appState) appState.af = a; else afSolo = a; }
  // PW-AF2: what the app says about Passwords autofill on this phone.
  function afState(a) {
    if (!a || typeof a !== "object") return null;
    // via "pass" (v13, PW-AF6): orOS Passwords fills on this phone and
    // these are its keys and state; the orOS app only passes the copy on.
    return { svc: a.svc === true, keys: a.keys === true, stored: a.stored === true,
             at: typeof a.at === "number" && a.at > 0 ? a.at : 0,
             via: a.via === "pass" ? "pass" : "",
             err: typeof a.err === "string" ? a.err.slice(0, 120) : "" };
  }

  // Phone → orOS: Calendar / Contacts is the data's writer when it is
  // open, so an open app reloads after the write (frames expose
  // __orosPhoneReload); closed, the write plus markDirty is what its
  // sync slice (a localStorage proxy) pushes, like any local change.
  // The app sends the same dirty rows again until it has our answer
  // (after each snapshot and each state), so one change can arrive
  // two or three times. Each one is applied once: TAKEN_KEY (this
  // device only) remembers recent changes by kind + content hash, and
  // a repeat is only answered again, with the id it got the first time.
  function takeChanges(kind, items) {
    if (!prefs()[kind]) return;
    var taken = readTaken();
    var now = Date.now();
    taken = taken.filter(function (x) { return now - (+x[2] || 0) < TAKEN_MS; });
    var split = splitTaken(kind, items, taken, now);
    var res = { refs: [], ids: null };
    if (split.fresh.length) {
      try {
        res = kind === "contacts" ? applyContactChanges(readBlob(kind), split.fresh, now)
                                  : applyCalendarChanges(readBlob(kind), split.fresh, now);
        localStorage.setItem(KEYS[kind], JSON.stringify(res.blob));
      } catch (e) { return; }
      split.fresh.forEach(function (c) {
        taken.push([takenKey(kind, c), (res.ids && res.ids[c.ref]) || "", now]);
      });
      try { localStorage.setItem(TAKEN_KEY, JSON.stringify(taken.slice(-MAX_TAKEN))); } catch (e) {}
      try { if (root.orosSync && root.orosSync.markDirty) root.orosSync.markDirty(); } catch (e) {}
      Array.prototype.forEach.call(document.querySelectorAll("iframe"), function (f) {
        try { if (f.contentWindow && typeof f.contentWindow.__orosPhoneReload === "function") f.contentWindow.__orosPhoneReload(kind); } catch (e) {}
      });
    }
    var refs = split.refs.concat(res.refs);
    var ids = Object.assign({}, split.ids, res.ids || {});
    send(kind === "contacts" ? { t: "applied", what: kind, refs: refs, ids: ids } : { t: "applied", what: kind, refs: refs });
    if (split.fresh.length) push(kind, true);
  }
  function readTaken() {
    try {
      var t = JSON.parse(localStorage.getItem(TAKEN_KEY) || "[]");
      return Array.isArray(t) ? t.filter(function (x) { return Array.isArray(x) && typeof x[0] === "string"; }) : [];
    } catch (e) { return []; }
  }

  // The app's first message carries the port. Chromium posts it to the
  // main frame from the browser itself, with no source window; what it
  // puts in ev.origin differs between browsers and versions (seen: the
  // relationship check passes, the port arrives, but not with this
  // origin), so a source-less port is accepted from any origin. Frames
  // and other windows always have a source, so they never pass; a port
  // posted by this window to itself must carry this origin.
  // A newer port replaces the older one: the app opens a new channel
  // when it is launched again while this page stays loaded.
  root.addEventListener("message", function (ev) {
    if (!ev.ports || !ev.ports[0]) return;
    var o = ev.origin;
    if (ev.source ? (ev.source !== root || o !== root.location.origin) : false) {
      console.warn("[phone] port from " + o + " ignored");
      return;
    }
    if (port) { try { port.onmessage = null; port.close(); } catch (e) {} }
    port = ev.ports[0];
    lastSent = {};
    port.onmessage = onAppMessage;
    // "o" is diagnostics only: what this browser reports as the origin.
    send({ t: "state", o: String(o).slice(0, 80) });
    send({ t: "seen", v: !document.hidden });
    emit();
    if (!timer) {
      // "seen" tells the app orOS is on screen: it then leaves the
      // reminders to the page, which shows its own.
      timer = setInterval(function () { if (!document.hidden) { pushAll(false); send({ t: "seen", v: true }); } }, 15000);
      // Back on screen: send what changed here, and ask the app for
      // what changed on the phone meanwhile (it answers state + changes).
      document.addEventListener("visibilitychange", function () {
        send({ t: "seen", v: !document.hidden });
        if (!document.hidden) { pushAll(false); send({ t: "state" }); }
        // leaving: the widget gets the latest, and so do the reminders
        // (a timer or alarm set in the last 15 s must reach the app)
        else { todayAt = 0; agendaAt = 0; pushToday(false); pushAgenda(false); pushReminders(false); }
      });
    }
  });

  root.orosPhone = {
    ready: function () {
      var a = phoneAdd; phoneAdd = null; deliverAdd(a);
      var o = phoneOpen; phoneOpen = null;
      if (o && root.orosNotifs && typeof root.orosNotifs.openLink === "function") root.orosNotifs.openLink(o);
      var q = phoneQuick; phoneQuick = null;
      if (q && !q[0] && q[1] === "event") {
        if (typeof root.__orosOpenCalendarNew === "function") root.__orosOpenCalendarNew({ date: ymdLocal(Date.now()) });
      } else if (q && !q[0]) { if (typeof root.__orosOpenCmdBar === "function") root.__orosOpenCmdBar(); }
      else if (q && typeof root.__orosOpenAt === "function") root.__orosOpenAt(q[0], q[1]);
      var dn = phoneDone; phoneDone = null;
      if (dn && typeof root.__orosOpenAt === "function") root.__orosOpenAt("todo", { done: dn });
    },
    // The same reminder rows, for Web Push (webpush.js): a longer
    // horizon, rung by the browser's push service instead of the app.
    kanbanDue: kanbanDue,             // v12: shell.js kanbanCheckTick counts the same cards
    reminderRows: function (now, hours, max) {
      var src = reminderSource();
      src.hours = hours; src.max = max;
      return reminderRows(src, now);
    },
    // True when the app was given this reminder (shell dedupKey): the
    // shell then shows it in orOS only, never as a second OS one.
    handles: function (dedupKey) { return !!prefs().reminders && typeof dedupKey === "string" && dedupKey in handled(); },
    available: function () { return !!port; },
    healthInfo: function () { return prefs().healthIn || null; },
    state: function () { return appState; },
    enabled: function (kind) { return !!prefs()[kind]; },
    lastSync: function (kind) {
      var p = prefs(), o = { at: p[kind + "At"] || 0, n: p[kind + "N"] || 0, err: p[kind + "Err"] || "" };
      if (kind === "reminders") { o.next = p.remNext || null; o.cal = p.remCal | 0; }
      return o;
    },
    setEnabled: function (kind, on) {
      if (!KEYS[kind] && kind !== "reminders" && kind !== "health") return;
      var p = prefs();
      p[kind] = !!on;
      savePrefs(p);
      lastSent[kind] = null;
      if (kind === "reminders" && !on) { try { localStorage.removeItem(HANDLED_KEY); } catch (e) {} }
      if (on) { if (kind === "reminders") pushReminders(true); else if (kind === "health") pushHealth(true); else push(kind, true); }
      else send({ t: "clear", what: kind });
      emit();
    },
    // Must run inside a click: Chrome opens the app's permission screen
    // for an intent: link only on a user gesture. The app answers with
    // a fresh {t:"state"} when the person comes back.
    askPermission: function (kind) {
      if (!port || !PERM_URL[kind]) return;
      root.location.href = PERM_URL[kind];
    },
    refresh: function () { if (port) send({ t: "state" }); else bioSend({ t: "af-state" }); },
    // QS-REC-1: the orOS app records the phone's screen (Chrome on Android
    // cannot share it with a page). canRec: this app knows how; rec(mic):
    // inside a tap, starts it (Android asks first) or stops a running one.
    canRec: function () { return !!(port && appState && appState.rec !== null && appState.rec !== undefined); },
    rec: function (mic) {
      if (!port || !appState || appState.rec === null) return false;
      root.location.href = "intent://start" + (mic ? "?mic=1" : "") + "#Intent;scheme=oros-rec;package=online.useoros.twa;end";
      return true;
    },
    // ΑΥΤ-7 NEAR-A: the orOS app's own "Files nearby" screen (LocalSend on
    // the same Wi-Fi; Chrome cannot open UDP or a server). Inside a tap.
    canNear: function () { return !!(port && appState && appState.near === true); },
    near: function () {
      if (!port || !appState || appState.near !== true) return false;
      root.location.href = "intent://open#Intent;scheme=oros-near;package=online.useoros.twa;end";
      return true;
    },
    // Passwords autofill (PW-AF2). The Passwords app seals its lists
    // with the keys from afKeys() (passwords/afindex.js) and hands them
    // over; this file never sees a value.
    // The orOS app (port), or the single app "orOS Passwords" (v10,
    // through its top page).
    afAvailable: function () { var h = bioHost(); return !!port || !!(h && h.available()); },
    afInfo: function () { return (appState ? appState.af : afSolo) || null; },
    afKeys: function () { return afKeys; },
    afAskKeys: function () { return bioSend({ t: "af-keys" }); },
    afSend: function (sealed) {
      if (!sealed || !sealed.idx || !sealed.names) return false;
      var k = typeof sealed.k === "string" && /^[A-Za-z0-9+/=]{16,40}$/.test(sealed.k) ? sealed.k : "";
      return bioSend({ t: "af-index", seq: ++seq, idx: sealed.idx, names: sealed.names, at: Date.now(), k: k });
    },
    afClear: function () { afKeys = null; return bioSend({ t: "clear", what: "af" }); },
    // Must run inside a click (an intent: link, like askPermission).
    afSettings: function () {
      if (port) { root.location.href = PERM_URL.autofill; return; }
      var h = bioHost();
      // The single app is always orOS Passwords: the link must not wait
      // for its first af-state answer.
      if (h) h.go("intent://autofill#Intent;scheme=oros-permission;package=" + (afPkg || "online.useoros.passwords") + ";end");
    },
    // PW-CLIP (v14): Passwords copies a secret through the app, marked
    // sensitive (Android shows dots in its copy preview) and cleared by
    // the app after ms. Resolves false when the app cannot, did not
    // answer or failed: the caller then copies the plain web way.
    clipAvailable: function () { return clipCan(); },
    clip: function (text, ms) {
      text = typeof text === "string" ? text : "";
      if (!text || text.length > CLIP_MAX || !clipCan()) return Promise.resolve(false);
      var n = ++seq;
      return new Promise(function (ok) {
        if (!bioSend({ t: "clip", op: "set", seq: n, text: text, ms: Math.max(0, Math.floor(Number(ms) || 0)) })) { ok(false); return; }
        clipWait[n] = { ok: ok, timer: setTimeout(function () { if (clipWait[n]) { delete clipWait[n]; ok(false); } }, CLIP_WAIT_MS) };
      });
    },
    clipClear: function () { return clipOk && bioSend({ t: "clip", op: "clear", seq: ++seq }); },
    // GATE-PHONE (v16): the hidden orOS for the Gate. info() = null (an
    // app without it) | {can, on, running}; set(on) resolves the new
    // info (null: no answer), rejects gh-none | gh-strict | gh-nosync
    // (sync is not connected and unlocked here: nothing to hand over).
    gateHost: {
      info: function () { return appState && appState.gh || null; },
      set: function (on) { return ghSet(!!on, "gate"); },
      // GP-3: the phone's notifications from the hidden orOS (same tap rule)
      setNotify: function (on) { return ghSet(!!on, "notify"); },
      // GP-2: Android's own "no battery limits" question; must run inside a tap
      battery: function () {
        var g = appState && appState.gh;
        if (!port || !g || !(g.on || g.notify) || g.batt) return false;
        try { root.location.href = "intent://battery#Intent;scheme=oros-gate;package=online.useoros.twa;end"; } catch (e) { return false; }
        return true;
      }
    },
    // PW-K6 (v15): read a contactless card (number, "MM/YY", name if the
    // chip has one) in the orOS app or orOS Passwords. nfc() = "ok" |
    // "off" (NFC turned off) | "none" | "" (no app). nfcRead() must run
    // inside a tap; rejects nfc-off | nfc-unavailable | nfc-cancel |
    // nfc-timeout | nfc-no-nfc | nfc-unread.
    nfc: function () { return nfcCan; },
    nfcRead: function () { return nfcRead(); },
    // Passwords: unlock with fingerprint or face (PW-BIO, v9). Works in
    // the orOS app and in the single app "orOS Passwords". The screen
    // lock (lock.js, LK-BIO) uses it too with its own kid and use "lock".
    bio: {
      available: function () { var h = bioHost(); return !!port || !!(h && h.available()); },
      info: function () { return bioInfo; },
      refresh: function () { return bioSend({ t: "pw-bio", op: "state" }); },
      seal: function (kid, use) { return bioAsk("seal", kid, use); },
      open: function (kid, use) { return bioAsk("open", kid, use); },
      clear: function (kid) { return BIO_KID.test(String(kid)) && bioSend({ t: "pw-bio", op: "clear", kid: kid }); }
    },
    // Returns an "off" function: an app frame calls it when it closes.
    onChange: function (fn) {
      if (typeof fn !== "function") return function () {};
      listeners.push(fn);
      return function () { listeners = listeners.filter(function (f) { return f !== fn; }); };
    }
  };
})(typeof window !== "undefined" ? window : null);
