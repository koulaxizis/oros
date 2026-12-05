// MU-YT / MU-SP (2026-12-05): YouTube, YouTube Music and Spotify links
// that play in the service's own player inside Music (core.js ytUrl,
// spUrl, ytParse, spParse, embedSrc, ytEvent, ytRun, ytSearchParse),
// artists.js spOf and the YouTube channel kept by parseArtist.
// YouTube is the approved Google exception YT-1: off by default.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const C = require(path.join(__dirname, "..", "music/core.js")).OrosMusicCore;
const A = require(path.join(__dirname, "..", "music/artists.js"));

const VID = "dQw4w9WgXcQ";
const WATCH = "https://www.youtube.com/watch?v=" + VID;
const ALB = "OLAK5uy_kAbCdEfGhIjKlMnOpQrStUvWxYz12345";
const SPID = "4uLU6hMCjMI75M1A2tKUQC";

test("YouTube and YouTube Music addresses: videos and playable lists only", () => {
  [
    WATCH, "https://youtu.be/" + VID, "https://youtu.be/" + VID + "?t=42", "http://m.youtube.com/watch?feature=x&v=" + VID,
    "https://music.youtube.com/watch?v=" + VID + "&list=RDAMVM" + VID, "https://www.youtube.com/shorts/" + VID,
    "https://www.youtube-nocookie.com/embed/" + VID, "https://www.youtube.com/live/" + VID + "/", "https://www.youtube.com/watch?v=" + VID + "#x"
  ].forEach((u) => assert.deepEqual(C.embedUrl(u), { kind: "yt", vi: "yt", id: VID, u: WATCH }, u));
  assert.deepEqual(C.embedUrl("https://music.youtube.com/playlist?list=" + ALB),
    { kind: "yt", vi: "ytl", id: ALB, u: "https://www.youtube.com/playlist?list=" + ALB });
  assert.equal(C.embedUrl("https://www.youtube.com/playlist?list=PLabcdefghij0123").vi, "ytl");
  // A channel's own page plays its uploads.
  assert.equal(C.embedUrl("https://www.youtube.com/channel/UCuAXFkgsw1L7xaCfnd5JJOw").id, "UUuAXFkgsw1L7xaCfnd5JJOw");
  [
    "https://www.youtube.com/playlist?list=RDabcdefghijkl", "https://music.youtube.com/playlist?list=LM", "https://www.youtube.com/playlist?list=WL",
    "https://www.youtube.com/watch?v=short", "https://www.youtube.com/@artist", "https://www.youtube.com/results?search_query=x",
    "https://youtube.com.evil.com/watch?v=" + VID, "https://evil.com/?u=https://youtu.be/" + VID, "javascript:alert(1)//youtu.be/" + VID,
    "https://www.youtube.com/watch?v=" + VID + "x", "https://music.youtube.com/browse/MPREb_abc"
  ].forEach((u) => assert.equal(C.embedUrl(u), null, u));
});

test("Spotify addresses: open.spotify.com kinds and spotify: URIs", () => {
  const T = "https://open.spotify.com/track/" + SPID;
  assert.deepEqual(C.embedUrl(T + "?si=abc"), { kind: "sp", vi: "sp", sk: "track", id: SPID, u: T });
  assert.equal(C.embedUrl("https://open.spotify.com/intl-de/album/" + SPID).u, "https://open.spotify.com/album/" + SPID);
  assert.equal(C.embedUrl("https://open.spotify.com/embed/playlist/" + SPID).sk, "playlist");
  assert.equal(C.embedUrl("spotify:artist:" + SPID).u, "https://open.spotify.com/artist/" + SPID);
  ["https://open.spotify.com/user/" + SPID, "https://open.spotify.com/track/short", "https://spotify.com/track/" + SPID,
    "https://open.spotify.com.evil.com/track/" + SPID, "spotify:track:x"].forEach((u) => assert.equal(C.embedUrl(u), null, u));
});

