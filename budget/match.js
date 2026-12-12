// ============================================================
// orOS Budget — which bank line paid what (budget/match.js)
// i18n-inline-ok: Greek letter maps and payment/receipt words are matching data, no UI text
// LINK-1 (10.22.00, Chris 2026-12-12 cards, «Αλάνθαστο Budget»
// proposals 2 and 3). Pure, read only: nothing here changes data.
//
//   invoiceLinks(txs, inv, opts) — each payment recorded in Invoices on
//     an issued document (invoice, receipt, one issued elsewhere) → the
//     Budget income line that brought that money: the same amount (what
//     was paid, after withholding), at most 10 days apart, the client's
//     name in the bank's text (or the only line and the only payment of
//     that amount in those days). A receipt that no single line pays (a
//     «σύνολο πωλήσεων» receipt, e.g. ΑΛΠ0666 377 €) is the sum of
//     several earlier lines of one account in a row: they are linked to
//     it, and it is never new income of its own.
//   orderPays(txs, accs, feeds) — each shop order (Production Ledger,
//     src "pl", l-pl-…-o<number>) → the line that paid it: the order's
//     number in a line's text, or its amount on an account its payment
//     method names (Viva Wallet → «Viva Business», PayPal → PayPal),
//     paid 1 day before to 7 days after. Cash on delivery comes in lump
//     sums from the courier: those orders wait (cod: true).
//
// txs = Budget's live entries; inv = oros-invoices-data as stored.
// ============================================================
(function (root) {
  "use strict";

  var DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  var INV_DAYS = 10, ORDER_BEFORE = 1, ORDER_AFTER = 7, GROUP_DAYS = 45, GROUP_MAX = 60;
  var OWES = { inv: 1, rcpt: 1, ext: 1 };
  var LOOK = { "α": "a", "β": "b", "ε": "e", "ζ": "z", "η": "h", "ι": "i", "κ": "k", "μ": "m", "ν": "n", "ο": "o", "ρ": "p", "τ": "t", "υ": "y", "χ": "x" };
  var LAT = { "α": "a", "β": "v", "γ": "g", "δ": "d", "ε": "e", "ζ": "z", "η": "i", "θ": "th", "ι": "i", "κ": "k", "λ": "l", "μ": "m", "ν": "n", "ξ": "x", "ο": "o", "π": "p", "ρ": "r", "σ": "s", "τ": "t", "υ": "y", "φ": "f", "χ": "ch", "ψ": "ps", "ω": "o" };
  var SKIP = { ike: 1, epe: 1, ltd: 1, oe: 1, ee: 1, ae: 1, the: 1, and: 1, kai: 1, apo: 1, pros: 1, iris: 1, sepa: 1, transfer: 1, emvasma: 1, metafora: 1, plirom: 1, pliromi: 1, payment: 1, credit: 1, bank: 1, www: 1, com: 1 };
  var PM_SKIP = { card: 1, cards: 1, credit: 1, debit: 1, wallet: 1, payment: 1, payments: 1, bank: 1, transfer: 1,
    business: 1, account: 1, online: 1, direct: 1, gateway: 1, checkout: 1, "καρτα": 1, "πληρωμη": 1, "τραπεζα": 1, "μεταφορα": 1 };
  var COD_RE = /(αντικαταβολ|cash on delivery|\bcod\b|μετρητα κατα την παραδοση)/;
  var SALES_RE = /(συνολο πωλησεων|συνολο ημερασ|πωλησεισ λιανικ|z report)/;

  function fold(s) {
    return String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/ς/g, "σ").replace(/\s+/g, " ").trim();
  }
  function days(a) {
    var m = DAY_RE.exec(a || "") ? a.split("-") : null;
    return m ? Math.round(Date.UTC(+m[0], +m[1] - 1, +m[2]) / 864e5) : NaN;
  }
  // A name's words, each in Latin letters (a Greek word as it sounds,
  // a word of mixed look-alike letters as it looks): «Γαντζούδης» and
  // «GANTZOUDIS» share «gantzoudis»'s first 5 letters.
  function words(s) {
    var out = [];
    fold(s).split(/[^a-z0-9α-ω]+/).forEach(function (w) {
      if (!w) return;
      var mixed = /[a-z]/.test(w) && /[α-ω]/.test(w);
      var v = w.replace(/[α-ω]/g, function (c) { return (mixed ? LOOK[c] : LAT[c]) || ""; });
      if (v.length >= 4 && !/^\d+$/.test(v) && !SKIP[v]) out.push(v.slice(0, 5));
    });
    return out;
  }
  function nameIn(name, text) {
    var a = words(name);
    if (!a.length) return false;
    var b = {};
    words(text).forEach(function (w) { b[w] = 1; });
    return a.some(function (w) { return b[w]; });
  }
  function live(list) { return (Array.isArray(list) ? list : []).filter(function (x) { return x && typeof x === "object" && typeof x.id === "string" && !x.del; }); }
  function text(x) { return String((x.ot || "") + " " + (x.n || "")); }
  // a line that can be money paid in: an income in an account or typed
  // (not a Ledger record, not a linked entry of another app)
  function payLine(x) { return x && x.k === "i" && typeof x.d === "string" && x.id.indexOf("l-") !== 0 && x.a > 0; }

  function invoiceLinks(txs, inv, opts) {
    opts = opts || {};
    var docs = {}, out = { links: [], unmatched: [] };
    live(inv && inv.docs).forEach(function (d) { if (OWES[d.kind] && d.st !== "draft" && d.st !== "void") docs[d.id] = d; });
    var pays = live(inv && inv.pays).filter(function (p) { return docs[p.doc] && typeof p.amt === "number" && p.amt > 0 && DAY_RE.test(p.date || ""); })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1; });
    var lines = (txs || []).filter(payLine).sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : a.id < b.id ? -1 : 1; });
    var used = {}, cand = {};
    function near(p) {
      var pd = days(p.date);
      return lines.filter(function (x) { return !used[x.id] && x.a === p.amt && Math.abs(days(x.d) - pd) <= INV_DAYS; });
    }
    // 1. the client's name in the text; 2. the only line and the only payment
    var rest = [];
    pays.forEach(function (p) {
      var d = docs[p.doc], who = d.c && d.c.name ? d.c.name : "";
      var hit = near(p).filter(function (x) { return who && nameIn(who, text(x)); })
        .sort(function (a, b) { return Math.abs(days(a.d) - days(p.date)) - Math.abs(days(b.d) - days(p.date)) || (a.d < b.d ? -1 : 1); })[0];
      if (hit) { used[hit.id] = 1; out.links.push(link(p, d, [hit], "name")); }
      else rest.push(p);
    });
    rest.forEach(function (p) { cand[p.id] = near(p); });
    var after = [];
    rest.forEach(function (p) {
      var c = cand[p.id].filter(function (x) { return !used[x.id]; });
      var rivals = rest.filter(function (q) { return q !== p && cand[q.id].some(function (x) { return c.length === 1 && x.id === c[0].id; }); });
      if (c.length === 1 && !rivals.length) { used[c[0].id] = 1; out.links.push(link(p, docs[p.doc], c, "amount")); }
      else after.push(p);
    });
    // 3. a receipt for many sales: lines of one account in a row, the
    // last on or before its day, adding up to it
    after.forEach(function (p) {
      var d = docs[p.doc], grp = d.kind === "rcpt" || SALES_RE.test(fold((d.notes || "") + " " + (d.c && d.c.name || ""))) ? group(p) : null;
      if (grp) { grp.forEach(function (x) { used[x.id] = 1; }); out.links.push(link(p, d, grp, "sum")); }
      else out.unmatched.push({ doc: d.id, num: d.num || "", client: d.c && d.c.name || "", pay: p.id, date: p.date, amount: p.amt });
    });
    function group(p) {
      var pd = days(p.date), byAc = {};
      lines.forEach(function (x) {
        if (used[x.id] || !x.ac) return;
        var gap = pd - days(x.d);
        if (gap < 0 || gap > GROUP_DAYS) return;
        (byAc[x.ac] = byAc[x.ac] || []).push(x);
      });
      var best = null;
      Object.keys(byAc).sort().forEach(function (ac) {
        var l = byAc[ac];
        for (var end = l.length - 1; end >= 0 && !best; end--) {
          var sum = 0;
          for (var i = end; i >= 0 && end - i < GROUP_MAX; i--) {
            sum += l[i].a;
            if (sum === p.amt && end > i) { best = l.slice(i, end + 1); break; }
            if (sum > p.amt) break;
          }
        }
      });
      return best;
    }
    function link(p, d, ls, by) {
      var o = { doc: d.id, num: d.num || "", client: d.c && d.c.name || "", pay: p.id, date: p.date, amount: p.amt, lines: ls.map(function (x) { return x.id; }), by: by };
      var dm = d.kind === "ext" ? (typeof d.dm === "string" ? d.dm : "") : (opts.serArea && d.ser && Object.prototype.hasOwnProperty.call(opts.serArea, d.ser) ? opts.serArea[d.ser] : "");
      if (dm) o.dm = dm;
      return o;
    }
    out.used = used;
    return out;
  }

  // LINK-5: each payment of a received invoice (Invoices' bills) → the
  // Budget expense line that paid it: the line it names (bl), else the
  // same amount at most 10 days apart with the supplier's name in the
  // text, else the only line and the only payment of that amount.
  function billLinks(txs, inv) {
    var bills = {}, out = { links: [], unmatched: [] }, used = {};
    live(inv && inv.bills).forEach(function (b) { bills[b.id] = b; });
    var pays = live(inv && inv.bpays).filter(function (p) { return bills[p.bill] && typeof p.amt === "number" && p.amt > 0 && DAY_RE.test(p.date || ""); })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1; });
    var lines = (txs || []).filter(function (x) { return x && x.k === "o" && typeof x.d === "string" && x.id.indexOf("l-") !== 0 && x.a > 0; });
    var byId = {};
    lines.forEach(function (x) { byId[x.id] = x; });
    function link(p, ls, by) { var b = bills[p.bill]; return { bill: b.id, num: b.num || "", supplier: b.sup && b.sup.name || "", pay: p.id, date: p.date, amount: p.amt, lines: ls.map(function (x) { return x.id; }), by: by }; }
    var rest = [];
    pays.forEach(function (p) {
      var x = typeof p.bl === "string" ? byId[p.bl] : null;
      if (x && !used[x.id]) { used[x.id] = 1; out.links.push(link(p, [x], "line")); } else rest.push(p);
    });
    function near(p) { var pd = days(p.date); return lines.filter(function (x) { return !used[x.id] && x.a === p.amt && Math.abs(days(x.d) - pd) <= INV_DAYS; }); }
    var after = [];
    rest.forEach(function (p) {
      var who = bills[p.bill].sup && bills[p.bill].sup.name || "";
      var hit = near(p).filter(function (x) { return who && nameIn(who, text(x)); })[0];
      if (hit) { used[hit.id] = 1; out.links.push(link(p, [hit], "name")); } else after.push(p);
    });
    var cand = {};
    after.forEach(function (p) { cand[p.id] = near(p); });
    after.forEach(function (p) {
      var c = cand[p.id].filter(function (x) { return !used[x.id]; });
      var rival = c.length === 1 && after.some(function (q) { return q !== p && cand[q.id].some(function (x) { return x.id === c[0].id; }); });
      if (c.length === 1 && !rival) { used[c[0].id] = 1; out.links.push(link(p, c, "amount")); }
      else { var b = bills[p.bill]; out.unmatched.push({ bill: b.id, num: b.num || "", supplier: b.sup && b.sup.name || "", pay: p.id, date: p.date, amount: p.amt }); }
    });
    out.used = used;
    return out;
  }

  function pmWords(n) {
    var i = String(n || "").indexOf(" · ");
    return i < 0 ? "" : fold(n.slice(i + 3));
  }
  function orderPays(txs, accs, feeds) {
    var out = { links: [], waiting: [] }, used = {};
    var hay = {};
    (accs || []).forEach(function (a) {
      if (!a || typeof a.id !== "string") return;
      hay[a.id] = fold([a.n].concat((feeds || []).filter(function (f) { return f && f.ac === a.id; }).map(function (f) { return (f.bk || "") + " " + (f.nm || ""); })).join(" "));
    });
    var lines = (txs || []).filter(payLine);
    var orders = (txs || []).filter(function (x) { return x && x.src === "pl" && x.k === "i" && /-o\d+$/.test(x.id || "") && DAY_RE.test(x.d || "") && !x.ac; })
      .sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : a.id < b.id ? -1 : 1; });
    // 1. the order's number in a line's text (a transfer with the order as reference)
    var rest = [];
    orders.forEach(function (o) {
      var num = /-o(\d+)$/.exec(o.id)[1], re = new RegExp("(^|\\D)" + num + "(\\D|$)");
      var hit = lines.filter(function (x) { return !used[x.id] && re.test(text(x)) && Math.abs(days(x.d) - days(o.d)) <= 31; })[0];
      if (hit) { used[hit.id] = 1; out.links.push({ order: o.id, line: hit.id, by: "number" }); }
      else rest.push(o);
    });
    // 2. its amount on an account its payment method names
    rest.forEach(function (o) {
      var pm = pmWords(o.n);
      if (COD_RE.test(pm)) { out.waiting.push({ order: o.id, cod: true }); return; }
      var ws = pm.split(/[^a-z0-9α-ω]+/).filter(function (w) { return w.length >= 4 && !PM_SKIP[w]; });
      var od = days(o.d);
      var hit = lines.filter(function (x) {
        if (used[x.id] || x.a !== o.a || !x.ac || !hay[x.ac]) return false;
        var g = days(x.d) - od;
        return g >= -ORDER_BEFORE && g <= ORDER_AFTER && (!ws.length || ws.some(function (w) { return hay[x.ac].indexOf(w) >= 0; }));
      }).sort(function (a, b) { return Math.abs(days(a.d) - od) - Math.abs(days(b.d) - od) || (a.d < b.d ? -1 : 1); })[0];
      if (hit) { used[hit.id] = 1; out.links.push({ order: o.id, line: hit.id, by: "amount" }); }
      else out.waiting.push({ order: o.id });
    });
    out.used = used;
    return out;
  }

  // MC-1 (10.22.00, «Αλάνθαστο Budget» proposal 7): what still keeps
  // month mk ("YYYY-MM") from closing. o = { accs, feeds, inv, stale
  // (accounts whose feed stopped), balances (accounts whose bank balance
  // differs from Budget's on its day) }. Every count 0 → ok.
  function monthChecks(txs, mk, o) {
    o = o || {};
    var acc = {};
    (o.accs || []).forEach(function (a) { if (a && typeof a.id === "string") acc[a.id] = 1; });
    var inMk = function (d) { return typeof d === "string" && d.slice(0, 7) === mk; };
    var r = { uncategorised: 0, orders_without_payment: 0, invoice_payments_without_line: 0, received_payments_without_line: 0,
              stale_feeds: o.stale || 0, balance_differences: o.balances || 0 };
    var byId = {};
    (txs || []).forEach(function (x) {
      if (!x || typeof x.id !== "string") return;
      byId[x.id] = x;
      if (!inMk(x.d) || (x.src === "pl" && !(x.ac && acc[x.ac]))) return;   // PL-INFO: a Ledger record counts nowhere
      if (!x.c) r.uncategorised++;
    });
    orderPays(txs, o.accs, o.feeds).waiting.forEach(function (w) { var x = byId[w.order]; if (x && inMk(x.d) && !w.cod) r.orders_without_payment++; });
    if (o.inv) {
      invoiceLinks(txs, o.inv, {}).unmatched.forEach(function (u) { if (inMk(u.date)) r.invoice_payments_without_line++; });
      billLinks(txs, o.inv).unmatched.forEach(function (u) { if (inMk(u.date)) r.received_payments_without_line++; });
    }
    r.ok = !Object.keys(r).some(function (k) { return r[k]; });
    return r;
  }
  // The income, expenses and entries of a month as Budget counts them
  // (PL-INFO: a Ledger record outside an account counts nowhere).
  function monthTotals(txs, mk, accs) {
    var acc = {}, t = { i: 0, o: 0, n: 0 };
    (accs || []).forEach(function (a) { if (a && typeof a.id === "string") acc[a.id] = 1; });
    (txs || []).forEach(function (x) {
      if (!x || typeof x.d !== "string" || x.d.slice(0, 7) !== mk || (x.src === "pl" && !(x.ac && acc[x.ac]))) return;
      if (x.k === "i") t.i += x.a || 0; else if (x.k === "o") t.o += x.a || 0;
      t.n++;
    });
    return t;
  }
  // A closed month's changes since: its entries changed after it closed,
  // and whether its totals are still those it closed with.
  function afterClose(txs, c, accs) {
    var ids = (txs || []).filter(function (x) { return x && typeof x.d === "string" && x.d.slice(0, 7) === c.id && x.m > c.t; }).map(function (x) { return x.id; });
    var now = monthTotals(txs, c.id, accs);
    return { changed: ids, totals_same: now.i === c.i && now.o === c.o && now.n === c.n, now: now };
  }

  var api = { words: words, nameIn: nameIn, invoiceLinks: invoiceLinks, billLinks: billLinks, orderPays: orderPays, monthChecks: monthChecks, monthTotals: monthTotals, afterClose: afterClose };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OrosBudgetMatch = api;
})(typeof window !== "undefined" ? window : this);
