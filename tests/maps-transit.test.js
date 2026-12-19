// Pure logic of Maps public transport (maps/transit-core.js, maps
// wave 7, Transitous / MOTIS): requests, polyline decoding, strict
// copies of plan / departures / stops / live trips, vehicle position,
// sharing text and "Save as track".
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const X = require("../maps/transit-core.js");
const T = require("../maps/tracks-core.js");

const B = X.BASE;
const A = { lat: 37.97, lon: 23.72 }, Z = { lat: 38.05, lon: 23.8 };
const iso = (s) => new Date(s).toISOString();

function leg(o) {
  return Object.assign({
    mode: "WALK", startTime: "2026-10-13T10:00:00Z", endTime: "2026-10-13T10:05:00Z",
    from: { name: "Start", lat: 37.97, lon: 23.72 }, to: { name: "Syntagma", lat: 37.975, lon: 23.735, stopId: "athens_1" },
    distance: 400, duration: 300,
    legGeometry: { points: X.encodePolyline([[37.97, 23.72], [37.975, 23.735]], 6), precision: 6, length: 2 }
  }, o);
}

test("planUrl: places, time, arriveBy, cursor, language; bad input → ''", () => {
  const u = X.planUrl(B, "v6", { from: A, to: Z, time: Date.UTC(2026, 9, 13, 10, 0), arriveBy: true, cursor: "abc=", lang: "el" });
  assert.equal(u, B + "v6/plan?fromPlace=37.97%2C23.72&toPlace=38.05%2C23.8&time=2026-10-13T10%3A00%3A00.000Z" +
    "&arriveBy=true&numItineraries=5&detailedTransfers=false&pageCursor=abc%3D&language=el");
  assert.match(X.planUrl(B, "v5", { from: { stopId: "x_1" }, to: Z }), /v5\/plan\?fromPlace=x_1&toPlace=/);
  assert.equal(X.planUrl(B, "v6", { from: A, to: { lat: 99, lon: 0 } }), "");
  assert.doesNotMatch(X.planUrl(B, "v6", { from: A, to: Z, cursor: "a b<" }), /pageCursor/);
  assert.doesNotMatch(X.planUrl(B, "v6", { from: A, to: Z }), /time=|arriveBy/);
});

test("stoptimes, stops and trips URLs", () => {
  assert.equal(X.stoptimesUrl(B, "v6", { stopId: "athens_1", n: 500 }), B + "v6/stoptimes?stopId=athens_1&n=60");
  assert.equal(X.stoptimesUrl(B, "v6", { stopId: "" }), "");
  assert.equal(X.stopsUrl(B, "v6", { s: 37.9, w: 23.7, n: 38, e: 23.8 }, "el"),
    B + "v6/map/stops?min=37.9%2C23.7&max=38%2C23.8&language=el");
  assert.equal(X.stopsUrl(B, "v6", { s: 38, w: 23.7, n: 37, e: 23.8 }), "");
  const t0 = Date.UTC(2026, 9, 13, 10), u = X.tripsUrl(B, "v6", { s: 37, w: 22, n: 39, e: 24 }, 9.4, t0, t0 + 60000);
  assert.match(u, /map\/trips\?zoom=9&min=37%2C22&max=39%2C24&startTime=2026-10-13T10%3A00%3A00\.000Z&endTime=2026-10-13T10%3A01%3A00\.000Z&precision=4$/);
  assert.equal(X.tripsUrl(B, "v6", { s: 37, w: 22, n: 39, e: 24 }, 9, t0, t0), "");
  assert.equal(X.tripsPrecision(15), 5);
  assert.equal(X.tripsPrecision(3), 2);
});

test("decodePolyline: Google sample, precision 6 round trip, garbage stops cleanly", () => {
  assert.deepEqual(X.decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@", 5),
    [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]);
  const pts = [[37.971234, 23.726543], [37.98, 23.7301], [38.0012, 23.69]];
  const back = X.decodePolyline(X.encodePolyline(pts, 6), 6);
  back.forEach((p, i) => { assert.ok(Math.abs(p[0] - pts[i][0]) < 1e-6 && Math.abs(p[1] - pts[i][1]) < 1e-6); });
  assert.deepEqual(X.decodePolyline(null), []);
  assert.deepEqual(X.decodePolyline("_p~iF~ps|U\u0001\u0002", 5), [[38.5, -120.2]]);
  assert.deepEqual(X.decodePolyline("_p~iF", 5), []);
});

