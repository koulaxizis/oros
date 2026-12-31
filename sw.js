// ============================================================
// orOS Core — Service Worker
// Offline-first:
//   - Precache shell on install
//   - Cache-first assets, network-first navigations
//   - AUTO-UPDATE: skipWaiting() fires on install — a new worker
//     activates immediately; the timer-based broker in index.html
//     reloads the page on controllerchange. Zero user gates.
// Update ritual: the GitHub Action stamps CACHE_VERSION from
// APP_VERSION (shell.js) on every push to main. This value below
// is a manual safety stamp in case the Action ever fails.
// Versioning: orOS-wide version lives ONLY in shell.js (single
// source of truth) — CACHE_VERSION mirrors it as the cache key.
// Dropbox calls are cross-origin — never touched by this SW.
// (strata: v0.13.1 notes/* precache — full banner history in CHANGELOG)
// ============================================================

// SW-H: Normalize to ensure consistent cache key regardless of
// APP_VERSION format (shell may store "0.35.07" or "v0.35.07").
// GitHub Action should stamp just the version number; we prepend
// the oros-v prefix here for cache namespace separation.

var CACHE_VERSION = "oros-v11.68.00";
var SHELL_CACHE   = "oros-shell-" + CACHE_VERSION;
var RUNTIME_CACHE = "oros-runtime-" + CACHE_VERSION;
// WebLLM's library (vendor/webllm, about 7 MB, loaded only when the
// Assistant's in-browser model is used): one copy kept across
// releases, so a downloaded model keeps working offline after an update.
var WEBLLM_CACHE = "oros-webllm";
// Language packs (i18n.js, i18n/<code>/…): one copy kept across
// releases, so a chosen language keeps working offline after an update.
var LANG_CACHE = "oros-lang-packs";
// Studio's NULL JSFX effect files (studio/nullfx/fx/<id>.js, about 4 MB
// for all of them) are not precached: each one is stored here the first
// time Studio loads it, and this cache outlives releases, so an effect
// that was opened once keeps working offline. A copy from an older
// release is refreshed while online and only used as an offline fallback.
var NULLFX_CACHE = "oros-nullfx";
// Studio's instrument packs (koulaxizis/oros-sounds on GitHub Pages, cross-origin,
// so this SW never answers for them): studio/sounds.js keeps every file it
// downloaded here, and the cache outlives releases like the effect files.
var SOUNDS_CACHE = "oros-sounds";
// The page an app frame gets offline before it was saved (fetch,
// below). "sw.offline" is also in translations.js, so a pack language
// reads it from its shell pack.
var OFFLINE_T = {
  en: { "sw.offline": "Offline — this app has not been saved for offline use yet." },
  el: { "sw.offline": "Εκτός σύνδεσης — η εφαρμογή δεν έχει αποθηκευτεί ακόμη για χρήση χωρίς δίκτυο." }
};
// MAPS-TILES (Wave 5): dedicated cache for map raster tiles.
// Deliberately OUTSIDE CACHE_VERSION — tiles must survive SW
// updates (browsing history is expensive to rebuild). Growth is
// bounded by TILE_MAX via occasional trims (oldest first).
var TILE_CACHE = "oros-map-tiles";
var TILE_MAX   = 2000;
var tilePutCount = 0;
// Exact host OR any subdomain of it ("a.tile.openstreetmap.org").
// Length-derived suffix test: hand-counted slice() offsets were off
// by one and silently excluded every {s}.tile.* subdomain — the
// default layer was never cached.
var TILE_HOSTS = [
  "tile.openstreetmap.org",
  "tile.openstreetmap.fr",
  "server.arcgisonline.com",
  "tile.opentopomap.org"
];
function isTileHost(hostname) {
  for (var i = 0; i < TILE_HOSTS.length; i++) {
    var base = TILE_HOSTS[i];
    if (hostname === base ||
        hostname.slice(-(base.length + 1)) === "." + base) return true;
  }
  return false;
}
function trimTileCache() {
  return caches.open(TILE_CACHE).then(function (cache) {
    return cache.keys().then(function (keys) {
      var excess = keys.length - TILE_MAX;
      if (excess <= 0) return;
      return Promise.all(keys.slice(0, excess).map(function (k) {
        return cache.delete(k);
      }));
    });
  });
}

// SW-D1: the release this worker belongs to — the same string the
// GitHub Action writes as ?v= on every .css/.js reference (both come
// from APP_VERSION in one pass).
var RELEASE = CACHE_VERSION.replace(/^oros-v/, "");

// SW-D1: the precache holds UNVERSIONED urls ("todo/todo.js"), the
// pages ask for stamped ones ("todo/todo.js?v=0.39.06"). An exact
// lookup never matched, so every release downloaded each file twice:
// once for the precache, once more on first use. A request stamped
// with THIS worker's release may be answered from THIS release's
// precache: that cache is created at install, straight from the
// network (SWK-1), and deleted with the release. A request with any
// other stamp (a page newer or older than this worker) goes to the
// network as before — the precache never decides for another release.
// SW-K1: looked up by its exact unversioned key, never with
// ignoreSearch: Chrome answers an ignoreSearch match by reading every
// entry of the cache (about 1,800), so each script cost about 180 ms
// on the first open after the browser started, one after another:
// 8 s and more of "--:--" before the desktop, the same in every app.
function releaseCopy(request, url) {
  if (url.searchParams.get("v") !== RELEASE) return Promise.resolve(undefined);
  return caches.open(SHELL_CACHE).then(function (cache) {
    return cache.match(url.origin + url.pathname, { ignoreVary: true });
  }).catch(function () { return undefined; });
}

// SW-F1: the precached copy of a page in THIS release, or undefined.
// The query is ignored (the pages are static; the script on the page
// reads its own query: ?code=, ?file-open=, ?solo=, ?standalone).
// A redirected copy cannot answer a navigation (SWK-4).
// SW-K1: exact key without the query, not ignoreSearch (above).
function releasePage(request) {
  var url = new URL(request.url);
  return caches.open(SHELL_CACHE).then(function (cache) {
    return cache.match(url.origin + url.pathname, { ignoreVary: true });
  }).then(function (hit) {
    return hit && !hit.redirected ? hit : undefined;
  }).catch(function () { return undefined; });
}

// SW-T1: on a bad connection ("lie-fi": online, but packets crawl or
// stall) a network-first fetch() could hang for minutes before it
// failed, and only THEN fell back to the cache — the installed PWA
// sat on the splash or never opened. Network-first now waits at most
// NET_TIMEOUT_MS: after that the cached copy answers, and the network
// response, if it still arrives, refreshes the cache in the
// background (the next open is fresh). With no cached copy the
// request keeps waiting for the network, as before.
var NET_TIMEOUT_MS = 3000;
// After one timeout the connection is known to be bad: for the next
// NET_SLOW_MS a network-first request with a cached copy answers from
// the cache at once (the network still refreshes it in the
// background). Opening orOS then costs one wait, not one per request
// (page, then apps.json, then every app frame). A quick network
// answer ends the slow spell.
var NET_SLOW_MS = 30000;
var netSlowUntil = 0;

// SW-T2: stored in this release's shell cache while its precache is
// incomplete (see install).
var PARTIAL_MARK = "./__oros-precache-partial__";

// fetchInit: options for fetch(). store(response): may it be cached.
// cached(): Promise of the cached answer, or undefined.
// offline(): the answer when the network FAILS and nothing is cached.
function networkFirst(event, request, fetchInit, store, cached, offline) {
  var started = Date.now();
  var wait = started < netSlowUntil ? 0 : NET_TIMEOUT_MS;
  var net = fetch(request, fetchInit).then(function (response) {
    if (Date.now() - started < NET_TIMEOUT_MS) netSlowUntil = 0;
    if (response && store(response)) {
      var copy = response.clone();
      // waitUntil: the SW stays alive until the cache write LANDS —
      // also when the cached copy already answered the page.
      event.waitUntil(
        caches.open(RUNTIME_CACHE).then(function (cache) {
          return cache.put(request, copy);
        }).catch(function () {})
      );
    }
    return response;
  });
  // Keep the worker alive for a late network answer (background update).
  event.waitUntil(net.catch(function () {}));

  return new Promise(function (resolve) {
    var settled = false;
    var timer = null;
    function answer(r) {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(r);
    }
    function lookup() {
      return Promise.resolve().then(cached).catch(function () { return undefined; });
    }
    timer = setTimeout(function () {
      timer = null;
      if (wait) netSlowUntil = Date.now() + NET_SLOW_MS;
      lookup().then(function (c) { if (c) answer(c); });   // a miss keeps waiting
    }, wait);
    net.then(answer, function () {
      lookup().then(function (c) { answer(c || offline()); });
    });
  });
}

// SW2: exact-match the ROOT apps.json (pathname ends with it).
// A substring test would silently swallow any future asset whose
// name merely CONTAINS "apps.json" into the network-first branch.
// SW-T3: the old test, lastIndexOf(...) === length - 10, was also
// true for EVERY 9-character path ("/shell.js", "/vault.js",
// "/icon.svg"): lastIndexOf gives -1 and so did the subtraction. The
// shell's own scripts went network-first, so on a bad connection
// orOS hung on them even with a cached page.
function isAppsList(pathname) {
  var tail = "/apps.json";
  var at = pathname.length - tail.length;
  return at >= 0 && pathname.indexOf(tail, at) === at;
}

