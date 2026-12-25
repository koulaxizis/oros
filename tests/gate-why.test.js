// GATE-WHY / GATE-SRC (2026-12-23, after the shared-folder revert):
// a live call the box had given up on and queued showed "not applied (the
// device gave no reason)" in change_history, because the late answer's
// text is never kept at rest; the device now sends the outcome sealed
// right after, and it fills the row. And file reads name the orOS that
// answered, so a listing and a read from two devices holding different
// versions of a file for a while can be told apart.
// Run: node --test tests/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
let G;
test.before(async () => { G = await import("../relay/gate.js"); });
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function fakeStorage() {
  const kv = new Map();
  return { kv,
    get: async (k) => (kv.has(k) ? JSON.parse(JSON.stringify(kv.get(k))) : undefined),
    put: async (k, v) => { kv.set(k, JSON.parse(JSON.stringify(v))); },
    delete: async (k) => { (Array.isArray(k) ? k : [k]).forEach((x) => kv.delete(x)); },
    list: async (o) => { const m = new Map(); kv.forEach((v, k) => { if (!o || !o.prefix || k.indexOf(o.prefix) === 0) m.set(k, v); }); return m; } };
}

test("a late live answer's sealed outcome fills the change's row once, only from a listed device", async () => {
  const st = fakeStorage();
  const box = new G.GateBox({ storage: st, getWebSockets: () => [] }, {});
  const id = "CCCCCCCCCCCCCCCC";
  await st.put("q:" + id, { t: 1, h: "sealed" });
  await box.keepResults([{ id, ok: 0 }]);               // the late answer: ok 0, no text kept
  await st.delete("q:" + id);
  box.meta = async () => ({ devs: [{ th: "a".repeat(64) }] });
  const ws = {};
  const att = (th) => { ws.deserializeAttachment = () => ({ th }); };
  att("b".repeat(64));
  await box.fillResult(ws, id, "sealed-why");
  assert.equal((await st.get("qr:" + id)).r, undefined, "a device not listed fills nothing");
  att("a".repeat(64));
  await box.fillResult(ws, id, "sealed-why");
  assert.equal((await st.get("qr:" + id)).r, "sealed-why");
  await box.fillResult(ws, id, "sealed-other");
  assert.equal((await st.get("qr:" + id)).r, "sealed-why", "an outcome already there stays");
  await box.fillResult(ws, "DDDDDDDDDDDDDDDD", "x");
  assert.equal(await st.get("qr:DDDDDDDDDDDDDDDD"), undefined, "no row, nothing made");
  await box.fillResult(ws, "bad id!", "x");
  await box.fillResult(ws, id, "x".repeat(G.GATE_LIMITS.cqrChars + 1));
  assert.equal((await st.get("qr:" + id)).r, "sealed-why");
});

test("the device sends a failed live call's outcome sealed; the box routes it; file reads name who answered", () => {
  const g = read("gate/gate.js");
  assert.match(g, /if \(!res\.ok\) \{\s*var gk = gateKey\(\);\s*if \(gk\) seal\(gk, JSON\.stringify\(whoTag\(qOutcome\(res\)\)\)\)/);
  assert.match(g, /sock\.send\(JSON\.stringify\(\{ qro: q\.q, qrr: s \}\)\)/);
  const r = read("relay/gate.js");
  assert.match(r, /if \(o && typeof o\.qro === "string" && typeof o\.qrr === "string" && o\.r === undefined\) \{ await this\.fillResult\(ws, o\.qro, o\.qrr\); return; \}/);
  assert.match(r, /\(isChangeTool\(p\.name\) \|\| FILE_SRC\.indexOf\(p\.name\) >= 0\)\) ans\.who = byNote\(by0, ans\)/);
  assert.deepEqual(G.FILE_SRC, ["files_list", "files_read", "file_hash", "files_link"]);
});
