// ============================================================
// orOS Πίνακας W3 — what your sites send (Today app side)
// ------------------------------------------------------------
// The orOS Connect digest (read by Shop, shop/core.js) carries two
// areas for the Dashboard (contract PIN-WG, OROS_BIBLE.md
// «Πίνακας contract (PIN)»):
//   - attention: signals, shown in «Προσοχή» (today/attn.js asks
//     signals());
//   - widgets: a declaration of widgets with their data. orOS draws
//     them with its own templates (stat, list, signals); nothing the
//     site sends is markup or code. A widget's id on the screen is
//     "x:<site host>:<widget id>" (today/layout.js isExt).
// Read-only: the last read of each shop in "oros-shop-data" (synced),
// cleaned again here with today/signal.js. Nothing is written; an
// outside link opens in a new tab (noopener, noreferrer). PIN-REF:
// when the Dashboard opens it asks the shell for a read of a shop
// last read 5+ minutes ago, and Refresh asks with fresh=1 (shell
// orosShopBgNow, at most once a minute).
// Nothing shows while Shop is locked (APPLOCK-1) or switched off in
// the Dashboard's settings.
// Exposed as window.OrosTodayExt.
// ============================================================
(function () {
  "use strict";
  var S = window.OrosSignal;
  if (!S) return;

  var KEY = "oros-shop-data";
  var OLD_MS = 60 * 60 * 1000;            // PIN-FEED: a digest older than 1 h is marked
  var STALE_MS = 24 * 60 * 60 * 1000;     // Πίνακας W18 (BR-TODAY-45): older than a day warns
  // "" fresh, "old" (> 1 h: dimmed), "stale" (> 1 day: a warning)
  function ageOf(m, now) { var a = (now || Date.now()) - (Number(m) || 0); return a > STALE_MS ? "stale" : a > OLD_MS ? "old" : ""; }
  // The sites whose last read is older than a day → [{ site, m }].
  function staleSites(ctx) {
    if (!shopAllowed() || !shopOn(ctx)) return [];
    var now = Date.now();
    return sites().filter(function (s) { return s.m > 0 && ageOf(s.m, now) === "stale"; }).map(function (s) { return { site: s.site, m: s.m }; });
  }
  function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function parentWin() {
    try { return (window.parent && window.parent !== window) ? window.parent : null; } catch (e) { return null; }
  }
  // Shop locked (APPLOCK-1) → nothing.
  function shopAllowed() {
    var p = parentWin();
    try {
      var lk = p && p.orosLock;
      if (lk && lk.apps && typeof lk.apps.allowed === "function" && !lk.apps.allowed("shop")) return false;
    } catch (e) { return false; }
    return true;
  }
  function shopOn(ctx) {
    var list = ctx && ctx.res && Array.isArray(ctx.res.apps) ? ctx.res.apps : [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === "shop") return list[i].on !== false;
    return true;
  }

  // ---------- The sites, from the shops' last reads ----------
  var cache = { raw: undefined, sites: [] };
  function sites() {
    var raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { raw = null; }
    if (raw === cache.raw) return cache.sites;
    var d = null;
    try { d = JSON.parse(raw); } catch (e) { d = null; }
    var by = {};
    if (isObj(d) && isObj(d.shops)) Object.keys(d.shops).sort().forEach(function (a) {
      var e = d.shops[a], x = isObj(e) && isObj(e.x) ? e.x : null;
      if (!x || typeof x.site !== "string" || !S.extId(x.site, "a")) return;
      var m = Number(e.m) || 0;
      if (by[x.site] && by[x.site].m >= m) return;        // one site through two connections: the newer read
      var p = { id: x.site, name: x.site };
      by[x.site] = { acct: a, site: x.site, m: m, err: isObj(x.err) ? x.err : {},
                     att: S.cleanList(x.att, p, false), wg: S.normWidgets(x.wg, p) };
    });
    cache = { raw: raw, sites: Object.keys(by).sort().map(function (k) { return by[k]; }) };
    return cache.sites;
  }
  function siteOf(host) {
    var l = sites();
    for (var i = 0; i < l.length; i++) if (l[i].site === host) return l[i];
    return null;
  }
  function declOf(site, wid) {
    var l = site && site.wg ? site.wg.list : [];
    for (var i = 0; i < l.length; i++) if (l[i].id === wid) return l[i];
    return null;
  }
  function lang(ctx) { var l = String(ctx && ctx.locale ? ctx.locale() : "en").slice(0, 2); return l; }
  function nameOf(decl, l) { return decl ? (decl.name[l] || decl.name.en) : ""; }

  // «Προσοχή»: each site's attention list (+ its signals widgets'
  // items: the same key, so «ξέρω» on one hides both).
  function signals(ctx) {
    if (!shopAllowed() || !shopOn(ctx)) return [];
    return sites().map(function (s) { return s.att; }).filter(function (l) { return l.length; });
  }

  // The widgets the sites offer → [{ id, name, site, sizes, size, newer }].
  function catalogue(ctx) {
    if (!shopAllowed() || !shopOn(ctx)) return [];
    var out = [], l = lang(ctx);
    sites().forEach(function (s) {
      (s.wg ? s.wg.list : []).forEach(function (w) {
        var id = S.extId(s.site, w.id);
        if (id) out.push({ id: id, name: nameOf(w, l), site: s.site, sizes: w.sizes, size: w.size, newer: S.TEMPLATES.indexOf(w.template) < 0 });
      });
    });
    return out;
  }
  function name(id, ctx) {
    var x = S.parseExtId(id);
    if (!x) return id;
    var w = declOf(siteOf(x.producer), x.id);
    return w ? nameOf(w, lang(ctx)) : x.id;
  }
  function sizes(id) {
    var x = S.parseExtId(id), w = x ? declOf(siteOf(x.producer), x.id) : null;
    return w ? w.sizes : null;
  }

  // Πίνακας proposal 21 (BR-TODAY-71): what each shop owes its creators
  // (Revenue Splitter, digest x.splits, Shop's last read) →
  // [{ acct, site, cur, m, since, rows: [{ n, inc, pay, rem }] }], owed first.
  function splits(ctx) {
    if (!shopAllowed() || !shopOn(ctx)) return [];
    var d = null;
    try { d = JSON.parse(localStorage.getItem(KEY)); } catch (e) { d = null; }
    var out = [];
    if (isObj(d) && isObj(d.shops)) Object.keys(d.shops).sort().forEach(function (a) {
      var e = d.shops[a], x = isObj(e) && isObj(e.x) ? e.x : null;
      if (!x || !isObj(x.splits) || !Array.isArray(x.splits.rows)) return;
      var rows = x.splits.rows.filter(function (r) { return isObj(r) && typeof r.n === "string" && r.n; }).map(function (r) {
        return { n: r.n.slice(0, 80), inc: Number(r.inc) || 0, pay: Number(r.pay) || 0, rem: Number(r.rem) || 0 };
      }).sort(function (p, q) { return q.rem - p.rem || (p.n < q.n ? -1 : p.n > q.n ? 1 : 0); }).slice(0, 50);
      if (!rows.length) return;
      out.push({ acct: a, site: typeof x.site === "string" ? x.site : "", cur: typeof e.cur === "string" && /^[A-Z]{3}$/.test(e.cur) ? e.cur : "",
                 m: Number(e.m) || 0, since: typeof x.splits.since === "string" ? x.splits.since : "", rows: rows });
    });
    return out;
  }

  // Πίνακας proposal 15 (BR-TODAY-73): each shop's pre-order titles
  // (digest x.dates.pre, state preorder or tba) with this year's copies
  // and orders of that product (x.titles rows, same id) →
  // [{ acct, site, m, rows: [{ id, n, r, pe, st, q, o }] }], soonest first.
  function preorders(ctx) {
    if (!shopAllowed() || !shopOn(ctx)) return [];
    var d = null;
    try { d = JSON.parse(localStorage.getItem(KEY)); } catch (e) { d = null; }
    var out = [];
    if (isObj(d) && isObj(d.shops)) Object.keys(d.shops).sort().forEach(function (a) {
      var e = d.shops[a], x = isObj(e) && isObj(e.x) ? e.x : null;
      var pre = x && isObj(x.dates) && Array.isArray(x.dates.pre) ? x.dates.pre : [];
      var by = {};
      (x && isObj(x.titles) && Array.isArray(x.titles.rows) ? x.titles.rows : []).forEach(function (r) { if (isObj(r) && r.id > 0) by[r.id] = r; });
      var rows = pre.filter(function (p) { return isObj(p) && typeof p.n === "string" && p.n && (p.st === "preorder" || p.st === "tba"); }).map(function (p) {
        var t = by[p.id] || {};
        return { id: Number(p.id) || 0, n: p.n.slice(0, 120), r: typeof p.r === "string" ? p.r : "", pe: typeof p.pe === "string" ? p.pe : "", st: p.st,
                 q: Number(t.q) || 0, o: Number(t.o) || 0 };
      }).sort(function (p, q) { return (p.r || "9999") < (q.r || "9999") ? -1 : (p.r || "9999") > (q.r || "9999") ? 1 : (p.n < q.n ? -1 : 1); }).slice(0, 30);
      if (rows.length) out.push({ acct: a, site: typeof x.site === "string" ? x.site : "", m: Number(e.m) || 0, rows: rows });
    });
    return out;
  }

  // ---------- PIN-REF: ask for a read ----------
  var askedAt = 0;
  function ask(fresh) {
    var p = parentWin(), now = Date.now();
    if (!fresh && now - askedAt < 5 * 60000) return false;
    if (!sites().length && !fresh) return false;          // no site sends anything yet: SHOP-BG keeps its 15 minutes
    askedAt = now;
    try { return !!(p && typeof p.orosShopBgNow === "function" && p.orosShopBgNow({ fresh: !!fresh })); } catch (e) { return false; }
  }

  // ---------- Drawing ----------
  function openUrl(u) { if (u) { try { window.open(u, "_blank", "noopener,noreferrer"); } catch (e) {} } }
  function button(ctx, cls, text, onClick) {
    var b = ctx.el("button", cls, text);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }
  function hideAmounts() {
    var A = window.OrosTodayAttn;
    try { return !!(A && A.state().hide); } catch (e) { return false; }
  }
  function num(ctx, v, cur) {
    if (typeof v !== "number") return v;
    if (cur && hideAmounts()) return "•••";
    try {
      return cur ? new Intl.NumberFormat(ctx.locale(), { style: "currency", currency: cur }).format(v)
                 : new Intl.NumberFormat(ctx.locale(), { maximumFractionDigits: 2 }).format(v);
    } catch (e) { return String(v) + (cur ? " " + cur : ""); }
  }
  function dayText(ctx, due) {
    var day = S.dueDay(due);
    try {
      var s = new Date(Date.parse(day + "T12:00:00")).toLocaleDateString(ctx.locale(), { weekday: "short", day: "numeric", month: "short" });
      if (due.length > 10) s += " " + new Date(Date.parse(due)).toLocaleTimeString(ctx.locale(), { hour: "2-digit", minute: "2-digit" });
      return s;
    } catch (e) { return day; }
  }
  function when(ctx, ms) {
    try { return new Date(ms).toLocaleString(ctx.locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }
    catch (e) { return ""; }
  }

  function statBody(ctx, d) {
    var ul = ctx.el("ul", "x-stats");
    d.items.forEach(function (x) {
      var li = ctx.el("li", "x-stat");
      li.appendChild(ctx.el("span", "x-label", x.label));
      var v = num(ctx, x.value, x.currency);
      li.appendChild(ctx.el("span", "x-value", x.unit ? v + " " + x.unit : String(v)));
      if (typeof x.delta === "number") {
        var dl = ctx.el("span", "x-delta " + (x.delta > 0 ? "up" : x.delta < 0 ? "down" : "flat"),
          (x.delta > 0 ? "+" : x.delta < 0 ? "−" : "±") + num(ctx, Math.abs(x.delta)) + "%");
        li.appendChild(dl);
      }
      if (x.hint) li.appendChild(ctx.el("span", "x-hint", x.hint));
      ul.appendChild(li);
    });
    return ul;
  }
  function listBody(ctx, d) {
    var ul = ctx.el("ul", "rows");
    d.rows.forEach(function (r) {
      var li = ctx.el("li", "row");
      var b = ctx.el("button", "open");
      b.type = "button";
      var tx = ctx.el("span", "txt");
      tx.appendChild(ctx.el("span", "r-title", r.title));
      var bits = [];
      if (r.text) bits.push(r.text);
      if (r.due) bits.push(dayText(ctx, r.due));
      if (r.amount) bits.push(num(ctx, r.amount.value, r.amount.currency || ""));
      if (bits.length) tx.appendChild(ctx.el("span", "r-meta", bits.join(" · ")));
      b.appendChild(tx);
      if (r.link) b.addEventListener("click", function () { openUrl(r.link); });
      else b.disabled = true;
      li.appendChild(b);
      ul.appendChild(li);
    });
    return ul;
  }

  function widget(it, ctx) {
    var x = S.parseExtId(it.id);
    if (!x || !shopAllowed() || !shopOn(ctx)) return null;
    var site = siteOf(x.producer), decl = declOf(site, x.id);
    var box = ctx.shellOf(it);
    box.className += " group x-w";
    var head = ctx.el("div", "group-head");
    head.appendChild(ctx.el("span", "", decl ? nameOf(decl, lang(ctx)) : x.id));
    head.appendChild(ctx.el("span", "count x-site", x.producer));
    box.appendChild(head);
    if (!decl) {
      box.appendChild(ctx.el("div", "more", ctx.t(site ? "x.gone" : "x.waiting", { s: x.producer })));
      return box;
    }
    if (S.TEMPLATES.indexOf(decl.template) < 0) {
      box.appendChild(ctx.el("div", "more", ctx.t("x.newer")));
      return box;
    }
    var d = site.wg.data[decl.id];
    if (d && d.source_missing) {
      box.appendChild(ctx.el("div", "more", ctx.t("x.missing", { s: x.producer })));
      var acts = ctx.el("div", "det-acts");
      acts.appendChild(button(ctx, "det-act", ctx.t("x.openShop"), function () { var H = ctx.host(); if (H) H.open("shop", { shop: site.acct }); }));
      box.appendChild(acts);
      return box;
    }
    var shown = false;
    if (d && decl.template === "stat" && d.items.length) { box.appendChild(statBody(ctx, d)); shown = true; }
    else if (d && decl.template === "list" && d.rows.length) { box.appendChild(listBody(ctx, d)); shown = true; }
    else if (d && decl.template === "signals") {
      var A = window.OrosTodayAttn;
      var p = { id: x.producer, name: x.producer };
      var ul = A && typeof A.rows === "function" ? A.rows(ctx, S.cleanList(d.items, p, false)) : null;
      if (ul) { box.appendChild(ul); shown = true; }
    }
    if (!shown) box.appendChild(ctx.el("div", "more w-none", ctx.t("x.empty")));
    var foot = [];
    if (d && d.more) foot.push(ctx.t("x.more", { n: d.more }));
    // W18: an old read is dimmed, with its time and Refresh; over a day it warns
    var age = ageOf(site.m);
    if (age) {
      box.classList.add("x-" + age);
      foot.push(ctx.t(age === "stale" ? "x.stale" : "x.old", { w: when(ctx, site.m) }));
    }
    if (foot.length || decl.link) {
      var f = ctx.el("div", "det-acts x-foot");
      if (foot.length) f.appendChild(ctx.el("span", "more" + (age === "stale" ? " late" : ""), foot.join(" · ")));
      if (age) f.appendChild(refreshBtn(ctx));
      if (decl.link) f.appendChild(button(ctx, "det-act", ctx.t("x.open"), function () { openUrl(decl.link); }));
      box.appendChild(f);
    }
    return box;
  }

  // W18: one Refresh for old reads: the sites (fresh=1), feed files and
  // web addresses, each through its own reader.
  function refreshBtn(ctx) {
    var b = button(ctx, "det-act x-refresh", ctx.t("x.refresh"), function () {
      b.disabled = true;
      b.textContent = ctx.t("x.asked");
      ask(true);
      var A = window.OrosTodayAttn;
      if (A) { A.refreshFeeds(true, ctx.render); A.refreshUrls(true, ctx.render); }
    });
    return b;
  }

  window.OrosTodayExt = {
    sites: sites, signals: signals, catalogue: catalogue, name: name, sizes: sizes,
    widget: widget, ask: ask, ageOf: ageOf, staleSites: staleSites, refreshBtn: refreshBtn, when: when,
    allowed: function (ctx) { return shopAllowed() && shopOn(ctx); }, openUrl: openUrl,   // Πίνακας proposal 20 (BR-TODAY-70)
    splits: splits,                                                                         // Πίνακας proposal 21 (BR-TODAY-71)
    preorders: preorders                                                                    // Πίνακας proposal 15 (BR-TODAY-73)
  };
})();
