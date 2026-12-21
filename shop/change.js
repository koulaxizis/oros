// ============================================================
// orOS Shop — Change in the shop (shop/change.js, BYHAND-1)
// ΑΥΤ-4 (Chris 2026-12-21: with no AI the user does everything by
// hand): every shop job the Assistant and orOS Gate can do (shop_find,
// shop_change, shop_product_text, shop_new_product, shop_orders,
// shop_order_change, shop_sales, shop_coupons, shop_coupon_create) has
// its own form here. The same rules, from the same file
// (assistant/shop.js, OrosAssistShop): a product's prices, stock,
// weight and size; its name, texts, status, categories and tags; a new
// product, always a draft; orders (status and a note, no customer's
// personal data); sales between two days; coupons (find, make).
// Every change is shown first (before → after) and goes only after
// Apply; the shop is read again right before it is sent, and nothing
// goes when it changed in between. Nothing is ever deleted.
// Requests go through Connected services (window.parent.orosLinks, the
// shop's own key on this device; changes need a Read/Write key).
// Everything from the shop goes in as text (textContent).
// Loaded by shop/app.js on the first open of the tab, with
// ../assistant/shop.js. window.ShopChange.view(main, ctx).
// ============================================================
(function () {
  "use strict";

  var STR = {
    en: {
      "ch.tab": "Change",
      "ch.intro": "Change your shop from here: every change is shown first and goes only when you press Apply. Changes need a Read/Write key (Settings › Connected services).",
      "ch.pick": "What to do",
      "ch.k.product": "Price, stock, weight and size",
      "ch.k.text": "Name, texts, status, categories and tags",
      "ch.k.draft": "New product (draft)",
      "ch.k.orders": "Orders",
      "ch.k.sales": "Sales between two days",
      "ch.k.coupons": "Coupons",
      "ch.find": "Product name, SKU or id",
      "ch.findBtn": "Find",
      "ch.reading": "Reading the shop…",
      "ch.noHit": "No product matches. Try other words, the SKU or the id.",
      "ch.more": "{n} more match; use more words.",
      "ch.variation": "Variation",
      "ch.now": "Now",
      "ch.review": "Review the change",
      "ch.apply": "Apply",
      "ch.cancel": "Cancel",
      "ch.before": "Before",
      "ch.after": "After",
      "ch.field": "Field",
      "ch.done": "Done in the shop.",
      "ch.moved": "It changed in the shop while you were looking. Nothing was sent; review it again.",
      "ch.leave": "Leave empty what stays as it is.",
      "f.regular_price": "Price", "f.sale_price": "Sale price", "f.sale_clear": "No sale price",
      "f.stock_quantity": "Stock", "f.stock_change": "More or fewer in stock (e.g. -2)", "f.manage_stock": "Count the stock",
      "f.stock_status": "Availability", "f.weight": "Weight", "f.length": "Length", "f.width": "Width", "f.height": "Height",
      "f.name": "Name", "f.short_description": "Short description", "f.description": "Description", "f.status": "Status",
      "f.categories": "Categories (names, comma between)", "f.tags": "Tags (names, comma between)", "f.sku": "SKU", "f.virtual": "Virtual (nothing to ship)",
      "f.note": "Note", "f.note_to_customer": "Also send the note to the customer",
      "f.from": "From", "f.to": "To", "f.after": "From day", "f.code": "Code", "f.discount_type": "Type", "f.amount": "Amount",
      "f.expires": "Last day it works", "f.minimum_amount": "Minimum order", "f.usage_limit": "Uses in total", "f.individual_use": "Not with other coupons",
      "v.same": "as it is", "v.yes": "Yes", "v.no": "No",
      "st.instock": "In stock", "st.outofstock": "Out of stock", "st.onbackorder": "On backorder",
      "ps.draft": "Draft", "ps.pending": "Pending review", "ps.private": "Private", "ps.publish": "Published",
      "os.any": "All", "os.pending": "Pending payment", "os.processing": "Processing", "os.on-hold": "On hold", "os.completed": "Completed",
      "os.cancelled": "Cancelled", "os.refunded": "Refunded", "os.failed": "Failed",
      "ct.percent": "Percent", "ct.fixed_cart": "Amount off the cart",
      "o.list": "Show orders", "o.items": "Items", "o.total": "Total", "o.change": "Change status or add a note", "o.none": "No order matches.",
      "s.show": "Show sales", "s.total_sales": "Sales", "s.net_sales": "Net sales", "s.total_orders": "Orders", "s.total_items": "Items",
      "s.total_refunds": "Refunds", "s.total_discount": "Discounts", "s.total_shipping": "Shipping", "s.total_tax": "Tax", "s.top": "Best sellers", "s.qty": "Sold",
      "c.find": "Find a coupon", "c.make": "Make a coupon", "c.none": "No coupon has that code.", "c.used": "Used {n} times", "c.made": "The coupon is in the shop.",
      "d.made": "The draft is in the shop. Finish it and publish it in WooCommerce.",
      "e.keys": "This device has no key for the shop (Settings › Connected services).",
      "e.auth": "The shop refused the key. Changes need a Read/Write WooCommerce key (WooCommerce › Settings › Advanced › REST API), added in Settings › Connected services.",
      "e.offline": "You are offline.", "e.denied": "orOS does not send that request to a shop.", "e.notfound": "The shop does not have that.",
      "e.busy": "The shop is busy; try again in a minute.", "e.other": "The shop could not be asked right now.", "e.load": "This part could not be loaded. Check the connection and open the tab again."
    },
    el: {
      "ch.tab": "Αλλαγές",
      "ch.intro": "Άλλαξε το κατάστημά σου από εδώ: κάθε αλλαγή φαίνεται πρώτα και γίνεται μόνο όταν πατήσεις Εφαρμογή. Οι αλλαγές θέλουν κλειδί Read/Write (Ρυθμίσεις › Συνδεδεμένες υπηρεσίες).",
      "ch.pick": "Τι θα γίνει",
      "ch.k.product": "Τιμή, απόθεμα, βάρος και διαστάσεις",
      "ch.k.text": "Όνομα, κείμενα, κατάσταση, κατηγορίες και ετικέτες",
      "ch.k.draft": "Νέο προϊόν (πρόχειρο)",
      "ch.k.orders": "Παραγγελίες",
      "ch.k.sales": "Πωλήσεις ανάμεσα σε δύο μέρες",
      "ch.k.coupons": "Κουπόνια",
      "ch.find": "Όνομα προϊόντος, SKU ή id",
      "ch.findBtn": "Εύρεση",
      "ch.reading": "Διαβάζω το κατάστημα…",
      "ch.noHit": "Κανένα προϊόν δεν ταιριάζει. Δοκίμασε άλλες λέξεις, το SKU ή το id.",
      "ch.more": "Ταιριάζουν άλλα {n}· γράψε περισσότερες λέξεις.",
      "ch.variation": "Παραλλαγή",
      "ch.now": "Τώρα",
      "ch.review": "Έλεγχος της αλλαγής",
      "ch.apply": "Εφαρμογή",
      "ch.cancel": "Άκυρο",
      "ch.before": "Πριν",
      "ch.after": "Μετά",
      "ch.field": "Πεδίο",
      "ch.done": "Έγινε στο κατάστημα.",
      "ch.moved": "Άλλαξε στο κατάστημα όσο το κοίταζες. Δεν στάλθηκε τίποτα· έλεγξέ το ξανά.",
      "ch.leave": "Άφησε κενό ό,τι μένει όπως είναι.",
      "f.regular_price": "Τιμή", "f.sale_price": "Τιμή προσφοράς", "f.sale_clear": "Χωρίς τιμή προσφοράς",
      "f.stock_quantity": "Απόθεμα", "f.stock_change": "Περισσότερα ή λιγότερα στο απόθεμα (π.χ. -2)", "f.manage_stock": "Μέτρηση αποθέματος",
      "f.stock_status": "Διαθεσιμότητα", "f.weight": "Βάρος", "f.length": "Μήκος", "f.width": "Πλάτος", "f.height": "Ύψος",
      "f.name": "Όνομα", "f.short_description": "Σύντομη περιγραφή", "f.description": "Περιγραφή", "f.status": "Κατάσταση",
      "f.categories": "Κατηγορίες (ονόματα, με κόμμα ανάμεσα)", "f.tags": "Ετικέτες (ονόματα, με κόμμα ανάμεσα)", "f.sku": "SKU", "f.virtual": "Ψηφιακό (δεν αποστέλλεται)",
      "f.note": "Σημείωση", "f.note_to_customer": "Να πάει η σημείωση και στον πελάτη",
      "f.from": "Από", "f.to": "Έως", "f.after": "Από τη μέρα", "f.code": "Κωδικός", "f.discount_type": "Είδος", "f.amount": "Ποσό",
      "f.expires": "Τελευταία μέρα που ισχύει", "f.minimum_amount": "Ελάχιστη παραγγελία", "f.usage_limit": "Χρήσεις συνολικά", "f.individual_use": "Όχι μαζί με άλλα κουπόνια",
      "v.same": "όπως είναι", "v.yes": "Ναι", "v.no": "Όχι",
      "st.instock": "Διαθέσιμο", "st.outofstock": "Εξαντλημένο", "st.onbackorder": "Σε προπαραγγελία",
      "ps.draft": "Πρόχειρο", "ps.pending": "Σε αναμονή έγκρισης", "ps.private": "Ιδιωτικό", "ps.publish": "Δημοσιευμένο",
      "os.any": "Όλες", "os.pending": "Αναμονή πληρωμής", "os.processing": "Σε επεξεργασία", "os.on-hold": "Σε αναμονή", "os.completed": "Ολοκληρωμένη",
      "os.cancelled": "Ακυρωμένη", "os.refunded": "Επιστροφή χρημάτων", "os.failed": "Απέτυχε",
      "ct.percent": "Ποσοστό", "ct.fixed_cart": "Ποσό από το καλάθι",
      "o.list": "Εμφάνιση παραγγελιών", "o.items": "Είδη", "o.total": "Σύνολο", "o.change": "Αλλαγή κατάστασης ή σημείωση", "o.none": "Καμία παραγγελία δεν ταιριάζει.",
      "s.show": "Εμφάνιση πωλήσεων", "s.total_sales": "Πωλήσεις", "s.net_sales": "Καθαρές πωλήσεις", "s.total_orders": "Παραγγελίες", "s.total_items": "Είδη",
      "s.total_refunds": "Επιστροφές", "s.total_discount": "Εκπτώσεις", "s.total_shipping": "Μεταφορικά", "s.total_tax": "Φόρος", "s.top": "Τα πιο δημοφιλή", "s.qty": "Πωλήθηκαν",
      "c.find": "Εύρεση κουπονιού", "c.make": "Νέο κουπόνι", "c.none": "Κανένα κουπόνι δεν έχει αυτόν τον κωδικό.", "c.used": "Χρησιμοποιήθηκε {n} φορές", "c.made": "Το κουπόνι είναι στο κατάστημα.",
      "d.made": "Το πρόχειρο είναι στο κατάστημα. Ολοκλήρωσέ το και δημοσίευσέ το στο WooCommerce.",
      "e.keys": "Αυτή η συσκευή δεν έχει κλειδί για το κατάστημα (Ρυθμίσεις › Συνδεδεμένες υπηρεσίες).",
      "e.auth": "Το κατάστημα αρνήθηκε το κλειδί. Οι αλλαγές θέλουν κλειδί WooCommerce Read/Write (WooCommerce › Ρυθμίσεις › Για προχωρημένους › REST API), στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες.",
      "e.offline": "Είσαι εκτός σύνδεσης.", "e.denied": "Το orOS δεν στέλνει αυτό το αίτημα σε κατάστημα.", "e.notfound": "Το κατάστημα δεν έχει αυτό.",
      "e.busy": "Το κατάστημα είναι απασχολημένο· δοκίμασε σε ένα λεπτό.", "e.other": "Το κατάστημα δεν απάντησε αυτή τη στιγμή.", "e.load": "Αυτό το κομμάτι δεν φόρτωσε. Έλεγξε τη σύνδεση και άνοιξε ξανά την καρτέλα."
    },
    de: {
      "ch.tab": "Ändern",
      "ch.intro": "Ändere deinen Shop von hier: Jede Änderung wird zuerst gezeigt und geht erst, wenn du auf Anwenden drückst. Änderungen brauchen einen Read/Write-Schlüssel (Einstellungen › Verbundene Dienste).",
      "ch.pick": "Was tun",
      "ch.k.product": "Preis, Bestand, Gewicht und Maße",
      "ch.k.text": "Name, Texte, Status, Kategorien und Schlagwörter",
      "ch.k.draft": "Neues Produkt (Entwurf)",
      "ch.k.orders": "Bestellungen",
      "ch.k.sales": "Verkäufe zwischen zwei Tagen",
      "ch.k.coupons": "Gutscheine",
      "ch.find": "Produktname, SKU oder ID",
      "ch.findBtn": "Suchen",
      "ch.reading": "Der Shop wird gelesen…",
      "ch.noHit": "Kein Produkt passt. Versuche andere Wörter, die SKU oder die ID.",
      "ch.more": "{n} weitere passen; nutze mehr Wörter.",
      "ch.variation": "Variante",
      "ch.now": "Jetzt",
      "ch.review": "Änderung prüfen",
      "ch.apply": "Anwenden",
      "ch.cancel": "Abbrechen",
      "ch.before": "Vorher",
      "ch.after": "Nachher",
      "ch.field": "Feld",
      "ch.done": "Im Shop erledigt.",
      "ch.moved": "Es hat sich im Shop geändert, während du es angesehen hast. Nichts wurde gesendet; prüfe es erneut.",
      "ch.leave": "Lass leer, was bleibt, wie es ist.",
      "f.regular_price": "Preis", "f.sale_price": "Angebotspreis", "f.sale_clear": "Kein Angebotspreis",
      "f.stock_quantity": "Bestand", "f.stock_change": "Mehr oder weniger im Bestand (z. B. -2)", "f.manage_stock": "Bestand zählen",
      "f.stock_status": "Verfügbarkeit", "f.weight": "Gewicht", "f.length": "Länge", "f.width": "Breite", "f.height": "Höhe",
      "f.name": "Name", "f.short_description": "Kurzbeschreibung", "f.description": "Beschreibung", "f.status": "Status",
      "f.categories": "Kategorien (Namen, mit Komma getrennt)", "f.tags": "Schlagwörter (Namen, mit Komma getrennt)", "f.sku": "SKU", "f.virtual": "Virtuell (kein Versand)",
      "f.note": "Notiz", "f.note_to_customer": "Die Notiz auch an den Kunden senden",
      "f.from": "Von", "f.to": "Bis", "f.after": "Ab dem Tag", "f.code": "Code", "f.discount_type": "Art", "f.amount": "Betrag",
      "f.expires": "Letzter gültiger Tag", "f.minimum_amount": "Mindestbestellwert", "f.usage_limit": "Nutzungen insgesamt", "f.individual_use": "Nicht mit anderen Gutscheinen",
      "v.same": "wie es ist", "v.yes": "Ja", "v.no": "Nein",
      "st.instock": "Vorrätig", "st.outofstock": "Nicht vorrätig", "st.onbackorder": "Nachbestellt",
      "ps.draft": "Entwurf", "ps.pending": "Ausstehende Prüfung", "ps.private": "Privat", "ps.publish": "Veröffentlicht",
      "os.any": "Alle", "os.pending": "Zahlung ausstehend", "os.processing": "In Bearbeitung", "os.on-hold": "In Wartestellung", "os.completed": "Abgeschlossen",
      "os.cancelled": "Storniert", "os.refunded": "Erstattet", "os.failed": "Fehlgeschlagen",
      "ct.percent": "Prozent", "ct.fixed_cart": "Betrag vom Warenkorb",
      "o.list": "Bestellungen zeigen", "o.items": "Artikel", "o.total": "Summe", "o.change": "Status ändern oder Notiz hinzufügen", "o.none": "Keine Bestellung passt.",
      "s.show": "Verkäufe zeigen", "s.total_sales": "Umsatz", "s.net_sales": "Nettoumsatz", "s.total_orders": "Bestellungen", "s.total_items": "Artikel",
      "s.total_refunds": "Erstattungen", "s.total_discount": "Rabatte", "s.total_shipping": "Versand", "s.total_tax": "Steuer", "s.top": "Bestseller", "s.qty": "Verkauft",
      "c.find": "Gutschein finden", "c.make": "Gutschein erstellen", "c.none": "Kein Gutschein hat diesen Code.", "c.used": "{n}-mal genutzt", "c.made": "Der Gutschein ist im Shop.",
      "d.made": "Der Entwurf ist im Shop. Vervollständige und veröffentliche ihn in WooCommerce.",
      "e.keys": "Dieses Gerät hat keinen Schlüssel für den Shop (Einstellungen › Verbundene Dienste).",
      "e.auth": "Der Shop hat den Schlüssel abgelehnt. Änderungen brauchen einen WooCommerce-Schlüssel mit Read/Write (WooCommerce › Einstellungen › Erweitert › REST API), hinzugefügt in Einstellungen › Verbundene Dienste.",
      "e.offline": "Du bist offline.", "e.denied": "orOS sendet diese Anfrage nicht an einen Shop.", "e.notfound": "Der Shop hat das nicht.",
      "e.busy": "Der Shop ist beschäftigt; versuche es in einer Minute erneut.", "e.other": "Der Shop konnte gerade nicht gefragt werden.", "e.load": "Dieser Teil konnte nicht geladen werden. Prüfe die Verbindung und öffne den Reiter erneut."
    }
  };
  var KINDS = ["product", "text", "draft", "orders", "sales", "coupons"];
  var TTL = 5 * 60000;

  var S = null;                // OrosAssistShop (assistant/shop.js)
  var ctx = null, LANG = "en";
  var box = null, boxAcct = "";
  var st = null;               // the state of the open form (memory only)

  function t(k, v) {
    var s = (STR[LANG] && STR[LANG][k]) || STR.en[k] || k;
    if (v) Object.keys(v).forEach(function (n) { s = s.split("{" + n + "}").join(String(v[n])); });
    return s;
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null && text !== "") e.textContent = text;
    return e;
  }
  function btn(label, cls, run) {
    var b = el("button", "chip" + (cls ? " " + cls : ""), label);
    b.type = "button";
    b.addEventListener("click", run);
    return b;
  }
  var uid = 0;
  // a labelled field; kind: text | number | date | area | select (opts [[v, label]]) | check
  function field(host, key, kind, val, opts) {
    var id = "chf-" + (++uid), wrap = el("div", "ch-f" + (kind === "check" ? " ch-check" : "")), c;
    if (kind === "area") { c = el("textarea"); c.rows = 4; }
    else if (kind === "select") {
      c = el("select");
      (opts || []).forEach(function (o) { var op = el("option", "", o[1]); op.value = o[0]; c.appendChild(op); });
    } else { c = el("input"); c.type = kind === "check" ? "checkbox" : kind === "date" ? "date" : "text"; if (kind === "number") c.inputMode = "decimal"; }
    c.id = id;
    if (kind === "check") c.checked = !!val; else c.value = val == null ? "" : String(val);
    var lab = el("label", "", t("f." + key));
    lab.htmlFor = id;
    if (kind === "check") { wrap.appendChild(c); wrap.appendChild(lab); } else { wrap.appendChild(lab); wrap.appendChild(c); }
    host.appendChild(wrap);
    return c;
  }
  function msg(host, text, warn) {
    var p = el("p", "note" + (warn ? " warn" : ""), text);
    p.setAttribute("role", warn ? "alert" : "status");
    host.appendChild(p);
    return p;
  }
  function errText(e) {
    if (e && e.msg) return e.msg;
    var c = e && e.code;
    return t(["keys", "auth", "offline", "notfound", "denied", "busy"].indexOf(c) >= 0 ? "e." + c : "e.other");
  }

  // ---------- requests (the same checks as the Assistant's shopGet) ----------
  function call(req) {
    var L = ctx.links();
    if (!L) return Promise.reject({ code: "keys" });
    if (typeof navigator !== "undefined" && navigator.onLine === false) return Promise.reject({ code: "offline" });
    return Promise.resolve(L.call(ctx.acct.id, [req])).then(function (res) {
      var r = res && res[0];
      if (!r) throw { code: "other" };
      if (r.status === 401 || r.status === 403) throw { code: "auth" };
      if (r.status === 404) throw { code: "notfound" };
      if (r.status === 429) throw { code: "busy" };
      if (r.status < 200 || r.status > 299 || r.err) throw { code: r.err === "denied" ? "denied" : "other" };
      return r.data;
    }, function (e) { throw { code: (e && e.code) || "other" }; });
  }
  var mem = {};                // acct → { rows, at, units, uat }
  function units() {
    var m = mem[ctx.acct.id] || (mem[ctx.acct.id] = {});
    if (m.units && Date.now() - m.uat < TTL) return Promise.resolve(m.units);
    var rq = S.unitReqs();
    return Promise.all([call(rq[0]).catch(function () { return null; }), call(rq[1]).catch(function () { return null; })]).then(function (a) {
      m.units = S.units(a[0], a[1]); m.uat = Date.now();
      return m.units;
    });
  }
  function rows() {
    var m = mem[ctx.acct.id] || (mem[ctx.acct.id] = {});
    if (m.rows && Date.now() - m.at < TTL) return Promise.resolve(m.rows);
    var out = [];
    function page(n) {
      return call(S.listReq(n)).then(function (list) {
        (Array.isArray(list) ? list : []).forEach(function (p) { var r = S.norm(p); if (r) out.push(r); });
        if (Array.isArray(list) && list.length >= S.PER_PAGE && n < S.MAX_PAGES) return page(n + 1);
        m.rows = out; m.at = Date.now();
        return out;
      });
    }
    return page(1);
  }
  function dropRows() { if (mem[ctx.acct.id]) mem[ctx.acct.id].at = 0; }
  function vars(parent) {
    return call(S.varsReq(parent.id)).then(function (list) {
      return (Array.isArray(list) ? list : []).map(function (v) { return S.norm(v, parent); }).filter(Boolean);
    });
  }
  function today() { var d = new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }

  // ---------- the before → after table and Apply ----------
  function label(k) { return STR.en["f." + k] ? t("f." + k) : k; }
  function value(k, v) {
    if (v === "" || v == null) return "–";
    if (v === true || v === "true") return t("v.yes");
    if (v === false || v === "false") return t("v.no");
    if (k === "stock_status" && STR.en["st." + v]) return t("st." + v);
    if (k === "status" && STR.en["os." + v]) return t("os." + v);
    if (k === "status" && STR.en["ps." + v]) return t("ps." + v);
    return String(v);
  }
  // rows [{k, b, a}] → a table and Apply/Cancel; go() → Promise
  function confirm(host, list, go, done) {
    var w = el("div", "tw"), tb = el("table"), hd = el("tr");
    [t("ch.field"), t("ch.before"), t("ch.after")].forEach(function (h) { var th = el("th", "", h); th.scope = "col"; hd.appendChild(th); });
    var th0 = el("thead"); th0.appendChild(hd); tb.appendChild(th0);
    var body = el("tbody");
    list.forEach(function (r) {
      var tr = el("tr");
      tr.appendChild(el("td", "", r.title || label(r.k)));
      tr.appendChild(el("td", "", r.title ? "" : value(r.k, r.b)));
      tr.appendChild(el("td", "", r.title ? r.sub : value(r.k, r.a)));
      body.appendChild(tr);
    });
    tb.appendChild(body); w.appendChild(tb); host.appendChild(w);
    var bar = el("div", "ch-bar");
    var ap = btn(t("ch.apply"), "pri", function () {
      ap.disabled = true; cn.disabled = true;
      var info = msg(host, t("ch.reading"));
      go().then(function (text) {
        info.textContent = text || t("ch.done");
        if (done) done();
      }, function (e) {
        info.textContent = errText(e);
        info.className = "note warn";
        cn.disabled = false;
      });
    });
    var cn = btn(t("ch.cancel"), "", function () { st.review = null; draw(); });
    bar.appendChild(ap); bar.appendChild(cn);
    host.appendChild(bar);
  }

  // ---------- 1. price, stock, weight and size ----------
  function finder(host, onPick) {
    var row = el("div", "ch-bar");
    var q = el("input", "filter"); q.type = "search"; q.placeholder = t("ch.find"); q.setAttribute("aria-label", t("ch.find")); q.value = st.q || "";
    q.addEventListener("input", function () { st.q = q.value; });
    var go = btn(t("ch.findBtn"), "", function () { find(); });
    q.addEventListener("keydown", function (e) { if (e.key === "Enter") find(); });
    row.appendChild(q); row.appendChild(go); host.appendChild(row);
    var out = el("div"); host.appendChild(out);
    function find() {
      var text = String(st.q || "").trim().slice(0, 120);
      if (!text) return;
      out.textContent = ""; msg(out, t("ch.reading"));
      rows().then(function (rs) {
        var hits = S.find(rs, text);
        out.textContent = "";
        if (!hits.length) { msg(out, t("ch.noHit")); return; }
        var ul = el("ul", "plain");
        hits.slice(0, S.FIND_MAX).forEach(function (r) {
          var li = el("li"), b = el("button", "ch-hit");
          b.type = "button";
          b.appendChild(el("strong", "", r.name));
          b.appendChild(el("span", "dim small", " · " + [r.sku, "id " + r.id, r.regular_price].filter(Boolean).join(" · ")));
          b.addEventListener("click", function () { onPick(r); });
          li.appendChild(b); ul.appendChild(li);
        });
        out.appendChild(ul);
        if (hits.length > S.FIND_MAX) msg(out, t("ch.more", { n: hits.length - S.FIND_MAX }));
      }, function (e) { out.textContent = ""; msg(out, errText(e), true); });
    }
  }
  function vProduct(host) {
    if (!st.prod) { finder(host, function (r) { st.prod = r; st.vars = null; st.vid = 0; st.form = {}; draw(); }); return; }
    var p = st.prod;
    host.appendChild(el("h3", "", p.name + (p.sku ? " · " + p.sku : "")));
    host.appendChild(btn("‹ " + t("ch.findBtn"), "", function () { st.prod = null; st.review = null; draw(); }));
    if (p.type === "variable" && !st.vars) {
      msg(host, t("ch.reading"));
      vars(p).then(function (v) { st.vars = v; draw(); }, function (e) { st.vars = []; st.err = errText(e); draw(); });
      return;
    }
    if (st.err) { msg(host, st.err, true); st.err = ""; }
    if (p.type === "variable") {
      var vs = field(host, "variation", "select", st.vid, [["", "–"]].concat((st.vars || []).map(function (v) { return [String(v.id), v.attrs || ("id " + v.id)]; })));
      vs.previousSibling.textContent = t("ch.variation");
      vs.value = st.vid ? String(st.vid) : "";
      vs.addEventListener("change", function () { st.vid = +vs.value || 0; st.review = null; draw(); });
      if (!st.vid) return;
    }
    var cur = st.vid ? (st.vars || []).filter(function (v) { return v.id === st.vid; })[0] : p;
    if (!cur) return;
    units().then(function (u) {
      if (!box || !box.contains(host)) return;
      var now = S.view(cur, u), pre = el("p", "dim small", t("ch.now") + ": " + [now.regular_price, now.sale_price ? "(" + now.sale_price + ")" : "", t("f.stock_quantity") + " " + now.stock, now.weight, now.dimensions || ""].filter(Boolean).join(" · "));
      host.appendChild(pre);
      if (st.review) { confirm(host, st.review.rows, applyProduct, function () { st.review = null; st.prod = null; dropRows(); }); return; }
      var f = st.form, g = el("div", "ch-grid");
      var ins = {};
      ins.regular_price = field(g, "regular_price", "number", f.regular_price);
      ins.sale_price = field(g, "sale_price", "number", f.sale_price);
      ins.sale_clear = field(g, "sale_clear", "check", f.sale_clear);
      ins.stock_quantity = field(g, "stock_quantity", "number", f.stock_quantity);
      ins.stock_change = field(g, "stock_change", "number", f.stock_change);
      ins.manage_stock = field(g, "manage_stock", "select", f.manage_stock, [["", t("v.same")], ["true", t("v.yes")], ["false", t("v.no")]]);
      ins.stock_status = field(g, "stock_status", "select", f.stock_status, [["", t("v.same")], ["instock", t("st.instock")], ["outofstock", t("st.outofstock")], ["onbackorder", t("st.onbackorder")]]);
      ["weight", "length", "width", "height"].forEach(function (k) { ins[k] = field(g, k, "text", f[k]); ins[k].placeholder = k === "weight" ? u.weight : u.dimension; });
      host.appendChild(g);
      msg(host, t("ch.leave"));
      Object.keys(ins).forEach(function (k) { ins[k].addEventListener(ins[k].type === "checkbox" ? "change" : "input", function () { f[k] = ins[k].type === "checkbox" ? ins[k].checked : ins[k].value; }); ins[k].addEventListener("change", function () { f[k] = ins[k].type === "checkbox" ? ins[k].checked : ins[k].value; }); });
      var out = el("div");
      host.appendChild(btn(t("ch.review"), "pri", function () {
        out.textContent = "";
        var a = { product: String(p.id) };
        if (st.vid) a.variation = String(st.vid);
        ["regular_price", "sale_price", "stock_quantity", "stock_change", "weight", "length", "width", "height", "stock_status"].forEach(function (k) { if (f[k] != null && String(f[k]).trim() !== "") a[k] = String(f[k]).trim(); });
        if (f.manage_stock === "true" || f.manage_stock === "false") a.manage_stock = f.manage_stock === "true";
        if (f.sale_clear) { delete a.sale_price; a.sale_price_clear = true; }
        var ch = S.normArgs(a);
        if (!ch.ok) { msg(out, ch.err, true); return; }
        var pl = S.plan(cur, ch, u);
        if (!pl.ok) { msg(out, pl.err, true); return; }
        st.review = { ch: ch, plan: pl, rows: pl.rows, u: u, t: { pid: p.id, vid: st.vid || 0 } };
        draw();
      }));
      host.appendChild(out);
    }, function (e) { msg(host, errText(e), true); });
  }
  function fresh(tg) {
    if (!tg.vid) return call(S.productReq(tg.pid)).then(function (x) { return S.norm(x); });
    return vars(st.prod).then(function (vs) { return vs.filter(function (v) { return v.id === tg.vid; })[0] || null; });
  }
  function applyProduct() {
    var r = st.review;
    return fresh(r.t).then(function (now) {
      var p2 = now ? S.plan(now, r.ch, r.u) : { ok: false };
      if (!p2.ok || JSON.stringify(p2.rows) !== JSON.stringify(r.rows)) throw { msg: t("ch.moved") };
      return call(S.putReq(r.t, r.plan.body));
    }).then(function () { st.form = {}; return t("ch.done"); });
  }

  // ---------- 2. name, texts, status, categories, tags ----------
  function vText(host) {
    if (!st.prod) { finder(host, function (r) { st.prod = r; st.cur = null; st.form = {}; draw(); }); return; }
    var p = st.prod;
    host.appendChild(el("h3", "", p.name));
    host.appendChild(btn("‹ " + t("ch.findBtn"), "", function () { st.prod = null; st.cur = null; st.review = null; draw(); }));
    if (!st.cur) {
      msg(host, t("ch.reading"));
      call(S.productReq(p.id)).then(function (x) { st.cur = S.textView(x); var f = st.form, c = st.cur; if (c) { f.name = c.name; f.short_description = c.short_description; f.description = c.description; f.status = c.status; f.categories = c.categories.map(function (y) { return y.name; }).join(", "); f.tags = c.tags.map(function (y) { return y.name; }).join(", "); } draw(); },
        function (e) { st.prod = null; st.err = errText(e); draw(); });
      return;
    }
    if (st.review) { confirm(host, st.review.rows, applyText, function () { st.review = null; st.prod = null; st.cur = null; dropRows(); }); return; }
    var f = st.form, ins = {};
    ins.name = field(host, "name", "text", f.name);
    ins.status = field(host, "status", "select", f.status, S.P_STATUS.map(function (s) { return [s, t("ps." + s)]; }));
    ins.short_description = field(host, "short_description", "area", f.short_description);
    ins.description = field(host, "description", "area", f.description);
    ins.categories = field(host, "categories", "text", f.categories);
    ins.tags = field(host, "tags", "text", f.tags);
    Object.keys(ins).forEach(function (k) { ins[k].addEventListener("input", function () { f[k] = ins[k].value; }); ins[k].addEventListener("change", function () { f[k] = ins[k].value; }); });
    var out = el("div");
    host.appendChild(btn(t("ch.review"), "pri", function () {
      out.textContent = "";
      var c = st.cur, a = {};
      ["name", "description", "short_description", "status"].forEach(function (k) { if (f[k] != null && f[k] !== c[k]) a[k] = f[k]; });
      var names = function (s) { return String(s || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean); };
      ["categories", "tags"].forEach(function (k) { var now = c[k].map(function (y) { return y.name; }).join(", "); if (f[k] != null && f[k] !== now && names(f[k]).length) a[k] = names(f[k]); });
      var g = S.textArgs(a);
      if (!g.ok) { msg(out, g.err, true); return; }
      msg(out, t("ch.reading"));
      // category and tag names → the shop's own (it makes no new ones)
      var want = {}; Object.keys(g.set).forEach(function (k) { want[k] = g.set[k]; });
      Promise.all(["categories", "tags"].map(function (k) {
        if (!g.names[k]) return null;
        return Promise.all(g.names[k].map(function (n) {
          var hit = c[k].filter(function (y) { return y.name.toLowerCase() === n.toLowerCase(); })[0];
          if (hit) return hit;
          var rq = S.termsReq(k, n);
          if (!rq) throw { msg: n };
          return call(rq).then(function (list) { var pk = S.termPick(k, n, list); if (pk.err) throw { msg: pk.err }; return pk; });
        })).then(function (l) { want[k] = l; });
      })).then(function () {
        var pl = S.textPlan(c, want);
        if (!pl.ok) { out.textContent = ""; msg(out, pl.err, true); return; }
        st.review = { rows: pl.rows, plan: pl, want: want };
        draw();
      }, function (e) { out.textContent = ""; msg(out, errText(e), true); });
    }));
    host.appendChild(out);
  }
  function applyText() {
    var r = st.review, id = st.cur.id;
    return call(S.productReq(id)).then(function (x) {
      var p2 = S.textPlan(S.textView(x), r.want);
      if (!p2.ok || JSON.stringify(p2.rows) !== JSON.stringify(r.rows)) throw { msg: t("ch.moved") };
      return call(S.textPutReq(id, r.plan.body));
    }).then(function () { st.form = {}; return t("ch.done"); });
  }

  // ---------- 3. a new product, always a draft ----------
  function vDraft(host) {
    var f = st.form;
    if (st.review) { confirm(host, st.review.rows, function () { return call(S.draftReq(st.review.body)).then(function () { st.form = {}; return t("d.made"); }); }, function () { st.review = null; dropRows(); }); return; }
    var ins = {};
    ins.name = field(host, "name", "text", f.name);
    ins.sku = field(host, "sku", "text", f.sku);
    ins.regular_price = field(host, "regular_price", "number", f.regular_price);
    ins.short_description = field(host, "short_description", "area", f.short_description);
    ins.description = field(host, "description", "area", f.description);
    ins.virtual = field(host, "virtual", "check", f.virtual);
    Object.keys(ins).forEach(function (k) { ins[k].addEventListener("change", function () { f[k] = ins[k].type === "checkbox" ? ins[k].checked : ins[k].value; }); ins[k].addEventListener("input", function () { f[k] = ins[k].type === "checkbox" ? ins[k].checked : ins[k].value; }); });
    var out = el("div");
    host.appendChild(btn(t("ch.review"), "pri", function () {
      out.textContent = "";
      var a = { name: f.name || "" };
      ["sku", "regular_price", "short_description", "description"].forEach(function (k) { if (f[k] && String(f[k]).trim()) a[k] = String(f[k]).trim(); });
      if (f.virtual) a.virtual = true;
      var pl = S.draftPlan(a);
      if (!pl.ok) { msg(out, pl.err, true); return; }
      st.review = { rows: pl.rows.map(function (r) { return { k: r.k, b: "", a: r.a }; }), body: pl.body };
      draw();
    }));
    host.appendChild(out);
  }

  // ---------- 4. orders ----------
  function vOrders(host) {
    var f = st.form;
    if (st.order) {
      var o = st.order;
      host.appendChild(el("h3", "", "#" + o.number + " · " + value("status", o.status) + " · " + o.total + " " + o.currency));
      host.appendChild(btn("‹ " + t("ch.k.orders"), "", function () { st.order = null; st.review = null; draw(); }));
      host.appendChild(el("p", "dim small", o.date));
      var ul = el("ul", "plain");
      (o.items || []).forEach(function (it) { ul.appendChild(el("li", "", it.qty + " × " + it.name + (it.total ? " · " + it.total : ""))); });
      host.appendChild(ul);
      if (st.review) { confirm(host, st.review.rows, applyOrder, function () { st.review = null; st.order = null; }); return; }
      host.appendChild(el("h3", "", t("o.change")));
      var ss = field(host, "status", "select", f.ostatus || o.status, S.ORDER_ST.map(function (s) { return [s, t("os." + s)]; }));
      var nt = field(host, "note", "area", f.note);
      var nc = field(host, "note_to_customer", "check", f.ncust);
      ss.addEventListener("change", function () { f.ostatus = ss.value; });
      nt.addEventListener("input", function () { f.note = nt.value; });
      nc.addEventListener("change", function () { f.ncust = nc.checked; });
      var out = el("div");
      host.appendChild(btn(t("ch.review"), "pri", function () {
        out.textContent = "";
        var pl = S.orderPlan(o, { status: ss.value, note: nt.value, note_to_customer: nc.checked });
        if (!pl.ok) { msg(out, pl.err, true); return; }
        st.review = { rows: pl.rows.map(function (r) { return { k: r.k === "status" ? "status" : "note", b: r.b, a: r.a }; }), plan: pl };
        draw();
      }));
      host.appendChild(out);
      return;
    }
    var bar = el("div", "ch-grid");
    var ss2 = field(bar, "status", "select", f.ofilter || "", [["", t("os.any")]].concat(S.ORDER_ST.map(function (s) { return [s, t("os." + s)]; })));
    var af = field(bar, "after", "date", f.oafter || "");
    ss2.addEventListener("change", function () { f.ofilter = ss2.value; });
    af.addEventListener("change", function () { f.oafter = af.value; });
    host.appendChild(bar);
    var res = el("div");
    host.appendChild(btn(t("o.list"), "pri", function () {
      res.textContent = "";
      var g = S.ordersArgs({ status: f.ofilter || "", after: f.oafter || "" });
      if (!g.ok) { msg(res, g.err, true); return; }
      msg(res, t("ch.reading"));
      call(S.ordersReq(g)).then(function (l) {
        st.orders = (Array.isArray(l) ? l : []).map(S.orderView).filter(Boolean);
        drawOrders(res);
      }, function (e) { res.textContent = ""; msg(res, errText(e), true); });
    }));
    host.appendChild(res);
    if (st.orders) drawOrders(res);
  }
  function drawOrders(res) {
    res.textContent = "";
    if (!st.orders.length) { msg(res, t("o.none")); return; }
    var ul = el("ul", "plain");
    st.orders.forEach(function (o) {
      var li = el("li"), b = el("button", "ch-hit");
      b.type = "button";
      b.appendChild(el("strong", "", "#" + o.number));
      b.appendChild(el("span", "dim small", " · " + [value("status", o.status), o.date, o.total + " " + o.currency, t("o.items") + " " + (o.items || []).length].join(" · ")));
      b.addEventListener("click", function () { st.order = o; st.form.ostatus = o.status; st.form.note = ""; st.form.ncust = false; draw(); });
      li.appendChild(b); ul.appendChild(li);
    });
    res.appendChild(ul);
  }
  function applyOrder() {
    var r = st.review, o = st.order;
    return call(S.orderReq(o.id)).then(function (x) {
      var now = S.orderView(x);
      if (!now || now.status !== o.status) throw { msg: t("ch.moved") };
      var first = r.plan.put ? call(S.orderPutReq(o.id, r.plan.put)) : Promise.resolve();
      return first.then(function () { return r.plan.note ? call(S.orderNoteReq(o.id, r.plan.note)) : null; });
    }).then(function () { st.orders = null; st.form.note = ""; return t("ch.done"); });
  }

  // ---------- 5. sales ----------
  function vSales(host) {
    var f = st.form;
    if (!f.from) { var d = new Date(); d.setDate(1); f.from = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-01"; }
    if (!f.to) f.to = today();
    var g0 = el("div", "ch-grid");
    var a = field(g0, "from", "date", f.from), b = field(g0, "to", "date", f.to);
    a.addEventListener("change", function () { f.from = a.value; });
    b.addEventListener("change", function () { f.to = b.value; });
    host.appendChild(g0);
    var res = el("div");
    host.appendChild(btn(t("s.show"), "pri", function () {
      res.textContent = "";
      var g = S.salesArgs({ from: f.from, to: f.to });
      if (!g.ok) { msg(res, g.err, true); return; }
      msg(res, t("ch.reading"));
      var rq = S.salesReqs(g);
      Promise.all([call(rq[0]), call(rq[1]).catch(function () { return []; })]).then(function (x) {
        st.sales = S.salesView(x[0], x[1]);
        drawSales(res);
      }, function (e) { res.textContent = ""; msg(res, errText(e), true); });
    }));
    host.appendChild(res);
    if (st.sales) drawSales(res);
  }
  function drawSales(res) {
    res.textContent = "";
    var s = st.sales, ul = el("ul", "plain");
    ["total_sales", "net_sales", "total_orders", "total_items", "total_refunds", "total_discount", "total_shipping", "total_tax"].forEach(function (k) {
      if (s[k] != null) ul.appendChild(el("li", "", t("s." + k) + ": " + s[k]));
    });
    res.appendChild(ul);
    if (s.top_sellers && s.top_sellers.length) {
      res.appendChild(el("h3", "", t("s.top")));
      var ol = el("ol");
      s.top_sellers.forEach(function (x) { ol.appendChild(el("li", "", x.name + " · " + t("s.qty") + " " + x.quantity)); });
      res.appendChild(ol);
    }
  }

  // ---------- 6. coupons ----------
  function vCoupons(host) {
    var f = st.form;
    host.appendChild(el("h3", "", t("c.find")));
    var row = el("div", "ch-bar");
    var q = el("input", "filter"); q.type = "search"; q.placeholder = t("f.code"); q.setAttribute("aria-label", t("f.code")); q.value = f.cq || "";
    q.addEventListener("input", function () { f.cq = q.value; });
    var res = el("div");
    row.appendChild(q);
    row.appendChild(btn(t("ch.findBtn"), "", function () {
      res.textContent = "";
      var rq = S.couponReq(String(f.cq || "").trim());
      if (!rq) { msg(res, t("c.none")); return; }
      msg(res, t("ch.reading"));
      call(rq).then(function (l) {
        res.textContent = "";
        var list = (Array.isArray(l) ? l : []).map(S.couponView).filter(Boolean);
        if (!list.length) { msg(res, t("c.none")); return; }
        var ul = el("ul", "plain");
        list.forEach(function (c) {
          ul.appendChild(el("li", "", [c.code, c.discount_type === "percent" ? c.amount + "%" : c.amount, c.expires || "", c.minimum_amount ? t("f.minimum_amount") + " " + c.minimum_amount : "", t("c.used", { n: c.used }) + (c.usage_limit ? " / " + c.usage_limit : ""), c.description || ""].filter(Boolean).join(" · ")));
        });
        res.appendChild(ul);
      }, function (e) { res.textContent = ""; msg(res, errText(e), true); });
    }));
    host.appendChild(row);
    host.appendChild(res);
    host.appendChild(el("h3", "", t("c.make")));
    if (st.review) { confirm(host, st.review.rows, function () { return call(S.couponsReq(st.review.list)).then(function () { st.form = {}; return t("c.made"); }); }, function () { st.review = null; }); return; }
    var g = el("div", "ch-grid"), ins = {};
    ins.code = field(g, "code", "text", f.code);
    ins.discount_type = field(g, "discount_type", "select", f.discount_type || "percent", [["percent", t("ct.percent")], ["fixed_cart", t("ct.fixed_cart")]]);
    ins.amount = field(g, "amount", "number", f.amount);
    ins.expires = field(g, "expires", "date", f.expires);
    ins.minimum_amount = field(g, "minimum_amount", "number", f.minimum_amount);
    ins.usage_limit = field(g, "usage_limit", "number", f.usage_limit);
    ins.individual_use = field(g, "individual_use", "check", f.individual_use);
    host.appendChild(g);
    Object.keys(ins).forEach(function (k) { ins[k].addEventListener("change", function () { f[k] = ins[k].type === "checkbox" ? ins[k].checked : ins[k].value; }); ins[k].addEventListener("input", function () { f[k] = ins[k].type === "checkbox" ? ins[k].checked : ins[k].value; }); });
    var out = el("div");
    host.appendChild(btn(t("ch.review"), "pri", function () {
      out.textContent = "";
      var c = { code: String(f.code || "").trim(), discount_type: f.discount_type || "percent", amount: String(f.amount || "").replace(",", "."), expires: f.expires || "" };
      if (f.minimum_amount) c.minimum_amount = String(f.minimum_amount).replace(",", ".");
      if (f.usage_limit) c.usage_limit = parseInt(f.usage_limit, 10);
      if (f.individual_use) c.individual_use = true;
      var pl = S.couponsPlan([c], today());
      if (!pl.ok) { msg(out, pl.err.replace(/^coupons\[0\]: /, ""), true); return; }
      st.review = { rows: pl.rows, list: pl.list };
      draw();
    }));
    host.appendChild(out);
  }

  var VIEWS = { product: vProduct, text: vText, draft: vDraft, orders: vOrders, sales: vSales, coupons: vCoupons };

  function fresh0(kind) { return { kind: kind, form: {}, q: "", prod: null, review: null }; }
  function draw() {
    if (!box) return;
    box.textContent = "";
    box.appendChild(el("p", "note dim", t("ch.intro")));
    var pick = el("div", "ch-f");
    var lab = el("label", "", t("ch.pick")); lab.htmlFor = "ch-kind";
    var sel = el("select"); sel.id = "ch-kind";
    KINDS.forEach(function (k) { var o = el("option", "", t("ch.k." + k)); o.value = k; sel.appendChild(o); });
    sel.value = st.kind;
    sel.addEventListener("change", function () { st = fresh0(sel.value); draw(); });
    pick.appendChild(lab); pick.appendChild(sel);
    box.appendChild(pick);
    var host = el("section", "sec");
    box.appendChild(host);
    if (st.err && !st.prod) { msg(host, st.err, true); st.err = ""; }
    VIEWS[st.kind](host);
  }

  // The tab: one live node, kept across the app's repaints (a read of
  // the figures every 15 minutes must not wipe a form being filled).
  function view(main, c) {
    ctx = c; LANG = STR[c.lang] ? c.lang : "en";
    if (!S) {
      var wait = el("p", "note dim", t("ch.reading"));
      main.appendChild(wait);
      c.load().then(function (mod) { S = mod; c.render(); }, function () { wait.textContent = t("e.load"); wait.className = "note warn"; });
      return;
    }
    if (!box || boxAcct !== c.acct.id) { box = el("div", "ch"); boxAcct = c.acct.id; st = fresh0("product"); draw(); }
    main.appendChild(box);
  }

  window.ShopChange = { view: view, STR: STR, KINDS: KINDS, label: function (lang, k) { LANG = STR[lang] ? lang : "en"; return t(k); } };
})();
