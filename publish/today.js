// ============================================================
// orOS Publishing — Today provider (v1.0.0, publisher wave P13)
// Loaded by the shell (today/host.js) through apps.json "today",
// after core.js and feed.js. Read-only: reads oros-publish-data,
// never writes. The rules are publish/core.js; feed.js gives the same
// rows and labels as the Calendar. Rows:
//   - planned posts not posted yet, on their day and hour (a missed
//     one shows under Overdue; opens the post);
//   - open release-plan steps up to the horizon (late ones overdue;
//     opens the title) and the release days in the horizon (events);
//   - review copies to follow up (3 weeks with no review), today;
//   - one info line while manuscripts wait for an answer too long
//     (opens the Submissions tab).
// Πίνακας proposal 25 (BR-TODAY-83): stages(ctx), where each title in
// the works stands (late step, next step, release).
// ============================================================
(function (root) {
  "use strict";
  var KEY = "oros-publish-data";
  var S = {
    en: { "td.rc": "Follow up the review copy: {n}", "td.subs": "Manuscripts waiting for an answer: {n}", "td.fpSoon": "Free price in {n} days ({d}): {t}" },
    el: { "td.rc": "Υπενθύμιση για αντίτυπο κριτικής: {n}", "td.subs": "Χειρόγραφα που περιμένουν απάντηση: {n}", "td.fpSoon": "Ελεύθερη τιμή σε {n} μέρες ({d}): {t}" }
  };
  function tr(lang, k, p) {
    // A pack language: English + the publish pack, when one is loaded.
    if (lang && !S[lang] && root.orosI18n) root.orosI18n.table(S, "publish", lang);
    var s = (S[lang] || S.en)[k] || S.en[k];
    Object.keys(p || {}).forEach(function (x) { s = s.split("{" + x + "}").join(String(p[x])); });
    return s;
  }

  var PROVIDER = {
    id: "publish",
    keys: [KEY],
    collect: function (ctx) {
      var C = root.OrosPublishCore, F = root.OrosPublishFeed, raw = ctx.readJSON(KEY);
      if (!C || !F || !raw || typeof raw !== "object") return [];
      var data = C.normalize(raw), out = [], last = ctx.addDays(ctx.today, ctx.horizon);
      var names = {};
      (data.titles || []).forEach(function (t) { names[t.id] = t.t; });
      var days = F.byDay(data);
      Object.keys(days).sort().forEach(function (day) {
        if (day > last) return;
        days[day].forEach(function (r) {
          if (r.k === "rel") {
            if (day < ctx.today) return;            // a release is an event of its day
            out.push({ id: "rel-" + r.title, due: day, title: F.label(r, ctx.lang), kind: "event", target: { title: r.title } });
          } else if (r.k === "fp") {
            if (day < ctx.today) return;            // FBP W2: the fixed book price ends that day
            out.push({ id: "fp-" + r.title, due: day, title: F.label(r, ctx.lang), kind: "event", target: { title: r.title } });
          } else if (r.post) {
            out.push({ id: "post-" + r.post, due: day, time: r.n || null, title: F.label(r, ctx.lang),
                       text: names[r.title] || "", kind: "task", target: { post: r.post } });
          } else {
            out.push({ id: "step-" + r.step, due: day, title: F.label(r, ctx.lang), kind: "task", target: { title: r.title } });
          }
        });
      });
      // FBP W2: 30 days ahead, when the day is past the horizon, one line per title (time to plan offers)
      if (C.fixedPrice) {
        var soon = ctx.addDays(ctx.today, 30);
        (data.titles || []).forEach(function (t) {
          if (t.st === "oop") return;
          var w = C.fixedPrice(t, ctx.today);
          if (w.st !== "in" || w.free <= last || w.free > soon) return;
          var n = Math.round((Date.UTC(+w.free.slice(0, 4), +w.free.slice(5, 7) - 1, +w.free.slice(8, 10)) -
                              Date.UTC(+ctx.today.slice(0, 4), +ctx.today.slice(5, 7) - 1, +ctx.today.slice(8, 10))) / 864e5);
          out.push({ id: "fpsoon-" + t.id, due: null, title: tr(ctx.lang, "td.fpSoon", { n: n, d: w.free.split("-").reverse().join("/"), t: t.t }),
                     kind: "info", target: { title: t.id } });
        });
      }
      C.rcDue(data, ctx.today).forEach(function (x) {
        out.push({ id: "rc-" + x.rc.id, due: null, title: tr(ctx.lang, "td.rc", { n: x.rc.n || x.rc.out }),
                   text: x.title.t, kind: "task", target: { title: x.title.id } });
      });
      var late = C.subsLate(data, ctx.today, (data.set && data.set.subDays) || 90);
      if (late.length) out.push({ id: "subs", due: null, title: tr(ctx.lang, "td.subs", { n: late.length }), kind: "info", target: { view: "subs" },
                               acts: [{ k: "list", target: { view: "subs" } }] });
      return out;
    },
    // Πίνακας proposal 15 (BR-TODAY-73): each title's shop products and
    // print run, so the Dashboard can put a title's pre-orders beside it:
    // [{ id, t, run, rel, pids: [product id] }] for titles with a shop
    // product (≤ 200). Read-only.
    runs: function (ctx) {
      var d = ctx.readJSON(KEY), out = [];
      (d && Array.isArray(d.titles) ? d.titles : []).forEach(function (x) {
        if (!x || typeof x !== "object" || x.del || typeof x.id !== "string" || typeof x.t !== "string") return;
        var pids = (Array.isArray(x.fmts) ? x.fmts : []).map(function (f) { return f && f.wp && typeof f.wp.id === "number" ? f.wp.id : 0; }).filter(function (n) { return n > 0; });
        if (!pids.length) return;
        var run = typeof x.run === "number" && x.run > 0 && x.run <= 1000000 ? Math.round(x.run) : 0;
        out.push({ id: x.id, t: x.t.slice(0, 200), run: run, rel: typeof x.rel === "string" ? x.rel : "", pids: pids.slice(0, 12) });
      });
      return out.slice(0, 200);
    },
    // Πίνακας proposal 25 (BR-TODAY-83): where each title in the works
    // stands: [{ id, t, st, rel, done, total, late, lk: { s, d } | null,
    // nx: { s, d } | null, kb }] (first late step, next open step, the
    // step names in the user's language), titles not out of print with
    // an open step or a release from today on, the late ones first, then
    // by the next date (≤ 20). A title whose steps live on a Kanban card
    // (kb) carries only its release. Read-only.
    stages: function (ctx) {
      var C = root.OrosPublishCore, F = root.OrosPublishFeed, raw = ctx.readJSON(KEY);
      if (!C || !F || !raw || typeof raw !== "object") return [];
      return stagesOf(C, F, C.normalize(raw), ctx.today, ctx.lang);
    }
    // no open(): Today falls back to __orosOpenAt("publish", target)
  };

  function stagesOf(C, F, data, today, lang) {
    var out = [];
    (data.titles || []).forEach(function (x) {
      if (!x || x.st === "oop") return;
      var ps = C.planState(x, today), kb = C.kbLinked(x);
      var lk = ps.late[0] || null, nx = ps.next;
      if (!lk && !nx && !(x.rel && x.rel >= today)) return;
      function step(s) { return s ? { s: F.stage(s.k, s.n, lang), d: s.d } : null; }
      out.push({ id: x.id, t: String(x.t || "").slice(0, 200), st: x.st, rel: x.rel || "", done: ps.done, total: ps.total,
                 late: ps.late.length, lk: step(lk), nx: step(nx), kb: kb ? 1 : 0 });
    });
    out.sort(function (a, b) {
      if (!a.late !== !b.late) return a.late ? -1 : 1;
      var da = a.late ? a.lk.d : a.nx ? a.nx.d : a.rel, db = b.late ? b.lk.d : b.nx ? b.nx.d : b.rel;
      return da < db ? -1 : da > db ? 1 : (a.t < b.t ? -1 : 1);
    });
    return out.slice(0, 20);
  }

  if (typeof module !== "undefined" && module.exports) { module.exports = PROVIDER; module.exports.stagesOf = stagesOf; }
  if (root && root.document) {
    var list = root.orosTodayProviders = root.orosTodayProviders || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === PROVIDER.id) return;
    list.push(PROVIDER);
  }
})(typeof window !== "undefined" ? window : globalThis);
