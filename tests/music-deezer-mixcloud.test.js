// MU-DZ / MU-MC (2026-12-05): Deezer and Mixcloud links that play in the
// service's own widget inside Music (core.js dzUrl, mcUrl, dzParse,
// mcParse, search parsing, embedSrc, embedHeight). Each has its own
// switch, off by default; both are searched without a key.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const C = require(path.join(__dirname, "..", "music/core.js")).OrosMusicCore;

const MCK = "/JazzDiscover/top-new-smooth-jazz-90-mins-of-smooth-jazz-mix-july-2022/";
const MCU = "https://www.mixcloud.com" + MCK;

test("Deezer addresses: song, album, playlist, artist, podcast; nothing else", () => {
  const ok = [
    ["https://www.deezer.com/en/track/136889400", "track", "136889400"],
    ["https://deezer.com/album/14652356?utm_source=x", "album", "14652356"],
    ["https://www.deezer.com/fr-ca/playlist/908622995/", "playlist", "908622995"],
    ["http://www.deezer.com/artist/27", "artist", "27"],
    ["https://www.deezer.com/show/1234", "show", "1234"],
    ["https://www.deezer.com/episode/987654", "episode", "987654"]
  ];
  ok.forEach(([u, k, id]) => {
    const e = C.embedUrl(u);
    assert.deepEqual(e, { kind: "dz", vi: "dz", dk: k, id, u: "https://www.deezer.com/" + k + "/" + id }, u);
  });
  ["https://www.deezer.com/profile/1", "https://www.deezer.com/track/abc", "https://link.deezer.com/s/xyz",
   "https://evil.com/www.deezer.com/track/1", "https://www.deezer.com.evil.com/track/1", "https://www.deezer.com/track/1234567890123456"]
    .forEach((u) => assert.equal(C.embedUrl(u), null, u));
});

test("Mixcloud addresses: one show only, never site pages", () => {
  assert.deepEqual(C.embedUrl(MCU), { kind: "mc", vi: "mc", key: MCK, u: MCU });
  assert.equal(C.embedUrl("https://m.mixcloud.com/dj/my-mix?x=1").u, "https://www.mixcloud.com/dj/my-mix/");
  ["https://www.mixcloud.com/discover/jazz/", "https://www.mixcloud.com/dj/", "https://www.mixcloud.com/dj/favorites/",
   "https://www.mixcloud.com/dj/a/b/", "https://www.mixcloud.com/dj/bad%zz/", "https://mixcloud.com.evil.com/dj/x/", "https://www.mixcloud.com/live/dj/"]
    .forEach((u) => assert.equal(C.embedUrl(u), null, u));
});

