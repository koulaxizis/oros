// Assistant: Cloudflare Workers AI through the relay (AS-CFAI).
// relay/ai.js via relay/core.js: /ai/cf/<account>/chat/completions,
// orOS origins only, the fixed host and path, the person's own token
// passed on and never echoed, the body unparsed and capped, the answer
// streamed back. assistant/core.js: the "cfai" service, its address
// from the relay and the account id, the account id synced and checked.
// The upstream is a fake fetch; nothing leaves Node.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const C = require(path.join(ROOT, "assistant/core.js"));
let handle, A;
test.before(async () => {
  ({ handle } = await import("../relay/core.js"));
  A = await import("../relay/ai.js");
});

const ORIGIN = "https://useoros.online";
const ENV = { ALLOWED_ORIGINS: ORIGIN };
const ACCT = "0123456789abcdef0123456789abcdef";
const TOKEN = "abcDEF0123456789_abcDEF0123456789-xyz";
const P_OK = "/ai/cf/" + ACCT + "/chat/completions";
let ipN = 0;
async function ask(p, opt, fetchFn) {
  opt = opt || {};
  const h = Object.assign({ Origin: ORIGIN, "CF-Connecting-IP": "10.9.0." + (ipN++ % 250),
                            Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" }, opt.headers || {});
  for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
  const init = { method: opt.method || "POST", headers: h };
  if (init.method === "POST") init.body = opt.body === undefined ? JSON.stringify({ model: "m", messages: [{ role: "user", content: "hi" }], stream: true }) : opt.body;
  return handle(new Request("https://relay.example" + p, init), ENV, null, Date.now(), fetchFn);
}
function upstream(calls, status, body, headers) {
  return async (u, o) => {
    calls.push({ u, o });
    return new Response(body, { status, headers: headers || {} });
  };
}

test("cfai relay: one chat request goes to the fixed Workers AI path with the person's token, and streams back", async () => {
  const calls = [];
  const sse = "data: {\"choices\":[{\"delta\":{\"content\":\"OK\"}}]}\n\ndata: [DONE]\n\n";
  const r = await ask(P_OK, {}, upstream(calls, 200, sse, { "Content-Type": "text/event-stream" }));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  assert.match(r.headers.get("Content-Type"), /^text\/event-stream/);
  assert.equal(r.headers.get("Cache-Control"), "no-store");
  assert.equal(await r.text(), sse);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].u, "https://api.cloudflare.com/client/v4/accounts/" + ACCT + "/ai/v1/chat/completions");
  assert.equal(calls[0].o.method, "POST");
  assert.equal(calls[0].o.redirect, "manual");
  assert.equal(calls[0].o.credentials, "omit");
  assert.equal(calls[0].o.headers.Authorization, "Bearer " + TOKEN);
  assert.equal(Buffer.from(calls[0].o.body).toString(), JSON.stringify({ model: "m", messages: [{ role: "user", content: "hi" }], stream: true }));
});

test("cfai relay: the preflight allows Authorization; other origins, routes and methods are refused", async () => {
  const pre = await ask(P_OK, { method: "OPTIONS", headers: { Authorization: null, "Content-Type": null } });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get("Access-Control-Allow-Headers"), /Authorization/);
  const calls = [];
  const f = upstream(calls, 200, "{}", { "Content-Type": "application/json" });
  assert.equal((await ask(P_OK, { headers: { Origin: "https://evil.example" } }, f)).status, 403);
  for (const bad of ["/ai/cf/" + ACCT.toUpperCase() + "/chat/completions", "/ai/cf/" + ACCT + "/models",
                     "/ai/cf/" + ACCT + "/chat/completions/../../x", "/ai/cf/123/chat/completions", "/ai/x/" + ACCT + "/chat/completions",
                     P_OK + "?a=1"]) {
    assert.equal((await ask(bad, {}, f)).status, 404, bad);
  }
  assert.equal((await ask(P_OK, { method: "GET" }, f)).status, 405);
  assert.equal(calls.length, 0);
});

