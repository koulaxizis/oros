// MU-EMB: Bandcamp / SoundCloud links that play in the service's own
// player inside Music (core.js embedUrl, bcParse, scParse, embedSrc and
// the "em" ref in synced data). The page heads below are copied from
// real pages (2026-11-27), trimmed to their meta tags.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const C = require(path.join(__dirname, "..", "music/core.js")).OrosMusicCore;

const BC_ALBUM = `<!DOCTYPE html><html><head>
<meta property="og:title" content="Precious Blood, by Ghosts and Vodka">
<meta property="og:type" content="album">
<meta name="bc-page-properties" content="{&quot;item_type&quot;:&quot;a&quot;,&quot;item_id&quot;:2914435326,&quot;tralbum_page_version&quot;:0}">
<meta property="og:image" content="https://f4.bcbits.com/img/a1130178532_5.jpg">
<meta property="og:url"   content="https://ghostsandvodka.bandcamp.com/album/precious-blood-2">
<meta property="og:video:type" content="text/html">
</head><body></body></html>`;
const BC_TRACK = `<head>
<meta property="og:title" content="Andrea Loves Horses, by Ghosts and Vodka">
<meta name="bc-page-properties" content="{&quot;item_type&quot;:&quot;t&quot;,&quot;item_id&quot;:1331673160,&quot;tralbum_page_version&quot;:0}">
<meta property="og:image" content="https://f4.bcbits.com/img/a1130178532_5.jpg">
</head>`;
const SC_OEMBED = { version: 1.0, type: "rich", provider_name: "SoundCloud", provider_url: "https://soundcloud.com", height: 400, width: "100%",
  title: "Flickermood by Forss", thumbnail_url: "https://i1.sndcdn.com/artworks-000067273316-smsiqx-t500x500.jpg", author_name: "Forss", author_url: "https://soundcloud.com/forss" };
const ALBUM = "https://ghostsandvodka.bandcamp.com/album/precious-blood-2";
const TRACK = "https://ghostsandvodka.bandcamp.com/track/andrea-loves-horses";
const SC = "https://soundcloud.com/forss/flickermood";

test("embedUrl takes only Bandcamp albums/songs and SoundCloud songs/playlists", () => {
  assert.deepEqual(C.embedUrl(ALBUM + "?from=search#x"), { kind: "bc", vi: "album", u: ALBUM });
  assert.deepEqual(C.embedUrl("http://GhostsAndVodka.bandcamp.com/track/Andrea-Loves-Horses/"), { kind: "bc", vi: "track", u: TRACK });
  assert.deepEqual(C.embedUrl("https://m.soundcloud.com/forss/flickermood/"), { kind: "sc", vi: "sc", u: SC });
  assert.equal(C.embedUrl("https://soundcloud.com/forss/sets/soulhack").u, "https://soundcloud.com/forss/sets/soulhack");
  // MU-EMB2: an artist's own page plays its songs and grows like a playlist.
  assert.deepEqual(C.embedUrl("http://www.soundcloud.com/Forss/"), { kind: "sc", vi: "sc", u: "https://soundcloud.com/Forss" });
  assert.equal(C.embedGrows(C.scBare("https://soundcloud.com/forss")), true);
  [
    "https://soundcloud.com/discover", "https://soundcloud.com/forss/likes", "https://soundcloud.com/forss/tracks",
    "https://soundcloud.com/discover/sets/x", "https://on.soundcloud.com/abc", "https://soundcloud.com.evil.com/a/b",
    "https://evil.com/x.bandcamp.com/album/y", "https://bandcamp.com/album/x", "https://daily.bandcamp.com/album/x",
    "https://x.bandcamp.com/music", "https://x.bandcamp.com/album/a/b", "javascript:alert(1)", "ftp://x.bandcamp.com/album/y", "", null, 5
  ].forEach((u) => assert.equal(C.embedUrl(u), null, String(u)));
});

