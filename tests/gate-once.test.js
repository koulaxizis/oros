// GATE-ONCE / GATE-ORDER / GATE-TRAY (Chris 2026-11-29, «Στην καρδιά του
// βυθού» A1, A2, B1): a waiting change runs on exactly one device (the
// device claims it in the box first; a second device's claim, or a claim
// of a change already done, is refused, and that device drops its copy);
// a new waiting change is offered with what waits before it, in order; a
// queued deletion on a document changed since Claude asked is asked again;
// Undo brings removed pages back even when the document changed since.
// Run: node --test tests/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("fs");
const path = require("path");
let handle, G;
const LIM = {};
test.before(async () => {
  ({ handle } = await import("../relay/core.js"));
  G = await import("../relay/gate.js");
  Object.assign(LIM, G.GATE_LIMITS);
  G.GATE_LIMITS.liveMs = 0;
});
test.afterEach(() => { Object.assign(G.GATE_LIMITS, LIM, { liveMs: 0 }); });
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

const ORIGIN = "https://useoros.online";
const BASE = "https://relay.example";
const ID = "GaTeBoX0123456789_-abc";
const TOK = "T".repeat(43);
const CB = "https://claude.ai/api/mcp/auth_callback";
const hex = (s) => crypto.createHash("sha256").update(s).digest("hex");
const b64u = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const VERIFIER = "v".repeat(50);
const CHALLENGE = b64u(crypto.createHash("sha256").update(VERIFIER).digest());

function fakeStorage() {
  const kv = new Map();
  const st = { kv, alarm: null };
  st.storage = {
    get: async (k) => (kv.has(k) ? JSON.parse(JSON.stringify(kv.get(k))) : undefined),
    put: async (k, v) => { kv.set(k, JSON.parse(JSON.stringify(v))); },
    delete: async (k) => { (Array.isArray(k) ? k : [k]).forEach((x) => kv.delete(x)); },
    list: async (o) => { const m = new Map(); kv.forEach((v, k) => { if (!o || !o.prefix || k.indexOf(o.prefix) === 0) m.set(k, v); }); return m; },
    setAlarm: async (t) => { st.alarm = t; },
    deleteAlarm: async () => { st.alarm = null; },
    deleteAll: async () => { kv.clear(); }
  };
  return st;
}
function world() {
  const boxes = new Map();
  const env = { ALLOWED_ORIGINS: ORIGIN };
  env.GATE = {
    idFromName: (n) => n,
    get(id) {
      if (!boxes.has(id)) {
        const st = fakeStorage(), socks = [];
        // The platform's ping answer time (6.01.02): a socket without pongAt has just answered one.
        const state = { storage: st.storage, getWebSockets: () => socks.filter((s) => !s.closed),
                        getWebSocketAutoResponseTimestamp: (s) => (s.pongAt === undefined ? new Date(8.64e15) : s.pongAt === null ? null : new Date(s.pongAt)) };
        boxes.set(id, { st, socks, box: new G.GateBox(state, env) });
      }
      const b = boxes.get(id);
      return { fetch: (r) => b.box.fetch(r) };
    }
  };
  return { env, boxes };
}
let ipn = 0;
function call(w, method, path, opts) {
  opts = opts || {};
  const h = Object.assign({ "CF-Connecting-IP": "10.1.0." + (++ipn % 250) }, opts.headers || {});
  if (opts.origin) h.Origin = opts.origin;
  if (opts.bearer) h.Authorization = "Bearer " + opts.bearer;
  let body = opts.body;
  if (opts.json) { body = JSON.stringify(opts.json); h["Content-Type"] = "application/json"; }
  if (opts.form) { body = new URLSearchParams(opts.form).toString(); h["Content-Type"] = "application/x-www-form-urlencoded"; }
  return handle(new Request(BASE + path, { method, headers: h, body, redirect: "manual" }), w.env, null, opts.now || 1e12);
}
const dev = (w, json, now) => call(w, "POST", "/gate/dev", { origin: ORIGIN, json: Object.assign({ id: ID }, json), now });
async function newGate(w) {
  const r = await dev(w, { act: "new", th: hex(TOK) });
  assert.equal(r.status, 200);
}
async function codeFor(w) {
  const r = await dev(w, { act: "code", tok: TOK, c: CHALLENGE, r: CB });
  assert.equal(r.status, 200);
  return ID + "." + (await r.json()).data.code;
}
async function tokens(w, now) {
  const code = await codeFor(w);
  const r = await call(w, "POST", "/gate/token", { form: { grant_type: "authorization_code", code, code_verifier: VERIFIER, redirect_uri: CB }, now });
  assert.equal(r.status, 200);
  return r.json();
}
const rpc = (w, bearer, body, now) => call(w, "POST", "/mcp", { bearer, json: body, now });


