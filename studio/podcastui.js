// ============================================================
// orOS Studio — Publish as podcast, the dialog (v1.0.0, wave P1)
// Export › Publish as podcast: the show (title, author, description,
// language, category, cover, the site address), this project as one of
// its episodes, the episode file (the mix as MP3 with its tags and
// chapters, on the orOS disk under /internal/Studio/Podcasts/<show>/),
// the list of episodes, and the site as a ZIP (feed.xml, the episodes,
// the chapters, the cover and a small page) for any static host.
// The rules are in podcast.js (window.StudioPodcast); this file only
// talks to the page. studio.js creates it with a host:
//   StudioPodcastUI(host) → { open(), markers(), addMarkerHere(), close() }
// host: t, lang, data(), proj(), setProject(fields, opts), putShow(s),
//   removeShow(id), newId(kind), playhead(), seek(t), renderMix(r, rate),
//   mixRange() → { a, b } | null, mixProblem() → "" | toast key,
//   fs(), dialog(), saveFile(blob, name, mime, desc, ext) → Promise<bool>,
//   credits() → the credits text of the open project (licence cards), mixParts, mixLen,
//   toast(text), showDlg(id), hideDlg(id), radioChips(...), shellOpen(app, target),
//   encoder (StudioEncode)
// Text goes onto the page with textContent only.
// ============================================================
(function (root) {
  "use strict";

  function StudioPodcastUI(H) {
    var P = root.StudioPodcast, E = H.encoder, t = H.t;
    var $ = function (id) { return document.getElementById(id); };
    var cur = "";                 // the show in the form ("" = a new one)
    var busy = false;
    var epPrefs = { kbps: 96, ch: 1 };
    var LANGS = ["el", "en", "de", "fr", "it", "es", "pt", "nl", "sv", "pl", "tr", "bg", "ro", "sq", "sr", "ru", "uk", "ar", "he", "ja", "zh"];
    var LANG3 = { el: "ell", en: "eng", de: "deu", fr: "fra", it: "ita", es: "spa", pt: "por", nl: "nld", sv: "swe", pl: "pol",
      tr: "tur", bg: "bul", ro: "ron", sq: "sqi", sr: "srp", ru: "rus", uk: "ukr", ar: "ara", he: "heb", ja: "jpn", zh: "zho" };

    function el(tag, cls, text) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text !== undefined) n.textContent = text;
      return n;
    }
    function opt(sel, value, label) { var o = el("option", "", label); o.value = value; sel.appendChild(o); return o; }
    function status(id, text) { $(id).textContent = text || ""; }
    function dat() { return H.data(); }
    function show() { return cur ? P.findShow(dat(), cur) : null; }
    function proj() { return H.proj(); }
    function curEp() { var p = proj(); return p && p.sh === cur && cur ? P.normEp(p.ep) : null; }
    function langName(code) {
      try { return new Intl.DisplayNames([H.lang], { type: "language" }).of(code) || code; } catch (e) { return code; }
    }
    function fmtDate(ms) { return new Date(ms).toISOString().slice(0, 10); }
    function dayMs(v) {
      var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
      return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], 8, 0, 0) : 0;
    }
    function mb(bytes) { return (Math.round(bytes / 100000) / 10).toLocaleString(H.lang) + " MB"; }

    // ---------- the form: show ----------
    function fillSelects() {
      var lang = $("pod-lang");
      if (!lang.options.length) LANGS.forEach(function (c) { opt(lang, c, langName(c) + " (" + c + ")"); });
      var cat = $("pod-cat");
      if (!cat.options.length) {
        opt(cat, "", t("pod.catNone"));
        Object.keys(P.CATS).forEach(function (c) {
          opt(cat, c, t("pod.cat." + c) !== "pod.cat." + c ? t("pod.cat." + c) : c);
          P.CATS[c].forEach(function (s) { opt(cat, c + "|" + s, "  " + (t("pod.cat." + c) !== "pod.cat." + c ? t("pod.cat." + c) : c) + " › " + s); });
        });
      }
      var ty = $("pod-type");
      if (!ty.options.length) P.TYPES.forEach(function (v) { opt(ty, v, t("pod.type." + v)); });
      var et = $("pod-ep-type");
      if (!et.options.length) P.EP_TYPES.forEach(function (v) { opt(et, v, t("pod.epType." + v)); });
    }
    function renderShowPick() {
      var sel = $("pod-show"), list = P.shows(dat());
      sel.innerHTML = "";
      list.forEach(function (s) { opt(sel, s.id, s.title || t("pod.untitledShow")); });
      opt(sel, "", t("pod.newShow"));
      if (cur && !list.some(function (s) { return s.id === cur; })) cur = "";
      sel.value = cur;
    }
    function fillShow() {
      var s = show() || P.normShow({ id: "hnewshow00", m: 0, lang: LANGS.indexOf(H.lang) >= 0 ? H.lang : "en" });
      $("pod-title").value = s.title;
      $("pod-author").value = s.author;
      $("pod-desc").value = s.desc;
      $("pod-lang").value = s.lang;
      if ($("pod-lang").value !== s.lang) { opt($("pod-lang"), s.lang, s.lang); $("pod-lang").value = s.lang; }
      $("pod-cat").value = s.cat ? (s.sub ? s.cat + "|" + s.sub : s.cat) : "";
      $("pod-explicit").checked = s.explicit;
      $("pod-type").value = s.type;
      $("pod-url").value = s.url;
      $("pod-email").value = s.email;
      $("pod-fund").value = s.fund;
      $("pod-del").hidden = !cur;
      $("pod-cover-sec").hidden = !cur;
      status("pod-show-err", "");
      renderCover(s);
    }
    var coverUrl = "";
    function renderCover(s) {
      var img = $("pod-cover-img");
      if (coverUrl) { URL.revokeObjectURL(coverUrl); coverUrl = ""; }
      img.hidden = true;
      $("pod-cover-none").hidden = !!(s && s.cover);
      var fs = H.fs();
      if (!s || !s.cover || !fs) return;
      Promise.resolve(fs.readBlob(s.cover)).then(function (b) {
        if (!b || show() !== null && show().cover !== s.cover) return;
        coverUrl = URL.createObjectURL(b);
        img.src = coverUrl; img.hidden = false;
      }, function () { $("pod-cover-none").hidden = false; });
    }
    function readShowForm() {
      var cat = $("pod-cat").value.split("|");
      return {
        title: $("pod-title").value, author: $("pod-author").value, desc: $("pod-desc").value,
        lang: $("pod-lang").value, cat: cat[0] || "", sub: cat[1] || "",
        explicit: $("pod-explicit").checked, type: $("pod-type").value,
        url: $("pod-url").value, email: $("pod-email").value, fund: $("pod-fund").value
      };
    }
    function saveShow() {
      var f = readShowForm(), old = show();
      if (!P.normShow(Object.assign({ id: "hcheck0000", m: 0 }, f)).title) { status("pod-show-err", t("pod.err.title")); $("pod-title").focus(); return null; }
      var url = P.siteUrl(f.url);
      if (f.url.trim() && !url) { status("pod-show-err", t("pod.err.url")); $("pod-url").focus(); return null; }
      if (f.email.trim() && !P.normShow(Object.assign({ id: "hcheck0000", m: 0 }, f)).email) { status("pod-show-err", t("pod.err.email")); $("pod-email").focus(); return null; }
      if (f.fund.trim() && !P.normShow(Object.assign({ id: "hcheck0000", m: 0 }, f)).fund) { status("pod-show-err", t("pod.err.fund")); $("pod-fund").focus(); return null; }
      var s = P.normShow(Object.assign({}, old || {}, f, { id: old ? old.id : H.newId("h"), m: 0 }));
      // the feed's identity is made once, from the first site address, and kept
      if (!s.guid && s.url) s.guid = P.feedGuid(P.feedUrl(s));
      H.putShow(s);
      cur = s.id;
      status("pod-show-err", "");
      H.toast(t("pod.saved"));
      render();
      return s;
    }
    function deleteShow() {
      var s = show();
      if (!s) return;
      var eps = P.episodes(dat(), s.id);
      ask(t("pod.delAsk", { name: s.title || t("pod.untitledShow"), n: eps.length }), t("pod.del"), function () {
        // the projects stay; they only leave the show
        P.episodes(dat(), s.id).forEach(function (e) { H.setProject({ sh: undefined, ep: undefined }, { pid: e.p.id }); });
        H.removeShow(s.id);
        cur = "";
        render();
      });
    }
    // a themed yes/no over the podcast dialog (R14); yes runs fn
    var askFn = null;
    function ask(text, yesLabel, fn) {
      askFn = fn;
      $("pod-ask-text").textContent = text;
      $("pod-ask-yes").textContent = yesLabel || t("btn.ok");
      H.showDlg("pod-ask");
      $("pod-ask-no").focus();
    }

    // ---------- the cover: a square JPEG of 1400–3000 px, no metadata ----------
    function pickCover() {
      var s = show(), dlg = H.dialog(), fs = H.fs();
      if (!s || !fs) { H.toast(t("pod.err.noDisk")); return; }
      var pick = dlg && typeof dlg.openFile === "function" ? dlg.openFile("image/jpeg,image/png,image/webp") : H.pickLocal("image/*");
      Promise.resolve(pick).then(function (file) {
        if (!file) return;
        status("pod-show-err", t("pod.coverBusy"));
        return squareJpeg(file).then(function (blob) {
          var path = P.coverPath(s.id, "jpg");
          return Promise.resolve(fs.mkdir(P.showDir(s.id))).then(function () { return fs.writeBlob(path, blob); }).then(function () {
            H.putShow(Object.assign({}, s, { cover: path }));
            status("pod-show-err", "");
            render();
          });
        });
      }).catch(function (e) {
        status("pod-show-err", e && e.message === "small" ? t("pod.err.coverSmall") : t("pod.err.cover"));
      });
    }
    // centre square, 1400–3000 px, redrawn (drops EXIF: places, cameras)
    function squareJpeg(file) {
      if (typeof createImageBitmap !== "function") return Promise.reject(new Error("img"));
      return createImageBitmap(file).then(function (bmp) {
        var side = Math.min(bmp.width, bmp.height);
        if (side < 1400) { if (bmp.close) bmp.close(); throw new Error("small"); }
        var out = Math.min(3000, side), c = document.createElement("canvas");
        c.width = c.height = out;
        var g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, out, out);
        g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out);
        if (bmp.close) bmp.close();
        return new Promise(function (res, rej) { c.toBlob(function (b) { if (b) res(b); else rej(new Error("img")); }, "image/jpeg", 0.9); });
      });
    }
    // Atelier: a new 3000 × 3000 design holding the cover (or a plain square)
    function coverInAtelier() {
      var s = show(), fs = H.fs();
      if (!s || !fs || !root.crypto || !root.crypto.subtle) { H.toast(t("pod.err.noDisk")); return; }
      var blobP = s.cover ? Promise.resolve(fs.readBlob(s.cover)) : new Promise(function (res) {
        var c = document.createElement("canvas"); c.width = c.height = 3000;
        var g = c.getContext("2d"); g.fillStyle = "#1d1d22"; g.fillRect(0, 0, 3000, 3000);
        c.toBlob(res, "image/png");
      });
      blobP.then(function (blob) {
        return blob.arrayBuffer().then(function (buf) { return root.crypto.subtle.digest("SHA-256", buf); }).then(function (h) {
          var hex = Array.prototype.map.call(new Uint8Array(h), function (v) { return (v < 16 ? "0" : "") + v.toString(16); }).join("");
          var path = "/internal/Assets/" + hex + (blob.type === "image/png" ? ".png" : ".jpg");
          return Promise.resolve(fs.mkdir("/internal/Assets")).then(function () { return fs.writeBlob(path, blob); }).then(function () {
            H.hideDlg("pod-dlg");
            H.toast(t("pod.atelierHint"));
            H.shellOpen("atelier", { newPicture: { path: path, w: 3000, h: 3000, name: s.title || t("pod.untitledShow") } });
          });
        });
      }).catch(function () { H.toast(t("pod.err.cover")); });
    }

    // ---------- the form: this project as an episode ----------
    function fillEp() {
      var p = proj(), s = show();
      var sec = $("pod-ep-sec");
      sec.hidden = !s || !p;
      if (!s || !p) return;
      var ep = curEp(), here = !!ep;
      $("pod-ep-join").hidden = here;
      $("pod-ep-form").hidden = !here;
      if (!here) {
        $("pod-ep-other").textContent = p.sh && p.sh !== s.id ? t("pod.epOther", { name: (P.findShow(dat(), p.sh) || {}).title || t("pod.untitledShow") }) : "";
        return;
      }
      $("pod-ep-n").value = ep.n || "";
      $("pod-ep-se").value = ep.se || "";
      $("pod-ep-type").value = ep.type;
      $("pod-ep-title").value = ep.title;
      $("pod-ep-title").placeholder = p.name || "";
      $("pod-ep-desc").value = ep.desc;
      $("pod-ep-date").value = ep.date ? fmtDate(ep.date) : "";
      $("pod-ep-explicit").checked = ep.explicit;
      epPrefs = { kbps: ep.kbps, ch: ep.ch };
      renderEpChips();
      var mk = P.normMarkers(p.mk), r = H.mixRange();
      var chs = P.chapters(mk, r ? r.b - r.a : 0, t("pod.intro"));
      $("pod-ep-ch").textContent = chs.length ? t("pod.chapters", { n: chs.length }) : t("pod.noChapters");
      var e = { p: p, ep: ep, mk: mk };
      $("pod-ep-file").textContent = ep.file ? t("pod.fileReady", { d: P.fmtDur(ep.dur), s: mb(ep.bytes) }) + (P.stale(e) ? " " + t("pod.stale") : "") : t("pod.fileNone");
      $("pod-ep-go").textContent = ep.file ? t("pod.remake") : t("pod.make");
      $("pod-ep-tr").disabled = !ep.file;
      $("pod-ep-host").disabled = !ep.file;
      trState(s, ep);
      status("pod-ep-err", "");
    }
    function renderEpChips() {
      H.radioChips($("pod-ep-ch-pick"), [1, 2], epPrefs.ch, function (v) { return t(v === 1 ? "pod.mono" : "pod.stereo"); }, function (v) { epPrefs.ch = v; renderEpChips(); });
      H.radioChips($("pod-ep-kbps"), P.KBPS, epPrefs.kbps, function (v) { return t("kbps", { n: v }); }, function (v) { epPrefs.kbps = v; renderEpChips(); });
      $("pod-ep-size").textContent = t("pod.sizeHint", { s: mb(epPrefs.kbps * 1000 / 8 * 3600) });
    }
    function readEp() {
      var ep = curEp() || P.normEp({}), num = function (id, max) { var v = parseInt($(id).value, 10); return isFinite(v) && v > 0 ? Math.min(max, v) : 0; };
      return Object.assign({}, ep, {
        n: num("pod-ep-n", P.LIM.epNo), se: num("pod-ep-se", P.LIM.season), type: $("pod-ep-type").value,
        title: $("pod-ep-title").value, desc: $("pod-ep-desc").value, date: dayMs($("pod-ep-date").value) || ep.date,
        explicit: $("pod-ep-explicit").checked, kbps: epPrefs.kbps, ch: epPrefs.ch
      });
    }
    function saveEp(quiet) {
      if (!curEp()) return;
      H.setProject({ ep: P.normEp(readEp()) });
      if (!quiet) H.toast(t("pod.saved"));
      render();
    }
    function joinShow() {
      var s = show(), p = proj();
      if (!s || !p) return;
      var n = P.nextEpNo(dat(), s.id);
      H.setProject({ sh: s.id, ep: P.normEp({ n: n, type: "full", title: p.name || "", date: 0, kbps: 96, ch: 1 }) });
      render();
    }
    function leaveShow() {
      var ep = curEp();
      if (!ep) return;
      var go = function () { H.setProject({ sh: undefined, ep: undefined }); render(); };
      if (ep.file) ask(t("pod.leaveAsk"), t("pod.epLeave"), go); else go();
    }
    // the mix → MP3 with its tags and chapters → the orOS disk
    function makeFile() {
      var s = show(), p = proj(), fs = H.fs();
      if (busy || !s || !p) return;
      if (!fs || typeof fs.mkdir !== "function") { status("pod-ep-err", t("pod.err.noDisk")); return; }
      var problem = H.mixProblem();
      if (problem) { status("pod-ep-err", t(problem)); return; }
      var r = H.mixRange(), ep = P.normEp(readEp());
      if (r.b - r.a > P.LIM.dur) { status("pod-ep-err", t("pod.err.long")); return; }
      var eps = P.episodes(dat(), s.id), taken = {};
      eps.forEach(function (e) { if (e.p.id !== p.id && e.ep.slug) taken[e.ep.slug] = 1; });
      if (!ep.slug) ep.slug = P.epSlug(ep, ep.title || p.name, taken);
      if (!ep.guid) ep.guid = P.epGuid(s.id, p.id);
      if (!ep.date) ep.date = Date.now();
      var path = P.epPath(s.id, ep.slug), mk = P.normMarkers(p.mk);
      busy = true; setBusy();
      status("pod-ep-err", t("export.busy"));
      var dur = 0;
      encodeEp(s, p, ep, r, function (x) { status("pod-ep-err", x); }).then(function (made) {
        dur = made.dur;
        var blob = made.blob;
        return Promise.resolve(fs.mkdir(P.DIR)).then(function () { return fs.mkdir(P.showDir(s.id)); })
          .then(function () { return fs.writeBlob(path, blob); })
          .then(function () {
            if (ep.file && ep.file !== path && fs.rm) {
              Promise.resolve(fs.rm(ep.file)).catch(function () {});
              moveTranscript(fs, ep.file.replace(/\.mp3$/, ".vtt"), path.replace(/\.mp3$/, ".vtt"));
            }
            H.setProject({ ep: P.normEp(Object.assign({}, ep, { file: path, bytes: blob.size, dur: dur, mh: P.markerHash(mk) })) }, { pid: p.id });
          });
      }).then(function () {
        busy = false; setBusy();
        H.toast(t("pod.fileMade"));
        render();
      }, function () {
        busy = false; setBusy();
        status("pod-ep-err", t("toast.exportFail"));
      });
    }
    // the mix → the episode's MP3 (its tags, cover, chapters, kbps and
    // channels). The mix arrives in parts (five-minute parts past an hour)
    // and each is encoded as it comes, so a three-hour episode is never
    // whole in memory. → Promise<{ blob, dur }>
    function encodeEp(s, p, ep, r, say) {
      var rate = 44100, total = H.mixLen(r, rate), dur = total / rate, enc = null, mk = P.normMarkers(p.mk);
      return coverBytes(s).then(function (cover) {
        var e = { p: p, ep: ep, mk: mk };
        var tags = P.id3Tags(s, e, { dur: dur, intro: t("pod.intro"), untitled: t("pod.untitledEp"), cover: cover, lang3: LANG3[s.lang.slice(0, 2)] || "", tool: "orOS Studio" });
        var opts = E.id3v24 ? { title: tags.title, tags: tags } : { title: tags.title };
        enc = new E.Mp3Encoder(null, rate, ep.kbps, Object.assign(opts, { channels: ep.ch === 1 ? 1 : 2, samples: total }));
        var drain = function () {
          return new Promise(function (res, rej) {
            var step = function () {
              try {
                var before = enc.done, end = enc.step(60);
                if (end || enc.done === before) { res(); return; }
              } catch (err) { rej(err); return; }
              say(t("export.encoding", { n: Math.floor(enc.progress() * 100) }));
              H.soon(step);                       // SX4: also in a window not on screen
            };
            H.soon(step);
          });
        };
        return H.mixParts(r, rate, function (chans) {
          enc.push(ep.ch === 1 ? [mono(chans)] : chans);
          return drain();
        }, function (i, n) { say(t("export.part", { i: i, n: n })); }).then(drain).then(function () {
          return Promise.resolve(enc.bytes()).then(function (bytes) { return { blob: new Blob([bytes], { type: "audio/mpeg" }), dur: dur }; });
        });
      });
    }
    // SX2 (Gate export episode on): the open project's episode MP3, as
    // makeFile makes it, without touching the episode (no file, no record).
    // → Promise<{ name, blob } | { why }>
    function epFile(say) {
      var p = proj(), s = p && p.sh ? P.findShow(dat(), p.sh) : null;
      if (!p || !s) return Promise.resolve({ why: "notEpisode" });
      var problem = H.mixProblem();
      if (problem) return Promise.resolve({ why: problem === "toast.missing" ? "missingSounds" : "empty" });
      var r = H.mixRange(), ep = P.normEp(p.ep);
      if (r.b - r.a > P.LIM.dur) return Promise.resolve({ why: "long" });
      var name = (ep.slug || P.epSlug(ep, ep.title || p.name, {})) + ".mp3";
      return encodeEp(s, p, ep, r, say || function () {}).then(function (m) { return { name: name, blob: m.blob }; }, function () { return { why: "encode" }; });
    }
    function mono(chans) {
      if (chans.length < 2) return chans[0];
      var a = chans[0], b = chans[1], out = new Float32Array(a.length);
      for (var i = 0; i < a.length; i++) out[i] = (a[i] + b[i]) * 0.5;
      return out;
    }
    function coverBytes(s) {
      var fs = H.fs();
      if (!s.cover || !fs) return Promise.resolve(null);
      return Promise.resolve(fs.readBlob(s.cover)).then(function (b) {
        return b && b.size <= 2 * 1024 * 1024 ? b.arrayBuffer().then(function (buf) { return { mime: "image/jpeg", bytes: new Uint8Array(buf) }; }) : null;
      }, function () { return null; });
    }

    // ---------- the episodes of the show ----------
    function renderEps() {
      var s = show(), ul = $("pod-eps");
      ul.innerHTML = "";
      $("pod-eps-sec").hidden = !s;
      if (!s) return;
      var eps = P.episodes(dat(), s.id);
      $("pod-eps-none").hidden = eps.length > 0;
      eps.forEach(function (e) {
        var li = el("li", "pod-ep" + (proj() && e.p.id === proj().id ? " cur" : ""));
        var kind = e.ep.type !== "full" ? t("pod.epType." + e.ep.type) : e.ep.n ? "#" + e.ep.n : "";
        li.appendChild(el("span", "pod-ep-t", (kind ? kind + " · " : "") + (e.ep.title || e.p.name || t("pod.untitledEp"))));
        var state = !e.ep.file ? t("pod.draft") : P.stale(e) ? t("pod.staleShort") : fmtDate(e.ep.date) + " · " + P.fmtDur(e.ep.dur);
        li.appendChild(el("span", "hint small", state));
        ul.appendChild(li);
      });
    }

    // ---------- the site: what is missing, the ZIP ----------
    function renderSite() {
      var s = show();
      $("pod-site-sec").hidden = !s;
      if (!s) return;
      var eps = P.episodes(dat(), s.id), miss = P.problems(s, eps);
      var list = $("pod-miss");
      list.innerHTML = "";
      miss.forEach(function (k) { list.appendChild(el("li", "", t("pod.miss." + k))); });
      list.hidden = !miss.length;
      $("pod-zip").disabled = busy || miss.length > 0;
      var feed = P.feedUrl(s);
      $("pod-feed").textContent = feed || t("pod.noFeed");
      $("pod-feed-copy").disabled = !feed;
      $("pod-subscribe").hidden = !feed || !podcastsHost();
      renderGh();
      renderDav();
    }
    function podcastsHost() {
      try { var w = root.parent; return w && w !== root && typeof w.__orosOpenPodcastsAdd === "function" ? w : null; } catch (e) { return null; }
    }
    function copyFeed() {
      var s = show(), feed = s && P.feedUrl(s);
      if (!feed) return;
      var done = function () { H.toast(t("pod.copied")); };
      try { navigator.clipboard.writeText(feed).then(done, function () { H.toast(feed); }); } catch (e) { H.toast(feed); }
    }
    function subscribe() {
      var s = show(), w = podcastsHost();
      if (!s || !w) return;
      H.hideDlg("pod-dlg");
      w.__orosOpenPodcastsAdd(P.feedUrl(s));
    }
    // a Blob, also one made in the shell's window (orosFS reads there)
    function isBlob(x) { return !!x && typeof x.slice === "function" && typeof x.size === "number" && typeof x.arrayBuffer === "function"; }
    // read a Blob a piece at a time → its CRC-32
    function blobCrc(blob) {
      var CH = 4 * 1024 * 1024, off = 0, crc;
      var next = function () {
        if (off >= blob.size) return Promise.resolve(crc === undefined ? 0 : crc);
        return blob.slice(off, off + CH).arrayBuffer().then(function (buf) {
          crc = P.crc32(new Uint8Array(buf), crc); off += CH;
          return next();
        });
      };
      return next();
    }
    function makeZip() {
      var s = show(), fs = H.fs();
      if (busy || !s || !fs) return;
      var eps = P.episodes(dat(), s.id).filter(function (e) { return !!e.ep.file; });
      var stale = eps.filter(P.stale);
      if (stale.length) return ask(t("pod.staleAsk", { n: stale.length }), t("pod.zip"), function () { zipNow(s, fs, eps); });
      zipNow(s, fs, eps);
    }
    // everything the site holds: [{ name, data (Uint8Array or Blob) }]
    // keep: <item>s of the published feed this device does not have (P2)
    function siteItems(s, fs, eps, now, keep) {
      return Promise.all(eps.map(function (e) {
        return readMaybe(fs, P.trPath(s.id, e.ep.slug)).then(function (b) { return Object.assign({}, e, { tr: !!b, trBlob: b }); });
      })).then(function (list) { return siteItemsWith(s, fs, list, now, keep); });
    }
    function siteItemsWith(s, fs, eps, now, keep) {
      var f = P.files(s, eps);
      var words = {
        feed: t("pod.page.feed"), support: t("pod.page.support"), episode: t("pod.page.episode"), season: t("pod.page.season"),
        trailer: t("pod.epType.trailer"), bonus: t("pod.epType.bonus"), untitled: t("pod.untitledEp"), credit: t("pod.page.credit"),
        transcript: t("tr.btn")
      };
      var items = [
        { name: f.feed, data: P.textBytes(P.feedXml(s, eps, { now: now, untitled: t("pod.untitledEp"), fundLabel: t("pod.page.support"), keep: keep || [] })) },
        { name: f.page, data: P.textBytes(P.pageHtml(s, eps, words)) },
        { name: f.style, data: P.textBytes(P.PAGE_CSS) }
      ];
      eps.forEach(function (e, i) {
        var fe = f.eps[i];
        if (fe.chapters) items.push({ name: fe.chapters, data: P.textBytes(P.chaptersJson(P.chapters(e.mk, e.ep.dur, t("pod.intro")), t("pod.chapter"))) });
        if (fe.transcript && e.trBlob) items.push({ name: fe.transcript, data: e.trBlob });
      });
      var blobs = [{ name: f.cover, path: s.cover }].concat(eps.map(function (e, i) { return { name: f.eps[i].audio, path: e.ep.file }; }));
      var missing = [];
      return Promise.all(blobs.map(function (b) {
        return Promise.resolve(fs.readBlob(b.path)).then(function (blob) {
          if (!blob) throw new Error("gone");
          return { name: b.name, data: blob };
        }, function () { missing.push(b.name); return null; });
      })).then(function (got) {
        if (missing.length) { var e = new Error("missing"); e.list = missing; throw e; }
        return items.concat(got);
      });
    }
    function siteFail(e) {
      if (e && e.message === "missing") return t("pod.err.missing", { list: (e.list || []).join(", ") });
      if (e && e.message === "zip-big") return t("pod.err.big");
      if (e && /^gh-/.test(e.code || "")) return t("pod.gh.err." + e.code.slice(3));
      if (e && /^dav-/.test(e.code || "")) return t("pod.dav.err." + e.code.slice(4));
      return t("toast.exportFail");
    }
    // the published feed (if any): its episodes this device does not have are kept
    // strict: a feed that cannot be read stops the publish (GitHub); the ZIP
    // goes on without it (a site not online yet, or no CORS on that host)
    function publishedKeep(s, eps, read, strict) {
      return Promise.resolve().then(read).then(function (xml) { return P.keepItems(xml || "", P.guidsOf(eps)); }, function (e) {
        if (strict) throw e;
        return [];
      });
    }
    function fetchFeed(s) {
      var url = P.feedUrl(s);
      if (!url || typeof fetch !== "function") return Promise.resolve("");
      return fetch(url, { cache: "no-store", credentials: "omit" }).then(function (r) { return r.ok ? r.text() : ""; }, function () { return ""; });
    }
    function zipNow(s, fs, eps) {
      if (busy) return;
      var now = Date.now(), items;
      busy = true; setBusy();
      status("pod-site-err", t("pod.zipBusy"));
      publishedKeep(s, eps, function () { return fetchFeed(s); }).then(function (keep) {
        return siteItems(s, fs, eps, now, keep);
      }).then(function (got) {
        items = got;
        var crcs = [];
        var seq = items.reduce(function (pr, it) {
          return pr.then(function () {
            return isBlob(it.data) ? blobCrc(it.data) : P.crc32(it.data);
          }).then(function (c) { crcs.push(c); });
        }, Promise.resolve());
        return seq.then(function () {
          var parts = P.zipParts(items.map(function (it, i) {
            return { name: it.name, size: isBlob(it.data) ? it.data.size : it.data.length, crc: crcs[i] };
          }), new Date(now));
          var zip = new Blob(parts.map(function (x) { return typeof x === "number" ? items[x].data : x; }), { type: "application/zip" });
          return H.saveFile(zip, P.slug(s.title, "podcast") + "-site.zip", "application/zip", "ZIP", ".zip");
        });
      }).then(function (ok) {
        busy = false; setBusy();
        status("pod-site-err", ok ? t("pod.zipDone", { url: s.url }) : "");
      }, function (e) {
        busy = false; setBusy();
        status("pod-site-err", siteFail(e));
      });
    }

    // ---------- GitHub Pages (P2): the person's own repository and token ----------
    // device-only: { token, repos: { showId: "owner/repo" } }; never synced
    var GH_KEY = "oros-studio-gh";
    function ghConf() {
      try {
        var c = JSON.parse(root.localStorage.getItem(GH_KEY) || "null");
        if (c && typeof c === "object") return { token: typeof c.token === "string" ? c.token : "", repos: c.repos && typeof c.repos === "object" ? c.repos : {} };
      } catch (e) { /* private window */ }
      return { token: "", repos: {} };
    }
    function ghSave(c) {
      try {
        if (!c.token && !Object.keys(c.repos).length) root.localStorage.removeItem(GH_KEY);
        else root.localStorage.setItem(GH_KEY, JSON.stringify(c));
        return true;
      } catch (e) { return false; }
    }
    function renderGh() {
      var s = show(), G = root.StudioGhPages;
      $("pod-gh-sec").hidden = !s || !G;
      if (!s || !G) return;
      var c = ghConf(), repo = G.parseRepo(c.repos[s.id] || "");
      if (document.activeElement !== $("pod-gh-repo")) $("pod-gh-repo").value = repo ? G.repoName(repo) : "";
      $("pod-gh-token-set").hidden = !c.token;
      $("pod-gh-token-row").hidden = !!c.token;
      $("pod-gh-forget").hidden = !c.token;
      var miss = P.problems(s, P.episodes(dat(), s.id)).filter(function (k) { return k !== "url"; });
      var r = G.parseRepo($("pod-gh-repo").value);
      $("pod-gh-go").disabled = busy || miss.length > 0;
      var where = r ? G.pagesUrl(r) : "";
      $("pod-gh-where").textContent = where && s.url && s.url !== where ? t("pod.gh.other", { url: s.url, pages: where }) : "";
    }
    function ghStep(k, i, n) {
      status("pod-gh-err", k === "file" ? t("pod.gh.step.file", { i: i, n: n }) : t("pod.gh.step." + k));
    }
    function sha1Hex(bytes) {
      var G = root.StudioGhPages;
      try {
        if (root.crypto && root.crypto.subtle) return root.crypto.subtle.digest("SHA-1", bytes).then(function (d) { return G.hex(new Uint8Array(d)); });
      } catch (e) { /* fall through */ }
      return G.hex(P.sha1(bytes));
    }
    function bytesOf(d) { return isBlob(d) ? d.arrayBuffer().then(function (b) { return new Uint8Array(b); }) : d; }
    function publishGh() {
      var s = show(), fs = H.fs(), G = root.StudioGhPages;
      if (busy || !s || !fs || !G) return;
      var repo = G.parseRepo($("pod-gh-repo").value);
      if (!repo) { status("pod-gh-err", t("pod.gh.err.repo")); $("pod-gh-repo").focus(); return; }
      var c = ghConf(), typed = $("pod-gh-token").value.trim();
      if (!c.token) {
        if (!G.tokenOk(typed)) { status("pod-gh-err", t("pod.gh.err.token")); $("pod-gh-token").focus(); return; }
        c.token = typed;
      }
      c.repos[s.id] = G.repoName(repo);
      if (!ghSave(c)) { status("pod-gh-err", t("pod.gh.err.store")); return; }
      $("pod-gh-token").value = "";
      // no site address yet: GitHub Pages' own, which also makes the feed's guid
      if (!s.url) {
        s = P.normShow(Object.assign({}, s, { url: G.pagesUrl(repo), m: 0 }));
        if (!s.guid) s.guid = P.feedGuid(P.feedUrl(s));
        H.putShow(s);
        fillShow();
      }
      var eps = P.episodes(dat(), s.id).filter(function (e) { return !!e.ep.file; });
      var stale = eps.filter(P.stale);
      var go = function () { ghNow(s, fs, eps, repo, c.token); };
      if (stale.length) ask(t("pod.staleAsk", { n: stale.length }), t("pod.gh.go"), go); else go();
    }
    function ghNow(s, fs, eps, repo, token) {
      if (busy) return;
      var G = root.StudioGhPages, now = Date.now();
      var deps = { fetch: function (u, i) { return root.fetch(u, i); }, token: token, sha1: sha1Hex, bytes: bytesOf };
      busy = true; setBusy();
      ghStep("feed");
      publishedKeep(s, eps, function () { return G.readFile(deps, repo, "feed.xml"); }, true).then(function (keep) {
        return siteItems(s, fs, eps, now, keep);
      }).then(function (items) {
        return G.publish(deps, repo, items.map(function (it) { return { path: it.name, data: it.data }; }), { onStep: ghStep, message: "orOS Studio: " + s.title });
      }).then(function (res) {
        busy = false; setBusy();
        var url = res.pages || s.url;
        var msg = res.changed ? t("pod.gh.done", { url: url }) : t("pod.gh.same", { url: url });
        if (res.pagesManual) msg += " " + t("pod.gh.pagesOff", { repo: G.repoName(repo) });
        if (res.pages && res.pages !== s.url) msg += " " + t("pod.gh.other", { url: s.url, pages: res.pages });
        status("pod-gh-err", msg);
      }, function (e) {
        busy = false; setBusy();
        if (e && e.code === "gh-auth") { var c = ghConf(); c.token = ""; ghSave(c); renderGh(); }
        status("pod-gh-err", siteFail(e));
      });
    }
    function forgetToken() {
      var c = ghConf();
      c.token = "";
      ghSave(c);
      status("pod-gh-err", t("pod.gh.forgot"));
      renderGh();
    }

    // ---------- Nextcloud / WebDAV (P4): the person's own folder and app password ----------
    // device-only: { shows: { showId: { url, user, relay, share, pass, sent } } }; never synced
    var DAV_KEY = "oros-studio-dav", davFor = null;
    function davAll() {
      try {
        var c = JSON.parse(root.localStorage.getItem(DAV_KEY) || "null");
        if (c && typeof c === "object" && c.shows && typeof c.shows === "object") return c;
      } catch (e) { /* private window */ }
      return { shows: {} };
    }
    function davConf(id) {
      var c = davAll().shows[id];
      if (c && typeof c === "object") {
        return { url: typeof c.url === "string" ? c.url : "", user: typeof c.user === "string" ? c.user : "", relay: c.relay === true,
                 share: typeof c.share === "string" ? c.share : "", pass: typeof c.pass === "string" ? c.pass : "",
                 sent: c.sent && typeof c.sent === "object" ? c.sent : {} };
      }
      // first time: the account of Settings › Sync over WebDAV, if there is one (never its password)
      var d = null;
      try { d = JSON.parse(root.localStorage.getItem("oros-dav-conf") || "null"); } catch (e) { d = null; }
      var ok = d && typeof d.url === "string" && typeof d.user === "string";
      return { url: ok ? d.url + "/" : "", user: ok ? d.user : "", relay: !!(ok && d.relay === true), share: "", pass: "", sent: {}, fresh: true };
    }
    function davSave(id, c) {
      try {
        var all = davAll();
        if (c) all.shows[id] = { url: c.url, user: c.user, relay: c.relay, share: c.share, pass: c.pass, sent: c.sent || {} };
        else delete all.shows[id];
        if (!Object.keys(all.shows).length) root.localStorage.removeItem(DAV_KEY);
        else root.localStorage.setItem(DAV_KEY, JSON.stringify(all));
        return true;
      } catch (e) { return false; }
    }
    // davpub.js is loaded when the podcast dialog first opens (Studio's
    // first-open budget); it is in the sw.js precache, so it works offline
    var davLoading = false;
    function loadDav() {
      if (root.StudioDavPub || davLoading || !root.document) return;
      davLoading = true;
      var sc = document.createElement("script");
      sc.src = "davpub.js";
      sc.onload = function () { renderDav(); };
      sc.onerror = function () { davLoading = false; };
      document.head.appendChild(sc);
    }
    function renderDav() {
      var s = show(), D = root.StudioDavPub;
      $("pod-dav-sec").hidden = !s || !D;
      if (!s || !D) return;
      var c = davConf(s.id);
      // the form is filled when another show is shown, so what is being typed stays
      if (davFor !== s.id) {
        davFor = s.id;
        ["url", "share", "user"].forEach(function (k) { $("pod-dav-" + k).value = c[k]; });
        $("pod-dav-pass").value = "";
      }
      $("pod-dav-pass-set").hidden = !c.pass;
      $("pod-dav-pass-row").hidden = !!c.pass;
      $("pod-dav-forget").hidden = !c.pass;
      var miss = P.problems(s, P.episodes(dat(), s.id)).filter(function (k) { return k !== "url"; });
      $("pod-dav-go").disabled = busy || miss.length > 0;
      var sh = D.parseShare($("pod-dav-share").value);
      $("pod-dav-where").textContent = sh && s.url && s.url !== sh.base ? t("pod.dav.other", { url: s.url, pub: sh.base }) : "";
    }
    function davStep(k, i, n) {
      status("pod-dav-err", k === "file" ? t("pod.gh.step.file", { i: i, n: n }) : t("pod.dav.step." + k));
    }
    function publishDav() {
      var s = show(), fs = H.fs(), D = root.StudioDavPub;
      if (busy || !s || !fs || !D) return;
      var c = davConf(s.id);
      c.url = D.normFolder($("pod-dav-url").value);
      if (!c.url) { status("pod-dav-err", t("pod.dav.err.url")); $("pod-dav-url").focus(); return; }
      var sh = D.parseShare($("pod-dav-share").value);
      if (!sh) { status("pod-dav-err", t("pod.dav.err.share")); $("pod-dav-share").focus(); return; }
      c.share = $("pod-dav-share").value.trim();
      c.user = $("pod-dav-user").value.trim();
      if (!c.user) { status("pod-dav-err", t("pod.dav.err.user")); $("pod-dav-user").focus(); return; }
      // STRUCT-5: no relay switch. A yes given for this server (here or in
      // another app) is used; otherwise orOS asks when the browser cannot reach it.
      var R = relayApi();
      if (!c.relay && R && R.allowed(c.url)) c.relay = true;
      if (!c.pass) {
        var typed = $("pod-dav-pass").value;
        if (!typed) { status("pod-dav-err", t("pod.dav.err.pass")); $("pod-dav-pass").focus(); return; }
        c.pass = typed;
      }
      if (!davSave(s.id, c)) { status("pod-dav-err", t("pod.dav.err.store")); return; }
      $("pod-dav-pass").value = "";
      // no site address yet: the folder's public address, which also makes the feed's guid
      if (!s.url) {
        s = P.normShow(Object.assign({}, s, { url: sh.base, m: 0 }));
        if (!s.guid) s.guid = P.feedGuid(P.feedUrl(s));
        H.putShow(s);
        fillShow();
      }
      var eps = P.episodes(dat(), s.id).filter(function (e) { return !!e.ep.file; });
      var stale = eps.filter(P.stale);
      var go = function () { davNow(s, fs, eps, c); };
      if (stale.length) ask(t("pod.staleAsk", { n: stale.length }), t("pod.dav.go"), go); else go();
    }
    function davNow(s, fs, eps, c) {
      if (busy) return;
      var D = root.StudioDavPub, now = Date.now(), feedEtag = "";
      var deps = { fetch: function (u, i) { return root.fetch(u, i); }, conf: { url: c.url, user: c.user, relay: c.relay }, pass: c.pass, sha1: sha1Hex, bytes: bytesOf };
      busy = true; setBusy();
      davStep("feed");
      publishedKeep(s, eps, function () {
        return D.readFeed(deps).then(function (f) { feedEtag = f.etag; return f.text; });
      }, true).then(function (keep) {
        return siteItems(s, fs, eps, now, keep);
      }).then(function (items) {
        return D.publish(deps, items.map(function (it) { return { path: it.name, data: it.data }; }), { sent: c.sent, feedEtag: feedEtag, onStep: davStep });
      }).then(function (res) {
        busy = false; setBusy();
        var cc = davConf(s.id);
        cc.sent = res.sent;
        davSave(s.id, cc);
        status("pod-dav-err", res.changed ? t("pod.dav.done", { url: s.url }) : t("pod.gh.same", { url: s.url }));
      }, function (e) {
        busy = false; setBusy();
        if (e && e.code === "dav-auth") { var cc = davConf(s.id); cc.pass = ""; davSave(s.id, cc); renderDav(); }
        var R = relayApi();
        if (e && e.code === "dav-cors" && !c.relay && R) {
          R.ask(c.url).then(function (ok) {
            if (!ok) { status("pod-dav-err", siteFail(e)); return; }
            var cr = davConf(s.id);
            cr.relay = true;
            davSave(s.id, cr);
            c.relay = true;
            davNow(s, fs, eps, c);
          });
          return;
        }
        status("pod-dav-err", siteFail(e));
      });
    }
    function relayApi() {
      try { var p = root.parent; return p && p !== root && p.orosRelay && typeof p.orosRelay.ask === "function" ? p.orosRelay : null; } catch (x) { return null; }
    }
    function forgetDavPass() {
      var s = show();
      if (!s) return;
      var c = davConf(s.id);
      if (!c.fresh) { c.pass = ""; davSave(s.id, c); }
      status("pod-dav-err", t("pod.dav.forgot"));
      renderDav();
    }

    // ---------- a file for another host: the episode's MP3 + a description to paste ----------
    // The show stays on its own host (Spotify for Creators and the like): no
    // feed, no site. The MP3 is the one "Make the episode file" wrote (tags,
    // cover, chapters); the notes are podcast.js hostNotes.
    var host = { file: "", name: "" };
    function hostOpen() {
      var s = show(), p = proj(), ep = curEp();
      if (!s || !p || !ep || !ep.file) return;
      var e = { p: p, ep: ep, mk: P.normMarkers(p.mk) };
      host = { file: ep.file, name: (ep.slug || "episode") };
      $("host-file").textContent = P.epTitle(e, t("pod.untitledEp")) + " · " + t("pod.fileReady", { d: P.fmtDur(ep.dur), s: mb(ep.bytes) });
      status("host-status", P.stale(e) ? t("pod.stale") : "");
      $("host-text").value = P.hostNotes(e, { dur: ep.dur, intro: t("pod.intro"), credits: H.credits ? H.credits() : "", words: { chapters: t("host.chapters") } });
      H.showDlg("host-dlg");
    }
    function hostMp3() {
      var fs = H.fs();
      if (!fs || !host.file) return;
      readMaybe(fs, host.file).then(function (b) {
        if (!b) { status("host-status", t("tr.gone")); return; }
        return H.saveFile(new Blob([b], { type: "audio/mpeg" }), host.name + ".mp3", "audio/mpeg", "MP3", ".mp3");
      });
    }
    function hostTxt() {
      var txt = $("host-text").value;
      if (txt) H.saveFile(new Blob([txt], { type: "text/plain" }), host.name + ".txt", "text/plain", "Text", ".txt");
    }
    function hostCopy() {
      var txt = $("host-text").value, done = function () { H.toast(t("cr.copied")); };
      var fallback = function () { var a = $("host-text"); a.focus(); a.select(); try { if (document.execCommand("copy")) done(); } catch (e) { /* nothing */ } };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, fallback);
      else fallback();
    }

    // ---------- the transcript (P3): on request, Whisper on this device, edited, then on the site ----------
    function readMaybe(fs, path) {
      try {
        return Promise.resolve(fs.readBlob(path)).then(function (b) { return isBlob(b) ? b : null; }, function () { return null; });
      } catch (e) { return Promise.resolve(null); }
    }
    function moveTranscript(fs, from, to) {
      if (from === to) return;
      readMaybe(fs, from).then(function (b) {
        if (!b) return;
        return Promise.resolve(fs.writeBlob(to, b)).then(function () { return fs.rm(from); });
      }).catch(function () {});
    }
    var trHas = {};   // path → true/false, as last read here
    function trState(s, ep) {
      var line = $("pod-ep-tr-state");
      if (!s || !ep || !ep.file) { line.textContent = ""; return; }
      var path = P.trPath(s.id, ep.slug), fs = H.fs();
      line.textContent = trHas[path] ? t("tr.has") : t("tr.none");
      if (!fs) return;
      readMaybe(fs, path).then(function (b) {
        trHas[path] = !!b;
        var e = curEp();
        if (e && e.slug === ep.slug) line.textContent = b ? t("tr.has") : t("tr.none");
      });
    }
    var tr = { path: "", saved: "", run: null };
    function trOpen() {
      var s = show(), ep = curEp(), fs = H.fs();
      if (!s || !ep || !ep.file) return;
      if (!fs) { status("pod-ep-err", t("pod.err.noDisk")); return; }
      tr = { path: P.trPath(s.id, ep.slug), saved: "", run: null, dur: ep.dur, file: ep.file, lang: P.asrLang(s.lang) };
      $("tr-text").value = "";
      trBusy(false);
      status("tr-status", t("tr.reading"));
      H.showDlg("tr-dlg");
      readMaybe(fs, tr.path).then(function (b) { return b ? b.text() : ""; }).then(function (txt) {
        var cues = P.parseVtt(txt);
        tr.saved = P.editText(cues);
        $("tr-text").value = tr.saved;
        status("tr-status", cues.length ? t("tr.loaded", { n: cues.length }) : t("tr.none"));
        trButtons();
      });
    }
    function trButtons() {
      var running = !!tr.run, has = !!$("tr-text").value.trim();
      $("tr-make").hidden = running;
      $("tr-stop").hidden = !running;
      $("tr-make").textContent = has ? t("tr.remake") : t("tr.make");
      $("tr-save").disabled = running || !has;
      $("tr-del").disabled = running || !tr.saved;
      $("tr-text").readOnly = running;
    }
    function trBusy(on) { if (!on) tr.run = null; trButtons(); }
    function trMake() {
      if (tr.run) return;
      var go = function () { trLoad(); };
      if ($("tr-text").value.trim()) ask(t("tr.replaceAsk"), t("tr.remake"), go); else go();
    }
    function trLoad() {
      var load = root.MontageASR ? Promise.resolve() : new Promise(function (res, rej) {
        var sc = document.createElement("script");
        sc.src = "../montage/asr.js";
        sc.onload = res; sc.onerror = function () { rej(new Error("no-asr")); };
        document.head.appendChild(sc);
      });
      load.then(function () {
        var ASR = root.MontageASR;
        if (!ASR || !(root.OfflineAudioContext || root.webkitOfflineAudioContext)) throw new Error("no-asr");
        return Promise.resolve(ASR.ready()).catch(function () { return false; }).then(function (yes) {
          if (yes) trRun(ASR);
          else ask(t("tr.needAsk", { mb: ASR.MODEL_MB + ASR.RUNTIME_MB }), t("tr.download"), function () { trRun(ASR); });
        });
      }).catch(function () { status("tr-status", t("tr.noAsr")); });
    }
    function trRun(ASR) {
      var fs = H.fs(), job = { stop: false, ctl: typeof AbortController === "function" ? new AbortController() : null };
      if (!fs) return;
      tr.run = job;
      trButtons();
      status("tr-status", t("tr.decoding"));
      readMaybe(fs, tr.file).then(function (b) {
        if (!b) throw new Error("gone");
        return b.arrayBuffer();
      }).then(function (buf) {
        if (job.stop) throw new Error("stop");
        var OAC = root.OfflineAudioContext || root.webkitOfflineAudioContext;
        var ctx = new OAC(1, Math.max(1, Math.ceil((tr.dur + 2) * 16000)), 16000);
        return new Promise(function (res, rej) { ctx.decodeAudioData(buf, res, rej); });
      }).then(function (ab) {
        if (job.stop) throw new Error("stop");
        var n = ab.length, out = new Float32Array(n), ch = ab.numberOfChannels;
        for (var c = 0; c < ch; c++) { var d = ab.getChannelData(c); for (var i = 0; i < n; i++) out[i] += d[i] / ch; }
        return ASR.run(out, {
          lang: tr.lang, signal: job.ctl ? job.ctl.signal : undefined,
          cancelled: function () { return job.stop; },
          progress: function (q, stage) {
            if (!job.stop) status("tr-status", t(stage === "download" ? "tr.dl" : "tr.run", { p: Math.round(q * 100) }));
          }
        });
      }).then(function (r) {
        if (job.stop || tr.run !== job) return;
        var cues = P.normCues((r && r.cues) || [], tr.dur);
        trBusy(false);
        if (!cues.length) { status("tr-status", t("tr.empty")); return; }
        $("tr-text").value = P.editText(cues);
        status("tr-status", t("tr.made", { n: cues.length }));
        trButtons();
      }, function (e) {
        if (tr.run !== job) return;
        trBusy(false);
        if (job.stop) { status("tr-status", t("tr.stopped")); return; }
        var m = String((e && e.message) || e);
        status("tr-status", m === "gone" ? t("tr.gone") : /^http|fetch|network|load/i.test(m) ? t("tr.net") : t("tr.fail"));
      });
    }
    function trStop() {
      if (!tr.run) return;
      tr.run.stop = true;
      if (tr.run.ctl) try { tr.run.ctl.abort(); } catch (e) { /* nothing */ }
      tr.run = null;
      status("tr-status", t("tr.stopped"));
      trButtons();
    }
    function trSave() {
      var fs = H.fs(), s = show();
      if (!fs || !s || tr.run) return;
      var cues = P.fromEdit($("tr-text").value, tr.dur);
      if (!cues.length) { status("tr-status", t("tr.badText")); return; }
      var text = P.editText(cues), path = tr.path;
      Promise.resolve(fs.mkdir(P.DIR)).then(function () { return fs.mkdir(P.showDir(s.id)); }).then(function () {
        return fs.writeBlob(path, new Blob([P.vtt(cues)], { type: "text/vtt" }));
      }).then(function () {
        trHas[path] = true;
        tr.saved = text;
        $("tr-text").value = text;
        status("tr-status", t("tr.saved", { n: cues.length }));
        trButtons();
        if ($("pod-dlg").open) trState(s, curEp());
      }, function () { status("tr-status", t("tr.saveFail")); });
    }
    function trDelete() {
      var fs = H.fs(), path = tr.path;
      if (!fs || tr.run || !tr.saved) return;
      ask(t("tr.delAsk"), t("tr.del"), function () {
        Promise.resolve(fs.rm(path)).then(function () {
          trHas[path] = false;
          tr.saved = "";
          $("tr-text").value = "";
          status("tr-status", t("tr.deleted"));
          trButtons();
          if ($("pod-dlg").open) trState(show(), curEp());
        }, function () { status("tr-status", t("tr.saveFail")); });
      });
    }
    function trClose() {
      var done = function () { trStop(); H.hideDlg("tr-dlg"); };
      var now = $("tr-text").value.trim();
      if (now && now !== tr.saved.trim()) ask(t("tr.dropAsk"), t("tr.drop"), done); else done();
    }

    // ---------- markers ----------
    function addMarkerHere() {
      var p = proj();
      if (!p) return;
      var mk = P.normMarkers(p.mk);
      if (mk.length >= P.LIM.markers) { H.toast(t("mk.max", { n: P.LIM.markers })); return; }
      var at = H.playhead();
      H.setProject({ mk: P.addMarker(mk, at, H.newId("k"), t("mk.default", { n: mk.length + 1 })) });
      H.toast(t("mk.added", { time: H.fmtTime(at) }));
      if ($("mk-dlg").open) renderMarkers();
    }
    function renderMarkers() {
      var p = proj(), ul = $("mk-list");
      ul.innerHTML = "";
      var mk = p ? P.normMarkers(p.mk) : [];
      $("mk-none").hidden = mk.length > 0;
      mk.forEach(function (m) {
        var li = el("li", "mk-row");
        var go = el("button", "chip mk-time", H.fmtTime(m.t));
        go.type = "button";
        go.setAttribute("aria-label", t("mk.go", { time: H.fmtTime(m.t) }));
        go.addEventListener("click", function () { H.seek(m.t); });
        var name = el("input");
        name.type = "text"; name.maxLength = P.LIM.mark; name.value = m.n;
        name.setAttribute("aria-label", t("mk.name"));
        name.addEventListener("change", function () { H.setProject({ mk: P.setMarker(P.normMarkers(proj().mk), m.id, { n: name.value }) }); });
        var here = el("button", "chip", t("mk.here"));
        here.type = "button";
        here.addEventListener("click", function () { H.setProject({ mk: P.setMarker(P.normMarkers(proj().mk), m.id, { t: H.playhead() }) }); renderMarkers(); });
        var del = el("button", "chip danger", t("mk.del"));
        del.type = "button";
        del.setAttribute("aria-label", t("mk.delName", { name: m.n || H.fmtTime(m.t) }));
        del.addEventListener("click", function () { H.setProject({ mk: P.removeMarker(P.normMarkers(proj().mk), m.id) }); renderMarkers(); });
        li.appendChild(go); li.appendChild(name); li.appendChild(here); li.appendChild(del);
        ul.appendChild(li);
      });
    }
    function markers() { if (!proj()) return; renderMarkers(); H.showDlg("mk-dlg"); }

    // ---------- the whole dialog ----------
    function setBusy() {
      ["pod-ep-go", "pod-zip", "pod-gh-go", "pod-dav-go", "pod-save", "pod-del", "pod-cover-pick", "pod-cover-atelier"].forEach(function (id) { if ($(id)) $(id).disabled = busy; });
      renderSite();
    }
    function render() {
      fillSelects();
      renderShowPick();
      fillShow();
      fillEp();
      renderEps();
      renderSite();
    }
    function open() {
      var p = proj();
      if (p && p.sh && P.findShow(dat(), p.sh)) cur = p.sh;
      else if (!cur) { var list = P.shows(dat()); cur = list.length ? list[0].id : ""; }
      render();
      loadDav();
      H.showDlg("pod-dlg");
    }

    var wired = false;
    function wire() {
      if (wired) return;
      wired = true;
      $("pod-close").addEventListener("click", function () { H.hideDlg("pod-dlg"); });
      $("pod-show").addEventListener("change", function () { cur = $("pod-show").value; render(); });
      $("pod-save").addEventListener("click", saveShow);
      $("pod-del").addEventListener("click", deleteShow);
      $("pod-cover-pick").addEventListener("click", pickCover);
      $("pod-cover-atelier").addEventListener("click", coverInAtelier);
      $("pod-ep-add").addEventListener("click", joinShow);
      $("pod-ep-leave").addEventListener("click", leaveShow);
      $("pod-ep-save").addEventListener("click", function () { saveEp(false); });
      $("pod-ep-go").addEventListener("click", function () { saveEp(true); makeFile(); });
      $("pod-ep-mk").addEventListener("click", markers);
      $("pod-feed-copy").addEventListener("click", copyFeed);
      $("pod-subscribe").addEventListener("click", subscribe);
      $("pod-zip").addEventListener("click", makeZip);
      $("pod-gh-go").addEventListener("click", publishGh);
      $("pod-gh-forget").addEventListener("click", forgetToken);
      $("pod-gh-repo").addEventListener("input", renderGh);
      $("pod-dav-go").addEventListener("click", publishDav);
      $("pod-dav-forget").addEventListener("click", forgetDavPass);
      $("pod-dav-share").addEventListener("input", renderDav);
      $("pod-ep-tr").addEventListener("click", trOpen);
      $("pod-ep-host").addEventListener("click", hostOpen);
      $("host-mp3").addEventListener("click", hostMp3);
      $("host-txt").addEventListener("click", hostTxt);
      $("host-copy").addEventListener("click", hostCopy);
      $("host-close").addEventListener("click", function () { H.hideDlg("host-dlg"); });
      $("tr-make").addEventListener("click", trMake);
      $("tr-stop").addEventListener("click", trStop);
      $("tr-save").addEventListener("click", trSave);
      $("tr-del").addEventListener("click", trDelete);
      $("tr-close").addEventListener("click", trClose);
      $("tr-text").addEventListener("input", trButtons);
      $("tr-dlg").addEventListener("cancel", function (ev) { ev.preventDefault(); trClose(); });
      $("mk-add").addEventListener("click", addMarkerHere);
      $("pod-ask-no").addEventListener("click", function () { askFn = null; H.hideDlg("pod-ask"); });
      $("pod-ask-yes").addEventListener("click", function () { var fn = askFn; askFn = null; H.hideDlg("pod-ask"); if (fn) fn(); });
      $("pod-ask").addEventListener("close", function () { askFn = null; });
      $("mk-close").addEventListener("click", function () { H.hideDlg("mk-dlg"); if ($("pod-dlg").open) fillEp(); });
    }
    wire();
    return {
      open: open, markers: markers, addMarkerHere: addMarkerHere,
      // after a sync: the lists only, so what is being typed in the forms stays
      refresh: function () {
        if ($("pod-dlg").open && !busy) { renderShowPick(); renderEps(); renderSite(); }
        if ($("mk-dlg").open && !(document.activeElement && document.activeElement.closest && document.activeElement.closest("#mk-list"))) renderMarkers();
      },
      busy: function () { return busy; },
      epFile: epFile
    };
  }

  root.StudioPodcastUI = StudioPodcastUI;
})(typeof window !== "undefined" ? window : this);
