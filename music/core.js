// ============================================================
// orOS Music — core.js (pure logic, v1.0.0)
// Everything that is not the screen, the audio element or the
// storage: reading the tags of a music file (ID3, FLAC, Ogg, MP4,
// WAV), track keys, text folding for search, the synced data model
// (likes + playlists) and its merge, the play queue (shuffle,
// repeat, "next up") and the library views (albums, artists,
// genres, folders), lyrics (LRC) and the sound settings
// (equalizer presets, ReplayGain, crossfade curves).
// No DOM, no storage, no fetch. Node tests load it as is (it
// attaches OrosMusicCore to its global).
//
// Sections:
//   1. Constants
//   2. Text: decoding, folding, hashing
//   3. Tags: ID3v2 / ID3v1 / MP3 duration
//   4. Tags: FLAC, Ogg (Vorbis, Opus), MP4, WAV
//   5. readTags (one entry point) + track keys
//   6. Data model: normalize + merge (R5, R17, R26)
//   7. Mutations (stamp at the mutation site, R27)
//   8. Queue
//   9. Library views
//  10. Lyrics (.lrc, LRCLIB)
//  11. Sound: equalizer, volume normalisation, settings
//  12. Listening stats (recap, mixes)
// ============================================================
(function (root) {
  "use strict";

  // ---------- 1. Constants ----------
  var DATA_VER = 1;
  var PL_RE = /^p[0-9a-z]{10,14}$/;
  var KEY_RE = /^[a-z]{1,3}:[0-9a-z]{6,40}$/;
  var LIM = { text: 200, follows: 2000, saved: 200, likes: 20000, pls: 500, items: 5000, plName: 100, queue: 10000, up: 500, hist: 2000 };
  var DAY = 86400000;
  var AUDIO_EXT = /\.(mp3|m4a|m4b|aac|mp4|ogg|oga|opus|flac|wav|wave|weba|webm)$/i;
  var REPEAT = ["off", "all", "one"];
  var GENRES = ("Blues|Classic Rock|Country|Dance|Disco|Funk|Grunge|Hip-Hop|Jazz|Metal|New Age|Oldies|Other|Pop|R&B|Rap|" +
    "Reggae|Rock|Techno|Industrial|Alternative|Ska|Death Metal|Pranks|Soundtrack|Euro-Techno|Ambient|Trip-Hop|Vocal|" +
    "Jazz+Funk|Fusion|Trance|Classical|Instrumental|Acid|House|Game|Sound Clip|Gospel|Noise|Alternative Rock|Bass|Soul|" +
    "Punk|Space|Meditative|Instrumental Pop|Instrumental Rock|Ethnic|Gothic|Darkwave|Techno-Industrial|Electronic|" +
    "Pop-Folk|Eurodance|Dream|Southern Rock|Comedy|Cult|Gangsta|Top 40|Christian Rap|Pop/Funk|Jungle|Native American|" +
    "Cabaret|New Wave|Psychedelic|Rave|Showtunes|Trailer|Lo-Fi|Tribal|Acid Punk|Acid Jazz|Polka|Retro|Musical|" +
    "Rock & Roll|Hard Rock|Folk|Folk-Rock|National Folk|Swing|Fast Fusion|Bebop|Latin|Revival|Celtic|Bluegrass|" +
    "Avantgarde|Gothic Rock|Progressive Rock|Psychedelic Rock|Symphonic Rock|Slow Rock|Big Band|Chorus|Easy Listening|" +
    "Acoustic|Humour|Speech|Chanson|Opera|Chamber Music|Sonata|Symphony|Booty Bass|Primus|Porn Groove|Satire|Slow Jam|" +
    "Club|Tango|Samba|Folklore|Ballad|Power Ballad|Rhythmic Soul|Freestyle|Duet|Punk Rock|Drum Solo|A Cappella|" +
    "Euro-House|Dance Hall").split("|");

  // ---------- 2. Text: decoding, folding, hashing ----------
  function clean(v, max) {
    if (typeof v !== "string") return "";
    // eslint-disable-next-line no-control-regex
    v = v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
    return v.length > (max || LIM.text) ? v.slice(0, max || LIM.text) : v;
  }
  function cmpStr(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  function isStamp(v) { return typeof v === "number" && isFinite(v) && v > 0 && v < 1e14; }

  // Windows-1253 (Greek) for the bytes 0x80-0xFF; Latin-1 elsewhere.
  var CP1253_HI = { 0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021,
    0x89: 0x2030, 0x8b: 0x2039, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013,
    0x97: 0x2014, 0x99: 0x2122, 0x9b: 0x203a, 0xa1: 0x385, 0xa2: 0x386, 0xb4: 0x384, 0xb8: 0x388, 0xb9: 0x389, 0xba: 0x38a,
    0xbc: 0x38c, 0xbe: 0x38e, 0xbf: 0x38f };
  function cp1253(b) {
    if (b < 0x80) return b;
    if (CP1253_HI[b]) return CP1253_HI[b];
    if (b >= 0xc0 && b <= 0xfe && b !== 0xd2) return b - 0xc0 + 0x390;
    return b;
  }
  // Old tags (ID3 "ISO-8859-1", ID3v1, RIFF INFO) were often written
  // in the Windows code page of the user's country. "auto" picks Greek
  // when the high bytes look like Greek words: most letters high, in
  // runs (Latin-1 accents come one at a time between ASCII letters).
  function looksGreek(bytes) {
    var hi = 0, lo = 0, run = 0, runs = 0;
    for (var i = 0; i < bytes.length; i++) {
      var b = bytes[i];
      if (b >= 0xc1 && b <= 0xfe) { hi++; run++; if (run === 2) runs++; }
      else { run = 0; if ((b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a)) lo++; }
    }
    return hi >= 2 && runs >= 1 && hi / (hi + lo) > 0.6;
  }
  function decodeLegacy(bytes, mode) {
    var greek = mode === "el" || (mode !== "latin" && looksGreek(bytes));
    var out = "";
    for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(greek ? cp1253(bytes[i]) : bytes[i]);
    return out;
  }
  function utf8(bytes) {
    if (typeof TextDecoder === "function") { try { return new TextDecoder("utf-8").decode(bytes); } catch (e) {} }
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    try { return decodeURIComponent(escape(s)); } catch (e) { return s; }
  }
  function utf16(bytes, be) {
    var s = "", i = 0;
    if (bytes.length >= 2) {
      if (bytes[0] === 0xff && bytes[1] === 0xfe) { be = false; i = 2; }
      else if (bytes[0] === 0xfe && bytes[1] === 0xff) { be = true; i = 2; }
    }
    for (; i + 1 < bytes.length; i += 2) s += String.fromCharCode(be ? (bytes[i] << 8) | bytes[i + 1] : bytes[i] | (bytes[i + 1] << 8));
    return s;
  }
  // Accent-free, case-free form for search and sorting keys.
  // i18n-inline-ok: the Greek final sigma fold below is search data (no UI text in this file)
  function fold(s) {
    s = String(s == null ? "" : s).toLowerCase();
    try { s = s.normalize("NFD").replace(/[̀-ͯ]/g, ""); } catch (e) {}
    return s.replace(/ς/g, "σ").replace(/\s+/g, " ").trim();
  }
  // Two FNV-1a 32-bit hashes (different seeds) in base 36.
  function hash(str) {
    var h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x5bd1e995;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      h1 ^= c; h1 = Math.imul(h1, 16777619);
      h2 ^= c; h2 = Math.imul(h2 ^ (h2 >>> 13), 0x5bd1e995);
    }
    return ((h1 >>> 0).toString(36) + (h2 >>> 0).toString(36)).slice(0, 14);
  }
  function newId(prefix, now, rnd) {
    var r = typeof rnd === "number" ? rnd : Math.random();
    var t = Math.floor(now || Date.now()).toString(36), x = Math.floor(r * 2176782336).toString(36);
    while (t.length < 8) t = "0" + t;
    while (x.length < 6) x = "0" + x;
    return prefix + (t + x).slice(0, 13);
  }
  function u32be(b, o) { return ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3]; }
  function u32le(b, o) { return b[o] + (b[o + 1] << 8) + (b[o + 2] << 16) + ((b[o + 3] << 24) >>> 0); }
  function ascii(b, o, n) { var s = ""; for (var i = 0; i < n && o + i < b.length; i++) s += String.fromCharCode(b[o + i]); return s; }
  function sniffImage(b) {
    if (!b || b.length < 12) return "";
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
    if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "image/webp";
    if (ascii(b, 0, 3) === "GIF") return "image/gif";
    return "";
  }
  // "3/12" → 3; "(17)" or "17" → genre name; first of null-separated lists.
  function num(v) { var m = /^\s*(\d{1,4})/.exec(String(v || "")); return m ? +m[1] : 0; }
  function genreName(v) {
    v = clean(String(v || "").split("\u0000")[0]);
    var m = /^\((\d{1,3})\)(.*)$/.exec(v);
    if (m) return clean(m[2]) || GENRES[+m[1]] || "";
    if (/^\d{1,3}$/.test(v)) return GENRES[+v] || "";
    return v;
  }
  function year(v) { var m = /(\d{4})/.exec(String(v || "")); return m && +m[1] >= 1000 && +m[1] <= 2999 ? +m[1] : 0; }

  // ---------- 3. Tags: ID3v2 / ID3v1 / MP3 duration ----------
  function synchsafe(b, o) { return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f); }
  // Total bytes of an ID3v2 tag at the start (0 if none).
  function id3Size(b) {
    if (!b || b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return 0;
    return 10 + synchsafe(b, 6) + (b[5] & 0x10 ? 10 : 0);
  }
  function deUnsync(b) {
    var out = [], i = 0;
    for (; i < b.length; i++) { out.push(b[i]); if (b[i] === 0xff && b[i + 1] === 0x00) i++; }
    return new Uint8Array(out);
  }
  function id3Text(fr, legacy) {
    if (!fr.length) return "";
    var enc = fr[0], body = fr.subarray(1), s;
    if (enc === 1) s = utf16(body, false);
    else if (enc === 2) s = utf16(body, true);
    else if (enc === 3) s = utf8(body);
    else {
      var end = body.indexOf(0);
      s = decodeLegacy(end >= 0 ? body.subarray(0, end) : body, legacy);
    }
    return s.split("\u0000").filter(function (x) { return x.trim(); }).join("; ");
  }
  // Ends of a string in an ID3 frame: 1 zero byte (Latin-1, UTF-8) or 2 aligned (UTF-16).
  function strEnd(b, o, enc) {
    if (enc === 1 || enc === 2) { for (var i = o; i + 1 < b.length; i += 2) if (b[i] === 0 && b[i + 1] === 0) return i; return -1; }
    var j = b.indexOf(0, o);
    return j;
  }
  // TXXX (description + value) and USLT (language, description, text):
  // the two strings after the encoding byte and `skip` - 1 more bytes.
  function id3Pair(fr, skip, legacy) {
    if (fr.length < skip + 1) return null;
    var enc = fr[0], de = strEnd(fr, skip, enc);
    if (de < 0) return null;
    var dec = function (b) {
      if (enc === 1) return utf16(b, false);
      if (enc === 2) return utf16(b, true);
      if (enc === 3) return utf8(b);
      return decodeLegacy(b, legacy);
    };
    var vs = de + (enc === 1 || enc === 2 ? 2 : 1), ve = strEnd(fr, vs, enc);
    return [dec(fr.subarray(skip, de)), dec(fr.subarray(vs, ve < 0 ? fr.length : ve))];
  }
  // ReplayGain from a tag (any format): "-6.53 dB", peak "0.98".
  // Opus R128 gains are Q7.8 relative to -23 LUFS (ReplayGain = +5 dB).
  function rgTag(out, k, v) {
    k = String(k || "").toUpperCase().trim();
    var n = parseFloat(String(v || "").replace(",", "."));
    if (!isFinite(n)) return;
    var f = { REPLAYGAIN_TRACK_GAIN: "rgT", REPLAYGAIN_ALBUM_GAIN: "rgA", REPLAYGAIN_TRACK_PEAK: "rpT", REPLAYGAIN_ALBUM_PEAK: "rpA" }[k];
    if (k === "R128_TRACK_GAIN") { f = "rgT"; n = n / 256 + 5; }
    else if (k === "R128_ALBUM_GAIN") { f = "rgA"; n = n / 256 + 5; }
    if (!f || out[f] != null) return;
    if (f.charAt(1) === "g" ? n < -60 || n > 30 : n <= 0 || n > 10) return;
    out[f] = Math.round(n * 100) / 100;
  }
  function id3Picture(fr, v22) {
    var enc = fr[0], o = 1, mime;
    if (v22) { mime = ascii(fr, 1, 3).toLowerCase() === "png" ? "image/png" : "image/jpeg"; o = 4; }
    else { var e = fr.indexOf(0, 1); if (e < 0) return null; mime = ascii(fr, 1, e - 1).toLowerCase(); o = e + 1; }
    var type = fr[o]; o++;
    var de = strEnd(fr, o, enc);
    if (de < 0) return null;
    o = de + (enc === 1 || enc === 2 ? 2 : 1);
    var data = fr.subarray(o);
    var real = sniffImage(data);
    if (!real) return null;
    return { type: type, mime: real || mime, data: data };
  }
  function parseId3v2(b, legacy) {
    var size = id3Size(b);
    if (!size) return null;
    var ver = b[3], flags = b[5];
    var tag = b.subarray(10, Math.min(b.length, size));
    if (ver < 4 && (flags & 0x80)) tag = deUnsync(tag);
    var o = 0, out = { pics: [] };
    if (flags & 0x40) {                      // extended header
      if (ver === 3) o = 4 + u32be(tag, 0);
      else if (ver === 4) o = synchsafe(tag, 0);
    }
    var v22 = ver === 2, hdr = v22 ? 6 : 10;
    while (o + hdr <= tag.length) {
      var id = ascii(tag, o, v22 ? 3 : 4);
      if (!/^[A-Z0-9]{3,4}$/.test(id)) break;
      var len = v22 ? (tag[o + 3] << 16) | (tag[o + 4] << 8) | tag[o + 5] : ver === 4 ? synchsafe(tag, o + 4) : u32be(tag, o + 4);
      var fflags = v22 ? 0 : tag[o + 9];
      if (len <= 0 || o + hdr + len > tag.length) break;
      var fr = tag.subarray(o + hdr, o + hdr + len);
      if (ver === 4 && (fflags & 0x02)) fr = deUnsync(fr);
      if (ver === 4 && (fflags & 0x01)) fr = fr.subarray(4);   // data length indicator
      o += hdr + len;
      if (!v22 && (fflags & 0x0c)) continue;                     // compressed or encrypted: skip
      var key = { TIT2: "t", TT2: "t", TPE1: "a", TP1: "a", TPE2: "aa", TP2: "aa", TALB: "al", TAL: "al",
        TRCK: "n", TRK: "n", TPOS: "dn", TPA: "dn", TCON: "g", TCO: "g", TYER: "y", TYE: "y", TDRC: "y", TLEN: "len" }[id];
      if (key) { if (!out[key]) out[key] = id3Text(fr, legacy); continue; }
      if (id === "APIC" || id === "PIC") { var p = id3Picture(fr, v22); if (p) out.pics.push(p); continue; }
      if (id === "TXXX" || id === "TXX") {
        var tx = id3Pair(fr, 1, legacy);
        // Some taggers keep lyrics in TXXX (LYRICS, UNSYNCEDLYRICS, USLT).
        if (tx && /^(LYRICS|UNSYNCEDLYRICS|USLT)$/i.test(tx[0].trim())) { if (!out.ly) out.ly = tx[1]; }
        else if (tx) rgTag(out, tx[0], tx[1]);
        continue;
      }
      if ((id === "USLT" || id === "ULT") && !out.ly) { var ly = id3Pair(fr, 4, legacy); if (ly) out.ly = ly[1]; }
    }
    return out;
  }
  function parseId3v1(tail, legacy) {
    if (!tail || tail.length < 128) return null;
    var t = tail.subarray(tail.length - 128);
    if (ascii(t, 0, 3) !== "TAG") return null;
    var f = function (o, n) { var s = t.subarray(o, o + n), e = s.indexOf(0); return clean(decodeLegacy(e >= 0 ? s.subarray(0, e) : s, legacy)); };
    return { t: f(3, 30), a: f(33, 30), al: f(63, 30), y: f(93, 4), n: t[125] === 0 && t[126] ? String(t[126]) : "",
      g: t[127] < GENRES.length ? GENRES[t[127]] : "" };
  }
  var MP3_BR = {
    1: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],   // MPEG1 L1
    2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],      // MPEG1 L2
    3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],       // MPEG1 L3
    21: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],     // MPEG2 L1
    22: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]           // MPEG2 L2/L3
  };
  var MP3_SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
  // Seconds of an MP3: Xing/Info or VBRI frame count, else constant bitrate.
  function mp3Duration(b, size, start, tailTag) {
    for (var i = start; i + 4 < b.length && i < start + 65536; i++) {
      if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) continue;
      var verBits = (b[i + 1] >> 3) & 3, layerBits = (b[i + 1] >> 1) & 3, brIdx = b[i + 2] >> 4, srIdx = (b[i + 2] >> 2) & 3;
      if (verBits === 1 || layerBits === 0 || brIdx === 0 || brIdx === 15 || srIdx === 3) continue;
      var layer = 4 - layerBits, mpeg1 = verBits === 3;
      var br = (mpeg1 ? MP3_BR[layer] : MP3_BR[layer === 1 ? 21 : 22])[brIdx] * 1000;
      var sr = MP3_SR[verBits][srIdx];
      var spf = layer === 1 ? 384 : (layer === 3 && !mpeg1 ? 576 : 1152);
      var mono = (b[i + 3] >> 6) === 3;
      var side = mpeg1 ? (mono ? 17 : 32) : (mono ? 9 : 17);
      var x = i + 4 + side, tag = ascii(b, x, 4);
      if (tag === "Xing" || tag === "Info") {
        if (b[x + 7] & 1) { var frames = u32be(b, x + 8); if (frames) return frames * spf / sr; }
      }
      if (ascii(b, i + 36, 4) === "VBRI") { var fr2 = u32be(b, i + 36 + 14); if (fr2) return fr2 * spf / sr; }
      var bytes = size - i - (tailTag ? 128 : 0);
      return br > 0 && bytes > 0 ? bytes * 8 / br : 0;
    }
    return 0;
  }

  // ---------- 4. Tags: FLAC, Ogg (Vorbis, Opus), MP4, WAV ----------
  function vorbisComments(b, o, out) {
    if (o + 8 > b.length) return;
    var vlen = u32le(b, o); o += 4 + vlen;
    if (o + 4 > b.length) return;
    var n = u32le(b, o); o += 4;
    for (var i = 0; i < n && i < 1000 && o + 4 <= b.length; i++) {
      var len = u32le(b, o); o += 4;
      if (o + len > b.length) break;
      var kv = b.subarray(o, o + len); o += len;
      var eq = kv.indexOf(0x3d);
      if (eq < 1) continue;
      var k = ascii(kv, 0, eq).toUpperCase();
      if (k === "METADATA_BLOCK_PICTURE") {
        var raw = base64(ascii(kv, eq + 1, kv.length - eq - 1));
        var p = raw && flacPicture(raw, 0);
        if (p) out.pics.push(p);
        continue;
      }
      var key = { TITLE: "t", ARTIST: "a", ALBUMARTIST: "aa", "ALBUM ARTIST": "aa", ALBUM: "al", TRACKNUMBER: "n",
        DISCNUMBER: "dn", GENRE: "g", DATE: "y", YEAR: "y", LYRICS: "ly", UNSYNCEDLYRICS: "ly" }[k];
      if (key && !out[key]) out[key] = utf8(kv.subarray(eq + 1));
      else if (/^(REPLAYGAIN_|R128_)/.test(k)) rgTag(out, k, ascii(kv, eq + 1, kv.length - eq - 1));
    }
  }
  function base64(s) {
    try {
      if (typeof atob === "function") { var bin = atob(s.replace(/\s+/g, "")), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
      if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(s, "base64"));
    } catch (e) {}
    return null;
  }
  function flacPicture(b, o) {
    if (o + 32 > b.length) return null;
    var type = u32be(b, o), ml = u32be(b, o + 4), mime = ascii(b, o + 8, ml);
    var p = o + 8 + ml, dl = u32be(b, p); p += 4 + dl + 16;
    var len = u32be(b, p); p += 4;
    if (p + len > b.length) return null;
    var data = b.subarray(p, p + len), real = sniffImage(data);
    return real ? { type: type, mime: real || mime, data: data } : null;
  }
  function parseFlac(b) {
    if (ascii(b, 0, 4) !== "fLaC") return null;
    var o = 4, out = { pics: [] };
    for (var guard = 0; o + 4 <= b.length && guard < 64; guard++) {
      var last = b[o] & 0x80, type = b[o] & 0x7f, len = (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
      var s = o + 4;
      if (type === 0 && s + 18 <= b.length) {
        var sr = (b[s + 10] << 12) | (b[s + 11] << 4) | (b[s + 12] >> 4);
        var total = (b[s + 13] & 0x0f) * 4294967296 + u32be(b, s + 14);
        if (sr) out.dur = total / sr;
      } else if (type === 4 && s + len <= b.length) vorbisComments(b.subarray(s, s + len), 0, out);
      else if (type === 6 && s + len <= b.length) { var p = flacPicture(b.subarray(s, s + len), 0); if (p) out.pics.push(p); }
      if (last) break;
      o = s + len;
    }
    return out;
  }
  // The first packets of an Ogg stream (pages joined; a lacing value
  // under 255 ends a packet).
  function oggPackets(b, want) {
    var packets = [], curp = [], o = 0;
    while (o + 27 <= b.length && packets.length < want) {
      if (ascii(b, o, 4) !== "OggS") break;
      var nseg = b[o + 26], data = o + 27 + nseg;
      for (var i = 0; i < nseg; i++) {
        var lv = b[o + 27 + i];
        if (data + lv > b.length) return packets;
        curp.push(b.subarray(data, data + lv)); data += lv;
        if (lv < 255) {
          var n = 0; curp.forEach(function (c) { n += c.length; });
          var pk = new Uint8Array(n), k = 0; curp.forEach(function (c) { pk.set(c, k); k += c.length; });
          packets.push(pk); curp = [];
          if (packets.length >= want) break;
        }
      }
      o = data;
    }
    return packets;
  }
  function oggLastGranule(tail) {
    if (!tail) return 0;
    for (var i = tail.length - 27; i >= 0; i--) {
      if (tail[i] === 0x4f && ascii(tail, i, 4) === "OggS") return u32le(tail, i + 6) + u32le(tail, i + 10) * 4294967296;
    }
    return 0;
  }
  function parseOgg(b, tail) {
    if (ascii(b, 0, 4) !== "OggS") return null;
    var ps = oggPackets(b, 2), out = { pics: [] };
    if (ps.length < 1) return out;
    var head = ps[0], rate = 0, pre = 0;
    if (ascii(head, 1, 6) === "vorbis") rate = u32le(head, 12);
    else if (ascii(head, 0, 8) === "OpusHead") { rate = 48000; pre = head[10] | (head[11] << 8); }
    if (ps[1]) {
      if (ascii(ps[1], 1, 6) === "vorbis") vorbisComments(ps[1], 7, out);
      else if (ascii(ps[1], 0, 8) === "OpusTags") vorbisComments(ps[1], 8, out);
    }
    var g = oggLastGranule(tail);
    if (rate && g > pre) out.dur = (g - pre) / rate;
    return out;
  }
  // Walk MP4 boxes in [o, end): fn(type, bodyStart, boxEnd).
  function boxes(b, o, end, fn) {
    while (o + 8 <= end) {
      var size = u32be(b, o), type = ascii(b, o + 4, 4), hs = 8;
      if (size === 1) { size = u32be(b, o + 8) * 4294967296 + u32be(b, o + 12); hs = 16; }
      else if (size === 0) size = end - o;
      if (size < hs) return;
      if (fn(type, o + hs, Math.min(end, o + size), o, size) === false) return;
      o += size;
    }
  }
  // One top-level MP4 box header (16 bytes are enough): the app walks
  // the boxes of a file with it to find moov, which can sit after the
  // media at the end of the file. → { type, size } or null.
  function mp4Box(b) {
    if (!b || b.length < 8) return null;
    var size = u32be(b, 0), type = ascii(b, 4, 4);
    if (!/^[\x20-\x7e\xa9]{4}$/.test(type)) return null;
    if (size === 1) { if (b.length < 16) return null; size = u32be(b, 8) * 4294967296 + u32be(b, 12); }
    return { type: type, size: size };
  }
  function parseMp4(b) {
    var out = { pics: [] }, moov = null;
    boxes(b, 0, b.length, function (type, s, e) { if (type === "moov") { moov = [s, e]; return false; } });
    if (!moov) return ascii(b, 4, 4) === "ftyp" ? out : null;
    boxes(b, moov[0], moov[1], function (type, s, e) {
      if (type === "mvhd") {
        var v = b[s], ts = v === 1 ? u32be(b, s + 20) : u32be(b, s + 12);
        var d = v === 1 ? u32be(b, s + 24) * 4294967296 + u32be(b, s + 28) : u32be(b, s + 16);
        if (ts) out.dur = d / ts;
      }
      if (type !== "udta") return;
      boxes(b, s, e, function (t2, s2, e2) {
        if (t2 !== "meta") return;
        boxes(b, s2 + 4, e2, function (t3, s3, e3) {
          if (t3 !== "ilst") return;
          boxes(b, s3, e3, function (item, s4, e4) {
            var data = null;
            boxes(b, s4, e4, function (t5, s5, e5) { if (t5 === "data") { data = { type: u32be(b, s5) & 0xffffff, v: b.subarray(s5 + 8, e5) }; return false; } });
            if (!data) return;
            if (item === "----") {
              // iTunes free-form item: "name" box, then data (ReplayGain).
              var nm = "";
              boxes(b, s4, e4, function (t5, s5, e5) { if (t5 === "name") { nm = utf8(b.subarray(s5 + 4, e5)); return false; } });
              if (nm) rgTag(out, nm, utf8(data.v));
              return;
            }
            var key = { "©nam": "t", "©ART": "a", "aART": "aa", "©alb": "al", "©day": "y", "©gen": "g", "©lyr": "ly" }[item];
            if (key) { if (!out[key]) out[key] = utf8(data.v); return; }
            if (item === "trkn" && data.v.length >= 4) out.n = String((data.v[2] << 8) | data.v[3]);
            else if (item === "disk" && data.v.length >= 4) out.dn = String((data.v[2] << 8) | data.v[3]);
            else if (item === "gnre" && data.v.length >= 2) out.g = out.g || GENRES[((data.v[0] << 8) | data.v[1]) - 1] || "";
            else if (item === "covr") { var mime = sniffImage(data.v); if (mime) out.pics.push({ type: 3, mime: mime, data: data.v }); }
          });
        });
      });
    });
    return out;
  }
  // RIFF INFO text: UTF-8 when it is valid UTF-8 with letters past
  // ASCII (orOS writes it so, MU-CD), the old 8-bit code pages else.
  function infoText(v, legacy) {
    var hi = false;
    for (var i = 0; i < v.length; i++) if (v[i] > 127) { hi = true; break; }
    if (hi && typeof TextDecoder === "function") { try { return new TextDecoder("utf-8", { fatal: true }).decode(v); } catch (e) {} }
    return decodeLegacy(v, legacy);
  }
  function parseWav(b, size, legacy) {
    if (ascii(b, 0, 4) !== "RIFF" || ascii(b, 8, 4) !== "WAVE") return null;
    var out = { pics: [] }, rate = 0, o = 12;
    while (o + 8 <= b.length) {
      var id = ascii(b, o, 4), len = u32le(b, o + 4), s = o + 8;
      if (id === "fmt " && s + 12 <= b.length) rate = u32le(b, s + 8);
      else if (id === "data") { if (rate) out.dur = Math.min(len, size - s) / rate; }
      else if (id === "LIST" && ascii(b, s, 4) === "INFO") {
        var p = s + 4;
        while (p + 8 <= Math.min(b.length, s + len)) {
          var sid = ascii(b, p, 4), sl = u32le(b, p + 4), v = b.subarray(p + 8, p + 8 + sl), z = v.indexOf(0);
          var key = { INAM: "t", IART: "a", IPRD: "al", IGNR: "g", ICRD: "y", ITRK: "n", IPRT: "n" }[sid];
          if (key && !out[key]) out[key] = infoText(z >= 0 ? v.subarray(0, z) : v, legacy);
          p += 8 + sl + (sl & 1);
        }
      }
      if (id === "data") break;
      o = s + len + (len & 1);
    }
    return out;
  }

  // ---------- 5. readTags (one entry point) + track keys ----------
  // src = { head: Uint8Array (start of the file), tail: Uint8Array
  // (last bytes, for ID3v1 / Ogg length; optional), moov: Uint8Array
  // (MP4 moov box found with mp4Box; optional), size, name }
  // opts.legacy = "auto" | "el" | "latin" (old 8-bit tags).
  // → { t, a, aa, al, n, dn, g, y, dur, pic: {mime, data} | null, fmt,
  //     rg: { tg, tp, ag, ap } | null (ReplayGain), ly: lyrics text | "" }
  function stem(name) {
    var base = String(name || "").split("/").pop().replace(/\.[^.]+$/, "");
    return clean(base.replace(/_/g, " "));
  }
  // "01 - Artist - Title" / "Artist - Title" / "01. Title" from a file name.
  function fromName(name) {
    var s = stem(name), out = { t: s, a: "", n: 0 };
    var m = /^(\d{1,3})[\s.\-_)]+(.+)$/.exec(s);
    if (m) { out.n = +m[1]; s = m[2]; out.t = s; }
    var parts = s.split(/\s+[-–—]\s+/);
    if (parts.length >= 2) { out.a = clean(parts[0]); out.t = clean(parts.slice(1).join(" - ")); }
    return out;
  }
  // { tg, tp, ag, ap } (dB, peak) or null.
  function rgOf(r) {
    var o = {}, any = false;
    [["rgT", "tg"], ["rpT", "tp"], ["rgA", "ag"], ["rpA", "ap"]].forEach(function (x) { if (typeof r[x[0]] === "number") { o[x[1]] = r[x[0]]; any = true; } });
    return any && (o.tg != null || o.ag != null) ? o : null;
  }
  function readTags(src, opts) {
    var legacy = (opts && opts.legacy) || "auto";
    var head = src.head || new Uint8Array(0), size = +src.size || head.length, tail = src.tail || null;
    var r = null, fmt = "";
    try {
      if (id3Size(head) || /\.mp3$/i.test(src.name || "")) {
        fmt = "mp3";
        r = parseId3v2(head, legacy) || { pics: [] };
        var v1 = parseId3v1(tail, legacy);
        if (v1) Object.keys(v1).forEach(function (k) { if (!r[k] && v1[k]) r[k] = v1[k]; });
        if (r.len && +String(r.len).replace(/\D/g, "") > 0) r.dur = +String(r.len).replace(/\D/g, "") / 1000;
        if (!r.dur) r.dur = mp3Duration(head, size, id3Size(head), !!v1);
        if (id3Size(head) && head.length >= id3Size(head) && head[id3Size(head)] === 0x66 && ascii(head, id3Size(head), 4) === "fLaC") {
          var fl = parseFlac(head.subarray(id3Size(head)));                 // FLAC with a leading ID3 tag
          if (fl) { fmt = "flac"; Object.keys(fl).forEach(function (k) { if (k !== "pics" && fl[k] && !r[k]) r[k] = fl[k]; }); r.pics = r.pics.concat(fl.pics); r.dur = fl.dur || r.dur; }
        }
      } else if ((r = parseFlac(head))) fmt = "flac";
      else if ((r = parseOgg(head, tail))) fmt = "ogg";
      else if (ascii(head, 4, 4) === "ftyp") { fmt = "mp4"; r = parseMp4(src.moov && ascii(src.moov, 4, 4) === "moov" ? src.moov : head) || { pics: [] }; }
      else if ((r = parseWav(head, size, legacy))) fmt = "wav";
    } catch (e) { r = r || null; }
    r = r || { pics: [] };
    // The front cover (picture type 3) first, else the first picture.
    var pic = null;
    (r.pics || []).forEach(function (p) { if (!pic || (p.type === 3 && pic.type !== 3)) pic = p; });
    var nm = fromName(src.name);
    var t = clean(r.t) || nm.t || "", a = clean(r.a) || nm.a || "";
    return {
      t: t, a: a, aa: clean(r.aa), al: clean(r.al), n: num(r.n) || nm.n || 0, dn: num(r.dn), g: genreName(r.g), y: year(r.y),
      dur: r.dur > 0 && isFinite(r.dur) ? Math.round(r.dur) : 0, pic: pic ? { mime: pic.mime, data: pic.data } : null, fmt: fmt,
      rg: rgOf(r), ly: typeof r.ly === "string" && r.ly.trim() ? r.ly.replace(/\r\n?/g, "\n").trim().slice(0, 30000) : ""
    };
  }
  // A track's key is the same on every device for the same song:
  // "l:" + hash of artist, title and album (or of the file name when
  // the file has no tags). Playlists and likes hold keys, never paths.
  function trackKey(tags, path) {
    var a = fold(tags.aa || tags.a), t = fold(tags.t), al = fold(tags.al);
    if (!t) return "l:" + hash("f|" + fold(String(path || "").split("/").pop()));
    return "l:" + hash(a + "|" + t + "|" + al);
  }
  function albumKey(tags) {
    var al = fold(tags.al);
    if (!al) return "";
    return "b:" + hash(fold(tags.aa || tags.a) + "|" + al);
  }
  function artistKey(name) { return name ? "r:" + hash(fold(name)) : ""; }
  function isAudioName(name) { return AUDIO_EXT.test(String(name || "")); }

  // ---------- 6. Data model: normalize + merge ----------
  // MUSIC v1 (slice "music", key "oros-music-data"):
  //   { ver, likes: [like], pls: [pl], tombs: { plId: m } }
  //   like = { k, m, on 1|0, t, a, al?, d? }  (on 0 = unliked; kept as
  //          the newer state, pruned after a year)
  //   pl   = { id "p…", m, n (name), it: [ref] }
  //   ref  = { k, t, a, al?, d? }              (what a playlist lists)
  //   A song from an open catalogue (open.js, since wave 2) also keeps
  //   where it plays from, so it works on every device:
  //   { s "ia"|"ov"|"cc", u https audio, pg? https page, art? https
  //     cover, li? licence, vi? Openverse source, off? 1 = may be saved
  //     offline, ai? / ri? the source's album / artist id (Jamendo,
  //     since wave 3) }. Its key starts with its source ("ia:", "ov:",
  //     "cc:", "jm:").
  //   Since wave 4 (servers.js): "ln" is a public link from a playlist
  //   file or a music feed (same fields, no licence); a song of the
  //   user's own server is { k "sv:…", s "sv", sh server id, ii item id
  //   on that server, ai? / ri? album / artist id, ca? cover id }: no
  //   address (it needs the login, which stays on the device).
  //   Since MU-EMB (2026-11-27): "em" is an album or song of Bandcamp
  //   or SoundCloud that plays in the service's own player inside Music
  //   (never through the shell's audio): { k "em:…", s "em", u its page
  //   (https, canonical form, see embedUrl), vi "sc" | "album" | "track",
  //   ai Bandcamp's numeric id (Bandcamp only), art? https cover on the
  //   service's image host }. No licence, never offline, never queued.
  //   An older device keeps the key, title and artist only.
  //   Since wave 6a (artists.js): fa: [follow] = artists the person
  //   follows, follow = { k MusicBrainz artist id, m, on 1|0, n name,
  //   im? https photo }. Merged like likes (newest m per k, tie: larger
  //   JSON; unfollows pruned after a year); written only when it holds
  //   an entry, so data without follows keeps its exact old form. An
  //   older device drops the list on its own save; the union here
  //   keeps every follow (a transient re-upload until it updates).
  //   Since MU-DIG (filters plan wave 3, 2026-11-21): ss: [saved] = saved
  //   searches, saved = { k "s…" id, m, on 1|0, n name, q? words, f?
  //   filter (open.js normFilter keys), src? one source }. Merged and
  //   written like fa (only when it holds an entry, unsaves pruned after
  //   a year). The filter is cleaned to plain values here; open.js
  //   normFilter checks it again where it is used.
  var SS_RE = /^s[0-9a-z]{10,14}$/;
  var SS_F = { g: 1, cc: 1, dur: 1, pd: 1, com: 1, mod: 1, off: 1, y0: 1, y1: 1, vi: 1, mood: 1, sp: 1, gd: 1, ae: 1, sort: 1, ll: 1 };
  function normSavedF(f) {
    var o = {};
    if (!f || typeof f !== "object" || Array.isArray(f)) return o;
    Object.keys(SS_F).forEach(function (k) {
      var v = f[k];
      if (typeof v === "number" && isFinite(v) && v >= 0 && v <= 2100) o[k] = Math.floor(v);
      else if (typeof v === "string" && /^[A-Za-z0-9]{1,12}$/.test(v)) o[k] = v;
    });
    return o;
  }
  function normSaved(r) {
    if (!r || typeof r !== "object" || typeof r.k !== "string" || !SS_RE.test(r.k) || !isStamp(r.m)) return null;
    var o = { k: r.k, m: r.m, on: r.on === 0 ? 0 : 1, n: clean(r.n, 80) || "?" };
    var q = clean(r.q, 120), f = normSavedF(r.f);
    if (q) o.q = q;
    if (Object.keys(f).length) o.f = f;
    if (typeof r.src === "string" && /^[a-z]{2}$/.test(r.src)) o.src = r.src;
    return o;
  }
  var MBID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  var IMG_RE = /^https:\/\/(upload\.wikimedia\.org|commons\.wikimedia\.org|coverartarchive\.org)\/[^\s"'<>]{1,600}$/;
  var SRC_RE = /^(ia|ov|cc|jm|ln|au|eu|km|dp|fw)$/;
  var SH_RE = /^[0-9a-z]{6,14}$/;
  var SID_RE = /^[A-Za-z0-9._-]{1,100}$/;
  var LI_RE = /^(cc0|pdm|lma|by(-nc)?(-sa|-nd)?|(nc-)?sampling\+)( \d\.\d)?$/;
  function httpsUrl(u) { return typeof u === "string" && u.length <= 1000 && /^https:\/\/[^\s"'<>]+$/i.test(u) ? u : ""; }
  function svId(v, max) {
    // eslint-disable-next-line no-control-regex
    return typeof v === "string" && v.length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
  }
  function server(r, o) {
    if (r.k.slice(0, 3) !== "sv:" || !SH_RE.test(r.sh) || !svId(r.ii, 1000)) return o;
    o.s = "sv"; o.sh = r.sh; o.ii = r.ii;
    if (svId(r.ai, 200)) o.ai = r.ai;
    if (svId(r.ri, 200)) o.ri = r.ri;
    if (svId(r.ca, 500)) o.ca = r.ca;
    return o;
  }
  function remote(r, o) {
    if (r.s === "sv") return server(r, o);
    if (r.s === "em") return embedRef(r, o);
    if (!SRC_RE.test(r.s) || r.k.slice(0, 3) !== r.s + ":" || !httpsUrl(r.u)) return o;
    o.s = r.s; o.u = r.u;
    if (httpsUrl(r.pg)) o.pg = r.pg;
    if (httpsUrl(r.art)) o.art = r.art;
    if (typeof r.li === "string" && LI_RE.test(r.li)) o.li = r.li;
    if (typeof r.vi === "string" && /^[a-z_]{1,30}$/.test(r.vi)) o.vi = r.vi;
    if (r.off === 1) o.off = 1;
    if (typeof r.ai === "string" && SID_RE.test(r.ai)) o.ai = r.ai;
    if (typeof r.ri === "string" && SID_RE.test(r.ri)) o.ri = r.ri;
    return o;
  }
  function normRef(r) {
    if (!r || typeof r !== "object" || typeof r.k !== "string" || !KEY_RE.test(r.k)) return null;
    var o = { k: r.k, t: clean(r.t) || "?", a: clean(r.a) };
    if (clean(r.al)) o.al = clean(r.al);
    if (+r.d > 0 && +r.d < 360000) o.d = Math.round(+r.d);
    return remote(r, o);
  }
  function normLike(r) {
    var ref = normRef(r);
    if (!ref || !isStamp(r.m)) return null;
    var o = { k: ref.k, m: r.m, on: r.on === 0 ? 0 : 1 };
    Object.keys(ref).forEach(function (f) { if (f !== "k") o[f] = ref[f]; });
    if (isBucket(r.g)) o.g = r.g;
    return o;
  }
  function normPl(r) {
    if (!r || typeof r !== "object" || !PL_RE.test(r.id) || !isStamp(r.m)) return null;
    var it = [];
    (Array.isArray(r.it) ? r.it : []).forEach(function (x) { var y = normRef(x); if (y && it.length < LIM.items) it.push(y); });
    return { id: r.id, m: r.m, n: clean(r.n, LIM.plName) || "Playlist", it: it };
  }
  function normFollow(r) {
    if (!r || typeof r !== "object" || typeof r.k !== "string" || !MBID_RE.test(r.k) || !isStamp(r.m)) return null;
    var o = { k: r.k, m: r.m, on: r.on === 0 ? 0 : 1, n: clean(r.n) || "?" };
    if (typeof r.im === "string" && IMG_RE.test(r.im)) o.im = r.im;
    return o;
  }
  // ---------- Genres of liked songs (MU-GEN, 2026-12-25) ----------
  // Each liked song falls into one genre: the person's own choice
  // (synced field gc), else the genre its file or source names, else
  // the genre page it was liked on (like field g), else the genres
  // MusicBrainz knows for its artist (only with Artist pages online),
  // else "other". Genre words of any spelling (English, Greek, tags)
  // are put into a fixed set of buckets; a choice may also be a name
  // of the person's own.
  var BUCKETS = ["pop", "rock", "metal", "electronic", "hiphop", "rnb", "jazz", "blues", "folk", "country",
    "latin", "reggae", "world", "greek", "classical", "soundtrack", "ambient", "other"];
  // In order: the first rule that matches wins (so "trip hop" is
  // electronic, "pop punk" rock and "dubstep" never reggae).
  var BUCKET_RULES = [
    ["greek", /(laik|rebetik|rembetik|entexn|entechn|greek|ellinik|nisiotik|dimotik|zeibek|zeimbek|tsiftetel|λαικ|ρεμπετ|ρεμπετικ|εντεχν|ελληνικ|νησιωτικ|δημοτικ|ζειμπεκ|τσιφτετελ|καλαματιαν|συρτ|παραδοσιακ|σμυρνεικ)/],
    ["soundtrack", /(soundtrack|\bost\b|film score|\bscore\b|cinematic|movie|video game|game music|\btrailer|σαουντρακ|κινηματογραφ)/],
    ["metal", /(metal|grindcore|deathcore|djent|thrash|μεταλ)/],
    ["electronic", /(electro|techno|\bhouse\b|trance|\bedm\b|\bdance\b|dubstep|drum ?(and|&|n) ?bass|\bdnb\b|\bidm\b|synth|chiptune|8 ?bit|breakbeat|\bgarage\b|downtempo|trip[ -]?hop|disco|glitch|\bbeats?\b|lo-?fi|vaporwave|ηλεκτρον)/],
    ["hiphop", /(\bhip[ -]?hop|\brap\b|\btrap\b|grime|\bdrill\b|boom ?bap|χιπ ?χοπ|(^|[\s,;/])ραπ($|[\s,;/]))/],
    ["jazz", /(jazz|swing|bebop|big band|τζαζ)/],
    ["rnb", /(r ?& ?b|\brnb\b|rhythm (and|&) blues|\bsoul\b|\bfunk|motown|gospel|σοουλ|φανκ)/],
    ["blues", /(blues|μπλουζ)/],
    ["rock", /(rock|punk|grunge|\bindie|alternative|shoegaze|\bemo\b|garage rock|ροκ|πανκ)/],
    ["ambient", /(ambient|new age|\bdrone|meditat|chill|lounge|easy listening|relax|sleep|healing)/],
    ["classical", /(classical|baroque|\bopera|symphon|orchestr|chamber|choral|concerto|sonata|requiem|κλασικ|οπερα|συμφων)/],
    ["country", /(country|bluegrass|americana|honky)/],
    ["latin", /(latin|salsa|reggaeton|bossa|samba|tango|flamenco|cumbia|bachata|merengue|λατιν)/],
    ["reggae", /(reggae|\bska\b|\bdub\b|dancehall|ρεγκε)/],
    ["folk", /(folk|singer[ -]?songwriter|acoustic|celtic|φολκ)/],
    ["world", /(world|ethnic|\bafro|african|balkan|arabic|oriental|indian|klezmer|gypsy|εθνικ|βαλκαν)/],
    ["pop", /(\bpop|ποπ)/]
  ];
  function isBucket(g) { return typeof g === "string" && BUCKETS.indexOf(g) >= 0; }
  // The bucket of free genre text ("Hip-Hop/Rap", "Λαϊκό", "rock, pop"),
  // "" when no rule knows it. Our own genre ids are taken as they are.
  function genreBucket(text) {
    var s = fold(Array.isArray(text) ? text.join(", ") : text).replace(/_/g, " ");
    if (!s) return "";
    if (isBucket(s) && s !== "other") return s;
    if (s === "hip hop" || s === "hip-hop") return "hiphop";
    for (var i = 0; i < BUCKET_RULES.length; i++) if (BUCKET_RULES[i][1].test(s)) return BUCKET_RULES[i][0];
    return "";
  }
  // A choice: a bucket id, a name of the person's own (≤ 40), or ""
  // (back to automatic; kept a year so the change reaches every device).
  function normGenreName(g) {
    if (typeof g !== "string") return null;
    if (isBucket(g)) return g;
    var n = clean(g, 40);
    if (!n) return g === "" ? "" : null;
    return isBucket(fold(n)) ? fold(n) : n;
  }
  function normGenreChoice(r) {
    if (!r || typeof r !== "object" || typeof r.k !== "string" || !KEY_RE.test(r.k) || !isStamp(r.m)) return null;
    var g = normGenreName(r.g);
    return g === null ? null : { k: r.k, m: r.m, g: g };
  }
  // { k: choice } of the songs the person put into a genre themselves.
  function genreChoices(d) {
    var o = {};
    (d && Array.isArray(d.gc) ? d.gc : []).forEach(function (x) { if (x && x.g) o[x.k] = x.g; });
    return o;
  }
  // keys: song keys; g: bucket id, own name, or "" for automatic again.
  function setGenre(d, keys, g, now) {
    var name = normGenreName(g == null ? "" : g), c = copy(d);
    if (name === null) return canon(c);
    var ks = (keys || []).filter(function (k) { return typeof k === "string" && KEY_RE.test(k); });
    c.gc = (c.gc || []).filter(function (x) { return ks.indexOf(x.k) < 0; }).concat(ks.map(function (k) { return { k: k, m: now, g: name }; }));
    return canon(c);
  }
  // The genre of one liked song: { b: bucket id or "" (own name),
  // n: own name, how: "you" | "tag" | "page" | "mb" | "" }.
  //   like: the like entry; row: the song as shown (a device file has g);
  //   ch: genreChoices(d); mb(artist): a bucket from MusicBrainz or "".
  function likeGenre(like, row, ch, mb) {
    var k = like && like.k, own = k && ch ? ch[k] : "";
    if (own) return isBucket(own) ? { b: own, n: "", how: "you" } : { b: "", n: own, how: "you" };
    var tag = genreBucket(row && (row.g || row.gt));
    if (tag) return { b: tag, n: "", how: "tag" };
    if (like && isBucket(like.g)) return { b: like.g, n: "", how: "page" };
    var a = (row && row.a) || (like && like.a) || "";
    var m = a && mb ? mb(a) : "";
    if (isBucket(m) && m !== "other") return { b: m, n: "", how: "mb" };
    return { b: "other", n: "", how: "" };
  }
  // The genre groups of a list of { like, row } with counts, buckets in
  // BUCKETS order, own names after them (sorted), "other" last.
  function genreGroups(items, ch, mb, lang) {
    var map = {}, col = collator(lang);
    (items || []).forEach(function (it) {
      var g = likeGenre(it.like, it.row, ch, mb), key = g.b || "c:" + fold(g.n);
      var x = map[key] || (map[key] = { k: key, b: g.b, n: g.n, list: [] });
      x.list.push(it);
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (x, y) {
      var ox = x.b === "other" ? 999 : x.b ? BUCKETS.indexOf(x.b) : 500, oy = y.b === "other" ? 999 : y.b ? BUCKETS.indexOf(y.b) : 500;
      return ox - oy || col.compare(x.n, y.n);
    });
  }
  // ---------- Licence of a song (MU-LIC, 2026-12-25) ----------
  // The licence family a song can be filtered by: "own" (a file on the
  // device), "srv" (the person's own server), the Creative Commons
  // family of an open song ("pd" = CC0 or public domain, "by", "by-sa",
  // "by-nd", "by-nc", "by-nc-sa", "by-nc-nd", "sampling+",
  // "nc-sampling+", "lma"), "listen" (Audius: free to listen only),
  // "player" (a service's own player), else "unknown".
  var LIC_GROUPS = ["pd", "by", "by-sa", "by-nd", "by-nc", "by-nc-sa", "by-nc-nd", "sampling+", "nc-sampling+", "lma", "listen", "player", "own", "srv", "unknown"];
  function licGroup(r) {
    if (!r) return "unknown";
    if (r.p) return "own";
    if (r.s === "sv") return "srv";
    var li = typeof r.li === "string" && LI_RE.test(r.li) ? r.li.split(" ")[0] : "";
    if (li === "cc0" || li === "pdm") return "pd";
    if (li) return li;
    if (r.s === "au") return "listen";
    if (r.s === "em") return "player";
    return "unknown";
  }
  // The licence groups of a list of rows with counts, in LIC_GROUPS order.
  function licGroups(rows) {
    var map = {};
    (rows || []).forEach(function (r) { var g = licGroup(r); (map[g] || (map[g] = { k: g, list: [] })).list.push(r); });
    return LIC_GROUPS.filter(function (g) { return map[g]; }).map(function (g) { return map[g]; });
  }

  // LWW by m; equal m: the larger canonical JSON wins (R26).
  function pick(a, b) {
    if (!a) return b; if (!b) return a;
    if (b.m > a.m) return b; if (a.m > b.m) return a;
    return JSON.stringify(b) > JSON.stringify(a) ? b : a;
  }
  function emptyData() { return { ver: DATA_VER, likes: [], pls: [], tombs: {} }; }
  function mergeMusic(A, B) {
    var a = A && typeof A === "object" ? A : {}, b = B && typeof B === "object" ? B : {};
    var likes = {}, pls = {}, tombs = {}, fa = {}, ss = {}, gc = {};
    [a, b].forEach(function (s) {
      if (Array.isArray(s.gc)) s.gc.forEach(function (r) { var x = normGenreChoice(r); if (x) gc[x.k] = pick(gc[x.k], x); });
      if (Array.isArray(s.ss)) s.ss.forEach(function (r) { var x = normSaved(r); if (x) ss[x.k] = pick(ss[x.k], x); });
      if (Array.isArray(s.fa)) s.fa.forEach(function (r) { var x = normFollow(r); if (x) fa[x.k] = pick(fa[x.k], x); });
      if (Array.isArray(s.likes)) s.likes.forEach(function (r) { var x = normLike(r); if (x) likes[x.k] = pick(likes[x.k], x); });
      if (Array.isArray(s.pls)) s.pls.forEach(function (r) { var x = normPl(r); if (x) pls[x.id] = pick(pls[x.id], x); });
      if (s.tombs && typeof s.tombs === "object") Object.keys(s.tombs).forEach(function (id) {
        var v = s.tombs[id];
        if (PL_RE.test(id) && isStamp(v) && (!(id in tombs) || v > tombs[id])) tombs[id] = v;
      });
    });
    var newest = 0;
    Object.keys(likes).forEach(function (k) { if (likes[k].m > newest) newest = likes[k].m; });
    Object.keys(pls).forEach(function (k) { if (pls[k].m > newest) newest = pls[k].m; });
    Object.keys(tombs).forEach(function (k) { if (tombs[k] > newest) newest = tombs[k]; });
    Object.keys(fa).forEach(function (k) { if (fa[k].m > newest) newest = fa[k].m; });
    Object.keys(ss).forEach(function (k) { if (ss[k].m > newest) newest = ss[k].m; });
    Object.keys(gc).forEach(function (k) { if (gc[k].m > newest) newest = gc[k].m; });
    var keep = newest - 365 * DAY;
    // Unliked entries and tombstones older than a year are dropped.
    var outLikes = Object.keys(likes).sort(cmpStr).map(function (k) { return likes[k]; })
      .filter(function (l) { return l.on || l.m >= keep; });
    if (outLikes.length > LIM.likes) outLikes = outLikes.sort(function (x, y) { return y.m - x.m || cmpStr(x.k, y.k); }).slice(0, LIM.likes).sort(function (x, y) { return cmpStr(x.k, y.k); });
    // Delete wins ties; a newer edit resurrects.
    var outPls = Object.keys(pls).sort(cmpStr).filter(function (id) { return !(id in tombs && tombs[id] >= pls[id].m); })
      .map(function (id) { return pls[id]; });
    if (outPls.length > LIM.pls) outPls = outPls.slice(0, LIM.pls);
    var outTombs = {};
    Object.keys(tombs).sort(cmpStr).forEach(function (id) { if (tombs[id] >= keep) outTombs[id] = tombs[id]; });
    var out = { ver: DATA_VER, likes: outLikes, pls: outPls, tombs: outTombs };
    var outFa = Object.keys(fa).sort(cmpStr).map(function (k) { return fa[k]; }).filter(function (f) { return f.on || f.m >= keep; });
    if (outFa.length > LIM.follows) outFa = outFa.sort(function (x, y) { return y.m - x.m || cmpStr(x.k, y.k); }).slice(0, LIM.follows).sort(function (x, y) { return cmpStr(x.k, y.k); });
    if (outFa.length) out.fa = outFa;
    var outSs = Object.keys(ss).sort(cmpStr).map(function (k) { return ss[k]; }).filter(function (x) { return x.on || x.m >= keep; });
    if (outSs.length > LIM.saved) outSs = outSs.sort(function (x, y) { return y.m - x.m || cmpStr(x.k, y.k); }).slice(0, LIM.saved).sort(function (x, y) { return cmpStr(x.k, y.k); });
    if (outSs.length) out.ss = outSs;
    // MU-GEN: genre choices, LWW per song key by m; "back to automatic"
    // entries go after a year; written only when it holds an entry (fa).
    var outGc = Object.keys(gc).sort(cmpStr).map(function (k) { return gc[k]; }).filter(function (x) { return x.g || x.m >= keep; });
    if (outGc.length > LIM.likes) outGc = outGc.sort(function (x, y) { return y.m - x.m || cmpStr(x.k, y.k); }).slice(0, LIM.likes).sort(function (x, y) { return cmpStr(x.k, y.k); });
    if (outGc.length) out.gc = outGc;
    return out;
  }
  function canon(d) { return mergeMusic(d, d); }

  // ---------- 7. Mutations (stamp at the mutation site, R27) ----------
  function copy(d) { return JSON.parse(JSON.stringify(canon(d))); }
  function isLiked(d, k) {
    var l = (d.likes || []).filter(function (x) { return x.k === k; })[0];
    return !!(l && l.on);
  }
  function likedList(d) {
    return (d.likes || []).filter(function (l) { return l.on; }).sort(function (x, y) { return y.m - x.m || cmpStr(x.k, y.k); });
  }
  // g: the genre bucket the song was liked under (a genre page), kept
  // as a hint for MU-GEN.
  function setLike(d, ref, on, now, g) {
    var r = normRef(ref);
    if (!r) return d;
    var c = copy(d);
    c.likes = c.likes.filter(function (l) { return l.k !== r.k; });
    c.likes.push(normLike(Object.assign({}, r, { m: now, on: on ? 1 : 0 }, isBucket(g) && g !== "other" ? { g: g } : {})));
    return canon(c);
  }
  // Followed artists (wave 6a).
  function isFollowed(d, id) {
    var f = (d && d.fa || []).filter(function (x) { return x.k === id; })[0];
    return !!(f && f.on);
  }
  function followed(d, lang) {
    var c = collator(lang);
    return (d && d.fa || []).filter(function (x) { return x.on; }).slice().sort(function (x, y) { return c.compare(x.n, y.n) || cmpStr(x.k, y.k); });
  }
  function setFollow(d, artist, on, now) {
    var o = copy(d);
    var f = normFollow({ k: artist && artist.id, m: now, on: on ? 1 : 0, n: artist && artist.n, im: artist && artist.im });
    if (!f) return o;
    o.fa = (o.fa || []).filter(function (x) { return x.k !== f.k; }).concat([f]);
    return canon(o);
  }
  // Saved searches (MU-DIG): newest first.
  function savedList(d) {
    return (d && d.ss || []).filter(function (x) { return x.on; }).slice().sort(function (x, y) { return y.m - x.m || cmpStr(x.k, y.k); });
  }
  // s: { k? (new id when missing), n, q, f, src }; on 0 removes.
  function setSaved(d, s, on, now, rnd) {
    var o = copy(d);
    var k = s && SS_RE.test(s.k) ? s.k : newId("s", now, rnd);
    var x = normSaved(Object.assign({}, s, { k: k, m: now, on: on ? 1 : 0 }));
    if (!x) return { data: o, k: "" };
    o.ss = (o.ss || []).filter(function (y) { return y.k !== k; }).concat([x]);
    return { data: canon(o), k: k };
  }
  function findPl(d, id) { return (d.pls || []).filter(function (p) { return p.id === id; })[0] || null; }
  function addPl(d, name, refs, now, rnd) {
    var c = copy(d), id = newId("p", now, rnd);
    var it = (refs || []).map(normRef).filter(Boolean).slice(0, LIM.items);
    c.pls.push({ id: id, m: now, n: clean(name, LIM.plName) || "Playlist", it: it });
    return { data: canon(c), id: id };
  }
  function editPl(d, id, fn, now) {
    var c = copy(d), p = findPl(c, id);
    if (!p) return d;
    fn(p);
    p.m = now;
    p.it = p.it.map(normRef).filter(Boolean).slice(0, LIM.items);
    return canon(c);
  }
  function renamePl(d, id, name, now) { return editPl(d, id, function (p) { p.n = clean(name, LIM.plName) || p.n; }, now); }
  function addToPl(d, id, refs, now) {
    return editPl(d, id, function (p) { (refs || []).forEach(function (r) { var x = normRef(r); if (x) p.it.push(x); }); }, now);
  }
  function removeFromPl(d, id, idx, now) { return editPl(d, id, function (p) { if (idx >= 0 && idx < p.it.length) p.it.splice(idx, 1); }, now); }
  function movePl(d, id, from, to, now) {
    return editPl(d, id, function (p) {
      if (from < 0 || from >= p.it.length || to < 0 || to >= p.it.length || from === to) return;
      var x = p.it.splice(from, 1)[0];
      p.it.splice(to, 0, x);
    }, now);
  }
  function deletePl(d, id, now) {
    var c = copy(d);
    c.pls = c.pls.filter(function (p) { return p.id !== id; });
    c.tombs[id] = now;
    return canon(c);
  }

  // ---------- 8. Queue ----------
  // Q = { ctx: [item] (what was started: an album, a playlist, all
  //       songs), ord: [index into ctx] (play order; shuffled when
  //       shf), at: position in ord, up: [item] ("next up", added by
  //       hand, played before the rest), cur: item | null, fromUp,
  //       shf 0|1, rep "off"|"all"|"one", src: {kind, id, n} }
  // item = a ref plus where to play it: { k, t, a, al, d, p (orOS disk
  // path) | u (address), art? }. rnd = function () → [0, 1).
  function emptyQueue() { return { ctx: [], ord: [], at: -1, up: [], cur: null, fromUp: 0, shf: 0, rep: "off", src: null }; }
  function shuffled(n, first, rnd) {
    var a = [];
    for (var i = 0; i < n; i++) if (i !== first) a.push(i);
    for (var j = a.length - 1; j > 0; j--) { var r = Math.floor(rnd() * (j + 1)), t = a[j]; a[j] = a[r]; a[r] = t; }
    if (first >= 0 && first < n) a.unshift(first);
    return a;
  }
  function seq(n) { var a = []; for (var i = 0; i < n; i++) a.push(i); return a; }
  function normQueue(Q) {
    var q = emptyQueue();
    if (!Q || typeof Q !== "object") return q;
    q.ctx = Array.isArray(Q.ctx) ? Q.ctx.slice(0, LIM.queue) : [];
    var n = q.ctx.length;
    q.ord = Array.isArray(Q.ord) && Q.ord.length === n && Q.ord.every(function (i) { return i >= 0 && i < n; }) ? Q.ord.slice() : seq(n);
    q.at = typeof Q.at === "number" && Q.at >= -1 && Q.at < n ? Q.at : -1;
    q.up = Array.isArray(Q.up) ? Q.up.slice(0, LIM.up) : [];
    q.cur = Q.cur && typeof Q.cur === "object" ? Q.cur : null;
    q.fromUp = Q.fromUp ? 1 : 0;
    q.shf = Q.shf ? 1 : 0;
    q.rep = REPEAT.indexOf(Q.rep) >= 0 ? Q.rep : "off";
    q.src = Q.src && typeof Q.src === "object" ? { kind: String(Q.src.kind || ""), id: String(Q.src.id || ""), n: clean(Q.src.n) } : null;
    return q;
  }
  // Start a list at one of its items (idx -1 + shuffle = random start).
  function qStart(Q, list, idx, opts, rnd) {
    var q = normQueue(Q);
    rnd = rnd || Math.random;
    q.ctx = (list || []).slice(0, LIM.queue);
    var n = q.ctx.length;
    if (opts && typeof opts.shf === "number") q.shf = opts.shf ? 1 : 0;
    if (opts && opts.src) q.src = opts.src;
    if (!n) { q.ord = []; q.at = -1; q.cur = null; return q; }
    var first = idx >= 0 && idx < n ? idx : (q.shf ? Math.floor(rnd() * n) : 0);
    q.ord = q.shf ? shuffled(n, first, rnd) : seq(n);
    q.at = q.ord.indexOf(first);
    q.cur = q.ctx[first];
    q.fromUp = 0;
    return q;
  }
  // The track after the current one (manual = the user pressed Next:
  // "repeat one" moves on then). → { q, item } (item null = the end).
  function qNext(Q, manual, rnd) {
    var q = normQueue(Q);
    rnd = rnd || Math.random;
    if (q.rep === "one" && !manual && q.cur) return { q: q, item: q.cur };
    if (q.up.length) { q.cur = q.up.shift(); q.fromUp = 1; return { q: q, item: q.cur }; }
    var n = q.ctx.length;
    if (!n) { q.cur = null; q.fromUp = 0; return { q: q, item: null }; }
    if (q.at + 1 < n) q.at++;
    else if (q.rep === "all" || (q.rep === "one" && manual)) {
      if (q.shf) q.ord = shuffled(n, -1, rnd);
      q.at = 0;
    } else { q.cur = null; q.fromUp = 0; q.at = n; return { q: q, item: null }; }
    q.cur = q.ctx[q.ord[q.at]];
    q.fromUp = 0;
    return { q: q, item: q.cur };
  }
  // Previous in the play order (the caller restarts the track instead
  // when more than 3 s have played).
  function qPrev(Q) {
    var q = normQueue(Q), n = q.ctx.length;
    if (!n) return { q: q, item: q.cur };
    if (q.fromUp) { q.fromUp = 0; q.at = Math.max(0, Math.min(q.at, n - 1)); q.cur = q.ctx[q.ord[q.at]]; return { q: q, item: q.cur }; }
    if (q.at > 0) q.at--;
    else if (q.rep === "all") q.at = n - 1;
    else q.at = 0;
    q.cur = q.ctx[q.ord[q.at]];
    return { q: q, item: q.cur };
  }
  // Shuffle on: the rest is shuffled, the current track stays. Off:
  // back to list order from the current track.
  function qShuffle(Q, on, rnd) {
    var q = normQueue(Q), n = q.ctx.length;
    rnd = rnd || Math.random;
    q.shf = on ? 1 : 0;
    if (!n) return q;
    var curIdx = q.at >= 0 && q.at < n ? q.ord[q.at] : -1;
    if (on) {
      var rest = shuffled(n, curIdx, rnd);
      q.ord = rest; q.at = curIdx >= 0 ? 0 : -1;
    } else { q.ord = seq(n); q.at = curIdx; }
    return q;
  }
  function qRepeat(Q, rep) { var q = normQueue(Q); q.rep = REPEAT.indexOf(rep) >= 0 ? rep : "off"; return q; }
  function qCycleRepeat(Q) { var q = normQueue(Q); return qRepeat(q, REPEAT[(REPEAT.indexOf(q.rep) + 1) % 3]); }
  function qAddNext(Q, items) { var q = normQueue(Q); q.up = (items || []).concat(q.up).slice(0, LIM.up); return q; }
  function qAddLast(Q, items) { var q = normQueue(Q); q.up = q.up.concat(items || []).slice(0, LIM.up); return q; }
  function qRemoveUp(Q, i) { var q = normQueue(Q); if (i >= 0 && i < q.up.length) q.up.splice(i, 1); return q; }
  function qClearUp(Q) { var q = normQueue(Q); q.up = []; return q; }
  // Jump to the n-th upcoming row of qUpcoming (Up next first, then the list).
  function qJump(Q, n) {
    var q = normQueue(Q);
    if (n < q.up.length) { q.cur = q.up[n]; q.up = q.up.slice(n + 1); q.fromUp = 1; return { q: q, item: q.cur }; }
    var k = n - q.up.length;
    q.up = [];
    if (q.at + 1 + k < q.ctx.length) { q.at += 1 + k; q.cur = q.ctx[q.ord[q.at]]; q.fromUp = 0; return { q: q, item: q.cur }; }
    return { q: q, item: null };
  }
  // What plays after the current track: { up: [item], next: [item] }.
  function qUpcoming(Q, max) {
    var q = normQueue(Q), next = [];
    max = max || 100;
    for (var i = q.at + 1; i < q.ord.length && next.length < max; i++) next.push(q.ctx[q.ord[i]]);
    return { up: q.up.slice(0, max), next: next };
  }

  // ---------- 9. Library views ----------
  // tracks: [rec] from the device's index (store "tracks"):
  //   { p, k, t, a, aa, al, n, dn, g, y, d, art, add }
  function collator(lang) {
    // orosI18n (../i18n.js, browser only): the language's locale, a pack language included.
    var I = typeof window !== "undefined" && window.orosI18n;
    try { return new Intl.Collator(I ? I.locale(lang) : (lang === "el" ? "el" : "en"), { sensitivity: "base", numeric: true }); }
    catch (e) { return { compare: function (x, y) { return cmpStr(fold(x), fold(y)); } }; }
  }
  function byTrackNo(x, y) { return (x.dn || 0) - (y.dn || 0) || (x.n || 0) - (y.n || 0) || cmpStr(fold(x.t), fold(y.t)); }
  function albums(tracks, lang) {
    var col = collator(lang), map = {};
    tracks.forEach(function (r) {
      var k = albumKey(r);
      if (!k) return;
      var a = map[k] || (map[k] = { k: k, n: r.al, a: r.aa || r.a, y: 0, art: "", list: [], add: 0 });
      a.list.push(r);
      if (r.y && (!a.y || r.y < a.y)) a.y = r.y;
      if (!a.art && r.art) a.art = r.art;
      if ((r.add || 0) > a.add) a.add = r.add || 0;
    });
    return Object.keys(map).map(function (k) { map[k].list.sort(byTrackNo); return map[k]; })
      .sort(function (x, y) { return col.compare(x.n, y.n) || col.compare(x.a, y.a); });
  }
  function artists(tracks, lang) {
    var col = collator(lang), map = {};
    tracks.forEach(function (r) {
      var name = r.aa || r.a;
      if (!name) return;
      var k = artistKey(name), a = map[k] || (map[k] = { k: k, n: name, list: [], art: "" });
      a.list.push(r);
      if (!a.art && r.art) a.art = r.art;
    });
    // Songs where the artist only performs (album by someone else) count too.
    tracks.forEach(function (r) {
      if (!r.a || !r.aa || fold(r.a) === fold(r.aa)) return;
      var k = artistKey(r.a);
      var a = map[k] || (map[k] = { k: k, n: r.a, list: [], art: r.art || "" });
      if (a.list.indexOf(r) < 0) a.list.push(r);
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (x, y) { return col.compare(x.n, y.n); });
  }
  function genres(tracks, lang) {
    var col = collator(lang), map = {};
    tracks.forEach(function (r) {
      String(r.g || "").split(/\s*[;\/]\s*/).forEach(function (g) {
        g = clean(g);
        if (!g) return;
        var k = "g:" + hash(fold(g)), x = map[k] || (map[k] = { k: k, n: g, list: [] });
        x.list.push(r);
      });
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (x, y) { return col.compare(x.n, y.n); });
  }
  // Folders under the music root, one level at a time: { dirs, files }.
  function folderView(tracks, root, dir) {
    var base = (dir || root).replace(/\/+$/, "") + "/", dirs = {}, files = [];
    tracks.forEach(function (r) {
      if (r.p.indexOf(base) !== 0) return;
      var rest = r.p.slice(base.length), i = rest.indexOf("/");
      if (i < 0) files.push(r); else { var n = rest.slice(0, i); dirs[n] = (dirs[n] || 0) + 1; }
    });
    return { dirs: Object.keys(dirs).sort(function (x, y) { return cmpStr(fold(x), fold(y)); }).map(function (n) { return { n: n, p: base + n, c: dirs[n] }; }),
      files: files.sort(function (x, y) { return cmpStr(fold(x.p), fold(y.p)); }) };
  }
  function sortTracks(tracks, how, lang) {
    var col = collator(lang), list = tracks.slice();
    if (how === "added") list.sort(function (x, y) { return (y.add || 0) - (x.add || 0) || col.compare(x.t, y.t); });
    else if (how === "artist") list.sort(function (x, y) { return col.compare(x.a, y.a) || col.compare(x.al, y.al) || byTrackNo(x, y); });
    else if (how === "album") list.sort(function (x, y) { return col.compare(x.al, y.al) || byTrackNo(x, y); });
    else list.sort(function (x, y) { return col.compare(x.t, y.t) || col.compare(x.a, y.a); });
    return list;
  }
  // Every word must be in the title, artist, album or genre.
  function matches(r, words) {
    var hay = fold([r.t, r.a, r.aa, r.al, r.g].join(" "));
    for (var i = 0; i < words.length; i++) if (hay.indexOf(words[i]) < 0) return false;
    return true;
  }
  function words(q) { return fold(q).split(" ").filter(Boolean); }
  function search(tracks, q, lang) {
    var w = words(q);
    if (!w.length) return { songs: [], albums: [], artists: [] };
    var songs = tracks.filter(function (r) { return matches(r, w); });
    var hit = function (s) { var f = fold(s); return w.every(function (x) { return f.indexOf(x) >= 0; }); };
    return {
      songs: sortTracks(songs, "title", lang),
      albums: albums(tracks, lang).filter(function (a) { return hit(a.n + " " + a.a); }),
      artists: artists(tracks, lang).filter(function (a) { return hit(a.n); })
    };
  }
  // Which device track plays a ref: same key, else same title + artist.
  function resolver(tracks) {
    var byK = {}, byTA = {};
    tracks.forEach(function (r) {
      if (!byK[r.k]) byK[r.k] = r;
      var ta = fold(r.t) + "|" + fold(r.a);
      if (!byTA[ta]) byTA[ta] = r;
    });
    return function (ref) { return (ref && (byK[ref.k] || byTA[fold(ref.t) + "|" + fold(ref.a)])) || null; };
  }
  function refOf(r) {
    var o = { k: r.k, t: r.t || "?", a: r.a || "" };
    if (r.al) o.al = r.al; if (r.d) o.d = r.d;
    return r.s && typeof r.k === "string" ? remote(r, o) : o;
  }
  // A server song's cover address carries its login: it is made on
  // screen (servers.js coverUrl), never kept in the queue.
  function itemOf(r) { var o = refOf(r); if (r.p) o.p = r.p; if (r.u && r.s !== "sv") o.u = r.u; if (r.art && r.s !== "sv") o.art = r.art; return o; }
  function isRemote(r) { return !!(r && r.s && SRC_RE.test(r.s) && httpsUrl(r.u)); }
  // ---------- Bandcamp / SoundCloud players (MU-EMB) ----------
  // Neither service lets other apps stream its audio: Bandcamp has no
  // public API and SoundCloud gives API keys only with a paid plan. Both
  // allow their own embedded players, so a link the person pastes plays
  // in that player, inside Music. Only these address shapes are taken;
  // everything else is refused (no custom domains, no short links).
  // ---------- YouTube / YouTube Music and Spotify players (MU-YT, MU-SP, 2026-12-05) ----------
  // Same pattern: the service's own player, shown as it is. YouTube is
  // a Google service: an approved exception (Bible Part IX, YT-1), off
  // until the person turns it on. A video (vi "yt") or a playlist
  // (vi "ytl": PL..., a YouTube Music album OLAK5uy_..., a channel's
  // uploads UU...). Mixes (RD...) and private lists (LL, LM, WL) are
  // refused: the embedded player cannot play them.
  var YT_ID = /^[A-Za-z0-9_-]{11}$/, YT_LIST = /^(PL|OLAK5uy_|UU)[A-Za-z0-9_-]{10,70}$/;
  function ytUrl(s) {
    var m = /^https?:\/\/(?:(?:www|m|music)\.)?(youtube\.com|youtube-nocookie\.com|youtu\.be)(\/[^?#\s]*)?(\?[^#\s]*)?(#.*)?$/i.exec(s);
    if (!m) return null;
    var h = m[1].toLowerCase(), path = (m[2] || "/").replace(/\/+$/, "") || "/", q = {}, id = "", list = "";
    (m[3] || "").slice(1).split("&").forEach(function (kv) {
      var i = kv.indexOf("=");
      if (i > 0 && !q.hasOwnProperty(kv.slice(0, i))) { try { q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch (e) {} }
    });
    if (h === "youtu.be") id = path.slice(1);
    else if (path === "/watch") id = q.v || "";
    else if (path === "/playlist" || path === "/embed/videoseries") list = q.list || "";
    else {
      var p = /^\/(?:shorts|embed|live|v)\/([^/]+)$/.exec(path);
      if (p) id = p[1];
      else {
        // A channel's own page plays its uploads (UC... -> UU...).
        var c = /^\/channel\/UC([A-Za-z0-9_-]{22})$/.exec(path);
        if (c) list = "UU" + c[1];
      }
    }
    if (id) return YT_ID.test(id) ? { kind: "yt", vi: "yt", id: id, u: "https://www.youtube.com/watch?v=" + id } : null;
    if (list) return YT_LIST.test(list) ? { kind: "yt", vi: "ytl", id: list, u: "https://www.youtube.com/playlist?list=" + list } : null;
    return null;
  }
  // Spotify: open.spotify.com/<kind>/<22 letters> (also intl-xx/ and
  // embed/ addresses, and spotify:<kind>:<id>).
  var SP_KINDS = /^(track|album|playlist|artist|episode|show)$/;
  function spUrl(s) {
    var m = /^https?:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:embed\/)?([a-z]+)\/([A-Za-z0-9]{22})\/?(?:[?#][^\s]*)?$/i.exec(s) ||
      /^spotify:([a-z]+):([A-Za-z0-9]{22})$/i.exec(s);
    if (!m || !SP_KINDS.test(m[1].toLowerCase())) return null;
    var k = m[1].toLowerCase();
    return { kind: "sp", vi: "sp", sk: k, id: m[2], u: "https://open.spotify.com/" + k + "/" + m[2] };
  }
  // ---------- Deezer and Mixcloud players (MU-DZ, MU-MC, 2026-12-05) ----------
  // Same pattern again, each with its own switch (off by default).
  // Deezer: www.deezer.com/[xx/]<kind>/<number>. Its widget plays whole
  // songs only for a person signed in to Deezer in this browser, 30-second
  // previews otherwise. Mixcloud: www.mixcloud.com/<user>/<show>/ (DJ mixes
  // and radio shows, played whole in Mixcloud's widget).
  var DZ_KINDS = /^(track|album|playlist|artist|episode|show)$/;
  function dzUrl(s) {
    var m = /^https?:\/\/(?:www\.)?deezer\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?([a-z]+)\/(\d{1,15})\/?(?:[?#][^\s]*)?$/i.exec(s);
    if (!m || !DZ_KINDS.test(m[1].toLowerCase())) return null;
    var k = m[1].toLowerCase();
    return { kind: "dz", vi: "dz", dk: k, id: m[2], u: "https://www.deezer.com/" + k + "/" + m[2] };
  }
  var MC_RESERVED = /^(discover|search|upload|dashboard|settings|live|select|categories|genres|tag|tags|about|developers|pro|help|login|signup|logout|notifications|messages|player|widget|oembed|favorites|following|followers|playlists|uploads|stream|creators|careers|legal|privacy|terms|contact|socialauth)$/i;
  function mcUrl(s) {
    var m = /^https?:\/\/(?:www\.|m\.)?mixcloud\.com\/([A-Za-z0-9_-]{1,100})\/([A-Za-z0-9_%-]{1,300})\/?(?:[?#][^\s]*)?$/i.exec(s);
    if (!m || MC_RESERVED.test(m[1]) || MC_RESERVED.test(m[2]) || /%(?![0-9a-f]{2})/i.test(m[2])) return null;
    return { kind: "mc", vi: "mc", key: "/" + m[1] + "/" + m[2] + "/", u: "https://www.mixcloud.com/" + m[1] + "/" + m[2] + "/" };
  }
  var SC_RESERVED = /^(tracks|sets|albums|likes|reposts|popular-tracks|following|followers|comments|spotlight|playlists|toptracks)$/;
  // -> { kind "sc" | "bc", vi "sc" | "album" | "track", u canonical https page } | null
  function embedUrl(u) {
    if (typeof u !== "string" || u.length > 1000) return null;
    var y = ytUrl(u.trim()) || spUrl(u.trim()) || dzUrl(u.trim()) || mcUrl(u.trim());
    if (y) return y;
    var b = u.trim().split(/[?#]/)[0].replace(/\/+$/, ""), m;
    m = /^https?:\/\/(?:www\.|m\.)?soundcloud\.com\/([A-Za-z0-9_-]{1,100})\/(sets\/)?([A-Za-z0-9_-]{1,200})$/i.exec(b);
    if (m && !/^(discover|search|you|pages|stream|upload|charts|messages|notifications|settings|people|terms-of-use|imprint)$/i.test(m[1]) && (m[2] || !SC_RESERVED.test(m[3]))) {
      return { kind: "sc", vi: "sc", u: "https://soundcloud.com/" + m[1] + "/" + (m[2] ? "sets/" : "") + m[3] };
    }
    // An artist's own page (MU-EMB2): the widget plays its songs.
    m = /^https?:\/\/(?:www\.|m\.)?soundcloud\.com\/([A-Za-z0-9_-]{1,100})$/i.exec(b);
    if (m && !/^(discover|search|you|pages|stream|upload|charts|messages|notifications|settings|people|terms-of-use|imprint|oembed|mobile|login|signin|signup|logout|jobs|press|creators|pro|go|connect|apps|feed|home|tags|tracks|sets|playlists)$/i.test(m[1])) {
      return { kind: "sc", vi: "sc", u: "https://soundcloud.com/" + m[1] };
    }
    m = /^https?:\/\/([a-z0-9][a-z0-9-]{0,62})\.bandcamp\.com\/(album|track)\/([a-z0-9][a-z0-9-]{0,199})$/i.exec(b);
    if (m && !/^(www|daily|blog|get|f\d*|s\d*)$/i.test(m[1])) {
      return { kind: "bc", vi: m[2].toLowerCase(), u: "https://" + m[1].toLowerCase() + ".bandcamp.com/" + m[2].toLowerCase() + "/" + m[3].toLowerCase() };
    }
    return null;
  }
  var EM_ART = /^https:\/\/([a-z0-9]+\.sndcdn\.com|f\d\.bcbits\.com|i\.ytimg\.com|i\.scdn\.co|mosaic\.scdn\.co|image-cdn-[a-z]{2}\.spotifycdn\.com|(?:e-)?cdns?-images\.dzcdn\.net|thumbnailer\.mixcloud\.com)\/[A-Za-z0-9._\/-]{1,300}$/;
  function embedRef(r, o) {
    var e = embedUrl(r.u);
    if (!e || r.k.slice(0, 3) !== "em:" || r.vi !== e.vi) return o;
    if (e.kind === "bc" && !(typeof r.ai === "string" && /^\d{1,15}$/.test(r.ai))) return o;
    o.s = "em"; o.u = e.u; o.vi = e.vi;
    if (e.kind === "bc") o.ai = r.ai;
    if (typeof r.art === "string" && EM_ART.test(r.art)) o.art = r.art;
    return o;
  }
  function isEmbed(r) { return !!(r && r.s === "em" && embedRef(r, { k: r.k }).s === "em"); }
  function embedKind(r) { var v = r && r.vi; return v === "sc" ? "sc" : v === "yt" || v === "ytl" ? "yt" : v === "sp" ? "sp" : v === "dz" ? "dz" : v === "mc" ? "mc" : "bc"; }
  // YouTube's and Spotify's oEmbed answers (JSON) -> the ref, or null.
  // YouTube gives title, channel and cover; Spotify title and cover.
  function ytOembedUrl(pageUrl) { return "https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent(pageUrl); }
  function spOembedUrl(pageUrl) { return "https://open.spotify.com/oembed?url=" + encodeURIComponent(pageUrl); }
  function ytParse(j, pageUrl) {
    var e = embedUrl(pageUrl);
    if (!e || e.kind !== "yt" || !j || typeof j !== "object" || j.provider_name !== "YouTube") return null;
    var r = { k: "em:" + hash(e.u), s: "em", u: e.u, vi: e.vi, t: clean(j.title) || ytBare(pageUrl).t, a: clean(j.author_name) };
    if (typeof j.thumbnail_url === "string" && EM_ART.test(j.thumbnail_url)) r.art = j.thumbnail_url;
    return normRef(r);
  }
  function spParse(j, pageUrl) {
    var e = embedUrl(pageUrl);
    if (!e || e.kind !== "sp" || !j || typeof j !== "object" || j.provider_name !== "Spotify") return null;
    var r = { k: "em:" + hash(e.u), s: "em", u: e.u, vi: "sp", t: clean(j.title) || "Spotify", a: "" };
    if (e.sk === "album") r.al = r.t;
    if (typeof j.thumbnail_url === "string" && EM_ART.test(j.thumbnail_url)) r.art = j.thumbnail_url;
    return normRef(r);
  }
  // From the address alone (oEmbed unreachable): the player still plays.
  function ytBare(pageUrl) {
    var e = embedUrl(pageUrl);
    if (!e || e.kind !== "yt") return null;
    return normRef({ k: "em:" + hash(e.u), s: "em", u: e.u, vi: e.vi, t: (e.vi === "ytl" ? "YouTube playlist " : "YouTube ") + e.id, a: "" });
  }
  // Deezer's and Mixcloud's own open APIs (no key) -> the ref, or null.
  function dzApiUrl(pageUrl) { var e = embedUrl(pageUrl); return e && e.kind === "dz" ? "https://api.deezer.com/" + (e.dk === "show" ? "podcast" : e.dk) + "/" + e.id : ""; }
  function mcApiUrl(pageUrl) { var e = embedUrl(pageUrl); return e && e.kind === "mc" ? "https://api.mixcloud.com" + e.key : ""; }
  function artOf(list) { for (var i = 0; i < list.length; i++) if (typeof list[i] === "string" && EM_ART.test(list[i])) return list[i]; return ""; }
  function dzParse(j, pageUrl) {
    var e = embedUrl(pageUrl);
    if (!e || e.kind !== "dz" || !j || typeof j !== "object" || j.error || String(j.id) !== e.id) return null;
    var who = (j.artist && j.artist.name) || (j.creator && j.creator.name) || (j.podcast && j.podcast.title) || "";
    var r = { k: "em:" + hash(e.u), s: "em", u: e.u, vi: "dz", t: clean(j.title || j.name) || "Deezer " + e.dk, a: clean(e.dk === "artist" ? j.name : who) };
    if (e.dk === "album") r.al = r.t;
    else if (j.album && j.album.title) r.al = clean(j.album.title);
    if (e.dk === "track" && +j.duration > 0) r.d = +j.duration;
    var art = artOf([j.cover_medium, j.picture_medium, j.album && j.album.cover_medium, j.podcast && j.podcast.picture_medium]);
    if (art) r.art = art;
    return normRef(r);
  }
  function mcParse(j, pageUrl) {
    var e = embedUrl(pageUrl);
    if (!e || e.kind !== "mc" || !j || typeof j !== "object" || typeof j.key !== "string" || j.key.toLowerCase() !== e.key.toLowerCase()) return null;
    var r = { k: "em:" + hash(e.u), s: "em", u: e.u, vi: "mc", t: clean(j.name) || "Mixcloud", a: clean(j.user && (j.user.name || j.user.username)) };
    if (+j.audio_length > 0) r.d = +j.audio_length;
    var art = artOf([j.pictures && j.pictures.large, j.pictures && j.pictures.medium]);
    if (art) r.art = art;
    return normRef(r);
  }
  function dzBare(pageUrl) {
    var e = embedUrl(pageUrl);
    if (!e || e.kind !== "dz") return null;
    return normRef({ k: "em:" + hash(e.u), s: "em", u: e.u, vi: "dz", t: "Deezer " + e.dk + " " + e.id, a: "" });
  }
  function mcBare(pageUrl) {
    var e = embedUrl(pageUrl);
    if (!e || e.kind !== "mc") return null;
    var t = "";
    try { t = decodeURIComponent(e.key.split("/")[2]).replace(/-/g, " "); } catch (x) { t = "Mixcloud"; }
    return normRef({ k: "em:" + hash(e.u), s: "em", u: e.u, vi: "mc", t: t, a: e.key.split("/")[1] });
  }
  // Search without a key: Deezer songs and albums, Mixcloud shows.
  function dzSearchUrl(q, what) {
    if (typeof q !== "string" || !q.trim() || q.length > 200) return "";
    return "https://api.deezer.com/search" + (what === "album" ? "/album" : what === "artist" ? "/artist" : "") + "?limit=" + (what === "track" || !what ? 20 : 10) + "&q=" + encodeURIComponent(q.trim());
  }
  function mcSearchUrl(q) {
    if (typeof q !== "string" || !q.trim() || q.length > 200) return "";
    return "https://api.mixcloud.com/search/?type=cloudcast&limit=20&q=" + encodeURIComponent(q.trim());
  }
  function dzSearchParse(j) {
    var out = [];
    (j && Array.isArray(j.data) ? j.data : []).forEach(function (x) {
      if (!x || out.length >= 20 || !/^(track|album|artist)$/.test(x.type) || !/^\d{1,15}$/.test(String(x.id))) return;
      var r = dzParse(x, "https://www.deezer.com/" + x.type + "/" + x.id);
      if (r) out.push(r);
    });
    return out;
  }
  function mcSearchParse(j) {
    var out = [];
    (j && Array.isArray(j.data) ? j.data : []).forEach(function (x) {
      if (!x || out.length >= 20 || typeof x.key !== "string") return;
      var r = mcParse(x, "https://www.mixcloud.com" + x.key);
      if (r) out.push(r);
    });
    return out;
  }
  function spBare(pageUrl) {
    var e = embedUrl(pageUrl);
    if (!e || e.kind !== "sp") return null;
    return normRef({ k: "em:" + hash(e.u), s: "em", u: e.u, vi: "sp", t: "Spotify " + e.sk, a: "" });
  }
  function deEnt(s) {
    return String(s).replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
      .replace(/&#(\d{1,7});/g, function (x, n) { n = +n; return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ""; })
      .replace(/&amp;/g, "&");
  }
  function metaOf(html, prop) {
    var re = new RegExp('<meta\\s+(?:property|name)="' + prop.replace(/[.:]/g, "\\$&") + '"\\s+content="([^"]{0,2000})"', "i");
    var m = re.exec(html);
    if (!m) { re = new RegExp('<meta\\s+content="([^"]{0,2000})"\\s+(?:property|name)="' + prop.replace(/[.:]/g, "\\$&") + '"', "i"); m = re.exec(html); }
    return m ? deEnt(m[1]) : "";
  }
  // A Bandcamp album or song page (HTML, read through the relay) ->
  // the ref, or null. Reads only the page's own embed id and its
  // title, artist and cover meta tags.
  function bcParse(html, pageUrl) {
    var e = embedUrl(pageUrl);
    if (!e || e.kind !== "bc" || typeof html !== "string") return null;
    var id = "", props = metaOf(html, "bc-page-properties");
    try { var j = JSON.parse(props); if (j && /^[at]$/.test(j.item_type) && /^\d{1,15}$/.test(String(j.item_id)) && (j.item_type === "a") === (e.vi === "album")) id = String(j.item_id); } catch (x) {}
    if (!id) { var v = /EmbeddedPlayer\/(?:v=2\/)?(album|track)=(\d{1,15})/.exec(metaOf(html, "og:video") || ""); if (v && v[1] === e.vi) id = v[2]; }
    if (!id) return null;
    var title = clean(metaOf(html, "og:title")), t0 = title, a = "";
    var by = /^(.*), by (.+)$/.exec(title);
    if (by) { t0 = by[1]; a = by[2]; }
    var r = { k: "em:" + hash(e.u), s: "em", u: e.u, vi: e.vi, ai: id, t: clean(t0) || "?", a: clean(a) };
    if (e.vi === "album") r.al = r.t;
    var art = metaOf(html, "og:image");
    if (EM_ART.test(art)) r.art = art;
    return normRef(r);
  }
  // SoundCloud's oEmbed answer (JSON) -> the ref, or null.
  function scParse(j, pageUrl) {
    var e = embedUrl(pageUrl);
    if (!e || e.kind !== "sc" || !j || typeof j !== "object" || j.provider_name !== "SoundCloud") return null;
    var a = clean(j.author_name), t0 = clean(j.title);
    var suf = a ? " by " + a : "";
    if (suf && t0.length > suf.length && t0.slice(-suf.length) === suf) t0 = t0.slice(0, -suf.length);
    var r = { k: "em:" + hash(e.u), s: "em", u: e.u, vi: "sc", t: t0 || e.u.split("/").pop(), a: a };
    if (typeof j.thumbnail_url === "string" && EM_ART.test(j.thumbnail_url)) r.art = j.thumbnail_url;
    return normRef(r);
  }
  // A ref from the address alone (when the details cannot be read):
  // SoundCloud only, since a Bandcamp player needs the page's id.
  function scBare(pageUrl) {
    var e = embedUrl(pageUrl);
    if (!e || e.kind !== "sc") return null;
    var p = e.u.split("/");
    return normRef({ k: "em:" + hash(e.u), s: "em", u: e.u, vi: "sc", t: p.pop().replace(/-/g, " "), a: p[3] });
  }
  // MU-EMB3: a name typed in Search -> the addresses a band of that
  // name would have (name.bandcamp.com, soundcloud.com/name): the name
  // run together, and with hyphens when it has several words. Neither
  // service can be searched, so only these exact addresses are tried.
  function nameSlugs(q) {
    if (typeof q !== "string") return [];
    q = q.trim();
    if (q.length < 2 || q.length > 60 || /[\/:@]/.test(q)) return [];
    var w = fold(q).replace(/&/g, " and ").split(/[^a-z0-9]+/).filter(Boolean);
    if (!w.length || w.length > 6) return [];
    var out = [w.join("")];
    if (w.length > 1) out.push(w.join("-"));
    return out.filter(function (x, i) { return x.length >= 2 && x.length <= 63 && out.indexOf(x) === i; });
  }
  // More addresses to try when the exact name has no page (MU-EMB3b):
  // "the" added or dropped, and the usual endings (band, music, official).
  function nameMore(q) {
    var ex = nameSlugs(q);
    if (!ex.length) return [];
    var w = fold(q).replace(/&/g, " and ").split(/[^a-z0-9]+/).filter(Boolean), out = [];
    var base = w[0] === "the" && w.length > 1 ? w.slice(1) : ["the"].concat(w);
    out.push(base.join(""));
    ["band", "music", "official"].forEach(function (x) { if (w[w.length - 1] !== x) out.push(w.join("") + x); });
    return out.filter(function (x, i) { return x.length >= 2 && x.length <= 63 && ex.indexOf(x) < 0 && out.indexOf(x) === i; });
  }
  // A page found under another address belongs to the artist only when
  // its name, letters and digits only, is the typed name (or with "the").
  function sameName(a, q) {
    // Greek letters count too (MU-YT3: «Μάλαμας» was never the same as anything).
    var k = function (x) { return fold(String(x || "")).replace(/&/g, "and").replace(/^the\s+/, "").replace(/[^a-z0-9\u03b1-\u03c9]+/g, ""); };
    return !!k(q) && k(a) === k(q);
  }
  // Wikidata (CC0) keeps an artist's Bandcamp (P3283) and SoundCloud
  // (P3040) ids, even when they differ from the name.
  var WD_API = "https://www.wikidata.org/w/api.php?";
  // A name worth looking up by name (any script, unlike nameSlugs).
  function nameOk(q) {
    if (typeof q !== "string") return false;
    q = q.trim();
    return q.length >= 2 && q.length <= 60 && !/[\/:@]/.test(q) && /[a-z0-9\u03b1-\u03c9]/.test(fold(q));
  }
  function wdFindUrl(q, lang) {
    if (!nameOk(q)) return "";
    return WD_API + "action=wbsearchentities&type=item&limit=7&format=json&origin=*&language=" + (/^[a-z]{2}$/.test(lang || "") ? lang : "en") + "&uselang=en&search=" + encodeURIComponent(q.trim());
  }
  // The search answer -> ids of the items whose label or alias is the name.
  function wdHits(j, q) {
    var l = j && Array.isArray(j.search) ? j.search : [], out = [];
    l.forEach(function (x) {
      if (!x || !/^Q[1-9]\d{0,11}$/.test(x.id || "") || out.length >= 6) return;
      var m = x.match && x.match.text || x.label;
      if (sameName(m, q) || sameName(x.label, q)) out.push(x.id);
    });
    return out;
  }
  function wdClaimsUrl(ids) {
    ids = (ids || []).filter(function (x) { return /^Q[1-9]\d{0,11}$/.test(x); }).slice(0, 6);
    return ids.length ? WD_API + "action=wbgetentities&props=claims&format=json&origin=*&ids=" + ids.join("|") : "";
  }
  // wbgetentities answer -> { bc: [subdomains], sc: [profile names] }, in
  // the order of ids (the best match first).
  function wdEmbedIds(j, ids) {
    var out = { bc: [], sc: [], yt: [], sp: [] }, es = j && j.entities || {};
    (ids || []).forEach(function (id) {
      var c = es[id] && es[id].claims || {};
      var vals = function (p) {
        return (Array.isArray(c[p]) ? c[p] : []).map(function (x) {
          var v = x && x.mainsnak && x.mainsnak.datavalue && x.mainsnak.datavalue.value;
          return x && x.rank !== "deprecated" && typeof v === "string" ? v.trim() : "";
        });
      };
      vals("P3283").forEach(function (v) { v = v.toLowerCase(); if (/^[a-z0-9][a-z0-9-]{0,62}$/.test(v) && out.bc.indexOf(v) < 0 && out.bc.length < 3) out.bc.push(v); });
      vals("P3040").forEach(function (v) { if (/^[A-Za-z0-9_-]{1,100}$/.test(v) && embedUrl("https://soundcloud.com/" + v) && out.sc.indexOf(v) < 0 && out.sc.length < 3) out.sc.push(v); });
      // MU-YT2 / MU-SP1: the YouTube channel (P2397) and Spotify artist (P1902) ids.
      vals("P2397").forEach(function (v) { if (/^UC[A-Za-z0-9_-]{22}$/.test(v) && out.yt.indexOf(v) < 0 && out.yt.length < 2) out.yt.push(v); });
      vals("P1902").forEach(function (v) { if (/^[A-Za-z0-9]{22}$/.test(v) && out.sp.indexOf(v) < 0 && out.sp.length < 2) out.sp.push(v); });
    });
    return out;
  }
  // MU-YT3: songs and albums on YouTube without a key. Wikidata keeps
  // the YouTube video (P1651) of many songs and music videos and the
  // YouTube playlist (P4300) of many albums. search = the
  // wbsearchentities answer (labels, descriptions), claims = the
  // wbgetentities answer for ids (the items named like the search).
  // -> { vids: [em refs], lists: [em refs] }, best match first.
  function wdYtMedia(search, claims, ids) {
    var out = { vids: [], lists: [] }, seen = {}, es = claims && claims.entities || {}, info = {};
    (search && Array.isArray(search.search) ? search.search : []).forEach(function (x) { if (x && x.id) info[x.id] = x; });
    (ids || []).forEach(function (id) {
      var c = es[id] && es[id].claims || {}, x = info[id] || {};
      var t = clean(x.label || "").slice(0, 200), d = clean(x.description || "").slice(0, 120);
      var vals = function (p) {
        return (Array.isArray(c[p]) ? c[p] : []).filter(function (v) { return v && v.rank !== "deprecated"; }).map(function (v) {
          var s = v.mainsnak && v.mainsnak.datavalue && v.mainsnak.datavalue.value;
          return typeof s === "string" ? s.trim() : "";
        });
      };
      vals("P1651").forEach(function (v) {
        if (!YT_ID.test(v) || seen[v] || out.vids.length >= 8) return;
        seen[v] = 1;
        var u = "https://www.youtube.com/watch?v=" + v, r = normRef({ k: "em:" + hash(u), s: "em", u: u, vi: "yt", t: t || "YouTube", a: d });
        if (r) out.vids.push(r);
      });
      vals("P4300").forEach(function (v) {
        if (!YT_LIST.test(v) || /^UU/.test(v) || seen[v] || out.lists.length >= 3) return;
        seen[v] = 1;
        var u = "https://www.youtube.com/playlist?list=" + v, r = normRef({ k: "em:" + hash(u), s: "em", u: u, vi: "ytl", t: t || "YouTube", a: d });
        if (r) out.lists.push(r);
      });
    });
    return out;
  }
  // A Bandcamp artist's own page (name.bandcamp.com, read once through
  // the relay) -> { n name, u, art?, items [refs] }: every album and
  // song in its grid, each with the player id the grid carries, so no
  // further page is read. A page that is itself one release (an artist
  // with one album) gives that release. Anything else -> null.
  function bcBand(html, slug) {
    if (typeof html !== "string" || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(slug || "")) return null;
    var base = "https://" + slug + ".bandcamp.com";
    var ou = metaOf(html, "og:url").split(/[?#]/)[0].replace(/\/+$/, "").toLowerCase();
    if (ou.indexOf(base) !== 0) return null;
    var ty = metaOf(html, "og:type"), name = clean(metaOf(html, "og:title"), 200), art = metaOf(html, "og:image");
    var band = { n: name || slug, u: base, items: [] };
    if (EM_ART.test(art)) band.art = art;
    if (ty === "album" || ty === "song") {
      var one = bcParse(html, ou);
      if (!one) return null;
      band.n = one.a || band.n;
      band.items.push(one);
      return band;
    }
    if (ty !== "band") return null;
    var seen = {};
    var add = function (vi, id, path, title, img, by) {
      id = String(id);
      if (!/^\d{1,15}$/.test(id) || seen[vi + id] || band.items.length >= 200) return;
      var e = embedUrl(base + path);
      if (!e || e.kind !== "bc" || e.vi !== vi) return;
      var r = { k: "em:" + hash(e.u), s: "em", u: e.u, vi: vi, ai: id, t: clean(deEnt(title || ""), 200) || "?", a: clean(by || "", 200) || band.n };
      if (vi === "album") r.al = r.t;
      if (typeof img === "string" && EM_ART.test(img)) r.art = img;
      r = normRef(r);
      if (r) { seen[vi + id] = 1; band.items.push(r); }
    };
    var re = /<li\s+data-item-id="(album|track)-(\d{1,15})"[\s\S]{0,600}?<a\s+href="(\/(?:album|track)\/[a-z0-9-]{1,200})"[\s\S]{0,800}?<\/li>/gi, m;
    while ((m = re.exec(html))) {
      var blk = m[0];
      var im = /data-original="([^"]+)"/.exec(blk) || /<img\s+src="([^"]+)"/.exec(blk);
      var tm = /<p class="title">([\s\S]{0,600}?)<\/p>/.exec(blk);
      var tt = tm ? tm[1].replace(/<span class="artist-override">[\s\S]*?<\/span>/g, "").replace(/<[^>]*>/g, " ") : "";
      var bm = tm && /<span class="artist-override">([\s\S]{0,300}?)<\/span>/.exec(tm[1]);
      add(m[1].toLowerCase(), m[2], m[3].toLowerCase(), tt, im && im[1], bm ? deEnt(bm[1].replace(/<[^>]*>/g, " ")) : "");
    }
    var ci = /data-client-items="([^"]{2,400000})"/.exec(html), list = null;
    if (ci) { try { list = JSON.parse(deEnt(ci[1])); } catch (x) {} }
    if (Array.isArray(list)) list.forEach(function (x) {
      if (!x || (x.type !== "album" && x.type !== "track") || typeof x.page_url !== "string") return;
      var img = /^\d{1,15}$/.test(String(x.art_id)) ? "https://f4.bcbits.com/img/a" + x.art_id + "_2.jpg" : "";
      add(x.type, x.id, x.page_url.toLowerCase(), String(x.title || ""), img, typeof x.artist === "string" ? x.artist : "");
    });
    return band.items.length ? band : null;
  }
  function scOembedUrl(pageUrl) { return "https://soundcloud.com/oembed?format=json&url=" + encodeURIComponent(pageUrl); }
  // The player's address. o = { dark: bool, color: "rrggbb", small: bool
  // (a phone: a Bandcamp album without its track list, a SoundCloud
  // playlist at a song's height) }
  function embedSrc(r, o) {
    o = o || {};
    if (!isEmbed(r)) return "";
    var col = /^[0-9a-f]{6}$/i.test(o.color || "") ? o.color.toLowerCase() : "";
    var e = embedUrl(r.u);
    if (e && e.kind === "yt") {
      // o.yt "acct": youtube.com, with the person's own sign-in in this
      // browser (Premium plays without ads); otherwise youtube-nocookie.com.
      // enablejsapi lets Music pause it and go on to the next video.
      var base = o.yt === "acct" ? "https://www.youtube.com/embed/" : "https://www.youtube-nocookie.com/embed/";
      var org = /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(o.origin || "") ? "&origin=" + encodeURIComponent(o.origin) : "";
      return base + (e.vi === "ytl" ? "videoseries?list=" + e.id + "&" : e.id + "?") + "autoplay=1&enablejsapi=1&playsinline=1&rel=0" + org;
    }
    if (e && e.kind === "sp") return "https://open.spotify.com/embed/" + e.sk + "/" + e.id + (o.dark ? "?theme=0" : "");
    if (e && e.kind === "dz") {
      return "https://widget.deezer.com/widget/" + (o.dark ? "dark" : "light") + "/" + e.dk + "/" + e.id +
        "?autoplay=true&radius=true&tracklist=" + (dzList(r) && !o.small ? "true" : "false") + (col ? "&color=" + col : "");
    }
    if (e && e.kind === "mc") {
      return "https://player-widget.mixcloud.com/widget/iframe/?hide_cover=1&hide_artwork=1&autoplay=1" + (o.dark ? "" : "&light=1") + "&feed=" + encodeURIComponent(e.key);
    }
    if (r.vi === "sc") {
      return "https://w.soundcloud.com/player/?url=" + encodeURIComponent(r.u) + (col ? "&color=%23" + col : "") +
        "&auto_play=true&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=false";
    }
    return "https://bandcamp.com/EmbeddedPlayer/" + r.vi + "=" + r.ai + "/size=large/bgcol=" + (o.dark ? "333333" : "ffffff") +
      "/linkcol=" + (col || "0687f5") + "/tracklist=" + (r.vi === "album" && !o.small ? "true" : "false") + "/artwork=small/transparent=true/";
  }
  // A SoundCloud playlist or an artist's page lists songs, like a Bandcamp album.
  function scList(r) { return /\/sets\//.test(r.u || "") || /^https:\/\/soundcloud\.com\/[^/]+$/.test(r.u || ""); }
  // A Spotify album, playlist, artist page or show lists its songs.
  function spList(r) { var e = embedUrl(r && r.u); return !!(e && e.kind === "sp" && !/^(track|episode)$/.test(e.sk)); }
  // A Deezer album, playlist, artist or podcast lists its songs.
  function dzList(r) { var e = embedUrl(r && r.u); return !!(e && e.kind === "dz" && !/^(track|episode)$/.test(e.dk)); }
  // YouTube: 0 = the frame keeps 16:9 by its width (music.css .emb-video).
  function embedHeight(r, small) {
    if (r.vi === "yt" || r.vi === "ytl") return 0;
    if (r.vi === "sp") return small || !spList(r) ? 152 : 352;
    if (r.vi === "dz") return small || !dzList(r) ? 150 : 360;
    if (r.vi === "mc") return 120;
    return small ? (r.vi === "sc" ? 166 : 120) : r.vi === "sc" ? (scList(r) ? 340 : 166) : r.vi === "album" ? 400 : 120;
  }
  // Only these players grow: a Bandcamp album, a SoundCloud playlist or artist page, a Spotify list.
  function embedGrows(r) { return !!r && (r.vi === "album" || (r.vi === "sc" && scList(r)) || (r.vi === "sp" && spList(r)) || (r.vi === "dz" && dzList(r))); }
  // The origin a YouTube frame's messages come from.
  function ytOrigin(acct) { return acct ? "https://www.youtube.com" : "https://www.youtube-nocookie.com"; }
  // YouTube player messages (enablejsapi): a JSON string -> "ended" |
  // "playing" | "" . Only the two documented forms are read.
  function ytEvent(data) {
    var j = null;
    if (typeof data === "string" && data.length < 20000) { try { j = JSON.parse(data); } catch (e) {} }
    else if (data && typeof data === "object") j = data;
    if (!j || typeof j !== "object") return "";
    var st = j.event === "onStateChange" ? j.info : j.event === "infoDelivery" && j.info && typeof j.info === "object" ? j.info.playerState : undefined;
    return st === 0 ? "ended" : st === 1 ? "playing" : "";
  }
  function ytCommand(func) { return JSON.stringify({ event: "command", func: func, args: [], id: "oros-music", channel: "widget" }); }
  // MU-YT2: search with the person's own YouTube Data API key (search.list,
  // music videos and playlists). The key goes only to googleapis.com.
  function ytKeyOk(k) { return typeof k === "string" && /^AIza[0-9A-Za-z_-]{35}$/.test(k.trim()); }
  function ytSearchUrl(q, key) {
    if (typeof q !== "string" || !q.trim() || q.length > 200 || !ytKeyOk(key || "")) return "";
    return "https://www.googleapis.com/youtube/v3/search?part=snippet&maxResults=20&safeSearch=moderate&type=video&videoCategoryId=10&videoEmbeddable=true&q=" +
      encodeURIComponent(q.trim()) + "&key=" + encodeURIComponent(key.trim());
  }
  function ytSearchParse(j) {
    var out = [];
    (j && Array.isArray(j.items) ? j.items : []).forEach(function (x) {
      var id = x && x.id && x.id.videoId, sn = x && x.snippet || {};
      if (!YT_ID.test(id || "") || out.length >= 20) return;
      var u = "https://www.youtube.com/watch?v=" + id;
      var r = { k: "em:" + hash(u), s: "em", u: u, vi: "yt", t: deEnt(clean(sn.title)) || "YouTube " + id, a: deEnt(clean(sn.channelTitle)) };
      var th = sn.thumbnails && (sn.thumbnails.medium || sn.thumbnails.default);
      if (th && typeof th.url === "string" && EM_ART.test(th.url)) r.art = th.url;
      r = normRef(r);
      if (r) out.push(r);
    });
    return out;
  }
  // In a list, the YouTube videos from the one tapped on, in order (MU-YT1).
  function ytRun(rows, idx) {
    var out = [];
    for (var i = Math.max(0, idx); i < (rows || []).length && out.length < 500; i++) {
      var x = rows[i] && rows[i]._ref ? rows[i]._ref : rows[i];
      if (isEmbed(x) && x.vi === "yt") out.push(x);
    }
    return out;
  }
  function isServer(r) { return !!(r && r.s === "sv" && SH_RE.test(r.sh) && svId(r.ii, 1000)); }
  // Listening history on this device: { c: {k: plays}, r: [item] recent, l: {k: last ms} }
  function addPlay(h, item, now) {
    h = h && typeof h === "object" ? h : {};
    var c = h.c && typeof h.c === "object" ? h.c : {}, l = h.l && typeof h.l === "object" ? h.l : {};
    var r = Array.isArray(h.r) ? h.r.filter(function (x) { return x && x.k !== item.k; }) : [];
    c[item.k] = (c[item.k] || 0) + 1;
    l[item.k] = now;
    r.unshift(refOf(item));
    r = r.slice(0, 50);
    var keys = Object.keys(c);
    if (keys.length > LIM.hist) {
      keys.sort(function (x, y) { return (l[y] || 0) - (l[x] || 0); }).slice(LIM.hist).forEach(function (k) { delete c[k]; delete l[k]; });
    }
    return { c: c, r: r, l: l };
  }
  function fmtTime(s) {
    s = Math.max(0, Math.floor(+s || 0));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h ? h + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (x < 10 ? "0" : "") + x;
  }

  // ---------- 10. Lyrics (.lrc, LRCLIB) ----------
  // LRC: "[mm:ss.xx]line" (several stamps on one line allowed),
  // [offset:+ms], header tags ([ar:], [ti:]…) and word stamps
  // <mm:ss.xx> (dropped). → { lines: [{ t seconds, s text }] sorted,
  // or [] when the text has no stamps; plain: the text without stamps }
  var LRC_TS = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
  function parseLrc(text) {
    text = String(text || "").replace(/\r\n?/g, "\n").slice(0, 200000);
    var lines = [], plain = [], off = 0;
    text.split("\n").forEach(function (raw) {
      var ln = raw.trim(), m;
      var head = /^\[([a-z#]+):(.*)\]$/i.exec(ln);
      if (head && !/^\d/.test(head[1])) { if (head[1].toLowerCase() === "offset") off = parseInt(head[2], 10) || 0; return; }
      var stamps = [], last = 0;
      LRC_TS.lastIndex = 0;
      while ((m = LRC_TS.exec(ln)) && m.index === last) {
        var frac = m[3] ? +m[3] / Math.pow(10, m[3].length) : 0;
        stamps.push(+m[1] * 60 + +m[2] + frac);
        last = LRC_TS.lastIndex;
      }
      var body = ln.slice(last).replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, "").replace(/\s+/g, " ").trim();
      if (stamps.length) stamps.forEach(function (t) { lines.push({ t: t, s: body }); });
      plain.push(body);
    });
    if (lines.length) {
      lines.forEach(function (x) { x.t = Math.max(0, Math.round((x.t - off / 1000) * 100) / 100); });
      lines.sort(function (a, b) { return a.t - b.t; });
    }
    // Plain text: no runs of empty lines, none at the ends.
    var p = plain.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    return { lines: lines, plain: p };
  }
  // Index of the line sung at t (seconds), -1 before the first.
  function lrcAt(lines, t) {
    var lo = 0, hi = (lines || []).length - 1, at = -1;
    while (lo <= hi) { var mid = (lo + hi) >> 1; if (lines[mid].t <= t + 0.05) { at = mid; lo = mid + 1; } else hi = mid - 1; }
    return at;
  }
  // The best LRCLIB search hit for a song: same title and artist
  // (folded), duration within 3 s when both are known; synced first.
  function lrclibPick(list, item) {
    var t = fold(item.t), a = fold(item.a), best = null, bestScore = -1;
    (Array.isArray(list) ? list : []).forEach(function (x) {
      if (!x || typeof x !== "object") return;
      if (fold(x.trackName || x.name) !== t) return;
      var xa = fold(x.artistName);
      if (a && xa !== a && xa.indexOf(a) < 0 && a.indexOf(xa) < 0) return;
      var dd = item.d && x.duration ? Math.abs(item.d - x.duration) : 0;
      if (dd > 3) return;
      var sc = (x.syncedLyrics ? 4 : 0) + (x.plainLyrics ? 2 : 0) + (x.instrumental ? 1 : 0) - dd / 10;
      if (sc > bestScore) { best = x; bestScore = sc; }
    });
    return best;
  }

  // ---------- 11. Sound: equalizer, volume normalisation, settings ----------
  var EQ_HZ = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  var EQ_PRESETS = {
    flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    bass: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
    treble: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
    vocal: [-2, -2, -1, 1, 3, 4, 3, 1, 0, -1],
    rock: [4, 3, 2, 0, -1, -1, 1, 2, 3, 4],
    pop: [-1, 1, 3, 4, 3, 0, -1, -1, 1, 2],
    jazz: [3, 2, 1, 2, -1, -1, 0, 1, 2, 3],
    classical: [3, 2, 1, 0, 0, 0, -1, -1, 1, 3],
    electronic: [5, 4, 1, 0, -2, 1, 0, 1, 4, 5],
    loud: [5, 3, 0, 0, -1, 0, 0, 0, 3, 5],
    small: [6, 5, 3, 1, 0, 0, 0, 0, -1, -2],
    night: [-3, -2, -1, 0, 0, 0, 0, -1, -2, -3]
  };
  var SLEEP_MIN = [5, 10, 15, 30, 45, 60, 90];
  // Device-local sound settings ("oros-music-sound"): eq { on, p preset
  // | "custom", g [10 dB] }, xf crossfade seconds (0 = off, up to 12),
  // gap preload the next song (gapless), rg "off"|"auto"|"track"|
  // "album", pre dB added to ReplayGain (-6 … +6).
  // AUDIO-1 K5: playback speeds of the full player; anything else is 1.
  var RATES = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
  function normRate(r) { r = +r; return RATES.indexOf(r) >= 0 ? r : 1; }
  function normSound(o) {
    o = o && typeof o === "object" ? o : {};
    var e = o.eq && typeof o.eq === "object" ? o.eq : {};
    var p = typeof e.p === "string" && (EQ_PRESETS[e.p] || e.p === "custom") ? e.p : "flat";
    var g = Array.isArray(e.g) && e.g.length === EQ_HZ.length ? e.g.map(function (x) { x = Math.round(+x * 2) / 2; return isFinite(x) ? Math.max(-12, Math.min(12, x)) : 0; })
      : (EQ_PRESETS[p] || EQ_PRESETS.flat).slice();
    var xf = Math.round(+o.xf);
    return {
      eq: { on: e.on ? 1 : 0, p: p, g: g },
      xf: isFinite(xf) ? Math.max(0, Math.min(12, xf)) : 0,
      gap: o.gap === 0 ? 0 : 1,
      rg: ["off", "auto", "track", "album"].indexOf(o.rg) >= 0 ? o.rg : "auto",
      pre: isFinite(+o.pre) ? Math.max(-6, Math.min(6, Math.round(+o.pre))) : 0
    };
  }
  // Volume factor for a song's ReplayGain: track or album gain (auto =
  // album when the queue plays an album), plus pre-amp, kept under the
  // peak so it never clips; 1 when the song has no gain tags.
  function rgFactor(rg, mode, fromAlbum, pre) {
    if (!rg || typeof rg !== "object" || mode === "off") return 1;
    var useAlbum = mode === "album" || (mode === "auto" && fromAlbum);
    var g = useAlbum && typeof rg.ag === "number" ? rg.ag : typeof rg.tg === "number" ? rg.tg : rg.ag;
    var pk = useAlbum && typeof rg.ap === "number" ? rg.ap : typeof rg.tp === "number" ? rg.tp : rg.ap;
    if (typeof g !== "number" || !isFinite(g)) return 1;
    var f = Math.pow(10, (g + (+pre || 0)) / 20);
    if (typeof pk === "number" && pk > 0) f = Math.min(f, 1 / pk);
    return Math.max(0.05, Math.min(4, f));
  }
  // Pre-amp (dB) that keeps an equalizer curve from clipping.
  function eqPreamp(g) {
    var mx = 0;
    (g || []).forEach(function (x) { if (x > mx) mx = x; });
    return -mx;
  }
  // Crossfade gain curves (equal power): out at x, in at x (0…1).
  function fadeOut(x) { x = Math.max(0, Math.min(1, x)); return Math.cos(x * Math.PI / 2); }
  function fadeIn(x) { x = Math.max(0, Math.min(1, x)); return Math.sin(x * Math.PI / 2); }

  // ---------- 12. Listening stats (recap, mixes) ----------
  // Device-local "oros-music-stats", written once per counted play:
  // { last ms, y: { "YYYY": { n plays, s seconds, m [12] plays per
  // month, k { key: plays }, i { key: ref }, a { artist fold:
  // [name, plays] } } } }. The 600 most played songs and 300 artists
  // are kept per year, for the last 5 years.
  var STAT = { songs: 600, artists: 300, years: 5 };
  function emptyYear() { return { n: 0, s: 0, m: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], k: {}, i: {}, a: {} }; }
  function normStats(o) {
    o = o && typeof o === "object" ? o : {};
    var out = { last: isStamp(o.last) ? o.last : 0, y: {} };
    var ys = o.y && typeof o.y === "object" ? o.y : {};
    Object.keys(ys).filter(function (y) { return /^\d{4}$/.test(y); }).sort().slice(-STAT.years).forEach(function (y) {
      var Y = ys[y] && typeof ys[y] === "object" ? ys[y] : {}, r = emptyYear();
      r.n = Math.max(0, Math.round(+Y.n) || 0);
      r.s = Math.max(0, Math.round(+Y.s) || 0);
      if (Array.isArray(Y.m) && Y.m.length === 12) r.m = Y.m.map(function (x) { return Math.max(0, Math.round(+x) || 0); });
      var k = Y.k && typeof Y.k === "object" ? Y.k : {}, i = Y.i && typeof Y.i === "object" ? Y.i : {};
      Object.keys(k).forEach(function (key) { var ref = normRef(i[key]); if (ref && ref.k === key && +k[key] > 0) { r.k[key] = Math.round(+k[key]); r.i[key] = ref; } });
      var a = Y.a && typeof Y.a === "object" ? Y.a : {};
      Object.keys(a).forEach(function (f) { var x = a[f]; if (Array.isArray(x) && clean(x[0]) && +x[1] > 0) r.a[f] = [clean(x[0]), Math.round(+x[1])]; });
      out.y[y] = r;
    });
    return out;
  }
  // One counted play of `item` (secs listened) at `now`.
  function addStat(st, item, secs, now) {
    st = st && st.y ? st : normStats(st);
    var d = new Date(now), y = String(d.getFullYear());
    var Y = st.y[y] || (st.y[y] = emptyYear());
    var ref = normRef(refOf(item));
    if (!ref) return st;
    Y.n++;
    Y.s += Math.max(0, Math.min(3600, Math.round(+secs || 0)));
    Y.m[d.getMonth()]++;
    Y.k[ref.k] = (Y.k[ref.k] || 0) + 1;
    Y.i[ref.k] = ref;
    var af = fold(ref.a);
    if (af) Y.a[af] = [ref.a, ((Y.a[af] && Y.a[af][1]) || 0) + 1];
    var trim = function (map, max, cnt, also) {
      var keys = Object.keys(map);
      if (keys.length <= max) return;
      keys.sort(function (p, q) { return cnt(map[q]) - cnt(map[p]); }).slice(max).forEach(function (x) { delete map[x]; if (also) delete also[x]; });
    };
    trim(Y.k, STAT.songs, function (v) { return v; }, Y.i);
    trim(Y.a, STAT.artists, function (v) { return v[1]; });
    var years = Object.keys(st.y).sort();
    while (years.length > STAT.years) delete st.y[years.shift()];
    st.last = now;
    return st;
  }

  // ---------- Recovery of a stream that stopped (host.js) ----------
  // Jamendo's audio addresses are signed and go stale after a while, so
  // a long queue can reach a song whose address no longer plays. The
  // track id is in the address ("trackid=") or the page ("/track/<id>");
  // radios have none (their address does not go stale).
  function jmTrackId(item) {
    if (!item || item.s !== "jm") return "";
    var m = /[?&]trackid=([0-9]{1,12})(&|$)/.exec(String(item.u || ""));
    if (m) return m[1];
    m = /^https:\/\/(?:www\.)?jamendo\.com\/track\/([0-9]{1,12})(\/|$)/.exec(String(item.pg || ""));
    return m ? m[1] : "";
  }
  // The fresh https audio address of track `id` in a Jamendo tracks
  // answer, else "".
  function jmFreshAudio(j, id) {
    var h = j && j.headers, list = j && j.results;
    if (!h || h.status !== "success" || !Array.isArray(list)) return "";
    for (var i = 0; i < list.length; i++) {
      var x = list[i];
      if (x && String(x.id) === String(id) && typeof x.audio === "string" && /^https:\/\/[^\s"'<>]+$/i.test(x.audio)) return x.audio;
    }
    return "";
  }
  // What to do when the song playing stops with an error: "retry" (a
  // stream gets two more tries, with a fresh address), "wait" (offline:
  // go on when the network is back), else "skip". tries = tries used.
  function failStep(item, tries, online) {
    var remote = !!(item && !item.p && /^https:\/\//i.test(String(item.u || "")));
    if (!remote) return "skip";
    if (online === false) return "wait";
    return tries < 2 ? "retry" : "skip";
  }

  // ---------- Offline copies: the download line (host.js, MU-DL) ----------
  // Songs saved for offline are fetched by the shell (host.js), one at a
  // time, so the work goes on when the Music window closes (phones show
  // one app at a time) and comes back after a reload (the list waits in
  // device-local storage). A download that receives nothing for STALL ms
  // is dropped and tried once more; offline it waits for the network.
  var DL = { STALL: 45000, RETRY: 5000, MAX: 300e6, LIM: 2000 };
  // Sources whose files a browser cannot read (no CORS header):
  // incompetech (Kevin MacLeod) answers without Access-Control-Allow-Origin.
  var NO_DL = { km: 1 };
  function canKeep(r) { return !!(r && r.off === 1 && isRemote(r) && !NO_DL[r.s]); }
  // o = { get(url, onBytes(got, size)) -> Promise<Blob>, put(ref, blob) -> Promise,
  //       save(list) (the waiting songs, current one first), notify(ev, status),
  //       wait(ms) -> Promise, online() -> bool, whenOnline() -> Promise }
  // Events: "off" (list or state changed), "bytes", "offOne" (a song
  // ended, saved or not), "offDone" (the list is empty).
  function dlLine(o) {
    var q = [], cur = null, busy = false, waiting = false, n = 0, ok = 0, bad = 0, got = 0, size = 0;
    function status() {
      return { busy: busy, wait: waiting, n: n, done: ok + bad, ok: ok, bad: bad, left: q.length,
        k: cur ? cur.k : "", t: cur ? cur.t : "", got: got, size: size, keys: (cur ? [cur.k] : []).concat(q.map(function (x) { return x.k; })) };
    }
    function tell(ev) { try { o.notify(ev, status()); } catch (e) {} }
    function save() { try { o.save((cur ? [cur] : []).concat(q)); } catch (e) {} }
    function add(list, have) {
      have = have || {};
      var seen = {}, r = { add: 0, have: 0, no: 0 };
      if (cur) seen[cur.k] = 1;
      q.forEach(function (x) { seen[x.k] = 1; });
      (Array.isArray(list) ? list : []).forEach(function (x) {
        var y = normRef(x);
        if (!canKeep(y)) { r.no++; return; }
        if (have[y.k] || seen[y.k]) { r.have++; return; }
        if (q.length + (cur ? 1 : 0) >= DL.LIM) { r.no++; return; }
        seen[y.k] = 1; q.push(y); r.add++;
      });
      if (r.add) {
        if (!busy) { n = 0; ok = 0; bad = 0; }
        n += r.add;
        save();
        if (!busy) { busy = true; step(); } else tell("off");
      }
      return r;
    }
    // The songs still waiting are dropped; the one coming in now ends.
    function cancel() {
      if (!q.length) return 0;
      var k = q.length;
      n -= k; q = [];
      save(); tell("off");
      return k;
    }
    function one(r, tries) {
      var first = o.online() === false ? (waiting = true, tell("off"), o.whenOnline().then(function () { waiting = false; })) : Promise.resolve();
      return first.then(function () {
        got = 0; size = 0;
        return o.get(r.u, function (g, s) { got = g; if (s) size = s; tell("bytes"); });
      }).then(function (blob) {
        if (!blob || !blob.size || blob.size > DL.MAX || /^text\//i.test(blob.type || "")) return false;
        return o.put(r, blob).then(function () { return true; }, function () { return false; });
      }, function () {
        if (tries < 1 || o.online() === false) return o.wait(DL.RETRY).then(function () { return one(r, tries + 1); });
        return false;
      });
    }
    function step() {
      if (!q.length) { busy = false; cur = null; got = 0; size = 0; save(); tell("offDone"); return; }
      cur = q.shift();
      tell("off");
      one(cur, 0).then(function (saved) {
        if (saved) ok++; else bad++;
        cur = null; save(); tell("offOne"); step();
      });
    }
    return { add: add, cancel: cancel, status: status };
  }

  var api = {
    VERSION: "1.14.0", DATA_VER: DATA_VER, LIM: LIM, GENRES: GENRES, REPEAT: REPEAT, AUDIO_EXT: AUDIO_EXT,
    clean: clean, fold: fold, hash: hash, newId: newId, decodeLegacy: decodeLegacy, looksGreek: looksGreek, utf16: utf16,
    sniffImage: sniffImage, genreName: genreName, fromName: fromName, stem: stem,
    id3Size: id3Size, parseId3v2: parseId3v2, parseId3v1: parseId3v1, mp3Duration: mp3Duration,
    parseFlac: parseFlac, parseOgg: parseOgg, parseMp4: parseMp4, mp4Box: mp4Box, parseWav: parseWav,
    readTags: readTags, trackKey: trackKey, albumKey: albumKey, artistKey: artistKey, isAudioName: isAudioName,
    emptyData: emptyData, mergeMusic: mergeMusic, canon: canon, normRef: normRef, MBID_RE: MBID_RE,
    isFollowed: isFollowed, followed: followed, setFollow: setFollow, savedList: savedList, setSaved: setSaved, normSaved: normSaved,
    isLiked: isLiked, likedList: likedList, setLike: setLike,
    BUCKETS: BUCKETS, genreBucket: genreBucket, genreChoices: genreChoices, setGenre: setGenre, likeGenre: likeGenre, genreGroups: genreGroups,
    LIC_GROUPS: LIC_GROUPS, licGroup: licGroup, licGroups: licGroups, findPl: findPl, addPl: addPl, renamePl: renamePl,
    addToPl: addToPl, removeFromPl: removeFromPl, movePl: movePl, deletePl: deletePl,
    emptyQueue: emptyQueue, normQueue: normQueue, qStart: qStart, qNext: qNext, qPrev: qPrev, qShuffle: qShuffle,
    qRepeat: qRepeat, qCycleRepeat: qCycleRepeat, qAddNext: qAddNext, qAddLast: qAddLast, qRemoveUp: qRemoveUp,
    qClearUp: qClearUp, qJump: qJump, qUpcoming: qUpcoming,
    albums: albums, artists: artists, genres: genres, folderView: folderView, sortTracks: sortTracks, search: search,
    words: words, matches: matches, resolver: resolver, refOf: refOf, itemOf: itemOf, isRemote: isRemote, isServer: isServer, embedUrl: embedUrl, isEmbed: isEmbed, embedKind: embedKind, bcParse: bcParse, scParse: scParse, scBare: scBare, scOembedUrl: scOembedUrl, nameSlugs: nameSlugs, nameOk: nameOk, nameMore: nameMore, sameName: sameName, wdFindUrl: wdFindUrl, wdHits: wdHits, wdClaimsUrl: wdClaimsUrl, wdEmbedIds: wdEmbedIds, wdYtMedia: wdYtMedia, bcBand: bcBand, embedSrc: embedSrc, ytUrl: ytUrl, spUrl: spUrl, ytOembedUrl: ytOembedUrl, spOembedUrl: spOembedUrl, ytParse: ytParse, spParse: spParse, ytBare: ytBare, spBare: spBare, spList: spList, dzUrl: dzUrl, mcUrl: mcUrl, dzApiUrl: dzApiUrl, mcApiUrl: mcApiUrl, dzParse: dzParse, mcParse: mcParse, dzBare: dzBare, mcBare: mcBare, dzSearchUrl: dzSearchUrl, mcSearchUrl: mcSearchUrl, dzSearchParse: dzSearchParse, mcSearchParse: mcSearchParse, dzList: dzList, ytOrigin: ytOrigin, ytEvent: ytEvent, ytCommand: ytCommand, ytRun: ytRun, ytKeyOk: ytKeyOk, ytSearchUrl: ytSearchUrl, ytSearchParse: ytSearchParse, embedHeight: embedHeight, embedGrows: embedGrows, addPlay: addPlay, fmtTime: fmtTime,
    byTrackNo: byTrackNo, collator: collator,
    parseLrc: parseLrc, lrcAt: lrcAt, lrclibPick: lrclibPick,
    RATES: RATES, normRate: normRate,
    EQ_HZ: EQ_HZ, EQ_PRESETS: EQ_PRESETS, SLEEP_MIN: SLEEP_MIN, normSound: normSound, rgFactor: rgFactor, eqPreamp: eqPreamp,
    fadeOut: fadeOut, fadeIn: fadeIn, jmTrackId: jmTrackId, jmFreshAudio: jmFreshAudio, failStep: failStep, DL: DL, canKeep: canKeep, dlLine: dlLine, normStats: normStats, addStat: addStat, STAT: STAT
  };
  root.OrosMusicCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = { OrosMusicCore: api };
})(typeof window !== "undefined" ? window : globalThis);