async function opened(w) {
  await newGate(w);
  const b = w.boxes.get(ID);
  const K = crypto.randomBytes(32), KS = b64u(K);
  const sock = { sent: [], closed: false, __g: { th: hex(TOK), v: 1, at: 1 }, send(x) {
    this.sent.push(x);
    const q = JSON.parse(x);
    if (q.q && q.n === "_key") setTimeout(() => b.box.webSocketMessage(sock, JSON.stringify({ r: q.q, ok: true, c: KS })), 1);
  }, close() {} };
  b.socks.push(sock);
  const t = await tokens(w);
  const obj = { type: "object", properties: {} };
  await b.st.storage.put("devtools", [{ name: "create_items", description: "c", inputSchema: obj, annotations: { readOnlyHint: false, destructiveHint: false } }]);
  const copy = { at: 1e12, lv: { todo: "write" }, hold: 0, ans: { "list_apps {}": '{"apps":["todo"]}' } };
  await b.box.webSocketMessage(sock, JSON.stringify({ snap: await G.sealText(K, JSON.stringify(copy)) }));
  sock.closed = true;                               // the socket drops (the tray host reconnecting)
  const m = await b.st.storage.get("meta"); m.seen = Date.now(); await b.st.storage.put("meta", m);
  const tc = async (name, args) => (await (await rpc(w, t.access_token, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args || {} } })).json()).result;
  return { b, K, tc, sock };
}


const TH2 = "2".repeat(64);
function devSock(b, th, extra) {
  const s = Object.assign({ sent: [], closed: false, __g: { th, v: 0, at: 1, lt: Date.now() - 200000 }, pongAt: Date.now() - 200000, send(x) { this.sent.push(x); }, close() {} }, extra || {});
  return s;
}
const msgs = (s, key) => s.sent.map((x) => JSON.parse(x)).filter((o) => o[key] !== undefined);
async function gateWithTwo() {
  const w = world();
  await newGate(w);
  const b = w.boxes.get(ID);
  const K = crypto.randomBytes(32), KS = b64u(K);
  const t = await tokens(w);
  const m = await b.st.storage.get("meta");
  m.devs = (m.devs || [{ th: hex(TOK), at: 1 }]).concat([{ th: TH2, at: 2, n: "phone" }]);
  await b.st.storage.put("meta", m);
  return { w, b, K, KS, t };
}

test("A1: the same waiting change delivered to two devices runs once: one claim passes, the other is refused", async () => {
  const { b, K } = await gateWithTwo();
  const pc = devSock(b, hex(TOK)), phone = devSock(b, TH2);
  b.socks.push(pc, phone);
  const qid = "TiG334fktE6pdI6E";
  await b.st.storage.put("q:" + qid, { c: await G.sealText(K, JSON.stringify({ n: "edit_in_app", a: { app: "layout" }, t: 1 })), t: 1, s: 1, hd: 1 });
  // both took it (the tray host ran it; the window held it for its screen)
  await b.box.webSocketMessage(pc, JSON.stringify({ clm: qid }));
  await b.box.webSocketMessage(phone, JSON.stringify({ clm: qid }));
  assert.deepEqual(msgs(pc, "clmr").map((o) => o.ok), [1]);
  assert.deepEqual(msgs(phone, "clmr").map((o) => [o.ok, o.why]), [[0, "elsewhere"]]);
  // the one that ran it says so: the row goes; a late claim (45 minutes later) is refused as gone
  await b.box.webSocketMessage(pc, JSON.stringify({ cqa: [qid] }));
  assert.equal(await b.st.storage.get("q:" + qid), undefined);
  await b.box.webSocketMessage(phone, JSON.stringify({ clm: qid }));
  assert.deepEqual(msgs(phone, "clmr").slice(-1).map((o) => [o.ok, o.why]), [[0, "gone"]]);
  // the same device may claim again (a reconnect after a break); another one may after claimMs
  await b.st.storage.put("q:x" + qid.slice(1), { c: "c", t: 2, s: 2 });
  await b.box.webSocketMessage(pc, JSON.stringify({ clm: "x" + qid.slice(1) }));
  await b.box.webSocketMessage(pc, JSON.stringify({ clm: "x" + qid.slice(1) }));
  assert.deepEqual(msgs(pc, "clmr").slice(-2).map((o) => o.ok), [1, 1]);
  G.GATE_LIMITS.claimMs = 0;
  await b.box.webSocketMessage(phone, JSON.stringify({ clm: "x" + qid.slice(1) }));
  assert.equal(msgs(phone, "clmr").slice(-1)[0].ok, 1, "a claim that was never finished frees itself");
});

