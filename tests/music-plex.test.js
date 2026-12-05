// MU-PLEX / MU-FWPOD (2026-12-05): Plex Media Server as a Music server
// (servers.js plex driver: plex.tv PIN sign-in, the account's servers,
// only the chosen server's token kept) and public Funkwhale pods from
// FediDB.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const S = require(path.join(__dirname, "..", "music/servers.js"));

const TOK = "AbCdEfGhIjKlMnOpQrSt";

test("Plex is a library server; its music section survives the device list", () => {
  assert.deepEqual(S.TYPES.plex, { name: "Plex", lib: true });
  const s = S.normServer({ id: "abc123def456", ty: "plex", n: "Home", b: "https://10-0-0-2.abcdef.plex.direct:32400/", sec: "7" });
  assert.equal(s.b, "https://10-0-0-2.abcdef.plex.direct:32400");
  assert.equal(s.sec, "7");
  assert.equal(S.normServer({ id: "abc123def456", ty: "plex", b: "https://x.plex.direct", sec: "7; x" }).sec, undefined);
});

test("every Plex call carries the token in the address, never a header", () => {
  const u = S.pxUrl({ b: "https://h.plex.direct:32400" }, { tok: TOK }, "/library/sections/3/all", { type: 9, sort: "addedAt:desc" });
  assert.match(u, /^https:\/\/h\.plex\.direct:32400\/library\/sections\/3\/all\?/);
  assert.match(u, /X-Plex-Token=AbCdEfGhIjKlMnOpQrSt/);
  assert.match(u, /X-Plex-Product=orOS/);
  assert.match(u, /type=9&sort=addedAt%3Adesc/);
  const c = S.drivers.plex.cover({ b: "https://h" }, { tok: TOK }, "/library/metadata/5/thumb/1700");
  assert.match(c, /^https:\/\/h\/photo\/:\/transcode\?/);
  assert.match(c, /url=%2Flibrary%2Fmetadata%2F5%2Fthumb%2F1700/);
});

test("Plex tracks, albums and artists become refs and cards", () => {
  const tr = { ratingKey: "101", type: "track", title: "Σαν μαγεμένο", grandparentTitle: "Μάλαμας", parentTitle: "Της μέρας και της νύχτας",
    parentRatingKey: "100", grandparentRatingKey: "99", duration: 245000, index: 3, parentThumb: "/library/metadata/100/thumb/1700" };
  const r = S.pxSong("abc123def456", tr);
  assert.equal(r.s, "sv"); assert.equal(r.sh, "abc123def456"); assert.equal(r.ii, "101");
  assert.equal(r.t, "Σαν μαγεμένο"); assert.equal(r.a, "Μάλαμας"); assert.equal(r.al, "Της μέρας και της νύχτας");
  assert.equal(r.d, 245); assert.equal(r.ai, "100"); assert.equal(r.ri, "99"); assert.equal(r.n, 3);
  assert.equal(r.ca, "/library/metadata/100/thumb/1700");
  assert.equal(S.pxSong("abc123def456", Object.assign({}, tr, { originalTitle: "Guest" })).a, "Guest", "a track artist beats the album artist");
  assert.equal(S.pxSong("abc123def456", Object.assign({}, tr, { type: "episode" })), null);
  assert.equal(S.pxSong("abc123def456", Object.assign({}, tr, { ratingKey: "../x" })), null);
  assert.equal(S.pxSong("abc123def456", Object.assign({}, tr, { parentThumb: "https://evil.com/x", thumb: "" })).ca, undefined);
  assert.deepEqual(S.pxAlbum({ ratingKey: 100, type: "album", title: "A", parentTitle: "B", parentRatingKey: 99, thumb: "/library/metadata/100/thumb/1", year: 1999, leafCount: 12 }),
    { id: "100", n: "A", a: "B", ri: "99", ca: "/library/metadata/100/thumb/1", y: 1999, c: 12 });
  assert.equal(S.pxArtist({ ratingKey: 99, type: "artist", title: "B", childCount: 4 }).c, 4);
  assert.deepEqual(S.pxSections({ MediaContainer: { Directory: [{ key: "1", type: "movie" }, { key: "4", type: "artist" }, { key: "x", type: "artist" }] } }), ["4"]);
});

