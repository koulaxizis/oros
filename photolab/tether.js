// ============================================================
// orOS Photo Lab — File › Take from camera… (TETHER-1, v1.0.0)
// A camera on a USB cable, through orOS Bridge 0.19+ (libgphoto2 on
// Linux and orOS USB; Windows not yet). The bridge listens on
// ws://127.0.0.1:47621 only and pairs with its own 6-digit code; the
// token is the one Studio and Scan PDF keep (same key), so a browser
// paired once is paired for all three. The photo comes back as ORC1
// frames and opens as a new picture; the bridge also keeps a copy in
// Downloads/orOS Tether, and nothing is deleted from the camera.
// Nothing is synced and nothing leaves this computer.
//
// Pure parts (Node tests): cleanCameras, cleanSettings, assembler,
// errKey. Browser part: PL.tetherUI.open() (loaded on first use).
// UMD: PhotoLab.tether, or module.exports in Node.
// ============================================================
(function (root) {
  "use strict";

  var PORT = 47621, KEY = "oros-studio-bridge", MAX_BYTES = 400 * 1024 * 1024;
  var KEYS = ["iso", "aperture", "shutter"], CODES = ["claimed", "busy", "gone", "unsupported", "nogphoto2", "windows"];

  function str(v, n) { return typeof v === "string" ? v.slice(0, n) : ""; }

  function cleanCameras(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    list.slice(0, 32).forEach(function (c) {
      if (!c || typeof c.id !== "string" || !c.id || c.id.length > 300) return;
      out.push({ id: c.id, model: str(c.model, 128) || c.id.slice(0, 128), port: str(c.port, 128) });
    });
    return out;
  }
  // key → { value, choices, readonly } for the three settings only
  function cleanSettings(list) {
    var out = {};
    (Array.isArray(list) ? list : []).forEach(function (s) {
      if (!s || KEYS.indexOf(s.key) < 0 || out[s.key]) return;
      var ch = (Array.isArray(s.choices) ? s.choices : []).filter(function (c) { return typeof c === "string" && c && c.length <= 64; }).slice(0, 400);
      out[s.key] = { value: str(s.value, 64), choices: ch, readonly: !!s.readonly || !ch.length };
    });
    return out;
  }
  // "ORC1" | u32 shot | u32 offset | u32 total | bytes → one file per shot
  function assembler() {
    var shots = {};
    return {
      add: function (buf) {
        if (!buf || buf.byteLength < 16) return false;
        var u8 = new Uint8Array(buf);
        if (u8[0] !== 79 || u8[1] !== 82 || u8[2] !== 67 || u8[3] !== 49) return false;
        var dv = new DataView(buf), shot = dv.getUint32(4, true), off = dv.getUint32(8, true), total = dv.getUint32(12, true);
        if (!total || total > MAX_BYTES || off + (u8.length - 16) > total) return false;
        var s = shots[shot] || (shots[shot] = { data: new Uint8Array(total), got: 0, total: total });
        if (s.total !== total) return false;
        s.data.set(u8.subarray(16), off);
        s.got += u8.length - 16;
        return true;
      },
      // the whole file once every byte came, else null
      take: function (shot, size) {
        var s = shots[shot];
        delete shots[shot];
        if (!s || s.got !== s.total || s.total !== size) return null;
        return s.data;
      },
      drop: function (shot) { delete shots[shot]; }
    };
  }
  function errKey(code) { return "tt.e." + (CODES.indexOf(code) >= 0 ? code : "other"); }

  var API = { PORT: PORT, KEY: KEY, KEYS: KEYS, cleanCameras: cleanCameras, cleanSettings: cleanSettings, assembler: assembler, errKey: errKey };
  if (typeof module !== "undefined" && module.exports) { module.exports = API; return; }
  root.PhotoLab = root.PhotoLab || {};
  root.PhotoLab.tether = API;

  // ---------- the bridge and the dialog (browser) ----------
  var PL = root.PL;
  if (!PL) return;
  var t = PL.t;

  function client() {
    var ws = null, next = 1, waits = {}, hello = null, authed = false, listeners = [], asm = assembler();
    function token() { try { return localStorage.getItem(KEY) || ""; } catch (e) { return ""; } }
    function keep(v) { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch (e) {} }
    function fail(m) { var e = new Error(m); e.code = m; return e; }
    function cmd(o, ms) {
      if (!ws || ws.readyState !== 1) return Promise.reject(fail("closed"));
      var id = next++;
      return new Promise(function (res, rej) {
        waits[id] = { res: res, rej: rej };
        ws.send(JSON.stringify(Object.assign({ id: id }, o)));
        if (ms) setTimeout(function () { if (waits[id]) { delete waits[id]; rej(fail("timeout")); } }, ms);
      });
    }
    function onMessage(m) {
      if (typeof m.data !== "string") { asm.add(m.data); return; }
      var j;
      try { j = JSON.parse(m.data); } catch (e) { return; }
      if (!j || typeof j !== "object") return;
      if (j.event === "hello") { hello = j; return; }
      if (j.event) { listeners.forEach(function (f) { try { f(j); } catch (e) {} }); return; }
      var w = waits[j.id];
      if (!w) return;
      delete waits[j.id];
      if (j.ok) w.res(j); else { var e = fail(String(j.error || "error")); e.code = j.code || e.code; w.rej(e); }
    }
    // → "ok", "pair" (a code is needed), "old" (a bridge without cameras); rejects "nobridge"
    function connect() {
      if (ws && ws.readyState === 1 && authed) return Promise.resolve("ok");
      return new Promise(function (res, rej) {
        var s, done = false;
        try { s = new WebSocket("ws://127.0.0.1:" + PORT + "/"); } catch (e) { rej(fail("nobridge")); return; }
        s.binaryType = "arraybuffer";
        var timer = setTimeout(function () { if (!done) { done = true; try { s.close(); } catch (e) {} rej(fail("nobridge")); } }, 3000);
        s.onopen = function () { ws = s; };
        s.onmessage = function (m) { onMessage(m); if (!done && hello) { done = true; clearTimeout(timer); res(); } };
        s.onerror = function () { if (!done) { done = true; clearTimeout(timer); rej(fail("nobridge")); } };
        s.onclose = function () {
          if (ws === s) { ws = null; authed = false; Object.keys(waits).forEach(function (k) { waits[k].rej(fail("closed")); }); waits = {}; }
          if (!done) { done = true; clearTimeout(timer); rej(fail("nobridge")); }
        };
      }).then(function () {
        if (!hello || hello.camera !== true) return "old";
        var tk = token();
        if (!tk) return "pair";
        return cmd({ op: "auth", token: tk }, 5000).then(function () { authed = true; return "ok"; }, function () { keep(""); return "pair"; });
      });
    }
    return {
      connect: connect,
      pair: function () { return cmd({ op: "pair" }, 5000); },
      sendCode: function (code) { return cmd({ op: "pair", code: String(code).replace(/\D/g, "") }, 5000).then(function (j) { keep(j.token); authed = true; }); },
      cameras: function () { return cmd({ op: "cameras" }, 30000); },
      settings: function (id) { return cmd({ op: "cameraSettings", camera: id }, 30000); },
      // → { name, bytes } or rejects with a code
      shoot: function (id, set) {
        return cmd({ op: "cameraShoot", camera: id, set: set }, 15000).then(function (r) {
          return new Promise(function (res, rej) {
            var off = function () { listeners = listeners.filter(function (f) { return f !== on; }); };
            var timer = setTimeout(function () { off(); asm.drop(r.shot); rej(fail("timeout")); }, 120000);
            var on = function (ev) {
              if (ev.shot !== r.shot) return;
              if (ev.event === "cameraShot") {
                clearTimeout(timer); off();
                var b = asm.take(r.shot, ev.size);
                if (!b) { rej(fail("other")); return; }
                res({ name: str(ev.name, 120) || "photo.jpg", bytes: b, kept: !!ev.kept });
              } else if (ev.event === "cameraError") {
                clearTimeout(timer); off(); asm.drop(r.shot);
                var e = fail(String(ev.error || "error")); e.code = ev.code; rej(e);
              }
            };
            listeners.push(on);
          });
        });
      },
      close: function () { if (ws) try { ws.close(); } catch (e) {} }
    };
  }

  var bridge = null;
  function open() {
    var U = PL.ui, el = PL.el;
    bridge = bridge || client();
    var status = U.hint(t("tt.looking"));
    status.setAttribute("aria-live", "polite");
    var cam = U.select([], ""), camF = U.field(t("tt.camera"), cam);
    var again = el("button", "btn ghost", t("tt.again"));
    again.type = "button";
    var sel = {}, fields = {};
    KEYS.forEach(function (k) { sel[k] = U.select([], ""); fields[k] = U.field(t("tt." + k), sel[k]); fields[k].style.display = "none"; });
    var codeIn = U.textIn("", 6), codeF = U.field(t("tt.code"), codeIn);
    codeIn.inputMode = "numeric";
    camF.style.display = codeF.style.display = "none";
    var prefs = PL.prefs || {}, last = prefs.tether || {};
    var state = "looking", cams = [];

    function say(k, o) { status.textContent = t(k, o); }
    function fill(s, choices, v) {
      while (s.firstChild) s.removeChild(s.firstChild);
      choices.forEach(function (c) { var op = el("option", "", c[1]); op.value = c[0]; s.appendChild(op); });
      if (v != null) s.value = v;
    }
    function loadSettings() {
      KEYS.forEach(function (k) { fields[k].style.display = "none"; });
      if (!cam.value) return;
      bridge.settings(cam.value).then(function (r) {
        var S = cleanSettings(r.settings);
        KEYS.forEach(function (k) {
          var s = S[k];
          if (!s) return;
          fill(sel[k], s.choices.length ? s.choices.map(function (c) { return [c, c]; }) : [[s.value, s.value]],
            last[k] && s.choices.indexOf(last[k]) >= 0 ? last[k] : s.value);
          sel[k].disabled = s.readonly;
          fields[k].style.display = "";
        });
        say("tt.ready");
      }, function (e) { say(errKey(e.code)); });
    }
    function look() {
      state = "looking"; say("tt.looking");
      camF.style.display = codeF.style.display = "none";
      bridge.connect().then(function (r) {
        if (r === "old") { state = "old"; say("tt.old"); return; }
        if (r === "pair") {
          state = "pair"; codeF.style.display = "";
          return bridge.pair().then(function () { say("tt.pair"); try { codeIn.focus(); } catch (e) {} });
        }
        return bridge.cameras().then(function (j) {
          var missing = Array.isArray(j.missing) && j.missing[0] && j.missing[0].code;
          cams = cleanCameras(j.cameras);
          if (!cams.length) { state = "none"; say(missing ? errKey(missing) : "tt.none"); return; }
          fill(cam, cams.map(function (c) { return [c.id, c.model]; }), cams.some(function (c) { return c.id === last.camera; }) ? last.camera : cams[0].id);
          camF.style.display = "";
          state = "ready";
          loadSettings();
        });
      }).catch(function (e) { state = "nobridge"; say(e && e.code === "nobridge" ? "tt.nobridge" : errKey(e && e.code)); });
    }
    cam.addEventListener("change", loadSettings);
    again.addEventListener("click", look);
    var dlg = PL.dialog({
      title: t("tt.title"), ok: t("tt.shoot"),
      body: [status, codeF, camF, fields.iso, fields.aperture, fields.shutter, again, U.hint(t("tt.note"))],
      onOk: function () {
        if (state === "pair") {
          bridge.sendCode(codeIn.value).then(look, function () { say("tt.badCode"); });
          return false;
        }
        if (state !== "ready" || !cam.value) { look(); return false; }
        var set = {};
        KEYS.forEach(function (k) { if (fields[k].style.display !== "none" && !sel[k].disabled && sel[k].value) set[k] = sel[k].value; });
        PL.prefs.tether = Object.assign({ camera: cam.value }, set);
        if (PL.savePrefs) PL.savePrefs();
        say("tt.taking");
        PL.busy(true);
        bridge.shoot(cam.value, set).then(function (r) {
          PL.busy(false);
          if (dlg && dlg.close) dlg.close();
          var f = new File([r.bytes], r.name, { type: /\.jpe?g$/i.test(r.name) ? "image/jpeg" : "" });
          return PL.io.openPictureFile(f).then(function () { PL.toast(t(r.kept ? "tt.done" : "tt.doneNoCopy", { name: r.name })); });
        }, function (e) { PL.busy(false); say(errKey(e && e.code)); });
        return false;
      }
    });
    look();
  }
  PL.tetherUI = { open: open };
})(typeof window !== "undefined" ? window : this);
