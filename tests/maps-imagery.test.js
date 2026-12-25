// Maps wave E1: satellite and aerial imagery for mapping (maps/imagery-core.js,
// .github/scripts/imagery-index.js, maps/imagery-index.json).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const I = require("../maps/imagery-core.js");
const G = require("../.github/scripts/imagery-index.js");

const sq = (w, s, e, n) => [[w, s], [e, s], [e, n], [w, n], [w, s]];

test("the index generator keeps only imagery that may be traced for OSM", () => {
  const f = (p, geometry) => ({ type: "Feature", properties: Object.assign({ category: "photo", type: "tms", permission_osm: "explicit",
    url: "https://tiles.example.org/{zoom}/{x}/{y}.jpg" }, p), geometry: geometry || null });
  const eli = { features: [
    f({ id: "ok", name: "OK", best: true, start_date: "2020", end_date: "2022-05", attribution: { text: "© X", url: "https://x.example" } }),
    f({ id: "implicit", permission_osm: "implicit" }),
    f({ id: "noperm", permission_osm: undefined }),
    f({ id: "map", category: "map" }),
    f({ id: "key", url: "https://a.example/{zoom}/{x}/{y}.png?access_token={apikey}" }),
    f({ id: "http", url: "http://a.example/{zoom}/{x}/{y}.png" }),
    f({ id: "odd", url: "https://a.example/{zoom}/{x}/{y}/{wkid}.png" }),
    f({ id: "wms4326", type: "wms", available_projections: ["EPSG:4326"], url: "https://w.example/wms?SRS={proj}&BBOX={bbox}&WIDTH={width}&HEIGHT={height}" }),
    f({ id: "wms", type: "wms", available_projections: ["EPSG:3857"], url: "https://w.example/wms?SRS={proj}&BBOX={bbox}&WIDTH={width}&HEIGHT={height}" },
      { type: "Polygon", coordinates: [sq(20, 35, 28, 42)] }),
    f({ id: "overlay", overlay: true }),
    f({ id: "old", category: "historicphoto" }, { type: "MultiPolygon", coordinates: [[sq(1, 1, 2, 2)], [sq(5, 5, 5.0001, 5.0001)]] })
  ] };
  const out = G.build(eli);
  assert.deepEqual(out.sources.map((s) => s.id), ["implicit", "ok", "old", "wms"]);
  const ok = out.sources.find((s) => s.id === "ok");
  assert.deepEqual(ok, { id: "ok", name: "OK", type: "tms", url: "https://tiles.example.org/{zoom}/{x}/{y}.jpg", cat: "photo",
    best: true, start: "2020", end: "2022-05", attr: { text: "© X", url: "https://x.example" } });
  const old = out.sources.find((s) => s.id === "old");
  assert.equal(old.area.length, 2, "a tiny area is kept as its box");
  assert.equal(JSON.stringify(G.build(eli)), JSON.stringify(out), "deterministic");
});

test("the shipped index is small, sorted and drawable", () => {
  const j = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "maps", "imagery-index.json"), "utf8"));
  assert.equal(j.licence, "CC BY-SA 3.0");
  assert.ok(j.sources.length > 100, "sources " + j.sources.length);
  assert.ok(fs.statSync(path.join(__dirname, "..", "maps", "imagery-index.json")).size < 450000);
  const ids = j.sources.map((s) => s.id);
  assert.deepEqual(ids, ids.slice().sort());
  const list = I.normIndex(j);
  assert.ok(list.length >= j.sources.length - 1, "every shipped source can be drawn");
  assert.ok(list.every((s) => s.url.startsWith("https://")));
  assert.ok(!list.some((s) => s.id === "EsriWorldImagery"), "Esri is the built-in layer");
});

test("which imagery covers a place: best and local first, newest first", () => {
  const list = I.normIndex({ sources: [
    { id: "world-old", name: "World 2019", type: "tms", url: "https://a.example/{zoom}/{x}/{y}", cat: "photo", end: "2019" },
    { id: "world-new", name: "World 2024", type: "tms", url: "https://a.example/{zoom}/{x}/{y}", cat: "photo", end: "2024" },
    { id: "gr", name: "Greece", type: "tms", url: "https://g.example/{zoom}/{x}/{y}", cat: "photo", end: "2015", area: [sq(19, 34, 30, 42)] },
    { id: "best", name: "Best", type: "tms", url: "https://b.example/{zoom}/{x}/{y}", cat: "photo", best: true },
    { id: "de", name: "Germany", type: "tms", url: "https://d.example/{zoom}/{x}/{y}", cat: "photo", area: [sq(5, 47, 15, 55)] },
    { id: "hist", name: "1945", type: "tms", url: "https://h.example/{zoom}/{x}/{y}", cat: "historicphoto", area: [sq(23, 37, 24, 39)] },
    { id: "bad", name: "Bad", type: "tms", url: "javascript:alert(1)", cat: "photo" }
  ] });
  const ath = I.sourcesAt(list, 37.98, 23.73);
  assert.deepEqual(ath.photo.map((s) => s.id), ["best", "gr", "world-new", "world-old"]);
  assert.deepEqual(ath.old.map((s) => s.id), ["hist"]);
  assert.deepEqual(I.sourcesAt(list, 52.5, 13.4).photo.map((s) => s.id), ["best", "de", "world-new", "world-old"]);
  assert.equal(I.covers({ area: [sq(0, 0, 10, 10)] }, 5, 5), true);
  assert.equal(I.covers({ area: [sq(0, 0, 10, 10)] }, 5, 11), false);
});

