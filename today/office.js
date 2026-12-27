// ============================================================
// orOS Πίνακας — the office overview and the one queue (BR-TODAY-91,
// OrosTodayOffice v1.0.0)
// ------------------------------------------------------------
// Chris 2026-12-27: «Να είναι πλήρως ισότιμα. Το ένα είναι
// "εναλλακτικό skin" του άλλου.» The Dashboard and the Village read
// the same office files (Claude/Κοινό/shared/office/<slug>.json,
// central office contract v1) and give the same features. The shared
// list is Claude/Κοινό/shared/office/PARITY.md; this file covers:
//   - P1 the projects overview: every project with its state (waits
//     on you / working / quiet / silent), its wing, its last update
//     and a count (P29: a count only, no score);
//   - P2 a project's detail: waiting, working, done in 7 days,
//     routines, team, outside, ready, products, growth;
//   - P3 one queue of what waits on you, in four tabs (decisions, last
//     step, outside the team, ready), deadline first, then the oldest,
//     ties by the projects' order;
//   - P4 the 4-day rule: an item counts only while its file's
//     `updated` or its own `checked` is at most 4 days old; the rest
//     shows apart, uncounted, «unconfirmed»; «✅ Done» drops an item
//     until its project rewrites its file;
//   - P5 «Not now» for 1, 3 or 7 days;
//   - P6 «Today's three» (about 20 minutes; an item without minutes
//     counts 7) and, once a day, a reminder of the items 3+ days old;
//   - P7 «✅ Done» / «👁 Seen» to the project's inbox, preview first
//     (a keyed append through orosGate.note; information, never an
//     approval);
//   - P8 «🔎 What happened?»: open the thread, «📋 Give to Claude»,
//     «🧵 Start a thread», an answer to the inbox;
//   - P11 who waits for whom (waits_on);
//   - P12 / P13 the IT room and the accounts room (routines by
//     service, failed or with issues first);
//   - P27 the routines of the next 24 hours.
// The office files are read once, by today/village.js
// (OrosTodayVillage.readOffice, at most every 5 minutes). The marks
// (done, not now, the day's reminder) stay on this device
// ("oros-today-office"), as the rest of the Dashboard's layout does;
// the inbox entry is what the project reads.
// Plain text only (textContent); links https only, opened with
// noopener. Under Sensitive work the titles stay out. No amounts and
// no customer names (the contract keeps them out of office files).
// EN + EL. The pure part (module.exports in node) is tested in
// tests/today-office.test.js.
// ============================================================
(function (root) {
  "use strict";

  // ---------- 1. Pure part ----------
  var VERSION = "1.0.0";
  var DAY = 86400000, FRESH_MS = 4 * DAY, QUIET_MS = 7 * DAY, OLD_DAYS = 3, THREE_MIN = 20, NO_MIN = 7;
  // The projects of the central office (CONTRACT-v1 slugs) in the
  // order that breaks ties in the queue (Λ43), with the names their
  // inbox files carry, until a project's own file says them.
  var PROJECTS = ["oros", "null-jsfx", "noxpress", "waymark", "soffitta", "tablo", "frigoplus", "thebabyland", "lexifly",
                  "audio-works", "koulaxizis", "pmail", "glarolykoi"];
  var NAMES = { oros: "orOS", "null-jsfx": "NULL JSFX", noxpress: "Noxpress", waymark: "Waymark", soffitta: "Soffitta", tablo: "Tablo",
                frigoplus: "Frigoplus", thebabyland: "TheBabyLand", lexifly: "Lexifly", "audio-works": "Audio Works",
                koulaxizis: "Koulaxizis", pmail: "Pmail",
                glarolykoi: "Γλαρόλυκοι" };   // i18n-inline-ok: a project's own name, as its inbox file is named
  var WING_OF = { oros: "software", "null-jsfx": "software", noxpress: "software", waymark: "software", soffitta: "software", tablo: "software",
                  frigoplus: "clients", thebabyland: "clients", lexifly: "clients", "audio-works": "sound", koulaxizis: "personal", pmail: "personal",
                  glarolykoi: "publishing" };
  var WINGS = ["software", "clients", "sound", "personal", "publishing"];
  var TABS = ["dec", "last", "out", "ready"];
  // Without a service, the rooms guess from the routine's name (the
  // contract: «Without it, the annexes guess from the routine name»).
  // i18n-inline-ok: words to match in routine names in any language, not shown text
  var IT_RE = /backup|secur|cve|depend|\bci\b|link|health|token|relay|cert|uptime|upgrade|ασφαλ|εξαρτησ|συνδεσμ|υγεια|πιστοποιητ|αναβαθμ/;
  // i18n-inline-ok: words to match in routine names in any language, not shown text
  var ACC_RE = /invoice|sales|stats|budget|account|revenue|tax|τιμολογ|πωλησ|στατιστ|προυπολογ|λογιστ|εσοδ|εξοδ|φορολογ|ταμει/;

  function rank(p) { var i = PROJECTS.indexOf(p); return i < 0 ? 99 : i; }
  function fold(v) { return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\u03c2/g, "\u03c3"); }
  function hash(s) {
    var h = 5381;
    s = String(s || "");
    for (var i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }
  function keyOf(p, tab, title) { return p + ":" + tab + ":" + hash(title); }
  function ymdOf(ms) {
    var d = new Date(ms);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function days(a, b) {
    var x = /^(\d{4})-(\d{2})-(\d{2})$/.exec(a || ""), y = /^(\d{4})-(\d{2})-(\d{2})$/.exec(b || "");
    if (!x || !y) return 0;
    return Math.round((Date.UTC(+y[1], +y[2] - 1, +y[3]) - Date.UTC(+x[1], +x[2] - 1, +x[3])) / DAY);
  }
  // P4: an item counts while its file or its own check is ≤ 4 days old.
  function confirmed(updated, checked, now) {
    return !!(updated && now - updated <= FRESH_MS && updated - now <= DAY) || !!(checked && now - checked <= FRESH_MS && checked - now <= DAY);
  }
  function cleanMarks(m) {
    var o = { done: {}, snooze: {}, remind: "" };
    if (!m || typeof m !== "object") return o;
    if (m.done && typeof m.done === "object") Object.keys(m.done).slice(0, 400).forEach(function (k) { if (typeof m.done[k] === "number") o.done[k] = m.done[k]; });
    if (m.snooze && typeof m.snooze === "object") Object.keys(m.snooze).slice(0, 400).forEach(function (k) { if (typeof m.snooze[k] === "number") o.snooze[k] = m.snooze[k]; });
    if (typeof m.remind === "string" && /^\d{4}-\d{2}-\d{2}$/.test(m.remind)) o.remind = m.remind;
    return o;
  }
  // P3 + P4 + P5: the one queue. → { items (counted, sorted), unconf
  // (sorted, uncounted), tabs { dec, last, out, ready } counts,
  // snoozed, marked }
  function queue(offices, now, marks) {
    marks = cleanMarks(marks);
    var all = [];
    (offices || []).forEach(function (o) {
      function add(tab, x, extra) {
        var it = { key: keyOf(o.p, tab, x.title), p: o.p, name: o.name, chan: o.chan || "", tab: tab, title: x.title,
                   kind: x.kind || "", since: x.since || "", deadline: x.deadline || "", minutes: x.minutes || 0,
                   blocks: x.blocks || "", link: x.link || "", checked: x.checked || 0, updated: o.updated };
        if (extra) Object.keys(extra).forEach(function (k) { it[k] = extra[k]; });
        all.push(it);
      }
      (o.waiting || []).forEach(function (x) { add(x.last ? "last" : "dec", x); });
      (o.routines || []).forEach(function (r) {
        if (r.result !== "failed" && r.result !== "issues") return;
        add("dec", { title: r.name, kind: "routine", since: r.last ? ymdOf(r.last) : "", link: r.link, checked: r.last }, { result: r.result, note: r.note });
      });
      (o.outside || []).forEach(function (x) {
        add("out", { title: x.title, since: x.asked, deadline: x.deadline || x.follow, link: x.link, checked: x.checked }, { who: x.who, draft: x.draft, follow: x.follow });
      });
      (o.ready || []).forEach(function (x) { add("ready", x, { ready: x.kind }); });
    });
    var out = { items: [], unconf: [], tabs: { dec: 0, last: 0, out: 0, ready: 0 }, snoozed: 0, marked: 0 };
    all.forEach(function (x) {
      if (marks.done[x.key] !== undefined && marks.done[x.key] === x.updated) { out.marked++; return; }
      if (marks.snooze[x.key] > now) { out.snoozed++; return; }
      if (x.kind === "routine" ? confirmed(x.updated, 0, now) : confirmed(x.updated, x.checked, now)) { out.items.push(x); out.tabs[x.tab]++; }
      else out.unconf.push(x);
    });
    function cmp(a, b) {
      if (a.deadline !== b.deadline) return !a.deadline ? 1 : !b.deadline ? -1 : a.deadline < b.deadline ? -1 : 1;
      if (a.since !== b.since) return !a.since ? 1 : !b.since ? -1 : a.since < b.since ? -1 : 1;
      return rank(a.p) - rank(b.p) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0);
    }
    out.items.sort(cmp);
    out.unconf.sort(cmp);
    return out;
  }
  // P6: today's three (≈ 20 minutes; no minutes = 7) from the counted
  // queue, outside-the-team items left out (they wait on others).
  function three(items) {
    var list = [], sum = 0;
    (items || []).forEach(function (x) {
      if (list.length >= 3 || x.tab === "out") return;
      var m = x.minutes || NO_MIN;
      if (list.length && sum + m > THREE_MIN) return;
      list.push(x);
      sum += m;
    });
    return { list: list, minutes: sum };
  }
  // P6: the items that wait 3 days or more (the day's reminder).
  function old(items, today) {
    return (items || []).filter(function (x) { return x.tab !== "out" && x.since && days(x.since, today) >= OLD_DAYS; });
  }
  // P1 + P29: every project with its state and counts, by wing.
  function overview(offices, now, marks) {
    var q = queue(offices, now, marks), by = {};
    (offices || []).forEach(function (o) { by[o.p] = o; });
    var slugs = PROJECTS.slice();
    Object.keys(by).sort().forEach(function (p) { if (slugs.indexOf(p) < 0) slugs.push(p); });
    return slugs.map(function (p) {
      var o = by[p] || null;
      var mine = q.items.filter(function (x) { return x.p === p; }), un = q.unconf.filter(function (x) { return x.p === p; }).length;
      var wait = mine.filter(function (x) { return x.tab !== "out"; }).length;
      var work = o ? (o.working || []).length : 0;
      var state = !o || !o.updated || now - o.updated > QUIET_MS ? "silent" : wait ? "wait" : work ? "work" : "quiet";
      return { p: p, name: o ? o.name : (NAMES[p] || p), wing: (o && o.wing) || WING_OF[p] || "software", state: state, file: !!o,
               updated: o ? o.updated : 0, wait: wait, out: mine.length - wait, unconf: un, work: work,
               bad: o ? (o.routines || []).filter(function (r) { return r.result === "failed" || r.result === "issues"; }).length : 0 };
    }).sort(function (a, b) { return WINGS.indexOf(a.wing) - WINGS.indexOf(b.wing) || rank(a.p) - rank(b.p) || (a.name < b.name ? -1 : 1); });
  }
  // P2: one project's detail, done of the last 7 days only.
  function detail(o, today) {
    if (!o) return null;
    return {
      p: o.p, name: o.name, wing: o.wing || WING_OF[o.p] || "", updated: o.updated, chan: o.chan || "",
      waiting: (o.waiting || []).slice(), working: (o.working || []).slice(),
      done: (o.done || []).filter(function (x) { var d = days(x.at, today); return x.at && d >= 0 && d <= 7; }),
      routines: (o.routines || []).slice(), team: (o.team || []).slice(), outside: (o.outside || []).slice(),
      ready: (o.ready || []).slice(), products: (o.products || []).slice(), growth: o.growth || null
    };
  }
  // P11: who waits for whom: per project that holds others up, the
  // items it holds, most first.
  function waitsFor(offices) {
    var by = {}, names = {};
    (offices || []).forEach(function (o) { names[o.p] = o.name; });
    (offices || []).forEach(function (o) {
      (o.waiting || []).concat(o.working || []).forEach(function (x) {
        if (!x.waitsOn || x.waitsOn === o.p) return;
        var g = by[x.waitsOn] || (by[x.waitsOn] = { to: x.waitsOn, toName: names[x.waitsOn] || NAMES[x.waitsOn] || x.waitsOn, items: [] });
        g.items.push({ p: o.p, name: o.name, title: x.title, link: x.link || "" });
      });
    });
    return Object.keys(by).map(function (k) {
      var g = by[k];
      g.from = g.items.map(function (x) { return x.name; }).filter(function (n, i, a) { return a.indexOf(n) === i; });
      return g;
    }).sort(function (a, b) { return b.items.length - a.items.length || rank(a.to) - rank(b.to); });
  }
  // P12 / P13: the routines of a room ("it" | "acc"), failed first,
  // then with issues, then by the next run.
  function room(offices, svc) {
    var re = svc === "it" ? IT_RE : ACC_RE, out = [];
    (offices || []).forEach(function (o) {
      (o.routines || []).forEach(function (r) {
        if (r.service ? r.service !== svc : !re.test(fold(r.name))) return;
        out.push({ p: o.p, name: o.name, routine: r.name, result: r.result, note: r.note, next: r.next, last: r.last, link: r.link });
      });
    });
    var w = { failed: 0, issues: 1 };
    return out.sort(function (a, b) {
      var x = w[a.result] !== undefined ? w[a.result] : 2, y = w[b.result] !== undefined ? w[b.result] : 2;
      return x - y || (a.next || 9e15) - (b.next || 9e15) || rank(a.p) - rank(b.p);
    });
  }
  // P27: the routines that run in the next 24 hours.
  function next24(offices, now) {
    var out = [];
    (offices || []).forEach(function (o) {
      (o.routines || []).forEach(function (r) {
        if (r.next > now && r.next - now <= DAY) out.push({ p: o.p, name: o.name, routine: r.name, next: r.next, link: r.link, result: r.result });
      });
    });
    return out.sort(function (a, b) { return a.next - b.next || rank(a.p) - rank(b.p); });
  }
  // P7 / P8: one entry for the project's inbox (the shared inbox
  // protocol: a header with the id, «Status: NEW», the text). kind:
  // "done" | "seen" | "answer". Information from the owner's own
  // press; it approves nothing.
  function entry(kind, now, rnd, item, line, zone) {
    var d = new Date(now), stamp = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());
    var key = "oros-" + stamp + "-pinakas-" + (kind === "answer" ? "answer" : "seen") + "-" + String(rnd || "").replace(/[^a-z0-9]/g, "").slice(0, 8);
    var hm = stamp.slice(0, 4) + "-" + stamp.slice(4, 6) + "-" + stamp.slice(6) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
    var what = kind === "done" ? "✅ Done" : kind === "seen" ? "👁 Seen" : "Answer";
    var list = item.tab === "out" ? "outside" : item.tab === "ready" ? "ready" : item.kind === "routine" ? "routines" : "waiting";
    var one = function (s, n) { s = String(s || "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim(); return Array.from(s).slice(0, n).join(""); };
    // i18n-inline-ok: the shared inbox header names the Dashboard by its Greek name, as the other projects read it
    var text = "\n## " + hm + (zone ? " " + one(zone, 40) : "") + " · from orOS / Πίνακας · id " + key + "\n" +
      "Status: NEW\n" +
      (kind === "answer"
        ? "Answer from the owner, in his own words, about this one item only: «" + one(line, 600) + "»\n"
        : "Done / seen (the owner's own press, information only, not approval): " + what + "\n" +
          (line ? "Test note from the owner (information only, not approval): «" + one(line, 200) + "»\n" : "")) +
      "Item: «" + one(item.title, 120) + "» in office/" + one(item.p, 40) + ".json " + list + "\n" +
      "Check it on your next run and update or drop the item (CONTRACT-v1 «Done / seen»).\n" +
      "Approved by the owner: no, this entry approves nothing else.\n";
    return { key: key, text: text };
  }
  // P8: what «Give to Claude» and «Start a thread» hand over.
  function prompt(item, lang) {
    var el = lang === "el";
    var where = item.tab === "out" ? (el ? "περιμένει κάποιον εκτός ομάδας" : "waits on someone outside the team")
      : item.tab === "ready" ? (el ? "είναι έτοιμο να βγει" : "is ready to go out")
      : item.kind === "routine" ? (el ? "είναι ρουτίνα με πρόβλημα" : "is a routine with a problem")
      : (el ? "περιμένει εμένα" : "waits on me");
    // i18n-inline-ok: the words handed to Claude in the owner's language (both languages are here)
    return (el ? "Project " + item.name + ": «" + item.title + "» " + where + (item.since ? " από " + item.since : "") + ". "
               + "Τι έγινε μέχρι τώρα και τι χρειάζεσαι από μένα;" + (item.link ? " Νήμα: " + item.link : "")
               : "Project " + item.name + ": «" + item.title + "» " + where + (item.since ? " since " + item.since : "") + ". "
               + "What has happened so far and what do you need from me?" + (item.link ? " Thread: " + item.link : ""));
  }
  var core = { VERSION: VERSION, PROJECTS: PROJECTS, NAMES: NAMES, TABS: TABS, FRESH_MS: FRESH_MS, keyOf: keyOf, hash: hash,
               confirmed: confirmed, cleanMarks: cleanMarks, queue: queue, three: three, old: old, overview: overview, detail: detail,
               waitsFor: waitsFor, room: room, next24: next24, entry: entry, prompt: prompt, days: days };
  if (typeof module !== "undefined" && module.exports) module.exports = core;
  if (!root || !root.document) return;

  // ---------- 2. Words (EN + EL) ----------
  var W = {
    en: {
      "w.office": "Projects overview", "d.office": "Every project with what waits on you, what is running and when it last wrote, by wing",
      "w.queue": "What waits on you", "d.queue": "One queue from every project: decisions, last steps, outside the team, ready; deadline first",
      "w.three": "Today's three", "d.three": "Three items from the queue for about 20 minutes, and a reminder of what waits 3+ days",
      "w.waitsfor": "Who waits for whom", "d.waitsfor": "Projects held up by another project, the one that holds up the most first",
      "w.itroom": "IT room", "d.itroom": "Security, backup, link and health routines of every project, failed first",
      "w.accroom": "Accounts room", "d.accroom": "Invoice, sales, stats and budget routines of every project, failed first",
      "w.next24": "Next 24 hours", "d.next24": "The projects' routines that run in the next 24 hours",
      "o.wait": "Reading…", "o.nofiles": "No office files in {f} yet.", "o.none": "Nothing here now.",
      "o.hidden": "{n} items (titles hidden during Sensitive work)",
      "st.wait": "waits on you", "st.work": "working", "st.quiet": "quiet", "st.silent": "silent",
      "o.sum": "{w} wait on you · {k} working", "o.upd": "wrote {d}", "o.nofile": "no file yet", "o.unconf": "{n} unconfirmed",
      "o.bad": "{n} routines need a look", "o.close": "Close",
      "wg.software": "Software", "wg.clients": "Clients", "wg.sound": "Sound", "wg.personal": "Personal", "wg.publishing": "Publishing",
      "dt.waiting": "Waits on you", "dt.working": "Working", "dt.done": "Done (7 days)", "dt.routines": "Routines", "dt.team": "Team",
      "dt.outside": "Outside the team", "dt.ready": "Ready", "dt.products": "Stages", "dt.growth": "Growth", "dt.thread": "Open the project",
      "sg.idea": "idea", "sg.testing": "testing", "sg.public": "public", "sg.paused": "paused",
      "gv.go": "go", "gv.wait": "wait", "gv.stop": "stop",
      "t.dec": "Decisions", "t.last": "Last step", "t.out": "Outside the team", "t.ready": "Ready",
      "q.empty": "Nothing waits on you here.", "q.unconf": "Unconfirmed ({n}): not counted until the project checks them again",
      "q.snoozed": "{n} not now", "q.marked": "{n} marked done", "q.since": "since {d}", "q.by": "by {d}", "q.min": "≈ {n} min",
      "q.blocks": "holds up: {t}", "q.routine": "routine", "q.failed": "failed", "q.issues": "issues", "q.who": "waits on: {w}",
      "q.follow": "follow up {d}", "q.draft": "Copy the reminder", "q.copied": "The reminder is on the clipboard: you send it yourself.",
      "who.client": "client", "who.host": "host", "who.printer": "printer", "who.author": "author", "who.partner": "partner", "who.shop": "shop", "who.authority": "authority", "who.other": "other",
      "k.decide": "decide", "k.test": "test", "k.paste": "paste", "k.sign-in": "sign in", "k.publish": "publish", "k.send": "send", "k.reply": "reply",
      "k.review": "review", "k.pc": "at the PC", "k.listen": "hear", "k.see": "see", "k.device": "device",
      "r.publish": "publish", "r.send": "send", "r.upload": "upload", "r.merge": "merge", "r.release": "release",
      "a.done": "✅ Done", "a.seen": "👁 Seen", "a.later": "Not now", "a.d1": "1 day", "a.d3": "3 days", "a.d7": "7 days", "a.what": "🔎 What happened?",
      "a.thread": "Open the thread", "a.claude": "📋 Give to Claude", "a.new": "🧵 Start a thread", "a.answer": "Answer to the inbox",
      "a.line": "One line for the project (optional)", "a.answerPh": "Your answer, for this item only",
      "a.preview": "This goes to the end of {p}'s inbox:", "a.send": "Send", "a.cancel": "Cancel",
      "a.sent": "Sent to {p}'s inbox (information, not approval).", "a.waits": "This device has not caught up with the cloud yet: it goes on the next read.",
      "a.fail": "It could not go (orOS Gate is off or Claude's folders do not allow it).", "a.noInbox": "This project has no inbox.",
      "a.snoozed": "Back in {n} day(s).", "a.handed": "The question is on the clipboard: paste it in Claude.",
      "a.split": "Claude opens beside orOS: claude.ai does not open inside another page.",
      "th.min": "≈ {n} minutes", "th.none": "Nothing for today's three.", "th.old": "{n} items wait 3 days or more.", "th.oldOk": "Seen",
      "wf.n": "{n} items", "wf.from": "holds up {l}", "wf.none": "No project waits on another.",
      "rm.ok": "ok", "rm.issues": "issues", "rm.failed": "failed", "rm.skipped": "skipped", "rm.next": "next {d}", "rm.last": "last {d}",
      "rm.allOk": "All {n} routines ran well.", "n24.none": "No routine in the next 24 hours."
    },
    el: {
      "w.office": "Επισκόπηση projects", "d.office": "Κάθε project με ό,τι περιμένει εσένα, ό,τι τρέχει και πότε έγραψε τελευταία, ανά πτέρυγα",
      "w.queue": "Τι περιμένει εσένα", "d.queue": "Μία ουρά από όλα τα projects: αποφάσεις, τελευταία βήματα, εκτός ομάδας, έτοιμα· πρώτα η προθεσμία",
      "w.three": "Τα 3 της ημέρας", "d.three": "Τρία στοιχεία της ουράς για περίπου 20 λεπτά, και υπενθύμιση για ό,τι περιμένει 3+ μέρες",
      "w.waitsfor": "Ποιος περιμένει ποιον", "d.waitsfor": "Projects που τα κρατά ένα άλλο project, πρώτα αυτό που κρατά τα περισσότερα",
      "w.itroom": "Αίθουσα IT", "d.itroom": "Ρουτίνες ασφάλειας, backup, συνδέσμων και υγείας όλων των projects, πρώτα όσες απέτυχαν",
      "w.accroom": "Λογιστήριο", "d.accroom": "Ρουτίνες τιμολογίων, πωλήσεων, στατιστικών και προϋπολογισμού όλων των projects, πρώτα όσες απέτυχαν",
      "w.next24": "Επόμενες 24 ώρες", "d.next24": "Οι ρουτίνες των projects που τρέχουν τις επόμενες 24 ώρες",
      "o.wait": "Διάβασμα…", "o.nofiles": "Δεν υπάρχουν ακόμα αρχεία γραφείου στο {f}.", "o.none": "Τίποτα εδώ τώρα.",
      "o.hidden": "{n} στοιχεία (οι τίτλοι κρύβονται στην Ευαίσθητη εργασία)",
      "st.wait": "περιμένει εσένα", "st.work": "δουλεύει", "st.quiet": "ήσυχο", "st.silent": "σιωπηλό",
      "o.sum": "{w} περιμένουν εσένα · {k} σε εξέλιξη", "o.upd": "έγραψε {d}", "o.nofile": "χωρίς αρχείο ακόμα", "o.unconf": "{n} χωρίς επιβεβαίωση",
      "o.bad": "{n} ρουτίνες θέλουν ματιά", "o.close": "Κλείσιμο",
      "wg.software": "Λογισμικό", "wg.clients": "Πελάτες", "wg.sound": "Ήχος", "wg.personal": "Προσωπικά", "wg.publishing": "Εκδόσεις",
      "dt.waiting": "Περιμένει εσένα", "dt.working": "Σε εξέλιξη", "dt.done": "Έγιναν (7 μέρες)", "dt.routines": "Ρουτίνες", "dt.team": "Ομάδα",
      "dt.outside": "Εκτός ομάδας", "dt.ready": "Έτοιμα", "dt.products": "Στάδια", "dt.growth": "Ανάπτυξη", "dt.thread": "Άνοιξε το project",
      "sg.idea": "ιδέα", "sg.testing": "δοκιμή", "sg.public": "δημόσιο", "sg.paused": "σε παύση",
      "gv.go": "προχωρά", "gv.wait": "αναμονή", "gv.stop": "στάση",
      "t.dec": "Αποφάσεις", "t.last": "Τελευταίο βήμα", "t.out": "Εκτός ομάδας", "t.ready": "Έτοιμα",
      "q.empty": "Τίποτα δεν περιμένει εσένα εδώ.", "q.unconf": "Χωρίς επιβεβαίωση ({n}): δεν μετρούν ώσπου να τα ξαναελέγξει το project",
      "q.snoozed": "{n} όχι τώρα", "q.marked": "{n} σημειώθηκαν ως έγιναν", "q.since": "από {d}", "q.by": "ως {d}", "q.min": "≈ {n} λεπτά",
      "q.blocks": "κρατά: {t}", "q.routine": "ρουτίνα", "q.failed": "απέτυχε", "q.issues": "ευρήματα", "q.who": "περιμένει: {w}",
      "q.follow": "υπενθύμιση {d}", "q.draft": "Αντιγραφή υπενθύμισης", "q.copied": "Η υπενθύμιση είναι στο πρόχειρο: τη στέλνεις εσύ.",
      "who.client": "πελάτης", "who.host": "φιλοξενία", "who.printer": "τυπογραφείο", "who.author": "συγγραφέας", "who.partner": "συνεργάτης", "who.shop": "κατάστημα", "who.authority": "αρχή", "who.other": "άλλος",
      "k.decide": "απόφαση", "k.test": "δοκιμή", "k.paste": "επικόλληση", "k.sign-in": "σύνδεση", "k.publish": "δημοσίευση", "k.send": "αποστολή", "k.reply": "απάντηση",
      "k.review": "έλεγχος", "k.pc": "στο PC", "k.listen": "ακρόαση", "k.see": "θέαση", "k.device": "συσκευή",
      "r.publish": "δημοσίευση", "r.send": "αποστολή", "r.upload": "ανέβασμα", "r.merge": "merge", "r.release": "έκδοση",
      "a.done": "✅ Έγινε", "a.seen": "👁 Το είδα", "a.later": "Όχι τώρα", "a.d1": "1 μέρα", "a.d3": "3 μέρες", "a.d7": "7 μέρες", "a.what": "🔎 Τι έγινε;",
      "a.thread": "Άνοιξε το νήμα", "a.claude": "📋 Δώσε στον Claude", "a.new": "🧵 Ξεκίνα νήμα", "a.answer": "Απάντηση στο inbox",
      "a.line": "Μία γραμμή για το project (προαιρετικά)", "a.answerPh": "Η απάντησή σου, μόνο για αυτό το στοιχείο",
      "a.preview": "Αυτό μπαίνει στο τέλος του inbox του {p}:", "a.send": "Αποστολή", "a.cancel": "Άκυρο",
      "a.sent": "Στάλθηκε στο inbox του {p} (πληροφορία, όχι έγκριση).", "a.waits": "Η συσκευή δεν έχει προλάβει ακόμα το cloud: φεύγει στο επόμενο διάβασμα.",
      "a.fail": "Δεν έφυγε (το orOS Gate είναι κλειστό ή οι φάκελοι του Claude δεν το επιτρέπουν).", "a.noInbox": "Αυτό το project δεν έχει inbox.",
      "a.snoozed": "Επιστρέφει σε {n} μέρα/ες.", "a.handed": "Η ερώτηση είναι στο πρόχειρο: επικόλλησέ τη στον Claude.",
      "a.split": "Ο Claude ανοίγει δίπλα στο orOS: το claude.ai δεν ανοίγει μέσα σε άλλη σελίδα.",
      "th.min": "≈ {n} λεπτά", "th.none": "Τίποτα για τα 3 της ημέρας.", "th.old": "{n} στοιχεία περιμένουν 3 μέρες ή περισσότερο.", "th.oldOk": "Το είδα",
      "wf.n": "{n} στοιχεία", "wf.from": "κρατά {l}", "wf.none": "Κανένα project δεν περιμένει άλλο.",
      "rm.ok": "εντάξει", "rm.issues": "ευρήματα", "rm.failed": "απέτυχε", "rm.skipped": "παραλείφθηκε", "rm.next": "επόμενη {d}", "rm.last": "τελευταία {d}",
      "rm.allOk": "Και οι {n} ρουτίνες έτρεξαν καλά.", "n24.none": "Καμία ρουτίνα τις επόμενες 24 ώρες."
    }
  };
  var LANG = root.orosI18n ? root.orosI18n.lang() : (document.documentElement.lang === "el" ? "el" : "en");
  function t(k, vars) {
    var s = (W[LANG] && W[LANG][k]) || W.en[k] || k;
    if (vars) Object.keys(vars).forEach(function (v) { s = s.split("{" + v + "}").join(String(vars[v])); });
    return s;
  }
  function loc() { return root.orosI18n ? root.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB"); }

  // ---------- 3. State on this device ----------
  var IDS = ["office", "queue", "three", "waitsfor", "itroom", "accroom", "next24"];
  var MARKS_KEY = "oros-today-office";
  var ui = { tab: "dec", open: "", form: "", draft: "", project: "", unconf: false };
  function marksRead() { try { return cleanMarks(JSON.parse(localStorage.getItem(MARKS_KEY) || "null")); } catch (e) { return cleanMarks(null); } }
  function marksWrite(m) {
    var now = Date.now();
    Object.keys(m.snooze).forEach(function (k) { if (m.snooze[k] <= now) delete m.snooze[k]; });
    var dk = Object.keys(m.done);
    if (dk.length > 300) dk.slice(0, dk.length - 300).forEach(function (k) { delete m.done[k]; });
    try { localStorage.setItem(MARKS_KEY, JSON.stringify(m)); } catch (e) {}
  }
  function V() { return root.OrosTodayVillage || null; }
  function offices() { var v = V(); return v && typeof v.offices === "function" ? v.offices() : null; }
  function parentWin() { try { return (root.parent && root.parent !== root) ? root.parent : null; } catch (e) { return null; } }
  function load(ctx, ids, force) {
    var v = V();
    if (!v || typeof v.readOffice !== "function") return;
    if (IDS.some(function (id) { return ids.indexOf(id) >= 0; })) v.readOffice(force, ctx.render);
  }

  // ---------- 4. Drawing ----------
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function button(cls, text, fn) {
    var b = el("button", cls, text);
    b.type = "button";
    b.addEventListener("click", function (e) { e.stopPropagation(); fn(e); });
    return b;
  }
  function https(u) {
    if (typeof u !== "string" || u.length > 500) return "";
    try { var x = new URL(u); return x.protocol === "https:" && !x.username && !x.password ? x.href : ""; } catch (e) { return ""; }
  }
  function openUrl(u) { u = https(u); if (u) { try { root.open(u, "_blank", "noopener,noreferrer"); } catch (e) {} } }
  function shell(ctx, it, title) {
    var box = ctx.shellOf(it);
    box.className += " tile chart-w vg-w of-w";
    var head = el("div", "cash-head");
    head.appendChild(el("div", "tile-label", title));
    box.appendChild(head);
    return box;
  }
  function dShort(ymd0) {
    try { return new Date(ymd0 + "T12:00:00").toLocaleDateString(loc(), { day: "numeric", month: "short" }); } catch (e) { return ymd0; }
  }
  function ago(ms) {
    if (!ms) return "—";
    var s = Math.round((Date.now() - ms) / 1000);
    try {
      var rtf = new Intl.RelativeTimeFormat(loc(), { numeric: "auto" });
      if (Math.abs(s) < 3600) return rtf.format(-Math.round(s / 60) || -1, "minute");
      if (Math.abs(s) < 86400) return rtf.format(-Math.round(s / 3600), "hour");
      return rtf.format(-Math.round(s / 86400), "day");
    } catch (e) { return new Date(ms).toLocaleString(loc()); }
  }
  function at(ms) {
    try { return new Date(ms).toLocaleString(loc(), { weekday: "short", hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; }
  }
  function cap(it) { return it.size === "S" ? 3 : it.size === "M" ? 6 : it.size === "L" ? 12 : 20; }
  function strict(ctx) { var H = ctx.host(); try { return !!(H && typeof H.strict === "function" && H.strict()); } catch (e) { return false; } }
  function today(ctx) { return ctx.res && ctx.res.today ? ctx.res.today : ymdOf(Date.now()); }
  // The frame every card shares: waiting for the read, no folder, nothing.
  function frame(ctx, box, n) {
    var l = offices(), v = V();
    if (!l) { box.appendChild(el("div", "more", t("o.wait"))); return box; }
    if (!l.length) {
      if (!ctx.editing()) return null;
      box.appendChild(el("div", "more", t("o.nofiles", { f: v && v.folder ? v.folder() : "" })));
      return box;
    }
    if (!n) {
      if (!ctx.editing()) return null;
      box.appendChild(el("div", "more", t("o.none")));
      return box;
    }
    if (strict(ctx)) { box.appendChild(el("div", "more", t("o.hidden", { n: n }))); return box; }
    return false;
  }
  function line(cls, main, side, sub, onClick, warn) {
    var li = el("li", "rs-row vg-row " + (cls || ""));
    var b = el(onClick ? "button" : "div", "rs-n");
    if (onClick) { b.type = "button"; b.addEventListener("click", function (e) { e.stopPropagation(); onClick(); }); }
    b.appendChild(el("span", "rs-name", main));
    if (side) b.appendChild(el("span", "rs-a" + (warn ? " late" : ""), side));
    if (sub) b.appendChild(el("span", "rs-p", sub));
    li.appendChild(b);
    return li;
  }

  // ---- P1 + P2 + P29: the projects overview ----
  function officeWidget(ctx, it) {
    var l = offices() || [], now = Date.now(), rows = overview(l, now, marksRead());
    var box = shell(ctx, it, t("w.office")), st = frame(ctx, box, l.length ? rows.length : 0);
    if (st !== false) return st;
    var w = rows.reduce(function (s, r) { return s + r.wait; }, 0), k = rows.filter(function (r) { return r.state === "work"; }).length;
    box.appendChild(el("div", "cash-big", t("o.sum", { w: w, k: k })));
    if (it.size === "S") return box;
    var wing = "", ul = null;
    rows.forEach(function (r) {
      if (r.wing !== wing) {
        wing = r.wing;
        box.appendChild(el("div", "of-wing", t("wg." + wing)));
        ul = el("ul", "rs-list vg-list");
        box.appendChild(ul);
      }
      var side = t("st." + r.state) + (r.wait ? " · " + r.wait : "");
      var bits = [r.file ? t("o.upd", { d: ago(r.updated) }) : t("o.nofile")];
      if (r.work) bits.push(t("st.work") + " " + r.work);
      if (r.unconf) bits.push(t("o.unconf", { n: r.unconf }));
      if (r.bad) bits.push(t("o.bad", { n: r.bad }));
      var li = line("of-st-" + r.state, r.name, side, bits.join(" · "), r.file ? function () {
        if (ctx.editing()) return;
        ui.project = ui.project === r.p ? "" : r.p;
        ctx.render();
      } : null, r.state === "wait" || r.bad > 0);
      li.querySelector(".rs-n").setAttribute("aria-expanded", ui.project === r.p ? "true" : "false");
      ul.appendChild(li);
      if (ui.project === r.p) li.appendChild(detailBox(ctx, l.filter(function (o) { return o.p === r.p; })[0]));
    });
    return box;
  }
  function detailBox(ctx, o) {
    var d = detail(o, today(ctx)), box = el("div", "of-detail");
    if (!d) return box;
    function section(key, items, fn) {
      if (!items || !items.length) return;
      box.appendChild(el("div", "of-h", t(key)));
      var ul = el("ul", "rs-list vg-list");
      items.slice(0, 10).forEach(function (x) { ul.appendChild(fn(x)); });
      box.appendChild(ul);
    }
    section("dt.waiting", d.waiting, function (x) {
      var bits = [x.kind ? t("k." + x.kind) : "", x.since ? t("q.since", { d: dShort(x.since) }) : "", x.deadline ? t("q.by", { d: dShort(x.deadline) }) : "", x.minutes ? t("q.min", { n: x.minutes }) : ""];
      return line("", x.title, "", bits.filter(Boolean).join(" · "), x.link ? function () { openUrl(x.link); } : null);
    });
    section("dt.working", d.working, function (x) { return line("", x.title, x.waitsOn ? "→ " + (NAMES[x.waitsOn] || x.waitsOn) : "", "", x.link ? function () { openUrl(x.link); } : null); });
    section("dt.done", d.done, function (x) { return line("", x.title, dShort(x.at), ""); });
    section("dt.routines", d.routines, function (r) {
      var bits = [r.next ? t("rm.next", { d: at(r.next) }) : "", r.last ? t("rm.last", { d: ago(r.last) }) : "", r.note];
      return line("", r.name, r.result ? t("rm." + r.result) : "", bits.filter(Boolean).join(" · "), r.link ? function () { openUrl(r.link); } : null, r.result === "failed" || r.result === "issues");
    });
    section("dt.team", d.team, function (x) { return line("", x.role, "", x.job); });
    section("dt.outside", d.outside, function (x) {
      return line("", x.title, t("who." + x.who), [x.asked ? t("q.since", { d: dShort(x.asked) }) : "", x.follow ? t("q.follow", { d: dShort(x.follow) }) : ""].filter(Boolean).join(" · "), x.link ? function () { openUrl(x.link); } : null);
    });
    section("dt.ready", d.ready, function (x) { return line("", x.title, x.kind ? t("r." + x.kind) : "", x.since ? t("q.since", { d: dShort(x.since) }) : "", x.link ? function () { openUrl(x.link); } : null); });
    section("dt.products", d.products, function (x) { return line("", x.name, x.stage ? t("sg." + x.stage) : "", x.next, x.link ? function () { openUrl(x.link); } : null); });
    if (d.growth) section("dt.growth", [d.growth], function (g) { return line("", g.month, g.verdict ? t("gv." + g.verdict) : "", g.next.join(" · ")); });
    var acts = el("div", "det-acts");
    if (d.chan) acts.appendChild(button("det-act", t("dt.thread"), function () { openUrl("https://claude.ai/code/project/" + d.chan); }));
    acts.appendChild(button("det-act", t("o.close"), function () { ui.project = ""; ctx.render(); }));
    box.appendChild(acts);
    return box;
  }

  // ---- P3–P5, P7, P8: the one queue ----
  function inbox(name) { var v = V(); return v && v.core && typeof v.core.inboxPath === "function" ? v.core.inboxPath(v.folder(), name) : ""; }
  function zone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { return ""; } }
  function send(ctx, x, kind, text) {
    var v = V(), path = inbox(x.name);
    if (!path) { ctx.toast(t("a.noInbox")); return; }
    var e = entry(kind, Date.now(), Math.random().toString(36).slice(2, 10), x, text, zone());
    if (!v || typeof v.noteTo !== "function") { ctx.toast(t("a.fail")); return; }
    v.noteTo(path, e.text, e.key).then(function (r) {
      if (r && (r.ok || r.why === "later")) {
        ctx.toast(r.ok ? t("a.sent", { p: x.name }) : t("a.waits"));
        if (kind === "done") { var m = marksRead(); m.done[x.key] = x.updated; marksWrite(m); }
        ui.open = ""; ui.form = ""; ui.draft = "";
        ctx.render();
        return;
      }
      ctx.toast(t("a.fail"));
    }, function () { ctx.toast(t("a.fail")); });
  }
  function snooze(ctx, x, n) {
    var m = marksRead();
    m.snooze[x.key] = Date.now() + n * DAY;
    marksWrite(m);
    ui.open = ""; ui.form = "";
    ctx.toast(t("a.snoozed", { n: n }));
    ctx.render();
  }
  function handToClaude(ctx, x, fresh) {
    var p = parentWin(), q = prompt(x, LANG);
    var helper = null;
    try { helper = p && p.orosAiHelper && typeof p.orosAiHelper.claude === "function" ? p.orosAiHelper : null; } catch (e) { helper = null; }
    if (!fresh && helper) { helper.claude(q); ctx.toast(t("a.split")); return; }
    try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(q).then(function () { ctx.toast(t("a.handed")); }, function () {}); } catch (e) {}
    openUrl(fresh && x.chan ? "https://claude.ai/code/project/" + x.chan : "https://claude.ai/new");
  }
  function itemBits(x) {
    var bits = [];
    if (x.kind === "routine") bits.push(t("q.routine") + " · " + t("q." + x.result));
    else if (x.kind) bits.push(t("k." + x.kind));
    if (x.tab === "ready" && x.ready) bits.push(t("r." + x.ready));
    if (x.who) bits.push(t("q.who", { w: t("who." + x.who) }));
    if (x.deadline) bits.push(t("q.by", { d: dShort(x.deadline) }));
    else if (x.since) bits.push(t("q.since", { d: dShort(x.since) }));
    if (x.minutes) bits.push(t("q.min", { n: x.minutes }));
    if (x.blocks) bits.push(t("q.blocks", { t: x.blocks }));
    if (x.note) bits.push(x.note);
    return bits.join(" · ");
  }
  function itemRow(ctx, x, todayYmd, showTab) {
    var late = !!x.deadline && x.deadline < todayYmd;
    var li = line("of-item", x.title, x.name + (showTab ? " · " + t("t." + x.tab) : ""), itemBits(x), function () {
      if (ctx.editing()) return;
      ui.open = ui.open === x.key ? "" : x.key;
      ui.form = ""; ui.draft = "";
      ctx.render();
    }, late);
    li.querySelector(".rs-n").setAttribute("aria-expanded", ui.open === x.key ? "true" : "false");
    if (ui.open === x.key) li.appendChild(actions(ctx, x));
    return li;
  }
  function actions(ctx, x) {
    var box = el("div", "of-acts");
    if (ui.form === "done" || ui.form === "seen" || ui.form === "answer") { box.appendChild(compose(ctx, x, ui.form)); return box; }
    var row1 = el("div", "det-acts");
    if (x.kind !== "routine") {
      row1.appendChild(button("det-act", t("a.done"), function () { ui.form = "done"; ui.draft = ""; ctx.render(); }));
      row1.appendChild(button("det-act", t("a.seen"), function () { ui.form = "seen"; ui.draft = ""; ctx.render(); }));
    }
    row1.appendChild(button("det-act quiet", t("a.later") + " · " + t("a.d1"), function () { snooze(ctx, x, 1); }));
    row1.appendChild(button("det-act quiet", t("a.d3"), function () { snooze(ctx, x, 3); }));
    row1.appendChild(button("det-act quiet", t("a.d7"), function () { snooze(ctx, x, 7); }));
    if (x.draft) row1.appendChild(button("det-act", t("q.draft"), function () {
      try { navigator.clipboard.writeText(x.draft).then(function () { ctx.toast(t("q.copied")); }, function () {}); } catch (e) {}
    }));
    box.appendChild(row1);
    var row2 = el("div", "det-acts of-what");
    row2.appendChild(el("span", "of-h", t("a.what")));
    if (x.link) row2.appendChild(button("det-act", t("a.thread"), function () { openUrl(x.link); }));
    row2.appendChild(button("det-act", t("a.claude"), function () { handToClaude(ctx, x, false); }));
    row2.appendChild(button("det-act", t("a.new"), function () { handToClaude(ctx, x, true); }));
    row2.appendChild(button("det-act", t("a.answer"), function () { ui.form = "answer"; ui.draft = ""; ctx.render(); }));
    box.appendChild(row2);
    return box;
  }
  // P7: preview first; nothing goes until Send.
  function compose(ctx, x, kind) {
    var form = el("div", "vg-form of-form");
    var inp = el("input", "vg-in");
    inp.type = "text"; inp.maxLength = kind === "answer" ? 600 : 200;
    inp.placeholder = t(kind === "answer" ? "a.answerPh" : "a.line");
    inp.setAttribute("aria-label", inp.placeholder);
    inp.value = ui.draft;
    var pre = el("div", "of-pre");
    var lab = el("div", "more", t("a.preview", { p: x.name }));
    function paint() { pre.textContent = entry(kind, Date.now(), "preview", x, inp.value.trim(), zone()).text.replace(/^\n/, ""); }
    inp.addEventListener("input", function () { ui.draft = inp.value; paint(); });
    var go = button("det-act", t("a.send"), function () {
      var v = inp.value.trim();
      if (kind === "answer" && !v) { inp.focus(); return; }
      go.disabled = true;
      send(ctx, x, kind, v);
    });
    inp.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); go.click(); }
      if (e.key === "Escape") { ui.form = ""; ctx.render(); }
    });
    paint();
    form.appendChild(inp);
    form.appendChild(lab);
    form.appendChild(pre);
    form.appendChild(go);
    form.appendChild(button("det-act", t("a.cancel"), function () { ui.form = ""; ui.draft = ""; ctx.render(); }));
    setTimeout(function () { try { inp.focus(); } catch (e) {} }, 0);
    return form;
  }
  function queueWidget(ctx, it) {
    var q = queue(offices() || [], Date.now(), marksRead()), n = q.items.length + q.unconf.length;
    var box = shell(ctx, it, t("w.queue")), st = frame(ctx, box, n || (offices() || []).length);
    if (st !== false) return st;
    var tabs = el("div", "of-tabs");
    tabs.setAttribute("role", "tablist");
    if (TABS.indexOf(ui.tab) < 0) ui.tab = "dec";
    TABS.forEach(function (k) {
      var b = button("of-tab" + (ui.tab === k ? " on" : ""), t("t." + k) + " " + q.tabs[k], function () { ui.tab = k; ui.open = ""; ui.form = ""; ctx.render(); });
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", ui.tab === k ? "true" : "false");
      tabs.appendChild(b);
    });
    box.appendChild(tabs);
    var list = q.items.filter(function (x) { return x.tab === ui.tab; }), ty = today(ctx);
    var ul = el("ul", "rs-list vg-list");
    list.slice(0, cap(it)).forEach(function (x) { ul.appendChild(itemRow(ctx, x, ty, false)); });
    if (!list.length) box.appendChild(el("div", "more", t("q.empty")));
    box.appendChild(ul);
    var un = q.unconf.filter(function (x) { return x.tab === ui.tab; });
    if (un.length) {
      var ub = button("det-act quiet of-unconf", t("q.unconf", { n: un.length }), function () { ui.unconf = !ui.unconf; ctx.render(); });
      ub.setAttribute("aria-expanded", ui.unconf ? "true" : "false");
      box.appendChild(ub);
      if (ui.unconf) {
        var u2 = el("ul", "rs-list vg-list of-dim");
        un.slice(0, cap(it)).forEach(function (x) { u2.appendChild(itemRow(ctx, x, ty, false)); });
        box.appendChild(u2);
      }
    }
    var foot = [q.snoozed ? t("q.snoozed", { n: q.snoozed }) : "", q.marked ? t("q.marked", { n: q.marked }) : ""].filter(Boolean).join(" · ");
    if (foot) box.appendChild(el("div", "more", foot));
    return box;
  }

  // ---- P6: today's three + the day's reminder ----
  function threeWidget(ctx, it) {
    var q = queue(offices() || [], Date.now(), marksRead()), th = three(q.items), ty = today(ctx);
    var box = shell(ctx, it, t("w.three")), st = frame(ctx, box, th.list.length || (offices() || []).length);
    if (st !== false) return st;
    if (!th.list.length) { box.appendChild(el("div", "more", t("th.none"))); return box; }
    box.appendChild(el("div", "cash-big", t("th.min", { n: th.minutes })));
    var ul = el("ul", "rs-list vg-list");
    th.list.forEach(function (x) { ul.appendChild(itemRow(ctx, x, ty, true)); });
    box.appendChild(ul);
    var m = marksRead(), o = old(q.items, ty);
    if (o.length && m.remind !== ty && it.size !== "S") {
      var r = el("div", "of-remind");
      r.appendChild(el("span", "", t("th.old", { n: o.length })));
      r.appendChild(button("det-act quiet", t("th.oldOk"), function () { var mm = marksRead(); mm.remind = ty; marksWrite(mm); ctx.render(); }));
      box.appendChild(r);
    }
    return box;
  }

  // ---- P11: who waits for whom ----
  function waitsforWidget(ctx, it) {
    var g = waitsFor(offices() || []);
    var box = shell(ctx, it, t("w.waitsfor")), st = frame(ctx, box, g.length);
    if (st !== false) return st;
    var ul = el("ul", "rs-list vg-list");
    g.slice(0, cap(it)).forEach(function (x) {
      var sub = it.size === "S" ? "" : x.items.slice(0, 4).map(function (i) { return i.name + ": " + i.title; }).join(" · ");
      ul.appendChild(line("", x.toName, t("wf.n", { n: x.items.length }), t("wf.from", { l: x.from.join(", ") }) + (sub ? " · " + sub : ""), null, x.items.length > 1));
    });
    box.appendChild(ul);
    return box;
  }

  // ---- P12 / P13: the rooms; P27: the next 24 hours ----
  function roomWidget(ctx, it, svc) {
    var l = room(offices() || [], svc);
    var box = shell(ctx, it, t(svc === "it" ? "w.itroom" : "w.accroom")), st = frame(ctx, box, l.length);
    if (st !== false) return st;
    var bad = l.filter(function (r) { return r.result === "failed" || r.result === "issues"; });
    if (!bad.length) box.appendChild(el("div", "cash-big", t("rm.allOk", { n: l.length })));
    var ul = el("ul", "rs-list vg-list");
    (it.size === "S" ? bad : l).slice(0, cap(it)).forEach(function (r) {
      var bits = [r.routine, r.next ? t("rm.next", { d: at(r.next) }) : "", r.note].filter(Boolean).join(" · ");
      ul.appendChild(line("", r.name, r.result ? t("rm." + r.result) : "", bits, r.link ? function () { openUrl(r.link); } : null, r.result === "failed" || r.result === "issues"));
    });
    box.appendChild(ul);
    return box;
  }
  function next24Widget(ctx, it) {
    var l = next24(offices() || [], Date.now());
    var box = shell(ctx, it, t("w.next24")), st = frame(ctx, box, l.length || (offices() || []).length);
    if (st !== false) return st;
    if (!l.length) { box.appendChild(el("div", "more", t("n24.none"))); return box; }
    var ul = el("ul", "rs-list vg-list");
    l.slice(0, cap(it)).forEach(function (r) {
      var hm = "";
      try { hm = new Date(r.next).toLocaleTimeString(loc(), { hour: "2-digit", minute: "2-digit" }); } catch (e) {}
      ul.appendChild(line("", r.routine, hm, r.name, r.link ? function () { openUrl(r.link); } : null, r.result === "failed"));
    });
    box.appendChild(ul);
    return box;
  }
  function widget(id, it, ctx) {
    if (id === "office") return officeWidget(ctx, it);
    if (id === "queue") return queueWidget(ctx, it);
    if (id === "three") return threeWidget(ctx, it);
    if (id === "waitsfor") return waitsforWidget(ctx, it);
    if (id === "itroom") return roomWidget(ctx, it, "it");
    if (id === "accroom") return roomWidget(ctx, it, "acc");
    if (id === "next24") return next24Widget(ctx, it);
    return null;
  }
  function names() {
    var o = {};
    IDS.forEach(function (id) { o[id] = { w: t("w." + id), d: t("d." + id) }; });
    return o;
  }
  root.OrosTodayOffice = { VERSION: VERSION, core: core, IDS: IDS.slice(), load: load, widget: widget, names: names, t: t };
})(typeof window !== "undefined" ? window : globalThis);
