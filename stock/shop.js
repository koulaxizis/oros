// ============================================================
// orOS Stock — the shop (stock/shop.js, v1.0.0)
// Stock ↔ a WooCommerce shop connected in Settings › Connected
// services. Everything goes through the shell's orosLinks (keys
// sealed there, calls checked there); this file never sees a key.
//   Products: get the shop's products (simple + variations) as a
//     Stock import (links/woo.js productPlan; matched by the id made
//     for that shop product, then SKU, then name), optionally with a
//     stock count to the shop's quantities. Then the differences:
//     send this app's quantity to the shop, or take the shop's (a
//     stock count line).
//   Orders: the shop's recent orders, live (nothing stored). Per
//     order: record the sale in Stock (BR-ST-OUT prefill, src
//     "woo:<account>-<order>" so a second time is flagged), make an
//     invoice (Invoices {new}), log it in CRM (BR-CRM-MAIL), add it to
//     Budget (BR-B1), mark it completed in the shop.
// Writes to the shop happen only on a button, never in the
// background. Everything from the shop is plain text (textContent).
// Loaded by stock/index.html after links/core.js and links/woo.js;
// stock.js calls window.OrosStockShop.open(api).
// ============================================================
(function () {
  "use strict";

  var W = window.OrosLinksWoo, L = window.OrosLinksCore;

  var STR = {
    en: {
      title: "Shop", products: "Products", orders: "Orders",
      none: "No shop connected yet. Connect your WooCommerce shop in Settings › Connected services.",
      connect: "Open Connected services", acct: "Shop",
      noKeys: "This device doesn't have the shop's keys yet. Enter them in Settings › Connected services.",
      get: "Get products from the shop", getting: "Reading the shop… {n} products",
      autoDone: "{n} paid shop orders recorded as sales", autoNoSave: "Stock could not keep when it last read the shop on this device.",
      onlyPub: "Only published products ({n} of {all}; drafts and private ones stay out)", brand: "Brand", allBrands: "All brands",
      plan: "{n} products in the shop: {a} new, {u} changed, {s} the same here.",
      setQty: "Also set the quantities here to the shop's ({n} products)",
      import: "Import into Stock", imported: "{a} added, {u} updated",
      nothing: "Everything is already here.",
      diffTitle: "Quantities that differ", diffNone: "Quantities here and in the shop match.",
      diffHint: "Only products whose stock the shop manages. The shop keeps whole units.",
      here: "here {q}", shop: "shop {q}",
      send: "Send to shop", take: "Take the shop's", sendAll: "Send all to the shop",
      sent: "Sent to the shop: {n}", sendFail: "{n} could not be sent",
      took: "Counted at the shop's quantity", countRef: "WooCommerce",
      importFirst: "Import the products first: these shop products aren't in Stock yet.",
      ord: "Status", ordOpen: "To process", ordDone: "Completed", ordBack: "Cancelled or refunded", ordAll: "All",
      ordLoad: "Show orders", ordLoading: "Reading orders…", ordNone: "No orders in the last 30 days.",
      ordDays: "Last 30 days, newest first.",
      recSale: "Record the sale", recorded: "Sale recorded", invoice: "Invoice", crm: "Customer in CRM",
      budget: "Add to Budget", complete: "Mark completed", completeQ: "Mark order #{n} completed in the shop? The customer may get an e-mail from the shop.",
      completed: "Order #{n} is completed", noCode: "Without a code in Stock: {list}",
      shipping: "Shipping", st_pending: "Pending payment", "st_processing": "Processing", "st_on-hold": "On hold",
      st_completed: "Completed", st_cancelled: "Cancelled", st_refunded: "Refunded", st_failed: "Failed",
      close: "Close", yes: "Yes", cancel: "Cancel",
      "err.offline": "You are offline.", "err.auth": "The shop refused the keys. Check them in Settings › Connected services.",
      "err.notfound": "The shop's REST API was not found at this address.", "err.network": "The shop could not be reached.",
      "err.relay": "The shop does not answer this browser and the orOS relay did not answer either.",
      "err.server": "The shop answered with an error.", "err.busy": "The shop asks to wait a little.",
      "err.keys": "This device doesn't have the shop's keys.", "err.denied": "orOS does not allow that call.",
      "err.gone": "This shop was disconnected.", "err.bad": "Something went wrong."
    },
    el: {
      title: "Κατάστημα", products: "Προϊόντα", orders: "Παραγγελίες",
      none: "Δεν έχεις συνδέσει κατάστημα ακόμα. Σύνδεσε το WooCommerce σου στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες.",
      connect: "Άνοιγμα: Συνδεδεμένες υπηρεσίες", acct: "Κατάστημα",
      noKeys: "Αυτή η συσκευή δεν έχει ακόμα τα κλειδιά του καταστήματος. Πέρασέ τα στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες.",
      get: "Φέρε τα προϊόντα του καταστήματος", getting: "Διαβάζω το κατάστημα… {n} προϊόντα",
      autoDone: "{n} πληρωμένες παραγγελίες του καταστήματος καταγράφηκαν ως πωλήσεις", autoNoSave: "Το Απόθεμα δεν μπόρεσε να κρατήσει πότε διάβασε τελευταία το κατάστημα σε αυτή τη συσκευή.",
      onlyPub: "Μόνο τα δημοσιευμένα προϊόντα ({n} από {all}· τα πρόχειρα και τα ιδιωτικά μένουν έξω)", brand: "Μάρκα", allBrands: "Όλες οι μάρκες",
      plan: "{n} προϊόντα στο κατάστημα: {a} νέα, {u} με αλλαγές, {s} ίδια με εδώ.",
      setQty: "Να γίνουν και οι ποσότητες εδώ ίδιες με του καταστήματος ({n} προϊόντα)",
      import: "Εισαγωγή στο Απόθεμα", imported: "{a} νέα, {u} ενημερώθηκαν",
      nothing: "Όλα υπάρχουν ήδη εδώ.",
      diffTitle: "Ποσότητες που διαφέρουν", diffNone: "Οι ποσότητες εδώ και στο κατάστημα συμφωνούν.",
      diffHint: "Μόνο προϊόντα των οποίων το απόθεμα διαχειρίζεται το κατάστημα. Το κατάστημα κρατά ακέραιες μονάδες.",
      here: "εδώ {q}", shop: "κατάστημα {q}",
      send: "Στείλε στο κατάστημα", take: "Πάρε του καταστήματος", sendAll: "Στείλε όλα στο κατάστημα",
      sent: "Στάλθηκαν στο κατάστημα: {n}", sendFail: "{n} δεν στάλθηκαν",
      took: "Καταμετρήθηκε στην ποσότητα του καταστήματος", countRef: "WooCommerce",
      importFirst: "Κάνε πρώτα εισαγωγή: αυτά τα προϊόντα του καταστήματος δεν είναι ακόμα στο Απόθεμα.",
      ord: "Κατάσταση", ordOpen: "Προς εκτέλεση", ordDone: "Ολοκληρωμένες", ordBack: "Ακυρωμένες ή με επιστροφή", ordAll: "Όλες",
      ordLoad: "Δείξε τις παραγγελίες", ordLoading: "Διαβάζω τις παραγγελίες…", ordNone: "Καμία παραγγελία τις τελευταίες 30 ημέρες.",
      ordDays: "Τελευταίες 30 ημέρες, οι νεότερες πρώτες.",
      recSale: "Καταχώριση πώλησης", recorded: "Η πώληση καταχωρίστηκε", invoice: "Παραστατικό", crm: "Πελάτης στο CRM",
      budget: "Στα Έσοδα & Έξοδα", complete: "Ολοκλήρωση", completeQ: "Να ολοκληρωθεί η παραγγελία #{n} στο κατάστημα; Ο πελάτης μπορεί να πάρει e-mail από το κατάστημα.",
      completed: "Η παραγγελία #{n} ολοκληρώθηκε", noCode: "Χωρίς κωδικό στο Απόθεμα: {list}",
      shipping: "Μεταφορικά", st_pending: "Αναμονή πληρωμής", "st_processing": "Σε επεξεργασία", "st_on-hold": "Σε αναμονή",
      st_completed: "Ολοκληρωμένη", st_cancelled: "Ακυρωμένη", st_refunded: "Επιστράφηκε", st_failed: "Απέτυχε",
      close: "Κλείσιμο", yes: "Ναι", cancel: "Άκυρο",
      "err.offline": "Είσαι εκτός σύνδεσης.", "err.auth": "Το κατάστημα δεν δέχτηκε τα κλειδιά. Έλεγξέ τα στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες.",
      "err.notfound": "Δεν βρέθηκε το REST API του καταστήματος σε αυτή τη διεύθυνση.", "err.network": "Το κατάστημα δεν απάντησε.",
      "err.relay": "Το κατάστημα δεν απαντά σε αυτόν τον browser και δεν απάντησε ούτε το relay του orOS.",
      "err.server": "Το κατάστημα απάντησε με σφάλμα.", "err.busy": "Το κατάστημα ζητά λίγη αναμονή.",
      "err.keys": "Αυτή η συσκευή δεν έχει τα κλειδιά του καταστήματος.", "err.denied": "Το orOS δεν επιτρέπει αυτή την κλήση.",
      "err.gone": "Αυτό το κατάστημα αποσυνδέθηκε.", "err.bad": "Κάτι πήγε στραβά."
    }
  };

  function links() {
    try { return window.parent && window.parent !== window && window.parent.orosLinks && typeof window.parent.orosLinks.list === "function" ? window.parent.orosLinks : null; }
    catch (e) { return null; }
  }
  function available() { return !!(links() && W && L); }

  // per session: what the last read of each shop gave
  var cache = { acct: "", products: null, plan: null, orders: null, ost: "open", filt: { pub: true, brand: 0 } };

  function open(api) {
    // orosI18n (../i18n.js): the full language code, a pack language included.
    var LANG = window.orosI18n ? window.orosI18n.lang() : (api.lang === "el" ? "el" : "en");
    var LOCALE = window.orosI18n ? window.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB");
    // shared modules (links/woo.js) pick between their en/el texts
    var BASE = LANG === "el" ? "el" : "en";
    if (window.orosI18n && !STR[LANG]) window.orosI18n.table(STR, "stock", LANG);
    function t(k, vars) {
      var tb = STR[LANG] || STR.en;
      var s = tb[k] !== undefined ? tb[k] : (STR.en[k] !== undefined ? STR.en[k] : k);
      if (vars) Object.keys(vars).forEach(function (n) { s = s.split("{" + n + "}").join(String(vars[n])); });
      return s;
    }
    var el = api.el, button = api.button;
    var Lk = links();
    var dlg = api.makeDialog("st-shop", true);
    dlg.classList.add("shop-dlg");
    dlg.appendChild(el("div", "dlg-title", "🛍️ " + t("title")));
    var body = el("div", "shop-body");
    dlg.appendChild(body);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("close"), "primary", function () { dlg.close(); }));
    dlg.appendChild(acts);
    api.showDialog(dlg);

    var accts = Lk ? Lk.list("woo") : [];
    if (!accts.length) {
      body.appendChild(el("p", "confirm-msg", t("none")));
      body.appendChild(el("div", "dlg-actions").appendChild(button(t("connect"), "", toSettings)).parentNode);
      return;
    }
    // Πίνακας proposal 14 (BR-TODAY-69): { tab: "orders", acct?, order? }
    // opens on the open orders of that shop, read now, with that order
    // marked; nothing is written before a button here.
    var start = api.start && typeof api.start === "object" && api.start.tab === "orders" ? api.start : null;
    if (start && typeof start.acct === "string" && start.acct !== cache.acct && accts.some(function (a) { return a.id === start.acct; })) cache.acct = "";
    if (!accts.some(function (a) { return a.id === cache.acct; })) {
      var first = start && accts.some(function (a) { return a.id === start.acct; }) ? start.acct : accts[0].id;
      cache = { acct: first, products: null, plan: null, orders: null, ost: "open", filt: { pub: true, brand: 0 } };
    }
    var tab = start ? "orders" : "products";
    var mark = start && typeof start.order === "number" && start.order > 0 ? start.order : 0, autoLoad = !!start, allAges = false;
    if (start) { cache.ost = start.ost === "back" ? "back" : "open"; cache.orders = null; }

    function toSettings() {
      dlg.close();
      try { window.parent.__orosOpenAt("settings", "services"); } catch (e) {}
    }
    function errText(e) {
      var code = (e && e.code) || (typeof e === "string" ? e : "bad");
      return t("err." + code) === "err." + code ? t("err.bad") : t("err." + code);
    }
    // "2026-10-12 18:20" (the shop's own time) → "12 Oct, 18:20"
    function when(at) {
      var m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(at || "");
      if (!m) return at || "";
      var d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
      try { return d.toLocaleString(LOCALE, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }); }
      catch (e) { return at; }
    }
    function moneyIn(cents, cur) {
      try { return new Intl.NumberFormat(LOCALE, { style: "currency", currency: cur }).format(cents / 100); }
      catch (e) { return (cents / 100).toFixed(2) + " " + cur; }
    }
    // one call (≤ 10 requests) → the results, or throws a code
    function call(reqs) {
      return Lk.call(cache.acct, reqs).then(function (res) {
        res.forEach(function (x) { var c = Lk.statusCode(x); if (c) throw { code: c }; });
        return res.map(function (x) { return x.data; });
      });
    }

    function draw() {
      body.innerHTML = "";
      if (accts.length > 1) {
        var sel = api.selectInput(accts.map(function (a) { return [a.id, a.name]; }), cache.acct);
        sel.addEventListener("change", function () {
          cache = { acct: sel.value, products: null, plan: null, orders: null, ost: "open", filt: { pub: true, brand: 0 } };
          draw();
        });
        body.appendChild(api.field(t("acct"), sel, "st-shop-acct"));
      } else {
        body.appendChild(el("p", "dlg-sub", accts[0].name + " · " + accts[0].site.replace(/^https:\/\//, "")));
      }
      var tabs = el("div", "shop-tabs");
      tabs.setAttribute("role", "tablist");
      [["products", t("products")], ["orders", t("orders")]].forEach(function (x) {
        var b = button(x[1], "shop-tab" + (tab === x[0] ? " primary" : ""), function () { tab = x[0]; draw(); });
        b.setAttribute("role", "tab");
        b.setAttribute("aria-selected", tab === x[0] ? "true" : "false");
        tabs.appendChild(b);
      });
      body.appendChild(tabs);
      var pane = el("div", "shop-pane");
      body.appendChild(pane);
      Lk.hasKeys(cache.acct).then(function (h) {
        if (!h) {
          pane.appendChild(el("p", "confirm-msg", t("noKeys")));
          pane.appendChild(el("div", "dlg-actions").appendChild(button(t("connect"), "", toSettings)).parentNode);
          return;
        }
        if (tab === "products") drawProducts(pane); else drawOrders(pane);
      });
    }

    // ---------- Products ----------
    // Through the relay a call stays small (the Worker's CPU limit): 2 pages
    // or 4 variation lists instead of 5 / 10 when the browser goes direct.
    function viaRelay() { return typeof Lk.mode === "function" && Lk.mode(cache.acct) === "relay"; }
    function readAll(status) {
      // pages of 100; then the variations of variable products
      var products = [], page = 1;
      function next() {
        status.textContent = t("getting", { n: products.length });
        var reqs = [], n = viaRelay() ? 2 : 5;
        for (var i = 0; i < n; i++) reqs.push({ m: "GET", path: "/products?per_page=100&page=" + (page + i) + "&orderby=id&order=asc" });
        return call(reqs).then(function (pages) {
          var done = false;
          pages.forEach(function (p) {
            if (done) return;
            var list = Array.isArray(p) ? p : [];
            products = products.concat(list);
            if (list.length < 100) done = true;
          });
          page += n;
          if (!done && products.length < 5000) return next();
        });
      }
      var vars = {};
      return next().then(function () {
        var parents = products.filter(function (p) { return p && p.type === "variable" && typeof p.id === "number"; }).map(function (p) { return p.id; });
        function batch() {
          if (!parents.length) return Promise.resolve();
          var ids = parents.splice(0, viaRelay() ? 4 : 10);
          return call(ids.map(function (id) { return { m: "GET", path: "/products/" + id + "/variations?per_page=100" }; })).then(function (res) {
            ids.forEach(function (id, i) { vars[id] = Array.isArray(res[i]) ? res[i] : []; });
            status.textContent = t("getting", { n: products.length });
            return batch();
          });
        }
        return batch();
      }).then(function () { return { products: products, vars: vars }; });
    }
    // ST-SHOPF: only published products (default) and, when picked, one brand
    function picked() { return W.shopFilter(cache.products.products, cache.filt); }
    function makePlan(setQty) {
      return W.productPlan(api.core, api.data(), picked(), cache.products.vars,
        { acct: cache.acct, now: Date.now(), readAt: cache.products.at, today: api.todayYmd(), setQty: setQty, vat: api.data().settings.vat });
    }
    function drawProducts(pane) {
      var status = el("p", "hint");
      status.setAttribute("aria-live", "polite");
      var getBtn = button(t("get"), cache.products ? "" : "primary", function () {
        getBtn.disabled = true;
        var readAt = Date.now();   // ST-SYNC: orders paid before this are in the shop's quantities
        readAll(status).then(function (r) {
          r.at = readAt;
          cache.products = r;
          draw();
        }, function (e) {
          getBtn.disabled = false;
          status.textContent = errText(e);
          status.classList.add("warn");
        });
      });
      pane.appendChild(el("div", "dlg-actions tight").appendChild(getBtn).parentNode);
      pane.appendChild(status);
      if (!cache.products) return;

      var all = cache.products.products;
      var pubRow = api.checkRow(t("onlyPub", { n: W.shopFilter(all, { pub: true }).length, all: all.length }), cache.filt.pub);
      pubRow.querySelector("input").addEventListener("change", function (e) { cache.filt.pub = e.target.checked; draw(); });
      pane.appendChild(pubRow);
      var brands = W.shopBrands(all);
      if (brands.length) {
        var bsel = api.selectInput([["0", t("allBrands")]].concat(brands.map(function (b) { return [String(b.id), b.name + " (" + b.n + ")"]; })), String(cache.filt.brand || 0));
        bsel.addEventListener("change", function () { cache.filt.brand = parseInt(bsel.value, 10) || 0; draw(); });
        pane.appendChild(api.field(t("brand"), bsel, "st-shop-brand"));
      }

      var plan = makePlan(false), probe = makePlan(true);
      var s = plan.stats;
      pane.appendChild(el("p", "confirm-msg", t("plan", { n: plan.links.length, a: s.added, u: s.updated, s: s.same })));
      var qrow = null;
      if (probe.stats.qty > 0) {
        qrow = api.checkRow(t("setQty", { n: probe.stats.qty }), false);
        pane.appendChild(qrow);
      }
      if (s.added || s.updated || probe.stats.qty) {
        pane.appendChild(el("div", "dlg-actions tight").appendChild(button(t("import"), "primary", function () {
          var use = qrow && qrow.querySelector("input").checked ? probe : plan;
          if (use.move) use.move.ref = t("countRef");
          api.applyPlan(use);
          api.toast(t("imported", { a: use.stats.added, u: use.stats.updated }));
          draw();
        })).parentNode);
      } else {
        pane.appendChild(el("p", "hint", t("nothing")));
      }
      drawDiff(pane, plan);
    }
    function drawDiff(pane, plan) {
      pane.appendChild(el("div", "dlg-lbl", t("diffTitle")));
      var known = plan.links.filter(function (l) { return api.byItem(l.item); });
      if (known.length < plan.links.length && plan.stats.added) pane.appendChild(el("p", "hint", t("importFirst")));
      var rows = W.compare(api.core, api.data(), known);
      if (!rows.length) { pane.appendChild(el("p", "hint", t("diffNone"))); return; }
      pane.appendChild(el("p", "hint", t("diffHint")));
      var list = el("ul", "vlist shop-list");
      rows.slice(0, 300).forEach(function (r) {
        var li = el("li", "shop-row");
        var head = el("div", "shop-name", r.item.name + (r.item.sku ? " · " + r.item.sku : ""));
        li.appendChild(head);
        li.appendChild(el("div", "hint", t("here", { q: api.fmtQ(r.mine, r.item) }) + " · " + t("shop", { q: api.fmtQ(r.shop, r.item) })));
        var a = el("div", "dlg-actions tight wrap");
        a.appendChild(button(t("send"), "", function () { send([r]); }));
        a.appendChild(button(t("take"), "", function () { take(r); }));
        li.appendChild(a);
        list.appendChild(li);
      });
      pane.appendChild(list);
      if (rows.length > 1) pane.appendChild(el("div", "dlg-actions").appendChild(button(t("sendAll"), "primary", function () { send(rows); })).parentNode);
    }
    function send(rows) {
      var todo = rows.slice(), ok = 0, bad = 0;
      function step() {
        if (!todo.length) return Promise.resolve();
        var part = todo.splice(0, 10);
        return Lk.call(cache.acct, part.map(function (r) { return W.stockReq(r.link, r.mine); })).then(function (res) {
          part.forEach(function (r, i) {
            if (!Lk.statusCode(res[i])) {
              ok++;
              // the shop now has whole units of what is here
              r.link.q = Math.round(r.mine / 1000) * 1000;
              updateCached(r.link);
            } else bad++;
          });
          return step();
        });
      }
      step().then(function () {
        api.toast(t("sent", { n: ok }) + (bad ? " · " + t("sendFail", { n: bad }) : ""));
        draw();
      }, function (e) { api.toast(errText(e)); draw(); });
    }
    // keep the cached product in line with what the shop now holds
    function updateCached(link) {
      var P = cache.products;
      if (!P) return;
      var list = link.vid ? P.vars[link.pid] : P.products;
      (list || []).forEach(function (p) { if (p && p.id === (link.vid || link.pid)) p.stock_quantity = link.q / 1000; });
    }
    function take(r) {
      var have = r.mine, target = Math.max(0, r.shop);
      if (target === have) return;
      api.applyPlan({ items: [], cats: [], sups: [], units: [], links: [], stats: {},
        move: { id: api.newId(), m: Date.now(), d: api.todayYmd(), t: "count", ref: t("countRef"), sup: "", note: "",
                src: W.shopCountSrc(cache.acct, cache.products && cache.products.at || Date.now()),
                lines: [{ i: r.item.id, q: target - have, n: target }] } });
      api.toast(t("took"));
      draw();
    }

    // ---------- Orders ----------
    // Πίνακας proposal 17: "back" = cancelled and refunded orders
    var ST = { open: "processing,on-hold,pending", done: "completed", back: "cancelled,refunded", all: "" };
    function drawOrders(pane) {
      var sel = api.selectInput([["open", t("ordOpen")], ["done", t("ordDone")], ["back", t("ordBack")], ["all", t("ordAll")]], cache.ost);
      var status = el("p", "hint");
      status.setAttribute("aria-live", "polite");
      function load() {
        status.textContent = t("ordLoading");
        var after = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 19);
        var q = { status: ST[cache.ost], after: after, per_page: 50, orderby: "date", order: "desc" };
        if (allAges) delete q.after;   // the Dashboard's open orders have no age limit

        call([{ m: "GET", path: "/orders" + L.query(q) }]).then(function (res) {
          cache.orders = (Array.isArray(res[0]) ? res[0] : []).map(W.normOrder).filter(Boolean);
          draw();
        }, function (e) { status.textContent = errText(e); status.classList.add("warn"); });
      }
      sel.addEventListener("change", function () { allAges = false; cache.ost = sel.value; cache.orders = null; load(); });
      var r = el("div", "fld-row");
      r.appendChild(api.field(t("ord"), sel, "st-shop-ost"));
      var lb = el("div", "fld");
      lb.appendChild(button(t("ordLoad"), cache.orders ? "" : "primary", load));
      r.appendChild(lb);
      pane.appendChild(r);
      pane.appendChild(status);
      if (!cache.orders && autoLoad) { autoLoad = false; allAges = true; load(); return; }
      if (!cache.orders) return;
      if (!allAges) status.textContent = t("ordDays");
      if (!cache.orders.length) { pane.appendChild(el("p", "hint", t("ordNone"))); return; }
      var list = el("ul", "vlist shop-list");
      cache.orders.forEach(function (o) { list.appendChild(orderRow(o)); });
      pane.appendChild(list);
      var hl = mark ? list.querySelector(".shop-row.hl") : null;
      if (hl) setTimeout(function () { try { hl.scrollIntoView({ block: "center" }); } catch (e) {} }, 0);
    }
    function orderRow(o) {
      var li = el("li", "shop-row" + (mark && o.id === mark ? " hl" : ""));
      var who = o.bill.company || o.bill.name || o.bill.email || "—";
      li.appendChild(el("div", "shop-name", "#" + o.no + " · " + who));
      li.appendChild(el("div", "hint", [when(o.at), moneyIn(o.total, o.cur), t("st_" + o.st), o.pay].filter(Boolean).join(" · ")));
      var lines = o.lines.map(function (l) { return l.q + " × " + l.name + (l.sku ? " (" + l.sku + ")" : ""); });
      if (o.ship) lines.push(t("shipping") + ": " + moneyIn(o.ship, o.cur));
      li.appendChild(el("div", "notes", lines.join("\n")));
      if (o.note) li.appendChild(el("div", "notes hint", o.note));
      var a = el("div", "dlg-actions tight wrap");
      var src = "woo:" + cache.acct + "-" + o.id;
      var used = api.srcUses(src);
      a.appendChild(button(used ? "✓ " + t("recorded") : t("recSale"), used ? "" : "primary", function () {
        var out = W.outRequest(o, cache.acct, codeFor);
        if (out.nocode.length) api.toast(t("noCode", { list: out.nocode.slice(0, 5).join(", ") }));
        dlg.close();
        api.openOut(out.req);
      }));
      var P = window.parent;
      if (P && typeof P.__orosOpenAt === "function") {
        a.appendChild(button(t("invoice"), "", function () { P.__orosOpenAt("invoices", { "new": W.invoicePrefill(o, cache.acct, BASE) }); }));
        var log = W.crmLog(o, BASE, moneyIn(o.total, o.cur));
        if (log) a.appendChild(button(t("crm"), "", function () { P.__orosOpenAt("crm", { log: log }); }));
      }
      var bud = W.budgetPrefill(o, BASE);
      if (bud && P && typeof P.__orosOpenBudgetNew === "function") {
        a.appendChild(button(t("budget"), "", function () { P.__orosOpenBudgetNew(bud); }));
      }
      if (o.st !== "completed" && o.st !== "cancelled" && o.st !== "refunded" && o.st !== "failed") {
        a.appendChild(button(t("complete"), "", function () {
          api.confirm(t("completeQ", { n: o.no }), t("yes"), false, function () {
            call([{ m: "PUT", path: "/orders/" + o.id, body: { status: "completed" } }]).then(function () {
              o.st = "completed";
              api.toast(t("completed", { n: o.no }));
              draw();
            }, function (e) { api.toast(errText(e)); });
          });
        }));
      }
      li.appendChild(a);
      return li;
    }
    // the Stock code of an order line: the product imported for it (its
    // SKU or barcode), else the line's own SKU
    function codeFor(l) {
      var it = api.byItem(L.extId("woo", cache.acct, "p", l.pid + ":" + (l.vid || 0)));
      if (it && (it.sku || it.bc)) return it.sku || it.bc;
      return l.sku;
    }

    draw();
  }

  // ---------- ST-AUTO (Chris 2026-11-10, card «Ναι, αυτόματα») ----------
  // When Stock opens (at most once an hour per device and shop), the
  // shop's PAID orders (processing, completed) since auto-recording
  // began on this device become sales here, one movement per order,
  // only for the lines whose product is in Stock (by its shop link,
  // then SKU or barcode). Nothing is written to the shop. An order is
  // recorded once: its movement has src "woo:<account>-<order>" (as
  // «Record the sale») and an id made from it, so two devices that
  // record the same order write the same row and sync keeps one.
  // Orders from before auto-recording began are left to the person
  // (the quantities here may already count them). A voided movement
  // stays voided: the order is not recorded again.
  var AUTO_KEY = "oros-stock-shop-auto";       // device: { <account>: { from: ISO, t: ms } }
  var AUTO_EVERY = 3600000, AUTO_PAID = "processing,completed";
  function autoState() {
    try { var v = JSON.parse(localStorage.getItem(AUTO_KEY) || "{}"); return v && typeof v === "object" ? v : {}; }
    catch (e) { return {}; }
  }
  function autoSave(v) {
    try { localStorage.setItem(AUTO_KEY, JSON.stringify(v)); return true; }
    catch (e) { return false; }
  }
  function fnv(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(36);
  }
  // the movement's id for an order: lowercase letters and digits (Stock's ids)
  function autoId(acct, orderId) { return ("wo" + fnv(String(acct)) + "x" + Number(orderId).toString(36)).slice(0, 40); }
  // pure: the movements for these orders → { moves, skipped }
  function autoMoves(S, data, acct, orders, today, code) {
    var moves = [], skipped = 0, counted = W.shopCountTimes(data, acct), tra = W.traOrders ? W.traOrders(data, acct) : {};
    (orders || []).forEach(function (o) {
      if (!o || !(o.id > 0) || (o.st !== "processing" && o.st !== "completed")) return;
      // ST-CONS: a consignment's settlement order is a sale at the bookshop, already in Stock
      if (tra[o.id]) return;
      var src = "woo:" + acct + "-" + o.id;
      if (S.srcUses(data, src) > 0) return;
      var id = autoId(acct, o.id);
      if ((data.tombs && data.tombs[id]) || (data.moves || []).some(function (x) { return x.id === id; })) return;
      var out = W.outRequest(o, acct, code);
      var r = S.outRequest(data, out.req, today);
      // ST-SYNC: a product whose shop quantity was taken after this
      // order was paid already has the order inside that count
      if (r && o.paid > 0) r.lines = r.lines.filter(function (l) { return !(counted[l.i] >= o.paid); });
      if (!r || !r.lines.length) { skipped++; return; }
      var mv = S.normMove({ id: id, m: 1, d: r.d, t: "out", ref: r.ref, src: r.src,
        lines: r.lines.map(function (l) { var x = { i: l.i, q: -Math.abs(l.q) }; if (l.p !== undefined) x.p = l.p; return x; }) });
      if (mv) moves.push(mv); else skipped++;
    });
    return { moves: moves, skipped: skipped };
  }
  // api: what stock.js gives (data, addMoves, toast, todayYmd, byItem, lang)
  function auto(api) {
    var Lk = links();
    if (!Lk || !W || !L || typeof api.addMoves !== "function") return Promise.resolve(null);
    var accts = Lk.list("woo");
    if (!accts.length) return Promise.resolve(null);
    var st = autoState(), now = Date.now(), chain = Promise.resolve(), total = 0;
    var LANG = api.lang === "el" ? "el" : "en";
    function tt(k, n) { return (STR[LANG] || STR.en)[k].split("{n}").join(String(n)); }
    accts.forEach(function (a) {
      var s = st[a.id] && typeof st[a.id] === "object" ? st[a.id] : null;
      if (!s || typeof s.from !== "string") {
        // the first time: start from now; earlier orders stay the person's call
        st[a.id] = { from: new Date(now).toISOString().slice(0, 19), t: now };
        if (!autoSave(st)) api.toast(tt("autoNoSave", 0));
        return;
      }
      if (now - (+s.t || 0) < AUTO_EVERY) return;
      chain = chain.then(function () {
        return Lk.hasKeys(a.id).then(function (ok) {
          if (!ok) return;
          var q = { status: AUTO_PAID, after: s.from, per_page: 100, orderby: "date", order: "asc" };
          return Lk.call(a.id, [{ m: "GET", path: "/orders" + L.query(q) }]).then(function (res) {
            var x = res && res[0];
            if (!x || Lk.statusCode(x)) return;
            var raw = Array.isArray(x.data) ? x.data : [];
            var orders = raw.map(W.normOrder).filter(Boolean);
            var code = function (l) {
              var it = api.byItem(L.extId("woo", a.id, "p", l.pid + ":" + (l.vid || 0)));
              return it && (it.sku || it.bc) ? it.sku || it.bc : l.sku;
            };
            var r = autoMoves(api.core, api.data(), a.id, orders, api.todayYmd(), code);
            if (r.moves.length) { api.addMoves(r.moves); total += r.moves.length; }
            st[a.id].t = now;
            // a full page: the next read starts at its last order (the ones read again are skipped)
            if (raw.length === 100 && raw[99] && typeof raw[99].date_created === "string") st[a.id].from = raw[99].date_created.slice(0, 19);
            if (!autoSave(st)) api.toast(tt("autoNoSave", 0));
          });
        }).catch(function () { /* offline or the shop refused: try again next time */ });
      });
    });
    return chain.then(function () {
      if (total) api.toast(tt("autoDone", total));
      return total;
    });
  }

  // ---------- ST-CONS (GL-SYNC2 W5, 2026-12-14) ----------
  // The shop's consignments (Trade Accounts 1.13+) as Stock places
  // (links/woo.js traPlan). Runs before the order import in the hidden
  // Stock frame, so a settlement order is known before it could be
  // taken as a shop sale. A shop without Trade Accounts answers 404:
  // nothing changes. api.putRows(list, rows) writes whs / cons / moves
  // by id (LWW, stamped now).
  function consign(api) {
    var Lk = links();
    if (!Lk || !W || !L || typeof W.traPlan !== "function" || typeof api.putRows !== "function") return Promise.resolve({ n: 0, err: "" });
    var chain = Promise.resolve(), n = 0, err = "";
    (Lk.list("woo") || []).forEach(function (a) {
      if (!a || !a.id || a.d === 1) return;
      chain = chain.then(function () {
        if (!(api.data().items || []).length) return;
        return Lk.hasKeys(a.id).then(function (ok) {
          if (!ok) return;
          return Lk.call(a.id, [{ m: "GET", path: "/tra/consignments?state=all" }]).then(function (res) {
            var x = res && res[0], c = Lk.statusCode(x);
            if (c === "notfound") return;            // no Trade Accounts: nothing to follow
            if (c) throw { code: c };
            var list = x && x.data && Array.isArray(x.data.consignments) ? x.data.consignments : null;
            if (!list) return;
            var plan = W.traPlan(api.core, api.data(), a.id, list, { today: api.todayYmd() });
            // a settlement order already taken as a shop sale: that sale goes
            var voids = [];
            Object.keys(plan.orders).forEach(function (oid) {
              var id = autoId(a.id, +oid), mv = (api.data().moves || []).filter(function (m) { return m.id === id && m.v !== 1; })[0];
              if (mv) voids.push(Object.assign({}, mv, { v: 1 }));
            });
            if (plan.whs.length) api.putRows("whs", plan.whs);
            if (plan.cons.length) api.putRows("cons", plan.cons);
            if (plan.moves.length || voids.length) api.putRows("moves", plan.moves.concat(voids));
            n += plan.moves.length;
          });
        }).catch(function (e) {
          if (!err) err = e && e.code ? String(e.code).slice(0, 24) : "other";
        });
      });
    });
    return chain.then(function () { return { n: n, err: err }; });
  }

  // ---------- ST-SYNC (GL-SYNC2 W2, stock1 item 1, 2026-12-14) ----------
  // After the paid orders (auto above), the quantities of the products
  // Stock holds from each shop are read and the shop's taken where they
  // differ (links/woo.js syncPlan: one count movement, src wooq; the site
  // always wins, Chris 14/12). Runs in the shell's
  // hidden Stock frame (?stockbg=1, shell.js 10t), at most once an hour
  // per device. Nothing is written to the shop.
  //   oros-stock-sync  { <account>: { t: ms, took } } (device-local)
  var SYNC_KEY = "oros-stock-sync", SYNC_EVERY = 3600000;
  function syncState() {
    try { var v = JSON.parse(localStorage.getItem(SYNC_KEY) || "{}"); return v && typeof v === "object" ? v : {}; }
    catch (e) { return {}; }
  }
  // api: data, addMoves, todayYmd, core → Promise<{ took, err }>
  function sync(api, force) {
    var Lk = links();
    if (!Lk || !W || !L || typeof api.addMoves !== "function") return Promise.resolve({ took: 0, err: "" });
    var st = syncState(), now = Date.now(), chain = Promise.resolve(), took = 0, err = "";
    (Lk.list("woo") || []).forEach(function (a) {
      if (!a || !a.id || a.d === 1) return;
      var s = st[a.id] && typeof st[a.id] === "object" ? st[a.id] : {};
      if (!force && now - (+s.t || 0) < SYNC_EVERY && (+s.t || 0) <= now) return;
      if (!(api.data().items || []).length) return;
      chain = chain.then(function () {
        return Lk.hasKeys(a.id).then(function (ok) {
          if (!ok) return;
          var readAt = Date.now(), products = [], vars = {};
          function call(reqs) {
            return Lk.call(a.id, reqs).then(function (res) {
              res.forEach(function (x) { var c = Lk.statusCode(x); if (c) throw { code: c }; });
              return res.map(function (x) { return x.data; });
            });
          }
          function pages(page) {
            var reqs = [];
            for (var i = 0; i < 3; i++) reqs.push({ m: "GET", path: "/products?per_page=100&page=" + (page + i) + "&orderby=id&order=asc" });
            return call(reqs).then(function (got) {
              var done = false;
              got.forEach(function (x) { if (done) return; var l = Array.isArray(x) ? x : []; products = products.concat(l); if (l.length < 100) done = true; });
              if (!done && products.length < 5000) return pages(page + 3);
            });
          }
          return pages(1).then(function () {
            var ids = products.filter(function (p) { return p && p.type === "variable" && typeof p.id === "number"; }).map(function (p) { return p.id; }).slice(0, 200);
            function batch() {
              if (!ids.length) return Promise.resolve();
              var part = ids.splice(0, 5);
              return call(part.map(function (id) { return { m: "GET", path: "/products/" + id + "/variations?per_page=100" }; })).then(function (res) {
                part.forEach(function (id, i) { vars[id] = Array.isArray(res[i]) ? res[i] : []; });
                return batch();
              });
            }
            return batch();
          }).then(function () {
            var plan = W.syncPlan(api.core, api.data(), a.id, products, vars, { now: Date.now(), readAt: readAt, today: api.todayYmd() });
            // another device wrote this hour's movement already: the next hour corrects any remainder
            if (plan.move && !(api.data().moves || []).some(function (x) { return x.id === plan.move.id; })) {
              var mv = api.core.normMove(plan.move);
              if (mv) { api.addMoves([mv]); took += plan.took; }
            }
            st[a.id] = { t: now, took: plan.took };
            try { localStorage.setItem(SYNC_KEY, JSON.stringify(st)); } catch (e) { /* next time */ }
          });
        }).catch(function (e) {
          if (!err) err = e && e.code ? String(e.code).slice(0, 24) : "other";
        });
      });
    });
    return chain.then(function () { return { took: took, err: err }; });
  }

  window.OrosStockShop = { available: available, open: open, auto: auto, autoMoves: autoMoves, autoId: autoId, sync: sync, consign: consign };
})();
