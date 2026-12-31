// ============================================================
// orOS Budget — Today provider (v1.0.0)
// Loaded by the shell (today/host.js) through apps.json "today",
// after budget/feed.js. Read-only: reads oros-budget-data, never
// writes. The recurring entries (rent, salary, a yearly insurance)
// that fall today or in the next days, with their amount, from
// OrosBudgetFeed.rowsOn: the same occurrence rules as the app and
// the Calendar's Budget feed. Budget has no "paid" mark (it books a
// recurring entry itself when it opens), so a past day never shows.
// Also a loan's next installment and a card's unpaid statement due
// in the horizon (RM-1, budget/loans.js).
// Budget is a sensitive app: in the summary by default, it can be
// switched off in the Today settings. Opens that recurring entry
// (__orosOpenAt: { rec }). Πίνακας W6: bank entries without a category,
// one row with «Sort» ({ list: "inbox" }).
// ============================================================
(function (root) {
  "use strict";
  var KEY = "oros-budget-data";
  var KIND = { en: { o: "Expense", i: "Income", loan: "Loan installment", card: "Card payment due", inbox: "{n} bank entries to sort" },
               el: { o: "Έξοδο", i: "Έσοδο", loan: "Δόση δανείου", card: "Πληρωμή κάρτας", inbox: "{n} κινήσεις τράπεζας για ταξινόμηση" } };

  // orosI18n (the shell's ../i18n.js): a pack language included.
  function i18n() { return typeof window !== "undefined" && window.orosI18n; }
  function money(cents, cur, lang) {
    try {
      return new Intl.NumberFormat(i18n() ? i18n().locale(lang) : (lang === "el" ? "el-GR" : "en-GB"), { style: "currency", currency: cur }).format(cents / 100);
    } catch (e) {
      return (cents / 100).toFixed(2) + " " + cur;
    }
  }

  var PROVIDER = {
    id: "budget",
    keys: [KEY],
    collect: function (ctx) {
      var F = root.OrosBudgetFeed, raw = ctx.readJSON(KEY);
      if (!raw || typeof raw !== "object") return [];
      var I = i18n(), lang = ctx.lang || "en", out = [];
      var hasRec = F && Array.isArray(raw.rec) && raw.rec.length;
      if (I && !KIND[lang]) I.table(KIND, "budget", lang);
      if (!KIND[lang]) lang = "en";
      for (var i = 0; i <= ctx.horizon; i++) {
        var day = ctx.addDays(ctx.today, i);
        if (hasRec) F.rowsOn(raw, day, ctx.today, lang).forEach(function (r) {
          out.push({
            id: r.id + ":" + day,
            due: day,
            title: r.name || KIND[lang][r.k],
            text: (r.k === "o" ? "−" : "+") + money(r.a, r.cur, lang),
            kind: "event",
            target: { rec: r.id },
            tags: r.area ? [r.area] : []   // HM-TAGS: the Budget area, for the Village house
          });
        });
      }
      // RM-1: a loan's next installment and a card statement still unpaid
      // (budget/loans.js and budget/plan.js, loaded by the shell)
      var L = root.OrosBudgetLoans, P = root.OrosBudgetPlan;
      if (L && typeof L.remindersDue === "function") {
        var cur = raw.set && typeof raw.set.cur === "string" && /^[A-Z]{3}$/.test(raw.set.cur) ? raw.set.cur : "EUR";
        var due = [];
        try { due = L.remindersDue(raw, ctx.today, P, ctx.horizon); } catch (e) { due = []; }
        due.forEach(function (d) {
          out.push({
            id: d.key,
            due: d.next,
            title: KIND[lang][d.kind] + ", " + String(d.n || "").slice(0, 80),
            text: "\u2212" + money(d.a, cur, lang),
            kind: "event",
            target: {}
          });
        });
      }
      // Πίνακας W6: bank or imported entries still without a category
      // (Budget's own inbox), one row with «Sort» → that list.
      var tombs = raw.tombs && typeof raw.tombs === "object" ? raw.tombs : {};
      var inbox = (Array.isArray(raw.tx) ? raw.tx : []).filter(function (x) {
        return x && (x.src === "bank" || x.src === "imp") && !x.c && typeof x.id === "string" &&
          !Object.prototype.hasOwnProperty.call(tombs, "tx:" + x.id);
      }).length;
      if (inbox) {
        out.push({
          id: "inbox", due: ctx.today, kind: "task",
          title: (KIND[lang].inbox || KIND.en.inbox).replace("{n}", String(inbox)),
          target: { list: "inbox" },
          acts: [{ k: "sort", target: { list: "inbox" } }]
        });
      }
      return out;
    },
    // Πίνακας proposal 31 (BR-TODAY-76): the monthly EFKA contribution
    // as Budget knows it: a recurring expense whose name or category says
    // EFKA (ΕΦΚΑ, e-ΕΦΚΑ), else the latest such expense of the last 75
    // days. → null | { a, cur, rec } (rec: the recurring entry's id).
    efka: function (ctx) {
      var raw = ctx.readJSON(KEY);
      if (!raw || typeof raw !== "object") return null;
      var F = root.OrosBudgetFeed, RX = /(^|[^a-zα-ω])(e-?)?(efka|εφκα|ε\.φ\.κ\.α)/i;
      var cur = raw.set && typeof raw.set.cur === "string" && /^[A-Z]{3}$/.test(raw.set.cur) ? raw.set.cur : "EUR";
      var tombs = raw.tombs && typeof raw.tombs === "object" ? raw.tombs : {};
      function named(x) {
        if (typeof x.n === "string" && RX.test(x.n)) return true;
        var cn = F && typeof F.catNameOf === "function" ? F.catNameOf(raw, x.c, ctx.lang || "en") : "";
        return !!cn && RX.test(cn);
      }
      var rec = (Array.isArray(raw.rec) ? raw.rec : []).filter(function (r) {
        return r && r.k === "o" && typeof r.id === "string" && typeof r.a === "number" && r.a > 0 &&
          !Object.prototype.hasOwnProperty.call(tombs, "rec:" + r.id) && named(r);
      })[0];
      if (rec) return { a: rec.a, cur: cur, rec: rec.id };
      var from = ctx.addDays(ctx.today, -75), last = null;
      (Array.isArray(raw.tx) ? raw.tx : []).forEach(function (x) {
        if (!x || x.k !== "o" || typeof x.a !== "number" || x.a <= 0 || typeof x.d !== "string" || x.d < from || x.d > ctx.today) return;
        if (typeof x.id === "string" && Object.prototype.hasOwnProperty.call(tombs, "tx:" + x.id)) return;
        if (named(x) && (!last || x.d > last.d)) last = x;
      });
      return last ? { a: last.a, cur: cur, rec: "" } : null;
    },
    // Πίνακας W9 (BR-TODAY-30): the cash of the next days. Read-only:
    // today's balance of the accounts in the main currency (budget/plan.js
    // balancesFx, the same the app shows; other currencies left out and
    // counted), the recurring entries from tomorrow (today's may be
    // booked already) and each loan's next installment.
    cash: function (ctx, days) {
      var raw = ctx.readJSON(KEY);
      if (!raw || typeof raw !== "object") return null;
      var F = root.OrosBudgetFeed, P = root.OrosBudgetPlan, L = root.OrosBudgetLoans;
      var cur = raw.set && typeof raw.set.cur === "string" && /^[A-Z]{3}$/.test(raw.set.cur) ? raw.set.cur : "EUR";
      var start = null, other = 0, moves = [];
      if (P && typeof P.balancesFx === "function" && Array.isArray(raw.acc) && raw.acc.length) {
        var bal = {}, sum = 0, any = false;
        try { bal = P.balancesFx(raw, ctx.today, cur, null); } catch (e) { bal = {}; }
        raw.acc.forEach(function (a) {
          if (!a || typeof bal[a.id] !== "number") return;
          if (a.cur && a.cur !== cur) { other++; return; }
          sum += bal[a.id]; any = true;
        });
        if (any) start = sum;
      }
      if (start !== null && Array.isArray(raw.tx)) {   // entries already written with a later day
        var last = ctx.addDays(ctx.today, days), mainAcc = {};
        raw.acc.forEach(function (a) { if (a && (!a.cur || a.cur === cur)) mainAcc[a.id] = 1; });
        raw.tx.forEach(function (x) {
          if (!x || !mainAcc[x.ac] || typeof x.d !== "string" || x.d <= ctx.today || x.d > last || typeof x.a !== "number") return;
          var v = x.oc && x.oc === cur && typeof x.oa === "number" ? x.oa : x.a;
          moves.push({ d: x.d, a: x.k === "i" ? v : -v, t: typeof x.n === "string" ? x.n : "", app: "budget" });
        });
      }
      if (F && Array.isArray(raw.rec) && raw.rec.length) {
        for (var i = 1; i <= days; i++) {
          var day = ctx.addDays(ctx.today, i);
          F.rowsOn(raw, day, ctx.today, ctx.lang || "en").forEach(function (r) {
            moves.push({ d: day, a: r.k === "o" ? -r.a : r.a, t: r.name || "", app: "budget" });
          });
        }
      }
      if (L && typeof L.remindersDue === "function") {
        var due = [];
        try { due = L.remindersDue(raw, ctx.today, P, days); } catch (e) { due = []; }
        due.forEach(function (d) { moves.push({ d: d.next, a: -d.a, t: String(d.n || ""), app: "budget" }); });
      }
      return { cur: cur, start: start, other: other, moves: moves };
    },
    // Πίνακας W26 (BR-TODAY-40): the balance and the income and expenses
    // of the last 12 months as Budget counts them (match.js monthTotals:
    // a Ledger record outside an account counts nowhere). Read-only.
    stats: function (ctx) {
      var raw = ctx.readJSON(KEY);
      if (!raw || typeof raw !== "object") return null;
      var P = root.OrosBudgetPlan;
      var cur = raw.set && typeof raw.set.cur === "string" && /^[A-Z]{3}$/.test(raw.set.cur) ? raw.set.cur : "EUR";
      var bal = null, acc = {};
      (Array.isArray(raw.acc) ? raw.acc : []).forEach(function (a) { if (a && typeof a.id === "string") acc[a.id] = 1; });
      if (P && typeof P.balancesFx === "function" && Array.isArray(raw.acc) && raw.acc.length) {
        var b = {}, sum = 0, any = false;
        try { b = P.balancesFx(raw, ctx.today, cur, null); } catch (e) { b = {}; }
        raw.acc.forEach(function (a) {
          if (!a || typeof b[a.id] !== "number" || (a.cur && a.cur !== cur)) return;
          sum += b[a.id]; any = true;
        });
        if (any) bal = sum;
      }
      var y = +ctx.today.slice(0, 4), m = +ctx.today.slice(5, 7), months = [], idx = {};
      var F = root.OrosBudgetFeed, cats = {}, byI = {}, byO = {};
      // Πίνακας P5 (BR-TODAY-59): the same twelve months a year earlier.
      var py = [], pidx = {};
      (Array.isArray(raw.cats) ? raw.cats : []).forEach(function (c) { if (c && typeof c.id === "string") cats[c.id] = c; });
      for (var i = 11; i >= 0; i--) {
        var mm = m - i, yy = y;
        while (mm < 1) { mm += 12; yy--; }
        var mk = yy + "-" + (mm < 10 ? "0" : "") + mm;
        idx[mk] = months.length;
        months.push({ mk: mk, i: 0, o: 0 });
        var pmk = (yy - 1) + mk.slice(4);
        pidx[pmk] = py.length;
        py.push({ mk: pmk, i: 0, o: 0 });
      }
      (Array.isArray(raw.tx) ? raw.tx : []).forEach(function (x) {
        if (!x || typeof x.d !== "string" || typeof x.a !== "number" || x.d > ctx.today) return;
        if (x.src === "pl" && !(x.ac && acc[x.ac])) return;
        var pk = pidx[x.d.slice(0, 7)];
        if (pk !== undefined) { if (x.k === "i") py[pk].i += x.a; else if (x.k === "o") py[pk].o += x.a; return; }
        var k = idx[x.d.slice(0, 7)];
        if (k === undefined) return;
        if (x.k === "i") months[k].i += x.a; else if (x.k === "o") months[k].o += x.a;
        // Πίνακας P4 (BR-TODAY-58): what each month is made of, by main
        // category (a subcategory counts under its main one).
        if (x.k === "i" || x.k === "o") {
          var by = x.k === "i" ? (byI[k] || (byI[k] = {})) : (byO[k] || (byO[k] = {}));
          var c = typeof x.c === "string" ? x.c : "", cat = c && cats[c];
          if (cat && typeof cat.p === "string" && cats[cat.p]) c = cat.p;
          if (c && !cats[c] && !(F && F.SEED_NAMES && F.SEED_NAMES.en && F.SEED_NAMES.en[c])) c = "";   // an unknown id counts as no category
          by[c] = (by[c] || 0) + x.a;
        }
      });
      function top(by) {
        return Object.keys(by || {}).sort(function (a, b) { return by[b] - by[a] || (a < b ? -1 : 1); }).slice(0, 6).map(function (c) {
          var n = "";
          try { n = c && F && typeof F.catNameOf === "function" ? F.catNameOf(raw, c, ctx.lang) : ""; } catch (e) { n = ""; }
          return { n: n, a: by[c] };
        });
      }
      months.forEach(function (mo, i) { mo.ic = top(byI[i]); mo.oc = top(byO[i]); });
      var out = { cur: cur, bal: bal, months: months, py: py };
      // Πίνακας proposal 6 (BR-TODAY-63): this year's plan against what
      // happened (plan.js yearPlan, the Plan tab's own sums), only when
      // the year has a plan.
      if (P && typeof P.yearPlan === "function" && Array.isArray(raw.pln) && raw.pln.some(function (c) { return c && typeof c.mk === "string" && +c.mk.slice(0, 4) === y; })) {
        var counted = (Array.isArray(raw.tx) ? raw.tx : []).filter(function (x) {
          return x && typeof x.d === "string" && typeof x.a === "number" && x.d <= ctx.today && !(x.src === "pl" && !(x.ac && acc[x.ac]));
        });
        var yp = null;
        try { yp = P.yearPlan(raw.pln, counted, y, null, []); } catch (e) { yp = null; }
        if (yp) out.plan = { y: y, months: yp.months.map(function (mo) { return { mk: mo.mk, pi: mo.i.p, po: mo.o.p, ai: mo.i.a, ao: mo.o.a }; }) };
      }
      return out;
    },
    // Πίνακας proposal 32 (BR-TODAY-86): money in and out between two
    // days (inclusive), counted as stats does (a Ledger record outside
    // an account counts nowhere, nothing after today). Read-only.
    range: function (ctx, from, to) {
      var raw = ctx.readJSON(KEY);
      if (!raw || typeof raw !== "object") return null;
      var cur = raw.set && typeof raw.set.cur === "string" && /^[A-Z]{3}$/.test(raw.set.cur) ? raw.set.cur : "EUR";
      var acc = {}, o = { cur: cur, i: 0, o: 0 };
      (Array.isArray(raw.acc) ? raw.acc : []).forEach(function (a) { if (a && typeof a.id === "string") acc[a.id] = 1; });
      (Array.isArray(raw.tx) ? raw.tx : []).forEach(function (x) {
        if (!x || typeof x.d !== "string" || typeof x.a !== "number" || x.d < from || x.d > to || x.d > ctx.today) return;
        if (x.src === "pl" && !(x.ac && acc[x.ac])) return;
        if (x.k === "i") o.i += x.a; else if (x.k === "o") o.o += x.a;
      });
      return o;
    }
  };

  if (typeof module !== "undefined" && module.exports) module.exports = PROVIDER;
  if (root && root.document) {
    var list = root.orosTodayProviders = root.orosTodayProviders || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === PROVIDER.id) return;
    list.push(PROVIDER);
  }
})(typeof window !== "undefined" ? window : globalThis);
