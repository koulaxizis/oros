// ============================================================
// orOS Maps — index-worker.js (offline pack search index, MAP-IDX)
// Reads the names of an offline pack's tiles off the main thread: one
// download chunk (a file in OPFS, up to 4 MB) is read once, its tiles
// are cut out of it, unzipped and decoded, and only named features are
// decoded at all. Logic: offline-core.js (indexTileBytes).
//   in:  { seq, file (File), comp (2 = gzip), top, tiles: [[z, x, y, off, len], …] }
//   out: { seq, entries: [[name, alt, kind, lat, lon], …] } or { seq, error }
// ============================================================
/* global importScripts, self */
importScripts("offline-core.js");

var OC = self.OrosMapsOffline;
function gunzip(u8) {
  var s = new Blob([u8]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(s).arrayBuffer().then(function (b) { return new Uint8Array(b); });
}
self.onmessage = function (ev) {
  var m = ev.data || {};
  m.file.arrayBuffer().then(function (buf) {
    var all = new Uint8Array(buf), entries = [], i = 0;
    function next() {
      while (i < m.tiles.length) {
        var t = m.tiles[i++], raw = all.subarray(t[3], t[3] + t[4]);
        if (m.comp === 2) {
          return gunzip(raw).then(function (u8) { one(u8, t); return next(); }, function () { return next(); });
        }
        one(raw, t);
      }
      return Promise.resolve();
    }
    function one(u8, t) {
      try {
        var list = OC.indexTileBytes(u8, t[0], t[1], t[2], m.top);
        for (var k = 0; k < list.length; k++) entries.push(list[k]);
      } catch (e) { /* a damaged tile: no names from it */ }
    }
    return next().then(function () { self.postMessage({ seq: m.seq, entries: entries }); });
  }).catch(function (e) { self.postMessage({ seq: m.seq, error: String(e && e.message || e) }); });
};
