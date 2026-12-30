// AIQ-1 (AI usage): the pure parts of aiquota.js, the links rows for
// Cloudflare Workers AI and the Anthropic Admin key, and the wiring in
// the widget, the smart bar, Settings and the shell.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const Q = require("../aiquota.js");
const L = require("../links/core.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

const H = 3600000, DAY = 86400000;
const T0 = Date.UTC(2026, 11, 21, 22, 30);          // 2026-12-21 22:30 UTC

test("cents strings and the cost answer (analytics and legacy shapes)", () => {
  assert.strictEqual(Q.cents("123.450000"), 1.2345);
  assert.strictEqual(Q.cents("0"), 0);
  assert.strictEqual(Q.cents(250), 2.5);
  for (const bad of ["-1", "1e5", "abc", "", null, {}, "12.3.4"]) assert.strictEqual(Q.cents(bad), null, String(bad));
  const a = Q.apiCost({ data: [{ cost: { amount: "1234.500000", currency: "USD" } }], data_refreshed_at: "2026-12-21T20:00:00Z" });
  assert.deepStrictEqual(a, { usd: 12.345, asOf: Date.parse("2026-12-21T20:00:00Z") });
  const b = Q.apiCost({ data: [{ results: [{ amount: "100", currency: "USD" }, { amount: "50.5", currency: "USD" }] }, { results: [] }] });
  assert.strictEqual(b.usd, 1.505);
  assert.strictEqual(b.asOf, 0);
  assert.strictEqual(Q.apiCost({ data: [] }).usd, 0, "no rows yet this month: nothing spent");
  assert.strictEqual(Q.apiCost({ data: [{ cost: { amount: "1", currency: "EUR" } }] }), null, "another currency is not added up");
  assert.strictEqual(Q.apiCost({ data: [{ cost: { amount: "x" } }] }), null);
  assert.strictEqual(Q.apiCost({ error: { type: "authentication_error" } }), null);
  assert.strictEqual(Q.apiCost(null), null);
});

test("the cost request covers this month to the next hour, and links allows it", () => {
  const r = Q.apiCostReq(T0);
  assert.strictEqual(r.m, "GET");
  assert.strictEqual(r.path, "/analytics/cost?starting_at=2026-12-01T00:00:00Z&ending_at=2026-12-21T23:00:00Z");
  assert.strictEqual(L.checkReq("antadm", r), "");
  // the month's last hour ends at the next month, never past it
  const end = Q.apiCostReq(Date.UTC(2026, 11, 31, 23, 40));
  assert.match(end.path, /ending_at=2027-01-01T00:00:00Z$/);
  assert.strictEqual(L.checkReq("antadm", { m: "GET", path: "/me" }), "");
  for (const bad of [
    { m: "POST", path: "/analytics/cost?starting_at=2026-12-01T00:00:00Z&ending_at=2026-12-21T23:00:00Z" },
    { m: "GET", path: "/api_keys" },
    { m: "GET", path: "/users" },
    { m: "GET", path: "/workspaces" },
    { m: "GET", path: "/analytics/cost?starting_at=x&ending_at=y" },
    { m: "GET", path: "/analytics/cost?starting_at=2026-12-01T00:00:00Z&ending_at=2026-12-21T23:00:00Z&group_by=api_key_id&x=1" }
  ]) assert.notStrictEqual(L.checkReq("antadm", bad), "", bad.m + " " + bad.path);
});

test("Cloudflare: one fixed query, variables only, neurons summed", () => {
  const acct = "0123456789abcdef0123456789abcdef";
  const r = Q.cfReq(acct, T0);
  assert.deepStrictEqual(r.body.variables, { a: acct, d: "2026-12-21" });
  assert.strictEqual(r.body.query, Q.CF_Q);
  assert.strictEqual(L.CF_Q, Q.CF_Q, "links and aiquota send the same query");
  assert.strictEqual(L.checkReq("cfai", r), "");
  assert.notStrictEqual(L.checkReq("cfai", { m: "POST", path: "/graphql", body: { query: Q.CF_Q + " ", variables: r.body.variables } }), "");
  assert.notStrictEqual(L.checkReq("cfai", { m: "POST", path: "/graphql", body: { query: "{viewer{zones{zoneTag}}}", variables: {} } }), "");
  assert.notStrictEqual(L.checkReq("cfai", { m: "POST", path: "/graphql", body: { query: Q.CF_Q, variables: { a: "x", d: "2026-12-21" } } }), "");
  assert.notStrictEqual(L.checkReq("cfai", { m: "POST", path: "/graphql", body: { query: Q.CF_Q, variables: { a: acct, d: "2026-12-21", z: 1 } } }), "");
  assert.strictEqual(L.checkReq("cfai", { m: "GET", path: "/user/tokens/verify" }), "");
  assert.notStrictEqual(L.checkReq("cfai", { m: "GET", path: "/accounts" }), "");
  const ok = { data: { viewer: { accounts: [{ aiInferenceAdaptiveGroups: [{ sum: { totalNeurons: 1200.5 } }, { sum: { totalNeurons: 300 } }] }] } } };
  assert.strictEqual(Q.cfNeurons(ok), 1500.5);
  assert.strictEqual(Q.cfNeurons({ data: { viewer: { accounts: [{ aiInferenceAdaptiveGroups: [] }] } } }), 0, "no calls today");
  assert.strictEqual(Q.cfNeurons({ data: { viewer: { accounts: [] } } }), null, "the token does not see the account");
  assert.strictEqual(Q.cfNeurons({ errors: [{ message: "not authorized" }], data: null }), null);
  assert.strictEqual(Q.cfNeurons({}), null);
});

test("Groq: durations and the rate-limit headers", () => {
  assert.strictEqual(Q.dur("2m59.56s"), 179560);
  assert.strictEqual(Q.dur("7.66s"), 7660);
  assert.strictEqual(Q.dur("1h2m3s"), 3723000);
  assert.strictEqual(Q.dur("250ms"), 250);
  for (const bad of ["", "abc", "5", null, "1d", "-3s"]) assert.strictEqual(Q.dur(bad), null, String(bad));
  const hd = { "x-ratelimit-limit-requests": "100", "x-ratelimit-remaining-requests": "38", "x-ratelimit-reset-requests": "2h0m0s",
               "x-ratelimit-limit-tokens": "8000", "x-ratelimit-remaining-tokens": "7990" };
  const g = Q.groqHeaders((n) => hd[n] || null, T0);
  assert.deepStrictEqual(g, { lim: 100, left: 38, r: T0 + 2 * H, tpm: 8000, tl: 7990 });
  const noReset = Q.groqHeaders((n) => ({ "x-ratelimit-limit-requests": "100", "x-ratelimit-remaining-requests": "500" })[n] || null, T0);
  assert.strictEqual(noReset.left, 100, "never more left than the limit");
  assert.strictEqual(noReset.r, Q.nextUtcDay(T0));
  assert.strictEqual(Q.groqHeaders(() => null, T0), null, "headers the browser cannot read: no figure");
  assert.strictEqual(Q.groqHeaders((n) => (n === "x-ratelimit-limit-requests" ? "0" : "0"), T0), null);
});

test("Claude Code's rate_limits", () => {
  const j = { rate_limits: { five_hour: { used_percentage: 42.25, resets_at: 1766361600 }, seven_day: { used_percentage: 130, resets_at: "2026-12-25T00:00:00Z" } } };
  assert.deepStrictEqual(Q.claudeLimits(j), { five: { p: 42.3, r: 1766361600000 }, week: { p: 100, r: Date.parse("2026-12-25T00:00:00Z") } });
  assert.deepStrictEqual(Q.claudeLimits({ five_hour: { utilization: 5 } }), { five: { p: 5, r: 0 } });
  assert.strictEqual(Q.claudeLimits({ rate_limits: {} }), null);
  assert.strictEqual(Q.claudeLimits({ model: "x" }), null);
  assert.strictEqual(Q.claudeLimits(null), null);
});

test("pies: used, limit, left and resets, across UTC midnight and the month end", () => {
  const cf = Q.pie("cf", { n: 2500, day: "2026-12-21", at: T0 - 60000 }, T0, 0, 15);
  assert.strictEqual(cf.used, 2500);
  assert.strictEqual(cf.limit, Q.CF_FREE);
  assert.strictEqual(cf.left, 75);
  assert.strictEqual(cf.resetAt, Date.UTC(2026, 11, 22));
  assert.strictEqual(cf.stale, false);
  // after 00:00 UTC yesterday's count is gone
  const cf2 = Q.pie("cf", { n: 2500, day: "2026-12-21", at: T0 }, T0 + 2 * H, 0, 15);
  assert.strictEqual(cf2.used, 0);
  assert.strictEqual(cf2.left, 100);
  assert.strictEqual(cf2.stale, true, "older than two intervals");
  // the Claude API: this month's spend against the budget, reset on the 1st
  const api = Q.pie("api", { usd: 40, asOf: T0 - 5 * H, at: T0 }, T0, 50, 15);
  assert.strictEqual(api.pct, 0.8);
  assert.strictEqual(api.left, 20);
  assert.strictEqual(api.resetAt, Date.UTC(2027, 0, 1));
  assert.strictEqual(Q.level(api), "near");
  const apiJan = Q.pie("api", { usd: 40, asOf: T0, at: T0 }, Date.UTC(2027, 0, 1, 0, 5), 50, 15);
  assert.strictEqual(apiJan.used, 0, "a new month starts at nothing");
  const noCap = Q.pie("api", { usd: 3, at: T0 }, T0, 0, 15);
  assert.strictEqual(noCap.nocap, true);
  assert.strictEqual(noCap.left, null);
  // Groq: a passed window starts again
  const gq = Q.pie("groq", { lim: 100, left: 0, r: T0 + H, at: T0 }, T0, 0, 15);
  assert.strictEqual(Q.level(gq), "over");
  const gq2 = Q.pie("groq", { lim: 100, left: 0, r: T0 + H, at: T0 }, T0 + 2 * H, 0, 15);
  assert.strictEqual(gq2.used, 0);
  assert.strictEqual(gq2.approx, true);
  // Claude plan: the 5-hour window first, the week as sub
  const cl = Q.pie("claude", { five: { p: 30, r: T0 + H }, week: { p: 70, r: T0 + 3 * DAY }, at: T0 }, T0, 0, 15);
  assert.strictEqual(cl.left, 70);
  assert.strictEqual(cl.win, "5h");
  assert.strictEqual(cl.sub.used, 70);
  // nothing yet
  assert.deepStrictEqual(Q.pie("claude", null, T0), { src: "claude", none: "pc" });
  assert.deepStrictEqual(Q.pie("api", undefined, T0), { src: "api", none: "key" });
  assert.deepStrictEqual(Q.pie("groq", {}, T0), { src: "groq", none: "groq" });
  assert.strictEqual(Q.tightest([cf, api, gq, Q.pie("claude", null, T0)]), gq);
  assert.strictEqual(Q.tightest([Q.pie("cf", null, T0)]), null);
});

test("norm and merge: per source the newer reading, settings by m, junk dropped", () => {
  const a = { v: 1, src: { cf: { n: 10, day: "2026-12-21", at: 100 }, groq: { lim: 100, left: 50, r: 0, at: 300, model: "m" } }, set: { cap: 20, m: 5 } };
  const b = { v: 1, src: { cf: { n: 99, day: "2026-12-21", at: 200 }, groq: { lim: 100, left: 10, r: 0, at: 250 }, api: { usd: 1, at: 1 } }, set: { cap: 30, iv: 5, m: 9 } };
  const m = Q.merge(a, b);
  assert.strictEqual(m.src.cf.n, 99);
  assert.strictEqual(m.src.groq.left, 50);
  assert.strictEqual(m.src.api.usd, 1);
  assert.deepStrictEqual(m.set, { m: 9, cap: 30, iv: 5 });
  assert.deepStrictEqual(Q.merge(b, a), m, "the same either way");
  const n = Q.norm({ src: { cf: { n: -1, day: "x", at: 1 }, api: { usd: "1", at: 1 }, groq: { lim: 5, left: 9, at: 1, model: "<b>" }, evil: { at: 1 } },
                     set: { cap: 1e9, model: "a b", iv: 7, key: "sk-x" } });
  assert.deepStrictEqual(n, { v: 1, src: { groq: { at: 1, lim: 5, left: 5, r: 0 } }, set: { m: 0 } });
  assert.ok(!JSON.stringify(Q.norm({ set: { key: "sk-ant-admin01-x" }, src: { api: { usd: 1, at: 1, key: "sk" } } })).includes("sk"), "no key ever kept");
});

test("view: the words every place shows", () => {
  const S = { "aiq.src.cf": "Cloudflare AI", "aiq.left": "{n}% left", "aiq.u.of": "{u} of {l}", "aiq.u.neurons": "neurons", "aiq.reset": "resets in {d}",
              "aiq.d.min": "{n} min", "aiq.d.h": "{n} h", "aiq.d.d": "{n} d", "aiq.asOf": "as of {at}", "aiq.none.key": "No key yet", "aiq.src.api": "Claude API",
              "aiq.strict": "Hidden", "aiq.err.auth": "Refused", "aiq.err.other": "Could not be read", "aiq.nocap": "No budget" };
  const t = (k) => (k in S ? S[k] : k);
  const v = Q.view(Q.pie("cf", { n: 2500, day: "2026-12-21", at: T0 }, T0, 0, 15), t, T0, { loc: "en" });
  assert.strictEqual(v.big, "75% left");
  assert.strictEqual(v.used, "2,500 of 10,000 neurons");
  assert.strictEqual(v.reset, "resets in 2 h");
  assert.ok(v.asOf.startsWith("as of "));
  assert.strictEqual(Q.view({ src: "cf", none: "key" }, t, T0).note, "No key yet");
  const api = Q.pie("api", { usd: 1, at: T0 }, T0, 10, 15);
  assert.strictEqual(Q.view(api, t, T0, { strict: true }).note, "Hidden", "Sensitive work hides money");
  assert.strictEqual(Q.view(api, t, T0, { strict: true }).used, "");
  api.err = "auth";
  assert.strictEqual(Q.view(api, t, T0).note, "Refused");
  api.err = "weird";
  assert.strictEqual(Q.view(api, t, T0).note, "Could not be read");
  assert.strictEqual(Q.untilText(30 * 60000, t), "30 min");
  assert.strictEqual(Q.untilText(3 * DAY, t), "3 d");
});

test("links: the Admin key never syncs and goes only from the PC; Cloudflare goes by the relay", () => {
  assert.strictEqual(L.PLATFORMS.antadm.noSync, true);
  assert.strictEqual(L.PLATFORMS.antadm.pc, true);
  assert.strictEqual(L.PLATFORMS.cfai.relayOnly, true);
  assert.strictEqual(L.PLATFORMS.cfai.dbRe.test("0123456789abcdef0123456789abcdef"), true);
  assert.strictEqual(L.PLATFORMS.cfai.dbRe.test("0123456789ABCDEF0123456789ABCDEF"), false);
  const k = L.PLATFORMS.antadm.keys[0].re;
  assert.strictEqual(k.test("sk-ant-admin01-" + "a".repeat(40)), true);
  assert.strictEqual(k.test("sk-ant-api03-" + "a".repeat(40)), false, "an ordinary API key is not an Admin key");
  const host = read("links/host.js");
  assert.match(host, /row\.ks = pl\.noSync \? 0 : 1/);
  assert.match(host, /if \(pl\.pc\) return viaPc\(a, keys, reqs\);/);
  assert.match(host, /"\/__oros\/links-pc"/);
});

test("wiring: slice, widget, bar card, settings and strings in EN/EL", () => {
  const shell = read("shell.js");
  assert.match(shell, /registerSlice\("aiquota"/);
  assert.match(shell, /registerAiqSlice\(\);/);
  const W = require("../widgets.js");
  assert.ok(W.KINDS.includes("aiuse"));
  assert.ok(!W.PREVIEW_PAINT.includes("aiuse"), "a preview never starts reading the services");
  const wsrc = read("widgets.js");
  assert.match(wsrc, /"aiquota\.js\?v="/);
  assert.ok(!/innerHTML/.test(wsrc.slice(wsrc.indexOf("aiuse: function"), wsrc.indexOf("sync: function (c)"))), "textContent only");
  const sb = read("smartbar-apps.js");
  assert.match(sb, /api\.script\("aiquota\.js"/);
  assert.match(read("settings/settings.js"), /\{ id: "ai", ps: \["cfai", "antadm"\] \}/);
  // every string in English and Greek
  const tr = read("translations.js"), core = read("settings/core.js");
  const keys = [...new Set((read("aiquota.js") + wsrc + sb).match(/"(aiq\.[a-z0-9.]+|wg\.aiuse)"/g).map((x) => x.slice(1, -1)))]
    .filter((k) => !/\.$/.test(k));
  const dyn = ["aiq.src.claude", "aiq.src.api", "aiq.src.cf", "aiq.src.groq", "aiq.short.claude", "aiq.short.api", "aiq.short.cf", "aiq.short.groq",
               "aiq.none.pc", "aiq.none.key", "aiq.none.groq", "aiq.win.5h", "aiq.win.7d", "aiq.u.neurons", "aiq.u.requests",
               "aiq.err.auth", "aiq.err.busy", "aiq.err.network", "aiq.err.pc", "aiq.err.idle", "aiq.err.hidden", "aiq.err.keys", "aiq.err.other"];
  for (const k of new Set(keys.concat(dyn))) {
    const n = tr.split('"' + k + '":').length - 1;
    assert.strictEqual(n, 2, k + " in EN and EL");
  }
  for (const k of ["v.grp.ai", "v.plat.cfai", "v.plat.cfai.hint", "v.keys.hint.cfai", "v.key.cfai", "v.db.cfai", "v.db.ph.cfai", "v.err.db.cfai",
                   "v.err.badkeys.cfai", "v.plat.antadm", "v.plat.antadm.hint", "v.keys.hint.antadm", "v.key.antadm", "v.err.badkeys.antadm",
                   "v.err.pc", "v.ks.pcOnly", "v.ks.never", "aiu.title", "aiu.intro", "aiu.iv", "aiu.iv.min", "aiu.iv.manual", "aiu.iv.hint",
                   "aiu.model", "aiu.model.hint", "aiu.cap", "aiu.cap.hint", "aiu.save", "aiu.saved", "aiu.err.model", "aiu.err.cap", "aiu.err.save"]) {
    assert.strictEqual(core.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
  }
  // wave 4: the Claude Code set-up button (every state the launcher can answer)
  const ss = read("settings/settings.js");
  assert.match(ss, /"\/__oros\/ai-usage\/claude\/setup"/);
  assert.match(ss, /aiuClaudeBlock\(c\);/);
  for (const k of ["title", "notPc", "checking", "ours", "added", "none", "other", "old", "error", "network", "add", "retry"]) {
    assert.strictEqual(core.split('"aiu.cc.' + k + '":').length - 1, 2, "aiu.cc." + k + " in EN and EL");
  }
});

// Wave 4: the set-up asks once, writes only on the button, and maps answers.
test("Claude Code set-up: GET once on show, POST only from the button, odd answers are errors", async () => {
  const src = read("settings/settings.js");
  const blk = src.slice(src.indexOf("function aiuClaudeSetup"), src.indexOf("function secAiUse"));
  assert.match(blk, /method: write \? "POST" : "GET"/);
  assert.match(blk, /"X-Oros-AI": "1"/);
  assert.match(blk, /aiuClaudeSetup\(false\)/, "showing the card only reads");
  assert.match(blk, /aiuClaudeSetup\(st === "none"\)/, "only a missing status line is written");
  assert.match(blk, /r\.status === 404\) return \{ state: "old" \}/);
  assert.match(blk, /AIU_CC\[j\.state\] \? j\.state : "error"/);
  assert.ok(!/innerHTML/.test(blk), "textContent only");
});

// Wave 2: the relay's "cfai" row (relay/ext.js), the same rules as links.
test("relay cfai: one fixed query, exactly { a, d }, only the caller's token, nothing echoed", async () => {
  const { handle } = await import("../relay/core.js");
  const X = await import("../relay/ext.js");
  const KEY = ["cf", "A1b2C3d4E5f6g7H8".repeat(3)].join("_");     // made up at run time
  const ENV_TOKEN = ["env", "Z9y8X7w6V5u4T3s2".repeat(3)].join("_");
  const acct = "0123456789abcdef0123456789abcdef";
  assert.strictEqual(X.CF_Q, Q.CF_Q, "relay, links and aiquota send the same query");
  const wire = (r) => (r.body ? { m: r.m, path: r.path, body: JSON.stringify(r.body) } : r);
  const gql = (q, vars) => ({ m: "POST", path: "/graphql", body: JSON.stringify({ query: q, variables: vars }) });
  const b = (o) => Object.assign({ op: "ext", p: "cfai", key: KEY, reqs: [wire(Q.cfReq(acct, T0))] }, o || {});
  assert.strictEqual(X.validExt(b()), "");
  assert.strictEqual(X.validExt(b({ reqs: [{ m: "GET", path: "/user/tokens/verify" }] })), "");
  // a changed query, another operation, an extra or missing variable, a bad a or d
  for (const [why, r] of [
    ["changed query", gql(Q.CF_Q.replace("limit:100", "limit:10000"), { a: acct, d: "2026-12-21" })],
    ["whitespace", gql(" " + Q.CF_Q, { a: acct, d: "2026-12-21" })],
    ["other operation", gql("query{viewer{zones{zoneTag}}}", {})],
    ["extra variable", gql(Q.CF_Q, { a: acct, d: "2026-12-21", z: 1 })],
    ["missing variable", gql(Q.CF_Q, { a: acct })],
    ["no variables", { m: "POST", path: "/graphql", body: JSON.stringify({ query: Q.CF_Q }) }],
    ["extra body key", { m: "POST", path: "/graphql", body: JSON.stringify({ query: Q.CF_Q, variables: { a: acct, d: "2026-12-21" }, operationName: "x" }) }],
    ["upper-case a", gql(Q.CF_Q, { a: acct.toUpperCase(), d: "2026-12-21" })],
    ["short a", gql(Q.CF_Q, { a: acct.slice(1), d: "2026-12-21" })],
    ["no such day", gql(Q.CF_Q, { a: acct, d: "2026-02-30" })],
    ["month 13", gql(Q.CF_Q, { a: acct, d: "2026-13-01" })],
    ["date and time", gql(Q.CF_Q, { a: acct, d: "2026-12-21T00:00:00Z" })],
    ["another path", { m: "POST", path: "/graphql/x", body: JSON.stringify({ query: Q.CF_Q, variables: { a: acct, d: "2026-12-21" } }) }],
    ["another method", { m: "GET", path: "/graphql" }],
    ["accounts list", { m: "GET", path: "/accounts" }],
    ["a query on verify", { m: "GET", path: "/user/tokens/verify?x=1" }]
  ]) assert.notStrictEqual(X.validExt(b({ reqs: [r] })), "", why);
  // the links copy says the same about a day
  assert.notStrictEqual(L.checkReq("cfai", { m: "POST", path: "/graphql", body: { query: Q.CF_Q, variables: { a: acct, d: "2026-02-30" } } }), "");
  assert.strictEqual(X.validExt(b({ host: "evil.example.com" })), "host");
  assert.strictEqual(X.validExt(b({ db: acct })), "db");
  assert.strictEqual(X.validExt(b({ key: "nope" })), "key");
  assert.strictEqual(X.validExt(b({ key: undefined })), "key", "no token: no call, never the relay's own");
  assert.strictEqual(X.validExt(b({ reqs: [wire(Q.cfReq(acct, T0)), { m: "GET", path: "/user/tokens/verify" }, { m: "GET", path: "/user/tokens/verify" }] })), "reqs");
  // the call: fixed host and path, the caller's Bearer, no redirect; the env token is never used
  const calls = [];
  const f = async (url, init) => { calls.push({ url, init }); return new Response('{"data":{"viewer":{"accounts":[{"aiInferenceAdaptiveGroups":[{"sum":{"totalNeurons":42}}]}]}},"errors":null}', { status: 200 }); };
  const ORIGIN = "https://useoros.online";
  const env = { ALLOWED_ORIGINS: ORIGIN, CF_API_TOKEN: ENV_TOKEN, CLOUDFLARE_API_TOKEN: ENV_TOKEN, CF_ACCOUNT_ID: "f".repeat(32) };
  const res = await handle(new Request("https://relay.example/v1", { method: "POST",
    headers: { Origin: ORIGIN, "Content-Type": "application/json", "CF-Connecting-IP": "10.7.0.21" },
    body: JSON.stringify(b()) }), env, null, Date.now(), f);
  const json = await res.json();
  assert.strictEqual(json.ok, true);
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].url, "https://api.cloudflare.com/client/v4/graphql");
  assert.strictEqual(calls[0].init.method, "POST");
  assert.strictEqual(calls[0].init.redirect, "manual");
  assert.ok(calls[0].init.signal, "a timeout");
  assert.strictEqual(calls[0].init.headers.Authorization, "Bearer " + KEY);
  assert.deepStrictEqual(JSON.parse(calls[0].init.body).variables, { a: acct, d: "2026-12-21" });
  const all = JSON.stringify(calls) + JSON.stringify(json);
  assert.strictEqual(all.indexOf(ENV_TOKEN), -1, "never a token of the relay's own");
  assert.strictEqual(all.indexOf("f".repeat(32)), -1, "never an account of the relay's own");
  assert.strictEqual(JSON.stringify(json).indexOf(KEY), -1, "the token is not echoed");
  assert.strictEqual(Q.cfNeurons(JSON.parse(json.data.res[0].body)), 42);
  // ≤ 256 KB back
  const big = await X.runExt(b(), async () => new Response("x".repeat(300 * 1024), { status: 200 }));
  assert.deepStrictEqual(big.res[0], { status: 200, err: "too-big" });
  // a network fault: a code, never e.message
  const bad = await X.runExt(b(), async () => { throw new Error("connect to https://api.cloudflare.com/?token=" + KEY); });
  assert.deepStrictEqual(bad.res[0], { err: "network" });
});