var PRECACHE_URLS = [
  "./",
  "./index.html",
  "./style.css",
  "./fonts.css",
  "./search.js",
  "tools.json",
  "byhand.json",
  "./shell.js",
  "./packs.js",
  "./langs.js",
  "./packs.json",
  "./sync.js",
  "./fs.js",
  "./dialogs.js",
  "./pcdialog.js",
  "./notifications.js",
  "./pet.css",
  "./iconpacks.css",
  "./pet.js",
  "./pet-cat.js",
  "./launcher.js",
  "./quickmenu.js",
  "./profiles.js",
  "./seasonal.js",
  "./osk.js",
  "./qsettings.js",
  "./widgets.js",
  "./widgets-claude.js",
  "./nightlight.js",
  "./a11yfx.js",
  "./voicecmd.js",
  "./magnifier.js",
  "./glass.js",
  "./smartbar.js",
  "./smartbar-apps.js",
  "./aiquota.js",
  "./smartbar-live.js",
  "./screenrec.js",
  "./modelfetch.js",
  "./semantic-core.js",
  "./semantic.js",
  "./semantic-worker.js",
  "./smartbar-island.js",
  "./cliphist.js",
  "./pocket.js",
  "./focus/core.js",
  "./readaloud.js",
  "voicekit/voicekit.js",
  "voicekit/worker.js",
  "voicekit/greek.js",
  "voicekit/german.js",
  "voicekit/spanish.js",
  "voicekit/italian.js",
  "voicekit/portuguese.js",
  "voicekit/romanian.js",
  "voicekit/finnish.js",
  "voicekit/hungarian.js",
  "voicekit/czech.js",
  "voicekit/polish.js",
  "voicekit/albanian.js",
  "voicekit/english.js",
  "voicekit/kokoro.js",
  "./continue.js",
  "./textrepl.js",
  "./emoji.js",
  "emoji/data.js",
  "./fileopen.js",
  "./phone.js",
  "./webpush.js",
  "./vault.js",
  "./remote-link.js",
  "./pair.js",
  "./i18n.js",
  "./audiotabs.js",
  "./nowplaying.js",
  "./pickers.js",
  "./pickers.css",
  "./pickers-ui.js",
  "./pickers-ui.css",
  "./ocrkit.js",
  "./facekit.js",
  "./modelfetch.js",
  "./ocrkit-ui.js",
  "./ocrkit-ui.css",
  "./diag.js",
  "./i18n-tables.js",
  "./translations.js",
  "./lock.js",
  "./apps.json",
  "./manifest.webmanifest",
  "./icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-192.png",
  "./icons/icon-maskable-512.png",
  "./solo.js",
  "./uifont.js",
  "notes/solo.html",
  "notes/manifest.webmanifest",
  "calendar/solo.html",
  "calendar/manifest.webmanifest",
  "bookmarks/solo.html",
  "bookmarks/manifest.webmanifest",
  "todo/solo.html",
  "todo/manifest.webmanifest",
  "contacts/solo.html",
  "contacts/manifest.webmanifest",
  "writer/solo.html",
  "writer/manifest.webmanifest",
  "spreadsheet/solo.html",
  "spreadsheet/manifest.webmanifest",
  "kanban/solo.html",
  "kanban/manifest.webmanifest",
  "mindmap/solo.html",
  "mindmap/manifest.webmanifest",
  "wiki/solo.html",
  "wiki/manifest.webmanifest",
  "slides/solo.html",
  "slides/manifest.webmanifest",
  "passwords/solo.html",
  "passwords/manifest.webmanifest",
  "budget/solo.html",
  "budget/manifest.webmanifest",
  "habits/solo.html",
  "habits/manifest.webmanifest",
  "water/solo.html",
  "water/manifest.webmanifest",
  "diary/solo.html",
  "diary/manifest.webmanifest",
  "mood/solo.html",
  "mood/manifest.webmanifest",
  "fitness/solo.html",
  "fitness/manifest.webmanifest",
  "health/solo.html",
  "health/manifest.webmanifest",
  "cycle/solo.html",
  "cycle/manifest.webmanifest",
  "calculator/solo.html",
  "calculator/manifest.webmanifest",
  "time/solo.html",
  "time/manifest.webmanifest",
  "weather/solo.html",
  "weather/manifest.webmanifest",
  "today/solo.html",
  "today/manifest.webmanifest",
  "maps/solo.html",
  "maps/manifest.webmanifest",
  "feeds/solo.html",
  "feeds/manifest.webmanifest",
  "mail/solo.html",
  "mail/manifest.webmanifest",
  "files/solo.html",
  "files/manifest.webmanifest",
  "podcasts/solo.html",
  "podcasts/manifest.webmanifest",
  "radio/solo.html",
  "radio/manifest.webmanifest",
  "music/solo.html",
  "music/manifest.webmanifest",
  "photolab/solo.html",
  "photolab/manifest.webmanifest",
  "invoices/solo.html",
  "invoices/manifest.webmanifest",
  "transfer/solo.html",
  "transfer/manifest.webmanifest",
  "scanpdf/solo.html",
  "scanpdf/manifest.webmanifest",
  "shop/",
  "shop/index.html",
  "shop/change.js",
  "shop/app.css",
  "shop/app.js",
  "shop/core.js",
  "shop/search.js",
  "shop/today.js",
  "shop/help.en.txt",
  "shop/help.el.txt",
  "stock/solo.html",
  "stock/manifest.webmanifest",
  "forms/solo.html",
  "forms/manifest.webmanifest",
  "library/solo.html",
  "library/manifest.webmanifest",
  "base/solo.html",
  "base/manifest.webmanifest",
  "assistant/solo.html",
  "assistant/manifest.webmanifest",
  "crm/solo.html",
  "crm/manifest.webmanifest",
  "timesheet/solo.html",
  "timesheet/manifest.webmanifest",
  "gamecenter/solo.html",
  "gamecenter/manifest.webmanifest",
  "icons/solo/notes.svg",
  "icons/solo/notes-192.png",
  "icons/solo/notes-512.png",
  "icons/solo/notes-maskable-512.png",
  "icons/solo/calendar.svg",
  "icons/solo/calendar-192.png",
  "icons/solo/calendar-512.png",
  "icons/solo/calendar-maskable-512.png",
  "icons/solo/bookmarks.svg",
  "icons/solo/bookmarks-192.png",
  "icons/solo/bookmarks-512.png",
  "icons/solo/bookmarks-maskable-512.png",
  "icons/solo/todo.svg",
  "icons/solo/todo-192.png",
  "icons/solo/todo-512.png",
  "icons/solo/todo-maskable-512.png",
  "icons/solo/contacts.svg",
  "icons/solo/contacts-192.png",
  "icons/solo/contacts-512.png",
  "icons/solo/contacts-maskable-512.png",
  "icons/solo/writer.svg",
  "icons/solo/writer-192.png",
  "icons/solo/writer-512.png",
  "icons/solo/writer-maskable-512.png",
  "icons/solo/spreadsheet.svg",
  "icons/solo/spreadsheet-192.png",
  "icons/solo/spreadsheet-512.png",
  "icons/solo/spreadsheet-maskable-512.png",
  "icons/solo/kanban.svg",
  "icons/solo/kanban-192.png",
  "icons/solo/kanban-512.png",
  "icons/solo/kanban-maskable-512.png",
  "icons/solo/mindmap.svg",
  "icons/solo/mindmap-192.png",
  "icons/solo/mindmap-512.png",
  "icons/solo/mindmap-maskable-512.png",
  "icons/solo/wiki.svg",
  "icons/solo/wiki-192.png",
  "icons/solo/wiki-512.png",
  "icons/solo/wiki-maskable-512.png",
  "icons/solo/slides.svg",
  "icons/solo/slides-192.png",
  "icons/solo/slides-512.png",
  "icons/solo/slides-maskable-512.png",
  "icons/solo/passwords.svg",
  "icons/solo/passwords-192.png",
  "icons/solo/passwords-512.png",
  "icons/solo/passwords-maskable-512.png",
  "icons/solo/budget.svg",
  "icons/solo/budget-192.png",
  "icons/solo/budget-512.png",
  "icons/solo/budget-maskable-512.png",
  "icons/solo/habits.svg",
  "icons/solo/habits-192.png",
  "icons/solo/habits-512.png",
  "icons/solo/habits-maskable-512.png",
  "icons/solo/water.svg",
  "icons/solo/water-192.png",
  "icons/solo/water-512.png",
  "icons/solo/water-maskable-512.png",
  "icons/solo/diary.svg",
  "icons/solo/diary-192.png",
  "icons/solo/diary-512.png",
  "icons/solo/diary-maskable-512.png",
  "icons/solo/mood.svg",
  "icons/solo/mood-192.png",
  "icons/solo/mood-512.png",
  "icons/solo/mood-maskable-512.png",
  "icons/solo/fitness.svg",
  "icons/solo/fitness-192.png",
  "icons/solo/fitness-512.png",
  "icons/solo/fitness-maskable-512.png",
  "icons/solo/health.svg",
  "icons/solo/health-192.png",
  "icons/solo/health-512.png",
  "icons/solo/health-maskable-512.png",
  "icons/solo/cycle.svg",
  "icons/solo/cycle-192.png",
  "icons/solo/cycle-512.png",
  "icons/solo/cycle-maskable-512.png",
  "icons/solo/calculator.svg",
  "icons/solo/calculator-192.png",
  "icons/solo/calculator-512.png",
  "icons/solo/calculator-maskable-512.png",
  "icons/solo/time.svg",
  "icons/solo/time-192.png",
  "icons/solo/time-512.png",
  "icons/solo/time-maskable-512.png",
  "icons/solo/weather.svg",
  "icons/solo/weather-192.png",
  "icons/solo/weather-512.png",
  "icons/solo/weather-maskable-512.png",
  "icons/solo/today.svg",
  "icons/solo/today-192.png",
  "icons/solo/today-512.png",
  "icons/solo/today-maskable-512.png",
  "icons/solo/maps.svg",
  "icons/solo/maps-192.png",
  "icons/solo/maps-512.png",
  "icons/solo/maps-maskable-512.png",
  "icons/solo/feeds.svg",
  "icons/solo/feeds-192.png",
  "icons/solo/feeds-512.png",
  "icons/solo/feeds-maskable-512.png",
  "icons/solo/mail.svg",
  "icons/solo/mail-192.png",
  "icons/solo/mail-512.png",
  "icons/solo/mail-maskable-512.png",
  "icons/solo/files.svg",
  "icons/solo/files-192.png",
  "icons/solo/files-512.png",
  "icons/solo/files-maskable-512.png",
  "icons/solo/podcasts.svg",
  "icons/solo/podcasts-192.png",
  "icons/solo/podcasts-512.png",
  "icons/solo/podcasts-maskable-512.png",
  "icons/solo/radio.svg",
  "icons/solo/radio-192.png",
  "icons/solo/radio-512.png",
  "icons/solo/radio-maskable-512.png",
  "icons/solo/music.svg",
  "icons/solo/music-192.png",
  "icons/solo/music-512.png",
  "icons/solo/music-maskable-512.png",
  "icons/solo/photolab.svg",
  "icons/solo/photolab-192.png",
  "icons/solo/photolab-512.png",
  "icons/solo/photolab-maskable-512.png",
  "icons/solo/invoices.svg",
  "icons/solo/invoices-192.png",
  "icons/solo/invoices-512.png",
  "icons/solo/invoices-maskable-512.png",
  "icons/solo/transfer.svg",
  "icons/solo/transfer-192.png",
  "icons/solo/transfer-512.png",
  "icons/solo/transfer-maskable-512.png",
  "icons/solo/scanpdf.svg",
  "icons/solo/scanpdf-192.png",
  "icons/solo/scanpdf-512.png",
  "icons/solo/scanpdf-maskable-512.png",
  "icons/solo/stock.svg",
  "icons/solo/stock-192.png",
  "icons/solo/stock-512.png",
  "icons/solo/stock-maskable-512.png",
  "icons/solo/forms.svg",
  "icons/solo/forms-192.png",
  "icons/solo/forms-512.png",
  "icons/solo/forms-maskable-512.png",
  "icons/solo/library.svg",
  "icons/solo/library-192.png",
  "icons/solo/library-512.png",
  "icons/solo/library-maskable-512.png",
  "icons/solo/base.svg",
  "icons/solo/base-192.png",
  "icons/solo/base-512.png",
  "icons/solo/base-maskable-512.png",
  "icons/solo/assistant.svg",
  "icons/solo/assistant-192.png",
  "icons/solo/assistant-512.png",
  "icons/solo/assistant-maskable-512.png",
  "icons/solo/crm.svg",
  "icons/solo/crm-192.png",
  "icons/solo/crm-512.png",
  "icons/solo/crm-maskable-512.png",
  "icons/solo/timesheet.svg",
  "icons/solo/timesheet-192.png",
  "icons/solo/timesheet-512.png",
  "icons/solo/timesheet-maskable-512.png",
  "icons/solo/gamecenter.svg",
  "icons/solo/gamecenter-192.png",
  "icons/solo/gamecenter-512.png",
  "icons/solo/gamecenter-maskable-512.png",
  "icons/solo/studio.svg",
  "icons/solo/studio-192.png",
  "icons/solo/studio-512.png",
  "icons/solo/studio-maskable-512.png",
  "todo/",
  "todo/index.html",
  "todo/todo.css",
  "todo/todo.js",
  "todo/import.js",
  "todo/fromtext.js",
  "todo/gtasks.js",
  "todo/search.js",
  "todo/platforms.js",
  "todo/package.js",
  "kanban/",
  "kanban/index.html",
  "kanban/kanban.css",
  "kanban/kanban.js",
  "kanban/import.js",
  "mindmap/",
  "mindmap/index.html",
  "mindmap/search.js",
  "mindmap/mindmap.css",
  "mindmap/mm-core.js",
  "mindmap/mm-import.js",
  "mindmap/mindmap.js",
  "mindmap/commands.js",
  "mindmap/assist.js",
  "mindmap/help.en.txt",
  "mindmap/help.el.txt",
  "whiteboard/",
  "whiteboard/index.html",
  "whiteboard/app.css",
  "whiteboard/core.js",
  "whiteboard/kit.js",
  "whiteboard/app.js",
  "whiteboard/search.js",
  "whiteboard/commands.js",
  "whiteboard/diagram.js",
  "whiteboard/assist.js",
  "whiteboard/help.en.txt",
  "whiteboard/help.el.txt",
  "forms/",
  "forms/index.html",
  "forms/app.css",
  "forms/engine.js",
  "forms/core.js",
  "forms/render.js",
  "forms/app.js",
  "forms/help.en.txt",
  "forms/help.el.txt",
  "forms/pub.js",
  "forms/share.js",
  "forms/host.js",
  "forms/today.js",
  "forms/f/index.html",
  "forms/f/fill.js",
  "forms/f/fill.css",
  "forms/quiz.js",
  "forms/results.js",
  "forms/links.js",
  "forms/search.js",
  "kanban/search.js",
  "notes/",
  "notes/index.html",
  "mathkit/mathkit.js",
  "mathkit/mathkit.css",
  "vendor/katex/katex.min.js",
  "vendor/katex/katex.min.css",
  "vendor/katex/LICENSE",
  "vendor/katex/fonts/KaTeX_AMS-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Caligraphic-Bold.woff2",
  "vendor/katex/fonts/KaTeX_Caligraphic-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Fraktur-Bold.woff2",
  "vendor/katex/fonts/KaTeX_Fraktur-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Main-Bold.woff2",
  "vendor/katex/fonts/KaTeX_Main-BoldItalic.woff2",
  "vendor/katex/fonts/KaTeX_Main-Italic.woff2",
  "vendor/katex/fonts/KaTeX_Main-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Math-BoldItalic.woff2",
  "vendor/katex/fonts/KaTeX_Math-Italic.woff2",
  "vendor/katex/fonts/KaTeX_SansSerif-Bold.woff2",
  "vendor/katex/fonts/KaTeX_SansSerif-Italic.woff2",
  "vendor/katex/fonts/KaTeX_SansSerif-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Script-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Size1-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Size2-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Size3-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Size4-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Typewriter-Regular.woff2",
  "notes/notes.css",
  "notes/expire.js",
  "notes/notes.js",
  "notes/package.js",
  "notes/house.js",
  "notes/search.js",
  "notes/platforms.js",
  "wiki/",
  "wiki/index.html",
  "wiki/wiki.css",
  "wiki/core.js",
  "wiki/wiki.js",
  "wiki/import.js",
  "wiki/search.js",
  "wiki/pdf.js",
  "wiki/io.js",
  "weather/",
  "weather/index.html",
  "weather/weather.css",
  "weather/weather.js",
  "mood/",
  "mood/index.html",
  "mood/search.js",
  "mood/mood.css",
  "mood/mood.js",
  "mood/import.js",
  "diary/",
  "diary/index.html",
  "diary/search.js",
  "diary/diary.css",
  "diary/core.js",
  "diary/diary.js",
  "diary/dayline.js",
  "diary/import.js",
  "time/",
  "time/index.html",
  "time/time.css",
  "time/time.js",
  "time/astro.js",
  "time/stage-core.js",
  "time/stage.js",
  "time/stage-view.js",
  "time/stage-view.css",
  "time/display.html",
  "time/display.js",
  "time/stage-link.js",
  "time/stage-tools.js",
  "time/search.js",
  "sky/",
  "sky/index.html",
  "sky/core.js",
  "sky/stars.js",
  "sky/view.js",
  "sky/view.css",
  "calendar/",
  "calendar/index.html",
  "calendar/calendar.css",
  "calendar/calendar.js",
  "calendar/namedays.js",
  "calendar/ics.js",
  "calendar/gcal.js",
  "calendar/days.json",
  "calendar/search.js",
  "quote/",
  "quote/index.html",
  "quote/search.js",
  "quote/view.js",
  "quote/view.css",
  "invoices/",
  "invoices/index.html",
  "invoices/invoices.css",
  "invoices/core.js",
  "invoices/invoices.js",
  "invoices/search.js",
  "newsletter/",
  "newsletter/index.html",
  "newsletter/newsletter.css",
  "newsletter/social.js",
  "newsletter/core.js",
  "newsletter/render.js",
  "newsletter/engine.js",
  "newsletter/runner.js",
  "newsletter/today.js",
  "newsletter/archive.js",
  "newsletter/platforms.js",
  "newsletter/shop.js",
  "newsletter/newsletter.js",
  "newsletter/import2.js",
  "newsletter/search.js",
  "signature/",
  "signature/index.html",
  "signature/core.js",
  "signature/view.js",
  "signature/view.css",
  "signature/search.js",
  "certificates/",
  "certificates/index.html",
  "certificates/certificates.css",
  "certificates/core.js",
  "certificates/dk.js",
  "certificates/certificates.js",
  "certificates/package.js",
  "certificates/search.js",
  "certificates/badges.js",
  "certificates/send.js",
  "publish/",
  "publish/index.html",
  "publish/app.css",
  "publish/core.js",
  "publish/app.js",
  "publish/search.js",
  "publish/feed.js",
  "publish/today.js",
  "publish/royalty.js",
  "publish/distro.js",
  "publish/costs.js",
  "publish/kbflow.js",
  "invoices/today.js",
  "invoices/mydata-ui.js",
  "crm/",
  "crm/index.html",
  "crm/crm.css",
  "crm/core.js",
  "crm/contactsync.js",
  "crm/links.js",
  "crm/overview.js",
  "crm/timeline.js",
  "crm/rs.js",
  "crm/platforms.js",
  "crm/webform.js",
  "crm/crm.js",
  "crm/search.js",
  "crm/today.js",
  "timesheet/",
  "timesheet/index.html",
  "timesheet/search.js",
  "timesheet/timesheet.css",
  "timesheet/core.js",
  "water/",
  "water/index.html",
  "water/water.css",
  "water/core.js",
  "water/search.js",
  "transfer/",
  "transfer/index.html",
  "transfer/receive.html",
  "transfer/app.css",
  "transfer/art.js",
  "transfer/core.js",
  "transfer/today.js",
  "transfer/cloud.js",
  "transfer/engine.js",
  "transfer/store.js",
  "transfer/app.js",
  "transfer/search.js",
  "transfer/nearby.js",
  "transfer/offline.js",
  "transfer/help.en.txt",
  "transfer/help.el.txt",
  "mail/",
  "mail/index.html",
  "mail/search.js",
  "mail/mail.css",
  "mail/mail.js",
  "mail/mime.js",
  "mail/sanitize.js",
  "mail/compose.js",
  "mail/notify.js",
  "mail/trust.js",
  "mail/rules.js",
  "mail/rich.js",
  "mail/threads.js",
  "mail/outbox.js",
  "mail/people.js",
  "mail/sieve.js",
  "shelf/",
  "shelf/index.html",
  "shelf/search.js",
  "shelf/feed.js",
  "shelf/shelf.css",
  "shelf/shelf.js",
  "shelf/import.js",
  "shelf/gbooks.js",
  "library/",
  "library/index.html",
  "library/search.js",
  "library/speak.js",
  "library/stats.js",
  "library/import.js",
  "library/hlimport.js",
  "library/today.js",
  "library/lookup.js",
  "library/library.css",
  "library/core.js",
  "library/sanitize.js",
  "library/strings.js",
  "library/app.js",
  "library/store.js",
  "library/home.js",
  "library/reader.js",
  "library/epub.js",
  "library/pdfview.js",
  "library/zim.js",
  "library/zimview.js",
  "water/water.js",
  "water/help.en.txt",
  "water/help.el.txt",
  "timesheet/timesheet.js",
  "timesheet/import.js",
  "storage/",
  "storage/index.html",
  "storage/search.js",
  "storage/storage.css",
  "storage/storage.js",
  "storage/import.js",
  "bookmarks/",
  "bookmarks/index.html",
  "qr/",
  "qr/index.html",
  "qr/qr.css",
  "qr/qr-encode.js",
  "qr/qr-payload.js",
  "qr/qr.js",
  "bookmarks/bookmarks.css",
  "bookmarks/bookmarks.js",
  "bookmarks/import.js",
  "bookmarks/search.js",
  "bookmarks/platforms.js",
  "prompter/",
  "prompter/index.html",
  "prompter/search.js",
  "pubdomain/",
  "pubdomain/index.html",
  "pubdomain/pubdomain.css",
  "pubdomain/rules.js",
  "pubdomain/pubdomain.js",
  "pubdomain/help.en.txt",
  "pubdomain/help.el.txt",
  "prompter/prompter.css",
  "prompter/prompter.js",
  "prompter/io.js",
  "typewriter/",
  "typewriter/index.html",
  "typewriter/typewriter.css",
  "typewriter/core.js",
  "typewriter/typewriter.js",
  "labels/",
  "labels/index.html",
  "labels/labels.css",
  "labels/core.js",
  "labels/labels.js",
  "labels/search.js",
  "typewriter/help.en.txt",
  "typewriter/help.el.txt",
  "labels/help.en.txt",
  "labels/help.el.txt",
  "habits/",
  "habits/index.html",
  "habits/search.js",
  "habits/habits.css",
  "habits/habits.js",
  "habits/import.js",
  "meals/",
  "meals/index.html",
  "meals/search.js",
  "meals/meals.css",
  "meals/core.js",
  "meals/meals.js",
  "zen/",
  "plants/",
  "plants/index.html",
  "plants/search.js",
  "plants/core.js",
  "plants/plants.css",
  "plants/plants.js",
  "zen/index.html",
  "zen/core.js",
  "zen/search.js",
  "zen/zen.css",
  "zen/zen.js",
  "zen/import.js",
  "health/",
  "health/index.html",
  "health/search.js",
  "health/core.js",
  "health/health.css",
  "health/health.js",
  "health/import.js",
  "health/help.en.txt",
  "health/help.el.txt",
  "files/",
  "files/index.html",
  "files/files.css",
  "files/viewer.js",
  "files/model3d.js",
  "files/view3d.js",
  "files/keys-core.js",
  "files/heic-worker.js",
  "files/docview.js",
  "files/files.js",
  "files/search.js",
  "files/dropbox-core.js",
  "files/dropbox.js",
  "files/drive.js",
  "files/pdfq-core.js",
  "files/pdfq-worker.js",
  "files/computer-core.js",
  "files/computer.js",
  "files/gmedia.js",
  "files/docs-core.js",
  "files/docs.js",
  "files/docs.css",
  "files/docs-text.js",
  "files/docs-read.js",
  "files/clean-core.js",
  "files/hash-core.js",
  "files/shrink-core.js",
  "files/docs-due.js",
  "files/today.js",
  "files/docs-links.js",
  "files/tags-core.js",
  "files/tags.js",
  "files/photos-core.js",
  "files/albums-core.js",
  "files/photos.js",
  "files/captions-core.js",
  "files/photo-caption.js",
  "caption/core.js",
  "caption/caption.js",
  "caption/worker.js",
  "caption/ui.js",
  "files/clip-core.js",
  "files/clip.js",
  "files/clip-worker.js",
  "files/photo-search.js",
  "files/photos.css",
  "files/dupes-core.js",
  "files/dupes.js",
  "files/dupes.css",
  "files/space-core.js",
  "files/space.js",
  "files/space.css",
  "files/dropbox-callback.html",
  "files/dropbox-callback.js",
  "writer/",
  "writer/index.html",
  "writer/writer.css",
  "writer/writer.js",
  "writer/io.js",
  "writer/pdfin.js",
  "writer/docxout.js",
  "writer/odtout.js",
  "writer/convert.js",
  "layout/",
  "layout/index.html",
  "layout/search.js",
  "layout/layout.css",
  "layout/layout.js",
  "layout/editor.js",
  "chores/",
  "chores/index.html",
  "chores/search.js",
  "chores/chores.css",
  "chores/chores.js",
  "chores/core.js",
  "layout/panels.js",
  "layout/fontpick.js",
  "layout/story.js",
  "layout/caret.js",
  "layout/inframe.js",
  "layout/sla.js",
  "layout/svgin.js",
  "layout/svgout.js",
  "layout/blend.js",
  "layout/vector.js",
  "layout/idml.js",
  "layout/pdfin.js",
  "layout/linefit.js",
  "layout/afread.js",
  "layout/rebuild.js",
  "layout/port.js",
  "layout/starters.js",
  "layout/startui.js", "layout/smart.js", "layout/comfort.js", "layout/findchange.js", "layout/findui.js", "layout/objstyles.js", "layout/swatchlib.js", "layout/library.js", "layout/notes.js", "layout/book.js", "layout/retrim.js", "layout/proof.js", "layout/impose.js", "layout/versions.js", "layout/tableui.js", "layout/track.js", "layout/comments.js", "layout/bookindex.js", "layout/symbols.js", "layout/xout.js", "layout/altlayout.js",
  "designkit/zipin.js",
  "layout/wordin.js",
  "layout/io.js",
  "layout/house.js",
  "layout/intake.js",
  "layout/autolay.js",
  "layout/outprof.js",
  "layout/epub.js",
  "layout/epubcheck.js",
  "layout/epubout.js",
  "layout/pdfout.js",
  "designkit/pdfx.js",
  "designkit/jpegenc.js",
  "designkit/tagpdf.js",
  "vendor/icc/ISOcoated_v2_eci.icc",
  "vendor/icc/sRGB_IEC61966-2-1.icc",
  "vendor/icc/LICENSES.md",
  "vendor/osmd/opensheetmusicdisplay.min.js",
  "vendor/osmd/LICENSE",
  "vendor/osmd/opensheetmusicdisplay.min.js.LICENSE.txt",
  "layout/houseui.js",
  "designkit/assets.js",
  "designkit/fx.js",
  "designkit/blend.js",
  "designkit/vector.js",
  "designkit/pathedit.js",
  "designkit/boolean.js",
  "designkit/media.js",
  "designkit/packs.js",
  "designkit/model.js",
  "designkit/docstore.js",
  "designkit/pdf.js",
  "designkit/render.js",
  "designkit/greekcheck.js",
  "designkit/show.js",
  "designkit/templates.js",
  "designkit/cover.js",
  "designkit/text.js",
  "designkit/table.js",
  "designkit/fonts.js",
  "os/",
  "os/index.html",
  "help/",
  "help/index.html",
  "help/search.js",
  "help/help.css",
  "help/help.js",
  "help/gen.js",
  "help/asio-compatible.svg",
  "help/reaper-theme.webp",
  "help/topics.json",
  "help/topics/appearance.el.txt",
  "help/topics/appearance.en.txt",
  "help/topics/backup.el.txt",
  "help/topics/backup.en.txt",
  "help/topics/data.el.txt",
  "help/topics/data.en.txt",
  "help/topics/faq.el.txt",
  "help/topics/faq.en.txt",
  "help/topics/install.el.txt",
  "help/topics/install.en.txt",
  "help/topics/menu.el.txt",
  "help/topics/menu.en.txt",
  "help/topics/notifications.el.txt",
  "help/topics/notifications.en.txt",
  "help/topics/privacy.el.txt",
  "help/topics/privacy.en.txt",
  "help/topics/reset.el.txt",
  "help/topics/reset.en.txt",
  "help/topics/sensitive.el.txt",
  "help/topics/sensitive.en.txt",
  "help/topics/share.el.txt",
  "help/topics/share.en.txt",
  "help/topics/shortcuts.el.txt",
  "help/topics/shortcuts.en.txt",
  "help/topics/start.el.txt",
  "help/topics/start.en.txt",
  "help/topics/sync.el.txt",
  "help/topics/sync.en.txt",
  "help/topics/tool-blender.el.txt",
  "help/topics/tool-blender.en.txt",
  "help/topics/tool-comfyui.el.txt",
  "help/topics/tool-comfyui.en.txt",
  "help/topics/tool-kiwix-desktop.el.txt",
  "help/topics/tool-kiwix-desktop.en.txt",
  "help/topics/tool-libreoffice.el.txt",
  "help/topics/tool-libreoffice.en.txt",
  "help/topics/tool-exiftool.el.txt",
  "help/topics/tool-exiftool.en.txt",
  "help/topics/tool-ffmpeg.el.txt",
  "help/topics/tool-ffmpeg.en.txt",
  "help/topics/tool-darktable.el.txt",
  "help/topics/tool-darktable.en.txt",
  "help/topics/tool-displaycal.el.txt",
  "help/topics/tool-displaycal.en.txt",
  "help/topics/tool-obs-studio.el.txt",
  "help/topics/tool-obs-studio.en.txt",
  "help/topics/tool-fontforge.el.txt",
  "help/topics/tool-fontforge.en.txt",
  "help/topics/tool-freecad.el.txt",
  "help/topics/tool-freecad.en.txt",
  "help/topics/tool-prusaslicer.el.txt",
  "help/topics/tool-prusaslicer.en.txt",
  "help/topics/tool-kicad.el.txt",
  "help/topics/tool-kicad.en.txt",
  "help/topics/tool-vscodium.el.txt",
  "help/topics/tool-vscodium.en.txt",
  "help/topics/tool-retroarch.el.txt",
  "help/topics/tool-retroarch.en.txt",
  "help/topics/tool-prism-launcher.el.txt",
  "help/topics/tool-prism-launcher.en.txt",
  "help/topics/tool-qgis.el.txt",
  "help/topics/tool-qgis.en.txt",
  "help/topics/tool-nvda.el.txt",
  "help/topics/tool-nvda.en.txt",
  "help/topics/tool-veracrypt.el.txt",
  "help/topics/tool-veracrypt.en.txt",
  "help/topics/tool-ghostscript.el.txt",
  "help/topics/tool-ghostscript.en.txt",
  "help/topics/tool-imagemagick.el.txt",
  "help/topics/tool-imagemagick.en.txt",
  "help/topics/tool-pandoc.el.txt",
  "help/topics/tool-pandoc.en.txt",
  "help/topics/tool-qpdf.el.txt",
  "help/topics/tool-qpdf.en.txt",
  "help/topics/tool-realesrgan.el.txt",
  "help/topics/tool-realesrgan.en.txt",
  "help/topics/tool-tesseract.el.txt",
  "help/topics/tool-tesseract.en.txt",
  "help/topics/troubleshooting.el.txt",
  "help/topics/troubleshooting.en.txt",
  "help/topics/whatsnew.el.txt",
  "help/topics/whatsnew.en.txt",
  "weather/help.en.txt",
  "weather/help.el.txt",
  "time/help.en.txt",
  "time/help.el.txt",
  "files/help.en.txt",
  "files/help.el.txt",
  "todo/help.en.txt",
  "todo/help.el.txt",
  "kanban/help.en.txt",
  "kanban/help.el.txt",
  "notes/help.en.txt",
  "notes/help.el.txt",
  "wiki/help.en.txt",
  "wiki/help.el.txt",
  "gamecenter/help.en.txt",
  "gamecenter/help.el.txt",
  "calendar/help.en.txt",
  "calendar/help.el.txt",
  "contacts/help.en.txt",
  "contacts/help.el.txt",
  "spreadsheet/help.en.txt",
  "spreadsheet/help.el.txt",
  "writer/help.en.txt",
  "writer/help.el.txt",
  "bookmarks/help.en.txt",
  "bookmarks/help.el.txt",
  "maps/help.en.txt",
  "maps/help.el.txt",
  "help/help.en.txt",
  "help/help.el.txt",
  "baby/help.en.txt",
  "baby/help.el.txt",
  "backgammon/help.en.txt",
  "backgammon/help.el.txt",
  "battleship/help.en.txt",
  "battleship/help.el.txt",
  "breakout/help.en.txt",
  "breakout/help.el.txt",
  "bubble/help.en.txt",
  "bubble/help.el.txt",
  "budget/help.en.txt",
  "budget/help.el.txt",
  "calculator/help.en.txt",
  "calculator/help.el.txt",
  "texttools/help.en.txt",
  "texttools/help.el.txt",
  "stickies/help.en.txt",
  "stickies/help.el.txt",
  "pad/help.en.txt",
  "pad/help.el.txt",
  "characters/help.en.txt",
  "characters/help.el.txt",
  "checkers/help.en.txt",
  "checkers/help.el.txt",
  "chess/help.en.txt",
  "chess/help.el.txt",
  "chores/help.en.txt",
  "chores/help.el.txt",
  "connect4/help.en.txt",
  "connect4/help.el.txt",
  "crossword/help.en.txt",
  "crossword/help.el.txt",
  "cycle/help.en.txt",
  "cycle/help.el.txt",
  "dice/help.en.txt",
  "dice/help.el.txt",
  "dots/help.en.txt",
  "dots/help.el.txt",
  "familytree/help.en.txt",
  "familytree/help.el.txt",
  "feeds/help.en.txt",
  "feeds/help.el.txt",
  "fitness/help.en.txt",
  "fitness/help.el.txt",
  "flow/help.en.txt",
  "flow/help.el.txt",
  "g2048/help.en.txt",
  "g2048/help.el.txt",
  "stock/help.en.txt",
  "stock/help.el.txt",
  "garage/help.en.txt",
  "garage/help.el.txt",
  "gomoku/help.en.txt",
  "gomoku/help.el.txt",
  "habits/help.en.txt",
  "habits/help.el.txt",
  "hangman/help.en.txt",
  "hangman/help.el.txt",
  "hexagon/help.en.txt",
  "hexagon/help.el.txt",
  "jigsaw/help.en.txt",
  "jigsaw/help.el.txt",
  "layout/help.en.txt",
  "layout/help.el.txt",
  "lightsout/help.en.txt",
  "lightsout/help.el.txt",
  "mahjong/help.en.txt",
  "mahjong/help.el.txt",
  "mail/help.en.txt",
  "mail/help.el.txt",
  "mancala/help.en.txt",
  "mancala/help.el.txt",
  "mastermind/help.en.txt",
  "mastermind/help.el.txt",
  "meals/help.en.txt",
  "meals/help.el.txt",
  "memory/help.en.txt",
  "memory/help.el.txt",
  "minesweeper/help.en.txt",
  "minesweeper/help.el.txt",
  "minimalism/help.en.txt",
  "minimalism/help.el.txt",
  "mixer/help.en.txt",
  "mixer/help.el.txt",
  "ringtones/help.en.txt",
  "ringtones/help.el.txt",
  "studio/help.en.txt",
  "studio/help.el.txt",
  "studio/demos/studio-trap.orosstudio",
  "studio/demos/studio-laiko.orosstudio",
  "studio/demos/studio-ambient.orosstudio",
  "lyricsync/help.en.txt",
  "lyricsync/help.el.txt",
  "mood/help.en.txt",
  "mood/help.el.txt",
  "diary/help.en.txt",
  "diary/help.el.txt",
  "names/help.en.txt",
  "names/help.el.txt",
  "netizen/help.en.txt",
  "netizen/help.el.txt",
  "nonogram/help.en.txt",
  "nonogram/help.el.txt",
  "passwords/help.en.txt",
  "passwords/help.el.txt",
  "petcare/help.en.txt",
  "petcare/help.el.txt",
  "petworld/help.en.txt",
  "petworld/help.el.txt",
  "pixel/help.en.txt",
  "pixel/help.el.txt",
  "plants/help.en.txt",
  "plants/help.el.txt",
  "podcasts/help.en.txt",
  "podcasts/help.el.txt",
  "music/help.en.txt",
  "music/help.el.txt",
  "pong/help.en.txt",
  "pong/help.el.txt",
  "prompter/help.en.txt",
  "prompter/help.el.txt",
  "qr/help.en.txt",
  "qr/help.el.txt",
  "radio/help.en.txt",
  "radio/help.el.txt",
  "reversi/help.en.txt",
  "reversi/help.el.txt",
  "rps/help.en.txt",
  "rps/help.el.txt",
  "scores/help.en.txt",
  "scores/help.el.txt",
  "shelf/help.en.txt",
  "shelf/help.el.txt",
  "library/help.en.txt",
  "library/help.el.txt",
  "simon/help.en.txt",
  "simon/help.el.txt",
  "slider/help.en.txt",
  "slider/help.el.txt",
  "snake/help.en.txt",
  "snake/help.el.txt",
  "solitaire/help.en.txt",
  "solitaire/help.el.txt",
  "split/help.en.txt",
  "split/help.el.txt",
  "spot/help.en.txt",
  "spot/help.el.txt",
  "storage/help.en.txt",
  "storage/help.el.txt",
  "sudoku/help.en.txt",
  "sudoku/help.el.txt",
  "television/help.en.txt",
  "television/help.el.txt",
  "montage/help.en.txt",
  "montage/help.el.txt",
  "capture/help.en.txt",
  "capture/help.el.txt",
  "tetris/help.en.txt",
  "tetris/help.el.txt",
  "tictactoe/help.en.txt",
  "tictactoe/help.el.txt",
  "timesheet/help.en.txt",
  "timesheet/help.el.txt",
  "invoices/help.en.txt",
  "invoices/help.el.txt",
  "newsletter/help.en.txt",
  "newsletter/help.el.txt",
  "certificates/help.en.txt",
  "certificates/help.el.txt",
  "publish/help.en.txt",
  "publish/help.el.txt",
  "crm/help.en.txt",
  "crm/help.el.txt",
  "travel/help.en.txt",
  "travel/help.el.txt",
  "wallpaper/help.en.txt",
  "wallpaper/help.el.txt",
  "aura/help.en.txt",
  "aura/help.el.txt",
  "photolab/package.js",
  "photolab/help.en.txt",
  "photolab/help.el.txt",
  "whack/help.en.txt",
  "whack/help.el.txt",
  "wordle/help.en.txt",
  "wordle/help.el.txt",
  "wordsearch/help.en.txt",
  "wordsearch/help.el.txt",
  "xeri/help.en.txt",
  "xeri/help.el.txt",
  "realm/help.en.txt",
  "realm/help.el.txt",
  "banner/help.en.txt",
  "banner/help.el.txt",
  "fieldwarden/help.en.txt",
  "fieldwarden/help.el.txt",
  "roots/help.en.txt",
  "roots/help.el.txt",
  "hive/help.en.txt",
  "hive/help.el.txt",
  "lighthouse/help.en.txt",
  "lighthouse/help.el.txt",
  "ridge/help.en.txt",
  "ridge/help.el.txt",
  "maze/help.en.txt",
  "maze/help.el.txt",
  "caravan/help.en.txt",
  "caravan/help.el.txt",
  "orbit/help.en.txt",
  "orbit/help.el.txt",
  "starchart/help.en.txt",
  "starchart/help.el.txt",
  "clockwork/help.en.txt",
  "clockwork/help.el.txt",
  "wayfarers/help.en.txt",
  "wayfarers/help.el.txt",
  "crypt/help.en.txt",
  "crypt/help.el.txt",
  "zen/help.en.txt",
  "zen/help.el.txt",
  "vendor/codemirror/cm-core.min.js",
  "vendor/codemirror/cm-web.min.js",
  "vendor/codemirror/cm-python.min.js",
  "vendor/yaml/yaml.min.js",
  "vendor/codemirror/cm-go.min.js",
  "vendor/codemirror/cm-rust.min.js",
  "vendor/codemirror/cm-cpp.min.js",
  "vendor/codemirror/cm-java.min.js",
  "vendor/codemirror/cm-sql.min.js",
  "vendor/codemirror/cm-yaml.min.js",
  "vendor/codemirror/cm-legacy.min.js",
  "vendor/noto/NotoSans-Bold.ttf",
  "vendor/noto/NotoSans-BoldItalic.ttf",
  "vendor/noto/NotoSans-Italic.ttf",
  "vendor/noto/NotoSans-Regular.ttf",
  "vendor/noto/NotoSansMono-Bold.ttf",
  "vendor/noto/NotoSansMono-Regular.ttf",
  "vendor/noto/NotoSerif-Bold.ttf",
  "vendor/noto/NotoSerif-BoldItalic.ttf",
  "vendor/noto/NotoSerif-Italic.ttf",
  "vendor/noto/NotoSerif-Regular.ttf",
  "writer/search.js",
  "characters/",
  "characters/index.html",
  "characters/search.js",
  "characters/characters.css",
  "characters/characters.js",
  "names/",
  "names/index.html",
  "names/names.css",
  "names/words.js",
  "names/names.js",
  "pixel/",
  "pixel/index.html",
  "pixel/pixel.css",
  "pixel/pixel.js",
  "pixel/import.js",
  "cycle/",
  "cycle/index.html",
  "cycle/search.js",
  "cycle/cycle.css",
  "cycle/cycle.js",
  "cycle/import.js",
  "contacts/",
  "contacts/index.html",
  "contacts/contacts.css",
  "contacts/contacts.js",
  "contacts/search.js",
  "stock/",
  "stock/index.html",
  "stock/search.js",
  "stock/core.js",
  "stock/stock.css",
  "stock/stock.js",
  "stock/import.js",
  "stock/shop.js",
  "stock/consign.js",
  "stock/prices.js",
  "stock/pricelist.js",
  "stock/today.js",
  "garage/",
  "garage/index.html",
  "garage/search.js",
  "garage/core.js",
  "garage/house.js",
  "garage/garage.css",
  "garage/garage.js",
  "garage/import.js",
  "dice/",
  "dice/index.html",
  "dice/dice.css",
  "dice/dice.js",
  "petcare/",
  "petcare/index.html",
  "petcare/search.js",
  "petcare/core.js",
  "petcare/house.js",
  "petcare/petcare.css",
  "petcare/petcare.js",
  "wheel/",
  "wheel/index.html",
  "wheel/core.js",
  "wheel/view.js",
  "wheel/view.css",
  "oracle/",
  "oracle/index.html",
  "oracle/oracle.css",
  "oracle/prophecies.js",
  "oracle/oracle.js",
  "oracle/help.en.txt",
  "oracle/help.el.txt",
  "slides/",
  "slides/index.html",
  "slides/search.js",
  "slides/odp.js",
  "slides/mdimport.js",
  "slides/slides.css",
  "slides/core.js",
  "slides/dk.js",
  "slides/app.js",
  "slides/editor.js",
  "slides/text.js",
  "slides/panels.js",
  "slides/io.js",
  "slides/help.en.txt",
  "slides/help.el.txt",
  "baby/",
  "baby/index.html",
  "baby/search.js",
  "baby/baby.css",
  "baby/core.js",
  "baby/house.js",
  "baby/baby.js",
  "baby/import.js",
  "passwords/",
  "passwords/index.html",
  "passwords/passwords.css",
  "passwords/passwords.js",
  "passwords/pwcore.js",
  "passwords/words-eff.js",
  "passwords/common.js",
  "device/",
  "device/index.html",
  "device/core.js",
  "device/view.js",
  "device/view.css",
  "assistant/",
  "assistant/index.html",
  "assistant/assistant.css",
  "assistant/doctext.js",
  "assistant/core.js",
  "assistant/claudefiles.js",
  "gate/filecopy.js",
  "assistant/imgai.js",
  "assistant/summary.js",
  "assistant/assistant.js",
  "assistant/import.js",
  "assistant/threads.js",
  "assistant/routines.js",
  "assistant/rtplan.js",
  "assistant/rthost.js",
  "assistant/webllm-worker.js",
  "assistant/help.en.txt",
  "assistant/help.el.txt",
  "share/",
  "share/index.html",
  "share/share.css",
  "share/kinds.js",
  "share/send.js",
  "share/view.js",
  "share/relay.js",
  "share/out.js",
  "share/album.js",
  "send/core.js",
  "send/detect.js",
  "send/sheet.js",
  "commands/core.js",
  "commands/bar.js",
  "settings/",
  "settings/index.html",
  "settings/tools.js",
  "settings/health.js",
  "settings/langs.js",
  "settings/settings.css",
  "settings/core.js",
  "settings/report.js",
  "settings/settings.js",
  "settings/translate.js",
  "settings/search.js",
  "settings/fonts.js",
  "settings/fonts.css",
  "settings/screentime.js",
  "settings/screentime.css",
  "settings/help.en.txt",
  "settings/help.el.txt",
  "startpage/",
  "startpage/index.html",
  "startpage/startpage.js",
  "startpage/startpage.css",
  "today/",
  "today/index.html",
  "today/today.css",
  "today/today.js",
  "today/agg.js",
  "today/host.js",
  "today/help.en.txt",
  "today/help.el.txt",
  "automations/",
  "automations/index.html",
  "automations/app.css",
  "automations/app.js",
  "automations/core.js",
  "automations/claude.js",
  "automations/host.js",
  "automations/hookin.js",
  "automations/bridge.js",
  "automations/search.js",
  "automations/help.en.txt",
  "automations/help.el.txt",
  "calendar/occur.js",
  "calendar/zones.js",
  "todo/core.js",
  "quote/core.js",
  "kanban/core.js",
  "contacts/dates.js",
  "contacts/vcard.js",
  "contacts/dav.js",
  "todo/today.js",
  "kanban/today.js",
  "contacts/today.js",
  "contacts/importplan.js",
  "contacts/accounts.js",
  "contacts/oauth-callback.html",
  "contacts/oauth-callback.js",
  "habits/core.js",
  "mail/today.js",
  "meals/today.js",
  "budget/today.js",
  "health/today.js",
  "fitness/today.js",
  "habits/today.js",
  "cycle/core.js",
  "mood/core.js",
  "minimalism/core.js",
  "cycle/today.js",
  "mood/today.js",
  "minimalism/today.js",
  "familytree/today.js",
  "weather/today.js",
  "time/today.js",
  "calendar/today.js",
  "plants/today.js",
  "chores/today.js",
  "petcare/today.js",
  "garage/today.js",
  "travel/today.js",
  "timesheet/today.js",
  "shelf/today.js",
  "water/today.js",
  "baby/today.js",
  "netizen/",
  "netizen/index.html",
  "netizen/netizen.css",
  "netizen/netizen.js",
  "wallpaper/",
  "wallpaper/index.html",
  "wallpaper/art.js",
  "wallpaper/land.js",
  "wallpaper/wxdesk.js",
  "wallpaper/wallpaper.css",
  "wallpaper/wallpaper.js",
  "trees/",
  "trees/index.html",
  "trees/core.js",
  "aura/",
  "aura/index.html",
  "aura/aura.css",
  "aura/core.js",
  "aura/aura.js",
  "photolab/",
  "photolab/index.html",
  "photolab/photolab.css",
  "photolab/core.js",
  "photolab/blendx.js",
  "photolab/tiles.js",
  "photolab/history.js",
  "photolab/select.js",
  "photolab/guides.js",
  "photolab/paint.js",
  "photolab/resample.js",
  "photolab/warp.js",
  "photolab/adjust.js",
  "photolab/filters.js",
  "photolab/store.js",
  "photolab/psd.js",
  "photolab/psdinfo.js",
  "photolab/xcf.js",
  "photolab/ora.js",
  "photolab/xmp.js",
  "photolab/strings.js",
  "photolab/app.js",
  "photolab/view.js",
  "photolab/jobs.js",
  "photolab/worker.js",
  "photolab/tools.js",
  "photolab/ops.js",
  "photolab/lens.js",
  "photolab/lensui.js",
  "photolab/stack.js",
  "photolab/pano.js",
  "photolab/tether.js",
  "photolab/stackui.js",
  "photolab/io.js",
  "photolab/home.js",
  "photolab/panels.js",
  "atelier/",
  "atelier/index.html",
  "atelier/search.js",
  "atelier/atelier.css",
  "atelier/library/icons.js",
  "atelier/presets.js",
  "atelier/templates.js",
  "atelier/ax.js",
  "atelier/blend.js",
  "atelier/vector.js",
  "atelier/svgin.js",
  "atelier/pdfin.js",
  "atelier/canvafx.js",
  "atelier/anim.js",
  "atelier/morph.js",
  "atelier/core.js",
  "atelier/photofx.js",
  "atelier/draw.js",
  "atelier/editor.js",
  "atelier/panels.js",
  "atelier/sources.js",
  "atelier/packs.js",
  "atelier/meaning.js",
  "atelier/check.js",
  "atelier/chat.js",
  "atelier/photoai.js",
  "atelier/graphics.js",
  "atelier/translate.js",
  "atelier/voice.js",
  "atelier/photomeaning.js",
  "atelier/restyle.js",
  "atelier/fonts.js",
  "atelier/brandkit.js",
  "atelier/style.js",
  "atelier/swatches.js",
  "atelier/brand.js",
  "atelier/folders.js",
  "atelier/homefolders.js",
  "atelier/relayout.js",
  "atelier/aitext.js",
  "atelier/cutout.js",
  "atelier/cutout-hq-worker.js",
  "atelier/inpaint.js",
  "atelier/ai.js",
  "atelier/editpic.js",
  "atelier/magic.js",
  "atelier/smartai.js",
  "atelier/smartpick.js",
  "atelier/imagine.js",
  "atelier/magicai.js",
  "atelier/magicdesign.js",
  "atelier/collage.js",
  "atelier/bulk.js",
  "atelier/kit.js",
  "recipes/core.js",
  "recipes/ui.js",
  "recipes/share.js",
  "atelier/recipesteps.js",
  "atelier/recipes.js",
  "atelier/commands.js",
  "atelier/assist.js",
  "atelier/clips.js",
  "atelier/video.js",
  "atelier/gif.js",
  "atelier/gifdec.js",
  "atelier/motion.js",
  "atelier/zip.js",
  "mockups/",
  "mockups/index.html",
  "mockups/mockups.css",
  "mockups/core.js",
  "mockups/print.js",
  "mockups/scene.js",
  "mockups/surface3d.js",
  "mockups/goods/media.js",
  "mockups/goods/media3d.js",
  "mockups/goods/analog.js",
  "mockups/goods/analog3d.js",
  "mockups/goods/small.js",
  "mockups/goods/small3d.js",
  "mockups/goods/home.js",
  "mockups/goods/home3d.js",
  "mockups/goods/cloth.js",
  "mockups/goods/cloth3d.js",
  "mockups/goods/combo.js",
  "mockups/mockups.js",
  "mockups/commands.js",
  "mockups/assist.js",
  "mockups/search.js",
  "mockups/help.en.txt",
  "mockups/help.el.txt",
  "vendor/three/three.module.min.js",
  "vendor/three/three.core.min.js",
  "importkit.js",
  "emptykit.js",
  "emptykit.css",
  "emptykit-ex.js",
  "vizkit.js",
  "audioviz.js",
  "bundle.js",
  "recordpkg.js",
  "habits/package.js",
  "water/package.js",
  "chores/package.js",
  "scores/package.js",
  "cycle/package.js",
  "mood/package.js",
  "calendar/package.js",
  "contacts/package.js",
  "bookmarks/package.js",
  "feeds/package.js",
  "podcasts/package.js",
  "meals/package.js",
  "stickies/package.js",
  "crm/package.js",
  "quote/package.js",
  "timesheet/package.js",
  "stock/package.js",
  "budget/package.js",
  "invoices/package.js",
  "invoices/acctpack.js",
  "invoices/pdfin.js",
  "budget/links.js",
  "budget/shop.js",
  "split/package.js",
  "diary/package.js",
  "health/package.js",
  "fitness/package.js",
  "baby/package.js",
  "petcare/package.js",
  "plants/package.js",
  "garage/package.js",
  "library/package.js",
  "shelf/package.js",
  "signature/package.js",
  "newsletter/package.js",
  "storage/package.js",
  "converter/",
  "converter/index.html",
  "converter/converter.css",
  "converter/registry.js",
  "converter/anyformat.js",
  "converter/core.js",
  "converter/converter.js",
  "converter/office.html",
  "converter/office.js",
  "converter/office.css",
  "converter/help.en.txt",
  "converter/help.el.txt",
  "flashcards/",
  "flashcards/index.html",
  "flashcards/app.css",
  "flashcards/app.js",
  "flashcards/core.js",
  "flashcards/fsrs.js",
  "flashcards/media.js",
  "flashcards/sqlite.js",
  "flashcards/anki.js",
  "flashcards/make.js",
  "flashcards/due.js",
  "flashcards/today.js",
  "flashcards/stats.js",
  "flashcards/package.js",
  "flashcards/convert.js",
  "flashcards/search.js",
  "flashcards/help.en.txt",
  "flashcards/help.el.txt",
  "typing/",
  "typing/index.html",
  "typing/app.css",
  "typing/layouts.js",
  "typing/words.js",
  "typing/course.js",
  "typing/texts.js",
  "typing/core.js",
  "typing/due.js",
  "typing/today.js",
  "typing/search.js",
  "typing/rain.js",
  "typing/app.js",
  "typing/help.en.txt",
  "typing/help.el.txt",
  "scanpdf/",
  "scanpdf/index.html",
  "scanpdf/scanpdf.css",
  "scanpdf/core.js",
  "scanpdf/scan.js",
  "scanpdf/device.js",
  "scanpdf/ocr.js",
  "scanpdf/pdfops.js",
  "scanpdf/sign-core.js",
  "scanpdf/today.js",
  "scanpdf/sign.html",
  "scanpdf/sign.js",
  "scanpdf/sign.css",
  "scanpdf/scanpdf.js",
  "scanpdf/search.js",
  "scanpdf/help.en.txt",
  "scanpdf/help.el.txt",
  "vendor/pdf-lib/pdf-lib.min.js",
  "vendor/pdf-lib/fontkit.umd.min.js",
  "google-import.js",
  "davkit.js",
  "davsync.js",
  "enrich.js",
  "enrichui.js",
  "atelier/pptx.js",
  "atelier/pptxout.js",
  "atelier/canva.js",
  "atelier/canva-callback.html",
  "atelier/canva-callback.js",
  "atelier/io.js",
  "atelier/help.el.txt",
  "atelier/help.en.txt",
  "minimalism/",
  "minimalism/index.html",
  "minimalism/search.js",
  "minimalism/minimalism.css",
  "minimalism/minimalism.js",
  "minimalism/content.js",
  "split/",
  "split/index.html",
  "split/search.js",
  "split/split.css",
  "split/split.js",
  "split/import.js",
  "split/house.js",
  "base/",
  "base/index.html",
  "base/app.css",
  "base/core.js",
  "base/app.js",
  "base/search.js",
  "base/package.js",
  "base/feed.js",
  "base/today.js",
  "base/help.en.txt",
  "base/help.el.txt",
  "spreadsheet/",
  "spreadsheet/index.html",
  "spreadsheet/search.js",
  "spreadsheet/spreadsheet.css",
  "spreadsheet/spreadsheet.js",
  "spreadsheet/sheetimport.js",
  "spreadsheet/convert.js",
  "spreadsheet/platforms.js",
  "podcasts/",
  "podcasts/index.html",
  "podcasts/search.js",
  "podcasts/podcasts.css",
  "podcasts/core.js",
  "podcasts/store.js",
  "podcasts/host.js",
  "podcasts/podcasts.js",
  "music/",
  "music/index.html",
  "music/search.js",
  "music/music.css",
  "music/core.js",
  "music/store.js",
  "music/host.js",
  "music/library.js",
  "music/open.js",
  "music/artists.js",
  "music/lb.js",
  "music/servers.js",
  "music/mixes.js",
  "music/music.js",
  "music/today.js",
  "radio/",
  "radio/index.html",
  "radio/search.js",
  "radio/radio.css",
  "radio/radio.js",
  "radio/import.js",
  "mixer/",
  "mixer/index.html",
  "mixer/mixer.css",
  "mixer/mixer.js",
  "mixer/engine.js",
  "mixer/search.js",
  "ringtones/",
  "ringtones/index.html",
  "ringtones/ringtones.css",
  "ringtones/core.js",
  "ringtones/ringtones.js",
  "ringtones/search.js",
  "studio/",
  "studio/index.html",
  "studio/rhythms.js",
  "studio/pocket.js",
  "studio/pocketcore.js",
  "studio/nullfx/rhythms.json",
  "studio/studio.css",
  "studio/core.js",
  "studio/studio.js",
  "studio/musicxml.js",
  "studio/package.js",
  "studio/commands.js",
  "studio/assist.js",
  "studio/rec.worklet.js",
  "studio/fx.js",
  "studio/remote.js",
  "studio/nullfx/runtime/eel-rt.js",
  "studio/nullfx/runtime/null-fx.js",
  "studio/nullfx/runtime/null-gfx.js",
  "studio/nullfx/runtime/null-node.js",
  "studio/nullfx/runtime/null-render-worker.js",
  "studio/nullfx/runtime/null-render.js",
  "studio/nullfx/runtime/null-state.js",
  "studio/nullfx/runtime/null-worklet.js",
  "studio/nullfx/runtime/sfz2null.js",
  "studio/nullfx/fx/index.json",
  "lyricsync/",
  "lyricsync/index.html",
  "lyricsync/app.css",
  "lyricsync/core.js",
  "lyricsync/formats.js",
  "lyricsync/wave.js",
  "lyricsync/id3.js",
  "lyricsync/align.js",
  "lyricsync/chords.js",
  "lyricsync/sets.js",
  "lyricsync/diagrams.js",
  "lyricsync/sheetpdf.js",
  "lyricsync/app.js",
  "lyricsync/search.js",
  "maps/",
  "maps/index.html",
  "maps/search.js",
  "maps/maps.css",
  "maps/route-core.js",
  "maps/tools-core.js",
  "maps/transit-core.js",
  "maps/transit.js",
  "maps/transit-pack.js",
  "maps/transit-raptor.js",
  "maps/today.js",
  "maps/tt-core.js",
  "maps/tt.js",
  "maps/terrain-core.js",
  "maps/terrain.js",
  "maps/imagery-core.js",
  "maps/imagery.js",
  "maps/imagery-index.json",
  "maps/changes-core.js",
  "maps/osmcheck-core.js",
  "maps/changes.js",
  "maps/deprecated-tags.json",
  "maps/scribbles-core.js",
  "maps/scribbles.js",
  "maps/panoramax-core.js",
  "maps/panoramax.js",
  "maps/trace-core.js",
  "maps/trace.js",
  "maps/tools.js",
  "maps/where.js",
  "maps/planner-core.js",
  "maps/planner.js",
  "maps/fav-core.js",
  "maps/fav.js",
  "maps/hh-core.js",
  "maps/hh.js",
  "maps/discover-core.js",
  "maps/discover.js",
  "maps/maps.js",
  "maps/import.js",
  "maps/import-ui.js",
  "maps/package.js",
  "maps/package-ui.js",
  "maps/osm.js",
  "maps/osm-api.js",
  "maps/notes.js",
  "maps/osm-callback.html",
  "maps/osm-callback.js",
  "maps/poi-core.js",
  "maps/everydoor-core.js",
  "maps/poi.js",
  "maps/entrances.js",
  "maps/presets-data.js",
  "maps/tracks-core.js",
  "maps/follow-core.js",
  "maps/where-core.js",
  "maps/tracks.js",
  "maps/heat-core.js",
  "maps/heat.js",
  "maps/heat-worker.js",
  "maps/quests-core.js",
  "maps/overlays-core.js",
  "maps/quests.js",
  "feeds/",
  "feeds/index.html",
  "feeds/search.js",
  "feeds/feeds.css",
  "feeds/core.js",
  "feeds/sanitize.js",
  "feeds/fetch.js",
  "feeds/extract.js",
  "feeds/feeds.js",
  "feeds/youtube.js",
  "museum/",
  "museum/index.html",
  "museum/museum.css",
  "museum/core.js",
  "museum/museum.js",
  "museum/help.en.txt",
  "museum/help.el.txt",
  "vendor/leaflet.css",
  "vendor/leaflet.js",
  "vendor/mediabunny.min.js",
  "calculator/",
  "calculator/index.html",
  "calculator/calculator.css",
  "calculator/calculator.js",
  "texttools/",
  "texttools/index.html",
  "texttools/texttools.css",
  "texttools/core.js",
  "texttools/texttools.js",
  "texttools/worker.js",
  "translate/engine.js",
  "translate/worker.js",
  "translate/panel.js",
  "units/",
  "units/index.html",
  "units/core.js",
  "units/view.js",
  "units/view.css",
  "units/search.js",
  "stickies/",
  "stickies/index.html",
  "stickies/stickies.css",
  "stickies/core.js",
  "stickies/host.js",
  "links/core.js",
  "links/host.js",
  "gate/gate.js",
  "links/woo.js",
  "links/mydata.js",
  "links/mail.js",
  "links/crm.js",
  "links/todo.js",
  "links/timesheet.js",
  "links/kanban.js",
  "links/bookmarks.js",
  "links/notes.js",
  "links/sheets.js",
  "links/pay.js",
  "stickies/stickies.js",
  "stickies/search.js",
  "stickies/today.js",
  "pad/",
  "pad/index.html",
  "pad/run.js",
  "pad/run.html",
  "pad/runner.js",
  "pad/notebook-core.js",
  "pad/notebook.js",
  "vendor/sqljs/sql-wasm.js",
  "vendor/sqljs/sql-wasm.wasm",
  "vendor/sqljs/LICENSE",
  "pad/git.js",
  "pad/gitfs.js",
  "vendor/isomorphic-git/index.umd.min.js",
  "vendor/isomorphic-git/buffer.min.js",
  "vendor/isomorphic-git/LICENSE",
  "vendor/isomorphic-git/NOTICE",
  "vendor/isomorphic-git/index.umd.min.js.LICENSE.txt",
  "pad/sitecheck.js",
  "pad/app.css",
  "pad/core.js",
  "pad/search.js",
  "pad/eel2.js",
  "pad/app.js",
  "pad/devui.js",
  "pad/devtools.js",
  "pad/regex-worker.js",
  "textcase/",
  "textcase/index.html",
  "textcase/core.js",
  "television/",
  "television/index.html",
  "television/search.js",
  "television/television.css",
  "television/television.js",
  "montage/",
  "montage/index.html",
  "montage/montage.css",
  "montage/core.js",
  "montage/hash.js",
  "montage/gl.js",
  "montage/media.js",
  "montage/player.js",
  "montage/export.js",
  "montage/montage.js",
  "montage/package.js",
  "montage/search.js",
  "montage/commands.js",
  "montage/assist.js",
  "capture/",
  "capture/index.html",
  "capture/app.css",
  "capture/core.js",
  "capture/app.js",
  "memory/",
  "memory/index.html",
  "memory/memory.css",
  "memory/memory.js",
  "connect4/",
  "connect4/index.html",
  "connect4/connect4.css",
  "connect4/connect4.js",
  "dots/",
  "dots/index.html",
  "dots/dots.css",
  "dots/dots.js",
  "tictactoe/",
  "tictactoe/index.html",
  "tictactoe/tictactoe.css",
  "tictactoe/tictactoe.js",
  "simon/",
  "simon/index.html",
  "simon/simon.css",
  "simon/simon.js",
  "slider/",
  "slider/index.html",
  "slider/slider.css",
  "slider/slider.js",
  "lightsout/",
  "lightsout/index.html",
  "lightsout/lightsout.css",
  "lightsout/lightsout.js",
  "petworld/",
  "petworld/index.html",
  "petworld/petworld.css",
  "petworld/petworld.js",
  "whack/",
  "whack/index.html",
  "whack/whack.css",
  "whack/whack.js",
  "snake/",
  "snake/index.html",
  "snake/snake.css",
  "snake/snake.js",
  "g2048/",
  "g2048/index.html",
  "g2048/g2048.css",
  "g2048/g2048.js",
  "scores/",
  "scores/index.html",
  "scores/search.js",
  "scores/scores.css",
  "scores/scores.js",
  "scores/import.js",
  "wordsearch/",
  "wordsearch/index.html",
  "wordsearch/wordsearch.css",
  "wordsearch/wordsearch.js",
  "wordsearch/words-en.js",
  "wordsearch/words-el.js",
  "solitaire/",
  "solitaire/index.html",
  "solitaire/solitaire.css",
  "solitaire/solitaire.js",
  "cardkit/cardkit.js",
  "cardkit/cardkit.css",
  "jigsaw/",
  "jigsaw/index.html",
  "jigsaw/jigsaw.css",
  "jigsaw/jigsaw.js",
  "crossword/",
  "crossword/index.html",
  "crossword/crossword.css",
  "crossword/crossword.js",
  "crossword/import.js",
  "xeri/",
  "xeri/index.html",
  "xeri/xeri.css",
  "xeri/xeri.js",
  "realm/",
  "realm/index.html",
  "realm/realm.css",
  "realm/engine.js",
  "realm/campaign.js",
  "realm/realm.js",
  "banner/",
  "banner/index.html",
  "banner/banner.css",
  "banner/cards.js",
  "banner/engine.js",
  "banner/puzzles.js",
  "banner/banner.js",
  "crypt/",
  "crypt/index.html",
  "crypt/crypt.css",
  "crypt/items.js",
  "crypt/engine.js",
  "crypt/crypt.js",
  "fieldwarden/",
  "fieldwarden/index.html",
  "fieldwarden/fieldwarden.css",
  "fieldwarden/data.js",
  "fieldwarden/engine.js",
  "fieldwarden/fieldwarden.js",
  "roots/",
  "roots/index.html",
  "roots/roots.css",
  "roots/engine.js",
  "roots/roots.js",
  "hive/",
  "hive/index.html",
  "hive/hive.css",
  "hive/engine.js",
  "hive/hive.js",
  "lighthouse/",
  "lighthouse/index.html",
  "lighthouse/lighthouse.css",
  "lighthouse/engine.js",
  "lighthouse/lighthouse.js",
  "ridge/",
  "ridge/index.html",
  "ridge/ridge.css",
  "ridge/engine.js",
  "ridge/ridge.js",
  "maze/",
  "maze/index.html",
  "maze/maze.css",
  "maze/engine.js",
  "maze/maze.js",
  "caravan/",
  "caravan/index.html",
  "caravan/caravan.css",
  "caravan/engine.js",
  "caravan/caravan.js",
  "orbit/",
  "orbit/index.html",
  "orbit/orbit.css",
  "orbit/engine.js",
  "orbit/orbit.js",
  "starchart/",
  "starchart/index.html",
  "starchart/starchart.css",
  "starchart/engine.js",
  "starchart/starchart.js",
  "clockwork/",
  "clockwork/index.html",
  "clockwork/clockwork.css",
  "clockwork/engine.js",
  "clockwork/clockwork.js",
  "wayfarers/",
  "wayfarers/index.html",
  "wayfarers/wayfarers.css",
  "wayfarers/data.js",
  "wayfarers/engine.js",
  "wayfarers/wayfarers.js",
  "wordle/",
  "wordle/index.html",
  "wordle/wordle.css",
  "wordle/wordle.js",
  "wordle/words-en.js",
  "wordle/words-el.js",
  "backgammon/",
  "backgammon/index.html",
  "backgammon/backgammon.css",
  "backgammon/backgammon.js",
  "battleship/",
  "battleship/index.html",
  "battleship/battleship.css",
  "battleship/battleship.js",
  "breakout/",
  "breakout/index.html",
  "breakout/breakout.css",
  "breakout/breakout.js",
  "bubble/",
  "bubble/index.html",
  "bubble/bubble.css",
  "bubble/bubble.js",
  "budget/",
  "budget/index.html",
  "budget/search.js",
  "budget/budget.css",
  "budget/payments.js",
  "budget/budget.js",
  "budget/import.js",
  "budget/feed.js",
  "checkers/",
  "checkers/index.html",
  "checkers/checkers.css",
  "checkers/checkers.js",
  "chess/",
  "chess/index.html",
  "chess/chess.css",
  "chess/chess.js",
  "chess/lichess-callback.html",
  "chess/lichess-callback.js",
  "familytree/",
  "familytree/index.html",
  "familytree/search.js",
  "familytree/familytree.css",
  "familytree/familytree.js",
  "familytree/ft-core.js",
  "familytree/gramps.js",
  "together/",
  "together/index.html",
  "together/app.css",
  "together/core.js",
  "together/house.js",
  "together/app.js",
  "together/search.js",
  "together/today.js",
  "together/help.en.txt",
  "together/help.el.txt",
  "household/",
  "household/index.html",
  "household/app.css",
  "device/screens.js",
  "device/screentime.js",
  "device/breaks-core.js",
  "device/powerat-core.js",
  "household/core.js",
  "household/crypto.js",
  "household/folder.js",
  "household/backup.js",
  "household/recent.js",
  "household/engine.js",
  "household/whole.js",
  "household/share.js",
  "household/group.js",
  "household/today.js",
  "household/app.js",
  "household/search.js",
  "household/help.en.txt",
  "household/help.el.txt",
  "fitness/",
  "fitness/index.html",
  "fitness/search.js",
  "fitness/fitness.css",
  "fitness/core.js",
  "fitness/fitness.js",
  "fitness/import.js",
  "flow/",
  "flow/index.html",
  "flow/flow.css",
  "flow/flow.js",
  "gomoku/",
  "gomoku/index.html",
  "gomoku/gomoku.css",
  "gomoku/gomoku.js",
  "hangman/",
  "hangman/index.html",
  "hangman/hangman.css",
  "hangman/hangman.js",
  "hangman/words-el.js",
  "hangman/words-en.js",
  "hexagon/",
  "hexagon/index.html",
  "hexagon/hexagon.css",
  "hexagon/hexagon.js",
  "mahjong/",
  "mahjong/index.html",
  "mahjong/mahjong.css",
  "mahjong/mahjong.js",
  "mancala/",
  "mancala/index.html",
  "mancala/mancala.css",
  "mancala/mancala.js",
  "mastermind/",
  "mastermind/index.html",
  "mastermind/mastermind.css",
  "mastermind/mastermind.js",
  "minesweeper/",
  "minesweeper/index.html",
  "minesweeper/minesweeper.css",
  "minesweeper/minesweeper.js",
  "nonogram/",
  "nonogram/index.html",
  "nonogram/nonogram.css",
  "nonogram/nonogram.js",
  "pong/",
  "pong/index.html",
  "pong/pong.css",
  "pong/pong.js",
  "reversi/",
  "reversi/index.html",
  "reversi/reversi.css",
  "reversi/reversi.js",
  "rps/",
  "rps/index.html",
  "rps/rps.css",
  "rps/rps.js",
  "spot/",
  "spot/index.html",
  "spot/spot.css",
  "spot/spot.js",
  "sudoku/",
  "sudoku/index.html",
  "sudoku/sudoku.css",
  "sudoku/sudoku.js",
  "sudoku/import.js",
  "tetris/",
  "tetris/index.html",
  "tetris/tetris.css",
  "tetris/tetris.js",
  "travel/",
  "travel/index.html",
  "travel/search.js",
  "travel/travel.css",
  "travel/travel.js",
  "travel/package.js",
  "travel/import.js",
  "travel/core.js",
  "assistant/edits.js",
  "assistant/create.js",
  "assistant/additems.js",
  "assistant/edits2.js",
  "assistant/edits3.js",
  "assistant/edits4.js",
  "assistant/fileops.js",
  "assistant/shop.js",
  "assistant/additems2.js",
  "assistant/additems3.js",
  "assistant/links.js",
  "atelier/objects.js",
  "atelier/objui.js",
  "atelier/pdfout.js",
  "atelier/webout.js",
  "atelier/templates-more.js",
  "atelier/templates-sets.js",
  "bookmarks/core.js",
  "budget/bank.js",
  "budget/bankui.js",
  "budget/bankapi.js",
  "budget/match.js",
  "budget/banklive.js",
  "budget/bankback.html",
  "budget/bankback.js",
  "budget/plan.js",
  "budget/planui.js",
  "budget/overview.js",
  "budget/overviewui.js",
  "budget/insights.js",
  "budget/insightsui.js",
  "budget/budgets.js",
  "budget/budgetsui.js",
  "budget/caticons.js",
  "budget/loans.js",
  "budget/invest.js",
  "budget/loansui.js",
  "budget/keypad.js",
  "calculator/core.js",
  "calculator/search.js",
  "calendar/free.js",
  "calendar/guests.js",
  "calendar/guestsui.js",
  "calendar/rsvp.html",
  "calendar/rsvp.js",
  "calendar/rsvp.css",
  "calendar/quickadd.js",
  "calendar/subs.js",
  "calendar/feedcolors.js",
  "calendar/house.js",
  "calendar/dav.js",
  "chores/house.js",
  "plants/house.js",
  "certificates/sign.js",
  "certificates/verify.css",
  "certificates/verify.html",
  "certificates/verify.js",
  "chess/openings-data.js",
  "chess/puzzles-pack.js",
  "chess/puzzles-lichess.js",
  "chess/train.js",
  "contacts/cardtext.js",
  "contacts/csvmap.js",
  "contacts/keep.js",
  "contacts/merge.js",
  "diary/journal.js",
  "feeds/ai.js",
  "feeds/sources.js",
  "feeds/today.js",
  "files/files-core.js",
  "files/docs-ask.js",
  "files/aiarchive.js",
  "fitness/gps-core.js",
  "fitness/plan-core.js",
  "fitness/wger.js",
  "fitness/reps-core.js",
  "fitness/camera.js",
  "gamecenter/",
  "gamecenter/challenge.js",
  "gamecenter/core.js",
  "gamecenter/pcgames.js",
  "gamecenter/gamecenter.css",
  "gamecenter/gamecenter.js",
  "gamecenter/host.js",
  "gamecenter/index.html",
  "gamecenter/today.js",
  "discover/core.js",
  "discover/host.js",
  "gamekit/daily.js",
  "gamekit/resume.js",
  "gamekit/layout.css",
  "gamekit/haptics.js",
  "gamekit/extras.js",
  "gamekit/gamepad.js",
  "gamekit/palette.js",
  "gamekit/palette.css",
  "garage/logbook.js",
  "garage/receipt.js",
  "habits/model.js",
  "habits/steps.js",
  "kanban/model.js",
  "kanban/tools.js",
  "layout/merge.js",
  "layout/mergeui.js",
  "layout/cover.js",
  "layout/recipesteps.js",
  "layout/recipes.js",
  "layout/commands.js",
  "layout/pro.js",
  "layout/proassist.js",
  "layout/bleedfill.js",
  "layout/assist.js",
  "library/catalog.js",
  "library/opds.js",
  "mail/feed.js",
  "mail/pgp.js",
  "mail/pgpmime.js",
  "mail/snooze.js",
  "mail/unsub.js",
  "maps/offline-core.js",
  "maps/offline.js",
  "maps/index-worker.js",
  "maps/trails-core.js",
  "maps/trails.js",
  "maps/trails-tab.js",
  "maps/outdoor-core.js",
  "maps/outdoor.js",
  "maps/offroute-core.js",
  "maps/offroute.js",
  "meals/import.js",
  "meals/nutrition.js",
  "meals/pantry.js",
  "meals/house.js",
  "montage/asr.js",
  "montage/vad.js",
  "montage/listen.js",
  "montage/denoise.js",
  "montage/reframe.js",
  "montage/multicam.js",
  "mood/vocab.js",
  "notes/md.js",
  "notes/voice-core.js",
  "notes/voice.js",
  "notes/import.js",
  "passwords/kdbx.js",
  "passwords/pmapp.js",
  "passwords/pmcore.js",
  "passwords/pmkinds.js",
  "passwords/pmcrypto.js",
  "passwords/import.js",
  "passwords/otpexport.js",
  "passwords/afindex.js",
  "passwords/pmdue.js",
  "passwords/today.js",
  "photolab/batch.js",
  "photolab/batchcore.js",
  "photolab/recipesteps.js",
  "photolab/recipes.js",
  "photolab/search.js",
  "studio/search.js",
  "photolab/commands.js",
  "photolab/assist.js",
  "photolab/aiedit.js",
  "photolab/smart.js",
  "slides/commands.js",
  "slides/assist.js",
  "photolab/raw.js",
  "photolab/subject.js",
  "photolab/upscale.js",
  "photolab/upscale-worker.js",
  "photolab/enlarge.js",
  "photolab/portrait.js",
  "photolab/faces.js",
  "plants/identify.js",
  "podcasts/gpodder.js",
  "qr/qr-bulk.js",
  "qr/qr-scan.js",
  "quote/accept-core.js",
  "quote/accept.css",
  "quote/accept.html",
  "quote/accept.js",
  "radio/tools.js",
  "remote-play.js",
  "cast.js",
  "imgmeta.js",
  "imgenc.js",
  "localtools.js",
  "slides/anim.js",
  "slides/objects.js",
  "slides/pptx.js",
  "slides/remote.js",
  "spreadsheet/functions.js",
  "spreadsheet/sheetkit.js",
  "spreadsheet/commands.js",
  "spreadsheet/assist.js",
  "stock/pos-core.js",
  "stock/pos.js",
  "storage/core.js",
  "studio/encode.js",
  "studio/meter.js",
  "studio/meter.worklet.js",
  "studio/flac.js",
  "studio/aac.js",
  "studio/mp4.js",
  "studio/stems.js",
  "studio/stems.worker.js",
  "studio/tomidi.js",
  "studio/tomidi.worker.js",
  "voiceclean.js",
  "voiceclean.worker.js",
  "studio/podcast.js",
  "studio/ghpages.js",
  "studio/davpub.js",
  "studio/podcastui.js",
  "studio/fxchain.worklet.js",
  "studio/loops.js",
  "studio/midi.js",
  "studio/bridge.js",
  "studio/sfz.js",
  "studio/sounds.js",
  "studio/notes.js",
  "studio/roll.js",
  "studio/rpp.js",
  "studio/stretch.js",
  "studio/spectral.js",
  "vendor/signalsmith-stretch/SignalsmithStretch.js",
  "studio/mixer.js",
  "studio/fxbrowser.js",
  "studio/tunedsp.js",
  "studio/tune.js",
  "studio/tune.worker.js",
  "studio/brlive.js",
  "studio/sf2.js",
  "studio/transient.js",
  "studio/compose.js",
  "studio/theory.js",
  "studio/autosample.js",
  "studio/solo.html",
  "studio/manifest.webmanifest",
  "television/core.js",
  "television/vod.js",
  "television/films.js",
  "time/cities.js",
  "time/clock-core.js",
  "today/layout.js",
  "today/tips.js",
  "today/signal.js",
  "today/attn.js",
  "today/ext.js",
  "today/bench.js",
  "today/village.js",
  "today/dayline.js",
  "today/cash.js",
  "today/office.js",
  "today/skin.js",
  "today/vskin.js",
  "today/vskin.css",
  "todo/model.js",
  "todo/vtodo.js",
  "todo/dav.js",
  "todo/house.js",
  "travel/booking.js",
  "vendor/hash-wasm/argon2.umd.min.js",
  "vendor/jsqr/jsQR.js",
  "vendor/fzstd/fzstd.umd.js",
  "vendor/brotli/brotli.min.js",
  "vendor/polygon-clipping/polygon-clipping.umd.min.js",
  "vendor/openpgp/openpgp.min.js",
  "weather/core.js",
  "weather/days.js",
  "weather/rainmap-core.js",
  "weather/rainmap.js",
  "writer/core.js",
  "writer/merge.js",
  "writer/spell-worker.js",
  "writer/spell.js",
  "writer/track.js",
  "writer/commands.js",
  "writer/assist.js",
  "writer/catcore.js",
  "writer/catstore.js",
  "writer/cattm.js",
  "writer/catqa.js",
  "writer/catdocx.js",
  "writer/catxlf.js",
  "writer/catmt.js",
  "writer/cat.js",
  "writer/fonts.js",
  "vendor/jspdf.umd.min.js",
  "vendor/xlsx.full.min.js",
  "vendor/hls.light.min.js",
  "vendor/pdfjs/pdf.min.js",
  "vendor/pdfjs/pdf.worker.min.js",
  "vendor/NotoSans-Regular.ttf",
  "fonts/nunito-regular.woff2",
  "fonts/nunito-medium.woff2",
  "fonts/nunito-semibold.woff2",
  "fonts/nunito-bold.woff2",
  "fonts/nunito-extrabold.woff2",
  "fonts/mplusrounded-greek-regular.woff2",
  "fonts/mplusrounded-greek-medium.woff2",
  "fonts/mplusrounded-greek-bold.woff2",
  "fonts/mplusrounded-greek-extrabold.woff2"
];

