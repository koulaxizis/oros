// ============================================================
// orOS Files — view3d.js: the 3D model view of the Preview (3D-1).
// Draws a model from model3d.js with the vendored three.js (MIT);
// loaded with import() only when a 3D file is opened.
//   view(host, model, opt) → { reset(), wire(on), destroy() }
//   opt.label: the canvas's accessible name. Drag turns, wheel or pinch zooms, Shift+drag or two
//   fingers move, double click (and reset()) frames the whole model;
//   arrow keys turn, + and - zoom.
// ============================================================
import * as THREE from "../vendor/three/three.module.min.js";

export function view(host, model, opt) {
  opt = opt || {};
  var w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
  var renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(w, h);
  renderer.domElement.className = "v3d-canvas";
  renderer.domElement.tabIndex = 0;
  if (opt.label) renderer.domElement.setAttribute("aria-label", opt.label);
  host.appendChild(renderer.domElement);

  var scene = new THREE.Scene();
  var root = new THREE.Group();
  if (model.up === "z") root.rotation.x = -Math.PI / 2;          // STL, 3MF: Z up → three's Y up
  scene.add(root);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.4));
  var sun = new THREE.DirectionalLight(0xffffff, 1.6);
  scene.add(sun);
  var mats = [], meshes = [];
  model.parts.forEach(function (p) {
    var g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p.pos, 3));
    g.computeVertexNormals();
    var c = p.color || [0.72, 0.74, 0.78, 1];
    var m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(c[0], c[1], c[2]), roughness: 0.6, metalness: 0.05,
      side: THREE.DoubleSide, transparent: c[3] < 1, opacity: c[3]
    });
    var mesh = new THREE.Mesh(g, m);
    mats.push(m); meshes.push(mesh);
    root.add(mesh);
  });
  // centre on the floor: the box in three's space after the up turn
  root.updateMatrixWorld(true);
  var box = new THREE.Box3().setFromObject(root);
  var centre = box.getCenter(new THREE.Vector3()), dims = box.getSize(new THREE.Vector3());
  root.position.set(-centre.x, -box.min.y, -centre.z);
  var radius = Math.max(1e-6, dims.length() / 2);
  var grid = new THREE.GridHelper(radius * 4, 20, 0x888888, 0x555555);
  grid.material.transparent = true; grid.material.opacity = 0.35;
  scene.add(grid);

  var camera = new THREE.PerspectiveCamera(40, w / h, radius / 100, radius * 100);
  var target = new THREE.Vector3(0, dims.y / 2, 0);
  var az = 0.7, el = 0.45, dist = 1;
  function fitDist() { return radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.15 / Math.min(1, camera.aspect); }
  function place() {
    el = Math.max(-1.5, Math.min(1.5, el));
    dist = Math.max(radius * 0.05, Math.min(radius * 40, dist));
    camera.position.set(
      target.x + dist * Math.cos(el) * Math.sin(az),
      target.y + dist * Math.sin(el),
      target.z + dist * Math.cos(el) * Math.cos(az));
    camera.lookAt(target);
    sun.position.copy(camera.position).add(new THREE.Vector3(radius, radius * 2, 0));
    draw();
  }
  var raf = 0;
  function draw() {
    if (raf) return;
    raf = requestAnimationFrame(function () { raf = 0; renderer.render(scene, camera); });
  }
  function reset() { az = 0.7; el = 0.45; target.set(0, dims.y / 2, 0); dist = fitDist(); place(); }

  // pointer: one finger / mouse turns (Shift or right button moves), two fingers zoom and move
  var cv = renderer.domElement, pts = new Map(), last = null;
  function pan(dx, dy) {
    var s = dist * 0.0018;
    var right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1);
    target.addScaledVector(right, -dx * s).addScaledVector(up, dy * s);
  }
  function two() {
    var a = Array.from(pts.values());
    return { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2, d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) };
  }
  cv.addEventListener("pointerdown", function (e) {
    cv.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY, move: e.shiftKey || e.button === 2 });
    last = pts.size === 2 ? two() : null;
  });
  cv.addEventListener("pointermove", function (e) {
    var p = pts.get(e.pointerId);
    if (!p) return;
    var dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 2) {
      var n = two();
      if (last && n.d > 0) { dist *= last.d / n.d; pan(n.x - last.x, n.y - last.y); }
      last = n;
    } else if (p.move) pan(dx, dy);
    else { az -= dx * 0.008; el += dy * 0.008; }
    place();
  });
  function up(e) { pts.delete(e.pointerId); last = pts.size === 2 ? two() : null; }
  cv.addEventListener("pointerup", up);
  cv.addEventListener("pointercancel", up);
  cv.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  cv.addEventListener("wheel", function (e) {
    e.preventDefault();
    dist *= Math.exp(Math.max(-1, Math.min(1, e.deltaY * 0.0015)));
    place();
  }, { passive: false });
  cv.addEventListener("dblclick", reset);
  cv.addEventListener("keydown", function (e) {
    var k = e.key, used = true;
    if (k === "ArrowLeft") az += 0.12; else if (k === "ArrowRight") az -= 0.12;
    else if (k === "ArrowUp") el += 0.1; else if (k === "ArrowDown") el -= 0.1;
    else if (k === "+" || k === "=") dist /= 1.2; else if (k === "-") dist *= 1.2;
    else if (k === "0" || k === "Home") { reset(); return; }
    else used = false;
    if (used) { e.preventDefault(); place(); }
  });
  var ro = typeof ResizeObserver === "function" ? new ResizeObserver(function () {
    var W = Math.max(1, host.clientWidth), H = Math.max(1, host.clientHeight);
    renderer.setSize(W, H);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    place();
  }) : null;
  if (ro) ro.observe(host);
  reset();

  return {
    reset: reset,
    wire: function (on) { mats.forEach(function (m) { m.wireframe = !!on; }); draw(); },
    destroy: function () {
      if (ro) ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
      meshes.forEach(function (m) { m.geometry.dispose(); });
      mats.forEach(function (m) { m.dispose(); });
      grid.geometry.dispose(); grid.material.dispose();
      renderer.dispose();
      try { renderer.forceContextLoss(); } catch (e) {}
      if (cv.parentNode) cv.parentNode.removeChild(cv);
    }
  };
}
