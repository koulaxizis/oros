// FSH-1 + DRV-FB (Chris 2026-11-29, «the closed copy leaves out the Drive
// mirror»): an index too big for one message goes in shards, each
// subfolder with its own cap, so a broad Drive grant keeps the narrow
// folders a routine reads; a live device that holds no orOS Drive folder
// hands the call on to another open orOS or to the closed copy.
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
const src = fs.readFileSync(path.join(__dirname, "..", "gate", "gate.js"), "utf8");

function dev3() {
  const part = src.slice(src.indexOf("  // GATE-PC: { …, files: [{ p, … }] }"), src.indexOf("  function fcBytes(r) {"));
  const store = {};
  const localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  return new Function("localStorage",
    "function isObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }\n" +
    "function readJSON(k) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }\n" +
    "function writeJSON(k, v) { localStorage.setItem(k, JSON.stringify(v)); }\n" +
    "function utf8Len(s) { return Buffer.byteLength(s, 'utf8'); }\n" +
    part + "\nreturn { fcShards, fcPack, fcLen, FSH_MAX, FSH_N };")(localStorage);
}
const R = "/internal/Drive", P = R + "/ckDesktop/Documents";
function bigTree() {
  const files = [], add = (dir, n, ext, o) => { for (let i = 0; i < n; i++) files.push(Object.assign({ p: dir + "/" + i + ext, s: 1000 + i, m: 1.7e12 + i, k: "other", v: (i.toString(16) + "0123456789abcdef").slice(0, 16), o: 0 }, o || {})); };
  for (let d = 0; d < 60; d++) add(P + "/ComfyUI/models/m" + d, 1000, ".safetensors");
  add(P + "/Τιμολόγια/Έξοδα", 857, ".pdf");
  add(P + "/Τιμολόγια/Έσοδα", 4, ".pdf");
  for (let d = 0; d < 27; d++) add(P + "/Εκδόσεις/Βιβλίο " + d, 100, ".indd");
  add(P + "/Χειρόγραφα/Μαργαρίτα Δαρζέντα", 3, ".docx");
  add(R + "/ckDesktop/Downloads", 477, ".zip");
  return files;
}

test("FSH-1 device: every subfolder has its own cap; the narrow ones stay whole", () => {
  const f = dev3(), files = bigTree();
  const sp = f.fcShards({ v: 1, at: 1, f: [R], q: 1, used: 0, files: files, od: 1 }, [P + "/Χειρόγραφα"]);
  assert.ok(sp.shards.length >= 2 && sp.shards.length <= f.FSH_N);
  sp.shards.forEach((l) => assert.ok(f.fcLen(l) <= f.FSH_MAX, "each shard fits one message"));
  const g = Object.fromEntries(sp.head.g.map((x) => [x.p.slice(P.length + 1) || x.p, x]));
  assert.equal(g["Τιμολόγια"].n, 861);
  assert.equal(g["Τιμολόγια"].cut, undefined, "Invoices are whole");
  assert.equal(g["Εκδόσεις"].cut, undefined, "Εκδόσεις (2,700) are whole");
  assert.ok(g["ComfyUI"].cut > 0, "ComfyUI is cut on its own");
  assert.equal(sp.head.g[0].p, P + "/Χειρόγραφα", "a folder Claude used lately goes first");
  assert.deepEqual(sp.head.cutIn, [P + "/ComfyUI"]);
  assert.equal(sp.head.v, 3);
  assert.deepEqual(sp.head.files, []);
  assert.equal(sp.head.od, 1);
  const kept = sp.shards.flat();
  assert.equal(kept.length + sp.head.cut, files.length);
  assert.ok(kept.filter((e) => e.p.indexOf(P + "/Τιμολόγια/") === 0).length === 861);
  assert.ok(sp.head.g.every((x) => x.s >= 0 && x.s < sp.shards.length));
  assert.ok(g["Εκδόσεις"].e > g["Εκδόσεις"].s, "a group over one shard takes shards of its own");
});

test("FSH-1 device: past the last shard a group is left out whole and named", () => {
  const f = dev3(), files = [];
  for (let d = 0; d < 80; d++) for (let i = 0; i < 2500; i++) files.push({ p: P + "/G" + String(d).padStart(2, "0") + "/" + i + ".bin", s: 1, m: 1, k: "other", v: "0123456789abcdef" });
  const sp = f.fcShards({ v: 1, at: 1, f: [R], files }, []);
  assert.equal(sp.shards.length, f.FSH_N);
  const out = sp.head.g.filter((x) => x.s === -1);
  assert.ok(out.length > 0 && out.every((x) => x.cut === x.n));
  assert.equal(sp.head.cut, files.length - sp.shards.flat().length);
});