// SW-U1: every release used to download the WHOLE precache again
// (1,658 files, 46 MB in 3.19.00), all at once, even though a release
// changes a handful of them. On a phone that meant a 46 MB download per
// release, and it competed with the page for the network: after a
// release orOS took many seconds to show its desktop. Now a file whose
// content did not change is copied from the previous release's cache.
// PRECACHE_HASH is written by the release stamp (stamp-assets.js) on main
// (same pass as CACHE_VERSION): the first 16 hex digits of the SHA-256
// of each file, keyed by its PRECACHE_URLS entry. The old copy is
// hashed here before it is reused, so a stale or wrong copy (or a stale
// table) only costs a download, never serves old code. No table, no
// entry, no previous cache or no crypto: the file is downloaded as
// before.
var PRECACHE_HASH = {"./":"3c524147d1e22ec1","./index.html":"3c524147d1e22ec1","./style.css":"0f5dad6332e95587","./fonts.css":"a65304850f8cc654","./search.js":"d3c8fa7aceab1cb4","tools.json":"037ba084e5ac4057","byhand.json":"880443a9ba54f81c","./shell.js":"842e56ea933e4929","./packs.js":"f601b4c55b05a99d","./langs.js":"c7a70a76cb65713c","./packs.json":"eb42c5b3331b97f1","./sync.js":"00e144f8e380e368","./fs.js":"c9e2833679662f4d","./dialogs.js":"f8f35595ec2e5ec0","./pcdialog.js":"b164ed24fbe921cb","./notifications.js":"265a9a1b168dede2","./pet.css":"70720c9a20b5047f","./iconpacks.css":"9a9a41800b488071","./pet.js":"92031c614532e7ec","./pet-cat.js":"7117b7821c25db44","./launcher.js":"5389f66114eaeaa7","./quickmenu.js":"1d8b48990fb1279a","./profiles.js":"f7087d3de2dc3288","./seasonal.js":"d4044319f21ad4c9","./osk.js":"b9ff17912f0360d7","./qsettings.js":"6b8e79b14c916235","./widgets.js":"d808cd1c8fd8d9d7","./widgets-claude.js":"0ac3d64dcdc77981","./nightlight.js":"f098aaaeb08d3a72","./a11yfx.js":"500d55e06aa9a7e4","./voicecmd.js":"13e6d22cd644e615","./magnifier.js":"9fb21f4e535b721a","./glass.js":"d4f3a3b34fdbee37","./smartbar.js":"36d819201f112691","./smartbar-apps.js":"71e5eff28c2a8bbd","./aiquota.js":"e9b73969c887ab39","./smartbar-live.js":"e3de2195d1be9b62","./screenrec.js":"7c6b54b4d71122a7","./modelfetch.js":"c5f1b9e17cf0aa53","./semantic-core.js":"288b06bc5d6b450c","./semantic.js":"dfa18075b93b8e73","./semantic-worker.js":"ba9224dc87703832","./smartbar-island.js":"b823dee0f6621926","./cliphist.js":"f17cb3920b6eb1cf","./pocket.js":"b1297045fd52fe47","./focus/core.js":"117f1c931704c2ca","./readaloud.js":"4b035d7bbd21ee39","voicekit/voicekit.js":"2dafcfa99501a50b","voicekit/worker.js":"614c568d94ed9b46","voicekit/greek.js":"3255c85f0e0db53f","voicekit/german.js":"68eaacd5b954316b","voicekit/spanish.js":"8ced60816e30dfd9","voicekit/italian.js":"4fceabab9e7088b1","voicekit/portuguese.js":"4f484e2265789dbd","voicekit/romanian.js":"1d28991f8817bc52","voicekit/finnish.js":"fbab3b06b4ba620c","voicekit/hungarian.js":"4c81deb9d324b50e","voicekit/czech.js":"4a926534d5d6da48","voicekit/polish.js":"228f0688b813b5ff","voicekit/albanian.js":"86e4e4d90511f7e0","voicekit/english.js":"2eb2da040cac5a37","voicekit/kokoro.js":"16910f21b2c30405","./continue.js":"79117050273fde0c","./textrepl.js":"a13a734a5b03c92a","./emoji.js":"f1147e307b76ebaa","emoji/data.js":"6904de47fc4988d6","./fileopen.js":"86e703fbe4bbfec3","./phone.js":"9e15523f04f5cd57","./webpush.js":"59ca55cf8e91c74e","./vault.js":"1787d9d1b144fde8","./remote-link.js":"ae908e04404965aa","./pair.js":"0358ca0c48c520c8","./i18n.js":"a6fdfce728824c64","./audiotabs.js":"950b7f46658db504","./nowplaying.js":"68dbf098c401d2f3","./pickers.js":"52f0ae973252ceb0","./pickers.css":"707a0e33faf1d27c","./pickers-ui.js":"c063c7f0d9db8d3a","./pickers-ui.css":"9b2e58c874917af3","./ocrkit.js":"79521798c8327353","./facekit.js":"a6ea257c1caeadcc","./ocrkit-ui.js":"b6a742f2478575c9","./ocrkit-ui.css":"5a7b4034efc0248a","./diag.js":"7a85648fb98b9fb0","./i18n-tables.js":"a608a78eae1dd5f4","./translations.js":"9e4e5e672e14d03d","./lock.js":"ef969426632957dc","./apps.json":"64369b8e57813cb8","./manifest.webmanifest":"1e107c0a680cb93d","./icon.svg":"4825463eacb6f0eb","./icons/icon-192.png":"4630cba28e0c8737","./icons/icon-512.png":"f0f49665b9bbe0af","./icons/icon-maskable-192.png":"de56ba1e9fe1431e","./icons/icon-maskable-512.png":"34c2daf2f56189de","./solo.js":"9439c66ccc4e35a8","./uifont.js":"5bf3c1326a918574","notes/solo.html":"bb72d085c5fbd236","notes/manifest.webmanifest":"350b22032589d79a","calendar/solo.html":"475c926138e88d64","calendar/manifest.webmanifest":"71290151dc81e76b","bookmarks/solo.html":"2c4d20c82535490d","bookmarks/manifest.webmanifest":"7f2835755cbea0a3","todo/solo.html":"19a8bec5794878d2","todo/manifest.webmanifest":"6f744e2238417763","contacts/solo.html":"8ed86b4cb1f1a075","contacts/manifest.webmanifest":"eb68b9f0953fe6af","writer/solo.html":"10a8da7e410a4394","writer/manifest.webmanifest":"af0485647923ff45","spreadsheet/solo.html":"6725690cd5e76eb9","spreadsheet/manifest.webmanifest":"4947525a6ea8e45a","kanban/solo.html":"a9933eeb47453ee6","kanban/manifest.webmanifest":"898ef646f4488bb7","mindmap/solo.html":"6cff6e0945eefb82","mindmap/manifest.webmanifest":"c13f7c0be944a835","wiki/solo.html":"fca02c3f6ce58df6","wiki/manifest.webmanifest":"904aa13d4b15c524","slides/solo.html":"9045a50862cdd8f8","slides/manifest.webmanifest":"76ddca68ab6dcdb5","passwords/solo.html":"32b6ebbca125b134","passwords/manifest.webmanifest":"04fbb54f14a60159","budget/solo.html":"fcdfd70d99f8d78a","budget/manifest.webmanifest":"f98c8024e129129f","habits/solo.html":"2a4bcdeabd8733ce","habits/manifest.webmanifest":"6f75031b5daca947","water/solo.html":"5f496bb37a41534c","water/manifest.webmanifest":"6d75c2dfcbcb3c56","diary/solo.html":"105be6440eeb8283","diary/manifest.webmanifest":"791fba93d7e30a65","mood/solo.html":"76d539127f857a40","mood/manifest.webmanifest":"0358c0b55b5ff84c","fitness/solo.html":"73357ba473018c65","fitness/manifest.webmanifest":"316ef568ae171982","health/solo.html":"d00f96037af624ce","health/manifest.webmanifest":"a9ec5adf12840509","cycle/solo.html":"282fce0c40a67015","cycle/manifest.webmanifest":"f79a574b6c058bc4","calculator/solo.html":"3cc99f7d7d850b5d","calculator/manifest.webmanifest":"c8de03dbd54331c4","time/solo.html":"7c3af51b183be2b8","time/manifest.webmanifest":"13408b4f11469a2e","weather/solo.html":"8e2242857a533f9a","weather/manifest.webmanifest":"a376a1adaae97b1d","today/solo.html":"e2021dd1d8db728f","today/manifest.webmanifest":"f6e1e8ca713756e8","maps/solo.html":"9b93e62f0253d1c2","maps/manifest.webmanifest":"15f2d8e3306f385a","feeds/solo.html":"2ae026cea1bb2d44","feeds/manifest.webmanifest":"f30abef123d4f35c","mail/solo.html":"ad05926d6bd77fc3","mail/manifest.webmanifest":"379b197c779a7082","files/solo.html":"c3ad7569aea49c7e","files/manifest.webmanifest":"eae7ec2fb808816d","podcasts/solo.html":"a3ab4ffa4f021198","podcasts/manifest.webmanifest":"7b2984ee788f6f01","radio/solo.html":"d54fa85c7964126a","radio/manifest.webmanifest":"44913b2b3649745e","music/solo.html":"4e3b4e13ba645943","music/manifest.webmanifest":"da5c8b8b14d4a747","photolab/solo.html":"2a792d57bbb9d347","photolab/manifest.webmanifest":"c52be905a74cb477","invoices/solo.html":"3e0f1b198c5aae94","invoices/manifest.webmanifest":"03a35b62c030d3c0","transfer/solo.html":"9c6370b891e67cbe","transfer/manifest.webmanifest":"1f17ae1403f5fac7","scanpdf/solo.html":"c85ea00d8bb48d65","scanpdf/manifest.webmanifest":"f85900cb9c368dda","shop/":"32b471af3eb8a5ca","shop/index.html":"32b471af3eb8a5ca","shop/change.js":"e14724cfda2a4fe4","shop/app.css":"ec22d4de571d5dc1","shop/app.js":"c9ea42c3853f1b78","shop/core.js":"7fe17edbddc30d56","shop/search.js":"7b903f84bddf2ec9","shop/today.js":"b480e051e4b87b2d","shop/help.en.txt":"a8d17b79dbc05ce7","shop/help.el.txt":"6349737f9350703a","stock/solo.html":"d0170d8d5817c1d1","stock/manifest.webmanifest":"9e33c12ff9711d6c","forms/solo.html":"668c19dd14e64135","forms/manifest.webmanifest":"f6fddedbb68d7cbb","library/solo.html":"de8425e40200ce4d","library/manifest.webmanifest":"76dbbeeb5afc7afc","base/solo.html":"1502c55d6972ee10","base/manifest.webmanifest":"d06494f07d55ca43","assistant/solo.html":"1b425716a3f4ed7c","assistant/manifest.webmanifest":"a144b44d5150ff3e","crm/solo.html":"9e4bb5c71ff7633a","crm/manifest.webmanifest":"ae21ce85af347572","timesheet/solo.html":"4b9e566cbe37fb7f","timesheet/manifest.webmanifest":"6b1f58c430796188","gamecenter/solo.html":"600b90bcaa99ef54","gamecenter/manifest.webmanifest":"7698af72b0fc175f","icons/solo/notes.svg":"0a256b46eb0d9f69","icons/solo/notes-192.png":"512b5c44e8b64b1c","icons/solo/notes-512.png":"ea7e9961d67bc261","icons/solo/notes-maskable-512.png":"903a79de59bf7a97","icons/solo/calendar.svg":"b0fe8b94257aff97","icons/solo/calendar-192.png":"30d42fa2d8dff6e6","icons/solo/calendar-512.png":"ac407bc09c6ca8e4","icons/solo/calendar-maskable-512.png":"4220feec36b30f24","icons/solo/bookmarks.svg":"eb8b3c8db4aca859","icons/solo/bookmarks-192.png":"2d93446a86a2b8ec","icons/solo/bookmarks-512.png":"5c79046d12efa427","icons/solo/bookmarks-maskable-512.png":"dc3e1956f8adaa4b","icons/solo/todo.svg":"9cb8ad0f4e35c959","icons/solo/todo-192.png":"f29c2f5506e9b625","icons/solo/todo-512.png":"fb6c0e61b5845059","icons/solo/todo-maskable-512.png":"128274aa7d8732ef","icons/solo/contacts.svg":"4a999cf73e182a23","icons/solo/contacts-192.png":"1397b8e26d84d915","icons/solo/contacts-512.png":"3793b8f35c564d10","icons/solo/contacts-maskable-512.png":"ce22d952b94be164","icons/solo/writer.svg":"26ffb02fbd0d9ac8","icons/solo/writer-192.png":"6757e6507c90138c","icons/solo/writer-512.png":"9fda30911c8948b0","icons/solo/writer-maskable-512.png":"7476a73a474af5c3","icons/solo/spreadsheet.svg":"e6d24e1db0bd87ab","icons/solo/spreadsheet-192.png":"12773f1aee654951","icons/solo/spreadsheet-512.png":"e31a2e51b3ac44a8","icons/solo/spreadsheet-maskable-512.png":"bec16ee6a8275a13","icons/solo/kanban.svg":"3b139b994e5b519d","icons/solo/kanban-192.png":"5fa41428e275ec02","icons/solo/kanban-512.png":"0f47f49c6efea1a5","icons/solo/kanban-maskable-512.png":"ecd8ae5e60cab24c","icons/solo/mindmap.svg":"d55132e8170d3f7f","icons/solo/mindmap-192.png":"dcabb12139f75ee9","icons/solo/mindmap-512.png":"1b3c2aea54c932f6","icons/solo/mindmap-maskable-512.png":"4f8f6e9e808dbc7f","icons/solo/wiki.svg":"1403a7f8c23f911d","icons/solo/wiki-192.png":"40a1a4bfda94171f","icons/solo/wiki-512.png":"c2e1063281ccbf0c","icons/solo/wiki-maskable-512.png":"a6defe3cb04434cb","icons/solo/slides.svg":"7e08d6136491757a","icons/solo/slides-192.png":"47033b8bb61331bb","icons/solo/slides-512.png":"2a075a07a46b4d13","icons/solo/slides-maskable-512.png":"48efddd00445f62e","icons/solo/passwords.svg":"822ecb069f070ab9","icons/solo/passwords-192.png":"f8a8c48eb8fd1b0d","icons/solo/passwords-512.png":"49d6a7df99250be4","icons/solo/passwords-maskable-512.png":"6fab6cca2722d9f3","icons/solo/budget.svg":"35dc1898781536f9","icons/solo/budget-192.png":"ea0651865fe6155a","icons/solo/budget-512.png":"6daa3d92d446c739","icons/solo/budget-maskable-512.png":"da3e24d7f8eece1e","icons/solo/habits.svg":"2c119601ca3bce88","icons/solo/habits-192.png":"a7ed2f02ee66703d","icons/solo/habits-512.png":"1a25e9931fd16733","icons/solo/habits-maskable-512.png":"81c4b1d4f1729a74","icons/solo/water.svg":"33c189f1da44cd18","icons/solo/water-192.png":"d2d2f8ee78308afb","icons/solo/water-512.png":"546317bc607a30d4","icons/solo/water-maskable-512.png":"3cb30c4cecc75e65","icons/solo/diary.svg":"368e072df3103213","icons/solo/diary-192.png":"acef8b7075082c78","icons/solo/diary-512.png":"a58295440d23e637","icons/solo/diary-maskable-512.png":"8e8edea78af26ebf","icons/solo/mood.svg":"231a230c9e417e65","icons/solo/mood-192.png":"c6ed5bb26e0472ab","icons/solo/mood-512.png":"5dea0077ca8a9ace","icons/solo/mood-maskable-512.png":"63f479a335f2144c","icons/solo/fitness.svg":"64cce1b940d97566","icons/solo/fitness-192.png":"5644eefbd5e172cd","icons/solo/fitness-512.png":"763cfed654817724","icons/solo/fitness-maskable-512.png":"6719c52bee3c89b9","icons/solo/health.svg":"65d5a3d7ea10cb56","icons/solo/health-192.png":"88b1fcaa6d2bc157","icons/solo/health-512.png":"2e23c5337492bfde","icons/solo/health-maskable-512.png":"88280b224c271532","icons/solo/cycle.svg":"6aca2878ebfc220a","icons/solo/cycle-192.png":"3fa75a3019195439","icons/solo/cycle-512.png":"4f34f7987486b81d","icons/solo/cycle-maskable-512.png":"7ba99727c213e677","icons/solo/calculator.svg":"7b270cc7a4fced69","icons/solo/calculator-192.png":"d8153dfb19676acb","icons/solo/calculator-512.png":"8ba3e9c635790230","icons/solo/calculator-maskable-512.png":"35e7280ede20617f","icons/solo/time.svg":"972717376fae4b6d","icons/solo/time-192.png":"0d72c6f2eaaf408d","icons/solo/time-512.png":"35b64980b7c57376","icons/solo/time-maskable-512.png":"2ede1a888926621f","icons/solo/weather.svg":"9fa45084b17a8ea0","icons/solo/weather-192.png":"b539133f98982a80","icons/solo/weather-512.png":"545105390541bd23","icons/solo/weather-maskable-512.png":"ac96b12669e620ef","icons/solo/today.svg":"ea537086467a3711","icons/solo/today-192.png":"884e88c3ec49fe07","icons/solo/today-512.png":"c5276634016a9741","icons/solo/today-maskable-512.png":"254518b0c294e5dc","icons/solo/maps.svg":"7d624ecf92af5304","icons/solo/maps-192.png":"bfb3a07aacfe98e4","icons/solo/maps-512.png":"5f35615000c112d3","icons/solo/maps-maskable-512.png":"dd3a9628ec96bae6","icons/solo/feeds.svg":"5f96cd826ff6f54f","icons/solo/feeds-192.png":"ff4f6b7d85ec4a10","icons/solo/feeds-512.png":"7d63a3cb2e18081e","icons/solo/feeds-maskable-512.png":"866e1cbb6fbac510","icons/solo/mail.svg":"b68682641aa032af","icons/solo/mail-192.png":"4e93561d5f3b526e","icons/solo/mail-512.png":"b89a9cc40e340ec0","icons/solo/mail-maskable-512.png":"1b1efb6c0b6eeed1","icons/solo/files.svg":"8195afdbecffd95c","icons/solo/files-192.png":"5fd5df3e57be40bf","icons/solo/files-512.png":"6d560f6ed3fcda67","icons/solo/files-maskable-512.png":"21ab3b748d49562f","icons/solo/podcasts.svg":"d9f6c8b6279a0d16","icons/solo/podcasts-192.png":"acd9679c14a35437","icons/solo/podcasts-512.png":"543ff786ed0fb8f7","icons/solo/podcasts-maskable-512.png":"41e99fadca00b8fe","icons/solo/radio.svg":"dd40a13c4d033cae","icons/solo/radio-192.png":"114252f22ca86003","icons/solo/radio-512.png":"29ce1f02b12d02b0","icons/solo/radio-maskable-512.png":"70b9dcb6d048d281","icons/solo/music.svg":"6a3a39829551b570","icons/solo/music-192.png":"0774e9960d4e2742","icons/solo/music-512.png":"efdbbb063a7a49e5","icons/solo/music-maskable-512.png":"2fde197bb19445e7","icons/solo/photolab.svg":"db058eb7d42dd94b","icons/solo/photolab-192.png":"6e4c873dd64eac67","icons/solo/photolab-512.png":"a4e7f5a314d2047c","icons/solo/photolab-maskable-512.png":"f382647648292be1","icons/solo/invoices.svg":"49036fc32a5ef182","icons/solo/invoices-192.png":"4b7e66707c06e933","icons/solo/invoices-512.png":"6ffd5af4d75f44b9","icons/solo/invoices-maskable-512.png":"96336339c4699731","icons/solo/transfer.svg":"43ca105a81ce10da","icons/solo/transfer-192.png":"cf0085f3345d0bf3","icons/solo/transfer-512.png":"1db321e145b1d650","icons/solo/transfer-maskable-512.png":"36a966751f922c6b","icons/solo/scanpdf.svg":"902e7af8bb9ad976","icons/solo/scanpdf-192.png":"27f3f65b6f40ec8a","icons/solo/scanpdf-512.png":"4d52f4b9068678c4","icons/solo/scanpdf-maskable-512.png":"dc28379962197d18","icons/solo/stock.svg":"5cd4e54fff971c4b","icons/solo/stock-192.png":"87ce553f9a60e569","icons/solo/stock-512.png":"f64a07135eea469f","icons/solo/stock-maskable-512.png":"dec8b28275e25f28","icons/solo/forms.svg":"e30bfde2de6de3fb","icons/solo/forms-192.png":"b51baad96dec4152","icons/solo/forms-512.png":"eb51853f6b653289","icons/solo/forms-maskable-512.png":"108c8a43557a9d48","icons/solo/library.svg":"f6ce36c8245a07fa","icons/solo/library-192.png":"0315375d68237611","icons/solo/library-512.png":"dc55f28081a51305","icons/solo/library-maskable-512.png":"cef78e5b2b45cdaa","icons/solo/base.svg":"3e3058a00365083b","icons/solo/base-192.png":"04d4755462df4c7e","icons/solo/base-512.png":"25cbb7febd55d668","icons/solo/base-maskable-512.png":"82b54a63fa964961","icons/solo/assistant.svg":"970da27bb0813f21","icons/solo/assistant-192.png":"0d19bd6fde8b79f3","icons/solo/assistant-512.png":"31484082c5af8b6b","icons/solo/assistant-maskable-512.png":"93ca076e71fa4e63","icons/solo/crm.svg":"10f69bbd5ccb0c2f","icons/solo/crm-192.png":"e6dd60322b2878a8","icons/solo/crm-512.png":"0b226ec9d552e973","icons/solo/crm-maskable-512.png":"44c9a5ed2e7af687","icons/solo/timesheet.svg":"06976a7b043ed9d0","icons/solo/timesheet-192.png":"9e87a7edd6198165","icons/solo/timesheet-512.png":"ea28ec493d834cf8","icons/solo/timesheet-maskable-512.png":"9d393ec08afa3bc4","icons/solo/gamecenter.svg":"7a7ba230c2eab317","icons/solo/gamecenter-192.png":"5763dbe4874de9cc","icons/solo/gamecenter-512.png":"411738c910781634","icons/solo/gamecenter-maskable-512.png":"e858c4aad9b69a96","icons/solo/studio.svg":"0bc8e2dd3364c8d9","icons/solo/studio-192.png":"1b1ec65e66c13375","icons/solo/studio-512.png":"5fafcd92d8fbc8f1","icons/solo/studio-maskable-512.png":"1834a35b688d30ad","todo/":"4216ef4eb7ea7b3b","todo/index.html":"4216ef4eb7ea7b3b","todo/todo.css":"2ebb53d29fa8ff35","todo/todo.js":"f274d429d163cdd6","todo/import.js":"702430dc44769c63","todo/fromtext.js":"aaa9d7e0bbbb495f","todo/gtasks.js":"cc9d283a7028f5b3","todo/search.js":"f50e0b73a1137eda","todo/platforms.js":"fa91daca6a9ac22b","todo/package.js":"b500c682a8a1a9c3","kanban/":"8ab4dd3a863535a9","kanban/index.html":"8ab4dd3a863535a9","kanban/kanban.css":"d666f3fa64244035","kanban/kanban.js":"705b787c2f3d7e35","kanban/import.js":"86efc9064e14b156","mindmap/":"417457db49f9e5cb","mindmap/index.html":"417457db49f9e5cb","mindmap/search.js":"e74f00ed95795de6","mindmap/mindmap.css":"1f6f687989ece379","mindmap/mm-core.js":"1ebfc597b9b4da07","mindmap/mm-import.js":"159039d1828a3bc7","mindmap/mindmap.js":"17ed22d83394b037","mindmap/commands.js":"2a51b0e90b83d972","mindmap/assist.js":"45e107a2863227d9","mindmap/help.en.txt":"564c18d2c47877b3","mindmap/help.el.txt":"f04edd516081bba4","whiteboard/":"62539b81371e1b1c","whiteboard/index.html":"62539b81371e1b1c","whiteboard/app.css":"fa412b762c39965d","whiteboard/core.js":"82a67480d236c5ec","whiteboard/kit.js":"6c2b3373fe2079b3","whiteboard/app.js":"1c3ae0d39f784c2e","whiteboard/search.js":"217f7b2029bfe9ca","whiteboard/commands.js":"9f659f1088d6f307","whiteboard/diagram.js":"d186fba141f83538","whiteboard/assist.js":"605730b94987f1af","whiteboard/help.en.txt":"96ee22300863b19d","whiteboard/help.el.txt":"8c3c904748a6584f","forms/":"b44f3688b3e441e4","forms/index.html":"b44f3688b3e441e4","forms/app.css":"d9f992b923241a00","forms/engine.js":"66113baff04b3b0a","forms/core.js":"da61ab8b59a3ade6","forms/render.js":"771d9831c1257f98","forms/app.js":"f3cef8c39dca4b0f","forms/help.en.txt":"54c7a8794d07dd69","forms/help.el.txt":"c35c6282883251b5","forms/pub.js":"7bdff988f87eedde","forms/share.js":"bd5fa30cdfed9401","forms/host.js":"880b854aadee26db","forms/today.js":"9ede62fe72bba5f1","forms/f/index.html":"4ed2eb10739a8af6","forms/f/fill.js":"103664ded92145cb","forms/f/fill.css":"01bb48c5a0a778ab","forms/quiz.js":"1f2f6118edfed5d5","forms/results.js":"ca050f82d83159d8","forms/links.js":"dd5f26ad6728a555","forms/search.js":"3c1391b44a97517c","kanban/search.js":"24efab4cf5fa588b","notes/":"d825158c402aeab8","notes/index.html":"d825158c402aeab8","mathkit/mathkit.js":"7957fcf7c6fea298","mathkit/mathkit.css":"306ca8139988ae06","vendor/katex/katex.min.js":"fa140498b8cfc830","vendor/katex/katex.min.css":"00e0b094171b07f5","vendor/katex/LICENSE":"766ccc1f306c885a","vendor/katex/fonts/KaTeX_AMS-Regular.woff2":"0cdd387c9590a1a9","vendor/katex/fonts/KaTeX_Caligraphic-Bold.woff2":"de7701e42cf1f4cf","vendor/katex/fonts/KaTeX_Caligraphic-Regular.woff2":"5d53e70ad607c235","vendor/katex/fonts/KaTeX_Fraktur-Bold.woff2":"74444efd593c005e","vendor/katex/fonts/KaTeX_Fraktur-Regular.woff2":"51814d270d06ff02","vendor/katex/fonts/KaTeX_Main-Bold.woff2":"0f60d1b897938ec9","vendor/katex/fonts/KaTeX_Main-BoldItalic.woff2":"99cd42a3c072d918","vendor/katex/fonts/KaTeX_Main-Italic.woff2":"97479ca6cce906ab","vendor/katex/fonts/KaTeX_Main-Regular.woff2":"c2342cd8b869e017","vendor/katex/fonts/KaTeX_Math-BoldItalic.woff2":"dc47344dbb6cb5b6","vendor/katex/fonts/KaTeX_Math-Italic.woff2":"7af58c5ec8f132a2","vendor/katex/fonts/KaTeX_SansSerif-Bold.woff2":"e99ae51144bf1232","vendor/katex/fonts/KaTeX_SansSerif-Italic.woff2":"00b26ac825e20950","vendor/katex/fonts/KaTeX_SansSerif-Regular.woff2":"68e8c73ef42afd3c","vendor/katex/fonts/KaTeX_Script-Regular.woff2":"036d4e95149b69ff","vendor/katex/fonts/KaTeX_Size1-Regular.woff2":"6b47c40166b6dbe2","vendor/katex/fonts/KaTeX_Size2-Regular.woff2":"d04c54219f9eaec6","vendor/katex/fonts/KaTeX_Size3-Regular.woff2":"73d591271b160496","vendor/katex/fonts/KaTeX_Size4-Regular.woff2":"a4af7d414440a1c1","vendor/katex/fonts/KaTeX_Typewriter-Regular.woff2":"71d517d67827787c","notes/notes.css":"cdda6f42e1185490","notes/expire.js":"e21a3a0ac8d2d12f","notes/notes.js":"0d62bf4606123f3f","notes/package.js":"ec568f4dfad84de0","notes/house.js":"2ca5db87f097e949","notes/search.js":"cdb77b725471c346","notes/platforms.js":"04e9c3651fe3c45a","wiki/":"9b240fe873d9b68b","wiki/index.html":"9b240fe873d9b68b","wiki/wiki.css":"b02be7bfa4966696","wiki/core.js":"41b05443287a957a","wiki/wiki.js":"9399c650cfbf7d69","wiki/import.js":"8e8671f752a0bc82","wiki/search.js":"3c4c9f3323fe5171","wiki/pdf.js":"7e3724b839201c1e","wiki/io.js":"ee9587d8815cb0ed","weather/":"781c860f94bb907b","weather/index.html":"781c860f94bb907b","weather/weather.css":"ec498e05a4a6665d","weather/weather.js":"ea0979d380bb6e94","mood/":"fe1154d15c977ccc","mood/index.html":"fe1154d15c977ccc","mood/search.js":"2063766d61208ce6","mood/mood.css":"c9f3b97de3f0f73f","mood/mood.js":"37f7a46fcba07247","mood/import.js":"0b9d66633b9ea6e5","diary/":"94dec4de08c7a142","diary/index.html":"94dec4de08c7a142","diary/search.js":"50d92d9221b620a4","diary/diary.css":"074943be83f39c18","diary/core.js":"3c20efb46cb7029f","diary/diary.js":"d4cefb514adb3885","diary/dayline.js":"08ac29e83e61ad1f","diary/import.js":"a535a456e69035d1","time/":"28ae6f0c113f1427","time/index.html":"28ae6f0c113f1427","time/time.css":"6a491456a47bfb02","time/time.js":"66b221ed6ded2a84","time/astro.js":"2464ff310037016b","time/stage-core.js":"10864f90fde75a9b","time/stage.js":"a82cc3e4f03d4f78","time/stage-view.js":"36f7d0092750645f","time/stage-view.css":"673db140a592a7c1","time/display.html":"70df1792f593654d","time/display.js":"b496577a3abff9c6","time/stage-link.js":"b6aff283729f4de2","time/stage-tools.js":"7fdefd247a5c1f5a","time/search.js":"745959c4574edff6","sky/":"0dde170d8976fdff","sky/index.html":"0dde170d8976fdff","sky/core.js":"c10c5a0a618a30b0","sky/stars.js":"d3e6dc8ecd82d004","sky/view.js":"0310ed045fc09050","sky/view.css":"8bf911fab6951d5a","calendar/":"cfc8640050d5f142","calendar/index.html":"cfc8640050d5f142","calendar/calendar.css":"403054c61c9d68ee","calendar/calendar.js":"b24aa82efb904c6e","calendar/namedays.js":"609f39a781931ff5","calendar/ics.js":"4d16b01f4afea4bc","calendar/gcal.js":"77c19b7e73cf3e3a","calendar/days.json":"20b14d6ade03a9da","calendar/search.js":"6c84f6fb533f5575","quote/":"77e5b4a9e7281a5a","quote/index.html":"77e5b4a9e7281a5a","quote/search.js":"777bba48df86ce54","quote/view.js":"03076d915354ab71","quote/view.css":"1d8033f68da53e1c","invoices/":"6ecf6eb9c93bfe6a","invoices/index.html":"6ecf6eb9c93bfe6a","invoices/invoices.css":"afb908d43422af4f","invoices/core.js":"96cf893e03cf0796","invoices/invoices.js":"af1e0c6740c1e06f","invoices/search.js":"aa10ea03b84b85d5","newsletter/":"fdabc9030a9e0680","newsletter/index.html":"fdabc9030a9e0680","newsletter/newsletter.css":"b1f281a9b6bef4f8","newsletter/social.js":"401e0135f4d4a55f","newsletter/core.js":"47f504880c18fa84","newsletter/render.js":"dca412dfe82010ae","newsletter/engine.js":"77eaf90bc23a469e","newsletter/runner.js":"ffd0e1c7a9c51782","newsletter/today.js":"0c0a548fb69cda20","newsletter/archive.js":"fae36cec34c02a4a","newsletter/platforms.js":"08c004f8c90d43f3","newsletter/shop.js":"d2b8dae0db621950","newsletter/newsletter.js":"a1b33bb392f4106c","newsletter/import2.js":"19014f0442c80ba9","newsletter/search.js":"1c7cdb474683f397","signature/":"03460928725900ce","signature/index.html":"03460928725900ce","signature/core.js":"19e1832b9b2d655d","signature/view.js":"1494607cde818823","signature/view.css":"cbcd5f574fdc05da","signature/search.js":"bb4b8ff5c24c4283","certificates/":"fd82f689ef21f9f5","certificates/index.html":"fd82f689ef21f9f5","certificates/certificates.css":"b13788c2a98b611f","certificates/core.js":"8bae8321feadf51a","certificates/dk.js":"e44afa3ed2b57345","certificates/certificates.js":"2532c254ad5be77b","certificates/package.js":"fd4c4b8b6dadf6a9","certificates/search.js":"c896dd67f7cd7012","certificates/badges.js":"a3c4cdd705a07639","certificates/send.js":"fc1e3ed4ddb92b07","publish/":"9cd01b6819cf8ae2","publish/index.html":"9cd01b6819cf8ae2","publish/app.css":"aff39d64ea798122","publish/core.js":"ac33fc98a7965f2f","publish/app.js":"284c87bc85525825","publish/search.js":"12957321ce6fd2af","publish/feed.js":"67d02fc74b9134dc","publish/today.js":"35d657278b615ad7","publish/royalty.js":"3f4724a2ac060444","publish/distro.js":"fa70191fcf783463","publish/costs.js":"05d76553130fff09","publish/kbflow.js":"772e50b939d7b86c","invoices/today.js":"f1299278ea3852b6","invoices/mydata-ui.js":"a46efd275ad20927","crm/":"1c72a92892e6314f","crm/index.html":"1c72a92892e6314f","crm/crm.css":"dc86d8f8df5d474f","crm/core.js":"7f22c32859c1a627","crm/contactsync.js":"13a5c7d5c562dd2f","crm/links.js":"4a0225e1b05f73d9","crm/overview.js":"0fed0150073b000d","crm/timeline.js":"c4286faa70568cbf","crm/rs.js":"b8d2b5dea0123956","crm/platforms.js":"556cc78133bf2a67","crm/webform.js":"c2bee22572a4a1ea","crm/crm.js":"96d37c61a00e8e67","crm/search.js":"335f87738258958e","crm/today.js":"d8ae96d337cfc8df","timesheet/":"8268bed5bdb4d718","timesheet/index.html":"8268bed5bdb4d718","timesheet/search.js":"322cc8fa78ea74cd","timesheet/timesheet.css":"dac0d334ed216b2f","timesheet/core.js":"310172d8f7ad4d01","water/":"32cc2c8eac33e1de","water/index.html":"32cc2c8eac33e1de","water/water.css":"dec7198ab4b7e7ae","water/core.js":"6f5d331360ad6ab5","water/search.js":"10c2622fa95cfb03","transfer/":"b33ab766c34e8e71","transfer/index.html":"b33ab766c34e8e71","transfer/receive.html":"52c7a06141e7f129","transfer/app.css":"dc36ed7a45fef412","transfer/art.js":"a06bbb0f8d834687","transfer/core.js":"952a5f25f011c84d","transfer/today.js":"0c27557b1110b1e9","transfer/cloud.js":"b18529de7de958a7","transfer/engine.js":"d9f440f801e305dd","transfer/store.js":"647f53829f8379ce","transfer/app.js":"1e4f0de6c0d7456f","transfer/search.js":"2a402a819c21723f","transfer/nearby.js":"03904a65ff96f577","transfer/offline.js":"ad86087423ec7371","transfer/help.en.txt":"767c7fa9c876b4e0","transfer/help.el.txt":"abb7f883c2dee46f","mail/":"328913d38d59cdaf","mail/index.html":"328913d38d59cdaf","mail/search.js":"8e28732b4108340a","mail/mail.css":"bfeff46dd61e91e6","mail/mail.js":"302557725c454edd","mail/mime.js":"c11aa956bd3a55b5","mail/sanitize.js":"d27fd0ee86c5f52d","mail/compose.js":"0e90b6a3b8e11453","mail/notify.js":"39f85c15cc2208c1","mail/trust.js":"ae90c4afd71f16d4","mail/rules.js":"ebe9226fcc5b7367","mail/rich.js":"7a1e73aa03ccfb7b","mail/threads.js":"fc460ab1036c9f7f","mail/outbox.js":"d644011b1b176597","mail/people.js":"06152f0675778ee4","mail/sieve.js":"bacd3026b7cf5a82","shelf/":"a5a9968649d15ed8","shelf/index.html":"a5a9968649d15ed8","shelf/search.js":"8437b31b456f25a3","shelf/feed.js":"cece651580c20fe3","shelf/shelf.css":"2ef7781b3c3b6588","shelf/shelf.js":"c2eed82f723a9c34","shelf/import.js":"f7b7bb3aed8b736e","shelf/gbooks.js":"267e3f1f70e6a0d6","library/":"5cbef1baf949f6c8","library/index.html":"5cbef1baf949f6c8","library/search.js":"6327192e8131f879","library/speak.js":"fe7092a7d58fa41e","library/stats.js":"6d5635791ea20fe9","library/import.js":"dada4a0a450ded52","library/hlimport.js":"3c7ebe2cd6e94c92","library/today.js":"f1d1b5ffaaf2603e","library/lookup.js":"33657d9515090dd7","library/library.css":"63a0fa2c02c3a30e","library/core.js":"653ca82ce1f80b91","library/sanitize.js":"8aa9f5bb460538f2","library/strings.js":"ede1e24d0265f4d5","library/app.js":"bfee106183db62bb","library/store.js":"444b49000a9f34c1","library/home.js":"0a2473a3c2ef9d24","library/reader.js":"3c92e20f3e8f6962","library/epub.js":"25c576e89aace9ff","library/pdfview.js":"09c3959d80cb0211","library/zim.js":"2d0ef3557b9e5095","library/zimview.js":"e01dce419500c39a","water/water.js":"d31562af3bfbf011","water/help.en.txt":"2ed47cc0b4c14b11","water/help.el.txt":"734e8bba3f6ee2a0","timesheet/timesheet.js":"1cfcfc2a2731532b","timesheet/import.js":"7a8c1134d09ec937","storage/":"da0ef07e70e745a2","storage/index.html":"da0ef07e70e745a2","storage/search.js":"4d238a908d6b253c","storage/storage.css":"9502dcd8418cfb4a","storage/storage.js":"5e5f9fd4ad297250","storage/import.js":"caa78696478d8da5","bookmarks/":"eb5ebcdaf51ac7cc","bookmarks/index.html":"eb5ebcdaf51ac7cc","qr/":"29032add18ae9685","qr/index.html":"29032add18ae9685","qr/qr.css":"5b3ca11578f54bdf","qr/qr-encode.js":"acbee70852b156d7","qr/qr-payload.js":"21446a83f0a1c326","qr/qr.js":"6cbba922bded59b6","bookmarks/bookmarks.css":"6b4216e0bbc3be22","bookmarks/bookmarks.js":"eb3692a835f3a6bd","bookmarks/import.js":"9d6f441969204cf1","bookmarks/search.js":"da198258d63fbe5d","bookmarks/platforms.js":"0b49dea2721495b4","prompter/":"dc02b180e75e4a90","prompter/index.html":"dc02b180e75e4a90","prompter/search.js":"f3eb677cdbbfb43e","pubdomain/":"58a04763961950fe","pubdomain/index.html":"58a04763961950fe","pubdomain/pubdomain.css":"cdfeab5e129cd80e","pubdomain/rules.js":"806cb003c2687b87","pubdomain/pubdomain.js":"8ee78aac16498384","pubdomain/help.en.txt":"ffbd1cab4c75d15b","pubdomain/help.el.txt":"d50a1a7a866944cd","prompter/prompter.css":"94c4a66765344cf1","prompter/prompter.js":"1fb3d596070e679c","prompter/io.js":"6c7af6357c1f80ba","typewriter/":"188353425f4a4611","typewriter/index.html":"188353425f4a4611","typewriter/typewriter.css":"869484f9b56fde89","typewriter/core.js":"73982c1f75cb43ad","typewriter/typewriter.js":"696e3cdf39b6cfab","labels/":"b87492e0f412c6d3","labels/index.html":"b87492e0f412c6d3","labels/labels.css":"8d21312b6a79bfcd","labels/core.js":"8b5fdc4243a97507","labels/labels.js":"e1a3a703e263e004","labels/search.js":"0966f9f6f5a6a5e4","typewriter/help.en.txt":"c67044461905229f","typewriter/help.el.txt":"4b021fa8285d0d6f","labels/help.en.txt":"bd4be65d340c2c3c","labels/help.el.txt":"18fa02473880e3ef","habits/":"b720799251f5c4fe","habits/index.html":"b720799251f5c4fe","habits/search.js":"241bb5bf6381b5fe","habits/habits.css":"4d2f735b45c497e0","habits/habits.js":"bb297e742faa23a3","habits/import.js":"4dd73db2e54b53cb","meals/":"223fd6f46704a47b","meals/index.html":"223fd6f46704a47b","meals/search.js":"c46ba7e791a3c1dd","meals/meals.css":"f41342dff2df9e0d","meals/core.js":"df169306c5032b17","meals/meals.js":"9799aacdff03d263","zen/":"94c9b47baad00f73","plants/":"a70e23c45d0a9fe1","plants/index.html":"a70e23c45d0a9fe1","plants/search.js":"59107d6b143f061c","plants/core.js":"42c630b908860b9f","plants/plants.css":"36156c262bf195cd","plants/plants.js":"6cb0ab75c18ccce5","zen/index.html":"94c9b47baad00f73","zen/core.js":"703e29b5b2432b41","zen/search.js":"67d591bd1784b6de","zen/zen.css":"6fd8fac46af9d792","zen/zen.js":"fdedd992d7ddf94b","zen/import.js":"69eabc5e550f72a4","health/":"80c94638ffb72385","health/index.html":"80c94638ffb72385","health/search.js":"4d94b3fb563a2e37","health/core.js":"b56b4d7eb34f060b","health/health.css":"98b96a2674f51ce3","health/health.js":"4ac720e83a8ca714","health/import.js":"203f97523f23b4ef","health/help.en.txt":"8874e3a8f06dce00","health/help.el.txt":"b1814d4276bfd3f1","files/":"ec324592b95cdcf8","files/index.html":"ec324592b95cdcf8","files/files.css":"2ebc762bbea8c5c3","files/viewer.js":"abfb45fe2721896e","files/model3d.js":"0de4a502afe03f49","files/view3d.js":"4a844627430d0851","files/keys-core.js":"b682d1403112aeac","files/heic-worker.js":"d4cd3f1572c71839","files/docview.js":"ce99cb29f760bce4","files/files.js":"328cb960076e9b6f","files/search.js":"504e732348f3a7c3","files/dropbox-core.js":"dcefbc6e2f867ba6","files/dropbox.js":"2ffc4fec7257b795","files/drive.js":"e8ad8f22e1c074c3","files/pdfq-core.js":"6769297baebdc469","files/pdfq-worker.js":"dca8f1bf9bab78be","files/computer-core.js":"71c51da253cb0e27","files/computer.js":"6796e2ea26bf3bc3","files/gmedia.js":"d72026d421c36bfd","files/docs-core.js":"600981f3290f5e71","files/docs.js":"980ed50ed28f9e8e","files/docs.css":"56f04510a1543477","files/docs-text.js":"2e0eaa5b79216051","files/docs-read.js":"34b5db85486dbab3","files/clean-core.js":"ac88228050ea321c","files/hash-core.js":"67360b4d245ea478","files/shrink-core.js":"68e507d60b14375e","files/docs-due.js":"d845f8ce93899f11","files/today.js":"4ae1022cacb44704","files/docs-links.js":"e75f3ee200109055","files/tags-core.js":"b3c9b02c6057d8b3","files/tags.js":"d2bb211279a06b84","files/photos-core.js":"ef7f43c1723adc8f","files/albums-core.js":"f258504eb18e4c11","files/photos.js":"491507b574327fa7","files/captions-core.js":"11cdb474da14c316","files/photo-caption.js":"a83882502750a2eb","caption/core.js":"7197c28884cadf61","caption/caption.js":"c57f8c947397c1b0","caption/worker.js":"948eb2494394c2bd","caption/ui.js":"a63b1693efdcf19d","files/clip-core.js":"eace2237a01204a2","files/clip.js":"01bd94bddd77603e","files/clip-worker.js":"cfcc6c86b8084e14","files/photo-search.js":"d036401a3cc954f1","files/photos.css":"bb1cefe12a5d4fe6","files/dupes-core.js":"eb836246fea56743","files/dupes.js":"0b4e4165588d6531","files/dupes.css":"dc646565fd1c8c81","files/space-core.js":"3b0ec947f0685073","files/space.js":"da95d0d9fe7322ea","files/space.css":"e2d088f0d62da843","files/dropbox-callback.html":"fbf916b76ab0e7d0","files/dropbox-callback.js":"e88374047152997b","writer/":"69b3a33373fe8620","writer/index.html":"69b3a33373fe8620","writer/writer.css":"620129d0dd854ba4","writer/writer.js":"d1b15e8725c163ad","writer/io.js":"fd46755af5b0de8c","writer/pdfin.js":"38ae06a583c3f4f4","writer/docxout.js":"070c2bfc49b5559d","writer/odtout.js":"b65882d70295f5f4","writer/convert.js":"bcb6f1345b7e473c","layout/":"9644f4b9bf19f2fa","layout/index.html":"9644f4b9bf19f2fa","layout/search.js":"a9b41e4d6d42e186","layout/layout.css":"aa27b1f7b4322e87","layout/layout.js":"bf6f3538b35dbc15","layout/editor.js":"582c96967cad1fd0","chores/":"014b8978657627b1","chores/index.html":"014b8978657627b1","chores/search.js":"a859ae404fffb42a","chores/chores.css":"6992e9b199938994","chores/chores.js":"f29170e5dbd9cc9c","chores/core.js":"245001382d2290ee","layout/panels.js":"d3da68d438abd325","layout/fontpick.js":"e54d3d02982655df","layout/story.js":"e34696bf7f5e6a44","layout/caret.js":"b18c51066ffff95e","layout/inframe.js":"a3d62b6ea77b1620","layout/sla.js":"7027fc07f7349afc","layout/svgin.js":"51c10b96576bd7a8","layout/svgout.js":"14e8ed03d46cc4f3","layout/blend.js":"db10a2ea02a16b7a","layout/vector.js":"d50800625107dc7a","layout/idml.js":"079264c5fed45377","layout/pdfin.js":"b70087e63dbbaec4","layout/linefit.js":"72b50b438fdd2c42","layout/afread.js":"66fe22385714579a","layout/rebuild.js":"dd23a85a1df434d2","layout/port.js":"b65acd4f380a4cf0","layout/starters.js":"118c5354532e31e2","layout/startui.js":"b61c3c080b2aca90","layout/smart.js":"2bf1157cfd99aff7","layout/comfort.js":"b557fb153c6489ba","layout/findchange.js":"fc5be33065af933f","layout/findui.js":"2efeb0f67113f164","layout/objstyles.js":"3e4fcff1cde2e2f2","layout/swatchlib.js":"b0ee9d6e33ee760a","layout/library.js":"3c37d6ea00bb71e4","layout/notes.js":"943de825cc7d570a","layout/book.js":"a0a4932bf819aca6","layout/retrim.js":"1ec73fc782374629","layout/proof.js":"d3c15a2ceff26dbd","layout/impose.js":"fe5d9aa8ac15abd0","layout/versions.js":"871785ffcb679d25","layout/tableui.js":"b920e2c4de60c33d","layout/track.js":"6081111b1d5f22a4","layout/comments.js":"27496d57d247de54","layout/bookindex.js":"29faa0548a5a2346","layout/symbols.js":"53d481dc53185b85","layout/xout.js":"04e9be918d2e0ae6","layout/altlayout.js":"d22ffe148c8db366","designkit/zipin.js":"543978c94879e901","layout/wordin.js":"da380c54e08dc245","layout/io.js":"02378c1f8debde8f","layout/house.js":"983880a16e410dfe","layout/intake.js":"a57ed841ebac5eda","layout/autolay.js":"c942de5cef028fd7","layout/outprof.js":"2940008839407f1e","layout/epub.js":"bd1484b9cf729a46","layout/epubcheck.js":"e8a88fa48bf8fe76","layout/epubout.js":"3374f23d1508457c","layout/pdfout.js":"be2a82e0443b64d3","designkit/pdfx.js":"cc5f175fbfc5b5f8","designkit/jpegenc.js":"ecc45d8594f0f84e","designkit/tagpdf.js":"1918865520609b60","vendor/icc/ISOcoated_v2_eci.icc":"128dc02f7246cc38","vendor/icc/sRGB_IEC61966-2-1.icc":"3f6a7ffece56fe0f","vendor/icc/LICENSES.md":"db6179b28d4f1da3","vendor/osmd/opensheetmusicdisplay.min.js":"919b33bdc0e8142d","vendor/osmd/LICENSE":"0fcbde7fe622d8dc","vendor/osmd/opensheetmusicdisplay.min.js.LICENSE.txt":"3ea7cd3b635ebe44","layout/houseui.js":"91ea0d67abb538c2","designkit/assets.js":"109639a01f7bf115","designkit/fx.js":"f3d8fb63a534e05d","designkit/blend.js":"fb25c52203f22c9b","designkit/vector.js":"bfa2f981336193e1","designkit/pathedit.js":"f52a6c5772ec2603","designkit/boolean.js":"8faba91547a63e0d","designkit/media.js":"dd3baaacfd4fafaa","designkit/packs.js":"6aacd7bacec7c7b9","designkit/model.js":"8770647e2c49eec0","designkit/docstore.js":"307b845cf53de2a7","designkit/pdf.js":"eaadb5f41c7d559e","designkit/render.js":"ae5df9f1954e2324","designkit/greekcheck.js":"c1dd4ca69ffa7644","designkit/show.js":"6af1c756bff4027b","designkit/templates.js":"a1169963f7995b7b","designkit/cover.js":"655819da70a10259","designkit/text.js":"fbc420aebe9a7e28","designkit/table.js":"9796cf65b75a391a","designkit/fonts.js":"6a9553cd36e48f61","os/":"d52a91c6e3508027","os/index.html":"d52a91c6e3508027","help/":"cdeb9935f62c25db","help/index.html":"cdeb9935f62c25db","help/search.js":"f2b12de26abd84c7","help/help.css":"e9f030e717797202","help/help.js":"8b202d9c0c443460","help/gen.js":"1958a36f3be0b6fd","help/asio-compatible.svg":"eed7e2dbd5715b83","help/reaper-theme.webp":"c7942320e893e57e","help/topics.json":"9602dd35d33a37b6","help/topics/appearance.el.txt":"132695f1a36b7b0c","help/topics/appearance.en.txt":"ec7c210b4aaaa0c6","help/topics/backup.el.txt":"bf6851c1d2abd541","help/topics/backup.en.txt":"8bc887fb7ff57c80","help/topics/data.el.txt":"5a28e00698907169","help/topics/data.en.txt":"ceb4e6843a4ef0d1","help/topics/faq.el.txt":"970f1a3944b7cb81","help/topics/faq.en.txt":"9ae2e49d84638e8b","help/topics/install.el.txt":"a4c79317a5429b61","help/topics/install.en.txt":"453f89715b86d98e","help/topics/menu.el.txt":"430cae5f444a50bd","help/topics/menu.en.txt":"1cecc40f368d6675","help/topics/notifications.el.txt":"a812f2d37d460aca","help/topics/notifications.en.txt":"4c5776f2adf272af","help/topics/privacy.el.txt":"00ce9f9a52839b28","help/topics/privacy.en.txt":"4db804dbdc706d3b","help/topics/reset.el.txt":"f5453ded2295d5bf","help/topics/reset.en.txt":"9c20daafeaf1721e","help/topics/sensitive.el.txt":"f4ef8b6a264c5b04","help/topics/sensitive.en.txt":"7fa27b8836a979a0","help/topics/share.el.txt":"07a5b97575f3ffde","help/topics/share.en.txt":"982fcc0ad1e36f02","help/topics/shortcuts.el.txt":"de6685adbac8893d","help/topics/shortcuts.en.txt":"94fb1764130556e1","help/topics/start.el.txt":"1c585ce7a98f7aac","help/topics/start.en.txt":"926b81ad5176565d","help/topics/sync.el.txt":"e326fa0acb293745","help/topics/sync.en.txt":"f761e6cfc0a39674","help/topics/tool-blender.el.txt":"f49d58bc86589bd9","help/topics/tool-blender.en.txt":"2dace91243d8af6c","help/topics/tool-comfyui.el.txt":"e7f82888e13fdc36","help/topics/tool-comfyui.en.txt":"8d6e4d603984eeda","help/topics/tool-kiwix-desktop.el.txt":"d34d95d3e5f834d4","help/topics/tool-kiwix-desktop.en.txt":"bb9d38d72e72d0a6","help/topics/tool-libreoffice.el.txt":"09713bf57fbb74e0","help/topics/tool-libreoffice.en.txt":"9b14aa5a65540106","help/topics/tool-exiftool.el.txt":"3d901bed3b3ed5d4","help/topics/tool-exiftool.en.txt":"b6032971997da128","help/topics/tool-ffmpeg.el.txt":"d7a6639ef29755c4","help/topics/tool-ffmpeg.en.txt":"c6b6016dc126bcb5","help/topics/tool-darktable.el.txt":"0f19e2239b129fc3","help/topics/tool-darktable.en.txt":"a99f76b931ff34f2","help/topics/tool-displaycal.el.txt":"843e9eff54a34b27","help/topics/tool-displaycal.en.txt":"ac9db8ad44c73fc6","help/topics/tool-obs-studio.el.txt":"64fe153739278e0e","help/topics/tool-obs-studio.en.txt":"2e7aa994125a1008","help/topics/tool-fontforge.el.txt":"3fdf60c34fc19bca","help/topics/tool-fontforge.en.txt":"d905428b649e4839","help/topics/tool-freecad.el.txt":"d349b00402b167ff","help/topics/tool-freecad.en.txt":"edd156fdb3516307","help/topics/tool-prusaslicer.el.txt":"2a613b098bb04601","help/topics/tool-prusaslicer.en.txt":"454d34ce0a7bf6cf","help/topics/tool-kicad.el.txt":"cc034923afb4df24","help/topics/tool-kicad.en.txt":"a61d3e154432b16b","help/topics/tool-vscodium.el.txt":"00097eac90197eab","help/topics/tool-vscodium.en.txt":"3abd8e9c1d052d0b","help/topics/tool-retroarch.el.txt":"3b25bd5716d169ef","help/topics/tool-retroarch.en.txt":"991b6438a4f4b297","help/topics/tool-prism-launcher.el.txt":"d273b604c2883bd1","help/topics/tool-prism-launcher.en.txt":"7a9985570a773063","help/topics/tool-qgis.el.txt":"8fef1cb7cac2d359","help/topics/tool-qgis.en.txt":"97ed20e3cdea77de","help/topics/tool-nvda.el.txt":"f9ac81947915eac1","help/topics/tool-nvda.en.txt":"018242ed023f02fe","help/topics/tool-veracrypt.el.txt":"fec3ae2b4cee8238","help/topics/tool-veracrypt.en.txt":"821dccc4ea92e34e","help/topics/tool-ghostscript.el.txt":"8e70c9568dedbb7a","help/topics/tool-ghostscript.en.txt":"e8e92adc77714f39","help/topics/tool-imagemagick.el.txt":"1a499135eb9de18c","help/topics/tool-imagemagick.en.txt":"04d2d4d5e0891d08","help/topics/tool-pandoc.el.txt":"11a8df6b21206b00","help/topics/tool-pandoc.en.txt":"cbac5d70bc4eea1f","help/topics/tool-qpdf.el.txt":"ac2687e30916105c","help/topics/tool-qpdf.en.txt":"d1e432004f415fe1","help/topics/tool-realesrgan.el.txt":"b388718d80225341","help/topics/tool-realesrgan.en.txt":"4bc341b06b688bc8","help/topics/tool-tesseract.el.txt":"cd831f697564004e","help/topics/tool-tesseract.en.txt":"fb2c8c88dc260da3","help/topics/troubleshooting.el.txt":"64f6159022fb912a","help/topics/troubleshooting.en.txt":"7c04fc7e4d99c9e9","help/topics/whatsnew.el.txt":"efd7301a9d086130","help/topics/whatsnew.en.txt":"df792d77a7eb4b07","weather/help.en.txt":"1354065b1dd8c853","weather/help.el.txt":"7743d029c95f1341","time/help.en.txt":"78445d1a1b473d55","time/help.el.txt":"ef993918b5fbacbe","files/help.en.txt":"9aa62ad022470b51","files/help.el.txt":"bd25a785771c03b5","todo/help.en.txt":"653ed5353693ff9f","todo/help.el.txt":"53568bc08dfe91d7","kanban/help.en.txt":"647134303665829b","kanban/help.el.txt":"27452f4a74f24013","notes/help.en.txt":"ccd9601699e4368d","notes/help.el.txt":"3dddd9025d12af34","wiki/help.en.txt":"290b6370befe038e","wiki/help.el.txt":"4def63247c298c33","gamecenter/help.en.txt":"c19b248584dbdd25","gamecenter/help.el.txt":"286a8ae19c4f7303","calendar/help.en.txt":"f30556a18207046a","calendar/help.el.txt":"02314d4788c3f06d","contacts/help.en.txt":"710ab43481f49da4","contacts/help.el.txt":"1db4ae9a02c602e3","spreadsheet/help.en.txt":"835d16e455e73c1b","spreadsheet/help.el.txt":"1df1660c5b711a1d","writer/help.en.txt":"9e2f29bfcf753983","writer/help.el.txt":"9c6511d3f0c138ec","bookmarks/help.en.txt":"941e059b6bbddb27","bookmarks/help.el.txt":"d63e692f04c3c9fb","maps/help.en.txt":"2a1a5b7c03123a32","maps/help.el.txt":"e350af47f3149d50","help/help.en.txt":"c76f100f572198f0","help/help.el.txt":"6d4025554461bf7d","baby/help.en.txt":"9afe6669bb4b162a","baby/help.el.txt":"471a82664aeca0be","backgammon/help.en.txt":"0fc421325d693246","backgammon/help.el.txt":"a6d3d7891732fa16","battleship/help.en.txt":"434368a44d6aae6a","battleship/help.el.txt":"c16db2bf5dc0d365","breakout/help.en.txt":"de4e2a91ca071694","breakout/help.el.txt":"92a58d4ed4efe447","bubble/help.en.txt":"62bfe76e34a47f62","bubble/help.el.txt":"e0dee756a45ca9cf","budget/help.en.txt":"13a7814847a75d19","budget/help.el.txt":"643d508f75dbfb78","calculator/help.en.txt":"8ec9cdabb7b4c08a","calculator/help.el.txt":"9c45d56f1411a907","texttools/help.en.txt":"fcfbbbd6a71633cf","texttools/help.el.txt":"910222fbaa7ce95d","stickies/help.en.txt":"ea22809658422999","stickies/help.el.txt":"bfab892d512ea169","pad/help.en.txt":"dc6714c54150fba7","pad/help.el.txt":"ac4fcdb9cf5a64b2","characters/help.en.txt":"8218127e67d872cc","characters/help.el.txt":"bf3fa65dced60772","checkers/help.en.txt":"f99573baa701cb65","checkers/help.el.txt":"61d327b94d10df24","chess/help.en.txt":"a65e769c2e63591b","chess/help.el.txt":"3ee7a2ebe0715384","chores/help.en.txt":"d991b3d93efb3e6c","chores/help.el.txt":"3c2cf0e88e0befbb","connect4/help.en.txt":"211f4d1612183ce2","connect4/help.el.txt":"75036be30e67e7c7","crossword/help.en.txt":"1cb4f4b63139cb93","crossword/help.el.txt":"0f8e47d89c7ba899","cycle/help.en.txt":"7d306d355f8739b8","cycle/help.el.txt":"f4c1f6b16a490e64","dice/help.en.txt":"4648070e1472317d","dice/help.el.txt":"680479501b696052","dots/help.en.txt":"9044cf3f74c3b5e0","dots/help.el.txt":"d908a201a4be0f6b","familytree/help.en.txt":"998aeb8740c46548","familytree/help.el.txt":"43d14f3bb00c1a14","feeds/help.en.txt":"138af98f0d6a7ede","feeds/help.el.txt":"f699d36de741cd07","fitness/help.en.txt":"a2f74e6841710024","fitness/help.el.txt":"26889c6794a33ade","flow/help.en.txt":"e59d17f83fb49deb","flow/help.el.txt":"c63a0db768707865","g2048/help.en.txt":"46fbf2456fd6908a","g2048/help.el.txt":"79f2fba01faa24df","stock/help.en.txt":"13e1293f63a3206f","stock/help.el.txt":"6d31b91b6ed72d66","garage/help.en.txt":"15c21e6423d1cdbd","garage/help.el.txt":"fbff3a04054b1b65","gomoku/help.en.txt":"e5b3fc264ab4c0a6","gomoku/help.el.txt":"9902ea02143eade5","habits/help.en.txt":"1d90edd6cfc647e1","habits/help.el.txt":"013303fd1caa131b","hangman/help.en.txt":"f75b2c6f45817cfb","hangman/help.el.txt":"a96f633957d79f43","hexagon/help.en.txt":"5a79ade9f51c8698","hexagon/help.el.txt":"091fda637b269a25","jigsaw/help.en.txt":"19f30fa332822236","jigsaw/help.el.txt":"926738183bfc4a24","layout/help.en.txt":"efe3785f66f75a81","layout/help.el.txt":"e7f2c09b367081e4","lightsout/help.en.txt":"6de07dec8cd70ec5","lightsout/help.el.txt":"64774a302a25d657","mahjong/help.en.txt":"affa69c0b004d6a5","mahjong/help.el.txt":"56dbdef3cf48d0f5","mail/help.en.txt":"12b877065ab56f40","mail/help.el.txt":"ca4ac81e12f8a2c6","mancala/help.en.txt":"28999517de54299c","mancala/help.el.txt":"91eee9645d7e5d4e","mastermind/help.en.txt":"e8c689d9605ae7f0","mastermind/help.el.txt":"0cd627d688a1fc4e","meals/help.en.txt":"4f83d6fea5ecdd45","meals/help.el.txt":"82c36a1921af3def","memory/help.en.txt":"ff5e498ca5821ba6","memory/help.el.txt":"23ff7036b763a056","minesweeper/help.en.txt":"322a1d82c6ce03f7","minesweeper/help.el.txt":"c848aa2369216afb","minimalism/help.en.txt":"9318ba84949542cb","minimalism/help.el.txt":"e4d7e4ede9944a05","mixer/help.en.txt":"f386189880e0789e","mixer/help.el.txt":"ce589b3b96c8a93f","ringtones/help.en.txt":"070e00f372ba22df","ringtones/help.el.txt":"f00b3c6caea3ad70","studio/help.en.txt":"c15c2665a7521d88","studio/help.el.txt":"b00706cb4749ef6d","studio/demos/studio-trap.orosstudio":"3e68176bf831b3d5","studio/demos/studio-laiko.orosstudio":"2a4dc90c6c1d6296","studio/demos/studio-ambient.orosstudio":"c50974940944c37f","lyricsync/help.en.txt":"b3a1f42352ad2174","lyricsync/help.el.txt":"6e4aa1f7d6f746d5","mood/help.en.txt":"86250b9c1679f8bc","mood/help.el.txt":"8f9a409f67992531","diary/help.en.txt":"2847ea030f4b5794","diary/help.el.txt":"41ab8f2088a42ad8","names/help.en.txt":"ee2fa708614d3cd5","names/help.el.txt":"c899650e98d7519b","netizen/help.en.txt":"72fab72afdae6b8e","netizen/help.el.txt":"9d81fdad818264a6","nonogram/help.en.txt":"6d1fdfc660f0ebbb","nonogram/help.el.txt":"d46fd668734f160c","passwords/help.en.txt":"478ffdcf8fa5ac8d","passwords/help.el.txt":"7a3e01a88d00b99e","petcare/help.en.txt":"3eb936fa4fca115f","petcare/help.el.txt":"4097716d852b9f5b","petworld/help.en.txt":"de91ec45eb61f228","petworld/help.el.txt":"92d2805abad2c10a","pixel/help.en.txt":"1450ac266f8907be","pixel/help.el.txt":"55811e491e41255b","plants/help.en.txt":"f503812db20a5e8a","plants/help.el.txt":"75f29ab1573a052b","podcasts/help.en.txt":"d0b9d5f246fa62ce","podcasts/help.el.txt":"c3dbc3da6b544799","music/help.en.txt":"b550a1f3bbdcf6bf","music/help.el.txt":"6589430b2c082c82","pong/help.en.txt":"9995ecb0302c89ed","pong/help.el.txt":"3d394c848ac6c541","prompter/help.en.txt":"bb80401a54cd5b1e","prompter/help.el.txt":"5026378a1e37ec7b","qr/help.en.txt":"1230a41e678fc225","qr/help.el.txt":"3f49256c6cced682","radio/help.en.txt":"d2c13827be853084","radio/help.el.txt":"182722f6d0415565","reversi/help.en.txt":"2371bab5173f0465","reversi/help.el.txt":"1d87ad05b5c93864","rps/help.en.txt":"744b9001391b3c59","rps/help.el.txt":"ea807bfea17eb1d1","scores/help.en.txt":"0d67e7be65370289","scores/help.el.txt":"a4f5dc65cf40285b","shelf/help.en.txt":"c3353b6a9546b3a9","shelf/help.el.txt":"09b6e5899f8515ea","library/help.en.txt":"3d9cc81281180d94","library/help.el.txt":"eccc3cf398f91b91","simon/help.en.txt":"0778b17793180f80","simon/help.el.txt":"752e73bb1d039329","slider/help.en.txt":"5e5525c2976de160","slider/help.el.txt":"97cc31e8bfbd7aef","snake/help.en.txt":"19fc5cb2f47a36e5","snake/help.el.txt":"7bfc174e2fa60c51","solitaire/help.en.txt":"838695284ff3e21f","solitaire/help.el.txt":"da48f590459adf98","split/help.en.txt":"f5f55cae9b55488a","split/help.el.txt":"9bbaacd33b1d0c45","spot/help.en.txt":"f8f9d05e4da51609","spot/help.el.txt":"644d6982be43d336","storage/help.en.txt":"cabd586587f85d00","storage/help.el.txt":"4a31a1a916a13991","sudoku/help.en.txt":"d1ad1e8a9b8b09cb","sudoku/help.el.txt":"c928e843da24f258","television/help.en.txt":"f0b2833ea8308bd6","television/help.el.txt":"0149f7f46064af88","montage/help.en.txt":"8be7104826ce3716","montage/help.el.txt":"d3ce6a1ba8c61804","capture/help.en.txt":"9984953e818d6afc","capture/help.el.txt":"343d2db6d0857891","tetris/help.en.txt":"ef49096cb5c38cac","tetris/help.el.txt":"97037e796ae9bd6e","tictactoe/help.en.txt":"fd5e805f88a60b41","tictactoe/help.el.txt":"9a84b31ce27e1231","timesheet/help.en.txt":"d262bdf9ea575c41","timesheet/help.el.txt":"fe23297b0f3b4bf6","invoices/help.en.txt":"9df13ef40f446781","invoices/help.el.txt":"a727e918e3244257","newsletter/help.en.txt":"09d9cf762a78a2f2","newsletter/help.el.txt":"56045a10b7d25bce","certificates/help.en.txt":"cca06e9d257c086a","certificates/help.el.txt":"553ccbc598337178","publish/help.en.txt":"2ca26307b377f6d0","publish/help.el.txt":"e6281bd47540681b","crm/help.en.txt":"83e815155831becb","crm/help.el.txt":"7db7c2644c3d56f1","travel/help.en.txt":"d6eeec4b1bd22dbf","travel/help.el.txt":"f51d67e044d0d043","wallpaper/help.en.txt":"78a84b043adfadd8","wallpaper/help.el.txt":"85f1f520b28d8885","aura/help.en.txt":"ad96c6161bb2ad74","aura/help.el.txt":"1588af55b89b16cf","photolab/package.js":"a9db5adfa8ab0b93","photolab/help.en.txt":"a3ab2028510a8f2f","photolab/help.el.txt":"fd844824e8d95fb9","whack/help.en.txt":"4edf02e709f366c9","whack/help.el.txt":"0b0099e6f06955fa","wordle/help.en.txt":"dfefe7d714836887","wordle/help.el.txt":"694fbe3851846068","wordsearch/help.en.txt":"dd7e6b61b3ad431c","wordsearch/help.el.txt":"bfa785a1022c8c10","xeri/help.en.txt":"d38e2ec6d778bf5c","xeri/help.el.txt":"b9b64d2df4856752","realm/help.en.txt":"9c5f3bb618f8cba5","realm/help.el.txt":"71351f1577b5ea56","banner/help.en.txt":"04edda0d5ff7c5d9","banner/help.el.txt":"8038712c67f22a5c","fieldwarden/help.en.txt":"880a5d532521fdaf","fieldwarden/help.el.txt":"b878985b0c6f2842","roots/help.en.txt":"fe10d1e169eb2f96","roots/help.el.txt":"6e30026da5899d7e","hive/help.en.txt":"ee0b1a4d53a64767","hive/help.el.txt":"8291d27d94588f6a","lighthouse/help.en.txt":"45cb0f40e617b33a","lighthouse/help.el.txt":"9c6828c6bc221f9c","ridge/help.en.txt":"c89798842dbb4647","ridge/help.el.txt":"32974eecc610ab28","maze/help.en.txt":"7d01dfc5c408b559","maze/help.el.txt":"d3a67c95a445637e","caravan/help.en.txt":"84213f69fb18e246","caravan/help.el.txt":"137d9e5df2ebaae1","orbit/help.en.txt":"3b2ab423e19b733b","orbit/help.el.txt":"2b372d1f29b5581b","starchart/help.en.txt":"0e7fa262afd6a1f7","starchart/help.el.txt":"8984bb568174d61b","clockwork/help.en.txt":"17fdfd03475bc8dc","clockwork/help.el.txt":"2961d6a461e1b76a","wayfarers/help.en.txt":"1b80110433a7b407","wayfarers/help.el.txt":"7ab8a959d2f627c1","crypt/help.en.txt":"86a3d7d1cd891a0f","crypt/help.el.txt":"1588146326121686","zen/help.en.txt":"e6565b68b21aa3bb","zen/help.el.txt":"9a90cf06d124b251","vendor/codemirror/cm-core.min.js":"1b5faa684e4e0921","vendor/codemirror/cm-web.min.js":"0be5dc1bfee5fac3","vendor/codemirror/cm-python.min.js":"2c69a6659577ace1","vendor/yaml/yaml.min.js":"7a2b078eb3273af3","vendor/codemirror/cm-go.min.js":"394c91778dc427fc","vendor/codemirror/cm-rust.min.js":"95ec4b7e2aa4494d","vendor/codemirror/cm-cpp.min.js":"eddec8176b9882e2","vendor/codemirror/cm-java.min.js":"bbcfee0f503c9861","vendor/codemirror/cm-sql.min.js":"9a3f4a23e5ce882b","vendor/codemirror/cm-yaml.min.js":"1120723119ab46c5","vendor/codemirror/cm-legacy.min.js":"badeb48589fdccbd","vendor/noto/NotoSans-Bold.ttf":"1f988ea9681683c9","vendor/noto/NotoSans-BoldItalic.ttf":"aa4c2bedb8fe67f9","vendor/noto/NotoSans-Italic.ttf":"61aafd431d3dddca","vendor/noto/NotoSans-Regular.ttf":"c1d65ec522212c77","vendor/noto/NotoSansMono-Bold.ttf":"63f8f4f116dd1fbb","vendor/noto/NotoSansMono-Regular.ttf":"ec5d9ab078872763","vendor/noto/NotoSerif-Bold.ttf":"232a47d7fd050444","vendor/noto/NotoSerif-BoldItalic.ttf":"8e2fc4342881fe12","vendor/noto/NotoSerif-Italic.ttf":"f554d79c44ec7992","vendor/noto/NotoSerif-Regular.ttf":"8c1d6b379824ca6a","writer/search.js":"86d070475f0364f2","characters/":"bc7e023f526cd8b2","characters/index.html":"bc7e023f526cd8b2","characters/search.js":"10f130e89790acbe","characters/characters.css":"5132cf28681d02e0","characters/characters.js":"772deb42bfbaa870","names/":"7b86344099a51340","names/index.html":"7b86344099a51340","names/names.css":"16296c45d9c5e688","names/words.js":"bd6d7590f8118c59","names/names.js":"c0d947db5b5c6cef","pixel/":"84563687d5fd0370","pixel/index.html":"84563687d5fd0370","pixel/pixel.css":"23f092d8c9017832","pixel/pixel.js":"2c23fb0fa83c962a","pixel/import.js":"152eb5f4018ce7c6","cycle/":"658b84b793cfd361","cycle/index.html":"658b84b793cfd361","cycle/search.js":"bf733d8222e85578","cycle/cycle.css":"24871f5e7c59a6cf","cycle/cycle.js":"baf57c0e95199c25","cycle/import.js":"0e6c638c8ab2e1cc","contacts/":"7cebd9352ad63c14","contacts/index.html":"7cebd9352ad63c14","contacts/contacts.css":"7141801a4b470a5b","contacts/contacts.js":"dca820f0ab390fcd","contacts/search.js":"b64a2d925db431ef","stock/":"c40918d8593b41c8","stock/index.html":"c40918d8593b41c8","stock/search.js":"1c6a764c4a4e1420","stock/core.js":"1b9e49f7f2e8e920","stock/stock.css":"349d38108fde66b6","stock/stock.js":"3b786c21a450ad50","stock/import.js":"e26d7890348d8a12","stock/shop.js":"ec0a887c4d997333","stock/consign.js":"5157ddd86be7496a","stock/prices.js":"f3978cafee363ef8","stock/pricelist.js":"a7feebf95d3a3258","stock/today.js":"e0d10ea4135cbf47","garage/":"f80888a6097ba92a","garage/index.html":"f80888a6097ba92a","garage/search.js":"1fcf1b2176b3b231","garage/core.js":"71eef9fd1f3e7634","garage/house.js":"f6d3ca19bfb2e27d","garage/garage.css":"7a1f75c553d71238","garage/garage.js":"1494538cdbfa306c","garage/import.js":"680eb5dad63bf3d7","dice/":"ce0bf6293f687c61","dice/index.html":"ce0bf6293f687c61","dice/dice.css":"0de8150018b82c34","dice/dice.js":"48bede9fa1a4e0f1","petcare/":"34669326503b312f","petcare/index.html":"34669326503b312f","petcare/search.js":"fb8714679a7890dd","petcare/core.js":"d944a056fac6a523","petcare/house.js":"f1dd1b42dd3d3827","petcare/petcare.css":"4fe7c5495dd5c0a8","petcare/petcare.js":"0d3d707d4ef3627a","wheel/":"2e9bbcfe593150e8","wheel/index.html":"2e9bbcfe593150e8","wheel/core.js":"78a8b8469df9d646","wheel/view.js":"d5524906f6e102a3","wheel/view.css":"ca3b784cd322b579","oracle/":"2cfcf248ffa9b04c","oracle/index.html":"2cfcf248ffa9b04c","oracle/oracle.css":"53e7e8ad4d7b7fcf","oracle/prophecies.js":"6f2508d89ffd99d5","oracle/oracle.js":"3d2584a711eda9aa","oracle/help.en.txt":"6b0ef3cf0e0a2012","oracle/help.el.txt":"7cf41e3e853c7c3b","slides/":"bde8acaabf189725","slides/index.html":"bde8acaabf189725","slides/search.js":"2716213ee0b722c1","slides/odp.js":"cef56c448ff106a4","slides/mdimport.js":"8b9a47356a547445","slides/slides.css":"fae3ceccca7e0e23","slides/core.js":"7473eb2ec3d5e708","slides/dk.js":"a59c9aade7a7ca19","slides/app.js":"12900699e1faff54","slides/editor.js":"4465434fc701b358","slides/text.js":"ccc935f11eb63e42","slides/panels.js":"e25b0a8b7a5b553a","slides/io.js":"165e03a931aa94ec","slides/help.en.txt":"f803a0d37417a4db","slides/help.el.txt":"f5b32f4afa135d0f","baby/":"c2757b282b0b4597","baby/index.html":"c2757b282b0b4597","baby/search.js":"a0fbd534a83b2a3f","baby/baby.css":"9c6d7d9d606dcdec","baby/core.js":"1a63bf8e2e828529","baby/house.js":"6e7f38115c755a00","baby/baby.js":"88be03818bc36394","baby/import.js":"df4fe0d7ad2c980a","passwords/":"6091c35a8f80ae07","passwords/index.html":"6091c35a8f80ae07","passwords/passwords.css":"6cd77d7c9effb793","passwords/passwords.js":"7b077dda53770fd1","passwords/pwcore.js":"8f52b776f9ccc07e","passwords/words-eff.js":"3a17072de1e2e0b5","passwords/common.js":"d31abf3c0af092a0","device/":"1709dac4eedf33d5","device/index.html":"1709dac4eedf33d5","device/core.js":"269e737a58d22af9","device/view.js":"a65031c3d1e6b23d","device/view.css":"d784913817486c2b","assistant/":"33a8407bab88c941","assistant/index.html":"33a8407bab88c941","assistant/assistant.css":"64a42afa3ef9c916","assistant/doctext.js":"c27facb26a11a176","assistant/core.js":"0bb1748b8ea6dc71","assistant/claudefiles.js":"99bad4e931e32ee1","gate/filecopy.js":"466487356461f2a5","assistant/imgai.js":"3b5a12c6de93bab1","assistant/summary.js":"c417a0ef525587d2","assistant/assistant.js":"b0c2631332d7da10","assistant/import.js":"08bb415e1eaa7ab9","assistant/threads.js":"c943de9f919a5f4c","assistant/routines.js":"a2b827b996840329","assistant/rtplan.js":"eeeb9916a107a0b6","assistant/rthost.js":"7709ee4709d4e580","assistant/webllm-worker.js":"1db8a657e117eed7","assistant/help.en.txt":"8d19bf5a160b961f","assistant/help.el.txt":"dac8aea23ebb42ea","share/":"acb6f312e6f62da5","share/index.html":"acb6f312e6f62da5","share/share.css":"c8dc51dcafa566ae","share/kinds.js":"95a8c545beddbb5c","share/send.js":"ef522fa6d98d9c24","share/view.js":"f5e030ce6e721eb6","share/relay.js":"d672324e2920af0e","share/out.js":"147fb3551f79a407","share/album.js":"4cce79f76724960d","send/core.js":"0a93db6b013970d1","send/detect.js":"9adc52338c8ca1b0","send/sheet.js":"d89a1cd273f7a413","commands/core.js":"3cc2b2cf6159f631","commands/bar.js":"218657e9a700c08d","settings/":"b403479f59caa30d","settings/index.html":"b403479f59caa30d","settings/tools.js":"393362657f8a1351","settings/health.js":"89d7afcca73fa5c7","settings/langs.js":"97abb871895e35aa","settings/settings.css":"303a2eab2b7b9c41","settings/core.js":"a828d3899b0c0783","settings/report.js":"7995dadb16072a00","settings/settings.js":"225d6d86a5c94199","settings/translate.js":"d41773a4b22e8527","settings/search.js":"e0012620e0ada9a2","settings/fonts.js":"9324be9b55d9430d","settings/fonts.css":"eb76c3be8eae0fe1","settings/screentime.js":"71c310f80419f08a","settings/screentime.css":"04332c407b43134b","settings/help.en.txt":"d031845d7eb6a380","settings/help.el.txt":"e1804584ff27730f","startpage/":"6cc5a0e762c1036b","startpage/index.html":"6cc5a0e762c1036b","startpage/startpage.js":"2fc3ec1e657f7260","startpage/startpage.css":"5a39208b5c4b181f","today/":"e039de8b392c6d1d","today/index.html":"e039de8b392c6d1d","today/today.css":"9091d66ce3ecb8b6","today/today.js":"61e88f0e863a1146","today/agg.js":"07bc1246e4855418","today/host.js":"7c083296072f4d29","today/help.en.txt":"29e45261b51f4ecb","today/help.el.txt":"dd305994484a4f64","automations/":"1e446f3e92ecae1c","automations/index.html":"1e446f3e92ecae1c","automations/app.css":"5ce56f3f7f9e2980","automations/app.js":"52dbc8737ba7308e","automations/core.js":"ae9f7992154bedc0","automations/claude.js":"7642cf6e243f8070","automations/host.js":"ea0c23322caede50","automations/hookin.js":"2f8f74bd08db0b1d","automations/bridge.js":"3835d659993e3553","automations/search.js":"ef459e86951c1c36","automations/help.en.txt":"a290f98391b8edd4","automations/help.el.txt":"34d6c649a34f6d66","calendar/occur.js":"5a51d9651d2225fb","calendar/zones.js":"ac7a37596e83d49b","todo/core.js":"eba511210e48cd9e","quote/core.js":"3ffc6cab3c6aa3d7","kanban/core.js":"15707f4b40f04846","contacts/dates.js":"c0425b0ff2dc3aa5","contacts/vcard.js":"56afb12f5a959d37","contacts/dav.js":"6b64f56c22b3c017","todo/today.js":"29e70e0d86f1eb03","kanban/today.js":"e43c93e80e2086f4","contacts/today.js":"be177ea9b94583f6","contacts/importplan.js":"d14f756e8312c1bd","contacts/accounts.js":"c16a303b5eb65011","contacts/oauth-callback.html":"dd50abab1bf83f3c","contacts/oauth-callback.js":"41c37bb99d34b2b2","habits/core.js":"90702acac97c78a6","mail/today.js":"0adac1afb55af3f0","meals/today.js":"182cbadf12638cc5","budget/today.js":"732930dadc5d8a6a","health/today.js":"c764822d622f2bc1","fitness/today.js":"7797ebc5744b5b00","habits/today.js":"d991584c4353bccb","cycle/core.js":"69d308074b07b8dc","mood/core.js":"393ed8f5bd9dea51","minimalism/core.js":"507ef03f4d181514","cycle/today.js":"107f804542be07ea","mood/today.js":"19219e20bccc3ae1","minimalism/today.js":"87a01a1c0d4d9060","familytree/today.js":"20f0c9d9adc924fc","weather/today.js":"25dd1d1efc6972c7","time/today.js":"de819e8c8000e5bc","calendar/today.js":"5a1e3dbf25551a2d","plants/today.js":"1cc5388fbb0b36c9","chores/today.js":"db91aa78cd0140b4","petcare/today.js":"25d97543cd22e06b","garage/today.js":"209a1920dcf6b581","travel/today.js":"d9e37bb40087d8e2","timesheet/today.js":"7790ba740241465a","shelf/today.js":"ffe689085e538086","water/today.js":"9c1f903ac51a2678","baby/today.js":"a1fa1fa19aebf62f","netizen/":"40e02b6c468c2e17","netizen/index.html":"40e02b6c468c2e17","netizen/netizen.css":"cdee33e126571f06","netizen/netizen.js":"3a7d2155142398f3","wallpaper/":"3a7212523cb1147a","wallpaper/index.html":"3a7212523cb1147a","wallpaper/art.js":"a5e69eb0d248182b","wallpaper/land.js":"26fd86505c3335fe","wallpaper/wxdesk.js":"7a8a85dd23efcec4","wallpaper/wallpaper.css":"591d66ef6dabca25","wallpaper/wallpaper.js":"86c5f3ea40858d6b","trees/":"213fe2e29ba13ee2","trees/index.html":"213fe2e29ba13ee2","trees/core.js":"f3866bdbd20944f5","aura/":"809722afa61555ee","aura/index.html":"809722afa61555ee","aura/aura.css":"7dac210316d58b15","aura/core.js":"c42ed5d39251df80","aura/aura.js":"cd2ccc6cd080a84d","photolab/":"71ab08f3c6270e85","photolab/index.html":"71ab08f3c6270e85","photolab/photolab.css":"b9eb6a74473c61c0","photolab/core.js":"f3bd3e22d552951e","photolab/blendx.js":"fc8ca5032831fbb8","photolab/tiles.js":"3ed4eb78232bd396","photolab/history.js":"1c5e79eb41845b65","photolab/select.js":"e47de66260f5f183","photolab/guides.js":"d9c2579045f0f002","photolab/paint.js":"7775526d9bfa6650","photolab/resample.js":"6db539837449c1a0","photolab/warp.js":"90a22544ea8d9d96","photolab/adjust.js":"f3eff873a3ca33d0","photolab/filters.js":"0ccda3fc93ffd881","photolab/store.js":"40bd19b1baf75b7b","photolab/psd.js":"b2016b18e7d77836","photolab/psdinfo.js":"6ba926a262ea42b7","photolab/xcf.js":"453466f5f4a52f5d","photolab/ora.js":"f36992721aa52b25","photolab/xmp.js":"644d23117ddc46af","photolab/strings.js":"e6036c2890fa8f49","photolab/app.js":"0d4a55d889b0c6c5","photolab/view.js":"b752958dcb618e95","photolab/jobs.js":"8995a7e876c3671c","photolab/worker.js":"895e5b24d81421ba","photolab/tools.js":"f5b6b939b894d9ec","photolab/ops.js":"3b17d9200ff142d9","photolab/lens.js":"9575ac2729fccf9a","photolab/lensui.js":"c202057dda8b1d06","photolab/stack.js":"73edce42e150eb94","photolab/pano.js":"bb5a81644687ffc6","photolab/tether.js":"7fdf86fa0dc0b4ff","photolab/stackui.js":"66589bc510cb131a","photolab/io.js":"c5f54d64d69a5fb8","photolab/home.js":"95d41a26bd51266e","photolab/panels.js":"1365f6b4ff450b41","atelier/":"1f5b9b74b4fed98f","atelier/index.html":"1f5b9b74b4fed98f","atelier/search.js":"ca9e5fafdc20a57a","atelier/atelier.css":"702a1849b914f05e","atelier/library/icons.js":"0eb6b09ebc640016","atelier/presets.js":"22d9414b8a1d3944","atelier/templates.js":"a3ac28a1e4e673f8","atelier/ax.js":"28e992267617f756","atelier/blend.js":"fdaf7dcdf54156c2","atelier/vector.js":"c7b7a350cba3ec57","atelier/svgin.js":"fdb6c27a554c45ef","atelier/pdfin.js":"afb0c3edc1d930a8","atelier/canvafx.js":"e4126326b380ab2f","atelier/anim.js":"5c3941a22ef94028","atelier/morph.js":"b380d27c8bf4565e","atelier/core.js":"8a968e0c8531e7aa","atelier/photofx.js":"c143d126ad5af0eb","atelier/draw.js":"fd69a679f9e0d531","atelier/editor.js":"2c6ab7e4489c1dba","atelier/panels.js":"ca788f04d5dd155a","atelier/sources.js":"174f2fd5c46ce2be","atelier/packs.js":"dd9cde2042568f2f","atelier/meaning.js":"c43fa0ec5789fc3f","atelier/check.js":"0885c6a52076ff9e","atelier/chat.js":"f857311c89216a92","atelier/photoai.js":"af0652f9d31bf2b3","atelier/graphics.js":"bb057233af58be8a","atelier/translate.js":"e104bafd2cc5e6b2","atelier/voice.js":"cb606d654c8ba452","atelier/photomeaning.js":"1a4afc97b7bb874f","atelier/restyle.js":"984aa6b722eaf5eb","atelier/fonts.js":"947f12bab41642df","atelier/brandkit.js":"78a491c64eb9f8dd","atelier/style.js":"6768af3206b1b9e4","atelier/swatches.js":"02bbb051cd25f45b","atelier/brand.js":"448b853cf7a25296","atelier/folders.js":"1d6b0b91cb6f54cf","atelier/homefolders.js":"eb82c2d8c226b05f","atelier/relayout.js":"240817739b848e32","atelier/aitext.js":"95595539e5810656","atelier/cutout.js":"bd650006e141b9d0","atelier/cutout-hq-worker.js":"db5d324e35a3cfda","atelier/inpaint.js":"52112935fd3bff51","atelier/ai.js":"15002b391d488688","atelier/editpic.js":"5a7df43ba3905b28","atelier/magic.js":"363890a3f6f49b62","atelier/smartai.js":"c015430e8954ee30","atelier/smartpick.js":"5cbc4030aaca0117","atelier/imagine.js":"a62ee451ff2d61a6","atelier/magicai.js":"579e755d671cf44a","atelier/magicdesign.js":"bdb01a15231aa76d","atelier/collage.js":"387b705715cba2f4","atelier/bulk.js":"4aff52ca1338409f","atelier/kit.js":"db443526f57cd6fa","recipes/core.js":"aa386144b4701ad7","recipes/ui.js":"38d337ba1383dc03","recipes/share.js":"125210df9f1995cf","atelier/recipesteps.js":"4645419ac1c44679","atelier/recipes.js":"cf310a7f7b158583","atelier/commands.js":"5f2a0fe4dfeaa631","atelier/assist.js":"a38563476c68de1a","atelier/clips.js":"257942806d04d679","atelier/video.js":"0cad077019c8f1fc","atelier/gif.js":"e5ff617bf722acb6","atelier/gifdec.js":"61254352118e7da8","atelier/motion.js":"c1291a15f53910fe","atelier/zip.js":"7aad95973aaee2e1","mockups/":"c1753c631ad054f5","mockups/index.html":"c1753c631ad054f5","mockups/mockups.css":"80266dd8d54adc3b","mockups/core.js":"25c77f094ee5e65e","mockups/print.js":"fb996ded8f20cf00","mockups/scene.js":"781985c3ce8f1199","mockups/surface3d.js":"aaba159e065ffa74","mockups/goods/media.js":"0b6f8e9b44b6a1f6","mockups/goods/media3d.js":"cbd1bb105ceb51f7","mockups/goods/analog.js":"629485400927634f","mockups/goods/analog3d.js":"5ec82e85474cfc8f","mockups/goods/small.js":"71c44eac9bd411ed","mockups/goods/small3d.js":"1e944f31384a2104","mockups/goods/home.js":"d638fddf8021c20c","mockups/goods/home3d.js":"2be95d77cca9a42d","mockups/goods/cloth.js":"c06d6905e3ff53f0","mockups/goods/cloth3d.js":"8816141981f1606b","mockups/goods/combo.js":"f3f8ed9651255e07","mockups/mockups.js":"dde1eaae820a921c","mockups/commands.js":"8b3e2ca18821d077","mockups/assist.js":"68f5bc644d2471f3","mockups/search.js":"ca522fba6bdfe8c2","mockups/help.en.txt":"4c2948e8f38e2f98","mockups/help.el.txt":"f5ecccc4daae9717","vendor/three/three.module.min.js":"e2b5ee6bccd38fd6","vendor/three/three.core.min.js":"61ba0df005b05991","importkit.js":"7f7a69db43f8249d","emptykit.js":"953d363c7813ebdc","emptykit.css":"c8553896a64d5788","emptykit-ex.js":"9da7652741af7760","vizkit.js":"faae94fd97c4ebdd","audioviz.js":"b762ea165329beea","bundle.js":"6e526975708002f2","recordpkg.js":"5279b27d2167aa61","habits/package.js":"e1e2be494dd7106a","water/package.js":"6e04c55d60c225c1","chores/package.js":"0b8f1709b6aa7ce5","scores/package.js":"0a5f860e3aff497e","cycle/package.js":"92ac475023c59b1a","mood/package.js":"a8482da9c40e49e9","calendar/package.js":"8e9a68b597ffde26","contacts/package.js":"46719202c9569dd7","bookmarks/package.js":"4d5a23df4a99fa58","feeds/package.js":"f6c50e9d2c9d9798","podcasts/package.js":"c1549d4a0983886d","meals/package.js":"979cc5104566b19f","stickies/package.js":"630ec54c517b5999","crm/package.js":"5b6475741d72acb7","quote/package.js":"d8909c27dc20fc33","timesheet/package.js":"3749d7055e8fdfff","stock/package.js":"76be5d0a61b0314c","budget/package.js":"552883d50e04a99b","invoices/package.js":"ad753843cf451b8d","invoices/acctpack.js":"e53e113ebae8a9c5","invoices/pdfin.js":"6295b63d13d8ba98","budget/links.js":"9905d8b7299525f0","budget/shop.js":"714bc50d20078c42","split/package.js":"35223c062ccdb9cf","diary/package.js":"0767f6b6df5617a3","health/package.js":"4e2b9ad40de4f52e","fitness/package.js":"cc75e8f9316df593","baby/package.js":"90dc7579144d99c1","petcare/package.js":"94959b9d5d134984","plants/package.js":"135a6c20ce34d554","garage/package.js":"253afc38cba1d045","library/package.js":"00a86f44abb5231e","shelf/package.js":"4d4536979a38ab2e","signature/package.js":"86929a497bdb9263","newsletter/package.js":"fbefe25708502aa1","storage/package.js":"7c1e95a405f37044","converter/":"c567136d75d8f6ba","converter/index.html":"c567136d75d8f6ba","converter/converter.css":"e3284caacd8e1b96","converter/registry.js":"f21dd4b85a42a738","converter/anyformat.js":"b756189fb708e52a","converter/core.js":"e4e5744764ced38e","converter/converter.js":"794499f9b470a989","converter/office.html":"846b6c060f58a2d4","converter/office.js":"545154eebdd8f9e2","converter/office.css":"de2c7dd55da53c79","converter/help.en.txt":"1955a3221e0a6e22","converter/help.el.txt":"d99af0bb26c9947a","flashcards/":"5bc42beff9f55e89","flashcards/index.html":"5bc42beff9f55e89","flashcards/app.css":"015bd64cbe60fb36","flashcards/app.js":"07c12199ae36f3f9","flashcards/core.js":"e5504635b61694a0","flashcards/fsrs.js":"431fe670534716f8","flashcards/media.js":"0d610666ad4c229b","flashcards/sqlite.js":"c7f90bd02ba9a6df","flashcards/anki.js":"6c0412f52ad53446","flashcards/make.js":"4da27c98db428686","flashcards/due.js":"f1d50b0c64194e45","flashcards/today.js":"bd1d018b20b75344","flashcards/stats.js":"d255dca976c5c0dc","flashcards/package.js":"fa18e3a33faf3b19","flashcards/convert.js":"38d7c86a3c10de63","flashcards/search.js":"bb2fb135bcfe5a4d","flashcards/help.en.txt":"68f01d18be2649df","flashcards/help.el.txt":"fa24367da96abc7b","typing/":"4d3b8c165a7ac3a9","typing/index.html":"4d3b8c165a7ac3a9","typing/app.css":"4263b9c648aaa6ac","typing/layouts.js":"e03a2f35be3696a5","typing/words.js":"73d7956b3ab326a3","typing/course.js":"19457e59158d7eb9","typing/texts.js":"b58c36eed7938518","typing/core.js":"7a40a7b870a75b66","typing/due.js":"29bcc393e281db52","typing/today.js":"3d73c7aa803d90b3","typing/search.js":"92433eb9bde71777","typing/rain.js":"582b5cc60272fb9f","typing/app.js":"af471804dc00ba77","typing/help.en.txt":"991fec3efb0fafd5","typing/help.el.txt":"66c0547c0ca4b6bc","scanpdf/":"71e32c5805220fb1","scanpdf/index.html":"71e32c5805220fb1","scanpdf/scanpdf.css":"c1f7f356965a5c9c","scanpdf/core.js":"1c5d56bf9386db42","scanpdf/scan.js":"cf986783de3d9989","scanpdf/device.js":"a33a2705ce64b943","scanpdf/ocr.js":"507461b370e7d18f","scanpdf/pdfops.js":"5c4a2cd9ab97a92a","scanpdf/sign-core.js":"5096dedf80187d48","scanpdf/today.js":"26024f95cca7472c","scanpdf/sign.html":"e944c589caa7d681","scanpdf/sign.js":"625539865889f44b","scanpdf/sign.css":"8a8d8d70e6c20696","scanpdf/scanpdf.js":"957f693ac264abec","scanpdf/search.js":"8ac7c3e29969fe6d","scanpdf/help.en.txt":"7be6fd5af88580d2","scanpdf/help.el.txt":"9f4cb0962ada9d90","vendor/pdf-lib/pdf-lib.min.js":"2d8e83696f30f477","vendor/pdf-lib/fontkit.umd.min.js":"d8df561b9fba98e2","google-import.js":"914b1fe255256fc3","davkit.js":"e9df91993cc962fd","davsync.js":"93b6096ff02c7a43","enrich.js":"b9931d23024f55dc","enrichui.js":"32695942c745c9ee","atelier/pptx.js":"4ae747ca2f79e74e","atelier/pptxout.js":"1e886b7a568b2ffc","atelier/canva.js":"9f470ce48c752a72","atelier/canva-callback.html":"bc7aa552b0f585c7","atelier/canva-callback.js":"dc4f3b84c2260aae","atelier/io.js":"b6ab4bf683cbb935","atelier/help.el.txt":"92256ba2b33d7b4d","atelier/help.en.txt":"4afdf9d20c0f9006","minimalism/":"cf5ccf8fe63afe10","minimalism/index.html":"cf5ccf8fe63afe10","minimalism/search.js":"920fa26eeff2c1eb","minimalism/minimalism.css":"933df99e91deae24","minimalism/minimalism.js":"570960536422d7fd","minimalism/content.js":"2c55ebca92ec87bb","split/":"61a04acd750ac352","split/index.html":"61a04acd750ac352","split/search.js":"7e9b9f07062d1262","split/split.css":"8af39995ddf859a3","split/split.js":"d520616cdd237e5d","split/import.js":"965e0c889fd28a84","split/house.js":"d8557056bf70e519","base/":"3697e3853d231d6f","base/index.html":"3697e3853d231d6f","base/app.css":"41e76b3cc0d676c8","base/core.js":"8b553813dca07b78","base/app.js":"69f12e3f1f396960","base/search.js":"cfa07b6216f0264e","base/package.js":"441fe64945675f91","base/feed.js":"0a9d2ccf66f0399f","base/today.js":"7573c0a42949242a","base/help.en.txt":"7f675fbe68cafdf3","base/help.el.txt":"f854aacf0fe97288","spreadsheet/":"9d00d2e293108ba1","spreadsheet/index.html":"9d00d2e293108ba1","spreadsheet/search.js":"3d12aa330ea8db6e","spreadsheet/spreadsheet.css":"502b19a3fd4d2205","spreadsheet/spreadsheet.js":"620aa8f6728e2f18","spreadsheet/sheetimport.js":"a7afa7673f3966b5","spreadsheet/convert.js":"0d9f1d08ad891aed","spreadsheet/platforms.js":"8c6245701636d295","podcasts/":"2fe02d24e82989dc","podcasts/index.html":"2fe02d24e82989dc","podcasts/search.js":"e7fa9f0314490d36","podcasts/podcasts.css":"a7c5884f4ba69b28","podcasts/core.js":"29447a16ee863bae","podcasts/store.js":"97a72252d894cc0c","podcasts/host.js":"dc1e45bb8f290e37","podcasts/podcasts.js":"4a828d8dd124fd16","music/":"98910488adff7daa","music/index.html":"98910488adff7daa","music/search.js":"3fe6e2b80949e9fa","music/music.css":"a1c4e6214a03c0b5","music/core.js":"b46f6d3268df88f5","music/store.js":"169db16e18397211","music/host.js":"32501719be3a910f","music/library.js":"d7b5c84687364f30","music/open.js":"3556761c01c6ed71","music/artists.js":"00bfa50e95a4145c","music/lb.js":"7eec6cba83914554","music/servers.js":"7830f2c20f1af346","music/mixes.js":"73e7b4ebc969d0bf","music/music.js":"4f50760d560c51c0","music/today.js":"afa6a1dd59ae89b8","radio/":"46e907b510dff69e","radio/index.html":"46e907b510dff69e","radio/search.js":"e00e86ee9dc50f83","radio/radio.css":"957cf0758b9e100b","radio/radio.js":"abac1387a0f65e3b","radio/import.js":"f2cb743796a63af4","mixer/":"1e813e4a3955cf6d","mixer/index.html":"1e813e4a3955cf6d","mixer/mixer.css":"a5b84a062d17d436","mixer/mixer.js":"4fa2a506ab9d71ab","mixer/engine.js":"3d06423baabebfc1","mixer/search.js":"0ab651c0ae9270b0","ringtones/":"3a77815fd27b190f","ringtones/index.html":"3a77815fd27b190f","ringtones/ringtones.css":"0ec44efbc84e30fd","ringtones/core.js":"588e23ed811198f9","ringtones/ringtones.js":"9aee8dd4c23d20c7","ringtones/search.js":"c3d5fe4436cb9974","studio/":"5d7baa5b07a72eb3","studio/index.html":"5d7baa5b07a72eb3","studio/rhythms.js":"0278c91a14567bf3","studio/pocket.js":"5a7712edbc01991f","studio/pocketcore.js":"977bd33568402059","studio/nullfx/rhythms.json":"155fa7125e2b4d5a","studio/studio.css":"c337005c5b319e95","studio/core.js":"e17223da8ca5b323","studio/studio.js":"278cc53da916e213","studio/musicxml.js":"cb15aecd80d1fbe0","studio/package.js":"123bde51ae0e85f0","studio/commands.js":"99463a5cb26deb62","studio/assist.js":"83d3d28e4117a5d1","studio/rec.worklet.js":"ef78141599f8d81b","studio/fx.js":"40454bb4ea87f80e","studio/remote.js":"dcbabe2e23445d4d","studio/nullfx/runtime/eel-rt.js":"c1b7f4ddc7e0f7d9","studio/nullfx/runtime/null-fx.js":"8f4a535d5804f50c","studio/nullfx/runtime/null-gfx.js":"02b8fcf7ea851b01","studio/nullfx/runtime/null-node.js":"8555270b478c7b12","studio/nullfx/runtime/null-render-worker.js":"c07839ba0da999e6","studio/nullfx/runtime/null-render.js":"6fd71eb40034ff3a","studio/nullfx/runtime/null-state.js":"9b3df3856a1e1ec9","studio/nullfx/runtime/null-worklet.js":"b2af621da8f2cb8d","studio/nullfx/runtime/sfz2null.js":"2907b7d2e2da9d31","studio/nullfx/fx/index.json":"d754d19a29aa9afd","lyricsync/":"f68977351c65fcf5","lyricsync/index.html":"f68977351c65fcf5","lyricsync/app.css":"355782a766806039","lyricsync/core.js":"f12101521c6638d2","lyricsync/formats.js":"85ac8e8c9b1b815a","lyricsync/wave.js":"28f8943c1ea405a4","lyricsync/id3.js":"4fc4bdecf1490f4c","lyricsync/align.js":"334f99bb5890b2bc","lyricsync/chords.js":"6e012a5690e7abfe","lyricsync/sets.js":"e60a57512afd8097","lyricsync/diagrams.js":"161ffe3db0fc696c","lyricsync/sheetpdf.js":"92250875c05c137f","lyricsync/app.js":"2ff91301c4c7615b","lyricsync/search.js":"f4d4b99e5be02ab8","maps/":"73dc2bde35bd8eb7","maps/index.html":"73dc2bde35bd8eb7","maps/search.js":"5a74fcc0fab16984","maps/maps.css":"56a9d64c1e928972","maps/route-core.js":"32912356e14d8bc8","maps/tools-core.js":"b4cc7f3b313c94a3","maps/transit-core.js":"0875ef31bab3373e","maps/transit.js":"7da1682b06e88c5b","maps/transit-pack.js":"d55e31725b2b88db","maps/transit-raptor.js":"228ccf5fa6049698","maps/today.js":"a6e00b27a3f142c3","maps/tt-core.js":"f424852f900985cf","maps/tt.js":"e564a3ef7a694728","maps/terrain-core.js":"851a837404b0653e","maps/terrain.js":"6c089039f99ad378","maps/imagery-core.js":"bd6a53827cd1b988","maps/imagery.js":"38932e6ff44094b0","maps/imagery-index.json":"432773568f7c7712","maps/changes-core.js":"5c59f862f62d4d16","maps/osmcheck-core.js":"d8e8971b5de29031","maps/changes.js":"71c0089ed93a39af","maps/deprecated-tags.json":"f09b5cb1910c1f53","maps/scribbles-core.js":"8be013bc169fdd98","maps/scribbles.js":"ed1da5399914bf6a","maps/panoramax-core.js":"3e25633b844c67ac","maps/panoramax.js":"7472250a7380aa46","maps/trace-core.js":"daf34534fd085a3e","maps/trace.js":"5401796f1d4e16f5","maps/tools.js":"10c035a378a23e72","maps/where.js":"e9c6ed6c689fc7b5","maps/planner-core.js":"efca3846503c4b38","maps/planner.js":"12523eddd5a0f826","maps/fav-core.js":"e0cf470bb936b9c3","maps/fav.js":"214e3c734bb7ce4a","maps/hh-core.js":"b1602ad20cd13705","maps/hh.js":"2059a7ec274feaec","maps/discover-core.js":"cf51b0188479da32","maps/discover.js":"b71e8e8e7902525e","maps/maps.js":"5d24f1ca4869879e","maps/import.js":"593b1282b824451b","maps/import-ui.js":"eca62b809e3379aa","maps/package.js":"8a75750f89cc1afe","maps/package-ui.js":"d148990ad13cbcd2","maps/osm.js":"0e6ac25396243e6a","maps/osm-api.js":"8911a6d49eadfe55","maps/notes.js":"864b6e4c2c207573","maps/osm-callback.html":"912abe1d956e6c8c","maps/osm-callback.js":"787e43e96de672cb","maps/poi-core.js":"6b742e5321d281df","maps/everydoor-core.js":"55006c2f97822760","maps/poi.js":"48eae4a0e4c8ca11","maps/entrances.js":"0035101475d91b4f","maps/presets-data.js":"cdb2f107c9783745","maps/tracks-core.js":"395b5fe47b9898b3","maps/follow-core.js":"a1e70f7117891890","maps/where-core.js":"c3fcb54821257d93","maps/tracks.js":"14ebd85d930133d5","maps/heat-core.js":"96b23effc7f11522","maps/heat.js":"8716e907cb34ca13","maps/heat-worker.js":"041a300ece220fbb","maps/quests-core.js":"f2132f575dd4413c","maps/overlays-core.js":"c61974d76864c682","maps/quests.js":"2af95b71199ad16c","feeds/":"3c02b9b258932b1d","feeds/index.html":"3c02b9b258932b1d","feeds/search.js":"88fb1035ac7c2abd","feeds/feeds.css":"a2871598270733c3","feeds/core.js":"a712de07131410f4","feeds/sanitize.js":"ae75f731959743a6","feeds/fetch.js":"e535a3ca3d926b5a","feeds/extract.js":"9f5ee5996262e2e7","feeds/feeds.js":"7c0036c5e62b309f","feeds/youtube.js":"405e977db78234d4","museum/":"442c2f15fb1da1a1","museum/index.html":"442c2f15fb1da1a1","museum/museum.css":"b94ed2ee7a287304","museum/core.js":"7cebe0b20767887d","museum/museum.js":"5a61e3625bc1017e","museum/help.en.txt":"f329255cbef5d610","museum/help.el.txt":"ea1f75c4ce302262","vendor/leaflet.css":"803b85dd520f925d","vendor/leaflet.js":"db49d009c841f5ca","vendor/mediabunny.min.js":"9fb60523f8b2fecc","calculator/":"00d9d722315600bd","calculator/index.html":"00d9d722315600bd","calculator/calculator.css":"e78f414cf3bcee66","calculator/calculator.js":"fff004979921b02e","texttools/":"a3dce68bc495a534","texttools/index.html":"a3dce68bc495a534","texttools/texttools.css":"2d4bed667645d771","texttools/core.js":"d0d845ce8ccb8698","texttools/texttools.js":"6b7fe819e6a54a47","texttools/worker.js":"eeb675e0609400da","translate/engine.js":"e56c5ddb31faf913","translate/worker.js":"b4ea7b1707a682f9","translate/panel.js":"74ea9ea801884bd2","units/":"f4b15092aaa157f7","units/index.html":"f4b15092aaa157f7","units/core.js":"03808a70283b7f60","units/view.js":"836ed96a1d9c509b","units/view.css":"6d1b45da4db9ccab","units/search.js":"ace11161a9bcfbe0","stickies/":"279b3920c7437715","stickies/index.html":"279b3920c7437715","stickies/stickies.css":"08593d880f82515e","stickies/core.js":"a6bcb9f7eef3f51a","stickies/host.js":"3fb67c258a5800a9","links/core.js":"b1f103d0c5618174","links/host.js":"f0ab11c8f42bea63","gate/gate.js":"105e5776e2ad5291","links/woo.js":"5cc8e52651b4fddd","links/mydata.js":"4b2435746ae66bd8","links/mail.js":"060aff462116cefa","links/crm.js":"0567f07ff90ffd45","links/todo.js":"0b74f65853323d76","links/timesheet.js":"eb0c3a104395dca9","links/kanban.js":"2230df842545a673","links/bookmarks.js":"dff1b84446e37082","links/notes.js":"c2e02a40b0f5c9c3","links/sheets.js":"be0b711c0a00e588","links/pay.js":"b3cfb25201f6a0b8","stickies/stickies.js":"0c0d21d2803308e7","stickies/search.js":"93207f636e67b67a","stickies/today.js":"a4597c43942c2c42","pad/":"efad49efd2eae7be","pad/index.html":"efad49efd2eae7be","pad/run.js":"47398f4519153be9","pad/run.html":"a91a7cdb24f5d65b","pad/runner.js":"b51b2e56e6ac837c","pad/notebook-core.js":"1c21220458216d63","pad/notebook.js":"3da35859d8e9863e","vendor/sqljs/sql-wasm.js":"d6a9cc234ef1104c","vendor/sqljs/sql-wasm.wasm":"6918fd54c1192011","vendor/sqljs/LICENSE":"60a3f6e4d7b29b43","pad/git.js":"886ad1fec07fc434","pad/gitfs.js":"2754c35890ccab34","vendor/isomorphic-git/index.umd.min.js":"c11c031ceeb43d14","vendor/isomorphic-git/buffer.min.js":"235970df7d115868","vendor/isomorphic-git/LICENSE":"65b6a9169b1f2f62","vendor/isomorphic-git/NOTICE":"f335c4256a8f2f90","vendor/isomorphic-git/index.umd.min.js.LICENSE.txt":"7eabb5c6e4ec5b3a","pad/sitecheck.js":"ecb761a35d2bfc39","pad/app.css":"c1a3d7cb8985da23","pad/core.js":"5be8331bb553d51d","pad/search.js":"5ffc366b333d03f3","pad/eel2.js":"d558c37ac9ebcffc","pad/app.js":"bb7d26135295dc06","pad/devui.js":"3cdf5107548bacb5","pad/devtools.js":"9e05ae11824ea755","pad/regex-worker.js":"8a30b5bf2d119879","textcase/":"d3d067e57dd9389b","textcase/index.html":"d3d067e57dd9389b","textcase/core.js":"b5e8b05316cf7c1f","television/":"e93108c9d6fe1fee","television/index.html":"e93108c9d6fe1fee","television/search.js":"093e85853a9e6c12","television/television.css":"9aa76a7a1b6b1b84","television/television.js":"0eaa051f64c6d527","montage/":"76bbe0ac0d236d4b","montage/index.html":"76bbe0ac0d236d4b","montage/montage.css":"f759624fd1fd103e","montage/core.js":"a6e019eec6bb1ec4","montage/hash.js":"fa28f127846947a6","montage/gl.js":"a2aceaab7cd79b31","montage/media.js":"eb24e8f8d98ab43d","montage/player.js":"76065ceffed4b9be","montage/export.js":"7ad70d12a1ec3742","montage/montage.js":"be61e271a6462f59","montage/package.js":"4223e6ce1b92e2bf","montage/search.js":"56281e9ebe8b41df","montage/commands.js":"8e64b95f6325591b","montage/assist.js":"8f612a59f70e3048","capture/":"fc61aa65bfa05b24","capture/index.html":"fc61aa65bfa05b24","capture/app.css":"2b6d88b735fb6aff","capture/core.js":"3efee0b1f51c58c7","capture/app.js":"b61c58f3f465ae0f","memory/":"46c0abba005a4792","memory/index.html":"46c0abba005a4792","memory/memory.css":"b2d2fe6c9c382982","memory/memory.js":"59a958029e544e74","connect4/":"6af3bfc93fbad97a","connect4/index.html":"6af3bfc93fbad97a","connect4/connect4.css":"d263b12f424b842b","connect4/connect4.js":"c3e8a83ff4246e5f","dots/":"c3056ecce4e2322d","dots/index.html":"c3056ecce4e2322d","dots/dots.css":"9c057d53f8b2499e","dots/dots.js":"9d51858f411e48e0","tictactoe/":"8e685c696dee5ddc","tictactoe/index.html":"8e685c696dee5ddc","tictactoe/tictactoe.css":"e56e9acbd4968b8a","tictactoe/tictactoe.js":"1eafa41a0904668b","simon/":"cd08ef007b53998b","simon/index.html":"cd08ef007b53998b","simon/simon.css":"a1d35f31f515d65e","simon/simon.js":"2ab80e31663e920e","slider/":"489f0d650663234c","slider/index.html":"489f0d650663234c","slider/slider.css":"a79fc794b7f84a29","slider/slider.js":"4998fd9d5a832736","lightsout/":"f4ec25aea91c8c2e","lightsout/index.html":"f4ec25aea91c8c2e","lightsout/lightsout.css":"e5456e85ca86e6bf","lightsout/lightsout.js":"f48fc57b35467a36","petworld/":"587439790cf8471f","petworld/index.html":"587439790cf8471f","petworld/petworld.css":"ddb591466477f848","petworld/petworld.js":"7bcb82d87fa8f86c","whack/":"1142ab0c8a9e565b","whack/index.html":"1142ab0c8a9e565b","whack/whack.css":"a0834edc6d3d7278","whack/whack.js":"e7c5cead4defcbfe","snake/":"1d6b6b1b00a3ec8e","snake/index.html":"1d6b6b1b00a3ec8e","snake/snake.css":"1253c550b1c388a1","snake/snake.js":"b3c15cbbfc736ab4","g2048/":"53a3dc06924718d7","g2048/index.html":"53a3dc06924718d7","g2048/g2048.css":"1973b29086351202","g2048/g2048.js":"94f7c66250288c89","scores/":"5e1c83f37523bca1","scores/index.html":"5e1c83f37523bca1","scores/search.js":"bea683829dd2f861","scores/scores.css":"73cc3160bd5b5867","scores/scores.js":"eda26caa274f7739","scores/import.js":"1c2cc4fc6b102de8","wordsearch/":"19fe1edae336b0d2","wordsearch/index.html":"19fe1edae336b0d2","wordsearch/wordsearch.css":"409bcfe2897b7ad6","wordsearch/wordsearch.js":"136838410126771e","wordsearch/words-en.js":"77db4c8622711f0c","wordsearch/words-el.js":"54e0ec355fb59dcb","solitaire/":"ea422882abc9ae96","solitaire/index.html":"ea422882abc9ae96","solitaire/solitaire.css":"83828636e85fc3d6","solitaire/solitaire.js":"d4476828d85a578e","cardkit/cardkit.js":"56be1a5faedb9d25","cardkit/cardkit.css":"89f856bdee6bfaa8","jigsaw/":"3383bf09f9de88ba","jigsaw/index.html":"3383bf09f9de88ba","jigsaw/jigsaw.css":"0bd4544d498af761","jigsaw/jigsaw.js":"01ccc1947a548505","crossword/":"378e168426552051","crossword/index.html":"378e168426552051","crossword/crossword.css":"b52838159a8e7282","crossword/crossword.js":"99ee74451d5eeb67","crossword/import.js":"234954435fb88be5","xeri/":"cd42fa335479e74e","xeri/index.html":"cd42fa335479e74e","xeri/xeri.css":"0b3b71db56fcd8ce","xeri/xeri.js":"e43e0d54c9ed8d33","realm/":"5df31df8b6e2f06f","realm/index.html":"5df31df8b6e2f06f","realm/realm.css":"452be24c5ff90bf3","realm/engine.js":"ec09f550bd82f6d1","realm/campaign.js":"1f18071b3ed15c19","realm/realm.js":"6022c643687c4fce","banner/":"40862f38c54c4cd9","banner/index.html":"40862f38c54c4cd9","banner/banner.css":"58b28078c8755afd","banner/cards.js":"00dff6b83b35b929","banner/engine.js":"07c80b43bcd1ae7a","banner/puzzles.js":"c69a612c736a7b5f","banner/banner.js":"9f152daafd495a73","crypt/":"e3374ba06c5f569b","crypt/index.html":"e3374ba06c5f569b","crypt/crypt.css":"e322752108581ec2","crypt/items.js":"a67c04866a9e171e","crypt/engine.js":"04abd59b01f7790c","crypt/crypt.js":"503b877dbdf55e97","fieldwarden/":"246e50de147b6d5e","fieldwarden/index.html":"246e50de147b6d5e","fieldwarden/fieldwarden.css":"e3e7a35cb743b600","fieldwarden/data.js":"e2b53bba7c9abc98","fieldwarden/engine.js":"b61d2743cfe27499","fieldwarden/fieldwarden.js":"b8e232b51e74394b","roots/":"6c200ff8f3e3694c","roots/index.html":"6c200ff8f3e3694c","roots/roots.css":"614fa8c1af951f28","roots/engine.js":"9b01360ea57dc983","roots/roots.js":"e5c043529015e518","hive/":"324f80962dff7499","hive/index.html":"324f80962dff7499","hive/hive.css":"afac2a38819f3949","hive/engine.js":"d9a6dc7ab40619c9","hive/hive.js":"17c8bc2bd38a8bd9","lighthouse/":"494a0fdbfe4ae473","lighthouse/index.html":"494a0fdbfe4ae473","lighthouse/lighthouse.css":"a9ae74a3a6c78f96","lighthouse/engine.js":"739c88fe23d6b3c3","lighthouse/lighthouse.js":"c0c8871d199f8b01","ridge/":"502445d3f4d09570","ridge/index.html":"502445d3f4d09570","ridge/ridge.css":"a66281b19b450f83","ridge/engine.js":"2aaff900347a4744","ridge/ridge.js":"ba4e76d2e4323b31","maze/":"814d46ea8a1299ad","maze/index.html":"814d46ea8a1299ad","maze/maze.css":"ee023baaa92db578","maze/engine.js":"c385c88973062d07","maze/maze.js":"7901a04a9b923afb","caravan/":"a581d81849e90f43","caravan/index.html":"a581d81849e90f43","caravan/caravan.css":"60e9429bbce1acde","caravan/engine.js":"a1f3dfb33cbcc42e","caravan/caravan.js":"f1e294498099a49b","orbit/":"beb8dad6da9f7d90","orbit/index.html":"beb8dad6da9f7d90","orbit/orbit.css":"1e51f89e8e14b16d","orbit/engine.js":"904cf261f61a069a","orbit/orbit.js":"98944bf8b60237cd","starchart/":"7809f4e92c67c57e","starchart/index.html":"7809f4e92c67c57e","starchart/starchart.css":"0644d43fa6ca61fc","starchart/engine.js":"756c7de337569a85","starchart/starchart.js":"e15116edff2aa020","clockwork/":"6ffefa322aa23cdd","clockwork/index.html":"6ffefa322aa23cdd","clockwork/clockwork.css":"e15897acbad66c02","clockwork/engine.js":"43e686a838cc8d4f","clockwork/clockwork.js":"422374eed16a702c","wayfarers/":"2b5e1884217cd7ae","wayfarers/index.html":"2b5e1884217cd7ae","wayfarers/wayfarers.css":"49202f5fc448f0b5","wayfarers/data.js":"5c8655f754864b52","wayfarers/engine.js":"c63d59d55d899736","wayfarers/wayfarers.js":"6efbf0ec2d0ff317","wordle/":"b1e9d00cc60ea832","wordle/index.html":"b1e9d00cc60ea832","wordle/wordle.css":"437fe587b08856c8","wordle/wordle.js":"dd686d9a0e8716e6","wordle/words-en.js":"754f65a8a33a2839","wordle/words-el.js":"2875a091b9628ff3","backgammon/":"1a4890cb80238944","backgammon/index.html":"1a4890cb80238944","backgammon/backgammon.css":"426a2722b3a63897","backgammon/backgammon.js":"0ffa235b0616085e","battleship/":"19888e95f43f6c77","battleship/index.html":"19888e95f43f6c77","battleship/battleship.css":"faad2690bfc83e8f","battleship/battleship.js":"4a395baab4991b36","breakout/":"51f031cf777e53a4","breakout/index.html":"51f031cf777e53a4","breakout/breakout.css":"8cbfddf565a5fb51","breakout/breakout.js":"e0119388b6300778","bubble/":"82245cc9a9fffdfd","bubble/index.html":"82245cc9a9fffdfd","bubble/bubble.css":"c55eaa0f7587762e","bubble/bubble.js":"b7879804ee82a4f1","budget/":"ac5d7fba06f7ea93","budget/index.html":"ac5d7fba06f7ea93","budget/search.js":"bb1b41d76156f6dc","budget/budget.css":"3fbf44628eb4422e","budget/payments.js":"6804db162aa8920b","budget/budget.js":"eb589d66955f8f29","budget/import.js":"9fcae52ec074b160","budget/feed.js":"fb87e1a393a59a86","checkers/":"38590705b942f5fe","checkers/index.html":"38590705b942f5fe","checkers/checkers.css":"4bafd88d51dbf82c","checkers/checkers.js":"4ec050c2a6abdea0","chess/":"fc9126d41026cf2e","chess/index.html":"fc9126d41026cf2e","chess/chess.css":"f3db618121785062","chess/chess.js":"04795d1f9a9befe9","chess/lichess-callback.html":"4c15cc4e9e7ecdf7","chess/lichess-callback.js":"0fdccfdbfc76cb14","familytree/":"12872b92a7c02dd1","familytree/index.html":"12872b92a7c02dd1","familytree/search.js":"9473de3d968f56c5","familytree/familytree.css":"e22975a8eedcf5bf","familytree/familytree.js":"b7e05aec5353b365","familytree/ft-core.js":"653410469ce9dcff","familytree/gramps.js":"5414d0c0a5ab5038","together/":"4b39e8cec9902419","together/index.html":"4b39e8cec9902419","together/app.css":"41b7e8632a28df70","together/core.js":"2b908ae496348925","together/house.js":"c0853686095505e4","together/app.js":"fb139349d8da7cf6","together/search.js":"125dae06a526c306","together/today.js":"e97e236ed7f1884e","together/help.en.txt":"a06c4e5e187cc4ac","together/help.el.txt":"3bd3136694bc5141","household/":"afc39cd2f111b065","household/index.html":"afc39cd2f111b065","household/app.css":"6673a7be1145b925","device/screens.js":"81576a851737a6ce","device/screentime.js":"d96d8917c155730a","device/breaks-core.js":"8a8842fdd847dc48","device/powerat-core.js":"0d41407c49e10b9f","household/core.js":"32eb02df24261f0a","household/crypto.js":"31e6e5f53aecdadd","household/folder.js":"f5044b4f0c560797","household/backup.js":"cb794653d28bb9a5","household/recent.js":"bc0aba73ddeec0ad","household/engine.js":"f060a9b1ceff6e60","household/whole.js":"42548c00f281b041","household/share.js":"c54b615da5b3df18","household/group.js":"a07324f737f7e467","household/today.js":"fcd81191b069d78f","household/app.js":"6044775bc79596d7","household/search.js":"9125c87650080fee","household/help.en.txt":"19d23cebb9de1e9c","household/help.el.txt":"a349bfebcc9a9368","fitness/":"fcadc30a05edc213","fitness/index.html":"fcadc30a05edc213","fitness/search.js":"b3ee8e26d9c5339e","fitness/fitness.css":"91035eb6e7316331","fitness/core.js":"a79326a5dd6c5871","fitness/fitness.js":"6a4916c7f62015b6","fitness/import.js":"a6920b7f287f1d3c","flow/":"079889993b6e8158","flow/index.html":"079889993b6e8158","flow/flow.css":"a435c59f8c9e4292","flow/flow.js":"92f0504538d571bc","gomoku/":"0ed70d977e472040","gomoku/index.html":"0ed70d977e472040","gomoku/gomoku.css":"f3b11064c1aeef40","gomoku/gomoku.js":"67400d79bb60445b","hangman/":"5785bd6bdc6c9ee9","hangman/index.html":"5785bd6bdc6c9ee9","hangman/hangman.css":"3ba59562f6a197bb","hangman/hangman.js":"be76a2c85243c682","hangman/words-el.js":"e3399a1a9846452c","hangman/words-en.js":"a3c2882893d40c7e","hexagon/":"6dbdbb701e3923e1","hexagon/index.html":"6dbdbb701e3923e1","hexagon/hexagon.css":"5513f6e850a85f37","hexagon/hexagon.js":"f7f97ea3b2664c3e","mahjong/":"417bd29fcc29952e","mahjong/index.html":"417bd29fcc29952e","mahjong/mahjong.css":"bb23650186057732","mahjong/mahjong.js":"fb59f78fb2961635","mancala/":"e8157222e527bea2","mancala/index.html":"e8157222e527bea2","mancala/mancala.css":"5f0153337799436c","mancala/mancala.js":"6fbffe1fb2eb75a2","mastermind/":"c5441bfbfe5ce064","mastermind/index.html":"c5441bfbfe5ce064","mastermind/mastermind.css":"1d6ba9ca46f18f34","mastermind/mastermind.js":"9b19f17af5caaa36","minesweeper/":"b46a865cd193e003","minesweeper/index.html":"b46a865cd193e003","minesweeper/minesweeper.css":"5e592f2ac41e512b","minesweeper/minesweeper.js":"6b35f0c934e87514","nonogram/":"cab14943d009d5b7","nonogram/index.html":"cab14943d009d5b7","nonogram/nonogram.css":"e287a940d1ecc9af","nonogram/nonogram.js":"5f549c1f9d05cebb","pong/":"3f4c50a8d552f39b","pong/index.html":"3f4c50a8d552f39b","pong/pong.css":"4be01f34822209cf","pong/pong.js":"2d867ef7b02a6cca","reversi/":"c9e0466b6731b481","reversi/index.html":"c9e0466b6731b481","reversi/reversi.css":"c61bdad4d90c6a95","reversi/reversi.js":"295feb18965fca61","rps/":"19209c9cb25dc42c","rps/index.html":"19209c9cb25dc42c","rps/rps.css":"2c7a87522109ea0b","rps/rps.js":"6cb2881d000dd77a","spot/":"994ea3298cb9eb8f","spot/index.html":"994ea3298cb9eb8f","spot/spot.css":"a36de730ce72c9a2","spot/spot.js":"f2f0543642a1ec87","sudoku/":"43288fd3eea2ff08","sudoku/index.html":"43288fd3eea2ff08","sudoku/sudoku.css":"7b2a275470a0617c","sudoku/sudoku.js":"df670538d0fd2a1e","sudoku/import.js":"eb7c253ecb0298c1","tetris/":"296cdad2f78d6fde","tetris/index.html":"296cdad2f78d6fde","tetris/tetris.css":"2d611e86bfdb0779","tetris/tetris.js":"5f40c428b2b165f4","travel/":"c8ecd851e8faa4e0","travel/index.html":"c8ecd851e8faa4e0","travel/search.js":"51d2e35721e7ed8e","travel/travel.css":"b49e2ee4b1cfcb62","travel/travel.js":"b7e1b8c818eb8df2","travel/package.js":"8154f2d2ec9cc91d","travel/import.js":"17af95cd23307aa2","travel/core.js":"95a3b6973219ce07","assistant/edits.js":"89c34a6a72252515","assistant/create.js":"6bf67270abc0a2b9","assistant/additems.js":"fd50e665d596790e","assistant/edits2.js":"26eaaa91eb374a6c","assistant/edits3.js":"363e363ac0ec202a","assistant/edits4.js":"ae4697eb0956fc47","assistant/fileops.js":"cd41d703c9c0585e","assistant/shop.js":"fb6cae7bb95d9c4d","assistant/additems2.js":"64ba18a9b535799c","assistant/additems3.js":"a450860a65e569b8","assistant/links.js":"ba0859a7e449eebf","atelier/objects.js":"94df36c2999ae5b5","atelier/objui.js":"acf203f14c214bca","atelier/pdfout.js":"aede6630bb45cd82","atelier/webout.js":"4bda02b476f5a52c","atelier/templates-more.js":"7e4344d12e8888f7","atelier/templates-sets.js":"35707a1b49598ca8","bookmarks/core.js":"246b05214f1fa6a4","budget/bank.js":"30d7a3fff4f958ad","budget/bankui.js":"5db509e700800e36","budget/bankapi.js":"cfe714be7531617a","budget/match.js":"8d3a9f68139ff5d7","budget/banklive.js":"dbd4e4883445aa78","budget/bankback.html":"a57d64322c6f9ca3","budget/bankback.js":"774000aa86d78557","budget/plan.js":"d73034b9dd0ef5cc","budget/planui.js":"cc37d1a8761c1119","budget/overview.js":"bd6233aaba11901e","budget/overviewui.js":"f55bd1bc557f76cd","budget/insights.js":"79e1f97fbcd49407","budget/insightsui.js":"a933167b06f61f50","budget/budgets.js":"be15dff98b8223a4","budget/budgetsui.js":"12f634947ac1f884","budget/caticons.js":"0245eab60059c1e6","budget/loans.js":"fc6d7c6b532809eb","budget/invest.js":"622810846ddefbe8","budget/loansui.js":"b1cb390269800ff0","budget/keypad.js":"1cb1a7c4a118da3c","calculator/core.js":"7caffeff81f5637f","calculator/search.js":"08ad01a352217c0e","calendar/free.js":"7bc1743f3085b56c","calendar/guests.js":"aa67d0e6eb7fc394","calendar/guestsui.js":"cfee3da978e77ca0","calendar/rsvp.html":"ca1d4bec479c8ea5","calendar/rsvp.js":"082515ad1274d93c","calendar/rsvp.css":"e5dab98d529c4763","calendar/quickadd.js":"70f037369b528bf1","calendar/subs.js":"1d9a8a514d622772","calendar/feedcolors.js":"c19775bc3ca6ac9b","calendar/house.js":"561b7cceb5cfc6b0","calendar/dav.js":"2357b09e428d213b","chores/house.js":"7cd0ef0198796bed","plants/house.js":"43a2c6e6e9d68d01","certificates/sign.js":"5dcb4110b7e21ea8","certificates/verify.css":"0955715b90a2255a","certificates/verify.html":"7ef4977ba7da45f0","certificates/verify.js":"2b1ad9f46a3d0cb0","chess/openings-data.js":"92126876f6e69452","chess/puzzles-pack.js":"43f151dd4f12ad94","chess/puzzles-lichess.js":"23492c201ab53c28","chess/train.js":"19784f0e7ccd28be","contacts/cardtext.js":"24a5d11059a1c539","contacts/csvmap.js":"75f76a42f6959c85","contacts/keep.js":"1a00ff4c8b7d0f81","contacts/merge.js":"7117520f10d2d664","diary/journal.js":"ac368a5d814994a6","feeds/ai.js":"e5070732d1493665","feeds/sources.js":"62a5d152e04d398d","feeds/today.js":"c5ece6ed68ab4f25","files/files-core.js":"02d167d0a658eb9e","files/docs-ask.js":"c1f8f5259416b9bf","files/aiarchive.js":"01a6b8502b393706","fitness/gps-core.js":"c13044f664a22acd","fitness/plan-core.js":"728a4f2179827b5d","fitness/wger.js":"5a14d8438ecaf471","fitness/reps-core.js":"0f37cecea6abdcb5","fitness/camera.js":"dad0be179407d175","gamecenter/":"245ae03ac238f1f7","gamecenter/challenge.js":"d9a5b0b0d65223cc","gamecenter/core.js":"80f2abb9a67e0189","gamecenter/pcgames.js":"7566d8e28d5de603","gamecenter/gamecenter.css":"3b2dd15f9e69ad48","gamecenter/gamecenter.js":"3986066978fed6c0","gamecenter/host.js":"06798f1e449ab0c6","gamecenter/index.html":"245ae03ac238f1f7","gamecenter/today.js":"afee399ddc47e659","discover/core.js":"81d5ad17d339c0c1","discover/host.js":"43a15ef30af02b0c","gamekit/daily.js":"0c5dabaf1dc39bfd","gamekit/resume.js":"525ab8c4218c9b26","gamekit/layout.css":"093afeb005328a2d","gamekit/haptics.js":"ceaa0a80b777d24d","gamekit/extras.js":"1561a3e20345e854","gamekit/gamepad.js":"c59be1ae4f4b1ea9","gamekit/palette.js":"d3b2cfc9d5f2f8d7","gamekit/palette.css":"22bf925b0b05ff71","garage/logbook.js":"7301835d05d7596a","garage/receipt.js":"0759475af6e080bf","habits/model.js":"cec299f6d5a51f5b","habits/steps.js":"bcefcbcb752cad20","kanban/model.js":"83dc1a1bb44f3cb1","kanban/tools.js":"f092c162610ce496","layout/merge.js":"e36e386d4f66ea84","layout/mergeui.js":"2e6c644b39cf57e1","layout/cover.js":"8e13893d99bd8684","layout/recipesteps.js":"19cb20d555700f97","layout/recipes.js":"75ab2e3d24755d5c","layout/commands.js":"9c9232cce56f32e5","layout/pro.js":"6f3670f6092639b2","layout/proassist.js":"ec9348a9047f32fe","layout/bleedfill.js":"54f176f8322d2628","layout/assist.js":"b4a86de1d6e8f0c1","library/catalog.js":"8fee7e5ab7b749aa","library/opds.js":"c85be3d12d8e6c65","mail/feed.js":"bd213790d718ae1e","mail/pgp.js":"8d4602d7171d0267","mail/pgpmime.js":"e12562717c3e18e7","mail/snooze.js":"d98cb1e0156c600c","mail/unsub.js":"7beed61cc93f7350","maps/offline-core.js":"3757c641783e92e5","maps/offline.js":"4a8452ed171d3a92","maps/index-worker.js":"87870cbe34095cab","maps/trails-core.js":"a35bd1d71c296290","maps/trails.js":"652cb9c304a1d214","maps/trails-tab.js":"9c699ea122fb4166","maps/outdoor-core.js":"efdf6207c0a63344","maps/outdoor.js":"1bce15e0cccd831a","maps/offroute-core.js":"1fc54aec3034b8b7","maps/offroute.js":"2f2a6426fe8357b2","meals/import.js":"2396457cffa0e76c","meals/nutrition.js":"3e84bd7918f7f77b","meals/pantry.js":"44dc1a3a3a363c2a","meals/house.js":"20acb26033248827","montage/asr.js":"12e6305326694fc7","montage/vad.js":"bdf56ffbaca31e5e","montage/listen.js":"5eb16248c27be9cc","montage/denoise.js":"028df90503cf7184","montage/reframe.js":"098e750ba66f298d","montage/multicam.js":"b4e3dba3a89ed46e","mood/vocab.js":"9bc8ab07692ece5a","notes/md.js":"a44329f343d4a169","notes/voice-core.js":"42daa9b702b2c8f6","notes/voice.js":"ea13fcf184a2249f","notes/import.js":"fb0c43018a6ef580","passwords/kdbx.js":"48cb12083c2baac6","passwords/pmapp.js":"6ef2f280f04432ae","passwords/pmcore.js":"98d3c1c6f3d04a25","passwords/pmkinds.js":"b37d71b0c5c31988","passwords/pmcrypto.js":"33599cfdb01f0842","passwords/import.js":"a51b1914981adc09","passwords/otpexport.js":"e94901bf4ae90279","passwords/afindex.js":"b70506c00f2687f3","passwords/pmdue.js":"c420dfd5746c4429","passwords/today.js":"2cf4576700b74f9e","photolab/batch.js":"5ad8f3ca26119dd2","photolab/batchcore.js":"0b19ee80277aaead","photolab/recipesteps.js":"52c38233fa1a06a1","photolab/recipes.js":"f4c5bc9f9ce61369","photolab/search.js":"8f44da07c4a82728","studio/search.js":"43fc19724b61cbbd","photolab/commands.js":"fd3374948e0e5297","photolab/assist.js":"63a5725721016cc6","photolab/aiedit.js":"a63373ab53a34de8","photolab/smart.js":"426b913ca949fea3","slides/commands.js":"104b36c08d8b2251","slides/assist.js":"6df80345199bca5b","photolab/raw.js":"16e8db4df40239b5","photolab/subject.js":"0dd20d18094bf262","photolab/upscale.js":"65174f19b5c9a393","photolab/upscale-worker.js":"a6f423c014d29dfd","photolab/enlarge.js":"15a5c47c3b151bbd","photolab/portrait.js":"8d7630a22a5facb6","photolab/faces.js":"626e2f3bf4a46f37","plants/identify.js":"a34d5fa9ac50e22b","podcasts/gpodder.js":"f7695fad66886cfe","qr/qr-bulk.js":"5880be5d506000f3","qr/qr-scan.js":"e37fd39d04114408","quote/accept-core.js":"a1e9268866d74559","quote/accept.css":"fce99556e425c57d","quote/accept.html":"562fb89d8e6872ad","quote/accept.js":"e5a4046a9fb6ee60","radio/tools.js":"67bb28ccad6a7ab4","remote-play.js":"2de2a8c093cd182c","cast.js":"b65c1cc5ae512dc4","imgmeta.js":"8f807890ecb0cab7","imgenc.js":"f8a506d77ba087d8","localtools.js":"a06e3c340f3c33eb","slides/anim.js":"ee601222ab3e9ab4","slides/objects.js":"7cf88ed79b63229d","slides/pptx.js":"381259f9d1c3f8e3","slides/remote.js":"45f4da73c48024ff","spreadsheet/functions.js":"23b4fff38de71155","spreadsheet/sheetkit.js":"20321d3d136052ba","spreadsheet/commands.js":"683cdb68712fac16","spreadsheet/assist.js":"26ae4a2464dec4a0","stock/pos-core.js":"6f903962d56f3a04","stock/pos.js":"044d3e767b10c5c1","storage/core.js":"f6633dbbf65e408e","studio/encode.js":"48bdc9e5ba05ae7d","studio/meter.js":"8c2d0d9b21efa7e7","studio/meter.worklet.js":"8daabfccb21370c1","studio/flac.js":"aa3924fd4ba94813","studio/aac.js":"727fddba19dc427a","studio/mp4.js":"aa1c1b12b3c8e666","studio/stems.js":"6b2c5313a6ebb7ab","studio/stems.worker.js":"2d22e1a66331398c","studio/tomidi.js":"371c79c6122ed238","studio/tomidi.worker.js":"fdc7e269ac601d1d","voiceclean.js":"cf40cb8eebfa9ccb","voiceclean.worker.js":"1e71ad1049d0e04c","studio/podcast.js":"80cc2d6cb35efb05","studio/ghpages.js":"004d24f27c108f86","studio/davpub.js":"5d11423ebd5875a0","studio/podcastui.js":"237dbd2e304468ee","studio/fxchain.worklet.js":"a88ce2cd5bb6d294","studio/loops.js":"1bcd9d0df7fc34ac","studio/midi.js":"2479ee57c269b2c7","studio/bridge.js":"b1856324e59a5002","studio/sfz.js":"04e79b2850436936","studio/sounds.js":"814f7cae16912fdc","studio/notes.js":"dff9c376276cced7","studio/roll.js":"c759d952bb7ebf39","studio/rpp.js":"9f2d4e6aa430f56d","studio/stretch.js":"955a8099698e6c0f","studio/spectral.js":"36f9b764d25baaa5","vendor/signalsmith-stretch/SignalsmithStretch.js":"fe0e23b6bb5dbffb","studio/mixer.js":"0c5a13fc4be59ad4","studio/fxbrowser.js":"57be451c95038cab","studio/tunedsp.js":"c5dca976c938c7a3","studio/tune.js":"94b687a5480cd2bf","studio/tune.worker.js":"4ef1e5c1f1537ae0","studio/brlive.js":"fa9a7c1e89416f0a","studio/sf2.js":"c9a9c262ab902191","studio/transient.js":"ff16a85d29334953","studio/compose.js":"7a9e2ab4016c01bd","studio/theory.js":"19b77c9a0565aeac","studio/autosample.js":"aeb51c940bf914a9","studio/solo.html":"6287c1f286a0143c","studio/manifest.webmanifest":"70dd3ae698033e13","television/core.js":"a21d9046cc8e373a","television/vod.js":"b96f6fd6f7666c99","television/films.js":"a0d8ea0c7c9d6a38","time/cities.js":"90c6a7d6f4d164fb","time/clock-core.js":"9b38e94efe1c9c94","today/layout.js":"e20ffd5d4baa1c6c","today/tips.js":"4768eb366a563bb5","today/signal.js":"5cc47fd10f548724","today/attn.js":"fcf953f9c75545de","today/ext.js":"02c4d7f58aaa9a7a","today/bench.js":"7ccdb022dd68cb6f","today/village.js":"817122f699fc5b24","today/dayline.js":"c0420e3d79620035","today/cash.js":"81cab5575c3e0768","today/office.js":"1956d91285cb3012","today/skin.js":"70ebdce7217b668e","today/vskin.js":"999a687c48fe7efc","today/vskin.css":"f3d0678dba27f238","todo/model.js":"44a4c68e7ee38c3f","todo/vtodo.js":"ce717da3daa075bf","todo/dav.js":"2cbc3c9d06ae81c6","todo/house.js":"411c039f392fc044","travel/booking.js":"7f9a5d849fb02eb2","vendor/hash-wasm/argon2.umd.min.js":"dcec617a2e1b700f","vendor/jsqr/jsQR.js":"415b07858a9a3972","vendor/fzstd/fzstd.umd.js":"fbea1c25c4413b62","vendor/brotli/brotli.min.js":"eaf9c054ed366cb5","vendor/polygon-clipping/polygon-clipping.umd.min.js":"1bd1335a65dac024","vendor/openpgp/openpgp.min.js":"9736f49e81790af9","weather/core.js":"e5a0c1671b8af34e","weather/days.js":"4281c11dd0c09089","weather/rainmap-core.js":"8b15ae4e44f797ce","weather/rainmap.js":"f9147fbce4c398c9","writer/core.js":"5371adc1f1b1f2dc","writer/merge.js":"28f021fdba1f3d16","writer/spell-worker.js":"e073ae3f41960a4d","writer/spell.js":"dd490b8dd3433f38","writer/track.js":"d5aee5089387a84c","writer/commands.js":"8d88e29c334d067c","writer/assist.js":"d87c9025e547d611","writer/catcore.js":"b3de17ff7a437390","writer/catstore.js":"01f4f0c38563966a","writer/cattm.js":"d4e07565c0bd3f21","writer/catqa.js":"bbf4b4797f8c805a","writer/catdocx.js":"e59b812b96af561b","writer/catxlf.js":"3cce99d886d9f886","writer/catmt.js":"09e99809fbecdb09","writer/cat.js":"e6b54b55c44b6e43","writer/fonts.js":"d5c00dc57ea16a6f","vendor/jspdf.umd.min.js":"e6551fcdc32f09d6","vendor/xlsx.full.min.js":"0542a718400c5520","vendor/hls.light.min.js":"27c3d1e021df94ce","vendor/pdfjs/pdf.min.js":"d2242a429cffd2a6","vendor/pdfjs/pdf.worker.min.js":"2cbba88314e2190a","vendor/NotoSans-Regular.ttf":"f5f552c8c5edb61f","fonts/nunito-regular.woff2":"d06f70fd3341b837","fonts/nunito-medium.woff2":"0fd97cd9f57d196f","fonts/nunito-semibold.woff2":"1bc41045e28bff7e","fonts/nunito-bold.woff2":"e60de096c1a8b6ef","fonts/nunito-extrabold.woff2":"8d89c07a09e43a9d","fonts/mplusrounded-greek-regular.woff2":"822f5a954831faa8","fonts/mplusrounded-greek-medium.woff2":"476d60749af2dd33","fonts/mplusrounded-greek-bold.woff2":"c3c24ff94445b5c6","fonts/mplusrounded-greek-extrabold.woff2":"158db1d48f4ac564"};
// SW-U2: at most this many precache files at a time, at low fetch
// priority, so an install leaves room on the network for the page.
var PRECACHE_POOL = 4;
// SW-T4: a precache download that has not answered after this long
// counts as a network failure. A request that never answered (a VPN or
// a phone network that drops the connection silently) used to hold the
// whole install until the browser killed the worker, and a killed
// install left no marker: every attempt started from zero and the
// phone stayed on its old release for good.
var PRECACHE_FETCH_MS = 30000;
// SW-T4: a file that failed on the network is tried once more before
// the attempt gives up.
var PRECACHE_TRIES = 2;
// SW-T4: after this many failed attempts at an update (counted across
// releases, so a release every half hour does not reset it) the new
// release activates without the files it could not reach; they come
// from the network when they are used. One file the network never
// delivers (a filter that blocks it, a broken route) must not hold a
// device on an old release forever.
var PRECACHE_GIVE_UP = 3;