test("normPlan: legs, colours, modes, transit first, duplicates dropped", () => {
  const bus = leg({
    mode: "BUS", startTime: "2026-10-13T10:06:00Z", endTime: "2026-10-13T10:30:00Z",
    scheduledStartTime: "2026-10-13T10:04:00Z", realTime: true,
    from: { name: "Syntagma", lat: 37.975, lon: 23.735, stopId: "athens_1", track: "A" },
    to: { name: "Kifisia", lat: 38.05, lon: 23.8, stopId: "athens_2" },
    routeShortName: "550", headsign: "Kifisia", routeColor: "FFD700", routeTextColor: "",
    intermediateStops: [{ name: "Mid", lat: 38, lon: 23.76 }, { name: "bad", lat: 500, lon: 0 }],
    legGeometry: { points: X.encodePolyline([[37.975, 23.735], [38, 23.76], [38.05, 23.8]], 6), precision: 6, length: 3 }
  });
  const it = { startTime: "2026-10-13T10:00:00Z", endTime: "2026-10-13T10:30:00Z", duration: 1800, transfers: 0, legs: [leg(), bus] };
  const direct = { startTime: "2026-10-13T10:00:00Z", endTime: "2026-10-13T11:40:00Z", duration: 6000, transfers: 0,
    legs: [leg({ endTime: "2026-10-13T11:40:00Z", to: { name: "Kifisia", lat: 38.05, lon: 23.8 }, distance: 9000 })] };
  const p = X.normPlan({ direct: [direct], itineraries: [it, it, { legs: [{ mode: "BUS" }] }],
    nextPageCursor: "NEXT", previousPageCursor: "<bad>" });
  assert.equal(p.its.length, 2);
  assert.equal(p.next, "NEXT");
  assert.equal(p.prev, "");
  const a = p.its[0];
  assert.equal(a.direct, false);
  assert.equal(a.transfers, 0);
  assert.equal(a.walk, 400);
  assert.equal(a.rt, true);
  const b = a.legs[1];
  assert.equal(b.g, "bus");
  assert.equal(b.transit, true);
  assert.equal(b.line, "550");
  assert.equal(b.color, "ffd700");
  assert.equal(b.textColor, "000000");          // dark text on yellow
  assert.equal(b.from.track, "A");
  assert.equal(b.stops.length, 1);
  assert.equal(b.pts.length, 3);
  assert.equal(X.delayMin(b.t0, b.s0), 2);
  assert.equal(p.its[1].direct, true);          // walk-only answer last
  assert.equal(X.normLeg(leg({ mode: "SPACESHIP" })).mode, "OTHER");
  assert.equal(X.normLeg(leg({ routeColor: "red;}" })).color, "");
  assert.equal(X.normLeg(leg({ endTime: "2026-10-13T09:00:00Z" })), null);
  assert.equal(X.normLeg(leg({ legGeometry: null })).pts.length, 2);   // straight line fallback
  assert.equal(X.normLeg(leg({ headsign: "x".repeat(500) + "\u0000" })).headsign.length, 120);
  assert.deepEqual(X.normPlan(null), { its: [], prev: "", next: "" });
});

test("textOn: given colour kept, else black or white by luminance", () => {
  assert.equal(X.textOn("003399", "FFFFFF"), "ffffff");
  assert.equal(X.textOn("003399", ""), "ffffff");
  assert.equal(X.textOn("ffffff", "ffffff"), "000000");  // same as background → computed
  assert.equal(X.textOn("bad", ""), "ffffff");
});

test("normStopTimes: departures sorted, realtime, cancelled, track", () => {
  const j = {
    place: { name: "Larissa Station", lat: 37.99, lon: 23.72, stopId: "hellenic_1" },
    nextPageCursor: "N",
    stopTimes: [
      { place: { name: "Larissa Station", lat: 37.99, lon: 23.72, departure: "2026-10-13T10:20:00Z", scheduledDeparture: "2026-10-13T10:15:00Z", track: "3" },
        mode: "REGIONAL_RAIL", realTime: true, headsign: "Chalkida", routeShortName: "Π1", routeColor: "003399" },
      { place: { name: "Larissa Station", lat: 37.99, lon: 23.72, departure: "2026-10-13T10:05:00Z", cancelled: true },
        mode: "HIGHSPEED_RAIL", headsign: "Thessaloniki", displayName: "IC 50" },
      { place: { name: "x", lat: 37.99, lon: 23.72 } },
      null
    ]
  };
  const s = X.normStopTimes(j);
  assert.equal(s.place.name, "Larissa Station");
  assert.equal(s.rows.length, 2);
  assert.equal(s.rows[0].line, "IC 50");
  assert.equal(s.rows[0].cancelled, true);
  assert.equal(s.rows[1].track, "3");
  assert.equal(s.rows[1].g, "rail");
  assert.equal(X.delayMin(s.rows[1].t, s.rows[1].sched), 5);
  assert.equal(s.next, "N");
  assert.deepEqual(X.normStopTimes("x").rows, []);
});

