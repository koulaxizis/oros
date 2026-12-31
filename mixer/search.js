// ============================================================
// orOS Sound Mixer — universal search provider (v1.0.0, M4)
// Declared in apps.json as "search": "search.js"; the shell loads it
// on the first menu search, never at boot. READ-ONLY: it reads
// oros-mixer-data and never writes. Hits: the ready mixes, your saved
// mixes (a tombstone hides one) and every sound. Opens through
// __orosOpenAt("mixer", { p } | { s } | { ch }), which plays it; the
// Assistant and orOS Gate play them with do_action play.
// Self-contained: the names are the app's own (tests check they match).
// ============================================================
(function (root) {
  "use strict";
  var KEY = "oros-mixer-data";
  var ID_RE = /^[a-z0-9]{6,40}$/;
  var NAMES = {
    en: {
      p: { rainnight: "Rainy night", cafe: "Café", forest: "Forest", seaside: "Seaside", storm: "Storm", focus: "Focus",
           summer: "Greek summer", village: "Mountain village", cabin: "Snowed-in cabin", study: "Study", flight: "Night flight" },
      ch: { rain: "Rain", thunder: "Thunder", wind: "Wind", waves: "Waves", stream: "Stream", fire: "Fireplace", cafe: "Café",
            crickets: "Crickets", birds: "Birds", noise: "Noise", train: "Train", keyboard: "Keyboard", clock: "Clock",
            heavyrain: "Heavy rain", window: "Rain on a window", tent: "Rain on a tent", roof: "Rain on a tin roof",
            river: "River", waterfall: "Waterfall", underwater: "Under water", snow: "Snow storm", leaves: "Leaves",
            cave: "Cave drips", cicadas: "Cicadas", owl: "Owl", frogs: "Frogs", seagulls: "Seagulls", wolves: "Wolves",
            purr: "Cat purring", goatbells: "Goat bells", traffic: "Traffic", crowd: "Crowd", bells: "Church bells",
            library: "Library", office: "Office", airplane: "Airplane", boat: "Sailing boat", car: "Night drive",
            typewriter: "Typewriter", pages: "Turning pages", fan: "Fan", washer: "Washing machine", chimes: "Wind chimes",
            bowl: "Singing bowl", heartbeat: "Heartbeat", vinyl: "Vinyl crackle" },
      mix: "Ready mix", mine: "My mix", sound: "Sound"
    },
    el: {
      p: { rainnight: "Βροχερή νύχτα", cafe: "Καφέ", forest: "Δάσος", seaside: "Παραλία", storm: "Καταιγίδα", focus: "Συγκέντρωση",
           summer: "Ελληνικό καλοκαίρι", village: "Ορεινό χωριό", cabin: "Χιονισμένη καλύβα", study: "Διάβασμα", flight: "Νυχτερινή πτήση" },
      ch: { rain: "Βροχή", thunder: "Βροντές", wind: "Άνεμος", waves: "Κύματα", stream: "Ρυάκι", fire: "Τζάκι", cafe: "Καφέ",
            crickets: "Τριζόνια", birds: "Πουλιά", noise: "Θόρυβος", train: "Τρένο", keyboard: "Πληκτρολόγιο", clock: "Ρολόι",
            heavyrain: "Δυνατή βροχή", window: "Βροχή στο τζάμι", tent: "Βροχή στη σκηνή", roof: "Βροχή σε τσίγκο",
            river: "Ποτάμι", waterfall: "Καταρράκτης", underwater: "Κάτω από το νερό", snow: "Χιονοθύελλα", leaves: "Φύλλα",
            cave: "Σταγόνες σε σπηλιά", cicadas: "Τζιτζίκια", owl: "Κουκουβάγια", frogs: "Βάτραχοι", seagulls: "Γλάροι", wolves: "Λύκοι",
            purr: "Γάτα που γουργουρίζει", goatbells: "Κουδούνια κατσικιών", traffic: "Κίνηση", crowd: "Κόσμος", bells: "Καμπάνες",
            library: "Βιβλιοθήκη", office: "Γραφείο", airplane: "Αεροπλάνο", boat: "Ιστιοφόρο", car: "Νυχτερινή διαδρομή",
            typewriter: "Γραφομηχανή", pages: "Σελίδες που γυρίζουν", fan: "Ανεμιστήρας", washer: "Πλυντήριο", chimes: "Ανεμοσήμαντρα",
            bowl: "Μπολ που τραγουδά", heartbeat: "Καρδιά", vinyl: "Βινύλιο" },
      mix: "Έτοιμος συνδυασμός", mine: "Δικός μου συνδυασμός", sound: "Ήχος"
    }
  };
  function one(s) { return typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim() : ""; }

  var PROVIDER = {
    id: "mixer",
    keys: [KEY],
    NAMES: NAMES,
    // ctx = { q, words, fold, lang, limit, readJSON(key) }
    search: function (ctx) {
      var L = NAMES[ctx.lang === "el" ? "el" : "en"], O = NAMES[ctx.lang === "el" ? "en" : "el"], out = [];
      Object.keys(L.p).forEach(function (id) {
        out.push({ id: "p-" + id, title: L.p[id], text: L.mix + " · " + O.p[id], target: { p: id } });
      });
      var d = ctx.readJSON(KEY);
      if (d && Array.isArray(d.mixes)) {
        var tombs = d.tombs && typeof d.tombs === "object" ? d.tombs : {}, seen = {};
        d.mixes.forEach(function (x) {
          if (!x || typeof x.id !== "string" || !ID_RE.test(x.id) || seen[x.id] || typeof x.m !== "number" || tombs[x.id] >= x.m) return;
          var name = one(x.name).slice(0, 80);
          if (!name) return;
          seen[x.id] = 1;
          out.push({ id: "s-" + x.id, title: name, text: L.mine, when: x.m, target: { s: x.id } });
        });
      }
      Object.keys(L.ch).forEach(function (id) {
        out.push({ id: "c-" + id, title: L.ch[id], text: L.sound + " · " + O.ch[id], target: { ch: id } });
      });
      return out;
    }
  };

  if (typeof module !== "undefined" && module.exports) module.exports = PROVIDER;
  if (root && root.document) {
    var list = root.orosSearchProviders = root.orosSearchProviders || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === PROVIDER.id) return;
    list.push(PROVIDER);
  }
})(typeof window !== "undefined" ? window : globalThis);
