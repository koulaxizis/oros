// Liked songs by genre and licence in Music (MU-GEN, MU-LIC, 2026-12-25):
// genre words of any spelling go into a fixed set of genres; the
// person's own choice is synced (MUSIC v1 field gc) and wins; songs
// are grouped by the licence family they can be filtered by.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const C = require(path.join(__dirname, "..", "music/core.js")).OrosMusicCore;
const A = require(path.join(__dirname, "..", "music/artists.js"));
const O = require(path.join(__dirname, "..", "music/open.js"));

const T0 = 1766650000000;

test("genre words of any spelling find their genre", () => {
  const cases = {
    "Hip-Hop/Rap": "hiphop", "hip hop": "hiphop", "Ραπ": "hiphop", "trip_hop": "electronic", "trip hop": "electronic",
    "Λαϊκό": "greek", "Ρεμπέτικο": "greek", "Έντεχνο": "greek", "Rebetiko": "greek", "Νησιώτικα": "greek",
    "Pop Punk": "rock", "Alternative": "rock", "dubstep": "electronic", "Reggae": "reggae", "dub": "reggae",
    "Classical": "classical", "Όπερα": "classical", "Soundtrack": "soundtrack", "Synthpop": "electronic", "Folk; Acoustic": "folk",
    "R&B": "rnb", "Soul": "rnb", "jazz-funk": "jazz", "Metalcore": "metal", "bossa nova": "latin", "Easy Listening": "ambient",
    "Μπλουζ": "blues", "k-pop": "pop", "Ποπ": "pop", "rock": "rock", "world": "world", "Έθνικ": "world"
  };
  for (const [w, g] of Object.entries(cases)) assert.equal(C.genreBucket(w), g, w);
  assert.equal(C.genreBucket(["remix", "bpm_090_095", "electronic"]), "electronic");
  assert.equal(C.genreBucket("Other"), "");
  assert.equal(C.genreBucket("Spoken"), "");
  assert.equal(C.genreBucket(""), "");
  assert.equal(C.genreBucket(null), "");
  // Every genre id of the open catalogues is a genre here too (genre pages).
  O.OPEN_GENRES.forEach((g) => assert.ok(C.BUCKETS.indexOf(g[0]) >= 0, g[0]));
  assert.equal(C.BUCKETS[C.BUCKETS.length - 1], "other");
});

test("a like keeps the genre it was liked under, never other text", () => {
  const ref = { k: "jm:abc123", t: "Song", a: "Band", s: "jm", u: "https://a.example/x.mp3" };
  let d = C.setLike(C.emptyData(), ref, true, T0, "jazz");
  assert.equal(d.likes[0].g, "jazz");
  d = C.setLike(C.emptyData(), ref, true, T0, "other");
  assert.equal(d.likes[0].g, undefined);
  d = C.setLike(C.emptyData(), ref, true, T0, "<img>");
  assert.equal(d.likes[0].g, undefined);
  // An unknown genre in incoming data is dropped, the like stays.
  const m = C.mergeMusic({ likes: [{ k: "jm:abc123", m: T0, on: 1, t: "S", a: "B", g: "x<y" }] }, {});
  assert.equal(m.likes.length, 1);
  assert.equal(m.likes[0].g, undefined);
  // Playlist refs never carry it.
  assert.equal(C.normRef(Object.assign({ g: "jazz" }, ref)).g, undefined);
});

