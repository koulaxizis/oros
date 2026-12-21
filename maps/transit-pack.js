// ============================================================
// orOS Maps — transit-pack.js (transit wave T2, v1.0.0).
// Pure functions, no DOM, no network: Node-tested in
// tests/maps-transit-pack.test.js.
//
// Reads the orOS transit packs that koulaxizis/oros-transit builds every
// night from the official GTFS (format 1, see FORMAT.md there), so stop
// boards and lines work without internet:
//   - normManifest(): a strict copy of manifest.json (only https pack
//     URLs on the packs site, sizes and hashes checked).
//   - open(): checks a pack's shape and indexes it (stop → patterns,
//     a grid for "stops near here", station groups).
//   - departures(): the next departures at a stop (and its station's
//     other platforms) from the timetable, each marked "sched" or "est"
//     (a day the builder filled or repeated, never shown as fact).
//   - nearStops(), lineAt(), tripStops(): stops around a point, the
//     lines through a stop, and one trip's stops with its times.
// Service days are counted in Europe/Athens time, as the feeds are.
//
// API: window.OrosTransitPack (module.exports in Node).
// ============================================================
(function (root) {
  "use strict";

  var VER = "1.0.0";
  var FORMAT = 1;
  var SITE = "https://koulaxizis.github.io/oros-transit/";
  var TZ = "Europe/Athens";
  var DAY = 86400000;
  var MAX_PACK = 80 * 1024 * 1024;
  var STR_MAX = 120;

  function str(v, max) { return typeof v === "string" ? v.slice(0, max || STR_MAX) : ""; }
  function num(v) { return typeof v === "number" && isFinite(v) ? v : null; }
  function ymdOk(v) { return typeof v === "number" && v >= 19700101 && v <= 29991231; }

  // ---------- manifest ----------
  function normName(n) {
    n = n && typeof n === "object" ? n : {};
    return { en: str(n.en), el: str(n.el), de: str(n.de) };
  }
  function normManifest(j) {
    var out = { built: "", packs: [], areas: {} };
    if (!j || typeof j !== "object" || j.format !== FORMAT || !Array.isArray(j.packs)) return out;
    out.built = str(j.built, 40);
    if (j.areas && typeof j.areas === "object") {
      Object.keys(j.areas).slice(0, 40).forEach(function (k) {
        if (/^[a-z0-9-]{1,40}$/.test(k)) out.areas[k] = normName(j.areas[k]);
      });
    }
    var seen = {};
    j.packs.slice(0, 60).forEach(function (p) {
      if (!p || typeof p !== "object") return;
      var id = str(p.id, 40);
      if (!/^[a-z0-9-]{1,40}$/.test(id) || seen[id]) return;
      if (typeof p.url !== "string" || !/^packs\/[a-z0-9-]{1,40}\.[0-9a-f]{12}\.json$/.test(p.url)) return;
      if (typeof p.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(p.sha256)) return;
      var bytes = num(p.bytes);
      if (!bytes || bytes < 2 || bytes > MAX_PACK) return;
      seen[id] = 1;
      var v = p.valid && typeof p.valid === "object" ? p.valid : {};
      var e = p.estimate && typeof p.estimate === "object" ? p.estimate : {};
      var l = p.licence && typeof p.licence === "object" ? p.licence : {};
      var s = p.source && typeof p.source === "object" ? p.source : {};
      out.packs.push({
        id: id, area: /^[a-z0-9-]{1,40}$/.test(p.area || "") ? p.area : "", name: normName(p.name),
        url: SITE + p.url, bytes: bytes, sha256: p.sha256, built: str(p.built, 40), stale: p.stale === true,
        valid: { from: ymdOk(v.from) ? v.from : null, to: ymdOk(v.to) ? v.to : null },
        estDays: num(e.days) || 0,
        modes: Array.isArray(p.modes) ? p.modes.filter(function (m) { return typeof m === "number"; }).slice(0, 20) : [],
        licence: { id: str(l.id, 40), by: str(l.by), url: /^https:\/\//.test(l.url || "") ? str(l.url, 300) : "" },
        page: /^https:\/\//.test(s.page || "") ? str(s.page, 300) : ""
      });
    });
    return out;
  }

  // ---------- time ----------
  function ymdToUtc(n) { return Date.UTC(Math.floor(n / 10000), Math.floor(n / 100) % 100 - 1, n % 100); }
  function utcToYmd(ms) { var d = new Date(ms); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); }
  var fmt = null;
  function parts(ms) {
    if (!fmt) fmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    var o = {};
    fmt.formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = p.value; });
    return o;
  }
  // Minutes Athens is ahead of UTC at that moment.
  function tzOffset(ms) {
    var p = parts(ms);
    var asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
    return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000);
  }
  // The Athens calendar day of a moment, as YYYYMMDD.
  function localYmd(ms) { var p = parts(ms); return +p.year * 10000 + +p.month * 100 + +p.day; }
  // GTFS time 0 of a service day = noon minus 12 h, local time (so a
  // clock change day still counts from the right hour).
  function serviceZero(ymd) {
    var noonUtc = ymdToUtc(ymd) + 12 * 3600000;
    var noon = noonUtc - tzOffset(noonUtc) * 60000;
    return noon - 12 * 3600000;
  }

  // ---------- bits ----------
  function b64(s) {
    if (typeof s !== "string" || s.length > 4096 || !/^[A-Za-z0-9+/=]*$/.test(s)) return null;
    if (typeof atob === "function") {
      var bin = atob(s), u = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return u;
    }
    return new Uint8Array(Buffer.from(s, "base64"));
  }
  function bit(u8, i) { return i >= 0 && (i >> 3) < u8.length ? (u8[i >> 3] >> (i & 7)) & 1 : 0; }

  // ---------- modes ----------
  // GTFS route_type (basic and extended) → Transitous-style mode names,
  // so the board shows packs and Transitous rows the same way.
  function modeOfType(t) {
    if (t === 0 || (t >= 900 && t < 1000)) return "TRAM";
    if (t === 1 || (t >= 400 && t < 500)) return "SUBWAY";
    if (t === 109 || t === 300) return "SUBURBAN";
    if (t === 2 || t === 12 || (t >= 100 && t < 200)) return "RAIL";
    if (t === 4 || t === 1000 || t === 1200) return "FERRY";
    if (t === 5) return "CABLE_CAR";
    if (t === 6 || t === 1300) return "AERIAL_LIFT";
    if (t === 7 || t === 1400) return "FUNICULAR";
    if (t === 200) return "COACH";
    return "BUS"; // 3, 11 (trolley), 700-899
  }
  function isTrolley(t) { return t === 11 || t === 800; }

  // ---------- open ----------
  function arr(a, n) { return Array.isArray(a) && a.length === n ? a : null; }
  function open(j, meta) {
    if (!j || typeof j !== "object" || j.format !== FORMAT) throw new Error("pack format");
    if (!ymdOk(j.d0) || !(j.days > 0 && j.days <= 400)) throw new Error("pack window");
    var st = j.stops || {}, n = Array.isArray(st.id) ? st.id.length : 0;
    if (!n || n > 200000) throw new Error("pack stops");
    var stops = { id: arr(st.id, n), name: arr(st.name, n), lat: arr(st.lat, n), lon: arr(st.lon, n),
      parent: arr(st.parent, n), code: arr(st.code, n) || [], wheel: arr(st.wheel, n) || [] };
    if (!stops.id || !stops.name || !stops.lat || !stops.lon || !stops.parent) throw new Error("pack stops");
    var rt = j.routes || {}, nr = Array.isArray(rt.id) ? rt.id.length : 0;
    var routes = { id: arr(rt.id, nr), short: arr(rt.short, nr), long: arr(rt.long, nr), type: arr(rt.type, nr),
      color: arr(rt.color, nr), text: arr(rt.text, nr) };
    if (!nr || !routes.id || !routes.type) throw new Error("pack routes");
    var sv = j.services || {}, ns = Array.isArray(sv.id) ? sv.id.length : 0;
    if (!ns || !arr(sv.days, ns)) throw new Error("pack services");
    var svcBits = sv.days.map(b64);
    if (svcBits.some(function (b) { return !b; })) throw new Error("pack services");
    var est = b64(j.est || "") || new Uint8Array(0);
    if (!Array.isArray(j.patterns) || !j.patterns.length) throw new Error("pack patterns");
    var at = new Array(n);
    var pats = [];
    j.patterns.forEach(function (p, pi) {
      if (!p || !Array.isArray(p.s) || p.s.length < 2 || !Array.isArray(p.prof) || !p.t) return;
      if (!(p.r >= 0 && p.r < nr)) return;
      var nt = Array.isArray(p.t.s) ? p.t.s.length : 0;
      if (!nt || !arr(p.t.v, nt) || !arr(p.t.p, nt)) return;
      var okS = p.s.every(function (x) { return x >= 0 && x < n; });
      var okP = p.prof.every(function (q) { return q && Array.isArray(q.d) && q.d.length === p.s.length && (!q.a || q.a.length === p.s.length); });
      if (!okS || !okP) return;
      var k = pats.length;
      // no headsign, or one naming where the trip starts (some feeds do):
      // the last stop says where it goes
      var h = str(p.h);
      if (!h || normName2(h) === normName2(stops.name[p.s[0]])) h = str(stops.name[p.s[p.s.length - 1]]);
      pats.push({ r: p.r, h: h, dir: p.dir === 0 || p.dir === 1 ? p.dir : null, s: p.s, prof: p.prof,
        ts: p.t.s, tv: p.t.v, tp: p.t.p, tid: arr(p.t.id, nt) || [] });
      p.s.forEach(function (sx, pos) { (at[sx] || (at[sx] = [])).push(k, pos); });
    });
    if (!pats.length) throw new Error("pack patterns");
    // children of each station, so a board covers all its platforms
    var kids = {};
    for (var i = 0; i < n; i++) {
      var pa = stops.parent[i];
      if (pa >= 0 && pa < n) (kids[pa] || (kids[pa] = [])).push(i);
    }
    // grid of ~0.005° cells for nearby stops
    var grid = {};
    for (var g = 0; g < n; g++) {
      if (!at[g]) continue;
      var key = Math.floor(stops.lat[g] / 0.005) + ":" + Math.floor(stops.lon[g] / 0.005);
      (grid[key] || (grid[key] = [])).push(g);
    }
    return {
      id: str(j.id, 40), meta: meta || {}, agency: Array.isArray(j.agency) ? j.agency.map(function (a) { return str(a); }).slice(0, 10) : [],
      d0: j.d0, z0: ymdToUtc(j.d0), days: j.days, valid: j.valid || {}, est: est,
      stops: stops, routes: routes, svc: svcBits, pats: pats, at: at, kids: kids, grid: grid
    };
  }

  // ---------- queries ----------
  function dist(aLat, aLon, bLat, bLon) {
    var R = 6371000, r = Math.PI / 180;
    var dLat = (bLat - aLat) * r, dLon = (bLon - aLon) * r;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  }
  // Stops with departures within `radius` metres, nearest first:
  // [{ i, id, name, lat, lon, m }]. Platforms of one station count once
  // (as the station) when the station is in the pack.
  function nearStops(P, lat, lon, k, radius) {
    radius = radius || 500; k = k || 6;
    var cy = Math.floor(lat / 0.005), cx = Math.floor(lon / 0.005), reach = Math.ceil(radius / 400) + 1;
    var best = {}, out = [];
    for (var y = cy - reach; y <= cy + reach; y++) for (var x = cx - reach; x <= cx + reach; x++) {
      (P.grid[y + ":" + x] || []).forEach(function (i) {
        var m = dist(lat, lon, P.stops.lat[i], P.stops.lon[i]);
        if (m > radius) return;
        var pa = P.stops.parent[i], key = pa >= 0 ? pa : i;
        if (best[key] == null || m < best[key].m) best[key] = { i: key, m: m };
      });
    }
    Object.keys(best).forEach(function (k2) {
      var b = best[k2], i = b.i;
      out.push({ i: i, id: P.stops.id[i], name: str(P.stops.name[i]), lat: P.stops.lat[i], lon: P.stops.lon[i], m: Math.round(b.m) });
    });
    out.sort(function (a, b) { return a.m - b.m; });
    return out.slice(0, k);
  }
  function stopIndex(P, id) {
    if (!P._ix) { P._ix = {}; P.stops.id.forEach(function (s, i) { P._ix[s] = i; }); }
    return P._ix[id] == null ? -1 : P._ix[id];
  }
  function group(P, i) { return (P.kids[i] || []).concat([i]); }
  function lineOf(P, r) {
    var c = typeof P.routes.color[r] === "string" && /^[0-9A-F]{6}$/i.test(P.routes.color[r]) ? P.routes.color[r].toLowerCase() : "";
    var tc = typeof P.routes.text[r] === "string" && /^[0-9A-F]{6}$/i.test(P.routes.text[r]) ? P.routes.text[r].toLowerCase() : "";
    var type = P.routes.type[r];
    return { line: str(P.routes.short[r] || P.routes.long[r], 24), mode: modeOfType(type), trolley: isTrolley(type),
      color: c, textColor: c ? (tc || "") : "", routeName: str(P.routes.long[r]) };
  }
  // Departures at stop index `i` (and its platforms) from `now`, up to `n`
  // rows within `hours`. Each row: { t, sched, src: "sched"|"est", line,
  // mode, color, textColor, headsign, pat, trip, day } with t in ms.
  function departures(P, i, now, opts) {
    opts = opts || {};
    var n = opts.n || 20, until = now + (opts.hours || 6) * 3600000, from = now - (opts.back || 60000);
    var rows = [];
    var today = localYmd(now);
    var stopsIn = group(P, i);
    // yesterday's late trips (times past 24:00) can still be running
    [-1, 0, 1].forEach(function (dd) {
      var ymd = utcToYmd(ymdToUtc(today) + dd * DAY);
      var idx = Math.round((ymdToUtc(ymd) - P.z0) / DAY);
      if (idx < 0 || idx >= P.days) return;
      var zero = serviceZero(ymd), estDay = bit(P.est, idx) === 1;
      stopsIn.forEach(function (si) {
        var at = P.at[si];
        if (!at) return;
        for (var a = 0; a < at.length; a += 2) {
          var p = P.pats[at[a]], pos = at[a + 1];
          if (pos === p.s.length - 1) continue; // the last stop: nobody boards there
          var L = null;
          for (var k = 0; k < p.ts.length; k++) {
            var prof = p.prof[p.tp[k]];
            if (!prof) continue;
            var t = zero + (p.ts[k] + prof.d[pos]) * 1000;
            if (t < from || t > until) continue;
            var sb = P.svc[p.tv[k]];
            if (!sb || !bit(sb, idx)) continue;
            if (!L) L = lineOf(P, p.r);
            rows.push({ t: t, sched: t, rt: false, src: estDay ? "est" : "sched", line: L.line, mode: L.mode, trolley: L.trolley,
              color: L.color, textColor: L.textColor, headsign: p.h, pat: at[a], pos: pos, trip: k, day: ymd });
          }
        }
      });
    });
    rows.sort(function (a, b) { return a.t - b.t; });
    return rows.slice(0, n);
  }
  // The lines through a stop: [{ pat, line, mode, color, textColor, headsign }],
  // one per pattern, sorted by line name.
  function linesAt(P, i) {
    var out = [], seen = {};
    group(P, i).forEach(function (si) {
      var at = P.at[si] || [];
      for (var a = 0; a < at.length; a += 2) {
        var p = P.pats[at[a]];
        if (at[a + 1] === p.s.length - 1) continue;
        var key = p.r + "|" + p.h;
        if (seen[key]) continue;
        seen[key] = 1;
        var L = lineOf(P, p.r);
        out.push({ pat: at[a], line: L.line, mode: L.mode, trolley: L.trolley, color: L.color, textColor: L.textColor, headsign: p.h });
      }
    });
    out.sort(function (a, b) { return a.line.localeCompare(b.line, "el", { numeric: true }) || a.headsign.localeCompare(b.headsign, "el"); });
    return out;
  }
  // One trip's stops with their times: [{ i, name, lat, lon, t }].
  function tripStops(P, pat, trip, ymd) {
    var p = P.pats[pat];
    if (!p || !(trip >= 0 && trip < p.ts.length)) return [];
    var prof = p.prof[p.tp[trip]], zero = serviceZero(ymd);
    return p.s.map(function (si, pos) {
      return { i: si, name: str(P.stops.name[si]), lat: P.stops.lat[si], lon: P.stops.lon[si],
        t: zero + (p.ts[trip] + (prof.a ? prof.a[pos] : prof.d[pos])) * 1000 };
    });
  }
  // The pack's stops matching a stop elsewhere (Transitous): the nearest
  // within 60 m, or within 150 m when the names agree.
  function matchStop(P, name, lat, lon) {
    var near = nearStops(P, lat, lon, 8, 150);
    var nm = normName2(name);
    for (var k = 0; k < near.length; k++) {
      if (near[k].m <= 60) return near[k];
      if (nm && normName2(near[k].name) === nm) return near[k];
    }
    return null;
  }
  function normName2(s) {
    return str(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9α-ω]+/g, "");
  }
  // The day bits say whether the pack covers `now` at all (a day in its window).
  function covers(P, now) {
    var idx = Math.round((ymdToUtc(localYmd(now)) - P.z0) / DAY);
    return idx >= 0 && idx < P.days;
  }
  function isEstimate(P, now) {
    var idx = Math.round((ymdToUtc(localYmd(now)) - P.z0) / DAY);
    return bit(P.est, idx) === 1;
  }

  var API = {
    VER: VER, FORMAT: FORMAT, SITE: SITE, MANIFEST: SITE + "manifest.json",
    normManifest: normManifest, open: open, departures: departures, nearStops: nearStops, linesAt: linesAt,
    tripStops: tripStops, matchStop: matchStop, lineOf: lineOf, stopIndex: stopIndex, covers: covers, isEstimate: isEstimate,
    modeOfType: modeOfType, serviceZero: serviceZero, localYmd: localYmd, tzOffset: tzOffset
  };
  if (typeof module === "object" && module.exports) module.exports = API;
  else root.OrosTransitPack = API;
})(typeof window !== "undefined" ? window : this);
