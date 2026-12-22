// ============================================================
// orOS Maps — transit.js (public transport, maps wave 7, v1.0.0).
// OsmAnd / Transitous style.
//
//   - "Public transport" sheet: from / to (my location, a point
//     picked on the map, or the route planner's points), leave now /
//     depart at / arrive by, connections with lines, transfers,
//     walking and live delays; earlier / later.
//   - A connection opens step by step and is drawn on the map in
//     the lines' colours (walking dotted). Share it as text, save it
//     to My tracks.
//   - Departures board for a stop (live times where the operator
//     publishes them), refreshed every minute while it is open.
//   - Stops on the map (zoom 15+) and live vehicles: where each
//     train, metro or bus is now, from its timetable and live data.
//
// Data: Transitous (transitous.org), free and community-run, over
// open timetables and OpenStreetMap; the sources are credited under
// the results. Nothing is sent but the two points and the time.
//
// Device-local preferences (not synced): oros-maps-transit
//   { stops: 0|1, live: 0|1 }
// Test hook: window.__orosMapsTransit { open, close, plan, stop, state }
// ============================================================
(function () {
  "use strict";
  var X = window.OrosMapsTransit;
  var H = window.__orosMapsHost;
  if (!X || !H || !H.map || !window.L) return;
  var map = H.map;
  var LANG = window.orosI18n ? window.orosI18n.lang() : (H.lang === "el" ? "el" : "en");
  // One place to repoint the API (e.g. through the orOS relay).
  var BASE = X.BASE;
  var PREFS_KEY = "oros-maps-transit";
  var STOPS_ZOOM = 15, LIVE_ZOOM = 9, LIVE_MS = 30000, BOARD_MS = 60000;

  var STR = {
    en: {
      "trn.btn": "Public transport",
      "trn.title": "Public transport",
      "trn.from": "From", "trn.to": "To",
      "trn.me": "My location", "trn.pick": "Pick on map", "trn.picking": "Tap the map…",
      "trn.plan.pts": "Use the route's points",
      "trn.swap": "Swap",
      "trn.unset": "Not chosen",
      "trn.when.now": "Leave now", "trn.when.depart": "Depart at", "trn.when.arrive": "Arrive by",
      "trn.when.label": "When",
      "trn.find": "Find connections",
      "trn.finding": "Looking for connections…",
      "trn.need": "Choose where you start and where you go.",
      "trn.pick.hint": "Tap the map to choose the point.",
      "trn.noloc": "Your location is not available. Pick the start on the map.",
      "trn.none": "No connection found for this time. Try a later time or nearby points.",
      "trn.stale": "The timetables Transitous has for this area are out of date: the stops here show no departures at all. Search again once Transitous refreshes them.",
      "trn.err": "The public transport service did not answer. Try again in a while.",
      "trn.err.net": "Public transport could not be reached from here. Check your connection.",
      "trn.offline": "You are offline. Trip planning needs a connection; stop boards work offline with a city's timetables on this device.",
      "trn.earlier": "Earlier", "trn.later": "Later",
      "trn.min": "min", "trn.h": "h",
      "trn.transfers0": "Direct", "trn.transfers1": "1 change", "trn.transfersN": "{n} changes",
      "trn.walk.only": "On foot",
      "trn.walk": "Walk", "trn.walkm": "Walk {m}", "trn.to.word": "to",
      "trn.live": "live", "trn.late": "+{n} min", "trn.early": "−{n} min", "trn.ontime": "on time",
      "trn.cancelled": "Cancelled",
      "trn.stops.n": "{n} stops", "trn.stops.1": "1 stop",
      "trn.track": "Platform {t}",
      "trn.towards": "towards {h}",
      "trn.arrive": "Arrive",
      "trn.share": "Share", "trn.save": "Save to My tracks",
      "trn.saved": "Saved to My tracks", "trn.save.no": "Could not save the trip",
      "trn.copied": "Trip copied",
      "trn.board": "Departures",
      "trn.board.empty": "No departures in the next hours.",
      "trn.board.refresh": "Refresh",
      "trn.board.updated": "Updated {t}",
      "trn.oasa.title": "Live arrivals (OASA)",
      "trn.oasa.min": "in {n} min", "trn.oasa.now": "now",
      "trn.oasa.none": "No bus is on its way to this stop right now.",
      "trn.oasa.err": "Live arrivals are not available right now.",
      "trn.oasa.bus": "Bus",
      "trn.credit.oasa": "Live arrivals: OASA Telematics",
      "trn.walk.here": "{m} min on foot from you",
      "trn.howfar": "How far is it on foot?",
      "trn.catch.ok": "You'll make it", "trn.catch.run": "Hurry", "trn.catch.miss": "Too late",
      "trn.near.other": "Stops around here (minutes on foot from you)", "trn.near.other0": "Stops around here",
      "trn.near.walk": "{m} min",
      "trn.src.sched": "timetable",
      "trn.src.note": "Times marked live come from the operator now; the others come from the timetable.",
      "trn.step": "Step-free trips", "trn.step.unknown": "Steps not known at some stops",
      "trn.iso.go": "How far can I go?", "trn.iso.min": "Time", "trn.iso.opt": "in {m} min", "trn.iso.clear": "Clear",
      "trn.iso.note": "The shaded area is where you can be in {m} min from \u201cFrom\u201d, with the timetables on this device and walking ({n} stops reached). Live delays are not counted.",
      "trn.iso.nopk": "This needs the timetables on this device: download a city's below.",
      "trn.show.share": "Shared bikes and scooters",
      "trn.share.hint": "From the operators' open data (GBFS), in Athens for now. Zoom in to see them.",
      "trn.share.bike": "Shared bike", "trn.share.scooter": "Shared scooter", "trn.share.km": "{n} km range",
      "trn.share.st": "{s}: {b} bikes, {d} free docks", "trn.share.st.nod": "{s}: {b} bikes",
      "trn.credit.share": "Shared vehicles: {by} (GBFS)",
      "trn.bus.show": "Show this bus on the map",
      "trn.bus.here": "{l}: here {a} ago (OASA)", "trn.bus.none": "OASA does not say where this bus is right now.",
      "trn.go.live": "live: in {m} min", "trn.go.live.now": "live: now",
      "trn.go": "Go", "trn.go.title": "On the way", "trn.go.arr": "arrive {t}",
      "trn.go.walk": "Walk to {s}", "trn.go.walk.end": "Walk to {s}",
      "trn.go.wait": "Wait for {l} → {h}", "trn.go.dep": "leaves in {m} min ({t})", "trn.go.dep.now": "leaves now ({t})",
      "trn.go.board": "It is coming: get ready to board.",
      "trn.go.quests": "Quests at this stop while you wait",
      "trn.go.ride": "{l} → {h}", "trn.go.left1": "1 stop to go", "trn.go.leftN": "{n} stops to go",
      "trn.go.offat": "get off at {s} ({t})",
      "trn.go.near": "Next stop is yours: {s}", "trn.go.off": "Get off now: {s}",
      "trn.go.catch.ok": "You make the {l} at {t}", "trn.go.catch.run": "Hurry for the {l} at {t}", "trn.go.catch.miss": "You will likely miss the {l} at {t}",
      "trn.go.done": "You have arrived.",
      "trn.go.exit": "Best exit: {x}", "trn.go.exit.n": "exit {r}", "trn.go.exit.step": "step-free",
      "trn.go.then": "Then",
      "trn.go.stop": "Stop",
      "trn.go.note": "Keep orOS open: the screen stays on while you go. Alerts come as a vibration and in your device's own voice. Times are from the trip you chose; check the boards on the way.",
      "trn.go.nopos": "No position yet: going by the clock.",
      "trn.pin": "Pin to Today", "trn.unpin": "Remove from Today", "trn.pin.done": "The trip is in Today and its widget.",
      "trn.home": "Home", "trn.work": "Work",
      "trn.place.edit": "Change Home and Work",
      "trn.place.unset": "not set",
      "trn.place.to": "The destination",
      "trn.place.saved": "From saved places…",
      "trn.place.clear": "Remove",
      "trn.place.note": "Home and Work stay on this device only.",
      "trn.place.done": "{p} saved on this device.",
      "trn.place.need": "Set {p} first.",
      "trn.place.pick": "Tap the map where {p} is.",
      "trn.cmp": "Other ways",
      "trn.cmp.foot": "On foot", "trn.cmp.bike": "By bike", "trn.cmp.car": "By car",
      "trn.cmp.pt": "Public transport",
      "trn.cmp.note": "≈ an estimate from the distance. Tap one for its route on the map.",
      "trn.leave.now": "Leave now",
      "trn.leave.in": "Leave in {m} min",
      "trn.leave.at": "Leave at {t}",
      "trn.leave.gone": "Missed, {m} min ago",
      "trn.it.dev": "From the timetable on this device",
      "trn.it.est": "Estimate: the official timetable does not cover this day yet",
      "trn.it.dev.long": "Planned on this device from the official timetable; no live data. Check the boards on the way.",
      "trn.it.est.long": "An estimate planned on this device: the official timetable does not cover this day yet, so it repeats its last week.",
      "trn.pk.title": "Timetables without internet",
      "trn.pk.intro": "Download a city's timetables once and its stop boards work without a connection. They come from the official open data and are updated every night.",
      "trn.pk.get": "Download ({s})",
      "trn.pk.upd": "Update ({s})",
      "trn.pk.del": "Remove",
      "trn.pk.have": "On this device · timetable until {d}",
      "trn.pk.busy": "Downloading…",
      "trn.pk.fail": "The download failed. Try again later.",
      "trn.pk.bad": "The file did not match its checksum and was not kept.",
      "trn.pk.est": "The official timetable ended on {d}; later days repeat its last week and are marked as an estimate.",
      "trn.pk.none": "The list of timetables needs a connection once.",
      "trn.pk.empty": "No timetables are available right now.",
      "trn.pk.nostore": "This browser cannot keep timetables for use without internet.",
      "trn.src.est": "estimate",
      "trn.src.pack": "Times from the timetable on this device ({p}).",
      "trn.offline.pack": "Offline: times from the timetable on this device ({p}).",
      "trn.credit.pack": "Timetable: {by}",
      "trn.lines": "Lines here ({n})",
      "trn.trip.sched": "Times from the timetable. Tap a stop to see it on the map.",
      "trn.trip.est": "Estimated times: the official timetable does not cover this day yet. Tap a stop to see it on the map.",
      "trn.show.stops": "Show stops on the map (zoom in)",
      "trn.show.live": "Show live vehicles",
      "trn.live.hint": "Vehicles move by their timetable and live data where the operator publishes it.",
      "trn.zoom.stops": "Zoom in to see stops.",
      "trn.zoom.live": "Zoom out a little to see vehicles.",
      "trn.credit": "Timetables: Transitous and its open data sources",
      "trn.credit.osm": "Map data © OpenStreetMap contributors",
      "trn.beta": "Coverage depends on open timetables: city buses in Thessaloniki, Hellenic Train, and much of Europe. In Athens, OASA sometimes publishes its timetable late: trust the live OASA arrivals at bus stops first.",
      "trn.ctx.to": "Public transport to here",
      "trn.ctx.board": "Departures nearby",
      "trn.near.none": "No stop found close to this point.",
      "trn.back": "Back", "trn.close": "Close"
    },
    el: {
      "trn.btn": "ΜΜΜ",
      "trn.title": "Μέσα μαζικής μεταφοράς",
      "trn.from": "Από", "trn.to": "Προς",
      "trn.me": "Η θέση μου", "trn.pick": "Επιλογή στον χάρτη", "trn.picking": "Πάτησε στον χάρτη…",
      "trn.plan.pts": "Τα σημεία της διαδρομής",
      "trn.swap": "Αντιστροφή",
      "trn.unset": "Δεν έχει επιλεγεί",
      "trn.when.now": "Αναχώρηση τώρα", "trn.when.depart": "Αναχώρηση στις", "trn.when.arrive": "Άφιξη έως",
      "trn.when.label": "Πότε",
      "trn.find": "Εύρεση δρομολογίων",
      "trn.finding": "Αναζήτηση δρομολογίων…",
      "trn.need": "Διάλεξε από πού ξεκινάς και πού πας.",
      "trn.pick.hint": "Πάτησε στον χάρτη για να διαλέξεις το σημείο.",
      "trn.noloc": "Η θέση σου δεν είναι διαθέσιμη. Διάλεξε την αφετηρία στον χάρτη.",
      "trn.none": "Δεν βρέθηκε δρομολόγιο για αυτή την ώρα. Δοκίμασε αργότερα ή κοντινά σημεία.",
      "trn.stale": "Τα δρομολόγια που έχει το Transitous για αυτή την περιοχή δεν είναι ενημερωμένα: οι στάσεις εδώ δεν δείχνουν καμία αναχώρηση. Ξαναψάξε όταν το Transitous τα ανανεώσει.",
      "trn.err": "Η υπηρεσία ΜΜΜ δεν απάντησε. Δοκίμασε ξανά σε λίγο.",
      "trn.err.net": "Η υπηρεσία ΜΜΜ δεν είναι προσβάσιμη από εδώ. Έλεγξε τη σύνδεσή σου.",
      "trn.offline": "Δεν έχεις σύνδεση. Η αναζήτηση διαδρομών θέλει σύνδεση· οι πίνακες στάσεων δουλεύουν και χωρίς, με τα δρομολόγια μιας πόλης στη συσκευή.",
      "trn.earlier": "Νωρίτερα", "trn.later": "Αργότερα",
      "trn.min": "λεπ.", "trn.h": "ώ.",
      "trn.transfers0": "Απευθείας", "trn.transfers1": "1 μετεπιβίβαση", "trn.transfersN": "{n} μετεπιβιβάσεις",
      "trn.walk.only": "Με τα πόδια",
      "trn.walk": "Περπάτημα", "trn.walkm": "Περπάτημα {m}", "trn.to.word": "έως",
      "trn.live": "ζωντανά", "trn.late": "+{n} λεπ.", "trn.early": "−{n} λεπ.", "trn.ontime": "στην ώρα του",
      "trn.cancelled": "Ακυρώθηκε",
      "trn.stops.n": "{n} στάσεις", "trn.stops.1": "1 στάση",
      "trn.track": "Αποβάθρα {t}",
      "trn.towards": "προς {h}",
      "trn.arrive": "Άφιξη",
      "trn.share": "Κοινοποίηση", "trn.save": "Αποθήκευση στις Διαδρομές μου",
      "trn.saved": "Αποθηκεύτηκε στις Διαδρομές μου", "trn.save.no": "Δεν ήταν δυνατή η αποθήκευση",
      "trn.copied": "Το δρομολόγιο αντιγράφηκε",
      "trn.board": "Αναχωρήσεις",
      "trn.board.empty": "Καμία αναχώρηση τις επόμενες ώρες.",
      "trn.board.refresh": "Ανανέωση",
      "trn.board.updated": "Ενημέρωση {t}",
      "trn.oasa.title": "Αφίξεις τώρα (ΟΑΣΑ)",
      "trn.oasa.min": "σε {n} λεπ.", "trn.oasa.now": "τώρα",
      "trn.oasa.none": "Αυτή τη στιγμή δεν έρχεται λεωφορείο σε αυτή τη στάση.",
      "trn.oasa.err": "Οι ζωντανές αφίξεις δεν είναι διαθέσιμες αυτή τη στιγμή.",
      "trn.oasa.bus": "Λεωφορείο",
      "trn.credit.oasa": "Ζωντανές αφίξεις: ΟΑΣΑ Telematics",
      "trn.walk.here": "{m} λεπ. με τα πόδια από εσένα",
      "trn.howfar": "Πόσο απέχω με τα πόδια;",
      "trn.catch.ok": "Προλαβαίνεις", "trn.catch.run": "Τρέξε", "trn.catch.miss": "Δεν προλαβαίνεις",
      "trn.near.other": "Στάσεις εδώ γύρω (λεπτά με τα πόδια από εσένα)", "trn.near.other0": "Στάσεις εδώ γύρω",
      "trn.near.walk": "{m} λεπ.",
      "trn.src.sched": "πρόγραμμα",
      "trn.src.note": "Οι ώρες με το σήμα «ζωντανά» έρχονται τώρα από τον φορέα· οι άλλες από το πρόγραμμα δρομολογίων.",
      "trn.step": "Διαδρομές χωρίς σκαλιά", "trn.step.unknown": "Δεν είναι γνωστό αν έχουν σκαλιά κάποιες στάσεις",
      "trn.iso.go": "Πόσο μακριά φτάνω;", "trn.iso.min": "Χρόνος", "trn.iso.opt": "σε {m} λεπ.", "trn.iso.clear": "Καθαρισμός",
      "trn.iso.note": "Η σκιασμένη περιοχή είναι όπου μπορείς να βρεθείς σε {m} λεπ. από το «Από», με τα δρομολόγια της συσκευής και περπάτημα ({n} στάσεις). Οι ζωντανές καθυστερήσεις δεν μετράνε.",
      "trn.iso.nopk": "Χρειάζονται τα δρομολόγια στη συσκευή: κατέβασε μιας πόλης παρακάτω.",
      "trn.show.share": "Κοινόχρηστα ποδήλατα και πατίνια",
      "trn.share.hint": "Από τα ανοιχτά δεδομένα των εταιρειών (GBFS), προς το παρόν στην Αθήνα. Κάνε ζουμ για να τα δεις.",
      "trn.share.bike": "Κοινόχρηστο ποδήλατο", "trn.share.scooter": "Κοινόχρηστο πατίνι", "trn.share.km": "αυτονομία {n} km",
      "trn.share.st": "{s}: {b} ποδήλατα, {d} ελεύθερες θέσεις", "trn.share.st.nod": "{s}: {b} ποδήλατα",
      "trn.credit.share": "Κοινόχρηστα οχήματα: {by} (GBFS)",
      "trn.bus.show": "Δείξε αυτό το λεωφορείο στον χάρτη",
      "trn.bus.here": "{l}: εδώ πριν από {a} (ΟΑΣΑ)", "trn.bus.none": "Ο ΟΑΣΑ δεν λέει αυτή τη στιγμή πού είναι αυτό το λεωφορείο.",
      "trn.go.live": "ζωντανά: σε {m} λεπ.", "trn.go.live.now": "ζωντανά: τώρα",
      "trn.go": "Πάμε", "trn.go.title": "Καθ' οδόν", "trn.go.arr": "άφιξη {t}",
      "trn.go.walk": "Περπάτα προς {s}", "trn.go.walk.end": "Περπάτα προς {s}",
      "trn.go.wait": "Περίμενε το {l} → {h}", "trn.go.dep": "φεύγει σε {m} λεπ. ({t})", "trn.go.dep.now": "φεύγει τώρα ({t})",
      "trn.go.board": "Έρχεται: ετοιμάσου να ανέβεις.",
      "trn.go.quests": "Ερωτήσεις της στάσης όσο περιμένεις",
      "trn.go.ride": "{l} → {h}", "trn.go.left1": "1 στάση ακόμα", "trn.go.leftN": "{n} στάσεις ακόμα",
      "trn.go.offat": "κατέβα στη στάση {s} ({t})",
      "trn.go.near": "Η επόμενη στάση είναι η δική σου: {s}", "trn.go.off": "Κατέβα τώρα: {s}",
      "trn.go.catch.ok": "Προλαβαίνεις το {l} των {t}", "trn.go.catch.run": "Βιάσου για το {l} των {t}", "trn.go.catch.miss": "Μάλλον δεν προλαβαίνεις το {l} των {t}",
      "trn.go.done": "Έφτασες.",
      "trn.go.exit": "Καλύτερη έξοδος: {x}", "trn.go.exit.n": "έξοδος {r}", "trn.go.exit.step": "χωρίς σκαλιά",
      "trn.go.then": "Μετά",
      "trn.go.stop": "Τέλος",
      "trn.go.note": "Κράτα το orOS ανοιχτό: η οθόνη μένει αναμμένη όσο πηγαίνεις. Οι ειδοποιήσεις έρχονται με δόνηση και με τη φωνή της συσκευής σου. Οι ώρες είναι της διαδρομής που διάλεξες· κοίτα και τους πίνακες στη διαδρομή.",
      "trn.go.nopos": "Δεν υπάρχει ακόμα θέση: πάμε με το ρολόι.",
      "trn.pin": "Καρφίτσωμα στο Σήμερα", "trn.unpin": "Αφαίρεση από το Σήμερα", "trn.pin.done": "Η διαδρομή είναι στο Σήμερα και στο widget του.",
      "trn.home": "Σπίτι", "trn.work": "Δουλειά",
      "trn.place.edit": "Αλλαγή Σπιτιού και Δουλειάς",
      "trn.place.unset": "δεν έχει οριστεί",
      "trn.place.to": "Ο προορισμός",
      "trn.place.saved": "Από τα αποθηκευμένα μέρη…",
      "trn.place.clear": "Αφαίρεση",
      "trn.place.note": "Το Σπίτι και η Δουλειά μένουν μόνο σε αυτή τη συσκευή.",
      "trn.place.done": "{p}: αποθηκεύτηκε σε αυτή τη συσκευή.",
      "trn.place.need": "Όρισε πρώτα: {p}.",
      "trn.place.pick": "Πάτησε στον χάρτη εκεί που είναι: {p}.",
      "trn.cmp": "Άλλοι τρόποι",
      "trn.cmp.foot": "Με τα πόδια", "trn.cmp.bike": "Με ποδήλατο", "trn.cmp.car": "Με αυτοκίνητο",
      "trn.cmp.pt": "Με ΜΜΜ",
      "trn.cmp.note": "≈ εκτίμηση από την απόσταση. Πάτα έναν τρόπο για τη διαδρομή του στον χάρτη.",
      "trn.leave.now": "Φύγε τώρα",
      "trn.leave.in": "Φύγε σε {m} λεπ.",
      "trn.leave.at": "Φύγε στις {t}",
      "trn.leave.gone": "Χάθηκε, πριν από {m} λεπ.",
      "trn.it.dev": "Από το πρόγραμμα στη συσκευή",
      "trn.it.est": "Εκτίμηση: το επίσημο πρόγραμμα δεν καλύπτει ακόμα αυτή τη μέρα",
      "trn.it.dev.long": "Σχεδιάστηκε σε αυτή τη συσκευή από το επίσημο πρόγραμμα· χωρίς ζωντανά δεδομένα. Κοίτα τους πίνακες στη διαδρομή.",
      "trn.it.est.long": "Εκτίμηση από αυτή τη συσκευή: το επίσημο πρόγραμμα δεν καλύπτει ακόμα αυτή τη μέρα, οπότε επαναλαμβάνει την τελευταία του εβδομάδα.",
      "trn.pk.title": "Δρομολόγια χωρίς ίντερνετ",
      "trn.pk.intro": "Κατέβασε μία φορά τα δρομολόγια μιας πόλης και οι πίνακες των στάσεων δουλεύουν και χωρίς σύνδεση. Έρχονται από τα επίσημα ανοιχτά δεδομένα και ενημερώνονται κάθε νύχτα.",
      "trn.pk.get": "Λήψη ({s})",
      "trn.pk.upd": "Ενημέρωση ({s})",
      "trn.pk.del": "Αφαίρεση",
      "trn.pk.have": "Στη συσκευή · πρόγραμμα έως {d}",
      "trn.pk.busy": "Λήψη…",
      "trn.pk.fail": "Η λήψη απέτυχε. Δοκίμασε αργότερα.",
      "trn.pk.bad": "Το αρχείο δεν ταίριαζε με το αποτύπωμά του και δεν κρατήθηκε.",
      "trn.pk.est": "Το επίσημο πρόγραμμα τελείωσε στις {d}· οι επόμενες μέρες επαναλαμβάνουν την τελευταία του εβδομάδα και σημειώνονται ως εκτίμηση.",
      "trn.pk.none": "Η λίστα με τα δρομολόγια θέλει σύνδεση μία φορά.",
      "trn.pk.empty": "Δεν υπάρχουν διαθέσιμα δρομολόγια αυτή τη στιγμή.",
      "trn.pk.nostore": "Αυτός ο browser δεν μπορεί να κρατήσει δρομολόγια για χρήση χωρίς ίντερνετ.",
      "trn.src.est": "εκτίμηση",
      "trn.src.pack": "Ώρες από το πρόγραμμα στη συσκευή ({p}).",
      "trn.offline.pack": "Χωρίς σύνδεση: ώρες από το πρόγραμμα στη συσκευή ({p}).",
      "trn.credit.pack": "Πρόγραμμα: {by}",
      "trn.lines": "Γραμμές εδώ ({n})",
      "trn.trip.sched": "Ώρες από το πρόγραμμα. Πάτα μια στάση για να τη δεις στον χάρτη.",
      "trn.trip.est": "Εκτιμώμενες ώρες: το επίσημο πρόγραμμα δεν καλύπτει ακόμα αυτή τη μέρα. Πάτα μια στάση για να τη δεις στον χάρτη.",
      "trn.show.stops": "Στάσεις στον χάρτη (με ζουμ)",
      "trn.show.live": "Οχήματα σε πραγματικό χρόνο",
      "trn.live.hint": "Τα οχήματα κινούνται με βάση τα δρομολόγια και τα ζωντανά δεδομένα, όπου ο φορέας τα δημοσιεύει.",
      "trn.zoom.stops": "Κάνε ζουμ για να δεις στάσεις.",
      "trn.zoom.live": "Απομάκρυνε λίγο τον χάρτη για να δεις οχήματα.",
      "trn.credit": "Δρομολόγια: Transitous και οι ανοιχτές πηγές του",
      "trn.credit.osm": "Δεδομένα χάρτη © OpenStreetMap contributors",
      "trn.beta": "Η κάλυψη εξαρτάται από ανοιχτά δρομολόγια: αστικά λεωφορεία στη Θεσσαλονίκη, Hellenic Train και μεγάλο μέρος της Ευρώπης. Στην Αθήνα ο ΟΑΣΑ δημοσιεύει μερικές φορές το πρόγραμμα αργά: στις στάσεις λεωφορείων εμπιστέψου πρώτα τις ζωντανές αφίξεις του ΟΑΣΑ.",
      "trn.ctx.to": "Με ΜΜΜ ως εδώ",
      "trn.ctx.board": "Αναχωρήσεις κοντά",
      "trn.near.none": "Δεν βρέθηκε στάση κοντά σε αυτό το σημείο.",
      "trn.back": "Πίσω", "trn.close": "Κλείσιμο"
    }
  };
  if (window.orosI18n) window.orosI18n.table(STR, "maps", LANG);
  function loc() { return window.orosI18n ? window.orosI18n.locale(LANG) : LANG; }
  // Decimal comma (Greek, German…): what the language's locale writes.
  function comma() { if (LANG === "el") return true; if (LANG === "en") return false; try { return (1.5).toLocaleString(loc()).indexOf(",") >= 0; } catch (e) { return false; } }
  function t(k, vars) {
    k = "trn." + k;
    var s = (STR[LANG] && STR[LANG][k]) || STR.en[k] || k;
    if (vars) Object.keys(vars).forEach(function (v) { s = s.split("{" + v + "}").join(String(vars[v])); });
    return s;
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function button(label, cls, fn) {
    var b = el("button", cls, label);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }
  function toast(s) { (H.toast || H.localToast)(s); }
  function online() { return navigator.onLine !== false; }
  function fmtDur(sec) {
    var m = Math.max(1, Math.round(sec / 60));
    if (m < 60) return m + " " + t("min");
    return Math.floor(m / 60) + " " + t("h") + " " + (m % 60) + " " + t("min");
  }
  function fmtM(m) {
    if (m < 1000) return Math.round(m / 10) * 10 + " m";
    var v = (m / 1000).toFixed(1);
    return (comma() ? v.replace(".", ",") : v) + " km";
  }
  function transfersText(n) { return n === 0 ? t("transfers0") : n === 1 ? t("transfers1") : t("transfersN", { n: n }); }
  function delayText(d) {
    if (d == null) return "";
    if (d === 0) return t("ontime");
    return d > 0 ? t("late", { n: d }) : t("early", { n: -d });
  }

  // ---------- prefs (device-local) ----------
  function readPrefs() {
    try { return X.normPrefs(JSON.parse(localStorage.getItem(PREFS_KEY) || "null")); }
    catch (e) { return X.normPrefs(null); }
  }
  function writePrefs() {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) { /* a preference */ }
  }
  var prefs = readPrefs();

  // ---------- network (v6, v5 for an older server) ----------
  var verIdx = 0;
  function api(build) {
    var url = build(X.API_VERSIONS[verIdx]);
    if (!url) return Promise.reject(new Error("bad"));
    return fetch(url, { headers: { Accept: "application/json" } }).then(function (r) {
      if (r.status === 404 && verIdx < X.API_VERSIONS.length - 1) { verIdx++; return api(build); }
      if (!r.ok) { var e = new Error("http"); e.status = r.status; throw e; }
      return r.json();
    });
  }
  function errText(e) {
    if (!online()) return t("offline");
    return e && e.status ? t("err") : t("err.net");
  }

  // ---------- state ----------
  var modeOn = false, panel = null, modeBtn = null;
  var view = { v: "plan" };
  var from = null, to = null;      // { lat, lon, name, me? }
  var when = "now", whenAt = null;
  var picking = "";                // "" | "from" | "to" | "home" | "work"
  var placesEdit = false, leaveTimer = null;
  var TRIP_KEY = "oros-maps-trip";       // the trip pinned to Today (device-local)
  var goSt = null;                       // Go mode: { it, pos, watch, timer, sig, said, lock }
  var goLayer = L.layerGroup(), goDot = null, exitCache = {};
  var plan = { its: [], prev: "", next: "", busy: false, err: "", asked: false, at: null };
  var planSeq = 0;
  var board = { id: "", name: "", rows: [], busy: false, err: "", next: "", at: 0, oasa: null,
    lat: null, lon: null, walk: null, near: [], pk: null, src: "", srcPack: null, lines: [], hit: null, showLines: false };
  var boardSeq = 0, boardTimer = null;

  // ---------- layers ----------
  var itinLayer = L.layerGroup(), stopsLayer = L.layerGroup(), liveLayer = L.layerGroup();
  function lineColor(l) { return "#" + (l.color || X.GROUP_COLOR[l.g] || "6d4aff"); }
  function paintItin(it, fit) {
    itinLayer.clearLayers();
    if (!it) { document.body.classList.remove("trn-itin"); return; }
    document.body.classList.add("trn-itin");
    var bounds = null;
    it.legs.forEach(function (l) {
      var walk = !l.transit;
      if (walk) {
        itinLayer.addLayer(L.polyline(l.pts, { color: "#8a8fa0", weight: 5, opacity: 0.9, dashArray: "2 8", lineCap: "round", className: "trn-leg walk" }));
      } else {
        itinLayer.addLayer(L.polyline(l.pts, { color: "#ffffff", weight: 9, opacity: 0.9, lineCap: "round" }));
        itinLayer.addLayer(L.polyline(l.pts, { color: lineColor(l), weight: 6, opacity: 1, lineCap: "round", className: "trn-leg" }));
        [l.from, l.to].forEach(function (p) {
          itinLayer.addLayer(L.circleMarker([p.lat, p.lon], { radius: 6, color: lineColor(l), weight: 3, fillColor: "#fff", fillOpacity: 1, className: "trn-stop-dot" })
            .bindTooltip(p.name || "", { direction: "top" }));
        });
      }
      var b = L.latLngBounds(l.pts);
      bounds = bounds ? bounds.extend(b) : b;
    });
    var end = it.legs[it.legs.length - 1].to;
    itinLayer.addLayer(L.circleMarker([end.lat, end.lon], { radius: 8, color: "#ffffff", weight: 3, fillColor: "#d9534f", fillOpacity: 1, className: "trn-end" }));
    if (fit && bounds) fitTo(bounds);
  }

  // Zoom to a part of the trip, clear of the sheet (bottom on a
  // phone, right on a wide screen).
  function fitTo(b, maxZoom) {
    var h = panel && !panel.hidden ? panel.offsetHeight : 0, w = panel && !panel.hidden ? panel.offsetWidth : 0;
    var phone = window.innerWidth <= 480;
    map.fitBounds(b, { paddingTopLeft: [40, 70], paddingBottomRight: phone ? [40, h + 30] : [w + 30, 40], maxZoom: maxZoom || 18 });
  }

  // Stops (zoom 15+), refreshed when the map moves.
  var stopsBox = null, stopsSeq = 0;
  function loadStops() {
    if (!modeOn || !prefs.stops) { stopsLayer.clearLayers(); stopsBox = null; return; }
    if (map.getZoom() < STOPS_ZOOM) { stopsLayer.clearLayers(); stopsBox = null; return; }
    var b = map.getBounds();
    if (stopsBox && stopsBox.contains(b)) return;
    var bb = b.pad(0.25), my = ++stopsSeq;
    if (!online()) {
      // offline: the stops of the packs on this device
      pkLoad().then(function () {
        if (my !== stopsSeq || !modeOn) return;
        var c = bb.getCenter(), r = Math.min(3000, c.distanceTo(bb.getNorthEast()));
        stopsBox = bb;
        stopsLayer.clearLayers();
        pkOpenList().forEach(function (P) {
          PK.nearStops(P, c.lat, c.lng, 300, r).forEach(function (s) {
            var pos = { lat: s.lat, lon: s.lon, pk: { id: P.id, i: s.i } };
            var id = P.id === "athens-bus" ? "gr-Athens-Bus_" + s.id : "pk:" + P.id + ":" + s.id;
            var mk = L.circleMarker([s.lat, s.lon], { radius: 5, color: "#2c6fbb", weight: 2, fillColor: "#fff", fillOpacity: 1, className: "trn-map-stop" });
            mk.bindTooltip(s.name || "", { direction: "top" });
            mk.on("click", function () { openBoard(id, s.name, pos); });
            stopsLayer.addLayer(mk);
          });
        });
      });
      return;
    }
    var box = { s: bb.getSouth(), w: bb.getWest(), n: bb.getNorth(), e: bb.getEast() };
    api(function (v) { return X.stopsUrl(BASE, v, box, LANG); }).then(function (j) {
      if (my !== stopsSeq || !modeOn) return;
      stopsBox = bb;
      stopsLayer.clearLayers();
      X.normStops(j).forEach(function (s) {
        var mk = L.circleMarker([s.lat, s.lon], { radius: 5, color: "#2c6fbb", weight: 2, fillColor: "#fff", fillOpacity: 1, className: "trn-map-stop" });
        mk.bindTooltip(s.name || "", { direction: "top" });
        mk.on("click", function () { openBoard(s.id, s.name, s); });
        stopsLayer.addLayer(mk);
      });
    }, function () { /* stops are an extra: stay quiet */ });
  }

  // Live vehicles: segments for the next minutes, moved every 2 s.
  var liveSegs = [], liveSeq = 0, liveAt = 0, liveTick = null, liveFetch = null, liveMarkers = {};
  function loadLive(force) {
    if (!modeOn || !prefs.live || map.getZoom() < LIVE_ZOOM) { clearLive(); return; }
    if (!online()) return;
    if (!force && Date.now() - liveAt < LIVE_MS - 1000) return;
    var b = map.getBounds().pad(0.1), z = map.getZoom(), now = Date.now(), my = ++liveSeq;
    var box = { s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() };
    var prec = X.tripsPrecision(Math.round(z));
    api(function (v) { return X.tripsUrl(BASE, v, box, z, now, now + LIVE_MS + 60000); }).then(function (j) {
      if (my !== liveSeq || !modeOn || !prefs.live) return;
      liveAt = Date.now();
      liveSegs = X.normTrips(X.withPrecision(j, prec));
      moveLive();
    }, function () { /* an extra: the next tick tries again */ });
  }
  function vehicleIcon(s) {
    var h = el("span", "trn-veh-in");
    h.style.background = "#" + (s.color || X.GROUP_COLOR[s.g] || "4a5a6a");
    h.style.color = "#" + (s.textColor || "ffffff");
    h.textContent = s.name || X.emojiOf(s.mode);
    return L.divIcon({ className: "trn-veh" + (s.rt ? " rt" : ""), html: h, iconSize: null, iconAnchor: [14, 11] });
  }
  function moveLive() {
    if (!modeOn || !prefs.live) return;
    var now = Date.now(), seen = {};
    liveSegs.forEach(function (s, i) {
      var p = X.vehiclePos(s, now);
      if (!p) return;
      var k = s.id || ("s" + i);
      if (seen[k]) return;
      seen[k] = 1;
      var mk = liveMarkers[k];
      if (!mk) {
        mk = liveMarkers[k] = L.marker([p.lat, p.lon], { icon: vehicleIcon(s), keyboard: false, interactive: true });
        mk.bindTooltip((s.name ? s.name + " " : "") + (s.to ? "→ " + s.to : ""), { direction: "top" });
        liveLayer.addLayer(mk);
      } else mk.setLatLng([p.lat, p.lon]);
    });
    Object.keys(liveMarkers).forEach(function (k) {
      if (!seen[k]) { liveLayer.removeLayer(liveMarkers[k]); delete liveMarkers[k]; }
    });
  }
  function clearLive() {
    liveSeq++;
    liveSegs = [];
    liveLayer.clearLayers();
    liveMarkers = {};
  }
  function liveTimers(on) {
    clearInterval(liveTick); clearInterval(liveFetch);
    liveTick = liveFetch = null;
    if (!on) return;
    liveTick = setInterval(moveLive, 2000);
    liveFetch = setInterval(function () { loadLive(true); }, LIVE_MS);
  }

  // ---------- planning ----------
  function placeName(p) { return p ? (p.me ? t("me") : (p.name || (p.lat.toFixed(5) + ", " + p.lon.toFixed(5)))) : t("unset"); }
  function resolveMe(p, cb) {
    if (!p || !p.me) { cb(p); return; }
    H.locate(function (pos) {
      if (!pos) { cb(null); return; }
      cb({ me: true, lat: pos[0], lon: pos[1], name: t("me") });
    });
  }
  // ---------- trips planned on this device (transit wave T3) ----------
  // RAPTOR over the packs on this device (transit-raptor.js): offline it
  // is the only answer; online its trips join Transitous's when they add
  // something (Athens, while Transitous has no timetable there).
  var RT = window.OrosTransitRaptor, rnet = null, rnetKey = "", RT_OPTS = null;
  function rtOpts() {
    if (RT_OPTS || !PK || !RT) return RT_OPTS;
    RT_OPTS = {
      zero: PK.serviceZero, localYmd: PK.localYmd,
      lineOf: function (P, r) {
        var l = PK.lineOf(P, r);
        l.g = X.groupOf(l.mode);
        if (l.color) l.textColor = X.textOn(l.color, l.textColor);
        return l;
      },
      estOf: function (P, idx) { return !!((P.est[idx >> 3] >> (idx & 7)) & 1); }
    };
    return RT_OPTS;
  }
  function localNet() {
    var list = pkOpenList();
    if (!RT || !list.length) return null;
    var key = list.map(function (P) { return P.id + ":" + (P.meta && P.meta.sha256 || ""); }).sort().join(",");
    if (key !== rnetKey) { rnet = RT.network(list); rnetKey = key; }
    return rnet;
  }
  function pkStopId(pl) {
    if (!pl || !pl.pk) return "";
    var P = pk.open[pl.pk.id];
    if (!P) return "";
    var id = P.stops.id[pl.pk.i];
    return P.id === "athens-bus" ? "gr-Athens-Bus_" + id : "pk:" + P.id + ":" + id;
  }
  function localPlan(f, tt, atMs) {
    if (!rtOpts() || !pkSupported()) return Promise.resolve([]);
    return pkLoad().then(function () {
      var N = localNet();
      if (!N) return [];
      var its = RT.plan(N, f, tt, atMs, rtOpts());
      its.forEach(function (it) {
        it.legs.forEach(function (l) { if (l.transit) { l.from.stopId = pkStopId(l.from); l.to.stopId = pkStopId(l.to); } });
      });
      // T7 step-free: the packs' wheelchair_boarding (1 yes, 2 no, 0 not known)
      if (prefs.step) its = its.filter(function (it) {
        var w = it.legs.filter(function (l) { return l.transit; }).reduce(function (a, l) {
          [l.from, l.to].forEach(function (p) { var P = p.pk && pk.open[p.pk.id], v = P && P.stops.wheel ? P.stops.wheel[p.pk.i] : 0; a.push(v || 0); });
          return a;
        }, []);
        if (w.indexOf(2) >= 0) return false;
        it.sfUnknown = w.indexOf(0) >= 0;
        return true;
      });
      return its;
    }).catch(function () { return []; });
  }
  // Transitous first; a device trip only when it is not the same ride.
  function mergeIts(remote, local) {
    function sig(it) { return it.legs.filter(function (l) { return l.transit; }).map(function (l) { return l.line; }).join(">"); }
    var hasDirect = remote.some(function (it) { return it.direct; });
    var add = local.filter(function (it) {
      if (it.direct) return !hasDirect && !remote.length;
      return !remote.some(function (r) { return sig(r) === sig(it) && Math.abs(r.t0 - it.t0) < 180000; });
    });
    var all = remote.concat(add);
    all.sort(function (a, b) { return (a.direct ? 1 : 0) - (b.direct ? 1 : 0) || a.t1 - b.t1 || a.t0 - b.t0; });
    return all;
  }
  function search(cursor) {
    if (!from || !to) { plan.err = t("need"); render(); return; }
    var my = ++planSeq;
    plan.busy = true; plan.err = ""; plan.asked = true;
    if (!cursor) { plan.its = []; paintItin(null); }
    render();
    resolveMe(from, function (f) {
      if (my !== planSeq) return;
      if (!f) { plan.busy = false; plan.err = t("noloc"); render(); return; }
      resolveMe(to, function (tt) {
        if (my !== planSeq) return;
        if (!tt) { plan.busy = false; plan.err = t("noloc"); render(); return; }
        var time = when === "now" ? null : whenAt;
        // the device plans "leave at" only; first page only
        var local = cursor || when === "arrive" ? Promise.resolve([]) : localPlan(f, tt, time || Date.now());
        if (!online()) {
          local.then(function (its) {
            if (my !== planSeq) return;
            plan.busy = false;
            plan.at = { from: f, to: tt };
            plan.its = its; plan.prev = ""; plan.next = "";
            plan.err = its.length ? "" : t("offline");
            render();
          });
          return;
        }
        var remote = api(function (v) {
          return X.planUrl(BASE, v, { from: f, to: tt, time: time, arriveBy: when === "arrive", cursor: cursor || "", lang: LANG, stepFree: !!prefs.step });
        });
        Promise.all([remote.then(function (j) { return { ok: true, p: X.normPlan(j) }; }, function (e) { return { ok: false, e: e }; }), local]).then(function (r) {
          if (my !== planSeq) return;
          var res = r[0], mine = r[1];
          plan.busy = false;
          plan.at = { from: f, to: tt };         // resolved points (share link)
          if (!res.ok) {
            plan.its = mine; plan.prev = ""; plan.next = "";
            plan.err = mine.length ? "" : errText(res.e);
            render();
            return;
          }
          var p = res.p;
          plan.its = cursor ? p.its : mergeIts(p.its, mine);
          plan.prev = p.prev; plan.next = p.next;
          if (!plan.its.length) { plan.err = t("none"); staleCheck(my, f, tt); }
          render();
        });
      });
    });
  }

  // Nothing found: if the stops near both ends have no departure at
  // all (open-ended), the area's timetables are out of date at the
  // source, so say that instead of "try a later time".
  function staleCheck(my, f, tt) {
    var d = 0.004, ids = [];
    function near(p) {
      return api(function (v) { return X.stopsUrl(BASE, v, { s: p.lat - d, w: p.lon - d * 1.3, n: p.lat + d, e: p.lon + d * 1.3 }, LANG); })
        .then(function (j) { X.nearestStops(X.normStops(j), p.lat, p.lon, 2).forEach(function (s) { if (ids.indexOf(s.id) < 0) ids.push(s.id); }); });
    }
    Promise.all([near(f), near(tt)]).then(function () {
      if (my !== planSeq || !ids.length) return null;
      return Promise.all(ids.map(function (id) {
        return api(function (v) { return X.stoptimesUrl(BASE, v, { stopId: id, n: 1 }); })
          .then(function (j) { return X.normStopTimes(j).rows.length; });
      }));
    }).then(function (counts) {
      if (my !== planSeq || plan.its.length || !X.staleVerdict(counts)) return;
      plan.err = t("stale");
      render();
    }, function () { /* the plain "none" stays */ });
  }

  // ---------- departures ----------
  // pos: the stop's place when known; near: the other stops near the
  // person ([{ s, m, walk }], from boardNear), to pick another one.
  function openBoard(id, name, pos, near) {
    if (!modeOn) setMode(true);
    board = { id: id, name: name || "", rows: [], busy: false, err: "", next: "", at: 0, oasa: null,
      lat: pos && isFinite(pos.lat) ? pos.lat : null, lon: pos && isFinite(pos.lon) ? pos.lon : null,
      walk: null, near: Array.isArray(near) ? near : [],
      pk: pos && pos.pk && /^[a-z0-9-]{1,40}$/.test(pos.pk.id) ? { id: pos.pk.id, i: pos.pk.i } : null,
      src: "", srcPack: null, lines: [], hit: null, showLines: false };
    walkToBoard(H.knownPos ? H.knownPos() : null);
    go({ v: "stop" });
    loadBoard(false);
  }
  // "Can I make it?": minutes on foot from the person to this stop.
  function walkToBoard(me) {
    if (!me || board.lat == null) return;
    board.walk = X.walkMin(X.distM(me[0], me[1], board.lat, board.lon));
  }
  function askWalk() {
    H.locate(function (me) {
      if (!me) { toast(t("noloc")); return; }
      walkToBoard(me);
      render();
    });
  }
  function catchBadge(depMs) {
    if (board.walk == null) return null;
    var v = X.catchVerdict(depMs, Date.now(), board.walk);
    return v ? el("span", "trn-catch " + v, t("catch." + v)) : null;
  }
  function loadBoard(more) {
    if (!board.id) return;
    var my = ++boardSeq;
    // Offline, or a stop from a pack: the timetable on this device.
    if (!online() || board.pk) {
      board.busy = true; board.err = "";
      render();
      if (online() && !more) loadOasa(my);
      pkLoad().then(function () {
        if (my !== boardSeq) return;
        board.busy = false;
        if (!boardFromPack()) { board.rows = []; board.err = t(online() ? "board.empty" : "offline"); }
        render();
      });
      return;
    }
    board.busy = true; board.err = "";
    render();
    if (!more) loadOasa(my);
    // No departures or no answer from Transitous: the device's timetable,
    // when a pack has this stop (Athens, while its feed there is stale).
    function fallback(err) {
      return pkLoad().then(function () {
        if (my !== boardSeq) return;
        board.busy = false;
        if (boardFromPack()) board.err = "";
        else if (err) board.err = errText(err);
        render();
      });
    }
    api(function (v) { return X.stoptimesUrl(BASE, v, { stopId: board.id, n: 20, cursor: more ? board.next : "", lang: LANG }); })
      .then(function (j) {
        if (my !== boardSeq) return;
        var s = X.normStopTimes(j);
        if (s.place && s.place.name) board.name = s.place.name;
        if (s.place && board.lat == null) {
          board.lat = s.place.lat; board.lon = s.place.lon;
          walkToBoard(H.knownPos ? H.knownPos() : null);
        }
        if (!more && !s.rows.length) { board.rows = []; board.next = ""; return fallback(null); }
        board.busy = false;
        board.src = "";
        board.rows = more ? board.rows.concat(s.rows) : s.rows;
        board.next = s.next;
        board.at = Date.now();
        // the lines through the stop still come from a pack when one has it
        pkLoad().then(function () {
          if (my !== boardSeq) return;
          var hit = pkMatch();
          board.lines = hit ? PK.linesAt(hit.P, hit.i) : [];
          board.hit = hit;
          render();
        });
        render();
      }, function (e) {
        if (my !== boardSeq) return;
        fallback(e);
      });
  }
  // ---------- OASA live arrivals (Athens buses, through the relay) ----------
  // OASA Telematics sends no CORS headers, so the orOS relay asks it
  // (op "oasa"). The relay is the one Mail uses (its own, if set).
  var DEFAULT_RELAY = "https://oros-mail-relay.koulaxizis.workers.dev";   // = mail.js
  var oasaRoutes = {};             // stop code → { route code: { line, descr } } (this session)
  function relayAddr() {
    try {
      var m = JSON.parse(localStorage.getItem("oros-mail-data") || "null");
      var u = m && m.relay && m.relay.url;
      if (typeof u === "string" && /^https:\/\/[^\s]+$/.test(u)) return u.replace(/\/+$/, "");
    } catch (e) {}
    return DEFAULT_RELAY;
  }
  function oasa(act, code) {
    return fetch(relayAddr() + "/v1", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "oasa", act: act, p1: code }) })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (!j || j.ok !== true) throw new Error("oasa"); return j.data; });
  }
  function loadOasa(my) {
    var code = X.oasaStop(board.id);
    if (!code) return;
    if (!board.oasa) board.oasa = { code: code, rows: [], busy: true, err: false, done: false };
    var routes = oasaRoutes[code] ? Promise.resolve(oasaRoutes[code]) :
      oasa("getRoutesForStop", code).then(function (j) { return (oasaRoutes[code] = X.normOasaRoutes(j, LANG)); }, function () { return {}; });
    Promise.all([oasa("getStopArrivals", code), routes]).then(function (r) {
      if (my !== boardSeq || !board.oasa) return;
      board.oasa = { code: code, rows: X.normOasaArrivals(r[0], r[1]), busy: false, err: false, done: true };
      render();
    }, function () {
      if (my !== boardSeq || !board.oasa) return;
      board.oasa.busy = false; board.oasa.err = true; board.oasa.done = true;
      render();
    });
  }
  // T7: how far in N minutes from "From" (the packs on this device).
  var isoLayer = L.layerGroup(), isoRender = null, iso = { min: 30, n: 0, on: false, busy: false };
  function isoRun() {
    var f = from && from.me ? ((H.knownPos ? H.knownPos() : null) || iso.at || null) : from ? [from.lat, from.lon] : null;
    iso.at = null;
    if (!f) {
      if (from && from.me && H.locate) { H.locate(function (me) { if (me) { iso.at = me; isoRun(); } else toast(t("noloc")); }); return; }
      toast(t("need")); return;
    }
    if (!rtOpts() || !pkSupported()) { toast(t("iso.nopk")); return; }
    iso.busy = true; render();
    pkLoad().then(function () {
      var N = localNet();
      iso.busy = false;
      if (!N) { toast(t("iso.nopk")); render(); return; }
      var at = when !== "now" && whenAt ? whenAt : Date.now();
      var pts = RT.reach(N, { lat: f[0], lon: f[1] }, at, iso.min * 60, rtOpts());
      isoLayer.clearLayers();
      // one flat shade: opaque circles on a pane that is see-through as a whole
      if (!isoRender) {
        if (!map.getPane("trnIso")) { var pn = map.createPane("trnIso"); pn.style.opacity = "0.28"; pn.style.zIndex = "350"; pn.style.pointerEvents = "none"; }
        isoRender = L.canvas({ padding: 0.3, pane: "trnIso" });
      }
      isoLayer.addTo(map);
      var b = L.latLngBounds([]);
      pts.forEach(function (p) {
        var r = Math.min(p.left, 15 * 60) / 60 * 75 / 1.3;   // the walk left from there (≤ 15 min)
        if (r < 40) return;
        var c = L.circle([p.lat, p.lon], { radius: r, renderer: isoRender, pane: "trnIso", stroke: false, fillColor: "#6d4aff", fillOpacity: 1, interactive: false });
        c.addTo(isoLayer);
        b.extend(c.getBounds());
      });
      iso.n = pts.length - 1; iso.on = true;
      if (b.isValid()) fitTo(b, 15);
      render();
    }).catch(function () { iso.busy = false; render(); });
  }
  function isoClear() { isoLayer.clearLayers(); map.removeLayer(isoLayer); iso.on = false; iso.n = 0; render(); }
  function renderIso(body) {
    var row = el("div", "trn-iso");
    var sel = el("select", "osm-in trn-iso-min");
    sel.setAttribute("aria-label", t("iso.min"));
    [15, 30, 45, 60].forEach(function (m) { var o = el("option", "", t("iso.opt", { m: m })); o.value = String(m); o.selected = m === iso.min; sel.appendChild(o); });
    sel.addEventListener("change", function () { iso.min = +sel.value || 30; if (iso.on) isoRun(); });
    var b = button(iso.busy ? t("finding") : t("iso.go"), "osm-mini trn-iso-go", isoRun);
    b.disabled = iso.busy;
    row.appendChild(b); row.appendChild(sel);
    if (iso.on) row.appendChild(button(t("iso.clear"), "osm-mini trn-iso-clear", isoClear));
    body.appendChild(row);
    if (iso.on) body.appendChild(el("p", "osm-small trn-iso-note", t("iso.note", { n: iso.n, m: iso.min })));
  }
  // T6: shared bikes and scooters (open GBFS), zoom ≥ 15, every 60 s at most.
  var shareLayer = L.layerGroup(), SHARE_ZOOM = 15, shareCache = {};
  function boundsArr() { var b = map.getBounds(); return [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()]; }
  function getJson(u) { return fetch(u, { headers: { Accept: "application/json" } }).then(function (r) { if (!r.ok) throw new Error("http"); return r.json(); }); }
  function shareSystem(g) {
    var c = shareCache[g.id];
    if (c && (c.busy || Date.now() - c.at < 60000)) return c.busy || Promise.resolve(c);
    var p = (c && c.feeds ? Promise.resolve(c.feeds) : getJson(g.url).then(function (j) { return X.gbfsFeeds(j, LANG); }))
      .then(function (f) {
        var free = f.free_bike_status || f.vehicle_status;
        return Promise.all([
          free ? getJson(free).catch(function () { return null; }) : null,
          f.vehicle_types ? (c && c.kinds ? c.kinds : getJson(f.vehicle_types).then(X.gbfsKinds).catch(function () { return {}; })) : {},
          f.station_information && f.station_status ? Promise.all([getJson(f.station_information), getJson(f.station_status)]).catch(function () { return null; }) : null
        ]).then(function (r) {
          var kinds = r[1] || {};
          shareCache[g.id] = { at: Date.now(), feeds: f, kinds: kinds, free: X.normGbfsFree(r[0], kinds), st: r[2] ? X.normGbfsStations(r[2][0], r[2][1]) : [] };
          return shareCache[g.id];
        });
      }).catch(function () { shareCache[g.id] = { at: Date.now(), feeds: c && c.feeds, free: [], st: [] }; return shareCache[g.id]; });
    shareCache[g.id] = { at: c ? c.at : 0, busy: p, feeds: c && c.feeds, kinds: c && c.kinds };
    return p;
  }
  function loadShare() {
    if (!modeOn || !prefs.share) return;
    shareLayer.addTo(map);
    if (map.getZoom() < SHARE_ZOOM || !online()) { shareLayer.clearLayers(); return; }
    var bb = boundsArr();
    Promise.all(X.gbfsIn(bb).map(shareSystem)).then(function (all) {
      if (!modeOn || !prefs.share) return;
      shareLayer.clearLayers();
      var lb = map.getBounds(), n = 0;
      all.forEach(function (c) {
        (c.free || []).forEach(function (v) {
          if (n > 400 || !lb.contains([v.lat, v.lon])) return;
          n++;
          var m = L.circleMarker([v.lat, v.lon], { radius: 6, weight: 2, color: "#fff", fillOpacity: 0.95, fillColor: v.kind === "scooter" ? "#805ad5" : "#2f855a" });
          m.bindTooltip(t("share." + v.kind) + (v.km != null ? " · " + t("share.km", { n: v.km }) : ""));
          m.addTo(shareLayer);
        });
        (c.st || []).forEach(function (s2) {
          if (n > 400 || !lb.contains([s2.lat, s2.lon])) return;
          n++;
          var h = el("span", "trn-share-st" + (s2.bikes ? "" : " empty"), String(s2.bikes));
          var m = L.marker([s2.lat, s2.lon], { icon: L.divIcon({ className: "trn-share-i", html: h, iconSize: null, iconAnchor: [11, 11] }), keyboard: false });
          m.bindTooltip(s2.docks != null ? t("share.st", { s: s2.name, b: s2.bikes, d: s2.docks }) : t("share.st.nod", { s: s2.name, b: s2.bikes }));
          m.addTo(shareLayer);
        });
      });
    });
  }
  // T6: where an arriving bus is now (OASA getBusLocation, its route).
  var busLayer = L.layerGroup();
  function showBus(r) {
    oasa("getBusLocation", r.route).then(function (j) {
      var vs = X.normOasaVehicles(j, Date.now());
      var v = vs.filter(function (x) { return r.veh && x.veh === r.veh; })[0];
      busLayer.clearLayers();
      if (!v) { toast(t("bus.none")); return; }
      busLayer.addTo(map);
      var ago = v.at ? Math.max(0, Math.round((Date.now() - v.at) / 1000)) : null;
      var lab = t("bus.here", { l: r.line || t("oasa.bus"), a: ago == null ? "?" : ago < 60 ? ago + " s" : Math.round(ago / 60) + " " + t("min") });
      var mk = L.marker([v.lat, v.lon], { icon: vehicleIcon({ g: "bus", mode: "BUS", name: r.line || "", rt: true }), keyboard: false });
      mk.bindTooltip(lab, { direction: "top" });
      mk.addTo(busLayer);
      var pts = [[v.lat, v.lon]];
      if (board.lat != null) pts.push([board.lat, board.lon]);
      if (pts.length > 1) fitTo(L.latLngBounds(pts), 16); else map.panTo(pts[0]);
      toast(lab);
    }, function () { toast(t("oasa.err")); });
  }
  function renderOasa(body) {
    var o = board.oasa;
    if (!o) return;
    var box = el("div", "trn-oasa");
    box.appendChild(el("h4", "trn-oasa-h", t("oasa.title")));
    if (o.err) box.appendChild(el("p", "osm-hint trn-msg", t("oasa.err")));
    else if (o.busy && !o.rows.length) box.appendChild(el("p", "osm-hint trn-msg", t("finding")));
    else if (o.done && !o.rows.length) box.appendChild(el("p", "osm-hint trn-msg", t("oasa.none")));
    var ul = el("ul", "osm-list trn-board trn-oasa-list");
    o.rows.forEach(function (r) {
      var li = el("li", "trn-dep" + (r.route ? " tap" : ""));
      if (r.route) {
        li.tabIndex = 0;
        li.setAttribute("role", "button");
        li.title = t("bus.show");
        li.addEventListener("click", function () { showBus(r); });
        li.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); showBus(r); } });
      }
      var tm = el("span", "trn-dep-t");
      tm.appendChild(el("b", "", r.min < 1 ? t("oasa.now") : t("oasa.min", { n: r.min })));
      tm.appendChild(el("span", "trn-rt", t("live")));
      li.appendChild(tm);
      li.appendChild(badge({ g: "bus", mode: "BUS", line: r.line || t("oasa.bus") }));
      li.appendChild(el("span", "trn-dep-h", r.descr || ""));
      var cb = catchBadge(Date.now() + r.min * 60000);
      if (cb) li.appendChild(cb);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    body.appendChild(box);
  }

  function boardTimerOn(on) {
    clearInterval(boardTimer);
    boardTimer = on ? setInterval(function () { if (view.v === "stop" && panelOpen()) loadBoard(false); }, BOARD_MS) : null;
  }
  // The nearest stop to a point (map/stops around it), then its board.
  function boardNear(lat, lon) {
    function fromPacks() {
      return pkLoad().then(function () {
        var near = pkNear(lat, lon, 4);
        if (!near.length) {
          // T10: no stop here, but one of my timetables leaves near (tt.js)
          if (H.trnNoStop && H.trnNoStop(lat, lon)) return;
          toast(t(online() ? "near.none" : "offline"));
          return;
        }
        openBoard(near[0].s.id, near[0].s.name, near[0].s, near);
      });
    }
    if (!online()) { fromPacks(); return; }
    var d = 0.004;
    api(function (v) { return X.stopsUrl(BASE, v, { s: lat - d, w: lon - d * 1.3, n: lat + d, e: lon + d * 1.3 }, LANG); })
      .then(function (j) {
        // The nearest on foot first; the next ones stay on the board so
        // the person can pick the stop that suits the line they want.
        var near = X.stopsByWalk(X.normStops(j), lat, lon, 4);
        if (!near.length) { fromPacks(); return; }
        openBoard(near[0].s.id, near[0].s.name, near[0].s, near);
      }, function () { fromPacks(); });
  }

  // ---------- timetables on this device (transit wave T2) ----------
  // orOS transit packs (koulaxizis/oros-transit, built every night from
  // the official GTFS) live in OPFS "transit-packs" with their list in
  // have.json there; nothing goes into localStorage. A pack is kept only
  // when its SHA-256 matches the manifest and it opens cleanly.
  var PK = window.OrosTransitPack;
  var PK_DIR = "transit-packs", PK_CHECK_MS = 12 * 3600000;
  // Transitous feed names → pack ids (their stop ids are the GTFS ones)
  var PK_FEEDS = { "Athens-Bus": "athens-bus", "Athens-Rail": "athens-rail", "Thessaloniki-OSETH": "thessaloniki-bus" };
  var pk = { list: null, built: "", have: {}, open: {}, busy: {}, err: {}, checked: 0, ready: null, loading: false };
  function pkSupported() {
    return !!(PK && navigator.storage && typeof navigator.storage.getDirectory === "function" &&
      typeof FileSystemFileHandle !== "undefined" && typeof FileSystemFileHandle.prototype.createWritable === "function" &&
      window.crypto && crypto.subtle);
  }
  var pkRootP = null;
  function pkRoot() {
    if (!pkRootP) pkRootP = navigator.storage.getDirectory().then(function (r) { return r.getDirectoryHandle(PK_DIR, { create: true }); });
    return pkRootP;
  }
  function pkWrite(name, data) {
    return pkRoot().then(function (dir) {
      return dir.getFileHandle(name, { create: true }).then(function (fh) {
        return fh.createWritable().then(function (w) {
          return w.write(data).then(function () { return w.close(); }, function (e) { try { w.abort(); } catch (e2) {} throw e; });
        });
      });
    });
  }
  function pkRead(name) {
    return pkRoot().then(function (dir) { return dir.getFileHandle(name); }).then(function (fh) { return fh.getFile(); }).then(function (f) { return f.text(); });
  }
  function pkSaveHave() { return pkWrite("have.json", JSON.stringify({ v: 1, have: pk.have })); }
  function hex(buf) {
    var u = new Uint8Array(buf), s = "";
    for (var i = 0; i < u.length; i++) s += (u[i] < 16 ? "0" : "") + u[i].toString(16);
    return s;
  }
  // Opens the packs kept on this device (once per session).
  function pkLoad() {
    if (pk.ready) return pk.ready;
    if (!pkSupported()) { pk.ready = Promise.resolve(); return pk.ready; }
    // the last list, so the packs site is asked at most twice a day
    var last = pkRead("manifest.json").then(function (txt) {
      var j = JSON.parse(txt);
      if (j && j.v === 1 && Array.isArray(j.list) && +j.at > 0) {
        pk.list = PK.normManifest(j.m).packs; pk.built = j.m && j.m.built || ""; pk.checked = Math.min(+j.at, Date.now());
      }
    }).catch(function () {});
    pk.ready = last.then(function () { return pkRead("have.json"); }).then(function (txt) {
      var j = JSON.parse(txt);
      if (!j || j.v !== 1 || !j.have || typeof j.have !== "object") return;
      Object.keys(j.have).forEach(function (id) { if (/^[a-z0-9-]{1,40}$/.test(id)) pk.have[id] = j.have[id]; });
      return Promise.all(Object.keys(pk.have).map(function (id) {
        return pkRead(id + ".json").then(function (body) {
          pk.open[id] = PK.open(JSON.parse(body), pk.have[id]);
        }, function () { delete pk.have[id]; });
      }));
    }).catch(function () { /* nothing kept yet */ });
    return pk.ready;
  }
  function pkOpenList() { return Object.keys(pk.open).map(function (id) { return pk.open[id]; }); }
  function pkManifest(force) {
    if (!pkSupported() || !online()) return Promise.resolve();
    if (!force && pk.list && pk.checked && Date.now() - pk.checked < PK_CHECK_MS) return Promise.resolve();
    return fetch(PK.MANIFEST, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error("http");
      return r.json();
    }).then(function (j) {
      var m = PK.normManifest(j);
      pk.list = m.packs; pk.built = m.built; pk.checked = Date.now();
      pkWrite("manifest.json", JSON.stringify({ v: 1, at: pk.checked, list: [], m: j })).catch(function () {});
      // a kept pack with a newer build is fetched again, quietly
      m.packs.forEach(function (e) {
        var h = pk.have[e.id];
        if (h && h.sha256 !== e.sha256 && !pk.busy[e.id]) pkGet(e, true);
      });
    }, function () { if (!pk.list) pk.list = []; });
  }
  function pkGet(e, quiet) {
    pk.busy[e.id] = true; pk.err[e.id] = "";
    if (!quiet) render();
    return fetch(e.url, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("http");
      return r.arrayBuffer();
    }).then(function (buf) {
      if (buf.byteLength !== e.bytes) throw new Error("bad");
      return crypto.subtle.digest("SHA-256", buf).then(function (d) {
        if (hex(d) !== e.sha256) throw new Error("bad");
        var txt = new TextDecoder().decode(buf);
        var P = PK.open(JSON.parse(txt), e);
        return pkWrite(e.id + ".json", buf).then(function () {
          pk.open[e.id] = P;
          pk.have[e.id] = { sha256: e.sha256, bytes: e.bytes, built: e.built, valid: e.valid, estDays: e.estDays,
            name: e.name, area: e.area, licence: e.licence, page: e.page };
          return pkSaveHave();
        });
      });
    }).then(function () {
      pk.busy[e.id] = false;
      render();
    }, function (err) {
      pk.busy[e.id] = false;
      pk.err[e.id] = err && err.message === "bad" ? t("pk.bad") : t("pk.fail");
      render();
    });
  }
  function pkDel(id) {
    delete pk.open[id]; delete pk.have[id];
    pkRoot().then(function (dir) { return dir.removeEntry(id + ".json"); }).catch(function () {});
    pkSaveHave().catch(function () {});
    render();
  }
  function pkName(o) { var n = (o && o.name) || {}; return n[LANG] || n.en || n.el || ""; }
  function fmtYmd(n) {
    if (!n) return "";
    var d = new Date(Math.floor(n / 10000), Math.floor(n / 100) % 100 - 1, n % 100, 12);
    try { return d.toLocaleDateString(loc(), { day: "numeric", month: "short" }); } catch (e) { return d.toDateString(); }
  }
  function fmtSize(b) {
    if (b < 1048576) return Math.max(1, Math.round(b / 1024)) + " KB";
    return (b / 1048576).toFixed(b < 10485760 ? 1 : 0).replace(".", comma() ? "," : ".") + " MB";
  }
  // The pack stop for the open board: the one it was opened from, else
  // the nearest at the same place (or with the same name) in any pack.
  function pkMatch() {
    if (board.pk && pk.open[board.pk.id]) return { P: pk.open[board.pk.id], i: board.pk.i };
    var m0 = /^gr-([A-Za-z-]+)_(.{1,60})$/.exec(board.id || ""), fid = m0 && PK_FEEDS[m0[1]];
    if (fid && pk.open[fid]) {
      var ix = PK.stopIndex(pk.open[fid], m0[2]);
      if (ix >= 0) return { P: pk.open[fid], i: ix };
    }
    if (board.lat == null) return null;
    var list = pkOpenList();
    for (var k = 0; k < list.length; k++) {
      var m = PK.matchStop(list[k], board.name, board.lat, board.lon);
      if (m) return { P: list[k], i: m.i };
    }
    return null;
  }
  function pkRows(hit) {
    return PK.departures(hit.P, hit.i, Date.now(), { n: 20, hours: 6 }).map(function (r) {
      r.g = X.groupOf(r.mode);
      if (r.color) r.textColor = X.textOn(r.color, r.textColor);
      return r;
    });
  }
  // The board from the device's timetable; true when a pack has the stop.
  function boardFromPack() {
    var hit = pkMatch();
    if (!hit) return false;
    board.rows = pkRows(hit);
    board.src = "pack";
    board.srcPack = hit.P.meta;
    board.lines = PK.linesAt(hit.P, hit.i);
    board.hit = hit;
    board.next = "";
    board.at = Date.now();
    if (!board.name) board.name = hit.P.stops.name[hit.i];
    return true;
  }
  function pkNear(lat, lon, k) {
    var out = [];
    pkOpenList().forEach(function (P) {
      PK.nearStops(P, lat, lon, k, 800).forEach(function (s) {
        // Athens bus stops keep the Transitous id, so OASA's live arrivals still come
        out.push({ id: P.id === "athens-bus" ? "gr-Athens-Bus_" + s.id : "pk:" + P.id + ":" + s.id, name: s.name, lat: s.lat, lon: s.lon, pk: { id: P.id, i: s.i } });
      });
    });
    return X.stopsByWalk(out, lat, lon, k);
  }

  // ---------- panel ----------
  function panelOpen() { return modeOn && panel && !panel.hidden; }
  function setH() {
    var h = 0;
    document.querySelectorAll(".osm-sheet").forEach(function (s) { if (!s.hidden) h = Math.max(h, s.offsetHeight); });
    document.body.style.setProperty("--osm-h", h + "px");
  }
  function header(title, back) {
    var h = el("header", "");
    if (back) {
      var b = button("", "osm-iconbtn", back);
      b.setAttribute("aria-label", t("back")); b.title = t("back");
      b.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>';
      h.appendChild(b);
    }
    h.appendChild(el("h3", "", title));
    var c = button("", "osm-iconbtn osm-close", function () { setMode(false); });
    c.setAttribute("aria-label", t("close")); c.title = t("close");
    c.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    h.appendChild(c);
    return h;
  }
  function go(r) {
    view = r;
    boardTimerOn(r.v === "stop");
    if (r.v !== "go" && goSt) goStop(true);
    if (r.v !== "itin" && r.v !== "trip" && r.v !== "go") paintItin(null);
    if (r.v === "trip") itinLayer.clearLayers();
    render();
  }
  function render() {
    if (!panelOpen()) return;
    panel.textContent = "";
    if (view.v === "itin" && plan.its[view.i]) renderItin(plan.its[view.i]);
    else if (view.v === "stop") renderBoard();
    else if (view.v === "trip" && board.hit) renderTrip();
    else if (view.v === "go" && goSt) renderGo();
    else { view = { v: "plan" }; renderPlan(); }
    setH();
  }
  function credit(body) {
    var c = el("p", "osm-small trn-credit");
    var a = el("a", "", t("credit"));
    a.href = X.SOURCES_URL; a.target = "_blank"; a.rel = "noopener noreferrer";
    c.appendChild(a);
    c.appendChild(document.createTextNode(" · " + t("credit.osm")));
    body.appendChild(c);
  }
  function badge(l) {
    var b = el("span", "trn-badge g-" + l.g, (X.emojiOf(l.mode) + " " + (l.line || "")).trim());
    if (l.color) { b.style.background = "#" + l.color; b.style.color = "#" + l.textColor; b.classList.add("colored"); }
    return b;
  }

  var ICON_ME = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';
  var ICON_PICK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z"/><circle cx="12" cy="10" r="2"/></svg>';
  var ICON_SWAP = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v16"/><path d="M3 8l4-4 4 4"/><path d="M17 20V4"/><path d="M13 16l4 4 4-4"/></svg>';
  function iconBtn(svg, label, cls, fn) {
    var b = button("", "osm-iconbtn trn-ib" + (cls ? " " + cls : ""), fn);
    b.innerHTML = svg;
    b.title = label;
    b.setAttribute("aria-label", label);
    return b;
  }
  function pointRow(which) {
    var p = which === "from" ? from : to;
    var row = el("div", "trn-pt");
    row.appendChild(el("span", "trn-pt-l", t(which)));
    var val = el("span", "trn-pt-v" + (p ? "" : " unset"), picking === which ? t("picking") : placeName(p));
    val.id = "trn-" + which;
    row.appendChild(val);
    row.appendChild(iconBtn(ICON_ME, t("me"), "trn-me", function () {
      if (which === "from") from = { me: true, name: t("me") }; else to = { me: true, name: t("me") };
      picking = ""; changed();
    }));
    var pk = iconBtn(ICON_PICK, t("pick"), picking === which ? "on" : "", function () {
      picking = picking === which ? "" : which;
      if (picking) toast(t("pick.hint"));
      render();
    });
    pk.setAttribute("data-pick", which);
    pk.setAttribute("aria-pressed", picking === which ? "true" : "false");
    row.appendChild(pk);
    return row;
  }
  // Points without a name (shared link, map pick) get one from the
  // geocoder when it answers; the coordinates show until then.
  function nameLater(p) {
    if (p && !p.me && !p.name && H.reverseName) H.reverseName(p, function () { render(); });
  }
  function changed() {
    plan.its = []; plan.err = ""; plan.asked = false; plan.prev = plan.next = "";
    paintItin(null);
    render();
    if (from && to) search("");
  }

  // ---------- T4: Home / Work, other ways, leave in ----------
  function setSaved(k, p) {
    prefs[k] = p ? X.normSaved(p) : null;
    writePrefs();
    if (p) {
      toast(t("place.done", { p: t(k) }));
      if (!p.name && H.reverseName) {
        var q = prefs[k];
        H.reverseName(q, function () { prefs[k] = X.normSaved(q); writePrefs(); render(); });
      }
    }
    render();
  }
  function hereOf(p) {
    if (!p) return null;
    if (!p.me) return [p.lat, p.lon];
    var me = H.knownPos ? H.knownPos() : null;
    return me && isFinite(me[0]) && isFinite(me[1]) ? me : null;
  }
  function goSaved(k) {
    var s = prefs[k];
    if (!s) { placesEdit = true; toast(t("place.need", { p: t(k) })); render(); return; }
    var here = hereOf(from);
    // already there: the trip goes from here to the other one
    if (here && X.distM(here[0], here[1], s.lat, s.lon) < 150) {
      var o = prefs[k === "home" ? "work" : "home"];
      if (o) { from = { lat: s.lat, lon: s.lon, name: s.name || t(k) }; to = { lat: o.lat, lon: o.lon, name: o.name || t(k === "home" ? "work" : "home") }; changed(); return; }
    }
    if (!from || (to && !to.me && X.distM(to.lat, to.lon, s.lat, s.lon) < 1)) from = { me: true, name: t("me") };
    to = { lat: s.lat, lon: s.lon, name: s.name || t(k) };
    picking = ""; changed();
  }
  function renderPlaces(body) {
    var row = el("div", "trn-places");
    ["home", "work"].forEach(function (k) {
      var b = button((k === "home" ? "🏠 " : "💼 ") + t(k), "osm-mini trn-place" + (prefs[k] ? "" : " unset"), function () { goSaved(k); });
      b.id = "trn-go-" + k;
      if (prefs[k] && prefs[k].name) b.title = prefs[k].name;
      row.appendChild(b);
    });
    var ed = iconBtn('<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>', t("place.edit"), "trn-place-ed" + (placesEdit ? " on" : ""), function () { placesEdit = !placesEdit; render(); });
    ed.setAttribute("aria-expanded", placesEdit ? "true" : "false");
    row.appendChild(ed);
    body.appendChild(row);
    if (!placesEdit) return;
    var box = el("div", "trn-places-ed");
    var saved = H.places ? (H.places() || []).slice(0, 300) : [];
    ["home", "work"].forEach(function (k) {
      var r = el("div", "trn-place-row");
      r.id = "trn-ed-" + k;
      r.appendChild(el("b", "", t(k)));
      r.appendChild(el("span", "trn-place-v", picking === k ? t("picking") : prefs[k] ? (prefs[k].name || prefs[k].lat.toFixed(5) + ", " + prefs[k].lon.toFixed(5)) : t("place.unset")));
      var acts = el("div", "trn-place-acts");
      if (to && !to.me) acts.appendChild(button(t("place.to"), "osm-mini trn-set-to", function () { setSaved(k, { lat: to.lat, lon: to.lon, name: to.name }); }));
      acts.appendChild(button(t("me"), "osm-mini trn-set-me", function () {
        H.locate(function (me) { if (!me) { toast(t("noloc")); return; } setSaved(k, { lat: me[0], lon: me[1], name: "" }); });
      }));
      acts.appendChild(button(t("pick"), "osm-mini trn-set-pick" + (picking === k ? " on" : ""), function () {
        picking = picking === k ? "" : k;
        if (picking) toast(t("place.pick", { p: t(k) }));
        render();
      }));
      if (saved.length) {
        var sel = el("select", "osm-in trn-set-saved");
        sel.setAttribute("aria-label", t("place.saved"));
        var o0 = el("option", "", t("place.saved")); o0.value = ""; sel.appendChild(o0);
        saved.forEach(function (pl, i) { var o = el("option", "", pl.name || "?"); o.value = String(i); sel.appendChild(o); });
        sel.addEventListener("change", function () { var pl = saved[+sel.value]; if (pl) setSaved(k, pl); });
        acts.appendChild(sel);
      }
      if (prefs[k]) acts.appendChild(button(t("place.clear"), "osm-mini trn-set-clear", function () { setSaved(k, null); }));
      r.appendChild(acts);
      box.appendChild(r);
    });
    box.appendChild(el("p", "osm-small", t("place.note")));
    body.appendChild(box);
  }
  function renderCompare(body) {
    var a = hereOf(from), b = hereOf(to);
    if (!a || !b) return;
    var list = X.compareModes(X.distM(a[0], a[1], b[0], b[1]));
    if (!list.length) return;
    var box = el("div", "trn-cmp");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", t("cmp"));
    var best = plan.its.filter(function (it) { return !it.direct && !it.cancelled; })
      .reduce(function (m, it) { return !m || it.dur < m.dur ? it : m; }, null);
    if (best) {
      var ride = best.legs.filter(function (l) { return l.transit; })[0];
      var pt = el("span", "trn-cmp-i pt", (ride ? X.emojiOf(ride.mode) : "🚌") + " " + Math.round(best.dur / 60) + " " + t("min"));
      pt.title = t("cmp.pt");
      box.appendChild(pt);
    }
    var EMO = { foot: "🚶", bike: "🚲", car: "🚗" };
    list.forEach(function (c) {
      var btn = button(EMO[c.mode] + " ≈ " + c.min + " " + t("min"), "trn-cmp-i", function () {
        if (!H.routeBetween) return;
        var f = from, tt = to.me ? { lat: b[0], lon: b[1], name: t("me") } : to;
        setMode(false);
        H.routeBetween(f, tt, c.mode);
      });
      btn.setAttribute("data-mode", c.mode);
      btn.title = t("cmp." + c.mode);
      btn.setAttribute("aria-label", t("cmp." + c.mode) + " ≈ " + c.min + " " + t("min"));
      box.appendChild(btn);
    });
    body.appendChild(box);
    body.appendChild(el("p", "osm-small trn-cmp-note", t("cmp.note")));
  }
  function leaveText(t0) {
    var v = X.leaveIn(t0, Date.now());
    if (!v) return { s: "", c: "" };
    if (v.state === "gone") return { s: t("leave.gone", { m: v.min }), c: "gone" };
    if (v.state === "now") return { s: t("leave.now"), c: "now" };
    if (v.min >= 60) return { s: t("leave.at", { t: X.hhmm(t0) }), c: "later" };
    return { s: t("leave.in", { m: v.min }), c: v.state };
  }
  function leaveTag(t0) {
    var v = leaveText(t0);
    var e = el("div", "trn-leave " + v.c, v.s);
    e.setAttribute("data-t0", String(t0));
    return e;
  }
  // Every 20 s the "leave in" lines count down in place (no re-render,
  // so a focused row or the scroll stays where it is).
  function leaveTick(on) {
    clearInterval(leaveTimer); leaveTimer = null;
    if (!on) return;
    leaveTimer = setInterval(function () {
      if (!modeOn || !panel) return;
      Array.prototype.forEach.call(panel.querySelectorAll(".trn-leave[data-t0]"), function (e) {
        var v = leaveText(+e.getAttribute("data-t0"));
        e.textContent = v.s; e.className = "trn-leave " + v.c;
      });
    }, 20000);
  }

  function renderPlan() {
    panel.appendChild(header(t("title")));
    var body = el("div", "osm-body trn-body");
    body.appendChild(pointRow("from"));
    body.appendChild(pointRow("to"));
    renderPlaces(body);
    var w = el("div", "trn-when");
    w.appendChild(iconBtn(ICON_SWAP, t("swap"), "trn-swap", function () { var x = from; from = to; to = x; changed(); }));
    var sel = el("select", "osm-in trn-when-sel");
    sel.setAttribute("aria-label", t("when.label"));
    X.TIME_MODES.forEach(function (m) {
      var o = el("option", "", t("when." + m)); o.value = m; o.selected = m === when; sel.appendChild(o);
    });
    var inp = el("input", "osm-in trn-when-at");
    inp.type = "datetime-local";
    inp.setAttribute("aria-label", t("when.label"));
    inp.hidden = when === "now";
    inp.value = X.toLocalInput(whenAt || Date.now());
    sel.addEventListener("change", function () {
      when = X.TIME_MODES.indexOf(sel.value) >= 0 ? sel.value : "now";
      if (when !== "now" && whenAt == null) whenAt = X.fromLocalInput(inp.value);
      inp.hidden = when === "now";
      setH();
    });
    inp.addEventListener("change", function () { var v = X.fromLocalInput(inp.value); if (v != null) whenAt = v; });
    w.appendChild(sel); w.appendChild(inp);
    body.appendChild(w);
    var ends = H.routeEnds ? H.routeEnds() : null;
    if (ends && ends.to) body.appendChild(button(t("plan.pts"), "osm-mini trn-ends", function () { useEnds(ends); }));
    var find = button(plan.busy ? t("finding") : t("find"), "osm-btn primary trn-find", function () { search(""); });
    find.disabled = plan.busy;
    body.appendChild(find);

    if (plan.err) body.appendChild(el("p", "osm-hint trn-msg", plan.err));
    else if (!from || !to) body.appendChild(el("p", "osm-hint trn-msg", t("need")));
    renderCompare(body);

    if (plan.its.length) {
      if (plan.prev) body.appendChild(button(t("earlier"), "osm-mini trn-more", function () { search(plan.prev); }));
      var ul = el("ul", "osm-list trn-its");
      plan.its.forEach(function (it, i) {
        var li = el("li", "osm-row trn-it" + (it.cancelled ? " cancelled" : ""));
        li.tabIndex = 0;
        li.setAttribute("role", "button");
        var top = el("div", "trn-it-top");
        top.appendChild(el("b", "", X.hhmm(it.t0) + " → " + X.hhmm(it.t1)));
        top.appendChild(el("span", "trn-it-dur", fmtDur(it.dur)));
        li.appendChild(top);
        li.appendChild(leaveTag(it.t0));
        var chips = el("div", "trn-chips");
        it.legs.forEach(function (l) {
          if (l.transit) chips.appendChild(badge(l));
          else if (l.dur >= 60 || it.direct) chips.appendChild(el("span", "trn-walk", X.emojiOf(l.mode) + " " + Math.round(l.dur / 60)));
        });
        li.appendChild(chips);
        var first = it.legs.filter(function (l) { return l.transit; })[0];
        var meta = [it.direct ? t("walk.only") : transfersText(it.transfers)];
        if (it.walk) meta.push(t("walkm", { m: fmtM(it.walk) }));
        if (first) {
          meta.push(X.hhmm(first.t0) + " " + first.from.name);
          var dl = first.rt ? X.delayMin(first.t0, first.s0) : null;
          if (dl != null) meta.push(delayText(dl));
        }
        if (it.cancelled) meta.push(t("cancelled"));
        li.appendChild(el("div", "osm-row-s", meta.join(" · ")));
        if (it.src === "device") li.appendChild(el("div", "osm-small trn-it-dev" + (it.est ? " est" : ""), t(it.est ? "it.est" : "it.dev")));
        if (prefs.step && it.sfUnknown) li.appendChild(el("div", "osm-small trn-it-dev est", t("step.unknown")));
        function openIt() { go({ v: "itin", i: i }); paintItin(it, true); }
        li.addEventListener("click", openIt);
        li.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openIt(); } });
        ul.appendChild(li);
      });
      body.appendChild(ul);
      if (plan.next) body.appendChild(button(t("later"), "osm-mini trn-more", function () { search(plan.next); }));
    }

    renderIso(body);
    var tg = el("div", "trn-toggles");
    tg.appendChild(check("♿ " + t("step"), prefs.step, function (on) { prefs.step = on ? 1 : 0; writePrefs(); changed(); }, "trn-step-cb"));
    tg.appendChild(check(t("show.stops"), prefs.stops, function (on) { prefs.stops = on ? 1 : 0; writePrefs(); loadStops(); }, "trn-stops-cb"));
    tg.appendChild(check(t("show.live"), prefs.live, function (on) {
      prefs.live = on ? 1 : 0; writePrefs();
      liveTimers(!!on && modeOn);
      if (on) loadLive(true); else clearLive();
      render();
    }, "trn-live-cb"));
    if (prefs.live) tg.appendChild(el("p", "osm-small", map.getZoom() < LIVE_ZOOM ? t("zoom.live") : t("live.hint")));
    tg.appendChild(check(t("show.share"), prefs.share, function (on) {
      prefs.share = on ? 1 : 0; writePrefs();
      if (on) loadShare(); else shareLayer.clearLayers();
      render();
    }, "trn-share-cb"));
    if (prefs.share) {
      tg.appendChild(el("p", "osm-small", t("share.hint")));
      var sys = X.gbfsIn(boundsArr()).map(function (g) { return g.name; });
      if (sys.length) tg.appendChild(el("p", "osm-small trn-credit", t("credit.share", { by: sys.join(", ") })));
    }
    body.appendChild(tg);
    // T10: my timetables (maps/tt.js) and other sections
    hooks("trnPlan", body, null);
    renderPacks(body);
    body.appendChild(el("p", "osm-small", t("beta")));
    credit(body);
    panel.appendChild(body);
  }
  function hooks(name, body, ctx) {
    (H[name] || []).forEach(function (fn) { try { fn(body, ctx); } catch (e) {} });
  }
  function check(label, on, fn, id) {
    var lab = el("label", "trn-check");
    var cb = el("input", "");
    cb.type = "checkbox"; cb.checked = !!on; cb.id = id;
    cb.addEventListener("change", function () { fn(cb.checked); });
    lab.appendChild(cb);
    lab.appendChild(el("span", "", label));
    return lab;
  }

  function renderItin(it) {
    panel.appendChild(header(X.hhmm(it.t0) + " → " + X.hhmm(it.t1) + " · " + fmtDur(it.dur), function () { go({ v: "plan" }); }));
    var body = el("div", "osm-body trn-body");
    body.appendChild(el("p", "osm-small", (it.direct ? t("walk.only") : transfersText(it.transfers)) +
      (it.walk ? " · " + t("walkm", { m: fmtM(it.walk) }) : "")));
    if (it.src === "device") body.appendChild(el("p", "osm-small trn-it-dev" + (it.est ? " est" : ""), t(it.est ? "it.est.long" : "it.dev.long")));
    body.appendChild(leaveTag(it.t0));
    var ol = el("ol", "trn-legs");
    it.legs.forEach(function (l) {
      var li = el("li", "trn-leg-row" + (l.transit ? " transit" : " walk") + (l.cancelled ? " cancelled" : ""));
      li.style.setProperty("--leg", lineColor(l));
      var time = el("div", "trn-leg-time");
      time.appendChild(el("b", "", X.hhmm(l.t0)));
      if (l.rt && l.transit) {
        var d = X.delayMin(l.t0, l.s0);
        var s = el("span", "trn-rt" + (d > 0 ? " late" : ""), delayText(d) || t("live"));
        time.appendChild(s);
      }
      li.appendChild(time);
      var main = el("div", "trn-leg-main");
      if (l.transit) {
        var hd = el("div", "trn-leg-head");
        hd.appendChild(badge(l));
        if (l.headsign) hd.appendChild(el("span", "trn-leg-hs", t("towards", { h: l.headsign })));
        main.appendChild(hd);
        var st = button(l.from.name + (l.from.track ? " · " + t("track", { t: l.from.track }) : ""), "trn-stopbtn", function () {
          if (l.from.stopId) openBoard(l.from.stopId, l.from.name, l.from.pk ? l.from : null);
        });
        st.disabled = !l.from.stopId;
        main.appendChild(st);
        var n = l.stops.length;
        main.appendChild(el("div", "osm-row-s", (n ? (n === 1 ? t("stops.1") : t("stops.n", { n: n })) + " · " : "") + fmtDur(l.dur) +
          (l.agency ? " · " + l.agency : "")));
        main.appendChild(el("div", "trn-leg-to", X.hhmm(l.t1) + " " + l.to.name + (l.to.track ? " · " + t("track", { t: l.to.track }) : "")));
        if (l.cancelled) main.appendChild(el("div", "trn-cancel", t("cancelled")));
      } else {
        main.appendChild(el("div", "trn-leg-head", X.emojiOf(l.mode) + " " + t("walk") + " " + fmtDur(l.dur) +
          (l.dist ? " · " + fmtM(l.dist) : "")));
        if (l.to.name) main.appendChild(el("div", "osm-row-s", t("to.word") + " " + l.to.name));
      }
      li.appendChild(main);
      li.addEventListener("click", function (e) {
        if (e.target.closest && e.target.closest("button")) return;
        fitTo(L.latLngBounds(l.pts), 17);
      });
      ol.appendChild(li);
    });
    var end = el("li", "trn-leg-row end");
    var et = el("div", "trn-leg-time");
    et.appendChild(el("b", "", X.hhmm(it.t1)));
    end.appendChild(et);
    end.appendChild(el("div", "trn-leg-main", t("arrive") + (to ? " · " + placeName(to) : "")));
    ol.appendChild(end);
    body.appendChild(ol);

    var row = el("div", "osm-actions");
    var gb = button("▶ " + t("go"), "osm-btn primary trn-go", function () { var i = view.i; goStart(it); view.i = i; });
    row.appendChild(gb);
    var pinned = pinnedTrip(), mine = pinned && pinned.t0 === it.t0 && pinned.t1 === it.t1;
    row.appendChild(button(mine ? t("unpin") : t("pin"), "osm-btn trn-pin", function () { pinTrip(mine ? null : it); render(); }));
    row.appendChild(button(t("share"), "osm-btn trn-share", function () { shareItin(it); }));
    row.appendChild(button(t("save"), "osm-btn trn-save", function () { saveItin(it); }));
    body.appendChild(row);
    credit(body);
    panel.appendChild(body);
  }
  // ---------- T5: Go mode ----------
  function pinnedTrip() {
    try { return X.normTrip(JSON.parse(localStorage.getItem(TRIP_KEY) || "null"), Date.now()); } catch (e) { return null; }
  }
  function pinTrip(it) {
    var tr = it ? X.tripOf(it) : null;
    if (tr && from && to) {   // the names the person sees
      if (tr.from) tr.from.name = placeName(from);
      tr.to.name = placeName(to);
    }
    try {
      if (tr) localStorage.setItem(TRIP_KEY, JSON.stringify(tr)); else localStorage.removeItem(TRIP_KEY);
    } catch (e) { toast(H.storeFull || t("err")); return; }
    if (tr) toast(t("pin.done"));   // Today and its widgets read it at their next build
  }
  function goStart(it) {
    goStop(true);
    goSt = { it: it, pos: H.knownPos ? H.knownPos() : null, watch: null, timer: null, sig: "", said: {}, lock: null };
    goLayer.addTo(map);
    pinTrip(it);
    if ("geolocation" in navigator) {
      try {
        goSt.watch = navigator.geolocation.watchPosition(function (p) {
          if (!goSt) return;
          goSt.pos = [p.coords.latitude, p.coords.longitude];
          goTick();
        }, function () {}, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
      } catch (e) { goSt.watch = null; }
    }
    goSt.timer = setInterval(goTick, 10000);
    goLock(true);
    document.addEventListener("visibilitychange", goVis);
    view = { v: "go" };
    paintItin(it, false);
    goTick(true);
  }
  function goStop(keepView) {
    if (!goSt) return;
    if (goSt.watch != null) try { navigator.geolocation.clearWatch(goSt.watch); } catch (e) {}
    clearInterval(goSt.timer);
    goLock(false);
    document.removeEventListener("visibilitychange", goVis);
    goSt = null;
    goLayer.clearLayers(); goDot = null;
    map.removeLayer(goLayer);
    if (modeBtn) modeBtn.classList.remove("going");
    if (!keepView) go({ v: "plan" });
  }
  function goVis() { if (goSt && document.visibilityState === "visible") { goLock(true); goTick(true); } }
  // The screen stays on while going (released when Go ends).
  function goLock(on) {
    if (!goSt) return;
    if (!on) { if (goSt.lock) { try { goSt.lock.release(); } catch (e) {} goSt.lock = null; } return; }
    if (goSt.lock || !navigator.wakeLock || !navigator.wakeLock.request) return;
    var st = goSt;
    navigator.wakeLock.request("screen").then(function (l) {
      if (goSt !== st) { try { l.release(); } catch (e) {} return; }
      st.lock = l;
      l.addEventListener("release", function () { if (st.lock === l) st.lock = null; });
    }).catch(function () {});
  }
  function goStep() { return goSt ? X.goStep(goSt.it, goSt.pos, Date.now()) : null; }
  function goTick(force) {
    if (!goSt || !modeOn) return;
    var g = goStep();
    if (!g) return;
    if (goSt.pos) {
      var ll = [goSt.pos[0], goSt.pos[1]];
      if (!goDot) goDot = L.circleMarker(ll, { radius: 7, color: "#fff", weight: 2, fillColor: "#2b6cb0", fillOpacity: 1 }).addTo(goLayer);
      else goDot.setLatLng(ll);
    }
    // the alerts: once each, as vibration, voice and a toast
    var key = g.phase === "done" ? "done" : g.alert ? g.alert + ":" + g.i : "";
    if (key && !goSt.said[key]) {
      goSt.said[key] = 1;
      var msg = goAlertText(g);
      if (msg) {
        try { if (navigator.vibrate) navigator.vibrate(g.alert === "off" ? [300, 120, 300, 120, 300] : [200, 100, 200]); } catch (e) {}
        if (H.say) H.say(msg);
        toast(msg);
      }
    }
    if (g.phase === "ride" || g.phase === "wait") goExits(g);
    if (g.phase === "wait" || (g.phase === "walk" && g.next)) goLive(g.phase === "wait" ? g.leg : g.next);
    var sig = [g.phase, g.i, g.left, g.alert, g["catch"], g.m == null ? "" : Math.round(g.m / 50),
      g.leg && g.leg.t0 ? Math.ceil((g.leg.t0 - Date.now()) / 60000) : "", goSt.pos ? 1 : 0].join("|");
    if ((force || sig !== goSt.sig) && view.v === "go") { goSt.sig = sig; render(); }
  }
  // T6: live minutes of the next bus ride from its stop's OASA
  // arrivals (Athens buses and trolleys), every 30 s at most.
  function goLive(l) {
    if (!goSt || !l || !l.transit || !online()) return;
    var code = X.oasaStop(l.from && l.from.stopId);
    if (!code) return;
    var k = code + "|" + l.t0;
    if (goSt.live && goSt.live.k === k && Date.now() - goSt.live.at < 30000) return;
    var st = goSt;
    st.live = { k: k, at: Date.now(), min: st.live && st.live.k === k ? st.live.min : null, got: st.live && st.live.k === k ? st.live.got : 0 };
    var routes = oasaRoutes[code] ? Promise.resolve(oasaRoutes[code]) :
      oasa("getRoutesForStop", code).then(function (j) { return (oasaRoutes[code] = X.normOasaRoutes(j, LANG)); }, function () { return {}; });
    Promise.all([oasa("getStopArrivals", code), routes]).then(function (r) {
      if (goSt !== st || !st.live || st.live.k !== k) return;
      st.live.min = X.oasaLiveFor(X.normOasaArrivals(r[0], r[1]), l.line, l.t0, Date.now());
      st.live.got = Date.now();
      st.sig = ""; goTick();
    }, function () {});
  }
  // The departure Go counts with: live when OASA knows it.
  function goDep(l) {
    var lv = goSt && goSt.live;
    if (lv && lv.min != null && lv.k.split("|")[1] === String(l.t0) && Date.now() - lv.got < 120000) return lv.got + lv.min * 60000;
    return null;
  }
  function goAlertText(g) {
    if (g.phase === "done") return t("go.done");
    if (g.alert === "board") return t("go.board");
    if (g.alert === "near") return t("go.near", { s: g.leg.to.name });
    if (g.alert === "off") return t("go.off", { s: g.leg.to.name });
    return "";
  }
  function isRail(mode) { return /SUBWAY|METRO|RAIL|TRAIN|TRAM|LIGHT|FUNICULAR/.test(String(mode || "")); }
  // Where the person goes after getting off this ride.
  function goToward(g) {
    var legs = goSt.it.legs, n = legs[g.i + 1];
    var p = n ? n.to : legs[legs.length - 1].to;
    return p && isFinite(p.lat) ? [p.lat, p.lon] : null;
  }
  function goExits(g) {
    var l = g.leg;
    if (!l || !l.transit || !isRail(l.mode) || !online()) return;
    var key = l.to.lat.toFixed(4) + "," + l.to.lon.toFixed(4);
    if (exitCache[key]) return;
    var q = X.exitsQuery(l.to.lat, l.to.lon);
    if (!q) return;
    exitCache[key] = "busy";
    fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: "data=" + encodeURIComponent(q),
      headers: { "Content-Type": "application/x-www-form-urlencoded" } })
      .then(function (r) { if (!r.ok) throw new Error("http"); return r.json(); })
      .then(function (j) { exitCache[key] = X.normExits(j); if (goSt) { goSt.sig = ""; goTick(); } })
      .catch(function () { delete exitCache[key]; });
  }
  function goExitOf(g) {
    var l = g.leg;
    if (!l || !l.transit) return null;
    var list = exitCache[l.to.lat.toFixed(4) + "," + l.to.lon.toFixed(4)];
    return Array.isArray(list) ? X.bestExit(list, goToward(g), !!prefs.step) : null;
  }
  function renderGo() {
    var it = goSt.it, g = goStep();
    panel.appendChild(header(t("go.title") + " · " + t("go.arr", { t: X.hhmm(it.t1) }), function () { goStop(true); go({ v: "itin", i: view.i != null ? view.i : 0 }); }));
    var body = el("div", "osm-body trn-body trn-go-body");
    var card = el("div", "trn-go-card " + (g ? g.phase + (g.alert ? " " + g.alert : "") : ""));
    card.setAttribute("role", "status");
    card.setAttribute("aria-live", "polite");
    var now = Date.now(), l = g && g.leg;
    function line(cls, text) { if (text) card.appendChild(el("div", cls, text)); }
    if (!g || g.phase === "done") line("trn-go-big", t("go.done"));
    else if (g.phase === "walk") {
      line("trn-go-big", "🚶 " + t("go.walk", { s: l.to.name || placeName(to) }));
      if (g.m != null) line("trn-go-sub", fmtM(g.m) + " · " + X.walkMin(g.m) + " " + t("min"));
      var ld = g.next ? goDep(g.next) : null, cv = g["catch"];
      if (ld != null && g.m != null) cv = X.catchVerdict(ld, now, X.walkMin(g.m));
      if (cv) line("trn-go-catch " + cv, t("go.catch." + cv, { l: g.next.line || X.emojiOf(g.next.mode), t: X.hhmm(ld != null ? ld : g.next.t0) }));
      if (ld != null) line("trn-go-live", Math.round((ld - now) / 60000) < 1 ? t("go.live.now") : t("go.live", { m: Math.round((ld - now) / 60000) }));
    } else if (g.phase === "wait") {
      line("trn-go-big", X.emojiOf(l.mode) + " " + t("go.wait", { l: l.line || "", h: l.headsign || l.to.name }));
      var mins = Math.ceil((l.t0 - now) / 60000);
      line("trn-go-sub", (mins <= 0 ? t("go.dep.now", { t: X.hhmm(l.t0) }) : t("go.dep", { m: mins, t: X.hhmm(l.t0) })) +
        " · " + l.from.name + (l.from.track ? " · " + t("track", { t: l.from.track }) : ""));
      var lw = goDep(l), cw = g["catch"];
      if (lw != null) {
        line("trn-go-live", Math.round((lw - now) / 60000) < 1 ? t("go.live.now") : t("go.live", { m: Math.round((lw - now) / 60000) }));
        if (g.m != null && g.m > 80) cw = X.catchVerdict(lw, now, X.walkMin(g.m));
      }
      if (cw) line("trn-go-catch " + cw, t("go.catch." + cw, { l: l.line || X.emojiOf(l.mode), t: X.hhmm(lw != null ? lw : l.t0) }));
      if (g.alert === "board" || (lw != null && lw - now <= 120000)) line("trn-go-alert", t("go.board"));
      // T9: quests at the stop while you wait (Go keeps running behind them)
      var waitMs = (lw != null ? lw : l.t0) - now;
      if (waitMs >= 180000 && (g.m == null || g.m <= 80) && window.__orosMapsQuests && window.__orosMapsQuests.setMode) {
        var qb = button("🧩 " + t("go.quests"), "osm-mini trn-go-quests", function () {
          map.setView([l.from.lat, l.from.lon], 18);
          window.__orosMapsQuests.setMode(true);
        });
        card.appendChild(qb);
      }
    } else {
      line("trn-go-big", X.emojiOf(l.mode) + " " + t("go.ride", { l: l.line || "", h: l.headsign || l.to.name }));
      line("trn-go-sub", (g.left === 1 ? t("go.left1") : t("go.leftN", { n: g.left })) + " · " + t("go.offat", { s: l.to.name, t: X.hhmm(l.t1) }));
      if (g.alert) line("trn-go-alert", goAlertText(g));
    }
    var ex = g && (g.phase === "ride" || g.phase === "wait") ? goExitOf(g) : null;
    if (ex) {
      var nm = [ex.ref ? t("go.exit.n", { r: ex.ref }) : "", ex.name].filter(Boolean).join(" · ") || "🚪";
      line("trn-go-exit", "🚪 " + t("go.exit", { x: nm }) + (ex.wheel === "yes" ? " · ♿ " + t("go.exit.step") : ""));
    }
    body.appendChild(card);
    if (!goSt.pos) body.appendChild(el("p", "osm-small", t("go.nopos")));
    // the rest of the trip
    var rest = it.legs.slice(g ? g.i + 1 : it.legs.length);
    if (rest.length) {
      body.appendChild(el("h4", "trn-go-then", t("go.then")));
      var ul = el("ul", "trn-go-rest");
      rest.forEach(function (x) {
        ul.appendChild(el("li", "", X.hhmm(x.t0) + " " + X.emojiOf(x.mode) + " " +
          (x.transit ? (x.line || "") + " → " + (x.headsign || x.to.name) + " · " + x.from.name : t("go.walk", { s: x.to.name || placeName(to) }))));
      });
      body.appendChild(ul);
    }
    var row = el("div", "osm-actions");
    row.appendChild(button(t("go.stop"), "osm-btn trn-go-stop", function () { goStop(false); }));
    body.appendChild(row);
    body.appendChild(el("p", "osm-small", t("go.note")));
    panel.appendChild(body);
  }

  function itinName(it) {
    return (from ? placeName(from) : "") + " → " + (to ? placeName(to) : "") + " " + X.hhmm(it.t0);
  }
  function shareItin(it) {
    var txt = X.itinText(it, { walk: t("walk"), min: t("min"), to: t("to.word") });
    var link = H.transitLink && plan.at ? H.transitLink(plan.at.from, { lat: plan.at.to.lat, lon: plan.at.to.lon, name: to && to.name || "" }) : "";
    var all = itinName(it) + "\n" + txt + (link ? "\n" + link : "");
    if (navigator.share) {
      navigator.share({ title: itinName(it), text: all }).catch(function () {});
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(all).then(function () { toast(t("copied")); }, function () { toast(t("save.no")); });
    }
  }
  function saveItin(it) {
    var apiT = window.__orosMapsTracks, T = window.OrosMapsTracks;
    var tr = X.itinTrack(it, itinName(it));
    if (!apiT || !T || typeof apiT.importText !== "function" || !tr) { toast(t("save.no")); return; }
    Promise.resolve(apiT.importText(T.writeGpx(tr), "transit.gpx")).then(function (e) {
      toast(t(e ? "saved" : "save.no"));
    }, function () { toast(t("save.no")); });
  }

  function renderBoard() {
    panel.appendChild(header(board.name || t("board"), function () { go({ v: "plan" }); }));
    var body = el("div", "osm-body trn-body");
    var top = el("div", "trn-row");
    top.appendChild(el("span", "osm-small", board.at ? t("board.updated", { t: X.hhmm(board.at) }) : ""));
    top.appendChild(button(t("board.refresh"), "osm-mini trn-refresh", function () { loadBoard(false); }));
    body.appendChild(top);
    if (board.walk != null) body.appendChild(el("p", "osm-small trn-walkhere", t("walk.here", { m: board.walk })));
    else if (board.lat != null && H.locate) body.appendChild(button(t("howfar"), "osm-mini trn-howfar", askWalk));
    if (board.near.length > 1) {
      // Minutes on foot from the person, only when where they are is known.
      var me = H.knownPos ? H.knownPos() : null;
      var nb = el("div", "trn-near");
      nb.appendChild(el("span", "osm-small trn-near-h", t(me ? "near.other" : "near.other0")));
      board.near.forEach(function (n) {
        var w = me ? X.walkMin(X.distM(me[0], me[1], n.s.lat, n.s.lon)) : null;
        var on = n.s.id === board.id;
        var b = button(n.s.name || n.s.id, "osm-mini trn-near-b" + (on ? " on" : ""), function () {
          if (!on) openBoard(n.s.id, n.s.name, n.s, board.near);
        });
        if (w != null) b.appendChild(el("span", "trn-near-w", t("near.walk", { m: w })));
        if (on) b.setAttribute("aria-current", "true");
        nb.appendChild(b);
      });
      body.appendChild(nb);
    }
    renderOasa(body);
    var liveOnly = board.oasa && board.oasa.rows.length;
    if (board.err) { if (!liveOnly) body.appendChild(el("p", "osm-hint trn-msg", board.err)); }
    else if (board.busy && !board.rows.length) { if (!liveOnly) body.appendChild(el("p", "osm-hint trn-msg", t("finding"))); }
    else if (!board.rows.length && !liveOnly) body.appendChild(el("p", "osm-hint trn-msg", t("board.empty")));
    var ul = el("ul", "osm-list trn-board");
    board.rows.forEach(function (r) {
      var li = el("li", "trn-dep" + (r.cancelled ? " cancelled" : ""));
      var tm = el("span", "trn-dep-t");
      tm.appendChild(el("b", "", X.hhmm(r.t)));
      if (r.rt) {
        var d = X.delayMin(r.t, r.sched);
        tm.appendChild(el("span", "trn-rt" + (d > 0 ? " late" : ""), d ? delayText(d) : t("live")));
      }
      else tm.appendChild(el("span", "trn-src" + (r.src === "est" ? " est" : ""), t(r.src === "est" ? "src.est" : "src.sched")));
      li.appendChild(tm);
      if (r.pat != null && board.hit) {
        li.classList.add("trn-dep-pk");
        li.tabIndex = 0;
        li.setAttribute("role", "button");
        var openT = function () { openTrip(r.pat, r.trip, r.day); };
        li.addEventListener("click", openT);
        li.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openT(); } });
      }
      li.appendChild(badge(r));
      var hs = el("span", "trn-dep-h", r.headsign || "");
      li.appendChild(hs);
      if (r.cancelled) li.appendChild(el("span", "trn-cancel", t("cancelled")));
      else { var cb = catchBadge(r.t); if (cb) li.appendChild(cb); }
      if (r.track) li.appendChild(el("span", "trn-dep-tr", r.track));
      ul.appendChild(li);
    });
    body.appendChild(ul);
    if (board.next && board.rows.length) body.appendChild(button(t("later"), "osm-mini trn-more", function () { loadBoard(true); }));
    if (board.lines.length && board.hit) {
      var lb = button(t("lines", { n: board.lines.length }), "osm-mini trn-lines-b", function () { board.showLines = !board.showLines; render(); });
      lb.setAttribute("aria-expanded", board.showLines ? "true" : "false");
      body.appendChild(lb);
      if (board.showLines) {
        var lw = el("div", "trn-lines");
        board.lines.forEach(function (l) {
          var b = button("", "trn-line-b", function () { openLine(l.pat); });
          b.appendChild(badge({ g: X.groupOf(l.mode), mode: l.mode, line: l.line, color: l.color, textColor: X.textOn(l.color, l.textColor) }));
          b.appendChild(el("span", "trn-dep-h", l.headsign || ""));
          lw.appendChild(b);
        });
        body.appendChild(lw);
      }
    }
    if (board.rows.length || (board.oasa && board.oasa.rows.length)) body.appendChild(el("p", "osm-small trn-srcnote", t("src.note")));
    if (board.src === "pack" && board.srcPack) {
      body.appendChild(el("p", "osm-small trn-pknote", t(online() ? "src.pack" : "offline.pack", { p: pkName(board.srcPack) })));
      pkCredit(body, board.srcPack);
    }
    hooks("trnBoard", body, board.lat != null ? { lat: board.lat, lon: board.lon, walk: board.walk } : null);
    credit(body);
    if (board.oasa) body.appendChild(el("p", "osm-small trn-credit", t("credit.oasa")));
    panel.appendChild(body);
  }

  // ---------- a trip and the packs list (T2) ----------
  function pkCredit(body, meta) {
    var l = meta && meta.licence;
    if (!l || !l.by) return;
    var p = el("p", "osm-small trn-credit");
    p.appendChild(document.createTextNode(t("credit.pack", { by: l.by }) + " · "));
    if (/^https:\/\//.test(l.url || "")) {
      var a = el("a", "", l.id || "");
      a.href = l.url; a.target = "_blank"; a.rel = "noopener";
      p.appendChild(a);
    } else p.appendChild(document.createTextNode(l.id || ""));
    body.appendChild(p);
  }
  function openTrip(pat, trip, day) {
    if (!board.hit) return;
    go({ v: "trip", pat: pat, trip: trip, day: day });
  }
  // A line from the stop: its next trip from here (or its first today).
  function openLine(pat) {
    var hit = board.hit;
    if (!hit) return;
    var next = PK.departures(hit.P, hit.i, Date.now(), { n: 400, hours: 24 }).filter(function (r) { return r.pat === pat; })[0];
    if (next) openTrip(pat, next.trip, next.day);
    else openTrip(pat, 0, PK.localYmd(Date.now()));
  }
  function renderTrip() {
    var hit = board.hit, P = hit && hit.P, p = P && P.pats[view.pat];
    if (!p) { go({ v: "stop" }); return; }
    var L0 = PK.linesAt(P, p.s[0]).filter(function (l) { return l.pat === view.pat; })[0] ||
      { line: P.routes.short[p.r] || "", mode: PK.modeOfType(P.routes.type[p.r]), color: "", textColor: "" };
    var stops = PK.tripStops(P, view.pat, view.trip, view.day);
    panel.appendChild(header((L0.line ? L0.line + " · " : "") + (p.h || ""), function () { go({ v: "stop" }); }));
    var body = el("div", "osm-body trn-body");
    var est = PK.isEstimate(P, stops.length ? stops[0].t : Date.now());
    body.appendChild(el("p", "osm-small trn-trip-src", t(est ? "trip.est" : "trip.sched")));
    var ul = el("ol", "osm-list trn-trip");
    var here = PK.stopIndex(P, P.stops.id[hit.i]);
    var kids = (P.kids[here] || []).concat([here]);
    stops.forEach(function (s) {
      var li = el("li", "trn-trip-s" + (kids.indexOf(s.i) >= 0 ? " here" : ""));
      li.appendChild(el("b", "trn-dep-t", X.hhmm(s.t)));
      li.appendChild(el("span", "trn-dep-h", s.name));
      if (kids.indexOf(s.i) >= 0) li.setAttribute("aria-current", "true");
      li.addEventListener("click", function () { map.setView([s.lat, s.lon], Math.max(map.getZoom(), 16)); });
      ul.appendChild(li);
    });
    body.appendChild(ul);
    pkCredit(body, P.meta);
    panel.appendChild(body);
    // the trip on the map (stop to stop: packs carry no shapes yet)
    itinLayer.clearLayers();
    var pts = stops.map(function (s) { return [s.lat, s.lon]; });
    if (pts.length > 1) {
      var col = "#" + (L0.color || X.GROUP_COLOR[X.groupOf(L0.mode)] || "6d4aff");
      itinLayer.addLayer(L.polyline(pts, { color: "#ffffff", weight: 8, opacity: 0.9, lineCap: "round" }));
      itinLayer.addLayer(L.polyline(pts, { color: col, weight: 5, opacity: 1, lineCap: "round", className: "trn-leg trn-trip-line" }));
      stops.forEach(function (s) {
        itinLayer.addLayer(L.circleMarker([s.lat, s.lon], { radius: 4, color: col, weight: 2, fillColor: "#fff", fillOpacity: 1, className: "trn-stop-dot" })
          .bindTooltip(s.name || "", { direction: "top" }));
      });
      if (!view.fitted) { view.fitted = true; fitTo(L.latLngBounds(pts), 16); }
    }
  }
  function renderPacks(body) {
    var box = el("div", "trn-pk");
    box.appendChild(el("h4", "trn-pk-h", t("pk.title")));
    if (!pkSupported()) {
      box.appendChild(el("p", "osm-small", t("pk.nostore")));
      body.appendChild(box);
      return;
    }
    box.appendChild(el("p", "osm-small", t("pk.intro")));
    var list = pk.list ? pk.list.slice() : [];
    Object.keys(pk.have).forEach(function (id) {
      if (!list.some(function (e) { return e.id === id; })) list.push(Object.assign({ id: id, gone: !!pk.list }, pk.have[id]));
    });
    if (!list.length) {
      box.appendChild(el("p", "osm-small", t(online() ? (pk.list ? "pk.empty" : "finding") : "pk.none")));
      body.appendChild(box);
      return;
    }
    var today = PK.localYmd(Date.now());
    var ul = el("ul", "osm-list trn-pk-list");
    list.forEach(function (e) {
      var h = pk.have[e.id], li = el("li", "trn-pk-i");
      li.appendChild(el("b", "", pkName(e) || e.id));
      var info = h ? t("pk.have", { d: fmtYmd(h.valid && h.valid.to) }) : fmtSize(e.bytes || 0);
      li.appendChild(el("span", "osm-small trn-pk-meta", info));
      var v = (h || e).valid || {};
      if (v.to && v.to < today) li.appendChild(el("span", "osm-small trn-pk-est", t("pk.est", { d: fmtYmd(v.to) })));
      if (pk.err[e.id]) li.appendChild(el("span", "osm-small trn-pk-err", pk.err[e.id]));
      var row = el("div", "trn-row");
      if (pk.busy[e.id]) row.appendChild(el("span", "osm-small", t("pk.busy")));
      else if (!h && !e.gone && e.url) row.appendChild(button(t("pk.get", { s: fmtSize(e.bytes) }), "osm-mini primary trn-pk-get", function () { pkGet(e, false); }));
      else if (h && e.url && h.sha256 !== e.sha256) row.appendChild(button(t("pk.upd", { s: fmtSize(e.bytes) }), "osm-mini trn-pk-upd", function () { pkGet(e, false); }));
      if (h && !pk.busy[e.id]) row.appendChild(button(t("pk.del"), "osm-mini trn-pk-del", function () { pkDel(e.id); }));
      li.appendChild(row);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    body.appendChild(box);
  }

  // ---------- map picks ----------
  map.on("click", function (e) {
    if (!modeOn || !picking || !e || !e.latlng) return;
    var p = { lat: e.latlng.lat, lon: e.latlng.lng, name: "" };
    if (picking === "home" || picking === "work") { var k = picking; picking = ""; setSaved(k, p); return; }
    if (picking === "from") from = p; else to = p;
    picking = "";
    nameLater(p);
    changed();
  });
  function useEnds(ends) {
    function copy(p) {
      if (!p) return null;
      if (p.me) return { me: true, name: t("me") };
      return isFinite(p.lat) && isFinite(p.lon) ? { lat: p.lat, lon: p.lon, name: p.name || "" } : null;
    }
    from = copy(ends.from) || { me: true, name: t("me") };
    to = copy(ends.to);
    changed();
  }

  // ---------- mode ----------
  window.addEventListener("oros-maps-mode", function (e) {
    if (modeOn && e.detail !== "transit") setMode(false, true);
  });
  // keepGo (T9): another sheet opened (quests while you wait): Go keeps
  // running with its alerts and its layer, and comes back with the button.
  function setMode(on, keepGo) {
    if (on && !modeOn) {
      try { window.dispatchEvent(new CustomEvent("oros-maps-mode", { detail: "transit" })); } catch (e) {}
    }
    modeOn = !!on;
    document.body.classList.toggle("osm-mode", modeOn);
    if (modeBtn) { modeBtn.classList.toggle("on", modeOn); modeBtn.classList.toggle("going", !modeOn && !!goSt); modeBtn.setAttribute("aria-pressed", modeOn ? "true" : "false"); }
    if (modeOn) {
      itinLayer.addTo(map); stopsLayer.addTo(map); liveLayer.addTo(map);
      panel.hidden = false;
      if (!from) from = { me: true, name: t("me") };
      loadStops();
      liveTimers(!!prefs.live);
      leaveTick(true);
      if (prefs.live) loadLive(true);
      if (prefs.share) loadShare();
      // the device's timetables, and tonight's builds when online
      pkLoad().then(function () { return pkManifest(false); }).then(function () { if (modeOn) render(); });
      render();
    } else {
      picking = "";
      paintItin(null);
      map.removeLayer(itinLayer); map.removeLayer(stopsLayer); map.removeLayer(liveLayer);
      stopsLayer.clearLayers(); stopsBox = null; clearLive();
      liveTimers(false); boardTimerOn(false); leaveTick(false);
      if (!keepGo) goStop(true);
      busLayer.clearLayers(); map.removeLayer(busLayer);
      shareLayer.clearLayers(); map.removeLayer(shareLayer);
      isoLayer.clearLayers(); map.removeLayer(isoLayer); iso.on = false;
      placesEdit = false;
      planSeq++; boardSeq++;
      plan.busy = false; board.busy = false;
      if (!(keepGo && goSt)) view = { v: "plan" };
      panel.hidden = true;
      document.body.classList.toggle("osm-mode", document.querySelectorAll(".osm-sheet:not([hidden])").length > 0);
    }
    setH();
  }
  // From the route bar, a shared link or the long-press menu.
  function openWith(f, tt) {
    from = f && (f.me || (isFinite(f.lat) && isFinite(f.lon))) ? (f.me ? { me: true, name: t("me") } : { lat: f.lat, lon: f.lon, name: f.name || "" }) : { me: true, name: t("me") };
    to = tt && isFinite(tt.lat) && isFinite(tt.lon) ? { lat: tt.lat, lon: tt.lon, name: tt.name || "" } : null;
    nameLater(from); nameLater(to);
    if (!modeOn) setMode(true);
    view = { v: "plan" };
    changed();
  }

  var moveTimer = null;
  map.on("moveend", function () {
    if (!modeOn) return;
    clearTimeout(moveTimer);
    moveTimer = setTimeout(function () {
      loadStops();
      if (prefs.share) loadShare();
      if (prefs.live) { loadLive(true); if (view.v === "plan") render(); }
    }, 400);
  });

  var ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14"/><path d="M8 21l2-4"/><path d="M16 21l-2-4"/><circle cx="8.5" cy="14" r="0.6" fill="currentColor"/><circle cx="15.5" cy="14" r="0.6" fill="currentColor"/></svg>';
  function boot() {
    panel = el("aside", "osm-sheet trn-sheet");
    panel.id = "trn-panel";
    panel.hidden = true;
    panel.setAttribute("aria-label", t("title"));
    document.body.appendChild(panel);
    try { new ResizeObserver(setH).observe(panel); } catch (e) {}
    var controls = document.getElementById("controls");
    if (controls) {
      modeBtn = el("button", "");
      modeBtn.id = "trn-btn";
      modeBtn.type = "button";
      modeBtn.title = t("btn");
      modeBtn.setAttribute("aria-label", t("btn"));
      modeBtn.setAttribute("aria-pressed", "false");
      modeBtn.innerHTML = ICON;
      modeBtn.addEventListener("click", function () { setMode(!modeOn); });
      controls.insertBefore(modeBtn, document.getElementById("plan-btn") ? document.getElementById("plan-btn").nextSibling : null);
    }
    if (Array.isArray(H.ctxItems)) {
      H.ctxItems.push(function (place) {
        return { icon: ICON.replace(/18/g, "14"), label: t("ctx.to"), run: function () { openWith({ me: true }, place); } };
      });
      H.ctxItems.push(function (place) {
        return { icon: ICON.replace(/18/g, "14"), label: t("ctx.board"), run: function () { boardNear(place.lat, place.lon); } };
      });
    }
    H.openTransit = openWith;
    // Today's trip row (maps/today.js): { transit: { from, to } }
    var prevOpenAt = window.__orosOpenAt;
    window.__orosOpenAt = function (target) {
      if (target && target.transit && typeof target.transit === "object") { openWith(target.transit.from, target.transit.to); return; }
      if (typeof prevOpenAt === "function") prevOpenAt(target);
    };
    if (H.pendingTarget && H.pendingTarget.transit) { var pt = H.pendingTarget; H.pendingTarget = null; openWith(pt.transit.from, pt.transit.to); }
    if (H.pendingTransit) { var p = H.pendingTransit; H.pendingTransit = null; openWith(p.from, p.to); }
  }

  window.__orosMapsTransit = {
    open: openWith, close: function () { setMode(false); }, setMode: setMode,
    refresh: function () { render(); },
    board: openBoard, boardNear: boardNear, search: search,
    // T9 (quests): bus stops of the timetables on this device around a point
    packStops: function (lat, lon, radius) {
      return pkLoad().then(function () {
        var out = [];
        pkOpenList().forEach(function (P) {
          if (!/-bus$/.test(P.id || "")) return;
          PK.nearStops(P, lat, lon, 400, Math.min(1500, radius || 500)).forEach(function (st) { out.push({ id: st.id, name: st.name, lat: st.lat, lon: st.lon, pack: P.id }); });
        });
        return out;
      }, function () { return []; });
    },
    state: function () {
      var gs = goStep();
      return { on: modeOn, view: view.v, from: from, to: to, its: plan.its.length, err: plan.err,
        iso: iso.on ? iso.n : -1,
        go: gs ? { phase: gs.phase, i: gs.i, left: gs.left, alert: gs.alert, catch: gs["catch"] } : null,
        board: board.rows.length, oasa: board.oasa ? board.oasa.rows.length : -1, stops: stopsLayer.getLayers().length, live: liveLayer.getLayers().length, ver: X.API_VERSIONS[verIdx] };
    }
  };
  boot();
})();
