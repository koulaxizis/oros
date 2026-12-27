// ============================================================
// orOS — voicecmd.js (voice commands, VCMD-1, v1.0.0)
// ------------------------------------------------------------
// A shell component, loaded by shell.js on first use (Ctrl+Alt+Shift+/
// or the microphone in the command bar), never at start-up. One press
// listens to ONE command on this device: the microphone → Silero VAD →
// Whisper (montage/listen.js, the same engine and downloaded model as
// Notes' Dictate and the Assistant's voice input) → the words go into
// the command bar (commands/bar.js), where the person sees them and
// Enter runs them as if typed. Nothing is run by voice alone, nothing
// leaves the device, and no speech recognition API is used (rule 30).
// It listens only while its panel shows: it stops by itself 1.2 s
// after the person stops speaking, after 6 s of silence at the start,
// after 15 s in any case, or on Stop / Escape / a second press.
//   orosVoiceCmd.toggle(host)   host = { t(key, vars), lang(), bar(text),
//                               listen() → Promise<OrosListen> }
//   orosVoiceCmd.busy()         true while listening or writing
// Pure parts (the panel's state text, the line cleaned for the bar)
// are unit-tested in node (tests/voicecmd.test.js).
// ============================================================
(function (root) {
  "use strict";

  var VER = "1.0.0";
  var OPTS = { waitFirst: 6000, waitAfter: 1200, maxMs: 15000 };

  // ---------- 1. Pure ----------
  // Whisper's line for the command bar: one line, no trailing full
  // stop (Whisper ends sentences with one; "dentist tomorrow 10." would
  // read the dot as part of the time), no "[music]"-style tags, ≤ 300.
  function clean(text) {
    var s = String(text || "").replace(/\[[^\]]*\]|\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
    s = s.replace(/[.!…;·]+$/, "").trim();
    return s.slice(0, 300);
  }
  // The panel's message key for a listen.js state.
  function stateKey(st, heard) {
    if (st === "load") return "vcmd.loading";
    if (st === "speak") return "vcmd.hear";
    if (st === "write") return "vcmd.write";
    return heard ? "vcmd.more" : "vcmd.listen";
  }
  var pure = { VER: VER, OPTS: OPTS, clean: clean, stateKey: stateKey };
  if (typeof module !== "undefined" && module.exports) { module.exports = pure; return; }

  // ---------- 2. DOM ----------
  var doc = root.document, run = null, panel = null, said = "", hostNow = null, gen = 0;

  function micSvg() {
    var NS = "http://www.w3.org/2000/svg", s = doc.createElementNS(NS, "svg");
    [["width", "20"], ["height", "20"], ["viewBox", "0 0 24 24"], ["fill", "none"], ["stroke", "currentColor"], ["stroke-width", "2.2"],
     ["stroke-linecap", "round"], ["stroke-linejoin", "round"], ["aria-hidden", "true"]].forEach(function (a) { s.setAttribute(a[0], a[1]); });
    [["rect", { x: 9, y: 2, width: 6, height: 12, rx: 3 }], ["path", { d: "M5 11a7 7 0 0 0 14 0" }], ["line", { x1: 12, y1: 18, x2: 12, y2: 22 }]].forEach(function (p) {
      var e = doc.createElementNS(NS, p[0]);
      Object.keys(p[1]).forEach(function (k) { e.setAttribute(k, String(p[1][k])); });
      s.appendChild(e);
    });
    return s;
  }
  function el(tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function T(k, v) { return hostNow ? hostNow.t(k, v) : k; }
  function close() {
    if (panel) { panel.remove(); panel = null; }
    doc.removeEventListener("keydown", onKey, true);
  }
  function onKey(e) {
    if (e.key === "Escape" && panel) { e.preventDefault(); e.stopPropagation(); cancel(); }
  }
  // The panel: a microphone, what is happening, and one or two buttons.
  function show(msg, buttons, live) {
    if (!panel) {
      panel = el("div", "oros-vcmd");
      panel.id = "oros-vcmd";
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-label", T("vcmd.title"));
      panel.style.cssText =
        "position:fixed;left:50%;top:calc(64px + env(safe-area-inset-top,0px));transform:translateX(-50%);" +
        "z-index:1500;display:flex;align-items:center;gap:12px;flex-wrap:wrap;justify-content:center;" +
        "max-width:calc(100vw - 24px);box-sizing:border-box;padding:10px 14px;border-radius:14px;" +
        "background:var(--panel-bg);color:var(--text);border:1px solid var(--accent);box-shadow:0 10px 30px var(--shadow);font-size:14px;";
      doc.body.appendChild(panel);
      doc.addEventListener("keydown", onKey, true);
    }
    panel.textContent = "";
    var ic = el("span", "oros-vcmd-ic");
    ic.appendChild(micSvg());
    ic.style.cssText = "display:inline-flex;color:var(--accent);" + (live ? "animation:oros-vcmd-pulse 1.2s ease-in-out infinite;" : "");
    panel.appendChild(ic);
    var m = el("span", "oros-vcmd-msg", msg);
    m.setAttribute("aria-live", "polite");
    m.style.cssText = "min-width:0;overflow-wrap:anywhere;font-weight:600;";
    panel.appendChild(m);
    (buttons || []).forEach(function (b) {
      var x = el("button", "oros-vcmd-btn", b.label);
      x.type = "button";
      x.style.cssText = "min-height:36px;padding:0 14px;border-radius:10px;border:1px solid var(--border);cursor:pointer;font:inherit;" +
        (b.primary ? "background:var(--accent);color:var(--accent-ink,#111);border-color:var(--accent);" : "background:transparent;color:var(--text);");
      x.addEventListener("click", b.fn);
      panel.appendChild(x);
    });
    if (!doc.getElementById("oros-vcmd-css")) {
      var st = el("style");
      st.id = "oros-vcmd-css";
      st.textContent = "@keyframes oros-vcmd-pulse{0%,100%{opacity:1}50%{opacity:.35}}";
      doc.head.appendChild(st);
    }
    var first = panel.querySelector("button.oros-vcmd-btn");
    if (first && buttons && buttons.some(function (b) { return b.focus; })) first.focus();
  }
  function cancel() {
    gen++;                                    // a late state of this run says nothing
    if (run) { var r = run; run = null; try { r.cancel(); } catch (e) {} }
    said = "";
    close();
  }
  function stop() {
    if (run) { try { run.stop(); } catch (e) {} show(T("vcmd.write"), [{ label: T("vcmd.cancel"), fn: cancel }], false); }
  }
  function begin(L, model) {
    said = "";
    var A = root.MontageASR, my = ++gen;
    run = L.start({
      lang: A && A.speakLang ? A.speakLang(hostNow.lang()) : hostNow.lang(),
      langs: A && A.SPEAK_AUTO, model: model,
      waitFirst: OPTS.waitFirst, waitAfter: OPTS.waitAfter, maxMs: OPTS.maxMs,
      onState: function (st, info) {
        if (my !== gen) return;
        if (st === "load") { show(T("vcmd.loading", { p: Math.round((info || 0) * 100) }), [{ label: T("vcmd.cancel"), fn: cancel }], false); return; }
        if (st === "done" || st === "error") {
          var line = clean(said), h = hostNow;
          run = null;
          close();
          if (st === "error") { h.toast(T(info === "denied" ? "vcmd.denied" : info === "nomic" ? "vcmd.nomic" : info === "net" ? "vcmd.net" : "vcmd.fail")); return; }
          if (!line) { h.toast(T("vcmd.none")); return; }
          h.bar(line);
          return;
        }
        show(T(stateKey(st, !!said)), [{ label: T("vcmd.stop"), fn: stop, primary: true }, { label: T("vcmd.cancel"), fn: cancel }], st === "listen" || st === "speak");
      },
      onText: function (text) { if (my !== gen) return; said = L.joinText ? L.joinText(said, text) : (said ? said + " " : "") + text; }
    });
  }
  function toggle(host) {
    hostNow = host;
    if (run) { stop(); return; }
    if (panel) { cancel(); return; }
    if (!root.navigator.mediaDevices || !root.navigator.mediaDevices.getUserMedia) { host.toast(T("vcmd.nomic")); return; }
    show(T("vcmd.loading0"), [{ label: T("vcmd.cancel"), fn: cancel }], false);
    host.listen().then(function (L) {
      if (!panel) return;                                    // cancelled meanwhile
      if (!L.can()) { close(); host.toast(T("vcmd.nomic")); return; }
      var A = root.MontageASR, V = root.OrosVAD;
      return Promise.resolve(A.pick ? A.pick() : (A.preferred ? A.preferred() : "base")).then(function (model) {
        if (A.setPreferred) A.setPreferred(model);
        return Promise.all([A.ready(model), V.ready(), model]);
      }).then(function (r) {
        if (!panel) return;
        var model = r[2];
        if (r[0] && r[1]) { begin(L, model); return; }
        // the first time: say how much comes down, once, before it does
        var mb = Math.round((r[0] ? 0 : A.mbOf(model)) + (r[1] ? 0 : V.MB) + (A.rtMbOf ? A.rtMbOf(model) : A.RUNTIME_MB));
        show(T("vcmd.need", { mb: mb }), [
          { label: T("vcmd.go"), primary: true, focus: true, fn: function () { begin(L, model); } },
          { label: T("vcmd.cancel"), fn: cancel }
        ], false);
      });
    }).catch(function () { close(); host.toast(T("vcmd.fail")); });
  }

  root.orosVoiceCmd = { VER: VER, toggle: toggle, busy: function () { return !!run; }, clean: clean };
})(typeof window !== "undefined" ? window : this);
