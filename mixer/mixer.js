// ============================================================
// orOS Sound Mixer — App logic (v1.1.0)
// Ambient sounds, every one synthesized live with Web Audio: no
// audio files, no network. 46 channels in eight groups (rain, nature,
// animals, city, places, transport, things, noise), with search and
// favourites, each with its own switch and level; master play /
// pause, volume, mute; sleep timer with a 30 s fade; six ready mixes
// and your own (synced).
//   - small random variations everywhere, so nothing loops audibly
//   - the engine (mixer/engine.js) runs in the shell window: the sound
//     keeps playing after the app closes, with a taskbar chip (play /
//     pause, stop, volume, sleep timer; shell mixerTrayTick)
// Data:
//   - synced slice "mixer" (oros-mixer-data): saved mixes LWW +
//     tombstones (R5, R17, R26)
//   - device-local (R10): oros-mixer-prefs (current mix, master
//     volume, mute, timer)
// Sections:
//   1. Constants, i18n, helpers
//   2. Mix model: normalize, compare, presets
//   3. Saved mixes: normalize, merge
//   4. Storage + prefs
//   5. Engine: loads mixer/engine.js into the shell, play / pause, sync
//   6. UI: channels, presets, saved mixes, toolbar
//   7. Dialogs + toasts
//   8. Keyboard (Contract Β)
//   9. Sync slice + palette
//  10. Wiring & boot
// ============================================================
(function () {
  "use strict";

  var STORAGE_KEY = "oros-mixer-data";
  var PREFS_KEY   = "oros-mixer-prefs";
  var DATA_VER    = 1;
  var MAX_MIXES   = 40;
  var NAME_LEN    = 40;
  var FADE_MS     = 30000;          // sleep-timer fade-out
  var TIMERS      = [0, 15, 30, 60, 90];
  // The first thirteen keep their place (number keys, older saved
  // mixes); M1 (Moodist level, 2026-12-31) added the rest.
  var CHANNELS    = ["rain", "thunder", "wind", "waves", "stream",
                     "fire", "cafe", "crickets", "birds", "noise",
                     "train", "keyboard", "clock",
                     "heavyrain", "window", "tent", "roof", "river", "waterfall", "underwater",
                     "snow", "leaves", "cave", "cicadas", "owl", "frogs", "seagulls", "wolves",
                     "purr", "goatbells", "traffic", "crowd", "bells", "library", "office",
                     "airplane", "boat", "car", "typewriter", "pages", "fan", "washer",
                     "chimes", "bowl", "heartbeat", "vinyl"];
  // How the app shows them: eight groups, in this order.
  var CATS = [
    ["rain",      ["rain", "heavyrain", "window", "tent", "roof", "thunder"]],
    ["nature",    ["wind", "waves", "stream", "river", "waterfall", "underwater", "snow", "leaves", "cave", "fire"]],
    ["animals",   ["birds", "crickets", "cicadas", "owl", "frogs", "seagulls", "wolves", "purr", "goatbells"]],
    ["city",      ["traffic", "crowd", "bells"]],
    ["places",    ["cafe", "library", "office"]],
    ["transport", ["train", "airplane", "boat", "car"]],
    ["things",    ["keyboard", "typewriter", "clock", "pages", "fan", "washer", "chimes", "bowl", "heartbeat", "vinyl"]],
    ["noise",     ["noise"]]
  ];
  var MAX_EXTRA   = 40;             // channels from a newer orOS, kept as they are
  var NOISE_COLORS = ["pink", "brown", "white"];

  // ---------- 1. Constants, i18n, helpers ----------
  function appLang() {
    try {
      var l = localStorage.getItem("oros-lang") ||
              (window.parent && window.parent.orosLang) || "en";
      return l === "el" ? "el" : "en";
    } catch (e) { return "en"; }
  }
  var LANG = window.orosI18n ? window.orosI18n.lang() : appLang();

  var STRINGS = {
    en: {
      "ch.rain": "Rain", "ch.thunder": "Thunder", "ch.wind": "Wind", "ch.waves": "Waves",
      "ch.stream": "Stream", "ch.fire": "Fireplace", "ch.cafe": "Café", "ch.crickets": "Crickets",
      "ch.birds": "Birds", "ch.noise": "Noise",
      "ch.train": "Train", "ch.keyboard": "Keyboard", "ch.clock": "Clock",
      "ch.heavyrain": "Heavy rain", "ch.window": "Rain on a window", "ch.tent": "Rain on a tent", "ch.roof": "Rain on a tin roof",
      "ch.river": "River", "ch.waterfall": "Waterfall", "ch.underwater": "Under water", "ch.snow": "Snow storm",
      "ch.leaves": "Leaves", "ch.cave": "Cave drips", "ch.cicadas": "Cicadas", "ch.owl": "Owl", "ch.frogs": "Frogs",
      "ch.seagulls": "Seagulls", "ch.wolves": "Wolves", "ch.purr": "Cat purring", "ch.goatbells": "Goat bells",
      "ch.traffic": "Traffic", "ch.crowd": "Crowd", "ch.bells": "Church bells", "ch.library": "Library", "ch.office": "Office",
      "ch.airplane": "Airplane", "ch.boat": "Sailing boat", "ch.car": "Night drive", "ch.typewriter": "Typewriter",
      "ch.pages": "Turning pages", "ch.fan": "Fan", "ch.washer": "Washing machine", "ch.chimes": "Wind chimes",
      "ch.bowl": "Singing bowl", "ch.heartbeat": "Heartbeat", "ch.vinyl": "Vinyl crackle",
      "cat.rain": "Rain", "cat.nature": "Nature", "cat.animals": "Animals", "cat.city": "City", "cat.places": "Places",
      "cat.transport": "Transport", "cat.things": "Things", "cat.noise": "Noise",
      "find": "Find a sound", "find.none": "No sound matches “{q}”.", "fav.none": "Star a sound to keep it here.",
      "on.none": "No sound is on.",
      "show.all": "All", "show.fav": "Favourites", "show.on": "On now",
      "rec.on": "Real recordings where there are some", "rec.credits": "Recording credits", "rec.badge": "Recording",
      "rec.hint": "Sounds marked with a dot play a real recording instead of the synthesized sound. Each one downloads once (about {mb} MB in all), the first time you turn it on, then plays offline.",
      "rec.none": "The list of recordings could not be loaded. The synthesized sounds play meanwhile.",
      "rec.title": "Recording credits", "rec.text": "Field recordings from Wikimedia Commons, each free for any use (CC0 or public domain). Thank you to the people who recorded them.",
      "rec.by": "By {by}", "rec.open": "Open on Wikimedia Commons", "rec.close": "Close",
      "fav.add": "Add {ch} to favourites", "fav.del": "Remove {ch} from favourites",
      "pr.summer": "Greek summer", "pr.village": "Mountain village", "pr.cabin": "Snowed-in cabin",
      "pr.study": "Study", "pr.flight": "Night flight",
      "sec.tones": "Tones", "tone.off": "Off", "tone.binaural": "Binaural beats", "tone.iso": "Isochronic tones",
      "tone.kind": "Kind of tone", "tone.band": "Band", "tone.beat": "Beat (Hz)", "tone.car": "Pitch (Hz)", "tone.level": "Tone level",
      "band.delta": "Delta · deep sleep", "band.theta": "Theta · meditation", "band.alpha": "Alpha · calm",
      "band.beta": "Beta · focus", "band.gamma": "Gamma · alertness",
      "tone.hint": "Binaural beats need headphones: each ear hears a slightly different pitch. Isochronic tones pulse and work on speakers too. Keep the level low; skip them if you have epilepsy or a pacemaker, or while driving.",
      "tone.label": "{kind} {beat} Hz",
      "btn.random": "Random mix", "btn.share": "Share mix", "toast.copied": "Link copied",
      "toast.noCopy": "Could not copy the link", "share.title": "Share mix", "share.text": "Anyone with orOS who opens this link hears this mix. Nothing is uploaded: the mix is written in the link itself.",
      "share.copy": "Copy link", "share.send": "Send…",
      "shared.title": "A shared mix", "shared.play": "Play it", "shared.save": "Save", "shared.close": "Not now",
      "shared.bad": "This link holds no mix this orOS knows.",
      "timer.other": "Other…", "timer.ask": "Minutes (1–720)", "timer.set": "Set",
      "sec.breathe": "Breathe", "br.box": "Box 4-4-4-4", "br.478": "4-7-8 to sleep", "br.calm": "Calm 5-5",
      "br.start": "Start", "br.stop": "Stop", "br.in": "Breathe in", "br.hold": "Hold", "br.out": "Breathe out",
      "br.cue": "Guide notes", "br.rounds": "{n} breaths", "br.hint": "Follow the circle: it grows as you breathe in and shrinks as you breathe out. The sounds keep playing.",
      "nc.pink": "Pink", "nc.brown": "Brown", "nc.white": "White", "nc.label": "Noise colour: {c}",
      "sec.sounds": "Sounds", "sec.presets": "Ready mixes", "sec.mine": "My mixes",
      "pr.rainnight": "Rainy night", "pr.cafe": "Café", "pr.forest": "Forest",
      "pr.seaside": "Seaside", "pr.storm": "Storm", "pr.focus": "Focus",
      "pr.day": "Through the day", "pr.dayTip": "Forest in the morning, Café in the afternoon, Seaside in the evening, Rainy night at night; it changes by itself", "day.on": "Through the day: the mix follows the hour",
      "btn.play": "Play (Space)", "btn.pause": "Pause (Space)", "btn.mute": "Mute (M)", "btn.unmute": "Unmute (M)",
      "btn.save": "Save mix", "vol": "Volume", "level": "{ch} level",
      "timer": "Sleep timer", "timer.off": "Timer off", "timer.min": "{n} min",
      "mix.custom": "Your mix", "mix.none": "Nothing on",
      "mine.empty": "Save a mix to keep it here.",
      "mine.rename": "Rename {name}", "mine.del": "Delete {name}",
      "dlg.saveTitle": "Save mix", "dlg.renameTitle": "Rename mix", "dlg.name": "Name",
      "dlg.save": "Save", "dlg.cancel": "Cancel",
      "toast.needOne": "Turn on a sound first", "toast.saved": "Mix saved", "toast.deleted": "Mix deleted",
      "toast.undo": "Undo", "toast.maxMixes": "Up to {n} saved mixes",
      "toast.save": "Could not save: storage is full", "toast.timerEnd": "Sleep timer ended",
      "toast.noAudio": "This browser cannot play sound here",
      "toast.needName": "Give the mix a name",
      "live.on": "{ch} on", "live.off": "{ch} off", "live.playing": "Playing", "live.paused": "Paused"
    },
    el: {
      "ch.rain": "Βροχή", "ch.thunder": "Βροντές", "ch.wind": "Άνεμος", "ch.waves": "Κύματα",
      "ch.stream": "Ρυάκι", "ch.fire": "Τζάκι", "ch.cafe": "Καφέ", "ch.crickets": "Τριζόνια",
      "ch.birds": "Πουλιά", "ch.noise": "Θόρυβος", "ch.train": "Τρένο", "ch.keyboard": "Πληκτρολόγιο", "ch.clock": "Ρολόι",
      "ch.heavyrain": "Δυνατή βροχή", "ch.window": "Βροχή στο τζάμι", "ch.tent": "Βροχή στη σκηνή", "ch.roof": "Βροχή σε τσίγκο",
      "ch.river": "Ποτάμι", "ch.waterfall": "Καταρράκτης", "ch.underwater": "Κάτω από το νερό", "ch.snow": "Χιονοθύελλα",
      "ch.leaves": "Φύλλα", "ch.cave": "Σταγόνες σε σπηλιά", "ch.cicadas": "Τζιτζίκια", "ch.owl": "Κουκουβάγια", "ch.frogs": "Βάτραχοι",
      "ch.seagulls": "Γλάροι", "ch.wolves": "Λύκοι", "ch.purr": "Γάτα που γουργουρίζει", "ch.goatbells": "Κουδούνια κατσικιών",
      "ch.traffic": "Κίνηση", "ch.crowd": "Κόσμος", "ch.bells": "Καμπάνες", "ch.library": "Βιβλιοθήκη", "ch.office": "Γραφείο",
      "ch.airplane": "Αεροπλάνο", "ch.boat": "Ιστιοφόρο", "ch.car": "Νυχτερινή διαδρομή", "ch.typewriter": "Γραφομηχανή",
      "ch.pages": "Σελίδες που γυρίζουν", "ch.fan": "Ανεμιστήρας", "ch.washer": "Πλυντήριο", "ch.chimes": "Ανεμοσήμαντρα",
      "ch.bowl": "Μπολ που τραγουδά", "ch.heartbeat": "Καρδιά", "ch.vinyl": "Βινύλιο",
      "cat.rain": "Βροχή", "cat.nature": "Φύση", "cat.animals": "Ζώα", "cat.city": "Πόλη", "cat.places": "Μέρη",
      "cat.transport": "Μεταφορές", "cat.things": "Αντικείμενα", "cat.noise": "Θόρυβος",
      "find": "Βρες έναν ήχο", "find.none": "Κανένας ήχος δεν ταιριάζει με «{q}».", "fav.none": "Βάλε αστέρι σε έναν ήχο για να τον κρατήσεις εδώ.",
      "on.none": "Κανένας ήχος δεν είναι ανοιχτός.",
      "show.all": "Όλοι", "show.fav": "Αγαπημένοι", "show.on": "Ανοιχτοί τώρα",
      "rec.on": "Αληθινές ηχογραφήσεις όπου υπάρχουν", "rec.credits": "Ποιοι ηχογράφησαν", "rec.badge": "Ηχογράφηση",
      "rec.hint": "Οι ήχοι με την τελεία παίζουν αληθινή ηχογράφηση αντί για τον συνθετικό ήχο. Κάθε ηχογράφηση κατεβαίνει μία φορά (περίπου {mb} MB συνολικά), την πρώτη φορά που την ανοίγεις, και μετά παίζει χωρίς σύνδεση.",
      "rec.none": "Η λίστα των ηχογραφήσεων δεν φορτώθηκε. Στο μεταξύ παίζουν οι συνθετικοί ήχοι.",
      "rec.title": "Ποιοι ηχογράφησαν", "rec.text": "Ηχογραφήσεις από το Wikimedia Commons, ελεύθερες για κάθε χρήση (CC0 ή κοινό κτήμα). Ευχαριστούμε όσους τις ηχογράφησαν.",
      "rec.by": "Από {by}", "rec.open": "Άνοιγμα στο Wikimedia Commons", "rec.close": "Κλείσιμο",
      "fav.add": "Προσθήκη στα αγαπημένα: {ch}", "fav.del": "Αφαίρεση από τα αγαπημένα: {ch}",
      "pr.summer": "Ελληνικό καλοκαίρι", "pr.village": "Ορεινό χωριό", "pr.cabin": "Χιονισμένη καλύβα",
      "pr.study": "Διάβασμα", "pr.flight": "Νυχτερινή πτήση",
      "sec.tones": "Τόνοι", "tone.off": "Κλειστό", "tone.binaural": "Αμφιωτικοί παλμοί", "tone.iso": "Ισοχρονικοί τόνοι",
      "tone.kind": "Είδος τόνου", "tone.band": "Ζώνη", "tone.beat": "Παλμός (Hz)", "tone.car": "Τόνος (Hz)", "tone.level": "Ένταση τόνου",
      "band.delta": "Δέλτα · βαθύς ύπνος", "band.theta": "Θήτα · διαλογισμός", "band.alpha": "Άλφα · ηρεμία",
      "band.beta": "Βήτα · συγκέντρωση", "band.gamma": "Γάμμα · εγρήγορση",
      "tone.hint": "Οι αμφιωτικοί παλμοί θέλουν ακουστικά: κάθε αυτί ακούει λίγο διαφορετικό τόνο. Οι ισοχρονικοί τόνοι πάλλονται και ακούγονται και από ηχεία. Κράτα την ένταση χαμηλά· απόφυγέ τους αν έχεις επιληψία ή βηματοδότη, ή όσο οδηγείς.",
      "tone.label": "{kind} {beat} Hz",
      "btn.random": "Τυχαίος συνδυασμός", "btn.share": "Μοίρασμα συνδυασμού", "toast.copied": "Ο σύνδεσμος αντιγράφηκε",
      "toast.noCopy": "Ο σύνδεσμος δεν αντιγράφηκε", "share.title": "Μοίρασμα συνδυασμού", "share.text": "Όποιος έχει orOS και ανοίξει αυτόν τον σύνδεσμο ακούει αυτόν τον συνδυασμό. Δεν ανεβαίνει τίποτα: ο συνδυασμός είναι γραμμένος μέσα στον σύνδεσμο.",
      "share.copy": "Αντιγραφή συνδέσμου", "share.send": "Αποστολή…",
      "shared.title": "Ένας συνδυασμός που σου έστειλαν", "shared.play": "Παίξ' τον", "shared.save": "Αποθήκευση", "shared.close": "Όχι τώρα",
      "shared.bad": "Αυτός ο σύνδεσμος δεν έχει συνδυασμό που ξέρει αυτό το orOS.",
      "timer.other": "Άλλο…", "timer.ask": "Λεπτά (1–720)", "timer.set": "Ορισμός",
      "sec.breathe": "Ανάσες", "br.box": "Κουτί 4-4-4-4", "br.478": "4-7-8 για ύπνο", "br.calm": "Ηρεμία 5-5",
      "br.start": "Έναρξη", "br.stop": "Διακοπή", "br.in": "Εισπνοή", "br.hold": "Κράτα", "br.out": "Εκπνοή",
      "br.cue": "Νότες-οδηγοί", "br.rounds": "{n} ανάσες", "br.hint": "Ακολούθησε τον κύκλο: μεγαλώνει όσο εισπνέεις και μικραίνει όσο εκπνέεις. Οι ήχοι συνεχίζουν να παίζουν.",
      "nc.pink": "Ροζ", "nc.brown": "Καφέ", "nc.white": "Λευκός", "nc.label": "Χρώμα θορύβου: {c}",
      "sec.sounds": "Ήχοι", "sec.presets": "Έτοιμοι συνδυασμοί", "sec.mine": "Οι συνδυασμοί μου",
      "pr.rainnight": "Βροχερή νύχτα", "pr.cafe": "Καφέ", "pr.forest": "Δάσος",
      "pr.seaside": "Παραλία", "pr.storm": "Καταιγίδα", "pr.focus": "Συγκέντρωση",
      "pr.day": "Όλη τη μέρα", "pr.dayTip": "Δάσος το πρωί, Καφέ το απόγευμα, Παραλία το βράδυ, Βροχερή νύχτα τη νύχτα· αλλάζει μόνο του", "day.on": "Όλη τη μέρα: ο συνδυασμός ακολουθεί την ώρα",
      "btn.play": "Αναπαραγωγή (Space)", "btn.pause": "Παύση (Space)", "btn.mute": "Σίγαση (M)", "btn.unmute": "Ήχος (M)",
      "btn.save": "Αποθήκευση συνδυασμού", "vol": "Ένταση", "level": "Ένταση: {ch}",
      "timer": "Χρονόμετρο ύπνου", "timer.off": "Χωρίς χρονόμετρο", "timer.min": "{n} λεπτά",
      "mix.custom": "Δικός σου συνδυασμός", "mix.none": "Τίποτα ανοιχτό",
      "mine.empty": "Αποθήκευσε έναν συνδυασμό για να τον κρατήσεις εδώ.",
      "mine.rename": "Μετονομασία: {name}", "mine.del": "Διαγραφή: {name}",
      "dlg.saveTitle": "Αποθήκευση συνδυασμού", "dlg.renameTitle": "Μετονομασία συνδυασμού", "dlg.name": "Όνομα",
      "dlg.save": "Αποθήκευση", "dlg.cancel": "Άκυρο",
      "toast.needOne": "Άνοιξε πρώτα έναν ήχο", "toast.saved": "Ο συνδυασμός αποθηκεύτηκε", "toast.deleted": "Ο συνδυασμός διαγράφηκε",
      "toast.undo": "Αναίρεση", "toast.maxMixes": "Έως {n} αποθηκευμένοι συνδυασμοί",
      "toast.save": "Δεν αποθηκεύτηκε: ο χώρος είναι γεμάτος", "toast.timerEnd": "Το χρονόμετρο ύπνου τελείωσε",
      "toast.noAudio": "Αυτός ο browser δεν μπορεί να παίξει ήχο εδώ",
      "toast.needName": "Δώσε ένα όνομα στον συνδυασμό",
      "live.on": "{ch}: ανοιχτό", "live.off": "{ch}: κλειστό", "live.playing": "Παίζει", "live.paused": "Σε παύση"
    }
  };
  if (window.orosI18n) window.orosI18n.table(STRINGS, "mixer", LANG);

  function t(key, params) {
    var p = STRINGS[LANG] || STRINGS.en;
    var s = p[key] !== undefined ? p[key] : (STRINGS.en[key] !== undefined ? STRINGS.en[key] : key);
    if (params) {
      Object.keys(params).forEach(function (k) {
        s = s.split("{" + k + "}").join(String(params[k]));
      });
    }
    return s;
  }

  function $(id) { return document.getElementById(id); }
  function cmpStr(x, y) { return x < y ? -1 : (x > y ? 1 : 0); }
  function isInt(v) { return typeof v === "number" && isFinite(v) && Math.floor(v) === v; }
  function clampInt(v, lo, hi, dflt) {
    if (typeof v !== "number" || !isFinite(v)) return dflt;
    v = Math.round(v);
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function newId() {
    var r = new Uint32Array(2);
    crypto.getRandomValues(r);
    return Date.now().toString(36) + r[0].toString(36) + r[1].toString(36).slice(0, 4);
  }

  // BOOT MARKER
  var SCRIPT_V = "";
  (function () {
    var m = ((document.currentScript && document.currentScript.src) || "")
      .match(/[?&]v=([^&#]+)/);
    SCRIPT_V = m ? m[1] : "";
    document.documentElement.lang = LANG;
    console.log("mixer.js v" + (SCRIPT_V || "?") + " boot");
  })();

  // ---------- 2. Mix model ----------
  // mix = { ch: { <channel>: { o: 0|1, v: 0–100 } } (every channel,
  //         fixed order), nc: pink|brown|white (noise colour) }
  function normMix(m) {
    m = (m && typeof m === "object") ? m : {};
    var src = (m.ch && typeof m.ch === "object") ? m.ch : {};
    var ch = {};
    CHANNELS.forEach(function (id) {
      var c = (src[id] && typeof src[id] === "object") ? src[id] : {};
      ch[id] = { o: c.o === 1 || c.o === true ? 1 : 0, v: clampInt(c.v, 0, 100, 50) };
    });
    // A sound a newer orOS added stays in the mix as it came (sorted,
    // capped), so this device never drops it from a synced mix.
    Object.keys(src).filter(function (id) {
      return !(id in ch) && EXTRA_RE.test(id) && src[id] && typeof src[id] === "object";
    }).sort(cmpStr).slice(0, MAX_EXTRA).forEach(function (id) {
      ch[id] = { o: src[id].o === 1 || src[id].o === true ? 1 : 0, v: clampInt(src[id].v, 0, 100, 50) };
    });
    return { ch: ch, nc: NOISE_COLORS.indexOf(m.nc) >= 0 ? m.nc : "pink" };
  }
  var EXTRA_RE = /^[a-z][a-z0-9]{1,23}$/;

  function mixOf(levels, nc) {            // { rain: 60, … } → mix
    var ch = {};
    CHANNELS.forEach(function (id) {
      ch[id] = levels[id] !== undefined ? { o: 1, v: levels[id] } : { o: 0, v: 50 };
    });
    return normMix({ ch: ch, nc: nc });
  }

  function sameMix(a, b) { return JSON.stringify(normMix(a)) === JSON.stringify(normMix(b)); }
  function anyOn(m) { m = normMix(m); return CHANNELS.some(function (id) { return m.ch[id].o === 1; }); }

  var PRESET_IDS = ["rainnight", "cafe", "forest", "seaside", "storm", "focus",
                    "summer", "village", "cabin", "study", "flight"];
  var PRESETS = {
    rainnight: mixOf({ rain: 65, thunder: 30, crickets: 20 }),
    cafe:      mixOf({ cafe: 70, rain: 25 }),
    forest:    mixOf({ birds: 60, wind: 30, stream: 45 }),
    seaside:   mixOf({ waves: 75, wind: 25, birds: 15 }),
    storm:     mixOf({ rain: 80, thunder: 70, wind: 55 }),
    focus:     mixOf({ noise: 45, rain: 30 }, "brown"),
    summer:    mixOf({ cicadas: 55, waves: 35, wind: 15 }),
    village:   mixOf({ goatbells: 45, wind: 30, birds: 30, bells: 25 }),
    cabin:     mixOf({ fire: 65, snow: 40, clock: 20 }),
    study:     mixOf({ library: 55, window: 40, pages: 30 }),
    flight:    mixOf({ airplane: 70, noise: 20 }, "brown")
  };

  // DAY-1 (Wave E): "Through the day" plays the ready mix that suits
  // the hour and moves on by itself: morning Forest (6–12), afternoon
  // Café (12–17), evening Seaside (17–21), night Rainy night (21–6).
  function dayBand(h) {
    h = ((h | 0) % 24 + 24) % 24;
    return h >= 6 && h < 12 ? "forest" : (h >= 12 && h < 17 ? "cafe" : (h >= 17 && h < 21 ? "seaside" : "rainnight"));
  }

  // Perceived loudness: level² (a slider at half sounds about half).
  function levelGain(v) { var x = clampInt(v, 0, 100, 0) / 100; return x * x; }

  // Sleep-timer fade: 1 until the last 30 s, then linear to 0.
  function fadeFactor(remainingMs) {
    if (!(remainingMs > 0)) return 0;
    return remainingMs >= FADE_MS ? 1 : remainingMs / FADE_MS;
  }

  // M3: own sleep-timer minutes (1–720) besides the menu's choices.
  function okTimer(m) { return isInt(m) && m >= 0 && m <= 720 ? m : 0; }

  // M3 tone (device-local, never in saved mixes): binaural / isochronic.
  var TONE_MODES = ["off", "binaural", "iso"];
  var BANDS = [["delta", 2], ["theta", 6], ["alpha", 10], ["beta", 18], ["gamma", 40]];
  function normTone(x) {
    x = (x && typeof x === "object") ? x : {};
    var beat = typeof x.beat === "number" && isFinite(x.beat) ? Math.round(x.beat * 10) / 10 : 10;
    return { mode: TONE_MODES.indexOf(x.mode) >= 0 ? x.mode : "off",
             beat: beat < 0.5 ? 0.5 : (beat > 45 ? 45 : beat),
             car: clampInt(x.car, 60, 600, 200), v: clampInt(x.v, 0, 100, 40) };
  }
  function toneOn(x) { return x.mode !== "off" && x.v > 0; }

  // M3 share link: the mix written in the link's #fragment (never sent
  // to a server): #mix=rain_65.thunder_30&nc=brown&n=<name>.
  function mixToHash(m, name) {
    m = normMix(m);
    var parts = [];
    Object.keys(m.ch).forEach(function (id) {
      if (m.ch[id].o === 1 && m.ch[id].v > 0) parts.push(id + "_" + m.ch[id].v);
    });
    var h = "mix=" + parts.join(".");
    if (m.nc !== "pink") h += "&nc=" + m.nc;
    name = normName(name);
    if (name) h += "&n=" + encodeURIComponent(name);
    return "#" + h;
  }
  // → { mix, name } or null. Only known sounds count; nothing else is read.
  function hashToMix(h) {
    h = String(h || "").replace(/^#/, "");
    if (!h || h.length > 2000) return null;
    var q = {};
    h.split("&").forEach(function (kv) {
      var i = kv.indexOf("=");
      if (i > 0) { try { q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch (e) {} }
    });
    if (typeof q.mix !== "string") return null;
    var levels = {}, n = 0;
    q.mix.split(".").forEach(function (part) {
      var mm = /^([a-z][a-z0-9]{1,23})_(\d{1,3})$/.exec(part);
      if (!mm || CHANNELS.indexOf(mm[1]) < 0) return;
      var v = parseInt(mm[2], 10);
      if (v < 1 || v > 100 || mm[1] in levels) return;
      levels[mm[1]] = v; n++;
    });
    if (!n) return null;
    return { mix: mixOf(levels, NOISE_COLORS.indexOf(q.nc) >= 0 ? q.nc : "pink"), name: normName(q.n || "") };
  }

  // M3 random mix: two to four sounds from different groups, never
  // the noise alone, levels 30–70.
  function randomMix(rnd) {
    rnd = rnd || Math.random;
    var cats = CATS.filter(function (c) { return c[0] !== "noise"; }).map(function (c) { return c[1]; });
    var n = 2 + Math.floor(rnd() * 3), levels = {};
    for (var k = 0; k < n && cats.length; k++) {
      var ci = Math.floor(rnd() * cats.length), ids = cats.splice(ci, 1)[0];
      levels[ids[Math.floor(rnd() * ids.length)]] = 30 + Math.floor(rnd() * 41);
    }
    return mixOf(levels);
  }

  // M4 breathing patterns: [phase, seconds] repeated.
  var BREATHS = {
    box:  [["in", 4], ["hold", 4], ["out", 4], ["hold", 4]],
    "478": [["in", 4], ["hold", 7], ["out", 8]],
    calm: [["in", 5], ["out", 5]]
  };
  var BREATH_IDS = ["box", "478", "calm"];
  // Where a breathing run is after ms: { i (step), phase, left (s), n (breaths done) }
  function breathAt(id, ms) {
    var pat = BREATHS[id] || BREATHS.box, cyc = 0;
    pat.forEach(function (p) { cyc += p[1]; });
    var s = Math.max(0, ms) / 1000, n = Math.floor(s / cyc), r = s - n * cyc;
    for (var i = 0; i < pat.length; i++) {
      if (r < pat[i][1]) return { i: i, phase: pat[i][0], left: Math.ceil(pat[i][1] - r), n: n, len: pat[i][1], into: r };
      r -= pat[i][1];
    }
    return { i: 0, phase: pat[0][0], left: pat[0][1], n: n + 1, len: pat[0][1], into: 0 };
  }

  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    var mm = (h ? (m < 10 ? "0" : "") : "") + m;
    return (h ? h + ":" : "") + mm + ":" + (r < 10 ? "0" : "") + r;
  }

  // ---------- 3. Saved mixes ----------
  // saved = { id, m (mtime, ms), name, mix }
  // data  = { ver: 1, mixes: [saved…] sorted by id, tombs: { id: deletedAt } }
  var ID_RE = /^[a-z0-9]{6,40}$/;

  function normName(s) {
    return typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, NAME_LEN) : "";
  }

  function normSaved(x) {
    if (!x || typeof x !== "object" || typeof x.id !== "string" || !ID_RE.test(x.id) ||
        !isInt(x.m) || x.m < 0) return null;
    var name = normName(x.name);
    if (!name) return null;
    return { id: x.id, m: x.m, name: name, mix: normMix(x.mix) };
  }

  // LWW per mix (newer m wins; equal m: the larger canonical JSON),
  // tombstones max-merged, delete wins ties, a newer edit resurrects
  // (R17). Symmetric and canonical (R5, R26).
  function mergeMixer(A, B) {
    var a = A || {}, b = B || {};
    var tombs = {};
    [a.tombs, b.tombs].forEach(function (tm) {
      if (!tm || typeof tm !== "object") return;
      Object.keys(tm).forEach(function (id) {
        if (!ID_RE.test(id) || !isInt(tm[id]) || tm[id] < 0) return;
        if (!(id in tombs) || tm[id] > tombs[id]) tombs[id] = tm[id];
      });
    });
    var best = {};
    [a.mixes, b.mixes].forEach(function (list) {
      if (!Array.isArray(list)) return;
      list.forEach(function (raw) {
        var x = normSaved(raw);
        if (!x) return;
        var cur = best[x.id];
        if (!cur || x.m > cur.m ||
            (x.m === cur.m && JSON.stringify(x) > JSON.stringify(cur))) best[x.id] = x;
      });
    });
    var mixes = [];
    Object.keys(best).sort(cmpStr).forEach(function (id) {
      if (id in tombs && tombs[id] >= best[id].m) return;
      mixes.push(best[id]);
    });
    var sortedTombs = {};
    Object.keys(tombs).sort(cmpStr).forEach(function (id) { sortedTombs[id] = tombs[id]; });
    return { ver: DATA_VER, mixes: mixes, tombs: sortedTombs };
  }

  // ---------- 4. Storage + prefs ----------
  var data = null, prefs = null;

  function load() {
    var raw = null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) {}
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && Array.isArray(parsed.mixes)) {
          data = mergeMixer(parsed, parsed);
          return;
        }
      } catch (e) {}
      try { localStorage.setItem(STORAGE_KEY + "-broken", raw); } catch (e) {}
      try { console.error("[orOS] mixer: unreadable data copied to " + STORAGE_KEY + "-broken"); } catch (e) {}
    }
    data = { ver: DATA_VER, mixes: [], tombs: {} };
  }

  var saveFailShown = false;
  function saveNow() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      saveFailShown = false;
    } catch (e) {
      if (!saveFailShown) { saveFailShown = true; showToast(t("toast.save")); }   // R30
    }
    if (window.__orosSyncApi) window.__orosSyncApi.dirty();
  }

  function loadPrefs() {
    var p = null;
    try { p = JSON.parse(localStorage.getItem(PREFS_KEY) || "null"); } catch (e) {}
    p = (p && typeof p === "object") ? p : {};
    prefs = {
      mix: p.mix ? normMix(p.mix) : normMix(PRESETS.rainnight),
      vol: clampInt(p.vol, 0, 100, 70),
      mute: p.mute === 1 ? 1 : 0,
      timer: okTimer(p.timer),
      tone: normTone(p.tone),
      br: BREATHS[p.br] ? p.br : "box",
      brCue: p.brCue === 1 ? 1 : 0,
      rec: p.rec === 1 ? 1 : 0,                // M2: real recordings where there are some
      // favourites and the view stay on this device (an older orOS
      // would drop new fields from the synced mixes)
      fav: Array.isArray(p.fav) ? CHANNELS.filter(function (id) { return p.fav.indexOf(id) >= 0; }) : [],
      show: ["all", "fav", "on"].indexOf(p.show) >= 0 ? p.show : "all"
    };
  }

  var prefsTimer = null;
  function savePrefs() {
    clearTimeout(prefsTimer);
    prefsTimer = setTimeout(savePrefsNow, 300);
  }
  function savePrefsNow() {
    clearTimeout(prefsTimer); prefsTimer = null;
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) {}
  }

  // ---------- 5. Engine (mixer/engine.js, in the shell window) ----------
  // The sound lives in the shell window, so it keeps playing after this
  // app closes; the taskbar chip drives the same engine. This app only
  // sends it the mix and reads its state back (plain JSON both ways).
  var eng = null, playing = false, endAt = 0, unsub = null, uiTimer = null;

  function engineWin() {
    try { return (window.parent && window.parent !== window) ? window.parent : window; }
    catch (e) { return window; }
  }
  function loadEngine(done) {
    var w = engineWin();
    try {
      if (w.__orosMixerHost) { done(w.__orosMixerHost); return; }
      var tag = w.document.querySelector("script[data-oros-mixer]");
      var s = tag || w.document.createElement("script");
      s.addEventListener("load", function () { done(w.__orosMixerHost || null); });
      s.addEventListener("error", function () { done(null); });
      if (!tag) {
        s.setAttribute("data-oros-mixer", "1");
        s.src = new URL("engine.js" + (SCRIPT_V ? "?v=" + SCRIPT_V : ""), location.href).href;
        w.document.head.appendChild(s);
      }
    } catch (e) { done(null); }
  }

  function copy(x) { return JSON.parse(JSON.stringify(x)); }
  function pull() {
    var st = null;
    try { st = eng ? eng.state() : null; } catch (e) { st = null; }
    playing = !!(st && st.playing);
    endAt = st ? st.endAt : 0;
    clearInterval(uiTimer);
    uiTimer = playing && endAt ? setInterval(renderTimerLeft, 1000) : null;
    return st;
  }
  // The engine changed from elsewhere (taskbar chip, media keys, the
  // timer): take its volume, mute and timer into this device's prefs.
  function onEngine(ev) {
    var st = pull();
    if (st) {
      if (st.vol !== prefs.vol || st.mute !== prefs.mute || st.timer !== prefs.timer) {
        prefs.vol = st.vol; prefs.mute = st.mute; prefs.timer = st.timer;
        savePrefs();
      }
    }
    if (ev === "timer") showToast(t("toast.timerEnd"));
    if (ev === "rec") { renderRec(); return; }
    if (ev !== "tick") renderTransport();
  }
  function payload() {
    return copy({ mix: prefs.mix, vol: prefs.vol, mute: prefs.mute, timer: prefs.timer, label: mixLabel(), tone: prefs.tone, rec: !!prefs.rec });
  }

  function play() {
    if (!anyOn(prefs.mix) && !toneOn(prefs.tone)) { showToast(t("toast.needOne")); return; }
    var r = "noaudio";
    try { if (eng) r = eng.play(payload()); } catch (e) { r = "noaudio"; }
    if (r === "none") { showToast(t("toast.needOne")); return; }
    if (r !== "ok") { showToast(t("toast.noAudio")); return; }
    pull();
    renderTransport();
    live2(t("live.playing"));
  }

  function pause(reason) {
    if (!playing || !eng) return;
    try { eng.pause(reason || ""); } catch (e) {}
    pull();
    renderTransport();
    if (reason !== "timer") live2(t("live.paused"));
  }

  function togglePlay() { if (playing) pause(); else play(); }

  // The mix (and its name) changed here.
  function syncChannels() {
    if (!eng) return;
    try { eng.update({ mix: copy(prefs.mix), label: mixLabel() }); } catch (e) {}
    pull();
  }
  // Volume or mute changed here.
  function applyMaster() {
    if (!eng) return;
    try { eng.update({ vol: prefs.vol, mute: prefs.mute }); } catch (e) {}
  }

  // Self-test for the harness: renders one channel offline.
  window.__orosMixerSelfTest = function (id, seconds, nc) {
    return eng && eng.selfTest ? eng.selfTest(id, seconds, nc) : Promise.resolve(null);
  };

  // ---------- 6. UI ----------
  var ICONS = {
    rain:     '<path d="M7 15a4 4 0 0 1 .5-8A5.5 5.5 0 0 1 18 8a3.5 3.5 0 0 1 0 7z"/><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"/>',
    thunder:  '<path d="M7 14a4 4 0 0 1 .5-8A5.5 5.5 0 0 1 18 7a3.5 3.5 0 0 1 0 7"/><path d="M13 12l-3 5h4l-3 5"/>',
    wind:     '<path d="M3 8h11a3 3 0 1 0-3-3"/><path d="M3 12h16a3 3 0 1 1-3 3"/><path d="M3 16h7"/>',
    waves:    '<path d="M2 9c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2"/><path d="M2 14c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2"/><path d="M2 19c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2"/>',
    stream:   '<path d="M6 3c0 4 6 5 6 9s-6 5-6 9"/><path d="M14 3c0 4 6 5 6 9s-6 5-6 9"/>',
    fire:     '<path d="M12 22c4 0 7-2.7 7-6.5 0-3.5-2.5-5.5-4-8-.6 2-1.6 3-3 3.5.5-3-1-6-4-8 0 4-4 6.5-4 12.5C4 19.3 8 22 12 22z"/><path d="M12 22c-1.7 0-3-1.2-3-3 0-2 2-3 2.5-5 1 1.5 3.5 2.5 3.5 5 0 1.8-1.3 3-3 3z"/>',
    cafe:     '<path d="M4 9h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6z"/><path d="M17 11h1.5a2.5 2.5 0 0 1 0 5H17"/><path d="M8 2.5c0 1.5 1 1.5 1 3M12 2.5c0 1.5 1 1.5 1 3"/>',
    crickets: '<path d="M12 19c-4 0-7-3-7-6s2.5-5 7-5 7 2 7 5-3 6-7 6z"/><path d="M9 8L6 3M15 8l3-5M5 13H2M22 13h-3M6 17l-3 3M18 17l3 3"/>',
    birds:    '<path d="M2 12c3-3 6-3 8 0 2-3 5-3 8 0"/><path d="M8 18c2-2 4-2 5 0 1-2 3-2 5 0"/><path d="M12 6c1.5-1.5 3-1.5 4 0 1-1.5 2.5-1.5 4 0"/>',
    noise:    '<path d="M2 12h2l1.5-5 2 10 2-12 2 14 2-10 2 7 1.5-4H22"/>',
    train:    '<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 10h14M9 14h.01M15 14h.01M8 21l2-4M16 21l-2-4"/>',
    keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    clock:    '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    heavyrain: '<path d="M7 13a4 4 0 0 1 .5-8A5.5 5.5 0 0 1 18 6a3.5 3.5 0 0 1 0 7z"/><path d="M7 16l-1.5 5M11 16l-1.5 5M15 16l-1.5 5M19 16l-1.5 5"/>',
    window:   '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M12 3v18M4 12h16M8 6v2M16 14v2M9 15v1.5"/>',
    tent:     '<path d="M3 20L12 5l9 15z"/><path d="M12 5v15M9.5 20L12 15l2.5 5"/>',
    roof:     '<path d="M2 12L12 4l10 8"/><path d="M5 10v10h14V10"/><path d="M8 15l-.6 2M12 15l-.6 2M16 15l-.6 2"/>',
    river:    '<path d="M3 6c3 0 3 2 6 2s3-2 6-2 3 2 6 2"/><path d="M3 12c3 0 3 2 6 2s3-2 6-2 3 2 6 2"/><path d="M3 18c3 0 3 2 6 2s3-2 6-2 3 2 6 2"/>',
    waterfall: '<path d="M3 4h18"/><path d="M7 4v12M12 4v14M17 4v12"/><path d="M4 20c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 4-1.5"/>',
    underwater: '<circle cx="8" cy="15" r="3"/><circle cx="15" cy="9" r="2"/><circle cx="17" cy="16" r="1.4"/><circle cx="11" cy="5" r="1.2"/>',
    snow:     '<path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7"/><path d="M9 4l3 2 3-2M9 20l3-2 3 2"/>',
    leaves:   '<path d="M5 19c0-8 5-14 15-15-1 10-7 15-15 15z"/><path d="M5 19L14 10"/>',
    cave:     '<path d="M2 20c0-9 4-15 10-15s10 6 10 15z"/><path d="M12 9v3M9 12v1.5M15 11v2"/>',
    cicadas:  '<path d="M12 6c2 0 3 2 3 5v5c0 2-1.3 4-3 4s-3-2-3-4v-5c0-3 1-5 3-5z"/><path d="M9 10L3 14l6 1M15 10l6 4-6 1M10 6L8 3M14 6l2-3"/>',
    owl:      '<path d="M5 9c0-3 3-6 7-6s7 3 7 6v6a7 7 0 0 1-14 0z"/><circle cx="9" cy="10" r="2"/><circle cx="15" cy="10" r="2"/><path d="M11 14l1 1.5 1-1.5M5 3l2 3M19 3l-2 3"/>',
    frogs:    '<path d="M4 15c0-4 3.5-6 8-6s8 2 8 6-3.5 5-8 5-8-1-8-5z"/><circle cx="8" cy="8" r="2"/><circle cx="16" cy="8" r="2"/><path d="M9 16c2 1 4 1 6 0"/>',
    seagulls: '<path d="M2 10c3-3 6-3 9 1 3-4 6-4 9-1"/><path d="M8 17c2-2 3-2 4 0 1-2 2-2 4 0"/>',
    wolves:   '<path d="M5 21l2-7-3-4 3-1 2-6 3 4 4-1-1 4 4 3-4 1-1 7"/><circle cx="18" cy="5" r="2"/>',
    purr:     '<path d="M5 20v-8l-1-7 4 3h8l4-3-1 7v8z"/><path d="M9 13h.01M15 13h.01M11 16h2M2 15h4M18 15h4"/>',
    goatbells: '<path d="M8 4h8M9 4c0 2-3 4-3 9v3h12v-3c0-5-3-7-3-9"/><path d="M5 16h14M12 16v2.5"/><circle cx="12" cy="20" r="1.3"/>',
    traffic:  '<path d="M3 15l2-6a2 2 0 0 1 2-1.5h10a2 2 0 0 1 2 1.5l2 6v3H3z"/><path d="M3 13h18"/><circle cx="7" cy="18" r="1.6"/><circle cx="17" cy="18" r="1.6"/>',
    crowd:    '<circle cx="8" cy="8" r="3"/><circle cx="16.5" cy="9" r="2.5"/><path d="M2 20c0-3.5 2.7-6 6-6s6 2.5 6 6M14 14.5c3.5-1 7 1 7 4.5"/>',
    bells:    '<path d="M12 2v3M7 17c0-6 1-10 5-10s5 4 5 10z"/><path d="M5 17h14"/><circle cx="12" cy="20" r="1.5"/>',
    library:  '<path d="M4 4h4v16H4zM9 4h4v16H9z"/><path d="M14 5l3.5-1 3 15.5-3.5 1z"/>',
    office:   '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/>',
    airplane: '<path d="M10 21l2-1 2 1v-2l-1.5-1.5V13L21 16v-2l-8.5-5V4a1.5 1.5 0 0 0-3 0v5L1 14v2l8.5-3v4.5L8 19z"/>',
    boat:     '<path d="M12 3v13M12 3l7 11h-7M12 6L6 14h6"/><path d="M3 18h18l-2 3H5z"/>',
    car:      '<path d="M4 14l1.5-4.5A2 2 0 0 1 7.4 8h9.2a2 2 0 0 1 1.9 1.5L20 14v4H4z"/><circle cx="8" cy="18" r="1.6"/><circle cx="16" cy="18" r="1.6"/><path d="M2 21h20"/>',
    typewriter: '<rect x="3" y="11" width="18" height="9" rx="2"/><path d="M7 11V4h10v7M7 15h.01M10 15h.01M13 15h.01M16 15h.01M8 18h8"/>',
    pages:    '<path d="M3 5c3-1 6-1 9 1v14c-3-2-6-2-9-1z"/><path d="M12 6c3-2 6-2 9-1v14c-3-1-6-1-9 1"/>',
    fan:      '<circle cx="12" cy="10" r="1.5"/><path d="M12 8.5c0-3 1-5.5 3.5-5.5S17 7 13.4 9.5M13.3 10.8c2.6 1.5 4.3 3.6 3 5.8s-4.6-.4-5-4.3M10.6 10.6C8 12 5.5 12.4 4.3 10.2S6.6 6.6 10.5 8.8"/><path d="M12 11.5V21M8 21h8"/>',
    washer:   '<rect x="4" y="2.5" width="16" height="19" rx="2"/><circle cx="12" cy="13" r="5"/><path d="M7 6h.01M10 6h4M9.5 14c1.5-1.5 3.5 1 5 -.5"/>',
    chimes:   '<path d="M4 3h16M7 3v11M11 3v15M15 3v9M19 3v12"/><circle cx="7" cy="15.5" r="1"/><circle cx="11" cy="19.5" r="1"/><circle cx="15" cy="13.5" r="1"/>',
    bowl:     '<path d="M3 11h18c0 5-4 9-9 9s-9-4-9-9z"/><path d="M8 7c1-2 3-2 4 0s3 2 4 0"/>',
    heartbeat: '<path d="M20.5 8.5c0 5.5-8.5 11-8.5 11S3.5 14 3.5 8.5A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 8.5 2.5z"/><path d="M6 12h3l1.5-3 2 6 1.5-3h4"/>',
    vinyl:    '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="1.3"/>'
  };
  var UI = {
    play:  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4" height="15" rx="1"/><rect x="14" y="4.5" width="4" height="15" rx="1"/></svg>',
    vol:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>',
    mute:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>',
    save:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/></svg>',
    edit:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
    x:     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6L6 18M6 6l12 12"/></svg>'
  };
  function chIcon(id) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + ICONS[id] + "</svg>";
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  // What the current mix is called: a ready mix, a saved one, or yours.
  function mixLabel() {
    if (!anyOn(prefs.mix)) return toneOn(prefs.tone) ? toneLabel() : t("mix.none");
    for (var i = 0; i < PRESET_IDS.length; i++) {
      if (sameMix(PRESETS[PRESET_IDS[i]], prefs.mix)) return t("pr." + PRESET_IDS[i]);
    }
    for (var j = 0; j < data.mixes.length; j++) {
      if (sameMix(data.mixes[j].mix, prefs.mix)) return data.mixes[j].name;
    }
    return t("mix.custom");
  }

  // Search folds case, accents and final sigma, in Greek and English.
  function fold(x) {
    return String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\u03c2/g, "\u03c3");   // final sigma as sigma
  }
  function catOf(id) {
    for (var i = 0; i < CATS.length; i++) if (CATS[i][1].indexOf(id) >= 0) return CATS[i][0];
    return "";
  }
  function words(id) {
    var en = STRINGS.en, gr = STRINGS.el, c = catOf(id);
    return fold([t("ch." + id), en["ch." + id], gr["ch." + id], t("cat." + c), en["cat." + c], gr["cat." + c]].join(" "));
  }

  function makeCard(id) {
    var card = el("div", "ch");
    card.setAttribute("data-ch", id);
    var sw = el("button", "ch-sw");
    sw.type = "button";
    sw.setAttribute("aria-pressed", "false");
    var key = CHANNELS.indexOf(id);
    sw.innerHTML = '<span class="ch-ic">' + chIcon(id) + '</span><span class="ch-name"></span>' +
      (key < 10 ? '<span class="ch-key">' + ((key + 1) % 10) + "</span>" : "");
    sw.querySelector(".ch-name").textContent = t("ch." + id);
    sw.title = t("ch." + id);
    sw.addEventListener("click", function () { toggleChannel(id); });
    var fav = el("button", "ch-fav");
    fav.type = "button";
    fav.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/></svg>';
    fav.addEventListener("click", function () { toggleFav(id); });
    var lvl = el("input", "ch-lvl");
    lvl.type = "range"; lvl.min = "0"; lvl.max = "100"; lvl.step = "1";
    lvl.setAttribute("aria-label", t("level", { ch: t("ch." + id) }));
    lvl.addEventListener("input", function () {
      prefs.mix.ch[id].v = parseInt(lvl.value, 10);
      if (!prefs.mix.ch[id].o && prefs.mix.ch[id].v > 0) prefs.mix.ch[id].o = 1;
      mixChanged();
    });
    card.appendChild(sw);
    card.appendChild(fav);
    card.appendChild(lvl);
    if (id === "noise") {
      var nc = el("button", "nc-btn");
      nc.type = "button";
      nc.addEventListener("click", function () {
        prefs.mix.nc = NOISE_COLORS[(NOISE_COLORS.indexOf(prefs.mix.nc) + 1) % NOISE_COLORS.length];
        mixChanged();
      });
      card.appendChild(nc);
    }
    return card;
  }

  function buildChannels() {
    var host = $("channels");
    host.innerHTML = "";
    CATS.forEach(function (c) {
      var box = el("div", "cat");
      box.setAttribute("data-cat", c[0]);
      box.appendChild(el("h3", "cat-name", t("cat." + c[0])));
      var grid = el("div", "ch-grid");
      c[1].forEach(function (id) { grid.appendChild(makeCard(id)); });
      box.appendChild(grid);
      host.appendChild(box);
    });
    var show = $("show");
    show.innerHTML = "";
    SHOWS.forEach(function (k) {
      var b = el("button", "chip", t("show." + k));
      b.type = "button";
      b.setAttribute("data-show", k);
      b.addEventListener("click", function () { prefs.show = k; savePrefs(); renderChannels(); });
      show.appendChild(b);
    });
    $("find").addEventListener("input", renderChannels);
  }

  var SHOWS = ["all", "fav", "on"];
  function toggleFav(id) {
    var i = prefs.fav.indexOf(id);
    if (i >= 0) prefs.fav.splice(i, 1); else prefs.fav.push(id);
    savePrefs();
    renderChannels();
  }

  // ---------- M2: recordings ----------
  function recState() {
    var r = null;
    try { r = eng && typeof eng.recInfo === "function" ? eng.recInfo() : null; } catch (e) { r = null; }
    return r;
  }
  function renderRec() {
    var box = $("rec-on");
    if (!box) return;
    var r = recState();
    box.disabled = !r;
    box.checked = !!prefs.rec;
    var has = {}, bytes = 0;
    if (r) r.list.forEach(function (x) { has[x.id] = 1; bytes += x.bytes; });
    CHANNELS.forEach(function (id) {
      var card = document.querySelector('.ch[data-ch="' + id + '"]');
      if (!card) return;
      var on = !!(prefs.rec && has[id]);
      card.classList.toggle("rec", on);
      card.querySelector(".ch-sw").title = t("ch." + id) + (on ? " \u00b7 " + t("rec.badge") : "");
    });
    var hint = $("rec-hint");
    hint.hidden = !prefs.rec;
    if (prefs.rec) hint.textContent = r && r.known ? t("rec.hint", { mb: Math.max(1, Math.round(bytes / 1e6)) }) : t("rec.none");
    $("rec-credits").hidden = !(r && r.list.length);
  }
  function setRec(on) {
    prefs.rec = on ? 1 : 0;
    savePrefs();
    try { if (eng && typeof eng.setRec === "function") eng.setRec(!!on); } catch (e) {}
    renderRec();
  }
  function recCredits() {
    var r = recState();
    if (!r || !r.list.length) return;
    var dlg = makeDialog("mx-rec");
    dlg.appendChild(el("div", "dlg-title", t("rec.title")));
    dlg.appendChild(el("p", "dlg-sub", t("rec.text")));
    var ul = el("ul", "rec-list");
    r.list.slice().sort(function (a, b) { return t("ch." + a.id).localeCompare(t("ch." + b.id), LANG); }).forEach(function (x) {
      var li = el("li");
      li.appendChild(el("strong", "", t("ch." + x.id)));
      li.appendChild(el("span", "", " \u00b7 " + x.title + (x.by ? " \u00b7 " + t("rec.by", { by: x.by }) : "") + " \u00b7 " + x.lic + " "));
      var a = el("a", "", t("rec.open"));
      a.href = x.src; a.target = "_blank"; a.rel = "noopener noreferrer";
      li.appendChild(a);
      ul.appendChild(li);
    });
    dlg.appendChild(ul);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("rec.close"), "primary", function () { dlg.close(); }));
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  function renderChannels() {
    var q = fold($("find").value).trim(), shown = 0;
    CHANNELS.forEach(function (id) {
      var card = document.querySelector('.ch[data-ch="' + id + '"]');
      var c = prefs.mix.ch[id], fav = prefs.fav.indexOf(id) >= 0;
      card.classList.toggle("on", c.o === 1);
      card.classList.toggle("live", playing && c.o === 1 && c.v > 0);
      card.classList.toggle("fav", fav);
      card.querySelector(".ch-sw").setAttribute("aria-pressed", c.o ? "true" : "false");
      var fb = card.querySelector(".ch-fav");
      fb.setAttribute("aria-pressed", fav ? "true" : "false");
      fb.setAttribute("aria-label", t(fav ? "fav.del" : "fav.add", { ch: t("ch." + id) }));
      fb.title = fb.getAttribute("aria-label");
      var lvl = card.querySelector(".ch-lvl");
      if (document.activeElement !== lvl) lvl.value = c.v;
      if (id === "noise") {
        var nc = card.querySelector(".nc-btn");
        nc.textContent = t("nc." + prefs.mix.nc);
        nc.setAttribute("aria-label", t("nc.label", { c: t("nc." + prefs.mix.nc) }));
        nc.title = nc.getAttribute("aria-label");
      }
      var vis = (!q || words(id).indexOf(q) >= 0) &&
                (prefs.show === "all" || (prefs.show === "fav" ? fav : c.o === 1));
      card.hidden = !vis;
      if (vis) shown++;
    });
    [].forEach.call(document.querySelectorAll("#channels .cat"), function (box) {
      box.hidden = !box.querySelector(".ch:not([hidden])");
    });
    [].forEach.call(document.querySelectorAll("#show .chip"), function (b) {
      var on = b.getAttribute("data-show") === prefs.show;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var hint = $("ch-empty");
    hint.hidden = shown > 0;
    hint.textContent = q ? t("find.none", { q: $("find").value.trim() })
                         : t(prefs.show === "fav" ? "fav.none" : "on.none");
  }

  function buildPresets() {
    var host = $("presets");
    host.innerHTML = "";
    var rnd = el("button", "chip chip-rnd", t("btn.random"));
    rnd.type = "button";
    rnd.title = t("btn.random") + " (R)";
    rnd.addEventListener("click", playRandom);
    host.appendChild(rnd);
    PRESET_IDS.forEach(function (pid) {
      var b = el("button", "chip", t("pr." + pid));
      b.type = "button";
      b.setAttribute("data-p", pid);
      b.addEventListener("click", function () { applyMix(PRESETS[pid]); });
      host.appendChild(b);
    });
    var day = el("button", "chip", t("pr.day"));
    day.type = "button";
    day.setAttribute("data-p", "day");
    day.title = t("pr.dayTip");
    day.addEventListener("click", startDay);
    host.appendChild(day);
  }

  function renderPresets() {
    [].forEach.call(document.querySelectorAll("#presets .chip"), function (b) {
      var pid = b.getAttribute("data-p");
      if (!pid) return;                       // Random mix: never "on"
      var on = pid === "day" ? dayAuto : (!dayAuto && sameMix(PRESETS[pid], prefs.mix));
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function renderMine() {
    var host = $("mine");
    host.innerHTML = "";
    $("mine-empty").hidden = data.mixes.length > 0;
    data.mixes.slice().sort(function (a, b) { return cmpStr(a.name.toLowerCase(), b.name.toLowerCase()) || cmpStr(a.id, b.id); })
      .forEach(function (x) {
        var row = el("div", "mine-row");
        var b = el("button", "chip mine-chip", x.name);
        b.type = "button";
        var on = sameMix(x.mix, prefs.mix);
        b.classList.toggle("on", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.addEventListener("click", function () { applyMix(x.mix); });
        var ren = el("button", "mini");
        ren.type = "button";
        ren.innerHTML = UI.edit;
        ren.setAttribute("aria-label", t("mine.rename", { name: x.name }));
        ren.title = ren.getAttribute("aria-label");
        ren.addEventListener("click", function () { nameDialog(x); });
        var del = el("button", "mini danger");
        del.type = "button";
        del.innerHTML = UI.x;
        del.setAttribute("aria-label", t("mine.del", { name: x.name }));
        del.title = del.getAttribute("aria-label");
        del.addEventListener("click", function () { deleteMix(x.id); });
        row.appendChild(b); row.appendChild(ren); row.appendChild(del);
        host.appendChild(row);
      });
  }

  function renderTransport() {
    var b = $("play-btn");
    b.innerHTML = playing ? UI.pause : UI.play;
    b.setAttribute("aria-label", t(playing ? "btn.pause" : "btn.play"));
    b.title = b.getAttribute("aria-label");
    b.classList.toggle("on", playing);
    var m = $("mute-btn");
    m.innerHTML = prefs.mute ? UI.mute : UI.vol;
    m.setAttribute("aria-label", t(prefs.mute ? "btn.unmute" : "btn.mute"));
    m.title = m.getAttribute("aria-label");
    m.classList.toggle("on", !!prefs.mute);
    var v = $("vol");
    if (document.activeElement !== v) v.value = prefs.vol;
    fillTimer();
    $("timer").value = String(prefs.timer);
    $("now").textContent = mixLabel();
    renderTimerLeft();
    renderChannels();
  }

  function renderTimerLeft() {
    var n = $("timer-left");
    if (playing && endAt) { n.textContent = fmtClock(endAt - Date.now()); n.hidden = false; }
    else { n.textContent = ""; n.hidden = true; }
  }

  function renderAll() {
    renderTones();
    renderBreathe();
    renderTransport();
    renderPresets();
    renderMine();
  }

  // DAY-1: on while "Through the day" leads; any change of your own
  // (a sound, a slider, another mix) hands the mix back to you.
  var dayAuto = false, dayApplying = false, dayTimer = null;
  function dayTick() {
    if (!dayAuto) return;
    var want = PRESETS[dayBand(new Date().getHours())];
    if (!sameMix(want, prefs.mix)) { dayApplying = true; applyMix(want); dayApplying = false; }
  }
  function startDay() {
    dayAuto = true;
    dayApplying = true; applyMix(PRESETS[dayBand(new Date().getHours())]); dayApplying = false;
    clearInterval(dayTimer);
    dayTimer = setInterval(dayTick, 60000);
    live2(t("day.on"));
  }
  function mixChanged() {
    if (!dayApplying && dayAuto) { dayAuto = false; clearInterval(dayTimer); dayTimer = null; }
    savePrefs();
    syncChannels();
    renderTransport();
    renderPresets();
    renderMine();
  }

  function toggleChannel(id) {
    var c = prefs.mix.ch[id];
    c.o = c.o ? 0 : 1;
    if (c.o && c.v === 0) c.v = 50;
    live2(t(c.o ? "live.on" : "live.off", { ch: t("ch." + id) }));
    mixChanged();
    if (c.o && !playing) play();              // turning a sound on means "let me hear it"
    else if (playing && !anyOn(prefs.mix) && !toneOn(prefs.tone)) pause();
  }

  function applyMix(m) {
    prefs.mix = normMix(JSON.parse(JSON.stringify(m)));
    mixChanged();
    if (!playing) play();
  }

  // Saved mixes
  function nameDialog(existing, suggest) {
    if (!existing && data.mixes.length >= MAX_MIXES) { showToast(t("toast.maxMixes", { n: MAX_MIXES })); return; }
    if (!existing && !anyOn(prefs.mix)) { showToast(t("toast.needOne")); return; }
    var dlg = makeDialog("mx-name");
    dlg.appendChild(el("div", "dlg-title", t(existing ? "dlg.renameTitle" : "dlg.saveTitle")));
    var form = el("form");
    form.method = "dialog";
    var lab = el("label", "dlg-lbl", t("dlg.name"));
    lab.setAttribute("for", "mx-name-in");
    var inp = el("input");
    inp.id = "mx-name-in";
    inp.maxLength = NAME_LEN;
    inp.value = existing ? existing.name : (suggest || (mixLabel() === t("mix.custom") ? "" : mixLabel()));
    inp.autocomplete = "off";
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("dlg.cancel"), "", function () { dlg.close(); }));
    var ok = button(t("dlg.save"), "primary", null);
    ok.type = "submit";
    acts.appendChild(ok);
    form.appendChild(lab); form.appendChild(inp); form.appendChild(acts);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var name = normName(inp.value);
      if (!name) { showToast(t("toast.needName")); inp.focus(); return; }
      if (existing) {
        var x = null;
        data.mixes.forEach(function (y) { if (y.id === existing.id) x = y; });
        if (x) { x.name = name; x.m = Math.max(Date.now(), x.m + 1); }
      } else {
        data.mixes.push({ id: newId(), m: Date.now(), name: name, mix: normMix(prefs.mix) });
        showToast(t("toast.saved"));
      }
      data = mergeMixer(data, data);
      saveNow();
      dlg.close();
      renderAll();
    });
    dlg.appendChild(form);
    document.body.appendChild(dlg);
    dlg.showModal();
    inp.focus();
    inp.select();
  }

  function deleteMix(id) {
    var x = null;
    data.mixes.forEach(function (y) { if (y.id === id) x = y; });
    if (!x) return;
    var snapshot = JSON.parse(JSON.stringify(x));
    data.tombs[id] = Math.max(Date.now(), x.m);
    data = mergeMixer(data, data);
    saveNow();
    renderAll();
    undoToast(t("toast.deleted"), function () {
      // R17: a fresh mtime beats the tombstone
      snapshot.m = Math.max(Date.now(), (data.tombs[snapshot.id] || 0) + 1);
      data.mixes.push(snapshot);
      data = mergeMixer(data, data);
      saveNow();
      renderAll();
    });
  }

  // ---------- 6b. M3: tones, random mix, share link, own timer ----------
  function toneLabel() {
    return t("tone.label", { kind: t("tone." + prefs.tone.mode), beat: String(prefs.tone.beat) });
  }

  function buildTones() {
    var kinds = $("tone-kind");
    kinds.innerHTML = "";
    TONE_MODES.forEach(function (k) {
      var b = el("button", "chip", t("tone." + k));
      b.type = "button";
      b.setAttribute("data-k", k);
      b.addEventListener("click", function () { setTone({ mode: k }); });
      kinds.appendChild(b);
    });
    var bands = $("tone-bands");
    bands.innerHTML = "";
    BANDS.forEach(function (bd) {
      var b = el("button", "chip", t("band." + bd[0]));
      b.type = "button";
      b.setAttribute("data-b", String(bd[1]));
      b.addEventListener("click", function () { setTone({ beat: bd[1], mode: prefs.tone.mode === "off" ? "binaural" : prefs.tone.mode }); });
      bands.appendChild(b);
    });
    $("tone-beat").addEventListener("change", function () { setTone({ beat: parseFloat($("tone-beat").value) }); });
    $("tone-car").addEventListener("change", function () { setTone({ car: parseInt($("tone-car").value, 10) }); });
    $("tone-v").addEventListener("input", function () { setTone({ v: parseInt($("tone-v").value, 10) }); });
  }

  function setTone(o) {
    var was = toneOn(prefs.tone), x = {};
    Object.keys(prefs.tone).forEach(function (k) { x[k] = o[k] !== undefined && o[k] === o[k] ? o[k] : prefs.tone[k]; });
    prefs.tone = normTone(x);
    savePrefs();
    if (eng) { try { eng.update({ tone: copy(prefs.tone), label: mixLabel() }); } catch (e) {} pull(); }
    if (toneOn(prefs.tone) && !was && !playing) play();
    else if (playing && !anyOn(prefs.mix) && !toneOn(prefs.tone)) pause();
    renderTones();
    renderTransport();
  }

  function renderTones() {
    var x = prefs.tone;
    [].forEach.call(document.querySelectorAll("#tone-kind .chip"), function (b) {
      var on = b.getAttribute("data-k") === x.mode;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    [].forEach.call(document.querySelectorAll("#tone-bands .chip"), function (b) {
      var on = x.mode !== "off" && parseFloat(b.getAttribute("data-b")) === x.beat;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    $("tone-more").hidden = x.mode === "off";
    if (document.activeElement !== $("tone-beat")) $("tone-beat").value = String(x.beat);
    if (document.activeElement !== $("tone-car")) $("tone-car").value = String(x.car);
    if (document.activeElement !== $("tone-v")) $("tone-v").value = String(x.v);
  }

  function playRandom() { applyMix(randomMix()); }

  function shareUrl() {
    var base = "https://useoros.online/mixer/";
    try { if (/^https?:$/.test(location.protocol)) base = new URL("./", location.href).href; } catch (e) {}
    var name = mixLabel();
    if (name === t("mix.custom") || name === t("mix.none")) name = "";
    return base + mixToHash(prefs.mix, name);
  }

  function shareDialog() {
    if (!anyOn(prefs.mix)) { showToast(t("toast.needOne")); return; }
    var url = shareUrl();
    var dlg = makeDialog("mx-share");
    dlg.appendChild(el("div", "dlg-title", t("share.title")));
    dlg.appendChild(el("p", "dlg-sub", t("share.text")));
    var inp = el("input");
    inp.readOnly = true;
    inp.value = url;
    inp.setAttribute("aria-label", t("share.title"));
    dlg.appendChild(inp);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("dlg.cancel"), "", function () { dlg.close(); }));
    if (navigator.share) {
      acts.appendChild(button(t("share.send"), "", function () {
        navigator.share({ title: mixLabel(), url: url }).then(function () { dlg.close(); }, function () {});
      }));
    }
    acts.appendChild(button(t("share.copy"), "primary", function () {
      var done = function () { showToast(t("toast.copied")); dlg.close(); };
      try {
        navigator.clipboard.writeText(url).then(done, function () { inp.select(); showToast(t("toast.noCopy")); });
      } catch (e) { inp.select(); showToast(t("toast.noCopy")); }
    }));
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
    inp.focus();
    inp.select();
  }

  // A link with #mix=… asks first; it never replaces your mix by itself.
  var shared = null;
  function takeSharedLink() {
    var h = "";
    try { h = location.hash; } catch (e) {}
    if (!/^#mix=/.test(h)) return;
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
    shared = hashToMix(h);
    renderShared(!shared);
  }
  function renderShared(bad) {
    var box = $("shared");
    box.innerHTML = "";
    box.hidden = !shared && !bad;
    if (box.hidden) return;
    if (bad) {
      box.appendChild(el("p", "shared-txt", t("shared.bad")));
      box.appendChild(button(t("shared.close"), "", function () { box.hidden = true; }));
      return;
    }
    var names = CHANNELS.filter(function (id) { return shared.mix.ch[id].o === 1; }).map(function (id) { return t("ch." + id); });
    var txt = el("p", "shared-txt");
    txt.appendChild(el("strong", "", shared.name || t("shared.title")));
    txt.appendChild(document.createTextNode(" · " + names.join(", ")));
    box.appendChild(txt);
    var acts = el("div", "shared-acts");
    acts.appendChild(button(t("shared.close"), "", function () { shared = null; renderShared(false); }));
    acts.appendChild(button(t("shared.save"), "", function () {
      applyMix(shared.mix);
      var keep = shared;
      shared = null; renderShared(false);
      nameDialog(null, keep.name);
    }));
    acts.appendChild(button(t("shared.play"), "primary", function () {
      applyMix(shared.mix);
      shared = null; renderShared(false);
    }));
    box.appendChild(acts);
  }

  function fillTimer() {
    var sel = $("timer"), list = TIMERS.slice();
    if (list.indexOf(prefs.timer) < 0) list.push(prefs.timer);
    list.sort(function (a, b) { return a - b; });
    if (sel.getAttribute("data-list") === list.join(",")) return;
    sel.setAttribute("data-list", list.join(","));
    sel.innerHTML = "";
    list.forEach(function (m) {
      var o = el("option", "", m ? t("timer.min", { n: m }) : t("timer.off"));
      o.value = String(m);
      sel.appendChild(o);
    });
    var other = el("option", "", t("timer.other"));
    other.value = "-1";
    sel.appendChild(other);
  }
  function setTimer(m) {
    prefs.timer = okTimer(m);
    savePrefs();
    try { if (eng) eng.setTimer(prefs.timer); } catch (e) {}
    pull();
    renderTransport();
  }
  function timerDialog() {
    var dlg = makeDialog("mx-timer");
    dlg.appendChild(el("div", "dlg-title", t("timer")));
    var form = el("form");
    form.method = "dialog";
    var lab = el("label", "dlg-lbl", t("timer.ask"));
    lab.setAttribute("for", "mx-timer-in");
    var inp = el("input");
    inp.id = "mx-timer-in";
    inp.type = "number"; inp.min = "1"; inp.max = "720"; inp.step = "1";
    inp.value = String(prefs.timer || 45);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("dlg.cancel"), "", function () { dlg.close(); }));
    var ok = button(t("timer.set"), "primary", null);
    ok.type = "submit";
    acts.appendChild(ok);
    form.appendChild(lab); form.appendChild(inp); form.appendChild(acts);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var m = parseInt(inp.value, 10);
      if (!(m >= 1 && m <= 720)) { inp.focus(); return; }
      setTimer(m);
      dlg.close();
    });
    dlg.addEventListener("close", function () { renderTransport(); });
    dlg.appendChild(form);
    document.body.appendChild(dlg);
    dlg.showModal();
    inp.focus();
    inp.select();
  }

  // ---------- 6c. M4: breathing ----------
  var br = { id: "box", t0: 0, timer: null, last: -1 };
  function buildBreathe() {
    var host = $("br-pat");
    host.innerHTML = "";
    BREATH_IDS.forEach(function (id) {
      var b = el("button", "chip", t("br." + id));
      b.type = "button";
      b.setAttribute("data-b", id);
      b.addEventListener("click", function () { prefs.br = id; savePrefs(); if (br.t0) breatheStart(); else renderBreathe(); });
      host.appendChild(b);
    });
    $("br-go").addEventListener("click", function () { if (br.t0) breatheStop(); else breatheStart(); });
    $("br-cue").addEventListener("change", function () { prefs.brCue = $("br-cue").checked ? 1 : 0; savePrefs(); });
    $("rec-on").addEventListener("change", function () { setRec($("rec-on").checked); });
    $("rec-credits").addEventListener("click", recCredits);
    $("br-cue-l").textContent = t("br.cue");
    $("br-hint").textContent = t("br.hint");
  }
  function breatheStart() {
    br.id = BREATHS[prefs.br] ? prefs.br : "box";
    br.t0 = Date.now();
    br.last = -1;
    clearInterval(br.timer);
    br.timer = setInterval(breatheTick, 200);
    breatheTick();
  }
  function breatheStop() {
    br.t0 = 0;
    clearInterval(br.timer);
    br.timer = null;
    renderBreathe();
  }
  function breatheTick() {
    if (!br.t0) return;
    var at = breathAt(br.id, Date.now() - br.t0), step = at.n * 10 + at.i;
    if (step !== br.last) {
      br.last = step;
      if (prefs.brCue && eng && typeof eng.cue === "function") { try { eng.cue(at.phase, 45); } catch (e) {} }
      live2(t("br." + at.phase));
    }
    renderBreathe(at);
  }
  function renderBreathe(at) {
    [].forEach.call(document.querySelectorAll("#br-pat .chip"), function (b) {
      var on = b.getAttribute("data-b") === (prefs.br || "box");
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var go = $("br-go"), ring = $("br-ring");
    go.textContent = t(br.t0 ? "br.stop" : "br.start");
    go.classList.toggle("on", !!br.t0);
    $("br-cue").checked = !!prefs.brCue;
    if (!br.t0 || !at) {
      $("br-word").textContent = "";
      $("br-count").textContent = "";
      ring.style.transform = "";
      ring.className = "br-ring";
      return;
    }
    $("br-word").textContent = t("br." + at.phase);
    $("br-count").textContent = String(at.left) + (at.n ? " · " + t("br.rounds", { n: at.n }) : "");
    var k = at.into / at.len, sc;
    if (at.phase === "in") sc = 0.55 + 0.45 * k;
    else if (at.phase === "out") sc = 1 - 0.45 * k;
    else { var prev = (BREATHS[br.id][(at.i + BREATHS[br.id].length - 1) % BREATHS[br.id].length] || [])[0]; sc = prev === "in" ? 1 : 0.55; }
    ring.className = "br-ring " + at.phase;
    var still = false;
    try { still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}
    ring.style.transform = still ? "" : "scale(" + sc.toFixed(3) + ")";
  }

  // ---------- 6d. M4: opened at a target (search, Assistant, orOS Gate) ----------
  // { p: <ready mix id> } | { s: <saved mix id> } | { ch: <sound id> }:
  // that mix (or that sound alone) on the desk, playing.
  function openTarget(tg) {
    if (!tg || typeof tg !== "object") return;
    var m = null;
    if (typeof tg.p === "string" && PRESETS[tg.p]) m = PRESETS[tg.p];
    else if (typeof tg.s === "string") data.mixes.forEach(function (x) { if (x.id === tg.s) m = x.mix; });
    else if (typeof tg.ch === "string" && CHANNELS.indexOf(tg.ch) >= 0) { var lv = {}; lv[tg.ch] = 60; m = mixOf(lv); }
    if (m) applyMix(m);
  }
  window.__orosOpenAt = openTarget;

  // ---------- 7. Dialogs + toasts ----------
  function button(label, cls, fn) {
    var b = el("button", "dlg-btn" + (cls ? " " + cls : ""), label);
    b.type = "button";
    if (fn) b.addEventListener("click", fn);
    return b;
  }
  function makeDialog(id) {
    var stale = document.getElementById(id);
    if (stale) stale.remove();
    var dlg = document.createElement("dialog");
    dlg.id = id;
    dlg.className = "mm-dlg";
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener("close", function () {
      parkToast();
      setTimeout(function () { dlg.remove(); }, 0);
    });
    return dlg;
  }

  function showToast(text) {
    try {
      var n = (window.parent && window.parent !== window && window.parent.orosNotifs) || null;
      if (n && typeof n.transient === "function" &&
          n.transient({ ns: "mixer", title: String(text) })) return;
    } catch (e) {}
    localToast(text, null);
  }
  // Undo toasts stay local (the closure never leaves the frame), 8 s.
  function undoToast(text, onUndo) { localToast(text, onUndo); }

  var toastTimer = null;
  function localToast(text, onUndo) {
    var box = $("toast");
    if (!box) return;
    hostToast();
    box.innerHTML = "";
    box.classList.remove("show");
    box.appendChild(el("span", "", text));
    if (onUndo) {
      var b = el("button", "", t("toast.undo"));
      b.type = "button";
      b.addEventListener("click", function () {
        box.classList.remove("show");
        clearTimeout(toastTimer);
        onUndo();
      });
      box.appendChild(b);
    }
    void box.offsetWidth;
    box.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.classList.remove("show"); }, onUndo ? 8000 : 4000);
  }
  function hostToast() {
    var box = $("toast"), d = document.querySelector("dialog[open]");
    if (box && d && box.parentNode !== d) d.appendChild(box);
  }
  function parkToast() {
    var box = $("toast");
    if (box && box.parentNode !== document.body) document.body.appendChild(box);
  }

  function live2(msg) {
    var n = $("live");
    if (!n) return;
    n.textContent = "";
    setTimeout(function () { n.textContent = msg; }, 30);
  }

  // ---------- 8. Keyboard ----------
  function wireKeyboard() {
    // Contract Β: forward Ctrl+Alt+Shift shortcuts to the shell (capture)
    document.addEventListener("keydown", function (e) {
      if (!(e.ctrlKey || e.metaKey) || !e.altKey || !e.shiftKey) return;
      var p = null;
      try { p = window.parent; } catch (err) { return; }
      if (!(p && p !== window && p.orosShortcuts &&
            typeof p.orosShortcuts.handle === "function")) return;
      if (p.orosShortcuts.handle(e)) e.stopPropagation();
    }, true);
    // Space play/pause, M mute, 1–0 channels (not while typing, not in a dialog)
    document.addEventListener("keydown", function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      var tg = e.target, tag = tg && tg.tagName;
      if ((tag === "INPUT" && tg.type !== "range") || tag === "TEXTAREA" || tag === "SELECT") return;
      if (document.querySelector("dialog[open]")) return;
      if (e.key === " " || e.code === "Space") {
        if (tag === "BUTTON") return;          // Space presses the focused button
        e.preventDefault(); togglePlay(); return;
      }
      if (e.key === "m" || e.key === "M") { e.preventDefault(); toggleMute(); return; }
      if (e.key === "r" || e.key === "R") { e.preventDefault(); playRandom(); return; }
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        toggleChannel(CHANNELS[(parseInt(e.key, 10) + 9) % 10]);
      }
    });
  }

  function toggleMute() {
    prefs.mute = prefs.mute ? 0 : 1;
    savePrefs();
    applyMaster(0.08);
    renderTransport();
  }

  // ---------- 9. Sync slice + palette ----------
  var PAL_VARS = ["--bg", "--bg-desktop", "--bar-bg", "--text", "--text-dim",
                  "--accent", "--accent-hover", "--accent-soft", "--accent-ink",
                  "--panel-bg", "--border", "--shadow", "--danger"];

  function inheritPalette() {
    try {
      var pRoot = window.parent.document.documentElement;
      document.documentElement.setAttribute("data-theme",
        pRoot.getAttribute("data-theme") || "dark");
      var cs = window.parent.getComputedStyle(pRoot);
      PAL_VARS.forEach(function (v) {
        var val = cs.getPropertyValue(v).trim();
        if (val) document.documentElement.style.setProperty(v, val);
      });
    } catch (e) { /* standalone */ }
  }

  function watchPalette() {
    try {
      new MutationObserver(inheritPalette).observe(
        window.parent.document.documentElement,
        { attributes: true, attributeFilter: ["data-skin", "data-theme"] }
      );
    } catch (e) { /* standalone */ }
  }

  function syncApi() {
    try { return (window.parent && window.parent.orosSync) || window.orosSync || null; }
    catch (e) { return window.orosSync || null; }
  }

  function registerSync() {
    // LOCAL FIRST: load() has already run (boot order).
    var api = syncApi();
    window.__orosSyncApi = {
      _suppress: false,
      dirty: function () {
        if (this._suppress) return;
        if (api && typeof api.markDirty === "function") api.markDirty();
      }
    };
    if (!api || typeof api.registerSlice !== "function") return;
    api.registerSlice("mixer", sliceGet, sliceSet, STORAGE_KEY, mergeMixer);
  }

  function sliceGet() {
    return mergeMixer(data, data);   // canonical copy (R26)
  }

  function sliceSet(incoming) {
    if (!incoming || typeof incoming !== "object" || !Array.isArray(incoming.mixes)) return;
    var before = JSON.stringify(data.mixes);
    window.__orosSyncApi._suppress = true;   // R6: a pull never marks dirty
    try {
      data = mergeMixer(incoming, incoming);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
    } finally {
      window.__orosSyncApi._suppress = false;
    }
    if (JSON.stringify(data.mixes) !== before) {   // no toast on merge (sync feedback = taskbar dot)
      renderMine();
      $("now").textContent = mixLabel();
    }
  }

  // ---------- 10. Wiring & boot ----------
  function applyI18n() {
    [].forEach.call(document.querySelectorAll("[data-i18n]"), function (n) {
      n.textContent = t(n.getAttribute("data-i18n"));
    });
    $("vol").setAttribute("aria-label", t("vol"));
    $("find").setAttribute("aria-label", t("find"));
    $("find").placeholder = t("find");
    $("timer").setAttribute("aria-label", t("timer"));
    fillTimer();
    var sv = $("save-btn");
    sv.innerHTML = UI.save + "<span>" + t("btn.save") + "</span>";
    var sh = $("share-btn");
    sh.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>';
    sh.appendChild(el("span", "", t("btn.share")));
    sh.title = t("btn.share");
    sv.title = t("btn.save");
    $("tone-hint").textContent = t("tone.hint");
    $("tone-beat-l").textContent = t("tone.beat");
    $("tone-car-l").textContent = t("tone.car");
    $("tone-v").setAttribute("aria-label", t("tone.level"));
    $("tone-kind").setAttribute("aria-label", t("tone.kind"));
    $("tone-bands").setAttribute("aria-label", t("tone.band"));
  }

  function wire() {
    $("play-btn").addEventListener("click", togglePlay);
    $("mute-btn").addEventListener("click", toggleMute);
    $("vol").addEventListener("input", function () {
      prefs.vol = parseInt($("vol").value, 10);
      if (prefs.mute && prefs.vol > 0) prefs.mute = 0;
      savePrefs();
      applyMaster(0.08);
      renderTransport();
    });
    $("timer").addEventListener("change", function () {
      var m = parseInt($("timer").value, 10) || 0;
      if (m < 0) { timerDialog(); return; }
      setTimer(m);
    });
    $("save-btn").addEventListener("click", function () { nameDialog(null); });
    $("share-btn").addEventListener("click", shareDialog);
    window.addEventListener("hashchange", takeSharedLink);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") savePrefsNow();
    });
    // closing the app leaves the sound playing (the engine lives in
    // the shell); only this frame's listener goes
    window.addEventListener("pagehide", function () {
      savePrefsNow();
      if (unsub) { try { unsub(); } catch (e) {} unsub = null; }
    });
    wireKeyboard();
  }

  function boot() {
    load();
    loadPrefs();
    applyI18n();
    buildChannels();
    buildPresets();
    buildTones();
    buildBreathe();
    wire();
    registerSync();
    inheritPalette();
    watchPalette();
    renderAll();
    takeSharedLink();
    loadEngine(function (h) {
      eng = h;
      if (!eng) return;
      try { unsub = eng.subscribe(onEngine); } catch (e) {}
      // already playing (or paused from the taskbar): show that sound
      var st = pull();
      if (st && st.active) {
        prefs.mix = normMix(st.mix);
        prefs.vol = st.vol; prefs.mute = st.mute; prefs.timer = st.timer;
        if (st.tone) prefs.tone = normTone(st.tone);
        savePrefs();
      }
      try { if (typeof eng.setRec === "function" && prefs.rec) eng.setRec(true); } catch (e) {}
      renderAll();
      renderRec();
      try {
        if (window.parent && window.parent !== window && typeof window.parent.__orosTakeTarget === "function") {
          var pending = window.parent.__orosTakeTarget("mixer");
          if (pending) openTarget(pending);
        }
      } catch (e) {}
    });
  }

  boot();
})();