test("Deezer API answers become refs that sync; wrong or broken answers do not", () => {
  const tr = { id: 136889400, type: "track", title: "Starboy", duration: 230,
    artist: { name: "The Weeknd" }, album: { title: "Starboy", cover_medium: "https://cdn-images.dzcdn.net/images/cover/134778e4c4f19ea71c82408300925a9a/250x250-000000-80-0-0.jpg" } };
  const u = "https://www.deezer.com/track/136889400";
  const r = C.dzParse(tr, u);
  assert.equal(r.s, "em"); assert.equal(r.vi, "dz"); assert.equal(r.u, u);
  assert.equal(r.t, "Starboy"); assert.equal(r.a, "The Weeknd"); assert.equal(r.al, "Starboy"); assert.equal(r.d, 230);
  assert.match(r.art, /^https:\/\/cdn-images\.dzcdn\.net\//);
  assert.ok(C.isEmbed(r));
  assert.equal(C.normRef(r).art, r.art, "the cover survives sync");
  assert.equal(C.dzParse(Object.assign({}, tr, { id: 1 }), u), null, "another id");
  assert.equal(C.dzParse({ error: { code: 800 } }, u), null);
  assert.equal(C.dzParse(tr, MCU), null);
  const bad = C.dzParse(Object.assign({}, tr, { album: { cover_medium: "https://evil.com/x.jpg" } }), u);
  assert.equal(bad.art, undefined, "covers only from Deezer's image hosts");
  const pl = C.dzParse({ id: 908622995, title: "En mode 60", creator: { name: "Deezer" }, picture_medium: "https://cdn-images.dzcdn.net/images/playlist/4f/250x250-000000-80-0-0.jpg" }, "https://www.deezer.com/playlist/908622995");
  assert.equal(pl.a, "Deezer"); assert.ok(pl.art);
  assert.equal(C.dzApiUrl("https://www.deezer.com/show/12"), "https://api.deezer.com/podcast/12");
  assert.equal(C.dzApiUrl(u), "https://api.deezer.com/track/136889400");
  assert.equal(C.dzBare(u).t, "Deezer track 136889400");
});

test("Mixcloud API answers become refs; the key must match the address", () => {
  const j = { key: MCK, name: "Top Smooth Jazz", audio_length: 5400, user: { name: "Jazz Discover", username: "JazzDiscover" },
    pictures: { large: "https://thumbnailer.mixcloud.com/unsafe/300x300/extaudio/4/7/1/8/ad7a-8823-4303-999b-2fce9a7da5e0" } };
  const r = C.mcParse(j, MCU);
  assert.equal(r.vi, "mc"); assert.equal(r.t, "Top Smooth Jazz"); assert.equal(r.a, "Jazz Discover"); assert.equal(r.d, 5400);
  assert.match(r.art, /^https:\/\/thumbnailer\.mixcloud\.com\//);
  assert.equal(C.mcParse(Object.assign({}, j, { key: "/other/show/" }), MCU), null);
  assert.equal(C.mcApiUrl(MCU), "https://api.mixcloud.com" + MCK);
  assert.equal(C.mcBare(MCU).a, "JazzDiscover");
});

test("search without a key: Deezer songs/albums/artists and Mixcloud shows", () => {
  assert.equal(C.dzSearchUrl("daft punk"), "https://api.deezer.com/search?limit=20&q=daft%20punk");
  assert.equal(C.dzSearchUrl("x", "album"), "https://api.deezer.com/search/album?limit=10&q=x");
  assert.equal(C.dzSearchUrl(""), "");
  assert.equal(C.mcSearchUrl("jazz & soul"), "https://api.mixcloud.com/search/?type=cloudcast&limit=20&q=jazz%20%26%20soul");
  const dz = C.dzSearchParse({ data: [
    { id: 1, type: "track", title: "A", artist: { name: "X" }, album: { title: "B" } },
    { id: 2, type: "album", title: "B", artist: { name: "X" } },
    { id: 3, type: "radio", title: "no" },
    { id: "x", type: "track", title: "no" }
  ] });
  assert.deepEqual(dz.map((r) => r.u), ["https://www.deezer.com/track/1", "https://www.deezer.com/album/2"]);
  const mc = C.mcSearchParse({ data: [{ key: MCK, name: "Mix", user: { name: "U" } }, { key: "/discover/x/", name: "no" }, null] });
  assert.equal(mc.length, 1);
  assert.equal(C.dzSearchParse(null).length, 0);
  assert.equal(C.mcSearchParse({ data: "x" }).length, 0);
});

test("players: Deezer and Mixcloud widgets, themed, list height only for lists", () => {
  const tr = C.dzBare("https://www.deezer.com/track/5"), al = C.dzBare("https://www.deezer.com/album/6"), mc = C.mcBare(MCU);
  assert.equal(C.embedKind(tr), "dz"); assert.equal(C.embedKind(mc), "mc");
  assert.equal(C.embedSrc(tr, { dark: true }), "https://widget.deezer.com/widget/dark/track/5?autoplay=true&radius=true&tracklist=false");
  assert.equal(C.embedSrc(al, { color: "ff00aa" }), "https://widget.deezer.com/widget/light/album/6?autoplay=true&radius=true&tracklist=true&color=ff00aa");
  assert.match(C.embedSrc(al, { small: true }), /tracklist=false/);
  assert.equal(C.embedSrc(mc, { dark: true }), "https://player-widget.mixcloud.com/widget/iframe/?hide_cover=1&hide_artwork=1&autoplay=1&feed=" + encodeURIComponent(MCK));
  assert.match(C.embedSrc(mc, {}), /&light=1&/);
  assert.equal(C.embedHeight(tr, false), 150); assert.equal(C.embedHeight(al, false), 360); assert.equal(C.embedHeight(al, true), 150);
  assert.equal(C.embedHeight(mc, false), 120);
  assert.ok(C.embedGrows(al)); assert.ok(!C.embedGrows(tr)); assert.ok(!C.embedGrows(mc));
});
