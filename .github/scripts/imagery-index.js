#!/usr/bin/env node
// ============================================================
// orOS Maps — imagery index (maps wave E1).
//
// Cuts maps/imagery-index.json from the OSM Editor Layer Index
// (https://github.com/osmlab/editor-layer-index, CC BY-SA 3.0):
//   node .github/scripts/imagery-index.js <imagery.geojson> [out.json]
//
// Kept: aerial and satellite photos (category photo / historicphoto)
// whose permission_osm is "explicit" or "implicit", type tms or wms
// (wms only with EPSG:3857), https only, no key or token in the URL,
// not overlays. Outlines are simplified (Douglas–Peucker, ~1 km) and
// rounded, holes dropped: they only decide which sources a place is
// offered, never what is drawn. Fields: id, name, type, url, z0, z1,
// best, start, end, attr {text, url}, cat, area [[ [lon,lat]… ]…].
// Deterministic: the same input writes the same bytes.
// ============================================================
"use strict";
const fs = require("fs");
const path = require("path");

const EPS = 0.01;                      // degrees, ~1 km
const ROUND = 1000;                    // 3 decimals
const VARS = /\{(zoom|z|x|y|-y|switch:[^}]+|proj|bbox|width|height)\}/g;

function okUrl(u, type) {
  if (typeof u !== "string" || !/^https:\/\/[a-z0-9.{}:,_-]+\//i.test(u)) return false;
  if (/\{apikey\}|access_token|api_key|token=|key=/i.test(u)) return false;
  const left = u.replace(VARS, "");
  if (/[{}]/.test(left)) return false;            // a placeholder we cannot fill
  if (type === "wms" && !/\{bbox\}/.test(u)) return false;
  return true;
}

function dp(pts, eps) {
  if (pts.length < 4) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      const d = len ? Math.abs(dy * px - dx * py + bx * ay - by * ax) / len : Math.hypot(px - ax, py - ay);
      if (d > best) { best = d; bi = i; }
    }
    if (best > eps) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

function rnd(v) { return Math.round(v * ROUND) / ROUND; }

function rings(geom) {
  if (!geom) return null;
  const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.type === "MultiPolygon" ? geom.coordinates : [];
  const out = [];
  polys.forEach((poly) => {
    const outer = poly && poly[0];
    if (!Array.isArray(outer) || outer.length < 3) return;
    let r = dp(outer.map((c) => [+c[0], +c[1]]), EPS).map((c) => [rnd(c[0]), rnd(c[1])]);
    r = r.filter((c, i) => i === 0 || c[0] !== r[i - 1][0] || c[1] !== r[i - 1][1]);
    if (r.length < 4) {                              // tiny area: its box
      const xs = outer.map((c) => +c[0]), ys = outer.map((c) => +c[1]);
      const w = rnd(Math.min(...xs)), e = rnd(Math.max(...xs)), s = rnd(Math.min(...ys)), n = rnd(Math.max(...ys));
      r = [[w, s], [e, s], [e, n], [w, n], [w, s]];
    }
    out.push(r);
  });
  return out.length ? out : [];
}

function pick(f) {
  const p = f.properties || {};
  if (p.permission_osm !== "explicit" && p.permission_osm !== "implicit") return null;
  if (p.category !== "photo" && p.category !== "historicphoto") return null;
  if (p.type !== "tms" && p.type !== "wms") return null;
  if (p.overlay) return null;
  if (p.type === "wms" && !(p.available_projections || []).includes("EPSG:3857")) return null;
  if (!okUrl(p.url, p.type)) return null;
  const area = rings(f.geometry);
  if (area && !area.length) return null;
  const o = { id: String(p.id), name: String(p.name || p.id).slice(0, 120), type: p.type, url: p.url, cat: p.category };
  if (Number.isFinite(p.min_zoom)) o.z0 = p.min_zoom;
  if (Number.isFinite(p.max_zoom)) o.z1 = p.max_zoom;
  if (p.best) o.best = true;
  if (p.start_date) o.start = String(p.start_date).slice(0, 10);
  if (p.end_date) o.end = String(p.end_date).slice(0, 10);
  if (p.attribution && p.attribution.text) {
    o.attr = { text: String(p.attribution.text).slice(0, 200) };
    if (/^https:\/\//.test(p.attribution.url || "")) o.attr.url = p.attribution.url;
  }
  if (area) o.area = area;
  return o;
}

function build(eli) {
  const list = (eli.features || []).map(pick).filter(Boolean);
  list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { ver: 1, src: "https://github.com/osmlab/editor-layer-index", licence: "CC BY-SA 3.0", sources: list };
}

if (require.main === module) {
  const [inp, out] = process.argv.slice(2);
  if (!inp) { console.error("usage: imagery-index.js <imagery.geojson> [out.json]"); process.exit(2); }
  const res = build(JSON.parse(fs.readFileSync(inp, "utf8")));
  const file = out || path.join(__dirname, "..", "..", "maps", "imagery-index.json");
  fs.writeFileSync(file, JSON.stringify(res) + "\n");
  console.log(res.sources.length + " sources, " + fs.statSync(file).size + " bytes → " + file);
}
module.exports = { build, pick, okUrl, dp };
