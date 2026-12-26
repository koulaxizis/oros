// 3D-1 (ΠΡΦ-7 wave A): files/model3d.js reads STL, OBJ, 3MF, glTF and GLB.
// Fixtures in tests/fixtures/model3d were written by trimesh 4 (a 20×10×5
// box from 0,0,0 plus a 16-sided cylinder r 4 h 6 at 30,0,3: 12 + 64
// triangles, bounds 0,-4,0 .. 34,10,6).
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const M = require("../files/model3d.js");
const Z = require("../atelier/zip.js");
const V = require("../files/viewer.js");

const D = path.join(__dirname, "fixtures", "model3d");
const read = (f) => new Uint8Array(fs.readFileSync(path.join(D, f)));
const near = (a, b, msg) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-4, msg + " " + a + " vs " + b));

test("kinds: the Preview knows 3D files", () => {
  for (const n of ["a.stl", "B.STL", "c.obj", "d.3mf", "e.glb", "f.gltf"]) {
    assert.ok(M.kind(n), n);
    assert.strictEqual(V.kind(n), "model", n);
  }
  assert.strictEqual(M.kind("x.ply"), "");
  assert.strictEqual(V.kind("x.png"), "image");
});

test("STL binary and ASCII give the same box", () => {
  for (const f of ["box.stl", "box-ascii.stl"]) {
    const m = M.parseSTL(read(f));
    assert.strictEqual(m.tris, 12, f);
    near(m.min, [0, 0, 0], f); near(m.max, [20, 10, 5], f);
    assert.strictEqual(m.up, "z");
    assert.strictEqual(m.unit, "");
  }
  assert.throws(() => M.parseSTL(new Uint8Array([1, 2, 3])), /model/);
  assert.throws(() => M.parseSTL(read("box.stl"), { maxTris: 5 }), /model-big/);
});

test("OBJ: faces fanned, negative indices, mtl colours", () => {
  const m = M.parseOBJ(fs.readFileSync(path.join(D, "scene.obj"), "utf8"));
  assert.strictEqual(m.tris, 76);
  near(m.min, [0, -4, 0], "obj"); near(m.max, [34, 10, 6], "obj");
  const quad = "mtllib q.mtl\nv 0 0 0\nv 2 0 0\nv 2 1 0\nv 0 1 0\nusemtl red\nf -4 -3 -2 -1\nf 1/1/1 2/2/2 9\n";
  assert.strictEqual(M.objNeeds(quad), "q.mtl");
  assert.strictEqual(M.objNeeds("mtllib ../../etc/x.mtl"), "");
  const q = M.parseOBJ(quad, { mtl: "newmtl red\nKd 1 0 0\nd 0.5\n" });
  assert.strictEqual(q.tris, 2, "quad fanned; the face pointing past the vertices is dropped");
  assert.deepStrictEqual(q.parts[0].color, [1, 0, 0, 0.5]);
});

test("GLB and glTF with outside .bin files", () => {
  const g = M.parseGLB(read("scene.glb"));
  assert.strictEqual(g.tris, 76);
  near(g.min, [0, -4, 0], "glb"); near(g.max, [34, 10, 6], "glb");
  assert.strictEqual(g.unit, "m"); assert.strictEqual(g.up, "y");
  assert.strictEqual(g.parts.length, 2, "two colours");
  const reds = g.parts.filter((p) => p.color[0] > 0.7 && p.color[2] < 0.3);
  assert.strictEqual(reds.length, 1);
  assert.strictEqual(reds[0].pos.length / 9, 64, "the red cylinder");
  const json = JSON.parse(fs.readFileSync(path.join(D, "scene.gltf"), "utf8"));
  const needs = M.gltfNeeds(json);
  assert.strictEqual(needs.length, json.buffers.length);
  const bufs = [];
  needs.forEach((n) => { assert.ok(n.name && !n.data); bufs[n.i] = read(n.name); });
  assert.strictEqual(M.parseGLTF(json, bufs).tris, 76);
  // nothing outside the folder, nothing from the network
  const sneaky = { buffers: [{ uri: "../x.bin" }, { uri: "https://example.com/a.bin" }, { uri: "data:application/octet-stream;base64,AAAA" }, { uri: "%2e%2e%2fy.bin" }] };
  const n2 = M.gltfNeeds(sneaky);
  assert.strictEqual(n2.length, 1);
  assert.deepStrictEqual(Array.from(n2[0].data), [0, 0, 0]);
  assert.throws(() => M.parseGLTF({ asset: { version: "2.0" }, extensionsRequired: ["KHR_draco_mesh_compression"] }, []), /model-packed/);
  assert.throws(() => M.parseGLTF({ asset: { version: "1.0" } }, []), /model/);
  assert.throws(() => M.parseGLTF(json, []), /model/, "missing buffer");
});