test("FSH-1 relay: which shards a call opens", () => {
  const idx = { g: [{ p: P, s: 0, n: 1 }, { p: P + "/Τιμολόγια", s: 0, n: 1 }, { p: P + "/Εκδόσεις", s: 1, e: 3, n: 1 }, { p: P + "/ComfyUI", s: 4, n: 1 }, { p: P + "/Gone", s: -1, n: 5, cut: 5 }] };
  const sh = (paths) => [...new Set(G.shardsFor(idx, paths).flatMap((x) => x.sh))];
  assert.deepEqual(sh(["Drive/ckDesktop/Documents/Τιμολόγια/Έσοδα"]), [0]);
  assert.deepEqual(sh([P + "/Εκδόσεις/a.indd"]), [1, 2, 3], "a group with shards of its own opens whole");
  assert.deepEqual(G.shardsFor(idx, [P]).map((x) => x.p), [P, P + "/ComfyUI", P + "/Εκδόσεις", P + "/Τιμολόγια"], "the folder first, then the ones inside");
  assert.deepEqual(sh([]), []);
  assert.deepEqual(sh(null).sort(), [0, 1, 2, 3, 4]);
  // may a missing file be only unopened or cut? then "not in the copy" is unknown
  const o = Object.assign({ v: 3, shLeft: [P + "/ComfyUI"] }, idx);
  assert.equal(G.idxUnsure(o, P + "/ComfyUI/x.bin"), true);
  assert.equal(G.idxUnsure(o, P + "/Gone/x.bin"), true);
  assert.equal(G.idxUnsure(o, P + "/Εκδόσεις/x.indd"), false);
  assert.equal(G.idxUnsure({ v: 2 }, P + "/x"), false);
  assert.deepEqual(G.argPaths({ from: "a", to: "b", paths: [{ path: "c" }, "d"] }), ["a", "b", "c", "d"]);
});

function sockOf(b, KS, th, extra) {
  const s = Object.assign({ sent: [], closed: false, __g: { th: th, v: 1, at: 1 }, send(x) { this.sent.push(x); const q = JSON.parse(x); if (q.q && q.n === "_key") setTimeout(() => b.box.webSocketMessage(s, JSON.stringify({ r: q.q, ok: true, c: KS })), 1); else if (q.q && s.answer) setTimeout(() => b.box.webSocketMessage(s, JSON.stringify(Object.assign({ r: q.q }, s.answer(q)))), 1); }, close() {} }, extra || {});
  return s;
}
async function sendShards(b, sock, K, sp, gen) {
  for (let i = 0; i < sp.shards.length; i++) await b.box.webSocketMessage(sock, JSON.stringify({ fsh: await G.sealText(K, JSON.stringify(dev3().fcPack({ files: sp.shards[i] }))), g: gen, i, n: sp.shards.length }));
  await b.box.webSocketMessage(sock, JSON.stringify({ fidx: await G.sealText(K, JSON.stringify(sp.head)), g: gen, sn: sp.shards.length }));
}

