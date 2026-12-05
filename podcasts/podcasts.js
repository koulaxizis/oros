// ============================================================
// orOS Podcasts — App logic (v1.2.0)
// Subscriptions, new episodes, an "Up next" queue, downloads for
// offline listening and a player that keeps playing when this
// window closes.
//   - the player and the synced data live in the SHELL
//     (podcasts/host.js, window.parent.__orosPodcastsHost); this
//     window is only the screen over it
//   - feeds: the Reader's shared parser (../feeds/core.js) and
//     sanitizer (../feeds/sanitize.js), read-only; transport through
//     the Reader's ../feeds/fetch.js (direct, else the Mail relay's
//     "web" operation)
//   - catalog search: Apple Podcasts + fyyd (setting: both / one /
//     none); OPML import / export through orosDialog (R33)
//   - device-local: feed cache + downloads in IndexedDB (store.js),
//     prefs "oros-podcasts-prefs" (tab, filters), the catalog's top
//     lists "oros-podcasts-top" (per country + genre, 12 h cache)
//   - phase 2: chapters (podcast:chapters JSON, else "12:34 Title"
//     lines in the notes), transcripts (podcast:transcript: SRT, VTT,
//     JSON, HTML) with search and tap-to-jump, watching video
//     episodes, search in every episode, listening statistics
//     (device-local, kept by the host), share with the time, top list
// Sections:
//   1. Constants, i18n, helpers
//   2. Host (attach / inject into the shell)
//   3. Feed cache + refresh
//   4. Downloads
//   5. Actions (subscribe, play, queue, played)
//   6. UI: toolbar, tabs, views
//   7. Episode rows + menus
//   8. Show page + show settings
//   9. Player bar + full player
//  10. Notes dialog (sanitized, sandboxed)
//  10b. Chapters, transcripts, video, share, statistics
//  11. Discover: search, add by address, OPML
//  12. Settings
//  13. Toasts, dialogs, keyboard (Contract Β)
//  14. Palette
//  15. Wiring & boot
// ============================================================
(function () {
  "use strict";

  var C = window.OrosPodcastsCore, FC = window.orosFeedsCore, FF = window.orosFeedsFetch, ST = window.OrosPodcastsStore;
  var G = window.OrosPodcastsGpodder || null;
  // The shared transport resolves any HTTP status; here a non-2xx
  // answer is an error ("gone" for 404/410) and feed bodies are text.
  function httpErr(status) { return status === 404 || status === 410 ? "gone" : "http"; }
  // Feeds without CORS go through the relay: the one set in Mail, else
  // the default relay (as Mail itself and Reader do). Without the default
  // a device that never opened Mail's relay settings loaded no such feed.
  var DEFAULT_RELAY = "https://oros-mail-relay.koulaxizis.workers.dev";   // = mail.js
  function relayOpts() { return { relay: function () { return FF.relayUrl() || DEFAULT_RELAY; } }; }
  var NET = FF && FC && {
    relayAvailable: function () { return FF.relayAvailable(relayOpts()); },
    fetchOne: function (url) {
      return FF.fetchOne(url, relayOpts()).then(function (r) {
        if (r.status < 200 || r.status >= 300) throw { code: httpErr(r.status), status: r.status };
        return r;
      });
    },
    fetchFeeds: function (reqs) {
      return FF.fetchFeeds(reqs, relayOpts()).then(function (res) {
        return res.map(function (r) {
          if (!r || r.err || r.status === 304) return r;
          if (r.status < 200 || r.status >= 300 || !r.bytes) return { url: r.url, err: httpErr(r.status), via: r.via };
          r.text = FC.decodeBytes(r.bytes, r.type);
          return r;
        });
      });
    }
  };
  var PREFS_KEY = "oros-podcasts-prefs";
  var REFRESH_MIN = 60, REFRESH_GAP = 15;      // minutes
  var KEEP_NOTES = 300, KEEP_EPS = 3000;       // per show in the cache
  var PAGE = 50;

  // ---------- 1. Constants, i18n, helpers ----------
  // orosI18n (../i18n.js): the full language code, a pack language included.
  function appLang() {
    if (window.orosI18n) return window.orosI18n.lang();
    try {
      var l = localStorage.getItem("oros-lang") || (window.parent && window.parent.orosLang) || "en";
      return l === "el" ? "el" : "en";
    } catch (e) { return "en"; }
  }
  var LANG = appLang();
  function loc() { return window.orosI18n ? window.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB"); }
  var STRINGS = {
    en: {
      "app": "Podcasts",
      "tab.now": "Listening", "tab.new": "New", "tab.lib": "Library", "tab.dl": "Downloads", "tab.find": "Discover",
      "btn.refresh": "Refresh", "btn.add": "Add podcast", "btn.more": "More", "btn.back": "Back", "btn.retry": "Try again",
      "now.playing": "Now playing", "now.next": "Up next", "now.cont": "Continue listening",
      "empty.now": "Nothing playing. Pick an episode from New or your Library.",
      "empty.next": "The queue is empty. Use “Play next” or “Add to queue” on any episode.",
      "empty.new": "No new episodes.", "empty.lib": "No podcasts yet.", "empty.libBtn": "Find a podcast",
      "empty.dl": "No downloads. Downloaded episodes play without a connection.",
      "empty.eps": "No episodes here.",
      "eps.loading": "Loading episodes…", "eps.err": "The episodes could not be loaded. The podcast's server did not answer.",
      "eps.gone": "This feed no longer exists at its address.", "eps.big": "This feed is too large to load through the relay.",
      "eps.parse": "This feed could not be read.",
      "ep.play": "Play", "ep.pause": "Pause", "ep.resume": "Resume", "ep.left": "{t} left", "ep.played": "Played",
      "ep.next": "Play next", "ep.last": "Add to queue", "ep.unqueue": "Remove from queue",
      "ep.markPlayed": "Mark as played", "ep.markUnplayed": "Mark as unplayed",
      "ep.dl": "Download", "ep.dlDel": "Delete download", "ep.dlCancel": "Cancel download", "ep.notes": "Show notes",
      "ep.link": "Open the episode page", "ep.trailer": "Trailer", "ep.bonus": "Bonus", "ep.video": "Video",
      "ep.sxe": "S{s} · E{e}", "ep.e": "E{e}", "ep.downloaded": "Downloaded", "ep.more": "More actions",
      "f.all": "All", "f.unplayed": "Unplayed", "f.progress": "In progress", "f.played": "Played", "f.dl": "Downloaded",
      "sort.new": "Newest first", "sort.old": "Oldest first", "more.eps": "Show more",
      "show.settings": "Podcast settings", "show.wake": "Wake up to the newest episode", "wake.label": "Podcasts: {s}", "show.unsub": "Unsubscribe", "show.unsubQ": "Unsubscribe from “{t}”? Its downloads are deleted too.",
      "show.allPlayed": "Mark all as played", "show.site": "Website", "show.support": "Support the show",
      "show.n": "{n} episodes", "show.updated": "Updated {d}",
      "set.speed": "Speed", "set.speedDef": "Default ({v}×)", "set.skA": "Skip the first", "set.skB": "Skip the last",
      "set.sec": "{n} s", "set.off": "Off", "set.auto": "Download new episodes automatically", "set.autoN": "Newest {n}",
      "set.save": "Save", "set.cancel": "Cancel",
      "pl.speed": "Playback speed", "pl.sleep": "Sleep timer", "pl.sleepOff": "Off", "pl.sleepMin": "{n} min",
      "pl.sleepEnd": "End of episode", "pl.sleepLeft": "Stops in {t}", "pl.back": "Back {n} s", "pl.fwd": "Forward {n} s",
      "pl.stop": "Stop", "viz.btn": "Light show", "pl.next": "Next in queue", "pl.open": "Open player", "pl.close": "Close",
      "pl.seek": "Position", "pl.buffer": "Loading…", "pl.err": "This episode could not be played.",
      "find.ph": "Search podcasts", "find.go": "Search", "find.add": "Feed, website, Apple Podcasts or Spotify address",
      "find.addBtn": "Add", "find.subscribe": "Subscribe", "find.subscribed": "Subscribed",
      "find.none": "Nothing found.", "find.off": "Catalog search is off in Settings. You can still add a podcast by its address.",
      "find.by": "{by} · {n} episodes", "find.src": "Results from {s}.", "find.opmlIn": "Import OPML", "find.opmlOut": "Export OPML",
      "find.searching": "Searching…", "find.choose": "This page has several feeds. Pick one:",
      "dl.total": "{n} downloads · {s}", "dl.free": "{s} free on this device", "dl.persist": "Keep downloads safe from automatic clean-up",
      "dl.persistOk": "Downloads are kept until you delete them.", "dl.delAll": "Delete played downloads",
      "notes.title": "Show notes", "notes.stamps": "Jump to", "notes.none": "No notes for this episode.",
      "s.title": "Settings", "s.back": "Skip back", "s.fwd": "Skip forward", "s.autoNext": "Play the next episode in the queue",
      "s.delPlayed": "Delete downloads after they are played", "s.search": "Catalog search",
      "s.search.both": "All catalogs (Apple Podcasts, fyyd, gpodder.net, Podcast Index with your key)", "s.search.apple": "Apple Podcasts only", "s.search.fyyd": "fyyd only",
      "s.search.none": "Off (add by address only)",
      "s.searchNote": "Search terms go to the catalog you pick. Your subscriptions never leave your devices except through your own encrypted sync.",
      "s.relay": "Feeds that block browsers go through the orOS relay (Settings › Connected services).", "s.noRelay": "No relay set: feeds that block browsers cannot be read. Set the orOS relay in Settings › Connected services.",
      "toast.subscribed": "Subscribed to “{t}”.", "toast.unsub": "Unsubscribed.", "toast.undo": "Undo",
      "toast.refreshed": "Up to date.", "toast.newEps": "{n} new episodes.", "toast.refreshErr": "{n} podcasts could not be refreshed.",
      "toast.dlDone": "Downloaded “{t}”.", "toast.dlCors": "This podcast host does not allow downloads. You can still stream it.",
      "toast.dlSpace": "Not enough space on this device.", "toast.dlErr": "Download failed.",
      "toast.queued": "Added to the queue.", "toast.queuedNext": "Plays next.",
      "toast.badUrl": "That is not a valid address.", "toast.noFeed": "No podcast feed found at that address.",
      "toast.notPodcast": "This feed has no audio episodes.", "toast.needRelay": "This site blocks browsers. Set up the orOS relay in Settings › Connected services to read it.",
      "toast.offline": "You are offline.", "toast.err": "Something went wrong ({c}).",
      "toast.opmlIn": "Imported {n} podcasts.", "toast.opmlNone": "No podcasts in that file.", "toast.opmlOut": "Exported {n} podcasts.",
      "toast.big": "The file is too big.", "toast.limit": "You have reached {n} podcasts.", "toast.moved": "“{t}” moved to a new address.",
      "toast.allPlayed": "All episodes marked as played.",
      "ago.now": "just now", "ago.min": "{n} min ago", "ago.h": "{n} h ago", "ago.d": "{n} d ago",
      "today": "Today", "yesterday": "Yesterday",
      "ch.title": "Chapters", "ch.prev": "Previous chapter", "ch.next": "Next chapter", "ch.link": "Chapter link",
      "tr.title": "Transcript", "tr.open": "Transcript", "tr.loading": "Loading the transcript…", "tr.err": "The transcript could not be loaded.",
      "tr.none": "The transcript is empty.", "tr.find": "Search the transcript", "tr.n": "{i} of {n}", "tr.zero": "No matches",
      "tr.prev": "Previous match", "tr.next": "Next match", "tr.follow": "Follow playback",
      "vid.watch": "Watch", "vid.title": "Video", "vid.err": "This video could not be played here.",
      "ep.share": "Share", "pl.share": "Share this moment", "toast.copied": "Copied to the clipboard.", "toast.shareErr": "Could not share.",
      "lib.search": "Search all episodes", "lib.found": "{n} episodes found", "lib.none": "No episode matches.",
      "st.title": "Listening statistics", "st.open": "Statistics", "st.week": "Last 7 days", "st.month": "Last 30 days", "st.all": "All time",
      "st.saved": "Saved by speed: {t}", "st.top": "Most listened", "st.note": "Counted on this device since {d}.", "st.empty": "Nothing counted yet. Statistics start with the next episode you play.",
      "st.h": "{h} h {m} min", "st.m": "{m} min",
      "top.title": "Popular podcasts", "top.titleGr": "Popular in Greece", "top.src": "From the Apple Podcasts charts.",
      "br.top": "Popular", "br.genres": "Genres", "br.countries": "Countries", "br.surprise": "Surprise me",
      "br.surpriseHint": "Play a random popular podcast", "br.popularIn": "Popular in", "br.allGenres": "All genres",
      "br.pickCountry": "Choose a country", "br.pickGenre": "Choose a genre", "br.findCountry": "Find a country",
      "br.empty": "Nothing to show here right now.", "br.playNewest": "Play the newest",
      "br.previewNote": "You are trying this podcast. Subscribe to keep your place and get new episodes.",
      "br.needApple": "Browsing by genre and country uses the Apple Podcasts catalog (Settings › Catalog search).",
      "br.back": "Back to browsing",
      "br.tags": "Tags", "tags.src": "Tags from gpodder.net. Results also come from Apple Podcasts keywords.",
      "tags.failed": "The tags could not be loaded right now.",
      "in.all": "Everything", "in.title": "Title", "in.author": "Hosts & publishers", "in.topic": "Topics", "in.tag": "Tags",
      "in.ph.title": "Search podcast titles", "in.ph.author": "Search hosts, authors, networks", "in.ph.topic": "Search topics and keywords",
      "in.ph.tag": "Search a tag (e.g. history)",
      "fd.btn": "Filters", "fd.in": "Search in", "fd.genre": "Genre", "fd.country": "Country (Apple Podcasts store)",
      "fd.countryAuto": "Automatic ({c})", "fd.sort": "Sort", "fs.rel": "Best match", "fs.new": "Newest episode",
      "fs.eps": "Most episodes", "fs.az": "A–Z", "fd.ex": "Hide explicit podcasts", "fd.mine": "Hide podcasts I follow",
      "fd.note": "Genre and country use the Apple Podcasts catalog; fyyd and gpodder.net rows are checked here.",
      "fd.clear": "Clear filters", "fd.explicit": "Explicit",
      "fc.src": "Catalog", "fc.genre": "Genre", "fc.by": "Host / publisher",
      "find.count": "{n} podcasts", "find.recent": "Recent", "find.recentClear": "Clear", "find.subs": "{n} subscribers",
      "pv.moreBy": "More from {by}",
      "sp.found": "From Spotify: “{s}” has an open RSS feed. Subscribe to it below.",
      "sp.none": "From Spotify: “{s}” was not found in the open catalogs. It is probably only on Spotify (no RSS), so no open player can follow it. Similar names are below.",
      "sp.episode": "This is a Spotify episode link. Paste the show's link (open.spotify.com/show/…).",
      "sp.fail": "Could not read this Spotify link right now.",
      "pi.open": "Podcast Index (your own key)…", "pi.openOn": "Podcast Index: on…", "pi.title": "Podcast Index",
      "pi.intro": "Podcast Index is the largest open podcast catalog. It is free, but each person needs their own key and secret.",
      "pi.get": "Get a free key", "pi.save": "Save", "pi.key": "API key", "pi.secret": "API secret",
      "pi.note": "Kept only on this device, sealed with a key the browser cannot export; never synced, never in a backup or orOS file. Searches go straight from your browser to Podcast Index.",
      "pi.on": "Your key is saved. Searches with “All catalogs” include Podcast Index.", "pi.badForm": "Enter the key and the secret as Podcast Index shows them.",
      "pi.saveFail": "The key could not be saved on this device.", "pi.offDone": "Podcast Index key removed from this device.",
      "pi.bad": "Podcast Index refused your key. Check it in Settings.",
      "sh.show": "Shuffle", "sh.all": "Shuffle all", "sh.none": "No unplayed episodes to shuffle.",
      "sh.done": "Playing in random order: {n} more in Up next.", "sh.one": "Playing a random episode.", "idx.label": "Jump to a letter",
      "set.notify": "Tell me about new episodes", "toast.ntfOn": "You will get a notice when a new episode comes out.",
      "ep.todo": "Listen later (To-Do)", "ep.noteAt": "Note at {t}", "ep.note": "Write a note", "show.reader": "Follow the site in Reader",
      "s.sil": "Skip silence", "s.vb": "Voice boost", "s.eq": "Equalizer", "s.eqNote": "The equalizer is the one of Music: when it is on, it plays on episodes too (downloads and podcasts that allow it, like the effects above).",
      "fx.note": "Skip silence plays quiet stretches faster; voice boost evens out the volume and makes voices clearer. They work on downloaded episodes and on podcasts whose server lets the browser read the audio; for the others they stay off.",
      "fx.saved": "Silence skipped: {t} saved", "fx.savedS": "Silence skipped: {n} s saved",
      "fx.blocked": "This podcast's server does not let the browser process its audio, so skip silence and voice boost are off for it. Download the episode to use them.",
      "fx.probing": "Checking whether this audio can be processed…", "fx.unsupported": "This browser cannot process audio.",
      "st.silence": "Saved by skipping silence: {t}",
      "g.open": "Sync with gpodder…", "g.title": "gpodder sync",
      "file.save": "orOS file (.orospodcasts)", "file.open": "Open orOS file…", "file.folder": "Unzipped orOS folder…",
      "file.hint": "Every subscription with its settings and listening progress as one file. Opening one adds only what this device lacks; the file is not encrypted. Downloads and the gpodder login stay here.",
      "g.intro": "Keep your subscriptions and listening progress in step with other podcast apps (AntennaPod, Kasts, gPodder…) through your own gpodder.net account or your Nextcloud with the GPodder Sync app.",
      "g.kind": "Service", "g.kind.gpodder": "gpodder.net (or a compatible server)", "g.kind.nextcloud": "Nextcloud (GPodder Sync app)",
      "g.server": "Server address", "g.user": "Username", "g.pass": "Password", "g.device": "Device name",
      "g.passNote": "Use an app password where your server offers one. It stays sealed on this device and is never synced; enter it once on each device.",
      "g.passKeep": "Leave empty to keep the saved password.",
      "g.save": "Save and sync", "g.sync": "Sync now", "g.off": "Disconnect", "g.busy": "Syncing…",
      "g.last": "Last sync: {d}", "g.never": "Not synced yet.", "g.auto": "Syncs when Podcasts opens and every hour while it is open.",
      "g.res": "Done: {a} podcasts added, {r} removed, {e} episodes updated, {u} changes sent.",
      "g.err.cors": "Your server does not let web pages connect to it (no CORS), so orOS cannot sync with it from the browser. Use the files below instead, or ask its admin to allow it.",
      "g.err.auth": "Wrong username or password.", "g.err.notfound": "Nothing found at that address. Check the server address (on Nextcloud, that the GPodder Sync app is installed).",
      "g.err.http": "The server answered with an error ({s}).", "g.err.offline": "No connection.", "g.err.timeout": "The server took too long to answer.",
      "g.err.cfg": "Fill in the server address, username and password.", "g.err.bad": "The server's answer could not be read.",
      "g.files": "Without a server", "g.filesNote": "Move your subscriptions with “Export OPML” and “Import OPML” in Discover, and your listening progress with these files (gpodder episode actions, JSON).",
      "g.exp": "Export listening progress", "g.imp": "Import listening progress",
      "g.expDone": "{n} episode actions exported.", "g.impDone": "{n} episodes updated.", "g.impNone": "Nothing to update from that file.",
      "g.offDone": "Disconnected. Nothing was deleted."
    },
    el: {
      "app": "Podcasts",
      "tab.now": "Ακρόαση", "tab.new": "Νέα", "tab.lib": "Βιβλιοθήκη", "tab.dl": "Λήψεις", "tab.find": "Εύρεση",
      "btn.refresh": "Ανανέωση", "btn.add": "Προσθήκη podcast", "btn.more": "Περισσότερα", "btn.back": "Πίσω", "btn.retry": "Δοκίμασε ξανά",
      "now.playing": "Παίζει τώρα", "now.next": "Επόμενα", "now.cont": "Συνέχισε να ακούς",
      "empty.now": "Δεν παίζει τίποτα. Διάλεξε επεισόδιο από τα Νέα ή τη Βιβλιοθήκη.",
      "empty.next": "Η ουρά είναι άδεια. Πάτησε «Παίξε μετά» ή «Στην ουρά» σε ένα επεισόδιο.",
      "empty.new": "Δεν υπάρχουν νέα επεισόδια.", "empty.lib": "Δεν έχεις ακόμη podcasts.", "empty.libBtn": "Βρες ένα podcast",
      "empty.dl": "Καμία λήψη. Τα κατεβασμένα επεισόδια παίζουν χωρίς σύνδεση.",
      "empty.eps": "Κανένα επεισόδιο εδώ.",
      "eps.loading": "Φόρτωση επεισοδίων…", "eps.err": "Δεν ήταν δυνατή η φόρτωση των επεισοδίων. Ο server του podcast δεν απάντησε.",
      "eps.gone": "Αυτό το feed δεν υπάρχει πια στη διεύθυνσή του.", "eps.big": "Αυτό το feed είναι πολύ μεγάλο για να φορτωθεί μέσω του relay.",
      "eps.parse": "Δεν ήταν δυνατή η ανάγνωση αυτού του feed.",
      "ep.play": "Αναπαραγωγή", "ep.pause": "Παύση", "ep.resume": "Συνέχεια", "ep.left": "απομένουν {t}", "ep.played": "Ακούστηκε",
      "ep.next": "Παίξε μετά", "ep.last": "Στην ουρά", "ep.unqueue": "Έξω από την ουρά",
      "ep.markPlayed": "Σήμανση ως ακουσμένο", "ep.markUnplayed": "Σήμανση ως μη ακουσμένο",
      "ep.dl": "Λήψη", "ep.dlDel": "Διαγραφή λήψης", "ep.dlCancel": "Ακύρωση λήψης", "ep.notes": "Σημειώσεις επεισοδίου",
      "ep.link": "Σελίδα του επεισοδίου", "ep.trailer": "Τρέιλερ", "ep.bonus": "Μπόνους", "ep.video": "Βίντεο",
      "ep.sxe": "Σ{s} · Ε{e}", "ep.e": "Ε{e}", "ep.downloaded": "Κατεβασμένο", "ep.more": "Περισσότερες ενέργειες",
      "f.all": "Όλα", "f.unplayed": "Μη ακουσμένα", "f.progress": "Σε εξέλιξη", "f.played": "Ακουσμένα", "f.dl": "Κατεβασμένα",
      "sort.new": "Νεότερα πρώτα", "sort.old": "Παλαιότερα πρώτα", "more.eps": "Περισσότερα",
      "show.settings": "Ρυθμίσεις podcast", "show.wake": "Ξύπνα με το νεότερο επεισόδιο", "wake.label": "Podcasts: {s}", "show.unsub": "Διαγραφή συνδρομής", "show.unsubQ": "Διαγραφή της συνδρομής στο «{t}»; Σβήνονται και οι λήψεις του.",
      "show.allPlayed": "Όλα ως ακουσμένα", "show.site": "Ιστότοπος", "show.support": "Στήριξε την εκπομπή",
      "show.n": "{n} επεισόδια", "show.updated": "Ενημέρωση {d}",
      "set.speed": "Ταχύτητα", "set.speedDef": "Προεπιλογή ({v}×)", "set.skA": "Παράλειψη αρχής", "set.skB": "Παράλειψη τέλους",
      "set.sec": "{n} δευτ.", "set.off": "Όχι", "set.auto": "Αυτόματη λήψη νέων επεισοδίων", "set.autoN": "Τα {n} νεότερα",
      "set.save": "Αποθήκευση", "set.cancel": "Άκυρο",
      "pl.speed": "Ταχύτητα", "pl.sleep": "Χρονοδιακόπτης ύπνου", "pl.sleepOff": "Όχι", "pl.sleepMin": "{n} λεπτά",
      "pl.sleepEnd": "Τέλος επεισοδίου", "pl.sleepLeft": "Σταματά σε {t}", "pl.back": "Πίσω {n} δευτ.", "pl.fwd": "Μπροστά {n} δευτ.",
      "pl.stop": "Διακοπή", "viz.btn": "Φωτορυθμικό", "pl.next": "Επόμενο στην ουρά", "pl.open": "Άνοιγμα player", "pl.close": "Κλείσιμο",
      "pl.seek": "Θέση", "pl.buffer": "Φόρτωση…", "pl.err": "Δεν ήταν δυνατή η αναπαραγωγή του επεισοδίου.",
      "find.ph": "Αναζήτηση podcasts", "find.go": "Αναζήτηση", "find.add": "Διεύθυνση feed, ιστότοπου, Apple Podcasts ή Spotify",
      "find.addBtn": "Προσθήκη", "find.subscribe": "Εγγραφή", "find.subscribed": "Εγγεγραμμένο",
      "find.none": "Δεν βρέθηκε τίποτα.", "find.off": "Η αναζήτηση καταλόγου είναι κλειστή στις Ρυθμίσεις. Μπορείς να προσθέσεις podcast με τη διεύθυνσή του.",
      "find.by": "{by} · {n} επεισόδια", "find.src": "Αποτελέσματα από {s}.", "find.opmlIn": "Εισαγωγή OPML", "find.opmlOut": "Εξαγωγή OPML",
      "find.searching": "Αναζήτηση…", "find.choose": "Η σελίδα έχει πολλά feeds. Διάλεξε ένα:",
      "dl.total": "{n} λήψεις · {s}", "dl.free": "{s} ελεύθερα στη συσκευή", "dl.persist": "Προστασία των λήψεων από αυτόματο καθαρισμό",
      "dl.persistOk": "Οι λήψεις μένουν μέχρι να τις σβήσεις.", "dl.delAll": "Διαγραφή ακουσμένων λήψεων",
      "notes.title": "Σημειώσεις επεισοδίου", "notes.stamps": "Μετάβαση σε", "notes.none": "Το επεισόδιο δεν έχει σημειώσεις.",
      "s.title": "Ρυθμίσεις", "s.back": "Πίσω κατά", "s.fwd": "Μπροστά κατά", "s.autoNext": "Αναπαραγωγή του επόμενου στην ουρά",
      "s.delPlayed": "Διαγραφή λήψεων όταν ακουστούν", "s.search": "Αναζήτηση καταλόγου",
      "s.search.both": "Όλοι οι κατάλογοι (Apple Podcasts, fyyd, gpodder.net, Podcast Index με δικό σου κλειδί)", "s.search.apple": "Μόνο Apple Podcasts", "s.search.fyyd": "Μόνο fyyd",
      "s.search.none": "Κλειστή (μόνο με διεύθυνση)",
      "s.searchNote": "Οι όροι αναζήτησης πάνε στον κατάλογο που διαλέγεις. Οι συνδρομές σου δεν φεύγουν από τις συσκευές σου, εκτός από το δικό σου κρυπτογραφημένο sync.",
      "s.relay": "Τα feeds που μπλοκάρουν τους browsers περνούν από το relay του orOS (Ρυθμίσεις › Συνδεδεμένες υπηρεσίες).", "s.noRelay": "Δεν υπάρχει relay: τα feeds που μπλοκάρουν τους browsers δεν διαβάζονται. Όρισέ το στο Mail.",
      "toast.subscribed": "Εγγράφηκες στο «{t}».", "toast.unsub": "Η συνδρομή διαγράφηκε.", "toast.undo": "Αναίρεση",
      "toast.refreshed": "Όλα ενημερωμένα.", "toast.newEps": "{n} νέα επεισόδια.", "toast.refreshErr": "{n} podcasts δεν ανανεώθηκαν.",
      "toast.dlDone": "Κατέβηκε το «{t}».", "toast.dlCors": "Ο πάροχος αυτού του podcast δεν επιτρέπει λήψη. Μπορείς να το ακούς online.",
      "toast.dlSpace": "Δεν υπάρχει αρκετός χώρος στη συσκευή.", "toast.dlErr": "Η λήψη απέτυχε.",
      "toast.queued": "Μπήκε στην ουρά.", "toast.queuedNext": "Παίζει αμέσως μετά.",
      "toast.badUrl": "Η διεύθυνση δεν είναι έγκυρη.", "toast.noFeed": "Δεν βρέθηκε feed podcast σε αυτή τη διεύθυνση.",
      "toast.notPodcast": "Αυτό το feed δεν έχει επεισόδια ήχου.", "toast.needRelay": "Αυτό το site μπλοκάρει τους browsers. Στήσε το relay του orOS στις Ρυθμίσεις › Συνδεδεμένες υπηρεσίες για να το διαβάσεις.",
      "toast.offline": "Είσαι εκτός σύνδεσης.", "toast.err": "Κάτι πήγε στραβά ({c}).",
      "toast.opmlIn": "Εισήχθησαν {n} podcasts.", "toast.opmlNone": "Το αρχείο δεν έχει podcasts.", "toast.opmlOut": "Εξήχθησαν {n} podcasts.",
      "toast.big": "Το αρχείο είναι πολύ μεγάλο.", "toast.limit": "Έφτασες τα {n} podcasts.", "toast.moved": "Το «{t}» μετακόμισε σε νέα διεύθυνση.",
      "toast.allPlayed": "Όλα τα επεισόδια σημειώθηκαν ως ακουσμένα.",
      "ago.now": "μόλις τώρα", "ago.min": "πριν από {n} λεπτά", "ago.h": "πριν από {n} ώρες", "ago.d": "πριν από {n} μέρες",
      "today": "Σήμερα", "yesterday": "Χθες",
      "ch.title": "Κεφάλαια", "ch.prev": "Προηγούμενο κεφάλαιο", "ch.next": "Επόμενο κεφάλαιο", "ch.link": "Σύνδεσμος κεφαλαίου",
      "tr.title": "Απομαγνητοφώνηση", "tr.open": "Κείμενο", "tr.loading": "Φόρτωση του κειμένου…", "tr.err": "Δεν ήταν δυνατή η φόρτωση του κειμένου.",
      "tr.none": "Το κείμενο είναι άδειο.", "tr.find": "Αναζήτηση στο κείμενο", "tr.n": "{i} από {n}", "tr.zero": "Κανένα αποτέλεσμα",
      "tr.prev": "Προηγούμενο αποτέλεσμα", "tr.next": "Επόμενο αποτέλεσμα", "tr.follow": "Ακολουθεί την αναπαραγωγή",
      "vid.watch": "Προβολή", "vid.title": "Βίντεο", "vid.err": "Το βίντεο δεν παίζει εδώ.",
      "ep.share": "Κοινοποίηση", "pl.share": "Κοινοποίηση αυτής της στιγμής", "toast.copied": "Αντιγράφηκε στο πρόχειρο.", "toast.shareErr": "Η κοινοποίηση απέτυχε.",
      "lib.search": "Αναζήτηση σε όλα τα επεισόδια", "lib.found": "Βρέθηκαν {n} επεισόδια", "lib.none": "Κανένα επεισόδιο δεν ταιριάζει.",
      "st.title": "Στατιστικά ακρόασης", "st.open": "Στατιστικά", "st.week": "Τελευταίες 7 μέρες", "st.month": "Τελευταίες 30 μέρες", "st.all": "Συνολικά",
      "st.saved": "Κέρδος από την ταχύτητα: {t}", "st.top": "Τα πιο ακουσμένα", "st.note": "Μετριούνται σε αυτή τη συσκευή από {d}.", "st.empty": "Δεν έχει μετρηθεί τίποτα ακόμη. Τα στατιστικά ξεκινούν με το επόμενο επεισόδιο που θα ακούσεις.",
      "st.h": "{h} ώ. {m} λ.", "st.m": "{m} λεπτά",
      "top.title": "Δημοφιλή podcasts", "top.titleGr": "Δημοφιλή στην Ελλάδα", "top.src": "Από τα charts του Apple Podcasts.",
      "br.top": "Δημοφιλή", "br.genres": "Είδη", "br.countries": "Χώρες", "br.surprise": "Έκπληξη",
      "br.surpriseHint": "Παίξε ένα τυχαίο δημοφιλές podcast", "br.popularIn": "Δημοφιλή σε", "br.allGenres": "Όλα τα είδη",
      "br.pickCountry": "Διάλεξε χώρα", "br.pickGenre": "Διάλεξε είδος", "br.findCountry": "Βρες χώρα",
      "br.empty": "Δεν υπάρχει κάτι να δείξω εδώ αυτή τη στιγμή.", "br.playNewest": "Παίξε το νεότερο",
      "br.previewNote": "Δοκιμάζεις αυτό το podcast. Κάνε εγγραφή για να κρατιέται η θέση σου και να έρχονται τα νέα επεισόδια.",
      "br.needApple": "Η περιήγηση ανά είδος και χώρα χρησιμοποιεί τον κατάλογο του Apple Podcasts (Ρυθμίσεις › Αναζήτηση καταλόγου).",
      "br.back": "Πίσω στην περιήγηση",
      "br.tags": "Ετικέτες", "tags.src": "Ετικέτες από το gpodder.net. Αποτελέσματα φέρνουν και οι λέξεις-κλειδιά του Apple Podcasts.",
      "tags.failed": "Οι ετικέτες δεν φορτώθηκαν αυτή τη στιγμή.",
      "in.all": "Παντού", "in.title": "Τίτλος", "in.author": "Εκφωνητές & παραγωγοί", "in.topic": "Θέματα", "in.tag": "Ετικέτες",
      "in.ph.title": "Αναζήτηση σε τίτλους podcasts", "in.ph.author": "Αναζήτηση εκφωνητών, δημιουργών, δικτύων", "in.ph.topic": "Αναζήτηση θεμάτων και λέξεων-κλειδιών",
      "in.ph.tag": "Αναζήτηση ετικέτας (π.χ. history)",
      "fd.btn": "Φίλτρα", "fd.in": "Αναζήτηση σε", "fd.genre": "Είδος", "fd.country": "Χώρα (κατάστημα Apple Podcasts)",
      "fd.countryAuto": "Αυτόματα ({c})", "fd.sort": "Ταξινόμηση", "fs.rel": "Καλύτερη αντιστοιχία", "fs.new": "Νεότερο επεισόδιο",
      "fs.eps": "Περισσότερα επεισόδια", "fs.az": "Α–Ω", "fd.ex": "Απόκρυψη podcasts για ενήλικες", "fd.mine": "Απόκρυψη όσων ακολουθώ",
      "fd.note": "Το είδος και η χώρα χρησιμοποιούν τον κατάλογο του Apple Podcasts· τα αποτελέσματα του fyyd και του gpodder.net ελέγχονται εδώ.",
      "fd.clear": "Καθαρισμός φίλτρων", "fd.explicit": "Για ενήλικες",
      "fc.src": "Κατάλογος", "fc.genre": "Είδος", "fc.by": "Εκφωνητής / παραγωγός",
      "find.count": "{n} podcasts", "find.recent": "Πρόσφατα", "find.recentClear": "Καθαρισμός", "find.subs": "{n} συνδρομητές",
      "pv.moreBy": "Περισσότερα από {by}",
      "sp.found": "Από το Spotify: το «{s}» έχει ανοιχτό RSS. Κάνε εγγραφή παρακάτω.",
      "sp.none": "Από το Spotify: το «{s}» δεν βρέθηκε στους ανοιχτούς καταλόγους. Μάλλον υπάρχει μόνο στο Spotify (χωρίς RSS), οπότε δεν το ακολουθεί κανένας ανοιχτός player. Παρακάτω είναι παρόμοια ονόματα.",
      "sp.episode": "Αυτός είναι σύνδεσμος επεισοδίου του Spotify. Επικόλλησε τον σύνδεσμο της εκπομπής (open.spotify.com/show/…).",
      "sp.fail": "Ο σύνδεσμος του Spotify δεν διαβάστηκε αυτή τη στιγμή.",
      "pi.open": "Podcast Index (δικό σου κλειδί)…", "pi.openOn": "Podcast Index: ενεργό…", "pi.title": "Podcast Index",
      "pi.intro": "Το Podcast Index είναι ο μεγαλύτερος ανοιχτός κατάλογος podcasts. Είναι δωρεάν, αλλά ο καθένας χρειάζεται δικό του κλειδί και μυστικό.",
      "pi.get": "Πάρε δωρεάν κλειδί", "pi.save": "Αποθήκευση", "pi.key": "Κλειδί API", "pi.secret": "Μυστικό API",
      "pi.note": "Μένει μόνο σε αυτή τη συσκευή, σφραγισμένο με κλειδί που ο browser δεν μπορεί να εξαγάγει· δεν συγχρονίζεται και δεν μπαίνει σε αντίγραφο ή αρχείο orOS. Οι αναζητήσεις πάνε κατευθείαν από τον browser σου στο Podcast Index.",
      "pi.on": "Το κλειδί σου αποθηκεύτηκε. Οι αναζητήσεις με «Όλοι οι κατάλογοι» περιλαμβάνουν το Podcast Index.", "pi.badForm": "Γράψε το κλειδί και το μυστικό όπως τα δείχνει το Podcast Index.",
      "pi.saveFail": "Το κλειδί δεν αποθηκεύτηκε σε αυτή τη συσκευή.", "pi.offDone": "Το κλειδί του Podcast Index αφαιρέθηκε από αυτή τη συσκευή.",
      "pi.bad": "Το Podcast Index απέρριψε το κλειδί σου. Έλεγξέ το στις Ρυθμίσεις.",
      "sh.show": "Τυχαία σειρά", "sh.all": "Τυχαία από όλα", "sh.none": "Δεν υπάρχουν μη ακουσμένα επεισόδια για τυχαία σειρά.",
      "sh.done": "Παίζει σε τυχαία σειρά: άλλα {n} στο «Επόμενα».", "sh.one": "Παίζει ένα τυχαίο επεισόδιο.", "idx.label": "Μετάβαση σε γράμμα",
      "set.notify": "Ειδοποίηση για νέα επεισόδια", "toast.ntfOn": "Θα ειδοποιείσαι όταν βγαίνει νέο επεισόδιο.",
      "ep.todo": "Άκου αργότερα (To-Do)", "ep.noteAt": "Σημείωση στο {t}", "ep.note": "Σημείωση", "show.reader": "Ο ιστότοπος στον Αναγνώστη",
      "s.sil": "Παράλειψη σιωπής", "s.vb": "Ενίσχυση φωνής", "s.eq": "Ισοσταθμιστής", "s.eqNote": "Ο ισοσταθμιστής είναι αυτός της Μουσικής: όταν είναι ανοιχτός, παίζει και στα επεισόδια (λήψεις και podcasts που το επιτρέπουν, όπως τα εφέ πιο πάνω).",
      "fx.note": "Η παράλειψη σιωπής παίζει πιο γρήγορα τα σημεία χωρίς ήχο· η ενίσχυση φωνής εξισώνει την ένταση και κάνει τις φωνές πιο καθαρές. Λειτουργούν στα κατεβασμένα επεισόδια και στα podcasts που ο διακομιστής τους επιτρέπει στον browser να διαβάσει τον ήχο· στα υπόλοιπα μένουν κλειστές.",
      "fx.saved": "Παράλειψη σιωπής: κέρδισες {t}", "fx.savedS": "Παράλειψη σιωπής: κέρδισες {n} δευτ.",
      "fx.blocked": "Ο διακομιστής αυτού του podcast δεν επιτρέπει στον browser να επεξεργαστεί τον ήχο του, οπότε η παράλειψη σιωπής και η ενίσχυση φωνής είναι κλειστές εδώ. Κατέβασε το επεισόδιο για να τις χρησιμοποιήσεις.",
      "fx.probing": "Ελέγχεται αν ο ήχος μπορεί να επεξεργαστεί…", "fx.unsupported": "Αυτός ο browser δεν μπορεί να επεξεργαστεί ήχο.",
      "st.silence": "Κέρδος από την παράλειψη σιωπής: {t}",
      "g.open": "Συγχρονισμός με gpodder…", "g.title": "Συγχρονισμός gpodder",
      "file.save": "Αρχείο orOS (.orospodcasts)", "file.open": "Άνοιγμα αρχείου orOS…", "file.folder": "Αποσυμπιεσμένος φάκελος orOS…",
      "file.hint": "Όλες οι συνδρομές με τις ρυθμίσεις τους και την πρόοδο ακρόασης σε ένα αρχείο. Όταν ανοίγεις ένα, προστίθενται μόνο όσα λείπουν από αυτή τη συσκευή· το αρχείο δεν είναι κρυπτογραφημένο. Οι λήψεις και η σύνδεση gpodder μένουν εδώ.",
      "g.intro": "Κράτα τις συνδρομές και την πρόοδο ακρόασης ίδιες με άλλες εφαρμογές podcast (AntennaPod, Kasts, gPodder…) μέσα από τον δικό σου λογαριασμό στο gpodder.net ή το δικό σου Nextcloud με την εφαρμογή GPodder Sync.",
      "g.kind": "Υπηρεσία", "g.kind.gpodder": "gpodder.net (ή συμβατός διακομιστής)", "g.kind.nextcloud": "Nextcloud (εφαρμογή GPodder Sync)",
      "g.server": "Διεύθυνση διακομιστή", "g.user": "Όνομα χρήστη", "g.pass": "Κωδικός", "g.device": "Όνομα συσκευής",
      "g.passNote": "Χρησιμοποίησε κωδικό εφαρμογής, αν τον προσφέρει ο διακομιστής σου. Μένει σφραγισμένος σε αυτή τη συσκευή και δεν συγχρονίζεται ποτέ· τον βάζεις μία φορά σε κάθε συσκευή.",
      "g.passKeep": "Άφησέ το κενό για να μείνει ο αποθηκευμένος κωδικός.",
      "g.save": "Αποθήκευση και συγχρονισμός", "g.sync": "Συγχρονισμός τώρα", "g.off": "Αποσύνδεση", "g.busy": "Συγχρονισμός…",
      "g.last": "Τελευταίος συγχρονισμός: {d}", "g.never": "Δεν έχει γίνει συγχρονισμός ακόμη.", "g.auto": "Συγχρονίζεται όταν ανοίγουν τα Podcasts και κάθε ώρα όσο είναι ανοιχτά.",
      "g.res": "Έγινε: {a} podcasts προστέθηκαν, {r} αφαιρέθηκαν, {e} επεισόδια ενημερώθηκαν, {u} αλλαγές στάλθηκαν.",
      "g.err.cors": "Ο διακομιστής σου δεν επιτρέπει σε ιστοσελίδες να συνδεθούν (χωρίς CORS), οπότε το orOS δεν μπορεί να συγχρονιστεί μαζί του από τον browser. Χρησιμοποίησε τα αρχεία παρακάτω ή ζήτα από τον διαχειριστή του να το επιτρέψει.",
      "g.err.auth": "Λάθος όνομα χρήστη ή κωδικός.", "g.err.notfound": "Δεν βρέθηκε τίποτα σε αυτή τη διεύθυνση. Έλεγξε τη διεύθυνση του διακομιστή (στο Nextcloud, ότι είναι εγκατεστημένη η εφαρμογή GPodder Sync).",
      "g.err.http": "Ο διακομιστής απάντησε με σφάλμα ({s}).", "g.err.offline": "Δεν υπάρχει σύνδεση.", "g.err.timeout": "Ο διακομιστής άργησε πολύ να απαντήσει.",
      "g.err.cfg": "Συμπλήρωσε διεύθυνση διακομιστή, όνομα χρήστη και κωδικό.", "g.err.bad": "Η απάντηση του διακομιστή δεν διαβάζεται.",
      "g.files": "Χωρίς διακομιστή", "g.filesNote": "Μετέφερε τις συνδρομές σου με την «Εξαγωγή OPML» και την «Εισαγωγή OPML» στην Εύρεση, και την πρόοδο ακρόασης με αυτά τα αρχεία (episode actions του gpodder, JSON).",
      "g.exp": "Εξαγωγή προόδου ακρόασης", "g.imp": "Εισαγωγή προόδου ακρόασης",
      "g.expDone": "Εξήχθησαν {n} ενέργειες επεισοδίων.", "g.impDone": "Ενημερώθηκαν {n} επεισόδια.", "g.impNone": "Δεν υπάρχει κάτι να ενημερωθεί από αυτό το αρχείο.",
      "g.offDone": "Αποσυνδέθηκε. Δεν διαγράφηκε τίποτα."
    }
  };
  if (window.orosI18n) window.orosI18n.table(STRINGS, "podcasts", LANG);
  if (window.orosI18n && C && C.GENRE_NAMES) window.orosI18n.table(C.GENRE_NAMES, "podcasts", LANG);
  function t(k, v) {
    var s = (STRINGS[LANG] && STRINGS[LANG][k]) || STRINGS.en[k] || k;
    if (v) Object.keys(v).forEach(function (n) { s = s.split("{" + n + "}").join(String(v[n])); });
    return s;
  }
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function button(label, cls, fn, icon) {
    var b = el("button", cls || "txt-btn");
    b.type = "button";
    if (icon) { b.innerHTML = icon; b.setAttribute("aria-label", label); b.title = label; }
    else b.textContent = label;
    if (fn) b.addEventListener("click", fn);
    return b;
  }
  function img(src, cls) {
    var i = el("img", cls || "art");
    i.alt = "";
    i.loading = "lazy";
    i.decoding = "async";
    i.referrerPolicy = "no-referrer";
    if (src) i.src = src;
    i.addEventListener("error", function () { i.removeAttribute("src"); i.classList.add("noart"); });
    if (!src) i.classList.add("noart");
    return i;
  }
  function now() { return Date.now(); }
  function fmtSize(b) {
    if (!b) return "0 MB";
    if (b < 1e6) return Math.max(1, Math.round(b / 1e3)) + " KB";
    if (b < 1e9) return Math.round(b / 1e6) + " MB";
    return (b / 1e9).toFixed(1) + " GB";
  }
  var dateFmt = null;
  function fmtDate(ms) {
    if (!ms) return "";
    var d = new Date(ms), today = new Date();
    var day = function (x) { return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); };
    var diff = Math.round((day(today) - day(d)) / 86400000);
    if (diff === 0) return t("today");
    if (diff === 1) return t("yesterday");
    try {
      dateFmt = dateFmt || new Intl.DateTimeFormat(loc(), { day: "numeric", month: "short", year: "numeric" });
      var s = dateFmt.format(d);
      return d.getFullYear() === today.getFullYear() ? s.replace(/\s*\d{4}$/, "") : s;
    } catch (e) { return d.toISOString().slice(0, 10); }
  }
  function ago(ms) {
    var m = Math.round((now() - ms) / 60000);
    if (m < 1) return t("ago.now");
    if (m < 60) return t("ago.min", { n: m });
    if (m < 1440) return t("ago.h", { n: Math.round(m / 60) });
    return t("ago.d", { n: Math.round(m / 1440) });
  }
  var UI = {
    play:  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.6-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4" height="15" rx="1"/><rect x="14" y="4.5" width="4" height="15" rx="1"/></svg>',
    back:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>',
    fwd:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/></svg>',
    next:  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 5.5v13a1 1 0 0 0 1.6.8l8.4-6.5a1 1 0 0 0 0-1.6L6.6 4.7A1 1 0 0 0 5 5.5z"/><rect x="16" y="5" width="3" height="14" rx="1"/></svg>',
    stop:  '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
    more:  '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
    plus:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/></svg>',
    left:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    down:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12M6 11l6 6 6-6M5 20h14"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
    up:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>',
    dn:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    x:     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
    gear:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
    moon:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
    chapters: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>',
    prevCh: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19 5.5v13a1 1 0 0 1-1.6.8L9 12.8a1 1 0 0 1 0-1.6l8.4-6.5A1 1 0 0 1 19 5.5z"/><rect x="5" y="5" width="3" height="14" rx="1"/></svg>',
    text:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 10h16M4 14h10M4 18h7"/></svg>',
    video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="13" height="14" rx="2"/><path d="M16 10l5-3v10l-5-3z"/></svg>',
    shuffle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>',
    stats: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
    light: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/><circle cx="12" cy="12" r="3.5"/></svg>',
    notes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></svg>'
  };

  // Device-local view prefs (R10): never synced.
  var prefs = (function () {
    var p = { tab: "now", filter: "all", sortOld: {}, br: { m: "top", cc: "", g: "", chip: "" }, fd: C.normFind(null), rs: [], vz: "glow" };
    try {
      var o = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
      if (o && typeof o === "object") {
        if (["now", "new", "lib", "dl", "find"].indexOf(o.tab) >= 0) p.tab = o.tab;
        if (["all", "unplayed", "progress", "played", "dl"].indexOf(o.filter) >= 0) p.filter = o.filter;
        if (o.sortOld && typeof o.sortOld === "object") p.sortOld = o.sortOld;
        // Browse (2026-10-16): view, country, genre, sub-genre chip.
        var b = o.br && typeof o.br === "object" ? o.br : {};
        if (["top", "genres", "countries", "tags"].indexOf(b.m) >= 0) p.br.m = b.m;
        if (C.isCountry(b.cc)) p.br.cc = b.cc;
        if (C.genreOf(b.g)) p.br.g = String(b.g);
        if (typeof b.chip === "string" && b.chip.length <= 60) p.br.chip = b.chip;
        // Find shows (2026-11-04): search filters + recent searches.
        p.fd = C.normFind(o.fd);
        p.rs = C.addRecent(o.rs, "", "all");
        // MU-VIZ wave 2: the light show's style.
        if (["glow", "rings", "bars", "wave"].indexOf(o.vz) >= 0) p.vz = o.vz;
      }
    } catch (e) {}
    return p;
  })();
  function savePrefs() { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) {} }

  // ---------- 2. Host ----------
  var H = null;       // host.api
  var unsub = null;
  function shellWin() { try { return window.parent && window.parent !== window ? window.parent : null; } catch (e) { return null; } }
  function attach() {
    var w = shellWin() || window;
    var h = null;
    try { h = w.__orosPodcastsHost; } catch (e) { h = null; }
    if (h && h.api) return Promise.resolve(h.api);
    // Not loaded by the shell (older shell or standalone): load the
    // three files into the shell window, in order.
    var base = w === window ? "" : "podcasts/";
    var files = ["core.js", "store.js", "host.js"];
    var ver = (document.querySelector('script[src*="podcasts.js"]') || {}).src || "";
    var q = (ver.match(/\?v=[^"&]+/) || [""])[0];
    return files.reduce(function (p, f) {
      return p.then(function () {
        var name = f === "core.js" ? "OrosPodcastsCore" : f === "store.js" ? "OrosPodcastsStore" : "__orosPodcastsHost";
        if (w[name]) return null;
        return new Promise(function (resolve) {
          var s = w.document.createElement("script");
          s.src = base + f + q;
          s.onload = s.onerror = function () { resolve(); };
          w.document.head.appendChild(s);
        });
      });
    }, Promise.resolve()).then(function () {
      var hh = w.__orosPodcastsHost;
      return hh && hh.api ? hh.api : null;
    });
  }
  function D() { return H ? H.data() : C.emptyData(); }
  function mutate(fn) { return H ? H.mutate(fn) : false; }

  // ---------- 3. Feed cache + refresh ----------
  // feeds[showId] = { id, at, etag, lm, show, eps[] } (IndexedDB copy in memory)
  var feeds = {};
  var epIndex = {};          // epId → { ep, sid }
  var refreshing = false, lastRefresh = 0;
  // Device-local, in memory: why a show's feed could not be loaded on the
  // last try (showId → code), and single shows asked while a refresh ran.
  var feedErr = {}, tried = {}, waiting = [];
  function indexFeed(rec) {
    (rec.eps || []).forEach(function (e) { epIndex[e.id] = { ep: e, sid: rec.id }; });
  }
  function loadFeeds() {
    var shows = D().shows;
    return Promise.all(shows.map(function (s) {
      return ST.getFeed(s.id).then(function (r) { if (r && r.eps) { feeds[s.id] = r; indexFeed(r); } });
    }));
  }
  function metaOf(id) {
    var x = epIndex[id];
    if (!x) return null;
    var s = C.findShow(D(), x.sid), e = x.ep;
    // A show being tried (Discover preview) is not in the slice.
    if (!s && previews[x.sid] && previews[x.sid].rec) s = { title: previews[x.sid].rec.show.title, img: previews[x.sid].rec.show.img };
    return { id: e.id, s: x.sid, title: e.title, show: s ? s.title : "", img: e.img || (s && s.img) || "",
      audio: e.audio, pd: e.pub, dur: e.dur, video: e.video };
  }
  function cacheFeed(sid, parsed, res) {
    var old = feeds[sid];
    var eps = parsed.eps.slice(0, KEEP_EPS).map(function (e, i) {
      if (i >= KEEP_NOTES) e.notes = "";
      e.s = sid;
      return e;
    });
    var rec = { id: sid, at: now(), etag: (res && res.etag) || (old && old.etag) || "", lm: (res && res.lm) || (old && old.lm) || "",
      show: parsed.show, eps: eps, seen: old ? old.seen : now() };
    feeds[sid] = rec;
    indexFeed(rec);
    ST.putFeed(rec);
    return rec;
  }
  function parseText(text, url) {
    if (!FC || !text) return null;
    if (FC.looksLikeFeed && !FC.looksLikeFeed(text)) return null;
    try { return C.parseFeed(FC.parseXml(text), url); } catch (e) { return null; }
  }
  // After a refresh: names/covers follow the feed, a moved feed moves,
  // old played episodes compact into the floor (R27: only real changes).
  function afterFeed(sid, rec) {
    var s = C.findShow(D(), sid);
    if (!s) return;
    var sh = rec.show;
    var patch = {};
    if (sh.title && sh.title !== s.title) patch.title = sh.title;
    if (sh.by !== s.by) patch.by = sh.by;
    if (sh.img && sh.img !== s.img) patch.img = sh.img;
    if (Object.keys(patch).length) mutate(function (d, n) { return C.editShow(d, sid, patch, n); });
    var list = rec.eps.map(function (e) { return { id: e.id, s: sid, pd: e.pub }; });
    mutate(function (d, n) { return C.compactShow(d, sid, list, n); });
    if (sh.newUrl) moveTo(sid, sh.newUrl, sh.title || s.title);
  }
  function moveTo(sid, url, title) {
    var nid = C.showId(url), rec = feeds[sid];
    if (!nid || nid === sid) return;
    var map = {};
    (rec ? rec.eps : []).forEach(function (e) { map[e.id] = C.episodeId(nid, e); });
    mutate(function (d, n) { return C.moveShow(d, sid, url, map, n); });
    if (rec) {
      var moved = { id: nid, at: 0, etag: "", lm: "", show: rec.show, seen: rec.seen,
        eps: rec.eps.map(function (e) { var x = Object.assign({}, e); x.id = map[e.id]; x.s = nid; return x; }) };
      feeds[nid] = moved; indexFeed(moved); ST.putFeed(moved);
    }
    delete feeds[sid]; ST.delFeed(sid);
    showToast(t("toast.moved", { t: title }));
  }

  function refresh(force, only) {
    if (!H) return Promise.resolve();
    if (refreshing) {
      // A show opened or added during a refresh is fetched right after it.
      if (only && waiting.indexOf(only) < 0) waiting.push(only);
      return Promise.resolve();
    }
    var shows = D().shows.filter(function (s) {
      if (only && s.id !== only) return false;
      var r = feeds[s.id];
      if (force === "ep") return !r || !!s.ntf;     // a notice's episode: fetch now
      if (force) return !r || now() - r.at > 60000;
      return !r || now() - r.at > REFRESH_GAP * 60000;
    });
    if (!shows.length) { if (force === true && !only) showToast(t("toast.refreshed")); return Promise.resolve(); }
    if (navigator.onLine === false) {
      shows.forEach(function (s) { if (!feeds[s.id]) feedErr[s.id] = "offline"; });
      if (force === true) showToast(t("toast.offline"));
      if (only) renderAll();
      return Promise.resolve();
    }
    shows.forEach(function (s) { tried[s.id] = 1; delete feedErr[s.id]; });
    refreshing = true;
    paintRefresh();
    var before = countNew();
    return NET.fetchFeeds(shows.map(function (s) {
      var r = feeds[s.id];
      return { url: s.url, etag: r && r.etag, lm: r && r.lm };
    })).then(function (res) {
      var errs = 0;
      res.forEach(function (r, i) {
        var s = shows[i];
        // One feed that breaks never stops the others or the refresh.
        try {
          if (!r || r.err) { errs++; feedErr[s.id] = (r && r.err) || "http"; return; }
          if (r.status === 304) {
            if (feeds[s.id]) { feeds[s.id].at = now(); ST.putFeed(feeds[s.id]); }
            else { errs++; feedErr[s.id] = "http"; }
            return;
          }
          var parsed = parseText(r.text, s.url);
          if (!parsed) { errs++; feedErr[s.id] = "parse"; return; }
          var rec = cacheFeed(s.id, parsed, r);
          afterFeed(s.id, rec);
          if (s.ntf && typeof H.announce === "function") H.announce(s.id, rec.eps);
        } catch (e) { errs++; if (!feeds[s.id]) feedErr[s.id] = "parse"; }
      });
      lastRefresh = now();
      return errs;
    }, function (e) {
      shows.forEach(function (s) { if (!feeds[s.id]) feedErr[s.id] = (e && e.code) || "http"; });
      return -1;
    }).then(function (errs) {
      refreshing = false;
      paintRefresh();
      renderAll();
      if (errs >= 0) {
        var gained = countNew() - before;
        if (force === true && !only) showToast(errs ? t("toast.refreshErr", { n: errs }) : gained > 0 ? t("toast.newEps", { n: gained }) : t("toast.refreshed"));
        else if (force === true && errs && feeds[only]) showToast(feedErrText(feedErr[only]));
        autoDownload();
      }
    }).catch(function () { refreshing = false; paintRefresh(); }).then(function () {
      if (!waiting.length) return;
      var next = waiting.shift();
      return refresh(true, next);
    });
  }
  // Why a show's episodes could not be loaded, for the show page.
  function feedErrText(code) {
    return code === "offline" ? t("toast.offline") : code === "gone" ? t("eps.gone") :
      code === "too-big" || code === "budget" ? t("eps.big") : code === "parse" ? t("eps.parse") :
      code === "norelay" || code === "cors" ? t("toast.needRelay") : t("eps.err");
  }
  function countNew() { return C.newEpisodes(D(), cacheView(), now()).length; }
  function cacheView() {
    var o = {};
    Object.keys(feeds).forEach(function (k) { o[k] = feeds[k].eps; });
    return o;
  }

  // ---------- 4. Downloads ----------
  var files = {};            // epId → { size, at } (records without blobs)
  var dling = {};            // epId → { ctl, got, total }
  function loadFiles() {
    return ST.listFiles().then(function (list) { files = {}; list.forEach(function (f) { files[f.id] = f; }); });
  }
  function download(m, quiet) {
    if (!m || files[m.id] || dling[m.id]) return Promise.resolve(false);
    var ctl = new AbortController();
    var job = dling[m.id] = { ctl: ctl, got: 0, total: 0 };
    paintEp(m.id);
    return ST.usage().then(function (u) {
      var need = (epIndex[m.id] && epIndex[m.id].ep.size) || 0;
      if (u && u.quota && need && u.quota - u.usage < need * 1.2) throw { code: "space" };
      return fetch(m.audio, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer", signal: ctl.signal })
        .catch(function () { throw { code: "cors" }; });
    }).then(function (r) {
      if (!r.ok) throw { code: "http" };
      job.total = +r.headers.get("Content-Length") || 0;
      var type = (r.headers.get("Content-Type") || "").split(";")[0] || "audio/mpeg";
      if (!r.body || !r.body.getReader) return r.blob().then(function (b) { return { blob: b, type: type }; });
      var reader = r.body.getReader(), parts = [], last = 0;
      return (function pump() {
        return reader.read().then(function (x) {
          if (x.done) return { blob: new Blob(parts, { type: type }), type: type };
          parts.push(x.value);
          job.got += x.value.length;
          if (now() - last > 400) { last = now(); paintEp(m.id); }
          return pump();
        });
      })();
    }).then(function (o) {
      var rec = { id: m.id, s: m.s, blob: o.blob, type: o.type, size: o.blob.size, at: now(), title: m.title, show: m.show };
      return ST.putFile(rec).then(function (ok) {
        if (ok === false) throw { code: "space" };
        files[m.id] = { id: m.id, s: m.s, size: o.blob.size, at: rec.at, title: m.title, show: m.show };
        delete dling[m.id];
        paintEp(m.id);
        if (!quiet) showToast(t("toast.dlDone", { t: m.title }));
        if (prefs.tab === "dl") renderAll();
        return true;
      });
    }).catch(function (e) {
      delete dling[m.id];
      paintEp(m.id);
      if (ctl.signal.aborted) return false;
      var code = e && e.code;
      if (!code) console.warn("[podcasts] download", e);
      if (!quiet) showToast(code === "space" ? t("toast.dlSpace") : code === "cors" ? t("toast.dlCors") : t("toast.dlErr"));
      return false;
    });
  }
  function cancelDownload(id) { var j = dling[id]; if (j) j.ctl.abort(); }
  function deleteFile(id) {
    delete files[id];
    return ST.delFile(id).then(function () { paintEp(id); if (prefs.tab === "dl") renderAll(); });
  }
  function autoDownload() {
    var d = D();
    d.shows.forEach(function (s) {
      if (!s.auto || !feeds[s.id]) return;
      feeds[s.id].eps.filter(function (e) { return e.pub >= s.at && !C.stateOf(d, { id: e.id, s: s.id, pd: e.pub }).x; })
        .slice(0, s.auto).forEach(function (e) { download(metaOf(e.id), true); });
    });
  }
  function sweepPlayed() {
    if (!C.prefOf(D(), "delPlayed")) return;
    Object.keys(files).forEach(function (id) {
      var x = epIndex[id], f = files[id];
      var st = C.stateOf(D(), { id: id, s: f.s, pd: x ? x.ep.pub : 0 });
      var cur = H && H.getState().cur;
      if (st.x && !(cur && cur.id === id)) deleteFile(id);
    });
  }

  // ---------- 5. Actions ----------
  function subscribe(hit, parsed) {
    var d = D();
    if (d.shows.length >= C.LIM.shows) { showToast(t("toast.limit", { n: C.LIM.shows })); return false; }
    var ok = mutate(function (dd, n) { return C.subscribe(dd, { url: hit.url, title: hit.title, by: hit.by, img: hit.img }, n); });
    var sid = C.showId(hit.url);
    if (parsed) cacheFeed(sid, parsed, null);
    if (ok) showToast(t("toast.subscribed", { t: hit.title }));
    if (!parsed) refresh(true, sid);
    renderAll();
    return ok;
  }
  function unsubscribe(sid) {
    var s = C.findShow(D(), sid);
    if (!s) return;
    confirmDlg(t("show.unsubQ", { t: s.title }), t("show.unsub"), function () {
      mutate(function (d, n) { return C.unsubscribe(d, sid, n); });
      Object.keys(files).forEach(function (id) { if (files[id].s === sid) deleteFile(id); });
      var cur = H.getState().cur;
      if (cur && cur.s === sid) H.stop();
      delete feeds[sid];
      ST.delFeed(sid);
      view.show = "";
      renderAll();
      showToast(t("toast.unsub"));
    });
  }
  function playEp(id) {
    var m = metaOf(id);
    if (!m) return;
    var st = H.getState();
    if (st.cur && st.cur.id === id) { H.toggle(); return; }
    var x = C.stateOf(D(), { id: id, s: m.s, pd: m.pd });
    H.play(m, x.x ? 0 : undefined);
    rememberQueue();
    contNote(m);
  }
  // CONT-1 W4: tell the shell which episode is playing (continue.js keeps
  // the show, the episode and its title only; the place in the episode
  // travels with the podcasts as always). Only when the person starts
  // one, and only for a show they follow (not a Discover preview).
  function contNote(m) {
    try {
      var W = window.parent !== window ? window.parent.orosContinue : null;
      if (W && m && m.title && C.findShow(D(), m.s))
        W.note("podcasts", { target: { show: m.s, ep: m.id, play: true }, title: String(m.title) });
    } catch (e) {}
  }
  function queue(id, where) {
    var m = metaOf(id);
    if (!m) return;
    H.remember([m]);
    mutate(function (d, n) { return C.queueAdd(d, { id: id, s: m.s }, where, n); });
    showToast(where === "next" ? t("toast.queuedNext") : t("toast.queued"));
  }
  function unqueue(id) { mutate(function (d, n) { return C.queueRemove(d, id, n); }); }
  function rememberQueue() { H.remember(D().queue.ids.map(metaOf).filter(Boolean)); }
  function setPlayed(id, played) {
    var x = epIndex[id];
    if (!x) return;
    var cur = H.getState().cur;
    if (played && cur && cur.id === id) { H.next(); return; }
    mutate(function (d, n) { return C.setProgress(d, { id: id, s: x.sid, pd: x.ep.pub }, 0, x.ep.dur, played ? 1 : 0, n); });
    if (played) { unqueue(id); if (C.prefOf(D(), "delPlayed") && files[id]) deleteFile(id); }
  }

  // ---------- 6. UI: toolbar, tabs, views ----------
  var view = { show: "", page: 1, q: "", pv: null };
  function setTab(tab) {
    prefs.tab = tab; view.show = ""; view.page = 1; view.q = ""; view.pv = null;
    savePrefs();
    renderAll();
    $("main").scrollTop = 0;
  }
  function paintTabs() {
    [].forEach.call(document.querySelectorAll("#tabs [data-tab]"), function (b) {
      var on = b.getAttribute("data-tab") === prefs.tab && !view.show;
      b.setAttribute("aria-selected", on ? "true" : "false");
      b.classList.toggle("on", b.getAttribute("data-tab") === prefs.tab);
    });
    var n = countNew();
    $("cnt-new").textContent = n ? String(Math.min(n, 99)) : "";
  }
  function paintRefresh() {
    var b = $("refresh-btn");
    if (b) b.classList.toggle("spin", refreshing);
  }
  function renderAll() {
    paintTabs();
    var main = $("main");
    main.textContent = "";
    if (!H) return;
    if (view.show) { renderShow(main, view.show); paintPlayer(); return; }
    if (view.pv) { renderPreview(main, view.pv); paintPlayer(); return; }
    ({ now: renderNow, "new": renderNew, lib: renderLib, dl: renderDl, find: renderFind })[prefs.tab](main);
    paintPlayer();
  }
  function section(main, title) {
    var h = el("h2", "sec", title);
    main.appendChild(h);
    return h;
  }
  function empty(main, text, btnLabel, fn) {
    var box = el("div", "empty", text);
    if (btnLabel) { box.appendChild(el("br")); box.appendChild(button(btnLabel, "txt-btn primary", fn)); }
    main.appendChild(box);
  }
  function renderNow(main) {
    var st = H.getState(), d = D();
    section(main, t("now.playing"));
    if (st.cur) main.appendChild(epRow(st.cur.id, { showName: true }));
    else empty(main, t("empty.now"));
    section(main, t("now.next"));
    var q = d.queue.ids.filter(function (id) { return !(st.cur && st.cur.id === id); });
    if (!q.length) empty(main, t("empty.next"));
    var ul = el("ul", "eps");
    q.forEach(function (id, i) { ul.appendChild(epRow(id, { showName: true, queueIdx: i, queueLen: q.length })); });
    main.appendChild(ul);
    var cont = C.inProgress(d).filter(function (e) { return epIndex[e.id] && !(st.cur && st.cur.id === e.id) && q.indexOf(e.id) < 0; }).slice(0, 10);
    if (cont.length) {
      section(main, t("now.cont"));
      var ul2 = el("ul", "eps");
      cont.forEach(function (e) { ul2.appendChild(epRow(e.id, { showName: true })); });
      main.appendChild(ul2);
    }
    var row = el("div", "row-btns foot");
    var sb = button(t("st.open"), "txt-btn", statsDlg);
    sb.insertAdjacentHTML("afterbegin", UI.stats);
    row.appendChild(sb);
    main.appendChild(row);
  }
  function renderNew(main) {
    var list = C.newEpisodes(D(), cacheView(), now(), 100);
    if (!list.length) { empty(main, D().shows.length ? t("empty.new") : t("empty.lib"), D().shows.length ? "" : t("empty.libBtn"), function () { setTab("find"); }); return; }
    var ul = el("ul", "eps");
    list.forEach(function (x) { ul.appendChild(epRow(x.ep.id, { showName: true })); });
    main.appendChild(ul);
  }
  function renderLib(main) {
    var shows = C.indexSort(D().shows, function (s) { return s.title; }, LANG);
    if (!shows.length) { empty(main, t("empty.lib"), t("empty.libBtn"), function () { setTab("find"); }); return; }
    // Search in every cached episode (titles and notes). The input is
    // drawn once; only the result box below it is redrawn.
    var lab = el("label", "q-wrap lib-q");
    var ic = el("span", "q-ic"); ic.innerHTML = UI.search; lab.appendChild(ic);
    var q = el("input"); q.id = "lib-q"; q.type = "search"; q.maxLength = 100; q.autocomplete = "off";
    q.placeholder = t("lib.search"); q.setAttribute("aria-label", t("lib.search"));
    q.value = view.q || "";
    lab.appendChild(q);
    main.appendChild(lab);
    var tools = el("div", "row-btns lib-tools");
    var shb = button(t("sh.all"), "txt-btn", function () { shuffle(""); });
    shb.insertAdjacentHTML("afterbegin", UI.shuffle);
    tools.appendChild(shb);
    main.appendChild(tools);
    var res = el("div", "lib-res");
    main.appendChild(res);
    var grid = el("ul", "grid");
    var bar = letterBar(shows.map(function (s) { return s.title; }), grid, shows.length >= 8);
    if (bar) main.appendChild(bar);
    var paintRes = function () {
      res.textContent = "";
      var v = q.value.trim();
      grid.hidden = v.length >= 2;
      if (bar) bar.hidden = grid.hidden;
      if (v.length < 2) return;
      var hits = C.searchEpisodes(D(), cacheView(), v, 200);
      res.appendChild(el("p", "dim small", hits.length ? t("lib.found", { n: hits.length }) : t("lib.none")));
      var ul = el("ul", "eps");
      hits.slice(0, view.page * PAGE).forEach(function (h) { ul.appendChild(epRow(h.id, { showName: true })); });
      res.appendChild(ul);
      if (hits.length > view.page * PAGE) res.appendChild(button(t("more.eps"), "txt-btn more", function () { view.page++; paintRes(); }));
    };
    var qt = null;
    q.addEventListener("input", function () { clearTimeout(qt); qt = setTimeout(function () { view.q = q.value; view.page = 1; paintRes(); }, 250); });
    var d = D(), cache = cacheView();
    var newBy = {};
    C.newEpisodes(d, cache, now()).forEach(function (x) { newBy[x.show.id] = (newBy[x.show.id] || 0) + 1; });
    shows.forEach(function (s) {
      var li = el("li", "tile");
      li.setAttribute("data-letter", C.letterOf(s.title));
      var b = el("button", "tile-btn");
      b.type = "button";
      b.appendChild(img(s.img, "art big"));
      b.appendChild(el("span", "tile-title", s.title));
      if (newBy[s.id]) b.appendChild(el("span", "badge", String(newBy[s.id])));
      b.setAttribute("aria-label", s.title + (newBy[s.id] ? " (" + newBy[s.id] + ")" : ""));
      b.addEventListener("click", function () { openShow(s.id); });
      li.appendChild(b);
      grid.appendChild(li);
    });
    main.appendChild(grid);
    paintRes();
  }
  function renderDl(main) {
    var ids = Object.keys(files).sort(function (a, b) { return files[b].at - files[a].at; });
    var total = 0;
    ids.forEach(function (id) { total += files[id].size || 0; });
    var head = el("div", "dl-head");
    head.appendChild(el("div", "", t("dl.total", { n: ids.length, s: fmtSize(total) })));
    var free = el("div", "dim");
    head.appendChild(free);
    ST.usage().then(function (u) { if (u && u.quota) free.textContent = t("dl.free", { s: fmtSize(u.quota - u.usage) }); });
    var row = el("div", "row-btns");
    var pb = button(t("dl.persist"), "txt-btn", function () {
      ST.persist().then(function (ok) { if (ok) { showToast(t("dl.persistOk")); pb.remove(); } });
    });
    try {
      if (navigator.storage && navigator.storage.persisted) navigator.storage.persisted().then(function (p) { if (p) pb.remove(); });
    } catch (e) {}
    row.appendChild(pb);
    if (ids.length) row.appendChild(button(t("dl.delAll"), "txt-btn", function () {
      ids.forEach(function (id) {
        var x = epIndex[id];
        if (C.stateOf(D(), { id: id, s: files[id].s, pd: x ? x.ep.pub : 0 }).x) deleteFile(id);
      });
    }));
    head.appendChild(row);
    main.appendChild(head);
    if (!ids.length) { empty(main, t("empty.dl")); return; }
    var ul = el("ul", "eps");
    ids.forEach(function (id) { ul.appendChild(epRow(id, { showName: true })); });
    main.appendChild(ul);
    paintPreviewRows();
  }
  // Play / pause state of the preview rows (no full redraw).
  function paintPreviewRows() {
    var st = H.getState();
    [].forEach.call(document.querySelectorAll("li.ep.pv[data-pv]"), function (li) {
      var id = li.getAttribute("data-pv");
      var isCur = !!(st.cur && st.cur.id === id), playing = isCur && st.playing;
      li.classList.toggle("cur", isCur);
      var b = li.querySelector(".play");
      if (!b || b._on === playing) return;
      b._on = playing;
      b.innerHTML = playing ? UI.pause : UI.play;
      b.title = playing ? t("ep.pause") : t("ep.play");
      b.setAttribute("aria-label", b.title);
    });
  }

  // ---------- 7. Episode rows + menus ----------
  function epRow(id, opt) {
    opt = opt || {};
    var li = el("li", "ep");
    li.setAttribute("data-ep", id);
    fillRow(li, id, opt);
    return li;
  }
  function fillRow(li, id, opt) {
    li.textContent = "";
    var x = epIndex[id], st = H.getState();
    var m = x ? metaOf(id) : (st.cur && st.cur.id === id ? st.cur : null);
    if (!m) { li.appendChild(el("div", "dim", "…")); return; }
    var e = x ? x.ep : { title: m.title, pub: m.pd, dur: m.dur };
    var state = C.stateOf(D(), { id: id, s: m.s, pd: m.pd });
    var isCur = st.cur && st.cur.id === id, playing = isCur && st.playing;
    if (isCur) { state = { p: Math.floor(st.pos), d: Math.round(st.dur) || state.d, x: 0 }; }
    var local = H.position(id);
    if (!isCur && !state.x && local > state.p) state.p = local;
    var dur = state.d || e.dur || 0;
    li.classList.toggle("played", !!state.x);
    li.classList.toggle("cur", !!isCur);

    if (opt.showName) li.appendChild(img(m.img, "art"));
    var body = el("div", "ep-body");
    var top = el("div", "ep-meta");
    var bits = [];
    if (opt.showName) bits.push(m.show);
    bits.push(fmtDate(e.pub));
    if (x && x.ep.season && x.ep.num) bits.push(t("ep.sxe", { s: x.ep.season, e: x.ep.num }));
    else if (x && x.ep.num) bits.push(t("ep.e", { e: x.ep.num }));
    if (x && x.ep.kind === "trailer") bits.push(t("ep.trailer"));
    if (x && x.ep.kind === "bonus") bits.push(t("ep.bonus"));
    if (x && x.ep.video) bits.push(t("ep.video"));
    top.textContent = bits.filter(Boolean).join(" · ");
    body.appendChild(top);
    var title = el("button", "ep-title", e.title);
    title.type = "button";
    title.addEventListener("click", function () { notesDlg(id); });
    body.appendChild(title);
    var info = el("div", "ep-info");
    if (state.x) { var ck = el("span", "ok"); ck.innerHTML = UI.check; info.appendChild(ck); info.appendChild(el("span", "", t("ep.played"))); }
    else if (state.p > 0 && dur) info.appendChild(el("span", "left", t("ep.left", { t: C.fmtTime(dur - state.p) })));
    else if (dur) info.appendChild(el("span", "", C.fmtTime(dur)));
    if (files[id]) { var dl = el("span", "ok dl-ic"); dl.innerHTML = UI.down; dl.title = t("ep.downloaded"); info.appendChild(dl); }
    var job = dling[id];
    if (job) info.appendChild(el("span", "dim", job.total ? Math.round(job.got / job.total * 100) + "%" : fmtSize(job.got)));
    body.appendChild(info);
    if (!state.x && state.p > 0 && dur) {
      var bar = el("div", "bar"), fill = el("div", "fill");
      fill.style.width = Math.min(100, state.p / dur * 100).toFixed(1) + "%";
      bar.appendChild(fill);
      body.appendChild(bar);
    }
    li.appendChild(body);

    var acts = el("div", "ep-acts");
    if (opt.queueIdx !== undefined) {
      var at = function () { return D().queue.ids.indexOf(id); };
      var upB = button("↑", "icon-btn sm", function () { mutate(function (d, n) { return C.queueMove(d, id, at() - 1, n); }); }, UI.up);
      var dnB = button("↓", "icon-btn sm", function () { mutate(function (d, n) { return C.queueMove(d, id, at() + 1, n); }); }, UI.dn);
      upB.disabled = opt.queueIdx === 0;
      dnB.disabled = opt.queueIdx === opt.queueLen - 1;
      acts.appendChild(upB);
      acts.appendChild(dnB);
    }
    var pb = button(playing ? t("ep.pause") : state.p > 0 && !state.x ? t("ep.resume") : t("ep.play"), "icon-btn play", function () { playEp(id); }, playing ? UI.pause : UI.play);
    pb.setAttribute("data-state", playing ? "pause" : "play");
    li._q = opt.queueIdx; li._ql = opt.queueLen;
    acts.appendChild(pb);
    acts.appendChild(button(t("ep.more"), "icon-btn", function () { epMenu(id); }, UI.more));
    li.appendChild(acts);
  }
  // Playback ticks: only the time left and the bar change, in place.
  // Rebuilding the row 4 times a second would swallow taps on its
  // buttons (the button under the finger is replaced mid-click).
  function tickEp(id) {
    var st = H.getState();
    if (!st.cur || st.cur.id !== id) return;
    var dur = Math.round(st.dur) || 0, p = Math.floor(st.pos);
    [].forEach.call(document.querySelectorAll('li.ep[data-ep="' + id + '"]'), function (li) {
      var left = li.querySelector(".ep-info .left"), fill = li.querySelector(".bar .fill");
      var pb = li.querySelector(".ep-acts .play");
      var wantPause = !!st.playing, isPause = pb && pb.getAttribute("data-state") === "pause";
      if (wantPause === isPause && (!dur || p <= 0)) return;
      if (!left || !fill || wantPause !== isPause) { fillRow(li, id, { showName: !!li.querySelector(".art") && !view.show, queueIdx: li._q, queueLen: li._ql }); return; }
      left.textContent = t("ep.left", { t: C.fmtTime(dur - p) });
      fill.style.width = Math.min(100, p / dur * 100).toFixed(1) + "%";
    });
  }
  function paintEp(id) {
    [].forEach.call(document.querySelectorAll('li.ep[data-ep="' + id + '"]'), function (li) {
      fillRow(li, id, { showName: !!li.querySelector(".art") && !view.show, queueIdx: li._q, queueLen: li._ql });
    });
  }
  function epMenu(id) {
    var x = epIndex[id], m = metaOf(id);
    if (!m) return;
    var st = C.stateOf(D(), { id: id, s: m.s, pd: m.pd });
    var inQ = D().queue.ids.indexOf(id) >= 0;
    var dlg = makeDialog("pc-menu", "menu-dlg");
    dlg.appendChild(el("div", "dlg-title", m.title));
    var col = el("div", "menu-col");
    var go = function (fn) { return function () { dlg.close(); fn(); }; };
    col.appendChild(button(t("ep.next"), "", go(function () { queue(id, "next"); })));
    col.appendChild(button(inQ ? t("ep.unqueue") : t("ep.last"), "", go(function () { if (inQ) unqueue(id); else queue(id, "end"); })));
    col.appendChild(button(st.x ? t("ep.markUnplayed") : t("ep.markPlayed"), "", go(function () { setPlayed(id, !st.x); })));
    if (files[id]) col.appendChild(button(t("ep.dlDel"), "", go(function () { deleteFile(id); })));
    else if (dling[id]) col.appendChild(button(t("ep.dlCancel"), "", go(function () { cancelDownload(id); })));
    else col.appendChild(button(t("ep.dl") + (x && x.ep.size ? " (" + fmtSize(x.ep.size) + ")" : ""), "", go(function () { download(m); })));
    col.appendChild(button(t("ep.notes"), "", go(function () { notesDlg(id); })));
    if (hasTranscript(id)) col.appendChild(button(t("tr.title"), "", go(function () { transcriptDlg(id); })));
    col.appendChild(button(t("ep.share"), "", go(function () { shareEp(id, 0); })));
    if (openAt()) {
      var at = Math.floor(H.position(id) || 0);
      col.appendChild(button(at > 0 ? t("ep.noteAt", { t: C.fmtTime(at) }) : t("ep.note"), "", go(function () { noteTo(id, at); })));
      col.appendChild(button(t("ep.todo"), "", go(function () { todoTo(id); })));
    }
    if (x && x.ep.link) col.appendChild(button(t("ep.link"), "", go(function () { openLink(x.ep.link); })));
    if (!view.show) col.appendChild(button(m.show, "", go(function () { openShow(m.s); })));
    col.appendChild(button(t("pl.close"), "", function () { dlg.close(); }));
    dlg.appendChild(col);
    document.body.appendChild(dlg);
    dlg.showModal();
  }
  function openLink(u) {
    u = C.safeUrl(u);
    if (!u) return;
    var w = window.open(u, "_blank", "noopener,noreferrer");
    if (w) { try { w.opener = null; } catch (e) {} }
  }

  // ---------- 8. Show page + show settings ----------
  function openShow(sid) { view.show = sid; view.pv = null; view.page = 1; renderAll(); $("main").scrollTop = 0; }
  function renderShow(main, sid) {
    var s = C.findShow(D(), sid);
    if (!s) { view.show = ""; renderAll(); return; }
    var rec = feeds[sid];
    var head = el("div", "show-head");
    head.appendChild(button(t("btn.back"), "icon-btn back", function () { view.show = ""; renderAll(); }, UI.left));
    head.appendChild(img(s.img, "art big"));
    var info = el("div", "show-info");
    info.appendChild(el("h2", "show-title", s.title));
    if (s.by) info.appendChild(el("div", "dim", s.by));
    var meta = [];
    if (rec) meta.push(t("show.n", { n: rec.eps.length }), t("show.updated", { d: ago(rec.at) }));
    info.appendChild(el("div", "dim small", meta.join(" · ")));
    var btns = el("div", "row-btns");
    btns.appendChild(button(t("btn.refresh"), "icon-btn", function () { refresh(true, sid); }, UI.refresh));
    btns.appendChild(button(t("show.settings"), "icon-btn", function () { showSettings(sid); }, UI.gear));
    btns.appendChild(button(t("sh.show"), "icon-btn", function () { shuffle(sid); }, UI.shuffle));
    btns.appendChild(button(t("show.allPlayed"), "txt-btn", function () {
      if (!rec) return;
      mutate(function (d, n) { return C.markAllPlayed(d, sid, rec.eps.map(function (e) { return { id: e.id, s: sid, pd: e.pub }; }), n); });
      showToast(t("toast.allPlayed"));
    }));
    if (rec && rec.show.link) btns.appendChild(button(t("show.site"), "txt-btn", function () { openLink(rec.show.link); }));
    if (rec && C.safeUrl(rec.show.link) && openAt()) btns.appendChild(button(t("show.reader"), "txt-btn", function () { openAt()("feeds", { add: { url: C.safeUrl(rec.show.link) } }); }));
    if (rec && rec.show.funding && rec.show.funding[0]) btns.appendChild(button(rec.show.funding[0].label || t("show.support"), "txt-btn", function () { openLink(rec.show.funding[0].url); }));
    // AUDIO-1 K5: wake up to the newest episode of this podcast
    if (window.OrosAudioTabs) btns.appendChild(button(t("show.wake"), "txt-btn", function () {
      window.OrosAudioTabs.wakeDlg({ cls: "form-dlg", title: t("show.wake"), label: t("wake.label", { s: s.title }), spec: { app: "podcasts", target: { show: sid } }, done: showToast });
    }));
    btns.appendChild(button(t("show.unsub"), "txt-btn danger", function () { unsubscribe(sid); }));
    info.appendChild(btns);
    head.appendChild(info);
    main.appendChild(head);
    if (rec && rec.show.desc) {
      var desc = el("p", "show-desc", C.plain(rec.show.desc, 600));
      main.appendChild(desc);
    }
    var bar = el("div", "chips");
    ["all", "unplayed", "progress", "played", "dl"].forEach(function (f) {
      var c = button(t("f." + f), "chip" + (prefs.filter === f ? " on" : ""), function () { prefs.filter = f; view.page = 1; savePrefs(); renderAll(); });
      c.setAttribute("aria-pressed", prefs.filter === f ? "true" : "false");
      bar.appendChild(c);
    });
    var oldFirst = prefs.sortOld[sid] !== undefined ? !!prefs.sortOld[sid] : !!(rec && rec.show.serial);
    var so = el("select", "sort");
    so.setAttribute("aria-label", t("sort.new") + " / " + t("sort.old"));
    [["new", t("sort.new")], ["old", t("sort.old")]].forEach(function (o) { var op = el("option", "", o[1]); op.value = o[0]; so.appendChild(op); });
    so.value = oldFirst ? "old" : "new";
    so.addEventListener("change", function () { prefs.sortOld[sid] = so.value === "old" ? 1 : 0; savePrefs(); renderAll(); });
    bar.appendChild(so);
    main.appendChild(bar);
    if (!rec) {
      if (feedErr[sid]) {
        empty(main, feedErrText(feedErr[sid]), t("btn.retry"), function () { delete feedErr[sid]; delete tried[sid]; refresh(true, sid); renderAll(); });
        return;
      }
      // Nothing cached yet: fetch it now instead of waiting for the next round.
      if (!tried[sid] && !refreshing) refresh(true, sid);
      else if (refreshing && waiting.indexOf(sid) < 0) waiting.push(sid);
      empty(main, t("eps.loading"));
      return;
    }
    var eps = prefs.filter === "dl" ? rec.eps.filter(function (e) { return files[e.id]; }) :
      C.filterEpisodes(D(), sid, rec.eps.map(function (e) { return { id: e.id, pub: e.pub }; }), prefs.filter).map(function (e) { return epIndex[e.id].ep; });
    if (oldFirst) eps = eps.slice().reverse();
    if (!eps.length) { empty(main, t("empty.eps")); return; }
    var ul = el("ul", "eps");
    eps.slice(0, view.page * PAGE).forEach(function (e) { ul.appendChild(epRow(e.id, {})); });
    main.appendChild(ul);
    if (eps.length > view.page * PAGE) main.appendChild(button(t("more.eps"), "txt-btn more", function () { view.page++; renderAll(); }));
  }
  function showSettings(sid) {
    var s = C.findShow(D(), sid);
    if (!s) return;
    var dlg = makeDialog("pc-show-set", "form-dlg");
    dlg.appendChild(el("div", "dlg-title", t("show.settings")));
    var form = el("div", "form");
    var spd = select(t("set.speed"), [[0, t("set.speedDef", { v: C.prefOf(D(), "spd") })]].concat(C.SPEEDS.map(function (v) { return [v, v + "×"]; })), s.spd);
    var secs = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 300];
    var skA = select(t("set.skA"), secs.map(function (v) { return [v, v ? t("set.sec", { n: v }) : t("set.off")]; }), s.skA);
    var skB = select(t("set.skB"), secs.map(function (v) { return [v, v ? t("set.sec", { n: v }) : t("set.off")]; }), s.skB);
    var auto = select(t("set.auto"), [0, 1, 2, 3, 5, 10].map(function (v) { return [v, v ? t("set.autoN", { n: v }) : t("set.off")]; }), s.auto);
    [spd, skA, skB, auto].forEach(function (x) { form.appendChild(x.wrap); });
    var nw = el("label", "check");
    var ntf = el("input");
    ntf.type = "checkbox";
    ntf.id = "set-ntf";
    ntf.checked = s.ntf === 1;
    nw.appendChild(ntf);
    nw.appendChild(el("span", "", t("set.notify")));
    if (typeof H.announce === "function") form.appendChild(nw);
    dlg.appendChild(form);
    var row = el("div", "dlg-btns");
    row.appendChild(button(t("set.cancel"), "txt-btn", function () { dlg.close(); }));
    row.appendChild(button(t("set.save"), "txt-btn primary", function () {
      var on = ntf.checked && typeof H.announce === "function" ? 1 : 0;
      var was = s.ntf === 1;
      mutate(function (d, n) { return C.editShow(d, sid, { spd: +spd.sel.value, skA: +skA.sel.value, skB: +skB.sel.value, auto: +auto.sel.value, ntf: on }, n); });
      // Just turned on: the host takes the newest episode as the mark.
      if (on && !was) { H.announce(sid, feeds[sid] ? feeds[sid].eps : [], true); showToast(t("toast.ntfOn")); }
      dlg.close();
      autoDownload();
    }));
    dlg.appendChild(row);
    document.body.appendChild(dlg);
    dlg.showModal();
  }
  function select(label, opts, val) {
    var wrap = el("label", "field");
    wrap.appendChild(el("span", "", label));
    var sel = el("select");
    opts.forEach(function (o) { var op = el("option", "", o[1]); op.value = String(o[0]); sel.appendChild(op); });
    sel.value = String(val);
    if (sel.selectedIndex < 0) sel.selectedIndex = 0;
    wrap.appendChild(sel);
    return { wrap: wrap, sel: sel };
  }

  // ---------- 9. Player bar + full player ----------
  function paintPlayer() {
    var bar = $("player");
    var st = H ? H.getState() : null;
    if (!st || !st.cur) { bar.hidden = true; document.body.classList.remove("has-player"); return; }
    bar.hidden = false;
    document.body.classList.add("has-player");
    var c = st.cur;
    var art = $("pl-art");
    if (art.getAttribute("data-src") !== c.img) {
      art.setAttribute("data-src", c.img || "");
      art.textContent = "";
      art.appendChild(img(c.img, "art"));
    }
    $("pl-title").textContent = c.title;
    $("pl-show").textContent = st.error ? t("pl.err") : st.buffering && st.playing ? t("pl.buffer") : c.show;
    var pb = $("pl-play");
    pb.innerHTML = st.playing ? UI.pause : UI.play;
    pb.setAttribute("aria-label", st.playing ? t("ep.pause") : t("ep.play"));
    pb.title = pb.getAttribute("aria-label");
    $("pl-prog").style.width = st.dur ? Math.min(100, st.pos / st.dur * 100).toFixed(2) + "%" : "0";
    paintFull(st);
  }
  function fullPlayer() {
    var st = H.getState();
    if (!st.cur) return;
    var dlg = makeDialog("pc-full", "full-dlg");
    var close = button(t("pl.close"), "icon-btn close", function () { dlg.close(); }, UI.dn);
    dlg.appendChild(close);
    var artBox = el("div", "full-art"); artBox.id = "fp-art";
    dlg.appendChild(artBox);
    var tt = el("div", "full-title"); tt.id = "fp-title"; dlg.appendChild(tt);
    var sh = el("button", "full-show"); sh.type = "button"; sh.id = "fp-show";
    sh.addEventListener("click", function () { var c = H.getState().cur; if (c) { dlg.close(); openShow(c.s); } });
    dlg.appendChild(sh);
    var chl = el("div", "full-chap"); chl.id = "fp-chap"; dlg.appendChild(chl);
    var range = el("input", "seek"); range.type = "range"; range.id = "fp-seek"; range.min = "0"; range.step = "1";
    range.setAttribute("aria-label", t("pl.seek"));
    var dragging = false;
    range.addEventListener("input", function () { dragging = true; $("fp-pos").textContent = C.fmtTime(+range.value); });
    range.addEventListener("change", function () { dragging = false; H.seekTo(+range.value); });
    range._drag = function () { return dragging; };
    dlg.appendChild(range);
    var times = el("div", "times");
    var a = el("span"); a.id = "fp-pos"; var b = el("span"); b.id = "fp-left";
    times.appendChild(a); times.appendChild(b);
    dlg.appendChild(times);
    var ctr = el("div", "controls");
    var d = D();
    var skB = button(t("pl.back", { n: C.prefOf(d, "back") }), "icon-btn lg skip", function () { H.back(); }, UI.back);
    var p = button(t("ep.play"), "icon-btn xl play", function () { H.toggle(); }, UI.play); p.id = "fp-play";
    var skF = button(t("pl.fwd", { n: C.prefOf(d, "fwd") }), "icon-btn lg skip", function () { H.fwd(); }, UI.fwd);
    var chP = button(t("ch.prev"), "icon-btn ch-nav", function () { jumpChapter(-1); }, UI.prevCh);
    var chN = button(t("ch.next"), "icon-btn ch-nav", function () { jumpChapter(1); }, UI.next);
    [chP, skB, p, skF, chN].forEach(function (b) { ctr.appendChild(b); });
    dlg.appendChild(ctr);
    skB.appendChild(el("span", "skip-n", String(C.prefOf(d, "back"))));
    skF.appendChild(el("span", "skip-n", String(C.prefOf(d, "fwd"))));
    var extra = el("div", "extra");
    var spd = el("select", "sel"); spd.id = "fp-spd";
    spd.setAttribute("aria-label", t("pl.speed"));
    C.SPEEDS.forEach(function (v) { var o = el("option", "", v + "×"); o.value = String(v); spd.appendChild(o); });
    spd.addEventListener("change", function () { H.setSpeed(+spd.value); });
    extra.appendChild(spd);
    var slp = el("select", "sel"); slp.id = "fp-sleep";
    slp.setAttribute("aria-label", t("pl.sleep"));
    [["", "☾ " + t("pl.sleepOff")], ["5", t("pl.sleepMin", { n: 5 })], ["15", t("pl.sleepMin", { n: 15 })], ["30", t("pl.sleepMin", { n: 30 })],
      ["45", t("pl.sleepMin", { n: 45 })], ["60", t("pl.sleepMin", { n: 60 })], ["end", t("pl.sleepEnd")]].forEach(function (o) {
      var op = el("option", "", o[1]); op.value = o[0]; slp.appendChild(op);
    });
    slp.addEventListener("change", function () { if (slp.value) H.setSleep(slp.value === "end" ? "end" : +slp.value); else H.cancelSleep(); });
    extra.appendChild(slp);
    extra.appendChild(button(t("ep.notes"), "icon-btn", function () { var c = H.getState().cur; if (c) notesDlg(c.id); }, UI.notes));
    var trB = button(t("tr.title"), "icon-btn", function () { var c = H.getState().cur; if (c) transcriptDlg(c.id); }, UI.text); trB.id = "fp-tr";
    extra.appendChild(trB);
    var vB = button(t("vid.watch"), "icon-btn", videoDlg, UI.video); vB.id = "fp-vid";
    extra.appendChild(vB);
    extra.appendChild(button(t("pl.share"), "icon-btn", function () { var st2 = H.getState(); if (st2.cur) shareEp(st2.cur.id, Math.floor(st2.pos)); }, UI.share));
    var nB = button(t("ep.note"), "icon-btn", function () { var st3 = H.getState(); if (st3.cur) noteTo(st3.cur.id, Math.floor(st3.pos)); }, UI.pen); nB.id = "fp-note";
    nB.hidden = !openAt();
    extra.appendChild(nB);
    var cb = castButton();
    if (cb) extra.appendChild(cb);
    if (hasViz()) { var lsB = button(vizLabel(), "icon-btn", lightShow, UI.light); lsB.id = "fp-viz"; extra.appendChild(lsB); }
    extra.appendChild(button(t("pl.next"), "icon-btn", function () { H.next(); }, UI.next));
    extra.appendChild(button(t("pl.stop"), "icon-btn", function () { dlg.close(); H.stop(); }, UI.stop));
    dlg.appendChild(extra);
    if (st.fx) {
      var fxr = el("div", "fx-row");
      [["sil", "s.sil"], ["vb", "s.vb"]].forEach(function (x) {
        var c = button(t(x[1]), "chip", function () {
          var on = !(H.getState().fx || {})[x[0]];
          mutate(function (dd, n) { return C.setPref(dd, x[0], on ? 1 : 0, n); });
        });
        c.id = "fp-" + x[0];
        fxr.appendChild(c);
      });
      dlg.appendChild(fxr);
      var fxs = el("div", "dim small center fx-note"); fxs.id = "fp-fx"; dlg.appendChild(fxs);
    }
    var sl = el("div", "dim small center"); sl.id = "fp-sleep-left"; dlg.appendChild(sl);
    var chBox = el("div", "chapters"); chBox.id = "fp-ch"; dlg.appendChild(chBox);
    document.body.appendChild(dlg);
    dlg.showModal();
    paintFull(H.getState(), true);
  }
  // CAST-1: "Play on…" (../cast.js): another output, a TV or a network
  // speaker. One button and one controller for the app's life, so a TV
  // that plays stays known when the full player is opened again. The
  // TV gets the episode's own address (a downloaded copy cannot go) and
  // starts it from the beginning.
  var castBtn = null, castCtl = null, castAudio = null, castHear = null;
  function shellAudio() {
    var w = shellWin() || window;
    try { var h = w.__orosPodcastsHost; return h && h.audio ? h.audio : null; } catch (e) { return null; }
  }
  function castButton() {
    if (!window.OrosCast) return null;
    if (castBtn) return castBtn;
    castBtn = el("button", "icon-btn");
    castBtn.type = "button";
    castBtn.id = "fp-cast";
    castCtl = window.OrosCast.attach({
      app: "podcasts", button: castBtn, lang: appLang(), kind: "audio",
      media: shellAudio,
      url: function () { var c = H && H.getState().cur; return c ? c.audio : ""; },
      title: function () { var c = H && H.getState().cur; return c ? c.title : ""; }
    });
    castAudio = shellAudio();
    if (castAudio) {
      castHear = function () { try { if (castCtl.remote() === "connected") castCtl.update(); } catch (e) {} };
      castAudio.addEventListener("play", castHear);
      window.addEventListener("pagehide", function () { try { castAudio.removeEventListener("play", castHear); } catch (e) {} });
    }
    return castBtn;
  }
  // MU-VIZ wave 2: the light show (../vizkit.js, loaded on first use with
  // this app's ?v=): a full-window stage over the app. The host reads the
  // sound only where the effects could (downloads, hosts that allow CORS).
  var vizStage = null, vizWait = null;
  function hasViz() { return !!(H && typeof H.viz === "function" && typeof H.vizFrame === "function"); }
  function vizLabel() { return t("viz.btn"); }
  function vizKit() {
    if (window.OrosViz) return Promise.resolve(window.OrosViz);
    if (vizWait) return vizWait;
    var ver = (document.querySelector('script[src*="podcasts.js"]') || {}).src || "";
    var q = (ver.match(/\?v=[^"&]+/) || [""])[0];
    vizWait = new Promise(function (resolve) {
      var sc = document.createElement("script");
      sc.src = "../vizkit.js" + q;
      sc.onload = function () { resolve(window.OrosViz || null); };
      sc.onerror = function () { vizWait = null; sc.remove(); resolve(null); };
      document.head.appendChild(sc);
    });
    return vizWait;
  }
  function lightShow() {
    if (!hasViz() || vizStage) return;
    H.viz(true);
    vizKit().then(function (V) {
      if (!V || vizStage) { if (!V) H.viz(false); return; }
      vizStage = V.stage({
        lang: LANG, style: prefs.vz,
        title: function () { var c = H.getState().cur; return c ? c.title : ""; },
        sub: function () { var c = H.getState().cur; return c ? c.show : ""; },
        playing: function () { return H.getState().playing; },
        toggle: function () { H.toggle(); },
        source: function () { return H.vizFrame(); },
        colors: function () { return { a: (getComputedStyle(document.documentElement).getPropertyValue("--accent") || "").trim(), bg: "#08080d" }; },
        onStyle: function (id) { prefs.vz = id; savePrefs(); },
        onClose: function () { vizStage = null; try { H.viz(false); } catch (e) {} }
      });
    });
  }
  function paintFull(st, first) {
    if (vizStage) { if (st.cur) vizStage.paint(); else vizStage.close(); }
    var dlg = $("pc-full");
    if (!dlg || !dlg.open) return;
    if (!st.cur) { dlg.close(); return; }
    var c = st.cur;
    var curCh = paintChapters(first);
    var nav = document.querySelectorAll("#pc-full .ch-nav");
    var hasCh = chaptersOf(c.id).length > 0;
    [].forEach.call(nav, function (b) { b.hidden = !hasCh; });
    $("fp-tr").hidden = !hasTranscript(c.id);
    $("fp-vid").hidden = !c.video;
    var artSrc = (curCh && curCh.img) || c.img;
    var art = $("fp-art");
    if (first || art.getAttribute("data-src") !== artSrc) {
      art.setAttribute("data-src", artSrc || "");
      art.textContent = "";
      art.appendChild(img(artSrc, "art xl"));
    }
    $("fp-title").textContent = c.title;
    $("fp-show").textContent = st.error ? t("pl.err") : c.show;
    var r = $("fp-seek");
    var dur = Math.round(st.dur || 0);
    if (!r._drag()) {
      r.max = String(dur || 0);
      r.value = String(Math.floor(st.pos));
      $("fp-pos").textContent = C.fmtTime(st.pos);
    }
    $("fp-left").textContent = dur ? "−" + C.fmtTime(Math.max(0, dur - st.pos)) : "";
    var p = $("fp-play");
    p.innerHTML = st.playing ? UI.pause : UI.play;
    p.setAttribute("aria-label", st.playing ? t("ep.pause") : t("ep.play"));
    var spd = $("fp-spd");
    var v = String(Math.round(st.rate * 100) / 100);
    if (spd.value !== v) {
      if (![].some.call(spd.options, function (o) { return o.value === v; })) { var o = el("option", "", v + "×"); o.value = v; spd.appendChild(o); }
      spd.value = v;
    }
    var slp = $("fp-sleep");
    var want = st.sleepEnd ? "end" : st.sleepUntil ? slp.value || "" : "";
    if (!st.sleepEnd && !st.sleepUntil && slp.value) slp.value = "";
    else if (want !== slp.value && st.sleepEnd) slp.value = "end";
    $("fp-sleep-left").textContent = st.sleepUntil ? t("pl.sleepLeft", { t: C.fmtTime((st.sleepUntil - now()) / 1000) }) : "";
    if (st.fx && $("fp-fx")) {
      ["sil", "vb"].forEach(function (k) {
        var b = $("fp-" + k);
        b.classList.toggle("on", !!st.fx[k]);
        b.setAttribute("aria-pressed", st.fx[k] ? "true" : "false");
      });
      var fs = st.fx, msg = "";
      if (fs.sil || fs.vb) {
        if (fs.state === "blocked") msg = t("fx.blocked");
        else if (fs.state === "probing") msg = t("fx.probing");
        else if (fs.state === "unsupported") msg = t("fx.unsupported");
        else if (fs.sil && fs.saved >= 60) msg = t("fx.saved", { t: fmtSpan(fs.saved) });
        else if (fs.sil && fs.saved > 0) msg = t("fx.savedS", { n: fs.saved });
      }
      $("fp-fx").textContent = msg;
    }
  }

  // ---------- 10. Notes dialog (sanitized, sandboxed) ----------
  function palette() {
    var cs = getComputedStyle(document.documentElement);
    var g = function (v, d) { return cs.getPropertyValue(v).trim() || d; };
    return { bg: g("--panel-bg", "#1d1a13"), text: g("--text", "#f0ead9"), dim: g("--text-dim", "#a89f8a"), accent: g("--accent", "#d4af37"), border: g("--border", "#322d20") };
  }
  // Colours come from our own computed style; still, only colour
  // characters reach the iframe's CSS.
  function cssColor(s) { return /^[#\w\s(),.%-]{1,60}$/.test(s) ? s : "inherit"; }
  function notesDlg(id) {
    var x = epIndex[id], m = metaOf(id);
    if (!x || !m) return;
    var e = x.ep;
    var dlg = makeDialog("pc-notes", "notes-dlg");
    var head = el("div", "notes-head");
    head.appendChild(img(m.img, "art"));
    var ht = el("div", "");
    ht.appendChild(el("div", "dlg-title", e.title));
    ht.appendChild(el("div", "dim small", [m.show, fmtDate(e.pub), e.dur ? C.fmtTime(e.dur) : ""].filter(Boolean).join(" · ")));
    head.appendChild(ht);
    head.appendChild(button(t("pl.close"), "icon-btn", function () { dlg.close(); }, UI.x));
    dlg.appendChild(head);
    var acts = el("div", "row-btns");
    acts.appendChild(button(t("ep.play"), "txt-btn primary", function () { dlg.close(); playEp(id); }));
    acts.appendChild(button(t("ep.next"), "txt-btn", function () { queue(id, "next"); }));
    if (hasTranscript(id)) acts.appendChild(button(t("tr.open"), "txt-btn", function () { dlg.close(); transcriptDlg(id); }));
    acts.appendChild(button(t("ep.more"), "icon-btn", function () { dlg.close(); epMenu(id); }, UI.more));
    dlg.appendChild(acts);
    var text = C.plain(e.notes || "");
    var stamps = C.noteStamps(text, e.dur);
    if (stamps.length) {
      var sb = el("div", "stamps");
      sb.appendChild(el("span", "dim small", t("notes.stamps")));
      stamps.slice(0, 60).forEach(function (s) {
        sb.appendChild(button(s.text, "chip", function () {
          var st = H.getState();
          if (st.cur && st.cur.id === id) { H.seekTo(s.at); H.resume(); }
          else H.play(m, s.at);
        }));
      });
      dlg.appendChild(sb);
    }
    if (!e.notes) dlg.appendChild(el("p", "dim", t("notes.none")));
    else dlg.appendChild(notesFrame(e));
    document.body.appendChild(dlg);
    dlg.showModal();
  }
  // Wall 1: the Reader's sanitizer (allowlist). Wall 2: an iframe with
  // sandbox (no scripts, opaque origin) and a CSP. Feed text is never
  // put into this document.
  function notesFrame(e) {
    var san = window.orosFeedsSanitize;
    var html = "";
    if (typeof san === "function") {
      try { html = san(e.notes, { base: e.link || e.audio, images: true, t: t }).html || ""; } catch (err) { html = ""; }
    }
    if (!html) html = "<p>" + C.plain(e.notes).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }).replace(/\n/g, "<br>") + "</p>";
    var p = palette();
    var csp = "default-src 'none'; style-src 'unsafe-inline'; img-src data: https: http:; form-action 'none'; frame-src 'none'; font-src 'none'; media-src 'none'";
    var css = "html{background:" + cssColor(p.bg) + ";color-scheme:" + (document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark") + "}" +
      "body{margin:0;padding:4px 2px 24px;font:15px/1.6 'Nunito','Segoe UI',system-ui,sans-serif;color:" + cssColor(p.text) + ";overflow-wrap:anywhere}" +
      "a{color:" + cssColor(p.accent) + "}img{max-width:100%;height:auto;border-radius:6px}" +
      "blockquote{margin:1em 0;padding-left:12px;border-left:3px solid " + cssColor(p.accent) + "}" +
      "table{max-width:100%;display:block;overflow-x:auto}hr{border:0;border-top:1px solid " + cssColor(p.border) + "}";
    var doc = "<!DOCTYPE html><html><head><meta charset=\"utf-8\">" +
      "<meta http-equiv=\"Content-Security-Policy\" content=\"" + csp + "\">" +
      "<meta name=\"referrer\" content=\"no-referrer\"><base target=\"_blank\">" +
      "<style>" + css + "</style></head><body dir=\"auto\">" + html + "</body></html>";
    var fr = el("iframe", "notes-frame");
    fr.setAttribute("sandbox", "allow-popups allow-popups-to-escape-sandbox");
    fr.setAttribute("referrerpolicy", "no-referrer");
    fr.setAttribute("title", t("notes.title"));
    fr.srcdoc = doc;
    return fr;
  }

  // ---------- 10b. Chapters, transcripts, video, share, statistics ----------
  // Chapters: the feed's podcast:chapters JSON, else "12:34 Title"
  // lines in the notes. In memory per episode (one fetch per session).
  var chapCache = {};        // epId → { list, busy }
  function chaptersOf(id) {
    var c = chapCache[id];
    if (c) return c.list;
    var x = epIndex[id];
    if (!x) return [];
    var e = x.ep;
    var fromNotes = function () { return C.noteChapters(C.plain(e.notes || ""), e.dur); };
    chapCache[id] = { list: fromNotes(), busy: !!e.chapters };
    if (e.chapters && navigator.onLine !== false) {
      NET.fetchOne(e.chapters).then(function (r) {
        var list = C.normChapters(JSON.parse(r.text), r.finalUrl || e.chapters);
        if (list.length) chapCache[id].list = list;
      }).catch(function () {}).then(function () {
        chapCache[id].busy = false;
        paintChapters(true);
      });
    }
    return chapCache[id].list;
  }
  function paintChapters(rebuild) {
    var box = $("fp-ch");
    if (!box || !H) return;
    var st = H.getState(), c = st.cur;
    var list = c ? chaptersOf(c.id) : [];
    var line = $("fp-chap");
    if (!list.length) { box.textContent = ""; box.removeAttribute("data-ep"); if (line) line.textContent = ""; return; }
    if (rebuild || box.getAttribute("data-ep") !== c.id) {
      box.textContent = "";
      box.setAttribute("data-ep", c.id);
      box.appendChild(el("h3", "sec small", t("ch.title")));
      var ol = el("ol", "ch-list");
      list.forEach(function (ch, i) {
        var li = el("li", "ch");
        li.setAttribute("data-i", String(i));
        var b = el("button", "ch-btn");
        b.type = "button";
        b.appendChild(el("span", "ch-at", C.fmtTime(ch.at)));
        b.appendChild(el("span", "ch-t", ch.title));
        b.addEventListener("click", function () { H.seekTo(ch.at); H.resume(); });
        li.appendChild(b);
        if (ch.url) li.appendChild(button(t("ch.link"), "icon-btn sm", function () { openLink(ch.url); }, UI.share));
        ol.appendChild(li);
      });
      box.appendChild(ol);
    }
    var curCh = C.chapterAt(list, st.pos), idx = curCh ? list.indexOf(curCh) : -1;
    if (line) line.textContent = curCh ? curCh.title : "";
    [].forEach.call(box.querySelectorAll("li.ch"), function (li) {
      var on = +li.getAttribute("data-i") === idx;
      if (li.classList.contains("on") !== on) li.classList.toggle("on", on);
    });
    return curCh;
  }
  function jumpChapter(dir) {
    var st = H.getState();
    if (!st.cur) return;
    var list = chaptersOf(st.cur.id);
    if (!list.length) return;
    var curCh = C.chapterAt(list, st.pos), i = curCh ? list.indexOf(curCh) : -1;
    // "Previous" inside a chapter's first 3 s goes to the one before;
    // later, to the start of this one.
    if (dir < 0 && curCh && st.pos - curCh.at > 3) { H.seekTo(curCh.at); return; }
    var j = Math.max(0, Math.min(list.length - 1, i + dir));
    if (dir > 0 && i === list.length - 1) return;
    H.seekTo(list[j].at);
  }

  // Transcripts: fetched on demand, parsed into cues, shown as text
  // only (textContent), never as HTML.
  var trCache = {};          // epId → { cues } | { err }
  function hasTranscript(id) { var x = epIndex[id]; return !!(x && x.ep.transcripts && x.ep.transcripts.length); }
  function loadTranscript(id) {
    if (trCache[id] && trCache[id].cues) return Promise.resolve(trCache[id]);
    var x = epIndex[id];
    var tr = x && C.pickTranscript(x.ep.transcripts, LANG);
    if (!tr) return Promise.resolve({ err: "none" });
    return NET.fetchOne(tr.url).then(function (r) {
      var type = tr.type || (r.type || "").split(";")[0];
      return (trCache[id] = { cues: C.parseTranscript(r.text, type) });
    }).catch(function (e) { return { err: (e && e.code) || "net" }; });
  }
  function transcriptDlg(id) {
    var x = epIndex[id], m = metaOf(id);
    if (!x || !m) return;
    var dlg = makeDialog("pc-tr", "tr-dlg");
    var head = el("div", "notes-head");
    head.appendChild(img(m.img, "art"));
    var ht = el("div", "");
    ht.appendChild(el("div", "dlg-title", t("tr.title")));
    ht.appendChild(el("div", "dim small", x.ep.title));
    head.appendChild(ht);
    head.appendChild(button(t("pl.close"), "icon-btn", function () { dlg.close(); }, UI.x));
    dlg.appendChild(head);
    var bar = el("div", "tr-bar");
    var q = el("input"); q.type = "search"; q.maxLength = 100; q.placeholder = t("tr.find"); q.setAttribute("aria-label", t("tr.find"));
    bar.appendChild(q);
    var cnt = el("span", "dim small tr-cnt");
    bar.appendChild(cnt);
    var pv = button(t("tr.prev"), "icon-btn sm", function () { step(-1); }, UI.up);
    var nx = button(t("tr.next"), "icon-btn sm", function () { step(1); }, UI.dn);
    bar.appendChild(pv); bar.appendChild(nx);
    dlg.appendChild(bar);
    var fw = el("label", "check small");
    var fc = el("input"); fc.type = "checkbox"; fc.checked = true;
    fw.appendChild(fc); fw.appendChild(el("span", "", t("tr.follow")));
    dlg.appendChild(fw);
    var list = el("ol", "cues");
    list.appendChild(el("li", "dim", t("tr.loading")));
    dlg.appendChild(list);
    document.body.appendChild(dlg);
    dlg.showModal();
    var cues = [], hits = [], hi = -1, lastCue = -2;
    function step(dir) {
      if (!hits.length) return;
      hi = (hi + dir + hits.length) % hits.length;
      paintHits();
    }
    function paintHits() {
      var nodes = list.children;
      [].forEach.call(list.querySelectorAll("li.hit"), function (li) { li.classList.remove("hit", "hit-cur"); });
      hits.forEach(function (i) { if (nodes[i]) nodes[i].classList.add("hit"); });
      cnt.textContent = q.value.trim() ? (hits.length ? t("tr.n", { i: hi + 1, n: hits.length }) : t("tr.zero")) : "";
      pv.disabled = nx.disabled = hits.length < 2;
      if (hi >= 0 && nodes[hits[hi]]) {
        nodes[hits[hi]].classList.add("hit-cur");
        fc.checked = false;
        nodes[hits[hi]].scrollIntoView({ block: "center" });
      }
    }
    var qt = null;
    q.addEventListener("input", function () {
      clearTimeout(qt);
      qt = setTimeout(function () { hits = C.searchCues(cues, q.value); hi = hits.length ? 0 : -1; paintHits(); }, 200);
    });
    q.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); step(ev.shiftKey ? -1 : 1); } });
    dlg._paint = function () {
      var st = H.getState();
      if (!cues.length || !st.cur || st.cur.id !== id) return;
      var i = C.cueAt(cues, st.pos);
      if (i === lastCue) return;
      var nodes = list.children;
      if (nodes[lastCue]) nodes[lastCue].classList.remove("on");
      lastCue = i;
      if (nodes[i]) {
        nodes[i].classList.add("on");
        if (fc.checked) nodes[i].scrollIntoView({ block: "center", behavior: "smooth" });
      }
    };
    loadTranscript(id).then(function (r) {
      list.textContent = "";
      if (!r.cues) { list.appendChild(el("li", "dim", t("tr.err"))); return; }
      cues = r.cues;
      if (!cues.length) { list.appendChild(el("li", "dim", t("tr.none"))); return; }
      var frag = document.createDocumentFragment(), lastWho = "";
      cues.forEach(function (c) {
        var li = el("li", "cue");
        if (c.at >= 0) {
          li.appendChild(el("span", "cue-at", C.fmtTime(c.at)));
          li.addEventListener("click", function () {
            var st = H.getState();
            if (st.cur && st.cur.id === id) { H.seekTo(c.at); H.resume(); }
            else H.play(m, c.at);
            fc.checked = true;
          });
          li.tabIndex = 0;
          li.addEventListener("keydown", function (ev) { if (ev.key === "Enter") li.click(); });
        }
        if (c.who && c.who !== lastWho) li.appendChild(el("span", "cue-who", c.who));
        lastWho = c.who || lastWho;
        li.appendChild(el("span", "cue-t", c.text));
        frag.appendChild(li);
      });
      list.appendChild(frag);
      dlg._paint();
    });
  }

  // Video episodes: the shell keeps playing the SOUND (background,
  // lock screen); "Watch" hands the place to a <video> here and back.
  function videoDlg() {
    var st = H.getState(), c = st.cur;
    if (!c) return;
    var wasPlaying = st.playing, startAt = st.pos, rate = st.rate;
    H.pause();
    var dlg = makeDialog("pc-video", "video-dlg");
    var head = el("div", "notes-head");
    var ht = el("div", "");
    ht.appendChild(el("div", "dlg-title", c.title));
    ht.appendChild(el("div", "dim small", c.show));
    head.appendChild(ht);
    head.appendChild(button(t("pl.close"), "icon-btn", function () { dlg.close(); }, UI.x));
    dlg.appendChild(head);
    var v = el("video", "vid");
    v.controls = true;
    v.playsInline = true;
    v.setAttribute("playsinline", "");
    v.preload = "metadata";
    dlg.appendChild(v);
    var msg = el("p", "dim small");
    dlg.appendChild(msg);
    var blob = "", done = false, iv = null;
    var place = function () { if (!done && isFinite(v.currentTime) && v.currentTime > 0) H.seekTo(v.currentTime); };
    v.addEventListener("loadedmetadata", function () { try { v.currentTime = startAt; } catch (e) {} v.playbackRate = rate; });
    v.addEventListener("error", function () { msg.textContent = t("vid.err"); });
    v.addEventListener("play", function () {
      try { var rh = window.parent.__orosRadioHost; if (rh && rh.audio && !rh.audio.paused) rh.audio.pause(); } catch (e) {}
      if (H.getState().playing) H.pause();
    });
    v.addEventListener("pause", place);
    v.addEventListener("ended", function () { done = true; dlg.close(); H.next(); });
    iv = setInterval(function () { if (!v.paused) place(); }, 10000);
    dlg.addEventListener("close", function () {
      clearInterval(iv);
      if (!done) {
        var go = !v.paused;
        place();
        try { v.pause(); } catch (e) {}
        if (go || (wasPlaying && v.currentTime < 1)) H.resume();
      }
      v.removeAttribute("src");
      try { v.load(); } catch (e) {}
      if (blob) URL.revokeObjectURL(blob);
    });
    document.body.appendChild(dlg);
    dlg.showModal();
    ST.getFile(c.id).then(function (f) {
      if (f && f.blob) { blob = URL.createObjectURL(f.blob); v.src = blob; }
      else v.src = c.audio;
      var p = v.play();
      if (p && p.catch) p.catch(function () {});
    });
  }

  // Share: the system share sheet, else the clipboard.
  function shareEp(id, pos) {
    var x = epIndex[id], m = metaOf(id) || (H.getState().cur && H.getState().cur.id === id ? H.getState().cur : null);
    if (!m) return;
    var o = C.shareText(m, x ? x.ep : null, pos || 0);
    var full = o.text + (o.url ? "\n" + o.url : "");
    var copy = function () {
      var ok = function () { showToast(t("toast.copied")); };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(full).then(ok, legacy); return; }
      } catch (e) {}
      legacy();
      function legacy() {
        var ta = el("textarea");
        ta.value = full; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
        (document.querySelector("dialog[open]") || document.body).appendChild(ta);
        ta.select();
        var r = false;
        try { r = document.execCommand("copy"); } catch (e) { r = false; }
        ta.remove();
        showToast(r ? t("toast.copied") : t("toast.shareErr"));
      }
    };
    if (navigator.share) {
      navigator.share({ title: o.title, text: o.text, url: o.url || undefined }).catch(function (e) {
        if (!e || e.name !== "AbortError") copy();
      });
    } else copy();
  }

  // ---------- 10c. Other apps (phase 3) ----------
  // Through the shell's generic deep link __orosOpenAt(app, target):
  // Notes makes a page ({ add }), To-Do asks before adding (Bible
  // BR-TD-ADD), Reader opens its feed discovery ({ add: { url } }).
  // Each app opens and confirms on its own side: nothing is written
  // from here.
  function openAt() {
    try {
      var f = window.parent && window.parent !== window ? window.parent.__orosOpenAt : null;
      return typeof f === "function" ? f : null;
    } catch (e) { return null; }
  }
  function epOf(id) {
    var x = epIndex[id], m = metaOf(id) || (H.getState().cur && H.getState().cur.id === id ? H.getState().cur : null);
    return m ? { m: m, ep: x ? x.ep : null } : null;
  }
  function noteTo(id, pos) {
    var o = epOf(id), go = openAt();
    var n = o && go ? C.noteAt(o.m, o.ep, pos || 0) : null;
    if (n) go("notes", { add: n });
  }
  function todoTo(id) {
    var o = epOf(id), go = openAt();
    var it = o && go ? C.todoItem(o.m, o.ep) : null;
    if (it) go("todo", { addItems: { from: t("app"), items: [it] } });
  }
  // Incoming: a notification ("podcasts:ep:<id>") or another app.
  // An episode not in the cache yet (found by the background check)
  // waits for a refresh of the shows. Nothing while a dialog is open.
  var waitEp = "";
  function openTarget(x) {
    // { find: true }: the single app's "Find a podcast" shortcut.
    if (x && typeof x === "object" && x.find === true) { setTab("find"); return; }
    // AUDIO-1 K4: { settings } from another tab's settings; { q } from
    // Music's search ("Search podcasts for …").
    // AUDIO-1 K5: { show, latest } = a wake-up alarm with the newest episode
    if (x && typeof x === "object" && x.latest === true && typeof x.show === "string") { wakeLatest(x.show); return; }
    if (x && typeof x === "object" && x.settings === true) { if (H && !document.querySelector("dialog[open]")) settingsDlg(); return; }
    if (x && typeof x === "object" && typeof x.q === "string") {
      var qq = x.q.replace(/\s+/g, " ").trim().slice(0, 100);
      setTab("find");
      if (!qq) return;
      if (C.prefOf(D(), "search") !== "none") search(qq);
      else { var qi = $("q"); if (qi) qi.value = qq; }
      return;
    }
    // { openFile: { token } }: a file from the system's "Open with"
    // (shell fileopen.js), taken once: an .orospodcasts bundle goes to
    // the orOS file flow (recFile), anything else to the OPML import.
    if (x && typeof x === "object" && x.openFile) {
      if (!H || document.querySelector("dialog[open]")) return;
      var f = null;
      try {
        var p = window.parent;
        if (typeof x.openFile.token === "string" && p && p !== window && typeof p.__orosTakeFile === "function")
          f = p.__orosTakeFile(x.openFile.token);
      } catch (e) { f = null; }
      if (f && recFile) recFile.openFile(f);
      else if (f) opmlFromFile(f);
      return;
    }
    // { show } / { show, ep }: universal search hit.
    if (x && typeof x === "object" && typeof x.show === "string") { openSearchTarget(x); return; }
    var tg = C.parseTarget(x);
    if (!tg || !H) return;
    if (tg.add) { window.__orosPodcastsAdd(tg.add); return; }
    if (document.querySelector("dialog[open]")) return;
    if (epIndex[tg.ep]) { waitEp = ""; notesDlg(tg.ep); return; }
    waitEp = tg.ep;
    refresh("ep").then(function () {
      if (waitEp === tg.ep && epIndex[tg.ep] && !document.querySelector("dialog[open]")) notesDlg(tg.ep);
      waitEp = "";
    });
  }
  window.__orosOpenAt = openTarget;

  // Listening statistics (counted by the host on this device).
  function fmtSpan(sec) {
    var m = Math.round(sec / 60);
    return m >= 60 ? t("st.h", { h: Math.floor(m / 60), m: m % 60 }) : t("st.m", { m: m });
  }
  function statsDlg() {
    var raw = typeof H.stats === "function" ? H.stats() : { d: {}, s: {} };
    var sm = C.statsSummary(raw, now());
    var dlg = makeDialog("pc-stats", "form-dlg");
    var head = el("div", "notes-head");
    head.appendChild(el("div", "dlg-title", t("st.title")));
    head.appendChild(button(t("pl.close"), "icon-btn", function () { dlg.close(); }, UI.x));
    dlg.appendChild(head);
    if (!sm.all.wall) { dlg.appendChild(el("p", "dim", t("st.empty"))); }
    else {
      var grid = el("div", "st-grid");
      [["st.week", sm.week], ["st.month", sm.month], ["st.all", sm.all]].forEach(function (r) {
        var box = el("div", "st-box");
        box.appendChild(el("div", "dim small", t(r[0])));
        box.appendChild(el("div", "st-big", fmtSpan(r[1].wall)));
        if (r[1].saved >= 60) box.appendChild(el("div", "dim small", t("st.saved", { t: fmtSpan(r[1].saved) })));
        if (r[1].silence >= 60) box.appendChild(el("div", "dim small", t("st.silence", { t: fmtSpan(r[1].silence) })));
        grid.appendChild(box);
      });
      dlg.appendChild(grid);
      if (sm.top.length) {
        dlg.appendChild(el("h3", "sec small", t("st.top")));
        var ul = el("ul", "st-top");
        sm.top.forEach(function (x) {
          var s = C.findShow(D(), x.s);
          var li = el("li", "");
          li.appendChild(img(s && s.img, "art"));
          li.appendChild(el("span", "st-name", s ? s.title : "—"));
          li.appendChild(el("span", "dim small", fmtSpan(x.media)));
          ul.appendChild(li);
        });
        dlg.appendChild(ul);
      }
      var since = sm.since ? fmtDate(new Date(sm.since + "T12:00:00").getTime()) : "";
      if (since) dlg.appendChild(el("p", "dim small", t("st.note", { d: since })));
    }
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  // Charts (Apple, no key): per storefront and genre, like Radio's
  // countries and genres. Cache "oros-podcasts-top" = { v: 2, lists:
  // { "cc:genre": { at, list } } }, 12 h, at most 12 lists (oldest
  // dropped, expired swept on every write).
  var TOP_KEY = "oros-podcasts-top", TOP_TTL = 12 * 3600000, TOP_MAX = 12;
  var charts = {};           // "cc:genre" → { list, busy, failed }
  function chartKey(cc, g) { return cc + ":" + (g || ""); }
  function readCharts() {
    try {
      var o = JSON.parse(localStorage.getItem(TOP_KEY) || "null");
      return o && o.v === 2 && o.lists && typeof o.lists === "object" ? o.lists : {};
    } catch (e) { return {}; }
  }
  function writeChart(key, list) {
    var all = readCharts(), t0 = now();
    all[key] = { at: t0, list: list };
    var keys = Object.keys(all).filter(function (k) { return all[k] && t0 - all[k].at < TOP_TTL; })
      .sort(function (x, y) { return all[y].at - all[x].at; }).slice(0, TOP_MAX);
    var out = {};
    keys.forEach(function (k) { out[k] = all[k]; });
    try { localStorage.setItem(TOP_KEY, JSON.stringify({ v: 2, lists: out })); } catch (e) {}
  }
  function lookupAll(ids, cc) {
    return Promise.all(C.idBatches(ids, 50).map(function (b) {
      return NET.fetchOne(C.appleLookupManyUrl(b, cc)).then(function (r) { return JSON.parse(r.text); }).catch(function () { return { results: [] }; });
    })).then(function (parts) {
      var json = { results: [] };
      parts.forEach(function (j) { if (j && Array.isArray(j.results)) json.results = json.results.concat(j.results); });
      return C.orderByIds(C.parseAppleResults(json), json, ids);
    });
  }
  function fetchChart(cc, g) {
    return NET.fetchOne(C.chartUrl(cc, g, 100)).then(function (r) { return C.parseChart(JSON.parse(r.text)); }).catch(function () { return []; })
      .then(function (ids) {
        if (ids.length) return lookupAll(ids, cc);
        // The old chart answered nothing: the newer list (all genres),
        // or a catalog search kept to the genre.
        if (!g) return NET.fetchOne(C.appleTopUrl(cc, 50)).then(function (r) { return lookupAll(C.parseAppleTop(JSON.parse(r.text)), cc); });
        return NET.fetchOne(C.genreSearchUrl(cc, g, LANG)).then(function (r) { return C.inGenre(C.parseAppleResults(JSON.parse(r.text)), g); });
      });
  }
  // done() runs once the list arrived (or failed), to redraw only its box.
  function loadChart(cc, g, done) {
    var key = chartKey(cc, g), c = charts[key];
    if (c && (c.list.length || c.busy || c.failed)) { if (!c.busy && done) done(); return c; }
    var o = readCharts()[key];
    if (o && now() - o.at < TOP_TTL && Array.isArray(o.list)) {
      var list0 = o.list.filter(function (h) { return h && C.safeUrl(h.url); });
      if (list0.length) { charts[key] = { list: list0, busy: false, failed: false }; if (done) done(); return charts[key]; }
    }
    if (navigator.onLine === false) { charts[key] = { list: [], busy: false, failed: true, off: true }; if (done) done(); return charts[key]; }
    c = charts[key] = { list: [], busy: true, failed: false };
    fetchChart(cc, g).then(function (list) {
      list = (list || []).slice(0, 100);
      charts[key] = { list: list, busy: false, failed: !list.length };
      if (list.length) writeChart(key, list);
    }).catch(function () { charts[key] = { list: [], busy: false, failed: true }; }).then(function () { if (done) done(); });
    return c;
  }
  function countryName(cc) {
    try {
      countryName.dn = countryName.dn || new Intl.DisplayNames([loc()], { type: "region" });
      return countryName.dn.of(cc.toUpperCase()) || cc.toUpperCase();
    } catch (e) { return cc.toUpperCase(); }
  }
  function browseCc() { return C.isCountry(prefs.br.cc) ? prefs.br.cc : C.topCountry(LANG, navigator.language); }

  // Browse like Radio: Popular (per country, genre chips) · Genres ·
  // Countries, and Surprise me.
  function renderBrowse(main) {
    var br = prefs.br, cc = browseCc();
    var seg = el("div", "chips browse-seg");
    [["top", t("br.top")], ["genres", t("br.genres")], ["countries", t("br.countries")], ["tags", t("br.tags")]].forEach(function (x) {
      var on = br.m === x[0];
      var c = button(x[1], "chip" + (on ? " on" : ""), function () { br.m = x[0]; savePrefs(); renderAll(); });
      c.setAttribute("aria-pressed", on ? "true" : "false");
      seg.appendChild(c);
    });
    var sp = button(t("br.surprise"), "txt-btn primary surprise", surprise);
    sp.title = t("br.surpriseHint");
    seg.appendChild(sp);
    main.appendChild(seg);
    if (br.m === "genres") return renderGenres(main);
    if (br.m === "countries") return renderCountries(main);
    if (br.m === "tags") return renderTags(main);
    // Its own box: the list arriving never redraws the search field
    // (a half-typed search stays as it is).
    var box = el("div", "top-box");
    main.appendChild(box);
    var paint = function () {
      if (!box.isConnected) return;
      box.textContent = "";
      var c = charts[chartKey(cc, br.g)] || { list: [] };
      var head = el("div", "br-head");
      var where = button(C.flag(cc) + " " + countryName(cc), "chip", function () { br.m = "countries"; savePrefs(); renderAll(); });
      where.title = t("br.pickCountry");
      var what = button(br.g ? (C.genreOf(br.g).ic + " " + C.genreName(br.g, LANG)) : t("br.allGenres"), "chip", function () { br.m = "genres"; savePrefs(); renderAll(); });
      what.title = t("br.pickGenre");
      head.appendChild(el("h2", "sec", t("br.popularIn")));
      head.appendChild(where);
      head.appendChild(what);
      box.appendChild(head);
      if (c.busy) { box.appendChild(el("p", "dim", t("find.searching"))); return; }
      if (!c.list.length) {
        box.appendChild(el("p", "dim", c.off ? t("toast.offline") : t("br.empty")));
        if (!c.off) box.appendChild(button(t("btn.retry"), "txt-btn", function () { delete charts[chartKey(cc, br.g)]; paint(); loadChart(cc, br.g, paint); }));
        return;
      }
      var chips = C.subChips(c.list, br.g ? C.genreOf(br.g).en : "", 12);
      if (br.chip && chips.indexOf(br.chip) < 0) br.chip = "";
      if (chips.length) {
        var bar = el("div", "chips");
        [""].concat(chips).forEach(function (name) {
          var on = br.chip === name;
          var b = button(name || t("f.all"), "chip" + (on ? " on" : ""), function () { br.chip = name; savePrefs(); paint(); });
          b.setAttribute("aria-pressed", on ? "true" : "false");
          bar.appendChild(b);
        });
        box.appendChild(bar);
      }
      var ul = el("ol", "hits ranked");
      C.withChip(c.list, br.chip).forEach(function (h) { ul.appendChild(hitRow(h)); });
      box.appendChild(ul);
      box.appendChild(el("p", "dim small", t("top.src")));
    };
    loadChart(cc, br.g, paint);
    paint();
  }
  // A–Z / Α–Ω bar: each letter scrolls to the first item of the list
  // whose data-letter is that letter (skip = rows before the index).
  function letterBar(titles, list, show, skip) {
    var letters = C.indexLetters(titles, LANG);
    if (!show || letters.length < 2) return null;
    var nav = el("nav", "idx-bar");
    nav.setAttribute("aria-label", t("idx.label"));
    letters.forEach(function (l) {
      nav.appendChild(button(l, "idx-l", function () {
        var rows = [].slice.call(list.querySelectorAll('[data-letter="' + l + '"]'), 0);
        var row = rows.filter(function (r) { return [].indexOf.call(list.children, r) >= (skip || 0); })[0] || rows[0];
        if (row) { row.scrollIntoView({ block: "start", behavior: "smooth" }); var f = row.querySelector("button"); if (f) f.focus({ preventScroll: true }); }
      }));
    });
    return nav;
  }
  // Shuffle: sid = one show's unplayed episodes in a random order; ""
  // = one random unplayed episode of every followed show. The first
  // plays, the rest go to the front of Up next.
  function shuffle(sid) {
    var plan = C.shufflePlan(D(), cacheView(), sid);
    if (!plan.length) { showToast(t("sh.none")); return; }
    var metas = plan.map(function (e) { return metaOf(e.id); }).filter(Boolean);
    H.remember(metas);
    var rest = plan.slice(1);
    if (rest.length) mutate(function (d, n) { return C.queueFront(d, rest, n); });
    var first = metaOf(plan[0].id);
    if (first) { H.play(first, undefined); rememberQueue(); }
    showToast(rest.length ? t("sh.done", { n: rest.length }) : t("sh.one"));
  }
  function renderGenres(main) {
    var br = prefs.br;
    var grid = el("div", "g-grid");
    var tile = function (id, ic, name) {
      var b = button("", "g-tile" + ((br.g || "") === id ? " on" : ""), function () { br.g = id; br.chip = ""; br.m = "top"; savePrefs(); renderAll(); $("main").scrollTop = 0; });
      b.appendChild(el("span", "g-ic", ic));
      b.appendChild(el("span", "g-name", name));
      grid.appendChild(b);
    };
    tile("", "⭐", t("br.allGenres"));
    C.GENRES.forEach(function (g) { tile(g.id, g.ic, C.genreName(g.id, LANG)); });
    main.appendChild(grid);
  }
  function renderCountries(main) {
    var br = prefs.br, cc = browseCc();
    var lab = el("label", "q-wrap");
    var ic = el("span", "q-ic"); ic.innerHTML = UI.search; lab.appendChild(ic);
    var q = el("input"); q.type = "search"; q.maxLength = 60; q.autocomplete = "off";
    q.placeholder = t("br.findCountry"); q.setAttribute("aria-label", q.placeholder);
    lab.appendChild(q);
    main.appendChild(lab);
    var ul = el("ul", "c-list");
    var cbar = null;
    main.appendChild(ul);
    var order = C.sortCountries(countryName);
    var home = C.topCountry(LANG, navigator.language);
    order = [home].concat(order.filter(function (x) { return x !== home; }));
    var fold = function (v) { return String(v || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); };
    var paint = function () {
      ul.textContent = "";
      var f = fold(q.value.trim());
      order.forEach(function (code) {
        var name = countryName(code);
        if (f && fold(name).indexOf(f) < 0 && code !== f) return;
        var li = el("li");
        li.setAttribute("data-letter", C.letterOf(name));
        var b = button("", "c-row" + (code === cc ? " on" : ""), function () { br.cc = code; br.chip = ""; br.m = "top"; savePrefs(); renderAll(); $("main").scrollTop = 0; });
        b.appendChild(el("span", "c-flag", C.flag(code)));
        b.appendChild(el("span", "c-name", name));
        if (code === cc) b.setAttribute("aria-current", "true");
        li.appendChild(b);
        ul.appendChild(li);
      });
      if (!ul.children.length) ul.appendChild(el("li", "dim", t("find.none")));
    };
    q.addEventListener("input", function () { paint(); if (cbar) cbar.hidden = !!q.value.trim(); });
    paint();
    cbar = letterBar(order.slice(1).map(countryName), ul, true, 1);
    if (cbar) main.insertBefore(cbar, ul);
  }
  // Surprise me: a random show from the list on screen (else this
  // country's chart), opened and its newest episode playing.
  function surprise() {
    var br = prefs.br, cc = browseCc();
    var go = function () {
      var c = charts[chartKey(cc, br.g)];
      var list = c ? C.withChip(c.list, br.m === "top" ? br.chip : "") : [];
      var h = C.pickRandom(list, function (id) { return !!C.findShow(D(), id); });
      if (!h) { showToast(c && c.off ? t("toast.offline") : t("br.empty")); return; }
      openPreview(h, true);
    };
    var c = loadChart(cc, br.g, function () { if (wait) { wait = false; go(); } });
    var wait = !!(c && c.busy);
    if (wait) showToast(t("find.searching")); else go();
  }

  // Preview of a show not followed yet: its feed in memory only (never
  // IndexedDB, never the slice), episodes playable; the host writes no
  // position to the slice for a show that is not followed.
  var previews = {};         // showId → { busy, rec, parsed, err }
  function openPreview(h, autoplay) {
    if (C.findShow(D(), h.id)) { openShow(h.id); if (autoplay) playNewest(h.id); return; }
    view.pv = h;
    renderAll();
    $("main").scrollTop = 0;
    var p = previews[h.id];
    if (p && p.rec) { if (autoplay) playNewest(h.id); return; }
    if (p && p.busy) return;
    previews[h.id] = { busy: true };
    NET.fetchOne(h.url).then(function (r) {
      var parsed = parseText(r.text, r.finalUrl || h.url);
      if (!parsed || !parsed.eps.length) throw { code: "notpod" };
      var eps = parsed.eps.slice(0, 200).map(function (e) { var x = Object.assign({}, e); x.s = h.id; return x; });
      var rec = { id: h.id, at: now(), show: parsed.show, eps: eps };
      indexFeed(rec);
      previews[h.id] = { rec: rec, parsed: parsed };
      if (autoplay && view.pv && view.pv.id === h.id) playNewest(h.id);
    }).catch(function (e) {
      previews[h.id] = { err: (e && e.code) || "err" };
    }).then(function () { if (view.pv && view.pv.id === h.id) renderAll(); });
  }
  function playNewest(sid) {
    var rec = feeds[sid] || (previews[sid] && previews[sid].rec);
    var e = rec && rec.eps.filter(function (x) { return x.kind !== "trailer"; })[0];
    if (e) playEp(e.id);
  }
  function renderPreview(main, h) {
    var p = previews[h.id] || {};
    var rec = p.rec, sh = rec ? rec.show : {};
    var head = el("div", "show-head");
    head.appendChild(button(t("btn.back"), "icon-btn back", function () { view.pv = null; renderAll(); }, UI.left));
    head.appendChild(img(sh.img || h.img, "art big"));
    var info = el("div", "show-info");
    info.appendChild(el("h2", "show-title", sh.title || h.title));
    if (sh.by || h.by) info.appendChild(el("div", "dim", sh.by || h.by));
    var meta = [h.genre, rec ? t("show.n", { n: rec.eps.length }) : ""].filter(Boolean);
    if (meta.length) info.appendChild(el("div", "dim small", meta.join(" · ")));
    var btns = el("div", "row-btns");
    btns.appendChild(button(t("find.subscribe"), "txt-btn primary", function () {
      var ok = subscribe(h, p.parsed || null);
      if (ok === false) return;
      view.pv = null;
      if (p.parsed) afterFeed(h.id, feeds[h.id]);
      openShow(h.id);
    }));
    if (rec) btns.appendChild(button(t("br.playNewest"), "txt-btn", function () { playNewest(h.id); }));
    if (rec && rec.show.link) btns.appendChild(button(t("show.site"), "txt-btn", function () { openLink(rec.show.link); }));
    info.appendChild(btns);
    // Find more like it: the same host/publisher, the same genre.
    var who = h.by || sh.by;
    if (who && C.prefOf(D(), "search") !== "none") {
      var more = el("div", "row-btns");
      more.appendChild(button(t("pv.moreBy", { by: who }), "txt-btn", function () { search(who, "author"); }));
      info.appendChild(more);
    }
    head.appendChild(info);
    main.appendChild(head);
    if (p.busy) { main.appendChild(el("p", "dim", t("find.searching"))); return; }
    if (p.err) { main.appendChild(el("p", "dim", p.err === "notpod" ? t("toast.notPodcast") : p.err === "offline" ? t("toast.offline") : t("toast.noFeed"))); return; }
    if (!rec) return;
    if (rec.show.desc) main.appendChild(el("p", "show-desc", C.plain(rec.show.desc, 600)));
    main.appendChild(el("p", "dim small", t("br.previewNote")));
    var ul = el("ul", "eps");
    rec.eps.slice(0, 30).forEach(function (e) {
      var li = el("li", "ep pv");
      li.setAttribute("data-pv", e.id);
      li.appendChild(button(t("ep.play"), "icon-btn play", function () { playEp(e.id); paintPreviewRows(); }, UI.play));
      var body = el("div", "ep-body");
      body.appendChild(el("div", "ep-meta", [fmtDate(e.pub), e.dur ? C.fmtTime(e.dur) : ""].filter(Boolean).join(" · ")));
      body.appendChild(el("div", "ep-title plain", e.title));
      li.appendChild(body);
      ul.appendChild(li);
    });
    main.appendChild(ul);
  }

  // ---------- 11. Discover: search, add by address, OPML ----------
  // found: the last search. in = the field it searched, fc = the facet
  // chip on ({ k, v } or null). Filters live in prefs.fd (device-local).
  var found = { q: "", in: "all", list: [], busy: false, src: "", fc: null, sp: "" };
  var findOpen = false;
  function clearFound() { found = { q: "", in: "all", list: [], busy: false, src: "", fc: null, sp: "" }; }
  function renderFind(main) {
    var mode = C.prefOf(D(), "search");
    var fd = prefs.fd;
    var form = el("form", "find");
    var lab = el("label", "q-wrap");
    var ic = el("span", "q-ic"); ic.innerHTML = UI.search; lab.appendChild(ic);
    var q = el("input"); q.id = "q"; q.type = "search"; q.maxLength = 100; q.autocomplete = "off";
    q.placeholder = mode === "none" ? t("find.add") : (fd.in === "all" ? t("find.ph") + " / " + t("find.add") : t("in.ph." + fd.in));
    q.setAttribute("aria-label", q.placeholder);
    q.value = found.q;
    lab.appendChild(q);
    form.appendChild(lab);
    if (mode !== "none") {
      var n = C.findCount(fd);
      var fb = button(t("fd.btn"), "icon-btn fd-btn" + (findOpen ? " on" : ""), function () { findOpen = !findOpen; renderAll(); }, UI.filter);
      fb.setAttribute("aria-expanded", findOpen ? "true" : "false");
      fb.setAttribute("aria-controls", "fd-panel");
      if (n) { fb.appendChild(el("span", "fd-n", String(n))); fb.setAttribute("aria-label", t("fd.btn") + " (" + n + ")"); }
      form.appendChild(fb);
    }
    var go = button(t("find.go"), "txt-btn primary");
    go.type = "submit";
    form.appendChild(go);
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var v = q.value.trim();
      if (!v) return;
      var sp = C.spotifyLink(v);
      if (sp) { spotifyFind(sp); return; }
      if (/^(https?|feed|pcast|itpc):\/\//i.test(v) || /^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(v)) addByAddress(v);
      else search(v);
    });
    main.appendChild(form);
    if (mode !== "none") {
      // "Search in" is always in view: it is the filter people change most.
      var seg = el("div", "chips in-seg");
      seg.setAttribute("role", "group");
      seg.setAttribute("aria-label", t("fd.in"));
      C.FIND_IN.forEach(function (k) {
        var on = fd.in === k;
        var c = button(t("in." + k), "chip" + (on ? " on" : ""), function () { setFind({ in: k }); });
        c.setAttribute("aria-pressed", on ? "true" : "false");
        seg.appendChild(c);
      });
      main.appendChild(seg);
      if (findOpen) main.appendChild(findPanel());
    }
    // OPML stays with browsing; results come straight under the search.
    if (!found.q || mode === "none") {
      var row = el("div", "row-btns");
      row.appendChild(button(t("find.opmlIn"), "txt-btn", importOpml));
      row.appendChild(button(t("find.opmlOut"), "txt-btn", exportOpml));
      main.appendChild(row);
    }
    if (mode === "none") main.appendChild(el("p", "dim small", t("find.off")));
    if (!NET.relayAvailable()) main.appendChild(el("p", "dim small", t("s.noRelay")));
    if (found.busy) { main.appendChild(el("p", "dim", t("find.searching"))); return; }
    if (!found.q) {
      if (mode !== "none" && prefs.rs.length) renderRecent(main);
      if (mode === "both" || mode === "apple") { renderBrowse(main); return; }
      main.appendChild(el("p", "dim small", t("br.needApple")));
      return;
    }
    main.appendChild(button(t("br.back"), "txt-btn", function () { clearFound(); renderAll(); }));
    var isSub = function (id) { return !!C.findShow(D(), id); };
    var ff = Object.assign({}, fd, { in: found.in });
    var list = C.refineHits(found.list, ff, { term: found.q, isSub: isSub });
    // From a Spotify link: the same name first, and say whether it is there.
    if (found.sp) {
      if (ff.sort === "rel") list = C.byTitleMatch(list, found.sp);
      var hitSp = list.some(function (h) { return C.sameTitle(h, found.sp); });
      main.appendChild(el("p", "sp-note", t(hitSp ? "sp.found" : "sp.none", { s: found.sp })));
    }
    if (!list.length) {
      main.appendChild(el("p", "dim", t("find.none")));
      if (C.findCount(fd)) main.appendChild(button(t("fd.clear"), "txt-btn", function () { prefs.fd = C.normFind(null); savePrefs(); search(found.q, found.sp ? null : "", found.sp ? { sp: found.sp } : null); }));
      return;
    }
    renderFacets(main, list);
    var shown = C.withFacet(list, found.fc);
    main.appendChild(el("p", "dim small", t("find.count", { n: shown.length }) + (found.src ? " · " + t("find.src", { s: found.src }) : "")));
    var ul = el("ul", "hits");
    shown.forEach(function (h) { ul.appendChild(hitRow(h)); });
    main.appendChild(ul);
  }
  // A filter changed: fields the catalogs search on run the search
  // again; sort and "hide followed" only repaint.
  function setFind(ch) {
    var before = prefs.fd;
    prefs.fd = C.normFind(Object.assign({}, before, ch));
    savePrefs();
    var again = found.q && !found.busy && (prefs.fd.in !== before.in || prefs.fd.g !== before.g || prefs.fd.cc !== before.cc || prefs.fd.ex !== before.ex);
    if (again) search(found.q);
    else renderAll();
  }
  function findPanel() {
    var fd = prefs.fd;
    var box = el("div", "fd-panel");
    box.id = "fd-panel";
    var g = select(t("fd.genre"), [["", t("br.allGenres")]].concat(C.GENRES.map(function (x) { return [x.id, x.ic + " " + C.genreName(x.id, LANG)]; })), fd.g);
    g.sel.addEventListener("change", function () { setFind({ g: g.sel.value }); });
    box.appendChild(g.wrap);
    var auto = C.topCountry(LANG, navigator.language);
    var cs = select(t("fd.country"), [["", t("fd.countryAuto", { c: countryName(auto) })]].concat(C.sortCountries(countryName).map(function (cc) {
      return [cc, C.flag(cc) + " " + countryName(cc)];
    })), fd.cc);
    cs.sel.addEventListener("change", function () { setFind({ cc: cs.sel.value }); });
    box.appendChild(cs.wrap);
    var so = select(t("fd.sort"), C.FIND_SORT.map(function (k) { return [k, t("fs." + k)]; }), fd.sort);
    so.sel.addEventListener("change", function () { setFind({ sort: so.sel.value }); });
    box.appendChild(so.wrap);
    var checks = el("div", "fd-checks");
    [["ex", t("fd.ex")], ["mine", t("fd.mine")]].forEach(function (x) {
      var lab = el("label", "check");
      var cb = el("input"); cb.type = "checkbox"; cb.checked = fd[x[0]] === 1;
      cb.addEventListener("change", function () { var ch = {}; ch[x[0]] = cb.checked ? 1 : 0; setFind(ch); });
      lab.appendChild(cb);
      lab.appendChild(el("span", "", x[1]));
      checks.appendChild(lab);
    });
    box.appendChild(checks);
    var foot = el("div", "fd-foot");
    foot.appendChild(el("p", "dim small", t("fd.note")));
    if (C.findCount(fd)) foot.appendChild(button(t("fd.clear"), "txt-btn", function () {
      var had = found.q;
      prefs.fd = C.normFind(null); savePrefs();
      if (had) search(had); else renderAll();
    }));
    box.appendChild(foot);
    return box;
  }
  // Chips that narrow the rows on screen: catalog, genre, host/publisher.
  function renderFacets(main, list) {
    var fx = C.findFacets(list, 8);
    if (found.fc && (fx[found.fc.k] || []).indexOf(found.fc.v) < 0) found.fc = null;
    var groups = [["src", fx.src], ["genre", fx.genre], ["by", fx.by]].filter(function (x) { return x[1].length; });
    if (!groups.length) return;
    var wrap = el("div", "facets");
    groups.forEach(function (gr) {
      var bar = el("div", "chips facet");
      bar.setAttribute("role", "group");
      bar.setAttribute("aria-label", t("fc." + gr[0]));
      bar.appendChild(el("span", "facet-l", t("fc." + gr[0])));
      gr[1].forEach(function (v) {
        var on = !!(found.fc && found.fc.k === gr[0] && found.fc.v === v);
        var label = gr[0] === "src" ? srcName(v) : v;
        var b = button(label, "chip" + (on ? " on" : ""), function () { found.fc = on ? null : { k: gr[0], v: v }; renderAll(); });
        b.setAttribute("aria-pressed", on ? "true" : "false");
        bar.appendChild(b);
      });
      wrap.appendChild(bar);
    });
    main.appendChild(wrap);
  }
  function srcName(k) { return k === "apple" ? "Apple Podcasts" : k === "fyyd" ? "fyyd" : k === "gpodder" ? "gpodder.net" : k === "podcastindex" ? "Podcast Index" : k; }
  function renderRecent(main) {
    var bar = el("div", "chips recent");
    bar.appendChild(el("span", "facet-l", t("find.recent")));
    prefs.rs.forEach(function (r) {
      var b = button(r.in === "all" ? r.q : t("in." + r.in) + ": " + r.q, "chip", function () { prefs.fd.in = r.in; savePrefs(); search(r.q); });
      bar.appendChild(b);
    });
    bar.appendChild(button(t("find.recentClear"), "txt-btn sm-txt", function () { prefs.rs = []; savePrefs(); renderAll(); }));
    main.appendChild(bar);
  }
  function hitRow(h) {
    var li = el("li", "hit");
    li.appendChild(img(h.img, "art"));
    // The name opens the show (followed) or a preview to try it.
    var b = el("button", "ep-body hit-open");
    b.type = "button";
    b.addEventListener("click", function () { openPreview(h, false); });
    var tl = el("div", "ep-title plain", h.title);
    if (h.ex) { var e = el("span", "ex-badge", "E"); e.title = t("fd.explicit"); e.setAttribute("aria-label", t("fd.explicit")); tl.appendChild(e); }
    b.appendChild(tl);
    var by = [h.by, h.genre, h.count ? t("show.n", { n: h.count }) : "", h.subs ? t("find.subs", { n: h.subs }) : "",
      h.upd ? t("show.updated", { d: fmtDate(h.upd) }) : ""].filter(Boolean).join(" · ");
    if (by) b.appendChild(el("div", "ep-meta", by));
    li.appendChild(b);
    var subd = !!C.findShow(D(), h.id);
    var sb = button(subd ? t("find.subscribed") : t("find.subscribe"), "txt-btn" + (subd ? "" : " primary"), function () {
      if (C.findShow(D(), h.id)) { openShow(h.id); return; }
      subscribe(h, null);
    });
    li.appendChild(sb);
    return li;
  }
  // inField: search in that field this time (a recent search, a tag, a
  // publisher from a preview); else the "Search in" filter.
  // opt.sp = a show name from a Spotify link: searched everywhere this
  // once, without changing "Search in" or the recent searches.
  function search(term, inField, opt) {
    opt = opt || {};
    var mode = C.prefOf(D(), "search");
    if (!opt.sp && inField && C.FIND_IN.indexOf(inField) >= 0 && inField !== prefs.fd.in) prefs.fd = C.normFind(Object.assign({}, prefs.fd, { in: inField }));
    var fd = opt.sp ? C.normFind(Object.assign({}, prefs.fd, { in: "all" })) : prefs.fd;
    found = { q: term, in: fd.in, list: [], busy: true, src: "", fc: null, sp: opt.sp || "" };
    if (mode === "none") { addByAddress(term); return; }
    if (!opt.sp) prefs.rs = C.addRecent(prefs.rs, term, fd.in);
    savePrefs();
    view.pv = null;
    prefs.tab = "find";
    renderAll();
    var cc = LANG === "el" ? "gr" : "";
    var jobs = [], names = [];
    var json = function (u, parse) { return NET.fetchOne(u).then(function (r) { return parse(JSON.parse(r.text)); }).catch(function () { return []; }); };
    var all = mode === "both";
    // Tags: gpodder.net's tag lists first, then Apple's keywords.
    if (fd.in === "tag") { names.push("gpodder.net"); jobs.push(json(C.gpodderTagUrl(term, 60), C.parseGpodderResults)); }
    if (all || mode === "apple") { names.push("Apple Podcasts"); jobs.push(json(C.appleFindUrl(term, fd.in === "tag" ? Object.assign({}, fd, { in: "topic" }) : fd, cc), C.parseAppleResults)); }
    if ((all || mode === "fyyd") && fd.in !== "tag") { names.push("fyyd"); jobs.push(json(C.fyydFindUrl(term, fd), C.parseFyydResults)); }
    if (all && fd.in !== "tag") { names.push("gpodder.net"); jobs.push(json(C.gpodderSearchUrl(term), C.parseGpodderResults)); }
    if (all && piCreds) { names.push("Podcast Index"); jobs.push(piSearch(C.piSearchUrl(term, fd))); }
    Promise.all(jobs).then(function (lists) {
      if (found.q !== term || found.in !== fd.in) return;
      found = { q: term, in: fd.in, list: C.mergeResults(lists).slice(0, 160), busy: false, src: names.join(", "), fc: null, sp: opt.sp || "" };
      if (prefs.tab === "find") renderAll();
    });
  }
  // A Spotify show link: its name from Spotify's public oEmbed (no key),
  // then that name in the open catalogs. Episode links name the episode,
  // not the show, so they ask for the show's link.
  function spotifyFind(link) {
    if (link.kind !== "show") { showToast(t("sp.episode")); return; }
    if (C.prefOf(D(), "search") === "none") { showToast(t("find.off")); return; }
    found = { q: "", in: "all", list: [], busy: true, src: "", fc: null, sp: "" };
    renderAll();
    NET.fetchOne(C.spotifyOembedUrl(link)).then(function (r) {
      var name = C.parseSpotifyOembed(JSON.parse(r.text));
      if (!name) throw { code: "nofeed" };
      search(name, null, { sp: name });
    }).catch(function (e) {
      clearFound(); renderAll();
      showToast(e && e.code === "offline" ? t("toast.offline") : t("sp.fail"));
    });
  }
  // Podcast Index with the person's own key (sealed by gpodder.js in
  // IndexedDB "oros-podcasts-sync", slot "podcastindex"). Straight from
  // the browser: the relay sends no headers. piCreds = { k, s } or null.
  var piCreds = null;
  function piLoad() {
    if (!G) return Promise.resolve(null);
    return G.loadPass("podcastindex").then(function (txt) {
      var o = null;
      try { o = C.normPiKey(JSON.parse(txt || "null")); } catch (e) {}
      piCreds = o;
      return o;
    });
  }
  function sha1Hex(text) {
    return crypto.subtle.digest("SHA-1", new TextEncoder().encode(text)).then(function (b) {
      return [].map.call(new Uint8Array(b), function (x) { return (x < 16 ? "0" : "") + x.toString(16); }).join("");
    });
  }
  function piSearch(url) {
    var c = piCreds;
    if (!c || !url) return Promise.resolve([]);
    var date = String(Math.floor(Date.now() / 1000));
    return sha1Hex(C.piAuthText(c.k, c.s, date)).then(function (auth) {
      return fetch(url, { headers: { "X-Auth-Key": c.k, "X-Auth-Date": date, "Authorization": auth }, credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
    }).then(function (r) {
      if (r.status === 401 || r.status === 403) throw { code: "auth" };
      if (!r.ok) throw { code: "http" };
      return r.json();
    }).then(C.parsePiResults).catch(function (e) { if (e && e.code === "auth") showToast(t("pi.bad")); return []; });
  }
  function piDlg() {
    if (!G) return;
    var dlg = makeDialog("pc-pi", "form-dlg");
    var head = el("div", "notes-head g-head");
    head.appendChild(el("div", "dlg-title", t("pi.title")));
    head.appendChild(button(t("pl.close"), "icon-btn", function () { dlg.close(); }, UI.x));
    dlg.appendChild(head);
    dlg.appendChild(el("p", "dim small", t("pi.intro")));
    dlg.appendChild(button(t("pi.get"), "txt-btn", function () { openLink("https://api.podcastindex.org/signup"); }));
    var form = el("div", "form");
    var field = function (label, type, ac) {
      var w = el("label", "field");
      w.appendChild(el("span", "", label));
      var i = el("input", "inp"); i.type = type; i.autocomplete = ac; i.spellcheck = false; i.maxLength = 128;
      w.appendChild(i);
      form.appendChild(w);
      return i;
    };
    var k = field(t("pi.key"), "text", "off");
    var sc = field(t("pi.secret"), "password", "new-password");
    if (piCreds) { k.placeholder = sc.placeholder = t("g.passKeep"); }
    dlg.appendChild(form);
    dlg.appendChild(el("p", "dim small", t("pi.note")));
    var st = el("p", "small g-status"); st.setAttribute("role", "status");
    st.textContent = piCreds ? t("pi.on") : "";
    dlg.appendChild(st);
    var row = el("div", "row-btns");
    row.appendChild(button(t("pi.save"), "txt-btn primary", function () {
      var o = C.normPiKey({ k: k.value, s: sc.value });
      if (!o) { st.textContent = t("pi.badForm"); return; }
      G.savePass(JSON.stringify(o), "podcastindex").then(function (ok) {
        if (!ok) { st.textContent = t("pi.saveFail"); return; }
        piCreds = o;
        k.value = sc.value = ""; k.placeholder = sc.placeholder = t("g.passKeep");
        st.textContent = t("pi.on");
        offB.hidden = false;
      });
    }));
    var offB = button(t("g.off"), "txt-btn danger", function () {
      G.dropPass("podcastindex");
      piCreds = null;
      dlg.close();
      showToast(t("pi.offDone"));
    });
    offB.hidden = !piCreds;
    row.appendChild(offB);
    dlg.appendChild(row);
    document.body.appendChild(dlg);
    dlg.showModal();
  }
  // Tags from gpodder.net (most used first), loaded once per window.
  var tagsCache = { list: [], busy: false, failed: false };
  function renderTags(main) {
    var box = el("div", "tag-box");
    main.appendChild(box);
    var paint = function () {
      if (!box.isConnected) return;
      box.textContent = "";
      if (tagsCache.busy) { box.appendChild(el("p", "dim", t("find.searching"))); return; }
      if (!tagsCache.list.length) {
        box.appendChild(el("p", "dim", tagsCache.failed ? t("tags.failed") : t("br.empty")));
        box.appendChild(button(t("btn.retry"), "txt-btn", load));
        return;
      }
      var bar = el("div", "chips tags");
      tagsCache.list.forEach(function (x) {
        bar.appendChild(button("#" + x.title, "chip", function () { search(x.tag, "tag"); $("main").scrollTop = 0; }));
      });
      box.appendChild(bar);
      box.appendChild(el("p", "dim small", t("tags.src")));
    };
    var load = function () {
      tagsCache = { list: [], busy: true, failed: false };
      paint();
      NET.fetchOne(C.gpodderTopTagsUrl(60)).then(function (r) {
        var list = C.parseGpodderTags(JSON.parse(r.text));
        tagsCache = { list: list, busy: false, failed: !list.length };
      }).catch(function () { tagsCache = { list: [], busy: false, failed: true }; }).then(paint);
    };
    if (!tagsCache.list.length && !tagsCache.busy) load(); else paint();
  }
  // A feed, a web page (discovery) or an Apple Podcasts link.
  function addByAddress(v) {
    var url = C.safeUrl(/^[a-z]+:\/\//i.test(v) ? v.replace(/^(feed|pcast|itpc):\/\//i, "https://") : "https://" + v);
    if (!url) { showToast(t("toast.badUrl")); return; }
    var aid = C.appleId(url);
    var p = aid ? NET.fetchOne(C.appleLookupUrl(aid)).then(function (r) {
      var list = C.parseAppleResults(JSON.parse(r.text));
      if (!list.length) throw { code: "nofeed" };
      return list[0].url;
    }) : Promise.resolve(url);
    found.busy = true; renderAll();
    p.then(function (u) {
      if (C.findShow(D(), C.showId(u))) { clearFound(); openShow(C.showId(u)); return null; }
      return NET.fetchOne(u).then(function (r) {
        var parsed = parseText(r.text, r.finalUrl || u);
        if (parsed) return finishAdd(u, parsed);
        // Not a feed: look for feeds in the page.
        var cands = [];
        try { cands = (FC.discover(r.text, r.finalUrl || u) || []).concat(FC.platformFeeds ? FC.platformFeeds(u) || [] : []); } catch (e) {}
        cands = cands.map(function (c) { return typeof c === "string" ? { url: c, title: c } : c; }).filter(function (c) { return c && C.safeUrl(c.url); });
        if (!cands.length) throw { code: "nofeed" };
        if (cands.length === 1) return addFeedUrl(cands[0].url);
        found.busy = false; renderAll();
        chooseFeed(cands);
        return null;
      });
    }).catch(function (e) {
      found.busy = false; renderAll();
      var c = e && e.code;
      showToast(c === "nofeed" || c === "gone" ? t("toast.noFeed") : c === "norelay" ? t("toast.needRelay") : c === "offline" ? t("toast.offline") :
        c === "notpod" ? t("toast.notPodcast") : t("toast.err", { c: c || "?" }));
    });
  }
  function addFeedUrl(u) {
    return NET.fetchOne(u).then(function (r) {
      var parsed = parseText(r.text, r.finalUrl || u);
      if (!parsed) throw { code: "nofeed" };
      return finishAdd(u, parsed);
    });
  }
  function finishAdd(u, parsed) {
    // Added: Discover goes back to browsing (the address is no search).
    found = { q: "", list: [], busy: false, src: "" };
    if (!parsed.eps.length) throw { code: "notpod" };
    var sh = parsed.show;
    subscribe({ url: u, title: sh.title || u, by: sh.by, img: sh.img }, parsed);
    var sid = C.showId(u);
    afterFeed(sid, feeds[sid]);
    openShow(sid);
    return null;
  }
  function chooseFeed(cands) {
    var dlg = makeDialog("pc-choose", "menu-dlg");
    dlg.appendChild(el("div", "dlg-title", t("find.choose")));
    var col = el("div", "menu-col");
    cands.slice(0, 12).forEach(function (c) {
      col.appendChild(button(c.title || c.url, "", function () {
        dlg.close();
        addFeedUrl(c.url).catch(function (e) { showToast(e && e.code === "notpod" ? t("toast.notPodcast") : t("toast.noFeed")); });
      }));
    });
    col.appendChild(button(t("set.cancel"), "", function () { dlg.close(); }));
    dlg.appendChild(col);
    document.body.appendChild(dlg);
    dlg.showModal();
  }
  function dialogHost() {
    if (window.orosDialog) return window.orosDialog;
    try { return window.parent.orosDialog || null; } catch (e) { return null; }
  }
  function localPickFile(accept) {
    return new Promise(function (resolve) {
      var inp = document.createElement("input");
      inp.type = "file";
      if (accept) inp.accept = accept;
      inp.style.display = "none";
      inp.addEventListener("change", function () { var f = inp.files && inp.files[0] ? inp.files[0] : null; inp.remove(); resolve(f); });
      inp.addEventListener("cancel", function () { inp.remove(); resolve(null); });
      document.body.appendChild(inp);
      inp.click();
    });
  }
  function importOpml() {
    var dlg = dialogHost(), acc = ".opml,.xml,text/xml,text/x-opml,application/xml";
    Promise.resolve(dlg && typeof dlg.openFile === "function" ? dlg.openFile(acc) : localPickFile(acc)).then(opmlFromFile);
  }
  // Also the way in for a file from the system's "Open with" (shell fileopen.js).
  function opmlFromFile(file) {
    Promise.resolve(file).then(function (file) {
      if (!file) return;
      if (file.size > 4 * 1024 * 1024) { showToast(t("toast.big")); return; }
      file.text().then(function (txt) {
        var list = [];
        try { list = FC.parseOpml(txt) || []; } catch (e) { list = []; }
        var outlines = (list.feeds || list).filter(function (f) { return f && C.safeUrl(f.url || f.xmlUrl); });
        var n = 0;
        outlines.forEach(function (f) {
          var u = C.safeUrl(f.url || f.xmlUrl);
          if (C.findShow(D(), C.showId(u)) || D().shows.length >= C.LIM.shows) return;
          if (mutate(function (d, nn) { return C.subscribe(d, { url: u, title: C.clean(f.title || f.text || u, 200) }, nn); })) n++;
        });
        showToast(n ? t("toast.opmlIn", { n: n }) : t("toast.opmlNone"));
        renderAll();
        if (n) refresh(false);
      });
    });
  }
  function exportOpml() {
    var shows = D().shows;
    var text = "";
    try { text = PK ? PK.opml(shows, "orOS Podcasts", now()) : ""; } catch (e) { text = ""; }
    if (!text) return;
    var name = "oros-podcasts-" + new Date().toISOString().slice(0, 10) + ".opml";
    var done = function () { showToast(t("toast.opmlOut", { n: shows.length })); };
    var dlg = dialogHost();
    if (dlg && typeof dlg.saveFile === "function") {
      dlg.saveFile({ text: text, filename: name, mime: "text/x-opml",
        types: [{ description: "OPML", accept: { "text/x-opml": [".opml"] } }] }).then(function (r) { if (r && r.ok) done(); });
      return;
    }
    var url = URL.createObjectURL(new Blob([text], { type: "text/x-opml" })), a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    done();
  }

  // .orospodcasts (OBF-4e): every subscription, its settings, floor
  // and episode progress as one orOS file (../recordpkg.js +
  // package.js). Opening ADDS what this device lacks, with its ids; a
  // show already here (or unsubscribed here) keeps its local values
  // unless "Update with newer versions" is ticked. The result goes
  // through the host's mutate (canonical + sync); Undo unsubscribes
  // the added shows and drops the added progress rows. A file that is
  // not a bundle (an .opml from "Open with") goes to the OPML import.
  // Never in the file: the gpodder login, downloads, the feed cache.
  var RP = window.OrosRecordPkg || null, PK = window.OrosPodcastsPackage || null;
  var recFile = RP && PK && window.OrosBundle ? RP.ui(PK.DESC, {
    lang: function () { return LANG; },
    get: function () { return PK.nest(D(), true); },
    title: function () { return "Podcasts"; },
    set: function (next) {
      var x = PK.fold(next);
      mutate(function (d) {
        var o = JSON.parse(JSON.stringify(d)), had = {};
        o.shows.forEach(function (sh) { had[sh.id] = 1; });
        // the subscription limit: added shows past it stay out
        var room = C.LIM.shows - o.shows.length;
        o.shows = x.shows.filter(function (sh) { return had[sh.id] || room-- > 0; });
        o.eps = x.eps;
        o.floors = x.floors;
        return o;
      });
      renderAll();
      refresh(false);
    },
    deleteIds: function (ids) {
      var now0 = now(), cur = D(), shows = {}, eps = {};
      ids.forEach(function (id) {
        var k = PK.kindOf(id, cur);
        if (k === "show") shows[id] = 1; else if (k === "ep") eps[id] = 1;
      });
      mutate(function (d, n) {
        Object.keys(shows).forEach(function (id) { d = C.unsubscribe(d, id, n || now0); });
        var o = JSON.parse(JSON.stringify(d));
        o.eps = o.eps.filter(function (e) { return !eps[e.id]; });   // a progress row has no tombstone
        return o;
      });
      Object.keys(shows).forEach(function (id) { delete feeds[id]; ST.delFeed(id); });
      renderAll();
      showToast(RP.str(LANG, "undone"));
    },
    toast: function (text, undo) {
      if (undo) undoToast(text, undo);
      else showToast(text);
    },
    notBundle: function (f) { opmlFromFile(f); return true; }
  }) : null;
  // A toast with an Undo button: the shell's transient, else the local one.
  function undoToast(text, fn) {
    var used = false, go = function () { if (!used) { used = true; fn(); } };
    try {
      var n = (window.parent && window.parent !== window && window.parent.orosNotifs) || null;
      if (n && typeof n.transient === "function" &&
          n.transient({ ns: "podcasts", title: String(text), body: "", action: { label: t("toast.undo"), fn: go } })) return;
    } catch (e) {}
    localToast(text);
    var box = $("toast");
    if (!box) return;
    var b = button(t("toast.undo"), "txt-btn", function () { box.classList.remove("show"); go(); });
    b.style.marginLeft = "10px";
    box.appendChild(b);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.classList.remove("show"); }, 8000);
  }

  // ---------- 12. Settings ----------
  function settingsDlg() {
    var d = D();
    var dlg = makeDialog("pc-set", "form-dlg");
    dlg.appendChild(el("div", "dlg-title", t("s.title")));
    if (window.OrosAudioTabs) dlg.appendChild(window.OrosAudioTabs.settingsNav());   // AUDIO-1 K4
    var form = el("div", "form");
    var spd = select(t("set.speed"), C.SPEEDS.map(function (v) { return [v, v + "×"]; }), C.prefOf(d, "spd"));
    var secs = [5, 10, 15, 20, 30, 45, 60, 90, 120];
    var back = select(t("s.back"), secs.map(function (v) { return [v, t("set.sec", { n: v })]; }), C.prefOf(d, "back"));
    var fwd = select(t("s.fwd"), secs.map(function (v) { return [v, t("set.sec", { n: v })]; }), C.prefOf(d, "fwd"));
    var srch = select(t("s.search"), ["both", "apple", "fyyd", "none"].map(function (v) { return [v, t("s.search." + v)]; }), C.prefOf(d, "search"));
    [spd, back, fwd, srch].forEach(function (x) { form.appendChild(x.wrap); });
    form.appendChild(el("p", "dim small", t("s.searchNote")));
    var chk = function (label, val) {
      var w = el("label", "check");
      var c = el("input"); c.type = "checkbox"; c.checked = !!val;
      w.appendChild(c); w.appendChild(el("span", "", label));
      form.appendChild(w);
      return c;
    };
    var an = chk(t("s.autoNext"), C.prefOf(d, "autoNext"));
    var dp = chk(t("s.delPlayed"), C.prefOf(d, "delPlayed"));
    var sil = chk(t("s.sil"), C.prefOf(d, "sil"));
    var vb = chk(t("s.vb"), C.prefOf(d, "vb"));
    form.appendChild(el("p", "dim small", t("fx.note")));
    // AUDIO-1 K5: Music's equalizer plays on episodes too.
    form.appendChild(el("p", "dim small", t("s.eqNote")));
    if (window.OrosAudioTabs) form.appendChild(button(t("s.eq"), "txt-btn", function () { dlg.close(); window.OrosAudioTabs.go("music", { sound: true }); }));
    form.appendChild(el("p", "dim small", NET.relayAvailable() ? t("s.relay") : t("s.noRelay")));
    if (G) form.appendChild(button(t("g.open"), "txt-btn", function () { dlg.close(); gpodderDlg(); }));
    if (G) form.appendChild(button(t(piCreds ? "pi.openOn" : "pi.open"), "txt-btn", function () { dlg.close(); piDlg(); }));
    if (recFile) {
      // .orospodcasts: the orOS file of every subscription and its progress
      var frow = el("div", "row-btns");
      [["file.save", "save"], ["file.open", "open"], ["file.folder", "openFolder"]].forEach(function (b) {
        var bt = button(t(b[0]), "txt-btn", function () { dlg.close(); recFile[b[1]](); });
        bt.id = "pc-o" + b[1].toLowerCase();
        frow.appendChild(bt);
      });
      form.appendChild(frow);
      form.appendChild(el("p", "dim small", t("file.hint")));
    }
    dlg.appendChild(form);
    var row = el("div", "dlg-btns");
    row.appendChild(button(t("set.cancel"), "txt-btn", function () { dlg.close(); }));
    row.appendChild(button(t("set.save"), "txt-btn primary", function () {
      var vals = { spd: +spd.sel.value, back: +back.sel.value, fwd: +fwd.sel.value, search: srch.sel.value, autoNext: an.checked ? 1 : 0, delPlayed: dp.checked ? 1 : 0,
        sil: sil.checked ? 1 : 0, vb: vb.checked ? 1 : 0 };
      mutate(function (dd, n) { Object.keys(vals).forEach(function (k) { dd = C.setPref(dd, k, vals[k], n); }); return dd; });
      dlg.close();
      sweepPlayed();
      renderAll();
    }));
    dlg.appendChild(row);
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  // ---------- 12b. gpodder sync (wave 42, podcasts/gpodder.js) ----------
  // Device-local config "oros-podcasts-gpodder" (gpodder.js header);
  // the password is sealed in IndexedDB. Runs while this window is
  // open: at boot and every hour (after the last good sync), or "Sync now".
  var GKEY = "oros-podcasts-gpodder", G_EVERY = 3600000;
  var gState = { busy: false, msg: "" };
  function gRaw() { try { return JSON.parse(localStorage.getItem(GKEY) || "null"); } catch (e) { return null; } }
  function gCfg() { return G.normConfig(gRaw()); }
  function gOn() { return !!(G && gRaw() && G.ready(gCfg())); }
  function gSave(c) { try { localStorage.setItem(GKEY, JSON.stringify(c)); } catch (e) {} }
  function gErrText(e) {
    var code = (e && e.code) || "bad";
    return t("g.err." + code, { s: (e && e.status) || "" });
  }
  // What the slice row is about, for an outgoing action.
  function gInfo(id) {
    var x = epIndex[id];
    if (!x) return null;
    var s = C.findShow(D(), x.sid);
    return s ? { feed: s.url, audio: x.ep.audio, guid: x.ep.guid || "", dur: x.ep.dur || 0 } : null;
  }
  // The local episode an incoming action is about (subscribed shows only).
  function gFind(a) {
    var sid = C.showId(a.podcast);
    if (!C.findShow(D(), sid)) return null;
    var e = G.matchEpisode(sid, a, feeds[sid] ? feeds[sid].eps : []);
    return e ? { id: e.id, s: sid, pd: e.pub || 0, dur: e.dur || 0 } : null;
  }
  function gApply(actions) {
    var n = 0;
    mutate(function (d, nn) { var r = G.applyActions(d, actions, gFind, nn); n = r.n; return r.data; });
    return n;
  }
  function gAuto() {
    if (!gOn() || gState.busy || navigator.onLine === false || document.visibilityState !== "visible") return;
    var c = gCfg();
    if (c.err === "auth" || c.err === "cors" || c.err === "notfound") return;     // waits for the user
    if (now() - c.last < G_EVERY && now() - (gState.tried || 0) < G_EVERY) return;
    gSync(false);
  }
  function gSync(loud) {
    if (!G || gState.busy) return Promise.resolve(false);
    var cfg = gCfg(), start = now(), res = { a: 0, r: 0, e: 0, u: 0 };
    gState.busy = true; gState.tried = start; gState.msg = t("g.busy"); gPaint();
    var U = G.urls(cfg), pass = "";
    var fail = function (e) {
      var c2 = gCfg(); c2.err = (e && e.code) || "bad"; gSave(c2);
      gState.busy = false; gState.msg = gErrText(e); gPaint();
      if (loud) showToast(gState.msg);
      return false;
    };
    return G.loadPass().then(function (p) {
      pass = p;
      if (!G.ready(cfg) || !pass) throw new G.SyncError("cfg");
      // gpodder.net wants the device to exist before its subscriptions.
      if (!U.device) return null;
      return G.request(cfg, pass, "POST", U.device, { caption: "orOS", type: "desktop" }).catch(function (e) {
        if (e && (e.code === "cors" || e.code === "auth" || e.code === "offline")) throw e;
      });
    }).then(function () {
      return G.request(cfg, pass, "GET", U.subsGet(cfg.subsTs));
    }).then(function (j) {
      var remote = G.parseSubs(j);
      if (!remote) throw new G.SyncError("bad");
      var plan = G.subsPlan(D().shows, cfg.subsTs ? cfg.known : [], remote);
      plan.sub.forEach(function (u) {
        if (D().shows.length >= C.LIM.shows) return;
        if (mutate(function (d, n) { return C.subscribe(d, { url: u, title: u }, n); })) res.a++;
      });
      plan.unsub.forEach(function (id) {
        if (mutate(function (d, n) { return C.unsubscribe(d, id, n); })) {
          res.r++;
          Object.keys(files).forEach(function (fid) { if (files[fid].s === id) deleteFile(fid); });
        }
      });
      cfg.known = plan.known;
      cfg.subsTs = remote.ts || cfg.subsTs;
      if (!plan.upAdd.length && !plan.upRemove.length) return null;
      res.u += plan.upAdd.length + plan.upRemove.length;
      return G.request(cfg, pass, "POST", U.subsPost, { add: plan.upAdd, remove: plan.upRemove }).then(function (r) {
        if (r && +r.timestamp > 0) cfg.subsTs = Math.max(cfg.subsTs, Math.floor(+r.timestamp));
      });
    }).then(function () {
      return G.request(cfg, pass, "GET", U.actGet(cfg.actTs));
    }).then(function (j) {
      var remote = G.parseActions(j);
      if (!remote) throw new G.SyncError("bad");
      // What changed here since the last sync, before the remote side is
      // applied; an episode the other side touched later is not sent.
      var newer = {};
      G.newestActions(remote.actions).forEach(function (a) {
        var e = gFind(a);
        if (!e) return;
        var row = null;
        D().eps.forEach(function (r) { if (r.id === e.id) row = r; });
        if (!row || a.t > row.m) newer[e.id] = 1;
      });
      var up = G.actionsUp(D(), gInfo, cfg.mark, cfg.kind === "gpodder" ? cfg.device : "", newer);
      res.e = gApply(remote.actions);
      cfg.actTs = remote.ts || cfg.actTs;
      res.u += up.length;
      return G.chunks(up).reduce(function (p, part) {
        return p.then(function () {
          return G.request(cfg, pass, "POST", U.actPost, part).then(function (r) {
            if (r && +r.timestamp > 0) cfg.actTs = Math.max(cfg.actTs, Math.floor(+r.timestamp));
          });
        });
      }, Promise.resolve());
    }).then(function () {
      cfg.mark = start; cfg.last = now(); cfg.err = "";
      gSave(cfg);
      gState.busy = false;
      gState.msg = t("g.res", res);
      gPaint();
      if (loud) showToast(gState.msg);
      if (res.a) refresh(false);
      return true;
    }).catch(fail);
  }
  function gPaint() {
    var box = $("g-status");
    if (!box) return;
    var c = gCfg();
    box.textContent = gState.msg || (gOn() ? (c.last ? t("g.last", { d: fmtDate(c.last) + " " + new Date(c.last).toLocaleTimeString(loc(), { hour: "2-digit", minute: "2-digit" }) }) : t("g.never")) : "");
    [].forEach.call(document.querySelectorAll("#pc-gp .g-act"), function (b) { b.disabled = gState.busy; });
  }
  function gpodderDlg() {
    if (!G) return;
    var raw = gRaw(), c = gCfg(), on = gOn();
    if (!gState.busy) gState.msg = "";
    var dlg = makeDialog("pc-gp", "form-dlg");
    var head = el("div", "notes-head g-head");
    head.appendChild(el("div", "dlg-title", t("g.title")));
    head.appendChild(button(t("pl.close"), "icon-btn", function () { dlg.close(); }, UI.x));
    dlg.appendChild(head);
    dlg.appendChild(el("p", "dim small", t("g.intro")));
    var form = el("div", "form");
    var kind = select(t("g.kind"), [["gpodder", t("g.kind.gpodder")], ["nextcloud", t("g.kind.nextcloud")]], c.kind);
    var field = function (label, type, val, ac) {
      var w = el("label", "field");
      w.appendChild(el("span", "", label));
      var i = el("input", "inp"); i.type = type; i.value = val || ""; i.autocomplete = ac || "off"; i.spellcheck = false;
      i.maxLength = 300;
      w.appendChild(i);
      form.appendChild(w);
      return i;
    };
    form.appendChild(kind.wrap);
    var srv = field(t("g.server"), "url", raw ? c.server : "https://gpodder.net", "url");
    var usr = field(t("g.user"), "text", c.user, "username");
    var pw = field(t("g.pass"), "password", "", "current-password");
    if (on) pw.placeholder = t("g.passKeep");
    form.appendChild(el("p", "dim small", t("g.passNote")));
    var dev = field(t("g.device"), "text", raw ? c.device : "oros-" + Math.random().toString(36).slice(2, 7), "off");
    var devWrap = dev.parentNode;
    var syncKind = function () {
      devWrap.hidden = kind.sel.value !== "gpodder";
      if (kind.sel.value === "gpodder" && !srv.value.trim()) srv.value = "https://gpodder.net";
      if (kind.sel.value === "nextcloud" && /gpodder\.net/.test(srv.value)) srv.value = "";
    };
    kind.sel.addEventListener("change", syncKind);
    syncKind();
    dlg.appendChild(form);
    var st = el("p", "small g-status"); st.id = "g-status"; st.setAttribute("role", "status");
    dlg.appendChild(st);
    var row = el("div", "row-btns");
    row.appendChild(button(t("g.save"), "txt-btn primary g-act", function () {
      var next = G.normConfig({ kind: kind.sel.value, server: srv.value, user: usr.value, device: dev.value });
      if (!next.server || !next.user || (!pw.value && !on)) { gState.msg = t("g.err.cfg"); gPaint(); return; }
      // A different account or server starts over (a full first sync).
      if (!on || next.server !== c.server || next.user !== c.user || next.kind !== c.kind || next.device !== c.device) {
        next.subsTs = 0; next.actTs = 0; next.mark = 0; next.known = []; next.last = 0;
      } else { next.subsTs = c.subsTs; next.actTs = c.actTs; next.mark = c.mark; next.known = c.known; next.last = c.last; }
      gSave(next);
      (pw.value ? G.savePass(pw.value) : Promise.resolve(true)).then(function () {
        pw.value = ""; pw.placeholder = t("g.passKeep"); on = true; c = next;
        syncB.hidden = offB.hidden = false;
        gSync(false);
      });
    }));
    var syncB = button(t("g.sync"), "txt-btn g-act", function () { gSync(false); });
    var offB = button(t("g.off"), "txt-btn danger g-act", function () {
      try { localStorage.removeItem(GKEY); } catch (e) {}
      G.dropPass();
      gState.msg = "";
      dlg.close();
      showToast(t("g.offDone"));
    });
    syncB.hidden = offB.hidden = !on;
    row.appendChild(syncB);
    row.appendChild(offB);
    dlg.appendChild(row);
    dlg.appendChild(el("p", "dim small", t("g.auto")));
    dlg.appendChild(el("h3", "sec small", t("g.files")));
    dlg.appendChild(el("p", "dim small", t("g.filesNote")));
    var row2 = el("div", "row-btns");
    row2.appendChild(button(t("g.exp"), "txt-btn", gExport));
    row2.appendChild(button(t("g.imp"), "txt-btn", gImport));
    dlg.appendChild(row2);
    document.body.appendChild(dlg);
    dlg.showModal();
    gPaint();
  }
  // Every progress row as gpodder episode actions (a file other apps and
  // gpodder servers understand).
  function gExport() {
    var list = G.actionsUp(D(), gInfo, 0, "", null);
    var text = JSON.stringify({ actions: list }, null, 1);
    var name = "oros-podcasts-progress-" + new Date().toISOString().slice(0, 10) + ".json";
    var done = function () { showToast(t("g.expDone", { n: list.length })); };
    var dlg = dialogHost();
    if (dlg && typeof dlg.saveFile === "function") {
      dlg.saveFile({ text: text, filename: name, mime: "application/json",
        types: [{ description: "JSON", accept: { "application/json": [".json"] } }] }).then(function (r) { if (r && r.ok) done(); });
      return;
    }
    var url = URL.createObjectURL(new Blob([text], { type: "application/json" })), a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    done();
  }
  function gImport() {
    var dlg = dialogHost(), acc = ".json,application/json";
    Promise.resolve(dlg && typeof dlg.openFile === "function" ? dlg.openFile(acc) : localPickFile(acc)).then(function (file) {
      if (!file) return;
      if (file.size > 16 * 1024 * 1024) { showToast(t("toast.big")); return; }
      file.text().then(function (txt) {
        var j = null;
        try { j = JSON.parse(txt); } catch (e) { j = null; }
        var r = j ? G.parseActions(j) : null;
        var n = r ? gApply(r.actions) : 0;
        showToast(n ? t("g.impDone", { n: n }) : t("g.impNone"));
      });
    });
  }

  // ---------- 13. Toasts, dialogs, keyboard ----------
  function makeDialog(id, cls) {
    var stale = document.getElementById(id);
    if (stale) stale.remove();
    var dlg = document.createElement("dialog");
    dlg.id = id;
    dlg.className = "pc-dlg" + (cls ? " " + cls : "");
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener("close", function () { parkToast(); setTimeout(function () { dlg.remove(); }, 0); });
    return dlg;
  }
  function confirmDlg(text, okLabel, fn) {
    var dlg = makeDialog("pc-confirm", "menu-dlg");
    dlg.appendChild(el("p", "confirm-text", text));
    var row = el("div", "dlg-btns");
    row.appendChild(button(t("set.cancel"), "txt-btn", function () { dlg.close(); }));
    row.appendChild(button(okLabel, "txt-btn danger", function () { dlg.close(); fn(); }));
    dlg.appendChild(row);
    document.body.appendChild(dlg);
    dlg.showModal();
  }
  function showToast(text) {
    try {
      var n = (window.parent && window.parent !== window && window.parent.orosNotifs) || null;
      if (n && typeof n.transient === "function" && n.transient({ ns: "podcasts", title: String(text) })) return;
    } catch (e) {}
    localToast(text);
  }
  var toastTimer = null;
  function localToast(text) {
    var box = $("toast");
    if (!box) return;
    var d = document.querySelector("dialog[open]");
    if (d && box.parentNode !== d) d.appendChild(box);
    box.textContent = text;
    box.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.classList.remove("show"); }, 4000);
  }
  function parkToast() {
    var box = $("toast");
    if (box && box.parentNode !== document.body) document.body.appendChild(box);
  }
  function wireKeyboard() {
    // Contract Β: forward Ctrl+Alt+Shift shortcuts to the shell (capture)
    document.addEventListener("keydown", function (e) {
      if (!(e.ctrlKey || e.metaKey) || !e.altKey || !e.shiftKey) return;
      var p = null;
      try { p = window.parent; } catch (err) { return; }
      if (!(p && p !== window && p.orosShortcuts && typeof p.orosShortcuts.handle === "function")) return;
      if (p.orosShortcuts.handle(e)) e.stopPropagation();
    }, true);
    // Space play/pause, ←/→ skip, [ ] speed, N next (not while typing)
    document.addEventListener("keydown", function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey || !H) return;
      var tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (tag === "BUTTON" && (e.key === " " || e.key === "Enter")) return;
      var st = H.getState();
      if (!st.cur) return;
      if (e.key === " ") { e.preventDefault(); H.toggle(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); H.back(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); H.fwd(); }
      else if (e.key === "[" || e.key === "]") {
        var i = C.SPEEDS.indexOf(Math.round(st.rate * 100) / 100);
        if (i < 0) i = C.SPEEDS.indexOf(1);
        i = Math.max(0, Math.min(C.SPEEDS.length - 1, i + (e.key === "]" ? 1 : -1)));
        H.setSpeed(C.SPEEDS[i]);
      } else if (e.key === "n" || e.key === "N") { if (!e.repeat) H.next(); }
    });
  }

  // ---------- 14. Palette ----------
  var PAL_VARS = ["--bg", "--bg-desktop", "--bar-bg", "--text", "--text-dim", "--accent", "--accent-hover", "--accent-soft", "--accent-ink",
    "--panel-bg", "--border", "--shadow", "--danger"];
  function inheritPalette() {
    try {
      var pRoot = window.parent.document.documentElement;
      document.documentElement.setAttribute("data-theme", pRoot.getAttribute("data-theme") || "dark");
      var cs = window.parent.getComputedStyle(pRoot);
      PAL_VARS.forEach(function (v) {
        var val = cs.getPropertyValue(v).trim();
        if (val) document.documentElement.style.setProperty(v, val);
      });
    } catch (e) { /* standalone */ }
  }
  function watchPalette() {
    try {
      new MutationObserver(inheritPalette).observe(window.parent.document.documentElement,
        { attributes: true, attributeFilter: ["data-skin", "data-theme"] });
    } catch (e) { /* standalone */ }
  }

  // ---------- 15. Wiring & boot ----------
  function applyI18n() {
    document.title = t("app") + " · orOS";
    document.documentElement.lang = LANG;
    $("app-name").textContent = t("app");
    [].forEach.call(document.querySelectorAll("[data-i18n]"), function (n) { n.textContent = t(n.getAttribute("data-i18n")); });
    var ib = function (id, icon, label) { var b = $(id); b.innerHTML = icon; b.setAttribute("aria-label", label); b.title = label; };
    ib("refresh-btn", UI.refresh, t("btn.refresh"));
    ib("add-btn", UI.plus, t("btn.add"));
    ib("more-btn", UI.gear, t("s.title"));
    ib("pl-back", UI.back, t("pl.back", { n: 15 }));
    ib("pl-fwd", UI.fwd, t("pl.fwd", { n: 30 }));
    $("pl-open").setAttribute("aria-label", t("pl.open"));
  }
  function wire() {
    [].forEach.call(document.querySelectorAll("#tabs [data-tab]"), function (b) {
      b.addEventListener("click", function () { setTab(b.getAttribute("data-tab")); });
    });
    $("refresh-btn").addEventListener("click", function () { refresh(true); });
    $("add-btn").addEventListener("click", function () { setTab("find"); var q = $("q"); if (q) q.focus(); });
    $("more-btn").addEventListener("click", settingsDlg);
    $("pl-play").addEventListener("click", function () { H.toggle(); });
    $("pl-back").addEventListener("click", function () { H.back(); });
    $("pl-fwd").addEventListener("click", function () { H.fwd(); });
    $("pl-open").addEventListener("click", fullPlayer);
    wireKeyboard();
  }
  var paintTimer = null;
  function onHost(ev, arg) {
    if (ev === "time") {
      // Cheap: the player bar, the full player and the playing row.
      if (paintTimer) return;
      paintTimer = setTimeout(function () {
        paintTimer = null;
        paintPlayer();
        var c = H.getState().cur;
        if (c) tickEp(c.id);
        var tr = $("pc-tr");
        if (tr && tr.open && tr._paint) tr._paint();
      }, 250);
      return;
    }
    if (ev === "ended" && arg && C.prefOf(D(), "delPlayed") && files[arg.id]) deleteFile(arg.id);
    if (ev === "data" || ev === "load" || ev === "stop" || ev === "ended") { renderKeepScroll(); return; }
    paintPlayer();
    var c2 = H.getState().cur;
    if (c2) paintEp(c2.id);
    if (view.pv) paintPreviewRows();
  }
  function renderKeepScroll() {
    var m = $("main"), y = m.scrollTop;
    if (document.querySelector("dialog[open]:not(#pc-full)")) { paintTabs(); paintPlayer(); return; }
    renderAll();
    m.scrollTop = y;
  }
  // Shell bridge: "add this feed" from another app (Reader, Bookmarks).
  window.__orosPodcastsAdd = function (url) {
    if (typeof url !== "string" || !C.safeUrl(url)) return;
    prefs.tab = "find"; view.show = "";
    found = { q: url, list: [], busy: false, src: "" };
    renderAll();
    addByAddress(url);
  };
  function takePending() {
    try {
      var p = window.parent && window.parent.__orosPodcastsTakePending;
      var u = typeof p === "function" ? p() : null;
      if (u) window.__orosPodcastsAdd(u);
    } catch (e) {}
  }

  // Universal search deep link (shell __orosOpenAt / __orosTakeTarget):
  // target { show } or { show, ep }. Opens the show's page and, for
  // an episode, its notes. Unknown ids, the app not attached yet, or
  // a dialog open → no-op.
  function wakeLatest(sid) {
    if (!H || !C.findShow(D(), sid)) return;
    var go = function () {
      var rec = feeds[sid], best = null;
      ((rec && rec.eps) || []).forEach(function (e) { if (e && (!best || (e.pub || 0) > (best.pub || 0))) best = e; });
      openShow(sid);
      if (best && metaOf(best.id)) { var st = H.getState(); if (!(st.cur && st.cur.id === best.id && st.playing)) playEp(best.id); }
    };
    refresh(true, sid).then(go, go);
  }
  function openSearchTarget(t) {
    if (!H || !t || typeof t.show !== "string" || document.querySelector("dialog[open]")) return;
    if (!C.findShow(D(), t.show)) return;
    openShow(t.show);
    if (typeof t.ep !== "string" || !epIndex[t.ep] || epIndex[t.ep].sid !== t.show) return;
    // { show, ep, play: true }: the Assistant's Play card (AS-DO): the
    // episode starts (or goes on), never paused by it.
    if (t.play === true) { if (!H.getState().playing || H.getState().cur.id !== t.ep) playEp(t.ep); return; }
    notesDlg(t.ep);
  }

  function boot() {
    inheritPalette();
    watchPalette();
    applyI18n();
    wire();
    if (!C || !FC || !NET || !ST) { $("main").appendChild(el("div", "empty", t("toast.err", { c: "load" }))); return; }
    attach().then(function (api) {
      if (!api) { $("main").appendChild(el("div", "empty", t("toast.err", { c: "host" }))); return; }
      H = api;
      unsub = H.subscribe(onHost);
      window.addEventListener("pagehide", function () { if (unsub) unsub(); });
      return Promise.all([loadFeeds(), loadFiles()]).then(function () {
        renderAll();
        rememberQueue();
        sweepPlayed();
        takePending();
        var tgt = null;
        try {
          if (window.parent && window.parent !== window && typeof window.parent.__orosTakeTarget === "function") tgt = (window.OrosAudioTabs && window.OrosAudioTabs.take()) || window.parent.__orosTakeTarget("podcasts");   // AUDIO-1: or a tab hands over
        } catch (e) {}
        if (tgt) openTarget(tgt);
        if (!tgt || typeof tgt.show === "string") refresh(false);
        gAuto();
        piLoad();
        // While open: refresh every hour (never offline or hidden).
        setInterval(function () {
          if (document.visibilityState === "visible" && now() - lastRefresh > REFRESH_MIN * 60000) refresh(false);
          gAuto();
        }, 60000);
      });
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
