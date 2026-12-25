// ============================================================
// orOS Shop — Today provider
// Loaded by the shell (today/host.js) through apps.json "today".
// Read-only: reads oros-shop-data (the last read of each shop),
// never writes, never calls the shop. Rows:
//   - one info line per shop read today: today's orders and sales
//     (opens Today);
//   - one info line while products are out of stock (orOS Connect
//     stock area; opens Today);
//   - consignment resellers to settle: a task on the day the
//     earliest open delivery falls due, inside the horizon or past
//     it (Overdue) (opens Consignments on that reseller).
// ============================================================
(function (root) {
  "use strict";
  var KEY = "oros-shop-data";
  var S = {
    en: { sales: "Shop today: {o} orders · {g}", out: "Out of stock: {n} products", settle: "Settle consignment: {s}", open: "{n} on shelf · owed {m}",
          ship: "Orders to send: {n}", wait: "Orders waiting for payment: {n}", pay: "Pay {s}: {m}", payw: "Revenue Splitter · {s}" },
    el: { sales: "Κατάστημα σήμερα: {o} παραγγελίες · {g}", out: "Εξαντλημένα: {n} προϊόντα", settle: "Εκκαθάριση παρακαταθήκης: {s}", open: "{n} στο ράφι · οφείλουν {m}",
          ship: "Παραγγελίες για αποστολή: {n}", wait: "Παραγγελίες που περιμένουν πληρωμή: {n}", pay: "Πλήρωσε {s}: {m}", payw: "Revenue Splitter · {s}" }
  };
  function tr(lang, k, p) {
    if (lang && !S[lang] && root.orosI18n) root.orosI18n.table(S, "shop", lang);
    var s = (S[lang] || S.en)[k] || S.en[k];
    Object.keys(p || {}).forEach(function (x) { s = s.split("{" + x + "}").join(String(p[x])); });
    return s;
  }
  function isObj(o) { return !!o && typeof o === "object" && !Array.isArray(o); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function dayOf(ms) { var d = new Date(ms); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function amount(c, cur) { var v = ((Number(c) || 0) / 100).toFixed(2); return cur ? v + " " + cur : v; }

  var PROVIDER = {
    id: "shop",
    keys: [KEY],
    collect: function (ctx) {
      var d = ctx.readJSON(KEY), out = [];
      if (!isObj(d) || !isObj(d.shops)) return out;
      var ids = Object.keys(d.shops).sort();
      var last = ctx.addDays(ctx.today, ctx.horizon);
      ids.forEach(function (a) {
        var e = d.shops[a];
        if (!isObj(e) || !(Number(e.m) > 0)) return;
        var x = isObj(e.x) ? e.x : {}, cur = typeof e.cur === "string" ? e.cur : "";
        if (dayOf(e.m) === ctx.today) {
          var s = isObj(x.sales) && isObj(x.sales.today) ? x.sales.today : (isObj(e.base) && isObj(e.base.today) ? e.base.today : null);
          if (s && Number(s.o) > 0) {
            out.push({ id: "sales-" + a, due: null, kind: "info", target: { shop: a, view: "today" },
                       title: tr(ctx.lang, "sales", { o: s.o, g: amount(s.g, cur) }) });
          }
        }
        if (isObj(x.stock) && Number(x.stock.oc) > 0) {
          out.push({ id: "out-" + a, due: null, kind: "info", title: tr(ctx.lang, "out", { n: x.stock.oc }), target: { shop: a, view: "today" },
                     acts: [{ k: "list", target: { shop: a, view: "today" } }] });
        }
        if (ctx.today && dayOf(e.m) >= ctx.addDays(ctx.today, -2)) {
          var sl = isObj(x.sales) ? x.sales : {}, per = isObj(sl.month) ? sl.month : (isObj(sl.year) ? sl.year : (isObj(sl.today) ? sl.today : null));
          if (per && Number(per.sh) > 0) {
            out.push({ id: "ship-" + a, due: null, kind: "task", title: tr(ctx.lang, "ship", { n: per.sh }), target: { shop: a, view: "today" },
                       acts: [{ k: "list", target: { shop: a, view: "today" } }] });
          }
          if (per && Number(per.pe) > 0) {
            out.push({ id: "wait-" + a, due: null, kind: "task", title: tr(ctx.lang, "wait", { n: per.pe }), target: { shop: a, view: "today" } });
          }
          (isObj(x.splits) && Array.isArray(x.splits.rows) ? x.splits.rows : [])
            .filter(function (r) { return isObj(r) && r.n && Number(r.rem) > 0; })
            .sort(function (p, q) { return Number(q.rem) - Number(p.rem) || (p.n < q.n ? -1 : 1); })
            .slice(0, 5).forEach(function (r) {
              out.push({ id: "pay-" + a + "-" + String(r.n).slice(0, 40), due: null, kind: "task",
                         title: tr(ctx.lang, "pay", { s: r.n, m: amount(r.rem, cur) }), text: tr(ctx.lang, "payw", { s: a }),
                         target: { shop: a, view: "partners", q: r.n } });
            });
        }
        (isObj(x.stores) && Array.isArray(x.stores.rows) ? x.stores.rows : []).forEach(function (r) {
          if (!isObj(r) || !r.n || !r.due || !(Number(r.open) > 0) || r.due > last) return;
          out.push({ id: "settle-" + a + "-" + (r.id || r.n), due: r.due, kind: "task",
                     title: tr(ctx.lang, "settle", { s: r.n }), text: tr(ctx.lang, "open", { n: r.open, m: amount(r.owed, cur) }),
                     target: { shop: a, view: "stores", q: r.n } });
        });
      });
      return out;
    },
    // Πίνακας W26 (BR-TODAY-40): each shop's month (orders, gross,
    // waiting), its best titles of the year and what it owes its
    // creators, from the last read. Read-only.
    stats: function (ctx) {
      var d = ctx.readJSON(KEY);
      if (!isObj(d) || !isObj(d.shops)) return null;
      var shops = [];
      Object.keys(d.shops).sort().forEach(function (a) {
        var e = d.shops[a];
        if (!isObj(e) || !(Number(e.m) > 0)) return;
        var x = isObj(e.x) ? e.x : {}, s = isObj(x.sales) ? x.sales : {};
        var mo = isObj(s.month) ? s.month : null;
        var o = { a: a, cur: typeof e.cur === "string" ? e.cur : "", at: Number(e.m) };
        if (mo) o.month = { o: Number(mo.o) || 0, g: Number(mo.g) || 0, pe: Number(mo.pe) || 0 };
        if (isObj(s.year)) o.year = { o: Number(s.year.o) || 0 };      // Πίνακας proposal 7: a yearly orders goal
        // Πίνακας: the shop's sales per day (Store Pulse 1.10.0), or why not
        if (isObj(s.daily) && Array.isArray(s.daily.o) && Array.isArray(s.daily.g)) o.daily = { s: String(s.daily.s || ""), o: s.daily.o.slice(0, 92), g: s.daily.g.slice(0, 92) };
        else if (isObj(x.err) && x.err["sales.daily"]) o.dailyErr = String(x.err["sales.daily"]);
        // Πίνακας proposal 17 (BR-TODAY-79): cancelled and refunded orders
        // of the month and the year, beside the completed ones (counts and
        // the refunded amount only).
        var back = {};
        ["month", "year"].forEach(function (k) {
          var p = s[k];
          if (isObj(p)) back[k] = { o: Number(p.o) || 0, ca: Number(p.ca) || 0, rf: Number(p.rf) || 0, ra: Number(p.ra) || 0 };
        });
        if (back.month || back.year) o.back = back;
        // Πίνακας proposals 18 and 19 (BR-TODAY-87): the active coupons
        // (codes and counts) and the abandoned carts (counts and value),
        // or why the shop does not send them.
        if (isObj(x.coupons) && Array.isArray(x.coupons.rows)) o.coupons = x.coupons.rows.slice(0, 20).map(function (r) {
          return { c: String(r.c || ""), t: String(r.t || ""), a: Number(r.a) || 0, um: Number(r.um) || 0, uy: Number(r.uy) || 0,
                   dm: Number(r.dm) || 0, dy: Number(r.dy) || 0, lf: Number(r.lf), ex: String(r.ex || "") };
        });
        else if (isObj(x.err) && x.err.coupons) o.couponsErr = String(x.err.coupons);
        if (isObj(x.carts) && isObj(x.carts.w)) o.carts = { s: String(x.carts.s || ""), to: String(x.carts.to || ""), im: Number(x.carts.im) || 0,
                                                            w: { n: Number(x.carts.w.n) || 0, v: Number(x.carts.w.v) || 0 },
                                                            m: { n: Number((x.carts.m || {}).n) || 0, v: Number((x.carts.m || {}).v) || 0 } };
        else if (isObj(x.err) && x.err.carts) o.cartsErr = String(x.err.carts);
        if (typeof x.site === "string" && x.site) o.site = x.site.slice(0, 80);
        if (isObj(x.titles) && Array.isArray(x.titles.rows)) {
          o.titles = x.titles.rows.slice(0, 8).map(function (r) { return { n: String(r.n || ""), q: Number(r.q) || 0, s: Number(r.s) || 0 }; });
        }
        if (isObj(x.splits) && Array.isArray(x.splits.rows)) {
          var rem = 0;
          x.splits.rows.forEach(function (r) { if (r && Number(r.rem) > 0) rem += Number(r.rem); });
          o.owe = rem;
        }
        shops.push(o);
      });
      return shops.length ? { shops: shops } : null;
    },
    // Πίνακας item 17 (BR-TODAY-51): what the shops still owe their
    // creators (Revenue Splitter), per currency: no day of its own, so
    // the cash forecast shows it as a possible payment. Read-only.
    cash: function (ctx) {
      var st = PROVIDER.stats(ctx), by = {};
      ((st && st.shops) || []).forEach(function (o) {
        if (o.owe > 0 && /^[A-Z]{3}$/.test(o.cur)) by[o.cur] = (by[o.cur] || 0) + Math.round(o.owe);
      });
      return Object.keys(by).length ? { maybeOut: by } : null;
    }
    // no open(): Today falls back to __orosOpenAt("shop", target)
  };

  if (typeof module !== "undefined" && module.exports) module.exports = PROVIDER;
  if (root && root.document) {
    var list = root.orosTodayProviders = root.orosTodayProviders || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === PROVIDER.id) return;
    list.push(PROVIDER);
  }
})(typeof window !== "undefined" ? window : globalThis);