test("cfai relay: a missing or odd token, a non-JSON or too large body never reaches Cloudflare", async () => {
  const calls = [];
  const f = upstream(calls, 200, "{}", { "Content-Type": "application/json" });
  assert.equal((await ask(P_OK, { headers: { Authorization: null } }, f)).status, 401);
  assert.equal((await ask(P_OK, { headers: { Authorization: "Basic abc" } }, f)).status, 401);
  assert.equal((await ask(P_OK, { headers: { Authorization: "Bearer short" } }, f)).status, 401);
  assert.equal((await ask(P_OK, { headers: { "Content-Type": "text/plain" } }, f)).status, 415);
  assert.equal((await ask(P_OK, { body: "[1,2]" }, f)).status, 400);
  assert.equal((await ask(P_OK, { body: "" }, f)).status, 400);
  const big = JSON.stringify({ x: "a".repeat(A.AI_LIMITS.reqBytes) });
  assert.equal((await ask(P_OK, { body: big }, f)).status, 413);
  // a chunked body with no Content-Length stops at the cap, unread past it
  let pulled = 0;
  const chunk = new Uint8Array(256 * 1024).fill(32);
  chunk[0] = 123;
  const stream = new ReadableStream({ pull(ctl) { pulled++; if (pulled > 64) ctl.close(); else ctl.enqueue(chunk); } });
  const r = await handle(new Request("https://relay.example" + P_OK, { method: "POST", duplex: "half", body: stream,
    headers: { Origin: ORIGIN, "CF-Connecting-IP": "10.9.8.8", Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" } }), ENV, null, Date.now(), f);
  assert.equal(r.status, 413);
  assert.ok(pulled <= 8, "read stopped soon after the cap (" + pulled + " chunks)");
  assert.equal(calls.length, 0);
});

test("cfai relay: Cloudflare's error passes on with its status, the token is never in an answer", async () => {
  const calls = [];
  const r = await ask(P_OK, {}, upstream(calls, 401, "{\"errors\":[{\"message\":\"Authentication error\"}]}", { "Content-Type": "application/json" }));
  assert.equal(r.status, 401);
  const t = await r.text();
  assert.match(t, /Authentication error/);
  assert.ok(!t.includes(TOKEN));
  const redir = await ask(P_OK, {}, upstream([], 302, "", { Location: "https://elsewhere.example/" }));
  assert.equal(redir.status, 502);
  const down = await ask(P_OK, {}, async () => { throw new Error("net"); });
  assert.equal(down.status, 502);
  assert.ok(!(await down.text()).includes(TOKEN));
});

test("cfai relay: the installed orOS on the person's computer may use it too", async () => {
  const r = await ask(P_OK, { headers: { Origin: "http://localhost:47800" } }, upstream([], 200, "{}", { "Content-Type": "application/json" }));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), "http://localhost:47800");
});

test("cfai relay: the edge limiter RL_AI is asked, and a full one refuses", async () => {
  const calls = [];
  const env = Object.assign({}, ENV, { RL_AI: { limit: async () => ({ success: false }) } });
  const r = await handle(new Request("https://relay.example" + P_OK, { method: "POST", headers: { Origin: ORIGIN, "CF-Connecting-IP": "10.9.9.9",
    Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" }, body: "{}" }), env, null, Date.now(), upstream(calls, 200, "{}"));
  assert.equal(r.status, 429);
  assert.equal(calls.length, 0);
  assert.match(fs.readFileSync(path.join(ROOT, "relay/wrangler.toml"), "utf8"), /name = "RL_AI"/);
});

test("cfai service: listed, free, OpenAI format, a key, fixed non-Google models", () => {
  const p = C.PROVIDERS.cfai;
  assert.ok(C.PROV_IDS.includes("cfai"));
  assert.equal(p.kind, "openai");
  assert.equal(p.key, "yes");
  assert.equal(p.free, 1);
  assert.equal(p.relay, 1);
  assert.match(p.keyUrl, /^https:\/\/dash\.cloudflare\.com\//);
  assert.ok(C.CFAI_MODELS.some((m) => m.id === p.model));
  C.CFAI_MODELS.forEach((m) => { assert.match(m.id, /^@cf\//); assert.ok(!/google|gemma/i.test(m.id), m.id); });
  assert.ok(C.fbOk("cfai"), "an online service may stand in for a local one");
  assert.deepEqual(C.PROV_IDS.slice(-3), ["local", "webllm", "browser"]);
});

test("cfai service: the address is the relay's plus the account id, else none", () => {
  const RL = "https://relay.example.workers.dev";
  assert.equal(C.provBase("cfai", { rl: RL, acct: ACCT }), RL + "/ai/cf/" + ACCT);
  assert.equal(C.provBase("cfai", { rl: RL + "/", acct: ACCT }), RL + "/ai/cf/" + ACCT);
  assert.equal(C.provBase("cfai", { rl: RL, acct: "" }), "");
  assert.equal(C.provBase("cfai", { rl: RL, acct: "XYZ" }), "");
  assert.equal(C.provBase("cfai", { rl: "http://relay.example", acct: ACCT }), "");
  assert.equal(C.provBase("cfai", { rl: "", acct: ACCT }), "");
  // Reader passes the address on as base
  assert.equal(C.provBase("cfai", { base: RL + "/ai/cf/" + ACCT }), RL + "/ai/cf/" + ACCT);
  assert.equal(C.provBase("cfai", { base: "https://evil.example/v1" }), "");
  const req = C.buildRequest("cfai", { key: TOKEN, rl: RL, acct: ACCT, model: C.PROVIDERS.cfai.model }, [{ r: "user", text: "hi" }], {});
  assert.equal(req.url, RL + "/ai/cf/" + ACCT + "/chat/completions");
  assert.equal(req.headers.authorization, "Bearer " + TOKEN);
  assert.equal(req.body.stream, true);
});

test("cfai service: the account id syncs with the service's settings and is checked", () => {
  const d = C.mergeAssist({ provs: { cfai: { m: 5, model: "@cf/qwen/qwen3.8-27b", acct: ACCT } } }, null);
  assert.equal(d.provs.cfai.acct, ACCT);
  const bad = C.mergeAssist({ provs: { cfai: { m: 5, acct: "<img src=x>" } } }, null);
  assert.equal(bad.provs.cfai.acct, "");
  const both = C.mergeAssist({ provs: { cfai: { m: 5, acct: ACCT } } }, { provs: { cfai: { m: 9, acct: "f".repeat(32) } } });
  assert.equal(both.provs.cfai.acct, "f".repeat(32));
});

test("cfai service: the relay comes from Mail's relay address, the shared one, or none under Sensitive work", () => {
  function ls(o) { return { getItem: (k) => (k in o ? o[k] : null) }; }
  const SHARED = "https://oros-mail-relay.koulaxizis.workers.dev";
  assert.equal(C.relayFrom(ls({})), SHARED);
  assert.equal(C.relayFrom(ls({ "oros-mail-data": JSON.stringify({ relay: { url: "https://my.relay.dev/" } }) })), "https://my.relay.dev");
  assert.equal(C.relayFrom(ls({ "oros-mail-data": JSON.stringify({ relay: { url: "http://my.relay.dev" } }) })), SHARED);
  assert.equal(C.relayFrom(ls({ "oros-strict": JSON.stringify({ v: 1, level: "on" }) })), "");
  assert.equal(C.relayFrom(ls({ "oros-strict": JSON.stringify({ v: 1, level: "hard" }) })), "");
  assert.equal(C.relayFrom(ls({ "oros-mail-data": "{bad" })), SHARED);
  const pc = C.withRelay("cfai", { acct: ACCT, model: "x" }, ls({}));
  assert.equal(pc.rl, SHARED);
  assert.equal(pc.acct, ACCT);
  assert.equal(C.withRelay("groq", { model: "x" }, ls({})).rl, undefined);
});

test("cfai service: without an account id it is not there in the order of use", async () => {
  const d = C.mergeAssist({ set: { m: 1, prov: "cfai", auto: 1 }, provs: { cfai: { m: 1 }, groq: { m: 1 } } }, null);
  d.set.auto = 1;
  const r = await C.pickChain(d, { readKey: (pid) => "k-" + pid });
  assert.notEqual(r.pid, "cfai");
  d.provs.cfai = { m: 2, acct: ACCT, model: "" };
  const r2 = await C.pickChain(d, { readKey: (pid) => "k-" + pid });
  assert.ok(r2.pid);
});
