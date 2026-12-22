// GATE-INBOX (Chris 2026-11-29, «Owner questions from orOS Gate arrive
// unreliably»): every question for the owner waits in one approvals list
// until answered, cancelled or expired (14 days); the box says whether an
// orOS took it (delivered) and put it on a screen (shown); a folder already
// inside Claude's folders is answered at once; one push per 15 minutes
// while questions wait and no orOS is on screen.
// Run: node --test tests/
const test = require("node:test");
test.before(async () => { (await import("../relay/gate.js")).GATE_LIMITS.liveMs = 0; }); // GATE-LIVE: closed answers at once here (tests/gate-live.test.js tests the wait)
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const FC = require("../gate/filecopy.js");
let handle, G;
test.before(async () => {
  ({ handle } = await import("../relay/core.js"));
  G = await import("../relay/gate.js");
});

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
  return { kv, storage: {
    get: async (k) => (kv.has(k) ? JSON.parse(JSON.stringify(kv.get(k))) : undefined),
    put: async (k, v) => { kv.set(k, JSON.parse(JSON.stringify(v))); },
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
function call(w, method, path, opts) {
  opts = opts || {};
  const h = Object.assign({ "CF-Connecting-IP": "10.2.0." + (++ipn % 250) }, opts.headers || {});
  if (opts.origin) h.Origin = opts.origin;
  if (opts.bearer) h.Authorization = "Bearer " + opts.bearer;
  let body = opts.body;
  if (opts.json) { body = JSON.stringify(opts.json); h["Content-Type"] = "application/json"; }
  if (opts.form) { body = new URLSearchParams(opts.form).toString(); h["Content-Type"] = "application/x-www-form-urlencoded"; }
  return handle(new Request(BASE + path, { method, headers: h, body, redirect: "manual" }), w.env, null, opts.now || Date.now());
}
const dev = (w, json) => call(w, "POST", "/gate/dev", { origin: ORIGIN, json: Object.assign({ id: ID }, json) });
async function tokens(w) {
  const r = await dev(w, { act: "code", tok: TOK, c: CHALLENGE, r: CB });
  const code = ID + "." + (await r.json()).data.code;
  return (await call(w, "POST", "/gate/token", { form: { grant_type: "authorization_code", code, code_verifier: VERIFIER, redirect_uri: CB } })).json();
}

// A fake Dropbox: link → sealed bytes

const fs = require("node:fs");
const path = require("node:path");
const DEV = fs.readFileSync(path.join(__dirname, "..", "gate", "gate.js"), "utf8");

async function setup(pushLog) {
  const w = world();
  if (pushLog) w.env.PUSH = { idFromName: (n) => n, get: (id) => ({ fetch: async (u, o) => { pushLog.push(Object.assign({ pid: id }, JSON.parse(o.body))); return new Response('{"ok":true}'); } }) };
  assert.equal((await dev(w, { act: "new", th: hex(TOK) })).status, 200);
  const b = w.boxes.get(ID);
  const K = crypto.randomBytes(32), KS = b64u(K);
  const sock = { sent: [], closed: false, __g: { th: hex(TOK), v: 0, at: 1 }, send(x) { this.sent.push(x); const q = JSON.parse(x); if (q.q && q.n === "_key") setTimeout(() => b.box.webSocketMessage(sock, JSON.stringify({ r: q.q, ok: true, c: KS })), 1); }, close() {} };
  b.socks.push(sock);
  await b.st.storage.put("devtools", [{ name: "change_history", annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: {} } }]);
  const t = await tokens(w);
  await b.box.webSocketMessage(sock, JSON.stringify({ snap: await G.sealText(K, JSON.stringify({ at: Date.now(), lv: { files: "write" }, ans: { "change_history {}": "[]" }, dv: "ckDesktop" })) }));
  await b.box.webSocketMessage(sock, JSON.stringify({ fidx: await G.sealText(K, JSON.stringify({ v: 1, at: Date.now(), f: ["/internal/Drive"], w: 1, files: [] })) }));
  sock.closed = true;
  const tc = async (name, args) => (await (await call(w, "POST", "/mcp", { bearer: t.access_token, json: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args || {} } } })).json()).result;
  const queued = async () => [...(await b.st.storage.list({ prefix: "q:" })).entries()];
  return { w, b, K, sock, tc, queued };
}

