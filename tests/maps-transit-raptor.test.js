// Transit wave T3: trip planning on this device (RAPTOR over the packs).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const PK = require("../maps/transit-pack.js");
const R = require("../maps/transit-raptor.js");

function bits(list, n) {
  const u = new Uint8Array(Math.ceil(n / 8));
  list.forEach((i) => { u[i >> 3] |= 1 << (i & 7); });
  return Buffer.from(u).toString("base64");
}
const ALL = bits([...Array(14).keys()], 14);
// Bus 040: A → B → C every 10 min from 06:00, 5 min a hop.
// Metro M1: C → D → E every 5 min from 06:00, 3 min a hop; its C stop is
// 120 m from the bus C stop. A late bus at 24:50 (yesterday's service).
function bus() {
  const starts = []; for (let s = 6 * 3600; s < 23 * 3600; s += 600) starts.push(s);
  starts.push(24 * 3600 + 50 * 60);
  return { format: 1, id: "athens-bus", agency: ["ΟΣΥ"], d0: 20261216, days: 14, valid: { from: 20261101, to: 20261222 }, est: bits([7, 8, 9, 10, 11, 12, 13], 14),
    stops: { id: ["A", "B", "C"], code: ["", "", ""], name: ["Άλφα", "Βήτα", "Γάμμα"], lat: [37.97, 37.98, 37.99], lon: [23.70, 23.70, 23.70], parent: [-1, -1, -1], wheel: [0, 0, 0] },
    routes: { id: ["R"], short: ["040"], long: ["Άλφα - Γάμμα"], type: [3], color: ["1E88E5"], text: ["FFFFFF"] },
    services: { id: ["ALL"], days: [ALL] },
    patterns: [{ r: 0, dir: 0, h: "Γάμμα", s: [0, 1, 2], prof: [{ d: [0, 300, 600] }], t: { s: starts, v: starts.map(() => 0), p: starts.map(() => 0), id: starts.map((x, i) => "b" + i) } }] };
}
function rail() {
  const starts = []; for (let s = 6 * 3600; s < 23 * 3600; s += 300) starts.push(s);
  return { format: 1, id: "athens-rail", agency: ["ΣΤΑΣΥ"], d0: 20261216, days: 14, valid: { from: 20261101, to: 20261222 }, est: bits([], 14),
    stops: { id: ["MC", "MD", "ME"], code: ["", "", ""], name: ["Γάμμα (μετρό)", "Δέλτα", "Έψιλον"], lat: [37.9911, 38.00, 38.01], lon: [23.70, 23.71, 23.72], parent: [-1, -1, -1], wheel: [0, 0, 0] },
    routes: { id: ["M1"], short: ["Μ1"], long: ["Γραμμή 1"], type: [1], color: ["00A651"], text: [""] },
    services: { id: ["ALL"], days: [ALL] },
    patterns: [{ r: 0, dir: 0, h: "Έψιλον", s: [0, 1, 2], prof: [{ d: [0, 180, 360] }], t: { s: starts, v: starts.map(() => 0), p: starts.map(() => 0), id: starts.map((x, i) => "m" + i) } }] };
}
const ath = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h - 2, mi || 0);
const opts = {
  zero: PK.serviceZero, localYmd: PK.localYmd,
  lineOf: (P, r) => Object.assign(PK.lineOf(P, r), { g: "bus" }),
  estOf: (P, idx) => !!((P.est[idx >> 3] >> (idx & 7)) & 1),
};
const net = () => R.network([PK.open(bus()), PK.open(rail())]);
const near = (lat, lon, name) => ({ lat, lon, name });

test("one ride: walk, bus, walk", () => {
  const its = R.plan(net(), near(37.9690, 23.7005, "Σπίτι"), near(37.9908, 23.7004, "Δουλειά"), ath(2026, 12, 18, 8, 3), opts);
  const it = its.find((x) => !x.direct);
  assert.ok(it, "a transit itinerary");
  const rides = it.legs.filter((l) => l.transit);
  assert.equal(rides.length, 1);
  assert.equal(rides[0].line, "040");
  assert.equal(rides[0].t0, ath(2026, 12, 18, 8, 10), "waits for the 08:10 bus (08:00 has left)");
  assert.equal(rides[0].t1, ath(2026, 12, 18, 8, 20));
  assert.equal(rides[0].from.name, "Άλφα");
  assert.equal(rides[0].to.name, "Γάμμα");
  assert.deepEqual(rides[0].stops.map((s) => s.name), ["Βήτα"]);
  assert.equal(it.src, "device");
  assert.equal(it.est, false);
  assert.equal(it.transfers, 0);
  assert.ok(it.legs[0].g === "walk" && it.legs[it.legs.length - 1].g === "walk");
});

