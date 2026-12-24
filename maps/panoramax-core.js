// ============================================================
// orOS Maps — panoramax-core.js (maps wave E8, v1.0.0). Pure
// functions, no DOM, no network: Node-tested in
// tests/maps-panoramax.test.js.
//
// Street photos to Panoramax (https://panoramax.fr, free, open data)
// with the user's own account, as the Panoramax command-line tool does
// (API of panoramax/server/api, read from its source 2026-12-21):
//   1. POST <inst>/api/auth/tokens/generate → { id, jwt_token, links[rel=claim] }
//   2. the user opens the claim link and logs in on the instance (on
//      panoramax.openstreetmap.fr: the OpenStreetMap login); the token is
//      then theirs (GET <inst>/api/users/me answers 200)
//   3. POST <inst>/api/upload_sets {title, estimated_nb_files} (Bearer)
//      POST <inst>/api/upload_sets/<id>/files multipart: file (.jpg),
//        override_latitude / override_longitude / override_capture_time
//        → 202 { picture_id }
//      POST <inst>/api/upload_sets/<id>/complete
// Faces and number plates are blurred by Panoramax. A photo taken for a
// place adds panoramax=<picture id> to it (OSM wiki Key:panoramax) as a
// normal place change. The token stays on this device only.
//
// API: window.OrosMapsPanoramax (module.exports in Node).
// ============================================================
(function (root) {
  "use strict";

  var VER = "1.0.0";
  var DEFAULT = "https://panoramax.openstreetmap.fr";
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var ID_RE = /^[a-z0-9]{6,40}$/;
  var LIM = { queue: 300, bytes: 20 * 1048576, title: 80 };
  var STEPS = [3, 5, 10, 20];           // metres between photos on a photo walk

  function isNum(v) { return typeof v === "number" && isFinite(v); }
  // An instance: https origin only (no user, no port, no path).
  function normInstance(s) {
    s = String(s || "").trim();
    if (!s) return DEFAULT;
    if (!/^https:\/\//i.test(s)) s = "https://" + s.replace(/^[a-z]+:\/\//i, "");
    var m = /^https:\/\/([a-z0-9.-]+\.[a-z]{2,})(\/.*)?$/i.exec(s);
    if (!m || /@/.test(s)) return "";
    return "https://" + m[1].toLowerCase();
  }
  function api(inst, path) { return normInstance(inst) + "/api" + path; }

  // Answer of tokens/generate → { id, jwt, claim } or null. The claim
  // link must be https on the same instance.
  function parseGenerate(j, inst) {
    if (!j || typeof j !== "object" || !UUID_RE.test(j.id || "") || typeof j.jwt_token !== "string") return null;
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(j.jwt_token) || j.jwt_token.length > 4096) return null;
    var host = normInstance(inst), claim = "";
    (Array.isArray(j.links) ? j.links : []).forEach(function (l) {
      if (l && l.rel === "claim" && typeof l.href === "string" && l.href.indexOf(host + "/") === 0) claim = l.href;
    });
    if (!claim) return null;
    return { id: j.id.toLowerCase(), jwt: j.jwt_token, claim: claim };
  }
  // Device-local settings: { inst, tok: { id, jwt, ok } | null, step, title }
  function normPrefs(p) {
    p = p && typeof p === "object" ? p : {};
    var o = { inst: normInstance(p.inst) || DEFAULT, tok: null, step: STEPS.indexOf(p.step) >= 0 ? p.step : 5 };
    var t = p.tok;
    if (t && UUID_RE.test(t.id || "") && typeof t.jwt === "string" && t.jwt.length < 4096 && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(t.jwt)) {
      o.tok = { id: t.id.toLowerCase(), jwt: t.jwt, ok: t.ok === true, inst: normInstance(t.inst) || o.inst };
      if (o.tok.inst !== o.inst) o.tok = null;     // a token belongs to its instance
      if (o.tok && typeof t.claim === "string" && t.claim.indexOf(o.inst + "/") === 0) o.tok.claim = t.claim;
    }
    return o;
  }

  // ---------- the queue of photos waiting (meta; the JPEGs live in OPFS) ----------
  // item = { id, at, lat, lon, acc?, bytes, key? (place "n123" it is for), name? }
  function normItem(x) {
    if (!x || !ID_RE.test(x.id || "") || !isNum(x.at) || x.at <= 0) return null;
    if (!isNum(x.lat) || !isNum(x.lon) || Math.abs(x.lat) > 90 || Math.abs(x.lon) > 180) return null;
    if (!isNum(x.bytes) || x.bytes <= 0 || x.bytes > LIM.bytes) return null;
    var o = { id: x.id, at: Math.floor(x.at), lat: Math.round(x.lat * 1e7) / 1e7, lon: Math.round(x.lon * 1e7) / 1e7, bytes: Math.floor(x.bytes) };
    if (isNum(x.acc) && x.acc >= 0) o.acc = Math.round(x.acc);
    if (typeof x.key === "string" && /^[nwr]\d{1,15}$/.test(x.key)) {
      o.key = x.key;
      if (typeof x.name === "string") o.name = x.name.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim().slice(0, 120);
    }
    if (typeof x.err === "string" && x.err) o.err = x.err.slice(0, 120);
    return o;
  }
  function normQueue(q) {
    var out = [], seen = {};
    (q && Array.isArray(q.list) ? q.list : []).forEach(function (x) {
      var n = normItem(x);
      if (n && !seen[n.id]) { seen[n.id] = 1; out.push(n); }
    });
    out.sort(function (a, b) { return a.at - b.at || (a.id < b.id ? -1 : 1); });
    return { list: out.slice(-LIM.queue) };
  }

  // ---------- upload requests ----------
  function uploadSetBody(title, n) {
    var t = String(title || "").replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim().slice(0, LIM.title) || "orOS Maps";
    return { title: t, estimated_nb_files: Math.max(1, Math.min(LIM.queue, n | 0)), sort_method: "time-asc" };
  }
  // Form fields for one photo (the file goes in "file", named <id>.jpg).
  function fileFields(x) {
    return {
      override_latitude: String(x.lat), override_longitude: String(x.lon),
      override_capture_time: new Date(x.at).toISOString()
    };
  }
  function pictureId(j) { return j && UUID_RE.test(j.picture_id || "") ? j.picture_id.toLowerCase() : ""; }
  function uploadSetId(j) { return j && UUID_RE.test(j.id || "") ? j.id.toLowerCase() : ""; }
  // The place tag (OSM wiki Key:panoramax): one picture, or a new one
  // added as panoramax:1, :2… when the place already has one.
  function placeTag(tags, pic) {
    if (!UUID_RE.test(pic || "")) return null;
    tags = tags || {};
    pic = pic.toLowerCase();
    var keys = ["panoramax"].concat([1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (i) { return "panoramax:" + i; }));
    for (var i = 0; i < keys.length; i++) {
      if (tags[keys[i]] === pic) return null;          // already there
      if (!tags[keys[i]]) { var o = {}; o[keys[i]] = pic; return o; }
    }
    return null;
  }
  // Photo walk: take the next photo after `step` metres (or when the
  // first fix comes); a fix worse than 30 m waits.
  function due(last, pos, step) {
    if (!pos || !isNum(pos.lat) || !isNum(pos.lon)) return false;
    if (isNum(pos.acc) && pos.acc > 30) return false;
    if (!last) return true;
    var R = 6371000, r = Math.PI / 180;
    var dLat = (pos.lat - last.lat) * r, dLon = (pos.lon - last.lon) * r;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(last.lat * r) * Math.cos(pos.lat * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a))) >= (step || 5);
  }

  var API = {
    VER: VER, DEFAULT: DEFAULT, LIM: LIM, STEPS: STEPS, UUID_RE: UUID_RE,
    normInstance: normInstance, api: api, parseGenerate: parseGenerate, normPrefs: normPrefs,
    normItem: normItem, normQueue: normQueue, uploadSetBody: uploadSetBody, fileFields: fileFields,
    pictureId: pictureId, uploadSetId: uploadSetId, placeTag: placeTag, due: due
  };
  if (typeof module === "object" && module.exports) module.exports = API;
  else root.OrosMapsPanoramax = API;
})(typeof window !== "undefined" ? window : this);
