// MU-DLNA / MU-CD (2026-12-05): media servers of the home network and
// audio CDs in Music, through orOS Bridge 0.12.0 (servers.js section
// 8b, drivers dlna + cd). A fake bridge answers on a fake WebSocket.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const C = require(path.join(__dirname, "..", "music/core.js")).OrosMusicCore;
const S = require(path.join(__dirname, "..", "music/servers.js"));

const store = {};
globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };

function orf1(offset, bytes) {
  const b = new Uint8Array(12 + bytes.length), dv = new DataView(b.buffer);
  b.set([79, 82, 70, 49]); dv.setUint32(4, offset, true); dv.setUint32(8, bytes.length, true); b.set(bytes, 12);
  return b.buffer;
}
// The test disc: the MusicBrainz documentation's six tracks.
const OFFS = [150, 44942, 61305, 72755, 96360, 130485], LEAD = 242457;
const TOC = { first: 1, last: 6, leadout: LEAD - 150,
  tracks: OFFS.map((o, i) => ({ n: i + 1, start: o - 150, sectors: (i < 5 ? OFFS[i + 1] : LEAD) - o, audio: true, seconds: 10 })) };
const SONG = new Uint8Array(5000).map((_, i) => i & 255);
const KEY = "0123456789abcdef";

const bridge = { sent: [], known: false, paired: false, media: true };
class FakeWS {
  constructor(url) {
    assert.equal(url, "ws://127.0.0.1:47621/");
    this.readyState = 0;
    setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); this.msg({ event: "hello", cast: true, media: bridge.media, cd: true }); }, 1);
  }
  msg(o) { this.onmessage && this.onmessage({ data: typeof o === "string" ? o : JSON.stringify(o) }); }
  bin(b) { this.onmessage && this.onmessage({ data: b }); }
  close() { this.readyState = 3; this.onclose && this.onclose(); }
  send(s) {
    const j = JSON.parse(s); bridge.sent.push(j);
    const ok = (o) => setTimeout(() => this.msg(Object.assign({ id: j.id, ok: true }, o)), 1);
    const no = (code) => setTimeout(() => this.msg({ id: j.id, ok: false, error: code, code }), 1);
    if (j.op === "auth") return j.token === "T0K" ? ok({}) : no("auth");
    if (j.op === "pair") return j.code ? (j.code === "123456" ? ok({ token: "T0K" }) : no("code")) : ok({});
    if (j.op === "mediaServers") return ok({ servers: [{ id: "upnp:uuid:nas-1", name: "NAS", vendor: "Syn", model: "DS" }, { id: "http://evil", name: "x" }] });
    if (j.op === "mediaBrowse") {
      bridge.known = true;
      return ok({ total: 2, folders: [{ id: "64$1", name: "Albums", count: 3 }], songs: [{ key: KEY, title: "Ένα", artist: "Α", album: "Β", track: 2, duration: 61.4, mime: "audio/mpeg" }, { key: "nothex", title: "bad" }] });
    }
    if (j.op === "mediaRead") {
      if (!bridge.known) return no("notfound");
      const part = SONG.subarray(j.offset, j.offset + Math.min(j.length, 2000));
      setTimeout(() => { this.bin(orf1(j.offset, part)); this.msg({ id: j.id, ok: true, size: SONG.length, offset: j.offset, length: part.length }); }, 1);
      return;
    }
    if (j.op === "cdDrives") return ok({ drives: [{ id: "cd:D:", name: "DVD RW (D:)", disc: true }] });
    if (j.op === "cdToc") return ok(TOC);
    if (j.op === "cdRead") {
      const pcm = new Uint8Array(8).fill(7);
      setTimeout(() => { this.bin(orf1(j.offset, pcm)); this.msg({ id: j.id, ok: true, size: 8, offset: j.offset, length: 8 }); }, 1);
      return;
    }
    no("other");
  }
}
globalThis.WebSocket = FakeWS;

