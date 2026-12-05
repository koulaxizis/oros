// ============================================================
// orOS Music — servers.js (the user's own music servers, v1.2.0)
// Music from servers the user runs or rents, each with their own
// address and login:
//   subsonic  Subsonic / OpenSubsonic API (Navidrome, Airsonic,
//             Gonic, Ampache, LMS, …): salted token, never the
//             password itself when the server allows it.
//   jellyfin  Jellyfin API: signs in once, keeps only the access
//             token it gets back.
//   funkwhale Funkwhale API v1 (federated, open source): public
//             pods without a login, or an access token from
//             Settings › Applications.
//   plex      Plex Media Server (MU-PLEX): sign-in at plex.tv with a
//             PIN; only the chosen server's own access token is kept.
//   webdav    WebDAV (Nextcloud, ownCloud, a NAS…): folders; needs
//             the server to allow requests from orOS (CORS).
//   dropbox   the Dropbox connection of the Files app (Files ›
//             Dropbox); folders, played through temporary links.
//   dlna      a media server of the home network (UPnP/DLNA), and
//   cd        the audio CDs in this computer's drives: both through
//             orOS Bridge on this computer (section 8b).
// Plus two kinds of public links that need no account:
//   playlist files (M3U / M3U8, PLS, XSPF) and music RSS feeds
//   (Podcasting 2.0 music feeds such as Wavlake, any RSS with audio
//   enclosures): their songs are "link" refs { s "ln", u https }.
//
// Device only: the list of servers ("oros-music-servers") and, sealed
// in IndexedDB "oros-music-srv" with a key that cannot leave this
// browser, the passwords and tokens. Nothing of it is synced. A song
// from a server travels in playlists and likes as
//   { k "sv:…", s "sv", sh (server id), ii (the server's item id),
//     ai? / ri? (album / artist id), ca? (cover id) }
// and plays on every device where the same server is connected (the
// server id is a hash of type + address + user).
// Server requests always go straight from the browser: never through
// the relay (they carry the user's login). Audio streams straight
// from the server too.
// Runs in the Music window (browse, connect) and in the shell (the
// player asks it where a song plays from: host.js loads it on first
// need). Pure parts run in Node: tests/music-servers.test.js.
//
// Sections:
//   1. Helpers, errors, MD5
//   2. Server list (device) + sealed secrets
//   3. Subsonic / OpenSubsonic
//   4. Jellyfin
//   5. Funkwhale
//   6. WebDAV
//   7. Dropbox (the Files connection)
//   8. Playlist files + music feeds
//  8b. Home network (DLNA) + audio CDs through orOS Bridge
//   9. Network + drivers
//  10. Public API
// ============================================================
(function (root) {
  "use strict";

  var C = root.OrosMusicCore || (typeof require === "function" ? require("./core.js").OrosMusicCore : null);
  var LS_KEY = "oros-music-servers", DEV_KEY = "oros-music-devid", DB_NAME = "oros-music-srv";
  var MAX_SERVERS = 20, PAGE = 40;
  var CLIENT = "orOS";
  var TYPES = {
    subsonic: { name: "Subsonic / Navidrome", lib: true },
    jellyfin: { name: "Jellyfin", lib: true },
    funkwhale: { name: "Funkwhale", lib: true },
    plex: { name: "Plex", lib: true },
    webdav: { name: "WebDAV / Nextcloud", lib: false },
    dropbox: { name: "Dropbox", lib: false },
    dlna: { name: "DLNA", lib: false },
    cd: { name: "Audio CD", lib: false }
  };
  // Types with no address of their own (the Files connection, orOS Bridge).
  function noAddr(ty) { return ty === "dropbox" || ty === "dlna" || ty === "cd"; }
  var AUDIO_RE = /\.(mp3|m4a|m4b|aac|mp4|ogg|oga|opus|flac|wav|wave|weba|webm)$/i;
  var LIST_RE = /\.(m3u8?|pls|xspf)$/i;

  // ---------- 1. Helpers, errors, MD5 ----------
  function SvError(code) { this.code = code; }
  SvError.prototype.toString = function () { return "SvError: " + this.code; };
  function str(v, max) { return C.clean(v == null ? "" : String(v), max || 200); }
  function idStr(v, max) {
    if (typeof v === "number" && isFinite(v)) v = String(v);
    // eslint-disable-next-line no-control-regex
    return typeof v === "string" && v.length > 0 && v.length <= (max || 1000) && !/[\u0000-\u001f\u007f]/.test(v) ? v : "";
  }
  function https(u) { return typeof u === "string" && /^https:\/\/[^\s"'<>]+$/i.test(u) && u.length <= 1000 ? u : ""; }
  function enc(v) { return encodeURIComponent(v); }
  function qs(o) {
    return Object.keys(o).filter(function (k) { return o[k] !== undefined && o[k] !== null && o[k] !== ""; })
      .map(function (k) { return enc(k) + "=" + enc(o[k]); }).join("&");
  }
  function arr(v) { return Array.isArray(v) ? v : v && typeof v === "object" ? [v] : []; }
  function utf8Bytes(s) {
    if (typeof TextEncoder === "function") return new TextEncoder().encode(s);
    var b = unescape(encodeURIComponent(s)), out = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
    return out;
  }
  function hex(bytes) { var s = ""; for (var i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? "0" : "") + bytes[i].toString(16); return s; }
  function b64(s) {
    var b = utf8Bytes(s), bin = "";
    for (var i = 0; i < b.length; i++) bin += String.fromCharCode(b[i]);
    return typeof btoa === "function" ? btoa(bin) : Buffer.from(bin, "binary").toString("base64");
  }
  function randHex(n) {
    var b = new Uint8Array(n);
    var cr = root.crypto;
    if (cr && typeof cr.getRandomValues === "function") cr.getRandomValues(b);
    else for (var i = 0; i < n; i++) b[i] = Math.floor(Math.random() * 256);
    return hex(b);
  }
  // MD5, for the Subsonic token (md5(password + salt)); nothing else.
  var MD5_K = [], MD5_R = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  for (var mk = 0; mk < 64; mk++) MD5_K[mk] = Math.floor(Math.abs(Math.sin(mk + 1)) * 4294967296) | 0;
  function md5(s) {
    var b = utf8Bytes(String(s)), n = b.length, words = (((n + 8) >>> 6) + 1) * 16, W = new Array(words), i;
    for (i = 0; i < words; i++) W[i] = 0;
    for (i = 0; i < n; i++) W[i >> 2] |= b[i] << ((i % 4) * 8);
    W[n >> 2] |= 0x80 << ((n % 4) * 8);
    W[words - 2] = (n * 8) | 0;
    W[words - 1] = Math.floor(n / 0x20000000);
    var h = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
    for (var o = 0; o < words; o += 16) {
      var a = h[0], bb = h[1], c = h[2], d = h[3];
      for (var j = 0; j < 64; j++) {
        var f, g, r = j >> 4;
        if (r === 0) { f = (bb & c) | (~bb & d); g = j; }
        else if (r === 1) { f = (d & bb) | (~d & c); g = (5 * j + 1) % 16; }
        else if (r === 2) { f = bb ^ c ^ d; g = (3 * j + 5) % 16; }
        else { f = c ^ (bb | ~d); g = (7 * j) % 16; }
        var sh = MD5_R[r * 4 + (j % 4)], x = (a + f + MD5_K[j] + W[o + g]) | 0, tmp = d;
        d = c; c = bb;
        bb = (bb + ((x << sh) | (x >>> (32 - sh)))) | 0;
        a = tmp;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + bb) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
    }
    var out = "";
    h.forEach(function (v) { for (var k = 0; k < 4; k++) { var x = (v >>> (k * 8)) & 255; out += (x < 16 ? "0" : "") + x.toString(16); } });
    return out;
  }

  // ---------- 2. Server list (device) + sealed secrets ----------
  // An address as the user typed it → "https://host[:port][/path]"
  // with no trailing slash (and no "/rest", "/web/…" or "/api/v1"
  // the user may have copied with it). "" when it is not one.
  function normBase(type, u) {
    u = String(u || "").trim();
    if (!u) return "";
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = "https://" + u;
    var m = /^(https?):\/\/([^/?#\s]+)([^?#\s]*)/i.exec(u);
    if (!m || /@/.test(m[2])) return "";
    var path = m[3].replace(/\/+$/, "");
    if (type === "subsonic") path = path.replace(/\/rest(\/[^/]*)?$/i, "");
    if (type === "jellyfin") path = path.replace(/\/web(\/.*)?$/i, "");
    if (type === "funkwhale") path = path.replace(/\/(api\/v1|library|about)(\/.*)?$/i, "");
    return m[1].toLowerCase() + "://" + m[2].toLowerCase() + path;
  }
  // The web version of orOS is https: browsers then block plain http
  // servers, except one on this computer.
  function allowedBase(b, pageProto) {
    if (/^https:\/\//.test(b)) return true;
    if (!/^http:\/\//.test(b)) return false;
    if (pageProto === "http:") return true;
    return /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(b);
  }
  function serverId(type, base, user) {
    return C.hash(type + "|" + String(base || "").toLowerCase() + "|" + String(user || "").toLowerCase()).slice(0, 12);
  }
  var SH_RE = /^[0-9a-z]{6,14}$/;
  function normDir(d) {
    d = String(d || "").trim().replace(/\\/g, "/");
    if (!d || d === "/") return "/";
    if (d[0] !== "/") d = "/" + d;
    return d.replace(/\/+$/, "").replace(/\/{2,}/g, "/");
  }
  function normServer(o) {
    if (!o || typeof o !== "object" || !TYPES[o.ty] || !SH_RE.test(o.id)) return null;
    var b = noAddr(o.ty) ? "" : normBase(o.ty, o.b);
    if (!noAddr(o.ty) && !b) return null;
    if (o.ty === "dlna" && !UPNP_RE.test(o.ud || "")) return null;
    var s = { id: o.id, ty: o.ty, n: str(o.n, 60) || TYPES[o.ty].name, b: b, us: str(o.us, 120), add: +o.add > 0 ? +o.add : 0 };
    if (o.ty === "webdav" || o.ty === "dropbox") s.dir = normDir(o.dir);
    if (o.ty === "jellyfin" && idStr(o.uid, 64)) s.uid = o.uid;
    if (o.ty === "plex" && PX_SEC.test(o.sec || "")) s.sec = o.sec;
    if (o.ty === "dlna") s.ud = o.ud;
    return s;
  }
  function readList() {
    try {
      var a = JSON.parse(root.localStorage.getItem(LS_KEY) || "[]");
      return (Array.isArray(a) ? a : []).map(normServer).filter(Boolean).slice(0, MAX_SERVERS);
    } catch (e) { return []; }
  }
  function writeList(l) { try { root.localStorage.setItem(LS_KEY, JSON.stringify(l.slice(0, MAX_SERVERS))); } catch (e) {} }
  function deviceId() {
    var id = "";
    try { id = root.localStorage.getItem(DEV_KEY) || ""; } catch (e) {}
    if (!/^[0-9a-f]{16,40}$/.test(id)) { id = randHex(16); try { root.localStorage.setItem(DEV_KEY, id); } catch (e) {} }
    return id;
  }
  function idb(name, stores, store, mode, fn) {
    return new Promise(function (resolve, reject) {
      var req;
      try { req = root.indexedDB.open(name, 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () { var d = req.result; stores.forEach(function (s) { if (!d.objectStoreNames.contains(s)) d.createObjectStore(s); }); };
      req.onerror = function () { reject(req.error); };
      req.onsuccess = function () {
        var d = req.result, res;
        var tx = d.transaction(store, mode);
        var r = fn(tx.objectStore(store));
        if (r) r.onsuccess = function () { res = r.result; };
        tx.oncomplete = function () { d.close(); resolve(res); };
        tx.onerror = tx.onabort = function () { d.close(); reject(tx.error); };
      };
    });
  }
  function sdb(store, mode, fn) { return idb(DB_NAME, ["keys", "creds"], store, mode, fn); }
  function sealKey(db) {
    return db("keys", "readonly", function (s) { return s.get("device"); }).then(function (k) {
      if (k) return k;
      return root.crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]).then(function (nk) {
        return db("keys", "readwrite", function (s) { s.put(nk, "device"); }).then(function () { return nk; });
      });
    });
  }
  function seal(db, id, obj) {
    return sealKey(db).then(function (key) {
      var iv = root.crypto.getRandomValues(new Uint8Array(12));
      return root.crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, utf8Bytes(JSON.stringify(obj)))
        .then(function (data) { return db("creds", "readwrite", function (s) { s.put({ iv: iv.buffer, data: data }, id); }); });
    });
  }
  function unseal(db, id) {
    return db("creds", "readonly", function (s) { return s.get(id); }).then(function (rec) {
      if (!rec) return null;
      return sealKey(db).then(function (key) {
        return root.crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(rec.iv) }, key, rec.data);
      }).then(function (plain) {
        try { var j = JSON.parse(new TextDecoder().decode(plain)); return j && typeof j === "object" ? j : null; } catch (e) { return null; }
      });
    });
  }
  var secrets = {};          // id -> secret object, once unsealed
  function secretOf(id) {
    if (secrets[id] !== undefined) return Promise.resolve(secrets[id]);
    if (!root.indexedDB || !root.crypto || !root.crypto.subtle) return Promise.resolve(null);
    return unseal(sdb, id).catch(function () { return null; }).then(function (s) { secrets[id] = s || null; return secrets[id]; });
  }

  // ---------- 3. Subsonic / OpenSubsonic ----------
  // sec: { t, s } (token + salt) | { p: "enc:…" } (servers that do not
  // take tokens, e.g. LDAP logins).
  function ssAuth(user, sec) {
    var o = { u: user, v: "1.16.1", c: CLIENT, f: "json" };
    if (sec && sec.t && sec.s) { o.t = sec.t; o.s = sec.s; }
    else if (sec && sec.p) o.p = sec.p;
    return o;
  }
  function ssUrl(srv, sec, method, params) {
    return srv.b + "/rest/" + method + "?" + qs(Object.assign(ssAuth(srv.us, sec), params || {}));
  }
  function ssToken(pw, salt) { return { t: md5(String(pw) + salt), s: salt }; }
  function ssCheck(j) {
    var r = j && j["subsonic-response"];
    if (!r || typeof r !== "object") throw new SvError("format");
    if (r.status === "ok") return r;
    var c = r.error && +r.error.code;
    throw new SvError(c === 40 ? "auth" : c === 41 ? "token" : c === 50 ? "perm" : c === 20 || c === 30 ? "version" : c === 70 ? "notfound" : "http");
  }
  function key(sh, ii) { return "sv:" + C.hash(sh + "|" + ii); }
  function ssSong(sh, s) {
    var id = idStr(s && s.id, 200);
    if (!id || s.isDir === true || s.isVideo === true) return null;
    var r = { k: key(sh, id), s: "sv", sh: sh, ii: id, t: str(s.title) || "?", a: str(s.artist || s.displayArtist) };
    if (str(s.album)) r.al = str(s.album);
    if (+s.duration > 0) r.d = Math.round(+s.duration);
    if (idStr(s.albumId, 200)) r.ai = String(s.albumId);
    if (idStr(s.artistId, 200)) r.ri = String(s.artistId);
    if (idStr(s.coverArt, 200)) r.ca = String(s.coverArt);
    var o = C.normRef(r);
    if (o && +s.track > 0) o.n = +s.track;
    return o;
  }
  function ssAlbum(a) {
    var id = idStr(a && a.id, 200);
    if (!id) return null;
    return { id: id, n: str(a.name || a.album || a.title) || "?", a: str(a.artist || a.displayArtist), ri: idStr(a.artistId, 200) ? String(a.artistId) : "",
      ca: idStr(a.coverArt, 200) ? String(a.coverArt) : "", y: +a.year > 0 ? +a.year : 0, c: +a.songCount > 0 ? +a.songCount : 0 };
  }
  function ssArtist(a) {
    var id = idStr(a && a.id, 200);
    return id ? { id: id, n: str(a.name) || "?", ca: idStr(a.coverArt, 200) ? String(a.coverArt) : "", c: +a.albumCount || 0 } : null;
  }
  function ssParseAlbums(j) {
    var r = ssCheck(j), l = arr(r.albumList2 && r.albumList2.album).map(ssAlbum).filter(Boolean);
    return { list: l, more: l.length >= PAGE };
  }
  function ssParseAlbum(j, sh) {
    var a = ssCheck(j).album || {};
    return { album: ssAlbum(a), tracks: arr(a.song).map(function (s) { return ssSong(sh, s); }).filter(Boolean) };
  }
  function ssParseArtists(j) {
    var r = ssCheck(j), out = [];
    arr(r.artists && r.artists.index).forEach(function (ix) { arr(ix.artist).forEach(function (a) { var x = ssArtist(a); if (x) out.push(x); }); });
    return { list: out, more: false };
  }
  function ssParseArtist(j) {
    var a = ssCheck(j).artist || {};
    return { artist: ssArtist(a), albums: arr(a.album).map(ssAlbum).filter(Boolean), tracks: [] };
  }
  function ssParseSearch(j, sh) {
    var r = ssCheck(j).searchResult3 || {};
    return { songs: arr(r.song).map(function (s) { return ssSong(sh, s); }).filter(Boolean),
      albums: arr(r.album).map(ssAlbum).filter(Boolean), artists: arr(r.artist).map(ssArtist).filter(Boolean) };
  }
  function ssParsePlaylists(j) {
    var r = ssCheck(j);
    return { list: arr(r.playlists && r.playlists.playlist).map(function (p) {
      var id = idStr(p && p.id, 200);
      return id ? { id: id, n: str(p.name) || "?", c: +p.songCount || 0, ca: idStr(p.coverArt, 200) ? String(p.coverArt) : "" } : null;
    }).filter(Boolean), more: false };
  }
  function ssParsePlaylist(j, sh) {
    var p = ssCheck(j).playlist || {};
    return { pl: { id: String(p.id || ""), n: str(p.name) || "?" }, tracks: arr(p.entry).map(function (s) { return ssSong(sh, s); }).filter(Boolean) };
  }
  function ssParseSongs(j, sh) {
    var r = ssCheck(j), box = r.randomSongs || r.songsByGenre || r.topSongs || {};
    return { list: arr(box.song).map(function (s) { return ssSong(sh, s); }).filter(Boolean), more: false };
  }

  // ---------- 4. Jellyfin ----------
  function jfAuthHeader(dev, token) {
    return 'MediaBrowser Client="' + CLIENT + '", Device="Browser", DeviceId="' + dev + '", Version="1.0"' + (token ? ', Token="' + token + '"' : "");
  }
  function jfUrl(srv, path, params) { return srv.b + path + (params ? "?" + qs(params) : ""); }
  var JF_FIELDS = "PrimaryImageAspectRatio,ChildCount,ProductionYear,AlbumArtist,ParentIndexNumber";
  function jfTicks(v) { return +v > 0 ? Math.round(+v / 1e7) : 0; }
  function jfSong(sh, it) {
    var id = idStr(it && it.Id, 64);
    if (!id || (it.Type && it.Type !== "Audio") || (it.MediaType && it.MediaType !== "Audio")) return null;
    var ar = arr(it.ArtistItems)[0] || arr(it.AlbumArtists)[0] || {};
    var r = { k: key(sh, id), s: "sv", sh: sh, ii: id, t: str(it.Name) || "?", a: str(arr(it.Artists)[0] || it.AlbumArtist || ar.Name) };
    if (str(it.Album)) r.al = str(it.Album);
    if (jfTicks(it.RunTimeTicks)) r.d = jfTicks(it.RunTimeTicks);
    if (idStr(it.AlbumId, 64)) r.ai = it.AlbumId;
    if (idStr(ar.Id, 64)) r.ri = ar.Id;
    if (it.AlbumId && it.AlbumPrimaryImageTag) r.ca = it.AlbumId;
    else if (it.ImageTags && it.ImageTags.Primary) r.ca = id;
    var o = C.normRef(r);
    if (o && +it.IndexNumber > 0) o.n = +it.IndexNumber;
    return o;
  }
  function jfAlbum(it) {
    var id = idStr(it && it.Id, 64);
    if (!id) return null;
    var ar = arr(it.AlbumArtists)[0] || {};
    return { id: id, n: str(it.Name) || "?", a: str(it.AlbumArtist || ar.Name), ri: idStr(ar.Id, 64) || "",
      ca: it.ImageTags && it.ImageTags.Primary ? id : "", y: +it.ProductionYear || 0, c: +it.ChildCount || 0 };
  }
  function jfArtist(it) {
    var id = idStr(it && it.Id, 64);
    return id ? { id: id, n: str(it.Name) || "?", ca: it.ImageTags && it.ImageTags.Primary ? id : "", c: +it.AlbumCount || 0 } : null;
  }
  function jfItems(j) { return arr(j && j.Items); }
  function jfMore(j, start, got) { return !!j && +j.TotalRecordCount > start + got; }

  // ---------- 5. Funkwhale ----------
  function fwUrl(srv, path, params) { return srv.b + "/api/v1/" + path + (params ? "?" + qs(params) : ""); }
  function fwArtistOf(x) {
    var cr = arr(x && x.artist_credit);
    if (cr.length) {
      return { n: str(cr.map(function (c) { return (c.credit || (c.artist && c.artist.name) || "") + (c.joinphrase || ""); }).join("")),
        id: cr[0].artist && cr[0].artist.id != null ? String(cr[0].artist.id) : "" };
    }
    var a = x && x.artist;
    return { n: str(a && a.name), id: a && a.id != null ? String(a.id) : "" };
  }
  function fwCover(x) {
    var c = x && (x.cover || x.attachment_cover);
    var u = c && c.urls ? (c.urls.medium_square_crop || c.urls.large_square_crop || c.urls.original) : "";
    return idStr(u, 500) && /^(https?:\/\/|\/)/.test(u) ? u : "";
  }
  function fwListenId(tr) {
    var m = /\/listen\/([0-9a-f-]{8,64})\/?/i.exec(String((tr && tr.listen_url) || ""));
    return m ? m[1] : idStr(tr && tr.uuid, 64);
  }
  function fwSong(sh, tr) {
    var id = fwListenId(tr);
    if (!id) return null;
    var ar = fwArtistOf(tr), al = tr.album || {}, up = arr(tr.uploads)[0] || {};
    var r = { k: key(sh, id), s: "sv", sh: sh, ii: id, t: str(tr.title) || "?", a: ar.n || fwArtistOf(al).n };
    if (str(al.title)) r.al = str(al.title);
    if (+up.duration > 0) r.d = Math.round(+up.duration);
    if (al.id != null && idStr(String(al.id), 64)) r.ai = String(al.id);
    if (ar.id) r.ri = ar.id;
    var cv = fwCover(tr) || fwCover(al);
    if (cv) r.ca = cv;
    var o = C.normRef(r);
    if (o && +tr.position > 0) o.n = +tr.position;
    return o;
  }
  function fwAlbum(x) {
    if (!x || x.id == null) return null;
    var ar = fwArtistOf(x);
    return { id: String(x.id), n: str(x.title) || "?", a: ar.n, ri: ar.id, ca: fwCover(x),
      y: +(String(x.release_date || "").slice(0, 4)) || 0, c: +x.tracks_count || 0 };
  }
  function fwArtist(x) {
    return x && x.id != null ? { id: String(x.id), n: str(x.name) || "?", ca: fwCover(x), c: arr(x.albums).length || +x.albums_count || 0 } : null;
  }
  // MU-FWPOD: public pods to pick from, listed by FediDB (the
  // fediverse's server directory): seen in the last 30 days, busiest
  // first. A pod that wants a login answers so when Music connects.
  var FW_PODS = "https://api.fedidb.org/v1/servers?software=funkwhale&limit=40";
  function fwPods(j, now) {
    now = +now || Date.now();
    var seen = {};
    return arr(j && j.data).filter(function (x) {
      var d = x && typeof x.domain === "string" ? x.domain.toLowerCase() : "";
      if (!/^(?=.{4,100}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(d) || seen[d]) return false;
      if (x.software && x.software.slug && x.software.slug !== "funkwhale") return false;
      var t = Date.parse(x.last_seen_at || "");
      if (!(t > now - 30 * 864e5)) return false;
      seen[d] = 1;
      return true;
    }).map(function (x) {
      var st = x.stats || {};
      return { d: x.domain.toLowerCase(), c: str(x.location && x.location.country, 60), u: +st.monthly_active_users || 0, n: +st.user_count || 0 };
    }).sort(function (a, b) { return b.u - a.u || b.n - a.n || (a.d < b.d ? -1 : 1); }).slice(0, 30);
  }
  function fwPage(j, map) { return { list: arr(j && j.results).map(map).filter(Boolean), more: !!(j && j.next) }; }

  // ---------- 5b. Plex (MU-PLEX, 2026-12-05) ----------
  // The person signs in at plex.tv in a Plex window (PIN flow). Music
  // holds their plex.tv token only for that moment: it reads which Plex
  // servers the account may use, finds an https address of the chosen one
  // that answers, and keeps only that server's own access token (sealed,
  // like every login here). Every call puts the token and the client
  // name in the address and sends only Accept, so no request needs a
  // CORS preflight. The music library is the first music section (srv.sec).
  var PLEX_TV = "https://plex.tv/api/v2/", PX_SEC = /^\d{1,9}$/;
  function pxId() { return "oros-music-" + deviceId(); }
  function pxQs(o) { return qs(Object.assign({ "X-Plex-Product": CLIENT, "X-Plex-Client-Identifier": pxId() }, o || {})); }
  function pxUrl(srv, sec, path, params) {
    return srv.b + path + (path.indexOf("?") >= 0 ? "&" : "?") + pxQs(Object.assign({}, params || {}, { "X-Plex-Token": sec && sec.tok }));
  }
  function pxHead() { return { Accept: "application/json" }; }
  function pxKey(v) { var x = v == null ? "" : String(v); return /^\d{1,12}$/.test(x) ? x : ""; }
  function pxThumb(p) { return typeof p === "string" && /^\/library\/[A-Za-z0-9\/_.-]{1,200}$/.test(p) ? p : ""; }
  function pxMeta(j) { return arr(j && j.MediaContainer && j.MediaContainer.Metadata); }
  function pxSong(sh, x) {
    var id = pxKey(x && x.ratingKey);
    if (!id || (x.type && x.type !== "track")) return null;
    var r = { k: key(sh, id), s: "sv", sh: sh, ii: id, t: str(x.title) || "?", a: str(x.originalTitle || x.grandparentTitle) };
    if (str(x.parentTitle)) r.al = str(x.parentTitle);
    if (+x.duration > 0) r.d = Math.round(+x.duration / 1000);
    if (pxKey(x.parentRatingKey)) r.ai = pxKey(x.parentRatingKey);
    if (pxKey(x.grandparentRatingKey)) r.ri = pxKey(x.grandparentRatingKey);
    var th = pxThumb(x.parentThumb) || pxThumb(x.thumb);
    if (th) r.ca = th;
    var o = C.normRef(r);
    if (o && +x.index > 0) o.n = +x.index;
    return o;
  }
  function pxAlbum(x) {
    var id = pxKey(x && x.ratingKey);
    if (!id || (x.type && x.type !== "album")) return null;
    return { id: id, n: str(x.title) || "?", a: str(x.parentTitle), ri: pxKey(x.parentRatingKey), ca: pxThumb(x.thumb), y: +x.year || 0, c: +x.leafCount || 0 };
  }
  function pxArtist(x) {
    var id = pxKey(x && x.ratingKey);
    return id && (!x.type || x.type === "artist") ? { id: id, n: str(x.title) || "?", ca: pxThumb(x.thumb), c: +x.childCount || 0 } : null;
  }
  function pxPage(j, start, map) {
    var l = pxMeta(j).map(map).filter(Boolean), tot = +(j && j.MediaContainer && j.MediaContainer.totalSize);
    return { list: l, more: tot > start + l.length };
  }
  // plex.tv: a PIN to sign in with, then the person's servers.
  function plexPin() {
    return json(PLEX_TV + "pins?" + pxQs({ strong: "true" }), { method: "POST", headers: pxHead() }).then(function (j) {
      if (!j || !(+j.id > 0) || typeof j.code !== "string" || !/^[A-Za-z0-9]{4,64}$/.test(j.code)) throw new SvError("format");
      return { id: String(j.id), code: j.code,
        url: "https://app.plex.tv/auth#?" + qs({ clientID: pxId(), code: j.code, "context[device][product]": CLIENT }) };
    });
  }
  // "" while the person has not signed in yet.
  function plexPinToken(pin) {
    return json(PLEX_TV + "pins/" + enc(pin.id) + "?" + pxQs({ code: pin.code }), { headers: pxHead() }).then(function (j) {
      return j && typeof j.authToken === "string" && /^[A-Za-z0-9_-]{8,200}$/.test(j.authToken) ? j.authToken : "";
    });
  }
  // The account's Plex servers, each with its https addresses: on the
  // same network first, then from outside, then Plex's relay.
  function plexParseResources(list) {
    return arr(list).filter(function (r) { return r && /(^|,)server(,|$)/.test(String(r.provides || "")) && typeof r.accessToken === "string"; }).map(function (r) {
      var cs = arr(r.connections).filter(function (c) { return c && https(c.uri); });
      cs.sort(function (a, b) { return (a.relay ? 2 : a.local ? 0 : 1) - (b.relay ? 2 : b.local ? 0 : 1); });
      return { n: str(r.name, 60) || "Plex", mid: idStr(r.clientIdentifier, 100), tok: r.accessToken, owned: !!r.owned, uris: cs.map(function (c) { return c.uri.replace(/\/+$/, ""); }).slice(0, 8) };
    }).filter(function (r) { return r.uris.length && /^[A-Za-z0-9_-]{8,200}$/.test(r.tok); });
  }
  function plexServers(userTok) {
    return json(PLEX_TV + "resources?" + pxQs({ includeHttps: 1, includeRelay: 1, "X-Plex-Token": userTok }), { headers: pxHead() }).then(plexParseResources);
  }
  // The first address of a server that answers (5 s each).
  function plexReach(s) {
    var i = 0;
    var next = function () {
      var u = s.uris[i++];
      if (!u) return Promise.reject(new SvError("net"));
      return json(u + "/identity?" + pxQs({ "X-Plex-Token": s.tok }), { headers: pxHead(), timeout: 5000 }).then(function () { return u; }, next);
    };
    return next();
  }
  function pxSections(j) {
    return arr(j && j.MediaContainer && j.MediaContainer.Directory).filter(function (d) { return d && d.type === "artist" && PX_SEC.test(String(d.key)); })
      .map(function (d) { return String(d.key); });
  }

  // ---------- 6. WebDAV ----------
  var PROPFIND = '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:resourcetype/>' +
    "<d:getcontentlength/><d:getcontenttype/><d:getlastmodified/></d:prop></d:propfind>";
  function xmlText(s) {
    return String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, function (m, e) {
      var l = e.toLowerCase();
      if (l === "lt") return "<"; if (l === "gt") return ">"; if (l === "quot") return '"'; if (l === "apos") return "'"; if (l === "amp") return "&";
      var n = l[1] === "x" ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10);
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }).trim();
  }
  // The first <prefix:name>…</prefix:name> inside s, any prefix.
  function tag(s, name) {
    var m = new RegExp("<(?:[A-Za-z0-9_-]+:)?" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[A-Za-z0-9_-]+:)?" + name + ">", "i").exec(s);
    return m ? m[1] : "";
  }
  function hasTag(s, name) { return new RegExp("<(?:[A-Za-z0-9_-]+:)?" + name + "[\\s/>]", "i").test(s); }
  function pathOf(u) { var m = /^https?:\/\/[^/]+(\/[^?#]*)?/i.exec(u); return (m && m[1]) || "/"; }
  function decPath(p) { try { return decodeURIComponent(p); } catch (e) { return p; } }
  function encPath(p) { return String(p).split("/").map(function (x) { return enc(x); }).join("/"); }
  // A 207 Multi-Status answer → the folders and files in dir.
  function davParse(xml, base, dir) {
    var rootPath = decPath(pathOf(base + "/")).replace(/\/+$/, "");
    var here = normDir(dir);
    var dirs = [], files = [];
    String(xml || "").split(/<(?:[A-Za-z0-9_-]+:)?response[\s>]/i).slice(1).forEach(function (blk) {
      var href = xmlText(tag(blk, "href"));
      if (!href) return;
      var p = decPath(pathOf(/^https?:/i.test(href) ? href : "https://x" + (href[0] === "/" ? "" : "/") + href));
      if (p.indexOf(rootPath) !== 0) return;
      var rel = normDir(p.slice(rootPath.length));
      if (rel === here) return;                          // the folder itself
      var name = xmlText(tag(blk, "displayname")) || rel.split("/").pop();
      if (hasTag(tag(blk, "resourcetype"), "collection")) dirs.push({ p: rel, n: name });
      else files.push({ p: rel, n: name, sz: +xmlText(tag(blk, "getcontentlength")) || 0, ty: xmlText(tag(blk, "getcontenttype")).toLowerCase() });
    });
    var coll = C.collator ? C.collator("en") : null;
    var byName = function (a, b) { return coll ? coll.compare(a.n, b.n) : (a.n < b.n ? -1 : a.n > b.n ? 1 : 0); };
    return { dirs: dirs.sort(byName), files: files.sort(byName) };
  }
  function fileSong(sh, p, name) {
    var nm = C.fromName(name || p.split("/").pop());
    var o = C.normRef({ k: key(sh, p), s: "sv", sh: sh, ii: p, t: nm.t || name || "?", a: nm.a || "" });
    if (o && nm.n) o.n = nm.n;
    return o;
  }
  function davFolder(sh, parsed) {
    return { dirs: parsed.dirs, lists: parsed.files.filter(function (f) { return LIST_RE.test(f.n); }),
      songs: parsed.files.filter(function (f) { return !LIST_RE.test(f.n) && (AUDIO_RE.test(f.n) || /^audio\//.test(f.ty)); }).map(function (f) { return fileSong(sh, f.p, f.n); }).filter(Boolean) };
  }

  // ---------- 7. Dropbox (the Files connection) ----------
  // Files keeps its Dropbox login sealed in "oros-files-dbx" (see
  // files/dropbox.js); Music only reads it, and writes it back when
  // it refreshes an expired access token.
  var DBX_TOKEN_URL = "https://api.dropboxapi.com/oauth2/token", DBX_RPC = "https://api.dropboxapi.com/2/";
  function fdb(store, mode, fn) { return idb("oros-files-dbx", ["keys", "creds"], store, mode, fn); }
  var dbxRefreshing = null;
  function dbxToken(force) {
    if (!root.indexedDB || !root.crypto || !root.crypto.subtle) return Promise.reject(new SvError("dropbox"));
    return unseal(fdb, "dropbox").catch(function () { return null; }).then(function (r) {
      if (!r || typeof r.access !== "string" || !r.access) throw new SvError("dropbox");
      if (!force && +r.exp > Date.now()) return r.access;
      if (!r.refresh) throw new SvError("dropbox");
      if (dbxRefreshing) return dbxRefreshing;
      dbxRefreshing = root.fetch(DBX_TOKEN_URL, {
        method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: qs({ grant_type: "refresh_token", refresh_token: r.refresh, client_id: r.key })
      }).then(function (res) {
        if (res.status === 400 || res.status === 401) throw new SvError("dropbox");
        if (!res.ok) throw new SvError("http");
        return res.json();
      }, function () { throw new SvError("net"); }).then(function (j) {
        if (!j || typeof j.access_token !== "string") throw new SvError("dropbox");
        var life = Math.max(60, (+j.expires_in || 14400) - 300);
        var rec = Object.assign({}, r, { access: j.access_token, exp: Date.now() + life * 1000 });
        if (typeof j.refresh_token === "string" && j.refresh_token) rec.refresh = j.refresh_token;
        return seal(fdb, "dropbox", rec).then(function () { return rec.access; });
      });
      var clear = function () { dbxRefreshing = null; };
      dbxRefreshing.then(clear, clear);
      return dbxRefreshing;
    });
  }
  function dbxCall(endpoint, args, retried) {
    return dbxToken(!!retried).then(function (at) {
      return req(DBX_RPC + endpoint, { method: "POST", headers: { Authorization: "Bearer " + at, "Content-Type": "application/json" }, body: JSON.stringify(args), raw: true });
    }).then(function (res) {
      if (res.status === 401 && !retried) return dbxCall(endpoint, args, true);
      if (res.status === 401) throw new SvError("dropbox");
      if (res.status === 409) throw new SvError("notfound");
      if (res.status === 429) throw new SvError("busy");
      if (!res.ok) throw new SvError("http");
      return res.json();
    });
  }
  function dbxParse(sh, entries) {
    var dirs = [], files = [];
    arr(entries).forEach(function (e) {
      if (!e || typeof e.name !== "string") return;
      if (e[".tag"] === "folder") dirs.push({ p: e.path_display || e.path_lower, n: e.name });
      else if (e[".tag"] === "file") files.push({ p: e.path_display || e.path_lower, n: e.name, sz: +e.size || 0, ty: "" });
    });
    return davFolder(sh, { dirs: dirs.sort(function (a, b) { return a.n.localeCompare(b.n); }), files: files.sort(function (a, b) { return a.n.localeCompare(b.n); }) });
  }

  // ---------- 8. Playlist files + music feeds ----------
  function absUrl(u, base) {
    u = String(u || "").trim();
    if (!u) return "";
    if (/^https?:\/\//i.test(u)) return u;
    if (!base) return "";
    try { return new URL(u, base).href; } catch (e) { return ""; }
  }
  function linkRef(e) {
    var u = https(e.u);
    if (!u) return null;
    var r = { k: "ln:" + C.hash(u), s: "ln", u: u, t: str(e.t) || decPath(u.split(/[?#]/)[0].split("/").pop()).replace(/\.[a-z0-9]{2,5}$/i, "") || "?", a: str(e.a) };
    if (str(e.al)) r.al = str(e.al);
    if (+e.d > 0) r.d = Math.round(+e.d);
    if (https(e.art)) r.art = e.art;
    if (https(e.pg)) r.pg = e.pg;
    return C.normRef(r);
  }
  // text of an .m3u/.m3u8/.pls/.xspf → { title, entries: [{ u?, path?, t, a, al, d, art }] }
  function parsePlaylist(text, name, baseUrl) {
    text = String(text || "").replace(/^﻿/, "");
    var out = { title: "", entries: [] };
    var add = function (loc, meta) {
      loc = String(loc || "").trim();
      if (!loc) return;
      var e = Object.assign({ t: "", a: "", al: "", d: 0, art: "" }, meta || {});
      if (/^file:\/\//i.test(loc)) e.path = decPath(loc.replace(/^file:\/\/(localhost)?/i, ""));
      else if (/^https?:\/\//i.test(loc) || baseUrl) { var u = absUrl(loc, baseUrl); if (u) e.u = u; else e.path = loc; }
      else e.path = loc.replace(/\\/g, "/");
      if (out.entries.length < 5000) out.entries.push(e);
    };
    var head = text.slice(0, 400).trim();
    if (/<playlist[\s>]/i.test(head) || /\.xspf$/i.test(name || "")) {
      out.title = xmlText(tag(text.split(/<trackList/i)[0], "title"));
      text.split(/<track[\s>]/i).slice(1).forEach(function (blk) {
        blk = blk.split(/<\/track>/i)[0];
        add(xmlText(tag(blk, "location")), { t: xmlText(tag(blk, "title")), a: xmlText(tag(blk, "creator")), al: xmlText(tag(blk, "album")),
          d: (+xmlText(tag(blk, "duration")) || 0) / 1000, art: xmlText(tag(blk, "image")) });
      });
      return out;
    }
    if (/^\[playlist\]/i.test(head) || /\.pls$/i.test(name || "")) {
      var f = {}, ti = {}, le = {};
      text.split(/\r?\n/).forEach(function (line) {
        var m = /^\s*(File|Title|Length)(\d+)\s*=\s*(.*)$/i.exec(line);
        if (!m) return;
        var kk = m[1].toLowerCase();
        (kk === "file" ? f : kk === "title" ? ti : le)[+m[2]] = m[3].trim();
      });
      Object.keys(f).map(Number).sort(function (a, b) { return a - b; }).forEach(function (i) {
        add(f[i], { t: ti[i] || "", d: +le[i] > 0 ? +le[i] : 0 });
      });
      return out;
    }
    var meta = null;
    text.split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (!line) return;
      var m = /^#EXTINF:\s*(-?\d+(?:\.\d+)?)?[^,]*,(.*)$/i.exec(line);
      if (m) {
        var d = +m[1] > 0 ? +m[1] : 0, ta = m[2].trim(), parts = ta.split(/\s+[-–—]\s+/);
        meta = parts.length >= 2 ? { a: parts[0], t: parts.slice(1).join(" - "), d: d } : { t: ta, d: d };
        return;
      }
      var pm = /^#PLAYLIST:\s*(.+)$/i.exec(line);
      if (pm) { out.title = pm[1].trim(); return; }
      var am = /^#EXTALB:\s*(.+)$/i.exec(line);
      if (am) { meta = Object.assign(meta || {}, { al: am[1].trim() }); return; }
      if (line[0] === "#") return;
      add(line, meta);
      meta = null;
    });
    return out;
  }
  // A feed parsed by ../feeds/core.js (parseFeed) → its songs.
  function feedSongs(feed) {
    if (!feed || !Array.isArray(feed.items)) return [];
    return feed.items.map(function (it) {
      if (!it || !it.enc || !/^audio\//.test(it.enc.type || "audio/")) return null;
      return linkRef({ u: it.enc.url, t: it.title, a: it.author || feed.title, al: it.author ? feed.title : "", art: it.img || feed.icon, pg: it.link });
    }).filter(Boolean);
  }

  // ---------- 8b. Home network (DLNA) and audio CDs through orOS Bridge (MU-DLNA, MU-CD, 2026-12-05) ----------
  // orOS Bridge (koulaxizis/oros-bridge 0.12.0+, DESIGN decisions 20-21)
  // finds the media servers of the home network (UPnP/DLNA: a NAS,
  // a router, Windows Media Player sharing, Kodi, Plex DLNA…) and the
  // computer's CD drives, and hands the bytes over its own WebSocket
  // on 127.0.0.1: the page never talks to a home address itself (no
  // mixed content, nothing reaches the internet). Songs play from
  // memory. A DLNA song is { ii: "<folder object id>|<16-hex key>" };
  // after a bridge restart the folder is listed again to find it. A CD
  // track is { ii: "<drive id>|<track>|<MusicBrainz disc id>" } and
  // plays only while that disc is in. Same pairing as Studio, Scan PDF
  // and Cast ("oros-studio-bridge").
  var BR_PORT = 47621, BR_TOKEN = "oros-studio-bridge", BR_CHUNK = 4194304, BR_MAX = 600 * 1048576;
  var BR_KEY_RE = /^[0-9a-f]{16}$/, UPNP_RE = /^upnp:[\x21-\x7e]{1,250}$/, CD_RE = /^cd:[\x20-\x7e]{1,250}$/;
  var BR_PAGE = "https://useoros.online/download/";
  // "ORF1" | u32 offset | u32 length | bytes → { offset, data } or null
  function brBlock(buf) {
    if (!buf || buf.byteLength < 12) return null;
    var u8 = new Uint8Array(buf);
    if (u8[0] !== 79 || u8[1] !== 82 || u8[2] !== 70 || u8[3] !== 49) return null;
    var dv = new DataView(buf), n = dv.getUint32(8, true);
    if (u8.length !== 12 + n) return null;
    return { offset: dv.getUint32(4, true), data: u8.subarray(12) };
  }
  // One connection per window; commands go one at a time, so a block
  // always belongs to the answer that follows it.
  var brState = { ws: null, hello: null, authed: false, next: 1, waits: {}, block: null, chain: null };
  function brToken() { try { return root.localStorage.getItem(BR_TOKEN) || ""; } catch (e) { return ""; } }
  function brKeep(t) { try { if (t) root.localStorage.setItem(BR_TOKEN, t); else root.localStorage.removeItem(BR_TOKEN); } catch (e) {} }
  function brDrop() {
    var w = brState.waits;
    brState.ws = null; brState.hello = null; brState.authed = false; brState.waits = {};
    Object.keys(w).forEach(function (k) { w[k].rej(new SvError("nobridge")); });
  }
  function brSend(o, ms) {
    var s = brState.ws;
    if (!s || s.readyState !== 1) return Promise.reject(new SvError("nobridge"));
    var id = brState.next++;
    return new Promise(function (res, rej) {
      var tm = setTimeout(function () { if (brState.waits[id]) { delete brState.waits[id]; rej(new SvError("timeout")); } }, ms || 15000);
      brState.waits[id] = { res: function (j) { clearTimeout(tm); res(j); }, rej: function (e) { clearTimeout(tm); rej(e); } };
      brState.block = null;
      s.send(JSON.stringify(Object.assign({ id: id }, o)));
    });
  }
  function brMessage(m) {
    if (typeof m.data !== "string") { brState.block = m.data; return; }
    var j;
    try { j = JSON.parse(m.data); } catch (e) { return; }
    if (!j || typeof j !== "object") return;
    if (j.event === "hello") { brState.hello = j; return; }
    var w = brState.waits[j.id];
    if (!w) return;
    delete brState.waits[j.id];
    if (j.ok) { j.block = brState.block; brState.block = null; w.res(j); }
    else w.rej(new SvError(typeof j.code === "string" && /^[a-z]{2,20}$/.test(j.code) ? j.code : "bridge"));
  }
  // need "media" | "cd" → "ok" | "pair"; rejects "nobridge" / "oldbridge"
  function brConnect(need) {
    var go = brState.ws && brState.ws.readyState === 1 ? Promise.resolve() : new Promise(function (res, rej) {
      var sk, done = false;
      if (typeof root.WebSocket !== "function") { rej(new SvError("nobridge")); return; }
      try { sk = new root.WebSocket("ws://127.0.0.1:" + BR_PORT + "/"); } catch (e) { rej(new SvError("nobridge")); return; }
      sk.binaryType = "arraybuffer";
      var tm = setTimeout(function () { if (!done) { done = true; try { sk.close(); } catch (e) {} rej(new SvError("nobridge")); } }, 2500);
      sk.onopen = function () { brState.ws = sk; };
      sk.onmessage = function (m) { brMessage(m); if (!done && brState.hello) { done = true; clearTimeout(tm); res(); } };
      sk.onerror = function () { if (!done) { done = true; clearTimeout(tm); rej(new SvError("nobridge")); } };
      sk.onclose = function () { if (brState.ws === sk) brDrop(); if (!done) { done = true; clearTimeout(tm); rej(new SvError("nobridge")); } };
    });
    return go.then(function () {
      if (!brState.hello || brState.hello[need === "cd" ? "cd" : "media"] !== true) throw new SvError("oldbridge");
      if (brState.authed) return "ok";
      var tk = brToken();
      if (!tk) return "pair";
      return brSend({ op: "auth", token: tk }, 5000).then(function () { brState.authed = true; return "ok"; }, function () { brKeep(""); return "pair"; });
    });
  }
  // A command once paired, queued behind the one before it.
  function brCall(need, o, ms) {
    var run = function () {
      return brConnect(need).then(function (st) { if (st !== "ok") throw new SvError("pair"); return brSend(o, ms); });
    };
    var p = (brState.chain || Promise.resolve()).then(run, run);
    brState.chain = p.then(null, function () {});
    return p;
  }
  var bridge = {
    PAGE: BR_PAGE,
    connect: brConnect,
    pair: function (need) { return brConnect(need).then(function () { return brSend({ op: "pair" }, 5000); }); },
    sendCode: function (code) {
      return brSend({ op: "pair", code: String(code || "").replace(/\D/g, "").slice(0, 6) }, 5000).then(function (j) {
        if (typeof j.token !== "string" || !j.token) throw new SvError("pair");
        brKeep(j.token); brState.authed = true;
      });
    },
    // → [{ id, name, sub }]
    mediaServers: function (full) {
      return brCall("media", { op: "mediaServers", full: !!full }, 20000).then(function (j) { return dlServers(j.servers); });
    },
    cdDrives: function () { return brCall("cd", { op: "cdDrives" }, 15000).then(function (j) { return cdDrives(j.drives); }); }
  };
  function dlServers(list) {
    var out = [], seen = {};
    arr(list).slice(0, 64).forEach(function (s) {
      if (!s || typeof s.id !== "string" || !UPNP_RE.test(s.id) || seen[s.id]) return;
      seen[s.id] = 1;
      var sub = [str(s.vendor, 60), str(s.model, 60)].filter(Boolean).join(" ");
      out.push({ id: s.id, name: str(s.name, 60) || sub || "DLNA", sub: sub });
    });
    return out;
  }
  function cdDrives(list) {
    return arr(list).slice(0, 16).filter(function (d) { return d && typeof d.id === "string" && CD_RE.test(d.id); })
      .map(function (d) { return { id: d.id, name: str(d.name, 80) || d.id.slice(3), disc: d.disc === true }; });
  }
  // A whole file from the bridge, in blocks. op: "mediaRead" | "cdRead"
  function brReadAll(need, o) {
    var parts = [], off = 0, size = -1;
    function step() {
      return brCall(need, Object.assign({}, o, { offset: off, length: BR_CHUNK }), 60000).then(function (j) {
        var b = brBlock(j.block);
        if (!b || b.offset !== off) throw new SvError("format");
        size = +j.size;
        if (!(size >= 0) || size > BR_MAX) throw new SvError("toolarge");
        parts.push(b.data.slice());
        off += b.data.length;
        if (off >= size || !b.data.length) return parts;
        return step();
      });
    }
    return step();
  }

  // DLNA folders: a song's ii is "<folder>|<key>".
  function dlSong(sh, folder, s) {
    var k = s && typeof s.key === "string" && BR_KEY_RE.test(s.key) ? s.key : "";
    var f = idStr(folder, 400);
    if (!k || !f) return null;
    var ii = f + "|" + k;
    var r = { k: key(sh, ii), s: "sv", sh: sh, ii: ii, t: str(s.title) || "?", a: str(s.artist) };
    if (str(s.album)) r.al = str(s.album);
    if (+s.duration > 0) r.d = Math.round(+s.duration);
    var o = C.normRef(r);
    if (o && +s.track > 0 && +s.track < 1000) o.n = Math.round(+s.track);
    return o;
  }
  function dlFolder(sh, folder, pages) {
    var dirs = [], songs = [], seen = {};
    pages.forEach(function (j) {
      arr(j && j.folders).forEach(function (f) {
        var id = idStr(f && f.id, 400);
        if (!id || seen["d" + id]) return;
        seen["d" + id] = 1;
        dirs.push({ p: id, n: str(f.name, 120) || "?", c: +f.count > 0 ? Math.round(+f.count) : 0 });
      });
      arr(j && j.songs).forEach(function (s) { var o = dlSong(sh, folder, s); if (o && !seen["s" + o.ii]) { seen["s" + o.ii] = 1; songs.push(o); } });
    });
    return { dirs: dirs, lists: [], songs: songs };
  }
  function dlSplit(ii) {
    var i = String(ii || "").lastIndexOf("|");
    var k = i > 0 ? ii.slice(i + 1) : "";
    return BR_KEY_RE.test(k) ? { folder: ii.slice(0, i), key: k } : null;
  }
  function dlBrowse(srv, folder) {
    var pages = [], start = 0;
    function step() {
      return brCall("media", { op: "mediaBrowse", server: srv.ud, object: folder, start: start, count: 500 }, 30000).then(function (j) {
        pages.push(j);
        var got = arr(j.folders).length + arr(j.songs).length;
        start += got;
        if (got && start < +j.total && start < 3000) return step();
        return pages;
      });
    }
    return step();
  }

  // Audio CDs. The MusicBrainz disc id (SHA-1 of the table of
  // contents): https://musicbrainz.org/doc/Disc_ID_Calculation
  function cdAudio(toc) {
    var tr = arr(toc && toc.tracks).filter(function (t) { return t && +t.n >= 1 && +t.n <= 99 && t.audio === true && +t.sectors > 0; });
    tr.sort(function (a, b) { return a.n - b.n; });
    return tr;
  }
  function cdTocString(toc) {
    var tr = cdAudio(toc);
    if (!tr.length) return null;
    var all = arr(toc.tracks), last = tr[tr.length - 1];
    var after = all.filter(function (t) { return t && +t.n === +last.n + 1; })[0];
    // An enhanced CD: the audio session ends 11400 sectors before the data track.
    var lead = after && after.audio !== true ? +after.start - 11400 : +toc.leadout;
    if (!(lead > +last.start)) lead = +last.start + +last.sectors;
    return { first: +tr[0].n, last: +last.n, lead: lead + 150, offs: tr.map(function (t) { return { n: +t.n, o: +t.start + 150 }; }) };
  }
  function hex2(n, w) { var s = (n >>> 0).toString(16).toUpperCase(); while (s.length < w) s = "0" + s; return s; }
  function sha1(bytes) {
    var h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
    var l = bytes.length, n = ((l + 8) >> 6) + 1, wds = new Array(n * 16).fill(0), i;
    for (i = 0; i < l; i++) wds[i >> 2] |= bytes[i] << (24 - (i % 4) * 8);
    wds[i >> 2] |= 0x80 << (24 - (i % 4) * 8);
    wds[n * 16 - 1] = l * 8;
    var w = new Array(80);
    for (var b = 0; b < wds.length; b += 16) {
      var a = h0, bb = h1, c = h2, d = h3, e = h4;
      for (i = 0; i < 80; i++) {
        w[i] = i < 16 ? wds[b + i] | 0 : (function (x) { return (x << 1) | (x >>> 31); })(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]);
        var f = i < 20 ? (bb & c) | (~bb & d) : i < 40 ? bb ^ c ^ d : i < 60 ? (bb & c) | (bb & d) | (c & d) : bb ^ c ^ d;
        var k = i < 20 ? 0x5A827999 : i < 40 ? 0x6ED9EBA1 : i < 60 ? 0x8F1BBCDC : 0xCA62C1D6;
        var t = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) | 0;
        e = d; d = c; c = (bb << 30) | (bb >>> 2); bb = a; a = t;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + bb) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
    }
    var out = [];
    [h0, h1, h2, h3, h4].forEach(function (h) { out.push((h >>> 24) & 255, (h >>> 16) & 255, (h >>> 8) & 255, h & 255); });
    return out;
  }
  function discId(toc) {
    var t = cdTocString(toc);
    if (!t) return "";
    var s = hex2(t.first, 2) + hex2(t.last, 2) + hex2(t.lead, 8), offs = {};
    t.offs.forEach(function (x) { offs[x.n] = x.o; });
    for (var i = 1; i <= 99; i++) s += hex2(offs[i] || 0, 8);
    var d = sha1(utf8Bytes(s)), bin = "";
    for (var j = 0; j < d.length; j++) bin += String.fromCharCode(d[j]);
    var b = typeof root.btoa === "function" ? root.btoa(bin) : Buffer.from(bin, "binary").toString("base64");
    return b.replace(/\+/g, ".").replace(/\//g, "_").replace(/=/g, "-");
  }
  // The MusicBrainz lookup address (the toc finds near matches too).
  function cdLookupUrl(toc) {
    var id = discId(toc), t = cdTocString(toc);
    if (!id) return "";
    var tocQ = [t.first, t.last, t.lead].concat(t.offs.map(function (x) { return x.o; })).join("+");
    return "https://musicbrainz.org/ws/2/discid/" + enc(id) + "?inc=recordings+artist-credits&cdstubs=no&fmt=json&toc=" + tocQ;
  }
  function credit(ac) { return arr(ac).map(function (c) { return str(c && c.name, 120) + (c && typeof c.joinphrase === "string" ? c.joinphrase : ""); }).join("").trim(); }
  // MusicBrainz answer → { album, artist, year, titles: { n: { t, a } } } or null
  function cdParse(j, id) {
    var rel = arr(j && j.releases)[0];
    if (!rel) return null;
    var media = arr(rel.media), m = media.filter(function (x) { return arr(x && x.discs).some(function (d) { return d && d.id === id; }); })[0] || media[0];
    var out = { album: str(rel.title, 200), artist: credit(rel["artist-credit"]), year: 0, titles: {} };
    var y = /^(\d{4})/.exec(String(rel.date || ""));
    if (y) out.year = +y[1];
    arr(m && m.tracks).forEach(function (t) {
      var n = +t.position || +t.number;
      if (n >= 1 && n <= 99) out.titles[n] = { t: str(t.title || (t.recording && t.recording.title), 200), a: credit(t["artist-credit"]) || out.artist };
    });
    return out;
  }
  function cdSong(sh, drive, id, n, meta, secs) {
    var ii = drive + "|" + n + "|" + id, m = meta && meta.titles[n];
    var r = { k: key(sh, ii), s: "sv", sh: sh, ii: ii, t: (m && m.t) || "CD " + (n < 10 ? "0" : "") + n, a: (m && m.a) || (meta && meta.artist) || "" };
    if (meta && meta.album) r.al = meta.album;
    if (secs > 0) r.d = Math.round(secs);
    var o = C.normRef(r);
    if (o) o.n = n;
    return o;
  }
  function cdSplit(ii) {
    var m = /^(cd:[\x20-\x7e]{1,250})\|(\d{1,2})\|([A-Za-z0-9._-]{28})$/.exec(String(ii || ""));
    return m ? { drive: m[1], n: +m[2], id: m[3] } : null;
  }
  var cdMeta = {};
  function cdDisc(sh, drive) {
    return brCall("cd", { op: "cdToc", drive: drive }, 30000).then(function (toc) {
      var id = discId(toc), u = cdLookupUrl(toc);
      if (!id) throw new SvError("nodisc");
      var look = cdMeta[id] ? Promise.resolve(cdMeta[id]) : json(u, { headers: { Accept: "application/json" } }).then(function (j) {
        var r = cdParse(j, id);
        if (r) cdMeta[id] = r;
        return r;
      }, function () { return null; });
      return look.then(function (meta) {
        var songs = cdAudio(toc).map(function (t) { return cdSong(sh, drive, id, +t.n, meta, +t.seconds || +t.sectors / 75); }).filter(Boolean);
        return { dirs: [], lists: [], songs: songs, cd: { drive: drive, id: id, album: (meta && meta.album) || "", artist: (meta && meta.artist) || "", year: (meta && meta.year) || 0 } };
      });
    });
  }
  // 16-bit stereo 44.1 kHz PCM → a WAV file, with RIFF INFO tags (UTF-8).
  function wavHead(bytes, tags) {
    var info = [];
    [["INAM", tags && tags.t], ["IART", tags && tags.a], ["IPRD", tags && tags.al], ["ITRK", tags && tags.n ? String(tags.n) : ""],
      ["ICRD", tags && tags.y ? String(tags.y) : ""]].forEach(function (p) {
      var v = p[1] ? utf8Bytes(String(p[1]).slice(0, 200)) : null;
      if (v && v.length) info.push({ id: p[0], v: v });
    });
    var infoLen = info.length ? 4 + info.reduce(function (s, x) { var l = x.v.length + 1; return s + 8 + l + (l & 1); }, 0) : 0;
    var head = new Uint8Array(12 + 24 + (infoLen ? 8 + infoLen : 0) + 8), dv = new DataView(head.buffer), o = 0;
    function tag(s) { for (var i = 0; i < 4; i++) head[o++] = s.charCodeAt(i); }
    function u32(v) { dv.setUint32(o, v, true); o += 4; }
    function u16(v) { dv.setUint16(o, v, true); o += 2; }
    tag("RIFF"); u32(head.length - 8 + bytes); tag("WAVE");
    tag("fmt "); u32(16); u16(1); u16(2); u32(44100); u32(44100 * 4); u16(4); u16(16);
    if (infoLen) {
      tag("LIST"); u32(infoLen); tag("INFO");
      info.forEach(function (x) {
        var l = x.v.length + 1;
        tag(x.id); u32(l); head.set(x.v, o); o += l + (l & 1);
      });
    }
    tag("data"); u32(bytes);
    return head;
  }
  function cdWav(sh, ii, tags) {
    var c = cdSplit(ii);
    if (!c) return Promise.reject(new SvError("notfound"));
    return brCall("cd", { op: "cdToc", drive: c.drive }, 30000).then(function (toc) {
      if (discId(toc) !== c.id) throw new SvError("otherdisc");
      return brReadAll("cd", { op: "cdRead", drive: c.drive, track: c.n });
    }).then(function (parts) {
      var n = parts.reduce(function (s, p) { return s + p.length; }, 0);
      return new root.Blob([wavHead(n, tags)].concat(parts), { type: "audio/wav" });
    });
  }

  // ---------- 9. Network + drivers ----------
  function req(url, o) {
    o = o || {};
    if (root.navigator && root.navigator.onLine === false) return Promise.reject(new SvError("offline"));
    if (typeof root.fetch !== "function") return Promise.reject(new SvError("net"));
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var tm = ctl ? setTimeout(function () { ctl.abort(); }, o.timeout || 20000) : 0;
    return root.fetch(url, { method: o.method || "GET", headers: o.headers || {}, body: o.body, mode: "cors", credentials: "omit",
      referrerPolicy: "no-referrer", cache: "no-store", signal: ctl ? ctl.signal : undefined }).then(function (r) {
      clearTimeout(tm);
      if (o.raw) return r;
      if (r.status === 401 || r.status === 403) throw new SvError("auth");
      if (r.status === 404) throw new SvError("notfound");
      if (r.status === 429) throw new SvError("busy");
      if (!r.ok) throw new SvError("http");
      return r;
    }, function (e) { clearTimeout(tm); throw new SvError(e && e.name === "AbortError" ? "timeout" : "net"); });
  }
  function json(url, o) {
    return req(url, o).then(function (r) { return r.json().then(null, function () { throw new SvError("format"); }); });
  }
  function jfHead(sec) { return { Authorization: jfAuthHeader(deviceId(), sec && sec.tok), Accept: "application/json" }; }
  function fwHead(sec) { return sec && sec.tok ? { Authorization: "Bearer " + sec.tok, Accept: "application/json" } : { Accept: "application/json" }; }
  function davHead(sec) { return sec && sec.au ? { Authorization: "Basic " + sec.au } : {}; }
  function davUrl(srv, p) { return srv.b + encPath(p === "/" ? "/" : p); }

  var DRV = {
    subsonic: {
      connect: function (srv, f) {
        var tok = ssToken(f.pw, randHex(6));
        var ping = function (sec) { return json(ssUrl(srv, sec, "ping")).then(function (j) { ssCheck(j); return sec; }); };
        return ping(tok).then(null, function (e) {
          if (e && e.code === "token") return ping({ p: "enc:" + hex(utf8Bytes(f.pw)) });
          throw e;
        });
      },
      albums: function (srv, sec, page) { return json(ssUrl(srv, sec, "getAlbumList2", { type: "newest", size: PAGE, offset: (page - 1) * PAGE })).then(ssParseAlbums); },
      album: function (srv, sec, id) { return json(ssUrl(srv, sec, "getAlbum", { id: id })).then(function (j) { return ssParseAlbum(j, srv.id); }); },
      artists: function (srv, sec) { return json(ssUrl(srv, sec, "getArtists")).then(ssParseArtists); },
      artist: function (srv, sec, id) { return json(ssUrl(srv, sec, "getArtist", { id: id })).then(ssParseArtist); },
      playlists: function (srv, sec) { return json(ssUrl(srv, sec, "getPlaylists")).then(ssParsePlaylists); },
      playlist: function (srv, sec, id) { return json(ssUrl(srv, sec, "getPlaylist", { id: id })).then(function (j) { return ssParsePlaylist(j, srv.id); }); },
      search: function (srv, sec, q) { return json(ssUrl(srv, sec, "search3", { query: q, songCount: 30, albumCount: 20, artistCount: 20 })).then(function (j) { return ssParseSearch(j, srv.id); }); },
      random: function (srv, sec) { return json(ssUrl(srv, sec, "getRandomSongs", { size: 50 })).then(function (j) { return ssParseSongs(j, srv.id); }); },
      source: function (srv, sec, item) { return Promise.resolve(ssUrl(srv, sec, "stream", { id: item.ii })); },
      cover: function (srv, sec, ca) { return ssUrl(srv, sec, "getCoverArt", { id: ca, size: 300 }); }
    },
    jellyfin: {
      connect: function (srv, f) {
        return json(jfUrl(srv, "/Users/AuthenticateByName"), { method: "POST", headers: Object.assign(jfHead(null), { "Content-Type": "application/json" }),
          body: JSON.stringify({ Username: f.us, Pw: f.pw }) }).then(function (j) {
          if (!j || typeof j.AccessToken !== "string" || !j.User || !idStr(j.User.Id, 64)) throw new SvError("auth");
          srv.uid = j.User.Id;
          return { tok: j.AccessToken };
        });
      },
      albums: function (srv, sec, page) {
        var start = (page - 1) * PAGE;
        return json(jfUrl(srv, "/Items", { UserId: srv.uid, IncludeItemTypes: "MusicAlbum", Recursive: "true", SortBy: "DateCreated,SortName",
          SortOrder: "Descending", Fields: JF_FIELDS, Limit: PAGE, StartIndex: start }), { headers: jfHead(sec) })
          .then(function (j) { var l = jfItems(j).map(jfAlbum).filter(Boolean); return { list: l, more: jfMore(j, start, l.length) }; });
      },
      album: function (srv, sec, id) {
        return Promise.all([
          json(jfUrl(srv, "/Items", { UserId: srv.uid, Ids: id, Fields: JF_FIELDS }), { headers: jfHead(sec) }),
          json(jfUrl(srv, "/Items", { UserId: srv.uid, ParentId: id, IncludeItemTypes: "Audio", Recursive: "true", SortBy: "ParentIndexNumber,IndexNumber,SortName", Fields: JF_FIELDS }), { headers: jfHead(sec) })
        ]).then(function (r) { return { album: jfAlbum(jfItems(r[0])[0]), tracks: jfItems(r[1]).map(function (it) { return jfSong(srv.id, it); }).filter(Boolean) }; });
      },
      artists: function (srv, sec, page) {
        var start = (page - 1) * 100;
        return json(jfUrl(srv, "/Artists/AlbumArtists", { UserId: srv.uid, SortBy: "SortName", Limit: 100, StartIndex: start }), { headers: jfHead(sec) })
          .then(function (j) { var l = jfItems(j).map(jfArtist).filter(Boolean); return { list: l, more: jfMore(j, start, l.length) }; });
      },
      artist: function (srv, sec, id) {
        return json(jfUrl(srv, "/Items", { UserId: srv.uid, AlbumArtistIds: id, IncludeItemTypes: "MusicAlbum", Recursive: "true", SortBy: "ProductionYear,SortName",
          SortOrder: "Descending", Fields: JF_FIELDS }), { headers: jfHead(sec) }).then(function (j) { return { artist: null, albums: jfItems(j).map(jfAlbum).filter(Boolean), tracks: [] }; });
      },
      playlists: function (srv, sec) {
        return json(jfUrl(srv, "/Items", { UserId: srv.uid, IncludeItemTypes: "Playlist", Recursive: "true", SortBy: "SortName", Fields: "ChildCount" }), { headers: jfHead(sec) })
          .then(function (j) {
            return { list: jfItems(j).filter(function (it) { return !it.MediaType || it.MediaType === "Audio"; }).map(function (it) {
              return idStr(it.Id, 64) ? { id: it.Id, n: str(it.Name) || "?", c: +it.ChildCount || 0, ca: it.ImageTags && it.ImageTags.Primary ? it.Id : "" } : null;
            }).filter(Boolean), more: false };
          });
      },
      playlist: function (srv, sec, id) {
        return json(jfUrl(srv, "/Playlists/" + enc(id) + "/Items", { UserId: srv.uid, Fields: JF_FIELDS }), { headers: jfHead(sec) })
          .then(function (j) { return { pl: { id: id, n: "" }, tracks: jfItems(j).map(function (it) { return jfSong(srv.id, it); }).filter(Boolean) }; });
      },
      search: function (srv, sec, q) {
        var get = function (type, lim) {
          return json(jfUrl(srv, "/Items", { UserId: srv.uid, searchTerm: q, IncludeItemTypes: type, Recursive: "true", Limit: lim, Fields: JF_FIELDS }), { headers: jfHead(sec) }).then(jfItems);
        };
        return Promise.all([get("Audio", 30), get("MusicAlbum", 20), get("MusicArtist", 20)]).then(function (r) {
          return { songs: r[0].map(function (it) { return jfSong(srv.id, it); }).filter(Boolean), albums: r[1].map(jfAlbum).filter(Boolean), artists: r[2].map(jfArtist).filter(Boolean) };
        });
      },
      random: function (srv, sec) {
        return json(jfUrl(srv, "/Items", { UserId: srv.uid, IncludeItemTypes: "Audio", Recursive: "true", SortBy: "Random", Limit: 50, Fields: JF_FIELDS }), { headers: jfHead(sec) })
          .then(function (j) { return { list: jfItems(j).map(function (it) { return jfSong(srv.id, it); }).filter(Boolean), more: false }; });
      },
      // The audio element cannot send headers: the token goes in the
      // address, to the user's own server only.
      source: function (srv, sec, item) {
        return Promise.resolve(jfUrl(srv, "/Audio/" + enc(item.ii) + "/universal", { UserId: srv.uid, DeviceId: deviceId(), api_key: sec && sec.tok,
          MaxStreamingBitrate: 320000, Container: "mp3,aac,m4a|aac,m4b|aac,flac,ogg,opus,webma,webm|webma,wav", TranscodingContainer: "mp3",
          TranscodingProtocol: "http", AudioCodec: "mp3" }));
      },
      cover: function (srv, sec, ca) { return jfUrl(srv, "/Items/" + enc(ca) + "/Images/Primary", { fillWidth: 300, fillHeight: 300, quality: 90 }); }
    },
    funkwhale: {
      connect: function (srv, f) {
        var sec = f.tok ? { tok: String(f.tok).trim() } : {};
        return json(fwUrl(srv, "albums/", { page_size: 1 }), { headers: fwHead(sec) }).then(function (j) {
          if (!j || !Array.isArray(j.results)) throw new SvError("format");
          return sec;
        });
      },
      albums: function (srv, sec, page) { return json(fwUrl(srv, "albums/", { ordering: "-creation_date", playable: "true", page: page, page_size: PAGE }), { headers: fwHead(sec) }).then(function (j) { return fwPage(j, fwAlbum); }); },
      album: function (srv, sec, id) {
        return Promise.all([
          json(fwUrl(srv, "albums/" + enc(id) + "/"), { headers: fwHead(sec) }),
          json(fwUrl(srv, "tracks/", { album: id, ordering: "disc_number,position", playable: "true", page_size: 100 }), { headers: fwHead(sec) })
        ]).then(function (r) { return { album: fwAlbum(r[0]), tracks: arr(r[1] && r[1].results).map(function (x) { return fwSong(srv.id, x); }).filter(Boolean) }; });
      },
      artists: function (srv, sec, page) { return json(fwUrl(srv, "artists/", { ordering: "name", has_albums: "true", playable: "true", page: page, page_size: 50 }), { headers: fwHead(sec) }).then(function (j) { return fwPage(j, fwArtist); }); },
      artist: function (srv, sec, id) {
        return Promise.all([
          json(fwUrl(srv, "artists/" + enc(id) + "/"), { headers: fwHead(sec) }),
          json(fwUrl(srv, "albums/", { artist: id, ordering: "-release_date", playable: "true", page_size: 50 }), { headers: fwHead(sec) })
        ]).then(function (r) { return { artist: fwArtist(r[0]), albums: fwPage(r[1], fwAlbum).list, tracks: [] }; });
      },
      playlists: function (srv, sec) {
        return json(fwUrl(srv, "playlists/", sec && sec.tok ? { scope: "me", page_size: 50 } : { ordering: "-modification_date", page_size: 30 }), { headers: fwHead(sec) })
          .then(function (j) { return fwPage(j, function (p) { return p && p.id != null ? { id: String(p.id), n: str(p.name) || "?", c: +p.tracks_count || 0, ca: "" } : null; }); });
      },
      playlist: function (srv, sec, id) {
        return json(fwUrl(srv, "playlists/" + enc(id) + "/tracks/", { page_size: 100 }), { headers: fwHead(sec) })
          .then(function (j) { return { pl: { id: id, n: "" }, tracks: arr(j && j.results).map(function (x) { return fwSong(srv.id, x && x.track ? x.track : x); }).filter(Boolean) }; });
      },
      search: function (srv, sec, q) {
        return json(fwUrl(srv, "search", { query: q }), { headers: fwHead(sec) }).then(function (j) {
          return { songs: arr(j && j.tracks).map(function (x) { return fwSong(srv.id, x); }).filter(Boolean),
            albums: arr(j && j.albums).map(fwAlbum).filter(Boolean), artists: arr(j && j.artists).map(fwArtist).filter(Boolean) };
        });
      },
      random: function (srv, sec) { return json(fwUrl(srv, "tracks/", { ordering: "random", playable: "true", page_size: 50 }), { headers: fwHead(sec) }).then(function (j) { return fwPage(j, function (x) { return fwSong(srv.id, x); }); }); },
      source: function (srv, sec, item) { return Promise.resolve(srv.b + "/api/v1/listen/" + enc(item.ii) + "/" + (sec && sec.tok ? "?" + qs({ token: sec.tok }) : "")); },
      cover: function (srv, sec, ca) { return /^https?:\/\//i.test(ca) ? ca : srv.b + ca; }
    },
    plex: {
      // f.tok = the chosen server's access token (from plexServers).
      connect: function (srv, f) {
        var sec = { tok: String(f.tok || "") };
        if (!/^[A-Za-z0-9_-]{8,200}$/.test(sec.tok)) return Promise.reject(new SvError("auth"));
        return json(pxUrl(srv, sec, "/library/sections"), { headers: pxHead() }).then(function (j) {
          var s = pxSections(j);
          if (!s.length) throw new SvError("nomusic");
          srv.sec = s[0];
          return sec;
        });
      },
      albums: function (srv, sec, page) {
        var start = (page - 1) * PAGE;
        return json(pxUrl(srv, sec, "/library/sections/" + srv.sec + "/all", { type: 9, sort: "addedAt:desc", "X-Plex-Container-Start": start, "X-Plex-Container-Size": PAGE }), { headers: pxHead() })
          .then(function (j) { return pxPage(j, start, pxAlbum); });
      },
      album: function (srv, sec, id) {
        return Promise.all([
          json(pxUrl(srv, sec, "/library/metadata/" + enc(id)), { headers: pxHead() }),
          json(pxUrl(srv, sec, "/library/metadata/" + enc(id) + "/children"), { headers: pxHead() })
        ]).then(function (r) { return { album: pxAlbum(pxMeta(r[0])[0]), tracks: pxMeta(r[1]).map(function (x) { return pxSong(srv.id, x); }).filter(Boolean) }; });
      },
      artists: function (srv, sec, page) {
        var start = (page - 1) * 100;
        return json(pxUrl(srv, sec, "/library/sections/" + srv.sec + "/all", { type: 8, sort: "titleSort", "X-Plex-Container-Start": start, "X-Plex-Container-Size": 100 }), { headers: pxHead() })
          .then(function (j) { return pxPage(j, start, pxArtist); });
      },
      artist: function (srv, sec, id) {
        return Promise.all([
          json(pxUrl(srv, sec, "/library/metadata/" + enc(id)), { headers: pxHead() }),
          json(pxUrl(srv, sec, "/library/metadata/" + enc(id) + "/children"), { headers: pxHead() })
        ]).then(function (r) { return { artist: pxArtist(pxMeta(r[0])[0]), albums: pxMeta(r[1]).map(pxAlbum).filter(Boolean), tracks: [] }; });
      },
      playlists: function (srv, sec) {
        return json(pxUrl(srv, sec, "/playlists", { playlistType: "audio" }), { headers: pxHead() }).then(function (j) {
          return { list: pxMeta(j).map(function (p) { var id = pxKey(p && p.ratingKey); return id ? { id: id, n: str(p.title) || "?", c: +p.leafCount || 0, ca: "" } : null; }).filter(Boolean), more: false };
        });
      },
      playlist: function (srv, sec, id) {
        return json(pxUrl(srv, sec, "/playlists/" + enc(id) + "/items"), { headers: pxHead() })
          .then(function (j) { return { pl: { id: id, n: "" }, tracks: pxMeta(j).map(function (x) { return pxSong(srv.id, x); }).filter(Boolean) }; });
      },
      search: function (srv, sec, q) {
        return json(pxUrl(srv, sec, "/hubs/search", { query: q, limit: 20, sectionId: srv.sec }), { headers: pxHead() }).then(function (j) {
          var out = { songs: [], albums: [], artists: [] };
          arr(j && j.MediaContainer && j.MediaContainer.Hub).forEach(function (h) {
            var m = arr(h && h.Metadata);
            if (h.type === "track") out.songs = m.map(function (x) { return pxSong(srv.id, x); }).filter(Boolean);
            else if (h.type === "album") out.albums = m.map(pxAlbum).filter(Boolean);
            else if (h.type === "artist") out.artists = m.map(pxArtist).filter(Boolean);
          });
          return out;
        });
      },
      random: function (srv, sec) {
        return json(pxUrl(srv, sec, "/library/sections/" + srv.sec + "/all", { type: 10, sort: "random", "X-Plex-Container-Size": 50 }), { headers: pxHead() })
          .then(function (j) { return { list: pxMeta(j).map(function (x) { return pxSong(srv.id, x); }).filter(Boolean), more: false }; });
      },
      // The song's file as the server keeps it (the token in the address,
      // to the person's own server only).
      source: function (srv, sec, item) {
        return json(pxUrl(srv, sec, "/library/metadata/" + enc(item.ii)), { headers: pxHead() }).then(function (j) {
          var part = arr(arr((pxMeta(j)[0] || {}).Media)[0] && arr(pxMeta(j)[0].Media)[0].Part)[0];
          var k = part && typeof part.key === "string" && /^\/library\/parts\/[A-Za-z0-9\/_.%-]{1,300}$/.test(part.key) ? part.key : "";
          if (!k) throw new SvError("notfound");
          return pxUrl(srv, sec, k);
        });
      },
      cover: function (srv, sec, ca) { return pxUrl(srv, sec, "/photo/:/transcode", { width: 300, height: 300, minSize: 1, url: ca }); }
    },
    dlna: {
      // The server must answer the bridge now.
      connect: function (srv) {
        return bridge.mediaServers(false).then(function (l) {
          if (!l.some(function (x) { return x.id === srv.ud; })) throw new SvError("nodlna");
          return {};
        });
      },
      folder: function (srv, sec, dir) {
        var f = !dir || dir === "/" ? "0" : dir;
        return dlBrowse(srv, f).then(function (pages) { return dlFolder(srv.id, f, pages); });
      },
      // Read through the bridge, played from memory. After a bridge
      // restart the key is unknown until its folder is listed again.
      source: function (srv, sec, item) {
        var x = dlSplit(item.ii);
        if (!x) return Promise.reject(new SvError("notfound"));
        var read = function () { return brReadAll("media", { op: "mediaRead", key: x.key }); };
        return read().then(null, function (e) {
          if (!e || e.code !== "notfound") throw e;
          return dlBrowse(srv, x.folder).then(read);
        }).then(function (parts) { return new root.Blob(parts); });
      }
    },
    cd: {
      connect: function () { return bridge.cdDrives().then(function () { return {}; }); },
      // "/" lists the drives (one drive: its disc at once); a drive id lists its disc.
      folder: function (srv, sec, dir) {
        if (dir && dir !== "/") {
          if (!CD_RE.test(dir)) return Promise.reject(new SvError("notfound"));
          return cdDisc(srv.id, dir);
        }
        return bridge.cdDrives().then(function (l) {
          if (l.length === 1 && l[0].disc) return cdDisc(srv.id, l[0].id);
          return { dirs: l.map(function (d) { return { p: d.id, n: d.name, c: 0, empty: !d.disc }; }), lists: [], songs: [] };
        });
      },
      source: function (srv, sec, item) { return cdWav(srv.id, item.ii, { t: item.t, a: item.a, al: item.al, n: item.n }); }
    },
    webdav: {
      connect: function (srv, f) {
        var sec = { au: b64(f.us + ":" + f.pw) };
        return req(davUrl(srv, srv.dir || "/"), { method: "PROPFIND", headers: Object.assign({ Depth: "0", "Content-Type": "application/xml; charset=utf-8" }, davHead(sec)), body: PROPFIND })
          .then(function (r) { if (r.status !== 207) throw new SvError("format"); return sec; });
      },
      folder: function (srv, sec, dir) {
        return req(davUrl(srv, dir), { method: "PROPFIND", headers: Object.assign({ Depth: "1", "Content-Type": "application/xml; charset=utf-8" }, davHead(sec)), body: PROPFIND })
          .then(function (r) { if (r.status !== 207) throw new SvError("format"); return r.text(); })
          .then(function (xml) { return davFolder(srv.id, davParse(xml, srv.b, dir)); });
      },
      // WebDAV wants the login in a header: the song is downloaded
      // (straight from the server) and plays from memory.
      source: function (srv, sec, item) {
        return req(davUrl(srv, item.ii), { headers: davHead(sec), timeout: 300000 }).then(function (r) { return r.blob(); });
      },
      text: function (srv, sec, p) { return req(davUrl(srv, p), { headers: davHead(sec) }).then(function (r) { return r.text(); }); }
    },
    dropbox: {
      connect: function (srv) { return dbxCall("files/list_folder", { path: srv.dir === "/" ? "" : srv.dir, limit: 1 }).then(function () { return {}; }); },
      folder: function (srv, sec, dir) {
        var all = [];
        var page = function (j, n) {
          all = all.concat(arr(j && j.entries));
          if (j && j.has_more && j.cursor && n < 10) return dbxCall("files/list_folder/continue", { cursor: j.cursor }).then(function (k) { return page(k, n + 1); });
          return dbxParse(srv.id, all);
        };
        return dbxCall("files/list_folder", { path: dir === "/" ? "" : dir, limit: 2000 }).then(function (j) { return page(j, 0); });
      },
      source: function (srv, sec, item) {
        return dbxCall("files/get_temporary_link", { path: item.ii }).then(function (j) { if (!j || !https(j.link)) throw new SvError("http"); return j.link; });
      },
      text: function (srv, sec, p) {
        return dbxCall("files/get_temporary_link", { path: p }).then(function (j) { return req(j.link); }).then(function (r) { return r.text(); });
      }
    }
  };

  // ---------- 10. Public API ----------
  var list = null;
  function servers() { if (!list) list = readList(); return list.slice(); }
  function get(id) { return servers().filter(function (s) { return s.id === id; })[0] || null; }
  function has(id) { return !!get(id); }
  function reload() { list = null; secrets = {}; }
  function withSec(id, fn) {
    var srv = get(id);
    if (!srv) return Promise.reject(new SvError("gone"));
    return secretOf(id).then(function (sec) {
      if (!noAddr(srv.ty) && srv.ty !== "funkwhale" && !sec) throw new SvError("auth");
      return fn(srv, sec || {}, DRV[srv.ty]);
    });
  }
  // form: { ty, n, b, us, pw, tok, dir } → Promise<server>. Tests the
  // login first; keeps only what the server needs to play (see each
  // driver's connect), sealed.
  function connect(form, pageProto) {
    var ty = form && form.ty;
    if (!TYPES[ty]) return Promise.reject(new SvError("type"));
    var b = noAddr(ty) ? "" : normBase(ty, form.b);
    if (ty === "dlna" && !UPNP_RE.test(form.ud || "")) return Promise.reject(new SvError("noserver"));
    if (!noAddr(ty) && !b) return Promise.reject(new SvError("address"));
    if (!noAddr(ty) && !allowedBase(b, pageProto || (root.location && root.location.protocol))) return Promise.reject(new SvError("http-only"));
    var us = str(form.us, 120);
    if ((ty === "subsonic" || ty === "jellyfin" || ty === "webdav") && (!us || !form.pw)) return Promise.reject(new SvError("login"));
    var dir = normDir(form.dir);
    // A Plex server keeps its id when Music reaches it by another address.
    var where = ty === "dropbox" ? "dropbox" + dir.toLowerCase() : ty === "plex" && idStr(form.mid, 100) ? "plex:" + form.mid :
      ty === "dlna" ? form.ud : ty === "cd" ? "cd" : b;
    var srv = { id: serverId(ty, where, us), ty: ty, n: str(form.n, 60) || TYPES[ty].name, b: b, us: us, add: Date.now() };
    if (ty === "webdav" || ty === "dropbox") srv.dir = dir;
    if (ty === "dlna") srv.ud = form.ud;
    return DRV[ty].connect(srv, { us: us, pw: String(form.pw || ""), tok: form.tok }).then(function (sec) {
      var save = function () {
        var l = servers().filter(function (s) { return s.id !== srv.id; });
        l.push(normServer(srv));
        list = l;
        writeList(l);
        secrets[srv.id] = sec;
        return srv;
      };
      if (!sec || !Object.keys(sec).length) { secrets[srv.id] = null; return save(); }
      return seal(sdb, srv.id, sec).then(save, function () { throw new SvError("seal"); });
    });
  }
  function remove(id) {
    list = servers().filter(function (s) { return s.id !== id; });
    writeList(list);
    delete secrets[id];
    if (!root.indexedDB) return Promise.resolve();
    return sdb("creds", "readwrite", function (s) { s.delete(id); }).catch(function () {});
  }
  function rename(id, n) {
    n = str(n, 60);
    if (!n) return;
    list = servers().map(function (s) { return s.id === id ? Object.assign({}, s, { n: n }) : s; });
    writeList(list);
  }
  // Unseal every secret once, so covers can be built at once.
  function ready() { return Promise.all(servers().map(function (s) { return secretOf(s.id); })).then(function () { return servers(); }); }
  function call(id, what, a1) {
    return withSec(id, function (srv, sec, d) {
      if (typeof d[what] !== "function") throw new SvError("unsupported");
      return d[what](srv, sec, a1 === undefined ? 1 : a1);
    });
  }
  // Where a song plays from: an address, or a Blob (WebDAV).
  function source(item) {
    if (!item || item.s !== "sv") return Promise.reject(new SvError("nosrc"));
    return withSec(item.sh, function (srv, sec, d) { return d.source(srv, sec, item); });
  }
  // A cover address, when the secret is unsealed already ("" else).
  function coverUrl(r) {
    if (!r || r.s !== "sv" || !r.ca) return "";
    var srv = get(r.sh);
    if (!srv || !DRV[srv.ty].cover || ((srv.ty === "subsonic" || srv.ty === "plex") && !secrets[srv.id])) return "";
    return DRV[srv.ty].cover(srv, secrets[srv.id] || {}, r.ca);
  }
  function albumCover(sid, ca) { return ca ? coverUrl({ s: "sv", sh: sid, ca: ca }) : ""; }
  // A playlist file kept on a WebDAV or Dropbox server.
  function fileText(id, p) { return call(id, "text", p); }

  // Another window (the Music app, the shell, another tab) changed the
  // list: read it again.
  try {
    if (typeof root.addEventListener === "function") root.addEventListener("storage", function (e) { if (!e || e.key === LS_KEY || e.key === null) reload(); });
  } catch (e) {}

  var api = {
    VERSION: "1.2.0", TYPES: TYPES, PAGE: PAGE, SvError: SvError,
    md5: md5, b64: b64, normBase: normBase, allowedBase: allowedBase, serverId: serverId, normServer: normServer, normDir: normDir,
    ssToken: ssToken, ssUrl: ssUrl, ssCheck: ssCheck, ssSong: ssSong, ssParseAlbums: ssParseAlbums, ssParseAlbum: ssParseAlbum,
    ssParseArtists: ssParseArtists, ssParseArtist: ssParseArtist, ssParseSearch: ssParseSearch, ssParsePlaylists: ssParsePlaylists,
    ssParsePlaylist: ssParsePlaylist, ssParseSongs: ssParseSongs,
    jfAuthHeader: jfAuthHeader, jfSong: jfSong, jfAlbum: jfAlbum, jfArtist: jfArtist,
    fwSong: fwSong, fwAlbum: fwAlbum, fwArtist: fwArtist, fwArtistOf: fwArtistOf,
    pxSong: pxSong, pxAlbum: pxAlbum, pxArtist: pxArtist, pxSections: pxSections, pxUrl: pxUrl, plexParseResources: plexParseResources,
    plexPin: plexPin, plexPinToken: plexPinToken, plexServers: plexServers, plexReach: plexReach, fwPods: fwPods, fwPodsUrl: FW_PODS,
    davParse: davParse, davFolder: davFolder, fileSong: fileSong, dbxParse: dbxParse, encPath: encPath,
    parsePlaylist: parsePlaylist, linkRef: linkRef, feedSongs: feedSongs, absUrl: absUrl, AUDIO_RE: AUDIO_RE, LIST_RE: LIST_RE,
    bridge: bridge, brBlock: brBlock, dlServers: dlServers, cdDrives: cdDrives, dlSong: dlSong, dlFolder: dlFolder, dlSplit: dlSplit,
    discId: discId, cdTocString: cdTocString, cdLookupUrl: cdLookupUrl, cdParse: cdParse, cdSong: cdSong, cdSplit: cdSplit, wavHead: wavHead, sha1: sha1,
    cdWav: cdWav, noAddr: noAddr,
    drivers: DRV,
    servers: servers, get: get, has: has, reload: reload, ready: ready, connect: connect, remove: remove, rename: rename,
    call: call, source: source, coverUrl: coverUrl, albumCover: albumCover, fileText: fileText
  };
  root.OrosMusicServers = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
