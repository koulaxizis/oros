// ============================================================
// orOS Reader — App logic (v1.1.0, phase 2)
// An RSS / Atom / JSON Feed reader: an InoReader replacement.
//   - add a feed from its address OR from any page: discovery
//     (core.js) finds the page's feeds, platform feeds (YouTube,
//     Reddit, Mastodon, GitHub, …) and the usual paths
//   - folders, unread counts, All / Starred / Read later
//   - reading pane: the article is sanitized (sanitize.js) AND shown
//     in a sandboxed iframe without scripts or origin (CSP); podcast
//     and video enclosures play inside it
//   - mark as read on open, on scroll (setting), "mark all" with
//     choices and Undo; j/k keys; swipe on phones
//   - OPML import / export (orosDialog, R33)
//   - offline: what was fetched stays readable for 60 days
//   - phase 2: full article from the page (extract.js), search (Greek
//     without accents), rules and watched words, tags, one copy of a
//     story two feeds carry, list / cards / magazine, statistics
//   - wave 36: a Mail folder as a feed (newsletters; Mail's read-only
//     bridge mail/feed.js), "Summarise" with the Assistant's AI
//     (ai.js), import from FreshRSS / Miniflux and of a starred-articles
//     file (sources.js)
// Network: the page first asks the site itself; most sites send no
// CORS headers, so the rest goes through the orOS relay (relay/,
// op "web", the same Worker as Mail), in batches. Each feed
// remembers which way worked. Conditional requests (ETag), the
// feed's ttl and an exponential backoff keep the traffic low.
// Data:
//   - synced slice "feeds" (oros-feeds-data, FEEDS v1, core.js §6):
//     subscriptions, folders, saved articles, settings, read state
//   - device-local (R10): oros-feeds-prefs (selection, unread-only,
//     text size, closed folders), oros-feeds-state (per feed: next
//     check, errors, ETag, way), IndexedDB "oros-feeds" (articles:
//     "heads" and "bodies"). Never synced, never exported.
// Sections:
//   1. Constants, i18n, helpers
//   2. Data, prefs, feed state
//   3. Device store (IndexedDB)
//   4. Network: direct + relay
//   5. Refresh
//   6. Discovery
//   7. Counts + selection
//   8. UI: toolbar, side, list
//   9. UI: reader
//  10. Actions: read, star, later, mark all
//  11. Dialogs: add, feed, folder, settings, OPML
//  12. Dialogs + toasts
//  13. Keyboard + swipe
//  14. Sync slice + palette
//  15. Wiring & boot
// ============================================================
(function () {
  "use strict";

  var C = window.orosFeedsCore;
  var F = window.orosFeedsFetch;
  var S = window.orosFeedsSources;
  // "?v=…" of this script, for files loaded later (same precache entry)
  var SCRIPT_V = (function () {
    try { var m = /[?](v=[^#&]*)/.exec(document.currentScript.src); return m ? "?" + m[1] : ""; } catch (e) { return ""; }
  })();
  var STORAGE_KEY   = "oros-feeds-data";
  var PREFS_KEY     = "oros-feeds-prefs";
  var STATE_KEY     = "oros-feeds-state";
  var DB_NAME       = "oros-feeds";
  // The orOS relay. Empty until the Worker is deployed; Mail's relay
  // address is used when Mail has one, else Settings asks for it.
  var DEFAULT_RELAY = "";
  var KEEP_PER_FEED = 200;
  var PAGE          = 60;
  var DIRECT_PAR    = 4;
  var RELAY_BATCH   = 10;
  var CALL_TIMEOUT  = 30000;
  var TICK_MS       = 60000;
  var UNDO_MS       = 8000;
  var DAY           = 86400000;

  // ---------- 1. Constants, i18n, helpers ----------
  function appLang() {
    try {
      var l = localStorage.getItem("oros-lang") ||
              (window.parent && window.parent.orosLang) || "en";
      return l === "el" ? "el" : "en";
    } catch (e) { return "en"; }
  }
  // orosI18n (../i18n.js): the full language code, a pack language included.
  var LANG = window.orosI18n ? window.orosI18n.lang() : appLang();

  var STRINGS = {
    en: {
      "app": "Reader", "nav.side": "Subscriptions", "nav.back": "Back", "btn.refresh": "Refresh",
      "btn.add": "Add a feed", "btn.settings": "Settings", "btn.markAll": "Mark as read",
      "btn.edit": "Edit", "btn.unreadOnly": "Unread only", "btn.showAll": "Show all",
      "sel.all": "All articles", "sel.star": "Starred", "sel.later": "Read later",
      "side.feeds": "Subscriptions", "side.add": "Add a feed", "side.noFolder": "Not in a folder",
      "wel.title": "Your news, inside orOS",
      "wel.text": "Add a site or a feed address. The Reader finds the feed by itself, keeps the articles for offline reading and syncs what you read.",
      "wel.import": "Import from another reader (OPML)",
      "list.empty": "Nothing new here.", "list.emptyAll": "No articles here yet.",
      "list.emptySaved": "Nothing saved yet. Use the star or \"Read later\" on an article.",
      "list.loading": "Loading…", "list.more": "Show more", "list.count": "{n} unread",
      "list.allRead": "All read. Show all articles", "read.none": "Choose an article to read it.",
      "read.offline": "This article is not saved on this device. Connect to the internet and refresh the feed.",
      "read.star": "Star", "read.unstar": "Remove star", "read.later": "Read later", "read.unlater": "Remove from Read later",
      "read.markUnread": "Mark as unread", "read.markRead": "Mark as read", "read.open": "Open the original",
      "read.copy": "Copy the link", "read.send": "Send to…",
      "send.title": "Send this article", "send.bookmarks": "Save to Bookmarks", "send.notes": "Save as a note",
      "send.todo": "Make a task", "send.mail": "Send by email", "send.share": "Share…", "send.other": "Another app…", "send.from": "From {feed}",
      "rule.notify": "Notify me about new articles", "rule.notified": "notifies", "feed.notify": "Notify me about new articles", "read.by": "by {who}", "read.listen": "Listen", "read.watch": "Watch",
      "read.download": "Download ({size})",
      "img.blocked": "Pictures are off, so the site cannot tell you opened this.",
      "img.show": "Show pictures", "img.always": "Always for this feed",
      "embed.on": "Watch on {site}", "embed.other": "Open the embedded content ({site})",
      "net.offline": "Offline: showing articles saved on this device.",
      "net.relay": "Some feeds can only be read through the relay. Set its address in Settings.",
      "add.title": "Add a feed", "add.url": "Site or feed address", "add.ph": "e.g. news.example.gr, a YouTube or Telegram channel",
      "add.find": "Find", "add.finding": "Looking for feeds…", "add.none": "No feed found on this page.",
      "add.pick": "Feeds found", "add.items": "{n} articles", "add.last": "latest {when}", "add.have": "Already subscribed",
      "add.folder": "Folder", "add.newFolder": "New folder…", "add.folderName": "Folder name",
      "add.go": "Subscribe", "add.done": "Subscribed to {name}.", "add.doneN": "{n} subscriptions added.",
      "add.bad": "This does not look like a web address.", "add.limit": "The list of subscriptions is full.",
      "add.tag.telegram": "Telegram channel", "add.tag.yt-all": "All videos", "add.tag.yt-long": "Without Shorts",
      "add.tag.yt-shorts": "Shorts only", "add.tag.yt-list": "Playlist", "add.tag.bridge": "Through your bridge",
      "add.needBridge": "{site} gives no feeds of its own. Set your own RSSHub or RSS-Bridge in the Reader's Settings, then add the page again.",
      "add.toSettings": "Settings",
      "later.btn": "Keep this page in Read later", "later.loading": "Fetching the page…", "later.done": "Kept in Read later.",
      "later.had": "Already in Read later.", "later.noText": "Kept in Read later (its text could not be read; open it from the link).",
      "ls.btn": "Listen", "ls.all": "Listen to these articles, one after another", "ls.none": "There is no text to listen to yet.",
      "ls.queue": "Listening to {n} articles. Stop on the Read aloud bar ends it.", "ls.end": "That was the last article.",
      "dg.btn": "Digest of the unread articles", "dg.title": "Digest", "dg.few": "There are too few unread articles for a digest.",
      "dg.asking": "Asking {name} about {n} unread articles…", "dg.from": "{n} unread articles, grouped by {name}. Check what matters in the articles themselves.",
      "dg.bad": "The answer could not be read. Try again.", "dg.markAll": "Mark them all read", "dg.marked": "{n} articles marked read.",
      "dg.hide": "Hide topics like this",
      "trt.on": "Show titles in my language", "trt.off": "Show titles as written", "trt.title": "Titles in your language",
      "trt.need": "Titles in {from} need the {from} → {to} translation models ({mb} MB, once). They are translated on this device; nothing is sent anywhere.",
      "trt.get": "Download", "trt.getting": "Downloading…",
      "fs.share": "Share", "fs.shareAll": "Share my feeds…", "fs.none": "There are no feeds to share here.", "fs.mine": "My feeds",
      "fs.title": "Feeds someone shared", "fs.text": "{n} feeds of «{folder}». Pick the ones to follow; they go into a folder of that name.",
      "fs.have": "you follow it", "fs.go": "Subscribe",
      "hl.mark": "Highlight:", "hl.withNote": "With a note", "hl.done": "Highlighted.", "hl.full": "The list of highlights is full.",
      "hl.color.y": "Yellow", "hl.color.g": "Green", "hl.color.b": "Blue", "hl.color.p": "Pink",
      "hl.title": "Highlight", "hl.colorLbl": "Colour", "hl.note": "Note", "hl.delete": "Delete", "hl.deleted": "Highlight deleted.",
      "hl.all": "Highlights", "hl.none": "No highlights yet. Select words in an article to highlight them.",
      "hl.copy": "Copy as Markdown", "hl.copied": "Copied.", "hl.toNotes": "Save to Notes", "hl.notesTitle": "Highlights from Reader",
      "page.btn": "Feed from a page without one", "page.needUrl": "Type the page's address first.",
      "page.title": "Feed from a page", "page.reading": "Reading the page…",
      "page.pick": "Which links are its articles? Pick the list that looks right.",
      "page.noGroups": "No list of articles was found on this page. You can still watch it for changes.",
      "page.links": "{n} links", "page.watch": "Tell me when this page changes",
      "page.watchHint": "Each change becomes an article with what was added and removed.",
      "page.watchName": "Changes: {name}",
      "watch.first": "Watching {name}", "watch.firstHint": "From now on, each change of this page arrives here.",
      "watch.changed": "{name} changed", "watch.added": "Added", "watch.removed": "Removed",
      "watch.order": "The page changed, but only its order or layout.",
      "set.bridge": "Social networks (RSSHub or RSS-Bridge)",
      "set.bridgeHint": "Facebook, Instagram, X, Threads, TikTok, LinkedIn and Patreon give no feeds. Your own RSSHub or RSS-Bridge (free, open source) reads them: type its address and the Reader asks it for the feed of a page you add. Telegram channels need nothing.",
      "set.bridgePh": "https://rsshub.example.org", "set.bridgeCheck": "Check", "set.bridgeChecking": "Checking…",
      "set.bridgeOk": "{kind} answers at this address.", "set.bridgeBad": "No RSSHub or RSS-Bridge answers at this address.",
      "set.bridgeInvalid": "This does not look like a web address.",
      "err.bridge": "Your RSSHub or RSS-Bridge does not answer.", "err.needbridge": "This site gives no feeds of its own: set your RSSHub or RSS-Bridge in Settings.",
      "feed.title": "Subscription", "feed.name": "Name", "feed.addr": "Feed address", "feed.site": "Site",
      "feed.img": "Pictures", "feed.imgDef": "As in Settings", "feed.imgOn": "Show", "feed.imgOff": "Hide",
      "feed.last": "Last checked {when}", "feed.never": "Not checked yet", "feed.via": "Read through the relay",
      "feed.unsub": "Unsubscribe", "feed.unsubQ": "Unsubscribe from {name}? Its saved articles stay in Starred / Read later.",
      "feed.refresh": "Check now",
      "folder.title": "Folder", "folder.del": "Delete folder", "folder.delQ": "Delete the folder {name}? Its feeds stay, outside any folder.",
      "mark.title": "Mark as read", "mark.all": "Everything here", "mark.day": "Older than a day",
      "mark.week": "Older than a week", "mark.done": "{n} marked as read.", "mark.undo": "Undo",
      "set.title": "Settings", "set.refresh": "Check for new articles", "set.r0": "Only when I ask",
      "set.r15": "Every 15 minutes", "set.r30": "Every 30 minutes", "set.r60": "Every hour", "set.r180": "Every 3 hours",
      "set.img": "Show pictures in articles", "set.scroll": "Mark as read while scrolling the list",
      "set.sort": "Order", "set.new": "Newest first", "set.old": "Oldest first",
      "set.font": "Text size", "set.f1": "Small", "set.f2": "Normal", "set.f3": "Large",
      "set.relay": "Relay address", "set.relayHint": "The orOS relay (https://…) reads feeds of sites that do not allow it directly. It passes the feed through and keeps nothing.",
      "set.relayOwn": "Uses your orOS relay: {url}.", "set.relayNone": "No relay of your own is set, so feeds that a site blocks wait (the orOS makers' own feeds still come through orOS's relay).", "set.relayGo": "Change in Settings",
      "set.opml": "Move to or from another reader", "set.import": "Import OPML", "set.export": "Export OPML",
      "set.keep": "Articles stay on this device for 60 days (up to 200 per feed). Starred and Read later stay for ever, on every device.",
      "opml.none": "No feeds in this file.", "opml.bad": "This is not an OPML file.",
      "yt.btn": "YouTube subscriptions", "yt.title": "Import YouTube subscriptions",
      "yt.text": "Sign in to Google once: orOS reads the channels you subscribe to and the access is given back right away. Each channel becomes its public video feed here, no Google account needed after that. Nothing is kept, nothing changes at YouTube.",
      "yt.wait": "Waiting for the Google sign-in window…", "yt.read": "Reading subscriptions… {n}",
      "yt.pick": "Channels", "yt.sum": "{n} new · {have} already subscribed",
      "yt.folder": "Put them in a folder named “YouTube”", "yt.all": "All", "yt.none": "None",
      "yt.empty": "No subscriptions in this YouTube account.", "yt.nothing": "Nothing new: you already follow these channels here.",
      "yt.own": "To use your own Google app id, set it in Contacts › From an account.",
      "yt.go": "Subscribe ({n})", "yt.undone": "Import undone.",
      "dlg.save": "Save", "dlg.cancel": "Cancel", "dlg.close": "Close", "dlg.ok": "OK", "dlg.delete": "Delete",
      "toast.copied": "Link copied.", "toast.updated": "Up to date.", "toast.storage": "Storage is full: the change was not saved.",
      "toast.saveFail": "The file was not saved.",
      "err.offline": "You are offline.", "err.cors": "This site does not allow direct reading: it needs the relay.",
      "err.norelay": "This site needs the relay. Set its address in Settings.",
      "err.network": "The site could not be reached.", "err.timeout": "The site took too long to answer.",
      "err.http": "The site answered with an error ({code}).", "err.gone": "The feed is no longer there ({code}).",
      "err.notfeed": "The address does not hold a feed.", "err.relay": "The relay did not answer properly.",
      "err.rate": "Too many requests: trying again later.", "err.too-big": "The feed is too large.",
      "err.host": "This address is not allowed.", "err.type": "The address holds a file, not a feed.",
      "err.budget": "Will try again shortly.", "err.origin": "The relay does not accept this page (ALLOWED_ORIGINS).",
      "side.tags": "Tags", "side.watch": "Watched",
      "btn.search": "Search", "btn.view": "List style: {name}", "view.list": "List", "view.cards": "Cards", "view.mag": "Magazine",
      "search.ph": "Search the articles", "search.here": "Here", "search.all": "Everywhere", "search.none": "Nothing found.",
      "search.text": "Searching the text of the articles…", "search.watch": "Watch these words", "search.close": "Close the search",
      "search.count": "{n} found", "search.title": "Search",
      "read.tags": "Tags", "read.full": "Full article", "read.feedText": "Text from the feed",
      "full.loading": "Loading the full article…", "full.none": "The article text could not be found on its page.",
      "full.err": "The full article could not be loaded. {why}", "full.always": "Always for this feed",
      "tags.title": "Tags", "tags.new": "New tag", "tags.add": "Add", "tags.none": "No tags yet: type a name to make one.",
      "tags.limit": "There are too many tags.", "tag.title": "Tag", "tag.del": "Delete the tag",
      "tag.delQ": "Delete the tag {name}? The articles keep their star and Read later.",
      "list.emptyTag": "No articles with this tag.", "list.emptyWatch": "No articles with these words yet.",
      "rules.title": "Rules and watched words",
      "rules.hint": "A rule acts on new articles when they arrive, on every device. A watched word gives you a list in the side panel.",
      "rules.none": "No rules yet.", "rules.new": "New rule",
      "rule.title": "Rule", "rule.name": "Name (optional)", "rule.q": "Words",
      "rule.qHint": "Every word must appear; part of a word is enough (σεισμ finds σεισμός). \"Quotes\" keep a phrase together, -word leaves articles out.",
      "rule.in": "Look in", "rule.inTitle": "The title", "rule.inAll": "The title and the text",
      "rule.scope": "Feeds", "rule.scopeAll": "All feeds", "rule.act": "Then",
      "rule.actNone": "Nothing: only watch", "rule.actRead": "Mark as read (mute)", "rule.actStar": "Give it a star",
      "rule.actLater": "Add it to Read later", "rule.actTag": "Give it the tag", "rule.list": "Show as a list in the side panel",
      "rule.del": "Delete the rule", "rule.delQ": "Delete the rule {name}?", "rule.needQ": "Write at least one word.",
      "rule.needTag": "Choose a tag or make one.", "rule.limit": "There are too many rules.", "rule.listed": "list",
      "set.view": "List style", "set.dedup": "Show a story that two feeds carry only once",
      "set.width": "Text width", "set.w1": "Narrow", "set.w2": "Normal", "set.w3": "Wide",
      "set.more": "More", "set.rules": "Rules and watched words", "set.stats": "Statistics",
      "set.starter": "Add the orOS makers' feeds", "set.starterDone": "{n} feeds added to “{name}”.", "set.starterNone": "All the orOS makers' feeds are already here.",
      "feed.full": "Load the full article when I open one", "feed.stats": "About {n} articles a week · latest {when}",
      "feed.statsNone": "No articles on this device yet.", "feed.quiet": "Nothing new for six months.",
      "feed.broken": "It has been failing for a week.",
      "stats.title": "Statistics", "stats.feed": "Feed", "stats.week": "A week", "stats.last": "Latest", "stats.state": "State",
      "stats.ok": "OK", "stats.quiet": "Quiet", "stats.broken": "Failing",
      "stats.sum": "{feeds} feeds · about {week} articles a week · {unread} unread",
      "when.now": "just now", "when.min": "{n} min ago", "when.hour": "{n} h ago", "when.yday": "yesterday",
      "mailf.btn": "Newsletters from Mail", "mailf.title": "Newsletters from Mail",
      "mailf.hint": "Pick a folder of the Mail app, for example one where a rule puts your newsletters. Its messages show here as articles, with pictures off. Reader reads only what Mail keeps on this device and sends nothing anywhere.",
      "mailf.loading": "Looking at Mail's folders…", "mailf.pick": "Mail folders on this device",
      "mailf.none": "No Mail folders on this device yet. Add your account in Mail and open the folder there once.",
      "mailf.openMail": "Open Mail", "mailf.folder": "Mail folder", "mailf.noSubject": "(no subject)",
      "mailf.nobody": "This message is not on this device yet. Open it in Mail once and it shows here too.",
      "mailf.open": "Open in Mail", "mailf.note": "Reader shows the messages Mail has on this device. Open the folder in Mail to bring new ones.",
      "err.nomail": "Mail has no copy of this folder on this device. Open the folder in Mail once.",
      "tr.btn": "Translate", "tr.none": "There is no text to translate yet.", "tr.fail": "The translator could not be loaded.",
      "ai.sum": "Summarise", "ai.sumTitle": "Summary", "ai.asking": "Asking {name}…", "ai.stop": "Stop",
      "ai.again": "Try again", "ai.copy": "Copy", "ai.copied": "Summary copied.", "ai.hide": "Hide the summary", "ai.empty": "The answer was empty. Try again.",
      "ai.sent": "Only this article went to {name}, straight from this device.",
      "ai.nothing": "There is no text to summarise yet.",
      "ai.none": "Summaries use the AI you set up in the Assistant app: your own key (Claude, ChatGPT, Gemini…), a server on your computer, or the browser's built-in model. Nothing is set up on this device yet.",
      "ai.noneBtn": "Set up in the Assistant", "ai.noAssistant": "The Assistant app is needed for this.",
      "ai.noKey": "There is no key for {name} on this device. Add it in the Assistant.",
      "ai.err": "{name} did not answer: {why}", "ai.whyNet": "no connection", "ai.whyBuiltin": "the browser's model is not available",
      "imp.btn": "From FreshRSS or Miniflux…", "imp.title": "Import from FreshRSS or Miniflux",
      "imp.service": "Your reader", "imp.server": "Server address", "imp.serverPh": "e.g. rss.example.com",
      "imp.user": "User name", "imp.pass": "API password", "imp.passHint": "FreshRSS: set it in Settings › Profile › API management.",
      "imp.token": "API key", "imp.tokenHint": "Miniflux: make one in Settings › API Keys.",
      "imp.what": "Bring over", "imp.subs": "Subscriptions and folders", "imp.starred": "Starred articles", "imp.read": "What I have read",
      "imp.privacy": "Your password or key is used only for this import and is not kept. The requests go straight from this device to your server.",
      "imp.go": "Import", "imp.connecting": "Connecting to your server…", "imp.loading": "Loading the feeds…",
      "imp.done": "{feeds} new subscriptions, {starred} starred articles, {read} articles marked as read.",
      "imp.partial": "There were too many unread articles to bring over what you read; that part was skipped.",
      "imp.readLater": "Feeds that could not be loaded now keep their articles unread.",
      "imp.cors": "Your server does not let a browser page connect to it (CORS), or it is not on https. Export your subscriptions (OPML) and starred articles (JSON) from your reader and import those files here instead.",
      "imp.auth": "The server did not accept the user name, password or key.",
      "imp.notfound": "No FreshRSS or Miniflux API at this address.", "imp.bad": "Check the address and the details.",
      "imp.http": "The server answered with an error ({code}).", "imp.timeout": "The server took too long to answer.",
      "imp.offline": "You are offline.",
      "imp.file": "Import starred articles (JSON)", "imp.badFile": "This is not a starred-articles file (Google Reader JSON or Miniflux).",
      "imp.fileDone": "{n} starred articles imported.", "imp.fileNone": "No new starred articles in this file.",
      "wel.mail": "Newsletters from Mail", "wel.server": "Import from FreshRSS or Miniflux",
      "set.osave": "orOS file (.orosfeeds)", "set.oopen": "Open orOS file…", "set.ofolder": "Unzipped orOS folder…"
    },
    el: {
      "app": "Αναγνώστης", "nav.side": "Συνδρομές", "nav.back": "Πίσω", "btn.refresh": "Ανανέωση",
      "btn.add": "Προσθήκη feed", "btn.settings": "Ρυθμίσεις", "btn.markAll": "Σήμανση ως διαβασμένα",
      "btn.edit": "Επεξεργασία", "btn.unreadOnly": "Μόνο αδιάβαστα", "btn.showAll": "Όλα",
      "sel.all": "Όλα τα άρθρα", "sel.star": "Με αστέρι", "sel.later": "Για αργότερα",
      "side.feeds": "Συνδρομές", "side.add": "Προσθήκη feed", "side.noFolder": "Εκτός φακέλου",
      "wel.title": "Οι ειδήσεις σου, μέσα στο orOS",
      "wel.text": "Πρόσθεσε ένα site ή τη διεύθυνση ενός feed. Ο Αναγνώστης βρίσκει μόνος του το feed, κρατά τα άρθρα για ανάγνωση offline και συγχρονίζει ό,τι διάβασες.",
      "wel.import": "Εισαγωγή από άλλο πρόγραμμα (OPML)",
      "list.empty": "Τίποτα καινούριο εδώ.", "list.emptyAll": "Δεν υπάρχουν ακόμη άρθρα εδώ.",
      "list.emptySaved": "Δεν έχεις κρατήσει τίποτα. Βάλε αστέρι ή «Για αργότερα» σε ένα άρθρο.",
      "list.loading": "Φόρτωση…", "list.more": "Περισσότερα", "list.count": "{n} αδιάβαστα",
      "list.allRead": "Διάβασες τα πάντα. Εμφάνιση όλων", "read.none": "Διάλεξε ένα άρθρο για να το διαβάσεις.",
      "read.offline": "Αυτό το άρθρο δεν είναι αποθηκευμένο σε αυτή τη συσκευή. Σύνδεσε το internet και ανανέωσε το feed.",
      "read.star": "Αστέρι", "read.unstar": "Αφαίρεση αστεριού", "read.later": "Για αργότερα", "read.unlater": "Αφαίρεση από «Για αργότερα»",
      "read.markUnread": "Σήμανση ως αδιάβαστο", "read.markRead": "Σήμανση ως διαβασμένο", "read.open": "Άνοιγμα του πρωτοτύπου",
      "read.copy": "Αντιγραφή συνδέσμου", "read.send": "Αποστολή σε…",
      "send.title": "Αποστολή του άρθρου", "send.bookmarks": "Στους Σελιδοδείκτες", "send.notes": "Ως σημείωση",
      "send.todo": "Ως εργασία στο To-Do", "send.mail": "Με email", "send.share": "Κοινοποίηση…", "send.other": "Άλλη εφαρμογή…", "send.from": "Από {feed}",
      "rule.notify": "Ειδοποίηση για νέα άρθρα", "rule.notified": "ειδοποιεί", "feed.notify": "Ειδοποίηση για νέα άρθρα", "read.by": "από {who}", "read.listen": "Ακρόαση", "read.watch": "Προβολή",
      "read.download": "Λήψη ({size})",
      "img.blocked": "Οι εικόνες είναι κλειστές, για να μη μαθαίνει το site ότι το άνοιξες.",
      "img.show": "Εμφάνιση εικόνων", "img.always": "Πάντα για αυτό το feed",
      "embed.on": "Προβολή στο {site}", "embed.other": "Άνοιγμα του ενσωματωμένου περιεχομένου ({site})",
      "net.offline": "Χωρίς σύνδεση: βλέπεις τα άρθρα που έχει αυτή η συσκευή.",
      "net.relay": "Κάποια feeds διαβάζονται μόνο μέσω του relay. Βάλε τη διεύθυνσή του στις Ρυθμίσεις.",
      "add.title": "Προσθήκη feed", "add.url": "Διεύθυνση site ή feed", "add.ph": "π.χ. news.example.gr, ένα κανάλι YouTube ή Telegram",
      "add.find": "Αναζήτηση", "add.finding": "Ψάχνω για feeds…", "add.none": "Δεν βρέθηκε feed σε αυτή τη σελίδα.",
      "add.pick": "Feeds που βρέθηκαν", "add.items": "{n} άρθρα", "add.last": "τελευταίο {when}", "add.have": "Ήδη στις συνδρομές",
      "add.folder": "Φάκελος", "add.newFolder": "Νέος φάκελος…", "add.folderName": "Όνομα φακέλου",
      "add.go": "Εγγραφή", "add.done": "Έγινε εγγραφή στο {name}.", "add.doneN": "Προστέθηκαν {n} συνδρομές.",
      "add.bad": "Δεν μοιάζει με διεύθυνση ιστού.", "add.limit": "Η λίστα συνδρομών γέμισε.",
      "add.tag.telegram": "Κανάλι Telegram", "add.tag.yt-all": "Όλα τα βίντεο", "add.tag.yt-long": "Χωρίς Shorts",
      "add.tag.yt-shorts": "Μόνο Shorts", "add.tag.yt-list": "Λίστα αναπαραγωγής", "add.tag.bridge": "Μέσω της γέφυράς σου",
      "add.needBridge": "Το {site} δεν δίνει δικά του feeds. Όρισε το δικό σου RSSHub ή RSS-Bridge στις Ρυθμίσεις του Αναγνώστη και πρόσθεσε ξανά τη σελίδα.",
      "add.toSettings": "Ρυθμίσεις",
      "later.btn": "Κράτα αυτή τη σελίδα για αργότερα", "later.loading": "Λήψη της σελίδας…", "later.done": "Κρατήθηκε για αργότερα.",
      "later.had": "Είναι ήδη στα «Για αργότερα».", "later.noText": "Κρατήθηκε για αργότερα (το κείμενό της δεν διαβάστηκε· άνοιξέ τη από τον σύνδεσμο).",
      "ls.btn": "Ακρόαση", "ls.all": "Άκου αυτά τα άρθρα, το ένα μετά το άλλο", "ls.none": "Δεν υπάρχει ακόμη κείμενο για ακρόαση.",
      "ls.queue": "Ακρόαση {n} άρθρων. Η Διακοπή στη μπάρα της Ανάγνωσης φωναχτά τη σταματά.", "ls.end": "Αυτό ήταν το τελευταίο άρθρο.",
      "dg.btn": "Σύνοψη των αδιάβαστων", "dg.title": "Σύνοψη", "dg.few": "Υπάρχουν πολύ λίγα αδιάβαστα άρθρα για σύνοψη.",
      "dg.asking": "Ρωτάω το {name} για {n} αδιάβαστα άρθρα…", "dg.from": "{n} αδιάβαστα άρθρα, ομαδοποιημένα από το {name}. Έλεγξε ό,τι μετράει στα ίδια τα άρθρα.",
      "dg.bad": "Η απάντηση δεν διαβάστηκε. Δοκίμασε ξανά.", "dg.markAll": "Σημείωσέ τα όλα ως διαβασμένα", "dg.marked": "{n} άρθρα σημειώθηκαν ως διαβασμένα.",
      "dg.hide": "Κρύψε θέματα σαν αυτό",
      "trt.on": "Τίτλοι στη γλώσσα μου", "trt.off": "Τίτλοι όπως γράφτηκαν", "trt.title": "Τίτλοι στη γλώσσα σου",
      "trt.need": "Για τους τίτλους ({from}) χρειάζονται τα μοντέλα μετάφρασης {from} → {to} ({mb} MB, μία φορά). Μεταφράζονται σε αυτή τη συσκευή· τίποτα δεν στέλνεται πουθενά.",
      "trt.get": "Λήψη", "trt.getting": "Λήψη…",
      "fs.share": "Κοινοποίηση", "fs.shareAll": "Κοινοποίηση των feeds μου…", "fs.none": "Δεν υπάρχουν feeds για κοινοποίηση εδώ.", "fs.mine": "Τα feeds μου",
      "fs.title": "Feeds που σου έστειλαν", "fs.text": "{n} feeds από «{folder}». Διάλεξε όσα θέλεις να ακολουθείς· μπαίνουν σε φάκελο με αυτό το όνομα.",
      "fs.have": "το ακολουθείς", "fs.go": "Εγγραφή",
      "hl.mark": "Επισήμανση:", "hl.withNote": "Με σημείωση", "hl.done": "Έγινε επισήμανση.", "hl.full": "Η λίστα επισημάνσεων γέμισε.",
      "hl.color.y": "Κίτρινο", "hl.color.g": "Πράσινο", "hl.color.b": "Μπλε", "hl.color.p": "Ροζ",
      "hl.title": "Επισήμανση", "hl.colorLbl": "Χρώμα", "hl.note": "Σημείωση", "hl.delete": "Διαγραφή", "hl.deleted": "Η επισήμανση διαγράφηκε.",
      "hl.all": "Επισημάνσεις", "hl.none": "Δεν υπάρχουν ακόμα επισημάνσεις. Επίλεξε λέξεις σε ένα άρθρο για να τις επισημάνεις.",
      "hl.copy": "Αντιγραφή ως Markdown", "hl.copied": "Αντιγράφηκε.", "hl.toNotes": "Αποθήκευση στις Σημειώσεις", "hl.notesTitle": "Επισημάνσεις από τον Αναγνώστη",
      "page.btn": "Feed από σελίδα που δεν έχει", "page.needUrl": "Γράψε πρώτα τη διεύθυνση της σελίδας.",
      "page.title": "Feed από σελίδα", "page.reading": "Διαβάζω τη σελίδα…",
      "page.pick": "Ποιοι σύνδεσμοι είναι τα άρθρα της; Διάλεξε τη λίστα που ταιριάζει.",
      "page.noGroups": "Δεν βρέθηκε λίστα άρθρων σε αυτή τη σελίδα. Μπορείς όμως να παρακολουθείς τις αλλαγές της.",
      "page.links": "{n} σύνδεσμοι", "page.watch": "Ειδοποίησέ με όταν αλλάξει αυτή η σελίδα",
      "page.watchHint": "Κάθε αλλαγή γίνεται άρθρο με ό,τι προστέθηκε και αφαιρέθηκε.",
      "page.watchName": "Αλλαγές: {name}",
      "watch.first": "Παρακολούθηση: {name}", "watch.firstHint": "Από εδώ και πέρα, κάθε αλλαγή της σελίδας έρχεται εδώ.",
      "watch.changed": "Άλλαξε: {name}", "watch.added": "Προστέθηκαν", "watch.removed": "Αφαιρέθηκαν",
      "watch.order": "Η σελίδα άλλαξε, αλλά μόνο στη σειρά ή στη διάταξη.",
      "set.bridge": "Κοινωνικά δίκτυα (RSSHub ή RSS-Bridge)",
      "set.bridgeHint": "Τα Facebook, Instagram, X, Threads, TikTok, LinkedIn και Patreon δεν δίνουν feeds. Ένα δικό σου RSSHub ή RSS-Bridge (δωρεάν, ανοιχτός κώδικας) τα διαβάζει: γράψε τη διεύθυνσή του και ο Αναγνώστης του ζητά το feed κάθε σελίδας που προσθέτεις. Τα κανάλια Telegram δεν χρειάζονται τίποτα.",
      "set.bridgePh": "https://rsshub.example.org", "set.bridgeCheck": "Έλεγχος", "set.bridgeChecking": "Έλεγχος…",
      "set.bridgeOk": "Το {kind} απαντά σε αυτή τη διεύθυνση.", "set.bridgeBad": "Κανένα RSSHub ή RSS-Bridge δεν απαντά σε αυτή τη διεύθυνση.",
      "set.bridgeInvalid": "Δεν μοιάζει με διεύθυνση ιστού.",
      "err.bridge": "Το RSSHub ή RSS-Bridge σου δεν απαντά.", "err.needbridge": "Αυτό το site δεν δίνει δικά του feeds: όρισε το RSSHub ή RSS-Bridge σου στις Ρυθμίσεις.",
      "feed.title": "Συνδρομή", "feed.name": "Όνομα", "feed.addr": "Διεύθυνση feed", "feed.site": "Ιστότοπος",
      "feed.img": "Εικόνες", "feed.imgDef": "Όπως στις Ρυθμίσεις", "feed.imgOn": "Εμφάνιση", "feed.imgOff": "Απόκρυψη",
      "feed.last": "Τελευταίος έλεγχος {when}", "feed.never": "Δεν έχει ελεγχθεί ακόμη", "feed.via": "Διαβάζεται μέσω του relay",
      "feed.unsub": "Διαγραφή συνδρομής", "feed.unsubQ": "Διαγραφή της συνδρομής {name}; Τα άρθρα που κράτησες μένουν στα «Με αστέρι» / «Για αργότερα».",
      "feed.refresh": "Έλεγχος τώρα",
      "folder.title": "Φάκελος", "folder.del": "Διαγραφή φακέλου", "folder.delQ": "Διαγραφή του φακέλου {name}; Τα feeds του μένουν, εκτός φακέλου.",
      "mark.title": "Σήμανση ως διαβασμένα", "mark.all": "Όλα εδώ", "mark.day": "Παλαιότερα από μία ημέρα",
      "mark.week": "Παλαιότερα από μία εβδομάδα", "mark.done": "{n} σημειώθηκαν ως διαβασμένα.", "mark.undo": "Αναίρεση",
      "set.title": "Ρυθμίσεις", "set.refresh": "Έλεγχος για νέα άρθρα", "set.r0": "Μόνο όταν το ζητώ",
      "set.r15": "Κάθε 15 λεπτά", "set.r30": "Κάθε 30 λεπτά", "set.r60": "Κάθε ώρα", "set.r180": "Κάθε 3 ώρες",
      "set.img": "Εμφάνιση εικόνων στα άρθρα", "set.scroll": "Σήμανση ως διαβασμένα με την κύλιση της λίστας",
      "set.sort": "Σειρά", "set.new": "Πρώτα τα νεότερα", "set.old": "Πρώτα τα παλαιότερα",
      "set.font": "Μέγεθος κειμένου", "set.f1": "Μικρό", "set.f2": "Κανονικό", "set.f3": "Μεγάλο",
      "set.relay": "Διεύθυνση relay", "set.relayHint": "Το relay του orOS (https://…) διαβάζει feeds από sites που δεν το επιτρέπουν απευθείας. Περνά το feed και δεν κρατά τίποτα.",
      "set.relayOwn": "Χρησιμοποιεί τον relay του orOS που όρισες: {url}.", "set.relayNone": "Δεν έχεις ορίσει δικό σου relay, οπότε οι ροές που μπλοκάρει ένα site περιμένουν (τα feeds των δημιουργών του orOS έρχονται πάντα μέσω του relay του orOS).", "set.relayGo": "Αλλαγή στις Ρυθμίσεις",
      "set.opml": "Μεταφορά από ή προς άλλο πρόγραμμα", "set.import": "Εισαγωγή OPML", "set.export": "Εξαγωγή OPML",
      "set.keep": "Τα άρθρα μένουν σε αυτή τη συσκευή 60 ημέρες (έως 200 ανά feed). Όσα έχουν αστέρι ή είναι «Για αργότερα» μένουν για πάντα, σε κάθε συσκευή.",
      "opml.none": "Δεν υπάρχουν feeds σε αυτό το αρχείο.", "opml.bad": "Δεν είναι αρχείο OPML.",
      "yt.btn": "Συνδρομές YouTube", "yt.title": "Εισαγωγή συνδρομών YouTube",
      "yt.text": "Συνδέεσαι μία φορά στη Google: το orOS διαβάζει τα κανάλια στα οποία είσαι συνδρομητής και η πρόσβαση επιστρέφεται αμέσως. Κάθε κανάλι γίνεται εδώ το δημόσιο feed βίντεό του, χωρίς λογαριασμό Google από εκεί και πέρα. Δεν κρατιέται τίποτα και δεν αλλάζει τίποτα στο YouTube.",
      "yt.wait": "Αναμονή για το παράθυρο σύνδεσης της Google…", "yt.read": "Ανάγνωση συνδρομών… {n}",
      "yt.pick": "Κανάλια", "yt.sum": "{n} νέα · {have} ήδη στις συνδρομές",
      "yt.folder": "Σε φάκελο με όνομα «YouTube»", "yt.all": "Όλα", "yt.none": "Κανένα",
      "yt.empty": "Δεν υπάρχουν συνδρομές σε αυτόν τον λογαριασμό YouTube.", "yt.nothing": "Τίποτα νέο: ακολουθείς ήδη εδώ αυτά τα κανάλια.",
      "yt.own": "Για δικό σου αναγνωριστικό εφαρμογής Google, όρισέ το στις Επαφές › Από λογαριασμό.",
      "yt.go": "Εγγραφή ({n})", "yt.undone": "Η εισαγωγή αναιρέθηκε.",
      "dlg.save": "Αποθήκευση", "dlg.cancel": "Άκυρο", "dlg.close": "Κλείσιμο", "dlg.ok": "OK", "dlg.delete": "Διαγραφή",
      "toast.copied": "Ο σύνδεσμος αντιγράφηκε.", "toast.updated": "Όλα ενημερωμένα.", "toast.storage": "Ο χώρος γέμισε: η αλλαγή δεν αποθηκεύτηκε.",
      "toast.saveFail": "Το αρχείο δεν αποθηκεύτηκε.",
      "err.offline": "Δεν υπάρχει σύνδεση.", "err.cors": "Αυτό το site δεν επιτρέπει απευθείας ανάγνωση: χρειάζεται το relay.",
      "err.norelay": "Αυτό το site χρειάζεται το relay. Βάλε τη διεύθυνσή του στις Ρυθμίσεις.",
      "err.network": "Το site δεν απάντησε.", "err.timeout": "Το site άργησε πολύ να απαντήσει.",
      "err.http": "Το site απάντησε με σφάλμα ({code}).", "err.gone": "Το feed δεν υπάρχει πια ({code}).",
      "err.notfeed": "Η διεύθυνση δεν έχει feed.", "err.relay": "Το relay δεν απάντησε σωστά.",
      "err.rate": "Πάρα πολλά αιτήματα: νέα προσπάθεια αργότερα.", "err.too-big": "Το feed είναι πολύ μεγάλο.",
      "err.host": "Αυτή η διεύθυνση δεν επιτρέπεται.", "err.type": "Η διεύθυνση έχει αρχείο, όχι feed.",
      "err.budget": "Νέα προσπάθεια σε λίγο.", "err.origin": "Το relay δεν δέχεται αυτή τη σελίδα (ALLOWED_ORIGINS).",
      "side.tags": "Ετικέτες", "side.watch": "Παρακολούθηση",
      "btn.search": "Αναζήτηση", "btn.view": "Εμφάνιση λίστας: {name}", "view.list": "Λίστα", "view.cards": "Κάρτες", "view.mag": "Περιοδικό",
      "search.ph": "Αναζήτηση στα άρθρα", "search.here": "Εδώ", "search.all": "Παντού", "search.none": "Δεν βρέθηκε τίποτα.",
      "search.text": "Ψάχνω και στο κείμενο των άρθρων…", "search.watch": "Παρακολούθηση αυτών των λέξεων", "search.close": "Κλείσιμο αναζήτησης",
      "search.count": "βρέθηκαν {n}", "search.title": "Αναζήτηση",
      "read.tags": "Ετικέτες", "read.full": "Ολόκληρο το άρθρο", "read.feedText": "Κείμενο από το feed",
      "full.loading": "Φορτώνω ολόκληρο το άρθρο…", "full.none": "Δεν βρέθηκε το κείμενο του άρθρου στη σελίδα του.",
      "full.err": "Δεν φορτώθηκε ολόκληρο το άρθρο. {why}", "full.always": "Πάντα για αυτό το feed",
      "tags.title": "Ετικέτες", "tags.new": "Νέα ετικέτα", "tags.add": "Προσθήκη", "tags.none": "Δεν υπάρχουν ετικέτες: γράψε ένα όνομα για να φτιάξεις μία.",
      "tags.limit": "Οι ετικέτες είναι πάρα πολλές.", "tag.title": "Ετικέτα", "tag.del": "Διαγραφή ετικέτας",
      "tag.delQ": "Διαγραφή της ετικέτας {name}; Τα άρθρα κρατούν το αστέρι και το «Για αργότερα».",
      "list.emptyTag": "Κανένα άρθρο με αυτή την ετικέτα.", "list.emptyWatch": "Κανένα άρθρο με αυτές τις λέξεις ακόμη.",
      "rules.title": "Κανόνες και λέξεις παρακολούθησης",
      "rules.hint": "Ένας κανόνας δουλεύει στα νέα άρθρα όταν φτάνουν, σε κάθε συσκευή. Μια λέξη παρακολούθησης σου δίνει μια λίστα στο πλάι.",
      "rules.none": "Δεν υπάρχουν κανόνες.", "rules.new": "Νέος κανόνας",
      "rule.title": "Κανόνας", "rule.name": "Όνομα (προαιρετικό)", "rule.q": "Λέξεις",
      "rule.qHint": "Πρέπει να υπάρχουν όλες οι λέξεις· αρκεί και κομμάτι λέξης (το σεισμ βρίσκει το σεισμός). Τα \"εισαγωγικά\" κρατούν μια φράση μαζί, το -λέξη αφήνει έξω άρθρα.",
      "rule.in": "Αναζήτηση σε", "rule.inTitle": "Τον τίτλο", "rule.inAll": "Τον τίτλο και το κείμενο",
      "rule.scope": "Feeds", "rule.scopeAll": "Όλα τα feeds", "rule.act": "Και μετά",
      "rule.actNone": "Τίποτα: μόνο παρακολούθηση", "rule.actRead": "Σήμανση ως διαβασμένο (σίγαση)", "rule.actStar": "Αστέρι",
      "rule.actLater": "Στα «Για αργότερα»", "rule.actTag": "Ετικέτα", "rule.list": "Εμφάνιση ως λίστα στο πλάι",
      "rule.del": "Διαγραφή κανόνα", "rule.delQ": "Διαγραφή του κανόνα {name};", "rule.needQ": "Γράψε τουλάχιστον μία λέξη.",
      "rule.needTag": "Διάλεξε ή φτιάξε μια ετικέτα.", "rule.limit": "Οι κανόνες είναι πάρα πολλοί.", "rule.listed": "λίστα",
      "set.view": "Εμφάνιση λίστας", "set.dedup": "Ένα άρθρο που έχουν δύο feeds να φαίνεται μία φορά",
      "set.width": "Πλάτος κειμένου", "set.w1": "Στενό", "set.w2": "Κανονικό", "set.w3": "Φαρδύ",
      "set.more": "Περισσότερα", "set.rules": "Κανόνες και λέξεις παρακολούθησης", "set.stats": "Στατιστικά",
      "set.starter": "Προσθήκη των feeds των δημιουργών του orOS", "set.starterDone": "Προστέθηκαν {n} feeds στο «{name}».", "set.starterNone": "Όλα τα feeds των δημιουργών του orOS είναι ήδη εδώ.",
      "feed.full": "Φόρτωση ολόκληρου του άρθρου όταν το ανοίγω", "feed.stats": "Περίπου {n} άρθρα την εβδομάδα · τελευταίο {when}",
      "feed.statsNone": "Δεν υπάρχουν άρθρα σε αυτή τη συσκευή ακόμη.", "feed.quiet": "Τίποτα καινούριο εδώ και έξι μήνες.",
      "feed.broken": "Αποτυγχάνει εδώ και μία εβδομάδα.",
      "stats.title": "Στατιστικά", "stats.feed": "Feed", "stats.week": "Την εβδομάδα", "stats.last": "Τελευταίο", "stats.state": "Κατάσταση",
      "stats.ok": "Εντάξει", "stats.quiet": "Σιωπηλό", "stats.broken": "Σφάλμα",
      "stats.sum": "{feeds} feeds · περίπου {week} άρθρα την εβδομάδα · {unread} αδιάβαστα",
      "when.now": "μόλις τώρα", "when.min": "πριν {n} λεπ.", "when.hour": "πριν {n} ώρ.", "when.yday": "χθες",
      "mailf.btn": "Ενημερωτικά από την Αλληλογραφία", "mailf.title": "Ενημερωτικά από την Αλληλογραφία",
      "mailf.hint": "Διάλεξε έναν φάκελο της Αλληλογραφίας, για παράδειγμα εκείνον όπου ένας κανόνας βάζει τα ενημερωτικά σου. Τα μηνύματά του εμφανίζονται εδώ ως άρθρα, χωρίς εικόνες. Ο Αναγνώστης διαβάζει μόνο ό,τι κρατά η Αλληλογραφία σε αυτή τη συσκευή και δεν στέλνει τίποτα πουθενά.",
      "mailf.loading": "Κοιτάζω τους φακέλους της Αλληλογραφίας…", "mailf.pick": "Φάκελοι της Αλληλογραφίας σε αυτή τη συσκευή",
      "mailf.none": "Δεν υπάρχουν ακόμη φάκελοι της Αλληλογραφίας σε αυτή τη συσκευή. Πρόσθεσε τον λογαριασμό σου στην Αλληλογραφία και άνοιξε εκεί τον φάκελο μία φορά.",
      "mailf.openMail": "Άνοιγμα Αλληλογραφίας", "mailf.folder": "Φάκελος αλληλογραφίας", "mailf.noSubject": "(χωρίς θέμα)",
      "mailf.nobody": "Αυτό το μήνυμα δεν υπάρχει ακόμη σε αυτή τη συσκευή. Άνοιξέ το μία φορά στην Αλληλογραφία και θα φαίνεται κι εδώ.",
      "mailf.open": "Άνοιγμα στην Αλληλογραφία", "mailf.note": "Ο Αναγνώστης δείχνει τα μηνύματα που έχει η Αλληλογραφία σε αυτή τη συσκευή. Άνοιξε τον φάκελο στην Αλληλογραφία για να έρθουν τα νέα.",
      "err.nomail": "Η Αλληλογραφία δεν έχει αντίγραφο αυτού του φακέλου σε αυτή τη συσκευή. Άνοιξε τον φάκελο εκεί μία φορά.",
      "tr.btn": "Μετάφραση", "tr.none": "Δεν υπάρχει ακόμη κείμενο για μετάφραση.", "tr.fail": "Ο μεταφραστής δεν φορτώθηκε.",
      "ai.sum": "Περίληψη", "ai.sumTitle": "Περίληψη", "ai.asking": "Ρωτάω το {name}…", "ai.stop": "Διακοπή",
      "ai.again": "Ξανά", "ai.copy": "Αντιγραφή", "ai.copied": "Η περίληψη αντιγράφηκε.", "ai.hide": "Απόκρυψη της περίληψης", "ai.empty": "Η απάντηση ήταν κενή. Δοκίμασε ξανά.",
      "ai.sent": "Μόνο αυτό το άρθρο πήγε στο {name}, απευθείας από αυτή τη συσκευή.",
      "ai.nothing": "Δεν υπάρχει ακόμη κείμενο για περίληψη.",
      "ai.none": "Οι περιλήψεις χρησιμοποιούν το AI που έχεις ρυθμίσει στον Βοηθό: δικό σου κλειδί (Claude, ChatGPT, Gemini…), διακομιστή στον υπολογιστή σου ή το μοντέλο του browser. Δεν έχει ρυθμιστεί ακόμη τίποτα σε αυτή τη συσκευή.",
      "ai.noneBtn": "Ρύθμιση στον Βοηθό", "ai.noAssistant": "Χρειάζεται η εφαρμογή Βοηθός.",
      "ai.noKey": "Δεν υπάρχει κλειδί για το {name} σε αυτή τη συσκευή. Πρόσθεσέ το στον Βοηθό.",
      "ai.err": "Το {name} δεν απάντησε: {why}", "ai.whyNet": "δεν υπάρχει σύνδεση", "ai.whyBuiltin": "το μοντέλο του browser δεν είναι διαθέσιμο",
      "imp.btn": "Από FreshRSS ή Miniflux…", "imp.title": "Εισαγωγή από FreshRSS ή Miniflux",
      "imp.service": "Το πρόγραμμά σου", "imp.server": "Διεύθυνση διακομιστή", "imp.serverPh": "π.χ. rss.example.com",
      "imp.user": "Όνομα χρήστη", "imp.pass": "Κωδικός API", "imp.passHint": "FreshRSS: ορίζεται στις Ρυθμίσεις › Προφίλ › Διαχείριση API.",
      "imp.token": "Κλειδί API", "imp.tokenHint": "Miniflux: φτιάξε ένα στις Ρυθμίσεις › Κλειδιά API.",
      "imp.what": "Μεταφορά", "imp.subs": "Συνδρομές και φάκελοι", "imp.starred": "Άρθρα με αστέρι", "imp.read": "Τι έχω διαβάσει",
      "imp.privacy": "Ο κωδικός ή το κλειδί σου χρησιμοποιείται μόνο για αυτή την εισαγωγή και δεν κρατιέται. Τα αιτήματα πηγαίνουν απευθείας από αυτή τη συσκευή στον διακομιστή σου.",
      "imp.go": "Εισαγωγή", "imp.connecting": "Σύνδεση με τον διακομιστή σου…", "imp.loading": "Φόρτωση των feeds…",
      "imp.done": "{feeds} νέες συνδρομές, {starred} άρθρα με αστέρι, {read} άρθρα σημειώθηκαν ως διαβασμένα.",
      "imp.partial": "Τα αδιάβαστα ήταν πάρα πολλά για να μεταφερθεί τι έχεις διαβάσει· αυτό το κομμάτι παραλείφθηκε.",
      "imp.readLater": "Όσα feeds δεν φορτώθηκαν τώρα κρατούν τα άρθρα τους αδιάβαστα.",
      "imp.cors": "Ο διακομιστής σου δεν επιτρέπει σε σελίδα του browser να συνδεθεί (CORS) ή δεν είναι σε https. Κάνε εξαγωγή των συνδρομών (OPML) και των άρθρων με αστέρι (JSON) από το πρόγραμμά σου και φέρε εδώ αυτά τα αρχεία.",
      "imp.auth": "Ο διακομιστής δεν δέχτηκε το όνομα χρήστη, τον κωδικό ή το κλειδί.",
      "imp.notfound": "Δεν υπάρχει API του FreshRSS ή του Miniflux σε αυτή τη διεύθυνση.", "imp.bad": "Έλεγξε τη διεύθυνση και τα στοιχεία.",
      "imp.http": "Ο διακομιστής απάντησε με σφάλμα ({code}).", "imp.timeout": "Ο διακομιστής άργησε πολύ να απαντήσει.",
      "imp.offline": "Δεν υπάρχει σύνδεση.",
      "imp.file": "Εισαγωγή άρθρων με αστέρι (JSON)", "imp.badFile": "Δεν είναι αρχείο άρθρων με αστέρι (Google Reader JSON ή Miniflux).",
      "imp.fileDone": "Εισήχθησαν {n} άρθρα με αστέρι.", "imp.fileNone": "Δεν υπάρχουν νέα άρθρα με αστέρι σε αυτό το αρχείο.",
      "wel.mail": "Ενημερωτικά από την Αλληλογραφία", "wel.server": "Εισαγωγή από FreshRSS ή Miniflux",
      "set.osave": "Αρχείο orOS (.orosfeeds)", "set.oopen": "Άνοιγμα αρχείου orOS…", "set.ofolder": "Αποσυμπιεσμένος φάκελος orOS…"
    }
  };
  // SUGGEST-1: the suggested sources' texts live with the catalogue.
  var XP = window.orosFeedsCatalog || null;
  if (XP) ["en", "el"].forEach(function (l) {
    Object.keys(XP.STRINGS[l]).forEach(function (k) { if (!(k in STRINGS[l])) STRINGS[l][k] = XP.STRINGS[l][k]; });
  });
  if (window.orosI18n) window.orosI18n.table(STRINGS, "feeds", LANG);

  var UI = {
    menu: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/></svg>',
    back: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>',
    refresh: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>',
    gear: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    check: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="2 12 7 17 12 12"/><polyline points="10 15 12 17 22 7"/></svg>',
    dots: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
    star: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    starOn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    clock: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    clockOn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="var(--panel-bg)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    dot: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="7"/></svg>',
    dotOn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="7"/></svg>',
    listen: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1v-6h3zM3 19a2 2 0 0 0 2 2h1v-6H3z"/></svg>',
    ext: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>',
    link: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
    chev: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
    all: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1.5" fill="currentColor"/></svg>',
    warn: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="12" y1="7" x2="12" y2="13"/><line x1="12" y1="17" x2="12" y2="17.01"/><circle cx="12" cy="12" r="10"/></svg>',
    search: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
    close: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>',
    tag: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>',
    tagOn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><circle cx="7" cy="7" r="1.5" fill="var(--panel-bg)" stroke="none"/></svg>',
    doc: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="16" y2="17"/></svg>',
    eye: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
    vlist: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>',
    vcards: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
    vmag: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="8" height="7" rx="1"/><line x1="14" y1="5" x2="21" y2="5"/><line x1="14" y1="9" x2="21" y2="9"/><rect x="3" y="14" width="8" height="7" rx="1"/><line x1="14" y1="15" x2="21" y2="15"/><line x1="14" y1="19" x2="21" y2="19"/></svg>',
    lang: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h8M8 3v2M5.5 5c.8 3 2.8 5.3 5.5 6.5M10.5 5c-.9 3.4-3 6-6.5 7.5"/><path d="M12 21l4-9 4 9M13.5 18h5"/></svg>',
    spark: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>',
    mail: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><polyline points="22 6 12 13 2 6"/></svg>',
    send: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.6" y1="13.5" x2="15.4" y2="17.5"/><line x1="15.4" y1="6.5" x2="8.6" y2="10.5"/></svg>',
    big: '<svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1.5" fill="currentColor"/></svg>'
  };

  function t(key, params) {
    var s = (STRINGS[LANG] && STRINGS[LANG][key]) || STRINGS.en[key] || key;
    if (params) {
      Object.keys(params).forEach(function (k) {
        s = s.split("{" + k + "}").join(String(params[k]));
      });
    }
    return s;
  }
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function svgBtn(cls, svg, label) {
    var b = el("button", cls);
    b.type = "button";
    b.innerHTML = svg;   // constant markup from UI only
    b.setAttribute("aria-label", label);
    b.title = label;
    return b;
  }
  function locale() { return window.orosI18n ? window.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB"); }
  function ago(ms) {
    if (!ms) return "";
    var d = Date.now() - ms;
    if (d < 60000) return t("when.now");
    if (d < 3600000) return t("when.min", { n: Math.floor(d / 60000) });
    if (d < 24 * 3600000 && new Date(ms).getDate() === new Date().getDate()) return t("when.hour", { n: Math.floor(d / 3600000) });
    var y = new Date(); y.setDate(y.getDate() - 1);
    if (new Date(ms).toDateString() === y.toDateString()) return t("when.yday");
    var opts = { day: "numeric", month: "short" };
    if (new Date(ms).getFullYear() !== new Date().getFullYear()) opts.year = "numeric";
    return new Date(ms).toLocaleDateString(locale(), opts);
  }
  function fullDate(ms) {
    if (!ms) return "";
    return new Date(ms).toLocaleString(locale(), { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }
  function fmtSize(n) {
    if (!(n > 0)) return "";
    if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + " KB";
    return (n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0) + " MB";
  }
  function fmtNum(n) { return Number(n).toLocaleString(locale(), { maximumFractionDigits: 1 }); }
  function hue(s) {
    var h = 0;
    s = String(s || "");
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return h;
  }
  function letter(s) {
    var m = /[\p{L}\p{N}]/u.exec(String(s || ""));
    return m ? m[0].toUpperCase() : "#";
  }
  function avatar(feed, cls) {
    var av = el("span", "fav" + (cls ? " " + cls : ""), letter(feed ? feed.title : ""));
    av.style.background = "hsl(" + hue(feed ? feed.id : "") + " 42% 40%)";
    av.setAttribute("aria-hidden", "true");
    return av;
  }

  // BOOT MARKER
  (function () {
    var m = ((document.currentScript && document.currentScript.src) || "").match(/[?&]v=([^&#]+)/);
    document.documentElement.lang = LANG;
    console.log("feeds.js v" + (m ? m[1] : "?") + " boot");
  })();

  // ---------- 2. Data, prefs, feed state ----------
  var data = C.emptyData();
  var prefs = { sel: "all", unread: 1, font: 2, width: 2, closed: {} };
  var fstate = {};          // feedId -> { next, fails, err, code, via, ok, ttl, etag, lm }
  var heads = {};           // itemId -> head (all articles on this device)
  var view = "list";
  var openItem = null;      // { id, feed, head, saved, body, loading, err, imgOnce }
  var shown = PAGE;
  var sticky = {};          // read while this list is open: stay visible
  var busy = 0;             // feeds being fetched
  var undo = null;
  var search = null;        // { q, pq, all, hits: { id: 1 } | null (text scan running), token }

  function now() { return Date.now(); }

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      data = raw ? C.merge(JSON.parse(raw), null) : C.emptyData();
    } catch (e) { data = C.emptyData(); }
  }
  // STRUCT-4: Feeds' own relay field went; an address set here moves to
  // the one orOS relay (when none is set there yet) and leaves Feeds.
  function moveRelay() {
    var v = C.setting(data, "relay");
    if (!v) return;
    var R = null;
    try { R = window.parent !== window && window.parent.orosRelay; } catch (e) {}
    if (!R || typeof R.set !== "function") return;
    if (!R.own() && !R.set(v)) return;
    if (C.putSetting(data, "relay", "", now())) saveData();
  }
  function saveData() {
    data = C.merge(data, null);   // canonical (R26)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      showToast(t("toast.storage"));
      return;
    }
    if (window.__orosSyncApi) window.__orosSyncApi.dirty();
  }
  function loadPrefs() {
    try {
      var p = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
      if (p && typeof p === "object") {
        if (typeof p.sel === "string" && /^(all|star|later|f:f[a-z0-9]+|d:d[a-z0-9]+|t:t[a-z0-9]+|r:r[a-z0-9]+)$/.test(p.sel)) prefs.sel = p.sel;
        prefs.unread = p.unread === 0 ? 0 : 1;
        prefs.font = p.font === 1 || p.font === 3 ? p.font : 2;
        prefs.width = p.width === 1 || p.width === 3 ? p.width : 2;
        prefs.trt = p.trt === 1 ? 1 : 0;   // R6: translate titles (this device)
        if (p.xpFolders === 0) prefs.xpFolders = 0;   // SUGGEST-1: a folder per tab (this device)
        if (typeof p.xpTab === "string" && /^[a-z-]{2,20}$/.test(p.xpTab)) prefs.xpTab = p.xpTab;
        if (p.closed && typeof p.closed === "object") Object.keys(p.closed).forEach(function (k) { if (/^d[a-z0-9]+$/.test(k)) prefs.closed[k] = 1; });
      }
    } catch (e) {}
  }
  function savePrefs() { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) {} }
  function loadState() {
    try {
      var s = JSON.parse(localStorage.getItem(STATE_KEY) || "null");
      if (s && typeof s === "object") fstate = s;
    } catch (e) { fstate = {}; }
  }
  var stateTimer = null;
  function saveState() {
    clearTimeout(stateTimer);
    stateTimer = setTimeout(function () {
      Object.keys(fstate).forEach(function (id) { if (!C.feedById(data, id)) delete fstate[id]; });
      try { localStorage.setItem(STATE_KEY, JSON.stringify(fstate)); } catch (e) {}
    }, 300);
  }
  function st(id) { return fstate[id] || (fstate[id] = { next: 0, fails: 0, err: "", via: "" }); }

  function relayUrl() { return F.relayUrl({ relay: C.setting(data, "relay") || DEFAULT_RELAY }); }
  function imagesFor(feed) {
    if (feed && (feed.img === 0 || feed.img === 1)) return feed.img === 1;
    if (C.isMailFeed(feed)) return false;      // a newsletter's pictures tell the sender you read it
    return C.setting(data, "img") === 1;
  }

  // ---------- 3. Device store (IndexedDB) ----------
  var dbPromise = null;
  function db() {
    if (!dbPromise) {
      dbPromise = new Promise(function (resolve, reject) {
        var req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = function () {
          var d = req.result;
          if (!d.objectStoreNames.contains("heads")) d.createObjectStore("heads", { keyPath: "id" }).createIndex("feed", "feed");
          if (!d.objectStoreNames.contains("bodies")) d.createObjectStore("bodies", { keyPath: "id" });
        };
        req.onsuccess = function () {
          var d = req.result;
          d.onversionchange = function () { d.close(); dbPromise = null; };   // factory reset can delete it
          resolve(d);
        };
        req.onerror = function () { reject(req.error); };
        req.onblocked = function () { reject(new Error("blocked")); };
      });
      dbPromise.catch(function () { dbPromise = null; });
    }
    return dbPromise;
  }
  function tx(stores, mode, fn) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var x = d.transaction(stores, mode);
        var res;
        var r = fn(x);
        if (r) r.onsuccess = function () { res = r.result; };
        x.oncomplete = function () { resolve(res); };
        x.onerror = function () { reject(x.error); };
        x.onabort = function () { reject(x.error); };
      });
    });
  }
  // Fills the in-memory map once at boot; every refresh waits for it
  // (a refresh that stored articles first would otherwise be lost).
  var headsReady = null;
  function loadHeads() {
    if (!headsReady) {
      headsReady = tx(["heads"], "readonly", function (x) { return x.objectStore("heads").getAll(); }).then(function (list) {
        (list || []).forEach(function (h) { if (h && h.id && h.feed && !heads[h.id]) heads[h.id] = h; });
      }).catch(function () {});
    }
    return headsReady;
  }
  function getBody(id) {
    return tx(["bodies"], "readonly", function (x) { return x.objectStore("bodies").get(id); })
      .then(function (r) { return r || null; }, function () { return null; });
  }
  // The full article (phase 2) lives next to the feed's text, under
  // "x" + id, so a refresh that rewrites the feed's text keeps it.
  function fullKey(id) { return "x" + id; }
  function putBody(b) {
    return tx(["bodies"], "readwrite", function (x) { x.objectStore("bodies").put(b); }).catch(function () {});
  }
  function dropFeedArticles(fid) {
    var ids = Object.keys(heads).filter(function (id) { return heads[id].feed === fid; });
    ids.forEach(function (id) { delete heads[id]; });
    return tx(["heads", "bodies"], "readwrite", function (x) {
      var hs = x.objectStore("heads"), bs = x.objectStore("bodies");
      ids.forEach(function (id) { hs.delete(id); bs.delete(id); bs.delete(fullKey(id)); });
    }).catch(function () {});
  }

  // Merge a fetched feed into the store; prune what is old.
  function storeItems(feed, parsed) {
    var t0 = now();
    var present = {}, puts = [], bodies = [], ruled = false, notes = [], evs = [];
    var first = !Object.keys(heads).some(function (id) { return heads[id].feed === feed.id; });
    var wantNote = feed.notify === 1 || data.rules.some(function (r) { return r.notify; });
    var mailFeed = C.isMailFeed(feed);
    parsed.items.forEach(function (it) {
      var id = C.itemId(feed.id, it.key);
      present[id] = 1;
      var old = heads[id];
      // A newsletter whose body Mail no longer keeps: the copy stored here stays.
      if (it.nobody && old && !old.nobody) return;
      var h = {
        id: id, feed: feed.id, title: it.title, link: it.link,
        date: it.date || (old ? old.date : t0), seen: old ? old.seen : t0,
        author: it.author, snip: it.snip, img: it.img || "", enc: it.enc || null
      };
      if (it.mt) h.mt = it.mt;            // where it lives in Mail (device-local, like the head)
      if (it.nobody) h.nobody = 1;
      var same = old && old.title === h.title && old.snip === h.snip && old.link === h.link && old.img === h.img &&
                 old.date === h.date && JSON.stringify(old.enc) === JSON.stringify(h.enc) && !old.nobody === !h.nobody;
      heads[id] = h;
      if (!same) { puts.push(h); bodies.push({ id: id, html: it.html, base: it.link || feed.site || (mailFeed ? "" : feed.url) }); }
      // R6: Automations' "new article" event; not the first fetch of a
      // feed (its whole back list) and not old articles a feed re-sends
      if (!old && !first && evs.length < EV_MAX && h.date >= t0 - 3 * DAY) evs.push(h);
      if (!old && (data.rules.length || wantNote)) {          // rules + notifications: new articles only
        var text = C.textOf(it.html);
        if (data.rules.length && applyRules(h, text)) ruled = true;
        var lab = wantNote ? C.notifyFor(data, h, text, t0, first) : "";
        if (lab) notes.push({ h: h, label: lab });
      }
    });
    if (ruled) saveData();
    if (notes.length) notifyNew(notes);
    if (evs.length) emitNew(feed, evs);
    var mine = Object.keys(heads).filter(function (id) { return heads[id].feed === feed.id; })
      .map(function (id) { return heads[id]; })
      .sort(function (a, b) { return (b.date - a.date) || (a.id < b.id ? -1 : 1); });
    var cutoff = t0 - C.KEEP_DAYS * DAY, drop = [];
    mine.forEach(function (h, i) {
      if (present[h.id]) return;
      if (i >= KEEP_PER_FEED || h.date < cutoff) drop.push(h.id);
    });
    drop.forEach(function (id) { delete heads[id]; });
    if (!puts.length && !drop.length) return Promise.resolve(0);
    return tx(["heads", "bodies"], "readwrite", function (x) {
      var hs = x.objectStore("heads"), bs = x.objectStore("bodies");
      puts.forEach(function (h) { hs.put(h); });
      bodies.forEach(function (b) { bs.put(b); });
      drop.forEach(function (id) { hs.delete(id); bs.delete(id); bs.delete(fullKey(id)); });
    }).then(function () { return puts.length; }, function () { return puts.length; });
  }

  // A new article meets the rules (core.js §8).
  function applyRules(h, text) {
    var acts = C.ruleActions(data, h, text);
    var ch = false;
    if (acts.read && C.applyRuleRead(data, h)) ch = true;
    if (C.applyRuleSave(data, h, acts, text.slice(0, 2000))) ch = true;
    return ch;
  }

  // New articles for the shell's notifications (bell + toast). One per
  // article, keyed by its id: two devices that fetch the same article
  // write the same key, so the synced inbox shows it once. At most
  // NOTE_MAX per fetch; the rest wait in the lists.
  var NOTE_MAX = 5;
  // R6 (READER-R6): Automations' feeds.new, one signal per article; the
  // key is the article's id, so devices that fetch the same article
  // name the same run and the synced inbox runs it once (AUTO-3).
  var EV_MAX = 20;
  function emitNew(feed, list) {
    var ev = null;
    try { ev = window.parent && window.parent !== window ? window.parent.orosEvents : null; } catch (e) {}
    if (!ev || typeof ev.emit !== "function") return;
    list.forEach(function (h) {
      var said = ((feed.title || "") + " · " + (h.title || "")).slice(0, 300);
      setTimeout(function () { try { ev.emit("feeds.new", "feeds:" + h.id, said); } catch (e) {} }, 0);
    });
  }
  function notifyNew(list) {
    var n = null;
    try { n = window.parent && window.parent !== window ? window.parent.orosNotifs : null; } catch (e) {}
    if (!n || typeof n.emit !== "function") return;
    list.slice(0, NOTE_MAX).forEach(function (x) {
      try {
        n.emit({ ns: "feeds", type: "article", key: "i:" + x.h.id, title: x.label, body: x.h.title || "",
                 deepLink: "feeds:item:" + x.h.id, ttlDays: 3 });
      } catch (e) {}
    });
  }

  // ---------- 4. Network: direct + relay ----------
  function FeedError(code, extra) { this.code = code; this.extra = extra || ""; }
  function errText(e) {
    var code = e && e.code ? e.code : "network";
    var s = t("err." + code, { code: (e && e.extra) || "" });
    return s === "err." + code ? t("err.network") : s;
  }

  // GETs: feeds/fetch.js (shared with Podcasts). Same error codes.
  function fetchDirect(url) { return F.direct(url, { timeout: CALL_TIMEOUT }); }
  function fetchRelay(reqs) { return F.relay(reqs, { relay: relayUrl, timeout: CALL_TIMEOUT }); }

  // One page for discovery: direct first, then the relay.
  function getPage(url) {
    if (!navigator.onLine) return Promise.reject(new FeedError("offline"));
    return fetchDirect(url).then(function (r) { r.via = "d"; return r; }, function (e) {
      if (e.code !== "cors") throw e;
      return fetchRelay([{ url: url }]).then(function (list) {
        var r = list[0];
        if (r.err) throw new FeedError(r.err);
        r.via = "r";
        return r;
      });
    }).then(function (r) {
      if (r.status === 404 || r.status === 410) throw new FeedError("gone", r.status);
      if (r.status < 200 || r.status >= 300 || !r.bytes) throw new FeedError("http", r.status);
      r.text = C.decodeBytes(r.bytes, r.type);
      return r;
    });
  }

  // ---------- 5. Refresh ----------
  function due(feed, t0) { var s = fstate[feed.id]; return !s || !s.next || s.next <= t0; }

  function settle(feed, ok, e, extra) {
    var s = st(feed.id), t0 = now();
    if (ok) {
      s.fails = 0; s.err = ""; s.code = ""; s.ok = t0; s.since = 0;
    } else {
      if (!s.fails) s.since = t0;
      s.fails = (s.fails || 0) + 1;
      s.err = e.code; s.code = e.extra || "";
    }
    if (extra && extra.ttl !== undefined) s.ttl = extra.ttl;
    var delay = C.nextDelay(C.setting(data, "refresh") || 30, s);
    if (extra && extra.retry) {
      var ra = /^\d+$/.test(extra.retry) ? +extra.retry * 1000 : (Date.parse(extra.retry) - t0);
      if (ra > delay) delay = Math.min(ra, DAY);
    }
    s.next = t0 + delay;
    saveState();
  }

  function absorb(feed, r) {
    var s = st(feed.id);
    if (r.status === 304) { settle(feed, true, null, {}); return Promise.resolve(0); }
    if (r.status === 429 || r.status === 503) { settle(feed, false, new FeedError("rate"), { retry: r.retry }); return Promise.resolve(0); }
    if (r.status === 404 || r.status === 410) { settle(feed, false, new FeedError("gone", r.status)); return Promise.resolve(0); }
    if (r.status < 200 || r.status >= 300 || !r.bytes) { settle(feed, false, new FeedError("http", r.status || "?")); return Promise.resolve(0); }
    // R2: a feed made from a page parses with its own address (the
    // pattern sits in its fragment, which the answer's URL lacks)
    var parsed = C.parseFeed(C.decodeBytes(r.bytes, r.type), C.isPageFeed(feed) ? feed.url : (r.url || feed.url), now());
    if (!parsed) { settle(feed, false, new FeedError("notfeed")); return Promise.resolve(0); }
    if (parsed.kind === "watch") watchStep(feed, parsed);
    if (r.etag !== undefined) { s.etag = r.etag; s.lm = r.lm; }
    if (!feed.site && parsed.site) {
      var f = C.feedById(data, feed.id);
      if (f) { f.site = parsed.site; f.m = Math.max(now(), f.m + 1); saveData(); }
    }
    settle(feed, true, null, { ttl: parsed.ttl || 0 });
    return storeItems(feed, parsed);
  }

  // R2: a watched page is one article per version, saying what changed
  // since the version this device saw last (kept here, never synced).
  function watchStep(feed, parsed) {
    var s = st(feed.id), it = parsed.items[0];
    if (!it) return;
    if (s.wk === it.key) { parsed.items = []; return; }        // the same version: nothing new
    var before = typeof s.wt === "string" ? s.wt : null, now30 = parsed.text.slice(0, 30000);
    var esc = C.escHtml, html = "";
    if (before === null) {
      it.title = t("watch.first", { name: parsed.title || feed.title });
      html = "<p><em>" + esc(t("watch.firstHint")) + "</em></p>" + it.html;
    } else {
      var d = C.pageDiff(before, now30);
      it.title = t("watch.changed", { name: parsed.title || feed.title });
      if (d.added.length) html += "<h3>" + esc(t("watch.added")) + "</h3><ul>" + d.added.map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("") + "</ul>";
      if (d.removed.length) html += "<h3>" + esc(t("watch.removed")) + "</h3><ul>" + d.removed.map(function (l) { return "<li><del>" + esc(l) + "</del></li>"; }).join("") + "</ul>";
      if (!html) html = "<p>" + esc(t("watch.order")) + "</p>";
      it.snip = C.textOf(html).slice(0, 240);
    }
    it.html = html;
    s.wt = now30;
    s.wk = it.key;
    saveState();
  }

  function refresh(ids, manual) {
    return loadHeads().then(function () {
      return refreshMail(ids, manual || !!ids).then(function (n) {
        return refreshNow(ids, manual).then(function (m) { return n + m; });
      });
    });
  }

  // ---------- 5b. Mail folders as feeds ----------
  // Articles of a Mail folder come from Mail's own cache on this
  // device through its read-only bridge (mail/feed.js, loaded on first
  // use with mail/mime.js); no network, so offline too.
  var mailLoading = null;
  function mailBridge() {
    if (window.orosMailFeed) return Promise.resolve(window.orosMailFeed);
    if (!mailLoading) {
      mailLoading = new Promise(function (resolve) {
        var s = document.createElement("script");
        s.src = "../mail/feed.js" + SCRIPT_V;
        s.async = true;
        s.onload = s.onerror = function () { resolve(); };
        document.head.appendChild(s);
      }).then(function () {
        if (!window.orosMailFeed) mailLoading = null;
        return window.orosMailFeed || null;
      });
    }
    return mailLoading;
  }
  var mailBusy = null, mailAt = 0;
  var MAIL_EVERY = 5 * 60000;   // the timer's pace; coming back to the app reads at once
  function refreshMail(ids, force) {
    var list = data.feeds.filter(function (f) { return C.isMailFeed(f) && (!ids || ids.indexOf(f.id) >= 0); });
    if (!list.length) return Promise.resolve(0);
    if (mailBusy) return mailBusy;
    if (force === false && now() - mailAt < MAIL_EVERY) return Promise.resolve(0);
    mailAt = now();
    mailBusy = mailBridge().then(function (B) {
      return list.reduce(function (p, f) {
        return p.then(function (n) {
          var mu = C.parseMailUrl(f.url);
          var got = B && mu ? B.messages(mu.acct, mu.folder).catch(function () { return null; }) : Promise.resolve(null);
          return got.then(function (res) {
            var feed = C.feedById(data, f.id);
            if (!feed) return n;
            if (!res) { settle(feed, false, new FeedError("nomail")); return n; }
            settle(feed, true, null, {});
            return storeItems(feed, S.mailParsed(res, { noSubject: t("mailf.noSubject") })).then(function (k) { return n + k; });
          });
        });
      }, Promise.resolve(0));
    }).then(function (n) {
      mailBusy = null;
      if (n) {
        var oh = openItem && openItem.head, nh = openItem && heads[openItem.id];
        if (oh && oh.nobody && nh && !nh.nobody) openArticle(openItem.id);   // its body came from Mail
        else renderAll();
      }
      return n;
    }, function () { mailBusy = null; return 0; });
    return mailBusy;
  }
  function refreshNow(ids, manual) {
    if (!navigator.onLine) {
      if (manual) showToast(t("err.offline"));
      renderBar();
      return Promise.resolve(0);
    }
    var t0 = now();
    var list = data.feeds.filter(function (f) {
      if (ids && ids.indexOf(f.id) < 0) return false;
      if (C.isMailFeed(f)) return false;    // refreshMail()
      if (manual) return true;
      return due(f, t0);
    });
    if (!list.length) { if (manual) showToast(t("toast.updated")); return Promise.resolve(0); }
    var direct = [], viaRelay = [], added = 0, failed = 0;
    list.forEach(function (f) { (st(f.id).via === "r" ? viaRelay : direct).push(f); });
    busy += list.length;
    renderBar();
    function done(n) { busy = Math.max(0, busy - n); }

    var qi = 0;
    function worker() {
      if (qi >= direct.length) return Promise.resolve();
      var f = direct[qi++];
      return fetchDirect(f.url).then(function (r) {
        st(f.id).via = "d";
        return absorb(f, r).then(function (n) { added += n; done(1); });
      }, function (e) {
        if (e.code === "cors" && relayUrl()) { viaRelay.push(f); return; }
        failed++;
        settle(f, false, relayUrl() || e.code !== "cors" ? e : new FeedError("norelay"));
        if (e.code === "cors") st(f.id).via = "r";   // known now: the relay is the only way
        done(1);
      }).then(worker);
    }
    var ws = [];
    for (var i = 0; i < DIRECT_PAR; i++) ws.push(worker());
    return Promise.all(ws).then(function () {
      var chunks = [];
      for (var j = 0; j < viaRelay.length; j += RELAY_BATCH) chunks.push(viaRelay.slice(j, j + RELAY_BATCH));
      return chunks.reduce(function (p, chunk) {
        return p.then(function () {
          if (!relayUrl()) {
            chunk.forEach(function (f) { failed++; settle(f, false, new FeedError("norelay")); });
            done(chunk.length);
            return;
          }
          var reqs = chunk.map(function (f) {
            var s = st(f.id), q = { url: f.url };
            if (s.etag) q.etag = s.etag;
            if (s.lm) q.lm = s.lm;
            return q;
          });
          return fetchRelay(reqs).then(function (res) {
            return res.reduce(function (pp, r, k) {
              return pp.then(function () {
                var f = chunk[k];
                st(f.id).via = "r";
                if (r.err) {
                  failed++;
                  settle(f, false, new FeedError(r.err === "budget" ? "budget" : r.err));
                  if (r.err === "budget") st(f.id).next = now() + 2 * 60000;
                  return;
                }
                return absorb(f, r).then(function (n) { added += n; });
              });
            }, Promise.resolve()).then(function () { done(chunk.length); });
          }, function (e) {
            chunk.forEach(function (f) { failed++; settle(f, false, e); });
            done(chunk.length);
          });
        });
      }, Promise.resolve());
    }).then(function () {
      busy = Math.max(0, busy);
      if (C.compact) {
        var before = JSON.stringify(data.read);
        C.compact(data, Object.keys(heads).map(function (id) { return heads[id]; }), now());
        if (JSON.stringify(C.merge(data, null).read) !== before) saveData();
      }
      saveState();
      renderAll();
      if (manual && !failed) showToast(t("toast.updated"));
      else if (manual && failed && list.length === 1) showToast(errText({ code: st(list[0].id).err, extra: st(list[0].id).code }));
      return added;
    });
  }

  var tickTimer = null;
  function scheduleTick() {
    clearTimeout(tickTimer);
    tickTimer = setTimeout(function () {
      if (document.visibilityState === "visible" && navigator.onLine && C.setting(data, "refresh") > 0 && !busy) refresh(null, false);
      scheduleTick();
    }, TICK_MS);
  }

  // ---------- 6. Discovery ----------
  // R1: the user's own RSSHub / RSS-Bridge (setting "bridge"): what it
  // is, asked once per address on this device.
  var bridgeKinds = {};
  function bridgeBase() { return C.setting(data, "bridge") || ""; }
  function bridgeKind(base) {
    if (!base) return Promise.reject(new FeedError("nobridge"));
    if (bridgeKinds[base]) return Promise.resolve(bridgeKinds[base]);
    var probe = S.bridgeProbe(base);
    function ask(kind) {
      return getPage(probe[kind]).then(function (r) { return S.bridgeKindOf(kind, r.text); }, function () { return ""; });
    }
    return ask("rsshub").then(function (k) { return k || ask("rssbridge"); }).then(function (k) {
      if (!k) throw new FeedError("bridge");
      bridgeKinds[base] = k;
      return k;
    });
  }
  // page → [{ url, title, tag: "bridge" }] from the bridge
  function bridgeFeeds(pageUrl) {
    var base = bridgeBase();
    return bridgeKind(base).then(function (kind) {
      if (kind === "rssbridge") {
        return getPage(S.rssBridgeFindUrl(base, pageUrl)).then(function (r) { return S.rssBridgeFeeds(base, r.text); }, function () { return []; });
      }
      var x;
      try { x = new URL(C.normUrl(pageUrl)); } catch (e) { return []; }
      var h = S.radarHost(x.hostname);
      function rules(domain, page) {
        return getPage(S.radarRulesUrl(base, domain)).then(function (r) { return S.rsshubFeeds(base, page, r.text); }, function () { return []; });
      }
      return rules(h.domain, x.href).then(function (list) {
        var other = S.RADAR_ALIAS[h.domain];
        if (list.length || !other) return list;
        x.hostname = (h.sub === "." ? "" : h.sub + ".") + other;    // x.com ↔ twitter.com: rules may sit under either
        return rules(other, x.href);
      });
    }).then(function (list) { return list.map(function (c) { return { url: c.url, title: c.title, tag: "bridge" }; }); });
  }
  // What the found entry is, shown beside its name (and in its title
  // for the YouTube playlists, which are all called "Videos").
  var SOCIAL_NAMES = { facebook: "Facebook", instagram: "Instagram", x: "X", threads: "Threads", tiktok: "TikTok", linkedin: "LinkedIn", patreon: "Patreon" };
  function tagText(tag) { var s = t("add.tag." + tag); return s === "add.tag." + tag ? "" : s; }

  // address -> [{ url, title, items, last, parsed, via, have, tag }]
  function discoverFeeds(input) {
    var url = C.normUrl(input);
    if (!url) return Promise.reject(new FeedError("bad"));
    var t0 = now(), found = [], tried = {}, seq = 0;
    var social = S.socialSite(url);
    function verify(cands, max) {
      var list = cands.filter(function (c) { if (tried[c.url]) return false; tried[c.url] = ++seq; return true; }).slice(0, max);
      return Promise.all(list.map(function (c) {
        return getPage(c.url).then(function (r) {
          var p = C.parseFeed(r.text, r.url, t0);
          if (p) add(C.normUrl(r.url) || c.url, p, r.via, c.title, c.tag, tried[c.url]);
        }, function () {});
      })).then(function () {
        // the order the candidates came in (the YouTube channel before
        // its playlists), not the order the answers came back
        found.sort(function (a, b) { return a.ord - b.ord; });
      });
    }
    function add(u, parsed, via, hint, tag, ord) {
      var id = C.feedId(u);
      if (!id || found.some(function (f) { return f.id === id; })) return;
      var last = 0;
      parsed.items.forEach(function (it) { if (it.date > last) last = it.date; });
      var title = parsed.title || hint || C.siteOf(u);
      if (tag === "yt-long" || tag === "yt-shorts") {
        var who = parsed.items.length ? parsed.items[0].author : "";
        title = (who || C.siteOf(u)) + " · " + tagText(tag);
      }
      found.push({ id: id, url: u, title: title.slice(0, 200), items: parsed.items.length, last: last,
                   parsed: parsed, via: via, have: !!C.feedById(data, id), tag: tag || "", ord: ord || 0 });
    }
    function viaBridge() {
      if (found.length || !bridgeBase()) return;
      return bridgeFeeds(url).then(function (cands) { return verify(cands, 6); }, function () {});
    }
    function none(e) {
      if (found.length) return found;
      if (social && !bridgeBase()) throw new FeedError("needbridge", social);
      if (e) throw e;
      return found;
    }
    // Social networks show a sign-in wall, not a page with feeds: only
    // a bridge knows them.
    if (social) return Promise.resolve(viaBridge()).then(function () { return none(null); });
    var rules = C.platformFeeds(url);
    return (rules.length && rules[0].tag === "telegram" ? verify(rules, 2) : Promise.resolve()).then(function () {
      if (found.length) return;
      return getPage(url).then(function (page) {
        var p = C.parseFeed(page.text, page.url, t0);
        if (p) { add(C.normUrl(page.url) || url, p, page.via); return; }
        var yt = /(^|\.)youtube\.com$/i.test(C.siteOf(page.url)) ? C.youtubeChannelIn(page.text) : "";
        var cands = rules.concat(C.platformFeeds(page.url),
          yt ? C.youtubeChannel(yt) : [], C.discover(page.text, page.url));
        return verify(cands, 8).then(function () {
          if (found.length) return;
          return verify(C.guessFeeds(page.url).map(function (u) { return { url: u, title: "" }; }), 12);
        });
      }, function (e) {
        // The page itself is out of reach: platform rules may still know the feed.
        if (!rules.length) throw e;
        return verify(rules, 4).then(function () { if (!found.length) throw e; });
      });
    }).then(function () { return viaBridge(); }, function (e) {
      return Promise.resolve(viaBridge()).then(function () { if (!found.length) throw e; });
    }).then(function () { return none(null); });
  }

  function subscribe(cand, folderId) {
    if (data.feeds.length >= C.MAX_FEEDS) { showToast(t("add.limit")); return Promise.resolve(null); }
    var t0 = now();
    var tomb = data.tombs["f:" + cand.id] || 0;
    var feed = { id: cand.id, url: cand.url, title: cand.title.slice(0, 200), site: cand.parsed ? (cand.parsed.site || "") : "",
                 folder: folderId || "", img: -1, m: Math.max(t0, tomb + 1) };
    var exists = C.feedById(data, cand.id);
    if (exists) return Promise.resolve(exists);
    data.feeds.push(feed);
    saveData();
    feed = C.feedById(data, cand.id);
    var s = st(feed.id);
    s.via = cand.via || "";
    if (cand.parsed) {
      settle(feed, true, null, { ttl: cand.parsed.ttl || 0 });
      if (cand.parsed.kind === "watch") watchStep(feed, cand.parsed);
      return storeItems(feed, cand.parsed).then(function () { return feed; });
    }
    return Promise.resolve(feed);
  }

  // ---------- 7. Counts + selection ----------
  var counts = { all: 0, feed: {}, folder: {}, rule: {}, stats: {} };
  function itemOf(id) { var h = heads[id]; if (h) return h; return C.savedById(data, id); }
  function dedupOn() { return C.setting(data, "dedup") === 1; }
  var dupCache = {};
  function dupOf(it) {
    if (!it.link) return "";
    var k = dupCache[it.link];
    if (k === undefined) k = dupCache[it.link] = C.dupKey(it.link);
    return k;
  }
  function watchRules() { return data.rules.filter(function (r) { return r.list; }); }
  function recount() {
    var list = Object.keys(heads).map(function (id) { return heads[id]; });
    var c = { all: 0, feed: {}, folder: {}, rule: {}, stats: C.allFeedStats(list, now()) };
    var folderOf = {}, seen = {}, dd = dedupOn(), wr = watchRules();
    data.feeds.forEach(function (f) { folderOf[f.id] = f.folder; c.feed[f.id] = 0; });
    wr.forEach(function (r) { c.rule[r.id] = 0; });
    list.forEach(function (h) {
      if (folderOf[h.feed] === undefined || C.isRead(data, h)) return;
      c.feed[h.feed]++;
      var d = folderOf[h.feed];
      if (d) c.folder[d] = (c.folder[d] || 0) + 1;
      wr.forEach(function (r) { if (C.ruleMatches(data, r, h, "")) c.rule[r.id]++; });
      var k = dd ? dupOf(h) : "";
      if (k) { if (seen[k]) return; seen[k] = 1; }
      c.all++;
    });
    counts = c;
    todaySummary(c, wr);
  }
  // R6 (READER-R6): the counts for the Dashboard (feeds/today.js), on
  // this device only; written when they change.
  var TODAY_KEY = "oros-feeds-today", todayLast = "";
  function todaySummary(c, wr) {
    var later = data.items.filter(function (x) { return x.later; }).length;
    var lists = wr.filter(function (r) { return c.rule[r.id] > 0; }).slice(0, 5)
      .map(function (r) { return { id: r.id, name: r.name, n: c.rule[r.id] }; });
    var sig = JSON.stringify([c.all, later, lists]);
    if (sig === todayLast) return;
    todayLast = sig;
    try { localStorage.setItem(TODAY_KEY, JSON.stringify({ v: 1, at: now(), unread: c.all, later: later, lists: lists })); } catch (e) {}
  }
  function selKind() {
    var p = prefs.sel.slice(0, 2);
    return { "f:": "feed", "d:": "folder", "t:": "tag", "r:": "watch" }[p] || prefs.sel;
  }
  function selId() { return prefs.sel.slice(2); }
  function tagById(id) { for (var i = 0; i < data.tags.length; i++) if (data.tags[i].id === id) return data.tags[i]; return null; }
  function ruleById(id) { for (var i = 0; i < data.rules.length; i++) if (data.rules[i].id === id) return data.rules[i]; return null; }
  function validSel() {
    var k = selKind();
    if (k === "feed" && !C.feedById(data, selId())) prefs.sel = "all";
    if (k === "folder" && !C.folderById(data, selId())) prefs.sel = "all";
    if (k === "tag" && !tagById(selId())) prefs.sel = "all";
    if (k === "watch" && !(ruleById(selId()) || {}).list) prefs.sel = "all";
  }
  function selTitle() {
    var k = selKind();
    if (k === "feed") { var f = C.feedById(data, selId()); return f ? f.title : ""; }
    if (k === "folder") { var d = C.folderById(data, selId()); return d ? d.name : ""; }
    if (k === "tag") { var g = tagById(selId()); return g ? g.name : ""; }
    if (k === "watch") { var r = ruleById(selId()); return r ? r.name : ""; }
    return t("sel." + k);
  }
  function savedKind(k) { return k === "star" || k === "later" || k === "tag"; }
  function selUnread() {
    var k = selKind();
    if (k === "all") return counts.all;
    if (k === "feed") return counts.feed[selId()] || 0;
    if (k === "folder") return counts.folder[selId()] || 0;
    if (k === "watch") return counts.rule[selId()] || 0;
    return 0;
  }
  function selFeeds() {
    var k = selKind();
    if (k === "feed") return [selId()];
    if (k === "folder") return data.feeds.filter(function (f) { return f.folder === selId(); }).map(function (f) { return f.id; });
    return data.feeds.map(function (f) { return f.id; });
  }
  // Everything the current selection holds, read or not (search scope).
  function selAll() {
    var k = selKind();
    if (savedKind(k)) {
      return data.items.filter(function (x) {
        return k === "star" ? x.star : (k === "later" ? x.later : x.tags.indexOf(selId()) >= 0);
      }).map(function (x) { return heads[x.id] || x; });
    }
    var set = {};
    selFeeds().forEach(function (id) { set[id] = 1; });
    var r = k === "watch" ? ruleById(selId()) : null;
    var out = Object.keys(heads).map(function (id) { return heads[id]; }).filter(function (h) {
      return set[h.feed] && (!r || C.ruleMatches(data, r, h, ""));
    });
    if (r) {   // saved articles that left the device's store still match
      data.items.forEach(function (x) { if (!heads[x.id] && C.ruleMatches(data, r, x, "")) out.push(x); });
    }
    return out;
  }
  function byDate(order) { return function (a, b) { return order * (a.date - b.date) || (a.id < b.id ? -1 : 1); }; }
  function listItems() {
    if (search && search.q) return searchItems();
    var k = selKind();
    var order = C.setting(data, "sort") === "old" ? 1 : -1;
    var out = selAll();
    if (!savedKind(k)) out = out.filter(function (h) { return !prefs.unread || sticky[h.id] || !C.isRead(data, h); });
    out.sort(byDate(order));
    if (!savedKind(k) && dedupOn()) {
      var seen = {};
      out = out.filter(function (h) {
        var key = dupOf(h);
        if (!key) return true;
        if (seen[key]) return false;
        seen[key] = 1;
        return true;
      });
    }
    return out;
  }
  // Search: title, author and summary at once; the stored text of the
  // articles a moment later (scanBodies).
  function searchItems() {
    var pool;
    if (search.all) {
      pool = Object.keys(heads).map(function (id) { return heads[id]; });
      data.items.forEach(function (x) { if (!heads[x.id]) pool.push(x); });
    } else pool = selAll();
    var hits = search.hits || {};
    return pool.filter(function (h) {
      if (hits[h.id]) return true;
      return C.matchQuery(search.pq, C.fold([h.title, h.author, h.snip !== undefined ? h.snip : h.sum].join(" \n ")));
    }).sort(byDate(-1));
  }
  function scanBodies(my) {
    var hits = {};
    tx(["bodies"], "readonly", function (x) {
      var req = x.objectStore("bodies").openCursor();
      req.onsuccess = function () {
        var cur = req.result;
        if (!cur || !search || search.token !== my) return;
        var b = cur.value, id = b && typeof b.id === "string" ? b.id.replace(/^x/, "") : "";
        if (id && !hits[id] && C.matchQuery(search.pq, C.fold(C.textOf(b.html)))) hits[id] = 1;
        cur["continue"]();
      };
    }).then(function () {
      if (!search || search.token !== my) return;
      search.hits = hits;
      renderList();
    }, function () { if (search && search.token === my) { search.hits = {}; renderList(); } });
  }
  function select(sel) {
    prefs.sel = sel;
    search = null;
    savePrefs();
    sticky = {};
    shown = PAGE;
    openItem = null;
    if (narrow()) setView("list");
    renderAll();
    var lp = $("listp");
    if (lp) lp.scrollTop = 0;
  }

  // ---------- 8. UI: toolbar, side, list ----------
  function narrow() { return window.matchMedia("(max-width: 899px)").matches; }
  function phone() { return window.matchMedia("(max-width: 639px)").matches; }
  function setView(v) {
    view = v;
    document.body.setAttribute("data-view", v);
    $("scrim").hidden = v !== "side";
    renderBar();
  }

  function renderBar() {
    var nav = $("nav-btn");
    var back = phone() && view === "read";
    nav.innerHTML = back ? UI.back : UI.menu;
    nav.setAttribute("aria-label", back ? t("nav.back") : t("nav.side"));
    nav.title = nav.getAttribute("aria-label");
    nav.hidden = !narrow() && !back;
    $("bar-title").textContent = data.feeds.length || data.items.length ? selTitle() : t("app");
    $("refresh-btn").classList.toggle("spin", busy > 0);
    var net = $("net"), msg = "";
    if (!navigator.onLine) msg = t("net.offline");
    else if (!relayUrl() && data.feeds.some(function (f) { var s = fstate[f.id]; return s && s.err === "norelay"; })) msg = t("net.relay");
    net.textContent = msg;
    net.hidden = !msg;
  }

  function sideRow(label, sel, count, lead, err) {
    var b = el("button", "side-row");
    b.type = "button";
    if (prefs.sel === sel) { b.classList.add("on"); b.setAttribute("aria-current", "true"); }
    if (lead) b.appendChild(lead);
    b.appendChild(el("span", "side-name", label));
    if (err) {
      var w = el("span", "side-err");
      w.innerHTML = UI.warn;
      w.title = err;
      w.setAttribute("aria-label", err);
      b.appendChild(w);
    }
    if (count > 0) b.appendChild(el("span", "badge", count > 999 ? "999+" : String(count)));
    b.addEventListener("click", function () { select(sel); });
    return b;
  }
  function icon(svg) { var s = el("span", "side-ic"); s.innerHTML = svg; s.setAttribute("aria-hidden", "true"); return s; }

  function statsOf(fid) { return counts.stats[fid] || { n: 0, week: 0, last: 0 }; }
  function health(f) { return C.feedHealth(statsOf(f.id), fstate[f.id], now()); }
  function feedRow(f) {
    var s = fstate[f.id];
    var err = s && s.err && s.fails >= 2 ? errText({ code: s.err, extra: s.code }) : "";
    var li = el("li");
    var row = sideRow(f.title, "f:" + f.id, counts.feed[f.id] || 0, avatar(f, "sm"), err);
    var hl = health(f);
    if (hl) { row.classList.add("dead"); row.title = t(hl === "quiet" ? "feed.quiet" : "feed.broken"); }
    li.appendChild(row);
    return li;
  }

  function renderSide() {
    var box = $("side-list");
    box.innerHTML = "";
    var top = el("ul", "side-sec");
    [["all", UI.all], ["star", UI.starOn], ["later", UI.clock]].forEach(function (r) {
      var li = el("li");
      li.appendChild(sideRow(t("sel." + r[0]), r[0], r[0] === "all" ? counts.all : 0, icon(r[1])));
      top.appendChild(li);
    });
    box.appendChild(top);
    if (data.feeds.length) box.appendChild(el("div", "side-head", t("side.feeds")));
    var byFolder = {};
    data.feeds.forEach(function (f) {
      var k = f.folder && C.folderById(data, f.folder) ? f.folder : "";
      (byFolder[k] = byFolder[k] || []).push(f);
    });
    function byTitle(a, b) { return a.title.toLowerCase().localeCompare(b.title.toLowerCase(), locale()) || (a.id < b.id ? -1 : 1); }
    C.sortFolders(data.folders).forEach(function (d) {
      var sec = el("div", "folder");
      var head = el("div", "folder-head");
      var closed = !!prefs.closed[d.id];
      var tg = svgBtn("folder-tg" + (closed ? "" : " open"), UI.chev, d.name);
      tg.setAttribute("aria-expanded", closed ? "false" : "true");
      tg.addEventListener("click", function () {
        if (prefs.closed[d.id]) delete prefs.closed[d.id]; else prefs.closed[d.id] = 1;
        savePrefs();
        renderSide();
      });
      head.appendChild(tg);
      head.appendChild(sideRow(d.name, "d:" + d.id, counts.folder[d.id] || 0, null));
      sec.appendChild(head);
      if (!closed) {
        var ul = el("ul", "side-sec in");
        (byFolder[d.id] || []).sort(byTitle).forEach(function (f) { ul.appendChild(feedRow(f)); });
        sec.appendChild(ul);
      }
      box.appendChild(sec);
    });
    var loose = (byFolder[""] || []).sort(byTitle);
    if (loose.length) {
      var ul = el("ul", "side-sec");
      loose.forEach(function (f) { ul.appendChild(feedRow(f)); });
      box.appendChild(ul);
    }
    var wr = watchRules();
    if (wr.length) {
      box.appendChild(el("div", "side-head", t("side.watch")));
      var wu = el("ul", "side-sec");
      wr.slice().sort(function (a, b) { return a.name.localeCompare(b.name, locale()); }).forEach(function (r) {
        var li = el("li");
        li.appendChild(sideRow(r.name, "r:" + r.id, counts.rule[r.id] || 0, icon(UI.eye)));
        wu.appendChild(li);
      });
      box.appendChild(wu);
    }
    if (data.tags.length) {
      box.appendChild(el("div", "side-head", t("side.tags")));
      var tu = el("ul", "side-sec");
      data.tags.slice().sort(function (a, b) { return a.name.localeCompare(b.name, locale()); }).forEach(function (g) {
        var li = el("li");
        var n = data.items.filter(function (x) { return x.tags.indexOf(g.id) >= 0; }).length;
        var row = sideRow(g.name, "t:" + g.id, 0, icon(UI.tag));
        if (n) row.appendChild(el("span", "side-n", String(n)));
        li.appendChild(row);
        tu.appendChild(li);
      });
      box.appendChild(tu);
    }
  }

  function showWelcome() {
    var none = !data.feeds.length && !data.items.length;
    $("welcome").hidden = !none;
    $("side").hidden = none;
    $("listp").hidden = none;
    $("read").hidden = none;
    $("refresh-btn").hidden = none;
  }

  var VIEWS = ["list", "cards", "mag"];
  function renderList() {
    var ul = $("list"), foot = $("list-foot");
    ul.innerHTML = "";
    foot.innerHTML = "";
    var vw = C.setting(data, "view");
    ul.className = "view-" + vw;
    document.body.setAttribute("data-lv", vw);
    var k = selKind();
    var saved = savedKind(k);
    $("list-title").textContent = search && search.q ? t("search.title") : selTitle();
    var unread = selUnread();
    var tools = $("list-tools");
    tools.innerHTML = "";
    renderSearchBar();
    var items = listItems();
    if (search && search.q) {
      $("list-count").textContent = t("search.count", { n: items.length });
    } else {
      $("list-count").textContent = unread > 0 ? t("list.count", { n: unread }) : "";
    }
    var sb = svgBtn("icon-btn sm" + (search ? " on" : ""), UI.search, t("btn.search"));
    sb.id = "search-btn";
    sb.setAttribute("aria-pressed", search ? "true" : "false");
    sb.addEventListener("click", function () { if (search) closeSearch(); else openSearch(); });
    tools.appendChild(sb);
    var vb = svgBtn("icon-btn sm", vw === "cards" ? UI.vcards : (vw === "mag" ? UI.vmag : UI.vlist), t("btn.view", { name: t("view." + vw) }));
    vb.id = "view-btn";
    vb.addEventListener("click", function () {
      if (C.putSetting(data, "view", VIEWS[(VIEWS.indexOf(vw) + 1) % VIEWS.length], now())) saveData();
      renderList();
    });
    tools.appendChild(vb);
    if (!saved && !(search && search.q)) {
      var tog = el("button", "chip" + (prefs.unread ? " on" : ""), prefs.unread ? t("btn.unreadOnly") : t("btn.showAll"));
      tog.type = "button";
      tog.setAttribute("aria-pressed", prefs.unread ? "true" : "false");
      tog.addEventListener("click", function () { prefs.unread = prefs.unread ? 0 : 1; savePrefs(); sticky = {}; shown = PAGE; renderList(); });
      tools.appendChild(tog);
      var mk = svgBtn("icon-btn sm", UI.check, t("btn.markAll"));
      mk.disabled = unread === 0;
      mk.addEventListener("click", markAllDialog);
      tools.appendChild(mk);
    }
    if (!saved && !(search && search.q) && unread >= 2) {
      var dg = svgBtn("icon-btn sm oros-ai", UI.spark, t("dg.btn"));   // NOAI-1: «No AI» hides it
      dg.id = "digest-btn";
      dg.addEventListener("click", function () { digestDialog(listItems()); });
      tools.appendChild(dg);
    }
    if (items.length) {
      var tb = svgBtn("icon-btn sm" + (prefs.trt ? " on" : ""), UI.lang, prefs.trt ? t("trt.off") : t("trt.on"));
      tb.id = "trt-btn";
      tb.setAttribute("aria-pressed", prefs.trt ? "true" : "false");
      tb.addEventListener("click", function () {
        prefs.trt = prefs.trt ? 0 : 1;
        savePrefs();
        trAsked = {};
        renderList();
      });
      tools.appendChild(tb);
    }
    if (items.length && readHost()) {
      var la = svgBtn("icon-btn sm", UI.listen, t("ls.all"));
      la.id = "listen-all";
      la.addEventListener("click", function () { listenList(listItems()); });
      tools.appendChild(la);
    }
    if (!(search && search.q) && (k === "feed" || k === "folder" || k === "tag" || k === "watch")) {
      var ed = svgBtn("icon-btn sm", UI.dots, t("btn.edit"));
      ed.addEventListener("click", function () {
        if (k === "feed") feedDialog(C.feedById(data, selId()));
        else if (k === "folder") folderDialog(C.folderById(data, selId()));
        else if (k === "tag") tagDialog(tagById(selId()));
        else ruleDialog(ruleById(selId()));
      });
      tools.appendChild(ed);
    }
    if (!items.length) {
      var msg = search && search.q ? (search.hits ? t("search.none") : t("search.text"))
        : (k === "tag" ? t("list.emptyTag") : (k === "watch" ? t("list.emptyWatch")
        : (saved ? t("list.emptySaved") : (busy ? t("list.loading") : (prefs.unread ? t("list.empty") : t("list.emptyAll"))))));
      foot.appendChild(el("p", "hint", msg));
      if (!(search && search.q) && !saved && prefs.unread && !busy && selAll().length) {
        var sa = el("button", "link-btn", t("list.allRead"));
        sa.type = "button";
        sa.addEventListener("click", function () { prefs.unread = 0; savePrefs(); renderList(); });
        foot.appendChild(sa);
      }
      if (!(search && search.q) && k === "feed") {
        var s = fstate[selId()];
        if (s && s.err) foot.appendChild(el("p", "hint err", errText({ code: s.err, extra: s.code })));
      }
      watchSearchFoot(foot);
      return;
    }
    items.slice(0, shown).forEach(function (it) { ul.appendChild(listRow(it, k !== "feed" || !!(search && search.all))); });
    if (items.length > shown) {
      var more = el("button", "older-btn", t("list.more"));
      more.type = "button";
      more.id = "more-btn";
      more.addEventListener("click", function () { shown += PAGE; renderList(); });
      foot.appendChild(more);
      watchMore(more);
    }
    if (search && search.q && !search.hits) foot.appendChild(el("p", "hint", t("search.text")));
    watchSearchFoot(foot);
    watchScroll();
    if (prefs.trt) translateTitles(items.slice(0, shown));
  }

  // ---------- 8b. Search bar ----------
  function renderSearchBar() {
    var box = $("search-bar");
    if (!search) { box.hidden = true; box.innerHTML = ""; return; }
    box.hidden = false;
    if (box.firstChild) {   // keep the input (and its focus) while typing
      [].forEach.call(box.querySelectorAll(".chip"), function (c) {
        var on = (c.getAttribute("data-all") === "1") === !!search.all;
        c.classList.toggle("on", on);
        c.setAttribute("aria-pressed", on ? "true" : "false");
      });
      return;
    }
    var inp = el("input");
    inp.type = "search";
    inp.id = "search-in";
    inp.placeholder = t("search.ph");
    inp.setAttribute("aria-label", t("search.ph"));
    inp.autocomplete = "off";
    inp.spellcheck = false;
    inp.value = search.q;
    var timer = null;
    inp.addEventListener("input", function () {
      clearTimeout(timer);
      timer = setTimeout(function () { runSearch(inp.value, search.all); }, 250);
    });
    inp.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeSearch(); }
      if (e.key === "Enter") { e.preventDefault(); clearTimeout(timer); runSearch(inp.value, search.all); }
    });
    box.appendChild(inp);
    [[0, "search.here"], [1, "search.all"]].forEach(function (o) {
      var c = el("button", "chip", t(o[1]));
      c.type = "button";
      c.setAttribute("data-all", String(o[0]));
      var on = !!o[0] === !!search.all;
      if (on) c.classList.add("on");
      c.setAttribute("aria-pressed", on ? "true" : "false");
      c.addEventListener("click", function () { runSearch(inp.value, !!o[0]); });
      box.appendChild(c);
    });
    var x = svgBtn("icon-btn sm", UI.close, t("search.close"));
    x.addEventListener("click", closeSearch);
    box.appendChild(x);
  }
  function openSearch() {
    if (!search) search = { q: "", pq: C.parseQuery(""), all: false, hits: {}, token: 0 };
    renderList();
    var inp = $("search-in");
    if (inp) inp.focus();
  }
  function closeSearch() {
    search = null;
    shown = PAGE;
    renderList();
    var b = $("search-btn");
    if (b) b.focus();
  }
  function runSearch(q, all) {
    if (!search) return;
    q = String(q || "").slice(0, 200);
    var pq = C.parseQuery(q);
    var same = search.q === q && search.all === all;
    search.q = C.emptyQuery(pq) ? "" : q;
    search.pq = pq;
    search.all = all;
    shown = PAGE;
    if (!same) {
      search.token++;
      search.hits = null;
      if (search.q) scanBodies(search.token); else search.hits = {};
    }
    renderList();
  }
  // "Watch these words": a rule that only lists, from the search.
  function watchSearchFoot(foot) {
    if (!(search && search.q) || data.rules.length >= C.MAX_RULES) return;
    var b = el("button", "link-btn", t("search.watch"));
    b.type = "button";
    b.addEventListener("click", function () { ruleDialog(null, { q: search.q, list: 1, act: "none", "in": "all" }); });
    foot.appendChild(b);
  }

  function listRow(it, showFeed) {
    var feed = C.feedById(data, it.feed);
    var li = el("li");
    var b = el("button", "row");
    b.type = "button";
    b.setAttribute("data-id", it.id);
    var unread = !C.isRead(data, it);
    if (unread) b.classList.add("unseen");
    if (openItem && openItem.id === it.id) { b.classList.add("on"); b.setAttribute("aria-current", "true"); }
    var mid = el("span", "row-mid");
    var top = el("span", "row-top");
    if (showFeed) top.appendChild(el("span", "row-feed", feed ? feed.title : C.siteOf(it.link)));
    top.appendChild(el("time", "row-date", ago(it.date)));
    mid.appendChild(top);
    var tt = el("span", "row-title", it.title || "…");
    var tr = prefs.trt && trTitles[it.id];
    if (tr && tr.src === it.title) { tt.textContent = tr.text; tt.title = it.title; tt.classList.add("tr"); }
    mid.appendChild(tt);
    var snip = it.snip !== undefined ? it.snip : (it.sum || "").slice(0, 240);
    if (snip && snip !== it.title) mid.appendChild(el("span", "row-snip", snip));
    b.appendChild(mid);
    var sv = C.savedById(data, it.id);
    if (sv && (sv.star || sv.later || sv.tags.length)) {
      var ic = el("span", "row-ic");
      ic.innerHTML = sv.star ? UI.starOn : (sv.later ? UI.clockOn : UI.tagOn);
      ic.setAttribute("aria-hidden", "true");
      b.appendChild(ic);
    }
    if (it.img && imagesFor(feed)) {
      var th = el("img", "row-img");
      th.alt = "";
      th.loading = "lazy";
      th.decoding = "async";
      th.referrerPolicy = "no-referrer";
      th.src = it.img;
      th.addEventListener("error", function () { th.remove(); });
      b.appendChild(th);
    }
    b.addEventListener("click", function () { openArticle(it.id); });
    wireSwipe(b, it);
    li.appendChild(b);
    return li;
  }

  var moreObs = null, scrollObs = null;
  function watchMore(btn) {
    if (!("IntersectionObserver" in window)) return;
    if (moreObs) moreObs.disconnect();
    moreObs = new IntersectionObserver(function (es) {
      if (es.some(function (e) { return e.isIntersecting; })) { shown += PAGE; renderList(); }
    }, { root: $("listp"), rootMargin: "300px" });
    moreObs.observe(btn);
  }
  // "Mark as read while scrolling": a row that leaves the top of the list.
  var scrollMarks = [], scrollTimer = null;
  function watchScroll() {
    if (scrollObs) { scrollObs.disconnect(); scrollObs = null; }
    if (!C.setting(data, "scroll") || !("IntersectionObserver" in window)) return;
    var root = $("listp");
    scrollObs = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (e.isIntersecting || !e.rootBounds || e.boundingClientRect.bottom > e.rootBounds.top + 4) return;
        var id = e.target.getAttribute("data-id"), it = itemOf(id);
        if (!it || C.isRead(data, it)) return;
        sticky[id] = 1;
        scrollMarks.push(it);
        e.target.classList.remove("unseen");
      });
      if (scrollMarks.length) {
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(flushScrollMarks, 600);
      }
    }, { root: root, threshold: 0 });
    [].forEach.call(document.querySelectorAll("#list .row.unseen"), function (r) { scrollObs.observe(r); });
  }
  function flushScrollMarks() {
    var list = scrollMarks;
    scrollMarks = [];
    if (C.markItems(data, list, 1, now())) { saveData(); recount(); renderSide(); renderCountOnly(); renderBar(); }
  }
  function renderCountOnly() {
    if (search && search.q) return;
    var unread = selUnread();
    $("list-count").textContent = unread > 0 ? t("list.count", { n: unread }) : "";
  }

  function renderAll() {
    validSel();
    recount();
    showWelcome();
    renderSide();
    renderList();
    renderReader();
    renderBar();
  }

  // ---------- 9. UI: reader ----------
  function openArticle(id) {
    var it = itemOf(id);
    if (!it) return;
    openItem = { id: id, feed: it.feed, head: heads[id] || null, saved: C.savedById(data, id), body: null, loading: true,
                 full: null, mode: "feed", fullState: "", fullErr: "" };
    // read: this one, and (one copy per story) the same story elsewhere
    var marks = C.isRead(data, it) ? [] : [it];
    var key = dedupOn() ? dupOf(it) : "";
    if (key) Object.keys(heads).forEach(function (hid) {
      var h = heads[hid];
      if (hid !== id && dupOf(h) === key && !C.isRead(data, h)) marks.push(h);
    });
    if (marks.length) {
      marks.forEach(function (h) { sticky[h.id] = 1; });
      if (C.markItems(data, marks, 1, now())) { saveData(); recount(); }
    }
    if (phone()) setView("read");
    renderSide();
    renderList();
    renderReader();
    Promise.all([getBody(id), getBody(fullKey(id))]).then(function (bs) {
      if (!openItem || openItem.id !== id) return;
      openItem.body = bs[0];
      openItem.loading = false;
      var feed = C.feedById(data, it.feed);
      if (bs[1]) { openItem.full = bs[1]; openItem.mode = "full"; }
      else if (((feed && feed.full === 1) || it.feed === LATER_FEED) && it.link && navigator.onLine) { loadFull(id); return; }
      renderReader();
    });
    var row = document.querySelector('.row[data-id="' + id + '"]');
    if (row) row.scrollIntoView({ block: "nearest" });
  }

  function palette() {
    var cs = getComputedStyle(document.documentElement);
    function v(n, d) { return (cs.getPropertyValue(n) || "").trim() || d; }
    return { bg: v("--bg", "#14120d"), text: v("--text", "#f0ead9"), dim: v("--text-dim", "#a89f8a"),
             accent: v("--accent", "#d4af37"), border: v("--border", "#322d20"), panel: v("--panel-bg", "#1d1a13") };
  }
  function cssColor(c) { return /^[#\w\s(),.%-]{1,80}$/.test(c) ? c : "inherit"; }

  function renderReader() {
    var empty = $("read-empty"), art = $("art");
    if (!openItem) { art.hidden = true; empty.hidden = false; empty.textContent = t("read.none"); return; }
    empty.hidden = true;
    art.hidden = false;
    var it = openItem.head || openItem.saved || itemOf(openItem.id);
    var feed = C.feedById(data, openItem.feed);
    var sv = C.savedById(data, openItem.id);
    var read = C.isRead(data, it);
    var acts = $("art-acts");
    acts.innerHTML = "";
    var bStar = svgBtn("icon-btn" + (sv && sv.star ? " on" : ""), sv && sv.star ? UI.starOn : UI.star, sv && sv.star ? t("read.unstar") : t("read.star"));
    bStar.setAttribute("aria-pressed", sv && sv.star ? "true" : "false");
    bStar.addEventListener("click", function () { toggleSaved(openItem.id, "star"); });
    var bLater = svgBtn("icon-btn" + (sv && sv.later ? " on" : ""), sv && sv.later ? UI.clockOn : UI.clock, sv && sv.later ? t("read.unlater") : t("read.later"));
    bLater.setAttribute("aria-pressed", sv && sv.later ? "true" : "false");
    bLater.addEventListener("click", function () { toggleSaved(openItem.id, "later"); });
    var bRead = svgBtn("icon-btn", read ? UI.dot : UI.dotOn, read ? t("read.markUnread") : t("read.markRead"));
    bRead.addEventListener("click", function () { toggleRead(openItem.id); });
    var tagged = !!(sv && sv.tags.length);
    var bTags = svgBtn("icon-btn" + (tagged ? " on" : ""), tagged ? UI.tagOn : UI.tag, t("read.tags"));
    bTags.id = "tags-btn";
    bTags.addEventListener("click", function () { tagsDialog(openItem.id); });
    [bStar, bLater, bRead, bTags].forEach(function (b) { acts.appendChild(b); });
    if (it.link) {
      var fullOn = openItem.mode === "full" && !!openItem.full;
      var bFull = svgBtn("icon-btn" + (fullOn ? " on" : ""), UI.doc, fullOn ? t("read.feedText") : t("read.full"));
      bFull.id = "full-btn";
      bFull.setAttribute("aria-pressed", fullOn ? "true" : "false");
      bFull.disabled = openItem.fullState === "loading";
      bFull.addEventListener("click", toggleFull);
      acts.appendChild(bFull);
    }
    var sm = sums[openItem.id];
    var bSum = svgBtn("icon-btn oros-ai" + (sm && !sm.hidden ? " on" : ""), UI.spark, sm && !sm.hidden && sm.state === "done" ? t("ai.hide") : t("ai.sum"));
    bSum.id = "sum-btn";
    bSum.addEventListener("click", function () { summarise(openItem.id); });
    acts.appendChild(bSum);
    if (readHost()) {
      var bLs = svgBtn("icon-btn" + (listenQ && listenQ.cur === openItem.id ? " on" : ""), UI.listen, t("ls.btn"));
      bLs.id = "listen-btn";
      bLs.addEventListener("click", function () { listenQ = null; listenOpen(); });
      acts.appendChild(bLs);
    }
    var bTr = svgBtn("icon-btn", UI.lang, t("tr.btn"));
    bTr.id = "tr-btn";
    bTr.addEventListener("click", translateArticle);
    acts.appendChild(bTr);
    acts.appendChild(el("span", "spacer"));
    var mt = openItem.head && openItem.head.mt;
    if (mt && shellOpenAt()) {
      var bMail = svgBtn("icon-btn", UI.mail, t("mailf.open"));
      bMail.id = "mail-open-btn";
      bMail.addEventListener("click", function () { openInMail(mt); });
      acts.appendChild(bMail);
    }
    if (it.link) {
      var bSend = svgBtn("icon-btn", UI.send, t("read.send"));
      bSend.id = "send-btn";
      bSend.addEventListener("click", function () { sendDialog(openItem.id); });
      acts.appendChild(bSend);
      var bCopy = svgBtn("icon-btn", UI.link, t("read.copy"));
      bCopy.addEventListener("click", function () { copyLink(it.link); });
      acts.appendChild(bCopy);
      var bOpen = svgBtn("icon-btn", UI.ext, t("read.open"));
      bOpen.addEventListener("click", function () { window.open(it.link, "_blank", "noopener,noreferrer"); });
      acts.appendChild(bOpen);
    }
    var bars = $("art-bars"), box = $("art-body");
    bars.innerHTML = "";
    box.innerHTML = "";
    renderSumBox();
    if (openItem.loading) { box.appendChild(el("p", "hint pad", t("list.loading"))); return; }
    var html = openItem.body ? openItem.body.html : "";
    var base = openItem.body ? openItem.body.base : (it.link || (feed && !C.isMailFeed(feed) ? feed.url : ""));
    fullBars(bars, feed);
    if (openItem.head && openItem.head.nobody) {
      var nb = el("div", "bar");
      nb.appendChild(el("span", "", t("mailf.nobody")));
      if (mt && shellOpenAt()) {
        var nba = el("span", "bar-acts");
        var nbb = el("button", "link-btn", t("mailf.open"));
        nbb.type = "button";
        nbb.addEventListener("click", function () { openInMail(mt); });
        nba.appendChild(nbb);
        nb.appendChild(nba);
      }
      bars.appendChild(nb);
    }
    if (openItem.mode === "full" && openItem.full) {
      html = openItem.full.html;
      base = openItem.full.base || it.link;
    } else if (!openItem.body) {
      html = it.sum ? C.escHtml(it.sum) : "";
      if (!it.sum) bars.appendChild(el("div", "bar", t("read.offline")));
    }
    var images = imagesFor(feed) || !!openItem.imgOnce;
    var clean = window.orosFeedsSanitize(html, { base: base, images: images, t: t });
    if (clean.blocked > 0 && !images) {
      var bar = el("div", "bar");
      bar.appendChild(el("span", "", t("img.blocked")));
      var ba = el("span", "bar-acts");
      var b1 = el("button", "link-btn", t("img.show"));
      b1.type = "button";
      b1.addEventListener("click", function () { openItem.imgOnce = 1; renderReader(); });
      ba.appendChild(b1);
      if (feed) {
        var b2 = el("button", "link-btn", t("img.always"));
        b2.type = "button";
        b2.addEventListener("click", function () {
          var f = C.feedById(data, feed.id);
          if (f) { f.img = 1; f.m = Math.max(now(), f.m + 1); saveData(); }
          renderAll();
        });
        ba.appendChild(b2);
      }
      bar.appendChild(ba);
      bars.appendChild(bar);
    }
    var fr = articleFrame(it, feed, clean.html, images);
    wireMarks(fr, openItem.head || openItem.saved || it);
    box.appendChild(fr);
    if (!$("hl-bar")) { var hb = el("div", "hl-bar"); hb.id = "hl-bar"; hb.hidden = true; hb.setAttribute("role", "toolbar"); $("art").appendChild(hb); }
    $("hl-bar").hidden = true;
  }

  // Second wall: an iframe with sandbox (no scripts, opaque origin, no
  // forms) and a CSP that allows only inline style, pictures (when on)
  // and media. Header, text and player share its one scroller.
  function articleFrame(it, feed, body, images) {
    var p = palette();
    var size = [15, 17, 20][prefs.font - 1] || 17;
    var width = [600, 720, 920][prefs.width - 1] || 720;
    var csp = "default-src 'none'; style-src 'unsafe-inline'; img-src data:" + (images ? " https: http:" : "") +
              "; media-src https: http:; form-action 'none'; frame-src 'none'; font-src 'none'";
    var E = C.escHtml;
    var meta = [feed ? feed.title : C.siteOf(it.link), it.author ? t("read.by", { who: it.author }) : "", fullDate(it.date)]
      .filter(Boolean).map(E).join(" · ");
    var title = E(it.title || "");
    var head = "<header><div class=\"meta\">" + meta + "</div><h1>" +
      (it.link ? "<a href=\"" + E(it.link) + "\" target=\"_blank\" rel=\"noopener noreferrer\">" + title + "</a>" : title) + "</h1></header>";
    var media = "";
    var enc = it.enc;
    if (enc && /^https?:\/\//i.test(enc.url)) {
      var isVideo = /^video\//.test(enc.type) || /\.(mp4|m4v|webm)(\?|$)/i.test(enc.url);
      media = "<div class=\"media\">" + (isVideo
        ? "<video controls preload=\"none\" src=\"" + E(enc.url) + "\"></video>"
        : "<audio controls preload=\"none\" src=\"" + E(enc.url) + "\"></audio>") +
        "<a class=\"dl\" href=\"" + E(enc.url) + "\" target=\"_blank\" rel=\"noopener noreferrer\">" +
        E(enc.len ? t("read.download", { size: fmtSize(enc.len) }) : (isVideo ? t("read.watch") : t("read.listen"))) + "</a></div>";
    }
    var lead = "";
    if (it.img && images && body.indexOf(it.img) < 0 && !/<img\b/i.test(body)) {
      lead = "<img class=\"lead\" src=\"" + E(it.img) + "\" alt=\"\" referrerpolicy=\"no-referrer\">";
    }
    var css = "html{background:" + cssColor(p.bg) + ";color-scheme:" + (document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark") + "}" +
      "body{margin:0 auto;max-width:" + width + "px;padding:16px 18px 48px;font:" + size + "px/1.65 Georgia,'Noto Serif','Times New Roman',serif;" +
      "color:" + cssColor(p.text) + ";overflow-wrap:anywhere}" +
      "header{margin-bottom:18px;font-family:'Nunito','Segoe UI',system-ui,sans-serif}" +
      ".meta{font-size:13px;color:" + cssColor(p.dim) + ";line-height:1.4}" +
      "h1{font-size:1.45em;line-height:1.25;margin:6px 0 0}h1 a{color:inherit;text-decoration:none}" +
      "h2,h3,h4{line-height:1.3}a{color:" + cssColor(p.accent) + "}" +
      "img,video{max-width:100%;height:auto;border-radius:6px}img.lead{display:block;margin:0 0 16px}" +
      "figure{margin:1em 0}figcaption{font-size:.85em;color:" + cssColor(p.dim) + "}" +
      "blockquote{margin:1em 0;padding-left:14px;border-left:3px solid " + cssColor(p.accent) + ";color:" + cssColor(p.dim) + "}" +
      "pre{white-space:pre-wrap;background:" + cssColor(p.panel) + ";padding:10px;border-radius:6px;font-size:.85em}" +
      "code{font-size:.9em}table{max-width:100%;border-collapse:collapse;display:block;overflow-x:auto}" +
      "td,th{border:1px solid " + cssColor(p.border) + ";padding:4px 8px}hr{border:0;border-top:1px solid " + cssColor(p.border) + "}" +
      ".media{margin:0 0 18px;display:flex;flex-direction:column;gap:8px}.media audio{width:100%}" +
      ".dl,.embed a{font-family:'Nunito','Segoe UI',system-ui,sans-serif;font-size:14px}" +
      ".embed{padding:10px 12px;border:1px solid " + cssColor(p.border) + ";border-radius:8px}" +
      "mark.hl{color:inherit;border-radius:2px;cursor:pointer;padding:0 1px}mark.hl-y{background:rgba(250,204,21,.38)}" +
      "mark.hl-g{background:rgba(74,222,128,.32)}mark.hl-b{background:rgba(96,165,250,.34)}mark.hl-p{background:rgba(244,114,182,.32)}";
    var doc = "<!DOCTYPE html><html><head><meta charset=\"utf-8\">" +
      "<meta http-equiv=\"Content-Security-Policy\" content=\"" + csp + "\">" +
      "<meta name=\"referrer\" content=\"no-referrer\"><base target=\"_blank\">" +
      "<style>" + css + "</style></head><body dir=\"auto\">" + head + media + lead + body + "</body></html>";
    var fr = document.createElement("iframe");
    fr.className = "art-frame";
    // R3: allow-same-origin (still no scripts: no allow-scripts, CSP
    // default-src 'none') so this page can read the selection and draw
    // the highlights
    fr.setAttribute("sandbox", "allow-same-origin allow-popups allow-popups-to-escape-sandbox");
    fr.setAttribute("referrerpolicy", "no-referrer");
    fr.setAttribute("title", it.title || t("app"));
    fr.srcdoc = doc;
    return fr;
  }

  // ---------- 9d. Highlights and notes (R3, READER-HL) ----------
  // The article frame keeps sandbox without scripts; allow-same-origin
  // lets this page (not the article) read the selection and draw the
  // marks. A highlight stores the words, 40 characters before them,
  // a colour and a note (core.js normMark), synced with the rest.
  var HL_COLORS = ["y", "g", "b", "p"];
  function oneLine(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }
  var HL_BLOCK = /^(p|div|li|h[1-6]|blockquote|pre|td|th|figcaption|section|article|header|dd|dt|tr|ul|ol|table|figure|br)$/;
  // The frame's text with spaces folded, and where each character sits.
  function hlText(body) {
    var doc = body.ownerDocument, out = "", map = [], lastBlock = null, sp = true;
    var w = doc.createTreeWalker(body, 4, null), n;
    function blockOf(x) { for (var p = x.parentNode; p && p !== body; p = p.parentNode) if (HL_BLOCK.test(p.nodeName.toLowerCase())) return p; return body; }
    while ((n = w.nextNode())) {
      var b = blockOf(n), v = n.nodeValue;
      if (b !== lastBlock && !sp && out) { out += " "; map.push([n, 0]); sp = true; }
      lastBlock = b;
      for (var i = 0; i < v.length; i++) {
        var ch = v[i];
        if (/\s/.test(ch)) { if (sp) continue; out += " "; map.push([n, i]); sp = true; }
        else { out += ch; map.push([n, i]); sp = false; }
      }
    }
    return { s: out, map: map };
  }
  function hlFind(tx, text, pre) {
    var at = -1, i = tx.s.indexOf(text);
    while (i >= 0) {
      if (at < 0) at = i;
      if (pre && tx.s.slice(Math.max(0, i - pre.length - 1), i).trim().slice(-pre.length) === pre) return i;
      i = tx.s.indexOf(text, i + 1);
    }
    return at;
  }
  function hlWrap(doc, tx, start, len, mk) {
    var parts = [], i;
    for (i = start; i < start + len; i++) {
      var m = tx.map[i];
      var last = parts[parts.length - 1];
      if (last && last.node === m[0]) last.end = m[1] + 1;
      else parts.push({ node: m[0], start: m[1], end: m[1] + 1 });
    }
    parts.forEach(function (p) {
      var node = p.node;
      if (p.end < node.nodeValue.length) node.splitText(p.end);
      if (p.start > 0) node = node.splitText(p.start);
      var w = doc.createElement("mark");
      w.className = "hl hl-" + mk.color;
      w.setAttribute("data-h", mk.id);
      w.title = mk.note || "";
      node.parentNode.insertBefore(w, node);
      w.appendChild(node);
    });
  }
  function paintMarks(doc, itemId) {
    var list = C.marksOf(data, itemId);
    [].forEach.call(doc.querySelectorAll("mark[data-h]"), function (m) {
      var p = m.parentNode;
      while (m.firstChild) p.insertBefore(m.firstChild, m);
      p.removeChild(m);
      p.normalize();
    });
    list.forEach(function (mk) {
      var tx = hlText(doc.body), at = hlFind(tx, mk.text, mk.pre);
      if (at >= 0) hlWrap(doc, tx, at, mk.text.length, mk);
    });
  }
  function wireMarks(fr, it) {
    fr.addEventListener("load", function () {
      var doc;
      try { doc = fr.contentDocument; } catch (e) { return; }
      if (!doc || !doc.body) return;
      paintMarks(doc, it.id);
      var bar = $("hl-bar");
      function check() {
        var sel = doc.getSelection(), text = sel ? oneLine(sel.toString()) : "";
        if (!sel || sel.isCollapsed || text.length < 2 || text.length > C.MARK_TEXT || !doc.body.contains(sel.anchorNode)) { hideBar(); return; }
        showBar(function (color, withNote) {
          var r = sel.getRangeAt(0), before = doc.createRange();
          before.setStart(doc.body, 0);
          before.setEnd(r.startContainer, r.startOffset);
          var mk = C.addMark(data, { item: it.id, feed: it.feed || "", title: it.title || "", link: it.link || "",
                                     text: text, pre: oneLine(before.toString()).slice(-40), color: color }, now());
          sel.removeAllRanges();
          hideBar();
          if (!mk) { showToast(t("hl.full")); return; }
          saveData();
          paintMarks(doc, it.id);
          if (withNote) markDialog(mk.id, function () { paintMarks(doc, it.id); });
          else showToast(t("hl.done"));
        });
      }
      function hideBar() { if (bar) bar.hidden = true; }
      function showBar(fn) {
        if (!bar) return;
        bar.innerHTML = "";
        bar.appendChild(el("span", "hl-lbl", t("hl.mark")));
        HL_COLORS.forEach(function (c) {
          var b = el("button", "hl-dot hl-" + c);
          b.type = "button";
          b.setAttribute("aria-label", t("hl.color." + c));
          b.setAttribute("data-color", c);
          b.addEventListener("mousedown", function (e) { e.preventDefault(); });
          b.addEventListener("click", function () { fn(c, false); });
          bar.appendChild(b);
        });
        var nb = el("button", "link-btn", t("hl.withNote"));
        nb.type = "button";
        nb.id = "hl-note";
        nb.addEventListener("mousedown", function (e) { e.preventDefault(); });
        nb.addEventListener("click", function () { fn("y", true); });
        bar.appendChild(nb);
        bar.hidden = false;
      }
      ["mouseup", "keyup", "touchend"].forEach(function (ev) { doc.addEventListener(ev, function () { setTimeout(check, 0); }); });
      doc.addEventListener("click", function (e) {
        var m = e.target && e.target.closest ? e.target.closest("mark[data-h]") : null;
        if (!m || (doc.getSelection() && !doc.getSelection().isCollapsed)) return;
        e.preventDefault();
        markDialog(m.getAttribute("data-h"), function () { paintMarks(doc, it.id); });
      }, true);
    });
  }
  function markById(id) { var l = data.marks || []; for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
  function markDialog(id, after) {
    var mk = markById(id);
    if (!mk) return;
    var dlg = makeDialog("hl-dlg");
    dlg.appendChild(el("h2", "dlg-title", t("hl.title")));
    dlg.appendChild(el("blockquote", "hl-quote hl-" + mk.color, mk.text));
    var cl = el("div", "dlg-lbl", t("hl.colorLbl"));
    dlg.appendChild(cl);
    var row = el("div", "inline");
    var color = mk.color;
    HL_COLORS.forEach(function (c) {
      var b = el("button", "hl-dot hl-" + c + (c === color ? " on" : ""));
      b.type = "button";
      b.setAttribute("aria-label", t("hl.color." + c));
      b.setAttribute("aria-pressed", c === color ? "true" : "false");
      b.addEventListener("click", function () {
        color = c;
        [].forEach.call(row.children, function (x) { var on = x === b; x.classList.toggle("on", on); x.setAttribute("aria-pressed", on ? "true" : "false"); });
      });
      row.appendChild(b);
    });
    dlg.appendChild(row);
    var nl = el("label", "dlg-lbl", t("hl.note"));
    nl.htmlFor = "hl-note-text";
    dlg.appendChild(nl);
    var ta = el("textarea");
    ta.id = "hl-note-text";
    ta.rows = 4;
    ta.maxLength = C.MARK_NOTE;
    ta.value = mk.note || "";
    dlg.appendChild(ta);
    var acts = el("div", "dlg-actions");
    var del = button(t("hl.delete"), "danger", function () {
      if (C.removeMark(data, id, now())) saveData();
      dlg.close();
      if (after) after();
      showToast(t("hl.deleted"));
    });
    del.id = "hl-del";
    acts.appendChild(del);
    acts.appendChild(el("span", "spacer"));
    acts.appendChild(button(t("dlg.cancel"), "", function () { dlg.close(); }));
    var save = button(t("dlg.save"), "primary", function () {
      if (C.changeMark(data, id, { note: ta.value, color: color }, now())) saveData();
      dlg.close();
      if (after) after();
    });
    save.id = "hl-save";
    acts.appendChild(save);
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
    ta.focus();
  }
  // Every highlight, by article, with Copy as Markdown and Save to Notes.
  function marksDialog() {
    var dlg = makeDialog("hls-dlg");
    dlg.classList.add("wide");
    dlg.appendChild(el("h2", "dlg-title", t("hl.all")));
    var list = (data.marks || []).slice().sort(function (a, b) { return (b.at - a.at) || (a.id < b.id ? -1 : 1); });
    var box = el("div", "hl-list");
    function draw() {
      box.innerHTML = "";
      list = (data.marks || []).slice().sort(function (a, b) { return (b.at - a.at) || (a.id < b.id ? -1 : 1); });
      if (!list.length) { box.appendChild(el("p", "dlg-hint", t("hl.none"))); return; }
      var order = [], by = {};
      list.forEach(function (h) { if (!by[h.item]) { by[h.item] = []; order.push(h.item); } by[h.item].push(h); });
      order.forEach(function (item) {
        var g = by[item].sort(function (a, b) { return (a.at - b.at) || (a.id < b.id ? -1 : 1); });
        var sec = el("section", "hl-art");
        var head = el("button", "link-btn hl-art-title", g[0].title || g[0].link || "");
        head.type = "button";
        head.addEventListener("click", function () {
          dlg.close();
          if (itemOf(item)) openSearchTarget({ item: item, feed: g[0].feed });
          else if (g[0].link) window.open(g[0].link, "_blank", "noopener,noreferrer");
        });
        sec.appendChild(head);
        g.forEach(function (h) {
          var q = el("button", "hl-quote hl-" + h.color, h.text);
          q.type = "button";
          q.setAttribute("data-h", h.id);
          q.addEventListener("click", function () { markDialog(h.id, draw); });
          sec.appendChild(q);
          if (h.note) sec.appendChild(el("p", "hl-note", h.note));
        });
        box.appendChild(sec);
      });
    }
    draw();
    dlg.appendChild(box);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("dlg.close"), "", function () { dlg.close(); }));
    var cp = button(t("hl.copy"), "", function () {
      var md = C.marksMarkdown(data.marks || []);
      if (!md.trim()) return;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(md).then(function () { showToast(t("hl.copied")); }, function () {});
    });
    cp.id = "hl-copy";
    acts.appendChild(cp);
    var open = shellOpenAt();
    if (open) {
      var nt = button(t("hl.toNotes"), "primary", function () {
        var md = C.marksMarkdown(data.marks || []);
        if (!md.trim()) return;
        dlg.close();
        open("notes", { add: { title: t("hl.notesTitle"), text: md.slice(0, 100000) } });
      });
      nt.id = "hl-notes";
      acts.appendChild(nt);
    }
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  // R3: a page that is not in any feed, kept in Read later. It is an
  // ordinary saved record (synced) under the fixed feed id LATER_FEED,
  // which no subscription has; its text is stored as the article's
  // full text on this device, other devices fetch it again on `Full`.
  var LATER_FEED = "fpages0";
  function readLater(url, title) {
    var link = C.normUrl(url);
    if (!link) return;
    var id = C.itemId(LATER_FEED, link);
    var open1 = function () { select("later"); openArticle(id); };
    var had = C.savedById(data, id);
    if (had) {
      if (!had.later) updateSaved(id, function (rec) { rec.later = 1; });
      showToast(t("later.had"));
      open1();
      return;
    }
    showToast(t("later.loading"));
    getPage(link).then(function (r) {
      var ex = null;
      try { ex = window.orosFeedsExtract(r.text, r.url || link); } catch (e) { ex = null; }
      return ex;
    }, function () { return null; }).then(function (ex) {
      if (C.savedById(data, id)) { open1(); return; }
      var t0 = now();
      var rec = { id: id, feed: LATER_FEED, title: (ex && ex.title) || title || link, link: link, date: t0, author: "",
                  sum: ex ? C.textOf(ex.html).slice(0, 2000) : "", star: 0, later: 1, tags: [],
                  m: Math.max(t0, (data.tombs["i:" + id] || 0) + 1) };
      var n = C.normSaved(rec);
      if (!n) return;
      data.items.push(n);
      if (ex) putBody({ id: fullKey(id), html: ex.html, base: ex.base || link, at: t0 });
      saveData();
      afterSaved();
      showToast(ex ? t("later.done") : t("later.noText"));
      open1();
    });
  }

  // ---------- 9b. Full article ----------
  function loadFull(id) {
    var it = itemOf(id);
    if (!it || !it.link || !openItem || openItem.id !== id) return;
    openItem.fullState = "loading";
    openItem.fullErr = "";
    renderReader();
    getPage(it.link).then(function (r) {
      var ex = window.orosFeedsExtract(r.text, r.url || it.link);
      if (!ex) throw new FeedError("nofull");
      var b = { id: fullKey(id), html: ex.html, base: ex.base || r.url || it.link, at: now() };
      putBody(b);
      if (!openItem || openItem.id !== id) return;
      openItem.full = b;
      openItem.mode = "full";
      openItem.fullState = "";
      renderReader();
    }).catch(function (e) {
      if (!openItem || openItem.id !== id) return;
      openItem.fullState = e && e.code === "nofull" ? "none" : "err";
      openItem.fullErr = e && e.code === "nofull" ? "" : errText(e);
      openItem.mode = "feed";
      renderReader();
    });
  }
  function toggleFull() {
    if (!openItem) return;
    if (openItem.mode === "full" && openItem.full) openItem.mode = "feed";
    else if (openItem.full) openItem.mode = "full";
    else { loadFull(openItem.id); return; }
    renderReader();
  }
  function fullBars(bars, feed) {
    var st0 = openItem.fullState;
    if (st0 === "loading") { bars.appendChild(el("div", "bar", t("full.loading"))); return; }
    if (st0 === "none" || st0 === "err") {
      bars.appendChild(el("div", "bar", st0 === "none" ? t("full.none") : t("full.err", { why: openItem.fullErr })));
      return;
    }
    if (openItem.mode === "full" && openItem.full && feed && feed.full !== 1) {
      var bar = el("div", "bar");
      bar.appendChild(el("span", "", t("read.full")));
      var ba = el("span", "bar-acts");
      var b = el("button", "link-btn", t("full.always"));
      b.type = "button";
      b.addEventListener("click", function () {
        var f = C.feedById(data, feed.id);
        if (f) { f.full = 1; f.m = Math.max(now(), f.m + 1); saveData(); }
        renderReader();
      });
      ba.appendChild(b);
      bar.appendChild(ba);
      bars.appendChild(bar);
    }
  }

  function copyText(s) { copyLink(s, t("ai.copied")); }
  function copyLink(u, msg) {
    var done = function () { showToast(msg || t("toast.copied")); };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(u).then(done, fallback); return; }
    } catch (e) {}
    fallback();
    function fallback() {
      var ta = el("textarea");
      ta.value = u;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); done(); } catch (e) {}
      ta.remove();
    }
  }

  // ---------- 9c. Summarise (Assistant) + Open in Mail ----------
  // ai.js: the AI the user set up in the Assistant (their own key /
  // local server / the browser's model). Summaries live in memory on
  // this device only (never stored, never synced) and are drawn as
  // plain text (textContent).
  var sums = {};             // itemId -> { state "busy"|"done"|"err", text, err, ctl, name, hidden }
  var sumOrder = [];
  function articlePlain() {
    if (!openItem) return "";
    var it = openItem.head || openItem.saved || itemOf(openItem.id) || {};
    var html = openItem.mode === "full" && openItem.full ? openItem.full.html
      : (openItem.body && openItem.body.html) || C.escHtml(it.sum || it.snip || "");
    return C.textOf(html);
  }
  // ---------- R4: listen (READER-R4) ----------
  // The shell's Read aloud (readaloud.js) reads the article with this
  // device's own voices (rule 30: local voices and orOS's natural
  // voices only). "Listen to these" reads the list one article after
  // another, like a podcast queue: each one opens (and so is read) as
  // its turn comes; Stop on the Read aloud bar ends the queue.
  var listenQ = null;   // { ids, k, cur }
  var LISTEN_MAX = 50;
  function readHost() {
    try {
      var r = window.parent && window.parent !== window ? window.parent.orosRead : null;
      return r && typeof r.read === "function" ? r : null;
    } catch (e) { return null; }
  }
  function listenText() {
    var text = articlePlain();
    var it = (openItem && (openItem.head || openItem.saved || itemOf(openItem.id))) || {};
    var feed = openItem ? C.feedById(data, openItem.feed) : null;
    var head = [it.title, feed && feed.title].filter(Boolean).join(". ");
    // a title alone is read too (a feed that sends only titles)
    return ((head ? head + "." : "") + (text ? "\n\n" + text : "")).trim();
  }
  // Read the open article once its text is here (it loads after open).
  function listenOpen(tries) {
    var r = readHost();
    if (!r || !openItem) return;
    if (openItem.loading || openItem.fullState === "loading") {
      if ((tries || 0) < 40) setTimeout(function () { listenOpen((tries || 0) + 1); }, 150);
      return;
    }
    var id = openItem.id, text = listenText();
    if (!text) { if (listenQ) listenNext(); else showToast(t("ls.none")); return; }
    if (listenQ) listenQ.cur = id;
    r.read({ text: text.slice(0, 20000), lang: "", app: "feeds", onDone: function () {
      if (listenQ && listenQ.cur === id) listenNext();
    } });
    renderReader();
  }
  function listenList(items) {
    var ids = items.map(function (x) { return x.id; }).slice(0, LISTEN_MAX);
    if (!ids.length) return;
    listenQ = { ids: ids, k: -1, cur: "" };
    if (ids.length > 1) showToast(t("ls.queue", { n: ids.length }));
    listenNext();
  }
  function listenNext() {
    if (!listenQ) return;
    listenQ.k++;
    if (listenQ.k >= listenQ.ids.length) { listenQ = null; showToast(t("ls.end")); if (openItem) renderReader(); return; }
    var id = listenQ.ids[listenQ.k];
    if (!itemOf(id)) { listenNext(); return; }
    openArticle(id);
    listenOpen();
  }
  // ---------- R6: titles in the reader's language (READER-R6) ----------
  // On this device, with the shared translation engine (Mozilla's
  // models, translate/engine.js): titles of the rows on screen whose
  // language is not orOS's are translated and shown in its place (the
  // original as the row's tooltip). Only directions whose models are on
  // this device run by themselves; a missing one is asked for once, with
  // its size. Nothing is stored or synced: the translations live in
  // this window (trTitles, at most 2000).
  var trTitles = {}, trCount = 0, trBusy = false, trAgain = false, trAsked = {};
  function trEngine() {
    if (window.OrosTranslate) return Promise.resolve(window.OrosTranslate);
    return new Promise(function (resolve, reject) {
      var v = window.orosI18n && window.orosI18n.ver, s = document.createElement("script");
      s.src = "../translate/engine.js" + (v ? "?v=" + encodeURIComponent(v) : "");
      s.onload = function () { if (window.OrosTranslate) resolve(window.OrosTranslate); else reject(new Error("load")); };
      s.onerror = function () { reject(new Error("load")); };
      document.head.appendChild(s);
    });
  }
  function translateTitles(items) {
    if (trBusy) { trAgain = true; return; }
    var to = String(LANG || "en").split("-")[0];
    var todo = items.filter(function (h) { return h.title && !(trTitles[h.id] && trTitles[h.id].src === h.title); }).slice(0, 60);
    if (!todo.length) return;
    trBusy = true;
    trEngine().then(function (E) {
      var by = {};
      todo.forEach(function (h) {
        var from = E.detect(h.title);
        if (from && from !== to) (by[from] = by[from] || []).push(h);
        else trTitles[h.id] = { src: h.title, text: h.title };   // already in the reader's language
      });
      return Object.keys(by).reduce(function (p, from) {
        return p.then(function () {
          return E.status(from, to).then(function (st) {
            if (!st.legs) return;
            if (!st.ok) { trOffer(E, from, to, st); return; }
            var list = by[from];
            return E.translateMany(list.map(function (h) { return h.title; }), { from: from, to: to, engine: "bergamot" }).then(function (res) {
              list.forEach(function (h, i) {
                var x = res[i] && res[i].text;
                if (x) trTitles[h.id] = { src: h.title, text: oneLine(x).slice(0, 300) };
              });
              trPaint(list);
            });
          });
        }).catch(function () {});
      }, Promise.resolve());
    }).catch(function () { showToast(t("tr.fail")); prefs.trt = 0; savePrefs(); renderList(); }).then(function () {
      trBusy = false;
      if (Object.keys(trTitles).length > 2000) trTitles = {};
      if (trAgain) { trAgain = false; if (prefs.trt) renderList(); }
    });
  }
  function trPaint(list) {
    list.forEach(function (h) {
      var tr = trTitles[h.id];
      var n = document.querySelector('.row[data-id="' + h.id + '"] .row-title');
      if (!n || !tr || tr.text === h.title) return;
      n.textContent = tr.text;
      n.title = h.title;
      n.classList.add("tr");
    });
  }
  // A direction without its models: ask once per language and window.
  function trOffer(E, from, to, st) {
    if (trAsked[from] || document.querySelector("dialog[open]")) return;
    trAsked[from] = 1;
    var dlg = makeDialog("trt-dlg");
    dlg.appendChild(el("h2", "dlg-title", t("trt.title")));
    dlg.appendChild(el("p", "dlg-hint", t("trt.need", { from: E.name(from, LANG), to: E.name(to, LANG), mb: st.mb })));
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("dlg.cancel"), "", function () { dlg.close(); }));
    var go = button(t("trt.get"), "primary", function () {
      go.disabled = true;
      go.textContent = t("trt.getting");
      E.install(from, to, { progress: function () {}, cancelled: function () { return !dlg.open; } }).then(function () {
        dlg.close();
        renderList();
      }, function () {
        dlg.close();
        showToast(t("tr.fail"));
      });
    });
    go.id = "trt-get";
    acts.appendChild(go);
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  // ---------- R6: a list of feeds by link (READER-R6) ----------
  // "Send to someone" (share/kinds.js kind "feeds"): the addresses and
  // names of a folder's feeds (or all), inside the link itself; the
  // receiver picks which to follow (subscribeDialog). Mail feeds stay
  // home (they are not web addresses).
  function shareHost() {
    try { return window.parent !== window && window.parent.orosShare ? window.parent.orosShare : null; } catch (e) { return null; }
  }
  function shareFeeds(folderId) {
    var api = shareHost();
    if (!api) return;
    var d = folderId ? C.folderById(data, folderId) : null;
    var items = data.feeds.filter(function (f) { return (!folderId || f.folder === folderId) && !C.isMailFeed(f) && /^https?:/i.test(f.url); })
      .slice(0, 200).map(function (f) { return { u: f.url, t: f.title }; });
    if (!items.length) { showToast(t("fs.none")); return; }
    api.open({ kind: "feeds", data: { t: d ? d.name : t("fs.mine"), i: items } });
  }
  // { subscribe: { folder, items: [{ url, title }] } } from a shared link.
  function subscribeDialog(o) {
    var list = (Array.isArray(o.items) ? o.items : []).slice(0, 200).map(function (x) {
      var url = x && typeof x.url === "string" ? C.normUrl(x.url) : "";
      return url ? { url: url, title: oneLine(x.title).slice(0, 200) || C.siteOf(url) } : null;
    }).filter(Boolean);
    if (!list.length) return;
    var folder = oneLine(o.folder).slice(0, 60);
    var dlg = makeDialog("fs-dlg");
    dlg.classList.add("wide");
    dlg.appendChild(el("h2", "dlg-title", t("fs.title")));
    dlg.appendChild(el("p", "dlg-hint", t("fs.text", { n: list.length, folder: folder || t("fs.mine") })));
    var box = el("div", "fs-list");
    var checks = [];
    list.forEach(function (x, i) {
      var have = !!C.feedById(data, C.feedId(x.url));
      var row = el("label", "fs-row");
      var cb = el("input");
      cb.type = "checkbox";
      cb.checked = !have;
      cb.disabled = have;
      cb.id = "fs-" + i;
      row.appendChild(cb);
      var txt = el("span", "fs-txt");
      txt.appendChild(el("span", "fs-name", x.title + (have ? " · " + t("fs.have") : "")));
      txt.appendChild(el("span", "fs-url", x.url));
      row.appendChild(txt);
      box.appendChild(row);
      checks.push(cb);
    });
    dlg.appendChild(box);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("dlg.cancel"), "", function () { dlg.close(); }));
    var go = button(t("fs.go"), "primary", function () {
      var pick = list.filter(function (x, i) { return checks[i].checked && !checks[i].disabled; })
        .map(function (x) { return { url: x.url, title: x.title, site: "", folder: folder }; });
      dlg.close();
      if (!pick.length) return;
      if (C.MAX_FEEDS - data.feeds.length <= 0) { showToast(t("add.limit")); return; }
      var ids = addFeedList(pick).ids;
      saveData();
      showToast(t("add.doneN", { n: ids.length }));
      renderAll();
      refresh(ids, false);
    });
    go.id = "fs-go";
    acts.appendChild(go);
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  // ---------- R5: the daily digest (READER-R5) ----------
  // The unread articles of the list (last 24 hours, or the newest 60)
  // go to the user's own AI (the Assistant's choice, as Summarise);
  // it groups the same story and writes a line for each. Shown with
  // textContent only; nothing is kept. "Hide topics like this" opens
  // a rule (mark read) with the group's words, for the user to check.
  var DAY = 24 * 3600 * 1000;
  function digestItems(items) {
    var unread = items.filter(function (h) { return !C.isRead(data, h); });
    var day = unread.filter(function (h) { return h.date && h.date >= now() - DAY; });
    return (day.length >= 3 ? day : unread).slice(0, S.DIGEST_MAX);
  }
  function digestDialog(items) {
    var list = digestItems(items);
    if (list.length < 2) { showToast(t("dg.few")); return; }
    var AI = window.orosFeedsAI;
    if (!AI) { aiSetupDialog(); return; }
    AI.ready().then(function (cf) {
      if (!cf) { aiSetupDialog(); return; }
      var dlg = makeDialog("dg-dlg");
      dlg.classList.add("wide");
      dlg.appendChild(el("h2", "dlg-title", t("dg.title")));
      var status = el("p", "dlg-hint", t("dg.asking", { name: cf.name, n: list.length }));
      status.id = "dg-status";
      dlg.appendChild(status);
      var box = el("div", "dg-list");
      dlg.appendChild(box);
      var acts = el("div", "dlg-actions");
      var ctl = new AbortController();
      var close = button(t("dlg.close"), "", function () { ctl.abort(); dlg.close(); });
      acts.appendChild(close);
      var mk = button(t("dg.markAll"), "primary", function () {
        if (C.markItems(data, list, 1, now())) { saveData(); recount(); renderSide(); renderList(); }
        dlg.close();
        showToast(t("dg.marked", { n: list.length }));
      });
      mk.id = "dg-mark";
      mk.hidden = true;
      acts.appendChild(mk);
      dlg.appendChild(acts);
      dlg.addEventListener("close", function () { ctl.abort(); });
      document.body.appendChild(dlg);
      dlg.showModal();
      var q = S.digestPrompt(list.map(function (h) {
        var f = C.feedById(data, h.feed);
        return { title: h.title, feed: f ? f.title : "", snip: h.snip || h.sum || "" };
      }), LANG);
      AI.ask(cf, q, ctl.signal, function () {}, function (alt) {
        status.textContent = t("dg.asking", { name: alt.name, n: list.length });
      }).then(function (txt) {
        var groups = S.parseDigest(txt, q.n);
        if (!groups) { status.textContent = t("dg.bad"); return; }
        status.textContent = t("dg.from", { name: cf.name, n: list.length });
        groups.forEach(function (g) {
          var sec = el("section", "dg-group");
          sec.appendChild(el("h3", "dg-title", g.title));
          if (g.summary) sec.appendChild(el("p", "dg-sum", g.summary));
          var ul = el("ul", "dg-items");
          g.items.forEach(function (k) {
            var h = list[k], f = C.feedById(data, h.feed);
            var li = el("li");
            var b = el("button", "link-btn dg-item", h.title || h.link || "");
            b.type = "button";
            b.addEventListener("click", function () { dlg.close(); openSearchTarget({ item: h.id }); });
            li.appendChild(b);
            if (f) li.appendChild(el("span", "dg-feed", " · " + f.title));
            ul.appendChild(li);
          });
          sec.appendChild(ul);
          if (g.words) {
            var hide = el("button", "link-btn dg-hide", t("dg.hide"));
            hide.type = "button";
            hide.addEventListener("click", function () {
              dlg.close();
              ruleDialog(null, { name: g.title.slice(0, 60), q: g.words, "in": "title", act: "read" });
            });
            sec.appendChild(hide);
          }
          box.appendChild(sec);
        });
        mk.hidden = false;
      }, function (e) {
        if (ctl.signal.aborted) return;
        status.textContent = AI.errorText(e, cf, t);
      });
    });
  }
  function summarise(id) {
    if (!openItem || openItem.id !== id) return;
    var s = sums[id];
    if (s && s.state === "busy") return;
    if (s && s.state === "done") { s.hidden = !s.hidden; renderReader(); return; }
    var it = itemOf(id) || {};
    var text = articlePlain();
    if (!text) { showToast(t("ai.nothing")); return; }
    var AI = window.orosFeedsAI;
    if (!AI) { aiSetupDialog(); return; }
    AI.ready().then(function (cf) {
      if (!cf) { aiSetupDialog(); return; }
      if (!openItem || openItem.id !== id) return;
      var q = S.summaryPrompt(it.title || "", text, LANG);
      var my = { state: "busy", text: "", err: "", ctl: new AbortController(), name: cf.name, hidden: false };
      if (sums[id] && sums[id].ctl) try { sums[id].ctl.abort(); } catch (e) {}
      sums[id] = my;
      sumOrder = sumOrder.filter(function (k) { return k !== id; }).concat(id);
      while (sumOrder.length > 30) delete sums[sumOrder.shift()];
      renderReader();
      AI.ask(cf, q, my.ctl.signal, function (txt) {
        if (sums[id] !== my) return;
        my.text = txt;
        var node = document.getElementById("sum-text");
        if (node && openItem && openItem.id === id) node.textContent = txt;
      }, function (alt) {
        // The local server failed: the Assistant's online stand-in answers.
        if (sums[id] !== my) return;
        my.name = alt.name;
        if (openItem && openItem.id === id) renderReader();
      }).then(function (txt) {
        if (sums[id] !== my) return;
        my.text = String(txt || "").trim();
        my.state = my.text ? "done" : "err";
        if (!my.text) my.err = t("ai.empty");
      }, function (e) {
        if (sums[id] !== my) return;
        if (my.ctl.signal.aborted) { delete sums[id]; return; }
        my.state = "err";
        my.err = AI.errorText(e, cf, t);
      }).then(function () {
        my.ctl = null;
        if (openItem && openItem.id === id) renderReader();
      });
    });
  }
  // Translate (translate/panel.js, TRANSLATE T3): the article's text on
  // the device; the translation is shown in the panel, never stored.
  function translateArticle() {
    var text = articlePlain();
    if (!text) { showToast(t("tr.none")); return; }
    var it = (openItem && (openItem.head || openItem.saved || itemOf(openItem.id))) || {};
    translatePanel({ text: (it.title ? it.title + "\n\n" : "") + text, lang: LANG }, function () { showToast(t("tr.fail")); });
  }
  function translatePanel(o, fail) {
    if (window.OrosTranslatePanel) { window.OrosTranslatePanel.open(o); return; }
    var v = window.orosI18n && window.orosI18n.ver, s = document.createElement("script");
    s.src = "../translate/panel.js" + (v ? "?v=" + encodeURIComponent(v) : "");
    s.onload = function () { if (window.OrosTranslatePanel) window.OrosTranslatePanel.open(o); else fail(); };
    s.onerror = fail;
    document.head.appendChild(s);
  }
  function renderSumBox() {
    var s = openItem && sums[openItem.id];
    if (!s || s.hidden) return;
    var id = openItem.id;
    var box = el("div", "sum-box");
    box.id = "sum-box";
    var head = el("div", "sum-head");
    head.appendChild(el("span", "sum-title", t("ai.sumTitle") + " · " + s.name));
    var acts = el("span", "bar-acts");
    function act(label, fn) {
      var b = el("button", "link-btn", label);
      b.type = "button";
      b.addEventListener("click", fn);
      acts.appendChild(b);
    }
    if (s.state === "busy") act(t("ai.stop"), function () { if (s.ctl) s.ctl.abort(); });
    if (s.state === "done") act(t("ai.copy"), function () { copyText(s.text); });
    if (s.state === "err") act(t("ai.again"), function () { delete sums[id]; summarise(id); });
    if (s.state !== "busy") act(t("dlg.close"), function () { if (s.state === "done") s.hidden = true; else delete sums[id]; renderReader(); });
    head.appendChild(acts);
    box.appendChild(head);
    var txt = el("div", "sum-text", s.text || (s.state === "busy" ? t("ai.asking", { name: s.name }) : ""));
    txt.id = "sum-text";
    txt.setAttribute("aria-live", "polite");
    box.appendChild(txt);
    if (s.state === "err") box.appendChild(el("p", "sum-err", s.err));
    box.appendChild(el("p", "sum-note", t("ai.sent", { name: s.name })));
    $("art-bars").appendChild(box);
  }
  function aiSetupDialog() {
    var dlg = makeDialog("ai-dlg");
    dlg.appendChild(el("h2", "dlg-title", t("ai.sum")));
    var open = shellOpenAt();
    dlg.appendChild(el("p", "dlg-text", t("ai.none")));
    if (!open) dlg.appendChild(el("p", "dlg-hint", t("ai.noAssistant")));
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("dlg.cancel"), "", function () { dlg.close(); }));
    if (open) acts.appendChild(button(t("ai.noneBtn"), "primary", function () { dlg.close(); open("assistant", {}); }));
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
  }
  function openInMail(mt) {
    var open = shellOpenAt();
    if (!open || !mt) return;
    open("mail", { acct: mt.acct, folder: mt.folder, uid: mt.uid });
  }

  // ---------- 10. Actions: read, star, later, mark all ----------
  function toggleRead(id) {
    var it = itemOf(id);
    if (!it) return;
    var state = C.isRead(data, it) ? 0 : 1;
    if (C.markItems(data, [it], state, now())) {
      sticky[id] = 1;
      saveData();
      recount();
      renderSide();
      renderList();
      renderReader();
      renderBar();
    }
  }

  function toggleSaved(id, field) {
    updateSaved(id, function (rec) { rec[field] = rec[field] ? 0 : 1; });
  }
  // Star, Read later and tags live on one saved record (synced); the
  // record goes when none is left.
  function updateSaved(id, change) {
    var t0 = now();
    var sv = C.savedById(data, id);
    var h = heads[id];
    if (!sv) {
      if (!h) return;
      var p = Promise.resolve(openItem && openItem.id === id && openItem.body ? openItem.body : null);
      p.then(function (b) {
        return b || getBody(id);
      }).then(function (b) {
        if (C.savedById(data, id)) { updateSaved(id, change); return; }
        var sum = b ? C.textOf(b.html).slice(0, 2000) : h.snip;
        var rec = { id: id, feed: h.feed, title: h.title, link: h.link, date: h.date, author: h.author, sum: sum,
                    star: 0, later: 0, tags: [], m: Math.max(t0, (data.tombs["i:" + id] || 0) + 1) };
        change(rec);
        if (!rec.star && !rec.later && !rec.tags.length) return;
        data.items.push(rec);
        saveData();
        afterSaved();
      });
      return;
    }
    change(sv);
    sv.m = Math.max(t0, sv.m + 1);
    if (!sv.star && !sv.later && !sv.tags.length) {
      data.items = data.items.filter(function (x) { return x.id !== id; });
      data.tombs["i:" + id] = sv.m;
    }
    saveData();
    afterSaved();
  }
  function afterSaved() {
    if (openItem) openItem.saved = C.savedById(data, openItem.id);
    renderSide();
    renderList();
    renderReader();
  }

  function markAllDialog() {
    var dlg = makeDialog("mark-dlg");
    dlg.appendChild(el("h2", "dlg-title", t("mark.title") + " · " + selTitle()));
    var acts = el("div", "dlg-col");
    [["mark.all", 0], ["mark.day", DAY], ["mark.week", 7 * DAY]].forEach(function (o) {
      acts.appendChild(button(t(o[0]), o[1] ? "" : "primary", function () { dlg.close(); markAll(o[1]); }));
    });
    acts.appendChild(button(t("dlg.cancel"), "", function () { dlg.close(); }));
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
  }
  function markAll(age) {
    var t0 = now(), upTo = age ? t0 - age : t0;
    var ids = selFeeds();
    var set = {};
    ids.forEach(function (id) { set[id] = 1; });
    var watch = selKind() === "watch";
    var affected = (watch ? selAll().filter(function (h) { return heads[h.id]; }) : Object.keys(heads).map(function (id) { return heads[id]; }))
      .filter(function (h) { return set[h.feed] && h.date <= upTo && !C.isRead(data, h); });
    if (!affected.length) return;
    if (!watch) {   // a watched list marks only its own articles, one by one
      // per feed: the newest affected date is the cut (articles newer than
      // "now" on this device's clock cannot exist: the parser caps them)
      var cutBy = {};
      affected.forEach(function (h) { if (!(cutBy[h.feed] >= h.date)) cutBy[h.feed] = h.date; });
      Object.keys(cutBy).forEach(function (fid) { C.markAllBefore(data, [fid], age ? upTo : cutBy[fid], t0); });
    }
    // anything still unread under the cut (explicit unread marks) is now read
    C.markItems(data, affected.filter(function (h) { return !C.isRead(data, h); }), 1, t0);
    saveData();
    sticky = {};
    renderAll();
    showUndo(t("mark.done", { n: affected.length }), function () {
      C.markItems(data, affected, 0, now());
      saveData();
      renderAll();
    });
  }

  // ---------- 11. Dialogs: add, feed, folder, settings, OPML ----------
  function folderSelect(current) {
    var sel = el("select");
    sel.id = "folder-sel";
    var o0 = el("option", "", t("side.noFolder"));
    o0.value = "";
    sel.appendChild(o0);
    C.sortFolders(data.folders).forEach(function (d) {
      var o = el("option", "", d.name);
      o.value = d.id;
      if (d.id === current) o.selected = true;
      sel.appendChild(o);
    });
    var on = el("option", "", t("add.newFolder"));
    on.value = "+";
    sel.appendChild(on);
    return sel;
  }
  function wireNewFolder(sel, box) {
    var inp = el("input");
    inp.type = "text";
    inp.maxLength = 60;
    inp.placeholder = t("add.folderName");
    inp.setAttribute("aria-label", t("add.folderName"));
    inp.hidden = true;
    inp.className = "mt";
    box.appendChild(inp);
    sel.addEventListener("change", function () { inp.hidden = sel.value !== "+"; if (!inp.hidden) inp.focus(); });
    return function () {
      if (sel.value !== "+") return sel.value;
      var name = inp.value.replace(/\s+/g, " ").trim().slice(0, 60);
      if (!name) return "";
      return folderByName(name, true);
    };
  }
  function folderByName(name, create) {
    var low = name.toLowerCase();
    for (var i = 0; i < data.folders.length; i++) if (data.folders[i].name.toLowerCase() === low) return data.folders[i].id;
    if (!create) return "";
    var id = C.newId("d", now());
    var ord = data.folders.reduce(function (m, d) { return Math.max(m, d.ord + 1); }, 0);
    data.folders.push({ id: id, name: name, ord: ord, m: now() });
    return id;
  }

  function addDialog(prefill) {
    var dlg = makeDialog("add-dlg");
    dlg.classList.add("wide");
    dlg.appendChild(el("h2", "dlg-title", t("add.title")));
    var form = el("form");
    var lbl = el("label", "dlg-lbl", t("add.url"));
    lbl.htmlFor = "add-url";
    form.appendChild(lbl);
    var row = el("div", "inline");
    var inp = el("input");
    inp.type = "text";            // not "url": "site.gr" without https:// must pass
    inp.inputMode = "url";
    inp.id = "add-url";
    inp.placeholder = t("add.ph");
    inp.autocomplete = "off";
    inp.setAttribute("autocapitalize", "off");
    inp.spellcheck = false;
    inp.value = prefill || "";
    row.appendChild(inp);
    var find = button(t("add.find"), "primary small");
    find.type = "submit";
    row.appendChild(find);
    form.appendChild(row);
    var status = el("p", "dlg-hint");
    status.setAttribute("aria-live", "polite");
    form.appendChild(status);
    dlg.appendChild(form);
    var res = el("div", "found");
    dlg.appendChild(res);
    var other = el("div", "add-other");
    if (XP) {
      var bx = el("button", "link-btn", t("xp.btn"));
      bx.type = "button";
      bx.id = "add-explore";
      bx.addEventListener("click", function () { dlg.close(); exploreDialog(""); });
      other.appendChild(bx);
    }
    var bm = el("button", "link-btn", t("mailf.btn"));
    bm.type = "button";
    bm.id = "add-mail";
    bm.addEventListener("click", function () { dlg.close(); mailDialog(); });
    other.appendChild(bm);
    var bi = el("button", "link-btn", t("imp.btn"));
    bi.type = "button";
    bi.id = "add-import";
    bi.addEventListener("click", function () { dlg.close(); importDialog(); });
    other.appendChild(bi);
    // R2: a page without a feed
    var bp = el("button", "link-btn", t("page.btn"));
    bp.type = "button";
    bp.id = "add-page";
    bp.addEventListener("click", function () {
      var v = inp.value.trim();
      if (!C.normUrl(v)) { status.className = "dlg-err"; status.textContent = t("page.needUrl"); inp.focus(); return; }
      dlg.close();
      pageDialog(v);
    });
    other.insertBefore(bp, other.firstChild);
    // R3: any page into Read later
    var bl = el("button", "link-btn", t("later.btn"));
    bl.type = "button";
    bl.id = "add-later";
    bl.addEventListener("click", function () {
      var v = inp.value.trim();
      if (!C.normUrl(v)) { status.className = "dlg-err"; status.textContent = t("page.needUrl"); inp.focus(); return; }
      dlg.close();
      readLater(v, "");
    });
    other.insertBefore(bl, bp.nextSibling);
    dlg.appendChild(other);
    var acts = el("div", "dlg-actions");
    var go = button(t("add.go"), "primary");
    go.hidden = true;
    acts.appendChild(button(t("dlg.cancel"), "", function () { dlg.close(); }));
    acts.appendChild(go);
    dlg.appendChild(acts);
    var found = [], token = 0;
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var v = inp.value.trim();
      if (!v) return;
      if (!C.normUrl(v)) { status.textContent = t("add.bad"); status.className = "dlg-err"; return; }
      var my = ++token;
      status.className = "dlg-hint";
      status.textContent = t("add.finding");
      res.innerHTML = "";
      go.hidden = true;
      find.disabled = true;
      discoverFeeds(v).then(function (list) {
        if (my !== token) return;
        find.disabled = false;
        found = list;
        if (!list.length) { status.className = "dlg-err"; status.textContent = t("add.none"); return; }
        status.textContent = "";
        renderFound();
      }, function (err) {
        if (my !== token) return;
        find.disabled = false;
        status.className = "dlg-err";
        if (err.code === "needbridge") {
          status.textContent = t("add.needBridge", { site: SOCIAL_NAMES[err.extra] || err.extra }) + " ";
          var gs = button(t("add.toSettings"), "small", function () { dlg.close(); settingsDialog("bridge"); });
          gs.id = "add-bridge-go";
          status.appendChild(gs);
          return;
        }
        status.textContent = err.code === "bad" ? t("add.bad") : (err.code === "notfeed" ? t("add.none") : errText(err));
      });
    });
    function renderFound() {
      res.innerHTML = "";
      res.appendChild(el("div", "dlg-lbl", t("add.pick")));
      var ul = el("ul", "found-list");
      found.forEach(function (f, i) {
        var li = el("li");
        var lab = el("label", "found-row");
        var cb = el("input");
        cb.type = "checkbox";
        cb.checked = !f.have && i === found.findIndex(function (x) { return !x.have; });
        cb.disabled = f.have;
        cb.setAttribute("data-i", String(i));
        lab.appendChild(cb);
        var tx = el("span", "found-tx");
        tx.appendChild(el("span", "found-name", f.title));
        var bits = [f.have ? t("add.have") : "", f.tag && f.tag !== "yt-long" && f.tag !== "yt-shorts" ? tagText(f.tag) : "",
                    t("add.items", { n: f.items }), f.last ? t("add.last", { when: ago(f.last) }) : ""].filter(Boolean);
        tx.appendChild(el("span", "found-meta", bits.join(" · ")));
        tx.appendChild(el("span", "found-url", f.url));
        lab.appendChild(tx);
        li.appendChild(lab);
        ul.appendChild(li);
      });
      res.appendChild(ul);
      var fl = el("label", "dlg-lbl", t("add.folder"));
      fl.htmlFor = "folder-sel";
      res.appendChild(fl);
      var sel = folderSelect(selKind() === "folder" ? selId() : "");
      res.appendChild(sel);
      var folderOf = wireNewFolder(sel, res);
      go.hidden = !found.some(function (f) { return !f.have; });
      go.onclick = function () {
        var picks = [].filter.call(res.querySelectorAll("input[type=checkbox]"), function (c) { return c.checked && !c.disabled; })
          .map(function (c) { return found[+c.getAttribute("data-i")]; });
        if (!picks.length) return;
        var folder = folderOf();
        go.disabled = true;
        picks.reduce(function (p, f) { return p.then(function () { return subscribe(f, folder); }); }, Promise.resolve()).then(function () {
          saveData();
          dlg.close();
          showToast(picks.length === 1 ? t("add.done", { name: picks[0].title }) : t("add.doneN", { n: picks.length }));
          select("f:" + picks[0].id);
        });
      };
    }
    document.body.appendChild(dlg);
    dlg.showModal();
    inp.focus();
    if (prefill) find.click();
  }

  // ---------- SUGGEST-1: suggested sources ----------
  // Tabs by subject with a card per source; Follow subscribes at once
  // (the first read follows), nothing is ever added without a press.
  function exploreDialog(startTab) {
    if (!XP) return;
    var dlg = makeDialog("xp-dlg");
    dlg.classList.add("wide", "xp-dlg");
    dlg.appendChild(el("h2", "dlg-title", t("xp.title")));
    dlg.appendChild(el("p", "dlg-hint", t("xp.hint")));
    var q = el("input");
    q.type = "search";
    q.id = "xp-q";
    q.className = "xp-q";
    q.placeholder = t("xp.search");
    q.setAttribute("aria-label", t("xp.search"));
    q.autocomplete = "off";
    dlg.appendChild(q);
    var tabs = el("div", "xp-tabs");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", t("xp.title"));
    dlg.appendChild(tabs);
    var panel = el("div", "xp-grid");
    panel.id = "xp-panel";
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-live", "polite");
    dlg.appendChild(panel);
    var opt = el("label", "xp-opt");
    var cb = el("input");
    cb.type = "checkbox";
    cb.id = "xp-folders";
    cb.checked = prefs.xpFolders !== 0;
    cb.addEventListener("change", function () { prefs.xpFolders = cb.checked ? 1 : 0; savePrefs(); });
    opt.appendChild(cb);
    opt.appendChild(el("span", "", t("xp.folders")));
    dlg.appendChild(opt);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("xp.close"), "", function () { dlg.close(); }));
    dlg.appendChild(acts);

    var order = XP.tabsFor(LANG);
    var cur = order.indexOf(startTab) >= 0 ? startTab : (order.indexOf(prefs.xpTab) >= 0 ? prefs.xpTab : order[0]);
    function desc(s) { return t("xp.s." + s.id); }
    function have(s) { return !!C.feedById(data, C.feedId(s.url)); }
    function drawTabs() {
      tabs.innerHTML = "";
      var searching = !!q.value.trim();
      order.forEach(function (id) {
        var b = el("button", "chip xp-tab" + (!searching && id === cur ? " on" : ""), t("xp.t." + id));
        b.type = "button";
        b.id = "xp-tab-" + id;
        b.setAttribute("role", "tab");
        b.setAttribute("aria-selected", !searching && id === cur ? "true" : "false");
        b.setAttribute("aria-controls", "xp-panel");
        b.tabIndex = !searching && id === cur ? 0 : -1;
        b.addEventListener("click", function () {
          cur = id; prefs.xpTab = id; savePrefs();
          q.value = "";
          draw();
          b = $("xp-tab-" + id);
          if (b) { b.focus(); b.scrollIntoView({ block: "nearest", inline: "nearest" }); }
        });
        tabs.appendChild(b);
      });
    }
    tabs.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      var i = order.indexOf(cur) + (e.key === "ArrowRight" ? 1 : -1);
      var b = $("xp-tab-" + order[(i + order.length) % order.length]);
      if (b) b.click();
    });
    function card(s) {
      var c = el("div", "xp-card");
      var head = el("div", "xp-head");
      head.appendChild(el("span", "xp-name", s.name));
      var lg = el("span", "xp-lang", s.lang.toUpperCase());
      lg.title = t("xp.lang." + s.lang);
      lg.setAttribute("aria-label", t("xp.lang." + s.lang));
      head.appendChild(lg);
      c.appendChild(head);
      c.appendChild(el("p", "xp-desc", desc(s)));
      var foot = el("div", "xp-foot");
      foot.appendChild(el("span", "xp-host", XP.host(s.url)));
      var on = have(s);
      var b = el("button", "dlg-btn small" + (on ? " xp-on" : " primary"), on ? "✓ " + t("xp.following") : "+ " + t("xp.follow"));
      b.type = "button";
      b.setAttribute("data-xp", s.id);
      b.disabled = on;
      b.setAttribute("aria-label", (on ? t("xp.following") : t("xp.follow")) + ": " + s.name);
      b.addEventListener("click", function () { follow(s, b); });
      foot.appendChild(b);
      c.appendChild(foot);
      return c;
    }
    function draw() {
      drawTabs();
      panel.innerHTML = "";
      var list = XP.pick(cur, q.value, desc);
      panel.setAttribute("aria-labelledby", q.value.trim() ? "xp-q" : "xp-tab-" + cur);
      if (!list.length) { panel.appendChild(el("p", "dlg-hint", t("xp.none"))); return; }
      list.forEach(function (s) { panel.appendChild(card(s)); });
    }
    function follow(s, b) {
      if (have(s)) return;
      var folder = cb.checked ? folderByName(t("xp.t." + s.tab), true) : "";
      b.disabled = true;
      subscribe({ id: C.feedId(s.url), url: s.url, title: s.name, parsed: null }, folder).then(function (feed) {
        if (!feed) { b.disabled = false; return; }
        saveData();
        b.className = "dlg-btn small xp-on";
        b.textContent = "✓ " + t("xp.following");
        b.setAttribute("aria-label", t("xp.following") + ": " + s.name);
        showToast(t("xp.done", { name: s.name }));
        renderAll();
        refresh([feed.id], true);
      });
    }
    var qt = null;
    q.addEventListener("input", function () { clearTimeout(qt); qt = setTimeout(draw, 120); });
    draw();
    document.body.appendChild(dlg);
    dlg.showModal();
    var sel = $("xp-tab-" + cur);
    if (sel) { sel.focus(); sel.scrollIntoView({ block: "nearest", inline: "nearest" }); }
  }

  // R2: a feed from any page: pick the group of links that are its
  // articles, or watch the page for changes.
  function pageDialog(input) {
    var dlg = makeDialog("page-dlg");
    dlg.classList.add("wide");
    dlg.appendChild(el("h2", "dlg-title", t("page.title")));
    dlg.appendChild(el("p", "found-url", C.normUrl(input)));
    var status = el("p", "dlg-hint", t("page.reading"));
    status.setAttribute("aria-live", "polite");
    dlg.appendChild(status);
    var res = el("div", "found");
    dlg.appendChild(res);
    var acts = el("div", "dlg-actions");
    var go = button(t("add.go"), "primary");
    go.hidden = true;
    go.id = "page-go";
    acts.appendChild(button(t("dlg.cancel"), "", function () { dlg.close(); }));
    acts.appendChild(go);
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
    getPage(C.normUrl(input)).then(function (page) {
      var pageUrl = C.normUrl(page.url) || C.normUrl(input);
      var groups = C.linkGroups(page.text, pageUrl);
      status.textContent = groups.length ? t("page.pick") : t("page.noGroups");
      var ul = el("ul", "found-list");
      function row(value, name, meta, checked) {
        var li = el("li");
        var lab = el("label", "found-row");
        var rb = el("input");
        rb.type = "radio";
        rb.name = "page-kind";
        rb.value = value;
        rb.checked = checked;
        lab.appendChild(rb);
        var tx = el("span", "found-tx");
        tx.appendChild(el("span", "found-name", name));
        if (meta) tx.appendChild(el("span", "found-meta", meta));
        lab.appendChild(tx);
        li.appendChild(lab);
        ul.appendChild(li);
      }
      groups.forEach(function (g, i) {
        row("pick:" + g.sig, g.samples.join(" · "), t("page.links", { n: g.n }), i === 0);
      });
      row("watch", t("page.watch"), t("page.watchHint"), !groups.length);
      res.appendChild(ul);
      var fl = el("label", "dlg-lbl", t("add.folder"));
      fl.htmlFor = "folder-sel";
      res.appendChild(fl);
      var sel = folderSelect(selKind() === "folder" ? selId() : "");
      res.appendChild(sel);
      var folderOf = wireNewFolder(sel, res);
      go.hidden = false;
      go.onclick = function () {
        var pick = res.querySelector("input[name=page-kind]:checked");
        if (!pick) return;
        var v = pick.value;
        var url = v === "watch" ? C.pageFeedUrl(pageUrl, "watch") : C.pageFeedUrl(pageUrl, "pick", v.slice(5));
        var parsed = url ? C.parseFeed(page.text, url, now()) : null;
        if (!parsed) { status.className = "dlg-err"; status.textContent = t("add.none"); return; }
        var id = C.feedId(url);
        if (C.feedById(data, id)) { status.className = "dlg-err"; status.textContent = t("add.have"); return; }
        var title = parsed.title || C.siteOf(pageUrl);
        if (v === "watch") title = t("page.watchName", { name: title });
        go.disabled = true;
        subscribe({ id: id, url: url, title: title, parsed: parsed, via: page.via }, folderOf()).then(function (f) {
          saveData();
          dlg.close();
          if (!f) return;
          showToast(t("add.done", { name: f.title }));
          select("f:" + f.id);
        });
      };
    }, function (e) {
      status.className = "dlg-err";
      status.textContent = errText(e);
    });
  }

  function feedDialog(feed) {
    if (!feed) return;
    var dlg = makeDialog("feed-dlg");
    dlg.classList.add("wide");
    dlg.appendChild(el("h2", "dlg-title", t("feed.title")));
    var nl = el("label", "dlg-lbl", t("feed.name"));
    nl.htmlFor = "feed-name";
    dlg.appendChild(nl);
    var name = el("input");
    name.type = "text";
    name.id = "feed-name";
    name.maxLength = 200;
    name.value = feed.title;
    dlg.appendChild(name);
    var fl = el("label", "dlg-lbl", t("add.folder"));
    fl.htmlFor = "folder-sel";
    dlg.appendChild(fl);
    var sel = folderSelect(feed.folder);
    dlg.appendChild(sel);
    var folderOf = wireNewFolder(sel, dlg);
    var il = el("label", "dlg-lbl", t("feed.img"));
    il.htmlFor = "feed-img";
    dlg.appendChild(il);
    var img = el("select");
    img.id = "feed-img";
    [["-1", "feed.imgDef"], ["1", "feed.imgOn"], ["0", "feed.imgOff"]].forEach(function (o) {
      var op = el("option", "", t(o[1]));
      op.value = o[0];
      if (String(feed.img) === o[0]) op.selected = true;
      img.appendChild(op);
    });
    dlg.appendChild(img);
    var fl2 = el("label", "check");
    var full = el("input");
    full.type = "checkbox";
    full.id = "feed-full";
    full.checked = feed.full === 1;
    fl2.appendChild(full);
    fl2.appendChild(el("span", "", t("feed.full")));
    var isMail = C.isMailFeed(feed);
    if (!isMail) dlg.appendChild(fl2);
    var fl3 = el("label", "check");
    var notify = el("input");
    notify.type = "checkbox";
    notify.id = "feed-notify";
    notify.checked = feed.notify === 1;
    fl3.appendChild(notify);
    fl3.appendChild(el("span", "", t("feed.notify")));
    dlg.appendChild(fl3);
    if (isMail) {
      var mu = C.parseMailUrl(feed.url);
      dlg.appendChild(el("div", "dlg-lbl", t("mailf.folder")));
      dlg.appendChild(el("p", "mono", mu ? mu.folder : ""));
      dlg.appendChild(el("p", "dlg-hint", t("mailf.note")));
      if (mu && shellOpenAt()) {
        var om = el("button", "link-btn", t("mailf.openMail"));
        om.type = "button";
        om.addEventListener("click", function () { dlg.close(); shellOpenAt()("mail", { acct: mu.acct, folder: mu.folder }); });
        dlg.appendChild(om);
      }
    } else {
      dlg.appendChild(el("div", "dlg-lbl", t("feed.addr")));
      dlg.appendChild(el("p", "mono", feed.url));
    }
    if (feed.site) {
      dlg.appendChild(el("div", "dlg-lbl", t("feed.site")));
      var a = el("a", "mono", feed.site);
      a.href = feed.site;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      dlg.appendChild(a);
    }
    var s = fstate[feed.id];
    var info = [s && s.ok ? t("feed.last", { when: ago(s.ok) }) : t("feed.never"), s && s.via === "r" ? t("feed.via") : ""].filter(Boolean).join(" · ");
    dlg.appendChild(el("p", "dlg-hint", info));
    var fs = statsOf(feed.id);
    dlg.appendChild(el("p", "dlg-hint", fs.n ? t("feed.stats", { n: fmtNum(fs.week), when: ago(fs.last) }) : t("feed.statsNone")));
    var hl = health(feed);
    if (hl) dlg.appendChild(el("p", "dlg-err", t(hl === "quiet" ? "feed.quiet" : "feed.broken")));
    if (s && s.err) dlg.appendChild(el("p", "dlg-err", errText({ code: s.err, extra: s.code })));
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("feed.unsub"), "danger", function () {
      confirmDialog(t("feed.unsubQ", { name: feed.title }), t("dlg.delete"), function () { dlg.close(); unsubscribe(feed.id); });
    }));
    acts.appendChild(button(t("feed.refresh"), "", function () { dlg.close(); refresh([feed.id], true); }));
    acts.appendChild(button(t("dlg.save"), "primary", function () {
      var f = C.feedById(data, feed.id);
      if (!f) { dlg.close(); return; }
      var nv = name.value.replace(/\s+/g, " ").trim().slice(0, 200) || f.title;
      var folder = folderOf();
      var iv = +img.value, fv = full.checked ? 1 : 0, ntv = notify.checked ? 1 : 0;
      if (nv !== f.title || folder !== f.folder || iv !== f.img || fv !== f.full || ntv !== f.notify) {
        f.title = nv; f.folder = folder; f.img = iv; f.full = fv; f.notify = ntv; f.m = Math.max(now(), f.m + 1);
        saveData();
      }
      dlg.close();
      renderAll();
    }));
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  function unsubscribe(fid) {
    var f = C.feedById(data, fid);
    if (!f) return;
    var t0 = Math.max(now(), f.m + 1);
    data.feeds = data.feeds.filter(function (x) { return x.id !== fid; });
    data.tombs["f:" + fid] = t0;
    delete fstate[fid];
    saveData();
    saveState();
    dropFeedArticles(fid).then(function () {
      if (openItem && openItem.feed === fid && !C.savedById(data, openItem.id)) openItem = null;
      renderAll();
    });
  }

  function folderDialog(d) {
    if (!d) return;
    var dlg = makeDialog("folder-dlg");
    dlg.appendChild(el("h2", "dlg-title", t("folder.title")));
    var nl = el("label", "dlg-lbl", t("feed.name"));
    nl.htmlFor = "folder-name";
    dlg.appendChild(nl);
    var name = el("input");
    name.type = "text";
    name.id = "folder-name";
    name.maxLength = 60;
    name.value = d.name;
    dlg.appendChild(name);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("folder.del"), "danger", function () {
      confirmDialog(t("folder.delQ", { name: d.name }), t("dlg.delete"), function () {
        dlg.close();
        var t0 = now();
        data.feeds.forEach(function (f) { if (f.folder === d.id) { f.folder = ""; f.m = Math.max(t0, f.m + 1); } });
        data.folders = data.folders.filter(function (x) { return x.id !== d.id; });
        data.tombs["d:" + d.id] = Math.max(t0, d.m + 1);
        saveData();
        select("all");
      });
    }));
    if (shareHost()) {
      var sh = button(t("fs.share"), "", function () { dlg.close(); shareFeeds(d.id); });
      sh.id = "folder-share";
      acts.appendChild(sh);
    }
    acts.appendChild(button(t("dlg.save"), "primary", function () {
      var cur = C.folderById(data, d.id);
      var nv = name.value.replace(/\s+/g, " ").trim().slice(0, 60);
      if (cur && nv && nv !== cur.name) { cur.name = nv; cur.m = Math.max(now(), cur.m + 1); saveData(); }
      dlg.close();
      renderAll();
    }));
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  function settingsDialog(focus) {
    var dlg = makeDialog("set-dlg");
    dlg.classList.add("wide");
    dlg.appendChild(el("h2", "dlg-title", t("set.title")));
    function selectRow(id, label, opts, cur) {
      var l = el("label", "dlg-lbl", label);
      l.htmlFor = id;
      dlg.appendChild(l);
      var s = el("select");
      s.id = id;
      opts.forEach(function (o) {
        var op = el("option", "", o[1]);
        op.value = String(o[0]);
        if (o[0] === cur) op.selected = true;
        s.appendChild(op);
      });
      dlg.appendChild(s);
      return s;
    }
    function check(id, label, on) {
      var l = el("label", "check");
      var c = el("input");
      c.type = "checkbox";
      c.id = id;
      c.checked = !!on;
      l.appendChild(c);
      l.appendChild(el("span", "", label));
      dlg.appendChild(l);
      return c;
    }
    var rf = selectRow("set-refresh", t("set.refresh"), [0, 15, 30, 60, 180].map(function (v) { return [v, t("set.r" + v)]; }), C.setting(data, "refresh"));
    var so = selectRow("set-sort", t("set.sort"), [["new", t("set.new")], ["old", t("set.old")]], C.setting(data, "sort"));
    var vw = selectRow("set-view", t("set.view"), VIEWS.map(function (v) { return [v, t("view." + v)]; }), C.setting(data, "view"));
    var fo = selectRow("set-font", t("set.font"), [[1, t("set.f1")], [2, t("set.f2")], [3, t("set.f3")]], prefs.font);
    var wd = selectRow("set-width", t("set.width"), [[1, t("set.w1")], [2, t("set.w2")], [3, t("set.w3")]], prefs.width);
    var im = check("set-img", t("set.img"), C.setting(data, "img") === 1);
    var sc = check("set-scroll", t("set.scroll"), C.setting(data, "scroll") === 1);
    var dd = check("set-dedup", t("set.dedup"), C.setting(data, "dedup") === 1);
    dlg.appendChild(el("div", "dlg-lbl", t("set.more")));
    var more = el("div", "inline");
    var rb = button(t("set.rules"), "small", function () { dlg.close(); rulesDialog(); });
    rb.id = "set-rules";
    more.appendChild(rb);
    var stb = button(t("set.stats"), "small", function () { dlg.close(); statsDialog(); });
    stb.id = "set-stats";
    stb.disabled = !data.feeds.length;
    more.appendChild(stb);
    // STARTER-1: the projects' own feeds again, after removing them
    var stf = button(t("set.starter"), "small", function () {
      var n = C.restoreStarter(data, LANG, now());
      if (!n) { showToast(t("set.starterNone")); return; }
      dlg.close();
      saveData();
      var d = C.folderById(data, C.STARTER_FOLDER);
      renderAll();
      showToast(t("set.starterDone", { n: n, name: d ? d.name : "" }));
      refresh(null, false);
    });
    stf.id = "set-starter";
    more.appendChild(stf);
    if (shareHost() && data.feeds.length) {
      var shb = button(t("fs.shareAll"), "small", function () { dlg.close(); shareFeeds(""); });
      shb.id = "set-share";
      more.appendChild(shb);
    }
    var hlb = button(t("hl.all") + ((data.marks || []).length ? " (" + data.marks.length + ")" : ""), "small", function () { dlg.close(); marksDialog(); });
    hlb.id = "set-marks";
    more.appendChild(hlb);
    dlg.appendChild(more);
    // STRUCT-4: one relay address for all of orOS, set in Settings ›
    // Connected services › orOS relay; Feeds shows it and links there.
    dlg.appendChild(el("div", "dlg-lbl", t("set.relay")));
    dlg.appendChild(el("p", "dlg-hint", t("set.relayHint")));
    var mr = relayUrl();
    var rrow = el("p", "dlg-hint dim", t(mr ? "set.relayOwn" : "set.relayNone", { url: mr }) + " ");
    var rgo = button(t("set.relayGo"), "small", function () {
      dlg.close();
      try {
        var p = window.parent;
        if (p && p !== window && typeof p.__orosOpenAt === "function") p.__orosOpenAt("settings", { section: "services", item: "relay" });
      } catch (x) {}
    });
    rgo.id = "set-relay-go";
    rrow.appendChild(rgo);
    dlg.appendChild(rrow);
    // R1: the user's own RSSHub / RSS-Bridge for social networks
    var bl = el("label", "dlg-lbl", t("set.bridge"));
    bl.htmlFor = "set-bridge";
    dlg.appendChild(bl);
    dlg.appendChild(el("p", "dlg-hint", t("set.bridgeHint")));
    var brow = el("div", "inline");
    var binp = el("input");
    binp.type = "text";
    binp.inputMode = "url";
    binp.id = "set-bridge";
    binp.placeholder = t("set.bridgePh");
    binp.autocomplete = "off";
    binp.setAttribute("autocapitalize", "off");
    binp.spellcheck = false;
    binp.maxLength = 300;
    binp.value = bridgeBase();
    brow.appendChild(binp);
    var bstat = el("p", "dlg-hint");
    bstat.id = "set-bridge-status";
    bstat.setAttribute("aria-live", "polite");
    var bchk = button(t("set.bridgeCheck"), "small", function () {
      var b = S.normBridge(binp.value);
      if (!b) { bstat.className = "dlg-err"; bstat.textContent = t("set.bridgeInvalid"); return; }
      bstat.className = "dlg-hint";
      bstat.textContent = t("set.bridgeChecking");
      bchk.disabled = true;
      delete bridgeKinds[b];
      bridgeKind(b).then(function (k) {
        bchk.disabled = false;
        bstat.textContent = t("set.bridgeOk", { kind: k === "rsshub" ? "RSSHub" : "RSS-Bridge" });
      }, function () {
        bchk.disabled = false;
        bstat.className = "dlg-err";
        bstat.textContent = t("set.bridgeBad");
      });
    });
    bchk.id = "set-bridge-check";
    brow.appendChild(bchk);
    dlg.appendChild(brow);
    dlg.appendChild(bstat);
    var err = el("p", "dlg-err");
    dlg.appendChild(err);
    dlg.appendChild(el("div", "dlg-lbl", t("set.opml")));
    var io = el("div", "inline");
    io.appendChild(button(t("set.import"), "small", function () { dlg.close(); importOpml(); }));
    var ex = button(t("set.export"), "small", function () { exportOpml(); });
    ex.disabled = !data.feeds.length;
    io.appendChild(ex);
    var si = button(t("imp.btn"), "small", function () { dlg.close(); importDialog(); });
    si.id = "set-server";
    io.appendChild(si);
    io.appendChild(button(t("imp.file"), "small", function () { dlg.close(); importStarred(); }));
    io.appendChild(button(t("mailf.btn"), "small", function () { dlg.close(); mailDialog(); }));
    if (window.OrosGoogleImport && window.OrosFeedsYoutube && window.OrosGoogleImport.ready()) {
      var yb = button(t("yt.btn"), "small", function () { dlg.close(); ytDialog(); });
      yb.id = "set-youtube";
      io.appendChild(yb);
    }
    dlg.appendChild(io);
    if (recFile) {
      // .orosfeeds (11c3): save everything as one orOS file, open one
      // (adds what is missing) or its unzipped folder
      var oio = el("div", "inline");
      oio.style.marginTop = "8px";
      [["set-osave", "set.osave", "save", function () { recFile.save(); }],
       ["set-oopen", "set.oopen", "open", function () { recFile.open(); }],
       ["set-ofolder", "set.ofolder", "folder", function () { recFile.openFolder(); }]].forEach(function (r) {
        var ob = button(t(r[1]), "small", function () { dlg.close(); r[3](); });
        ob.id = r[0];
        ob.title = recFile.text(r[2]);
        oio.appendChild(ob);
      });
      dlg.appendChild(oio);
    }
    dlg.appendChild(el("p", "dlg-hint", t("set.keep")));
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("dlg.cancel"), "", function () { dlg.close(); }));
    acts.appendChild(button(t("dlg.save"), "primary", function () {
      var t0 = now(), ch = false;
      var bv = binp.value.trim() ? S.normBridge(binp.value) : "";
      if (binp.value.trim() && !bv) { bstat.className = "dlg-err"; bstat.textContent = t("set.bridgeInvalid"); binp.focus(); return; }
      ch = C.putSetting(data, "bridge", bv, t0) || ch;
      ch = C.putSetting(data, "refresh", +rf.value, t0) || ch;
      ch = C.putSetting(data, "sort", so.value, t0) || ch;
      ch = C.putSetting(data, "img", im.checked ? 1 : 0, t0) || ch;
      ch = C.putSetting(data, "scroll", sc.checked ? 1 : 0, t0) || ch;
      ch = C.putSetting(data, "dedup", dd.checked ? 1 : 0, t0) || ch;
      ch = C.putSetting(data, "view", vw.value, t0) || ch;
      if (ch) saveData();
      prefs.font = +fo.value;
      prefs.width = +wd.value;
      savePrefs();
      dlg.close();
      renderAll();
    }));
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
    if (focus === "bridge") { binp.scrollIntoView({ block: "center" }); binp.focus(); }
  }

  // ---------- 11b. Tags, rules, statistics ----------
  function newTag(name) {
    name = String(name || "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (!name) return "";
    var low = C.fold(name);
    for (var i = 0; i < data.tags.length; i++) if (C.fold(data.tags[i].name) === low) return data.tags[i].id;
    if (data.tags.length >= C.MAX_TAGS) { showToast(t("tags.limit")); return ""; }
    var id = C.newId("t", now());
    data.tags.push({ id: id, name: name, m: now() });
    return id;
  }
  function tagChecks(box, chosen) {
    var ul = el("ul", "tag-list");
    data.tags.slice().sort(function (a, b) { return a.name.localeCompare(b.name, locale()); }).forEach(function (g) {
      var li = el("li");
      var lab = el("label", "check");
      var cb = el("input");
      cb.type = "checkbox";
      cb.value = g.id;
      cb.checked = chosen.indexOf(g.id) >= 0;
      lab.appendChild(cb);
      lab.appendChild(el("span", "", g.name));
      li.appendChild(lab);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    return ul;
  }
  // The article's tags (a tag keeps the article, like a star).
  function tagsDialog(id) {
    var it = itemOf(id);
    if (!it) return;
    var sv = C.savedById(data, id);
    var dlg = makeDialog("tags-dlg");
    dlg.appendChild(el("h2", "dlg-title", t("tags.title")));
    dlg.appendChild(el("p", "dlg-hint clamp", it.title || ""));
    var listBox = el("div");
    dlg.appendChild(listBox);
    var ul = null;
    var picked = sv ? sv.tags.slice() : [];
    function draw() {
      listBox.innerHTML = "";
      if (!data.tags.length) listBox.appendChild(el("p", "dlg-hint", t("tags.none")));
      ul = tagChecks(listBox, picked);
    }
    draw();
    var form = el("form", "inline mt");
    var inp = el("input");
    inp.type = "text";
    inp.id = "tag-new";
    inp.maxLength = 40;
    inp.placeholder = t("tags.new");
    inp.setAttribute("aria-label", t("tags.new"));
    form.appendChild(inp);
    var add = button(t("tags.add"), "small");
    add.type = "submit";
    form.appendChild(add);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      picked = checked();
      var tid = newTag(inp.value);
      if (!tid) return;
      if (picked.indexOf(tid) < 0) picked.push(tid);
      inp.value = "";
      draw();
    });
    dlg.appendChild(form);
    function checked() { return ul ? [].filter.call(ul.querySelectorAll("input"), function (c) { return c.checked; }).map(function (c) { return c.value; }) : []; }
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("dlg.cancel"), "", function () { dlg.close(); }));
    acts.appendChild(button(t("dlg.save"), "primary", function () {
      var pick = checked();
      var pending = newTag(inp.value);   // typed but not added: counts
      if (pending && pick.indexOf(pending) < 0) pick.push(pending);
      dlg.close();
      var cur = C.savedById(data, id);
      var before = cur ? cur.tags.slice().sort().join() : "";
      if (pick.slice().sort().join() === before) { saveData(); renderSide(); return; }
      if (!cur && !pick.length) { saveData(); renderSide(); return; }
      updateSaved(id, function (rec) { rec.tags = pick; });
    }));
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
  }
  function tagDialog(g) {
    if (!g) return;
    var dlg = makeDialog("tag-dlg");
    dlg.appendChild(el("h2", "dlg-title", t("tag.title")));
    var nl = el("label", "dlg-lbl", t("feed.name"));
    nl.htmlFor = "tag-name";
    dlg.appendChild(nl);
    var name = el("input");
    name.type = "text";
    name.id = "tag-name";
    name.maxLength = 40;
    name.value = g.name;
    dlg.appendChild(name);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("tag.del"), "danger", function () {
      confirmDialog(t("tag.delQ", { name: g.name }), t("dlg.delete"), function () {
        dlg.close();
        var t0 = now();
        data.tags = data.tags.filter(function (x) { return x.id !== g.id; });
        data.tombs["t:" + g.id] = Math.max(t0, g.m + 1);
        data.items.forEach(function (x) {
          if (x.tags.indexOf(g.id) < 0) return;
          x.tags = x.tags.filter(function (y) { return y !== g.id; });
          x.m = Math.max(t0, x.m + 1);
          if (!x.star && !x.later && !x.tags.length) data.tombs["i:" + x.id] = x.m;
        });
        data.items = data.items.filter(function (x) { return x.star || x.later || x.tags.length; });
        saveData();
        select("all");
      });
    }));
    acts.appendChild(button(t("dlg.save"), "primary", function () {
      var cur = tagById(g.id);
      var nv = name.value.replace(/\s+/g, " ").trim().slice(0, 40);
      if (cur && nv && nv !== cur.name) { cur.name = nv; cur.m = Math.max(now(), cur.m + 1); saveData(); }
      dlg.close();
      renderAll();
    }));
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  function ruleSummary(r) {
    var act = { none: "rule.actNone", read: "rule.actRead", star: "rule.actStar", later: "rule.actLater", tag: "rule.actTag" }[r.act];
    var bits = [r.q, t(act) + (r.act === "tag" && tagById(r.tag) ? " " + tagById(r.tag).name : "")];
    if (r.list) bits.push(t("rule.listed"));
    if (r.notify) bits.push(t("rule.notified"));
    return bits.join(" · ");
  }
  function rulesDialog() {
    var dlg = makeDialog("rules-dlg");
    dlg.classList.add("wide");
    dlg.appendChild(el("h2", "dlg-title", t("rules.title")));
    dlg.appendChild(el("p", "dlg-hint", t("rules.hint")));
    var ul = el("ul", "rule-list");
    if (!data.rules.length) dlg.appendChild(el("p", "dlg-hint", t("rules.none")));
    data.rules.slice().sort(function (a, b) { return a.name.localeCompare(b.name, locale()); }).forEach(function (r) {
      var li = el("li");
      var b = el("button", "rule-row");
      b.type = "button";
      b.appendChild(el("span", "rule-name", r.name));
      b.appendChild(el("span", "rule-sum", ruleSummary(r)));
      b.addEventListener("click", function () { dlg.close(); ruleDialog(r); });
      li.appendChild(b);
      ul.appendChild(li);
    });
    dlg.appendChild(ul);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("dlg.close"), "", function () { dlg.close(); }));
    var nb = button(t("rules.new"), "primary", function () { dlg.close(); ruleDialog(null); });
    nb.id = "rule-new";
    nb.disabled = data.rules.length >= C.MAX_RULES;
    acts.appendChild(nb);
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
  }
  // rule: an existing rule, or null with prefill { q, list, act, in }
  function ruleDialog(rule, prefill) {
    var r = rule || Object.assign({ name: "", q: "", "in": "title", scope: "", act: "none", tag: "", list: 0 }, prefill || {});
    var dlg = makeDialog("rule-dlg");
    dlg.classList.add("wide");
    dlg.appendChild(el("h2", "dlg-title", t("rule.title")));
    function field(id, label, node) {
      var l = el("label", "dlg-lbl", label);
      l.htmlFor = id;
      node.id = id;
      dlg.appendChild(l);
      dlg.appendChild(node);
      return node;
    }
    function choice(opts, cur) {
      var s = el("select");
      opts.forEach(function (o) {
        var op = el("option", "", o[1]);
        op.value = o[0];
        if (o[0] === cur) op.selected = true;
        s.appendChild(op);
      });
      return s;
    }
    var q = el("input");
    q.type = "text";
    q.maxLength = 200;
    q.value = r.q;
    q.spellcheck = false;
    field("rule-q", t("rule.q"), q);
    dlg.appendChild(el("p", "dlg-hint", t("rule.qHint")));
    var where = field("rule-in", t("rule.in"), choice([["title", t("rule.inTitle")], ["all", t("rule.inAll")]], r["in"]));
    var scopes = [["", t("rule.scopeAll")]];
    C.sortFolders(data.folders).forEach(function (d) { scopes.push(["d:" + d.id, d.name + " (" + t("add.folder") + ")"]); });
    data.feeds.slice().sort(function (a, b) { return a.title.localeCompare(b.title, locale()); }).forEach(function (f) { scopes.push(["f:" + f.id, f.title]); });
    var scope = field("rule-scope", t("rule.scope"), choice(scopes, r.scope));
    var act = field("rule-act", t("rule.act"), choice([["none", t("rule.actNone")], ["read", t("rule.actRead")], ["star", t("rule.actStar")],
      ["later", t("rule.actLater")], ["tag", t("rule.actTag")]], r.act));
    var tagOpts = data.tags.slice().sort(function (a, b) { return a.name.localeCompare(b.name, locale()); }).map(function (g) { return [g.id, g.name]; });
    tagOpts.push(["+", t("tags.new") + "…"]);
    var tagSel = choice(tagOpts, r.tag || (tagOpts.length > 1 ? tagOpts[0][0] : "+"));
    tagSel.id = "rule-tag";
    tagSel.setAttribute("aria-label", t("rule.actTag"));
    tagSel.className = "mt";
    dlg.appendChild(tagSel);
    var tagNew = el("input");
    tagNew.type = "text";
    tagNew.id = "rule-tag-new";
    tagNew.maxLength = 40;
    tagNew.placeholder = t("tags.new");
    tagNew.setAttribute("aria-label", t("tags.new"));
    tagNew.className = "mt";
    dlg.appendChild(tagNew);
    function sync() {
      tagSel.hidden = act.value !== "tag";
      tagNew.hidden = act.value !== "tag" || tagSel.value !== "+";
    }
    act.addEventListener("change", sync);
    tagSel.addEventListener("change", sync);
    sync();
    var ll = el("label", "check");
    var list = el("input");
    list.type = "checkbox";
    list.id = "rule-list";
    list.checked = !!r.list;
    ll.appendChild(list);
    ll.appendChild(el("span", "", t("rule.list")));
    dlg.appendChild(ll);
    var nl2 = el("label", "check");
    var notify = el("input");
    notify.type = "checkbox";
    notify.id = "rule-notify";
    notify.checked = !!r.notify;
    nl2.appendChild(notify);
    nl2.appendChild(el("span", "", t("rule.notify")));
    dlg.appendChild(nl2);
    var name = el("input");
    name.type = "text";
    name.maxLength = 60;
    name.value = r.name;
    name.placeholder = r.q || "";
    field("rule-name", t("rule.name"), name);
    var err = el("p", "dlg-err");
    dlg.appendChild(err);
    var acts = el("div", "dlg-actions");
    if (rule) {
      acts.appendChild(button(t("rule.del"), "danger", function () {
        confirmDialog(t("rule.delQ", { name: rule.name }), t("dlg.delete"), function () {
          dlg.close();
          data.rules = data.rules.filter(function (x) { return x.id !== rule.id; });
          data.tombs["r:" + rule.id] = Math.max(now(), rule.m + 1);
          saveData();
          if (prefs.sel === "r:" + rule.id) select("all"); else renderAll();
        });
      }));
    }
    acts.appendChild(button(t("dlg.cancel"), "", function () { dlg.close(); }));
    acts.appendChild(button(t("dlg.save"), "primary", function () {
      var qv = q.value.replace(/\s+/g, " ").trim();
      if (C.emptyQuery(C.parseQuery(qv)) || !C.parseQuery(qv).all.length) { err.textContent = t("rule.needQ"); q.focus(); return; }
      var av = act.value, tv = "";
      if (av === "tag") {
        tv = tagSel.value === "+" ? newTag(tagNew.value) : tagSel.value;
        if (!tv) { err.textContent = t("rule.needTag"); return; }
      }
      if (!rule && data.rules.length >= C.MAX_RULES) { err.textContent = t("rule.limit"); return; }
      var t0 = now();
      var rec = { id: rule ? rule.id : C.newId("r", t0), name: name.value.replace(/\s+/g, " ").trim().slice(0, 60) || qv.slice(0, 60),
                  q: qv, "in": where.value, scope: scope.value, act: av, tag: tv, list: list.checked ? 1 : 0, notify: notify.checked ? 1 : 0,
                  m: rule ? Math.max(t0, rule.m + 1) : Math.max(t0, 1) };
      data.rules = data.rules.filter(function (x) { return x.id !== rec.id; });
      data.rules.push(rec);
      saveData();
      dlg.close();
      if (rec.list) { search = null; select("r:" + rec.id); } else renderAll();
    }));
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
    q.focus();
  }

  function statsDialog() {
    var dlg = makeDialog("stats-dlg");
    dlg.classList.add("wide");
    dlg.appendChild(el("h2", "dlg-title", t("stats.title")));
    var week = 0;
    data.feeds.forEach(function (f) { week += statsOf(f.id).week; });
    dlg.appendChild(el("p", "dlg-hint", t("stats.sum", { feeds: data.feeds.length, week: fmtNum(Math.round(week)), unread: counts.all })));
    var wrap = el("div", "stats-wrap");
    var tb = el("table", "stats");
    var hd = el("tr");
    ["stats.feed", "stats.week", "stats.last", "stats.state"].forEach(function (k) { var th = el("th", "", t(k)); th.scope = "col"; hd.appendChild(th); });
    var thead = el("thead");
    thead.appendChild(hd);
    tb.appendChild(thead);
    var body = el("tbody");
    data.feeds.slice().sort(function (a, b) { return (statsOf(b.id).week - statsOf(a.id).week) || a.title.localeCompare(b.title, locale()); }).forEach(function (f) {
      var st1 = statsOf(f.id), hl = health(f), s0 = fstate[f.id];
      var tr = el("tr");
      var name = el("td");
      var a = el("button", "link-btn", f.title);
      a.type = "button";
      a.addEventListener("click", function () { dlg.close(); select("f:" + f.id); });
      name.appendChild(a);
      tr.appendChild(name);
      tr.appendChild(el("td", "num", st1.n ? fmtNum(st1.week) : "—"));
      tr.appendChild(el("td", "", st1.last ? ago(st1.last) : "—"));
      var state = hl ? t(hl === "quiet" ? "stats.quiet" : "stats.broken") : (s0 && s0.err ? errText({ code: s0.err, extra: s0.code }) : t("stats.ok"));
      tr.appendChild(el("td", hl || (s0 && s0.err) ? "bad" : "", state));
      body.appendChild(tr);
    });
    tb.appendChild(body);
    wrap.appendChild(tb);
    dlg.appendChild(wrap);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("dlg.close"), "primary", function () { dlg.close(); }));
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  function dialogHost() {
    try {
      var d = window.parent && window.parent !== window ? window.parent.orosDialog : null;
      if (d && typeof d.saveFile === "function") return d;
    } catch (e) {}
    return null;
  }
  function importOpml() {
    var host = dialogHost();
    var pick = host ? host.openFile(".opml,.xml,text/xml,text/x-opml,application/xml") : localOpen(".opml,.xml");
    pick.then(opmlFromFile).catch(function () {});
  }
  // Also the way in for a file from the system's "Open with" (shell fileopen.js).
  function opmlFromFile(file) {
    return Promise.resolve(file).then(function (file) {
      if (!file) return;
      if (file.size > 4 * 1024 * 1024) { showToast(t("opml.bad")); return; }
      return file.text().then(function (text) {
        var list = C.parseOpml(text);
        if (list === null) { showToast(t("opml.bad")); return; }
        list = list.filter(function (x) { return !C.feedById(data, C.feedId(x.url)); });
        if (!list.length) { showToast(t("opml.none")); return; }
        if (C.MAX_FEEDS - data.feeds.length <= 0) { showToast(t("add.limit")); return; }
        var ids = addFeedList(list).ids;
        saveData();
        showToast(t("add.doneN", { n: ids.length }));
        renderAll();
        refresh(ids, false);
      });
    }).catch(function () {});
  }
  // The OPML import's way of adding feeds, also used by the YouTube
  // import: [{ url, title, site, folder (a name) }] not yet here → new
  // feeds (ids from the address; newer than an old tombstone), up to
  // the limit. Returns { ids, folders: the folder ids it created }.
  function addFeedList(list) {
    var room = C.MAX_FEEDS - data.feeds.length, t0 = now(), ids = [], made = [];
    list.slice(0, Math.max(0, room)).forEach(function (x) {
      var id = C.feedId(x.url);
      if (!id || C.feedById(data, id)) return;
      var folder = "";
      if (x.folder) {
        folder = folderByName(x.folder, false);
        if (!folder) { folder = folderByName(x.folder, true); made.push(folder); }
      }
      data.feeds.push({ id: id, url: x.url, title: x.title || C.siteOf(x.url), site: x.site, folder: folder, img: -1,
                        m: Math.max(t0, (data.tombs["f:" + id] || 0) + 1) });
      ids.push(id);
    });
    return { ids: ids, folders: made };
  }

  // ---------- 11c2. YouTube subscriptions (youtube.js, /google-import.js) ----------
  // One-time and read-only: sign in to Google, read the subscribed
  // channels, give the access back. Each ticked channel becomes its
  // public feed (no account involved afterwards), added like an OPML
  // import: one write, then Undo (the feeds and a folder it made go,
  // tombstoned like an unsubscribe).
  function ytDialog() {
    var GI = window.OrosGoogleImport, YT = window.OrosFeedsYoutube;
    if (!GI || !YT) return;
    var dlg = makeDialog("yt-dlg");
    dlg.classList.add("wide");
    dlg.appendChild(el("h2", "dlg-title", t("yt.title")));
    dlg.appendChild(el("p", "dlg-hint", t("yt.text")));
    var status = el("p", "dlg-hint", t("yt.wait"));
    status.setAttribute("aria-live", "polite");
    dlg.appendChild(status);
    var res = el("div", "found");
    dlg.appendChild(res);
    dlg.appendChild(el("p", "dlg-hint dim", t("yt.own")));
    var acts = el("div", "dlg-actions");
    var go = button(t("add.go"), "primary");
    go.hidden = true;
    var busy = true;
    var cancelBtn = button(t("dlg.cancel"), "", function () { dlg.close(); });
    acts.appendChild(cancelBtn);
    acts.appendChild(go);
    dlg.appendChild(acts);
    dlg.addEventListener("close", function () { if (busy) GI.cancel(); });
    document.body.appendChild(dlg);
    dlg.showModal();
    // The sign-in window opens here, still inside the click.
    GI.run({
      scope: GI.SCOPES.youtube,
      progress: function (n) { status.textContent = t("yt.read", { n: n }); },
      read: function (token, api) { return YT.read(api, function (n) { status.textContent = t("yt.read", { n: n }); }); }
    }).then(function (r) {
      busy = false;
      if (!dlg.open) return;
      cancelBtn.textContent = t("dlg.close");
      var chans = r.data || [];
      if (!chans.length) { status.textContent = t("yt.empty"); return; }
      var fresh = chans.filter(function (c) { return !C.feedById(data, C.feedId(c.url)); });
      status.textContent = t("yt.sum", { n: fresh.length, have: chans.length - fresh.length });
      if (!fresh.length) { status.textContent += " " + t("yt.nothing"); return; }
      cancelBtn.textContent = t("dlg.cancel");
      var bar = el("div", "inline mt");
      bar.appendChild(el("div", "dlg-lbl", t("yt.pick")));
      var ul = el("ul", "found-list");
      function boxes() { return [].slice.call(ul.querySelectorAll("input[type=checkbox]")); }
      function count() {
        var n = boxes().filter(function (b) { return b.checked; }).length;
        go.textContent = t("yt.go", { n: n });
        go.disabled = !n;
      }
      bar.appendChild(button(t("yt.all"), "small", function () { boxes().forEach(function (b) { b.checked = true; }); count(); }));
      bar.appendChild(button(t("yt.none"), "small", function () { boxes().forEach(function (b) { b.checked = false; }); count(); }));
      res.appendChild(bar);
      fresh.forEach(function (c, i) {
        var li = el("li");
        var lab = el("label", "found-row");
        var cb = el("input");
        cb.type = "checkbox";
        cb.value = String(i);
        cb.checked = true;
        lab.appendChild(cb);
        var tx = el("span", "found-tx");
        tx.appendChild(el("span", "found-name", c.title));
        tx.appendChild(el("span", "found-url", c.site));
        lab.appendChild(tx);
        li.appendChild(lab);
        ul.appendChild(li);
      });
      ul.addEventListener("change", count);
      res.appendChild(ul);
      var fw = el("label", "found-row mt");
      var inFolder = el("input");
      inFolder.type = "checkbox";
      inFolder.checked = true;
      fw.appendChild(inFolder);
      fw.appendChild(el("span", "found-tx", t("yt.folder")));
      res.appendChild(fw);
      go.hidden = false;
      count();
      go.onclick = function () {
        var picks = boxes().filter(function (b) { return b.checked; }).map(function (b) { return fresh[+b.value]; });
        if (!picks.length) return;
        if (C.MAX_FEEDS - data.feeds.length <= 0) { showToast(t("add.limit")); return; }
        var got = addFeedList(picks.map(function (c) {
          return { url: c.url, title: c.title, site: c.site, folder: inFolder.checked ? "YouTube" : "" };
        }));
        saveData();                                  // one write, one dirty mark
        dlg.close();
        renderAll();
        refresh(got.ids, false);
        showUndo(t("add.doneN", { n: got.ids.length }), function () { ytUndo(got); });
      };
    }, function (e) {
      busy = false;
      if (!dlg.open) return;
      cancelBtn.textContent = t("dlg.close");
      status.textContent = GI.message(e, LANG === "el" ? "el" : "en");
    });
  }
  // Undo: each feed goes the way an unsubscribe does (tombstone newer
  // than the import), and a folder the import made, when left empty.
  function ytUndo(got) {
    var t0 = now(), gone = {};
    got.ids.forEach(function (id) {
      var f = C.feedById(data, id);
      if (!f) return;
      gone[id] = 1;
      data.tombs["f:" + id] = Math.max(t0, f.m + 1);
      delete fstate[id];
    });
    data.feeds = data.feeds.filter(function (f) { return !gone[f.id]; });
    got.folders.forEach(function (fid) {
      var d = C.folderById(data, fid);
      if (!d || data.feeds.some(function (f) { return f.folder === fid; })) return;
      data.folders = data.folders.filter(function (x) { return x.id !== fid; });
      data.tombs["d:" + fid] = Math.max(t0, d.m + 1);
    });
    saveData();
    saveState();
    Promise.all(Object.keys(gone).map(dropFeedArticles)).then(function () {
      if (openItem && gone[openItem.feed] && !C.savedById(data, openItem.id)) openItem = null;
      if ((selKind() === "feed" && gone[selId()]) || (selKind() === "folder" && !C.folderById(data, selId()))) select("all");
      renderAll();
      showToast(t("yt.undone"));
    });
  }
  function localOpen(accept) {
    return new Promise(function (resolve) {
      var inp = el("input");
      inp.type = "file";
      inp.accept = accept;
      inp.addEventListener("change", function () { resolve(inp.files && inp.files[0] || null); });
      inp.click();
    });
  }
  function exportOpml() {
    var text = C.buildOpml(data, "orOS " + t("app"), now());
    var d = new Date(), pad = function (n) { return (n < 10 ? "0" : "") + n; };
    var name = "oros-reader-" + d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + ".opml";
    var host = dialogHost();
    if (host) {
      host.saveFile({ text: text, filename: name, mime: "text/x-opml",
                      types: [{ description: "OPML", accept: { "text/x-opml": [".opml"] } }] }).then(function (r) {
        if (!r || (!r.ok && r.mode !== "native")) showToast(t("toast.saveFail"));
      });
      return;
    }
    var url = URL.createObjectURL(new Blob([text], { type: "text/x-opml" }));
    var link = el("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 40000);
  }

  // ---------- 11c3. orOS file (.orosfeeds, ../recordpkg.js + package.js) ----------
  // Every subscription, folder, saved article, tag and rule as one
  // orOS file (no settings, no read state, no downloaded articles).
  // Opening ADDS what this device lacks, with its ids; a record already
  // here (or deleted here) is kept as it is unless "Update with newer
  // versions" is ticked. The result goes through saveData (canonical
  // merge + the sync mark), new feeds are fetched; Undo removes the
  // added records the app's own way (tombstones, so the delete syncs).
  // A file that is not a bundle (an .opml from "Open with") goes to
  // the OPML import.
  var RP = window.OrosRecordPkg || null, FPK = window.OrosFeedsPackage || null;
  var recFile = RP && FPK && window.OrosBundle ? RP.ui(FPK.DESC, {
    lang: function () { return LANG === "el" ? "el" : "en"; },
    get: function () { return C.merge(data, null); },
    title: function () { return t("app"); },
    set: function (next, info) {
      if (!next || typeof next !== "object" || !Array.isArray(next.feeds)) return;
      var had = {}, fresh = [];
      data.feeds.forEach(function (f) { had[f.id] = 1; });
      data = C.merge(next, null);
      saveData();
      data.feeds.forEach(function (f) { if (!had[f.id]) fresh.push(f.id); });
      renderAll();
      if (fresh.length) refresh(fresh, false);
    },
    deleteIds: function (ids) { recUndo(ids); },
    toast: function (text, undoFn) {
      if (undoFn) showUndo(text, undoFn); else showToast(text);
    },
    notBundle: function (file) { return opmlFromFile(file); }
  }) : null;
  // Undo of an open: each added record goes the way the app deletes it
  // (unsubscribe, delete folder / tag / rule, unsave), in one write.
  function recUndo(ids) {
    var t0 = now(), want = {}, gone = {};
    ids.forEach(function (id) { want[id] = FPK.kindOf(id, data); });
    data.rules = data.rules.filter(function (r) {
      if (want[r.id] !== "rule") return true;
      data.tombs["r:" + r.id] = Math.max(t0, r.m + 1);
      return false;
    });
    data.items = data.items.filter(function (x) {
      if (want[x.id] !== "item") return true;
      data.tombs["i:" + x.id] = Math.max(t0, x.m + 1);
      return false;
    });
    data.tags = data.tags.filter(function (g) {
      if (want[g.id] !== "tag") return true;
      data.tombs["t:" + g.id] = Math.max(t0, g.m + 1);
      data.items.forEach(function (x) {
        if (x.tags.indexOf(g.id) < 0) return;
        x.tags = x.tags.filter(function (y) { return y !== g.id; });
        x.m = Math.max(t0, x.m + 1);
        if (!x.star && !x.later && !x.tags.length) data.tombs["i:" + x.id] = x.m;
      });
      data.items = data.items.filter(function (x) { return x.star || x.later || x.tags.length; });
      return false;
    });
    data.feeds = data.feeds.filter(function (f) {
      if (want[f.id] !== "feed") return true;
      gone[f.id] = 1;
      data.tombs["f:" + f.id] = Math.max(t0, f.m + 1);
      delete fstate[f.id];
      return false;
    });
    data.folders = data.folders.filter(function (d) {
      if (want[d.id] !== "folder") return true;
      data.feeds.forEach(function (f) { if (f.folder === d.id) { f.folder = ""; f.m = Math.max(t0, f.m + 1); } });
      data.tombs["d:" + d.id] = Math.max(t0, d.m + 1);
      return false;
    });
    saveData();
    saveState();
    Promise.all(Object.keys(gone).map(dropFeedArticles)).then(function () {
      if (openItem && !C.feedById(data, openItem.feed) && !C.savedById(data, openItem.id)) openItem = null;
      var k = selKind(), sid = selId();
      if ((k === "feed" && !C.feedById(data, sid)) || (k === "folder" && !C.folderById(data, sid)) ||
          (k === "tag" && !tagById(sid)) || (k === "watch" && !ruleById(sid))) select("all");
      renderAll();
      showToast(recFile.text("undone"));
    });
  }

  // ---------- 11d. Newsletters from Mail ----------
  function mailDialog() {
    var dlg = makeDialog("mail-dlg");
    dlg.classList.add("wide");
    dlg.appendChild(el("h2", "dlg-title", t("mailf.title")));
    dlg.appendChild(el("p", "dlg-hint", t("mailf.hint")));
    var status = el("p", "dlg-hint", t("mailf.loading"));
    status.setAttribute("aria-live", "polite");
    dlg.appendChild(status);
    var res = el("div", "found");
    dlg.appendChild(res);
    var acts = el("div", "dlg-actions");
    var go = button(t("add.go"), "primary");
    go.hidden = true;
    acts.appendChild(button(t("dlg.cancel"), "", function () { dlg.close(); }));
    acts.appendChild(go);
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
    mailBridge().then(function (B) { return B ? B.folders() : []; }).catch(function () { return []; }).then(function (rows) {
      if (!dlg.open) return;
      if (!rows.length) {
        status.textContent = t("mailf.none");
        var open = shellOpenAt();
        if (open) {
          var om = button(t("mailf.openMail"), "small", function () { dlg.close(); open("mail", {}); });
          res.appendChild(om);
        }
        return;
      }
      status.textContent = "";
      var accts = {};
      rows.forEach(function (r) { accts[r.acct] = 1; });
      var many = Object.keys(accts).length > 1;
      res.appendChild(el("div", "dlg-lbl", t("mailf.pick")));
      var ul = el("ul", "found-list");
      var first = true;
      rows.forEach(function (r, i) {
        var url = C.mailUrl(r.acct, r.folder);
        var id = C.feedId(url);
        if (!id) return;
        var have = !!C.feedById(data, id);
        var li = el("li");
        var lab = el("label", "found-row");
        var rb = el("input");
        rb.type = "radio";
        rb.name = "mail-folder";
        rb.value = String(i);
        rb.disabled = have;
        if (!have && first && r.role !== "inbox") { rb.checked = true; first = false; }
        lab.appendChild(rb);
        var tx = el("span", "found-tx");
        tx.appendChild(el("span", "found-name", r.label));
        var bits = [have ? t("add.have") : "", many || r.email ? (r.acctName || r.email) : ""].filter(Boolean);
        if (bits.length) tx.appendChild(el("span", "found-meta", bits.join(" · ")));
        lab.appendChild(tx);
        li.appendChild(lab);
        ul.appendChild(li);
      });
      res.appendChild(ul);
      var fl = el("label", "dlg-lbl", t("add.folder"));
      fl.htmlFor = "folder-sel";
      res.appendChild(fl);
      var sel = folderSelect(selKind() === "folder" ? selId() : "");
      res.appendChild(sel);
      var folderOf = wireNewFolder(sel, res);
      go.hidden = false;
      go.onclick = function () {
        var pick = res.querySelector("input[name=mail-folder]:checked");
        if (!pick) return;
        var r = rows[+pick.value];
        var url = C.mailUrl(r.acct, r.folder);
        var cand = { id: C.feedId(url), url: url, title: S.mailFeedTitle(r, many), parsed: null, via: "" };
        var folder = folderOf();
        go.disabled = true;
        subscribe(cand, folder).then(function (feed) {
          saveData();
          dlg.close();
          if (!feed) return;
          showToast(t("add.done", { name: feed.title }));
          select("f:" + feed.id);
          refresh([feed.id], false);
        });
      };
    });
  }

  // ---------- 11e. Import from FreshRSS / Miniflux ----------
  // sources.js talks to the user's own server straight from this
  // page (the relay cannot carry credentials, by design). Nothing typed
  // here is stored. When the server refuses browsers (CORS), the files
  // way is offered: OPML + starred articles (JSON).
  function importDialog() {
    var dlg = makeDialog("imp-dlg");
    dlg.classList.add("wide");
    dlg.appendChild(el("h2", "dlg-title", t("imp.title")));
    var form = el("form");
    form.autocomplete = "off";
    function field(box, id, label, type, ph) {
      var l = el("label", "dlg-lbl", label);
      l.htmlFor = id;
      box.appendChild(l);
      var i = el("input");
      i.type = type;
      i.id = id;
      i.autocomplete = type === "password" ? "new-password" : "off";
      i.setAttribute("autocapitalize", "off");
      i.spellcheck = false;
      if (ph) i.placeholder = ph;
      box.appendChild(i);
      return i;
    }
    var sl = el("label", "dlg-lbl", t("imp.service"));
    sl.htmlFor = "imp-service";
    form.appendChild(sl);
    var svc = el("select");
    svc.id = "imp-service";
    [["freshrss", "FreshRSS"], ["miniflux", "Miniflux"]].forEach(function (o) {
      var op = el("option", "", o[1]);
      op.value = o[0];
      svc.appendChild(op);
    });
    form.appendChild(svc);
    var server = field(form, "imp-server", t("imp.server"), "text", t("imp.serverPh"));
    server.inputMode = "url";
    var fr = el("div");
    var user = field(fr, "imp-user", t("imp.user"), "text");
    var pass = field(fr, "imp-pass", t("imp.pass"), "password");
    fr.appendChild(el("p", "dlg-hint", t("imp.passHint")));
    form.appendChild(fr);
    var mf = el("div");
    mf.hidden = true;
    var token = field(mf, "imp-token", t("imp.token"), "password");
    mf.appendChild(el("p", "dlg-hint", t("imp.tokenHint")));
    form.appendChild(mf);
    svc.addEventListener("change", function () { fr.hidden = svc.value !== "freshrss"; mf.hidden = svc.value === "freshrss"; });
    form.appendChild(el("div", "dlg-lbl", t("imp.what")));
    function check(id, label, on, dis) {
      var l = el("label", "check");
      var c = el("input");
      c.type = "checkbox";
      c.id = id;
      c.checked = on;
      c.disabled = !!dis;
      l.appendChild(c);
      l.appendChild(el("span", "", label));
      form.appendChild(l);
      return c;
    }
    check("imp-subs", t("imp.subs"), true, true);
    var cStar = check("imp-star", t("imp.starred"), true);
    var cRead = check("imp-read", t("imp.read"), true);
    form.appendChild(el("p", "dlg-hint", t("imp.privacy")));
    var status = el("p", "dlg-hint");
    status.setAttribute("aria-live", "polite");
    form.appendChild(status);
    var alt = el("div", "inline");
    alt.hidden = true;
    alt.appendChild(button(t("set.import"), "small", function () { dlg.close(); importOpml(); }));
    alt.appendChild(button(t("imp.file"), "small", function () { dlg.close(); importStarred(); }));
    form.appendChild(alt);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("dlg.cancel"), "", function () { dlg.close(); }));
    var go = button(t("imp.go"), "primary");
    go.type = "submit";
    acts.appendChild(go);
    form.appendChild(acts);
    dlg.appendChild(form);
    var running = false;
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (running) return;
      var fresh = svc.value === "freshrss";
      if (!S.normServer(server.value) || (fresh ? !user.value.trim() || !pass.value : !token.value.trim())) {
        status.className = "dlg-err";
        status.textContent = t("imp.bad");
        return;
      }
      running = true;
      go.disabled = true;
      alt.hidden = true;
      status.className = "dlg-hint";
      status.textContent = t("imp.connecting");
      var opts = { server: server.value, starred: cStar.checked, read: cRead.checked };
      if (fresh) { opts.user = user.value.trim(); opts.pass = pass.value; }
      else opts.token = token.value.trim();
      var f = function (u, init) { return window.fetch(u, init); };
      (fresh ? S.fromFreshRss(opts, f) : S.fromMiniflux(opts, f)).then(function (r) {
        pass.value = "";
        token.value = "";
        status.textContent = t("imp.loading");
        return applyImport(r);
      }).then(function (sum) {
        running = false;
        go.disabled = false;
        status.className = "dlg-hint";
        status.textContent = [t("imp.done", { feeds: sum.feeds, starred: sum.starred, read: sum.read }),
                              sum.partial ? t("imp.partial") : "", sum.failed ? t("imp.readLater") : ""].filter(Boolean).join(" ");
        renderAll();
      }, function (err) {
        running = false;
        go.disabled = false;
        var code = err && err.code ? err.code : "cors";
        status.className = "dlg-err";
        status.textContent = t("imp." + code, { code: err && err.extra || "" });
        if (status.textContent === "imp." + code) status.textContent = t("imp.cors");
        alt.hidden = code !== "cors" && code !== "notfound";
      });
    });
    document.body.appendChild(dlg);
    dlg.showModal();
    server.focus();
  }

  // r: { feeds, starred, unread, unreadComplete } (sources.js)
  // → Promise<{ feeds, starred, read, partial, failed }>
  function applyImport(r) {
    var add = S.newFeeds(data, r.feeds);
    var room = Math.max(0, C.MAX_FEEDS - data.feeds.length);
    add = add.slice(0, room);
    var t0 = now();
    add.forEach(function (x) {
      data.feeds.push({ id: x.id, url: x.url, title: x.title, site: x.site, folder: x.folder ? folderByName(x.folder, true) : "",
                        img: -1, m: Math.max(t0, (data.tombs["f:" + x.id] || 0) + 1) });
    });
    if (add.length) saveData();
    renderAll();
    var ids = r.feeds.map(function (f) { return C.feedId(f.url); }).filter(function (id) { return id && C.feedById(data, id); });
    // the articles first, so stars and read marks land on the same ids
    return (ids.length ? refresh(ids, false) : Promise.resolve(0)).then(function () {
      var hl = Object.keys(heads).map(function (id) { return heads[id]; });
      var starred = applyStars(r.starred, hl);
      var read = 0, failed = false;
      if (r.unread && r.unreadComplete) {
        var marks = S.readMarks(data, hl, S.unreadByFeed(r.unread, r.feeds.map(function (f) { return f.url; })));
        read = C.markItems(data, marks, 1, now());
        failed = ids.some(function (id) { var s = fstate[id]; return s && s.fails > 0; });
      }
      if (starred || read) saveData();
      return { feeds: add.length, starred: starred, read: read, partial: !!r.unread && !r.unreadComplete, failed: failed };
    });
  }
  function applyStars(items, hl) {
    if (!items || !items.length) return 0;
    var recs = S.starredRecords(data, items, hl, now());
    recs.forEach(function (rec) {
      var i = data.items.findIndex(function (x) { return x.id === rec.id; });
      if (i >= 0) data.items[i] = rec; else data.items.push(rec);
    });
    return recs.length;
  }
  function importStarred() {
    var host = dialogHost();
    var pick = host ? host.openFile(".json,application/json") : localOpen(".json,application/json");
    pick.then(function (file) {
      if (!file) return;
      if (file.size > 30 * 1024 * 1024) { showToast(t("imp.badFile")); return; }
      return file.text().then(function (text) {
        var items = S.parseStarredFile(text);
        if (!items) { showToast(t("imp.badFile")); return; }
        return loadHeads().then(function () {
          var n = applyStars(items, Object.keys(heads).map(function (id) { return heads[id]; }));
          if (!n) { showToast(t("imp.fileNone")); return; }
          saveData();
          showToast(t("imp.fileDone", { n: n }));
          select("star");
        });
      });
    }).catch(function () {});
  }

  // ---------- 11c. Send to other apps (phase 3) ----------
  // Through the shell's generic deep link __orosOpenAt(app, target):
  // the other app opens and takes the article (Bookmarks shows its add
  // dialog, Notes makes a page). Outside orOS only "Share" is left.
  function shellOpenAt() {
    try {
      var f = window.parent && window.parent !== window ? window.parent.__orosOpenAt : null;
      return typeof f === "function" ? f : null;
    } catch (e) { return null; }
  }
  // Plain text for a note / an email: title, link, source, summary.
  function articleText(it, feed) {
    var lines = [];
    if (it.link) lines.push(it.link);
    if (feed) lines.push(t("send.from", { feed: feed.title }));
    var sum = String(it.snip || it.sum || "").replace(/\s+/g, " ").trim();
    if (sum) lines.push("", sum);
    return lines.join("\n");
  }
  function sendDialog(id) {
    var it = itemOf(id);
    if (!it || !it.link) return;
    var feed = C.feedById(data, it.feed);
    var open = shellOpenAt();
    var dlg = makeDialog("send-dlg");
    dlg.appendChild(el("h2", "dlg-title", t("send.title")));
    dlg.appendChild(el("p", "dlg-hint clamp", it.title || it.link));
    var ul = el("ul", "send-list");
    function opt(key, fn) {
      var li = el("li");
      var b = el("button", "dlg-btn send-opt", t(key));
      b.type = "button";
      b.setAttribute("data-send", key.slice(5));
      b.addEventListener("click", function () { dlg.close(); fn(); });
      li.appendChild(b);
      ul.appendChild(li);
    }
    if (open) {
      opt("send.bookmarks", function () { open("bookmarks", { add: { url: it.link, title: it.title || "" } }); });
      opt("send.notes", function () { open("notes", { add: { title: it.title || "", text: articleText(it, feed) } }); });
      // To-Do's own receiver (Bible BR-TD-ADD): it asks before adding.
      opt("send.todo", function () {
        open("todo", { addItems: { from: t("app"), items: [{ text: (it.title || it.link).slice(0, 300), note: articleText(it, feed).slice(0, 1000) }] } });
      });
    }
    // Email: a prefilled draft in orOS Mail (it never sends by itself);
    // outside orOS, the device's own mail app.
    opt("send.mail", function () {
      var subject = (it.title || "").slice(0, 300);
      var body = ((it.title || "") + "\n" + articleText(it, feed)).slice(0, 20000);
      if (open) { open("mail", { compose: { subject: subject, body: body } }); return; }
      var a = document.createElement("a");
      a.href = "mailto:?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body.slice(0, 1800));
      document.body.appendChild(a);
      a.click();
      a.remove();
    });
    // "Send to an app" (shell send/, BR-SEND): Writer, Wiki, Assistant…
    var sendApi = null;
    try { sendApi = window.parent !== window && window.parent.orosSend ? window.parent.orosSend : null; } catch (e) { sendApi = null; }
    if (sendApi && typeof sendApi.open === "function") {
      opt("send.other", function () {
        sendApi.open({ kind: "link", data: { url: it.link, title: it.title || "", note: articleText(it, feed) } });
      });
    }
    if (navigator.share) {
      opt("send.share", function () {
        try { navigator.share({ title: it.title || "", url: it.link }).catch(function () {}); } catch (e) {}
      });
    }
    dlg.appendChild(ul);
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("dlg.cancel"), "", function () { dlg.close(); }));
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  // Incoming deep links (shell __orosOpenAt / __orosTakeTarget):
  //   { add: { url } }  Bookmarks' "Follow in Reader": find its feeds
  //   { item: id }      a notification: open that article
  //   { feed } / { item, feed }  universal search (openSearchTarget)
  //   { openFile: { token } }  a file from the system's "Open with"
  //                    (shell fileopen.js): an .orosfeeds file (11c3)
  //                    or the OPML import
  function openTarget(x) {
    if (!x || typeof x !== "object" || document.querySelector("dialog[open]")) return;
    if (x.addBlank === true) { addDialog(""); return; }   // single app "Add a feed" shortcut
    if (x.openFile) {
      var f = null;
      try {
        var p = window.parent;
        if (typeof x.openFile.token === "string" && p && p !== window && typeof p.__orosTakeFile === "function")
          f = p.__orosTakeFile(x.openFile.token);
      } catch (e) { f = null; }
      // an .orosfeeds bundle → the orOS file dialog; anything else (an
      // .opml) → the OPML import (recFile hands a non-ZIP to notBundle)
      if (f && recFile) recFile.openFile(f);
      else if (f) opmlFromFile(f).catch(function () {});
      return;
    }
    if (typeof x.view === "string" && /^(all|star|later|r:r[a-z0-9]{6,24})$/.test(x.view)) {   // R6: the Dashboard's lines
      select(x.view);
      validSel();
      renderAll();
      return;
    }
    if (x.subscribe && typeof x.subscribe === "object") { subscribeDialog(x.subscribe); return; }   // R6: a shared list of feeds
    if (x.later && typeof x.later === "object" && typeof x.later.url === "string") {   // R3: Send to › Reader
      if (C.normUrl(x.later.url)) readLater(x.later.url.slice(0, 2000), typeof x.later.title === "string" ? x.later.title : "");
      return;
    }
    if (x.add && typeof x.add === "object" && typeof x.add.url === "string") {
      if (C.normUrl(x.add.url)) addDialog(x.add.url.slice(0, 2000));
      return;
    }
    // { item } / { feed }: notifications and universal search share one path.
    openSearchTarget(x);
  }

  // ---------- 12. Dialogs + toasts ----------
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
  function confirmDialog(text, okLabel, fn) {
    var dlg = makeDialog("confirm-dlg");
    dlg.appendChild(el("p", "dlg-text", text));
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("dlg.cancel"), "", function () { dlg.close(); }));
    acts.appendChild(button(okLabel, "danger", function () { dlg.close(); fn(); }));
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  function showToast(text) {
    try {
      var n = (window.parent && window.parent !== window && window.parent.orosNotifs) || null;
      if (n && typeof n.transient === "function" && n.transient({ ns: "feeds", title: String(text) })) return;
    } catch (e) {}
    localToast(text);
  }
  var toastTimer = null;
  function localToast(text) {
    var box = $("toast");
    if (!box) return;
    hostToast();
    box.textContent = text;
    box.classList.remove("show");
    void box.offsetWidth;
    box.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.classList.remove("show"); }, 4000);
  }
  function hostToast() {
    var box = $("toast"), d = document.querySelector("dialog[open]");
    if (box && d && box.parentNode !== d) d.appendChild(box);
  }
  function parkToast() {
    var box = $("toast");
    if (box && box.parentNode !== document.body) document.body.appendChild(box);
  }
  // Undo bar: in the app (an action button cannot ride a shell toast).
  function showUndo(text, fn) {
    var bar = $("undo");
    clearTimeout(undo);
    bar.innerHTML = "";
    bar.appendChild(el("span", "", text));
    var b = el("button", "link-btn", t("mark.undo"));
    b.type = "button";
    b.addEventListener("click", function () { clearTimeout(undo); bar.hidden = true; fn(); });
    bar.appendChild(b);
    bar.hidden = false;
    undo = setTimeout(function () { bar.hidden = true; }, UNDO_MS);
  }

  // ---------- 13. Keyboard + swipe ----------
  function wireKeyboard() {
    // Contract B: forward Ctrl+Alt+Shift shortcuts to the shell (capture)
    document.addEventListener("keydown", function (e) {
      if (!(e.ctrlKey || e.metaKey) || !e.altKey || !e.shiftKey) return;
      var p = null;
      try { p = window.parent; } catch (err) { return; }
      if (!(p && p !== window && p.orosShortcuts && typeof p.orosShortcuts.handle === "function")) return;
      if (p.orosShortcuts.handle(e)) e.stopPropagation();
    }, true);
    // InoReader-style keys: j/k next/previous, s star, l later,
    // m read/unread, v original, r refresh, a add, Shift+A mark all,
    // / search, t tags, f full article
    document.addEventListener("keydown", function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      var tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (document.querySelector("dialog[open]")) return;
      var k = e.key;
      if (k === "Escape" && view !== "list" && narrow()) { e.preventDefault(); setView("list"); return; }
      if (k === "Escape" && search) { e.preventDefault(); closeSearch(); return; }
      if (k === "/") { e.preventDefault(); openSearch(); return; }
      if (k === "j" || k === "k" || k === "ArrowDown" || k === "ArrowUp") {
        if (tag === "BUTTON" && (k === "ArrowDown" || k === "ArrowUp") && !e.target.classList.contains("row")) return;
        var items = listItems().slice(0, shown);
        if (!items.length) return;
        e.preventDefault();
        var idx = -1;
        if (openItem) items.forEach(function (it, i) { if (it.id === openItem.id) idx = i; });
        var dir = (k === "j" || k === "ArrowDown") ? 1 : -1;
        var next = items[Math.max(0, Math.min(items.length - 1, idx + dir))];
        if (next && (!openItem || next.id !== openItem.id)) {
          openArticle(next.id);
          var row = document.querySelector('.row[data-id="' + next.id + '"]');
          if (row) row.focus();
        }
        return;
      }
      if (k === "a") { e.preventDefault(); addDialog(""); return; }
      if (k === "A") { e.preventDefault(); if (selKind() !== "star" && selKind() !== "later") markAllDialog(); return; }
      if (k === "r") { e.preventDefault(); refresh(selKind() === "feed" ? [selId()] : (selKind() === "folder" ? selFeeds() : null), true); return; }
      if (!openItem) return;
      if (k === "s") { e.preventDefault(); toggleSaved(openItem.id, "star"); }
      else if (k === "l") { e.preventDefault(); toggleSaved(openItem.id, "later"); }
      else if (k === "m") { e.preventDefault(); toggleRead(openItem.id); }
      else if (k === "t") { e.preventDefault(); tagsDialog(openItem.id); }
      else if (k === "f") { var fi = itemOf(openItem.id); if (fi && fi.link) { e.preventDefault(); toggleFull(); } }
      else if (k === "v") {
        var it = itemOf(openItem.id);
        if (it && it.link) { e.preventDefault(); window.open(it.link, "_blank", "noopener,noreferrer"); }
      }
    });
  }

  // Phones: swipe a row right = read/unread, left = star.
  function wireSwipe(b, it) {
    var x0 = 0, y0 = 0, dx = 0, on = false, locked = false;
    b.addEventListener("touchstart", function (e) {
      if (e.touches.length !== 1) return;
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; on = true; locked = false;
    }, { passive: true });
    b.addEventListener("touchmove", function (e) {
      if (!on) return;
      var mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
      if (!locked) {
        if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { on = false; return; }
        if (Math.abs(mx) > 12) locked = true;
      }
      if (locked) {
        dx = Math.max(-120, Math.min(120, mx));
        b.style.transform = "translateX(" + dx + "px)";
        b.classList.toggle("sw-r", dx > 70);
        b.classList.toggle("sw-l", dx < -70);
      }
    }, { passive: true });
    function end() {
      if (!on) return;
      on = false;
      b.style.transform = "";
      b.classList.remove("sw-r", "sw-l");
      if (dx > 70) toggleRead(it.id);
      else if (dx < -70) toggleSaved(it.id, "star");
      if (locked) { b.addEventListener("click", swallow, true); setTimeout(function () { b.removeEventListener("click", swallow, true); }, 350); }
    }
    function swallow(e) { e.stopPropagation(); e.preventDefault(); }
    b.addEventListener("touchend", end);
    b.addEventListener("touchcancel", end);
  }

  // ---------- 14. Sync slice + palette ----------
  var PAL_VARS = ["--bg", "--bg-desktop", "--bar-bg", "--text", "--text-dim", "--accent", "--accent-hover",
                  "--accent-soft", "--accent-ink", "--panel-bg", "--border", "--shadow", "--danger"];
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
      new MutationObserver(function () { inheritPalette(); if (openItem) renderReader(); }).observe(
        window.parent.document.documentElement, { attributes: true, attributeFilter: ["data-skin", "data-theme"] });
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
    api.registerSlice("feeds", sliceGet, sliceSet, STORAGE_KEY, C.merge);
  }
  function sliceGet() { return C.merge(data, null); }   // canonical copy (R26)
  function sliceSet(incoming) {
    if (!incoming || typeof incoming !== "object" || !Array.isArray(incoming.feeds)) return;
    var before = JSON.stringify(data);
    var had = {};
    data.feeds.forEach(function (f) { had[f.id] = 1; });
    window.__orosSyncApi._suppress = true;   // R6: a pull never marks dirty
    try {
      data = C.merge(incoming, null);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
    } finally {
      window.__orosSyncApi._suppress = false;
    }
    if (JSON.stringify(data) === before) return;
    var live = {}, fresh = [];
    data.feeds.forEach(function (f) { live[f.id] = 1; if (!had[f.id]) fresh.push(f.id); });
    Object.keys(had).forEach(function (id) { if (!live[id]) dropFeedArticles(id); });   // removed elsewhere
    if (openItem && !live[openItem.feed] && !C.savedById(data, openItem.id)) openItem = null;
    renderAll();
    if (fresh.length) refresh(fresh, false);                                             // added elsewhere
  }

  // ---------- 15. Wiring & boot ----------
  function applyI18n() {
    [].forEach.call(document.querySelectorAll("[data-i18n]"), function (n) { n.textContent = t(n.getAttribute("data-i18n")); });
    document.title = t("app") + " · orOS";
    $("side").setAttribute("aria-label", t("nav.side"));
    [["refresh-btn", UI.refresh, "btn.refresh"], ["add-btn", UI.plus, "btn.add"], ["settings-btn", UI.gear, "btn.settings"]].forEach(function (r) {
      var b = $(r[0]);
      b.innerHTML = r[1];
      b.setAttribute("aria-label", t(r[2]));
      b.title = t(r[2]);
    });
    var sa = $("side-add");
    sa.innerHTML = UI.plus;
    sa.appendChild(el("span", "", t("side.add")));
    var sx = $("side-explore");
    while (sx.childNodes.length > 1) sx.removeChild(sx.lastChild);   // the icon is in index.html
    sx.appendChild(el("span", "", t("xp.btn")));
    sx.hidden = !XP;
    $("wel-explore").hidden = !XP;
    $("wel-icon").innerHTML = UI.big;
  }

  function wire() {
    $("nav-btn").addEventListener("click", function () {
      if (phone() && view === "read") setView("list");
      else setView(view === "side" ? "list" : "side");
    });
    $("scrim").addEventListener("click", function () { setView("list"); });
    $("refresh-btn").addEventListener("click", function () {
      var k = selKind();
      refresh(k === "feed" ? [selId()] : (k === "folder" ? selFeeds() : null), true);
    });
    $("add-btn").addEventListener("click", function () { addDialog(""); });
    $("side-add").addEventListener("click", function () { addDialog(""); });
    $("wel-add").addEventListener("click", function () { addDialog(""); });
    $("wel-explore").addEventListener("click", function () { exploreDialog(""); });
    $("side-explore").addEventListener("click", function () { exploreDialog(""); });
    $("wel-import").addEventListener("click", importOpml);
    $("wel-server").addEventListener("click", function () { importDialog(); });
    $("wel-mail").addEventListener("click", function () { mailDialog(); });
    $("settings-btn").addEventListener("click", settingsDialog);
    window.addEventListener("online", function () { renderBar(); refresh(null, false); });
    window.addEventListener("offline", renderBar);
    window.addEventListener("resize", function () {
      if (!narrow() && view === "side") setView("list");
      if (!phone() && view === "read") setView("list");
      renderBar();
    });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible") return;
      loadHeads().then(function () { refreshMail(null, true); });   // Mail may have new messages
      if (C.setting(data, "refresh") > 0 && !busy) refresh(null, false);
    });
    // Back from Mail (an "Open in Mail" or a folder opened there): read its cache again.
    window.addEventListener("focus", function () { loadHeads().then(function () { refreshMail(null, true); }); });
    wireKeyboard();
  }

  function boot() {
    load();
    if (C.seedStarter(data, LANG)) saveData();   // STARTER-1: the projects' feeds, once per account
    moveRelay();
    loadPrefs();
    loadState();
    applyI18n();
    wire();
    registerSync();
    inheritPalette();
    watchPalette();
    setView("list");
    renderAll();
    window.__orosOpenAt = openTarget;
    var pending = null;
    try {
      if (window.parent && window.parent !== window && typeof window.parent.__orosTakeTarget === "function") {
        pending = window.parent.__orosTakeTarget("feeds");
      }
    } catch (e) {}
    loadHeads().then(function () {
      renderAll();
      if (pending) openTarget(pending);
      if (data.feeds.length && C.setting(data, "refresh") > 0) refresh(null, false);
      else refreshMail(null, true);    // Mail folders: local, always
      scheduleTick();
    });
  }

  // Universal search deep link (shell __orosOpenAt / __orosTakeTarget):
  // target { feed } or { item, feed }. A feed: shows its list. An
  // article: shows its feed (or Starred / Read later when the feed
  // is gone) and opens it in the reader. Unknown ids, or a dialog
  // open (maybe with unsaved edits) → no-op.
  function openSearchTarget(t) {
    if (!t || typeof t !== "object" || document.querySelector("dialog[open]")) return;
    if (typeof t.item === "string") {
      loadHeads().then(function () {
        if (document.querySelector("dialog[open]")) return;
        var it = itemOf(t.item);
        if (!it) return;
        var saved = C.savedById(data, t.item);
        select(C.feedById(data, it.feed) ? "f:" + it.feed :
               saved ? (saved.star ? "star" : saved.later ? "later" : "all") : "all");
        openArticle(t.item);
      });
    } else if (typeof t.feed === "string" && C.feedById(data, t.feed)) {
      select("f:" + t.feed);
    }
  }
  boot();
})();