test("tile URLs: tms templates, WMS boxes, nothing that is not https", () => {
  assert.deepEqual(I.tmsTemplate("https://{switch:a,b,c}.t.example/{zoom}/{x}/{-y}.png"),
    { url: "https://{s}.t.example/{z}/{x}/{-y}.png", subdomains: ["a", "b", "c"] });
  assert.equal(I.tmsTemplate("https://t.example/{zoom}/{x}/{y}?k={apikey}"), null);
  assert.equal(I.tmsTemplate("http://t.example/{zoom}/{x}/{y}"), null);
  assert.equal(I.tmsTemplate("https://t.example/{zoom}/{x}"), null);
  const b = I.tileBox(0, 0, 0);
  assert.ok(Math.abs(b[0] + 20037508.34) < 0.01 && Math.abs(b[3] - 20037508.34) < 0.01);
  const b1 = I.tileBox(1, 1, 0);
  assert.deepEqual(b1.map(Math.round), [0, 0, 20037508, 20037508]);
  const u = I.wmsUrl("https://w.example/wms?SRS={proj}&BBOX={bbox}&WIDTH={width}&HEIGHT={height}", 1, 1, 0);
  assert.equal(u, "https://w.example/wms?SRS=EPSG:3857&BBOX=0,0,20037508.34,20037508.34&WIDTH=256&HEIGHT=256");
  assert.equal(I.wmsUrl("https://w.example/wms?SRS={proj}&WIDTH={width}", 1, 1, 0), "");
  assert.equal(I.wmsUrl("https://w.example/wms?BBOX={bbox}&X={other}", 1, 1, 0), "");
});

test("Esri Wayback: dated releases newest first, only Esri's own hosts", () => {
  const cfg = {
    "12718": { itemTitle: "World Imagery (Wayback 2026-12-17)", itemURL: "https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/12718/{level}/{row}/{col}",
      metadataLayerUrl: "https://metadata.maptiles.arcgis.com/arcgis/rest/services/World_Imagery_Metadata_2026_r12/MapServer" },
    "3692": { itemTitle: "World Imagery (Wayback 2014-02-20)", itemURL: "https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/3692/{level}/{row}/{col}",
      metadataLayerUrl: "https://metadata.maptiles.arcgis.com/arcgis/rest/services/World_Imagery_Metadata_2014_r01/MapServer" },
    "666": { itemTitle: "World Imagery (Wayback 2020-01-01)", itemURL: "https://evil.example/{level}/{row}/{col}" },
    "777": { itemTitle: "no date", itemURL: "https://wayback.maptiles.arcgis.com/x/{level}/{row}/{col}" },
    "x": { itemTitle: "World Imagery (Wayback 2021-01-01)", itemURL: "https://wayback.maptiles.arcgis.com/x/{level}/{row}/{col}" }
  };
  const wb = I.parseWayback(cfg);
  assert.deepEqual(wb.map((r) => r.id), ["wb:12718", "wb:3692"]);
  assert.equal(wb[0].date, "2026-12-17");
  assert.ok(wb[0].url.endsWith("/tile/12718/{z}/{y}/{x}"));
  assert.ok(wb[0].meta.endsWith("World_Imagery_Metadata_2026_r12/MapServer"));
  assert.deepEqual(I.parseWayback(null), []);
});

