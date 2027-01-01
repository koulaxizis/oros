// GATE-BIG (Chris 2026-12-07 «να μη σε περιορίζει πια στο μέγεθος», inbox
// glarolykoi-20261207-thelakia-4): files_upload and files_link carry files
// over 25 / 16 MB in parts (each part its own PUT or one-time download), up
// to 512 MB up and 2 GB down; the device joins an upload's parts and checks the whole file's
// SHA-256 (piece by piece over 256 MB). Also thelakia-3 item 2: Studio's and
// Montage's export wait 30 minutes, not 2. The sizes are made small here.
// Run: node --test tests/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("fs");
const path = require("path");
const FC = require("../gate/filecopy.js");
let handle, G;
const LIM = {};
test.before(async () => {
  ({ handle } = await import("../relay/core.js"));
  G = await import("../relay/gate.js");
  G.GATE_LIMITS.liveMs = 0;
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
const un = (s) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
const VERIFIER = "v".repeat(50);
const CHALLENGE = b64u(crypto.createHash("sha256").update(VERIFIER).digest());

function fakeStorage() {
  const kv = new Map();
  return { kv, storage: {
    get: async (k) => (kv.has(k) ? structuredClone(kv.get(k)) : undefined),   // like the real storage: raw bytes stay bytes
    put: async (k, v) => { kv.set(k, structuredClone(v)); },
    delete: async (k) => { (Array.isArray(k) ? k : [k]).forEach((x) => kv.delete(x)); },
    list: async (o) => { const m = new Map(); kv.forEach((v, k) => { if (!o || !o.prefix || k.indexOf(o.prefix) === 0) m.set(k, v); }); return m; },
    setAlarm: async () => {}, deleteAlarm: async () => {}, deleteAll: async () => { kv.clear(); }
  } };
}
function world() {
  const boxes = new Map();
  const env = { ALLOWED_ORIGINS: ORIGIN };
  env.GATE = {
    idFromName: (n) => n,
    get(id) {
      if (!boxes.has(id)) {
        const st = fakeStorage(), socks = [];
        const state = { storage: st.storage, getWebSockets: () => socks.filter((s) => !s.closed), getWebSocketAutoResponseTimestamp: () => new Date(8.64e15) };
        boxes.set(id, { st, socks, box: new G.GateBox(state, env) });
      }
      const b = boxes.get(id);
      return { fetch: (r) => b.box.fetch(r) };
    }
  };
  return { env, boxes };
}
let ipn = 0;
function call(w, method, p, opts) {
  opts = opts || {};
  const h = Object.assign({ "CF-Connecting-IP": "10.7.0." + (++ipn % 250) }, opts.headers || {});
  if (opts.origin) h.Origin = opts.origin;
  if (opts.bearer) h.Authorization = "Bearer " + opts.bearer;
  let body = opts.body;
  if (opts.json) { body = JSON.stringify(opts.json); h["Content-Type"] = "application/json"; }
  if (opts.form) { body = new URLSearchParams(opts.form).toString(); h["Content-Type"] = "application/x-www-form-urlencoded"; }
  return handle(new Request(BASE + p, { method, headers: h, body, redirect: "manual" }), w.env, null, opts.now || Date.now());
}
const dev = (w, json) => call(w, "POST", "/gate/dev", { origin: ORIGIN, json: Object.assign({ id: ID }, json) });
async function gate() {
  const w = world();
  assert.equal((await dev(w, { act: "new", th: hex(TOK) })).status, 200);
  const b = w.boxes.get(ID);
  const K = crypto.randomBytes(32), KS = b64u(K);
  const sock = { sent: [], closed: false, __g: { th: hex(TOK), v: 1, at: 1 }, send(x) { this.sent.push(x); const q = JSON.parse(x); if (q.q && q.n === "_key") setTimeout(() => b.box.webSocketMessage(sock, JSON.stringify({ r: q.q, ok: true, c: KS })), 1); }, close() {} };
  b.socks.push(sock);
  const r = await dev(w, { act: "code", tok: TOK, c: CHALLENGE, r: CB });
  const code = ID + "." + (await r.json()).data.code;
  const t = await (await call(w, "POST", "/gate/token", { form: { grant_type: "authorization_code", code, code_verifier: VERIFIER, redirect_uri: CB } })).json();
  sock.closed = true;
  await b.st.storage.put("devtools", [{ name: "files_write", description: "x", inputSchema: { type: "object" }, annotations: { readOnlyHint: false, destructiveHint: true } }]);
  const tc = async (name, args) => (await (await call(w, "POST", "/mcp", { bearer: t.access_token, json: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args || {} } } })).json()).result;
  return { w, b, K, tc };
}
const put = (w, p, tok, bytes) => call(w, "PUT", p, { headers: { Authorization: "Bearer " + tok, "Content-Length": String(bytes.length) }, body: bytes });
function small() {
  Object.assign(G.GATE_LIMITS, { upBytes: 100 * 1024, upPartBytes: 64 * 1024, upPartPiece: 16 * 1024, upBinBytes: 48 * 1024 });
}
// the device's binary call: [4][head JSON] then per piece [4][iv‖ct]
async function binTake(w, up, from) {
  const r = await dev(w, { act: "up", tok: TOK, up, from, bin: true });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Content-Type"), "application/octet-stream");
  const u = new Uint8Array(await r.arrayBuffer()), dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  let o = 0;
  const hl = dv.getUint32(0); o = 4;
  const d = JSON.parse(Buffer.from(u.subarray(o, o + hl)).toString()); o += hl;
  const list = [];
  for (let i = 0; i < d.k; i++) { const n = dv.getUint32(o); o += 4; list.push(u.slice(o, o + n)); o += n; }
  assert.equal(o, u.length);
  return { d, list };
}
// a stand-in for NL_DB with the statements GATE-BIG runs
function fakeD1() {
  const tot = { b: null }, rows = new Map(), S = G.UP_SQL;
  let last = 0;
  const run0 = (sql, a) => {
    if (sql === S.tot || sql === S.row || sql === S.rowExp) return { meta: { changes: 0 } };
    if (sql === S.tot1) { if (tot.b === null) tot.b = 0; return { meta: { changes: 1 } }; }
    if (sql === S.take) { if (tot.b + a[0] <= a[1]) { tot.b += a[0]; return { meta: { changes: 1 } }; } return { meta: { changes: 0 } }; }
    if (sql === S.add) { rows.set(a[0], { id: a[0], b: a[1], exp: a[2] }); return { meta: { changes: 1 } }; }
    if (sql === S.addIf) { if (!last) return { meta: { changes: 0 } }; rows.set(a[0], { id: a[0], b: a[1], exp: a[2] }); return { meta: { changes: 1 } }; }
    if (sql === S.give) { tot.b = Math.max(0, tot.b - a[0]); return { meta: { changes: 1 } }; }
    if (sql === S.drop) { rows.delete(a[0]); return { meta: { changes: 1 } }; }
    throw new Error("sql " + sql);
  };
  const run = (sql, a) => { const r = run0(sql, a); last = r.meta.changes; return r; };
  const st = (sql, a) => ({ sql, a, bind: (...x) => st(sql, x), run: async () => run(sql, a || []),
    first: async () => (sql === S.one ? rows.get(a[0]) || null : null),
    all: async () => ({ results: sql === S.old ? [...rows.values()].filter((r) => r.exp <= a[0]).slice(0, a[1]) : [] }) });
  return { tot, rows, prepare: (sql) => st(sql, []), batch: async (list) => list.map((x) => run(x.sql, x.a || [])) };
}