function pool(items, size, fn) {
  var i = 0;
  function next() {
    if (i >= items.length) return Promise.resolve();
    var item = items[i++];
    return Promise.resolve().then(function () { return fn(item); }).then(next);
  }
  var runners = [];
  for (var k = 0; k < Math.min(size, items.length); k++) runners.push(next());
  return Promise.all(runners);
}

// SW-T4: fetch(u) for the precache, failing after PRECACHE_FETCH_MS.
function precacheFetch(u) {
  var ctl = typeof AbortController === "function" ? new AbortController() : null;
  var timer = null;
  var init = { cache: "reload", priority: "low" };
  if (ctl) init.signal = ctl.signal;
  return Promise.race([
    fetch(new Request(u, init)),
    new Promise(function (resolve, reject) {
      timer = setTimeout(function () {
        if (ctl) { try { ctl.abort(); } catch (e) {} }
        reject(new Error("timeout after " + PRECACHE_FETCH_MS + " ms"));
      }, PRECACHE_FETCH_MS);
    })
  ]).then(function (r) { clearTimeout(timer); return r; },
          function (e) { clearTimeout(timer); throw e; });
}

// SW-T4: the number of failed update attempts the marker records
// (an empty marker from an older release counts as one).
function markTries(res) {
  if (!res) return Promise.resolve(0);
  return res.text().then(function (t) {
    var n = parseInt(t, 10);
    return n > 0 ? n : 1;
  }).catch(function () { return 1; });
}

