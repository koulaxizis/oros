// GATE-APPEND (Chris 2026-12-05, inbox entry chat-20261205-3, card
// «Append και edit»): files_write modes append and edit need no
// if_version, so a change Claude leaves while orOS is closed is never
// refused by an old copy. append adds text at the end of the file as it
// is when the change runs (key: never twice); edit changes old_text found
// exactly once then. Both run as a replace (Trash + Undo).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const F = require("../assistant/claudefiles.js");

const NOW = 1790000000000;
const INBOX = "/internal/Claude/Κοινό";
const FOLDERS = F.cleanFolders([INBOX]);
function disk(init) {
  const files = new Map(), dirs = new Set(["/internal"]);
  let t = 1000;
  function mkdirp(p) { const s = p.split("/"); for (let i = 2; i <= s.length; i++) dirs.add(s.slice(0, i).join("/")); }
  Object.keys(init).forEach((p) => { mkdirp(p.slice(0, p.lastIndexOf("/"))); files.set(p, { text: init[p], mtime: t++ }); });
  return {
    stat: async (p) => files.has(p) ? { dir: false, size: Buffer.byteLength(files.get(p).text), mtime: files.get(p).mtime } : dirs.has(p) ? { dir: true, size: 0, mtime: null } : Promise.reject(new Error("ENOENT")),
    writeText: async (p, s) => { mkdirp(p.slice(0, p.lastIndexOf("/"))); files.set(p, { text: s, mtime: t++ }); },
    rm: async (p) => { files.delete(p); },
    mv: async (a, b) => { mkdirp(b.slice(0, b.lastIndexOf("/"))); files.set(b, { text: files.get(a).text, mtime: t++ }); files.delete(a); },
    files, dirs
  };
}
const verOf = (fs) => async (p) => crypto.createHash("sha256").update(fs.files.get(p).text).digest("hex").slice(0, 16);
async function cur(fs, p) {
  let st = null;
  try { st = await fs.stat(p); } catch (e) { st = null; }
  return { st, v: st && !st.dir ? await verOf(fs)(p) : "", text: st && !st.dir ? fs.files.get(p).text : null };
}
const P = INBOX + "/inbox/orOS.md";

test("append: adds at the end of the file as it is now, a new line first, no if_version", async () => {
  const fs = disk({ [P]: "# Inbox\n## one\nStatus: NEW" });
  const p = F.planWrite({ path: "Claude/Κοινό/inbox/orOS.md", mode: "append", text: "\n## two\nStatus: NEW\n" }, await cur(fs, P), FOLDERS, NOW, () => "aaaa1111");
  assert.equal(p.ok, true, p.err);
  const r = await F.run(fs, [p.step], verOf(fs));
  assert.equal(r.fail, "");
  assert.equal(fs.files.get(P).text, "# Inbox\n## one\nStatus: NEW\n\n## two\nStatus: NEW\n");
  // the old content is in Files' Trash and Undo brings it back
  assert.ok([...fs.files.entries()].some(([k, f]) => k.startsWith("/internal/.trash/") && f.text === "# Inbox\n## one\nStatus: NEW"));
  const u = await F.undo(fs, r.done, verOf(fs), NOW + 1, () => "bbbb2222");
  assert.equal(u.ok, true, u.err);
  assert.equal(fs.files.get(P).text, "# Inbox\n## one\nStatus: NEW");
});

test("append: no file yet = made; a file ending in a new line gets none more", async () => {
  const fs = disk({ [INBOX + "/log.txt"]: "a\n" });
  const made = F.planWrite({ path: INBOX + "/inbox/New.md", mode: "append", text: "first" }, await cur(fs, INBOX + "/inbox/New.md"), FOLDERS, NOW);
  assert.equal(made.step.k, "make");
  await F.run(fs, [made.step], verOf(fs));
  assert.equal(fs.files.get(INBOX + "/inbox/New.md").text, "first");
  const p = F.planWrite({ path: INBOX + "/log.txt", mode: "append", text: "b\n" }, await cur(fs, INBOX + "/log.txt"), FOLDERS, NOW);
  assert.equal(p.step.text, "a\nb\n");
});

test("append: key makes a retry safe (nothing added twice)", async () => {
  const fs = disk({ [P]: "x\n## 16:25 · id orOS-20261205-2\nStatus: NEW\n" });
  const a = { path: P, mode: "append", key: "orOS-20261205-2", text: "## 16:25 · id orOS-20261205-2\nStatus: NEW\n" };
  const p = F.planWrite(a, await cur(fs, P), FOLDERS, NOW);
  assert.deepEqual(p, { ok: true, step: null, already: true });
  assert.match(F.planWrite(Object.assign({}, a, { key: "other-id" }), await cur(fs, P), FOLDERS, NOW).err, /key must appear in the text/);
  assert.match(F.planWrite(Object.assign({}, a, { key: "" }), await cur(fs, P), FOLDERS, NOW).err, /key must be a short text/);
});