test("GATE-BIG upload: over upBytes it goes in parts, each PUT once, sealed so the device reads one file", async () => {
  small();
  const { w, b, K, tc } = await gate();
  const bytes = crypto.randomBytes(300 * 1024 + 123);          // 5 parts, the last 45 KB
  const r = await tc("files_upload", { name: "trailer.orosmontage", size: bytes.length, sha256: hex(bytes) });
  assert.equal(r.isError, false, r.content[0].text);
  const o = JSON.parse(r.content[0].text);
  assert.equal(o.parts, 5);
  assert.equal(o.part_size, 64 * 1024);
  assert.match(o.how, /split -b 65536 -d -a 4/);
  const tok = o.authorization.slice(7), p0 = new URL(o.url).pathname;
  const part = (i) => bytes.subarray(i * 65536, Math.min(bytes.length, (i + 1) * 65536));
  assert.equal((await put(w, p0, tok, bytes.subarray(0, 1000))).status, 400, "no whole-file PUT to a parted upload");
  assert.equal((await put(w, p0 + "/5", tok, part(0))).status, 400, "no part 5");
  assert.equal((await put(w, p0 + "/1", tok, part(1).subarray(1))).status, 400, "a short part");
  assert.equal((await put(w, p0 + "/1", "x".repeat(43), part(1))).status, 404, "another token");
  for (const i of [4, 0, 2]) assert.equal((await put(w, p0 + "/" + i, tok, part(i))).status, 200, "part " + i);
  assert.equal((await put(w, p0 + "/2", tok, part(2))).status, 409, "each part once");
  assert.match((await tc("files_write", { path: "Drive/pc/V/t.orosmontage", upload: o.upload })).content[0].text, /2 of its 5 parts are still to be PUT/);
  assert.equal((await put(w, p0 + "/3", tok, part(3))).status, 200);
  const last = await put(w, p0 + "/1", tok, part(1));
  assert.equal(last.status, 200);
  assert.equal((await last.json()).parts_left, 0);
  const row = b.st.kv.get("up:" + o.upload);
  assert.equal(row.done, 1);
  assert.equal(row.w, undefined, "the wrapped key is gone once every part is there");
  assert.ok([...b.st.kv.keys()].filter((k) => k.indexOf("upp:") === 0).every((k) => b.st.kv.get(k) instanceof Uint8Array), "raw pieces, no base64");
  // an older orOS asks without bin: the head says bin and holds no piece
  const old = (await (await dev(w, { act: "up", tok: TOK, up: o.upload, from: 0 })).json()).data;
  assert.equal(old.bin, 1);
  assert.deepEqual(old.p, []);
  // the device: binary calls of upBinBytes, opened with FK, in order = the file
  const fk = await crypto.subtle.importKey("raw", await G.upKeyRaw(K, o.upload), { name: "AES-GCM" }, false, ["decrypt"]);
  const got = [];
  let from = 0, n = 1, calls = 0;
  while (from < n) {
    const t = await binTake(w, o.upload, from);
    n = t.d.n; calls++;
    assert.ok(t.list.length <= 3);
    for (let j = 0; j < t.list.length; j++) {
      const u = t.list[j];
      got.push(Buffer.from(await crypto.subtle.decrypt({ name: "AES-GCM", iv: u.subarray(0, 12), additionalData: Buffer.from("orOS-gate-up|" + o.upload + "|" + (from + j)) }, fk, u.subarray(12))));
    }
    from += t.list.length;
  }
  assert.equal(n, Math.ceil(bytes.length / (16 * 1024)));
  assert.equal(calls, Math.ceil(n / 3));
  assert.ok(Buffer.concat(got).equals(bytes), "the exact file");
  assert.equal((await dev(w, { act: "up", tok: TOK, up: o.upload, from: 0, del: true })).status, 200);
  assert.ok(![...b.st.kv.keys()].some((k) => k.indexOf(o.upload) >= 0), "every piece goes");
});

