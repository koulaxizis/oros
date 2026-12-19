// Transit wave T2: orOS transit packs (koulaxizis/oros-transit, format 1)
// read offline: manifest, open, departures, nearby stops, lines, trips.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const P = require("../maps/transit-pack.js");

function bits(list, n) {
  const u = new Uint8Array(Math.ceil(n / 8));
  list.forEach((i) => { u[i >> 3] |= 1 << (i & 7); });
  return Buffer.from(u).toString("base64");
}
// Window from Wed 2026-12-16, 14 days. WK runs on days 0-13 except the
// weekend, LATE on day 2 (Fri 18) only. Day 5 (Mon 21) is an estimate.
function samplePack() {
  return {
    format: 1, id: "athens-bus", agency: ["ΟΣΥ"], d0: 20261216, days: 14,
    valid: { from: 20261101, to: 20261220 },
    est: bits([5, 6, 7, 8, 9, 10, 11, 12, 13], 14),
    stops: {
      id: ["S1", "S2", "S3", "P1", "S4a", "S4b"],
      code: ["100", "101", "102", "", "103", "104"],
      name: ["Σύνταγμα", "Ομόνοια", "Μοναστηράκι", "Κεραμεικός", "Κεραμεικός", "Κεραμεικός"],
      lat: [37.9755, 37.9841, 37.9761, 37.9785, 37.9785, 37.9786],
      lon: [23.735, 23.728, 23.7257, 23.7115, 23.7115, 23.7116],
      parent: [-1, -1, -1, -1, 3, 3],
      wheel: [1, 0, 0, 0, 0, 0],
    },
    routes: { id: ["R1", "R2"], short: ["040", "Μ3"], long: ["Πειραιάς - Σύνταγμα", "Μετρό 3"], type: [3, 1], color: ["1E88E5", "0000FF"], text: ["FFFFFF", ""] },
    services: { id: ["LATE", "WK"], days: [bits([2], 14), bits([0, 1, 2, 5, 6, 7, 8, 9, 12, 13], 14)] },
    patterns: [
      { r: 0, dir: 0, h: "Κεραμεικός", s: [0, 1, 2, 4], prof: [{ d: [0, 300, 660, 1200], a: [0, 300, 600, 1200] }],
        t: { s: [28800, 32400, 90000], v: [1, 1, 0], p: [0, 0, 0], id: ["T1", "T2", "TL"] } },
      { r: 1, dir: 1, h: "Σύνταγμα", s: [5, 0], prof: [{ d: [0, 240] }], t: { s: [30000], v: [1], p: [0], id: ["M1"] } },
    ],
  };
}
const ath = (y, mo, d, h, mi) => {
  // Athens is UTC+2 in December
  return Date.UTC(y, mo - 1, d, h - 2, mi || 0);
};

test("normManifest: strict copy, only well-formed packs", () => {
  const m = P.normManifest({
    format: 1, built: "2026-12-19T09:41:29Z", areas: { athens: { en: "Athens", el: "Αθήνα" }, "BAD AREA": {} },
    packs: [
      { id: "athens-bus", area: "athens", name: { en: "Athens buses", el: "Λεωφορεία" }, url: "packs/athens-bus.25f464e8f26d.json",
        bytes: 9000000, sha256: "a".repeat(64), valid: { from: 20261109, to: 20261130 }, estimate: { days: 70 }, stale: false,
        licence: { id: "CC-BY-4.0", by: "OASA", url: "https://creativecommons.org/licenses/by/4.0/" }, source: { page: "javascript:alert(1)" } },
      { id: "evil", url: "https://evil.example/x.json", bytes: 10, sha256: "b".repeat(64) },
      { id: "nohash", url: "packs/nohash.0123456789ab.json", bytes: 10, sha256: "xyz" },
      { id: "huge", url: "packs/huge.0123456789ab.json", bytes: 1e9, sha256: "c".repeat(64) },
      { id: "athens-bus", url: "packs/athens-bus.0123456789ab.json", bytes: 10, sha256: "d".repeat(64) },
    ],
  });
  assert.equal(m.packs.length, 1);
  const p = m.packs[0];
  assert.equal(p.url, "https://koulaxizis.github.io/oros-transit/packs/athens-bus.25f464e8f26d.json");
  assert.equal(p.valid.to, 20261130);
  assert.equal(p.estDays, 70);
  assert.equal(p.page, "", "only https links");
  assert.equal(p.licence.url, "https://creativecommons.org/licenses/by/4.0/");
  assert.deepEqual(Object.keys(m.areas), ["athens"]);
  assert.deepEqual(P.normManifest({ format: 2, packs: [] }).packs, []);
  assert.deepEqual(P.normManifest(null).packs, []);
});

test("open: rejects broken packs", () => {
  assert.throws(() => P.open({ format: 2 }));
  const bad = samplePack(); bad.stops.lat.pop();
  assert.throws(() => P.open(bad), /stops/);
  const bad2 = samplePack(); bad2.services.days = ["!!"];
  assert.throws(() => P.open(bad2), /services/);
  // a pattern pointing at a missing stop is skipped, the rest still opens
  const part = samplePack(); part.patterns.push({ r: 0, s: [0, 99], prof: [{ d: [0, 60] }], t: { s: [1], v: [0], p: [0] } });
  assert.equal(P.open(part).pats.length, 2);
});

test("Athens time: service day zero and offsets, also in summer", () => {
  assert.equal(P.tzOffset(Date.UTC(2026, 11, 18, 12)), 120);
  assert.equal(P.tzOffset(Date.UTC(2026, 6, 18, 12)), 180);
  assert.equal(P.serviceZero(20261218), Date.UTC(2026, 11, 17, 22));
  assert.equal(P.localYmd(Date.UTC(2026, 11, 18, 22, 30)), 20261219, "00:30 in Athens is the next day");
});

