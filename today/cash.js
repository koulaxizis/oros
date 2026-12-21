// ============================================================
// orOS Πίνακας W9 — the cash of the next days (BR-TODAY-30)
// ------------------------------------------------------------
// Pure logic, no DOM, no storage: the Dashboard draws what this
// works out; node tests require it (tests/today-w9.test.js).
//   forecast(input, today, days) with input = the shell's
//   orosToday.cash(days) answer
//     { cur, start: cents | null (Budget's accounts in the main
//       currency today), other: n (accounts in another currency, left
//       out), moves: [{ d: "YYYY-MM-DD", a: signed cents, t, app }]
//       (Budget's recurring entries and loan installments, Billing's
//       invoices owed to you and received ones to pay, in the main
//       currency), late: { in, out } (past their day: not counted) }
//   → { cur, known, start, end, low: { d, a }, neg: "YYYY-MM-DD" | null,
//       ins, outs, series: [{ d, a }] (one point a day), next: [move]
//       (the first NEXT_MAX), late, other, days }
// A suggestion only: nothing is booked or moved.
// Exposed as window.OrosTodayCash (module.exports in node).
// ============================================================
(function (root) {
  "use strict";

  var NEXT_MAX = 5, MOVES_MAX = 400, MAX_CENTS = 100000000000;
  var YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
  function isCents(v) { return typeof v === "number" && isFinite(v) && Math.floor(v) === v && Math.abs(v) <= MAX_CENTS; }
  function addDays(ymd, n) {
    var t = Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) + n * 86400000, x = new Date(t);
    return x.getUTCFullYear() + "-" + (x.getUTCMonth() < 9 ? "0" : "") + (x.getUTCMonth() + 1) + "-" + (x.getUTCDate() < 10 ? "0" : "") + x.getUTCDate();
  }
  function plain(s, n) { return typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : ""; }

  function forecast(o, today, days) {
    o = o && typeof o === "object" ? o : {};
    days = Math.max(1, Math.min(90, Math.floor(Number(days)) || 30));
    if (!YMD_RE.test(today || "")) return null;
    var last = addDays(today, days);
    var moves = (Array.isArray(o.moves) ? o.moves : []).filter(function (m) {
      return m && typeof m.d === "string" && YMD_RE.test(m.d) && m.d >= today && m.d <= last && isCents(m.a) && m.a !== 0;
    }).slice(0, MOVES_MAX).map(function (m) {
      return { d: m.d, a: m.a, t: plain(m.t, 120), app: typeof m.app === "string" ? m.app.slice(0, 40) : "" };
    });
    moves.sort(function (x, y) { return x.d < y.d ? -1 : x.d > y.d ? 1 : x.a - y.a; });
    var known = isCents(o.start), bal = known ? o.start : 0, ins = 0, outs = 0;
    var low = { d: today, a: bal }, neg = known && bal < 0 ? today : null, series = [], i = 0;
    for (var k = 0; k <= days; k++) {
      var d = addDays(today, k);
      while (i < moves.length && moves[i].d === d) {
        var a = moves[i++].a;
        bal += a;
        if (a > 0) ins += a; else outs -= a;
      }
      series.push({ d: d, a: bal });
      if (bal < low.a) low = { d: d, a: bal };
      if (known && neg === null && bal < 0) neg = d;
    }
    var late = o.late && typeof o.late === "object" ? o.late : {};
    // Πίνακας item 17: amounts with no day (to invoice, creators' dues):
    // shown beside the forecast, never put on a day.
    var mb = o.maybe && typeof o.maybe === "object" ? o.maybe : {};
    var mIn = isCents(mb.in) && mb.in > 0 ? mb.in : 0, mOut = isCents(mb.out) && mb.out > 0 ? mb.out : 0;
    return {
      maybe: { in: mIn, out: mOut, end: bal + mIn - mOut },
      cur: typeof o.cur === "string" && /^[A-Z]{3}$/.test(o.cur) ? o.cur : "EUR",
      known: known, start: known ? o.start : null, end: bal, low: low, neg: neg,
      ins: ins, outs: outs, series: series, next: moves.slice(0, NEXT_MAX), days: days,
      late: { in: isCents(late.in) && late.in > 0 ? late.in : 0, out: isCents(late.out) && late.out > 0 ? late.out : 0 },
      other: typeof o.other === "number" && o.other > 0 ? Math.floor(o.other) : 0
    };
  }

  var api = { NEXT_MAX: NEXT_MAX, forecast: forecast, addDays: addDays };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root && root.document) root.OrosTodayCash = api;
})(typeof window !== "undefined" ? window : globalThis);
