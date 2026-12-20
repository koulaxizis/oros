/* orOS Studio — tuning (STUDIO-DAW D7), loaded on first use.
 *
 * The Tune view of an audio clip: its notes (from the pitch curve,
 * tunedsp.js in tune.worker.js) as blocks on a piano grid with the curve
 * drawn through them. Drag a note up or down (it snaps to semitones; Alt
 * moves it by cents), pull its drift toward the note, make its vibrato
 * smaller or larger, or snap notes to the project's key. Apply renders the
 * clip's sound with TD-PSOLA into a new file (the original stays on the
 * disk, and the edits stay with the new file, so the notes can be moved
 * again later); Play hears the edits first, from the cursor (a click on
 * an empty spot), with a line that follows the sound. The view zooms
 * (− / + and Ctrl+wheel in time, Ctrl+Shift+wheel in pitch), and a dragged
 * note is heard on its own at its new pitch as soon as it moves (TU-HEAR).
 *
 * The tuner: the note, cents and Hz of an input or of a track as it plays.
 *
 * window.StudioTune(host) → { open(clipId), tuner(trackId | "") }
 */
(function (root) {
  "use strict";

  function StudioTune(host) {
    var t = host.t, el = host.el, D = root.StudioTuneDsp;
    function $(id) { return document.getElementById(id); }
    var worker = null, jobs = {}, seq = 0;
    function job(msg, transfer) {
      if (!worker) {
        worker = new Worker("tune.worker.js?v=" + (root.STUDIO_VER || ""));
        worker.onmessage = function (e) { var m = e.data || {}, j = jobs[m.id]; if (!j) return; delete jobs[m.id]; if (m.type === "error") j.no(new Error(m.msg)); else j.ok(m); };
        worker.onerror = function () { Object.keys(jobs).forEach(function (k) { jobs[k].no(new Error("worker")); }); jobs = {}; worker = null; };
      }
      return new Promise(function (ok, no) { var id = ++seq; jobs[id] = { ok: ok, no: no }; msg.id = id; worker.postMessage(msg, transfer || []); });
    }
    function chansOf(buf) { var c = []; for (var i = 0; i < buf.numberOfChannels; i++) c.push(buf.getChannelData(i).slice()); return c; }

    // ---------- The Tune view ----------
    var V = null;           // { c, src (the original), buf, a, b (samples), tr, notes, eds (one per note or null), sel: {}, view }
    var PX = 90, ROW = 14;  // pixels per second, per semitone
    function keyText() {
      var k = host.key();
      return k ? t("tu.keyIs", { key: D.NOTE_NAMES[k.k] + " " + host.scaleName(k.s) }) : t("tu.noKey");
    }
    function open(cid) {
      var c = host.clip(cid);
      if (!c || c.n) return;
      var src = host.source(c.s), orig = src && src.st && src.st.k === "tuned" ? host.source(src.st.of) || src : src;
      if (!orig) return;
      host.buffer(orig.id).then(function (buf) {
        if (!buf) { host.showToast(t("tu.noSound")); return; }
        var sr = buf.sampleRate, rate = c.r || 1, whole = c.lp === 1 || c.rv === 1;
        var a = whole ? 0 : Math.max(0, Math.floor((c.off - 0.25) * sr)), b = whole ? buf.length : Math.min(buf.length, Math.ceil((c.off + c.len * rate + 0.25) * sr));
        V = { c: c, src: orig, tuned: src !== orig ? src : null, buf: buf, a: a, b: b, tr: null, notes: [], eds: [], sel: {}, drag: null, zx: 1, zy: 1, from: a / sr };
        $("tune-title").textContent = t("tu.title", { name: host.clipName(c) });
        $("tune-hear").checked = host.pref("tuneHear") !== 0;
        $("tune-zin").title = t("tu.zin"); $("tune-zout").title = t("tu.zout");
        $("tune-key").textContent = keyText();
        $("tune-status").textContent = t("tu.reading");
        $("tune-status").hidden = false;
        enable(false);
        host.showDlg("tune-dlg");
        draw();
        return job({ type: "analyse", chans: chansOf(buf), sr: sr, a: a, b: b }).then(function (m) {
          if (!V || V.c.id !== cid) return;
          V.tr = m.tr; V.notes = m.notes;
          var old = src !== orig && src.tn ? src.tn : [];
          V.eds = m.notes.map(function (bl) { var e = D.editOf(V.tr, bl, old); return e ? e.slice() : null; });
          $("tune-status").hidden = !!m.notes.length;
          $("tune-status").textContent = m.notes.length ? "" : t("tu.none");
          enable(true);
          fit(); draw(); say(); head();
        });
      }).then(null, function () { $("tune-status").textContent = t("tu.fail"); });
    }
    function enable(on) { ["tune-play", "tune-snap", "tune-reset", "tune-drift", "tune-vib", "tune-apply", "tune-zin", "tune-zout"].forEach(function (id) { $(id).disabled = !on; }); }
    function close() { stopPreview(); stopHear(); V = null; host.hideDlg("tune-dlg"); }
    function edOf(i) { return V.eds[i] || [D.secOf(V.tr, V.notes[i].a), D.secOf(V.tr, V.notes[i].b), 0, 0, 100]; }
    function setEd(i, fn) { var e = edOf(i).slice(); fn(e); V.eds[i] = e; }
    function selList() { var s = Object.keys(V.sel).map(Number).filter(function (i) { return V.sel[i]; }); return s.length ? s : V.notes.map(function (x, i) { return i; }); }
    function shown(i) { var e = V.eds[i]; return V.notes[i].m + (e ? e[2] / 100 : 0); }
    // the pitch range on screen: every note, moved or not, plus some room
    function range() {
      var lo = 127, hi = 0;
      V.notes.forEach(function (bl, i) { lo = Math.min(lo, bl.m, shown(i)); hi = Math.max(hi, bl.m, shown(i)); });
      if (lo > hi) { lo = 48; hi = 72; }
      return [Math.floor(lo) - 4, Math.ceil(hi) + 4];
    }
    function fit() {
      var sc = $("tune-scroll"), cv = $("tune-cv"), dur = (V.b - V.a) / V.buf.sampleRate, r = range();
      PX = Math.max(40, Math.min(600, (sc.clientWidth - 48) / Math.max(dur, 0.5))) * V.zx;
      ROW = Math.max(10, Math.min(28, (sc.clientHeight - 8) / (r[1] - r[0] + 1))) * V.zy;
      V.view = { lo: r[0], hi: r[1] };
      var w = Math.ceil(40 + dur * PX), h = Math.ceil((r[1] - r[0] + 1) * ROW), dpr = root.devicePixelRatio || 1;
      cv.style.width = w + "px"; cv.style.height = h + "px"; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    }
    // TU-ZOOM: × f in time (or pitch), keeping the point under px (or the middle) where it is
    var ZX = [1, 32], ZY = [1, 4];
    function zoom(f, pitch, px, py) {
      if (!V || !V.tr) return;
      var sc = $("tune-scroll"), lim = pitch ? ZY : ZX, k = pitch ? "zy" : "zx", z = Math.max(lim[0], Math.min(lim[1], V[k] * f));
      if (z === V[k]) return;
      var ax = px === undefined ? sc.clientWidth / 2 : px, ay = py === undefined ? sc.clientHeight / 2 : py;
      var sec = (sc.scrollLeft + ax - 40) / PX, row = (sc.scrollTop + ay) / ROW;
      V[k] = z; fit(); draw();
      if (pitch) sc.scrollTop = row * ROW - ay; else sc.scrollLeft = sec * PX + 40 - ax;
      head();
    }
    function xOf(sec) { return 40 + (sec - V.a / V.buf.sampleRate) * PX; }
    function yOf(m) { return (V.view.hi - m + 0.5) * ROW; }
    function colors() {
      var cs = getComputedStyle($("tune-dlg"));
      return { bg: cs.getPropertyValue("--bg") || "#111", text: cs.getPropertyValue("--text") || "#eee", dim: cs.getPropertyValue("--text-dim") || "#888",
               border: cs.getPropertyValue("--border") || "#333", accent: cs.getPropertyValue("--accent") || "#3584e4", soft: cs.getPropertyValue("--accent-soft") || "rgba(53,132,228,.25)" };
    }
    function draw() {
      var cv = $("tune-cv"), g = cv.getContext && cv.getContext("2d");
      if (!g || !V) return;
      var dpr = root.devicePixelRatio || 1, W = cv.width / dpr, H = cv.height / dpr, col = colors();
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      if (!V.tr || !V.view) return;
      var k = host.key(), scale = k ? host.scale(k.s) : null;
      for (var m = V.view.lo; m <= V.view.hi; m++) {           // the grid: rows of the key's notes lighter
        var pc = ((m - (k ? k.k : 0)) % 12 + 12) % 12, y = yOf(m) - ROW / 2;
        if (scale && scale.indexOf(pc) >= 0) { g.fillStyle = col.soft; g.globalAlpha = 0.25; g.fillRect(40, y, W - 40, ROW); g.globalAlpha = 1; }
        g.strokeStyle = col.border; g.lineWidth = m % 12 === 0 ? 1 : 0.5; g.beginPath(); g.moveTo(40, y + ROW); g.lineTo(W, y + ROW); g.stroke();
        if (m % 12 === 0 || ROW >= 14) { g.fillStyle = m % 12 === 0 ? col.text : col.dim; g.font = "10px system-ui, sans-serif"; g.fillText(D.NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1), 4, y + ROW - 3); }
      }
      var sh = D.shifts(V.tr, V.notes, V.eds.filter(Boolean));
      V.notes.forEach(function (bl, i) {                       // the notes
        var x0 = xOf(D.secOf(V.tr, bl.a)), x1 = xOf(D.secOf(V.tr, bl.b)), y = yOf(shown(i));
        g.fillStyle = col.accent; g.globalAlpha = V.sel[i] ? 0.9 : 0.45;
        rr(g, x0, y - ROW / 2 + 1, Math.max(3, x1 - x0), ROW - 2, 4); g.fill(); g.globalAlpha = 1;
        if (V.sel[i]) { g.strokeStyle = col.text; g.lineWidth = 1.5; rr(g, x0, y - ROW / 2 + 1, Math.max(3, x1 - x0), ROW - 2, 4); g.stroke(); }
      });
      curve(g, col.dim, null);                                  // the curve as sung, and as it will be
      curve(g, col.text, sh);
    }
    function curve(g, color, sh) {
      g.strokeStyle = color; g.lineWidth = sh ? 1.5 : 1; g.beginPath();
      var on = false;
      for (var f = 0; f < V.tr.f0.length; f++) {
        var hz = V.tr.f0[f];
        if (!(hz > 0)) { on = false; continue; }
        var x = xOf(D.secOf(V.tr, f)), y = yOf(D.midiOf(hz) + (sh ? sh[f] : 0));
        if (on) g.lineTo(x, y); else g.moveTo(x, y);
        on = true;
      }
      g.stroke();
    }
    // the line: where Play is (while it plays) or starts (the cursor)
    function head() {
      var ph = $("tune-ph");
      if (!ph || !V || !V.tr) { if (ph) ph.hidden = true; return; }
      var sec = preview ? preview.from + (host.audio().currentTime - preview.t0) : V.from;
      ph.hidden = false;
      ph.style.left = Math.round(xOf(sec)) + "px";
      ph.style.height = $("tune-cv").style.height;
      ph.classList.toggle("on", !!preview);
      if (preview) {                                   // keep it in view
        var sc = $("tune-scroll"), x = xOf(sec);
        if (x > sc.scrollLeft + sc.clientWidth - 30 || x < sc.scrollLeft) sc.scrollLeft = x - 60;
      }
    }
    function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
    function noteAt(px, py) {
      for (var i = 0; i < V.notes.length; i++) {
        var bl = V.notes[i], x0 = xOf(D.secOf(V.tr, bl.a)), x1 = xOf(D.secOf(V.tr, bl.b)), y = yOf(shown(i));
        if (px >= x0 - 2 && px <= x1 + 2 && Math.abs(py - y) <= ROW / 2 + 2) return i;
      }
      return -1;
    }
    function nm(m) { var n = Math.round(m), c = Math.round((m - n) * 100); return D.NOTE_NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1) + (c ? (c > 0 ? " +" : " ") + c + "¢" : ""); }
    // what is selected, in words (for everyone, and read out)
    function say() {
      var s = Object.keys(V.sel).filter(function (i) { return V.sel[i]; }).map(Number);
      var txt = !V.notes.length ? "" : !s.length ? t("tu.count", { n: V.notes.length }) : s.length > 1 ? t("tu.selN", { n: s.length }) :
        t("tu.sel1", { i: s[0] + 1, n: V.notes.length, from: nm(V.notes[s[0]].m), to: nm(shown(s[0])) });
      $("tune-sel").textContent = txt;
      var one = s.length === 1 ? edOf(s[0]) : null;
      $("tune-drift").value = String(one ? one[3] : 0);
      $("tune-vib").value = String(one ? one[4] : 100);
    }
    function moveSel(cents, exact) {
      selList().forEach(function (i) { setEd(i, function (e) { e[2] = exact ? cents : Math.max(-2400, Math.min(2400, e[2] + cents)); }); });
      draw(); say();
    }
    function snap() {
      var k = host.key(), sc = k ? host.scale(k.s) : null;
      selList().forEach(function (i) {
        var m = V.notes[i].m, to = Math.round(m);
        if (sc) { var best = null; for (var d = -6; d <= 6; d++) { var p = Math.round(m) + d, pc = ((p - k.k) % 12 + 12) % 12; if (sc.indexOf(pc) >= 0 && (best === null || Math.abs(p - m) < Math.abs(best - m))) best = p; } if (best !== null) to = best; }
        setEd(i, function (e) { e[2] = Math.round((to - m) * 100); });
      });
      draw(); say();
    }
    function wire() {
      var cv = $("tune-cv");
      cv.addEventListener("pointerdown", function (e) {
        if (!V || !V.tr) return;
        cv.focus();
        var r = cv.getBoundingClientRect(), i = noteAt(e.clientX - r.left, e.clientY - r.top);
        if (i < 0) {                                   // an empty spot: the cursor goes there
          if (!e.shiftKey) { V.sel = {}; draw(); say(); }
          V.from = Math.max(V.a / V.buf.sampleRate, Math.min(V.b / V.buf.sampleRate, V.a / V.buf.sampleRate + (e.clientX - r.left - 40) / PX));
          if (preview) { stopPreview(); play(); } else head();
          return;
        }
        if (e.shiftKey || e.ctrlKey || e.metaKey) V.sel[i] = !V.sel[i];
        else if (!V.sel[i]) { V.sel = {}; V.sel[i] = true; }
        V.drag = { y: e.clientY, i: i, last: edOf(i)[2], base: selList().map(function (j) { return [j, edOf(j)[2]]; }) };
        try { cv.setPointerCapture(e.pointerId); } catch (err) {}
        draw(); say();
      });
      cv.addEventListener("pointermove", function (e) {
        if (!V || !V.drag) return;
        var d = (V.drag.y - e.clientY) / ROW * 100;
        if (!e.altKey) d = Math.round(d / 100) * 100; else d = Math.round(d);
        V.drag.base.forEach(function (x) { setEd(x[0], function (ed) { ed[2] = Math.max(-2400, Math.min(2400, x[1] + d)); }); });
        draw(); say();
        var now = edOf(V.drag.i)[2];                    // TU-HEAR: it moved, so hear it there
        if (now !== V.drag.last) { V.drag.last = now; hearSoon(V.drag.i); }
      });
      cv.addEventListener("pointerup", function () { if (V) V.drag = null; });
      $("tune-scroll").addEventListener("wheel", function (e) {
        if (!(e.ctrlKey || e.metaKey) || !V || !V.tr) return;
        e.preventDefault();
        var r = $("tune-scroll").getBoundingClientRect();
        zoom(e.deltaY < 0 ? 1.25 : 0.8, e.shiftKey, e.clientX - r.left, e.clientY - r.top);
      }, { passive: false });
      $("tune-zin").addEventListener("click", function () { zoom(1.5); });
      $("tune-zout").addEventListener("click", function () { zoom(1 / 1.5); });
      $("tune-hear").addEventListener("change", function () { host.pref("tuneHear", $("tune-hear").checked ? 1 : 0); if (!$("tune-hear").checked) stopHear(); });
      cv.addEventListener("keydown", function (e) {
        if (!V || !V.tr || !V.notes.length) return;
        var s = Object.keys(V.sel).filter(function (i) { return V.sel[i]; }).map(Number), i = s.length ? s[s.length - 1] : -1;
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          i = e.key === "ArrowRight" ? Math.min(V.notes.length - 1, i + 1) : Math.max(0, i < 0 ? 0 : i - 1);
          if (!e.shiftKey) V.sel = {};
          V.sel[i] = true;
          var sc = $("tune-scroll"), x = xOf(D.secOf(V.tr, V.notes[i].a));
          if (x < sc.scrollLeft + 40 || x > sc.scrollLeft + sc.clientWidth - 40) sc.scrollLeft = x - sc.clientWidth / 2;
          draw(); say();
        } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          if (!s.length) return;
          moveSel((e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 100));
          hearSoon(i);
        } else if (e.key === "s" || e.key === "S") { e.preventDefault(); snap(); }
        else if (e.key === "0") { e.preventDefault(); if (s.length) moveSel(0, true); }
        else if (e.key === "+" || e.key === "=") { e.preventDefault(); zoom(1.5); }
        else if (e.key === "-") { e.preventDefault(); zoom(1 / 1.5); }
        else if (e.key === " ") { e.preventDefault(); if (preview) stopPreview(); else play(); }
        else if ((e.ctrlKey || e.metaKey) && e.key === "a") { e.preventDefault(); V.sel = {}; V.notes.forEach(function (x, k) { V.sel[k] = true; }); draw(); say(); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      });
      $("tune-drift").addEventListener("input", function () { var v = +$("tune-drift").value; selList().forEach(function (i) { setEd(i, function (e) { e[3] = v; }); }); draw(); });
      $("tune-vib").addEventListener("input", function () { var v = +$("tune-vib").value; selList().forEach(function (i) { setEd(i, function (e) { e[4] = v; }); }); draw(); });
      $("tune-snap").addEventListener("click", snap);
      $("tune-reset").addEventListener("click", function () { selList().forEach(function (i) { V.eds[i] = null; }); draw(); say(); });
      $("tune-play").addEventListener("click", function () { if (preview) stopPreview(); else play(); });
      $("tune-close").addEventListener("click", close);
      $("tune-cancel").addEventListener("click", close);
      $("tune-apply").addEventListener("click", apply);
      $("tune-dlg").addEventListener("cancel", function (e) { e.preventDefault(); close(); });
      root.addEventListener("resize", function () { if (V && V.tr && $("tune-dlg").open) { fit(); draw(); head(); } });
    }
    function edits() { return V.eds.filter(function (e) { return e && !(e[2] === 0 && e[3] === 0 && e[4] === 100); }); }
    function render() { return job({ type: "render", chans: chansOf(V.buf), sr: V.buf.sampleRate, a: V.a, b: V.b, eds: edits() }); }
    // Play: the clip's stretch as it will sound, on its own
    var preview = null;
    function play() {
      var ctx = host.audio(), cv = V;
      if (!ctx) return;
      $("tune-play").disabled = true;
      render().then(function (m) {
        $("tune-play").disabled = false;
        if (V !== cv) return;
        var sr = V.buf.sampleRate, n = V.b - V.a, b = ctx.createBuffer(m.chans.length, n, sr);
        m.chans.forEach(function (c, i) { b.copyToChannel(c.subarray(V.a, V.b), i); });
        stopHear();
        var s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.onended = function () { if (preview === s) stopPreview(); };
        var at = Math.max(0, Math.min(n / sr - 0.05, V.from - V.a / sr));
        if (at >= n / sr - 0.1) at = 0;
        s.start(0, at); preview = s; s.from = V.a / sr + at; s.t0 = ctx.currentTime;
        $("tune-play").textContent = t("tu.stop");
        (function follow() { if (preview !== s) return; head(); requestAnimationFrame(follow); })();
      }, function () { $("tune-play").disabled = false; host.showToast(t("tu.fail")); });
    }
    function stopPreview() {
      if (preview) { try { preview.stop(); } catch (e) {} preview = null; }
      if ($("tune-play")) $("tune-play").textContent = t("tu.play");
      head();
    }
    // TU-HEAR: one note at its new pitch, alone, with a little sound around it
    var hearing = null, hearT = 0, hearSeq = 0;
    function hearOn() { var x = $("tune-hear"); return !!(x && x.checked); }
    function hearSoon(i) {
      if (!hearOn() || preview || !V || !V.tr) return;
      clearTimeout(hearT);
      hearT = setTimeout(function () { hear(i); }, 90);
    }
    function stopHear() { clearTimeout(hearT); if (hearing) { try { hearing.stop(); } catch (e) {} hearing = null; } }
    function hear(i) {
      var ctx = host.audio(), cv = V, my = ++hearSeq;
      if (!ctx || !V || !V.notes[i]) return;
      var sr = V.buf.sampleRate, bl = V.notes[i], s0 = D.secOf(V.tr, bl.a), s1 = D.secOf(V.tr, bl.b);
      var a = Math.max(0, Math.floor((s0 - 0.12) * sr)), b = Math.min(V.buf.length, Math.ceil((Math.min(s1, s0 + 2.5) + 0.12) * sr)), off = a / sr;
      var chans = []; for (var c = 0; c < V.buf.numberOfChannels; c++) chans.push(V.buf.getChannelData(c).slice(a, b));
      var eds = edits().map(function (e) { var x = e.slice(); x[0] -= off; x[1] -= off; return x; });
      job({ type: "render", chans: chans, sr: sr, a: 0, b: b - a, eds: eds }, chans.map(function (x) { return x.buffer; })).then(function (m) {
        if (V !== cv || my !== hearSeq || preview) return;
        stopHear();
        var n = b - a, buf = ctx.createBuffer(m.chans.length, n, sr), f = Math.min(n >> 2, Math.round(0.012 * sr));
        m.chans.forEach(function (ch, k) {
          for (var j = 0; j < f; j++) { var g = j / f; ch[j] *= g; ch[n - 1 - j] *= g; }   // no clicks at the edges
          buf.copyToChannel(ch, k);
        });
        var s = ctx.createBufferSource(); s.buffer = buf; s.connect(ctx.destination);
        s.onended = function () { if (hearing === s) hearing = null; };
        s.start(); hearing = s;
      }, function () {});
    }
    function apply() {
      if (!V || !V.tr) return;
      var cv = V, eds = edits();
      stopPreview();
      if (!eds.length) { host.applyTune(cv.c.id, cv.src, null, null); close(); return; }
      enable(false);
      $("tune-status").hidden = false; $("tune-status").textContent = t("tu.making");
      render().then(function (m) {
        return host.applyTune(cv.c.id, cv.src, m.chans, cv.buf.sampleRate, eds.map(function (e) { return e.slice(); }));
      }).then(function () { if (V === cv) close(); }, function () {
        if (V !== cv) return;
        enable(true); $("tune-status").textContent = t("tu.fail");
      });
    }

    // ---------- The tuner ----------
    var TU = null;          // { src: "" (input) | track id, an, stream, raf, buf }
    function tuner(tid) {
      var sel = $("tuner-src");
      while (sel.firstChild) sel.removeChild(sel.firstChild);
      var o = el("option", "", t("tu.input")); o.value = ""; sel.appendChild(o);
      host.tracks().forEach(function (tr) { var x = el("option", "", tr.name); x.value = tr.id; sel.appendChild(x); });
      sel.value = tid || "";
      $("tuner-a4").value = String(host.pref("a4") || 440);
      var d = $("tuner-dlg");                        // not modal: the song plays and the track is picked while it listens
      if (!d.open) { if (d.show) d.show(); else d.setAttribute("open", ""); }
      listen(sel.value);
    }
    function listen(src) {
      stopListen();
      TU = { src: src, an: null, stream: null, raf: 0, buf: null };
      $("tuner-hint").textContent = src ? t("tu.trackHint") : t("tu.inputHint");
      if (!src) {
        var ctx = host.audio(), md = navigator.mediaDevices, cur = TU;
        if (!ctx || !md || !md.getUserMedia) { $("tuner-hint").textContent = t("toast.noRec"); return; }
        var cons = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
        if (host.pref("inDev")) cons.deviceId = { exact: host.pref("inDev") };
        md.getUserMedia({ audio: cons }).catch(function () { return md.getUserMedia({ audio: true }); }).then(function (st) {
          if (TU !== cur) { st.getTracks().forEach(function (x) { x.stop(); }); return; }
          var an = ctx.createAnalyser(); an.fftSize = 4096;
          ctx.createMediaStreamSource(st).connect(an);
          cur.stream = st; cur.an = an;
        }, function () { $("tuner-hint").textContent = t("toast.noRec"); });
      }
      tick();
    }
    function stopListen() {
      if (!TU) return;
      cancelAnimationFrame(TU.raf);
      if (TU.stream) TU.stream.getTracks().forEach(function (x) { x.stop(); });
      TU = null;
    }
    var last = 0;
    function tick() {
      if (!TU) return;
      TU.raf = requestAnimationFrame(tick);
      var now = performance.now();
      if (now - last < 60) return;
      last = now;
      var an = TU.src ? host.meter(TU.src) : TU.an, hz = 0, ctx = host.audio();
      if (an && ctx) {
        if (!TU.buf || TU.buf.length !== an.fftSize) TU.buf = new Float32Array(an.fftSize);
        an.getFloatTimeDomainData(TU.buf);
        hz = D.pitchOf(TU.buf, ctx.sampleRate);
      }
      face(hz);
    }
    function face(hz) {
      var n = D.noteOf(hz, +$("tuner-a4").value || 440);
      $("tuner-note").textContent = n ? n.name : "–";
      $("tuner-cents").textContent = n ? (n.cents > 0 ? "+" : "") + n.cents.toFixed(0) + " ¢" : "";
      $("tuner-hz").textContent = n ? hz.toFixed(1) + " Hz" : "";
      var cv = $("tuner-cv"), g = cv.getContext && cv.getContext("2d");
      if (!g) return;
      var W = cv.width, H = cv.height, col = colors();
      g.clearRect(0, 0, W, H);
      g.strokeStyle = col.border; g.lineWidth = 1;
      for (var c = -50; c <= 50; c += 10) { var x = W / 2 + c / 50 * (W / 2 - 6); g.beginPath(); g.moveTo(x, c === 0 ? 2 : H * 0.55); g.lineTo(x, H - 2); g.stroke(); }
      if (!n) return;
      var ok = Math.abs(n.cents) <= 5, xn = W / 2 + n.cents / 50 * (W / 2 - 6);
      g.strokeStyle = ok ? col.accent : col.text; g.lineWidth = 3;
      g.beginPath(); g.moveTo(xn, 2); g.lineTo(xn, H - 2); g.stroke();
      $("tuner-note").classList.toggle("ok", ok);
    }
    function wireTuner() {
      $("tuner-src").addEventListener("change", function () { listen($("tuner-src").value); });
      $("tuner-a4").addEventListener("change", function () { var v = Math.round(+$("tuner-a4").value); if (v >= 415 && v <= 466) host.pref("a4", v); else $("tuner-a4").value = String(host.pref("a4") || 440); });
      $("tuner-close").addEventListener("click", function () { host.hideDlg("tuner-dlg"); });
      $("tuner-dlg").addEventListener("close", stopListen);
    }

    wire(); wireTuner();
    return { open: open, tuner: tuner, isOpen: function () { return !!V; },
             key: function (mono, sr) { return job({ type: "key", mono: mono, sr: sr }, [mono.buffer]).then(function (m) { return m.key; }); } };
  }

  root.StudioTune = StudioTune;
})(typeof window !== "undefined" ? window : this);
