// ============================================================
// orOS Stock — Today provider (v1.2.0)
// Loaded by the shell (today/host.js) through apps.json "today".
// Read-only: reads oros-stock-data, never writes. The rules are
// stock/core.js (OrosStockCore, loaded by the shell for the low-stock
// engine too). Rows:
//   - one info line "To reorder: N" while products are at or below
//     their minimum (opens the Reorder tab);
//   - purchase orders still expected (sent / partly received) whose
//     expected day is past or inside the horizon, as tasks on that
//     day: a late delivery shows under Overdue (opens the order);
//   - lots with stock left that expire within 7 days, as tasks on
//     their expiry day: an expired lot shows under Overdue (opens the
//     product);
//   - consignment shops due for a settlement (1.2.0, publisher wave
//     P13), as tasks on the day it fell due (opens the shops).
// ============================================================
(function (root) {
  "use strict";
  var KEY = "oros-stock-data";
  var S = {
    en: { low: "To reorder: {n}", po: "Delivery expected: {no}", from: "from {s}", items: "{n} products to come", exp: "Expires: {n}", lot: "lot {l}", cons: "Settle with {s}" },
    el: { low: "Για παραγγελία: {n}", po: "Αναμένεται παράδοση: {no}", from: "από {s}", items: "έρχονται {n} προϊόντα", exp: "Λήγει: {n}", lot: "παρτίδα {l}", cons: "Εκκαθάριση με {s}" }
  };
  function tr(lang, k, p) {
    // A pack language: English + the stock pack, when one is loaded.
    if (lang && !S[lang] && root.orosI18n) root.orosI18n.table(S, "stock", lang);
    var s = (S[lang] || S.en)[k];
    Object.keys(p || {}).forEach(function (x) { s = s.split("{" + x + "}").join(String(p[x])); });
    return s;
  }

  var PROVIDER = {
    id: "stock",
    keys: [KEY],
    // Πίνακας proposal 16 (BR-TODAY-74): products that run out soon at
    // the pace of the last 30 days (core.outRate: sales, returns to the
    // supplier and losses) → [{ id, n, q, unit, days, out }] for items
    // that are not archived, with a pace, gone within 90 days (≤ 20,
    // soonest first; q in thousandths, days rounded down). Read-only.
    // Πίνακας proposal 22 (BR-TODAY-80): each consignment shop (a
    // warehouse with consignment on, not archived): what it holds (units,
    // and what it should bring at the sale price less the shop's
    // discount), the last settlement and the next one (every n months
    // from the last, else from the first delivery; "" when n = 0).
    // → [{ id, n, units, value, cur, last, due, late }] soonest first.
    consign: function (ctx) {
      var C = root.OrosStockCore, raw = ctx.readJSON(KEY);
      if (!C || typeof C.consList !== "function" || !raw || !Array.isArray(raw.whs)) return [];
      var data = C.merge(raw, raw, ctx.now), items = {}, out = [];
      (data.items || []).forEach(function (it) { items[it.id] = it; });
      var cur = data.settings && typeof data.settings.cur === "string" ? data.settings.cur : "EUR";
      C.consList(data).forEach(function (r) {
        var w = r.wh.id, held = C.qtyIn(data, w), units = 0, value = 0;
        Object.keys(held).forEach(function (i) {
          var q = held[i];
          if (!(q > 0)) return;
          units += q;
          var p = items[i] && items[i].price > 0 ? items[i].price : 0;
          value += Math.round(q / 1000 * p * (100 - (r.cons.disc || 0)) / 100);
        });
        var last = C.lastSettle(data, w), since = last || (typeof C.firstIn === "function" ? C.firstIn(data, w) : "");
        var due = r.cons.every > 0 && since && units > 0 ? C.addMonths(since, r.cons.every) : "";
        if (!units && !due) return;
        out.push({ id: w, n: String(r.wh.name || ""), units: units, value: value, cur: cur, last: last, due: due, late: !!due && due <= ctx.today });
      });
      out.sort(function (a, b) { return (a.due || "9999") < (b.due || "9999") ? -1 : (a.due || "9999") > (b.due || "9999") ? 1 : (a.n < b.n ? -1 : 1); });
      return out.slice(0, 20);
    },
    runout: function (ctx) {
      var C = root.OrosStockCore, raw = ctx.readJSON(KEY);
      if (!C || !raw || !Array.isArray(raw.items) || !raw.items.length) return [];
      var data = C.merge(raw, raw, ctx.now), out = [];
      C.stockRows(data).forEach(function (r) {
        if (r.item.arch || r.od) return;
        var rate = C.outRate(data, r.item.id, ctx.today, 30);
        if (!(rate > 0)) return;
        var days = r.q > 0 ? Math.floor(r.q / rate) : 0;
        if (days > 90) return;
        out.push({ id: r.item.id, n: String(r.item.name || "").slice(0, 120), q: r.q, days: days, out: r.q <= 0, sku: String(r.item.sku || "").slice(0, 40) });
      });
      return out.sort(function (a, b) { return a.days - b.days || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0); }).slice(0, 20);
    },
    collect: function (ctx) {
      var C = root.OrosStockCore, raw = ctx.readJSON(KEY);
      if (!C || !raw || !Array.isArray(raw.items) || !raw.items.length) return [];
      var data = C.merge(raw, raw, ctx.now), out = [];
      var low = C.lowList(data);
      if (low.length) out.push({ id: "low", due: null, title: tr(ctx.lang, "low", { n: low.length }), kind: "info", target: { view: "reorder" },
                               acts: [{ k: "list", target: { view: "reorder" } }] });
      var last = ctx.addDays(ctx.today, ctx.horizon), sups = {};
      (data.sups || []).forEach(function (s) { sups[s.id] = s.name; });
      C.poViews(data).forEach(function (v) {
        if (!v.open || !v.po.exp || v.po.exp > last) return;
        var n = v.lines.filter(function (l) { return l.left > 0; }).length;
        out.push({
          id: "po-" + v.po.id,
          due: v.po.exp,
          title: tr(ctx.lang, "po", { no: v.po.no || "—" }),
          text: [v.po.sup && sups[v.po.sup] ? tr(ctx.lang, "from", { s: sups[v.po.sup] }) : "", tr(ctx.lang, "items", { n: n })].filter(Boolean).join(" · "),
          kind: "task",
          target: { po: v.po.id }
        });
      });
      if (C.expiring) {
        C.expiring(data, ctx.today, 7).forEach(function (x) {
          out.push({
            id: "exp-" + x.item.id + "-" + x.lot,
            due: x.exp,
            title: tr(ctx.lang, "exp", { n: x.item.name }),
            text: tr(ctx.lang, "lot", { l: x.lot }),
            kind: "task",
            target: { item: x.item.id }
          });
        });
      }
      if (C.consDue) {
        C.consDue(data, ctx.today).forEach(function (x) {
          out.push({ id: "cons-" + x.wh.id, due: x.due, title: tr(ctx.lang, "cons", { s: x.wh.name }), kind: "task", target: { view: "cons" } });
        });
      }
      return out;
    }
    // no open(): Today falls back to __orosOpenAt("stock", target)
  };

  if (typeof module !== "undefined" && module.exports) module.exports = PROVIDER;
  if (root && root.document) {
    var list = root.orosTodayProviders = root.orosTodayProviders || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === PROVIDER.id) return;
    list.push(PROVIDER);
  }
})(typeof window !== "undefined" ? window : globalThis);
