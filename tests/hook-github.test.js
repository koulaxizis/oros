// B6 (automations survey; Mail thread OK 2026-12-25): GitHub-signed
// incoming webhooks. The relay keeps the exact text, the signature and
// the event; the device checks the HMAC with its own secret.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const nodeCrypto = require("crypto");
const D = require("../automations/hookin.js");
let handle, K;
test.before(async () => {
  ({ handle } = await import("../relay/core.js"));
  K = await import("../relay/hook.js");
});

const ORIGIN = "https://useoros.online";
const b64u = (u) => Buffer.from(u).toString("base64url");

function fakeStorage() {
  const st = { meta: new Map(), items: new Map(), seq: 0, alarm: null, wiped: 0, tables: new Set(), writes: 0 };
  const res = (a) => ({ toArray: () => a });
  st.sql = {
    exec(q, ...v) {
      if (q.startsWith("SELECT name FROM sqlite_master")) return res(st.tables.has("meta") ? [{ name: "meta" }] : []);
      st.writes += /^(CREATE|INSERT|DELETE)/.test(q) ? 1 : 0;
      if (q.startsWith("CREATE")) { st.tables.add(/TABLE IF NOT EXISTS (\w+)/.exec(q)[1]); return res([]); }
      const tb = /(?:FROM|INTO) (\w+)/.exec(q);
      if (tb && !st.tables.has(tb[1])) throw new Error("no such table: " + tb[1]);
      if (q.startsWith("SELECT v FROM meta")) return res(st.meta.has("box") ? [{ v: st.meta.get("box") }] : []);
      if (q.startsWith("INSERT OR REPLACE INTO meta")) { st.meta.set("box", v[0]); return res([]); }
      if (q === "DELETE FROM items") { st.items.clear(); return res([]); }
      if (q.startsWith("INSERT INTO items")) { const i = ++st.seq; st.items.set(i, { i, at: v[0], ct: v[1] }); return res([]); }
      if (q.startsWith("SELECT COUNT")) { let b = 0; st.items.forEach((x) => { b += x.ct.length; }); return res([{ n: st.items.size, b }]); }
      if (q.startsWith("SELECT i, at, ct")) return res(Array.from(st.items.values()).sort((a, b) => a.i - b.i).slice(0, v[0]).map((x) => Object.assign({}, x)));
      if (q.startsWith("DELETE FROM items WHERE")) { st.items.delete(v[0]); return res([]); }
      throw new Error("unknown SQL " + q);
    }
  };
  st.storage = {
    sql: st.sql,
    setAlarm(t) { st.alarm = t; st.writes++; },
    deleteAlarm() { st.alarm = null; },
    deleteAll() { st.meta.clear(); st.items.clear(); st.tables.clear(); st.seq = 0; st.wiped++; },
    transactionSync(fn) { return fn(); }
  };
  return st;
}
function world() {
  const boxes = new Map(), env = { ALLOWED_ORIGINS: ORIGIN };
  env.HOOK = {
    idFromName: (n) => n,
    get(id) {
      if (!boxes.has(id)) { const st = fakeStorage(); boxes.set(id, { st, box: new K.HookBox({ storage: st.storage }, env) }); }
      const b = boxes.get(id);
      return { fetch: (u, o) => b.box.fetch(new Request(u, o)) };
    }
  };
  return { env, boxes };
}
async function device() {
  const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const d = { id: b64u(crypto.getRandomValues(new Uint8Array(16))), tok: b64u(crypto.getRandomValues(new Uint8Array(32))),
              sec: b64u(crypto.getRandomValues(new Uint8Array(32))), kp, pub, auth };
  d.wh = await D.sha256hex(d.sec);
  return d;
}
let ipN = 0;
function op(w, body, now) {
  return handle(new Request("https://relay/v1", { method: "POST", headers: { Origin: ORIGIN, "CF-Connecting-IP": "10.0.0." + (++ipN % 250) },
    body: JSON.stringify(Object.assign({ op: "hook" }, body)) }), w.env, null, now).then(async (r) => ({ status: r.status, j: await r.json() }));
}
function post(w, d, body, now, opts) {
  opts = opts || {};
  const url = "https://relay/wh/" + d.id + "." + (opts.sec || d.sec);
  return handle(new Request(url, { method: opts.method || "POST", headers: { "CF-Connecting-IP": opts.ip || "192.0.2." + (++ipN % 250) },
    body: opts.method === "GET" ? undefined : (typeof body === "string" ? body : JSON.stringify(body)) }), w.env, null, now);
}
async function start(w, d, now) {
  return op(w, { act: "new", id: d.id, tok: d.tok, wh: d.wh, key: b64u(d.pub), auth: b64u(d.auth) }, now);
}


function signed(w, d, raw, now, sig, ev) {
  const h = { "CF-Connecting-IP": "198.51.100." + (++ipN % 250), "X-Hub-Signature-256": sig };
  if (ev !== undefined) h["X-GitHub-Event"] = ev;
  h["X-Other"] = "dropped";
  return handle(new Request("https://relay/wh/" + d.id + "." + d.sec, { method: "POST", headers: h, body: raw }), w.env, null, now);
}
const SECRET = "a".repeat(64);
const mac = (raw, k = SECRET) => "sha256=" + nodeCrypto.createHmac("sha256", k).update(Buffer.from(raw, "utf8")).digest("hex");

