// Ζ3 (Chris 2026-11-30, «Στην καρδιά του βυθού»): thumbs saved a PNG
// into Claude/…/Proofs, and files_link on it answered "This orOS could
// not make the link (Dropbox did not take the file)". The copy starts
// 3 s after an app saves into Claude's folders and puts the same pieces
// (same names) at the same time; Dropbox refuses parallel writes (429).
// The device now waits for a running copy, reuses the copy's links for
// the same content and retries each piece (gate/filecopy.js linkFile).
// Run: node --test tests/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("fs");
const path = require("path");
const FC = require("../gate/filecopy.js");
let G;
test.before(async () => { G = await import("../relay/gate.js"); });
const hex = (b) => crypto.createHash("sha256").update(b).digest("hex");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const noWait = () => Promise.resolve();

// a Dropbox stand-in: put/share by name; `busy` writes answer 429 first
function dropbox(busy) {
  const files = new Map(), calls = { put: 0, share: 0 };
  let left = busy || 0;
  return {
    files, calls,
    put: async (name, b) => { calls.put++; if (left > 0) { left--; throw new Error("upload failed: 429"); } files.set(name, Buffer.from(b)); return true; },
    share: async (name) => { calls.share++; if (!files.has(name)) throw new Error("share failed: 409"); return "https://dl.dropboxusercontent.com/scl/fi/" + name.split("/")[1] + "/p?rlkey=k"; },
    get: (url) => files.get("GID/" + /\/fi\/([0-9a-f]{32})\//.exec(url)[1])
  };
}
// a page PNG as thumbs makes it (bytes only: the PNG signature and 2.5 MiB, three pieces)
function proofPng() {
  const b = Buffer.alloc(2.5 * 1048576, 7);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  return b;
}
// what the relay does with the device's entry: check it, fetch and open each piece
async function download(K, entryText, want, D) {
  const e = G.flinkEntry(entryText, want);
  assert.ok(e, "the relay takes the entry");
  const parts = [];
  for (let i = 0; i < e.c.length; i++) parts.push(Buffer.from(await G.openPiece(K, e.h, "c", i, D.get(e.c[i]))));
  return Buffer.concat(parts);
}

test("Ζ3 thumbs, then files_link: the proof PNG downloads as it was saved, though Dropbox was busy", async () => {
  const K = crypto.randomBytes(32), png = proofPng(), h = hex(png), D = dropbox(2);
  const r = await FC.linkFile(K, h, png, D, { gid: "GID", known: {}, wait: noWait });
  assert.equal(r.links.length, 3);
  assert.equal(D.calls.put, 5, "two refused writes were tried again");
  const p = "/internal/Claude/Γλαρόλυκοι/Στην καρδιά του βυθού/Proofs/page-1.png";
  const got = await download(K, JSON.stringify({ p, s: png.length, h, c: r.links, v: h.slice(0, 16) }), "Claude/Γλαρόλυκοι/Στην καρδιά του βυθού/Proofs/page-1.png", D);
  assert.ok(got.equals(png), "the same bytes");
});

test("Ζ3 the copy's own links are used when it already holds the content", async () => {
  const K = crypto.randomBytes(32), png = proofPng(), h = hex(png), D = dropbox(0);
  const known = FC.known({ files: [{ h, c: ["u1", "u2", "u3"] }] });
  const r = await FC.linkFile(K, h, png, D, { gid: "GID", known, wait: noWait });
  assert.deepEqual(r, { links: ["u1", "u2", "u3"], reused: true });
  assert.equal(D.calls.put, 0, "nothing uploaded again");
  // links of another piece count are not taken
  const r2 = await FC.linkFile(K, h, png, D, { gid: "GID", known: FC.known({ files: [{ h, c: ["u1"] }] }), wait: noWait });
  assert.equal(r2.reused, false);
});

test("Ζ3 a missing permission or a full Dropbox is not retried and is said in words", async () => {
  const K = crypto.randomBytes(32), b = Buffer.from("x"), h = hex(b);
  let n = 0;
  const D = { put: async () => { n++; throw new Error("dropbox-scope"); }, share: async () => "" };
  await assert.rejects(FC.linkFile(K, h, b, D, { gid: "GID", wait: noWait }), /dropbox-scope/);
  assert.equal(n, 1);
  assert.match(FC.linkWhy(new Error("dropbox-scope")), /signs in to Dropbox again/);
  assert.match(FC.linkWhy(new Error("dropbox-full")), /full/);
  assert.match(FC.linkWhy(new Error("upload failed: 429")), /busy/);
  // four tries at most
  let m = 0;
  await assert.rejects(FC.linkFile(K, h, b, { put: async () => { m++; throw new Error("upload failed: 429"); }, share: async () => "" }, { gid: "GID", wait: noWait }));
  assert.equal(m, 4);
});

test("Ζ3 wiring: fileLinkNow waits for a running copy and uses linkFile", () => {
  const g = read("gate/gate.js");
  assert.match(g, /return fcIdle\(8000\)\.then\(function \(\) \{\n\s+return FC\.linkFile\(kRaw, h, bytes, D, \{ gid: gid, known: FC\.known\(fcState\(\)\.idx\) \}\);/);
  assert.match(g, /function fcIdle\(ms\)/);
  assert.doesNotMatch(g, /Dropbox did not take the file\)\./, "the old catch-all is gone");
});