test("bcParse reads the page's own id, title, artist and cover", () => {
  const r = C.bcParse(BC_ALBUM, ALBUM);
  assert.deepEqual(r, { k: "em:" + C.hash(ALBUM), t: "Precious Blood", a: "Ghosts and Vodka", al: "Precious Blood", s: "em", u: ALBUM, vi: "album", ai: "2914435326", art: "https://f4.bcbits.com/img/a1130178532_5.jpg" });
  const s = C.bcParse(BC_TRACK, TRACK);
  assert.equal(s.vi, "track"); assert.equal(s.ai, "1331673160"); assert.equal(s.t, "Andrea Loves Horses"); assert.equal(s.al, undefined);
  // A song page under an album address (or the other way) is refused.
  assert.equal(C.bcParse(BC_TRACK, "https://ghostsandvodka.bandcamp.com/album/andrea-loves-horses"), null);
  assert.equal(C.bcParse("<html>nothing</html>", ALBUM), null);
  assert.equal(C.bcParse(BC_ALBUM, SC), null);
  // A cover on another host is dropped.
  assert.equal(C.bcParse(BC_ALBUM.replace("f4.bcbits.com", "evil.example"), ALBUM).art, undefined);
});

test("scParse takes title, artist and cover from SoundCloud's oEmbed", () => {
  assert.deepEqual(C.scParse(SC_OEMBED, SC), { k: "em:" + C.hash(SC), t: "Flickermood", a: "Forss", s: "em", u: SC, vi: "sc", art: SC_OEMBED.thumbnail_url });
  assert.equal(C.scParse(Object.assign({}, SC_OEMBED, { provider_name: "Other" }), SC), null);
  assert.equal(C.scParse(SC_OEMBED, ALBUM), null);
  const b = C.scBare("https://soundcloud.com/forss/sets/soulhack");
  assert.equal(b.t, "soulhack"); assert.equal(b.a, "forss"); assert.equal(b.vi, "sc");
  assert.equal(C.scBare(ALBUM), null);
});