test("normStops and normTrips: strict, deduplicated", () => {
  const st = X.normStops([
    { name: "A", lat: 37.9, lon: 23.7, stopId: "s1" }, { name: "A again", lat: 37.9, lon: 23.7, stopId: "s1" },
    { name: "no id", lat: 37.9, lon: 23.7 }, { name: "bad", lat: "x", lon: 1, stopId: "s3" }]);
  assert.deepEqual(st, [{ id: "s1", name: "A", lat: 37.9, lon: 23.7 }]);
  assert.deepEqual(X.normStops({}), []);
  const seg = {
    trips: [{ tripId: "hellenic_T1", displayName: "IC 52" }], mode: "HIGHSPEED_RAIL", distance: 1000, realTime: true,
    from: { name: "Athens", lat: 38, lon: 23.7 }, to: { name: "Oinoi", lat: 38.2, lon: 23.7 },
    departure: "2026-10-13T10:00:00Z", arrival: "2026-10-13T10:20:00Z",
    scheduledDeparture: "2026-10-13T10:00:00Z", scheduledArrival: "2026-10-13T10:18:00Z",
    polyline: X.encodePolyline([[38, 23.7], [38.1, 23.7], [38.2, 23.7]], 4)
  };
  const tr = X.normTrips(X.withPrecision([seg, Object.assign({}, seg, { arrival: "2026-10-13T09:00:00Z" })], 4));
  assert.equal(tr.length, 1);
  assert.equal(tr[0].name, "IC 52");
  assert.equal(tr[0].g, "rail");
  assert.equal(tr[0].from, "Athens");
  assert.equal(tr[0].pts.length, 3);
  // Halfway in time → halfway along the line, heading north.
  const pos = X.vehiclePos(tr[0], Date.parse("2026-10-13T10:10:00Z"));
  assert.ok(Math.abs(pos.lat - 38.1) < 1e-6 && Math.abs(pos.lon - 23.7) < 1e-6);
  assert.ok(pos.heading < 1 || pos.heading > 359);
  assert.equal(X.vehiclePos(tr[0], Date.parse("2026-10-13T10:30:00Z")), null);
});

test("local time input round trip; prefs", () => {
  const t = X.fromLocalInput("2026-10-13T09:05");
  assert.equal(X.toLocalInput(t), "2026-10-13T09:05");
  assert.equal(X.hhmm(t), "09:05");
  assert.equal(X.fromLocalInput("2026-10-13 09:05"), null);
  assert.deepEqual(X.normPrefs(null), { stops: 1, live: 0, share: 0, step: 0, home: null, work: null });
  assert.deepEqual(X.normPrefs({ stops: 0, live: 1, x: 2 }), { stops: 0, live: 1, share: 0, step: 0, home: null, work: null });
});

test("itinText and itinTrack (Save as track, GPX round trip)", () => {
  const bus = leg({ mode: "BUS", startTime: "2026-10-13T10:06:00Z", endTime: "2026-10-13T10:30:00Z",
    from: { name: "Syntagma", lat: 37.975, lon: 23.735, track: "A" }, to: { name: "Kifisia", lat: 38.05, lon: 23.8 },
    routeShortName: "550", headsign: "Kifisia",
    legGeometry: { points: X.encodePolyline([[37.975, 23.735], [38.05, 23.8]], 6), precision: 6, length: 2 } });
  const it = X.normItin({ legs: [leg(), bus] });
  const txt = X.itinText(it, { walk: "Walk", min: "min", to: "to" });
  assert.match(txt, /→ .* \(30 min\)/);
  assert.match(txt, /🚶 Walk 5 min to Syntagma/);
  assert.match(txt, /🚌 550 → Kifisia · Syntagma \(A\) → Kifisia/);
  const tk = X.itinTrack(it, "Trip");
  assert.equal(tk.segs[0].length, 3);           // shared point at the stop kept once
  assert.deepEqual(tk.wpts.map((w) => w.name), ["550 Syntagma", "Kifisia"]);
  const gpx = T.writeGpx(tk);
  const back = T.parseGpx(gpx);
  assert.equal(back.segs[0].length, 3);
  assert.equal(X.itinTrack(null), null);
  assert.equal(iso("2026-10-13T10:00:00Z"), "2026-10-13T10:00:00.000Z");
});

