// ============================================================
// orOS Πίνακας — the office overview and the one queue (BR-TODAY-91,
// BR-TODAY-92, BR-TODAY-93, BR-TODAY-94, OrosTodayOffice v1.3.0)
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
// Wave 2 (BR-TODAY-92):
//   - P20 the post office: every inbox of Claude/Κοινό/inbox with its
//     NEW / IN PROGRESS counts and latest entries, and a message of
//     the owner's own to one (preview first, keyed append);
//   - P21 the town hall: this week's done, the next 7 days, the load
//     waiting on you against Timesheet's hours, the 14-day
//     announcements calendar with clash days, the shared rules
//     (routines/RUN-RULES.md);
//   - P22 the shared notebook (shared/office/LINE.md) as cards;
//   - P10 repeated asks → a standing rule proposal to Koulaxizis's
//     inbox (Π64; information, the owner decides).
// Wave 3 (BR-TODAY-93, with today/skin.js):
//   - P26 the morning news: once a day, outside the quiet hours, what
//     is new since the visit before (items and projects that wrote),
//     and a «new» glow on those rows (none under stillness);
//   - P30 quiet hours keep the day's reminder of old items away;
//   - P36 Claude Code links open beside orOS (OrosTodaySkin.beside).
// Wave 4 (BR-TODAY-94):
//   - P13 the financial plan (FIN-v1): Claude/Γλαρόλυκοι/finance/
//     village-finance.json, read live through orosFS like the texts
//     above, kept in memory only; counts per list, open and overdue
//     deadlines, figures, debts, plans, analyses; amounts follow Hide
//     amounts, everything hides under Sensitive work;
//   - P32 the Γλαρόλυκοι wing from office/glarolykoi.json: press of 30
//     days, the next 14 days of announcements, today's posts, products.
// These files are read through the shell's orosFS, read only, at most
// every 10 minutes and only for the cards in the layout.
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
  var VERSION = "1.3.0";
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
                   blocks: x.blocks || "", link: x.link || "", open: x.open || null, checked: x.checked || 0, updated: o.updated };
        if (extra) Object.keys(extra).forEach(function (k) { it[k] = extra[k]; });
        all.push(it);
      }
      (o.waiting || []).forEach(function (x) { add(x.last ? "last" : "dec", x); });
      (o.routines || []).forEach(function (r) {
        if (r.result !== "failed" && r.result !== "issues") return;
        add("dec", { title: r.name, kind: "routine", since: r.last ? ymdOf(r.last) : "", link: r.link, open: r.open, checked: r.last }, { result: r.result, note: r.note });
      });
      (o.outside || []).forEach(function (x) {
        add("out", { title: x.title, since: x.asked, deadline: x.deadline || x.follow, link: x.link, open: x.open, checked: x.checked }, { who: x.who, draft: x.draft, follow: x.follow });
      });
      (o.ready || []).forEach(function (x) { add("ready", x, { ready: x.kind }); });
      // P3 (GL-ROLES-1): a Γλαρόλυκοι role that waits on you; counted while its checked (or at) is ≤ 4 days old.
      (o.roles || []).forEach(function (r) {
        if (r.state !== "wait") return;
        add("dec", { title: r.name + (r.note ? ": " + r.note : ""), kind: r.kind, since: r.at ? ymdOf(r.at) : "", deadline: r.deadline, minutes: r.minutes,
                     link: r.thread && o.chan ? "https://claude.ai/code/project/" + o.chan + "?thread=" + r.thread : "", open: r.open, checked: r.checked || r.at }, { role: r.id });
      });
    });
    var out = { items: [], unconf: [], tabs: { dec: 0, last: 0, out: 0, ready: 0 }, snoozed: 0, marked: 0 };
    all.forEach(function (x) {
      if (marks.done[x.key] !== undefined && marks.done[x.key] === x.updated) { out.marked++; return; }
      if (marks.snooze[x.key] > now) { out.snoozed++; return; }
      if (x.role ? confirmed(0, x.checked, now) : x.kind === "routine" ? confirmed(x.updated, 0, now) : confirmed(x.updated, x.checked, now)) { out.items.push(x); out.tabs[x.tab]++; }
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
        g.items.push({ p: o.p, name: o.name, title: x.title, link: x.link || "", open: x.open || null });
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
        out.push({ p: o.p, name: o.name, routine: r.name, result: r.result, note: r.note, next: r.next, last: r.last, link: r.link, open: r.open || null });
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
        if (r.next > now && r.next - now <= DAY) out.push({ p: o.p, name: o.name, routine: r.name, next: r.next, link: r.link, open: r.open || null, result: r.result });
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
  // ---- Wave 2 (BR-TODAY-92): post office P20, town hall P21, shared
  // notebook P22, repeated asks P10 ----
  function cut(s, n) {
    s = String(s || "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
    var cp = Array.from(s);
    return cp.length > n ? cp.slice(0, n - 1).join("") + "…" : s;
  }
  // P20: one inbox file (the shared inbox protocol: «## <when> · from
  // <who> · id <id>», then «Status: …», then the text) → its entries,
  // oldest first, and the NEW / IN PROGRESS counts.
  function inboxParse(text) {
    var out = { entries: [], fresh: 0, prog: 0 };
    if (typeof text !== "string") return out;
    text.split(/\n(?=## )/).forEach(function (chunk, i) {
      if (!/^## /.test(chunk)) return;
      var lines = chunk.split("\n"), head = lines[0].slice(3);
      var parts = head.split(" · ");
      var from = "", id = "";
      parts.forEach(function (x) { if (/^from /.test(x)) from = x.slice(5); else if (/^id /.test(x)) id = x.slice(3); });
      var stLine = "", body = "";
      for (var k = 1; k < lines.length; k++) {
        var l = lines[k].trim();
        if (!l) continue;
        if (!stLine && /^Status:/i.test(l)) { stLine = l.replace(/^Status:\s*/i, ""); continue; }
        if (!body) body = l;
        if (stLine && body) break;
      }
      var st = /^NEW\b/i.test(stLine) ? "new" : /^IN[ -]?PROGRESS\b/i.test(stLine) ? "prog" : /^DONE\b/i.test(stLine) ? "done" : stLine ? "other" : "";
      if (st === "new") out.fresh++;
      if (st === "prog") out.prog++;
      out.entries.push({ when: cut(parts[0], 40), from: cut(from, 60), id: cut(id, 80), status: st, statusText: cut(stLine, 80), text: cut(body, 160) });
    });
    return out;
  }
  // P20: every inbox → { name, fresh, prog, tail (newest first, 3) },
  // the most NEW first; conflict copies left out.
  function postOffice(files) {
    return (files || []).filter(function (f) { return f && /\.md$/i.test(f.name || "") && !/\(conflict/i.test(f.name); }).map(function (f) {
      var r = inboxParse(f.text);
      return { name: cut(f.name.replace(/\.md$/i, ""), 60), fresh: r.fresh, prog: r.prog, tail: r.entries.slice(-3).reverse() };
    }).sort(function (a, b) { return b.fresh - a.fresh || b.prog - a.prog || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0); });
  }
  // P22: LINE.md entries («## L-XX-n · … type … · office …», then
  // «Status: OPEN | DONE …»), open first, then the newest.
  function lineParse(text) {
    var out = [];
    if (typeof text !== "string") return out;
    text.split(/\n(?=## )/).forEach(function (chunk, i) {
      var m = /^## (L-[A-Z]{1,4}-\d{1,5})\b(.*)/.exec(chunk);
      if (!m) return;
      var lines = chunk.split("\n"), head = m[2];
      var ty = /\btype ([a-z-]+)/i.exec(head) || /· (gap|bug|improvement|question|done|experience) ·/i.exec(head);
      var of = /\boffice ([A-Za-z|]+)/i.exec(head);
      var st = /Status:?\s*(OPEN|DONE)/i.exec(chunk);
      var body = "";
      for (var k = 1; k < lines.length; k++) { var l = lines[k].trim(); if (l && !/^Status:/i.test(l)) { body = l; break; } }
      var d = /(\d{4}-\d{2}-\d{2})/.exec(head);
      out.push({ id: m[1], n: i, type: ty ? ty[1].toLowerCase() : "", office: of ? of[1] : "", open: !st || st[1].toUpperCase() === "OPEN",
                 date: d ? d[1] : "", text: cut(body, 200) });
    });
    return out.sort(function (a, b) { return (b.open - a.open) || b.n - a.n; });
  }
  // WREV-1 (Chris 2026-12-31): the weekly review of all projects that a
  // Sunday routine appends to shared/office/weekly-review.md from
  // 2027-01-10, in blocks «## YYYY-MM-DD review»: the newest block only,
  // its lines as plain text (list marks and ** taken off), at most 40.
  function reviewParse(text) {
    var best = null;
    if (typeof text !== "string") return null;
    text.split(/\n(?=## )/).forEach(function (chunk) {
      var m = /^## (\d{4}-\d{2}-\d{2}) review\b[^\n]*/i.exec(chunk.replace(/^\s+/, ""));
      if (!m || (best && best.date >= m[1])) return;
      var lines = [];
      chunk.replace(/^\s+/, "").split("\n").slice(1).forEach(function (l) {
        var x = l.replace(/^\s*(?:[-*+]|\d{1,2}[.)])\s+/, "").replace(/\*\*|__|`/g, "").replace(/^#{3,6}\s+/, "").trim();
        if (x && lines.length < 40) lines.push({ text: cut(x, 240), head: /^\s*#{3,6}\s/.test(l) });
      });
      best = { date: m[1], lines: lines };
    });
    return best;
  }
  // P21: the shared rules («1. Day check first. …» → its first sentence).
  function rulesParse(text) {
    var out = [];
    if (typeof text !== "string") return out;
    text.split("\n").forEach(function (l) {
      var m = /^(\d{1,2})\.\s+(.+)$/.exec(l);
      if (!m || out.some(function (x) { return x.n === +m[1]; })) return;
      var first = /^(.+?[.])(\s|$)/.exec(m[2]);
      out.push({ n: +m[1], text: cut(first ? first[1] : m[2], 140) });
    });
    return out;
  }
  function addDay(ymd0, n) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd0 || "");
    if (!m) return "";
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  }
  // P21: the town hall. → { done (this week), plan (next 7 days), load
  // (minutes waiting on you, hours worked), calendar (14 days of
  // announcements, clash days) }
  function hall(offices, today, now, marks, week) {
    var done = [], plan = [], cal = {};
    (offices || []).forEach(function (o) {
      (o.done || []).forEach(function (x) { var d = days(x.at, today); if (x.at && d >= 0 && d <= 6) done.push({ p: o.p, name: o.name, title: x.title, at: x.at }); });
      (o.announce || []).forEach(function (x) {
        var d = days(today, x.date);
        if (d < 0 || d > 13) return;
        (cal[x.date] = cal[x.date] || []).push({ p: o.p, name: o.name, title: x.title, kind: x.kind, time: x.time || "" });
        if (d <= 6) plan.push({ date: x.date, what: "announce", name: o.name, title: x.title, kind: x.kind });
      });
      (o.milestones || []).forEach(function (x) { var d = days(today, x.due); if (!x.done && x.due && d >= 0 && d <= 6) plan.push({ date: x.due, what: "milestone", name: o.name, title: x.title }); });
      (o.waiting || []).forEach(function (x) { var d = days(today, x.deadline); if (x.deadline && d >= 0 && d <= 6) plan.push({ date: x.deadline, what: "deadline", name: o.name, title: x.title }); });
    });
    var q = queue(offices, now, marks), mins = q.items.reduce(function (s, x) { return x.tab === "out" ? s : s + (x.minutes || NO_MIN); }, 0);
    var worked = 0, goal = 0;
    if (week && week.days && typeof week.days === "object") Object.keys(week.days).forEach(function (k) { if (typeof week.days[k] === "number" && week.days[k] > 0) worked += week.days[k]; });
    if (week && week.goal > 0) goal = week.goal;
    var calendar = [];
    for (var i = 0; i < 14; i++) {
      var day = addDay(today, i), l = cal[day] || [];
      var by = l.map(function (x) { return x.p; }).filter(function (p, j, a) { return a.indexOf(p) === j; });
      if (l.length) calendar.push({ date: day, items: l, clash: by.length > 1 });
    }
    done.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : rank(a.p) - rank(b.p); });
    plan.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return { done: done, plan: plan, load: { minutes: mins, worked: worked, goal: goal }, calendar: calendar };
  }
  // P10 (Π64): the same ask more than once → a standing rule to propose.
  // Two asks are alike when they share half of the smaller one's words
  // (4 letters or more, at least 2); a kind that asks 3+ times is a group too.
  function words(s) {
    return fold(s).replace(/[^a-z0-9\u03b1-\u03c9 ]+/g, " ").split(/\s+/).filter(function (w) { return w.length >= 4 && !/^\d+$/.test(w); })
      .filter(function (w, i, a) { return a.indexOf(w) === i; });
  }
  function repeats(items) {
    var l = (items || []).filter(function (x) { return x.tab !== "out" && x.kind !== "routine"; }), used = {}, out = [];
    l.forEach(function (x, i) {
      if (used[i]) return;
      var wx = words(x.title), g = [x];
      for (var j = i + 1; j < l.length; j++) {
        if (used[j]) continue;
        var wy = words(l[j].title), common = wx.filter(function (w) { return wy.indexOf(w) >= 0; }).length;
        if (common >= 2 && common >= Math.min(wx.length, wy.length) / 2) { g.push(l[j]); used[j] = 1; }
      }
      if (g.length > 1) { used[i] = 1; out.push({ by: "title", label: x.title, items: g }); }
    });
    var kinds = {};
    l.forEach(function (x, i) { if (!used[i] && x.kind) (kinds[x.kind] = kinds[x.kind] || []).push(x); });
    Object.keys(kinds).forEach(function (k) { if (kinds[k].length >= 3) out.push({ by: "kind", kind: k, label: k, items: kinds[k] }); });
    return out.sort(function (a, b) { return b.items.length - a.items.length; });
  }
  // P13 (BR-TODAY-94): the financial plan (FIN-v1,
  // Claude/Γλαρόλυκοι/finance/village-finance.json, written by the
  // Γλαρόλυκοι finance routines only). → null when it is not FIN-v1.
  // Only the named fields, plain text, 40 rows a list; numbers only as
  // numbers; links https only.
  var FIN_LISTS = ["summary", "deadlines", "tasks", "banks", "debts", "investments", "plans", "analyses"];
  function finParse(text, todayYmd, now) {
    var o;
    try { o = JSON.parse(String(text || "")); } catch (e) { return null; }
    if (!o || typeof o !== "object" || o.version !== 1) return null;
    function pl(v, n) { return typeof v === "string" ? cut(v.replace(/[\u0000-\u001f]+/g, " ").trim(), n) : ""; }
    function num(v) { return typeof v === "number" && isFinite(v) ? v : null; }
    function ymd0(v) { return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ""; }
    function lst(v) { return Array.isArray(v) ? v.filter(function (x) { return x && typeof x === "object"; }).slice(0, 40) : []; }
    function lk(v) { if (typeof v !== "string" || v.length > 500) return ""; try { var x = new URL(v); return x.protocol === "https:" && !x.username && !x.password ? x.href : ""; } catch (e) { return ""; } }
    var up = Date.parse(o.updated);
    var f = {
      updated: isFinite(up) ? up : 0,
      source: o.source && typeof o.source === "object" ? { title: pl(o.source.title, 120), link: lk(o.source.link) } : { title: "", link: "" },
      summary: lst(o.summary).map(function (x) { return { label: pl(x.label, 120), value: num(x.value), unit: pl(x.unit, 12) || "€", note: pl(x.note, 120) }; }).filter(function (x) { return x.label; }),
      deadlines: lst(o.deadlines).map(function (x) {
        var st = x.status === "paid" || x.status === "late" ? x.status : "due", d = ymd0(x.date);
        return { date: d, title: pl(x.title, 120), amount: num(x.amount), bank: pl(x.bank, 60), area: pl(x.area, 60), status: st, late: st !== "paid" && (st === "late" || (!!d && d < todayYmd)) };
      }).filter(function (x) { return x.title; }),
      tasks: lst(o.tasks).map(function (x) { return { title: pl(x.title, 120), who: pl(x.who, 60), due: ymd0(x.due) }; }).filter(function (x) { return x.title; }),
      banks: lst(o.banks).map(function (x) { return { name: pl(x.name, 60), role: pl(x.role, 120) }; }).filter(function (x) { return x.name; }),
      debts: lst(o.debts).map(function (x) { return { title: pl(x.title, 120), balance: num(x.balance), monthly: num(x.monthly), next: ymd0(x.next) }; }).filter(function (x) { return x.title; }),
      investments: lst(o.investments).map(function (x) { var st = ["idea", "planned", "active", "done"].indexOf(x.status) >= 0 ? x.status : ""; return { title: pl(x.title, 120), amount: num(x.amount), status: st }; }).filter(function (x) { return x.title; }),
      plans: lst(o.plans).map(function (x) { var st = ["on-track", "behind", "done", "paused"].indexOf(x.status) >= 0 ? x.status : ""; return { title: pl(x.title, 120), horizon: pl(x.horizon, 20), status: st, next: pl(x.next, 120) }; }).filter(function (x) { return x.title; }),
      analyses: lst(o.analyses).map(function (x) { return { title: pl(x.title, 120), date: ymd0(x.date), finding: pl(x.finding, 200), link: lk(x.link) }; }).filter(function (x) { return x.title; })
    };
    f.deadlines.sort(function (a, b) { return (a.status === "paid") - (b.status === "paid") || (!a.date) - (!b.date) || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0); });
    f.old = !f.updated || now - f.updated > 8 * DAY;
    f.counts = {};
    FIN_LISTS.forEach(function (k) { f.counts[k] = f[k].length; });
    f.counts.late = f.deadlines.filter(function (x) { return x.late; }).length;
    f.counts.due = f.deadlines.filter(function (x) { return x.status !== "paid"; }).length;
    f.counts.behind = f.plans.filter(function (x) { return x.status === "behind"; }).length;
    return f;
  }
  // P32 (BR-TODAY-94): the Γλαρόλυκοι wing from their office file
  // (office/glarolykoi.json): team, press of 30 days, the next 14 days
  // of announcements, today's Instagram posts still to do, products,
  // and whatever else they list. Roles and KPIs kept in the Village's
  // own database are not on the disk.
  function glWing(offices, todayYmd) {
    var o = (offices || []).filter(function (x) { return x.p === "glarolykoi"; })[0];
    if (!o) return null;
    var end = addDay(todayYmd, 14);
    var ann = (o.announce || []).filter(function (x) { return x.date >= todayYmd && x.date <= end && !x.done; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.time || "") < (b.time || "") ? -1 : 1; });
    return {
      name: o.name, updated: o.updated, chan: o.chan || "", team: (o.team || []).slice(),
      press: (o.press || []).filter(function (x) { var d = days(x.date, todayYmd); return d >= 0 && d <= 30; }),
      announce: ann, insta: ann.filter(function (x) { return x.kind === "instagram" && x.date === todayYmd; }),
      late: (o.announce || []).filter(function (x) { return x.kind === "instagram" && !x.done && x.date < todayYmd && days(x.date, todayYmd) <= 7; }),
      roles: (o.roles || []).slice().sort(function (a, b) { return ["wait", "work", "done", "off"].indexOf(a.state) - ["wait", "work", "done", "off"].indexOf(b.state) || (a.name < b.name ? -1 : 1); }),
      products: (o.products || []).slice(), waiting: (o.waiting || []).length, working: (o.working || []).length,
      routines: (o.routines || []).slice(), growth: o.growth || null
    };
  }
  // P21 «what you use» (BR-TODAY-94): as the Village counts its room
  // visits, the Dashboard counts the days each card was used (one a
  // card a day, kept 60 days, this device only, nothing shared).
  // m = { d: { <id>: [ymd…] }, l: { <id>: label } }
  var USE_DAYS = 60;
  function useClean(m, todayYmd) {
    var o = { d: {}, l: {} }, from = addDay(todayYmd, -USE_DAYS + 1);
    if (!m || typeof m !== "object" || !m.d || typeof m.d !== "object") return o;
    Object.keys(m.d).slice(0, 200).forEach(function (id) {
      if (!/^[a-z0-9_-]{1,40}$/i.test(id) || !Array.isArray(m.d[id])) return;
      var l = m.d[id].filter(function (x) { return typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && x >= from && x <= todayYmd; });
      if (!l.length) return;
      o.d[id] = l.filter(function (x, i) { return l.indexOf(x) === i; }).sort().slice(-USE_DAYS);
      o.l[id] = m.l && typeof m.l[id] === "string" ? cut(m.l[id], 60) : "";
    });
    return o;
  }
  function useAdd(m, id, label, todayYmd) {
    var o = useClean(m, todayYmd);
    if (!/^[a-z0-9_-]{1,40}$/i.test(String(id || ""))) return o;
    o.d[id] = o.d[id] || [];
    if (o.d[id].indexOf(todayYmd) < 0) o.d[id].push(todayYmd);
    if (label) o.l[id] = cut(String(label), 60);
    return o;
  }
  // → [{ id, label, days }] most used first (last 30 days), at most n
  function useTop(m, todayYmd, n) {
    var o = useClean(m, todayYmd), from = addDay(todayYmd, -29);
    return Object.keys(o.d).map(function (id) { return { id: id, label: o.l[id] || id, days: o.d[id].filter(function (x) { return x >= from; }).length }; })
      .filter(function (x) { return x.days; }).sort(function (a, b) { return b.days - a.days || (a.label < b.label ? -1 : 1); }).slice(0, n || 5);
  }
  // P20 / P10: an entry the owner writes himself: "msg" (to a
  // project's inbox) or "rule" (a standing rule proposal to Koulaxizis).
  function note(kind, now, rnd, text, group, zone) {
    var d = new Date(now), stamp = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());
    var key = "oros-" + stamp + "-pinakas-" + (kind === "rule" ? "rule" : "msg") + "-" + String(rnd || "").replace(/[^a-z0-9]/g, "").slice(0, 8);
    var hm = stamp.slice(0, 4) + "-" + stamp.slice(4, 6) + "-" + stamp.slice(6) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
    var body;
    if (kind === "rule") {
      var names = (group && group.items || []).map(function (x) { return x.name; }).filter(function (n, i, a) { return a.indexOf(n) === i; });
      body = "Standing rule proposal from the owner's Dashboard (Π64, information only, not approval): the same ask reached him " +
        ((group && group.items || []).length) + " times (" + cut(names.join(", "), 200) + "):\n" +
        (group && group.items || []).slice(0, 8).map(function (x) { return "- «" + cut(x.title, 120) + "» (" + cut(x.name, 40) + ")"; }).join("\n") + "\n" +
        (text ? "The owner adds: «" + cut(text, 400) + "»\n" : "") +
        "Please propose one standing rule for his yes, so that this ask stops reaching him; nothing changes until he says yes.\n";
    } else {
      body = "Message from the owner, in his own words: «" + cut(text, 600) + "»\n";
    }
    // i18n-inline-ok: the shared inbox header names the Dashboard by its Greek name, as the other projects read it
    return { key: key, text: "\n## " + hm + (zone ? " " + cut(zone, 40) : "") + " · from orOS / Πίνακας · id " + key + "\nStatus: NEW\n" + body +
      "Approved by the owner: no, this entry approves nothing else.\n" };
  }
  var core = { VERSION: VERSION, PROJECTS: PROJECTS, NAMES: NAMES, TABS: TABS, FRESH_MS: FRESH_MS, keyOf: keyOf, hash: hash,
               confirmed: confirmed, cleanMarks: cleanMarks, queue: queue, three: three, old: old, overview: overview, detail: detail,
               waitsFor: waitsFor, room: room, next24: next24, entry: entry, prompt: prompt, days: days,
               inboxParse: inboxParse, postOffice: postOffice, lineParse: lineParse, rulesParse: rulesParse, reviewParse: reviewParse, hall: hall, words: words,
               repeats: repeats, note: note, addDay: addDay, finParse: finParse, glWing: glWing, FIN_LISTS: FIN_LISTS, useClean: useClean, useAdd: useAdd, useTop: useTop };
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
      "go.claude": "Open in Claude", "go.oros": "Open in orOS", "go.web": "Open {h}", "go.file": "Open the file", "go.more": "Details", "go.fail": "That did not open.",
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
      "rm.allOk": "All {n} routines ran well.", "n24.none": "No routine in the next 24 hours.",
      "w.postoffice": "Post office", "d.postoffice": "Every project's inbox: what is new, what is in progress, the latest entries; write to one",
      "w.hall": "Town hall", "d.hall": "This week's work, the next 7 days, your load against your hours, the announcements calendar and the shared rules",
      "w.line": "Shared notebook", "d.line": "The office notebook (LINE.md) as cards: open entries first",
      "w.rules": "Repeated asks", "d.rules": "The same ask more than once: propose a standing rule so it stops reaching you",
      "po.n": "{a} new · {b} in progress", "po.sum": "{a} new · {b} in progress in {n} inboxes", "po.write": "Write to {p}", "po.ph": "Your message, in your own words",
      "po.st.new": "new", "po.st.prog": "in progress", "po.st.done": "done", "po.st.other": "", "po.open": "Open in Files", "po.none": "No inbox files.",
      "hl.week": "This week", "hl.done": "{n} done", "hl.plan": "Next 7 days", "hl.load": "Your load",
      "hl.loadLine": "≈ {a} waiting on you · {b} worked this week", "hl.goal": "goal {g} a day", "hl.cal": "Announcements (14 days)",
      "hl.clash": "two projects on one day", "hl.rules": "Shared rules ({n})", "hl.openRules": "Open the rules",
      "hl.k.announce": "announce", "hl.k.milestone": "milestone", "hl.k.deadline": "deadline", "hl.none": "Nothing planned.", "hl.use": "What you use (30 days)", "hl.useN": "{n} days", "hl.use1": "1 day", "hl.use0": "Nothing counted yet: each card you use counts once a day, on this device.",
      "ln.open": "{n} open", "ln.done": "{n} done", "ln.openFile": "Open the notebook", "ln.none": "No entries.",
      "w.review": "Weekly review", "d.review": "The newest weekly review of all projects (shared/office/weekly-review.md)",
      "rv.of": "Week of {d}", "rv.open": "Open the reviews", "rv.more": "{n} more lines in the file", "rv.none": "No weekly review yet. The first one comes on a Sunday evening.",
      "ln.t.gap": "gap", "ln.t.bug": "bug", "ln.t.improvement": "improvement", "ln.t.question": "question", "ln.t.done": "done", "ln.t.experience": "experience",
      "rq.times": "{n} times", "rq.kind": "{n} asks of the kind «{k}»", "rq.propose": "Propose a standing rule", "rq.ph": "What you would like the rule to say (optional)",
      "rq.none": "No ask repeats.", "rq.to": "This goes to the end of Koulaxizis's inbox:",
      "w.morning": "Morning news", "d.morning": "Once a day, outside your quiet hours: what is new since your last visit",
      "mn.sum": "{n} new for you · {w} projects wrote", "mn.since": "Since your last visit {d}", "mn.first": "Your first visit on this device: from now on, what comes after it shows here.",
      "mn.wrote": "Wrote: {p}", "mn.wait": "{n} wait on you in all", "mn.ok": "Seen for today", "mn.seen": "You have seen today's news. The next comes tomorrow.",
      "mn.quiet": "🍃 Quiet hours until {t}.", "mn.none": "Nothing new since then.", "mn.new": "new",
      "w.finplan": "Financial plan", "d.finplan": "The plan the Γλαρόλυκοι finance routines keep: deadlines, debts, plans and analyses; amounts follow Hide amounts",
      "fp.none": "No financial plan on the disk yet ({f}).", "fp.bad": "The financial plan cannot be read (not FIN-v1).", "fp.old": "old: written {d}", "fp.upd": "written {d}",
      "fp.sum": "{d} deadlines open · {l} overdue", "fp.c.summary": "figures", "fp.c.deadlines": "deadlines", "fp.c.tasks": "tasks", "fp.c.banks": "banks",
      "fp.c.debts": "debts", "fp.c.investments": "investments", "fp.c.plans": "plans", "fp.c.analyses": "analyses",
      "fp.late": "overdue", "fp.paid": "paid", "fp.behind": "{n} plans behind", "fp.debtNext": "next {d}", "fp.monthly": "{a} a month", "fp.open": "Open the file",
      "fp.st.on-track": "on track", "fp.st.behind": "behind", "fp.st.done": "done", "fp.st.paused": "paused",
      "w.glwing": "Γλαρόλυκοι wing", "d.glwing": "The publishing wing from its office file: press, announcements, today's posts, products",
      "gl.none": "No office file from Γλαρόλυκοι yet.", "gl.press": "Press (30 days)", "gl.ann": "Next 14 days", "gl.insta": "{n} posts today still to do",
      "gl.late": "{n} posts from the last days not marked done", "gl.prod": "Products", "gl.team": "Team", "gl.sum": "{p} in the press · {a} planned",
      "gl.more": "No roles in their office file yet (GL-ROLES-1).", "gl.roles": "Roles: {w} wait on you · {k} working · {d} done",
      "gl.st.wait": "waits on you", "gl.st.work": "working", "gl.st.done": "done", "gl.st.off": "off"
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
      "go.claude": "Άνοιγμα στον Claude", "go.oros": "Άνοιγμα στο orOS", "go.web": "Άνοιγμα {h}", "go.file": "Άνοιγμα αρχείου", "go.more": "Λεπτομέρειες", "go.fail": "Δεν άνοιξε.",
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
      "rm.allOk": "Και οι {n} ρουτίνες έτρεξαν καλά.", "n24.none": "Καμία ρουτίνα τις επόμενες 24 ώρες.",
      "w.postoffice": "Ταχυδρομείο", "d.postoffice": "Το inbox κάθε project: τι είναι νέο, τι είναι σε εξέλιξη, οι τελευταίες εγγραφές· γράψε σε ένα",
      "w.hall": "Δημαρχείο", "d.hall": "Η δουλειά της εβδομάδας, οι επόμενες 7 μέρες, το φορτίο σου απέναντι στις ώρες σου, το ημερολόγιο ανακοινώσεων και οι κοινοί κανόνες",
      "w.line": "Κοινό τετράδιο", "d.line": "Το τετράδιο του γραφείου (LINE.md) σε κάρτες: πρώτα οι ανοιχτές εγγραφές",
      "w.rules": "Επαναλαμβανόμενες ερωτήσεις", "d.rules": "Η ίδια ερώτηση πάνω από μία φορά: πρότεινε μόνιμο κανόνα ώστε να μη φτάνει πια σε σένα",
      "po.n": "{a} νέα · {b} σε εξέλιξη", "po.sum": "{a} νέα · {b} σε εξέλιξη σε {n} inbox", "po.write": "Γράψε στο {p}", "po.ph": "Το μήνυμά σου, με δικά σου λόγια",
      "po.st.new": "νέο", "po.st.prog": "σε εξέλιξη", "po.st.done": "έγινε", "po.st.other": "", "po.open": "Άνοιγμα στα Αρχεία", "po.none": "Δεν υπάρχουν αρχεία inbox.",
      "hl.week": "Αυτή την εβδομάδα", "hl.done": "{n} έγιναν", "hl.plan": "Επόμενες 7 μέρες", "hl.load": "Το φορτίο σου",
      "hl.loadLine": "≈ {a} περιμένουν εσένα · {b} δουλειά αυτή την εβδομάδα", "hl.goal": "στόχος {g} τη μέρα", "hl.cal": "Ανακοινώσεις (14 μέρες)",
      "hl.clash": "δύο projects την ίδια μέρα", "hl.rules": "Κοινοί κανόνες ({n})", "hl.openRules": "Άνοιξε τους κανόνες",
      "hl.k.announce": "ανακοίνωση", "hl.k.milestone": "ορόσημο", "hl.k.deadline": "προθεσμία", "hl.none": "Τίποτα προγραμματισμένο.", "hl.use": "Τι χρησιμοποιείς (30 μέρες)", "hl.useN": "{n} μέρες", "hl.use1": "1 μέρα", "hl.use0": "Τίποτα μετρημένο ακόμα: κάθε κάρτα που χρησιμοποιείς μετρά μία φορά τη μέρα, σε αυτή τη συσκευή.",
      "ln.open": "{n} ανοιχτές", "ln.done": "{n} έγιναν", "ln.openFile": "Άνοιξε το τετράδιο", "ln.none": "Καμία εγγραφή.",
      "w.review": "Εβδομαδιαία ανασκόπηση", "d.review": "Η νεότερη εβδομαδιαία ανασκόπηση όλων των projects (shared/office/weekly-review.md)",
      "rv.of": "Εβδομάδα {d}", "rv.open": "Άνοιξε τις ανασκοπήσεις", "rv.more": "Άλλες {n} γραμμές στο αρχείο", "rv.none": "Δεν υπάρχει ακόμα εβδομαδιαία ανασκόπηση. Η πρώτη έρχεται μια Κυριακή βράδυ.",
      "ln.t.gap": "κενό", "ln.t.bug": "σφάλμα", "ln.t.improvement": "βελτίωση", "ln.t.question": "ερώτηση", "ln.t.done": "έγινε", "ln.t.experience": "εμπειρία",
      "rq.times": "{n} φορές", "rq.kind": "{n} ερωτήσεις του είδους «{k}»", "rq.propose": "Πρότεινε μόνιμο κανόνα", "rq.ph": "Τι θα ήθελες να λέει ο κανόνας (προαιρετικά)",
      "rq.none": "Καμία ερώτηση δεν επαναλαμβάνεται.", "rq.to": "Αυτό μπαίνει στο τέλος του inbox του Koulaxizis:",
      "w.morning": "Πρωινά νέα", "d.morning": "Μία φορά τη μέρα, εκτός ωρών ησυχίας: τι είναι νέο από την τελευταία σου επίσκεψη",
      "mn.sum": "{n} νέα για σένα · {w} projects έγραψαν", "mn.since": "Από την τελευταία σου επίσκεψη {d}", "mn.first": "Πρώτη επίσκεψη σε αυτή τη συσκευή: από εδώ και πέρα, ό,τι έρχεται μετά φαίνεται εδώ.",
      "mn.wrote": "Έγραψαν: {p}", "mn.wait": "{n} σε περιμένουν συνολικά", "mn.ok": "Τα είδα για σήμερα", "mn.seen": "Είδες τα σημερινά νέα. Τα επόμενα έρχονται αύριο.",
      "mn.quiet": "🍃 Ώρες ησυχίας ως τις {t}.", "mn.none": "Τίποτα νέο από τότε.", "mn.new": "νέο",
      "w.finplan": "Οικονομικό σχέδιο", "d.finplan": "Το σχέδιο που κρατούν οι ρουτίνες οικονομικών των Γλαρόλυκων: προθεσμίες, χρέη, σχέδια και αναλύσεις· τα ποσά ακολουθούν την Απόκρυψη ποσών",
      "fp.none": "Δεν υπάρχει ακόμα οικονομικό σχέδιο στον δίσκο ({f}).", "fp.bad": "Το οικονομικό σχέδιο δεν διαβάζεται (δεν είναι FIN-v1).", "fp.old": "παλιό: γράφτηκε {d}", "fp.upd": "γράφτηκε {d}",
      "fp.sum": "{d} ανοιχτές προθεσμίες · {l} εκπρόθεσμες", "fp.c.summary": "ποσά", "fp.c.deadlines": "προθεσμίες", "fp.c.tasks": "εργασίες", "fp.c.banks": "τράπεζες",
      "fp.c.debts": "χρέη", "fp.c.investments": "επενδύσεις", "fp.c.plans": "σχέδια", "fp.c.analyses": "αναλύσεις",
      "fp.late": "εκπρόθεσμη", "fp.paid": "πληρώθηκε", "fp.behind": "{n} σχέδια πίσω", "fp.debtNext": "επόμενη {d}", "fp.monthly": "{a} τον μήνα", "fp.open": "Άνοιξε το αρχείο",
      "fp.st.on-track": "στην ώρα του", "fp.st.behind": "πίσω", "fp.st.done": "έγινε", "fp.st.paused": "σε παύση",
      "w.glwing": "Πτέρυγα Γλαρόλυκων", "d.glwing": "Η εκδοτική πτέρυγα από το αρχείο γραφείου της: τύπος, ανακοινώσεις, σημερινές αναρτήσεις, προϊόντα",
      "gl.none": "Δεν υπάρχει ακόμα αρχείο γραφείου από τους Γλαρόλυκους.", "gl.press": "Τύπος (30 μέρες)", "gl.ann": "Επόμενες 14 μέρες", "gl.insta": "{n} αναρτήσεις σήμερα ακόμα",
      "gl.late": "{n} αναρτήσεις των τελευταίων ημερών χωρίς «έγινε»", "gl.prod": "Προϊόντα", "gl.team": "Ομάδα", "gl.sum": "{p} στον τύπο · {a} προγραμματισμένα",
      "gl.more": "Δεν υπάρχουν ακόμα ρόλοι στο αρχείο γραφείου τους (GL-ROLES-1).", "gl.roles": "Ρόλοι: {w} σε περιμένουν · {k} δουλεύουν · {d} έγιναν",
      "gl.st.wait": "σε περιμένει", "gl.st.work": "δουλεύει", "gl.st.done": "έγινε", "gl.st.off": "εκτός"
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
  var IDS = ["morning", "office", "queue", "three", "waitsfor", "itroom", "accroom", "next24", "postoffice", "hall", "line", "rules", "finplan", "glwing", "review"];
  var MARKS_KEY = "oros-today-office";
  var ui = { tab: "dec", open: "", form: "", draft: "", project: "", unconf: false, po: "", rp: "" };
  // BR-TODAY-96: done and snooze follow the person to every device
  // (the synced "today" slice, host.marks / host.setMarks, each item on
  // its own, newest wins). This device's marks from before go up once
  // (MARKS_UP); after that the slice is what counts, so a mark taken
  // back on another device does not come back from here. The day's
  // reminder (remind) stays on this device.
  var MARKS_UP = "oros-today-office-up";
  function syncHost() {
    try { var p = root.parent, h = p && p !== root ? p.orosToday : null; return h && typeof h.marks === "function" && typeof h.setMarks === "function" ? h : null; } catch (e) { return null; }
  }
  function localMarks() { try { return cleanMarks(JSON.parse(localStorage.getItem(MARKS_KEY) || "null")); } catch (e) { return cleanMarks(null); } }
  function marksRead() {
    var loc = localMarks(), H = syncHost();
    if (!H) return loc;
    var up = false;
    try { up = localStorage.getItem(MARKS_UP) === "1"; } catch (e) { up = true; }
    if (!up) {
      var ok = false;
      try { ok = H.setMarks(mergedUp(H.marks(), loc)); } catch (e) { ok = false; }
      if (ok) { try { localStorage.setItem(MARKS_UP, "1"); } catch (e) {} }
      else return loc;
    }
    var sy;
    try { sy = H.marks(); } catch (e) { return loc; }
    var m = cleanMarks({ done: sy.done, snooze: sy.snooze });
    m.remind = loc.remind;
    return m;
  }
  // The first upload: what the slice has, plus this device's own.
  function mergedUp(sy, loc) {
    var out = { done: {}, snooze: {} };
    ["done", "snooze"].forEach(function (f) {
      Object.keys((sy && sy[f]) || {}).forEach(function (k) { out[f][k] = sy[f][k]; });
      Object.keys(loc[f]).forEach(function (k) { if (out[f][k] === undefined) out[f][k] = loc[f][k]; });
    });
    return out;
  }
  function marksWrite(m) {
    var now = Date.now();
    Object.keys(m.snooze).forEach(function (k) { if (m.snooze[k] <= now) delete m.snooze[k]; });
    var dk = Object.keys(m.done);
    if (dk.length > 300) dk.slice(0, dk.length - 300).forEach(function (k) { delete m.done[k]; });
    try { localStorage.setItem(MARKS_KEY, JSON.stringify(m)); } catch (e) {}
    var H = syncHost();
    if (H) { try { H.setMarks({ done: m.done, snooze: m.snooze }); } catch (e) {} }
  }
  // P21 «what you use»: a card used (a tap or a key inside it) counts once a day.
  var USE_KEY = "oros-today-use";
  function useRead() { try { return JSON.parse(localStorage.getItem(USE_KEY) || "null"); } catch (e) { return null; } }
  function useNote(e) {
    var w = e && e.target && e.target.closest ? e.target.closest("[data-id]") : null;
    var eb = document.getElementById("edit-btn");
    if (!w || !w.closest("#main") || (eb && eb.getAttribute("aria-pressed") === "true")) return;
    var id = w.getAttribute("data-id"), lab = w.querySelector(".tile-label, .w-title, h2, h3");
    var ty = ymdOf(Date.now()), m = useRead(), c = useClean(m, ty);
    if (c.d[id] && c.d[id].indexOf(ty) >= 0) return;
    try { localStorage.setItem(USE_KEY, JSON.stringify(useAdd(m, id, lab ? lab.textContent.trim() : "", ty))); } catch (e2) {}
  }
  document.addEventListener("click", useNote, true);
  document.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") useNote(e); }, true);
  function V() { return root.OrosTodayVillage || null; }
  function offices() { var v = V(); return v && typeof v.offices === "function" ? v.offices() : null; }
  function parentWin() { try { return (root.parent && root.parent !== root) ? root.parent : null; } catch (e) { return null; } }
  // Wave 2: the inboxes, LINE.md and RUN-RULES.md, read through the
  // shell's orosFS (read only), at most every 10 minutes, only for the
  // cards in the layout; kept in memory only.
  var READ_MS = 10 * 60000, TEXT_MAX = 1024 * 1024, INBOX_MAX = 30;
  var texts = { inbox: null, line: null, rules: null, fin: null, review: null, at: {}, busy: {} };
  var FIN_PATH = "Claude/Γλαρόλυκοι/finance/village-finance.json";   // i18n-inline-ok: a path on the disk (FIN-v1), not shown text
  function fsApi() {
    var p = parentWin();
    try { var f = p && p.orosFS; return f && typeof f.ls === "function" && typeof f.readText === "function" ? f : null; } catch (e) { return null; }
  }
  function shared() { var v = V(); return (v && v.folder ? v.folder() : "Claude/Κοινό/shared/office").replace(/\/shared\/office$/, ""); }
  function readOne(F, path) {
    var st = typeof F.stat === "function" ? Promise.resolve().then(function () { return F.stat(path); }).catch(function () { return null; }) : Promise.resolve(null);
    return st.then(function (s) {
      if (s && s.size > TEXT_MAX) return null;
      return Promise.resolve().then(function () { return F.readText(path); }).then(function (t0) { return typeof t0 === "string" ? t0 : String(t0 || ""); }, function () { return null; });
    });
  }
  function readTexts(which, force, onDone) {
    var F = fsApi();
    if (!F) { texts[which] = which === "inbox" ? [] : ""; return; }
    if (texts.busy[which] || (!force && texts[which] !== null && Date.now() - (texts.at[which] || 0) < READ_MS)) return;
    var base = "/internal/" + shared(), job;
    if (which === "inbox") {
      job = Promise.resolve().then(function () { return F.ls(base + "/inbox"); }).then(function (l) {
        var files = (l || []).filter(function (e) { return e && !e.dir && /\.md$/i.test(e.name || "") && !/\(conflict/i.test(e.name) && e.name.charAt(0) !== "."; }).slice(0, INBOX_MAX);
        return files.reduce(function (pr, e) {
          return pr.then(function (out) { return readOne(F, base + "/inbox/" + e.name).then(function (t0) { if (t0 !== null) out.push({ name: e.name, text: t0 }); return out; }); });
        }, Promise.resolve([]));
      }, function () { return []; });
    } else if (which === "fin") job = readOne(F, "/internal/" + FIN_PATH).then(function (t0) { return t0 || ""; });
    else job = readOne(F, base + (which === "line" ? "/shared/office/LINE.md" : which === "review" ? "/shared/office/weekly-review.md" : "/routines/RUN-RULES.md")).then(function (t0) { return t0 || ""; });
    texts.busy[which] = true;
    job.then(function (v) {
      var was = JSON.stringify(texts[which]);
      texts[which] = v; texts.at[which] = Date.now(); texts.busy[which] = false;
      if (onDone && was !== JSON.stringify(v)) onDone();
    }, function () { texts.busy[which] = false; });
  }
  var week = { v: undefined };
  function load(ctx, ids, force) {
    var v = V(), on = function (id) { return ids.indexOf(id) >= 0; };
    if (v && typeof v.readOffice === "function" && IDS.some(on)) v.readOffice(force, ctx.render);
    if (on("postoffice")) readTexts("inbox", force, ctx.render);
    if (on("line")) readTexts("line", force, ctx.render);
    if (on("finplan")) readTexts("fin", force, ctx.render);
    if (on("review")) readTexts("review", force, ctx.render);
    if (on("hall")) {
      readTexts("rules", force, ctx.render);
      var H = ctx.host();
      if (H && typeof H.tsWeek === "function") Promise.resolve().then(function () { return H.tsWeek(); }).then(function (w) {
        var was = JSON.stringify(week.v); week.v = w || null; if (was !== JSON.stringify(week.v)) ctx.render();
      }, function () { week.v = null; });
    }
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
  function skin() { return root.OrosTodaySkin || null; }
  // P36 (BR-TODAY-93): a Claude Code link opens on the right half of the screen, beside orOS.
  function openUrl(u) {
    u = https(u);
    if (!u) return;
    var S = skin();
    if (S && S.core.splitUrl(u) && S.beside(u, "right")) return;
    try { root.open(u, "_blank", "noopener,noreferrer"); } catch (e) {}
  }
  // OPEN-1 (CONTRACT-v1 «Open targets»): an item's targets that work
  // here, in menu order (village.js openOrder), each { k, label, go }.
  // A click only opens; nothing is changed.
  function myHosts(H) {
    var out = [];
    try { if (H && typeof H.sites === "function") out = out.concat(H.sites() || []); } catch (e) {}
    try { var vk = H && typeof H.vk === "function" ? H.vk() : null, m = vk && vk.sites; if (Array.isArray(m)) out = out.concat(m); } catch (e) {}
    return out;
  }
  function targets(ctx, op, title) {
    var Vc = V() && V().core, H = ctx.host();
    if (!op || !Vc || typeof Vc.openOrder !== "function") return [];
    var hosts = myHosts(H), out = [];
    // only targets that work here count; the label goes to the first of them
    var ok = {};
    ok.claude = !!op.claude; ok.oros = !!(op.oros && H && typeof H.openItem === "function");
    ok.web = !!(op.web && Vc.webOk(op.web, hosts)); ok.file = !!(op.file && H && typeof H.open === "function");
    var here = {};
    Object.keys(ok).forEach(function (k) { if (ok[k]) here[k] = op[k]; });
    if (op.label) here.label = op.label;
    Vc.openOrder(here).forEach(function (k, i) {
      var lb = i === 0 && op.label ? op.label : "";
      if (k === "claude") out.push({ k: k, label: lb || t("go.claude"), go: function () { openUrl(op.claude); } });
      else if (k === "oros" && H && typeof H.openItem === "function") out.push({ k: k, label: lb || t("go.oros"), go: function () { H.openItem(op.oros.app, op.oros.title || title); } });
      else if (k === "web" && Vc.webOk(op.web, hosts)) {
        var h = ""; try { h = new URL(op.web).hostname.replace(/^www\./, ""); } catch (e) {}
        out.push({ k: k, label: lb || t("go.web", { h: h }), go: function () { openUrl(op.web); } });
      } else if (k === "file" && H && typeof H.open === "function") out.push({ k: k, label: lb || t("go.file"), go: function () { H.open("files", { path: "/internal/" + op.file }); } });
    });
    return out;
  }
  function run(ctx, x) { if (ctx.editing()) return; try { x.go(); } catch (e) { if (ctx.toast) ctx.toast(t("go.fail")); } }
  // One target opens at once; several show a small menu under the row,
  // with «Details» last when the row has its own details.
  function goTo(ctx, li, op, title, details) {
    var list = targets(ctx, op, title);
    if (!list.length) { if (details) details(); return; }
    if (list.length === 1 && !details) { run(ctx, list[0]); return; }
    var old = li.querySelector(".of-go");
    if (old) { old.remove(); return; }
    var m = el("div", "det-acts of-go");
    list.forEach(function (x) { m.appendChild(button("det-act", x.label, function () { run(ctx, x); })); });
    if (details) m.appendChild(button("det-act quiet", t("go.more"), function () { details(); }));
    li.appendChild(m);
    var f = m.querySelector("button"); if (f) f.focus();
  }
  // a row whose click goes where its item leads; with no target, as before
  function goLine(ctx, cls, main, side, sub, op, fallback, warn) {
    var li;
    var has = targets(ctx, op, main).length;
    li = line(cls, main, side, sub, has ? function () { goTo(ctx, li, op, main, null); } : fallback, warn);
    return li;
  }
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
      var S = skin();
      var li = line("of-st-" + r.state + (S && r.file && S.isNew(r.updated, "") ? " of-new" : ""), r.name, side, bits.join(" · "), r.file ? function () {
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
      return goLine(ctx, "", x.title, "", bits.filter(Boolean).join(" · "), x.open, x.link ? function () { openUrl(x.link); } : null);
    });
    section("dt.working", d.working, function (x) { return goLine(ctx, "", x.title, x.waitsOn ? "→ " + (NAMES[x.waitsOn] || x.waitsOn) : "", "", x.open, x.link ? function () { openUrl(x.link); } : null); });
    section("dt.done", d.done, function (x) { return line("", x.title, dShort(x.at), ""); });
    section("dt.routines", d.routines, function (r) {
      var bits = [r.next ? t("rm.next", { d: at(r.next) }) : "", r.last ? t("rm.last", { d: ago(r.last) }) : "", r.note];
      return goLine(ctx, "", r.name, r.result ? t("rm." + r.result) : "", bits.filter(Boolean).join(" · "), r.open, r.link ? function () { openUrl(r.link); } : null, r.result === "failed" || r.result === "issues");
    });
    section("dt.team", d.team, function (x) { return line("", x.role, "", x.job); });
    section("dt.outside", d.outside, function (x) {
      return goLine(ctx, "", x.title, t("who." + x.who), [x.asked ? t("q.since", { d: dShort(x.asked) }) : "", x.follow ? t("q.follow", { d: dShort(x.follow) }) : ""].filter(Boolean).join(" · "), x.open, x.link ? function () { openUrl(x.link); } : null);
    });
    section("dt.ready", d.ready, function (x) { return goLine(ctx, "", x.title, x.kind ? t("r." + x.kind) : "", x.since ? t("q.since", { d: dShort(x.since) }) : "", x.open, x.link ? function () { openUrl(x.link); } : null); });
    section("dt.products", d.products, function (x) { return goLine(ctx, "", x.name, x.stage ? t("sg." + x.stage) : "", x.next, x.open, x.link ? function () { openUrl(x.link); } : null); });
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
    var S = skin();
    if (S && S.isNew(x.checked || 0, x.since)) bits.unshift("• " + t("mn.new"));
    return bits.join(" · ");
  }
  function itemRow(ctx, x, todayYmd, showTab) {
    var late = !!x.deadline && x.deadline < todayYmd, S = skin();
    var li = line("of-item" + (S && S.isNew(x.checked || 0, x.since) ? " of-new" : ""), x.title, x.name + (showTab ? " · " + t("t." + x.tab) : ""), itemBits(x), function () {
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
    var go = targets(ctx, x.open, x.title);
    if (go.length) go.forEach(function (g) { row2.appendChild(button("det-act", g.label, function () { run(ctx, g); })); });
    else if (x.link) row2.appendChild(button("det-act", t("a.thread"), function () { openUrl(x.link); }));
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
    if (o.length && m.remind !== ty && it.size !== "S" && !(skin() && skin().quiet())) {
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
      var f0 = x.items.filter(function (i2) { return i2.open; })[0];
      ul.appendChild(goLine(ctx, "", x.toName, t("wf.n", { n: x.items.length }), t("wf.from", { l: x.from.join(", ") }) + (sub ? " · " + sub : ""), f0 ? f0.open : null, null, x.items.length > 1));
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
      ul.appendChild(goLine(ctx, "", r.name, r.result ? t("rm." + r.result) : "", bits, r.open, r.link ? function () { openUrl(r.link); } : null, r.result === "failed" || r.result === "issues"));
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
      ul.appendChild(goLine(ctx, "", r.routine, hm, r.name, r.open, r.link ? function () { openUrl(r.link); } : null, r.result === "failed"));
    });
    box.appendChild(ul);
    return box;
  }
  // ---- Wave 2 ----
  function textFrame(ctx, box, v) {
    if (v === null || v === undefined) { box.appendChild(el("div", "more", t("o.wait"))); return box; }
    return false;
  }
  function hrs(ms) { var m = Math.round(ms / 60000), h = Math.floor(m / 60); return h ? h + ":" + pad(m % 60) : m + "′"; }
  function openFile(ctx, rel) { var H = ctx.host(); if (!ctx.editing() && H) H.open("files", { path: "/internal/" + rel }); }
  // A form the owner writes himself, preview first (P20 message, P10 rule).
  function ownForm(ctx, kind, label, ph, path, group, onSent) {
    var form = el("div", "vg-form of-form");
    var inp = el("input", "vg-in");
    inp.type = "text"; inp.maxLength = kind === "rule" ? 400 : 600; inp.placeholder = ph;
    inp.setAttribute("aria-label", ph);
    inp.value = ui.draft;
    var pre = el("div", "of-pre");
    function paint() { pre.textContent = note(kind, Date.now(), "preview", inp.value.trim(), group, zone()).text.replace(/^\n/, ""); }
    inp.addEventListener("input", function () { ui.draft = inp.value; paint(); });
    var go = button("det-act", t("a.send"), function () {
      var v = inp.value.trim(), VV = V();
      if (kind === "msg" && !v) { inp.focus(); return; }
      if (!path) { ctx.toast(t("a.noInbox")); return; }
      if (!VV || typeof VV.noteTo !== "function") { ctx.toast(t("a.fail")); return; }
      go.disabled = true;
      var e = note(kind, Date.now(), Math.random().toString(36).slice(2, 10), v, group, zone());
      VV.noteTo(path, e.text, e.key).then(function (r) {
        if (r && (r.ok || r.why === "later")) { ctx.toast(r.ok ? t("a.sent", { p: label }) : t("a.waits")); ui.draft = ""; onSent(); ctx.render(); return; }
        go.disabled = false; ctx.toast(t("a.fail"));
      }, function () { go.disabled = false; ctx.toast(t("a.fail")); });
    });
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); go.click(); } });
    paint();
    form.appendChild(inp);
    form.appendChild(el("div", "more", kind === "rule" ? t("rq.to") : t("a.preview", { p: label })));
    form.appendChild(pre);
    form.appendChild(go);
    form.appendChild(button("det-act", t("a.cancel"), function () { ui.draft = ""; onSent(); ctx.render(); }));
    return form;
  }
  // P20 the post office
  function postofficeWidget(ctx, it) {
    var v = texts.inbox, box = shell(ctx, it, t("w.postoffice")), st = textFrame(ctx, box, v);
    if (st !== false) return st;
    var rows = postOffice(v);
    if (!rows.length) { if (!ctx.editing()) return null; box.appendChild(el("div", "more", t("po.none"))); return box; }
    var a = rows.reduce(function (x, r) { return x + r.fresh; }, 0), b = rows.reduce(function (x, r) { return x + r.prog; }, 0);
    box.appendChild(el("div", "cash-big", t("po.sum", { a: a, b: b, n: rows.length })));
    if (it.size === "S") return box;
    if (strict(ctx)) { box.appendChild(el("div", "more", t("o.hidden", { n: a + b }))); return box; }
    var ul = el("ul", "rs-list vg-list");
    rows.slice(0, cap(it)).forEach(function (r) {
      var li = line("", r.name, t("po.n", { a: r.fresh, b: r.prog }), "", function () {
        if (ctx.editing()) return;
        ui.po = ui.po === r.name ? "" : r.name; ui.draft = ""; ui.form = ""; ctx.render();
      }, r.fresh > 0);
      li.querySelector(".rs-n").setAttribute("aria-expanded", ui.po === r.name ? "true" : "false");
      if (ui.po === r.name) {
        var d = el("div", "of-detail");
        var tl = el("ul", "rs-list vg-list");
        r.tail.forEach(function (e) {
          tl.appendChild(line("", e.text || e.id, e.status ? t("po.st." + e.status) || e.statusText : "", [e.when, e.from, e.id].filter(Boolean).join(" · "), null, e.status === "new"));
        });
        d.appendChild(tl);
        if (ui.form === "msg") d.appendChild(ownForm(ctx, "msg", r.name, t("po.ph"), inbox(r.name), null, function () { ui.form = ""; }));
        else {
          var acts = el("div", "det-acts");
          acts.appendChild(button("det-act", t("po.write", { p: r.name }), function () { ui.form = "msg"; ui.draft = ""; ctx.render(); }));
          acts.appendChild(button("det-act quiet", t("po.open"), function () { openFile(ctx, shared() + "/inbox/" + r.name + ".md"); }));
          d.appendChild(acts);
        }
        li.appendChild(d);
      }
      ul.appendChild(li);
    });
    box.appendChild(ul);
    return box;
  }
  // P22 the shared notebook
  function lineWidget(ctx, it) {
    var v = texts.line, box = shell(ctx, it, t("w.line")), st = textFrame(ctx, box, v);
    if (st !== false) return st;
    var l = lineParse(v);
    if (!l.length) { if (!ctx.editing()) return null; box.appendChild(el("div", "more", t("ln.none"))); return box; }
    var open = l.filter(function (x) { return x.open; }).length;
    box.appendChild(el("div", "cash-big", t("ln.open", { n: open }) + " · " + t("ln.done", { n: l.length - open })));
    if (it.size !== "S" && !strict(ctx)) {
      var grid = el("div", "of-cards");
      l.slice(0, cap(it)).forEach(function (x) {
        var c = el("div", "of-card" + (x.open ? " open" : ""));
        c.appendChild(el("div", "of-card-h", [x.id, x.type ? t("ln.t." + x.type) : "", x.office, x.date].filter(Boolean).join(" · ")));
        c.appendChild(el("div", "of-card-b", x.text));
        grid.appendChild(c);
      });
      box.appendChild(grid);
    }
    box.appendChild(button("det-act", t("ln.openFile"), function () { openFile(ctx, shared() + "/shared/office/LINE.md"); }));
    return box;
  }
  // WREV-1 the weekly review card
  function reviewWidget(ctx, it) {
    var v = texts.review, box = shell(ctx, it, t("w.review")), st = textFrame(ctx, box, v);
    if (st !== false) return st;
    var r = reviewParse(v);
    if (!r) { if (!ctx.editing()) return null; box.appendChild(el("div", "more", t("rv.none"))); return box; }
    box.appendChild(el("div", "cash-big", t("rv.of", { d: dShort(r.date) })));
    if (it.size !== "S") {
      var ul = el("ul", "rs-list vg-list"), n = it.size === "M" ? 6 : it.size === "L" ? 14 : 40;
      r.lines.slice(0, n).forEach(function (x) { ul.appendChild(line("", x.text, "", "")); });
      box.appendChild(ul);
      if (r.lines.length > n) box.appendChild(el("div", "more", t("rv.more", { n: r.lines.length - n })));
    }
    box.appendChild(button("det-act", t("rv.open"), function () { openFile(ctx, shared() + "/shared/office/weekly-review.md"); }));
    return box;
  }
  // P21 the town hall
  function hallWidget(ctx, it) {
    var l = offices(), box = shell(ctx, it, t("w.hall")), st = frame(ctx, box, (l || []).length);
    if (st !== false) return st;
    var ty = today(ctx), h = hall(l, ty, Date.now(), marksRead(), week.v);
    function head(k, vars) { box.appendChild(el("div", "of-wing", t(k, vars))); }
    head("hl.load");
    box.appendChild(el("div", "cash-big", t("hl.loadLine", { a: hrs(h.load.minutes * 60000), b: hrs(h.load.worked) })));
    if (h.load.goal && it.size !== "S") box.appendChild(el("div", "more", t("hl.goal", { g: hrs(h.load.goal * 60000) })));
    if (it.size === "S") return box;
    head("hl.week");
    box.appendChild(el("div", "more", t("hl.done", { n: h.done.length })));
    var ul = el("ul", "rs-list vg-list");
    h.done.slice(0, it.size === "M" ? 3 : 8).forEach(function (x) { ul.appendChild(line("", x.title, x.name, dShort(x.at))); });
    box.appendChild(ul);
    head("hl.plan");
    var pl = el("ul", "rs-list vg-list");
    if (!h.plan.length) box.appendChild(el("div", "more", t("hl.none")));
    h.plan.slice(0, cap(it)).forEach(function (x) { pl.appendChild(line("", x.title, x.name, [dShort(x.date), t("hl.k." + x.what)].join(" · "), null, x.what === "deadline")); });
    box.appendChild(pl);
    if (h.calendar.length) {
      head("hl.cal");
      var cl = el("ul", "rs-list vg-list");
      h.calendar.forEach(function (d) {
        cl.appendChild(line("", dShort(d.date) + " · " + d.items.map(function (x) { return x.title; }).join(" · "),
          d.clash ? t("hl.clash") : "", d.items.map(function (x) { return [x.name, x.kind, x.time].filter(Boolean).join(" "); }).join(" · "), null, d.clash));
      });
      box.appendChild(cl);
    }
    if (it.size !== "M") {
      head("hl.use");
      var top = useTop(useRead(), today(ctx), 5);
      if (!top.length) box.appendChild(el("div", "more", t("hl.use0")));
      var uu = el("ul", "rs-list vg-list");
      top.forEach(function (x) { uu.appendChild(line("", x.label, x.days === 1 ? t("hl.use1") : t("hl.useN", { n: x.days }), "")); });
      box.appendChild(uu);
    }
    var rules = rulesParse(texts.rules);
    if (rules.length) {
      head("hl.rules", { n: rules.length });
      if (it.size === "F" || it.size === "L") {
        var rl = el("ul", "rs-list vg-list");
        rules.slice(0, it.size === "F" ? 30 : 8).forEach(function (r) { rl.appendChild(line("", r.n + ". " + r.text, "", "")); });
        box.appendChild(rl);
      }
      box.appendChild(button("det-act", t("hl.openRules"), function () { openFile(ctx, shared() + "/routines/RUN-RULES.md"); }));
    }
    return box;
  }
  // P10 repeated asks
  function rulesWidget(ctx, it) {
    var q = queue(offices() || [], Date.now(), marksRead()), g = repeats(q.items.concat(q.unconf));
    var box = shell(ctx, it, t("w.rules")), st = frame(ctx, box, g.length);
    if (st !== false) return st;
    var ul = el("ul", "rs-list vg-list");
    g.slice(0, cap(it)).forEach(function (x, i) {
      var key = x.by + ":" + hash(x.label);
      var main = x.by === "kind" ? t("rq.kind", { n: x.items.length, k: t("k." + x.kind) }) : x.label;
      var names = x.items.map(function (i2) { return i2.name; }).filter(function (n, j, a) { return a.indexOf(n) === j; }).join(", ");
      var li = line("", main, t("rq.times", { n: x.items.length }), names + (it.size !== "S" ? " · " + x.items.slice(0, 3).map(function (i2) { return i2.title; }).join(" · ") : ""), function () {
        if (ctx.editing()) return;
        ui.rp = ui.rp === key ? "" : key; ui.draft = ""; ctx.render();
      }, true);
      if (ui.rp === key) li.appendChild(ownForm(ctx, "rule", "Koulaxizis", t("rq.ph"), inbox("Koulaxizis"), x, function () { ui.rp = ""; }));
      ul.appendChild(li);
    });
    box.appendChild(ul);
    return box;
  }
  // ---- P26 (BR-TODAY-93): the morning news ----
  function morningWidget(ctx, it) {
    var S = skin(), l = offices() || [], now = Date.now();
    var box = shell(ctx, it, t("w.morning"));
    if (!S) return ctx.editing() ? box : null;
    if (S.quiet()) { box.appendChild(el("div", "more", t("mn.quiet", { t: S.get().to }))); return box; }
    var st = frame(ctx, box, l.length);
    if (st !== false) return st;
    if (!S.morningDue()) { box.appendChild(el("div", "more", t("mn.seen"))); return box; }
    var m = marksRead(), q = queue(l, now, m), n = S.core.news(S.get(), q.items, overview(l, now, m)), prev = S.get().prev, ty = today(ctx);
    if (!prev) box.appendChild(el("div", "more", t("mn.first")));
    else {
      box.appendChild(el("div", "cash-big", t("mn.sum", { n: n.items.length, w: n.wrote.length })));
      box.appendChild(el("div", "more", t("mn.since", { d: ago(prev) }) + " · " + t("mn.wait", { n: n.waiting })));
      if (it.size !== "S") {
        if (!n.items.length) box.appendChild(el("div", "more", t("mn.none")));
        var ul = el("ul", "rs-list vg-list");
        n.items.slice(0, cap(it)).forEach(function (x) { ul.appendChild(itemRow(ctx, x, ty, true)); });
        box.appendChild(ul);
        if (n.wrote.length) box.appendChild(el("div", "more", t("mn.wrote", { p: n.wrote.map(function (r) { return r.name; }).join(", ") })));
      }
    }
    var acts = el("div", "det-acts");
    acts.appendChild(button("det-act", t("mn.ok"), function () { S.morningSeen(); ctx.render(); }));
    box.appendChild(acts);
    return box;
  }
  // ---- P13 (BR-TODAY-94): the financial plan (FIN-v1), read live, memory only ----
  function money(ctx, v, unit) {
    if (v === null || v === undefined) return "";
    if (unit && unit !== "€") return String(v) + (unit === "%" ? "%" : " " + unit);
    if (ctx.hidden && ctx.hidden()) return "•••";
    try { return new Intl.NumberFormat(loc(), { style: "currency", currency: "EUR" }).format(v); } catch (e) { return v + " €"; }
  }
  function finplanWidget(ctx, it) {
    var box = shell(ctx, it, t("w.finplan"));
    if (texts.fin === null) { box.appendChild(el("div", "more", t("o.wait"))); return box; }
    if (!texts.fin) { if (!ctx.editing()) return null; box.appendChild(el("div", "more", t("fp.none", { f: FIN_PATH }))); return box; }
    var ty = today(ctx), f = finParse(texts.fin, ty, Date.now());
    if (!f) { box.appendChild(el("div", "more", t("fp.bad"))); return box; }
    if (strict(ctx)) { box.appendChild(el("div", "more", t("o.hidden", { n: f.counts.deadlines + f.counts.tasks }))); return box; }
    box.appendChild(el("div", "cash-big", t("fp.sum", { d: f.counts.due, l: f.counts.late })));
    var head = [f.old ? t("fp.old", { d: ago(f.updated) }) : t("fp.upd", { d: ago(f.updated) })];
    if (f.counts.behind) head.push(t("fp.behind", { n: f.counts.behind }));
    box.appendChild(el("div", "more" + (f.old ? " late" : ""), head.join(" · ")));
    var env = FIN_LISTS.filter(function (k) { return f.counts[k]; }).map(function (k) { return f.counts[k] + " " + t("fp.c." + k); });
    if (env.length) box.appendChild(el("div", "more of-env", env.join(" · ")));
    if (it.size === "S") return box;
    var ul = el("ul", "rs-list vg-list");
    f.summary.slice(0, 6).forEach(function (x) { ul.appendChild(line("", x.label, money(ctx, x.value, x.unit), x.note)); });
    box.appendChild(ul);
    var dl = f.deadlines.filter(function (x) { return x.status !== "paid"; }).slice(0, cap(it));
    if (dl.length) {
      box.appendChild(el("div", "of-h", t("fp.c.deadlines")));
      var u2 = el("ul", "rs-list vg-list");
      dl.forEach(function (x) {
        var sub = [x.date ? dShort(x.date) : "", x.bank, x.area, x.late ? t("fp.late") : ""].filter(Boolean).join(" · ");
        u2.appendChild(line(x.late ? "of-st-wait" : "", x.title, money(ctx, x.amount, "€"), sub, null, x.late));
      });
      box.appendChild(u2);
    }
    if (it.size !== "M") {
      if (f.debts.length) {
        box.appendChild(el("div", "of-h", t("fp.c.debts")));
        var u3 = el("ul", "rs-list vg-list");
        f.debts.slice(0, 6).forEach(function (x) { u3.appendChild(line("", x.title, money(ctx, x.balance, "€"), [x.monthly !== null ? t("fp.monthly", { a: money(ctx, x.monthly, "€") }) : "", x.next ? t("fp.debtNext", { d: dShort(x.next) }) : ""].filter(Boolean).join(" · "))); });
        box.appendChild(u3);
      }
      if (f.plans.length) {
        box.appendChild(el("div", "of-h", t("fp.c.plans")));
        var u4 = el("ul", "rs-list vg-list");
        f.plans.slice(0, 6).forEach(function (x) { u4.appendChild(line("", x.title, x.status ? t("fp.st." + x.status) : "", [x.horizon, x.next].filter(Boolean).join(" · "), null, x.status === "behind")); });
        box.appendChild(u4);
      }
      if (f.analyses.length) {
        box.appendChild(el("div", "of-h", t("fp.c.analyses")));
        var u5 = el("ul", "rs-list vg-list");
        f.analyses.slice(0, 4).forEach(function (x) { u5.appendChild(line("", x.title, x.date ? dShort(x.date) : "", x.finding, x.link ? function () { openUrl(x.link); } : null)); });
        box.appendChild(u5);
      }
    }
    var acts = el("div", "det-acts");
    acts.appendChild(button("det-act", t("fp.open"), function () { openFile(ctx, FIN_PATH); }));
    if (f.source.link) acts.appendChild(button("det-act", f.source.title || t("fp.open"), function () { openUrl(f.source.link); }));
    box.appendChild(acts);
    return box;
  }

  // ---- P32 (BR-TODAY-94): the Γλαρόλυκοι wing ----
  function glwingWidget(ctx, it) {
    var l = offices(), box = shell(ctx, it, t("w.glwing"));
    if (!l) { box.appendChild(el("div", "more", t("o.wait"))); return box; }
    var ty = today(ctx), g = glWing(l, ty);
    if (!g) { if (!ctx.editing()) return null; box.appendChild(el("div", "more", t("gl.none"))); return box; }
    if (strict(ctx)) { box.appendChild(el("div", "more", t("o.hidden", { n: g.press.length + g.announce.length }))); return box; }
    box.appendChild(el("div", "cash-big", t("gl.sum", { p: g.press.length, a: g.announce.length })));
    var bits = [t("o.upd", { d: ago(g.updated) })];
    if (g.insta.length) bits.push(t("gl.insta", { n: g.insta.length }));
    if (g.late.length) bits.push(t("gl.late", { n: g.late.length }));
    box.appendChild(el("div", "more", bits.join(" · ")));
    if (g.roles.length) {
      var rc = { wait: 0, work: 0, done: 0, off: 0 };
      g.roles.forEach(function (r) { rc[r.state]++; });
      box.appendChild(el("div", "more", t("gl.roles", { w: rc.wait, k: rc.work, d: rc.done })));
    }
    if (it.size === "S") return box;
    if (g.roles.length) {
      box.appendChild(el("div", "of-h", t("gl.team")));
      var ul0 = el("ul", "rs-list vg-list");
      g.roles.filter(function (r) { return r.state !== "off"; }).slice(0, it.size === "M" ? 6 : 22).forEach(function (r) {
        var sub = [r.kind ? t("k." + r.kind) : "", r.deadline ? t("q.by", { d: dShort(r.deadline) }) : "", r.minutes ? t("q.min", { n: r.minutes }) : "", r.note].filter(Boolean).join(" · ");
        ul0.appendChild(line("of-st-" + (r.state === "done" ? "quiet" : r.state), r.name, t("gl.st." + r.state), sub,
          r.thread && g.chan ? function () { openUrl("https://claude.ai/code/project/" + g.chan + "?thread=" + r.thread); } : null, r.state === "wait"));
      });
      box.appendChild(ul0);
    }
    if (g.announce.length) {
      box.appendChild(el("div", "of-h", t("gl.ann")));
      var ua = el("ul", "rs-list vg-list");
      g.announce.slice(0, cap(it)).forEach(function (x) {
        ua.appendChild(goLine(ctx, x.date === ty ? "of-st-wait" : "", x.title, dShort(x.date) + (x.time ? " " + x.time : ""), x.kind, x.open, x.link ? function () { openUrl(x.link); } : null, x.date === ty));
      });
      box.appendChild(ua);
    }
    if (g.press.length) {
      box.appendChild(el("div", "of-h", t("gl.press")));
      var up = el("ul", "rs-list vg-list");
      g.press.slice(0, it.size === "M" ? 3 : 8).forEach(function (x) { up.appendChild(line("", x.title, dShort(x.date), [x.outlet, x.quote ? "«" + x.quote + "»" : ""].filter(Boolean).join(" · "), x.link ? function () { openUrl(x.link); } : null)); });
      box.appendChild(up);
    }
    if (it.size !== "M") {
      if (g.products.length) {
        box.appendChild(el("div", "of-h", t("gl.prod")));
        var ur = el("ul", "rs-list vg-list");
        g.products.slice(0, 8).forEach(function (x) { ur.appendChild(goLine(ctx, "", x.name, x.stage ? t("sg." + x.stage) : "", x.next, x.open, x.link ? function () { openUrl(x.link); } : null)); });
        box.appendChild(ur);
      }
      if (g.team.length && !g.roles.length) box.appendChild(el("div", "more", t("gl.team") + ": " + g.team.map(function (x) { return x.role; }).join(" · ")));
    }
    if (!g.roles.length) box.appendChild(el("div", "more of-dim", t("gl.more")));
    if (g.chan) {
      var acts = el("div", "det-acts");
      acts.appendChild(button("det-act", t("dt.thread"), function () { openUrl("https://claude.ai/code/project/" + g.chan); }));
      box.appendChild(acts);
    }
    return box;
  }
  function widget(id, it, ctx) {
    if (id === "finplan") return finplanWidget(ctx, it);
    if (id === "glwing") return glwingWidget(ctx, it);
    if (id === "morning") return morningWidget(ctx, it);
    if (id === "office") return officeWidget(ctx, it);
    if (id === "queue") return queueWidget(ctx, it);
    if (id === "three") return threeWidget(ctx, it);
    if (id === "waitsfor") return waitsforWidget(ctx, it);
    if (id === "itroom") return roomWidget(ctx, it, "it");
    if (id === "accroom") return roomWidget(ctx, it, "acc");
    if (id === "next24") return next24Widget(ctx, it);
    if (id === "postoffice") return postofficeWidget(ctx, it);
    if (id === "hall") return hallWidget(ctx, it);
    if (id === "line") return lineWidget(ctx, it);
    if (id === "rules") return rulesWidget(ctx, it);
    if (id === "review") return reviewWidget(ctx, it);
    return null;
  }
  function names() {
    var o = {};
    IDS.forEach(function (id) { o[id] = { w: t("w." + id), d: t("d." + id) }; });
    return o;
  }
  root.OrosTodayOffice = { VERSION: VERSION, core: core, IDS: IDS.slice(), load: load, widget: widget, names: names, t: t, targets: targets, goTo: goTo };
})(typeof window !== "undefined" ? window : globalThis);
