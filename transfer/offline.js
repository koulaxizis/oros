// ============================================================
// orOS Transfer — offline.js (OFF-1, ΑΥΤ-7 wave 4): no internet.
// The two devices meet by QR code instead of the relay room: the
// sender shows "OROST1.<code>.<sealed offer>", the receiver scans it
// and shows "OROST2.<sealed answer>", the sender scans that, and the
// files go over the direct link (engine.js offline mode). Same Wi-Fi
// or one device's hotspot; no internet at all is needed.
//   offerText(code, sig) / answerText(sig) → the QR's text
//   parse(text) → { kind: "offer", code, sig } | { kind: "answer", sig } | null
//   scan(video, onText) → Promise<stop()> (camera: BarcodeDetector,
//     else jsQR from ../vendor/jsqr, loaded on first use); rejects
//     "nocamera" when there is none or it was refused.
// UMD: window.OrosTransferOffline / module.exports (pure parts).
// ============================================================
(function (root) {
  "use strict";

  var CORE = root.OrosTransferCore || (typeof require === "function" ? require("./core.js") : null);
  var MAX = 8000;
  var SIG_RE = /^[A-Za-z0-9+/=_-]{40,8000}$/;

  function offerText(code, sig) { return "OROST1." + code + "." + sig; }
  function answerText(sig) { return "OROST2." + sig; }
  function parse(text) {
    var s = String(text == null ? "" : text).replace(/\s+/g, "");
    if (s.length > MAX + 40) return null;
    var m = /^OROST1\.([0-9A-Z]{12})\.(.+)$/.exec(s);
    if (m && CORE && CORE.normCode(m[1]) === m[1] && SIG_RE.test(m[2])) return { kind: "offer", code: m[1], sig: m[2] };
    m = /^OROST2\.(.+)$/.exec(s);
    if (m && SIG_RE.test(m[1])) return { kind: "answer", sig: m[1] };
    return null;
  }

  var jsqrLoad = null;
  function jsqr() {
    if (typeof root.jsQR === "function") return Promise.resolve(root.jsQR);
    if (!jsqrLoad) {
      jsqrLoad = new Promise(function (res, rej) {
        var s = root.document.createElement("script");
        s.src = "../vendor/jsqr/jsQR.js";
        s.onload = function () { typeof root.jsQR === "function" ? res(root.jsQR) : rej(new Error("nojsqr")); };
        s.onerror = function () { jsqrLoad = null; rej(new Error("nojsqr")); };
        root.document.head.appendChild(s);
      });
    }
    return jsqrLoad;
  }
  function detector() {
    if (typeof root.BarcodeDetector !== "function") return Promise.resolve(null);
    var d;
    try { d = new root.BarcodeDetector({ formats: ["qr_code"] }); } catch (e) { return Promise.resolve(null); }
    return Promise.resolve(d);
  }
  // Reads QR codes from the camera into `video` until stop(); onText gets each new text.
  function scan(video, onText) {
    var md = root.navigator && root.navigator.mediaDevices;
    if (!md || typeof md.getUserMedia !== "function") return Promise.reject(new Error("nocamera"));
    var stream = null, stopped = false, timer = 0, last = "";
    function stop() {
      stopped = true;
      clearTimeout(timer);
      if (stream) stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
      try { video.srcObject = null; } catch (e) {}
    }
    return md.getUserMedia({ video: { facingMode: "environment" }, audio: false }).then(function (s) {
      stream = s;
      if (stopped) { stop(); return stop; }
      video.srcObject = s;
      video.setAttribute("playsinline", "");
      video.muted = true;
      var p = video.play();
      if (p && p.catch) p.catch(function () {});
      return detector().then(function (det) {
        var canvas = root.document.createElement("canvas"), cx = canvas.getContext("2d", { willReadFrequently: true });
        function found(t) { if (t && t !== last) { last = t; try { onText(t); } catch (e) {} } }
        function tick() {
          if (stopped) return;
          var w = video.videoWidth, h = video.videoHeight;
          var go;
          if (!w || !h) go = Promise.resolve();
          else if (det) go = det.detect(video).then(function (r) { if (r && r[0]) found(r[0].rawValue); }, function () {});
          else go = jsqr().then(function (J) {
            var k = Math.min(1, 960 / Math.max(w, h));
            canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
            cx.drawImage(video, 0, 0, canvas.width, canvas.height);
            var px = cx.getImageData(0, 0, canvas.width, canvas.height);
            var r = J(px.data, px.width, px.height, { inversionAttempts: "dontInvert" });
            if (r) found(r.data);
          });
          go.catch(function () {}).then(function () { if (!stopped) timer = setTimeout(tick, 180); });
        }
        tick();
        return stop;
      });
    }, function () { throw new Error("nocamera"); });
  }

  var api = { offerText: offerText, answerText: answerText, parse: parse, scan: scan, MAX: MAX };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OrosTransferOffline = api;
})(typeof window !== "undefined" ? window : globalThis);
