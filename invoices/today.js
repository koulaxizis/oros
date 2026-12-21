// ============================================================
// orOS Billing (Invoices) — Today provider (v1.4.0)
// Loaded by the shell (today/host.js) through apps.json "today"
// (after invoices/core.js). Read-only: reads oros-invoices-data,
// never writes. Which documents are due is invoices/core.js
// (dueRows), the same the Calendar feed and the shell reminder use:
// issued invoices, receipts and records with money still owed whose
// due date passed or comes within the summary's days, and received
// invoices still to pay the same way (wave 7, { bill }). Templates
// whose recurring draft is ready give one line each. Opens the
// document (generic deep link { invoice }) or Invoices itself.
// 1.2.0 (BR-TODAY-15): a tip on a document past its due day.
// 1.4.0 (Πίνακας W6): «Paid» on each row opens the payment dialog,
// filled with what is still owed; nothing is saved before Save.
// 1.3.0 (app merge 7): the quotes are Billing's Quotes tab, so the
// rows the Quote app gave (quote/today.js: sent or accepted quotes
// whose due day passed or comes within the summary's days, from
// quote/core.js dueQuotes, which the shell page loads) come from here,
// read-only from oros-quote-data, and open { tab: "quotes", quote }.
// ============================================================
(function (root) {
  "use strict";
  var W = {
    en: { owes: "{a} owed", rec: "Recurring invoice ready to check: {n}", billPay: "To pay: {a}",
          "tdy.tipOwed": "Past its due day: a short, friendly reminder to the customer usually helps.",
          "tdy.tipBill": "Past its due day: pay it, or agree a new date with the supplier." },
    el: { owes: "οφείλονται {a}", rec: "Επαναλαμβανόμενο τιμολόγιο για έλεγχο: {n}", billPay: "Προς πληρωμή: {a}",
          "tdy.tipOwed": "Πέρασε η προθεσμία: μια σύντομη, φιλική υπενθύμιση στον πελάτη συνήθως βοηθά.",
          "tdy.tipBill": "Πέρασε η προθεσμία: πλήρωσέ το ή συμφώνησε νέα ημερομηνία με τον προμηθευτή." }
  };
  // orosI18n (the shell's ../i18n.js): a pack language included.
  function i18n() { return typeof window !== "undefined" && window.orosI18n; }
  function money(cents, cur, lang) {
    try {
      return new Intl.NumberFormat(i18n() ? i18n().locale(lang) : (lang === "el" ? "el-GR" : "en-GB"), { style: "currency", currency: cur }).format(cents / 100);
    } catch (e) { return (cents / 100).toFixed(2) + " " + cur; }
  }

  // The Quotes tab's rows (was quote/today.js).
  function quoteRows(ctx) {
    var Q = root.OrosQuoteCore, raw = null;
    try { raw = JSON.parse(ctx.readRaw("oros-quote-data")); } catch (e) { raw = null; }
    if (!Q || !raw) return [];
    return Q.dueQuotes(raw, ctx.addDays(ctx.today, ctx.horizon)).map(function (q) {
      var who = Q.clientName(raw, q);
      return {
        id: "q-" + q.id,
        due: q.dueDate,
        title: (typeof q.num === "string" && q.num ? q.num : q.id) + (who ? " · " + who : ""),
        kind: "task",
        target: { tab: "quotes", quote: q.id }
      };
    });
  }


  // Πίνακας proposal 31 (BR-TODAY-76): Greek tax days. A VAT return is
  // due the last working day of the month after its period (quarterly,
  // or monthly with double-entry books); the self-employed EFKA
  // contribution of a month the last working day of the next month.
  // Weekends and Greek public holidays (fixed, and the ones Orthodox
  // Easter moves) push the day back. An estimate: an accountant's or a
  // ministry's extension wins.
  function z2(n) { return (n < 10 ? "0" : "") + n; }
  function utcYmd(d) { return d.getUTCFullYear() + "-" + z2(d.getUTCMonth() + 1) + "-" + z2(d.getUTCDate()); }
  function orthEaster(y) {               // Meeus, Julian calendar, +13 days
    var a = y % 4, b = y % 7, c = y % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7;
    var m = Math.floor((d + e + 114) / 31), day = ((d + e + 114) % 31) + 1;
    return new Date(Date.UTC(y, m - 1, day + 13));
  }
  function holidays(y) {
    var h = {}, e = orthEaster(y);
    ["01-01", "01-06", "03-25", "05-01", "08-15", "10-28", "12-25", "12-26"].forEach(function (md) { h[y + "-" + md] = 1; });
    [-48, -2, 1, 50].forEach(function (n) { h[utcYmd(new Date(e.getTime() + n * 864e5))] = 1; });
    return h;
  }
  function lastWork(y, m) {              // m = 1..12; months past 12 roll over
    while (m > 12) { m -= 12; y++; }
    var h = holidays(y), d = new Date(Date.UTC(y, m, 0));
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6 || h[utcYmd(d)]) d = new Date(d.getTime() - 864e5);
    return utcYmd(d);
  }
  function monthEnd(y, m) { return utcYmd(new Date(Date.UTC(y, m, 0))); }
  // → { vat: [{ from, to, due }] (the periods whose day has not passed,
  // at most 2), efka: { m: "YYYY-MM", due } }. vp: "q" | "m" | "off".
  function taxDays(today, vp) {
    var y = +today.slice(0, 4), mo = +today.slice(5, 7), len = vp === "m" ? 1 : 3, vat = [];
    if (vp !== "off") {
      var ps = mo - (mo - 1) % len;
      [-len, 0].forEach(function (k) {
        var sy = y, sm = ps + k;
        if (sm < 1) { sm += 12; sy--; }
        var em = sm + len - 1, due = lastWork(sy, em + 1);
        if (due >= today) vat.push({ from: sy + "-" + z2(sm) + "-01", to: monthEnd(sy, em), due: due });
      });
    }
    var py = mo === 1 ? y - 1 : y, pm = mo === 1 ? 12 : mo - 1, edue = lastWork(py, pm + 1);
    var efka = edue >= today ? { m: py + "-" + z2(pm), due: edue } : { m: y + "-" + z2(mo), due: lastWork(y, mo + 1) };
    return { vat: vat, efka: efka };
  }

  var PROVIDER = {
    id: "invoices",
    keys: ["oros-invoices-data", "oros-quote-data"],
    collect: function (ctx) {
      var C = root.OrosInvoicesCore;
      if (!C) return [];
      var data = C.parse(ctx.readRaw(C.STORAGE_KEY));
      var quotes = quoteRows(ctx);
      if (!data) return quotes;
      var I = i18n();
      if (I && ctx.lang && !W[ctx.lang]) I.table(W, "invoices", ctx.lang);
      var w = W[ctx.lang] || W.en, out = [];
      // a tip only on a document past its due day (BR-TODAY-15)
      function tipped(row, late, tip) { if (late) row.tip = tip; return row; }
      C.dueRows(data, ctx.today, ctx.addDays(ctx.today, ctx.horizon)).forEach(function (r) {
        out.push(tipped({
          id: r.id, due: r.due, kind: "task",
          title: (r.num || r.id) + (r.who ? " · " + r.who : ""),
          text: w.owes.replace("{a}", money(r.bal, r.cur, ctx.lang)),
          target: { invoice: r.id },
          acts: [{ k: "paid", target: { invoice: r.id, pay: 1 } }]   // W6: the payment dialog, filled
        }, r.due && r.due < ctx.today, w["tdy.tipOwed"]));
      });
      // received invoices (wave 7) still to pay whose due day passed or
      // comes within the summary's days
      var last = ctx.addDays(ctx.today, ctx.horizon);
      if (typeof C.billBalance === "function") C.live(data.bills || []).forEach(function (b) {
        if (!b.due || b.due > last) return;
        var bal = C.billBalance(data, b);
        if (bal <= 0) return;
        out.push(tipped({ id: "bill-" + b.id, due: b.due, kind: "task",
                   title: (b.num || "—") + " · " + b.sup.name, text: w.billPay.replace("{a}", money(bal, b.cur, ctx.lang)),
                   target: { bill: b.id },
                   acts: [{ k: "paid", target: { bill: b.id, pay: 1 } }] }, b.due < ctx.today, w["tdy.tipBill"]));
      });
      var seen = {};
      C.recurringDue(data, ctx.today).forEach(function (x) {
        if (seen[x.tpl.id] || C.anyId(data.docs, x.id)) return;   // its draft is made already
        seen[x.tpl.id] = true;
        out.push({ id: "rec-" + x.tpl.id, due: null, kind: "task",
                   title: w.rec.replace("{n}", x.tpl.name), target: { recurring: 1 } });
      });
      return out.concat(quotes);
    },
    // Πίνακας W9 (BR-TODAY-30): what is owed to you and what you owe in
    // the next days, in the Budget's main currency (ctx.cur); past their
    // day = late, summed but not counted on a day. Read-only.
    cash: function (ctx, days) {
      var C = root.OrosInvoicesCore;
      if (!C) return null;
      var data = C.parse(ctx.readRaw(C.STORAGE_KEY));
      if (!data) return null;
      var cur = ctx.cur || "EUR", last = ctx.addDays(ctx.today, days), moves = [], late = { in: 0, out: 0 };
      C.dueRows(data, ctx.today, last).forEach(function (r) {
        if (r.cur !== cur || !(r.bal > 0)) return;
        if (r.due < ctx.today) late.in += r.bal;
        else moves.push({ d: r.due, a: r.bal, t: (r.num || r.id) + (r.who && !ctx.strict ? " · " + r.who : ""), app: "invoices" });
      });
      if (typeof C.billBalance === "function") C.live(data.bills || []).forEach(function (b) {
        if (!b.due || b.due > last || b.cur !== cur) return;
        var bal = C.billBalance(data, b);
        if (!(bal > 0)) return;
        if (b.due < ctx.today) late.out += bal;
        else moves.push({ d: b.due, a: -bal, t: (b.num || "—") + (ctx.strict ? "" : " · " + b.sup.name), app: "invoices" });
      });
      return { moves: moves, late: late };
    },
    // Πίνακας W26 (BR-TODAY-40): what is owed to you (open documents,
    // by how late) and what you owe (open bills), in one currency
    // (ctx.cur, else the one with the most open). Read-only; no names
    // under Sensitive work.
    stats: function (ctx) {
      var C = root.OrosInvoicesCore;
      if (!C) return null;
      var data = C.parse(ctx.readRaw(C.STORAGE_KEY));
      if (!data) return null;
      var rows = C.dueRows(data, ctx.today, "9999-12-31").filter(function (r) { return r.bal > 0 && r.cur; });
      var per = {};
      rows.forEach(function (r) { per[r.cur] = (per[r.cur] || 0) + r.bal; });
      var cur = ctx.cur && per[ctx.cur] ? ctx.cur : Object.keys(per).sort(function (a, b) { return per[b] - per[a]; })[0] || ctx.cur || "EUR";
      var age = { due: 0, a: 0, b: 0, c: 0 }, who = {}, n = 0, owed = 0, list = [];
      rows.forEach(function (r) {
        if (r.cur !== cur) return;
        n++; owed += r.bal;
        var late = r.due && r.due < ctx.today ? ctx.diff(r.due, ctx.today) : 0;
        var g = late <= 0 ? "due" : late <= 30 ? "a" : late <= 60 ? "b" : "c";
        age[g] += r.bal;
        // Πίνακας P4 (BR-TODAY-58): the documents behind each part of
        // the bar (no names under Sensitive work).
        list.push({ id: String(r.id), num: String(r.num || ""), who: ctx.strict ? "" : String(r.who || ""), bal: r.bal, late: late, g: g });
        if (!ctx.strict && r.who) who[r.who] = (who[r.who] || 0) + r.bal;
      });
      var top = Object.keys(who).sort(function (a, b) { return who[b] - who[a]; }).slice(0, 3).map(function (k) { return { who: k, bal: who[k] }; });
      var iowe = 0, bills = 0;
      if (typeof C.billBalance === "function") C.live(data.bills || []).forEach(function (b) {
        if (b.cur !== cur) return;
        var v = C.billBalance(data, b);
        if (v > 0) { iowe += v; bills++; }
      });
      list.sort(function (x, y) { return y.late - x.late || y.bal - x.bal; });
      // Πίνακας proposal 6 (BR-TODAY-63): revenue (issued documents, a
      // credit note negative) by client over the last 12 months (no
      // names under Sensitive work) and by week over the last 8 weeks.
      var from = ctx.addDays(ctx.today, -365), wd = new Date(ctx.today + "T12:00:00").getDay();
      var mon = ctx.addDays(ctx.today, -((wd + 6) % 7)), wk = [];
      for (var w = 7; w >= 0; w--) wk.push({ w: ctx.addDays(mon, -7 * w), a: 0 });
      var mo = 0, yr = 0, m1 = ctx.today.slice(0, 8) + "01", y1 = ctx.today.slice(0, 5) + "01-01";
      var byCli = {}, full = ["counts", "sign", "totals", "partyName"].every(function (f) { return typeof C[f] === "function"; });
      if (full) C.live(data.docs || []).forEach(function (d) {
        if (!d || !C.counts(d) || d.cur !== cur || typeof d.date !== "string" || d.date > ctx.today || d.date < from) return;
        var a = C.sign(d) * C.totals(d).total;
        if (!ctx.strict) { var nm = C.partyName(data, d); if (nm) byCli[nm] = (byCli[nm] || 0) + a; }
        for (var j = wk.length - 1; j >= 0; j--) if (d.date >= wk[j].w) { wk[j].a += a; break; }
        if (d.date >= y1) yr += a;
        if (d.date >= m1) mo += a;
      });
      var cli = Object.keys(byCli).filter(function (k) { return byCli[k] > 0; }).sort(function (a, b) { return byCli[b] - byCli[a] || (a < b ? -1 : 1); })
        .slice(0, 6).map(function (k) { return { who: k, a: byCli[k] }; });
      return { cur: cur, owed: owed, n: n, age: age, top: top, iowe: iowe, bills: bills, other: Object.keys(per).length > 1, list: list.slice(0, 40), cli: cli, wk: wk, mo: mo, yr: yr };
    },
    // Πίνακας proposal 31 (BR-TODAY-76): the next VAT returns with an
    // estimate (VAT on issued documents, a credit note negative, minus
    // VAT on received invoices, by their dates, up to today) and the
    // next EFKA day. Read-only; ctx.vp "q" (default), "m" or "off".
    tax: function (ctx) {
      var C = root.OrosInvoicesCore, days = taxDays(ctx.today, ctx.vp === "m" || ctx.vp === "off" ? ctx.vp : "q");
      var data = C ? C.parse(ctx.readRaw(C.STORAGE_KEY)) : null, cur = ctx.cur || "EUR";
      var full = !!data && ["counts", "sign", "totals", "live"].every(function (f) { return typeof C[f] === "function"; });
      var vat = days.vat.map(function (p) {
        var r = { from: p.from, to: p.to, due: p.due, out: 0, inp: 0, open: p.to >= ctx.today };
        if (!full) return r;
        var end = p.to < ctx.today ? p.to : ctx.today;
        C.live(data.docs || []).forEach(function (d) {
          if (!d || !C.counts(d) || d.cur !== cur || typeof d.date !== "string" || d.date < p.from || d.date > end) return;
          r.out += C.sign(d) * C.totals(d).vat;
        });
        C.live(data.bills || []).forEach(function (b) {
          if (!b || b.cur !== cur || typeof b.date !== "string" || b.date < p.from || b.date > end || typeof b.vat !== "number") return;
          r.inp += b.vat;
        });
        return r;
      });
      return { cur: cur, books: !!data, vat: vat, efka: days.efka };
    }
  };
  PROVIDER.taxDays = taxDays;

  if (typeof module !== "undefined" && module.exports) module.exports = PROVIDER;
  if (root && root.document) {
    var list = root.orosTodayProviders = root.orosTodayProviders || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === PROVIDER.id) return;
    list.push(PROVIDER);
  }
})(typeof window !== "undefined" ? window : globalThis);
