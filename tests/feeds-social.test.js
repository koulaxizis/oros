// Reader R1 (Inoreader plan): Telegram channels, YouTube choices,
// more platforms in discovery, and social networks through the
// user's own RSSHub or RSS-Bridge.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../feeds/core.js");
global.orosFeedsCore = C;
const S = require("../feeds/sources.js");

const NOW = Date.UTC(2026, 11, 25, 12, 0, 0);

// The shape of https://t.me/s/<name> (trimmed): channel header, then
// the posts oldest first.
const TG = `<!DOCTYPE html><html><head>
<meta property="og:title" content="orOS news &amp; notes">
<meta property="og:image" content="https://cdn4.cdn-telegram.org/file/logo.jpg">
<meta property="og:description" content="What is new in orOS">
</head><body>
<div class="tgme_channel_info"><div class="tgme_channel_info_header"><div class="tgme_channel_info_header_title"><span dir="auto">orOS news &amp; notes</span></div></div>
<div class="tgme_channel_info_description">What is new in orOS</div></div>
<section class="tgme_channel_history js-message_history">
<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message text_not_supported_wrap js-widget_message" data-post="orosnews/41" data-view="x">
<div class="tgme_widget_message_bubble">
<div class="tgme_widget_message_author accent_color"><a class="tgme_widget_message_owner_name" href="https://t.me/orosnews"><span dir="auto">orOS news &amp; notes</span></a></div>
<a class="tgme_widget_message_photo_wrap 1 blured" href="https://t.me/orosnews/41" style="width:800px;background-image:url('https://cdn4.cdn-telegram.org/file/p41.jpg')"></a>
<div class="tgme_widget_message_text js-message_text" dir="auto">New Reader<br/>Now with <b>Telegram</b> <a href="https://useoros.online/">useoros.online</a><div class="x">nested</div> end</div>
<div class="tgme_widget_message_footer compact js-message_footer"><div class="tgme_widget_message_info short js-message_info"><span class="tgme_widget_message_views">1.2K</span><span class="copyonclick"><a class="tgme_widget_message_date" href="https://t.me/orosnews/41"><time datetime="2026-12-24T09:11:08+00:00" class="time">09:11</time></a></span></div></div>
</div></div></div>
<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message js-widget_message" data-post="orosnews/42">
<div class="tgme_widget_message_bubble">
<div class="tgme_widget_message_text js-message_text" dir="auto">Read the notes</div>
<a class="tgme_widget_message_link_preview" href="https://useoros.online/whatsnew/"><i class="link_preview_right_image" style="background-image:url('https://useoros.online/og.png')"></i><div class="link_preview_site_name">orOS</div><div class="link_preview_title">What's new</div><div class="link_preview_description">All the changes</div></a>
<video src="https://cdn4.cdn-telegram.org/file/v42.mp4" class="tgme_widget_message_video js-message_video"></video>
<a class="tgme_widget_message_date" href="https://t.me/orosnews/42"><time datetime="2026-12-25T08:00:00+00:00" class="time">08:00</time></a>
</div></div></div>
</section></body></html>`;

test("Telegram: channel addresses", () => {
  assert.equal(C.telegramName("https://t.me/orosnews"), "orosnews");
  assert.equal(C.telegramName("t.me/s/orosnews/41"), "orosnews");
  assert.equal(C.telegramName("https://telegram.me/orosnews"), "orosnews");
  assert.equal(C.telegramName("https://t.me/joinchat/AAAA"), "");
  assert.equal(C.telegramName("https://t.me/+AbCdEf"), "");
  assert.equal(C.telegramName("https://t.me/abc"), "");          // too short to be a channel
  assert.equal(C.telegramName("https://example.com/orosnews"), "");
  assert.ok(C.isTelegramPage("https://t.me/s/orosnews"));
  assert.ok(!C.isTelegramPage("https://t.me/orosnews"));
  assert.deepEqual(C.platformFeeds("https://t.me/orosnews").map((c) => [c.url, c.tag]), [["https://t.me/s/orosnews", "telegram"]]);
});

