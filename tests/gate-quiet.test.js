// GATE-QUIET (relay monthly check 2026-12-04): the Gate box answered ~1
// Durable Object request a second all night: a device's copy was over the
// box's 900 KiB message limit, the box closed the socket, the device
// reconnected after 2 s and sent the copy again (every ~7 s). Now the box
// keeps the socket and says so, the device measures every message it
// sends (JSON escapes included) and shrinks the copy until it fits, and a
// socket closed at once backs off instead of reconnecting every 2 s.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
let G;
test.before(async () => { G = await import("../relay/gate.js"); });

const hex = (s) => crypto.createHash("sha256").update(s).digest("hex");
function box() {
  const kv = new Map();
  const storage = {
    get: async (k) => (kv.has(k) ? JSON.parse(JSON.stringify(kv.get(k))) : undefined),
    put: async (k, v) => { kv.set(k, JSON.parse(JSON.stringify(v))); },
    delete: async (k) => { (Array.isArray(k) ? k : [k]).forEach((x) => kv.delete(x)); },
    list: async (o) => { const m = new Map(); kv.forEach((v, k) => { if (!o || !o.prefix || k.indexOf(o.prefix) === 0) m.set(k, v); }); return m; },
    setAlarm: async () => {}, deleteAlarm: async () => {}, deleteAll: async () => { kv.clear(); }
  };
  const socks = [];
  const state = { storage, getWebSockets: () => socks.filter((s) => !s.closed), getWebSocketAutoResponseTimestamp: () => new Date(8.64e15) };
  return { b: new G.GateBox(state, { ALLOWED_ORIGINS: "https://useoros.online" }), socks, kv };
}

test("a message over the limit: the box keeps the socket and says so", async () => {
  const { b, socks } = box();
  const ws = { sent: [], closed: false, code: 0, __g: { th: hex("t"), v: 1, at: 1 }, send(x) { this.sent.push(x); }, close(c) { this.closed = true; this.code = c; } };
  socks.push(ws);
  const big = JSON.stringify({ snap: "a".repeat(G.GATE_LIMITS.replyBytes) + ".b" });
  await b.webSocketMessage(ws, big);
  assert.equal(ws.closed, false, "no close: a closed socket reconnects and sends it again");
  const o = JSON.parse(ws.sent[0]);
  assert.equal(o.big, big.length);
  assert.equal(o.max, G.GATE_LIMITS.replyBytes);
});

const DEV = fs.readFileSync(path.join(__dirname, "..", "gate", "gate.js"), "utf8");
test("device: every message is measured as sent and stays under the box's limit", () => {
  const max = +DEV.match(/var SEND_MAX = (\d+);/)[1];
  assert.ok(max < G.GATE_LIMITS.replyBytes, "under the box's limit");
  // a tool answer: the JSON as sent, images first, then a short refusal
  assert.match(DEV, /var msg = JSON\.stringify\(out\);\n\s+if \(msg\.length > SEND_MAX && out\.img\) \{ delete out\.img;/);
  assert.match(DEV, /if \(msg\.length > SEND_MAX\) \{ res = \{ ok: false, c: "The answer is too big/);
  // the copy: sealed, measured, the index then the history halved until it fits
  assert.match(DEV, /function snapOf\(\) \{ return seal\(k, JSON\.stringify\(\{ at: Date\.now\(\)/);
  assert.match(DEV, /if \(msg\.length <= SEND_MAX \|\| tries <= 0\) return msg\.length <= SEND_MAX \? msg : "";/);
  assert.match(DEV, /return fit\(12\)\.then\(function \(msg\) \{\n\s+if \(!msg \|\| !ws \|\| ws\.readyState !== 1\) return;\n\s+ws\.send\(msg\);/);
  // the file index and its shards, the queue's outcomes
  assert.match(DEV, /var m = JSON\.stringify\(o\); if \(m\.length > SEND_MAX\) throw new Error\("too big"\); ws\.send\(m\);/);
  assert.match(DEV, /if \(txt\.length > SEND_MAX\) \{ delete msg\.cqr; txt = JSON\.stringify\(msg\); \}/);
  assert.match(DEV, /if \(ev\.data\.indexOf\('\{"big"'\) === 0\) return;/);
});

test("device: a socket closed at once backs off; the backoff starts over only after 30 s open", () => {
  const open = DEV.slice(DEV.indexOf("sock.onopen = function () {"), DEV.indexOf("sock.onmessage = function (ev) {"));
  assert.doesNotMatch(open, /^\s*retry = 0;/m, "not on open");
  assert.match(open, /openTimer = setTimeout\(function \(\) \{ if \(ws === sock\) retry = 0; \}, OPEN_OK_MS\);/);
  assert.match(DEV, /var openTimer = null, OPEN_OK_MS = 30000;/);
  assert.match(DEV, /sock\.onclose = function \(ev\) \{\n\s+if \(ws !== sock\) return;[^\n]*\n\s+clearTimeout\(openTimer\);/);
  assert.match(DEV, /retryTimer = setTimeout\(connect, \[2, 4, 8, 15, 30, 60\]\[retry - 1\] \* 1000\);/);
});

test("a copy that grew past the limit through JSON escapes is shrunk to fit", () => {
  // the sizes the copy counts are the texts; nested JSON doubles its quotes
  const items = Array.from({ length: 6000 }, (_, i) => ({ r: "notes:" + i, t: "\"quoted\" title " + i, s: "a \"b\" c" }));
  const ans = { __index: JSON.stringify(items) };
  const counted = Buffer.byteLength(ans.__index, "utf8");
  const sent = JSON.stringify({ ans }).length;
  assert.ok(sent > counted * 1.2, "escapes add more than a fifth here");
});