test("glTF node transforms and a bounds check on accessors", () => {
  // one triangle, buffer as data URI, node scaled ×2 and moved +10 x
  const tri = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const uri = "data:application/octet-stream;base64," + Buffer.from(tri.buffer).toString("base64");
  const json = {
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ translation: [10, 0, 0], children: [1] }, { scale: [2, 2, 2], mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0, 1, 0, 1] } }],
    buffers: [{ uri, byteLength: 36 }], bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, type: "VEC3", count: 3 }]
  };
  const bufs = [];
  M.gltfNeeds(json).forEach((n) => { bufs[n.i] = n.data; });
  const m = M.parseGLTF(json, bufs);
  near(m.min, [10, 0, 0], "moved"); near(m.max, [12, 2, 0], "scaled");
  assert.deepStrictEqual(m.parts[0].color, [0, 1, 0, 1]);
  json.accessors[0].count = 30;              // past the end of the buffer
  assert.throws(() => M.parseGLTF(json, bufs), /model/);
});

test("3MF: units, build transforms, components and colours", async () => {
  const m = await M.parse3MF(Z.open(read("scene.3mf")));
  assert.strictEqual(m.tris, 76);
  near(m.min, [0, -4, 0], "3mf"); near(m.max, [34, 10, 6], "3mf");
  assert.strictEqual(m.unit, "mm");
  const xml = `<?xml version="1.0"?><model unit="centimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<resources><basematerials id="5"><base name="r" displaycolor="#FF0000"/><base name="b" displaycolor="#0000FF80"/></basematerials>
<object id="1" pid="5" pindex="1"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices>
<triangles><triangle v1="0" v2="1" v3="2"/><triangle v1="0" v2="2" v3="1" pid="5" p1="0"/><triangle v1="0" v2="1" v3="7"/></triangles></mesh></object>
<object id="2"><components><component objectid="1" transform="1 0 0 0 1 0 0 0 1 5 0 0"/></components></object></resources>
<build><item objectid="2" transform="2 0 0 0 2 0 0 0 2 0 0 1"/></build></model>`;
  const zip = Z.open(Z.write([{ name: "3D/3dmodel.model", data: new TextEncoder().encode(xml) }]));
  const c = await M.parse3MF(zip);
  assert.strictEqual(c.tris, 2, "the triangle pointing past the vertices is dropped");
  near(c.min, [100, 0, 10], "cm → mm, component then build");
  near(c.max, [120, 20, 10], "cm → mm");
  const cols = c.parts.map((p) => p.color.map((x) => Math.round(x * 100) / 100));
  assert.ok(cols.some((x) => x[0] === 0 && x[2] === 1 && x[3] === 0.5), "object colour #0000FF80");
  assert.ok(cols.some((x) => x[0] === 1 && x[2] === 0), "triangle colour #FF0000");
  await assert.rejects(M.parse3MF(Z.open(Z.write([{ name: "x.txt", data: new Uint8Array([1]) }]))), /model/);
});

test("wiring: Files strings, help and the two scripts", () => {
  const files = fs.readFileSync(path.join(__dirname, "..", "files", "files.js"), "utf8");
  for (const k of ["m3d.tris", "m3d.reset", "m3d.wire", "m3d.hint", "m3d.hintTouch", "m3d.label", "m3d.big", "m3d.many", "m3d.packed", "m3d.side", "m3d.fail", "m3d.noGL", "m3d.units"])
    assert.strictEqual(files.split('"' + k + '": ').length - 1, 2, k + " EN + EL");
  assert.ok(/import\("\.\/view3d\.js"/.test(files));
  assert.ok(/cleanScript\("model3d\.js"/.test(files));
  const view = fs.readFileSync(path.join(__dirname, "..", "files", "view3d.js"), "utf8");
  assert.ok(view.includes('from "../vendor/three/three.module.min.js"'));
  assert.ok(!/fetch\(|XMLHttpRequest|eval\(|new Function/.test(view + fs.readFileSync(path.join(__dirname, "..", "files", "model3d.js"), "utf8")));
  for (const l of ["en", "el"]) assert.ok(/3D/.test(fs.readFileSync(path.join(__dirname, "..", "files", "help." + l + ".txt"), "utf8")));
});
