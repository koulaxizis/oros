// ============================================================
// orOS — aiquota.js (AI usage, AIQ-1, v1.0.0)
// ------------------------------------------------------------
// How much of each AI source is used, how much is left and when it
// resets, for the desktop widget «AI usage», the smart bar's AI card
// and its peek (Chris 2026-12-21, thread «🧩 Προβολή χρήσης AI στο
// orOS», decisions D1–D7). Four sources, each read from the service
// itself, never counted on this device:
//   claude  the Claude plan's 5-hour and weekly limits, from Claude
//           Code's statusline `rate_limits`, which orOS Portable or
//           installed orOS keeps on the PC while Claude Code runs
//           (GET /__oros/ai-usage/claude); otherwise a link to
//           claude.ai/settings/usage. claude.ai is never read.
//   api     the Claude API's cost this month (Usage and Cost Analytics
//           API, an Admin key in Connected services, platform antadm,
//           called only from the PC through the launcher, never the
//           relay and never synced), against the monthly budget in
//           US$ (the Assistant's, synced here as set.cap).
//   cf      Cloudflare Workers AI neurons today (GraphQL Analytics,
//           aiInferenceAdaptiveGroups sum.totalNeurons; platform cfai,
//           a token with Account Analytics Read only), against the
//           free 10,000 a day, reset at 00:00 UTC.
//   groq    Groq requests left today for one model (limits count per
//           model and organisation): the x-ratelimit-* headers of the
//           Assistant's own Groq answers, and one request on the model
//           only when the person presses Refresh (D4).
// The figures (never a key) travel in the slice "aiquota" (key
// oros-aiquota-data, registered by the shell), so a phone sees what
// the PC read. Pure parts are tested in tests/aiquota.test.js.
//
// oros-aiquota-data:
//   { v:1,
//     src: { claude: { five:{p,r}, week:{p,r}, at },
//            api:    { usd, asOf, at },
//            cf:     { n, day, at },
//            groq:   { model, lim, left, r, tpm, tl, at } },
//     set: { cap, model, iv, m } }
//   p = per cent used, r = reset (ms), at = when read (ms), asOf = the
//   service's own "data as of" (ms), day = the UTC day counted.
//   Per source the newer `at` wins; set is last-writer-wins by m.
// ============================================================
(function (root) {
  "use strict";

  var VER = "1.0.0";
  var KEY = "oros-aiquota-data";
  var SRC = ["claude", "api", "cf", "groq"];
  var CF_FREE = 10000;                         // Workers AI free neurons a day
  var GROQ_MODEL = "openai/gpt-oss-120b";       // the model the GitHub digest uses (D4)
  var IVS = [0, 5, 15, 30, 60];                 // minutes; 0 = only with Refresh
  var IV_DEFAULT = 15;
  var DAY = 86400000;
  var CLAUDE_USAGE = "https://claude.ai/settings/usage";
  var CF_Q = "query($a:String!,$d:Date!){viewer{accounts(filter:{accountTag:$a}){aiInferenceAdaptiveGroups(limit:100,filter:{date:$d}){sum{totalNeurons}}}}}";

  // ---------- 1. Pure ----------
  function num(v) { return typeof v === "number" && isFinite(v) ? v : null; }
  function pos(v) { v = num(v); return v !== null && v >= 0 ? v : null; }
  function utcDay(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function nextUtcDay(ms) { var d = new Date(ms); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1); }
  function monthStart(ms) { var d = new Date(ms); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); }
  function nextMonth(ms) { var d = new Date(ms); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); }
  function isoZ(ms) { return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z"); }
  // A time from a service: ISO text, seconds or milliseconds → ms | null.
  function timeOf(v) {
    if (typeof v === "number" && isFinite(v) && v > 0) return v < 1e12 ? Math.round(v * 1000) : Math.round(v);
    if (typeof v === "string" && v.length <= 40) { var t = Date.parse(v); return isFinite(t) ? t : null; }
    return null;
  }
  // "123.450000" (cents) → 1.2345 (US$); anything else → null.
  function cents(s) {
    if (typeof s === "number") return isFinite(s) && s >= 0 ? s / 100 : null;
    if (typeof s !== "string" || !/^[0-9]{1,15}(\.[0-9]{1,9})?$/.test(s)) return null;
    return parseFloat(s) / 100;
  }

  // The request for this month's Claude API cost so far (links checkReq
  // antadm). The analytics endpoint with no time bucket answers one total.
  function apiCostReq(now) {
    var start = monthStart(now), end = Math.min(nextMonth(now), Math.floor(now / 3600000) * 3600000 + 3600000);
    return { m: "GET", path: "/analytics/cost?starting_at=" + isoZ(start) + "&ending_at=" + isoZ(end) };
  }
  // The answer → { usd, asOf } | null. Both the analytics shape
  // (data[].cost.amount, data_refreshed_at) and the legacy cost_report
  // (data[].results[].amount) are read; currency must be USD.
  function apiCost(j) {
    if (!j || typeof j !== "object" || !Array.isArray(j.data)) return null;
    var usd = 0, ok = true;
    j.data.forEach(function (row) {
      if (!row || typeof row !== "object") return;
      var parts = row.cost ? [row.cost] : (Array.isArray(row.results) ? row.results : []);
      parts.forEach(function (c) {
        if (!c || typeof c !== "object") return;
        if (c.currency && c.currency !== "USD") { ok = false; return; }
        var v = cents(c.amount);
        if (v === null) ok = false; else usd += v;
      });
    });
    if (!ok) return null;
    return { usd: Math.round(usd * 1e6) / 1e6, asOf: timeOf(j.data_refreshed_at) || 0 };
  }
  // Cloudflare GraphQL body for one UTC day (links checkReq cfai).
  function cfReq(acct, now) {
    return { m: "POST", path: "/graphql", body: { query: CF_Q, variables: { a: acct, d: utcDay(now) } } };
  }
  // → neurons (a number) | null on errors or an unexpected shape
  function cfNeurons(j) {
    if (!j || typeof j !== "object" || (Array.isArray(j.errors) && j.errors.length)) return null;
    var acc = j.data && j.data.viewer && j.data.viewer.accounts;
    if (!Array.isArray(acc)) return null;
    if (!acc.length) return null;                     // the token does not see this account
    var g = acc[0] && acc[0].aiInferenceAdaptiveGroups;
    if (!Array.isArray(g)) return null;
    var n = 0;
    g.forEach(function (x) { var v = x && x.sum && pos(x.sum.totalNeurons); if (v !== null) n += v; });
    return Math.round(n * 100) / 100;
  }
  // Groq's durations: "2m59.56s", "7.66s", "1h2m3s", "250ms" → ms | null
  function dur(s) {
    if (typeof s !== "string" || s.length > 40) return null;
    var m = /^(?:(\d+)h)?(?:(\d+)m(?!s))?(?:(\d+(?:\.\d+)?)s)?(?:(\d+(?:\.\d+)?)ms)?$/.exec(s.trim());
    if (!m || !(m[1] || m[2] || m[3] || m[4])) return null;
    return Math.round((+(m[1] || 0)) * 3600000 + (+(m[2] || 0)) * 60000 + (+(m[3] || 0)) * 1000 + (+(m[4] || 0)));
  }
  // get(name) → header text | null. → { lim, left, r, tpm, tl } | null
  // (requests are per day, tokens per minute: Groq's own rule).
  function groqHeaders(get, now) {
    function int(n) { var v = get(n); return typeof v === "string" && /^[0-9]{1,12}$/.test(v.trim()) ? parseInt(v, 10) : null; }
    var lim = int("x-ratelimit-limit-requests"), left = int("x-ratelimit-remaining-requests");
    if (lim === null || left === null || lim <= 0) return null;
    var rr = dur(get("x-ratelimit-reset-requests"));
    var out = { lim: lim, left: Math.min(left, lim), r: rr === null ? nextUtcDay(now) : now + rr };
    var tpm = int("x-ratelimit-limit-tokens"), tl = int("x-ratelimit-remaining-tokens");
    if (tpm !== null && tl !== null) { out.tpm = tpm; out.tl = Math.min(tl, tpm); }
    return out;
  }
  // Claude Code's statusline JSON (or just its rate_limits) →
  // { five: { p, r }, week: { p, r } } | null
  function claudeLimits(j) {
    var rl = j && typeof j === "object" ? (j.rate_limits && typeof j.rate_limits === "object" ? j.rate_limits : j) : null;
    if (!rl) return null;
    function one(x) {
      if (!x || typeof x !== "object") return null;
      var p = pos(typeof x.used_percentage === "number" ? x.used_percentage : x.utilization);
      if (p === null) return null;
      return { p: Math.min(100, Math.round(p * 10) / 10), r: timeOf(x.resets_at) || 0 };
    }
    var five = one(rl.five_hour), week = one(rl.seven_day);
    if (!five && !week) return null;
    var out = {};
    if (five) out.five = five;
    if (week) out.week = week;
    return out;
  }

  // A source's stored figures → one pie:
  //   { src, used, limit, unit, left (0–100 %), pct (used share, 0–1+),
  //     resetAt, at, asOf, approx, stale, sub: { used, limit, unit, pct, resetAt } }
  //   or { src, none: "key" | "pc" | "cap" } when there is nothing to show yet.
  // now: ms; cap: the US$ budget; ivMin: the refresh interval.
  function pie(src, s, now, cap, ivMin) {
    var staleMs = Math.max(2, ivMin || IV_DEFAULT) * 60000 * 2;
    function done(o) {
      o.src = src;
      if (o.limit > 0 && o.used !== null) {
        o.pct = o.used / o.limit;
        o.left = Math.max(0, Math.round((1 - o.pct) * 100));
      } else { o.pct = null; o.left = null; }
      o.stale = !!(o.at && now - o.at > staleMs);
      return o;
    }
    if (!s || typeof s !== "object") return { src: src, none: src === "claude" ? "pc" : (src === "groq" ? "groq" : "key") };
    if (src === "claude") {
      var f = s.five, w = s.week, at = pos(s.at) || 0;
      if (!f && !w) return { src: src, none: "pc" };
      var main = f || w, other = f && w ? w : null;
      function usedP(x) { return x.r && x.r <= now ? 0 : x.p; }    // the window has passed: it starts again
      var o = { used: usedP(main), limit: 100, unit: "%", resetAt: main.r && main.r > now ? main.r : 0, at: at, asOf: at, approx: false, win: f ? "5h" : "7d" };
      if (other) o.sub = { used: usedP(other), limit: 100, unit: "%", pct: usedP(other) / 100, resetAt: other.r && other.r > now ? other.r : 0, win: "7d" };
      return done(o);
    }
    if (src === "api") {
      var at2 = pos(s.at) || 0;
      var inMonth = at2 && monthStart(at2) === monthStart(now);
      var used = inMonth ? (pos(s.usd) || 0) : 0;
      return done({ used: used, limit: pos(cap) || 0, unit: "usd", resetAt: nextMonth(now), at: at2, asOf: inMonth ? (pos(s.asOf) || at2) : 0,
                    approx: true, nocap: !(pos(cap) > 0) });
    }
    if (src === "cf") {
      var today = s.day === utcDay(now);
      return done({ used: today ? (pos(s.n) || 0) : 0, limit: CF_FREE, unit: "neurons", resetAt: nextUtcDay(now), at: pos(s.at) || 0,
                    asOf: pos(s.at) || 0, approx: true });
    }
    if (src === "groq") {
      var lim = pos(s.lim);
      if (!lim) return { src: src, none: "groq" };
      var passed = s.r && s.r <= now;
      var o4 = { used: passed ? 0 : lim - Math.min(lim, pos(s.left) || 0), limit: lim, unit: "requests", resetAt: passed ? 0 : s.r,
                 at: pos(s.at) || 0, asOf: pos(s.at) || 0, approx: !!passed, model: typeof s.model === "string" ? s.model : "" };
      if (pos(s.tpm)) o4.sub = { used: pos(s.tpm) - Math.min(pos(s.tpm), pos(s.tl) || 0), limit: s.tpm, unit: "tpm", pct: (pos(s.tpm) - Math.min(pos(s.tpm), pos(s.tl) || 0)) / s.tpm, resetAt: 0 };
      return done(o4);
    }
    return { src: src, none: "key" };
  }
  // The source with the least left (a figure, no error) → pie | null
  function tightest(pies) {
    var best = null;
    (pies || []).forEach(function (p) {
      if (!p || p.none || p.pct === null || p.pct === undefined) return;
      if (!best || p.pct > best.pct) best = p;
    });
    return best;
  }
  function level(p) { return !p || p.pct === null || p.pct === undefined ? "" : (p.pct >= 1 ? "over" : (p.pct >= 0.8 ? "near" : "")); }

  // The stored record, cleaned.
  function norm(d) {
    var out = { v: 1, src: {}, set: { m: 0 } };
    if (!d || typeof d !== "object") return out;
    var s = d.src && typeof d.src === "object" ? d.src : {};
    SRC.forEach(function (k) {
      var x = s[k];
      if (!x || typeof x !== "object" || !pos(x.at)) return;
      var c = { at: x.at };
      if (k === "claude") {
        ["five", "week"].forEach(function (w) {
          var y = x[w];
          if (y && typeof y === "object" && pos(y.p) !== null) c[w] = { p: Math.min(100, y.p), r: pos(y.r) || 0 };
        });
        if (!c.five && !c.week) return;
      } else if (k === "api") {
        if (pos(x.usd) === null) return;
        c.usd = x.usd; c.asOf = pos(x.asOf) || 0;
      } else if (k === "cf") {
        if (pos(x.n) === null || typeof x.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x.day)) return;
        c.n = x.n; c.day = x.day;
      } else {
        if (!pos(x.lim) || pos(x.left) === null) return;
        c.lim = x.lim; c.left = Math.min(x.left, x.lim); c.r = pos(x.r) || 0;
        if (typeof x.model === "string" && /^[A-Za-z0-9._\/:-]{1,80}$/.test(x.model)) c.model = x.model;
        if (pos(x.tpm) && pos(x.tl) !== null) { c.tpm = x.tpm; c.tl = Math.min(x.tl, x.tpm); }
      }
      out.src[k] = c;
    });
    var st = d.set && typeof d.set === "object" ? d.set : {};
    out.set.m = pos(st.m) || 0;
    if (pos(st.cap) !== null && st.cap <= 1e7) out.set.cap = Math.round(st.cap * 100) / 100;
    if (typeof st.model === "string" && /^[A-Za-z0-9._\/:-]{1,80}$/.test(st.model)) out.set.model = st.model;
    if (IVS.indexOf(st.iv) !== -1) out.set.iv = st.iv;
    return out;
  }
  // Slice merge: per source the newer reading, the settings by m.
  function merge(a, b) {
    a = norm(a); b = norm(b);
    var out = { v: 1, src: {}, set: (b.set.m > a.set.m ? b.set : a.set) };
    SRC.forEach(function (k) {
      var x = a.src[k], y = b.src[k];
      var w = !x ? y : (!y ? x : (y.at > x.at ? y : x));
      if (w) out.src[k] = w;
    });
    return out;
  }

  // A pie in words, the same for the widget, the bar and its peek.
  // t: the shell's strings; o: { loc, money(usd) → text, strict }.
  //   → { name, big, used, reset, asOf, note, cls }
  // big = "38%" (left) or "" ; strict hides the Claude API figures.
  function num0(v, loc) { try { return Math.round(v).toLocaleString(loc); } catch (e) { return String(Math.round(v)); } }
  function untilText(ms, t) {
    if (!(ms > 0)) return "";
    var m = Math.max(1, Math.round(ms / 60000));
    if (m < 60) return t("aiq.d.min").replace("{n}", m);
    var h = Math.round(m / 60);
    if (h < 48) return t("aiq.d.h").replace("{n}", h);
    return t("aiq.d.d").replace("{n}", Math.round(h / 24));
  }
  function hhmmOf(ms, loc) {
    try { return new Date(ms).toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; }
  }
  function view(p, t, now, o) {
    o = o || {};
    var loc = o.loc, money = o.money || function (v) { return "$" + (Math.round(v * 100) / 100).toFixed(2); };
    var out = { name: t("aiq.src." + p.src), big: "", used: "", reset: "", asOf: "", note: "", cls: "" };
    if (p.none) { out.note = t("aiq.none." + p.none); return out; }
    if (p.src === "api" && o.strict) { out.note = t("aiq.strict"); return out; }
    if (p.left !== null && p.left !== undefined) out.big = t("aiq.left").replace("{n}", p.left);
    if (p.unit === "%") out.used = t("aiq.u.pct").replace("{u}", num0(p.used, loc)).replace("{w}", t("aiq.win." + (p.win || "5h")));
    else if (p.unit === "usd") out.used = (p.approx ? "≈ " : "") + (p.nocap ? money(p.used) : t("aiq.u.of").replace("{u}", money(p.used)).replace("{l}", money(p.limit)));
    else out.used = t("aiq.u.of").replace("{u}", num0(p.used, loc)).replace("{l}", num0(p.limit, loc) + " " + t("aiq.u." + p.unit));
    if (p.nocap) out.note = t("aiq.nocap");
    if (p.resetAt > now) out.reset = t("aiq.reset").replace("{d}", untilText(p.resetAt - now, t));
    if (p.asOf && (p.stale || p.approx)) out.asOf = t("aiq.asOf").replace("{at}", now - p.asOf > DAY ? (function () {
      try { return new Date(p.asOf).toLocaleDateString(loc, { day: "numeric", month: "short" }); } catch (e) { return ""; } })() : hhmmOf(p.asOf, loc));
    // a figure another device read stays; "no key here" or "not on the PC" is not news then
    if (p.err && p.err !== "key" && p.err !== "pc") out.note = t("aiq.err." + p.err) === "aiq.err." + p.err ? t("aiq.err.other") : t("aiq.err." + p.err);
    out.cls = level(p);
    return out;
  }

  // ---------- 2. On the page ----------
  var st = null;          // the runtime, once made
  function make(env) {
    env = env || {};
    var listeners = [], busy = {}, errs = {}, last = {};
    function now() { return env.now ? env.now() : Date.now(); }
    function read() {
      try { return norm(JSON.parse(root.localStorage.getItem(KEY) || "null")); } catch (e) { return norm(null); }
    }
    function write(d) {
      try { root.localStorage.setItem(KEY, JSON.stringify(norm(d))); } catch (e) { return; }
      var S = root.orosSync;
      if (S && typeof S.markDirty === "function") { try { S.markDirty(); } catch (e) {} }
      changed();
    }
    function changed() { listeners.slice().forEach(function (fn) { try { fn(); } catch (e) {} }); }
    function putSrc(k, rec) {
      var d = read();
      rec.at = now();
      d.src[k] = rec;
      write(d);
    }
    function aPrefs() {
      try { var p = JSON.parse(root.localStorage.getItem("oros-assistant-prefs") || "null"); return p && typeof p === "object" ? p : {}; }
      catch (e) { return {}; }
    }
    function settings() {
      var d = read(), s = d.set, p = aPrefs();
      return { cap: pos(s.cap) !== null ? s.cap : (pos(p.cap) || 0), model: s.model || GROQ_MODEL, iv: IVS.indexOf(s.iv) !== -1 ? s.iv : IV_DEFAULT };
    }
    function setSet(fields) {
      var d = read();
      Object.keys(fields).forEach(function (k) { d.set[k] = fields[k]; });
      d.set.m = now();
      write(d);
    }
    // The launcher that serves installed orOS and orOS Portable.
    function onPc() {
      var L = root.location;
      return !!L && (L.hostname === "127.0.0.1" || L.hostname === "localhost") && L.port === "47800";
    }
    function links() { return root.orosLinks || null; }
    function acctOf(p) {
      var Lk = links();
      if (!Lk) return null;
      var l = []; try { l = Lk.list(p) || []; } catch (e) {}
      return l[0] || null;
    }
    // The Assistant's own Groq answers leave their headers here (assistant.js noteRl).
    function fromAssistant() {
      var p = aPrefs(), g = p.rl && p.rl.groq;
      if (!g || typeof g !== "object" || !pos(g.at)) return;
      var d = read(), have = d.src.groq;
      var want = settings().model;
      if (g.model && g.model !== want) return;           // another model: its own limit, not this pie
      if (have && have.at >= g.at) return;
      var h = groqHeaders(function (n) { var v = g[n.replace("x-ratelimit-", "")]; return typeof v === "string" ? v : null; }, g.at);
      if (!h) return;
      h.model = want;
      h.at = g.at;
      d.src.groq = h;
      write(d);
    }
    function err(k, code) { errs[k] = code || ""; changed(); }

    function readClaude() {
      if (!onPc() || typeof fetch !== "function") { err("claude", ""); return Promise.resolve(); }
      return fetch("/__oros/ai-usage/claude", { cache: "no-store", credentials: "same-origin", headers: { "X-Oros-AI": "1" } }).then(function (r) {
        if (r.status === 404) { err("claude", "pc"); return null; }
        if (r.status === 204) { err("claude", "idle"); return null; }
        if (!r.ok) { err("claude", "server"); return null; }
        return r.json();
      }).then(function (j) {
        if (!j) return;
        var l = claudeLimits(j);
        if (!l) { err("claude", "idle"); return; }
        var at = timeOf(j.at) || now();
        var d = read();
        if (d.src.claude && d.src.claude.at >= at) { err("claude", ""); return; }
        l.at = at;
        d.src.claude = l;
        write(d);
        err("claude", "");
      }, function () { err("claude", "network"); });
    }
    function readApi() {
      var a = acctOf("antadm"), Lk = links();
      if (!a || !Lk) { err("api", "key"); return Promise.resolve(); }
      if (!onPc()) { err("api", "pc"); return Promise.resolve(); }
      return Lk.call(a.id, [apiCostReq(now())]).then(function (res) {
        var code = Lk.statusCode(res[0]);
        if (code) { err("api", code); return; }
        var c = apiCost(res[0].data);
        if (!c) { err("api", "server"); return; }
        putSrc("api", { usd: c.usd, asOf: c.asOf });
        err("api", "");
      }, function (e) { err("api", (e && e.code) || "network"); });
    }
    function readCf() {
      var a = acctOf("cfai"), Lk = links();
      if (!a || !Lk) { err("cf", "key"); return Promise.resolve(); }
      var t = now();
      if (!/^[a-f0-9]{32}$/.test(a.db || "")) { err("cf", "keys"); return Promise.resolve(); }
      return Lk.call(a.id, [cfReq(a.db, t)]).then(function (res) {
        var code = Lk.statusCode(res[0]);
        if (code) { err("cf", code); return; }
        var n = cfNeurons(res[0].data);
        if (n === null) { err("cf", "server"); return; }
        putSrc("cf", { n: n, day: utcDay(t) });
        err("cf", "");
      }, function (e) { err("cf", (e && e.code) || "network"); });
    }
    // One request of the model (Refresh only, D4): 1 of its daily requests.
    function readGroq() {
      var model = settings().model;
      return groqKey().then(function (key) {
        if (!key) { err("groq", "key"); return; }
        return fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST", mode: "cors", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
          headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json" },
          body: JSON.stringify({ model: model, max_tokens: 1, messages: [{ role: "user", content: "." }] })
        }).then(function (r) {
          var h = groqHeaders(function (n) { return r.headers.get(n); }, now());
          if (!h) { err("groq", r.status === 401 || r.status === 403 ? "auth" : (r.ok || r.status === 429 ? "hidden" : "server")); return; }
          h.model = model;
          putSrc("groq", h);
          err("groq", r.status === 429 ? "busy" : "");
        }, function () { err("groq", "network"); });
      });
    }
    // The Assistant's sealed Groq key (as feeds/ai.js reads it; never written).
    function groqKey() {
      if (env.groqKey) return Promise.resolve(env.groqKey());
      return new Promise(function (resolve) {
        var req;
        try { req = root.indexedDB.open("oros-assistant"); } catch (e) { resolve(""); return; }
        req.onupgradeneeded = function () { try { req.transaction.abort(); } catch (e) {} };
        req.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); resolve(""); };
        req.onblocked = function () { resolve(""); };
        req.onsuccess = function () {
          var d = req.result;
          function done(v) { try { d.close(); } catch (e) {} resolve(v); }
          if (!d.objectStoreNames.contains("creds") || !d.objectStoreNames.contains("keys")) { done(""); return; }
          var tx = d.transaction(["creds", "keys"], "readonly");
          var rc = tx.objectStore("creds").get("groq"), rk = tx.objectStore("keys").get("device");
          tx.oncomplete = function () {
            var rec = rc.result, dk = rk.result;
            if (!rec || !dk) { done(""); return; }
            root.crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(rec.iv) }, dk, rec.data).then(function (plain) {
              var t = new TextDecoder().decode(plain), k = t;
              try { var o = JSON.parse(t); if (o && typeof o.key === "string") k = o.key; } catch (e) {}
              done(typeof k === "string" ? k.trim() : "");
            }, function () { done(""); });
          };
          tx.onerror = tx.onabort = function () { done(""); };
        };
      });
    }
    var READ = { claude: readClaude, api: readApi, cf: readCf, groq: readGroq };
    // force: the person pressed Refresh (also Groq); else only what is due.
    function refresh(force) {
      fromAssistant();
      var iv = settings().iv, t = now();
      if (!force && !iv) return Promise.resolve();
      return Promise.all(SRC.map(function (k) {
        if (k === "groq" && !force) return null;
        if (busy[k]) return busy[k];
        if (!force && last[k] && t - last[k] < iv * 60000) return null;
        last[k] = t;
        busy[k] = Promise.resolve().then(READ[k]).catch(function () {}).then(function () { busy[k] = null; });
        return busy[k];
      })).then(function () { changed(); });
    }
    function pies() {
      fromAssistant();
      var d = read(), s = settings(), t = now();
      return SRC.map(function (k) {
        var p = pie(k, d.src[k], t, s.cap, s.iv);
        p.err = errs[k] || "";
        if (k === "groq" && !p.model) p.model = s.model;
        return p;
      });
    }
    var timer = null;
    function start() {
      if (timer || env.noTimer) return;
      timer = setInterval(function () {
        if (root.document && root.document.hidden) return;
        refresh(false);
      }, 60000);
      setTimeout(function () { refresh(false); }, 1500);
    }
    function on(fn) {
      listeners.push(fn);
      start();
      return function () { listeners = listeners.filter(function (f) { return f !== fn; }); };
    }
    return {
      pies: pies, refresh: refresh, on: on, settings: settings, onPc: onPc,
      setCap: function (v) { v = Number(v); setSet({ cap: isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0 }); },
      setModel: function (m) { if (typeof m === "string" && /^[A-Za-z0-9._\/:-]{1,80}$/.test(m)) setSet({ model: m }); },
      setInterval: function (m) { if (IVS.indexOf(m) !== -1) setSet({ iv: m }); },
      busy: function () { return SRC.some(function (k) { return !!busy[k]; }); }
    };
  }
  function get(env) { if (!st) st = make(env); return st; }

  var api = {
    VER: VER, KEY: KEY, SRC: SRC, CF_FREE: CF_FREE, GROQ_MODEL: GROQ_MODEL, IVS: IVS, IV_DEFAULT: IV_DEFAULT, CF_Q: CF_Q, CLAUDE_USAGE: CLAUDE_USAGE,
    utcDay: utcDay, nextUtcDay: nextUtcDay, monthStart: monthStart, nextMonth: nextMonth, isoZ: isoZ, timeOf: timeOf, cents: cents,
    apiCostReq: apiCostReq, apiCost: apiCost, cfReq: cfReq, cfNeurons: cfNeurons, dur: dur, groqHeaders: groqHeaders,
    claudeLimits: claudeLimits, pie: pie, view: view, untilText: untilText, tightest: tightest, level: level, norm: norm, merge: merge, make: make, get: get, DAY: DAY
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.orosAIQuota = api;
})(typeof window !== "undefined" ? window : this);