test("a folder already inside Claude's folders is answered at once, with orOS closed", async () => {
  const { tc, queued } = await setup();
  const r = await tc("claude_folders_request", { path: "Drive/ckDesktop/Documents/Τιμολόγια", reason: "nightly invoices" });
  assert.equal(r.isError, false, r.content[0].text);
  assert.match(r.content[0].text, /^Already one of Claude's folders \(inside Drive\): Drive\/ckDesktop\/Documents\/Τιμολόγια .*Nothing was asked\./);
  assert.equal((await queued()).length, 0, "nothing waits");
});

test("a waiting question: delivered, shown, expiry, the list for each orOS, gone everywhere once answered", async () => {
  const { b, K, sock, tc, queued } = await setup();
  let r = await tc("claude_folders_request", { path: "Studio/Podcasts", reason: "the podcast", asked_by: "Γλαρόλυκοι / test" });
  assert.equal(r.isError, false, r.content[0].text);
  const id = JSON.parse(r.content[0].text).change_id;
  let q = await queued();
  assert.equal(q.length, 1);
  assert.equal(q[0][1].qk, 1);
  assert.doesNotMatch(JSON.stringify(q), /Podcasts|Γλαρόλυκοι/, "sealed");
  // change_history: not delivered, not shown, when it expires
  let h = (await tc("change_history")).content[0].text;
  let wq = JSON.parse(h.split("\n").find((l) => l.indexOf('{"waiting_questions"') === 0)).waiting_questions;
  assert.equal(wq[0].change_id, id);
  assert.equal(wq[0].delivered, false);
  assert.equal(wq[0].shown, false);
  assert.equal(Date.parse(wq[0].expires) - Date.parse(wq[0].asked), G.GATE_LIMITS.askMs);
  // an orOS takes it, then shows it
  sock.closed = false;
  await b.box.webSocketMessage(sock, JSON.stringify({ cqd: [id] }));
  assert.ok((await b.st.storage.get("q:" + id)).dl > 0);
  assert.equal((await b.st.storage.get("q:" + id)).sh, undefined);
  await b.box.webSocketMessage(sock, JSON.stringify({ cqs: [id] }));
  assert.ok((await b.st.storage.get("q:" + id)).sh > 0);
  // the approvals list, sealed as queued
  sock.sent.length = 0;
  await b.box.webSocketMessage(sock, JSON.stringify({ qls: 1 }));
  const ql = JSON.parse(sock.sent.find((x) => x.indexOf('{"qlist"') === 0)).qlist;
  assert.equal(ql.length, 1);
  assert.equal(ql[0].id, id);
  assert.equal(JSON.parse(await G.openText(K, ql[0].c)).a.asked_by, "Γλαρόλυκοι / test");
  assert.ok(ql[0].dl > 0 && ql[0].sh > 0 && ql[0].exp === ql[0].t + G.GATE_LIMITS.askMs);
  // a stranger's socket gets nothing
  const odd = { sent: [], __g: { th: hex("x"), v: 1, at: 1 }, send(x) { this.sent.push(x); }, close() {} };
  await b.box.webSocketMessage(odd, JSON.stringify({ qls: 1 }));
  await b.box.webSocketMessage(odd, JSON.stringify({ cqs: [id] }));
  assert.equal(odd.sent.length, 0);
  sock.closed = true;
  h = (await tc("change_history")).content[0].text;
  wq = JSON.parse(h.split("\n").find((l) => l.indexOf('{"waiting_questions"') === 0)).waiting_questions;
  assert.match(wq[0].delivered, /^\d{4}-/);
  assert.match(wq[0].shown, /^\d{4}-/);
  // answered on one orOS: the box drops it and tells the others
  const other = { sent: [], closed: false, __g: { th: hex(TOK), v: 1, at: 2 }, send(x) { this.sent.push(x); }, close() {} };
  b.socks.push(other);
  sock.closed = false;
  await b.box.webSocketMessage(sock, JSON.stringify({ cqa: [id], cqr: { [id]: await G.sealText(K, JSON.stringify({ how: "applied", c: "added" })) } }));
  assert.equal((await queued()).length, 0);
  assert.ok(other.sent.includes('{"qchg":1}'), "the other orOS refreshes its list");
  assert.ok(!sock.sent.includes('{"qchg":1}'), "not the one that answered");
});

test("a question nobody answers expires after 14 days and change_history says so", async () => {
  const { b, tc, queued, sock } = await setup();
  const r = await tc("claude_folders_request", { path: "Studio/Old" });
  const id = JSON.parse(r.content[0].text).change_id;
  const row = await b.st.storage.get("q:" + id);
  row.t -= G.GATE_LIMITS.askMs + 1000;
  await b.st.storage.put("q:" + id, row);
  // a change that is not a question does not expire this way
  await b.st.storage.put("q:kkkkkkkkkkkkkkkk", { c: row.c, h: row.h, t: row.t, s: 9 });
  await b.box.alarm();
  const left = (await queued()).map(([k]) => k);
  assert.deepEqual(left, ["q:kkkkkkkkkkkkkkkk"]);
  assert.equal((await b.st.storage.get("qr:" + id)).ex, 1);
  await b.st.storage.delete("q:kkkkkkkkkkkkkkkk");
  const h = (await tc("change_history")).content[0].text;
  const qr = JSON.parse(h.split("\n").find((l) => l.indexOf('{"queued_results"') === 0)).queued_results;
  assert.match(qr.find((x) => x.change_id === id).result, /nobody answered it within 14 days/);
  void sock;
});

test("one push while questions wait and no orOS is on screen, at most once per 15 minutes; not with one on screen", async () => {
  const log = [];
  const { b, tc, sock } = await setup(log);
  const m = await b.st.storage.get("meta");
  m.pg = [{ th: hex(TOK), pid: "P".repeat(22), wt: "W".repeat(43), ct: "ct", cw: "cw", ca: "ca" }];
  await b.st.storage.put("meta", m);
  await tc("claude_folders_request", { path: "Studio/A" });
  await tc("claude_folders_request", { path: "Studio/B" });
  assert.equal(log.filter((x) => x.ct === "ca").length, 1, "one approvals push for both");
  await b.st.storage.put("askw", Date.now() - G.GATE_LIMITS.askGapMs - 1);
  sock.closed = false; sock.__g.v = 1;              // an orOS on screen: it shows the question itself
  sock.__g.lt = Date.now();
  await b.box.queueChange("claude_folders_request", { path: "Studio/C" }, crypto.randomBytes(32), Date.now(), null, "x", 1);
  assert.equal(log.filter((x) => x.ct === "ca").length, 1);
});

test("ping takes the approvals packet", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "relay", "gate.js"), "utf8");
  assert.match(src, /if \(b\.act === "ping" && b\.ca !== undefined && !validCt\(b\.ca\)\) return devErr\(400, "bad-request"\);/);
  assert.match(src, /if \(typeof b\.ca === "string"\) row\.ca = b\.ca;/);
});