test("append: the text changed between plan and run (another device) wins: nothing is written", async () => {
  const fs = disk({ [P]: "one" });
  const p = F.planWrite({ path: P, mode: "append", text: "two" }, await cur(fs, P), FOLDERS, NOW);
  await fs.writeText(P, "one + owner");
  const r = await F.run(fs, [p.step], verOf(fs));
  assert.match(r.fail, /changed/);
  assert.equal(fs.files.get(P).text, "one + owner");
});

test("append and edit: structured kinds, non-text, big files and wrong arguments are refused", async () => {
  const fs = disk({ [INBOX + "/a.json"]: "{}", [INBOX + "/b.md"]: "x" });
  assert.match(F.planWrite({ path: INBOX + "/a.json", mode: "append", text: "x" }, await cur(fs, INBOX + "/a.json"), FOLDERS, NOW).err, /\.json file/);
  assert.match(F.planWrite({ path: INBOX + "/p.pdf", mode: "append", text: "x" }, { st: null }, FOLDERS, NOW).err, /not a text file/);
  assert.match(F.planWrite({ path: INBOX + "/b.md", mode: "append", text: "x".repeat(70000) }, await cur(fs, INBOX + "/b.md"), FOLDERS, NOW).err, /at most 65536/);
  assert.match(F.planWrite({ path: INBOX + "/b.md", mode: "append", text: "" }, await cur(fs, INBOX + "/b.md"), FOLDERS, NOW).err, /text must be the text to add/);
  assert.match(F.planWrite({ path: INBOX + "/b.md", mode: "append", text: "x" }, { st: { dir: false, size: 2000000 }, v: "", text: null }, FOLDERS, NOW).err, /up to 1048576/);
  assert.match(F.planWrite({ path: INBOX + "/b.md", mode: "append", text: "x".repeat(60000) }, { st: { dir: false, size: 1000000 }, v: "a", text: "y".repeat(1000000) }, FOLDERS, NOW).err, /would be/);
  assert.match(F.planWrite({ path: INBOX + "/b.md", mode: "edit", text: "x" }, await cur(fs, INBOX + "/b.md"), FOLDERS, NOW).err, /not text/);
  assert.match(F.planWrite({ path: "/internal/Notes/x.md", mode: "append", text: "x" }, { st: null }, FOLDERS, NOW).err, /outside/);
  assert.match(F.planWrite({ path: INBOX + "/b.md", mode: "sideways", text: "x" }, await cur(fs, INBOX + "/b.md"), FOLDERS, NOW).err, /append or edit/);
});

test("edit: old_text found exactly once is changed; 0 or 2+ times changes nothing", async () => {
  const fs = disk({ [P]: "## a · id k-1\nStatus: NEW\n## b · id k-2\nStatus: NEW\n" });
  const ok = F.planWrite({ path: P, mode: "edit", old_text: "id k-1\nStatus: NEW", new_text: "id k-1\nStatus: DONE 2026-12-05" }, await cur(fs, P), FOLDERS, NOW);
  assert.equal(ok.ok, true, ok.err);
  await F.run(fs, [ok.step], verOf(fs));
  assert.equal(fs.files.get(P).text, "## a · id k-1\nStatus: DONE 2026-12-05\n## b · id k-2\nStatus: NEW\n");
  assert.match(F.planWrite({ path: P, mode: "edit", old_text: "Status:", new_text: "" }, await cur(fs, P), FOLDERS, NOW).err, /more than once/);
  assert.match(F.planWrite({ path: P, mode: "edit", old_text: "nope", new_text: "" }, await cur(fs, P), FOLDERS, NOW).err, /not found/);
  assert.match(F.planWrite({ path: INBOX + "/none.md", mode: "edit", old_text: "a", new_text: "b" }, { st: null }, FOLDERS, NOW).err, /not there to edit/);
  assert.match(F.planWrite({ path: P, mode: "edit", old_text: "", new_text: "b" }, await cur(fs, P), FOLDERS, NOW).err, /old_text must be/);
});

test("append and edit never make a conflict copy (applied to the file as it is then)", () => {
  const st = { dir: false, size: 3 };
  assert.equal(F.writeConflict({ mode: "append" }, { st, v: "bbbbbbbbbbbbbbbb" }), false);
  assert.equal(F.writeConflict({ mode: "edit" }, { st: null }), false);
});