test("Telegram: the public page reads as a feed, newest first", () => {
  const p = C.parseFeed(TG, "https://t.me/s/orosnews", NOW);
  assert.ok(p);
  assert.equal(p.kind, "telegram");
  assert.equal(p.title, "orOS news & notes");
  assert.equal(p.site, "https://t.me/orosnews");
  assert.equal(p.desc, "What is new in orOS");
  assert.equal(p.items.length, 2);
  const [b, a] = p.items;
  assert.equal(b.link, "https://t.me/orosnews/42");
  assert.equal(b.date, Date.UTC(2026, 11, 25, 8, 0, 0));
  assert.match(b.html, /<blockquote><p><a href="https:\/\/useoros\.online\/whatsnew\/">What&#39;s new<\/a><\/p><p>All the changes<\/p><\/blockquote>/);
  assert.equal(b.img, "https://useoros.online/og.png");
  assert.deepEqual(b.enc && b.enc.url, "https://cdn4.cdn-telegram.org/file/v42.mp4");
  assert.equal(a.key, "https://t.me/orosnews/41");
  assert.equal(a.title, "New Reader");                // the first line
  assert.equal(a.author, "orOS news & notes");
  assert.equal(a.img, "https://cdn4.cdn-telegram.org/file/p41.jpg");
  assert.match(a.html, /<b>Telegram<\/b>/);
  assert.match(a.html, /nested<\/div> end$/);         // nested blocks stay inside the text
  assert.match(a.snip, /New Reader Now with Telegram/);
});

test("Telegram: other HTML, and the same HTML elsewhere, is no feed", () => {
  assert.equal(C.parseFeed("<html><body>Hello</body></html>", "https://t.me/s/orosnews", NOW), null);
  assert.equal(C.parseFeed(TG, "https://example.com/s/orosnews", NOW), null);
  // a post's markup cannot reach outside its own text block
  const evil = TG.replace("Read the notes", "<img src=x onerror=alert(1)>Read");
  const p = C.parseFeed(evil, "https://t.me/s/orosnews", NOW);
  assert.ok(p.items[0].html.indexOf("onerror") >= 0, "raw markup is kept here; sanitize.js cleans it on display like any feed");
});

test("YouTube: a channel gives all videos, without Shorts and Shorts only", () => {
  const id = "UCX6OQ3DkcsbYNE6H8uQQuVA";
  const list = C.platformFeeds("https://www.youtube.com/channel/" + id + "/videos");
  assert.deepEqual(list.map((c) => c.tag), ["yt-all", "yt-long", "yt-shorts"]);
  assert.equal(list[0].url, "https://www.youtube.com/feeds/videos.xml?channel_id=" + id);
  assert.equal(list[1].url, "https://www.youtube.com/feeds/videos.xml?playlist_id=UULFX6OQ3DkcsbYNE6H8uQQuVA");
  assert.equal(list[2].url, "https://www.youtube.com/feeds/videos.xml?playlist_id=UUSHX6OQ3DkcsbYNE6H8uQQuVA");
  assert.equal(C.platformFeeds("https://m.youtube.com/user/somebody")[0].url, "https://www.youtube.com/feeds/videos.xml?user=somebody");
  assert.equal(C.platformFeeds("https://youtu.be/abcdefghijk?list=PLabcdefghijklmn")[0].url,
    "https://www.youtube.com/feeds/videos.xml?playlist_id=PLabcdefghijklmn");
  assert.equal(C.platformFeeds("https://music.youtube.com/playlist?list=PLabcdefghijklmn")[0].tag, "yt-list");
});

test("YouTube: @name pages, videos and Shorts name their channel", () => {
  const id = "UCX6OQ3DkcsbYNE6H8uQQuVA";
  assert.equal(C.youtubeChannelIn('<meta itemprop="identifier" content="' + id + '">'), id);
  assert.equal(C.youtubeChannelIn('<link rel="canonical" href="https://www.youtube.com/channel/' + id + '">'), id);
  assert.equal(C.youtubeChannelIn('<meta itemprop="channelId" content="' + id + '">"channelId":"UCaaaaaaaaaaaaaaaaaaaaaa"'), id);
  assert.equal(C.youtubeChannelIn('{"externalId":"' + id + '"}'), id);
  assert.equal(C.youtubeChannelIn("<html>consent</html>"), "");
});

test("Discovery knows Lemmy, PeerTube, Pixelfed, Tumblr and Substack", () => {
  const urls = (u) => C.platformFeeds(u).map((c) => c.url);
  assert.deepEqual(urls("https://lemmy.world/c/technology"),
    ["https://lemmy.world/feeds/c/technology.xml?sort=New", "https://lemmy.world/feeds/videos.xml?videoChannelName=technology"]);
  assert.deepEqual(urls("https://lemmy.world/u/someone"), ["https://lemmy.world/feeds/u/someone.xml?sort=New"]);
  assert.deepEqual(urls("https://framatube.org/a/framasoft"), ["https://framatube.org/feeds/videos.xml?accountName=framasoft"]);
  assert.deepEqual(urls("https://pixelfed.social/dansup"), ["https://pixelfed.social/users/dansup.atom"]);
  assert.deepEqual(urls("https://www.tumblr.com/staff"), ["https://staff.tumblr.com/rss"]);
  assert.deepEqual(urls("https://www.tumblr.com/dashboard"), []);
  assert.deepEqual(urls("https://open.substack.com/pub/someone"), ["https://someone.substack.com/feed"]);
  // Mastodon still first for @user
  assert.deepEqual(urls("https://mastodon.social/@Gargron"), ["https://mastodon.social/@Gargron.rss"]);
});

test("Social networks: which need a bridge, and the bridge address", () => {
  assert.equal(S.socialSite("https://www.facebook.com/somepage"), "facebook");
  assert.equal(S.socialSite("https://m.facebook.com/somepage"), "facebook");
  assert.equal(S.socialSite("instagram.com/nasa"), "instagram");
  assert.equal(S.socialSite("https://twitter.com/nasa"), "x");
  assert.equal(S.socialSite("https://x.com/nasa"), "x");
  assert.equal(S.socialSite("https://www.threads.net/@nasa"), "threads");
  assert.equal(S.socialSite("https://www.tiktok.com/@nasa"), "tiktok");
  assert.equal(S.socialSite("https://www.youtube.com/@nasa"), "");
  assert.equal(S.socialSite("https://notfacebook.com/x"), "");
  assert.equal(S.normBridge("rsshub.example.org/"), "https://rsshub.example.org");
  assert.equal(S.normBridge("http://192.168.1.5:1200"), "http://192.168.1.5:1200");
  assert.equal(S.normBridge("https://host/rss-bridge/index.php?action=list"), "https://host/rss-bridge");
  assert.equal(S.normBridge("https://user:pw@host"), "");
  assert.equal(S.normBridge("javascript:alert(1)"), "");
  // the synced setting takes exactly that form
  const d = C.emptyData();
  assert.ok(C.putSetting(d, "bridge", "https://rsshub.example.org", NOW));
  assert.equal(C.setting(d, "bridge"), "https://rsshub.example.org");
  assert.ok(!C.putSetting(d, "bridge", "https://rsshub.example.org/", NOW));
  assert.ok(!C.putSetting(d, "bridge", "ftp://x", NOW));
  assert.equal(C.setting(C.merge(d, null), "bridge"), "https://rsshub.example.org");
});

test("Bridge: what answers at the address", () => {
  const p = S.bridgeProbe("https://b.example");
  assert.equal(p.rsshub, "https://b.example/api/radar/rules/github.com");
  assert.equal(p.rssbridge, "https://b.example/?action=list");
  assert.equal(S.bridgeKindOf("rsshub", JSON.stringify({ _name: "GitHub", ".": [{ source: ["/:user"], target: "/github/repos/:user" }] })), "rsshub");
  assert.equal(S.bridgeKindOf("rsshub", "<html>Welcome</html>"), "");
  assert.equal(S.bridgeKindOf("rssbridge", JSON.stringify({ bridges: { FacebookBridge: {} }, total: 1 })), "rssbridge");
  assert.equal(S.bridgeKindOf("rssbridge", JSON.stringify({ _name: "x" })), "");
});

test("RSSHub: the radar rules turn the page into a route", () => {
  assert.deepEqual(S.radarHost("www.instagram.com"), { domain: "instagram.com", sub: "www" });
  assert.deepEqual(S.radarHost("x.com"), { domain: "x.com", sub: "." });
  assert.deepEqual(S.radarHost("news.bbc.co.uk"), { domain: "bbc.co.uk", sub: "news" });
  assert.deepEqual(S.radarBind("/:id", ["nasa"]), { id: "nasa" });
  assert.deepEqual(S.radarBind("/profile/:id?", ["profile"]), {});
  assert.equal(S.radarBind("/:id", ["nasa", "status", "1"]), null);
  assert.deepEqual(S.radarBind("/:id/*", ["nasa", "status", "1"]), { id: "nasa" });
  assert.equal(S.radarBind("/search?q=:q", ["search"]), null);
  assert.equal(S.radarFill("/twitter/user/:id/:routeParams?", { id: "nasa" }), "/twitter/user/nasa");
  assert.equal(S.radarFill("/twitter/user/:id", {}), "");
  const rules = JSON.stringify({
    _name: "X (Twitter)",
    ".": [{ title: "User timeline", source: ["/:id"], target: "/twitter/user/:id" },
          { title: "Media", source: ["/:id/media"], target: "/twitter/media/:id" }],
    "mobile": [{ title: "x", source: ["/:id"], target: "/nope/:id" }]
  });
  assert.deepEqual(S.rsshubFeeds("https://b.example", "https://x.com/nasa", rules),
    [{ url: "https://b.example/twitter/user/nasa", title: "User timeline" }]);
  assert.deepEqual(S.rsshubFeeds("https://b.example", "https://www.x.com/nasa/media", rules),
    [{ url: "https://b.example/twitter/media/nasa", title: "Media" }]);
  assert.deepEqual(S.rsshubFeeds("https://b.example", "https://x.com/a%20b", rules),
    [{ url: "https://b.example/twitter/user/a%20b", title: "User timeline" }]);
  assert.deepEqual(S.rsshubFeeds("https://b.example", "https://x.com/nasa", "null"), []);
  assert.deepEqual(S.rsshubFeeds("https://b.example", "https://x.com/nasa", "<html>"), []);
});

test("RSS-Bridge: findfeed answers, only on the bridge itself", () => {
  const base = "https://b.example/rss-bridge";
  assert.equal(S.rssBridgeFindUrl(base, "https://www.facebook.com/nasa"),
    "https://b.example/rss-bridge/?action=findfeed&format=Atom&url=https%3A%2F%2Fwww.facebook.com%2Fnasa");
  const ans = JSON.stringify([
    { url: "https://b.example/rss-bridge/?action=display&bridge=FacebookBridge&context=User&u=nasa&format=Html", bridgeMeta: { name: "Facebook Bridge" } },
    { url: "https://evil.example/?action=display", bridgeMeta: { name: "Elsewhere" } },
    { nope: 1 }
  ]);
  assert.deepEqual(S.rssBridgeFeeds(base, ans), [{
    url: "https://b.example/rss-bridge/?action=display&bridge=FacebookBridge&context=User&u=nasa&format=Atom", title: "Facebook Bridge" }]);
  assert.deepEqual(S.rssBridgeFeeds(base, "{}"), []);
});

// ---------- R2: feeds made from a page ----------
const PAGE = `<!doctype html><html><head><title>Δήμος — Ανακοινώσεις</title>
<meta name="description" content="Νέα του δήμου"><script>var x = "<a href='/no'>no link here at all</a>";</script></head><body>
<header><nav><a href="/a">Αρχική σελίδα του δήμου</a><a href="/b">Επικοινωνία με τον δήμο</a><a href="/c">Υπηρεσίες για τους πολίτες</a></nav></header>
<main><ul class="news-list">
<li class="news-item item-1"><a class="title" href="/news/1">Κλειστοί οι δρόμοι την Κυριακή</a><time datetime="2026-12-20T10:00:00+02:00">20/12</time><p>Λόγω αγώνα δρόμου<br>από τις 8 το πρωί.</p><img src="/img/1.jpg"></li>
<li class="news-item item-2"><a class="title" href="/news/2">Νέο ωράριο στη βιβλιοθήκη</a><p>Ανοιχτά και τα Σάββατα</p></li>
<li class="news-item item-3"><a class="title" href="/news/3?x=1&amp;y=2">Διακοπή νερού στο κέντρο</a></li>
<li class="news-item"><a class="title" href="/news/2">Νέο ωράριο στη βιβλιοθήκη</a></li>
</ul>
<p>Ο δήμος ενημερώνει τους πολίτες.</p>
</main>
<footer><a href="/x">Όροι χρήσης της ιστοσελίδας</a><a href="/y">Πολιτική απορρήτου του δήμου</a><a href="/z">Δήλωση προσβασιμότητας σελίδας</a></footer>
</body></html>`;

test("Page feeds: the address carries the pattern, the id differs from the page", () => {
  const u = C.pageFeedUrl("https://dimos.example.gr/news", "pick", "ul.news-list/li.news-item/a.title");
  assert.equal(u, "https://dimos.example.gr/news#oros-pick=ul.news-list/li.news-item/a.title");
  assert.equal(C.normUrl(u), u);
  assert.deepEqual(C.parsePageUrl(u), { page: "https://dimos.example.gr/news", kind: "pick", sig: "ul.news-list/li.news-item/a.title" });
  assert.notEqual(C.feedId(u), C.feedId("https://dimos.example.gr/news"));
  const w = C.pageFeedUrl("https://dimos.example.gr/news", "watch");
  assert.equal(w, "https://dimos.example.gr/news#oros-watch");
  assert.equal(C.parsePageUrl(w).kind, "watch");
  assert.equal(C.normUrl("https://dimos.example.gr/news#top"), "https://dimos.example.gr/news");
  assert.equal(C.pageFeedUrl("https://dimos.example.gr/news", "pick", "a<b"), "");
  assert.equal(C.parsePageUrl("https://dimos.example.gr/news#oros-pick="), null);
  // a feed record with such an address survives normalisation and merge
  const d = C.emptyData();
  d.feeds.push({ id: C.feedId(u), url: u, title: "Δήμος", site: "", folder: "", img: -1, m: NOW });
  const m = C.merge(d, null);
  assert.equal(m.feeds.length, 1);
  assert.equal(m.feeds[0].url, u);
  assert.ok(C.isPageFeed(m.feeds[0]));
});

test("Page feeds: the article list is found, menus and footers are not", () => {
  const g = C.linkGroups(PAGE, "https://dimos.example.gr/news");
  assert.equal(g.length, 1);
  assert.equal(g[0].sig, "main/ul.news-list/li.news-item/a.title");
  assert.equal(g[0].n, 3);
  assert.deepEqual(g[0].samples, ["Κλειστοί οι δρόμοι την Κυριακή", "Νέο ωράριο στη βιβλιοθήκη", "Διακοπή νερού στο κέντρο"]);
});

test("Page feeds: the picked links become articles", () => {
  const url = C.pageFeedUrl("https://dimos.example.gr/news", "pick", "main/ul.news-list/li.news-item/a.title");
  const p = C.parseFeed(PAGE, url, NOW);
  assert.equal(p.kind, "page");
  assert.equal(p.title, "Δήμος — Ανακοινώσεις");
  assert.equal(p.site, "https://dimos.example.gr/news");
  assert.equal(p.items.length, 3);
  assert.equal(p.items[0].link, "https://dimos.example.gr/news/1");
  assert.equal(p.items[0].date, Date.UTC(2026, 11, 20, 8, 0, 0));
  assert.equal(p.items[0].img, "https://dimos.example.gr/img/1.jpg");
  assert.match(p.items[0].snip, /Λόγω αγώνα δρόμου από τις 8 το πρωί/);
  assert.equal(p.items[2].link, "https://dimos.example.gr/news/3?x=1&y=2");
  // another pattern: nothing; the plain page is still no feed
  assert.equal(C.parseFeed(PAGE, C.pageFeedUrl("https://dimos.example.gr/news", "pick", "div/a"), NOW).items.length, 0);
  assert.equal(C.parseFeed(PAGE, "https://dimos.example.gr/news", NOW), null);
});

test("Page watch: one version per text, the change line by line", () => {
  const url = C.pageFeedUrl("https://dimos.example.gr/news", "watch");
  const a = C.parseFeed(PAGE, url, NOW);
  assert.equal(a.kind, "watch");
  assert.equal(a.items.length, 1);
  assert.match(a.text, /Ο δήμος ενημερώνει τους πολίτες\./);
  assert.ok(a.text.indexOf("Όροι χρήσης") < 0, "the footer is not watched");
  const b = C.parseFeed(PAGE.replace("Ανοιχτά και τα Σάββατα", "Ανοιχτά και τις Κυριακές"), url, NOW);
  assert.notEqual(a.items[0].key, b.items[0].key);
  assert.equal(C.parseFeed(PAGE, url, NOW).items[0].key, a.items[0].key);
  const d = C.pageDiff(a.text, b.text);
  assert.deepEqual(d.added, ["Νέο ωράριο στη βιβλιοθήκη Ανοιχτά και τις Κυριακές"]);
  assert.deepEqual(d.removed, ["Νέο ωράριο στη βιβλιοθήκη Ανοιχτά και τα Σάββατα"]);
});
