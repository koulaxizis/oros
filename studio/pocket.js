/* orOS Studio — Pocket (POCKET-1 P1, v1.1.0)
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
 * Knobs (P3): four NULL JSFX effects on the drum track. Pocket hears them by
 * rendering each pattern's beat (OfflineAudioContext, then NULLRender in a
 * Web Worker, nullfx/runtime/null-render.js) and looping that buffer; the
 * full Studio plays them as the track's own effects.
 *
 * Chords (C1, C2): NULL Changes (nullfx/fx/changes.js) runs on the page,
 * a block at a time, no worklet: a key in, its notes out. Pocket keeps
 * what it played (the voicings, the chords and lead of each pattern) and
 * plays them like the keys.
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
      close: "Close", tooBig: "This pattern cannot hold more.", bars: "bar", noAudio: "This browser cannot play sound.",
      kAdd: "Add keys", kHint: "Keys play notes of one dromos or scale on a track of their own, next to the beat. Only the notes of the dromos are on the pads.",
      kTonic: "Tonic", kDromos: "Dromos", kOct: "Octave {o}", kSound: "Sound", kFor: "Notes in pattern {l}",
      kStep: "Step {n}: {notes}", kStepEmpty: "Step {n}, empty", kStripHint: "Tap an empty step to put the last note you played there; tap a step with notes to clear it. With Record on, what you play is written where you play it.",
      kDown: "One octave down", kUp: "One octave up",
      sOrder: "Song order", sAuto: "Every pattern with a beat, in order", sAdd: "Add pattern {l} to the song", sBack: "Remove the last one",
      sReset: "Back to every pattern", sExport: "Export the song…", sLen: "{n} patterns, {sec} s",
      micTab: "Mic", mHint: "Sing or play over a pattern: it plays once from its start while the microphone records, and the take plays wherever the pattern is in the song. Headphones keep the beat out of the take.",
      mRec: "Record over pattern {l}", mStop: "Stop recording", mTake: "Pattern {l} has a take ({sec} s)", mNone: "Pattern {l} has no take yet",
      mDel: "Delete the take", mSaved: "Take saved in pattern {l}", mNoMic: "This browser cannot record from the microphone.",
      mDenied: "The microphone was not allowed.", mOn: "Recording pattern {l}…",
      fxTitle: "Effects on the beat", fxf: "Filter", fxd: "Drive", fxe: "Echo", fxr: "Space", fxOff: "off", fxLow: "low {n}", fxHigh: "high {n}",
      fxBusy: "Putting the effects on the beat…", fxNoLoad: "The effects could not be loaded. They need the internet once.",
      kNotes: "Notes", kChanges: "Chords", cAdd: "Add chords", cHint: "NULL Changes plays a progression in a key: tap a chord, then play a lead over it on the pads below, where every pad fits the chord. Chords, bass and lead go on tracks of their own.",
      cLoading: "Loading NULL Changes…", cNoLoad: "NULL Changes could not be loaded. It needs the internet once.", cKey: "Key", cProg: "Progression",
      cpr0: "New progression", cpr1: "Pop", cpr2: "Neo-soul", cpr3: "ii-V-I", cpr4: "Turnaround", cpr5: "Minor", cpr6: "Andalusian", cpr7: "Epic", cpr8: "Hijaz", cpr9: "Ousak",
      cMajor: "Major", cMinor: "Minor", cIdea: "Another idea", cCount: "{n} chords", cFewer: "One chord fewer", cMore: "One chord more",
      cBass: "Bass", cbs0: "No bass", cbs1: "Bass", cbs2: "Low bass", cSound: "Sound of the chords", cChord: "Chord {n}: {name}",
      cZone: "Lead", cz0: "Inside", cz1: "Colour", cz2: "Outside", cFor: "Chords in pattern {l}", cLeadFor: "Lead in pattern {l}",
      cStep: "Step {n}: chord {c}", cStepEmpty: "Step {n}, no chord starts", cStripHint: "Tap a step to start the last chord you played there; it lasts until the next one. Tap it again to clear it.",
      cEdited: "The chords of pattern {l} were changed in the full Studio, so Pocket leaves them as they are.", cRetake: "Use Pocket's chords again"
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
      close: "Κλείσιμο", tooBig: "Αυτό το pattern δεν χωράει άλλα.", bars: "μπάρα", noAudio: "Αυτός ο browser δεν μπορεί να παίξει ήχο.",
      kAdd: "Πρόσθεσε πλήκτρα", kHint: "Τα πλήκτρα παίζουν νότες ενός δρόμου ή μιας κλίμακας σε δικό τους κανάλι, δίπλα στο beat. Στα pads είναι μόνο οι νότες του δρόμου.",
      kTonic: "Τονική", kDromos: "Δρόμος", kOct: "Οκτάβα {o}", kSound: "Ήχος", kFor: "Νότες στο pattern {l}",
      kStep: "Βήμα {n}: {notes}", kStepEmpty: "Βήμα {n}, κενό", kStripHint: "Πάτα ένα κενό βήμα για να βάλεις εκεί την τελευταία νότα που έπαιξες· πάτα ένα βήμα με νότες για να το αδειάσεις. Με την Ηχογράφηση ανοιχτή, ό,τι παίζεις γράφεται εκεί που το παίζεις.",
      kDown: "Μία οκτάβα κάτω", kUp: "Μία οκτάβα πάνω",
      sOrder: "Σειρά στο τραγούδι", sAuto: "Όλα τα patterns με beat, με τη σειρά", sAdd: "Πρόσθεσε το pattern {l} στο τραγούδι", sBack: "Βγάλε το τελευταίο",
      sReset: "Πίσω σε όλα τα patterns", sExport: "Εξαγωγή του τραγουδιού…", sLen: "{n} patterns, {sec} δευτ.",
      micTab: "Μικρόφωνο", mHint: "Τραγούδησε ή παίξε πάνω σε ένα pattern: παίζει μία φορά από την αρχή του όσο γράφει το μικρόφωνο, και η λήψη παίζει όπου είναι το pattern στο τραγούδι. Με ακουστικά το beat δεν μπαίνει στη λήψη.",
      mRec: "Ηχογράφηση πάνω στο pattern {l}", mStop: "Σταμάτα την ηχογράφηση", mTake: "Το pattern {l} έχει λήψη ({sec} δευτ.)", mNone: "Το pattern {l} δεν έχει ακόμη λήψη",
      mDel: "Σβήσε τη λήψη", mSaved: "Η λήψη μπήκε στο pattern {l}", mNoMic: "Αυτός ο browser δεν μπορεί να ηχογραφήσει από το μικρόφωνο.",
      mDenied: "Το μικρόφωνο δεν επιτράπηκε.", mOn: "Ηχογράφηση στο pattern {l}…",
      fxTitle: "Εφέ στο beat", fxf: "Φίλτρο", fxd: "Παραμόρφωση", fxe: "Ηχώ", fxr: "Χώρος", fxOff: "κλειστό", fxLow: "χαμηλά {n}", fxHigh: "ψηλά {n}",
      fxBusy: "Τα εφέ μπαίνουν στο beat…", fxNoLoad: "Τα εφέ δεν φορτώθηκαν. Θέλουν internet μία φορά.",
      kNotes: "Νότες", kChanges: "Συγχορδίες", cAdd: "Πρόσθεσε συγχορδίες", cHint: "Το NULL Changes παίζει μια αλληλουχία συγχορδιών σε έναν τόνο: πάτα μια συγχορδία και παίξε από πάνω μια μελωδία στα pads από κάτω, όπου κάθε pad ταιριάζει στη συγχορδία. Συγχορδίες, μπάσο και μελωδία μπαίνουν σε δικά τους κανάλια.",
      cLoading: "Φόρτωση του NULL Changes…", cNoLoad: "Το NULL Changes δεν φορτώθηκε. Θέλει internet μία φορά.", cKey: "Τόνος", cProg: "Αλληλουχία",
      cpr0: "Νέα αλληλουχία", cpr1: "Pop", cpr2: "Neo-soul", cpr3: "ii-V-I", cpr4: "Turnaround", cpr5: "Μινόρε", cpr6: "Ανδαλουσιανή", cpr7: "Επική", cpr8: "Χιτζάζ", cpr9: "Ουσάκ",
      cMajor: "Ματζόρε", cMinor: "Μινόρε", cIdea: "Άλλη ιδέα", cCount: "{n} συγχορδίες", cFewer: "Μία συγχορδία λιγότερη", cMore: "Μία συγχορδία ακόμη",
      cBass: "Μπάσο", cbs0: "Χωρίς μπάσο", cbs1: "Μπάσο", cbs2: "Βαθύ μπάσο", cSound: "Ήχος των συγχορδιών", cChord: "Συγχορδία {n}: {name}",
      cZone: "Μελωδία", cz0: "Μέσα", cz1: "Χρώμα", cz2: "Έξω", cFor: "Συγχορδίες στο pattern {l}", cLeadFor: "Μελωδία στο pattern {l}",
      cStep: "Βήμα {n}: συγχορδία {c}", cStepEmpty: "Βήμα {n}, δεν ξεκινά συγχορδία", cStripHint: "Πάτα ένα βήμα για να ξεκινήσει εκεί η τελευταία συγχορδία που έπαιξες· κρατά ως την επόμενη. Πάτα το ξανά για να το αδειάσεις.",
      cEdited: "Οι συγχορδίες του pattern {l} άλλαξαν στο πλήρες Studio, γι' αυτό η Τσέπη τις αφήνει όπως είναι.", cRetake: "Ξανά οι συγχορδίες της Τσέπης"
    }
  };
  var DEFAULT_KIT = "kit-boom";
  var GM = [36, 37, 38, 39, 41, 42, 45, 46, 48, 49, 51, 70];   // General MIDI drums, names in S (gm<key>)
  var LOOKAHEAD = 0.12, TICK = 25, HOLD_MS = 450;
  var HOLD_LEVELS = [9, 5, 3];                       // a long press walks through these
  // NULL Changes (C1, C2): the white keys of its Chord Keys octave (2) play steps 1..8; its three
  // lead zones start at its Lead Keys octave (4); chords come out on channel 1, bass 2, lead 3
  var CG_KEYS = [36, 38, 40, 41, 43, 45, 47, 48], CG_LEAD = 60;

  function StudioPocket(host) {
    var P = root.StudioPocketCore, SND = root.StudioSounds, SFZ = root.StudioSfz, M = root.StudioMidi;
    var lang = host.lang() === "el" ? "el" : "en";
    var box = null, isOpen = false, mode = "pads", sel = 36, page = 0, rec = false;
    var clock = null, raf = 0, bus = null, queued = "", taps = [];
    var kitTold = {};
    var TH = null, lastPitch = -1, held = {};
    var mic = null, takeBufs = {};
    var fxBufs = {}, fxJobs = {}, fxFail = false, fxTimer = 0;      // P3: rendered beats by pattern
    var cgE = null, cgWant = "", cgFail = false, lastChord = 0, zone = 0, leadMap = [], cgHeld = {};   // C1/C2: NULL Changes, the chord and lead zone in play                  // P4: the recording now; the takes' sounds       // theory.js once loaded; the last key played; keys held down
    var PCN = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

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

    function keyNote(pitch, vel, when, dur) {
      var a = out(), x = pk();
      if (!a || !x || !x.ky) return;
      var s = x.ky.s, at = Math.max(when || 0, a.currentTime), inst = P.SOUNDS.indexOf(s) < 0 ? SND.get(s) : null;
      try {
        if (inst) SFZ.playNote(a, bus, inst, pitch, vel, at, dur, 1);
        else if (M) M.playNote(a, bus, P.SOUNDS.indexOf(s) >= 0 ? s : "piano", pitch, vel, at, dur, 1);
      } catch (e) { /* a note that cannot start is skipped */ }
    }
    function loadTake(sid) {
      if (takeBufs[sid] !== undefined || !host.takeBuffer) return;
      takeBufs[sid] = null;
      host.takeBuffer(sid).then(function (b) { takeBufs[sid] = b || null; }, function () { /* stays silent */ });
    }
    function playTake(x, l, at, dur) {
      var q = P.takeOf(x, l), a = out();
      if (!q || !a) return;
      var b = takeBufs[q[0]];
      if (b === undefined) { loadTake(q[0]); return; }
      if (!b) return;
      try {
        var src = a.createBufferSource();
        src.buffer = b; src.connect(bus);
        src.start(Math.max(at, a.currentTime), q[1] / 1000, Math.max(0.05, Math.min(dur, b.duration - q[1] / 1000)));
      } catch (e) { /* a take that cannot start is skipped */ }
    }
    // ---------- the mic (P4): one pass of the pattern, recorded with MediaRecorder (no worklet) ----------
    function micStart() {
      var md = navigator.mediaDevices;
      if (!md || !md.getUserMedia || !root.MediaRecorder) { host.toast(t("mNoMic")); return; }
      var x0 = pk();
      if (!x0) return;
      if (host.canKeepAudio && !host.canKeepAudio()) { host.toast(host.noDiskText()); return; }
      stop(); rec = false;
      host.resume();
      md.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).then(function (stream) {
        var a = out(), x = pk(), p = proj();
        if (!a || !x || !p) { stream.getTracks().forEach(function (k) { k.stop(); }); return; }
        var r = new root.MediaRecorder(stream), l = x.cur;
        mic = { stream: stream, r: r, chunks: [], l: l, at: 0 };
        r.ondataavailable = function (e) { if (e.data && e.data.size) mic.chunks.push(e.data); };
        r.onstop = micDone;
        r.start();
        mic.at = a.currentTime;
        if (x.cur !== l) write(Object.assign({}, x, { cur: l }), { merge: true });
        start();
        mic.t0 = clock ? clock.t0 : a.currentTime;
        host.live(t("mOn", { l: l }));
        mic.timer = setTimeout(micStop, (mic.t0 - a.currentTime + P.patSec(x, l, p.bpm) + 0.3) * 1000);
        render();
      }, function () { host.toast(t("mDenied")); });
    }
    function micStop() {
      if (!mic) return;
      clearTimeout(mic.timer);
      try { if (mic.r.state !== "inactive") mic.r.stop(); } catch (e) { micDone(); }
      stop();
    }
    function micDone() {
      var m = mic;
      if (!m) return;
      mic = null;
      m.stream.getTracks().forEach(function (k) { k.stop(); });
      var a = host.audio(), lat = a ? (a.outputLatency || a.baseLatency || 0) : 0;
      var ms = Math.max(0, Math.round((m.t0 - m.at + lat) * 1000));
      var blob = new Blob(m.chunks, { type: m.r.mimeType || "audio/webm" });
      render();
      if (!blob.size) return;
      host.addTake(m.l, blob, ms).then(function (ok) { if (ok) { host.toast(t("mSaved", { l: m.l })); render(); } });
    }
    function micView(x, main) {
      var q = P.takeOf(x, x.cur), p = proj();
      main.appendChild(el("p", "pk-hint", t("mHint")));
      var b = btn("pk-go" + (mic ? " on" : ""), mic ? t("mStop") : t("mRec", { l: x.cur }), null, function () { if (mic) micStop(); else micStart(); });
      b.setAttribute("aria-pressed", mic ? "true" : "false");
      main.appendChild(b);
      var sec = q && p ? Math.round(P.patSec(x, x.cur, p.bpm) * 10) / 10 : 0;
      main.appendChild(el("p", "pk-sub", q ? t("mTake", { l: x.cur, sec: sec }) : t("mNone", { l: x.cur })));
      if (q && !mic) main.appendChild(btn("pk-chip wide", t("mDel"), null, function () { var y = pk(); if (y) write(P.setTake(y, y.mt, y.cur, null)); }));
    }
    function noteName(p) { return PCN[p % 12] + (Math.floor(p / 12) - 1); }
    function loadTheory() {
      if (TH || !host.theory) return;
      host.theory().then(function (T) { TH = T; if (isOpen && mode === "keys") render(); }, function () { /* the major scale stays */ });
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
      if (x && x.tk) Object.keys(x.tk).forEach(function (k) { loadTake(x.tk[k][0]); });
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
        var wet = x.fx ? fxBuf(x, clock.l, p.bpm) : null;
        if (wet) { if (i === 0) playWet(wet, clock.next); }
        else Object.keys(pat).forEach(function (key) { var c = pat[key].charAt(i); if (c && c !== ".") hit(+key, P.VEL[+c], at); });
        if (i === 0 && !mic) playTake(x, clock.l, at, len * d);
        if (x.ky) P.notesAt(x, clock.l, i).forEach(function (q) { keyNote(q[1], P.VEL[q[3]], at, Math.min(len - i, q[2]) * d * 0.95); });
        if (x.cg) {
          P.chordsOf(x, clock.l).forEach(function (q) { if (q.i === i) playChord(x, q.n, at, q.steps * d * 0.95); });
          P.leadAt(x, clock.l, i).forEach(function (q) { cgNote("l", q[1], P.VEL[q[3]], at, Math.min(len - i, q[2]) * d * 0.95); });
        }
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
      else if (mode === "keys") keysView(x, main);
      else if (mode === "mic") micView(x, main);
      else { main.appendChild(padGrid(x)); main.appendChild(strip(x)); main.appendChild(knobs(x)); }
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
      [["pads", t("pads")], ["steps", t("pkSteps")], ["keys", t("keys")], ["mic", t("micTab")]].forEach(function (m) {
        var b = btn("pk-tab" + (mode === m[0] ? " on" : ""), m[1], null, function () { mode = m[0]; host.pref("pkMode", mode); if (mode === "keys") loadTheory(); render(); });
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
    // ---------- keys (P2): pads in a dromos, a strip of the pattern's notes ----------
    function keysView(x, main) {
      var km = host.pref("pkKeys") === "cg" ? "cg" : "notes", sw = el("div", "pk-pages");
      sw.setAttribute("role", "group");
      [["notes", t("kNotes")], ["cg", t("kChanges")]].forEach(function (m) {
        var b = btn("pk-chip" + (km === m[0] ? " on" : ""), m[1], null, function () { host.pref("pkKeys", m[0]); render(); });
        b.setAttribute("aria-pressed", km === m[0] ? "true" : "false");
        sw.appendChild(b);
      });
      main.appendChild(sw);
      if (km === "cg") { changesView(x, main); return; }
      if (!x.ky) {
        var e = el("div", "pk-empty");
        e.appendChild(el("p", "", t("kHint")));
        e.appendChild(btn("pk-go", t("kAdd"), null, function () {
          var y = pk();
          if (!y) return;
          var id = host.keysTrack("piano", host.sndName("piano"));
          if (id) write(P.setKeys(y, { tr: id, s: "piano", sc: { k: 0, d: "major" }, o: 4 }));
        }));
        main.appendChild(e);
        return;
      }
      var ky = x.ky;
      // sound
      var sr = el("div", "pk-sounds");
      host.setLabel(sr, t("kSound"));
      P.SOUNDS.forEach(function (s) {
        var b = btn("pk-chip" + (ky.s === s ? " on" : ""), host.sndName(s), null, function () {
          var y = pk();
          if (!y || !y.ky) return;
          host.setKeysSound(y.ky.tr, s);
          write(P.setKeys(y, { s: s }));
          keyNote(lastPitch >= 0 ? lastPitch : 60, 100, 0, 0.5);
        });
        b.setAttribute("aria-pressed", ky.s === s ? "true" : "false");
        sr.appendChild(b);
      });
      main.appendChild(sr);
      // tonic, dromos, octave
      var row = el("div", "pk-krow");
      var tl = el("label", "pk-kfield"), ts = el("select", "pk-sel");
      ts.id = "pk-tonic";
      PCN.forEach(function (n, i) { var o = el("option", "", n); o.value = String(i); ts.appendChild(o); });
      ts.value = String(ky.sc.k);
      ts.addEventListener("change", function () { var y = pk(); if (y && y.ky) write(P.setKeys(y, { sc: { k: +ts.value, d: y.ky.sc.d } })); });
      tl.appendChild(el("span", "pk-sr", t("kTonic"))); tl.appendChild(ts);
      var dl = el("label", "pk-kfield"), ds = el("select", "pk-sel");
      ds.id = "pk-dromos";
      var order = TH && TH.D_ORDER ? TH.D_ORDER : ["major"];
      if (order.indexOf(ky.sc.d) < 0) order = [ky.sc.d].concat(order);
      order.forEach(function (d) { var o = el("option", "", host.drName(d)); o.value = d; ds.appendChild(o); });
      ds.value = ky.sc.d;
      ds.addEventListener("change", function () { var y = pk(); if (y && y.ky) write(P.setKeys(y, { sc: { k: y.ky.sc.k, d: ds.value } })); });
      dl.appendChild(el("span", "pk-sr", t("kDromos"))); dl.appendChild(ds);
      var oc = el("div", "pk-kfield pk-oct");
      oc.appendChild(btn("pk-chip small", "−", t("kDown"), function () { var y = pk(); if (y && y.ky && y.ky.o > 1) write(P.setKeys(y, { o: y.ky.o - 1 })); }));
      oc.appendChild(el("span", "pk-val", String(ky.o)));
      oc.setAttribute("role", "group"); host.setLabel(oc, t("kOct", { o: ky.o }));
      oc.appendChild(btn("pk-chip small", "+", t("kUp"), function () { var y = pk(); if (y && y.ky && y.ky.o < 6) write(P.setKeys(y, { o: y.ky.o + 1 })); }));
      row.appendChild(tl); row.appendChild(dl); row.appendChild(oc);
      main.appendChild(row);
      // the pads: two rows of eight, the higher notes on top
      var iv = TH && TH.DROMOI && TH.DROMOI[ky.sc.d], ps = P.scalePitches(iv, ky.sc.k, ky.o, 16);
      var g = el("div", "pk-keys");
      ps.slice(8).concat(ps.slice(0, 8)).forEach(function (pitch) { g.appendChild(keyPad(pitch, ky)); });
      main.appendChild(g);
      main.appendChild(keyStrip(x));
    }
    function keyPad(pitch, ky) {
      var b = btn("pk-key" + (pitch % 12 === ky.sc.k ? " root" : "") + (pitch === lastPitch ? " on" : ""), noteName(pitch));
      b.setAttribute("data-p", String(pitch));
      b.addEventListener("pointerdown", function (e) {
        e.preventDefault();
        var r = b.getBoundingClientRect(), y = r.height ? 1 - (e.clientY - r.top) / r.height : 0.7;
        var vel = Math.round(50 + Math.max(0, Math.min(1, y)) * 77);
        host.resume();
        keyNote(pitch, vel, 0, 0.6);
        lastPitch = pitch;
        box.querySelectorAll(".pk-key").forEach(function (k) { k.classList.toggle("on", +k.getAttribute("data-p") === pitch); });
        held[pitch] = rec && clock ? { at: whereNow(), vel: vel, t: performance.now() } : null;
      });
      var up = function () {
        var h = held[pitch];
        delete held[pitch];
        if (!h || !h.at) return;
        var p = proj(), x = pk();
        if (!p || !x) return;
        var steps = Math.max(1, Math.round((performance.now() - h.t) / 1000 / P.stepSec(p.bpm)));
        write(P.addNote(x, h.at[0], h.at[1], pitch, steps, P.lvlOf(h.vel)), { merge: true, live: true });
      };
      b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up); b.addEventListener("pointerleave", up);
      b.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); keyNote(pitch, 100, 0, 0.6); lastPitch = pitch; } });
      return b;
    }
    // ---------- the knobs (P3): the beat of a pattern rendered through the NULL JSFX effects ----------
    var SR = 48000;
    function fxKey(x, l, bpm) { return JSON.stringify([x.k, !!SND.get(x.k), P.pat(x, l) || {}, P.lenOf(x, l), x.sw, bpm, x.fx]); }
    // the rendered beat when it is ready, else null (the dry hits play) and a render starts
    function fxBuf(x, l, bpm) {
      var k = fxKey(x, l, bpm), b = fxBufs[l];
      if (b && b.key === k) return b.buf;
      if (!fxFail && !fxJobs[l]) fxRender(x, l, bpm, k);
      return b && b.stale ? b.buf : null;
    }
    function fxRender(x, l, bpm, key) {
      var inst = SND.get(x.k), pat = P.pat(x, l) || {}, len = P.lenOf(x, l), sec = P.patSec(x, l, bpm), n = Math.round(sec * SR);
      if (!root.OfflineAudioContext || !host.renderer || !n) return;
      fxJobs[l] = true;
      // two passes of the dry beat, the second kept: what rings past the end sounds at the start
      var off = new root.OfflineAudioContext(2, n * 2, SR), g = off.createGain();
      g.connect(off.destination);
      for (var pass = 0; pass < 2; pass++) Object.keys(pat).forEach(function (key) {
        for (var i = 0; i < len; i++) {
          var c = pat[key].charAt(i);
          if (c === "." || !c) continue;
          var at = pass * sec + P.stepTime(i, bpm, x.sw);
          try { if (inst) SFZ.playNote(off, g, inst, +key, P.VEL[+c], at, 0.1, 1); else if (M) M.playNote(off, g, "drums", +key, P.VEL[+c], at, 0.1, 1); } catch (e) { /* skipped */ }
        }
      });
      var chain = P.fxChain(x.fx);
      off.startRendering().then(function (dry) {
        return host.renderer().then(function (w) {
          return w.load(chain.map(function (q) { return q.id; })).then(function () {
            return w.render({ srate: SR, length: n, input: [dry.getChannelData(0).slice(n), dry.getChannelData(1).slice(n)],
              chain: chain.map(function (q) { return { uid: q.u, id: q.id, sliders: q.s }; }), time: { tempo: bpm, playing: true, position: 0 }, loop: true });
          });
        });
      }).then(function (r) {
        var a = out();
        delete fxJobs[l];
        if (!a || !r || !r.outputs) return;
        var buf = a.createBuffer(2, n, SR);
        buf.copyToChannel(r.outputs[0], 0); buf.copyToChannel(r.outputs[1], 1);
        fxBufs[l] = { key: key, buf: buf };
      }, function () { delete fxJobs[l]; fxFail = true; host.toast(t("fxNoLoad")); render(); });
    }
    // a changed pattern keeps its old sound until the new one is ready
    function fxStale() { Object.keys(fxBufs).forEach(function (l) { fxBufs[l].stale = true; }); }
    function playWet(buf, at) {
      var a = out();
      if (!a) return;
      try { var s = a.createBufferSource(); s.buffer = buf; s.connect(bus); s.start(Math.max(at, a.currentTime)); } catch (e) { /* skipped */ }
    }
    function fxText(k, v) {
      if (!v) return t("fxOff");
      if (k === "f") return v < 0 ? t("fxLow", { n: -v }) : t("fxHigh", { n: v });
      return v + "%";
    }
    function knobs(x) {
      var w = el("div", "pk-strip-box");
      w.appendChild(el("span", "pk-label", t("fxTitle")));
      var g = el("div", "pk-knobs"), fx = x.fx || {};
      ["f", "d", "e", "r"].forEach(function (k) {
        var r = P.FX_KNOBS[k], lab = el("label", "pk-knob"), inp = el("input", "pk-range"), v = fx[k] || 0;
        inp.type = "range"; inp.min = String(r[0]); inp.max = String(r[1]); inp.step = "1"; inp.value = String(v); inp.id = "pk-fx-" + k;
        var val = el("span", "pk-val", fxText(k, v));
        var top = el("span", "pk-knob-top");
        top.appendChild(el("span", "", t("fx" + k))); top.appendChild(val);
        lab.appendChild(top); lab.appendChild(inp);
        inp.addEventListener("input", function () { val.textContent = fxText(k, +inp.value); });
        inp.addEventListener("change", function () {
          var y = pk();
          if (!y) return;
          fxFail = false; fxStale();
          var next = P.setFx(y, k, +inp.value);
          if (next) { host.apply(next, host.burst("pk-fx-" + k)); if (next.fx) host.live(t("fxBusy")); }
        });
        g.appendChild(lab);
      });
      w.appendChild(g);
      if (fxFail) w.appendChild(el("p", "pk-hint", t("fxNoLoad")));
      return w;
    }
    // ---------- chords (C1, C2): NULL Changes on the page, its notes kept in pk.cg ----------
    function cgSliders(set) { return { 1: set.k, 2: set.md, 3: set.pr, 4: set.sd, 5: set.n, 13: set.bs, 19: 0, 20: 0 }; }
    var Z = [new Float32Array(128), new Float32Array(128)], ZO = [new Float32Array(128), new Float32Array(128)];
    function cgSend(ev) { cgE.fx.process(Z, ZO, 128, 2, ev); return cgE.fx.midiOut.slice(); }
    // the engine for these settings (a new one when they change), then fn()
    function cgReady(set, fn) {
      var key = JSON.stringify(set);
      if (cgE && cgE.key === key) { fn(); return; }
      cgWant = key;
      host.nullFx("changes").then(function (FX) {
        var h = host.nullHost();
        if (!h || cgWant !== key) return;
        cgE = { key: key, set: set, fx: new h.H.Effect(FX, h.R, { srate: 48000, blockSize: 128, sliders: cgSliders(set) }) };
        cgSend(null);
        cgFail = false;
        fn();
      }, function () { cgFail = true; render(); });
    }
    // what each of the 8 steps plays: [bass or -1, chord pitches...]
    function cgVoicings() {
      return CG_KEYS.map(function (k) {
        var out = cgSend([[0, 0x90, k, 100]]), v = [-1];
        cgSend([[0, 0x80, k, 0]]);
        out.forEach(function (e) {
          if ((e[1] & 0xf0) !== 0x90 || !e[3]) return;
          if ((e[1] & 15) === 1 && v[0] < 0) v[0] = e[2];
          else if ((e[1] & 15) === 0 && v.length < 11) v.push(e[2]);
        });
        return v.length > 1 ? [v[0]].concat(v.slice(1).sort(function (a, b) { return a - b; })) : null;
      }).filter(Boolean);
    }
    // how many chords the progression has: Length for a new one, else until it starts over
    function cgCount(cg) {
      var v = cg.v;
      if (!v.length) return 0;
      if (cg.set.pr === 0) return Math.min(v.length, cg.set.n);
      for (var k = 1; k < v.length; k++) if (JSON.stringify(v[k]) === JSON.stringify(v[0])) return k;
      return v.length;
    }
    // the lead zone's 12 pads for the chord in play: the pitch each one plays
    function cgLeads(n) {
      if (!cgE) return [];
      if (n >= 1) { cgSend([[0, 0x90, CG_KEYS[n - 1], 100]]); cgSend([[0, 0x80, CG_KEYS[n - 1], 0]]); }
      var m = [];
      for (var i = 0; i < 12; i++) {
        var k = CG_LEAD + zone * 12 + i, out = cgSend([[0, 0x90, k, 100]]), p = -1;
        cgSend([[0, 0x80, k, 0]]);
        out.forEach(function (e) { if ((e[1] & 0xf0) === 0x90 && (e[1] & 15) === 2 && e[3] && p < 0) p = e[2]; });
        m.push(p);
      }
      return m;
    }
    function setCg(patch) {
      var y = pk();
      if (!y || !y.cg) return;
      var set = Object.assign({}, y.cg.set, patch);
      cgReady(set, function () { var z = pk(); if (z && z.cg) { leadMap = cgLeads(lastChord); write(P.setChanges(z, { set: set, v: cgVoicings() })); } });
    }
    function cgNote(part, pitch, vel, when, dur) {
      var a = out(), x = pk();
      if (!a || !x || !x.cg || !(pitch >= 0)) return;
      var s = part === "c" ? x.cg.s : part === "b" ? "bass" : "lead", at = Math.max(when || 0, a.currentTime);
      var inst = P.SOUNDS.indexOf(s) < 0 ? SND.get(s) : null;
      try {
        if (inst) SFZ.playNote(a, bus, inst, pitch, vel, at, dur, part === "c" ? 0.6 : 0.9);
        else if (M) M.playNote(a, bus, P.SOUNDS.indexOf(s) >= 0 ? s : "epiano", pitch, vel, at, dur, part === "c" ? 0.6 : 0.9);
      } catch (e) { /* a note that cannot start is skipped */ }
    }
    function playChord(x, n, when, dur) {
      var v = x.cg.v[n - 1];
      if (!v) return;
      if (v[0] >= 0) cgNote("b", v[0], 95, when, dur);
      v.slice(1).forEach(function (p) { cgNote("c", p, 80, when, dur); });
    }
    function changesView(x, main) {
      if (!x.cg) {
        var e = el("div", "pk-empty");
        e.appendChild(el("p", "", t("cHint")));
        e.appendChild(btn("pk-go", t("cAdd"), null, function () {
          var y = pk(), ids = y && host.changesTracks();
          if (!ids) return;
          var set = {}; Object.keys(P.CG_SET).forEach(function (k) { set[k] = P.CG_SET[k][2]; });
          if (y.ky) set.k = y.ky.sc.k;
          write(P.setChanges(y, Object.assign(ids, { s: "epiano", set: set, v: [] })));
          setCg({});
        }));
        main.appendChild(e);
        return;
      }
      var cg = x.cg;
      if (cgFail) { main.appendChild(el("p", "pk-hint", t("cNoLoad"))); return; }
      if (!cgE || cgE.key !== JSON.stringify(cg.set) || !cg.v.length) {
        main.appendChild(el("p", "pk-hint", t("cLoading")));
        cgReady(cg.set, function () {
          var z = pk();
          if (!z || !z.cg) return;
          leadMap = cgLeads(lastChord);
          if (!z.cg.v.length) write(P.setChanges(z, { v: cgVoicings() }), { merge: true }); else render();
        });
        return;
      }
      if (leadMap.length !== 12) leadMap = cgLeads(lastChord);
      // the chords' sound
      var sr = el("div", "pk-sounds");
      host.setLabel(sr, t("cSound"));
      P.SOUNDS.filter(function (s) { return s !== "bass"; }).forEach(function (s) {
        var b = btn("pk-chip" + (cg.s === s ? " on" : ""), host.sndName(s), null, function () {
          var y = pk();
          if (!y || !y.cg) return;
          host.setKeysSound(y.cg.tc, s);
          write(P.setChanges(y, { s: s }));
          if (lastChord) playChord(pk(), lastChord, 0, 0.8);
        });
        b.setAttribute("aria-pressed", cg.s === s ? "true" : "false");
        sr.appendChild(b);
      });
      main.appendChild(sr);
      // key and progression
      var row = el("div", "pk-krow");
      var kl = el("label", "pk-kfield"), ks = el("select", "pk-sel");
      ks.id = "pk-cgkey";
      PCN.forEach(function (n, i) { var o = el("option", "", n); o.value = String(i); ks.appendChild(o); });
      ks.value = String(cg.set.k);
      ks.addEventListener("change", function () { setCg({ k: +ks.value }); });
      kl.appendChild(el("span", "pk-sr", t("cKey"))); kl.appendChild(ks);
      var pl = el("label", "pk-kfield"), ps = el("select", "pk-sel");
      ps.id = "pk-cgprog";
      for (var j = 0; j <= 9; j++) { var o = el("option", "", t("cpr" + j)); o.value = String(j); ps.appendChild(o); }
      ps.value = String(cg.set.pr);
      ps.addEventListener("change", function () { setCg({ pr: +ps.value }); });
      pl.appendChild(el("span", "pk-sr", t("cProg"))); pl.appendChild(ps);
      row.appendChild(kl); row.appendChild(pl);
      main.appendChild(row);
      var opt = el("div", "pk-pages pk-wrapline");
      if (cg.set.pr === 0) {
        opt.appendChild(btn("pk-chip small", cg.set.md ? t("cMinor") : t("cMajor"), null, function () { setCg({ md: cg.set.md ? 0 : 1 }); }));
        opt.appendChild(btn("pk-chip small", t("cIdea"), null, function () { setCg({ sd: cg.set.sd % 999 + 1 }); }));
        opt.appendChild(btn("pk-chip small", "−", t("cFewer"), function () { if (cg.set.n > 2) setCg({ n: cg.set.n - 1 }); }));
        opt.appendChild(el("span", "pk-val", t("cCount", { n: cg.set.n })));
        opt.appendChild(btn("pk-chip small", "+", t("cMore"), function () { if (cg.set.n < 8) setCg({ n: cg.set.n + 1 }); }));
      }
      opt.appendChild(btn("pk-chip small", t("cbs" + cg.set.bs), t("cBass"), function () { setCg({ bs: (cg.set.bs + 1) % 3 }); }));
      main.appendChild(opt);
      // the chord pads
      var n = cgCount(cg), g = el("div", "pk-chords");
      for (var c = 1; c <= n; c++) (function (c) {
        var name = P.chordName(cg.v[c - 1]), b = btn("pk-chord" + (c === lastChord ? " on" : ""), name, t("cChord", { n: c, name: name }));
        b.setAttribute("data-c", String(c));
        b.addEventListener("pointerdown", function (ev) {
          ev.preventDefault();
          host.resume();
          var y = pk();
          if (!y || !y.cg) return;
          playChord(y, c, 0, 1.2);
          lastChord = c;
          leadMap = cgLeads(c);
          if (rec && clock) { var w = whereNow(); if (w) write(P.setChord(y, w[0], w[1], c), { merge: true, live: true }); }
          box.querySelectorAll(".pk-chord").forEach(function (k) { k.classList.toggle("on", +k.getAttribute("data-c") === c); });
          drawLeads();
        });
        g.appendChild(b);
      })(c);
      main.appendChild(g);
      // the lead zones
      var zr = el("div", "pk-pages");
      zr.setAttribute("role", "group"); host.setLabel(zr, t("cZone"));
      [0, 1, 2].forEach(function (z) {
        var b = btn("pk-chip small" + (zone === z ? " on" : ""), t("cz" + z), null, function () { zone = z; leadMap = cgLeads(lastChord); render(); });
        b.setAttribute("aria-pressed", zone === z ? "true" : "false");
        zr.appendChild(b);
      });
      main.appendChild(zr);
      var lg = el("div", "pk-leads");
      main.appendChild(lg);
      drawLeads(lg);
      if ((cg.x || []).indexOf(x.cur.toLowerCase()) >= 0) {
        main.appendChild(el("p", "pk-hint", t("cEdited", { l: x.cur })));
        main.appendChild(btn("pk-chip wide", t("cRetake"), null, function () {
          var y = pk();
          if (y && y.cg) write(P.setChanges(y, { x: (y.cg.x || []).filter(function (l) { return l !== y.cur.toLowerCase(); }) }));
        }));
      }
      main.appendChild(chordStrip(x));
      main.appendChild(leadStrip(x));
    }
    // the 12 lead pads, the higher six on top; the chord's own notes are lit
    function drawLeads(g) {
      g = g || (box && box.querySelector(".pk-leads"));
      var x = pk();
      if (!g || !x || !x.cg) return;
      g.textContent = "";
      var v = x.cg.v[lastChord - 1], tones = {};
      (v || []).forEach(function (p, k) { if (k > 0 || p >= 0) tones[p % 12] = 1; });
      var idx = [6, 7, 8, 9, 10, 11, 0, 1, 2, 3, 4, 5];
      idx.forEach(function (i) {
        var pitch = leadMap[i];
        var b = btn("pk-key pk-lead" + (pitch >= 0 && tones[pitch % 12] ? " root" : ""), pitch >= 0 ? noteName(pitch) : "");
        if (pitch < 0) { b.disabled = true; g.appendChild(b); return; }
        b.addEventListener("pointerdown", function (e) {
          e.preventDefault();
          var r = b.getBoundingClientRect(), yy = r.height ? 1 - (e.clientY - r.top) / r.height : 0.7;
          var vel = Math.round(50 + Math.max(0, Math.min(1, yy)) * 77);
          host.resume();
          cgNote("l", pitch, vel, 0, 0.6);
          cgHeld[i] = rec && clock ? { at: whereNow(), vel: vel, t: performance.now(), p: pitch } : null;
          b.classList.add("on");
        });
        var up = function () {
          b.classList.remove("on");
          var h = cgHeld[i];
          delete cgHeld[i];
          if (!h || !h.at) return;
          var p = proj(), y = pk();
          if (!p || !y) return;
          var steps = Math.max(1, Math.round((performance.now() - h.t) / 1000 / P.stepSec(p.bpm)));
          write(P.addLead(y, h.at[0], h.at[1], h.p, steps, P.lvlOf(h.vel)), { merge: true, live: true });
        };
        b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up); b.addEventListener("pointerleave", up);
        g.appendChild(b);
      });
    }
    function chordStrip(x) {
      var w = el("div", "pk-strip-box");
      w.appendChild(el("span", "pk-label", t("cFor", { l: x.cur })));
      var s = el("div", "pk-strip"), len = P.lenOf(x, x.cur);
      s.style.setProperty("--n", String(Math.min(16, len)));
      for (var i = 0; i < len; i++) (function (i) {
        var c = P.chordAt(x, x.cur, i), b = btn("pk-cell pk-ccell" + (c ? " on" : "") + (i % 4 === 0 ? " beat" : ""), c ? String(c) : "",
          c ? t("cStep", { n: i + 1, c: P.chordName(x.cg.v[c - 1]) || c }) : t("cStepEmpty", { n: i + 1 }));
        b.setAttribute("data-i", String(i));
        b.setAttribute("aria-pressed", c ? "true" : "false");
        b.addEventListener("click", function () {
          var y = pk();
          if (!y || !y.cg) return;
          if (P.chordAt(y, y.cur, i)) write(P.setChord(y, y.cur, i, 0));
          else if (lastChord) { if (!clock) playChord(y, lastChord, 0, 0.6); write(P.setChord(y, y.cur, i, lastChord)); }
        });
        s.appendChild(b);
      })(i);
      w.appendChild(s);
      if (!P.cgLane(x, x.cur)) w.appendChild(el("p", "pk-hint", t("cStripHint")));
      return w;
    }
    function leadStrip(x) {
      var w = el("div", "pk-strip-box");
      w.appendChild(el("span", "pk-label", t("cLeadFor", { l: x.cur })));
      var s = el("div", "pk-strip"), len = P.lenOf(x, x.cur);
      s.style.setProperty("--n", String(Math.min(16, len)));
      for (var i = 0; i < len; i++) (function (i) {
        var n = P.leadAt(x, x.cur, i), b = btn("pk-cell" + (n.length ? " on" : "") + (i % 4 === 0 ? " beat" : ""), "",
          n.length ? t("kStep", { n: i + 1, notes: n.map(function (q) { return noteName(q[1]); }).join(" ") }) : t("kStepEmpty", { n: i + 1 }));
        b.setAttribute("data-i", String(i));
        b.setAttribute("aria-pressed", n.length ? "true" : "false");
        b.addEventListener("click", function () { var y = pk(); if (y && y.cg && P.leadAt(y, y.cur, i).length) write(P.clearLead(y, y.cur, i)); });
        s.appendChild(b);
      })(i);
      w.appendChild(s);
      return w;
    }
    // the pattern and step heard now, for a note played live: [letter, step]
    function whereNow() {
      var a = host.audio(), x = pk(), p = proj();
      if (!a || !x || !p || !clock) return null;
      var now = a.currentTime - (a.outputLatency || a.baseLatency || 0), cur = null;
      clock.seen.forEach(function (s) { if (s[0] <= now + P.stepSec(p.bpm) / 2) cur = s; });
      if (!cur) return null;
      return [cur[1], P.nearestStep(now - cur[0] + cur[2] * P.stepSec(p.bpm), p.bpm, P.lenOf(x, cur[1]))];
    }
    function keyStrip(x) {
      var w = el("div", "pk-strip-box");
      w.appendChild(el("span", "pk-label", t("kFor", { l: x.cur })));
      var s = el("div", "pk-strip"), len = P.lenOf(x, x.cur);
      s.style.setProperty("--n", String(Math.min(16, len)));
      for (var i = 0; i < len; i++) (function (i) {
        var n = P.notesAt(x, x.cur, i), b = btn("pk-cell" + (n.length ? " on" : "") + (i % 4 === 0 ? " beat" : ""), "",
          n.length ? t("kStep", { n: i + 1, notes: n.map(function (q) { return noteName(q[1]); }).join(" ") }) : t("kStepEmpty", { n: i + 1 }));
        b.setAttribute("data-i", String(i));
        b.setAttribute("aria-pressed", n.length ? "true" : "false");
        b.addEventListener("click", function () {
          var y = pk();
          if (!y || !y.ky) return;
          if (P.notesAt(y, y.cur, i).length) write(P.clearStep(y, y.cur, i));
          else if (lastPitch >= 0) { if (!clock) keyNote(lastPitch, 100, 0, 0.4); write(P.addNote(y, y.cur, i, lastPitch, 2, 7)); }
        });
        s.appendChild(b);
      })(i);
      w.appendChild(s);
      if (!P.keyPat(x, x.cur)) w.appendChild(el("p", "pk-hint", t("kStripHint")));
      return w;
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
        card.appendChild(songRow(x, p));
        card.appendChild(btn("pk-chip wide", t("playSong"), null, function () { stop(); done(); host.playSong(); }));
        if (host.exportSong) card.appendChild(btn("pk-chip wide", t("sExport"), null, function () { stop(); done(); close(true); host.exportSong(); }));
      }
      card.appendChild(btn("pk-chip wide", t("newSong"), null, function () { stop(); done(); host.newSong(); begin(DEFAULT_KIT); }));
      card.appendChild(btn("pk-chip wide", t("openSongs"), null, function () { stop(); done(); close(true); host.openSongs(); }));
      sh.appendChild(card);
      box.appendChild(sh);
      var f = card.querySelector("select, button"); if (f) f.focus();
    }

    // the song (P3): the order of the patterns, by default every pattern with a beat
    function songRow(x, p) {
      var w = el("div", "pk-song");
      var head = el("div", "pk-row");
      head.appendChild(el("span", "", t("sOrder")));
      var info = el("span", "pk-sub", "");
      head.appendChild(info);
      w.appendChild(head);
      var list = el("div", "pk-chain");
      var fill = function () {
        var y = pk(), pr = proj();
        list.textContent = "";
        if (!y || !pr) return;
        var ch = P.chain(y), sec = ch.reduce(function (a, l) { return a + P.patSec(y, l, pr.bpm); }, 0);
        info.textContent = (y.ch ? "" : t("sAuto") + " · ") + t("sLen", { n: ch.length, sec: Math.round(sec) });
        ch.forEach(function (l) { list.appendChild(el("span", "pk-link" + (P.used(y).indexOf(l) >= 0 ? "" : " empty"), l)); });
      };
      w.appendChild(list);
      var add = el("div", "pk-row pk-wrap");
      P.LETTERS.split("").forEach(function (l) {
        add.appendChild(btn("pk-chip small", "+" + l, t("sAdd", { l: l }), function () {
          var y = pk();
          if (!y) return;
          var ch = (y.ch || []).concat([l]);
          write(Object.assign({}, y, { ch: ch })); fill();
        }));
      });
      add.appendChild(btn("pk-chip small", "⌫", t("sBack"), function () {
        var y = pk();
        if (!y || !y.ch) return;
        var ch = y.ch.slice(0, -1), z = Object.assign({}, y);
        if (ch.length) z.ch = ch; else delete z.ch;
        write(z); fill();
      }));
      add.appendChild(btn("pk-chip small", t("sReset"), null, function () {
        var y = pk();
        if (!y || !y.ch) return;
        var z = Object.assign({}, y); delete z.ch;
        write(z); fill();
      }));
      w.appendChild(add);
      fill();
      return w;
    }

    // ---------- open / close ----------
    function open() {
      if (!box) make();
      isOpen = true;
      if (host.readBack) host.readBack();
      mode = ["steps", "keys", "mic"].indexOf(host.pref("pkMode")) >= 0 ? host.pref("pkMode") : "pads";
      if (mode === "keys") loadTheory();
      box.hidden = false;
      document.documentElement.classList.add("pk-open");
      render();
      var x = pk();
      if (SND.catalog) SND.catalog().then(function () { if (isOpen) render(); });
      if (x) ensureKit(x.k);
      host.opened(true);
    }
    function close(byUser) {
      micStop();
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