test("departures: timetable rows, platforms of a station, last stop left out", () => {
  const pk = P.open(samplePack());
  const s1 = P.stopIndex(pk, "S1");
  const rows = P.departures(pk, s1, ath(2026, 12, 18, 7, 30), { n: 10, hours: 3 });
  assert.deepEqual(rows.map((r) => r.line), ["040", "040"], "M3 ends at S1: nobody boards there");
  assert.equal(rows[0].t, ath(2026, 12, 18, 8, 0));
  assert.equal(rows[0].src, "sched");
  assert.equal(rows[0].mode, "BUS");
  assert.equal(rows[0].color, "1e88e5");
  assert.equal(rows[0].headsign, "Κεραμεικός");
  assert.equal(rows[0].rt, false);
  // the station P1 covers its platforms S4a and S4b
  const p1 = P.stopIndex(pk, "P1");
  const m = P.departures(pk, p1, ath(2026, 12, 18, 8, 0), { hours: 2 });
  assert.equal(m.length, 1);
  assert.equal(m[0].mode, "SUBWAY");
  assert.equal(m[0].t, ath(2026, 12, 18, 8, 20));
});

test("departures: past-midnight trips count on the day they started", () => {
  const pk = P.open(samplePack());
  const s1 = P.stopIndex(pk, "S1");
  // LATE runs only on Fri 18; its 25:00 trip leaves at 01:00 on Sat 19
  const r = P.departures(pk, s1, ath(2026, 12, 19, 0, 50), { hours: 1 });
  assert.equal(r.length, 1);
  assert.equal(r[0].t, ath(2026, 12, 19, 1, 0));
  assert.equal(r[0].day, 20261218);
  assert.equal(P.departures(pk, s1, ath(2026, 12, 26, 0, 50), { hours: 1 }).length, 0);
});

test("departures: estimated days are marked, days outside the window give nothing", () => {
  const pk = P.open(samplePack());
  const s1 = P.stopIndex(pk, "S1");
  const mon = P.departures(pk, s1, ath(2026, 12, 21, 7, 0), { hours: 3 });
  assert.ok(mon.length);
  assert.ok(mon.every((r) => r.src === "est"));
  assert.equal(P.isEstimate(pk, ath(2026, 12, 21, 7, 0)), true);
  assert.equal(P.isEstimate(pk, ath(2026, 12, 18, 7, 0)), false);
  assert.equal(P.covers(pk, ath(2027, 1, 30, 7, 0)), false);
  assert.deepEqual(P.departures(pk, s1, ath(2027, 1, 30, 7, 0)), []);
  // the weekend has no WK trips
  assert.equal(P.departures(pk, s1, ath(2026, 12, 20, 7, 0), { hours: 3 }).length, 0);
});

test("nearStops: nearest first, a station once", () => {
  const pk = P.open(samplePack());
  const n = P.nearStops(pk, 37.9785, 23.7116, 5, 300);
  assert.equal(n.length, 1);
  assert.equal(n[0].id, "P1");
  const n2 = P.nearStops(pk, 37.976, 23.735, 5, 1500);
  assert.equal(n2[0].id, "S1");
  assert.ok(n2.every((x, i) => !i || x.m >= n2[i - 1].m));
  assert.ok(n2.some((x) => x.id === "S3"));
});

test("matchStop: same place within 60 m, or the same name within 150 m", () => {
  const pk = P.open(samplePack());
  assert.equal(P.matchStop(pk, "x", 37.9756, 23.7351).id, "S1");
  assert.equal(P.matchStop(pk, "ΣΥΝΤΑΓΜΑ", 37.9764, 23.7356).id, "S1");
  assert.equal(P.matchStop(pk, "Αλλού", 37.9764, 23.7356), null);
});

test("linesAt and tripStops", () => {
  const pk = P.open(samplePack());
  const lines = P.linesAt(pk, P.stopIndex(pk, "S2"));
  assert.deepEqual(lines.map((l) => l.line + " " + l.headsign), ["040 Κεραμεικός"]);
  const trip = P.tripStops(pk, lines[0].pat, 0, 20261218);
  assert.deepEqual(trip.map((s) => s.name), ["Σύνταγμα", "Ομόνοια", "Μοναστηράκι", "Κεραμεικός"]);
  assert.equal(trip[2].t, ath(2026, 12, 18, 8, 10), "arrival time shown");
  assert.deepEqual(P.tripStops(pk, 9, 0, 20261218), []);
});

test("open: a headsign naming the first stop becomes the last stop", () => {
  const j = samplePack();
  j.patterns[0].h = "ΣΥΝΤΑΓΜΑ";
  j.patterns[1].h = "";
  const pk = P.open(j);
  assert.equal(pk.pats[0].h, "Κεραμεικός");
  assert.equal(pk.pats[1].h, "Σύνταγμα");
});

test("modeOfType: basic and extended route types", () => {
  assert.equal(P.modeOfType(0), "TRAM");
  assert.equal(P.modeOfType(1), "SUBWAY");
  assert.equal(P.modeOfType(2), "RAIL");
  assert.equal(P.modeOfType(109), "SUBURBAN");
  assert.equal(P.modeOfType(11), "BUS");
  assert.equal(P.modeOfType(800), "BUS");
  assert.equal(P.modeOfType(401), "SUBWAY");
  assert.equal(P.modeOfType(1200), "FERRY");
});
