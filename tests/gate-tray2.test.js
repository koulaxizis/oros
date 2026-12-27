// GATE-TRAY2 / GATE-WHO2 (Gate gap glarolykoi-20261207-tray, Chris
// 2026-12-07): with orOS in the tray and its window not on screen, a live
// call goes to the tray host (never throttled) before the window (which
// Chromium slows down, so the call timed out and waited 3 minutes); a
// queued copy of a live call that still runs waits for it instead of
// running twice, and once it ran it is acknowledged with its outcome,
// never "without details"; a change's result names the orOS that got it
// (device, version, tray / window / screen), and so does change_history.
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

test("off screen, the tray host answers before a window behind others; on screen still first, newest version still first", () => {
  const s = (g, n) => ({ n, __g: g });
  const win = s({ v: 0, at: 50, ver: 100300 }, "window in the tray");
  const host = s({ v: 0, h: 1, b: 1, at: 10, ver: 100300 }, "tray host");
  const phone = s({ v: 1, at: 5, ver: 100300 }, "phone on screen");
  const old = s({ v: 0, h: 1, at: 60, ver: 100200 }, "old host");
  assert.deepEqual(G.pickOrder([win, host]).map((x) => x.n), ["tray host", "window in the tray"]);
  assert.deepEqual(G.pickOrder([win, host, phone, old]).map((x) => x.n), ["phone on screen", "tray host", "window in the tray", "old host"]);
});

test("the device says h1 only as the tray host, and the box keeps it", async () => {
  const g = read("gate/gate.js");
  assert.match(g, /if \(sock && sock\.readyState === 1 && HOST\.ok && HOST\.kind === "bg"\) sock\.send\("h1"\)/);
  const box = new G.GateBox({ storage: fakeStorage(), getWebSockets: () => [] }, {});
  const ws = { __g: { th: "a".repeat(64), at: 1 } };
  await box.webSocketMessage(ws, "h1");
  assert.equal(ws.__g.h, 1);
});

test("which orOS answered: device, version, where; a time-out says where it went", () => {
  assert.equal(G.byText("ckDesktop", "10.04.00", "tray"), "orOS 10.04.00 on ckDesktop, in the tray");
  assert.equal(G.byText("", "", "tray"), "");
  assert.equal(G.byText("a[b]\nc", "x", "back"), "orOS on a b c, in a window not on screen");
  assert.equal(G.verText(100400), "10.04.00");
  const ans = { ok: true, c: "{}", dv: "ckDesktop", k: "tray" };
  Object.defineProperty(ans, "__ws", { value: { __g: { ver: 100400, h: 1 } }, enumerable: false });
  const by = G.whoGot(ans);
  assert.deepEqual(by, { dv: "ckDesktop", v: "10.04.00", k: "tray", late: false, ms: 0 });
  assert.equal(G.byNote(by), "[Answered by orOS 10.04.00 on ckDesktop, in the tray]");
  const to = { ok: false, e: "timeout", rid: "x" };
  Object.defineProperty(to, "__ws", { value: { __g: { ver: 100300, v: 0 } }, enumerable: false });
  assert.match(G.byNote(G.whoGot(to)), /^\[Sent to orOS 10\.03\.00, in a window not on screen, which did not answer within 25 s \(a window not on screen runs slowly/);
  assert.equal(G.whoGot({ ok: true }), null, "no socket: nothing said");
  assert.equal(G.isChangeTool("create_items"), true);
  assert.equal(G.isChangeTool("change_item"), true);
  ["search_data", "read_item", "app_summary", "change_history", "files_read", "list_apps"].forEach((n) => assert.equal(G.isChangeTool(n), false, n));
});

test("change_history: the device that handled a queued change, and a live call's late answer fills a row without details", async () => {
  const rows = [{ id: "AAAAAAAAAAAAAAAA", t: Date.parse("2026-12-07T18:27:43Z"), qt: Date.parse("2026-12-07T18:24:41Z"), h: { n: "create_items", a: { app: "timesheet" } },
                  r: { how: "applied", c: "{\"made\":4}", dv: "ckDesktop", v: "10.04.00", k: "tray" } },
                { id: "BBBBBBBBBBBBBBBB", t: 2, qt: 1, h: { n: "create_items", a: {} }, r: null }];
  const l = G.qrList(rows, {});
  assert.equal(l[0].device, "orOS 10.04.00 on ckDesktop, in the tray");
  assert.equal(l[0].result, "applied");
  assert.match(l[1].result, /sent no details \(it had run the same call live, or it is an older orOS\)/);
  assert.equal(l[1].device, undefined);
  // keepResults: acknowledged first without details, then the live call's own late answer
  const st = fakeStorage();
  const box = new G.GateBox({ storage: st, getWebSockets: () => [] }, {});
  await st.put("q:CCCCCCCCCCCCCCCC", { t: 1, h: "sealed" });
  await box.keepResults([{ id: "CCCCCCCCCCCCCCCC" }]);
  await st.delete("q:CCCCCCCCCCCCCCCC");          // queueDone: the row leaves the queue
  assert.equal((await st.get("qr:CCCCCCCCCCCCCCCC")).ok, undefined);
  await box.keepResults([{ id: "CCCCCCCCCCCCCCCC", ok: 1 }]);
  assert.equal((await st.get("qr:CCCCCCCCCCCCCCCC")).ok, 1);
  await box.keepResults([{ id: "CCCCCCCCCCCCCCCC", ok: 0 }]);
  assert.equal((await st.get("qr:CCCCCCCCCCCCCCCC")).ok, 1, "the first answer stays");
});

test("device: a live call still running holds back its queued copy; its outcome is kept, small, with who ran it", () => {
  const g = read("gate/gate.js");
  assert.match(g, /if \(cqBusy\[it\.id\] \|\| liveBusy\[it\.id\]\) return BUSY;/);
  assert.match(g, /if \(!meta\) liveBusy\[q\.q\] = 1;/);
  assert.match(g, /if \(res && res\.ok && !meta\) \{ ranAdd\(q\.q\); ranSet\(q\.q, whoTag\(qOutcome\(res\)\), 300\); \}/);
  assert.match(g, /delete liveBusy\[q\.q\]; done\(\{ ok: false, c: "The call failed on the device\." \}\)/);
  assert.match(g, /\["dv", "v", "k"\]\.forEach/);
  assert.match(g, /outs\[it\.id\] = qOutcome\(res\); whoTag\(outs\[it\.id\]\);/);
  assert.match(g, /if \(me\.dv\) out\.dv = me\.dv;\s*out\.k = me\.k;/);
  // the relay takes dv / k out of the answer before anything else reads it
  const r = read("relay/gate.js");
  assert.match(r, /const by0 = [^\n]*whoGot\(ans\);[^\n]*\s*if \(ans && ans\.dv !== undefined\) delete ans\.dv;\s*if \(ans && ans\.k !== undefined\) delete ans\.k;/);
  assert.match(r, /if \(by0 && !ans\.who && \(isChangeTool\(p\.name\) \|\| FILE_SRC\.indexOf\(p\.name\) >= 0\)\) ans\.who = byNote\(by0, ans\);/);   // GATE-SRC: file reads too
});