// SW-Q1: shell cache names by release number, newest first (as text
// "v10.00.00" would sort before "v9.99.00").
function shellOrder(a, b) {
  function ver(n) {
    var m = /v(\d+(?:\.\d+)*)$/.exec(n);
    return m ? m[1].split(".").map(Number) : [];
  }
  var x = ver(a), y = ver(b);
  for (var i = 0; i < Math.max(x.length, y.length); i++) {
    var d = (x[i] || 0) - (y[i] || 0);
    if (d) return d > 0 ? -1 : 1;
  }
  return a < b ? 1 : a > b ? -1 : 0;
}

// The other releases' shell caches, newest first. The list also
// carries their names (prev.names[i] is the name of prev[i]).
function previousShells() {
  return caches.keys().then(function (names) {
    var prev = names.filter(function (n) {
      return n.indexOf("oros-shell-") === 0 && n !== SHELL_CACHE;
    }).sort(shellOrder);
    return Promise.all(prev.map(function (n) { return caches.open(n); })).then(function (list) {
      list.names = prev;
      return list;
    });
  }).catch(function () { var none = []; none.names = []; return none; });
}

// SW-Q1: the names of the previous shell caches whose release never
// activated: they still hold PARTIAL_MARK (an install that finished,
// and so the active release, always removed it), newest first.
function failedShells(prev) {
  return Promise.all(prev.map(function (c, i) {
    return c.match(PARTIAL_MARK).then(function (r) { return r ? prev.names[i] : null; },
                                      function () { return null; });
  })).then(function (l) { return l.filter(Boolean); });
}