test("the person's genre choices sync last writer wins and stay small", () => {
  const base = C.setLike(C.emptyData(), { k: "l:aaaaaa1", t: "A", a: "X" }, true, T0);
  assert.equal(base.gc, undefined);                     // no choices = data keeps its exact form
  let a = C.setGenre(base, ["l:aaaaaa1"], "rock", T0 + 10);
  assert.deepEqual(a.gc, [{ k: "l:aaaaaa1", m: T0 + 10, g: "rock" }]);
  let b = C.setGenre(base, ["l:aaaaaa1"], "Έντεχνο ροκ", T0 + 20);
  assert.equal(C.mergeMusic(a, b).gc[0].g, "Έντεχνο ροκ");
  assert.equal(C.mergeMusic(b, a).gc[0].g, "Έντεχνο ροκ");
  // A typed name that is one of the genres becomes that genre.
  assert.equal(C.setGenre(base, ["l:aaaaaa1"], "Jazz", T0).gc[0].g, "jazz");
  // Back to automatic: kept (so it reaches the other devices), no choice.
  const r = C.setGenre(a, ["l:aaaaaa1"], "", T0 + 30);
  assert.equal(r.gc[0].g, "");
  assert.deepEqual(C.genreChoices(C.mergeMusic(a, r)), {});
  // Bad entries are dropped; long names are cut.
  const m = C.mergeMusic({ gc: [{ k: "bad", m: T0, g: "rock" }, { k: "l:bbbbbb1", m: "x", g: "rock" }, { k: "l:cccccc1", m: T0, g: 5 },
    { k: "l:dddddd1", m: T0, g: "x".repeat(80) }] }, {});
  assert.equal(m.gc.length, 1);
  assert.equal(m.gc[0].g.length, 40);
  // Several songs at once (all liked songs of an artist).
  const two = C.setGenre(base, ["l:aaaaaa1", "l:eeeeee1", "nope"], "metal", T0);
  assert.deepEqual(Object.keys(C.genreChoices(two)).sort(), ["l:aaaaaa1", "l:eeeeee1"]);
  // A year-old "automatic again" goes; a choice stays.
  const old = C.mergeMusic({ likes: [{ k: "l:ffffff1", m: T0 + 400 * 864e5, on: 1, t: "N", a: "Y" }],
    gc: [{ k: "l:aaaaaa1", m: T0, g: "" }, { k: "l:eeeeee1", m: T0, g: "pop" }] }, {});
  assert.deepEqual(old.gc.map((x) => x.k), ["l:eeeeee1"]);
});

test("each liked song gets one genre: choice, tags, page, MusicBrainz, other", () => {
  const like = { k: "l:aaaaaa1", m: T0, on: 1, t: "S", a: "Band" };
  const mb = (a) => (a === "Band" ? "metal" : "");
  assert.deepEqual(C.likeGenre(like, { g: "Λαϊκό" }, { "l:aaaaaa1": "jazz" }, mb), { b: "jazz", n: "", how: "you" });
  assert.deepEqual(C.likeGenre(like, { g: "Λαϊκό" }, { "l:aaaaaa1": "Πανκ του δρόμου" }, mb), { b: "", n: "Πανκ του δρόμου", how: "you" });
  assert.deepEqual(C.likeGenre(like, { g: "Λαϊκό" }, {}, mb), { b: "greek", n: "", how: "tag" });
  assert.deepEqual(C.likeGenre(like, { gt: "rock, indie" }, {}, mb), { b: "rock", n: "", how: "tag" });
  assert.deepEqual(C.likeGenre(Object.assign({ g: "folk" }, like), { a: "Band" }, {}, mb), { b: "folk", n: "", how: "page" });
  assert.deepEqual(C.likeGenre(like, { a: "Band" }, {}, mb), { b: "metal", n: "", how: "mb" });
  assert.deepEqual(C.likeGenre(like, { a: "Other band" }, {}, mb), { b: "other", n: "", how: "" });
  assert.deepEqual(C.likeGenre(like, null, {}, null), { b: "other", n: "", how: "" });
});

test("genre groups: genres in order, own names after, other last", () => {
  const it = (k, g) => ({ like: { k, m: T0, on: 1, t: k, a: "" }, row: { g } });
  const items = [it("l:aaaaaa1", ""), it("l:aaaaaa2", "Rock"), it("l:aaaaaa3", "Jazz"), it("l:aaaaaa4", "Punk"), it("l:aaaaaa5", "")];
  const g = C.genreGroups(items, { "l:aaaaaa5": "Δικό μου" }, null, "el");
  assert.deepEqual(g.map((x) => [x.k, x.list.length]), [["rock", 2], ["jazz", 1], ["c:δικο μου", 1], ["other", 1]]);
  assert.equal(g[2].n, "Δικό μου");
});