test("relay: closed append/edit are checked without the copy's version, and only for a newer orOS", async () => {
  const G = await import("../relay/gate.js");
  const idx = { f: [INBOX], w: 1, files: [{ p: P, v: "0bd977ef1dbbf91c" }] };
  assert.equal(G.fileChangeCheck(idx, "files_write", { path: "Claude/Κοινό/inbox/orOS.md", mode: "append", text: "## x · id k-3\n", key: "k-3" }), null);
  assert.equal(G.fileChangeCheck(idx, "files_write", { path: "Claude/Κοινό/inbox/New.md", mode: "append", text: "x" }), null, "a file not in the copy yet");
  assert.equal(G.fileChangeCheck(idx, "files_write", { path: P, mode: "edit", old_text: "Status: NEW", new_text: "Status: DONE" }), null);
  assert.match(G.fileChangeCheck(idx, "files_write", { path: P, mode: "append", text: "x", key: "y" }), /key must be/);
  assert.match(G.fileChangeCheck(idx, "files_write", { path: P, mode: "append" }), /text must be the text to add/);
  assert.match(G.fileChangeCheck(idx, "files_write", { path: P, mode: "edit", text: "x" }), /not text/);
  assert.match(G.fileChangeCheck(idx, "files_write", { path: INBOX + "/a.json", mode: "append", text: "x" }), /\.json file/);
  assert.match(G.fileChangeCheck(idx, "files_write", { path: "/internal/Notes/x.md", mode: "append", text: "x" }), /outside the folders/);
  assert.match(G.fileChangeCheck(idx, "files_write", { path: P, mode: "replace", text: "x", if_version: "1111111111111111" }), /in the copy, not/, "replace still checks the version");
  assert.equal(G.minVer("files_write", { mode: "append" }), G.APPEND_MV);
  assert.equal(G.minVer("files_write", { mode: "edit" }), G.APPEND_MV);
  assert.equal(G.minVer("files_write", { mode: "replace" }), 0);
});

// GATE-STALE (2026-12-08): a queued append/edit whose Drive pass has not
// ended within the wait is no longer applied to this device's old copy.
test("gate: a queued append/edit is not applied to an old copy; it stays queued and runs after the pass", () => {
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "gate", "gate.js"), "utf8");
  const fresh = src.slice(src.indexOf("function vaultSince("), src.indexOf("var STALE_TXT"));
  assert.match(fresh, /Date\.now\(\) >= until\) \{ done\(false\); return; \}/, "the wait ends as not fresh");
  assert.doesNotMatch(fresh, /Date\.now\(\) >= until\) \{ done\(\); return; \}/, "never as if fresh");
  const call = src.slice(src.indexOf("return vaultFresh(x).then("), src.indexOf("return run(x.n, x.a, { at: at, q: 1 });"));
  assert.match(call, /if \(!fresh\) staleKeep\(sock, it, mine\);/);
  const keep = src.slice(src.indexOf("function staleKeep("), src.indexOf("function staleLater("));
  assert.match(keep, /clm: it\.id, rel: 1/, "the claim goes back");
  assert.match(keep, /staleLater\(it\);\s*throw KEEP;/, "kept queued, retried here after the pass");
  const later = src.slice(src.indexOf("function staleLater("), src.indexOf("function queueSettled("));
  assert.match(later, /vaultState\(staleFrom\) !== "fresh"/);
  assert.match(later, /applyQueue\(ws, JSON\.stringify\(\{ cq: items \}\)\)/);
});