test("MusicBrainz disc id of the test disc, and the lookup address", () => {
  assert.equal(S.discId(TOC), "7lAd6g1Tu2xcmnh41d6rlq1cTAs-");
  assert.equal(S.cdLookupUrl(TOC), "https://musicbrainz.org/ws/2/discid/7lAd6g1Tu2xcmnh41d6rlq1cTAs-?inc=recordings+artist-credits&cdstubs=no&fmt=json&toc=1+6+242457+150+44942+61305+72755+96360+130485");
  // an enhanced CD: the data track after the audio ends the audio 11400 sectors early
  const e = JSON.parse(JSON.stringify(TOC));
  e.tracks.push({ n: 7, start: LEAD - 150 + 11400, sectors: 9000, audio: false });
  e.leadout = LEAD - 150 + 20400;
  assert.equal(S.discId(e), S.discId(TOC));
  assert.equal(S.discId({ tracks: [] }), "");
  assert.deepEqual(S.sha1([97, 98, 99]).map((x) => x.toString(16).padStart(2, "0")).join(""), "a9993e364706816aba3e25717850c26c9cd0d89d");
});

test("MusicBrainz answer → album, artist, year, titles; CD track refs carry the disc", () => {
  const id = S.discId(TOC);
  const j = { releases: [{ title: "Δίσκος", date: "1999-04-01", "artist-credit": [{ name: "A", joinphrase: " & " }, { name: "B" }],
    media: [{ discs: [{ id: "other" }], tracks: [] }, { discs: [{ id }], tracks: [{ position: 1, title: "Πρώτο" }, { position: 2, title: "Second", "artist-credit": [{ name: "C" }] }] }] }] };
  const m = S.cdParse(j, id);
  assert.equal(m.album, "Δίσκος"); assert.equal(m.artist, "A & B"); assert.equal(m.year, 1999);
  assert.deepEqual(m.titles[2], { t: "Second", a: "C" });
  assert.equal(S.cdParse({ releases: [] }, id), null);
  const r = S.cdSong("abc123def456", "cd:D:", id, 1, m, 10);
  assert.equal(r.t, "Πρώτο"); assert.equal(r.a, "A & B"); assert.equal(r.al, "Δίσκος"); assert.equal(r.n, 1);
  assert.deepEqual(S.cdSplit(r.ii), { drive: "cd:D:", n: 1, id });
  assert.equal(S.cdSong("abc123def456", "cd:D:", id, 3, null, 0).t, "CD 03");
  assert.equal(S.cdSplit("cd:D:|1|short"), null);
});

test("WAV from CD audio: right header, UTF-8 INFO tags that Music reads back", () => {
  const head = S.wavHead(4, { t: "Καλημέρα", a: "Άρτιστ", al: "Δίσκος", n: 3, y: 1999 });
  const b = new Uint8Array(head.length + 4); b.set(head);
  const dv = new DataView(b.buffer);
  assert.equal(dv.getUint32(4, true), b.length - 8);
  assert.equal(dv.getUint32(24, true), 44100);
  const tg = C.parseWav(b, b.length, "auto");
  assert.equal(tg.t, "Καλημέρα"); assert.equal(tg.a, "Άρτιστ"); assert.equal(tg.al, "Δίσκος"); assert.equal(tg.n, "3"); assert.equal(tg.y, "1999");
  assert.ok(Math.abs(tg.dur - 4 / 176400) < 1e-9);
});

