// ============================================================
// orOS Today — the shape of the day (T3, BR-TODAY-17)
// ------------------------------------------------------------
// Pure logic, no DOM, no storage: the Today app draws what this
// decides; node tests require it (tests/today-dayline.test.js).
//   - shape(groups, now) → { items, gaps, fit }: today's rows with a
//     time in order (an end of their own, else an hour for an event
//     and half an hour for a task), the free stretches of 30 minutes
//     or more between them from now (not before 08:00) to 22:00, and
//     how many of today's and late tasks have no time and could go
//     into one. A suggestion only: nothing is moved.
//   - evening(now, eve) → true from the evening hour (Today settings,
//     0 = off) to midnight: the summary then shows tomorrow on top.
//   - Πίνακας W8 (BR-TODAY-29): strip(shape, now) → the day 08:00–22:00
//     as busy / free parts in percent and where now is; unplaced(groups)
//     → the late and today's tasks with no time (late first, at most
//     PLACE_MAX); slot(gap) → { start, end } of an hour (less when the
//     stretch is shorter) at its start, for a Calendar event the person
//     saves in Calendar.
// Exposed as window.OrosTodayDay (module.exports in node).
// ============================================================
(function (root) {
  "use strict";

  var DAY_FROM = 8 * 60, DAY_TO = 22 * 60, MIN_GAP = 30, EVENT_MIN = 60, TASK_MIN = 30;
  var HM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

  function mins(hm) { var m = HM_RE.exec(hm || ""); return m ? +m[1] * 60 + +m[2] : null; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function hm(n) { n = Math.max(0, Math.min(24 * 60 - 1, n)); return pad(Math.floor(n / 60)) + ":" + pad(n % 60); }

  function shape(groups, now) {
    var g = groups && typeof groups === "object" ? groups : {};
    var todays = Array.isArray(g.today) ? g.today : [], overdue = Array.isArray(g.overdue) ? g.overdue : [];
    var d = new Date(typeof now === "number" ? now : Date.now());
    var nowM = d.getHours() * 60 + d.getMinutes();
    var items = [];
    todays.forEach(function (r) {
      var s = mins(r && r.time);
      if (s === null) return;
      var e = mins(r.end);
      if (e === null || e <= s) e = Math.min(24 * 60 - 1, s + (r.kind === "event" ? EVENT_MIN : TASK_MIN));
      items.push({ from: s, to: e, row: r });
    });
    items.sort(function (a, b) { return a.from - b.from || a.to - b.to; });
    var gaps = [], at = Math.max(DAY_FROM, Math.ceil(nowM / 5) * 5);
    function gap(a, b) { if (b - a >= MIN_GAP) gaps.push({ from: hm(a), to: hm(b), min: b - a }); }
    items.forEach(function (it) {
      if (it.from >= DAY_TO) return;
      if (it.from > at) gap(at, it.from);
      at = Math.max(at, it.to);
    });
    if (at < DAY_TO) gap(at, DAY_TO);
    var fit = overdue.concat(todays).filter(function (r) { return r && r.kind === "task" && !r.time; }).length;
    return {
      items: items.map(function (it) { return { from: hm(it.from), to: hm(it.to), row: it.row }; }),
      gaps: gaps,
      fit: fit
    };
  }

  var PLACE_MAX = 8, SLOT_MIN = 60;
  function pct(m) { return Math.round((Math.max(DAY_FROM, Math.min(DAY_TO, m)) - DAY_FROM) * 1000 / (DAY_TO - DAY_FROM)) / 10; }
  // Πίνακας P6 (BR-TODAY-54): tasks with no time as suggestions on the
  // day's free stretches, one task per stretch, in order (the stretch's
  // first SLOT_MIN minutes, as Plan here would take). Nothing moves
  // until the person saves the Calendar event.
  function suggest(sh, tasks) {
    var list = (Array.isArray(tasks) ? tasks : []).slice(0, PLACE_MAX), out = [];
    ((sh && sh.gaps) || []).forEach(function (g, i) {
      if (!list.length) return;
      var s = slot(g);
      if (s) out.push({ gap: i, from: s.start, to: s.end, row: list.shift() });
    });
    return out;
  }
  function strip(sh, now, sugg) {
    var parts = [];
    (Array.isArray(sugg) ? sugg : []).forEach(function (x) {
      var a = mins(x.from), b = mins(x.to);
      if (a === null || b === null || b <= DAY_FROM || a >= DAY_TO) return;
      parts.push({ k: "sugg", left: pct(a), width: Math.max(0.5, pct(b) - pct(a)), from: x.from, to: x.to, title: x.row && x.row.title });
    });
    ((sh && sh.items) || []).forEach(function (it) {
      var a = mins(it.from), b = mins(it.to);
      if (a === null || b === null || b <= DAY_FROM || a >= DAY_TO) return;
      parts.push({ k: "busy", left: pct(a), width: Math.max(0.5, pct(b) - pct(a)), from: it.from, to: it.to });
    });
    ((sh && sh.gaps) || []).forEach(function (g) {
      var a = mins(g.from), b = mins(g.to);
      if (a === null || b === null) return;
      parts.push({ k: "free", left: pct(a), width: Math.max(0.5, pct(b) - pct(a)), from: g.from, to: g.to });
    });
    parts.sort(function (x, y) { return x.left - y.left || (x.k === "sugg") - (y.k === "sugg"); });
    var d = new Date(typeof now === "number" ? now : Date.now()), nm = d.getHours() * 60 + d.getMinutes();
    return { parts: parts, now: nm >= DAY_FROM && nm <= DAY_TO ? pct(nm) : null,
             hours: [8, 10, 12, 14, 16, 18, 20, 22].map(function (h) { return { h: pad(h), left: pct(h * 60) }; }) };
  }
  function unplaced(groups) {
    var g = groups && typeof groups === "object" ? groups : {};
    var out = [], seen = {};
    (Array.isArray(g.overdue) ? g.overdue : []).concat(Array.isArray(g.today) ? g.today : []).forEach(function (r) {
      if (!r || r.kind !== "task" || r.time || typeof r.title !== "string" || !r.title.trim()) return;
      var k = r.app + "|" + r.id;
      if (seen[k] || out.length >= PLACE_MAX) return;
      seen[k] = 1;
      out.push(r);
    });
    return out;
  }
  function slot(gap) {
    var a = mins(gap && gap.from), b = mins(gap && gap.to);
    if (a === null || b === null || b <= a) return null;
    return { start: hm(a), end: hm(Math.min(b, a + SLOT_MIN)) };
  }

  function evening(now, eve) {
    if (typeof eve !== "number" || !eve) return false;
    return new Date(typeof now === "number" ? now : Date.now()).getHours() >= eve;
  }

  var api = { DAY_FROM: DAY_FROM, DAY_TO: DAY_TO, MIN_GAP: MIN_GAP, PLACE_MAX: PLACE_MAX, shape: shape, evening: evening,
              strip: strip, unplaced: unplaced, slot: slot, suggest: suggest };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root && root.document) root.OrosTodayDay = api;
})(typeof window !== "undefined" ? window : globalThis);
