// ============================================================
// orOS Pad — Tools › Site check (pad/sitecheck.js, BYHAND-1)
// ΑΥΤ-4 (Chris 2026-12-21: with no AI the user does everything by
// hand): the Assistant's web_check by hand. Is a site up (HTTP status,
// final address, type, size, time), its DNS records and its sitemap.
// Status and sitemap go through the orOS relay (Reader's network layer,
// feeds/fetch.js: Sensitive work respected, public hosts only), DNS
// through Cloudflare's DNS-over-HTTPS (never Google). Only the address
// the person typed; nothing is kept. The pure parts are in
// pad/devtools.js (siteUrl, dnsName, dohUrl, dohShape, sitemapUrl,
// sitemapParse). Results are set with textContent only.
// Loaded by pad/devui.js the first time Site check opens; it is the
// only Pad tool that goes on the network.
// ============================================================
(function () {
  "use strict";

  var RELAY_DEFAULT = "https://oros-mail-relay.koulaxizis.workers.dev";
  var feedsP = null;
  function loadFeeds(loadScript) {
    if (!feedsP) feedsP = loadScript("../feeds/core.js", function () { return window.orosFeedsCore || null; })
      .then(function () { return loadScript("../feeds/fetch.js", function () { return window.orosFeedsFetch; }); })
      .then(function (F) { if (!F) feedsP = null; return F; });
    return feedsP;
  }

  window.PadSiteCheck = function (X) {
    var t = X.t, H = X.H, D = X.D, showDev = X.showDev, devNote = X.devNote, devRow = X.devRow, insertText = X.insertText, loadScript = X.loadScript;
    var sel = String(X.sel || "").trim();
    showDev(t("site.title"), function (body) {
      var lab = H.el("label", "dv-lbl", t("site.addr"));
      var inp = H.el("input");
      inp.type = "text"; inp.id = "dv-site"; inp.spellcheck = false; inp.autocomplete = "off";
      inp.value = sel && sel.length < 300 && (D.siteUrl(sel) || D.dnsName(sel)) ? sel : "";
      inp.placeholder = "noxpress.tech";
      lab.appendChild(inp);
      body.appendChild(lab);
      var ty = H.el("select", "dv-sel");
      ty.setAttribute("aria-label", t("site.type"));
      D.DNS_TYPES.forEach(function (x) { var o = H.el("option", null, x); o.value = x; ty.appendChild(o); });
      var bar = H.el("div", "dv-site");
      var out = H.el("div", "dv-out");
      function wait() { out.textContent = ""; devNote(out, t("site.wait")); }
      function fail(why) { out.textContent = ""; devNote(out, why === "strict" ? t("site.strict") : t("site.fail", { why: why || "network" })); }
      bar.appendChild(H.button(t("site.status"), "chip sm", function () {
        var url = D.siteUrl(inp.value);
        if (!url) { out.textContent = ""; devNote(out, t("site.bad")); return; }
        wait();
        loadFeeds(loadScript).then(function (F) {
          if (!F) throw { code: "load" };
          var t0 = Date.now();
          return F.fetchOne(url, { via: "relay", relay: function () { return F.relayUrl({}) || RELAY_DEFAULT; }, timeout: 15000 }).then(function (r) {
            out.textContent = "";
            devRow(out, t("site.code"), String(r.status), false);
            devRow(out, t("site.final"), String(r.finalUrl || r.url || url), false);
            if (r.type) devRow(out, t("site.kind"), String(r.type), false);
            devRow(out, t("site.size"), String(r.bytes ? r.bytes.length : 0) + " B", false);
            if (r.lm) devRow(out, t("site.lm"), String(r.lm), false);
            devRow(out, t("site.ms"), (Date.now() - t0) + " ms", false);
          });
        }).catch(function (e) {
          var code = (e && e.code) || "network";
          if (code === "strict") { fail("strict"); return; }
          out.textContent = ""; devNote(out, t("site.down", { why: code }));
        });
      }));
      bar.appendChild(H.button(t("site.dns"), "chip sm", function () {
        var du = D.dohUrl(inp.value, ty.value);
        if (!du) { out.textContent = ""; devNote(out, t("site.bad")); return; }
        wait();
        fetch(du, { headers: { Accept: "application/dns-json" }, credentials: "omit", referrerPolicy: "no-referrer" }).then(function (r) {
          if (!r.ok) throw { code: "HTTP " + r.status };
          return r.json();
        }).then(function (j) {
          var o = D.dohShape(j);
          out.textContent = "";
          devRow(out, t("site.dnsSt"), o.status, false);
          if (!o.records.length) devNote(out, t("site.none"));
          o.records.forEach(function (x) { devRow(out, x.type + " · TTL " + x.ttl, x.data, true); });
        }).catch(function (e) { fail((e && e.code) || "network"); });
      }));
      bar.appendChild(ty);
      bar.appendChild(H.button(t("site.sitemap"), "chip sm", function () {
        var url = D.sitemapUrl(inp.value);
        if (!url) { out.textContent = ""; devNote(out, t("site.bad")); return; }
        wait();
        loadFeeds(loadScript).then(function (F) {
          if (!F) throw { code: "load" };
          return F.fetchOne(url, { via: "relay", relay: function () { return F.relayUrl({}) || RELAY_DEFAULT; }, timeout: 15000 });
        }).then(function (r) {
          if (r.status < 200 || r.status > 299) throw { code: "HTTP " + r.status };
          var sm = D.sitemapParse(r.text || "");
          out.textContent = "";
          devNote(out, sm.kind === "index" ? t("site.index", { n: sm.n }) : t("site.n", { n: sm.n }));
          if (sm.cut) devNote(out, t("site.cut"));
          if (sm.urls.length) out.appendChild(H.button(t("site.insert"), "chip sm", function () { insertText(sm.urls.join("\n") + "\n"); }));
          var ul = H.el("ul", "dv-list");
          sm.urls.forEach(function (u) { ul.appendChild(H.el("li", null, u)); });
          out.appendChild(ul);
        }).catch(function (e) { fail((e && e.code) || "network"); });
      }));
      body.appendChild(bar);
      devNote(body, t("site.hint"));
      body.appendChild(out);
      inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); bar.querySelector("button").click(); } });
    });
  };
})();
