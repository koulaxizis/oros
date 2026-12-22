// ============================================================
// orOS Mail — Today provider (v1.0.0)
// Loaded by the shell (today/host.js) through apps.json "today".
// Read-only. Only COUNTS: one top line per account with unread
// messages in its Inbox ("3 unread · me@example.com · as of 08:40"),
// never a sender, a subject or a message. The count is the one Mail
// keeps on this device (IndexedDB "oros-mail", store "folders",
// written when Mail refreshes its folders), so the line says when
// that was. No relay call, no password, no network. Accounts come
// from oros-mail-data. The database is opened WITHOUT a version and
// closed at once, as mail/notify.js does, so Mail's own upgrades are
// never blocked; no database → no line.
// Mail is in the Assistant's NEVER_APPS: its lines never get the
// "Send to assistant" button (BR-TODAY-6); inside Mail the existing
// Mail → Assistant bridge works per message. Opens that account's
// Inbox (__orosOpenAt: { acct, folder: "INBOX" }).
// Πίνακας proposal 23 (BR-TODAY-81): clients(ctx), counts of mail from
// clients (unread, and 2+ days without a reply) from the same device
// cache ("heads"); counts only, never a sender or a subject.
// ============================================================
(function (root) {
  "use strict";
  var KEY = "oros-mail-data";
  var DB_NAME = "oros-mail";
  var ACCT_RE = /^[a-z0-9]{6,40}$/;
  var TXT = {
    en: { "today.one": "1 unread", "today.many": "{n} unread", "today.at": "as of {t}" },
    el: { "today.one": "1 αδιάβαστο", "today.many": "{n} αδιάβαστα", "today.at": "στις {t}" }
  };

  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function ymdOf(d) { return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }

  // The living accounts of the synced blob, in its order.
  function accounts(data) {
    if (!data || typeof data !== "object" || !Array.isArray(data.accounts)) return [];
    var tombs = data.tombs && typeof data.tombs === "object" ? data.tombs : {};
    return data.accounts.filter(function (a) {
      return a && typeof a.id === "string" && ACCT_RE.test(a.id) && typeof a.email === "string" &&
        !(typeof tombs[a.id] === "number" && typeof a.m === "number" && tombs[a.id] >= a.m);
    });
  }

  // Pure (tests): accounts + { acctId: { list, at } } → rows.
  function rows(accts, recs, today, lang) {
    // A pack language: English + the mail pack, when one is loaded.
    var I = typeof window !== "undefined" && window.orosI18n;
    if (I && lang && !TXT[lang]) I.table(TXT, "mail", lang);
    var w = TXT[lang] || TXT.en, out = [];
    accts.forEach(function (a) {
      var rec = recs[a.id];
      if (!rec || !Array.isArray(rec.list)) return;
      var n = 0;
      rec.list.forEach(function (f) {
        if (f && f.name === "INBOX" && typeof f.unseen === "number" && f.unseen > 0) n += Math.floor(f.unseen);
      });
      if (n <= 0) return;
      var text = "";
      if (typeof rec.at === "number" && rec.at > 0) {
        var d = new Date(rec.at), hm = pad2(d.getHours()) + ":" + pad2(d.getMinutes());
        text = w["today.at"].replace("{t}", ymdOf(d) === today ? hm : pad2(d.getDate()) + "/" + pad2(d.getMonth() + 1) + " " + hm);
      }
      var who = typeof a.name === "string" && a.name.trim() ? a.name.trim() : a.email;
      out.push({
        id: a.id,
        due: today,
        title: (n === 1 ? w["today.one"] : w["today.many"].replace("{n}", n > 9999 ? "9999+" : n)) + " · " + who,
        text: text,
        kind: "info",
        target: { acct: a.id, folder: "INBOX" }
      });
    });
    return out;
  }

  // Πίνακας proposal 23 (BR-TODAY-81): mail from your clients, counts
  // only: per account, the messages in its Inbox (as Mail last cached
  // them on this device, IndexedDB "heads") whose sender is a client
  // (an email of a CRM customer or one of its people, or of a Billing
  // client): unread ones, and ones older than 2 days still without a
  // reply (no \Answered). Never a sender, a subject or a message.
  // → [{ acct, who, unread, wait, at }] (accounts with any)
  function clientEmails(crm, inv) {
    var set = {};
    function add(v) { var e = String(v || "").trim().toLowerCase(); if (e && e.indexOf("@") > 0 && e.length <= 200) set[e] = 1; }
    if (crm && typeof crm === "object" && Array.isArray(crm.cust)) crm.cust.forEach(function (c) {
      if (!c || typeof c !== "object" || c.del) return;
      add(c.email);
      (Array.isArray(c.people) ? c.people : []).forEach(function (p) { if (p && typeof p === "object") add(p.email); });
    });
    if (inv && typeof inv === "object" && Array.isArray(inv.clients)) inv.clients.forEach(function (c) {
      if (c && typeof c === "object" && !c.del) add(c.email);
    });
    return set;
  }
  function clientCounts(accts, heads, set, nowMs) {
    var out = [], old = nowMs - 2 * 86400000;
    accts.forEach(function (a) {
      var rec = heads[a.id];
      if (!rec || !Array.isArray(rec.msgs)) return;
      var unread = 0, wait = 0;
      rec.msgs.forEach(function (m) {
        if (!m || typeof m !== "object" || !m.from || typeof m.from.addr !== "string") return;
        if (!set[m.from.addr.trim().toLowerCase()]) return;
        var fl = Array.isArray(m.flags) ? m.flags : [];
        if (fl.indexOf("\\Seen") < 0) unread++;
        if (fl.indexOf("\\Answered") < 0 && typeof m.date === "number" && m.date > 0 && m.date < old) wait++;
      });
      if (!unread && !wait) return;
      var who = typeof a.name === "string" && a.name.trim() ? a.name.trim() : a.email;
      out.push({ acct: a.id, who: who.slice(0, 120), unread: unread, wait: wait, at: typeof rec.at === "number" ? rec.at : 0 });
    });
    return out;
  }

  function readFolders(ids) { return readStore("folders", ids); }
  // keys of one store (no database: {}); opened without a version
  function readStore(store, ids) {
    return new Promise(function (resolve) {
      var idb = null;
      try { idb = root.indexedDB; } catch (e) {}
      if (!ids.length || !idb || typeof idb.open !== "function") { resolve({}); return; }
      var rq;
      try { rq = idb.open(DB_NAME); } catch (e) { resolve({}); return; }
      rq.onupgradeneeded = function () { try { rq.transaction.abort(); } catch (e) {} };   // no database: create nothing
      rq.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); resolve({}); };
      rq.onblocked = function () { resolve({}); };
      rq.onsuccess = function () {
        var db = rq.result, out = {}, left = ids.length;
        db.onversionchange = function () { db.close(); };
        if (!db.objectStoreNames.contains(store)) { db.close(); resolve({}); return; }
        function done() { if (--left === 0) { db.close(); resolve(out); } }
        try {
          var st = db.transaction(store, "readonly").objectStore(store);
          ids.forEach(function (id) {
            var g = st.get(id);
            g.onsuccess = function () { if (g.result) out[id] = g.result; done(); };
            g.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); done(); };
          });
        } catch (e) { db.close(); resolve({}); }
      };
    });
  }

  var PROVIDER = {
    id: "mail",
    keys: [KEY],
    collect: function (ctx) {
      var accts = accounts(ctx.readJSON(KEY));
      if (!accts.length) return [];
      return readFolders(accts.map(function (a) { return a.id; })).then(function (recs) {
        return rows(accts, recs, ctx.today, ctx.lang);
      });
    },
    clients: function (ctx) {
      var accts = accounts(ctx.readJSON(KEY));
      if (!accts.length) return [];
      var set = clientEmails(ctx.readJSON("oros-crm-data"), ctx.readJSON("oros-invoices-data"));
      if (!Object.keys(set).length) return [];
      return readStore("heads", accts.map(function (a) { return a.id + "|INBOX"; })).then(function (got) {
        var heads = {};
        accts.forEach(function (a) { if (got[a.id + "|INBOX"]) heads[a.id] = got[a.id + "|INBOX"]; });
        return clientCounts(accts, heads, set, ctx.now);
      });
    }
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = PROVIDER;
    module.exports.rows = rows;
    module.exports.accounts = accounts;
    module.exports.clientEmails = clientEmails;
    module.exports.clientCounts = clientCounts;
  }
  if (root && root.document) {
    var list = root.orosTodayProviders = root.orosTodayProviders || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === PROVIDER.id) return;
    list.push(PROVIDER);
  }
})(typeof window !== "undefined" ? window : globalThis);
