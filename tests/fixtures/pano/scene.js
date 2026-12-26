// Synthetic rotation-only views of a textured sphere (for the panorama tests).
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
function world(seed) {
  const r = rng(seed), rects = [];
  for (let i = 0; i < 900; i++) {
    const lon = (r() * 2 - 1) * 1.6, lat = (r() * 2 - 1) * 0.6, w = 0.01 + r() * 0.08, h = 0.01 + r() * 0.08;
    rects.push([lon, lat, lon + w, lat + h, r() * 255, r() * 255, r() * 255, r() < 0.3]);
  }
  const GB = 0.1, grid = new Map();
  rects.forEach((q, i) => {
    for (let gx = Math.floor(q[0] / GB); gx <= Math.floor(q[2] / GB); gx++) for (let gy = Math.floor(q[1] / GB); gy <= Math.floor(q[3] / GB); gy++) {
      const k = gx + "," + gy; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i);
    }
  });
  return function (lon, lat, out) {
    const cell = grid.get(Math.floor(lon / GB) + "," + Math.floor(lat / GB)) || [];
    let R = 120 + 40 * Math.sin(lon * 7.3 + lat * 3.1), G = 110 + 40 * Math.sin(lat * 9.7 - lon * 2.3), B = 100 + 40 * Math.cos(lon * 5.1 + lat * 6.7);
    for (let c = 0; c < cell.length; c++) {
      const q = rects[cell[c]];
      if (lon >= q[0] && lon < q[2] && lat >= q[1] && lat < q[3]) {
        if (q[7]) { const cx = (q[0] + q[2]) / 2, cy = (q[1] + q[3]) / 2, rr = (q[2] - q[0]) / 2; if ((lon - cx) ** 2 + (lat - cy) ** 2 > rr * rr) continue; }
        R = q[4]; G = q[5]; B = q[6];
      }
    }
    out[0] = R; out[1] = G; out[2] = B;
  };
}
function rot(yaw, pitch, roll) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  const Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy], Rx = [1, 0, 0, 0, cp, -sp, 0, sp, cp], Rz = [cr, -sr, 0, sr, cr, 0, 0, 0, 1];
  const m = (A, B) => { const C = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C.push(A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]); return C; };
  return m(Ry, m(Rx, Rz));
}
// 2 × 2 supersampled view
function view(tex, w, h, f, yaw, pitch, roll, gain) {
  const R = rot(yaw, pitch || 0, roll || 0), data = new Uint8ClampedArray(w * h * 4), c = [0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sr = 0, sg = 0, sb = 0;
    for (let k = 0; k < 4; k++) {
      const X = x + (k & 1) * 0.5 - 0.25 - (w - 1) / 2, Y = y + (k >> 1) * 0.5 - 0.25 - (h - 1) / 2;
      const dx = R[0] * X + R[1] * Y + R[2] * f, dy = R[3] * X + R[4] * Y + R[5] * f, dz = R[6] * X + R[7] * Y + R[8] * f;
      tex(Math.atan2(dx, dz), Math.atan2(dy, Math.hypot(dx, dz)), c); sr += c[0]; sg += c[1]; sb += c[2];
    }
    const o = (y * w + x) * 4, g = gain || 1;
    data[o] = sr / 4 * g; data[o + 1] = sg / 4 * g; data[o + 2] = sb / 4 * g; data[o + 3] = 255;
  }
  return { w, h, data };
}
module.exports = { world, view, rot };
