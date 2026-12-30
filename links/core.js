// ============================================================
// orOS Connected services — core.js (pure, v1.0.0)
// The accounts orOS keeps for other platforms (a WooCommerce shop
// first; more in later waves, up to Todoist for To-Do in wave 6A) and the rules every app shares. No DOM,
// no storage, no network: the shell side (links/host.js), Settings and
// the node tests all use this file, so they can never disagree.
//
// Data (synced slice "links", key oros-links-data):
//   { ver: 1, accts: [ { id, m, p, name, site, env?, vat?, ks, s, sm, d } … ] }
//   sorted by id (R26). One row per account:
//     id    [a-z0-9]{8,24}, random, made once on the device that adds it
//     m     ms of the last real change (R27)
//     p     platform id ("woo")
//     name  the label the person gave it (≤ 60)
//     site  the address, normalised: "https://host[/path]" (≤ 200);
//           "" for a platform with fixed hosts
//     env   (fixed-host platforms only) "test" | "live": which of the
//           platform's environments (separate accounts and keys)
//     vat   (invoicing providers only) the issuer's 9-digit ΑΦΜ
//     db    (Odoo only) the database name, "" when the address has one
//   A row of a platform this version doesn't know is dropped by the
//   merge here (an older device keeps living without it; the device
//   that added it keeps it, the union restores it on the next pull).
//     ks    1 = "use these keys on all my devices": the keys travel in
//           s, sealed with the sync passphrase (orosSync.vaultCrypto).
//           On by default for a new account and, once, for every
//           account older than KS-ON (links/host.js), bank keys too
//     s     that sealed copy ("" when ks is off or not sealed yet)
//     sm    when the sealed keys were last changed (ms)
//     d     1 = removed: only id, m, p and d stay (LWW keeps the
//           removal on every device; a newer edit cannot resurrect a
//           removed row because nothing can edit it any more)
//   Keys themselves are NEVER in the slice in clear: each device keeps
//   them sealed in IndexedDB "oros-links" (links/host.js).
//
// Merge: LWW per id by m; equal m → the larger canonical JSON (R5);
// a removed copy wins at equal m. Canonical and idempotent (R26).
//
// Also here: ids for imported records (extId: the same external
// record gets the same orOS id on every device, R16) and the request
// allowlist (checkReq) that the relay's "ext" operation enforces too
// (relay/ext.js keeps its own copy; tests/links.test.js runs the same
// cases against both).
// ============================================================
(function (root) {
  "use strict";

  var VER = 1;
  var ID_RE = /^[a-z0-9]{8,24}$/;
  // SEAL_LEN: an Enable Banking private key (PEM, up to 4096 bits) sealed
  // with the sync passphrase is ~6 KB; an older device drops a longer
  // copy only for itself (equal m: the larger canonical JSON wins back).
  var NAME_LEN = 60, SITE_LEN = 200, SEAL_LEN = 9000;
  var MAX_ACCTS = 50;
  var VAT_RE = /^[0-9]{9}$/;
  var RS_KEY = /^rsc_[A-Za-z0-9_-]{16,128}$/;   // = relay/ext.js
  var DB_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/;

  // Platforms. fields: what the Add dialog asks for (keys = secrets).
  //   key re: the exact shape of each secret, so a typo shows before a call
  var PLATFORMS = {
    woo: {
      name: "WooCommerce",
      site: true,
      keys: [
        { k: "ck", re: /^ck_[a-f0-9]{40}$/ },
        { k: "cs", re: /^cs_[a-f0-9]{40}$/ },
        // RS-CTR (Revenue Splitter 1.14.2+): the optional, narrow
        // contracts key (WP admin › Noxpress › RS Συμφωνητικά), the only
        // key the contracts routes take (RS_ROUTE); the key above stays Read
        { k: "rsk", re: RS_KEY, opt: 1 }
      ],
      apps: ["stock", "newsletter", "publish", "budget", "crm", "shop"],
      probe: "/products?per_page=1"
    },
    // timologisi.online (Novus Conceptus): a Greek e-invoicing provider.
    // Issues documents and sends them to myDATA (AADE); fixed hosts per
    // environment, one API key (header API-KEY).
    tol: {
      name: "timologisi.online",
      site: false,
      env: { test: "provider-dev.timologisi.online", live: "provider.timologisi.online" },
      root: "/api/v1/Provider",
      vat: true,
      keys: [
        { k: "key", re: /^[A-Za-z0-9._~+\/=-]{16,200}$/ }
      ],
      apps: ["invoices"],
      probe: "/GetCreditsBalance",
      once: true                    // a POST issues a tax document: never sent twice by a fallback
    },
    // Email marketing (wave 3): subscribers and unsubscribes with a
    // Newsletter list. Fixed hosts, one key each.
    mlite: {
      name: "MailerLite",
      site: false,
      host: "connect.mailerlite.com",
      root: "/api",
      keys: [{ k: "key", re: /^[A-Za-z0-9._-]{20,2000}$/ }],
      apps: ["newsletter"],
      probe: "/groups?limit=1"
    },
    // Mailchimp: the host comes from the key's data centre ("…-us21");
    // it does not answer browsers, so it always goes through the relay.
    mchimp: {
      name: "Mailchimp",
      site: false,
      hostOf: function (keys) { var m = /-([a-z]{2,4}[0-9]{1,3})$/.exec(keys && keys.key || ""); return m ? m[1] + ".api.mailchimp.com" : ""; },
      root: "/3.0",
      keys: [{ k: "key", re: /^[a-f0-9]{32}-[a-z]{2,4}[0-9]{1,3}$/ }],
      apps: ["newsletter"],
      probe: "/ping",
      relayOnly: true
    },
    brevo: {
      name: "Brevo",
      site: false,
      host: "api.brevo.com",
      root: "/v3",
      keys: [{ k: "key", re: /^xkeysib-[A-Za-z0-9-]{20,200}$/ }],
      apps: ["newsletter"],
      probe: "/account"
    },
    // CRMs (wave 4): companies, contacts, deals (and Pipedrive's open
    // activities) brought into CRM. Read-only: orOS never writes there.
    // HubSpot does not answer browsers, so it always goes through the relay.
    hubspot: {
      name: "HubSpot",
      site: false,
      host: "api.hubapi.com",
      root: "",
      keys: [{ k: "key", re: /^pat-[a-z0-9]{2,6}-[A-Za-z0-9-]{20,120}$/ }],
      apps: ["crm"],
      probe: "/crm/v3/objects/companies?limit=1",
      relayOnly: true
    },
    pdrive: {
      name: "Pipedrive",
      site: false,
      host: "api.pipedrive.com",
      root: "/api/v2",
      keys: [{ k: "key", re: /^[a-f0-9]{40}$/ }],
      apps: ["crm"],
      probe: "/stages?limit=1"
    },
    // Payments (wave 4B): Stripe's balance history into Budget. A
    // restricted key (rk_) only, read-only; always through the relay
    // (a secret key never talks to Stripe from a browser).
    stripe: {
      name: "Stripe",
      site: false,
      host: "api.stripe.com",
      root: "/v1",
      keys: [{ k: "key", re: /^rk_(live|test)_[A-Za-z0-9]{20,250}$/ }],
      apps: ["budget"],
      probe: "/balance",
      relayOnly: true
    },
    // Bank accounts (Budget BK-2): Enable Banking, an open-banking (PSD2)
    // provider, with the person's OWN application in restricted mode
    // (free, reads only the accounts they linked themselves). The keys
    // are the application id and its private key (PEM); a call carries
    // only a JWT signed from them on this device (links/host.js), so the
    // private key is never sent to anyone (the relay gets the JWT); it
    // travels only sealed in key sync like every other key (KS-ON).
    // Read-only account information, never payments. Added from
    // Budget › Banks (ownUi: not in the Settings add form).
    ebank: {
      name: "Enable Banking",
      site: false,
      host: "api.enablebanking.com",
      root: "",
      keys: [
        { k: "app", re: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/ },
        { k: "pem", re: /^-----BEGIN (RSA )?PRIVATE KEY-----[A-Za-z0-9+\/=\s]{200,6000}-----END (RSA )?PRIVATE KEY-----$/ }
      ],
      apps: ["budget"],
      probe: "/application",
      once: true,                   // a consent request / session: never sent twice by a fallback
      ownUi: "budget"
    },
    // PayPal Business (Budget BK-3): the person's OWN REST app on
    // developer.paypal.com (Client ID + Secret, live), with only the
    // "Transaction search" feature needed. orOS reads the transactions;
    // the relay exchanges the two keys for a token on each call (PayPal
    // gives no token to a browser page), so always through the relay.
    paypal: {
      name: "PayPal",
      site: false,
      host: "api-m.paypal.com",
      root: "",
      keys: [{ k: "key", re: /^[A-Za-z0-9_-]{40,128}$/ }, { k: "token", re: /^[A-Za-z0-9_-]{40,128}$/ }],
      apps: ["budget"],
      // the last day (a fixed path would fall outside PayPal's 3 years)
      probe: function (now) {
        return { m: "GET", path: "/v1/reporting/transactions?start_date=" + ppStamp(now - 86400000) + "&end_date=" + ppStamp(now - 60000) + "&page_size=1&page=1" };
      },
      relayOnly: true
    },
    // Invoice Ninja (wave 4C): the person's own install or invoicing.co.
    // Clients into CRM, payments into Budget. Read-only.
    ininja: {
      name: "Invoice Ninja",
      site: true,
      root: "/api/v1",
      keys: [{ k: "key", re: /^[A-Za-z0-9]{32,128}$/ }],
      apps: ["crm", "budget"],
      probe: "/clients?per_page=1"
    },
    // Odoo (wave 4D): the person's own install or <name>.odoo.com,
    // Odoo 19's JSON-2 API (POST /json/2/<model>/<method>, Bearer API
    // key, X-Odoo-Database when the server has several databases).
    // Contacts and opportunities into CRM. Read-only: only search_read,
    // with fixed fields and filters.
    odoo: {
      name: "Odoo",
      site: true,
      db: true,
      root: "/json/2",
      keys: [{ k: "key", re: /^[A-Za-z0-9_-]{20,128}$/ }],
      apps: ["crm"],
      probe: { m: "POST", path: "/res.company/search_read", body: { fields: ["partner_id"], limit: 1 } }
    },
    // Productivity (wave 6A): Todoist's projects and open tasks into
    // To-Do (API v1, Bearer personal token). Read-only.
    todoist: {
      name: "Todoist",
      site: false,
      host: "api.todoist.com",
      root: "/api/v1",
      keys: [{ k: "key", re: /^[A-Fa-f0-9]{40}$/ }],
      apps: ["todo"],
      probe: "/projects?limit=1"
    },
    // Wave 6B: boards into Kanban, read-only. Trello: an API key and a
    // token (header Authorization: OAuth …); GitHub: a personal access
    // token, a repository's issues.
    trello: {
      name: "Trello",
      site: false,
      host: "api.trello.com",
      root: "/1",
      keys: [{ k: "key", re: /^[A-Fa-f0-9]{32}$/ }, { k: "token", re: /^[A-Za-z0-9]{64,100}$/ }],
      apps: ["kanban"],
      probe: "/members/me/boards?filter=open&fields=name"
    },
    github: {
      name: "GitHub",
      site: false,
      host: "api.github.com",
      root: "",
      keys: [{ k: "key", re: /^(ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{60,255})$/ }],
      apps: ["kanban", "todo"],
      probe: "/user/repos?per_page=1"
    },
    // Wave 6C: Raindrop.io collections and bookmarks into Bookmarks
    // (REST v1, Bearer test token of the user's own app). Read-only.
    raindrop: {
      name: "Raindrop.io",
      site: false,
      host: "api.raindrop.io",
      root: "/rest/v1",
      keys: [{ k: "key", re: /^[A-Za-z0-9-]{30,80}$/ }],
      apps: ["bookmarks"],
      probe: "/collections"
    },
    // Wave 6D: Notion pages into Notes, wave 6E: databases into
    // Spreadsheet (API 2022-06-28, Bearer token of the user's own
    // internal integration; only what is shared with it). Notion does
    // not answer browsers: always through the relay.
    notion: {
      name: "Notion",
      site: false,
      host: "api.notion.com",
      root: "/v1",
      keys: [{ k: "key", re: /^(secret_|ntn_)[A-Za-z0-9]{30,80}$/ }],
      apps: ["notes", "spreadsheet", "kanban"],
      probe: { m: "POST", path: "/search", body: { filter: { property: "object", value: "page" }, page_size: 1 } },
      relayOnly: true
    },
    // Time trackers (Timesheet T5): time entries, projects and clients
    // into Timesheet, read-only, each with the person's own token.
    // Toggl Track (API v9, Basic token:api_token).
    toggl: {
      name: "Toggl Track",
      site: false,
      host: "api.track.toggl.com",
      root: "/api/v9",
      keys: [{ k: "key", re: /^[a-f0-9]{32}$/ }],
      apps: ["timesheet"],
      probe: "/me"
    },
    // Clockify (API v1, header X-Api-Key): the user's own entries.
    clockify: {
      name: "Clockify",
      site: false,
      host: "api.clockify.me",
      root: "/api/v1",
      keys: [{ k: "key", re: /^[A-Za-z0-9+\/=_-]{30,100}$/ }],
      apps: ["timesheet"],
      probe: "/user"
    },
    // Harvest (API v2): a personal access token (key) and the account
    // id (token, sent as the header Harvest-Account-Id).
    harvest: {
      name: "Harvest",
      site: false,
      host: "api.harvestapp.com",
      root: "/v2",
      keys: [{ k: "key", re: /^[0-9]{3,12}\.pt\.[A-Za-z0-9_-]{30,200}$/ }, { k: "token", re: /^[0-9]{3,12}$/ }],
      apps: ["timesheet"],
      probe: "/users/me"
    },
    // Kimai 2 (the person's own install or kimai.cloud): an API token (Bearer).
    kimai: {
      name: "Kimai",
      site: true,
      root: "/api",
      keys: [{ k: "key", re: /^[A-Za-z0-9_-]{16,128}$/ }],
      apps: ["timesheet"],
      probe: "/version"
    },
    // AS-PF (Assistant wave 6, AH-5): Printful, read only, for the
    // Assistant (products synced to the shop, orders by number and
    // status, the catalogue). A store-level private token (Bearer).
    printful: {
      name: "Printful",
      site: false,
      host: "api.printful.com",
      root: "",
      keys: [{ k: "key", re: /^[A-Za-z0-9]{30,100}$/ }],
      apps: ["assistant"],
      probe: "/stores"
    },
    // AS-BF (Assistant wave 6b, AH-4b): Buffer, for the Assistant: the
    // channels, and posts saved as drafts only (the owner queues,
    // schedules or shares them in Buffer). A personal API key (Bearer).
    buffer: {
      name: "Buffer",
      site: false,
      host: "api.buffer.com",
      root: "",
      keys: [{ k: "key", re: /^[A-Za-z0-9._-]{20,400}$/ }],
      apps: ["assistant"],
      probe: { m: "POST", path: "/", body: { query: "query{account{organizations{id name}}}" } }   // = BF_ACCOUNT below
    },
    // AIQ-1 (AI usage, Chris 2026-12-21 D6): Cloudflare Workers AI's
    // neurons today, read with an API token that has only Account ›
    // Account Analytics › Read (not the Workers AI token). The account
    // id goes in the account row (db), not a secret. One fixed GraphQL
    // query (CF_Q) with variables only. api.cloudflare.com does not
    // answer browsers, so the relay carries it (relay/ext.js "cfai").
    cfai: {
      name: "Cloudflare Workers AI",
      site: false,
      db: true,
      dbRe: /^[a-f0-9]{32}$/,
      dbLocal: true,                    // the id goes in the query variables, never to the relay as db
      host: "api.cloudflare.com",
      root: "/client/v4",
      keys: [{ k: "key", re: /^[A-Za-z0-9_-]{30,80}$/ }],
      apps: ["assistant"],
      probe: "/user/tokens/verify",
      relayOnly: true
    },
    // AIQ-1 (D1, D5, D7): the Claude API's cost this month, read with an
    // Anthropic Admin key (sk-ant-admin01-…; Admin keys cannot be read
    // only, so orOS sends it only to the cost and organisation GETs
    // below). The key stays on the one device it was typed on (noSync:
    // never key sync), and the calls go only from the PC, through the
    // launcher of installed orOS / orOS Portable (pc), never the relay.
    antadm: {
      name: "Claude API (Admin key)",
      site: false,
      host: "api.anthropic.com",
      root: "/v1/organizations",
      keys: [{ k: "key", re: /^sk-ant-admin01-[A-Za-z0-9_-]{20,200}$/ }],
      apps: ["assistant"],
      probe: "/me",
      pc: true,
      noSync: true
    },
    // Newsletter wave E4: products from a Shopify shop through its
    // Storefront API (GraphQL, the public Storefront access token the
    // shop owner makes in a Headless or custom app). Read-only by
    // nature, answers browsers: never through the relay (it doesn't
    // know Shopify). Fixed queries only (SHOPIFY_Q).
    shopify: {
      name: "Shopify",
      site: true,
      root: "/api/2025-10",
      keys: [{ k: "key", re: /^[a-f0-9]{32}$/ }],
      apps: ["newsletter"],
      probe: { m: "POST", path: "/graphql.json", body: { query: "{shop{name}}" } },
      direct: true
    }
  };
  var PLATFORM_IDS = Object.keys(PLATFORMS);

  function isInt(v) { return typeof v === "number" && isFinite(v) && Math.floor(v) === v; }
  function cmpStr(x, y) { return x < y ? -1 : (x > y ? 1 : 0); }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function cleanText(s, max) {
    if (typeof s !== "string") return "";
    return s.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  }

  // ---------- Addresses ----------
  // Same rule as the relay's validHost: a public DNS name, no IP literal,
  // no local names.
  function validHost(h) {
    if (typeof h !== "string") return false;
    h = h.trim().toLowerCase().replace(/\.$/, "");
    if (h.length < 4 || h.length > 253) return false;
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(h)) return false;
    if (/^[0-9.]+$/.test(h)) return false;
    if (/\.(local|localhost|internal|lan|home|arpa|test|invalid)$/.test(h)) return false;
    return h !== "localhost";
  }
  var BASE_RE = /^(\/[a-z0-9._~-]{1,60}){0,3}$/i;
  // "shop.example.gr", "https://shop.example.gr/", "example.gr/shop"
  // → "https://shop.example.gr" / "https://example.gr/shop"; null when
  // it is not a public https address (http:// is refused: the keys
  // would travel in clear).
  // p: the platform, for its own app paths ("/odoo", "/web" for Odoo)
  function normSite(input, p) {
    var s = typeof input === "string" ? input.trim() : "";
    if (!s || s.length > SITE_LEN) return null;
    if (/^http:\/\//i.test(s)) return null;
    if (!/^https:\/\//i.test(s)) s = "https://" + s;
    var m = /^https:\/\/([^\/?#:@]+)(\/[^?#]*)?$/i.exec(s);
    if (!m) return null;
    var host = m[1].toLowerCase().replace(/\.$/, "");
    if (!validHost(host)) return null;
    var path = (m[2] || "").replace(/\/+$/, "").replace(/\/wp-json(\/.*)?$/i, "").replace(/\/api\/v1$/i, "").replace(/\/json\/2$/i, "");
    if (p === "odoo") path = path.replace(/\/(odoo|web)(\/.*)?$/i, "");
    if (p === "shopify") path = "";               // the Storefront API is at the shop's root
    if (!BASE_RE.test(path) || /(^|\/)\.\.?(\/|$)/.test(path)) return null;
    return "https://" + host + path;
  }
  function siteParts(site) {
    var n = normSite(site);
    if (!n) return null;
    var rest = n.slice(8), i = rest.indexOf("/");
    return { host: i < 0 ? rest : rest.slice(0, i), base: i < 0 ? "" : rest.slice(i) };
  }

  // ---------- Accounts ----------
  function normAcct(x) {
    if (!x || typeof x !== "object" || typeof x.id !== "string" || !ID_RE.test(x.id)) return null;
    if (!isInt(x.m) || x.m < 0 || !has(PLATFORMS, x.p)) return null;
    if (x.d === 1) return { id: x.id, m: x.m, p: x.p, d: 1 };
    var pl = PLATFORMS[x.p];
    var site = pl.site ? normSite(x.site, x.p) : "";
    if (site === null) return null;
    if (pl.env && !(typeof x.env === "string" && has(pl.env, x.env))) return null;
    if (pl.vat && !(typeof x.vat === "string" && VAT_RE.test(x.vat))) return null;
    var name = cleanText(x.name, NAME_LEN) || pl.name;
    var ks = x.ks === 1 && !pl.noSync ? 1 : 0;      // AIQ-1: a noSync key never travels
    var s = ks && typeof x.s === "string" && x.s.length <= SEAL_LEN && /^[\x20-\x7e]+$/.test(x.s) ? x.s : "";
    var out = { id: x.id, m: x.m, p: x.p, name: name, site: site };
    if (pl.env) out.env = x.env;                  // only where the platform has them: a WooCommerce
    if (pl.vat) out.vat = x.vat;                  // row keeps the bytes it had before (R26)
    if (pl.db) out.db = typeof x.db === "string" && (pl.dbRe || DB_RE).test(x.db) ? x.db : "";
    out.ks = ks;
    out.s = s;
    out.sm = s && isInt(x.sm) && x.sm >= 0 ? x.sm : 0;
    out.d = 0;
    return out;
  }
  function canon(v) { return JSON.stringify(v); }
  function wins(x, cur) {
    if (!cur) return true;
    if (x.m !== cur.m) return x.m > cur.m;
    if ((x.d === 1) !== (cur.d === 1)) return x.d === 1;
    return canon(x) > canon(cur);
  }
  function merge(A, B) {
    var best = Object.create(null);
    [A, B].forEach(function (d) {
      var list = d && typeof d === "object" && Array.isArray(d.accts) ? d.accts : [];
      list.forEach(function (raw) {
        var x = normAcct(raw);
        if (x && wins(x, best[x.id])) best[x.id] = x;
      });
    });
    var accts = Object.keys(best).sort(cmpStr).map(function (id) { return best[id]; });
    // the cap counts living accounts; removals always stay
    var alive = 0;
    accts = accts.filter(function (a) { return a.d === 1 || ++alive <= MAX_ACCTS; });
    return { ver: VER, accts: accts };
  }
  function live(data) {
    return ((data && data.accts) || []).filter(function (a) { return a.d !== 1; });
  }
  function find(data, id) {
    var list = (data && data.accts) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  // The secrets typed in the Add dialog: trimmed, each checked against
  // its platform's pattern. → { ok, keys, bad: [field] }
  function checkKeys(p, input) {
    var pl = PLATFORMS[p], out = {}, bad = [];
    if (!pl) return { ok: false, keys: null, bad: ["p"] };
    var opt = [];
    pl.keys.forEach(function (f) {
      var v = input && typeof input[f.k] === "string" ? input[f.k].trim() : "";
      if (f.opt && !v) { opt.push(f.k); return; }
      if (!f.re.test(v)) bad.push(f.k);
      else out[f.k] = v;
    });
    // optional keys come as a whole set or not at all
    var given = pl.keys.filter(function (f) { return f.opt && has(out, f.k); }).length;
    if (given && opt.length) bad = bad.concat(opt);
    return { ok: !bad.length, keys: bad.length ? null : out, bad: bad };
  }
  // RS-CTR: Revenue Splitter 1.14.2's contracts routes. Apps name them
  // "/rs/contracts…" like the other WooCommerce paths; they live at
  // <site>/wp-json/rs/v1/contracts… and take only the contracts key
  // (header X-RS-Key), never the WooCommerce key. A call is all of them
  // or none of them.
  // RS-PF / RS-PROD (Revenue Splitter 1.18.0): the Author Portal's page
  // and author-copy requests and the production stage take the same key.
  // CD-1 (Revenue Splitter 1.31.0): the creator details requests and the prefill
  var RS_ROUTE = /^\/rs\/(contract(s|-requests)|profile-requests|production|details(-requests)?)(\/|\?|$)/;
  function rsRoute(p, path) { return p === "woo" && typeof path === "string" && RS_ROUTE.test(path); }
  // RS-PF W2: a creator's photo (binary). Its type comes only from its
  // first bytes: JPEG, PNG or WebP (= relay/ext.js photoType).
  var RS_PHOTO = /^\/rs\/profile-requests\/[A-Za-z0-9_-]{1,64}\/photo$/, RS_PHOTO_MAX = 10 * 1024 * 1024;
  function rsPhoto(p, path) { return p === "woo" && typeof path === "string" && RS_PHOTO.test(path); }
  function photoType(u8) {
    if (!u8 || u8.length < 12) return "";
    if (u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) return "image/jpeg";
    var png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], i;
    for (i = 0; i < 8 && u8[i] === png[i]; i++) {}
    if (i === 8) return "image/png";
    function at(o, s) { for (var j = 0; j < s.length; j++) if (u8[o + j] !== s.charCodeAt(j)) return false; return true; }
    if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
    return "";
  }
  // → "all" | "none" | "mixed"
  function rsCall(p, reqs) {
    var list = Array.isArray(reqs) ? reqs : [reqs], n = 0;
    list.forEach(function (r) { if (r && rsRoute(p, r.path)) n++; });
    return !n ? "none" : (n === list.length ? "all" : "mixed");
  }
  // RS-CTR: a contracts list the relay would refuse (relay/ext.js
  // RS_RELAY_BYTES, its CPU budget) is sent only straight to the shop
  function relayTooBig(p, reqs) {
    return p === "woo" && Array.isArray(reqs) && reqs.some(function (r) {
      return r && r.m === "POST" && (r.path === "/rs/contracts" || r.path === "/rs/production" || r.path === "/rs/details") && r.body !== undefined &&
        JSON.stringify(r.body).length > RS_RELAY_BYTES;
    });
  }
  // The keys a call goes with: a contracts call only the contracts key
  // ({ rsk }, which may be missing), every other WooCommerce call { ck, cs }.
  function keysFor(p, keys, reqs) {
    if (!keys || typeof keys !== "object") return keys;
    if (p !== "woo") return keys;
    if (rsCall(p, reqs) === "all") return keys.rsk ? { rsk: keys.rsk } : {};
    return { ck: keys.ck, cs: keys.cs };
  }

  // ---------- Ids for imported records (R16) ----------
  // 64 bits of FNV-1a over "p|acct|kind|external id" → base36, with a
  // letter in front: 12–15 chars of [a-z0-9]. The same record imported
  // on two devices at once lands on one id, so the merge keeps one copy.
  function fnv(str, seed) {
    var h = seed >>> 0;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }
  function extId(p, acct, kind, xid) {
    var s = String(p) + "|" + String(acct) + "|" + String(kind) + "|" + String(xid);
    var a = fnv(s, 2166136261), b = fnv(s, 3735928559);
    return "x" + a.toString(36) + b.toString(36);
  }

  // ---------- Request allowlist (mirrored in relay/ext.js) ----------
  // A request: { m: "GET" | "PUT" | "POST", path: "/products?page=2", body?: object }
  // Paths are relative to the platform's API root (WooCommerce:
  // <site>/wp-json/wc/v3). Query values each have a pattern; a body may
  // only carry the listed keys.
  // AS-GH: GitHub repository routes the Assistant reads (= relay/ext.js)
  var GH_RP = "^\\/repos\\/[A-Za-z0-9-]{1,39}\\/[A-Za-z0-9._-]{1,100}\\/";
  function GH_REPO(rest) { return new RegExp(GH_RP + rest + "$"); }
  var GH_CONTENTS = new RegExp(GH_RP + "contents(\\/(?!\\.\\.?(\\/|$))[A-Za-z0-9._-]{1,100}){1,12}$");
  var GH_REF = /^(?!.*\.\.)[A-Za-z0-9._\/-]{1,100}$/;
  var NUM = /^[0-9]{1,9}$/, PER = /^([1-9]|[1-9][0-9]|100)$/,
      DT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$/,
      WORDS = /^[a-z][a-z,-]{0,80}$/, ORDERBY = /^(date|id|modified|title)$/, ORD = /^(asc|desc)$/;
  // orOS Connect's digest areas (= class-data.php areas()), comma separated
  var OC_AREAS = /^(sales|titles|stock|splits|costs|bookstores|dates)(,(sales|titles|stock|splits|costs|bookstores|dates)){0,6}$/;
  var DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, UID = /^[A-F0-9]{40}$/, MARK = /^[0-9]{1,20}$/,
      SERIES = /^[A-Za-z0-9._-]{1,50}$/, AA = /^[0-9]{1,15}$/, ITYPE = /^[0-9]{1,2}\.[0-9]$/;
  // The document types orOS issues through an invoicing provider.
  var TOL_TYPES = ["1.1", "1.2", "1.3", "2.1", "2.2", "2.3", "5.1", "5.2", "11.1", "11.2", "11.4"];
  var TOL_KEYS = ["issuer", "counterpart", "invoiceHeader", "paymentMethods", "invoiceDetails",
                  "taxesTotals", "invoiceSummary", "providerAdditionalInvoiceDetails"];
  var TOL_BYTES = 64 * 1024;
  // SendInvoices body: exactly one document, only the sections orOS
  // fills, one of the types above, at most 64 KB.
  function okInvoice(v) {
    if (!Array.isArray(v) || v.length !== 1) return false;
    var d = v[0];
    if (!d || typeof d !== "object" || Array.isArray(d)) return false;
    var ks = Object.keys(d);
    for (var i = 0; i < ks.length; i++) if (TOL_KEYS.indexOf(ks[i]) < 0) return false;
    var h = d.invoiceHeader;
    if (!h || typeof h !== "object" || TOL_TYPES.indexOf(h.invoiceType) < 0) return false;
    if (!d.issuer || typeof d.issuer !== "object" || !VAT_RE.test(String(d.issuer.vatNumber))) return false;
    var json;
    try { json = JSON.stringify(v); } catch (e) { return false; }
    return json.length <= TOL_BYTES;
  }
  // Email marketing (wave 3)
  var LIM1000 = /^([1-9][0-9]{0,2}|1000)$/, LIM500 = /^([1-9][0-9]?|[1-4][0-9]{2}|500)$/, LIM50 = /^([1-9]|[1-4][0-9]|50)$/,
      CURSOR = /^[A-Za-z0-9._=-]{1,600}$/, DTZ = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{3})?Z$/,
      ML_ST = /^(active|unsubscribed|unconfirmed|bounced|junk)$/, MC_ST = /^(subscribed|unsubscribed|cleaned|pending)$/,
      MC_LISTS_F = /^lists\.id,lists\.name,lists\.stats\.member_count,total_items$/,
      MC_MEMBERS_F = /^members\.email_address,members\.status,members\.merge_fields,members\.language,total_items$/;
  // CRMs (wave 4): fixed property lists, opaque page markers. A
  // Pipedrive cursor is base64: "+", "/" and "=" travel as %2B, %2F, %3D
  // (the only escapes checkReq lets through, and only where a pattern
  // below allows them).
  var LIM100 = /^([1-9]|[1-9][0-9]|100)$/, AFTER = /^[A-Za-z0-9_-]{1,200}$/,
      PD_CURSOR = /^([A-Za-z0-9._=-]|%2B|%2F|%3D){1,800}$/,
      HS_CO_F = /^name,domain,phone,address,city,zip,country,industry$/,
      HS_CT_F = /^firstname,lastname,email,phone,jobtitle$/,
      HS_DL_F = /^dealname,amount,dealstage,pipeline,closedate,deal_currency_code,closed_lost_reason$/,
      PD_DST = /^(open|won|lost)(,(open|won|lost)){0,2}$/, BOOL = /^(true|false)$/,
      TXN = /^txn_[A-Za-z0-9]{1,250}$/, UNIX = /^[0-9]{9,11}$/,
      IN_ACTIVE = /^active$/;
  // Todoist (wave 6A): opaque page cursors (base64; "+", "/", "=" escaped)
  var LIM200 = /^([1-9]|[1-9][0-9]|1[0-9]{2}|200)$/, PER50 = /^([1-9]|[1-4][0-9]|50)$/;
  // AS-PF (Printful): sync status, order status, a plain search word
  var PF_SYNC = /^(synced|unsynced|all)$/, PF_SEARCH = /^[A-Za-z0-9._+-]{1,60}$/,
      PF_ORDER = /^(draft|pending|failed|canceled|inprocess|onhold|partial|fulfilled|archived)$/;
  // Time trackers (Timesheet T5): days, timestamps, ids
  var TT_ISOZ = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/, TT_LDT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$/,
      TT_HEX24 = "[0-9a-f]{24}", TT_TRUE = /^true$/, TT_PER2000 = /^([1-9][0-9]{0,2}|1[0-9]{3}|2000)$/;
  // Notion (wave 6D): ids and page cursors are UUIDs
  var NT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  // Trello and GitHub (wave 6B): fixed field lists
  var TR_CARD_F = /^name,desc,due,idList,idLabels,closed,pos$/, TR_LIST_F = /^name,closed,pos$/;
  // Odoo (wave 4D): JSON-2 search_read bodies. The filters and field
  // lists are fixed: a body must carry exactly these (compared as JSON).
  var ODOO = {
    co_f: ["partner_id"],
    pt_dom: [["user_ids", "=", false]],
    pt_f: ["id", "name", "is_company", "parent_id", "type", "email", "phone", "website", "street", "street2", "zip", "city", "country_id", "vat", "function"],
    ld_dom: [["type", "=", "opportunity"], ["active", "in", [true, false]]],
    ld_f: ["id", "name", "partner_id", "expected_revenue", "probability", "active", "date_deadline", "date_closed", "lost_reason_id", "company_currency"],
    ord: "id",
    // Notion: search lists pages (wave 6D) or databases (wave 6E)
    nt_flt: { property: "object", value: "page" },
    nt_dbf: { property: "object", value: "database" }
  };
  // Shopify Storefront (Newsletter wave E4): the only queries orOS
  // sends, compared as text like the Odoo bodies above.
  var SF_PRODUCT = "id title handle onlineStoreUrl description availableForSale featuredImage{url altText width height} " +
    "priceRange{minVariantPrice{amount currencyCode}} compareAtPriceRange{minVariantPrice{amount currencyCode}} collections(first:5){nodes{title}}";
  var SHOPIFY_Q = {
    shop: "{shop{name}}",
    products: "query P($first:Int!,$after:String,$query:String){products(first:$first,after:$after,query:$query,sortKey:UPDATED_AT,reverse:true)" +
      "{pageInfo{hasNextPage endCursor} nodes{" + SF_PRODUCT + "}}}",
    nodes: "query N($ids:[ID!]!){nodes(ids:$ids){... on Product{" + SF_PRODUCT + "}}}"
  };
  Object.keys(SHOPIFY_Q).forEach(function (k) { ODOO["sf_" + k] = SHOPIFY_Q[k]; });
  var ODOO_J = {};
  Object.keys(ODOO).forEach(function (k) { ODOO_J[k] = JSON.stringify(ODOO[k]); });
  // Storefront variables: a page size, a page marker, a search, ids
  var SF_CUR = /^[A-Za-z0-9+\/=_:.-]{1,400}$/, SF_GID = /^gid:\/\/shopify\/Product\/[0-9]{1,20}$/;
  function okSfVars(v) {
    if (!onlyKeys(v, ["first", "after", "query", "ids"])) return false;
    if (v.first !== undefined && !(isInt(v.first) && v.first >= 1 && v.first <= 50)) return false;
    if (v.after !== undefined && v.after !== null && !(typeof v.after === "string" && SF_CUR.test(v.after))) return false;
    if (v.query !== undefined && v.query !== null && !(typeof v.query === "string" && v.query.length <= 100 && !/[\u0000-\u001f\u007f]/.test(v.query))) return false;
    return v.ids === undefined || listOf(v.ids, 1, 20, function (x) { return typeof x === "string" && SF_GID.test(x); });
  }
  var EMAIL_RE = /^[^\s@<>"',;:\\\/()\[\]]{1,64}@[A-Za-z0-9-]{1,63}(\.[A-Za-z0-9-]{1,63})*\.[A-Za-z]{2,63}$/;
  function okEmail(v) { return typeof v === "string" && v.length <= 254 && EMAIL_RE.test(v); }
  function okName(v) { return typeof v === "string" && v.length <= 120 && !/[\u0000-\u001f\u007f]/.test(v); }
  function onlyKeys(o, ks) {
    if (!o || typeof o !== "object" || Array.isArray(o)) return false;
    var k = Object.keys(o);
    for (var i = 0; i < k.length; i++) if (ks.indexOf(k[i]) < 0) return false;
    return true;
  }
  function listOf(v, min, max, fn) {
    if (!Array.isArray(v) || v.length < min || v.length > max) return false;
    for (var i = 0; i < v.length; i++) if (!fn(v[i])) return false;
    return true;
  }
  // MailerLite batch: only subscriber upserts, never "resubscribe" and
  // never a status other than "unsubscribed" (a new address starts
  // active; one that left can't be brought back from here).
  // AS-ML: a campaign draft's one email: subject, sender, HTML (≤ 100,000 characters)
  function mlText(v, max) { return typeof v === "string" && v.length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v); }
  function okMlEmail(x) {
    if (!x || typeof x !== "object" || Array.isArray(x)) return false;
    var ks = Object.keys(x);
    if (!has(x, "subject") || !has(x, "from_name") || !has(x, "from")) return false;
    return ks.every(function (k) {
      if (k === "subject" || k === "from_name") return mlText(x[k], 255);
      if (k === "from") return okEmail(x[k]);
      if (k === "content") return typeof x[k] === "string" && x[k].length > 0 && x[k].length <= 100000;
      return false;
    });
  }
  function okMlItem(x) {
    if (!onlyKeys(x, ["method", "path", "body"]) || x.method !== "POST" || x.path !== "api/subscribers") return false;
    var b = x.body;
    if (!onlyKeys(b, ["email", "fields", "groups", "status"]) || !okEmail(b.email)) return false;
    if (b.fields !== undefined && !(onlyKeys(b.fields, ["name"]) && (b.fields.name === undefined || okName(b.fields.name)))) return false;
    if (b.groups !== undefined && !listOf(b.groups, 1, 1, function (g) { return typeof g === "string" && /^[0-9]{1,20}$/.test(g); })) return false;
    return b.status === undefined || b.status === "unsubscribed";
  }
  function okMcMember(x) {
    if (!onlyKeys(x, ["email_address", "status", "merge_fields", "language"]) || !okEmail(x.email_address)) return false;
    if (x.status !== "subscribed" && x.status !== "unsubscribed") return false;
    if (x.merge_fields !== undefined && !(onlyKeys(x.merge_fields, ["FNAME"]) && (x.merge_fields.FNAME === undefined || okName(x.merge_fields.FNAME)))) return false;
    return x.language === undefined || x.language === "en" || x.language === "el";
  }
  function okBvRow(x) {
    if (!onlyKeys(x, ["email", "attributes"]) || !okEmail(x.email)) return false;
    return x.attributes === undefined || (onlyKeys(x.attributes, ["FIRSTNAME"]) && (x.attributes.FIRSTNAME === undefined || okName(x.attributes.FIRSTNAME)));
  }
  // Newsletter N1: a coupon for a newsletter issue. Only these fields,
  // always a code, a discount and an end date; a percentage at most 100.
  // Nothing here can change or delete a coupon that exists.
  var CPN_CODE = /^[A-Za-z0-9_-]{3,40}$/, CPN_EXP = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T23:59:59$/;
  var CPN_KEYS = ["code", "discount_type", "amount", "date_expires", "minimum_amount", "individual_use",
                  "usage_limit", "usage_limit_per_user", "email_restrictions", "description"];
  function okCoupon(x) {
    if (!onlyKeys(x, CPN_KEYS)) return false;
    if (typeof x.code !== "string" || !CPN_CODE.test(x.code)) return false;
    if (x.discount_type !== "percent" && x.discount_type !== "fixed_cart") return false;
    if (typeof x.amount !== "string" || !/^[0-9]{1,6}(\.[0-9]{1,2})?$/.test(x.amount) || !(+x.amount > 0)) return false;
    if (x.discount_type === "percent" && +x.amount > 100) return false;
    if (typeof x.date_expires !== "string" || !CPN_EXP.test(x.date_expires)) return false;
    if (x.minimum_amount !== undefined && !(typeof x.minimum_amount === "string" && /^[0-9]{1,7}(\.[0-9]{1,2})?$/.test(x.minimum_amount))) return false;
    if (x.individual_use !== undefined && x.individual_use !== true && x.individual_use !== false) return false;
    if (x.usage_limit !== undefined && !(isInt(x.usage_limit) && x.usage_limit >= 1 && x.usage_limit <= 100000)) return false;
    if (x.usage_limit_per_user !== undefined && !(isInt(x.usage_limit_per_user) && x.usage_limit_per_user >= 1 && x.usage_limit_per_user <= 100)) return false;
    if (x.email_restrictions !== undefined && !listOf(x.email_restrictions, 1, 1, okEmail)) return false;
    return x.description === undefined || (typeof x.description === "string" && x.description.length <= 200 && !/[\u0000-\u001f\u007f]/.test(x.description));
  }
  // RS-CTR: Revenue Splitter's contracts list (POST /rs/contracts)
  var RS_ID = /^[A-Za-z0-9_-]{1,64}$/, RS_DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
      RS_FMT = ["print", "ebook", ""], RS_ST = ["on", "soon", "ended", "ended_by_agreement"],
      RS_CTR_KEYS = ["id", "ben", "title", "fmt", "from", "to", "state", "renewed"],
      RS_RENEWAL = ["on", "prev_to", "to"],
      RS_RQ_Q = /^(new|oros|closed|all)$/, RS_MAX = 2000, RS_BYTES = 1000000,
      RS_RELAY_BYTES = 256 * 1024,   // = relay/ext.js: larger lists go only straight to the shop
      // RS-PROD: the production list (POST /rs/production, RS 1.18.0)
      RS_WORK_KEYS = ["id", "ben", "title", "phase", "since", "release", "note"], RS_WORKS = 500,
      // AP-FLOW (RS 1.21.0, v 2): the publisher's own steps per board
      RS_WORK2_KEYS = ["id", "ben", "title", "flow", "step", "since", "release", "note", "products"],
      RS_STEP_KEYS = ["id", "name", "name_en", "about", "about_en"], RS_FLOWS = 50, RS_STEPS = 60,
      // CD-1 (RS 1.31.0): the Author Portal's creator details fields (= crm/contactsync.js OrosCrmDetails)
      RS_DT_KEYS = ["birth_date", "first_name", "last_name", "father_name", "street", "city", "area", "postcode", "phone_land",
                    "phone_mobile", "viber", "occupation", "afm", "doy", "pay_method", "iban", "bank", "iban_holder", "iris", "pay_note",
                    "reg_nlg", "reg_biblionet", "reg_osdel", "reg_goodreads", "facebook", "instagram", "tiktok", "youtube", "spotify",
                    "other_social", "website", "newsletter"], RS_DT_MAX = 2000;
  function rsText(v, max) { return typeof v === "string" && v.length > 0 && v.length <= max && v.trim() === v && !/[\u0000-\u001f\u007f<>]/.test(v); }
  function okRsCtr(x) {
    if (!onlyKeys(x, RS_CTR_KEYS.concat("renewals"))) return false;
    for (var i = 0; i < RS_CTR_KEYS.length; i++) if (!has(x, RS_CTR_KEYS[i])) return false;
    if (typeof x.id !== "string" || !RS_ID.test(x.id) || !rsText(x.ben, 200) || !rsText(x.title, 200)) return false;
    if (RS_FMT.indexOf(x.fmt) < 0 || RS_ST.indexOf(x.state) < 0) return false;
    if (typeof x.from !== "string" || !RS_DAY.test(x.from)) return false;
    if (x.to !== "" && !(typeof x.to === "string" && RS_DAY.test(x.to))) return false;
    if (!listOf(x.renewed, 0, 50, function (d) { return typeof d === "string" && RS_DAY.test(d); })) return false;
    // 1.14.2: each renewal's day, the end before it and the new end
    return x.renewals === undefined || listOf(x.renewals, 0, 50, function (e) {
      return onlyKeys(e, RS_RENEWAL) && RS_RENEWAL.every(function (k) { return typeof e[k] === "string" && RS_DAY.test(e[k]); });
    });
  }
  // RS-PROD: the note for the creator (≤ 1000, line breaks allowed, no <>)
  function rsLong(v, max) { return typeof v === "string" && v.length <= max && !/[\u0000-\u0009\u000b-\u001f\u007f<>]/.test(v); }
  // RS-PROD: one work of the production list
  function okRsWork(x) {
    var v2 = !!x && typeof x === "object" && has(x, "flow"), keys = v2 ? RS_WORK2_KEYS : RS_WORK_KEYS;
    if (!onlyKeys(x, keys)) return false;
    for (var i = 0; i < keys.length; i++) if (!has(x, keys[i])) return false;
    if (typeof x.id !== "string" || !RS_ID.test(x.id) || !rsText(x.ben, 200) || !rsText(x.title, 200)) return false;
    if (v2) {
      if (typeof x.flow !== "string" || !RS_ID.test(x.flow) || typeof x.step !== "string" || !RS_ID.test(x.step)) return false;
      if (!listOf(x.products, 0, 5, function (p) { return isInt(p) && p > 0; })) return false;
    } else if (!isInt(x.phase) || x.phase < 1 || x.phase > 7) return false;
    if (typeof x.since !== "string" || !RS_DAY.test(x.since)) return false;
    if (x.release !== "" && !(typeof x.release === "string" && RS_DAY.test(x.release))) return false;
    return rsLong(x.note, 1000);
  }
  // CD-1: one prefill item { ben, fields: { known key: one line ≤ 500 } }
  function okRsDtItem(x) {
    if (!onlyKeys(x, ["ben", "fields"]) || !rsText(x.ben, 200)) return false;
    var f = x.fields;
    if (!f || typeof f !== "object" || Array.isArray(f)) return false;
    var ks = Object.keys(f);
    return ks.length > 0 && ks.length <= RS_DT_KEYS.length && ks.every(function (k) { return RS_DT_KEYS.indexOf(k) >= 0 && rsText(f[k], 500); });
  }
  // AP-FLOW: a flow { id, steps[1-60 { id, name ≤ 80, name_en "" | ≤ 80, about / about_en ≤ 600 }] }
  function okRsStep(x) {
    if (!onlyKeys(x, RS_STEP_KEYS) || !RS_STEP_KEYS.every(function (k) { return has(x, k); })) return false;
    return typeof x.id === "string" && RS_ID.test(x.id) && rsText(x.name, 80) && (x.name_en === "" || rsText(x.name_en, 80)) &&
           rsLong(x.about, 600) && rsLong(x.about_en, 600);
  }
  function okRsFlow(x) {
    if (!onlyKeys(x, ["id", "steps"]) || typeof x.id !== "string" || !RS_ID.test(x.id) || !listOf(x.steps, 1, RS_STEPS, okRsStep)) return false;
    var seen = {};
    return x.steps.every(function (s) { if (has(seen, s.id)) return false; seen[s.id] = 1; return true; });
  }
  // UTF-8 bytes of a text (the shop counts bytes)
  function utf8Len(t) {
    var n = 0;
    for (var i = 0; i < t.length; i++) {
      var c = t.charCodeAt(i);
      n += c < 0x80 ? 1 : c < 0x800 ? 2 : (c >= 0xd800 && c < 0xdc00 ? (i++, 4) : 3);
    }
    return n;
  }
  // Rules across a whole body (after the per-key checks).
  // AS-BF (Assistant wave 6b, AH-4b): Buffer's GraphQL API, three queries
  // only, exactly as assistant/core.js bfReq builds them: the account's
  // organizations, one organization's channels, and one post saved as a
  // DRAFT on one channel (never queued for sharing, scheduled or shared).
  // Ids are 24 hex; the text is one JSON string literal (≤ 3,000
  // characters) that must be written the way JSON.stringify writes it,
  // so it cannot end early and add anything to the query.
  var BF_ACCOUNT = "query{account{organizations{id name}}}";
  var BF_CHANNELS = /^query\{channels\(input:\{organizationId:"[a-f0-9]{24}"\}\)\{id name service\}\}$/;
  var BF_DRAFT = /^mutation\{createPost\(input:\{channelId:"[a-f0-9]{24}",text:("[\s\S]*"),schedulingType:automatic,mode:addToQueue,saveToDraft:true\}\)\{\.\.\. on PostActionSuccess\{post\{id\}\} \.\.\. on MutationError\{message\}\}\}$/;
  var BF_TEXT_MAX = 3000;
  function okBfQuery(q) {
    if (typeof q !== "string" || q.length > 20000) return false;
    if (q === BF_ACCOUNT || BF_CHANNELS.test(q)) return true;
    var m = BF_DRAFT.exec(q), t;
    if (!m) return false;
    try { t = JSON.parse(m[1]); } catch (e) { return false; }
    return typeof t === "string" && t.trim().length > 0 && t.length <= BF_TEXT_MAX && JSON.stringify(t) === m[1];
  }
  // AIQ-1: Cloudflare's neurons query, exactly (aiquota.js CF_Q), and its
  // two variables: the 32-hex account id and one day.
  var CF_Q = "query($a:String!,$d:Date!){viewer{accounts(filter:{accountTag:$a}){aiInferenceAdaptiveGroups(limit:100,filter:{date:$d}){sum{totalNeurons}}}}}";
  function okCfVars(v) {
    return !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 2 &&
      has(v, "a") && has(v, "d") && typeof v.a === "string" && /^[a-f0-9]{32}$/.test(v.a) && okCfDay(v.d);
  }
  function okCfDay(d) {
    if (typeof d !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d)) return false;
    var t = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
    return new Date(t).toISOString().slice(0, 10) === d;
  }
  var WHOLE = {
    // AIQ-1: the query and its variables, both
    cfq: function (b) { return has(b, "query") && has(b, "variables"); },
    // AS-BF: a Buffer call always carries its query
    bfq: function (b) { return has(b, "query"); },
    // AS-ML: a campaign draft names itself, its type and its one email
    mlcamp: function (b) { return has(b, "name") && has(b, "type") && has(b, "emails"); },
    // Production Ledger 1.3+: the fields each write needs
    plrate: function (b) { return has(b, "key") && has(b, "from") && has(b, "net"); },
    plpromo: function (b) { return has(b, "product_id") && has(b, "date"); },
    plsale: function (b) { return has(b, "date") && has(b, "event") && has(b, "payment") && has(b, "lines"); },
    // Revenue Splitter's contracts: all three parts, unique ids, ≤ 1 MB
    rsc: function (b) {
      if (!has(b, "v") || !has(b, "sent") || !has(b, "contracts")) return false;
      var seen = {};
      for (var i = 0; i < b.contracts.length; i++) {
        if (has(seen, b.contracts[i].id)) return false;
        seen[b.contracts[i].id] = 1;
      }
      return utf8Len(JSON.stringify(b)) <= RS_BYTES;
    },
    rsrq: function (b) { return Object.keys(b).length === 1; },
    // RS-PF: "oros" alone; done / declined may carry the creator's reply (one line, ≤ 500)
    rspf: function (b) { return has(b, "state") && (b.state !== "oros" || Object.keys(b).length === 1); },
    // CD-1: a details request: "oros" alone; applied / declined may carry the reply
    rsdt: function (b) { return has(b, "state") && (b.state !== "oros" || Object.keys(b).length === 1); },
    // CD-1: the prefill always says whether it is a dry run; one item per name, ≤ 1 MB
    rsdi: function (b) {
      if (!has(b, "items") || !has(b, "dry_run")) return false;
      var seen = {};
      for (var i = 0; i < b.items.length; i++) {
        if (has(seen, b.items[i].ben)) return false;
        seen[b.items[i].ben] = 1;
      }
      return utf8Len(JSON.stringify(b)) <= RS_BYTES;
    },
    // RS-PROD: all three parts, unique ids, ≤ 1 MB
    // AP-FLOW v 2: flows too (unique ids), each work in a flow and a step it names
    rsp: function (b) {
      if (!has(b, "v") || !has(b, "sent") || !has(b, "works")) return false;
      if ((b.v === 2) !== has(b, "flows")) return false;
      var seen = {}, steps = {};
      if (b.v === 2) {
        for (var f = 0; f < b.flows.length; f++) {
          if (has(steps, b.flows[f].id)) return false;
          steps[b.flows[f].id] = {};
          b.flows[f].steps.forEach(function (s) { steps[b.flows[f].id][s.id] = 1; });
        }
      }
      for (var i = 0; i < b.works.length; i++) {
        var w = b.works[i];
        if (has(seen, w.id)) return false;
        seen[w.id] = 1;
        if ((b.v === 2) !== has(w, "flow")) return false;
        if (b.v === 2 && !(has(steps, w.flow) && has(steps[w.flow], w.step))) return false;
      }
      return utf8Len(JSON.stringify(b)) <= RS_BYTES;
    },
    // adding someone as "subscribed" must never overwrite a person who
    // already left: only new addresses are added that way
    mcbatch: function (b) {
      return Array.isArray(b.members) && !(b.members.some(function (x) { return x.status === "subscribed"; }) && b.update_existing !== false);
    },
    // Odoo: the fixed filter and fields must be there (without them
    // search_read reads every field of every record)
    odco: function (b) { return has(b, "fields"); },
    odq: function (b) { return has(b, "domain") && has(b, "fields") && has(b, "order"); },
    // Notion: search only with the "pages" filter
    ntq: function (b) { return has(b, "filter"); },
    // WooCommerce: a new product only as a draft, always with a name
    wdraft: function (b) { return b.status === "draft" && has(b, "name"); },
    // AS-SHOP W3: a product's texts, all together under the request cap
    wtext: function (b) { return utf8Len(JSON.stringify(b)) <= PTEXT_BYTES; },
    // Enable Banking: a consent request always names all its parts
    ebauth: function (b) { return has(b, "access") && has(b, "aspsp") && has(b, "state") && has(b, "redirect_url"); },
    // Shopify: a query is always there; products with a page size,
    // nodes with ids, the shop name with nothing
    sfq: function (b) {
      var v = b.variables || {};
      if (b.query === SHOPIFY_Q.products) return has(v, "first") && !has(v, "ids");
      if (b.query === SHOPIFY_Q.nodes) return has(v, "ids") && Object.keys(v).length === 1;
      return !has(b, "variables");
    }
  };
  var LIST_Q = { page: NUM, per_page: PER, orderby: ORDERBY, order: ORD };
  function q(extra) { var o = {}; Object.keys(LIST_Q).forEach(function (k) { o[k] = LIST_Q[k]; }); Object.keys(extra || {}).forEach(function (k) { o[k] = extra[k]; }); return o; }
  // a quantity (Stock), or a price from a supplier's price list (Stock wave P10)
  var PRODUCT_PUT = { stock_quantity: "int", manage_stock: "bool", regular_price: "money",
    // AS-SHOP (Assistant shop_change): weight, dimensions, the sale price
    // ("" ends a sale) and the stock status; "" also puts back an empty
    // weight or size on Undo. regular_price never "" (the product would
    // stop being for sale).
    weight: "dec0", dimensions: "dims0", sale_price: "money0", stock_status: "stst" };
  // AS-SHOP W3 (= relay/ext.js): an existing product's name, texts,
  // status, categories and tags, on PUT /products/<id> only (never on
  // variations); the whole body stays under the 16 KB request cap.
  var PRODUCT_TEXT = {};
  Object.keys(PRODUCT_PUT).forEach(function (k) { PRODUCT_TEXT[k] = PRODUCT_PUT[k]; });
  PRODUCT_TEXT.name = "ptitle"; PRODUCT_TEXT.description = "phtml"; PRODUCT_TEXT.short_description = "phtml";
  PRODUCT_TEXT.status = "pstatus"; PRODUCT_TEXT.categories = "pterms"; PRODUCT_TEXT.tags = "pterms";
  var PTEXT_BYTES = 15000;
  var TERM_Q = /^[\p{L}\p{N}._-]{1,40}$/u;
  function okPHtml(v) {
    if (typeof v !== "string" || v.length > 8000 || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(v)) return false;
    if (/<\s*\/?\s*(script|iframe|object|embed|style)\b/i.test(v) || /[\s"'\/]on[a-z]+\s*=/i.test(v)) return false;
    var d = v.replace(/&#x0*([0-9a-f]{1,6});?/gi, function (m, h) { var c = parseInt(h, 16); return c < 0x110000 ? String.fromCodePoint(c) : ""; })
      .replace(/&#0*([0-9]{1,7});?/g, function (m, n) { var c = +n; return c < 0x110000 ? String.fromCodePoint(c) : ""; })
      .replace(/&colon;/gi, ":").replace(/&[A-Za-z][A-Za-z0-9]{1,31};?/g, "").replace(/[\s\u0000-\u001f]+/g, "");
    return !/(javascript|vbscript|data):/i.test(d);
  }
  // Publishing wave P2: a title becomes a DRAFT product (the person
  // publishes it in the shop); found again by its SKU (the ISBN).
  var SKU = /^[A-Za-z0-9_-]{1,40}$/;
  var DRAFT_BODY = {
    name: "text", type: "ptype", status: "draft", sku: "sku", regular_price: "money",
    description: "desc", short_description: "desc", weight: "dec", dimensions: "dims",
    virtual: "bool", manage_stock: "bool"
  };
  // Enable Banking (Budget BK-2): the shapes its requests may take
  var EB_UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
  var EB_SES = new RegExp("^\\/sessions\\/" + EB_UUID + "$"),
      EB_BAL = new RegExp("^\\/accounts\\/" + EB_UUID + "\\/balances$"),
      EB_TX = new RegExp("^\\/accounts\\/" + EB_UUID + "\\/transactions$");
  var EB_CTY = /^[A-Z]{2}$/, EB_PSU = /^(personal|business)$/, EB_SVC = /^AIS$/, EB_TST = /^(BOOK|PDNG)$/,
      EB_DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, EB_CK = /^([A-Za-z0-9._~-]|%2B|%2F|%3D){1,1000}$/;
  // The only addresses a bank may send the person back to.
  var EB_REDIRECTS = ["https://useoros.online/budget/bankback.html"];
  // PayPal (Budget BK-3): Transaction Search, ≤ 31 days per request
  var PP_DT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}-0000$/,
      PP_FIELDS = /^(all|transaction_info,payer_info,cart_info)$/, PP_SIZE = /^([1-9]|[1-9][0-9]|[1-4][0-9][0-9]|500)$/,
      PP_YN = /^(Y|N)$/, PP_PG = /^([1-9][0-9]{0,2}|1000)$/;
  // start_date ≤ end_date, at most 31 days apart (PayPal refuses more)
  function ppRange(q) {
    var s = Date.parse(String(q.start_date || "").replace(/-0000$/, "Z")), e = Date.parse(String(q.end_date || "").replace(/-0000$/, "Z"));
    return isFinite(s) && isFinite(e) && s <= e && e - s <= 31 * 86400000;
  }
  function ppStamp(ms) { return new Date(ms).toISOString().slice(0, 19) + "-0000"; }
  function okEbVal(kind, v) {
    if (kind === "ebacc") return !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 1 &&
      typeof v.valid_until === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$/.test(v.valid_until);
    if (kind === "ebasp") return !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 2 &&
      typeof v.name === "string" && v.name.length > 0 && v.name.length <= 120 && !/[\u0000-\u001f\u007f]/.test(v.name) &&
      typeof v.country === "string" && EB_CTY.test(v.country);
    if (kind === "ebstate") return typeof v === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(v);
    if (kind === "ebredir") return EB_REDIRECTS.indexOf(v) >= 0;
    if (kind === "ebpsu") return typeof v === "string" && EB_PSU.test(v);
    if (kind === "ebcode") return typeof v === "string" && /^[A-Za-z0-9._~-]{1,512}$/.test(v);
    return false;
  }
  var ALLOW = {
    woo: [
      ["GET", /^\/system_status$/, null, null],
      ["GET", /^\/products$/, q({ status: WORDS, type: WORDS, modified_after: DT, sku: SKU }), null],
      ["GET", /^\/products\/[0-9]{1,12}$/, null, null],
      ["GET", /^\/products\/[0-9]{1,12}\/variations$/, q(null), null],
      ["POST", /^\/products$/, null, DRAFT_BODY, "wdraft"],
      ["GET", /^\/settings\/products\/woocommerce_(weight|dimension)_unit$/, null, null],
      ["PUT", /^\/products\/[0-9]{1,12}$/, null, PRODUCT_TEXT, "wtext"],
      // AS-SHOP W3: the shop's categories and tags, to name them by id
      ["GET", /^\/products\/(categories|tags)$/, { page: NUM, per_page: PER, search: TERM_Q }, null],
      ["PUT", /^\/products\/[0-9]{1,12}\/variations\/[0-9]{1,12}$/, null, PRODUCT_PUT],
      ["GET", /^\/orders$/, q({ status: WORDS, after: DT, modified_after: DT }), null],
      ["GET", /^\/orders\/[0-9]{1,12}$/, null, null],
      ["PUT", /^\/orders\/[0-9]{1,12}$/, null, { status: "status" }],
      ["POST", /^\/orders\/[0-9]{1,12}\/notes$/, null, { note: "text", customer_note: "bool" }],
      // Newsletter wave E4: the shop's customers become subscribers
      ["GET", /^\/customers$/, q({ role: /^(all|customer)$/ }), null],
      ["GET", /^\/data\/currencies\/current$/, null, null],
      // Shop (SHOP-1): WooCommerce's own reports (every shop) and orOS
      // Connect 1.4+'s read-only digest of the shop's figures, read only
      ["GET", /^\/reports\/(sales|top_sellers)$/, { date_min: DAY, date_max: DAY }, null],
      ["GET", /^\/oros\/status$/, null, null],
      ["GET", /^\/oros\/digest$/, { areas: OC_AREAS, fresh: /^1$/ }, null],
      // partner card W6: Revenue Splitter 1.11+ (noxpress), read only
      ["GET", /^\/rs\/balances$/, null, null],
      ["GET", /^\/rs\/report$/, { date_start: DAY, date_end: DAY }, null],
      // GL-SYNC2: Revenue Splitter 1.25's copies register (no name in the
      // URL: the card picks its own) and Trade Accounts 1.13's consignments
      ["GET", /^\/rs\/copies$/, { date_start: DAY, date_end: DAY }, null],
      ["GET", /^\/tra\/consignments$/, { state: /^(all|open|overdue|closed)$/ }, null],
      // RS-CTR: Revenue Splitter 1.14+ contracts (the whole list, sent
      // again on every change) and the Author Portal's renewal requests
      // (read, then marked "oros" / "closed"). Names never go into a URL.
      ["GET", /^\/rs\/contracts$/, null, null],
      ["POST", /^\/rs\/contracts$/, null, { v: "rsv", sent: "rsday", contracts: "rsctrs" }, "rsc"],
      ["GET", /^\/rs\/contract-requests$/, { state: RS_RQ_Q }, null],
      ["POST", /^\/rs\/contract-requests\/[A-Za-z0-9_-]{1,64}$/, null, { state: "rsrqst" }, "rsrq"],
      // RS-PF (1.18.0): page and author-copy requests, read, then marked
      // "oros", closed "done" / "declined" with a reply for the creator
      ["GET", /^\/rs\/profile-requests$/, { state: RS_RQ_Q }, null],
      ["POST", /^\/rs\/profile-requests\/[A-Za-z0-9_-]{1,64}$/, null, { state: "rspfst", reply: "rsreply" }, "rspf"],
      // CD-1 (1.31.0): the creators' details requests, read, then marked
      // "oros", closed "applied" / "declined" with a reply; and the
      // prefill (only on the person's yes; dry_run always said)
      ["GET", /^\/rs\/details-requests$/, { state: RS_RQ_Q }, null],
      // keys=1 is required: only which keys are filled, never the values
      ["GET", /^\/rs\/details$/, { keys: /^1$/ }, null, null, function (q) { return q.keys === "1"; }],
      ["POST", /^\/rs\/details-requests\/[A-Za-z0-9_-]{1,64}$/, null, { state: "rsdtst", reply: "rsreply" }, "rsdt"],
      ["POST", /^\/rs\/details$/, null, { items: "rsdtitems", overwrite: "bool", dry_run: "bool" }, "rsdi"],
      // RS-PF W2: the creator's new photo (binary, alone in its call)
      ["GET", RS_PHOTO, null, null],
      // RS-PROD (1.18.0): the production stage of the works (the whole
      // list each time, Kanban board → seven public phases)
      ["GET", /^\/rs\/production$/, null, null],
      ["POST", /^\/rs\/production$/, null, { v: "rspv", sent: "rsday", works: "rsworks", flows: "rsflows" }, "rsp"],
      // Budget «Εκδόσεις»: Production Ledger 1.0+ (noxpress), read only
      ["GET", /^\/pl\/records$/, { from: DAY, to: DAY, page: NUM, per_page: /^([1-9][0-9]?|[1-4][0-9]{2}|500)$/ }, null],
      // Publishing «Cost & result» (P15): Production Ledger 1.1+'s report per product, read only
      ["GET", /^\/pl\/report$/, { from: DAY, to: DAY }, null],
      // Publishing «Title analysis» (P16): Production Ledger 1.3+'s channels,
      // delivery, free copies and promotion per material, read; and its
      // three typed writes: a dated material price, the promotion package
      // on a title (idempotent on the site), a sale at an event
      ["GET", /^\/pl\/analysis$/, { from: DAY, to: DAY }, null],
      ["GET", /^\/pl\/rates$/, null, null],
      ["POST", /^\/pl\/rates$/, null, { key: "plkey", from: "plday", net: "plnet", vat_rate: "plvat", label: "pl80", supplier: "pl120", invoice: "pl60", note: "pl200" }, "plrate"],
      ["POST", /^\/pl\/promo-apply$/, null, { product_id: "plpid", date: "plday", dry_run: "bool" }, "plpromo"],
      ["POST", /^\/pl\/event-sale$/, null, { date: "plday", event: "pl120", payment: "plpay", lines: "pllines", note: "pl300", dry_run: "bool" }, "plsale"],
      // Newsletter N1: coupons, looked up by code and created (never changed or deleted)
      ["GET", /^\/coupons$/, { code: CPN_CODE }, null],
      ["POST", /^\/coupons\/batch$/, null, { create: "cpns" }]
    ],
    tol: [
      ["GET", /^\/GetCreditsBalance$/, null, null],
      ["GET", /^\/RequestTransmittedDocs$/, {
        issuerVatNumber: VAT_RE, issuedFrom: DAY, issuedTo: DAY, uid: UID, invoiceMark: MARK,
        series: SERIES, aa: AA, invoiceType: ITYPE, branch: NUM
      }, null],
      ["POST", /^\/SendInvoices$/, null, { invoice: "tolinv" }]
    ],
    mlite: [
      ["GET", /^\/groups$/, { limit: LIM1000, page: NUM }, null],
      ["GET", /^\/groups\/[0-9]{1,20}\/subscribers$/, { "filter[status]": ML_ST, limit: LIM1000, cursor: CURSOR }, null],
      ["POST", /^\/batch$/, null, { requests: "mlbatch" }],
      // AS-ML (Assistant wave 6b): a campaign DRAFT, never scheduled or sent
      // (no /schedule, /cancel or /actions path is allowed)
      ["POST", /^\/campaigns$/, null, { name: "mlcname", type: "mlctype", emails: "mlcemails", groups: "mlcgroups" }, "mlcamp"]
    ],
    mchimp: [
      ["GET", /^\/ping$/, null, null],
      ["GET", /^\/lists$/, { count: LIM1000, offset: NUM, fields: MC_LISTS_F }, null],
      ["GET", /^\/lists\/[a-z0-9]{1,20}\/members$/, { count: LIM1000, offset: NUM, status: MC_ST, since_last_changed: DTZ, fields: MC_MEMBERS_F }, null],
      ["POST", /^\/lists\/[a-z0-9]{1,20}$/, null, { members: "mcmembers", update_existing: "bool" }, "mcbatch"]
    ],
    brevo: [
      ["GET", /^\/account$/, null, null],
      ["GET", /^\/contacts\/lists$/, { limit: LIM50, offset: NUM }, null],
      ["GET", /^\/contacts\/lists\/[0-9]{1,12}\/contacts$/, { limit: LIM500, offset: NUM, modifiedSince: DTZ }, null],
      ["POST", /^\/contacts\/import$/, null, { jsonBody: "bvrows", listIds: "bvlist", updateExistingContacts: "bool", emptyContactsAttributes: "bool" }],
      ["POST", /^\/contacts\/lists\/[0-9]{1,12}\/contacts\/remove$/, null, { emails: "emails" }]
    ],
    hubspot: [
      ["GET", /^\/crm\/v3\/pipelines\/deals$/, null, null],
      ["GET", /^\/crm\/v3\/objects\/companies$/, { limit: LIM100, after: AFTER, properties: HS_CO_F }, null],
      ["GET", /^\/crm\/v3\/objects\/contacts$/, { limit: LIM100, after: AFTER, properties: HS_CT_F, associations: /^companies$/ }, null],
      ["GET", /^\/crm\/v3\/objects\/deals$/, { limit: LIM100, after: AFTER, properties: HS_DL_F, associations: /^companies,contacts$/ }, null]
    ],
    pdrive: [
      ["GET", /^\/stages$/, { limit: LIM500, cursor: PD_CURSOR }, null],
      ["GET", /^\/organizations$/, { limit: LIM500, cursor: PD_CURSOR }, null],
      ["GET", /^\/persons$/, { limit: LIM500, cursor: PD_CURSOR }, null],
      ["GET", /^\/deals$/, { limit: LIM500, cursor: PD_CURSOR, status: PD_DST }, null],
      ["GET", /^\/activities$/, { limit: LIM500, cursor: PD_CURSOR, done: BOOL }, null]
    ],
    stripe: [
      ["GET", /^\/balance$/, null, null],
      ["GET", /^\/balance_transactions$/, { limit: LIM100, starting_after: TXN, "created[gte]": UNIX, "created[lt]": UNIX }, null]
    ],
    // PayPal (Budget BK-3): read-only transaction search
    paypal: [
      ["GET", /^\/v1\/reporting\/transactions$/, { start_date: PP_DT, end_date: PP_DT, fields: PP_FIELDS, page_size: PP_SIZE, page: PP_PG, balance_affecting_records_only: PP_YN }, null, null, ppRange]
    ],
    // Enable Banking (Budget BK-2): read-only account information
    ebank: [
      ["GET", /^\/application$/, null, null],
      ["GET", /^\/aspsps$/, { country: EB_CTY, psu_type: EB_PSU, service: EB_SVC }, null],
      ["POST", /^\/auth$/, null, { access: "ebacc", aspsp: "ebasp", state: "ebstate", redirect_url: "ebredir", psu_type: "ebpsu" }, "ebauth"],
      ["POST", /^\/sessions$/, null, { code: "ebcode" }, null],
      ["GET", EB_SES, null, null],
      ["GET", EB_BAL, null, null],
      ["GET", EB_TX, { date_from: EB_DAY, date_to: EB_DAY, continuation_key: EB_CK, transaction_status: EB_TST }, null]
    ],
    ininja: [
      ["GET", /^\/statics$/, null, null],
      ["GET", /^\/clients$/, { per_page: PER, page: NUM, status: IN_ACTIVE }, null],
      ["GET", /^\/payments$/, { per_page: PER, page: NUM }, null]
    ],
    odoo: [
      ["POST", /^\/res\.company\/search_read$/, null, { fields: "=co_f", limit: "olim" }, "odco"],
      ["POST", /^\/res\.partner\/search_read$/, null, { domain: "=pt_dom", fields: "=pt_f", limit: "olim", offset: "ooff", order: "=ord" }, "odq"],
      ["POST", /^\/crm\.lead\/search_read$/, null, { domain: "=ld_dom", fields: "=ld_f", limit: "olim", offset: "ooff", order: "=ord" }, "odq"]
    ],
    todoist: [
      ["GET", /^\/projects$/, { limit: LIM200, cursor: PD_CURSOR }, null],
      ["GET", /^\/tasks$/, { limit: LIM200, cursor: PD_CURSOR }, null]
    ],
    trello: [
      ["GET", /^\/members\/me\/boards$/, { filter: /^open$/, fields: /^name$/ }, null],
      ["GET", /^\/boards\/[0-9a-f]{24}$/, { fields: /^name$/, lists: /^open$/, cards: /^open$/, labels: /^all$/, checklists: /^all$/,
        card_fields: TR_CARD_F, list_fields: TR_LIST_F }, null]
    ],
    github: [
      ["GET", /^\/user\/repos$/, { per_page: PER, page: NUM, sort: /^updated$/ }, null],
      ["GET", /^\/repos\/[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}\/issues$/, { state: /^(open|all)$/, per_page: PER, page: NUM }, null],
      // the open issues assigned to the token's owner, across repositories (wave 6G, To-Do)
      ["GET", /^\/issues$/, { filter: /^assigned$/, state: /^open$/, per_page: PER, page: NUM }, null],
      // AS-GH (Assistant wave 6, AH-5 / AH-PNoxpress-1 / AH-PWaymark-3):
      // the Assistant reads releases, files on a branch, Actions runs,
      // pull requests and commits. GET only; nothing here writes.
      ["GET", GH_REPO("releases"), { per_page: PER, page: NUM }, null],
      ["GET", GH_REPO("releases\\/latest"), null, null],
      ["GET", GH_CONTENTS, { ref: GH_REF }, null],
      ["GET", GH_REPO("actions\\/runs"), { per_page: PER, page: NUM, branch: GH_REF, status: /^(completed|in_progress|queued|success|failure)$/ }, null],
      ["GET", GH_REPO("pulls"), { state: /^(open|closed|all)$/, per_page: PER, page: NUM }, null],
      ["GET", GH_REPO("commits"), { per_page: PER, sha: GH_REF }, null]
    ],
    raindrop: [
      ["GET", /^\/collections$/, {}, null],
      ["GET", /^\/collections\/childrens$/, {}, null],
      ["GET", /^\/raindrops\/0$/, { perpage: PER50, page: NUM }, null]
    ],
    toggl: [
      ["GET", /^\/me$/, null, null],
      ["GET", /^\/me\/(projects|clients)$/, null, null],
      ["GET", /^\/me\/time_entries$/, { start_date: DAY, end_date: DAY }, null]
    ],
    clockify: [
      ["GET", /^\/user$/, null, null],
      ["GET", new RegExp("^\\/workspaces\\/" + TT_HEX24 + "\\/user\\/" + TT_HEX24 + "\\/time-entries$"),
        { start: TT_ISOZ, end: TT_ISOZ, page: NUM, "page-size": LIM1000, hydrated: TT_TRUE }, null]
    ],
    harvest: [
      ["GET", /^\/users\/me$/, null, null],
      ["GET", /^\/time_entries$/, { from: DAY, to: DAY, page: NUM, per_page: TT_PER2000 }, null]
    ],
    kimai: [
      ["GET", /^\/version$/, null, null],
      ["GET", /^\/timesheets$/, { begin: TT_LDT, end: TT_LDT, size: LIM500, page: NUM, full: TT_TRUE }, null]
    ],
    // AIQ-1: the token check, and the one neurons query (okCfVars)
    cfai: [
      ["GET", /^\/user\/tokens\/verify$/, null, null],
      ["POST", /^\/graphql$/, null, { query: "cfq", variables: "cfvars" }, "cfq"]
    ],
    // AIQ-1: the organisation (key check) and this month's cost, GET only
    antadm: [
      ["GET", /^\/me$/, null, null],
      ["GET", /^\/analytics\/cost$/, { starting_at: TT_ISOZ, ending_at: TT_ISOZ }, null],
      ["GET", /^\/cost_report$/, { starting_at: TT_ISOZ, ending_at: TT_ISOZ, bucket_width: /^1d$/, limit: /^([1-9]|[12][0-9]|3[01])$/ }, null]
    ],
    // AS-BF: one POST to the GraphQL endpoint, the three queries of okBfQuery
    buffer: [
      ["POST", /^\/$/, null, { query: "bfquery" }, "bfq"]
    ],
    // AS-PF: GET only; numeric ids only (no @external_id: "@" is never in a path)
    printful: [
      ["GET", /^\/stores$/, null, null],
      ["GET", /^\/sync\/products$/, { offset: NUM, limit: PER, status: PF_SYNC, search: PF_SEARCH }, null],
      ["GET", /^\/sync\/products\/[0-9]{1,12}$/, null, null],
      ["GET", /^\/orders$/, { offset: NUM, limit: PER, status: PF_ORDER }, null],
      ["GET", /^\/orders\/[0-9]{1,12}$/, null, null],
      ["GET", /^\/products$/, { category_id: NUM }, null],
      ["GET", /^\/products\/[0-9]{1,9}$/, null, null]
    ],
    shopify: [
      ["POST", /^\/graphql\.json$/, null, { query: "=sf_shop|sf_products|sf_nodes", variables: "sfvars" }, "sfq"]
    ],
    notion: [
      ["POST", /^\/search$/, null, { filter: "=nt_flt|nt_dbf", page_size: "nlim", start_cursor: "ncur" }, "ntq"],
      ["GET", /^\/blocks\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/children$/, { page_size: PER, start_cursor: NT_ID }, null],
      // a database's rows (wave 6E): a POST that reads, no filter or sort
      ["POST", /^\/databases\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/query$/, null, { page_size: "nlim", start_cursor: "ncur" }, null]
    ]
  };
  var ORDER_ST = ["pending", "processing", "on-hold", "completed", "cancelled", "refunded", "failed"];
  // Production Ledger 1.3+ write values (wave P16)
  var PL_KEY = /^[a-z0-9_]{1,40}$/, PL_NET = /^[0-9]{1,6}(\.[0-9]{1,4})?$/, PL_VAT = /^([0-9]{1,2}(\.[0-9]{1,2})?|100(\.00?)?)$/,
      PL_PRICE = /^[0-9]{1,7}(\.[0-9]{1,2})?$/;
  function plText(v, max) { return typeof v === "string" && v.length > 0 && v.length <= max && v.trim() === v && !/[\u0000-\u001f\u007f]/.test(v); }
  function plPid(v) { return isInt(v) && v > 0 && v < 1e12; }
  function okPlLine(l) {
    if (!l || typeof l !== "object" || Array.isArray(l)) return false;
    var ks = Object.keys(l);
    if (!has(l, "product_id") || !has(l, "qty")) return false;
    return ks.every(function (k) {
      if (k === "product_id") return plPid(l[k]);
      if (k === "qty") return isInt(l[k]) && l[k] >= 1 && l[k] <= 999;
      if (k === "price") return typeof l[k] === "string" && PL_PRICE.test(l[k]);
      return false;
    });
  }
  function okPlVal(kind, v) {
    if (kind === "plkey") return typeof v === "string" && PL_KEY.test(v);
    if (kind === "plday") return typeof v === "string" && DAY.test(v);
    if (kind === "plnet") return typeof v === "string" && PL_NET.test(v);
    if (kind === "plvat") return typeof v === "string" && PL_VAT.test(v);
    if (kind === "plpid") return plPid(v);
    if (kind === "plpay") return v === "cash" || v === "card";
    if (kind === "pllines") return listOf(v, 1, 50, okPlLine);
    var m = /^pl([0-9]{2,3})$/.exec(kind);
    return !!m && plText(v, +m[1]);
  }
  function okVal(kind, v) {
    if (kind === "int") return isInt(v) && v >= -1000000000 && v <= 1000000000;
    if (kind === "bool") return v === true || v === false;
    if (kind === "status") return ORDER_ST.indexOf(v) >= 0;
    if (kind === "text") return typeof v === "string" && v.length > 0 && v.length <= 1000;
    if (kind === "draft") return v === "draft";
    if (kind === "ptype") return v === "simple";
    if (kind === "sku") return typeof v === "string" && SKU.test(v);
    if (kind === "money") return typeof v === "string" && /^[0-9]{1,7}(\.[0-9]{1,2})?$/.test(v);
    if (kind === "dec") return typeof v === "string" && /^[0-9]{1,6}(\.[0-9]{1,3})?$/.test(v);
    if (kind === "dec0" || kind === "money0") return v === "" || okVal(kind.slice(0, -1), v);
    if (kind === "stst") return v === "instock" || v === "outofstock" || v === "onbackorder";
    if (kind === "desc") return typeof v === "string" && v.length <= 8000;
    if (kind === "ptitle") return typeof v === "string" && v.trim().length > 0 && v.length <= 200 && !/[\u0000-\u001f\u007f<>]/.test(v);
    if (kind === "phtml") return okPHtml(v);
    if (kind === "pstatus") return v === "draft" || v === "pending" || v === "private" || v === "publish";
    if (kind === "pterms") return Array.isArray(v) && v.length >= 1 && v.length <= 10 && v.every(function (t) { return !!t && typeof t === "object" && !Array.isArray(t) &&
      Object.keys(t).length === 1 && isInt(t.id) && t.id >= 1 && t.id <= 1e12; });
    if (kind === "dims") return !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length > 0 &&
      Object.keys(v).every(function (k) { return (k === "length" || k === "width" || k === "height") && okVal("dec", v[k]); });
    if (kind === "dims0") return !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length > 0 &&
      Object.keys(v).every(function (k) { return (k === "length" || k === "width" || k === "height") && okVal("dec0", v[k]); });
    if (kind === "tolinv") return okInvoice(v);
    if (kind === "cpns") return listOf(v, 1, 100, okCoupon);
    if (kind === "rsv") return v === 1;
    if (kind === "rsday") return typeof v === "string" && RS_DAY.test(v);
    if (kind === "rsctrs") return listOf(v, 0, RS_MAX, okRsCtr);
    if (kind === "rsrqst") return v === "oros" || v === "closed";
    if (kind === "rspfst") return v === "oros" || v === "done" || v === "declined";
    if (kind === "rsreply") return rsText(v, 500);
    if (kind === "rsdtst") return v === "oros" || v === "applied" || v === "declined";
    if (kind === "rsdtitems") return listOf(v, 1, RS_DT_MAX, okRsDtItem);
    if (kind === "rsworks") return listOf(v, 0, RS_WORKS, okRsWork);
    if (kind === "rspv") return v === 1 || v === 2;
    if (kind === "rsflows") return listOf(v, 0, RS_FLOWS, okRsFlow);
    if (kind === "mlbatch") return listOf(v, 1, 50, okMlItem);
    if (kind === "mlcname") return mlText(v, 255);
    if (kind === "bfquery") return okBfQuery(v);   // AS-BF
    if (kind === "cfq") return v === CF_Q;           // AIQ-1
    if (kind === "cfvars") return okCfVars(v);
    if (kind === "mlctype") return v === "regular";
    if (kind === "mlcemails") return listOf(v, 1, 1, okMlEmail);
    if (kind === "mlcgroups") return listOf(v, 1, 20, function (g) { return typeof g === "string" && /^[0-9]{1,20}$/.test(g); });
    if (kind === "mcmembers") return listOf(v, 1, 250, okMcMember);
    if (kind === "bvrows") return listOf(v, 1, 250, okBvRow);
    if (kind === "bvlist") return listOf(v, 1, 1, function (n) { return isInt(n) && n > 0 && n < 1e12; });
    if (kind === "emails") return listOf(v, 1, 150, okEmail);
    if (kind === "olim") return isInt(v) && v >= 1 && v <= 200;
    if (kind === "ooff") return isInt(v) && v >= 0 && v <= 10000000;
    if (kind === "nlim") return isInt(v) && v >= 1 && v <= 100;
    if (kind === "ncur") return typeof v === "string" && NT_ID.test(v);
    if (kind === "sfvars") return okSfVars(v);
    if (kind.slice(0, 2) === "pl") return okPlVal(kind, v);
    if (kind.slice(0, 2) === "eb") return okEbVal(kind, v);
    // "=a" or "=a|b": exactly one of the fixed values
    if (kind[0] === "=") return kind.slice(1).split("|").some(function (k) { return has(ODOO_J, k) && JSON.stringify(v) === ODOO_J[k]; });
    return false;
  }
  // A product picture of a WooCommerce shop (Newsletter wave E4):
  // { m: "GET", path: "/wp-content/uploads/…/x.jpg", img: 1 }, the path
  // from the site's address (not the API root), no query, no body, no
  // keys sent with it. Used only through the relay, when the shop
  // doesn't let a browser read its pictures.
  var IMG_PATH = /^\/wp-content\/uploads(\/([A-Za-z0-9_~-]|%[89A-Fa-f][0-9A-Fa-f])([A-Za-z0-9._~-]|%[89A-Fa-f][0-9A-Fa-f]){0,150}){1,6}\.(jpe?g|png|gif|webp)$/i;
  function checkImg(p, r) {
    if (p !== "woo" || r.img !== 1 || r.m !== "GET" || r.body !== undefined) return "path";
    if (typeof r.path !== "string" || r.path.length > 400 || !IMG_PATH.test(r.path) || /\.\./.test(r.path)) return "path";
    return "";
  }
  // "" when the request may go, else the reason.
  function checkReq(p, r) {
    var rules = ALLOW[p];
    if (!rules) return "p";
    if (!r || typeof r !== "object") return "req";
    if (r.img !== undefined) return checkImg(p, r);
    if (r.m !== "GET" && r.m !== "PUT" && r.m !== "POST") return "method";
    if (typeof r.path !== "string" || r.path.length > 400 || r.path[0] !== "/") return "path";
    if (/[#\\\s@]|%(?!2B|2F|3D)/.test(r.path) || r.path.indexOf("//") >= 0 || /(^|\/)\.\.?(\/|$|\?)/.test(r.path)) return "path";
    var qi = r.path.indexOf("?");
    var path = qi < 0 ? r.path : r.path.slice(0, qi), query = qi < 0 ? "" : r.path.slice(qi + 1);
    var rule = null;
    for (var i = 0; i < rules.length; i++) if (rules[i][0] === r.m && rules[i][1].test(path)) { rule = rules[i]; break; }
    if (!rule) return "path";
    if (query) {
      if (!rule[2]) return "query";
      var seen = {}, parts = query.split("&");
      for (var j = 0; j < parts.length; j++) {
        var kv = parts[j], e = kv.indexOf("=");
        var k = e < 0 ? kv : kv.slice(0, e), v = e < 0 ? "" : kv.slice(e + 1);
        if (!has(rule[2], k) || has(seen, k) || !rule[2][k].test(v)) return "query";
        seen[k] = v;
      }
    }
    // a check across the query's values (PayPal: a date range ≤ 31 days)
    if (rule[5] && !rule[5](seen || {})) return "query";
    if (r.m === "GET") return r.body === undefined ? "" : "body";
    var b = r.body;
    if (!b || typeof b !== "object" || Array.isArray(b)) return "body";
    var keys = Object.keys(b);
    if (!keys.length) return "body";
    for (var n = 0; n < keys.length; n++) {
      if (!has(rule[3], keys[n]) || !okVal(rule[3][keys[n]], b[keys[n]])) return "body";
    }
    if (rule[4] && !WHOLE[rule[4]](b)) return "body";
    return "";
  }
  // Query string from an object, in key order. Values are plain words,
  // numbers and dates (checkReq refuses anything that needs escaping).
  function query(o) {
    var out = [];
    Object.keys(o || {}).forEach(function (k) {
      if (o[k] === undefined || o[k] === null || o[k] === "") return;
      out.push(k + "=" + String(o[k]));
    });
    return out.length ? "?" + out.join("&") : "";
  }
  // The full URL of a request for direct calls from the browser.
  // acct = the account row (or, for WooCommerce, its site string).
  // keys: needed only where the host comes from the key (Mailchimp).
  function apiUrl(p, acct, path, keys) {
    if (p === "woo") return (typeof acct === "string" ? acct : acct.site) + (rsRoute(p, path) ? "/wp-json/rs/v1" + path.slice(3) : "/wp-json/wc/v3" + path);
    var pl = PLATFORMS[p];
    if (!pl) return null;
    if (pl.site) { var s = typeof acct === "string" ? acct : acct && acct.site; return s ? s + pl.root + path : null; }
    if (pl.env && acct && has(pl.env, acct.env)) return "https://" + pl.env[acct.env] + pl.root + path;
    if (pl.host) return "https://" + pl.host + pl.root + path;
    if (pl.hostOf) { var h = pl.hostOf(keys); return h ? "https://" + h + pl.root + path : null; }
    return null;
  }
  // The auth header of a direct call → [name, value].
  function authHeader(p, keys) {
    if (p === "woo") return keys.rsk ? ["X-RS-Key", keys.rsk] : ["Authorization", "Basic " + btoa(keys.ck + ":" + keys.cs)];
    if (p === "tol") return ["API-KEY", keys.key];
    if (p === "mlite") return ["Authorization", "Bearer " + keys.key];
    if (p === "mchimp") return ["Authorization", "Basic " + btoa("oros:" + keys.key)];
    if (p === "brevo") return ["api-key", keys.key];
    if (p === "hubspot") return ["Authorization", "Bearer " + keys.key];
    if (p === "pdrive") return ["x-api-token", keys.key];
    if (p === "stripe") return ["Authorization", "Bearer " + keys.key];
    if (p === "ininja") return ["X-API-TOKEN", keys.key];
    if (p === "odoo") return ["Authorization", "Bearer " + keys.key];
    if (p === "todoist") return ["Authorization", "Bearer " + keys.key];
    if (p === "trello") return ["Authorization", 'OAuth oauth_consumer_key="' + keys.key + '", oauth_token="' + keys.token + '"'];
    if (p === "github") return ["Authorization", "Bearer " + keys.key];
    if (p === "printful") return ["Authorization", "Bearer " + keys.key];
    if (p === "buffer") return ["Authorization", "Bearer " + keys.key];
    if (p === "cfai") return ["Authorization", "Bearer " + keys.key];
    if (p === "antadm") return ["x-api-key", keys.key];
    if (p === "raindrop") return ["Authorization", "Bearer " + keys.key];
    if (p === "notion") return ["Authorization", "Bearer " + keys.key];
    if (p === "shopify") return ["X-Shopify-Storefront-Access-Token", keys.key];
    if (p === "toggl") return ["Authorization", "Basic " + btoa(keys.key + ":api_token")];
    if (p === "clockify") return ["X-Api-Key", keys.key];
    if (p === "harvest") return ["Authorization", "Bearer " + keys.key];
    if (p === "kimai") return ["Authorization", "Bearer " + keys.key];
    if (p === "ebank") return ["Authorization", "Bearer " + keys.jwt];   // signed on the device (links/host.js)
    return null;
  }
  // Headers a platform needs besides the key (no secrets here).
  function extraHeaders(p, acct, keys) {
    if (p === "ininja") return { "X-Requested-With": "XMLHttpRequest" };
    if (p === "harvest" && keys && keys.token) return { "Harvest-Account-Id": keys.token };
    if (p === "odoo" && acct && acct.db) return { "X-Odoo-Database": acct.db };
    if (p === "antadm") return { "anthropic-version": "2023-06-01", "anthropic-beta": "analytics-usage-cost-2026-08-24" };
    return {};
  }
  // The connection check's request (a GET path, or a whole request).
  function probeReq(p) {
    var pr = PLATFORMS[p] && PLATFORMS[p].probe;
    if (typeof pr === "string") return { m: "GET", path: pr };
    if (typeof pr === "function") return pr(Date.now());
    return pr ? JSON.parse(JSON.stringify(pr)) : null;
  }

  // ---------- Own keys (OWNKEY-1) ----------
  // The person's own API keys that apps keep on the device (Music's
  // YouTube, Europeana and DPLA keys, shared with Television; Shelf's
  // TMDB key) travel to the person's other devices in the synced slice
  // "ownkeys" (oros-ownkeys-data), sealed with the sync passphrase
  // (orosSync.vaultCrypto), so the sync blob carries each key encrypted
  // twice and no storage or log ever holds it in clear.
  //   { ver: 1, keys: { <name>: { m, d, s } } }
  //   s  the sealed { n: name, k: key }; d = 1: removed everywhere
  // Last writer wins per name by m (tie: the removal, then the larger
  // canonical JSON), so merge is symmetric, idempotent and associative.
  var OK_NAME_RE = /^[a-z]{2,20}$/, OK_MAX = 40, OK_SEAL_LEN = 16384, OK_KEY_LEN = 4096;
  function okEntry(x) {
    if (!x || typeof x !== "object" || !isInt(x.m) || x.m < 0) return null;
    if (x.d === 1) return { m: x.m, d: 1, s: "" };
    if (typeof x.s !== "string" || !x.s || x.s.length > OK_SEAL_LEN || !/^[\x20-\x7e]+$/.test(x.s)) return null;
    return { m: x.m, d: 0, s: x.s };
  }
  function okMerge(A, B) {
    var best = Object.create(null);
    [A, B].forEach(function (d) {
      var keys = d && typeof d === "object" && d.keys && typeof d.keys === "object" && !Array.isArray(d.keys) ? d.keys : null;
      if (!keys) return;
      Object.keys(keys).forEach(function (n) {
        if (!OK_NAME_RE.test(n)) return;
        var x = okEntry(keys[n]);
        if (x && wins(x, best[n])) best[n] = x;
      });
    });
    var out = {}, alive = 0;
    Object.keys(best).sort(cmpStr).forEach(function (n) {
      if (best[n].d === 1 || ++alive <= OK_MAX) out[n] = best[n];
    });
    return { ver: 1, keys: out };
  }
  // A key as this device's app holds it: { v, m } (m = 0 for a key saved
  // before OWNKEY-1) or null. → what to do with the synced entry e:
  //   "keep"  nothing (also: no sealer, nothing to say)
  //   "open"  unseal e and take it (the synced copy is newer)
  //   "put"   seal the local key into the slice (it is newer, or new)
  //   "drop"  the key was removed on another device after this one set it
  function okDecide(local, e, canSeal) {
    var lm = local ? (isInt(local.m) && local.m > 0 ? local.m : 0) : -1;
    if (!e) return local && canSeal ? "put" : "keep";
    if (e.d === 1) {
      if (local && lm > e.m) return canSeal ? "put" : "keep";
      return local ? "drop" : "keep";
    }
    if (!local || e.m > lm) return canSeal ? "open" : "keep";
    if (lm > e.m) return canSeal ? "put" : "keep";
    return "keep";
  }
  function okKeyOk(v) { return typeof v === "string" && v.length > 0 && v.length <= OK_KEY_LEN; }

  var api = {
    EB_REDIRECTS: EB_REDIRECTS,
    ppStamp: ppStamp,
    VER: VER, ID_RE: ID_RE, PLATFORMS: PLATFORMS, PLATFORM_IDS: PLATFORM_IDS, MAX_ACCTS: MAX_ACCTS,
    ORDER_ST: ORDER_ST, NAME_LEN: NAME_LEN, VAT_RE: VAT_RE, DB_RE: DB_RE, TOL_TYPES: TOL_TYPES, ODOO: ODOO,
    validHost: validHost, normSite: normSite, siteParts: siteParts,
    normAcct: normAcct, merge: merge, live: live, find: find, checkKeys: checkKeys,
    extId: extId, checkReq: checkReq, okPHtml: okPHtml, PTEXT_BYTES: PTEXT_BYTES, rsPhoto: rsPhoto, photoType: photoType, RS_PHOTO_MAX: RS_PHOTO_MAX, keysFor: keysFor, rsRoute: rsRoute, rsCall: rsCall, utf8Len: utf8Len, relayTooBig: relayTooBig, RS_MAX: RS_MAX, RS_BYTES: RS_BYTES, RS_RELAY_BYTES: RS_RELAY_BYTES, SHOPIFY_Q: SHOPIFY_Q, CF_Q: CF_Q, query: query, apiUrl: apiUrl, authHeader: authHeader, extraHeaders: extraHeaders, probeReq: probeReq, cleanText: cleanText,
    okEmail: okEmail,
    OK_NAME_RE: OK_NAME_RE, OK_MAX: OK_MAX, okEntry: okEntry, okMerge: okMerge, okDecide: okDecide, okKeyOk: okKeyOk
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OrosLinksCore = api;
})(typeof window !== "undefined" ? window : this);