test("GATE-BIG upload: up to upTotal (512 MB); a small file stays one PUT; the front refuses a part over upPartBytes", async () => {
  const { w, tc } = await gate();
  assert.equal((await tc("files_upload", { size: 512 * 1048576 + 1, sha256: "0".repeat(64) })).isError, true);
  const o = JSON.parse((await tc("files_upload", { size: 40 * 1048576, sha256: "a".repeat(64) })).content[0].text);
  assert.equal(o.parts, 10);
  assert.equal(o.part_size, 4 * 1048576);
  const r = await call(w, "PUT", new URL(o.url).pathname + "/0", { headers: { Authorization: o.authorization, "Content-Length": String(4 * 1048576 + 1) }, body: new Uint8Array(1) });
  assert.equal(r.status, 413);
  const one = JSON.parse((await tc("files_upload", { size: 1000, sha256: "b".repeat(64) })).content[0].text);
  assert.equal(one.parts, undefined, "one PUT as before");
  assert.equal((await put(w, new URL(one.url).pathname + "/0", one.authorization.slice(7), new Uint8Array(1000))).status, 400, "no part number for a one-PUT upload");
});

test("GATE-BIG upload: one 4 MiB part costs little CPU (no base64; Mail-thread review)", async () => {
  const { w, tc } = await gate();
  const bytes = crypto.randomBytes(30 * 1048576);
  const o = JSON.parse((await tc("files_upload", { size: bytes.length, sha256: hex(bytes) })).content[0].text);
  const p0 = new URL(o.url).pathname, tok = o.authorization.slice(7);
  await put(w, p0 + "/0", tok, bytes.subarray(0, 4 * 1048576));   // warm up
  const t0 = process.cpuUsage();
  const r = await put(w, p0 + "/1", tok, bytes.subarray(4 * 1048576, 8 * 1048576));
  const c = process.cpuUsage(t0), ms = (c.user + c.system) / 1000;
  assert.equal(r.status, 200);
  assert.ok(ms < 120, "one part took " + ms.toFixed(1) + " ms of CPU");
});

