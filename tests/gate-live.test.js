// GATE-LIVE / GATE-NOW / GATE-DUP / GATE-LINK (Chris 2026-11-29, "orOS is
// closed" while the tray host ran): a gate an orOS reached in the last
// minute waits for it (up to liveWaitMs) instead of answering "closed"; a
// change queued meanwhile is offered to every open socket at once and its
// result is awaited; the device acknowledges a duplicate with the outcome
// it stored; files_link and thumbs' PNG pages read live through the open
// device (__flink). The Durable Object's storage and sockets are stand-ins.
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
});
test.afterEach(() => { Object.assign(G.GATE_LIMITS, LIM); });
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

test("helpers: seen in the last minute, a queued id, the wording, a result row", () => {
  G.GATE_LIMITS.liveMs = 60000;
  const now = 1e12;
  assert.equal(G.liveSoon({ seen: now - 59000 }, now), true);
  assert.equal(G.liveSoon({ seen: now - 61000 }, now), false);
  assert.equal(G.liveSoon(null, now), false);
  assert.equal(G.queuedId('{"queued":true,"change_id":"AAAAAAAAAAAAAAAA"}'), "AAAAAAAAAAAAAAAA");
  assert.equal(G.queuedId('{"queued":true,"change_id":"../x"}'), "");
  assert.equal(G.queuedId("not json"), "");
  const s = JSON.parse(G.soonQueued('{"queued":true,"change_id":"AAAAAAAAAAAAAAAA","note":"orOS is closed"}'));
  assert.equal(s.note, G.SOON_QUEUED);
  assert.doesNotMatch(G.SOON_QUEUED + G.SOON_READ, /closed/, "never says closed");
  assert.equal(G.soonQueued("plain"), "plain");
  assert.equal(G.liveResult(null, null), null);
  assert.equal(G.liveResult({ t: 1 }, null), null, "no outcome yet");
  assert.deepEqual(G.liveResult({ t: 1 }, { how: "applied", c: '{"board":"b7"}' }), { ok: true, c: '{"board":"b7"}' });
  const ref = G.liveResult({ t: 1 }, { how: "refused", c: "No such board." });
  assert.equal(ref.ok, false); assert.match(ref.c, /No such board\./);
  assert.equal(G.liveResult({ t: 1, ok: 1 }, null).ok, true);
  assert.equal(G.liveResult({ t: 1, ok: 0 }, null).ok, false);
});

test("a read waits for the device that reached the gate a moment ago, and its answer comes back", async () => {
  const w = world();
  const { b, tc } = await opened(w);
  G.GATE_LIMITS.liveMs = 60000; G.GATE_LIMITS.liveWaitMs = 3000;
  const back = { sent: [], closed: false, __g: { th: hex(TOK), v: 1, at: 1 }, send(x) {
    this.sent.push(x);
    const q = JSON.parse(x);
    if (q.q && q.n === "list_apps") setTimeout(() => b.box.webSocketMessage(back, JSON.stringify({ r: q.q, ok: true, c: '{"apps":["live"]}' })), 1);
  }, close() {} };
  setTimeout(() => b.socks.push(back), 400);        // it reconnects within the wait
  const t0 = Date.now();
  const r = await tc("list_apps");
  assert.equal(r.isError, false);
  assert.equal(r.content[0].text, '{"apps":["live"]}', "the live answer, not the copy");
  assert.ok(Date.now() - t0 >= 350 && Date.now() - t0 < 3000);
});

test("no device within the wait: a read says it is reconnecting (not closed), a change is queued for it", async () => {
  const w = world();
  const { tc } = await opened(w);
  G.GATE_LIMITS.liveMs = 60000; G.GATE_LIMITS.liveWaitMs = 300; G.GATE_LIMITS.liveResMs = 400;
  let r = await tc("list_apps");
  assert.doesNotMatch(r.content[0].text, /orOS is closed/);
  assert.match(r.content[0].text, /reached this gate a moment ago/);
  r = await tc("create_items", { app: "todo", items: [{ title: "x" }] });
  const o = JSON.parse(r.content[0].text);
  assert.equal(o.queued, true);
  assert.equal(o.note.indexOf(G.SOON_QUEUED), 0);
  // a minute later with nobody back: closed as before
  G.GATE_LIMITS.liveMs = 0;
  r = await tc("list_apps");
  assert.match(r.content[0].text, /orOS is closed/);
});

