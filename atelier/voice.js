// ============================================================
// orOS Atelier — voice.js: Voice-over and captions (VOX-1, the
// Canva-level plan wave 8, part B6)
// Both on this device, with orOS's own models (nothing is sent, rule
// 30: local speech only; each model is downloaded once after a yes):
//   - Voice-over: words (the page's texts to start with) read by an
//     orOS voice (voicekit/voicekit.js: Piper "Joy" for Greek, Kokoro
//     "Heart" / "Michael" for English) become the page's sound (a WAV
//     clip, clips.js, like an upload); the page lasts as long as the
//     voice (up to 60 s). A voice whose licence is non-commercial
//     (Joy, CC BY-NC 4.0) says so before it is used.
//   - Captions: the sound of the selected video, or the page's sound,
//     is heard by Whisper (montage/asr.js: "tiny" as Montage and Notes
//     use it; "base" when the page's words are Greek, which it hears
//     much better), in the page's language and each piece of speech becomes a text near the bottom of
//     the page (white with a dark outline) that shows only while it is
//     said (ext.anim t0 / t1 with a fade, anim.js), in one undoable
//     step. Its times follow the clip's trim (vs) or the sound's start
//     (ao).
// Pure part (wav, pageText, cueTimes, captionSpecs) is unit-tested.
// Exposes window.AtelierVoice (browser) or module.exports.
// ============================================================
(function (root) {
  "use strict";

  var DUR_MAX = 60, MAX_CUES = 80;
  // 16-bit PCM mono WAV
  function wav(samples, rate) {
    var n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    function str(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
    str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVE"); str(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, "data"); v.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) {
      var s = Math.max(-1, Math.min(1, samples[i] || 0));
      v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return buf;
  }
  // the page's words in reading order (top to bottom, then left to right)
  function pageText(doc, pg) {
    return (doc.items || []).filter(function (it) {
      return it.pg === pg && it.ax && it.ax.k === "text" && !it.hide && String(it.ax.tx || "").trim();
    }).sort(function (a, b) { return (a.y - b.y) || (a.x - b.x); }).map(function (it) {
      var s = String(it.ax.tx).replace(/\s*\n\s*/g, " ").trim();
      return /[.!;:?…»"')]$/.test(s) ? s : s + ".";
    }).join("\n").slice(0, 3000);
  }
  // cues of the clip → times on the page: minus the clip's own start
  // (off), inside [0, dur], at most MAX_CUES, empty ones out
  function cueTimes(cues, off, dur) {
    var out = [];
    (cues || []).forEach(function (c) {
      var tx = String(c && c.text || "").replace(/\s+/g, " ").trim();
      if (!tx) return;
      var a = (+c.start || 0) - off, b = (+c.end || 0) - off;
      if (b <= 0 || a >= dur) return;
      a = Math.max(0, a); b = Math.min(dur, Math.max(b, a + 0.4));
      out.push({ text: tx.slice(0, 300), t0: Math.round(a * 10) / 10, t1: Math.round(b * 10) / 10 });
    });
    return out.slice(0, MAX_CUES);
  }
  // one caption text per cue, across the page near its bottom
  function captionSpecs(list, W, H) {
    var s = Math.min(W, H), size = Math.max(12, Math.round(s * 0.045)), w = W * 0.86;
    return list.map(function (c) {
      var anim = { "in": { e: "fade" }, out: { e: "fade" }, t1: Math.max(c.t1, c.t0 + 0.2) };
      if (c.t0 > 0) anim.t0 = c.t0;
      return {
        k: "text", tx: c.text, size: size, b: 1, al: "c", fc: "#ffffff",
        tfx: { type: "none", ow: 18, oc: "#000000" },
        x: (W - w) / 2, y: H * 0.8, w: w, ext: { anim: anim }
      };
    });
  }

  var api = { wav: wav, pageText: pageText, cueTimes: cueTimes, captionSpecs: captionSpecs, DUR_MAX: DUR_MAX, MAX_CUES: MAX_CUES };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  root.AtelierVoice = api;

  // ---------- the panel (browser) ----------
  var AT = root.AT;
  if (!AT) return;
  var t = AT.t, el = AT.el, M = AT.M;
  var STR = {
    en: {
      "vx.h": "Voice and captions",
      "vx.hint": "A voice reads your words as the page's sound, or captions come from what is said in a video or sound. Both on this device: nothing is sent.",
      "vx.words": "Words to read", "vx.voice": "Voice", "vx.make": "Make the voice-over",
      "vx.nc": "This voice is free for non-commercial use only ({lic}): not for designs you sell or advertise with.",
      "vx.ask": "This voice is downloaded once: about {mb} MB, kept on this device. Download it now?",
      "vx.get": "Downloading the voice… {p}%", "vx.speaking": "Making the voice…",
      "vx.done": "The voice-over is the page's sound ({s} s).",
      "vx.long": "Long words: the voice is longer than 60 seconds, so the page shows for 60.",
      "vx.capH": "Captions from the sound", "vx.capSel": "From the selected video", "vx.capPage": "From the page's sound",
      "vx.capNone": "Select a video, or give the page a sound (Animate › Page sound), to make captions.",
      "vx.capAsk": "Captions need orOS's speech model once: about {mb} MB, kept on this device. Download it now?",
      "vx.hear": "Listening… {p}%", "vx.capGet": "Downloading the speech model… {p}%",
      "vx.capDone": "{n} captions added: each shows while it is said, in Play, Present and the video download.", "vx.capEmpty": "No speech was heard in this sound.",
      "vx.fail": "Did not work: {why}", "vx.yes": "Download", "vx.stop": "Stop", "vx.empty": "Write some words first."
    },
    el: {
      "vx.h": "Φωνή και υπότιτλοι",
      "vx.hint": "Μια φωνή διαβάζει τις λέξεις σου ως ήχο της σελίδας, ή βγαίνουν υπότιτλοι από ό,τι λέγεται σε ένα βίντεο ή έναν ήχο. Και τα δύο σε αυτή τη συσκευή: τίποτα δεν στέλνεται.",
      "vx.words": "Λέξεις για ανάγνωση", "vx.voice": "Φωνή", "vx.make": "Φτιάξε την αφήγηση",
      "vx.nc": "Αυτή η φωνή είναι ελεύθερη μόνο για μη εμπορική χρήση ({lic}): όχι για σχέδια που πουλάς ή διαφημίζεις.",
      "vx.ask": "Αυτή η φωνή κατεβαίνει μία φορά: περίπου {mb} MB, μένει σε αυτή τη συσκευή. Να κατέβει τώρα;",
      "vx.get": "Κατεβαίνει η φωνή… {p}%", "vx.speaking": "Φτιάχνεται η φωνή…",
      "vx.done": "Η αφήγηση είναι ο ήχος της σελίδας ({s} δευτ.).",
      "vx.long": "Πολλές λέξεις: η φωνή κρατά πάνω από 60 δευτερόλεπτα, οπότε η σελίδα δείχνεται 60.",
      "vx.capH": "Υπότιτλοι από τον ήχο", "vx.capSel": "Από το επιλεγμένο βίντεο", "vx.capPage": "Από τον ήχο της σελίδας",
      "vx.capNone": "Επίλεξε ένα βίντεο ή δώσε ήχο στη σελίδα (Κίνηση › Ήχος σελίδας) για να φτιάξεις υπότιτλους.",
      "vx.capAsk": "Οι υπότιτλοι θέλουν μία φορά το μοντέλο ομιλίας του orOS: περίπου {mb} MB, μένει σε αυτή τη συσκευή. Να κατέβει τώρα;",
      "vx.hear": "Ακούει… {p}%", "vx.capGet": "Κατεβαίνει το μοντέλο ομιλίας… {p}%",
      "vx.capDone": "Μπήκαν {n} υπότιτλοι: ο καθένας φαίνεται όσο λέγεται, στην Αναπαραγωγή, στην Παρουσίαση και στη λήψη βίντεο.", "vx.capEmpty": "Δεν ακούστηκε ομιλία σε αυτόν τον ήχο.",
      "vx.fail": "Δεν έγινε: {why}", "vx.yes": "Λήψη", "vx.stop": "Διακοπή", "vx.empty": "Γράψε πρώτα λίγες λέξεις."
    }
  };
  AT.addStrings(STR);

  var scripts = {};
  function script(src) {
    if (!scripts[src]) {
      var v = (document.querySelector('script[src*="voice.js?v="]') || {}).src || "", m = v.match(/[?&]v=([^&#]+)/);
      scripts[src] = new Promise(function (ok, fail) {
        var s = document.createElement("script");
        s.src = src + (m ? "?v=" + m[1] : "");
        s.onload = ok; s.onerror = function () { fail(new Error("load")); };
        document.head.appendChild(s);
      });
      scripts[src].catch(function () { delete scripts[src]; });
    }
    return scripts[src];
  }
  function why(e) { return String(e && (e.code || e.message) || e || "").slice(0, 120); }
  function langOf(text) {
    var g = (String(text).match(/[\u0370-\u03ff\u1f00-\u1fff]/g) || []).length, l = (String(text).match(/[A-Za-z]/g) || []).length;
    return g >= l && g ? "el" : "en";
  }
  function askYes(title, text) {
    return new Promise(function (resolve) {
      var yes = false;
      AT.openDialog(title, function (body, close) {
        body.appendChild(el("p", "", text));
        var act = el("div", "dlg-actions");
        var n = el("button", "btn", t("btn.cancel")); n.type = "button"; n.addEventListener("click", close);
        var y = el("button", "btn primary", t("vx.yes")); y.type = "button"; y.addEventListener("click", function () { yes = true; close(); });
        act.appendChild(n); act.appendChild(y); body.appendChild(act);
        AT.$("dlg").addEventListener("close", function () { resolve(yes); }, { once: true });
      });
    });
  }
  // a status dialog with Stop → { say(text), close(), signal }
  function busy(title) {
    var ctl = new AbortController(), stat = null, closeFn = null;
    AT.openDialog(title, function (body, close) {
      closeFn = close;
      stat = el("p", "hint", "…"); stat.setAttribute("role", "status");
      body.appendChild(stat);
      var act = el("div", "dlg-actions"), b = el("button", "btn", t("vx.stop"));
      b.type = "button"; b.addEventListener("click", function () { ctl.abort(); close(); });
      act.appendChild(b); body.appendChild(act);
    });
    AT.$("dlg").addEventListener("close", function () { ctl.abort(); }, { once: true });
    return { say: function (s) { if (stat) stat.textContent = s; }, close: function () { if (closeFn && AT.$("dlg").open) closeFn(); }, signal: ctl.signal };
  }
  function bgOf(doc, pg) { return root.AtelierAX.background(doc, pg); }

  // ---------- voice-over ----------
  function makeVoice(text, id) {
    var V = null;
    script("../voicekit/voicekit.js").then(function () {
      V = root.OrosVoice;
      if (!V) throw new Error("load");
      return V.ready(id);
    }).then(function (have) {
      if (have) return true;
      return askYes(t("vx.h"), t("vx.ask", { mb: V.VOICES[id].mb }));
    }).then(function (yes) {
      if (!yes) return;
      var b = busy(t("vx.h"));
      return V.prepare(id, function (f) { b.say(t("vx.get", { p: Math.round((f || 0) * 100) })); }, b.signal).then(function () {
        if (b.signal.aborted) throw new Error("cancel");
        b.say(t("vx.speaking"));
        return V.synth(id, text, {});
      }).then(function (clip) {
        if (b.signal.aborted) throw new Error("cancel");
        var secs = clip.audio.length / clip.sampleRate;
        var file = new File([wav(clip.audio, clip.sampleRate)], "voice-over.wav", { type: "audio/wav" });
        b.close();
        return AT.video.addFile(file).then(function (ok) {
          if (!ok) return;
          var bg = bgOf(AT.doc, AT.ed.pg);
          if (bg) AT.editItems([bg.id], function (it) { it.ax.dur = Math.max(1, Math.min(DUR_MAX, Math.ceil(secs))); });
          AT.toast(secs > DUR_MAX ? t("vx.long") : t("vx.done", { s: Math.round(secs) }));
        });
      }).catch(function (e) { b.close(); if (!b.signal.aborted) AT.toast(t("vx.fail", { why: why(e) })); });
    }).catch(function (e) { AT.toast(t("vx.fail", { why: why(e) })); });
  }

  // ---------- captions ----------
  // the sound to hear: { clip, off (s into the clip where the page starts) }
  function soundOf(doc, pg, sel) {
    if (sel && sel.ax && sel.ax.vid) return { clip: sel.ax.vid, off: +sel.ax.vs || 0, sel: 1 };
    var bg = bgOf(doc, pg);
    if (bg && bg.ax.au) return { clip: bg.ax.au, off: +bg.ax.ao || 0, sel: 0 };
    return null;
  }
  function monoAt(buf, rate) {
    var OAC = root.OfflineAudioContext || root.webkitOfflineAudioContext;
    if (!OAC) return Promise.reject(new Error("no-audio"));
    var sec = Math.min(buf.duration, 30 * 60);
    var oc = new OAC(1, Math.max(1, Math.ceil(sec * rate)), rate), src = oc.createBufferSource();
    src.buffer = buf; src.connect(oc.destination); src.start(0, 0, sec);
    return oc.startRendering().then(function (r) { return r.getChannelData(0); });
  }
  function makeCaptions(snd) {
    var ASR = null, pg = AT.ed.pg;
    // Whisper base hears Greek much better than tiny (montage/asr.js)
    var lang = langOf(pageText(AT.doc, pg)), model = lang === "el" ? "base" : "tiny";
    script("../montage/asr.js").then(function () {
      ASR = root.MontageASR;
      if (!ASR) throw new Error("load");
      return Promise.resolve(ASR.ready(model)).catch(function () { return false; });
    }).then(function (have) {
      if (have) return true;
      var mb = (ASR.mbOf ? ASR.mbOf(model) : ASR.MODEL_MB) + (ASR.rtMbOf ? ASR.rtMbOf(model) : ASR.RUNTIME_MB);
      return askYes(t("vx.capH"), t("vx.capAsk", { mb: mb }));
    }).then(function (yes) {
      if (!yes) return;
      var b = busy(t("vx.capH"));
      b.say(t("vx.hear", { p: 0 }));
      return AT.video.blob(snd.clip).then(function (blob) {
        if (!blob) throw new Error("file");
        return blob.arrayBuffer();
      }).then(function (ab) {
        var AC = root.AudioContext || root.webkitAudioContext, ac = new AC();
        return ac.decodeAudioData(ab).then(function (buf) { try { ac.close(); } catch (e) {} return buf; });
      }).then(function (buf) { return monoAt(buf, 16000); }).then(function (samples) {
        return ASR.run(samples, {
          lang: lang, model: model, signal: b.signal,
          cancelled: function () { return b.signal.aborted; },
          progress: function (q, stage) { b.say(t(stage === "download" ? "vx.capGet" : "vx.hear", { p: Math.round((q || 0) * 100) })); }
        });
      }).then(function (r) {
        if (b.signal.aborted) return;
        b.close();
        var bg = bgOf(AT.doc, pg), dur = bg && bg.ax.dur ? bg.ax.dur : 5;
        var cues = cueTimes(r && r.cues, snd.off, DUR_MAX);
        if (!cues.length) { AT.toast(t("vx.capEmpty")); return; }
        var last = cues[cues.length - 1].t1, ids = [];
        var specs = captionSpecs(cues, AT.doc.setup.w, AT.doc.setup.h);
        AT.op(function (d, nw) {
          var b2 = bgOf(d, pg);
          if (b2 && last > dur) b2.ax.dur = Math.min(DUR_MAX, Math.ceil(last));
          var top = d.items.filter(function (x) { return x.pg === pg; }).reduce(function (m, x) { return Math.max(m, x.z || 0); }, 0);
          specs.forEach(function (sp, i) {
            sp.z = top + 1 + i;
            var n = root.AtelierAX.addItem(d, pg, sp, nw);
            if (n) ids.push(n.id);
          });
        });
        if (ids.length && AT.ed.pg === pg) AT.ed.select(ids);
        AT.toast(t("vx.capDone", { n: ids.length }), t("btn.undo"), AT.undo);
      }).catch(function (e) { b.close(); if (!b.signal.aborted) AT.toast(t("vx.fail", { why: why(e) })); });
    }).catch(function (e) { AT.toast(t("vx.fail", { why: why(e) })); });
  }

  // ---------- the section ----------
  var draft = { doc: "", pg: "", text: "", voice: "" };
  function section(body, sec, one) {
    var doc = AT.doc;
    if (!doc || !AT.video) return;
    var s = sec(t("vx.h"));
    s.appendChild(el("p", "hint", t("vx.hint")));
    if (draft.doc !== doc.id || draft.pg !== AT.ed.pg) draft = { doc: doc.id, pg: AT.ed.pg, text: pageText(doc, AT.ed.pg), voice: "" };
    var lab = el("label", "fld");
    lab.appendChild(el("span", "fld-lbl", t("vx.words")));
    var ta = el("textarea", "inp vx-words");
    ta.rows = 4; ta.maxLength = 3000; ta.value = draft.text;
    ta.addEventListener("input", function () { draft.text = ta.value; });
    lab.appendChild(ta);
    s.appendChild(lab);
    var row = el("label", "fld");
    row.appendChild(el("span", "fld-lbl", t("vx.voice")));
    var pick = el("select", "inp sm");
    var nc = el("p", "hint warn");
    function fill() {
      pick.textContent = "";
      var V = root.OrosVoice, lang = langOf(ta.value);
      var ids = V ? V.ofLang(lang) : [];
      ids.forEach(function (id) {
        var o = el("option", "", V.VOICES[id].name + " · " + V.VOICES[id].licence);
        o.value = id; pick.appendChild(o);
      });
      if (draft.voice && ids.indexOf(draft.voice) >= 0) pick.value = draft.voice;
      var v = V && V.VOICES[pick.value];
      nc.textContent = v && !v.free ? t("vx.nc", { lic: v.licence }) : "";
      nc.hidden = !(v && !v.free);
    }
    pick.addEventListener("change", function () { draft.voice = pick.value; fill(); });
    ta.addEventListener("change", fill);
    row.appendChild(pick);
    s.appendChild(row);
    s.appendChild(nc);
    script("../voicekit/voicekit.js").then(fill, function () {});
    var go = el("button", "btn small block primary", t("vx.make")); go.type = "button";
    go.addEventListener("click", function () {
      var text = ta.value.trim();
      if (!text) { AT.toast(t("vx.empty")); return; }
      if (!pick.value) { AT.toast(t("vx.fail", { why: "voice" })); return; }
      makeVoice(text, pick.value);
    });
    s.appendChild(go);
    // captions
    s.appendChild(el("div", "pn-h", t("vx.capH")));
    var snd = soundOf(doc, AT.ed.pg, one);
    if (!snd) s.appendChild(el("p", "hint", t("vx.capNone")));
    else {
      var cb = el("button", "btn small block", t(snd.sel ? "vx.capSel" : "vx.capPage")); cb.type = "button";
      cb.addEventListener("click", function () { makeCaptions(snd); });
      s.appendChild(cb);
    }
    body.appendChild(s);
  }
  AT.voice = { section: section };
})(typeof window !== "undefined" ? window : this);