test("GATE-BIG upload: every gate together holds at most upGlobal (NL_DB counter); a drop or the cron gives it back", async () => {
  const { w, b, tc } = await gate();
  const D = fakeD1();
  w.env.NL_DB = D;
  G.GATE_LIMITS.upGlobal = 50 * 1048576;
  const a = JSON.parse((await tc("files_upload", { size: 30 * 1048576, sha256: "a".repeat(64) })).content[0].text);
  assert.equal(D.tot.b, 30 * 1048576);
  const r = await tc("files_upload", { size: 30 * 1048576, sha256: "b".repeat(64) });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /too many uploads from everyone/);
  assert.equal(D.tot.b, 30 * 1048576, "a refused upload counts nothing");
  assert.equal((await dev(w, { act: "up", tok: TOK, up: a.upload, from: 0, del: true })).status, 200);
  assert.equal(D.tot.b, 0, "dropped: given back");
  JSON.parse((await tc("files_upload", { size: 20 * 1048576, sha256: "c".repeat(64) })).content[0].text);
  assert.equal(D.tot.b, 20 * 1048576);
  assert.equal(await G.purgeGateUploads(w.env, Date.now() + 8 * 86400000), 1, "the cron: past 7 days");
  assert.equal(D.tot.b, 0);
  assert.equal(D.rows.size, 0);
  assert.match(read("relay/worker.js"), /ctx\.waitUntil\(purgeGateUploads\(env, Date\.now\(\)\)\);/);
  void b;
});

test("GATE-BIG upload: one part at a time (memory)", async () => {
  small();
  const { w, tc } = await gate();
  const bytes = crypto.randomBytes(200 * 1024);
  const o = JSON.parse((await tc("files_upload", { size: bytes.length, sha256: hex(bytes) })).content[0].text);
  const p0 = new URL(o.url).pathname, tok = o.authorization.slice(7);
  const rs = await Promise.all([put(w, p0 + "/0", tok, bytes.subarray(0, 65536)), put(w, p0 + "/1", tok, bytes.subarray(65536, 131072))]);
  const st = rs.map((r) => r.status).sort();
  assert.ok(st[0] === 200 && (st[1] === 200 || st[1] === 429), st.join(","));
});

// the device's pipe for a big file, faked: __fpre (pv 2) and __fpipe {off, len}
function pipeDevice(b, data, opts) {
  opts = opts || {};
  const h = hex(data), v = h.slice(0, 16), P = G.GATE_LIMITS.partBytes, asked = [];
  const ph = [];
  for (let o = 0; o < data.length; o += P) ph.push(hex(data.subarray(o, o + P)));
  const live = { closed: false, __g: { th: hex(TOK), v: 1, at: 3 }, send(x) {
    if (typeof x !== "string") return;
    const q = JSON.parse(x);
    if (!q.q) return;
    asked.push(q);
    const ans = (o) => setTimeout(() => b.box.webSocketMessage(live, JSON.stringify(Object.assign({ r: q.q }, o))), 1);
    if (q.n === "__flink") ans({ ok: false, c: "This orOS could not make the link: Dropbox needs one more permission to share files." });
    if (q.n === "__fpre") ans({ ok: true, c: JSON.stringify(Object.assign({ p: "/internal/Studio/Podcasts/mix.wav", s: data.length, v, h, ph }, opts.old ? {} : { pv: 2 })) });
    if (q.n === "__fpipe") setTimeout(async () => {
      const from = q.a.off || 0, to = q.a.len ? from + q.a.len : data.length, head = Buffer.from(q.q);
      for (let o = from; o < to; o += 7000) {
        const fr = Buffer.concat([head, data.subarray(o, Math.min(to, o + 7000))]);
        await b.box.webSocketMessage(live, fr.buffer.slice(fr.byteOffset, fr.byteOffset + fr.length));
      }
      await b.box.webSocketMessage(live, JSON.stringify({ r: q.q, ok: true, end: 1, s: to - from }));
    }, 1);
  }, close() {} };
  b.socks.push(live);
  return { asked, h, ph };
}