// GATE-FRESH (2026-12-15): fresh = a Drive pass that STARTED after the
// change came; live appends/edits wait for one too, and without one
// nothing is written (a just-updated orOS, asked first as the newest,
// appended to nine inbox files on two-day-old copies).
function freshKit(status, pathFresh) {
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "gate", "gate.js"), "utf8");
  const head = src.slice(src.indexOf("  var PAGE_T0 = Date.now()"), src.indexOf("  var STALE_TXT"));
  const syncs = [];
  const root = { orosVault: { status: () => status.now, sync: (r) => { syncs.push(r); return Promise.resolve(); } },
    OrosClaudeFiles: { normPath: (p) => (p ? "/internal/" + p : "") } };
  if (pathFresh) root.orosVault.pathFresh = pathFresh;
  const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const kit = new Function("root", "isObj", head + "; return { vaultState, vaultSince, vaultFresh, isAddEdit, fileFresh, addEditFresh, PAGE_T0 };")(root, isObj);
  return Object.assign(kit, { syncs });
}
test("gate fresh: only a pass that started after the change counts; an older pass, even one ending later, does not", () => {
  const st = { now: { usable: true, busy: false, lastOkAt: 2000, lastOkStartAt: 1000 } };
  const K = freshKit(st);
  assert.equal(K.vaultState(1000), "fresh");
  assert.notEqual(K.vaultState(1500), "fresh", "the pass started before the change: its pull may be older");
  st.now = { usable: false };
  assert.equal(K.vaultState(1500), "fresh", "no usable Drive: nothing to wait for");
  st.now = { usable: true, lastOkAt: 2000 };              // an older vault.js without lastOkStartAt
  assert.equal(K.vaultState(1500), "fresh");
  assert.notEqual(K.vaultState(2500), "fresh");
  assert.equal(K.isAddEdit("files_write", { mode: "append" }), true);
  assert.equal(K.isAddEdit("files_write", { mode: "replace" }), false, "replace keeps its version check");
});
test("gate fresh: the wait asks for a pass, ends true once one started after the change, false when none comes", async () => {
  const st = { now: { usable: true, busy: false, lastOkAt: 1, lastOkStartAt: 1 } };
  const K = freshKit(st);
  assert.equal(await K.vaultSince(Date.now(), 0), false, "no pass since: not fresh, nothing written");
  assert.ok(K.syncs.length === 0 || K.syncs.every((r) => r === "gate"));
  const t = Date.now();
  const p = K.vaultSince(t, 5000);
  st.now = { usable: true, busy: false, lastOkAt: t + 10, lastOkStartAt: t + 1 };
  assert.equal(await p, true);
  assert.equal(await K.vaultFresh({ n: "files_write", a: { mode: "replace" } }), true, "replace does not wait");
});
test("gate fresh: a LIVE append/edit waits for the pass and writes nothing without it", () => {
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "gate", "gate.js"), "utf8");
  const call = src.slice(src.indexOf("function callRun("), src.indexOf("/* ---------- API for Settings"));
  assert.match(call, /isAddEdit\(q\.n, q\.a\) \? addEditFresh\(q\.a, Date\.now\(\), LIVE_WAIT_MS\)/);
  assert.match(call, /ok \? run\(q\.n, q\.a\) : \{ ok: false, c: STALE_TXT \}/);
  assert.match(src, /LIVE_WAIT_MS = 15000/, "inside the box's 25 s for a live call");
});

// GATE-PATH (2026-12-19): on a computer with a big orOS Drive a whole pass
// did not fit in a live call and every live append was refused; one file
// that is as the cloud has it needs no pass.
test("gate path: a file as the cloud has it is written at once, without a pass", async () => {
  const st = { now: { usable: true, busy: true, lastOkAt: 1, lastOkStartAt: 1 } };   // a long pass runs
  const asked = [];
  const K = freshKit(st, (p) => { asked.push(p); return Promise.resolve("fresh"); });
  const t0 = Date.now();
  assert.equal(await K.addEditFresh({ path: "Claude/Κοινό/inbox/orOS.md", mode: "append" }, t0, 15000), true);
  assert.ok(Date.now() - t0 < 1000, "no wait for the pass");
  assert.deepEqual(asked, ["/internal/Claude/Κοινό/inbox/orOS.md"]);
  assert.equal(K.syncs.length, 0, "no pass asked for");
  assert.equal(await K.vaultFresh({ n: "files_write", a: { path: "Claude/x.md", mode: "edit" } }), true, "queued ones too");
});
test("gate path: a file the cloud changed waits for a pass (asked for at once), and nothing is written without one", async () => {
  const st = { now: { usable: true, busy: false, lastOkAt: 1, lastOkStartAt: 1 } };
  const K = freshKit(st, () => Promise.resolve("stale"));
  assert.equal(await K.addEditFresh({ path: "Claude/a.md", mode: "append" }, Date.now(), 0), false);
  assert.ok(K.syncs.includes("gate"), "the pass is asked for");
  const t0 = Date.now();
  const p = K.addEditFresh({ path: "Claude/a.md", mode: "append" }, t0, 5000);
  setTimeout(() => { st.now = { usable: true, busy: false, lastOkAt: Date.now(), lastOkStartAt: t0 + 1 }; }, 50);
  assert.equal(await p, true, "a pass that started after the call ends: fresh");
  const slow = freshKit(st, () => new Promise(() => {}));        // never answers
  assert.equal(await slow.fileFresh({ path: "Claude/a.md" }, 30), false, "bounded by the time left");
  const old = freshKit(st);                                        // an older vault.js without pathFresh
  assert.equal(await old.fileFresh({ path: "Claude/a.md" }, 30), false, "older vault: the pass decides, as before");
  const err = freshKit(st, () => Promise.reject(new Error("offline")));
  assert.equal(await err.fileFresh({ path: "Claude/a.md" }, 1000), false, "an error is never fresh");
});