test("embedSrc makes only the services' own player addresses", () => {
  const a = C.bcParse(BC_ALBUM, ALBUM), s = C.scParse(SC_OEMBED, SC);
  assert.equal(C.embedSrc(a, { dark: true, color: "8A8A8A" }), "https://bandcamp.com/EmbeddedPlayer/album=2914435326/size=large/bgcol=333333/linkcol=8a8a8a/tracklist=true/artwork=small/transparent=true/");
  assert.match(C.embedSrc(s, { color: "zz" }), /^https:\/\/w\.soundcloud\.com\/player\/\?url=https%3A%2F%2Fsoundcloud\.com%2Fforss%2Fflickermood&auto_play=true&/);
  assert.equal(C.embedSrc(Object.assign({}, a, { ai: "1/../x" })), "");
  assert.equal(C.embedHeight(a), 400); assert.equal(C.embedHeight(s), 166);
  // A phone starts small: no track list, a song's height.
  assert.match(C.embedSrc(a, { small: true }), /\/tracklist=false\//);
  assert.equal(C.embedHeight(a, true), 120);
  assert.equal(C.embedGrows(a), true); assert.equal(C.embedGrows(s), false);
  assert.equal(C.embedGrows(C.scBare("https://soundcloud.com/forss/sets/soulhack")), true);
});

test("an em ref survives sync merges and never counts as a stream", () => {
  const a = C.bcParse(BC_ALBUM, ALBUM), s = C.scParse(SC_OEMBED, SC);
  assert.equal(C.isEmbed(a), true); assert.equal(C.isEmbed(s), true);
  assert.equal(C.isRemote(a), false); assert.equal(C.isRemote(s), false);
  let d = C.setLike(C.emptyData(), a, true, 1000);
  d = C.addPl(d, "Mix", [s, a], 2000).data;
  const m = C.mergeMusic(d, {});
  assert.deepEqual(m.likes[0].ai, "2914435326");
  assert.deepEqual(m.pls[0].it.map((x) => x.s + "|" + x.vi), ["em|sc", "em|album"]);
  // Tampered entries lose the player fields (they stay as names only).
  const bad = C.normRef(Object.assign({}, a, { u: "https://evil.example/album/x" }));
  assert.equal(bad.s, undefined); assert.equal(C.isEmbed(bad), false);
  assert.equal(C.normRef(Object.assign({}, a, { vi: "track" })).s, undefined);
  assert.equal(C.normRef(Object.assign({}, a, { ai: "x" })).s, undefined);
  assert.equal(C.normRef(Object.assign({}, s, { k: "ia:" + C.hash(SC) })).s, undefined);
});

// MU-EMB2: Bandcamp albums and SoundCloud pages that MusicBrainz knows.
const A = require(path.join(__dirname, "..", "music/artists.js"));
const MB_RELEASES = {"release-count": 7, "releases": [{"id": "3d0a0276-c561-4c2b-9fe3-d02f676d2181", "title": "Live at the Fireside Bowl - 02.12.2000", "date": "2020-04-09", "relations": [{"type": "purchase for download", "url": {"resource": "https://ghostsandvodka.bandcamp.com/album/live-at-the-fireside-bowl-02122000"}}]}, {"id": "4f126fe6-3687-4c45-8149-33dae49cc9d4", "title": "Precious Blood", "date": "2020-06-20", "relations": [{"type": "discogs", "url": {"resource": "https://www.discogs.com/release/15150950"}}, {"type": "purchase for download", "url": {"resource": "https://ghostsandvodka.bandcamp.com/album/precious-blood-2"}}, {"type": "purchase for mail-order", "url": {"resource": "https://ghostsandvodka.bandcamp.com/album/precious-blood-2"}}]}, {"id": "6dd76526-e067-4d10-9b34-d3b7be7b0734", "title": "Addicts and Drunks", "date": "2003-09-23", "relations": [{"type": "amazon asin", "url": {"resource": "https://www.amazon.com/gp/product/B0000DESII"}}, {"type": "discogs", "url": {"resource": "https://www.discogs.com/release/1841455"}}]}, {"id": "c0140146-0656-4556-9ca5-e1be788d283a", "title": "Precious Blood", "date": "2020-06-20", "relations": [{"type": "discogs", "url": {"resource": "https://www.discogs.com/release/28676998"}}, {"type": "purchase for download", "url": {"resource": "https://ghostsandvodka.bandcamp.com/album/precious-blood-2"}}]}]};
test("parseBc keeps one entry per Bandcamp album page, newest first (same year: by title), with its cover", () => {
  const l = A.parseBc(MB_RELEASES);
  assert.deepEqual(l.map((x) => [x.t, x.y, x.u]), [
    ["Live at the Fireside Bowl - 02.12.2000", 2020, "https://ghostsandvodka.bandcamp.com/album/live-at-the-fireside-bowl-02122000"],
    ["Precious Blood", 2020, "https://ghostsandvodka.bandcamp.com/album/precious-blood-2"]
  ]);
  assert.match(l[0].cv, /^https:\/\/coverartarchive\.org\/release\/[0-9a-f-]{36}\/front-250$/);
  // Other hosts, artist roots and tampered addresses are left out.
  const bad = { releases: [{ id: MB_RELEASES.releases[0].id, title: "X", relations: [
    { url: { resource: "https://ghostsandvodka.bandcamp.com/" } }, { url: { resource: "https://evil.example/album/x" } },
    { url: { resource: "https://x.bandcamp.com/album/b?b=<script>" } }, { url: { resource: "http://x.bandcamp.com/album/a?from=mb" } }] }] };
  assert.deepEqual(A.parseBc(bad).map((x) => x.u), ["https://x.bandcamp.com/album/a"]);
  assert.deepEqual(A.parseBc({}), []);
  assert.match(A.bcUrl("7f7e1171-393c-4c38-b236-8e4440b83b0d", 100), /release\?artist=7f7e1171-393c-4c38-b236-8e4440b83b0d&inc=url-rels&fmt=json&limit=100&offset=100$/);
  assert.equal(A.bcUrl("x"), "");
});

test("parseEmbedLinks / scOf find the Bandcamp page and the SoundCloud profile", () => {
  const j = { relations: [
    { type: "bandcamp", url: { resource: "https://ghostsandvodka.bandcamp.com/" } },
    { type: "soundcloud", url: { resource: "https://soundcloud.com/ghostsandvodka" } },
    { type: "youtube", url: { resource: "https://www.youtube.com/x" } }] };
  assert.deepEqual(A.parseEmbedLinks(j), { bc: true, sc: "https://soundcloud.com/ghostsandvodka" });
  assert.deepEqual(A.parseEmbedLinks({ relations: [{ type: "discogs", url: { resource: "https://www.discogs.com/artist/1" } }] }), { bc: false, sc: "" });
  assert.equal(A.scOf([{ n: "SoundCloud", u: "https://soundcloud.com/discover" }]), "");
  assert.match(A.tagUrl('post-rock"'), /query=tag%3A%22post%20rock%22/);
  assert.equal(A.tagUrl(""), "");
});

// MU-EMB3: a name typed in Search -> name.bandcamp.com and
// soundcloud.com/name; the artist page's grid (shape copied from a real
// page, 2026-11-29) gives every release with its player id.
const BC_BAND = `<html><head>
<meta property="og:title" content="Door213">
<meta property="og:type" content="band">
<meta property="og:url" content="https://door213.bandcamp.com">
<meta property="og:image" content="https://f4.bcbits.com/img/0046590392_23.jpg">
</head><body><ol id="music-grid" data-client-items="[{&quot;art_id&quot;:2317982457,&quot;artist&quot;:&quot;Door213, Guest&quot;,&quot;id&quot;:686356180,&quot;page_url&quot;:&quot;/album/later-one&quot;,&quot;title&quot;:&quot;Later One&quot;,&quot;type&quot;:&quot;album&quot;},{&quot;id&quot;:713423359,&quot;page_url&quot;:&quot;/album/cant-you-see&quot;,&quot;title&quot;:&quot;dupe&quot;,&quot;type&quot;:&quot;album&quot;},{&quot;id&quot;:5,&quot;page_url&quot;:&quot;https://evil.example/x&quot;,&quot;type&quot;:&quot;album&quot;}]">
<li data-item-id="album-713423359"
    data-band-id="1985259025"
    class="music-grid-item square first-four">
    <a href="/album/cant-you-see">
        <div class="art"><img src="https://f4.bcbits.com/img/a2789789634_2.jpg" alt="" /></div>
        <p class="title">
            Can&#39;t You See
        </p>
    </a>
</li>
<li data-item-id="track-3802737824"
    data-band-id="1985259025"
    class="music-grid-item square">
    <a href="/track/dont-forsake-me">
        <div class="art"><img class="lazy" src="/img/0.gif" data-original="https://f4.bcbits.com/img/a1_2.jpg" alt="" /></div>
        <p class="title">
            Don&#39;t Forsake Me<br><span class="artist-override">Door213 &amp; Friend</span>
        </p>
    </a>
</li>
</ol></body></html>`;

test("MU-EMB3: names -> the addresses tried", () => {
  assert.deepEqual(C.nameSlugs("Door213"), ["door213"]);
  assert.deepEqual(C.nameSlugs("Ghosts and Vodka"), ["ghostsandvodka", "ghosts-and-vodka"]);
  assert.deepEqual(C.nameSlugs("Sigur Rós"), ["sigurros", "sigur-ros"]);
  assert.deepEqual(C.nameSlugs("Simon & Garfunkel"), ["simonandgarfunkel", "simon-and-garfunkel"]);
  for (const q of ["", "a", "https://x.bandcamp.com", "a/b", "me@x", "Μπλε", "one two three four five six seven", "x".repeat(61)]) assert.deepEqual(C.nameSlugs(q), [], q);
});

test("MU-EMB3: a Bandcamp artist page -> every release with its player id", () => {
  const b = C.bcBand(BC_BAND, "door213");
  assert.equal(b.n, "Door213");
  assert.equal(b.u, "https://door213.bandcamp.com");
  assert.equal(b.art, "https://f4.bcbits.com/img/0046590392_23.jpg");
  assert.equal(b.items.length, 3);
  const [a, t, l] = b.items;
  assert.equal(a.u, "https://door213.bandcamp.com/album/cant-you-see");
  assert.equal(a.vi, "album"); assert.equal(a.ai, "713423359"); assert.equal(a.t, "Can't You See"); assert.equal(a.al, a.t); assert.equal(a.a, "Door213");
  assert.equal(a.art, "https://f4.bcbits.com/img/a2789789634_2.jpg");
  assert.ok(C.isEmbed(a));
  assert.equal(t.vi, "track"); assert.equal(t.t, "Don't Forsake Me"); assert.equal(t.a, "Door213 & Friend"); assert.equal(t.art, "https://f4.bcbits.com/img/a1_2.jpg");
  assert.equal(t.al, undefined);
  assert.equal(l.t, "Later One"); assert.equal(l.ai, "686356180"); assert.equal(l.a, "Door213, Guest");
  assert.equal(l.art, "https://f4.bcbits.com/img/a2317982457_2.jpg");
  assert.ok(C.embedSrc(a).indexOf("album=713423359") > 0);
});

test("MU-EMB3: what is not an artist page of that name gives nothing", () => {
  assert.equal(C.bcBand(BC_BAND, "other"), null);                       // og:url of another name
  assert.equal(C.bcBand(BC_BAND, "Bad Slug"), null);
  assert.equal(C.bcBand("<html><title>Sign up</title></html>", "door213"), null);   // bandcamp.com/signup
  assert.equal(C.bcBand(BC_BAND.replace('content="band"', 'content="website"'), "door213"), null);
  assert.equal(C.bcBand(null, "door213"), null);
  // An artist with one release: the page is that album.
  const one = C.bcBand(BC_ALBUM, "ghostsandvodka");
  assert.equal(one.items.length, 1);
  assert.equal(one.items[0].vi, "album");
  assert.equal(one.n, "Ghosts and Vodka");
});

// MU-EMB3b: addresses that are not the name (Wikidata ids, variants).
test("MU-EMB3b: name variants and the same-name check", () => {
  assert.deepEqual(C.nameMore("Door213"), ["thedoor213", "door213band", "door213music", "door213official"]);
  assert.deepEqual(C.nameMore("The Cure"), ["cure", "thecureband", "thecuremusic", "thecureofficial"]);
  assert.deepEqual(C.nameMore("Sun Music"), ["thesunmusic", "sunmusicband", "sunmusicofficial"]);
  assert.deepEqual(C.nameMore("https://x"), []);
  assert.ok(C.sameName("The Cure", "cure"));
  assert.ok(C.sameName("Door 213", "Door213"));
  assert.ok(C.sameName("Simon & Garfunkel", "simon and garfunkel"));
  assert.ok(!C.sameName("Door213 Tribute", "Door213"));
  assert.ok(!C.sameName("", ""));
});

test("MU-EMB3b: Wikidata keeps Bandcamp and SoundCloud ids", () => {
  assert.match(C.wdFindUrl("King Gizzard", "el"), /^https:\/\/www\.wikidata\.org\/w\/api\.php\?action=wbsearchentities&.*origin=\*.*language=el.*search=King%20Gizzard$/);
  assert.equal(C.wdFindUrl("https://x", "en"), "");
  const found = { search: [
    { id: "Q19366461", label: "King Gizzard & the Lizard Wizard", match: { type: "alias", text: "King Gizzard and the Lizard Wizard" } },
    { id: "Q1", label: "King Gizzard (album)", match: { type: "label", text: "King Gizzard (album)" } },
    { id: "bad", label: "King Gizzard and the Lizard Wizard" }
  ] };
  assert.deepEqual(C.wdHits(found, "King Gizzard and the Lizard Wizard"), ["Q19366461"]);
  assert.deepEqual(C.wdHits(null, "x"), []);
  assert.equal(C.wdClaimsUrl(["Q19366461", "nope"]), "https://www.wikidata.org/w/api.php?action=wbgetentities&props=claims&format=json&origin=*&ids=Q19366461");
  assert.equal(C.wdClaimsUrl([]), "");
  const snak = (v, rank) => ({ rank: rank || "normal", mainsnak: { datavalue: { value: v } } });
  const ents = { entities: { Q19366461: { claims: {
    P3283: [snak("KingGizzard"), snak("evil.example/x"), snak("old", "deprecated")],
    P3040: [snak("king-gizzard-the-lizard-wizard"), snak("discover"), snak("a/b")]
  } } } };
  assert.deepEqual(C.wdEmbedIds(ents, ["Q19366461", "Q2"]), { bc: ["kinggizzard"], sc: ["king-gizzard-the-lizard-wizard"], yt: [], sp: [] });
  assert.deepEqual(C.wdEmbedIds(null, ["Q1"]), { bc: [], sc: [], yt: [], sp: [] });
});