test("bridge lists are cleaned; ORF1 blocks are checked", () => {
  assert.deepEqual(S.dlServers([{ id: "upnp:uuid:1", name: "", vendor: "V", model: "M" }, { id: "upnp:uuid:1" }, { id: "x" }, null]),
    [{ id: "upnp:uuid:1", name: "V M", sub: "V M" }]);
  assert.deepEqual(S.cdDrives([{ id: "cd:/dev/sr0", disc: 1 }, { id: "/dev/sda" }]), [{ id: "cd:/dev/sr0", name: "/dev/sr0", disc: false }]);
  const b = S.brBlock(orf1(7, new Uint8Array([1, 2])));
  assert.equal(b.offset, 7); assert.deepEqual([...b.data], [1, 2]);
  assert.equal(S.brBlock(new Uint8Array(12).buffer), null);
  const bad = new Uint8Array(orf1(0, new Uint8Array([1]))); new DataView(bad.buffer).setUint32(8, 9, true);
  assert.equal(S.brBlock(bad.buffer), null);
  assert.equal(S.normServer({ id: "abc123def456", ty: "dlna", n: "NAS" }), null);
  assert.equal(S.normServer({ id: "abc123def456", ty: "dlna", n: "NAS", ud: "upnp:uuid:nas-1" }).ud, "upnp:uuid:nas-1");
  assert.equal(S.normServer({ id: "abc123def456", ty: "cd", n: "CD" }).b, "");
});

test("pairing, a DLNA server, its folder and a song read in blocks (folder listed again after a bridge restart)", async () => {
  assert.equal(await S.bridge.connect("media"), "pair");
  await S.bridge.pair("media");
  await assert.rejects(S.bridge.sendCode("999999"), (e) => e.code === "code");
  await S.bridge.sendCode("12 34 56");
  assert.equal(store["oros-studio-bridge"], "T0K");
  const srv = await S.connect({ ty: "dlna", n: "", ud: "upnp:uuid:nas-1" });
  assert.equal(srv.ty, "dlna"); assert.equal(srv.n, "DLNA"); assert.equal(srv.b, "");
  await assert.rejects(S.connect({ ty: "dlna", ud: "upnp:uuid:gone" }), (e) => e.code === "nodlna");
  // the bridge restarted: the song's key is unknown until its folder is listed
  const ref = S.dlSong(srv.id, "64$2", { key: KEY, title: "Ένα" });
  const blob = await S.source(ref);
  assert.equal(blob.size, SONG.length);
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), SONG);
  assert.ok(bridge.sent.some((j) => j.op === "mediaBrowse" && j.object === "64$2"));
  const f = await S.call(srv.id, "folder", "/");
  assert.deepEqual(f.dirs, [{ p: "64$1", n: "Albums", c: 3 }]);
  assert.equal(f.songs.length, 1);
  assert.equal(f.songs[0].ii, "0|" + KEY); assert.equal(f.songs[0].t, "Ένα"); assert.equal(f.songs[0].n, 2); assert.equal(f.songs[0].d, 61);
  assert.equal(bridge.sent.filter((j) => j.op === "mediaBrowse").pop().server, "upnp:uuid:nas-1");
  await S.remove(srv.id);
});

test("an audio CD: one drive shows its disc; a track plays as WAV only with that disc in", async () => {
  globalThis.fetch = async (u) => {
    assert.match(String(u), /^https:\/\/musicbrainz\.org\/ws\/2\/discid\/7lAd6g1Tu2xcmnh41d6rlq1cTAs-\?/);
    return { ok: true, status: 200, json: async () => ({ releases: [{ title: "Album", "artist-credit": [{ name: "Band" }], media: [{ tracks: [{ position: 1, title: "One" }] }] }] }) };
  };
  const srv = await S.connect({ ty: "cd", n: "CD" });
  const f = await S.call(srv.id, "folder", "/");
  assert.equal(f.cd.drive, "cd:D:"); assert.equal(f.cd.album, "Album");
  assert.equal(f.songs.length, 6); assert.equal(f.songs[0].t, "One"); assert.equal(f.songs[1].t, "CD 02");
  const wav = await S.source(f.songs[0]);
  assert.equal(wav.type, "audio/wav");
  const b = new Uint8Array(await wav.arrayBuffer());
  assert.equal(C.parseWav(b, b.length, "auto").t, "One");
  assert.deepEqual([...b.subarray(b.length - 8)], [7, 7, 7, 7, 7, 7, 7, 7]);
  const other = Object.assign({}, f.songs[0], { ii: "cd:D:|1|" + "A".repeat(27) + "-" });
  await assert.rejects(S.source(other), (e) => e.code === "otherdisc");
  await S.remove(srv.id);
});