test("stale timetables: nearest stops and verdict", () => {
  const stops = [
    { id: "far", lat: 37.99, lon: 23.74 }, { id: "near", lat: 37.9701, lon: 23.7201 },
    { id: "mid", lat: 37.972, lon: 23.722 }, { id: "", lat: 37.97, lon: 23.72 }, { id: "bad", lat: 200, lon: 0 }
  ];
  assert.deepEqual(X.nearestStops(stops, A.lat, A.lon, 2).map((s) => s.id), ["near", "mid"]);
  assert.equal(X.nearestStops(stops, A.lat, A.lon, 99).length, 3);
  assert.deepEqual(X.nearestStops(null, A.lat, A.lon), []);
  assert.deepEqual(X.nearestStops(stops, NaN, 0), []);
  // Stale only when there are stops and none has any departure.
  assert.equal(X.staleVerdict([0, 0, 0]), true);
  assert.equal(X.staleVerdict([0, 1]), false);
  assert.equal(X.staleVerdict([]), false);
  assert.equal(X.staleVerdict(null), false);
  // The departures request for the check: open-ended, one row.
  assert.equal(X.stoptimesUrl(B, "v6", { stopId: "gr-Athens-Bus_61593", n: 1 }),
    B + "v6/stoptimes?stopId=gr-Athens-Bus_61593&n=1");
});

test("OASA: stop code and live arrivals (strict copies)", () => {
  assert.equal(X.oasaStop("gr-Athens-Bus_61260"), "061260");
  assert.equal(X.oasaStop("gr-Athens-Bus_1234567"), "1234567");
  assert.equal(X.oasaStop("gr-Athens-Rail_61260"), "");
  assert.equal(X.oasaStop("gr-Athens-Bus_6a"), "");
  assert.equal(X.oasaStop(null), "");
  const routes = X.normOasaRoutes([
    { RouteCode: "1989", LineID: "Α2", RouteDescr: "ΑΚΑΔΗΜΙΑ - ΓΛΥΦΑΔΑ", RouteDescrEng: "AKADIMIA - GLYFADA" },
    { RouteCode: "x<1>", LineID: "BAD" }, null, "s"
  ], "el");
  assert.deepEqual(Object.keys(routes), ["1989"]);
  assert.equal(routes["1989"].line, "Α2");
  assert.equal(X.normOasaRoutes([{ RouteCode: "1", RouteDescr: "Α", RouteDescrEng: "A" }], "en")["1"].descr, "A");
  const rows = X.normOasaArrivals([
    { route_code: "1989", veh_code: "88017", btime2: "12" }, { route_code: "1989", veh_code: "88084", btime2: "1" },
    { route_code: "777", btime2: "5" }, { route_code: "1989", btime2: "-3" }, { route_code: "1989", btime2: "x" }, { btime2: "2" }
  ], routes);
  assert.deepEqual(rows.map((r) => [r.min, r.line, r.route]), [[1, "Α2", "1989"], [5, "", "777"], [12, "Α2", "1989"]]);
  assert.deepEqual(X.normOasaArrivals(null, routes), [], "null = no bus right now");
  assert.equal(X.normOasaArrivals(Array.from({ length: 50 }, () => ({ route_code: "1", btime2: "3" }))).length, 20);
});

// ---------- Transit wave T0: can I make it? ----------
test("walkMin: straight line × 1.3 at 75 m/min, at least 1, bad input → null", () => {
  assert.equal(X.walkMin(0), 1);
  assert.equal(X.walkMin(400), 7);
  assert.equal(X.walkMin(750), 13);
  assert.equal(X.walkMin(-1), null);
  assert.equal(X.walkMin(NaN), null);
  assert.equal(X.walkMin("400"), null);
  assert.equal(X.walkMin(60000), null);
});

test("distM: about 111 km for one degree of latitude; bad points → null", () => {
  const d = X.distM(37, 23, 38, 23);
  assert.ok(Math.abs(d - 111195) < 50);
  assert.equal(X.distM(91, 0, 0, 0), null);
});