test("A1: a claim given back (held there, nobody answered) lets the device on screen take it; claimed rows are not offered to others", async () => {
  const { b } = await gateWithTwo();
  const pc = devSock(b, hex(TOK)), phone = devSock(b, TH2);
  b.socks.push(pc, phone);
  const id = "AAAAAAAAAAAAAAAA";
  await b.st.storage.put("q:" + id, { c: "c", t: 1, s: 1 });
  await b.box.webSocketMessage(pc, JSON.stringify({ clm: id }));
  const row = await b.st.storage.get("q:" + id);
  assert.equal(row.cl, hex(TOK));
  const q = new Map([["q:" + id, row]]);
  assert.equal(G.queueFor(q, Date.now(), 0, TH2).length, 0, "not offered to the phone while the PC has it");
  assert.equal(G.queueFor(q, Date.now(), 0, hex(TOK)).length, 1);
  await b.box.webSocketMessage(phone, JSON.stringify({ clm: id, rel: 1 }));
  assert.equal((await b.st.storage.get("q:" + id)).cl, hex(TOK), "only the device that holds it gives it back");
  await b.box.webSocketMessage(pc, JSON.stringify({ clm: id, rel: 1 }));
  assert.equal((await b.st.storage.get("q:" + id)).cl, undefined);
  await b.box.webSocketMessage(phone, JSON.stringify({ clm: id }));
  assert.equal(msgs(phone, "clmr").slice(-1)[0].ok, 1);
  // a device outside the gate cannot claim
  const stranger = devSock(b, "9".repeat(64));
  await b.box.webSocketMessage(stranger, JSON.stringify({ clm: id }));
  assert.equal(msgs(stranger, "clmr").length, 0);
});