test("GATE-BIG link: a file over partBytes from the open device comes in parts, each one download, joined = the file", async () => {
  Object.assign(G.GATE_LIMITS, { partBytes: 64 * 1024, pipeBytes: 100 * 1024 });
  const { b, K } = await gate();
  const data = crypto.randomBytes(150 * 1024 + 9);              // 3 parts
  const d = pipeDevice(b, data);
  const r = await b.box.fileLink({ path: "Studio/Podcasts/mix.wav" }, K, ID, BASE, Date.now(), true, null);
  assert.equal(r.ok, true, r.c);
  const o = JSON.parse(r.c);
  assert.equal(o.size, data.length);
  assert.equal(o.sha256, d.h);
  assert.equal(o.parts.length, 3);
  assert.deepEqual(o.parts.map((x) => [x.part, x.offset, x.size, x.sha256]), [[0, 0, 65536, d.ph[0]], [1, 65536, 65536, d.ph[1]], [2, 131072, data.length - 131072, d.ph[2]]]);
  assert.match(o.note, /curl -fL -X POST/);
  const sec = o.parts[0].url.split("/").slice(-2)[0];
  assert.ok(o.parts.every((x, i) => x.url === BASE + "/gate/f/" + ID + "/" + sec + "/" + i));
  assert.equal((await b.box.fileDownload(sec, Date.now())).status, 400, "a link in parts needs its part");
  const got = [];
  for (const i of [2, 0, 1]) {
    const res = await b.box.fileDownload(sec, Date.now(), String(i));
    assert.equal(res.status, 200, "part " + i);
    assert.equal(res.headers.get("Content-Length"), String(o.parts[i].size));
    assert.match(res.headers.get("Content-Disposition"), new RegExp("mix\\.wav\\.part" + i));
    got[i] = Buffer.from(await res.arrayBuffer());
    assert.equal(hex(got[i]), o.parts[i].sha256);
    if (i === 2) assert.equal((await b.box.fileDownload(sec, Date.now(), "2")).status, 410, "each part once");
  }
  assert.ok(Buffer.concat(got).equals(data), "joined, the exact file");
  assert.deepEqual(d.asked.filter((q) => q.n === "__fpipe").map((q) => [q.a.off, q.a.len]), [[131072, data.length - 131072], [0, 65536], [65536, 65536]]);
  assert.equal((await b.st.storage.list({ prefix: "lk:" })).size, 0, "the row goes with the last part");
  assert.equal(b.box.pipes.size, 0);
});

test("GATE-BIG link: an older orOS (no pv 2) still pipes only up to pipeBytes in one go; a part link lives longer", async () => {
  Object.assign(G.GATE_LIMITS, { partBytes: 64 * 1024, pipeBytes: 100 * 1024 });
  assert.equal(G.pipeEntry(JSON.stringify({ p: "/internal/A/x.wav", s: 150 * 1024, v: "0123456789abcdef" }), "A/x.wav"), null);
  const e = G.pipeEntry(JSON.stringify({ p: "/internal/A/x.wav", s: 90 * 1024, v: "0123456789abcdef" }), "A/x.wav");
  assert.equal(e.ps, undefined, "an older orOS: one download");
  const big = G.pipeEntry(JSON.stringify({ p: "/internal/A/x.wav", s: 150 * 1024, v: "0123456789abcdef", h: "c".repeat(64), pv: 2, ph: ["a".repeat(64)] }), "A/x.wav");
  assert.equal(big.ps, 64 * 1024);
  assert.equal(big.ph, undefined, "wrong count of part hashes: left out");
  assert.equal(G.pipeEntry(JSON.stringify({ p: "/internal/A/x.wav", s: G.GATE_LIMITS.bigBytes + 1, v: "0123456789abcdef", pv: 2 }), "A/x.wav"), null);
  assert.equal(G.partLinkMs(3), G.GATE_LIMITS.linkMs + 3 * G.GATE_LIMITS.partLinkMs);
  assert.equal(G.partLinkMs(100000), G.GATE_LIMITS.partLinkMax);
  assert.equal(G.linkParts("u", 10, 4).map((x) => x.size).join(","), "4,4,2");
});