test("FSH-1 relay: shards round trip; orOS closed lists the narrow folders and says what each lost", async () => {
  const w = world();
  assert.equal((await dev(w, { act: "new", th: hex(TOK) })).status, 200);
  const b = w.boxes.get(ID);
  const K = crypto.randomBytes(32), KS = b64u(K);
  const sock = sockOf(b, KS, hex(TOK));
  b.socks.push(sock);
  const t = await tokens(w);
  const sp = dev3().fcShards({ v: 1, at: 1.7e12, f: [R], q: FC.QUOTA_DEF, used: 0, files: bigTree(), od: 1 }, []);
  // a head without all its shards is not taken
  await b.box.webSocketMessage(sock, JSON.stringify({ fidx: await G.sealText(K, JSON.stringify(sp.head)), g: "A".repeat(16), sn: sp.shards.length }));
  assert.equal(await b.st.storage.get("fidx"), undefined);
  await sendShards(b, sock, K, sp, "B".repeat(16));
  const fi = await b.st.storage.get("fidx");
  assert.equal(fi.g, "B".repeat(16));
  assert.equal(fi.sn, sp.shards.length);
  assert.doesNotMatch(JSON.stringify([...b.st.kv.entries()]), /Τιμολόγια|ComfyUI/, "shards are stored sealed");
  sock.closed = true;
  await b.st.storage.put("devtools", ["files_list", "files_read"].map((n) => ({ name: n, description: "x", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } })));
  const tc = async (name, args) => (await (await call(w, "POST", "/mcp", { bearer: t.access_token, json: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args || {} } } })).json()).result;
  let r = await tc("files_list", { path: "Drive/ckDesktop/Documents/Τιμολόγια/Έσοδα" });
  assert.equal(r.isError, false, r.content[0].text);
  let o = JSON.parse(r.content[0].text);
  assert.equal(o.total, 4);
  assert.equal(o.entries[0].on_device, false);
  assert.doesNotMatch(o.note, /Left out/, "Invoices lost nothing");
  o = JSON.parse((await tc("files_list", { path: "Drive/ckDesktop/Documents/Τιμολόγια/Έξοδα" })).content[0].text);
  assert.equal(o.total, 857);
  assert.equal(o.next_offset, 200);
  o = JSON.parse((await tc("files_list", { path: "Drive/ckDesktop/Documents/Χειρόγραφα", depth: 2 })).content[0].text);
  assert.deepEqual(o.entries.map((e) => e.name), ["Μαργαρίτα Δαρζέντα", "Μαργαρίτα Δαρζέντα/0.docx", "Μαργαρίτα Δαρζέντα/1.docx", "Μαργαρίτα Δαρζέντα/2.docx"]);
  o = JSON.parse((await tc("files_list", { path: "Drive/ckDesktop/Documents" })).content[0].text);
  ["ComfyUI", "Εκδόσεις", "Τιμολόγια", "Χειρόγραφα"].forEach((n) => assert.ok(o.entries.some((e) => e.name === n && e.kind === "folder"), n));
  assert.match(o.note, /Left out of the copy for size .*ComfyUI \d+ of 60000 files/);
  o = JSON.parse((await tc("files_list", { path: "Drive/ckDesktop/Documents/ComfyUI/models/m59" })).content[0].text);
  assert.match(o.note, /ComfyUI \d+ of 60000 files/);
  r = await tc("files_read", { path: "Drive/ckDesktop/Documents/Τιμολόγια/Έσοδα/2.pdf" });
  assert.equal(r.isError, false, r.content[0].text);
  assert.match(r.content[0].text, /"path":"Drive\/ckDesktop\/Documents\/Τιμολόγια\/Έσοδα\/2\.pdf"/);
  // CPU: one call opens at most fshBytes of sealed text; the rest is named, not parsed
  const reads = [];
  const get0 = b.st.storage.get;
  b.st.storage.get = async (k) => { const v = await get0(k); if (/^(fs|x):/.test(k) && typeof v === "string") reads.push(v.length); return v; };
  const all = await b.box.readFileIndex(K, null);
  b.st.storage.get = get0;
  assert.ok(all.shLeft && all.shLeft.length > 0, "groups past the budget stay shut");
  assert.ok(all.files.length > 0);
  const opened = reads.reduce((n, x) => n + x, 0);
  assert.ok(opened <= G.GATE_LIMITS.fshBytes, "read at most the budget: " + opened);
  // a single-message index from an older orOS drops the shards
  sock.closed = false;
  await b.box.webSocketMessage(sock, JSON.stringify({ fidx: await G.sealText(K, JSON.stringify({ v: 1, at: 1, f: [R], files: [] })) }));
  assert.equal((await b.st.storage.list({ prefix: "fs:" })).size, 0);
  assert.equal((await b.st.storage.list({ prefix: "fsn:" })).size, 0);
  // and dropping the copy drops a new generation too
  await sendShards(b, sock, K, sp, "C".repeat(16));
  assert.ok((await b.st.storage.list({ prefix: "fs:" })).size > 0);
  await b.box.webSocketMessage(sock, JSON.stringify({ fdrop: 1 }));
  assert.equal((await b.st.storage.list({ prefix: "fs:" })).size, 0);
});

