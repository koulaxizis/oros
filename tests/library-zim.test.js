// Library KIWIX-1: offline encyclopedias. library/zim.js against ZIM
// archives written by the real libzim (tests/fixtures/zim, made with
// python-libzim: zstd and uncompressed, new namespace scheme), and an
// old-scheme archive (A/ namespace, header title list, 8-byte cluster
// offsets) written here byte by byte from the format.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const Z = require("../library/zim.js");
const fzstd = require("../vendor/fzstd/fzstd.umd.js");
const ROOT = path.join(__dirname, "..");
const read = (b) => (off, len) => b.subarray(off, off + len);
const fixture = (n) => fs.readFileSync(path.join(__dirname, "fixtures", "zim", n));
const text = (b) => new TextDecoder().decode(b);
const opts = { zstd: (b) => fzstd.decompress(b) };

for (const name of ["small-zstd.zim", "small-none.zim"]) {
  test("zim: " + name + " (real libzim) opens, finds, follows redirects, suggests", async () => {
    const a = await Z.open(read(fixture(name)), opts);
    assert.equal(a.major, 6);
    assert.equal(a.newNs, true);
    assert.equal(await a.meta("Title"), "Test encyclopedia");
    assert.equal(await a.meta("Language"), "eng");
    assert.equal(await a.meta("Nope"), "");
    const m = await a.main();
    assert.equal(m.key, "C/Home");
    assert.match(text(await a.content(m)), /<h1>Welcome<\/h1>/);
    const r = await a.resolve("C/Athens_(city)");
    assert.equal(r.key, "C/Athens");
    assert.match(text(await a.content(r)), /Old city\. Old city\./);
    assert.equal((await a.entry("C/Café")).title, "Café");
    assert.equal((await a.entry("C/_assets_/dot.png")).mime, "image/png");
    assert.equal((await a.content(await a.entry("C/_assets_/dot.png")))[1], 0x50);   // "PNG"
    assert.equal(await a.entry("C/Nothing"), null);
    assert.equal(await a.entry("bad"), null);
    assert.deepEqual((await a.suggest("ath", 10)).map((e) => e.title), ["Athens", "Athens (city)", "Athina"]);
    assert.deepEqual((await a.suggest("αθ", 5)).map((e) => e.title), ["Αθήνα"]);
    assert.deepEqual((await a.suggest("", 5)), []);
    // pictures and styles are not front articles: never suggested
    assert.deepEqual((await a.suggest("_assets", 5)), []);
    const rnd = await a.random();
    assert.ok(rnd && rnd.mime.startsWith("text/html") && rnd.redirect < 0);
  });
}

test("zim: ZIM-FAST lookups read aligned blocks once and answer like direct reads", async () => {
  const b = fixture("small-zstd.zim");
  let calls = 0, big = 0;
  const counted = (off, len) => { calls++; if (len > 64 * 1024) big++; return b.subarray(off, off + len); };
  const a = await Z.open(counted, opts), d = await Z.open(read(b), Object.assign({ blocks: false }, opts));
  const keys = ["C/Home", "C/Athens", "C/Café", "C/Nothing", "C/_assets_/dot.png"];
  for (let i = 0; i < 300; i += 7) keys.push("C/Page_" + String(i).padStart(4, "0"));
  const after = calls;
  for (const k of keys) {
    const x = await a.entry(k), y = await d.entry(k);
    assert.equal(x && x.key, y && y.key, k);
    if (x && x.cluster >= 0) assert.deepEqual(await a.content(x), await d.content(y), k);
  }
  // the whole archive is two blocks: every pointer and entry came from them
  assert.ok(calls - after <= 2 + 16, "reads: " + (calls - after));
  const again = calls;
  for (const k of keys) await a.entry(k);
  assert.equal(calls, again, "a key looked up before costs no read");
  assert.ok(big <= 4, "only clusters are read whole");
});

test("zim: many clusters, kept four at a time, every page reads back", async () => {
  const a = await Z.open(read(fixture("small-zstd.zim")), opts);
  assert.ok(a.clusters > 10);
  for (let i = 0; i < 300; i += 37) {
    const k = "C/Page_" + String(i).padStart(4, "0");
    assert.match(text(await a.content(await a.entry(k))), new RegExp("^<p>page " + i + " "));
  }
  assert.deepEqual((await a.suggest("page 01", 3)).map((e) => e.title), ["Page 0100", "Page 0101", "Page 0102"]);
});

