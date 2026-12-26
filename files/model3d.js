// ============================================================
// orOS Files — model3d.js: read 3D models for the Preview (3D-1,
// ΠΡΦ-7 wave A, 2026-12-23). Own readers, no library: STL (binary and
// ASCII), OBJ, 3MF (the zip through AtelierZip) and glTF 2.0 / GLB
// (geometry and base colours; textures, skins and animation are not
// read). Nothing in a file ever runs, and nothing is fetched: a .gltf
// may name other files only next to it on the same disk.
//
//   kind(name)                 "stl" | "obj" | "3mf" | "glb" | "gltf" | ""
//   parseSTL(bytes, opt)       → model
//   parseOBJ(text, opt)        → model
//   parse3MF(zip, opt)         → Promise<model>  (zip = AtelierZip.open(bytes))
//   gltfNeeds(json)            the outside files a .gltf names (plain
//                              names in its folder; others are refused)
//   parseGLTF(json, bufs, opt) → model  (bufs[i] = Uint8Array of buffer i)
//   parseGLB(bytes, opt)       → model
//   model = { parts: [{ pos: Float32Array (x y z per corner, 3 corners
//             per triangle), color: [r, g, b, a] 0..1 }], tris, min, max,
//             unit: "mm" | "m" | "", up: "z" | "y" }
//   opt.maxTris (default 2,000,000): more throws Error("model-big").
//   A broken file throws Error("model"), a compressed glTF (Draco,
//   meshopt) Error("model-packed").
// UMD: window.OrosModel3D, or module.exports in Node.
// ============================================================
(function (root) {
  "use strict";

  var MAX_TRIS = 2000000;
  var GREY = [0.72, 0.74, 0.78, 1];

  function bad() { return new Error("model"); }
  function big() { return new Error("model-big"); }
  function cap(opt) { return Math.max(1, Math.min(MAX_TRIS * 4, (opt && opt.maxTris) || MAX_TRIS)); }

  function kind(name) {
    var m = /\.([a-z0-9]{1,5})$/i.exec(String(name || ""));
    var x = m ? m[1].toLowerCase() : "";
    return x === "stl" || x === "obj" || x === "3mf" || x === "glb" || x === "gltf" ? x : "";
  }

  // The finished model: bounding box over every part, empty = Error.
  function finish(parts, unit, up) {
    var min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], tris = 0;
    parts = parts.filter(function (p) { return p.pos.length >= 9; });
    parts.forEach(function (p) {
      var a = p.pos;
      for (var i = 0; i < a.length; i += 3) {
        for (var k = 0; k < 3; k++) {
          var v = a[i + k];
          if (!isFinite(v)) { a[i + k] = v = 0; }
          if (v < min[k]) min[k] = v;
          if (v > max[k]) max[k] = v;
        }
      }
      tris += a.length / 9;
    });
    if (!tris) throw bad();
    return { parts: parts, tris: tris, min: min, max: max, unit: unit || "", up: up || "z" };
  }

  // Growing Float32 list (triangles of unknown count).
  function Grow(n) { this.a = new Float32Array(Math.max(9, n || 3 * 9 * 1024)); this.n = 0; }
  Grow.prototype.push3 = function (x, y, z) {
    if (this.n + 3 > this.a.length) { var b = new Float32Array(this.a.length * 2); b.set(this.a); this.a = b; }
    this.a[this.n++] = x; this.a[this.n++] = y; this.a[this.n++] = z;
  };
  Grow.prototype.done = function () { return this.a.slice(0, this.n); };

  // ---------- STL ----------
  function parseSTL(bytes, opt) {
    var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    var max = cap(opt);
    if (b.length >= 84) {
      var dv = new DataView(b.buffer, b.byteOffset, b.byteLength), n = dv.getUint32(80, true);
      if (84 + n * 50 === b.length) {
        if (n > max) throw big();
        var pos = new Float32Array(n * 9);
        for (var i = 0; i < n; i++) {
          var o = 84 + i * 50 + 12;
          for (var k = 0; k < 9; k++) pos[i * 9 + k] = dv.getFloat32(o + k * 4, true);
        }
        return finish([{ pos: pos, color: GREY.slice() }], "", "z");
      }
    }
    // ASCII: "solid … facet normal … outer loop vertex x y z ×3 …"
    var text = "";
    try { text = new TextDecoder("utf-8").decode(b); } catch (e) { throw bad(); }
    if (!/^\s*solid/i.test(text)) throw bad();
    var g = new Grow(), re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/gi, m, c = 0;
    while ((m = re.exec(text))) {
      g.push3(+m[1], +m[2], +m[3]);
      if (++c % 3 === 0 && c / 3 > max) throw big();
    }
    var p = g.done();
    return finish([{ pos: p.slice(0, p.length - (p.length % 9)), color: GREY.slice() }], "", "z");
  }

  // ---------- OBJ ----------
  // v / f (any polygon, fanned), negative indices, "usemtl" groups get
  // the Kd colour of an mtllib the caller passes as opt.mtl (text).
  function parseMTL(text) {
    var out = {}, cur = null;
    String(text || "").split(/\r?\n/).forEach(function (l) {
      var s = l.trim().split(/\s+/);
      if (s[0] === "newmtl") { cur = s.slice(1).join(" "); out[cur] = GREY.slice(); }
      else if (s[0] === "Kd" && cur) out[cur] = [+s[1] || 0, +s[2] || 0, +s[3] || 0, out[cur][3]];
      else if ((s[0] === "d") && cur) out[cur][3] = Math.max(0.05, Math.min(1, +s[1] || 1));
    });
    return out;
  }
  function parseOBJ(text, opt) {
    var max = cap(opt), mats = opt && opt.mtl ? parseMTL(opt.mtl) : {};
    var v = new Grow(), groups = {}, order = [], cur = "", tris = 0;
    function group(name) {
      if (!groups[name]) { groups[name] = new Grow(); order.push(name); }
      return groups[name];
    }
    var lines = String(text || "").split(/\r?\n/);
    for (var li = 0; li < lines.length; li++) {
      var l = lines[li];
      var c0 = l.charCodeAt(0);
      if (c0 !== 118 && c0 !== 102 && c0 !== 117) continue;      // v f u
      var s = l.trim().split(/\s+/);
      if (s[0] === "v") v.push3(+s[1], +s[2], +s[3]);
      else if (s[0] === "usemtl") cur = s.slice(1).join(" ");
      else if (s[0] === "f" && s.length >= 4) {
        var nv = v.n / 3, idx = [];
        for (var k = 1; k < s.length; k++) {
          var n = parseInt(s[k], 10);
          if (!n) { idx = null; break; }
          n = n < 0 ? nv + n : n - 1;
          if (n < 0 || n >= nv) { idx = null; break; }
          idx.push(n);
        }
        if (!idx) continue;
        var g = group(cur), a = v.a;
        for (var t = 1; t + 1 < idx.length; t++) {
          if (++tris > max) throw big();
          [idx[0], idx[t], idx[t + 1]].forEach(function (q) { g.push3(a[q * 3], a[q * 3 + 1], a[q * 3 + 2]); });
        }
      }
    }
    return finish(order.map(function (nm) {
      return { pos: groups[nm].done(), color: (mats[nm] || GREY).slice() };
    }), "", "y");
  }
  function objNeeds(text) {
    var m = /^mtllib\s+(.+)$/m.exec(String(text || ""));
    var n = m ? m[1].trim() : "";
    return safeName(n) ? n : "";
  }

  // ---------- 3MF ----------
  var UNITS = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
  function attrs(tag) {
    var o = {}, re = /([\w:]+)\s*=\s*"([^"]*)"/g, m;
    while ((m = re.exec(tag))) o[m[1]] = m[2];
    return o;
  }
  function mat3mf(s) {                 // "m00 m01 m02 m10 … m32" (row vectors)
    var a = String(s || "").trim().split(/\s+/).map(Number);
    return a.length === 12 && a.every(isFinite) ? a : null;
  }
  function mulMat(a, b) {             // a then b
    if (!a) return b; if (!b) return a;
    var r = [];
    for (var i = 0; i < 4; i++) {
      var row = i < 3 ? [a[i * 3], a[i * 3 + 1], a[i * 3 + 2], 0] : [a[9], a[10], a[11], 1];
      for (var j = 0; j < 3; j++) r.push(row[0] * b[j] + row[1] * b[3 + j] + row[2] * b[6 + j] + row[3] * b[9 + j]);
    }
    return r;
  }
  function hexColor(s) {
    var m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(String(s || "").trim());
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, m[2] ? Math.max(0.05, parseInt(m[2], 16) / 255) : 1];
  }
  function parse3MF(zip, opt) {
    var max = cap(opt);
    if (!zip || typeof zip.bytes !== "function") return Promise.reject(bad());
    var names = (zip.names || []).filter(function (n) { return /\.model$/i.test(n); });
    var main = names.filter(function (n) { return /^\/?3D\/3dmodel\.model$/i.test(n); })[0] || names[0];
    if (!main) return Promise.reject(bad());
    return zip.bytes(main, 512 * 1024 * 1024).then(function (bytes) {
      if (!bytes) throw bad();
      var xml = new TextDecoder("utf-8").decode(bytes);
      var head = /<model\b[^>]*>/i.exec(xml);
      var unit = head ? attrs(head[0]).unit : "";
      var scale = UNITS[unit || "millimeter"] || 1;
      // materials: <basematerials id><base displaycolor/>…  <m:colorgroup id><m:color color/>
      var pal = {};
      xml.replace(/<(?:\w+:)?(basematerials|colorgroup)\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?\1>/gi, function (_, k, at, body) {
        var id = attrs(at).id, list = [];
        body.replace(/<(?:\w+:)?(?:base|color)\b([^>]*)\/?>/gi, function (__, a2) {
          var A = attrs(a2); list.push(hexColor(A.displaycolor || A.color) || GREY.slice());
          return "";
        });
        if (id) pal[id] = list;
        return "";
      });
      // objects: mesh (vertices, triangles) or components
      var objs = {}, tris = 0;
      var reObj = /<object\b([^>]*)>([\s\S]*?)<\/object>/gi, m;
      while ((m = reObj.exec(xml))) {
        var oa = attrs(m[1]), body = m[2], o = { comps: [], mesh: null, color: null };
        if (oa.pid && pal[oa.pid]) o.color = pal[oa.pid][+oa.pindex || 0] || null;
        var mv = /<(?:\w+:)?vertices>([\s\S]*?)<\/(?:\w+:)?vertices>/i.exec(body);
        if (mv) {
          var vs = new Grow(), rv = /<(?:\w+:)?vertex\b([^>]*)\/?>/gi, q;
          while ((q = rv.exec(mv[1]))) { var A = attrs(q[1]); vs.push3(+A.x, +A.y, +A.z); }
          var ts = [], rt = /<(?:\w+:)?triangle\b([^>]*)\/?>/gi;
          while ((q = rt.exec(body))) {
            var T = attrs(q[1]);
            ts.push([+T.v1, +T.v2, +T.v3, T.pid ? (pal[T.pid] || [])[+(T.p1 || 0)] || null : null]);
            if (++tris > max) throw big();
          }
          o.mesh = { v: vs.done(), t: ts };
        }
        body.replace(/<(?:\w+:)?component\b([^>]*)\/?>/gi, function (_, a3) {
          var C = attrs(a3); o.comps.push({ id: C.objectid, tf: mat3mf(C.transform) });
          return "";
        });
        if (oa.id) objs[oa.id] = o;
      }
      var builds = [], rb = /<(?:\w+:)?item\b([^>]*)\/?>/gi;
      while ((m = rb.exec(xml))) { var B = attrs(m[1]); builds.push({ id: B.objectid, tf: mat3mf(B.transform) }); }
      if (!builds.length) Object.keys(objs).forEach(function (id) { builds.push({ id: id, tf: null }); });
      var byColor = {}, keys = [], total = 0;
      function out(color) {
        var c = color || GREY, key = c.join(",");
        if (!byColor[key]) { byColor[key] = { g: new Grow(), color: c.slice() }; keys.push(key); }
        return byColor[key].g;
      }
      function emit(id, tf, inherit, depth) {
        var o = objs[id];
        if (!o || depth > 16) return;
        var col = o.color || inherit;
        if (o.mesh) {
          var v = o.mesh.v, nv = v.length / 3;
          o.mesh.t.forEach(function (t) {
            if (!(t[0] >= 0 && t[0] < nv && t[1] >= 0 && t[1] < nv && t[2] >= 0 && t[2] < nv)) return;
            if (++total > max) throw big();
            var g = out(t[3] || col);
            for (var k = 0; k < 3; k++) {
              var i = t[k] * 3, x = v[i], y = v[i + 1], z = v[i + 2];
              if (tf) { var X = x * tf[0] + y * tf[3] + z * tf[6] + tf[9], Y = x * tf[1] + y * tf[4] + z * tf[7] + tf[10], Z = x * tf[2] + y * tf[5] + z * tf[8] + tf[11]; x = X; y = Y; z = Z; }
              g.push3(x * scale, y * scale, z * scale);
            }
          });
        }
        o.comps.forEach(function (c) { emit(c.id, mulMat(c.tf, tf), col, depth + 1); });
      }
      builds.forEach(function (b) { emit(b.id, b.tf, null, 0); });
      return finish(keys.map(function (k) { return { pos: byColor[k].g.done(), color: byColor[k].color }; }), "mm", "z");
    });
  }

  // ---------- glTF 2.0 ----------
  function safeName(n) {
    return typeof n === "string" && n.length > 0 && n.length < 200 && !/[\\/:]/.test(n) && n !== "." && n !== ".." && !/^data:/i.test(n);
  }
  function b64(s) {
    if (typeof atob === "function") {
      var bin = atob(s), u = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return u;
    }
    return new Uint8Array(Buffer.from(s, "base64"));
  }
  // The buffers of a .gltf: [{ i, data } | { i, name }]; anything else
  // (http:, a path into another folder) is left out and counts as missing.
  function gltfNeeds(json) {
    var out = [];
    ((json && json.buffers) || []).forEach(function (b, i) {
      var u = b && b.uri;
      if (typeof u !== "string") return;
      var m = /^data:[^,]*;base64,(.*)$/i.exec(u);
      if (m) { out.push({ i: i, data: b64(m[1]) }); return; }
      try { u = decodeURIComponent(u); } catch (e) {}
      if (safeName(u)) out.push({ i: i, name: u });
    });
    return out;
  }
  var COMP = { 5120: [Int8Array, 1], 5121: [Uint8Array, 1], 5122: [Int16Array, 2], 5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4] };
  var NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  function accessor(json, bufs, i) {
    var a = json.accessors && json.accessors[i];
    if (!a || a.sparse) throw bad();
    var ct = COMP[a.componentType], nc = NCOMP[a.type], count = a.count | 0;
    if (!ct || !nc || count < 0) throw bad();
    var out = new Float64Array(count * nc);
    if (a.bufferView == null) return { v: out, n: nc };
    var bv = json.bufferViews && json.bufferViews[a.bufferView];
    var buf = bv && bufs[bv.buffer];
    if (!buf) throw bad();
    var size = ct[1], stride = bv.byteStride || size * nc, base = (bv.byteOffset || 0) + (a.byteOffset || 0);
    if (base + stride * Math.max(0, count - 1) + size * nc > buf.length || base + stride * Math.max(0, count - 1) + size * nc > (bv.byteOffset || 0) + bv.byteLength) throw bad();
    var dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    var get = { 5120: dv.getInt8, 5121: dv.getUint8, 5122: dv.getInt16, 5123: dv.getUint16, 5125: dv.getUint32, 5126: dv.getFloat32 }[a.componentType];
    var norm = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType] : 0;
    for (var e = 0; e < count; e++) for (var k = 0; k < nc; k++) {
      var x = get.call(dv, base + e * stride + k * size, true);
      out[e * nc + k] = norm ? Math.max(-1, x / norm) : x;
    }
    return { v: out, n: nc };
  }
  function nodeMatrix(n) {
    if (Array.isArray(n.matrix) && n.matrix.length === 16) return n.matrix.map(Number);
    var t = n.translation || [0, 0, 0], r = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1];
    var x = r[0], y = r[1], z = r[2], w = r[3];
    return [
      (1 - 2 * (y * y + z * z)) * s[0], (2 * (x * y + z * w)) * s[0], (2 * (x * z - y * w)) * s[0], 0,
      (2 * (x * y - z * w)) * s[1], (1 - 2 * (x * x + z * z)) * s[1], (2 * (y * z + x * w)) * s[1], 0,
      (2 * (x * z + y * w)) * s[2], (2 * (y * z - x * w)) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
      t[0], t[1], t[2], 1
    ];
  }
  function mul4(a, b) {                // column-major a × b
    var r = new Array(16);
    for (var c = 0; c < 4; c++) for (var rr = 0; rr < 4; rr++) {
      var s = 0;
      for (var k = 0; k < 4; k++) s += a[k * 4 + rr] * b[c * 4 + k];
      r[c * 4 + rr] = s;
    }
    return r;
  }
  function parseGLTF(json, bufs, opt) {
    var max = cap(opt);
    if (!json || typeof json !== "object" || !json.asset || String(json.asset.version || "").charAt(0) !== "2") throw bad();
    if ((json.extensionsRequired || []).some(function (e) { return /draco|meshopt|quantization/i.test(e); })) throw new Error("model-packed");
    var mats = (json.materials || []).map(function (m) {
      var f = m && m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorFactor;
      return Array.isArray(f) && f.length === 4 ? f.map(function (x) { return Math.max(0, Math.min(1, +x || 0)); }) : GREY.slice();
    });
    var byMat = {}, order = [], total = 0;
    function out(mi, col) {
      var key = mi == null ? (col ? "c" + col.join(",") : "-") : String(mi);
      if (!byMat[key]) { byMat[key] = { g: new Grow(), color: (col || mats[mi] || GREY).slice() }; order.push(key); }
      return byMat[key].g;
    }
    function drawMesh(mi, M) {
      var mesh = json.meshes && json.meshes[mi];
      if (!mesh) return;
      (mesh.primitives || []).forEach(function (p) {
        var mode = p.mode == null ? 4 : p.mode;
        if ((mode !== 4 && mode !== 5 && mode !== 6) || !p.attributes || p.attributes.POSITION == null) return;
        var P = accessor(json, bufs, p.attributes.POSITION);
        if (P.n !== 3) return;
        var nv = P.v.length / 3, idx;
        if (p.indices != null) idx = accessor(json, bufs, p.indices).v;
        else { idx = new Float64Array(nv); for (var i = 0; i < nv; i++) idx[i] = i; }
        var list = [];
        if (mode === 4) for (var a = 0; a + 2 < idx.length; a += 3) list.push(idx[a], idx[a + 1], idx[a + 2]);
        else if (mode === 5) for (var s = 0; s + 2 < idx.length; s++) list.push(idx[s], idx[s + (s & 1 ? 2 : 1)], idx[s + (s & 1 ? 1 : 2)]);
        else for (var f = 1; f + 1 < idx.length; f++) list.push(idx[0], idx[f], idx[f + 1]);
        var col = null;                  // vertex colours: the first one stands for the part
        if (p.material == null && p.attributes.COLOR_0 != null) {
          var C = accessor(json, bufs, p.attributes.COLOR_0);
          if (C.v.length >= 3) col = [C.v[0], C.v[1], C.v[2], C.n === 4 ? C.v[3] : 1].map(function (x) { return Math.max(0, Math.min(1, x)); });
        }
        var g = out(p.material, col);
        for (var q = 0; q < list.length; q += 3) {
          if (++total > max) throw big();
          for (var k = 0; k < 3; k++) {
            var vi = list[q + k];
            if (!(vi >= 0 && vi < nv)) vi = 0;
            var x = P.v[vi * 3], y = P.v[vi * 3 + 1], z = P.v[vi * 3 + 2];
            g.push3(M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]);
          }
        }
      });
    }
    var seen = 0;
    function walk(ni, parent, depth) {
      var n = json.nodes && json.nodes[ni];
      if (!n || depth > 64 || ++seen > 100000) return;
      var M = mul4(parent, nodeMatrix(n));
      if (n.mesh != null) drawMesh(n.mesh, M);
      (n.children || []).forEach(function (c) { walk(c, M, depth + 1); });
    }
    var I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    var sc = json.scenes && json.scenes[json.scene || 0];
    if (sc && sc.nodes) sc.nodes.forEach(function (ni) { walk(ni, I, 0); });
    else if (json.nodes) {
      var child = {};
      json.nodes.forEach(function (n) { (n.children || []).forEach(function (c) { child[c] = 1; }); });
      json.nodes.forEach(function (n, i) { if (!child[i]) walk(i, I, 0); });
    } else (json.meshes || []).forEach(function (m, i) { drawMesh(i, I); });
    return finish(order.map(function (k) { return { pos: byMat[k].g.done(), color: byMat[k].color }; }), "m", "y");
  }
  function parseGLB(bytes, opt) {
    var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b.length < 20) throw bad();
    var dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (dv.getUint32(0, true) !== 0x46546c67 || dv.getUint32(4, true) !== 2) throw bad();
    var len = Math.min(b.length, dv.getUint32(8, true)), o = 12, json = null, bin = null;
    while (o + 8 <= len) {
      var cl = dv.getUint32(o, true), ct = dv.getUint32(o + 4, true);
      if (o + 8 + cl > len) throw bad();
      var chunk = b.subarray(o + 8, o + 8 + cl);
      if (ct === 0x4e4f534a && !json) { try { json = JSON.parse(new TextDecoder("utf-8").decode(chunk)); } catch (e) { throw bad(); } }
      else if (ct === 0x004e4942 && !bin) bin = chunk;
      o += 8 + cl + ((4 - cl % 4) % 4);
    }
    if (!json) throw bad();
    var bufs = [];
    (json.buffers || []).forEach(function (bf, i) { if (i === 0 && bin && !bf.uri) bufs[0] = bin; });
    gltfNeeds(json).forEach(function (n) { if (n.data) bufs[n.i] = n.data; });
    return parseGLTF(json, bufs, opt);
  }

  // Size along each axis, "12.5 × 8 × 3 mm" style numbers.
  function size(model) {
    return [0, 1, 2].map(function (k) { return model.max[k] - model.min[k]; });
  }

  var api = {
    kind: kind, parseSTL: parseSTL, parseOBJ: parseOBJ, objNeeds: objNeeds, parseMTL: parseMTL,
    parse3MF: parse3MF, gltfNeeds: gltfNeeds, parseGLTF: parseGLTF, parseGLB: parseGLB,
    size: size, MAX_TRIS: MAX_TRIS
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OrosModel3D = api;
})(typeof self !== "undefined" ? self : this);