test("oEmbed answers become refs that sync as em refs", () => {
  const y = C.ytParse({ provider_name: "YouTube", title: "Never Gonna Give You Up", author_name: "Rick Astley", thumbnail_url: "https://i.ytimg.com/vi/" + VID + "/hqdefault.jpg" }, "https://youtu.be/" + VID);
  assert.deepEqual(y, { k: "em:" + C.hash(WATCH), t: "Never Gonna Give You Up", a: "Rick Astley", s: "em", u: WATCH, vi: "yt", art: "https://i.ytimg.com/vi/" + VID + "/hqdefault.jpg" });
  assert.ok(C.isEmbed(y));
  assert.equal(C.embedKind(y), "yt");
  assert.equal(C.ytParse({ provider_name: "Vimeo", title: "x" }, WATCH), null);
  assert.equal(C.ytParse({ provider_name: "YouTube", title: "x", thumbnail_url: "https://evil.example/x.jpg" }, WATCH).art, undefined);
  const a = "https://open.spotify.com/album/" + SPID;
  const s = C.spParse({ provider_name: "Spotify", title: "Kind of Blue", thumbnail_url: "https://image-cdn-ak.spotifycdn.com/image/ab67616d00001e02" }, a);
  assert.equal(s.vi, "sp"); assert.equal(s.al, "Kind of Blue"); assert.equal(C.embedKind(s), "sp");
  assert.equal(s.art, "https://image-cdn-ak.spotifycdn.com/image/ab67616d00001e02");
  // Bare refs (no oEmbed answer) still play.
  assert.ok(C.isEmbed(C.ytBare(WATCH)));
  assert.ok(C.isEmbed(C.spBare(a)));
  // A synced ref is checked again on the way in: a forged address is dropped.
  const forged = Object.assign({}, y, { u: "https://evil.example/watch?v=" + VID });
  assert.equal(C.isEmbed(C.normRef(forged)), false);
  // Likes and playlists keep YouTube and Spotify refs through a sync merge.
  let d = C.setLike(C.emptyData(), y, true, 1000);
  d = C.addPl(d, "Mix", [s, y], 2000).data;
  const m = C.mergeMusic(d, {});
  assert.equal(m.likes[0].u, WATCH);
  assert.deepEqual(m.pls[0].it.map((x) => x.s + "|" + x.vi), ["em|sp", "em|yt"]);
  assert.equal(C.isRemote(y), false);
});

test("player addresses: private by default, the person's account on request, Spotify embed", () => {
  const y = C.ytBare(WATCH);
  assert.equal(C.embedSrc(y, { origin: "https://useoros.online" }),
    "https://www.youtube-nocookie.com/embed/" + VID + "?autoplay=1&enablejsapi=1&playsinline=1&rel=0&origin=https%3A%2F%2Fuseoros.online");
  assert.match(C.embedSrc(y, { yt: "acct" }), /^https:\/\/www\.youtube\.com\/embed\/dQw4w9WgXcQ\?/);
  assert.equal(C.embedSrc(y, { origin: "javascript:x" }).indexOf("origin="), -1);
  const l = C.ytBare("https://www.youtube.com/playlist?list=" + ALB);
  assert.match(C.embedSrc(l, {}), new RegExp("/embed/videoseries\\?list=" + ALB + "&autoplay=1"));
  assert.equal(C.embedHeight(y, false), 0);
  assert.equal(C.embedGrows(y), false);
  const t = C.spBare("https://open.spotify.com/track/" + SPID), al = C.spBare("https://open.spotify.com/album/" + SPID);
  assert.equal(C.embedSrc(t, {}), "https://open.spotify.com/embed/track/" + SPID);
  assert.equal(C.embedSrc(t, { dark: true }), "https://open.spotify.com/embed/track/" + SPID + "?theme=0");
  assert.equal(C.embedHeight(t, false), 152); assert.equal(C.embedHeight(al, false), 352); assert.equal(C.embedHeight(al, true), 152);
  assert.equal(C.embedGrows(al), true); assert.equal(C.embedGrows(t), false);
  assert.equal(C.ytOrigin(false), "https://www.youtube-nocookie.com");
  assert.equal(C.ytOrigin(true), "https://www.youtube.com");
});

test("YouTube player messages: ended / playing only, commands as JSON", () => {
  assert.equal(C.ytEvent(JSON.stringify({ event: "onStateChange", info: 0 })), "ended");
  assert.equal(C.ytEvent(JSON.stringify({ event: "infoDelivery", info: { playerState: 1, currentTime: 3 } })), "playing");
  assert.equal(C.ytEvent(JSON.stringify({ event: "infoDelivery", info: { currentTime: 3 } })), "");
  assert.equal(C.ytEvent("not json"), "");
  assert.equal(C.ytEvent(null), "");
  assert.equal(C.ytEvent("x".repeat(30000)), "");
  assert.deepEqual(JSON.parse(C.ytCommand("pauseVideo")), { event: "command", func: "pauseVideo", args: [], id: "oros-music", channel: "widget" });
});

