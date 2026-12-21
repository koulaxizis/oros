// ============================================================
// orOS Maps — transit-core.js (public transport, maps wave 7,
// v1.2.0). Pure functions, no DOM, no network: Node-tested in
// tests/maps-transit.test.js.
//
// Public transport comes from Transitous (transitous.org): a free,
// community-run MOTIS server over open timetables (GTFS, GTFS-RT)
// and OpenStreetMap. No key, no account. Used for non-commercial,
// open-source apps, with the sources credited next to the results.
//
//   - planUrl / stoptimesUrl / stopsUrl / tripsUrl: the MOTIS API
//     requests (version v6, v5 kept as a fallback for an older
//     server).
//   - decodePolyline(): Google encoded polylines (MOTIS uses
//     precision 6 for legs, 5 for map trips; the field says which).
//   - normPlan / normStopTimes / normStops / normTrips: strict copies
//     of the server's answers. Unknown modes, bad numbers, bad colours
//     and oversized strings never reach the page.
//   - vehiclePos(): where a vehicle is now, along its segment, from
//     its departure and arrival times (Transitous live map style).
//   - itinText / itinTrack: an itinerary as text (sharing) and as a
//     track (tracks-core shape) for "Save as track".
//   - Since 1.3.0 (transit wave T0): "can I make it?" (walking minutes
//     to a stop against a departure: ok / run / miss), the stops near a
//     point with their walking minutes, and where a departure time
//     comes from (live or the timetable).
//   - Since 1.4.0 (T4): Home / Work in the device-local prefs, the
//     same trip on foot, by bike and by car (estimates), and "leave in".
//   - Since 1.5.0 (T5): Go mode (goStep: which leg, walk / wait / ride,
//     stops left, "get off at the next stop" / "get off now"), the best
//     station exit toward where you go next, the trip pinned to Today.
//   - Since 1.6.0 (T6): OASA bus positions (normOasaVehicles), the
//     vehicle of each live arrival, and the live minutes of a ride in
//     Go mode (oasaLiveFor).
//   - Since 1.7.0 (T6): shared bikes and scooters from open GBFS feeds
//     (gbfsFeeds, normGbfsFree, normGbfsStations).
//   - Since 1.8.0 (T7): step-free trips (planUrl wheelchair), the
//     step-free pref, the exit choice that prefers step-free ones.
//
// API: window.OrosMapsTransit (module.exports in Node).
// ============================================================
(function (root) {
  "use strict";

  var VER = "1.8.0";
  var BASE = "https://api.transitous.org/api/";
  var API_VERSIONS = ["v6", "v5"];
  var SOURCES_URL = "https://transitous.org/sources/";
  var STR_MAX = 120;
  var MAX_ITINS = 12, MAX_LEGS = 30, MAX_STOPS = 80, MAX_PTS = 20000;
  var MAX_ROWS = 60, MAX_MAP_STOPS = 600, MAX_SEGS = 800;

  // Mode → group (icon + line style) and a short emoji for lists.
  var MODES = {
    WALK: { g: "walk", e: "🚶" }, BIKE: { g: "bike", e: "🚲" }, RENTAL: { g: "bike", e: "🚲" },
    CAR: { g: "car", e: "🚗" }, CAR_PARKING: { g: "car", e: "🚗" }, ODM: { g: "car", e: "🚕" },
    FLEX: { g: "bus", e: "🚐" },
    TRANSIT: { g: "bus", e: "🚌" }, BUS: { g: "bus", e: "🚌" }, COACH: { g: "bus", e: "🚌" },
    TRAM: { g: "tram", e: "🚊" }, CABLE_CAR: { g: "tram", e: "🚋" },
    SUBWAY: { g: "subway", e: "🚇" }, METRO: { g: "subway", e: "🚇" },
    RAIL: { g: "rail", e: "🚆" }, HIGHSPEED_RAIL: { g: "rail", e: "🚄" },
    LONG_DISTANCE: { g: "rail", e: "🚆" }, NIGHT_RAIL: { g: "rail", e: "🚆" },
    REGIONAL_FAST_RAIL: { g: "rail", e: "🚆" }, REGIONAL_RAIL: { g: "rail", e: "🚆" },
    SUBURBAN: { g: "rail", e: "🚈" },
    FERRY: { g: "ferry", e: "⛴️" }, AIRPLANE: { g: "air", e: "✈️" },
    FUNICULAR: { g: "tram", e: "🚞" }, AERIAL_LIFT: { g: "tram", e: "🚡" },
    OTHER: { g: "bus", e: "🚌" }
  };
  var GROUP_COLOR = { walk: "8a8fa0", bike: "2e9e5b", car: "6d4aff", bus: "d9822b",
    tram: "c0392b", subway: "2c6fbb", rail: "4a5a6a", ferry: "1f8fb3", air: "7a5cc8" };
  var TIME_MODES = ["now", "depart", "arrive"];

  function okLat(v) { return typeof v === "number" && isFinite(v) && v >= -90 && v <= 90; }
  function okLon(v) { return typeof v === "number" && isFinite(v) && v >= -180 && v <= 180; }
  function num(v) { return typeof v === "number" && isFinite(v) ? v : null; }
  function str(v, max) {
    if (typeof v !== "string") return "";
    return v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max || STR_MAX);
  }
  function color(v) { return typeof v === "string" && /^[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : ""; }
  function ms(v) {
    if (typeof v !== "string" || v.length > 40) return null;
    var t = Date.parse(v);
    return isFinite(t) ? t : null;
  }
  function modeOf(m) { return typeof m === "string" && MODES[m] ? m : "OTHER"; }
  function groupOf(m) { return MODES[modeOf(m)].g; }
  function emojiOf(m) { return MODES[modeOf(m)].e; }
  function cur(v) { return typeof v === "string" && v.length <= 2000 && /^[A-Za-z0-9+\/=_.:|-]+$/.test(v) ? v : ""; }
  function fx(v) { return String(Math.round(v * 1e6) / 1e6); }
  function enc(v) { return encodeURIComponent(v); }

  // Text colour on a line badge: the feed's own, else black or white
  // by luminance (WCAG relative luminance, 0.179 threshold).
  function textOn(bg, given) {
    var g = color(given);
    if (g && g !== color(bg)) return g;
    var c = color(bg);
    if (!c) return "ffffff";
    var lum = [0, 2, 4].map(function (i) {
      var x = parseInt(c.substr(i, 2), 16) / 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    var L = 0.2126 * lum[0] + 0.7152 * lum[1] + 0.0722 * lum[2];
    return L > 0.179 ? "000000" : "ffffff";
  }

  // ---------- requests ----------
  function place(p) {
    if (p && typeof p.stopId === "string" && p.stopId && p.stopId.length <= 200) return p.stopId;
    if (!p || !okLat(p.lat) || !okLon(p.lon)) return "";
    return fx(p.lat) + "," + fx(p.lon);
  }
  //   opt: { from, to, time (ms|null), arriveBy, cursor, lang, n }
  function planUrl(base, ver, opt) {
    opt = opt || {};
    var f = place(opt.from), t = place(opt.to);
    if (!f || !t) return "";
    var q = "fromPlace=" + enc(f) + "&toPlace=" + enc(t);
    if (typeof opt.time === "number" && isFinite(opt.time)) q += "&time=" + enc(new Date(opt.time).toISOString());
    if (opt.arriveBy) q += "&arriveBy=true";
    q += "&numItineraries=" + Math.max(1, Math.min(10, opt.n || 5));
    q += "&detailedTransfers=false";
    var c = cur(opt.cursor);
    if (c) q += "&pageCursor=" + enc(c);
    if (opt.lang) q += "&language=" + enc(opt.lang);
    if (opt.stepFree) q += "&pedestrianProfile=WHEELCHAIR";
    return base + ver + "/plan?" + q;
  }
  //   opt: { stopId, time (ms|null), n, cursor, lang }
  function stoptimesUrl(base, ver, opt) {
    opt = opt || {};
    if (typeof opt.stopId !== "string" || !opt.stopId || opt.stopId.length > 200) return "";
    var q = "stopId=" + enc(opt.stopId) + "&n=" + Math.max(1, Math.min(MAX_ROWS, opt.n || 20));
    if (typeof opt.time === "number" && isFinite(opt.time)) q += "&time=" + enc(new Date(opt.time).toISOString());
    var c = cur(opt.cursor);
    if (c) q += "&pageCursor=" + enc(c);
    if (opt.lang) q += "&language=" + enc(opt.lang);
    return base + ver + "/stoptimes?" + q;
  }
  function boxOk(b) {
    return b && okLat(b.s) && okLat(b.n) && okLon(b.w) && okLon(b.e) && b.s <= b.n && b.w <= b.e;
  }
  //   b: { s, w, n, e }
  function stopsUrl(base, ver, b, lang) {
    if (!boxOk(b)) return "";
    return base + ver + "/map/stops?min=" + enc(fx(b.s) + "," + fx(b.w)) + "&max=" + enc(fx(b.n) + "," + fx(b.e)) +
      (lang ? "&language=" + enc(lang) : "");
  }
  function tripsPrecision(zoom) { return zoom >= 11 ? 5 : zoom >= 8 ? 4 : zoom >= 5 ? 3 : 2; }
  function tripsUrl(base, ver, b, zoom, startMs, endMs) {
    if (!boxOk(b) || !isFinite(zoom) || !isFinite(startMs) || !isFinite(endMs) || endMs <= startMs) return "";
    var z = Math.max(0, Math.min(22, Math.round(zoom)));
    return base + ver + "/map/trips?zoom=" + z +
      "&min=" + enc(fx(b.s) + "," + fx(b.w)) + "&max=" + enc(fx(b.n) + "," + fx(b.e)) +
      "&startTime=" + enc(new Date(startMs).toISOString()) + "&endTime=" + enc(new Date(endMs).toISOString()) +
      "&precision=" + tripsPrecision(z);
  }

  // ---------- polylines ----------
  function decodePolyline(s, precision) {
    if (typeof s !== "string" || s.length > MAX_PTS * 12) return [];
    var p = typeof precision === "number" && precision >= 0 && precision <= 7 ? Math.round(precision) : 5;
    var f = Math.pow(10, p), out = [], i = 0, lat = 0, lon = 0;
    while (i < s.length && out.length < MAX_PTS) {
      var d = [0, 0];
      for (var k = 0; k < 2; k++) {
        var shift = 0, res = 0, b;
        do {
          if (i >= s.length) return out;
          b = s.charCodeAt(i++) - 63;
          if (b < 0 || b > 63) return out;
          res += (b & 0x1f) * Math.pow(2, shift);
          shift += 5;
        } while (b >= 0x20 && shift < 40);
        d[k] = (res % 2) ? -(res + 1) / 2 : res / 2;
      }
      lat += d[0]; lon += d[1];
      var la = lat / f, lo = lon / f;
      if (!okLat(la) || !okLon(lo)) return out;
      out.push([la, lo]);
    }
    return out;
  }
  function encodePolyline(pts, precision) {   // used by tests (round trip)
    var f = Math.pow(10, precision == null ? 5 : precision), out = "", pl = 0, po = 0;
    function one(v) {
      v = v < 0 ? -2 * v - 1 : 2 * v;
      var s = "";
      while (v >= 0x20) { s += String.fromCharCode((0x20 | (v % 32)) + 63); v = Math.floor(v / 32); }
      return s + String.fromCharCode(v + 63);
    }
    pts.forEach(function (p) {
      var la = Math.round(p[0] * f), lo = Math.round(p[1] * f);
      out += one(la - pl) + one(lo - po);
      pl = la; po = lo;
    });
    return out;
  }

  // ---------- answers (strict copies) ----------
  function normPlace(p) {
    if (!p || typeof p !== "object" || !okLat(p.lat) || !okLon(p.lon)) return null;
    return {
      name: str(p.name), stopId: str(p.stopId, 200), lat: p.lat, lon: p.lon,
      track: str(p.track || p.scheduledTrack, 12),
      arr: ms(p.arrival), dep: ms(p.departure),
      sArr: ms(p.scheduledArrival), sDep: ms(p.scheduledDeparture),
      cancelled: p.cancelled === true
    };
  }
  function normLeg(l) {
    if (!l || typeof l !== "object") return null;
    var from = normPlace(l.from), to = normPlace(l.to);
    var t0 = ms(l.startTime), t1 = ms(l.endTime);
    if (!from || !to || t0 == null || t1 == null || t1 < t0) return null;
    var mode = modeOf(l.mode), g = groupOf(mode);
    var geo = l.legGeometry && typeof l.legGeometry === "object" ? l.legGeometry : null;
    var pts = geo ? decodePolyline(geo.points, num(geo.precision) == null ? 6 : geo.precision) : [];
    if (pts.length < 2) pts = [[from.lat, from.lon], [to.lat, to.lon]];
    var bg = color(l.routeColor);
    var transit = ["walk", "bike", "car"].indexOf(g) < 0;
    return {
      mode: mode, g: g, transit: transit,
      t0: t0, t1: t1, s0: ms(l.scheduledStartTime), s1: ms(l.scheduledEndTime),
      rt: l.realTime === true, cancelled: l.cancelled === true,
      dist: num(l.distance), dur: num(l.duration) != null ? l.duration : Math.round((t1 - t0) / 1000),
      from: from, to: to,
      line: str(l.routeShortName || l.displayName, 24),
      lineLong: str(l.routeLongName),
      headsign: str(l.headsign),
      agency: str(l.agencyName),
      color: bg,
      textColor: bg ? textOn(bg, l.routeTextColor) : "",
      stops: Array.isArray(l.intermediateStops) ? l.intermediateStops.slice(0, MAX_STOPS).map(normPlace).filter(Boolean) : [],
      pts: pts
    };
  }
  function normItin(it) {
    if (!it || typeof it !== "object" || !Array.isArray(it.legs)) return null;
    var legs = it.legs.slice(0, MAX_LEGS).map(normLeg).filter(Boolean);
    if (!legs.length) return null;
    var t0 = ms(it.startTime), t1 = ms(it.endTime);
    if (t0 == null) t0 = legs[0].t0;
    if (t1 == null) t1 = legs[legs.length - 1].t1;
    var transitLegs = legs.filter(function (l) { return l.transit; });
    var walk = legs.reduce(function (a, l) { return a + (l.g === "walk" && l.dist ? l.dist : 0); }, 0);
    return {
      t0: t0, t1: t1, dur: num(it.duration) != null ? it.duration : Math.round((t1 - t0) / 1000),
      transfers: num(it.transfers) != null ? Math.max(0, it.transfers) : Math.max(0, transitLegs.length - 1),
      legs: legs, walk: Math.round(walk),
      rt: legs.some(function (l) { return l.rt; }),
      cancelled: legs.some(function (l) { return l.cancelled; }),
      direct: transitLegs.length === 0
    };
  }
  // Transit itineraries first (the server's order), a walk-only
  // "direct" answer last; duplicates (same legs, same times) dropped.
  function normPlan(j) {
    if (!j || typeof j !== "object") return { its: [], prev: "", next: "" };
    var all = [];
    (Array.isArray(j.itineraries) ? j.itineraries : []).forEach(function (x) { all.push(x); });
    (Array.isArray(j.direct) ? j.direct : []).forEach(function (x) { all.push(x); });
    var seen = {}, its = [];
    all.forEach(function (x) {
      var n = normItin(x);
      if (!n) return;
      var key = n.t0 + "|" + n.t1 + "|" + n.legs.map(function (l) { return l.mode + l.line; }).join(",");
      if (seen[key]) return;
      seen[key] = 1;
      its.push(n);
    });
    its = its.filter(function (n) { return !n.direct; }).concat(its.filter(function (n) { return n.direct; }));
    return { its: its.slice(0, MAX_ITINS), prev: cur(j.previousPageCursor), next: cur(j.nextPageCursor) };
  }
  function normStopTimes(j) {
    var out = { place: null, rows: [], prev: "", next: "" };
    if (!j || typeof j !== "object") return out;
    out.place = normPlace(j.place);
    out.prev = cur(j.previousPageCursor);
    out.next = cur(j.nextPageCursor);
    (Array.isArray(j.stopTimes) ? j.stopTimes : []).slice(0, MAX_ROWS).forEach(function (s) {
      if (!s || typeof s !== "object") return;
      var p = normPlace(s.place);
      if (!p) return;
      var t = p.dep != null ? p.dep : p.arr;
      if (t == null) return;
      var sched = p.dep != null ? p.sDep : p.sArr;
      var bg = color(s.routeColor);
      out.rows.push({
        t: t, sched: sched, rt: s.realTime === true, cancelled: s.cancelled === true || p.cancelled,
        mode: modeOf(s.mode), g: groupOf(s.mode),
        line: str(s.routeShortName || s.displayName, 24), headsign: str(s.headsign),
        color: bg, textColor: bg ? textOn(bg, s.routeTextColor) : "",
        track: p.track, stopName: p.name, agency: str(s.agencyName)
      });
    });
    out.rows.sort(function (a, b) { return a.t - b.t; });
    return out;
  }
  function normStops(j) {
    if (!Array.isArray(j)) return [];
    var seen = {}, out = [];
    j.slice(0, MAX_MAP_STOPS * 2).forEach(function (p) {
      var n = normPlace(p);
      if (!n || !n.stopId || seen[n.stopId]) return;
      seen[n.stopId] = 1;
      out.push({ id: n.stopId, name: n.name, lat: n.lat, lon: n.lon });
    });
    return out.slice(0, MAX_MAP_STOPS);
  }
  function normTrips(j) {
    if (!Array.isArray(j)) return [];
    var out = [];
    j.slice(0, MAX_SEGS).forEach(function (s) {
      if (!s || typeof s !== "object") return;
      var d = ms(s.departure), a = ms(s.arrival);
      if (d == null || a == null || a <= d) return;
      var pts = decodePolyline(s.polyline, num(s.precision) == null ? 5 : s.precision);
      if (pts.length < 2) return;
      var tr = Array.isArray(s.trips) && s.trips[0] && typeof s.trips[0] === "object" ? s.trips[0] : {};
      var bg = color(s.routeColor);
      var from = normPlace(s.from), to = normPlace(s.to);
      out.push({
        id: str(tr.tripId, 200), name: str(tr.displayName || tr.routeShortName, 24),
        mode: modeOf(s.mode), g: groupOf(s.mode), rt: s.realTime === true,
        dep: d, arr: a, sDep: ms(s.scheduledDeparture), sArr: ms(s.scheduledArrival),
        from: from ? from.name : "", to: to ? to.name : "",
        color: bg, textColor: bg ? textOn(bg, "") : "",
        pts: pts
      });
    });
    return out;
  }
  // Polylines for the zoom-dependent precision of map/trips: the
  // server encodes with the precision asked for, the decoder needs it.
  function withPrecision(list, p) {
    return Array.isArray(list) ? list.map(function (s) {
      if (s && typeof s === "object" && s.precision == null) { var c = {}; for (var k in s) c[k] = s[k]; c.precision = p; return c; }
      return s;
    }) : list;
  }

  // ---------- vehicles ----------
  function dist(a, b) {
    var R = 6371000, r = Math.PI / 180;
    var dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  }
  //   seg: normTrips item → { lat, lon, heading } | null (not running now)
  function vehiclePos(seg, nowMs) {
    if (!seg || !Array.isArray(seg.pts) || seg.pts.length < 2) return null;
    if (nowMs < seg.dep || nowMs > seg.arr) return null;
    var f = (nowMs - seg.dep) / (seg.arr - seg.dep);
    var cum = [0];
    for (var i = 1; i < seg.pts.length; i++) cum.push(cum[i - 1] + dist(seg.pts[i - 1], seg.pts[i]));
    var total = cum[cum.length - 1];
    if (!(total > 0)) return { lat: seg.pts[0][0], lon: seg.pts[0][1], heading: 0 };
    var want = f * total;
    for (var j = 1; j < cum.length; j++) {
      if (cum[j] >= want) {
        var a = seg.pts[j - 1], b = seg.pts[j], span = cum[j] - cum[j - 1];
        var k = span > 0 ? (want - cum[j - 1]) / span : 0;
        var hd = Math.atan2((b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180), b[0] - a[0]) * 180 / Math.PI;
        return { lat: a[0] + (b[0] - a[0]) * k, lon: a[1] + (b[1] - a[1]) * k, heading: (hd + 360) % 360 };
      }
    }
    var last = seg.pts[seg.pts.length - 1];
    return { lat: last[0], lon: last[1], heading: 0 };
  }

  // ---------- time ----------
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function hhmm(t) { var d = new Date(t); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  // Minutes late (+) or early (−), rounded; null without a schedule.
  function delayMin(t, sched) {
    if (t == null || sched == null) return null;
    return Math.round((t - sched) / 60000);
  }
  // <input type="datetime-local"> value ↔ ms (local time).
  function fromLocalInput(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(v || ""));
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], 0, 0);
    return isFinite(d.getTime()) ? d.getTime() : null;
  }
  function toLocalInput(t) {
    var d = new Date(t);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }
  // Device-local preferences (never synced): { stops, live, home, work }
  //   home / work: { lat, lon, name } or null (T4: one tap to go home)
  function normSaved(p) {
    if (!p || typeof p !== "object" || !okLat(p.lat) || !okLon(p.lon)) return null;
    return { lat: Math.round(p.lat * 1e6) / 1e6, lon: Math.round(p.lon * 1e6) / 1e6, name: str(p.name, 120) };
  }
  function normPrefs(p) {
    p = p && typeof p === "object" ? p : {};
    return { stops: p.stops === 0 ? 0 : 1, live: p.live ? 1 : 0, share: p.share ? 1 : 0, step: p.step ? 1 : 0, home: normSaved(p.home), work: normSaved(p.work) };
  }

  // ---------- out ----------
  //   L: { walk, min, to, transfers } labels already in the UI language
  function itinText(it, L) {
    if (!it) return "";
    var lines = [hhmm(it.t0) + " → " + hhmm(it.t1) + " (" + Math.round(it.dur / 60) + " " + L.min + ")"];
    it.legs.forEach(function (l) {
      if (l.transit) {
        lines.push(hhmm(l.t0) + " " + emojiOf(l.mode) + " " + (l.line || "") +
          (l.headsign ? " → " + l.headsign : "") + " · " + l.from.name + (l.from.track ? " (" + l.from.track + ")" : "") +
          " → " + l.to.name + " " + hhmm(l.t1));
      } else {
        lines.push(hhmm(l.t0) + " " + emojiOf(l.mode) + " " + L.walk + " " + Math.round(l.dur / 60) + " " + L.min +
          (l.to.name ? " " + L.to + " " + l.to.name : ""));
      }
    });
    return lines.join("\n");
  }
  function itinTrack(it, name) {
    if (!it) return null;
    var seg = [];
    it.legs.forEach(function (l) {
      l.pts.forEach(function (p, i) {
        if (seg.length && i === 0) {
          var q = seg[seg.length - 1];
          if (q[0] === p[0] && q[1] === p[1]) return;
        }
        seg.push([p[0], p[1], null, null]);
      });
    });
    if (seg.length < 2) return null;
    var wpts = [];
    it.legs.forEach(function (l, i) {
      if (!l.transit) return;
      wpts.push({ lat: l.from.lat, lon: l.from.lon, ele: null, t: null, name: str((l.line ? l.line + " " : "") + l.from.name) });
      if (i === it.legs.length - 1 || !it.legs[i + 1].transit) {
        wpts.push({ lat: l.to.lat, lon: l.to.lon, ele: null, t: null, name: str(l.to.name) });
      }
    });
    return { name: str(name), segs: [seg], wpts: wpts };
  }

  // When a search finds nothing: are the timetables of this area
  // out of date at the source? The nearest stops to a point (closest
  // first), then a verdict from how many upcoming departures each of
  // them has (open-ended: the next one, whenever it is). Stale only
  // when stops exist and none of them has any departure at all.
  function nearestStops(stops, lat, lon, k) {
    if (!Array.isArray(stops) || !okLat(lat) || !okLon(lon)) return [];
    var c = Math.cos(lat * Math.PI / 180);
    return stops.filter(function (s) { return s && s.id && okLat(s.lat) && okLon(s.lon); })
      .map(function (s) { var dy = s.lat - lat, dx = (s.lon - lon) * c; return { s: s, d: dy * dy + dx * dx }; })
      .sort(function (a, b) { return a.d - b.d; })
      .slice(0, Math.max(0, Math.min(5, k || 2)))
      .map(function (x) { return x.s; });
  }
  function staleVerdict(counts) {
    if (!Array.isArray(counts) || !counts.length) return false;
    return counts.every(function (n) { return n === 0; });
  }

  // ---------- Can I make it? (transit wave T0) ----------
  // Walking minutes on foot to a stop: straight line × 1.3 (streets are
  // not straight) at 75 m a minute (4.5 km/h), never under a minute.
  var WALK_M_MIN = 75, DETOUR = 1.3;
  var CATCH_OK = 2, CATCH_RUN = -0.5;   // spare minutes: ≥ 2 ok, ≥ −0.5 run, else miss
  function distM(aLat, aLon, bLat, bLon) {
    if (!okLat(aLat) || !okLon(aLon) || !okLat(bLat) || !okLon(bLon)) return null;
    var R = 6371000, r = Math.PI / 180;
    var dLat = (bLat - aLat) * r, dLon = (bLon - aLon) * r;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function walkMin(m) {
    if (typeof m !== "number" || !isFinite(m) || m < 0 || m > 50000) return null;
    return Math.max(1, Math.ceil(m * DETOUR / WALK_M_MIN));
  }
  //   depMs: when the vehicle leaves the stop; walk: minutes on foot.
  //   → "ok" | "run" | "miss" | "" (not known)
  function catchVerdict(depMs, nowMs, walk) {
    if (typeof depMs !== "number" || !isFinite(depMs) || typeof nowMs !== "number" || !isFinite(nowMs)) return "";
    if (typeof walk !== "number" || !isFinite(walk) || walk < 0) return "";
    var spare = (depMs - nowMs) / 60000 - walk;
    if (spare >= CATCH_OK) return "ok";
    if (spare >= CATCH_RUN) return "run";
    return "miss";
  }
  // T4: the other ways to make the same trip, from the distance as the
  // crow flies (an estimate, shown with "≈"; the planner's route has
  // the real one). City speeds: walk 4.5 km/h, bike 15, car 25 with
  // traffic and parking. → [{ mode, min }] or [] (unknown / too far).
  var COMPARE = [["foot", 75, 8000], ["bike", 250, 30000], ["car", 420, 300000]];
  function compareModes(m) {
    if (typeof m !== "number" || !isFinite(m) || m < 0) return [];
    return COMPARE.filter(function (c) { return m <= c[2]; }).map(function (c) {
      return { mode: c[0], min: Math.max(1, Math.ceil(m * DETOUR / c[1]) + (c[0] === "car" ? 3 : 0)) };
    });
  }
  // T4: when to leave for a trip that starts at t0.
  //   → { state: "gone" | "now" | "soon" | "later", min } (min ≥ 0)
  //   "now" = within the next minute, "soon" = within 15 minutes.
  function leaveIn(t0, nowMs) {
    if (typeof t0 !== "number" || !isFinite(t0) || typeof nowMs !== "number" || !isFinite(nowMs)) return null;
    var min = (t0 - nowMs) / 60000;
    if (min < -1) return { state: "gone", min: Math.round(-min) };
    if (min < 1) return { state: "now", min: 0 };
    return { state: min <= 15 ? "soon" : "later", min: Math.floor(min) };
  }
  // ---------- T5: Go mode ----------
  //   it: a normalized itinerary; pos: [lat, lon] or null; nowMs.
  //   → { i, phase, leg, next, m, left, alert, catch }
  //     phase: "walk" | "wait" | "ride" | "done"
  //     m: metres to the leg's end (walk, ride) or to the boarding stop
  //        (wait), null without a position
  //     left: stops to the one to get off at (ride; 1 = the next one)
  //     alert: "" | "board" (it leaves in ≤ 2 min) | "near" (get off at
  //            the next stop) | "off" (get off now)
  //     catch: the walk to the next ride against its departure (walk):
  //            "ok" | "run" | "miss" | ""
  // Time decides the leg; the position moves it on (already at the
  // boarding stop, already off at the stop) and counts the stops.
  var GO = { AT_M: 80, OFF_M: 250, NEAR_STOP_M: 500, BOARD_MS: 120000 };
  function legEnd(l) { return l && l.to && okLat(l.to.lat) ? [l.to.lat, l.to.lon] : null; }
  function goStep(it, pos, nowMs) {
    if (!it || !Array.isArray(it.legs) || !it.legs.length || typeof nowMs !== "number" || !isFinite(nowMs)) return null;
    var legs = it.legs, hasPos = Array.isArray(pos) && okLat(pos[0]) && okLon(pos[1]);
    function dTo(p) { return hasPos && p ? distM(pos[0], pos[1], p[0], p[1]) : null; }
    var last = legs[legs.length - 1], dEnd = dTo(legEnd(last));
    if ((dEnd != null && dEnd <= GO.AT_M && nowMs >= it.t0) || nowMs > it.t1 + 15 * 60000) {
      return { i: legs.length, phase: "done", leg: null, next: null, m: dEnd, left: null, alert: "", "catch": "" };
    }
    var i = 0;
    while (i < legs.length - 1 && nowMs >= legs[i].t1) i++;
    // a walk that is over in place: already at the stop of the next ride
    if (!legs[i].transit && i < legs.length - 1 && legs[i + 1].transit) {
      var b = legs[i + 1].from, db = b && okLat(b.lat) ? dTo([b.lat, b.lon]) : null;
      if (db != null && db <= GO.AT_M) i++;
    }
    // a ride that is over in place: off at its stop before its time
    if (legs[i].transit && i < legs.length - 1) {
      var de = dTo(legEnd(legs[i]));
      if (de != null && de <= GO.AT_M && nowMs >= legs[i].t1 - 90000) i++;
    }
    var l = legs[i], nx = null, k;
    for (k = i + 1; k < legs.length; k++) if (legs[k].transit) { nx = legs[k]; break; }
    var out = { i: i, phase: "walk", leg: l, next: nx, m: null, left: null, alert: "", "catch": "" };
    if (!l.transit) {
      out.m = dTo(legEnd(l));
      if (nx && out.m != null) out["catch"] = catchVerdict(nx.t0, nowMs, walkMin(out.m));
      return out;
    }
    if (nowMs < l.t0) {
      out.phase = "wait";
      out.m = l.from && okLat(l.from.lat) ? dTo([l.from.lat, l.from.lon]) : null;
      // still on the way to the stop: can the walk make it?
      if (out.m != null && out.m > GO.AT_M) out["catch"] = catchVerdict(l.t0, nowMs, walkMin(out.m));
      if (l.t0 - nowMs <= GO.BOARD_MS) out.alert = "board";
      return out;
    }
    out.phase = "ride";
    out.m = dTo(legEnd(l));
    var stops = (Array.isArray(l.stops) ? l.stops : []).concat([l.to]);
    var left = null;
    if (hasPos) {
      var best = -1, bd = Infinity;
      stops.forEach(function (st, j) {
        if (!st || !okLat(st.lat)) return;
        var d = distM(pos[0], pos[1], st.lat, st.lon);
        if (d < bd) { bd = d; best = j; }
      });
      if (best >= 0 && bd <= GO.NEAR_STOP_M) {
        // between two stops the nearer one may be behind: the next one
        // ahead is the one whose time has not passed
        // at a stop: the next one is the first ahead; between two, the
        // nearer one may be behind (its time has passed)
        var tb = stops[best].arr || stops[best].dep;
        var behind = bd <= GO.AT_M * 1.5 || (tb && tb < nowMs - 30000);
        left = stops.length - best - (behind && best < stops.length - 1 ? 1 : 0);
      }
    }
    if (left == null) {
      left = stops.filter(function (st) { var tt = st && (st.arr || st.dep); return !tt || tt > nowMs; }).length;
      if (left < 1) left = 1;
    }
    out.left = Math.max(1, left);
    if ((out.m != null && out.m <= GO.OFF_M) || (out.m == null && l.t1 - nowMs <= 60000)) out.alert = "off";
    else if (out.left <= 1 || (out.m == null && l.t1 - nowMs <= 180000)) out.alert = "near";
    return out;
  }
  // The station exits (OSM railway=subway_entrance /
  // train_station_entrance, Overpass "out" JSON) as clean rows, and the
  // best one: nearest to where the person goes next.
  //   → [{ lat, lon, name, ref, wheel }] (wheel: "yes" | "no" | "limited" | "")
  function normExits(json) {
    var els = json && Array.isArray(json.elements) ? json.elements : [];
    return els.filter(function (e) { return e && e.type === "node" && okLat(e.lat) && okLon(e.lon) && e.tags; }).slice(0, 60).map(function (e) {
      var w = str(e.tags.wheelchair, 10);
      return { lat: e.lat, lon: e.lon, name: str(e.tags.name, 80), ref: str(e.tags.ref, 12),
        wheel: ["yes", "no", "limited"].indexOf(w) >= 0 ? w : "" };
    });
  }
  function bestExit(exits, toward, stepFree) {
    if (!Array.isArray(exits) || !exits.length || !toward || !okLat(toward[0])) return null;
    if (stepFree) {
      var sf = exits.filter(function (x) { return x.wheel === "yes"; });
      if (sf.length) exits = sf;
    }
    var best = null, bd = Infinity;
    exits.forEach(function (x) { var d = distM(x.lat, x.lon, toward[0], toward[1]); if (d < bd) { bd = d; best = x; } });
    return best;
  }
  function exitsQuery(lat, lon) {
    if (!okLat(lat) || !okLon(lon)) return "";
    return "[out:json][timeout:20];node(around:300," + lat.toFixed(6) + "," + lon.toFixed(6) +
      ")[railway~\"^(subway_entrance|train_station_entrance)$\"];out 60;";
  }
  // The trip pinned to Today (device-local "oros-maps-trip"): a clean
  // copy or null. Kept until an hour after its arrival.
  function normTrip(p, nowMs) {
    if (!p || typeof p !== "object" || p.v !== 1) return null;
    if (typeof p.t0 !== "number" || typeof p.t1 !== "number" || !isFinite(p.t0) || !isFinite(p.t1) || p.t1 < p.t0) return null;
    if (typeof nowMs === "number" && p.t1 + 3600000 < nowMs) return null;
    function pt(x) { return x && okLat(x.lat) && okLon(x.lon) ? { lat: x.lat, lon: x.lon, name: str(x.name, 120) } : null; }
    var f = pt(p.from), to = pt(p.to);
    if (!to) return null;
    return { v: 1, t0: p.t0, t1: p.t1, from: f, to: to, line: str(p.line, 40), mode: str(p.mode, 20), board: str(p.board, 120), bt: typeof p.bt === "number" && isFinite(p.bt) ? p.bt : p.t0 };
  }
  function tripOf(it) {
    if (!it || !Array.isArray(it.legs) || !it.legs.length) return null;
    var a = it.legs[0].from, b = it.legs[it.legs.length - 1].to;
    var ride = it.legs.filter(function (l) { return l.transit; })[0];
    return normTrip({ v: 1, t0: it.t0, t1: it.t1, from: a, to: b, line: ride ? ride.line : "", mode: ride ? ride.mode : "",
      board: ride ? ride.from.name : "", bt: ride ? ride.t0 : it.t0 });
  }

  // The stops near a point, nearest on foot first: [{ s, m, walk }].
  function stopsByWalk(stops, lat, lon, k) {
    if (!Array.isArray(stops) || !okLat(lat) || !okLon(lon)) return [];
    var seen = {};
    return stops.filter(function (s) {
      if (!s || !s.id || !okLat(s.lat) || !okLon(s.lon) || seen[s.id]) return false;
      seen[s.id] = 1; return true;
    }).map(function (s) {
      var m = distM(lat, lon, s.lat, s.lon);
      return { s: s, m: Math.round(m), walk: walkMin(m) };
    }).sort(function (a, b) { return a.m - b.m; })
      .slice(0, Math.max(0, Math.min(8, k || 3)));
  }
  // Where a departure time comes from: "live" (the operator's live
  // data) or "sched" (the timetable).
  function timeSource(row) { return row && (row.rt === true || row.live === true) ? "live" : "sched"; }

  // ---------- OASA Telematics (live bus arrivals in Athens) ----------
  // Transitous names Athens bus stops "gr-Athens-Bus_<code>", the
  // same code OASA uses (zero-padded to 6 digits). The answers come
  // through the orOS relay (op "oasa"); these are strict copies.
  function oasaStop(stopId) {
    var m = typeof stopId === "string" && /^gr-Athens-Bus_(\d{1,10})$/.exec(stopId);
    if (!m) return "";
    var c = m[1];
    while (c.length < 6) c = "0" + c;
    return c;
  }
  function pick(o, keys) {
    for (var i = 0; i < keys.length; i++) { var v = o[keys[i]]; if (typeof v === "string" || typeof v === "number") return String(v); }
    return "";
  }
  //   → { "<route code>": { line, descr } }
  function normOasaRoutes(j, lang) {
    var out = {};
    if (!Array.isArray(j)) return out;
    j.slice(0, 200).forEach(function (r) {
      if (!r || typeof r !== "object") return;
      var code = pick(r, ["RouteCode", "route_code"]);
      if (!/^\d{1,10}$/.test(code)) return;
      var el = pick(r, ["RouteDescr", "route_descr"]), en = pick(r, ["RouteDescrEng", "route_descr_eng"]);
      out[code] = { line: str(pick(r, ["LineID", "line_id"]), 12), descr: str(lang === "el" ? el || en : en || el) };
    });
    return out;
  }
  //   → [{ min, line, descr, route, veh }] soonest first
  function normOasaArrivals(j, routes) {
    if (!Array.isArray(j)) return [];
    routes = routes || {};
    var out = [];
    j.slice(0, 100).forEach(function (a) {
      if (!a || typeof a !== "object") return;
      var code = pick(a, ["route_code", "RouteCode"]), min = parseInt(pick(a, ["btime2"]), 10);
      if (!/^\d{1,10}$/.test(code) || !isFinite(min) || min < 0 || min > 300) return;
      var r = routes[code] || {};
      var veh = pick(a, ["veh_code", "VEH_NO"]);
      out.push({ min: min, line: r.line || "", descr: r.descr || "", route: code, veh: /^\d{1,10}$/.test(veh) ? veh : "" });
    });
    out.sort(function (a, b) { return a.min - b.min; });
    return out.slice(0, 20);
  }

  // OASA getBusLocation: where the buses of one route are now.
  //   → [{ veh, lat, lon, at }] (at: ms of the fix, or null); fixes
  //   older than 10 minutes, or far outside Attica, are left out.
  function normOasaVehicles(j, nowMs) {
    if (!Array.isArray(j)) return [];
    var out = [];
    j.slice(0, 200).forEach(function (v) {
      if (!v || typeof v !== "object") return;
      var lat = parseFloat(pick(v, ["CS_LAT", "cs_lat"])), lon = parseFloat(pick(v, ["CS_LNG", "cs_lng"]));
      if (!okLat(lat) || !okLon(lon) || lat < 37.3 || lat > 38.6 || lon < 22.9 || lon > 24.4) return;
      var veh = pick(v, ["VEH_NO", "veh_no"]);
      var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(pick(v, ["CS_DATE", "cs_date"]));
      var at = null;
      if (m) {
        // Athens wall time → UTC (EET/EEST from the date itself)
        var guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
        at = guess - athensOffsetMin(guess) * 60000;
      }
      if (at != null && typeof nowMs === "number" && nowMs - at > 600000) return;
      out.push({ veh: /^\d{1,10}$/.test(veh) ? veh : "", lat: lat, lon: lon, at: at });
    });
    return out;
  }
  // Minutes east of UTC in Athens at that moment (EU rule: EEST from
  // the last Sunday of March 01:00 UTC to the last Sunday of October).
  function athensOffsetMin(ms) {
    var y = new Date(ms).getUTCFullYear();
    function lastSun(mo) { var d = new Date(Date.UTC(y, mo + 1, 0, 1)); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d.getTime(); }
    return ms >= lastSun(2) && ms < lastSun(9) ? 180 : 120;
  }
  // Go mode: the live arrival of this ride at its boarding stop, from
  // the stop's OASA arrivals: same line, the first one that is not
  // more than 5 minutes before the timetable says (or any, if the
  // line is not known). → minutes or null
  function oasaLiveFor(rows, line, schedMs, nowMs) {
    if (!Array.isArray(rows) || !rows.length) return null;
    var want = String(line || "").replace(/\s+/g, "").toUpperCase();
    var mine = rows.filter(function (r) { return r && isFinite(r.min) && (!want || String(r.line || "").replace(/\s+/g, "").toUpperCase() === want); });
    if (!mine.length) return null;
    var lim = typeof schedMs === "number" && isFinite(schedMs) && typeof nowMs === "number" ? (schedMs - nowMs) / 60000 - 5 : -Infinity;
    for (var i = 0; i < mine.length; i++) if (mine[i].min >= lim) return mine[i].min;
    return null;
  }

  // ---------- T6: shared bikes and scooters (GBFS 2.x) ----------
  // The open systems in Greece (Mobility Database), each with the box
  // it serves: asked only while the map shows that box.
  var GBFS = [
    // Only feeds under an open licence (nextbike: CC0). Dott Athens left out:
    // its feeds are given under a separate API licence agreement.
    { id: "nextbike-alimos", name: "nextbike Alimos", url: "https://gbfs.nextbike.net/maps/gbfs/v2/nextbike_gv/gbfs.json", box: [37.89, 23.69, 37.94, 23.75] }
  ];
  function gbfsIn(bounds) {   // bounds [s, w, n, e]
    if (!Array.isArray(bounds) || bounds.length !== 4) return [];
    return GBFS.filter(function (g) { return !(g.box[2] < bounds[0] || g.box[0] > bounds[2] || g.box[3] < bounds[1] || g.box[1] > bounds[3]); });
  }
  // The discovery file → { name: https url } of the feeds we read.
  function gbfsFeeds(j, lang) {
    var d = j && j.data, out = {};
    if (!d || typeof d !== "object") return out;
    var list = Array.isArray(d.feeds) ? d.feeds : null;
    if (!list) { var k = d[lang] || d.en || d[Object.keys(d)[0]]; list = k && Array.isArray(k.feeds) ? k.feeds : []; }
    list.slice(0, 40).forEach(function (f) {
      if (!f || typeof f.name !== "string" || typeof f.url !== "string" || !/^https:\/\/[^\s]+$/.test(f.url)) return;
      if (["free_bike_status", "vehicle_status", "station_information", "station_status", "vehicle_types"].indexOf(f.name) >= 0) out[f.name] = f.url;
    });
    return out;
  }
  function gbfsKinds(types) {
    var out = {};
    var l = types && types.data && Array.isArray(types.data.vehicle_types) ? types.data.vehicle_types : [];
    l.slice(0, 50).forEach(function (t) {
      if (!t || typeof t.vehicle_type_id !== "string") return;
      out[t.vehicle_type_id] = t.form_factor === "scooter" || t.form_factor === "scooter_standing" || t.form_factor === "scooter_seated" ? "scooter" : "bike";
    });
    return out;
  }
  // Free-floating vehicles → [{ lat, lon, kind, km }] (kind bike | scooter;
  // km: range left when the feed says), reserved or disabled ones left out.
  function normGbfsFree(j, kinds) {
    var d = j && j.data, l = d && (Array.isArray(d.bikes) ? d.bikes : Array.isArray(d.vehicles) ? d.vehicles : null);
    if (!l) return [];
    kinds = kinds || {};
    var out = [];
    l.slice(0, 3000).forEach(function (b) {
      if (!b || !okLat(b.lat) || !okLon(b.lon) || b.is_reserved === true || b.is_disabled === true || b.is_reserved === 1 || b.is_disabled === 1) return;
      var km = typeof b.current_range_meters === "number" && isFinite(b.current_range_meters) ? Math.round(b.current_range_meters / 1000) : null;
      out.push({ lat: b.lat, lon: b.lon, kind: kinds[b.vehicle_type_id] || "bike", km: km });
    });
    return out;
  }
  // Docks → [{ lat, lon, name, bikes, docks }] (renting stations only).
  function normGbfsStations(info, status) {
    var a = info && info.data && Array.isArray(info.data.stations) ? info.data.stations : [];
    var b = status && status.data && Array.isArray(status.data.stations) ? status.data.stations : [];
    var st = {};
    b.slice(0, 3000).forEach(function (x) { if (x && typeof x.station_id === "string") st[x.station_id] = x; });
    var out = [];
    a.slice(0, 3000).forEach(function (x) {
      if (!x || typeof x.station_id !== "string" || !okLat(x.lat) || !okLon(x.lon)) return;
      var s2 = st[x.station_id];
      if (!s2 || s2.is_renting === false || s2.is_renting === 0) return;
      var nb = Number(s2.num_bikes_available != null ? s2.num_bikes_available : s2.num_vehicles_available);
      var nd = Number(s2.num_docks_available);
      var nm = typeof x.name === "string" ? x.name : Array.isArray(x.name) && x.name[0] ? x.name[0].text : "";
      out.push({ lat: x.lat, lon: x.lon, name: str(nm, 80), bikes: isFinite(nb) && nb >= 0 ? Math.min(nb, 999) : 0, docks: isFinite(nd) && nd >= 0 ? Math.min(nd, 999) : null });
    });
    return out;
  }

  var API = {
    VER: VER, BASE: BASE, API_VERSIONS: API_VERSIONS, SOURCES_URL: SOURCES_URL,
    MODES: MODES, GROUP_COLOR: GROUP_COLOR, TIME_MODES: TIME_MODES,
    modeOf: modeOf, groupOf: groupOf, emojiOf: emojiOf, textOn: textOn, color: color,
    nearestStops: nearestStops, staleVerdict: staleVerdict,
    distM: distM, walkMin: walkMin, compareModes: compareModes, leaveIn: leaveIn, normSaved: normSaved,
    normOasaVehicles: normOasaVehicles, athensOffsetMin: athensOffsetMin, oasaLiveFor: oasaLiveFor,
    GBFS: GBFS, gbfsIn: gbfsIn, gbfsFeeds: gbfsFeeds, gbfsKinds: gbfsKinds, normGbfsFree: normGbfsFree, normGbfsStations: normGbfsStations,
    goStep: goStep, normExits: normExits, bestExit: bestExit, exitsQuery: exitsQuery, normTrip: normTrip, tripOf: tripOf, catchVerdict: catchVerdict, stopsByWalk: stopsByWalk, timeSource: timeSource,
    oasaStop: oasaStop, normOasaRoutes: normOasaRoutes, normOasaArrivals: normOasaArrivals,
    planUrl: planUrl, stoptimesUrl: stoptimesUrl, stopsUrl: stopsUrl, tripsUrl: tripsUrl,
    tripsPrecision: tripsPrecision,
    decodePolyline: decodePolyline, encodePolyline: encodePolyline,
    normPlace: normPlace, normLeg: normLeg, normItin: normItin, normPlan: normPlan,
    normStopTimes: normStopTimes, normStops: normStops, normTrips: normTrips, withPrecision: withPrecision,
    vehiclePos: vehiclePos, hhmm: hhmm, delayMin: delayMin,
    fromLocalInput: fromLocalInput, toLocalInput: toLocalInput, normPrefs: normPrefs,
    itinText: itinText, itinTrack: itinTrack
  };
  if (typeof module === "object" && module.exports) module.exports = API;
  else root.OrosMapsTransit = API;
})(typeof window !== "undefined" ? window : this);
