// ============================================================
// orOS Shop — pure model (OrosShopCore), no DOM, no network
// The figures of the person's own WooCommerce shops, read through
// Connected services (links/host.js orosLinks.call) and kept as
// aggregates only: totals, products, partners' shares, consignments.
// No customer's name, email, phone or address is ever stored here.
//
// Two sources, so the app works with any WooCommerce shop:
//   - base: WooCommerce's own REST reports (every shop):
//       GET /reports/sales?date_min&date_max   (today, month, year)
//       GET /reports/top_sellers?date_min&date_max   (this year)
//       GET /data/currencies/current
//   - extras: the free orOS Connect plugin (1.4+, module «Data for
//     orOS»), GET /oros/digest: { v, site, at, areas, errors }, where
//     each area is the read-only answer of a plugin the shop has
//     (sales, titles, stock, splits, costs, bookstores). A shop
//     without the plugin answers 404: the app shows the base only.
//
// Stored (localStorage oros-shop-data, synced, encrypted like every
// slice): { v: 1, shops: { <account id>: entry } }, entry =
//   { a, m (ms, read at), cur, base: { today, month, year, top },
//     xs ("" = extras read, or why not: "missing" | "auth" | "error"),
//     x: { on: [areas], err: { area: code }, sales, titles, stock,
//          splits, costs, stores, dates, site (the site's host name),
//          att ([signal], Πίνακας W3), wg (widget declaration,
//          PIN-WG) } | null }
// Money is in cents (integers). One entry per shop, the newer read
// wins whole (merge: higher m, then the larger JSON), so
// merge(A,B) === merge(B,A) (R5) and get() is canonical (R26).
// ============================================================
(function (root) {
  "use strict";

  var VER = 1;
  var KEY = "oros-shop-data";
  var AREAS = ["sales", "titles", "stock", "splits", "costs", "bookstores"];
  var ACCT = /^[A-Za-z0-9_-]{1,64}$/;
  var YMD = /^\d{4}-\d{2}-\d{2}$/;
  var CUR = /^[A-Z]{3}$/;
  var MAX_TITLES = 300, MAX_STOCK = 100, MAX_PARTNERS = 200, MAX_STORES = 200, MAX_COST_ROWS = 300, MAX_TOP = 50;
  var PULL_MS = 15 * 60 * 1000;   // while the app is open
  // Πίνακας W3 (PIN-WG): the digest areas "attention" (signals) and
  // "widgets" (a declaration drawn by the Dashboard) are kept as the
  // contract cleans them (today/signal.js, OrosSignal); without it
  // they are left out. Not in AREAS: they open no tab here.
  var PIN_AREAS = ["attention", "widgets"];
  var ATT_MAX = 60;
  var SIG = (function () {
    if (root && root.OrosSignal) return root.OrosSignal;
    try { return typeof require === "function" ? require("../today/signal.js") : null; } catch (e) { return null; }
  })();
  function isErrArea(k) { return AREAS.indexOf(k) >= 0 || PIN_AREAS.indexOf(k) >= 0 || k === "sales.daily" || k === "coupons" || k === "carts"; }
  // the site's address → its producer id (host name) for the Dashboard
  function siteOf(v) { return SIG && typeof v === "string" ? SIG.siteProducer(v) : ""; }
  function pinAtt(list, site) {
    if (!SIG || !site || !Array.isArray(list)) return null;
    var l = SIG.cleanList(list, { id: site, name: site }, false).slice(0, ATT_MAX).map(SIG.signalOut);
    return l.length ? l : null;
  }
  function pinWg(w, site) { return SIG && site ? SIG.normWidgets(w, { id: site, name: site }) : null; }

  function isObj(o) { return !!o && typeof o === "object" && !Array.isArray(o); }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function int(v) { var n = Math.round(Number(v)); return isFinite(n) ? n : 0; }
  // "12.30" / 12.3 → 1230
  function cents(v) {
    var n = typeof v === "string" ? parseFloat(v.replace(",", ".")) : Number(v);
    return isFinite(n) ? Math.round(n * 100) : 0;
  }
  // a name as the shop sends it: entities decoded, plain text, bounded
  function name(v, max) {
    if (typeof v !== "string" && typeof v !== "number") return "";
    var s = String(v)
      .replace(/&#(\d{1,7});/g, function (m, d) { var c = +d; return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ""; })
      .replace(/&#x([0-9a-f]{1,6});/gi, function (m, h) { var c = parseInt(h, 16); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ""; })
      .replace(/&quot;/g, "\"").replace(/&apos;|&#039;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
      .replace(/<[^>]*>/g, "")
      .replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
    return s.slice(0, max || 160);
  }
  function code(v) { return typeof v === "string" && /^[a-z0-9_-]{1,40}$/.test(v) ? v : "error"; }
  function ymd(v) { return typeof v === "string" && YMD.test(v) ? v : ""; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function dayOf(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }

  // ---------- requests ----------
  // today = "YYYY-MM-DD" (the device's day). fresh: skip the shop's
  // kept answer when it is older than a minute (the Refresh button).
  function reqs(today, fresh) {
    var y = today.slice(0, 4), m = today.slice(0, 7);
    return [
      { m: "GET", path: "/reports/sales?date_min=" + today + "&date_max=" + today },
      { m: "GET", path: "/reports/sales?date_min=" + m + "-01&date_max=" + today },
      { m: "GET", path: "/reports/sales?date_min=" + y + "-01-01&date_max=" + today },
      { m: "GET", path: "/reports/top_sellers?date_min=" + y + "-01-01&date_max=" + today },
      { m: "GET", path: "/data/currencies/current" },
      { m: "GET", path: "/oros/digest" + (fresh ? "?fresh=1" : "") }
    ];
  }

  // ---------- base: WooCommerce's own reports ----------
  // /reports/sales → [{ total_sales, net_sales, total_orders, total_items, total_refunds, total_customers }]
  function parseSales(d) {
    var r = Array.isArray(d) ? d[0] : d;
    if (!isObj(r) || r.total_sales === undefined) return null;
    return { g: cents(r.total_sales), n: cents(r.net_sales), o: int(r.total_orders), i: int(r.total_items), r: cents(r.total_refunds) };
  }
  // /reports/top_sellers → [{ title, product_id, quantity }]
  function parseTop(d) {
    if (!Array.isArray(d)) return [];
    return d.filter(isObj).map(function (x) { return { id: int(x.product_id), n: name(x.name || x.title), q: int(x.quantity) }; })
      .filter(function (x) { return x.n; }).slice(0, MAX_TOP);
  }

  // ---------- extras: orOS Connect's digest ----------
  // store-pulse/overview → one period
  function pSales(x) {
    if (!isObj(x)) return null;
    var c = isObj(x.completed) ? x.completed : {};
    var out = { o: int(c.count), g: cents(c.gross), cu: int(c.customers), aov: cents(c.aov),
                pe: int(isObj(x.pending) ? x.pending.count : 0), ca: int(isObj(x.cancelled) ? x.cancelled.count : 0),
                rf: int(isObj(x.refunds) ? x.refunds.count : 0), ra: cents(isObj(x.refunds) ? x.refunds.amount : 0) };
    // Πίνακας A1: orders paid and waiting to be sent (WooCommerce
    // "processing"), when orOS Connect sends them
    if (isObj(x.processing)) out.sh = int(x.processing.count);
    if (isObj(x.money) && x.money.share !== undefined) out.own = cents(x.money.share);
    if (isObj(x.period)) { out.from = ymd(x.period.start); out.to = ymd(x.period.end); }
    return out;
  }
  // Πίνακας (Store Pulse 1.10.0, orOS Connect 1.9.0): sales.daily, one
  // row per local day, oldest first, every day present → { s: first day,
  // o: [orders], g: [gross cents] } (≤ MAX_DAILY days, the newest kept).
  // A gap or a row out of order ends the series there (nothing invented).
  var MAX_DAILY = 92;
  function pDaily(v) {
    var rows = isObj(v) && Array.isArray(v.daily) ? v.daily.filter(isObj) : [];
    if (!rows.length || !ymd(rows[0].d)) return null;
    var out = { s: rows[0].d, o: [], g: [] }, want = rows[0].d;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].d !== want) break;
      out.o.push(Math.max(0, int(rows[i].o)));
      out.g.push(cents(rows[i].g));
      var dd = new Date(want + "T12:00:00");
      dd.setDate(dd.getDate() + 1);
      want = dayOf(dd);
    }
    var cut = out.o.length - MAX_DAILY;
    if (cut > 0) {
      var d0 = new Date(out.s + "T12:00:00");
      d0.setDate(d0.getDate() + cut);
      out = { s: dayOf(d0), o: out.o.slice(cut), g: out.g.slice(cut) };
    }
    return out;
  }
  function nDaily(v) {           // a stored series, checked again
    if (!isObj(v) || !ymd(v.s) || !Array.isArray(v.o) || !Array.isArray(v.g) || v.o.length !== v.g.length) return null;
    var n = Math.min(v.o.length, MAX_DAILY);
    return { s: v.s, o: v.o.slice(0, n).map(function (x) { return Math.max(0, int(x)); }), g: v.g.slice(0, n).map(int) };
  }
  // Πίνακας proposals 18 and 19 (Store Pulse 1.11.0, orOS Connect
  // 1.10.0): areas.coupons, the active coupons (≤ 20, most used first)
  // → { rows: [{ c: code, t: type, a: amount ×100, um/uy/ua: uses in
  // the month/year/all time, dm/dy: discount cents, l: limit, lf: left,
  // ex: expiry day }] }; areas.carts, abandoned carts counted by the
  // shop without personal data → { s: since, to: counted to (ISO),
  // im: idle minutes, w: { n, v }, m: { n, v } } (v in cents). Codes and
  // counts only: no emails, no customers.
  var MAX_COUPONS = 20, CTYPE = /^[a-z0-9_-]{1,40}$/;
  function nNum(v) { return v === null || v === undefined || v === "" || Number(v) < 0 ? -1 : int(v); }  // -1 = no limit
  function pCoupons(v) {
    var rows = isObj(v) && Array.isArray(v.rows) ? v.rows.filter(isObj) : null;
    if (!rows) return null;
    return { rows: rows.map(function (r) {
      var u = isObj(r.uses) ? r.uses : {}, dc = isObj(r.discount) ? r.discount : {};
      var c = name(r.code !== undefined ? r.code : r.c, 60);
      var ty = String(r.type !== undefined ? r.type : r.t || "").toLowerCase();
      return c ? { c: c, t: CTYPE.test(ty) ? ty : "", a: r.amount !== undefined ? cents(r.amount) : int(r.a),
                   um: Math.max(0, int(u.month !== undefined ? u.month : r.um)), uy: Math.max(0, int(u.year !== undefined ? u.year : r.uy)), ua: Math.max(0, int(u.all !== undefined ? u.all : r.ua)),
                   dm: dc.month !== undefined ? cents(dc.month) : int(r.dm), dy: dc.year !== undefined ? cents(dc.year) : int(r.dy),
                   l: nNum(r.limit !== undefined ? r.limit : r.l), lf: nNum(r.left !== undefined ? r.left : r.lf), ex: ymd(r.expires !== undefined ? r.expires : r.ex) } : null;
    }).filter(Boolean).slice(0, MAX_COUPONS) };
  }
  function nCount(o, raw) {
    if (!isObj(o)) return { n: 0, v: 0 };
    return { n: Math.max(0, int(o.n)), v: Math.max(0, raw ? int(o.v) : cents(o.value !== undefined ? o.value : o.v)) };
  }
  function pCarts(v, raw) {
    if (!isObj(v)) return null;
    var to = typeof (raw ? v.to : v.counted_to) === "string" ? String(raw ? v.to : v.counted_to).slice(0, 32) : "";
    return { s: ymd(raw ? v.s : v.since), to: /^\d{4}-\d{2}-\d{2}T[0-9:.+Z-]{0,24}$/.test(to) ? to : "", im: Math.max(0, int(raw ? v.im : v.idle_minutes)),
             w: nCount(v.week !== undefined ? v.week : v.w, raw), m: nCount(v.month !== undefined ? v.month : v.m, raw) };
  }
  // store-pulse/sales → { rows: [{ id, name, qty, sales, net, orders, stock }], totals }
  function pTitles(x) {
    if (!isObj(x) || !Array.isArray(x.rows)) return null;
    var t = isObj(x.totals) ? x.totals : {};
    return {
      rows: x.rows.filter(isObj).map(function (r) {
        return { id: int(r.id), n: name(r.name), q: int(r.qty), s: cents(r.sales), nt: cents(r.net), o: int(r.orders), rq: int(r.ref_qty),
                 st: r.stock === "outofstock" ? "out" : r.stock === "onbackorder" ? "back" : "" };
      }).filter(function (r) { return r.n; }).slice(0, MAX_TITLES),
      q: int(t.qty), s: cents(t.sales), nt: cents(t.net), o: int(t.orders)
    };
  }
  // store-pulse/stock → { threshold, low: { count, items }, out: { count, items } }
  function pStock(x) {
    if (!isObj(x)) return null;
    function list(o) { return isObj(o) && Array.isArray(o.items) ? o.items.filter(isObj).map(function (i) { return { id: int(i.id), n: name(i.title), s: int(i.stock) }; }).filter(function (i) { return i.n; }).slice(0, MAX_STOCK) : []; }
    return { th: int(x.threshold), lc: int(isObj(x.low) ? x.low.count : 0), oc: int(isObj(x.out) ? x.out.count : 0), low: list(x.low), out: list(x.out) };
  }
  // revenue-splitter/balances → { sales_since, beneficiaries: [{ name, sales, income, deductions, payments, remaining }] }
  function pSplits(x) {
    if (!isObj(x) || !Array.isArray(x.beneficiaries)) return null;
    return {
      since: ymd(x.sales_since),
      rows: x.beneficiaries.filter(isObj).map(function (b) {
        return { n: name(b.name), s: cents(b.sales), inc: cents(b.income), ded: cents(b.deductions), pay: cents(b.payments), rem: cents(b.remaining) };
      }).filter(function (b) { return b.n; }).slice(0, MAX_PARTNERS)
    };
  }
  // production-ledger/report → { period, currency, products: [...], totals, general, grand_total }
  function pCosts(x) {
    if (!isObj(x) || !isObj(x.totals)) return null;
    var t = x.totals, p = isObj(x.period) ? x.period : {};
    return {
      from: ymd(p.from), to: ymd(p.to), cur: CUR.test(x.currency || "") ? x.currency : "",
      rev: cents(t.revenue), ct: cents(t.costs_total), nt: cents(t.net), u: int(t.units),
      gen: cents(isObj(x.general) ? x.general.total : 0), all: cents(x.grand_total),
      rows: (Array.isArray(x.products) ? x.products : []).filter(isObj).map(function (r) {
        return { id: int(r.product_id), n: name(r.title), u: int(r.units), rev: cents(r.revenue), ct: cents(r.costs_total), nt: cents(r.net) };
      }).filter(function (r) { return r.n; }).slice(0, MAX_COST_ROWS)
    };
  }
  // trade-accounts/consignment-summary → { as_of, products: { <id>: [{ account, name, city, given, sold, returned, open, due, overdue, sold_value_c, collected_c, owed_c }] } }
  // summed per reseller (one row per shop that holds stock)
  function pStores(x, today) {
    if (!isObj(x) || !isObj(x.products)) return null;
    var by = {}, order = [];
    Object.keys(x.products).sort().forEach(function (pid) {
      var rows = x.products[pid];
      if (!Array.isArray(rows)) return;
      rows.filter(isObj).forEach(function (r) {
        var id = String(int(r.account)), n = name(r.name);
        if (!n) return;
        if (!has(by, id)) { by[id] = { id: id, n: n, city: name(r.city, 60), given: 0, sold: 0, ret: 0, open: 0, val: 0, col: 0, owed: 0, od: 0, due: "", t: 0 }; order.push(id); }
        var s = by[id];
        s.t++;
        s.given += int(r.given); s.sold += int(r.sold); s.ret += int(r.returned); s.open += int(r.open);
        s.val += r.sold_value_c !== undefined ? int(r.sold_value_c) : cents(r.sold_value);
        s.col += r.collected_c !== undefined ? int(r.collected_c) : cents(r.collected);
        s.owed += r.owed_c !== undefined ? int(r.owed_c) : cents(r.owed);
        var due = ymd(r.due);
        if (r.overdue === true || (due && today && due < today && int(r.open) > 0)) s.od++;
        if (due && int(r.open) > 0 && (!s.due || due < s.due)) s.due = due;
      });
    });
    return { asOf: ymd(x.as_of), rows: order.map(function (id) { return by[id]; }).slice(0, MAX_STORES) };
  }

  // GL-SYNC2 W6: orOS Connect 1.6's «dates» area (Pre-Orders + Events):
  // events { i, n, s "YYYY-MM-DDTHH:MM" local to the site, e, v venue,
  // c city, o online } and pre-orders { id, n, r release, pe end of
  // pre-order, st preorder|tba|released }, for Calendar. No addresses,
  // no links: Calendar opens Shop.
  var MAX_EV = 70, MAX_PRE = 200, DTL = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/;
  function dt(v) { var m = typeof v === "string" ? DTL.exec(v) : null; return m ? m[1] + "T" + m[2] : ""; }
  function nEv(r) {
    if (!isObj(r)) return null;
    var n = name(r.n !== undefined ? r.n : r.title), s = r.s !== undefined ? dt(r.s) : dt(r.start);
    if (!n || !s) return null;
    var v = isObj(r.venue) ? r.venue : {};
    return { i: int(r.i !== undefined ? r.i : r.id), n: n, s: s, e: r.e !== undefined ? dt(r.e) : dt(r.end),
             v: name(r.v !== undefined ? r.v : v.name, 80), c: name(r.c !== undefined ? r.c : v.city, 60), o: (r.o === 1 || r.online === true) ? 1 : 0 };
  }
  function nPre(r) {
    if (!isObj(r)) return null;
    var n = name(r.n !== undefined ? r.n : r.title), st = r.st !== undefined ? r.st : r.state;
    if (!n || ["preorder", "tba", "released"].indexOf(st) < 0) return null;
    return { id: int(r.id !== undefined ? r.id : r.product_id), n: n, r: ymd(r.r !== undefined ? r.r : r.release), pe: ymd(r.pe !== undefined ? r.pe : r.preorder_end), st: st };
  }
  function pDates(v) {
    if (!isObj(v)) return null;
    var ev = [], seen = {};
    [v.upcoming, v.past].forEach(function (b) {
      (isObj(b) && Array.isArray(b.events) ? b.events : []).forEach(function (r) {
        var e = nEv(r);
        if (e && !seen[e.i + "|" + e.s]) { seen[e.i + "|" + e.s] = 1; ev.push(e); }
      });
    });
    var pre = (isObj(v.preorders) && Array.isArray(v.preorders.products) ? v.preorders.products : []).map(nPre).filter(Boolean);
    if (!ev.length && !pre.length) return null;
    return { ev: ev.slice(0, MAX_EV), pre: pre.slice(0, MAX_PRE) };
  }

  // the digest → x (or null when it is not one)
  function parseDigest(d, today) {
    if (!isObj(d) || !isObj(d.areas)) return null;
    var a = d.areas, out = { on: [], err: {} };
    AREAS.forEach(function (k) {
      if (!has(a, k) || !isObj(a[k])) return;
      var v = a[k], r = null;
      if (k === "sales") {
        r = {};
        ["today", "month", "year"].forEach(function (s) { var p = pSales(v[s]); if (p) r[s] = p; });
        var dy = pDaily(v.daily);
        if (dy) r.daily = dy;
        if (!Object.keys(r).length) r = null;
      } else if (k === "titles") r = pTitles(v.year);
      else if (k === "stock") r = pStock(v.now);
      else if (k === "splits") r = pSplits(v.now);
      else if (k === "costs") r = pCosts(v.year);
      else if (k === "bookstores") r = pStores(v.now, today);
      if (r) { out[k === "bookstores" ? "stores" : k] = r; out.on.push(k); }
    });
    if (isObj(d.errors)) Object.keys(d.errors).sort().forEach(function (k) { if (isErrArea(k)) out.err[k] = code(d.errors[k]); });
    var dd = isObj(a.dates) ? pDates(a.dates) : null;
    if (dd) out.dates = dd;
    var cp = pCoupons(a.coupons), ct = pCarts(a.carts, false);
    if (cp) out.coupons = cp;
    if (ct) out.carts = ct;
    var site = siteOf(d.site);
    if (site) {
      out.site = site;
      var att = pinAtt(a.attention, site), wg = pinWg(a.widgets, site);
      if (att) out.att = att;
      if (wg) out.wg = wg;
    }
    return out;
  }

  // the answers of reqs() → an entry, or { fail: code } when even the
  // base could not be read. statusCode = orosLinks.statusCode.
  function fromAnswers(acct, res, now, today, statusCode) {
    if (!Array.isArray(res) || res.length < 6) return { fail: "network" };
    var c0 = statusCode(res[0]);
    if (c0) return { fail: c0 };
    var base = { today: parseSales(res[0].data), month: statusCode(res[1]) ? null : parseSales(res[1].data),
                 year: statusCode(res[2]) ? null : parseSales(res[2].data), top: statusCode(res[3]) ? [] : parseTop(res[3].data) };
    if (!base.today) return { fail: "server" };
    var cur = !statusCode(res[4]) && isObj(res[4].data) && CUR.test(res[4].data.code || "") ? res[4].data.code : "";
    var xc = statusCode(res[5]), x = null, xs = "";
    if (xc === "notfound") xs = "missing";
    else if (xc === "auth") xs = "auth";
    else if (xc) xs = "error";
    else { x = parseDigest(res[5].data, today); if (!x) xs = "error"; }
    return norm({ a: acct, m: now, cur: cur, base: base, xs: xs, x: x });
  }

  // ---------- canonical form, merge ----------
  function nSales(s) {
    if (!isObj(s)) return null;
    return { g: int(s.g), n: int(s.n), o: int(s.o), i: int(s.i), r: int(s.r) };
  }
  function pick(o, keys) {
    var out = {};
    keys.forEach(function (k) { if (has(o, k) && o[k] !== undefined) out[k] = o[k]; });
    return out;
  }
  // an entry in canonical key order, or null
  function norm(e) {
    if (!isObj(e) || typeof e.a !== "string" || !ACCT.test(e.a)) return null;
    var m = int(e.m);
    if (m <= 0) return null;
    var b = isObj(e.base) ? e.base : {};
    var out = {
      a: e.a, m: m, cur: CUR.test(e.cur || "") ? e.cur : "",
      base: { today: nSales(b.today), month: nSales(b.month), year: nSales(b.year),
              top: Array.isArray(b.top) ? b.top.filter(isObj).map(function (t) { return { id: int(t.id), n: name(t.n), q: int(t.q) }; }).filter(function (t) { return t.n; }).slice(0, MAX_TOP) : [] },
      xs: e.xs === "missing" || e.xs === "auth" || e.xs === "error" ? e.xs : "",
      x: null
    };
    if (isObj(e.x)) {
      var x = e.x, nx = { on: Array.isArray(x.on) ? AREAS.filter(function (k) { return x.on.indexOf(k) >= 0; }) : [], err: {} };
      if (isObj(x.err)) Object.keys(x.err).sort().forEach(function (k) { if (isErrArea(k)) nx.err[k] = code(x.err[k]); });
      if (isObj(x.sales)) {
        nx.sales = {};
        ["today", "month", "year"].forEach(function (k) {
          if (isObj(x.sales[k])) {
            var s = x.sales[k], o = { o: int(s.o), g: int(s.g), cu: int(s.cu), aov: int(s.aov), pe: int(s.pe), ca: int(s.ca), rf: int(s.rf), ra: int(s.ra) };
            if (s.own !== undefined) o.own = int(s.own);
            if (s.sh !== undefined) o.sh = int(s.sh);
            if (ymd(s.from)) o.from = s.from;
            if (ymd(s.to)) o.to = s.to;
            nx.sales[k] = o;
          }
        });
        var dy = nDaily(x.sales.daily);
        if (dy) nx.sales.daily = dy;
      }
      if (isObj(x.titles) && Array.isArray(x.titles.rows)) {
        nx.titles = { rows: x.titles.rows.filter(isObj).map(function (r) { return { id: int(r.id), n: name(r.n), q: int(r.q), s: int(r.s), nt: int(r.nt), o: int(r.o), rq: int(r.rq), st: r.st === "out" || r.st === "back" ? r.st : "" }; }).filter(function (r) { return r.n; }).slice(0, MAX_TITLES),
                      q: int(x.titles.q), s: int(x.titles.s), nt: int(x.titles.nt), o: int(x.titles.o) };
      }
      if (isObj(x.stock)) {
        var li = function (l) { return Array.isArray(l) ? l.filter(isObj).map(function (i) { return { id: int(i.id), n: name(i.n), s: int(i.s) }; }).filter(function (i) { return i.n; }).slice(0, MAX_STOCK) : []; };
        nx.stock = { th: int(x.stock.th), lc: int(x.stock.lc), oc: int(x.stock.oc), low: li(x.stock.low), out: li(x.stock.out) };
      }
      if (isObj(x.splits) && Array.isArray(x.splits.rows)) {
        nx.splits = { since: ymd(x.splits.since), rows: x.splits.rows.filter(isObj).map(function (r) { return { n: name(r.n), s: int(r.s), inc: int(r.inc), ded: int(r.ded), pay: int(r.pay), rem: int(r.rem) }; }).filter(function (r) { return r.n; }).slice(0, MAX_PARTNERS) };
      }
      if (isObj(x.costs)) {
        var c = x.costs;
        nx.costs = { from: ymd(c.from), to: ymd(c.to), cur: CUR.test(c.cur || "") ? c.cur : "", rev: int(c.rev), ct: int(c.ct), nt: int(c.nt), u: int(c.u), gen: int(c.gen), all: int(c.all),
                     rows: Array.isArray(c.rows) ? c.rows.filter(isObj).map(function (r) { return { id: int(r.id), n: name(r.n), u: int(r.u), rev: int(r.rev), ct: int(r.ct), nt: int(r.nt) }; }).filter(function (r) { return r.n; }).slice(0, MAX_COST_ROWS) : [] };
      }
      if (isObj(x.stores) && Array.isArray(x.stores.rows)) {
        nx.stores = { asOf: ymd(x.stores.asOf), rows: x.stores.rows.filter(isObj).map(function (s) {
          return { id: String(s.id || "").slice(0, 20), n: name(s.n), city: name(s.city, 60), given: int(s.given), sold: int(s.sold), ret: int(s.ret), open: int(s.open),
                   val: int(s.val), col: int(s.col), owed: int(s.owed), od: int(s.od), due: ymd(s.due), t: int(s.t) };
        }).filter(function (s) { return s.n; }).slice(0, MAX_STORES) };
      }
      if (isObj(x.dates)) {
        var dv = { ev: (Array.isArray(x.dates.ev) ? x.dates.ev : []).map(nEv).filter(Boolean).slice(0, MAX_EV),
                   pre: (Array.isArray(x.dates.pre) ? x.dates.pre : []).map(nPre).filter(Boolean).slice(0, MAX_PRE) };
        if (dv.ev.length || dv.pre.length) nx.dates = dv;
      }
      if (isObj(x.coupons) && Array.isArray(x.coupons.rows)) nx.coupons = pCoupons(x.coupons);
      if (isObj(x.carts)) nx.carts = pCarts(x.carts, true);
      var site = typeof x.site === "string" && SIG && /^[a-z0-9][a-z0-9.-]{0,62}$/.test(x.site) ? x.site : "";
      if (site) {
        nx.site = site;
        var att = pinAtt(x.att, site), wg = pinWg(x.wg, site);
        if (att) nx.att = att;
        if (wg) nx.wg = wg;
      }
      out.x = pick(nx, ["on", "err", "sales", "titles", "stock", "splits", "costs", "stores", "dates", "coupons", "carts", "site", "att", "wg"]);
    }
    return out;
  }
  function empty() { return { v: VER, shops: {} }; }
  function normalize(d) {
    var out = empty();
    if (!isObj(d) || !isObj(d.shops)) return out;
    Object.keys(d.shops).sort().forEach(function (k) {
      var e = norm(d.shops[k]);
      if (e && e.a === k) out.shops[k] = e;
    });
    return out;
  }
  function serialize(d) { return JSON.stringify(normalize(d)); }
  // per shop the newer read wins whole; equal times → the larger JSON
  function merge(a, b) {
    var A = normalize(a), B = normalize(b), out = empty();
    var keys = Object.keys(A.shops).concat(Object.keys(B.shops)).filter(function (k, i, l) { return l.indexOf(k) === i; }).sort();
    keys.forEach(function (k) {
      var x = A.shops[k], y = B.shops[k];
      if (!x || !y) { out.shops[k] = x || y; return; }
      if (x.m !== y.m) { out.shops[k] = x.m > y.m ? x : y; return; }
      var jx = JSON.stringify(x), jy = JSON.stringify(y);
      out.shops[k] = jx >= jy ? x : y;
    });
    return out;
  }
  function put(d, entry) {
    var out = normalize(d), e = norm(entry);
    if (e) out.shops[e.a] = e;
    return out;
  }

  // ---------- views ----------
  // the figures to show for a period: the plugin's (paid orders, own
  // rules) when present, else WooCommerce's report
  function period(e, k) {
    if (!e) return null;
    var xs = e.x && e.x.sales && e.x.sales[k];
    if (xs) return { src: "x", o: xs.o, g: xs.g, cu: xs.cu, aov: xs.aov, pe: xs.pe, ca: xs.ca, rf: xs.rf, ra: xs.ra, own: xs.own };
    var b = e.base && e.base[k];
    if (b) return { src: "base", o: b.o, g: b.g, n: b.n, i: b.i, r: b.r, aov: b.o ? Math.round(b.g / b.o) : 0 };
    return null;
  }
  // the products of this year, best first (plugin rows, else top sellers)
  function products(e) {
    if (!e) return [];
    if (e.x && e.x.titles) return e.x.titles.rows.slice().sort(function (p, q) { return q.q - p.q || q.s - p.s || (p.n < q.n ? -1 : p.n > q.n ? 1 : 0); });
    return (e.base && e.base.top || []).map(function (t) { return { id: t.id, n: t.n, q: t.q }; });
  }
  // partners with money still owed first
  function partners(e) {
    if (!e || !e.x || !e.x.splits) return [];
    return e.x.splits.rows.slice().sort(function (p, q) { return q.rem - p.rem || (p.n < q.n ? -1 : p.n > q.n ? 1 : 0); });
  }
  function stores(e) {
    if (!e || !e.x || !e.x.stores) return [];
    return e.x.stores.rows.slice().sort(function (p, q) { return q.od - p.od || q.owed - p.owed || q.open - p.open || (p.n < q.n ? -1 : p.n > q.n ? 1 : 0); });
  }
  // which tabs have something to show (a shop without consignments
  // never sees that tab)
  function tabs(e) {
    var t = ["today", "money", "products"];
    if (e && e.x && e.x.splits && e.x.splits.rows.length) t.push("partners");
    if (e && e.x && e.x.stores && e.x.stores.rows.length) t.push("stores");
    return t;
  }
  // is the entry due for a new read?
  function stale(e, now) { return !e || now - e.m >= PULL_MS; }
  // SHOP-BG: a last read older than a day (the app says so)
  var OLD_MS = 24 * 60 * 60 * 1000;
  function old(e, now) { return !!e && now - e.m >= OLD_MS; }
  // does the shop's figure need the extras plugin? → the areas missing
  function missing(e) {
    if (!e || !e.x) return AREAS.slice();
    return AREAS.filter(function (k) { return e.x.on.indexOf(k) < 0; });
  }

  // a fold for search (accents off, final sigma)
  // i18n-inline-ok: final sigma folded for name matching, data not text
  function fold(s) { return String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/ς/g, "σ"); }

  // ---------- FBP W3: the fixed book price (ν. 4549/2018), read only ----------
  // rows = OrosPublishCore.fpList(): book formats still inside their 18
  // months. The shop's products are asked for by SKU = the format's ISBN
  // (as written and as 13 digits); nothing is written to the shop and
  // nothing is kept (device-local, this session only).
  var FP_MAX = 30;                       // asks per read (3 calls of 10)
  function fpDigits(v) { return String(v || "").replace(/[\s-]/g, ""); }
  function fpIndex(rows) {
    var idx = {};
    (rows || []).forEach(function (r) {
      var k = r && fpDigits(r.isbn);
      if (k && /^97[89]\d{10}$/.test(k) && !has(idx, k) && r.floor > 0) idx[k] = r;
    });
    return idx;
  }
  function fpReqs(idx) {
    var skus = [];
    Object.keys(idx || {}).forEach(function (k) {
      var raw = String(idx[k].isbn || "").replace(/\s/g, "");
      [k, raw].forEach(function (s) { if (/^[0-9-]{13,17}$/.test(s) && skus.indexOf(s) < 0) skus.push(s); });
    });
    skus = skus.slice(0, FP_MAX);
    var out = [];
    for (var i = 0; i < skus.length; i += 10)
      out.push(skus.slice(i, i + 10).map(function (s) { return { m: "GET", path: "/products?sku=" + s + "&per_page=5" }; }));
    return out;
  }
  // answers (any order, failures skipped) → products under the floor:
  // [{ id, n (product), t (title), p (price, cents), f (floor, cents), until, sale }]
  function fpShop(idx, res, statusCode) {
    var out = [], seen = {};
    (res || []).forEach(function (a) {
      if (!a || (statusCode && statusCode(a)) || !Array.isArray(a.data)) return;
      a.data.forEach(function (x) {
        if (!isObj(x)) return;
        var k = fpDigits(x.sku), r = k && has(idx, k) ? idx[k] : null, id = int(x.id);
        if (!r || seen[id] || (x.status && x.status !== "publish")) return;
        seen[id] = true;
        var p = cents(x.price), f = Math.round(r.floor * 100);
        if (p > 0 && p < f) out.push({ id: id, n: name(x.name) || r.t, t: r.t, p: p, f: f, until: r.until, sale: x.on_sale === true });
      });
    });
    return out.sort(function (a, b) { return a.until < b.until ? -1 : a.until > b.until ? 1 : a.n.localeCompare(b.n); });
  }

  // SHOP-NEW (study Wave E): how many orders came in since this device
  // last looked. seen = { d: day, o: today's orders then } (device-local),
  // e = the shop's entry, today = "YYYY-MM-DD". The first look tells
  // nothing (no flood of old orders); a new day counts all of today's;
  // an entry not read today, or a clock that went back, tells nothing.
  // → { seen: what to keep, n: new orders, o: today's orders, g: today's gross }
  function orderNews(e, seen, today) {
    var p = period(e, "today");
    if (!p || !YMD.test(today || "") || dayOf(new Date(e.m)) !== today) return { seen: seen || null, n: 0, o: 0, g: 0 };
    var o = Math.max(0, int(p.o)), next = { d: today, o: o }, n = 0;
    var ok = seen && typeof seen === "object" && YMD.test(seen.d || "") && isFinite(seen.o);
    if (ok && seen.d === today) n = Math.max(0, o - int(seen.o));
    else if (ok && seen.d < today) n = o;
    else if (ok) return { seen: seen, n: 0, o: o, g: int(p.g) };
    return { seen: next, n: n, o: o, g: int(p.g) };
  }

  var api = {
    orderNews: orderNews,
    VER: VER, KEY: KEY, AREAS: AREAS, PIN_AREAS: PIN_AREAS, PULL_MS: PULL_MS,
    cents: cents, name: name, dayOf: dayOf,
    reqs: reqs, parseSales: parseSales, parseTop: parseTop, parseDigest: parseDigest, fromAnswers: fromAnswers,
    empty: empty, normalize: normalize, serialize: serialize, merge: merge, put: put,
    period: period, pDates: pDates, products: products, partners: partners, stores: stores, tabs: tabs, stale: stale, old: old, OLD_MS: OLD_MS, missing: missing, fold: fold,
    FP_MAX: FP_MAX, fpIndex: fpIndex, fpReqs: fpReqs, fpShop: fpShop
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OrosShopCore = api;
})(typeof window !== "undefined" ? window : this);