test("catchVerdict: ok with 2 spare minutes, run near zero, miss after", () => {
  const now = Date.UTC(2026, 11, 18, 20, 0);
  const at = (min) => now + min * 60000;
  assert.equal(X.catchVerdict(at(10), now, 8), "ok");
  assert.equal(X.catchVerdict(at(9), now, 8), "run");
  assert.equal(X.catchVerdict(at(7.6), now, 8), "run");
  assert.equal(X.catchVerdict(at(7), now, 8), "miss");
  assert.equal(X.catchVerdict(at(5), now, null), "");
  assert.equal(X.catchVerdict(NaN, now, 3), "");
});

test("stopsByWalk: nearest first, walking minutes, no duplicates or bad stops, at most k", () => {
  const stops = [
    { id: "far", name: "Far", lat: 37.99, lon: 23.72 },
    { id: "near", name: "Near", lat: 37.9705, lon: 23.72 },
    { id: "near", name: "Near again", lat: 37.9705, lon: 23.72 },
    { id: "bad", name: "Bad", lat: 99, lon: 23.72 },
    { id: "mid", name: "Mid", lat: 37.975, lon: 23.72 }
  ];
  const r = X.stopsByWalk(stops, 37.97, 23.72, 2);
  assert.deepEqual(r.map((x) => x.s.id), ["near", "mid"]);
  assert.equal(r[0].walk, 1);
  assert.ok(r[1].m > 500 && r[1].m < 600);
  assert.deepEqual(X.stopsByWalk(stops, 999, 0, 2), []);
});

test("timeSource: live rows (Transitous rt, OASA) vs the timetable", () => {
  assert.equal(X.timeSource({ rt: true }), "live");
  assert.equal(X.timeSource({ live: true }), "live");
  assert.equal(X.timeSource({ rt: false }), "sched");
  assert.equal(X.timeSource(null), "sched");
});

// ---------- T4: Home / Work, other ways, leave in ----------
test("normPrefs keeps Home and Work only as clean points", () => {
  assert.deepEqual(X.normPrefs(null), { stops: 1, live: 0, share: 0, step: 0, home: null, work: null });
  const p = X.normPrefs({ home: { lat: 37.98381234567, lon: 23.7275, name: "Σπίτι <b>", x: 1 }, work: { lat: 99, lon: 0 } });
  assert.deepEqual(p.home, { lat: 37.983812, lon: 23.7275, name: "Σπίτι <b>" });
  assert.equal(p.work, null);
  assert.equal(X.normSaved({ lat: "37", lon: 23 }), null);
  assert.equal(X.normSaved({ lat: 37, lon: 23, name: "x".repeat(500) }).name.length, 120);
});

test("compareModes: walk, bike and car estimates, too far drops a mode", () => {
  const m = X.compareModes(3000);
  assert.deepEqual(m.map((c) => c.mode), ["foot", "bike", "car"]);
  assert.equal(m[0].min, Math.ceil(3000 * 1.3 / 75));
  assert.ok(m[0].min > m[1].min && m[1].min > m[2].min - 3);
  assert.deepEqual(X.compareModes(20000).map((c) => c.mode), ["bike", "car"]);
  assert.deepEqual(X.compareModes(50000).map((c) => c.mode), ["car"]);
  assert.deepEqual(X.compareModes(NaN), []);
  assert.deepEqual(X.compareModes(-1), []);
  assert.ok(X.compareModes(0).every((c) => c.min >= 1));
});

test("leaveIn: gone, now, soon, later", () => {
  const now = Date.UTC(2026, 11, 19, 10, 0);
  const at = (m) => now + m * 60000;
  assert.deepEqual(X.leaveIn(at(-5), now), { state: "gone", min: 5 });
  assert.deepEqual(X.leaveIn(at(-0.5), now), { state: "now", min: 0 });
  assert.deepEqual(X.leaveIn(at(0.9), now), { state: "now", min: 0 });
  assert.deepEqual(X.leaveIn(at(7.8), now), { state: "soon", min: 7 });
  assert.deepEqual(X.leaveIn(at(15), now), { state: "soon", min: 15 });
  assert.deepEqual(X.leaveIn(at(42), now), { state: "later", min: 42 });
  assert.equal(X.leaveIn(NaN, now), null);
  assert.equal(X.leaveIn(at(3), "x"), null);
});

