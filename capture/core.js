// ============================================================
// orOS Screen Capture — pure helpers (no DOM)
// Loaded by index.html before app.js, and by Node in the tests.
// The app keeps no synced data: screenshots are files in
// /internal/Pictures and recordings in /internal/Videos (synced by
// the disk like any other file), and the options below stay on this
// device in localStorage "oros-capture-prefs":
//   { mode: "shot"|"rec", delay: 0|3|5|10, cursor: bool, edit: bool,
//     sys: bool, mic: bool, montage: bool,
//     res: "auto"|"1080"|"720"|"480", fps: 30|60, q: "low"|"std"|"high" }   (CAPQ-1)
// ============================================================
(function (root) {
  "use strict";

  var DELAYS = [0, 3, 5, 10];
  var MIN_CROP = 8;          // a smaller drag is a click: keep the whole picture
  var FOLDER = "/internal/Pictures/";
  var VIDEOS = "/internal/Videos/";
  // A recording is held in memory until it is saved: stop before the
  // tab runs out of it (and before the browser's storage quota).
  var MAX_BYTES = 1024 * 1024 * 1024;
  // MP4 first (opens everywhere, Montage edits it without converting),
  // then WebM. The first one the browser can write wins.
  var REC_TYPES = [
    "video/mp4;codecs=avc1,mp4a", "video/mp4",
    "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"
  ];

  function prefs(raw) {
    var p = raw && typeof raw === "object" ? raw : {};
    return {
      mode: p.mode === "rec" ? "rec" : "shot",
      delay: DELAYS.indexOf(p.delay) >= 0 ? p.delay : 0,
      cursor: p.cursor !== false,
      edit: p.edit === true,
      sys: p.sys !== false,
      mic: p.mic === true,
      montage: p.montage === true,
      res: RES.indexOf(p.res) >= 0 ? p.res : "auto",
      fps: p.fps === 60 ? 60 : 30,
      q: QUALITY.indexOf(p.q) >= 0 ? p.q : "std"
    };
  }

  // CAPQ-1: recording quality. The picture's height at most (auto = as
  // shared), 30 or 60 frames a second, and a bitrate from a 1080p 30 fps
  // Standard of 6 Mbit/s: Low half, High 1.6 times, 60 fps 1.5 times,
  // 720p 0.45, 480p 0.22. The sound adds 128 kbit/s.
  var RES = ["auto", "1080", "720", "480"];
  var QUALITY = ["low", "std", "high"];
  var BASE_BPS = 6000000, AUDIO_BPS = 128000;
  function videoBps(p) {
    var q = p.q === "low" ? 0.5 : p.q === "high" ? 1.6 : 1;
    var r = p.res === "720" ? 0.45 : p.res === "480" ? 0.22 : 1;
    var f = p.fps === 60 ? 1.5 : 1;
    return Math.round(BASE_BPS * q * r * f / 1000) * 1000;
  }
  // About how many MB a minute of recording takes (whole MB, at least 1).
  function mbPerMin(p, sound) {
    var bps = videoBps(p) + (sound ? AUDIO_BPS : 0);
    return Math.max(1, Math.round(bps * 60 / 8 / 1000000));
  }
  // getDisplayMedia's video constraints for a recording.
  function recVideo(p) {
    var v = { cursor: p.cursor ? "always" : "never", frameRate: { ideal: p.fps, max: p.fps } };
    if (p.res !== "auto") v.height = { max: Number(p.res) };
    return v;
  }

  function pad(n) { return (n < 10 ? "0" : "") + n; }

  // "Screenshot 2026-10-18 10-30-05.png": sorts by time in Files, and
  // has no ":" (not allowed in file names on Windows).
  function fileName(label, d, ext) {
    var base = String(label || "Screenshot").replace(/[\\/:*?"<>|]+/g, " ").trim() || "Screenshot";
    return base + " " + d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) +
      " " + pad(d.getHours()) + "-" + pad(d.getMinutes()) + "-" + pad(d.getSeconds()) + "." + (ext || "png");
  }

  // The n-th free path for a name: 1 → "a.png", 2 → "a (2).png".
  function pathFor(name, n, folder) {
    var dir = folder || FOLDER;
    if (!(n > 1)) return dir + name;
    var dot = name.lastIndexOf(".");
    return dir + (dot > 0 ? name.slice(0, dot) + " (" + n + ")" + name.slice(dot) : name + " (" + n + ")");
  }

  // The recorder format: the first of REC_TYPES the browser supports
  // ("" lets the browser pick), null with no MediaRecorder at all.
  function recType(supported) {
    if (typeof supported !== "function") return null;
    for (var i = 0; i < REC_TYPES.length; i++) if (supported(REC_TYPES[i])) return REC_TYPES[i];
    return "";
  }
  function recExt(type) { return /mp4/.test(type || "") ? "mp4" : "webm"; }

  // 75000 → "1:15", 3725000 → "1:02:05".
  function clock(ms) {
    var s = Math.max(0, Math.floor((ms || 0) / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    s = s % 60;
    return (h ? h + ":" + pad(m) : String(m)) + ":" + pad(s);
  }
  // Bytes → "0.4 MB", "12 MB", "1.2 GB".
  function size(b) {
    var mb = (b || 0) / 1048576;
    if (mb >= 1024) return (mb / 1024).toFixed(1) + " GB";
    return (mb < 10 ? mb.toFixed(1) : String(Math.round(mb))) + " MB";
  }

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  // Two points of a drag on the preview (in screen pixels, preview
  // size bw × bh) → a rectangle in picture pixels (iw × ih), inside
  // the picture. Null when the drag is too small to mean a crop.
  function cropRect(x0, y0, x1, y1, bw, bh, iw, ih) {
    if (!(bw > 0 && bh > 0 && iw > 0 && ih > 0)) return null;
    var sx = iw / bw, sy = ih / bh;
    var l = clamp(Math.min(x0, x1), 0, bw) * sx, r = clamp(Math.max(x0, x1), 0, bw) * sx;
    var t = clamp(Math.min(y0, y1), 0, bh) * sy, b = clamp(Math.max(y0, y1), 0, bh) * sy;
    var x = Math.round(l), y = Math.round(t);
    var w = Math.round(r) - x, h = Math.round(b) - y;
    if (w < MIN_CROP || h < MIN_CROP) return null;
    return { x: x, y: y, w: w, h: h };
  }

  // The same rectangle as percentages of the picture, for the
  // overlay drawn on top of the preview.
  function rectStyle(r, iw, ih) {
    if (!r || !(iw > 0 && ih > 0)) return null;
    return { left: r.x / iw * 100, top: r.y / ih * 100, width: r.w / iw * 100, height: r.h / ih * 100 };
  }

  // ---------- Marks (QS-MARK-1, Soffitta wave 2 tool 3, Chris 2026-12-20) ----------
  // Arrow, box and blur (pixelate) drawn on the picture before Save or
  // Copy. A mark is { k, x0, y0, x1, y1 } in picture pixels.
  // Text and numbered steps (CAP-TEXT, Soffitta round 2, Chris 2026-12-25)
  // are placed with a click: { k: "text", x0, y0, s } and
  // { k: "step", x0, y0, n }. They are drawn on the picture only.
  var MARK_KINDS = ["arrow", "box", "blur", "text", "step"];
  var POINT_KINDS = ["text", "step"];
  var MARK_MAX = 50;
  var TEXT_MAX = 80;
  // A label as it may be drawn: one line, no control characters.
  function markText(s) {
    return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")
      .replace(/\s+/g, " ").trim().slice(0, TEXT_MAX).trim();
  }
  // The number the next step gets: one more than the highest step so
  // far, so undoing the last step gives its number back.
  function nextStep(marks) {
    var n = 0;
    (marks || []).forEach(function (m) { if (m && m.k === "step" && m.n > n) n = m.n; });
    return n + 1;
  }
  // A click → a text or step mark (null for an empty label).
  function pointMark(k, p, v) {
    if (POINT_KINDS.indexOf(k) < 0 || !p) return null;
    if (k === "step") {
      var n = Math.floor(Number(v));
      return n >= 1 && n <= MARK_MAX ? { k: k, x0: p.x, y0: p.y, n: n } : null;
    }
    var s = markText(v);
    return s ? { k: k, x0: p.x, y0: p.y, s: s } : null;
  }
  // Letter height for labels and steps, after the picture's size.
  function textSize(iw, ih) { return Math.max(16, Math.round(Math.min(iw, ih) / 20)); }
  // A point of the preview (screen pixels, bw × bh) → picture pixels,
  // inside the picture.
  function toImage(x, y, bw, bh, iw, ih) {
    if (!(bw > 0 && bh > 0 && iw > 0 && ih > 0)) return null;
    return { x: Math.round(clamp(x, 0, bw) * iw / bw), y: Math.round(clamp(y, 0, bh) * ih / bh) };
  }
  // A finished drag → a mark, or null when it is too small to mean one.
  function mark(k, a, b, iw, ih) {
    if (MARK_KINDS.indexOf(k) < 0 || POINT_KINDS.indexOf(k) >= 0 || !a || !b) return null;
    var min = Math.max(6, Math.round(Math.min(iw, ih) / 100));
    if (k === "arrow") {
      if (Math.hypot(b.x - a.x, b.y - a.y) < min) return null;
      return { k: k, x0: a.x, y0: a.y, x1: b.x, y1: b.y };
    }
    var x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
    if (x1 - x0 < min || y1 - y0 < min) return null;
    return { k: k, x0: x0, y0: y0, x1: x1, y1: y1 };
  }
  // Line width and pixel block size follow the picture's size, so a
  // 4K screen and a small window look alike.
  function markWidth(iw, ih) { return Math.max(3, Math.round(Math.min(iw, ih) / 180)); }
  function blurBlock(iw, ih) { return Math.max(8, Math.round(Math.min(iw, ih) / 60)); }
  // The arrow head: two points back from the tip, at ±28°.
  function arrowHead(m, w) {
    var ang = Math.atan2(m.y1 - m.y0, m.x1 - m.x0);
    var len = Math.min(Math.max(w * 5, 14), Math.hypot(m.x1 - m.x0, m.y1 - m.y0) * 0.6);
    var a1 = ang + Math.PI - 0.49, a2 = ang + Math.PI + 0.49;
    return [
      { x: Math.round(m.x1 + Math.cos(a1) * len), y: Math.round(m.y1 + Math.sin(a1) * len) },
      { x: Math.round(m.x1 + Math.cos(a2) * len), y: Math.round(m.y1 + Math.sin(a2) * len) }
    ];
  }

  var API = {
    RES: RES, QUALITY: QUALITY, AUDIO_BPS: AUDIO_BPS, videoBps: videoBps, mbPerMin: mbPerMin, recVideo: recVideo,
    DELAYS: DELAYS, MIN_CROP: MIN_CROP, FOLDER: FOLDER, VIDEOS: VIDEOS, MAX_BYTES: MAX_BYTES, REC_TYPES: REC_TYPES,
    prefs: prefs, fileName: fileName, pathFor: pathFor, cropRect: cropRect, rectStyle: rectStyle,
    recType: recType, recExt: recExt, clock: clock, size: size,
    MARK_KINDS: MARK_KINDS, POINT_KINDS: POINT_KINDS, MARK_MAX: MARK_MAX, TEXT_MAX: TEXT_MAX,
    markText: markText, nextStep: nextStep, pointMark: pointMark, textSize: textSize, toImage: toImage, mark: mark, markWidth: markWidth, blurBlock: blurBlock, arrowHead: arrowHead
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  if (root) root.CaptureCore = API;
})(typeof window !== "undefined" ? window : globalThis);
