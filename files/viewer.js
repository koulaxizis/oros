// ============================================================
// orOS Files — viewer.js: the built-in Preview for every file
// (OPEN-ALL, Chris 2026-12-20 «Όλα τα αρχεία … πρέπει να μπορούν να
// ανοίξουν και για απλή προβολή/αναπαραγωγή εντός του orOS»).
// ------------------------------------------------------------
// A double click in Files opens the Preview; the editors (Montage,
// Music, Photo Lab, Writer …) stay under "Open with…" unless the
// person picked one as the default for the type (Settings › Default
// apps). The Preview never copies, imports or changes the file, and
// nothing from a file ever runs.
//
// V1: video and sound.
//   kind(name)            "video" | "audio" | "" (other waves add more)
//   subsFor(name, names)  the subtitle files next to a video:
//                         movie.srt, movie.vtt, movie.el.srt … →
//                         [{ name, lang }] (same stem, best first)
//   decodeSubs(bytes, lang) the text of a subtitle file: UTF-8, else
//                         the old Windows code page (Greek 1253 for
//                         Greek, else 1252), the usual .srt from the web
//   toVtt(text, ext)      WebVTT for a <track> (.srt converted)
//   playlist(names, name) the sound files of a folder, in name order,
//                         and where name is in it
//   clock(sec)            "1:05", "1:02:03"
//   player(opts)          the player (DOM): see below
// UMD: window.OrosViewer, or module.exports in Node (pure parts).
// ============================================================
(function (root) {
  "use strict";

  var VIDEO = ["mp4", "m4v", "webm", "mov", "mkv", "ogv", "avi", "wmv", "flv", "3gp", "3g2", "m2ts", "mpg", "mpeg", "vob", "asf"];
  var AUDIO = ["mp3", "m4a", "m4b", "aac", "ogg", "oga", "opus", "flac", "wav", "wave", "weba", "wma", "aif", "aiff", "amr", "ac3", "mka"];
  var SUB_EXT = ["vtt", "srt"];
  var SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

  function extOf(name) {
    var m = /\.([a-z0-9]{1,8})$/i.exec(String(name || ""));
    return m ? m[1].toLowerCase() : "";
  }
  function stem(name) {
    var s = String(name || ""), d = s.lastIndexOf(".");
    return d > 0 ? s.slice(0, d) : s;
  }
  function kind(name) {
    var x = extOf(name);
    if (!x) return "";
    if (VIDEO.indexOf(x) !== -1) return "video";
    if (AUDIO.indexOf(x) !== -1) return "audio";
    return "";
  }

  // Subtitles next to a video: "<stem>.srt" first, then "<stem>.<lang>.srt"
  // (a 2–3 letter language, or a short word like "greek"), .vtt before
  // .srt for the same name. Case does not matter.
  function subsFor(name, names) {
    var st = stem(name).toLowerCase(), out = [];
    (names || []).forEach(function (n) {
      var x = extOf(n);
      if (SUB_EXT.indexOf(x) === -1) return;
      var s = stem(n), low = s.toLowerCase();
      if (low === st) { out.push({ name: n, lang: "", rank: 0, x: x }); return; }
      if (low.indexOf(st + ".") === 0) {
        var tag = s.slice(st.length + 1);
        if (/^[A-Za-z][A-Za-z0-9_-]{0,15}$/.test(tag)) out.push({ name: n, lang: tag, rank: 1, x: x });
      }
    });
    out.sort(function (a, b) {
      return a.rank - b.rank || (a.x === b.x ? 0 : a.x === "vtt" ? -1 : 1) || (a.lang < b.lang ? -1 : a.lang > b.lang ? 1 : 0);
    });
    return out.map(function (o) { return { name: o.name, lang: o.lang }; });
  }

  // bytes: Uint8Array. UTF-8 when it is valid UTF-8 (a BOM is dropped),
  // else the old code page most .srt files of that language use.
  function decodeSubs(bytes, lang) {
    if (typeof TextDecoder === "undefined") return "";
    var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
    if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b.subarray(2));
    if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b.subarray(2));
    try { return new TextDecoder("utf-8", { fatal: true }).decode(b).replace(/^\uFEFF/, ""); }
    catch (e) {
      var cp = String(lang || "").slice(0, 2) === "el" ? "windows-1253" : "windows-1252";
      try { return new TextDecoder(cp).decode(b); } catch (e2) { return new TextDecoder("utf-8").decode(b); }
    }
  }

  // SubRip → WebVTT: the numbers stay (they are cue ids), "," in the
  // times becomes ".", tags other than <b>/<i>/<u> go (WebVTT shows
  // them as text). A .vtt comes back as it is, with a header if it had
  // none.
  function toVtt(text, ext) {
    var s = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    if (String(ext || "").toLowerCase() === "vtt") return /^WEBVTT/.test(s) ? s : "WEBVTT\n\n" + s;
    var out = s.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{1,3})/g, "$1.$2")
      .replace(/(^|\n)(\d{2}:\d{2}),(\d{3})/g, "$1$2.$3")
      .replace(/<(?!\/?[biu]>)[^>\n]{0,200}>/gi, "")
      .replace(/\{\\[^}\n]{0,80}\}/g, "");
    return "WEBVTT\n\n" + out.trim() + "\n";
  }

  var collator = null;
  function cmpNames(a, b) {
    if (!collator && typeof Intl !== "undefined" && Intl.Collator) {
      try { collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }); } catch (e) { collator = null; }
    }
    if (collator) return collator.compare(a, b);
    a = a.toLowerCase(); b = b.toLowerCase();
    return a < b ? -1 : a > b ? 1 : 0;
  }
  // { list: [names], at: index of name (-1 when not a sound file) }
  function playlist(names, name) {
    var list = (names || []).filter(function (n) { return kind(n) === "audio"; }).slice().sort(cmpNames);
    return { list: list, at: list.indexOf(name) };
  }

  function clock(sec) {
    sec = Math.max(0, Math.floor(+sec || 0));
    var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    var ss = (s < 10 ? "0" : "") + s;
    return h ? h + ":" + (m < 10 ? "0" : "") + m + ":" + ss : m + ":" + ss;
  }

  // ---------- the player (DOM) ----------
  // opts:
  //   kind     "video" | "audio"
  //   name     the file's name (the title until the tags are read)
  //   url      object URL of the file
  //   t(k, v)  the Files strings ("vw.*")
  //   subs     [{ label, load() → Promise<vtt text> }] (video)
  //   list     [names] and at (audio: the folder's sound files)
  //   go(i)    play list[i] (the host builds a new player)
  //   shuffle, repeat  the audio list settings, kept by the host
  //   onPrefs({ shuffle, repeat, rate })   the person changed one
  //   rate     the starting speed
  //   onError(code)  the browser can't play it: "codec" | "network" | "other"
  //   tags     Promise<{ t, a, al, pic: Blob url }> (audio, optional)
  // → { el, media, destroy(), key(e) → true when handled }
  function player(o) {
    var d = root.document, t = o.t;
    var box = d.createElement("div");
    box.className = "vw vw-" + o.kind;
    var m = d.createElement(o.kind === "video" ? "video" : "audio");
    m.className = "vw-media";
    m.controls = true;
    m.preload = "metadata";
    m.setAttribute("playsinline", "");
    m.setAttribute("controlslist", "nodownload");
    // Video: the media first, then the bar. Sound: a cover and the
    // title, the native controls, the bar, the folder's list.
    var cover = null, ttl = null, sub = null;
    if (o.kind === "audio") {
      var head = d.createElement("div");
      head.className = "vw-ahead";
      cover = d.createElement("div");
      cover.className = "vw-cover";
      cover.setAttribute("aria-hidden", "true");
      cover.innerHTML = '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
      var tx = d.createElement("div");
      tx.className = "vw-atext";
      ttl = d.createElement("strong");
      ttl.textContent = stem(o.name);
      sub = d.createElement("span");
      sub.className = "vw-asub";
      tx.appendChild(ttl);
      tx.appendChild(sub);
      head.appendChild(cover);
      head.appendChild(tx);
      box.appendChild(head);
    }
    box.appendChild(m);

    var bar = d.createElement("div");
    bar.className = "vw-bar";
    function btn(label, svg, fn, cls) {
      var b = d.createElement("button");
      b.type = "button";
      b.className = "pv-btn vw-b" + (cls ? " " + cls : "");
      b.title = label;
      b.setAttribute("aria-label", label);
      b.innerHTML = svg;
      b.addEventListener("click", fn);
      bar.appendChild(b);
      return b;
    }
    var SVG = {
      back: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 17l-5-5 5-5"/><path d="M18 17l-5-5 5-5"/></svg>',
      fwd: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 17l5-5-5-5"/><path d="M6 17l5-5-5-5"/></svg>',
      prev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="19 20 9 12 19 4 19 20"/><line x1="5" y1="19" x2="5" y2="5"/></svg>',
      next: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg>',
      shuffle: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>',
      repeat: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
      full: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/></svg>',
      pip: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><rect x="12" y="12" width="7" height="5" rx="1"/></svg>',
      cc: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3"/></svg>'
    };

    var list = o.list || [], at = typeof o.at === "number" ? o.at : -1;
    var many = o.kind === "audio" && list.length > 1 && at !== -1;
    var shuffle = !!o.shuffle, repeat = o.repeat === "one" || o.repeat === "all" ? o.repeat : "off";
    function prefs() { if (o.onPrefs) o.onPrefs({ shuffle: shuffle, repeat: repeat, rate: m.playbackRate }); }
    function pick(step) {
      if (!many) return -1;
      if (shuffle && list.length > 1) {
        var j = at;
        while (j === at) j = Math.floor(Math.random() * list.length);
        return j;
      }
      var k = at + step;
      if (k < 0 || k >= list.length) return repeat === "all" ? (k + list.length) % list.length : -1;
      return k;
    }
    if (many) btn(t("vw.prev"), SVG.prev, function () {
      if (m.currentTime > 3) { m.currentTime = 0; return; }
      var k = pick(-1);
      if (k !== -1) o.go(k);
    });
    btn(t("vw.back10"), SVG.back, function () { m.currentTime = Math.max(0, m.currentTime - 10); });
    btn(t("vw.fwd10"), SVG.fwd, function () { m.currentTime = Math.min(m.duration || 0, m.currentTime + 10); });
    if (many) btn(t("vw.next"), SVG.next, function () { var k = pick(1); if (k !== -1) o.go(k); });

    var sp = d.createElement("select");
    sp.className = "vw-rate";
    sp.title = t("vw.speed");
    sp.setAttribute("aria-label", t("vw.speed"));
    SPEEDS.forEach(function (v) {
      var op = d.createElement("option");
      op.value = String(v);
      op.textContent = (v === 1 ? t("vw.normal") : String(v).replace(".", ",") + "×");
      sp.appendChild(op);
    });
    var rate = SPEEDS.indexOf(+o.rate) !== -1 ? +o.rate : 1;
    sp.value = String(rate);
    sp.addEventListener("change", function () { m.playbackRate = +sp.value || 1; prefs(); });
    bar.appendChild(sp);

    var shB = null, rpB = null;
    if (many) {
      shB = btn(t("vw.shuffle"), SVG.shuffle, function () { shuffle = !shuffle; paint(); prefs(); });
      rpB = btn(t("vw.repeat.off"), SVG.repeat, function () {
        repeat = repeat === "off" ? "all" : repeat === "all" ? "one" : "off";
        paint(); prefs();
      });
    }
    function paint() {
      if (shB) { shB.classList.toggle("on", shuffle); shB.setAttribute("aria-pressed", shuffle ? "true" : "false"); }
      if (rpB) {
        rpB.classList.toggle("on", repeat !== "off");
        rpB.title = t("vw.repeat." + repeat);
        rpB.setAttribute("aria-label", rpB.title);
        rpB.dataset.one = repeat === "one" ? "1" : "";
      }
      m.loop = repeat === "one" || (!many && repeat === "all");
    }

    // Subtitles: a menu of the files found next to the video, and
    // "Add subtitles…" for one from the device.
    var ccSel = null, tracks = [];
    function addTrack(label, vtt, show) {
      var blobUrl = URL.createObjectURL(new Blob([vtt], { type: "text/vtt" }));
      var tr = d.createElement("track");
      tr.kind = "subtitles";
      tr.label = label;
      tr.src = blobUrl;
      m.appendChild(tr);
      tracks.push({ el: tr, url: blobUrl });
      var op = d.createElement("option");
      op.value = String(tracks.length - 1);
      op.textContent = label;
      ccSel.appendChild(op);
      if (show) { ccSel.value = op.value; showTrack(tracks.length - 1); }
    }
    function showTrack(i) {
      for (var k = 0; k < m.textTracks.length; k++) m.textTracks[k].mode = k === i ? "showing" : "disabled";
    }
    if (o.kind === "video") {
      ccSel = d.createElement("select");
      ccSel.className = "vw-cc";
      ccSel.title = t("vw.subs");
      ccSel.setAttribute("aria-label", t("vw.subs"));
      var off = d.createElement("option");
      off.value = "";
      off.textContent = t("vw.subsOff");
      ccSel.appendChild(off);
      var add = d.createElement("option");
      add.value = "add";
      add.textContent = t("vw.subsAdd");
      ccSel.appendChild(add);
      var lastCc = "";
      ccSel.addEventListener("change", function () {
        if (ccSel.value === "add") {
          ccSel.value = lastCc;
          var inp = d.createElement("input");
          inp.type = "file";
          inp.accept = ".srt,.vtt";
          inp.addEventListener("change", function () {
            var f = inp.files && inp.files[0];
            if (!f || f.size > 4 * 1024 * 1024) return;
            f.arrayBuffer().then(function (ab) {
              addTrack(f.name, toVtt(decodeSubs(new Uint8Array(ab), o.lang), extOf(f.name)), true);
              lastCc = ccSel.value;
            });
          });
          inp.click();
          return;
        }
        lastCc = ccSel.value;
        showTrack(ccSel.value === "" ? -1 : +ccSel.value);
      });
      var ccWrap = d.createElement("span");
      ccWrap.className = "vw-ccw";
      ccWrap.innerHTML = SVG.cc;
      ccWrap.appendChild(ccSel);
      bar.appendChild(ccWrap);
      // move "Add subtitles…" to the end as tracks arrive
      var addOpt = add;
      (o.subs || []).forEach(function (s, i) {
        s.load().then(function (vtt) {
          if (destroyed || !vtt) return;
          ccSel.removeChild(addOpt);
          addTrack(s.label, vtt, i === 0 && ccSel.value === "");
          ccSel.appendChild(addOpt);
          lastCc = ccSel.value;
        }, function () {});
      });
      if (d.pictureInPictureEnabled) btn(t("vw.pip"), SVG.pip, function () {
        if (d.pictureInPictureElement) d.exitPictureInPicture().catch(function () {});
        else if (m.requestPictureInPicture) m.requestPictureInPicture().catch(function () {});
      });
      btn(t("vw.full"), SVG.full, fullscreen);
    }
    function fullscreen() {
      if (d.fullscreenElement) { d.exitFullscreen().catch(function () {}); return; }
      var target = o.kind === "video" ? m : box;
      if (target.requestFullscreen) target.requestFullscreen().catch(function () {});
    }
    var time = d.createElement("span");
    time.className = "vw-time";
    time.setAttribute("aria-live", "off");
    bar.appendChild(time);
    box.appendChild(bar);
    paint();

    // The folder's sound files, the current one marked.
    var ul = null;
    if (many) {
      ul = d.createElement("ol");
      ul.className = "vw-list";
      ul.setAttribute("aria-label", t("vw.list"));
      list.forEach(function (n, i) {
        var li = d.createElement("li");
        var b = d.createElement("button");
        b.type = "button";
        b.textContent = stem(n);
        b.title = n;
        if (i === at) { li.className = "cur"; b.setAttribute("aria-current", "true"); }
        b.addEventListener("click", function () { if (i !== at) o.go(i); });
        li.appendChild(b);
        ul.appendChild(li);
      });
      box.appendChild(ul);
      setTimeout(function () {
        var cur = ul.querySelector(".cur");
        if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest" });
      }, 0);
    }

    var destroyed = false;
    function tick() {
      time.textContent = clock(m.currentTime) + (isFinite(m.duration) && m.duration > 0 ? " / " + clock(m.duration) : "");
    }
    m.addEventListener("timeupdate", tick);
    m.addEventListener("loadedmetadata", function () { m.playbackRate = rate; tick(); });
    m.addEventListener("ended", function () {
      if (repeat === "one") return;
      var k = pick(1);
      if (k !== -1) o.go(k, true);
    });
    m.addEventListener("error", function () {
      if (destroyed) return;
      var e = m.error, c = e ? e.code : 0;
      if (o.onError) o.onError(c === 4 || c === 3 ? "codec" : c === 2 ? "network" : "other");
    });
    m.src = o.url;
    m.playbackRate = rate;

    if (o.tags && ttl) o.tags.then(function (tg) {
      if (destroyed || !tg) return;
      if (tg.t) ttl.textContent = tg.t;
      sub.textContent = [tg.a, tg.al].filter(Boolean).join(" · ");
      if (tg.pic) {
        cover.textContent = "";
        var img = d.createElement("img");
        img.alt = "";
        img.src = tg.pic;
        cover.appendChild(img);
      }
      mediaSession(tg);
    }, function () {});
    function mediaSession(tg) {
      var ms = root.navigator && root.navigator.mediaSession;
      if (!ms || typeof root.MediaMetadata !== "function") return;
      try {
        ms.metadata = new root.MediaMetadata({ title: (tg && tg.t) || stem(o.name), artist: (tg && tg.a) || "", album: (tg && tg.al) || "",
          artwork: tg && tg.pic ? [{ src: tg.pic }] : [] });
        if (many) {
          ms.setActionHandler("previoustrack", function () { var k = pick(-1); if (k !== -1) o.go(k, true); });
          ms.setActionHandler("nexttrack", function () { var k = pick(1); if (k !== -1) o.go(k, true); });
        }
      } catch (e) {}
    }
    mediaSession(null);

    function key(e) {
      var tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return false;
      if (e.ctrlKey || e.metaKey || e.altKey) return false;
      var k = e.key;
      if (k === " " || k === "k" || k === "K") {
        // the focused native controls take Space themselves
        if (k === " " && e.target === m) return false;
        if (m.paused) m.play().catch(function () {}); else m.pause();
        return true;
      }
      if (k === "ArrowLeft" || k === "j" || k === "J") { m.currentTime = Math.max(0, m.currentTime - (k === "ArrowLeft" ? 5 : 10)); return true; }
      if (k === "ArrowRight" || k === "l" || k === "L") { m.currentTime = Math.min(m.duration || 0, m.currentTime + (k === "ArrowRight" ? 5 : 10)); return true; }
      if (k === "m" || k === "M") { m.muted = !m.muted; return true; }
      if ((k === "f" || k === "F") && o.kind === "video") { fullscreen(); return true; }
      if ((k === "n" || k === "N") && many) { var nx = pick(1); if (nx !== -1) o.go(nx, !m.paused); return true; }
      if ((k === "p" || k === "P") && many) { var pv = pick(-1); if (pv !== -1) o.go(pv, !m.paused); return true; }
      return false;
    }

    return {
      el: box,
      media: m,
      key: key,
      play: function () { var p = m.play(); if (p && p.catch) p.catch(function () {}); },
      destroy: function () {
        destroyed = true;
        try { m.pause(); m.removeAttribute("src"); m.load(); } catch (e) {}
        tracks.forEach(function (x) { try { URL.revokeObjectURL(x.url); } catch (e) {} });
        var ms = root.navigator && root.navigator.mediaSession;
        if (ms) try { ms.metadata = null; ms.setActionHandler("previoustrack", null); ms.setActionHandler("nexttrack", null); } catch (e) {}
        if (box.parentNode) box.parentNode.removeChild(box);
      }
    };
  }

  var api = {
    VIDEO: VIDEO, AUDIO: AUDIO, SPEEDS: SPEEDS,
    extOf: extOf, kind: kind, subsFor: subsFor, decodeSubs: decodeSubs, toVtt: toVtt,
    playlist: playlist, clock: clock, player: player
  };
  root.OrosViewer = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