test("A1 device: it claims right before it runs, drops its copy on no, keeps it on no answer, gives a held claim back", () => {
  const gate = read("gate/gate.js");
  assert.match(gate, /function claimQ\(sock, id\)/);
  assert.match(gate, /if \(!hiCl\) return Promise\.resolve\("ok"\);/, "an older box is not asked");
  assert.match(gate, /if \(cl === "no"\) \{ delete cqHeld\[it\.id\]; delete cqBusy\[it\.id\]; throw CLAIMED; \}/);
  assert.match(gate, /if \(cl !== "ok"\) \{ ranDrop\(it\.id\); throw KEEP; \}/);
  assert.match(gate, /return claimQ\(sock, it\.id\)\.then\(function \(cl\) \{[\s\S]{0,900}return run\(x\.n, x\.a, \{ at: at, q: 1 \}\);/);
  assert.match(gate, /sock\.send\(JSON\.stringify\(\{ clm: it\.id, rel: 1 \}\)\)/);
  assert.match(gate, /else if \(e === CLAIMED\) ranDrop\(it\.id\);/);
  assert.match(read("relay/gate.js"), /server\.send\(JSON\.stringify\(\{ hi: now, cl: 1 \}\)\)/);
});

test("A1: a timed-out call is held for the device that got it (it may still run it)", () => {
  const src = read("relay/gate.js");
  assert.match(src, /lr\.cl = lth; lr\.clt = Date\.now\(\);/);
  assert.match(src, /if \(row && row\.cl === attOf\(ws\)\.th\) \{ delete row\.cl; delete row\.clt;/, "a late (never started) answer gives it back");
});

test("A1: a queued removal on a document changed since Claude asked is asked again on the device", () => {
  const as = read("assistant/assistant.js");
  assert.match(as, /function editRemoves\(s\)/);
  assert.match(as, /s\.op === "framemod" && s\.del === true/);
  assert.match(as, /s\.op === "symbol" && s\.act === "delete"/);
  assert.match(as, /var stale = !own && removes && nDel > 0 && gateAt \? editStale\(p, gateAt\) : \[\];/);
  assert.match(as, /\(nDel > 5 \|\| stale\.length( \|\| delDocs)?\)/);
  const gate = read("gate/gate.js");
  assert.match(gate, /if \(!stale\.length && (!\(isObj\(opt\) && opt\.docs\) && )?preYes && n <= preYes\)/, "an earlier yes does not cover it");
  for (const f of ["translations.js", "i18n/de/shell.js"]) assert.match(read(f), /"gate\.del\.stale":/);
});

test("A2: a new waiting change is offered with what waits before it, in the order Claude asked", async () => {
  const { b, K, w } = await gateWithTwo();
  const pc = devSock(b, hex(TOK), { __g: { th: hex(TOK), v: 1, at: 3, ver: 99000 } });
  pc.pongAt = undefined; pc.__g.lt = Date.now();
  // the PC is asleep: no live call goes to it, the changes wait and are offered to it
  pc.pongAt = Date.now() - 200000; pc.__g.lt = Date.now() - 200000;
  b.socks.push(pc);
  const copy = { at: 1e12, lv: { files: "write", todo: "write" }, hold: 0, ans: {} };
  const kSock = devSock(b, hex(TOK), { send(x) { this.sent.push(x); const q = JSON.parse(x); if (q.q && q.n === "_key") setTimeout(() => b.box.webSocketMessage(kSock, JSON.stringify({ r: q.q, ok: true, c: b64u(K) })), 1); } });
  const obj = { type: "object", properties: {} };
  await b.st.storage.put("devtools", [{ name: "create_items", description: "c", inputSchema: obj, annotations: { readOnlyHint: false, destructiveHint: false } }]);
  b.socks.push(kSock); kSock.pongAt = undefined; kSock.__g.lt = Date.now();
  const t2 = await tokens(w);                       // a link made with the device there: its key wrap
  await b.box.webSocketMessage(kSock, JSON.stringify({ snap: await G.sealText(K, JSON.stringify(copy)) }));
  kSock.closed = true;
  const tc = async (name, args) => (await (await rpc(w, t2.access_token, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args || {} } })).json()).result;
  const cid = (r) => (r.content[0].text.match(/"change_id":"([A-Za-z0-9_-]{16})"/) || [])[1];
  const x1 = await tc("create_items", { app: "todo", items: [{ title: "first" }] });
  const r1 = { change_id: cid(x1) };
  const r2 = { change_id: cid(await tc("create_items", { app: "todo", items: [{ title: "second" }] })) };
  assert.ok(r1.change_id && r2.change_id);
  const offers = msgs(pc, "cq").map((o) => o.cq.map((x) => x.id));
  assert.deepEqual(offers[offers.length - 1], [r1.change_id, r2.change_id], "the second comes after the first, in one batch");
  // the device runs one batch after the other
  const gate = read("gate/gate.js");
  assert.match(gate, /qRun = qRun\.then\(function \(\) \{/);
  assert.match(gate, /function applyQueueNow\(sock, text, hasFin, fin\)/);
});

test("B1: with orOS in the tray Layout's work says it runs there and its result is awaited", () => {
  assert.equal(JSON.parse(G.trayRan('{"ok":1}', 4200)).ran_in, "the tray, in about 4 s");
  assert.match(G.trayRan("done", 900), /^Ran in orOS in the tray, in about 1 s\. done$/);
  const src = read("relay/gate.js");
  assert.match(src, /const tray = this\.sockets\(\)\.some\(\(s\) => attOf\(s\)\.b\);/);
  assert.match(src, /tray \? TRAY_NOTE : "orOS is open but not on screen\. " \+ SCREEN_NOTE/);
  assert.doesNotMatch(src.match(/const TRAY_NOTE = "[^"]*"/)[0], /nobody sees|closed/);
});