// ---------- T5: Go mode ----------
function goIt() {
  const T = Date.UTC(2026, 11, 19, 10, 0), m = (n) => T + n * 60000;
  const A = { name: "Home", lat: 37.9700, lon: 23.7300 };
  const S1 = { name: "Σύνταγμα", lat: 37.9757, lon: 23.7353, dep: m(6) };
  const mid = [{ name: "Πανεπιστήμιο", lat: 37.9800, lon: 23.7330, arr: m(8), dep: m(8) },
               { name: "Ομόνοια", lat: 37.9840, lon: 23.7280, arr: m(10), dep: m(10) }];
  const S2 = { name: "Βικτώρια", lat: 37.9930, lon: 23.7300, arr: m(13) };
  const B = { name: "Office", lat: 37.9950, lon: 23.7320 };
  return { T, m, A, S1, S2, B, it: { t0: m(0), t1: m(16), legs: [
    { transit: false, mode: "WALK", t0: m(0), t1: m(5), from: A, to: S1, stops: [] },
    { transit: true, mode: "SUBWAY", line: "M1", t0: m(6), t1: m(13), from: S1, to: S2, stops: mid },
    { transit: false, mode: "WALK", t0: m(13), t1: m(16), from: S2, to: B, stops: [] }] } };
}
test("goStep: walk, at the stop, wait, ride, near, off, done", () => {
  const { m, A, S1, S2, B, it } = goIt();
  let g = X.goStep(it, [A.lat, A.lon], m(1));
  assert.equal(g.phase, "walk"); assert.equal(g.i, 0); assert.ok(g.m > 600 && g.m < 900);
  assert.equal(g.next.line, "M1");
  assert.ok(["ok", "run", "miss"].includes(g.catch));
  const late = X.goStep(it, [37.9701, 23.7301], m(5.9));
  assert.equal(late.phase, "wait"); assert.equal(late.catch, "miss", "far from the stop with 6 s left");
  g = X.goStep(it, [S1.lat, S1.lon], m(2));
  assert.equal(g.phase, "wait", "already at the stop: waiting"); assert.equal(g.i, 1);
  assert.equal(g.alert, "");
  assert.equal(X.goStep(it, [S1.lat, S1.lon], m(4.5)).alert, "board");
  g = X.goStep(it, [37.9802, 23.7331], m(8));
  assert.equal(g.phase, "ride"); assert.equal(g.left, 2, "at Πανεπιστήμιο: Ομόνοια and Βικτώρια to go");
  assert.equal(X.goStep(it, [37.9820, 23.7305], m(9)).left, 2, "between two stops, the next one ahead");
  g = X.goStep(it, [37.9841, 23.7281], m(10.2));
  assert.equal(g.left, 1); assert.equal(g.alert, "near");
  g = X.goStep(it, [37.9915, 23.7300], m(12.5));
  assert.equal(g.alert, "off");
  g = X.goStep(it, [S2.lat, S2.lon], m(12.8));
  assert.equal(g.phase, "walk", "off early at the stop: the last walk"); assert.equal(g.i, 2);
  assert.equal(X.goStep(it, [B.lat, B.lon], m(15)).phase, "done");
  assert.equal(X.goStep(it, null, m(40)).phase, "done", "long after the arrival");
});
test("goStep without a position goes by the clock", () => {
  const { m, it } = goIt();
  assert.equal(X.goStep(it, null, m(2)).phase, "walk");
  assert.equal(X.goStep(it, null, m(5.5)).phase, "wait");
  const r = X.goStep(it, null, m(9));
  assert.equal(r.phase, "ride"); assert.equal(r.left, 2); assert.equal(r.m, null); assert.equal(r.alert, "");
  assert.equal(X.goStep(it, null, m(11)).alert, "near");
  assert.equal(X.goStep(it, null, m(12.5)).alert, "off");
  assert.equal(X.goStep(null, null, m(1)), null);
  assert.equal(X.goStep(it, null, NaN), null);
});
test("station exits: clean rows, the one toward the destination, the query", () => {
  const ex = X.normExits({ elements: [
    { type: "node", lat: 37.9755, lon: 23.7340, tags: { railway: "subway_entrance", name: "Αμαλίας", ref: "A", wheelchair: "yes" } },
    { type: "node", lat: 37.9762, lon: 23.7360, tags: { railway: "subway_entrance", name: "<b>Ερμού</b>", wheelchair: "maybe" } },
    { type: "way", tags: {} }, { type: "node", lat: 99, lon: 0, tags: {} }] });
  assert.equal(ex.length, 2);
  assert.deepEqual(ex[0], { lat: 37.9755, lon: 23.734, name: "Αμαλίας", ref: "A", wheel: "yes" });
  assert.equal(ex[1].wheel, "");
  assert.equal(X.bestExit(ex, [37.9770, 23.7370]).name, "<b>Ερμού</b>");
  assert.equal(X.bestExit([], [37, 23]), null);
  assert.match(X.exitsQuery(37.9757, 23.7353), /around:300,37\.975700,23\.735300\).*subway_entrance\|train_station_entrance/);
  assert.equal(X.exitsQuery(NaN, 1), "");
});
test("the pinned trip: from an itinerary, clean, gone an hour after", () => {
  const { m, it } = goIt();
  const tr = X.tripOf(it);
  assert.equal(tr.line, "M1"); assert.equal(tr.board, "Σύνταγμα"); assert.equal(tr.bt, m(6));
  assert.equal(tr.to.name, "Office");
  assert.deepEqual(X.normTrip(JSON.parse(JSON.stringify(tr)), m(20)), tr);
  assert.equal(X.normTrip(tr, m(16 + 61)), null);
  assert.equal(X.normTrip({ v: 2, t0: 1, t1: 2, to: tr.to }), null);
  assert.equal(X.normTrip({ v: 1, t0: 5, t1: 2, to: tr.to }), null);
});

