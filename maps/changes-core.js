// ============================================================
// orOS Maps — changes-core.js ("My OSM changes", maps wave E3,
// v1.0.0). Pure functions, no DOM, no network: Node-tested in
// tests/maps-changes.test.js.
//
//   - One list of everything waiting to go to OpenStreetMap, from the
//     four synced slices that already hold it: places (mapsedits),
//     entrances (mapsentr), quest answers (mapsquests) and notes
//     (mapsosm). Each row says what changes, key by key.
//   - The changeset tags for the imagery used (OSM wiki: imagery_used,
//     source=survey;aerial imagery).
//   - The sent history, device-local ("oros-maps-osm-history"): when,
//     what kind, how many, the comment and the changeset, newest first.
//
// API: window.OrosMapsChanges (module.exports in Node).
// ============================================================
(function (root) {
  "use strict";

  var VER = "1.0.0";
  var KINDS = ["places", "entrances", "quests", "notes"];
  var MAX_HIST = 200, MAX_DIFF = 12;

  function str(s, max) {
    return typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max || 200) : "";
  }
  // The values as typed (strings only), for the checks before upload (E4).
  function cpSet(o) {
    var out = {}, n = 0;
    Object.keys(o && typeof o === "object" ? o : {}).forEach(function (k) {
      if (typeof o[k] === "string" && k.length <= 255 && n++ < 200) out[k] = o[k].slice(0, 1000);
    });
    return out;
  }
  function vals(o) { return o && typeof o === "object" ? Object.keys(o).map(function (k) { return o[k]; }) : []; }

  // set / was → [{ k, from, to }]: "" means none (added or removed).
  function diff(set, was) {
    var out = [];
    Object.keys(set || {}).sort().forEach(function (k) {
      var to = typeof set[k] === "string" ? set[k] : "", from = was && typeof was[k] === "string" ? was[k] : "";
      if (to === from) return;
      out.push({ k: str(k, 80), from: str(from, 120), to: str(to, 120) });
    });
    return out.slice(0, MAX_DIFF);
  }

  // The four slices' data → rows, oldest first.
  //   src = { places: {edits}, entrances: {items}, quests: {answers}, notes: {drafts} }
  //   me: this device's id, srv: "live" | "dev"
  // row = { kind, id, m, op, title, lat, lon, t?, oid?, set?, diff[], mine, err, note?, q?, text? }
  function collect(src, me, srv) {
    src = src || {};
    var rows = [];
    function push(kind, x, row) {
      if (!x || x.srv !== srv) return;
      row.kind = kind; row.id = x.id; row.m = +x.m || 0;
      row.mine = x.dev === me;
      row.err = str(x.err, 200);
      rows.push(row);
    }
    vals(src.places && src.places.edits).forEach(function (e) {
      push("places", e, { op: e.op, title: str((e.set && e.set.name) || e.name, 120),
        lat: e.lat, lon: e.lon, t: e.t, oid: e.oid, set: cpSet(e.set), diff: e.op === "delete" ? [] : diff(e.set, e.was) });
    });
    vals(src.entrances && src.entrances.items).forEach(function (x) {
      push("entrances", x, { op: x.op, title: str(x.name, 120), lat: x.lat, lon: x.lon, t: "n", oid: x.oid, set: cpSet(x.set), diff: diff(x.set, x.was) });
    });
    vals(src.quests && src.quests.answers).forEach(function (a) {
      push("quests", a, { op: "modify", q: a.q, title: str(a.name, 120), lat: a.lat, lon: a.lon, t: a.t, oid: a.oid, set: cpSet(a.set), diff: diff(a.set, a.was) });
    });
    vals(src.notes && src.notes.drafts).forEach(function (d) {
      push("notes", d, { op: d.kind, title: "", lat: d.lat, lon: d.lon, note: d.note || 0, text: str(d.text, 300), diff: [] });
    });
    rows.sort(function (a, b) { return a.m - b.m || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
    return rows;
  }
  // { places: n, … , all: n, mine: n, err: n }
  function counts(rows) {
    var c = { all: 0, mine: 0, err: 0 };
    KINDS.forEach(function (k) { c[k] = 0; });
    (rows || []).forEach(function (r) {
      c[r.kind] = (c[r.kind] || 0) + 1; c.all++;
      if (r.mine && !r.err) c.mine++;
      if (r.err) c.err++;
    });
    return c;
  }
  // What "Upload all" sends: this device's rows without an error (other
  // devices send their own, as before).
  function sendable(rows) { return (rows || []).filter(function (r) { return r.mine && !r.err; }); }

  // ---------- changeset tags ----------
  // tags + the imagery that was on the map while mapping (when used).
  function withImagery(tags, imagery) {
    var o = {};
    Object.keys(tags || {}).forEach(function (k) { o[k] = tags[k]; });
    var im = str(imagery, 255);
    if (!im) return o;
    o.imagery_used = im;
    var src = str(o.source, 200);
    if (!/aerial imagery/.test(src)) o.source = src ? src + ";aerial imagery" : "aerial imagery";
    return o;
  }

  // ---------- sent history (device-local) ----------
  function normHist(h) {
    var list = h && Array.isArray(h.list) ? h.list : [];
    var out = [];
    list.forEach(function (e) {
      if (!e || typeof e !== "object" || !(e.at > 0) || KINDS.indexOf(e.kind) < 0) return;
      var o = { at: +e.at, kind: e.kind, n: Math.max(0, Math.min(10000, Math.floor(+e.n || 0))),
        srv: e.srv === "dev" ? "dev" : "live" };
      if (e.cs > 0 && Math.floor(e.cs) === +e.cs) o.cs = +e.cs;
      var c = str(e.comment, 255); if (c) o.comment = c;
      var q = str(e.q, 60); if (q) o.q = q;
      out.push(o);
    });
    out.sort(function (a, b) { return b.at - a.at || (b.cs || 0) - (a.cs || 0); });
    return { list: out.slice(0, MAX_HIST) };
  }
  function addHist(h, e) {
    var x = normHist(h);
    x.list.unshift(e);
    return normHist(x);
  }
  // The changeset's page on the server it went to.
  function csUrl(cs, srv) {
    if (!(cs > 0)) return "";
    return (srv === "dev" ? "https://master.apis.dev.openstreetmap.org" : "https://www.openstreetmap.org") + "/changeset/" + Math.floor(cs);
  }

  var API = {
    VER: VER, KINDS: KINDS, MAX_HIST: MAX_HIST,
    diff: diff, collect: collect, counts: counts, sendable: sendable,
    withImagery: withImagery, normHist: normHist, addHist: addHist, csUrl: csUrl
  };
  if (typeof module === "object" && module.exports) module.exports = API;
  else root.OrosMapsChanges = API;
})(typeof window !== "undefined" ? window : this);