test("GATE-BIG link: a Dropbox entry over partBytes comes in parts of whole pieces (also under Cloudflare's 50 fetches)", async () => {
  Object.assign(G.GATE_LIMITS, { partBytes: 2 * 1048576 });
  const { b, K } = await gate();
  const data = crypto.randomBytes(5 * 1048576 + 77), h = hex(data);
  const store = new Map(), links = [];
  for (let i = 0; i * 1048576 < data.length; i++) {
    const u = "https://dl.dropboxusercontent.com/scl/fi/p" + i + "/x?rlkey=k" + i;
    store.set(u, Buffer.from(await FC.seal(K, h, "c", i, data.subarray(i * 1048576, (i + 1) * 1048576))));
    links.push(u);
  }
  let fetches = 0;
  b.box.fetchFn = async (u) => { fetches++; const buf = store.get(u); return { ok: !!buf, status: buf ? 200 : 404, url: u, headers: new Map([["Content-Length", String(buf ? buf.length : 0)]]), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) }; };
  const ent = { p: "/internal/Studio/Podcasts/mix.wav", s: data.length, h, c: links };
  const live = { closed: false, __g: { th: hex(TOK), v: 1, at: 3 }, send(x) { const q = JSON.parse(x); if (q.q && q.n === "__flink") setTimeout(() => b.box.webSocketMessage(live, JSON.stringify({ r: q.q, ok: true, c: JSON.stringify(ent) })), 1); }, close() {} };
  b.socks.push(live);
  const o = JSON.parse((await b.box.fileLink({ path: "Studio/Podcasts/mix.wav" }, K, ID, BASE, Date.now(), true, null)).c);
  assert.equal(o.parts.length, 3);
  assert.equal(o.sha256, h);
  const sec = o.parts[0].url.split("/").slice(-2)[0], got = [];
  for (let i = 0; i < 3; i++) {
    fetches = 0;
    const res = await b.box.fileDownload(sec, Date.now(), String(i));
    got.push(Buffer.from(await res.arrayBuffer()));
    assert.equal(fetches, i < 2 ? 2 : 2, "only this part's pieces");
    assert.equal(got[i].length, o.parts[i].size);
  }
  assert.ok(Buffer.concat(got).equals(data));
});