test("Today provider: the pinned trip as one row, plain under Sensitive work", () => {
  const { m, it } = goIt();
  const P = require("../maps/today.js");
  const tr = X.tripOf(it);
  const store = { "oros-maps-trip": tr };
  const ctx = (o) => Object.assign({ now: m(1), lang: "el", readJSON: (k) => store[k] || null }, o);
  globalThis.OrosMapsTransit = X;
  let rows = P.collect(ctx({}));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, "event");
  assert.match(rows[0].title, /Φύγε για Office/);
  assert.match(rows[0].text, /M1 στις \d\d:\d\d από Σύνταγμα · άφιξη/);
  assert.equal(rows[0].target.transit.to.name, "Office");
  assert.ok(JSON.stringify(rows[0].target).length < 500);
  rows = P.collect(ctx({ strict: true }));
  assert.equal(rows[0].title, "Μια διαδρομή"); assert.equal(rows[0].target, undefined);
  assert.doesNotMatch(rows[0].text, /Σύνταγμα/);
  assert.deepEqual(P.collect(ctx({ now: m(16 + 61) })), [], "gone an hour after the arrival");
  store["oros-maps-trip"] = { v: 1, t0: "x" };
  assert.deepEqual(P.collect(ctx({})), []);
});

// ---------- T6: live OASA buses ----------
test("OASA arrivals keep their vehicle; bus positions are clean and fresh", () => {
  const a = X.normOasaArrivals([{ route_code: "2045", veh_code: "30512", btime2: "4" }, { route_code: "2045", veh_code: "x", btime2: "9" }], { 2045: { line: "040", descr: "Πειραιάς" } });
  assert.equal(a[0].veh, "30512"); assert.equal(a[1].veh, "");
  const now = Date.UTC(2026, 11, 19, 10, 0, 0);   // 12:00 in Athens (EET)
  const v = X.normOasaVehicles([
    { VEH_NO: "30512", CS_DATE: "2026-12-19 11:58:30", CS_LAT: "37.9757", CS_LNG: "23.7353", ROUTE_CODE: "2045" },
    { VEH_NO: "30513", CS_DATE: "2026-12-19 11:30:00", CS_LAT: "37.97", CS_LNG: "23.73" },
    { VEH_NO: "1", CS_LAT: "48.1", CS_LNG: "11.5" }, null, "x"], now);
  assert.equal(v.length, 1);
  assert.deepEqual(v[0], { veh: "30512", lat: 37.9757, lon: 23.7353, at: now - 90000 });
  assert.equal(X.athensOffsetMin(Date.UTC(2026, 6, 1)), 180);
  assert.equal(X.athensOffsetMin(Date.UTC(2026, 11, 1)), 120);
  assert.deepEqual(X.normOasaVehicles(null, now), []);
});
test("oasaLiveFor: the live minutes of the line the ride takes", () => {
  const now = 1e12, rows = [{ min: 2, line: "040" }, { min: 6, line: "B5" }, { min: 14, line: "040" }];
  assert.equal(X.oasaLiveFor(rows, "040", now + 3 * 60000, now), 2);
  assert.equal(X.oasaLiveFor(rows, "040", now + 15 * 60000, now), 14, "the 2-min bus is an earlier one");
  assert.equal(X.oasaLiveFor(rows, "Β5".replace("Β", "B"), now + 5 * 60000, now), 6);
  assert.equal(X.oasaLiveFor(rows, "550", now, now), null);
  assert.equal(X.oasaLiveFor([], "040", now, now), null);
});