// SW-Q1: deletes these shell caches; returns prev without them.
function dropShells(prev, names) {
  if (!names.length) return Promise.resolve(prev);
  return Promise.all(names.map(function (n) {
    console.warn("[SW] precache: removing the unfinished release", n);
    return caches.delete(n).catch(function () { return false; });
  })).then(function () {
    var keep = [], keepNames = [];
    prev.forEach(function (c, i) {
      if (names.indexOf(prev.names[i]) === -1) { keep.push(c); keepNames.push(prev.names[i]); }
    });
    keep.names = keepNames;
    return keep;
  });
}

// SW-Q1: what the last install did, for the page (index.html
// orosUpdateNow: the update notice's "Update now" and Settings ›
// Check for updates). A small cache that outlives releases:
//   STATUS_KEY {v, ok, reason: "" | "network" | "space", missing, tries, at}
//   FORCE_KEY  {at}  the person asked to update now: no waiting for
//              PRECACHE_GIVE_UP attempts (honoured for FORCE_MS)
//   DONE_KEY   {v}   this release has every precache file it can get
//              (else fillPrecache fetches the rest; no flag is needed
//              for that, because with no room the flag could not be
//              written either)
var STATUS_CACHE = "oros-sw-status";
var STATUS_KEY = "/__status", FORCE_KEY = "/__force", DONE_KEY = "/__done";
var FORCE_MS = 10 * 60 * 1000;
function statusGet(key) {
  return caches.open(STATUS_CACHE).then(function (c) { return c.match(key); })
    .then(function (r) { return r ? r.json() : null; })
    .catch(function () { return null; });
}
function statusPut(key, obj) {
  return caches.open(STATUS_CACHE).then(function (c) {
    return c.put(key, new Response(JSON.stringify(obj), { headers: { "Content-Type": "application/json" } }));
  }).catch(function () {});
}
function statusDel(key) {
  return caches.open(STATUS_CACHE).then(function (c) { return c.delete(key); }).catch(function () {});
}