test("a list's YouTube videos play in order from the one tapped", () => {
  const v = (id) => C.ytBare("https://youtu.be/" + id);
  const rows = [v("aaaaaaaaaaa"), { k: "x", t: "local" }, { _ref: v("bbbbbbbbbbb") }, C.ytBare("https://www.youtube.com/playlist?list=PLabcdefghij0123"), v("ccccccccccc")];
  assert.deepEqual(C.ytRun(rows, 0).map((r) => r.u.slice(-11)), ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"]);
  assert.deepEqual(C.ytRun(rows, 2).map((r) => r.u.slice(-11)), ["bbbbbbbbbbb", "ccccccccccc"]);
  assert.deepEqual(C.ytRun([], 0), []);
});

test("YouTube search with the person's own key, Wikidata channel and Spotify ids", () => {
  const KEY = "AIza" + "x".repeat(35);
  assert.ok(C.ytKeyOk(KEY)); assert.ok(!C.ytKeyOk("abc")); assert.ok(!C.ytKeyOk(null));
  assert.equal(C.ytSearchUrl("Θανάσης Παπακωνσταντίνου", KEY),
    "https://www.googleapis.com/youtube/v3/search?part=snippet&maxResults=20&safeSearch=moderate&type=video&videoCategoryId=10&videoEmbeddable=true&q=" +
    encodeURIComponent("Θανάσης Παπακωνσταντίνου") + "&key=" + KEY);
  assert.equal(C.ytSearchUrl("x", "bad"), "");
  const r = C.ytSearchParse({ items: [
    { id: { kind: "youtube#video", videoId: VID }, snippet: { title: "Rock &amp; Roll", channelTitle: "Band", thumbnails: { medium: { url: "https://i.ytimg.com/vi/" + VID + "/mqdefault.jpg" } } } },
    { id: { videoId: "bad" }, snippet: {} }, null
  ] });
  assert.equal(r.length, 1);
  assert.equal(r[0].t, "Rock & Roll"); assert.equal(r[0].u, WATCH); assert.ok(C.isEmbed(r[0]));
  const snak = (v) => ({ rank: "normal", mainsnak: { datavalue: { value: v } } });
  const ents = { entities: { Q1: { claims: { P2397: [snak("UCuAXFkgsw1L7xaCfnd5JJOw"), snak("bad")], P1902: [snak(SPID), snak("x")] } } } };
  const w = C.wdEmbedIds(ents, ["Q1"]);
  assert.deepEqual(w.yt, ["UCuAXFkgsw1L7xaCfnd5JJOw"]);
  assert.deepEqual(w.sp, [SPID]);
});

test("artists: the YouTube channel is data only, the Spotify artist page plays", () => {
  const j = { id: "a74b1b7f-71a5-4011-9441-d0b5e4122711", name: "Radiohead", type: "Group", relations: [
    { "target-type": "url", type: "youtube", url: { resource: "https://www.youtube.com/channel/UCq19-LqvG35A-30oyAiPiqA" } },
    { "target-type": "url", type: "free streaming", url: { resource: "https://open.spotify.com/artist/" + SPID } }
  ] };
  const a = A.parseArtist(j, "en");
  assert.equal(a.yt, "https://www.youtube.com/channel/UCq19-LqvG35A-30oyAiPiqA");
  assert.ok(!a.links.some((l) => /youtube/.test(l.u)), "no YouTube link chip");
  assert.equal(A.spOf(a.links), "https://open.spotify.com/artist/" + SPID);
  assert.equal(A.spOf([{ n: "Spotify", u: "https://open.spotify.com/track/" + SPID }]), "");
});

test("YT-1: nothing from Google loads with YouTube off (shown() strips the cover, settings default off)", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "music/music.js"), "utf8");
  assert.match(src, /emb: false, yt: 0, sp: false/);
  assert.match(src, /C\.embedKind\(x\) === "yt" && !emOn\("yt"\)/);
  // The player is told to pause when Music is hidden (no background play).
  assert.match(src, /visibilitychange", function \(\) \{ if \(document\.hidden\) ytSend\("pauseVideo"\)/);
  // No YouTube or Spotify script is loaded into Music.
  assert.doesNotMatch(src, /youtube\.com\/iframe_api|embed\/iframe-api/);
  const css = fs.readFileSync(path.join(__dirname, "..", "music/music.css"), "utf8");
  assert.match(css, /\.emb-frame\.emb-video \{[^}]*min-height: 200px/);
});

// MU-YT3 (2026-12-05): without a key, Search finds songs and albums
// through the YouTube ids Wikidata keeps (P1651 video, P4300 playlist).
test("Wikidata YouTube videos and playlists of the items named like the search", () => {
  const snak = (v, rank) => ({ rank: rank || "normal", mainsnak: { datavalue: { value: v } } });
  const search = { search: [{ id: "Q187745", label: "Bohemian Rhapsody", description: "1975 Queen song" }, { id: "Q64433150", label: "Bohemian Rhapsody", description: "1975 music video by Queen" }] };
  const claims = { entities: {
    Q187745: { claims: { P1651: [snak("fJ9rUzIMcZQ")], P4300: [snak("PL2xAMg2sJ0h3B5qK6jDWkbJxk6gRbM0Hc"), snak("UUabcdefghijklmnop")] } },
    Q64433150: { claims: { P1651: [snak("fJ9rUzIMcZQ"), snak("aaaaaaaaaaa", "deprecated"), snak("bad id")] } } } };
  const m = C.wdYtMedia(search, claims, ["Q187745", "Q64433150"]);
  assert.equal(m.vids.length, 1);
  assert.equal(m.vids[0].u, "https://www.youtube.com/watch?v=fJ9rUzIMcZQ");
  assert.equal(m.vids[0].vi, "yt"); assert.equal(m.vids[0].t, "Bohemian Rhapsody"); assert.equal(m.vids[0].a, "1975 Queen song");
  assert.equal(m.lists.length, 1);
  assert.equal(m.lists[0].u, "https://www.youtube.com/playlist?list=PL2xAMg2sJ0h3B5qK6jDWkbJxk6gRbM0Hc");
  assert.equal(m.lists[0].vi, "ytl");
  assert.deepEqual(C.wdYtMedia(null, null, ["Q1"]), { vids: [], lists: [] });
});