test("a change queued while the device reconnects is offered at once, and its result is the answer", async () => {
  const w = world();
  const { b, K, tc } = await opened(w);
  G.GATE_LIMITS.liveMs = 60000; G.GATE_LIMITS.liveWaitMs = 200; G.GATE_LIMITS.liveResMs = 4000;
  const back = { sent: [], closed: false, __g: { th: hex(TOK), v: 1, at: 1 }, pongAt: Date.now() - 200000, send(x) {
    this.sent.push(x);
    const q = JSON.parse(x);
    if (!Array.isArray(q.cq)) return;
    // the device runs it and says how it went (cqa + sealed cqr)
    setTimeout(async () => {
      const cqr = {};
      for (const it of q.cq) cqr[it.id] = await G.sealText(K, JSON.stringify({ how: "applied", c: '{"made":1}' }));
      await b.box.webSocketMessage(back, JSON.stringify({ cqa: q.cq.map((it) => it.id), cqr }));
    }, 5);
  }, close() {} };
  back.__g.lt = Date.now() - 200000;               // open but asleep: it gets no call, only the offer
  back.__g.ver = 99000;
  const other = { sent: [], closed: false, __g: { th: "x".repeat(64), v: 0, at: 2, ver: 90000, lt: Date.now() - 200000 }, pongAt: Date.now() - 200000, send(x) { this.sent.push(x); }, close() {} };
  b.socks.push(back, other);
  const r = await tc("create_items", { app: "todo", items: [{ title: "x" }] });
  assert.equal(r.isError, false);
  assert.equal(r.content[0].text, '{"made":1}', "the device's own result");
  assert.equal(back.sent.filter((x) => JSON.parse(x).cq).length, 1, "offered once (GATE-NOW)");
  assert.equal(other.sent.filter((x) => JSON.parse(x).cq).length, 0, "to one device only: the newest version first");
  assert.equal((await b.st.storage.list({ prefix: "q:" })).size, 0);
});