function hex16(buf) {
  var b = new Uint8Array(buf), s = "";
  for (var i = 0; i < 8; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16);
  return s;
}

// A previous release's copy of u whose content hashes to the expected
// value, or undefined.
function unchangedCopy(prev, u) {
  var want = Object.prototype.hasOwnProperty.call(PRECACHE_HASH, u) ? PRECACHE_HASH[u] : "";
  var subtle = self.crypto && self.crypto.subtle;
  if (!want || !subtle || !prev.length) return Promise.resolve(undefined);
  var i = 0;
  function tryNext() {
    if (i >= prev.length) return undefined;
    return prev[i++].match(u).then(function (hit) {
      if (!hit || !hit.ok) return tryNext();
      return hit.clone().arrayBuffer().then(function (buf) {
        return subtle.digest("SHA-256", buf);
      }).then(function (d) {
        return hex16(d) === want ? hit : tryNext();
      });
    });
  }
  return Promise.resolve().then(tryNext).catch(function () { return undefined; });
}

self.addEventListener("install", function (event) {
  self.skipWaiting();          // zero-gate update: install → activate
  event.waitUntil(
    caches.open(SHELL_CACHE).then(function (cache) {
      // D1: addAll is ALL-OR-NOTHING — one 404/timeout on any of the
      // ~47 URLs aborts the ENTIRE install → SW never activates →
      // ZERO offline, silently, forever. Per-URL add instead: a single
      // missing asset degrades (that one page offline-less) instead of
      // nuking the whole precache. Failures SPEAK in the SW console.
      // SWK-1: cache.add(url) goes through the browser's HTTP cache,
      // and GitHub Pages serves everything with max-age=600. Two
      // releases within ten minutes could therefore precache the
      // PREVIOUS release's files under the new version's name — and
      // these unversioned copies are exactly what an offline first
      // open of an app is served. "reload" = always from the network.
      // SW-T2: an UPDATE on a bad connection used to activate with
      // whatever half of the precache made it — and activation then
      // deleted the previous release's caches. The next offline (or
      // slow) open found neither copy: orOS did not open at all.
      // Now, while an older worker is active, a NETWORK failure fails
      // the install: the old release keeps serving, and the next
      // open retries. The retry is resumable — files this release
      // already stored are not downloaded again. A file the server
      // answers with an error (404) still only logs, as before, so
      // one bad entry can never block every future update. The very
      // first install stays tolerant: some offline beats none.
      var updating = !!(self.registration && self.registration.active);
      var netFailed = [];
      // Resume only after a FAILED attempt of this same release (its
      // marker): a worker re-installed under an unchanged version
      // still refreshes every file, as before.
      // SW-T4: the marker goes in at the START of an update and holds
      // the number of attempts so far, so an attempt the browser
      // killed half way (no time to write anything at the end) still
      // resumes, and attempts are counted across releases.
      // SW-Q1: a phone whose storage was nearly full stayed on 7.97.00
      // for good: every update needs room for a second copy of the
      // precache (about 140 MB stored for 66 MB of files), a refused
      // cache.put() failed the whole install without a word, and each
      // failed attempt left its half copy behind, which took more room.
      // Now only the newest unfinished release is kept, a refused put
      // first removes that one too and tries again, and if there is
      // still no room the release activates with what it stored: the
      // old copy goes at activation and fillPrecache() fetches the rest.
      var unstored = [];
      var room = "ok";          // "ok" | "freeing" | "freed" | "full"
      var freeing = null;
      return Promise.all([cache.match(PARTIAL_MARK), previousShells(), statusGet(FORCE_KEY)]).then(function (got) {
      var resume = got[0], prev = got[1];
      var force = !!(got[2] && Date.now() - got[2].at < FORCE_MS);
      return Promise.all([markTries(resume)].concat(prev.map(function (c) {
        return c.match(PARTIAL_MARK).then(markTries, function () { return 0; });
      }))).then(function (counts) {
      var tries = Math.max.apply(null, counts) + 1;
      // SW-Q1: of the releases that never activated only the newest
      // stays (a source of unchanged files for this one).
      return failedShells(prev).then(function (failed) {
        return dropShells(prev, failed.slice(1));
      }).then(function (left) {
      prev = left;
      return (updating ? cache.put(PARTIAL_MARK, new Response(String(tries))).catch(function () {})
                       : Promise.resolve()).then(function () {
      function noRoom(u, e) {
        unstored.push(u);
        if (room === "ok") {
          console.warn("[SW] precache: no room for", u, e && (e.name || e.message));
          room = "freeing";
          freeing = failedShells(prev).then(function (names) {
            return dropShells(prev, names).then(function (left) {
              prev = left;
              room = names.length ? "freed" : "full";
            });
          }).catch(function () { room = "full"; });
          return freeing;
        }
        if (room === "freed") room = "full";
        return freeing || Promise.resolve();
      }
      function keep(u, response) {
        if (room !== "ok" && room !== "freed") { unstored.push(u); return Promise.resolve(); }
        return cache.put(u, response).catch(function (e) { return noRoom(u, e); });
      }
      function download(u) {
        return precacheFetch(u).then(function (response) {
          if (!response.ok) {
            console.warn("[SW] precache MISS:", u, response.status);
            return true;
          }
          return keep(u, response).then(function () { return true; });
        }, function (e) {
          console.warn("[SW] precache MISS:", u, e && e.message);
          return false;
        });
      }
      function fetchOne(u) {
        if (room === "full") { unstored.push(u); return; }
        return unchangedCopy(prev, u).then(function (same) {
          if (same) return keep(u, same);
          return download(u).then(function (ok) { if (!ok) netFailed.push(u); });
        });
      }
      return pool(PRECACHE_URLS, PRECACHE_POOL, function (u) {
        return (resume ? cache.match(u) : Promise.resolve(undefined)).then(function (have) {
          if (have) return;
          return fetchOne(u);
        });
      }).then(function () {
        // SW-T4: the files that failed get PRECACHE_TRIES - 1 more
        // tries, one at a time.
        var round = 1;
        function again() {
          if (!netFailed.length || round >= PRECACHE_TRIES) return;
          round++;
          var list = netFailed;
          netFailed = [];
          return pool(list, 1, function (u) {
            return download(u).then(function (ok) { if (!ok) netFailed.push(u); });
          }).then(again);
        }
        return again();
      }).then(function () {
        // SW-Q1: room was made: the files that did not fit go again.
        if (room !== "freed" || !unstored.length) return;
        var list = unstored;
        unstored = [];
        return pool(list, PRECACHE_POOL, fetchOne);
      }).then(function () {
        return adoptNullfx(prev);
      }).then(function () {
        var noSpace = unstored.length > 0;
        if (updating && netFailed.length && tries < PRECACHE_GIVE_UP && !force && !noSpace) {
          return statusPut(STATUS_KEY, { v: CACHE_VERSION, ok: false, reason: "network",
                                         missing: netFailed.length, tries: tries, at: Date.now() }).then(function () {
            throw new Error("precache: " + netFailed.length +
              " file(s) unreachable, keeping the current release (attempt " + tries + ")");
          });
        }
        var missing = netFailed.length + unstored.length;
        if (missing) {
          console.warn("[SW] precache: activating without " + missing +
            " file(s) after " + tries + " attempt(s)" + (noSpace ? " (no room)" : "") + ":",
            netFailed.concat(unstored).join(" "));
        }
        return cache.delete(PARTIAL_MARK).catch(function () {}).then(function () {
          return Promise.all([
            statusPut(STATUS_KEY, { v: CACHE_VERSION, ok: true,
                                    reason: noSpace ? "space" : netFailed.length ? "network" : "",
                                    missing: missing, tries: tries, at: Date.now() }),
            missing ? statusDel(DONE_KEY) : statusPut(DONE_KEY, { v: CACHE_VERSION }),
            statusDel(FORCE_KEY)
          ]);
        });
      });
      });   // marker written
      });   // unfinished releases trimmed
      });   // attempt count
      });   // PARTIAL_MARK + previous release
    })
  );
});

