// ============================================================
// orOS — nowplaying.js: one «Now playing» chip for Music, Radio and
// Podcasts (AUDIO-1 K3, Chris 2026-12-05 «Ναι, αλλά ο Mixer χωριστά»).
// ------------------------------------------------------------
// One chip in the top bar for what plays, in place of the three chips
// the audio apps had (the Mixer keeps its own). A tap opens one panel:
// the title, the position, previous / play-pause / next, stop, open the
// app on its tab, a heart where the source has one, volume and mute.
// When more than one source has something loaded (a paused song and a
// playing station), the panel names them and switches between them.
//
// Each source registers an adapter (music/host.js, podcasts/host.js,
// shell.js for Radio, whose host may outlive its page):
//   orosNowPlaying.add({
//     id: "music" | "radio" | "podcasts",
//     state(): null (nothing loaded) | { title, sub, playing, err,
//       pos, dur (0: live or unknown), canPrev, canNext,
//       fav (undefined: no heart | true | false), vol (0..1 | null) },
//     toggle(), prev(), next(), stop(), seek(t), fav(), setVol(v),
//     favTip(on): the heart's label (optional: "Add to / Remove from
//       favourites" otherwise)
//   })
//   orosNowPlaying.changed()   something changed: repaint now
// Opening goes through window.__orosOpenAt(id, null), so each source
// opens Music on its own tab. Data only reaches the page through
// textContent, title and aria-label; icons are constant markup.
// ============================================================
(function (w) {
  "use strict";
  var doc = w.document;
  var ORDER = ["music", "radio", "podcasts"];
  var src = {};
  var shown = "";        // the source the panel shows (picked or last front)
  var picked = "";       // the person picked it in the panel
  var CHIP = "np-chip", POP = "np-pop";
  var timer = 0, popTimer = 0, wired = false, muteFrom = {};

  var L = {
    en: { music: "Music", radio: "Radio", podcasts: "Podcasts", now: "Now playing: {s}", paused: "Paused: {s}",
      panel: "Now playing", prev: "Previous", next: "Next", play: "Play", pause: "Pause", stop: "Stop",
      open: "Open {a}", seek: "Position", volume: "Volume", mute: "Mute", unmute: "Unmute", live: "Live",
      sources: "What plays", favAdd: "Add to favourites", favDel: "Remove from favourites" },
    el: { music: "Μουσική", radio: "Ραδιόφωνο", podcasts: "Podcasts", now: "Παίζει τώρα: {s}", paused: "Σε παύση: {s}",
      panel: "Τώρα παίζει", prev: "Προηγούμενο", next: "Επόμενο", play: "Αναπαραγωγή", pause: "Παύση", stop: "Διακοπή",
      open: "Άνοιγμα: {a}", seek: "Θέση", volume: "Ένταση", mute: "Σίγαση", unmute: "Κατάργηση σίγασης", live: "Ζωντανά",
      sources: "Τι παίζει", favAdd: "Προσθήκη στα αγαπημένα", favDel: "Αφαίρεση από τα αγαπημένα" },
    de: { music: "Musik", radio: "Radio", podcasts: "Podcasts", now: "Läuft gerade: {s}", paused: "Pausiert: {s}",
      panel: "Läuft gerade", prev: "Zurück", next: "Weiter", play: "Abspielen", pause: "Pause", stop: "Stopp",
      open: "{a} öffnen", seek: "Position", volume: "Lautstärke", mute: "Stumm", unmute: "Ton an", live: "Live",
      sources: "Was läuft", favAdd: "Zu Favoriten hinzufügen", favDel: "Aus Favoriten entfernen" }
  };
  function lang() {
    var l = "en";
    try { l = w.orosLang || w.localStorage.getItem("oros-lang") || "en"; } catch (e) {}
    return L[l] ? l : "en";
  }
  function T(k, v) {
    var s = L[lang()][k] || L.en[k] || k;
    if (v) for (var n in v) if (Object.prototype.hasOwnProperty.call(v, n)) s = s.split("{" + n + "}").join(String(v[n]));
    return s;
  }

  var SVG = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var HEART = '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21.2l8.8-8.8a5.5 5.5 0 0 0 0-7.8z"/>';
  var IC = {
    music: SVG.replace(/20/g, "18") + '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
    radio: SVG.replace(/20/g, "18") + '<circle cx="12" cy="11" r="2"/><path d="M7.5 13.5a6.5 6.5 0 0 1 0-5"/><path d="M16.5 8.5a6.5 6.5 0 0 1 0 5"/>' +
      '<path d="M5 16a10 10 0 0 1 0-10"/><path d="M19 6a10 10 0 0 1 0 10"/><line x1="12" y1="13" x2="12" y2="21"/></svg>',
    podcasts: SVG.replace(/20/g, "18") + '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
    prev: SVG + '<polygon points="19 20 9 12 19 4 19 20"/><line x1="5" y1="19" x2="5" y2="5"/></svg>',
    next: SVG + '<polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg>',
    play: SVG + '<polygon points="6 4 20 12 6 20 6 4"/></svg>',
    pause: SVG + '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
    stop: SVG + '<rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
    open: SVG + '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/>' +
      '<line x1="10" y1="14" x2="21" y2="3"/></svg>',
    vol: SVG + '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>' +
      '<path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>',
    mute: SVG + '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/>' +
      '<line x1="17" y1="9" x2="23" y2="15"/></svg>',
    heart: SVG + HEART + '</svg>',
    heartOn: SVG.replace('fill="none"', 'fill="currentColor"') + HEART + '</svg>'
  };

  function fmt(s) {
    s = Math.max(0, Math.floor(+s || 0));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h ? h + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (x < 10 ? "0" : "") + x;
  }
  function stateOf(id) {
    var a = src[id];
    if (!a || typeof a.state !== "function") return null;
    try { var s = a.state(); return s && typeof s === "object" ? s : null; } catch (e) { return null; }
  }
  // The sources with something loaded, in a fixed order.
  function live() {
    var out = [];
    ORDER.forEach(function (id) { var s = stateOf(id); if (s) out.push({ id: id, st: s }); });
    return out;
  }
  // Which one the chip and the panel show: the one the person picked in
  // the panel while it is still loaded; else what plays (the owner of
  // the media keys first); else the owner; else the one shown before;
  // else the first.
  function front(list) {
    if (!list.length) return null;
    var by = {};
    list.forEach(function (x) { by[x.id] = x; });
    if (picked && by[picked]) return by[picked];
    picked = "";
    var owner = w.__orosMediaOwner;
    if (by[owner] && by[owner].st.playing) return by[owner];
    for (var i = 0; i < list.length; i++) if (list[i].st.playing) return list[i];
    if (by[owner]) return by[owner];
    if (by[shown]) return by[shown];
    return list[0];
  }

  function css() {
    if (doc.getElementById("np-css")) return;
    var st = doc.createElement("style");
    st.id = "np-css";
    st.textContent =
      "#np-chip{display:inline-flex;align-items:center;min-height:44px;background:transparent;border:none;" +
      "color:var(--text-dim);padding:0 10px;cursor:pointer}#np-chip[data-state=on]{color:var(--accent)}" +
      "#np-chip[data-state=err]{color:var(--danger)}" +
      "#np-pop{position:fixed;top:calc(48px + env(safe-area-inset-top,0px));right:8px;z-index:1460;" +
      "width:300px;max-width:calc(100vw - 16px);box-sizing:border-box;background:var(--panel-bg);color:var(--text);" +
      "border:1px solid var(--border);border-radius:12px;box-shadow:0 8px 24px var(--shadow);padding:12px;" +
      "display:flex;flex-direction:column;gap:10px}" +
      "#np-pop .np-src{display:flex;gap:4px;flex-wrap:wrap}" +
      "#np-pop .np-src button{min-width:0;height:32px;padding:0 10px;border-radius:999px;font:inherit;font-size:12px;font-weight:700;gap:6px}" +
      "#np-pop .np-src button[aria-pressed=true]{background:var(--accent-soft,rgba(212,175,55,.2));color:var(--accent);border-color:var(--accent)}" +
      "#np-pop .np-src i{width:6px;height:6px;border-radius:50%;background:var(--accent);display:inline-block}" +
      "#np-pop .np-hd{display:flex;align-items:center;gap:8px}#np-pop .np-hd>div{flex:1;min-width:0}" +
      "#np-pop button.fav[aria-pressed=true]{color:var(--accent);border-color:var(--accent)}" +
      "#np-pop .np-t{font-weight:600;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      "#np-pop .np-a{font-size:12px;color:var(--text-dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:2px}" +
      "#np-pop .np-row{display:flex;align-items:center;gap:6px}#np-pop .np-row.c{justify-content:space-between}" +
      "#np-pop .np-tm{font-size:11px;color:var(--text-dim);min-width:36px;font-variant-numeric:tabular-nums}" +
      "#np-pop .np-tm.r{text-align:right}" +
      "#np-pop input[type=range]{flex:1;min-width:0;accent-color:var(--accent);cursor:pointer;margin:0;height:32px}" +
      "#np-pop button{min-width:44px;height:44px;display:inline-flex;align-items:center;justify-content:center;" +
      "border:1px solid var(--border);border-radius:10px;background:transparent;color:var(--text);cursor:pointer;padding:0}" +
      "#np-pop button.pp{background:var(--accent);color:var(--accent-ink,#fff);border-color:var(--accent)}" +
      "#np-pop button:disabled{opacity:.4;cursor:default}" +
      "#oros-bar.bar-tight #np-chip{padding:0 6px}body.solo-mode #np-chip{display:none!important}";
    (doc.head || doc.documentElement).appendChild(st);
  }

  // ---------- Chip ----------
  function paint() {
    var bar = doc.querySelector(".bar-right");
    var el = doc.getElementById(CHIP);
    var list = live(), f = front(list);
    deskSync(f);
    if (!f || !bar) { if (el) el.remove(); popClose(); stopTimer(list.length); return; }
    css();
    if (!el) {
      el = doc.createElement("button");
      el.id = CHIP;
      el.type = "button";
      el.setAttribute("aria-haspopup", "true");
      el.setAttribute("aria-expanded", "false");
      el.addEventListener("click", function (e) { e.stopPropagation(); popToggle(); });
      bar.insertBefore(el, doc.getElementById("mx-tray-chip") || doc.getElementById("btn-lang"));
    }
    if (el.getAttribute("data-src") !== f.id) { el.innerHTML = IC[f.id]; el.setAttribute("data-src", f.id); }
    shown = f.id;
    var s = f.st, on = !!s.playing, err = !!s.err;
    var tip = T(on ? "now" : "paused", { s: (s.title || T(f.id)) + (s.sub ? " · " + s.sub : "") });
    el.setAttribute("data-state", err ? "err" : on ? "on" : "off");
    if (el.title !== tip) { el.title = tip; el.setAttribute("aria-label", tip); }
    popPaint(list, f);
    startTimer();
  }
  // While something is loaded the chip looks again once a second (the
  // sources also call changed() on their own events).
  function startTimer() { if (!timer) timer = w.setInterval(paint, 1000); }
  function stopTimer(n) { if (!n && timer) { w.clearInterval(timer); timer = 0; } }

  // ---------- Panel ----------
  function popEl() { return doc.getElementById(POP); }
  function popClose() {
    var p = popEl();
    if (p) p.remove();
    if (popTimer) { w.clearInterval(popTimer); popTimer = 0; }
    var c = doc.getElementById(CHIP);
    if (c) c.setAttribute("aria-expanded", "false");
  }
  function wire() {
    if (wired) return;
    wired = true;
    doc.addEventListener("click", function (e) {
      var p = popEl();
      if (!p || p.contains(e.target)) return;
      var c = doc.getElementById(CHIP);
      if (c && c.contains(e.target)) return;
      popClose();
    });
    doc.addEventListener("keydown", function (e) { if (e.key === "Escape" && popEl()) popClose(); });
    // A tap inside an app frame never reaches this document.
    w.addEventListener("blur", function () {
      w.setTimeout(function () { var a = doc.activeElement; if (a && a.tagName === "IFRAME") popClose(); }, 0);
    });
  }
  function btn(cls, fn) {
    var b = doc.createElement("button");
    b.type = "button";
    b.className = cls;
    b.addEventListener("click", fn);
    return b;
  }
  function act(name, arg) {
    var a = src[shown];
    if (a && typeof a[name] === "function") { try { a[name](arg); } catch (e) {} }
    w.setTimeout(paint, 0);
  }
  function popToggle() {
    if (popEl()) { popClose(); return; }
    var list = live(), f = front(list);
    if (!f) return;
    wire();
    var p = doc.createElement("div");
    p.id = POP;
    p.setAttribute("role", "dialog");
    p.setAttribute("aria-label", T("panel"));
    p.addEventListener("click", function (e) { e.stopPropagation(); });

    var sr = doc.createElement("div"); sr.className = "np-src";
    sr.setAttribute("role", "group");
    sr.setAttribute("aria-label", T("sources"));
    p.appendChild(sr);

    var head = doc.createElement("div"); head.className = "np-hd";
    var txt = doc.createElement("div");
    var t = doc.createElement("div"); t.className = "np-t";
    var a = doc.createElement("div"); a.className = "np-a";
    txt.appendChild(t); txt.appendChild(a);
    head.appendChild(txt);
    head.appendChild(btn("fav", function () { act("fav"); }));
    p.appendChild(head);

    var pr = doc.createElement("div"); pr.className = "np-row np-pos";
    var at = doc.createElement("span"); at.className = "np-tm";
    var sk = doc.createElement("input");
    sk.type = "range"; sk.min = "0"; sk.step = "1"; sk.className = "np-seek";
    sk.setAttribute("aria-label", T("seek"));
    var dt = doc.createElement("span"); dt.className = "np-tm r";
    sk.addEventListener("input", function () { at.textContent = fmt(+sk.value); });
    sk.addEventListener("change", function () { act("seek", +sk.value); });
    pr.appendChild(at); pr.appendChild(sk); pr.appendChild(dt);
    p.appendChild(pr);

    var cr = doc.createElement("div"); cr.className = "np-row c";
    cr.appendChild(btn("prv", function () { act("prev"); }));
    cr.appendChild(btn("pp", function () { act("toggle"); }));
    cr.appendChild(btn("nxt", function () { act("next"); }));
    cr.appendChild(btn("stp", function () { act("stop"); }));
    cr.appendChild(btn("opn", function () {
      var id = shown;
      popClose();
      if (typeof w.__orosOpenAt === "function") { try { w.__orosOpenAt(id, null); } catch (e) {} }
    }));
    p.appendChild(cr);

    var vr = doc.createElement("div"); vr.className = "np-row np-volrow";
    vr.appendChild(btn("mut", function () {
      var s = stateOf(shown);
      if (!s || typeof s.vol !== "number") return;
      if (s.vol > 0) { muteFrom[shown] = s.vol; act("setVol", 0); }
      else act("setVol", muteFrom[shown] > 0 ? muteFrom[shown] : 1);
    }));
    var vo = doc.createElement("input");
    vo.type = "range"; vo.min = "0"; vo.max = "100"; vo.step = "1"; vo.className = "np-vol";
    vo.setAttribute("aria-label", T("volume"));
    var pc = doc.createElement("span"); pc.className = "np-tm r";
    vo.addEventListener("input", function () {
      var v = Math.max(0, Math.min(100, parseInt(vo.value, 10) || 0));
      pc.textContent = v + "%";
      act("setVol", v / 100);
    });
    vr.appendChild(vo); vr.appendChild(pc);
    p.appendChild(vr);

    doc.body.appendChild(p);
    var c = doc.getElementById(CHIP);
    if (c) c.setAttribute("aria-expanded", "true");
    popPaint(list, f);
    popTimer = w.setInterval(function () { popPaint(); }, 500);
  }
  function tipOf(b, ic, tip) {
    if (b.getAttribute("data-ic") !== ic) { b.innerHTML = IC[ic]; b.setAttribute("data-ic", ic); }
    if (b.title !== tip) { b.title = tip; b.setAttribute("aria-label", tip); }
  }
  function popPaint(list, f) {
    var p = popEl();
    if (!p) return;
    if (!list) { list = live(); f = front(list); }
    if (!f) { popClose(); return; }
    var s = f.st, a = src[f.id];
    // the sources row: only when more than one has something loaded
    var sr = p.querySelector(".np-src");
    var key = list.map(function (x) { return x.id + (x.st.playing ? "1" : "0"); }).join(",") + "|" + f.id + "|" + lang();
    if (sr.getAttribute("data-k") !== key) {
      sr.setAttribute("data-k", key);
      while (sr.firstChild) sr.removeChild(sr.firstChild);
      sr.hidden = list.length < 2;
      if (list.length > 1) list.forEach(function (x) {
        var b = btn("", function () { picked = x.id; paint(); });
        if (x.st.playing) b.appendChild(doc.createElement("i"));
        b.appendChild(doc.createTextNode(T(x.id)));
        b.setAttribute("aria-pressed", String(x.id === f.id));
        sr.appendChild(b);
      });
    }
    var t = p.querySelector(".np-t"), ar = p.querySelector(".np-a");
    var tt = s.title || T(f.id), aa = s.sub || "";
    if (t.textContent !== tt) t.textContent = tt;
    if (ar.textContent !== aa) ar.textContent = aa;
    var fv = p.querySelector(".fav");
    fv.hidden = typeof s.fav !== "boolean";
    if (!fv.hidden) {
      var tip = typeof a.favTip === "function" ? String(a.favTip(s.fav)) : T(s.fav ? "favDel" : "favAdd");
      tipOf(fv, s.fav ? "heartOn" : "heart", tip);
      if (fv.getAttribute("aria-pressed") !== String(s.fav)) fv.setAttribute("aria-pressed", String(s.fav));
    }
    var dur = +s.dur > 0 ? +s.dur : 0, pos = +s.pos || 0;
    var sk = p.querySelector(".np-seek"), tms = p.querySelectorAll(".np-pos .np-tm");
    sk.disabled = !dur;
    sk.hidden = !dur;          // a live stream: only the word "Live"
    sk.max = String(Math.max(1, Math.floor(dur)));
    if (doc.activeElement !== sk) {
      sk.value = String(Math.floor(Math.min(pos, dur || pos)));
      tms[0].textContent = dur ? fmt(pos) : T("live");
    }
    tms[1].textContent = dur ? fmt(dur) : "";
    tipOf(p.querySelector(".prv"), "prev", T("prev"));
    p.querySelector(".prv").disabled = !s.canPrev;
    tipOf(p.querySelector(".pp"), s.playing ? "pause" : "play", T(s.playing ? "pause" : "play"));
    tipOf(p.querySelector(".nxt"), "next", T("next"));
    p.querySelector(".nxt").disabled = !s.canNext;
    tipOf(p.querySelector(".stp"), "stop", T("stop"));
    tipOf(p.querySelector(".opn"), "open", T("open", { a: T(f.id) }));
    var vr = p.querySelector(".np-volrow");
    vr.hidden = typeof s.vol !== "number";
    if (!vr.hidden) {
      var muted = !(s.vol > 0), v = Math.round(s.vol * 100);
      tipOf(p.querySelector(".mut"), muted ? "mute" : "vol", T(muted ? "unmute" : "mute"));
      var vo = p.querySelector(".np-vol");
      if (doc.activeElement !== vo && +vo.value !== v) vo.value = String(v);
      vr.querySelector(".np-tm").textContent = v + "%";
    }
  }

  // ---------- The tray of orOS on the computer (AUDIO-1 K7) ----------
  // In the installed orOS (oros-portable, orOS USB: the launcher serves
  // orOS at localhost:47800) the tray icon's menu shows what plays and
  // sends Play/Pause, Previous, Next and Stop back (launcher media.go):
  // POST /__oros/media on every change (and every 30 s, so a closed
  // window leaves the menu), and one long GET waiting for a command
  // while something is loaded. Never on the web. A locked app's title
  // stays out of the menu (only the app's name).
  var desk = { id: "", ok: null, last: "", at: 0, seq: -1, polling: false };
  function deskOrigin() {
    try { return /^http:\/\/(localhost|127\.0\.0\.1):47800$/.test(String(w.location.origin || "")); } catch (e) { return false; }
  }
  function deskLocked() {
    try { var L = w.orosLock; return !!(L && L.apps && typeof L.apps.state === "function" && L.apps.state("music")); } catch (e) { return true; }
  }
  function deskBody(f) {
    if (!f) return { id: desk.id, title: "" };
    var s = f.st, lock = deskLocked();
    return { id: desk.id, app: f.id, title: lock ? "orOS " + T(f.id) : String(s.title || T(f.id)),
      sub: lock ? "" : String(s.sub || ""), playing: !!s.playing, prev: !!s.canPrev, next: !!s.canNext };
  }
  function deskSync(f) {
    if (desk.ok === false || typeof w.fetch !== "function" || !deskOrigin()) return;
    if (desk.ok === null) {
      desk.ok = false;
      w.fetch("/__oros/media", { cache: "no-store", credentials: "same-origin" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (o) {
          if (!(o && o.ok === true)) return;
          var b = new Uint8Array(8);
          w.crypto.getRandomValues(b);
          desk.id = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join("");
          desk.ok = true;
          paint();
        }, function () {});
      return;
    }
    if (!f && !desk.last) return;   // nothing told yet, nothing to clear
    var body = deskBody(f), txt = JSON.stringify(body), now = Date.now();
    if (txt === desk.last && (!f || now - desk.at < 30000)) return;
    desk.last = txt;
    desk.at = now;
    w.fetch("/__oros/media", { method: "POST", cache: "no-store", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-Oros-Media": "1" }, body: txt }).catch(function () {});
    if (f) deskPoll();
  }
  function deskPoll() {
    if (desk.polling || !desk.ok) return;
    desk.polling = true;
    w.fetch("/__oros/media?id=" + desk.id + "&after=" + desk.seq, { cache: "no-store", credentials: "same-origin",
      headers: { "X-Oros-Media": "1" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (o) {
        desk.polling = false;
        if (!o || typeof o.seq !== "number") { w.setTimeout(deskAgain, 5000); return; }
        desk.seq = o.seq;
        var a = src[shown];
        if (o.cmd && a) {
          if (o.cmd === "toggle") act("toggle");
          else if (o.cmd === "prev" && a.prev) act("prev");
          else if (o.cmd === "next" && a.next) act("next");
          else if (o.cmd === "stop") act("stop");
        }
        deskAgain();
      }, function () { desk.polling = false; w.setTimeout(deskAgain, 5000); });
  }
  // Waits again only while something is loaded.
  function deskAgain() { if (front(live())) deskPoll(); }

  function add(a) {
    if (!a || ORDER.indexOf(a.id) < 0) return;
    src[a.id] = a;
    paint();
  }
  function changed() { paint(); }
  // AUDIO-1 K3b: what each source has loaded, for the tabs of Music
  // (audiotabs.js: the bar of what plays in another tab). Copies only.
  function list() {
    return live().map(function (x) {
      var s = x.st;
      return { id: x.id, title: String(s.title || ""), sub: String(s.sub || ""), playing: !!s.playing,
        canPrev: !!s.canPrev, canNext: !!s.canNext };
    });
  }
  function actOn(id, name) {
    var a = src[id];
    if (!a || ["toggle", "prev", "next", "stop"].indexOf(name) < 0 || typeof a[name] !== "function") return;
    try { a[name](); } catch (e) {}
    w.setTimeout(paint, 0);
  }
  // One sleep timer (AUDIO-1 K3b): when the timer of one tab runs out,
  // whatever plays in the other tabs pauses too, so the timer set in any
  // tab stops the sound, wherever it moved to since. Pause only (toggle on
  // a playing source): queues, places and stations stay.
  function slept(id) {
    live().forEach(function (x) {
      var a = src[x.id];
      if (x.id === id || !x.st.playing || !a || typeof a.toggle !== "function") return;
      try { a.toggle(); } catch (e) {}
    });
    w.setTimeout(paint, 0);
  }
  function ready(fn) {
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", fn);
    else fn();
  }
  ready(paint);

  w.orosNowPlaying = { add: add, changed: changed, front: function () { var f = front(live()); return f ? f.id : ""; },
    list: list, act: actOn, slept: slept,
    _fmt: fmt, _front: front, _deskBody: deskBody };
})(window);