test("a change across packs, with a walk between the two stops", () => {
  const its = R.plan(net(), near(37.9690, 23.7005), near(38.0108, 23.7204), ath(2026, 12, 18, 8, 3), opts);
  const it = its.find((x) => x.transfers === 1);
  assert.ok(it, "bus then metro: " + JSON.stringify(its.map((x) => x.legs.map((l) => l.line || l.mode))));
  const kinds = it.legs.map((l) => (l.transit ? l.line : "walk"));
  assert.deepEqual(kinds, ["walk", "040", "walk", "Μ1", "walk"]);
  const bus = it.legs[1], walk = it.legs[2], metro = it.legs[3];
  assert.ok(walk.dist > 100 && walk.dist < 140, "120 m between the stops: " + walk.dist);
  assert.ok(metro.t0 >= walk.t1 + 60000, "a minute to change at least");
  assert.equal(metro.t1 - metro.t0, 6 * 60000);
  assert.ok(bus.t1 <= walk.t0);
});

test("estimated days are flagged; nothing outside the packs' window", () => {
  const n = net();
  const it = R.plan(n, near(37.9701, 23.7001), near(37.9899, 23.7001), ath(2026, 12, 24, 8, 3), opts).find((x) => !x.direct);
  assert.equal(it.est, true);
  assert.deepEqual(R.plan(n, near(37.9701, 23.7001), near(37.9899, 23.7001), ath(2027, 2, 1, 8, 3), opts).filter((x) => !x.direct), []);
});

test("late trips of yesterday's service after midnight", () => {
  const it = R.plan(net(), near(37.9701, 23.7001), near(37.9899, 23.7001), ath(2026, 12, 19, 0, 40), opts).find((x) => !x.direct);
  assert.ok(it);
  assert.equal(it.legs.find((l) => l.transit).t0, ath(2026, 12, 19, 0, 50));
});

test("far from any stop: nothing; close by: walking only", () => {
  assert.deepEqual(R.plan(net(), near(36.5, 22.0), near(37.98, 23.70), ath(2026, 12, 18, 8, 0), opts), []);
  const its = R.plan(net(), near(37.9701, 23.7001), near(37.9715, 23.7005), ath(2026, 12, 18, 8, 0), opts);
  assert.ok(its.some((x) => x.direct));
});

test("speed: a city-sized network answers fast", () => {
  // 60 lines × 30 stops on a grid, every 6 min all day
  const n = 60 * 30, lat = [], lon = [], ids = [];
  for (let i = 0; i < n; i++) { ids.push("s" + i); lat.push(37.9 + (i % 40) * 0.004); lon.push(23.6 + Math.floor(i / 40) * 0.004); }
  const pats = [];
  for (let l = 0; l < 60; l++) {
    const s = []; for (let j = 0; j < 30; j++) s.push((l * 7 + j * 13) % n);
    const st = []; for (let t = 5 * 3600; t < 24 * 3600; t += 360) st.push(t);
    pats.push({ r: l, h: "x", s, prof: [{ d: s.map((x, j) => j * 90) }], t: { s: st, v: st.map(() => 0), p: st.map(() => 0) } });
  }
  const P = PK.open({ format: 1, id: "big", d0: 20261216, days: 14, est: "", stops: { id: ids, name: ids, lat, lon, parent: ids.map(() => -1) },
    routes: { id: pats.map((x, i) => "r" + i), short: pats.map((x, i) => String(i)), long: pats.map(() => ""), type: pats.map(() => 3), color: pats.map(() => ""), text: pats.map(() => "") },
    services: { id: ["A"], days: [ALL] }, patterns: pats });
  const t0 = Date.now();
  const N = R.network([P]);
  const built = Date.now() - t0;
  const t1 = Date.now();
  R.plan(N, near(37.9, 23.6), near(38.05, 23.7), ath(2026, 12, 18, 8, 0), Object.assign({}, opts, { lineOf: (Q, r) => Object.assign(PK.lineOf(Q, r), { g: "bus" }) }));
  const q = Date.now() - t1;
  console.log("raptor speed: network " + built + " ms, query " + q + " ms");
  assert.ok(built < 2000 && q < 1500, "network " + built + " ms, query " + q + " ms");
});

test("reach: how far in N minutes (T7 isochrone)", () => {
  const at = ath(2026, 12, 18, 8, 3), from = near(37.9690, 23.7005, "Σπίτι");
  const r30 = R.reach(net(), from, at, 30 * 60, opts);
  const names = (list) => list.map((x) => x.lat + "," + x.lon);
  assert.deepEqual(r30[0], { lat: 37.969, lon: 23.7005, left: 1800 }, "the start first");
  // 08:10 bus → Γάμμα 08:20 (+walk 120 m) → metro 08:25 → Έψιλον 08:31 = 28 min
  assert.ok(names(r30).includes("38.01,23.72"), "Έψιλον in 30 min");
  const e = r30.find((x) => x.lat === 38.01);
  assert.ok(e.left > 0 && e.left <= 3 * 60, "little time left at Έψιλον: " + e.left);
  const r15 = R.reach(net(), from, at, 15 * 60, opts);
  assert.ok(names(r15).includes("37.98,23.7") && !names(r15).includes("37.99,23.7"), "15 min: Βήτα, not yet Γάμμα");
  assert.ok(r15.every((x) => x.left >= 0 && x.left <= 900));
  assert.equal(R.reach(net(), near(40.6, 22.9), at, 1800, opts).length, 1, "far from every stop: only the start");
});