// ---------- an old-scheme archive, written here ----------
function u32(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }
function u64(n) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; }
function oldArchive({ compression = 1, magic = 72173914 } = {}) {
  const mimes = ["text/html", "image/png"];
  // entries sorted by ns + path: A/Alpha, A/Beta (redirect → Alpha), A/Loop1 → Loop2 → Loop1, I/pic.png, M/Title
  const blobs = [Buffer.from('<p>Alpha <a href="../I/pic.png">pic</a></p>'), Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.from("Old encyclopedia")];
  const list = [
    { ns: "A", path: "Alpha", title: "", mime: 0, blob: 0 },
    { ns: "A", path: "Beta", title: "Beta page", redirect: 0 },
    { ns: "A", path: "Loop1", title: "", redirect: 3 },
    { ns: "A", path: "Loop2", title: "", redirect: 2 },
    { ns: "I", path: "pic.png", title: "", mime: 1, blob: 1 },
    { ns: "M", path: "Title", title: "", mime: 0, blob: 2 },
  ];
  const mimeList = Buffer.concat([...mimes.map((m) => Buffer.from(m + "\0")), Buffer.from("\0")]);
  const dirents = list.map((e) => {
    const head = Buffer.alloc(8);
    head.writeUInt16LE(e.redirect !== undefined ? 0xffff : e.mime, 0);
    head[2] = 0; head[3] = e.ns.charCodeAt(0);
    const mid = e.redirect !== undefined ? u32(e.redirect) : Buffer.concat([u32(0), u32(e.blob)]);
    return Buffer.concat([head, mid, Buffer.from(e.path + "\0" + e.title + "\0")]);
  });
  // one cluster, extended (8-byte offsets)
  const n = blobs.length + 1;
  let at = n * 8;
  const offs = [];
  for (const b of blobs) { offs.push(at); at += b.length; }
  offs.push(at);
  const cluster = Buffer.concat([Buffer.from([compression | 16]), ...offs.map(u64), ...blobs]);
  const mimePos = 80;
  let pos = mimePos + mimeList.length;
  const direntPos = [];
  for (const d of dirents) { direntPos.push(pos); pos += d.length; }
  const pathPtr = pos; pos += list.length * 8;
  // title order: A/Alpha, A/Beta page, A/Loop1, A/Loop2, I/pic.png, M/Title
  const titlePtr = pos; pos += list.length * 4;
  const clusterPtr = pos; pos += 8;
  const clusterPos = pos; pos += cluster.length;
  const checksum = pos;
  const header = Buffer.concat([u32(magic), Buffer.from([5, 0, 0, 0]), Buffer.alloc(16, 7), u32(list.length), u32(1),
    u64(pathPtr), u64(titlePtr), u64(clusterPtr), u64(mimePos), u32(0), u32(0xffffffff), u64(checksum)]);
  return Buffer.concat([header, mimeList, ...dirents, ...direntPos.map(u64), ...[0, 1, 2, 3, 4, 5].map(u32), u64(clusterPos), cluster, Buffer.alloc(16)]);
}

test("zim: an old-scheme archive (A/ articles, I/ pictures, title list, 8-byte offsets)", async () => {
  const a = await Z.open(read(oldArchive()), opts);
  assert.equal(a.major, 5);
  assert.equal(a.newNs, false);
  assert.equal(a.articleNs, "A");
  assert.equal(await a.meta("Title"), "Old encyclopedia");
  assert.equal((await a.main()).key, "A/Alpha");
  assert.equal((await a.resolve("A/Beta")).key, "A/Alpha");
  assert.equal((await a.entry("A/Beta")).title, "Beta page");
  assert.equal(await a.resolve("A/Loop1"), null, "a redirect loop ends");
  assert.deepEqual([...(await a.content(await a.entry("I/pic.png")))], [0x89, 0x50, 0x4e, 0x47]);
  assert.deepEqual((await a.suggest("b", 5)).map((e) => e.title), ["Beta page"]);
  assert.deepEqual((await a.suggest("pic", 5)), [], "pictures are not articles");
});

test("zim: refuses what it cannot read, with a code", async () => {
  await assert.rejects(Z.open(read(oldArchive({ magic: 1234 })), opts), (e) => e.code === "notzim");
  await assert.rejects(Z.open(read(Buffer.alloc(10)), opts), (e) => e.code === "notzim");
  const xz = await Z.open(read(oldArchive({ compression: 4 })), opts);
  await assert.rejects(xz.content(await xz.entry("A/Alpha")), (e) => e.code === "xz");
  const noZstd = await Z.open(read(fixture("small-zstd.zim")), {});
  await assert.rejects(noZstd.main().then((m) => noZstd.content(m)), (e) => e.code === "zstd");
  // a cluster whose offsets point outside it
  assert.throws(() => Z.parseCluster(new Uint8Array([1, 200, 0, 0, 0])), (e) => e.code === "bad");
  assert.throws(() => Z.parseCluster(new Uint8Array([2, 4, 0, 0, 0])), (e) => e.code === "compression");
});

test("zim: the Library screen is wired, cleaned and translated", () => {
  const html = fs.readFileSync(path.join(ROOT, "library/index.html"), "utf8");
  const zi = html.indexOf('src="zim.js?'), zv = html.indexOf('src="zimview.js?'), san = html.indexOf('src="sanitize.js?');
  assert.ok(san > 0 && zi > san && zv > zi, "sanitize, then zim, then zimview");
  for (const id of ["zim-shelf", "zim", "zm-close", "zm-q", "zm-sug", "zm-frame", "zm-home", "zm-rand", "zm-prev", "zm-next"]) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  const view = fs.readFileSync(path.join(ROOT, "library/zimview.js"), "utf8");
  assert.match(view, /default-src 'none'/, "pages under a no-script CSP");
  assert.match(view, /S\.prepare\(text, base\)/, "every page goes through sanitize.js");
  assert.doesNotMatch(view, /\.(innerHTML|outerHTML)\s*\+?=/, "no HTML written from values (icons are parsed SVG)");
  assert.match(view, /noopener,noreferrer/);
  global.window = {};
  require("../library/strings.js");
  const S = global.window.LIB_STRINGS;
  const keys = Object.keys(S.en).filter((k) => k.startsWith("zim.") || k === "add.zim");
  assert.ok(keys.length >= 30);
  for (const k of keys) assert.ok(S.el[k] && S.el[k] !== S.en[k], "el " + k);
  for (const k of view.match(/t\("(zim\.[\w.]+)"/g).map((s) => s.slice(3, -1))) assert.ok(S.en[k], "used key " + k);
});
