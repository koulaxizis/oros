// ============================================================
// orOS Assistant — shop.js (AS-SHOP W1, Chris 2026-11-23)
// The person's own WooCommerce shop (Settings › Connected services,
// any shop; Noxpress orOS Connect is not needed for this) as two
// Assistant tools:
//   shop_find    read: products by name, SKU or id, with the fields the
//                Assistant may change and the shop's units
//   shop_change  write: a few product fields (weight, dimensions,
//                prices, stock), one product or one variation at a
//                time, shown on the usual change card (before → after)
//                and sent only after the person presses Apply; Undo
//                puts the old values back while the shop still shows
//                the new ones
// Pure: requests are built here and sent by assistant.js through the
// shell (orosLinks.call, the allowlist in links/core.js and
// relay/ext.js). Everything from the shop is plain text from here on
// (names: tags out, entities decoded). Nothing is ever deleted; no
// picture is changed. W3: an existing product's name, texts, status,
// categories and tags (shop_product_text).
// W2 (2026-11-29): orders (read, status, note), sales, coupons (find,
// make) and new DRAFT products; no customer's personal data.
// Tests: tests/assistant-shop.test.js.
// ============================================================
(function (root) {
  "use strict";
  var NODE = typeof module !== "undefined" && module.exports && typeof require === "function";

  // The fields shop_change takes, in card order. f = the card's row
  // name (assistant.js "f.<f>" strings, ≤ 12 lowercase letters).
  var FIELDS = ["weight", "length", "width", "height", "regular_price", "sale_price", "stock_quantity", "manage_stock", "stock_status"];
  var ROW = { weight: "pweight", length: "length", width: "width", height: "height", regular_price: "price",
              sale_price: "saleprice", stock_quantity: "stock", manage_stock: "managestock", stock_status: "stockstatus" };
  var DIMS = ["length", "width", "height"];
  var STOCK_ST = ["instock", "outofstock", "onbackorder"];
  var PER_PAGE = 100, MAX_PAGES = 30;            // up to 3,000 products are searched
  var FIND_MAX = 10, VAR_MAX = 30, TEXT = 160;
  var SKU_RE = /^[A-Za-z0-9_-]{1,40}$/;          // = links/core.js SKU

  function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isInt(v) { return typeof v === "number" && isFinite(v) && Math.floor(v) === v; }
  function wooId(v) {
    if (typeof v === "string" && /^[0-9]{1,12}$/.test(v.trim())) v = +v.trim();
    return isInt(v) && v > 0 && v < 1e12 ? v : 0;
  }
  function fold(s) {
    return String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
      .replace(/\u03c2/g, "\u03c3").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }
  var ENT = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", euro: "€" };
  // a shop's text: tags out, entities decoded, control characters out, one line
  function plain(s, max) {
    if (typeof s !== "string") return "";
    s = s.replace(/<[^>]*>/g, " ").replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]{2,8});/gi, function (all, e) {
      if (e[0] !== "#") return has(ENT, e.toLowerCase()) ? ENT[e.toLowerCase()] : all;
      var cp = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!(cp > 31 && cp < 0x110000) || (cp >= 0xd800 && cp <= 0xdfff) || cp === 127) return all;
      return String.fromCodePoint(cp);
    });
    s = s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
    return s.length > (max || TEXT) ? s.slice(0, (max || TEXT) - 1) + "…" : s;
  }
  // a decimal as the shop keeps it: "" (none) or "0.35"
  function dec(v) {
    if (v === "" || v == null) return "";
    var n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."));
    if (!isFinite(n) || n < 0) return "";
    return num(n, 3);
  }
  function num(n, places) {
    var s = (Math.round(n * Math.pow(10, places)) / Math.pow(10, places)).toFixed(places);
    return s.indexOf(".") < 0 ? s : s.replace(/0+$/, "").replace(/\.$/, "");
  }
  function money(v) {
    if (v === "" || v == null) return "";
    var n = typeof v === "number" ? v : parseFloat(String(v));
    return isFinite(n) && n >= 0 ? n.toFixed(2) : "";
  }

  // ---------- the shop ----------
  // list = [{ id, name, site }] (WooCommerce accounts of Connected services)
  function siteOf(a) { return fold(String(a.site || "").replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "")); }
  function pickShop(list, want) {
    list = (Array.isArray(list) ? list : []).filter(function (a) { return isObj(a) && typeof a.id === "string" && /^[a-z0-9]{8,24}$/.test(a.id); });
    if (!list.length) return { err: "No WooCommerce shop is connected on this device (Settings › Connected services). Tell the user to add their shop there first." };
    var names = list.map(function (a) { return a.name || a.site || a.id; });
    if (want == null || String(want).trim() === "") {
      return list.length === 1 ? { id: list[0].id, name: names[0] } : { err: "The user has several shops (" + names.join(", ") + "); give shop." };
    }
    var q = fold(String(want).replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, ""));
    var hit = list.filter(function (a) { return a.id === String(want) || fold(a.name) === q || siteOf(a) === q; });
    if (hit.length !== 1) hit = list.filter(function (a) { return q && (fold(a.name).indexOf(q) >= 0 || siteOf(a).indexOf(q) >= 0); });
    if (hit.length === 1) return { id: hit[0].id, name: hit[0].name || hit[0].site || hit[0].id };
    return { err: "\"" + String(want).slice(0, 80) + "\" is not one of the user's shops: " + names.join(", ") + "." };
  }

  // ---------- requests (links/core.js ALLOW.woo) ----------
  function listReq(page) { return { m: "GET", path: "/products?page=" + page + "&per_page=" + PER_PAGE + "&orderby=id&order=asc" }; }
  function skuReq(sku) { return SKU_RE.test(sku) ? { m: "GET", path: "/products?sku=" + sku } : null; }
  function productReq(id) { return { m: "GET", path: "/products/" + id }; }
  function varsReq(id) { return { m: "GET", path: "/products/" + id + "/variations?per_page=" + PER_PAGE }; }
  function unitReqs() {
    return [{ m: "GET", path: "/settings/products/woocommerce_weight_unit" }, { m: "GET", path: "/settings/products/woocommerce_dimension_unit" }];
  }
  function putReq(t, body) {
    return { m: "PUT", path: "/products/" + t.pid + (t.vid ? "/variations/" + t.vid : ""), body: body };
  }
  // the two settings answers → { weight, dimension } (WooCommerce's own codes)
  var W_UNITS = ["kg", "g", "lbs", "oz"], D_UNITS = ["m", "cm", "mm", "in", "yd"];
  function units(w, d) {
    var wv = isObj(w) && typeof w.value === "string" ? w.value : "", dv = isObj(d) && typeof d.value === "string" ? d.value : "";
    return { weight: W_UNITS.indexOf(wv) >= 0 ? wv : "kg", dimension: D_UNITS.indexOf(dv) >= 0 ? dv : "cm" };
  }

  // ---------- products ----------
  // a product or a variation as the Assistant sees it (only what it may change, and how to find it)
  function norm(p, parent) {
    if (!isObj(p) || !wooId(p.id)) return null;
    var dims = isObj(p.dimensions) ? p.dimensions : {};
    var o = { id: p.id, name: plain(p.name, TEXT), sku: plain(p.sku, 60), type: plain(p.type, 20) || "simple", status: plain(p.status, 20),
              weight: dec(p.weight), length: dec(dims.length), width: dec(dims.width), height: dec(dims.height),
              regular_price: money(p.regular_price), sale_price: money(p.sale_price),
              manage_stock: p.manage_stock === true, stock_quantity: isInt(p.stock_quantity) ? p.stock_quantity : (typeof p.stock_quantity === "number" ? Math.round(p.stock_quantity) : null),
              stock_status: STOCK_ST.indexOf(p.stock_status) >= 0 ? p.stock_status : "" };
    if (parent) {
      o.parent = parent.id;
      o.attrs = (Array.isArray(p.attributes) ? p.attributes : []).slice(0, 6).map(function (a) {
        return isObj(a) ? plain(String(a.name || ""), 40) + ": " + plain(String(a.option || ""), 60) : "";
      }).filter(Boolean).join(", ");
      if (!o.name) o.name = parent.name + (o.attrs ? " (" + o.attrs + ")" : "");
    }
    // a variation that keeps no stock of its own follows its product ("parent")
    if (p.manage_stock === "parent") o.manage_stock = "parent";
    return o;
  }
  // rows = normed products; q = words, an id or a SKU → best first
  function find(rows, q) {
    rows = (Array.isArray(rows) ? rows : []).filter(Boolean);
    var raw = String(q == null ? "" : q).trim(), id = wooId(raw), f = fold(raw);
    if (!raw) return [];
    if (id) { var byId = rows.filter(function (r) { return r.id === id; }); if (byId.length) return byId; }
    var bySku = rows.filter(function (r) { return r.sku && fold(r.sku) === f; });
    if (bySku.length) return bySku;
    var words = f.split(" ").filter(Boolean);
    var hits = rows.map(function (r) {
      var n = fold(r.name), sc = 0;
      if (n === f) sc = 3;
      else if (words.every(function (w) { return n.indexOf(w) >= 0; })) sc = n.indexOf(f) >= 0 ? 2 : 1;
      return { r: r, sc: sc };
    }).filter(function (x) { return x.sc > 0; });
    hits.sort(function (a, b) { return b.sc - a.sc || a.r.name.length - b.r.name.length || a.r.id - b.r.id; });
    // an exact name stands alone
    if (hits.length && hits[0].sc === 3) hits = hits.filter(function (x) { return x.sc === 3; });
    return hits.map(function (x) { return x.r; });
  }
  // a variation by its id or by words of its attributes ("Ψηφιακό", "Size: L")
  function findVar(vars, want) {
    var id = wooId(want), f = fold(want);
    if (id) return vars.filter(function (v) { return v.id === id; });
    if (!f) return [];
    var words = f.split(" ").filter(Boolean);
    var exact = vars.filter(function (v) { return fold(v.attrs) === f || fold(v.attrs.replace(/^[^:]*: /, "")) === f || (v.sku && fold(v.sku) === f); });
    if (exact.length) return exact;
    return vars.filter(function (v) { var a = fold(v.attrs); return words.every(function (w) { return a.indexOf(w) >= 0; }); });
  }
  // what shop_find hands the model (short, so a small local model copes)
  function view(r, u) {
    var o = { id: r.id, name: r.name };
    if (r.parent) o.product_id = r.parent;
    if (r.attrs) o.variation = r.attrs;
    if (r.sku) o.sku = r.sku;
    if (!r.parent) o.type = r.type;
    if (r.status && r.status !== "publish") o.status = r.status;
    o.weight = r.weight ? r.weight + " " + u.weight : "";
    var d = DIMS.filter(function (k) { return r[k]; });
    if (d.length) o.dimensions = DIMS.map(function (k) { return r[k] || "–"; }).join(" × ") + " " + u.dimension + " (length × width × height)";
    o.regular_price = r.regular_price;
    if (r.sale_price) o.sale_price = r.sale_price;
    o.stock = r.manage_stock === true ? r.stock_quantity : r.manage_stock === "parent" ? "follows the product" : "not counted";
    if (r.stock_status) o.stock_status = r.stock_status;
    return o;
  }

  // ---------- what the model asked for ----------
  // i18n-inline-ok: Greek unit words ("350 γρ", "21 εκ") are parsed here, never shown
  var W_WORDS = [[/^(kg|kgs|kilo|kilos|kilogram|kilograms|κιλ[αοό]|κιλα|κg|χλγ|χγρ)$/, "kg"],
                 [/^(g|gr|grs|gram|grams|gramme|grammes|γρ|γραμ|γραμμαρια|γραμμαριο|γραμμαρίων)$/, "g"],
                 [/^(lb|lbs|pound|pounds)$/, "lbs"], [/^(oz|ounce|ounces)$/, "oz"]];
  var D_WORDS = [[/^(mm|millimetre|millimetres|millimeter|millimeters|χιλ|χιλιοστα|χιλιοστο)$/, "mm"],
                 [/^(cm|centimetre|centimetres|centimeter|centimeters|εκ|εκατοστα|εκατοστο)$/, "cm"],
                 [/^(m|metre|metres|meter|meters|μ|μετρα|μετρο)$/, "m"],
                 [/^(in|inch|inches)$/, "in"], [/^(yd|yard|yards)$/, "yd"]];
  var TO_G = { kg: 1000, g: 1, lbs: 453.59237, oz: 28.349523125 };
  var TO_MM = { m: 1000, cm: 10, mm: 1, "in": 25.4, yd: 914.4 };
  // "350 g", "0,35 kg", 350 (= the shop's unit) → the shop's unit, as text
  function amount(v, kind, shopUnit) {
    var words = kind === "weight" ? W_WORDS : D_WORDS, table = kind === "weight" ? TO_G : TO_MM;
    var n, unit = shopUnit;
    if (typeof v === "number") n = v;
    else if (typeof v === "string") {
      var m = /^\s*([0-9]+(?:[.,][0-9]+)?)\s*([^\s0-9.,]*)\s*\.?\s*$/.exec(v);
      if (!m) return { err: kind + " \"" + v.slice(0, 40) + "\" is not a number with a unit (e.g. \"350 g\")." };
      n = parseFloat(m[1].replace(",", "."));
      if (m[2]) {
        var f = fold(m[2]).replace(/\s+/g, ""), u = "";
        words.forEach(function (w) { if (!u && w[0].test(f)) u = w[1]; });
        if (!u) return { err: kind + ": the unit \"" + m[2].slice(0, 20) + "\" is unknown; use " + (kind === "weight" ? "g, kg, lbs or oz" : "mm, cm, m, in or yd") + "." };
        unit = u;
      }
    } else return { err: kind + " must be a number with its unit, e.g. \"350 g\"." };
    if (!isFinite(n) || n <= 0) return { err: kind + " must be more than 0 (to remove it, say so to the user: the Assistant does not clear it)." };
    var out = n * table[unit] / table[shopUnit];
    var s = num(out, 3);
    if (+s === 0) return { err: kind + " " + n + " " + unit + " is too small for the shop's unit (" + shopUnit + ")." };
    if (out >= 1e6) return { err: kind + " is too large." };
    return { v: s };
  }
  function price(v, what) {
    var s = typeof v === "number" ? String(v) : String(v == null ? "" : v);
    s = s.replace(/[€$£\s]|EUR|eur/g, "").replace(",", ".");
    if (!/^[0-9]{1,7}(\.[0-9]{1,4})?$/.test(s)) return { err: what + " must be an amount like 12.50 (no currency)." };
    return { v: (Math.round(parseFloat(s) * 100) / 100).toFixed(2) };
  }
  function int(v, what, min, max) {
    var n = typeof v === "string" && /^[+-]?[0-9]{1,9}$/.test(v.trim()) ? +v.trim() : v;
    if (!isInt(n) || n < min || n > max) return { err: what + " must be a whole number" + (min >= 0 ? " (0 or more)" : "") + "." };
    return { v: n };
  }

  // args of shop_change → { ok, t: { pid?, q, vq? }, set: { field: wanted }, add? } | { ok:false, err }
  // Values stay as given until the shop's units are known (plan).
  function normArgs(a) {
    if (!isObj(a)) return { ok: false, err: "The arguments must be an object." };
    var q = a.product == null ? "" : String(a.product).trim();
    if (!q) return { ok: false, err: "Give product: its id from shop_find (best), its SKU or its exact name." };
    var known = ["shop", "product", "variation", "stock_change", "sale_price_clear"].concat(FIELDS);
    var no = Object.keys(a).filter(function (k) { return known.indexOf(k) < 0 && a[k] != null && a[k] !== ""; });
    if (no.length) return { ok: false, err: "shop_change does not change " + no.join(", ") + "; it takes " + FIELDS.join(", ") + " and stock_change. Names, texts, status and pictures stay as they are." };
    var set = {}, n = 0;
    FIELDS.forEach(function (k) { if (a[k] != null && a[k] !== "") { set[k] = a[k]; n++; } });
    if (a.sale_price_clear === true) {
      if (has(set, "sale_price")) return { ok: false, err: "Give sale_price or sale_price_clear, not both." };
      set.sale_price = ""; n++;
    }
    var add = null;
    if (a.stock_change != null && a.stock_change !== "") {
      if (has(set, "stock_quantity")) return { ok: false, err: "Give stock_quantity (the new count) or stock_change (how many more or fewer), not both." };
      var sc = int(a.stock_change, "stock_change", -1000000, 1000000);
      if (sc.err) return { ok: false, err: sc.err };
      if (sc.v === 0) return { ok: false, err: "stock_change 0 changes nothing." };
      add = sc.v; n++;
    }
    if (!n) return { ok: false, err: "Say what to change: " + FIELDS.join(", ") + " or stock_change." };
    if (has(set, "manage_stock") && typeof set.manage_stock !== "boolean") return { ok: false, err: "manage_stock is true or false." };
    if (has(set, "stock_status") && STOCK_ST.indexOf(set.stock_status) < 0) return { ok: false, err: "stock_status is instock, outofstock or onbackorder." };
    return { ok: true, t: { q: q, vq: a.variation == null ? "" : String(a.variation).trim() }, set: set, add: add };
  }

  function same(f, a, b) {
    if (f === "manage_stock") return a === b;
    if (a === "" || a == null || b === "" || b == null) return (a === "" || a == null) && (b === "" || b == null);
    return +a === +b;
  }
  // cur = the product or variation as the shop has it NOW (norm),
  // ch = normArgs(...), u = units → { ok, body, rows, after, before, keep }
  //   rows: [{ f, b, a }] for the card (shown in the shop's units)
  //   after / before: field → value, for Undo (before of a price that
  //   was empty is left out of before: the shop cannot be given back
  //   "no price" from here, keep names it)
  function plan(cur, ch, u) {
    if (!cur) return { ok: false, err: "The product was not found in the shop." };
    if (cur.type === "variable" && !cur.parent) {
      return { ok: false, err: "“" + cur.name + "” has variations: give variation (its id or its option, as shop_find lists them)." };
    }
    if (cur.type === "grouped" || cur.type === "external") {
      var stockish = ["stock_quantity", "manage_stock", "stock_status"].some(function (k) { return has(ch.set, k); }) || ch.add != null;
      if (stockish) return { ok: false, err: "“" + cur.name + "” is a " + cur.type + " product; the shop keeps no stock for it." };
    }
    var want = {};
    var ks = Object.keys(ch.set);
    for (var i = 0; i < ks.length; i++) {
      var k = ks[i], v = ch.set[k], r;
      if (k === "weight") r = amount(v, "weight", u.weight);
      else if (DIMS.indexOf(k) >= 0) r = amount(v, k, u.dimension);
      else if (k === "regular_price") r = price(v, "regular_price");
      else if (k === "sale_price") r = v === "" ? { v: "" } : price(v, "sale_price");
      else if (k === "stock_quantity") r = int(v, "stock_quantity", 0, 1000000000);
      else r = { v: v };
      if (r.err) return { ok: false, err: r.err };
      want[k] = r.v;
    }
    if (ch.add != null) {
      if (cur.manage_stock !== true) return { ok: false, err: "“" + cur.name + "” has no stock count in the shop; give stock_quantity to start one." };
      var nq = (cur.stock_quantity || 0) + ch.add;
      if (nq < 0) return { ok: false, err: "The shop has " + (cur.stock_quantity || 0) + " of “" + cur.name + "”; " + (-ch.add) + " fewer would be below 0." };
      want.stock_quantity = nq;
    }
    // a stock count needs the shop to count stock
    if (has(want, "stock_quantity") && cur.manage_stock !== true && !has(want, "manage_stock")) want.manage_stock = true;
    if (cur.manage_stock === "parent" && (has(want, "stock_quantity") || want.manage_stock === true)) want.manage_stock = true;
    if (has(want, "stock_quantity") && want.manage_stock === false) return { ok: false, err: "A stock count needs manage_stock true." };
    var reg = has(want, "regular_price") ? want.regular_price : cur.regular_price;
    var sale = has(want, "sale_price") ? want.sale_price : cur.sale_price;
    if (sale !== "" && (reg === "" || +sale >= +reg)) return { ok: false, err: "The sale price (" + sale + ") must be lower than the regular price (" + (reg || "none") + "); the shop would ignore it." };
    var body = {}, rows = [], after = {}, before = {}, keep = [];
    FIELDS.forEach(function (k) {
      if (!has(want, k)) return;
      var was = cur[k];
      if (k === "manage_stock" && was === "parent") was = false;
      if (same(k, was, want[k])) return;
      if (DIMS.indexOf(k) >= 0) { body.dimensions = body.dimensions || {}; body.dimensions[k] = want[k]; }
      else body[k] = want[k];
      after[k] = want[k];
      if (k === "regular_price" && was === "") keep.push(k);
      else if (!(k === "stock_quantity" && was == null)) before[k] = was == null ? "" : was;   // no count before: manage_stock goes back
      rows.push({ f: ROW[k], k: k, b: show(k, was, u), a: show(k, want[k], u) });
    });
    if (!rows.length) return { ok: false, err: "Nothing would change: “" + cur.name + "” already has that." };
    return { ok: true, body: body, rows: rows, after: after, before: before, keep: keep };
  }
  function show(k, v, u) {
    if (v === "" || v == null) return "";
    if (k === "weight") return v + " " + u.weight;
    if (DIMS.indexOf(k) >= 0) return v + " " + u.dimension;
    return String(v);   // manage_stock true|false, stock_status: assistant.js chgValue names them
  }

  // Undo: cur = the shop's values now. Only while every field still has
  // what the Assistant set (else someone changed it since: nothing is
  // touched). → { ok, body } | { ok:false, err }
  function undoPlan(cur, mem) {
    if (!cur) return { ok: false, err: "gone" };
    var ks = Object.keys(mem.after || {});
    for (var i = 0; i < ks.length; i++) {
      var k = ks[i], now = cur[k];
      if (k === "manage_stock" && now === "parent") now = false;
      if (!same(k, now, mem.after[k])) return { ok: false, err: "changed" };
    }
    var body = {}, n = 0;
    Object.keys(mem.before || {}).forEach(function (k) {
      if (DIMS.indexOf(k) >= 0) { body.dimensions = body.dimensions || {}; body.dimensions[k] = mem.before[k]; }
      else body[k] = mem.before[k];
      n++;
    });
    if (!n) return { ok: false, err: "keep" };
    return { ok: true, body: body };
  }

  // ---------- AS-SHOP W2 (Chris 2026-11-29, parity card «Ναι, με κάρτα
  // Εφαρμογή»): orders, sales, coupons and new draft products, inside the
  // allowlist links/core.js and relay/ext.js already have (orders: read,
  // status, a note; reports: sales and top sellers; coupons: by code,
  // created; products: a new DRAFT). No customer's name, address, e-mail
  // or phone ever leaves this file: an order is its number, status,
  // date, money and lines.
  var ORDER_ST = ["pending", "processing", "on-hold", "completed", "cancelled", "refunded", "failed"];   // = links/core.js ORDER_ST
  var ORDERS_MAX = 50, ITEMS_MAX = 30, NOTE_MAX = 1000, TOP_MAX = 20, CPN_MAX = 10, SALES_DAYS = 400;
  var CPN_CODE = /^[A-Za-z0-9_-]{3,40}$/, YMD = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
  function okDay(v) { return typeof v === "string" && YMD.test(v) && !isNaN(Date.parse(v + "T00:00:00Z")) && new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v; }
  function ordersReq(o) {
    var q = "/orders?per_page=" + ORDERS_MAX + "&page=1&orderby=date&order=desc";
    if (o.status) q += "&status=" + o.status;
    if (o.after) q += "&after=" + o.after + "T00:00:00";
    return { m: "GET", path: q };
  }
  function orderReq(id) { return { m: "GET", path: "/orders/" + id }; }
  // the order list's arguments → { ok, status, after } | { ok:false, err }
  function ordersArgs(a) {
    a = isObj(a) ? a : {};
    var st = a.status == null || a.status === "" || a.status === "any" ? "" : String(a.status);
    if (st && ORDER_ST.indexOf(st) < 0) return { ok: false, err: "status is one of " + ORDER_ST.join(", ") + " (or leave it out for all)." };
    var af = a.after == null || a.after === "" ? "" : String(a.after);
    if (af && !okDay(af)) return { ok: false, err: "after is a day as YYYY-MM-DD." };
    return { ok: true, status: st, after: af, order: wooId(a.order) };
  }
  // an order as the Assistant may see it (no person's data)
  function orderView(o) {
    if (!isObj(o) || !wooId(o.id)) return null;
    var v = { id: o.id, number: plain(String(o.number || o.id), 40), status: ORDER_ST.indexOf(o.status) >= 0 ? o.status : plain(String(o.status || ""), 30),
              date: plain(String(o.date_created || ""), 19).replace("T", " ").slice(0, 16), total: money(o.total), currency: plain(String(o.currency || ""), 3) };
    if (money(o.total_tax)) v.tax = money(o.total_tax);
    if (money(o.shipping_total) && +o.shipping_total > 0) v.shipping = money(o.shipping_total);
    if (money(o.discount_total) && +o.discount_total > 0) v.discount = money(o.discount_total);
    if (o.payment_method_title) v.payment = plain(o.payment_method_title, 60);
    if (o.date_paid) v.paid = plain(String(o.date_paid), 19).replace("T", " ").slice(0, 16);
    if (o.date_completed) v.completed = plain(String(o.date_completed), 19).replace("T", " ").slice(0, 16);
    var items = Array.isArray(o.line_items) ? o.line_items : [];
    v.items = items.slice(0, ITEMS_MAX).map(function (l) {
      var x = { name: plain(l && l.name, 120), qty: isInt(l && l.quantity) ? l.quantity : 0, total: money(l && l.total) };
      if (l && l.sku) x.sku = plain(String(l.sku), 40);
      if (l && wooId(l.product_id)) x.product_id = l.product_id;
      return x;
    });
    if (items.length > ITEMS_MAX) v.more_items = items.length - ITEMS_MAX;
    var refunds = Array.isArray(o.refunds) ? o.refunds : [];
    if (refunds.length) v.refunded = money(refunds.reduce(function (n, r) { return n + Math.abs(parseFloat(r && r.total) || 0); }, 0));
    return v;
  }
  // shop_order_change: cur = the order now (orderView), a = the tool's
  // arguments → { ok, rows, put, note, after, before } | { ok:false, err }
  function orderPlan(cur, a) {
    if (!cur) return { ok: false, err: "The order was not found in the shop." };
    a = isObj(a) ? a : {};
    var st = a.status == null || a.status === "" ? "" : String(a.status);
    if (st && ORDER_ST.indexOf(st) < 0) return { ok: false, err: "status is one of " + ORDER_ST.join(", ") + "." };
    var note = typeof a.note === "string" ? a.note.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim() : "";
    if (note.length > NOTE_MAX) return { ok: false, err: "note is at most " + NOTE_MAX + " characters." };
    if (a.note_to_customer === true && !note) return { ok: false, err: "note_to_customer needs a note." };
    var rows = [], out = { ok: true, rows: rows, put: null, note: null, after: {}, before: {} };
    if (st && st !== cur.status) {
      out.put = { status: st };
      out.after.status = st;
      out.before.status = cur.status;
      rows.push({ f: "ostatus", k: "status", b: cur.status, a: st });
    }
    if (note) {
      out.note = { note: note, customer_note: a.note_to_customer === true };
      rows.push({ f: a.note_to_customer === true ? "onotecust" : "onote", k: "note", b: "", a: note.length > 300 ? note.slice(0, 299) + "…" : note });
    }
    if (!rows.length) return { ok: false, err: st ? "Nothing would change: order " + cur.number + " is already " + st + "." : "Give status, note or both." };
    return out;
  }
  function orderPutReq(id, body) { return { m: "PUT", path: "/orders/" + id, body: body }; }
  function orderNoteReq(id, body) { return { m: "POST", path: "/orders/" + id + "/notes", body: body }; }
  // Undo of a status: only while the shop still shows the Assistant's
  function orderUndoPlan(cur, mem) {
    if (!cur) return { ok: false, err: "gone" };
    if (!mem || !mem.after || !mem.after.status) return { ok: false, err: "none" };
    if (cur.status !== mem.after.status) return { ok: false, err: "changed" };
    return { ok: true, body: { status: mem.before.status } };
  }
  // ---- sales between two days (WooCommerce's own reports) ----
  function salesArgs(a) {
    a = isObj(a) ? a : {};
    var from = String(a.from || ""), to = String(a.to || "");
    if (!okDay(from) || !okDay(to)) return { ok: false, err: "from and to are days as YYYY-MM-DD." };
    var d = (Date.parse(to) - Date.parse(from)) / 86400000;
    if (d < 0) return { ok: false, err: "from must not be after to." };
    if (d > SALES_DAYS) return { ok: false, err: "At most " + SALES_DAYS + " days per call." };
    return { ok: true, from: from, to: to };
  }
  function salesReqs(x) {
    var q = "?date_min=" + x.from + "&date_max=" + x.to;
    return [{ m: "GET", path: "/reports/sales" + q }, { m: "GET", path: "/reports/top_sellers" + q }];
  }
  function salesView(sales, top) {
    var s = Array.isArray(sales) && isObj(sales[0]) ? sales[0] : isObj(sales) ? sales : {}, o = {};
    ["total_sales", "net_sales", "average_sales", "total_tax", "total_shipping", "total_refunds", "total_discount"].forEach(function (k) {
      if (s[k] != null && money(s[k]) !== "") o[k] = money(s[k]);
    });
    ["total_orders", "total_items", "total_customers"].forEach(function (k) { var n = parseInt(s[k], 10); if (isFinite(n)) o[k] = n; });
    o.top_sellers = (Array.isArray(top) ? top : []).slice(0, TOP_MAX).map(function (r) {
      var x = { name: plain(r && r.title || r && r.name, 120), quantity: parseInt(r && r.quantity, 10) || 0 };
      if (r && wooId(r.product_id)) x.product_id = r.product_id;
      return x;
    });
    return o;
  }
  // ---- coupons ----
  function couponReq(code) { return CPN_CODE.test(code) ? { m: "GET", path: "/coupons?code=" + code } : null; }
  function couponView(c) {
    if (!isObj(c)) return null;
    var o = { id: wooId(c.id), code: plain(String(c.code || ""), 40), discount_type: plain(String(c.discount_type || ""), 20), amount: money(c.amount) };
    if (c.date_expires) o.expires = String(c.date_expires).slice(0, 10);
    o.used = parseInt(c.usage_count, 10) || 0;
    if (c.usage_limit) o.usage_limit = c.usage_limit;
    if (c.usage_limit_per_user) o.usage_limit_per_user = c.usage_limit_per_user;
    if (money(c.minimum_amount) && +c.minimum_amount > 0) o.minimum_amount = money(c.minimum_amount);
    if (c.individual_use) o.individual_use = true;
    if (c.free_shipping) o.free_shipping = true;
    if (c.description) o.description = plain(c.description, 200);
    if (Array.isArray(c.email_restrictions) && c.email_restrictions.length) o.email_restricted = true;   // never the addresses
    return o;
  }
  // coupons to make → { ok, list, rows } | { ok:false, err }; the same
  // limits as links/core.js okCoupon (no e-mail restrictions here)
  function couponsPlan(list, today) {
    if (!Array.isArray(list) || !list.length || list.length > CPN_MAX) return { ok: false, err: "coupons is a list of 1 to " + CPN_MAX + " coupons." };
    var out = [], rows = [], seen = {};
    for (var i = 0; i < list.length; i++) {
      var c = list[i], w = "coupons[" + i + "]: ";
      if (!isObj(c)) return { ok: false, err: w + "must be an object." };
      var code = String(c.code || "").trim();
      if (!CPN_CODE.test(code)) return { ok: false, err: w + "code is 3 to 40 letters, digits, - or _ (e.g. WINTER10)." };
      if (seen[code.toLowerCase()]) return { ok: false, err: w + "code " + code + " is twice in this call." };
      seen[code.toLowerCase()] = 1;
      var ty = c.discount_type || "percent";
      if (ty !== "percent" && ty !== "fixed_cart") return { ok: false, err: w + "discount_type is percent or fixed_cart." };
      var am = money(c.amount);
      if (!am || !(+am > 0) || +am > 999999.99) return { ok: false, err: w + "amount must be more than 0, e.g. \"10\"." };
      if (ty === "percent" && +am > 100) return { ok: false, err: w + "a percentage is at most 100." };
      var ex = String(c.expires || "");
      if (!okDay(ex)) return { ok: false, err: w + "expires is the last day it works, YYYY-MM-DD." };
      if (today && ex < today) return { ok: false, err: w + "expires " + ex + " is already past." };
      var x = { code: code, discount_type: ty, amount: am.replace(/\.00$/, ""), date_expires: ex + "T23:59:59" };
      if (c.minimum_amount != null && c.minimum_amount !== "") {
        var mn = money(c.minimum_amount);
        if (!mn || +mn > 9999999.99) return { ok: false, err: w + "minimum_amount is an amount such as \"30\"." };
        x.minimum_amount = mn;
      }
      if (c.individual_use != null) {
        if (c.individual_use !== true && c.individual_use !== false) return { ok: false, err: w + "individual_use is true or false." };
        x.individual_use = c.individual_use;
      }
      if (c.usage_limit != null) {
        if (!isInt(c.usage_limit) || c.usage_limit < 1 || c.usage_limit > 100000) return { ok: false, err: w + "usage_limit is 1 to 100000." };
        x.usage_limit = c.usage_limit;
      }
      if (c.usage_limit_per_user != null) {
        if (!isInt(c.usage_limit_per_user) || c.usage_limit_per_user < 1 || c.usage_limit_per_user > 100) return { ok: false, err: w + "usage_limit_per_user is 1 to 100." };
        x.usage_limit_per_user = c.usage_limit_per_user;
      }
      if (c.description != null && c.description !== "") {
        var ds = String(c.description).replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 200);
        if (ds) x.description = ds;
      }
      out.push(x);
      rows.push({ title: code, sub: (ty === "percent" ? am.replace(/\.00$/, "") + "%" : am) + " · " + ex + (x.minimum_amount ? " · min " + x.minimum_amount : "") + (x.usage_limit ? " · ×" + x.usage_limit : "") });
    }
    return { ok: true, list: out, rows: rows };
  }
  function couponsReq(list) { return { m: "POST", path: "/coupons/batch", body: { create: list } }; }
  // ---- a new product, always a DRAFT (= links/core.js DRAFT_BODY) ----
  function draftPlan(a) {
    a = isObj(a) ? a : {};
    var name = plain(typeof a.name === "string" ? a.name : "", 200);
    if (!name) return { ok: false, err: "name is required." };
    var b = { name: name, type: "simple", status: "draft" }, rows = [{ f: "pname", k: "name", b: "", a: name }];
    if (a.sku != null && a.sku !== "") {
      if (!SKU_RE.test(String(a.sku))) return { ok: false, err: "sku is 1 to 40 letters, digits, - or _." };
      b.sku = String(a.sku);
      rows.push({ f: "psku", k: "sku", b: "", a: b.sku });
    }
    if (a.regular_price != null && a.regular_price !== "") {
      var pr = price(a.regular_price, "regular_price");
      if (pr.err) return { ok: false, err: pr.err };
      b.regular_price = pr.v;
      rows.push({ f: "price", k: "regular_price", b: "", a: pr.v });
    }
    ["short_description", "description"].forEach(function (k) {
      if (typeof a[k] === "string" && a[k].trim()) {
        b[k] = a[k].trim().slice(0, 8000);
        rows.push({ f: k === "description" ? "pdesc" : "pshort", k: k, b: "", a: plain(b[k], 300) });
      }
    });
    if (a.virtual != null) {
      if (a.virtual !== true && a.virtual !== false) return { ok: false, err: "virtual is true or false." };
      b.virtual = a.virtual;
      if (a.virtual) rows.push({ f: "pvirtual", k: "virtual", b: "", a: "true" });
    }
    return { ok: true, body: b, rows: rows };
  }
  function draftReq(body) { return { m: "POST", path: "/products", body: body }; }

  // ---- AS-SHOP W3 (Mail thread OK 2026-11-29): an existing product's
  // name, texts, status, categories and tags (PUT /products/<id>, never a
  // variation; = links/core.js PRODUCT_TEXT, okPHtml, PTEXT_BYTES) ----
  var P_STATUS = ["draft", "pending", "private", "publish"], PTEXT_BYTES = 15000, TERMS_MAX = 10, HTML_MAX = 8000;
  function okPHtml(v) {                          // = links/core.js okPHtml
    if (typeof v !== "string" || v.length > HTML_MAX || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(v)) return false;
    if (/<\s*\/?\s*(script|iframe|object|embed|style)\b/i.test(v) || /[\s"'\/]on[a-z]+\s*=/i.test(v)) return false;
    var d = v.replace(/&#x0*([0-9a-f]{1,6});?/gi, function (m, h) { var c = parseInt(h, 16); return c < 0x110000 ? String.fromCodePoint(c) : ""; })
      .replace(/&#0*([0-9]{1,7});?/g, function (m, n) { var c = +n; return c < 0x110000 ? String.fromCodePoint(c) : ""; })
      .replace(/&colon;/gi, ":").replace(/&[A-Za-z][A-Za-z0-9]{1,31};?/g, "").replace(/[\s\u0000-\u001f]+/g, "");
    return !/(javascript|vbscript|data):/i.test(d);
  }
  function utf8Len(t) { return unescape(encodeURIComponent(t)).length; }
  // the HTML as it would be sent: \r\n → \n, other control characters out
  function cleanHtml(v) { return String(v).replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim(); }
  function terms(l) {
    return (Array.isArray(l) ? l : []).filter(function (x) { return isObj(x) && wooId(x.id); })
      .map(function (x) { return { id: x.id, name: plain(String(x.name || ""), 80) }; });
  }
  // a product's texts as the shop has them (raw HTML kept for the before)
  function textView(p) {
    if (!isObj(p) || !wooId(p.id)) return null;
    return { id: p.id, name: typeof p.name === "string" ? p.name : "", description: typeof p.description === "string" ? p.description : "",
             short_description: typeof p.short_description === "string" ? p.short_description : "", status: String(p.status || ""),
             categories: terms(p.categories), tags: terms(p.tags), type: String(p.type || "") };
  }
  // a search word for /products/categories|tags (= links/core.js TERM_Q)
  function termWord(name) {
    var w = String(name || "").split(/[^\p{L}\p{N}._-]+/u).filter(Boolean).sort(function (a, b) { return b.length - a.length; })[0] || "";
    return w.slice(0, 40);
  }
  function termsReq(kind, name) {
    var w = termWord(name);
    return w ? { m: "GET", path: "/products/" + (kind === "tags" ? "tags" : "categories") + "?search=" + w + "&per_page=100" } : null;
  }
  // the shop's answer for a name → { id, name } | { err }
  function termPick(kind, name, list) {
    var f = fold(name), all = terms(list);
    var hit = all.filter(function (x) { return fold(x.name) === f; });
    if (hit.length === 1) return hit[0];
    var what = kind === "tags" ? "tag" : "category";
    if (hit.length > 1) return { err: "Several " + what + " named \"" + plain(name, 60) + "\": ids " + hit.map(function (x) { return x.id; }).join(", ") + ". Give the id." };
    var near = all.slice(0, 8).map(function (x) { return x.name + " (id " + x.id + ")"; });
    return { err: "The shop has no " + what + " \"" + plain(name, 60) + "\"" + (near.length ? ". Close: " + near.join(", ") : "") + ". New ones are made in WooCommerce." };
  }
  // the tool's arguments → { ok, set, names: { categories, tags } }
  function textArgs(a) {
    a = isObj(a) ? a : {};
    var set = {}, names = {}, n = 0;
    if (a.name != null && a.name !== "") {
      var nm = String(a.name).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
      if (!nm || nm.length > 200 || /[<>]/.test(nm)) return { ok: false, err: "name is plain text, 1 to 200 characters, without < or >." };
      set.name = nm; n++;
    }
    ["description", "short_description"].forEach(function (k) {
      if (a[k] == null) return;
      set[k] = cleanHtml(a[k]); n++;
    });
    if (set.description != null && !okPHtml(set.description)) return { ok: false, err: "description must be at most " + HTML_MAX + " characters of plain HTML: no script, iframe, object, embed or style, no on…= attributes, no javascript: or data: links." };
    if (set.short_description != null && !okPHtml(set.short_description)) return { ok: false, err: "short_description must be at most " + HTML_MAX + " characters of plain HTML: no script, iframe, object, embed or style, no on…= attributes, no javascript: or data: links." };
    if (a.status != null && a.status !== "") {
      if (P_STATUS.indexOf(a.status) < 0) return { ok: false, err: "status is one of " + P_STATUS.join(", ") + "." };
      set.status = a.status; n++;
    }
    var bad = "";
    ["categories", "tags"].forEach(function (k) {
      if (a[k] == null) return;
      if (!Array.isArray(a[k]) || !a[k].length || a[k].length > TERMS_MAX) { bad = k + " is the whole new list, 1 to " + TERMS_MAX + " names or ids."; return; }
      names[k] = a[k].map(function (x) { return String(x == null ? "" : x).trim(); });
      if (names[k].some(function (x) { return !x; })) bad = k + ": an empty name.";
      n++;
    });
    if (bad) return { ok: false, err: bad };
    if (!n) return { ok: false, err: "Give name, description, short_description, status, categories or tags." };
    return { ok: true, set: set, names: names };
  }
  function idsOf(l) { return l.map(function (x) { return x.id; }).sort(function (a, b) { return a - b; }).join(","); }
  // cur = textView (now), want = { name?, description?, …, categories?: [{id,name}], tags? }
  // → { ok, body, rows, after, before, undoOk }
  function textPlan(cur, want) {
    if (!cur) return { ok: false, err: "The product was not found in the shop." };
    var body = {}, rows = [], after = {}, before = {};
    ["name", "short_description", "description", "status"].forEach(function (k) {
      if (want[k] == null || want[k] === cur[k]) return;
      body[k] = want[k]; after[k] = want[k]; before[k] = cur[k];
      var show = k === "name" || k === "status" ? function (v) { return v; } : function (v) { return plain(v, 300); };
      rows.push({ f: k === "name" ? "pname" : k === "status" ? "pstatus" : k === "description" ? "pdesc" : "pshort", k: k, b: show(cur[k]), a: show(want[k]) });
    });
    ["categories", "tags"].forEach(function (k) {
      if (!want[k] || idsOf(want[k]) === idsOf(cur[k])) return;
      body[k] = want[k].map(function (x) { return { id: x.id }; });
      after[k] = idsOf(want[k]); before[k] = cur[k].map(function (x) { return { id: x.id }; });
      rows.push({ f: k === "tags" ? "ptags" : "pcats", k: k, b: cur[k].map(function (x) { return x.name; }).join(", "), a: want[k].map(function (x) { return x.name; }).join(", ") });
    });
    if (!rows.length) return { ok: false, err: "Nothing would change: the product already has that." };
    if (utf8Len(JSON.stringify(body)) > PTEXT_BYTES) return { ok: false, err: "The texts are too long together (at most about " + PTEXT_BYTES + " bytes; Greek letters count twice). Shorten them or change one at a time." };
    // Undo sends the old values back: only when they pass the same rules
    var undoOk = Object.keys(before).every(function (k) {
      if (k === "description" || k === "short_description") return okPHtml(before[k]);
      if (k === "name") return before[k].trim().length > 0 && before[k].length <= 200 && !/[\u0000-\u001f\u007f<>]/.test(before[k]);
      if (k === "status") return P_STATUS.indexOf(before[k]) >= 0;
      return before[k].length >= 1 && before[k].length <= TERMS_MAX;
    }) && utf8Len(JSON.stringify(before)) <= PTEXT_BYTES;
    return { ok: true, body: body, rows: rows, after: after, before: before, undoOk: undoOk };
  }
  function textPutReq(id, body) { return { m: "PUT", path: "/products/" + id, body: body }; }
  // Undo only while the shop still shows every value the Assistant set
  function textUndoPlan(cur, mem) {
    if (!cur) return { ok: false, err: "gone" };
    var ks = Object.keys(mem.after || {});
    for (var i = 0; i < ks.length; i++) {
      var k = ks[i];
      var now = k === "categories" || k === "tags" ? idsOf(cur[k]) : cur[k];
      if (now !== mem.after[k]) return { ok: false, err: "changed" };
    }
    return { ok: true, body: mem.before };
  }

  var api = {
    FIELDS: FIELDS, ROW: ROW, PER_PAGE: PER_PAGE, MAX_PAGES: MAX_PAGES, FIND_MAX: FIND_MAX, VAR_MAX: VAR_MAX,
    fold: fold, plain: plain, pickShop: pickShop, listReq: listReq, skuReq: skuReq, productReq: productReq, varsReq: varsReq,
    unitReqs: unitReqs, putReq: putReq, units: units, norm: norm, find: find, findVar: findVar, view: view,
    amount: amount, normArgs: normArgs, plan: plan, undoPlan: undoPlan, wooId: wooId,
    // AS-SHOP W2
    ORDER_ST: ORDER_ST, ORDERS_MAX: ORDERS_MAX, CPN_MAX: CPN_MAX, okDay: okDay, ordersArgs: ordersArgs, ordersReq: ordersReq, orderReq: orderReq, orderView: orderView,
    orderPlan: orderPlan, orderPutReq: orderPutReq, orderNoteReq: orderNoteReq, orderUndoPlan: orderUndoPlan, salesArgs: salesArgs, salesReqs: salesReqs, salesView: salesView,
    couponReq: couponReq, couponView: couponView, couponsPlan: couponsPlan, couponsReq: couponsReq, draftPlan: draftPlan, draftReq: draftReq,
    // AS-SHOP W3
    P_STATUS: P_STATUS, PTEXT_BYTES: PTEXT_BYTES, okPHtml: okPHtml, cleanHtml: cleanHtml, textView: textView, termWord: termWord, termsReq: termsReq, termPick: termPick,
    textArgs: textArgs, textPlan: textPlan, textPutReq: textPutReq, textUndoPlan: textUndoPlan
  };
  root.OrosAssistShop = api;
  if (NODE) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