test("licence families of songs", () => {
  assert.equal(C.licGroup({ p: "/internal/Music/a.mp3", k: "l:aaaaaa1" }), "own");
  assert.equal(C.licGroup({ s: "sv", k: "sv:abcdef1" }), "srv");
  assert.equal(C.licGroup({ s: "ia", li: "cc0" }), "pd");
  assert.equal(C.licGroup({ s: "ia", li: "pdm" }), "pd");
  assert.equal(C.licGroup({ s: "jm", li: "by-nc-sa 3.0" }), "by-nc-sa");
  assert.equal(C.licGroup({ s: "cc", li: "by 4.0" }), "by");
  assert.equal(C.licGroup({ s: "cc", li: "nc-sampling+ 1.0" }), "nc-sampling+");
  assert.equal(C.licGroup({ s: "ia", li: "lma" }), "lma");
  assert.equal(C.licGroup({ s: "au" }), "listen");
  assert.equal(C.licGroup({ s: "em", u: "https://x.bandcamp.com/track/y" }), "player");
  assert.equal(C.licGroup({ s: "jm", li: "<b>" }), "unknown");
  assert.equal(C.licGroup(null), "unknown");
  const g = C.licGroups([{ s: "au" }, { s: "ia", li: "cc0" }, { p: "/x" }, { s: "jm", li: "by-sa 3.0" }, { s: "ia", li: "pdm" }]);
  assert.deepEqual(g.map((x) => [x.k, x.list.length]), [["pd", 2], ["by-sa", 1], ["listen", 1], ["own", 1]]);
  // Every family has a name and a hint in both languages.
  const src = require("fs").readFileSync(path.join(__dirname, "..", "music/music.js"), "utf8");
  C.LIC_GROUPS.forEach((k) => {
    assert.equal(src.split('"lic.' + k + '":').length, 3, "lic." + k);
    assert.equal(src.split('"lh.' + k + '":').length, 3, "lh." + k);
  });
  C.BUCKETS.forEach((k) => assert.equal(src.split('"gb.' + k + '":').length, 3, "gb." + k));
});

test("sources hand their genre words to the row, never to the synced ref", () => {
  const au = O.auParse({ data: [{ id: "jZXZa", title: "T", duration: 100, permalink: "/a/b", genre: "Hip-Hop/Rap", user: { name: "N" } }] }).tracks[0];
  assert.equal(au.gt, "Hip-Hop/Rap");
  assert.equal(C.normRef(au).gt, undefined);
  const cc = O.ccParse([{ upload_id: 7, upload_name: "M", user_name: "u", file_page_url: "https://ccmixter.org/files/u/7",
    license_url: "http://creativecommons.org/licenses/by/3.0/", upload_tags: "remix,trip_hop,bpm_090_095",
    files: [{ file_name: "a.mp3", download_url: "https://ccmixter.org/content/u/a.mp3", file_format_info: { "mime_type": "audio/mpeg" } }] }]).tracks[0];
  assert.equal(C.genreBucket(cc.gt), "electronic");
  const fw = O.fwParse({ results: [{ id: 5, title: "F", listen_url: "/api/v2/listen/12345678-1234-1234-1234-123456789abc/", license: "cc-by-4.0",
    tags: ["jazz", "piano"], artist_credit: [{ credit: "Q" }] }] }).tracks[0];
  assert.equal(fw.gt, "jazz, piano");
});

test("MusicBrainz genres of an artist: same name only, most votes first", () => {
  const u = new URL(A.genreTagsUrl("Μάρκος Βαμβακάρης"));
  assert.equal(u.searchParams.get("query"), 'artist:"Μάρκος Βαμβακάρης"');
  assert.equal(u.searchParams.get("limit"), "5");
  assert.equal(A.genreTagsUrl(""), "");
  const j = { artists: [
    { id: "x", name: "Markos Vamvakaris Tribute", score: 95, tags: [{ name: "pop", count: 9 }] },
    { id: "y", name: "Μάρκος Βαμβακάρης", score: 100, genres: [{ name: "rebetiko", count: 4 }], tags: [{ name: "greek", count: 7 }, { name: "rebetiko", count: 4 }, { name: "<b>", count: 1 }] }] };
  const tags = A.parseGenreTags(j, "Μάρκος Βαμβακάρης");
  assert.deepEqual(tags.slice(0, 2), ["greek", "rebetiko"]);
  assert.equal(C.genreBucket(tags), "greek");
  assert.deepEqual(A.parseGenreTags(j, "Nobody"), []);
  assert.deepEqual(A.parseGenreTags({ artists: [{ name: "Nobody", score: 60, tags: [{ name: "rock" }] }] }, "Nobody"), []);
  assert.deepEqual(A.parseGenreTags(null, "x"), []);
});