test("the account's servers: https addresses only, same network first, relay last", () => {
  const l = S.plexParseResources([
    { name: "Home", provides: "server", owned: true, accessToken: TOK, connections: [
      { protocol: "https", uri: "https://1-2-3-4.x.plex.direct:8443", local: false, relay: true },
      { protocol: "http", uri: "http://192.168.1.5:32400", local: true },
      { protocol: "https", uri: "https://5-6-7-8.x.plex.direct:32400", local: false },
      { protocol: "https", uri: "https://192-168-1-5.x.plex.direct:32400/", local: true }] },
    { name: "Phone", provides: "client,player", accessToken: TOK, connections: [{ uri: "https://p" }] },
    { name: "NoTok", provides: "server", connections: [{ uri: "https://q" }] },
    { name: "HttpOnly", provides: "server", accessToken: TOK, connections: [{ uri: "http://r:32400" }] }
  ]);
  assert.equal(l.length, 1);
  assert.deepEqual(l[0].uris, ["https://192-168-1-5.x.plex.direct:32400", "https://5-6-7-8.x.plex.direct:32400", "https://1-2-3-4.x.plex.direct:8443"]);
  assert.equal(l[0].n, "Home"); assert.equal(l[0].tok, TOK);
});

test("Plex sign-in: PIN, then the token, then the first address that answers", async () => {
  const calls = [];
  const old = globalThis.fetch;
  globalThis.fetch = async (u, o) => {
    calls.push((o.method || "GET") + " " + u);
    assert.equal(o.credentials, "omit");
    assert.deepEqual(Object.keys(o.headers || {}), ["Accept"], "only Accept: no preflight");
    const ok = (b) => ({ ok: true, status: 200, json: async () => b });
    if (/pins\?/.test(u) && o.method === "POST") return ok({ id: 77, code: "abcd1234" });
    if (/pins\/77\?/.test(u)) return ok({ id: 77, authToken: calls.filter((c) => /pins\/77/.test(c)).length > 1 ? "UserTokenXYZ123" : null });
    if (/resources\?/.test(u)) return ok([{ name: "Home", provides: "server", accessToken: TOK, connections: [{ uri: "https://a.plex.direct:1", local: true }, { uri: "https://b.plex.direct:2" }] }]);
    if (/a\.plex\.direct:1\/identity/.test(u)) throw new TypeError("unreachable");
    if (/b\.plex\.direct:2\/identity/.test(u)) return ok({ MediaContainer: {} });
    return { ok: false, status: 404 };
  };
  try {
    const pin = await S.plexPin();
    assert.equal(pin.id, "77");
    assert.match(pin.url, /^https:\/\/app\.plex\.tv\/auth#\?clientID=oros-music-[0-9a-f]+&code=abcd1234&context%5Bdevice%5D%5Bproduct%5D=orOS$/);
    assert.equal(await S.plexPinToken(pin), "", "not signed in yet");
    assert.equal(await S.plexPinToken(pin), "UserTokenXYZ123");
    const list = await S.plexServers("UserTokenXYZ123");
    assert.equal(await S.plexReach(list[0]), "https://b.plex.direct:2");
    assert.ok(calls.some((c) => /^POST https:\/\/plex\.tv\/api\/v2\/pins\?.*strong=true/.test(c)));
  } finally { globalThis.fetch = old; }
});

test("public Funkwhale pods: valid, recent, Funkwhale only, busiest first", () => {
  const now = Date.parse("2026-12-05T10:00:00Z");
  const p = S.fwPods({ data: [
    { domain: "open.audio", software: { slug: "funkwhale" }, last_seen_at: "2026-12-04T10:00:00Z", stats: { monthly_active_users: 40, user_count: 9000 }, location: { country: "France" } },
    { domain: "tanukitunes.com", software: { slug: "funkwhale" }, last_seen_at: "2026-12-01T10:00:00Z", stats: { monthly_active_users: 90 } },
    { domain: "old.example", software: { slug: "funkwhale" }, last_seen_at: "2026-09-01T10:00:00Z", stats: { monthly_active_users: 900 } },
    { domain: "mastodon.social", software: { slug: "mastodon" }, last_seen_at: "2026-12-04T10:00:00Z" },
    { domain: "evil.com/x", software: { slug: "funkwhale" }, last_seen_at: "2026-12-04T10:00:00Z" },
    { domain: "OPEN.AUDIO", software: { slug: "funkwhale" }, last_seen_at: "2026-12-04T10:00:00Z" }
  ] }, now);
  assert.deepEqual(p.map((x) => x.d), ["tanukitunes.com", "open.audio"]);
  assert.equal(p[1].c, "France");
  assert.match(S.fwPodsUrl, /^https:\/\/api\.fedidb\.org\/v1\/servers\?software=funkwhale/);
  assert.deepEqual(S.fwPods(null), []);
});
