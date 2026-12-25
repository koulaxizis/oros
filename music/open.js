// ============================================================
// orOS Music — open.js (open catalogues, v1.0.0)
// Free and legal music from three open catalogues, read straight
// from the browser when the user browses or searches (never in the
// background):
//   ia  Internet Archive  advancedsearch + metadata APIs, no key.
//       Only items with a Creative Commons / public-domain licence,
//       plus the Live Music Archive (collection "etree": bands that
//       allow free, non-commercial sharing of their live tapes).
//       The 78rpm / Great 78 collections are left out.
//   ov  Openverse         audio API (category music), no key; CC/PD
//       only by design. Tracks it lists from Jamendo stream only
//       (Jamendo's terms forbid offline copies).
//   cc  ccMixter          query API, no key; every upload is CC.
//   jm  Jamendo           API v3.0 with orOS's one public client id
//       (since wave 3): tracks, albums, artists, radios. Streaming
//       only (Jamendo's terms forbid offline copies); every song links
//       back to its Jamendo page and credits Jamendo.
// Audio always streams straight from the source (never through the
// relay); JSON goes direct, the Mail relay's "web" op is only the
// fallback when a site sends no CORS headers (../feeds/fetch.js).
//
// A track from here ("remote ref") is the same shape the rest of
// Music uses, plus: s (source), u (https audio), pg (https page),
// art (https cover), li (licence), vi (Openverse's own source),
// off (1 = the licence and source allow an offline copy).
// Pure parts (URLs, parsers, licences, credits) run in Node too;
// tests/music.test.js covers them with copied API answers.
// ============================================================
(function (root) {
  "use strict";

  var C = root.OrosMusicCore || (typeof require === "function" ? require("./core.js").OrosMusicCore : null);
  // ccMixter pages hold 10: its server drops the connection when one
  // answer passes about 128 KB, and 20 search hits with many files each
  // (stems, zips, flac) went past that (MU-CC1, 2026-11-11).
  // Funkwhale pages hold 50: most songs on a pod carry no licence and are
  // left out on the device, so a page of 20 often showed none (MU-FW).
  var PAGE = { ia: 24, ov: 20, cc: 10, jm: 20, au: 20, eu: 20, km: 20, dp: 20, fw: 50 };
  // Registered by Chris at devportal.jamendo.com (2026-10-16); public,
  // one for every orOS user, non-commercial use.
  var JM_CLIENT = "e04c6e83";
  var DEFAULT_RELAY = "https://oros-mail-relay.koulaxizis.workers.dev";   // = mail.js, podcasts.js
  var CACHE_MS = 30 * 60 * 1000, CACHE_MAX = 80;

  var SOURCES = {
    ia: { name: "Internet Archive", home: "https://archive.org/details/audio" },
    ov: { name: "Openverse", home: "https://openverse.org/audio" },
    cc: { name: "ccMixter", home: "https://ccmixter.org/" },
    jm: { name: "Jamendo", home: "https://www.jamendo.com/" },
    // MU-SRC (wave 2): free to listen, mostly no free licence; streaming only.
    au: { name: "Audius", home: "https://audius.co/" },
    // MU-SRC: open-licence recordings of European archives; each user's own API key.
    eu: { name: "Europeana", home: "https://www.europeana.eu/" },
    // MU-SRC2 (wave 2b): three Internet Archive collections shown as their own
    // sources (albums are Internet Archive items, s "ia"), Kevin MacLeod's
    // catalogue (incompetech, CC BY 4.0) and DPLA (each user's own API key).
    fm: { name: "Free Music Archive", home: "https://archive.org/details/freemusicarchive" },
    mo: { name: "Musopen", home: "https://archive.org/details/musopen" },
    jb: { name: "National Jukebox", home: "https://www.loc.gov/collections/national-jukebox/" },
    km: { name: "Kevin MacLeod", home: "https://incompetech.com/music/royalty-free/" },
    dp: { name: "DPLA", home: "https://dp.la/" },
    // MU-FW: the public libraries of the open.audio Funkwhale pod (and the
    // pods it follows); only songs with a Creative Commons licence or CC0.
    fw: { name: "Funkwhale", home: "https://open.audio/" }
  };
  // The order sources are shown in.
  var SOURCE_ORDER = ["jm", "ia", "fm", "ov", "cc", "km", "fw", "au", "mo", "jb", "eu", "dp"];
  // Sources whose albums are Internet Archive items (one search each).
  var IA_SOURCES = ["ia", "fm", "mo", "jb"];
  // Openverse's own sources, for the credit line.
  var OV_VIA = { jamendo: "Jamendo", freesound: "Freesound", wikimedia_audio: "Wikimedia Commons", ccmixter: "ccMixter" };

  // ---------- 1. Licences ----------
  // li: "cc0" | "pdm" | "lma" | "by[-nc][-sa|-nd]" | "[nc-]sampling+", plus " <version>".
  var LI_RE = /^(cc0|pdm|lma|by(-nc)?(-sa|-nd)?|(nc-)?sampling\+)( \d\.\d)?$/;
  function licFromUrl(url) {
    var s = String(url || "").toLowerCase();
    if (!/creativecommons\.org\//.test(s)) return "";
    if (/\/publicdomain\/zero\//.test(s)) return "cc0";
    if (/\/publicdomain\/(mark|certification)\//.test(s) || /\/licenses\/publicdomain/.test(s)) return "pdm";
    var m = /\/licenses\/([a-z+-]+)\/(\d\.\d)/.exec(s) || /\/licenses\/([a-z+-]+)\/?/.exec(s);
    if (!m) return "";
    var code = m[1].replace(/-+$/, "");
    var li = code + (m[2] ? " " + m[2] : "");
    return LI_RE.test(li) ? li : "";
  }
  function licFromCode(code, ver) {
    var c = String(code || "").toLowerCase().trim();
    var v = /^\d\.\d$/.test(String(ver || "")) ? " " + ver : "";
    if (c === "cc0" || c === "pdm") return c;
    var li = c + v;
    return LI_RE.test(li) ? li : "";
  }
  function licParts(li) { var m = /^(\S+)(?: (\d\.\d))?$/.exec(String(li || "")); return m ? { c: m[1], v: m[2] || "" } : { c: "", v: "" }; }
  function licLabel(li, lang) {
    var p = licParts(li);
    if (p.c === "cc0") return "CC0";
    if (p.c === "pdm") return tr("open.lic.pd", lang);
    if (p.c === "lma") return tr("open.lic.lma", lang);
    if (!p.c) return tr("open.lic.unknown", lang);
    return "CC " + p.c.toUpperCase() + (p.v ? " " + p.v : "");
  }
  function licShort(li) {
    var p = licParts(li);
    if (p.c === "cc0") return "CC0";
    if (p.c === "pdm") return "PD";
    if (p.c === "lma") return "LMA";
    return p.c ? "CC " + p.c.toUpperCase() : "";
  }
  function licUrl(li) {
    var p = licParts(li);
    if (p.c === "cc0") return "https://creativecommons.org/publicdomain/zero/1.0/";
    if (p.c === "pdm") return "https://creativecommons.org/publicdomain/mark/1.0/";
    if (p.c === "lma") return "https://archive.org/details/etree";
    if (!p.c) return "";
    return "https://creativecommons.org/licenses/" + p.c + "/" + (p.v || (/sampling/.test(p.c) ? "1.0" : "4.0")) + "/";
  }

  // ---------- 2. Small helpers ----------
  function str(v) {
    if (Array.isArray(v)) v = v[0];
    return C.clean(typeof v === "number" ? String(v) : v);
  }
  function https(u) {
    var s = typeof u === "string" ? u.trim() : "";
    if (/^http:\/\/([a-z0-9-]+\.)*(ccmixter\.org|archive\.org|openverse\.org|jamendo\.com|freesound\.org|wikimedia\.org|europeana\.eu|dp\.la|incompetech\.com)(\/|$)/i.test(s)) s = "https://" + s.slice(7);
    return /^https:\/\/[^\s"'<>]+$/i.test(s) && s.length <= 1000 ? s : "";
  }
  // "245.3" | "4:05" | "1:02:03" -> seconds
  function secs(v) {
    if (typeof v === "number") return v > 0 && v < 360000 ? Math.round(v) : 0;
    var s = String(v || "").trim();
    if (/^\d+(\.\d+)?$/.test(s)) return secs(+s);
    if (/^\d+(:\d{1,2}){1,2}$/.test(s)) { var n = 0; s.split(":").forEach(function (x) { n = n * 60 + (+x); }); return secs(n); }
    return 0;
  }
  function qs(p) {
    return Object.keys(p).filter(function (k) { return p[k] !== "" && p[k] != null; })
      .map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(p[k]); }).join("&");
  }
  // Words of a free-text query, safe inside an archive.org Lucene query.
  function iaWords(q) {
    return String(q || "").replace(/[\\+\-!(){}[\]^"~*?:/&|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  }
  function key(prefix, id) { return prefix + ":" + C.hash(String(id)); }
  function ref(o) {
    var r = C.normRef(o);
    return r && r.s ? r : null;
  }
  // MU-GEN: the genre words a source gives with a song (row field gt,
  // never kept in the synced refs; a like stores only its bucket).
  function withGenre(r, words) {
    var w = (Array.isArray(words) ? words : [words]).map(function (x) { return typeof x === "string" ? x : ""; }).join(", ");
    var g = C.clean(w, 120);
    if (r && g) r.gt = g;
    return r;
  }

  // ---------- 3. Internet Archive ----------
  // Music only, open licences only, no 78rpm (legal dispute) and no
  // spoken word / radio collections.
  var IA_BASE = "mediatype:(audio OR etree) AND -collection:(78rpm OR georgeblood OR librivoxaudio OR audio_bookspoetry OR oldtimeradio OR podcasts OR radioprograms)" +
    " AND (collection:(etree) OR licenseurl:(*creativecommons.org*))";
  // MU-SRC2: the National Jukebox (Library of Congress) copies on the Internet
  // Archive sit in its 78rpm collection, which IA_BASE leaves out; only these
  // items, marked public domain, and only recordings old enough to be public
  // domain in the US (published before 1926 in 2026: 100 years after
  // publication, Music Modernization Act) are asked.
  function jbLastYear(now) { return new Date(now || Date.now()).getUTCFullYear() - 101; }
  function jbItem(id) { return /^loc-jukebox-/.test(String(id || "")); }
  function iaBase(scope, now) {
    if (scope === "jb") return "mediatype:(audio) AND identifier:(loc-jukebox-*) AND licenseurl:(*publicdomain*) AND year:[1800 TO " + jbLastYear(now) + "]";
    if (scope === "fm") return IA_BASE + " AND collection:(freemusicarchive)";
    if (scope === "mo") return IA_BASE + " AND (collection:(musopen) OR subject:(musopen))";
    return IA_BASE;
  }
  var IA_FL = ["identifier", "title", "creator", "date", "year", "licenseurl", "collection", "downloads", "format"];
  // Lossless formats an item may hold (MU-DIG lossless filter).
  var IA_LL = ["Flac", "24bit Flac", "Shorten", "WAVE", "Apple Lossless Audio", "AIFF"];
  function iaSearchUrl(o) {
    o = o || {};
    var parts = [];
    var w = iaWords(o.q);
    if (w) parts.push("(" + w + ")");
    if (o.creator) parts.push('creator:("' + iaWords(o.creator) + '")');
    if (o.subject) parts.push("subject:(" + iaWords(o.subject) + ")");
    if (o.coll) parts.push("collection:(" + iaWords(o.coll) + ")");
    var F = o.f ? normFilter(o.f) : null, sort = o.sort;
    if (F) {
      if (F.g) parts.push("subject:(" + iaWords(genreWord(F.g)) + ")");
      if (F.cc && countryEn(F.cc)) parts.push("coverage:(" + iaWords(countryEn(F.cc)) + ")");
      if (F.y0 || F.y1) parts.push("year:[" + (F.y0 || YEAR_MIN) + " TO " + (F.y1 || 2100) + "]");
      if (F.pd) parts.push("licenseurl:(*publicdomain*)");
      if (F.ll) parts.push("format:(" + IA_LL.map(function (x) { return '"' + x + '"'; }).join(" OR ") + ")");
      if (F.sort === "new") sort = "publicdate desc";
      // Deep dig (MU-DIG): rarely played, best rated first.
      if (F.sort === "dig") { parts.push("downloads:[10 TO 1000]"); sort = "avg_rating desc"; }
    }
    parts.push(iaBase(o.scope, o.now));
    var p = "q=" + encodeURIComponent(parts.join(" AND "));
    IA_FL.forEach(function (f) { p += "&fl%5B%5D=" + f; });
    p += "&sort%5B%5D=" + encodeURIComponent(sort || "downloads desc");
    if (sort === "avg_rating desc") p += "&sort%5B%5D=" + encodeURIComponent("downloads asc");
    p += "&rows=" + PAGE.ia + "&page=" + Math.max(1, o.page || 1) + "&output=json";
    return "https://archive.org/advancedsearch.php?" + p;
  }
  function iaLicence(licenseurl, collections) {
    var li = licFromUrl(licenseurl);
    if (li) return li;
    var cs = Array.isArray(collections) ? collections : collections ? [collections] : [];
    return cs.indexOf("etree") >= 0 ? "lma" : "";
  }
  function iaId(id) { return typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(id) ? id : ""; }
  function iaAlbumCard(d) {
    var id = iaId(d && d.identifier);
    if (!id) return null;
    var li = iaLicence(d.licenseurl, d.collection);
    if (!li || !jbOk(id, d.year || d.date)) return null;
    var a = { s: "ia", id: id, n: str(d.title) || id, a: str(d.creator), y: str(d.year) || (str(d.date).match(/\d{4}/) || [""])[0],
      li: li, art: "https://archive.org/services/img/" + id, pg: "https://archive.org/details/" + id };
    var fm = Array.isArray(d.format) ? d.format : d.format ? [d.format] : [];
    if (fm.some(function (x) { return IA_LL.indexOf(x) >= 0; })) a.ll = 1;
    return a;
  }
  // A National Jukebox item is kept only when its year makes it public domain.
  function jbOk(id, year, now) {
    if (!jbItem(id)) return true;
    var y = +((String(Array.isArray(year) ? year[0] : year || "").match(/\d{4}/) || [""])[0]);
    return y >= 1800 && y <= jbLastYear(now);
  }
  function iaParseSearch(j, page) {
    var r = j && j.response;
    var docs = r && Array.isArray(r.docs) ? r.docs : [];
    var albums = docs.map(iaAlbumCard).filter(Boolean);
    var total = r && +r.numFound || 0;
    return { albums: albums, more: (Math.max(1, page || 1)) * PAGE.ia < total };
  }
  function iaMetaUrl(id) { return "https://archive.org/metadata/" + encodeURIComponent(id); }
  // Formats a browser plays, best first.
  var IA_FMT = { "VBR MP3": 1, "320Kbps MP3": 2, "256Kbps MP3": 2, "192Kbps MP3": 2, "128Kbps MP3": 3, "MP3": 3, "64Kbps MP3": 4,
    "Ogg Vorbis": 5, "Opus": 5, "Flac": 6, "24bit Flac": 7, "WAVE": 8 };
  function iaPath(id, name) { return "https://archive.org/download/" + encodeURIComponent(id) + "/" + String(name).split("/").map(encodeURIComponent).join("/"); }
  function iaParseMeta(j, idIn) {
    var meta = j && j.metadata, id = iaId(idIn);
    if (!meta || !id || !Array.isArray(j.files)) return null;
    if (meta["access-restricted-item"] === "true" || meta["access-restricted-item"] === true) return null;
    var li = iaLicence(meta.licenseurl, meta.collection);
    if (!li) return null;
    if (jbItem(id) && !(/publicdomain/.test(String(meta.licenseurl || "")) && jbOk(id, meta.date || meta.year))) return null;
    var album = { s: "ia", id: id, n: str(meta.title) || id, a: str(meta.creator), y: (str(meta.date).match(/\d{4}/) || [""])[0] || str(meta.year),
      li: li, art: "https://archive.org/services/img/" + id, pg: "https://archive.org/details/" + id,
      off: meta.stream_only || meta["stream-only"] ? 0 : 1 };
    var byName = {};
    j.files.forEach(function (f) { if (f && typeof f.name === "string") byName[f.name] = f; });
    // Every playable file belongs to its root original (a FLAC, a SHN…);
    // one track per root, in its best playable format.
    var roots = {}, order = [];
    j.files.forEach(function (f) {
      if (!f || typeof f.name !== "string" || f.private === "true" || f.private === true) return;
      var rank = IA_FMT[f.format];
      if (!rank) return;
      var root0 = f, hops = 0;
      while (root0.source === "derivative" && root0.original && byName[root0.original] && hops++ < 4) root0 = byName[root0.original];
      var rk = root0.name;
      if (!roots[rk]) { roots[rk] = { root: root0, best: f, rank: rank }; order.push(rk); }
      else if (rank < roots[rk].rank) { roots[rk].best = f; roots[rk].rank = rank; }
    });
    var tracks = order.map(function (rk, i) {
      var x = roots[rk], f = x.best, r0 = x.root;
      var tn = parseInt(String(r0.track || f.track || "").split("/")[0], 10);
      var t = str(r0.title || f.title) || C.stem(String(rk).split("/").pop()) || rk;
      var o = { k: key("ia", id + "/" + rk), t: t, a: str(r0.creator || f.creator || r0.artist || f.artist) || album.a,
        al: album.n, d: secs(f.length || r0.length), s: "ia", u: iaPath(id, f.name), pg: album.pg, art: album.art, li: li };
      if (album.off) o.off = 1;
      var r = ref(o);
      if (r) { r._n = isFinite(tn) && tn > 0 ? tn : 0; r._i = i; }
      return r;
    }).filter(Boolean);
    // Track numbers first (when the item has them), else file order.
    var numbered = tracks.some(function (r) { return r._n; });
    tracks.sort(function (a, b) {
      if (numbered && a._n !== b._n) return (a._n || 1e9) - (b._n || 1e9);
      return numbered ? String(a.u).localeCompare(String(b.u), undefined, { numeric: true }) : a._i - b._i;
    });
    tracks.forEach(function (r, i) { r.n = r._n || i + 1; delete r._n; delete r._i; });
    return { album: album, tracks: tracks };
  }
  // The item id of an Internet Archive page link.
  function iaIdFromPage(pg) { var m = /^https:\/\/archive\.org\/details\/([^/?#]+)/.exec(String(pg || "")); return m ? iaId(decodeURIComponent(m[1])) : ""; }

  // ---------- 4. Openverse ----------
  function ovUrl(o) {
    o = o || {};
    var p = { page_size: PAGE.ov, page: Math.max(1, o.page || 1), category: "music", mature: "false" };
    // One of Openverse's own sources (wave 6a: "wikimedia_audio" for
    // Commons recordings, which carry no music category).
    if (/^[a-z_]{1,30}$/.test(o.source || "")) { p.source = o.source; delete p.category; }
    if (o.creator) p.creator = String(o.creator).slice(0, 120);
    else if (o.q) p.q = String(o.q).slice(0, 200);
    if (o.tags) p.tags = String(o.tags).slice(0, 120);
    var F = o.f ? normFilter(o.f) : null;
    if (F) {
      // Openverse finds genres as words (its tags hardly name them).
      if (F.g && !p.creator) p.q = ((p.q ? p.q + " " : "") + genreWord(F.g)).slice(0, 200);
      if (F.pd) p.license = "cc0,pdm";
      else if (F.com || F.mod) p.license_type = [F.com ? "commercial" : "", F.mod ? "modification" : ""].filter(Boolean).join(",");
      if (F.dur) p.length = { s: "shortest,short", m: "medium", l: "medium", xl: "long" }[F.dur];
    }
    return "https://api.openverse.org/v1/audio/?" + qs(p);
  }
  function ovTrack(x) {
    if (!x || typeof x.id !== "string") return null;
    var li = licFromCode(x.license, x.license_version);
    var u = https(x.url);
    if (!li || !u) return null;
    var via = typeof x.source === "string" && /^[a-z_]{1,30}$/.test(x.source) ? x.source : "";
    var o = { k: key("ov", x.id), t: str(x.title) || "?", a: str(x.creator), d: secs((+x.duration || 0) / 1000),
      s: "ov", u: u, pg: https(x.foreign_landing_url), art: https(x.thumbnail), li: li };
    var set = x.audio_set && typeof x.audio_set === "object" ? str(x.audio_set.title) : "";
    if (set) o.al = set;
    if (via) o.vi = via;
    if (via !== "jamendo") o.off = 1;
    return ref(o);
  }
  function ovParse(j, page) {
    var res = j && Array.isArray(j.results) ? j.results : [];
    var pages = j && +j.page_count || 0;
    return { tracks: res.map(ovTrack).filter(Boolean), more: Math.max(1, page || 1) < pages };
  }

  // ---------- 5. ccMixter ----------
  function ccUrl(o) {
    o = o || {};
    // o.limit / o.skip pick a slice inside the page (the half-page retry).
    var n = o.limit >= 1 && o.limit <= PAGE.cc ? Math.floor(o.limit) : PAGE.cc;
    var at = (Math.max(1, o.page || 1) - 1) * PAGE.cc + (o.skip > 0 ? Math.floor(o.skip) : 0);
    var p = { f: "json", limit: n, offset: at, sort: o.sort || "rank", ord: "desc" };
    if (o.q) { p.search = String(o.q).slice(0, 120); p.search_type = "all"; }
    var F = o.f ? normFilter(o.f) : null, tags = o.tags ? [String(o.tags)] : [];
    if (F) {
      if (F.g) tags.push(genreCc(F.g));
      if (F.vi === "i") tags.push("instrumental");
      if (F.pd) p.lic = "pd";
      else if (F.com) p.lic = "by";
      if (F.sort === "new") p.sort = "date";
    }
    if (tags.length) p.tags = tags.join(",").replace(/[^a-z0-9_,]/gi, "").slice(0, 120);
    if (o.user) p.user = String(o.user).replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 60);
    return "https://ccmixter.org/api/query?" + qs(p);
  }
  function ccTrack(x) {
    if (!x || typeof x !== "object" || x.upload_id == null) return null;
    var li = licFromUrl(x.license_url);
    if (!li) return null;
    var files = Array.isArray(x.files) ? x.files : [];
    var f = files.filter(function (y) {
      var info = y && y.file_format_info || {};
      return /audio\/(mpeg|mp3|ogg)/i.test(info["mime_type"] || "") || /\.(mp3|ogg)$/i.test(y && y.file_name || "");
    })[0];
    var u = f && https(f.download_url);
    if (!u) return null;
    var info = f.file_format_info || {};
    return withGenre(ref({ k: key("cc", x.upload_id), t: str(x.upload_name) || "?", a: str(x.user_real_name) || str(x.user_name), d: secs(info.ps),
      s: "cc", u: u, pg: https(x.file_page_url), li: li, off: 1 }), x.upload_tags);
  }
  function ccParse(j) {
    var list = Array.isArray(j) ? j : [];
    return { tracks: list.map(ccTrack).filter(Boolean), more: list.length >= PAGE.cc };
  }
  // The ccMixter user of a page link ("…/files/<user>/<id>").
  function ccUserFromPage(pg) { var m = /^https:\/\/ccmixter\.org\/files\/([A-Za-z0-9_.-]+)\//.exec(String(pg || "")); return m ? m[1] : ""; }

  // ---------- 5b. Jamendo ----------
  function jmUrl(path, p) {
    var o = { client_id: JM_CLIENT, format: "json" };
    Object.keys(p || {}).forEach(function (k) { o[k] = p[k]; });
    return "https://api.jamendo.com/v3.0/" + path + "/?" + qs(o);
  }
  function jmId(v) { var s = v == null ? "" : String(v); return /^[0-9]{1,12}$/.test(s) ? s : ""; }
  function jmWord(v, n) { return String(v || "").replace(/[^\p{L}\p{N} _+-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, n || 80); }
  // Rows per call: PAGE.jm, or o.limit (1..200, the most Jamendo gives;
  // an artist page asks for 200 so a whole discography takes few calls).
  function jmLimit(o) { var n = Math.floor(+(o && o.limit) || 0); return n >= 1 ? Math.min(200, n) : PAGE.jm; }
  // o: { q, tags, mood, artist, order, page, limit }
  function jmTracksUrl(o) {
    o = o || {};
    var n = jmLimit(o);
    var p = { limit: n, offset: (Math.max(1, o.page || 1) - 1) * n, audioformat: "mp32", imagesize: 300 };
    if (o.q) p.search = jmWord(o.q, 120);
    if (o.tags) p.tags = jmWord(o.tags);
    if (o.mood) p.fuzzytags = jmWord(o.mood);
    if (jmId(o.artist)) p.artist_id = jmId(o.artist);
    if (Array.isArray(o.artists)) p.artist_id = o.artists.map(jmId).filter(Boolean).slice(0, 100).join("+");
    var F = o.f ? normFilter(o.f) : null;
    if (F) {
      if (F.g && !p.tags) p.tags = jmWord(F.g);
      if (F.mood && !p.fuzzytags) p.fuzzytags = jmWord(F.mood);
      if (F.dur) p.durationbetween = DUR[F.dur][0] + "_" + DUR[F.dur][1];
      if (F.y0 || F.y1) p.datebetween = (F.y0 || 1990) + "-01-01_" + (F.y1 || 2100) + "-12-31";
      if (F.vi) p.vocalinstrumental = F.vi === "v" ? "vocal" : "instrumental";
      if (F.sp) p.speed = F.sp;
      if (F.gd) p.gender = F.gd;
      if (F.ae) p.acousticelectric = F.ae;
      // Jamendo answers these two only together (2026-11-21): BY and BY-SA.
      if (F.com || F.mod) { p.ccnc = "false"; p.ccnd = "false"; }
      if (F.sort && !o.order) o = Object.assign({}, o, { order: F.sort === "new" ? "releasedate_desc" : "popularity_total" });
    }
    if (o.order) p.order = String(o.order).replace(/[^a-z_]/g, "");
    else if (!o.q) p.order = "popularity_total";
    return jmUrl("tracks", p);
  }
  function jmAlbumsUrl(o) {
    o = o || {};
    var n = jmLimit(o);
    var p = { limit: n, offset: (Math.max(1, o.page || 1) - 1) * n, imagesize: 300, order: String(o.order || "popularity_total").replace(/[^a-z_]/g, "") };
    if (o.q) p.namesearch = jmWord(o.q, 120);
    if (jmId(o.artist)) p.artist_id = jmId(o.artist);
    return jmUrl("albums", p);
  }
  function jmAlbumTracksUrl(id) { return jmUrl("albums/tracks", { id: jmId(id), audioformat: "mp32", imagesize: 300 }); }
  function jmArtistUrl(id) { return jmUrl("artists", { id: jmId(id) }); }
  // Artists of one country (ISO 3166 alpha-3), for the country filter.
  function jmCountryUrl(cc) { return jmUrl("artists/locations", { limit: 100, location_country: cc3(cc) }); }
  function jmParseIds(j) { return jmResults(j).map(function (x) { return jmId(x && x.id); }).filter(Boolean); }
  function jmRadiosUrl() { return jmUrl("radios", { limit: 50, imagesize: 300 }); }
  function jmRadioStreamUrl(id) { return jmUrl("radios/stream", { id: jmId(id) }); }
  function jmResults(j) {
    var h = j && j.headers;
    if (!h || h.status !== "success" || !Array.isArray(j.results)) throw new OpenError(h && (h.code === 5 || h.code === 429) ? "busy" : "http");
    return j.results;
  }
  // One song; p = the album it was listed under (albums/tracks).
  function jmTrack(x, p) {
    p = p || {};
    var id = jmId(x && x.id), u = https(x && x.audio);
    if (!id || !u) return null;
    var o = { k: key("jm", id), t: str(x.name) || "?", a: str(x.artist_name || p.artist_name), d: secs(+x.duration || 0),
      s: "jm", u: u, pg: https(x.shareurl) || "https://www.jamendo.com/track/" + id, art: https(x.album_image || x.image || p.image) };
    var al = str(x.album_name || p.name);
    if (al) o.al = al;
    var li = licFromUrl(x.license_ccurl);
    if (li) o.li = li;
    var ai = jmId(x.album_id || p.id), ri = jmId(x.artist_id || p.artist_id);
    if (ai) o.ai = ai;
    if (ri) o.ri = ri;
    var r = ref(o);
    if (r && +x.position > 0) r.n = +x.position;
    return r;
  }
  // lim = the rows asked for (a full page means there may be more).
  function jmParseTracks(j, lim) {
    var list = jmResults(j);
    return { tracks: list.map(function (x) { return jmTrack(x); }).filter(Boolean), more: list.length >= (lim || PAGE.jm) };
  }
  function jmAlbumCard(x) {
    var id = jmId(x && x.id);
    if (!id) return null;
    return { s: "jm", id: id, n: str(x.name) || id, a: str(x.artist_name), y: (str(x.releasedate).match(/\d{4}/) || [""])[0],
      art: https(x.image), pg: https(x.shareurl) || "https://www.jamendo.com/album/" + id, ri: jmId(x.artist_id) };
  }
  function jmParseAlbums(j, lim) {
    var list = jmResults(j);
    return { albums: list.map(jmAlbumCard).filter(Boolean), more: list.length >= (lim || PAGE.jm) };
  }
  // The artist's own card: name, picture, page and website.
  function jmParseArtist(j) {
    var x = jmResults(j)[0], id = jmId(x && x.id);
    if (!id) throw new OpenError("closed");
    var o = { s: "jm", id: id, n: str(x.name) || id, art: https(x.image), pg: https(x.shareurl) || "https://www.jamendo.com/artist/" + id };
    var w = https(x.website);
    if (w) o.web = w;
    return o;
  }
  function jmParseAlbum(j) {
    var a = jmResults(j)[0];
    if (!a) throw new OpenError("http");
    var album = jmAlbumCard(a);
    var tracks = (Array.isArray(a.tracks) ? a.tracks : []).map(function (x) { return jmTrack(x, a); }).filter(Boolean);
    tracks.sort(function (x, y) { return (x.n || 1e9) - (y.n || 1e9); });
    tracks.forEach(function (r, i) { if (!r.n) r.n = i + 1; });
    return { album: album, tracks: tracks };
  }
  function jmParseRadios(j) {
    return { radios: jmResults(j).map(function (x) {
      var id = jmId(x && x.id);
      return id ? { s: "jm", id: id, n: str(x.dispname || x.name) || id, art: https(x.image) } : null;
    }).filter(Boolean), more: false };
  }
  // A radio as one endless "song".
  function jmRadioItem(j, radio) {
    var x = jmResults(j)[0], u = x && https(x.stream);
    if (!u) throw new OpenError("http");
    return ref({ k: key("jm", "radio/" + radio.id), t: str(x.dispname) || radio.n, a: "Jamendo Radio", s: "jm", u: u,
      pg: "https://www.jamendo.com/radios", art: radio.art || "" });
  }


  // ---------- 5c. Audius (MU-SRC) ----------
  // Open API with no key (app_name names the app). Artists share songs
  // to be heard for free; most carry no free licence ("Free to listen"),
  // so they stream only, never offline, and every licence filter leaves
  // Audius out. A song's address is the API's stream link, which sends
  // the player on to a content node (the signed node address expires).
  var AU_BASE = "https://discoveryprovider.audius.co/v1/";
  var AU_GENRES = { rock: "Rock", jazz: "Jazz", electronic: "Electronic", hiphop: "Hip-Hop/Rap", folk: "Folk", ambient: "Ambient",
    classical: "Classical", blues: "Blues", pop: "Pop", reggae: "Reggae", metal: "Metal", world: "World" };
  var AU_MOODS = { relaxed: "Peaceful", happy: "Upbeat", energetic: "Energizing", romantic: "Romantic", sad: "Melancholy", epic: "Stirring", dark: "Brooding" };
  function auId(v) { var x = v == null ? "" : String(v); return /^[A-Za-z0-9]{1,20}$/.test(x) ? x : ""; }
  // o: { q, f, page } — words search, else the week's trending songs.
  function auUrl(o) {
    o = o || {};
    var F = o.f ? normFilter(o.f) : {}, n = PAGE.au;
    var p = { app_name: "orOS", limit: n, offset: (Math.max(1, o.page || 1) - 1) * n };
    if (F.g) p.genre = AU_GENRES[F.g];
    if (F.mood) p.mood = AU_MOODS[F.mood];
    var w = String(o.q || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (w) {
      p.query = w;
      if (F.sort) p.sort_method = F.sort === "new" ? "recent" : "popular";
      return AU_BASE + "tracks/search?" + qs(p);
    }
    if (!F.mood) {
      p.time = F.sort === "new" ? "week" : "month";
      return AU_BASE + "tracks/trending?" + qs(p);
    }
    // Trending takes no mood: a search with no words and the mood does.
    p.sort_method = F.sort === "new" ? "recent" : "popular";
    return AU_BASE + "tracks/search?" + qs(p);
  }
  // "Attribution-NonCommercial CC BY-NC" -> "by-nc"; anything else "".
  function auLicence(v) {
    var m = /\bCC (BY(?:-NC)?(?:-SA|-ND)?)\b/i.exec(String(v || ""));
    if (m) return licFromCode(m[1].toLowerCase());
    return /\bCC0\b|public domain/i.test(String(v || "")) ? "cc0" : "";
  }
  function auTrack(x) {
    var id = auId(x && x.id);
    if (!id || x.is_streamable === false || x.is_stream_gated === true || x.is_unlisted === true) return null;
    var u = x.user && typeof x.user === "object" ? x.user : {};
    var art = x.artwork && typeof x.artwork === "object" ? https(x.artwork["480x480"] || x.artwork["150x150"]) : "";
    var o = { k: key("au", id), t: str(x.title) || "?", a: str(u.name) || str(u.handle), d: secs(+x.duration || 0), s: "au",
      u: AU_BASE + "tracks/" + id + "/stream?app_name=orOS",
      pg: /^\/[A-Za-z0-9._~\/-]{1,200}$/.test(x.permalink || "") ? "https://audius.co" + x.permalink : "https://audius.co/" };
    if (art) o.art = art;
    var li = auLicence(x.license);
    if (li) o.li = li;
    return withGenre(ref(o), x.genre);
  }
  function auParse(j) {
    var list = j && Array.isArray(j.data) ? j.data : [];
    return { tracks: list.map(auTrack).filter(Boolean), more: list.length >= PAGE.au };
  }

  // ---------- 5c2. Funkwhale (MU-FW) ----------
  // open.audio, the Funkwhale project's public pod, API v2 with no
  // sign-in. People upload their own music there and choose a licence
  // per song; most choose none, so only songs with a Creative Commons
  // licence or CC0 are shown (the rest stays on the pod). A song's
  // address is the pod's listen link, which sends the player on to a
  // signed storage address that expires after an hour, so the listen
  // link is what is kept, never the storage address. Covers are signed
  // the same way and are left out. Streaming only.
  var FW_BASE = "https://open.audio";
  function fwLicence(v) {
    var s = String(v || "").toLowerCase().trim();
    if (s === "cc0-1.0") return "cc0";
    var m = /^cc-(by(?:-nc)?(?:-sa|-nd)?)-(\d\.\d)(?:-[a-z]{2,3})?$/.exec(s);
    return m ? licFromCode(m[1], m[2]) : "";
  }
  // o: { q, f, page } — words and / or a genre (a pod tag).
  function fwUrl(o) {
    o = o || {};
    var F = o.f ? normFilter(o.f) : {}, n = PAGE.fw;
    var p = { q: String(o.q || "").replace(/\s+/g, " ").trim().slice(0, 120), tag: F.g || "", playable: "true",
      page_size: n, page: Math.max(1, o.page || 1) };
    // CC0 is one licence the pod can filter on; the other licence filters are checked here.
    if (F.pd) p.license = "cc0-1.0";
    if (F.sort === "new") p.ordering = "-creation_date";
    return FW_BASE + "/api/v2/tracks/?" + qs(p);
  }
  function fwTrack(x) {
    if (!x || typeof x !== "object" || x.is_playable === false) return null;
    var id = typeof x.id === "number" && x.id > 0 && x.id < 1e12 ? String(Math.floor(x.id)) : "";
    var lu = typeof x.listen_url === "string" && /^\/api\/v[12]\/listen\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\/$/.test(x.listen_url) ? x.listen_url : "";
    var li = fwLicence(x.license);
    if (!id || !lu || !li) return null;
    var up = Array.isArray(x.uploads) && x.uploads[0] && typeof x.uploads[0] === "object" ? x.uploads[0] : {};
    var who = (Array.isArray(x.artist_credit) ? x.artist_credit : []).map(function (c) {
      return c && typeof c === "object" ? (typeof c.credit === "string" ? c.credit : "") + (typeof c.joinphrase === "string" ? c.joinphrase : "") : "";
    }).join("");
    var o = { k: key("fw", id), t: str(x.title) || "?", a: str(who), d: secs(+up.duration || 0), s: "fw", li: li,
      u: FW_BASE + lu, pg: FW_BASE + "/library/tracks/" + id };
    var al = x.album && typeof x.album === "object" ? str(x.album.title) : "";
    if (al) o.al = al;
    return withGenre(ref(o), Array.isArray(x.tags) ? x.tags.slice(0, 12) : "");
  }
  function fwParse(j) {
    var list = j && Array.isArray(j.results) ? j.results : [];
    return { tracks: list.map(fwTrack).filter(Boolean), more: !!(j && j.next) && list.length >= PAGE.fw };
  }

  // ---------- 5d. Europeana (MU-SRC) ----------
  // Sound items with an open licence (reusability=open: CC0, public
  // domain, BY, BY-SA) from Europe's archives and radios. The Search API
  // needs a key: each user's own free key (europeana.eu, "Get your API
  // key"), kept on the device (lb.js secret "europeana"). Audio comes
  // from the archive that holds it (https only), streaming only.
  function euKeyOk(k) { return typeof k === "string" && /^[A-Za-z0-9]{4,40}$/.test(k.trim()); }
  function euWords(q) { return String(q || "").replace(/[\\+\-!(){}[\]^"~*?:/&|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120); }
  // o: { q, f, page, key }; one repeated qf per refinement.
  function euUrl(o) {
    o = o || {};
    var F = o.f ? normFilter(o.f) : {}, n = PAGE.eu;
    var words = [euWords(o.q), F.g ? genreWord(F.g) : ""].filter(Boolean).join(" ");
    var p = "wskey=" + encodeURIComponent(String(o.key || "").trim()) + "&query=" + encodeURIComponent(words || "*") +
      "&qf=TYPE%3ASOUND&reusability=open&media=true&profile=rich&rows=" + n + "&start=" + ((Math.max(1, o.page || 1) - 1) * n + 1);
    if (F.cc && countryEn(F.cc)) p += "&qf=" + encodeURIComponent("COUNTRY:\"" + countryEn(F.cc) + "\"");
    if (F.y0 || F.y1) p += "&qf=" + encodeURIComponent("YEAR:[" + (F.y0 || YEAR_MIN) + " TO " + (F.y1 || 2100) + "]");
    if (F.pd) p += "&qf=" + encodeURIComponent("RIGHTS:*publicdomain*");
    if (F.sort === "new") p += "&sort=" + encodeURIComponent("timestamp_created desc");
    return "https://api.europeana.eu/record/v2/search.json?" + p;
  }
  function euFirst(v) { return Array.isArray(v) ? v[0] : v; }
  function euTrack(x) {
    if (!x || typeof x.id !== "string" || !/^\/[A-Za-z0-9_\/.-]{3,200}$/.test(x.id)) return null;
    // Browsers upgrade a plain http song inside an https page anyway; ask for https at once.
    var u = https(String(euFirst(x.edmIsShownBy) || "").replace(/^http:\/\//i, "https://"));
    var li = "";
    (Array.isArray(x.rights) ? x.rights : [x.rights]).some(function (r) { li = licFromUrl(r); return !!li; });
    if (!u || !li) return null;
    var y = (String(euFirst(x.year) || "").match(/\d{4}/) || [""])[0];
    var o = { k: key("eu", x.id), t: str(euFirst(x.title)) || "?", a: str(euFirst(x.dcCreator)) || str(euFirst(x.dataProvider)),
      s: "eu", u: u, pg: "https://www.europeana.eu/item" + x.id, li: li };
    var prev = https(euFirst(x.edmPreview));
    if (prev && /^https:\/\/api\.europeana\.eu\/thumbnail\//.test(prev)) o.art = prev;
    var r = ref(o);
    if (r && y) r.y = +y;
    return r;
  }
  function euParse(j, page) {
    if (!j || j.success === false) throw new OpenError(j && /key/i.test(String(j.error || "")) ? "key" : "http");
    var list = Array.isArray(j.items) ? j.items : [];
    return { tracks: list.map(euTrack).filter(Boolean), more: Math.max(1, page || 1) * PAGE.eu < (+j.totalResults || 0) };
  }

  // ---------- 5e. Kevin MacLeod / incompetech (MU-SRC2) ----------
  // 1,443 pieces, all CC BY 4.0, listed in one public JSON file
  // (~900 KB, asked only when this source is searched, kept 30 minutes).
  // Search and filters run on the device. All pieces are instrumental.
  var KM_URL = "https://incompetech.com/music/royalty-free/pieces.json";
  var KM_MP3 = "https://incompetech.com/music/royalty-free/mp3-royaltyfree/";
  var KM_PAGE = "https://incompetech.com/music/royalty-free/music.html";
  var KM_GENRES = { 2: "African", 3: "Blues", 4: "Classical", 5: "Contemporary", 6: "Disco", 7: "Electronica", 8: "Funk", 9: "Holiday",
    10: "Horror", 11: "Jazz", 12: "Latin", 13: "Modern", 14: "Musical", 15: "Polka", 16: "Pop", 18: "Reggae", 19: "Rock",
    20: "Silent Film Score", 21: "Ska", 22: "Soundtrack", 23: "Stings", 24: "Unclassifiable", 25: "World", 26: "Urban" };
  // Our genres as incompetech genre ids, else as words of its "feel" / description.
  var KM_G = { rock: [19], jazz: [11], electronic: [7, 6], hiphop: [26], classical: [4], blues: [3, 8], pop: [16], reggae: [18, 21],
    world: [25, 2, 12], folk: "folk", ambient: "ambient", metal: "metal" };
  // Moods as incompetech "feel" words (romantic has none).
  var KM_MOOD = { relaxed: ["relaxed", "calming"], happy: ["bright", "bouncy", "uplifting", "humorous"],
    energetic: ["driving", "action", "intense", "aggressive", "grooving"], sad: ["somber"], epic: ["epic"],
    dark: ["dark", "eerie", "unnerving", "mysterious", "suspenseful"] };
  // Tempo bands of SPEEDS, in beats per minute.
  function kmSpeed(bpm) {
    var b = +bpm || 0;
    if (!b) return "";
    return b < 70 ? "verylow" : b < 95 ? "low" : b < 120 ? "medium" : b < 150 ? "high" : "veryhigh";
  }
  function kmFeel(x) { return String((x && x.feel) || "").toLowerCase().split(",").map(function (w) { return w.trim(); }).filter(Boolean); }
  function kmTrack(x) {
    var fn = x && typeof x.filename === "string" ? x.filename : "";
    if (!/^[^\/\\<>"?#]{1,200}\.mp3$/i.test(fn)) return null;
    var o = { k: key("km", fn), t: str(x.title) || C.stem(fn), a: "Kevin MacLeod", d: secs(x.length), s: "km",
      u: KM_MP3 + encodeURIComponent(fn), pg: KM_PAGE, li: "by 4.0" };   // no off: incompetech sends no CORS header (MU-DL)
    var r = ref(o);
    if (!r) return null;
    var y = (String(x.uploaded || "").match(/^\d{4}/) || [""])[0];
    if (y) r.y = +y;
    return r;
  }
  function kmGenreOk(x, g) {
    var m = KM_G[g];
    if (!m) return false;
    if (Array.isArray(m)) return m.indexOf(+x.genre) >= 0;
    return (kmFeel(x).join(" ") + " " + String(x.description || "") + " " + String(x.title || "")).toLowerCase().indexOf(m) >= 0;
  }
  function kmFold(s) { return C ? C.fold(String(s || "")) : String(s || "").toLowerCase(); }
  // o: { q, f, page } on the parsed pieces.json -> { tracks, more }
  function kmPick(list, o) {
    o = o || {};
    var F = o.f ? normFilter(o.f) : {};
    var words = kmFold(o.q).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    var hits = [];
    (Array.isArray(list) ? list : []).forEach(function (x, i) {
      if (!x || typeof x !== "object") return;
      if (F.g && !kmGenreOk(x, F.g)) return;
      if (F.mood) { var fw = KM_MOOD[F.mood], fe = kmFeel(x); if (!fw || !fw.some(function (w) { return fe.indexOf(w) >= 0; })) return; }
      if (F.sp && kmSpeed(x.bpm) !== F.sp) return;
      if (F.vi === "v") return;
      var score = 0;
      if (words.length) {
        var title = kmFold(x.title), rest = kmFold([x.feel, x.instruments, x.description, KM_GENRES[+x.genre] || ""].join(" "));
        for (var w = 0; w < words.length; w++) {
          if (title.indexOf(words[w]) >= 0) score += 3;
          else if (rest.indexOf(words[w]) >= 0) score += 1;
          else return;
        }
      }
      var r = kmTrack(x);
      if (!r || !durOk(r.d, F) || !yearOk(r.y, F) || !licOk(r.li, F)) return;
      hits.push({ r: r, score: score, up: String(x.uploaded || ""), i: i });
    });
    hits.sort(function (a, b) {
      if (F.sort !== "new" && b.score !== a.score) return b.score - a.score;
      return a.up < b.up ? 1 : a.up > b.up ? -1 : a.i - b.i;
    });
    var page = Math.max(1, o.page || 1), n = PAGE.km;
    return { tracks: hits.slice((page - 1) * n, page * n).map(function (h) { return h.r; }), more: hits.length > page * n };
  }

  // ---------- 5f. DPLA (MU-SRC2) ----------
  // Sound items of American libraries and archives with a Creative Commons
  // licence or public-domain mark, through the DPLA API with each user's own
  // free key (dp.la, 32 characters), kept on the device like Europeana's.
  // Only items whose record names a playable https audio file are listed.
  function dpKeyOk(k) { return typeof k === "string" && /^[A-Za-z0-9]{32}$/.test(k.trim()); }
  function dpWords(q) { return String(q || "").replace(/[\\+\-!(){}[\]^"~*?:/&|=]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120); }
  function dpUrl(o) {
    o = o || {};
    var F = o.f ? normFilter(o.f) : {}, n = PAGE.dp;
    var p = { api_key: String(o.key || "").trim(), "sourceResource.type": "sound", rights: "*creativecommons*",
      page_size: n, page: Math.max(1, o.page || 1) };
    var words = [dpWords(o.q), F.g ? genreWord(F.g) : ""].filter(Boolean).join(" ");
    if (words) p.q = words;
    if (F.cc && countryEn(F.cc)) p["sourceResource.spatial.country"] = countryEn(F.cc);
    if (F.y0) p["sourceResource.date.after"] = String(F.y0);
    if (F.y1) p["sourceResource.date.before"] = String(F.y1);
    if (F.sort === "new") { p.sort_by = "sourceResource.date.begin"; p.sort_order = "desc"; }
    return "https://api.dp.la/v2/items?" + qs(p);
  }
  function dpFirst(v) { return Array.isArray(v) ? v[0] : v; }
  var DP_AUDIO = /\.(mp3|m4a|ogg|oga|opus|flac|wav)(\?[^\s]*)?$/i;
  function dpTrack(x) {
    if (!x || typeof x.id !== "string" || !/^[a-f0-9]{32}$/.test(x.id)) return null;
    var li = "";
    (Array.isArray(x.rights) ? x.rights : [x.rights]).some(function (r) { li = licFromUrl(r); return !!li; });
    if (!li) return null;
    var u = "";
    (Array.isArray(x.mediaMaster) ? x.mediaMaster : [x.mediaMaster]).some(function (m) {
      var v = https(String(m || "").replace(/^http:\/\//i, "https://"));
      if (v && DP_AUDIO.test(v)) u = v;
      return !!u;
    });
    if (!u) return null;
    var sr = x.sourceResource && typeof x.sourceResource === "object" ? x.sourceResource : {};
    var dp = x.dataProvider && typeof x.dataProvider === "object" ? x.dataProvider.name : x.dataProvider;
    var o = { k: key("dp", x.id), t: str(dpFirst(sr.title)) || "?", a: str(dpFirst(sr.creator)) || str(dpFirst(dp)),
      s: "dp", u: u, pg: "https://dp.la/item/" + x.id, li: li };
    var r = ref(o);
    var d = dpFirst(sr.date);
    var y = (String((d && typeof d === "object" ? d.begin || d.displayDate : d) || "").match(/\d{4}/) || [""])[0];
    if (r && y) r.y = +y;
    return r;
  }
  function dpParse(j, page) {
    if (!j || !Array.isArray(j.docs)) throw new OpenError(j && /key/i.test(String(j.error || j.message || "")) ? "key" : "http");
    return { tracks: j.docs.map(dpTrack).filter(Boolean), more: Math.max(1, page || 1) * PAGE.dp < (+j.count || 0) };
  }

  // ---------- 6. Browse shelves (Home) ----------
  // Names of shelves, moods and genres, licence labels and the credit
  // words. Shares the "music" pack with music.js (same key = same
  // English); a pack language reads English + that pack.
  var STRINGS = {
    en: {
      "open.browse.live": "Live concerts", "open.browse.netlabels": "Netlabel albums", "open.browse.new": "New free albums",
      "open.browse.classical": "Classical", "open.browse.remix": "Remixes", "open.browse.instr": "Instrumentals",
      "open.browse.free": "Free songs (Openverse)", "open.browse.jmweek": "Popular this week", "open.browse.jmnew": "New albums",
      "open.browse.jmtop": "All-time favourites", "open.browse.jmradio": "Jamendo radios", "open.browse.autrend": "Trending on Audius",
      "open.browse.fma": "Free Music Archive", "open.browse.kevin": "Kevin MacLeod", "open.browse.jukebox": "Early recordings, 1900–1925",
      "open.browse.musopen": "Musopen classical",
      "open.mood.relaxed": "Relaxed", "open.mood.happy": "Happy", "open.mood.energetic": "Energetic", "open.mood.romantic": "Romantic",
      "open.mood.sad": "Melancholic", "open.mood.epic": "Epic", "open.mood.dark": "Dark",
      "open.genre.rock": "Rock", "open.genre.jazz": "Jazz", "open.genre.electronic": "Electronic", "open.genre.hiphop": "Hip-hop",
      "open.genre.folk": "Folk", "open.genre.ambient": "Ambient", "open.genre.classical": "Classical", "open.genre.blues": "Blues",
      "open.genre.pop": "Pop", "open.genre.reggae": "Reggae", "open.genre.metal": "Metal", "open.genre.world": "World",
      "open.lic.pd": "Public domain", "open.lic.lma": "Live Music Archive (free non-commercial sharing)", "open.lic.unknown": "Unknown licence",
      "open.credit.title": "“{t}”", "open.credit.untitled": "Untitled", "open.credit.by": " by {a}", "open.credit.from": ", from {s}"
    },
    el: {
      "open.browse.live": "Συναυλίες live", "open.browse.netlabels": "Άλμπουμ από netlabels", "open.browse.new": "Νέα ελεύθερα άλμπουμ",
      "open.browse.classical": "Κλασική", "open.browse.remix": "Remix", "open.browse.instr": "Ορχηστρικά",
      "open.browse.free": "Ελεύθερα τραγούδια (Openverse)", "open.browse.jmweek": "Δημοφιλή της εβδομάδας", "open.browse.jmnew": "Νέα άλμπουμ",
      "open.browse.jmtop": "Τα αγαπημένα όλων των εποχών", "open.browse.jmradio": "Ραδιόφωνα Jamendo", "open.browse.autrend": "Δημοφιλή στο Audius",
      "open.browse.fma": "Free Music Archive", "open.browse.kevin": "Kevin MacLeod", "open.browse.jukebox": "Πρώτες ηχογραφήσεις, 1900–1925",
      "open.browse.musopen": "Κλασική από το Musopen",
      "open.mood.relaxed": "Χαλαρή", "open.mood.happy": "Χαρούμενη", "open.mood.energetic": "Γεμάτη ενέργεια", "open.mood.romantic": "Ρομαντική",
      "open.mood.sad": "Μελαγχολική", "open.mood.epic": "Επική", "open.mood.dark": "Σκοτεινή",
      "open.genre.rock": "Ροκ", "open.genre.jazz": "Τζαζ", "open.genre.electronic": "Ηλεκτρονική", "open.genre.hiphop": "Χιπ χοπ",
      "open.genre.folk": "Φολκ", "open.genre.ambient": "Ambient", "open.genre.classical": "Κλασική", "open.genre.blues": "Μπλουζ",
      "open.genre.pop": "Ποπ", "open.genre.reggae": "Ρέγκε", "open.genre.metal": "Μέταλ", "open.genre.world": "Έθνικ",
      "open.lic.pd": "Κοινό κτήμα", "open.lic.lma": "Live Music Archive (ελεύθερη μη εμπορική διανομή)", "open.lic.unknown": "Άγνωστη άδεια",
      "open.credit.title": "«{t}»", "open.credit.untitled": "Χωρίς τίτλο", "open.credit.by": ", καλλιτέχνης: {a}", "open.credit.from": ", από {s}"
    }
  };
  // The text of key k in language lang (a pack language: English +
  // the music pack, when i18n.js is loaded; Node: English or Greek).
  function tr(k, lang, v) {
    var tab = STRINGS[lang];
    if (!tab) {
      var I = typeof window !== "undefined" && window.orosI18n;
      tab = I && lang ? I.table(STRINGS, "music", lang) : STRINGS.en;
    }
    var s = tab[k] !== undefined ? tab[k] : (STRINGS.en[k] !== undefined ? STRINGS.en[k] : k);
    if (v) Object.keys(v).forEach(function (n) { s = s.split("{" + n + "}").join(String(v[n])); });
    return s;
  }
  function shelf(id, src, o) {
    var b = { id: id, src: src, en: STRINGS.en["open.browse." + id], el: STRINGS.el["open.browse." + id] };
    b[src] = o;
    return b;
  }
  var BROWSE = [
    shelf("live", "ia", { coll: "etree" }),
    shelf("netlabels", "ia", { coll: "netlabels" }),
    shelf("new", "ia", { coll: "netlabels", sort: "publicdate desc" }),
    shelf("classical", "ia", { subject: "classical" }),
    shelf("remix", "cc", { tags: "remix" }),
    shelf("instr", "cc", { tags: "instrumental" }),
    shelf("free", "ov", {}),
    shelf("jmweek", "jm", { order: "popularity_week" }),
    shelf("jmnew", "jm", { albums: 1, order: "releasedate_desc" }),
    shelf("jmtop", "jm", { order: "popularity_total" }),
    shelf("jmradio", "jm", { radios: 1 }),
    shelf("autrend", "au", {}),
    shelf("fma", "fm", {}),
    shelf("kevin", "km", {}),
    shelf("jukebox", "jb", {}),
    shelf("musopen", "mo", {})
  ];
  // [id, English, Greek] from the table.
  function named(pre, ids) { return ids.map(function (id) { return [id, STRINGS.en[pre + id], STRINGS.el[pre + id]]; }); }
  // Moods (Jamendo's own tags).
  var MOODS = named("open.mood.", ["relaxed", "happy", "energetic", "romantic", "sad", "epic", "dark"]);
  var OPEN_GENRES = named("open.genre.", ["rock", "jazz", "electronic", "hiphop", "folk", "ambient", "classical", "blues", "pop", "reggae", "metal", "world"]);
  function browseOf(id) { return BROWSE.filter(function (b) { return b.id === id; })[0] || null; }
  function moodOf(id) { var g = MOODS.filter(function (x) { return x[0] === id; })[0]; return g ? { id: g[0], en: g[1], el: g[2] } : null; }
  function genreOf(id) { var g = OPEN_GENRES.filter(function (x) { return x[0] === id; })[0]; return g ? { id: g[0], en: g[1], el: g[2] } : null; }
  // Shown names in any language.
  function browseName(id, lang) { return tr("open.browse." + id, lang); }
  function moodName(id, lang) { return tr("open.mood." + id, lang); }
  // The ways to ask Jamendo for a mood's songs, in order (MU-MOOD2):
  // the usual one (fuzzy tag, this month's most played), then near
  // words with all-time popularity, then the exact tag. The next one is
  // asked only when the one before answers with no songs at all.
  var MOOD_NEAR = { relaxed: "relaxing chill calm", happy: "joyful upbeat", energetic: "energy upbeat", romantic: "love",
    sad: "melancholic", epic: "cinematic", dark: "gothic" };
  function jmMoodQueries(id) {
    if (!moodOf(id)) return [];
    return [{ mood: id, order: "popularity_month" }, { mood: id + " " + MOOD_NEAR[id], order: "popularity_total" }, { tags: id, order: "popularity_total" }];
  }
  function genreName(id, lang) { return tr("open.genre." + id, lang); }

  // ---------- 7. Credit line ----------
  // EN: “Title” by Artist, CC BY 4.0 (licence link), from Internet Archive: page
  // EL: «Τίτλος», καλλιτέχνης: Artist, CC BY 4.0 (link), από Internet Archive: page
  function sourceName(r) {
    var n = SOURCES[r && r.s] ? SOURCES[r.s].name : "";
    if (r && r.s === "ov" && r.vi && OV_VIA[r.vi]) n += " (" + OV_VIA[r.vi] + ")";
    return n;
  }
  function credit(r, lang) {
    if (!r || !r.s) return "";
    var line = tr("open.credit.title", lang, { t: r.t || tr("open.credit.untitled", lang) });
    if (r.a) line += tr("open.credit.by", lang, { a: r.a });
    if (r.li) line += ", " + licLabel(r.li, lang) + (licUrl(r.li) ? " (" + licUrl(r.li) + ")" : "");
    line += tr("open.credit.from", lang, { s: sourceName(r) });
    if (r.pg) line += ": " + r.pg;
    return line;
  }

  // ---------- 8. Network (browser) ----------
  var cache = {};
  function cacheGet(u) { var c = cache[u]; return c && Date.now() - c.at < CACHE_MS ? c.v : null; }
  function cachePut(u, v) {
    cache[u] = { at: Date.now(), v: v };
    var ks = Object.keys(cache);
    if (ks.length > CACHE_MAX) ks.sort(function (a, b) { return cache[a].at - cache[b].at; }).slice(0, ks.length - CACHE_MAX).forEach(function (k) { delete cache[k]; });
  }
  function OpenError(code) { this.code = code; }
  OpenError.prototype.toString = function () { return "OpenError: " + this.code; };
  // JSON from a public API: straight from the browser, the relay's
  // "web" op when the site sends no CORS headers.
  function getJSON(url, opts) {
    var hit = cacheGet(url);
    if (hit) return Promise.resolve(hit);
    var FF = root.orosFeedsFetch;
    var p;
    if (FF && typeof FF.fetchOne === "function") {
      // MU-RELAY: a source with no CORS header (ccMixter, Kevin MacLeod's
      // list) goes through the relay set in Mail, else the default relay,
      // as Podcasts does: a phone that never opened Mail had no relay, so
      // those sources answered nothing there.
      var ro = { accept: "application/json", timeout: (opts && opts.timeout) || 20000,
        relay: function () { return (typeof FF.relayUrl === "function" && FF.relayUrl()) || DEFAULT_RELAY; } };
      p = FF.fetchOne(url, ro).then(function (r) {
        // 503: MusicBrainz turns away an address that asks too often
        // (a phone network shares one address among many people).
        if (r.status === 429 || r.status === 503) throw new OpenError("busy");
        if (r.status >= 400 || !r.status) throw new OpenError("http");
        return r.text;
      }, function (e) { throw new OpenError((e && e.code) || "net"); });
    } else if (typeof root.fetch === "function") {
      p = root.fetch(url, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" }).then(function (r) {
        if (r.status === 429 || r.status === 503) throw new OpenError("busy");
        if (!r.ok) throw new OpenError("http");
        return r.text();
      }, function () { throw new OpenError("net"); });
    } else return Promise.reject(new OpenError("net"));
    return p.then(function (text) {
      var j;
      try { j = JSON.parse(text); } catch (e) { throw new OpenError("json"); }
      // An empty answer is not kept (MU-MOOD2): the next look asks again.
      if (!(j && Array.isArray(j.results) && !j.results.length)) cachePut(url, j);
      return j;
    });
  }
  // o: { q, page, ... }  -> Promise<{ albums? , tracks?, more }>
  function iaSearch(o) { o = o || {}; return getJSON(iaSearchUrl(o)).then(function (j) { return iaParseSearch(j, o.page); }); }
  function iaAlbum(id) {
    id = iaId(id);
    if (!id) return Promise.reject(new OpenError("id"));
    return getJSON(iaMetaUrl(id)).then(function (j) { var r = iaParseMeta(j, id); if (!r) throw new OpenError("closed"); return r; });
  }
  function ovSearch(o) { o = o || {}; return getJSON(ovUrl(o)).then(function (j) { return ovParse(j, o.page); }); }
  // A page that does not come (ccMixter cut a large answer short) is
  // asked again as two halves; the half that comes is shown, so one
  // heavy upload hides at most five songs instead of the whole source.
  function ccSearch(o) {
    o = o || {};
    return getJSON(ccUrl(o), { timeout: 25000 }).then(ccParse, function (e) {
      if (e && /^(busy|offline)$/.test(e.code)) throw e;
      var half = Math.ceil(PAGE.cc / 2);
      function part(skip) {
        return getJSON(ccUrl(Object.assign({}, o, { limit: half, skip: skip })), { timeout: 25000 })
          .then(function (j) { return Array.isArray(j) ? j : []; }, function () { return null; });
      }
      return Promise.all([part(0), part(half)]).then(function (two) {
        if (!two[0] && !two[1]) throw e;
        var list = (two[0] || []).concat(two[1] || []);
        var r = ccParse(list);
        // More pages only when both halves came back full.
        r.more = !!(two[0] && two[1] && two[0].length >= half && two[1].length >= half);
        return r;
      });
    });
  }
  function jmTracks(o) { return getJSON(jmTracksUrl(o)).then(function (j) { return jmParseTracks(j, jmLimit(o)); }); }
  function jmAlbums(o) { return getJSON(jmAlbumsUrl(o)).then(function (j) { return jmParseAlbums(j, jmLimit(o)); }); }
  function jmArtist(id) {
    if (!jmId(id)) return Promise.reject(new OpenError("id"));
    return getJSON(jmArtistUrl(id)).then(jmParseArtist);
  }
  function jmAlbum(id) {
    if (!jmId(id)) return Promise.reject(new OpenError("id"));
    return getJSON(jmAlbumTracksUrl(id)).then(jmParseAlbum);
  }
  // Songs with a filter: a country first asks which artists live there.
  function jmFiltered(o) {
    o = o || {};
    var F = normFilter(o.f);
    if (!F.cc) return jmTracks(o);
    return getJSON(jmCountryUrl(F.cc)).then(function (j) {
      var ids = jmParseIds(j);
      if (!ids.length) return { tracks: [], more: false };
      return jmTracks(Object.assign({}, o, { artists: ids }));
    });
  }
  function auSearch(o) { o = o || {}; return getJSON(auUrl(o)).then(auParse); }
  function fwSearch(o) { o = o || {}; return getJSON(fwUrl(o)).then(fwParse); }
  function euSearch(o) {
    o = o || {};
    if (!euKeyOk(o.key)) return Promise.reject(new OpenError("key"));
    return getJSON(euUrl(o)).then(function (j) { return euParse(j, o.page); });
  }
  function kmSearch(o) { o = o || {}; return getJSON(KM_URL, { timeout: 30000 }).then(function (j) { return kmPick(j, o); }); }
  function dpSearch(o) {
    o = o || {};
    if (!dpKeyOk(o.key)) return Promise.reject(new OpenError("key"));
    return getJSON(dpUrl(o)).then(function (j) { return dpParse(j, o.page); });
  }
  function jmRadios() { return getJSON(jmRadiosUrl()).then(jmParseRadios); }
  function jmRadio(radio) { return getJSON(jmRadioStreamUrl(radio.id)).then(function (j) { return jmRadioItem(j, radio); }); }


  // ---------- 9. Search filters (MU-FIND1) ----------
  // One filter for every source. F (all keys optional):
  //   g genre id (OPEN_GENRES), cc country (ISO 3166 alpha-2, upper),
  //   dur "s" < 2 min | "m" 2–5 | "l" 5–10 | "xl" > 10,
  //   pd 1 public domain / CC0 only, com 1 commercial use allowed,
  //   mod 1 changes (remix) allowed, y0 / y1 years,
  //   vi "v" vocal | "i" instrumental, mood (MOODS id),
  //   sp tempo (Jamendo speed), gd voice "male" | "female",
  //   ae "acoustic" | "electric", sort "pop" | "new", off 1 can be kept offline.
  // A source that cannot honour a filter is left out (filterMissing),
  // never shown with results that ignore it; what a source sends back
  // is checked again here (trackPasses / albumPasses).
  var CC3 = "ADANDAEAREAFAFGAGATGAIAIAALALBAMARMAOAGOAQATAARARGASASMATAUTAUAUSAWABWAXALAAZAZEBABIHBBBRBBDBGDBEBELBFBFABGBGRBHBHRBIBDIBJBENBLBLMBMBMUBNBRNBOBOLBQBESBRBRABSBHSBTBTNBVBVTBWBWABYBLRBZBLZCACANCCCCKCDCODCFCAFCGCOGCHCHECICIVCKCOKCLCHLCMCMRCNCHNCOCOLCRCRICUCUBCVCPVCWCUWCXCXRCYCYPCZCZEDEDEUDJDJIDKDNKDMDMADODOMDZDZAECECUEEESTEGEGYEHESHERERIESESPETETHFIFINFJFJIFKFLKFMFSMFOFROFRFRAGAGABGBGBRGDGRDGEGEOGFGUFGGGGYGHGHAGIGIBGLGRLGMGMBGNGINGPGLPGQGNQGRGRCGSSGSGTGTMGUGUMGWGNBGYGUYHKHKGHMHMDHNHNDHRHRVHTHTIHUHUNIDIDNIEIRLILISRIMIMNININDIOIOTIQIRQIRIRNISISLITITAJEJEYJMJAMJOJORJPJPNKEKENKGKGZKHKHMKIKIRKMCOMKNKNAKPPRKKRKORKWKWTKYCYMKZKAZLALAOLBLBNLCLCALILIELKLKALRLBRLSLSOLTLTULULUXLVLVALYLBYMAMARMCMCOMDMDAMEMNEMFMAFMGMDGMHMHLMKMKDMLMLIMMMMRMNMNGMOMACMPMNPMQMTQMRMRTMSMSRMTMLTMUMUSMVMDVMWMWIMXMEXMYMYSMZMOZNANAMNCNCLNENERNFNFKNGNGANINICNLNLDNONORNPNPLNRNRUNUNIUNZNZLOMOMNPAPANPEPERPFPYFPGPNGPHPHLPKPAKPLPOLPMSPMPNPCNPRPRIPSPSEPTPRTPWPLWPYPRYQAQATREREUROROURSSRBRURUSRWRWASASAUSBSLBSCSYCSDSDNSESWESGSGPSHSHNSISVNSJSJMSKSVKSLSLESMSMRSNSENSOSOMSRSURSSSSDSTSTPSVSLVSXSXMSYSYRSZSWZTCTCATDTCDTFATFTGTGOTHTHATJTJKTKTKLTLTLSTMTKMTNTUNTOTONTRTURTTTTOTVTUVTWTWNTZTZAUAUKRUGUGAUMUMIUSUSAUYURYUZUZBVAVATVCVCTVEVENVGVGBVIVIRVNVNMVUVUTWFWLFWSWSMYEYEMYTMYTZAZAFZMZMBZWZWE";
  function cc3(cc) {
    cc = String(cc || "").toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) return "";
    for (var i = 0; i < CC3.length; i += 5) if (CC3.substr(i, 2) === cc) return CC3.substr(i + 2, 3);
    return "";
  }
  function countryCodes() { var out = []; for (var i = 0; i < CC3.length; i += 5) out.push(CC3.substr(i, 2)); return out; }
  // English name, as Internet Archive writes places ("Athina, Greece").
  function countryEn(cc) {
    if (!cc3(cc)) return "";
    try { var n = new Intl.DisplayNames(["en"], { type: "region" }).of(String(cc).toUpperCase()); return n && n !== cc ? n : ""; } catch (e) { return ""; }
  }
  var DUR = { s: [1, 120], m: [120, 300], l: [300, 600], xl: [600, 360000] };
  var SPEEDS = ["verylow", "low", "medium", "high", "veryhigh"];
  var YEAR_MIN = 1800;
  function yearOf(v) { var n = Math.floor(+v); return n >= YEAR_MIN && n <= 2100 ? n : 0; }
  function normFilter(o) {
    o = o && typeof o === "object" ? o : {};
    var F = {};
    if (genreOf(o.g)) F.g = o.g;
    if (cc3(o.cc)) F.cc = String(o.cc).toUpperCase();
    if (DUR[o.dur]) F.dur = o.dur;
    ["pd", "com", "mod", "off"].forEach(function (k) { if (o[k] === 1 || o[k] === true) F[k] = 1; });
    var y0 = yearOf(o.y0), y1 = yearOf(o.y1);
    if (y0 && y1 && y0 > y1) { var x = y0; y0 = y1; y1 = x; }
    if (y0) F.y0 = y0;
    if (y1) F.y1 = y1;
    if (o.vi === "v" || o.vi === "i") F.vi = o.vi;
    if (moodOf(o.mood)) F.mood = o.mood;
    if (SPEEDS.indexOf(o.sp) >= 0) F.sp = o.sp;
    if (o.gd === "male" || o.gd === "female") F.gd = o.gd;
    if (o.ae === "acoustic" || o.ae === "electric") F.ae = o.ae;
    if (o.sort === "pop" || o.sort === "new" || o.sort === "dig") F.sort = o.sort;
    if (o.ll === 1 || o.ll === true) F.ll = 1;
    return F;
  }
  // The groups a filter sets, in panel order (sort is an order, not a filter).
  var GROUPS = ["g", "cc", "dur", "lic", "y", "vi", "mood", "sp", "gd", "ae", "off", "ll"];
  function groupsOf(F) {
    F = F || {};
    return GROUPS.filter(function (k) {
      if (k === "lic") return !!(F.pd || F.com || F.mod);
      if (k === "y") return !!(F.y0 || F.y1);
      return !!F[k];
    });
  }
  function filterOn(F) { return groupsOf(F).length > 0; }
  // A short text that changes with any filter (feed keys).
  function filterSig(F) { F = normFilter(F); return Object.keys(F).sort().map(function (k) { return k + "=" + F[k]; }).join("&"); }
  // What each source can do ("loc" = the songs on this device).
  var CAN = {
    jm: { g: 1, cc: 1, dur: 1, lic: 1, y: 1, vi: 1, mood: 1, sp: 1, gd: 1, ae: 1 },
    ia: { g: 1, cc: 1, lic: 1, y: 1, off: 1, ll: 1 },
    ov: { g: 1, dur: 1, lic: 1, off: 1 },
    cc: { g: 1, dur: 1, lic: 1, vi: 1, off: 1 },
    au: { g: 1, dur: 1, mood: 1 },
    eu: { g: 1, cc: 1, lic: 1, y: 1 },
    fm: { g: 1, cc: 1, lic: 1, y: 1, off: 1, ll: 1 },
    mo: { g: 1, cc: 1, lic: 1, y: 1, off: 1, ll: 1 },
    jb: { g: 1, cc: 1, lic: 1, y: 1, off: 1, ll: 1 },
    km: { g: 1, dur: 1, lic: 1, y: 1, vi: 1, mood: 1, sp: 1 },
    dp: { g: 1, cc: 1, lic: 1, y: 1 },
    fw: { g: 1, dur: 1, lic: 1 },
    loc: { g: 1, dur: 1, y: 1 }
  };
  // The groups of F that source src cannot honour.
  function filterMissing(src, F) {
    F = normFilter(F);
    var can = CAN[src] || {};
    return groupsOf(F).filter(function (k) {
      if (!can[k]) return true;
      if (k === "lic" && src === "jm" && F.pd) return true;   // Jamendo has no public domain
      if (k === "vi" && src === "cc" && F.vi === "v") return true;
      if (k === "cc" && /^(ia|fm|mo|jb|eu|dp)$/.test(src) && !countryEn(F.cc)) return true;
      if (src === "km" && ((k === "vi" && F.vi === "v") || (k === "mood" && !KM_MOOD[F.mood]))) return true;   // all instrumental; no romantic feel
      return false;
    });
  }
  // A licence that the licence filters allow.
  function licOk(li, F) {
    if (!F || (!F.pd && !F.com && !F.mod)) return true;
    var c = licParts(li).c;
    if (!c) return false;
    var pd = c === "cc0" || c === "pdm";
    if (F.pd && !pd) return false;
    if (pd) return true;
    if (c === "lma") return false;
    if (F.com && /nc|sampling/.test(c)) return false;
    if (F.mod && /nd/.test(c)) return false;
    return true;
  }
  function durOk(d, F) {
    if (!F || !F.dur) return true;
    var r = DUR[F.dur], n = +d || 0;
    return n >= r[0] && n < r[1];
  }
  function yearOk(y, F) {
    if (!F || (!F.y0 && !F.y1)) return true;
    var n = yearOf(y);
    return !!n && (!F.y0 || n >= F.y0) && (!F.y1 || n <= F.y1);
  }
  function trackPasses(r, F) {
    F = normFilter(F);
    if (!r) return false;
    if (!durOk(r.d, F) || !licOk(r.li, F)) return false;
    if (F.off && r.off !== 1) return false;
    return true;
  }
  function albumPasses(a, F) {
    F = normFilter(F);
    return !!a && licOk(a.li, F) && yearOk(a.y, F) && (!F.ll || a.ll === 1);
  }
  // Genre words as each source writes them.
  function genreWord(g) { return g === "hiphop" ? "hip hop" : g; }
  function genreCc(g) { return g === "hiphop" ? "hip_hop" : g; }
  // The songs on this device: genre (tag text in any spelling, or the
  // genre's name in English / Greek), year, length.
  function squash(s) { return C ? C.fold(s).replace(/[^\p{L}\p{N}]+/gu, "") : String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, ""); }
  function localPasses(r, F) {
    F = normFilter(F);
    if (!r) return false;
    if (F.g) {
      var g = genreOf(F.g), have = squash(r.g);
      if (!have || ![g.id, genreWord(g.id), g.en, g.el].some(function (w) { var x = squash(w); return x && have.indexOf(x) >= 0; })) return false;
    }
    return durOk(r.d, F) && yearOk(r.y, F);
  }

  // ---------- 10. Live Music Archive explorer (MU-DIG) ----------
  // Band -> year -> show. Bands are the Internet Archive collections
  // inside "etree"; a band's years come from the scrape API (one field,
  // up to 10,000 items per call, a cursor for more); a year's shows
  // from advancedsearch, oldest first. A show opens as an Internet
  // Archive album (iaAlbum), so stream-only bands stay stream-only.
  var LMA_ROWS = 48;
  function lmaBandId(id) { return typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(id) ? id : ""; }
  function lmaBandsUrl(o) {
    o = o || {};
    var w = iaWords(o.q);
    // o.parent: "etree" (bands, default) or "netlabels" (MU-DIG label pages).
    var parent = o.parent === "netlabels" ? "netlabels" : "etree";
    var q = "collection:(" + parent + ") AND mediatype:(collection)" + (w ? " AND title:(" + w + ")" : "");
    return "https://archive.org/advancedsearch.php?q=" + encodeURIComponent(q) + "&fl%5B%5D=identifier&fl%5B%5D=title&fl%5B%5D=downloads" +
      "&sort%5B%5D=" + encodeURIComponent("downloads desc") + "&rows=" + LMA_ROWS + "&page=" + Math.max(1, o.page || 1) + "&output=json";
  }
  function lmaParseBands(j, page) {
    var r = j && j.response, docs = r && Array.isArray(r.docs) ? r.docs : [];
    var bands = docs.map(function (d) {
      var id = lmaBandId(d && d.identifier);
      return id ? { id: id, n: str(d.title) || id, dl: +d.downloads || 0, art: "https://archive.org/services/img/" + id } : null;
    }).filter(Boolean);
    return { bands: bands, more: Math.max(1, page || 1) * LMA_ROWS < (r && +r.numFound || 0) };
  }
  function lmaYearsUrl(band, cursor) {
    return "https://archive.org/services/search/v1/scrape?q=" + encodeURIComponent("collection:(" + lmaBandId(band) + ")") +
      "&fields=year&count=10000" + (typeof cursor === "string" && /^[A-Za-z0-9+/=_-]{1,400}$/.test(cursor) ? "&cursor=" + encodeURIComponent(cursor) : "");
  }
  // Adds one scrape page to counts { year: n }; returns the next cursor or "".
  function lmaAddYears(j, counts) {
    (j && Array.isArray(j.items) ? j.items : []).forEach(function (x) {
      var y = yearOf(x && x.year);
      if (y) counts[y] = (counts[y] || 0) + 1;
    });
    return j && typeof j.cursor === "string" ? j.cursor : "";
  }
  var LMA_FL = ["identifier", "title", "date", "venue", "coverage", "source", "format", "avg_rating", "downloads"];
  function lmaShowsUrl(band, year, page) {
    var q = "collection:(" + lmaBandId(band) + ") AND year:" + (yearOf(year) || 0);
    var p = "q=" + encodeURIComponent(q);
    LMA_FL.forEach(function (f) { p += "&fl%5B%5D=" + f; });
    return "https://archive.org/advancedsearch.php?" + p + "&sort%5B%5D=" + encodeURIComponent("date asc") + "&rows=100&page=" + Math.max(1, page || 1) + "&output=json";
  }
  // "sbd" soundboard | "aud" audience | "mtx" matrix (both mixed) | "".
  function lmaKind(id, source) {
    var s = String(id || "") + " " + String(Array.isArray(source) ? source.join(" ") : source || "");
    if (/matrix|\bmtx\b/i.test(s)) return "mtx";
    if (/\bsbd\b|soundboard|\.sbd\./i.test(s)) return "sbd";
    if (/\baud\b|audience|\.aud\.|\bfob\b/i.test(s)) return "aud";
    return "";
  }
  function lmaShow(d) {
    var id = iaId(d && d.identifier);
    if (!id) return null;
    var fm = Array.isArray(d.format) ? d.format : d.format ? [d.format] : [];
    var o = { id: id, n: str(d.venue) || str(d.title) || id, t: str(d.title) || id, date: (String(d.date || "").match(/^\d{4}-\d{2}-\d{2}/) || [""])[0],
      at: str(d.coverage), kind: lmaKind(id, d.source), dl: +d.downloads || 0 };
    if (/^(unknown|various)(, ?unknown)?$/i.test(o.at)) o.at = "";
    if (fm.some(function (x) { return IA_LL.indexOf(x) >= 0; })) o.ll = 1;
    var r = +d.avg_rating;
    if (r > 0 && r <= 5) o.r = Math.round(r * 10) / 10;
    return o;
  }
  function lmaParseShows(j, page) {
    var r = j && j.response, docs = r && Array.isArray(r.docs) ? r.docs : [];
    return { shows: docs.map(lmaShow).filter(Boolean), more: Math.max(1, page || 1) * 100 < (r && +r.numFound || 0) };
  }
  function lmaBands(o) { o = o || {}; return getJSON(lmaBandsUrl(o)).then(function (j) { return lmaParseBands(j, o.page); }); }
  // All years of a band (up to 5 scrape pages = 50,000 shows).
  function lmaYears(band) {
    if (!lmaBandId(band)) return Promise.reject(new OpenError("id"));
    var counts = {};
    function step(cursor, n) {
      return getJSON(lmaYearsUrl(band, cursor), { timeout: 30000 }).then(function (j) {
        var next = lmaAddYears(j, counts);
        return next && n < 4 ? step(next, n + 1) : counts;
      });
    }
    return step("", 0).then(function (c) {
      return Object.keys(c).map(function (y) { return { y: +y, n: c[y] }; }).sort(function (a, b) { return a.y - b.y; });
    });
  }
  function lmaShows(band, year, page) {
    if (!lmaBandId(band) || !yearOf(year)) return Promise.reject(new OpenError("id"));
    return getJSON(lmaShowsUrl(band, year, page)).then(function (j) { return lmaParseShows(j, page); });
  }

  var api = {
    VERSION: "1.10.0", SOURCES: SOURCES, OV_VIA: OV_VIA, PAGE: PAGE, BROWSE: BROWSE, OPEN_GENRES: OPEN_GENRES, MOODS: MOODS, LI_RE: LI_RE,
    JM_CLIENT: JM_CLIENT, jmTracksUrl: jmTracksUrl, jmAlbumsUrl: jmAlbumsUrl, jmAlbumTracksUrl: jmAlbumTracksUrl, jmRadiosUrl: jmRadiosUrl,
    jmRadioStreamUrl: jmRadioStreamUrl, jmParseTracks: jmParseTracks, jmParseAlbums: jmParseAlbums, jmParseAlbum: jmParseAlbum,
    jmParseRadios: jmParseRadios, jmRadioItem: jmRadioItem, moodOf: moodOf, jmArtistUrl: jmArtistUrl, jmParseArtist: jmParseArtist, jmMoodQueries: jmMoodQueries,
    jmTracks: jmTracks, jmAlbums: jmAlbums, jmArtist: jmArtist, jmAlbum: jmAlbum, jmRadios: jmRadios, jmRadio: jmRadio,
    licFromUrl: licFromUrl, licFromCode: licFromCode, licLabel: licLabel, licShort: licShort, licUrl: licUrl,
    secs: secs, https: https, iaWords: iaWords,
    iaSearchUrl: iaSearchUrl, iaParseSearch: iaParseSearch, iaMetaUrl: iaMetaUrl, iaParseMeta: iaParseMeta, iaIdFromPage: iaIdFromPage,
    ovUrl: ovUrl, ovParse: ovParse, ccUrl: ccUrl, ccParse: ccParse, ccUserFromPage: ccUserFromPage,
    browseOf: browseOf, genreOf: genreOf, sourceName: sourceName, credit: credit,
    browseName: browseName, moodName: moodName, genreName: genreName, STRINGS: STRINGS,
    normFilter: normFilter, groupsOf: groupsOf, filterOn: filterOn, filterSig: filterSig, filterMissing: filterMissing, CAN: CAN, DUR: DUR, SPEEDS: SPEEDS,
    licOk: licOk, trackPasses: trackPasses, albumPasses: albumPasses, localPasses: localPasses, cc3: cc3, countryCodes: countryCodes, countryEn: countryEn,
    SOURCE_ORDER: SOURCE_ORDER, auUrl: auUrl, auParse: auParse, auLicence: auLicence, auSearch: auSearch, AU_GENRES: AU_GENRES, AU_MOODS: AU_MOODS,
    euUrl: euUrl, euParse: euParse, euSearch: euSearch, euKeyOk: euKeyOk,
    jmCountryUrl: jmCountryUrl, jmParseIds: jmParseIds, jmFiltered: jmFiltered,
    IA_SOURCES: IA_SOURCES, iaBase: iaBase, jbLastYear: jbLastYear, jbOk: jbOk,
    KM_URL: KM_URL, kmTrack: kmTrack, kmPick: kmPick, kmSpeed: kmSpeed, kmSearch: kmSearch,
    FW_BASE: FW_BASE, fwLicence: fwLicence, fwUrl: fwUrl, fwTrack: fwTrack, fwParse: fwParse, fwSearch: fwSearch,
    dpKeyOk: dpKeyOk, dpUrl: dpUrl, dpParse: dpParse, dpSearch: dpSearch,
    IA_LL: IA_LL, lmaBandsUrl: lmaBandsUrl, lmaParseBands: lmaParseBands, lmaYearsUrl: lmaYearsUrl, lmaAddYears: lmaAddYears,
    lmaShowsUrl: lmaShowsUrl, lmaKind: lmaKind, lmaShow: lmaShow, lmaParseShows: lmaParseShows, lmaBands: lmaBands, lmaYears: lmaYears, lmaShows: lmaShows,
    getJSON: getJSON, iaSearch: iaSearch, iaAlbum: iaAlbum, ovSearch: ovSearch, ccSearch: ccSearch, OpenError: OpenError
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OrosMusicOpen = api;
})(typeof window !== "undefined" ? window : globalThis);