test("a signed 30 KB post is kept exactly as sent, with its signature and event", async () => {
  const w = world(), d = await device(), T = 1.8e12;
  await start(w, d, T);
  // GitHub's own spacing and key order, plus text the relay must not touch
  const raw = '{ "action":"published",  "release": {"name":"NULL JSFX 2.4 \\u00e9 «Έκδοση»","tag_name":"v2.4"},\n "repository":{"full_name":"koulaxizis/null-jsfx"}, "pad":"' + "x".repeat(30000) + '"}';
  const r = await signed(w, d, raw, T + 1, mac(raw), "release");
  assert.equal(r.status, 202);
  const p = await op(w, { act: "pull", id: d.id, tok: d.tok }, T + 2);
  const o = JSON.parse(await D.decrypt(p.j.data.items[0].ct, d.kp.privateKey, d.pub, d.auth));
  assert.equal(o.raw, raw, "the exact text");
  assert.deepEqual(Object.keys(o).sort(), ["gh", "raw"]);
  assert.deepEqual(o.gh, { sig: mac(raw), ev: "release" }, "no other header");
  const g = await D.ghItem(o, SECRET);
  assert.equal(g.text, "GitHub release \u00b7 koulaxizis/null-jsfx \u00b7 published \u00b7 NULL JSFX 2.4 \u00e9 «Έκδοση»");
  assert.equal(await D.ghItem(o, "b".repeat(64)), null, "another secret: dropped");
  assert.equal(await D.ghItem(Object.assign({}, o, { raw: raw + " " }), SECRET), null, "a changed body: dropped");
  assert.equal(await D.ghItem(o, ""), null, "no secret on this device: dropped");
});

test("the bigger limit needs a well-formed signature; anything else stays at 4 KB", async () => {
  const w = world(), d = await device(), T = 1.8e12;
  await start(w, d, T);
  const big = JSON.stringify({ t: "x".repeat(30000) });
  assert.equal((await post(w, d, big, T)).status, 413, "no header");
  assert.equal((await signed(w, d, big, T, "sha256=XYZ")).status, 413, "a bad signature format is a plain post");
  assert.equal((await signed(w, d, big, T, "sha1=" + "0".repeat(40))).status, 413);
  assert.equal((await signed(w, d, "x".repeat(33 * 1024), T, mac("x"))).status, 413, "over 32 KB");
  assert.equal((await signed(w, d, "not json at all", T, mac("not json at all"), "Bad Event!")).status, 202, "kept as text, never parsed");
  const p = await op(w, { act: "pull", id: d.id, tok: d.tok }, T + 1);
  const o = JSON.parse(await D.decrypt(p.j.data.items[0].ct, d.kp.privateKey, d.pub, d.auth));
  assert.equal(o.gh.ev, "", "an odd event name is not kept");
  assert.equal((await D.ghItem(o, SECRET)).text, "GitHub event");
  // a plain small post is still re-serialised as before
  await post(w, d, '{ "text" : "hi" }', T + 2);
  const p2 = await op(w, { act: "pull", id: d.id, tok: d.tok }, T + 3);
  assert.equal(await D.decrypt(p2.j.data.items[1].ct, d.kp.privateKey, d.pub, d.auth), '{"text":"hi"}');
});

test("signed posts count toward the queue's bytes", async () => {
  const w = world(), d = await device(), T = 1.8e12;
  await start(w, d, T);
  const raw = JSON.stringify({ pad: "y".repeat(30000) });
  let n = 0, last = 0;
  for (let i = 0; i < 12; i++) { last = (await signed(w, d, raw, T + i, mac(raw), "push")).status; if (last === 202) n++; else break; }
  assert.equal(last, 429);
  assert.ok(n >= 3 && n <= 8, "a few, then full: " + n);
});

test("ghText names the event, repository, action and what it is about", () => {
  assert.equal(D.ghText("push", { ref: "refs/heads/main", repository: { full_name: "a/b" } }), "GitHub push \u00b7 a/b \u00b7 main");
  assert.equal(D.ghText("workflow_run", { action: "completed", workflow_run: { name: "CI", conclusion: "failure" }, repository: { full_name: "a/b" } }),
    "GitHub workflow_run \u00b7 a/b \u00b7 completed \u00b7 CI failure");
  assert.equal(D.ghText("", null), "GitHub event");
});

test("the device keeps its GitHub secret local and the editor offers it", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  const h = read("automations/hookin.js");
  assert.match(h, /return ghItem\(o, s\.gh\)/);
  assert.match(h, /ghNew: function/);
  assert.doesNotMatch(h, /relay\(\{[^}]*gh/, "the secret never goes to the relay");
  const app = read("automations/app.js");
  assert.ok((app.match(/"wh\.ghCopied": /g) || []).length === 2, "EN + EL");
  assert.match(read("automations/index.html"), /id="wh-gh"/);
});