// ---------- Activate: purge old caches ----------
self.addEventListener("activate", function (event) {
  var keep = [SHELL_CACHE, RUNTIME_CACHE, TILE_CACHE, LANG_CACHE, NULLFX_CACHE, SOUNDS_CACHE, "oros-television-api", SHARE_INBOX, STRICT_CACHE, FOCUS_CACHE, STATUS_CACHE, PACK_CACHE];
  // SW-I: Add a guard against slow cache cleanup blocking claim.
  // If cleanup takes >30s (extreme), we still want to claim clients
  // to restore online/offline functionality. The background cleanup
  // continues but doesn't block activation indefinitely.
  var cleanup = caches.keys().then(function (names) {
    return Promise.all(names.map(function (name) {
      // The Assistant's in-browser models ("webllm/model", "webllm/wasm",
      // "webllm/config", gigabytes the user downloaded on purpose) and
      // the WebLLM library cache outlive every release.
      if (name.indexOf("webllm/") === 0 || name === WEBLLM_CACHE) return;
      if (keep.indexOf(name) === -1) return caches.delete(name);
    }));
  }).then(function () {
    // tilePutCount lives in memory and dies with every idle SW
    // termination — short sessions could never reach the in-flight
    // trim. One trim per activation keeps TILE_MAX honest.
    return trimTileCache().catch(function () {});
  });

  // SWK-2: the timer was never cancelled — 30s after EVERY normal
  // activation it logged "cleanup took >30s" (false) and claimed a
  // second time. It is cleared the moment the cleanup path claims.
  var slowTimer = null;
  var claimWithTimeout = Promise.race([
    cleanup.then(function () {
      if (slowTimer) { clearTimeout(slowTimer); slowTimer = null; }
      return self.clients.claim();
    }),
    new Promise(function (resolve) {
      slowTimer = setTimeout(function () {
        slowTimer = null;
        console.warn("[SW] Activate: cache cleanup took >30s, claiming clients anyway");
        resolve(self.clients.claim());
      }, 30000);
    })
  ]);

  event.waitUntil(claimWithTimeout);
});

// ---------- SW-Q1: files a release activated without ----------
// After an install that had no room (or gave up on unreachable files)
// the old release's copy is gone and there is room again: the missing
// precache files are fetched now, two at a time. The page asks for it
// once per start ("oros-sw-fill", index.html); it is never part of
// activate (fetch events wait for activation to finish). It stops at
// the first refused put and goes on at the next start.
var filling = null;
function fillPrecache() {
  if (filling) return filling;
  filling = statusGet(DONE_KEY).then(function (d) {
    if (d && d.v === CACHE_VERSION) return;
    return caches.open(SHELL_CACHE).then(function (cache) {
      return cache.keys().then(function (reqs) {
        var have = {};
        reqs.forEach(function (r) { have[r.url] = 1; });
        var todo = PRECACHE_URLS.filter(function (u) { return !have[new URL(u, self.location.href).href]; });
        var left = 0, full = false;
        return pool(todo, 2, function (u) {
          if (full) { left++; return; }
          return precacheFetch(u).then(function (res) {
            if (!res.ok) return;   // a server error stays a MISS, as at install
            return cache.put(u, res).catch(function () { full = true; left++; });
          }, function () { left++; });
        }).then(function () {
          if (!left) return statusPut(DONE_KEY, { v: CACHE_VERSION });
        });
      });
    });
  }).catch(function () {}).then(function () { filling = null; });
  return filling;
}
self.addEventListener("message", function (event) {
  var m = event.data;
  if (m && m.t === "oros-sw-fill") event.waitUntil(fillPrecache());
});

// ---------- Studio effects (NULLFX_CACHE) ----------
var NULLFX_RE = /\/studio\/nullfx\/fx\/[a-z0-9_]+\.js$/;
// Releases before NULLFX_CACHE precached every effect: the newest
// previous shell's copies move here (no X-Oros-Release, so they are
// refreshed while online), so effects that worked offline still do.
function adoptNullfx(prev) {
  if (!prev.length) return Promise.resolve();
  return caches.open(NULLFX_CACHE).then(function (nc) {
    return prev[0].keys().then(function (reqs) {
      return Promise.all(reqs.map(function (r) {
        var u = new URL(r.url), key = u.origin + u.pathname;
        if (u.origin !== self.location.origin || !NULLFX_RE.test(u.pathname)) return;
        return nc.match(key).then(function (have) {
          if (have) return;
          return prev[0].match(r).then(function (res) {
            if (res && res.ok) return nc.put(key, res);
          });
        });
      }));
    });
  }).catch(function () {});
}
function nullfxFile(event, request, key) {
  return caches.open(NULLFX_CACHE).then(function (cache) {
    return cache.match(key).then(function (hit) {
      if (hit && hit.headers.get("X-Oros-Release") === CACHE_VERSION) return hit;
      return fetch(request, { cache: "no-cache" }).then(function (response) {
        if (!response || response.status !== 200) return hit || response;
        var copy = response.clone();
        event.waitUntil(copy.blob().then(function (body) {
          var h = new Headers(copy.headers);
          h.set("X-Oros-Release", CACHE_VERSION);
          return cache.put(key, new Response(body, { status: 200, headers: h }));
        }).catch(function () {}));
        return response;
      }, function () {
        return hit || Response.error();
      });
    });
  });
}

// ---------- Fetch strategy ----------
// Android "Share → orOS" (manifest share_target, POST multipart to
// /?share-target). Links go on as before: a GET to /?share-url=…
// (Bookmarks). A file is kept in the "oros-share-inbox" cache under a
// random id and orOS opens at /?share-files=<id>; fileopen.js takes
// it once and empties the inbox. Only the first file; > 50 MB is
// refused (?share-files=big). Nothing is parsed or run here.
var SHARE_INBOX = "oros-share-inbox";
var SHARE_MAX = 50 * 1024 * 1024;
// A single app (solo.js) has its own share target,
// /<id>/solo.html?share-target: the answer goes back to that page, which
// hands the parameters to its orOS frame.
function shareTargetPost(request) {
  var home = new URL("./", self.registration.scope).href;
  var soloPage = null;
  try { soloPage = /^\/[a-z0-9-]+\/solo\.html$/.exec(new URL(request.url).pathname); } catch (e) { soloPage = null; }
  if (soloPage) home = new URL(soloPage[0], self.registration.scope).href;
  function go(qs) { return Response.redirect(home + (qs ? "?" + qs : ""), 303); }
  return request.formData().then(function (fd) {
    var files = fd.getAll("files").filter(function (f) {
      return f && typeof f === "object" && typeof f.size === "number" && f.size > 0;
    });
    if (!files.length) {
      var q = new URLSearchParams();
      ["url", "title", "text"].forEach(function (k) {
        var v = fd.get(k);
        if (typeof v === "string" && v) q.set("share-" + k, v.slice(0, 4000));
      });
      // orOS itself lets the user pick the app ("Send to…" sheet);
      // a single app takes it as before.
      if (!soloPage && q.toString()) q.set("share-pick", "1");
      return go(q.toString());
    }
    var f = files[0];
    if (f.size > SHARE_MAX) return go("share-files=big");
    var id = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    function hdr(x) {
      return { "Content-Type": x.type || "application/octet-stream",
               "X-Name": encodeURIComponent(String(x.name || "file").slice(0, 255)) };
    }
    var headers = hdr(f);
    if (files.length > 1) headers["X-More"] = "1";
    // SHARE-MANY (wave 2 of the files gap review): the files after the
    // first wait too, at /__share/<id>/<n> (≤ 10 in all, each ≤
    // SHARE_MAX). Only an app that takes several (single Transfer)
    // reads them; the inbox is emptied after every read either way.
    var more = files.slice(1, 10).filter(function (x) { return x.size <= SHARE_MAX; });
    return caches.open(SHARE_INBOX).then(function (c) {
      return c.put("/__share/" + id, new Response(f, { headers: headers })).then(function () {
        return Promise.all(more.map(function (x, i) { return c.put("/__share/" + id + "/" + (i + 1), new Response(x, { headers: hdr(x) })); }));
      });
    }).then(function () { return go("share-files=" + id); });
  }).catch(function () { return go(""); });
}

// STRICT (Sensitive work, lock.js window.orosStrict): the page tells
// the worker the level and the hosts this device may reach. In "hard"
// every cross-origin request (any method) to another host fails here,
// so nothing leaves the device except the sync cloud. In "on" the
// relay is only reported once (the page asks before relay use). The
// state lives in the "oros-strict" cache so a restarted worker keeps
// it. Limits (help page): a hard reload, a page the worker does not
// control yet, WebSockets, cross-origin frames and new windows are
// not covered.
var STRICT_CACHE = "oros-strict";
var strictState = { level: null, hosts: [], relays: [] };
var strictWarned = {};
var strictLoaded = false;
function strictClean(m) {
  var level = m && (m.level === "on" || m.level === "hard") ? m.level : null;
  function list(a) {
    return Array.isArray(a) ? a.filter(function (h) {
      return typeof h === "string" && /^[a-z0-9.-]{1,253}(:[0-9]{1,5})?$/i.test(h);
    }).slice(0, 32).map(function (h) { return h.toLowerCase(); }) : [];
  }
  return { level: level, hosts: list(m && m.hosts), relays: list(m && m.relays) };
}
var strictReady = caches.open(STRICT_CACHE).then(function (c) {
  return c.match("/__strict");
}).then(function (r) { return r ? r.json() : null; }).then(function (j) {
  if (j) strictState = strictClean(j);
}).catch(function () {}).then(function () { strictLoaded = true; });
function strictTell(msg) {
  return self.clients.matchAll({ type: "window" }).then(function (list) {
    list.forEach(function (c) { try { c.postMessage(msg); } catch (e) {} });
  }).catch(function () {});
}
self.addEventListener("message", function (event) {
  var m = event.data;
  if (!m || m.t !== "oros-strict") return;
  strictState = strictClean(m);
  strictWarned = {};
  var body = JSON.stringify(strictState);
  event.waitUntil(caches.open(STRICT_CACHE).then(function (c) {
    return strictState.level
      ? c.put("/__strict", new Response(body, { headers: { "Content-Type": "application/json" } }))
      : c.delete("/__strict");
  }).catch(function () {}));
});
function strictVerdict(url) {
  if (url.origin === self.location.origin) return "ok";
  if (url.protocol !== "https:" && url.protocol !== "http:") return "ok";
  var host = url.host.toLowerCase();
  if (strictState.level === "hard") {
    return strictState.hosts.indexOf(host) >= 0 ? "ok" : "block";
  }
  if (strictState.level === "on" && strictState.relays.indexOf(host) >= 0) return "relay";
  return "ok";
}
function strictNoteRelay(event, host) {
  if (strictWarned[host]) return;
  strictWarned[host] = 1;
  event.waitUntil(strictTell({ t: "oros-strict-relay", host: host }));
}
function strictFetch(event, url) {
    event.respondWith(strictReady.then(function () {
    var v = strictVerdict(url);
    if (v === "block") {
      event.waitUntil(strictTell({ t: "oros-strict-blocked", host: url.host }));
      return Response.error();
    }
    if (v === "relay") strictNoteRelay(event, url.host);
    return fetch(event.request);
  }));
}

// ---------- Offline packs (PACK_CACHE, PACKS-1, ΑΥΤ-2) ----------
// packs.js keeps model files, translation files and some vendor/ files
// in "oros-packs" (outlives releases) under the exact address an app
// asks for, each with X-Oros-Sha. Such an address is answered from
// there first, so every app finds them with no network. A vendor/ file
// is answered only while its mark is the one this release's packs.json
// gives (a release that changes the file never gets an old copy); a
// mirror file is answered as kept (packs.js refresh() replaces what the
// mirrors changed). The list is read at start and again when packs.js
// says it changed ("oros-packs-changed").
var PACK_CACHE = "oros-packs";
var PACK_RE = /^https:\/\/koulaxizis\.github\.io\/oros-(models(-vision|-large)?|tools)\/|\/vendor\/(ort|tesseract|bergamot|libreoffice)\//;
var packMarks = null, packLocal = null;
function packBase() {
  try { return new URL("./", self.location.href).href; } catch (e) { return ""; }
}
function packLoad() {
  return Promise.resolve().then(packRead).then(function (r) {
    var m = new Map(), loc = new Map(), base = packBase();
    r[0].forEach(function (e) { if (e[1]) m.set(e[0], e[1]); });
    var d = r[1];
    if (d && Array.isArray(d.packs)) d.packs.forEach(function (p) {
      (p.local || []).forEach(function (l) { if (l && typeof l.p === "string" && /^vendor\//.test(l.p) && l.sha) loc.set(base + l.p, l.sha); });
    });
    packMarks = m; packLocal = loc;
  }).catch(function () { packMarks = new Map(); packLocal = new Map(); });
}
function packRead() {
  var kept = caches.open(PACK_CACHE).then(function (c) {
    return c.keys().then(function (ks) {
      return Promise.all(ks.map(function (q) {
        return c.match(q).then(function (r) { return [q.url, r ? r.headers.get("X-Oros-Sha") : null]; });
      }));
    });
  });
  var base = packBase();
  // This release's precached packs.json, by exact key (SW-K1).
  var defs = (base ? caches.open(SHELL_CACHE).then(function (c) { return c.match(base + "packs.json", { ignoreVary: true }); }) : Promise.resolve(null)).then(function (r) {
    return r ? r.json() : null;
  }).catch(function () { return null; });
  return Promise.all([kept, defs]);
}
var packReady = Promise.resolve().then(packLoad);
self.addEventListener("message", function (event) {
  var m = event.data;
  if (m && m.t === "oros-packs-changed") { packReady = packLoad(); event.waitUntil(packReady); }
});
function packServes(key) {
  var mk = packMarks && packMarks.get(key);
  if (!mk) return false;
  if (key.indexOf(self.location.origin + "/") === 0) return !!packLocal && packLocal.get(key) === mk;
  return true;
}
// true when this request was answered (from the pack, or after the
// list was read at a cold start).
function packFetch(event, request, url) {
  if (!PACK_RE.test(url.href)) return false;
  var key = url.origin + url.pathname;
  if (packMarks && !packServes(key)) return false;
  event.respondWith(packReady.then(function () {
    if (!packServes(key)) return fetch(request);
    return caches.open(PACK_CACHE).then(function (c) { return c.match(key); }).then(function (hit) {
      if (!hit) return fetch(request);
      // orOS Portable / installers / USB: the file is on the stick, once
      // for every profile (oros-portable launcher/packs.go).
      if (hit.headers.get("X-Oros-Where") === "stick") {
        return fetch(self.location.origin + "/__oros/packs/f/" + key.replace(/^https:\/\//, ""), { cache: "no-store" }).then(function (r) {
          return r.ok ? r : fetch(request);
        }, function () { return fetch(request); });
      }
      return hit;
    });
  }));
  return true;
}

// ---------- LibreOffice window (OFFICE-1, ΑΥΤ-8) ----------
// LibreOffice as WebAssembly needs cross-origin isolation, and GitHub
// Pages sends no COOP/COEP. The worker adds them to converter/office.html
// and the files under vendor/libreoffice/ only: no other page changes.
// The page: network first (no-cache), then this release's copy. The
// scripts: the copy kept with the "office" pack, then the network.
var ISO_PAGE = "/converter/office.html", ISO_DIR = "/vendor/libreoffice/";
function isoWanted(url) {
  if (url.origin !== self.location.origin) return false;
  var base = new URL("./", self.location.href).pathname;
  var p = url.pathname.indexOf(base) === 0 ? "/" + url.pathname.slice(base.length) : url.pathname;
  return p === ISO_PAGE || p.indexOf(ISO_DIR) === 0;
}
function isolated(resp) {
  if (!resp || resp.type === "error" || resp.type === "opaque" || resp.type === "opaqueredirect" || resp.redirected) return resp;
  var h = new Headers(resp.headers);
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  h.set("Cross-Origin-Embedder-Policy", "require-corp");
  h.set("Cross-Origin-Resource-Policy", "same-origin");
  return new Response(resp.body, { status: resp.status, statusText: resp.statusText, headers: h });
}
function isoFetch(event, request, url) {
  var key = url.origin + url.pathname;
  var cached = function () { return caches.match(request, { ignoreSearch: true }); };
  var got;
  if (request.mode === "navigate") {
    got = fetch(request, { cache: "no-cache" }).then(function (r) { return r && r.ok ? r : cached().then(function (c) { return c || r; }); },
      function () { return cached().then(function (c) { return c || Response.error(); }); });
  } else {
    got = packReady.then(function () {
      return packServes(key) ? caches.open(PACK_CACHE).then(function (c) { return c.match(key); }) : null;
    }).then(function (hit) {
      if (hit && hit.headers.get("X-Oros-Where") === "stick") {
        return fetch(self.location.origin + "/__oros/packs/f/" + key.replace(/^https?:\/\//, ""), { cache: "no-store" }).then(function (r) {
          return r.ok ? r : fetch(request);
        }, function () { return fetch(request); });
      }
      return hit || cached().then(function (c) { return c || fetch(request); });
    });
  }
  event.respondWith(got.then(isolated));
}

self.addEventListener("fetch", function (event) {
  var request = event.request;

  // STRICT first: it applies to every method.
  var surl = new URL(request.url);
  if (surl.origin !== self.location.origin) {
    // Before the stored state is read (a few ms after the worker
    // starts) everything but map tiles waits for it; tiles check it
    // in their own branch below.
    if (strictState.level === "hard" || (!strictLoaded && !isTileHost(surl.hostname))) {
      return strictFetch(event, surl);
    }
    if (strictVerdict(surl) === "relay") strictNoteRelay(event, surl.host);
  }

  if (request.method === "POST") {
    var purl = new URL(request.url);
    if (purl.origin === self.location.origin && purl.searchParams.has("share-target")) {
      event.respondWith(shareTargetPost(request));
    }
    return;
  }
  if (request.method !== "GET") return;

  var url = new URL(request.url);

  // OFFICE-1: the LibreOffice window and its scripts, isolated (above).
  if (isoWanted(url)) { isoFetch(event, request, url); return; }

  // PACKS-1: a file kept for use without internet (above).
  if (packFetch(event, request, url)) return;

  // MAPS-TILES: tile servers are cross-origin, but they are pure
  // raster GETs — cache-first gives us offline maps for every
  // area the user has already seen. maps.js requests tiles in CORS
  // mode (crossOrigin), so the status is visible: ONLY real 200s
  // are stored. Opaque responses are never stored — their status is
  // unreadable (an error tile would be served forever) and browsers
  // pad their quota cost heavily.
  if (isTileHost(url.hostname)) {
    event.respondWith(
      strictReady.then(function () {
        if (strictVerdict(url) !== "block") return caches.open(TILE_CACHE);
        event.waitUntil(strictTell({ t: "oros-strict-blocked", host: url.host }));
        throw new Error("strict");
      }).then(function (cache) {
        return cache.match(url).then(function (hit) {
          // A legacy OPAQUE entry cannot answer a CORS request (the
          // browser rejects it → blank tile forever). Treat it as a
          // miss; the fresh 200 below overwrites it.
          if (hit && !(hit.type === "opaque" && request.mode !== "no-cors")) return hit;
          return fetch(request).then(function (resp) {
            if (resp && resp.ok) {
              var copy = resp.clone();
              event.waitUntil(cache.put(url, copy).then(function () {
                // Bounded growth: trim occasionally, not per-tile
                if (++tilePutCount % 100 === 0) return trimTileCache();
              }));
            }
            return resp;
          }).catch(function () {
            return Response.error();   // offline & not cached → Leaflet shows its own blank
          });
        });
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;   // Dropbox & externals: untouched
  // The computer's own files (orOS USB launcher, Files' "This computer",
  // files/computer-core.js): live answers about the computer's disks.
  // Never cached, never answered by the worker.
  if (url.pathname.indexOf("/__oros/") === 0) return;

  // S1 FIX: apps.json is NETWORK-FIRST. It is fetched unversioned
  // (no ?v= stamp), so a cache-first exact match would freeze the
  // app list at whatever the last CACHE_VERSION precached — a newly
  // added app would stay invisible to already-installed PWAs until
  // the next full release. Network-first keeps the list fresh on
  // every online visit; the precached copy remains the offline
  // fallback (zero offline regression).
  if (isAppsList(url.pathname)) {
    // SW-2/H10: "network-first" must mean network. A plain fetch()
    // honors the HTTP cache — a freshly deployed app could stay
    // invisible for the max-age window. no-store bypasses the HTTP
    // cache entirely; the RUNTIME_CACHE copy below stays as the
    // offline fallback (zero offline regression).
    // SW-T1: at most NET_TIMEOUT_MS, then the cached list answers.
    // SW-F2: the list of THIS release answers first, like the shell
    // page that reads it (every release precaches its own list, and
    // a new app arrives with a new release). Network-first is left
    // for a worker whose precache has no list.
    event.respondWith(releasePage(request).then(function (hit) {
      return hit || networkFirst(event, request, { cache: "no-store" },
        function (response) { return response.ok; },
        function () { return caches.match(request); },
        function () { return Response.error(); });
    }));
    return;
  }

  if (request.mode === "navigate") {
    var frame = request.destination === "iframe" || request.destination === "frame";
    // SW-2: GitHub Pages serves HTML with max-age=600 — a plain
    // fetch() honors the HTTP disk cache, so an online user (and
    // critically the broker's post-update reload) could receive a
    // 10-minute-stale index.html carrying old ?v= stamps: the
    // version toast would then LIE about having updated. no-cache
    // = always revalidate with the server (304s are cheap) — the
    // auto-update chain stays end-to-end fresh.
    // SW-T1: the network gets NET_TIMEOUT_MS; then the cached page.
    var viaNet = function () { return networkFirst(event, request, { cache: "no-cache" },
      function (response) {
        // Cache only REAL pages: a cached 404/502 becomes the
        // offline "truth" for that URL. OAuth redirects (?code=...)
        // are one-shot URLs — never worth a cache entry; so are
        // "Send to orOS" launches (?share-url=…, one per link) and
        // address-bar searches (?search=…), and "Open with" file
        // launches (?file-open=…), and direct app links handed to the
        // shell (?app-at=…, DL-1: one URL per link).
        // SWK-4: a REDIRECTED response ("todo" → "todo/") cannot be
        // replayed to a navigation from the cache — the browser
        // rejects it and the page fails offline. Never store one.
        return response.ok && !response.redirected &&
          url.search.indexOf("code=") === -1 &&
          url.search.indexOf("share-") === -1 &&
          url.search.indexOf("search=") === -1 &&
          url.search.indexOf("file-open=") === -1 &&
          url.search.indexOf("app-at=") === -1 &&
          url.search.indexOf("solo=") === -1;
      },
      function () {
        return caches.match(request).then(function (cached) {
          if (cached) return cached;
          // SWK-3: the shell page is the right fallback for the TOP
          // window only. For an app frame it loaded orOS inside
          // orOS — a second shell, with its own sync engine, in the
          // iframe. A single app's frame (/?solo=<id>, solo.js) IS
          // that window's only shell: it gets the shell page.
          var soloFrame = frame && url.pathname === "/" && url.searchParams.has("solo");
          return frame && !soloFrame ? undefined : caches.match("./index.html");
        });
      },
      function () {
        // An app that is not cached says so instead.
        if (frame) {
          return new Response(
            '<!doctype html><meta charset="utf-8"><title>orOS</title>' +
            '<body style="margin:0;min-height:100vh;display:flex;align-items:center;' +
            'justify-content:center;text-align:center;padding:24px;box-sizing:border-box;' +
            'font-family:system-ui,sans-serif;background:#1b1a18;color:#e8eaf0;">' +
            '<p id="m">' + OFFLINE_T.en["sw.offline"] + '</p>' +
            // The person's language: English and Greek from the table, a
            // pack language from its shell pack (kept offline in LANG_CACHE).
            '<script>(function(){var T=' + JSON.stringify(OFFLINE_T) + ',m=document.getElementById("m"),l="en";' +
            'try{l=localStorage.getItem("oros-lang")||"en";}catch(e){}' +
            'if(T[l]){m.textContent=T[l]["sw.offline"];return;}' +
            'if(!/^[a-z]{2,3}(-[A-Z]{2})?$/.test(l))return;' +
            'window.orosPack=function(c,a,t){var v=t&&t["sw.offline"];if(typeof v==="string"&&v.trim())m.textContent=v;};' +
            'var s=document.createElement("script");s.src="/i18n/"+l+"/shell.js";document.head.appendChild(s);})();</script></body>',
            { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
        }
        return Response.error();
      }); };
    // SW-F1/SW-F2: a page of THIS release's precache answers at once,
    // the shell page as well as an app frame. Network-first made every
    // open wait for the network: up to NET_TIMEOUT_MS on a bad
    // connection, and right after a release (several a day) the fresh
    // page fetched every script under its new ?v= from the network,
    // one slow request after another (Calendar: about 10 s of empty
    // boxes; the shell, slower still). The precached page and its
    // scripts are one release, so they match. A new release arrives
    // in the background: the browser checks sw.js on every
    // navigation, the broker in index.html calls update() on every
    // load, and the new worker's controllerchange reloads the shell
    // at the first safe moment (SW-2). Pages that are not precached
    // stay network-first.
    event.respondWith(releasePage(request).then(function (hit) {
      return hit || viaNet();
    }));
    return;
  }

  // Sub-resources: cache-first with EXACT URL match. The ?v= stamp
  // in index.html changes the cache key on every release, so a new
  // version can never resolve to an old cached body.
  // SW-D1: next, a request stamped with THIS release is answered by
  // this release's own precache copy (releaseCopy). Everything else
  // goes to the network; the loose ignoreSearch match across caches
  // stays in the network-FAILURE branch only (offline best effort).
  // Atelier's picture tools (vendor/ort here; u2netp and MI-GAN from
  // oros-models-vision, about 16 + 27 MB) are fetched once and kept in Atelier's own IndexedDB
  // (atelier/cutout.js): no second copy in the runtime cache. The same
  // for Writer's spelling dictionaries (vendor/hunspell, kept by
  // writer/spell-worker.js in IndexedDB). Other lazy vendor files
  // (tesseract, libarchive, libraw, rnnoise) use the runtime cache.
  if (/\/vendor\/(ort|u2netp|migan|hunspell)\//.test(url.pathname)) return;
  // Language packs: their own cache, matched without ?v=. The cached
  // copy answers at once and the network refreshes it in the
  // background; a missing pack (not translated yet) is never stored,
  // and i18n.js then shows English.
  if (/\/i18n\/[a-z]{2,3}(-[A-Z]{2})?\//.test(url.pathname)) {
    event.respondWith(caches.open(LANG_CACHE).then(function (cache) {
      var key = url.origin + url.pathname;
      return cache.match(key).then(function (hit) {
        var net = fetch(request, { cache: "no-cache" }).then(function (response) {
          if (response && response.status === 200) {
            var copy = response.clone();
            return cache.put(key, copy).then(function () { return response; }, function () { return response; });
          }
          return response;
        });
        if (hit) { event.waitUntil(net.catch(function () {})); return hit; }
        return net.catch(function () { return Response.error(); });
      });
    }));
    return;
  }
  // Studio's NULL JSFX effects (NULLFX_CACHE above): matched without
  // ?v= (the worklet loads them without one). A copy stored by this
  // release answers at once; an older one is replaced from the network
  // and answers only when the network fails.
  if (url.origin === self.location.origin && NULLFX_RE.test(url.pathname)) {
    event.respondWith(nullfxFile(event, request, url.origin + url.pathname));
    return;
  }
  // WebLLM: cache-first in its own cache, matched without ?v=. The
  // file name carries the library version (web-llm-<version>.js), so
  // a new version is a cache miss; storing it drops the old copy.
  if (/\/vendor\/webllm\//.test(url.pathname)) {
    event.respondWith(caches.open(WEBLLM_CACHE).then(function (cache) {
      return cache.match(request, { ignoreSearch: true }).then(function (hit) {
        if (hit) return hit;
        return fetch(request).then(function (response) {
          if (response && response.status === 200) {
            var copy = response.clone();
            event.waitUntil(cache.keys().then(function (old) {
              return Promise.all(old.map(function (r) { return cache.delete(r); }));
            }).then(function () { return cache.put(request, copy); }));
          }
          return response;
        });
      });
    }));
    return;
  }

  event.respondWith(
    caches.match(request).then(function (cached) {
      if (cached) return cached;
      return releaseCopy(request, url).then(function (pre) {
      if (pre) return pre;
      return fetch(request).then(function (response) {
        if (response && response.status === 200) {
          var copy = response.clone();
          // Same waitUntil contract as the navigation branch above.
          event.waitUntil(
            caches.open(RUNTIME_CACHE).then(function (cache) {
              return cache.put(request, copy);   // stored under the EXACT ?v= key
            })
          );
        }
        return response;
      }).catch(function () {
        // OFFLINE only: exact key missed & network dead → legacy
        // best-effort match (unversioned precache entries)
        return caches.match(request, { ignoreSearch: true })
          .then(function (c2) { return c2 || Response.error(); });
      });
      });   // releaseCopy
    })
  );
});
// ---- Notifications with orOS closed (webpush.js, relay/push.js) ----
// The packet was encrypted by the page for this subscription; the
// browser has decrypted it already. While an orOS window is on screen
// the in-app engine rings, so nothing is shown here. Otherwise one
// notification, tag = the shell's dedupKey, so an in-app one for the
// same reminder replaces it instead of doubling.
// Focus modes (FOCUS-1 F4): the page sends who stays quiet for the next
// 48 hours (focus/core.js timeline); a push of such an app is shown
// without sound or vibration. Alarms always ring. Same rule as
// focus/core.js snapQuiet (keep the two in step).
var FOCUS_CACHE = "oros-focus";
var focusSnap = null;
var focusReady = caches.open(FOCUS_CACHE).then(function (c) {
  return c.match("/__focus");
}).then(function (r) { return r ? r.json() : null; }).then(function (j) {
  if (j && !focusSnap) focusSnap = j;
}).catch(function () {});
function focusQuiet(snap, ns, now) {
  if (!snap || snap.v !== 1 || !(now >= snap.at && now < snap.until)) return false;
  ns = String(ns || "");
  if (Array.isArray(snap.wait) && snap.wait.indexOf(ns) >= 0) return true;
  return (Array.isArray(snap.spans) ? snap.spans : []).some(function (x) {
    return x && x.s <= now && now < x.e && Array.isArray(x.allow) && x.allow.indexOf(ns) < 0;
  });
}
self.addEventListener("message", function (event) {
  var m = event.data;
  if (!m || m.t !== "oros-focus" || !m.snap || typeof m.snap !== "object") return;
  var body;
  try { body = JSON.stringify(m.snap); } catch (e) { return; }
  if (body.length > 200000) return;
  focusSnap = m.snap;
  event.waitUntil(caches.open(FOCUS_CACHE).then(function (c) {
    return c.put("/__focus", new Response(body, { headers: { "Content-Type": "application/json" } }));
  }).catch(function () {}));
});
self.addEventListener("push", function (event) {
  var d = null;
  try { d = event.data ? event.data.json() : null; } catch (e) { d = null; }
  if (!d || d.v !== 1 || typeof d.title !== "string" || typeof d.k !== "string") return;
  event.waitUntil(Promise.all([focusReady, self.clients.matchAll({ type: "window", includeUncontrolled: true })]).then(function (all) {
    var list = all[1];
    var onScreen = list.some(function (c) { return c.visibilityState === "visible"; });
    if (onScreen && d.ns !== "system") return;
    var alarm = d.kind === "alarm";
    var hush = !alarm && focusQuiet(focusSnap, d.ns, Date.now());
    return self.registration.showNotification("orOS — " + d.title.slice(0, 120), {
      body: typeof d.body === "string" ? d.body.slice(0, 240) : "",
      tag: d.k.slice(0, 200),
      renotify: alarm,
      requireInteraction: alarm,
      silent: hush,
      vibrate: alarm ? [400, 200, 400, 200, 400] : hush ? [] : [200],
      icon: "./icons/icon-192.png",
      badge: "./icons/icon-192.png",
      timestamp: typeof d.at === "number" ? d.at : Date.now(),
      data: { link: typeof d.link === "string" ? d.link.slice(0, 200) : "" }
    });
  }));
});

self.addEventListener("notificationclick", function (event) {
  var link = (event.notification.data && event.notification.data.link) || "";
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    var c = list.filter(function (w) { return new URL(w.url).origin === self.location.origin; })[0];
    if (c) {
      if (link) c.postMessage({ t: "oros-push-open", link: link });
      return c.focus();
    }
    return self.clients.openWindow("./" + (link ? "?phone-open=" + encodeURIComponent(link) : ""));
  }));
});