// GATE-FIRST: the copy's first piece is read before the 200, so a cloud
// that cannot give it now is a plain 502 and the part is not used up.
test("GATE-FIRST: a copy piece that cannot be fetched → 502 and the part can be asked again", async () => {
  Object.assign(G.GATE_LIMITS, { partBytes: 2 * 1048576 });
  const { b, K } = await gate();
  const data = crypto.randomBytes(3 * 1048576 + 5), h = hex(data);
  const store = new Map(), links = [];
  for (let i = 0; i * 1048576 < data.length; i++) {
    const u = "https://dl.dropboxusercontent.com/scl/fi/q" + i + "/x?rlkey=k" + i;
    store.set(u, Buffer.from(await FC.seal(K, h, "c", i, data.subarray(i * 1048576, (i + 1) * 1048576))));
    links.push(u);
  }
  let down = true;
  b.box.fetchFn = async (u) => { const buf = down ? null : store.get(u); return { ok: !!buf, status: buf ? 200 : 503, url: u, headers: new Map([["Content-Length", String(buf ? buf.length : 0)]]), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) }; };
  const ent = { p: "/internal/Studio/Podcasts/mix2.wav", s: data.length, h, c: links };
  const live = { closed: false, __g: { th: hex(TOK), v: 1, at: 3 }, send(x) { const q = JSON.parse(x); if (q.q && q.n === "__flink") setTimeout(() => b.box.webSocketMessage(live, JSON.stringify({ r: q.q, ok: true, c: JSON.stringify(ent) })), 1); }, close() {} };
  b.socks.push(live);
  const o = JSON.parse((await b.box.fileLink({ path: "Studio/Podcasts/mix2.wav" }, K, ID, BASE, Date.now(), true, null)).c);
  assert.equal(o.parts.length, 2);
  const sec = o.parts[0].url.split("/").slice(-2)[0];
  const r1 = await b.box.fileDownload(sec, Date.now(), "1");
  assert.equal(r1.status, 502);
  assert.match(await r1.text(), /this link still works/);
  down = false;
  const got = [];
  for (const i of [1, 0]) {
    const res = await b.box.fileDownload(sec, Date.now(), String(i));
    assert.equal(res.status, 200, "part " + i);
    got[i] = Buffer.from(await res.arrayBuffer());
  }
  assert.ok(Buffer.concat(got).equals(data));
  assert.equal((await b.box.fileDownload(sec, Date.now(), "1")).status, 410, "each part once");
});

test("GATE-BIG device: pipe parts, part hashes, kept file, upload joined in a Blob and hashed piece by piece", () => {
  const g = read("gate/gate.js");
  assert.match(g, /var PIPE_BIG = 2 \* 1073741824, PIPE_PART = 16 \* 1048576, PIPE_CHUNK = 256 \* 1024, PIPE_KEEP = 10 \* 60000;/);
  assert.match(g, /var o = \{ p: f\.path, s: f\.bytes\.length, v: f\.v, h: f\.h, pv: 2 \};/);
  assert.match(g, /a\.len <= PIPE_PART && a\.off \+ a\.len <= f\.bytes\.length/);
  assert.match(g, /if \(pipeKept && pipeKept\.path === path && stamp && pipeKept\.stamp === stamp\) return pipeKeep\(pipeKept\);/);
  assert.match(g, /if \(!sh && d\.s > UP_HASH_ONE\) sh = sha256Stream\(\);/);
  assert.match(g, /if \(d\.bin === 1 && !d\.p\.length\) return take\(from, true\);/);
  assert.match(g, /function upBin\(body\) \{/);
  assert.match(g, /if \(hex !== head\.h\) throw new Error\("checksum"\);/);
  // the streaming SHA-256 equals crypto's, across odd piece sizes
  const src = g.slice(g.indexOf("var UP_HASH_ONE"), g.indexOf("  function upDrop(id) {"));
  const make = new Function(src + "; return sha256Stream;")();
  for (const len of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000, 100003]) {
    const data = crypto.randomBytes(len), s = make();
    for (let o = 0; o < len;) { const step = 1 + ((o * 7) % 97); s.update(data.subarray(o, o + step)); o += step; }
    assert.equal(Buffer.from(s.digest()).toString("hex"), hex(data), "length " + len);
  }
});

test("GATE-BIG: Studio's and Montage's export wait 30 minutes on the device (thelakia-3 item 2)", () => {
  const a = read("assistant/assistant.js");
  assert.match(a, /x\.op === "stems" \|\| x\.op === "tomidi" \|\| x\.op === "export" \|\| x\.op === "measure"/);
  assert.match(a, /p\.app === "montage" && p\.steps\.some\(function \(x\) \{ return x\.op === "export"; \}\)/);
  const r = read("relay/gate.js");
  assert.match(r, /A file over 25 MB goes in parts of 4 MB/);
  assert.match(r, /A file over 16 MB \(up to 2 GB\) comes in parts/);
});

test("GATE-BIG device: files_write takes an upload up to the relay's 512 MB", function () {
  var src = require("fs").readFileSync(require("path").join(__dirname, "..", "assistant", "claudefiles.js"), "utf8");
  assert.match(src, /BLOB_BYTES = 512 \* 1048576,/);
  var rel = require("fs").readFileSync(require("path").join(__dirname, "..", "relay", "gate.js"), "utf8");
  assert.match(rel, /upTotal: 512 \* 1048576,/);
});
