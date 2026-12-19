// ============================================================
// orOS Maps — transit-raptor.js (transit wave T3, v1.0.0).
// Pure functions, no DOM, no network: Node-tested in
// tests/maps-transit-raptor.test.js.
//
// Trip planning on this device from the orOS transit packs (opened with
// OrosTransitPack.open), with RAPTOR (Delling, Pajor, Werneck 2012):
// rounds of "ride one more line", each round scanning only the lines
// through stops that got better in the round before, then short walks
// between nearby stops. It returns the fastest journey for each number
// of changes, in the itinerary shape the Maps sheet already draws
// (transit-core normItin), marked src "device" and est when a ride is on
// a day the timetable only estimates.
//
//   network(packs)  → joins packs (Athens buses + metro) into one graph,
//                     with walking links up to 300 m between their stops
//   plan(net, from, to, atMs, opts) → [itinerary]
//
// Since 1.1.0 (T7): reach() — every stop reachable within a time from
// a point (the isochrone, "how far in 30 minutes").
// API: window.OrosTransitRaptor (module.exports in Node).
// ============================================================
(function (root) {
  "use strict";

  var VER = "1.1.0";
  var WALK_M_MIN = 75, DETOUR = 1.3;     // as transit-core walkMin
  var LINK_M = 300, ACCESS_M = 1000, CHANGE_S = 60, MAX_ROUNDS = 5;
  var DAY_S = 86400;

  function dist(aLat, aLon, bLat, bLon) {
    var R = 6371000, r = Math.PI / 180;
    var dLat = (bLat - aLat) * r, dLon = (bLon - aLon) * r;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  }
  function walkS(m) { return Math.round(m * DETOUR / WALK_M_MIN * 60); }
  function bit(u8, i) { return i >= 0 && (i >> 3) < u8.length ? (u8[i >> 3] >> (i & 7)) & 1 : 0; }

  // ---------- network ----------
  function network(packs) {
    var S = { lat: [], lon: [], name: [], pack: [], li: [] };
    var R = [];            // routes: { P, pat, stops: [global], maxD: [] }
    var off = [];
    packs.forEach(function (P, pi) {
      off[pi] = S.lat.length;
      for (var i = 0; i < P.stops.id.length; i++) {
        S.lat.push(P.stops.lat[i]); S.lon.push(P.stops.lon[i]); S.name.push(P.stops.name[i]); S.pack.push(pi); S.li.push(i);
      }
      P.pats.forEach(function (p, k) {
        var maxD = p.s.map(function (x, pos) {
          var m = 0;
          for (var q = 0; q < p.prof.length; q++) if (p.prof[q].d[pos] > m) m = p.prof[q].d[pos];
          return m;
        });
        R.push({ pi: pi, P: P, pat: k, p: p, stops: p.s.map(function (x) { return x + off[pi]; }), maxD: maxD });
      });
    });
    var n = S.lat.length;
    var stopRoutes = new Array(n);
    R.forEach(function (r, ri) {
      r.stops.forEach(function (s, pos) { (stopRoutes[s] || (stopRoutes[s] = [])).push(ri, pos); });
    });
    // walking links between stops that have departures, across packs too
    var grid = {}, cell = 0.004;
    for (var s = 0; s < n; s++) {
      if (!stopRoutes[s]) continue;
      var key = Math.floor(S.lat[s] / cell) + ":" + Math.floor(S.lon[s] / cell);
      (grid[key] || (grid[key] = [])).push(s);
    }
    var links = new Array(n);
    for (var a = 0; a < n; a++) {
      if (!stopRoutes[a]) continue;
      var cy = Math.floor(S.lat[a] / cell), cx = Math.floor(S.lon[a] / cell), out = [];
      for (var y = cy - 1; y <= cy + 1; y++) for (var x = cx - 1; x <= cx + 1; x++) {
        var list = grid[y + ":" + x];
        if (!list) continue;
        for (var j = 0; j < list.length; j++) {
          var b = list[j];
          if (b === a) continue;
          var m = dist(S.lat[a], S.lon[a], S.lat[b], S.lon[b]);
          if (m <= LINK_M) out.push(b, walkS(m), Math.round(m));
        }
      }
      if (out.length) links[a] = out;
    }
    return { S: S, R: R, stopRoutes: stopRoutes, links: links, grid: grid, cell: cell, packs: packs, n: n };
  }
  function near(net, lat, lon, radius) {
    var cell = net.cell, reach = Math.ceil(radius / 350) + 1;
    var cy = Math.floor(lat / cell), cx = Math.floor(lon / cell), out = [];
    for (var y = cy - reach; y <= cy + reach; y++) for (var x = cx - reach; x <= cx + reach; x++) {
      var list = net.grid[y + ":" + x];
      if (!list) continue;
      for (var j = 0; j < list.length; j++) {
        var s = list[j], m = dist(lat, lon, net.S.lat[s], net.S.lon[s]);
        if (m <= radius) out.push({ s: s, m: m, w: walkS(m) });
      }
    }
    return out;
  }

  // ---------- time ----------
  // Day index of a service day in a pack's window, or -1.
  function dayIdx(P, ymd) {
    var z = Date.UTC(Math.floor(ymd / 10000), Math.floor(ymd / 100) % 100 - 1, ymd % 100);
    var i = Math.round((z - P.z0) / 86400000);
    return i >= 0 && i < P.days ? i : -1;
  }
  function prevYmd(ymd) {
    var d = new Date(Date.UTC(Math.floor(ymd / 10000), Math.floor(ymd / 100) % 100 - 1, ymd % 100) - 86400000);
    return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  }

  // The earliest trip of route r leaving position pos at or after t
  // (seconds from today's service zero), today's or yesterday's (late
  // trips). → { k, shift, dep } or null.
  function earliest(r, pos, t, days) {
    var p = r.p, best = null;
    for (var dd = 0; dd < days.length; dd++) {
      var D = days[dd], idx = D.idx[r.pi];
      if (idx < 0) continue;
      var shift = D.shift, need = t - shift;    // in that day's seconds
      // trips are sorted by start; departure = start + d[pos] >= start
      var lo = 0, hi = p.ts.length, lim = need - r.maxD[pos];
      while (lo < hi) { var mid = (lo + hi) >> 1; if (p.ts[mid] < lim) lo = mid + 1; else hi = mid; }
      for (var k = lo; k < p.ts.length; k++) {
        if (best && p.ts[k] + shift >= best.dep) break;
        var prof = p.prof[p.tp[k]];
        var dep = p.ts[k] + prof.d[pos];
        if (dep < need) continue;
        var sb = r.P.svc[p.tv[k]];
        if (!sb || !bit(sb, idx)) continue;
        if (!best || dep + shift < best.dep) best = { k: k, shift: shift, dep: dep + shift, idx: idx };
      }
    }
    return best;
  }
  function arrAt(r, k, pos, shift) {
    var prof = r.p.prof[r.p.tp[k]];
    return r.p.ts[k] + (prof.a ? prof.a[pos] : prof.d[pos]) + shift;
  }
  function depAt(r, k, pos, shift) {
    return r.p.ts[k] + r.p.prof[r.p.tp[k]].d[pos] + shift;
  }

  // ---------- RAPTOR ----------
  // from, to: { lat, lon, name }; atMs: leave at or after.
  // opts: { zero(ymd) → ms, localYmd(ms) → ymd, rounds, accessM, estOf(P, idx) }
  function plan(net, from, to, atMs, opts) {
    opts = opts || {};
    var K = Math.min(opts.rounds || MAX_ROUNDS, 8), acc = opts.accessM || ACCESS_M;
    var ymd = opts.localYmd(atMs), zero = opts.zero(ymd), y0 = prevYmd(ymd), zeroY = opts.zero(y0);
    var t0 = Math.round((atMs - zero) / 1000);
    var days = [
      { shift: 0, idx: net.packs.map(function (P) { return dayIdx(P, ymd); }), ymd: ymd },
      { shift: Math.round((zeroY - zero) / 1000), idx: net.packs.map(function (P) { return dayIdx(P, y0); }), ymd: y0 }
    ];
    var n = net.n, INF = 1e12;
    var src = near(net, from.lat, from.lon, acc), dst = near(net, to.lat, to.lon, acc);
    if (!src.length || !dst.length) return [];
    var egress = {};
    dst.forEach(function (d) { egress[d.s] = d; });
    var best = new Float64Array(n).fill(INF);
    var tau = [new Float64Array(n).fill(INF)];
    var lab = [new Array(n)];
    var marked = new Uint8Array(n), list = [];
    src.forEach(function (a) {
      var t = t0 + a.w;
      if (t < tau[0][a.s]) { tau[0][a.s] = t; best[a.s] = t; lab[0][a.s] = { walk: true, from: -1, m: a.m }; }
      if (!marked[a.s]) { marked[a.s] = 1; list.push(a.s); }
    });
    var results = [];
    var directM = dist(from.lat, from.lon, to.lat, to.lon);
    var bestArr = INF;
    for (var k = 1; k <= K && list.length; k++) {
      var prev = tau[k - 1], cur = new Float64Array(prev), L = new Array(n);
      tau.push(cur); lab.push(L);
      // routes to scan, from the earliest marked stop on each
      var q = {};
      list.forEach(function (s) {
        var sr = net.stopRoutes[s];
        if (!sr) return;
        for (var j = 0; j < sr.length; j += 2) {
          var ri = sr[j], pos = sr[j + 1];
          if (q[ri] == null || pos < q[ri]) q[ri] = pos;
        }
      });
      for (var j2 = 0; j2 < list.length; j2++) marked[list[j2]] = 0;
      list = [];
      var keys = Object.keys(q);
      for (var qi = 0; qi < keys.length; qi++) {
        var ri2 = +keys[qi], r = net.R[ri2], trip = null, boardPos = -1, boardStop = -1;
        for (var pos2 = q[ri2]; pos2 < r.stops.length; pos2++) {
          var s2 = r.stops[pos2];
          if (trip) {
            var arr = arrAt(r, trip.k, pos2, trip.shift);
            if (arr < Math.min(best[s2], bestArr)) {
              cur[s2] = arr; best[s2] = arr;
              L[s2] = { route: ri2, k: trip.k, shift: trip.shift, idx: trip.idx, bp: boardPos, ap: pos2, from: boardStop };
              if (!marked[s2]) { marked[s2] = 1; list.push(s2); }
            }
          }
          // board here (or catch an earlier trip) from the previous round
          var ready = prev[s2] + (k > 1 && !(lab[k - 1][s2] && lab[k - 1][s2].walk && lab[k - 1][s2].from === -1) ? CHANGE_S : 0);
          if (prev[s2] < INF && pos2 < r.stops.length - 1 && (!trip || ready <= depAt(r, trip.k, pos2, trip.shift))) {
            var e = earliest(r, pos2, ready, days);
            if (e && (!trip || e.dep < depAt(r, trip.k, pos2, trip.shift))) { trip = e; boardPos = pos2; boardStop = s2; }
          }
        }
      }
      // short walks from the stops that got better
      var walked = list.slice();
      for (var w = 0; w < walked.length; w++) {
        var a2 = walked[w], ln = net.links[a2];
        if (!ln) continue;
        for (var x = 0; x < ln.length; x += 3) {
          var b2 = ln[x], tb = cur[a2] + ln[x + 1];
          if (tb < Math.min(best[b2], bestArr)) {
            cur[b2] = tb; best[b2] = tb;
            L[b2] = { walk: true, from: a2, m: ln[x + 2] };
            if (!marked[b2]) { marked[b2] = 1; list.push(b2); }
          }
        }
      }
      // the destination this round
      var top = null;
      dst.forEach(function (d) {
        if (cur[d.s] >= INF || !L[d.s]) return;
        var t = cur[d.s] + d.w;
        if (!top || t < top.t) top = { t: t, s: d.s };
      });
      if (top && top.t < bestArr) {
        bestArr = top.t;
        var it = build(net, lab, k, top.s, from, to, egress[top.s], zero, t0, opts, days);
        if (it) results.push(it);
      }
    }
    // walking all the way, when it is not much slower
    var walkOnly = walkS(directM);
    if (directM <= 2500 && (!results.length || t0 + walkOnly <= Math.min.apply(null, results.map(function (r3) { return r3.t1s; })) + 300)) {
      results.push(walkItin(from, to, atMs, walkOnly, directM));
    }
    return results.map(function (r2) { delete r2.t1s; return r2; });
  }

  function place(net, s) {
    return { name: net.S.name[s] || "", lat: net.S.lat[s], lon: net.S.lon[s], stopId: "",
      pk: { id: net.packs[net.S.pack[s]].id, i: net.S.li[s] } };
  }
  function walkLeg(a, b, t0, t1, m) {
    return { mode: "WALK", g: "walk", transit: false, t0: t0, t1: t1, s0: null, s1: null, rt: false, cancelled: false,
      dist: Math.round(m), dur: Math.round((t1 - t0) / 1000), from: a, to: b, line: "", lineLong: "", headsign: "", agency: "",
      color: "", textColor: "", stops: [], pts: [[a.lat, a.lon], [b.lat, b.lon]] };
  }
  function walkItin(from, to, atMs, sec, m) {
    var a = { name: from.name || "", lat: from.lat, lon: from.lon }, b = { name: to.name || "", lat: to.lat, lon: to.lon };
    return { t0: atMs, t1: atMs + sec * 1000, dur: sec, transfers: 0, legs: [walkLeg(a, b, atMs, atMs + sec * 1000, m)],
      walk: Math.round(m), rt: false, cancelled: false, direct: true, src: "device", est: false };
  }
  // Walks the labels back from the stop where the trip ends.
  function build(net, lab, k, s, from, to, eg, zero, t0, opts, days) {
    var legs = [], est = false, guard = 0;
    var ms = function (sec) { return zero + sec * 1000; };
    var cur = s, round = k;
    var lineOf = opts.lineOf;
    while (round >= 0 && guard++ < 40) {
      var l = lab[round][cur];
      if (!l) { round--; continue; }
      if (l.walk) {
        if (l.from === -1) { legs.unshift({ access: true, s: cur, m: l.m }); break; }
        legs.unshift({ walk: true, a: l.from, b: cur, m: l.m });
        cur = l.from;
        continue;           // the stop walked from got its time in the same round
      }
      var r = net.R[l.route];
      legs.unshift({ ride: true, r: r, k: l.k, shift: l.shift, idx: l.idx, bp: l.bp, ap: l.ap });
      if (opts.estOf && opts.estOf(r.P, l.idx)) est = true;
      cur = l.from;
      round--;
    }
    if (!legs.length || !legs[0].access) return null;
    var out = [], tCur = t0;
    legs.forEach(function (g, i) {
      if (g.access) {
        var p0 = { name: from.name || "", lat: from.lat, lon: from.lon }, ps = place(net, g.s);
        // leave home just in time for the first ride, not at the asked time
        var next = legs[i + 1], ws = walkS(g.m);
        var dep = next && next.ride ? depAt(next.r, next.k, next.bp, next.shift) : tCur + ws;
        var leave = Math.max(tCur, dep - ws);
        if (g.m > 15) out.push(walkLeg(p0, ps, ms(leave), ms(leave + ws), g.m));
        tCur = Math.max(leave + ws, dep);
        return;
      }
      if (g.walk) {
        var t1 = tCur + walkS(g.m);
        out.push(walkLeg(place(net, g.a), place(net, g.b), ms(tCur), ms(t1), g.m));
        tCur = t1;
        return;
      }
      var r = g.r, p = r.p, dep2 = depAt(r, g.k, g.bp, g.shift), arr2 = arrAt(r, g.k, g.ap, g.shift);
      var L = lineOf(r.P, p.r);
      var stops = [];
      for (var q = g.bp + 1; q < g.ap; q++) {
        var sq = r.stops[q], pl = place(net, sq);
        pl.arr = ms(arrAt(r, g.k, q, g.shift)); pl.dep = ms(depAt(r, g.k, q, g.shift));
        stops.push(pl);
      }
      var a = place(net, r.stops[g.bp]), b = place(net, r.stops[g.ap]);
      a.dep = ms(dep2); b.arr = ms(arr2);
      out.push({ mode: L.mode, g: L.g, transit: true, t0: ms(dep2), t1: ms(arr2), s0: ms(dep2), s1: ms(arr2), rt: false, cancelled: false,
        dist: null, dur: arr2 - dep2, from: a, to: b, line: L.line, lineLong: L.routeName || "", headsign: p.h || "", agency: (r.P.agency || [])[0] || "",
        color: L.color, textColor: L.textColor, stops: stops,
        pts: [[a.lat, a.lon]].concat(stops.map(function (x) { return [x.lat, x.lon]; }), [[b.lat, b.lon]]),
        src: "device", pat: r.pat, trip: g.k, packId: r.P.id });
      tCur = arr2;
    });
    // to the destination
    var last = out[out.length - 1];
    if (eg && eg.m > 15) {
      var pe = { name: to.name || "", lat: to.lat, lon: to.lon };
      out.push(walkLeg(last.to, pe, ms(tCur), ms(tCur + eg.w), eg.m));
      tCur += eg.w;
    }
    var rides = out.filter(function (x) { return x.transit; });
    if (!rides.length) return null;
    var start = out[0].t0, end = ms(tCur);
    // the first walk ends when the first ride leaves: wait at the stop
    return { t0: start, t1: end, t1s: tCur, dur: Math.round((end - start) / 1000), transfers: Math.max(0, rides.length - 1), legs: out,
      walk: Math.round(out.reduce(function (s3, x) { return s3 + (x.g === "walk" && x.dist ? x.dist : 0); }, 0)),
      rt: false, cancelled: false, direct: false, src: "device", est: est };
  }

  // ---------- T7: how far in N minutes ----------
  // → [{ lat, lon, left }] the stops reached by maxS seconds after atMs
  // (left: seconds still to walk from there), the start point first.
  function reach(net, from, atMs, maxS, opts) {
    opts = opts || {};
    var K = Math.min(opts.rounds || MAX_ROUNDS, 8), acc = opts.accessM || ACCESS_M;
    var ymd = opts.localYmd(atMs), zero = opts.zero(ymd), y0 = prevYmd(ymd), zeroY = opts.zero(y0);
    var t0 = Math.round((atMs - zero) / 1000), lim = t0 + maxS;
    var days = [
      { shift: 0, idx: net.packs.map(function (P) { return dayIdx(P, ymd); }) },
      { shift: Math.round((zeroY - zero) / 1000), idx: net.packs.map(function (P) { return dayIdx(P, y0); }) }
    ];
    var n = net.n, INF = 1e12, best = new Float64Array(n).fill(INF), prev = new Float64Array(n).fill(INF), first = new Uint8Array(n);
    var marked = new Uint8Array(n), list = [];
    near(net, from.lat, from.lon, Math.min(acc, maxS * WALK_M_MIN / 60 / DETOUR)).forEach(function (a) {
      var t = t0 + a.w;
      if (t <= lim && t < best[a.s]) { best[a.s] = prev[a.s] = t; first[a.s] = 1; }
      if (!marked[a.s]) { marked[a.s] = 1; list.push(a.s); }
    });
    for (var k = 1; k <= K && list.length; k++) {
      var cur = new Float64Array(prev), q = {};
      list.forEach(function (s) {
        var sr = net.stopRoutes[s];
        if (!sr) return;
        for (var j = 0; j < sr.length; j += 2) if (q[sr[j]] == null || sr[j + 1] < q[sr[j]]) q[sr[j]] = sr[j + 1];
      });
      for (var j2 = 0; j2 < list.length; j2++) marked[list[j2]] = 0;
      list = [];
      Object.keys(q).forEach(function (key) {
        var r = net.R[+key], trip = null;
        for (var pos = q[key]; pos < r.stops.length; pos++) {
          var s2 = r.stops[pos];
          if (trip) {
            var arr = arrAt(r, trip.k, pos, trip.shift);
            if (arr <= lim && arr < best[s2]) { cur[s2] = best[s2] = arr; if (!marked[s2]) { marked[s2] = 1; list.push(s2); } }
          }
          var ready = prev[s2] + (k > 1 && !first[s2] ? CHANGE_S : 0);
          if (prev[s2] < INF && pos < r.stops.length - 1 && (!trip || ready <= depAt(r, trip.k, pos, trip.shift))) {
            var e = earliest(r, pos, ready, days);
            if (e && e.dep <= lim && (!trip || e.dep < depAt(r, trip.k, pos, trip.shift))) trip = e;
          }
        }
      });
      list.slice().forEach(function (a2) {
        var ln = net.links[a2];
        if (!ln) return;
        for (var x = 0; x < ln.length; x += 3) {
          var b2 = ln[x], tb = cur[a2] + ln[x + 1];
          if (tb <= lim && tb < best[b2]) { cur[b2] = best[b2] = tb; if (!marked[b2]) { marked[b2] = 1; list.push(b2); } }
        }
      });
      prev = cur;
    }
    var out = [{ lat: from.lat, lon: from.lon, left: maxS }];
    for (var s = 0; s < n; s++) if (best[s] < INF && !first[s]) out.push({ lat: net.S.lat[s], lon: net.S.lon[s], left: lim - best[s] });
    return out;
  }

  var API = { VER: VER, network: network, plan: plan, reach: reach, near: near, walkS: walkS };
  if (typeof module === "object" && module.exports) module.exports = API;
  else root.OrosTransitRaptor = API;
})(typeof window !== "undefined" ? window : this);
