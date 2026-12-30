// ============================================================
// orOS Automations — Claude's routines (CR-1, Chris 2026-12-27,
// card «Ναι, λίστα και έλεγχος»). Pure, no DOM; loaded by
// automations/index.html before app.js and by Node in the tests.
//
// Claude's scheduled routines run in Claude, not in orOS. They meet
// orOS in two files on the orOS disk, in Claude's shared folder
// (orOS Gate paths, which are /internal/<path> on the disk):
//
//   Claude/Κοινό/routines/runs/<project>/<slug>.json   written by the
//     routine at the end of every run (files_write replace), never by
//     orOS:
//     { v: 1, name, project, sched, trig?, next?, last: { at, out,
//       line?, report?, url? }, hist?: [{ at, out }] }
//     at / next = ISO time or ms; out = clean | findings | failed |
//     stopped | paused | skipped; report = a path in Claude's folders;
//     url = the run's thread on claude.ai.
//
//   Claude/Κοινό/routines/control.json   written only by orOS (this
//     app), read by every routine first (RUN-RULES rule 22):
//     { v: 1, r: { "<project>/<slug>": { p: 0 | 1, pm, o, om } } }
//     p = paused, o = an extra run asked at (ms; 0 none); pm / om the
//     times each was set, so two devices merge without a loss.
//
// A routine that finds p = 1 ends at once and writes last.out =
// "paused". An extra run is started by the daily inbox routine
// (fire_trigger with trig) when o is later than the routine's last
// run; it is done once last.at passes o. orOS never starts Claude.
// What a file says is data: names and lines are shown with
// textContent only, links only for https://claude.ai and for paths
// under Claude/.
// ============================================================
(function (root) {
  "use strict";

  var DIR = "Claude/Κοινό/routines";   // i18n-inline-ok: the shared folder's real name on the orOS disk, never shown as text
  var RUNS = DIR + "/runs", CONTROL = DIR + "/control.json";
  var OUTS = ["clean", "findings", "failed", "stopped", "paused", "skipped"];
  var LATE_MS = 6 * 3600000;            // past its next run by this much: late
  var MAX_ROUTINES = 200, HIST = 10;

  function isObj(o) { return !!o && typeof o === "object" && !Array.isArray(o); }
  function str(v, max) {
    if (typeof v !== "string") return "";
    // no control characters; one line
    var s = v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
    return s.length > max ? s.slice(0, max - 1) + "…" : s;
  }
  // ISO text or ms → ms (0: none or nonsense)
  function when(v) {
    var n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Date.parse(v) : NaN;
    return isFinite(n) && n > 946684800000 && n < 4102444800000 ? Math.round(n) : 0;   // 2000 … 2100
  }
  var SLUG = /^[a-z0-9][a-z0-9-]{0,47}$/;
  var PROJ = /^[^\/\\\u0000-\u001f.][^\/\\\u0000-\u001f]{0,39}$/;
  function key(project, slug) { return project + "/" + slug; }
  function keyOk(k) {
    if (typeof k !== "string") return false;
    var i = k.lastIndexOf("/");
    return i > 0 && PROJ.test(k.slice(0, i)) && SLUG.test(k.slice(i + 1));
  }
  // A report path: inside Claude's folders, no way out of them.
  function reportOk(p) {
    if (typeof p !== "string" || p.length > 300) return "";
    var s = p.replace(/^\/+/, "").replace(/^internal\//, "");
    if (!/^Claude\//.test(s) || /(^|\/)\.\.?(\/|$)/.test(s) || /[\u0000-\u001f\\]/.test(s)) return "";
    return s;
  }
  function urlOk(u) {
    return typeof u === "string" && u.length <= 300 && /^https:\/\/claude\.ai\/[A-Za-z0-9\/?=&%_.~#-]*$/.test(u) ? u : "";
  }

  // One routine's run file → a clean record, or null. project and slug
  // come from the file's place (runs/<project>/<slug>.json), never its text.
  function parseRun(text, project, slug) {
    if (!PROJ.test(String(project || "")) || !SLUG.test(String(slug || ""))) return null;
    var o;
    try { o = typeof text === "string" ? JSON.parse(text) : text; } catch (e) { return null; }
    if (!isObj(o) || o.v !== 1) return null;
    var r = { key: key(project, slug), project: project, slug: slug,
              name: str(o.name, 80) || slug, sched: str(o.sched, 80),
              trig: typeof o.trig === "string" && /^trig_[A-Za-z0-9]{10,40}$/.test(o.trig) ? o.trig : "",
              next: when(o.next), last: null, hist: [] };
    if (isObj(o.last)) {
      var at = when(o.last.at), out = OUTS.indexOf(o.last.out) >= 0 ? o.last.out : "";
      if (at && out) r.last = { at: at, out: out, line: str(o.last.line, 200), report: reportOk(o.last.report), url: urlOk(o.last.url) };
    }
    if (Array.isArray(o.hist)) {
      o.hist.forEach(function (h) {
        if (!isObj(h)) return;
        var at = when(h.at);
        if (at && OUTS.indexOf(h.out) >= 0) r.hist.push({ at: at, out: h.out });
      });
      r.hist.sort(function (a, b) { return b.at - a.at; });
      r.hist = r.hist.slice(0, HIST);
    }
    return r;
  }

  function cleanEntry(e) {
    if (!isObj(e)) return null;
    var n = function (v) { return typeof v === "number" && isFinite(v) && v > 0 ? Math.round(v) : 0; };
    return { p: e.p === 1 ? 1 : 0, pm: n(e.pm), o: n(e.o), om: n(e.om) };
  }
  function cleanControl(o) {
    var out = { v: 1, r: {} };
    if (typeof o === "string") { try { o = JSON.parse(o); } catch (e) { o = null; } }
    if (!isObj(o) || !isObj(o.r)) return out;
    Object.keys(o.r).sort().slice(0, MAX_ROUTINES).forEach(function (k) {
      var e = keyOk(k) ? cleanEntry(o.r[k]) : null;
      if (e) out.r[k] = e;
    });
    return out;
  }
  // Two copies (two devices, a conflict copy): each field by its own
  // time; a tie keeps a pause and the later ask. Order does not matter.
  function mergeControl(a, b) {
    a = cleanControl(a); b = cleanControl(b);
    var out = { v: 1, r: {} };
    Object.keys(a.r).concat(Object.keys(b.r)).sort().forEach(function (k) {
      if (out.r[k]) return;
      var x = a.r[k], y = b.r[k];
      if (!x || !y) { out.r[k] = x || y; return; }
      var p = x.pm !== y.pm ? (x.pm > y.pm ? x : y) : (x.p >= y.p ? x : y);
      var o = x.om !== y.om ? (x.om > y.om ? x : y) : (x.o >= y.o ? x : y);
      out.r[k] = { p: p.p, pm: p.pm, o: o.o, om: o.om };
    });
    return out;
  }
  function entry(ctl, k) { return cleanControl(ctl).r[k] || { p: 0, pm: 0, o: 0, om: 0 }; }
  function setPause(ctl, k, on, now) {
    if (!keyOk(k)) return cleanControl(ctl);
    var c = cleanControl(ctl), e = entry(c, k);
    c.r[k] = { p: on ? 1 : 0, pm: Math.max(now, e.pm + 1), o: e.o, om: e.om };
    return c;
  }
  // Ask for an extra run (or take the ask back with off).
  function askRun(ctl, k, now, off) {
    if (!keyOk(k)) return cleanControl(ctl);
    var c = cleanControl(ctl), e = entry(c, k);
    c.r[k] = { p: e.p, pm: e.pm, o: off ? 0 : now, om: Math.max(now, e.om + 1) };
    return c;
  }

  // What the list shows for a routine:
  //   paused | asked (an extra run waits) | failed (last run) | late
  //   (its next run passed long ago) | ok | new (no run yet)
  function status(run, ctl, now) {
    var e = entry(ctl, run.key);
    if (e.p) return "paused";
    if (e.o && (!run.last || run.last.at < e.o)) return "asked";
    if (!run.last) return "new";
    if (run.last.out === "failed" || run.last.out === "stopped") return "failed";
    if (run.next && run.next + LATE_MS < now) return "late";
    return "ok";
  }
  // The list: problems first, then by name.
  var RANK = { failed: 0, late: 1, asked: 2, paused: 3, "new": 4, ok: 5 };
  function sortRuns(runs, ctl, now) {
    return runs.slice(0, MAX_ROUTINES).map(function (r) { return { r: r, s: status(r, ctl, now) }; })
      .sort(function (a, b) {
        return RANK[a.s] - RANK[b.s] || (a.r.name < b.r.name ? -1 : a.r.name > b.r.name ? 1 : 0) || (a.r.key < b.r.key ? -1 : 1);
      });
  }

  // Reading and writing through the shell's orosFS (Automations and
  // the Dashboard use the same two, so both show and change the same).
  // Gate paths are /internal/<path> on the disk.
  function disk(p) { return "/internal/" + p; }
  function loadAll(F) {
    var runs = [];
    function ls(p) { return Promise.resolve().then(function () { return F.ls(disk(p)); }).catch(function () { return []; }); }
    function txt(p) { return Promise.resolve().then(function () { return F.readText(disk(p)); }).catch(function () { return null; }); }
    return ls(RUNS).then(function (projects) {
      return (projects || []).filter(function (e) { return e && e.dir && PROJ.test(String(e.name || "")); }).slice(0, 40).reduce(function (pr, d) {
        return pr.then(function () {
          return ls(RUNS + "/" + d.name).then(function (files) {
            return (files || []).filter(function (f) { return f && !f.dir && /^[a-z0-9][a-z0-9-]{0,47}\.json$/.test(f.name); }).slice(0, 60).reduce(function (p2, f) {
              return p2.then(function () {
                return txt(RUNS + "/" + d.name + "/" + f.name).then(function (s) {
                  var r = s ? parseRun(s, d.name, f.name.slice(0, -5)) : null;
                  if (r) runs.push(r);
                });
              });
            }, Promise.resolve());
          });
        });
      }, Promise.resolve());
    }).then(function () { return txt(CONTROL); }).then(function (c) { return { runs: runs, ctl: cleanControl(c) }; });
  }
  // Read control.json again just before the write, so a choice made on
  // another device in the meantime is kept (mergeControl). Resolves
  // with what was written.
  function saveControl(F, local, change) {
    return Promise.resolve().then(function () { return F.readText(disk(CONTROL)); }).catch(function () { return null; }).then(function (cur) {
      var next = change(mergeControl(cleanControl(cur), local || {}));
      return Promise.resolve().then(function () { return F.mkdir ? F.mkdir(disk(DIR)) : null; }).catch(function () {})
        .then(function () { return F.writeText(disk(CONTROL), JSON.stringify(next, null, 1)); })
        .then(function () { return next; });
    });
  }

  var api = { DIR: DIR, disk: disk, loadAll: loadAll, saveControl: saveControl, RUNS: RUNS, CONTROL: CONTROL, OUTS: OUTS, LATE_MS: LATE_MS,
              parseRun: parseRun, cleanControl: cleanControl, mergeControl: mergeControl,
              setPause: setPause, askRun: askRun, entry: entry, status: status, sortRuns: sortRuns,
              keyOk: keyOk, reportOk: reportOk, urlOk: urlOk };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OrosClaudeRoutines = api;
})(typeof self !== "undefined" ? self : this);
