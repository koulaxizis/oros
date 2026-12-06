/* orOS Studio — the Mixer (STUDIO-DAW D2).
 *
 * A console of channel strips under the arrange (or over the whole
 * window): per track its name and colour, where it plays to (the master
 * or a folder), the effects (click opens the chain, drag reorders,
 * the dot bypasses), the sends with their own level, pan, width and
 * phase, mute / solo / arm, a meter (peak and RMS, a clip light that
 * stays until clicked) and the fader. Folders get a bus strip; the
 * master strip has its effects, the loudness meter (A1) and its fader.
 *
 * Every change goes through the host's own edits (setTrack, setProject,
 * setChain), so undo, sync and Studio Remote see it as any other edit.
 * Nothing here plays sound: the meters read the analysers the engine
 * makes for each track (studio.js buildTracks) and for the master.
 *
 * Loaded on first use (Ctrl+M or the Mixer button).
 * window.StudioMixer(host) → { open, close, toggle, isOpen, changed, mode }
 */
(function (root) {
  "use strict";

  var DB_TOP = 6, DB_FLOOR = -60;                  // the meter's scale (dBFS)
  var HOLD_MS = 1500;                              // a peak line stays this long

  function StudioMixer(host) {
    var C = host.C, t = host.t, el = host.el, setLabel = host.setLabel;
    var box = null, strips = null, open = false, raf = 0, selected = "";
    var lv = {};                                   // id → { pk, rms, hold, holdAt, clip }
    var buf = null, dragFx = null, busy = false, pending = false;

    function $(id) { return document.getElementById(id); }

    // ---------- Building ----------
    function make() {
      box = $("mixer");
      box.innerHTML = "";
      var bar = el("div", "mx-bar");
      bar.appendChild(el("h2", "mx-title", t("mx.title")));
      var sp = el("span", "spacer"); bar.appendChild(sp);
      var full = el("button", "chip small mx-full");
      full.type = "button";
      full.addEventListener("click", function () { setMode(mode() === "full" ? "dock" : "full"); });
      bar.appendChild(full);
      var cl = el("button", "icon-btn small mx-close");
      cl.type = "button"; cl.appendChild(xIcon());
      setLabel(cl, t("btn.close"));
      cl.addEventListener("click", close);
      bar.appendChild(cl);
      box.appendChild(bar);
      strips = el("div", "mx-strips");
      strips.setAttribute("role", "group");
      setLabel(strips, t("mx.title"));
      box.appendChild(strips);
      box.addEventListener("keydown", onKey);
      // a fader being dragged is not drawn anew under the finger: the
      // render waits for the pointer to let go
      box.addEventListener("pointerdown", function (e) { if (e.target && e.target.tagName === "INPUT") busy = true; });
      document.addEventListener("pointerup", letGo, true);
      document.addEventListener("pointercancel", letGo, true);
    }
    function letGo() {
      if (!busy) return;
      busy = false;
      if (pending) { pending = false; render(); }
    }
    // the close icon as DOM nodes (no HTML strings)
    function xIcon() {
      var NS = "http://www.w3.org/2000/svg", sv = document.createElementNS(NS, "svg"), pa = document.createElementNS(NS, "path");
      sv.setAttribute("viewBox", "0 0 24 24"); sv.setAttribute("fill", "none"); sv.setAttribute("stroke", "currentColor");
      sv.setAttribute("stroke-width", "2"); sv.setAttribute("stroke-linecap", "round"); sv.setAttribute("aria-hidden", "true");
      pa.setAttribute("d", "M6 6l12 12M18 6L6 18");
      sv.appendChild(pa);
      return sv;
    }
    function mode() { return host.pref("mix") === "full" ? "full" : "dock"; }
    function setMode(m) {
      host.pref("mix", m);
      applyMode();
    }
    function applyMode() {
      var full = open && mode() === "full";
      document.body.classList.toggle("mx-on", open);
      document.body.classList.toggle("mx-fullscreen", full);
      var b = box && box.querySelector(".mx-full");
      if (b) { b.textContent = full ? t("mx.dock") : t("mx.full"); b.setAttribute("aria-pressed", full ? "true" : "false"); }
      host.layout();
    }

    function dbText(db) { return host.dbTxt(db); }
    function trName(tr) { return tr.name || t("track.default", { n: "" }); }

    function render() {
      if (!open || !box) return;
      var p = host.proj(), keep = document.activeElement && box.contains(document.activeElement) ? focusKey(document.activeElement) : "";
      strips.innerHTML = "";
      if (!p) { strips.appendChild(el("p", "hint small", t("empty.hint"))); return; }
      var trs = host.tracks(), rt = C.routing(trs), aud = C.audibleIn(trs, rt);
      if (selected && !trs.some(function (x) { return x.id === selected; })) selected = "";
      if (!selected) selected = host.selTrack() || (trs[0] ? trs[0].id : "");
      trs.forEach(function (tr) { strips.appendChild(strip(tr, trs, rt, aud)); });
      strips.appendChild(masterStrip(p));
      if (keep) refocus(keep);
    }
    // the control that had the focus gets it back after a render
    function focusKey(n) {
      var s = n.closest(".mx-strip"), k = n.getAttribute("data-k");
      return s && k ? s.getAttribute("data-t") + "|" + k : "";
    }
    function refocus(key) {
      var i = key.indexOf("|"), s = strips.querySelector('.mx-strip[data-t="' + key.slice(0, i) + '"]');
      var n = s && s.querySelector('[data-k="' + key.slice(i + 1) + '"]');
      if (n) n.focus();
    }

    function strip(tr, trs, rt, aud) {
      var s = el("div", "mx-strip" + (tr.bus === 1 ? " bus" : "") + (tr.id === selected ? " sel" : "") + (aud[tr.id] ? "" : " silent"));
      s.setAttribute("data-t", tr.id);
      s.style.setProperty("--tc", tr.rgb || tr.color);
      if (rt.depth[tr.id]) s.style.setProperty("--depth", String(Math.min(rt.depth[tr.id], 4)));
      var nm = el("button", "mx-name");
      nm.type = "button"; nm.setAttribute("data-k", "name");
      nm.appendChild(el("span", "dot"));
      nm.appendChild(el("span", "mx-lbl", trName(tr)));
      setLabel(nm, trName(tr) + (tr.bus === 1 ? " · " + t("track.folder") : ""));
      nm.addEventListener("click", function () { select(tr.id); });
      s.appendChild(nm);
      s.appendChild(routeSel(tr, trs, rt));
      s.appendChild(fxList(tr.id, tr.fx, trName(tr)));
      s.appendChild(sendList(tr, trs));
      s.appendChild(panRow(tr));
      s.appendChild(body(tr.id, tr.vol, function (v, live) { host.setTrack(tr.id, { vol: v }, host.burst("vol" + tr.id, { live: true })); }, trName(tr), C.activeLane(tr, "vol")));
      var btns = el("div", "mx-btns");
      btns.appendChild(tog("ms m", "M", tr.mute, t("track.mute") + ": " + trName(tr), "m", function () { host.setTrack(tr.id, { mute: !tr.mute }, { live: true }); }));
      btns.appendChild(tog("ms s", "S", tr.solo, t("track.solo") + ": " + trName(tr), "s", function () { host.setTrack(tr.id, { solo: !tr.solo }, { live: true }); }));
      btns.appendChild(tog("ms r", "R", host.armed() === tr.id, t("track.arm") + ": " + trName(tr), "r", function () { host.arm(tr.id); }));
      if (host.tuner) {                              // D7: the tuner on this strip's sound
        var tu = el("button", "ms tu", "♪");
        tu.type = "button";
        setLabel(tu, t("tu.tuner") + ": " + trName(tr));
        tu.addEventListener("click", function () { host.tuner(tr.id); });
        btns.appendChild(tu);
      }
      s.appendChild(btns);
      return s;
    }
    function masterStrip(p) {
      var s = el("div", "mx-strip master" + (selected === "master" ? " sel" : ""));
      s.setAttribute("data-t", "master");
      var nm = el("button", "mx-name");
      nm.type = "button"; nm.setAttribute("data-k", "name");
      nm.appendChild(el("span", "mx-lbl", t("f.master")));
      nm.addEventListener("click", function () { select("master"); });
      s.appendChild(nm);
      var ld = el("button", "chip small mx-lufs", "LUFS");
      ld.type = "button"; ld.setAttribute("data-k", "lufs");
      setLabel(ld, t("ld.title"));
      ld.addEventListener("click", host.openLoudness);
      s.appendChild(ld);
      s.appendChild(fxList("master", p.fx, t("f.master")));
      s.appendChild(body("master", p.vol, function (v) { host.setProject({ vol: v }, host.burst("master", { live: true })); }, t("f.master"), null));
      return s;
    }
    function tog(cls, txt, on, label, k, fn) {
      var b = el("button", cls + (on ? " on" : ""), txt);
      b.type = "button"; b.setAttribute("data-k", k);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      setLabel(b, label);
      b.addEventListener("click", fn);
      return b;
    }
    // where the track plays to: the master or a folder (not itself, not one inside it)
    function routeSel(tr, trs, rt) {
      var w = el("div", "mx-route");
      var sel = el("select", "mx-out");
      sel.setAttribute("data-k", "out");
      setLabel(sel, t("mx.out") + ": " + trName(tr));
      var o = el("option", "", "→ " + t("f.master")); o.value = ""; sel.appendChild(o);
      function inside(id) { var x = id, d = 0; while (x && d < 20) { if (x === tr.id) return true; x = rt.par[x]; d++; } return false; }
      trs.forEach(function (x) {
        if (x.bus !== 1 || x.id === tr.id || inside(x.id)) return;
        var op = el("option", "", "→ " + trName(x)); op.value = x.id; sel.appendChild(op);
      });
      sel.value = rt.par[tr.id] || "";
      sel.addEventListener("change", function () {
        var v = sel.value;
        host.setTrack(tr.id, { par: v || undefined });
      });
      w.appendChild(sel);
      var fb = tog("chip small mx-bus", t("mx.folder"), tr.bus === 1, t("mx.folderL") + ": " + trName(tr), "bus", function () {
        host.setTrack(tr.id, { bus: tr.bus === 1 ? undefined : 1 });
      });
      w.appendChild(fb);
      return w;
    }
    // the effects: click opens the chain, the dot bypasses, drag reorders
    function fxList(key, items, label) {
      var w = el("div", "mx-fx");
      var ul = el("ul", "mx-slots");
      (items || []).forEach(function (x, i) {
        var li = el("li", "mx-slot" + (x.on ? "" : " off"));
        li.setAttribute("data-i", String(i));
        li.draggable = true;
        var pw = el("button", "mx-pw" + (x.on ? " on" : ""));
        pw.type = "button"; pw.setAttribute("data-k", "pw" + x.u);
        pw.setAttribute("aria-pressed", x.on ? "true" : "false");
        setLabel(pw, t("fx.on") + ": " + host.fxName(x.id));
        pw.addEventListener("click", function () {
          host.setChain(key, items.map(function (y) { return y.u === x.u ? Object.assign({}, y, { on: !y.on }) : y; }));
        });
        li.appendChild(pw);
        var b = el("button", "mx-slot-name", host.fxName(x.id));
        b.type = "button"; b.setAttribute("data-k", "fx" + x.u);
        setLabel(b, t("fx.open") + ": " + host.fxName(x.id) + " · " + label);
        b.addEventListener("click", function () { host.openFx(key); });
        li.appendChild(b);
        li.addEventListener("dragstart", function (e) {
          dragFx = { key: key, i: i };
          try { e.dataTransfer.setData("text/plain", "fx"); e.dataTransfer.effectAllowed = "move"; } catch (err) {}
        });
        li.addEventListener("dragover", function (e) { if (dragFx && dragFx.key === key) { e.preventDefault(); li.classList.add("over"); } });
        li.addEventListener("dragleave", function () { li.classList.remove("over"); });
        li.addEventListener("drop", function (e) {
          li.classList.remove("over");
          if (!dragFx || dragFx.key !== key) return;
          e.preventDefault();
          var from = dragFx.i; dragFx = null;
          moveFx(key, items, from, i);
        });
        li.addEventListener("dragend", function () { dragFx = null; });
        ul.appendChild(li);
      });
      w.appendChild(ul);
      var add = el("button", "mx-add", "+ " + t("fx.btn"));
      add.type = "button"; add.setAttribute("data-k", "fxadd");
      setLabel(add, t("fx.open") + ": " + label);
      add.addEventListener("click", function () { host.openFx(key); });
      w.appendChild(add);
      return w;
    }
    // a slot moves step by step; each step must be one the chain allows
    // (MIDI effects, the instrument and audio effects keep their order)
    function moveFx(key, items, from, to) {
      if (from === to) return;
      var list = items.slice(), d = to > from ? 1 : -1;
      for (var i = from; i !== to; i += d) {
        if (!host.fxMovable(list, i, d)) { host.showToast(t("mx.noMove")); return; }
        var tmp = list[i]; list[i] = list[i + d]; list[i + d] = tmp;
      }
      host.setChain(key, list);
    }
    // sends: target, level, pre/post, remove; a new one to any track that makes no loop
    function sendList(tr, trs) {
      var w = el("div", "mx-sends");
      (tr.snd || []).forEach(function (q) {
        var to = trs.filter(function (x) { return x.id === q.to; })[0];
        if (!to) return;
        var row = el("div", "mx-send");
        row.appendChild(el("span", "mx-send-to", "→ " + trName(to)));
        var r = el("input", "mx-send-vol");
        r.type = "range"; r.min = String(C.VOL_MIN); r.max = String(C.VOL_MAX); r.step = "0.5"; r.value = String(q.vol);
        r.setAttribute("data-k", "snd" + q.to);
        setLabel(r, t("mx.send") + " → " + trName(to) + ": " + dbText(q.vol));
        r.addEventListener("input", function () {
          var v = parseFloat(r.value);
          setLabel(r, t("mx.send") + " → " + trName(to) + ": " + dbText(v));
          setSend(tr, q.to, { vol: v }, host.burst("snd" + tr.id + q.to, { live: true }));
        });
        row.appendChild(r);
        var pre = el("button", "mx-pre" + (q.pre ? " on" : ""), q.pre ? t("mx.pre") : t("mx.post"));
        pre.type = "button"; pre.setAttribute("data-k", "pre" + q.to);
        pre.setAttribute("aria-pressed", q.pre ? "true" : "false");
        setLabel(pre, t("mx.preL") + " → " + trName(to));
        pre.addEventListener("click", function () { setSend(tr, q.to, { pre: !q.pre }); });
        row.appendChild(pre);
        var x = el("button", "mx-x", "×");
        x.type = "button"; x.setAttribute("data-k", "sx" + q.to);
        setLabel(x, t("mx.sendDel") + " → " + trName(to));
        x.addEventListener("click", function () {
          host.setTrack(tr.id, { snd: (tr.snd || []).filter(function (y) { return y.to !== q.to; }) });
        });
        row.appendChild(x);
        w.appendChild(row);
      });
      if ((tr.snd || []).length < C.MAX_SENDS) {
        var sel = el("select", "mx-send-add");
        sel.setAttribute("data-k", "sadd");
        setLabel(sel, t("mx.sendAdd") + ": " + trName(tr));
        var o = el("option", "", "+ " + t("mx.send")); o.value = ""; sel.appendChild(o);
        trs.forEach(function (x) {
          if (x.id === tr.id || (tr.snd || []).some(function (y) { return y.to === x.id; }) || makesLoop(trs, tr, x.id)) return;
          var op = el("option", "", "→ " + trName(x)); op.value = x.id; sel.appendChild(op);
        });
        if (sel.options.length > 1) {
          sel.addEventListener("change", function () {
            if (!sel.value) return;
            host.setTrack(tr.id, { snd: (tr.snd || []).concat([{ to: sel.value, vol: 0, pan: 0 }]) });
          });
          w.appendChild(sel);
        }
      }
      return w;
    }
    function makesLoop(trs, tr, to) {
      var trial = trs.map(function (x) { return x.id === tr.id ? Object.assign({}, x, { snd: (x.snd || []).concat([{ to: to, vol: 0, pan: 0 }]) }) : x; });
      var rt = C.routing(trial);
      return !(rt.snd[tr.id] || []).some(function (q) { return q.to === to; });
    }
    function setSend(tr, to, fields, opts) {
      host.setTrack(tr.id, { snd: (tr.snd || []).map(function (q) { return q.to === to ? Object.assign({}, q, fields) : q; }) }, opts);
    }
    function panRow(tr) {
      var w = el("div", "mx-pan");
      var p = el("input", "mx-panr");
      p.type = "range"; p.min = "-100"; p.max = "100"; p.step = "1"; p.value = String(tr.pan);
      p.setAttribute("data-k", "pan");
      setLabel(p, t("f.pan") + ": " + host.panTxt(tr.pan));
      p.addEventListener("input", function () {
        var v = parseInt(p.value, 10);
        setLabel(p, t("f.pan") + ": " + host.panTxt(v));
        host.setTrack(tr.id, { pan: v }, host.burst("pan" + tr.id, { live: true }));
      });
      p.addEventListener("dblclick", function () { host.setTrack(tr.id, { pan: 0 }, { live: true }); });
      w.appendChild(p);
      var wd = el("input", "mx-width");
      var wv = isFinite(tr.w) ? tr.w : 100;
      wd.type = "range"; wd.min = "0"; wd.max = "200"; wd.step = "1"; wd.value = String(wv);
      wd.setAttribute("data-k", "w");
      setLabel(wd, t("mx.width") + ": " + wv + " %");
      // width changes the graph (a splitter): the song plays on from where it is
      wd.addEventListener("change", function () { host.setTrack(tr.id, { w: parseInt(wd.value, 10) }); });
      w.appendChild(wd);
      var ph = tog("mx-ph", "Ø", tr.ph === 1, t("mx.phase") + ": " + trName(tr), "ph", function () { host.setTrack(tr.id, { ph: tr.ph === 1 ? undefined : 1 }, { live: true }); });
      w.appendChild(ph);
      return w;
    }
    // meter + fader + the value
    function body(id, vol, set, label, lane) {
      var w = el("div", "mx-body");
      var cv = el("canvas", "mx-meter");
      cv.width = 14; cv.height = 160;
      cv.setAttribute("aria-hidden", "true");
      w.appendChild(cv);
      var led = el("button", "mx-clip");
      led.type = "button"; led.setAttribute("data-k", "clip");
      setLabel(led, t("mx.clipReset"));
      led.addEventListener("click", function () { if (lv[id]) lv[id].clip = false; led.classList.remove("on"); });
      if (lv[id] && lv[id].clip) led.classList.add("on");
      var f = el("input", "mx-fader" + (lane ? " auto" : ""));
      f.type = "range"; f.min = String(C.VOL_MIN); f.max = String(C.VOL_MAX); f.step = "0.5"; f.value = String(vol);
      f.setAttribute("data-k", "vol");
      f.setAttribute("aria-orientation", "vertical");
      setLabel(f, t("track.vol") + ": " + label + " " + dbText(vol) + (lane ? " (" + t("au.auto") + ")" : ""));
      var out = el("output", "mx-db", dbText(vol));
      f.addEventListener("input", function () {
        var v = parseFloat(f.value);
        out.textContent = dbText(v);
        setLabel(f, t("track.vol") + ": " + label + " " + dbText(v));
        set(v);
      });
      f.addEventListener("dblclick", function () { f.value = "0"; out.textContent = dbText(0); set(0); });
      w.appendChild(f);
      var col = el("div", "mx-foot");
      col.appendChild(led);
      col.appendChild(out);
      var wrap = el("div", "mx-col");
      wrap.appendChild(w);
      wrap.appendChild(col);
      return wrap;
    }

    // ---------- Meters ----------
    function levelOf(an) {
      if (!an) return null;
      if (!buf || buf.length !== an.fftSize) buf = new Float32Array(an.fftSize);
      an.getFloatTimeDomainData(buf);
      var pk = 0, sum = 0;
      for (var i = 0; i < buf.length; i++) { var v = buf[i] < 0 ? -buf[i] : buf[i]; if (v > pk) pk = v; sum += buf[i] * buf[i]; }
      return { pk: pk, rms: Math.sqrt(sum / buf.length) };
    }
    function pos(g) {
      var db = g > 0 ? 20 * Math.log10(g) : DB_FLOOR;
      return Math.max(0, Math.min(1, (db - DB_FLOOR) / (DB_TOP - DB_FLOOR)));
    }
    function frame() {
      raf = 0;
      if (!open) return;
      var now = Date.now(), playing = host.isPlaying(), css = getComputedStyle(document.documentElement);
      var bg = css.getPropertyValue("--border").trim() || "#333";
      [].forEach.call(strips.querySelectorAll(".mx-strip"), function (s) {
        var id = s.getAttribute("data-t"), cv = s.querySelector(".mx-meter"), g = cv && cv.getContext && cv.getContext("2d");
        if (!g) return;
        var m = lv[id] || (lv[id] = { pk: 0, rms: 0, hold: 0, holdAt: 0, clip: false });
        var x = playing ? levelOf(id === "master" ? host.masterMeter() : host.meter(id)) : null;
        // falls about 20 dB a second
        m.pk = x ? Math.max(x.pk, m.pk * 0.85) : m.pk * 0.85;
        m.rms = x ? Math.max(x.rms, m.rms * 0.85) : m.rms * 0.85;
        if (m.pk >= m.hold || now - m.holdAt > HOLD_MS) { m.hold = m.pk; m.holdAt = now; }
        if (x && x.pk >= 1) {
          m.clip = true;
          var led = s.querySelector(".mx-clip");
          if (led) led.classList.add("on");
        }
        var w = cv.width, h = cv.height;
        g.fillStyle = bg; g.fillRect(0, 0, w, h);
        var yr = Math.round(h * (1 - pos(m.rms))), yp = Math.round(h * (1 - pos(m.pk))), yh = Math.round(h * (1 - pos(m.hold)));
        g.fillStyle = "rgba(51,209,122,0.45)"; g.fillRect(0, yp, w, h - yp);           // peak
        g.fillStyle = m.pk >= 0.99 ? "#e01b24" : m.pk > 0.5 ? "#f6d32d" : "#33d17a";
        g.fillRect(0, yr, w, h - yr);                                                    // RMS
        if (m.hold > 0.001) { g.fillStyle = m.hold >= 1 ? "#e01b24" : "#ffffff"; g.fillRect(0, yh, w, 2); }
        var y0 = Math.round(h * (1 - pos(1)));                                          // the 0 dBFS line
        g.fillStyle = "rgba(255,255,255,0.35)"; g.fillRect(0, y0, w, 1);
      });
      raf = requestAnimationFrame(frame);
    }

    // ---------- Keys, selection ----------
    function select(id) {
      selected = id;
      if (id !== "master") host.selectTrack(id);
      [].forEach.call(strips.querySelectorAll(".mx-strip"), function (s) { s.classList.toggle("sel", s.getAttribute("data-t") === id); });
      var n = strips.querySelector('.mx-strip[data-t="' + id + '"] .mx-name');
      if (n) { n.focus(); n.scrollIntoView({ block: "nearest", inline: "nearest" }); }
    }
    function onKey(e) {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      var tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      var ids = [].map.call(strips.querySelectorAll(".mx-strip"), function (s) { return s.getAttribute("data-t"); });
      var i = ids.indexOf(selected), k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (k === "ArrowLeft" || k === "ArrowRight") {
        e.preventDefault();
        if (!ids.length) return;
        select(ids[Math.max(0, Math.min(ids.length - 1, (i < 0 ? 0 : i) + (k === "ArrowLeft" ? -1 : 1)))]);
      } else if ((k === "m" || k === "s") && selected && selected !== "master") {
        e.preventDefault();
        var tr = host.tracks().filter(function (x) { return x.id === selected; })[0];
        if (!tr) return;
        if (k === "m") host.setTrack(tr.id, { mute: !tr.mute }, { live: true });
        else host.setTrack(tr.id, { solo: !tr.solo }, { live: true });
        host.live((k === "m" ? t("track.mute") : t("track.solo")) + ": " + trName(tr) + " " + ((k === "m" ? !tr.mute : !tr.solo) ? t("mx.on") : t("mx.off")));
      } else if (k === "Escape") { e.preventDefault(); close(); }
    }

    // ---------- Open / close ----------
    function show() {
      if (!box) make();
      open = true;
      box.hidden = false;
      applyMode();
      render();
      host.pressed(true);
      if (!raf) raf = requestAnimationFrame(frame);
      var n = strips.querySelector(".mx-strip.sel .mx-name") || strips.querySelector(".mx-name");
      if (n) n.focus();
    }
    function close() {
      open = false;
      if (box) box.hidden = true;
      cancelAnimationFrame(raf); raf = 0;
      applyMode();
      host.pressed(false);
    }

    return {
      open: show, close: close, toggle: function () { if (open) close(); else show(); },
      isOpen: function () { return open; },
      changed: function () { if (!open) return; if (busy) pending = true; else render(); },
      mode: mode
    };
  }

  root.StudioMixer = StudioMixer;
})(typeof window !== "undefined" ? window : this);