test("when the image was taken: the metadata layer for the zoom, the query, the answer", () => {
  const info = { layers: [
    { id: 0, minScale: 0, maxScale: 0 },
    { id: 3, minScale: 150000, maxScale: 35000 },
    { id: 5, minScale: 35000, maxScale: 0 }
  ] };
  assert.equal(I.metaLayer(info, 17), 5);   // ~4500
  assert.equal(I.metaLayer(info, 13), 3);   // ~72000
  assert.equal(I.metaLayer({ layers: [] }, 13), -1);
  const q = I.metaQuery("https://metadata.maptiles.arcgis.com/arcgis/rest/services/M/MapServer", 5, 37.98, 23.73);
  assert.ok(q.startsWith("https://metadata.maptiles.arcgis.com/arcgis/rest/services/M/MapServer/5/query?f=json"));
  assert.ok(q.includes("geometry=23.730000%2C37.980000"));
  assert.equal(I.metaQuery("https://m.example/MapServer", -1, 0, 0), "");
  assert.deepEqual(I.parseMeta({ features: [{ attributes: { SRC_DATE2: Date.UTC(2023, 4, 12), SRC_RES: 0.3, SRC_ACC: 5, NICE_NAME: "Maxar <b>" } }] }),
    { date: "2023-05-12", res: 0.3, acc: 5, src: "Maxar b" });
  assert.deepEqual(I.parseMeta({ features: [{ attributes: { SRC_DATE: "20190704" } }] }), { date: "2019-07-04" });
  assert.equal(I.parseMeta({ features: [] }), null);
  assert.equal(I.parseMeta({ features: [{ attributes: {} }] }), null);
});

test("device-local choices are clamped, the changeset tag names the imagery", () => {
  assert.deepEqual(I.normPrefs(null), { src: "esri", over: 0, cmp: "", split: 0.5 });
  assert.deepEqual(I.normPrefs({ src: "wb:1", over: 3, cmp: "wb:1", split: -1 }), { src: "wb:1", over: 0.8, cmp: "", split: 0.05 });
  assert.equal(I.wbStale(0, 1e12), true);
  assert.equal(I.wbStale(1e12 - 1000, 1e12), false);
  assert.equal(I.wbStale(1e12 - 2 * 86400000, 1e12), true);
  assert.equal(I.dateRange({ start: "2018", end: "2022-05" }), "2018–2022");
  assert.equal(I.dateRange({ end: "2024" }), "2024");
  assert.equal(I.imageryUsed("Esri World Imagery Wayback", "2023-05-12"), "Esri World Imagery Wayback 2023-05-12");
  assert.equal(I.imageryUsed("", ""), "");
});

test("E2: a shift per imagery and ~10 km cell, in metres and pixels", () => {
  let o = I.setOffset({}, "esri", 37.97, 23.73, 1.24, -0.5);
  assert.deepEqual(o, { esri: { "37.9,23.7": [1.2, -0.5] } });
  assert.deepEqual(I.offsetAt(o, "esri", 37.99, 23.71), [1.2, -0.5], "same cell");
  assert.deepEqual(I.offsetAt(o, "esri", 38.01, 23.71), [0, 0], "next cell");
  assert.deepEqual(I.offsetAt(o, "wb:1", 37.97, 23.73), [0, 0], "other imagery");
  assert.deepEqual(I.offsetAt(I.setOffset(o, "esri", 37.97, 23.73, 0, 0), "esri", 37.97, 23.73), [0, 0], "reset removes it");
  assert.deepEqual(I.setOffset(o, "esri", 37.97, 23.73, 0, 0), {});
  assert.deepEqual(I.setOffset({}, "esri", 1, 1, 500, -500).esri["1.0,1.0"], [100, -100], "clamped to 100 m");
  assert.equal(I.cellKey(-0.05, -0.05), "-0.1,-0.1");
  assert.deepEqual(I.normOffsets({ esri: { "bad": [1, 1], "1.0,1.0": [0, 0], "2.0,2.0": ["x", 3] }, x: null }), { esri: { "2.0,2.0": [0, 3] } });
  const px = I.pxOffset(1, 1, 0, 19);   // ~0.3 m per pixel at the equator, zoom 19
  assert.ok(Math.abs(px[0] - 3.349) < 0.01 && Math.abs(px[1] + 3.349) < 0.01, "north is up the screen");
  assert.ok(I.pxOffset(1, 0, 60, 19)[0] > px[0] * 1.9, "a metre is more pixels away from the equator");
});

test("E2: which of the user's tracks are in view, newest first", () => {
  const tracks = {
    a: { bbox: [37.9, 23.6, 38.0, 23.8], m: 3 },
    b: { bbox: [40, 20, 41, 21], m: 9 },
    c: { bbox: [37.95, 23.7, 37.96, 23.71], m: 5 },
    d: { bbox: null, m: 7 }
  };
  assert.deepEqual(I.tracksIn(tracks, [37.94, 23.69, 37.98, 23.75]), ["c", "a"]);
  assert.deepEqual(I.tracksIn(tracks, [37.94, 23.69, 37.98, 23.75], 1), ["c"]);
  assert.deepEqual(I.tracksIn(null, [0, 0, 1, 1]), []);
});