test("device wiring: the list, answers through the queue's own rules, one notice, delivered and shown", () => {
  // asks the box for the list on connect, on screen, and when it changed
  assert.match(DEV, /setTimeout\(waitingAsk, 3000\);/);
  assert.match(DEV, /if \(ev\.data\.indexOf\('\{"qchg"'\) === 0\) \{ waitingAsk\(\); return; \}/);
  assert.match(DEV, /api\.reconnect\(\); setTimeout\(waitingAsk, 1500\);/);
  // delivered on receipt; shown when on screen
  assert.match(DEV, /sock\.send\(JSON\.stringify\(\{ cqd: o\.cq\.slice\(0, 50\)/);
  assert.match(DEV, /if \(wqKind\(x\) && !away\(\) && document\.visibilityState === "visible"\) \{ try \{ if \(sock\.readyState === 1\) sock\.send\(JSON\.stringify\(\{ cqs: \[it\.id\] \}\)\);/);
  // the owner's answer from the list: no is declined, yes skips only the question already answered
  assert.match(DEV, /if \(preset === "no"\) \{[\s\S]{0,300}outs\[it\.id\] = \{ how: "declined" \};\n\s+return DECL;/);
  assert.match(DEV, /if \(preCf\) \{ var pv = preCf; preCf = ""; end\(pv === "yes", pv\); return; \}/);
  assert.match(DEV, /if \(preFd\) \{ preFd = 0; askLast = "yes"; return Promise\.resolve\(true\); \}/);
  // a folder request already covered runs even with nobody at the screen (claudeAsk answers it)
  assert.match(DEV, /return !cfCovered\(args\) && \(offScreen\(\)/);
  // one grouped notice, replaced, at most once per 15 minutes
  assert.match(DEV, /key: "gate-wait:" \+ Math\.floor\(now \/ WQ_GAP\)/);
  assert.match(DEV, /if \(wqNoteId && now - wqNoteAt < WQ_GAP\) return;/);
  assert.match(DEV, /P\.wakePacket\("gate:asks", "orOS Gate", PUSH_ASK\[lang\] \|\| PUSH_ASK\.en, "gate:asks", "gate"\)/);
  const N = fs.readFileSync(path.join(__dirname, "..", "notifications.js"), "utf8");
  assert.match(N, /item: what === 'asks' \? 'gate-wait' : 'gate'/);
  // Settings shows it; EN, EL and DE strings
  const S = fs.readFileSync(path.join(__dirname, "..", "settings", "settings.js"), "utf8");
  assert.match(S, /if \(typeof G\.waiting === "function"\) gateWaitInto\(c, G, st\);/);
  const C = fs.readFileSync(path.join(__dirname, "..", "settings", "core.js"), "utf8");
  ["gt.wait.title", "gt.wait.yes", "gt.wait.no", "gt.wait.all"].forEach((k) => assert.equal((C.match(new RegExp('"' + k.replace(/\./g, "\\.") + '":', "g")) || []).length, 2, k));
  const D = fs.readFileSync(path.join(__dirname, "..", "i18n", "de", "settings.js"), "utf8");
  assert.match(D, /"gt\.wait\.title": "Wartende Freigaben"/);
});

test("GATE-YES: Approve in the list is the yes for an edit's removals, a held answer is tried again, and the list says why one still waits", () => {
  // the list's yes reaches edit_in_app's own removal question (count asks only)
  assert.match(DEV, /if \(preset === "yes" && x\.n === "edit_in_app"\) preEd = 1;/);
  assert.match(DEV, /var listYes = preEd;\n\s+preEd = 0;\n\s+if \(listYes && !stale\.length && !\(isObj\(opt\) && opt\.docs\)\) \{ askLast = "yes"; return Promise\.resolve\(true\); \}/);
  // a changed document (A1) or Layout documents (P3) are still asked, with 2 minutes for the owner at the screen
  assert.match(DEV, /setTimeout\(function \(\) \{ end\(false, "none"\); \}, listYes \? 120000 : 20000\);/);
  assert.match(DEV, /preFd = 0; preEd = 0; preLb = 0; return res; \}, function \(e\) \{ preYes = 0; preCf = ""; preFd = 0; preEd = 0; preLb = 0; throw e; \}/);   // GATE-LBL: preLb too
  // why each one did not end here; another device's hold or a run here is tried again
  assert.match(DEV, /if \(e === HELD \|\| e === CLAIMED \|\| e === KEEP\) why\[it\.id\] = e === HELD \? "held" : e === CLAIMED \? "elsewhere" : "later";/);
  assert.match(DEV, /fin\(done, why\);/);
  assert.match(DEV, /var WQ_RETRY = 3, WQ_RETRY_MS = 5000;/);
  assert.match(DEV, /return why\[r\.id\] === "elsewhere" \|\| why\[r\.id\] === "busy";/);
  // a live file deletion nobody could answer is held for the list, not refused
  assert.match(DEV, /askLast === "none" && \(core\.delCount\(q\.n, q\.a\) \|\| q\.n === "edit_in_app" \|\| q\.n === "files_delete" \|\| core\.lblAsk\(q\.n, q\.a\)\)\) \{/);   // GATE-LBL: labels too
  // the row says it removes things
  assert.match(DEV, /if \(x\.n === "edit_in_app" && editRemoves\(a\)\) it\.rm = true;/);
  const S = fs.readFileSync(path.join(__dirname, "..", "settings", "settings.js"), "utf8");
  assert.match(S, /\["held", "elsewhere", "busy", "later"\]\.forEach\(function \(k\) \{ if \(w\[k\]\) msg\.push\(t\("gt\.wait\.left\." \+ k, \{ n: w\[k\] \}\)\); \}\);/);
  assert.match(S, /if \(it\.rm\) r\.appendChild\(el\("div", "hint", t\("gt\.wait\.rm"\)\)\);/);
  const C = fs.readFileSync(path.join(__dirname, "..", "settings", "core.js"), "utf8");
  const D = fs.readFileSync(path.join(__dirname, "..", "i18n", "de", "settings.js"), "utf8");
  ["gt.wait.rm", "gt.wait.busy", "gt.wait.left.held", "gt.wait.left.elsewhere", "gt.wait.left.busy", "gt.wait.left.later"].forEach((k) => {
    assert.equal((C.match(new RegExp('"' + k.replace(/\./g, "\\.") + '":', "g")) || []).length, 2, k);
    assert.equal((D.match(new RegExp('"' + k.replace(/\./g, "\\.") + '":', "g")) || []).length, 1, k + " de");
  });
});
