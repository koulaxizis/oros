// ============================================================
// orOS Automations — data model and rules (pure, no DOM)
// Loaded by the shell (late bundle, before automations/host.js), by
// automations/index.html before app.js, and by Node in the tests.
//
// Synced slice "automations" (oros-automations-data), owned by
// automations/host.js in the shell:
//   { ver: 1, rules: [rule], tombs: { id: ms } }
//   rule = { id, m, name, on, when, do: [action] }
//   when = { t: "day",   at: "HH:MM", wd: [0-6] }   (wd empty = every day)
//        | { t: "month", at, md: 1-31 | -1 }      (-1 = the last day)
//        | { t: "month", at, nth: 1-4 | -1, wdn: 0-6 }   (NTH-1: the first … fourth / last Thursday)
//        | { t: "year",  at, date: "MM-DD" }
//        | { t: "once",  at, date: "YYYY-MM-DD" }
//        | { t: "open" }                          (orOS opens, once a day)
//        | { t: "manual" }                        (only when the person taps Run, Β5)
//   action = { a: "notify" | "todo" | "event" | "note" | "mail" |
//              "budget" | "open" | "timer" | "ask" | "push" | "hook" |
//              "file" | "print" | "track" (Timesheet T4: { title, project? } | { stop: true }) |
//              "card" { title, board?, column?, note? } | "crm" { text, k, who? } |
//              "record" { text, table? } (BR-EV-2) |
//              "move" { dir, sub?, copy?, kinds?, words?, top?, lang? } |
//              "verify" | "archive" { dir, from?, days, depth?, sub?, lang? } (FILES-1), …fields }
//   move / verify / archive (FILES-1, Chris 2026-12-25): file rules that
//   orOS Bridge 0.19.0 carries out by itself, with no tap, on the
//   computer whose Bridge has the folder (see TIDY below).
//   file / print (item 25, BR-EV-BRIDGE): only in a rule that follows a
//   new file in a folder orOS Bridge watches (when.ev "bridge.*"); the
//   run keeps that file's key (host.js) and the tap opens the file in
//   the app named (Scan PDF, Files, Invoices) or prints it.
// AUTO-1: a rule is data from a fixed list of actions, never code.
// Every action except "notify" only opens the receiving app with a
// prefill through its existing bridge (BR-W8-6): nothing is written
// in another app until the person saves it there (AUTO-2).
// Sync rules (Part I R5/R17/R26): merge(a, b) === merge(b, a), LWW
// by m, a tie goes to the larger JSON; tombstones max-ts, a delete
// wins ties, a newer edit resurrects; canonical (sorted by id).
// ============================================================
(function (root) {
  "use strict";

  var VER = 1;
  var MAX_RULES = 200, MAX_ACTIONS = 8, MAX_ITEMS = 50;
  var NAME_MAX = 80, TEXT_MAX = 2000, LINE_MAX = 200;
  var CATCH_UP_MS = 36 * 3600000;               // a missed run older than this is skipped
  var ID_RE = /^[a-z0-9_-]{1,64}$/i;
  var APP_RE = /^[a-z][a-z0-9]{1,23}$/;
  var HM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
  var YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var MD_RE = /^(\d{2})-(\d{2})$/;
  var WHEN = ["day", "month", "year", "once", "open", "notice", "event", "manual"];
  // Wave A2 (BR-EV): what apps tell the shell's event bus. A new event =
  // one name here + an orosEvent() call in that app + its words.
  var EVENTS = ["todo.done", "habits.done", "water.goal", "fitness.done", "webhook.in", "bridge.pdf", "bridge.photo", "bridge.file"];
  var EVENT_APP = { "todo.done": "todo", "habits.done": "habits", "water.goal": "water", "fitness.done": "fitness",
                    "webhook.in": "automations",   // wave A5: automations/hookin.js
                    "bridge.pdf": "automations", "bridge.photo": "automations", "bridge.file": "automations" };
  // Item 25 (BR-EV-BRIDGE): orOS Bridge's watched folders on a computer
  // (automations/bridge.js). bridge.file = any new file; a PDF or a
  // photo also gives its own event.
  function bridgeEvent(ev) { return typeof ev === "string" && ev.indexOf("bridge.") === 0 && EVENTS.indexOf(ev) >= 0; }
  // Where "open the file" can send it, and the deep link each app takes.
  var FILE_TO = ["scanpdf", "files", "invoices"];
  // Timesheet T4: a timer starts or stops (timesheet.js startTimer /
  // stopEntry; key timesheet:<entry>:s|e, text "project · description").
  EVENTS.push("timesheet.start", "timesheet.stop");
  EVENT_APP["timesheet.start"] = EVENT_APP["timesheet.stop"] = "timesheet";
  // Base B5 (BASE-1): a record is added / a field of a record changes
  // in the Base app on this device (base/core.js events; key
  // base:<rec>:a | base:<rec>:<field>:<stamp>, text "Base › Table ·
  // Title" and, for a change, " · Field: value").
  EVENTS.push("base.add", "base.change");
  EVENT_APP["base.add"] = EVENT_APP["base.change"] = "base";
  // Smart top bar SB2: what the shell watches itself (automations/host.js
  // soonTick): an event of today's summary starts in N minutes (when.min,
  // 1-120, default 10), today's till sales reach / this month's spending
  // passes an amount (when.amount, cents). The signal carries the number
  // (sig.n: minutes left, or the cents now).
  EVENTS.push("event.soon", "goal.sales", "goal.spent");
  EVENT_APP["event.soon"] = "today"; EVENT_APP["goal.sales"] = "stock"; EVENT_APP["goal.spent"] = "budget";
  var GOALS = { "goal.sales": true, "goal.spent": true };
  // BR-EV-2 (gap review proposal 6, 2026-11-17): more apps tell what
  // happened. forms.answer (forms/app.js, a new answer picked up here;
  // key forms:<form>:<answer>), invoices.paid (invoices.js, a payment
  // settles a document; invoices:<doc>:paid:<payment>), invoices.overdue
  // (host.js watch, a document 1-7 days past its due date;
  // invoices:<doc>:over:<due>), kanban.done (kanban.js runArrival, a card
  // arrives in a done column; kanban:<card>:<col>:<stamp>), stock.low
  // (shell.js stockCheckTick, a product enters the low list;
  // stock:<item>:<last movement>), scanpdf.signed (scanpdf.js finish, a
  // signature request comes back signed; scanpdf:<request>),
  // transfer.received (transfer/app.js record, files arrive;
  // transfer:<history item>).
  EVENTS.push("forms.answer", "invoices.paid", "invoices.overdue", "kanban.done", "stock.low", "scanpdf.signed", "transfer.received");
  EVENT_APP["forms.answer"] = "forms"; EVENT_APP["invoices.paid"] = EVENT_APP["invoices.overdue"] = "invoices";
  EVENT_APP["kanban.done"] = "kanban"; EVENT_APP["stock.low"] = "stock"; EVENT_APP["scanpdf.signed"] = "scanpdf";
  EVENT_APP["transfer.received"] = "transfer";
  // Focus modes F4 (FOCUS-1, D5): a mode starts / ends on this device
  // while orOS is open (focus/core.js; key focus:<mode>:<run>:start|end,
  // text = the mode's name, so "with the word" picks one mode).
  EVENTS.push("focus.start", "focus.end");
  EVENT_APP["focus.start"] = EVENT_APP["focus.end"] = "settings";
  // Approved 2026-12-24 (Chris, automations survey of all projects):
  // Γ1 kanban.enter = a card the person moved on THIS device arrives in
  // any column (kanban.js runArrival; key kanban:<card>:<col>:<stamp>:in,
  // text "Board › Column · card": the word picks the column).
  // Β3 event.ahead = a Calendar event is when.days (1-60, default 7) days
  // away or less (host.js watchAhead, Calendar's agenda once an hour;
  // key ahead:<row>:<day>, text "title · day", sig.n = days left), so it
  // runs once per event, also for one added later inside the window.
  // Γ5/Β13 sync.error = files have not synced for a while on this device
  // (vault status lastError and no success for 15 min; key
  // syncerr:<day>, once a day) and sync.conflict = a conflict copy was
  // made (vault FILES-V record; key conflict:<path>:<hash>, text = the
  // file's name). Both only read what sync already records.
  EVENTS.push("kanban.enter", "event.ahead", "sync.error", "sync.conflict");
  EVENT_APP["kanban.enter"] = "kanban"; EVENT_APP["event.ahead"] = "calendar";
  EVENT_APP["sync.error"] = EVENT_APP["sync.conflict"] = "settings";
  // READER-R6: a new article arrives in Reader on this device (feeds.js
  // storeItems; key feeds:<item>, text "feed · title"; not for a feed's
  // first fetch, at most 20 per fetch; the word picks the articles).
  EVENTS.push("feeds.new");
  EVENT_APP["feeds.new"] = "feeds";
  // NOTIF-TASK K4 (Chris 2026-12-27): claude.run = one of Claude's
  // routines reports findings or a failure in its run file (CR-1,
  // automations/claude.js; host.js watchClaude every 10 minutes, only
  // while a rule wants it; key claude:<project>/<slug>:<last.at>, text
  // "name · project · line", the run's claude.ai url rides on the notice
  // so «Open the thread» opens it). Runs older than 36 h never count.
  EVENTS.push("claude.run");
  EVENT_APP["claude.run"] = "automations";
  var AHEAD_MIN = 1, AHEAD_MAX = 60, AHEAD_DEF = 7;
  // Β7 (automations survey, Frigoplus; Chris 2026-12-25 "next wave"):
  // todo.open = a To-Do task is still open when.days (1-365, default 7)
  // days after it was made (host.js watchTodoOpen reads oros-todo-data,
  // as the shell's due reminders do; key todoopen:<task>, text
  // "List · task", sig.n = days open). A task's age comes from its id
  // (To-Do's uid starts with the time it was made); a task whose id does
  // not say it (imported, CalDAV) never counts, and neither do repeating
  // tasks, which start again each time.
  EVENTS.push("todo.open");
  EVENT_APP["todo.open"] = "todo";
  var OPEN_MIN = 1, OPEN_MAX = 365, OPEN_DEF = 7, OPEN_SIG_MAX = 100;
  // B4 (automations survey, Glarolykoi + BabyLand; Mail thread OK
  // 2026-12-25). Mail is personal: both events stay in this device's own
  // Automations (never the relay or Gate, unless a step the owner made
  // sends them on), and their text is only "sender · subject" (codes
  // masked as Gate's mail_list does, ≤ 200).
  // mail.in = a new unread Inbox message that mail/notify.js announces
  // (key mailin:<acct>:<uidvalidity>:<uid>; when.att = only with an
  // attachment, sig.att). mail.noreply = a message sent from this
  // device has had no reply for when.days (1-60, default 3) days (host.js
  // watchNoReply over the device-local "oros-mail-awaiting", which
  // mail.js fills when it sends and notify.js marks when an Inbox
  // message answers it by In-Reply-To or References; nothing is ever
  // marked read; key noreply:<Message-ID>, sig.n = days; once per message).
  EVENTS.push("mail.in", "mail.noreply");
  EVENT_APP["mail.in"] = EVENT_APP["mail.noreply"] = "mail";
  var WAIT_MIN = 1, WAIT_MAX = 60, WAIT_DEF = 3, AWAIT_MAX = 200, AWAIT_DAYS = 60;
  var AWAIT_KEY = "oros-mail-awaiting";
  var OVERDUE_DAYS = 7;                          // invoices.overdue: only documents this many days late at most
  var SOON_MIN = 10, SOON_MAX = 120;
  var WORD_MAX = 60;
  var DIR_MAX = 1024;   // DIR-1, the bridge's own limit for a folder path
  var SIG_KEY_MAX = 200;
  var ACTIONS = ["notify", "todo", "event", "note", "mail", "budget", "open", "timer", "ask", "push", "hook", "file", "print", "track", "pause", "sound", "card", "crm", "record", "focus", "routine", "cards", "move", "verify", "archive", "task", "mix"];
  // SB2: steps this device does by itself, with no tap and no data
  // written anywhere: pause what plays in orOS (music, podcasts, radio,
  // Sound Mixer) and a short chime. Every device the rule runs on does
  // them once per run.
  // Focus F4 (D5): focus = turn a focus mode on (mode = its id, min =
  // minutes, 0 = until turned off) or off (mode "off"); the mode then
  // holds on every device (focus D1).
  // CARD-SETS (smart cards 31, Chris 2026-12-13): cards = show these
  // smart bar cards (kinds, in this order) on this device, e.g. one set
  // in the morning and another in the evening.
  var LOCAL = { pause: true, sound: true, focus: true, cards: true, mix: true };   // mix: MIX-M4
  var CARDS_MAX = 20;
  function cardKinds(v) {
    var out = [];
    (Array.isArray(v) ? v : []).forEach(function (k) {
      if (typeof k === "string" && /^[a-z]{2,12}$/.test(k) && out.indexOf(k) < 0 && out.length < CARDS_MAX) out.push(k);
    });
    return out;
  }
  // AS-RT wave 4 (Chris 2026-11-28): routine = start one of the
  // Assistant's routines. It runs by itself, with no tap, on the ONE
  // device that sent the run's notice (host.js), read-only as every
  // routine run; its report lands in the routine's own conversation.
  var SELF = { routine: true };
  var RT_ID = /^r[a-z0-9]{6,24}$/;
  var FOCUS_MAX_MIN = 1440;
  var MIX_MAX_MIN = 719;                              // the Sound Mixer's own end limit (< 12 h)
  var FILE_ACTS = { file: true, print: true, move: true, verify: true };
  // FILES-1 (Chris 2026-12-25, cards «Automations, τους τρέχει το Bridge»
  // and «Ναι, με τα όρια»): file rules made here and carried out by orOS
  // Bridge 0.19.0 (its DESIGN decision 26), WITHOUT a tap: an AUTO-2
  // exception with limits. move = move (copy: copy) the new file into a
  // watched folder or a folder below one; verify = check a new
  // "<file>.sha256" against the file beside it (reads only); archive = in
  // a timed rule, move the files of a watched folder that have not
  // changed for N days into an archive folder. The Bridge never deletes
  // or replaces a file (a taken name becomes "name (2).ext"), takes at
  // most 30 moves a minute, and logs every move with an undo (Computer
  // folders › Moves). They run on the computer whose Bridge has the
  // folder, on every computer that has it (each its own files), and a
  // rule made only of them and LOCAL steps posts no notice.
  //   dir: a watched folder's path, "" (move: the folder the file is in),
  //        or folder names "Downloads|Λήψεις" (the watched folder with
  //        that name on this computer, so a rule works on every computer).
  //   sub: the folder below it, with {kind} {yyyy} {mm} {dd} {from} and
  //        the named folders {invoices} {archive} {renders} (in `lang`).
  //   kinds / words: only files of these kinds / with one of these words
  //   in the name; top: only files directly in the watched folder.
  var TIDY = { move: true, verify: true, archive: true };
  var KINDS = ["doc", "img", "audio", "video", "zip", "app", "other"];
  var KIND_EXT = {};
  (function () {
    var t = { doc: "pdf doc docx odt rtf txt md xls xlsx ods csv ppt pptx odp epub pages numbers key",
              img: "jpg jpeg png gif webp heic heif bmp tif tiff svg avif psd raw cr2 cr3 nef arw dng",
              audio: "mp3 wav flac m4a ogg opus aac aif aiff wma mid midi",
              video: "mp4 mov mkv avi webm m4v wmv mts",
              zip: "zip rar 7z tar gz tgz bz2 xz zst iso dmg",
              app: "exe msi msix msixbundle apk appx appimage deb rpm flatpakref" };
    Object.keys(t).forEach(function (k) { t[k].split(" ").forEach(function (e) { KIND_EXT[e] = k; }); });
  })();
  function kindOf(name) {
    var m = /\.([a-z0-9]{1,12})$/i.exec(String(name || ""));
    return (m && KIND_EXT[m[1].toLowerCase()]) || "other";
  }
  var WORDS_MAX = 12, SUB_MAX = 400, SUB_PARTS = 4;
  var ARCHIVE_DEF = 90, ARCHIVE_MIN = 7, ARCHIVE_MAX = 3650, ARCHIVE_RUN = 40;
  var SUB_BAD = /[\u0000-\u001f\u007f:*?"<>|]/;
  var PH_RE = /\{(kind|yyyy|mm|dd|from|invoices|archive|renders)\}/g;
  // A folder below a watched folder, as the Bridge takes it: "a/b", at
  // most 4 names, none hidden, "." or ".."; placeholders allowed when
  // `ph`. → the clean text ("" = the folder itself) or null (bad).
  function cleanSub(v, ph) {
    if (v === undefined || v === null) return "";
    if (typeof v !== "string" || v.length > SUB_MAX) return null;
    var parts = v.replace(/\\/g, "/").split("/").map(function (p) { return p.trim(); }).filter(function (p) { return p; });
    if (parts.length > SUB_PARTS) return null;
    for (var i = 0; i < parts.length; i++) {
      var p = ph ? parts[i].replace(PH_RE, "x") : parts[i];
      if (SUB_BAD.test(p) || p === "." || p === ".." || p.charAt(0) === "." || p.length > 120 || /[ .]$/.test(p)) return null;
    }
    return parts.join("/");
  }
  function cleanWords(v) {
    var out = [];
    (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,\n]/) : []).forEach(function (x) {
      var s1 = line(x, WORD_MAX);
      if (s1 && out.indexOf(s1) < 0 && out.length < WORDS_MAX) out.push(s1);
    });
    return out;
  }
  // "Downloads|Λήψεις" (names, no slash) or a path → { names } | { path }
  function dirSpec(v) {
    var s1 = String(v || "").trim();
    if (!s1) return {};
    if (/[\/\\]/.test(s1)) return { path: s1 };
    return { names: s1.split("|").map(function (x) { return fold(x.trim()); }).filter(function (x) { return x; }) };
  }
  function lastName(p) { var a = dirKey(p).split("/"); return fold(a[a.length - 1] || ""); }
  // The watched folder a step names, on this computer (watched = the
  // Bridge's list of paths, top = the folder the file came from) → "" = none.
  function pickDir(spec, watched, top) {
    var d = dirSpec(spec), list = Array.isArray(watched) ? watched : [];
    if (d.path) {
      for (var i = 0; i < list.length; i++) if (dirKey(list[i]) === dirKey(d.path)) return list[i];
      return "";
    }
    if (d.names) {
      for (var j = 0; j < list.length; j++) if (d.names.indexOf(lastName(list[j])) >= 0) return list[j];
      return "";
    }
    return typeof top === "string" ? top : "";
  }
  // Does a file fit a move step's filters? file = { name, sub }
  function fits(step, file) {
    if (!step || !file) return false;
    if (step.top && file.sub) return false;
    if (step.kinds && step.kinds.indexOf(kindOf(file.name)) < 0) return false;
    if (step.words) {
      var n = fold(file.name);
      if (!step.words.some(function (x) { return n.indexOf(fold(x)) >= 0; })) return false;
    }
    return true;
  }
  // The folder below, placeholders filled (dates from the file's time,
  // else `now`; {from} = the folder below the watched one it was in).
  function destSub(step, file, now) {
    var lang = step && step.lang === "el" ? "el" : "en";
    var t = file && typeof file.mtime === "number" && file.mtime > 0 ? file.mtime : now;
    var d = new Date(t);
    var out = String(step && step.sub || "").replace(PH_RE, function (all, k) {
      if (k === "kind") return w(lang, "kind." + kindOf(file && file.name));
      if (k === "yyyy") return String(d.getFullYear());
      if (k === "mm") return pad(d.getMonth() + 1);
      if (k === "dd") return pad(d.getDate());
      if (k === "from") return file && file.sub ? file.sub : "";
      return w(lang, "dir." + k);
    });
    var c = cleanSub(out, false);
    return c === null ? null : c;
  }
  // The order a file's steps run in: checks first, then copies, then the
  // moves with filters (more particular), then the plain ones; once a
  // file has moved, the later moves of it are skipped (host.js).
  function tidyRank(step) {
    if (step.a === "verify") return 0;
    if (step.copy) return 1;
    return step.kinds || step.words || step.top ? 2 : 3;
  }
  // For the list: "Downloads|Λήψεις" → the name in the person's language
  // (a Greek name for el), a path as it is; {kind} → ‹kind›, {yyyy} → YYYY.
  function dirShown(spec, lang) {
    var d = String(spec || "");
    if (!d || /[\/\\]/.test(d)) return d;
    var names = d.split("|"), gr = names.filter(function (x) { return /[\u0370-\u03ff]/.test(x); });
    return lang === "el" && gr.length ? gr[0] : names[0];
  }
  function subShown(v, lang) {
    return String(v || "").replace(PH_RE, function (all, k) {
      return k === "invoices" || k === "archive" || k === "renders" ? w(lang, "dir." + k) : w(lang, "ph." + k);
    });
  }
  function quiet(rule) {
    return !!rule && (rule["do"] || []).every(function (a) { return TIDY[a.a] || LOCAL[a.a]; });
  }
  // Wave A5: steps that leave the device by themselves (AUTO-2 "each
  // address is confirmed once"): push = ntfy or Gotify, hook = a JSON
  // POST to the person's own webhook (n8n, Home Assistant, Make…).
  // `ok` holds the address the person allowed; a changed address
  // is not allowed until they tick it again. Only https.
  var OUT = { push: true, hook: true };
  var URL_MAX = 500;
  // Apps an action needs (the shell offers the action only when it is installed).
  var NEEDS = { mix: "mixer", todo: "todo", event: "calendar", note: "notes", mail: "mail", budget: "budget",
                timer: "time", ask: "assistant", track: "timesheet",
                card: "kanban", crm: "crm", record: "base", routine: "assistant", task: "todo" };       // BR-EV-2 tap steps
  // BR-EV-2: what a CRM history entry can be (crm/core.js ACT_KINDS).
  var CRM_KINDS = ["call", "mail", "meet", "msg", "note"];
  // AUTO-4: never offered, never run.
  var BLOCKED_APPS = { passwords: true };
  // NOTIF-TASK K2 (Chris 2026-12-27: «someone may prefer a Kanban board,
  // or a new note instead of To-Do»): the step "task" { text } goes where
  // the person says tasks go, kept in the slice as dest:
  //   { to: "todo" | "card" | "note", list? (To-Do list, ≤ 60),
  //     board?, column? (Kanban, ≤ 80), m }   (LWW by m, like a rule)
  // No dest = To-Do. The step is turned into a todo / card / note step
  // when it runs (taskStep), so it opens that app prefilled (AUTO-2).
  var DEST_TO = { todo: "todo", card: "kanban", note: "notes" };
  function cleanDest(x) {
    if (!x || typeof x !== "object" || !DEST_TO[x.to]) return null;
    var d = { to: x.to, m: ms(x.m) };
    if (x.to === "todo") { var li = line(x.list, 60); if (li) d.list = li; }
    if (x.to === "card") {
      var bo = line(x.board, 80), co = line(x.column, 80);
      if (bo) d.board = bo;
      if (co) d.column = co;
    }
    return d;
  }
  function destOf(d) { return d && d.dest && DEST_TO[d.dest.to] ? d.dest : { to: "todo", m: 0 }; }
  function taskStep(a, dest) {
    var to = dest && DEST_TO[dest.to] ? dest.to : "todo", text = a && a.text ? a.text : "";
    if (to === "card") {
      var c = { a: "card", title: text };
      if (dest.board) c.board = dest.board;
      if (dest.column) c.column = dest.column;
      return c;
    }
    if (to === "note") return { a: "note", title: text.slice(0, 120), text: text };
    var t1 = { a: "todo", items: [text] };
    if (dest && dest.list) t1.newList = dest.list;
    return t1;
  }
  function setDest(d, dest, now) {
    var out = normalize(d), c = cleanDest(Object.assign({}, dest || {}, { m: now }));
    if (c) out.dest = c; else delete out.dest;
    return out;
  }

  function empty() { return { ver: VER, rules: [], tombs: {} }; }
  function str(v, max) { return typeof v === "string" ? v.slice(0, max) : ""; }
  function line(v, max) { return str(v, max || LINE_MAX).replace(/[\r\n\t]+/g, " ").trim(); }
  function ms(v) { return typeof v === "number" && isFinite(v) && v > 0 ? Math.floor(v) : 0; }
  function int(v, lo, hi) {
    var n = typeof v === "number" ? v : typeof v === "string" && /^-?\d+$/.test(v) ? +v : NaN;
    return isFinite(n) && Math.floor(n) === n && n >= lo && n <= hi ? n : null;
  }
  function validYmd(s) {
    var m = typeof s === "string" ? YMD_RE.exec(s) : null;
    if (!m) return false;
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  }
  function validMd(s) {
    var m = typeof s === "string" ? MD_RE.exec(s) : null;
    return !!m && validYmd("2024-" + s);            // 2024 is a leap year: 02-29 allowed
  }

  // ---------- Normalising (a bad field is dropped, never invented) ----------
  function cleanWhen(w) {
    if (!w || typeof w !== "object" || WHEN.indexOf(w.t) < 0) return null;
    if (w.t === "open") return { t: "open" };
    if (w.t === "manual") return { t: "manual" };
    if (w.t === "notice") {
      // A notice from one app ("" = any app), maybe with a word in it.
      // Passwords never (AUTO-4); the rules' own notices never (no loops).
      var app = typeof w.app === "string" ? w.app : "";
      if (app && (!APP_RE.test(app) || BLOCKED_APPS[app] || app === "automations")) return null;
      var nw = { t: "notice", app: app };
      var word = line(w.word, WORD_MAX);
      if (word) nw.word = word;
      return nw;
    }
    if (w.t === "event") {
      if (EVENTS.indexOf(w.ev) < 0) return null;
      var ew = { t: "event", ev: w.ev };
      if (w.ev === "event.soon") ew.min = int(w.min, 1, SOON_MAX) || SOON_MIN;
      if (w.ev === "event.ahead") ew.days = int(w.days, AHEAD_MIN, AHEAD_MAX) || AHEAD_DEF;
      if (w.ev === "todo.open") ew.days = int(w.days, OPEN_MIN, OPEN_MAX) || OPEN_DEF;
      if (w.ev === "mail.noreply") ew.days = int(w.days, WAIT_MIN, WAIT_MAX) || WAIT_DEF;
      if (w.ev === "mail.in" && w.att === true) ew.att = true;
      if (GOALS[w.ev]) {
        var amt = int(w.amount, 1, 100000000000);
        if (amt === null) return null;
        ew.amount = amt;
      }
      var eword = line(w.word, WORD_MAX);
      if (eword) ew.word = eword;
      // DIR-1: a bridge rule may name the watched folder the file is in.
      if (bridgeEvent(w.ev)) {
        var edir = line(w.dir, DIR_MAX);
        if (edir) ew.dir = edir;
      }
      return ew;
    }
    var at = HM_RE.test(w.at) ? w.at : "09:00";
    if (w.t === "day") {
      var wd = [];
      (Array.isArray(w.wd) ? w.wd : []).forEach(function (x) {
        var n = int(x, 0, 6);
        if (n !== null && wd.indexOf(n) < 0) wd.push(n);
      });
      wd.sort();
      return { t: "day", at: at, wd: wd.length === 7 ? [] : wd };
    }
    if (w.t === "month") {
      if (w.nth !== undefined && w.nth !== null && w.nth !== "") {
        var nth = int(w.nth, -1, 4), wdn = int(w.wdn, 0, 6);
        return nth === null || nth === 0 || wdn === null ? null : { t: "month", at: at, nth: nth, wdn: wdn };
      }
      var md = int(w.md, -1, 31);
      return md === null || md === 0 ? null : { t: "month", at: at, md: md };
    }
    if (w.t === "year") return validMd(w.date) ? { t: "year", at: at, date: w.date } : null;
    return validYmd(w.date) ? { t: "once", at: at, date: w.date } : null;
  }

  function cleanAction(x) {
    if (!x || typeof x !== "object" || ACTIONS.indexOf(x.a) < 0) return null;
    var a = x.a;
    if (a === "notify") {
      var nt = line(x.text, 300);
      return nt ? { a: a, text: nt } : null;
    }
    if (a === "todo") {
      var items = [];
      (Array.isArray(x.items) ? x.items : []).forEach(function (s) {
        var v = line(s);
        if (v && items.length < MAX_ITEMS) items.push(v);
      });
      if (!items.length) return null;
      var o = { a: a, items: items };
      var nl = line(x.newList, 60);
      if (nl) o.newList = nl;
      return o;
    }
    if (a === "event") {
      var title = line(x.title);
      if (!title) return null;
      var ev = { a: a, title: title, off: int(x.off, 0, 365) || 0 };
      if (HM_RE.test(x.start)) ev.start = x.start;
      return ev;
    }
    if (a === "note") {
      var nTitle = line(x.title, 120);
      if (!nTitle) return null;
      return { a: a, title: nTitle, text: str(x.text, TEXT_MAX) };
    }
    if (a === "mail") {
      var subj = line(x.subject, 200), body = str(x.body, TEXT_MAX);
      if (!subj && !body.trim()) return null;
      var m = { a: a, subject: subj, body: body };
      var to = line(x.to, 320);
      if (to && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to)) m.to = to;
      return m;
    }
    if (a === "budget") {
      var cents = int(x.amount, 1, 100000000000);
      if (cents === null) return null;
      return { a: a, k: x.k === "i" ? "i" : "o", amount: cents, note: line(x.note, 200) };
    }
    if (a === "open") {
      var app = typeof x.app === "string" ? x.app : "";
      return APP_RE.test(app) && !BLOCKED_APPS[app] && app !== "automations" ? { a: a, app: app } : null;
    }
    if (a === "timer") {
      var min = int(x.min, 1, 6000);
      return min === null ? null : { a: a, min: min, label: line(x.label, 40) };
    }
    // Timesheet T4: start a Timesheet timer (title ≤ 200, project = a
    // name hint, as Calendar's "Track time") or stop the running one.
    if (a === "track") {
      if (x.stop === true) return { a: a, stop: true };
      var tt = line(x.title, 200);
      if (!tt) return null;
      var tr = { a: a, title: tt };
      var pj = line(x.project, 80);
      if (pj) tr.project = pj;
      return tr;
    }
    // NOTIF-TASK K2: a task, wherever tasks go (dest)
    if (a === "task") {
      var tk = line(x.text);
      return tk ? { a: a, text: tk } : null;
    }
    // BR-EV-2 tap steps (AUTO-2: the app opens prefilled, the person saves)
    if (a === "card") {
      var ct = line(x.title, 200);
      if (!ct) return null;
      var cd = { a: a, title: ct };
      var cb = line(x.board, 80), cc = line(x.column, 80), cn = str(x.note, TEXT_MAX).trim();
      if (cb) cd.board = cb;
      if (cc) cd.column = cc;
      if (cn) cd.note = cn;
      return cd;
    }
    if (a === "crm") {
      var lt = str(x.text, TEXT_MAX).trim();
      if (!lt) return null;
      var lg = { a: a, text: lt, k: CRM_KINDS.indexOf(x.k) >= 0 ? x.k : "note" };
      var who = line(x.who, 120);
      if (who) lg.who = who;
      return lg;
    }
    if (a === "record") {
      var rt = line(x.text, 200);
      if (!rt) return null;
      var rc = { a: a, text: rt };
      var tb = line(x.table, 120);
      if (tb) rc.table = tb;
      return rc;
    }
    if (a === "file") return FILE_TO.indexOf(x.to) >= 0 ? { a: a, to: x.to } : null;
    if (a === "verify") return { a: a };
    if (a === "move") {
      var mdir = line(x.dir, DIR_MAX), msub = cleanSub(x.sub, true);
      if (msub === null || (!mdir && !msub)) return null;        // into the folder it is in: nothing to do
      var mv = { a: a, dir: mdir };
      if (msub) mv.sub = msub;
      if (x.copy === true) mv.copy = true;
      var mk = (Array.isArray(x.kinds) ? x.kinds : []).filter(function (k, i, arr) { return KINDS.indexOf(k) >= 0 && arr.indexOf(k) === i; });
      if (mk.length && mk.length < KINDS.length) mv.kinds = mk;
      var mw = cleanWords(x.words);
      if (mw.length) mv.words = mw;
      if (x.top === true) mv.top = true;
      if (x.lang === "el") mv.lang = "el";
      return mv;
    }
    if (a === "archive") {
      var adir = line(x.dir, DIR_MAX), afrom = cleanSub(x.from, false), asub = cleanSub(x.sub === undefined ? "{archive}/{yyyy}" : x.sub, true);
      if (!adir || afrom === null || !asub) return null;
      var ar = { a: a, dir: adir, days: int(x.days, ARCHIVE_MIN, ARCHIVE_MAX) || ARCHIVE_DEF, sub: asub };
      if (afrom) ar.from = afrom;
      if (x.depth === 1) ar.depth = 1;
      if (x.lang === "el") ar.lang = "el";
      return ar;
    }
    if (a === "print") return { a: a };
    if (a === "focus") {
      var fm = typeof x.mode === "string" && /^(off|dnd|sleep|work|personal|m_[a-z0-9]{1,24})$/.test(x.mode) ? x.mode : "dnd";
      var fo = { a: a, mode: fm };
      var mn = int(x.min, 0, FOCUS_MAX_MIN);
      if (fm !== "off" && mn) fo.min = mn;
      return fo;
    }
    if (a === "cards") { var ck = cardKinds(x.kinds); return ck.length ? { a: a, kinds: ck } : null; }
    if (a === "mix") {                                // MIX-M4: play a Sound Mixer mix on this device
      var mx = { a: a, mix: typeof x.mix === "string" && /^(desk|off|s:[a-z0-9]{6,40})$/.test(x.mix) ? x.mix : "desk" };
      var mm = int(x.min, 0, MIX_MAX_MIN);
      if (mx.mix !== "off" && mm) mx.min = mm;
      var mnm = line(x.name, 40);
      if (mnm && mx.mix.indexOf("s:") === 0) mx.name = mnm;
      return mx;
    }
    if (LOCAL[a]) return { a: a };
    if (a === "routine") {
      if (typeof x.r !== "string" || !RT_ID.test(x.r)) return null;
      var ro = { a: a, r: x.r };
      var rn = line(x.name, 80);
      if (rn) ro.name = rn;
      return ro;
    }
    if (OUT[a]) {
      var url = cleanUrl(x.url);
      if (!url) return null;
      var o2 = { a: a, url: url, text: line(x.text, 300) };
      if (a === "push") o2.svc = x.svc === "gotify" ? "gotify" : "ntfy";
      if (x.ok === url) o2.ok = url;
      return o2;
    }
    var q = str(x.text, TEXT_MAX).trim();           // ask
    return q ? { a: a, text: q } : null;
  }

  // https only, no user:password@, no fragment; ntfy wants a topic.
  function cleanUrl(v) {
    if (typeof v !== "string") return "";
    var s = v.trim();
    if (!s || s.length > URL_MAX || !/^https:\/\/[^\s\/?#@]+(\/[^\s#]*)?$/i.test(s)) return "";
    return s;
  }
  function hostOf(url) { var m = /^https:\/\/([^\/?#]+)/i.exec(url || ""); return m ? m[1].toLowerCase() : ""; }
  // The request a push / hook step makes (pure, so the editor shows
  // exactly what leaves and the tests check it) → { url, method,
  // headers, body } or null when the step is not allowed yet.
  function outbound(action, rule, at, lang, said) {
    var a = cleanAction(action);
    if (!a || !OUT[a.a] || a.ok !== a.url) return null;
    var title = line(rule && rule.name, NAME_MAX) || "orOS";
    var text = fill(a.text || "", at, lang, said).slice(0, 1000);
    if (a.a === "hook") {
      return { url: a.url, method: "POST", headers: { "Content-Type": "application/json" },
               body: JSON.stringify({ source: "orOS", rule: title, at: new Date(at).toISOString(), text: text }) };
    }
    if (a.svc === "gotify") {
      return { url: a.url, method: "POST", headers: { "Content-Type": "application/json" },
               body: JSON.stringify({ title: title, message: text || title, priority: 5 }) };
    }
    // ntfy: the message is the body, the title in the query (UTF-8 safe)
    return { url: a.url + (a.url.indexOf("?") < 0 ? "?" : "&") + "title=" + encodeURIComponent(title), method: "POST",
             headers: { "Content-Type": "text/plain" }, body: text || title };
  }
  function outSteps(rule) {
    return (rule && rule["do"] || []).filter(function (a) { return OUT[a.a]; });
  }

  function cleanRule(raw) {
    if (!raw || typeof raw !== "object" || typeof raw.id !== "string" || !ID_RE.test(raw.id)) return null;
    var when = cleanWhen(raw.when);
    if (!when) return null;
    var acts = [], withFile = when.t === "event" && bridgeEvent(when.ev);
    (Array.isArray(raw["do"]) ? raw["do"] : []).forEach(function (x) {
      var c = cleanAction(x);
      if (c && FILE_ACTS[c.a] && !withFile) return;   // a file step needs a file: only after a bridge.* event
      if (c && c.a === "archive" && (when.t === "event" || when.t === "notice")) return;   // FILES-1: archive runs on a clock
      if (c && acts.length < MAX_ACTIONS) acts.push(c);
    });
    if (!acts.length) return null;
    var r = { id: raw.id, m: ms(raw.m), name: line(raw.name, NAME_MAX), on: raw.on !== false, when: when };
    if (raw.src === "gate") r.src = "gate";        // RULE-KEEP: proposed through orOS Gate (Claude), until the person edits it
    if (when.t === "notice" || when.t === "event") {
      var cond = cleanIf(raw["if"]);
      if (cond) r["if"] = cond;
    }
    r["do"] = acts;
    return r;
  }
  // "Only on these days, between these hours" for rules that follow
  // something that happens (wave A2). from > to spans midnight.
  function cleanIf(c) {
    if (!c || typeof c !== "object") return null;
    var out = {}, wd = [];
    (Array.isArray(c.wd) ? c.wd : []).forEach(function (x) {
      var n = int(x, 0, 6);
      if (n !== null && wd.indexOf(n) < 0) wd.push(n);
    });
    wd.sort();
    if (wd.length && wd.length < 7) out.wd = wd;
    if (HM_RE.test(c.from) && HM_RE.test(c.to) && c.from !== c.to) { out.from = c.from; out.to = c.to; }
    return out.wd || out.from ? out : null;
  }
  function inWindow(cond, now) {
    if (!cond) return true;
    var d = new Date(now);
    if (cond.wd && cond.wd.indexOf(d.getDay()) < 0) return false;
    if (cond.from) {
      var m = d.getHours() * 60 + d.getMinutes(), a = hm(cond.from), b = hm(cond.to);
      var lo = a[0] * 60 + a[1], hi = b[0] * 60 + b[1];
      if (lo < hi ? m < lo || m >= hi : m < lo && m >= hi) return false;
    }
    return true;
  }
  // Folding for the word match: lower case, no accents, final σ.
  // DIR-1: the folder a bridge file came from is the rule's folder or
  // one below it (slashes either way, case ignored, no trailing slash).
  function dirKey(s) { return String(s || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase(); }
  function inDir(got, want) {
    if (typeof got !== "string" || !got) return false;
    var ds = dirSpec(want);
    if (ds.names) {   // FILES-1: folder names ("Downloads|Λήψεις"): a folder on the way has one of them
      return dirKey(got).split("/").some(function (p) { return ds.names.indexOf(fold(p)) >= 0; });
    }
    var g = dirKey(got), d = dirKey(want);
    return !!d && (g === d || g.indexOf(d + "/") === 0);
  }
  function fold(s) {
    s = String(s || "").toLowerCase();
    if (s.normalize) s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return s.replace(/\u03c2/g, "\u03c3");
  }
  // FNV-1a, 32 bits, base 36: a short stable name for a signal's key.
  function hash(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(36);
  }
  // Does this rule follow this signal? sig = { kind: "notice" | "event",
  // name: the notice's app (ns) or the event's name, key: its stable key,
  // text }. → the run's key "<ruleId>@s<hash>" or null. The key comes
  // from the signal's own key, so every device that sees the same
  // signal names the same run (AUTO-3).
  function matches(rule, sig, now) {
    if (!rule || !rule.on || !sig || typeof sig.key !== "string" || !sig.key) return null;
    var w0 = rule.when;
    if (w0.t !== sig.kind) return null;
    if (w0.t === "notice") {
      if (sig.name === "automations" || BLOCKED_APPS[sig.name]) return null;
      if (w0.app && w0.app !== sig.name) return null;
    } else if (w0.ev !== sig.name) return null;
    else if (w0.ev === "event.soon" && !(typeof sig.n === "number" && sig.n >= 0 && sig.n <= (w0.min || SOON_MIN))) return null;
    else if (w0.ev === "event.ahead" && !(typeof sig.n === "number" && sig.n >= 0 && sig.n <= (w0.days || AHEAD_DEF))) return null;
    else if (w0.ev === "todo.open" && !(typeof sig.n === "number" && sig.n >= (w0.days || OPEN_DEF))) return null;
    else if (w0.ev === "mail.noreply" && !(typeof sig.n === "number" && sig.n >= (w0.days || WAIT_DEF))) return null;
    else if (w0.ev === "mail.in" && w0.att && sig.att !== true) return null;
    else if (GOALS[w0.ev] && !(typeof sig.n === "number" && sig.n >= w0.amount)) return null;
    if (w0.word && fold(sig.text).indexOf(fold(w0.word)) < 0) return null;
    if (w0.dir && !inDir(sig.dir, w0.dir)) return null;
    if (!inWindow(rule["if"], now)) return null;
    return rule.id + "@s" + hash(sig.kind + "|" + sig.name + "|" + sig.key.slice(0, SIG_KEY_MAX));
  }

  function newer(a, b) {
    if (a.m !== b.m) return a.m > b.m;
    return JSON.stringify(a) > JSON.stringify(b);
  }
  function byId(a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; }

  function mergeLists(list) {
    var rules = {}, tombs = {}, dest = null;
    list.forEach(function (d) {
      if (!d || typeof d !== "object") return;
      var dd = cleanDest(d.dest);                        // K2: LWW by m, a tie to the larger JSON
      if (dd && (!dest || dd.m > dest.m || (dd.m === dest.m && JSON.stringify(dd) > JSON.stringify(dest)))) dest = dd;
      (Array.isArray(d.rules) ? d.rules : []).forEach(function (raw) {
        var r = cleanRule(raw);
        if (r && (!rules[r.id] || newer(r, rules[r.id]))) rules[r.id] = r;
      });
      var t = d.tombs && typeof d.tombs === "object" ? d.tombs : {};
      Object.keys(t).forEach(function (id) {
        var at = ms(t[id]);
        if (at && ID_RE.test(id) && at > (tombs[id] || 0)) tombs[id] = at;
      });
    });
    var out = empty();
    out.rules = Object.keys(rules).map(function (id) { return rules[id]; })
      .filter(function (r) { return !(tombs[r.id] >= r.m); })
      .sort(byId).slice(0, MAX_RULES);
    Object.keys(tombs).sort().forEach(function (id) { out.tombs[id] = tombs[id]; });
    if (dest) out.dest = dest;
    return out;
  }
  function normalize(d) { return mergeLists([d]); }
  function merge(a, b) { return mergeLists([a, b]); }
  function serialize(d) { return JSON.stringify(normalize(d)); }

  // ---------- Edits (the caller passes the clock in) ----------
  function uid(now) { return "r" + Math.floor(now).toString(36) + Math.random().toString(36).slice(2, 7); }
  function find(d, id) {
    var list = normalize(d).rules;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  // put → { data, rule } (rule null = rejected: nothing changed).
  function put(d, rule, now) {
    var out = normalize(d);
    var draft = JSON.parse(JSON.stringify(rule || {}));
    if (typeof draft.id !== "string" || !ID_RE.test(draft.id)) draft.id = uid(now);
    var old = find(out, draft.id);
    draft.m = Math.max(now, old ? old.m + 1 : 0, (out.tombs[draft.id] || 0) + 1);
    var clean = cleanRule(draft);
    if (!clean) return { data: out, rule: null };
    if (old && JSON.stringify(withM(old, 0)) === JSON.stringify(withM(clean, 0))) return { data: out, rule: old };
    out.rules = out.rules.filter(function (r) { return r.id !== clean.id; });
    out.rules.push(clean);
    return { data: normalize(out), rule: clean };
  }
  function withM(r, m) { var c = JSON.parse(JSON.stringify(r)); c.m = m; return c; }
  function remove(d, id, now) {
    var out = normalize(d), old = find(out, id);
    if (!old) return out;
    out.tombs[id] = Math.max(now, old.m);
    return normalize(out);
  }
  function setOn(d, id, on, now) {
    var r = find(d, id);
    if (!r || r.on === !!on) return normalize(d);
    r.on = !!on;
    return put(d, r, now).data;
  }

  // ---------- Schedule (local clock) ----------
  function hm(at) { var m = HM_RE.exec(at) || [0, "09", "00"]; return [+m[1], +m[2]]; }
  function atDay(y, mo, d, at) { var h = hm(at); return new Date(y, mo, d, h[0], h[1], 0, 0).getTime(); }
  function lastDay(y, mo) { return new Date(y, mo + 1, 0).getDate(); }
  function ymdOf(t) {
    var d = new Date(t);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }

  // The latest planned moment at or before `now` (0 = none). Walks back
  // day by day over 400 days at most, so every kind has one code path.
  function timed(when) { return !!when && when.t !== "open" && when.t !== "notice" && when.t !== "event" && when.t !== "manual"; }
  function lastAt(when, now) {
    if (!timed(when)) return 0;
    if (when.t === "once") {
      var p = YMD_RE.exec(when.date), t1 = atDay(+p[1], +p[2] - 1, +p[3], when.at);
      return t1 <= now ? t1 : 0;
    }
    var d = new Date(now);
    for (var i = 0; i < 400; i++) {
      var day = new Date(d.getFullYear(), d.getMonth(), d.getDate() - i);
      if (hits(when, day)) {
        var t = atDay(day.getFullYear(), day.getMonth(), day.getDate(), when.at);
        if (t <= now) return t;
      }
    }
    return 0;
  }
  // The next planned moment after `now` (0 = none), for the list.
  function nextAt(when, now) {
    if (!timed(when)) return 0;
    if (when.t === "once") {
      var p = YMD_RE.exec(when.date), t1 = atDay(+p[1], +p[2] - 1, +p[3], when.at);
      return t1 > now ? t1 : 0;
    }
    var d = new Date(now);
    for (var i = 0; i < 400; i++) {
      var day = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i);
      if (hits(when, day)) {
        var t = atDay(day.getFullYear(), day.getMonth(), day.getDate(), when.at);
        if (t > now) return t;
      }
    }
    return 0;
  }
  function hits(when, day) {
    if (when.t === "day") return !when.wd.length || when.wd.indexOf(day.getDay()) >= 0;
    if (when.t === "month" && when.nth) {
      if (day.getDay() !== when.wdn) return false;
      if (when.nth === -1) return day.getDate() + 7 > lastDay(day.getFullYear(), day.getMonth());
      return Math.ceil(day.getDate() / 7) === when.nth;
    }
    if (when.t === "month") {
      var last = lastDay(day.getFullYear(), day.getMonth());
      var want = when.md === -1 ? last : Math.min(when.md, last);   // the 31st is the 30th in April
      return day.getDate() === want;
    }
    var p = MD_RE.exec(when.date);
    var mo = +p[1] - 1, dd = +p[2];
    if (mo === 1 && dd === 29 && lastDay(day.getFullYear(), 1) === 28) dd = 28;   // 29 Feb → 28 Feb
    return day.getMonth() === mo && day.getDate() === dd;
  }

  // Which run is due now? → { key, at, late } or null.
  //   done = this device's last handled key for the rule ("" = none).
  //   bootAt = this session's start (for "open").
  // The key names one planned run; the shell posts it as the
  // notification key, so the synced inbox runs it once on every device
  // (AUTO-3).
  function due(rule, now, done, bootAt) {
    if (!rule || !rule.on) return null;
    if (rule.when.t === "open") {
      var k = rule.id + "@" + ymdOf(now).replace(/-/g, "");
      return done === k || !bootAt ? null : { key: k, at: bootAt, late: false };
    }
    if (!timed(rule.when)) return null;                // notice / event rules run from signals
    var at = lastAt(rule.when, now);
    if (!at || now - at > CATCH_UP_MS) return null;
    if (rule.m && at < rule.m - 60000) return null;      // made or changed after that moment
    var key = rule.id + "@" + stamp(at);
    if (done === key) return null;
    return { key: key, at: at, late: now - at > 15 * 60000 };
  }
  function stamp(t) {
    var d = new Date(t);
    return "" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + pad(d.getHours()) + pad(d.getMinutes());
  }

  // ---------- Words (one { en, el } table; a pack adds other languages) ----------
  var STRINGS = {
    en: {
      "wd.0": "Sunday", "wd.1": "Monday", "wd.2": "Tuesday", "wd.3": "Wednesday", "wd.4": "Thursday",
      "wd.5": "Friday", "wd.6": "Saturday",
      "mo.0": "January", "mo.1": "February", "mo.2": "March", "mo.3": "April", "mo.4": "May", "mo.5": "June",
      "mo.6": "July", "mo.7": "August", "mo.8": "September", "mo.9": "October", "mo.10": "November", "mo.11": "December",
      "ws.0": "Sun", "ws.1": "Mon", "ws.2": "Tue", "ws.3": "Wed", "ws.4": "Thu", "ws.5": "Fri", "ws.6": "Sat",
      "when.day": "Every day", "when.wd": "Every {days}", "when.month": "Every month on day {n}",
      "when.monthLast": "On the last day of every month", "when.year": "Every year on {date}",
      "when.once": "Once, on {date}", "when.open": "When orOS opens", "when.at": " at {at}",
      "notice.tap": "Tap to continue: {what}",
      "act.todo": "add {n} to To-Do", "act.event": "add to Calendar", "act.note": "add a note", "act.task": "add a task",
      "act.mail": "write an e-mail", "act.budget": "add to Budget", "act.open": "open {app}",
      "act.timer": "start a {n} min timer", "act.ask": "ask the Assistant", "act.routine": "run the routine “{name}”",
      "act.track": "Timesheet: start \u201c{t}\u201d", "act.trackStop": "Timesheet: stop the timer",
      "act.push": "a push to your phone through {host}", "act.hook": "a webhook to {host}",
      "tpl.week-plan": "Plan the week",
      "tpl.week-plan.text": "A new week starts. Have a look at your calendar and tasks.",
      "tpl.evening": "End of the day", "tpl.evening.text": "How was your day? Write one sentence about it.",
      "tpl.bills": "Monthly bills", "tpl.bills.list": "Bills {month}",
      "tpl.bills.items": "Rent\nElectricity\nWater\nPhone and internet",
      "tpl.weekend-shop": "Weekend shopping", "tpl.weekend-shop.text": "Time to check the shopping list.",
      "tpl.friday-hours": "Friday: hours and invoices",
      "tpl.friday-hours.text": "Check this week's hours before you invoice.",
      "tpl.backup": "Monthly check of sync and backup",
      "tpl.backup.text": "Make sure sync is on and take a backup.",
      "tpl.morning": "Good morning", "tpl.focus": "Focus hour", "tpl.focus.label": "Focus",
      "tpl.weekly-review": "Weekly review", "tpl.weekly-review.title": "Week review {date}",
      "tpl.weekly-review.text": "What went well:\n\nWhat to change:\n\nNext week:\n",
      "tpl.open-today": "Summary when orOS opens",
      "from": "Automations",
      "when.notice": "When any app posts a notice", "when.noticeApp": "When {app} posts a notice",
      "when.word": " with \u201c{word}\u201d",
      "when.dir": " in {dir}",
      "when.nth": "Every {nth} {day} of the month",
      "nth.1": "first", "nth.2": "second", "nth.3": "third", "nth.4": "fourth", "nth.last": "last",
      "nth.1n": "first", "nth.2n": "second", "nth.3n": "third", "nth.4n": "fourth", "nth.lastn": "last",
      "ev.todo.done": "When I finish a task", "ev.habits.done": "When I tick a habit",
      "ev.water.goal": "When I reach my water goal", "ev.fitness.done": "When I finish a workout",
      "ev.timesheet.start": "When I start a Timesheet timer", "ev.timesheet.stop": "When I stop a Timesheet timer",
      "ev.base.add": "When a record is added in Base", "ev.base.change": "When a field changes in Base",
      "ev.webhook.in": "When a webhook arrives",
      "ev.bridge.pdf": "When a new PDF lands in a folder on my computer",
      "ev.bridge.photo": "When a new photo lands in a folder on my computer",
      "ev.bridge.file": "When any new file lands in a folder on my computer",
      "ev.event.soon": "{n} min before an event of my day", "ev.goal.sales": "When today's till sales reach {amount}", "ev.goal.spent": "When this month's spending passes {amount}", "amt.some": "an amount", "act.pause": "pause what is playing", "act.sound": "play a chime", "tpl.meeting-quiet": "Quiet before a meeting", "tpl.meeting-quiet.text": "Starting soon: {text}", "tpl.sales-goal": "Sales goal reached", "tpl.sales-goal.text": "Today's sales reached your goal: {text}",
      "act.file": "open the file in {app}", "act.print": "print the file",
      "file.none": "This step needs a file that orOS Bridge reported on this computer.",
      "file.off": "orOS Bridge is not running on this computer, or this file is on another computer.",
      "file.gone": "The file was changed or moved since it arrived.", "file.big": "The file is too large to open in orOS.",
      "file.printed": "Sent to the printer: {name}", "file.noprint": "This computer could not print the file.",
      "tpl.mail-todo": "Urgent e-mail to To-Do", "tpl.mail-todo.word": "urgent", "tpl.mail-todo.item": "{text}",
      "tpl.doc-renew": "Expiring document to To-Do", "tpl.doc-renew.word": "expire", "tpl.doc-renew.item": "{text}",
      "tpl.doc-notice": "Last day to cancel to To-Do", "tpl.doc-notice.word": "notice", "tpl.doc-notice.item": "{text}",
      "tpl.habit-cheer": "Cheer for a habit", "tpl.habit-cheer.text": "Well done: {text}. Keep the streak going.",
      "tpl.workout-log": "After a workout", "tpl.workout-log.text": "Workout done: {text}. Drink some water.",
      "tpl.water-goal": "Water goal reached", "tpl.water-goal.text": "You drank {text} today. Well done.",
      "tpl.scan-in": "New scan into Scan PDF", "tpl.scan-in.text": "New PDF on your computer: {text}",
      "tpl.photo-in": "New photo into Files", "tpl.photo-in.text": "New photo on your computer: {text}",
      "ev.forms.answer": "When a form gets a new answer", "ev.invoices.paid": "When an invoice is paid in full",
      "ev.invoices.overdue": "When an invoice becomes overdue", "ev.kanban.done": "When a card reaches a done column in Kanban",
      "ev.stock.low": "When a product runs low in Stock", "ev.scanpdf.signed": "When a signature request comes back signed",
      "ev.transfer.received": "When files arrive through Transfer",
      "ev.focus.start": "When a focus mode starts", "ev.focus.end": "When a focus mode ends",
      "ev.kanban.enter": "When a card arrives in a column in Kanban", "ev.feeds.new": "When a new article arrives in Reader", "ev.claude.run": "When one of Claude's routines reports findings or a failure", "tpl.claude-run-task": "Claude's findings to tasks", "tpl.claude-run-task.item": "Claude: {text}", "tpl.feeds-todo": "Article with a word to To-Do", "tpl.feeds-todo.word": "orOS", "tpl.feeds-todo.item": "Read: {text}", "ev.event.ahead": "{n} days before an event in Calendar", "ev.todo.open": "When a task is still open {n} days later in To-Do", "ev.mail.in": "When a new e-mail arrives in Mail", "ev.mail.noreply": "When an e-mail I sent has no reply after {n} days", "when.att": " (with an attachment)",
      "ev.sync.error": "When files have not synced for a while", "ev.sync.conflict": "When sync keeps two copies of a file",
      "when.manual": "Only when I tap Run",
      "hook.gone.t": "Incoming webhook stopped", "hook.gone.b": "Its address expired after a long time without orOS on this device. Turn it on again in Automations and give the new address to the services that call it.",
      "act.cards": "show {n} smart bar cards", "act.cards1": "show 1 smart bar card",
      "act.mix": "play {name} in the Sound Mixer", "act.mixMin": "play {name} in the Sound Mixer for {n} min",
      "act.mixOff": "stop the Sound Mixer", "act.mixDesk": "the mix on its desk",
      "act.focus": "turn on the focus mode {mode}", "act.focusMin": "turn on the focus mode {mode} for {n} min", "act.focusOff": "turn the focus mode off",
      "act.card": "add a card to Kanban", "act.crm": "log it in CRM", "act.record": "add a record to Base",
      "tpl.form-answer": "New form answer", "tpl.form-answer.text": "New answer: {text}",
      "tpl.invoice-paid": "Paid invoice into CRM", "tpl.invoice-paid.text": "Paid: {text}",
      "tpl.invoice-overdue": "Overdue invoice to To-Do", "tpl.invoice-overdue.item": "Chase payment: {text}",
      "tpl.ahead-task": "Event coming up to a task", "tpl.ahead-task.item": "Prepare: {text}",
      "tpl.noreply-task": "No reply to a task", "tpl.noreply-task.item": "Follow up: {text}",
      "tpl.mailatt-task": "E-mail with an attachment to a task", "tpl.mailatt-task.item": "Save the attachment: {text}",
      "tpl.form-task": "Form answer to a task", "tpl.form-task.item": "Answer: {text}",
      "tpl.signed-task": "Signed document to a task", "tpl.signed-task.item": "File the signed document: {text}",
      "tpl.transfer-task": "Files received to a task", "tpl.transfer-task.item": "Sort the files: {text}",
      "tpl.conflict-task": "Conflict copy to a task", "tpl.conflict-task.item": "Check the conflict copy: {text}",
      "tpl.claude-task": "Claude's notices to tasks",
      "tpl.garage-task": "Garage reminders to tasks",
      "tpl.petcare-task": "Pet care reminders to tasks",
      "tpl.plants-task": "Plants reminders to tasks",
      "tpl.household-task": "Household reminders to tasks",
      "tpl.crm-task": "CRM reminders to tasks",
      "tpl.travel-task": "Travel reminders to tasks",
      "tpl.budget-task": "Budget reminders to tasks",
      "tpl.storage-task": "Storage reminders to tasks",
      "tpl.chores-task": "Chores to tasks",
      "tpl.contacts-task": "Keep in touch to tasks",
      "tpl.meals-task": "Use-by dates to tasks",
      "tpl.shop-task": "New orders to tasks",
      "tpl.shelf-task": "Reading to tasks",
      "tpl.flashcards-task": "Flashcards review to tasks",
      "tpl.timesheet-task": "Timesheet to tasks",
      "tpl.contacts-task.item": "Get in touch: {text}", "tpl.meals-task.item": "Use up: {text}", "tpl.shop-task.item": "Pack and send: {text}",
      "tpl.stock-low": "Low stock to To-Do", "tpl.stock-low.item": "Order more: {text}",
      "tpl.card-done": "Card done", "tpl.card-done.text": "Done: {text}",
      "tpl.signed-in": "Signed document back", "tpl.signed-in.text": "Signed: {text}",
      "tpl.transfer-in": "Files received", "tpl.transfer-in.text": "Received: {text}",
      // FILES-1: file rules that orOS Bridge carries out
      "act.move": "move the file to {to}", "act.copy": "copy the file to {to}", "act.verify": "check it against its .sha256",
      "act.archive": "archive files untouched for {n} days in {dir}",
      "kind.doc": "Documents", "kind.img": "Pictures", "kind.audio": "Audio", "kind.video": "Video",
      "kind.zip": "Archives", "kind.app": "Programs", "kind.other": "Other",
      "dir.invoices": "Invoices", "dir.archive": "Archive", "dir.renders": "Renders", "dir.same": "the same folder",
      "ph.kind": "‹kind›", "ph.yyyy": "YYYY", "ph.mm": "MM", "ph.dd": "DD", "ph.from": "‹where it was›",
      "file.moved": "Moved {name} to {to}", "file.copied": "Copied {name} to {to}",
      "file.moveErr": "{name} was not moved ({why}). Nothing was deleted or replaced.",
      "file.pick": "A file rule names a folder orOS Bridge does not watch on this computer ({dir}). Add it in Automations › Computer folders.",
      "file.limit": "orOS Bridge moves at most 30 files a minute: the rest follow shortly.",
      "file.sumOk": "{name}: the checksum matches.", "file.sumBad": "{name}: the checksum does NOT match. The download may be damaged: do not open it, download it again.",
      "file.sumNo": "{name}: no file or checksum to compare.",
      "tpl.sort-downloads": "Sort Downloads by kind", "tpl.sort-desktop": "Sort the Desktop by kind",
      "tpl.receipts": "Receipts and invoices into Documents", "tpl.receipts.words": "invoice\nreceipt\nτιμολόγιο\nαπόδειξη\nπαραστατικό",
      "tpl.archive-old": "Archive downloads untouched for 90 days", "tpl.checksum": "Check downloads against their .sha256",
      "tpl.screenshots": "Screenshots into a folder per month", "tpl.renders": "Copy new audio renders into Music"
    },
    el: {
      "wd.0": "Κυριακή", "wd.1": "Δευτέρα", "wd.2": "Τρίτη", "wd.3": "Τετάρτη", "wd.4": "Πέμπτη",
      "wd.5": "Παρασκευή", "wd.6": "Σάββατο",
      "mo.0": "Ιανουάριος", "mo.1": "Φεβρουάριος", "mo.2": "Μάρτιος", "mo.3": "Απρίλιος", "mo.4": "Μάιος", "mo.5": "Ιούνιος",
      "mo.6": "Ιούλιος", "mo.7": "Αύγουστος", "mo.8": "Σεπτέμβριος", "mo.9": "Οκτώβριος", "mo.10": "Νοέμβριος", "mo.11": "Δεκέμβριος",
      "ws.0": "Κυρ", "ws.1": "Δευ", "ws.2": "Τρί", "ws.3": "Τετ", "ws.4": "Πέμ", "ws.5": "Παρ", "ws.6": "Σάβ",
      "when.day": "Κάθε μέρα", "when.wd": "Κάθε {days}", "when.month": "Κάθε {n}η του μήνα",
      "when.monthLast": "Την τελευταία μέρα κάθε μήνα", "when.year": "Κάθε χρόνο στις {date}",
      "when.once": "Μία φορά, στις {date}", "when.open": "Όταν ανοίγει το orOS", "when.at": " στις {at}",
      "notice.tap": "Πάτησε για να συνεχίσεις: {what}",
      "act.todo": "{n} στο To-Do", "act.event": "στο Ημερολόγιο", "act.note": "νέα σημείωση", "act.task": "νέα εργασία",
      "act.mail": "νέο e-mail", "act.budget": "στον Προϋπολογισμό", "act.open": "άνοιγμα: {app}",
      "act.timer": "χρονόμετρο {n} λεπτών", "act.ask": "ερώτηση στον Βοηθό", "act.routine": "εκτέλεση της ρουτίνας «{name}»",
      "act.track": "Timesheet: έναρξη «{t}»", "act.trackStop": "Timesheet: διακοπή χρονομέτρου",
      "act.push": "ειδοποίηση στο κινητό μέσω {host}", "act.hook": "webhook προς {host}",
      "tpl.week-plan": "Πρόγραμμα εβδομάδας",
      "tpl.week-plan.text": "Ξεκινά νέα εβδομάδα. Ρίξε μια ματιά στο ημερολόγιο και στις εργασίες σου.",
      "tpl.evening": "Τέλος της μέρας", "tpl.evening.text": "Πώς ήταν η μέρα σου; Γράψε μια πρόταση γι' αυτήν.",
      "tpl.bills": "Μηνιαίοι λογαριασμοί", "tpl.bills.list": "Λογαριασμοί {month}",
      "tpl.bills.items": "Ενοίκιο\nΡεύμα\nΝερό\nΤηλέφωνο και ίντερνετ",
      "tpl.weekend-shop": "Ψώνια Σαββατοκύριακου", "tpl.weekend-shop.text": "Ώρα να δεις τη λίστα για ψώνια.",
      "tpl.friday-hours": "Παρασκευή: ώρες και τιμολόγια",
      "tpl.friday-hours.text": "Έλεγξε τις ώρες της εβδομάδας πριν κόψεις τιμολόγια.",
      "tpl.backup": "Μηνιαίος έλεγχος συγχρονισμού και αντιγράφων",
      "tpl.backup.text": "Βεβαιώσου ότι ο συγχρονισμός είναι ενεργός και κράτησε αντίγραφο.",
      "tpl.morning": "Καλημέρα", "tpl.focus": "Ώρα συγκέντρωσης", "tpl.focus.label": "Συγκέντρωση",
      "tpl.weekly-review": "Εβδομαδιαία ανασκόπηση", "tpl.weekly-review.title": "Ανασκόπηση εβδομάδας {date}",
      "tpl.weekly-review.text": "Τι πήγε καλά:\n\nΤι να αλλάξω:\n\nΤην επόμενη εβδομάδα:\n",
      "tpl.open-today": "Σύνοψη όταν ανοίγει το orOS",
      "from": "Αυτοματισμοί",
      "when.notice": "Όταν οποιαδήποτε εφαρμογή στέλνει ειδοποίηση", "when.noticeApp": "Όταν έρχεται ειδοποίηση από: {app}",
      "when.word": " με \u00ab{word}\u00bb",
      "when.dir": " στο {dir}",
      "when.nth": "Κάθε {nth} {day} του μήνα",
      "nth.1": "πρώτη", "nth.2": "δεύτερη", "nth.3": "τρίτη", "nth.4": "τέταρτη", "nth.last": "τελευταία",
      "nth.1n": "πρώτο", "nth.2n": "δεύτερο", "nth.3n": "τρίτο", "nth.4n": "τέταρτο", "nth.lastn": "τελευταίο",
      "ev.todo.done": "Όταν τελειώνω μια εργασία", "ev.habits.done": "Όταν τσεκάρω μια συνήθεια",
      "ev.water.goal": "Όταν φτάνω τον στόχο για νερό", "ev.fitness.done": "Όταν τελειώνω μια προπόνηση",
      "ev.timesheet.start": "Όταν ξεκινώ χρονόμετρο στο Timesheet", "ev.timesheet.stop": "Όταν σταματώ χρονόμετρο στο Timesheet",
      "ev.base.add": "Όταν μπαίνει εγγραφή στη Βάση", "ev.base.change": "Όταν αλλάζει πεδίο στη Βάση",
      "ev.webhook.in": "Όταν έρχεται webhook",
      "ev.bridge.pdf": "Όταν μπαίνει νέο PDF σε φάκελο του υπολογιστή μου",
      "ev.bridge.photo": "Όταν μπαίνει νέα φωτογραφία σε φάκελο του υπολογιστή μου",
      "ev.bridge.file": "Όταν μπαίνει οποιοδήποτε νέο αρχείο σε φάκελο του υπολογιστή μου",
      "ev.event.soon": "{n} λεπτά πριν από ένα ραντεβού της ημέρας μου", "ev.goal.sales": "Όταν οι σημερινές πωλήσεις του ταμείου φτάσουν το ποσό {amount}", "ev.goal.spent": "Όταν τα έξοδα του μήνα ξεπεράσουν το ποσό {amount}", "amt.some": "που ορίζεις", "act.pause": "παύση ό,τι παίζει", "act.sound": "ένας ήχος", "tpl.meeting-quiet": "Ησυχία πριν από ραντεβού", "tpl.meeting-quiet.text": "Ξεκινά σε λίγο: {text}", "tpl.sales-goal": "Ο στόχος πωλήσεων επιτεύχθηκε", "tpl.sales-goal.text": "Οι σημερινές πωλήσεις έφτασαν τον στόχο σου: {text}",
      "act.file": "άνοιγμα του αρχείου στο {app}", "act.print": "εκτύπωση του αρχείου",
      "file.none": "Αυτό το βήμα χρειάζεται ένα αρχείο που ανέφερε το orOS Bridge σε αυτόν τον υπολογιστή.",
      "file.off": "Το orOS Bridge δεν τρέχει σε αυτόν τον υπολογιστή ή το αρχείο είναι σε άλλον υπολογιστή.",
      "file.gone": "Το αρχείο άλλαξε ή μετακινήθηκε αφότου ήρθε.", "file.big": "Το αρχείο είναι πολύ μεγάλο για να ανοίξει στο orOS.",
      "file.printed": "Στάλθηκε στον εκτυπωτή: {name}", "file.noprint": "Αυτός ο υπολογιστής δεν μπόρεσε να εκτυπώσει το αρχείο.",
      "tpl.mail-todo": "Επείγον e-mail στο To-Do", "tpl.mail-todo.word": "επείγον", "tpl.mail-todo.item": "{text}",
      "tpl.doc-renew": "Έγγραφο που λήγει στο To-Do", "tpl.doc-renew.word": "λήγει", "tpl.doc-renew.item": "{text}",
      "tpl.doc-notice": "Τελευταία μέρα καταγγελίας στο To-Do", "tpl.doc-notice.word": "καταγγελία", "tpl.doc-notice.item": "{text}",
      "tpl.habit-cheer": "Μπράβο για μια συνήθεια", "tpl.habit-cheer.text": "Μπράβο: {text}. Συνέχισε το σερί.",
      "tpl.workout-log": "Μετά την προπόνηση", "tpl.workout-log.text": "Η προπόνηση τελείωσε: {text}. Πιες λίγο νερό.",
      "tpl.water-goal": "Ο στόχος για νερό", "tpl.water-goal.text": "Ήπιες {text} σήμερα. Μπράβο.",
      "tpl.scan-in": "Νέα σάρωση στο Scan PDF", "tpl.scan-in.text": "Νέο PDF στον υπολογιστή σου: {text}",
      "tpl.photo-in": "Νέα φωτογραφία στα Αρχεία", "tpl.photo-in.text": "Νέα φωτογραφία στον υπολογιστή σου: {text}",
      "ev.forms.answer": "Όταν μια φόρμα παίρνει νέα απάντηση", "ev.invoices.paid": "Όταν εξοφλείται ένα τιμολόγιο",
      "ev.invoices.overdue": "Όταν ένα τιμολόγιο γίνεται ληξιπρόθεσμο", "ev.kanban.done": "Όταν μια κάρτα φτάνει σε στήλη ολοκλήρωσης στο Kanban",
      "ev.stock.low": "Όταν ένα προϊόν πέφτει στο όριο στο Απόθεμα", "ev.scanpdf.signed": "Όταν ένα αίτημα υπογραφής επιστρέφει υπογεγραμμένο",
      "ev.transfer.received": "Όταν έρχονται αρχεία μέσω Μεταφοράς",
      "ev.kanban.enter": "Όταν μια κάρτα μπαίνει σε στήλη στο Kanban", "ev.feeds.new": "Όταν φτάνει νέο άρθρο στον Αναγνώστη", "ev.claude.run": "Όταν μια ρουτίνα του Claude αναφέρει ευρήματα ή αποτυχία", "tpl.claude-run-task": "Ευρήματα του Claude σε εργασίες", "tpl.claude-run-task.item": "Claude: {text}", "tpl.feeds-todo": "Άρθρο με μια λέξη στο To-Do", "tpl.feeds-todo.word": "orOS", "tpl.feeds-todo.item": "Διάβασε: {text}", "ev.event.ahead": "{n} μέρες πριν από ένα γεγονός του Ημερολογίου", "ev.todo.open": "Όταν μια εργασία είναι ακόμη ανοιχτή {n} μέρες μετά στο To-Do", "ev.mail.in": "Όταν έρχεται νέο e-mail στο Mail", "ev.mail.noreply": "Όταν ένα e-mail που έστειλα δεν έχει απάντηση μετά από {n} μέρες", "when.att": " (με συνημμένο)",
      "ev.sync.error": "Όταν τα αρχεία δεν συγχρονίζονται για αρκετή ώρα", "ev.sync.conflict": "Όταν ο συγχρονισμός κρατά δύο αντίγραφα ενός αρχείου",
      "when.manual": "Μόνο όταν πατώ Εκτέλεση",
      "hook.gone.t": "Το εισερχόμενο webhook σταμάτησε", "hook.gone.b": "Η διεύθυνσή του έληξε μετά από πολύ καιρό χωρίς orOS σε αυτή τη συσκευή. Ενεργοποίησέ το ξανά στους Αυτοματισμούς και δώσε τη νέα διεύθυνση στις υπηρεσίες που το καλούν.",
      "ev.focus.start": "Όταν ξεκινά μια λειτουργία συγκέντρωσης", "ev.focus.end": "Όταν τελειώνει μια λειτουργία συγκέντρωσης",
      "act.cards": "εμφάνιση {n} καρτών στην έξυπνη μπάρα", "act.cards1": "εμφάνιση 1 κάρτας στην έξυπνη μπάρα",
      "act.mix": "παίξιμο του {name} στον Μίκτη ήχων", "act.mixMin": "παίξιμο του {name} στον Μίκτη ήχων για {n} λεπτά",
      "act.mixOff": "σταμάτημα του Μίκτη ήχων", "act.mixDesk": "συνδυασμού που έχει τώρα",
      "act.focus": "άνοιγμα της λειτουργίας συγκέντρωσης {mode}", "act.focusMin": "άνοιγμα της λειτουργίας συγκέντρωσης {mode} για {n} λεπτά", "act.focusOff": "κλείσιμο της λειτουργίας συγκέντρωσης",
      "act.card": "νέα κάρτα στο Kanban", "act.crm": "καταγραφή στο CRM", "act.record": "νέα εγγραφή στη Βάση",
      "tpl.form-answer": "Νέα απάντηση σε φόρμα", "tpl.form-answer.text": "Νέα απάντηση: {text}",
      "tpl.invoice-paid": "Εξοφλημένο τιμολόγιο στο CRM", "tpl.invoice-paid.text": "Εξοφλήθηκε: {text}",
      "tpl.invoice-overdue": "Ληξιπρόθεσμο τιμολόγιο στο To-Do", "tpl.invoice-overdue.item": "Υπενθύμιση πληρωμής: {text}",
      "tpl.ahead-task": "Συμβάν που πλησιάζει σε εργασία", "tpl.ahead-task.item": "Προετοιμασία: {text}",
      "tpl.noreply-task": "Χωρίς απάντηση σε εργασία", "tpl.noreply-task.item": "Υπενθύμιση: {text}",
      "tpl.mailatt-task": "E-mail με συνημμένο σε εργασία", "tpl.mailatt-task.item": "Αποθήκευση συνημμένου: {text}",
      "tpl.form-task": "Απάντηση φόρμας σε εργασία", "tpl.form-task.item": "Απάντηση: {text}",
      "tpl.signed-task": "Υπογεγραμμένο έγγραφο σε εργασία", "tpl.signed-task.item": "Αρχειοθέτηση υπογεγραμμένου: {text}",
      "tpl.transfer-task": "Αρχεία που ήρθαν σε εργασία", "tpl.transfer-task.item": "Τακτοποίηση αρχείων: {text}",
      "tpl.conflict-task": "Αντίγραφο σύγκρουσης σε εργασία", "tpl.conflict-task.item": "Έλεγχος αντιγράφου σύγκρουσης: {text}",
      "tpl.claude-task": "Ειδοποιήσεις του Claude σε εργασίες",
      "tpl.garage-task": "Υπενθυμίσεις: Γκαράζ σε εργασίες",
      "tpl.petcare-task": "Υπενθυμίσεις: Κατοικίδια σε εργασίες",
      "tpl.plants-task": "Υπενθυμίσεις: Φυτά σε εργασίες",
      "tpl.household-task": "Υπενθυμίσεις: Νοικοκυριό σε εργασίες",
      "tpl.crm-task": "Υπενθυμίσεις: CRM σε εργασίες",
      "tpl.travel-task": "Υπενθυμίσεις: Ταξίδια σε εργασίες",
      "tpl.budget-task": "Υπενθυμίσεις: Προϋπολογισμός σε εργασίες",
      "tpl.storage-task": "Υπενθυμίσεις: Αποθήκη σε εργασίες",
      "tpl.chores-task": "Δουλειές του σπιτιού σε εργασίες",
      "tpl.contacts-task": "Επικοινωνία με φίλους σε εργασίες",
      "tpl.meals-task": "Ημερομηνίες λήξης σε εργασίες",
      "tpl.shop-task": "Νέες παραγγελίες σε εργασίες",
      "tpl.shelf-task": "Διάβασμα σε εργασίες",
      "tpl.flashcards-task": "Επανάληψη καρτών σε εργασίες",
      "tpl.timesheet-task": "Ωρολόγιο σε εργασίες",
      "tpl.contacts-task.item": "Επικοινωνία: {text}", "tpl.meals-task.item": "Να καταναλωθεί: {text}", "tpl.shop-task.item": "Συσκευασία και αποστολή: {text}",
      "tpl.stock-low": "Χαμηλό απόθεμα στο To-Do", "tpl.stock-low.item": "Παραγγελία: {text}",
      "tpl.card-done": "Κάρτα ολοκληρώθηκε", "tpl.card-done.text": "Έγινε: {text}",
      "tpl.signed-in": "Υπογεγραμμένο έγγραφο επέστρεψε", "tpl.signed-in.text": "Υπογράφηκε: {text}",
      "tpl.transfer-in": "Ήρθαν αρχεία", "tpl.transfer-in.text": "Ήρθαν: {text}",
      "act.move": "μετακίνηση του αρχείου σε: {to}", "act.copy": "αντιγραφή του αρχείου σε: {to}", "act.verify": "έλεγχος με το .sha256 του",
      "act.archive": "αρχειοθέτηση όσων δεν άλλαξαν {n} μέρες στο {dir}",
      "kind.doc": "Έγγραφα", "kind.img": "Εικόνες", "kind.audio": "Ήχος", "kind.video": "Βίντεο",
      "kind.zip": "Συμπιεσμένα", "kind.app": "Προγράμματα", "kind.other": "Άλλα",
      "dir.invoices": "Τιμολόγια", "dir.archive": "Αρχείο", "dir.renders": "Εξαγωγές", "dir.same": "ίδιος φάκελος",
      "ph.kind": "‹είδος›", "ph.yyyy": "ΕΕΕΕ", "ph.mm": "ΜΜ", "ph.dd": "ΗΗ", "ph.from": "‹όπου ήταν›",
      "file.moved": "Το {name} μετακινήθηκε στο {to}", "file.copied": "Το {name} αντιγράφηκε στο {to}",
      "file.moveErr": "Το {name} δεν μετακινήθηκε ({why}). Τίποτα δεν σβήστηκε ούτε αντικαταστάθηκε.",
      "file.pick": "Ένας κανόνας αρχείων λέει φάκελο που το orOS Bridge δεν παρακολουθεί σε αυτόν τον υπολογιστή ({dir}). Πρόσθεσέ τον στα Automations › Φάκελοι υπολογιστή.",
      "file.limit": "Το orOS Bridge μετακινεί έως 30 αρχεία το λεπτό: τα υπόλοιπα ακολουθούν σε λίγο.",
      "file.sumOk": "{name}: το checksum ταιριάζει.", "file.sumBad": "{name}: το checksum ΔΕΝ ταιριάζει. Η λήψη μπορεί να είναι χαλασμένη: μην το ανοίξεις, κατέβασέ το ξανά.",
      "file.sumNo": "{name}: δεν υπάρχει αρχείο ή checksum για σύγκριση.",
      "tpl.sort-downloads": "Ταξινόμηση των Λήψεων ανά είδος", "tpl.sort-desktop": "Ταξινόμηση της Επιφάνειας εργασίας ανά είδος",
      "tpl.receipts": "Αποδείξεις και τιμολόγια στα Έγγραφα", "tpl.receipts.words": "τιμολόγιο\nαπόδειξη\nπαραστατικό\ninvoice\nreceipt",
      "tpl.archive-old": "Αρχειοθέτηση λήψεων που δεν άλλαξαν 90 μέρες", "tpl.checksum": "Έλεγχος λήψεων με το .sha256 τους",
      "tpl.screenshots": "Στιγμιότυπα οθόνης σε φάκελο ανά μήνα", "tpl.renders": "Αντιγραφή νέων εξαγωγών ήχου στη Μουσική"
    }
  };
  // The table for a language: a pack language through orosI18n (in a
  // page), else Greek or English.
  function words(lang) {
    if (lang && STRINGS[lang]) return STRINGS[lang];
    var I = typeof window !== "undefined" ? window.orosI18n : null;
    if (I && typeof I.table === "function" && lang && lang !== "en" && lang !== "el") {
      try { return I.table(STRINGS, "automations", lang); } catch (e) {}
    }
    return STRINGS[lang === "el" ? "el" : "en"];
  }
  function w(lang, k) { return words(lang)[k] || STRINGS.en[k] || k; }
  function sub(s, o) { return s.replace(/\{(\w+)\}/g, function (all, k) { return o[k] !== undefined ? o[k] : all; }); }

  // ---------- Placeholders: {date} {weekday} {month} {year} ----------
  function fill(text, at, lang, said) {
    var d = new Date(at);
    return String(text).replace(/\{(date|weekday|month|year|text)\}/g, function (all, k) {
      if (k === "text") return typeof said === "string" ? said : "";
      if (k === "date") return d.getDate() + "/" + (d.getMonth() + 1) + "/" + d.getFullYear();
      if (k === "weekday") return w(lang, "wd." + d.getDay());
      if (k === "month") return w(lang, "mo." + d.getMonth());
      return String(d.getFullYear());
    });
  }

  // ---------- Actions → the receiving app's existing bridge ----------
  // → { fn: "openAt" | "calendarNew" | "budgetNew" | "openApp", app, arg }
  // or null. `at` is the planned moment of the run (placeholders and
  // dates), `from` the source label the receiver shows.
  // Β9 (automations survey, Audio Works; 2026-12-25): a To-Do step's
  // line may end in "@-14", "@+3" or "@0": the task is due that many
  // days from the record's date (base.add with a date field: sday), or
  // from the run's day when the signal has none. → { text, due } or the
  // text alone.
  var DUE_RE = /\s*@([+-]?\d{1,3})$/;
  function dueItem(s, at, sday) {
    var m = DUE_RE.exec(s);
    if (!m) return { text: s };
    var off = +m[1], base = validYmd(sday) ? sday : ymdOf(at);
    var b = base.split("-"), d = new Date(+b[0], +b[1] - 1, +b[2] + off, 12);
    var text = s.slice(0, m.index).trim();
    return text ? { text: text, due: ymdOf(d.getTime()) } : { text: s };
  }
  function call(action, at, lang, from, said, sday, dest) {
    var a = cleanAction(action);
    if (a && a.a === "task") return call(taskStep(a, dest), at, lang, from, said, sday);
    if (!a || a.a === "notify" || OUT[a.a] || LOCAL[a.a] || SELF[a.a] || TIDY[a.a]) return null;
    var f = function (s) { return fill(s, at, lang, said); };
    if (a.a === "todo") {
      var add = { from: from, items: a.items.map(function (s) {
        var it = dueItem(f(s), at, sday);
        it.text = it.text.slice(0, LINE_MAX);
        return it;
      }) };
      if (a.newList) add.newList = f(a.newList).slice(0, 60);
      return { fn: "openAt", app: "todo", arg: { addItems: add } };
    }
    if (a.a === "event") {
      var day = new Date(at);
      var p = { date: ymdOf(new Date(day.getFullYear(), day.getMonth(), day.getDate() + a.off, 12).getTime()),
                title: f(a.title).slice(0, LINE_MAX) };
      if (a.start) p.start = a.start;
      return { fn: "calendarNew", app: "calendar", arg: p };
    }
    if (a.a === "note") return { fn: "openAt", app: "notes", arg: { add: { title: f(a.title).slice(0, 120), text: f(a.text).slice(0, TEXT_MAX) } } };
    if (a.a === "mail") {
      var c = { subject: f(a.subject).slice(0, 200), body: f(a.body).slice(0, TEXT_MAX) };
      if (a.to) c.to = a.to;
      return { fn: "openAt", app: "mail", arg: { compose: c } };
    }
    if (a.a === "budget") {
      return { fn: "budgetNew", app: "budget",
               arg: { k: a.k, a: a.amount, d: ymdOf(at), n: f(a.note).slice(0, 500), src: "automations" } };
    }
    if (a.a === "open") return { fn: "openApp", app: a.app, arg: null };
    if (a.a === "card") {
      var nc = { title: f(a.title).slice(0, 200) };
      if (a.board) nc.board = a.board;
      if (a.column) nc.column = a.column;
      if (a.note) nc.note = f(a.note).slice(0, TEXT_MAX);
      return { fn: "openAt", app: "kanban", arg: { asNew: nc } };
    }
    if (a.a === "crm") {
      var al = { text: f(a.text).slice(0, TEXT_MAX), k: a.k, from: from };
      if (a.who) al.who = f(a.who).slice(0, 120);
      return { fn: "openAt", app: "crm", arg: { autoLog: al } };
    }
    if (a.a === "record") {
      var nr = { text: f(a.text).slice(0, 200), from: from };
      if (a.table) nr.table = a.table;
      return { fn: "openAt", app: "base", arg: { newRecord: nr } };
    }
    if (a.a === "file") return { fn: "bridgeFile", app: a.to, arg: { to: a.to } };
    if (a.a === "print") return { fn: "bridgePrint", app: "", arg: null };
    if (a.a === "timer") return { fn: "openAt", app: "time", arg: { timer: { sec: a.min * 60, label: f(a.label).slice(0, 40) } } };
    if (a.a === "track") {
      if (a.stop) return { fn: "openAt", app: "timesheet", arg: { stopTimer: true } };
      var st = { title: f(a.title).slice(0, 200) };
      if (a.project) st.project = a.project;
      return { fn: "openAt", app: "timesheet", arg: { startTimer: st } };
    }
    return { fn: "openAt", app: "assistant", arg: { ask: f(a.text).slice(0, 2000) } };
  }
  function needs(action, dest) {
    if (!action) return "";
    if (action.a === "task") return DEST_TO[dest && dest.to] || "todo";
    if (action.a === "file") return FILE_TO.indexOf(action.to) >= 0 ? action.to : "";
    return action.a === "open" ? action.app : NEEDS[action.a] || "";
  }
  // Can this rule run on a device with these apps? (AUTO-5)
  function runnable(rule, installed, dest) {
    var ok = true;
    (rule && rule["do"] || []).forEach(function (a) {
      var app = needs(a, dest);
      if (app && installed.indexOf(app) < 0) ok = false;
    });
    return ok;
  }

  // ---------- Words for the list and the notice ----------
  function whenText(when, lang, appName) {
    var at = when.at ? sub(w(lang, "when.at"), { at: when.at }) : "";
    if (when.t === "open") return w(lang, "when.open");
    if (when.t === "manual") return w(lang, "when.manual");
    if (when.t === "notice") {
      var nt = when.app ? sub(w(lang, "when.noticeApp"), { app: appName ? appName(when.app) : when.app }) : w(lang, "when.notice");
      return nt + (when.word ? sub(w(lang, "when.word"), { word: when.word }) : "");
    }
    if (when.t === "event") {
      var dirT = when.dir ? sub(w(lang, "when.dir"), { dir: dirShown(when.dir, lang) }) : "";
      var et = sub(w(lang, "ev." + when.ev), { n: when.ev === "event.ahead" ? when.days || AHEAD_DEF : when.ev === "todo.open" ? when.days || OPEN_DEF : when.ev === "mail.noreply" ? when.days || WAIT_DEF : when.min || SOON_MIN,
        amount: when.amount ? amountText(when.amount, lang) : w(lang, "amt.some") });
      return et + (when.att ? w(lang, "when.att") : "") + dirT + (when.word ? sub(w(lang, "when.word"), { word: when.word }) : "");
    }
    if (when.t === "day") {
      if (!when.wd.length) return w(lang, "when.day") + at;
      var order = [1, 2, 3, 4, 5, 6, 0].filter(function (n) { return when.wd.indexOf(n) >= 0; });
      return sub(w(lang, "when.wd"), { days: order.map(function (n) { return w(lang, "ws." + n); }).join(", ") }) + at;
    }
    if (when.t === "month" && when.nth) {
      var nk = "nth." + (when.nth === -1 ? "last" : when.nth) + (when.wdn === 6 ? "n" : "");
      return sub(w(lang, "when.nth"), { nth: w(lang, nk), day: w(lang, "wd." + when.wdn) }) + at;
    }
    if (when.t === "month") return (when.md === -1 ? w(lang, "when.monthLast") : sub(w(lang, "when.month"), { n: when.md })) + at;
    if (when.t === "year") { var p = MD_RE.exec(when.date); return sub(w(lang, "when.year"), { date: +p[2] + "/" + +p[1] }) + at; }
    var q = YMD_RE.exec(when.date);
    return sub(w(lang, "when.once"), { date: +q[3] + "/" + +q[2] + "/" + q[1] }) + at;
  }
  // An amount in cents, as a plain number in the person's language (the
  // rule does not know the currency; Budget and Stock keep their own).
  function amountText(cents, lang) {
    var v = cents / 100, loc = lang === "el" ? "el-GR" : "en-GB";
    try { return new Intl.NumberFormat(loc, { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(v); }
    catch (e) { return String(v); }
  }
  // A focus mode's shown name (the shell's or, in the app, its parent's
  // window.orosFocus; else the id).
  function focusName(id) {
    var F = null;
    try { F = root && (root.orosFocus || (root.parent && root.parent !== root && root.parent.orosFocus)); } catch (e) { F = null; }
    try {
      var l = F && typeof F.list === "function" ? F.list() : [];
      for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i].name;
    } catch (e) {}
    return id;
  }
  function actText(a, lang, appName) {
    if (a.a === "todo") return sub(w(lang, "act.todo"), { n: a.items.length });
    if (a.a === "task") return w(lang, "act.task");
    if (a.a === "open") return sub(w(lang, "act.open"), { app: appName ? appName(a.app) : a.app });
    if (a.a === "timer") return sub(w(lang, "act.timer"), { n: a.min });
    if (a.a === "track") return a.stop ? w(lang, "act.trackStop") : sub(w(lang, "act.track"), { t: a.title });
    if (a.a === "file") return sub(w(lang, "act.file"), { app: appName ? appName(a.to) : a.to });
    if (a.a === "move") {
      var where = [dirShown(a.dir, lang) || w(lang, "dir.same"), subShown(a.sub, a.lang || lang)].filter(function (x) { return x; }).join("/");
      return sub(w(lang, a.copy ? "act.copy" : "act.move"), { to: where });
    }
    if (a.a === "archive") return sub(w(lang, "act.archive"), { n: a.days, dir: dirShown(a.dir, lang) });
    if (a.a === "cards") return sub(w(lang, (a.kinds || []).length === 1 ? "act.cards1" : "act.cards"), { n: (a.kinds || []).length });
    if (a.a === "mix") {
      if (a.mix === "off") return w(lang, "act.mixOff");
      var mxn = a.mix === "desk" ? w(lang, "act.mixDesk")
        : (lang === "el" ? "\u00ab" : "\u201c") + (a.name || a.mix.slice(2)) + (lang === "el" ? "\u00bb" : "\u201d");
      return sub(w(lang, a.min ? "act.mixMin" : "act.mix"), { name: mxn, n: a.min || 0 });
    }
    if (a.a === "focus") {
      if (a.mode === "off") return w(lang, "act.focusOff");
      var mname = focusName(a.mode);
      return sub(w(lang, a.min ? "act.focusMin" : "act.focus"), { mode: mname, n: a.min || 0 });
    }
    if (OUT[a.a]) return sub(w(lang, "act." + a.a), { host: hostOf(a.url) });
    if (a.a === "routine") return sub(w(lang, "act.routine"), { name: a.name || a.r });
    return a.a === "notify" ? "" : w(lang, "act." + a.a);
  }
  // The notice for one run → { title, body }.
  function notice(rule, at, lang, appName, said) {
    var parts = [], rest = [];
    rule["do"].forEach(function (a) {
      if (a.a === "notify") parts.push(fill(a.text, at, lang, said));
      else if (OUT[a.a] || LOCAL[a.a] || SELF[a.a] || TIDY[a.a]) parts.push(actText(a, lang, appName));
      else rest.push(actText(a, lang, appName));
    });
    if (rest.length) parts.push(sub(w(lang, "notice.tap"), { what: rest.join(", ") }));
    return { title: rule.name || whenText(rule.when, lang), body: parts.join("\n").slice(0, 500) };
  }
  // BR-EV-2 invoices.overdue: the issued documents that still owe and
  // are 1..OVERDUE_DAYS days past their due date on `day` (a document
  // overdue for longer gave its signal then, or happened while orOS was
  // closed: an honest limit, so a new rule does not flood the bell with
  // old debts). IC = invoices/core.js (OrosInvoicesCore), data = its
  // slice. → [{ key, num, party, bal, cur, late }] (key
  // invoices:<doc>:over:<due>, the same on every device).
  function overdueList(IC, data, day) {
    if (!IC || !data || !Array.isArray(data.docs)) return [];
    var out = [];
    IC.live(data.docs).forEach(function (d) {
      try {
        if (!d || !d.due || IC.status(data, d, day) !== "overdue") return;
        var late = IC.lateDays(d, day);
        if (late < 1 || late > OVERDUE_DAYS) return;
        out.push({ key: "invoices:" + d.id + ":over:" + d.due, num: String(d.num || ""), party: IC.partyName(data, d) || "",
                   bal: IC.balance(data, d), cur: typeof d.cur === "string" ? d.cur : "EUR", late: late });
      } catch (e) {}
    });
    return out;
  }
  // Β7: when a To-Do task was made, from its id (todo.js uid():
  // Date.now() in base 36, then 5 random characters). 0 = unknown.
  function todoMade(id, now) {
    if (typeof id !== "string" || !/^[0-9a-z]{13,14}$/.test(id)) return 0;
    var t = parseInt(id.slice(0, id.length - 5), 36);
    return isFinite(t) && t >= 1577836800000 && t <= now + 86400000 ? t : 0;   // 2020-01-01 .. tomorrow
  }
  // Open tasks at least one day old → [{ key, text, n }], oldest first,
  // at most OPEN_SIG_MAX. Deleted lists/tasks (tombstones) and done or
  // repeating tasks are left out.
  function todoOpenList(data, now) {
    if (!data || !Array.isArray(data.lists)) return [];
    var dead = data.deleted && typeof data.deleted === "object" ? data.deleted : {}, out = [];
    data.lists.forEach(function (l) {
      if (!l || typeof l !== "object" || l.deleted || (typeof l.id === "string" && dead[l.id] !== undefined)) return;
      (Array.isArray(l.items) ? l.items : []).forEach(function (it) {
        if (!it || typeof it !== "object" || it.done || it.deleted || it.recurrence || dead[it.id] !== undefined) return;
        var made = todoMade(it.id, now);
        if (!made) return;
        var n = Math.floor((now - made) / 86400000);
        if (n < 1) return;
        out.push({ key: "todoopen:" + it.id, text: line(String(l.name || "") + " \u00b7 " + String(it.text || ""), 200), n: n, made: made });
      });
    });
    out.sort(function (a, b) { return a.made - b.made; });
    return out.slice(0, OPEN_SIG_MAX).map(function (x) { return { key: x.key, text: x.text, n: x.n }; });
  }
  // ---------- B4: Mail ----------
  // Codes and passwords a message names are masked (as gate.js mailMask).
  function mailMask(t) {
    return String(t || "")
      .replace(/((?:verification|security|sign[- ]?in|login|one[- ]time|confirmation|access|auth\w*)\s+code|passcode|\bOTP\b|\bPIN\b|κωδικ[όο]ς(?:\s+επαλήθευσης|\s+πρόσβασης|\s+μιας\s+χρήσης)?|code)(\W{0,6}(?:is|είναι|ist|lautet)?\W{0,6})([A-Za-z0-9-]{4,10})\b/gi,
               function (m, w, sep, code) { return /\d/.test(code) ? w + sep + "\u2022\u2022\u2022\u2022" : m; })
      .replace(/(password|passwort|κωδικ[όο]ς\s+πρόσβασης|συνθηματικ[όο])(\s*[:=]\s*)(\S{3,64})/gi, function (m, w, sep) { return w + sep + "\u2022\u2022\u2022\u2022"; });
  }
  // who = { name, addr } or a string → "Name <addr> · subject" (≤ 200)
  function mailText(who, subj) {
    var w = "";
    if (who && typeof who === "object") {
      var nm = line(who.name, 120), ad = line(who.addr, 200);
      w = nm && ad ? nm + " <" + ad + ">" : nm || ad;
    } else w = line(who, 200);
    return line(mailMask([w, line(subj, 300)].filter(Boolean).join(" \u00b7 ")), 200);
  }
  var MID_RE = /^<[^<>\s]{1,250}>$/;
  function awaitClean(o) {
    var out = {};
    if (!o || typeof o !== "object") return out;
    Object.keys(o).forEach(function (k) {
      var e = o[k];
      if (!MID_RE.test(k) || !e || typeof e !== "object" || !ms(e.at)) return;
      out[k] = { at: ms(e.at), to: line(e.to, 200), subj: line(e.subj, 300), r: e.r === 1 ? 1 : 0 };
    });
    return out;
  }
  // A message this device sent: mid "<…>", to = "Name <addr>" of the first
  // recipient. Older than AWAIT_DAYS and over AWAIT_MAX (oldest) go.
  function awaitAdd(o, mid, to, subj, now) {
    var d = awaitClean(o);
    if (!MID_RE.test(String(mid || ""))) return d;
    d[mid] = { at: now, to: line(to, 200), subj: line(subj, 300), r: 0 };
    return awaitTrim(d, now);
  }
  function awaitTrim(d, now) {
    var ks = Object.keys(d).filter(function (k) { if (now - d[k].at > AWAIT_DAYS * 86400000) { delete d[k]; return false; } return true; });
    ks.sort(function (a, b) { return d[a].at - d[b].at; });
    while (ks.length > AWAIT_MAX) delete d[ks.shift()];
    return d;
  }
  // An incoming message: its In-Reply-To and References name the sent
  // messages it answers. → { d, hit } (hit = something was marked).
  function awaitReply(o, irt, refs) {
    var d = awaitClean(o), hit = false;
    ((String(irt || "") + " " + String(refs || "")).match(/<[^<>\s]{1,250}>/g) || []).forEach(function (m) {
      if (d[m] && !d[m].r) { d[m].r = 1; hit = true; }
    });
    return { d: d, hit: hit };
  }
  // Sent messages still without a reply, a day old or more.
  function noReplyList(o, now) {
    var d = awaitClean(o);
    return Object.keys(d).filter(function (k) { return !d[k].r && now - d[k].at <= AWAIT_DAYS * 86400000; }).map(function (k) {
      return { key: "noreply:" + k.slice(0, 180), text: mailText(d[k].to, d[k].subj), n: Math.floor((now - d[k].at) / 86400000) };
    }).filter(function (x) { return x.n >= 1; });
  }
  function pending(rule) {
    return (rule && rule["do"] || []).filter(function (a) { return a.a !== "notify" && !OUT[a.a] && !LOCAL[a.a] && !SELF[a.a] && !TIDY[a.a]; });
  }

  // ---------- Ready-made rules (templates) ----------
  // Texts come from STRINGS ("@key"), so every language gets them (R15).
  var TEMPLATES = [
    { id: "week-plan", when: { t: "day", at: "08:30", wd: [1] },
      "do": [{ a: "notify", text: "@tpl.week-plan.text" }, { a: "open", app: "today" }] },
    { id: "evening", when: { t: "day", at: "21:30", wd: [] },
      "do": [{ a: "notify", text: "@tpl.evening.text" }, { a: "open", app: "diary" }] },
    { id: "bills", when: { t: "month", at: "09:00", md: 1 },
      "do": [{ a: "todo", newList: "@tpl.bills.list", items: "@tpl.bills.items" }] },
    { id: "weekend-shop", when: { t: "day", at: "10:00", wd: [6] },
      "do": [{ a: "notify", text: "@tpl.weekend-shop.text" }, { a: "open", app: "meals" }] },
    { id: "friday-hours", when: { t: "day", at: "17:00", wd: [5] },
      "do": [{ a: "notify", text: "@tpl.friday-hours.text" }, { a: "open", app: "timesheet" }] },
    { id: "backup", when: { t: "month", at: "19:00", md: -1 },
      "do": [{ a: "notify", text: "@tpl.backup.text" }, { a: "open", app: "settings" }] },
    { id: "morning", when: { t: "day", at: "08:00", wd: [1, 2, 3, 4, 5] }, "do": [{ a: "open", app: "today" }] },
    { id: "focus", when: { t: "day", at: "10:00", wd: [1, 2, 3, 4, 5] },
      "do": [{ a: "timer", min: 50, label: "@tpl.focus.label" }] },
    { id: "weekly-review", when: { t: "day", at: "18:00", wd: [0] },
      "do": [{ a: "note", title: "@tpl.weekly-review.title", text: "@tpl.weekly-review.text" }] },
    { id: "open-today", when: { t: "open" }, "do": [{ a: "open", app: "today" }] },
    // wave A2: rules that follow what happens
    { id: "mail-todo", when: { t: "notice", app: "mail", word: "@tpl.mail-todo.word" },
      "do": [{ a: "todo", items: "@tpl.mail-todo.item" }] },
    // DOCS-1 W3: Files' reminder that a document expires (ns "files")
    { id: "feeds-todo", when: { t: "event", ev: "feeds.new", word: "@tpl.feeds-todo.word" },
      "do": [{ a: "todo", items: "@tpl.feeds-todo.item" }] },
    { id: "doc-renew", when: { t: "notice", app: "files", word: "@tpl.doc-renew.word" },
      "do": [{ a: "todo", items: "@tpl.doc-renew.item" }] },
    // DOCS-ASK E4: Files' reminder of the last day to give notice
    { id: "doc-notice", when: { t: "notice", app: "files", word: "@tpl.doc-notice.word" },
      "do": [{ a: "todo", items: "@tpl.doc-notice.item" }] },
    { id: "habit-cheer", when: { t: "event", ev: "habits.done" }, "do": [{ a: "notify", text: "@tpl.habit-cheer.text" }] },
    { id: "workout-log", when: { t: "event", ev: "fitness.done" },
      "do": [{ a: "notify", text: "@tpl.workout-log.text" }, { a: "open", app: "water" }] },
    { id: "water-goal", when: { t: "event", ev: "water.goal" }, "do": [{ a: "notify", text: "@tpl.water-goal.text" }] },
    // item 25: folders orOS Bridge watches
    { id: "scan-in", when: { t: "event", ev: "bridge.pdf" },
      "do": [{ a: "notify", text: "@tpl.scan-in.text" }, { a: "file", to: "scanpdf" }] },
    { id: "photo-in", when: { t: "event", ev: "bridge.photo" },
      "do": [{ a: "notify", text: "@tpl.photo-in.text" }, { a: "file", to: "files" }] },
    // SB2: the smart top bar's little automations
    { id: "meeting-quiet", when: { t: "event", ev: "event.soon", min: 5 },
      "do": [{ a: "pause" }, { a: "notify", text: "@tpl.meeting-quiet.text" }] },
    { id: "sales-goal", when: { t: "event", ev: "goal.sales", amount: 50000 },
      "do": [{ a: "sound" }, { a: "notify", text: "@tpl.sales-goal.text" }] },
    // BR-EV-2: more apps, and the Kanban / CRM / Base tap steps
    { id: "form-answer", when: { t: "event", ev: "forms.answer" }, "do": [{ a: "notify", text: "@tpl.form-answer.text" }] },
    { id: "invoice-paid", when: { t: "event", ev: "invoices.paid" },
      "do": [{ a: "notify", text: "@tpl.invoice-paid.text" }, { a: "crm", k: "note", text: "@tpl.invoice-paid.text" }] },
    { id: "invoice-overdue", when: { t: "event", ev: "invoices.overdue" }, "do": [{ a: "todo", items: "@tpl.invoice-overdue.item" }] },
    { id: "stock-low", when: { t: "event", ev: "stock.low" }, "do": [{ a: "todo", items: "@tpl.stock-low.item" }] },
    { id: "card-done", when: { t: "event", ev: "kanban.done" }, "do": [{ a: "sound" }, { a: "notify", text: "@tpl.card-done.text" }] },
    { id: "signed-in", when: { t: "event", ev: "scanpdf.signed" },
      "do": [{ a: "notify", text: "@tpl.signed-in.text" }, { a: "card", title: "@tpl.signed-in.text" }] },
    { id: "transfer-in", when: { t: "event", ev: "transfer.received" },
      "do": [{ a: "notify", text: "@tpl.transfer-in.text" }, { a: "open", app: "files" }] },
    // NOTIF-TASK K2 (Chris 2026-12-27): every app's reminders and events
    // can become tasks; the step "task" goes where tasks go (dest).
    { id: "ahead-task", when: { t: "event", ev: "event.ahead", days: 3 }, "do": [{ a: "task", text: "@tpl.ahead-task.item" }] },
    { id: "noreply-task", when: { t: "event", ev: "mail.noreply", days: 3 }, "do": [{ a: "task", text: "@tpl.noreply-task.item" }] },
    { id: "mailatt-task", when: { t: "event", ev: "mail.in", att: true }, "do": [{ a: "task", text: "@tpl.mailatt-task.item" }] },
    { id: "form-task", when: { t: "event", ev: "forms.answer" }, "do": [{ a: "task", text: "@tpl.form-task.item" }] },
    { id: "signed-task", when: { t: "event", ev: "scanpdf.signed" }, "do": [{ a: "task", text: "@tpl.signed-task.item" }] },
    { id: "transfer-task", when: { t: "event", ev: "transfer.received" }, "do": [{ a: "task", text: "@tpl.transfer-task.item" }] },
    { id: "conflict-task", when: { t: "event", ev: "sync.conflict" }, "do": [{ a: "task", text: "@tpl.conflict-task.item" }] },
    { id: "claude-run-task", when: { t: "event", ev: "claude.run" }, "do": [{ a: "task", text: "@tpl.claude-run-task.item" }] },
    { id: "claude-task", when: { t: "notice", app: "programs", word: "Claude" }, "do": [{ a: "task", text: "{text}" }] },
    // K3: every app that posts reminders has a task rule (personal apps
    // aside: Health, Diary, Baby, Habits, Water, Together, Mood).
    { id: "chores-task", when: { t: "notice", app: "chores" }, "do": [{ a: "task", text: "{text}" }] },
    { id: "contacts-task", when: { t: "notice", app: "contacts" }, "do": [{ a: "task", text: "@tpl.contacts-task.item" }] },
    { id: "meals-task", when: { t: "notice", app: "meals" }, "do": [{ a: "task", text: "@tpl.meals-task.item" }] },
    { id: "shop-task", when: { t: "notice", app: "shop" }, "do": [{ a: "task", text: "@tpl.shop-task.item" }] },
    { id: "shelf-task", when: { t: "notice", app: "shelf" }, "do": [{ a: "task", text: "{text}" }] },
    { id: "flashcards-task", when: { t: "notice", app: "flashcards" }, "do": [{ a: "task", text: "{text}" }] },
    { id: "timesheet-task", when: { t: "notice", app: "timesheet" }, "do": [{ a: "task", text: "{text}" }] },
    { id: "garage-task", when: { t: "notice", app: "garage" }, "do": [{ a: "task", text: "{text}" }] },
    { id: "petcare-task", when: { t: "notice", app: "petcare" }, "do": [{ a: "task", text: "{text}" }] },
    { id: "plants-task", when: { t: "notice", app: "plants" }, "do": [{ a: "task", text: "{text}" }] },
    { id: "household-task", when: { t: "notice", app: "household" }, "do": [{ a: "task", text: "{text}" }] },
    { id: "crm-task", when: { t: "notice", app: "crm" }, "do": [{ a: "task", text: "{text}" }] },
    { id: "travel-task", when: { t: "notice", app: "travel" }, "do": [{ a: "task", text: "{text}" }] },
    { id: "budget-task", when: { t: "notice", app: "budget" }, "do": [{ a: "task", text: "{text}" }] },
    { id: "storage-task", when: { t: "notice", app: "storage" }, "do": [{ a: "task", text: "{text}" }] },
    // FILES-1 (Chris 2026-12-25): the seven file jobs, carried out by orOS
    // Bridge; ready-made and OFF until the person turns one on. Folder
    // names work on every computer (Windows keeps "Downloads" in Greek too).
    { id: "sort-downloads", files: true, when: { t: "event", ev: "bridge.file", dir: "Downloads|Λήψεις" },   // i18n-inline-ok: system folder names
      "do": [{ a: "move", dir: "", sub: "{kind}", top: true }] },
    { id: "sort-desktop", files: true, when: { t: "event", ev: "bridge.file", dir: "Desktop|Επιφάνεια εργασίας" },   // i18n-inline-ok: system folder names
      "do": [{ a: "move", dir: "", sub: "{kind}", top: true }] },
    { id: "receipts", files: true, when: { t: "event", ev: "bridge.pdf", dir: "Downloads|Λήψεις" },   // i18n-inline-ok: system folder names
      "do": [{ a: "move", dir: "Documents|Έγγραφα", sub: "{invoices}/{yyyy}-{mm}", words: "@tpl.receipts.words", top: true }] },   // i18n-inline-ok: system folder names
    { id: "archive-old", files: true, when: { t: "day", at: "03:30", wd: [] },
      "do": [{ a: "archive", dir: "Downloads|Λήψεις", days: 90, depth: 1, sub: "{archive}/{yyyy}/{from}" }] },   // i18n-inline-ok: system folder names
    { id: "checksum", files: true, when: { t: "event", ev: "bridge.file", dir: "Downloads|Λήψεις", word: ".sha256" },   // i18n-inline-ok: system folder names
      "do": [{ a: "verify" }] },
    { id: "screenshots", files: true, when: { t: "event", ev: "bridge.photo", dir: "Screenshots|Στιγμιότυπα οθόνης" },   // i18n-inline-ok: system folder names
      "do": [{ a: "move", dir: "", sub: "{yyyy}-{mm}", top: true }] },
    { id: "renders", files: true, when: { t: "event", ev: "bridge.file" },
      "do": [{ a: "move", copy: true, dir: "Music|Μουσική", sub: "{renders}", kinds: ["audio"] }] }   // i18n-inline-ok: system folder names
  ];
  function pick(v, lang, k) {
    if (typeof v !== "string" || v.charAt(0) !== "@") return v;
    var s = w(lang, v.slice(1));
    return k === "items" || k === "words" ? s.split("\n") : s;
  }
  // A template in one language, ready for put() (no id: put gives one).
  function fromTemplate(id, lang) {
    var tp = null;
    TEMPLATES.forEach(function (x) { if (x.id === id) tp = x; });
    if (!tp) return null;
    var r = { name: w(lang, "tpl." + id), on: !tp.files, when: JSON.parse(JSON.stringify(tp.when)) };   // FILES-1: file rules start off
    if (r.when.word) r.when.word = pick(r.when.word, lang, "word");
    r["do"] = tp["do"].map(function (a) {
      var o = {};
      Object.keys(a).forEach(function (k) { o[k] = pick(a[k], lang, k); });
      if (TIDY[o.a] && o.a !== "verify" && lang === "el") o.lang = "el";   // FILES-1: folder names in the person's language
      return o;
    });
    return r;
  }
  function templates(lang) {
    return TEMPLATES.map(function (tp) { return { id: tp.id, name: w(lang, "tpl." + tp.id), files: !!tp.files, tasks: /-task$/.test(tp.id), rule: fromTemplate(tp.id, lang) }; });
  }
  function from(lang) { return w(lang, "from"); }
  // FIRST-STEPS (AUTO-START, Chris 2026-12-24): three ready-made rules,
  // OFF, that a new person finds in the list, to see how a rule reads
  // and then turn on, change or delete. One per kind of "When": a time,
  // a notice from an app, something that happens in an app.
  // Sync: fixed ids and m = 1, so the same three on every device merge
  // into one each, and any real edit (m = now) or delete (tomb >= 1)
  // beats them: a device that has not synced yet never brings back a
  // starter the person deleted or changed elsewhere. Only a list that
  // has never held a rule (no rules, no tombs) gets them.
  var STARTERS = ["morning", "mail-todo", "invoice-overdue"];
  var STARTER_PREFIX = "starter-";
  function seedStarters(d, lang) {
    var out = normalize(d);
    if (out.rules.length || Object.keys(out.tombs).length) return out;
    STARTERS.forEach(function (id) {
      var r = fromTemplate(id, lang);
      if (!r) return;
      r.id = STARTER_PREFIX + id; r.m = 1; r.on = false;
      out.rules.push(r);
    });
    return normalize(out);
  }
  // A starter the person has not touched yet (still m = 1).
  function isStarter(r) { return !!r && typeof r.id === "string" && r.id.indexOf(STARTER_PREFIX) === 0 && r.m === 1; }

  var API = {
    AHEAD_MAX: AHEAD_MAX, AHEAD_DEF: AHEAD_DEF, word: function (lang, k) { return w(lang, k); },
    VER: VER, MAX_RULES: MAX_RULES, MAX_ACTIONS: MAX_ACTIONS, ACTIONS: ACTIONS.slice(), WHEN: WHEN.slice(),
    CATCH_UP_MS: CATCH_UP_MS, ID_RE: ID_RE, BLOCKED_APPS: BLOCKED_APPS,
    empty: empty, normalize: normalize, merge: merge, serialize: serialize,
    cleanRule: cleanRule, cleanAction: cleanAction, cleanWhen: cleanWhen,
    put: put, remove: remove, setOn: setOn, find: find,
    DEST_TO: DEST_TO, cleanDest: cleanDest, destOf: destOf, taskStep: taskStep, setDest: setDest,
    lastAt: lastAt, nextAt: nextAt, due: due, fill: fill, call: call, needs: needs, runnable: runnable,
    whenText: whenText, actText: actText, notice: notice, pending: pending,
    OUT: OUT, cleanUrl: cleanUrl, hostOf: hostOf, outbound: outbound, outSteps: outSteps,
    LOCAL: LOCAL, MIX_MAX_MIN: MIX_MAX_MIN, SELF: SELF, GOALS: GOALS, SOON_MIN: SOON_MIN, SOON_MAX: SOON_MAX, amountText: amountText,
    EVENTS: EVENTS.slice(), EVENT_APP: EVENT_APP, bridgeEvent: bridgeEvent, inDir: inDir, FILE_TO: FILE_TO.slice(), FILE_ACTS: FILE_ACTS, cleanIf: cleanIf, inWindow: inWindow, matches: matches, fold: fold,
    templates: templates, fromTemplate: fromTemplate, seedStarters: seedStarters, isStarter: isStarter, STARTERS: STARTERS.slice(), ymdOf: ymdOf, from: from, STRINGS: STRINGS,
    TIDY: TIDY, KINDS: KINDS.slice(), kindOf: kindOf, cleanSub: cleanSub, dirSpec: dirSpec, pickDir: pickDir, fits: fits, destSub: destSub,
    tidyRank: tidyRank, quiet: quiet, dirShown: dirShown, subShown: subShown, ARCHIVE_RUN: ARCHIVE_RUN, ARCHIVE_DEF: ARCHIVE_DEF,
    CRM_KINDS: CRM_KINDS.slice(), OVERDUE_DAYS: OVERDUE_DAYS, overdueList: overdueList, validYmd: validYmd, mailMask: mailMask, mailText: mailText, awaitAdd: awaitAdd, awaitReply: awaitReply,
    noReplyList: noReplyList, AWAIT_KEY: AWAIT_KEY, WAIT_MAX: WAIT_MAX, WAIT_DEF: WAIT_DEF, dueItem: dueItem, todoMade: todoMade, todoOpenList: todoOpenList, OPEN_MAX: OPEN_MAX, OPEN_DEF: OPEN_DEF, FOCUS_MAX_MIN: FOCUS_MAX_MIN, cardKinds: cardKinds, CARDS_MAX: CARDS_MAX
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  if (root) root.OrosAutoCore = API;
})(typeof window !== "undefined" ? window : globalThis);
