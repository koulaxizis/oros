// ============================================================
// orOS Timesheet — Today provider (v1.1.0)
// Loaded by the shell (today/host.js) through apps.json "today".
// Read-only: reads oros-timesheet-data, never writes. Nothing in
// Timesheet is "due", so it gives top lines only (timesheet/core.js:
// running, dayTotals): a timer that is running, and the time tracked
// today against the daily goal when there is one. Opens Timesheet on
// today (its own __orosOpenAt: { day }). T4 (v1.1.0): what is still
// to invoice (core.unbilled, the To invoice tab's own sums) as one
// more top line when it has an amount, opening that tab ({ tab: "bill" }).
// ============================================================
(function (root) {
  "use strict";
  var W = {
    en: { run: "Timer running since {t}", noproj: "no project", day: "Tracked today: {d}", goal: "Tracked today: {d} of {g}",
          bill: "To invoice: {d}", bill1: "1 client", billN: "{n} clients" },
    el: { run: "Το χρονόμετρο μετράει από τις {t}", noproj: "χωρίς έργο", day: "Σήμερα: {d}", goal: "Σήμερα: {d} από {g}",
          bill: "Προς τιμολόγηση: {d}", bill1: "1 πελάτης", billN: "{n} πελάτες" }
  };

  var PROVIDER = {
    id: "timesheet",
    keys: ["oros-timesheet-data"],
    collect: function (ctx) {
      var C = root.orosTimesheetCore;
      if (!C) return [];
      var raw = ctx.readRaw(C.STORAGE_KEY);
      var data = raw ? C.parse(raw) : null;
      if (!data) return [];
      var w = W[ctx.lang] || W.en, out = [];
      var run = C.running(data)[0];
      if (run) {
        var p = C.project(data, run.p), d = new Date(run.s);
        var hm = (d.getHours() < 10 ? "0" : "") + d.getHours() + ":" + (d.getMinutes() < 10 ? "0" : "") + d.getMinutes();
        out.push({ id: "run", kind: "info", title: w.run.replace("{t}", hm), text: p ? p.name : w.noproj,
                   target: { day: ctx.today } });
      }
      var ms = C.dayTotals(data, ctx.today, ctx.today, ctx.now)[ctx.today] || 0;
      var goal = data.prefs && data.prefs.goal ? data.prefs.goal * 60000 : 0;
      // Πίνακας item 10 (BR-TODAY-53): on a Saturday or Sunday with
      // nothing tracked there is no "Tracked today: 0:00" line.
      var wd = new Date(ctx.today + "T12:00:00").getDay(), off = wd === 0 || wd === 6;
      if (ms > 0 || (goal && !off)) {
        out.push({ id: "day", kind: "info", target: { day: ctx.today },
                   title: goal ? w.goal.replace("{d}", C.fmtDur(ms)).replace("{g}", C.fmtDur(goal)) : w.day.replace("{d}", C.fmtDur(ms)) });
      }
      if (typeof C.unbilled === "function") {
        var un = C.unbilled(data, ctx.today, ctx.now), bms = 0, amt = 0;
        un.forEach(function (r) { bms += r.ms; amt += r.amount; });
        // only when something is charged: time tracked without rates
        // (personal use) is not "to invoice"
        if (un.length && amt > 0) {
          var cur = data.prefs && data.prefs.cur || "EUR";
          var what = [bms > 0 ? C.fmtDur(bms) : "", amt > 0 ? C.fmtMoney(amt, cur, ctx.lang) : ""].filter(Boolean).join(" · ");
          // W17 (BR-TODAY-44): one client → "Invoice" opens Billing's new
          // invoice for that client, filled (nothing saved before Save);
          // several → "See the list" opens the To invoice tab.
          out.push({ id: "bill", kind: "info", target: { tab: "bill" }, title: w.bill.replace("{d}", what),
                     text: un.length === 1 ? w.bill1 : w.billN.replace("{n}", un.length),
                     acts: [un.length === 1 ? { k: "invoice", target: { tab: "bill", invoice: String(un[0].cid || "") } } : { k: "list", target: { tab: "bill" } }] });
        }
      }
      return out;
    },
    // Πίνακας item 17 (BR-TODAY-51): the time still to invoice, as a
    // possible income of the cash forecast (no day of its own). Read-only.
    cash: function (ctx) {
      var C = root.orosTimesheetCore;
      if (!C || typeof C.unbilled !== "function") return null;
      var raw = ctx.readRaw(C.STORAGE_KEY), data = raw ? C.parse(raw) : null;
      if (!data) return null;
      var amt = 0;
      C.unbilled(data, ctx.today, ctx.now).forEach(function (r) { amt += r.amount; });
      var cur = data.prefs && data.prefs.cur || "EUR";
      if (!(amt > 0) || !/^[A-Z]{3}$/.test(cur)) return null;
      var by = {};
      by[cur] = Math.round(amt);
      return { maybeIn: by };
    },
    // Πίνακας proposal 3 (BR-TODAY-62): the Dashboard's Focus card, the
    // timer that runs (start, project, description) and today's total
    // against the daily goal. Read-only; under Sensitive work no names.
    focus: function (ctx) {
      var C = root.orosTimesheetCore;
      if (!C) return null;
      var raw = ctx.readRaw(C.STORAGE_KEY), data = raw ? C.parse(raw) : null;
      if (!data) return { run: null, ms: 0, goal: 0 };
      var run = C.running(data)[0] || null, out = { run: null, ms: 0, goal: 0 };
      if (run) {
        var p = C.project(data, run.p);
        out.run = { s: run.s, name: !ctx.strict && p ? String(p.name || "") : "", desc: !ctx.strict ? String(run.desc || "") : "" };
      }
      out.ms = C.dayTotals(data, ctx.today, ctx.today, ctx.now)[ctx.today] || 0;
      out.goal = data.prefs && data.prefs.goal ? data.prefs.goal * 60000 : 0;
      return out;
    },
    // Πίνακας proposal 26 (BR-TODAY-72): the time and extra charges still
    // to invoice, per client (core.unbilled, the To invoice tab's sums):
    // { cur, rows: [{ cid, name, ms, amount, since, n }] } (≤ 20, largest
    // first; only rows with an amount). Read-only; the host keeps it from
    // the Dashboard under Sensitive work.
    // Πίνακας proposal 32 (BR-TODAY-86): the time tracked between two
    // days (inclusive; a running timer up to now), ms. Read-only.
    range: function (ctx, from, to) {
      var C = root.orosTimesheetCore;
      if (!C) return null;
      var raw = ctx.readRaw(C.STORAGE_KEY), data = raw ? C.parse(raw) : null;
      if (!data) return null;
      var t = C.dayTotals(data, from, to, ctx.now), ms = 0;
      Object.keys(t).forEach(function (k) { ms += t[k]; });
      return { ms: ms };
    },
    // Πίνακας Λ25 (BR-TODAY-87): the week's hourglass. ms per day
    // between two days (inclusive; a running timer up to now) and the
    // daily goal in minutes (0 = none). Read-only, no score.
    days: function (ctx, from, to) {
      var C = root.orosTimesheetCore;
      if (!C) return null;
      var raw = ctx.readRaw(C.STORAGE_KEY), data = raw ? C.parse(raw) : null;
      if (!data) return null;
      var t = C.dayTotals(data, from, to, ctx.now), out = {};
      Object.keys(t).forEach(function (k) { if (t[k] > 0) out[k] = t[k]; });
      var g = data.prefs && typeof data.prefs.goal === "number" && data.prefs.goal > 0 ? Math.floor(data.prefs.goal) : 0;
      return { days: out, goal: g };
    },
    unbilled: function (ctx) {
      var C = root.orosTimesheetCore;
      if (!C || typeof C.unbilled !== "function") return null;
      var raw = ctx.readRaw(C.STORAGE_KEY), data = raw ? C.parse(raw) : null;
      var cur = data && data.prefs && /^[A-Z]{3}$/.test(data.prefs.cur || "") ? data.prefs.cur : "EUR";
      if (!data) return { cur: cur, rows: [] };
      var rows = C.unbilled(data, ctx.today, ctx.now).filter(function (r) { return r.amount > 0; }).slice(0, 20).map(function (r) {
        var c = r.cid ? C.client(data, r.cid) : null;
        return { cid: String(r.cid || ""), name: c && c.name ? String(c.name).slice(0, 80) : "", ms: r.ms, amount: Math.round(r.amount), since: r.since, n: r.n };
      });
      return { cur: cur, rows: rows };
    }
  };

  if (typeof module !== "undefined" && module.exports) module.exports = PROVIDER;
  if (root && root.document) {
    var list = root.orosTodayProviders = root.orosTodayProviders || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === PROVIDER.id) return;
    list.push(PROVIDER);
  }
})(typeof window !== "undefined" ? window : globalThis);
