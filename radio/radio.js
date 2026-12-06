// ============================================================
// orOS Radio — v0.2 (Wave 2)
// Shell-hosted audio (survives app close) + Media Session API
// + Sleep Timer. Single IIFE (FIX-W2-0).
// Model: RADIO v1 { ver, favorites[], deleted{} }
// Slice: oros-radio-data · Recents: device-local
// ============================================================

var SCRIPT_V = "";
(function(){ var m=(document.currentScript && document.currentScript.src||"").match(/[?&]v=([^&#]+)/);
  SCRIPT_V=m?m[1]:""; console.log("radio.js v"+(SCRIPT_V||"?")+" boot"); })();

(function(){
"use strict";
// Q6 CSP: no inline handlers. A logo marked data-drop-on-error removes
// itself when it fails to load (error does not bubble: capture phase).
document.addEventListener("error", function(e){
  var t = e.target;
  if(t && t.tagName === "IMG" && t.hasAttribute("data-drop-on-error")) t.remove();
}, true);

/* ===== CONFIG ===== */

var RADIO_VERSION = 1;
var STORAGE_KEY   = "oros-radio-data";     // synced slice
var RECENTS_KEY   = "oros-radio-recents"; // device-local, never synced
var RECENTS_CAP   = 20;
var CACHE_TTL_MS  = 30 * 60 * 1000;
var CACHE_PREFIX  = "oros-radio-cache:";
// RX-NET (5.21.01): stale entries are kept this long as a fallback for
// when the directory can't be reached (VPN, slow DNS, a dead mirror).
var CACHE_STALE_MS = 7 * 24 * 60 * 60 * 1000;
// radio-browser.info runs community mirrors that come and go (its docs
// say the names may change). all.api.* is the round-robin name that
// always points at a live one, so it is the last resort.
var RB_MIRRORS    = [
  "https://de1.api.radio-browser.info",
  "https://de2.api.radio-browser.info",
  "https://fi1.api.radio-browser.info",
  "https://nl1.api.radio-browser.info",
  "https://at1.api.radio-browser.info",
  "https://all.api.radio-browser.info"
];
var RB_STAGGER_MS = 2500;   // a slow mirror gets company after this
var RB_CEILING_MS = 12000;  // hard ceiling for one mirror request
var SLEEP_PRESETS = [15, 30, 60, 90];
var RT = window.OrosRadioTools || null;   // radio/tools.js (wave 42)
var SLEEP_TICK_MS = 15000; // battery rule: purpose-sized, self-clearing

/* ===== I18N (inline STRINGS — Bible Part VI) ===== */

var STRINGS = {
  en: {
    "tab.countries":  "Countries",
    "tab.genres":     "Genres",
    "tab.favorites":  "Favorites",
    "tab.recents":    "Recent",
    "view.countries": "Browse by Country",
    "view.genres":    "Browse by Genre",
    "view.favorites": "Your Favorites",
    "view.recents":   "Recently Played",
    "search.ph":      "Search stations…",
    "search.results": "Results for",
    "noresults":      "No stations found",
    "nofavorites":    "No favorites yet — tap the heart on any station",
    "norecents":      "Nothing here yet — start listening",
    "stations":       "stations",
    "play":           "Play",
    "pause":          "Pause",
    "favorite":       "Add to favorites",
    "unfavorite":    "Remove from favorites",
    "fav.added":      "Added to favorites",
    "fav.removed":    "Removed from favorites",
    "err.stream":     "Stream unavailable",
    "err.insecure":   "Unencrypted (http) stream only, not played",
    "buffering":      "Buffering…",
    "offline.hint":   "Offline — showing last known data. Playback needs a connection.",
    "sleep.title":    "Sleep timer",
    "sleep.off":      "Turn off",
    "sleep.set":      "Playback stops after {n} min",
    "sleep.remaining":"{n} min left",
    "sleep.stopped":  "Playback stopped — sleep timer",
    "stop":           "Stop",
    "tab.discover":   "Discover",
    "view.discover":  "Top Stations Worldwide",
    "tab.languages":  "Languages",
    "view.languages": "Browse by Language",
    "disc.label":     "Which stations",
    "disc.top":       "Top",
    "disc.trend":     "Trending now",
    "disc.fresh":     "New or updated",
    "disc.random":    "Random",
    "view.trend":     "Trending Now Worldwide",
    "view.fresh":     "Recently Added or Updated",
    "view.random":    "Random Stations from Around the World",
    "more.stations":  "More stations",
    "more.random":    "Draw more",
    "more.loading":   "Loading…",
    "tab.map":        "Map",
    "view.map":       "Stations on the Map",
    "map.near":       "Near me",
    "map.near.tip":   "Show stations near you (your position is asked once, rounded to about 11 km and not saved)",
    "map.near.wait":  "Finding your area…",
    "map.near.err":   "Your position isn't available. Move the map by hand.",
    "map.count":      "{n} stations here. Tap a dot to play it.",
    "map.none":       "No stations with a location here. Move or zoom out.",
    "map.err":        "The map could not load.",
    "random":         "Surprise me",
    "random.hint":    "Play a random top station",
    "catalog.err":    "The station directory isn't answering right now — favorites and recent stations still play.",
    "sleep.min":      "{n} min",
    "recents.clear":  "Clear recent stations",
    "recents.cleared":"Recent stations cleared",
    "undo":           "Undo",
    "sleep.fade":     "The sound fades out during the last minute.",
    "more":           "More: record, wake-up alarm, song history",
    "more.title":     "Station tools",
    "now.playing":    "Now playing",
    "now.none":       "This station does not say what it plays.",
    "now.wait":       "Looking for the song title…",
    "hist.open":      "Song history",
    "hist.title":     "What was playing",
    "hist.empty":     "No songs yet. Titles appear here while you listen to stations that announce them.",
    "hist.clear":     "Clear history",
    "hist.note":      "Kept on this device only.",
    "rec.start":      "Record",
    "rec.stop":       "Stop recording",
    "rec.on":         "Recording",
    "rec.saved":      "Recording saved in Files: {p}",
    "rec.failed":     "The recording could not be saved.",
    "rec.err.cors":   "This station does not allow recording from a browser.",
    "rec.err.format": "This kind of stream cannot be recorded.",
    "rec.err.nofs":   "The orOS disk is not available.",
    "rec.err.http":   "The stream did not answer.",
    "rec.err.busy":   "A recording is already running.",
    "rec.note":       "Recordings go to Files › Radio. For your own personal use only: do not share or publish them.",
    "rec.limit":      "Recording stopped at its limit and was saved.",
    "wake.title":     "Wake up to this station",
    "wake.time":      "Time",
    "wake.repeat":    "Repeat",
    "wake.once":      "Once",
    "wake.daily":     "Every day",
    "wake.set":       "Set alarm",
    "wake.done":      "Alarm set for {t}: {s}",
    "wake.label":     "Radio: {s}",
    "wake.list":      "Wake-up alarms",
    "wake.remove":    "Remove",
    "wake.gone":      "(alarm deleted in Time)",
    "wake.link":      "Or play this station with an alarm from Time:",
    "wake.linkBtn":   "Use",
    "wake.note":      "The station plays, softly at first, when the alarm rings while orOS is open. Alarms live in the Time app.",
    "wake.noalarms":  "Alarms are not available here.",
    "close":          "Close",
    "set.btn":        "Radio settings",
    "set.title":      "Radio settings",
    "set.fav":        "Favourite stations: {n} (they sync to your other devices)",
    "set.rec":        "Recent stations on this device: {n}",
    "set.cache":      "Clear saved station lists",
    "set.cacheNote":  "Radio keeps the directory's lists for a few hours so they open fast and work offline. Your favourites stay.",
    "set.cacheDone":  "Saved station lists cleared",
    "set.more":       "Recording, the wake-up alarm and the song history are in ⋯ on the player bar while a station plays.",
    "set.lb":         "Send the songs stations name to ListenBrainz",
    "set.lbNote":     "With the ListenBrainz account of Music (its settings), on this device. A song counts once it played a minute.",
    "set.lbNone":     "Add your ListenBrainz account in Music's settings first.",
    "find.btn":       "Find this song in Music",
    "imp.btn":        "Import stations",
    "imp.tip":        "Add favourites from an M3U, PLS, XSPF or CSV list (RadioDroid exports too)",
    "imp.title":      "Import stations",
    "imp.src":        "From: {s}",
    "imp.csv":        "a CSV list",
    "imp.count":      "Stations in the file: {n} · new: {a} · already in your favourites: {h}",
    "imp.skipped":    "Skipped: {n}",
    "imp.why.http":   "http only: orOS plays encrypted (https) streams only",
    "imp.why.bad":    "not a stream address",
    "imp.why.playlist":"a link to another playlist, not a stream",
    "imp.why.have":   "already in your favourites",
    "imp.why.dup":    "listed twice in the file",
    "imp.more":       "… and {n} more",
    "imp.upgrade":    "Try the http-only stations ({n}) over https (many servers answer both; those that don't won't play)",
    "imp.keep":       "Imported stations join your favourites; nothing you have changes.",
    "imp.priv":       "The file is read on this device only and is never uploaded.",
    "imp.none":       "Nothing new to import.",
    "imp.go":         "Import",
    "imp.cancel":     "Cancel",
    "imp.done":       "Imported {n} stations",
    "imp.undone":     "Import undone",
    "imp.bad":        "Radio can't read this file. Use an M3U, M3U8, PLS, XSPF or CSV station list.",
    "imp.big":        "This file is too large to import.",
    "imp.empty":      "No stations found in this file.",
    "viz.btn":        "Light show"
  },
  el: {
    "tab.countries":  "Χώρες",
    "tab.genres":     "Είδη",
    "tab.favorites":  "Αγαπημένα",
    "tab.recents":    "Πρόσφατα",
    "view.countries": "Αναζήτηση ανά Χώρα",
    "view.genres":    "Αναζήτηση ανά Είδος",
    "view.favorites": "Τα Αγαπημένα σου",
    "view.recents":   "Πρόσφατα",
    "search.ph":      "Αναζήτηση σταθμών…",
    "search.results": "Αποτελέσματα για",
    "noresults":      "Δεν βρέθηκαν σταθμοί",
    "nofavorites":    "Δεν υπάρχουν αγαπημένα — πάτα την καρδιά σε κάποιο σταθμό",
    "norecents":      "Τίποτα εδώ ακόμα — άρχισε να ακούς",
    "stations":       "σταθμοί",
    "play":           "Αναπαραγωγή",
    "pause":          "Παύση",
    "favorite":       "Προσθήκη στα αγαπημένα",
    "unfavorite":     "Αφαίρεση από τα αγαπημένα",
    "fav.added":      "Προστέθηκε στα αγαπημένα",
    "fav.removed":    "Αφαιρέθηκε από τα αγαπημένα",
    "err.stream":     "Μη διαθέσιμο stream",
    "err.insecure":   "Μόνο μη κρυπτογραφημένο stream (http), δεν παίζεται",
    "buffering":      "Φόρτωση…",
    "offline.hint":   "Εκτός σύνδεσης — εμφανίζονται τα τελευταία γνωστά. Η αναπαραγωγή απαιτεί σύνδεση.",
    "sleep.title":    "Χρονοδιακόπτης ύπνου",
    "sleep.off":      "Απενεργοποίηση",
    "sleep.set":      "Η αναπαραγωγή σταματά σε {n} λεπτά",
    "sleep.remaining":"απομένουν {n} λεπτά",
    "sleep.stopped":  "Η αναπαραγωγή σταμάτησε — χρονοδιακόπτης ύπνου",
    "stop":           "Διακοπή",
    "tab.discover":   "Ανακάλυψη",
    "view.discover":  "Κορυφαίοι σταθμοί παγκοσμίως",
    "tab.languages":  "Γλώσσες",
    "view.languages": "Αναζήτηση ανά Γλώσσα",
    "disc.label":     "Ποιοι σταθμοί",
    "disc.top":       "Κορυφαίοι",
    "disc.trend":     "Ανεβαίνουν τώρα",
    "disc.fresh":     "Νέοι ή ανανεωμένοι",
    "disc.random":    "Τυχαίοι",
    "view.trend":     "Ανεβαίνουν τώρα παγκοσμίως",
    "view.fresh":     "Πρόσφατα νέοι ή ανανεωμένοι σταθμοί",
    "view.random":    "Τυχαίοι σταθμοί απ' όλο τον κόσμο",
    "more.stations":  "Περισσότεροι σταθμοί",
    "more.random":    "Κι άλλοι τυχαίοι",
    "more.loading":   "Φόρτωση…",
    "tab.map":        "Χάρτης",
    "view.map":       "Σταθμοί στον χάρτη",
    "map.near":       "Κοντά μου",
    "map.near.tip":   "Δείξε σταθμούς κοντά σου (η θέση σου ζητείται μία φορά, στρογγυλεμένη στα 11 χλμ. περίπου, και δεν αποθηκεύεται)",
    "map.near.wait":  "Βρίσκω την περιοχή σου…",
    "map.near.err":   "Η θέση σου δεν είναι διαθέσιμη. Μετακίνησε τον χάρτη με το χέρι.",
    "map.count":      "{n} σταθμοί εδώ. Πάτησε μια κουκκίδα για να παίξει.",
    "map.none":       "Δεν υπάρχουν σταθμοί με τοποθεσία εδώ. Μετακίνησε ή απομάκρυνε τον χάρτη.",
    "map.err":        "Ο χάρτης δεν φόρτωσε.",
    "random":         "Τυχαίος σταθμός",
    "random.hint":    "Παίξε έναν τυχαίο κορυφαίο σταθμό",
    "catalog.err":    "Ο κατάλογος σταθμών δεν απαντά αυτή τη στιγμή — τα αγαπημένα και οι πρόσφατοι σταθμοί παίζουν κανονικά.",
    "sleep.min":      "{n} λεπτά",
    "recents.clear":  "Εκκαθάριση πρόσφατων σταθμών",
    "recents.cleared":"Οι πρόσφατοι σταθμοί εκκαθαρίστηκαν",
    "undo":           "Αναίρεση",
    "sleep.fade":     "Ο ήχος χαμηλώνει σιγά σιγά το τελευταίο λεπτό.",
    "more":           "Περισσότερα: εγγραφή, ξυπνητήρι, ιστορικό τραγουδιών",
    "more.title":     "Εργαλεία σταθμού",
    "now.playing":    "Παίζει τώρα",
    "now.none":       "Αυτός ο σταθμός δεν λέει τι παίζει.",
    "now.wait":       "Αναζήτηση του τίτλου…",
    "hist.open":      "Ιστορικό τραγουδιών",
    "hist.title":     "Τι έπαιζε",
    "hist.empty":     "Δεν υπάρχουν τραγούδια ακόμη. Οι τίτλοι εμφανίζονται εδώ όσο ακούς σταθμούς που τους ανακοινώνουν.",
    "hist.clear":     "Εκκαθάριση ιστορικού",
    "hist.note":      "Μένει μόνο σε αυτή τη συσκευή.",
    "rec.start":      "Εγγραφή",
    "rec.stop":       "Τέλος εγγραφής",
    "rec.on":         "Εγγραφή",
    "rec.saved":      "Η εγγραφή αποθηκεύτηκε στα Αρχεία: {p}",
    "rec.failed":     "Η εγγραφή δεν αποθηκεύτηκε.",
    "rec.err.cors":   "Αυτός ο σταθμός δεν επιτρέπει εγγραφή από browser.",
    "rec.err.format": "Αυτό το είδος stream δεν μπορεί να ηχογραφηθεί.",
    "rec.err.nofs":   "Ο δίσκος του orOS δεν είναι διαθέσιμος.",
    "rec.err.http":   "Το stream δεν απάντησε.",
    "rec.err.busy":   "Τρέχει ήδη μια εγγραφή.",
    "rec.note":       "Οι εγγραφές πάνε στα Αρχεία › Radio. Μόνο για δική σου προσωπική χρήση: μην τις μοιράζεσαι και μην τις δημοσιεύεις.",
    "rec.limit":      "Η εγγραφή σταμάτησε στο όριό της και αποθηκεύτηκε.",
    "wake.title":     "Ξύπνα με αυτόν τον σταθμό",
    "wake.time":      "Ώρα",
    "wake.repeat":    "Επανάληψη",
    "wake.once":      "Μία φορά",
    "wake.daily":     "Κάθε μέρα",
    "wake.set":       "Ορισμός ξυπνητηριού",
    "wake.done":      "Ξυπνητήρι στις {t}: {s}",
    "wake.label":     "Ραδιόφωνο: {s}",
    "wake.list":      "Ξυπνητήρια με ραδιόφωνο",
    "wake.remove":    "Αφαίρεση",
    "wake.gone":      "(το ξυπνητήρι διαγράφηκε στην Ώρα)",
    "wake.link":      "Ή παίξε αυτόν τον σταθμό με ένα ξυπνητήρι από την Ώρα:",
    "wake.linkBtn":   "Χρήση",
    "wake.note":      "Ο σταθμός παίζει, απαλά στην αρχή, όταν χτυπά το ξυπνητήρι ενώ το orOS είναι ανοιχτό. Τα ξυπνητήρια βρίσκονται στην εφαρμογή Ώρα.",
    "wake.noalarms":  "Τα ξυπνητήρια δεν είναι διαθέσιμα εδώ.",
    "close":          "Κλείσιμο",
    "set.btn":        "Ρυθμίσεις ραδιοφώνου",
    "set.title":      "Ρυθμίσεις ραδιοφώνου",
    "set.fav":        "Αγαπημένοι σταθμοί: {n} (συγχρονίζονται με τις άλλες συσκευές σου)",
    "set.rec":        "Πρόσφατοι σταθμοί σε αυτή τη συσκευή: {n}",
    "set.cache":      "Καθαρισμός αποθηκευμένων λιστών σταθμών",
    "set.cacheNote":  "Το Ραδιόφωνο κρατά τις λίστες του καταλόγου για λίγες ώρες, ώστε να ανοίγουν γρήγορα και χωρίς σύνδεση. Τα αγαπημένα σου μένουν.",
    "set.cacheDone":  "Οι αποθηκευμένες λίστες σταθμών καθαρίστηκαν",
    "set.more":       "Η εγγραφή, το ξυπνητήρι και το ιστορικό τραγουδιών είναι στο ⋯ της μπάρας αναπαραγωγής όσο παίζει ένας σταθμός.",
    "set.lb":         "Στείλε στο ListenBrainz τα τραγούδια που λένε οι σταθμοί",
    "set.lbNote":     "Με τον λογαριασμό ListenBrainz της Μουσικής (στις ρυθμίσεις της), σε αυτή τη συσκευή. Ένα τραγούδι μετράει όταν παίξει ένα λεπτό.",
    "set.lbNone":     "Πρόσθεσε πρώτα τον λογαριασμό σου ListenBrainz στις ρυθμίσεις της Μουσικής.",
    "find.btn":       "Βρες αυτό το τραγούδι στη Μουσική",
    "imp.btn":        "Εισαγωγή σταθμών",
    "imp.tip":        "Πρόσθεσε αγαπημένα από λίστα M3U, PLS, XSPF ή CSV (και από εξαγωγή του RadioDroid)",
    "imp.title":      "Εισαγωγή σταθμών",
    "imp.src":        "Από: {s}",
    "imp.csv":        "λίστα CSV",
    "imp.count":      "Σταθμοί στο αρχείο: {n} · νέοι: {a} · ήδη στα αγαπημένα σου: {h}",
    "imp.skipped":    "Παραλείπονται: {n}",
    "imp.why.http":   "μόνο http: το orOS παίζει μόνο κρυπτογραφημένα (https) streams",
    "imp.why.bad":    "δεν είναι διεύθυνση stream",
    "imp.why.playlist":"σύνδεσμος σε άλλη λίστα, όχι stream",
    "imp.why.have":   "υπάρχει ήδη στα αγαπημένα σου",
    "imp.why.dup":    "υπάρχει δύο φορές στο αρχείο",
    "imp.more":       "… και άλλοι {n}",
    "imp.upgrade":    "Δοκίμασε μέσω https τους σταθμούς που έχουν μόνο http ({n}) (πολλοί διακομιστές απαντούν και στα δύο· όσοι όχι, δεν θα παίζουν)",
    "imp.keep":       "Οι σταθμοί μπαίνουν στα αγαπημένα σου· ό,τι έχεις ήδη μένει ως έχει.",
    "imp.priv":       "Το αρχείο διαβάζεται μόνο σε αυτή τη συσκευή και δεν ανεβαίνει πουθενά.",
    "imp.none":       "Δεν υπάρχει κάτι νέο για εισαγωγή.",
    "imp.go":         "Εισαγωγή",
    "imp.cancel":     "Άκυρο",
    "imp.done":       "Εισήχθησαν {n} σταθμοί",
    "imp.undone":     "Η εισαγωγή αναιρέθηκε",
    "imp.bad":        "Το Ραδιόφωνο δεν μπορεί να διαβάσει αυτό το αρχείο. Χρησιμοποίησε λίστα σταθμών M3U, M3U8, PLS, XSPF ή CSV.",
    "imp.big":        "Το αρχείο είναι πολύ μεγάλο για εισαγωγή.",
    "imp.empty":      "Δεν βρέθηκαν σταθμοί σε αυτό το αρχείο.",
    "viz.btn":        "Φωτορυθμικό"
  }
};

// orosI18n (../i18n.js): the full language code, a pack language
// (e.g. "de") included; the old shell lookup stays as the fallback.
function activeLang(){
  if(window.orosI18n) return window.orosI18n.lang();
  try{ return (window.parent && window.parent.orosLang) || window.orosLang || "en"; }
  catch(e){ return window.orosLang || "en"; }
}
if(window.orosI18n) window.orosI18n.table(STRINGS, "radio", activeLang());

// Dates and times in the user's language.
function activeLocale(){
  var l = activeLang();
  return window.orosI18n ? window.orosI18n.locale(l) : (l === "el" ? "el-GR" : "en-GB");
}

function t(key){
  var l = activeLang();
  var pack = STRINGS[l] || (window.orosI18n ? window.orosI18n.table(STRINGS, "radio", l) : null) || STRINGS.en;
  return pack[key] !== undefined ? pack[key]
       : (STRINGS.en[key] !== undefined ? STRINGS.en[key] : key);
}

function fmt(key, n){
  return String(t(key)).replace("{n}", n);
}

/* ===== HELPERS ===== */

function $(id){ return document.getElementById(id); }

function esc(str){
  if(typeof str !== "string") str = String(str == null ? "" : str);
  return str.replace(/[&<>"']/g, function(m){
    switch(m){
      case "&": return "&amp;"; case "<": return "&lt;";
      case ">": return "&gt;"; case '"': return "&quot;";
      case "'": return "&#39;";
    }
    return m;
  });
}

// RX-HTTPS: orOS never loads a plain http:// stream. An http resource on the
// https page is mixed content: the page stops counting as secure, and the
// installed app (PWA / Android TWA) then shows the browser's address bar.
// An https address among the candidates wins; otherwise the http one is
// upgraded to https (many servers answer both). A station that only
// streams over http fails to play with its own message (err.insecure).
function secureStreamUrl(){
  var up = "";
  for(var i = 0; i < arguments.length; i++){
    var u = typeof arguments[i] === "string" ? arguments[i].trim() : "";
    if(/^https:\/\//i.test(u)) return u;
    if(!up && /^http:\/\//i.test(u)) up = "https://" + u.slice(7);
  }
  return up;
}

function normalizeStation(s){
  // Payload whitelisting: only what we ever consume crosses the host boundary
  return {
    stationuuid:  s.stationuuid || "",
    name:         s.name || "",
    url_resolved: secureStreamUrl(s.url_resolved, s.url),
    insecure:     !/^https:\/\//i.test(String(s.url_resolved || "").trim()) &&
                  !/^https:\/\//i.test(String(s.url || "").trim()),
    homepage:     s.homepage || "",
    favicon:      s.favicon || "",
    codec:        (s.codec || "").toUpperCase(),
    bitrate:      s.bitrate || 0,
    country:      s.country || "",
    countrycode:  s.countrycode || "",
    votes:        s.votes || 0,
    // RX-7: kept for the country tag chips + favorites (the API cache
    // now stores normalized rows, not the ~30-field API objects)
    tags:         Array.isArray(s.tags) ? s.tags.join(",") : String(s.tags || ""),
    // RX-MORE W2: where the station is (the Map); null when unknown
    geo_lat:      typeof s.geo_lat === "number" && isFinite(s.geo_lat) ? s.geo_lat : null,
    geo_long:     typeof s.geo_long === "number" && isFinite(s.geo_long) ? s.geo_long : null
  };
}

/* ===== STATE ===== */

var state = {
  catalogDown: false,       // RX-NET: last directory request found nothing to show
  viewMode: "discover",      // discover | countries | genres | languages | map | favorites | recents | stations | search
  discover: "top",          // RX-MORE: top | trend | fresh | random (this session)
  tagFilter: "",             // active tag chip filter inside country views (W3-8)
  parent: null,             // { type:"country"|"genre", code|tag, name }
  data: null,               // full slice { ver, favorites[], deleted{} }
  recents: [],
  offline: !navigator.onLine,
  searchQuery: "",
  acItems: [],
  acSel: -1,
  acTimer: null,
  searchTimer: null,
  unsubHost: null
};

var __orosSyncApi = null; // FIX-W2-1: properly declared

// RX-11 (R36, A31): registerTrayIcon() removed — it registered with a
// shell.orosTray that does not exist (always returned early). The
// taskbar chip is the shell's radioTrayTick() over __orosRadioHost.

/* ===== SYNC CONTRACT (Bible Part V/VI, 5-arg) ===== */

function saveLocal(){
  if(state.data) normalizeState(state.data);  // RX-6: stored bytes stay canonical (the closed-app proxy sends them as-is)
  try{ localStorage.setItem(STORAGE_KEY, JSON.stringify(state.data)); }catch(e){}
}

function sliceGet(){
  var obj = null;
  try{ obj = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"); }catch(e){}
  if(!obj) obj = { ver: RADIO_VERSION, favorites: [], deleted: {} };
  normalizeState(obj);
  return JSON.parse(JSON.stringify(obj)); // deep copy getter
}

function normalizeState(obj){
  if(typeof obj.ver !== "number") obj.ver = RADIO_VERSION;
  if(!Array.isArray(obj.favorites)) obj.favorites = [];
  if(!obj.deleted || typeof obj.deleted !== "object") obj.deleted = {};
  obj.favorites = obj.favorites.filter(function(f){
    return f && f.stationuuid && typeof f.mtime === "number";
  });
  sortFavorites(obj.favorites);
  // RX-6 (R26): tombstone keys in sorted order. The merge used to emit
  // "remote keys first", so two devices that removed different
  // favorites held the same content in different byte order and
  // uploaded on every sync, forever.
  var keys = Object.keys(obj.deleted).sort(), del = {};
  keys.forEach(function(k){
    if(typeof obj.deleted[k] === "number") del[k] = obj.deleted[k];
  });
  obj.deleted = del;
  // W42: wake-up alarms { alarmId: { m, st|null } } (tools.normWake).
  // Absent when empty, so older blobs keep their exact bytes.
  if(RT){
    var wk = RT.normWake(obj.wake);
    if(Object.keys(wk).length) obj.wake = wk; else delete obj.wake;
  }
}

function sortFavorites(arr){
  arr.sort(function(a, b){
    if(b.mtime !== a.mtime) return b.mtime - a.mtime;
    var an = String(a.name || ""), bn = String(b.name || "");
    if(an !== bn) return an < bn ? -1 : 1;                    // deterministic tie-break
    return a.stationuuid < b.stationuuid ? -1 : (a.stationuuid > b.stationuuid ? 1 : 0);
  });
}

function sliceSet(payload){
  // Pull path: suppress echo, write, normalize, re-render. NO toast (taskbar dot).
  var prev = __orosSyncApi ? __orosSyncApi._suppress : false;
  if(__orosSyncApi) __orosSyncApi._suppress = true;
  try{
    normalizeState(payload);
    state.data = payload;
    try{ localStorage.setItem(STORAGE_KEY, JSON.stringify(payload)); }catch(e){}
  } finally {
    if(__orosSyncApi) __orosSyncApi._suppress = prev;
  }
  renderMain();
}

function commitLocal(){
  // User-action path: write + mark dirty
  saveLocal();
  if(__orosSyncApi && typeof __orosSyncApi.dirty === "function") __orosSyncApi.dirty();
}

// R5-symmetric merge: union by stationuuid, LWW by mtime,
// lexicographic JSON tie-break, tombstones (delete wins ties,
// newer edit resurrects — FIX-W2-4)
function mergeRadioStates(remote, local){
  var merged = {
    ver: Math.max(remote.ver || 1, local.ver || 1),
    favorites: [],
    deleted: {}
  };
  var dec = merged.deleted;
  var rd = remote.deleted || {}, ld = local.deleted || {};
  Object.keys(rd).forEach(function(u){ dec[u] = Math.max(dec[u] || 0, rd[u] || 0); });
  Object.keys(ld).forEach(function(u){ dec[u] = Math.max(dec[u] || 0, ld[u] || 0); });

  var map = {};
  function ins(f){
    if(!f || !f.stationuuid) return;
    var ex = map[f.stationuuid];
    if(!ex || f.mtime > ex.mtime ||
       (f.mtime === ex.mtime && JSON.stringify(f) > JSON.stringify(ex))){
      map[f.stationuuid] = f;
    }
  }
  (remote.favorites || []).forEach(ins);
  (local.favorites || []).forEach(ins);

  Object.keys(map).forEach(function(u){
    if(map[u].mtime > (dec[u] || 0)) merged.favorites.push(map[u]); // alive
  });
  if(RT) merged.wake = RT.mergeWake(remote.wake, local.wake);
  else if(remote.wake || local.wake) merged.wake = local.wake || remote.wake;  // never drop what we cannot read
  normalizeState(merged);   // RX-6: same canonical shape as the getter
  return merged;
}

function registerSync(){
  var api = (window.parent && window.parent.orosSync) || window.orosSync;
  __orosSyncApi = {
    _suppress: false,
    dirty: function(){
      if(this._suppress) return;
      if(api && typeof api.markDirty === "function") api.markDirty();
    }
  };
  if(!api || typeof api.registerSlice !== "function") return;
  api.registerSlice("radio", sliceGet, sliceSet, STORAGE_KEY, mergeRadioStates);
}

/* ===== CONTRACT Β — shortcut forwarding ===== */

document.addEventListener("keydown", function(e){
  if(!(e.ctrlKey || e.metaKey) || !e.altKey || !e.shiftKey) return;
  var p = window.parent;
  if(!(p && p.orosShortcuts && typeof p.orosShortcuts.handle === "function")) return;
  if(p.orosShortcuts.handle(e)) e.stopPropagation();
}, true);

/* ===== TRANSIENT NOTE (canonical helper + local fallback) ===== */

var toastEl = null, toastTimer = null;

// actionLabel/actionFn: Undo-bearing toast (stays local, 8 s — Part VI)
function localToast(text, actionLabel, actionFn){
  if(!toastEl){
    toastEl = document.createElement("div");
    toastEl.className = "rx-toast";
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = text;
  if(actionLabel && typeof actionFn === "function"){
    var b = document.createElement("button");
    b.type = "button";
    b.className = "rx-toast-act";
    b.textContent = actionLabel;
    b.addEventListener("click", function(){
      toastEl.classList.remove("show");
      actionFn();
    });
    toastEl.appendChild(b);
  }
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ toastEl.classList.remove("show"); },
    actionLabel ? 8000 : 5000);
}

function transientNote(text){
  var n = (window.parent && window.parent.orosNotifs) || window.orosNotifs;
  if(n && typeof n.transient === "function"){
    n.transient({ ns: "radio", title: text });
    return;
  }
  localToast(text); // stale-bundle / standalone fallback
}

/* ===== AUDIO HOST (Wave 2 — lives in the SHELL) ===== */

function hostWin(){
  try{ return (window.parent && window.parent !== window) ? window.parent : window; }
  catch(e){ return window; }
}

function ensureHost(){
  var w = hostWin();
  if(w.__orosRadioHost && w.__orosRadioHost.audio &&
     w.__orosRadioHost.audio.isConnected) return w.__orosRadioHost;

  // FIX-RX-5: reuse ANY existing tagged audio element from a
  // previous generation instead of appending a second one
  // (duplicate element = simultaneous playback). An audio element
  // REMOVED from the DOM keeps playing — it must be reused, not
  // replaced.
  var audio = w.document.querySelector("audio[data-oros-radio]");
  if(!audio){
    audio = w.document.createElement("audio");
    audio.preload = "none";
    audio.style.display = "none";
    try{ w.document.body.appendChild(audio); }catch(e){}
  }
  audio.setAttribute("data-oros-radio", "1");

  var host = {
    audio: audio,
    current: null,
    flags: { buffering: false, error: false },
    sleep: { until: null, iv: null },
    lastEvent: null,   // "sleep-set" | "sleep-cancel" | "sleep-expired" | null
    subs: []
  };

  host.notify = function(){
    for(var i = host.subs.length - 1; i >= 0; i--){
      try{ host.subs[i](host); }
      catch(e){ host.subs.splice(i, 1); } // dead subscriber (closed frame)
    }
  };

  audio.addEventListener("playing", function(){
    host.flags.buffering = false; host.flags.error = false; host.notify();
  });
  audio.addEventListener("pause", function(){ host.notify(); });
  audio.addEventListener("waiting", function(){
    host.flags.buffering = true; host.notify();
  });
  audio.addEventListener("canplay", function(){
    host.flags.buffering = false; host.notify();
  });
  audio.addEventListener("error", function(){
    // AUDIO-1 K7: a station the launcher could not pass on plays
    // straight from the station again, once.
    if(passRetry()) return;
    // MU-VIZ: a stream loaded for the light show (crossOrigin) that
    // does not load that way plays plain again, once, and its host is
    // remembered for the session.
    if(vizRetry()) return;
    host.flags.error = true; host.flags.buffering = false; host.notify();
  });
  audio.addEventListener("playing", function(){ vizCapture(); eqSync(); });

  // ---------- Through the installed orOS (AUDIO-1 K7) ----------
  // In orOS installed on a computer (the launcher serves orOS at
  // localhost:47800) stations play through the launcher's
  // /__oros/stream (oros-portable stream.go): orOS's own origin, so the
  // light show, the wallpaper's beat, the song titles from the stream
  // and Music's equalizer read every station. Only https, never a
  // private address (the launcher checks). Never on the web, never
  // through a cloud relay.
  // A station the launcher cannot pass on plays straight once more
  // (passRetry), except after the equalizer took the sound into Web
  // Audio: a station that cannot be read would be silent there.
  var pass = { ok: false, retried: "", ctx: null, src: null, pre: null, eq: null };
  (function(){
    var o = "";
    try{ o = String(w.location.origin || ""); }catch(e){}
    if(!/^http:\/\/(localhost|127\.0\.0\.1):47800$/.test(o) || typeof w.fetch !== "function") return;
    w.fetch("/__oros/stream", { cache: "no-store", credentials: "same-origin" })
      .then(function(r){ return r.ok ? r.json() : null; })
      .then(function(j){ pass.ok = !!(j && j.ok === true); }, function(){});
  })();
  // The address that plays a station through the launcher, or "".
  function passUrl(st){
    if(!pass.ok || !st || typeof st.url_resolved !== "string") return "";
    var u = st.url_resolved;
    if(!/^https:\/\//i.test(u)) return "";   // only https (the launcher refuses the rest)
    return w.location.origin + "/__oros/stream?u=" + encodeURIComponent(u);
  }
  function passing(){ return (audio.getAttribute("src") || "").indexOf(w.location.origin + "/__oros/stream?") === 0; }
  function passRetry(){
    var u = audio.getAttribute("src") || "", cur = host.current;
    if(!passing() || !cur || pass.retried === u) return false;
    pass.retried = u;
    if(pass.src) return false;   // the equalizer holds the sound: say so instead of a silent station
    vizBefore(cur.url_resolved);
    audio.src = cur.url_resolved;
    var p = audio.play(); if(p && p.catch) p.catch(function(){});
    return true;
  }
  // Music's equalizer (its Sound settings on this device) → gains, or
  // null when it is off or flat.
  function eqGains(){
    var M = w.OrosMusicCore, o = null;
    if(!M || typeof M.normSound !== "function") return null;
    try{ o = M.normSound(JSON.parse(w.localStorage.getItem("oros-music-sound") || "null")); }catch(e){ return null; }
    return o.eq.on && o.eq.g.some(function(x){ return x !== 0; }) ? o.eq.g : null;
  }
  // Takes the sound into Web Audio only for a station passed through
  // and only once the equalizer is on; from then on it stays there.
  function eqSync(){
    var g = eqGains(), M = w.OrosMusicCore;
    if(!pass.src){
      if(!g || !passing() || !M || !M.EQ_HZ) return;
      var AC = w.AudioContext || w.webkitAudioContext;
      if(!AC) return;
      try{
        pass.ctx = new AC();
        pass.src = pass.ctx.createMediaElementSource(audio);
        pass.pre = pass.ctx.createGain();
        pass.eq = M.EQ_HZ.map(function(f0, i){
          var f = pass.ctx.createBiquadFilter();
          f.type = i === 0 ? "lowshelf" : i === M.EQ_HZ.length - 1 ? "highshelf" : "peaking";
          f.frequency.value = f0; f.Q.value = 1.1;
          return f;
        });
        var last = pass.pre;
        pass.src.connect(pass.pre);
        pass.eq.forEach(function(f){ last.connect(f); last = f; });
        last.connect(pass.ctx.destination);
      }catch(e){ pass.src = null; return; }
    }
    pass.eq.forEach(function(f, i){ f.gain.value = g ? +g[i] || 0 : 0; });
    pass.pre.gain.value = g ? Math.pow(10, M.eqPreamp(g) / 20) : 1;
    if(pass.ctx.state === "suspended"){ try{ pass.ctx.resume().catch(function(){}); }catch(e){} }
  }

  // ---------- Light show (MU-VIZ wave 2) ----------
  // The light reads a copy of the sound (audio.captureStream(), Chrome
  // and Edge; Firefox's mozCaptureStream would take the sound away, so
  // it is never used) through an AnalyserNode that goes nowhere: the
  // stream keeps playing straight from the element, untouched. A copy
  // is readable only when the station's server allows CORS: probed
  // once per host for the session (a GET aborted at the headers), then
  // the stream loads with crossOrigin="anonymous". Without the light
  // show nothing of this runs and streams load exactly as before.
  // viz.on = the app's own Light show (it may restart a stream once to
  // read it); viz.wall = a passive listener is there (VIZWALL-1: the
  // desktop wallpaper "wall", the Media card "widget", in viz.pass),
  // which only reads a stream that is already readable and never
  // restarts one.
  var viz = { on: false, wall: false, pass: {}, ok: {}, retried: "", ctx: null, an: null, src: null, track: null, f: null, w: null };
  function vizOrigin(u){ try{ return new w.URL(u, w.location.href).origin; }catch(e){ return ""; } }
  function vizProbe(u){
    var o = vizOrigin(u);
    if(!o) return Promise.resolve(false);
    if(o === w.location.origin || /^blob:/.test(u)) return Promise.resolve(true);
    if(o in viz.ok) return Promise.resolve(viz.ok[o]);
    if(typeof w.fetch !== "function" || typeof w.AbortController !== "function") return Promise.resolve(false);
    var ctl = new w.AbortController();
    var tm = w.setTimeout(function(){ ctl.abort(); }, 8000);
    return w.fetch(u, { method: "GET", mode: "cors", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", signal: ctl.signal }).then(function(r){
      w.clearTimeout(tm); try{ ctl.abort(); }catch(e){}
      return (viz.ok[o] = !!(r.ok || r.status === 206));
    }, function(){ w.clearTimeout(tm); return (viz.ok[o] = false); });
  }
  // Before a station's address is set: crossOrigin only for a host
  // known to allow it while the light show is on.
  function vizBefore(u){
    var ok = viz.on && viz.ok[vizOrigin(u)] === true;
    if(ok) audio.crossOrigin = "anonymous";
    else audio.removeAttribute("crossorigin");
  }
  // The light show is on, the station plays plain and its host is not
  // known yet: ask, and when it allows it load the stream again with
  // crossOrigin (one short gap).
  function vizUpgrade(){
    var cur = host.current;
    if(!viz.on || !cur || audio.crossOrigin) return;
    var u = audio.getAttribute("src") || "";
    if(!u || viz.ok[vizOrigin(u)] === false) return;
    vizProbe(u).then(function(ok){
      if(!ok || !viz.on || host.current !== cur || audio.getAttribute("src") !== u || audio.crossOrigin) return;
      var was = !audio.paused;
      audio.crossOrigin = "anonymous";
      audio.src = u;
      if(was){ var p = audio.play(); if(p && p.catch) p.catch(function(){}); }
    });
  }
  function vizRetry(){
    var u = audio.getAttribute("src") || "";
    if(!audio.crossOrigin || !u || viz.retried === u) return false;
    viz.retried = u;
    viz.ok[vizOrigin(u)] = false;
    audio.removeAttribute("crossorigin");
    audio.src = u;
    var p = audio.play(); if(p && p.catch) p.catch(function(){});
    return true;
  }
  function vizCapture(){
    if(!(viz.on || viz.wall) || !audio.crossOrigin || typeof audio.captureStream !== "function") return;
    var AC = w.AudioContext || w.webkitAudioContext;
    if(!AC) return;
    try{
      if(!viz.ctx){
        viz.ctx = new AC();
        viz.an = viz.ctx.createAnalyser();
        viz.an.fftSize = 1024;
        viz.an.smoothingTimeConstant = 0.72;
        viz.f = new Uint8Array(viz.an.frequencyBinCount);
        viz.w = new Uint8Array(viz.an.fftSize);
      }
      if(viz.ctx.state === "suspended"){ try{ viz.ctx.resume().catch(function(){}); }catch(e){} }
      var ms = audio.captureStream(), tr = ms.getAudioTracks()[0] || null;
      if(!tr || tr === viz.track) return;
      if(viz.src){ try{ viz.src.disconnect(); }catch(e){} }
      viz.track = tr;
      viz.src = viz.ctx.createMediaStreamSource(new w.MediaStream([tr]));
      viz.src.connect(viz.an);
    }catch(e){ viz.src = null; viz.track = null; }
  }
  function vizStop(){
    if(viz.src){ try{ viz.src.disconnect(); }catch(e){} }
    viz.src = null; viz.track = null;
    if(viz.ctx){ try{ viz.ctx.suspend(); }catch(e){} }
  }

  host.api = {
    play: function(station){
      if(!station || !station.url_resolved) return false;
      // FIX-RX-4: force-abort the previous stream BEFORE switching.
      // Simply overwriting .src can leave the old connection live
      // while the new one starts (overlapping audio).
      if(host.current){
        audio.pause();
        audio.removeAttribute("src");
        audio.load(); // abort the previous network connection
      }
      // RX-HTTPS: never hand an http:// address to the audio element (stored
      // favorites, recents and wake rows may still carry one).
      var url = secureStreamUrl(station.url_resolved);
      if(!url) return false;
      if(url !== station.url_resolved || station.insecure){
        station = Object.assign({}, station, { url_resolved: url, insecure: true });
      }
      host.current = station;
      host.flags.buffering = true;
      host.flags.error = false;
      host.lastEvent = null;
      pass.retried = "";
      // AUDIO-1 K7: through the installed orOS when it can; else as before
      var pu = passUrl(station);
      if(pu) audio.crossOrigin = "anonymous";
      else vizBefore(url);
      if(pass.src && !pu){
        // the equalizer holds the sound and this station cannot be read
        host.flags.error = true; host.flags.buffering = false; host.notify();
        return false;
      }
      audio.src = pu || url;
      applyMediaSession(w, station);
      var p = audio.play();
      if(p && p.catch) p.catch(function(err){
        console.warn("[radio] play rejected:", err && err.name);
        host.notify();
      });
      host.notify();
      vizUpgrade();
      return true;
    },
    toggle: function(){
      if(!host.current) return;
      if(audio.paused){
        var p = audio.play();
        if(p && p.catch) p.catch(function(){});
      }else{
        audio.pause();
      }
    },
    stop: function(){
      audio.pause();
      audio.removeAttribute("src");
      audio.load();          // releases the live stream connection
      host.current = null;   // tray chip disappears (zero-DOM rule)
      host.api.cancelSleep(true);
      host.notify();
    },
    // AUDIO-1 K7: Music's Sound settings changed; the address a
    // station's song titles are read from (through the launcher).
    eqSync: function(){ eqSync(); },
    passUrl: function(st){ return passUrl(st); },
    getState: function(){
      return {
        current: host.current,
        paused: audio.paused,
        playing: !!host.current && !audio.paused,
        flags: { buffering: host.flags.buffering, error: host.flags.error },
        sleepUntil: host.sleep.until
      };
    },
    setSleep: function(minutes){
      host.api.cancelSleep(true);
      if(!minutes || minutes <= 0) return;
      host.sleep.until = Date.now() + minutes * 60000;
      // W42: the last minute fades out (tools.fadeVolume); the volume
      // the user had comes back after the pause.
      host.sleep.fade = RT ? RT.fadeLength(minutes * 60000) : 0;
      host.sleep.vol = null;
      var tick = function(){
        var left = host.sleep.until - Date.now();
        if(left <= 0){
          var vol = host.sleep.vol;
          host.api.cancelSleep(true);
          audio.pause();
          if(vol !== null) audio.volume = vol;
          host.lastEvent = "sleep-expired";
          try{ if(w.orosNowPlaying && w.orosNowPlaying.slept) w.orosNowPlaying.slept("radio"); }catch(e){}
          host.notify();
          return;
        }
        if(host.sleep.fade && left <= host.sleep.fade + SLEEP_TICK_MS && !host.sleep.fine){
          // Close to the end: a fine tick for a smooth fade.
          w.clearInterval(host.sleep.iv);
          host.sleep.fine = true;
          host.sleep.iv = w.setInterval(tick, 250);
        }
        if(host.sleep.fade && left <= host.sleep.fade){
          if(host.sleep.vol === null) host.sleep.vol = audio.volume;
          audio.volume = RT.fadeVolume(host.sleep.vol, Date.now(), host.sleep.until, host.sleep.fade);
          return;
        }
        host.notify(); // live countdown on chip
      };
      host.sleep.fine = false;
      host.sleep.iv = w.setInterval(tick, SLEEP_TICK_MS);
      if(minutes * 60000 <= host.sleep.fade + SLEEP_TICK_MS) tick();
      host.lastEvent = "sleep-set";
      host.notify();
    },
    cancelSleep: function(silent){
      if(host.sleep.iv){ w.clearInterval(host.sleep.iv); host.sleep.iv = null; }
      if(host.sleep.vol !== null && host.sleep.vol !== undefined){ audio.volume = host.sleep.vol; host.sleep.vol = null; }
      host.sleep.fine = false;
      host.sleep.until = null;
      if(!silent){
        host.lastEvent = "sleep-cancel";
        host.notify();
      }
    },
    // MU-VIZ: the light show (see vizCapture). who "wall" (the desktop
    // wallpaper) or "widget" (the Media card), VIZWALL-1: they listen only
    // to a stream that is already readable and never restart it.
    // → the app's own light is on
    viz: function(on, who){
      if(who === "wall" || who === "widget" || who === "lock"){   // AUDIO-1 K8: "lock", the lock screen
        if(on) viz.pass[who] = 1; else delete viz.pass[who];
        viz.wall = Object.keys(viz.pass).length > 0;
      }else viz.on = !!on;
      if(viz.on || viz.wall){
        if(viz.ctx && viz.ctx.state === "suspended"){ try{ viz.ctx.resume().catch(function(){}); }catch(e){} }
        if(audio.crossOrigin) vizCapture(); else if(viz.on) vizUpgrade();
      }else vizStop();
      return viz.on;
    },
    // → { live, f, w, rate } (arrays of the shell window, read only) or null.
    vizFrame: function(){
      if(!viz.on && !viz.wall) return null;
      var live = !!(viz.src && viz.track && viz.track.readyState === "live" && !audio.paused && viz.ctx && viz.ctx.state === "running");
      if(live){ try{ viz.an.getByteFrequencyData(viz.f); viz.an.getByteTimeDomainData(viz.w); }catch(e){ live = false; } }
      return { live: live, f: viz.f, w: viz.w, rate: viz.ctx ? viz.ctx.sampleRate : 48000 };
    },
    favoriteToggle: function(){
      if(!host.current) return;
      favoriteToggle(host.current);
    },
    subscribe: function(fn){
      host.subs.push(fn);
      return function(){
        var i = host.subs.indexOf(fn);
        if(i >= 0) host.subs.splice(i, 1);
      };
    }
  };

  // Media Session: the media keys are set by the shell (AUDIO-1 K2,
  // shell.js rxMediaWire), whose listeners outlive this page: Radio is a
  // tab of Music, and the stream plays on after another tab replaces it.

  // FIX: the host was built and returned, but never ATTACHED to
  // the shell window — w.__orosRadioHost stayed undefined forever,
  // so radioTrayTick() found no host and the tray chip never
  // appeared. Guarded: a previous generation may still hold the
  // same live host (early-return above handles that case anyway).
  if(!w.__orosRadioHost) w.__orosRadioHost = host;
  return host;
}

// FIX-RX-1: was called in host.api.play() but never defined —
// ReferenceError killed playback before audio.play().
function applyMediaSession(w, station){
  try{
    var ms = w.navigator.mediaSession;
    if(!ms || typeof w.MediaMetadata !== "function") return;
    var artwork = [];
    if(station.favicon){
      artwork = [{ src: station.favicon, sizes: "192x192" }];
    }
    ms.metadata = new w.MediaMetadata({
      title: station.name || "",
      artist: station.country || station.countrycode || "",
      artwork: artwork
    });
  }catch(e){ /* no Media Session support — degrade gracefully */ }
}

var host = ensureHost();

function getHostState(){
  return host.api.getState();
}

/* ===== RECENTS (device-local) ===== */

function loadRecents(){
  try{
    var raw = localStorage.getItem(RECENTS_KEY);
    state.recents = raw ? JSON.parse(raw) : [];
    if(!Array.isArray(state.recents)) state.recents = [];
  }catch(e){ state.recents = []; }
}

function saveRecents(){
  try{
    localStorage.setItem(RECENTS_KEY, JSON.stringify(state.recents.slice(0, RECENTS_CAP)));
  }catch(e){}
}

// RX-9: no native confirm (R14) and no Greek-only text: clear at once,
// Undo puts the list back (recents are device-local).
function clearRecents(){
  var prev = state.recents.slice();
  state.recents = [];
  saveRecents();
  renderMain();
  localToast(t("recents.cleared"), t("undo"), function(){
    state.recents = prev;
    saveRecents();
    renderMain();
  });
}

function addRecent(station){
  // Dedup by stationuuid
  state.recents = state.recents.filter(function(s){
    return s.stationuuid !== station.stationuuid;
  });
  state.recents.unshift(normalizeStation(station));
  if(state.recents.length > RECENTS_CAP) state.recents = state.recents.slice(0, RECENTS_CAP);
  saveRecents();
}

/* ===== CACHING ===== */

// stale = true: accept an entry up to CACHE_STALE_MS old (RX-NET
// fallback when the directory can't be reached).
function getCached(key, stale){
  try{
    var raw = localStorage.getItem(CACHE_PREFIX + key);
    if(!raw) return null;
    var data = JSON.parse(raw);
    if(Date.now() - data.ts > (stale ? CACHE_STALE_MS : CACHE_TTL_MS)) return null;
    return data.value;
  }catch(e){ return null; }
}

// RX-7 (R30): the API cache shares the ONE origin localStorage with
// every app's data. It used to store the raw ~30-field API objects and
// never removed an expired entry: ten country lists filled ~2.2M chars
// (about half the quota), after which other apps' saves start to fail.
// Now: station rows are normalized, expired entries are swept, the
// whole cache is capped, and a quota error empties the cache instead
// of leaving it full.
var CACHE_CAP_CHARS = 600000;

function sweepCache(keepKey){
  var now = Date.now(), live = [], total = 0, i, k, raw, ts;
  try{
    for(i = localStorage.length - 1; i >= 0; i--){
      k = localStorage.key(i);
      if(!k || k.indexOf(CACHE_PREFIX) !== 0) continue;
      raw = localStorage.getItem(k) || "";
      ts = 0;
      try{ ts = JSON.parse(raw).ts || 0; }catch(e1){}
      if(now - ts > CACHE_STALE_MS){ localStorage.removeItem(k); continue; }
      live.push({ k: k, ts: ts, n: raw.length });
      total += raw.length;
    }
    live.sort(function(a, b){ return a.ts - b.ts; });   // oldest first
    for(i = 0; i < live.length && total > CACHE_CAP_CHARS; i++){
      if(live[i].k === keepKey) continue;
      localStorage.removeItem(live[i].k);
      total -= live[i].n;
    }
  }catch(e){}
}

function slimRows(value){
  if(!Array.isArray(value)) return value;
  return value.map(function(s){
    return (s && s.stationuuid) ? normalizeStation(s) : s;
  });
}

function setCached(key, value){
  var raw = JSON.stringify({ ts: Date.now(), value: slimRows(value) });
  try{
    localStorage.setItem(CACHE_PREFIX + key, raw);
  }catch(e){
    purgeCache();   // quota: the cache goes first, never someone's data
    try{ localStorage.setItem(CACHE_PREFIX + key, raw); }catch(e2){ return; }
  }
  sweepCache(CACHE_PREFIX + key);
}

function purgeCache(){
  try{
    for(var i = localStorage.length - 1; i >= 0; i--){
      var k = localStorage.key(i);
      if(k && k.indexOf(CACHE_PREFIX) === 0) localStorage.removeItem(k);
    }
  }catch(e){}
}

/* ===== OFFLINE TRACKING ===== */

function updateOnlineState(){
  state.offline = !navigator.onLine;   // RX-N3: unused wasOffline removed
  
  var banner = $("rx-banner");
  if(banner){
    var txt = $("rx-banner-text");
    if(state.offline){
      if(txt) txt.textContent = t("offline.hint");
      banner.setAttribute("data-kind", "offline");
      banner.removeAttribute("hidden");
    }else if(banner.getAttribute("data-kind") === "offline"){
      banner.setAttribute("hidden", "");
      banner.removeAttribute("data-kind");
    }
  }
  paintCatalogBanner();
}

/* FIX-RX-2 / RX-NET: honest banner when the directory is unreachable
   while "online" (dead mirrors, blocker, slow DNS behind a VPN). It
   speaks only in the views that need the directory and only when
   nothing (not even a stale cached copy) could be shown: favorites
   and recent stations play from their own saved addresses, so a
   warning there only alarms. The offline banner keeps priority. */
function paintCatalogBanner(){
  var banner = $("rx-banner"), txt = $("rx-banner-text");
  if(!banner || state.offline) return;   // the offline banner owns it
  var dirView = state.viewMode !== "favorites" && state.viewMode !== "recents";
  if(state.catalogDown && dirView){
    if(txt) txt.textContent = t("catalog.err");
    banner.setAttribute("data-kind", "catalog");
    banner.removeAttribute("hidden");
  }else if(banner.getAttribute("data-kind") === "catalog"){
    banner.setAttribute("hidden", "");
    banner.removeAttribute("data-kind");
  }
}
function showCatalogBanner(){ state.catalogDown = true;  paintCatalogBanner(); }
function hideCatalogBanner(){ state.catalogDown = false; paintCatalogBanner(); }

// A directory request failed: answer with the last copy (up to
// CACHE_STALE_MS old) if there is one; only an empty answer raises
// the banner.
function staleOrEmpty(key, label, err){
  console.warn("[radio] " + label + " failed:", err && err.message);
  var stale = getCached(key, true);
  if(stale && stale.length) return stale;
  if(!state.offline) showCatalogBanner();
  return [];
}

window.addEventListener("online", updateOnlineState);
window.addEventListener("offline", updateOnlineState);

/* ===== API LAYER (Radio Browser) ===== */

var rbMirrorIdx = 0; // sticky index of the last healthy mirror

// RX-NET (replaces W3-6's 3 s sequential fallback): the healthy mirror
// is still STICKY and asked first. A mirror that fails moves on to the
// next at once; one that is merely SLOW (a VPN such as Tailscale adds
// a DNS hop, mobile data adds latency) gets the next mirror started
// beside it after RB_STAGGER_MS instead of being cut off at 3 s. The
// first answer wins and the others are aborted. Every request has a
// hard ceiling. The offline flag short-circuits (no doomed requests).
function rbRequest(path){
  if(state.offline) return Promise.reject(new Error("offline"));
  var order = [], i;
  for(i = 0; i < RB_MIRRORS.length; i++) order.push((rbMirrorIdx + i) % RB_MIRRORS.length);
  return new Promise(function(resolve, reject){
    var next = 0, pending = 0, done = false, lastErr = null, ctls = [], stagger = null;
    function finish(){
      done = true;
      if(stagger) clearTimeout(stagger);
      ctls.forEach(function(c){ try{ c.abort(); }catch(e){} });
    }
    function launch(){
      if(done || next >= order.length) return;
      var idx = order[next++];
      pending++;
      var ctl = (typeof AbortController === "function") ? new AbortController() : null;
      if(ctl) ctls.push(ctl);
      var timer = ctl ? setTimeout(function(){ ctl.abort(); }, RB_CEILING_MS) : null;
      var opts = { cache: "no-store" };
      if(ctl) opts.signal = ctl.signal;
      if(stagger) clearTimeout(stagger);
      stagger = setTimeout(launch, RB_STAGGER_MS);
      fetch(RB_MIRRORS[idx] + path, opts).then(function(res){
        if(!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      }).then(function(data){
        if(timer) clearTimeout(timer);
        if(done) return;
        rbMirrorIdx = idx;
        finish();
        hideCatalogBanner(); // FIX-RX-2: a healthy answer clears the notice
        resolve(data);
      }, function(err){
        if(timer) clearTimeout(timer);
        pending--;
        if(done) return;
        lastErr = err;
        if(next < order.length) launch();          // failed fast: next one now
        else if(!pending){ finish(); reject(lastErr); }
      });
    }
    launch();
  });
}

function fetchCountries(){
  var cached = getCached("countries");
  if(cached) return Promise.resolve(cached);
  
  return rbRequest("/json/countries").then(function(data){
    var filtered = data.filter(function(c){ return c.stationcount > 0; });
    filtered.sort(function(a,b){ return b.stationcount - a.stationcount; });
    setCached("countries", filtered);
    return filtered;
  }).catch(function(err){
    return staleOrEmpty("countries", "countries fetch", err);
  });
}

function fetchGenres(){
  var cached = getCached("genres");
  if(cached) return Promise.resolve(cached);
  
  // Diagnostic-proven: plain /json/tags surfaced decade tags at
  // the top. Explicit server-side ordering (order=stationcount,
  // reverse, hidebroken) returns real genres (pop, rock, news…).
  return rbRequest("/json/tags?order=stationcount&reverse=true&hidebroken=true&limit=100").then(function(data){
    var filtered = data.filter(function(g){ return g.stationcount >= 50; });
    filtered.sort(function(a,b){ return b.stationcount - a.stationcount; });
    setCached("genres", filtered);
    return filtered;
  }).catch(function(err){
    return staleOrEmpty("genres", "genres fetch", err);
  });
}

// RX-MORE (2026-11-21): one fetch for every station list, a page
// (RT.PAGE = 100 rows) at a time, sorted by the directory (votes,
// trend, last change or random). Country lists asked the
// country-NAME endpoint with the country CODE, which matches no
// country: they came back empty. Now the code endpoint (tools.js).
function goodRows(data){
  return (Array.isArray(data) ? data : []).filter(function(s){
    var codec = (s.codec || "").toLowerCase();
    return codec.match(/mp3|aac|ogg|opus/) && s.url_resolved;
  });
}

function fetchList(kind, arg, page){
  page = page || 0;
  var random = kind === "random";
  var key = "list_" + kind + "_" + String(arg || "").toLowerCase() + "_" + page;
  if(!random){
    var cached = getCached(key);
    if(cached) return Promise.resolve(cached);
  }
  var path = RT ? RT.listPath(kind, arg, page) : "";
  if(!path) return Promise.resolve([]);
  return rbRequest(path).then(function(data){
    var rows = goodRows(data);
    if(!random) setCached(key, rows);
    return rows;
  }).catch(function(err){
    if(random) return [];   // a new draw next time; nothing stale to show
    return staleOrEmpty(key, kind + " fetch", err);
  });
}

function searchStations(query){
  if(!query || query.trim().length < 3) return Promise.resolve([]);
  return fetchList("search", query.trim(), 0);
}

function fetchTopVoted(){ return fetchList("top", "", 0); }

function fetchLanguages(){
  var cached = getCached("languages");
  if(cached) return Promise.resolve(cached);
  return rbRequest("/json/languages?order=stationcount&reverse=true&hidebroken=true&limit=150").then(function(data){
    var rows = (Array.isArray(data) ? data : []).filter(function(l){
      return l && l.name && l.stationcount >= 20;
    }).map(function(l){ return { name: String(l.name), iso_639: l.iso_639 || "", stationcount: l.stationcount }; });
    setCached("languages", rows);
    return rows;
  }).catch(function(err){
    return staleOrEmpty("languages", "languages fetch", err);
  });
}

/* ===== FAVORITES MANAGEMENT ===== */

// RX-MORE: a station is a favourite when its id or its stream is
// (the directory lists some streams twice; one heart for both).
function findFavorite(list, st){
  if(!st) return null;
  if(typeof st === "string") st = { stationuuid: st };
  return list.find(function(f){ return f.stationuuid === st.stationuuid; }) ||
    (RT ? list.find(function(f){ return RT.sameStation(f, st); }) : null) || null;
}

function isFavorite(st){
  if(!state.data) return false;
  return !!findFavorite(state.data.favorites, st);
}

function favoriteToggle(station){
  if(!state.data) return;
  
  var payload = sliceGet();
  var existing = findFavorite(payload.favorites, station);
  
  if(existing){
    payload.favorites = payload.favorites.filter(function(f){
      return f.stationuuid !== existing.stationuuid;
    });
    payload.deleted[existing.stationuuid] = Date.now();
  }else{
    payload.favorites.push({
      stationuuid: station.stationuuid,
      name: station.name,
      url_resolved: station.url_resolved,
      country: station.country || "",
      countrycode: station.countrycode || "",
      tags: Array.isArray(station.tags) ? station.tags : (station.tags ? station.tags.split(",").map(function(t){ return t.trim(); }) : []),
      codec: station.codec || "",
      bitrate: station.bitrate || 0,
      homepage: station.homepage || "",
      mtime: Date.now()
    });
  }
  
  sliceSet(payload);
  commitLocal();
}

/* ===== IMPORT STATIONS (M3U / PLS / XSPF / CSV) ===== */
// Parsing and the plan are pure (import.js, OrosRadioImport); here:
// pick → preview → ONE write + one sync mark → toast with Undo.
// Nothing from the file is ever inserted as HTML (textContent only).
var IMP_ACCEPT = ".m3u,.m3u8,.pls,.xspf,.csv,.txt,audio/x-mpegurl,audio/mpegurl,application/vnd.apple.mpegurl,audio/x-scpls,application/xspf+xml,text/csv,text/plain";
var IMP_SRC = { m3u: "M3U", radiodroid: "RadioDroid (M3U)", pls: "PLS", xspf: "XSPF" };
var IMP_SHOW = 60;     // skipped rows listed in the preview

function localPickFile(accept){
  return new Promise(function(resolve){
    var i = document.createElement("input");
    i.type = "file";
    i.accept = accept;
    i.addEventListener("change", function(){ resolve(i.files && i.files[0] ? i.files[0] : null); });
    i.click();
  });
}

function startImport(){
  var I = window.OrosRadioImport, KIT = window.OrosImportKit;
  if(!I || !KIT) return;
  var dlg = null;
  try{ dlg = window.parent && window.parent !== window ? window.parent.orosDialog : null; }catch(e){}
  var pick = dlg && typeof dlg.openFile === "function" ? dlg.openFile(IMP_ACCEPT) : localPickFile(IMP_ACCEPT);
  Promise.resolve(pick).then(function(file){
    if(!file) return null;                  // cancel = silent exit
    return KIT.readFile(file, I.MAX_FILE).then(function(f){ return I.readBytes(f.bytes, f.name); });
  }).then(function(res){
    if(!res) return;
    if(res.error){ transientNote(t(res.error === "big" ? "imp.big" : (res.error === "empty" ? "imp.empty" : "imp.bad"))); return; }
    showImportPreview(res);
  }).catch(function(e){
    transientNote(t(e && e.message === "toobig" ? "imp.big" : "imp.bad"));
  });
}

function showImportPreview(res){
  var I = window.OrosRadioImport;
  var old = $("rx-imp-dlg");
  if(old) old.remove();
  var dlg = document.createElement("dialog");
  dlg.id = "rx-imp-dlg";
  var box = document.createElement("div");
  box.className = "rx-sleep-content rx-imp";
  dlg.appendChild(box);
  var upgrade = false;
  function para(text, cls){
    var p = document.createElement("p");
    p.className = cls || "";
    p.textContent = text;
    box.appendChild(p);
    return p;
  }
  // http stations counted once, without the upgrade (for the checkbox)
  var httpN = I.plan(res, sliceGet()).stats.http;
  function draw(){
    var pl = I.plan(res, sliceGet(), { upgrade: upgrade }), st = pl.stats;
    box.textContent = "";
    var h = document.createElement("h3");
    h.textContent = t("imp.title");
    box.appendChild(h);
    para(t("imp.src").replace("{s}", IMP_SRC[res.source] || t("imp.csv")), "rx-imp-src");
    para(t("imp.count").replace("{n}", st.found).replace("{a}", pl.add.length).replace("{h}", st.have));
    if(httpN){
      var lab = document.createElement("label");
      lab.className = "rx-imp-up";
      var cb = document.createElement("input");
      cb.type = "checkbox";
      cb.id = "rx-imp-up";
      cb.checked = upgrade;
      cb.addEventListener("change", function(){ upgrade = cb.checked; draw(); });
      lab.appendChild(cb);
      lab.appendChild(document.createTextNode(" " + t("imp.upgrade").replace("{n}", httpN)));
      box.appendChild(lab);
    }
    if(pl.skip.length){
      para(t("imp.skipped").replace("{n}", pl.skip.length), "rx-imp-sk");
      var ul = document.createElement("ul");
      ul.className = "rx-imp-list";
      pl.skip.slice(0, IMP_SHOW).forEach(function(x){
        var li = document.createElement("li");
        var b = document.createElement("b");
        b.textContent = x.name || x.url || "?";
        li.appendChild(b);
        li.appendChild(document.createTextNode(" — " + t("imp.why." + x.why)));
        ul.appendChild(li);
      });
      if(pl.skip.length > IMP_SHOW){
        var more = document.createElement("li");
        more.textContent = t("imp.more").replace("{n}", pl.skip.length - IMP_SHOW);
        ul.appendChild(more);
      }
      box.appendChild(ul);
    }
    para(pl.add.length ? t("imp.keep") : t("imp.none"));
    para(t("imp.priv"), "rx-note");
    var row = document.createElement("div");
    row.className = "rx-imp-acts";
    var c = document.createElement("button");
    c.type = "button";
    c.className = "rx-imp-btn";
    c.textContent = t("imp.cancel");
    c.addEventListener("click", function(){ dlg.close(); });
    row.appendChild(c);
    if(pl.add.length){
      var go = document.createElement("button");
      go.type = "button";
      go.className = "rx-imp-btn rx-imp-go";
      go.id = "rx-imp-go";
      go.textContent = t("imp.go");
      go.addEventListener("click", function(){
        dlg.close();
        // planned again on the data as it is NOW (a pull may have
        // landed while the preview was open)
        applyImport(I.plan(res, sliceGet(), { upgrade: upgrade }));
      });
      row.appendChild(go);
    }
    box.appendChild(row);
  }
  draw();
  dlg.addEventListener("click", function(e){ if(e.target === dlg) dlg.close(); });
  dlg.addEventListener("close", function(){ dlg.remove(); });
  document.body.appendChild(dlg);
  dlg.showModal();
}

// ONE write: the new favourites (stable ids), newest stamp for the
// file's first station so the list keeps the file's order; stamps
// above any old tombstone of the same id (a station removed before
// comes back because the person imports it now). Then one sync mark.
function applyImport(pl){
  var payload = sliceGet(), now = Date.now(), ids = [];
  var have = {};
  payload.favorites.forEach(function(f){ have[f.stationuuid] = true; });
  var list = pl.add.filter(function(r){ return !have[r.stationuuid]; });
  if(!list.length){ transientNote(t("imp.none")); return; }
  var base = now;
  list.forEach(function(r){ base = Math.max(base, (payload.deleted[r.stationuuid] || 0) + 1); });
  list.forEach(function(r, i){
    var f = {
      stationuuid: r.stationuuid,
      name: r.name,
      url_resolved: r.url_resolved,
      country: "",
      countrycode: "",
      tags: [],
      codec: "",
      bitrate: 0,
      homepage: "",
      mtime: base + (list.length - 1 - i)
    };
    if(r.favicon) f.favicon = r.favicon;
    payload.favorites.push(f);
    ids.push({ id: f.stationuuid, m: f.mtime });
  });
  normalizeState(payload);
  state.data = payload;
  commitLocal();
  renderMain();
  localToast(t("imp.done").replace("{n}", ids.length), t("undo"), function(){ undoImport(ids); });
}

// Undo works on the CURRENT data (a sync pull may have landed): each
// imported station still carrying its import stamp goes, with a newer
// tombstone, so a device that already got it drops it too. A station
// the person touched since (re-favourited) stays.
function undoImport(ids){
  var payload = sliceGet(), now = Date.now(), gone = {};
  ids.forEach(function(x){
    var f = payload.favorites.find(function(v){ return v.stationuuid === x.id; });
    if(!f || f.mtime !== x.m) return;
    gone[x.id] = true;
    payload.deleted[x.id] = Math.max(now, f.mtime + 1, (payload.deleted[x.id] || 0) + 1);
  });
  payload.favorites = payload.favorites.filter(function(f){ return !gone[f.stationuuid]; });
  normalizeState(payload);
  state.data = payload;
  commitLocal();
  renderMain();
  transientNote(t("imp.undone"));
}

/* ===== SLEEP TIMER UI ===== */

function openSleepDialog(){
  var dlg = document.getElementById("rx-sleep-dlg");
  if(!dlg){
    dlg = document.createElement("dialog");
    dlg.id = "rx-sleep-dlg";
    dlg.innerHTML = '<div class="rx-sleep-content">' +
      '<h3>' + t("sleep.title") + '</h3>' +
      '<div class="rx-sleep-presets" id="rx-sleep-presets"></div>' +
      '<div class="rx-sleep-status" id="rx-sleep-status"></div>' +
      '<p class="rx-note">' + esc(t("sleep.fade")) + '</p>' +
      '<button type="button" class="rx-sleep-btn" id="rx-sleep-cancel">' + t("sleep.off") + '</button>' +
    '</div>';
    document.body.appendChild(dlg);
    // Attach ONCE at creation — the dialog element is reused
    dlg.addEventListener("click", function(e){
      if(e.target === dlg) dlg.close();
    });
    // RX-13: wired ONCE here (it was re-added on every open, so the
    // Nth open ran cancelSleep N times per click)
    var cancelBtn = $("rx-sleep-cancel");
    if(cancelBtn){
      cancelBtn.addEventListener("click", function(){
        host.api.cancelSleep();
        renderSleepStatus();
      });
    }
  }

  // Build presets
  var presetsDiv = $("rx-sleep-presets");
  if(presetsDiv) presetsDiv.innerHTML = "";
  SLEEP_PRESETS.forEach(function(min){
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "rx-sleep-preset";
    btn.textContent = fmt("sleep.min", min);
    btn.addEventListener("click", function(){
      host.api.setSleep(min);
      renderSleepStatus();
      transientNote(fmt("sleep.set", min));   // the key existed, nothing said it
    });
    presetsDiv.appendChild(btn);
  });

  dlg.showModal();
  renderSleepStatus();
}

function renderSleepStatus(){
  var statusEl = $("rx-sleep-status");
  if(!statusEl) return;
  
  var st = getHostState();
  if(st.sleepUntil && st.sleepUntil > Date.now()){
    var minsLeft = Math.ceil((st.sleepUntil - Date.now()) / 60000);
    statusEl.textContent = fmt("sleep.remaining", minsLeft);
  }else if(st.current && st.paused && host.lastEvent === "sleep-expired"){
    // RX-13: was "any pause" — a failed stream or a manual pause read
    // "stopped by the sleep timer" without a timer ever being set
    statusEl.textContent = t("sleep.stopped");
  }else{
    statusEl.textContent = "";
  }
}

console.log("[radio] part 1/3 loaded");

// ============================================================
// orOS Radio — Part 2/3: UI & Rendering (same IIFE continues)
// ============================================================

/* ===== DOM RENDERERS ===== */

// RX-12: every render bumps the token; an async view (countries,
// genres, stations, search) whose fetch lands after the user moved
// on appends nothing (stale tiles used to land in the new view).
var renderSeq = 0;

function renderMain(){
  renderSeq++;
  closeMap();   // RX-MORE W2: a map belongs to the Map view only
  var main = $("rx-main");
  var list = $("rx-list");
  var crumb = $("rx-crumb");
  var empty = $("rx-empty");
  var tabs = document.querySelectorAll(".rx-tab");
  
  if(!list || !empty || !crumb) return;
  
  // Update tab states
  tabs.forEach(function(tab){
    var isActive = tab.id.replace("rx-tab-", "") === state.viewMode;
    tab.setAttribute("aria-pressed", isActive ? "true" : "false");
  });
  
  // Clear view
  list.innerHTML = "";
  list.className = "rx-list";
  empty.setAttribute("hidden", "");
  crumb.setAttribute("hidden", "");
  
  // Render based on view mode
  switch(state.viewMode){
    case "discover":
      crumb.textContent = t(state.discover && state.discover !== "top" ? "view." + state.discover : "view.discover");
      crumb.removeAttribute("hidden");
      list.className = "rx-list stations";
      renderDiscover(list);
      break;
      
    case "countries":
      crumb.textContent = t("view.countries");
      crumb.removeAttribute("hidden");
      list.className = "rx-list tiles";
      renderCountries(list);
      break;
      
    case "genres":
      crumb.textContent = t("view.genres");
      crumb.removeAttribute("hidden");
      list.className = "rx-list tiles";
      renderGenres(list);
      break;
      
    case "map":
      crumb.textContent = t("view.map");
      crumb.removeAttribute("hidden");
      list.className = "rx-list rx-list-map";
      renderMap(list);
      break;
      
    case "languages":
      crumb.textContent = t("view.languages");
      crumb.removeAttribute("hidden");
      list.className = "rx-list tiles";
      renderLanguages(list);
      break;
      
    case "favorites":
      crumb.textContent = t("view.favorites");
      crumb.removeAttribute("hidden");
      list.className = "rx-list stations";
      renderFavorites(list);
      break;
      
    case "recents":
      crumb.textContent = t("view.recents");
      crumb.removeAttribute("hidden");
      list.className = "rx-list stations";
      renderRecents(list);
      break;
      
    case "stations":
      if(state.parent && state.parent.type === "country"){
        crumb.textContent = state.parent.name;
        crumb.removeAttribute("hidden");
        list.className = "rx-list stations";
        renderStationsByCountry(list, state.parent.code);
      }else if(state.parent && state.parent.type === "genre"){
        crumb.textContent = state.parent.name;
        crumb.removeAttribute("hidden");
        list.className = "rx-list stations";
        renderStationsByTag(list, state.parent.tag);
      }else if(state.parent && state.parent.type === "language"){
        crumb.textContent = state.parent.name;
        crumb.removeAttribute("hidden");
        list.className = "rx-list stations";
        renderStationsByLanguage(list, state.parent.lang);
      }
      break;
      
    case "search":
      if(state.searchQuery){
        // RX-8: the string has no {n}, so the query never showed
        crumb.textContent = t("search.results") + " “" + state.searchQuery + "”";
        crumb.removeAttribute("hidden");
        list.className = "rx-list stations";
        renderSearchResults(list);
      }
      break;
  }
  
  // RX-NET: the directory notice belongs to directory views only
  paintCatalogBanner();
  
  // Empty state — sync views ONLY (favorites/recents render
  // synchronously). Async views (countries/genres/stations/search)
  // own their empty banner inside the fetch callbacks, AFTER the
  // data lands: a sync check here flashed "no results" and never
  // re-hidden once tiles arrived.
  if(state.viewMode === "favorites"){
    if(!state.data || !state.data.favorites || state.data.favorites.length === 0){
      empty.textContent = t("nofavorites");
      empty.removeAttribute("hidden");
    }
  }else if(state.viewMode === "recents"){
    if(!state.recents.length){
      empty.textContent = t("norecents");
      empty.removeAttribute("hidden");
    }
  }
  
  // Update player UI to match host state
  updatePlayerUI();
  
  // FIX-6: Keep player visible if audio is playing
  var player = $("rx-player");
  var hostState = getHostState();
  if(player && hostState.current && !player.hidden){
    player.removeAttribute("hidden");
  }
}

function renderCountries(container){
  var seq = renderSeq;
  fetchCountries().then(function(data){
    if(seq !== renderSeq) return;   // RX-12: a newer view owns the list
    if(!data || data.length === 0){
      $("rx-empty").textContent = t("noresults");
      $("rx-empty").removeAttribute("hidden");
      return;
    }
    
    data.forEach(function(country){
      var tile = createTileElement(
        country.iso_3166_1 || "",
        country.name || "",
        country.stationcount || 0,
        "country"
      );
      tile.addEventListener("click", function(){
        state.parent = { type: "country", code: country.iso_3166_1, name: country.name };
        state.viewMode = "stations";
        state.tagFilter = "";
        renderMain();
      });
      container.appendChild(tile);
    });
  });
}

function renderGenres(container){
  var seq = renderSeq;
  fetchGenres().then(function(data){
    if(seq !== renderSeq) return;   // RX-12
    if(!data || data.length === 0){
      $("rx-empty").textContent = t("noresults");
      $("rx-empty").removeAttribute("hidden");
      return;
    }
    
    data.forEach(function(genre){
      var tile = createTileElement(
        "#" + genre.name,
        genre.name,
        genre.stationcount || 0,
        "genre"
      );
      tile.addEventListener("click", function(){
        state.parent = { type: "genre", tag: genre.name, name: genre.name };
        state.viewMode = "stations";
        renderMain();
      });
      container.appendChild(tile);
    });
  });
}

// RX-MORE: Discover shows one of four lists, picked with chips:
// Top (votes), Trending now (clicktrend), Recently added or updated
// (changetimestamp) and Random (a new draw on every "More").
var DISCOVER_KINDS = ["top", "trend", "fresh", "random"];

function renderDiscover(container){
  // W3-5: surprise-me tile first
  var dice = document.createElement("button");
  dice.type = "button";
  dice.className = "rx-tile";
  dice.innerHTML = '<span class="rx-tile-flag">🎲</span>' +
    '<div class="rx-tile-body"><div class="rx-tile-name">' + esc(t("random")) + '</div>' +
    '<div class="rx-tile-count">' + esc(t("random.hint")) + '</div></div>';
  dice.addEventListener("click", surpriseMe);
  container.appendChild(dice);
  
  var kind = DISCOVER_KINDS.indexOf(state.discover) >= 0 ? state.discover : "top";
  var chips = document.createElement("div");
  chips.className = "rx-chips";
  chips.id = "rx-disc-chips";
  chips.setAttribute("role", "group");
  chips.setAttribute("aria-label", t("disc.label"));
  DISCOVER_KINDS.forEach(function(k){
    var chip = document.createElement("button");
    chip.type = "button";
    chip.className = "rx-chip" + (k === kind ? " on" : "");
    chip.dataset.kind = k;
    chip.setAttribute("aria-pressed", k === kind ? "true" : "false");
    chip.textContent = t("disc." + k);
    chip.addEventListener("click", function(){
      state.discover = k;
      renderMain();
    });
    chips.appendChild(chip);
  });
  container.appendChild(chips);
  renderPagedList(container, kind, "", null);
}

function surpriseMe(){
  // Pool: cached top list first (instant, offline-friendly), else
  // a fresh fetch. Honest offline: no pool + no network → nothing
  // happens (the offline banner is already speaking).
  var pool = getCached("list_top__0", true) || [];
  if(pool.length){
    var st = pool[Math.floor(Math.random() * pool.length)];
    playStation(st);
    return;
  }
  fetchTopVoted().then(function(data){
    if(data && data.length){
      var st = data[Math.floor(Math.random() * data.length)];
      playStation(st);
    }
  });
}

// RX-MORE: a station list that grows a page at a time. Every page
// goes through RT.dedupe with the keys of the pages before it, so a
// station shows once. filter (optional): row → bool (country tag
// chips). onFirst (optional): rows of page 0, before they are shown.
function renderPagedList(container, kind, arg, filter, onFirst){
  var seq = renderSeq;
  var seen = { s: {}, n: {} };
  var page = 0, shown = 0;
  var more = document.createElement("button");
  more.type = "button";
  more.className = "rx-chip rx-more";
  more.id = "rx-more";
  more.textContent = t(kind === "random" ? "more.random" : "more.stations");
  function load(){
    more.disabled = true;
    more.textContent = t("more.loading");
    fetchList(kind, arg, page).then(function(data){
      if(seq !== renderSeq) return;   // RX-12: a newer view owns the list
      if(more.parentNode) more.parentNode.removeChild(more);
      if(page === 0 && onFirst) onFirst(data || []);
      var rows = RT ? RT.dedupe(data, seen) : (data || []);
      rows.forEach(function(station){
        if(filter && !filter(station)) return;
        container.appendChild(createStationCard(station));
        shown++;
      });
      if(!shown && (!data || data.length < (RT ? RT.PAGE : 100))){
        $("rx-empty").textContent = t("noresults");
        $("rx-empty").removeAttribute("hidden");
      }
      // a full page means there may be more; random always draws again
      if(data && data.length >= (RT ? RT.PAGE : 100)){
        page++;
        more.disabled = false;
        more.textContent = t(kind === "random" ? "more.random" : "more.stations");
        container.appendChild(more);
      }
    });
  }
  more.addEventListener("click", load);
  load();
}

function createTileElement(flagOrHash, label, count, type){
  var btn = document.createElement("button");
  btn.type = "button";
  btn.className = "rx-tile";
  
  var icon = "";
  if(type === "country"){
    icon = '<span class="rx-tile-flag">' + getFlagEmoji(flagOrHash) + '</span>';
  }else if(type === "language"){
    icon = '<span class="rx-tile-hash rx-tile-lang">' + esc(String(flagOrHash || "").slice(0, 3).toUpperCase() || "··") + '</span>';
  }else{
    icon = '<span class="rx-tile-hash">#</span>';
  }
  
  btn.innerHTML = icon +
    '<div class="rx-tile-body"><div class="rx-tile-name">' + esc(label) + '</div>' +
    '<div class="rx-tile-count">' + count + ' ' + t("stations") + '</div></div>';
  
  return btn;
}

function getFlagEmoji(cc){
  if(!cc || cc.length !== 2) return "🌐";
  var codePoints = cc.toUpperCase().split("").map(function(c){
    return 127397 + c.charCodeAt(0);
  });
  return String.fromCodePoint.apply(String, codePoints);
}

function renderFavorites(container){
  // Import stations (M3U / PLS / XSPF / CSV): always on top of the view
  var bar = document.createElement("div");
  bar.className = "rx-fav-tools";
  var imp = document.createElement("button");
  imp.type = "button";
  imp.className = "rx-chip";
  imp.id = "rx-imp-open";
  imp.textContent = t("imp.btn");
  imp.title = t("imp.tip");
  imp.addEventListener("click", startImport);
  bar.appendChild(imp);
  container.appendChild(bar);
  if(!state.data || !state.data.favorites || state.data.favorites.length === 0){
    return;
  }
  
  state.data.favorites.forEach(function(fav){
    var card = createStationCard({
      stationuuid: fav.stationuuid,
      name: fav.name,
      url_resolved: fav.url_resolved,
      // an imported station's logo (https only, from its list)
      favicon: typeof fav.favicon === "string" && /^https:\/\//i.test(fav.favicon) ? fav.favicon : "",
      codec: fav.codec,
      bitrate: fav.bitrate,
      countrycode: fav.countrycode
    });
    container.appendChild(card);
  });
}

function renderRecents(container){
  if(!state.recents || state.recents.length === 0){
    return;
  }
  
  state.recents.forEach(function(rec){
    var card = createStationCard(rec);
    container.appendChild(card);
  });
}

function renderStationsByCountry(container, code){
  // W3-8: tag filter chips — the most popular tags of the first page.
  // A chip filters this page and every page loaded after it.
  var tag = state.tagFilter;
  var chipsAt = document.createElement("div");
  chipsAt.className = "rx-chips";
  container.appendChild(chipsAt);
  renderPagedList(container, "country", code, tag ? function(st){
    return String(st.tags || "").indexOf(tag) !== -1;
  } : null, function(data){
    var counts = {};
    data.forEach(function(s){
      String(s.tags || "").split(",").forEach(function(tg){
        tg = tg.trim();
        if(tg) counts[tg] = (counts[tg] || 0) + 1;
      });
    });
    Object.keys(counts).sort(function(a, b){
      return counts[b] - counts[a];
    }).slice(0, 12).forEach(function(tg){
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "rx-chip";
      chip.textContent = tg;
      if(tag === tg) chip.classList.add("on");
      chip.addEventListener("click", function(){
        state.tagFilter = (state.tagFilter === tg) ? "" : tg;
        renderMain();
      });
      chipsAt.appendChild(chip);
    });
    if(!chipsAt.firstChild) chipsAt.remove();
  });
}

function renderStationsByTag(container, tag){
  renderPagedList(container, "tag", tag, null);
}

function renderStationsByLanguage(container, lang){
  renderPagedList(container, "language", lang, null);
}

function renderSearchResults(container){
  renderPagedList(container, "search", state.searchQuery, null);
}

function renderLanguages(container){
  var seq = renderSeq;
  fetchLanguages().then(function(data){
    if(seq !== renderSeq) return;   // RX-12
    if(!data || data.length === 0){
      $("rx-empty").textContent = t("noresults");
      $("rx-empty").removeAttribute("hidden");
      return;
    }
    var ui = activeLang();
    data.map(function(l){
      return { row: l, label: RT ? RT.langLabel(l, ui) : l.name };
    }).sort(function(a, b){
      return b.row.stationcount - a.row.stationcount;
    }).forEach(function(x){
      var tile = createTileElement(x.row.iso_639 || "", x.label, x.row.stationcount || 0, "language");
      tile.addEventListener("click", function(){
        state.parent = { type: "language", lang: x.row.name, name: x.label };
        state.viewMode = "stations";
        renderMain();
      });
      container.appendChild(tile);
    });
  });
}

function createStationCard(station){
  var card = document.createElement("div");
  card.className = "rx-card";
  card.dataset.uuid = station.stationuuid;
  
  // Check if currently playing
  var hs = getHostState();
  if(hs.current && hs.current.stationuuid === station.stationuuid && hs.playing){
    card.classList.add("playing");
  }
  
  var initials = (station.name || "?").substring(0,2).toUpperCase();
  var logoHtml = '<div class="rx-logo">' + esc(initials) + '</div>';
  if(station.favicon){
    // W3-1 (RX-N1): no preload — the image loads only when the
    // card is in the DOM (lazy). Initials stay underneath the
    // overlay and show through if the image errors (self-remove).
    logoHtml = '<div class="rx-logo" style="position:relative;">' + esc(initials) +
      '<img src="' + esc(station.favicon) + '" alt="" loading="lazy" ' +
      'style="position:absolute;left:0;top:0;width:100%;height:100%;object-fit:contain;" ' +
      'data-drop-on-error></div>';
  }
  
  var metaStr = "";
  if(station.bitrate) metaStr += station.bitrate + " kbps";
  if(station.codec) metaStr += (metaStr ? " · " : "") + station.codec;
  if(station.countrycode) metaStr += (metaStr ? " · " : "") + station.countrycode;
  
  card.innerHTML = logoHtml +
    '<div class="rx-card-body"><div class="rx-card-name">' + esc(station.name) + '</div>' +
    '<div class="rx-card-meta">' + esc(metaStr) + '</div></div>';
  
  card.addEventListener("click", function(){
    playStation(station);
  });
  
  return card;
}

function playStation(station){
  // Add to recents
  addRecent(station);
  
  // Play via host
  host.api.play(station);
  
  // Show player bar if hidden
  var player = $("rx-player");
  if(player) player.removeAttribute("hidden");
  
  updatePlayerUI();
  highlightPlayingCard(station.stationuuid);
  
  // FIX-3: Send notification
  transientNote(station.name);
}

// W3-7: single-source highlight — clears any previous .playing
// card, marks and scrolls to the new one. Called from playStation
// only (cards are also re-marked at render time).
function highlightPlayingCard(uuid){
  if(!uuid) return;
  var list = $("rx-list");
  if(!list) return;
  var prev = list.querySelector(".rx-card.playing");
  if(prev) prev.classList.remove("playing");
  // stationuuid chars are [a-z0-9-] — attribute-selector safe
  var card = list.querySelector('.rx-card[data-uuid="' + uuid + '"]');
  if(card){
    card.classList.add("playing");
    card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

/* ===== MAP (RX-MORE W2) ===== */
// Stations with coordinates from radio-browser on OpenStreetMap
// tiles, through the Leaflet copy Maps already ships (loaded on the
// first visit). A dot plays its station. The list follows the view:
// the best voted 300 within reach of the centre. "Near me" asks the
// device's position once, on a tap; it is rounded to about 11 km
// (RT.geoArg) before it is used and never stored.
var mapState = { map: null, layer: null, renderer: null, timer: null, seq: 0 };
var leafletReady = null;

function ensureLeaflet(){
  if(window.L && window.L.map) return Promise.resolve(window.L);
  if(leafletReady) return leafletReady;
  leafletReady = new Promise(function(resolve, reject){
    var v = SCRIPT_V ? "?v=" + encodeURIComponent(SCRIPT_V) : "";
    var css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "../vendor/leaflet.css" + v;
    document.head.appendChild(css);
    var js = document.createElement("script");
    js.src = "../vendor/leaflet.js" + v;
    js.onload = function(){ if(window.L && window.L.map) resolve(window.L); else reject(new Error("leaflet")); };
    js.onerror = function(){ leafletReady = null; js.remove(); reject(new Error("leaflet")); };
    document.head.appendChild(js);
  });
  return leafletReady;
}

function closeMap(){
  if(mapState.timer){ clearTimeout(mapState.timer); mapState.timer = null; }
  if(mapState.map){ try{ mapState.map.remove(); }catch(e){} }
  mapState.map = null; mapState.layer = null; mapState.renderer = null;
  mapState.seq++;
}

function renderMap(container){
  var seq = renderSeq;
  var wrap = document.createElement("div");
  wrap.className = "rx-map-wrap";
  var box = document.createElement("div");
  box.id = "rx-map";
  box.className = "rx-map";
  box.setAttribute("role", "region");
  box.setAttribute("aria-label", t("view.map"));
  var bar = document.createElement("div");
  bar.className = "rx-map-bar";
  var near = document.createElement("button");
  near.type = "button";
  near.id = "rx-map-near";
  near.className = "rx-chip";
  near.textContent = t("map.near");
  near.title = t("map.near.tip");
  var note = document.createElement("span");
  note.className = "rx-map-note";
  note.id = "rx-map-note";
  note.setAttribute("aria-live", "polite");
  note.textContent = t("more.loading");
  bar.appendChild(near);
  bar.appendChild(note);
  wrap.appendChild(bar);
  wrap.appendChild(box);
  container.appendChild(wrap);
  ensureLeaflet().then(function(L){
    if(seq !== renderSeq) return;   // RX-12: the person moved on
    var map = L.map(box, { zoomControl: true, attributionControl: true, worldCopyJump: true, minZoom: 2, maxZoom: 15 });
    map.setView([45, 15], 4);
    // No {s}. subdomains (OSMF tile usage policy), as Maps.
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      crossOrigin: "anonymous",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · <a href="https://www.radio-browser.info">radio-browser.info</a>'
    }).addTo(map);
    mapState.map = map;
    mapState.layer = L.layerGroup().addTo(map);
    mapState.renderer = L.canvas({ padding: 0.3 });
    map.on("moveend", function(){
      if(mapState.timer) clearTimeout(mapState.timer);
      mapState.timer = setTimeout(loadMapStations, 450);
    });
    near.addEventListener("click", function(){
      if(!navigator.geolocation || !RT){ note.textContent = t("map.near.err"); return; }
      note.textContent = t("map.near.wait");
      navigator.geolocation.getCurrentPosition(function(pos){
        if(mapState.map !== map) return;
        var a = RT.geoArg(pos.coords.latitude, pos.coords.longitude, 0).split(",");
        map.setView([+a[0], +a[1]], 9);
      }, function(){
        if(mapState.map === map) note.textContent = t("map.near.err");
      }, { enableHighAccuracy: false, maximumAge: 600000, timeout: 15000 });
    });
    loadMapStations();
  }, function(){
    if(seq === renderSeq) note.textContent = t("map.err");
  });
}

function loadMapStations(){
  var map = mapState.map;
  if(!map || !RT) return;
  var c = map.getCenter();
  var reach = c.distanceTo(map.getBounds().getNorthEast());
  var arg = RT.geoArg(c.lat, c.lng, reach);
  var mySeq = ++mapState.seq;
  fetchList("geo", arg, 0).then(function(rows){
    if(mySeq !== mapState.seq || mapState.map !== map) return;
    var L = window.L, layer = mapState.layer, note = $("rx-map-note");
    layer.clearLayers();
    var shown = 0, playing = getHostState().current;
    var css = getComputedStyle(document.documentElement);
    var accent = (css.getPropertyValue("--accent") || "").trim() || "#6d4aff";
    var warm = (css.getPropertyValue("--warn") || "").trim() || "#e0a44c";
    RT.dedupe(rows).forEach(function(st){
      if(typeof st.geo_lat !== "number" || typeof st.geo_long !== "number") return;
      var lat = st.geo_lat, lon = st.geo_long;
      if(!isFinite(lat) || !isFinite(lon) || (lat === 0 && lon === 0)) return;
      var on = !!(playing && playing.stationuuid === st.stationuuid);
      var dot = L.circleMarker([lat, lon], {
        renderer: mapState.renderer, radius: on ? 9 : 7, weight: on ? 3 : 1.5,
        color: "#ffffff", fillColor: on ? warm : accent, fillOpacity: 0.9
      });
      // Leaflet writes a string tooltip as HTML: escape the name
      dot.bindTooltip(esc(String(st.name || "")), { direction: "top", offset: [0, -6] });
      dot.on("click", function(){
        playStation(st);
        dot.openTooltip();
      });
      dot.addTo(layer);
      shown++;
    });
    if(note) note.textContent = shown ? fmt("map.count", shown) : t("map.none");
  });
}

/* ===== PLAYER UI ===== */

function updatePlayerUI(){
  var player = $("rx-player");
  if(!player) return;
  
  var playBtn = $("rx-pl-play");
  var nameEl = $("rx-pl-name");
  var metaEl = $("rx-pl-meta");
  var favBtn = $("rx-pl-fav");
  
  if(!playBtn || !nameEl || !metaEl) return;
  
  var st = getHostState();
  
  // Play/Pause button
  if(st.playing){
    // Equalizer animation
    playBtn.innerHTML = '<div class="rx-eq"><i></i><i></i><i></i></div>';
    playBtn.setAttribute("aria-label", t("pause"));
  }else{
    playBtn.innerHTML = "▶";
    playBtn.setAttribute("aria-label", t("play"));
  }
  
  // Station info
  if(st.current){
    // W42: a station started elsewhere (a wake-up alarm) shows the bar too.
    player.removeAttribute("hidden");
    nameEl.textContent = st.current.name;
    var metaParts = [];
    if(st.current.bitrate) metaParts.push(st.current.bitrate + " kbps");
    if(st.current.codec) metaParts.push(st.current.codec);
    var eng = engineApi(), now = eng ? eng.now() : null, rec = eng ? eng.recState() : null;
    metaEl.title = "";
    if(st.flags.buffering) metaEl.innerHTML = '<span class="buf">' + t("buffering") + '</span>';
    else if(st.flags.error){
      metaEl.innerHTML = '<span class="err">' + t(st.current.insecure ? "err.insecure" : "err.stream") + '</span>';
      metaEl.title = metaEl.textContent;   // the full text when the bar cuts it (360px)
    }
    else metaEl.textContent = now ? "♪ " + now.s : metaParts.join(" · ");
    if(rec && !st.flags.error){
      var rs = document.createElement("span");
      rs.className = "rec";
      rs.textContent = "● " + RT.fmtClock(Date.now() - rec.at) + " ";
      metaEl.insertBefore(rs, metaEl.firstChild);
    }
    var moreBtn = $("rx-pl-more");
    if(moreBtn) moreBtn.classList.toggle("rec", !!rec);
  }else{
    nameEl.textContent = "";
    metaEl.textContent = "";
  }
  
  // Favorite button
  if(favBtn && st.current){
    var fav = isFavorite(st.current);
    favBtn.classList.toggle("active", fav);
    favBtn.setAttribute("aria-label", fav ? t("unfavorite") : t("favorite"));
    // Icon update
    favBtn.innerHTML = fav ? "♥" : "♡";
  }
  
  // Sleep timer chip
  updateSleepChip();
}

function togglePlayPause(){
  host.api.toggle();
  updatePlayerUI();
}

function toggleFavorite(){
  var st = getHostState();
  if(st.current){
    favoriteToggle(st.current);
    var msg = isFavorite(st.current) ? t("fav.added") : t("fav.removed");
    transientNote(msg);
    updatePlayerUI();
  }
}

/* ===== AUTOCOMPLETE ===== */

function doSearch(query){
  if(query && query.trim().length >= 3){
    state.viewMode = "search";
    state.searchQuery = query.trim();
    renderMain();
  }else{
    state.viewMode = "discover";
    state.searchQuery = "";
    state.parent = null;
    state.tagFilter = "";
    renderMain();
  }
  
  // Clear autocomplete
  var ac = $("rx-ac");
  if(ac) ac.setAttribute("hidden", "");
  state.acItems = [];
}

function renderAutocomplete(items, rect){
  var ac = $("rx-ac");
  if(!ac) return;
  
  if(!items || items.length === 0){
    ac.setAttribute("hidden", "");
    state.acItems = [];
    state.acSel = -1;
    return;
  }
  
  ac.innerHTML = "";
  state.acItems = items.slice(0, 8);
  state.acSel = -1;
  
  state.acItems.forEach(function(station, idx){
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "rx-ac-item";
    btn.dataset.idx = idx;
    
    var display = station.name || "";
    var meta = (station.country || station.countrycode) || "";
    
    btn.innerHTML = esc(display) + (meta ? ' <small>(' + esc(meta) + ')</small>' : '');
    btn.addEventListener("mouseenter", function(){ state.acSel = idx; updateAcSelection(); });
    btn.addEventListener("click", function(){ selectAcItem(station); });
    
    ac.appendChild(btn);
  });
  
  // RX-10: positioned by CSS only (absolute under the relative
  // .rx-search). Viewport coordinates from getBoundingClientRect()
  // pushed the list down and to the right of the input.
  ac.removeAttribute("hidden");
}

function updateAcSelection(){
  var ac = $("rx-ac");
  if(!ac) return;
  
  var items = ac.querySelectorAll(".rx-ac-item");
  items.forEach(function(item, idx){
    item.classList.toggle("sel", idx === state.acSel);
  });
}

function selectAcItem(station){
  var input = $("rx-search-input");
  if(input && station){
    input.value = station.name;
    input.blur();
  }
  doSearch(station.name);
  
  var ac = $("rx-ac");
  if(ac) ac.setAttribute("hidden", "");
}

/* ===== CONTINUE IN PART 3/3 ===== */

console.log("[radio] part 2/3 loaded");

/* ===== TAB HANDLERS ===== */

function setupTabs(){
  document.querySelectorAll(".rx-tab").forEach(function(tab){
    tab.addEventListener("click", function(){
      var mode = tab.id.replace("rx-tab-", "");
      state.viewMode = mode;
      state.parent = null;
      state.searchQuery = "";
      state.tagFilter = "";
      renderMain();
    });
  });
}

/* ===== SEARCH HANDLER ===== */

function setupSearch(){
  var input = $("rx-search-input");
  if(!input) return;
  
  var clearBtn = $("rx-clear-recents");
  if(clearBtn){
    clearBtn.title = t("recents.clear");
    clearBtn.setAttribute("aria-label", t("recents.clear"));
    clearBtn.addEventListener("click", clearRecents);
  }
  
  // Focus shows recents suggestions
  input.addEventListener("focus", function(){
    if(state.recents.length === 0) return;
    var seen = {};
    var suggestions = [];
    state.recents.forEach(function(s){
      if(s.name && !seen[s.name]){
        seen[s.name] = true;
        suggestions.push(s);
      }
    });
    if(suggestions.length){
      var rect = input.getBoundingClientRect();
      renderAutocomplete(suggestions.slice(0, 5), rect);
    }
  });
  
  // Debounced live search
  input.addEventListener("input", function(){
    clearTimeout(state.searchTimer);
    var val = this.value.trim();
    
    if(val.length >= 3){
      var self = this;
      state.searchTimer = setTimeout(function(){
        searchStations(val).then(function(results){
          if(self.value.trim() === val && document.activeElement === self){
            var rect = self.getBoundingClientRect();
            renderAutocomplete(results.slice(0, 8), rect);
          }
        });
      }, 300);
    }else{
      var ac = $("rx-ac");
      if(ac) ac.setAttribute("hidden", "");
      state.acItems = [];
      state.acSel = -1;
    }
  });
  
  // Keyboard navigation
  input.addEventListener("keydown", function(e){
    // RX-8 (R28): Enter without a highlighted suggestion used to do
    // nothing at all (no grid search existed outside the dropdown).
    if(e.key === "Enter" && !(state.acSel >= 0 && state.acItems[state.acSel])){
      e.preventDefault();
      clearTimeout(state.searchTimer);
      input.blur();
      doSearch(input.value);
      return;
    }
    if(state.acItems.length === 0) return;

    if(e.key === "ArrowDown"){
      e.preventDefault();
      state.acSel = Math.min(state.acSel + 1, state.acItems.length - 1);
      updateAcSelection();
    }else if(e.key === "ArrowUp"){
      e.preventDefault();
      state.acSel = Math.max(state.acSel - 1, 0);   // RX-8: was clamped at the current row
      updateAcSelection();
    }else if(e.key === "Enter"){
      e.preventDefault();
      selectAcItem(state.acItems[state.acSel]);
    }else if(e.key === "Escape"){
      e.preventDefault();
      var ac = $("rx-ac");
      if(ac) ac.setAttribute("hidden", "");
      state.acItems = [];
      state.acSel = -1;
    }
  });
  
  // Blur closes (delayed so click on item registers first)
  input.addEventListener("blur", function(){
    setTimeout(function(){
      var ac = $("rx-ac");
      if(ac) ac.setAttribute("hidden", "");
      state.acItems = [];
      state.acSel = -1;
    }, 200);
  });
  
  // Hook into renderMain to toggle clear button visibility
  var origRenderMain = renderMain;
  renderMain = function(){
    origRenderMain();
    if(clearBtn){
      clearBtn.style.display = (state.viewMode === "recents" && state.recents.length) ? "" : "none";
    }
  };
}

/* ===== W42: SHELL ENGINE, RECORDING, WAKE-UP, SONG HISTORY ===== */
// The engine (radio/tools.js) runs in the SHELL window, next to the
// audio host, so titles, a recording and a wake-up fade outlive this
// frame. Loaded here on boot (injected once per shell session).

var engineSub = null, recTicker = null;

function tf(key, vars){
  var s = t(key);
  Object.keys(vars || {}).forEach(function(k){ s = s.split("{" + k + "}").join(String(vars[k])); });
  return s;
}

function engineApi(){
  try{
    var e = hostWin().__orosRadioEngine;
    return e && e.api ? e.api : null;
  }catch(err){ return null; }
}

function ensureEngine(){
  var w = hostWin();
  var done = function(){
    try{
      if(w.OrosRadioTools && typeof w.OrosRadioTools.engine === "function") w.OrosRadioTools.engine(w);
      var api = engineApi();
      if(!api) return;
      api.hook();
      if(engineSub) engineSub();
      engineSub = api.subscribe(function(){ updatePlayerUI(); paintMore(); });
      window.addEventListener("pagehide", function(){ if(engineSub) engineSub(); });
      syncRecTicker();
      updatePlayerUI();
    }catch(e){}
  };
  if(w.OrosRadioTools){ done(); return; }
  try{
    var s = w.document.createElement("script");
    s.src = "radio/tools.js" + (SCRIPT_V ? "?v=" + SCRIPT_V : "");
    s.onload = done;
    w.document.head.appendChild(s);
  }catch(e){}
}

// The recording clock in the player bar ticks only while recording.
function syncRecTicker(){
  var api = engineApi(), on = !!(api && api.recState());
  if(on && !recTicker){
    recTicker = setInterval(function(){
      if(document.visibilityState !== "visible") return;
      updatePlayerUI(); paintMore();
      syncRecTicker();
    }, 1000);
  }else if(!on && recTicker){ clearInterval(recTicker); recTicker = null; }
}

function recDone(r){
  if(!r) return;
  var p = String(r.path || "").replace(/^\/internal\//, "");
  transientNote(r.ok ? (r.why === "limit" ? t("rec.limit") + " " : "") + tf("rec.saved", { p: p }) : t("rec.failed"));
}

/* ===== LIGHT SHOW (MU-VIZ wave 2) =====
   ../vizkit.js (OrosViz), loaded on first use with this app's ?v=; its
   stage is a full-window light over the app. The host reads a copy of
   the sound only from stations whose server allows it; the others get
   light that moves on its own, and the stage says so. The style is
   device-local ("oros-radio-viz"). */
var VIZ_KEY = "oros-radio-viz", vizStage = null, vizWait = null;
function hasViz(){ return !!(host && host.api && typeof host.api.viz === "function" && typeof host.api.vizFrame === "function"); }
function vizLabel(){ return t("viz.btn"); }
function vizStyle(){ try{ var o = JSON.parse(localStorage.getItem(VIZ_KEY) || "null"); return o && typeof o.st === "string" ? o.st : "glow"; }catch(e){ return "glow"; } }
function vizKit(){
  if(window.OrosViz) return Promise.resolve(window.OrosViz);
  if(vizWait) return vizWait;
  var ver = (document.querySelector('script[src*="radio.js"]') || {}).src || "";
  var q = (ver.match(/\?v=[^"&]+/) || [""])[0];
  vizWait = new Promise(function(resolve){
    var sc = document.createElement("script");
    sc.src = "../vizkit.js" + q;
    sc.onload = function(){ resolve(window.OrosViz || null); };
    sc.onerror = function(){ vizWait = null; sc.remove(); resolve(null); };
    document.head.appendChild(sc);
  });
  return vizWait;
}
function lightShow(){
  if(!hasViz() || vizStage) return;
  host.api.viz(true);
  vizKit().then(function(V){
    if(!V || vizStage){ if(!V) host.api.viz(false); return; }
    var unsub = host.api.subscribe(function(){ if(vizStage){ if(getHostState().current) vizStage.paint(); else vizStage.close(); } });
    vizStage = V.stage({
      lang: activeLang(), style: vizStyle(),
      title: function(){ var c = getHostState().current; return c ? c.name : ""; },
      sub: function(){
        var c = getHostState().current, api = engineApi(), now = api ? api.now() : null;
        return now && now.s ? "♪ " + now.s : c ? [c.country, c.tags ? String(c.tags).split(",")[0] : ""].filter(Boolean).join(" · ") : "";
      },
      playing: function(){ return getHostState().playing; },
      toggle: function(){ host.api.toggle(); },
      source: function(){ return host.api.vizFrame(); },
      colors: function(){ return { a: (getComputedStyle(document.documentElement).getPropertyValue("--accent") || "").trim(), bg: "#08080d" }; },
      onStyle: function(id){ try{ localStorage.setItem(VIZ_KEY, JSON.stringify({ st: id })); }catch(e){} },
      onClose: function(){ vizStage = null; try{ unsub(); }catch(e){} try{ host.api.viz(false); }catch(e){} }
    });
    // The note (light on its own) follows the stream as it loads.
    var iv = setInterval(function(){ if(!vizStage){ clearInterval(iv); return; } vizStage.paint(); }, 1000);
  });
}

function toggleRec(){
  var api = engineApi(), st = getHostState();
  if(!api || !st.current) return;
  if(api.recState()){ api.recStop("user"); syncRecTicker(); paintMore(); return; }
  var btn = $("rx-rec-btn");
  if(btn) btn.disabled = true;
  api.recStart(st.current, recDone).then(function(r){
    if(btn) btn.disabled = false;
    if(!r || !r.ok) transientNote(t("rec.err." + ((r && r.code) || "http")));
    syncRecTicker();
    updatePlayerUI();
    paintMore();
  });
}

function alarmsApi(){
  try{
    var a = window.parent && window.parent !== window ? window.parent.orosAlarms : window.orosAlarms;
    return a && typeof a.add === "function" && typeof a.list === "function" ? a : null;
  }catch(e){ return null; }
}

function fmtAlarm(at){
  var d = new Date(at), loc = activeLocale();
  var time = d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" });
  var today = new Date(); today.setHours(0, 0, 0, 0);
  var days = Math.floor((new Date(at).setHours(0, 0, 0, 0) - today.getTime()) / 86400000);
  return days > 0 && days < 7 ? d.toLocaleDateString(loc, { weekday: "short" }) + " " + time : time;
}

function setWake(id, station){
  var payload = sliceGet();
  payload.wake = payload.wake || {};
  payload.wake[id] = { m: Date.now(), st: station ? RT.normWakeStation(station) : null };
  sliceSet(payload);
  commitLocal();
}

function removeWake(id){
  var A = alarmsApi();
  if(A && typeof A.remove === "function"){
    var live = A.list().some(function(a){ return a && a.id === id; });
    if(live) A.remove(id);
  }
  setWake(id, null);
  buildMore();
}

function el(tag, cls, text){
  var n = document.createElement(tag);
  if(cls) n.className = cls;
  if(text !== undefined && text !== null) n.textContent = text;
  return n;
}

function btn(label, cls, fn){
  var b = el("button", cls, label);
  b.type = "button";
  b.addEventListener("click", fn);
  return b;
}

/* ===== SETTINGS (AUDIO-1 K4) ===== */
// One settings page for Music, Radio and Podcasts: Radio's own part,
// with the row that leads to the other two (audiotabs.js).
function openSettings(){
  var dlg = $("rx-set-dlg");
  if(!dlg){
    dlg = document.createElement("dialog");
    dlg.id = "rx-set-dlg";
    dlg.className = "rx-dlg";
    var box0 = el("div", "rx-sleep-content rx-more");
    box0.id = "rx-set-box";
    dlg.appendChild(box0);
    document.body.appendChild(dlg);
    dlg.addEventListener("click", function(e){ if(e.target === dlg) dlg.close(); });
  }
  var box = $("rx-set-box");
  box.textContent = "";
  var head = el("div", "rx-more-head");
  head.appendChild(el("h3", "", t("set.title")));
  head.appendChild(btn("✕", "rx-x", function(){ dlg.close(); }));
  head.lastChild.setAttribute("aria-label", t("close"));
  box.appendChild(head);
  if(window.OrosAudioTabs) box.appendChild(window.OrosAudioTabs.settingsNav());

  var sec = el("section", "rx-sec");
  var favs = state.data && Array.isArray(state.data.favorites) ? state.data.favorites.length : 0;
  sec.appendChild(el("p", "rx-note", fmt("set.fav", favs)));
  sec.appendChild(btn(t("imp.btn"), "rx-sleep-preset", function(){ dlg.close(); startImport(); }));
  box.appendChild(sec);

  var rs = el("section", "rx-sec");
  rs.appendChild(el("p", "rx-note", fmt("set.rec", state.recents.length)));
  var rb = btn(t("recents.clear"), "rx-sleep-preset", function(){ dlg.close(); clearRecents(); });
  if(!state.recents.length) rb.disabled = true;
  rs.appendChild(rb);
  box.appendChild(rs);

  var cs = el("section", "rx-sec");
  cs.appendChild(btn(t("set.cache"), "rx-sleep-preset", function(){
    purgeCache();
    dlg.close();
    transientNote(t("set.cacheDone"));
  }));
  cs.appendChild(el("p", "rx-note", t("set.cacheNote")));
  box.appendChild(cs);

  // AUDIO-1 K5: ListenBrainz for Radio (radio/tools.js lbRadio)
  var ls = el("section", "rx-sec");
  var hasLb = false;
  try{ hasLb = !!localStorage.getItem("oros-music-lb"); }catch(e){}
  var lw = el("label", "rx-check");
  var lc = el("input"); lc.type = "checkbox"; lc.id = "rx-set-lb";
  try{ lc.checked = localStorage.getItem("oros-radio-lb") === "1"; }catch(e){}
  lc.disabled = !hasLb && !lc.checked;
  lc.addEventListener("change", function(){ try{ if(lc.checked) localStorage.setItem("oros-radio-lb", "1"); else localStorage.removeItem("oros-radio-lb"); }catch(e){} });
  lw.appendChild(lc); lw.appendChild(el("span", "", t("set.lb")));
  ls.appendChild(lw);
  ls.appendChild(el("p", "rx-note", t(hasLb ? "set.lbNote" : "set.lbNone")));
  box.appendChild(ls);

  box.appendChild(el("p", "rx-note", t("set.more")));
  if(!dlg.open) dlg.showModal();
}

function openMoreDialog(){
  var dlg = $("rx-more-dlg");
  if(!dlg){
    dlg = document.createElement("dialog");
    dlg.id = "rx-more-dlg";
    dlg.className = "rx-dlg";
    var box = el("div", "rx-sleep-content rx-more");
    box.id = "rx-more-box";
    dlg.appendChild(box);
    document.body.appendChild(dlg);
    dlg.addEventListener("click", function(e){ if(e.target === dlg) dlg.close(); });
  }
  buildMore();
  if(!dlg.open) dlg.showModal();
  paintMore();
}

function buildMore(){
  var box = $("rx-more-box");
  if(!box) return;
  box.textContent = "";
  var st = getHostState(), cur = st.current, api = engineApi();
  var head = el("div", "rx-more-head");
  head.appendChild(el("h3", "", cur ? cur.name : t("more.title")));
  head.appendChild(btn("✕", "rx-x", function(){ $("rx-more-dlg").close(); }));
  head.lastChild.setAttribute("aria-label", t("close"));
  box.appendChild(head);

  // Now playing + history
  var sec = el("section", "rx-sec");
  sec.appendChild(el("h4", "", t("now.playing")));
  var now = el("p", "rx-now"); now.id = "rx-more-now";
  sec.appendChild(now);
  // AUDIO-1 K5 ("find the song"): Music's search for what the station names
  var fb = btn(t("find.btn"), "rx-sleep-preset", function(){
    var api2 = engineApi(), n = api2 ? api2.now() : null;
    if(!n || !n.s) return;
    $("rx-more-dlg").close();
    window.__orosOpenAt({ tab: "music", findSong: { q: n.s.replace(/\s+[-–—]\s+/, " ") } });
  });
  fb.id = "rx-find-btn";
  sec.appendChild(fb);
  sec.appendChild(btn(t("hist.open"), "rx-sleep-preset", openHistory));
  // MU-VIZ wave 2: the light show over the whole window.
  if(cur && hasViz()){
    var lb = btn(vizLabel(), "rx-sleep-preset", function(){ $("rx-more-dlg").close(); lightShow(); });
    lb.id = "rx-viz-btn";
    sec.appendChild(lb);
  }
  box.appendChild(sec);

  // Recording
  if(cur && api){
    var rs = el("section", "rx-sec");
    var rb = btn(t("rec.start"), "rx-sleep-preset rx-rec-btn", toggleRec); rb.id = "rx-rec-btn";
    rs.appendChild(rb);
    var rst = el("span", "rx-rec-st"); rst.id = "rx-rec-st";
    rs.appendChild(rst);
    rs.appendChild(el("p", "rx-note", t("rec.note")));
    box.appendChild(rs);
  }

  // Wake-up alarms
  var ws = el("section", "rx-sec");
  ws.appendChild(el("h4", "", t("wake.title")));
  var A = alarmsApi();
  if(!A || !RT){
    ws.appendChild(el("p", "rx-note", t("wake.noalarms")));
  }else{
    if(cur){
      var form = el("div", "rx-wake-form");
      var tl = el("label", "rx-field"); tl.appendChild(el("span", "", t("wake.time")));
      var ti = el("input"); ti.type = "time"; ti.value = "07:00"; ti.required = true;
      tl.appendChild(ti); form.appendChild(tl);
      var rl = el("label", "rx-field"); rl.appendChild(el("span", "", t("wake.repeat")));
      var rsel = el("select");
      [["once", t("wake.once")], ["daily", t("wake.daily")]].forEach(function(o){
        var op = el("option", "", o[1]); op.value = o[0]; rsel.appendChild(op);
      });
      rl.appendChild(rsel); form.appendChild(rl);
      form.appendChild(btn(t("wake.set"), "rx-sleep-preset rx-primary", function(){
        var m = /^(\d{1,2}):(\d{2})/.exec(ti.value || "");
        if(!m) return;
        var at = RT.nextAt(+m[1], +m[2], Date.now());
        var id = A.add({ at: at, label: tf("wake.label", { s: cur.name }).slice(0, 60), repeat: rsel.value });
        if(!id) return;
        setWake(id, cur);
        transientNote(tf("wake.done", { t: fmtAlarm(at), s: cur.name }));
        buildMore();
      }));
      ws.appendChild(form);
    }
    var alarms = A.list() || [], byId = {};
    alarms.forEach(function(a){ if(a && a.id) byId[a.id] = a; });
    var wake = (state.data && state.data.wake) || {};
    var ids = Object.keys(wake).filter(function(id){ return wake[id] && wake[id].st; })
      .sort(function(a, b){ return ((byId[a] || {}).at || 9e15) - ((byId[b] || {}).at || 9e15); });
    if(ids.length){
      ws.appendChild(el("h4", "rx-sub", t("wake.list")));
      var ul = el("ul", "rx-wake-list");
      ids.forEach(function(id){
        var a = byId[id], li = el("li");
        var txt = el("span", "rx-wake-txt");
        txt.appendChild(el("b", "", a ? fmtAlarm(a.at) + (a.repeat === "daily" ? " ↻" : "") : t("wake.gone")));
        txt.appendChild(el("span", "", " " + wake[id].st.name));
        li.appendChild(txt);
        li.appendChild(btn(t("wake.remove"), "rx-sleep-preset rx-small", function(){ removeWake(id); }));
        ul.appendChild(li);
      });
      ws.appendChild(ul);
    }
    // An alarm made in Time can play this station too.
    var free = alarms.filter(function(a){ return a && a.id && !(wake[a.id] && wake[a.id].st); });
    if(cur && free.length){
      ws.appendChild(el("p", "rx-note", t("wake.link")));
      var lf = el("div", "rx-wake-form");
      var ls = el("select");
      free.forEach(function(a){ var op = el("option", "", fmtAlarm(a.at) + (a.label ? " · " + a.label : "")); op.value = a.id; ls.appendChild(op); });
      ls.setAttribute("aria-label", t("wake.link"));
      lf.appendChild(ls);
      lf.appendChild(btn(t("wake.linkBtn"), "rx-sleep-preset", function(){
        if(ls.value){ setWake(ls.value, cur); buildMore(); }
      }));
      ws.appendChild(lf);
    }
    ws.appendChild(el("p", "rx-note", t("wake.note")));
  }
  box.appendChild(ws);
  paintMore();
}

function paintMore(){
  var dlg = $("rx-more-dlg");
  if(!dlg || !dlg.open) return;
  var api = engineApi(), st = getHostState();
  var nowEl = $("rx-more-now");
  if(nowEl){
    var now = api ? api.now() : null, m = api && st.current ? api.method(st.current.stationuuid) : "";
    nowEl.textContent = now ? now.s : (m === "none" || !st.playing) ? t("now.none") : t("now.wait");
    nowEl.classList.toggle("dim", !now);
  }
  var fbn = $("rx-find-btn");
  if(fbn) fbn.disabled = !(api && api.now());
  var rb = $("rx-rec-btn"), rs = $("rx-rec-st");
  if(rb && api){
    var rec = api.recState();
    rb.textContent = rec ? "■ " + t("rec.stop") : "● " + t("rec.start");
    rb.classList.toggle("on", !!rec);
    if(rs) rs.textContent = rec ? RT.fmtClock(Date.now() - rec.at) + " · " + RT.fmtBytes(rec.bytes) : "";
  }
}

function openHistory(){
  var dlg = $("rx-hist-dlg");
  if(!dlg){
    dlg = document.createElement("dialog");
    dlg.id = "rx-hist-dlg";
    dlg.className = "rx-dlg";
    var box = el("div", "rx-sleep-content rx-more");
    box.id = "rx-hist-box";
    dlg.appendChild(box);
    document.body.appendChild(dlg);
    dlg.addEventListener("click", function(e){ if(e.target === dlg) dlg.close(); });
  }
  var b = $("rx-hist-box"), api = engineApi();
  b.textContent = "";
  var head = el("div", "rx-more-head");
  head.appendChild(el("h3", "", t("hist.title")));
  head.appendChild(btn("✕", "rx-x", function(){ dlg.close(); }));
  head.lastChild.setAttribute("aria-label", t("close"));
  b.appendChild(head);
  var list = api ? api.history() : [];
  if(!list.length) b.appendChild(el("p", "rx-note", t("hist.empty")));
  else{
    var ul = el("ul", "rx-hist");
    var loc = activeLocale(), today = new Date().toDateString();
    list.forEach(function(h){
      var li = el("li"), d = new Date(h.t);
      li.appendChild(el("span", "rx-hist-t", (d.toDateString() === today ? "" : d.toLocaleDateString(loc, { day: "numeric", month: "short" }) + " ") +
        d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" })));
      var tx = el("span", "rx-hist-s");
      tx.appendChild(el("b", "", h.s));
      tx.appendChild(el("span", "rx-hist-n", h.n));
      li.appendChild(tx);
      ul.appendChild(li);
    });
    b.appendChild(ul);
    b.appendChild(btn(t("hist.clear"), "rx-sleep-btn", function(){ if(api) api.clearHistory(); openHistory(); }));
  }
  b.appendChild(el("p", "rx-note", t("hist.note")));
  if(!dlg.open) dlg.showModal();
}

/* ===== PLAYER CONTROLS ===== */

function setupPlayerControls(){
  var playBtn = $("rx-pl-play");
  var favBtn  = $("rx-pl-fav");
  var sleepBtn = $("rx-pl-sleep");
  var stopBtn = $("rx-pl-stop");
  
  if(playBtn)  playBtn.addEventListener("click", togglePlayPause);
  if(favBtn){ favBtn.addEventListener("click", toggleFavorite); favBtn.setAttribute("aria-label", t("favorite")); }
  if(sleepBtn) sleepBtn.addEventListener("click", openSleepDialog);
  // CAST-1: "Play on…" (cast.js): another output or a TV. The audio
  // element lives in the shell, so a TV keeps playing after Radio closes.
  var castBtn = $("rx-pl-cast");
  if(castBtn){
    if(window.OrosCast){
      var castCtl = window.OrosCast.attach({ app: "radio", button: castBtn, lang: activeLang(),
        media: function(){ return host.audio; }, kind: "audio",
        title: function(){ var c = getHostState().current; return c ? c.name : ""; } });
      // A TV or speaker found through orOS Bridge follows the station; this
      // device stays quiet while it plays.
      if(host.audio) host.audio.addEventListener("play", function(){
        if(castCtl.remote() === "connected") castCtl.update();
      });
    }else{
      castBtn.setAttribute("hidden", "");
    }
  }
  var gear = $("rx-gear");   // AUDIO-1 K4
  if(gear){
    gear.addEventListener("click", openSettings);
    gear.setAttribute("aria-label", t("set.btn"));
    gear.title = t("set.btn");
  }
  var moreBtn = $("rx-pl-more");
  if(moreBtn){
    moreBtn.addEventListener("click", openMoreDialog);
    moreBtn.setAttribute("aria-label", t("more"));
    moreBtn.title = t("more");
  }
  if(stopBtn){
    stopBtn.addEventListener("click", function(){
      host.api.stop();
      var player = $("rx-player");
      if(player) player.setAttribute("hidden", ""); // hide the bar
      updatePlayerUI();
    });
    stopBtn.setAttribute("aria-label", t("stop"));
    stopBtn.title = t("stop");
  }
}

/* ===== SLEEP CHIP ===== */

function updateSleepChip(){
  var chip = $("rx-sleep-chip");
  if(!chip) return;
  
  var st = getHostState();
  if(st.sleepUntil && st.sleepUntil > Date.now()){
    var minsLeft = Math.ceil((st.sleepUntil - Date.now()) / 60000);
    chip.textContent = fmt("sleep.remaining", minsLeft);
    chip.removeAttribute("hidden");
  }else{
    chip.setAttribute("hidden", "");
  }
}

/* ===== PALETTE INHERITANCE (iframe theme bridge) ===== */

// CSS custom properties do NOT cross document boundaries, so an
// iframe app never inherits shell variables naturally. This bridge
// copies the shell's LIVE computed variables onto the radio root
// (boot + every skin/theme swap via MutationObserver).
var SHELL_VAR_MAP = [
  // [shell variable, radio variable]
  ["--accent",   "--accent"],
  ["--accent-ink", "--accent-ink"],
  ["--bg",       "--bg"],
  ["--panel-bg", "--panel"],
  ["--text",     "--fg"],
  ["--text-dim", "--muted"],
  ["--border",   "--line"],
  ["--danger",   "--danger"],
  ["--warn",     "--warn"],
  ["--ok",       "--ok"]
];

function readShellVar(name){
  try{
    var v = getComputedStyle(window.parent.document.documentElement)
            .getPropertyValue(name);
    v = (v || "").trim();
    if(v) return v;
  }catch(e){}
  return null;
}

// hex → rgba(), used to derive a soft tint that follows the
// accent (replaces the old hardcoded purple tints in radio.css)
function hexToRgba(hex, alpha){
  var m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex || "").trim());
  if(!m) return null;
  var h = m[1];
  if(h.length === 3) h = h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
  return "rgba(" + parseInt(h.slice(0,2),16) + "," +
                  parseInt(h.slice(2,4),16) + "," +
                  parseInt(h.slice(4,6),16) + "," + alpha + ")";
}

function inheritPalette(){
  var root = document.documentElement;
  SHELL_VAR_MAP.forEach(function(pair){
    var v = readShellVar(pair[0]);
    if(v) root.style.setProperty(pair[1], v);
  });
  var acc = readShellVar("--accent") || "#6d4aff";
  var soft = hexToRgba(acc, 0.14);
  if(soft) root.style.setProperty("--accent-soft", soft);
}

// LIVE palette tracking: a MutationObserver on the parent <html>
// re-runs the full bridge instantly on skin/theme swaps — zero
// timers, zero polls. If observation fails, the boot value from
// inheritPalette() stands (graceful degradation).
function watchPalette(){
  try{
    var apply = function(){ inheritPalette(); };
    new MutationObserver(apply).observe(
      window.parent.document.documentElement, {
        attributes: true,
        attributeFilter: ["data-skin", "data-theme"]
      });
  }catch(e){ /* same-origin read failed — boot value stands */ }
}

/* ===== DEEP LINK RECEIVER ===== */

window.__orosRadioOpen = function(stationUuid){
  // Called live from the shell (§9i bridge) or from
  // consumeDeepLink() at boot. Look recents first (fresh URLs),
  // favorites second.
  var station = state.recents.find(function(s){
    return s.stationuuid === stationUuid;
  });
  if(!station && state.data){
    station = state.data.favorites.find(function(f){
      return f.stationuuid === stationUuid;
    });
  }
  // W42: a wake-up alarm's station (maybe neither recent nor favourite).
  if(!station && state.data && state.data.wake){
    Object.keys(state.data.wake).forEach(function(id){
      var r = state.data.wake[id];
      if(!station && r && r.st && r.st.stationuuid === stationUuid) station = r.st;
    });
  }
  var waking = false;
  try{ waking = sessionStorage.getItem("oros-radio-wake") === "1"; sessionStorage.removeItem("oros-radio-wake"); }catch(e){}
  if(!station) return;
  var eng = engineApi();
  if(waking && eng){
    addRecent(station);
    eng.wake(station);
    var player = $("rx-player");
    if(player) player.removeAttribute("hidden");
    updatePlayerUI();
    return;
  }
  playStation(station);
};

function consumeDeepLink(){
  try{
    // Bridge contract (shell §9i): the shell stores a RAW uuid
    // string (one-shot take via __orosRadioTakePending) — never a
    // JSON object. Fall back to direct sessionStorage for shells
    // predating the bridge (also a raw string there).
    var id = null;
    try{
      var w = window.parent;
      if(w && typeof w.__orosRadioTakePending === "function"){
        id = w.__orosRadioTakePending();
      }
    }catch(e){}
    if(!id){
      id = sessionStorage.getItem("oros-radio-open");
      if(id) sessionStorage.removeItem("oros-radio-open");
    }
    if(id) window.__orosRadioOpen(id);
  }catch(e){}
}

/* ===== I18N APPLICATION ===== */

function applyI18n(){
  var map = {
    "rx-tab-discover":  "tab.discover",
    "rx-tab-countries": "tab.countries",
    "rx-tab-genres":    "tab.genres",
    "rx-tab-languages": "tab.languages",
    "rx-tab-map":       "tab.map",
    "rx-tab-favorites": "tab.favorites",
    "rx-tab-recents":   "tab.recents"
  };
  Object.keys(map).forEach(function(id){
    var el = $(id);
    if(el) el.textContent = t(map[id]);
  });
  
  var input = $("rx-search-input");
  if(input){
    input.placeholder = t("search.ph");
    input.setAttribute("aria-label", t("search.ph"));
  }
  var sl = $("rx-pl-sleep");
  if(sl){ sl.setAttribute("aria-label", t("sleep.title")); sl.title = t("sleep.title"); }
}

/* ===== WIRING ===== */

function wire(){
  setupTabs();
  setupSearch();
  setupPlayerControls();
  
  // Live updates from the shell-owned host (play/pause/buffering/
  // sleep countdown) — even when state changes originate from the
  // Media Session keys while this app is closed... note: subs are
  // dead-frame-safe (notify splices failures), resubscribed at
  // every boot.
  state.unsubHost = host.api.subscribe(function(){
    updatePlayerUI();
    updateSleepChip();
  });
  
  inheritPalette();
  watchPalette();
  updateOnlineState();
  applyI18n();
}

/* ===== BOOT ===== */

function start(){
  registerSync();
  // FIX-F1: boot-load the synced slice. state.data stayed null on
  // boot, so favoriteToggle()'s null guard made every heart click
  // a silent no-op — isFavorite() always returned false and the
  // toast always said "Removed from favorites".
  state.data = sliceGet();
  loadRecents();
  sweepCache(null);   // RX-7: expired / oversized API cache from older builds
  
  // FIX-6: Check if audio is already playing from shell
  var initialState = getHostState();
  if(initialState.playing){
    var player = $("rx-player");
    if(player) player.removeAttribute("hidden");
  }
  
  renderMain();
  wire();
  ensureEngine();       // W42: titles, recording, wake-up (shell side)
  consumeDeepLink();
  // Single app (solo.js) icon shortcut { play: "last" }: the most
  // recent station again.
  // { tag }: stations of a genre (Music's artist pages, wave 6c).
  // AUDIO-1 K4: { settings } from another tab's settings; { station }
  // and { q } from Music's search (a favourite it found, "Search
  // stations for …").
  window.__orosOpenAt = function (t) {
    if (t && t.settings === true) { if (!document.querySelector("dialog[open]")) openSettings(); return; }
    if (t && typeof t.station === "string" && t.station) { window.__orosRadioOpen(t.station); return; }   // a station Music's search found
    if (t && typeof t.q === "string") {
      var q = t.q.replace(/\s+/g, " ").trim().slice(0, 100), inp = $("rx-search-input");
      if (inp) inp.value = q;
      doSearch(q);
      return;
    }
    if (t && t.play === "last" && state.recents && state.recents[0]) playStation(state.recents[0]);
    else if (t && typeof t.tag === "string") {
      var tag = t.tag.toLowerCase().replace(/[^\p{L}\p{N} &'+-]/gu, "").trim().slice(0, 40);
      if (!tag) return;
      state.parent = { type: "genre", tag: tag, name: tag };
      state.viewMode = "stations";
      renderMain();
    }
  };
  try {
    if (window.parent && window.parent !== window && typeof window.parent.__orosTakeTarget === "function")
      window.__orosOpenAt((window.OrosAudioTabs && window.OrosAudioTabs.take()) || window.parent.__orosTakeTarget("radio"));   // AUDIO-1: or a tab hands over
  } catch (e) {}
  console.log("[radio] ready — v0.3 Wave 3 complete");
}

if(document.readyState === "loading"){
  document.addEventListener("DOMContentLoaded", start);
}else{
  start();
}

console.log("[radio] part 3/3 loaded");

})();