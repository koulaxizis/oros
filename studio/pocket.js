/* orOS Studio — Pocket (POCKET-1 P1, v1.0.0)
 *
 * Studio on a phone: a drum kit on pads, its steps four by four, patterns
 * A to H, a transport. Everything is written into the open project the
 * full Studio shows (pocketcore.js: the grid on project.pk, MIDI clips on
 * the drum track), through the host's own edits, so undo, sync and the
 * full Studio see it as any other edit. "Full Studio" closes Pocket.
 *
 * Sound: the kit is a sample pack of koulaxizis/oros-sounds (sounds.js,
 * kept on the device after the first download) played by sfz.js on plain
 * buffer sources: no audio worklet, so no gaps on Android (PHONE-1).
 * A pattern loops on Pocket's own clock (look-ahead scheduling); "Play
 * the song" uses the full Studio's transport.
 *
 * Loaded on first use (studio.js lazyScript).
 * window.StudioPocket(host) → { open, close, isOpen, changed }
 */
(function (root) {
  "use strict";

  var S = {
    en: {
      gm36: "Kick", gm37: "Rim", gm38: "Snare", gm39: "Clap", gm41: "Low tom", gm42: "Closed hat", gm45: "Mid tom", gm46: "Open hat", gm48: "High tom", gm49: "Crash", gm51: "Ride", gm70: "Shaker",
      pkTitle: "Pocket", full: "Full Studio", fullShort: "Full", pkMore: "More", undo: "Undo", play: "Play the pattern", stop: "Stop",
      rec: "Record the pads", recOn: "Recording: what you play on the pads is written into the pattern",
      pads: "Pads", pkSteps: "Steps", keys: "Keys", stepsFor: "Steps of {name}", step: "{name}, step {n}",
      stepOn: "{name}, step {n}, strength {v}", pat: "Pattern {l}", patUsed: "Pattern {l}, has a beat",
      start: "Start a beat", startHint: "Pocket writes the beat into this song as MIDI on a drum track. The full Studio opens it as it is.",
      newSong: "New song", openSongs: "Songs", playSong: "Play the whole song", pkKit: "Kit", pkBpm: "Tempo",
      tap: "Tap", swing: "Swing", len: "Steps in pattern {l}", copyTo: "Copy pattern {l} to", clear: "Clear pattern {l}",
      cleared: "Pattern {l} cleared", copied: "Pattern {from} copied to {to}", loading: "Downloading {name}…",
      noKit: "{name} could not be downloaded. The built-in drums play until it can.", ready: "{name} is ready",
      hint: "Tap a step to set it, hold it to change how strong it is. On a pad, higher is louder.",
      page: "Steps {a} to {b}", sub: "{kit} · {bpm} BPM · swing {sw}%", pos: "{l} · {bar}/{bars}",
      close: "Close", tooBig: "This pattern cannot hold more.", bars: "bar", noAudio: "This browser cannot play sound."
    },
    el: {
      gm36: "Μπότα", gm37: "Rim", gm38: "Ταμπούρο", gm39: "Παλαμάκια", gm41: "Χαμηλό τομ", gm42: "Κλειστό hi-hat", gm45: "Μεσαίο τομ", gm46: "Ανοιχτό hi-hat", gm48: "Ψηλό τομ", gm49: "Crash", gm51: "Ride", gm70: "Shaker",
      pkTitle: "Τσέπη", full: "Πλήρες Studio", fullShort: "Πλήρες", pkMore: "Περισσότερα", undo: "Αναίρεση", play: "Παίξε το pattern", stop: "Στοπ",
      rec: "Ηχογράφηση από τα pads", recOn: "Ηχογράφηση: ό,τι παίζεις στα pads γράφεται στο pattern",
      pads: "Pads", pkSteps: "Βήματα", keys: "Πλήκτρα", stepsFor: "Βήματα για: {name}", step: "{name}, βήμα {n}",
      stepOn: "{name}, βήμα {n}, ένταση {v}", pat: "Pattern {l}", patUsed: "Pattern {l}, έχει beat",
      start: "Ξεκίνα ένα beat", startHint: "Η Τσέπη γράφει το beat σε αυτό το τραγούδι ως MIDI σε κανάλι ντραμς. Το πλήρες Studio το ανοίγει όπως είναι.",
      newSong: "Νέο τραγούδι", openSongs: "Τραγούδια", playSong: "Παίξε όλο το τραγούδι", pkKit: "Kit", pkBpm: "Tempo",
      tap: "Χτύπα", swing: "Swing", len: "Βήματα στο pattern {l}", copyTo: "Αντιγραφή του pattern {l} στο", clear: "Άδειασε το pattern {l}",
      cleared: "Το pattern {l} άδειασε", copied: "Το pattern {from} αντιγράφηκε στο {to}", loading: "Λήψη: {name}…",
      noKit: "Δεν ήταν δυνατή η λήψη: {name}. Παίζουν τα ενσωματωμένα ντραμς μέχρι να γίνει.", ready: "Έτοιμο: {name}",
      hint: "Πάτα ένα βήμα για να το βάλεις, κράτα το για να αλλάξεις πόσο δυνατά χτυπά. Σε ένα pad, όσο πιο ψηλά πατάς τόσο πιο δυνατά.",
      page: "Βήματα {a} έως {b}", sub: "{kit} · {bpm} BPM · swing {sw}%", pos: "{l} · {bar}/{bars}",
      close: "Κλείσιμο", tooBig: "Αυτό το pattern δεν χωράει άλλα.", bars: "μπάρα", noAudio: "Αυτός ο browser δεν μπορεί να παίξει ήχο."
    }
  };
  var DEFAULT_KIT = "kit-boom";
  var GM = [36, 37, 38, 39, 41, 42, 45, 46, 48, 49, 51, 70];   // General MIDI drums, names in S (gm<key>)
  var LOOKAHEAD = 0.12, TICK = 25, HOLD_MS = 450;
  var HOLD_LEVELS = [9, 5, 3];                       // a long press walks through these

  function StudioPocket(host) {
    var P = root.StudioPocketCore, SND = root.StudioSounds, SFZ = root.StudioSfz, M = root.StudioMidi;
    var lang = host.lang() === "el" ? "el" : "en";
    var box = null, isOpen = false, mode = "pads", sel = 36, page = 0, rec = false;
    var clock = null, raf = 0, bus = null, queued = "", taps = [];
    var kitTold = {};

    function t(k, p) {
      var s = (S[lang] && S[lang][k]) || S.en[k] || k;
      if (p) Object.keys(p).forEach(function (x) { s = s.split("{" + x + "}").join(String(p[x])); });
      return s;
    }
    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
    function btn(cls, text, label, fn) {
      var b = el("button", cls, text);
      b.type = "button";
      if (label) host.setLabel(b, label);
      if (fn) b.addEventListener("click", fn);
      return b;
    }
    // icons as DOM nodes: [tag, attributes] per shape, all fixed in this file
    var NS = "http://www.w3.org/2000/svg", FILL = { fill: "currentColor" };
    function svg(shapes) {
      var s = document.createElementNS(NS, "svg");
      s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
      shapes.forEach(function (sh) {
        var e = document.createElementNS(NS, sh[0]), a = Object.assign({}, sh[2] || FILL, sh[1]);
        Object.keys(a).forEach(function (k) { e.setAttribute(k, a[k]); });
        s.appendChild(e);
      });
      return s;
    }
    var ICON = {
      play: [["path", { d: "M7 4l13 8-13 8z" }]],
      stop: [["rect", { x: 6, y: 6, width: 12, height: 12, rx: 1.5 }]],
      rec: [["circle", { cx: 12, cy: 12, r: 7 }]],
      undo: [["path", { d: "M9 7H4V2M4 7a9 9 0 1 1-1 7" }, { fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round" }]],
      more: [["circle", { cx: 5, cy: 12, r: 2 }], ["circle", { cx: 12, cy: 12, r: 2 }], ["circle", { cx: 19, cy: 12, r: 2 }]]
    };

    // ---------- the project's beat ----------
    function proj() { return host.proj(); }
    function pk() { var p = proj(); return p ? P.norm(p.pk) : null; }
    function kitInfo(id) { return SND.find ? SND.find(id) : null; }
    function kitName(id) {
      var k = kitInfo(id);
      if (!k) return id;
      return (lang !== "en" && k.names && k.names[lang]) || k.name;
    }
    function kits() { return (SND.list ? SND.list() : []).filter(function (k) { return k.kind === "drums" && /^kit-/.test(k.id); }); }
    // the sounds of the kit, in key order: [{ key, name }]
    function lanes(x) {
      var k = x ? kitInfo(x.k) : null, d = k && k.drums, out = [];
      if (d) Object.keys(d).forEach(function (key) { out.push({ key: +key, name: d[key][lang] || d[key].en }); });
      else GM.forEach(function (key) { out.push({ key: key, name: t("gm" + key) }); });
      return out.sort(function (a, b) { return a.key - b.key; });
    }
    function laneName(x, key) { var l = lanes(x).filter(function (q) { return q.key === key; })[0]; return l ? l.name : String(key); }
    // every change goes through here: the host writes pk and the clips (one undo step)
    function write(next, opts) {
      if (!next) { host.toast(t("tooBig")); return; }
      host.apply(next, opts || {});
      render();
    }

    // ---------- sound ----------
    function out() {
      var a = host.audio();
      if (!a) return null;
      if (!bus) { bus = a.createGain(); bus.connect(host.output()); }
      return a;
    }
    function ensureKit(id) {
      var a = out();
      if (!a || !id || SND.get(id)) return;
      if (SND.state && SND.state(id) === "loading") return;
      host.live(t("loading", { name: kitName(id) }));
      SND.ensure(a, [id]).then(function () {
        if (SND.get(id)) host.toast(t("ready", { name: kitName(id) }));
        else if (!kitTold[id]) { kitTold[id] = 1; host.toast(t("noKit", { name: kitName(id) })); }
      }, function () { if (!kitTold[id]) { kitTold[id] = 1; host.toast(t("noKit", { name: kitName(id) })); } });
    }
    function hit(key, vel, when) {
      var a = out(), x = pk();
      if (!a) return;
      var inst = x ? SND.get(x.k) : null, at = Math.max(when || 0, a.currentTime);
      try {
        if (inst) SFZ.playNote(a, bus, inst, key, vel, at, 0.1, 1);
        else if (M) M.playNote(a, bus, "drums", key, vel, at, 0.1, 1);
      } catch (e) { /* a sound that cannot start is skipped */ }
    }

    // ---------- the pattern clock ----------
    function playing() { return !!clock; }
    function start() {
      var a = out();
      if (!a) { host.toast(t("noAudio")); return; }
      host.stopSong();
      host.resume();
      var x = pk();
      if (x) ensureKit(x.k);
      clock = { l: x ? x.cur : "A", i: 0, next: a.currentTime + 0.06, t0: a.currentTime + 0.06, seen: [] };
      clock.timer = setInterval(tick, TICK);
      tick();
      raf = requestAnimationFrame(frame);
      renderTransport();
    }
    function stop() {
      if (!clock) return;
      clearInterval(clock.timer); cancelAnimationFrame(raf);
      clock = null; queued = "";
      renderTransport(); markStep(-1);
    }
    function tick() {
      var a = host.audio(), x = pk(), p = proj();
      if (!a || !x || !p || !clock) { stop(); return; }
      while (clock.next < a.currentTime + LOOKAHEAD) {
        var len = P.lenOf(x, clock.l), d = P.stepSec(p.bpm), i = clock.i;
        if (i === 0 && queued) { clock.l = queued; queued = ""; len = P.lenOf(x, clock.l); renderPats(); }
        var at = clock.next + (i % 2 ? d * x.sw / 100 : 0), pat = P.pat(x, clock.l) || {};
        Object.keys(pat).forEach(function (key) { var c = pat[key].charAt(i); if (c && c !== ".") hit(+key, P.VEL[+c], at); });
        clock.seen.push([at, clock.l, i]);
        if (clock.seen.length > 64) clock.seen.shift();
        clock.i = (i + 1) % len;
        if (clock.i === 0) clock.start = clock.next + d;
        clock.next += d;
      }
    }
    // the step heard now (the output's own delay taken into account)
    function heard() {
      var a = host.audio();
      if (!a || !clock) return null;
      var now = a.currentTime - (a.outputLatency || a.baseLatency || 0), last = null;
      clock.seen.forEach(function (s) { if (s[0] <= now) last = s; });
      return last;
    }
    function frame() {
      if (!clock) return;
      var h = heard();
      markStep(h ? h[2] : -1, h ? h[1] : "");
      raf = requestAnimationFrame(frame);
    }

    // ---------- building ----------
    function make() {
      box = el("div", "pk");
      box.id = "pocket";
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-modal", "true");
      host.setLabel(box, t("pkTitle"));
      box.hidden = true;
      document.body.appendChild(box);
      box.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    }
    function render() {
      if (!box || !isOpen) return;
      // the More sheet keeps its own labels, so it stays open across a re-render
      var sheet = box.querySelector(".pk-sheet");
      draw();
      if (sheet) box.appendChild(sheet);
    }
    function draw() {
      var x = pk(), p = proj(), keep = box.querySelector(".pk-strip, .pk-big");
      box.innerHTML = "";
      box.appendChild(head(x, p));
      if (!x) { box.appendChild(empty(p)); return; }
      if (!lanes(x).some(function (l) { return l.key === sel; })) sel = lanes(x)[0].key;
      box.appendChild(pats(x));
      box.appendChild(tabs());
      var main = el("div", "pk-main");
      if (mode === "steps") { main.appendChild(soundChips(x)); main.appendChild(bigSteps(x)); main.appendChild(el("p", "pk-hint", t("hint"))); }
      else { main.appendChild(padGrid(x)); main.appendChild(strip(x)); }
      box.appendChild(main);
      box.appendChild(transport(x, p));
      if (keep && clock) { var h = heard(); markStep(h ? h[2] : -1, h ? h[1] : ""); }
    }
    function head(x, p) {
      var h = el("div", "pk-head"), tx = el("div", "pk-titles");
      tx.appendChild(el("h1", "pk-name", p ? p.name : t("pkTitle")));
      if (x && p) tx.appendChild(el("span", "pk-sub", t("sub", { kit: kitName(x.k), bpm: Math.round(p.bpm), sw: x.sw })));
      h.appendChild(tx);
      var u = btn("pk-icon", "", t("undo"), function () { host.undo(); });
      u.appendChild(svg(ICON.undo));
      var m = btn("pk-icon", "", t("pkMore"), more);
      m.appendChild(svg(ICON.more));
      h.appendChild(u); h.appendChild(m);
      h.appendChild(btn("pk-full", t("fullShort"), t("full"), function () { close(true); }));
      return h;
    }
    function empty(p) {
      var e = el("div", "pk-empty");
      e.appendChild(el("p", "", t("startHint")));
      e.appendChild(btn("pk-go", t("start"), null, function () { begin(DEFAULT_KIT); }));
      if (p) e.appendChild(btn("pk-chip", t("newSong"), null, function () { host.newSong(); begin(DEFAULT_KIT); }));
      e.appendChild(btn("pk-chip", t("openSongs"), null, function () { close(true); host.openSongs(); }));
      return e;
    }
    // a beat in this song: the drum track first (the host makes it), then the grid
    function begin(kit) {
      if (!host.ensureProject()) return;
      var tr = host.drumTrack(kit, kitName(kit));
      if (!tr) return;
      write(P.make(kit, tr));
      ensureKit(kit);
    }
    function pats(x) {
      var row = el("div", "pk-pats");
      row.setAttribute("role", "group");
      P.LETTERS.split("").forEach(function (l) {
        var on = l === (clock ? clock.l : x.cur), b = btn("pk-pat" + (on ? " on" : "") + (P.pat(x, l) ? " used" : "") + (queued === l ? " next" : ""), l,
          P.pat(x, l) ? t("patUsed", { l: l }) : t("pat", { l: l }));
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.addEventListener("click", function () {
          var y = pk();
          if (!y) return;
          if (clock && l !== clock.l) { queued = l; }        // a playing pattern changes at its end
          if (l !== y.cur) write(Object.assign({}, y, { cur: l }), { merge: true });
          else render();
        });
        row.appendChild(b);
      });
      return row;
    }
    function renderPats() { if (box && isOpen) { var r = box.querySelector(".pk-pats"), x = pk(); if (r && x) r.replaceWith(pats(x)); } }
    function tabs() {
      var row = el("div", "pk-tabs");
      row.setAttribute("role", "tablist");
      [["pads", t("pads")], ["steps", t("pkSteps")]].forEach(function (m) {
        var b = btn("pk-tab" + (mode === m[0] ? " on" : ""), m[1], null, function () { mode = m[0]; host.pref("pkMode", mode); render(); });
        b.setAttribute("role", "tab");
        b.setAttribute("aria-selected", mode === m[0] ? "true" : "false");
        row.appendChild(b);
      });
      return row;
    }
    // pads: a tap plays (higher on the pad = louder) and picks the sound; while recording it is written
    function padGrid(x) {
      var g = el("div", "pk-pads");
      lanes(x).forEach(function (q) {
        var b = btn("pk-pad" + (q.key === sel ? " on" : ""), q.name);
        b.addEventListener("pointerdown", function (e) {
          e.preventDefault();
          var r = b.getBoundingClientRect(), y = r.height ? 1 - (e.clientY - r.top) / r.height : 0.7;
          var vel = Math.round(40 + Math.max(0, Math.min(1, y)) * 87);
          host.resume();
          hit(q.key, vel);
          if (rec && clock) recordHit(q.key, vel);
          if (sel !== q.key) { sel = q.key; markPads(); renderStrip(); }
        });
        b.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); hit(q.key, 100); sel = q.key; markPads(); renderStrip(); } });
        b.setAttribute("data-k", String(q.key));
        g.appendChild(b);
      });
      return g;
    }
    function markPads() { if (!box) return; box.querySelectorAll(".pk-pad").forEach(function (b) { b.classList.toggle("on", +b.getAttribute("data-k") === sel); }); }
    function recordHit(key, vel) {
      var a = host.audio(), x = pk(), p = proj();
      if (!a || !x || !p || !clock) return;
      var now = a.currentTime - (a.outputLatency || a.baseLatency || 0), cur = null;
      clock.seen.forEach(function (s) { if (s[0] <= now + P.stepSec(p.bpm) / 2) cur = s; });
      if (!cur) return;
      var i = P.nearestStep(now - cur[0] + cur[2] * P.stepSec(p.bpm), p.bpm, P.lenOf(x, cur[1]));
      write(P.setStep(x, cur[1], key, i, P.lvlOf(vel)), { merge: true, live: true });
    }
    // the selected sound's steps under the pads (small, tappable)
    function strip(x) {
      var w = el("div", "pk-strip-box");
      w.appendChild(el("span", "pk-label", t("stepsFor", { name: laneName(x, sel) })));
      var s = el("div", "pk-strip"), len = P.lenOf(x, x.cur), name = laneName(x, sel);
      s.style.setProperty("--n", String(Math.min(16, len)));
      for (var i = 0; i < len; i++) s.appendChild(stepBtn(x, i, name, "pk-cell"));
      w.appendChild(s);
      return w;
    }
    function renderStrip() { var o = box && box.querySelector(".pk-strip-box"), x = pk(); if (o && x) o.replaceWith(strip(x)); }
    function soundChips(x) {
      var row = el("div", "pk-sounds");
      lanes(x).forEach(function (q) {
        var b = btn("pk-chip" + (q.key === sel ? " on" : "") + (/[1-9]/.test(P.laneOf(x, x.cur, q.key)) ? " used" : ""), q.name, null, function () { sel = q.key; hit(q.key, 100); render(); });
        b.setAttribute("aria-pressed", q.key === sel ? "true" : "false");
        row.appendChild(b);
      });
      return row;
    }
    // four by four big steps of the selected sound; a 32-step pattern has two pages
    function bigSteps(x) {
      var w = el("div", "pk-big-box"), len = P.lenOf(x, x.cur), pages = Math.ceil(len / 16), name = laneName(x, sel);
      if (page >= pages) page = 0;
      if (pages > 1) {
        var pr = el("div", "pk-pages");
        for (var k = 0; k < pages; k++) (function (k) {
          var b = btn("pk-chip" + (k === page ? " on" : ""), (k * 16 + 1) + "–" + Math.min(len, k * 16 + 16), t("page", { a: k * 16 + 1, b: Math.min(len, k * 16 + 16) }), function () { page = k; render(); });
          pr.appendChild(b);
        })(k);
        w.appendChild(pr);
      }
      var g = el("div", "pk-big");
      for (var i = page * 16; i < Math.min(len, page * 16 + 16); i++) g.appendChild(stepBtn(x, i, name, "pk-step"));
      w.appendChild(g);
      return w;
    }
    // one step: tap sets or clears; a long press changes the strength (9 → 5 → 3)
    function stepBtn(x, i, name, cls) {
      var v = P.stepAt(x, x.cur, sel, i), b = btn(cls + (v ? " on" : "") + (i % 4 === 0 ? " beat" : ""), cls === "pk-step" ? String(i + 1) : "",
        v ? t("stepOn", { name: name, n: i + 1, v: v }) : t("step", { name: name, n: i + 1 }));
      b.setAttribute("aria-pressed", v ? "true" : "false");
      b.setAttribute("data-i", String(i));
      if (v) b.style.setProperty("--v", String(0.35 + v / 9 * 0.65));
      var timer = 0, held = false;
      b.addEventListener("pointerdown", function () {
        held = false;
        timer = setTimeout(function () {
          held = true;
          var y = pk(), cur = P.stepAt(y, y.cur, sel, i), k = HOLD_LEVELS.indexOf(cur), next = HOLD_LEVELS[(k + 1) % HOLD_LEVELS.length];
          if (navigator.vibrate) try { navigator.vibrate(12); } catch (e) {}
          hit(sel, P.VEL[next]);
          write(P.setStep(y, y.cur, sel, i, next));
        }, HOLD_MS);
      });
      var cancel = function () { clearTimeout(timer); };
      b.addEventListener("pointerup", cancel); b.addEventListener("pointerleave", cancel); b.addEventListener("pointercancel", cancel);
      b.addEventListener("click", function () {
        if (held) { held = false; return; }
        var y = pk();
        if (!y) return;
        var on = !P.stepAt(y, y.cur, sel, i);
        if (on && !clock) hit(sel, P.VEL[7]);
        write(P.toggle(y, y.cur, sel, i));
      });
      return b;
    }
    function markStep(i, l) {
      if (!box) return;
      var x = pk(), show = x && l === x.cur ? i : -1;
      box.querySelectorAll(".pk-cell, .pk-step").forEach(function (b) { b.classList.toggle("now", +b.getAttribute("data-i") === show); });
      var pos = box.querySelector(".pk-pos");
      if (pos && x) {
        var len = P.lenOf(x, l || x.cur), bars = Math.max(1, len / 16 * 4 | 0), per = len / bars;
        pos.textContent = t("pos", { l: l || x.cur, bar: i < 0 ? 1 : Math.floor(i / per) + 1, bars: bars });
      }
    }
    function transport(x, p) {
      var row = el("div", "pk-transport");
      var pl = btn("pk-play" + (clock ? " on" : ""), "", clock ? t("stop") : t("play"), function () { if (clock) stop(); else start(); });
      pl.appendChild(svg(clock ? ICON.stop : ICON.play));
      pl.setAttribute("aria-pressed", clock ? "true" : "false");
      var rc = btn("pk-rec" + (rec ? " on" : ""), "", t("rec"), function () {
        rec = !rec;
        if (rec) { host.live(t("recOn")); if (!clock) start(); }
        renderTransport();
      });
      rc.appendChild(svg(ICON.rec));
      rc.setAttribute("aria-pressed", rec ? "true" : "false");
      row.appendChild(pl); row.appendChild(rc);
      var info = el("div", "pk-info");
      info.appendChild(el("span", "pk-pos", t("pos", { l: x.cur, bar: 1, bars: Math.max(1, P.lenOf(x, x.cur) / 4 | 0) })));
      info.appendChild(el("span", "pk-sub", Math.round(p.bpm) + " BPM"));
      row.appendChild(info);
      return row;
    }
    function renderTransport() { var o = box && box.querySelector(".pk-transport"), x = pk(), p = proj(); if (o && x && p) o.replaceWith(transport(x, p)); }

    // ---------- More: kit, tempo, swing, length, copy, clear, the song ----------
    function more() {
      var x = pk(), p = proj();
      var sh = el("div", "pk-sheet"), card = el("div", "pk-card");
      sh.setAttribute("role", "dialog"); sh.setAttribute("aria-modal", "true");
      host.setLabel(sh, t("pkMore"));
      var done = function () { sh.remove(); };
      sh.addEventListener("click", function (e) { if (e.target === sh) done(); });
      card.appendChild(btn("pk-close", t("close"), null, done));
      if (x && p) {
        // kit
        var kl = el("label", "pk-row"), ks = el("select", "pk-sel");
        ks.id = "pk-kit";
        kl.appendChild(el("span", "", t("pkKit"))); kl.appendChild(ks);
        var list = kits();
        if (!list.some(function (k) { return k.id === x.k; })) list.unshift({ id: x.k, name: kitName(x.k) });
        list.forEach(function (k) { var o = el("option", "", (lang !== "en" && k.names && k.names[lang]) || k.name); o.value = k.id; ks.appendChild(o); });
        ks.value = x.k;
        ks.addEventListener("change", function () { var y = pk(); if (!y) return; ensureKit(ks.value); host.setKit(y.tr, ks.value, kitName(ks.value)); write(Object.assign({}, y, { k: ks.value })); });
        card.appendChild(kl);
        // tempo: − value + and tap
        var tr = el("div", "pk-row");
        tr.appendChild(el("span", "", t("pkBpm")));
        var val = el("span", "pk-val", String(Math.round(p.bpm)));
        var setBpm = function (b) { b = Math.max(40, Math.min(240, Math.round(b))); host.setBpm(b); val.textContent = String(b); };
        tr.appendChild(btn("pk-chip", "−", "−1", function () { setBpm(proj().bpm - 1); }));
        tr.appendChild(val);
        tr.appendChild(btn("pk-chip", "+", "+1", function () { setBpm(proj().bpm + 1); }));
        tr.appendChild(btn("pk-chip", t("tap"), null, function () {
          var now = performance.now();
          taps = taps.filter(function (q) { return now - q < 2500; }); taps.push(now);
          if (taps.length >= 3) { var d = (taps[taps.length - 1] - taps[0]) / (taps.length - 1); setBpm(60000 / d); }
        }));
        card.appendChild(tr);
        // swing
        var sl = el("label", "pk-row"), sw = el("input", "pk-range");
        sw.type = "range"; sw.min = "0"; sw.max = String(P.MAX_SW); sw.step = "1"; sw.value = String(x.sw); sw.id = "pk-swing";
        var swv = el("span", "pk-val", x.sw + "%");
        sl.appendChild(el("span", "", t("swing"))); sl.appendChild(sw); sl.appendChild(swv);
        sw.addEventListener("input", function () { var y = pk(); if (!y) return; swv.textContent = sw.value + "%"; write(Object.assign({}, y, { sw: +sw.value }), host.burst("pk-sw")); });
        card.appendChild(sl);
        // length of the pattern on screen
        var ll = el("label", "pk-row"), ls = el("select", "pk-sel");
        ls.id = "pk-len";
        P.LENS.forEach(function (n) { var o = el("option", "", String(n)); o.value = String(n); ls.appendChild(o); });
        ls.value = String(P.lenOf(x, x.cur));
        ll.appendChild(el("span", "", t("len", { l: x.cur }))); ll.appendChild(ls);
        ls.addEventListener("change", function () { var y = pk(); if (y) write(P.setLen(y, y.cur, +ls.value)); });
        card.appendChild(ll);
        // copy to, clear
        var cr = el("div", "pk-row pk-wrap");
        cr.appendChild(el("span", "", t("copyTo", { l: x.cur })));
        P.LETTERS.split("").filter(function (l) { return l !== x.cur; }).forEach(function (l) {
          cr.appendChild(btn("pk-chip small", l, null, function () { var y = pk(); if (!y) return; write(P.copyPat(y, y.cur, l)); host.toast(t("copied", { from: y.cur, to: l })); done(); }));
        });
        card.appendChild(cr);
        card.appendChild(btn("pk-chip wide", t("clear", { l: x.cur }), null, function () { var y = pk(); if (!y) return; write(P.clearPat(y, y.cur)); host.toast(t("cleared", { l: y.cur })); done(); }));
        card.appendChild(btn("pk-chip wide", t("playSong"), null, function () { stop(); done(); host.playSong(); }));
      }
      card.appendChild(btn("pk-chip wide", t("newSong"), null, function () { stop(); done(); host.newSong(); begin(DEFAULT_KIT); }));
      card.appendChild(btn("pk-chip wide", t("openSongs"), null, function () { stop(); done(); close(true); host.openSongs(); }));
      sh.appendChild(card);
      box.appendChild(sh);
      var f = card.querySelector("select, button"); if (f) f.focus();
    }

    // ---------- open / close ----------
    function open() {
      if (!box) make();
      isOpen = true;
      mode = host.pref("pkMode") === "steps" ? "steps" : "pads";
      box.hidden = false;
      document.documentElement.classList.add("pk-open");
      render();
      var x = pk();
      if (SND.catalog) SND.catalog().then(function () { if (isOpen) render(); });
      if (x) ensureKit(x.k);
      host.opened(true);
    }
    function close(byUser) {
      stop();
      rec = false;
      isOpen = false;
      if (box) box.hidden = true;
      document.documentElement.classList.remove("pk-open");
      host.opened(false, byUser);
    }
    function onKey(e) {
      if (!isOpen) return;
      if (e.key === "Escape") { var sh = box.querySelector(".pk-sheet"); if (sh) { sh.remove(); e.stopPropagation(); } }
      else if (e.key === " " && e.target === document.body) { e.preventDefault(); if (clock) stop(); else start(); }
    }
    document.addEventListener("keydown", onKey, true);

    return {
      open: open, close: close,
      isOpen: function () { return isOpen; },
      // the host's data changed (an undo, another device, the full Studio): show it again
      changed: function () { if (isOpen && !box.querySelector(".pk-sheet")) render(); }
    };
  }

  root.StudioPocket = StudioPocket;
})(typeof window !== "undefined" ? window : this);