test("GBFS: systems in view, discovery, free vehicles, stations", () => {
  assert.deepEqual(X.gbfsIn([37.95, 23.70, 38.0, 23.76]).map((g) => g.id), ["dott-athens"]);
  assert.deepEqual(X.gbfsIn([37.90, 23.70, 37.92, 23.72]).map((g) => g.id), ["dott-athens", "nextbike-alimos"]);
  assert.deepEqual(X.gbfsIn([40.6, 22.9, 40.7, 23.0]), []);
  const disc = { data: { en: { feeds: [{ name: "free_bike_status", url: "https://x.example/f.json" }, { name: "system_information", url: "https://x.example/s.json" },
    { name: "station_status", url: "javascript:alert(1)" }, { name: "vehicle_types", url: "https://x.example/t.json" }] } } };
  assert.deepEqual(X.gbfsFeeds(disc, "el"), { free_bike_status: "https://x.example/f.json", vehicle_types: "https://x.example/t.json" });
  assert.deepEqual(X.gbfsFeeds({ data: { feeds: [{ name: "vehicle_status", url: "https://x.example/v.json" }] } }), { vehicle_status: "https://x.example/v.json" });
  const kinds = X.gbfsKinds({ data: { vehicle_types: [{ vehicle_type_id: "s", form_factor: "scooter_standing" }, { vehicle_type_id: "b", form_factor: "bicycle" }] } });
  const free = X.normGbfsFree({ data: { bikes: [
    { lat: 37.97, lon: 23.73, vehicle_type_id: "s", current_range_meters: 12400 },
    { lat: 37.98, lon: 23.74, vehicle_type_id: "b" },
    { lat: 37.98, lon: 23.74, is_reserved: true }, { lat: "x", lon: 1 }] } }, kinds);
  assert.deepEqual(free, [{ lat: 37.97, lon: 23.73, kind: "scooter", km: 12 }, { lat: 37.98, lon: 23.74, kind: "bike", km: null }]);
  const st = X.normGbfsStations({ data: { stations: [{ station_id: "1", lat: 37.91, lon: 23.71, name: "Μαρίνα" }, { station_id: "2", lat: 37.92, lon: 23.72, name: [{ text: "Πλατεία", language: "el" }] }, { station_id: "3", lat: 37.93, lon: 23.73, name: "Off" }] } },
    { data: { stations: [{ station_id: "1", num_bikes_available: 4, num_docks_available: 6, is_renting: true }, { station_id: "2", num_vehicles_available: 0 }, { station_id: "3", is_renting: false, num_bikes_available: 3 }] } });
  assert.deepEqual(st, [{ lat: 37.91, lon: 23.71, name: "Μαρίνα", bikes: 4, docks: 6 }, { lat: 37.92, lon: 23.72, name: "Πλατεία", bikes: 0, docks: null }]);
  assert.deepEqual(X.normGbfsFree(null), []);
});

test("T7: step-free trips and exits", () => {
  const u = X.planUrl(X.BASE, "v5", { from: { lat: 37.97, lon: 23.73 }, to: { lat: 37.99, lon: 23.73 }, stepFree: true });
  assert.match(u, /&pedestrianProfile=WHEELCHAIR/);
  assert.doesNotMatch(X.planUrl(X.BASE, "v5", { from: { lat: 37.97, lon: 23.73 }, to: { lat: 37.99, lon: 23.73 } }), /pedestrianProfile/);
  assert.equal(X.normPrefs({ step: 1 }).step, 1);
  const ex = [{ lat: 37.9930, lon: 23.7300, name: "Near", wheel: "" }, { lat: 37.9900, lon: 23.7300, name: "Lift", wheel: "yes" }];
  assert.equal(X.bestExit(ex, [37.9931, 23.73]).name, "Near");
  assert.equal(X.bestExit(ex, [37.9931, 23.73], true).name, "Lift");
  assert.equal(X.bestExit([ex[0]], [37.9931, 23.73], true).name, "Near", "no step-free exit known: the nearest");
});
