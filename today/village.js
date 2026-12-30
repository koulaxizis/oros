// ============================================================
// orOS Πίνακας — the Village rows (BR-TODAY-88, OrosTodayVillage v1.1.0)
// ------------------------------------------------------------
// Chris 2026-12-23 «Ναι σε όλα» to the Dashboard column of «Το Χωριό ως
// παιχνίδι της ζωής σου» (rows Λ5–Λ28 marked «το χτίζει το orOS», Λ16
// left to its own thread): the Dashboard shows the same rows as the
// Village, from the same data, so both views say the same thing.
//   - Office files (central office contract v1, Claude/Κοινό/shared/
//     office/CONTRACT-v1.md, owned by Koulaxizis): one small JSON file
//     per project in a folder of Files (default
//     "Claude/Κοινό/shared/office"), read through the shell's orosFS,
//     at most every 5 minutes. Rows: Λ5 listening corner (waiting kind
//     listen / see), Λ7 device bench (kind device / test), Λ11 today's
//     post (announce), Λ15 press clipping (press), Λ17 releases
//     (released, 7 days, site version warning), Λ19 roads (milestones),
//     Λ20 pull requests (prs), Λ21 shop gate (shop). Every row says when
//     its file was written or its value checked, because an old «all
//     well» misleads; a file older than 8 days says so.
//   - Λ6 test note: one line from a listening or bench row goes to that
//     project's inbox (orosGate.note: a keyed append, only once this
//     device's copy is as the cloud has it); never an approval. A note
//     that cannot go yet waits here (device-local "oros-today-notes")
//     and is sent on a later read.
//   - Routines (AI-1 / CR-1, Chris 2026-12-27 «να είναι πλήρως
//     ισότιμα»): Claude's routines from their run files (Claude/Κοινό/
//     routines/runs/<project>/<slug>.json, read and paused / asked
//     again through automations/claude.js, the same code Automations
//     uses) and the office files' routines[] of projects with no run
//     files. Problems first; pause and «once more» write only
//     control.json, as in Automations.
//   - orOS's own apps through the shell (today/host.js): Λ8 Gate
//     approvals (orosGate.waiting), Λ9 next live job (Calendar),
//     Λ22 next break (Screen time › Breaks), Λ24 the fridge (Sticky
//     Notes), Λ25 the week's hourglass (Timesheet), Λ26 notice boards
//     (Kanban), Λ28 ready material (Files, the office folder's
//     parent).
// Read only, except the note (the owner's own press). No customer
// names and no amounts (the contract keeps them out of office files;
// nothing here adds any). Under Sensitive work the titles stay out.
// Plain text only (textContent); links https only, opened with
// noopener. EN + EL.
// The pure part (module.exports in node) is tested in
// tests/today-village.test.js.
// ============================================================
(function (root) {
  "use strict";

  // ---------- 1. Pure part ----------
  var VERSION = "1.1.0";
  var FOLDER = "Claude/Κοινό/shared/office";
  var FILE_MAX = 64 * 1024, FILES_MAX = 40, READ_EVERY_MS = 5 * 60000;
  var OLD_FILE_MS = 8 * 86400000;            // the contract: written at least every 7 days
  var KINDS = ["decide", "test", "paste", "sign-in", "publish", "send", "reply", "review", "pc", "listen", "see", "device"];
  var PR_STATES = ["review", "ci-red", "queue"];
  // GL-ROLES-1 (CONTRACT-v1, 2026-12-27): the 22 fixed role ids of the Γλαρόλυκοι wing.
  var GL_ROLES = ["agorakritos", "angelos", "apellis", "archimidis", "argos", "aristarchos", "atlas", "efkleidis", "icho", "ifaistos", "iris",
                  "kalliopi", "kleio", "mnimosyni", "nestor", "odysseas", "pinelopi", "prometheus", "talos", "thalis", "themis", "xenia"];
  var PRESS_KINDS = ["review", "interview", "mention", "listing", "radio", "tv"];
  var ROUTINE_RES = ["ok", "issues", "failed", "skipped"];
  var SLUG_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
  var YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var CTRL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g;
  var MEDIA = { mp3: "a", wav: "a", flac: "a", ogg: "a", opus: "a", m4a: "a", aiff: "a", aif: "a",
                mp4: "v", mov: "v", webm: "v", mkv: "v",
                png: "i", jpg: "i", jpeg: "i", webp: "i", avif: "i", tif: "i", tiff: "i",
                glb: "3", gltf: "3", obj: "3", stl: "3", blend: "3",
                zip: "z", orosstudio: "m", mid: "m", midi: "m" };

  function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function plain(v, n) {
    if (typeof v !== "string") return "";
    var s = v.replace(CTRL_RE, " ").replace(/\s+/g, " ").trim(), cp = Array.from(s);
    return cp.length > n ? cp.slice(0, n - 1).join("") + "…" : s;
  }
  function https(v) {
    if (typeof v !== "string" || v.length > 500 || /[\u0000-\u0020]/.test(v)) return "";
    try { var u = new URL(v); return u.protocol === "https:" && !u.username && !u.password ? u.href : ""; } catch (e) { return ""; }
  }
  function ymd(v) {
    if (typeof v !== "string") return "";
    var m = YMD_RE.exec(v.slice(0, 10));
    if (!m) return "";
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? v.slice(0, 10) : "";
  }
  // An ISO date-time (with its offset) → ms, or 0.
  function when(v) {
    if (typeof v !== "string" || v.length > 40 || !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2}))?$/.test(v)) return 0;
    var t = Date.parse(v.length === 10 ? v + "T12:00:00Z" : v);
    return isFinite(t) ? t : 0;
  }
  function bool(v) { return v === true; }
  var WINGS = ["software", "clients", "sound", "personal", "publishing"];
  var RESULTS = ["ok", "issues", "failed", "skipped"];
  var WHO = ["client", "host", "printer", "author", "partner", "shop", "authority", "other"];
  var READY = ["publish", "send", "upload", "merge", "release"];
  var STAGES = ["idea", "testing", "public", "paused"];
  function slugOf(v) { return typeof v === "string" && SLUG_RE.test(v) ? v : ""; }
  function list(v, max) { return Array.isArray(v) ? v.slice(0, max).filter(isObj) : []; }
  // Π68: the thread an item opens. thread_url; a link that names a
  // thread or a session; chan + thread; session; the plain link last.
  function threadLink(x, chan) {
    var u = https(x.thread_url);
    if (u) return u;
    var l = https(x.link);
    if (l && /[?&]thread=cmsg_|\/session_/.test(l)) return l;
    var th = typeof x.thread === "string" && /^cmsg_[A-Za-z0-9]{8,80}$/.test(x.thread) ? x.thread : "";
    if (chan && th) return "https://claude.ai/code/project/" + chan + "?thread=" + th;
    var se = typeof x.session === "string" && /^session_[A-Za-z0-9]{8,80}$/.test(x.session) ? x.session : "";
    if (se) return "https://claude.ai/code/" + se;
    return l;
  }
  // OPEN-1 (CONTRACT-v1 «Open targets», 2026-12-27): where a click on an
  // item leads. Every key is checked here; a key that fails is dropped
  // and the item stays. `web` is checked again against the person's
  // connected sites when it is clicked (webOk). → { claude?, oros?,
  // web?, file?, label? } or null.
  var OPEN_APPS = ["files", "notes", "todo", "calendar", "kanban", "budget", "stock", "shop", "publish", "newsletter", "mail", "contacts",
                   "automations", "today", "reader", "layout", "studio"];
  var BAD_Q = /^(token|key|secret|sig|code|password|auth|nonce|email)$/i;
  function claudeUrl(v) { var u = https(v); return u && /^https:\/\/claude\.ai\/code(\/|$|\?)/.test(u) ? u : ""; }
  function webUrl(v) {
    var u = https(v);
    if (!u) return "";
    var x = new URL(u), bad = false;
    x.searchParams.forEach(function (val, k) { if (BAD_Q.test(k)) bad = true; });
    if (bad || /[^\s@\/]+@[^\s@\/]+\.[a-z]{2,}/i.test(decodeURIComponent(x.pathname + x.search))) return "";
    return u;
  }
  function openOf(x, link) {
    var o = isObj(x) && isObj(x.open) ? x.open : {}, out = {};
    var c = claudeUrl(o.claude) || claudeUrl(link);
    if (c) out.claude = c;
    if (isObj(o.oros) && OPEN_APPS.indexOf(o.oros.app) >= 0) { out.oros = { app: o.oros.app, ref: plain(o.oros.ref, 120) }; var ot = plain(o.oros.title, 120); if (ot) out.oros.title = ot; }
    var w = webUrl(o.web);
    if (w) out.web = w;
    var f = typeof o.file === "string" ? o.file : "";
    if (/^Claude\//.test(f) && f.length <= 300 && !/(^|\/)\.\.?(\/|$)/.test(f) && !CTRL_RE.test(f)) out.file = f;
    var lb = plain(o.label, 40);
    if (lb && (out.claude || out.oros || out.web || out.file)) out.label = lb;
    // a plain link that is not a Claude one is still somewhere to go
    if (!out.web && !out.claude) { var l = webUrl(link); if (l) out.web = l; }
    return out.claude || out.oros || out.web || out.file ? out : null;
  }
  // A web target opens only on a host the person knows: their connected
  // sites, github.com, claude.ai, or «Δικά μου sites».
  function webOk(u, hosts) {
    var h;
    try { h = new URL(u).hostname.toLowerCase(); } catch (e) { return false; }
    if (h === "github.com" || h === "claude.ai") return true;
    return (hosts || []).some(function (k) { k = String(k || "").toLowerCase().replace(/^www\./, ""); return k && (h === k || h === "www." + k); });
  }
  // The order the menu shows them: the label's target first (the most
  // exact one the file gave: web, oros, file, then claude), then claude,
  // oros, web, file.
  function openOrder(op) {
    if (!op) return [];
    var ks = ["claude", "oros", "web", "file"].filter(function (k) { return op[k]; });
    if (op.label) {
      var first = ["web", "oros", "file", "claude"].filter(function (k) { return op[k]; })[0];
      ks = [first].concat(ks.filter(function (k) { return k !== first; }));
    }
    return ks;
  }
  // One office file's text → a clean office, or null.
  function parse(text, file) {
    var o;
    if (typeof text !== "string" || !text || text.length > FILE_MAX) return null;
    try { o = JSON.parse(text); } catch (e) { return null; }
    if (!isObj(o) || o.version !== 1 || typeof o.project !== "string" || !SLUG_RE.test(o.project)) return null;
    var chan = typeof o.chan === "string" && /^chan_[A-Za-z0-9]{8,80}$/.test(o.chan) ? o.chan : "";
    var out = { p: o.project, name: plain(o.name, 40) || o.project, file: plain(file || "", 80), updated: when(o.updated), chan: chan };
    out.waiting = list(o.waiting, 20).map(function (x) {
      return { title: plain(x.title, 120), since: ymd(x.since), kind: KINDS.indexOf(x.kind) >= 0 ? x.kind : "",
               minutes: typeof x.minutes === "number" && x.minutes > 0 && x.minutes < 10000 ? Math.round(x.minutes) : 0,
               blocks: plain(x.blocks, 120), deadline: ymd(x.deadline), last: bool(x.last_step), link: threadLink(x, chan),
               checked: when(x.checked), waitsOn: slugOf(x.waits_on), open: openOf(x, threadLink(x, chan)) };
    }).filter(function (x) { return x.title; });
    // The office overview and the one queue (today/office.js, PARITY
    // P1–P13, P27): the rest of the contract's lists, cleaned the same way.
    out.wing = WINGS.indexOf(o.wing) >= 0 ? o.wing : "";
    out.team = list(o.team, 5).map(function (x) { return { role: plain(x.role, 60), job: plain(x.job, 120) }; }).filter(function (x) { return x.role; });
    out.routines = list(o.routines, 30).map(function (x) {
      var r = plain(x.result, 10).toLowerCase();
      return { name: plain(x.name, 120), next: when(x.next), last: when(x.last), result: RESULTS.indexOf(r) >= 0 ? r : "",
               note: plain(x.note, 120), service: x.service === "it" || x.service === "acc" ? x.service : "", link: threadLink(x, chan), open: openOf(x, threadLink(x, chan)) };
    }).filter(function (x) { return x.name; });
    out.working = list(o.working, 10).map(function (x) {
      return { title: plain(x.title, 120), link: threadLink(x, chan), waitsOn: slugOf(x.waits_on), open: openOf(x, threadLink(x, chan)) };
    }).filter(function (x) { return x.title; });
    out.done = list(o.done, 10).map(function (x) { return { title: plain(x.title, 120), at: ymd(x.at), open: openOf(x, "") }; }).filter(function (x) { return x.title; });
    out.outside = list(o.outside, 20).map(function (x) {
      return { title: plain(x.title, 120), who: WHO.indexOf(x.who) >= 0 ? x.who : "other", asked: ymd(x.asked), follow: ymd(x.follow_up),
               deadline: ymd(x.deadline), draft: plain(x.draft, 600), link: threadLink(x, chan), checked: when(x.checked), open: openOf(x, threadLink(x, chan)) };
    }).filter(function (x) { return x.title; });
    out.ready = list(o.ready, 20).map(function (x) {
      return { title: plain(x.title, 120), since: ymd(x.since), kind: READY.indexOf(x.kind) >= 0 ? x.kind : "",
               minutes: typeof x.minutes === "number" && x.minutes > 0 && x.minutes < 10000 ? Math.round(x.minutes) : 0,
               link: threadLink(x, chan), checked: when(x.checked), open: openOf(x, threadLink(x, chan)) };
    }).filter(function (x) { return x.title; });
    out.products = list(o.products, 20).map(function (x) {
      return { name: plain(x.name, 60), stage: STAGES.indexOf(x.stage) >= 0 ? x.stage : "", next: plain(x.next, 120), link: https(x.link), open: openOf(x, x.link) };
    }).filter(function (x) { return x.name; });
    out.growth = isObj(o.growth) && /^\d{4}-\d{2}$/.test(o.growth.month || "") ? {
      month: o.growth.month, verdict: ["go", "wait", "stop"].indexOf(o.growth.verdict) >= 0 ? o.growth.verdict : "",
      next: (Array.isArray(o.growth.next) ? o.growth.next : []).slice(0, 3).map(function (n) { return plain(n, 120); }).filter(Boolean) } : null;
    out.released = list(o.released, 20).map(function (x) {
      return { name: plain(x.name, 60), version: plain(x.version, 30), date: ymd(x.date), link: https(x.link), site: plain(x.site_version, 30) };
    }).filter(function (x) { return x.name && x.version && x.date; });
    out.milestones = list(o.milestones, 40).map(function (x) {
      return { title: plain(x.title, 120), due: ymd(x.due), done: bool(x.done), blocks: bool(x.blocks) };
    }).filter(function (x) { return x.title; });
    out.prs = list(o.prs, 30).map(function (x) {
      return { title: plain(x.title, 120), link: https(x.link), state: PR_STATES.indexOf(x.state) >= 0 ? x.state : "" };
    }).filter(function (x) { return x.title && x.state; });
    if (isObj(o.shop)) {
      var w = o.shop.write_window;
      out.shop = { win: w === "open" || w === "closed" ? w : "", test: (Array.isArray(o.shop.test_plugins) ? o.shop.test_plugins : []).slice(0, 12).map(function (n) { return plain(n, 60); }).filter(Boolean),
                   checked: when(o.shop.checked) };
      if (!out.shop.win) out.shop = null;
    } else out.shop = null;
    out.announce = list(o.announce, 30).map(function (x) {
      var k = plain(x.kind, 30).toLowerCase(), tm = /^([01]\d|2[0-3]):[0-5]\d$/.test(x.time) ? x.time : "";
      return { date: ymd(x.date), title: plain(x.title, 120), kind: k, time: tm, link: https(x.link), done: x.done === true, open: openOf(x, x.link) };
    }).filter(function (x) { return x.date && x.title; });
    // routines (CONTRACT-v1): parsed above with the rest of the office lists (service kept for the IT and accounts rooms).
    // press (Λ15, CONTRACT-v1 «Press and Instagram»): [{ date, outlet,
    // kind, title, about, link, quote? }], newest first, at most 20.
    out.press = list(o.press, 20).map(function (x) {
      var k = plain(x.kind, 20).toLowerCase();
      return { title: plain(x.title, 120), outlet: plain(x.outlet, 60), date: ymd(x.date), link: https(x.link),
               kind: PRESS_KINDS.indexOf(k) >= 0 ? k : "", about: plain(x.about, 80), quote: plain(x.quote, 200) };
    }).filter(function (x) { return x.title && x.date; });
    // GL-ROLES-1: roles, office/glarolykoi.json only; fixed ids, each once.
    var seenRole = {};
    // ROLES-ANY-1 (CONTRACT-v1 2026-12-27): any office file may list roles;
    // office/glarolykoi.json keeps the 22 fixed ids, the others take ids
    // of [a-z0-9-]{2,32}, each once per file.
    var gl = o.project === "glarolykoi";
    out.roles = list(o.roles, 30).map(function (x) {
      var id = typeof x.id === "string" ? x.id : "", st = ["wait", "work", "done", "off"].indexOf(x.state) >= 0 ? x.state : "";
      if ((gl ? GL_ROLES.indexOf(id) < 0 : !/^[a-z0-9-]{2,32}$/.test(id)) || !st || seenRole[id]) return null;
      seenRole[id] = true;
      return { id: id, name: plain(x.name, 60) || id, state: st, kind: st === "wait" && KINDS.indexOf(x.kind) >= 0 ? x.kind : "",
               minutes: typeof x.minutes === "number" && x.minutes >= 1 && x.minutes <= 600 ? Math.round(x.minutes) : 0,
               deadline: ymd(x.deadline), thread: typeof x.thread === "string" && /^cmsg_[A-Za-z0-9]{8,80}$/.test(x.thread) ? x.thread : "",
               at: when(x.at), checked: when(x.checked), note: plain(x.note, 160),
               open: openOf(x, chan && x.thread && /^cmsg_[A-Za-z0-9]{8,80}$/.test(x.thread) ? "https://claude.ai/code/project/" + chan + "?thread=" + x.thread : "") };
    }).filter(Boolean);
    return out;
  }
  function dayDiff(a, b) {
    var x = YMD_RE.exec(a), y = YMD_RE.exec(b);
    if (!x || !y) return 0;
    return Math.round((Date.UTC(+y[1], +y[2] - 1, +y[3]) - Date.UTC(+x[1], +x[2] - 1, +x[3])) / 86400000);
  }
  function byName(a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; }
  // Λ5 / Λ7: what waits on the owner of these kinds, deadline first,
  // then the oldest.
  function waits(offices, kinds) {
    var out = [];
    offices.forEach(function (o) {
      o.waiting.forEach(function (x) {
        if (kinds.indexOf(x.kind) < 0) return;
        out.push({ p: o.p, name: o.name, updated: o.updated, title: x.title, kind: x.kind, since: x.since, deadline: x.deadline,
                   minutes: x.minutes, blocks: x.blocks, last: x.last, link: x.link });
      });
    });
    return out.sort(function (a, b) {
      if (a.deadline !== b.deadline) return !a.deadline ? 1 : !b.deadline ? -1 : a.deadline < b.deadline ? -1 : 1;
      if (a.since !== b.since) return !a.since ? 1 : !b.since ? -1 : a.since < b.since ? -1 : 1;
      return byName(a, b);
    });
  }
  // Λ17: releases of the last 7 days, newest first; a site that shows
  // another version is a warning.
  function releases(offices, today) {
    var out = [];
    offices.forEach(function (o) {
      o.released.forEach(function (x) {
        var age = dayDiff(x.date, today);
        if (age < 0 || age > 7) return;
        out.push({ p: o.p, name: o.name, updated: o.updated, what: x.name, version: x.version, date: x.date, link: x.link,
                   site: x.site, warn: !!x.site && x.site !== x.version });
      });
    });
    return out.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : byName(a, b); });
  }
  // Λ19: per project, the next milestone not done (the road's next
  // stop), how many are done, and the one that holds the road back.
  function roads(offices, today) {
    var out = [];
    offices.forEach(function (o) {
      if (!o.milestones.length) return;
      var open = o.milestones.filter(function (m) { return !m.done; }).sort(function (a, b) {
        return a.due === b.due ? 0 : !a.due ? 1 : !b.due ? -1 : a.due < b.due ? -1 : 1;
      });
      var next = open[0] || null, hold = open.filter(function (m) { return m.blocks; })[0] || null;
      out.push({ p: o.p, name: o.name, updated: o.updated, done: o.milestones.length - open.length, all: o.milestones.length,
                 next: next ? { title: next.title, due: next.due, late: !!next.due && next.due < today } : null,
                 hold: hold ? { title: hold.title, due: hold.due } : null });
    });
    return out.sort(function (a, b) {
      var x = a.next && a.next.due || "9999", y = b.next && b.next.due || "9999";
      return x < y ? -1 : x > y ? 1 : byName(a, b);
    });
  }
  // Λ20: pull requests that wait on the owner or have red CI.
  function prs(offices) {
    var out = [];
    offices.forEach(function (o) {
      o.prs.forEach(function (x) { out.push({ p: o.p, name: o.name, updated: o.updated, title: x.title, link: x.link, state: x.state }); });
    });
    var rank = { "ci-red": 0, review: 1, queue: 2 };
    return out.sort(function (a, b) { return rank[a.state] - rank[b.state] || byName(a, b); });
  }
  // Λ21: each shop's write window and plugins on test, with the check time.
  function shops(offices, now) {
    return offices.filter(function (o) { return o.shop; }).map(function (o) {
      var at = o.shop.checked || o.updated;
      return { p: o.p, name: o.name, win: o.shop.win, test: o.shop.test, checked: at, old: !at || now - at > 48 * 3600000 };
    }).sort(byName);
  }
  // Λ11: the public posts planned from today to `days` days on, the
  // Instagram ones first on each day.
  function posts(offices, today, days) {
    var out = [];
    offices.forEach(function (o) {
      o.announce.forEach(function (x) {
        var d = dayDiff(today, x.date);
        if (d < 0 || d > days) return;
        out.push({ p: o.p, name: o.name, updated: o.updated, date: x.date, time: x.time, title: x.title, kind: x.kind, link: x.link, done: x.done, insta: x.kind === "instagram" });
      });
    });
    return out.sort(function (a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : (b.insta - a.insta) || (a.time < b.time ? -1 : a.time > b.time ? 1 : 0) || byName(a, b);
    });
  }
  // Routines: Claude's run files (CR, the shared code in
  // automations/claude.js, passed in as cr) and the office files'
  // routines[] of every project that has no run file. state: failed |
  // late | issues (a run that found something for the owner) | asked |
  // paused | new | ok. Problems first, then by name.
  var R_RANK = { failed: 0, late: 1, issues: 2, asked: 3, paused: 4, "new": 5, ok: 6 };
  var R_LATE_MS = 6 * 3600000;
  function fold0(v) { return String(v || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
  function routines(offices, runs, ctl, now, cr) {
    var out = [], seen = {};
    (Array.isArray(runs) ? runs : []).forEach(function (r) {
      var st = cr ? cr.status(r, ctl, now) : (r.last ? "ok" : "new");
      if (st === "ok" && r.last && r.last.out === "findings") st = "issues";
      seen[fold0(r.project)] = true;
      out.push({ src: "cr", key: r.key, name: r.name, project: r.project, state: st, at: r.last ? r.last.at : 0, next: r.next,
                 out: r.last ? r.last.out : "", line: r.last ? r.last.line : "", report: r.last ? r.last.report : "", url: r.last ? r.last.url : "",
                 paused: !!(cr && cr.entry(ctl, r.key).p), asked: st === "asked" });
    });
    (Array.isArray(offices) ? offices : []).forEach(function (o) {
      if (seen[fold0(o.p)] || seen[fold0(o.name)]) return;
      (o.routines || []).forEach(function (x) {
        var st = !x.last && !x.result ? "new" : x.result === "failed" ? "failed" : x.result === "issues" ? "issues" :
          x.next && x.next + R_LATE_MS < now ? "late" : "ok";
        out.push({ src: "office", key: o.p + "/" + x.name, name: x.name, project: o.name, state: st, at: x.last, next: x.next,
                   out: x.result, line: x.note, report: "", url: x.link, updated: o.updated });
      });
    });
    return out.sort(function (a, b) {
      return R_RANK[a.state] - R_RANK[b.state] || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    });
  }
  // Λ15: the newest press items of the last 30 days, newest first.
  function press(offices, today) {
    var out = [];
    offices.forEach(function (o) {
      o.press.forEach(function (x) {
        var age = dayDiff(x.date, today);
        if (age < 0 || age > 30) return;
        out.push({ p: o.p, name: o.name, updated: o.updated, title: x.title, outlet: x.outlet, date: x.date, link: x.link, kind: x.kind, about: x.about, quote: x.quote });
      });
    });
    return out.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : byName(a, b); });
  }
  // Λ6: where a project's inbox is: the office folder ".../shared/office"
  // has the inbox folder ".../inbox" next to "shared"; a project's inbox
  // file is named after the project's name. "" when the folder has no
  // such place.
  function inboxPath(folder, name) {
    var f = String(folder || "").replace(/\/+$/, "");
    if (!/^Claude\/[^/]+\/shared\/office$/.test(f)) return "";
    var n = plain(name, 60);
    if (!n || /[\/\\]|^\.|\.\./.test(n)) return "";
    return f.replace(/\/shared\/office$/, "/inbox/") + n + ".md";
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  // Λ6: one note as an inbox entry (the shared inbox protocol: a
  // header with the id, «Status: NEW», the text; information only).
  function noteEntry(now, rnd, from, about, line, zone) {
    var d = new Date(now), stamp = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());
    var key = "oros-" + stamp + "-pinakas-note-" + String(rnd || "").replace(/[^a-z0-9]/g, "").slice(0, 8);
    var hm = d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
    // i18n-inline-ok: the shared inbox header names the Dashboard by its Greek name, as the other projects read it
    var text = "\n## " + hm + (zone ? " " + plain(zone, 40) : "") + " · from " + plain(from, 40) + " / Πίνακας · id " + key + "\n" +
      "Status: NEW\n" +
      "Test note from the owner (information only, not approval): «" + plain(line, 200) + "»\n" +
      "About: «" + plain(about, 120) + "»\n" +
      "Approved by the owner: no, this note approves nothing.\n";
    return { key: key, text: text };
  }
  // Λ25: the week's hours per day (Monday first) and the total.
  function hourglass(o) {
    if (!o || !YMD_RE.test(o.from || "")) return null;
    var days = [], total = 0;
    for (var i = 0; i < 7; i++) {
      var d = new Date(Date.UTC(+o.from.slice(0, 4), +o.from.slice(5, 7) - 1, +o.from.slice(8, 10) + i));
      var k = d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
      var ms = o.days && typeof o.days[k] === "number" && o.days[k] > 0 ? o.days[k] : 0;
      total += ms;
      days.push({ day: k, ms: ms, today: k === o.today, future: k > o.today });
    }
    return { days: days, total: total, goal: o.goal > 0 ? o.goal : 0 };
  }
  // Λ9: the next live job: the first event from now on whose label is
  // a work label (any language), else none.
  // i18n-inline-ok: work label names to match in any language, not shown text
  var WORK_RE = /^(work|job|jobs|gig|gigs|live|event|events|δουλεια|δουλειεσ|εργασια|εργασιεσ|εκδηλωση|εκδηλωσεισ|ζωντανα|συναυλια|συναυλιεσ)$/;
  function fold(v) { return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\u03c2/g, "\u03c3").trim(); }
  function gig(events, today, nowHm) {
    var l = (Array.isArray(events) ? events : []).filter(function (x) {
      if (!x || !YMD_RE.test(x.date || "") || !WORK_RE.test(fold(x.label))) return false;
      return x.date > today || !x.start || x.start >= nowHm;
    });
    if (!l.length) return null;
    var x = l[0];
    return { ev: x, days: dayDiff(today, x.date) };
  }
  // Λ28: ready material: media and archives, newest first.
  function material(entries) {
    return (Array.isArray(entries) ? entries : []).filter(function (e) {
      var m = /\.([A-Za-z0-9]{1,10})$/.exec(e && e.name || "");
      return m && MEDIA[m[1].toLowerCase()] && !/^\./.test(e.name.split("/").pop());
    }).map(function (e) {
      var ext = /\.([A-Za-z0-9]{1,10})$/.exec(e.name)[1].toLowerCase();
      return { path: e.path, name: plain(e.name.split("/").pop(), 80), dir: plain(e.name.split("/").slice(0, -1).join("/"), 80), kind: MEDIA[ext],
               size: typeof e.size === "number" ? e.size : 0, mtime: typeof e.mtime === "number" ? e.mtime : 0 };
    }).sort(function (a, b) { return b.mtime - a.mtime || (a.name < b.name ? -1 : 1); });
  }
  var core = { VERSION: VERSION, FOLDER: FOLDER, KINDS: KINDS, parse: parse, threadLink: threadLink, openOf: openOf, webOk: webOk, openOrder: openOrder, OPEN_APPS: OPEN_APPS, waits: waits, releases: releases,
               roads: roads, prs: prs, shops: shops, routines: routines, posts: posts, press: press, inboxPath: inboxPath, noteEntry: noteEntry,
               hourglass: hourglass, gig: gig, material: material, dayDiff: dayDiff, OLD_FILE_MS: OLD_FILE_MS };
  if (typeof module !== "undefined" && module.exports) module.exports = core;
  if (!root || !root.document) return;

  // ---------- 2. Words (EN + EL) ----------
  var W = {
    en: {
      "w.listen": "Listening corner", "d.listen": "Mixes, masters, renders and videos the office files say wait for you to hear or see",
      "w.devices": "Device bench", "d.devices": "Tests on the phone, the laptop or the USB that wait for you, from the office files",
      "w.gateok": "Gate approvals", "d.gateok": "What Claude asked through orOS Gate and waits for your yes",
      "w.gig": "Next live job", "d.gig": "The next event with a work label in Calendar, with a countdown",
      "w.posts": "Today's post", "d.posts": "Public posts the projects planned for today and this week, Instagram first",
      "w.press": "Press clipping", "d.press": "The newest review or mention in the press, from the office files",
      "w.releases": "Releases", "d.releases": "New versions of the last 7 days, with a warning when the site shows another one",
      "w.roads": "Roads to launch", "d.roads": "Each project's next milestone and the one that holds it back",
      "w.prs": "Pull requests", "d.prs": "Pull requests that wait for your review, red CI and the merge queue",
      "w.shopgate": "Shop gate", "d.shopgate": "Whether a shop's write window is open and which plugins are on test",
      "w.rest": "Next break", "d.rest": "When the next eyes or stand-up break of Screen time is due",
      "w.fridge": "The fridge", "d.fridge": "Your Sticky Notes on one board",
      "w.hours": "Week's hourglass", "d.hours": "The hours Timesheet tracked each day of this week, no score",
      "w.boards": "Notice boards", "d.boards": "One board per Kanban board: cards per column and what is late",
      "w.material": "Ready material", "d.material": "Music, renders and archives ready to use in the shared folder",
      "w.routines": "Routines", "d.routines": "Claude's routines and the projects' routines: what failed, is late or found something, with pause and «once more»",
      "v.wait": "Reading…", "v.none": "Nothing here now.", "v.nofolder": "No office files in {f} yet.",
      "v.upd": "file {d}", "v.old": "file {d}, older than a week", "v.chk": "checked {d}", "v.chkOld": "checked {d}, may be old",
      "v.open": "Open", "v.since": "since {d}", "v.by": "by {d}", "v.min": "≈ {n} min", "v.last": "last step",
      "v.hidden": "{n} items (titles hidden during Sensitive work)",
      "k.listen": "hear", "k.see": "see", "k.device": "device", "k.test": "test",
      "n.btn": "Test note", "n.ph": "One line: what you heard or saw", "n.send": "Send", "n.cancel": "Cancel",
      "n.sent": "The note went to {p}'s inbox (information, not approval).", "n.later": "This device has not caught up with the cloud yet: the note waits and goes on the next read.",
      "n.fail": "The note could not go (orOS Gate is off or Claude's folders do not allow it).", "n.noInbox": "This project has no inbox.",
      "n.waiting": "{n} note(s) waiting to go",
      "g.n": "{n} waiting", "g.n1": "1 waiting", "g.folder": "folder access", "g.delete": "delete {n}", "g.screen": "{app}",
      "g.open": "See them", "g.exp": "expires {d}",
      "gig.today": "today", "gig.tomorrow": "tomorrow", "gig.in": "in {n} days", "gig.at": "at {t}", "gig.route": "Directions", "gig.none": "No event with a work label in the next 30 days.",
      "p.insta": "Instagram", "p.done": "posted", "pk.review": "review", "pk.interview": "interview", "pk.mention": "mention", "pk.listing": "listing", "pk.radio": "radio", "pk.tv": "TV", "p.today": "Today", "p.none": "No post planned this week.",
      "r.warn": "the site shows {v}", "r.ok": "site up to date",
      "rd.next": "next: {t}", "rd.done": "{d} of {n} done", "rd.hold": "held back by: {t}", "rd.late": "late", "rd.end": "every stop done",
      "pr.review": "for your review", "pr.ci-red": "red CI", "pr.queue": "merge queue",
      "s.open": "write window open", "s.closed": "write window closed", "s.test": "on test: {l}", "s.notest": "no plugin on test",
      "b.eyes": "Eyes: in {n} min", "b.stand": "Stand up: in {n} min", "b.eyesNow": "Eyes: now", "b.standNow": "Stand up: now", "b.off": "Breaks are off on this device. Turn them on in Settings › Screen time.",
      "b.set": "Settings",
      "fr.n": "{n} notes", "fr.ring": "rings", "fr.none": "No sticky notes.",
      "h.total": "This week: {d}", "h.goal": "goal {g} a day", "h.none": "No time tracked this week.",
      "bd.cards": "{n} cards", "bd.late": "{n} late", "bd.today": "{n} today", "bd.board": "Board {n}",
      "mt.none": "No ready material in {f}.",
      "ru.need": "{n} need you", "ru.fine": "All well", "ru.n": "{n} routines", "ru.none": "No routine has written a run file yet.",
      "ru.s.failed": "failed", "ru.s.late": "late", "ru.s.issues": "found something", "ru.s.asked": "once more asked", "ru.s.paused": "paused", "ru.s.new": "no run yet", "ru.s.ok": "ok",
      "ru.last": "last {d}", "ru.pause": "Pause", "ru.resume": "Resume", "ru.again": "Once more", "ru.unask": "Take back",
      "ru.saved": "Saved. The routine reads it on its next start.", "ru.err": "Could not save (Files is not reachable).", "ru.manage": "Automations",
      "k.a": "audio", "k.v": "video", "k.i": "picture", "k.3": "3D", "k.z": "archive", "k.m": "music"
    },
    el: {
      "w.listen": "Γωνιά ακρόασης", "d.listen": "Μίξεις, masters, renders και βίντεο που περιμένουν να τα ακούσεις ή να τα δεις, από τα αρχεία γραφείου",
      "w.devices": "Πάγκος συσκευών", "d.devices": "Δοκιμές σε κινητό, laptop ή USB που περιμένουν εσένα, από τα αρχεία γραφείου",
      "w.gateok": "Εγκρίσεις Gate", "d.gateok": "Ό,τι ζήτησε ο Claude μέσω orOS Gate και περιμένει το ναι σου",
      "w.gig": "Επόμενη ζωντανή δουλειά", "d.gig": "Η επόμενη εκδήλωση με ετικέτα δουλειάς στο Ημερολόγιο, με αντίστροφη μέτρηση",
      "w.posts": "Ανάρτηση της ημέρας", "d.posts": "Οι δημόσιες αναρτήσεις που σχεδίασαν τα projects για σήμερα και την εβδομάδα, πρώτα το Instagram",
      "w.press": "Απόκομμα τύπου", "d.press": "Η πιο πρόσφατη κριτική ή αναφορά στον τύπο, από τα αρχεία γραφείου",
      "w.releases": "Εκδόσεις", "d.releases": "Νέες εκδόσεις των τελευταίων 7 ημερών, με προειδοποίηση όταν το site δείχνει άλλη",
      "w.roads": "Δρόμοι έναρξης", "d.roads": "Το επόμενο ορόσημο κάθε project και αυτό που το κρατά πίσω",
      "w.prs": "Pull requests", "d.prs": "Pull requests που περιμένουν τον έλεγχό σου, κόκκινο CI και η ουρά merge",
      "w.shopgate": "Πύλη καταστήματος", "d.shopgate": "Αν το παράθυρο εγγραφής ενός καταστήματος είναι ανοιχτό και ποια plugins είναι σε δοκιμή",
      "w.rest": "Επόμενο διάλειμμα", "d.rest": "Πότε έρχεται το επόμενο διάλειμμα για τα μάτια ή για όρθιο του Χρόνου οθόνης",
      "w.fridge": "Το ψυγείο", "d.fridge": "Τα Post-it σου σε έναν πίνακα",
      "w.hours": "Κλεψύδρα της εβδομάδας", "d.hours": "Οι ώρες του Timesheet κάθε μέρα της εβδομάδας, χωρίς βαθμολογία",
      "w.boards": "Πίνακες ανακοινώσεων", "d.boards": "Ένας πίνακας για κάθε board του Kanban: κάρτες ανά στήλη και τι αργεί",
      "w.material": "Υλικό έτοιμο για χρήση", "d.material": "Μουσική, renders και αρχεία zip έτοιμα για χρήση στον κοινό φάκελο",
      "w.routines": "Ρουτίνες", "d.routines": "Οι ρουτίνες του Claude και των projects: τι απέτυχε, αργεί ή βρήκε κάτι, με παύση και «άλλη μία φορά»",
      "v.wait": "Διάβασμα…", "v.none": "Τίποτα εδώ τώρα.", "v.nofolder": "Δεν υπάρχουν ακόμα αρχεία γραφείου στο {f}.",
      "v.upd": "αρχείο {d}", "v.old": "αρχείο {d}, πάνω από εβδομάδα", "v.chk": "έλεγχος {d}", "v.chkOld": "έλεγχος {d}, ίσως παλιό",
      "v.open": "Άνοιγμα", "v.since": "από {d}", "v.by": "ως {d}", "v.min": "≈ {n} λεπτά", "v.last": "τελευταίο βήμα",
      "v.hidden": "{n} στοιχεία (οι τίτλοι κρύβονται στην Ευαίσθητη εργασία)",
      "k.listen": "ακρόαση", "k.see": "θέαση", "k.device": "συσκευή", "k.test": "δοκιμή",
      "n.btn": "Σημείωση δοκιμής", "n.ph": "Μία γραμμή: τι άκουσες ή είδες", "n.send": "Αποστολή", "n.cancel": "Άκυρο",
      "n.sent": "Η σημείωση πήγε στο inbox του {p} (πληροφορία, όχι έγκριση).", "n.later": "Η συσκευή δεν έχει προλάβει ακόμα το cloud: η σημείωση περιμένει και φεύγει στο επόμενο διάβασμα.",
      "n.fail": "Η σημείωση δεν έφυγε (το orOS Gate είναι κλειστό ή οι φάκελοι του Claude δεν το επιτρέπουν).", "n.noInbox": "Αυτό το project δεν έχει inbox.",
      "n.waiting": "{n} σημειώσεις περιμένουν να φύγουν",
      "g.n": "{n} περιμένουν", "g.n1": "1 περιμένει", "g.folder": "πρόσβαση σε φάκελο", "g.delete": "διαγραφή {n}", "g.screen": "{app}",
      "g.open": "Δες τις", "g.exp": "λήγει {d}",
      "gig.today": "σήμερα", "gig.tomorrow": "αύριο", "gig.in": "σε {n} μέρες", "gig.at": "στις {t}", "gig.route": "Διαδρομή", "gig.none": "Καμία εκδήλωση με ετικέτα δουλειάς τις επόμενες 30 μέρες.",
      "p.insta": "Instagram", "p.done": "δημοσιεύτηκε", "pk.review": "κριτική", "pk.interview": "συνέντευξη", "pk.mention": "αναφορά", "pk.listing": "καταχώριση", "pk.radio": "ραδιόφωνο", "pk.tv": "τηλεόραση", "p.today": "Σήμερα", "p.none": "Καμία ανάρτηση αυτή την εβδομάδα.",
      "r.warn": "το site δείχνει {v}", "r.ok": "το site είναι ενημερωμένο",
      "rd.next": "επόμενο: {t}", "rd.done": "{d} από {n} έγιναν", "rd.hold": "κρατά πίσω: {t}", "rd.late": "αργεί", "rd.end": "όλες οι στάσεις έγιναν",
      "pr.review": "για έλεγχο", "pr.ci-red": "κόκκινο CI", "pr.queue": "ουρά merge",
      "s.open": "παράθυρο εγγραφής ανοιχτό", "s.closed": "παράθυρο εγγραφής κλειστό", "s.test": "σε δοκιμή: {l}", "s.notest": "κανένα plugin σε δοκιμή",
      "b.eyes": "Μάτια: σε {n} λεπτά", "b.stand": "Όρθιος: σε {n} λεπτά", "b.eyesNow": "Μάτια: τώρα", "b.standNow": "Όρθιος: τώρα", "b.off": "Τα διαλείμματα είναι κλειστά σε αυτή τη συσκευή. Άνοιξέ τα στις Ρυθμίσεις › Χρόνος οθόνης.",
      "b.set": "Ρυθμίσεις",
      "fr.n": "{n} σημειώσεις", "fr.ring": "χτυπά", "fr.none": "Κανένα Post-it.",
      "h.total": "Αυτή την εβδομάδα: {d}", "h.goal": "στόχος {g} τη μέρα", "h.none": "Καμία ώρα αυτή την εβδομάδα.",
      "bd.cards": "{n} κάρτες", "bd.late": "{n} αργούν", "bd.today": "{n} σήμερα", "bd.board": "Πίνακας {n}",
      "mt.none": "Δεν υπάρχει έτοιμο υλικό στο {f}.",
      "ru.need": "{n} θέλουν εσένα", "ru.fine": "Όλα καλά", "ru.n": "{n} ρουτίνες", "ru.none": "Καμία ρουτίνα δεν έχει γράψει ακόμα αρχείο εκτέλεσης.",
      "ru.s.failed": "απέτυχε", "ru.s.late": "αργεί", "ru.s.issues": "βρήκε κάτι", "ru.s.asked": "ζητήθηκε άλλη μία", "ru.s.paused": "σε παύση", "ru.s.new": "δεν έτρεξε ακόμα", "ru.s.ok": "εντάξει",
      "ru.last": "τελευταία {d}", "ru.pause": "Παύση", "ru.resume": "Συνέχεια", "ru.again": "Άλλη μία φορά", "ru.unask": "Ακύρωση",
      "ru.saved": "Αποθηκεύτηκε. Η ρουτίνα το διαβάζει στην επόμενη εκκίνησή της.", "ru.err": "Δεν αποθηκεύτηκε (τα Αρχεία δεν απαντούν).", "ru.manage": "Αυτοματοποιήσεις",
      "k.a": "ήχος", "k.v": "βίντεο", "k.i": "εικόνα", "k.3": "3D", "k.z": "αρχείο zip", "k.m": "μουσική"
    }
  };
  var LANG = root.orosI18n ? root.orosI18n.lang() : (document.documentElement.lang === "el" ? "el" : "en");
  function t(k, vars) {
    var s = (W[LANG] && W[LANG][k]) || W.en[k] || k;
    if (vars) Object.keys(vars).forEach(function (v) { s = s.split("{" + v + "}").join(String(vars[v])); });
    return s;
  }
  function loc() { return root.orosI18n ? root.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB"); }

  // ---------- 3. Reading ----------
  var IDS = ["listen", "devices", "gateok", "gig", "posts", "press", "releases", "roads", "prs", "shopgate", "rest", "fridge", "hours", "boards", "material", "routines"];
  var OFFICE_IDS = ["listen", "devices", "posts", "press", "releases", "roads", "prs", "shopgate", "routines"];
  var NOTES_KEY = "oros-today-notes", NOTES_MAX = 20, NOTE_DAYS = 7;
  var office = { at: 0, busy: null, list: null, missing: false };
  var mat = { at: 0, busy: null, list: null };
  var crs = { at: 0, busy: null, runs: null, ctl: null };   // Claude's routines (CR-1)
  function crApi() { return root.OrosClaudeRoutines || null; }
  function readRuns(force, onDone) {
    var F = fsApi(), CR = crApi();
    if (!F || !CR) { crs = { at: Date.now(), busy: null, runs: [], ctl: null }; return; }
    if (crs.busy || (!force && crs.runs && Date.now() - crs.at < READ_EVERY_MS)) return;
    crs.busy = CR.loadAll(F).then(function (x) {
      crs = { at: Date.now(), busy: null, runs: x.runs, ctl: x.ctl };
      if (onDone) onDone();
    }, function () { crs.busy = null; });
  }
  var loc0 = {};                                // host results by widget id
  function parentWin() { try { return (root.parent && root.parent !== root) ? root.parent : null; } catch (e) { return null; } }
  function fsApi() {
    var p = parentWin();
    try { var f = p && p.orosFS; return f && typeof f.ls === "function" && typeof f.readText === "function" ? f : null; } catch (e) { return null; }
  }
  function gateApi() {
    var p = parentWin();
    try { var g = p && p.orosGate; return g && typeof g.note === "function" ? g : null; } catch (e) { return null; }
  }
  function folder() { return FOLDER; }
  function sharedFolder() { return folder().replace(/\/office$/, ""); }
  function readOffice(force, onDone) {
    var F = fsApi();
    if (!F) { office = { at: Date.now(), busy: null, list: [], missing: true }; return Promise.resolve(false); }
    if (office.busy) return office.busy;
    if (!force && office.list && Date.now() - office.at < READ_EVERY_MS) return Promise.resolve(false);
    var dir = "/internal/" + folder();
    office.busy = Promise.resolve().then(function () { return F.ls(dir); }).then(function (l) {
      var files = (l || []).filter(function (e) { return e && !e.dir && /\.json$/i.test(e.name || "") && e.name.charAt(0) !== "." && !/\(conflict/i.test(e.name); }).slice(0, FILES_MAX);
      return files.reduce(function (pr, e) {
        return pr.then(function (out) {
          var path = dir + "/" + e.name;
          var st = typeof F.stat === "function" ? Promise.resolve().then(function () { return F.stat(path); }).catch(function () { return null; }) : Promise.resolve(null);
          return st.then(function (s) {
            if (s && s.size > FILE_MAX) return out;
            return Promise.resolve().then(function () { return F.readText(path); }).then(function (txt) {
              var o = parse(String(txt || ""), e.name);
              if (o && !out.some(function (x) { return x.p === o.p; })) out.push(o);
              return out;
            }, function () { return out; });
          });
        });
      }, Promise.resolve([]));
    }, function () { return null; }).then(function (out) {
      var was = JSON.stringify(office.list);
      office = { at: Date.now(), busy: null, list: out || [], missing: out === null };
      sendWaiting();
      if (onDone && was !== JSON.stringify(office.list)) onDone();
      return true;
    }, function () { office.busy = null; return false; });
    return office.busy;
  }
  function readMaterial(force, onDone) {
    var F = fsApi();
    if (!F) { mat = { at: Date.now(), busy: null, list: [] }; return Promise.resolve(false); }
    if (mat.busy) return mat.busy;
    if (!force && mat.list && Date.now() - mat.at < READ_EVERY_MS) return Promise.resolve(false);
    var base = "/internal/" + sharedFolder(), found = [];
    function walk(dir, rel, depth) {
      return Promise.resolve().then(function () { return F.ls(dir); }).then(function (l) {
        var subs = [];
        (l || []).slice(0, 200).forEach(function (e) {
          if (!e || !e.name || e.name.charAt(0) === "." || e.name === "office" && depth === 0) return;
          var r = rel ? rel + "/" + e.name : e.name;
          if (e.dir) { if (depth < 2) subs.push([dir + "/" + e.name, r]); }
          else if (material([{ name: r }]).length && found.length < 60) found.push({ name: r, path: dir + "/" + e.name });
        });
        return subs.slice(0, 30).reduce(function (pr, s) { return pr.then(function () { return walk(s[0], s[1], depth + 1); }); }, Promise.resolve());
      }, function () {});
    }
    mat.busy = walk(base, "", 0).then(function () {
      return Promise.all(found.map(function (e) {
        if (typeof F.stat !== "function") return e;
        return Promise.resolve().then(function () { return F.stat(e.path); }).then(function (s) {
          if (s) { e.size = s.size; e.mtime = s.mtime || s.mt || 0; }
          return e;
        }, function () { return e; });
      }));
    }).then(function (l) {
      var was = JSON.stringify(mat.list);
      mat = { at: Date.now(), busy: null, list: material(l).slice(0, 12).map(function (x) { x.path = x.path.replace(/^\/internal\//, ""); return x; }) };
      if (onDone && was !== JSON.stringify(mat.list)) onDone();
    }, function () { mat.busy = null; });
    return mat.busy;
  }
  function hostLoad(ctx, id, fn, args) {
    var H = ctx.host();
    if (!H || typeof H[fn] !== "function") { loc0[id] = null; return; }
    Promise.resolve().then(function () { return H[fn].apply(H, args || []); }).then(function (v) {
      var was = JSON.stringify(loc0[id]);
      loc0[id] = v === undefined ? null : v;
      if (was !== JSON.stringify(loc0[id])) ctx.render();
    }, function () { loc0[id] = null; });
  }
  // Called on every Dashboard read with the ids in the layout.
  function load(ctx, ids, force) {
    var on = function (id) { return ids.indexOf(id) >= 0; };
    if (OFFICE_IDS.some(on)) readOffice(force, ctx.render);
    if (on("material")) readMaterial(force, ctx.render);
    if (on("routines")) readRuns(force, ctx.render);
    if (on("gateok")) hostLoad(ctx, "gateok", "gateWaiting");
    if (on("gig")) hostLoad(ctx, "gig", "nextEvents", [30]);
    if (on("rest")) hostLoad(ctx, "rest", "breakNext");
    if (on("fridge")) hostLoad(ctx, "fridge", "stickyNotes");
    if (on("hours")) hostLoad(ctx, "hours", "tsWeek");
    if (on("boards")) hostLoad(ctx, "boards", "boards");
  }

  // ---------- 4. Notes that wait (Λ6) ----------
  function notesRead() {
    try { var l = JSON.parse(localStorage.getItem(NOTES_KEY) || "[]"); return Array.isArray(l) ? l.filter(function (x) { return x && typeof x.path === "string" && typeof x.text === "string" && typeof x.key === "string"; }) : []; }
    catch (e) { return []; }
  }
  function notesWrite(l) {
    try { if (l.length) localStorage.setItem(NOTES_KEY, JSON.stringify(l.slice(-NOTES_MAX))); else localStorage.removeItem(NOTES_KEY); } catch (e) {}
  }
  var sending = false;
  function sendWaiting() {
    var G = gateApi(), l = notesRead(), now = Date.now();
    l = l.filter(function (x) { return now - (+x.at || 0) < NOTE_DAYS * 86400000; });
    if (!G || !l.length || sending) { notesWrite(l); return; }
    sending = true;
    var left = [];
    l.reduce(function (pr, x) {
      return pr.then(function () {
        return G.note(x.path, x.text, x.key).then(function (r) { if (!r || !r.ok) left.push(x); }, function () { left.push(x); });
      });
    }, Promise.resolve()).then(function () { notesWrite(left); sending = false; }, function () { sending = false; });
  }
  function sendNote(ctx, row, line) {
    var path = inboxPath(folder(), row.name);
    if (!path) { ctx.toast(t("n.noInbox")); return; }
    var zone = "";
    try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
    var rnd = Math.random().toString(36).slice(2, 10);
    var e = noteEntry(Date.now(), rnd, "orOS", row.title, line, zone);
    var G = gateApi();
    if (!G) { ctx.toast(t("n.fail")); return; }
    G.note(path, e.text, e.key).then(function (r) {
      if (r && r.ok) { ctx.toast(t("n.sent", { p: row.name })); return; }
      if (r && r.why === "stale") {
        var l = notesRead();
        l.push({ path: path, text: e.text, key: e.key, at: Date.now() });
        notesWrite(l);
        ctx.toast(t("n.later"));
        ctx.render();
        return;
      }
      ctx.toast(t("n.fail"));
    }, function () { ctx.toast(t("n.fail")); });
  }

  // ---------- 5. Drawing ----------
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
  function openUrl(u) { u = https(u); if (u) { try { root.open(u, "_blank", "noopener,noreferrer"); } catch (e) {} } }
  function shell(ctx, it, title) {
    var box = ctx.shellOf(it);
    box.className += " tile chart-w vg-w";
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
      if (s < 3600) return rtf.format(-Math.max(1, Math.round(s / 60)), "minute");
      if (s < 86400) return rtf.format(-Math.round(s / 3600), "hour");
      return rtf.format(-Math.round(s / 86400), "day");
    } catch (e) { return new Date(ms).toLocaleString(loc()); }
  }
  function fresh(ms) { return t(ms && Date.now() - ms > OLD_FILE_MS ? "v.old" : "v.upd", { d: ago(ms) }); }
  function hm(ms) { try { return new Date(ms).toLocaleTimeString(loc(), { hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; } }
  function cap(it) { return it.size === "S" ? 3 : it.size === "M" ? 5 : 10; }
  function strict(ctx) { var H = ctx.host(); try { return !!(H && typeof H.strict === "function" && H.strict()); } catch (e) { return false; } }
  // An office widget's frame: waiting, no folder, nothing, hidden titles.
  function officeState(ctx, it, box, rows) {
    if (!office.list) { box.appendChild(el("div", "more", t("v.wait"))); return box; }
    if (office.missing || !office.list.length) {
      if (!ctx.editing()) return null;
      box.appendChild(el("div", "more", t("v.nofolder", { f: folder() })));
      return box;
    }
    if (!rows.length) {
      if (!ctx.editing()) return null;
      box.appendChild(el("div", "more", t("v.none")));
      return box;
    }
    if (strict(ctx)) { box.appendChild(el("div", "more", t("v.hidden", { n: rows.length }))); return box; }
    return false;
  }
  function row(cls, name, main, sub, link, warn) {
    var li = el("li", "rs-row vg-row " + (cls || ""));
    var b = el(link ? "button" : "div", "rs-n");
    if (link) { b.type = "button"; b.addEventListener("click", function () { openUrl(link); }); }
    b.appendChild(el("span", "rs-name", main));
    if (name) b.appendChild(el("span", "rs-a" + (warn ? " late" : ""), name));
    if (sub) b.appendChild(el("span", "rs-p", sub));
    li.appendChild(b);
    return li;
  }
  // Λ5 / Λ7 with the Λ6 note
  function waitWidget(ctx, it, kinds, title) {
    var rows = office.list ? waits(office.list, kinds) : [];
    var box = shell(ctx, it, title), st = officeState(ctx, it, box, rows);
    if (st !== false) return st;
    var ul = el("ul", "rs-list vg-list"), today = ctx.res ? ctx.res.today : "";
    rows.slice(0, cap(it)).forEach(function (x) {
      var bits = [t("k." + x.kind)];
      if (x.deadline) bits.push(t("v.by", { d: dShort(x.deadline) }));
      else if (x.since) bits.push(t("v.since", { d: dShort(x.since) }));
      if (x.minutes) bits.push(t("v.min", { n: x.minutes }));
      if (x.last) bits.push(t("v.last"));
      if (it.size !== "S") bits.push(fresh(x.updated));
      var li = row("", x.name, x.title, bits.join(" · "), x.link, !!x.deadline && today && x.deadline < today);
      if (it.size !== "S" && inboxPath(folder(), x.name)) {
        var form = null;
        var nb = button("det-act vg-note", t("n.btn"), function () {
          if (ctx.editing()) return;
          if (form) { form.remove(); form = null; return; }
          form = el("div", "vg-form");
          var inp = el("input", "vg-in");
          inp.type = "text"; inp.maxLength = 200; inp.placeholder = t("n.ph");
          inp.setAttribute("aria-label", t("n.ph"));
          var send = button("det-act", t("n.send"), function () {
            var v = inp.value.trim();
            if (!v) { inp.focus(); return; }
            send.disabled = true;
            sendNote(ctx, x, v);
            form.remove(); form = null;
          });
          inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); send.click(); } if (e.key === "Escape") { form.remove(); form = null; nb.focus(); } });
          form.appendChild(inp);
          form.appendChild(send);
          form.appendChild(button("det-act", t("n.cancel"), function () { form.remove(); form = null; nb.focus(); }));
          li.appendChild(form);
          inp.focus();
        });
        li.appendChild(nb);
      }
      ul.appendChild(li);
    });
    box.appendChild(ul);
    var n = notesRead().length;
    if (n && it.size !== "S") box.appendChild(el("div", "more", t("n.waiting", { n: n })));
    return box;
  }
  function releasesWidget(ctx, it) {
    var rows = office.list ? releases(office.list, ctx.res ? ctx.res.today : "") : [];
    var box = shell(ctx, it, t("w.releases")), st = officeState(ctx, it, box, rows);
    if (st !== false) return st;
    var ul = el("ul", "rs-list vg-list");
    rows.slice(0, cap(it)).forEach(function (x) {
      var sub = [dShort(x.date)];
      if (x.site) sub.push(x.warn ? t("r.warn", { v: x.site }) : t("r.ok"));
      if (it.size !== "S") sub.push(fresh(x.updated));
      ul.appendChild(row("", x.name, x.what + " " + x.version, sub.join(" · "), x.link, x.warn));
    });
    box.appendChild(ul);
    return box;
  }
  function roadsWidget(ctx, it) {
    var rows = office.list ? roads(office.list, ctx.res ? ctx.res.today : "") : [];
    var box = shell(ctx, it, t("w.roads")), st = officeState(ctx, it, box, rows);
    if (st !== false) return st;
    var ul = el("ul", "rs-list vg-list");
    rows.slice(0, cap(it)).forEach(function (x) {
      var main = x.next ? t("rd.next", { t: x.next.title }) + (x.next.due ? " · " + dShort(x.next.due) : "") : t("rd.end");
      var sub = [t("rd.done", { d: x.done, n: x.all })];
      if (x.hold) sub.push(t("rd.hold", { t: x.hold.title }));
      if (it.size !== "S") sub.push(fresh(x.updated));
      ul.appendChild(row("", x.name + (x.next && x.next.late ? " · " + t("rd.late") : ""), main, sub.join(" · "), "", !!(x.next && x.next.late) || !!x.hold));
    });
    box.appendChild(ul);
    return box;
  }
  function prsWidget(ctx, it) {
    var rows = office.list ? prs(office.list) : [];
    var box = shell(ctx, it, t("w.prs")), st = officeState(ctx, it, box, rows);
    if (st !== false) return st;
    var ul = el("ul", "rs-list vg-list");
    rows.slice(0, cap(it)).forEach(function (x) {
      ul.appendChild(row("", x.name + " · " + t("pr." + x.state), x.title, it.size !== "S" ? fresh(x.updated) : "", x.link, x.state === "ci-red"));
    });
    box.appendChild(ul);
    return box;
  }
  function shopgateWidget(ctx, it) {
    var rows = office.list ? shops(office.list, Date.now()) : [];
    var box = shell(ctx, it, t("w.shopgate")), st = officeState(ctx, it, box, rows);
    if (st !== false) return st;
    var ul = el("ul", "rs-list vg-list");
    rows.slice(0, cap(it)).forEach(function (x) {
      var sub = [x.test.length ? t("s.test", { l: x.test.join(", ") }) : t("s.notest"), t(x.old ? "v.chkOld" : "v.chk", { d: ago(x.checked) })];
      ul.appendChild(row("", x.name, t(x.win === "open" ? "s.open" : "s.closed"), sub.join(" · "), "", x.win === "open" || x.old));
    });
    box.appendChild(ul);
    return box;
  }
  function postsWidget(ctx, it) {
    var today = ctx.res ? ctx.res.today : "";
    var rows = office.list ? posts(office.list, today, 6) : [];
    var box = shell(ctx, it, t("w.posts")), st = officeState(ctx, it, box, rows);
    if (st !== false) return st;
    var ul = el("ul", "rs-list vg-list");
    rows.slice(0, cap(it)).forEach(function (x) {
      var day = x.date === today ? t("p.today") : dShort(x.date);
      ul.appendChild(row(x.insta ? "vg-insta" : "", x.name, x.title, [day, x.time, x.insta ? t("p.insta") : x.kind, x.done ? t("p.done") : ""].filter(Boolean).join(" · ") + (it.size !== "S" ? " · " + fresh(x.updated) : ""), x.link, false));
    });
    box.appendChild(ul);
    return box;
  }
  function pressWidget(ctx, it) {
    var rows = office.list ? press(office.list, ctx.res ? ctx.res.today : "") : [];
    var box = shell(ctx, it, t("w.press")), st = officeState(ctx, it, box, rows);
    if (st !== false) return st;
    var ul = el("ul", "rs-list vg-list");
    rows.slice(0, it.size === "S" ? 1 : cap(it)).forEach(function (x) {
      var sub = [x.outlet, x.kind ? t("pk." + x.kind) : "", x.about, dShort(x.date)].filter(Boolean).join(" · ");
      if (it.size !== "S" && x.quote) sub += " · «" + x.quote + "»"; // i18n-inline-ok: quote marks around the outlet's own words
      ul.appendChild(row("", x.name, x.title, sub + (it.size !== "S" ? " · " + fresh(x.updated) : ""), x.link, false));
    });
    box.appendChild(ul);
    return box;
  }
  // ---- orOS's own apps ----
  function localState(ctx, it, box, v, empty) {
    if (v === undefined) { box.appendChild(el("div", "more", t("v.wait"))); return box; }
    if (v === null || empty) {
      if (!ctx.editing()) return null;
      box.appendChild(el("div", "more", t("v.none")));
      return box;
    }
    return false;
  }
  function gateokWidget(ctx, it) {
    var v = loc0.gateok, box = shell(ctx, it, t("w.gateok"));
    var st = localState(ctx, it, box, v, v && !v.length);
    if (st !== false) return st;
    var H = ctx.host();
    box.appendChild(el("div", "cash-big", v.length === 1 ? t("g.n1") : t("g.n", { n: v.length })));
    if (it.size !== "S") {
      var ul = el("ul", "rs-list vg-list");
      v.slice(0, cap(it)).forEach(function (x) {
        var what = x.kind === "folder" ? t("g.folder") : x.kind === "delete" ? t("g.delete", { n: x.n || 1 }) : t("g.screen", { app: x.app || x.tool });
        var sub = [x.asked ? ago(x.asked) : "", x.exp ? t("g.exp", { d: dShort(new Date(x.exp).toISOString().slice(0, 10)) }) : ""].filter(Boolean).join(" · ");
        ul.appendChild(row("", "", what, sub, "", x.kind === "delete"));
      });
      box.appendChild(ul);
    }
    box.appendChild(button("det-act", t("g.open"), function () { if (!ctx.editing() && H) H.open("settings", { section: "services", item: "gate" }); }));
    return box;
  }
  function nowHm() { var d = new Date(); return (d.getHours() < 10 ? "0" : "") + d.getHours() + ":" + (d.getMinutes() < 10 ? "0" : "") + d.getMinutes(); }
  function gigWidget(ctx, it) {
    var v = loc0.gig, today = ctx.res ? ctx.res.today : "", g = Array.isArray(v) ? gig(v, today, nowHm()) : null;
    var box = shell(ctx, it, t("w.gig"));
    var st = localState(ctx, it, box, v, !g);
    if (st !== false) { if (st && v && !g) { st.lastChild.textContent = t("gig.none"); } return st; }
    var H = ctx.host(), x = g.ev;
    var when0 = g.days === 0 ? t("gig.today") : g.days === 1 ? t("gig.tomorrow") : t("gig.in", { n: g.days });
    box.appendChild(el("div", "cash-big vg-count", when0));
    var b = button("rs-n vg-gig", "", function () { if (!ctx.editing() && H) H.open("calendar", { ev: x.id, date: x.occ || x.date }); });
    b.appendChild(el("span", "rs-name", x.title || x.label));
    b.appendChild(el("span", "rs-p", [dShort(x.date), x.start ? t("gig.at", { t: x.start }) : "", x.place].filter(Boolean).join(" · ")));
    if (x.note && it.size !== "S") b.appendChild(el("span", "rs-p", x.note));
    box.appendChild(b);
    if (x.place && it.size !== "S") box.appendChild(button("det-act", t("gig.route"), function () {
      if (!ctx.editing() && H) H.open("maps", { routeTo: { query: x.place.slice(0, 200), name: (x.title || "").slice(0, 120) } });
    }));
    return box;
  }
  function restWidget(ctx, it) {
    var v = loc0.rest, box = shell(ctx, it, t("w.rest")), H = ctx.host();
    if (v === undefined) { box.appendChild(el("div", "more", t("v.wait"))); return box; }
    if (!v) {
      if (!ctx.editing() && it.size === "S") return null;
      box.appendChild(el("div", "more", t("b.off")));
      box.appendChild(button("det-act", t("b.set"), function () { if (!ctx.editing() && H) H.open("settings", { section: "screentime" }); }));
      return box;
    }
    var l = [];
    if (v.eyes >= 0) l.push({ k: "b.eyes", n: v.eyes });
    if (v.stand >= 0) l.push({ k: "b.stand", n: v.stand });
    l.sort(function (a, b) { return a.n - b.n; });
    function line(x) { return x.n === 0 ? t(x.k + "Now") : t(x.k, { n: x.n }); }
    box.appendChild(el("div", "cash-big", line(l[0])));
    if (l[1] && it.size !== "S") box.appendChild(el("div", "more", line(l[1])));
    return box;
  }
  function fridgeWidget(ctx, it) {
    var v = loc0.fridge, box = shell(ctx, it, t("w.fridge")), H = ctx.host();
    var st = localState(ctx, it, box, v, v && !v.strict && !(v.list && v.list.length));
    if (st !== false) { if (st && v) st.lastChild.textContent = t("fr.none"); return st; }
    if (v.strict) { box.appendChild(el("div", "more", t("v.hidden", { n: v.n }))); return box; }
    var grid = el("div", "vg-fridge");
    v.list.slice(0, it.size === "S" ? 4 : it.size === "M" ? 6 : 12).forEach(function (n) {
      var b = button("vg-sticky vg-c-" + n.c, n.t || "…", function () { if (!ctx.editing() && H) H.open("stickies", { note: n.id }); });
      if (n.ring) { b.appendChild(el("span", "vg-ring", "⏰")); b.setAttribute("aria-label", (n.t || "…") + " · " + t("fr.ring")); }
      grid.appendChild(b);
    });
    box.appendChild(grid);
    return box;
  }
  function dur(ms) {
    var m = Math.round(ms / 60000), h = Math.floor(m / 60);
    return h ? h + ":" + (m % 60 < 10 ? "0" : "") + (m % 60) : m + "′";
  }
  function hoursWidget(ctx, it) {
    var v = loc0.hours, g = v ? hourglass(v) : null, box = shell(ctx, it, t("w.hours")), H = ctx.host();
    var st = localState(ctx, it, box, v, !g);
    if (st !== false) return st;
    box.appendChild(el("div", "cash-big", g.total ? t("h.total", { d: dur(g.total) }) : t("h.none")));
    var max = Math.max(g.goal * 60000, g.days.reduce(function (m, d) { return Math.max(m, d.ms); }, 0), 1);
    var bars = el("div", "vg-glass");
    g.days.forEach(function (d) {
      var col = button("vg-day" + (d.today ? " on" : "") + (d.future ? " fut" : ""), "", function () { if (!ctx.editing() && H) H.open("timesheet", { day: d.day }); });
      var bar = el("span", "vg-bar");
      bar.style.height = Math.round(100 * d.ms / max) + "%";
      col.appendChild(bar);
      var wd = "";
      try { wd = new Date(d.day + "T12:00:00").toLocaleDateString(loc(), { weekday: "narrow" }); } catch (e) { wd = d.day.slice(8); }
      col.appendChild(el("span", "vg-wd", wd));
      col.setAttribute("aria-label", dShort(d.day) + ": " + dur(d.ms));
      bars.appendChild(col);
    });
    box.appendChild(bars);
    if (g.goal && it.size !== "S") box.appendChild(el("div", "more", t("h.goal", { g: dur(g.goal * 60000) })));
    return box;
  }
  function boardsWidget(ctx, it) {
    var v = loc0.boards, box = shell(ctx, it, t("w.boards")), H = ctx.host();
    var st = localState(ctx, it, box, v, v && !v.length);
    if (st !== false) return st;
    var ul = el("ul", "rs-list vg-list");
    v.slice(0, cap(it)).forEach(function (b) {
      var n = b.cols.reduce(function (s, c) { return s + c.k; }, 0);
      var sub = it.size === "S" ? "" : b.cols.slice(0, 6).map(function (c) { return (c.n || "·") + " " + c.k; }).join(" · ");
      var li = el("li", "rs-row vg-row"), bt = button("rs-n", "", function () { if (!ctx.editing() && H) H.open("kanban", { board: b.id }); });
      bt.appendChild(el("span", "rs-name", b.name || t("bd.board", { n: b.n || 1 })));
      var tag = [t("bd.cards", { n: n })];
      if (b.late) tag.push(t("bd.late", { n: b.late }));
      if (b.today) tag.push(t("bd.today", { n: b.today }));
      bt.appendChild(el("span", "rs-a" + (b.late ? " late" : ""), tag.join(" · ")));
      if (sub) bt.appendChild(el("span", "rs-p", sub));
      li.appendChild(bt);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    return box;
  }
  function size(n) {
    if (!n) return "";
    var u = ["B", "KB", "MB", "GB"], i = 0;
    while (n >= 1024 && i < 3) { n /= 1024; i++; }
    return (i ? n.toFixed(n < 10 ? 1 : 0) : n) + " " + u[i];
  }
  function materialWidget(ctx, it) {
    var v = mat.list, box = shell(ctx, it, t("w.material")), H = ctx.host();
    if (!v) { box.appendChild(el("div", "more", t("v.wait"))); return box; }
    if (!v.length) {
      if (!ctx.editing()) return null;
      box.appendChild(el("div", "more", t("mt.none", { f: sharedFolder() })));
      return box;
    }
    var ul = el("ul", "rs-list vg-list");
    v.slice(0, cap(it)).forEach(function (x) {
      var li = el("li", "rs-row vg-row"), bt = button("rs-n", "", function () {
        if (!ctx.editing() && H) H.open("files", { path: "/internal/" + x.path.split("/").slice(0, -1).join("/") });
      });
      bt.appendChild(el("span", "rs-name", x.name));
      bt.appendChild(el("span", "rs-a", t("k." + x.kind)));
      bt.appendChild(el("span", "rs-p", [x.dir, size(x.size), x.mtime ? ago(x.mtime) : ""].filter(Boolean).join(" · ")));
      li.appendChild(bt);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    return box;
  }
  function routinesWidget(ctx, it) {
    var box = shell(ctx, it, t("w.routines")), H = ctx.host(), CR = crApi();
    if (!office.list || !crs.runs) { box.appendChild(el("div", "more", t("v.wait"))); return box; }
    var now = Date.now(), rows = routines(office.list, crs.runs, crs.ctl, now, CR);
    if (!rows.length) {
      if (!ctx.editing()) return null;
      box.appendChild(el("div", "more", t("ru.none")));
      return box;
    }
    var need = rows.filter(function (x) { return x.state === "failed" || x.state === "late" || x.state === "issues"; }).length;
    box.appendChild(el("div", "cash-big" + (need ? " vg-warn" : ""), need ? t("ru.need", { n: need }) : t("ru.fine")));
    box.appendChild(el("div", "more", t("ru.n", { n: rows.length })));
    if (it.size !== "S") {
      var hide = strict(ctx), F = fsApi();
      var ul = el("ul", "rs-list vg-list");
      rows.slice(0, cap(it)).forEach(function (x) {
        var li = el("li", "rs-row vg-row vg-ro-" + x.state);
        var bt = button("rs-n", "", function () {
          if (ctx.editing()) return;
          if (x.url) openUrl(x.url);
          else if (x.report && H) H.open("files", { path: "/internal/" + x.report });
        });
        bt.appendChild(el("span", "rs-name", x.name));
        bt.appendChild(el("span", "rs-a" + (x.state === "failed" || x.state === "late" || x.state === "issues" ? " late" : ""), t("ru.s." + x.state)));
        var sub = [x.project, x.at ? t("ru.last", { d: ago(x.at) }) : ""];
        if (!hide && x.line) sub.push(x.line);
        bt.appendChild(el("span", "rs-p", sub.filter(Boolean).join(" · ")));
        li.appendChild(bt);
        if (it.size !== "M" && x.src === "cr" && CR && F) {
          var acts = el("div", "vg-acts");
          function save(change) {
            CR.saveControl(F, crs.ctl, change).then(function (next) { crs.ctl = next; ctx.toast(t("ru.saved")); ctx.render(); },
              function () { ctx.toast(t("ru.err")); });
          }
          acts.appendChild(button("det-act", t(x.paused ? "ru.resume" : "ru.pause"), function () {
            if (!ctx.editing()) save(function (c) { return CR.setPause(c, x.key, !x.paused, Date.now()); });
          }));
          if (!x.paused) acts.appendChild(button("det-act", t(x.asked ? "ru.unask" : "ru.again"), function () {
            if (!ctx.editing()) save(function (c) { return CR.askRun(c, x.key, Date.now(), x.asked); });
          }));
          li.appendChild(acts);
        }
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    box.appendChild(button("det-act", t("ru.manage"), function () { if (!ctx.editing() && H) H.open("automations", {}); }));
    return box;
  }
  function widget(id, it, ctx) {
    if (id === "listen") return waitWidget(ctx, it, ["listen", "see"], t("w.listen"));
    if (id === "devices") return waitWidget(ctx, it, ["device", "test"], t("w.devices"));
    if (id === "releases") return releasesWidget(ctx, it);
    if (id === "roads") return roadsWidget(ctx, it);
    if (id === "prs") return prsWidget(ctx, it);
    if (id === "shopgate") return shopgateWidget(ctx, it);
    if (id === "posts") return postsWidget(ctx, it);
    if (id === "press") return pressWidget(ctx, it);
    if (id === "gateok") return gateokWidget(ctx, it);
    if (id === "gig") return gigWidget(ctx, it);
    if (id === "rest") return restWidget(ctx, it);
    if (id === "fridge") return fridgeWidget(ctx, it);
    if (id === "hours") return hoursWidget(ctx, it);
    if (id === "boards") return boardsWidget(ctx, it);
    if (id === "material") return materialWidget(ctx, it);
    if (id === "routines") return routinesWidget(ctx, it);
    return null;
  }
  function names() {
    var o = {};
    IDS.forEach(function (id) { o[id] = { w: t("w." + id), d: t("d." + id) }; });
    return o;
  }
  // The office overview and the one queue (today/office.js) read the
  // same office files through this one reader.
  function offices() { return office.list; }
  function officeMissing() { return !!office.missing; }
  function noteTo(path, text, key) {
    var G = gateApi();
    if (!G) return Promise.resolve({ ok: false });
    return G.note(path, text, key).then(function (r) {
      if (r && !r.ok && r.why === "stale") {
        var l = notesRead();
        l.push({ path: path, text: text, key: key, at: Date.now() });
        notesWrite(l);
        return { ok: false, why: "later" };
      }
      return r || { ok: false };
    }, function () { return { ok: false }; });
  }
  root.OrosTodayVillage = { VERSION: VERSION, core: core, IDS: IDS.slice(), load: load, widget: widget, names: names, t: t,
                            offices: offices, officeMissing: officeMissing, readOffice: readOffice, noteTo: noteTo, folder: folder };
})(typeof window !== "undefined" ? window : globalThis);