test("FSH-1 relay: a stranger cannot put shards; bad shard numbers are ignored", async () => {
  const w = world();
  await dev(w, { act: "new", th: hex(TOK) });
  const b = w.boxes.get(ID);
  const odd = { sent: [], __g: { th: hex("x"), v: 1, at: 1 }, send(x) { this.sent.push(x); }, close() {} };
  await b.box.webSocketMessage(odd, JSON.stringify({ fsh: "aaaa.bbbb", g: "D".repeat(16), i: 0, n: 1 }));
  assert.equal((await b.st.storage.list({ prefix: "fs" })).size, 0);
  const own = { sent: [], __g: { th: hex(TOK), v: 1, at: 1 }, send(x) { this.sent.push(x); }, close() {} };
  for (const bad of [{ i: 1, n: 1 }, { i: 0, n: 49 }, { i: -1, n: 2 }, { g: "short", i: 0, n: 1 }]) await b.box.webSocketMessage(own, JSON.stringify(Object.assign({ fsh: "aaaa.bbbb", g: "D".repeat(16) }, bad)));
  assert.equal((await b.st.storage.list({ prefix: "fs" })).size, 0);
});

test("DRV-FB: a device without orOS Drive hands the call on; with none left, the closed copy answers and says so", async () => {
  const w = world();
  assert.equal((await dev(w, { act: "new", th: hex(TOK) })).status, 200);
  const b = w.boxes.get(ID);
  const K = crypto.randomBytes(32), KS = b64u(K);
  const phone = sockOf(b, KS, hex(TOK), { answer: () => ({ ok: false, c: "__nodrive", dv: "Redmi" }) });
  phone.__g.ver = 94800;
  b.socks.push(phone);
  const t = await tokens(w);
  await b.box.webSocketMessage(phone, JSON.stringify({ fidx: await G.sealText(K, JSON.stringify({ v: 1, at: 1.7e12, od: 1, f: [R], files: [{ p: P + "/Τιμολόγια/Έσοδα/1.pdf", s: 3, m: 1.7e12, k: "pdf", v: "0123456789abcdef", o: 0 }] })) }));
  await b.box.webSocketMessage(phone, JSON.stringify({ snap: await G.sealText(K, JSON.stringify({ at: Date.now(), lv: { files: "read" }, ans: {}, dv: "ckDesktop" })) }));
  await b.st.storage.put("devtools", ["files_list", "files_read"].map((n) => ({ name: n, description: "x", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } })));
  const tc = async (name, args) => (await (await call(w, "POST", "/mcp", { bearer: t.access_token, json: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args || {} } } })).json()).result;
  let r = await tc("files_list", { path: "Drive/ckDesktop/Documents/Τιμολόγια/Έσοδα" });
  assert.equal(r.isError, false, JSON.stringify(r));
  assert.equal(JSON.parse(r.content[0].text).total, 1);
  assert.match(r.content[1].text, /The open orOS \(Redmi\) holds no orOS Drive folder.*closed copy.*made by ckDesktop/);
  // a second open orOS that holds Drive answers live
  const pc = sockOf(b, KS, hex(TOK) + "", { answer: (q) => ({ ok: true, c: JSON.stringify({ live: q.a.path }) }) });
  pc.__g.ver = 94700;
  b.socks.push(pc);
  r = await tc("files_list", { path: "Drive/ckDesktop/Documents/Τιμολόγια/Έσοδα" });
  assert.equal(r.isError, false);
  assert.deepEqual(JSON.parse(r.content[0].text), { live: "Drive/ckDesktop/Documents/Τιμολόγια/Έσοδα" });
  assert.ok(phone.sent.some((x) => /"n":"files_list"/.test(x)) && pc.sent.some((x) => /"n":"files_list"/.test(x)), "the newest asked first, then the other");
});

test("DRV-FB device wiring: only Drive paths, only when this orOS holds no Drive folder at all", () => {
  assert.match(src, /driveMiss\(q\.n, q\.a\);\n\s+\}\)\.then\(function \(miss\) \{\n\s+if \(miss\) \{ try \{ sock\.send\(JSON\.stringify\(\{ r: q\.q, ok: false, c: "__nodrive", dv: devName\(\) \}\)\)/);
  assert.match(src, /return wait\.then\(null, function \(\) \{\}\)\.then\(driveKnow\)\.then\(function \(K\) \{ return !K\.devices\.length; \}\);/);
  assert.match(src, /if \(FILE_READ\.indexOf\(name\) < 0 \|\| !isObj\(a\) \|\| typeof a\.path !== "string"\) return Promise\.resolve\(false\);/);
  assert.match(fs.readFileSync(path.join(__dirname, "..", "vault.js"), "utf8"), /odReady: function \(\) \{ return odLoad\(\); \}/);
});