test("GATE-DUP: an outcome that arrives after the acknowledgement fills in the result", async () => {
  const src = read("relay/gate.js");
  assert.match(src, /keepResults/);
  const gate = read("gate/gate.js");
  // the device: busy first, a duplicate acknowledged with the outcome it stored, and the outcome kept
  assert.match(gate, /function ranSet\(/);
  assert.match(gate, /function ranOut\(/);
  assert.ok(gate.indexOf("cqBusy") > 0);
  assert.match(gate, /ranSet\(it\.id, /);
  const GD = require("../gate/gate.js");
  assert.equal(GD.qOutcome({ ok: false, c: "y".repeat(7000) }).c.length, 6000);
});

test("GATE-EDITPACK and GATE-NOW on the device: the edit pack goes into the copy before the index; the tray host keeps the tick", () => {
  const gate = read("gate/gate.js");
  const s = gate.slice(gate.indexOf("function sendCopy"));
  const ep = s.indexOf("return F.editPack();"), ix = s.indexOf("return F.index(ok);");
  assert.ok(ep > 0 && ix > 0 && ep < ix, "editPack before index");
  assert.doesNotMatch(gate, /!HOST\.bg && [^\n]*pingStart|pingStart[^\n]*!HOST\.bg/);
});

test("GATE-LINK: a live entry is checked; thumbs' PNG pages get links", () => {
  const h = "a".repeat(64), u = "https://dl.dropboxusercontent.com/scl/fi/abc/x?rlkey=k1";
  const good = { p: "/internal/Claude/Βυθός/p1.png", s: 10, h, c: [u] };
  assert.equal(G.flinkEntry(JSON.stringify(good), "Claude/Βυθός/p1.png").p, "/internal/Claude/Βυθός/p1.png");
  assert.equal(G.flinkEntry(JSON.stringify(good), "Claude/other.png"), null, "only the file asked for");
  assert.equal(G.flinkEntry(JSON.stringify(Object.assign({}, good, { c: ["https://evil.example/x"] })), good.p), null);
  assert.equal(G.flinkEntry(JSON.stringify(Object.assign({}, good, { s: 2 * 1048576 + 1 })), good.p), null, "piece count = ceil(s / 1 MiB)");
  assert.equal(G.flinkEntry(JSON.stringify(Object.assign({}, good, { s: G.FLINK_BYTES + 1, c: [] })), good.p), null);
  assert.equal(G.flinkEntry("nope", good.p), null);
  const c = JSON.stringify({ saved_files: ["/internal/Claude/B/p1.png", "/internal/Claude/B/p2.png", "/internal/Claude/B/a.pdf", "/elsewhere/x.png"] });
  const args = { app: "layout", steps: [{ op: "thumbs" }] };
  assert.deepEqual(G.thumbPaths("edit_in_app", args, c), ["/internal/Claude/B/p1.png", "/internal/Claude/B/p2.png"]);
  assert.deepEqual(G.thumbPaths("edit_in_app", { app: "layout", steps: [{ op: "text" }] }, c), []);
  assert.deepEqual(G.thumbPaths("files_read", args, c), []);
  const many = JSON.stringify({ saved_files: Array.from({ length: 9 }, (_, i) => "/internal/Claude/B/p" + i + ".png") });
  assert.equal(G.thumbPaths("edit_in_app", args, many).length, G.GATE_LIMITS.thumbLinks);
  // wiring: files_link reads live; the device makes the entry (__flink) and is never counted as a queued call
  const src = read("relay/gate.js"), gate = read("gate/gate.js");
  assert.match(src, /ask\("__flink"/);
  assert.match(src, /o\.links = links;/);
  assert.match(gate, /__flink/);
  assert.match(gate, /function fileLinkNow\(/);
});

test("GATE-LINK never asks the device for Mail's, Passwords' or the Assistant's files", async () => {
  const w = world();
  const { b, K } = await opened(w);
  const asked = [];
  const live = { sent: [], closed: false, __g: { th: hex(TOK), v: 1, at: 3 }, send(x) { const q = JSON.parse(x); if (q.q) { asked.push(q.n); setTimeout(() => b.box.webSocketMessage(live, JSON.stringify({ r: q.q, ok: false, c: "no" })), 1); } }, close() {} };
  b.socks.push(live);
  for (const pa of ["Mail/a.png", "/internal/Passwords/v.png", "assistant/x.png"]) {
    const r = await b.box.fileLink({ path: pa }, K, ID, "https://relay.example", Date.now(), true, null);
    assert.equal(r.ok, false, pa);
  }
  assert.deepEqual(asked.filter((n) => n === "__flink"), []);
  await b.box.fileLink({ path: "Claude/B/p1.png" }, K, ID, "https://relay.example", Date.now(), true, null);
  assert.deepEqual(asked.filter((n) => n === "__flink"), ["__flink"], "Claude's folders do");
});

test("GATE-LINK: a live link keeps its entry sealed with K in the lk: row", async () => {
  const w = world();
  const { b, K } = await opened(w);
  const ent = { p: "/internal/Claude/B/p1.png", s: 10, h: "b".repeat(64), c: ["https://dl.dropboxusercontent.com/scl/fi/abc/p?rlkey=k1"] };
  const live = { sent: [], closed: false, __g: { th: hex(TOK), v: 1, at: 3 }, send(x) { const q = JSON.parse(x); if (q.q && q.n === "__flink") setTimeout(() => b.box.webSocketMessage(live, JSON.stringify({ r: q.q, ok: true, c: JSON.stringify(ent) })), 1); }, close() {} };
  b.socks.push(live);
  const r = await b.box.fileLink({ path: "Claude/B/p1.png" }, K, ID, "https://relay.example", Date.now(), true, null);
  assert.equal(r.ok, true, r.c);
  assert.match(JSON.parse(r.c).url, /^https:\/\/relay\.example\/gate\/f\//);
  const rows = [...(await b.st.storage.list({ prefix: "lk:" })).values()];
  assert.equal(rows.length, 1);
  assert.equal(typeof rows[0].e, "string");
  assert.ok(rows[0].e.indexOf("dropboxusercontent") < 0, "the piece links are not in plain text");
  assert.equal(G.flinkEntry(await G.openText(K, rows[0].e), ent.p).h, ent.h);
});

// GATE-PIPE (Chris 2026-12-05, card «Σύνδεσμος από το relay»): when Dropbox
// can't share a file (a device signed in without the sharing permission),
// files_link makes a link whose file the open device sends when it is
// fetched, in binary frames over the gate's socket; the relay keeps nothing.
test("GATE-PIPE: Dropbox refuses → a relay link; the download streams the device's bytes once", async () => {
  const w = world();
  const { b, K } = await opened(w);
  b.socks[0].closed = true;                              // only the device below answers
  const data = crypto.randomBytes(700 * 1024), v = hex(data).slice(0, 16), asked = [];
  const live = { sent: [], closed: false, __g: { th: hex(TOK), v: 1, at: 3 }, send(x) {
    if (typeof x !== "string") return;
    const q = JSON.parse(x);
    if (!q.q) return;
    asked.push(q.n);
    const ans = (o) => setTimeout(() => b.box.webSocketMessage(live, JSON.stringify(Object.assign({ r: q.q }, o))), 1);
    if (q.n === "__flink") ans({ ok: false, c: "This orOS could not make the link for \"Claude/B/p1.png\": Dropbox needs one more permission to share files." });
    if (q.n === "__fpre") ans({ ok: true, c: JSON.stringify({ p: "/internal/Claude/B/p1.png", s: data.length, v }) });
    if (q.n === "__fpipe") {
      assert.deepEqual(q.a, { path: "/internal/Claude/B/p1.png", v });
      setTimeout(async () => {
        const head = Buffer.from(q.q);
        await b.box.webSocketMessage({ closed: false }, Buffer.concat([head, Buffer.from("intruder")]).buffer);   // another socket's frame: ignored
        for (let o = 0; o < data.length; o += 256 * 1024) {
          const part = Buffer.concat([head, data.subarray(o, o + 256 * 1024)]);
          await b.box.webSocketMessage(live, part.buffer.slice(part.byteOffset, part.byteOffset + part.length));
        }
        await b.box.webSocketMessage(live, JSON.stringify({ r: q.q, ok: true, end: 1, s: data.length }));
      }, 1);
    }
  }, close() {} };
  b.socks.push(live);
  const r = await b.box.fileLink({ path: "Claude/B/p1.png" }, K, ID, "https://relay.example", Date.now(), true, null);
  assert.equal(r.ok, true, r.c);
  const o = JSON.parse(r.c);
  assert.equal(o.size, data.length);
  assert.match(o.note, /comes straight from it through orOS Gate \(not through Dropbox\)/);
  const rows = [...(await b.st.storage.list({ prefix: "lk:" })).values()];
  assert.deepEqual(rows[0].pipe, { s: data.length, v });
  assert.equal(rows[0].e, undefined, "nothing of the file is kept");
  const sec = o.url.split("/").pop();
  const res = await b.box.fileDownload(sec, Date.now());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Length"), String(data.length));
  assert.ok(Buffer.from(await res.arrayBuffer()).equals(data), "the exact bytes");
  assert.deepEqual(asked, ["__flink", "__fpre", "__fpipe"]);
  assert.equal((await b.box.fileDownload(sec, Date.now())).status, 410, "one use");
  assert.equal(b.box.pipes.size, 0);
});

test("GATE-PIPE: a device refusal or too many bytes stops the download; a closed orOS answers 503", async () => {
  const w = world();
  const { b, K } = await opened(w);
  b.socks[0].closed = true;
  let mode = "refuse";
  const live = { sent: [], closed: false, __g: { th: hex(TOK), v: 1, at: 3 }, send(x) {
    const q = JSON.parse(x);
    if (!q.q) return;
    const ans = (o) => setTimeout(() => b.box.webSocketMessage(live, JSON.stringify(Object.assign({ r: q.q }, o))), 1);
    if (q.n === "__flink") ans({ ok: false, c: "Dropbox did not take the file" });
    if (q.n === "__fpre") ans({ ok: true, c: JSON.stringify({ p: "/internal/Claude/B/p1.png", s: 4, v: "0123456789abcdef" }) });
    if (q.n === "__fpipe") setTimeout(async () => {
      if (mode === "refuse") return b.box.webSocketMessage(live, JSON.stringify({ r: q.q, ok: false, c: "The file changed after the link was made; make a new link." }));
      const part = Buffer.concat([Buffer.from(q.q), Buffer.from("12345")]);
      await b.box.webSocketMessage(live, part.buffer.slice(part.byteOffset, part.byteOffset + part.length));
    }, 1);
  }, close() {} };
  b.socks.push(live);
  const link = async () => JSON.parse((await b.box.fileLink({ path: "Claude/B/p1.png" }, K, ID, "https://relay.example", Date.now(), true, null)).c).url.split("/").pop();
  // GATE-FIRST: a refusal before any byte is a plain answer, not a 200 whose body breaks
  mode = "refuse";
  const rs = await b.box.fileDownload(await link(), Date.now());
  assert.equal(rs.status, 409);
  assert.match(await rs.text(), /The file changed after the link was made/);
  assert.equal(b.box.pipes.size, 0, "refuse");
  mode = "long";
  const rl = await b.box.fileDownload(await link(), Date.now());
  assert.equal(rl.status, 502, "more bytes than promised in the first frame");
  assert.equal(b.box.pipes.size, 0, "long");
  const sec = await link();
  live.closed = true;
  const r503 = await b.box.fileDownload(sec, Date.now());
  assert.equal(r503.status, 503);
  assert.match(await r503.text(), /this link still works/);
  // nothing was sent: the link was not used up
  live.closed = false;
  mode = "refuse";
  assert.equal((await b.box.fileDownload(sec, Date.now())).status, 409, "the same link is tried again");
  assert.equal((await b.box.fileDownload(sec, Date.now())).status, 410, "a refusal uses it up");
  // the device's own refusal (outside Claude's folders, too big) is the answer
  live.closed = false;
  live.send = function (x) { const q = JSON.parse(x); if (q.q) setTimeout(() => b.box.webSocketMessage(live, JSON.stringify({ r: q.q, ok: false, c: q.n === "__fpre" ? "\"Claude/B/big.mov\" is over 20 MB; a link from orOS Gate can't carry it." : "Dropbox did not take the file" })), 1); };
  const r = await b.box.fileLink({ path: "Claude/B/big.mov" }, K, ID, "https://relay.example", Date.now(), true, null);
  assert.equal(r.ok, false);
  assert.match(r.c, /over 20 MB/);
  assert.equal(G.pipeEntry(JSON.stringify({ p: "/internal/Claude/B/x.png", s: 21 * 1048576, v: "0123456789abcdef" }), "Claude/B/x.png"), null);
  assert.equal(G.pipeEntry(JSON.stringify({ p: "/internal/Claude/B/y.png", s: 4, v: "0123456789abcdef" }), "Claude/B/x.png"), null, "only the asked path");
});

// GATE-FIRST (relay check 2027-01: all 12 GateBox exceptions of December
// were downloads whose body broke after the 200, 7 of them a device gone
// quiet mid-stream, 5 of them before any byte): the 200 waits for the first
// frame; a device that never starts is a 504 and the link still works; once
// bytes went out, a stall still breaks the body (a cut file must not look whole).
test("GATE-FIRST: no first frame in time → 504 and the link works again; a stall after bytes still breaks the body", async () => {
  const w = world();
  const { b, K } = await opened(w);
  b.socks[0].closed = true;
  const was = { f: G.GATE_LIMITS.pipeFirstMs, i: G.GATE_LIMITS.pipeIdleMs };
  Object.assign(G.GATE_LIMITS, { pipeFirstMs: 60, pipeIdleMs: 40 });
  let mode = "silent";
  const data = crypto.randomBytes(300 * 1024), v = hex(data).slice(0, 16);
  const live = { sent: [], closed: false, __g: { th: hex(TOK), v: 1, at: 3 }, send(x) {
    const q = JSON.parse(x);
    if (!q.q) return;
    const ans = (o) => setTimeout(() => b.box.webSocketMessage(live, JSON.stringify(Object.assign({ r: q.q }, o))), 1);
    if (q.n === "__flink") ans({ ok: false, c: "Dropbox did not take the file" });
    if (q.n === "__fpre") ans({ ok: true, c: JSON.stringify({ p: "/internal/Claude/B/p1.png", s: data.length, v }) });
    if (q.n === "__fpipe") {
      if (mode === "silent") return;
      if (mode === "late") return ans({ ok: false, c: "late" });
      setTimeout(async () => {
        const part = Buffer.concat([Buffer.from(q.q), data.subarray(0, mode === "stall" ? 1000 : data.length)]);
        await b.box.webSocketMessage(live, part.buffer.slice(part.byteOffset, part.byteOffset + part.length));
        if (mode === "whole") await b.box.webSocketMessage(live, JSON.stringify({ r: q.q, ok: true, end: 1, s: data.length }));
      }, 1);
    }
  }, close() {} };
  b.socks.push(live);
  try {
    const sec = JSON.parse((await b.box.fileLink({ path: "Claude/B/p1.png" }, K, ID, "https://relay.example", Date.now(), true, null)).c).url.split("/").pop();
    const r1 = await b.box.fileDownload(sec, Date.now());
    assert.equal(r1.status, 504);
    assert.match(await r1.text(), /did not start sending the file .*this link still works/);
    assert.equal(b.box.pipes.size, 0);
    mode = "late";
    assert.equal((await b.box.fileDownload(sec, Date.now())).status, 504, "a call the device read too late: the same");
    mode = "whole";
    const r2 = await b.box.fileDownload(sec, Date.now());
    assert.equal(r2.status, 200);
    assert.ok(Buffer.from(await r2.arrayBuffer()).equals(data), "the same link, the exact bytes");
    assert.equal((await b.box.fileDownload(sec, Date.now())).status, 410, "now it is used up");
    mode = "stall";
    const sec2 = JSON.parse((await b.box.fileLink({ path: "Claude/B/p1.png" }, K, ID, "https://relay.example", Date.now(), true, null)).c).url.split("/").pop();
    const r3 = await b.box.fileDownload(sec2, Date.now());
    assert.equal(r3.status, 200);
    await assert.rejects(r3.arrayBuffer(), "a file cut mid-way never reads as whole");
    assert.equal(b.box.pipes.size, 0);
    assert.equal((await b.box.fileDownload(sec2, Date.now())).status, 410, "bytes went out: used");
  } finally { Object.assign(G.GATE_LIMITS, { pipeFirstMs: was.f, pipeIdleMs: was.i }); }
});

test("GATE-PIPE device: same checks as files_link, the version must match, binary frames with the call's id, not logged", () => {
  const g = read("gate/gate.js");
  assert.match(g, /if \(name === "__fpre"\) return pipePre\(args\);/);
  assert.match(g, /if \(q\.n === "__fpipe"\) \{ pipeSend\(sock, q\); return; \}/);
  assert.match(g, /var PIPE_BIG = 2 \* 1073741824, PIPE_PART = 16 \* 1048576, PIPE_CHUNK = 256 \* 1024/);   // GATE-BIG
  assert.match(g, /!fcFilesOn\(p\) \|\| strictOn\(\) \|\| locked\(\)/);
  assert.match(g, /CF\.reach\(path, CF\.cleanFolders\(foldersEff\(\)\)\)/);
  assert.match(g, /if \(typeof a\.v !== "string" \|\| f\.v !== a\.v\) return fail\("The file changed after the link was made; make a new link\."\);/);
  assert.match(g, /while \(off < n && sock\.bufferedAmount <= PIPE_BURST\) \{/);   // GATE-PIPE-BG: backpressure, no throttled timers
  assert.match(g, /ch\.port2\.postMessage\(0\)/);
  assert.match(g, /var meta = q\.n === "__tools" \|\| q\.n === "__flink" \|\| q\.n === "__fpre";/);   // GATE-TRAY2: meta calls are not kept as run
  assert.match(g, /if \(res && res\.ok && !meta\) \{ ranAdd\(q\.q\)/);
  const r = read("relay/gate.js");
  assert.match(r, /if \(typeof msg !== "string"\) \{\s+\/\/ GATE-PIPE/);
  assert.match(r, /if \(this\.pipes && this\.pipes\.has\(o\.r\)\) \{ this\.pipeEnd\(ws, o\); return; \}/);
});
