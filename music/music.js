// ============================================================
// orOS Music — App logic (v1.0.0)
// A music player for the songs on this device, in the shape people
// know from the big streaming apps: Home, Search, Your library,
// albums, artists, playlists, liked songs, a queue with shuffle and
// repeat, and a player that keeps playing when this window closes.
//   - the player and the synced data (likes + playlists) live in the
//     SHELL (music/host.js, window.parent.__orosMusicHost); this
//     window is only the screen over it
//   - the music files are on the orOS disk, /internal/Music
//     (library.js scans them; store.js keeps the device index)
//   - device-local: prefs "oros-music-prefs" (library view; the tab is saved but every start opens on Home,
//     sort, old-tag encoding, LRCLIB yes/no), lyrics found online
//     "oros-music-lyrics", today's Daily mix order "oros-music-daily"; the sound settings live in the host
//     ("oros-music-sound": equalizer, crossfade, ReplayGain)
// Sections:
//   1. Constants, i18n, helpers
//   2. Host (attach / inject into the shell)
//   3. Library index + covers (3b open catalogues, 3c my servers,
//      3d mixes, my year, Spotify import, covers online, other apps)
//   4. Actions (play, like, playlists, add, delete)
//   5. Views: home, search, library, pages
//   6. Rows, cards, menus
//   7. Player bar + full player + queue
//  7b. Lyrics, sound, sleep timer
//   8. Dialogs, toasts, keyboard (Contract Β)
//   9. Palette
//  10. Wiring & boot
// ============================================================
(function () {
  "use strict";

  var C = window.OrosMusicCore, ST = window.OrosMusicStore, LIB = window.OrosMusicLibrary;
  var PREFS_KEY = "oros-music-prefs";

  // ---------- 1. Constants, i18n, helpers ----------
  function appLang() {
    // orosI18n (../i18n.js): the full language code, a pack language included.
    if (window.orosI18n) return window.orosI18n.lang();
    try {
      var l = localStorage.getItem("oros-lang") || (window.parent && window.parent.orosLang) || "en";
      return l === "el" ? "el" : "en";
    } catch (e) { return "en"; }
  }
  var LANG = appLang();
  var STRINGS = {
    en: {
      "app": "Music",
      "tab.home": "Home", "tab.search": "Search", "tab.lib": "Your library",
      "btn.add": "Add music", "btn.more": "Settings", "btn.back": "Back",
      "drop": "Drop music files to add them",
      "hello.m": "Good morning", "hello.a": "Good afternoon", "hello.e": "Good evening",
      "home.recent": "Jump back in", "home.pls": "Your playlists", "home.added": "Recently added", "home.top": "Your most played",
      "home.albums": "Albums", "home.shuffleAll": "Shuffle all songs",
      "empty.title": "Your music, on your device",
      "empty.body": "Add songs or a whole folder. They are kept in Files › Music, play without a connection and, with Vault Drive on, reach your other devices too.",
      "empty.files": "Add songs", "empty.folder": "Add a folder",
      "empty.soon": "Or listen to free music from open catalogues below.",
      "search.ph": "What do you want to listen to?", "search.none": "Nothing found for “{q}”.",
      "search.hint": "Search your songs, albums, artists and playlists.",
      "search.genres": "Browse by genre",
      "sec.songs": "Songs", "sec.mine": "In your likes, playlists and recent plays", "sec.albums": "Albums", "sec.artists": "Artists", "sec.pls": "Playlists", "sec.genres": "Genres",
      "sec.audio": "Stations and podcasts", "au.station": "Station", "au.show": "Podcast", "au.ep": "Episode · {s}",
      "au.inRadio": "Search stations for “{q}”", "au.inPods": "Search podcasts for “{q}”",
      "lib.pl": "Playlists", "lib.songs": "Songs", "lib.albums": "Albums", "lib.artists": "Artists", "lib.genres": "Genres", "lib.folders": "Folders",
      "lib.newPl": "New playlist", "lib.liked": "Liked songs", "lib.empty": "Nothing here yet.",
      "sort.title": "Title", "sort.artist": "Artist", "sort.album": "Album", "sort.added": "Recently added", "sort.by": "Sort",
      "n.songs": "{n} songs", "n.song": "1 song", "n.albums": "{n} albums", "n.album": "1 album",
      "kind.album": "Album", "kind.artist": "Artist", "kind.pl": "Playlist", "kind.genre": "Genre", "kind.folder": "Folder", "kind.single": "Song",
      "unknown.artist": "Unknown artist", "unknown.album": "Unknown album",
      "play": "Play", "pause": "Pause", "shuffle": "Shuffle", "shuffleOn": "Shuffle on", "shuffleOff": "Shuffle off",
      "repeat.off": "Repeat off", "repeat.all": "Repeat all", "repeat.one": "Repeat one",
      "next": "Next", "prev": "Previous", "like": "Save to Liked songs", "unlike": "Remove from Liked songs",
      "more": "More", "queue": "Queue", "close": "Close", "volume": "Volume", "seek": "Position",
      "m.playNext": "Play next", "m.addQueue": "Add to queue", "m.addPl": "Add to playlist", "m.album": "Go to album", "m.artist": "Go to artist",
      "m.removePl": "Remove from this playlist", "m.up": "Move up", "m.down": "Move down", "m.delete": "Delete from this device",
      "m.rename": "Rename", "m.wake": "Wake up to this playlist", "wake.label": "Music: {s}", "m.deletePl": "Delete playlist", "m.info": "Details",
      "pl.name": "Playlist name", "pl.my": "My playlist #{n}", "pl.create": "Create", "pl.save": "Save", "cancel": "Cancel",
      "pl.pick": "Add to playlist", "pl.deleteQ": "Delete the playlist “{n}”? The songs stay in your library.",
      "pl.emptyRows": "This playlist is empty. Use “Add to playlist” on any song.",
      "del.q": "Delete “{t}” from this device? The file goes from Files › Music (and from your other devices with Vault Drive).",
      "del.many": "Delete these {n} songs from this device?",
      "missing": "Not on this device", "missing.toast": "This song is not on this device. Add its file to Files › Music.",
      "play.none": "There are no songs to play here yet.", "play.wait": "The songs are still loading. They start as soon as they arrive.",
      "now.from": "Playing from", "now.lib": "Your library", "q.now": "Now playing", "q.up": "Next up", "q.next": "Next from: {n}",
      "q.clear": "Clear", "q.empty": "Nothing else in the queue.", "q.remove": "Remove from queue",
      "toast.added": "Added to “{n}”.", "toast.queued": "Added to the queue.", "toast.next": "Plays next.",
      "toast.liked": "Saved to Liked songs.", "toast.unliked": "Removed from Liked songs.",
      "toast.saved": "{n} songs added.", "toast.saved1": "1 song added.", "toast.skip": "{n} files were not music and were left out.",
      "toast.deleted": "Deleted.", "toast.err": "Something went wrong ({c}).", "toast.noFs": "The orOS disk is not available here.",
      "toast.cant": "This song cannot play here.",
      "toast.skipped": "“{t}” cannot play here, so the next song is playing.",
      "scan.busy": "Reading your music… {d} of {n}", "scan.done": "Library up to date.",
      "s.title": "Music settings", "s.rescan": "Read the music folder again", "s.rescanHint": "Use it after you add or change files in Files › Music.",
      "s.legacy": "Old tags (ID3v1, Latin-1)", "s.legacyAuto": "Recognise Greek automatically", "s.legacyEl": "Always Greek (Windows-1253)",
      "s.legacyLatin": "Always Western (Latin-1)", "s.folder": "Open the music folder in Files", "s.stats": "{n} songs · {a} albums · {r} artists",
      "s.keys": "Keys: Space play/pause · ← → seek 10 s · Shift+← → previous/next · S shuffle · R repeat · L like",
      "info.file": "File", "info.format": "Format", "info.size": "Size", "info.genre": "Genre", "info.year": "Year", "info.track": "Track",
      "info.length": "Length",
      "liked.empty": "Songs you like appear here. Tap the heart on any song.",
      "lk.genre": "Genre", "lk.lic": "Licence", "lk.all": "All", "lk.none": "No liked songs match these choices.",
      "gb.pop": "Pop", "gb.rock": "Rock", "gb.metal": "Metal", "gb.electronic": "Electronic", "gb.hiphop": "Hip-hop", "gb.rnb": "R&B and soul",
      "gb.jazz": "Jazz", "gb.blues": "Blues", "gb.folk": "Folk", "gb.country": "Country", "gb.latin": "Latin", "gb.reggae": "Reggae",
      "gb.world": "World", "gb.greek": "Greek", "gb.classical": "Classical", "gb.soundtrack": "Soundtrack", "gb.ambient": "Ambient and chill", "gb.other": "Other",
      "lic.pd": "CC0 / public domain", "lic.by": "CC BY", "lic.by-sa": "CC BY-SA", "lic.by-nd": "CC BY-ND", "lic.by-nc": "CC BY-NC", "lic.by-nc-sa": "CC BY-NC-SA",
      "lic.by-nc-nd": "CC BY-NC-ND", "lic.sampling+": "Sampling+", "lic.nc-sampling+": "NC Sampling+", "lic.lma": "Live Music Archive", "lic.listen": "Free to listen",
      "lic.player": "Service player", "lic.own": "Your files", "lic.srv": "Your servers", "lic.unknown": "Unknown",
      "lh.pd": "Free for any use, also commercial, with no credit needed.", "lh.by": "Any use, also commercial, with credit to the artist.",
      "lh.by-sa": "Any use with credit; what you make from it keeps the same licence.", "lh.by-nd": "Share it with credit, also commercially, but unchanged.",
      "lh.by-nc": "Non-commercial use only, with credit.", "lh.by-nc-sa": "Non-commercial use with credit; what you make from it keeps the same licence.",
      "lh.by-nc-nd": "Non-commercial sharing only, with credit and unchanged.", "lh.sampling+": "Parts may be sampled, also commercially, with credit; the whole song only non-commercially.",
      "lh.nc-sampling+": "Parts and the whole song only non-commercially, with credit.", "lh.lma": "Live recordings the bands allow to be shared non-commercially.",
      "lh.listen": "Audius: the artist shares it to be heard. No free licence: no copies or reuse.", "lh.player": "Plays in the service's own player (Bandcamp, SoundCloud, YouTube…); its rules apply.",
      "lh.own": "Files on your device: their rights are as you got them.", "lh.srv": "Songs on your own servers: their rights are as you got them.", "lh.unknown": "No licence is known for these songs.",
      "m.genre": "Change genre…", "m.genreArtist": "Genre of every liked song by {a}…",
      "gn.title": "Genre", "gn.now": "Now: {g} ({how})", "gn.nowN": "{n} songs", "gn.auto": "Automatic", "gn.own": "Another genre…", "gn.ownLabel": "Genre name", "gn.save": "Save",
      "gn.done": "Moved to {g}.", "gn.doneN": "{n} songs moved to {g}.", "gn.reset": "Back to the automatic genre.",
      "gn.how.you": "your choice", "gn.how.tag": "from the song or its source", "gn.how.page": "from the genre page you liked it on", "gn.how.mb": "from MusicBrainz", "gn.how.": "no genre found",
      "gn.mbOff": "Liked songs with no genre: {n}. With Artist pages online on, Music asks MusicBrainz for their artists' genres (only the artist names are sent).",
      "gn.busy": "Looking up genres on MusicBrainz… ({n} artists left)",
      "home.free": "Free music", "home.freeSub": "Open catalogues: Jamendo, Internet Archive, Free Music Archive, Openverse, ccMixter, Kevin MacLeod, Audius, Musopen, the National Jukebox, Europeana and DPLA. Every song shows its licence (Audius: free to listen).",
      "home.genres": "Free music by genre", "kind.free": "Free music", "home.moods": "Moods (Jamendo)", "kind.mood": "Mood",
      "o.title": "Free music online", "o.all": "All", "o.loading": "Loading…", "o.more": "Show more", "o.none": "Nothing found here.",
      "o.fromQueue": "The list did not load this time. These are the songs playing from here.",
      "o.err": "No answer from {s}.", "o.busy": "Too many requests to {s}. Try again in a minute.", "o.offline": "You are offline.",
      "o.retry": "Try again", "o.closed": "This item has no open licence, so Music does not play it.", "o.wait": "Searching online…",
      "o.albums": "Albums · {s}", "o.songs": "Songs · {s}",
      "fl.btn": "Filters",
      "fl.btnN": "Filters ({n} on)",
      "fl.title": "Search filters",
      "fl.hint": "Filters work with or without words. A source that cannot use a filter is left out, so nothing shown ignores it.",
      "fl.any": "Any",
      "fl.apply": "Show results",
      "fl.clear": "Clear filters",
      "fl.active": "Active filters",
      "fl.remove": "Remove filter {f}",
      "fl.g.g": "Genre",
      "fl.g.cc": "Country",
      "fl.g.dur": "Length",
      "fl.g.lic": "Licence",
      "fl.g.y": "Year",
      "fl.g.vi": "Vocals",
      "fl.g.mood": "Mood",
      "fl.g.sp": "Tempo",
      "fl.g.gd": "Voice",
      "fl.g.ae": "Sound",
      "fl.g.off": "Offline",
      "fl.ccNote": "Jamendo and live recordings",
      "fl.dur.s": "Under 2 min",
      "fl.dur.m": "2–5 min",
      "fl.dur.l": "5–10 min",
      "fl.dur.xl": "Over 10 min",
      "fl.pd": "Public domain or CC0",
      "fl.pdHint": "No conditions at all.",
      "fl.com": "Allows commercial use",
      "fl.comHint": "Leaves out NC (non-commercial) licences.",
      "fl.mod": "Allows changes and remixes",
      "fl.modHint": "Leaves out ND (no derivatives) licences.",
      "fl.off": "Can be kept offline",
      "fl.offHint": "Only songs whose licence and source allow a copy on this device.",
      "fl.y0": "From",
      "fl.y1": "To",
      "fl.from": "from {y}",
      "fl.to": "until {y}",
      "fl.vocal": "With vocals",
      "fl.instr": "Instrumental",
      "fl.sp.verylow": "Very slow",
      "fl.sp.low": "Slow",
      "fl.sp.medium": "Medium",
      "fl.sp.high": "Fast",
      "fl.sp.veryhigh": "Very fast",
      "fl.gd.female": "Female voice",
      "fl.gd.male": "Male voice",
      "fl.ae.acoustic": "Acoustic",
      "fl.ae.electric": "Electric",
      "fl.sort": "Order",
      "fl.sort.rel": "Best match",
      "fl.sort.pop": "Most popular",
      "fl.sort.new": "Newest",
      "fl.skipped": "Left out:",
      "fl.skipOne": "{s} (cannot filter by {f})",
      "fl.skipMine": "Your music is left out: it cannot be filtered by {f}.",
      "fl.mine": "Your music",
      "fl.needOpen": "Turn on free music online in Settings to search the open catalogues with filters.",
      "au.free": "Free to listen",
      "au.freeLong": "The artist shares this song to be heard for free on Audius. It has no free licence: listen only, no copies or reuse.",
      "au.note": "Audius: artists share these songs to be heard for free. Most have no free licence, so they stream only and a licence filter leaves Audius out.",
      "eu.needKey": "Europeana needs your own free API key.",
      "eu.addKey": "Add key",
      "eu.key": "Your Europeana API key",
      "eu.keyPh": "Paste your key",
      "eu.keySaved": "Key saved (paste a new one to change it)",
      "eu.getKey": "Get a free key at europeana.eu",
      "eu.keyHint": "The key is kept sealed. With sync on, it also reaches your other devices, encrypted with your sync passphrase. It is never sent anywhere but api.europeana.eu.",
      "eu.save": "Save key",
      "eu.saved": "Europeana key saved.",
      "eu.saveErr": "The key could not be saved on this device.",
      "eu.forget": "Remove key",
      "eu.forgot": "Europeana key removed.",
      "eu.badKey": "Europeana did not accept the key. Check it in Settings › Sources.",
      "src.btn": "Sources",
      "src.title": "Sources",
      "src.hint": "Which open catalogues Music asks when you browse or search. Each is asked straight from this device, only then.",
      "src.jm": "Independent artists under Creative Commons. Streaming only.",
      "src.ia": "Netlabels, classical and the Live Music Archive; open licences only.",
      "src.ov": "Creative Commons and public-domain songs from Wikimedia Commons, Freesound and more.",
      "src.cc": "Creative Commons remixes, instrumentals and a cappellas.",
      "src.au": "Free to listen: artists share songs to be heard, mostly without a free licence. Streaming only.",
      "src.eu": "Open-licence recordings of Europe's archives and radios. Needs your own free key.",
      "src.fm": "The Free Music Archive's Creative Commons albums, kept on the Internet Archive.",
      "src.km": "Kevin MacLeod's 1,400+ instrumental pieces (incompetech), all CC BY 4.0. They stream only: incompetech does not let a browser keep a copy.",
      "src.mo": "Musopen's public-domain classical recordings, kept on the Internet Archive.",
      "src.jb": "The Library of Congress National Jukebox: recordings from 1900 to 1925, public domain.",
      "src.dp": "Open-licence recordings of American libraries and archives. Needs your own free key.",
      "src.fw": "Funkwhale (open.audio): music people share on the open Funkwhale network. Only songs with a Creative Commons licence or CC0 are shown. Streaming only.",
      "dp.needKey": "DPLA needs your own free API key.",
      "dp.key": "Your DPLA API key",
      "dp.getKey": "How to get a free key (dp.la)",
      "dp.keyHint": "The key is kept sealed. With sync on, it also reaches your other devices, encrypted with your sync passphrase. It is never sent anywhere but api.dp.la.",
      "dp.saved": "DPLA key saved.",
      "dp.forgot": "DPLA key removed.",
      "dp.badKey": "DPLA did not accept the key (32 letters and digits). Check it in Settings › Sources.",
      "dp.note": "DPLA: only recordings with an open licence that can be played here are listed.",
      "fw.note": "Funkwhale: only songs whose uploader chose a free licence are listed; the rest stay on open.audio.",
      "sv.free": "Free-music servers:",
      "src.more": "More free music elsewhere",
      "em.sc": "SoundCloud", "em.bc": "Bandcamp",
      "em.badge": "Plays in the service's own player, inside Music. Not in the queue, not offline.",
      "em.play": "Play in the {s} player",
      "em.player": "{s} player",
      "em.add": "Link from YouTube, Spotify, Deezer, Mixcloud, Bandcamp or SoundCloud",
      "em.addLabel": "Paste the address of a YouTube or YouTube Music video or playlist, a Spotify or Deezer song, album or playlist, a Mixcloud show, a Bandcamp album or song, or a SoundCloud song or playlist",
      "em.go": "Play",
      "em.bad": "This is not a YouTube, Spotify, Deezer, Mixcloud, Bandcamp or SoundCloud address that Music can play.",
      "em.busy": "Opening the player…",
      "em.fail": "The player could not be opened. Check the address and the connection.",
      "em.turnOn": "Turn on and play",
      "em.more": "Show the songs", "em.less": "Hide the songs",
      "em.onBc": "On Bandcamp", "em.onSc": "On SoundCloud", "em.scPlay": "Play: {n} on SoundCloud",
      "em.bcNone": "MusicBrainz knows no Bandcamp album of {n} yet.",
      "em.offNote": "These play here in the Bandcamp and SoundCloud players, once you turn them on.", "em.turnOn0": "Turn on",
      "em.tagBtn": "Bandcamp and SoundCloud", "em.tagOpen": "{g}: artists on Bandcamp and SoundCloud",
      "em.tagSub": "Artists with this genre on MusicBrainz. A badge shows who has Bandcamp or SoundCloud; their page plays it.",
      "em.checking": "Looking for their Bandcamp and SoundCloud pages…",
      "em.qOff": "Turn on the Bandcamp and SoundCloud players to find {q} there too.", "em.qNone": "Nothing on Bandcamp or SoundCloud under the name {q}. If the artist uses another address, paste it here.", "em.qHow": "Found by name. If this is not the artist you mean, paste their address here.",
      "s.emb": "Bandcamp and SoundCloud players",
      "s.embHint": "Type an artist's name in Search (looked up in Wikidata and as name.bandcamp.com and soundcloud.com/name), or paste a Bandcamp or SoundCloud link, and it plays here, in the service's own player. Like it or add it to a playlist like any song. The service sees what you play, as on its own site; a Bandcamp page is read once through the orOS relay to find its player. It is not in the queue, has no equalizer, does not play offline and stops when Music closes.",
      "em.yt": "YouTube",
      "em.sp": "Spotify",
      "em.onYt": "On YouTube",
      "em.onSp": "On Spotify",
      "em.ytPlay": "Play: {n} on YouTube",
      "em.spPlay": "Play: {n} on Spotify",
      "s.yt": "YouTube and YouTube Music",
      "s.ytHint": "YouTube is a Google service, so it is off until you turn it on (on this device only). Then a YouTube or YouTube Music link, an artist's channel or a video found in Search plays here in YouTube's own player, which stays in view. Private: through youtube-nocookie.com, without your YouTube account. With my account: through youtube.com, with the account you are signed in to in this browser (YouTube Premium plays without ads). Google sees what you play and your IP address, as on youtube.com. YouTube's rules allow no background play: the video pauses when Music is hidden or minimised. It is not in the queue, has no equalizer and does not play offline. Nothing is sent to Google while this is off.",
      "s.sp": "Spotify player",
      "s.spHint": "A Spotify link (song, album, playlist, artist, podcast) or an artist found in Search plays here in Spotify's own player. Sign in at open.spotify.com in this browser to hear whole songs (Free or Premium); otherwise Spotify plays 30-second previews. Spotify sees what you play, as on its own site. It is not in the queue, has no equalizer and does not play offline.",
      "yt.off": "Off",
      "yt.priv": "On, private (without my account)",
      "yt.acct": "On, with my YouTube account in this browser",
      "yt.onPriv": "Turn on, private",
      "yt.onAcct": "Turn on with my YouTube account",
      "yt.of": "{i} of {n}",
      "yt.next": "Next video",
      "yt.qNone": "Nothing on YouTube or Spotify under the name {q}. Paste a link here to play it.",
      "yt.qNoneKey": "Nothing found for {q}. Without a YouTube key, Music finds only the songs, albums and channels that Wikidata and MusicBrainz list, and many are missing. Paste a YouTube link here, or add your own free key (Settings › Sources) to search all of YouTube.",
      "yt.keySec": "Your own YouTube key",
      "yt.keyHow": "How to get a free YouTube key",
      "yt.qFew": "Without a YouTube key, Music finds only the songs, albums and channels that Wikidata and MusicBrainz list. Paste a YouTube link here, or add your own free key for full YouTube search.",
      "yt.lists": "YouTube playlists (albums)",
      "yt.badKey": "YouTube did not accept the key, or its daily limit is used up. Check it in Settings › Sources.",
      "yt.key": "Your YouTube Data API key (optional)",
      "yt.getKey": "How to get a free key (Google Cloud)",
      "yt.keyHint": "With your own key, Search also finds music videos on YouTube. The key is kept sealed. With sync on, it also reaches your other devices, encrypted with your sync passphrase. It is never sent anywhere but googleapis.com.",
      "yt.saved": "YouTube key saved.",
      "yt.forgot": "YouTube key removed.",
      "em.dz": "Deezer",
      "em.mc": "Mixcloud",
      "em.onDz": "On Deezer",
      "em.dzPlay": "Play: {n} on Deezer",
      "em.dzNone": "{n} was not found on Deezer.",
      "s.dz": "Deezer player",
      "s.dzHint": "Deezer is searched without an account: songs, albums and artists found in Search, or a pasted Deezer link, play here in Deezer's own player. Sign in at deezer.com in this browser to hear whole songs; otherwise Deezer plays 30-second previews. Deezer sees what you search and play, as on its own site. It is not in the queue, has no equalizer and does not play offline.",
      "s.mc": "Mixcloud player (DJ mixes and radio shows)",
      "s.mcHint": "Mixcloud holds DJ mixes and radio shows, played whole and free (with Mixcloud's own ads). Shows found in Search, or a pasted Mixcloud link, play here in Mixcloud's own player. Mixcloud sees what you search and play, as on its own site. It is not in the queue, has no equalizer and does not play offline.",
      "dz.songs": "Songs on Deezer",
      "dz.albums": "Albums and artists on Deezer",
      "mc.shows": "Mixes and shows on Mixcloud",
      "dz.qNone": "Nothing on Deezer or Mixcloud for {q}.",
      "dz.qHow": "Deezer plays 30-second previews unless you are signed in at deezer.com in this browser.",
      "src.moby": "mobygratis: Moby's free instrumentals for your own non-commercial videos, films and remixes, under its own licence. Opens the site; it does not play here.",
      "fl.sort.dig": "Deep dig: rarely played, best rated (Internet Archive)",
      "fl.ll": "Lossless only (FLAC)",
      "fl.llHint": "Albums that also come in a lossless format. Only the Internet Archive collections can tell.",
      "fl.g.ll": "Lossless",
      "m.credits": "Copy credits",
      "crd.none": "No songs from the open catalogues in this list.",
      "crd.copied": "Credits for {n} songs copied.",
      "lma.title": "Concert explorer",
      "lab.title": "Netlabels",
      "lab.sub": "Free record labels on the Internet Archive, each with its own Creative Commons releases.",
      "lab.find": "Find a netlabel",
      "lab.found": "Netlabels",
      "lab.top": "Most played netlabels",
      "lab.one": "Netlabel",
      "lma.sub": "Live Music Archive: concert tapes of bands that allow free, non-commercial sharing. Band, year, show.",
      "lma.find": "Find a band",
      "lma.go": "Find",
      "lma.found": "Bands",
      "lma.top": "Most played bands",
      "lma.plays": "{n} plays",
      "lma.band": "Band",
      "lma.shows": "{n} shows in {y} years",
      "lma.year": "Year",
      "lma.nShows": "{n} shows",
      "lma.lossless": "Lossless",
      "lma.sbd": "Soundboard: recorded from the mixing desk",
      "lma.aud": "Audience: recorded from the crowd",
      "lma.mtx": "Matrix: soundboard and audience mixed",
      "lma.noneKind": "No show of this year matches. Choose All.",
      "ss.title": "Saved searches",
      "ss.save": "Save search",
      "ss.saved": "Saved search",
      "ss.unsave": "Remove saved search",
      "ss.name": "Name",
      "ss.saveBtn": "Save",
      "ss.untitled": "My search",
      "ss.done": "Saved “{n}”. It is under Search on every device.",
      "ss.removed": "Removed “{n}”.",
      "ss.more": "More for “{n}”",
      "ss.last": "Last visit {d}",
      "ss.new": "New since your last visit ({n})",
      "sv.h.dogmazic": "Dogmazic: French free-music library, every song under a free licence. Sign in with your free Dogmazic account; as the password use the Subsonic password or the API key from your Dogmazic account settings.",
      "sv.h.openaudio": "open.audio: the Funkwhale project's public pod. Its public libraries work without a login; for your own library there, add a token from Settings › Applications (read access).",
      "m.share": "Share…", "sh.title": "Share this song", "sh.name": "Send its name as a link",
      "sh.file": "Send the file itself", "sh.fileSub": "A song on this device: send only its name, or the file itself (only if it is yours to give).",
      "sh.big": "Too big to send as a file (100 MB at most).", "sh.fileNo": "This device cannot send this file. Send its name instead.",
      "sh.send": "Send the file", "sh.ready": "The file is ready to send.", "sh.none": "Sharing is not available here.",
      "sh.playAll": "Play all", "sh.savePl": "Save as my playlist",
      "m.credit": "Copy credit", "m.source": "Open on {s}", "m.saveOff": "Save for offline", "m.delOff": "Remove offline copy",
      "m.saveAlbum": "Save album for offline",
      "toast.copied": "Credit copied.", "toast.offSaving": "Saving {n} for offline. It goes on while orOS is open, also when you leave Music.", "toast.offQueued": "Already waiting to be saved.", "toast.offStop": "Stopped. The songs already saved stay.", "toast.offSaved": "{n} saved for offline.",
      "toast.offFail": "{n} could not be saved: the source does not allow downloads from the browser.",
      "toast.offNo": "The licence or the source does not allow an offline copy of this song.", "toast.offHave": "Already saved for offline.",
      "toast.offDel": "Offline copy removed.", "toast.offDels": "Offline copies removed.",
      "lib.offline": "Offline", "dl.line": "Saving for offline: {d} of {n}", "dl.wait": "Waiting for the network…", "dl.stop": "Stop", "off.empty": "Songs from the free catalogues that you save for offline appear here.", "off.badge": "Saved for offline",
      "s.open": "Free music online (Jamendo, Internet Archive, Openverse, ccMixter, Kevin MacLeod, Audius, Europeana and more)",
      "s.openHint": "Only when you browse or search. The requests go straight to those services, with no account and no tracking.",
      "s.offInfo": "Offline copies: {n} · {s}", "s.offClear": "Delete all offline copies",
      "s.offClearQ": "Delete all offline copies ({n})? The songs stay in your playlists and play online.",
      "info.source": "Source", "info.licence": "Licence", "info.page": "Page", "info.credit": "Credit",
      "lib.servers": "Servers", "home.servers": "Your servers", "home.newOn": "New on {n}",
      "sv.connect": "Connect a server", "sv.import": "Import a playlist (M3U, PLS, XSPF)", "sv.feedAdd": "Add a music feed (RSS)",
      "sv.type": "Kind of server", "sv.name": "Name (shown in Music)", "sv.addr": "Address", "sv.user": "User name", "sv.pass": "Password",
      "sv.tok": "Access token (optional)", "sv.dir": "Folder (optional)", "sv.go": "Connect", "sv.busy": "Connecting…",
      "sv.h.subsonic": "Navidrome, Airsonic, Gonic, Ampache and other Subsonic servers. The password itself is not kept, only a salted token.",
      "sv.h.jellyfin": "Signs in once and keeps only the access token the server gives back.",
      "sv.h.funkwhale": "Public pods work without a login. For your own library, create a token in Funkwhale › Settings › Applications (read access).",
      "sv.h.webdav": "For Nextcloud, copy the WebDAV address from Files › Settings and use an app password. The server must allow requests from orOS (CORS).",
      "sv.h.dropbox": "Uses the Dropbox connection of the Files app: connect Dropbox there first.",
      "sv.h.all": "The address and the login stay on this device, sealed, and are never synced.",
      "sv.ok": "Connected to “{n}”.", "sv.kind": "Server", "sv.albums": "Albums", "sv.artists": "Artists", "sv.pls": "Playlists",
      "sv.all": "Show all", "sv.random": "Shuffle the server", "sv.lists": "Playlist files",
      "sv.rename": "Rename", "sv.remove": "Remove from this device", "sv.removed": "Removed.",
      "sv.removeQ": "Remove “{n}” from this device? Its login is deleted. Its songs stay in your playlists and play again when you connect it again.",
      "sv.none": "No servers yet. Connect Navidrome, Jellyfin, Plex, Funkwhale, Nextcloud (WebDAV), a Dropbox folder, a media server of your home network (DLNA) or an audio CD.",
      "sv.feeds": "Music feeds",
      "sv.h.plex": "Sign in with your Plex account in the Plex window that opens. Music then keeps only your server's own access token, sealed on this device; your Plex password and your account's token are never kept. Away from home, Plex may want Plex Pass to stream music to apps other than its own.",
      "px.go": "Sign in with Plex",
      "px.wait": "Sign in in the Plex window…",
      "px.open": "Open the Plex sign-in",
      "px.servers": "Looking for your Plex servers…",
      "px.pick": "Which Plex server?",
      "sv.e.nomusic": "This Plex server has no music library.",
      "sv.e.noserver": "This Plex account has no server that Music can reach over https.",
      "fw.pods": "Public Funkwhale pods",
      "fw.podsBusy": "Looking for public pods…",
      "fw.podsNone": "No public pods found right now.",
      "fw.podsHint": "Pods listed by FediDB, busiest first. Some want a login; Music then says so.",
      "sv.h.dlna": "A media server of your home network (a NAS, a router, Kodi, Windows Media Player sharing, Plex DLNA…), reached through orOS Bridge on this computer: nothing goes over the internet. Songs play from memory, so a very long one takes a moment to start.",
      "sv.h.cd": "The audio CDs in this computer's drives, read through orOS Bridge. Titles come from MusicBrainz (only the disc's ID is sent). You can play a disc or save its songs into your music.",
      "cd.name": "Audio CD",
      "cd.empty": "No disc",
      "cd.unknown": "MusicBrainz does not know this disc: the songs keep their numbers.",
      "cd.rip": "Save the CD to my music",
      "cd.ripping": "Saving {n} of {m}…",
      "cd.saved": "Saved {n} songs from the CD.",
      "br.find": "Find on my network",
      "br.cd": "Use the CD drive",
      "br.code": "Type the code that orOS Bridge shows on this computer.",
      "br.pair": "Pair",
      "br.finding": "Looking for media servers on your network…",
      "br.pick": "Pick a server:",
      "br.get": "Get orOS Bridge",
      "br.e.none": "orOS Bridge is not running on this computer. Install it or open it, then try again.",
      "br.e.old": "This orOS Bridge is too old for this. Update it (0.12.0 or newer).",
      "br.e.pair": "orOS Bridge is not paired with this browser. Connect again to pair.",
      "br.e.code": "That code is wrong. Look at the bridge window and try again.",
      "br.e.nodlna": "No media server answered on your network. Check that it is on and that DLNA/UPnP sharing is turned on.",
      "br.e.unreach": "The media server did not answer. Is it on?",
      "br.e.big": "This file is too big to play from memory.",
      "cd.e.nodisc": "There is no audio CD in the drive.",
      "cd.e.other": "Another disc is in the drive. Put the right CD in and try again.",
      "cd.e.read": "The drive could not read this part of the CD. Clean the disc and try again.",
      "sv.e.auth": "The server did not accept the login. Check the user name and the password (or token).",
      "sv.e.net": "No answer from {s}. Check the address, and that the server allows requests from orOS (CORS).",
      "sv.e.http": "Browsers block plain http:// addresses here. Use https:// (a server on this computer works with http).",
      "sv.e.address": "This is not a web address.", "sv.e.login": "Fill in the user name and the password.",
      "sv.e.dropbox": "Connect Dropbox in the Files app first (Files › Dropbox), then try again.",
      "sv.e.notfound": "Nothing found there. Check the address and the folder.", "sv.e.format": "That address did not answer like a {s} server.",
      "sv.e.version": "This server is too old for Music.", "sv.e.timeout": "{s} took too long to answer.",
      "sv.e.seal": "This browser cannot keep the login safely (a private window?).", "sv.e.perm": "This user may not do that on the server.",
      "sv.e.gone": "This server is not connected on this device.", "sv.openFiles": "Open Files",
      "missing.sv": "From a server not connected here",
      "missing.svToast": "This song is on a server that is not connected on this device. Connect it in Your library › Servers.",
      "imp.file": "From a file", "imp.url": "From an address", "imp.urlPh": "Address of the playlist (https://…)", "imp.go": "Import",
      "imp.done": "Playlist “{n}” created: {k}.", "imp.miss": "{n} entries were not found and were left out.", "imp.none": "None of the songs of this playlist could be found.",
      "feed.ph": "Address of the feed (https://…)", "feed.add": "Add", "feed.none": "This feed has no songs.", "feed.err": "This address is not a feed.",
      "feed.added": "Feed added.", "feed.kind": "Music feed", "feed.remove": "Remove feed", "feed.removed": "Feed removed.", "feed.site": "Open website",
      "info.server": "Server", "m.page": "Open page",
      "ly.btn": "Lyrics", "vz.btn": "Visualizer", "ly.wait": "Looking for lyrics…", "ly.none": "No lyrics found for this song.", "ly.instr": "This song is instrumental.",
      "ly.err": "LRCLIB did not answer. Try again later.", "ly.offline": "You are offline, so Music cannot look for lyrics online.",
      "ly.askT": "Find lyrics online?", "ly.ask": "Music can ask LRCLIB (lrclib.net, free and open) for the lyrics. It sends only the song's title, artist, album and length.",
      "ly.yes": "Look up lyrics", "ly.no": "Not now", "ly.from": "Lyrics: {s}", "ly.file": "the .lrc file next to the song", "ly.tags": "the song's tags",
      "ly.plain": "These lyrics have no timing, so they do not follow the song.", "ly.retry": "Look again",
      "snd.btn": "Sound", "snd.title": "Sound", "snd.eq": "Equalizer", "snd.preset": "Preset", "snd.custom": "Custom",
      "snd.eqHint": "The equalizer works on songs on this device, songs saved offline and songs from WebDAV or Dropbox. Songs that stream from other sites play without it.",
      "snd.eqOff": "This song streams from another site, so the equalizer does not change it.",
      "snd.xf": "Crossfade", "snd.xfOff": "Off", "snd.xfS": "{n} s", "snd.gap": "Gapless playback (the next song is loaded before this one ends)",
      "snd.rg": "Same volume for every song (ReplayGain)", "snd.rgOff": "Off", "snd.rgAuto": "Automatic (album gain when you play an album)",
      "snd.rgTrack": "Track gain", "snd.rgAlbum": "Album gain", "snd.rgHint": "It uses the ReplayGain tags in your files. Songs without them keep their volume.",
      "snd.reset": "Reset", "snd.hz": "{n} Hz", "snd.khz": "{n} kHz",
      "eq.flat": "Flat", "eq.bass": "Bass boost", "eq.treble": "Treble boost", "eq.vocal": "Vocal", "eq.rock": "Rock", "eq.pop": "Pop", "eq.jazz": "Jazz",
      "eq.classical": "Classical", "eq.electronic": "Electronic", "eq.loud": "Loudness", "eq.small": "Small speakers", "eq.night": "Late night (soft)",
      "snd.pods": "It plays on podcast episodes too, where the audio may be read.", "rate.btn": "Speed", "rate.title": "Playback speed", "rate.note": "The pitch stays the same. This device only.", "sl.btn": "Sleep timer", "sl.title": "Sleep timer", "sl.min": "{n} minutes", "sl.end": "End of this song", "sl.off": "Turn off the timer",
      "sl.left": "Stops in {n}", "sl.leftEnd": "Stops after this song", "sl.set": "The music stops in {n}.", "sl.setEnd": "The music stops after this song.",
      "sl.cleared": "Sleep timer off.", "s.lrclib": "Look up lyrics online (LRCLIB)", "s.lrclibHint": "Sends the title, artist, album and length of the song you open lyrics for.",
      "home.forYou": "Made for you", "kind.mix": "Mix", "mix.daily": "Daily mix", "mix.dailySub": "Songs you love and more, new every day",
      "mix.repeat": "On repeat", "mix.repeatSub": "What you play most this month", "mix.rewind": "Repeat rewind", "mix.rewindSub": "Old favourites you have not played for a while",
      "mix.radio": "Song radio", "mix.radioOf": "Radio: {s}", "mix.radioSub": "Songs like this one, from your music", "mix.empty": "Nothing here yet. Mixes are made from what you play on this device.",
      "mix.save": "Save as playlist", "toast.mixSaved": "Saved as playlist “{n}”.", "m.radio": "Song radio", "m.montage": "Use in Montage", "m.lyricsync": "Sync lyrics", "m.shelf": "Add to Media Shelf",
      "m.cover": "Find cover online", "toast.montage": "The song is in Files › Music › Free music and its credit is copied: paste it into your video's credits.",
      "toast.montageFail": "Could not get the song.", "recap.title": "My year in music", "recap.titleY": "{y} in music", "recap.sub": "Made on this device from what you played here.",
      "recap.minutes": "minutes of music", "recap.plays": "plays", "recap.songs": "different songs", "recap.topSongs": "Top songs", "recap.topArtists": "Top artists",
      "recap.month": "Month with the most music: {m}", "recap.months": "Month by month", "recap.save": "Save top songs as a playlist", "recap.plName": "My top songs {y}", "recap.none": "No plays in this year yet.",
      "imp.spotify": "Import from Spotify", "sp.title": "Import from Spotify",
      "sp.how": "In Spotify, ask for a copy of your data (Account › Privacy settings › Download your data). Spotify e-mails you a ZIP file: choose it here, or the Playlist and YourLibrary .json files inside it. A CSV from Exportify or TuneMyMusic works too.",
      "sp.hint": "Each Spotify playlist becomes a playlist here with the songs Music can play: songs on this device, on your servers or already in your music. Your liked songs become likes. Nothing is sent anywhere.",
      "sp.pick": "Choose files", "sp.busy": "Reading…", "sp.none": "No playlists or liked songs in these files.", "sp.done": "Playlists made: {p}. Songs found in your music: {m} of {n}.",
      "sp.likes": "Liked songs added: {n}.", "sp.missing": "Not found ({n})", "sp.copy": "Copy the list", "sp.liked": "Liked Songs (Spotify)",
      "sp.online": "Look for the missing songs on Jamendo and your servers", "sp.onlineHint": "Sends each song's title and artist to Jamendo and to your own servers. Only exact matches are added.",
      "sp.looking": "Looking… {d} of {n}", "sp.found": "More songs found and added: {n}.", "sp.zipErr": "Could not open this ZIP file.",
      "cv.find": "Find missing covers online", "cv.hint": "Asks MusicBrainz and the Cover Art Archive for the covers of your albums that have none. Only album and artist names are sent.",
      "cv.busy": "Looking for covers… {d} of {n}", "cv.done": "Covers found: {n}.", "cv.none": "No covers found.", "cv.all": "Every album has a cover.", "cv.one": "Cover found.", "cv.notOne": "No cover found for this album.",
      "s.mb": "Artist pages online (MusicBrainz, Wikipedia)", "s.mbHint": "A page for any artist in the world: bio, members, links and the whole discography. Sends the words you search for, the artist's MusicBrainz and Wikidata ids and the Wikipedia title; nothing about your music. Songs play only where they are free to play.",
      "mb.title": "Artists worldwide", "mb.offNote": "Find any artist in the world with a bio, members and the whole discography (MusicBrainz, Wikipedia).", "mb.turnOn": "Turn on",
      "mb.yours": "Artists you follow", "mb.follow": "Follow", "mb.following": "Following", "mb.followed": "You follow {n}.", "mb.unfollowed": "You no longer follow {n}.",
      "mb.followingKind": "Artist you follow", "mb.onDevice": "On this device", "mb.page": "Artist page",
      "mb.more": "More", "mb.less": "Less", "mb.fromWiki": "From Wikipedia (CC BY-SA 4.0)", "mb.free": "Free to play here", "mb.freeAlbums": "Free albums and live concerts",
      "mb.noneFree": "No free recordings of {n} were found. Their music can be heard in full at the links below.", "mb.noneFreeOff": "Turn on Free music in the settings to look for free recordings of {n}.",
      "mb.listenFull": "Listen in full", "mb.members": "Members", "mb.groups": "Member of", "mb.disc": "Discography",
      "mb.sh.album": "Albums", "mb.sh.single": "Singles and EPs", "mb.sh.live": "Live", "mb.sh.comp": "Compilations", "mb.sh.other": "Other",
      "mb.notFree": "Not free to play here", "mb.notFreeLong": "This song is not free to play in orOS. Listen to it in full here:",
      "mb.nFree": "{n} free here", "mb.albumNone": "None of these songs is free to play here. The ⋯ button has links to where the album can be heard in full.",
      "mb.l.home": "Official site", "mb.l.listen": "Listen on {s}", "mb.l.buy": "Buy on {s}", "mb.l.info": "{s}", "mb.l.mb": "Open in MusicBrainz", "mb.l.wiki": "Read on Wikipedia",
      "mb.ty.person": "Person", "mb.ty.group": "Group", "mb.ty.orchestra": "Orchestra", "mb.ty.choir": "Choir", "mb.ty.character": "Character",
      "mb.newFollow": "New from artists you follow", "mb.top": "Top artists this week", "mb.topSub": "What the world listens to most this week (ListenBrainz). Their pages show what plays free here.",
      "mb.fresh": "Fresh releases", "mb.similar": "Fans also like", "mb.stations": "Radio stations: {g}", "mb.radio": "Artist radio", "mb.radioOf": "Radio: {n}",
      "mb.radioBusy": "Building the radio from free songs…", "mb.radioNone": "No free songs of {n} or similar artists were found.",
      "lb.btn": "ListenBrainz account…", "lb.btnAs": "ListenBrainz: {u}", "lb.intro": "Connect your own free ListenBrainz account (MetaBrainz Foundation) to send what you listen to here, and to see the playlists ListenBrainz makes for you. Paste your user token from listenbrainz.org › Settings. It stays on this device, locked, and goes only to ListenBrainz.",
      "lb.token": "User token", "lb.get": "Get my token at listenbrainz.org", "lb.connect": "Connect", "lb.checking": "Checking…", "lb.connected": "Connected to ListenBrainz as {u}.",
      "lb.errFormat": "That is not a ListenBrainz user token (it looks like 8-4-4-4-12 letters and digits).", "lb.errToken": "ListenBrainz did not accept this token.",
      "lb.as": "Connected as {u}.", "lb.send": "Send what I listen to", "lb.sendHint": "A song counts after half of it or four minutes. Sent: title, artist, album, length and where it played from. Listens made offline go later.",
      "lb.queued": "Waiting to be sent: {n}.", "lb.profile": "Open my ListenBrainz page", "lb.disconnect": "Disconnect this device", "lb.gone": "ListenBrainz is disconnected on this device.",
      "lb.home": "From your ListenBrainz", "lb.none": "No playlists on ListenBrainz yet.", "lb.noneHere": "None of these songs is on this device or your servers. A tap shows where they can be heard in full.",
      "lb.save": "Save the songs that play here as a playlist", "lb.open": "Open on ListenBrainz",
      "mb.credit": "Artist details: MusicBrainz (CC0), Wikidata (CC0), Wikipedia (CC BY-SA 4.0); fans also like: ListenBrainz. Covers: Cover Art Archive.", "mb.creditAlbum": "Track list: MusicBrainz (CC0). Cover: Cover Art Archive.",
      "time.min": "{m} min", "time.h": "{h} h {m} min",
      "month.1": "January", "month.2": "February", "month.3": "March", "month.4": "April", "month.5": "May", "month.6": "June",
      "month.7": "July", "month.8": "August", "month.9": "September", "month.10": "October", "month.11": "November", "month.12": "December"
    },
    el: {
      "app": "Μουσική",
      "tab.home": "Αρχική", "tab.search": "Αναζήτηση", "tab.lib": "Η βιβλιοθήκη σου",
      "btn.add": "Προσθήκη μουσικής", "btn.more": "Ρυθμίσεις", "btn.back": "Πίσω",
      "drop": "Άφησε εδώ αρχεία μουσικής για να προστεθούν",
      "hello.m": "Καλημέρα", "hello.a": "Καλό απόγευμα", "hello.e": "Καλησπέρα",
      "home.recent": "Συνέχισε από εκεί που έμεινες", "home.pls": "Οι λίστες σου", "home.added": "Πρόσφατες προσθήκες", "home.top": "Αυτά που ακούς πιο συχνά",
      "home.albums": "Άλμπουμ", "home.shuffleAll": "Τυχαία όλα τα τραγούδια",
      "empty.title": "Η μουσική σου, στη συσκευή σου",
      "empty.body": "Πρόσθεσε τραγούδια ή έναν ολόκληρο φάκελο. Μένουν στα Αρχεία › Music, παίζουν χωρίς σύνδεση και, με το Vault Drive ανοιχτό, φτάνουν και στις άλλες συσκευές σου.",
      "empty.files": "Πρόσθεσε τραγούδια", "empty.folder": "Πρόσθεσε φάκελο",
      "empty.soon": "Ή άκου ελεύθερη μουσική από ανοιχτούς καταλόγους παρακάτω.",
      "search.ph": "Τι θέλεις να ακούσεις;", "search.none": "Δεν βρέθηκε τίποτα για «{q}».",
      "search.hint": "Ψάξε στα τραγούδια, τα άλμπουμ, τους καλλιτέχνες και τις λίστες σου.",
      "search.genres": "Περιήγηση ανά είδος",
      "sec.songs": "Τραγούδια", "sec.mine": "Στα αγαπημένα, στις λίστες και σε όσα άκουσες πρόσφατα", "sec.albums": "Άλμπουμ", "sec.artists": "Καλλιτέχνες", "sec.pls": "Λίστες", "sec.genres": "Είδη",
      "sec.audio": "Σταθμοί και podcasts", "au.station": "Σταθμός", "au.show": "Podcast", "au.ep": "Επεισόδιο · {s}",
      "au.inRadio": "Αναζήτηση σταθμών για «{q}»", "au.inPods": "Αναζήτηση podcasts για «{q}»",
      "lib.pl": "Λίστες", "lib.songs": "Τραγούδια", "lib.albums": "Άλμπουμ", "lib.artists": "Καλλιτέχνες", "lib.genres": "Είδη", "lib.folders": "Φάκελοι",
      "lib.newPl": "Νέα λίστα", "lib.liked": "Αγαπημένα τραγούδια", "lib.empty": "Δεν υπάρχει τίποτα εδώ ακόμα.",
      "sort.title": "Τίτλος", "sort.artist": "Καλλιτέχνης", "sort.album": "Άλμπουμ", "sort.added": "Πρόσφατες προσθήκες", "sort.by": "Ταξινόμηση",
      "n.songs": "{n} τραγούδια", "n.song": "1 τραγούδι", "n.albums": "{n} άλμπουμ", "n.album": "1 άλμπουμ",
      "kind.album": "Άλμπουμ", "kind.artist": "Καλλιτέχνης", "kind.pl": "Λίστα", "kind.genre": "Είδος", "kind.folder": "Φάκελος", "kind.single": "Τραγούδι",
      "unknown.artist": "Άγνωστος καλλιτέχνης", "unknown.album": "Άγνωστο άλμπουμ",
      "play": "Αναπαραγωγή", "pause": "Παύση", "shuffle": "Τυχαία σειρά", "shuffleOn": "Τυχαία σειρά: ναι", "shuffleOff": "Τυχαία σειρά: όχι",
      "repeat.off": "Επανάληψη: όχι", "repeat.all": "Επανάληψη όλων", "repeat.one": "Επανάληψη ενός",
      "next": "Επόμενο", "prev": "Προηγούμενο", "like": "Αποθήκευση στα αγαπημένα", "unlike": "Αφαίρεση από τα αγαπημένα",
      "more": "Περισσότερα", "queue": "Ουρά", "close": "Κλείσιμο", "volume": "Ένταση", "seek": "Θέση",
      "m.playNext": "Παίξε το επόμενο", "m.addQueue": "Πρόσθεσε στην ουρά", "m.addPl": "Πρόσθεσε σε λίστα", "m.album": "Πήγαινε στο άλμπουμ", "m.artist": "Πήγαινε στον καλλιτέχνη",
      "m.removePl": "Αφαίρεση από αυτή τη λίστα", "m.up": "Μετακίνηση πάνω", "m.down": "Μετακίνηση κάτω", "m.delete": "Διαγραφή από αυτή τη συσκευή",
      "m.rename": "Μετονομασία", "m.wake": "Ξύπνα με αυτή τη λίστα", "wake.label": "Μουσική: {s}", "m.deletePl": "Διαγραφή λίστας", "m.info": "Λεπτομέρειες",
      "pl.name": "Όνομα λίστας", "pl.my": "Η λίστα μου #{n}", "pl.create": "Δημιουργία", "pl.save": "Αποθήκευση", "cancel": "Ακύρωση",
      "pl.pick": "Πρόσθεσε σε λίστα", "pl.deleteQ": "Να διαγραφεί η λίστα «{n}»; Τα τραγούδια μένουν στη βιβλιοθήκη σου.",
      "pl.emptyRows": "Η λίστα είναι άδεια. Χρησιμοποίησε το «Πρόσθεσε σε λίστα» σε οποιοδήποτε τραγούδι.",
      "del.q": "Να διαγραφεί το «{t}» από αυτή τη συσκευή; Το αρχείο φεύγει από τα Αρχεία › Music (και από τις άλλες συσκευές σου με το Vault Drive).",
      "del.many": "Να διαγραφούν αυτά τα {n} τραγούδια από αυτή τη συσκευή;",
      "missing": "Δεν υπάρχει σε αυτή τη συσκευή", "missing.toast": "Αυτό το τραγούδι δεν υπάρχει σε αυτή τη συσκευή. Πρόσθεσε το αρχείο του στα Αρχεία › Music.",
      "play.none": "Δεν υπάρχουν ακόμη τραγούδια για να παίξουν εδώ.", "play.wait": "Τα τραγούδια φορτώνουν ακόμη. Ξεκινούν μόλις έρθουν.",
      "now.from": "Παίζει από", "now.lib": "Η βιβλιοθήκη σου", "q.now": "Παίζει τώρα", "q.up": "Στη σειρά", "q.next": "Επόμενα από: {n}",
      "q.clear": "Καθαρισμός", "q.empty": "Δεν υπάρχει τίποτα άλλο στην ουρά.", "q.remove": "Αφαίρεση από την ουρά",
      "toast.added": "Προστέθηκε στη λίστα «{n}».", "toast.queued": "Προστέθηκε στην ουρά.", "toast.next": "Παίζει αμέσως μετά.",
      "toast.liked": "Αποθηκεύτηκε στα αγαπημένα.", "toast.unliked": "Αφαιρέθηκε από τα αγαπημένα.",
      "toast.saved": "Προστέθηκαν {n} τραγούδια.", "toast.saved1": "Προστέθηκε 1 τραγούδι.", "toast.skip": "{n} αρχεία δεν ήταν μουσική και αφέθηκαν έξω.",
      "toast.deleted": "Διαγράφηκε.", "toast.err": "Κάτι πήγε στραβά ({c}).", "toast.noFs": "Ο δίσκος του orOS δεν είναι διαθέσιμος εδώ.",
      "toast.cant": "Αυτό το τραγούδι δεν παίζει εδώ.",
      "toast.skipped": "Το «{t}» δεν παίζει εδώ, γι’ αυτό παίζει το επόμενο τραγούδι.",
      "scan.busy": "Διαβάζω τη μουσική σου… {d} από {n}", "scan.done": "Η βιβλιοθήκη είναι ενημερωμένη.",
      "s.title": "Ρυθμίσεις Μουσικής", "s.rescan": "Ξαναδιάβασε τον φάκελο μουσικής", "s.rescanHint": "Χρησιμοποίησέ το αφού προσθέσεις ή αλλάξεις αρχεία στα Αρχεία › Music.",
      "s.legacy": "Παλιές ετικέτες (ID3v1, Latin-1)", "s.legacyAuto": "Αυτόματη αναγνώριση ελληνικών", "s.legacyEl": "Πάντα ελληνικά (Windows-1253)",
      "s.legacyLatin": "Πάντα δυτικά (Latin-1)", "s.folder": "Άνοιγμα του φακέλου μουσικής στα Αρχεία", "s.stats": "{n} τραγούδια · {a} άλμπουμ · {r} καλλιτέχνες",
      "s.keys": "Πλήκτρα: Space αναπαραγωγή/παύση · ← → 10 δ. πίσω/μπρος · Shift+← → προηγούμενο/επόμενο · S τυχαία · R επανάληψη · L αγαπημένο",
      "info.file": "Αρχείο", "info.format": "Μορφή", "info.size": "Μέγεθος", "info.genre": "Είδος", "info.year": "Έτος", "info.track": "Κομμάτι",
      "info.length": "Διάρκεια",
      "liked.empty": "Τα τραγούδια που σου αρέσουν εμφανίζονται εδώ. Πάτησε την καρδιά σε οποιοδήποτε τραγούδι.",
      "lk.genre": "Είδος", "lk.lic": "Άδεια χρήσης", "lk.all": "Όλα", "lk.none": "Κανένα αγαπημένο δεν ταιριάζει σε αυτές τις επιλογές.",
      "gb.pop": "Ποπ", "gb.rock": "Ροκ", "gb.metal": "Μέταλ", "gb.electronic": "Ηλεκτρονική", "gb.hiphop": "Χιπ χοπ", "gb.rnb": "R&B και σόουλ",
      "gb.jazz": "Τζαζ", "gb.blues": "Μπλουζ", "gb.folk": "Φολκ", "gb.country": "Κάντρι", "gb.latin": "Λάτιν", "gb.reggae": "Ρέγκε",
      "gb.world": "Έθνικ", "gb.greek": "Ελληνική", "gb.classical": "Κλασική", "gb.soundtrack": "Μουσική ταινιών", "gb.ambient": "Ambient και χαλαρή", "gb.other": "Άλλο",
      "lic.pd": "CC0 / κοινό κτήμα", "lic.by": "CC BY", "lic.by-sa": "CC BY-SA", "lic.by-nd": "CC BY-ND", "lic.by-nc": "CC BY-NC", "lic.by-nc-sa": "CC BY-NC-SA",
      "lic.by-nc-nd": "CC BY-NC-ND", "lic.sampling+": "Sampling+", "lic.nc-sampling+": "NC Sampling+", "lic.lma": "Live Music Archive", "lic.listen": "Δωρεάν ακρόαση",
      "lic.player": "Player υπηρεσίας", "lic.own": "Τα αρχεία σου", "lic.srv": "Οι διακομιστές σου", "lic.unknown": "Άγνωστη",
      "lh.pd": "Ελεύθερο για κάθε χρήση, και εμπορική, χωρίς αναφορά.", "lh.by": "Κάθε χρήση, και εμπορική, με αναφορά του δημιουργού.",
      "lh.by-sa": "Κάθε χρήση με αναφορά· ό,τι φτιάξεις από αυτό κρατά την ίδια άδεια.", "lh.by-nd": "Μοιράσου το με αναφορά, και εμπορικά, αλλά αυτούσιο.",
      "lh.by-nc": "Μόνο μη εμπορική χρήση, με αναφορά.", "lh.by-nc-sa": "Μη εμπορική χρήση με αναφορά· ό,τι φτιάξεις από αυτό κρατά την ίδια άδεια.",
      "lh.by-nc-nd": "Μόνο μη εμπορική διανομή, με αναφορά και αυτούσιο.", "lh.sampling+": "Κομμάτια του επιτρέπεται να γίνουν samples, και εμπορικά, με αναφορά· ολόκληρο το τραγούδι μόνο μη εμπορικά.",
      "lh.nc-sampling+": "Κομμάτια του και ολόκληρο το τραγούδι μόνο μη εμπορικά, με αναφορά.", "lh.lma": "Ζωντανές ηχογραφήσεις που οι μπάντες επιτρέπουν να μοιράζονται μη εμπορικά.",
      "lh.listen": "Audius: ο καλλιτέχνης το μοιράζεται για ακρόαση. Χωρίς ελεύθερη άδεια: ούτε αντίγραφα ούτε επαναχρησιμοποίηση.", "lh.player": "Παίζει στο δικό player της υπηρεσίας (Bandcamp, SoundCloud, YouTube…)· ισχύουν οι δικοί της όροι.",
      "lh.own": "Αρχεία στη συσκευή σου: τα δικαιώματα είναι όπως τα απέκτησες.", "lh.srv": "Τραγούδια στους δικούς σου διακομιστές: τα δικαιώματα είναι όπως τα απέκτησες.", "lh.unknown": "Για αυτά τα τραγούδια δεν είναι γνωστή άδεια.",
      "m.genre": "Αλλαγή είδους…", "m.genreArtist": "Είδος για όλα τα αγαπημένα από {a}…",
      "gn.title": "Είδος", "gn.now": "Τώρα: {g} ({how})", "gn.nowN": "{n} τραγούδια", "gn.auto": "Αυτόματα", "gn.own": "Άλλο είδος…", "gn.ownLabel": "Όνομα είδους", "gn.save": "Αποθήκευση",
      "gn.done": "Μπήκε στο είδος {g}.", "gn.doneN": "{n} τραγούδια μπήκαν στο είδος {g}.", "gn.reset": "Επέστρεψε στο αυτόματο είδος.",
      "gn.how.you": "δική σου επιλογή", "gn.how.tag": "από το τραγούδι ή την πηγή του", "gn.how.page": "από τη σελίδα είδους όπου το αγάπησες", "gn.how.mb": "από το MusicBrainz", "gn.how.": "δεν βρέθηκε είδος",
      "gn.mbOff": "Αγαπημένα χωρίς είδος: {n}. Με τις «Σελίδες καλλιτεχνών online» ανοιχτές, η Μουσική ρωτά το MusicBrainz για το είδος των καλλιτεχνών τους (στέλνονται μόνο τα ονόματα των καλλιτεχνών).",
      "gn.busy": "Αναζήτηση ειδών στο MusicBrainz… (απομένουν {n} καλλιτέχνες)",
      "home.free": "Ελεύθερη μουσική", "home.freeSub": "Ανοιχτοί κατάλογοι: Jamendo, Internet Archive, Free Music Archive, Openverse, ccMixter, Kevin MacLeod, Audius, Musopen, National Jukebox, Europeana και DPLA. Κάθε τραγούδι δείχνει την άδειά του (Audius: δωρεάν ακρόαση).",
      "home.genres": "Ελεύθερη μουσική ανά είδος", "kind.free": "Ελεύθερη μουσική", "home.moods": "Διάθεση (Jamendo)", "kind.mood": "Διάθεση",
      "o.title": "Ελεύθερη μουσική online", "o.all": "Όλα", "o.loading": "Φόρτωση…", "o.more": "Δείξε περισσότερα", "o.none": "Δεν βρέθηκε τίποτα εδώ.",
      "o.fromQueue": "Η λίστα δεν φόρτωσε αυτή τη φορά. Αυτά είναι τα τραγούδια που παίζουν από εδώ.",
      "o.err": "Δεν ήρθε απάντηση από {s}.", "o.busy": "Πολλά αιτήματα προς {s}. Δοκίμασε ξανά σε ένα λεπτό.", "o.offline": "Δεν υπάρχει σύνδεση.",
      "o.retry": "Δοκίμασε ξανά", "o.closed": "Αυτό δεν έχει ανοιχτή άδεια, οπότε η Μουσική δεν το παίζει.", "o.wait": "Αναζήτηση online…",
      "o.albums": "Άλμπουμ · {s}", "o.songs": "Τραγούδια · {s}",
      "fl.btn": "Φίλτρα",
      "fl.btnN": "Φίλτρα ({n} ενεργά)",
      "fl.title": "Φίλτρα αναζήτησης",
      "fl.hint": "Τα φίλτρα δουλεύουν με λέξεις ή χωρίς. Μια πηγή που δεν μπορεί να εφαρμόσει ένα φίλτρο παραλείπεται, ώστε τίποτα από όσα βλέπεις να μην το αγνοεί.",
      "fl.any": "Όλα",
      "fl.apply": "Εμφάνιση αποτελεσμάτων",
      "fl.clear": "Καθαρισμός φίλτρων",
      "fl.active": "Ενεργά φίλτρα",
      "fl.remove": "Αφαίρεση φίλτρου {f}",
      "fl.g.g": "Είδος",
      "fl.g.cc": "Χώρα",
      "fl.g.dur": "Διάρκεια",
      "fl.g.lic": "Άδεια",
      "fl.g.y": "Χρονιά",
      "fl.g.vi": "Φωνητικά",
      "fl.g.mood": "Διάθεση",
      "fl.g.sp": "Τέμπο",
      "fl.g.gd": "Φωνή",
      "fl.g.ae": "Ήχος",
      "fl.g.off": "Χωρίς σύνδεση",
      "fl.ccNote": "Jamendo και ζωντανές ηχογραφήσεις",
      "fl.dur.s": "Κάτω από 2 λεπτά",
      "fl.dur.m": "2–5 λεπτά",
      "fl.dur.l": "5–10 λεπτά",
      "fl.dur.xl": "Πάνω από 10 λεπτά",
      "fl.pd": "Κοινό κτήμα ή CC0",
      "fl.pdHint": "Χωρίς κανέναν όρο.",
      "fl.com": "Επιτρέπει εμπορική χρήση",
      "fl.comHint": "Αφήνει έξω τις άδειες NC (μη εμπορική χρήση).",
      "fl.mod": "Επιτρέπει αλλαγές και remix",
      "fl.modHint": "Αφήνει έξω τις άδειες ND (χωρίς παράγωγα έργα).",
      "fl.off": "Μπορεί να μείνει χωρίς σύνδεση",
      "fl.offHint": "Μόνο τραγούδια που η άδεια και η πηγή τους επιτρέπουν αντίγραφο σε αυτή τη συσκευή.",
      "fl.y0": "Από",
      "fl.y1": "Έως",
      "fl.from": "από {y}",
      "fl.to": "έως {y}",
      "fl.vocal": "Με φωνητικά",
      "fl.instr": "Ορχηστρικό",
      "fl.sp.verylow": "Πολύ αργό",
      "fl.sp.low": "Αργό",
      "fl.sp.medium": "Μέτριο",
      "fl.sp.high": "Γρήγορο",
      "fl.sp.veryhigh": "Πολύ γρήγορο",
      "fl.gd.female": "Γυναικεία φωνή",
      "fl.gd.male": "Ανδρική φωνή",
      "fl.ae.acoustic": "Ακουστικό",
      "fl.ae.electric": "Ηλεκτρικό",
      "fl.sort": "Σειρά",
      "fl.sort.rel": "Καλύτερη αντιστοιχία",
      "fl.sort.pop": "Πιο δημοφιλή",
      "fl.sort.new": "Πιο πρόσφατα",
      "fl.skipped": "Παραλείφθηκαν:",
      "fl.skipOne": "{s} (δεν φιλτράρει κατά {f})",
      "fl.skipMine": "Η μουσική σου παραλείπεται: δεν φιλτράρεται κατά {f}.",
      "fl.mine": "Η μουσική σου",
      "fl.needOpen": "Άνοιξε την ελεύθερη μουσική online στις Ρυθμίσεις για να ψάχνεις στους ανοιχτούς καταλόγους με φίλτρα.",
      "au.free": "Δωρεάν ακρόαση",
      "au.freeLong": "Ο καλλιτέχνης μοιράζεται αυτό το τραγούδι για δωρεάν ακρόαση στο Audius. Δεν έχει ελεύθερη άδεια: μόνο ακρόαση, χωρίς αντίγραφα ή επαναχρησιμοποίηση.",
      "au.note": "Audius: οι καλλιτέχνες μοιράζονται αυτά τα τραγούδια για δωρεάν ακρόαση. Τα περισσότερα δεν έχουν ελεύθερη άδεια, οπότε παίζουν μόνο online και ένα φίλτρο άδειας αφήνει έξω το Audius.",
      "eu.needKey": "Η Europeana θέλει το δικό σου δωρεάν κλειδί API.",
      "eu.addKey": "Προσθήκη κλειδιού",
      "eu.key": "Το κλειδί σου API της Europeana",
      "eu.keyPh": "Επικόλλησε το κλειδί σου",
      "eu.keySaved": "Το κλειδί αποθηκεύτηκε (επικόλλησε νέο για αλλαγή)",
      "eu.getKey": "Πάρε δωρεάν κλειδί στο europeana.eu",
      "eu.keyHint": "Το κλειδί φυλάγεται σφραγισμένο. Με τον συγχρονισμό ανοιχτό φτάνει και στις άλλες συσκευές σου, κρυπτογραφημένο με τη φράση συγχρονισμού. Δεν πηγαίνει ποτέ πουθενά αλλού εκτός από το api.europeana.eu.",
      "eu.save": "Αποθήκευση κλειδιού",
      "eu.saved": "Το κλειδί της Europeana αποθηκεύτηκε.",
      "eu.saveErr": "Το κλειδί δεν αποθηκεύτηκε σε αυτή τη συσκευή.",
      "eu.forget": "Αφαίρεση κλειδιού",
      "eu.forgot": "Το κλειδί της Europeana αφαιρέθηκε.",
      "eu.badKey": "Η Europeana δεν δέχτηκε το κλειδί. Έλεγξέ το στις Ρυθμίσεις › Πηγές.",
      "src.btn": "Πηγές",
      "src.title": "Πηγές",
      "src.hint": "Ποιους ανοιχτούς καταλόγους ρωτά η Μουσική όταν περιηγείσαι ή ψάχνεις. Ο καθένας ρωτιέται κατευθείαν από αυτή τη συσκευή, μόνο τότε.",
      "src.jm": "Ανεξάρτητοι καλλιτέχνες με άδειες Creative Commons. Μόνο online.",
      "src.ia": "Netlabels, κλασική και το Live Music Archive· μόνο ανοιχτές άδειες.",
      "src.ov": "Τραγούδια Creative Commons και κοινού κτήματος από Wikimedia Commons, Freesound και άλλες πηγές.",
      "src.cc": "Remix, ορχηστρικά και a cappella με άδειες Creative Commons.",
      "src.au": "Δωρεάν ακρόαση: οι καλλιτέχνες μοιράζονται τραγούδια για να ακουστούν, τα περισσότερα χωρίς ελεύθερη άδεια. Μόνο online.",
      "src.eu": "Ηχογραφήσεις με ανοιχτή άδεια από αρχεία και ραδιόφωνα της Ευρώπης. Θέλει το δικό σου δωρεάν κλειδί.",
      "src.fm": "Τα άλμπουμ Creative Commons του Free Music Archive, σωσμένα στο Internet Archive.",
      "src.km": "Πάνω από 1.400 ορχηστρικά κομμάτια του Kevin MacLeod (incompetech), όλα CC BY 4.0. Παίζουν μόνο online: το incompetech δεν επιτρέπει σε browser να κρατήσει αντίγραφο.",
      "src.mo": "Ηχογραφήσεις κλασικής μουσικής του Musopen σε κοινό κτήμα, σωσμένες στο Internet Archive.",
      "src.jb": "Το National Jukebox της Library of Congress: ηχογραφήσεις από το 1900 ως το 1925, σε κοινό κτήμα.",
      "src.dp": "Ηχογραφήσεις με ανοιχτή άδεια από αμερικανικές βιβλιοθήκες και αρχεία. Θέλει το δικό σου δωρεάν κλειδί.",
      "src.fw": "Funkwhale (open.audio): μουσική που μοιράζονται άνθρωποι στο ανοιχτό δίκτυο Funkwhale. Εμφανίζονται μόνο τραγούδια με άδεια Creative Commons ή CC0. Μόνο online.",
      "dp.needKey": "Το DPLA θέλει το δικό σου δωρεάν κλειδί API.",
      "dp.key": "Το κλειδί σου API του DPLA",
      "dp.getKey": "Πώς παίρνεις δωρεάν κλειδί (dp.la)",
      "dp.keyHint": "Το κλειδί φυλάγεται σφραγισμένο. Με τον συγχρονισμό ανοιχτό φτάνει και στις άλλες συσκευές σου, κρυπτογραφημένο με τη φράση συγχρονισμού. Δεν πηγαίνει ποτέ πουθενά αλλού εκτός από το api.dp.la.",
      "dp.saved": "Το κλειδί του DPLA αποθηκεύτηκε.",
      "dp.forgot": "Το κλειδί του DPLA αφαιρέθηκε.",
      "dp.badKey": "Το DPLA δεν δέχτηκε το κλειδί (32 γράμματα και αριθμοί). Έλεγξέ το στις Ρυθμίσεις › Πηγές.",
      "dp.note": "DPLA: εμφανίζονται μόνο ηχογραφήσεις με ανοιχτή άδεια που παίζουν εδώ.",
      "fw.note": "Funkwhale: εμφανίζονται μόνο τραγούδια για τα οποία ο ανεβάζων διάλεξε ελεύθερη άδεια· τα υπόλοιπα μένουν στο open.audio.",
      "sv.free": "Servers ελεύθερης μουσικής:",
      "src.more": "Κι άλλη ελεύθερη μουσική αλλού",
      "em.sc": "SoundCloud", "em.bc": "Bandcamp",
      "em.badge": "Παίζει στον δικό του player της υπηρεσίας, μέσα στο Music. Όχι στην ουρά, όχι εκτός σύνδεσης.",
      "em.play": "Αναπαραγωγή στον player του {s}",
      "em.player": "Player του {s}",
      "em.add": "Σύνδεσμος από YouTube, Spotify, Deezer, Mixcloud, Bandcamp ή SoundCloud",
      "em.addLabel": "Επικόλλησε τη διεύθυνση ενός βίντεο ή μιας λίστας του YouTube ή του YouTube Music, ενός τραγουδιού, άλμπουμ ή λίστας του Spotify ή του Deezer, μιας εκπομπής του Mixcloud, ενός άλμπουμ ή τραγουδιού του Bandcamp, ή ενός τραγουδιού ή μιας λίστας του SoundCloud",
      "em.go": "Αναπαραγωγή",
      "em.bad": "Αυτή δεν είναι διεύθυνση του YouTube, του Spotify, του Deezer, του Mixcloud, του Bandcamp ή του SoundCloud που μπορεί να παίξει το Music.",
      "em.busy": "Άνοιγμα του player…",
      "em.fail": "Ο player δεν άνοιξε. Έλεγξε τη διεύθυνση και τη σύνδεση.",
      "em.turnOn": "Ενεργοποίηση και αναπαραγωγή",
      "em.more": "Εμφάνιση των τραγουδιών", "em.less": "Απόκρυψη των τραγουδιών",
      "em.onBc": "Στο Bandcamp", "em.onSc": "Στο SoundCloud", "em.scPlay": "Αναπαραγωγή: {n} στο SoundCloud",
      "em.bcNone": "Το MusicBrainz δεν έχει ακόμα άλμπουμ στο Bandcamp για: {n}.",
      "em.offNote": "Αυτά παίζουν εδώ στους players του Bandcamp και του SoundCloud, μόλις τους ενεργοποιήσεις.", "em.turnOn0": "Ενεργοποίηση",
      "em.tagBtn": "Bandcamp και SoundCloud", "em.tagOpen": "{g}: καλλιτέχνες στο Bandcamp και στο SoundCloud",
      "em.tagSub": "Καλλιτέχνες με αυτό το είδος στο MusicBrainz. Ένα σήμα δείχνει ποιος έχει Bandcamp ή SoundCloud· η σελίδα του τα παίζει.",
      "em.checking": "Ψάχνω τις σελίδες τους στο Bandcamp και στο SoundCloud…",
      "em.qOff": "Ενεργοποίησε τους players του Bandcamp και του SoundCloud για να βρεις εκεί και το {q}.", "em.qNone": "Τίποτα στο Bandcamp ή στο SoundCloud με το όνομα {q}. Αν ο καλλιτέχνης έχει άλλη διεύθυνση, επικόλλησέ την εδώ.", "em.qHow": "Βρέθηκε με το όνομα. Αν δεν είναι ο καλλιτέχνης που εννοείς, επικόλλησε εδώ τη διεύθυνσή του.",
      "s.emb": "Players του Bandcamp και του SoundCloud",
      "s.embHint": "Γράψε το όνομα ενός καλλιτέχνη στην Αναζήτηση (αναζητείται στο Wikidata και ως όνομα.bandcamp.com και soundcloud.com/όνομα) ή επικόλλησε έναν σύνδεσμο Bandcamp ή SoundCloud, και παίζει εδώ, στον δικό του player της υπηρεσίας. Βάλ' τον στα αγαπημένα ή σε λίστα όπως κάθε τραγούδι. Η υπηρεσία βλέπει τι ακούς, όπως και στον δικό της ιστότοπο· μια σελίδα του Bandcamp διαβάζεται μία φορά μέσω του relay του orOS για να βρεθεί ο player της. Δεν μπαίνει στην ουρά, δεν έχει ισοσταθμιστή, δεν παίζει εκτός σύνδεσης και σταματά όταν κλείσει το Music.",
      "em.yt": "YouTube",
      "em.sp": "Spotify",
      "em.onYt": "Στο YouTube",
      "em.onSp": "Στο Spotify",
      "em.ytPlay": "Αναπαραγωγή: {n} στο YouTube",
      "em.spPlay": "Αναπαραγωγή: {n} στο Spotify",
      "s.yt": "YouTube και YouTube Music",
      "s.ytHint": "Το YouTube είναι υπηρεσία της Google, γι' αυτό είναι κλειστό μέχρι να το ανοίξεις (μόνο σε αυτή τη συσκευή). Τότε ένας σύνδεσμος YouTube ή YouTube Music, το κανάλι ενός καλλιτέχνη ή ένα βίντεο από την Αναζήτηση παίζει εδώ, στον δικό του player του YouTube, που μένει ορατός. Ιδιωτικά: μέσω youtube-nocookie.com, χωρίς τον λογαριασμό σου στο YouTube. Με τον λογαριασμό μου: μέσω youtube.com, με τον λογαριασμό με τον οποίο είσαι συνδεδεμένος σε αυτόν τον browser (με YouTube Premium χωρίς διαφημίσεις). Η Google βλέπει τι ακούς και τη διεύθυνση IP σου, όπως και στο youtube.com. Οι κανόνες του YouTube δεν επιτρέπουν αναπαραγωγή στο παρασκήνιο: το βίντεο σταματά όταν το Music κρύβεται ή ελαχιστοποιείται. Δεν μπαίνει στην ουρά, δεν έχει ισοσταθμιστή και δεν παίζει εκτός σύνδεσης. Όσο είναι κλειστό, τίποτα δεν στέλνεται στη Google.",
      "s.sp": "Player του Spotify",
      "s.spHint": "Ένας σύνδεσμος Spotify (τραγούδι, άλμπουμ, λίστα, καλλιτέχνης, podcast) ή ένας καλλιτέχνης από την Αναζήτηση παίζει εδώ, στον δικό του player του Spotify. Συνδέσου στο open.spotify.com σε αυτόν τον browser για να ακούς ολόκληρα τραγούδια (Free ή Premium)· αλλιώς το Spotify παίζει αποσπάσματα 30 δευτερολέπτων. Το Spotify βλέπει τι ακούς, όπως και στον δικό του ιστότοπο. Δεν μπαίνει στην ουρά, δεν έχει ισοσταθμιστή και δεν παίζει εκτός σύνδεσης.",
      "yt.off": "Κλειστό",
      "yt.priv": "Ανοιχτό, ιδιωτικά (χωρίς τον λογαριασμό μου)",
      "yt.acct": "Ανοιχτό, με τον λογαριασμό μου στο YouTube σε αυτόν τον browser",
      "yt.onPriv": "Ενεργοποίηση, ιδιωτικά",
      "yt.onAcct": "Ενεργοποίηση με τον λογαριασμό μου στο YouTube",
      "yt.of": "{i} από {n}",
      "yt.next": "Επόμενο βίντεο",
      "yt.qNone": "Τίποτα στο YouTube ή στο Spotify με το όνομα {q}. Επικόλλησε εδώ έναν σύνδεσμο για να παίξει.",
      "yt.qNoneKey": "Δεν βρέθηκε τίποτα για: {q}. Χωρίς κλειδί YouTube, η Μουσική βρίσκει μόνο όσα τραγούδια, άλμπουμ και κανάλια καταγράφουν το Wikidata και το MusicBrainz, και λείπουν πολλά. Επικόλλησε εδώ έναν σύνδεσμο YouTube ή πρόσθεσε το δικό σου δωρεάν κλειδί (Ρυθμίσεις › Πηγές) για αναζήτηση σε όλο το YouTube.",
      "yt.keySec": "Δικό σου κλειδί YouTube",
      "yt.keyHow": "Πώς παίρνω δωρεάν κλειδί YouTube",
      "yt.qFew": "Χωρίς κλειδί YouTube, η Μουσική βρίσκει μόνο όσα τραγούδια, άλμπουμ και κανάλια καταγράφουν το Wikidata και το MusicBrainz. Επικόλλησε εδώ έναν σύνδεσμο YouTube ή πρόσθεσε το δικό σου δωρεάν κλειδί για πλήρη αναζήτηση στο YouTube.",
      "yt.lists": "Playlists του YouTube (άλμπουμ)",
      "yt.badKey": "Το YouTube δεν δέχτηκε το κλειδί ή εξαντλήθηκε το ημερήσιο όριό του. Έλεγξέ το στις Ρυθμίσεις › Πηγές.",
      "yt.key": "Το κλειδί σου YouTube Data API (προαιρετικό)",
      "yt.getKey": "Πώς παίρνεις δωρεάν κλειδί (Google Cloud)",
      "yt.keyHint": "Με το δικό σου κλειδί η Αναζήτηση βρίσκει και μουσικά βίντεο στο YouTube. Το κλειδί φυλάγεται σφραγισμένο. Με τον συγχρονισμό ανοιχτό φτάνει και στις άλλες συσκευές σου, κρυπτογραφημένο με τη φράση συγχρονισμού. Δεν πηγαίνει ποτέ πουθενά αλλού εκτός από το googleapis.com.",
      "yt.saved": "Το κλειδί του YouTube αποθηκεύτηκε.",
      "yt.forgot": "Το κλειδί του YouTube αφαιρέθηκε.",
      "em.dz": "Deezer",
      "em.mc": "Mixcloud",
      "em.onDz": "Στο Deezer",
      "em.dzPlay": "Αναπαραγωγή: {n} στο Deezer",
      "em.dzNone": "Δεν βρέθηκε {n} στο Deezer.",
      "s.dz": "Player του Deezer",
      "s.dzHint": "Το Deezer ψάχνεται χωρίς λογαριασμό: τραγούδια, άλμπουμ και καλλιτέχνες από την Αναζήτηση ή ένας σύνδεσμος Deezer παίζουν εδώ, στον δικό του player του Deezer. Συνδέσου στο deezer.com σε αυτόν τον browser για να ακούς ολόκληρα τραγούδια· αλλιώς το Deezer παίζει αποσπάσματα 30 δευτερολέπτων. Το Deezer βλέπει τι ψάχνεις και τι ακούς, όπως και στον δικό του ιστότοπο. Δεν μπαίνει στην ουρά, δεν έχει ισοσταθμιστή και δεν παίζει εκτός σύνδεσης.",
      "s.mc": "Player του Mixcloud (DJ mixes και ραδιοφωνικές εκπομπές)",
      "s.mcHint": "Το Mixcloud έχει DJ mixes και ραδιοφωνικές εκπομπές, που παίζουν ολόκληρες και δωρεάν (με τις διαφημίσεις του Mixcloud). Εκπομπές από την Αναζήτηση ή ένας σύνδεσμος Mixcloud παίζουν εδώ, στον δικό του player του Mixcloud. Το Mixcloud βλέπει τι ψάχνεις και τι ακούς, όπως και στον δικό του ιστότοπο. Δεν μπαίνει στην ουρά, δεν έχει ισοσταθμιστή και δεν παίζει εκτός σύνδεσης.",
      "dz.songs": "Τραγούδια στο Deezer",
      "dz.albums": "Άλμπουμ και καλλιτέχνες στο Deezer",
      "mc.shows": "Mixes και εκπομπές στο Mixcloud",
      "dz.qNone": "Τίποτα στο Deezer ή στο Mixcloud για {q}.",
      "dz.qHow": "Το Deezer παίζει αποσπάσματα 30 δευτερολέπτων, εκτός αν έχεις συνδεθεί στο deezer.com σε αυτόν τον browser.",
      "src.moby": "mobygratis: δωρεάν ορχηστρικά του Moby για τα δικά σου μη εμπορικά βίντεο, ταινίες και remix, με δική του άδεια. Ανοίγει τον ιστότοπο· δεν παίζει εδώ.",
      "fl.sort.dig": "Βαθύ σκάψιμο: σπάνια ακουσμένα, τα καλύτερα πρώτα (Internet Archive)",
      "fl.ll": "Μόνο lossless (FLAC)",
      "fl.llHint": "Άλμπουμ που υπάρχουν και σε μορφή χωρίς απώλειες. Μόνο οι συλλογές του Internet Archive το δείχνουν.",
      "fl.g.ll": "Lossless",
      "m.credits": "Αντιγραφή credits",
      "crd.none": "Δεν υπάρχουν τραγούδια από τους ανοιχτούς καταλόγους σε αυτή τη λίστα.",
      "crd.copied": "Αντιγράφηκαν τα credits για {n} τραγούδια.",
      "lma.title": "Εξερεύνηση συναυλιών",
      "lab.title": "Netlabels",
      "lab.sub": "Ελεύθερες δισκογραφικές στο Internet Archive, η καθεμία με τις δικές της κυκλοφορίες Creative Commons.",
      "lab.find": "Βρες netlabel",
      "lab.found": "Netlabels",
      "lab.top": "Τα πιο ακουσμένα netlabels",
      "lab.one": "Netlabel",
      "lma.sub": "Live Music Archive: ηχογραφήσεις συναυλιών από συγκροτήματα που επιτρέπουν ελεύθερη, μη εμπορική διάδοση. Συγκρότημα, χρονιά, συναυλία.",
      "lma.find": "Βρες συγκρότημα",
      "lma.go": "Εύρεση",
      "lma.found": "Συγκροτήματα",
      "lma.top": "Τα πιο ακουσμένα συγκροτήματα",
      "lma.plays": "{n} ακροάσεις",
      "lma.band": "Συγκρότημα",
      "lma.shows": "{n} συναυλίες σε {y} χρονιές",
      "lma.year": "Χρονιά",
      "lma.nShows": "{n} συναυλίες",
      "lma.lossless": "Lossless",
      "lma.sbd": "Soundboard: ηχογράφηση από την κονσόλα",
      "lma.aud": "Audience: ηχογράφηση από το κοινό",
      "lma.mtx": "Matrix: μείξη κονσόλας και κοινού",
      "lma.noneKind": "Καμία συναυλία αυτής της χρονιάς δεν ταιριάζει. Διάλεξε «Όλα».",
      "ss.title": "Αποθηκευμένες αναζητήσεις",
      "ss.save": "Αποθήκευση αναζήτησης",
      "ss.saved": "Αποθηκευμένη αναζήτηση",
      "ss.unsave": "Αφαίρεση αποθηκευμένης αναζήτησης",
      "ss.name": "Όνομα",
      "ss.saveBtn": "Αποθήκευση",
      "ss.untitled": "Η αναζήτησή μου",
      "ss.done": "Αποθηκεύτηκε η «{n}». Τη βρίσκεις στην Αναζήτηση σε κάθε συσκευή.",
      "ss.removed": "Αφαιρέθηκε η «{n}».",
      "ss.more": "Περισσότερα για «{n}»",
      "ss.last": "Τελευταία επίσκεψη {d}",
      "ss.new": "Νέα από την τελευταία σου επίσκεψη ({n})",
      "sv.h.dogmazic": "Dogmazic: γαλλική βιβλιοθήκη ελεύθερης μουσικής, κάθε τραγούδι με ελεύθερη άδεια. Συνδέσου με τον δωρεάν λογαριασμό σου στο Dogmazic· ως κωδικό βάλε τον κωδικό Subsonic ή το κλειδί API από τις ρυθμίσεις του λογαριασμού σου στο Dogmazic.",
      "sv.h.openaudio": "open.audio: το δημόσιο pod του Funkwhale. Οι δημόσιες βιβλιοθήκες του δουλεύουν χωρίς σύνδεση· για τη δική σου βιβλιοθήκη εκεί, βάλε ένα token από Settings › Applications (πρόσβαση ανάγνωσης).",
      "m.share": "Κοινοποίηση…", "sh.title": "Κοινοποίηση τραγουδιού", "sh.name": "Αποστολή του ονόματος ως σύνδεσμο",
      "sh.file": "Αποστολή του ίδιου του αρχείου", "sh.fileSub": "Τραγούδι σε αυτή τη συσκευή: στείλε μόνο το όνομά του ή το ίδιο το αρχείο (μόνο αν σου ανήκει να το δώσεις).",
      "sh.big": "Πολύ μεγάλο για αποστολή ως αρχείο (έως 100 MB).", "sh.fileNo": "Αυτή η συσκευή δεν μπορεί να στείλει αυτό το αρχείο. Στείλε καλύτερα το όνομά του.",
      "sh.send": "Αποστολή αρχείου", "sh.ready": "Το αρχείο είναι έτοιμο για αποστολή.", "sh.none": "Η κοινοποίηση δεν είναι διαθέσιμη εδώ.",
      "sh.playAll": "Αναπαραγωγή όλων", "sh.savePl": "Αποθήκευση ως δική μου λίστα",
      "m.credit": "Αντιγραφή αναφοράς", "m.source": "Άνοιγμα στο {s}", "m.saveOff": "Αποθήκευση για χωρίς σύνδεση", "m.delOff": "Αφαίρεση αντιγράφου",
      "m.saveAlbum": "Αποθήκευση άλμπουμ για χωρίς σύνδεση",
      "toast.copied": "Η αναφορά αντιγράφηκε.", "toast.offSaving": "Αποθήκευση: {n} για χωρίς σύνδεση. Συνεχίζει όσο το orOS είναι ανοιχτό, και όταν βγεις από τη Μουσική.", "toast.offQueued": "Περιμένει ήδη να αποθηκευτεί.", "toast.offStop": "Σταμάτησε. Όσα αποθηκεύτηκαν μένουν.", "toast.offSaved": "Αποθηκεύτηκαν για χωρίς σύνδεση: {n}.",
      "toast.offFail": "Δεν αποθηκεύτηκαν {n}: η πηγή δεν επιτρέπει λήψη από τον browser.",
      "toast.offNo": "Η άδεια ή η πηγή δεν επιτρέπει αντίγραφο χωρίς σύνδεση για αυτό το τραγούδι.", "toast.offHave": "Είναι ήδη αποθηκευμένο για χωρίς σύνδεση.",
      "toast.offDel": "Το αντίγραφο αφαιρέθηκε.", "toast.offDels": "Τα αντίγραφα αφαιρέθηκαν.",
      "lib.offline": "Χωρίς σύνδεση", "dl.line": "Αποθήκευση για χωρίς σύνδεση: {d} από {n}", "dl.wait": "Περιμένει σύνδεση…", "dl.stop": "Διακοπή", "off.empty": "Εδώ εμφανίζονται τα τραγούδια από τους ελεύθερους καταλόγους που αποθηκεύεις για χωρίς σύνδεση.", "off.badge": "Αποθηκευμένο για χωρίς σύνδεση",
      "s.open": "Ελεύθερη μουσική online (Jamendo, Internet Archive, Openverse, ccMixter, Kevin MacLeod, Audius, Europeana και άλλοι)",
      "s.openHint": "Μόνο όταν περιηγείσαι ή ψάχνεις. Τα αιτήματα πάνε κατευθείαν σε αυτές τις υπηρεσίες, χωρίς λογαριασμό και χωρίς παρακολούθηση.",
      "s.offInfo": "Αντίγραφα χωρίς σύνδεση: {n} · {s}", "s.offClear": "Διαγραφή όλων των αντιγράφων",
      "s.offClearQ": "Να διαγραφούν όλα τα αντίγραφα χωρίς σύνδεση ({n}); Τα τραγούδια μένουν στις λίστες σου και παίζουν online.",
      "info.source": "Πηγή", "info.licence": "Άδεια", "info.page": "Σελίδα", "info.credit": "Αναφορά",
      "lib.servers": "Servers", "home.servers": "Οι servers σου", "home.newOn": "Νέα στο {n}",
      "sv.connect": "Σύνδεση server", "sv.import": "Εισαγωγή λίστας (M3U, PLS, XSPF)", "sv.feedAdd": "Προσθήκη feed μουσικής (RSS)",
      "sv.type": "Είδος server", "sv.name": "Όνομα (όπως φαίνεται στη Μουσική)", "sv.addr": "Διεύθυνση", "sv.user": "Όνομα χρήστη", "sv.pass": "Κωδικός",
      "sv.tok": "Token πρόσβασης (προαιρετικό)", "sv.dir": "Φάκελος (προαιρετικό)", "sv.go": "Σύνδεση", "sv.busy": "Σύνδεση…",
      "sv.h.subsonic": "Navidrome, Airsonic, Gonic, Ampache και άλλοι servers Subsonic. Ο ίδιος ο κωδικός δεν κρατιέται, μόνο ένα token με salt.",
      "sv.h.jellyfin": "Συνδέεται μία φορά και κρατά μόνο το token πρόσβασης που δίνει ο server.",
      "sv.h.funkwhale": "Τα δημόσια pods δουλεύουν χωρίς σύνδεση. Για τη δική σου βιβλιοθήκη, φτιάξε ένα token στο Funkwhale › Settings › Applications (πρόσβαση ανάγνωσης).",
      "sv.h.webdav": "Για το Nextcloud, αντέγραψε τη διεύθυνση WebDAV από τα Files › Settings και χρησιμοποίησε κωδικό εφαρμογής. Ο server πρέπει να δέχεται αιτήματα από το orOS (CORS).",
      "sv.h.dropbox": "Χρησιμοποιεί τη σύνδεση Dropbox της εφαρμογής Αρχεία: σύνδεσε πρώτα εκεί το Dropbox.",
      "sv.h.all": "Η διεύθυνση και τα στοιχεία σύνδεσης μένουν σε αυτή τη συσκευή, κλειδωμένα, και δεν συγχρονίζονται ποτέ.",
      "sv.ok": "Συνδέθηκε το «{n}».", "sv.kind": "Server", "sv.albums": "Άλμπουμ", "sv.artists": "Καλλιτέχνες", "sv.pls": "Λίστες",
      "sv.all": "Δείξε όλα", "sv.random": "Τυχαία από τον server", "sv.lists": "Αρχεία λιστών",
      "sv.rename": "Μετονομασία", "sv.remove": "Αφαίρεση από αυτή τη συσκευή", "sv.removed": "Αφαιρέθηκε.",
      "sv.removeQ": "Να αφαιρεθεί το «{n}» από αυτή τη συσκευή; Τα στοιχεία σύνδεσης διαγράφονται. Τα τραγούδια του μένουν στις λίστες σου και ξαναπαίζουν όταν το συνδέσεις ξανά.",
      "sv.none": "Δεν υπάρχουν servers ακόμα. Σύνδεσε Navidrome, Jellyfin, Plex, Funkwhale, Nextcloud (WebDAV), έναν φάκελο του Dropbox, έναν media server του σπιτιού σου (DLNA) ή ένα CD ήχου.",
      "sv.feeds": "Feeds μουσικής",
      "sv.h.plex": "Συνδέσου με τον λογαριασμό σου στο Plex στο παράθυρο του Plex που ανοίγει. Μετά η Μουσική κρατά μόνο το token πρόσβασης του server σου, κλειδωμένο σε αυτή τη συσκευή· ο κωδικός σου στο Plex και το token του λογαριασμού σου δεν κρατιούνται ποτέ. Εκτός σπιτιού, το Plex μπορεί να ζητήσει Plex Pass για να παίξει μουσική σε εφαρμογές εκτός από τις δικές του.",
      "px.go": "Σύνδεση με Plex",
      "px.wait": "Συνδέσου στο παράθυρο του Plex…",
      "px.open": "Άνοιγμα της σύνδεσης στο Plex",
      "px.servers": "Αναζήτηση των servers σου στο Plex…",
      "px.pick": "Ποιος server του Plex;",
      "sv.e.nomusic": "Αυτός ο server του Plex δεν έχει βιβλιοθήκη μουσικής.",
      "sv.e.noserver": "Αυτός ο λογαριασμός Plex δεν έχει server που μπορεί να φτάσει η Μουσική μέσω https.",
      "fw.pods": "Δημόσια pods του Funkwhale",
      "fw.podsBusy": "Αναζήτηση δημόσιων pods…",
      "fw.podsNone": "Δεν βρέθηκαν δημόσια pods αυτή τη στιγμή.",
      "fw.podsHint": "Pods από τον κατάλογο FediDB, τα πιο ενεργά πρώτα. Κάποια ζητούν σύνδεση· τότε η Μουσική το λέει.",
      "sv.h.dlna": "Ένας media server του σπιτιού σου (NAS, router, Kodi, κοινή χρήση του Windows Media Player, Plex DLNA…), μέσω του orOS Bridge σε αυτόν τον υπολογιστή: τίποτα δεν περνά από το internet. Τα τραγούδια παίζουν από τη μνήμη, οπότε ένα πολύ μεγάλο θέλει λίγο να ξεκινήσει.",
      "sv.h.cd": "Τα CD ήχου στους οδηγούς αυτού του υπολογιστή, μέσω του orOS Bridge. Οι τίτλοι έρχονται από το MusicBrainz (στέλνεται μόνο το αναγνωριστικό του δίσκου). Μπορείς να παίξεις έναν δίσκο ή να αποθηκεύσεις τα τραγούδια του στη μουσική σου.",
      "cd.name": "CD ήχου",
      "cd.empty": "Χωρίς δίσκο",
      "cd.unknown": "Το MusicBrainz δεν ξέρει αυτόν τον δίσκο: τα τραγούδια κρατούν τους αριθμούς τους.",
      "cd.rip": "Αποθήκευση του CD στη μουσική μου",
      "cd.ripping": "Αποθήκευση {n} από {m}…",
      "cd.saved": "Αποθηκεύτηκαν {n} τραγούδια από το CD.",
      "br.find": "Εύρεση στο δίκτυό μου",
      "br.cd": "Χρήση του οδηγού CD",
      "br.code": "Γράψε τον κωδικό που δείχνει το orOS Bridge σε αυτόν τον υπολογιστή.",
      "br.pair": "Σύζευξη",
      "br.finding": "Αναζήτηση για media servers στο δίκτυό σου…",
      "br.pick": "Διάλεξε server:",
      "br.get": "Λήψη του orOS Bridge",
      "br.e.none": "Το orOS Bridge δεν τρέχει σε αυτόν τον υπολογιστή. Εγκατέστησέ το ή άνοιξέ το και δοκίμασε ξανά.",
      "br.e.old": "Αυτό το orOS Bridge είναι πολύ παλιό γι' αυτό. Ενημέρωσέ το (0.12.0 ή νεότερο).",
      "br.e.pair": "Το orOS Bridge δεν έχει συζευχθεί με αυτόν τον browser. Σύνδεσε ξανά για σύζευξη.",
      "br.e.code": "Λάθος κωδικός. Κοίτα το παράθυρο του Bridge και δοκίμασε ξανά.",
      "br.e.nodlna": "Κανένας media server δεν απάντησε στο δίκτυό σου. Έλεγξε ότι είναι ανοιχτός και ότι η κοινή χρήση DLNA/UPnP είναι ενεργή.",
      "br.e.unreach": "Ο media server δεν απάντησε. Είναι ανοιχτός;",
      "br.e.big": "Αυτό το αρχείο είναι πολύ μεγάλο για να παίξει από τη μνήμη.",
      "cd.e.nodisc": "Δεν υπάρχει CD ήχου στον οδηγό.",
      "cd.e.other": "Στον οδηγό είναι άλλος δίσκος. Βάλε το σωστό CD και δοκίμασε ξανά.",
      "cd.e.read": "Ο οδηγός δεν μπόρεσε να διαβάσει αυτό το σημείο του CD. Καθάρισε τον δίσκο και δοκίμασε ξανά.",
      "sv.e.auth": "Ο server δεν δέχτηκε τη σύνδεση. Έλεγξε το όνομα χρήστη και τον κωδικό (ή το token).",
      "sv.e.net": "Δεν ήρθε απάντηση από {s}. Έλεγξε τη διεύθυνση και ότι ο server δέχεται αιτήματα από το orOS (CORS).",
      "sv.e.http": "Οι browsers μπλοκάρουν εδώ τις διευθύνσεις http://. Χρησιμοποίησε https:// (ένας server σε αυτόν τον υπολογιστή δουλεύει και με http).",
      "sv.e.address": "Αυτή δεν είναι διεύθυνση ιστού.", "sv.e.login": "Συμπλήρωσε το όνομα χρήστη και τον κωδικό.",
      "sv.e.dropbox": "Σύνδεσε πρώτα το Dropbox στην εφαρμογή Αρχεία (Αρχεία › Dropbox) και δοκίμασε ξανά.",
      "sv.e.notfound": "Δεν βρέθηκε τίποτα εκεί. Έλεγξε τη διεύθυνση και τον φάκελο.", "sv.e.format": "Αυτή η διεύθυνση δεν απάντησε σαν server {s}.",
      "sv.e.version": "Αυτός ο server είναι πολύ παλιός για τη Μουσική.", "sv.e.timeout": "Το {s} άργησε πολύ να απαντήσει.",
      "sv.e.seal": "Αυτός ο browser δεν μπορεί να κρατήσει τα στοιχεία σύνδεσης με ασφάλεια (ιδιωτικό παράθυρο;).", "sv.e.perm": "Αυτός ο χρήστης δεν έχει δικαίωμα για αυτό στον server.",
      "sv.e.gone": "Αυτός ο server δεν είναι συνδεδεμένος σε αυτή τη συσκευή.", "sv.openFiles": "Άνοιγμα Αρχείων",
      "missing.sv": "Από server που δεν είναι συνδεδεμένος εδώ",
      "missing.svToast": "Αυτό το τραγούδι είναι σε server που δεν είναι συνδεδεμένος σε αυτή τη συσκευή. Σύνδεσέ τον από το «Η βιβλιοθήκη σου › Servers».",
      "imp.file": "Από αρχείο", "imp.url": "Από διεύθυνση", "imp.urlPh": "Διεύθυνση της λίστας (https://…)", "imp.go": "Εισαγωγή",
      "imp.done": "Δημιουργήθηκε η λίστα «{n}»: {k}.", "imp.miss": "{n} εγγραφές δεν βρέθηκαν και αφέθηκαν έξω.", "imp.none": "Δεν βρέθηκε κανένα τραγούδι αυτής της λίστας.",
      "feed.ph": "Διεύθυνση του feed (https://…)", "feed.add": "Προσθήκη", "feed.none": "Αυτό το feed δεν έχει τραγούδια.", "feed.err": "Αυτή η διεύθυνση δεν είναι feed.",
      "feed.added": "Το feed προστέθηκε.", "feed.kind": "Feed μουσικής", "feed.remove": "Αφαίρεση feed", "feed.removed": "Το feed αφαιρέθηκε.", "feed.site": "Άνοιγμα ιστότοπου",
      "info.server": "Server", "m.page": "Άνοιγμα σελίδας",
      "ly.btn": "Στίχοι", "vz.btn": "Οπτικοποίηση", "ly.wait": "Ψάχνω τους στίχους…", "ly.none": "Δεν βρέθηκαν στίχοι για αυτό το τραγούδι.", "ly.instr": "Αυτό το τραγούδι είναι ορχηστρικό.",
      "ly.err": "Το LRCLIB δεν απάντησε. Δοκίμασε ξανά αργότερα.", "ly.offline": "Είσαι εκτός σύνδεσης, οπότε η Μουσική δεν μπορεί να ψάξει στίχους online.",
      "ly.askT": "Να βρω τους στίχους online;", "ly.ask": "Η Μουσική μπορεί να ζητήσει τους στίχους από το LRCLIB (lrclib.net, δωρεάν και ανοιχτό). Στέλνει μόνο τον τίτλο, τον καλλιτέχνη, το άλμπουμ και τη διάρκεια του τραγουδιού.",
      "ly.yes": "Βρες τους στίχους", "ly.no": "Όχι τώρα", "ly.from": "Στίχοι: {s}", "ly.file": "το αρχείο .lrc δίπλα στο τραγούδι", "ly.tags": "οι ετικέτες του τραγουδιού",
      "ly.plain": "Αυτοί οι στίχοι δεν έχουν χρόνους, οπότε δεν ακολουθούν το τραγούδι.", "ly.retry": "Ψάξε ξανά",
      "snd.btn": "Ήχος", "snd.title": "Ήχος", "snd.eq": "Ισοσταθμιστής", "snd.preset": "Προεπιλογή", "snd.custom": "Δική μου",
      "snd.eqHint": "Ο ισοσταθμιστής δουλεύει στα τραγούδια αυτής της συσκευής, σε όσα αποθήκευσες για χωρίς σύνδεση και σε όσα έρχονται από WebDAV ή Dropbox. Τα τραγούδια που παίζουν από άλλους ιστότοπους παίζουν χωρίς αυτόν.",
      "snd.eqOff": "Αυτό το τραγούδι παίζει από άλλον ιστότοπο, οπότε ο ισοσταθμιστής δεν το αλλάζει.",
      "snd.xf": "Crossfade (σβήσιμο από το ένα στο άλλο)", "snd.xfOff": "Ανενεργό", "snd.xfS": "{n} δευτ.", "snd.gap": "Αναπαραγωγή χωρίς κενά (το επόμενο τραγούδι φορτώνει πριν τελειώσει αυτό)",
      "snd.rg": "Ίδια ένταση σε όλα τα τραγούδια (ReplayGain)", "snd.rgOff": "Ανενεργό", "snd.rgAuto": "Αυτόματα (ένταση άλμπουμ όταν παίζεις άλμπουμ)",
      "snd.rgTrack": "Ένταση τραγουδιού", "snd.rgAlbum": "Ένταση άλμπουμ", "snd.rgHint": "Χρησιμοποιεί τις ετικέτες ReplayGain των αρχείων σου. Τα τραγούδια χωρίς αυτές κρατούν την ένταση που έχουν.",
      "snd.reset": "Επαναφορά", "snd.hz": "{n} Hz", "snd.khz": "{n} kHz",
      "eq.flat": "Επίπεδο", "eq.bass": "Περισσότερα μπάσα", "eq.treble": "Περισσότερα πρίμα", "eq.vocal": "Φωνή", "eq.rock": "Ροκ", "eq.pop": "Ποπ", "eq.jazz": "Τζαζ",
      "eq.classical": "Κλασική", "eq.electronic": "Ηλεκτρονική", "eq.loud": "Loudness", "eq.small": "Μικρά ηχεία", "eq.night": "Αργά το βράδυ (απαλό)",
      "snd.pods": "Παίζει και στα επεισόδια των podcasts, όπου ο ήχος μπορεί να διαβαστεί.", "rate.btn": "Ταχύτητα", "rate.title": "Ταχύτητα αναπαραγωγής", "rate.note": "Ο τόνος μένει ίδιος. Μόνο σε αυτή τη συσκευή.", "sl.btn": "Χρονοδιακόπτης ύπνου", "sl.title": "Χρονοδιακόπτης ύπνου", "sl.min": "{n} λεπτά", "sl.end": "Στο τέλος αυτού του τραγουδιού", "sl.off": "Κλείσε τον χρονοδιακόπτη",
      "sl.left": "Σταματά σε {n}", "sl.leftEnd": "Σταματά μετά από αυτό το τραγούδι", "sl.set": "Η μουσική σταματά σε {n}.", "sl.setEnd": "Η μουσική σταματά μετά από αυτό το τραγούδι.",
      "sl.cleared": "Ο χρονοδιακόπτης ύπνου έκλεισε.", "s.lrclib": "Αναζήτηση στίχων online (LRCLIB)", "s.lrclibHint": "Στέλνει τον τίτλο, τον καλλιτέχνη, το άλμπουμ και τη διάρκεια του τραγουδιού που ανοίγεις τους στίχους του.",
      "home.forYou": "Φτιαγμένα για σένα", "kind.mix": "Μίξη", "mix.daily": "Μίξη της ημέρας", "mix.dailySub": "Τραγούδια που αγαπάς και άλλα, καινούρια κάθε μέρα",
      "mix.repeat": "Σε επανάληψη", "mix.repeatSub": "Ό,τι παίζεις περισσότερο αυτόν τον μήνα", "mix.rewind": "Πίσω στα παλιά", "mix.rewindSub": "Παλιά αγαπημένα που έχεις καιρό να ακούσεις",
      "mix.radio": "Ραδιόφωνο τραγουδιού", "mix.radioOf": "Ραδιόφωνο: {s}", "mix.radioSub": "Τραγούδια σαν αυτό, από τη μουσική σου", "mix.empty": "Τίποτα ακόμα. Οι μίξεις φτιάχνονται από ό,τι παίζεις σε αυτή τη συσκευή.",
      "mix.save": "Αποθήκευση ως λίστα", "toast.mixSaved": "Αποθηκεύτηκε ως λίστα «{n}».", "m.radio": "Ραδιόφωνο τραγουδιού", "m.montage": "Χρήση στο Montage", "m.lyricsync": "Συγχρονισμός στίχων", "m.shelf": "Προσθήκη στο Media Shelf",
      "m.cover": "Βρες εξώφυλλο online", "toast.montage": "Το τραγούδι είναι στα Αρχεία › Music › Free music και η αναφορά του αντιγράφηκε: επικόλλησέ τη στους τίτλους του βίντεό σου.",
      "toast.montageFail": "Δεν ήταν δυνατό να έρθει το τραγούδι.", "recap.title": "Η χρονιά μου στη μουσική", "recap.titleY": "Το {y} στη μουσική", "recap.sub": "Φτιαγμένο σε αυτή τη συσκευή από ό,τι έπαιξες εδώ.",
      "recap.minutes": "λεπτά μουσικής", "recap.plays": "αναπαραγωγές", "recap.songs": "διαφορετικά τραγούδια", "recap.topSongs": "Κορυφαία τραγούδια", "recap.topArtists": "Κορυφαίοι καλλιτέχνες",
      "recap.month": "Μήνας με την περισσότερη μουσική: {m}", "recap.months": "Μήνα με τον μήνα", "recap.save": "Αποθήκευση των κορυφαίων ως λίστα", "recap.plName": "Τα κορυφαία μου {y}", "recap.none": "Δεν υπάρχουν ακόμα αναπαραγωγές για αυτή τη χρονιά.",
      "imp.spotify": "Εισαγωγή από το Spotify", "sp.title": "Εισαγωγή από το Spotify",
      "sp.how": "Στο Spotify, ζήτησε αντίγραφο των δεδομένων σου (Λογαριασμός › Ρυθμίσεις απορρήτου › Λήψη των δεδομένων σου). Το Spotify σού στέλνει με e-mail ένα αρχείο ZIP: διάλεξέ το εδώ, ή τα αρχεία Playlist και YourLibrary .json που έχει μέσα. Δουλεύει και ένα CSV από το Exportify ή το TuneMyMusic.",
      "sp.hint": "Κάθε λίστα του Spotify γίνεται λίστα εδώ με τα τραγούδια που μπορεί να παίξει η Μουσική: τραγούδια αυτής της συσκευής, των servers σου ή όσα υπάρχουν ήδη στη μουσική σου. Τα αγαπημένα σου γίνονται αγαπημένα. Δεν στέλνεται τίποτα πουθενά.",
      "sp.pick": "Διάλεξε αρχεία", "sp.busy": "Διαβάζω…", "sp.none": "Δεν υπάρχουν λίστες ή αγαπημένα σε αυτά τα αρχεία.", "sp.done": "Λίστες που φτιάχτηκαν: {p}. Τραγούδια που βρέθηκαν στη μουσική σου: {m} από {n}.",
      "sp.likes": "Αγαπημένα που προστέθηκαν: {n}.", "sp.missing": "Δεν βρέθηκαν ({n})", "sp.copy": "Αντιγραφή της λίστας", "sp.liked": "Αγαπημένα (Spotify)",
      "sp.online": "Ψάξε τα τραγούδια που λείπουν στο Jamendo και στους servers σου", "sp.onlineHint": "Στέλνει τον τίτλο και τον καλλιτέχνη κάθε τραγουδιού στο Jamendo και στους δικούς σου servers. Προστίθενται μόνο όσα ταιριάζουν ακριβώς.",
      "sp.looking": "Ψάχνω… {d} από {n}", "sp.found": "Τραγούδια που βρέθηκαν ακόμα και προστέθηκαν: {n}.", "sp.zipErr": "Δεν άνοιξε αυτό το αρχείο ZIP.",
      "cv.find": "Βρες τα εξώφυλλα που λείπουν online", "cv.hint": "Ζητά από το MusicBrainz και το Cover Art Archive τα εξώφυλλα των άλμπουμ σου που δεν έχουν. Στέλνονται μόνο ονόματα άλμπουμ και καλλιτεχνών.",
      "cv.busy": "Ψάχνω εξώφυλλα… {d} από {n}", "cv.done": "Εξώφυλλα που βρέθηκαν: {n}.", "cv.none": "Δεν βρέθηκαν εξώφυλλα.", "cv.all": "Όλα τα άλμπουμ έχουν εξώφυλλο.", "cv.one": "Βρέθηκε εξώφυλλο.", "cv.notOne": "Δεν βρέθηκε εξώφυλλο για αυτό το άλμπουμ.",
      "s.mb": "Σελίδες καλλιτεχνών online (MusicBrainz, Wikipedia)", "s.mbHint": "Μια σελίδα για κάθε καλλιτέχνη του κόσμου: βιογραφία, μέλη, σύνδεσμοι και όλη η δισκογραφία. Στέλνει τις λέξεις που ψάχνεις, τα αναγνωριστικά MusicBrainz και Wikidata του καλλιτέχνη και τον τίτλο της Wikipedia· τίποτα για τη μουσική σου. Τα τραγούδια παίζουν μόνο όπου είναι ελεύθερα.",
      "mb.title": "Καλλιτέχνες από όλο τον κόσμο", "mb.offNote": "Βρες κάθε καλλιτέχνη του κόσμου με βιογραφία, μέλη και όλη τη δισκογραφία (MusicBrainz, Wikipedia).", "mb.turnOn": "Ενεργοποίηση",
      "mb.yours": "Καλλιτέχνες που ακολουθείς", "mb.follow": "Ακολούθησε", "mb.following": "Ακολουθείς", "mb.followed": "Ακολουθείς: {n}.", "mb.unfollowed": "Δεν ακολουθείς πια: {n}.",
      "mb.followingKind": "Καλλιτέχνης που ακολουθείς", "mb.onDevice": "Σε αυτή τη συσκευή", "mb.page": "Σελίδα καλλιτέχνη",
      "mb.more": "Περισσότερα", "mb.less": "Λιγότερα", "mb.fromWiki": "Από τη Wikipedia (CC BY-SA 4.0)", "mb.free": "Παίζουν ελεύθερα εδώ", "mb.freeAlbums": "Ελεύθερα άλμπουμ και συναυλίες live",
      "mb.noneFree": "Δεν βρέθηκαν ελεύθερες ηχογραφήσεις: {n}. Η μουσική ακούγεται ολόκληρη στους παρακάτω συνδέσμους.", "mb.noneFreeOff": "Άνοιξε την Ελεύθερη μουσική στις ρυθμίσεις για να ψάξεις ελεύθερες ηχογραφήσεις: {n}.",
      "mb.listenFull": "Άκου ολόκληρα", "mb.members": "Μέλη", "mb.groups": "Μέλος των", "mb.disc": "Δισκογραφία",
      "mb.sh.album": "Άλμπουμ", "mb.sh.single": "Singles και EP", "mb.sh.live": "Live", "mb.sh.comp": "Συλλογές", "mb.sh.other": "Άλλα",
      "mb.notFree": "Δεν παίζει ελεύθερα εδώ", "mb.notFreeLong": "Αυτό το τραγούδι δεν είναι ελεύθερο στο orOS. Άκουσέ το ολόκληρο εδώ:",
      "mb.nFree": "{n} ελεύθερα εδώ", "mb.albumNone": "Κανένα από αυτά τα τραγούδια δεν παίζει ελεύθερα εδώ. Το κουμπί ⋯ έχει συνδέσμους για να ακούσεις το άλμπουμ ολόκληρο.",
      "mb.l.home": "Επίσημο site", "mb.l.listen": "Άκου στο {s}", "mb.l.buy": "Αγόρασε στο {s}", "mb.l.info": "{s}", "mb.l.mb": "Άνοιγμα στο MusicBrainz", "mb.l.wiki": "Διάβασε στη Wikipedia",
      "mb.ty.person": "Πρόσωπο", "mb.ty.group": "Συγκρότημα", "mb.ty.orchestra": "Ορχήστρα", "mb.ty.choir": "Χορωδία", "mb.ty.character": "Χαρακτήρας",
      "mb.newFollow": "Νέα από καλλιτέχνες που ακολουθείς", "mb.top": "Κορυφαίοι καλλιτέχνες της εβδομάδας", "mb.topSub": "Ό,τι ακούει περισσότερο ο κόσμος αυτή την εβδομάδα (ListenBrainz). Οι σελίδες τους δείχνουν τι παίζει ελεύθερα εδώ.",
      "mb.fresh": "Νέες κυκλοφορίες", "mb.similar": "Οι θαυμαστές ακούν και", "mb.stations": "Ραδιοφωνικοί σταθμοί: {g}", "mb.radio": "Ραδιόφωνο καλλιτέχνη", "mb.radioOf": "Ραδιόφωνο: {n}",
      "mb.radioBusy": "Φτιάχνω το ραδιόφωνο από ελεύθερα τραγούδια…", "mb.radioNone": "Δεν βρέθηκαν ελεύθερα τραγούδια: {n} ή παρόμοιοι καλλιτέχνες.",
      "lb.btn": "Λογαριασμός ListenBrainz…", "lb.btnAs": "ListenBrainz: {u}", "lb.intro": "Σύνδεσε τον δικό σου δωρεάν λογαριασμό ListenBrainz (MetaBrainz Foundation) για να στέλνεις ό,τι ακούς εδώ και να βλέπεις τις λίστες που φτιάχνει για σένα το ListenBrainz. Επικόλλησε το user token σου από το listenbrainz.org › Settings. Μένει κλειδωμένο σε αυτή τη συσκευή και πηγαίνει μόνο στο ListenBrainz.",
      "lb.token": "Token χρήστη (User token)", "lb.get": "Πάρε το token σου στο listenbrainz.org", "lb.connect": "Σύνδεση", "lb.checking": "Έλεγχος…", "lb.connected": "Συνδέθηκες στο ListenBrainz ως {u}.",
      "lb.errFormat": "Αυτό δεν είναι user token του ListenBrainz (μοιάζει με 8-4-4-4-12 γράμματα και ψηφία).", "lb.errToken": "Το ListenBrainz δεν δέχτηκε αυτό το token.",
      "lb.as": "Συνδεδεμένος ως {u}.", "lb.send": "Στέλνε ό,τι ακούω", "lb.sendHint": "Ένα τραγούδι μετρά μετά τη μέση του ή τα τέσσερα λεπτά. Στέλνονται: τίτλος, καλλιτέχνης, άλμπουμ, διάρκεια και από πού έπαιξε. Όσα ακούς χωρίς σύνδεση στέλνονται αργότερα.",
      "lb.queued": "Περιμένουν να σταλούν: {n}.", "lb.profile": "Άνοιξε τη σελίδα μου στο ListenBrainz", "lb.disconnect": "Αποσύνδεση αυτής της συσκευής", "lb.gone": "Το ListenBrainz αποσυνδέθηκε σε αυτή τη συσκευή.",
      "lb.home": "Από το ListenBrainz σου", "lb.none": "Δεν υπάρχουν ακόμα λίστες στο ListenBrainz.", "lb.noneHere": "Κανένα από αυτά τα τραγούδια δεν είναι σε αυτή τη συσκευή ή στους servers σου. Με ένα πάτημα βλέπεις πού ακούγονται ολόκληρα.",
      "lb.save": "Αποθήκευση όσων παίζουν εδώ ως λίστα", "lb.open": "Άνοιγμα στο ListenBrainz",
      "mb.credit": "Στοιχεία καλλιτέχνη: MusicBrainz (CC0), Wikidata (CC0), Wikipedia (CC BY-SA 4.0)· παρόμοιοι καλλιτέχνες: ListenBrainz. Εξώφυλλα: Cover Art Archive.", "mb.creditAlbum": "Λίστα τραγουδιών: MusicBrainz (CC0). Εξώφυλλο: Cover Art Archive.",
      "time.min": "{m} λεπ.", "time.h": "{h} ώρ. {m} λεπ.",
      "month.1": "Ιανουάριος", "month.2": "Φεβρουάριος", "month.3": "Μάρτιος", "month.4": "Απρίλιος", "month.5": "Μάιος", "month.6": "Ιούνιος",
      "month.7": "Ιούλιος", "month.8": "Αύγουστος", "month.9": "Σεπτέμβριος", "month.10": "Οκτώβριος", "month.11": "Νοέμβριος", "month.12": "Δεκέμβριος"
    }
  };
  if (window.orosI18n) window.orosI18n.table(STRINGS, "music", LANG);
  function loc() { return window.orosI18n ? window.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB"); }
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
  function nSongs(n) { return n === 1 ? t("n.song") : t("n.songs", { n: n }); }
  function nAlbums(n) { return n === 1 ? t("n.album") : t("n.albums", { n: n }); }
  function fmtSize(b) {
    if (!b) return "0 MB";
    if (b < 1e6) return Math.max(1, Math.round(b / 1e3)) + " KB";
    if (b < 1e9) return (b / 1e6).toFixed(1) + " MB";
    return (b / 1e9).toFixed(1) + " GB";
  }
  function totalTime(list) {
    var s = 0;
    list.forEach(function (r) { s += r.d || 0; });
    if (!s) return "";
    var m = Math.max(1, Math.round(s / 60));
    return m < 60 ? t("time.min", { m: m }) : t("time.h", { h: Math.floor(m / 60), m: m % 60 });
  }
  var I = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
    lib: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v16M9 4v16M14 4l6 16"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.6-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4" height="15" rx="1"/><rect x="14" y="4.5" width="4" height="15" rx="1"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 5.5v13a1 1 0 0 0 1.6.8l8.4-6.5a1 1 0 0 0 0-1.6L6.6 4.7A1 1 0 0 0 5 5.5z"/><rect x="16" y="5" width="3" height="14" rx="1"/></svg>',
    prev: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19 5.5v13a1 1 0 0 1-1.6.8L9 12.8a1 1 0 0 1 0-1.6l8.4-6.5A1 1 0 0 1 19 5.5z"/><rect x="5" y="5" width="3" height="14" rx="1"/></svg>',
    shuffle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>',
    repeat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 1l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
    repeat1: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 1l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/><path d="M11 10h1v5"/></svg>',
    heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21.2l8.8-8.8a5.5 5.5 0 0 0 0-7.8z"/></svg>',
    heartOn: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21.2l8.8-8.8a5.5 5.5 0 0 0 0-7.8z"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    queue: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h13M3 12h13M3 18h8"/><path d="M17 15v6l4-3z"/></svg>',
    note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
    vol: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
    globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
    dl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
    server: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>',
    rss: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1.5"/></svg>',
    chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 20V12M10 20V6M15 20v-9M20 20V4"/></svg>',
    lyrics: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h10M4 10h10M4 14h6"/><path d="M18 18V6l3-1"/><circle cx="16" cy="18" r="2"/></svg>',
    eq: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 4v16M12 4v16M18 4v16"/><path d="M4 14h4M10 8h4M16 16h4"/></svg>',
    vzp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 20v-6M9 20V8M14 20v-9M19 20V4"/></svg>',
    viz: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/><circle cx="12" cy="12" r="3.5"/></svg>',
    expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg>',
    speed: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 17a8.5 8.5 0 1 1 15 0"/><path d="M12 13.5l4-4"/><circle cx="12" cy="13.5" r="1.2"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>',
    grip: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>'
  };

  // Device-local view prefs (R10): never synced.
  var prefs = (function () {
    var p = { tab: "home", lib: "pl", sort: "title", legacy: "auto", open: true, osrc: "all", ly: "", mb: false, emb: false, yt: 0, sp: false, dz: false, mc: false, viz: { on: false, st: "glow" }, fl: {}, soff: [] };
    try {
      var o = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
      if (o && typeof o === "object") {
        // MU-HOME: every start opens on Home, like Spotify. The last tab is
        // no longer restored: reopening on Search hid the whole Home
        // (recommendations, most played, genres) behind the genre grid.
        if (["pl", "songs", "albums", "artists", "genres", "folders", "offline", "servers"].indexOf(o.lib) >= 0) p.lib = o.lib;
        if (["title", "artist", "album", "added"].indexOf(o.sort) >= 0) p.sort = o.sort;
        if (["auto", "el", "latin"].indexOf(o.legacy) >= 0) p.legacy = o.legacy;
        if (o.open === false) p.open = false;
        // MU-FW: every open source counts (the list missed the wave 2b sources, so their choice was lost on reload).
        var SO = window.OrosMusicOpen ? window.OrosMusicOpen.SOURCE_ORDER : ["jm", "ia", "ov", "cc", "au", "eu"];
        if (o.osrc === "all" || SO.indexOf(o.osrc) >= 0) p.osrc = o.osrc;
        // MU-SRC: open sources turned off on this device (all on by default).
        if (Array.isArray(o.soff)) p.soff = o.soff.filter(function (x) { return SO.indexOf(x) >= 0; });
        if (o.ly === "on" || o.ly === "off") p.ly = o.ly;
        if (o.mb === true) p.mb = true;
        // MU-EMB: Bandcamp / SoundCloud players (off until the person turns them on).
        if (o.emb === true) p.emb = true;
        // MU-YT1 / MU-SP1: YouTube (0 off, 1 private, 2 with the person's
        // own sign-in in this browser) and Spotify, off by default.
        if (o.yt === 1 || o.yt === 2) p.yt = o.yt;
        if (o.sp === true) p.sp = true;
        // MU-DZ / MU-MC: Deezer and Mixcloud, off by default.
        if (o.dz === true) p.dz = true;
        if (o.mc === true) p.mc = true;
        // MU-FIND1: the search filters (open.js normFilter).
        if (o.fl && typeof o.fl === "object" && window.OrosMusicOpen) p.fl = window.OrosMusicOpen.normFilter(o.fl);
        // MU-VIZ: the light show of the full player (on, style).
        if (o.viz && typeof o.viz === "object") {
          p.viz.on = o.viz.on === true;
          if (["glow", "rings", "bars", "wave"].indexOf(o.viz.st) >= 0) p.viz.st = o.viz.st;
        }
      }
    } catch (e) {}
    return p;
  })();
  function savePrefs() { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) {} }

  // ---------- 2. Host ----------
  var H = null, unsub = null;
  function shellWin() { try { return window.parent && window.parent !== window ? window.parent : null; } catch (e) { return null; } }
  function attach() {
    var w = shellWin() || window;
    var h = null;
    try { h = w.__orosMusicHost; } catch (e) { h = null; }
    if (h && h.api) return Promise.resolve(h.api);
    // Not loaded by the shell (older shell or standalone): load the
    // three files into the shell window, in order.
    var base = w === window ? "" : "music/";
    var ver = (document.querySelector('script[src*="music.js"]') || {}).src || "";
    var q = (ver.match(/\?v=[^"&]+/) || [""])[0];
    return [["core.js", "OrosMusicCore"], ["store.js", "OrosMusicStore"], ["host.js", "__orosMusicHost"]].reduce(function (p, f) {
      return p.then(function () {
        if (w[f[1]]) return null;
        return new Promise(function (resolve) {
          var s = w.document.createElement("script");
          s.src = base + f[0] + q;
          s.onload = s.onerror = function () { resolve(); };
          w.document.head.appendChild(s);
        });
      });
    }, Promise.resolve()).then(function () { var hh = w.__orosMusicHost; return hh && hh.api ? hh.api : null; });
  }
  function D() { return H ? H.data() : C.emptyData(); }
  function mutate(fn) { return H ? H.mutate(fn) : false; }

  // ---------- 3. Library index + covers ----------
  var tracks = [], byPath = {}, resolve = function () { return null; };
  var cache = { albums: null, artists: null, genres: null };
  var scanState = { busy: false, d: 0, n: 0 };
  function setTracks(list) {
    // A song with no picture of its own shows its album's cover.
    var albumArt = {};
    list.forEach(function (r) { var ak = C.albumKey(r); if (ak && r.art && !albumArt[ak]) albumArt[ak] = r.art; });
    tracks = list.map(function (r) {
      var ak = !r.art && C.albumKey(r);
      return ak && albumArt[ak] ? Object.assign({}, r, { art: albumArt[ak] }) : r;
    });
    byPath = {};
    tracks.forEach(function (r) { byPath[r.p] = r; });
    resolve = C.resolver(tracks);
    cache = { albums: null, artists: null, genres: null };
  }
  function albumsAll() { return cache.albums || (cache.albums = C.albums(tracks, LANG)); }
  function artistsAll() { return cache.artists || (cache.artists = C.artists(tracks, LANG)); }
  function genresAll() { return cache.genres || (cache.genres = C.genres(tracks, LANG)); }
  function loadIndex() { return ST.all().then(setTracks, function () { setTracks([]); }); }
  function rescan(force) {
    if (!LIB.fs()) { showToast(t("toast.noFs")); return Promise.resolve(); }
    scanState = { busy: true, d: 0, n: 0 };
    paintScan();
    return LIB.scan({ legacy: prefs.legacy, force: !!force, onProgress: function (d, n) { scanState.d = d; scanState.n = n; paintScan(); } })
      .then(function (r) {
        setTracks(r.tracks);
        relinkQueue();
        scanState.busy = false;
        renderKeepScroll();
        if (force) showToast(t("scan.done"));
      }, function (e) { scanState.busy = false; paintScan(); showToast(t("toast.err", { c: (e && e.message) || "scan" })); });
  }
  // ---------- 3b. Open catalogues (open.js, wave 2) ----------
  var O = window.OrosMusicOpen || null;
  function openOn() { return !!(O && prefs.open); }
  // What plays for a row: the local file, else a song of an open
  // catalogue (it carries its own address), else nothing.
  function playable(x) {
    if (!x) return null;
    if (x.p) return x;
    var r = resolve(x);
    if (r) return r;
    if (C.isServer(x)) return svOn(x.sh) ? svShow(x) : null;
    return C.isRemote(x) ? x : null;
  }
  // What a list shows: a playable song, or a Bandcamp / SoundCloud
  // entry (MU-EMB), which plays in the service's own player instead.
  function shown(x) {
    var r = playable(x);
    if (r) return r;
    if (!C.isEmbed(x)) return null;
    // YouTube is a Google service: with it off, not even its cover loads (YT-1).
    if (x.art && C.embedKind(x) === "yt" && !emOn("yt")) { var c = Object.assign({}, x); delete c.art; return c; }
    return x;
  }
  // A song of the open catalogues (not a link, not a server).
  function isOpen(r) { return !!(r && r.s && O && O.SOURCES[r.s]); }
  function srcName(s) { return O && O.SOURCES[s] ? O.SOURCES[s].name : ""; }
  // Offline copies on this device: key -> { k, sz, at, ref }.
  var offKeys = {};
  function loadOff() {
    if (!ST || typeof ST.offList !== "function") return Promise.resolve();
    return ST.offList().then(function (l) { offKeys = {}; l.forEach(function (x) { if (x && x.k) offKeys[x.k] = x; }); });
  }
  // Answers of the open catalogues, kept while the app is open so a
  // re-render shows them at once: key -> { list, page, more, busy, err, extra }.
  // auto = keep asking for the next page by itself until this many
  // items are in (an artist page shows the whole discography); past it
  // "Show more" asks for the rest.
  var feeds = {}, feedN = 0;
  function feed(key, fetcher, auto) {
    var f = feeds[key];
    if (!f) {
      f = feeds[key] = { list: [], page: 0, more: true, busy: false, err: "", extra: null, fetcher: fetcher, n: ++feedN, auto: auto || 0 };
      var ks = Object.keys(feeds);
      if (ks.length > 60) ks.sort(function (a, b) { return feeds[a].n - feeds[b].n; }).slice(0, ks.length - 60).forEach(function (k) { if (!feeds[k].busy) delete feeds[k]; });
      feedMore(key);
    }
    return f;
  }
  function feedMore(key) {
    var f = feeds[key];
    if (!f || f.busy || !f.more) return;
    f.busy = true; f.err = "";
    var page = f.page + 1;
    f.fetcher(page).then(function (r) {
      f.busy = false; f.page = page;
      var seen = {}, got = (r && r.list) || [];
      f.list.forEach(function (x) { seen[x.k || x.id] = 1; });
      got.forEach(function (x) { var id = x.k || x.id; if (!seen[id]) { seen[id] = 1; f.list.push(x); } });
      f.more = !!(r && r.more) && got.length > 0;
      if (r && r.extra) f.extra = r.extra;
      renderKeepScroll();
      if (f.more && f.auto && f.list.length < f.auto && feeds[key] === f) feedMore(key);
      playPending();
    }, function (e) {
      f.busy = false; f.err = (e && e.code) || "net";
      renderKeepScroll();
      playPending();
    });
  }
  // o.f = search filters (MU-FIND1): what a source sends back is checked again here.
  function keepT(o, l) { return o.f ? l.filter(function (r) { return O.trackPasses(r, o.f); }) : l; }
  function fIa(o) { return function (page) { return O.iaSearch(Object.assign({}, o, { page: page })).then(function (r) { return { list: o.f ? r.albums.filter(function (a) { return O.albumPasses(a, o.f); }) : r.albums, more: r.more }; }); }; }
  function fOv(o) { return function (page) { return O.ovSearch(Object.assign({}, o, { page: page })).then(function (r) { return { list: keepT(o, r.tracks), more: r.more }; }); }; }
  function fAu(o) { return function (page) { return O.auSearch(Object.assign({}, o, { page: page })).then(function (r) { return { list: keepT(o, r.tracks), more: r.more }; }); }; }
  // MU-FW: Funkwhale (open.audio, licensed songs only).
  function fFw(o) { return function (page) { return O.fwSearch(Object.assign({}, o, { page: page })).then(function (r) { return { list: keepT(o, r.tracks), more: r.more }; }); }; }
  function fEu(o) { return function (page) { return O.euSearch(Object.assign({}, o, { page: page, key: euKey })).then(function (r) { return { list: keepT(o, r.tracks), more: r.more }; }); }; }
  // MU-SRC2: Kevin MacLeod (searched on the device) and DPLA (the person's key).
  function fKm(o) { return function (page) { return O.kmSearch(Object.assign({}, o, { page: page })).then(function (r) { return { list: keepT(o, r.tracks), more: r.more }; }); }; }
  function fDp(o) { return function (page) { return O.dpSearch(Object.assign({}, o, { page: page, key: dpKey })).then(function (r) { return { list: keepT(o, r.tracks), more: r.more }; }); }; }
  // Internet Archive collections shown as their own sources (fm, mo, jb).
  function isIaSrc(sk) { return O.IA_SOURCES.indexOf(sk) >= 0; }
  function fSrc(sk, o) {
    o = o || {};
    if (isIaSrc(sk)) return fIa(sk === "ia" ? o : Object.assign({}, o, { scope: sk }));
    return sk === "jm" ? fJm(o) : sk === "ov" ? fOv(o) : sk === "cc" ? fCc(o) : sk === "au" ? fAu(o) : sk === "eu" ? fEu(o) : sk === "km" ? fKm(o) : sk === "fw" ? fFw(o) : fDp(o);
  }
  // MU-SRC: which open sources this device asks (Settings › Sources).
  function srcOn(sk) { return prefs.soff.indexOf(sk) < 0; }
  // The person's own Europeana, DPLA and YouTube keys, from the sealed
  // store; OWNKEY-1: read again when a sync round may have brought one
  // entered on another device (or removed there).
  var euKey = null, dpKey = null, ytKey = null, keysOff = null;
  function loadEuKey() {
    var L = window.OrosMusicLB;
    if (!L || typeof L.secret !== "function") return;
    L.secret("europeana").then(function (k) { var was = euKey; euKey = O && O.euKeyOk(k || "") ? k : null; if (euKey !== was) renderKeepScroll(); });
    L.secret("dpla").then(function (k) { var was = dpKey; dpKey = O && O.dpKeyOk(k || "") ? k : null; if (dpKey !== was) renderKeepScroll(); });
    L.secret("youtube").then(function (k) { ytKey = C.ytKeyOk(k || "") ? k.trim() : null; });
    if (!keysOff && typeof L.onSecrets === "function") {
      keysOff = L.onSecrets(loadEuKey);
      window.addEventListener("pagehide", function () { if (keysOff) keysOff(); keysOff = null; });
    }
  }
  // Key sources: their key, check, sealed name, where to get one.
  var KEYS = {
    eu: { get: function () { return euKey; }, set: function (v) { euKey = v; }, ok: function (v) { return O.euKeyOk(v); }, name: "europeana",
      url: "https://pro.europeana.eu/page/get-api", max: 40 },
    dp: { get: function () { return dpKey; }, set: function (v) { dpKey = v; }, ok: function (v) { return O.dpKeyOk(v); }, name: "dpla",
      url: "https://pro.dp.la/developers/api-codex", max: 32 },
    // MU-YT2: the person's own YouTube Data API key (Google Cloud), optional.
    yt: { get: function () { return ytKey; }, set: function (v) { ytKey = v; Object.keys(feeds).forEach(function (k) { if (k.indexOf("ysq|") === 0) delete feeds[k]; }); }, ok: function (v) { return C.ytKeyOk(v); }, name: "youtube",
      url: "https://developers.google.com/youtube/v3/getting-started", max: 39 }
  };
  function fCc(o) { return function (page) { return O.ccSearch(Object.assign({}, o, { page: page })).then(function (r) { return { list: keepT(o, r.tracks), more: r.more }; }); }; }
  // Jamendo songs asked in more than one way (a mood, MU-MOOD2): page 1
  // goes down the list until one way answers with songs, later pages
  // keep that way.
  function fJmTry(qs) {
    var at = 0;
    return function (page) {
      var go = function (i) {
        return O.jmTracks(Object.assign({}, qs[i], { page: page })).then(function (r) {
          if (page === 1 && !r.tracks.length && i + 1 < qs.length) return go(i + 1);
          at = i;
          return { list: r.tracks, more: r.more };
        });
      };
      return go(page === 1 ? 0 : at);
    };
  }
  function fJm(o) {
    return function (page) {
      var q = Object.assign({}, o, { page: page });
      if (o.albums) return O.jmAlbums(q).then(function (r) { return { list: r.albums, more: r.more }; });
      if (o.radios) return O.jmRadios().then(function (r) { return { list: r.radios, more: false }; });
      if (o.f) return O.jmFiltered(q).then(function (r) { return { list: keepT(o, r.tracks), more: r.more }; });
      return O.jmTracks(q).then(function (r) { return { list: r.tracks, more: r.more }; });
    };
  }
  // An album page of Internet Archive (ia) or Jamendo (jm).
  function albumOf(sk, id) { return sk === "jm" ? O.jmAlbum(id) : O.iaAlbum(id); }
  function fAlbum(sk, id) { return function () { return albumOf(sk, id).then(function (r) { return { list: r.tracks, more: false, extra: r.album }; }); }; }
  function errText(code, s) {
    return code === "key" ? t(s === srcName("dp") ? "dp.badKey" : "eu.badKey") : code === "busy" ? t("o.busy", { s: s }) : code === "offline" ? t("o.offline") : code === "closed" ? t("o.closed") : t("o.err", { s: s });
  }
  // Loading / error / "show more" under a list of an open catalogue.
  function feedStatus(box, key, s, noMore) {
    var f = feeds[key];
    if (!f) return;
    if (f.busy) { box.appendChild(el("p", "dim small o-note", t("o.loading"))); return; }
    if (f.err) {
      var p = el("div", "o-note o-err");
      p.appendChild(el("span", "dim small", key.indexOf("sv|") === 0 ? svErr(f.err, s) : errText(f.err, s)));
      if (f.err !== "closed") p.appendChild(button(t("o.retry"), "pill small-pill", function () { f.more = true; feedMore(key); renderKeepScroll(); }));
      box.appendChild(p);
      return;
    }
    if (!f.list.length) { box.appendChild(el("p", "dim small o-note", t("o.none"))); return; }
    if (f.more && !noMore) box.appendChild(el("div", "o-note")).appendChild(button(t("o.more"), "pill small-pill", function () { feedMore(key); renderKeepScroll(); }));
  }
  function oAlbumCard(a) {
    var sk = a.s === "jm" ? "jm" : "ia";
    return card(cover(a.art, a.n, ""), a.n, a.a || srcName(sk), function () { openView({ kind: sk, id: a.id, n: a.n }); },
      function () {
        albumOf(sk, a.id).then(function (r) { playRows(r.tracks, -1, { kind: sk, id: a.id, n: r.album.n }, false); },
          function (e) { showToast(errText(e && e.code, srcName(sk))); });
      });
  }
  // A Jamendo radio: its stream address is asked for on play.
  function radioCard(x) {
    var go = function () {
      O.jmRadio(x).then(function (it) { playRows([it], 0, { kind: "jmradio", id: x.id, n: it.t }, false); },
        function (e) { showToast(errText(e && e.code, srcName("jm"))); });
    };
    return card(cover(x.art, x.n, ""), x.n, "Jamendo Radio", go, go);
  }
  // The album page of a song from an open catalogue, if it has one.
  function oAlbumView(r) {
    if (!r || !O) return null;
    if (r.s === "ia") { var ia = O.iaIdFromPage(r.pg); return ia ? { kind: "ia", id: ia, n: r.al } : null; }
    if (r.s === "jm" && r.ai) return { kind: "jm", id: r.ai, n: r.al };
    return null;
  }
  function oArtistId(r) {
    if (!r || !r.s) return "";
    if (r.s === "cc") { var u = O.ccUserFromPage(r.pg); return u ? "cc|" + u : ""; }
    if (r.s === "jm") return r.ri ? "jm|" + r.ri : "";
    return r.a ? r.s + "|" + r.a : "";
  }
  function freeSection(m) {
    if (!openOn()) return;
    var s1 = section(m, t("home.free"));
    s1.appendChild(el("p", "dim small sec-note", t("home.freeSub")));
    var row = el("div", "cards");
    if (srcOn("ia")) {
      row.appendChild(card(cover("", "lma", "", I.globe), t("lma.title"), "Live Music Archive", function () { openView({ kind: "lma" }); }));
      row.appendChild(card(cover("", "labels", "", I.globe), t("lab.title"), "Internet Archive", function () { openView({ kind: "labels" }); }));
    }
    O.BROWSE.forEach(function (b) {
      if (!srcOn(b.src)) return;
      var name = O.browseName(b.id, LANG);
      row.appendChild(card(cover("", b.id, "", I.globe), name, srcName(b.src), function () { openView({ kind: "browse", id: b.id }); }));
    });
    s1.appendChild(row);
    var s2 = section(m, t("home.genres"));
    var chips = el("div", "chips wrap");
    O.OPEN_GENRES.forEach(function (g) { chips.appendChild(button(O.genreName(g[0], LANG), "chip", function () { openView({ kind: "ogenre", id: g[0] }); })); });
    s2.appendChild(chips);
    var s3 = section(m, t("home.moods"));
    var mc = el("div", "chips wrap");
    O.MOODS.forEach(function (g) { mc.appendChild(button(O.moodName(g[0], LANG), "chip", function () { openView({ kind: "omood", id: g[0] }); })); });
    s3.appendChild(mc);
  }
  function copyText(text, ok) {
    var legacy = function () {
      var ta = el("textarea");
      ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
      (document.querySelector("dialog[open]") || document.body).appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); ok(); } catch (e) {}
      ta.remove();
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(ok, legacy); return; }
    } catch (e) {}
    legacy();
  }
  // ---------- Share one song (BR-SHARE-TRACK) ----------
  // Through the shell's "Send to someone" (kind "track", share/kinds.js
  // normalizes it again). An open-source song or a public link goes with
  // its stream, cover, licence and credit; a song from the person's
  // server or device only with its name (never the server, a login or a
  // path). A song on this device asks every time (Chris 2026-11-07):
  // its name as a link, or the file itself through the system's share
  // sheet where the device can send files.
  var SHARE_MAX = 100 * 1024 * 1024;
  var SHARE_MIME = { mp3: "audio/mpeg", flac: "audio/flac", m4a: "audio/mp4", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", wav: "audio/wav", weba: "audio/webm", webm: "audio/webm" };
  function shareApi() {
    try { return window.parent !== window && window.parent.orosShare ? window.parent.orosShare : null; } catch (e) { return null; }
  }
  function shareData(r) {
    var d = { t: r.t || "", a: r.a || "", s: "own" };
    if (r.al) d.al = r.al;
    if (r.y) d.y = String(r.y);
    if (r.d) d.d = r.d;
    if (!r.p && (isOpen(r) || r.s === "ln")) {
      d.s = r.s; d.k = r.k;
      ["u", "pg", "art", "li", "vi"].forEach(function (f) { if (typeof r[f] === "string" && r[f]) d[f] = r[f]; });
      if (isOpen(r)) d.cr = O.credit(r, LANG);
    }
    return d;
  }
  // An album or a playlist (share kind "tracks"): every song by the same
  // rules as one song; songs from the device go with their names only.
  function shareList(name, ty, by, art, rows, cr) {
    var api = shareApi();
    if (!api) { showToast(t("sh.none")); return; }
    var i = rows.filter(function (r) { return r && !r._missing; }).slice(0, 200).map(shareData).map(function (d) { delete d.cr; return d; });
    if (!i.length) { showToast(t("toast.cant")); return; }
    var data = { t: name || "", ty: ty, i: i };
    if (by) data.a = by;
    if (art && /^https:\/\//i.test(art)) data.art = art;
    if (cr) data.cr = cr;
    api.open({ kind: "tracks", data: data });
  }
  function shareMime(p) { return SHARE_MIME[(String(p).split(".").pop() || "").toLowerCase()] || ""; }
  function canShareFile(p) {
    var m = shareMime(p);
    try { return !!(m && navigator.canShare && navigator.canShare({ files: [new File([""], "a." + String(p).split(".").pop(), { type: m })] })); } catch (e) { return false; }
  }
  function shareSong(r) {
    var api = shareApi();
    if (!r) return;
    var data = shareData(r);
    if (r.p && !r._missing && canShareFile(r.p)) {
      menuDlg([
        [t("sh.name"), function () { if (api) api.open({ kind: "track", data: data }); else showToast(t("sh.none")); }],
        [t("sh.file"), function () { shareFile(r); }]
      ], t("sh.title"), t("sh.fileSub"));
      return;
    }
    if (!api) { showToast(t("sh.none")); return; }
    api.open({ kind: "track", data: data });
  }
  // The file as it is on the disk. The share sheet needs a fresh tap,
  // so a slow read ends on a "Send the file" button instead.
  function shareFile(r) {
    var F = LIB.fs();
    if (!F) { showToast(t("toast.noFs")); return; }
    F.read(r.p).then(function (blob) {
      if (!blob) throw new Error("read");
      if (blob.size > SHARE_MAX) { showToast(t("sh.big")); return; }
      var file = new File([blob], String(r.p).split("/").pop(), { type: shareMime(r.p) });
      if (!navigator.canShare || !navigator.canShare({ files: [file] })) { showToast(t("sh.fileNo")); return; }
      var go = function () {
        navigator.share({ files: [file], title: r.t || "" }).catch(function (e) {
          if (e && e.name === "NotAllowedError") menuDlg([[t("sh.send"), go]], t("sh.ready"), r.t);
        });
      };
      go();
    }).catch(function () { showToast(t("toast.cant")); });
  }
  function copyCredit(r) { copyText(O.credit(r, LANG), function () { showToast(t("toast.copied")); }); }
  function openExt(u) {
    if (!/^https:\/\//i.test(u || "")) return;
    var w = window.open(u, "_blank", "noopener,noreferrer");
    if (w) { try { w.opener = null; } catch (e) {} }
  }
  // Offline copies: only songs whose licence and source allow it
  // (off: 1, and a source a browser can read: C.canKeep), fetched
  // straight from the source, one at a time, by the shell host
  // (MU-DL: it goes on when this window closes, which a phone does
  // when another app opens). An older host: here, as before.
  var offBusy = false;
  function canKeep(r) { return C.canKeep ? C.canKeep(r) : !!(r && r.off === 1 && C.isRemote(r)); }
  function saveOffline(list) {
    var allowed = list.filter(canKeep);
    if (!allowed.length) { showToast(t("toast.offNo")); return; }
    var todo = allowed.filter(function (r) { return !offKeys[r.k]; });
    if (!todo.length) { showToast(t("toast.offHave")); return; }
    if (H && typeof H.offSave === "function") {
      H.offSave(todo).then(function (r) {
        if (r && r.add) showToast(t("toast.offSaving", { n: nSongs(r.add) }));
        else if (r && r.have) showToast(t("toast.offQueued"));
        else showToast(t("toast.offFail", { n: todo.length }));
        paintDl(H.offStatus ? H.offStatus() : null);
      });
      return;
    }
    if (offBusy || !ST || typeof ST.putOff !== "function") return;
    offBusy = true;
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}
    showToast(t("toast.offSaving", { n: nSongs(todo.length) }));
    var ok = 0, bad = 0;
    todo.reduce(function (p, r) {
      return p.then(function () {
        return fetch(r.u, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" }).then(function (res) {
          if (!res.ok) throw new Error("http");
          return res.blob();
        }).then(function (b) {
          if (!b || !b.size || b.size > 300e6 || /^text\//i.test(b.type || "")) throw new Error("type");
          return ST.putOff({ k: r.k, blob: b, sz: b.size, at: Date.now(), ref: C.normRef(r) });
        }).then(function () { ok++; }, function () { bad++; });
      });
    }, Promise.resolve()).then(function () {
      offBusy = false;
      return loadOff();
    }).then(function () {
      renderKeepScroll();
      var msg = ok ? t("toast.offSaved", { n: nSongs(ok) }) : "";
      if (bad) msg = (msg ? msg + " " : "") + t("toast.offFail", { n: bad });
      showToast(msg);
    });
  }
  function delOffline(keys) {
    if (!keys.length || !ST || typeof ST.delOff !== "function") return;
    ST.delOff(keys).then(loadOff).then(function () { renderKeepScroll(); showToast(keys.length === 1 ? t("toast.offDel") : t("toast.offDels")); });
  }
  function offRows() {
    return Object.keys(offKeys).map(function (k) { return offKeys[k]; }).filter(function (x) { return x.ref; })
      .sort(function (a, b) { return b.at - a.at; }).map(function (x) { return x.ref; });
  }
  // MU-DL: the line above the player while songs are being saved.
  function paintDl(st) {
    var box = $("mu-dl");
    if (!st || !st.busy) { if (box) box.hidden = true; return; }
    if (!box) {
      box = el("div", "mu-dl"); box.id = "mu-dl"; box.setAttribute("role", "status");
      var tx = el("span", "mu-dl-t"), bar = el("span", "mu-dl-bar"), fill = el("span", "mu-dl-fill");
      bar.appendChild(fill);
      var stop = button(t("dl.stop"), "txt-btn mu-dl-stop", function () {
        if (H && typeof H.offCancel === "function" && H.offCancel()) showToast(t("toast.offStop"));
      });
      box.appendChild(tx); box.appendChild(stop); box.appendChild(bar);
      var pl = $("player");
      if (pl && pl.parentNode) pl.parentNode.insertBefore(box, pl); else document.body.appendChild(box);
    }
    box.hidden = false;
    var pct = st.size > 0 ? Math.min(100, Math.round(st.got / st.size * 100)) : 0;
    var line = t("dl.line", { d: Math.min(st.done + 1, st.n), n: st.n });
    if (st.wait) line += " · " + t("dl.wait");
    else if (st.t) line += " · " + st.t + (st.size > 0 ? " · " + pct + "%" : st.got > 0 ? " · " + fmtSize(st.got) : "");
    box.querySelector(".mu-dl-t").textContent = line;
    box.querySelector(".mu-dl-fill").style.width = (st.n ? Math.round((st.done + (st.size > 0 ? st.got / st.size : 0)) / st.n * 100) : 0) + "%";
    box.querySelector(".mu-dl-stop").hidden = !(st.left > 0);
  }
  function offSize() { var n = 0; Object.keys(offKeys).forEach(function (k) { n += offKeys[k].sz || 0; }); return n; }

  // ---------- 3c. My servers, playlist files, music feeds (servers.js, wave 4) ----------
  var SV = window.OrosMusicServers || null;
  var FEEDS_KEY = "oros-music-feeds";        // device-local list of music feeds
  function svList() { return SV ? SV.servers() : []; }
  function svOn(id) { return !!(SV && SV.has(id)); }
  function svLib() { return svList().filter(function (x) { return SV.TYPES[x.ty].lib; }); }
  // A server song on screen gets its cover address (it carries the login, so it is never stored).
  function svShow(x) { var a = SV.coverUrl(x); return a ? Object.assign({}, x, { art: a }) : x; }
  function artOf(c) { return c && c.s === "sv" ? (SV ? SV.coverUrl(c) : "") : c && c.art; }
  function svName(id) { var x = SV && SV.get(id); return x ? x.n : ""; }
  // The shell keeps its own copy of servers.js (the player): it reads the list again.
  function svChanged() {
    try { var w = shellWin(); if (w && w.OrosMusicServers && w.OrosMusicServers !== SV) w.OrosMusicServers.reload(); } catch (e) {}
  }
  function svForget(id) { Object.keys(feeds).forEach(function (k) { if (k.indexOf("sv|" + id + "|") === 0 && !feeds[k].busy) delete feeds[k]; }); }
  var SV_ERR = { auth: "sv.e.auth", token: "sv.e.auth", "http-only": "sv.e.http", address: "sv.e.address", login: "sv.e.login",
    dropbox: "sv.e.dropbox", notfound: "sv.e.notfound", format: "sv.e.format", version: "sv.e.version", timeout: "sv.e.timeout",
    seal: "sv.e.seal", perm: "sv.e.perm", gone: "sv.e.gone", net: "sv.e.net", nomusic: "sv.e.nomusic", noserver: "sv.e.noserver",
    nobridge: "br.e.none", oldbridge: "br.e.old", pair: "br.e.pair", nodlna: "br.e.nodlna", unreachable: "br.e.unreach", norange: "br.e.unreach",
    nodisc: "cd.e.nodisc", otherdisc: "cd.e.other", nodrive: "cd.e.nodisc", unreadable: "cd.e.read", toolarge: "br.e.big" };
  // A server type's name in the person's language.
  function tyName(ty) { return ty === "cd" ? t("cd.name") : SV.TYPES[ty] ? SV.TYPES[ty].name : ty; }
  function svErr(code, s) { return SV_ERR[code] ? t(SV_ERR[code], { s: s }) : errText(code, s); }
  // A list from a server, in the shape feed() keeps.
  function fSv(id, what, arg) {
    return function (page) {
      return SV.call(id, what, arg === undefined ? page : arg).then(function (r) {
        if (what === "album") return { list: r.tracks, more: false, extra: r.album };
        if (what === "artist") return { list: r.albums, more: false, extra: r.artist };
        if (what === "playlist") return { list: r.tracks, more: false, extra: r.pl };
        if (what === "search") return { list: r.songs, more: false, extra: { albums: r.albums, artists: r.artists } };
        if (what === "folder") return { list: r.songs, more: false, extra: { dirs: r.dirs, lists: r.lists, cd: r.cd || null } };
        return { list: r.list, more: !!r.more };
      });
    };
  }
  function svPair(v) { var i = String(v.id).indexOf("|"); return i > 0 ? { sid: v.id.slice(0, i), x: v.id.slice(i + 1) } : { sid: v.id, x: "" }; }
  function svAlbumCard(id, a) {
    var v = { kind: "sva", id: id + "|" + a.id, n: a.n };
    return card(cover(SV.albumCover(id, a.ca), a.n, ""), a.n, a.a || svName(id), function () { openView(v); }, function () {
      SV.call(id, "album", a.id).then(function (r) { playRows(r.tracks, -1, { kind: "sva", id: v.id, n: a.n }, false); },
        function (e) { showToast(svErr(e && e.code, svName(id))); });
    });
  }
  function svArtistCard(id, a) {
    return card(cover(SV.albumCover(id, a.ca), a.n, "round", I.user), a.n, t("kind.artist"), function () { openView({ kind: "svr", id: id + "|" + a.id, n: a.n }); });
  }
  function svPlCard(id, p) {
    return card(cover(SV.albumCover(id, p.ca), p.n, "", I.queue), p.n, p.c ? nSongs(p.c) : t("kind.pl"), function () { openView({ kind: "svp", id: id + "|" + p.id, n: p.n }); });
  }
  function svCard(x) { return card(cover("", x.id, "", I.server), x.n, tyName(x.ty), function () { openView({ kind: "sv", id: x.id }); }); }
  function svArtistLink(r, cls) {
    var a = el("button", "link " + (cls || ""), r.a || t("unknown.artist"));
    a.type = "button";
    if (r.ri) a.addEventListener("click", function (e) { e.stopPropagation(); openView({ kind: "svr", id: r.sh + "|" + r.ri, n: r.a }); });
    return a;
  }
  // Home: the servers, then the newest albums of the first three.
  function serverSection(m) {
    var l = svList();
    if (!l.length) return;
    var s0 = section(m, t("home.servers"));
    var row = el("div", "cards");
    l.forEach(function (x) { row.appendChild(svCard(x)); });
    s0.appendChild(row);
    svLib().slice(0, 3).forEach(function (x) {
      var k = "sv|" + x.id + "|albums", f = feed(k, fSv(x.id, "albums"));
      var sc = section(m, t("home.newOn", { n: x.n }), button(t("sv.all"), "txt-btn small", function () { openView({ kind: "svall", id: x.id }); }));
      if (f.list.length) { var r2 = el("div", "cards"); f.list.slice(0, 16).forEach(function (a) { r2.appendChild(svAlbumCard(x.id, a)); }); sc.appendChild(r2); }
      feedStatus(sc, k, x.n, true);
    });
  }
  // Search: songs, albums and artists of each server (asked once the typing stops).
  function serverResults(box, q) {
    svLib().slice(0, 5).forEach(function (x) {
      var sec = section(box, x.n);
      if (onlineQ !== q) { sec.appendChild(el("p", "dim small o-note", t("o.wait"))); return; }
      var k = "sv|" + x.id + "|s|" + q, f = feed(k, fSv(x.id, "search", q)), ex = f.extra || {};
      var al = ex.albums || [], ar = ex.artists || [];
      if (f.list.length) { sec.appendChild(el("h3", "sub-h", t("sec.songs"))); sec.appendChild(rowList(f.list, { src: { kind: "svsearch", id: x.id + "|" + q, n: q } })); }
      if (al.length) { sec.appendChild(el("h3", "sub-h", t("sec.albums"))); var ca = el("div", "cards"); al.forEach(function (a) { ca.appendChild(svAlbumCard(x.id, a)); }); sec.appendChild(ca); }
      if (ar.length) { sec.appendChild(el("h3", "sub-h", t("sec.artists"))); var cr = el("div", "cards"); ar.forEach(function (a) { cr.appendChild(svArtistCard(x.id, a)); }); sec.appendChild(cr); }
      if (f.busy || f.err) feedStatus(sec, k, x.n, true);
      else if (!f.list.length && !al.length && !ar.length) sec.appendChild(el("p", "dim small o-note", t("o.none")));
    });
  }
  // Your library › Servers: the servers and the music feeds.
  function renderServers(m) {
    var l = svList();
    var list = el("div", "lib-list");
    l.forEach(function (x) { list.appendChild(libRow(cover("", x.id, "sm", I.server), x.n, tyName(x.ty), function () { openView({ kind: "sv", id: x.id }); })); });
    list.appendChild(libRow(cover("", "+", "sm", I.plus), t("sv.connect"), "", function () { connectDlg(); }));
    m.appendChild(list);
    if (!l.length) m.appendChild(el("p", "dim small o-note", t("sv.none")));
    m.appendChild(el("h2", "sub-h", t("sv.feeds")));
    var lf = el("div", "lib-list");
    feedList().forEach(function (fd) { lf.appendChild(libRow(cover(fd.art, fd.n, "sm", I.rss), fd.n, t("feed.kind"), function () { openView({ kind: "rss", id: fd.u, n: fd.n }); })); });
    lf.appendChild(libRow(cover("", "+f", "sm", I.plus), t("sv.feedAdd"), "", feedDlg));
    lf.appendChild(libRow(cover("", "+m", "sm", I.plus), t("sv.import"), "", importMenu));
    m.appendChild(lf);
  }
  function cardRow(m, title, list, mk, more) {
    if (!list.length) return null;
    var sc = section(m, title, more);
    var row = el("div", "cards");
    list.forEach(function (x) { row.appendChild(mk(x)); });
    sc.appendChild(row);
    return sc;
  }
  function renderServer(m, v) {
    var pr = svPair(v), x = SV.get(pr.sid), src, k, f;
    if (!x) { m.appendChild(el("p", "empty", t("sv.e.gone"))); return; }
    var kind = tyName(x.ty);
    if (v.kind === "sv") {
      src = { kind: "sv", id: x.id, n: x.n };
      var more = button(t("more"), "icon-btn", function () { svMenu(x); }, I.more);
      if (!SV.TYPES[x.ty].lib) {
        pageHead(m, cover("", x.id, "big", I.server), t("sv.kind") + " · " + kind, x.n, el("div", "ph-sub dim", x.ty === "dlna" || x.ty === "cd" ? "" : x.dir || "/"), null, src, [more]);
        svFolder(m, x, x.dir || "/");
        return;
      }
      var rnd = button(t("sv.random"), "icon-btn", function () {
        SV.call(x.id, "random").then(function (r) { playRows(r.list, -1, { kind: "svrand", id: x.id, n: x.n }, true); }, function (e) { showToast(svErr(e && e.code, x.n)); });
      }, I.shuffle);
      pageHead(m, cover("", x.id, "big", I.server), t("sv.kind") + " · " + kind, x.n, el("div", "ph-sub dim", x.b.replace(/^https?:\/\//, "")), null, src, [rnd, more]);
      var kA = "sv|" + x.id + "|albums", fA = feed(kA, fSv(x.id, "albums"));
      var sA = section(m, t("sv.albums"), button(t("sv.all"), "txt-btn small", function () { openView({ kind: "svall", id: x.id }); }));
      if (fA.list.length) { var ra = el("div", "cards"); fA.list.slice(0, 16).forEach(function (a) { ra.appendChild(svAlbumCard(x.id, a)); }); sA.appendChild(ra); }
      feedStatus(sA, kA, x.n, true);
      var fP = feed("sv|" + x.id + "|pls", fSv(x.id, "playlists"));
      cardRow(m, t("sv.pls"), fP.list, function (p) { return svPlCard(x.id, p); });
      var kR = "sv|" + x.id + "|artists", fR = feed(kR, fSv(x.id, "artists"));
      cardRow(m, t("sv.artists"), fR.list.slice(0, 16), function (a) { return svArtistCard(x.id, a); },
        button(t("sv.all"), "txt-btn small", function () { openView({ kind: "svar", id: x.id }); }));
    } else if (v.kind === "svall" || v.kind === "svar") {
      var arts = v.kind === "svar";
      src = { kind: v.kind, id: x.id, n: x.n };
      k = "sv|" + x.id + (arts ? "|artists" : "|albums");
      f = feed(k, fSv(x.id, arts ? "artists" : "albums"));
      pageHead(m, cover("", x.id, "big", I.server), x.n, arts ? t("sv.artists") : t("sv.albums"), null, null, src);
      var g = el("div", arts ? "lib-list" : "grid");
      f.list.forEach(function (a) {
        g.appendChild(arts ? libRow(cover(SV.albumCover(x.id, a.ca), a.n, "sm round", I.user), a.n, t("kind.artist"), function () { openView({ kind: "svr", id: x.id + "|" + a.id, n: a.n }); })
          : svAlbumCard(x.id, a));
      });
      m.appendChild(g);
      feedStatus(m, k, x.n);
    } else if (v.kind === "sva") {
      k = "sv|" + x.id + "|a|" + pr.x;
      f = feed(k, fSv(x.id, "album", pr.x));
      var al = f.extra || { id: pr.x, n: v.n || "", a: "", ri: "", ca: "" };
      src = { kind: "sva", id: v.id, n: al.n || v.n || "" };
      var sub = el("div", "ph-sub");
      if (al.a) sub.appendChild(svArtistLink({ sh: x.id, a: al.a, ri: al.ri }));
      sub.appendChild(el("span", "dim", [al.y || "", f.list.length ? nSongs(f.list.length) : "", totalTime(f.list)].filter(Boolean).join(" · ")));
      pageHead(m, cover(SV.albumCover(x.id, al.ca), al.n || v.n, "big"), t("kind.album") + " · " + x.n, al.n || v.n || "…", sub, f.list.length ? f.list : null, src,
        f.list.length ? [button(t("m.addPl"), "icon-btn", function () { addToPlaylist(f.list.map(C.normRef).filter(Boolean)); }, I.plus)] : null);
      if (f.list.length) m.appendChild(rowList(f.list, { src: src, numbers: true, noArt: true, noAlbum: true }));
      feedStatus(m, k, x.n);
    } else if (v.kind === "svr") {
      k = "sv|" + x.id + "|r|" + pr.x;
      f = feed(k, fSv(x.id, "artist", pr.x));
      var an = (f.extra && f.extra.n) || v.n || "…";
      src = { kind: "svr", id: v.id, n: an };
      pageHead(m, cover(SV.albumCover(x.id, f.extra && f.extra.ca), an, "big round", I.user), t("kind.artist") + " · " + x.n, an,
        f.list.length ? el("div", "ph-sub dim", nAlbums(f.list.length)) : null, null, src);
      var ga = el("div", "grid");
      f.list.forEach(function (a) { ga.appendChild(svAlbumCard(x.id, a)); });
      m.appendChild(ga);
      feedStatus(m, k, x.n);
    } else if (v.kind === "svp") {
      k = "sv|" + x.id + "|p|" + pr.x;
      f = feed(k, fSv(x.id, "playlist", pr.x));
      var pn = v.n || (f.extra && f.extra.n) || "…";
      src = { kind: "svp", id: v.id, n: pn };
      pageHead(m, collage(f.list, "big"), t("kind.pl") + " · " + x.n, pn, el("div", "ph-sub dim", [f.list.length ? nSongs(f.list.length) : "", totalTime(f.list)].filter(Boolean).join(" · ")),
        f.list.length ? f.list : null, src, f.list.length ? [button(t("m.addPl"), "icon-btn", function () { addToPlaylist(f.list.map(C.normRef).filter(Boolean)); }, I.plus)] : null);
      if (f.list.length) m.appendChild(rowList(f.list, { src: src }));
      feedStatus(m, k, x.n);
    } else if (v.kind === "svf") {
      var byId = x.ty === "dlna" || x.ty === "cd";
      m.appendChild(el("div", "crumbs dim small", x.n + (pr.x === "/" ? "" : byId ? " / " + (v.n || "…") : pr.x)));
      svFolder(m, x, pr.x || "/", byId ? v.n : "");
    }
  }
  // A folder of a WebDAV, Dropbox or DLNA server (or the CD drives):
  // sub-folders, playlist files, songs. DLNA folders are ids: nm names them.
  function svFolder(m, x, dir, nm) {
    var k = "sv|" + x.id + "|f|" + dir, f = feed(k, fSv(x.id, "folder", dir)), ex = f.extra || { dirs: [], lists: [] };
    var src = { kind: "svf", id: x.id + "|" + dir, n: nm || (dir === "/" ? x.n : dir.split("/").pop()) };
    var lf = el("div", "lib-list");
    ex.dirs.forEach(function (d) {
      lf.appendChild(libRow(cover("", d.n, "sm", I.folder), d.n, d.empty ? t("cd.empty") : "",
        function () { openView({ kind: "svf", id: x.id + "|" + d.p, n: d.n }); }));
    });
    if (ex.cd) cdHead(m, x, ex.cd, f.list);
    ex.lists.forEach(function (pf) { lf.appendChild(libRow(cover("", pf.n, "sm", I.queue), pf.n, t("sv.lists"), function () { importServerList(x, dir, pf); })); });
    m.appendChild(lf);
    if (f.list.length) { m.appendChild(playBar(f.list, src)); m.appendChild(rowList(f.list, { src: src })); }
    if (f.busy || f.err) feedStatus(m, k, x.n, true);
    else if (!ex.dirs.length && !ex.lists.length && !f.list.length) m.appendChild(el("p", "empty", t("lib.empty")));
  }
  // MU-CD: what MusicBrainz knows of the disc, and its songs saved into
  // the music folder (Artist/Album/NN Title.wav, with RIFF INFO tags),
  // one song at a time so only one is in memory.
  function cdHead(m, x, cd, list) {
    var box = el("div", "cd-head");
    box.appendChild(el("p", "dim small", cd.album ? (cd.artist ? cd.artist + " · " : "") + cd.album + (cd.year ? " (" + cd.year + ")" : "") : t("cd.unknown")));
    if (list.length && LIB) {
      var b = button(t("cd.rip"), "pill", function () { ripCd(x, cd, list, b); });
      box.appendChild(b);
    }
    m.appendChild(box);
  }
  function ripCd(x, cd, list, b) {
    if (b.disabled) return;
    if (!LIB.fs()) { showToast(t("toast.noFs")); return; }
    b.disabled = true;
    var dir = [cd.artist || t("cd.name"), cd.album || cd.id.slice(0, 8)].join("/"), i = 0, saved = 0;
    var step = function () {
      if (i >= list.length) return Promise.resolve();
      var r = list[i++];
      b.textContent = t("cd.ripping", { n: i, m: list.length });
      return SV.cdWav(x.id, r.ii, { t: r.t, a: r.a, al: r.al, n: r.n, y: cd.year }).then(function (blob) {
        var f = new File([blob], (r.n < 10 ? "0" : "") + r.n + " " + r.t + ".wav", { type: "audio/wav" });
        f.relPath = dir + "/" + f.name;
        return LIB.addFiles([f]);
      }).then(function (res) { saved += res.saved; return step(); });
    };
    step().then(function () {
      return rescan(false);
    }).then(function () {
      b.disabled = false; b.textContent = t("cd.rip");
      showToast(t("cd.saved", { n: saved }));
    }, function (e) {
      b.disabled = false; b.textContent = t("cd.rip");
      showToast(svErr(e && e.code, x.n));
      if (saved) rescan(false);
    });
  }
  function svMenu(x) {
    menuDlg([
      [t("sv.rename"), function () {
        promptDlg(t("sv.rename"), t("sv.name"), x.n, t("pl.save"), function (n) { SV.rename(x.id, n); svChanged(); renderKeepScroll(); });
      }],
      [t("sv.remove"), function () {
        confirmDlg(t("sv.removeQ", { n: x.n }), t("sv.remove"), function () {
          SV.remove(x.id).then(function () { svChanged(); svForget(x.id); view = null; history = []; prefs.lib = "servers"; setTab("lib"); showToast(t("sv.removed")); });
        });
      }, true]
    ], x.n, tyName(x.ty));
  }
  function openApp(id, target) {
    try { var f = window.parent && window.parent.__orosOpenAt; if (typeof f === "function") f(id, target || {}); } catch (e) {}
  }
  function connectDlg(preTy) {
    if (!SV) return;
    var dlg = makeDialog("mu-connect", "menu-dlg");
    var form = el("form", "");
    form.method = "dialog";
    form.appendChild(el("h2", "dlg-title", t("sv.connect")));
    var field = function (label, inp) { var lab = el("label", "field"); lab.appendChild(el("span", "dim small", label)); lab.appendChild(inp); form.appendChild(lab); return lab; };
    var sel = el("select");
    Object.keys(SV.TYPES).forEach(function (k) { var o = el("option", "", tyName(k)); o.value = k; sel.appendChild(o); });
    sel.value = SV.TYPES[preTy] ? preTy : "subsonic";
    field(t("sv.type"), sel);
    var hint = el("p", "dim small");
    form.appendChild(hint);
    var mk = function (type, ac, max) {
      var i = el("input");
      i.type = type; i.autocomplete = ac || "off"; i.spellcheck = false; i.maxLength = max;
      i.setAttribute("autocapitalize", "none");
      return i;
    };
    var name = mk("text", "off", 60), addr = mk("text", "url", 500), user = mk("text", "username", 120), pass = mk("password", "current-password", 500),
      tok = mk("password", "off", 2000), dir = mk("text", "off", 500);
    addr.inputMode = "url";
    field(t("sv.name"), name);
    var fA = field(t("sv.addr"), addr), fU = field(t("sv.user"), user), fP = field(t("sv.pass"), pass), fT = field(t("sv.tok"), tok), fD = field(t("sv.dir"), dir);
    form.appendChild(el("p", "dim small", t("sv.h.all")));
    var msg = el("p", "sv-msg small");
    msg.setAttribute("role", "status");
    form.appendChild(msg);
    var PH = { subsonic: "https://music.example.com", jellyfin: "https://jellyfin.example.com", funkwhale: "https://open.audio",
      webdav: "https://cloud.example.com/remote.php/dav/files/me" };
    var paint = function () {
      var ty = sel.value, login = ty === "subsonic" || ty === "jellyfin" || ty === "webdav";
      fA.hidden = ty === "dropbox" || ty === "plex" || ty === "dlna" || ty === "cd"; addr.placeholder = PH[ty] || "";
      ok.textContent = ty === "plex" ? t("px.go") : ty === "dlna" ? t("br.find") : ty === "cd" ? t("br.cd") : t("sv.go");
      fU.hidden = !login; fP.hidden = !login;
      fT.hidden = ty !== "funkwhale";
      fD.hidden = !(ty === "webdav" || ty === "dropbox"); dir.placeholder = ty === "dropbox" ? "/Music" : "/";
      name.placeholder = tyName(ty);
      hint.textContent = t("sv.h." + ty);
      msg.textContent = "";
      pick.textContent = "";
    };
    var pick = el("div", "menu-col sv-pick");
    var row = el("div", "dlg-btns");
    var ok = el("button", "txt-btn accent", t("sv.go"));
    ok.type = "submit";
    sel.addEventListener("change", function () { name.value = ""; paint(); });
    form.addEventListener("input", function (e) { if (e.target !== sel) msg.textContent = ""; });
    paint();
    // MU-SRC2: free-music servers that speak Subsonic, filled in with one tap.
    var pre = el("p", "dim small sv-pre");
    pre.appendChild(el("span", "", t("sv.free") + " "));
    pre.appendChild(button("Dogmazic", "pill small-pill", function () {
      sel.value = "subsonic"; paint();
      addr.value = "https://play.dogmazic.net"; name.value = "Dogmazic";
      hint.textContent = t("sv.h.dogmazic");
      user.focus();
    }));
    // MU-FW: the open.audio Funkwhale pod; its public libraries need no sign-in.
    pre.appendChild(document.createTextNode(" "));
    pre.appendChild(button("open.audio", "pill small-pill", function () {
      sel.value = "funkwhale"; paint();
      addr.value = "https://open.audio"; name.value = "open.audio";
      hint.textContent = t("sv.h.openaudio");
      addr.focus();
    }));
    // MU-FWPOD: public Funkwhale pods (FediDB), one tap fills the address.
    pre.appendChild(document.createTextNode(" "));
    pre.appendChild(button(t("fw.pods"), "pill small-pill", function () {
      sel.value = "funkwhale"; paint();
      pick.textContent = "";
      pick.appendChild(el("p", "dim small", t("fw.podsBusy")));
      emFetch(SV.fwPodsUrl, "application/json").then(function (txt) { return SV.fwPods(JSON.parse(txt)); }).then(null, function () { return []; }).then(function (pods) {
        pick.textContent = "";
        pick.appendChild(el("p", "dim small", pods.length ? t("fw.podsHint") : t("fw.podsNone")));
        pods.forEach(function (x) {
          pick.appendChild(button(x.d + (x.c ? " · " + x.c : ""), "", function () {
            addr.value = "https://" + x.d; name.value = x.d;
            pick.textContent = "";
            ok.focus();
          }));
        });
      });
    }));
    form.insertBefore(pre, hint);
    form.insertBefore(pick, msg);
    row.appendChild(button(t("cancel"), "txt-btn", function () { dlg.close(); }));
    row.appendChild(ok);
    form.appendChild(row);
    var busy = false;
    var stopped = false;
    dlg.addEventListener("close", function () { stopped = true; });
    // MU-PLEX: a PIN from plex.tv, signed in at app.plex.tv in a window
    // opened inside the tap; then the person's servers, the first https
    // address that answers, and only that server's token is kept.
    var plexSignIn = function () {
      var w = null;
      try { w = window.open("about:blank", "oros-plex-auth", "popup,width=560,height=760"); } catch (x) { w = null; }
      msg.className = "sv-msg small dim"; msg.textContent = t("px.wait");
      return SV.plexPin().then(function (pin) {
        if (w) { w.location.href = pin.url; try { w.opener = null; } catch (x) {} }
        else pick.appendChild(button(t("px.open"), "", function () { window.open(pin.url, "_blank", "noopener,noreferrer"); }));
        var t0 = Date.now();
        return new Promise(function (resolve, reject) {
          var poll = function () {
            if (stopped) { reject(new SV.SvError("cancel")); return; }
            if (Date.now() - t0 > 300000) { reject(new SV.SvError("timeout")); return; }
            SV.plexPinToken(pin).then(function (tk) { if (tk) resolve(tk); else setTimeout(poll, 2000); }, function () { setTimeout(poll, 3000); });
          };
          setTimeout(poll, 2000);
        });
      }).then(function (utok) {
        // The Plex window has no opener (it cannot reach Music), so it
        // cannot be closed from here either: Plex tells the person it is done.
        pick.textContent = "";
        msg.textContent = t("px.servers");
        return SV.plexServers(utok);
      }).then(function (list) {
        if (!list.length) throw new SV.SvError("noserver");
        if (list.length === 1) return list[0];
        msg.textContent = t("px.pick");
        return new Promise(function (resolve) {
          list.forEach(function (x) { pick.appendChild(button(x.n, "", function () { pick.textContent = ""; resolve(x); })); });
        });
      }).then(function (x) {
        msg.textContent = t("sv.busy");
        return SV.plexReach(x).then(function (u) { return SV.connect({ ty: "plex", n: name.value || x.n, b: u, tok: x.tok, mid: x.mid }); });
      });
    };
    // MU-DLNA / MU-CD: through orOS Bridge on this computer. Paired once
    // with the code the bridge shows (the same pairing as Studio and
    // Cast), then a media server of the home network is picked.
    var bridgeIn = function (ty) {
      var need = ty === "cd" ? "cd" : "media";
      return SV.bridge.connect(need).then(function (st) {
        if (st === "ok") return;
        return SV.bridge.pair(need).then(function () {
          msg.textContent = t("br.code");
          return new Promise(function (resolve, reject) {
            var box = el("div", "sv-code"), inp = el("input");
            inp.type = "text"; inp.inputMode = "numeric"; inp.maxLength = 6; inp.autocomplete = "one-time-code";
            inp.setAttribute("aria-label", t("br.code"));
            var send = function () {
              SV.bridge.sendCode(inp.value).then(function () { pick.textContent = ""; resolve(); },
                function () { msg.className = "sv-msg small err"; msg.textContent = t("br.e.code"); inp.select(); });
            };
            inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); send(); } });
            box.appendChild(inp);
            box.appendChild(button(t("br.pair"), "txt-btn accent", send));
            pick.appendChild(box);
            inp.focus();
            dlg.addEventListener("close", function () { reject(new SV.SvError("cancel")); });
          });
        });
      }).then(function () {
        msg.className = "sv-msg small dim";
        if (ty === "cd") { msg.textContent = t("sv.busy"); return SV.connect({ ty: "cd", n: name.value || t("cd.name") }); }
        msg.textContent = t("br.finding");
        return SV.bridge.mediaServers(true).then(function (list) {
          if (!list.length) throw new SV.SvError("nodlna");
          msg.textContent = t("br.pick");
          return new Promise(function (resolve, reject) {
            list.forEach(function (x) { pick.appendChild(button(x.name + (x.sub ? " · " + x.sub : ""), "", function () { pick.textContent = ""; resolve(x); })); });
            dlg.addEventListener("close", function () { reject(new SV.SvError("cancel")); });
          });
        }).then(function (x) { msg.textContent = t("sv.busy"); return SV.connect({ ty: "dlna", n: name.value || x.name, ud: x.id }); });
      });
    };
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (busy) return;
      busy = true; ok.disabled = true;
      msg.className = "sv-msg small dim"; msg.textContent = t("sv.busy");
      var ty = sel.value;
      (ty === "plex" ? plexSignIn() : ty === "dlna" || ty === "cd" ? bridgeIn(ty) : SV.connect({ ty: ty, n: name.value, b: addr.value, us: user.value, pw: pass.value, tok: tok.value, dir: dir.value })).then(function (srv) {
        busy = false;
        pass.value = ""; tok.value = "";
        svChanged();
        svForget(srv.id);
        dlg.close();
        showToast(t("sv.ok", { n: srv.n }));
        openView({ kind: "sv", id: srv.id });
      }, function (err) {
        busy = false; ok.disabled = false;
        var c = err && err.code;
        if (c === "cancel") return;
        msg.className = "sv-msg small err";
        msg.textContent = svErr(c, tyName(ty));
        pick.textContent = "";
        if (c === "nobridge" || c === "oldbridge") { msg.appendChild(document.createTextNode(" ")); var dl = el("a", "", t("br.get")); dl.href = SV.bridge.PAGE; dl.target = "_blank"; dl.rel = "noopener noreferrer"; msg.appendChild(dl); }
        if (c === "dropbox") {
          msg.appendChild(document.createTextNode(" "));
          msg.appendChild(button(t("sv.openFiles"), "link", function () { dlg.close(); openApp("files"); }));
        }
      });
    });
    dlg.appendChild(form);
    openDialog(dlg);
    sel.focus();
  }
  // Where a server song or a link comes from.
  function infoServer(r) {
    var dlg = makeDialog("mu-info", "menu-dlg");
    dlg.appendChild(el("h2", "dlg-title", r.t));
    var dl = el("dl", "info");
    var add = function (k2, node) { if (!node) return; dl.appendChild(el("dt", "dim", t(k2))); var dd = el("dd", ""); if (typeof node === "string") dd.textContent = node; else dd.appendChild(node); dl.appendChild(dd); };
    if (r.s === "sv") { var x = SV && SV.get(r.sh); add("info.server", x ? x.n + " · " + tyName(x.ty) : ""); if (x && !SV.TYPES[x.ty].lib && !(x.ty === "dlna" || x.ty === "cd")) add("info.file", r.ii); }
    else add("info.source", (/^https:\/\/([^/]+)/.exec(r.u || "") || [])[1] || "");
    add("sec.albums", r.al || "");
    add("info.length", r.d ? C.fmtTime(r.d) : "");
    if (r.pg) { var b = el("button", "link", r.pg.replace(/^https:\/\//, "").slice(0, 60)); b.type = "button"; b.addEventListener("click", function () { openExt(r.pg); }); add("info.page", b); }
    dlg.appendChild(dl);
    var row = el("div", "dlg-btns");
    row.appendChild(button(t("close"), "txt-btn", function () { dlg.close(); }));
    dlg.appendChild(row);
    openDialog(dlg);
  }
  // Playlist files (M3U, PLS, XSPF) → a new playlist. Entries match a
  // song on this device (file name, else title + artist), a song on
  // the server the file is on, or a public https address.
  function joinPath(dir, rel) {
    rel = String(rel || "").replace(/\\/g, "/");
    if (/%[0-9a-f]{2}/i.test(rel)) { try { rel = decodeURIComponent(rel); } catch (e) {} }
    var parts = (rel[0] === "/" ? [] : String(dir || "/").split("/")).concat(rel.split("/")), out = [];
    parts.forEach(function (p) { if (!p || p === ".") return; if (p === "..") out.pop(); else out.push(p); });
    return "/" + out.join("/");
  }
  function importEntries(parsed, name, ctx) {
    var refs = [], miss = 0, byName = {}, here = null;
    tracks.forEach(function (r) { var b = C.fold(r.p.split("/").pop()); if (!byName[b]) byName[b] = r; });
    var lf = ctx && ctx.sid && feeds["sv|" + ctx.sid + "|f|" + (ctx.dir || "/")];
    if (lf && !lf.busy && !lf.err && lf.page) { here = {}; lf.list.forEach(function (x) { here[x.ii] = 1; }); }
    parsed.entries.forEach(function (e) {
      var ref = null;
      if (e.u) ref = SV.linkRef(e);
      else if (e.path && ctx && ctx.sid) {
        var p = joinPath(ctx.dir, e.path);
        // In the folder the file is in, only the songs that are there.
        var dirOf = p.slice(0, p.lastIndexOf("/")) || "/";
        if (here && dirOf === (ctx.dir || "/") && !here[p]) { miss++; return; }
        ref = SV.fileSong(ctx.sid, p, p.split("/").pop());
        if (ref && e.t) { ref.t = C.clean(e.t); if (e.a) ref.a = C.clean(e.a); }
      } else if (e.path) {
        var hit = byName[C.fold(e.path.split("/").pop())] || (e.t ? resolve({ k: "x:000000", t: e.t, a: e.a || "" }) : null);
        if (hit) ref = C.refOf(hit);
      }
      ref = ref ? C.normRef(ref) : null;
      if (ref) refs.push(ref); else miss++;
    });
    if (!refs.length) { showToast(t("imp.none")); return; }
    var title = C.clean(parsed.title, C.LIM.plName) || C.clean(C.stem(name), C.LIM.plName) || t("pl.my", { n: D().pls.length + 1 });
    var id = null;
    mutate(function (d, now) { var r = C.addPl(d, title, refs, now); id = r.id; return r.data; });
    showToast(t("imp.done", { n: title, k: nSongs(refs.length) }) + (miss ? " " + t("imp.miss", { n: miss }) : ""));
    if (id) { view = null; history = []; openView({ kind: "pl", id: id }); }
  }
  function importMenu() {
    menuDlg([
      [t("imp.file"), pickPlaylistFile],
      [t("imp.url"), function () { promptDlg(t("sv.import"), t("imp.urlPh"), "https://", t("imp.go"), importUrl, 1000); }]
    ], t("sv.import"));
  }
  function pickPlaylistFile() {
    var inp = document.createElement("input");
    inp.type = "file";
    inp.accept = ".m3u,.m3u8,.pls,.xspf,audio/x-mpegurl,audio/mpegurl,audio/x-scpls,application/xspf+xml";
    inp.style.display = "none";
    inp.addEventListener("change", function () {
      var f = (inp.files || [])[0];
      inp.remove();
      if (!f) return;
      if (f.size > 5e6) { showToast(t("imp.none")); return; }
      f.text().then(function (text) { importEntries(SV.parsePlaylist(text, f.name, ""), f.name, null); }, function () { showToast(t("imp.none")); });
    });
    inp.addEventListener("cancel", function () { inp.remove(); });
    document.body.appendChild(inp);
    inp.click();
  }
  function getText(u) {
    var FF = window.orosFeedsFetch;
    if (!FF || typeof FF.fetchOne !== "function") return Promise.reject({ code: "net" });
    return FF.fetchOne(u, { accept: "application/rss+xml, application/xml, text/xml, audio/x-mpegurl, */*" }).then(function (r) {
      if (!r.status || r.status >= 400) throw { code: "http" };
      return r;
    });
  }
  function importUrl(u) {
    u = /^https?:\/\//i.test(u) ? u : "https://" + u;
    getText(u).then(function (r) {
      var nm = decodeURIComponent((u.split(/[?#]/)[0].split("/").pop() || "playlist"));
      importEntries(SV.parsePlaylist(r.text, nm, r.finalUrl || u), nm, null);
    }, function (e) { showToast(errText(e && e.code, (/^https?:\/\/([^/]+)/.exec(u) || [])[1] || u)); });
  }
  function importServerList(x, dir, pf) {
    SV.fileText(x.id, pf.p).then(function (text) { importEntries(SV.parsePlaylist(text, pf.n, ""), pf.n, { sid: x.id, dir: dir }); },
      function (e) { showToast(svErr(e && e.code, x.n)); });
  }
  // Music feeds (RSS / Atom with audio): kept on this device.
  function feedList() {
    try {
      var a = JSON.parse(localStorage.getItem(FEEDS_KEY) || "[]");
      return (Array.isArray(a) ? a : []).filter(function (f) { return f && typeof f.u === "string" && /^https?:\/\//i.test(f.u) && f.u.length <= 1000; })
        .map(function (f) { return { u: f.u, n: C.clean(f.n) || f.u, art: /^https:\/\/[^\s"'<>]+$/i.test(f.art || "") ? f.art : "" }; }).slice(0, 50);
    } catch (e) { return []; }
  }
  function saveFeeds(l) { try { localStorage.setItem(FEEDS_KEY, JSON.stringify(l.slice(0, 50))); } catch (e) {} }
  function hostOf(u) { return (/^https?:\/\/([^/]+)/.exec(u || "") || [])[1] || ""; }
  function loadFeed(u) {
    var X = window.orosFeedsCore;
    if (!X) return Promise.reject({ code: "net" });
    return getText(u).then(function (r) {
      var fd = X.parseFeed(r.text, r.finalUrl || u, Date.now());
      if (!fd) throw { code: "feed" };
      if (!fd.icon) { var im = /<itunes:image[^>]*href=["']([^"']+)["']/i.exec(r.text); if (im) fd.icon = im[1]; }
      return { feed: fd, songs: SV.feedSongs(fd) };
    });
  }
  function fRss(u) {
    return function () {
      return loadFeed(u).then(function (r) { return { list: r.songs, more: false, extra: { n: r.feed.title, art: r.feed.icon, site: r.feed.site } }; });
    };
  }
  function feedDlg(pre) {
    promptDlg(t("sv.feedAdd"), t("feed.ph"), typeof pre === "string" ? pre : "https://", t("feed.add"), function (u) {
      u = /^https?:\/\//i.test(u) ? u : "https://" + u;
      loadFeed(u).then(function (r) {
        if (!r.songs.length) { showToast(t("feed.none")); return; }
        var n = C.clean(r.feed.title) || hostOf(u);
        saveFeeds([{ u: u, n: n, art: /^https:\/\//i.test(r.feed.icon || "") ? r.feed.icon : "" }].concat(feedList().filter(function (f) { return f.u !== u; })));
        delete feeds["rss|" + u];
        showToast(t("feed.added"));
        openView({ kind: "rss", id: u, n: n });
      }, function (e) { showToast(e && e.code === "feed" ? t("feed.err") : errText(e && e.code, hostOf(u))); });
    }, 1000);
  }
  function renderRss(m, v) {
    var k = "rss|" + v.id, f = feed(k, fRss(v.id)), ex = f.extra || {}, host = hostOf(v.id);
    var name = C.clean(ex.n) || v.n || host;
    var src = { kind: "rss", id: v.id, n: name };
    var saved = feedList().some(function (x) { return x.u === v.id; });
    var more = button(t("more"), "icon-btn", function () {
      var items = [];
      if (f.list.length) items.push([t("m.addPl"), function () { addToPlaylist(f.list.map(C.normRef).filter(Boolean)); }]);
      if (/^https:\/\//i.test(ex.site || "")) items.push([t("feed.site"), function () { openExt(ex.site); }]);
      if (saved) items.push([t("feed.remove"), function () { saveFeeds(feedList().filter(function (x) { return x.u !== v.id; })); goBack(); showToast(t("feed.removed")); }, true]);
      menuDlg(items, name, host);
    }, I.more);
    pageHead(m, cover(/^https:\/\//i.test(ex.art || "") ? ex.art : "", name, "big", I.rss), t("feed.kind"), name, el("div", "ph-sub dim", host), f.list.length ? f.list : null, src, [more]);
    if (f.list.length) m.appendChild(rowList(f.list, { src: src }));
    feedStatus(m, k, host);
  }

  // ---------- 3d. Mixes, my year, Spotify import, covers, other apps (wave 5b) ----------
  // Mixes and the recap come from what was played on this device: the
  // host's history (oros-music-local) and the yearly stats
  // (oros-music-stats, written by the host once per counted play).
  var MX = window.OrosMusicMixes || null;
  var STATS_KEY = "oros-music-stats";
  var DAILY_KEY = "oros-music-daily";        // device-local: today's Daily mix order { d, k } (MU-DAY)
  function stats() { try { return C.normStats(JSON.parse(localStorage.getItem(STATS_KEY) || "null")); } catch (e) { return C.normStats(null); } }
  function likedMap() { var m = {}; C.likedList(D()).forEach(function (l) { if (l.on !== 0) m[l.k] = 1; }); return m; }
  // Every song that can play here: the device's files, liked songs,
  // playlist songs, recent songs and the songs of the stats.
  function mixPool() {
    var seen = {}, out = [];
    var add = function (x) { var r = playable(x); if (r && r.k && !seen[r.k]) { seen[r.k] = 1; out.push(r); } };
    tracks.forEach(add);
    C.likedList(D()).forEach(add);
    D().pls.forEach(function (p) { p.it.forEach(add); });
    var h = H ? H.history() : null;
    ((h && h.r) || []).forEach(add);
    var st = stats();
    Object.keys(st.y).forEach(function (y) { var Y = st.y[y]; Object.keys(Y.i).forEach(function (k) { add(Y.i[k]); }); });
    return out;
  }
  var MIXES = { daily: ["mix.daily", "mix.dailySub"], repeat: ["mix.repeat", "mix.repeatSub"], rewind: ["mix.rewind", "mix.rewindSub"] };
  function mixList(id, seed, pool) {
    if (!MX) return [];
    pool = pool || mixPool();
    var h = (H && H.history()) || {}, now = Date.now();
    if (id === "daily") {
      var fresh = MX.daily(pool, h, likedMap(), now, 40), kd;
      if (!MX.keepDaily) return fresh;
      try { kd = MX.keepDaily(JSON.parse(localStorage.getItem(DAILY_KEY) || "null"), now, fresh, pool, 40); } catch (e) { kd = MX.keepDaily(null, now, fresh, pool, 40); }
      if (kd.save) { try { localStorage.setItem(DAILY_KEY, JSON.stringify(kd.save)); } catch (e) {} }
      return kd.list;
    }
    if (id === "repeat") return MX.onRepeat(pool, h, now, 30);
    if (id === "rewind") return MX.rewind(pool, h, now, 30);
    if (id === "radio" && seed) return MX.radio(playable(seed) || seed, pool, D().pls, h, likedMap(), now, 50);
    return [];
  }
  function recapYear() {
    var ys = MX ? MX.years(stats()) : [];
    return ys.length ? ys[0] : "";
  }
  function forYouSection(m) {
    if (!MX) return;
    var pool = mixPool(), row = el("div", "cards"), any = false;
    Object.keys(MIXES).forEach(function (id) {
      var list = mixList(id, null, pool);
      if (list.length < (id === "daily" ? 8 : 3)) return;
      any = true;
      var src = { kind: "mix", id: id, n: t(MIXES[id][0]) };
      row.appendChild(card(collage(list, ""), t(MIXES[id][0]), t(MIXES[id][1]), function () { openView({ kind: "mix", id: id }); },
        function () { playRows(list, -1, src, false); }));
    });
    var y = recapYear(), r = y && MX.recap(stats(), y);
    if (r && r.plays >= 10) {
      any = true;
      row.appendChild(card(cover("", "recap" + y, "", I.chart), t("recap.titleY", { y: y }), t("recap.title"), function () { openView({ kind: "recap", id: y }); }));
    }
    if (!any) return;
    section(m, t("home.forYou")).appendChild(row);
  }
  function renderMix(m, v) {
    var list = mixList(v.id, v.seed);
    var title = v.id === "radio" ? t("mix.radioOf", { s: (v.seed && v.seed.t) || "" }) : t((MIXES[v.id] || ["kind.mix"])[0]);
    var sub = v.id === "radio" ? t("mix.radioSub") : t((MIXES[v.id] || ["", "mix.empty"])[1]);
    var src = { kind: "mix", id: v.id === "radio" ? "radio|" + (v.seed ? v.seed.k : "") : v.id, n: title };
    var save = button(t("mix.save"), "icon-btn", function () {
      var refs = list.map(C.refOf).filter(Boolean), name = title;
      mutate(function (d, now) { return C.addPl(d, name, refs, now).data; });
      showToast(t("toast.mixSaved", { n: name }));
    }, I.plus);
    pageHead(m, collage(list, "big"), t("kind.mix"), title, el("div", "ph-sub dim", [sub, list.length ? nSongs(list.length) : ""].filter(Boolean).join(" · ")),
      list.length ? list : null, src, list.length ? [save] : null);
    if (!list.length) { m.appendChild(el("p", "empty", t("mix.empty"))); return; }
    m.appendChild(rowList(list, { src: src }));
  }
  function songRadio(r) {
    var seed = C.itemOf(playable(r) || r);
    if (r.g) seed.g = r.g;
    openView({ kind: "mix", id: "radio", seed: seed, n: r.t });
  }
  // Month names as they stand alone (Greek dates would give "Οκτωβρίου"):
  // "month.1" … "month.12" of the table.
  function monthName(i, long) {
    var n = i >= 0 && i < 12 ? t("month." + (i + 1)) : String(i + 1);
    return long ? n : n.slice(0, 3);
  }
  function renderRecap(m, v) {
    var st = stats(), ys = MX ? MX.years(st) : [], y = v.id && ys.indexOf(v.id) >= 0 ? v.id : ys[0];
    var r = y && MX.recap(st, y);
    m.appendChild(el("h1", "greet", t("recap.titleY", { y: y || new Date().getFullYear() })));
    m.appendChild(el("p", "dim small", t("recap.sub")));
    if (ys.length > 1) {
      var chips = el("div", "chips");
      ys.forEach(function (x) { var c = button(x, "chip" + (x === y ? " on" : ""), function () { view = { kind: "recap", id: x }; renderAll(); }); chips.appendChild(c); });
      m.appendChild(chips);
    }
    if (!r) { m.appendChild(el("p", "empty", t("recap.none"))); return; }
    var big = el("div", "rc-big");
    [[r.minutes, "recap.minutes"], [r.plays, "recap.plays"], [r.distinct, "recap.songs"]].forEach(function (x) {
      var b = el("div", "rc-num");
      b.appendChild(el("span", "rc-n", x[0].toLocaleString(loc())));
      b.appendChild(el("span", "dim small", t(x[1])));
      big.appendChild(b);
    });
    m.appendChild(big);
    if (r.topMonth >= 0) m.appendChild(el("p", "rc-line", t("recap.month", { m: monthName(r.topMonth, true) })));
    var rows = r.songs.map(function (s) { var x = shown(s.ref); return x ? Object.assign({}, x, { _ref: s.ref }) : Object.assign({ _missing: 1 }, s.ref); });
    var src = { kind: "recap", id: String(y), n: t("recap.titleY", { y: y }) };
    var sec = section(m, t("recap.topSongs"));
    sec.appendChild(rowList(rows, { src: src, numbers: true }));
    sec.appendChild(el("div", "dlg-btns")).appendChild(button(t("recap.save"), "txt-btn", function () {
      var name = t("recap.plName", { y: y });
      mutate(function (d, now) { return C.addPl(d, name, r.songs.map(function (s) { return s.ref; }), now).data; });
      showToast(t("toast.mixSaved", { n: name }));
    }));
    if (r.artists.length) {
      var sa = section(m, t("recap.topArtists"));
      var ol = el("ol", "rc-artists");
      r.artists.forEach(function (a) {
        var li = el("li", "");
        li.appendChild(artistLink(a.name, ""));
        li.appendChild(el("span", "dim small", " · " + a.n + " " + t("recap.plays")));
        ol.appendChild(li);
      });
      sa.appendChild(ol);
    }
    var sm = section(m, t("recap.months"));
    var bars = el("div", "rc-bars"), mx = Math.max.apply(null, r.months.concat([1]));
    r.months.forEach(function (n, i) {
      var col = el("div", "rc-col");
      col.title = monthName(i, true) + ": " + n;
      var bar = el("span", "rc-bar" + (i === r.topMonth ? " top" : ""));
      bar.style.height = Math.round(n / mx * 100) + "%";
      col.appendChild(el("span", "rc-bw")).appendChild(bar);
      col.appendChild(el("span", "dim small", monthName(i, false)));
      bars.appendChild(col);
    });
    sm.appendChild(bars);
  }

  // Spotify import: the user's own export (ZIP, Playlist*.json,
  // YourLibrary.json) or a CSV. Only songs Music can play are added;
  // nothing is sent anywhere unless the user asks to look online.
  var zipWait = null;
  function zipLib() {
    if (window.AtelierZip) return Promise.resolve(window.AtelierZip);
    if (zipWait) return zipWait;
    var ver = ((document.querySelector('script[src*="music.js"]') || {}).src || "").match(/\?v=[^"&]+/);
    zipWait = new Promise(function (res, rej) {
      var s = document.createElement("script");
      s.src = "../atelier/zip.js" + (ver ? ver[0] : "");
      s.onload = function () { if (window.AtelierZip) res(window.AtelierZip); else { zipWait = null; rej(new Error("zip")); } };
      s.onerror = function () { zipWait = null; rej(new Error("zip")); };
      document.head.appendChild(s);
    });
    return zipWait;
  }
  // [File] → Promise<[{ name, text }]>
  function exportTexts(files) {
    var out = [];
    return files.reduce(function (p, f) {
      return p.then(function () {
        if (/\.zip$/i.test(f.name)) {
          return Promise.all([zipLib(), f.arrayBuffer()]).then(function (r) {
            var z = r[0].open(new Uint8Array(r[1]));
            var names = z.names.filter(function (n) { return /(^|\/)(Playlist\d*|YourLibrary)\.json$/i.test(n); });
            return names.reduce(function (q, n) { return q.then(function () { return z.text(n, 64 * 1024 * 1024).then(function (tx) { out.push({ name: n, text: tx }); }); }); }, Promise.resolve());
          });
        }
        if (f.size > 64 * 1024 * 1024) return null;
        return f.text().then(function (tx) { out.push({ name: f.name, text: tx }); });
      });
    }, Promise.resolve()).then(function () { return out; });
  }
  function spotifyDlg() {
    if (!MX) return;
    var dlg = makeDialog("mu-spotify", "menu-dlg");
    dlg.appendChild(el("h2", "dlg-title", t("sp.title")));
    var body = el("div", "");
    body.appendChild(el("p", "small", t("sp.how")));
    body.appendChild(el("p", "dim small", t("sp.hint")));
    dlg.appendChild(body);
    var msg = el("p", "sv-msg small");
    dlg.appendChild(msg);
    var row = el("div", "dlg-btns");
    row.appendChild(button(t("close"), "txt-btn", function () { dlg.close(); }));
    var pick = button(t("sp.pick"), "txt-btn accent", function () {
      var inp = document.createElement("input");
      inp.type = "file"; inp.multiple = true; inp.accept = ".zip,.json,.csv,application/zip,application/json,text/csv";
      inp.style.display = "none";
      inp.addEventListener("change", function () {
        var files = [].slice.call(inp.files || []);
        inp.remove();
        if (!files.length) return;
        msg.className = "sv-msg small"; msg.textContent = t("sp.busy");
        pick.disabled = true;
        exportTexts(files).then(function (texts) {
          pick.disabled = false;
          spotifyImport(texts, dlg, body, msg);
        }, function () { pick.disabled = false; msg.className = "sv-msg small err"; msg.textContent = t("sp.zipErr"); });
      });
      document.body.appendChild(inp);
      inp.click();
    });
    row.appendChild(pick);
    dlg.appendChild(row);
    openDialog(dlg);
  }
  function spotifyImport(texts, dlg, body, msg) {
    var lists = [], liked = [];
    texts.forEach(function (x) { var r = MX.parseExport(x.name, x.text); if (r) { lists = lists.concat(r.lists); liked = liked.concat(r.liked); } });
    if (!lists.length && !liked.length) { msg.className = "sv-msg small err"; msg.textContent = t("sp.none"); return; }
    var match = MX.matcher(mixPool()), total = 0, found = 0, missing = [], made = 0, likes = 0;
    // Each list: { id (playlist made here) | like: true, miss: [entry] }
    var jobs = [];
    mutate(function (d, now) {
      lists.forEach(function (l) {
        var refs = [], miss = [];
        l.it.forEach(function (e) { total++; var x = match(e); if (x) { found++; refs.push(C.refOf(x)); } else miss.push(e); });
        var r = C.addPl(d, l.n, refs, now);
        d = r.data; made++;
        jobs.push({ id: r.id, n: l.n, miss: miss });
      });
      if (liked.length) {
        var lm = [];
        liked.forEach(function (e) { total++; var x = match(e); if (x) { found++; likes++; d = C.setLike(d, C.refOf(x), true, now); } else lm.push(e); });
        jobs.push({ like: true, n: t("sp.liked"), miss: lm });
      }
      return d;
    });
    jobs.forEach(function (j) { j.miss.forEach(function (e) { missing.push({ e: e, j: j }); }); });
    body.textContent = "";
    var sum = el("p", "", t("sp.done", { p: made, m: found, n: total }) + (likes ? " " + t("sp.likes", { n: likes }) : ""));
    body.appendChild(sum);
    msg.textContent = "";
    if (missing.length) {
      var det = el("details", "sp-miss");
      det.appendChild(el("summary", "", t("sp.missing", { n: missing.length })));
      var ul = el("ul", "small");
      missing.slice(0, 500).forEach(function (x) { ul.appendChild(el("li", "", (x.e.a ? x.e.a + " — " : "") + x.e.t + " · " + x.j.n)); });
      det.appendChild(ul);
      body.appendChild(det);
      var bt = el("div", "menu-col");
      bt.appendChild(button(t("sp.copy"), "", function () {
        copyText(missing.map(function (x) { return (x.e.a ? x.e.a + " — " : "") + x.e.t; }).join("\n"), function () { showToast(t("toast.copied")); });
      }));
      if ((openOn() && O.jmTracks) || svLib().length) {
        var on = button(t("sp.online"), "", function () { on.disabled = true; spotifyOnline(missing, msg); });
        bt.appendChild(on);
        bt.appendChild(el("p", "dim small", t("sp.onlineHint")));
      }
      body.appendChild(bt);
    }
    renderKeepScroll();
  }
  // The songs not found here, looked up one by one (at most 200) on
  // the user's servers, then Jamendo; only exact matches are added.
  function spotifyOnline(missing, msg) {
    var todo = missing.slice(0, 200), n = todo.length, added = 0;
    msg.className = "sv-msg small";
    var look = function (e) {
      var q = e.t + (e.a ? " " + e.a : "");
      var srcs = svLib().map(function (x) { return function () { return SV.call(x.id, "search", q).then(function (r) { return r.songs || []; }); }; });
      if (openOn() && O.jmTracks) srcs.push(function () { return O.jmTracks({ q: q }).then(function (r) { return r.tracks || []; }); });
      return srcs.reduce(function (p, f) {
        return p.then(function (hit) {
          if (hit) return hit;
          return f().then(function (list) { return MX.matcher(list)(e); }, function () { return null; });
        });
      }, Promise.resolve(null));
    };
    todo.reduce(function (p, x, i) {
      return p.then(function () {
        msg.textContent = t("sp.looking", { d: i + 1, n: n });
        return look(x.e).then(function (hit) {
          if (!hit) return;
          added++;
          var ref = C.refOf(hit);
          mutate(function (d, now) { return x.j.like ? C.setLike(d, ref, true, now) : C.addToPl(d, x.j.id, [ref], now); });
        });
      });
    }, Promise.resolve()).then(function () { msg.textContent = t("sp.found", { n: added }); renderKeepScroll(); });
  }

  // Covers from MusicBrainz + the Cover Art Archive for albums on this
  // device that have none (only on a tap; album and artist names only).
  var MB_GAP = 1100;          // MusicBrainz asks for one request a second
  function findCover(al) {
    var u = MX.mbUrl(al.n, al.a);
    if (!u) return Promise.resolve(false);
    return fetch(u, { credentials: "omit", referrerPolicy: "no-referrer", headers: { Accept: "application/json" } }).then(function (r) {
      if (!r.ok) throw new Error("http");
      return r.json();
    }).then(function (j) {
      var pick = MX.mbPick(j, al.n, al.a);
      if (!pick) return false;
      return fetch(MX.caaUrl(pick.id), { credentials: "omit", referrerPolicy: "no-referrer" }).then(function (r) {
        if (!r.ok) return false;
        return r.blob().then(function (b) { return b.size && b.size < 20e6 ? LIB.setAlbumArt(al.list, b, pick.year) : false; });
      });
    }).catch(function () { return false; });
  }
  var coverBusy = false;
  function findCovers(list) {
    if (coverBusy || !MX) return;
    var todo = list.filter(function (a) { return !a.art && a.n; });
    if (!todo.length) { showToast(t("cv.all")); return; }
    coverBusy = true;
    var n = 0;
    todo.reduce(function (p, al, i) {
      return p.then(function () {
        if (todo.length > 1) localToast(t("cv.busy", { d: i + 1, n: todo.length }));
        return findCover(al).then(function (ok) { if (ok) n++; return new Promise(function (r) { setTimeout(r, MB_GAP); }); });
      });
    }, Promise.resolve()).then(function () {
      coverBusy = false;
      return loadIndex();
    }).then(function () {
      renderKeepScroll();
      showToast(todo.length === 1 ? t(n ? "cv.one" : "cv.notOne") : n ? t("cv.done", { n: n }) : t("cv.none"));
    });
  }
  function albumMenu(al) {
    var items = [[t("m.shelf"), function () { toShelf(al.n, al.a, al.y); }],
      [t("m.share"), function () { shareList(al.n, "al", al.a, "", al.list, ""); }]];
    if (!al.art && MX) items.push([t("m.cover"), function () { findCovers([al]); }]);
    menuDlg(items, al.n, al.a);
  }
  // Other apps: Media Shelf (a new album entry, nothing saved until
  // Save there) and Montage (a song file on the orOS disk).
  function toShelf(title, by, year) {
    openApp("shelf", { asNew: { kind: "album", title: title || "", by: by || "", year: year || 0, status: "listening" } });
  }
  // Open-catalogue songs that may be saved and changed (no "ND").
  function montageOk(r) { return !!(r && (r.p || (isOpen(r) && r.off === 1 && r.li && !/(-nd|^lma)/.test(r.li)))); }
  function toMontage(r) {
    if (r.p) { openApp("montage", { openFile: r.p }); return; }
    var F = LIB.fs();
    if (!F || !montageOk(r)) return;
    var got = ST.getOff(r.k).then(function (b) {
      return b || fetch(r.u, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" }).then(function (res) { if (!res.ok) throw new Error("http"); return res.blob(); });
    });
    got.then(function (b) {
      if (!b || !b.size || b.size > 300e6 || /^text\//i.test(b.type || "")) throw new Error("type");
      var ext = /ogg/i.test(b.type) ? ".ogg" : /flac/i.test(b.type) ? ".flac" : /wav/i.test(b.type) ? ".wav" : /mp4|m4a|aac/i.test(b.type) ? ".m4a" : ".mp3";
      var dir = LIB.ROOT + "/Free music", name = ((r.a ? r.a + " - " : "") + r.t).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "song";
      var p = dir + "/" + name + ext;
      return F.mkdir(dir).then(function () { return F.write(p, b); }).then(function () {
        copyText(O.credit(r, LANG), function () {});
        showToast(t("toast.montage"));
        openApp("montage", { openFile: p });
      });
    }).catch(function () { showToast(t("toast.montageFail")); });
  }

  // Lyric Sync: time this song's lyrics. The song stays where it is;
  // the lyrics it already has (the .lrc next to it, else its tags) go
  // along, and Lyric Sync saves the .lrc back next to it.
  function toLyricSync(r) {
    if (!r || !r.p) return;
    LIB.lrcFor(r.p).then(function (x) { return x || LIB.tagLyrics(r.p); }).catch(function () { return ""; }).then(function (ly) {
      openApp("lyricsync", { musicPath: r.p, title: r.t || "", artist: r.a || "", album: r.al || "", lyrics: String(ly || "").slice(0, 200000) });
    });
  }

  // Paths in the queue follow renamed/moved files (same song key).
  function relinkQueue() {
    if (!H || typeof H.relink !== "function") return;
    H.relink(function (it) {
      if (!it || !it.p) return it;
      if (byPath[it.p]) return it;
      var r = resolve(it);
      return r ? C.itemOf(r) : null;
    });
  }
  function paintScan() {
    var box = $("scan-line");
    if (!box) return;
    box.hidden = !scanState.busy || !scanState.n;
    box.textContent = t("scan.busy", { d: scanState.d, n: scanState.n });
  }
  // Covers: object URLs per art id, made once.
  var artUrls = {}, artWait = {};
  function artUrl(id) {
    if (!id) return Promise.resolve("");
    if (artUrls[id]) return Promise.resolve(artUrls[id]);
    if (artWait[id]) return artWait[id];
    artWait[id] = ST.getArt(id).then(function (b) { var u = b ? URL.createObjectURL(b) : ""; artUrls[id] = u; delete artWait[id]; return u; },
      function () { delete artWait[id]; return ""; });
    return artWait[id];
  }
  window.addEventListener("pagehide", function () { Object.keys(artUrls).forEach(function (k) { try { URL.revokeObjectURL(artUrls[k]); } catch (e) {} }); });
  // A square cover: the picture, else a colour from the name + a note.
  function cover(artId, seed, cls, icon) {
    var box = el("span", "cover " + (cls || ""));
    var hue = parseInt(C.hash(C.fold(seed || "")).slice(0, 4), 36) % 360;
    box.style.setProperty("--hue", hue);
    box.innerHTML = icon || I.note;           // constant markup
    if (artId && /^https?:\/\//i.test(artId)) {
      // A cover of an open catalogue, straight from the source.
      var im = el("img");
      im.alt = ""; im.decoding = "async"; im.loading = "lazy"; im.referrerPolicy = "no-referrer";
      im.addEventListener("error", function () { im.remove(); box.classList.remove("has-img"); box.innerHTML = icon || I.note; });
      im.src = artId;
      box.textContent = "";
      box.appendChild(im);
      box.classList.add("has-img");
      return box;
    }
    if (artId) artUrl(artId).then(function (u) {
      if (!u) return;
      var img = el("img");
      img.alt = ""; img.decoding = "async"; img.src = u;
      box.textContent = "";
      box.appendChild(img);
      box.classList.add("has-img");
    });
    return box;
  }
  function collage(list, cls) {
    var arts = [];
    list.forEach(function (r) { if (r && r.art && arts.indexOf(r.art) < 0) arts.push(r.art); });
    if (arts.length < 4) return cover(arts[0] || "", list.length ? list[0].al || list[0].t : "pl", cls);
    var box = el("span", "cover collage " + (cls || ""));
    arts.slice(0, 4).forEach(function (a) { box.appendChild(cover(a, a, "")); });
    return box;
  }

  // ---------- 3e. Artists worldwide (artists.js, wave 6a) ----------
  // A page for any artist from MusicBrainz, Wikidata and Wikipedia,
  // only while Settings › "Artist pages online" is on. Songs on these
  // pages play only when they are free to play here: this device, my
  // servers, the open catalogues. The rest links out.
  var A = window.OrosMusicArtists || null;
  var MB_NAME = "MusicBrainz";
  function years(b, e, ended) { return b ? (e ? b + "–" + e : ended ? String(b) + "–" : String(b)) : ""; }
  function regionName(cc) {
    if (!cc) return "";
    try { return new Intl.DisplayNames([loc()], { type: "region" }).of(cc) || cc; } catch (e) { return cc; }
  }
  function mbSub(a) {
    var ty = a.ty && STRINGS.en["mb.ty." + a.ty.toLowerCase()] ? t("mb.ty." + a.ty.toLowerCase()) : "";
    return [a.dis || ty, a.cc ? regionName(a.cc) : a.area, years(a.b, a.e, a.ended)].filter(Boolean).join(" · ");
  }
  function mbArtistCard(a) {
    return card(cover(a.im || "", a.n, "round", I.user), a.ln || a.n, mbSub(a) || t("kind.artist"), function () { openView({ kind: "mba", id: a.id, n: a.ln || a.n }); });
  }
  function followCard(f) {
    return card(cover(f.im || "", f.n, "round", I.user), f.n, t("kind.artist"), function () { openView({ kind: "mba", id: f.k, n: f.n }); });
  }
  function followSection(m) {
    var fl = A ? C.followed(D(), LANG) : [];
    if (!fl.length) return;
    var s = section(m, t("mb.yours"));
    var row = el("div", "cards");
    fl.slice(0, 30).forEach(function (f) { row.appendChild(followCard(f)); });
    s.appendChild(row);
  }
  // "Turn on" in place of a section while the switch is off.
  function mbOffNote(box) {
    var p = el("div", "o-note");
    p.appendChild(el("span", "dim small", t("mb.offNote")));
    p.appendChild(button(t("mb.turnOn"), "pill small-pill", function () { prefs.mb = true; savePrefs(); renderKeepScroll(); }));
    box.appendChild(p);
  }
  // Search: "Artists worldwide".
  function mbResults(box, q) {
    var sec = section(box, t("mb.title"));
    if (!prefs.mb) { mbOffNote(sec); return; }
    if (onlineQ !== q) { sec.appendChild(el("p", "dim small o-note", t("o.wait"))); return; }
    var k = "mb|s|" + q, f = feed(k, function () { return A.search(q, LANG).then(function (l) { return { list: l, more: false }; }); });
    if (f.list.length) { var row = el("div", "cards"); f.list.forEach(function (a) { row.appendChild(mbArtistCard(a)); }); sec.appendChild(row); }
    feedStatus(sec, k, MB_NAME, true);
  }
  // A local or free artist's name -> its worldwide page (the exact
  // name only), else Search with the name typed in.
  function findArtist(name) {
    if (!name) return;
    if (!prefs.mb) { prefs.mb = true; savePrefs(); }
    A.search(name, LANG).then(function (l) {
      var hit = l.filter(function (a) { return A.sameArtist(a.n, name) || (a.ln && A.sameArtist(a.ln, name)); })[0];
      if (hit) { openView({ kind: "mba", id: hit.id, n: hit.ln || hit.n }); return; }
      searchQ = name; onlineQ = name;
      setTab("search");
    }, function (e) { showToast(errText(e && e.code, MB_NAME)); });
  }
  // Loading / error for a feed that carries one answer (no list).
  function oneStatus(box, key, s) {
    var f = feeds[key];
    if (!f) return true;
    if (f.busy) { box.appendChild(el("p", "dim small o-note", t("o.loading"))); return true; }
    if (f.err) {
      var p = el("div", "o-note o-err");
      p.appendChild(el("span", "dim small", errText(f.err, s)));
      if (f.err !== "closed") p.appendChild(button(t("o.retry"), "pill small-pill", function () { f.more = true; feedMore(key); renderKeepScroll(); }));
      box.appendChild(p);
      return true;
    }
    return !f.extra;
  }
  function fOne(fn) { return function () { return fn().then(function (r) { return { list: [], more: false, extra: r }; }); }; }
  // Songs of this artist that play here, from every place Music knows
  // (feeds start on the first look and stay while the app is open).
  // names = the artist's names (MusicBrainz name, local name).
  function mbPool(names) {
    var name = names[0], out = [], seen = {}, busy = false, albums = [];
    var add = function (list) {
      A.byArtist(list, names).forEach(function (r) { var id = r.k; if (id && !seen[id]) { seen[id] = 1; out.push(r); } });
    };
    add(tracks);
    if (SV) svLib().slice(0, 5).forEach(function (x) {
      var f = feed("sv|" + x.id + "|s|" + name, fSv(x.id, "search", name));
      add(f.list); busy = busy || f.busy;
    });
    if (openOn()) {
      var fj = feed("mb|jm|" + name, fJm({ q: name })), fo = feed("mb|ov|" + name, fOv({ creator: name }));
      var fw = feed("mb|wc|" + name, fOv({ q: name, source: "wikimedia_audio" }));
      var fi = feed("mb|ia|" + name, fIa({ creator: name }));
      add(fj.list); add(fo.list);
      // Commons: performances of a composer's works name the composer in the title.
      var nk = A.nameKey(name);
      fw.list.forEach(function (r) { if ((A.sameArtist(r.a, name) || (nk.length >= 4 && A.nameKey(r.t).indexOf(nk) >= 0)) && !seen[r.k]) { seen[r.k] = 1; out.push(r); } });
      albums = fi.list.filter(function (a) { return names.some(function (n) { return A.sameArtist(a.a, n); }); });
      busy = busy || fj.busy || fo.busy || fw.busy || fi.busy;
    }
    return { songs: out, albums: albums, busy: busy };
  }
  var LINK_KIND = { home: "mb.l.home", listen: "mb.l.listen", buy: "mb.l.buy", info: "mb.l.info" };
  function linkLabel(l) { return l.k === "home" ? t("mb.l.home") : t(LINK_KIND[l.k] || "mb.l.info", { s: l.n }); }
  function linkItems(links) { return (links || []).map(function (l) { return [linkLabel(l), function () { openExt(l.u); }]; }); }
  function extDlg(r) {
    var items = linkItems((r._ln || []).filter(function (l) { return l.k !== "info"; }));
    if (r.rid) items.push([t("mb.l.mb"), function () { openExt("https://musicbrainz.org/recording/" + r.rid); }]);
    menuDlg(items, r.t, t("mb.notFreeLong"));
  }
  // A track that does not play here: no like, no queue, links only.
  function mbRow(r, i) {
    var li = el("li", "row missing mb-row");
    var main = el("button", "row-main");
    main.type = "button";
    main.appendChild(el("span", "row-n dim", String(r.n || i + 1)));
    var tx = el("span", "row-text");
    tx.appendChild(el("span", "row-t", r.t || "?"));
    tx.appendChild(el("span", "row-s dim", t("mb.notFree")));
    main.appendChild(tx);
    main.addEventListener("click", function () { extDlg(r); });
    li.appendChild(main);
    li.appendChild(el("span", "row-d dim", r.d ? C.fmtTime(r.d) : ""));
    li.appendChild(button(t("mb.listenFull"), "icon-btn", function () { extDlg(r); }, I.globe));
    return li;
  }
  function chipLinks(box, links) {
    var row = el("div", "chips wrap");
    links.forEach(function (l) { row.appendChild(button(linkLabel(l), "chip", function () { openExt(l.u); })); });
    box.appendChild(row);
  }
  // ---------- Bandcamp / SoundCloud through MusicBrainz (MU-EMB2) ----------
  // The artist page: "On Bandcamp" (releases whose Bandcamp album page
  // MusicBrainz knows) and "On SoundCloud" (the artist's own page).
  // Nothing goes to Bandcamp or SoundCloud before a tap; with the
  // players off, the shelves offer to turn them on.
  function embedShelves(m, a, name) {
    var sc = A.scOf(a.links), bcAny = a.links.some(function (l) { return l.n === "Bandcamp"; });
    if (!sc && !bcAny) return;
    if (!prefs.emb) {
      m.appendChild(el("h2", "sub-h", t("em.tagBtn")));
      var p = el("div", "o-note");
      p.appendChild(el("span", "dim small", t("em.offNote")));
      p.appendChild(button(t("em.turnOn0"), "pill small-pill", function () { prefs.emb = true; savePrefs(); renderKeepScroll(); }));
      m.appendChild(p);
      return;
    }
    if (bcAny) {
      var k = "mbbc|" + a.id, f = feed(k, fOne(function () { return A.onBandcamp(a.id); }));
      var list = f.extra || [];
      m.appendChild(el("h2", "sub-h", t("em.onBc")));
      if (list.length) {
        var cb = el("div", "cards");
        list.slice(0, 60).forEach(function (x) {
          cb.appendChild(card(cover(x.cv, x.t, ""), x.t, [t("em.bc"), x.y].filter(Boolean).join(" · "), function () { embedOpen(x.u); }));
        });
        m.appendChild(cb);
      } else if (oneStatus(m, k, MB_NAME) && f.extra) m.appendChild(el("p", "dim small o-note", t("em.bcNone", { n: name })));
    }
    if (sc) {
      m.appendChild(el("h2", "sub-h", t("em.onSc")));
      var row = el("div", "menu-col");
      row.appendChild(button(t("em.scPlay", { n: name }), "", function () { embedOpen(sc); }));
      m.appendChild(row);
    }
  }
  // MU-YT2 / MU-SP1: the artist's YouTube channel (its uploads) and
  // Spotify page, from MusicBrainz. Nothing is asked of YouTube or
  // Spotify before a tap; a tap with the player off offers to turn it on.
  function ytSpShelves(m, a, name) {
    var sp = A.spOf ? A.spOf(a.links) : "";
    if (a.yt) {
      m.appendChild(el("h2", "sub-h", t("em.onYt")));
      m.appendChild(el("div", "menu-col")).appendChild(button(t("em.ytPlay", { n: name }), "", function () { embedOpen(a.yt); }));
    }
    if (sp) {
      m.appendChild(el("h2", "sub-h", t("em.onSp")));
      m.appendChild(el("div", "menu-col")).appendChild(button(t("em.spPlay", { n: name }), "", function () { embedOpen(sp); }));
    }
    // MU-DZ: Deezer is asked only on a tap, for an artist of this exact name.
    if (emOn("dz")) {
      m.appendChild(el("h2", "sub-h", t("em.onDz")));
      m.appendChild(el("div", "menu-col")).appendChild(button(t("em.dzPlay", { n: name }), "", function () {
        showToast(t("em.busy"));
        emFetch(C.dzSearchUrl(name, "artist"), "application/json").then(function (txt) {
          var hit = C.dzSearchParse(JSON.parse(txt)).filter(function (x) { return C.sameName(x.t, name); })[0];
          if (hit) embedPlay(hit); else showToast(t("em.dzNone", { n: name }));
        }).then(null, function () { showToast(t("em.fail")); });
      }));
    }
  }
  // A genre (MusicBrainz tag): its artists, each marked once its links
  // are read (one MusicBrainz request a second, the first 12 only).
  var emLinks = {}, emBusy = false;
  function emCheck(list) {
    if (emBusy) return;
    var todo = list.filter(function (a) { return !emLinks[a.id]; }).slice(0, 12);
    if (!todo.length) return;
    emBusy = true;
    var next = function () {
      var a = todo.shift();
      if (!a) { emBusy = false; return; }
      A.embedLinks(a.id).then(function (x) { emLinks[a.id] = x; }, function () { emLinks[a.id] = { bc: false, sc: "", err: 1 }; })
        .then(function () { if (view && view.kind === "mbtag") renderKeepScroll(); next(); });
    };
    next();
  }
  function renderMbTag(m, v) {
    var name = v.n || v.id;
    pageHead(m, cover("", name, "big", I.globe), t("kind.genre") + " · " + MB_NAME, name, el("div", "ph-sub dim", t("em.tagSub")), null, null);
    if (!prefs.mb) { mbOffNote(m); return; }
    var k = "mbt|" + v.id, f = feed(k, fOne(function () { return A.byTag(v.id, LANG); }));
    var list = f.extra || [];
    if (!list.length) { if (!oneStatus(m, k, MB_NAME)) m.appendChild(el("p", "dim small o-note", t("o.none"))); return; }
    if (!prefs.emb) {
      var p = el("div", "o-note");
      p.appendChild(el("span", "dim small", t("em.offNote")));
      p.appendChild(button(t("em.turnOn0"), "pill small-pill", function () { prefs.emb = true; savePrefs(); renderKeepScroll(); }));
      m.appendChild(p);
    } else emCheck(list);
    var with1 = [], rest = [];
    list.forEach(function (a) { var x = emLinks[a.id]; ((x && (x.bc || x.sc)) ? with1 : rest).push(a); });
    var g = el("div", "grid");
    with1.concat(rest).forEach(function (a) {
      var x = emLinks[a.id], c = mbArtistCard(a);
      if (x && (x.bc || x.sc)) {
        var sub = c.querySelector(".card-s");
        var badge = el("span", "lic lic-free", [x.bc ? t("em.bc") : "", x.sc ? t("em.sc") : ""].filter(Boolean).join(" · "));
        if (sub) sub.insertBefore(badge, sub.firstChild); else c.querySelector(".card-main").appendChild(badge);
      }
      g.appendChild(c);
    });
    m.appendChild(g);
    if (prefs.emb && list.some(function (a, i) { return i < 12 && !emLinks[a.id]; })) m.appendChild(el("p", "dim small o-note", t("em.checking")));
  }
  function renderMb(m, v) {
    if (!A.mbId(v.id)) { m.appendChild(el("p", "empty", t("lib.empty"))); return; }
    if (!prefs.mb) {
      pageHead(m, cover("", v.n || "", "big round", I.user), t("kind.artist"), v.n || MB_NAME, null, null, null);
      mbOffNote(m);
      return;
    }
    if (v.kind === "mbr") { renderMbAlbum(m, v); return; }
    var k = "mba|" + v.id, f = feed(k, fOne(function () { return A.artist(v.id, LANG); }));
    var x = f.extra, a = x && x.a, w = x && x.w;
    var name = (a && (a.ln || a.n)) || v.n || "?";
    var src = { kind: "mba", id: v.id, n: name };
    if (!a) {
      pageHead(m, cover("", name, "big round", I.user), t("kind.artist") + " · " + MB_NAME, name, null, null, src);
      oneStatus(m, k, MB_NAME);
      return;
    }
    var names = [a.n].concat(a.ln ? [a.ln] : []);
    var pool = mbPool(names);
    var img = w && w.im || "";
    var fol = C.isFollowed(D(), a.id);
    if (v.radio && !v._r) { v._r = 1; setTimeout(function () { artistRadio(a, name, names); }, 0); }
    var extra = [
      button(t("mb.radio"), "icon-btn", function () { artistRadio(a, name, names); }, I.rss),
      button(fol ? t("mb.following") : t("mb.follow"), "pill" + (fol ? " on" : ""), function () {
        mutate(function (d, now) { return C.setFollow(d, { id: a.id, n: name, im: img }, !fol, now); });
        showToast(fol ? t("mb.unfollowed", { n: name }) : t("mb.followed", { n: name }));
        renderKeepScroll();
      }),
      button(t("more"), "icon-btn", function () {
        var items = linkItems(a.links);
        items.push([t("mb.l.mb"), function () { openExt("https://musicbrainz.org/artist/" + a.id); }]);
        if (w && w.pg) items.push([t("mb.l.wiki"), function () { openExt(w.pg); }]);
        menuDlg(items, name, mbSub(a));
      }, I.more)
    ];
    var sub = el("div", "ph-sub dim", mbSub(a));
    pageHead(m, cover(img, name, "big round", I.user), t("kind.artist") + " · " + MB_NAME, name, sub, pool.songs.length ? pool.songs : null, src, extra);
    if (a.g.length) {
      var gc = el("div", "chips wrap");
      // MU-EMB2: a genre opens the MusicBrainz artists with that tag.
      a.g.forEach(function (g) { gc.appendChild(button(g, "chip", function () { openView({ kind: "mbtag", id: g, n: g }); })); });
      m.appendChild(gc);
    }
    if (w && w.x) {
      var bio = el("div", "mb-bio");
      var px = el("p", "bio-x clamp", w.x);
      bio.appendChild(px);
      var brow = el("div", "o-note");
      brow.appendChild(button(t("mb.more"), "pill small-pill", function () { var on = px.classList.toggle("clamp"); this.textContent = on ? t("mb.more") : t("mb.less"); }));
      if (w.pg) brow.appendChild(button(t("mb.fromWiki"), "link dim small", function () { openExt(w.pg); }));
      bio.appendChild(brow);
      m.appendChild(bio);
    }
    // Free to play here.
    m.appendChild(el("h2", "sub-h", t("mb.free")));
    if (pool.songs.length) m.appendChild(rowList(pool.songs.slice(0, 40), { src: src }));
    if (pool.albums.length) {
      m.appendChild(el("h3", "sub-h", t("mb.freeAlbums")));
      var ca = el("div", "cards");
      pool.albums.forEach(function (al) { ca.appendChild(oAlbumCard(al)); });
      m.appendChild(ca);
    }
    if (pool.busy) m.appendChild(el("p", "dim small o-note", t("o.loading")));
    else if (!pool.songs.length && !pool.albums.length) m.appendChild(el("p", "dim small o-note", t(openOn() ? "mb.noneFree" : "mb.noneFreeOff", { n: name })));
    embedShelves(m, a, name);
    ytSpShelves(m, a, name);
    var full = a.links.filter(function (l) { return l.k !== "info"; });
    if (full.length) { m.appendChild(el("h2", "sub-h", t("mb.listenFull"))); chipLinks(m, full); }
    // Members / member of.
    [["mem", "mb.members"], ["grp", "mb.groups"]].forEach(function (p) {
      var list = a[p[0]];
      if (!list || !list.length) return;
      m.appendChild(el("h2", "sub-h", t(p[1])));
      var row = el("div", "chips wrap");
      list.forEach(function (x) {
        var label = x.n + (x.b ? " (" + years(x.b, x.e, x.past) + ")" : "");
        row.appendChild(button(label, "chip" + (x.past ? " past" : ""), function () { openView({ kind: "mba", id: x.id, n: x.n }); }));
      });
      m.appendChild(row);
    });
    // Fans also like (ListenBrainz) + stations of the genre (Radio).
    var ks = "mbs|" + a.id, fs = feed(ks, fOne(function () { return A.similar(a.id); }));
    if (fs.extra && fs.extra.length) {
      m.appendChild(el("h2", "sub-h", t("mb.similar")));
      var rs = el("div", "cards");
      fs.extra.slice(0, 16).forEach(function (x) { rs.appendChild(mbArtistCard(x)); });
      m.appendChild(rs);
    }
    if (a.g.length) {
      var rg = el("div", "o-note");
      rg.appendChild(button(t("mb.stations", { g: a.g[0] }), "pill small-pill", function () { openApp("radio", { tag: a.g[0] }); }));
      m.appendChild(rg);
    }
    // Discography.
    var kg = "mbg|" + a.id, fg = feed(kg, fOne(function () { return A.groups(a.id); }));
    if (fg.extra) {
      A.shelves(fg.extra).forEach(function (s) {
        m.appendChild(el("h2", "sub-h", t("mb.sh." + s.k)));
        var row = el("div", "cards");
        s.list.slice(0, s.k === "other" ? 30 : 120).forEach(function (g) {
          row.appendChild(card(cover(A.caa(g.id), g.n, ""), g.n, g.y ? String(g.y) : "", function () { openView({ kind: "mbr", id: g.id, n: g.n, a: name, ai: a.id }); }));
        });
        m.appendChild(row);
      });
      if (!fg.extra.length) m.appendChild(el("p", "dim small o-note", t("o.none")));
    } else { m.appendChild(el("h2", "sub-h", t("mb.disc"))); oneStatus(m, kg, MB_NAME); }
    var cr = el("p", "dim small mb-credit", t("mb.credit"));
    m.appendChild(cr);
  }
  // Discover (wave 6c): ListenBrainz world charts and fresh releases,
  // new releases of the artists I follow. Home only, while the
  // switch is on.
  function freshCard(r) {
    // The release's own cover (ListenBrainz names it) is kept for the
    // album page: a new release group often has no cover of its own yet.
    return card(cover(r.art || A.caa(r.id), r.n, ""), r.n, [r.a, r.d].filter(Boolean).join(" · "), function () { openView({ kind: "mbr", id: r.id, n: r.n, a: r.a, ai: r.ai, art: r.art || "" }); });
  }
  function discoverSection(m) {
    if (!A || !O || !prefs.mb) return;
    var kf = "lb|fresh", ff = feed(kf, fOne(function () { return A.fresh(14); }));
    var kt = "lb|top", ft = feed(kt, fOne(function () { return A.topArtists("week"); }));
    var fol = {};
    C.followed(D(), LANG).forEach(function (f) { fol[f.k] = 1; });
    var mine = (ff.extra || []).filter(function (r) { return (r.all || [r.ai]).some(function (id) { return fol[id]; }); });
    if (mine.length) {
      var s0 = section(m, t("mb.newFollow"));
      var r0 = el("div", "cards"); mine.slice(0, 20).forEach(function (r) { r0.appendChild(freshCard(r)); }); s0.appendChild(r0);
    }
    var s1 = section(m, t("mb.top"));
    s1.appendChild(el("p", "dim small sec-note", t("mb.topSub")));
    if (ft.extra && ft.extra.length) {
      var r1 = el("div", "cards"); ft.extra.slice(0, 20).forEach(function (a) { r1.appendChild(mbArtistCard(a)); }); s1.appendChild(r1);
    } else oneStatus(s1, kt, "ListenBrainz");
    var s2 = section(m, t("mb.fresh"));
    if (ff.extra && ff.extra.length) {
      var r2 = el("div", "cards"); ff.extra.slice(0, 24).forEach(function (r) { r2.appendChild(freshCard(r)); }); s2.appendChild(r2);
    } else oneStatus(s2, kf, "ListenBrainz");
  }
  // Free songs of one artist by name (this device, open catalogues).
  function freeOf(name) {
    var local = A.byArtist(tracks, [name]);
    if (!openOn()) return Promise.resolve(local);
    var safe = function (p) { return p.then(function (r) { return r.tracks || []; }, function () { return []; }); };
    return Promise.all([safe(O.jmTracks({ q: name })), safe(O.ovSearch({ creator: name }))]).then(function (l) {
      return local.concat(A.byArtist(l[0].concat(l[1]), [name]));
    });
  }
  // Artist radio: this artist's free songs and those of the artists
  // fans also like (up to six), shuffled. Only songs that play here.
  var radioBusy = false;
  function artistRadio(a, name, names) {
    if (radioBusy) return;
    radioBusy = true;
    showToast(t("mb.radioBusy"));
    var base = mbPool(names).songs.slice(0, 25);
    A.similar(a.id).catch(function () { return []; }).then(function (sim) {
      return Promise.all(sim.slice(0, 6).map(function (x) { return freeOf(x.n).then(function (l) { return l.slice(0, 10); }); }));
    }).then(function (lists) {
      radioBusy = false;
      var seen = {}, out = [];
      [base].concat(lists).forEach(function (l) { l.forEach(function (r) { if (r && r.k && !seen[r.k]) { seen[r.k] = 1; out.push(r); } }); });
      if (!out.length) { showToast(t("mb.radioNone", { n: name })); return; }
      playRows(out, -1, { kind: "mbradio", id: a.id, n: t("mb.radioOf", { n: name }) }, true);
    }, function () { radioBusy = false; showToast(t("mb.radioNone", { n: name })); });
  }
  function renderMbAlbum(m, v) {
    var k = "mbr|" + v.id, f = feed(k, fOne(function () { return A.album(v.id); }));
    var r = f.extra;
    var name = v.a || (r && r.a) || "";
    var relArt = typeof v.art === "string" && /^https:\/\/coverartarchive\.org\/release\/[0-9a-f-]{36}\/front-250$/.test(v.art) ? v.art.replace(/250$/, "500") : "";
    var art = cover(relArt || A.caa(v.id, 500), (r && r.n) || v.n || "", "big");
    var src = { kind: "mbr", id: v.id, n: (r && r.n) || v.n || "" };
    if (!r) {
      pageHead(m, art, t("kind.album") + " · " + MB_NAME, v.n || "?", null, null, src);
      oneStatus(m, k, MB_NAME);
      return;
    }
    var fa = v.ai ? feeds["mba|" + v.ai] : null;
    var ax = fa && fa.extra && fa.extra.a;
    var names = ax ? [ax.n].concat(ax.ln ? [ax.ln] : []) : [name];
    var pool = mbPool(names);
    var rows = A.matchTracks(r.tracks, pool.songs).map(function (x) {
      if (!x._mb) return x;
      var loc0 = resolve(x);
      if (loc0) return Object.assign({}, loc0, { n: x.n });
      x._ln = ax ? ax.links : [];
      return x;
    });
    var nFree = rows.filter(function (x) { return !x._mb; }).length;
    var sub = el("div", "ph-sub");
    if (name) {
      var al = el("button", "link", name);
      al.type = "button";
      al.addEventListener("click", function () { if (v.ai) openView({ kind: "mba", id: v.ai, n: name }); });
      sub.appendChild(al);
    }
    sub.appendChild(el("span", "dim", [r.y || "", nSongs(rows.length), t("mb.nFree", { n: nFree })].filter(Boolean).join(" · ")));
    var extra = [];
    if (nFree) extra.push(button(t("m.addPl"), "icon-btn", function () { addToPlaylist(rows.filter(function (x) { return !x._mb; }).map(function (x) { return C.normRef(C.refOf(x)); }).filter(Boolean)); }, I.plus));
    extra.push(button(t("more"), "icon-btn", function () {
      var items = [[t("m.shelf"), function () { toShelf(r.n, name, r.y); }]];
      items.push([t("mb.l.mb"), function () { openExt("https://musicbrainz.org/release-group/" + v.id); }]);
      menuDlg(items.concat(linkItems(ax ? ax.links.filter(function (l) { return l.k !== "info"; }) : [])), r.n, name);
    }, I.more));
    pageHead(m, art, t("kind.album") + " · " + MB_NAME, r.n, sub, nFree ? rows : null, src, extra);
    m.appendChild(rowList(rows, { src: src, numbers: true, noArt: true, noAlbum: true }));
    if (pool.busy) m.appendChild(el("p", "dim small o-note", t("o.loading")));
    else if (!nFree) m.appendChild(el("p", "dim small o-note", t("mb.albumNone")));
    m.appendChild(el("p", "dim small mb-credit", t("mb.creditAlbum")));
  }

  // ---------- 3f. ListenBrainz with my own account (lb.js, wave 6d) ----------
  var LB = window.OrosMusicLB || null;
  function lbErr(e) {
    var c = e && e.code;
    return c === "format" ? t("lb.errFormat") : c === "token" ? t("lb.errToken") : c === "busy" ? t("o.busy", { s: "ListenBrainz" }) : t("o.err", { s: "ListenBrainz" });
  }
  function lbDlg() {
    if (!LB) return;
    var dlg = makeDialog("mu-lb", "menu-dlg");
    dlg.appendChild(el("h2", "dlg-title", "ListenBrainz"));
    var p = LB.prefs();
    if (!p) {
      dlg.appendChild(el("p", "dim small", t("lb.intro")));
      var form = el("form", "");
      form.method = "dialog";
      var lab = el("label", "field");
      lab.appendChild(el("span", "dim small", t("lb.token")));
      var inp = el("input");
      inp.type = "password"; inp.autocomplete = "off"; inp.spellcheck = false; inp.maxLength = 64;
      inp.setAttribute("autocapitalize", "none");
      lab.appendChild(inp);
      form.appendChild(lab);
      var msg = el("p", "dim small", "");
      form.appendChild(msg);
      var col = el("div", "menu-col");
      col.appendChild(button(t("lb.get"), "", function () { openExt("https://listenbrainz.org/settings/"); }));
      form.appendChild(col);
      var row = el("div", "dlg-btns");
      row.appendChild(button(t("cancel"), "txt-btn", function () { dlg.close(); }));
      var ok = el("button", "txt-btn accent", t("lb.connect"));
      ok.type = "submit";
      row.appendChild(ok);
      form.appendChild(row);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        ok.disabled = true; msg.textContent = t("lb.checking");
        LB.connect(inp.value).then(function (u) {
          inp.value = "";
          dlg.close();
          showToast(t("lb.connected", { u: u }));
          renderKeepScroll();
        }, function (err) { ok.disabled = false; msg.textContent = lbErr(err); });
      });
      dlg.appendChild(form);
    } else {
      dlg.appendChild(el("p", "", t("lb.as", { u: p.u })));
      var cl = el("label", "check");
      var cb = el("input");
      cb.type = "checkbox"; cb.checked = !!p.on;
      cb.addEventListener("change", function () { LB.setPrefs({ u: p.u, on: cb.checked }); });
      cl.appendChild(cb);
      cl.appendChild(el("span", "", t("lb.send")));
      dlg.appendChild(cl);
      dlg.appendChild(el("p", "dim small", t("lb.sendHint")));
      var nq = LB.queue().length;
      if (nq) dlg.appendChild(el("p", "dim small", t("lb.queued", { n: nq })));
      var c2 = el("div", "menu-col");
      c2.appendChild(button(t("lb.profile"), "", function () { openExt("https://listenbrainz.org/user/" + encodeURIComponent(p.u) + "/"); }));
      c2.appendChild(button(t("lb.disconnect"), "danger", function () { LB.forget().then(function () { dlg.close(); showToast(t("lb.gone")); renderKeepScroll(); }); }));
      dlg.appendChild(c2);
      var r2 = el("div", "dlg-btns");
      r2.appendChild(button(t("close"), "txt-btn", function () { dlg.close(); }));
      dlg.appendChild(r2);
    }
    openDialog(dlg);
  }
  // Home: the playlists ListenBrainz makes for me, and my own.
  function lbSection(m) {
    var p = LB && LB.prefs();
    if (!p) return;
    var k = "lb|pls|" + p.u, f = feed(k, fOne(function () { return LB.playlists(p.u); }));
    var s = section(m, t("lb.home"));
    if (f.extra && f.extra.length) {
      var row = el("div", "cards");
      f.extra.slice(0, 16).forEach(function (pl) { row.appendChild(card(cover("", pl.n, "", I.queue), pl.n, pl.by || "ListenBrainz", function () { openView({ kind: "lbpl", id: pl.id, n: pl.n }); })); });
      s.appendChild(row);
    } else if (f.extra) s.appendChild(el("p", "dim small o-note", t("lb.none")));
    else if (feeds[k] && feeds[k].err) { var e = el("div", "o-note o-err"); e.appendChild(el("span", "dim small", lbErr({ code: feeds[k].err }))); s.appendChild(e); }
    else s.appendChild(el("p", "dim small o-note", t("o.loading")));
  }
  // A ListenBrainz playlist: songs this device or my servers have
  // play; the others link to MusicBrainz.
  function renderLbPl(m, v) {
    var k = "lbpl|" + v.id, f = feed(k, fOne(function () { return LB.playlist(v.id); }));
    var pl = f.extra;
    var src = { kind: "lbpl", id: v.id, n: (pl && pl.n) || v.n || "" };
    if (!pl) {
      pageHead(m, cover("", v.n || "", "big", I.queue), t("kind.pl") + " · ListenBrainz", v.n || "?", null, null, src);
      if (feeds[k] && feeds[k].err) { var e = el("div", "o-note o-err"); e.appendChild(el("span", "dim small", lbErr({ code: feeds[k].err }))); e.appendChild(button(t("o.retry"), "pill small-pill", function () { feeds[k].more = true; feedMore(k); renderKeepScroll(); })); m.appendChild(e); }
      else m.appendChild(el("p", "dim small o-note", t("o.loading")));
      return;
    }
    var rows = pl.tracks.map(function (x) {
      var hit = resolve(x) || (A ? A.matchTracks([x], tracks)[0] : null);
      if (hit && !hit._mb) return Object.assign({}, hit, { n: x.n });
      return Object.assign({ _mb: 1, k: "lb:" + C.hash(x.rid || (x.t + "|" + x.a)) }, x);
    });
    var free = rows.filter(function (x) { return !x._mb; });
    var sub = el("div", "ph-sub dim", [pl.by, nSongs(rows.length), A ? t("mb.nFree", { n: free.length }) : ""].filter(Boolean).join(" · "));
    var extra = [];
    if (free.length) extra.push(button(t("lb.save"), "icon-btn", function () {
      var refs = free.map(function (x) { return C.normRef(C.refOf(x)); }).filter(Boolean);
      mutate(function (d, now) { return C.addPl(d, pl.n, refs, now); });
      showToast(t("toast.mixSaved", { n: pl.n }));
    }, I.plus));
    extra.push(button(t("more"), "icon-btn", function () { menuDlg([[t("lb.open"), function () { openExt("https://listenbrainz.org/playlist/" + v.id + "/"); }]], pl.n, pl.by); }, I.more));
    pageHead(m, cover("", pl.n, "big", I.queue), t("kind.pl") + " · ListenBrainz", pl.n, sub, free.length ? rows : null, src, extra);
    m.appendChild(rowList(rows, { src: src, numbers: true }));
    if (!free.length) m.appendChild(el("p", "dim small o-note", t("lb.noneHere")));
  }

  // ---------- 4. Actions ----------
  // Rows of a list as playable items (refs without a file stay out).
  function itemsOf(list) {
    return list.map(function (x) { var r = playable(x); return r ? C.itemOf(r) : null; }).filter(Boolean);
  }
  function playRows(rows, idx, src, shuffle) {
    // A Bandcamp / SoundCloud entry plays in its own player (MU-EMB);
    // Play on a list skips them, unless the list has nothing else.
    // YouTube videos of a list play one after the other (MU-YT1).
    if (idx >= 0 && C.isEmbed(rows[idx])) { embedPlay(rows[idx], undefined, ytRunOf(rows, idx)); return; }
    if (idx < 0 && rows.length && !rows.some(function (x) { return !!playable(x); })) {
      var i0 = -1;
      rows.some(function (x, i) { if (C.isEmbed(x)) { i0 = i; return true; } return false; });
      if (i0 >= 0) { embedPlay(rows[i0], undefined, ytRunOf(rows, i0)); return; }
    }
    if (!H) return;
    var items = [], map = -1;
    rows.forEach(function (x, i) {
      var r = playable(x);
      if (!r) return;
      if (i === idx) map = items.length;
      items.push(C.itemOf(r));
    });
    // An empty list is not a missing song (MU-EMPTY1): a free music page
    // whose songs have not arrived (or came back empty) says so.
    if (!rows.length) { showToast(t("play.none")); return; }
    if (!items.length) { showToast(t("missing.toast")); return; }
    if (idx >= 0 && map < 0) { showToast(t("missing.toast")); return; }
    // The Shuffle button turns shuffle on; Play (a whole list) starts at
    // its first song in order and turns shuffle off (MU-ORDER1: a shuffle
    // left on from an earlier Shuffle made Play start anywhere); a tapped
    // row keeps the current setting.
    var shf = shuffle ? 1 : (idx >= 0 ? H.getState().shf : 0);
    H.playList(items, idx >= 0 ? map : (shf ? -1 : 0), { shf: shf, src: src });
  }
  function toggleLike(x) {
    var ref = C.normRef(x.p || x.s ? C.refOf(x) : x);
    if (!ref) return;
    var on = !C.isLiked(D(), ref.k);
    // MU-GEN: a genre page or the source's genre words give the song's
    // genre, kept with the like (the words themselves are not).
    var g = view && view.kind === "ogenre" ? view.id : C.genreBucket(x.gt || "");
    mutate(function (d, now) { return C.setLike(d, ref, on, now, g); });
    showToast(on ? t("toast.liked") : t("toast.unliked"));
  }
  function newPlaylist(refs, then) {
    var n = D().pls.length + 1;
    promptDlg(t("lib.newPl"), t("pl.name"), t("pl.my", { n: n }), t("pl.create"), function (name) {
      var id = null;
      mutate(function (d, now) { var r = C.addPl(d, name, refs || [], now); id = r.id; return r.data; });
      if (refs && refs.length) showToast(t("toast.added", { n: name }));
      if (then && id) then(id);
    });
  }
  function addToPlaylist(refs) {
    var list = D().pls;
    var dlg = makeDialog("mu-pick", "menu-dlg");
    dlg.appendChild(el("h2", "dlg-title", t("pl.pick")));
    var col = el("div", "menu-col");
    col.appendChild(button("+ " + t("lib.newPl"), "", function () { dlg.close(); newPlaylist(refs); }));
    list.forEach(function (p) {
      col.appendChild(button(p.n, "", function () {
        dlg.close();
        mutate(function (d, now) { return C.addToPl(d, p.id, refs, now); });
        showToast(t("toast.added", { n: p.n }));
      }));
    });
    col.appendChild(button(t("cancel"), "", function () { dlg.close(); }));
    dlg.appendChild(col);
    openDialog(dlg);
  }
  function deleteSongs(recs) {
    recs = recs.filter(function (r) { return r && r.p; });
    if (!recs.length) return;
    var q = recs.length === 1 ? t("del.q", { t: recs[0].t }) : t("del.many", { n: recs.length });
    confirmDlg(q, t("m.delete"), function () {
      recs.reduce(function (p, r) { return p.then(function () { return LIB.removeFile(r.p).catch(function () {}); }); }, Promise.resolve())
        .then(loadIndex).then(function () { relinkQueue(); renderKeepScroll(); showToast(t("toast.deleted")); });
    });
  }
  function pickFiles(folder) {
    var inp = document.createElement("input");
    inp.type = "file";
    inp.multiple = true;
    inp.accept = "audio/*,.mp3,.m4a,.aac,.ogg,.oga,.opus,.flac,.wav,.webm,.lrc";
    if (folder) { inp.setAttribute("webkitdirectory", ""); inp.setAttribute("directory", ""); }
    inp.style.display = "none";
    inp.addEventListener("change", function () { var f = [].slice.call(inp.files || []); inp.remove(); if (f.length) addFiles(f); });
    inp.addEventListener("cancel", function () { inp.remove(); });
    document.body.appendChild(inp);
    inp.click();
  }
  function addFiles(files) {
    if (!LIB.fs()) { showToast(t("toast.noFs")); return; }
    scanState = { busy: true, d: 0, n: files.length };
    paintScan();
    LIB.addFiles(files, function (d, n) { scanState.d = d; scanState.n = n; paintScan(); }).then(function (r) {
      if (r.skipped) showToast(t("toast.skip", { n: r.skipped }));
      return rescan(false).then(function () {
        if (r.saved) showToast(r.saved === 1 ? t("toast.saved1") : t("toast.saved", { n: r.saved }));
      });
    }, function (e) { scanState.busy = false; paintScan(); showToast(t("toast.err", { c: (e && e.message) || "add" })); });
  }
  function addMenu() {
    menuDlg([
      [t("empty.files"), function () { pickFiles(false); }],
      [t("empty.folder"), function () { pickFiles(true); }],
      [t("lib.newPl"), function () { newPlaylist([], function (id) { openView({ kind: "pl", id: id }); }); }]
    ].concat(SV ? [[t("sv.connect"), function () { connectDlg(); }], [t("sv.import"), importMenu], [t("sv.feedAdd"), feedDlg]] : [])
      .concat(MX ? [[t("imp.spotify"), spotifyDlg]] : [])
      .concat([[t("em.add"), embedAddDlg]]));
  }
  // ---------- Bandcamp / SoundCloud players (MU-EMB, 2026-11-27) ----------
  // A link the person pastes plays in the service's own player, inside
  // Music: neither service lets other apps stream its audio. The player
  // is a sandboxed frame (it cannot move or script this page); it stops
  // when the Music window closes and is not part of the queue. Off until
  // the person turns it on, since the service sees what plays.
  // SoundCloud: title, artist and cover from its oEmbed answer.
  // Bandcamp: the player needs the page's own id, read from the album or
  // song page through the relay's "web" op (only that one page).
  // The person's own Mail relay when set, else orOS's (= enrich.js relayAddr).
  var EM_RELAY = "https://oros-mail-relay.koulaxizis.workers.dev";   // = mail.js DEFAULT_RELAY
  function emRelay() {
    try {
      var m = JSON.parse(localStorage.getItem("oros-mail-data") || "null");
      var u = m && m.relay && m.relay.url;
      if (typeof u === "string" && /^https:\/\/[^\s]+$/.test(u)) return u.replace(/\/+$/, "");
    } catch (e) {}
    return EM_RELAY;
  }
  function emFetch(url, accept, via) {
    var FF = window.orosFeedsFetch;
    if (!FF || typeof FF.fetchOne !== "function") return Promise.reject(new Error("net"));
    return FF.fetchOne(url, { accept: accept, timeout: 20000, via: via, relay: emRelay }).then(function (r) {
      if (!r || r.status >= 400 || !r.status) throw new Error("http");
      return r.text || "";
    });
  }
  function embedResolve(u) {
    var e = C.embedUrl(u);
    if (!e) return Promise.reject(new Error("url"));
    // YouTube and Spotify: title and cover from their oEmbed; without an
    // answer the player still plays from the address alone.
    if (e.kind === "yt" || e.kind === "sp") {
      var yt = e.kind === "yt";
      return emFetch(yt ? C.ytOembedUrl(e.u) : C.spOembedUrl(e.u), "application/json").then(function (txt) {
        var j = null;
        try { j = JSON.parse(txt); } catch (x) {}
        return (yt ? C.ytParse(j, e.u) : C.spParse(j, e.u)) || (yt ? C.ytBare(e.u) : C.spBare(e.u));
      }, function () { return yt ? C.ytBare(e.u) : C.spBare(e.u); });
    }
    // Deezer and Mixcloud: their own open APIs (no key).
    if (e.kind === "dz" || e.kind === "mc") {
      var dz = e.kind === "dz";
      return emFetch(dz ? C.dzApiUrl(e.u) : C.mcApiUrl(e.u), "application/json").then(function (txt) {
        var j = null;
        try { j = JSON.parse(txt); } catch (x) {}
        return (dz ? C.dzParse(j, e.u) : C.mcParse(j, e.u)) || (dz ? C.dzBare(e.u) : C.mcBare(e.u));
      }, function () { return dz ? C.dzBare(e.u) : C.mcBare(e.u); });
    }
    if (e.kind === "sc") {
      return emFetch(C.scOembedUrl(e.u), "application/json").then(function (txt) {
        var j = null;
        try { j = JSON.parse(txt); } catch (x) {}
        return C.scParse(j, e.u) || C.scBare(e.u);
      }, function () { return C.scBare(e.u); });
    }
    return emFetch(e.u, "text/html", "relay").then(function (html) {
      var r = C.bcParse(html, e.u);
      if (!r) throw new Error("parse");
      return r;
    });
  }
  // Turned off: one tap explains what changes and turns it on.
  // Each kind has its own switch: "bc"/"sc" (prefs.emb), "yt", "sp".
  // "dz" and "mc" (MU-DZ, MU-MC) are switches of their own like "sp".
  var EM_OWN = { sp: 1, dz: 1, mc: 1 };
  function emOn(kind) { return kind === "yt" ? prefs.yt > 0 : EM_OWN[kind] ? !!prefs[kind] : !!prefs.emb; }
  function emSet(kind, v) {
    if (kind === "yt") prefs.yt = v === 2 ? 2 : v ? 1 : 0;
    else if (EM_OWN[kind]) prefs[kind] = !!v;
    else prefs.emb = !!v;
    savePrefs();
  }
  function emName(kind) { return kind === "yt" || EM_OWN[kind] ? t("s." + kind) : t("s.emb"); }
  function emHint(kind) { return kind === "yt" || EM_OWN[kind] ? t("s." + kind + "Hint") : t("s.embHint"); }
  // The ways to turn a kind on: YouTube private or with the person's account.
  function emTurnOns(kind, then) {
    if (kind === "yt") return [[t("yt.onPriv"), function () { emSet("yt", 1); then(); }], [t("yt.onAcct"), function () { emSet("yt", 2); then(); }]];
    return [[t("em.turnOn"), function () { emSet(kind, true); then(); }]];
  }
  function embedAsk(kind, then) {
    if (typeof kind === "function") { then = kind; kind = "bc"; }
    if (emOn(kind)) { then(); return; }
    menuDlg(emTurnOns(kind, then), emName(kind), emHint(kind));
  }
  function embedOpen(u) {
    if (!C.embedUrl(u)) { showToast(t("em.bad")); return; }
    embedAsk(C.embedUrl(u).kind, function () {
      showToast(t("em.busy"));
      embedResolve(u).then(function (r) { if (r) embedPlay(r); else showToast(t("em.fail")); }, function () { showToast(t("em.fail")); });
    });
  }
  function embedAddDlg() {
    promptDlg(t("em.add"), t("em.addLabel"), "", t("em.go"), embedOpen, 1000);
  }
  // Search: a pasted Bandcamp / SoundCloud address shows that one entry.
  var emFound = {};
  function embedFound(box, q) {
    var e = C.embedUrl(q);
    box.appendChild(el("h2", "sub-h", t("em." + e.kind)));
    if (!emOn(e.kind)) {
      box.appendChild(el("p", "dim small o-note", emHint(e.kind)));
      var col = box.appendChild(el("div", "menu-col"));
      emTurnOns(e.kind, renderKeepScroll).forEach(function (x) { col.appendChild(button(x[0], "", x[1])); });
      return;
    }
    var hit = emFound[e.u];
    if (hit && hit.r) { box.appendChild(rowList([hit.r], { src: { kind: "song", id: hit.r.k, n: hit.r.t } })); return; }
    if (hit && hit.err) { box.appendChild(el("p", "dim small o-note", t("em.fail"))); return; }
    box.appendChild(el("p", "dim small o-note", t("em.busy")));
    if (hit) return;
    emFound[e.u] = { busy: 1 };
    embedResolve(e.u).then(function (r) { emFound[e.u] = r ? { r: r } : { err: 1 }; }, function () { emFound[e.u] = { err: 1 }; })
      .then(function () { if (C.embedUrl(searchQ.trim()) && C.embedUrl(searchQ.trim()).u === e.u) renderKeepScroll(); });
  }
  function emLook() {
    var dark = false, col = "";
    try {
      var bg = getComputedStyle(document.body).backgroundColor.match(/\d+(\.\d+)?/g);
      if (bg && bg.length >= 3) dark = (0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2]) < 128;
      var ac = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
      var m = /^#([0-9a-f]{6})$/i.exec(ac) || /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(ac);
      if (m) col = m.length === 2 ? m[1] : m[1] + m[1] + m[2] + m[2] + m[3] + m[3];
    } catch (x) {}
    return { dark: dark, color: col };
  }
  // MU-EMB3: a name typed in Search -> that artist's Bandcamp page
  // (name.bandcamp.com, read once through the relay; its grid carries
  // every album's player id) and SoundCloud page (soundcloud.com/name,
  // through SoundCloud's own oEmbed). Neither can be searched, so the
  // ids Wikidata keeps for that name come first, then the addresses of
  // the name, then a few variants (the, band, music, official) whose
  // page must carry the same name; at most 6 tries each, after typing stops.
  function emLookup(q) {
    var ex = C.nameSlugs(q), more = C.nameMore(q), out = { bc: [], sc: [] }, fails = 0, asks = 0;
    // Wikidata first: the artist's own Bandcamp / SoundCloud ids, even
    // when they are not the name (no answer = just the name tried).
    var wd = emFetch(C.wdFindUrl(q, LANG), "application/json").then(function (txt) {
      var ids = C.wdHits(JSON.parse(txt), q);
      if (!ids.length) return { bc: [], sc: [] };
      return emFetch(C.wdClaimsUrl(ids), "application/json").then(function (t2) { return C.wdEmbedIds(JSON.parse(t2), ids); });
    }).then(null, function () { return { bc: [], sc: [] }; });
    var list = function (first, check) {
      var l = [], seen = {};
      first.forEach(function (x) { if (!seen[x.toLowerCase()]) { seen[x.toLowerCase()] = 1; l.push({ s: x, check: false }); } });
      ex.forEach(function (x) { if (!seen[x]) { seen[x] = 1; l.push({ s: x, check: false }); } });
      more.forEach(function (x) { if (!seen[x]) { seen[x] = 1; l.push({ s: x, check: check }); } });
      return l.slice(0, 6);
    };
    var tryBc = function (l, i) {
      var c = l[i];
      if (!c || out.bc.length) return Promise.resolve();
      asks++;
      return emFetch("https://" + c.s + ".bandcamp.com/", "text/html", "relay").then(function (html) {
        var b = C.bcBand(html, c.s);
        if (b && (!c.check || C.sameName(b.n, q))) out.bc.push(b);
      }, function () { fails++; }).then(function () { return tryBc(l, i + 1); });
    };
    var trySc = function (l, i) {
      var c = l[i];
      if (!c || out.sc.length) return Promise.resolve();
      var u = "https://soundcloud.com/" + c.s;
      if (!C.embedUrl(u)) return trySc(l, i + 1);
      return emFetch(C.scOembedUrl(u), "application/json").then(function (txt) {
        var j = null;
        try { j = JSON.parse(txt); } catch (x) {}
        var r = C.scParse(j, u);
        if (r && (!c.check || C.sameName(r.a || r.t, q))) { if (!r.a) r.a = r.t; out.sc.push(r); }
      }, function () { /* 404 = no such page */ }).then(function () { return trySc(l, i + 1); });
    };
    return wd.then(function (w) {
      return Promise.all([tryBc(list(w.bc, true), 0), trySc(list(w.sc, true), 0)]);
    }).then(function () {
      if (!out.bc.length && !out.sc.length && fails && fails >= asks) { var e = new Error("net"); e.code = "net"; throw e; }
      return out;
    });
  }
  // MU-YT2 / MU-SP1: a name typed in Search -> the artist's YouTube
  // channel and Spotify page (Wikidata P2397 / P1902), and, with the
  // person's own YouTube key, YouTube's own search for music videos.
  // Only kinds that are turned on are asked; nothing goes to Google
  // while YouTube is off.
  function ytSpLookup(q) {
    var out = { yt: [], sp: [], vids: [], wdv: [], wdl: [] };
    // Wikidata: artists' channels (P2397, P1902) and, MU-YT3, the YouTube
    // videos (P1651) and playlists (P4300) of songs and albums named so.
    var wd = emFetch(C.wdFindUrl(q, LANG), "application/json").then(function (txt) {
      var found = JSON.parse(txt), ids = C.wdHits(found, q);
      if (!ids.length) return null;
      return emFetch(C.wdClaimsUrl(ids), "application/json").then(function (t2) {
        var j = JSON.parse(t2);
        return { w: C.wdEmbedIds(j, ids), m: C.wdYtMedia(found, j, ids) };
      });
    }).then(function (x) {
      if (!x) return;
      if (emOn("yt")) {
        out.yt = x.w.yt.map(function (id) { return "https://www.youtube.com/channel/" + id; });
        out.wdv = x.m.vids; out.wdl = x.m.lists;
      }
      if (emOn("sp")) out.sp = x.w.sp.map(function (id) { return "https://open.spotify.com/artist/" + id; });
    }, function () {});
    // MU-YT3/MU-YT4: the YouTube channel and Spotify page MusicBrainz keeps
    // for an artist of that name (whenever a player is on: Wikidata misses
    // most artists, MusicBrainz lists far more). A busy MusicBrainz is
    // remembered, so an empty answer is not kept and Try again asks again.
    var mbErr = null;
    var mb = !((emOn("yt") || emOn("sp")) && A) ? Promise.resolve() : A.search(q, LANG).then(function (l) {
      var hit = l.filter(function (a) { return A.sameArtist(a.n, q) || (a.ln && A.sameArtist(a.ln, q)); })[0];
      return hit ? A.artist(hit.id, LANG) : null;
    }).then(function (r) {
      var a = r && r.a;
      if (!a) return;
      if (emOn("yt") && a.yt && out.yt.indexOf(a.yt) < 0 && out.yt.length < 3) out.yt.push(a.yt);
      var sp = emOn("sp") && A.spOf ? A.spOf(a.links) : "";
      if (sp && out.sp.indexOf(sp) < 0 && out.sp.length < 3) out.sp.push(sp);
    }, function (e) { mbErr = e || { code: "net" }; });
    var u = emOn("yt") && ytKey ? C.ytSearchUrl(q, ytKey) : "";
    var yt = !u ? Promise.resolve() : fetch(u, { credentials: "omit" }).then(function (r) {
      if (r.status === 400 || r.status === 403) { out.keyBad = 1; return null; }
      return r.ok ? r.json() : null;
    }).then(function (j) { if (j) out.vids = C.ytSearchParse(j); }, function () {});
    return Promise.all([wd, yt, mb]).then(function () {
      // the key's results first; Wikidata's videos only when not there already
      var have = {};
      out.vids.forEach(function (v) { have[v.u] = 1; });
      out.vids = out.vids.concat(out.wdv.filter(function (v) { return !have[v.u]; }));
      if (mbErr && !out.yt.length && !out.sp.length && !out.vids.length && !out.wdl.length) throw { code: mbErr.code === "busy" ? "busy" : "net" };
      return out;
    });
  }
  // Help's page of Music at a section (its heading, made into Help's slug).
  function helpAt(heading) {
    var f = String(heading || "");
    if (f.normalize) f = f.normalize("NFD");
    f = f.replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ς/g, "σ").replace(/[^a-z0-9α-ω]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);   // i18n-inline-ok: Help's own slug, which folds Greek letters
    try { if (window.parent && window.parent !== window && window.parent.orosHelp) { window.parent.orosHelp.open("a/music" + (f ? "/" + f : "")); return; } } catch (e) {}
    try { window.open("../help/#a/music" + (f ? "/" + f : ""), "_blank", "noopener"); } catch (e) {}
  }
  function ytSpSearch(box, q) {
    if (!emOn("yt") && !emOn("sp")) return;
    if (onlineQ !== q) return;
    var sec = section(box, [emOn("yt") ? "YouTube" : "", emOn("sp") ? "Spotify" : ""].filter(Boolean).join(" · "));
    var k = "ysq|" + prefs.yt + (prefs.sp ? 1 : 0) + (ytKey ? 1 : 0) + "|" + q.trim().toLowerCase();
    var f = feed(k, fOne(function () { return ytSpLookup(q); }));
    if (oneStatus(sec, k, "MusicBrainz")) return;
    var r = f.extra;
    r.yt.forEach(function (u) { sec.appendChild(el("div", "menu-col")).appendChild(button(t("em.ytPlay", { n: q }), "", function () { embedOpen(u); })); });
    r.sp.forEach(function (u) { sec.appendChild(el("div", "menu-col")).appendChild(button(t("em.spPlay", { n: q }), "", function () { embedOpen(u); })); });
    if (r.vids.length) sec.appendChild(rowList(r.vids, { src: { kind: "song", id: r.vids[0].k, n: q } }));
    if (r.wdl && r.wdl.length) {
      sec.appendChild(el("h3", "sub-h", t("yt.lists")));
      sec.appendChild(rowList(r.wdl, { src: { kind: "song", id: r.wdl[0].k, n: q } }));
    }
    if (r.keyBad) sec.appendChild(el("p", "dim small o-note", t("yt.badKey")));
    var none = !r.yt.length && !r.sp.length && !r.vids.length && !(r.wdl && r.wdl.length);
    if (none) sec.appendChild(el("p", "dim small o-note", t(emOn("yt") && !ytKey ? "yt.qNoneKey" : "yt.qNone", { q: q })));
    // Without a key YouTube is found only through what Wikidata and MusicBrainz know: say so, with the two ways out.
    else if (emOn("yt") && !ytKey) sec.appendChild(el("p", "dim small o-note", t("yt.qFew")));
    if (emOn("yt") && !ytKey) sec.appendChild(button(t("yt.keyHow"), "txt-btn small", function () { helpAt(t("yt.keySec")); }));
  }
  // MU-DZ / MU-MC: Deezer songs, albums and artists and Mixcloud shows
  // for a name typed in Search. Only kinds that are turned on are asked.
  function dzMcLookup(q) {
    var out = { songs: [], albums: [], shows: [] }, asks = 0, fails = 0;
    var get = function (url, parse, into) {
      if (!url) return Promise.resolve();
      asks++;
      return emFetch(url, "application/json").then(function (txt) { out[into] = parse(JSON.parse(txt)); }, function () { fails++; });
    };
    var all = [];
    if (emOn("dz")) {
      all.push(get(C.dzSearchUrl(q), C.dzSearchParse, "songs"));
      all.push(Promise.all([get(C.dzSearchUrl(q, "artist"), C.dzSearchParse, "arts"), get(C.dzSearchUrl(q, "album"), C.dzSearchParse, "albums")])
        .then(function () { out.albums = (out.arts || []).slice(0, 3).concat(out.albums); delete out.arts; }));
    }
    if (emOn("mc")) all.push(get(C.mcSearchUrl(q), C.mcSearchParse, "shows"));
    return Promise.all(all).then(function () {
      if (asks && fails >= asks) { var e = new Error("net"); e.code = "net"; throw e; }
      return out;
    });
  }
  function dzMcSearch(box, q) {
    if (!emOn("dz") && !emOn("mc")) return;
    if (onlineQ !== q) return;
    var sec = section(box, [emOn("dz") ? "Deezer" : "", emOn("mc") ? "Mixcloud" : ""].filter(Boolean).join(" · "));
    var k = "dmq|" + (prefs.dz ? 1 : 0) + (prefs.mc ? 1 : 0) + "|" + q.trim().toLowerCase();
    var f = feed(k, fOne(function () { return dzMcLookup(q); }));
    if (oneStatus(sec, k, "Deezer / Mixcloud")) return;
    var r = f.extra;
    if (r.songs.length) {
      sec.appendChild(el("h3", "sub-h", t("dz.songs")));
      sec.appendChild(rowList(r.songs, { src: { kind: "song", id: r.songs[0].k, n: q } }));
    }
    if (r.albums.length) {
      sec.appendChild(el("h3", "sub-h", t("dz.albums")));
      var cb = el("div", "cards");
      r.albums.forEach(function (x) { cb.appendChild(card(cover(x.art, x.t, ""), x.t, [t("em.dz"), x.a].filter(Boolean).join(" · "), function () { embedPlay(x); })); });
      sec.appendChild(cb);
    }
    if (r.shows.length) {
      sec.appendChild(el("h3", "sub-h", t("mc.shows")));
      sec.appendChild(rowList(r.shows, { src: { kind: "song", id: r.shows[0].k, n: q } }));
    }
    if (!r.songs.length && !r.albums.length && !r.shows.length) sec.appendChild(el("p", "dim small o-note", t("dz.qNone", { q: q })));
    else if (r.songs.length || r.albums.length) sec.appendChild(el("p", "dim small o-note", t("dz.qHow")));
  }
  function emSearch(box, q) {
    var sec = section(box, t("em.tagBtn"));
    if (!prefs.emb) {
      var p = el("div", "o-note");
      p.appendChild(el("span", "dim small", t("em.qOff", { q: q })));
      p.appendChild(button(t("em.turnOn0"), "pill small-pill", function () { prefs.emb = true; savePrefs(); renderKeepScroll(); }));
      sec.appendChild(p);
      return;
    }
    if (onlineQ !== q) { sec.appendChild(el("p", "dim small o-note", t("o.wait"))); return; }
    var k = "emq|" + q.trim().toLowerCase(), f = feed(k, fOne(function () { return emLookup(q); }));
    if (oneStatus(sec, k, "Bandcamp / SoundCloud")) return;
    var r = f.extra;
    r.bc.forEach(function (b) {
      sec.appendChild(el("h3", "sub-h", t("em.onBc") + " · " + b.n));
      var cb = el("div", "cards");
      b.items.slice(0, 60).forEach(function (x) {
        cb.appendChild(card(cover(x.art, x.t, ""), x.t, [t("em.bc"), t(x.vi === "track" ? "kind.single" : "kind.album")].join(" · "), function () { embedPlay(x); }));
      });
      sec.appendChild(cb);
    });
    if (r.sc.length) {
      sec.appendChild(el("h3", "sub-h", t("em.onSc")));
      sec.appendChild(rowList(r.sc, { src: { kind: "song", id: r.sc[0].k, n: r.sc[0].t } }));
    }
    sec.appendChild(el("p", "dim small o-note", r.bc.length || r.sc.length ? t("em.qHow") : t("em.qNone", { q: q })));
  }
  function embedClose() {
    ytCur = null;
    var d = $("emb");
    if (d) d.remove();
    document.body.classList.remove("has-emb");
  }
  // ---------- YouTube player control (MU-YT1) ----------
  // The embedded player is driven with the messages of its own API
  // (enablejsapi; no YouTube script runs in Music): Music hears when a
  // video ends (then plays the next one of the list) and pauses it when
  // Music is hidden or minimised, because YouTube does not allow
  // background play. ytCur = { fr, origin, run [refs], i, done }.
  var ytCur = null;
  function ytRunOf(rows, idx) {
    var x = rows[idx] && rows[idx]._ref ? rows[idx]._ref : rows[idx];
    if (!x || x.vi !== "yt") return null;
    var run = C.ytRun(rows, idx);
    return run.length > 1 ? { run: run, i: 0 } : null;
  }
  function ytSend(func) {
    if (!ytCur) return;
    try { ytCur.fr.contentWindow.postMessage(C.ytCommand(func), ytCur.origin); } catch (e) {}
  }
  window.addEventListener("message", function (ev) {
    if (!ytCur || !ytCur.fr || ev.source !== ytCur.fr.contentWindow || ev.origin !== ytCur.origin) return;
    var k = C.ytEvent(ev.data);
    if (k === "playing") {
      if (document.hidden) { ytSend("pauseVideo"); return; }
      if (H && H.getState().playing) { try { H.pause(); } catch (e) {} }
    }
    if (k === "ended" && !ytCur.done && ytCur.run) {
      ytCur.done = 1;
      var i = ytCur.i + 1, nx = ytCur.run[i];
      if (nx) embedPlay(nx, ytCur.small, { run: ytCur.run, i: i });
    }
  });
  document.addEventListener("visibilitychange", function () { if (document.hidden) ytSend("pauseVideo"); });
  function embedPlay(x, small, seq) {
    var r = C.normRef(x && x._ref ? x._ref : x);
    if (!r || !C.isEmbed(r)) { showToast(t("em.fail")); return; }
    var kind = C.embedKind(r);
    embedAsk(kind, function () {
      // A phone starts small (the list stays in view); the expand button
      // shows the album's or playlist's songs.
      var look = emLook();
      look.small = typeof small === "boolean" ? small : window.innerWidth <= 700;
      look.yt = prefs.yt === 2 ? "acct" : "";
      look.origin = location.origin;
      var src = C.embedSrc(r, look);
      if (!src) { showToast(t("em.fail")); return; }
      if (H && H.getState().playing) { try { H.pause(); } catch (e) {} }
      embedClose();
      var box = el("section", "emb");
      box.id = "emb";
      box.setAttribute("aria-label", t("em.player", { s: t("em." + kind) }));
      var head = el("div", "emb-head");
      head.appendChild(cover(r.art, r.al || r.t, "xs"));
      var tx = el("span", "row-text");
      tx.appendChild(el("span", "row-t", r.t || "?"));
      tx.appendChild(el("span", "row-s dim", [t("em." + kind), r.a, seq ? t("yt.of", { i: seq.i + 1, n: seq.run.length }) : ""].filter(Boolean).join(" · ")));
      head.appendChild(tx);
      var liked = C.isLiked(D(), r.k);
      head.appendChild(button(liked ? t("unlike") : t("like"), "icon-btn like" + (liked ? " on" : ""), function () {
        toggleLike(r);
        var on = C.isLiked(D(), r.k);
        this.className = "icon-btn like" + (on ? " on" : ""); this.innerHTML = on ? I.heartOn : I.heart;
        this.setAttribute("aria-label", on ? t("unlike") : t("like")); this.title = on ? t("unlike") : t("like");
        renderKeepScroll();
      }, liked ? I.heartOn : I.heart));
      head.appendChild(button(t("m.addPl"), "icon-btn", function () { addToPlaylist([r]); }, I.plus));
      if (C.embedGrows(r)) {
        var gb = button(look.small ? t("em.more") : t("em.less"), "icon-btn", function () { embedPlay(r, !look.small); }, I.expand);
        gb.setAttribute("aria-pressed", look.small ? "false" : "true");
        head.appendChild(gb);
      }
      if (seq && seq.run[seq.i + 1]) head.appendChild(button(t("yt.next"), "icon-btn", function () { embedPlay(seq.run[seq.i + 1], look.small, { run: seq.run, i: seq.i + 1 }); }, I.next));
      head.appendChild(button(t("close"), "icon-btn", embedClose, I.x));
      box.appendChild(head);
      var video = kind === "yt";
      var fr = el("iframe", "emb-frame" + (video ? " emb-video" : ""));
      fr.title = t("em.player", { s: t("em." + kind) });
      fr.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" + (video ? " allow-presentation" : ""));
      fr.setAttribute("allow", "autoplay; encrypted-media" + (video ? "; fullscreen" : ""));
      if (video) fr.setAttribute("allowfullscreen", "");
      // YouTube (and Spotify) refuse a player whose page sends no referrer
      // (YouTube error 153): they get the origin only, never the path.
      fr.setAttribute("referrerpolicy", kind === "yt" || kind === "sp" ? "strict-origin-when-cross-origin" : "no-referrer");
      fr.setAttribute("loading", "eager");
      var hh = C.embedHeight(r, look.small);
      if (hh) fr.style.height = hh + "px";
      fr.src = src;
      box.appendChild(fr);
      if (video) {
        var cur = { fr: fr, origin: C.ytOrigin(prefs.yt === 2), run: seq ? seq.run : null, i: seq ? seq.i : 0, small: look.small };
        fr.addEventListener("load", function () {
          try { fr.contentWindow.postMessage(JSON.stringify({ event: "listening", id: "oros-music", channel: "widget" }), cur.origin); } catch (e) {}
        });
      }
      var pl = $("player");
      pl.parentNode.insertBefore(box, pl);
      document.body.classList.add("has-emb");
      if (video) ytCur = cur;
    });
  }

  function openInFiles() {
    var F = LIB.fs();
    Promise.resolve(F ? F.mkdir(LIB.ROOT).catch(function () {}) : null).then(function () {
      try {
        var f = window.parent && window.parent.__orosOpenAt;
        if (typeof f === "function") f("files", { path: LIB.ROOT, dir: true });
      } catch (e) {}
    });
  }

  // ---------- 5. Views ----------
  var view = null, history = [];       // view = { kind, id } over the tab
  var searchQ = "";
  function openView(v) {
    if (view) history.push(view);
    view = v;
    renderAll();
    $("main").scrollTop = 0;
  }
  function goBack() {
    view = history.pop() || null;
    renderAll();
  }
  function setTab(tab) {
    prefs.tab = tab; savePrefs();
    view = null; history = [];
    renderAll();
    $("main").scrollTop = 0;
    if (tab === "search") { var q = $("q"); if (q) q.focus(); }
  }
  function renderAll() {
    paintTabs();
    var m = $("main");
    m.textContent = "";
    var line = el("div", "scan-line");
    line.id = "scan-line";
    m.appendChild(line);
    paintScan();
    $("back-btn").hidden = !view;
    $("app-name").textContent = t("app");
    if (view) renderPage(m, view);
    else if (prefs.tab === "search") renderSearch(m);
    else if (prefs.tab === "lib") renderLib(m);
    else renderHome(m);
    paintPlayer();
    paintPlaying();
  }
  function renderKeepScroll() {
    var m = $("main"), y = m.scrollTop;
    if (document.querySelector("dialog[open]:not(#mu-full)")) { paintPlayer(); return; }
    var qf = document.activeElement && document.activeElement.id === "q";
    renderAll();
    m.scrollTop = y;
    if (qf && $("q")) { var q = $("q"); q.focus(); try { q.setSelectionRange(q.value.length, q.value.length); } catch (e) {} }
  }
  function paintTabs() {
    [].forEach.call(document.querySelectorAll("#tabs [data-tab]"), function (b) {
      var on = b.getAttribute("data-tab") === prefs.tab;
      b.setAttribute("aria-selected", on ? "true" : "false");
      b.classList.toggle("on", on);
    });
  }
  function section(m, title, more) {
    var s = el("section", "sec");
    var h = el("div", "sec-head");
    h.appendChild(el("h2", "", title));
    if (more) h.appendChild(more);
    s.appendChild(h);
    m.appendChild(s);
    return s;
  }
  function emptyHero(m) {
    var box = el("div", "hero");
    box.appendChild(cover("", "music", "hero-art"));
    box.appendChild(el("h1", "", t("empty.title")));
    box.appendChild(el("p", "dim", t("empty.body")));
    var row = el("div", "hero-btns");
    row.appendChild(button(t("empty.files"), "pill accent", function () { pickFiles(false); }));
    row.appendChild(button(t("empty.folder"), "pill", function () { pickFiles(true); }));
    box.appendChild(row);
    box.appendChild(el("p", "dim small", t("empty.soon")));
    m.appendChild(box);
  }
  function greeting() {
    var h = new Date().getHours();
    return h < 12 && h >= 5 ? t("hello.m") : h < 18 && h >= 5 ? t("hello.a") : t("hello.e");
  }
  function renderHome(m) {
    if (!tracks.length && !D().pls.length && !C.likedList(D()).length && !svList().length) { emptyHero(m); followSection(m); lbSection(m); discoverSection(m); freeSection(m); return; }
    m.appendChild(el("h1", "greet", greeting()));
    // Quick tiles: liked songs, playlists, shuffle all.
    var tiles = el("div", "tiles");
    var liked = C.likedList(D());
    tiles.appendChild(tile(t("lib.liked"), likedCover(), function () { openView({ kind: "liked" }); }));
    D().pls.slice(0, 5).forEach(function (p) { tiles.appendChild(tile(p.n, collage(p.it.map(function (r) { return playable(r) || r; }), ""), function () { openView({ kind: "pl", id: p.id }); })); });
    if (tracks.length) tiles.appendChild(tile(t("home.shuffleAll"), cover("", "shuffle", "", I.shuffle), function () { playRows(tracks, -1, { kind: "all", id: "", n: t("now.lib") }, true); }));
    m.appendChild(tiles);
    void liked;
    var hist = H ? H.history() : null;
    var recent = (hist && hist.r ? hist.r : []).map(playable).filter(Boolean);
    if (recent.length) {
      var s1 = section(m, t("home.recent"));
      var rowR = el("div", "cards");
      // Albums of the recent songs, then the songs with no album.
      var seenAl = {};
      recent.forEach(function (r) {
        var ak = C.albumKey(r);
        if (ak) {
          if (seenAl[ak]) return;
          seenAl[ak] = 1;
          var al = albumsAll().filter(function (a) { return a.k === ak; })[0];
          if (al) { rowR.appendChild(albumCard(al)); return; }
        }
        var ov = oAlbumView(r);
        if (ov) {
          if (seenAl[ov.kind + "|" + ov.id]) return;
          seenAl[ov.kind + "|" + ov.id] = 1;
          rowR.appendChild(oAlbumCard({ s: ov.kind, id: ov.id, n: r.al || r.t, a: r.a, art: r.art }));
          return;
        }
        rowR.appendChild(songCard(r));
      });
      s1.appendChild(rowR);
    }
    forYouSection(m);
    serverSection(m);
    var added = albumsAll().slice().sort(function (a, b) { return b.add - a.add; }).slice(0, 12);
    if (added.length) {
      var s2 = section(m, t("home.added"));
      var rowA = el("div", "cards");
      added.forEach(function (a) { rowA.appendChild(albumCard(a)); });
      s2.appendChild(rowA);
    }
    if (hist && hist.c) {
      var seenR = {};
      (hist.r || []).forEach(function (x) { if (x && x.k) seenR[x.k] = x; });
      var top = Object.keys(hist.c).sort(function (a, b) { return hist.c[b] - hist.c[a]; }).map(function (k) { return playable(seenR[k] || { k: k }); }).filter(Boolean).slice(0, 8);
      if (top.length >= 3) {
        var s3 = section(m, t("home.top"));
        s3.appendChild(rowList(top, { src: { kind: "top", id: "", n: t("home.top") } }));
      }
    }
    followSection(m);
    lbSection(m);
    discoverSection(m);
    var arts = artistsAll().slice(0, 12);
    if (arts.length) {
      var s4 = section(m, t("sec.artists"));
      var rowAr = el("div", "cards");
      arts.forEach(function (a) { rowAr.appendChild(artistCard(a)); });
      s4.appendChild(rowAr);
    }
    freeSection(m);
  }
  function tile(label, art, fn) {
    var b = el("button", "tile");
    b.type = "button";
    b.appendChild(art);
    b.appendChild(el("span", "tile-t", label));
    b.addEventListener("click", fn);
    return b;
  }
  function likedCover(cls) { var c = el("span", "cover liked " + (cls || "")); c.innerHTML = I.heartOn; return c; }
  // ---------- Saved searches (MU-DIG, synced "ss") ----------
  // The saved search the screen shows now (same words, filter and source), or null.
  function currentSaved() {
    if (!O) return null;
    var q = searchQ.trim(), sig = O.filterSig(FL()), src = prefs.osrc === "all" ? "" : prefs.osrc;
    return C.savedList(D()).filter(function (x) { return (x.q || "") === q && O.filterSig(x.f || {}) === sig && (x.src || "") === src; })[0] || null;
  }
  function savedSummary(x) {
    var F = O.normFilter(x.f || {}), parts = [];
    if (x.q) parts.push("“" + x.q + "”");
    O.groupsOf(F).forEach(function (k) { parts.push(groupText(k, F)); });
    if (F.sort === "dig") parts.push(t("fl.sort.dig"));
    if (x.src) parts.push(srcName(x.src));
    return parts.join(" · ");
  }
  function saveSearchRow() {
    var row = el("div", "chips ss-row"), cur = currentSaved();
    if (cur) {
      var b = button("✓ " + t("ss.saved"), "chip on", function () {
        mutate(function (d, now) { return C.setSaved(d, cur, 0, now).data; });
        showToast(t("ss.removed", { n: cur.n })); renderKeepScroll();
      });
      b.setAttribute("aria-pressed", "true");
      b.title = t("ss.unsave");
      row.appendChild(b);
      return row;
    }
    row.appendChild(button("+ " + t("ss.save"), "chip", function () {
      var q = searchQ.trim(), F = FL();
      var def = q || O.groupsOf(F).map(function (k) { return groupText(k, F); }).join(", ") || t("ss.untitled");
      promptDlg(t("ss.save"), t("ss.name"), def.slice(0, 80), t("ss.saveBtn"), function (name) {
        mutate(function (d, now) { return C.setSaved(d, { n: name, q: q, f: F, src: prefs.osrc === "all" ? "" : prefs.osrc }, 1, now).data; });
        showToast(t("ss.done", { n: name })); renderKeepScroll();
      });
    }));
    return row;
  }
  // The save chip follows the words as they are typed (the results below redraw without the bar).
  function ssRowInto(h) {
    h.textContent = "";
    if (O && openOn() && (searchQ.trim() || O.filterOn(FL()))) h.appendChild(saveSearchRow());
  }
  function openSaved(x) {
    searchQ = x.q || ""; onlineQ = searchQ;
    prefs.fl = O.normFilter(x.f || {});
    prefs.osrc = x.src && O.SOURCES[x.src] ? x.src : "all";
    savePrefs();
    renderKeepScroll();
  }
  function savedSection(box) {
    var list = C.savedList(D());
    if (!list.length) return;
    box.appendChild(el("h2", "sub-h", t("ss.title")));
    var wrap = el("div", "lib-list ss-list");
    list.forEach(function (x) {
      var r = el("div", "ss-item");
      var b = el("button", "ss-open");
      b.type = "button";
      b.appendChild(el("span", "ss-n", x.n));
      b.appendChild(el("span", "dim small", savedSummary(x)));
      var seen = ssSeen()[x.k];
      if (seen && seen.at) b.appendChild(el("span", "dim small", t("ss.last", { d: fmtDay(new Date(seen.at).toISOString().slice(0, 10)) })));
      b.addEventListener("click", function () { openSaved(x); });
      r.appendChild(b);
      r.appendChild(button(t("ss.more", { n: x.n }), "icon-btn", function () {
        menuDlg([
          [t("m.rename"), function () { promptDlg(t("m.rename"), t("ss.name"), x.n, t("pl.save"), function (name) { mutate(function (d, now) { return C.setSaved(d, Object.assign({}, x, { n: name }), 1, now).data; }); }); }],
          [t("ss.unsave"), function () { mutate(function (d, now) { return C.setSaved(d, x, 0, now).data; }); showToast(t("ss.removed", { n: x.n })); }, true]
        ], x.n);
      }, I.more));
      wrap.appendChild(r);
    });
    box.appendChild(wrap);
  }
  // "New since last visit": per device, the result keys each saved search
  // has shown (hashed, capped). Lost or blocked storage only loses the marks.
  var SS_SEEN = "oros-music-ss-seen", ssSeenMem = null, ssBase = {};
  function ssSeen() {
    if (ssSeenMem) return ssSeenMem;
    try { ssSeenMem = JSON.parse(localStorage.getItem(SS_SEEN) || "{}") || {}; } catch (e) { ssSeenMem = {}; }
    if (typeof ssSeenMem !== "object" || Array.isArray(ssSeenMem)) ssSeenMem = {};
    return ssSeenMem;
  }
  // Called with every result key a saved search shows; returns the keys new since the last visit.
  function ssMark(k, keys) {
    var all = ssSeen(), rec = all[k] && Array.isArray(all[k].h) ? all[k] : null;
    if (!(k in ssBase)) ssBase[k] = rec ? { at: rec.at, h: rec.h.slice() } : null;
    var base = ssBase[k], hs = keys.map(function (x) { return C.hash(String(x)); });
    var fresh = base ? keys.filter(function (x, i) { return base.h.indexOf(hs[i]) < 0; }) : [];
    var h = (rec ? rec.h : []).slice();
    hs.forEach(function (x) { if (h.indexOf(x) < 0) h.push(x); });
    if (h.length > 3000) h = h.slice(h.length - 3000);
    all[k] = { at: Date.now(), h: h };
    Object.keys(all).forEach(function (id) { if (!C.savedList(D()).some(function (x) { return x.k === id; })) delete all[id]; });
    try { localStorage.setItem(SS_SEEN, JSON.stringify(all)); } catch (e) {}
    return fresh;
  }
  function renderSearch(m) {
    var bar = el("div", "search-bar");
    var inp = el("input");
    inp.id = "q"; inp.type = "search"; inp.placeholder = t("search.ph"); inp.value = searchQ;
    inp.setAttribute("aria-label", t("search.ph"));
    inp.autocomplete = "off";
    var timer = null;
    var refresh = function () { var h = $("ss-hold"); if (h) ssRowInto(h); var r = $("search-res"); if (r) { r.textContent = ""; searchResults(r); } };
    inp.addEventListener("input", function () {
      searchQ = inp.value;
      clearTimeout(timer);
      timer = setTimeout(refresh, 150);
      // The open catalogues are asked only once the typing stops.
      clearTimeout(onlineTimer);
      onlineTimer = setTimeout(function () { if (onlineQ !== searchQ.trim()) { onlineQ = searchQ.trim(); refresh(); } }, 800);
    });
    inp.addEventListener("keydown", function (e) {
      if (e.key !== "Enter") return;
      clearTimeout(onlineTimer);
      if (onlineQ !== searchQ.trim()) { onlineQ = searchQ.trim(); refresh(); }
    });
    var row = el("div", "search-row");
    row.appendChild(inp);
    if (O) {
      var nOn = O.groupsOf(FL()).length;
      var fb = button(t("fl.btn"), "icon-btn fl-btn" + (nOn ? " on" : ""), filtersDlg, I.filter);
      fb.id = "fl-btn";
      fb.setAttribute("aria-haspopup", "dialog");
      if (nOn) { fb.setAttribute("aria-label", t("fl.btnN", { n: nOn })); fb.title = t("fl.btnN", { n: nOn }); fb.appendChild(el("span", "fl-n", String(nOn))); }
      row.appendChild(fb);
    }
    bar.appendChild(row);
    m.appendChild(bar);
    if (O && O.filterOn(FL())) m.appendChild(filterChips());
    var hold = el("div", "");
    hold.id = "ss-hold";
    ssRowInto(hold);
    m.appendChild(hold);
    var res = el("div", "");
    res.id = "search-res";
    m.appendChild(res);
    searchResults(res);
  }
  function searchResults(box) {
    var q = searchQ.trim();
    if (C.embedUrl(q)) { embedFound(box, q); return; }
    if (!q && O && O.filterOn(FL())) { exploreResults(box); return; }
    if (!q) {
      if (O && openOn()) savedSection(box);
      if (openOn()) {
        box.appendChild(el("h2", "sub-h", t("home.genres")));
        var og = el("div", "genre-grid");
        O.OPEN_GENRES.forEach(function (g) {
          var b = el("button", "genre");
          b.type = "button";
          b.style.setProperty("--hue", parseInt(C.hash(g[0]).slice(0, 4), 36) % 360);
          b.appendChild(el("span", "", O.genreName(g[0], LANG)));
          b.appendChild(el("span", "dim small", t("kind.free")));
          b.addEventListener("click", function () { openView({ kind: "ogenre", id: g[0] }); });
          og.appendChild(b);
        });
        box.appendChild(og);
      }
      if (!tracks.length) { if (!openOn()) box.appendChild(el("p", "empty", t("search.hint"))); return; }
      var gs = genresAll();
      if (gs.length) {
        box.appendChild(el("h2", "sub-h", t("search.genres")));
        var grid = el("div", "genre-grid");
        gs.forEach(function (g) {
          var b = el("button", "genre");
          b.type = "button";
          b.style.setProperty("--hue", parseInt(C.hash(C.fold(g.n)).slice(0, 4), 36) % 360);
          b.appendChild(el("span", "", g.n));
          b.appendChild(el("span", "dim small", nSongs(g.list.length)));
          b.addEventListener("click", function () { openView({ kind: "genre", id: g.k }); });
          grid.appendChild(b);
        });
        box.appendChild(grid);
      } else box.appendChild(el("p", "empty", t("search.hint")));
      return;
    }
    var F = FL(), fOn = !!(O && O.filterOn(F)), locMiss = fOn ? O.filterMissing("loc", F) : [];
    var r = fOn && locMiss.length ? { songs: [], albums: [], artists: [] } : C.search(fOn ? tracks.filter(function (x) { return O.localPasses(x, F); }) : tracks, q, LANG);
    if (fOn && locMiss.length && tracks.length) box.appendChild(el("p", "dim small o-note fl-skip", t("fl.skipMine", { f: missText(locMiss) })));
    var w = C.words(q);
    var pls = D().pls.filter(function (p) { var f = C.fold(p.n); return w.every(function (x) { return f.indexOf(x) >= 0; }); });
    var mine = fOn ? [] : mineMatches(w, r.songs);
    if (!r.songs.length && !r.albums.length && !r.artists.length && !pls.length && !mine.length && !openOn() && !svLib().length && !A) { box.appendChild(el("p", "empty", t("search.none", { q: q }))); return; }
    if (r.songs.length) {
      box.appendChild(el("h2", "sub-h", t("sec.songs")));
      box.appendChild(rowList(r.songs.slice(0, 30), { src: { kind: "search", id: q, n: q } }));
    }
    if (r.artists.length) {
      box.appendChild(el("h2", "sub-h", t("sec.artists")));
      var ca = el("div", "cards"); r.artists.slice(0, 20).forEach(function (a) { ca.appendChild(artistCard(a)); }); box.appendChild(ca);
    }
    if (r.albums.length) {
      box.appendChild(el("h2", "sub-h", t("sec.albums")));
      var cb = el("div", "cards"); r.albums.slice(0, 20).forEach(function (a) { cb.appendChild(albumCard(a)); }); box.appendChild(cb);
    }
    if (mine.length) mineSection(box, mine, q);
    if (pls.length) {
      box.appendChild(el("h2", "sub-h", t("sec.pls")));
      var cp = el("div", "cards"); pls.forEach(function (p) { cp.appendChild(plCard(p)); }); box.appendChild(cp);
    }
    if (!fOn && q.length >= 2) audioResults(box, q);   // AUDIO-1 K4
    if (SV && q.length >= 2 && !fOn) serverResults(box, q);
    if (!fOn && C.nameOk(q)) emSearch(box, q);
    if (!fOn && C.nameOk(q)) ytSpSearch(box, q);
    if (!fOn && q.trim().length >= 2) dzMcSearch(box, q);
    if (A && O && q.length >= 2 && !fOn) mbResults(box, q);
    if (openOn() && q.length >= 2) onlineResults(box, q);
  }
  // AUDIO-1 K4 («Η αναζήτηση βρίσκει μαζί τραγούδια, σταθμούς και
  // podcasts»): your favourite stations and your podcasts (shows and the
  // episodes this device keeps) that match, through the shell's search
  // of the Radio and Podcasts tabs (their search.js, read-only, a locked
  // app left out), and a search of the station directory and of the
  // podcast catalogues for the same words in their tab.
  function audioResults(box, q) {
    var sec = el("section", "sec au-sec");
    sec.appendChild(el("h2", "sub-h", t("sec.audio")));
    var hold = el("div", "cards");
    sec.appendChild(hold);
    var row = el("div", "chips wrap au-go");
    row.appendChild(button(t("au.inRadio", { q: q }), "chip", function () { window.__orosOpenAt({ tab: "radio", q: q }); }));
    row.appendChild(button(t("au.inPods", { q: q }), "chip", function () { window.__orosOpenAt({ tab: "podcasts", q: q }); }));
    sec.appendChild(row);
    box.appendChild(sec);
    var P = null;
    try { P = window.parent && window.parent !== window ? window.parent.orosAssistSearch : null; } catch (e) { P = null; }
    if (typeof P !== "function") return;
    Promise.resolve(P(q, ["radio", "podcasts"])).then(function (groups) {
      if (!sec.isConnected || searchQ.trim() !== q || !Array.isArray(groups)) return;
      var n = 0;
      groups.forEach(function (g) {
        if (!g || !Array.isArray(g.hits)) return;
        g.hits.slice(0, 8).forEach(function (h) {
          if (!h || typeof h.title !== "string") return;
          var tg = h.target, go = null, sub = "", ic = I.globe;
          if (g.id === "radio" && typeof tg === "string" && tg) {
            sub = t("au.station");
            go = function () { window.__orosOpenAt({ tab: "radio", station: tg }); };
          } else if (g.id === "podcasts" && tg && typeof tg === "object" && typeof tg.show === "string") {
            ic = I.rss;
            sub = typeof tg.ep === "string" ? t("au.ep", { s: typeof h.text === "string" ? h.text : "" }) : t("au.show");
            go = function () { window.__orosOpenAt({ tab: "podcasts", show: tg.show, ep: typeof tg.ep === "string" ? tg.ep : undefined }); };
          }
          if (!go) return;
          hold.appendChild(card(cover("", h.title, "", ic), h.title, sub, go));
          n++;
        });
      });
      if (!n) hold.remove();
    }, function () { hold.remove(); });
  }
  // MU-FIND2: songs of the free catalogues and your servers that you
  // liked, keep in a playlist or played lately (they are not files on
  // this device, so the library search above does not see them), and
  // their artists.
  function mineMatches(w, have) {
    var seen = {}, out = [];
    (have || []).forEach(function (x) { if (x && x.k) seen[x.k] = 1; });
    var add = function (x) {
      if (!x || !x.k || seen[x.k] || x.p || !C.matches(x, w)) return;
      var r = playable(x);
      if (!r || r.p) return;   // a file on this device is in Songs already
      seen[x.k] = 1;
      out.push(r);
    };
    C.likedList(D()).forEach(function (l) { if (l.on !== 0) add(l); });
    D().pls.forEach(function (p) { p.it.forEach(add); });
    try { var h = H && typeof H.history === "function" ? H.history() : null; if (h && Array.isArray(h.r)) h.r.forEach(add); } catch (e) {}
    return out.slice(0, 50);
  }
  function mineSection(box, mine, q) {
    var w = C.words(q), arts = [], seenA = {};
    mine.forEach(function (r) {
      var id = O && isOpen(r) ? oArtistId(r) : "";
      if (!id || seenA[id] || !r.a || !w.every(function (x) { return C.fold(r.a).indexOf(x) >= 0; })) return;
      seenA[id] = 1;
      arts.push({ id: id, n: r.a, art: r.art });
    });
    box.appendChild(el("h2", "sub-h", t("sec.mine")));
    if (arts.length) {
      var ca = el("div", "cards");
      arts.slice(0, 12).forEach(function (a) {
        ca.appendChild(card(cover(a.art, a.n, "round", I.user), a.n, t("kind.artist"), function () { openView({ kind: "oartist", id: a.id, n: a.n }); }));
      });
      box.appendChild(ca);
    }
    box.appendChild(rowList(mine, { src: { kind: "search", id: q, n: q } }));
  }
  var onlineQ = "", onlineTimer = null;
  function onlineResults(box, q) {
    var sec = section(box, t("o.title"));
    var chips = el("div", "chips");
    if (prefs.osrc !== "all" && !srcOn(prefs.osrc)) prefs.osrc = "all";
    ["all"].concat(O.SOURCE_ORDER.filter(srcOn)).forEach(function (k) {
      var b = button(k === "all" ? t("o.all") : srcName(k), "chip" + (prefs.osrc === k ? " on" : ""), function () { prefs.osrc = k; savePrefs(); renderKeepScroll(); });
      b.setAttribute("aria-pressed", prefs.osrc === k ? "true" : "false");
      chips.appendChild(b);
    });
    sec.appendChild(chips);
    if (onlineQ !== q) { sec.appendChild(el("p", "dim small o-note", t("o.wait"))); return; }
    var all = prefs.osrc === "all", src = { kind: "osearch", id: q, n: q || t("fl.title") };
    // MU-FIND1: a source that cannot honour a filter is left out, with a line saying why.
    var F = FL(), fOn = O.filterOn(F), sig = fOn ? "|" + O.filterSig(F) : "", skipped = [];
    var o = fOn ? { q: q, f: F } : { q: q };
    var miss = function (sk) { var l = fOn ? O.filterMissing(sk, F) : []; if (l.length) skipped.push(t("fl.skipOne", { s: srcName(sk), f: missText(l) })); return l.length > 0; };
    O.IA_SOURCES.forEach(function (sk) {
      if ((!all && prefs.osrc !== sk) || !srcOn(sk) || miss(sk)) return;
      var kI = "s|" + sk + "|" + q + sig, fi = feed(kI, fSrc(sk, o));
      sec.appendChild(el("h3", "sub-h", t("o.albums", { s: srcName(sk) })));
      var ci = el("div", all ? "cards" : "grid");
      fi.list.forEach(function (a) { ci.appendChild(oAlbumCard(a)); });
      if (fi.list.length) sec.appendChild(ci);
      feedStatus(sec, kI, srcName(sk));
    });
    ["jm", "ov", "cc", "km", "fw", "au", "eu", "dp"].forEach(function (sk) {
      if (!all && prefs.osrc !== sk) return;
      if (!srcOn(sk) || miss(sk)) return;
      // Audius, Funkwhale, Europeana and DPLA need words or a filter (no "everything" list).
      if ((sk === "au" || sk === "fw" || sk === "eu" || sk === "dp") && !q && !fOn) return;
      sec.appendChild(el("h3", "sub-h", t("o.songs", { s: srcName(sk) })));
      if (KEYS[sk] && !KEYS[sk].get()) { sec.appendChild(keyNote(sk)); return; }
      var k = "s|" + sk + "|" + q + sig, f = feed(k, fSrc(sk, o));
      if (sk === "au") sec.appendChild(el("p", "dim small sec-note", t("au.note")));
      if (sk === "dp") sec.appendChild(el("p", "dim small sec-note", t("dp.note")));
      if (sk === "fw") sec.appendChild(el("p", "dim small sec-note", t("fw.note")));
      if (f.list.length) sec.appendChild(rowList(f.list, { src: src }));
      feedStatus(sec, k, srcName(sk));
    });
    // MU-DIG: what a saved search shows for the first time since the last visit.
    var cur = currentSaved();
    if (cur) {
      var keys = [], byKey = {};
      Object.keys(feeds).forEach(function (fk) {
        if (fk.indexOf("s|") !== 0 || fk.slice(fk.indexOf("|", 2) + 1) !== q + sig) return;
        feeds[fk].list.forEach(function (x) { var id = x.k || (x.s + ":" + x.id); if (byKey[id]) return; keys.push(id); byKey[id] = x; });
      });
      var fresh = ssMark(cur.k, keys);
      if (fresh.length) {
        var nb = el("div", "ss-new");
        nb.appendChild(el("h3", "sub-h", t("ss.new", { n: fresh.length })));
        var songs = fresh.map(function (id) { return byKey[id]; }).filter(function (x) { return x && x.k; });
        var albums = fresh.map(function (id) { return byKey[id]; }).filter(function (x) { return x && !x.k; });
        if (albums.length) { var ca = el("div", "cards"); albums.forEach(function (a) { ca.appendChild(oAlbumCard(a)); }); nb.appendChild(ca); }
        if (songs.length) nb.appendChild(rowList(songs, { src: src }));
        sec.insertBefore(nb, chips.nextSibling);
      }
    }
    if (skipped.length) {
      var note = el("div", "o-note fl-skip");
      note.appendChild(el("span", "dim small", t("fl.skipped") + " " + skipped.join(" · ")));
      sec.appendChild(note);
    }
  }
  // ---------- Search filters (MU-FIND1) ----------
  function FL() { return O ? O.normFilter(prefs.fl) : {}; }
  function setFL(F) { prefs.fl = O ? O.normFilter(F) : {}; savePrefs(); renderKeepScroll(); }
  // "genre, country" for the groups a source cannot honour.
  function missText(groups) {
    return groups.map(function (k) { var w = t("fl.g." + k); return w.toLocaleLowerCase(loc()); }).join(", ");
  }
  function durName(d) { return t("fl.dur." + d); }
  // The value of one group, as a chip shows it.
  function groupText(k, F) {
    if (k === "g") return O.genreName(F.g, LANG);
    if (k === "cc") return regionName(F.cc);
    if (k === "dur") return durName(F.dur);
    if (k === "lic") return [F.pd ? t("fl.pd") : "", F.com ? t("fl.com") : "", F.mod ? t("fl.mod") : ""].filter(Boolean).join(" + ");
    if (k === "y") return F.y0 && F.y1 ? F.y0 + "–" + F.y1 : F.y0 ? t("fl.from", { y: F.y0 }) : t("fl.to", { y: F.y1 });
    if (k === "vi") return t(F.vi === "v" ? "fl.vocal" : "fl.instr");
    if (k === "mood") return O.moodName(F.mood, LANG);
    if (k === "sp") return t("fl.sp." + F.sp);
    if (k === "gd") return t("fl.gd." + F.gd);
    if (k === "ae") return t("fl.ae." + F.ae);
    if (k === "off") return t("fl.off");
    if (k === "ll") return t("fl.ll");
    return "";
  }
  var GROUP_KEYS = { g: ["g"], cc: ["cc"], dur: ["dur"], lic: ["pd", "com", "mod"], y: ["y0", "y1"], vi: ["vi"], mood: ["mood"], sp: ["sp"], gd: ["gd"], ae: ["ae"], off: ["off"], ll: ["ll"] };
  function filterChips() {
    var F = FL(), row = el("div", "chips wrap fl-chips");
    row.setAttribute("aria-label", t("fl.active"));
    O.groupsOf(F).forEach(function (k) {
      var b = button("", "chip on fl-chip", function () {
        var G = Object.assign({}, F);
        GROUP_KEYS[k].forEach(function (x) { delete G[x]; });
        setFL(G);
      });
      var label = t("fl.g." + k) + ": " + groupText(k, F);
      b.appendChild(el("span", "", groupText(k, F)));
      b.appendChild(el("span", "fl-x", "×"));
      b.setAttribute("aria-label", t("fl.remove", { f: label }));
      b.title = t("fl.remove", { f: label });
      row.appendChild(b);
    });
    row.appendChild(button(t("fl.clear"), "chip", function () { setFL({ sort: F.sort }); }));
    return row;
  }
  // No words, filters on: the songs on this device that pass, then the open catalogues.
  function exploreResults(box) {
    var F = FL(), miss = O.filterMissing("loc", F);
    if (tracks.length) {
      if (miss.length) box.appendChild(el("p", "dim small o-note fl-skip", t("fl.skipMine", { f: missText(miss) })));
      else {
        var mine = C.sortTracks(tracks.filter(function (x) { return O.localPasses(x, F); }), "title", LANG);
        box.appendChild(el("h2", "sub-h", t("fl.mine")));
        if (mine.length) box.appendChild(rowList(mine.slice(0, 100), { src: { kind: "search", id: "", n: t("fl.title") } }));
        else box.appendChild(el("p", "dim small o-note", t("o.none")));
      }
    }
    if (openOn()) onlineResults(box, "");
    else box.appendChild(el("p", "empty", t("fl.needOpen")));
  }
  // ---------- Sources (MU-SRC) ----------
  function keyNote(sk) {
    var p = el("div", "o-note");
    p.appendChild(el("span", "dim small", t(sk + ".needKey")));
    p.appendChild(button(t("eu.addKey"), "pill small-pill", sourcesDlg));
    return p;
  }
  function sourcesDlg() {
    var dlg = makeDialog("mu-sources", "menu-dlg");
    dlg.addEventListener("close", function () { setTimeout(renderKeepScroll, 0); });
    dlg.appendChild(el("h2", "dlg-title", t("src.title")));
    dlg.appendChild(el("p", "dim small dlg-sub", t("src.hint")));
    O.SOURCE_ORDER.forEach(function (sk) {
      var lab = el("label", "check");
      var c = el("input");
      c.type = "checkbox"; c.checked = srcOn(sk);
      c.addEventListener("change", function () {
        prefs.soff = prefs.soff.filter(function (x) { return x !== sk; });
        if (!c.checked) prefs.soff.push(sk);
        savePrefs(); renderKeepScroll();
      });
      lab.appendChild(c);
      lab.appendChild(el("span", "", srcName(sk)));
      dlg.appendChild(lab);
      dlg.appendChild(el("p", "dim small", t("src." + sk)));
    });
    // MU-SRC2: free music elsewhere, as links only (its licence does not let other apps play it).
    dlg.appendChild(el("h3", "sub-h", t("src.more")));
    var moby = el("a", "link", "mobygratis.com");
    moby.href = "https://mobygratis.com/"; moby.target = "_blank"; moby.rel = "noopener noreferrer";
    moby.addEventListener("click", function (e) { e.preventDefault(); openExt(moby.href); });
    dlg.appendChild(el("p", "")).appendChild(moby);
    dlg.appendChild(el("p", "dim small", t("src.moby")));
    // Europeana and DPLA: the person's own keys.
    var L = window.OrosMusicLB;
    if (L && typeof L.saveSecret === "function") ["eu", "dp"].concat(emOn("yt") ? ["yt"] : []).forEach(function (sk) { dlg.appendChild(keyForm(sk, L, dlg)); });
    dlg.appendChild(el("div", "dlg-btns")).appendChild(button(t("close"), "txt-btn", function () { dlg.close(); }));
    openDialog(dlg);
  }
  function keyForm(sk, L, dlg) {
    var K = KEYS[sk], form = el("form", "");
    var f0 = el("label", "field");
    f0.appendChild(el("span", "dim small", t(sk + ".key")));
    var inp = el("input");
    inp.type = "password"; inp.autocomplete = "off"; inp.spellcheck = false; inp.maxLength = K.max;
    inp.setAttribute("autocapitalize", "none");
    inp.placeholder = K.get() ? t("eu.keySaved") : t("eu.keyPh");
    f0.appendChild(inp);
    form.appendChild(f0);
    var get = el("a", "link small", t(sk + ".getKey"));
    get.href = K.url; get.target = "_blank"; get.rel = "noopener noreferrer";
    get.addEventListener("click", function (e) { e.preventDefault(); openExt(get.href); });
    form.appendChild(el("p", "dim small")).appendChild(get);
    form.appendChild(el("p", "dim small", t(sk + ".keyHint")));
    var row = el("div", "dlg-btns");
    if (K.get()) row.appendChild(button(t("eu.forget"), "txt-btn danger", function () { L.forgetSecret(K.name).then(function () { K.set(null); dlg.close(); showToast(t(sk + ".forgot")); renderKeepScroll(); }); }));
    var ok = el("button", "txt-btn accent", t("eu.save"));
    ok.type = "submit";
    row.appendChild(ok);
    form.appendChild(row);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var v = inp.value.trim();
      if (!K.ok(v)) { showToast(t(sk + ".badKey")); inp.focus(); return; }
      L.saveSecret(K.name, v).then(function () {
        K.set(v);
        Object.keys(feeds).forEach(function (k) { if (k.indexOf("|" + sk + "|") >= 0) delete feeds[k]; });
        dlg.close(); showToast(t(sk + ".saved")); renderKeepScroll();
      }, function () { showToast(t("eu.saveErr")); });
    });
    return form;
  }
  function filtersDlg() {
    var F = FL();
    var dlg = makeDialog("mu-filters", "menu-dlg fl-dlg");
    dlg.setAttribute("aria-labelledby", "fl-title");
    var form = el("form", "");
    form.method = "dialog";
    var h = el("h2", "dlg-title", t("fl.title"));
    h.id = "fl-title";
    form.appendChild(h);
    form.appendChild(el("p", "dim small dlg-sub", t("fl.hint")));
    var grid = el("div", "fl-grid");
    function sel(label, opts, val, note) {
      var lab = el("label", "field");
      lab.appendChild(el("span", "dim small", label + (note ? " · " + note : "")));
      var s0 = el("select");
      opts.forEach(function (x) { var o = el("option", "", x[1]); o.value = x[0]; if (String(val || "") === x[0]) o.selected = true; s0.appendChild(o); });
      lab.appendChild(s0);
      grid.appendChild(lab);
      return s0;
    }
    var any = [["", t("fl.any")]];
    var gS = sel(t("fl.g.g"), any.concat(O.OPEN_GENRES.map(function (g) { return [g[0], O.genreName(g[0], LANG)]; })), F.g);
    var col = typeof Intl !== "undefined" && Intl.Collator ? new Intl.Collator(loc()) : null;
    var ccs = O.countryCodes().map(function (c) { return [c, regionName(c)]; }).sort(function (a, b) { return col ? col.compare(a[1], b[1]) : a[1] < b[1] ? -1 : 1; });
    var cS = sel(t("fl.g.cc"), any.concat(ccs), F.cc, t("fl.ccNote"));
    var dS = sel(t("fl.g.dur"), any.concat(["s", "m", "l", "xl"].map(function (d) { return [d, durName(d)]; })), F.dur);
    var vS = sel(t("fl.g.vi"), any.concat([["v", t("fl.vocal")], ["i", t("fl.instr")]]), F.vi);
    var mS = sel(t("fl.g.mood"), any.concat(O.MOODS.map(function (x) { return [x[0], O.moodName(x[0], LANG)]; })), F.mood, "Jamendo");
    var pS = sel(t("fl.g.sp"), any.concat(O.SPEEDS.map(function (x) { return [x, t("fl.sp." + x)]; })), F.sp, "Jamendo");
    var gdS = sel(t("fl.g.gd"), any.concat([["female", t("fl.gd.female")], ["male", t("fl.gd.male")]]), F.gd, "Jamendo");
    var aS = sel(t("fl.g.ae"), any.concat([["acoustic", t("fl.ae.acoustic")], ["electric", t("fl.ae.electric")]]), F.ae, "Jamendo");
    var sS = sel(t("fl.sort"), [["", t("fl.sort.rel")], ["pop", t("fl.sort.pop")], ["new", t("fl.sort.new")], ["dig", t("fl.sort.dig")]], F.sort);
    form.appendChild(grid);
    // Years
    var yr = el("div", "fl-years");
    function yIn(label, v) {
      var lab = el("label", "field");
      lab.appendChild(el("span", "dim small", label));
      var i0 = el("input");
      i0.type = "number"; i0.inputMode = "numeric"; i0.min = "1800"; i0.max = "2100"; i0.step = "1"; i0.placeholder = label;
      if (v) i0.value = String(v);
      lab.appendChild(i0);
      yr.appendChild(lab);
      return i0;
    }
    var y0 = yIn(t("fl.y0"), F.y0), y1 = yIn(t("fl.y1"), F.y1);
    form.appendChild(el("h3", "sub-h", t("fl.g.y")));
    form.appendChild(yr);
    // Licence + offline
    form.appendChild(el("h3", "sub-h", t("fl.g.lic")));
    function chk(key, label, on, hint) {
      var lab = el("label", "toggle-row fl-check");
      var c = el("input");
      c.type = "checkbox"; c.checked = !!on;
      lab.appendChild(c);
      var tx = el("span", "");
      tx.appendChild(el("span", "", label));
      if (hint) tx.appendChild(el("span", "dim small fl-hint", hint));
      lab.appendChild(tx);
      form.appendChild(lab);
      return c;
    }
    var pdC = chk("pd", t("fl.pd"), F.pd, t("fl.pdHint"));
    var comC = chk("com", t("fl.com"), F.com, t("fl.comHint"));
    var modC = chk("mod", t("fl.mod"), F.mod, t("fl.modHint"));
    form.appendChild(el("h3", "sub-h", t("fl.g.off")));
    var offC = chk("off", t("fl.off"), F.off, t("fl.offHint"));
    var llC = chk("ll", t("fl.ll"), F.ll, t("fl.llHint"));
    var row = el("div", "dlg-btns");
    row.appendChild(button(t("fl.clear"), "txt-btn", function () { dlg.close(); setFL({}); }));
    row.appendChild(button(t("cancel"), "txt-btn", function () { dlg.close(); }));
    var ok = el("button", "txt-btn accent", t("fl.apply"));
    ok.type = "submit";
    row.appendChild(ok);
    form.appendChild(row);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var G = { g: gS.value, cc: cS.value, dur: dS.value, vi: vS.value, mood: mS.value, sp: pS.value, gd: gdS.value, ae: aS.value, sort: sS.value,
        y0: y0.value, y1: y1.value, pd: pdC.checked ? 1 : 0, com: comC.checked ? 1 : 0, mod: modC.checked ? 1 : 0, off: offC.checked ? 1 : 0, ll: llC.checked ? 1 : 0 };
      dlg.close();
      setFL(G);
    });
    dlg.appendChild(form);
    openDialog(dlg);
    gS.focus();
  }
  function renderLib(m) {
    var chips = el("div", "chips");
    ["pl", "songs", "albums", "artists", "genres", "folders"].concat(O ? ["offline"] : [], SV ? ["servers"] : []).forEach(function (k) {
      var b = button(t("lib." + k), "chip" + (prefs.lib === k ? " on" : ""), function () { prefs.lib = k; savePrefs(); renderAll(); });
      b.setAttribute("aria-pressed", prefs.lib === k ? "true" : "false");
      chips.appendChild(b);
    });
    m.appendChild(chips);
    // The chosen chip stays in sight on a narrow screen.
    var onChip = chips.querySelector(".chip.on");
    if (onChip) requestAnimationFrame(function () { if (onChip.offsetLeft + onChip.offsetWidth > chips.clientWidth) chips.scrollLeft = onChip.offsetLeft - 12; });
    if (prefs.lib === "offline") {
      var offSrc = { kind: "offline", id: "", n: t("lib.offline") }, offL = offRows();
      if (!offL.length) { m.appendChild(el("p", "empty", t("off.empty"))); return; }
      m.appendChild(el("p", "dim small o-note", t("s.offInfo", { n: nSongs(offL.length), s: fmtSize(offSize()) })));
      m.appendChild(playBar(offL, offSrc));
      m.appendChild(rowList(offL, { src: offSrc }));
      return;
    }
    if (prefs.lib === "servers" && SV) { renderServers(m); return; }
    if (!tracks.length && prefs.lib !== "pl") { emptyHero(m); return; }
    if (prefs.lib === "pl") {
      var list = el("div", "lib-list");
      list.appendChild(libRow(likedCover("sm"), t("lib.liked"), t("kind.pl") + " · " + nSongs(C.likedList(D()).length), function () { openView({ kind: "liked" }); }));
      D().pls.slice().sort(function (a, b) { return b.m - a.m; }).forEach(function (p) {
        list.appendChild(libRow(collage(p.it.map(function (r) { return playable(r) || r; }), "sm"), p.n, t("kind.pl") + " · " + nSongs(p.it.length), function () { openView({ kind: "pl", id: p.id }); }));
      });
      list.appendChild(libRow(cover("", "+", "sm", I.plus), t("lib.newPl"), "", function () { newPlaylist([], function (id) { openView({ kind: "pl", id: id }); }); }));
      m.appendChild(list);
      if (!tracks.length) { emptyHero(m); freeSection(m); }
    } else if (prefs.lib === "songs") {
      var bar = el("div", "list-bar");
      bar.appendChild(el("span", "dim small", nSongs(tracks.length)));
      bar.appendChild(el("span", "spacer"));
      var sel = el("select", "sort");
      sel.setAttribute("aria-label", t("sort.by"));
      ["title", "artist", "album", "added"].forEach(function (k) { var o = el("option", "", t("sort." + k)); o.value = k; if (prefs.sort === k) o.selected = true; sel.appendChild(o); });
      sel.addEventListener("change", function () { prefs.sort = sel.value; savePrefs(); renderAll(); });
      bar.appendChild(sel);
      m.appendChild(bar);
      var sorted = C.sortTracks(tracks, prefs.sort, LANG);
      m.appendChild(playBar(sorted, { kind: "all", id: "", n: t("now.lib") }));
      m.appendChild(rowList(sorted, { src: { kind: "all", id: "", n: t("now.lib") } }));
    } else if (prefs.lib === "albums") {
      var g = el("div", "grid");
      albumsAll().forEach(function (a) { g.appendChild(albumCard(a)); });
      m.appendChild(g);
      var loose = tracks.filter(function (r) { return !r.al; });
      if (loose.length) {
        m.appendChild(el("h2", "sub-h", t("unknown.album")));
        m.appendChild(rowList(C.sortTracks(loose, "title", LANG), { src: { kind: "all", id: "", n: t("unknown.album") } }));
      }
    } else if (prefs.lib === "artists") {
      var fl = A ? C.followed(D(), LANG) : [];
      if (fl.length) {
        m.appendChild(el("h2", "sub-h", t("mb.yours")));
        var lf = el("div", "lib-list");
        fl.forEach(function (f) { lf.appendChild(libRow(cover(f.im || "", f.n, "sm round", I.user), f.n, t("mb.followingKind"), function () { openView({ kind: "mba", id: f.k, n: f.n }); })); });
        m.appendChild(lf);
        if (artistsAll().length) m.appendChild(el("h2", "sub-h", t("mb.onDevice")));
      }
      var la = el("div", "lib-list");
      artistsAll().forEach(function (a) { la.appendChild(libRow(cover(a.art, a.n, "sm round", I.user), a.n, t("kind.artist") + " · " + nSongs(a.list.length), function () { openView({ kind: "artist", id: a.k }); })); });
      m.appendChild(la);
    } else if (prefs.lib === "genres") {
      var lg = el("div", "lib-list");
      genresAll().forEach(function (g2) { lg.appendChild(libRow(cover("", g2.n, "sm"), g2.n, nSongs(g2.list.length), function () { openView({ kind: "genre", id: g2.k }); })); });
      if (!genresAll().length) m.appendChild(el("p", "empty", t("lib.empty")));
      m.appendChild(lg);
    } else if (prefs.lib === "folders") {
      renderFolder(m, LIB.ROOT);
    }
  }
  function renderFolder(m, dir) {
    var fv = C.folderView(tracks, LIB.ROOT, dir);
    var lf = el("div", "lib-list");
    fv.dirs.forEach(function (d) { lf.appendChild(libRow(cover("", d.n, "sm", I.folder), d.n, nSongs(d.c), function () { openView({ kind: "folder", id: d.p }); })); });
    m.appendChild(lf);
    if (fv.files.length) {
      m.appendChild(playBar(fv.files, { kind: "folder", id: dir, n: dir.split("/").pop() }));
      m.appendChild(rowList(fv.files, { src: { kind: "folder", id: dir, n: dir.split("/").pop() } }));
    }
    if (!fv.dirs.length && !fv.files.length) m.appendChild(el("p", "empty", t("lib.empty")));
    var open = button(t("s.folder"), "pill small-pill", openInFiles);
    m.appendChild(el("div", "center pad")).appendChild(open);
  }
  function libRow(art, title, sub, fn) {
    var b = el("button", "lib-row");
    b.type = "button";
    b.appendChild(art);
    var tx = el("span", "lr-text");
    tx.appendChild(el("span", "lr-t", title));
    if (sub) tx.appendChild(el("span", "lr-s dim", sub));
    b.appendChild(tx);
    b.addEventListener("click", fn);
    return b;
  }
  function pageHead(m, art, kind, title, sub, list, src, extra) {
    var h = el("div", "page-head");
    h.appendChild(art);
    var tx = el("div", "ph-text");
    tx.appendChild(el("span", "dim small up", kind));
    tx.appendChild(el("h1", "", title));
    if (sub) tx.appendChild(sub);
    h.appendChild(tx);
    m.appendChild(h);
    if (list) m.appendChild(playBar(list, src, extra));
    else if (extra && extra.length) { var bar = el("div", "play-bar"); extra.forEach(function (x) { bar.appendChild(x); }); m.appendChild(bar); }
  }
  // list = rows, or a live list of a free music page (liveFeeds): Play
  // and Shuffle then take the songs that are there when tapped, wait for
  // the ones still loading, or play its first album (MU-EMPTY1).
  function playBar(list, src, extra) {
    var bar = el("div", "play-bar");
    var playing = isPlayingFrom(src);
    var go = function (shf) { if (list && list.live) playLive(list, src, shf); else playRows(list, -1, src, shf); };
    // Playing this list now: the button pauses it. Otherwise (also with
    // this list's song paused, or back from the last session) it starts
    // the list from its first song (MU-ORDER1); the player bar resumes.
    var on = playing && H.getState().playing;
    var pb = button(on ? t("pause") : t("play"), "big-play", function () {
      if (isPlayingFrom(src) && H.getState().playing) { H.toggle(); return; }
      go(false);
    }, on ? I.pause : I.play);
    pb.setAttribute("data-src", JSON.stringify(src));
    bar.appendChild(pb);
    bar.appendChild(button(t("shuffle"), "icon-btn", function () { go(true); }, I.shuffle));
    if (extra) extra.forEach(function (x) { bar.appendChild(x); });
    return bar;
  }
  // The songs of these feeds as one live list; alt(shf) plays something
  // else when they have none (true when it did).
  function liveFeeds(keys, alt) {
    var fs = function () { return keys.map(function (k) { return feeds[k]; }).filter(Boolean); };
    return {
      live: 1,
      get: function () { return fs().reduce(function (a, f) { return a.concat(f.list); }, []); },
      busy: function () { return fs().some(function (f) { return f.busy; }); },
      alt: alt || null
    };
  }
  var pendingPlay = null;
  function playLive(L, src, shf) {
    pendingPlay = null;
    var list = L.get();
    if (list.length) { playRows(list, -1, src, shf); return; }
    if (L.busy()) { pendingPlay = { L: L, src: src, shf: shf, until: Date.now() + 30000 }; showToast(t("play.wait")); return; }
    if (!(L.alt && L.alt(shf))) showToast(t("play.none"));
  }
  // A Play tapped while the songs were loading starts when they arrive,
  // if the page is still open (and not after 30 s).
  function playPending() {
    var p = pendingPlay;
    if (!p) return;
    if (Date.now() > p.until || !view || view.kind !== p.src.kind || view.id !== p.src.id) { pendingPlay = null; return; }
    var list = p.L.get();
    if (list.length) { pendingPlay = null; playRows(list, -1, p.src, p.shf); return; }
    if (!p.L.busy()) { pendingPlay = null; if (!(p.L.alt && p.L.alt(p.shf))) showToast(t("play.none")); }
  }
  function isPlayingFrom(src) {
    if (!H) return false;
    var st = H.getState();
    return !!(st.cur && st.src && src && st.src.kind === src.kind && st.src.id === src.id);
  }
  function artistLink(name, cls) {
    var a = el("button", "link " + (cls || ""), name || t("unknown.artist"));
    a.type = "button";
    if (name) a.addEventListener("click", function (e) { e.stopPropagation(); openView({ kind: "artist", id: C.artistKey(name) }); });
    return a;
  }
  // ---------- Liked songs by genre and licence (MU-GEN, MU-LIC) ----------
  // Genres MusicBrainz gives the artists of liked songs that name none
  // (only with Artist pages online): artist name key -> bucket or "".
  var mbGen = {}, mbGenQ = [], mbGenRun = false;
  function mbGenKey(name) { return A ? A.nameKey(String(name || "").replace(/\s+(feat\.?|ft\.?|featuring|with)\s+.*$/i, "")) : ""; }
  function mbGenreOf(name) { var k = mbGenKey(name); return k && mbGen[k] || ""; }
  function mbGenFill(names) {
    if (!A || !A.genreTags || !prefs.mb) return;
    names.forEach(function (n) { var k = mbGenKey(n); if (k && !(k in mbGen) && !mbGenQ.some(function (x) { return x.k === k; })) mbGenQ.push({ k: k, n: n }); });
    if (mbGenRun || !mbGenQ.length) return;
    mbGenRun = true;
    var done = 0;
    var next = function () {
      if (!mbGenQ.length || !prefs.mb || !view || view.kind !== "liked") { mbGenRun = false; if (done) renderKeepScroll(); return; }
      var x = mbGenQ.shift();
      A.genreTags(x.n).then(function (tags) {
        mbGen[x.k] = C.genreBucket(tags) || "";
        done++;
        if (done % 8 === 0 && view && view.kind === "liked") renderKeepScroll();
        next();
      }, function () { mbGenQ = []; mbGenRun = false; if (done && view && view.kind === "liked") renderKeepScroll(); });
    };
    next();
  }
  function genreLabel(g) { return g.b ? t("gb." + g.b) : g.n; }
  function likedItems() {
    return C.likedList(D()).map(function (l) { var r = shown(l); return { like: l, row: r || Object.assign({ _missing: 1 }, l) }; });
  }
  function genreOfKey(k, ch) {
    var l = C.likedList(D()).filter(function (x) { return x.k === k; })[0];
    if (!l) return null;
    return C.likeGenre(l, shown(l) || l, ch || C.genreChoices(D()), mbGenreOf);
  }
  function chipRow(label, all, groups, cur, pick) {
    var wrap = el("div", "lk-filter");
    wrap.appendChild(el("span", "dim small lk-label", label));
    var row = el("div", "chips");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", label);
    var add = function (k, text, n) {
      var b = button(text + " · " + n, "chip" + (cur === k ? " on" : ""), function () { pick(cur === k ? "" : k); });
      b.setAttribute("aria-pressed", cur === k ? "true" : "false");
      row.appendChild(b);
    };
    add("", t("lk.all"), all);
    groups.forEach(function (g) { add(g.k, g.label, g.n); });
    wrap.appendChild(row);
    return wrap;
  }
  function renderLiked(m, v) {
    var items = likedItems(), ch = C.genreChoices(D());
    var gOf = function (it) { return C.likeGenre(it.like, it.row, ch, mbGenreOf); };
    var gKey = function (g) { return g.b || "c:" + C.fold(g.n); };
    var gSel = v.g || "", lSel = v.li || "";
    var byLic = lSel ? items.filter(function (it) { return C.licGroup(it.row) === lSel; }) : items;
    var byGen = gSel ? items.filter(function (it) { return gKey(gOf(it)) === gSel; }) : items;
    var rows = byLic.filter(function (it) { return !gSel || gKey(gOf(it)) === gSel; }).map(function (it) { return it.row; });
    var src = { kind: "liked", id: gSel || lSel ? gSel + "|" + lSel : "", n: t("lib.liked") };
    pageHead(m, likedCover("big"), t("kind.pl"), t("lib.liked"), el("div", "ph-sub dim", nSongs(rows.length)), rows, src);
    if (!items.length) { m.appendChild(el("p", "empty", t("liked.empty"))); return; }
    var setF = function (k, val) { v[k] = val; renderKeepScroll(); };
    var gg = C.genreGroups(byLic, ch, mbGenreOf, LANG);
    if (gSel && !gg.some(function (g) { return g.k === gSel; })) {
      var gx = C.genreGroups(items, ch, mbGenreOf, LANG).filter(function (g) { return g.k === gSel; })[0];
      gg.push(gx ? { k: gx.k, b: gx.b, n: gx.n, list: [] } : { k: gSel, b: "", n: gSel.slice(2), list: [] });
    }
    m.appendChild(chipRow(t("lk.genre"), byLic.length, gg.map(function (g) { return { k: g.k, label: genreLabel(g), n: g.list.length }; }), gSel, function (k) { setF("g", k); }));
    var lg = C.licGroups(byGen.map(function (it) { return it.row; }));
    if (lSel && !lg.some(function (g) { return g.k === lSel; })) lg.push({ k: lSel, list: [] });
    m.appendChild(chipRow(t("lk.lic"), byGen.length, lg.map(function (g) { return { k: g.k, label: t("lic." + g.k), n: g.list.length }; }), lSel, function (k) { setF("li", k); }));
    if (lSel) m.appendChild(el("p", "dim small lk-hint", t("lh." + lSel)));
    // Songs with no genre yet: MusicBrainz knows many artists' genres.
    var none = items.filter(function (it) { var g = gOf(it); return g.b === "other" && !g.how; });
    if (none.length && A && A.genreTags) {
      if (!prefs.mb) {
        var p = el("div", "mb-off lk-hint");
        p.appendChild(el("span", "dim small", t("gn.mbOff", { n: none.length })));
        p.appendChild(button(t("mb.turnOn"), "pill small-pill", function () { prefs.mb = true; savePrefs(); renderKeepScroll(); }));
        m.appendChild(p);
      } else {
        mbGenFill(none.map(function (it) { return it.row.a || it.like.a || ""; }).filter(Boolean).slice(0, 60));
        if (mbGenRun && mbGenQ.length) m.appendChild(el("p", "dim small lk-hint", t("gn.busy", { n: mbGenQ.length + 1 })));
      }
    }
    if (!rows.length) { m.appendChild(el("p", "empty", t("lk.none"))); return; }
    var names = new Map();
    if (!gSel) items.forEach(function (it) { names.set(it.row, genreLabel(gOf(it))); });
    m.appendChild(rowList(rows, { src: src, genre: gSel ? null : function (r) { return names.get(r) || ""; } }));
  }
  // The genre of one or more liked songs, chosen by the person (synced).
  function genreDlg(keys, title) {
    if (!keys.length) return;
    var ch = C.genreChoices(D()), g0 = genreOfKey(keys[0], ch);
    var sub = keys.length > 1 ? t("gn.nowN", { n: keys.length }) : g0 ? t("gn.now", { g: genreLabel(g0), how: t("gn.how." + g0.how) }) : "";
    var apply = function (g, label) {
      mutate(function (d, now) { return C.setGenre(d, keys, g, now); });
      showToast(g === "" ? t("gn.reset") : keys.length > 1 ? t("gn.doneN", { n: keys.length, g: label }) : t("gn.done", { g: label }));
    };
    var cur = keys.length === 1 && g0 ? (g0.b || g0.n) : "";
    var items = C.BUCKETS.map(function (b) { return [(cur === b ? "✓ " : "") + t("gb." + b), function () { apply(b, t("gb." + b)); }]; });
    var own = [];
    Object.keys(ch).forEach(function (k) { var n = ch[k]; if (C.BUCKETS.indexOf(n) < 0 && own.indexOf(n) < 0) own.push(n); });
    own.sort(function (x, y) { return C.collator(LANG).compare(x, y); }).forEach(function (n) { items.push([(cur === n ? "✓ " : "") + n, function () { apply(n, n); }]); });
    items.push([t("gn.own"), function () { promptDlg(t("gn.title"), t("gn.ownLabel"), "", t("gn.save"), function (n) { apply(n, n); }); }]);
    if (keys.some(function (k) { return ch[k]; })) items.push([t("gn.auto"), function () { apply("", ""); }]);
    menuDlg(items, title || t("gn.title"), sub);
  }
  function renderPage(m, v) {
    var src;
    if (v.kind === "album") {
      var al = albumsAll().filter(function (a) { return a.k === v.id; })[0];
      if (!al) { m.appendChild(el("p", "empty", t("lib.empty"))); return; }
      src = { kind: "album", id: al.k, n: al.n };
      var sub = el("div", "ph-sub");
      sub.appendChild(artistLink(al.a));
      sub.appendChild(el("span", "dim", [al.y || "", nSongs(al.list.length), totalTime(al.list)].filter(Boolean).join(" · ")));
      pageHead(m, cover(al.art, al.n, "big"), t("kind.album"), al.n, sub, al.list, src,
        [button(t("m.addPl"), "icon-btn", function () { addToPlaylist(al.list.map(C.refOf)); }, I.plus),
          button(t("more"), "icon-btn", function () { albumMenu(al); }, I.more)]);
      m.appendChild(rowList(al.list, { src: src, numbers: true, noArt: true, noAlbum: true }));
    } else if (v.kind === "artist") {
      var ar = artistsAll().filter(function (a) { return a.k === v.id; })[0];
      if (!ar) { m.appendChild(el("p", "empty", t("lib.empty"))); return; }
      src = { kind: "artist", id: ar.k, n: ar.n };
      var als = albumsAll().filter(function (a) { return a.list.some(function (r) { return ar.list.indexOf(r) >= 0; }); });
      pageHead(m, cover(ar.art, ar.n, "big round", I.user), t("kind.artist"), ar.n,
        el("div", "ph-sub dim", [nSongs(ar.list.length), als.length ? nAlbums(als.length) : ""].filter(Boolean).join(" · ")), C.sortTracks(ar.list, "album", LANG), src,
        A && O ? [button(t("mb.page"), "pill", function () { findArtist(ar.n); })] : null);
      m.appendChild(el("h2", "sub-h", t("sec.songs")));
      m.appendChild(rowList(C.sortTracks(ar.list, "album", LANG), { src: src, noArtist: true }));
      if (als.length) {
        m.appendChild(el("h2", "sub-h", t("sec.albums")));
        var cb = el("div", "cards");
        als.forEach(function (a) { cb.appendChild(albumCard(a)); });
        m.appendChild(cb);
      }
    } else if (v.kind === "pl") {
      var p = C.findPl(D(), v.id);
      if (!p) { view = null; renderAll(); return; }
      src = { kind: "pl", id: p.id, n: p.n };
      var rows = p.it.map(function (r) { var x = shown(r); return x ? Object.assign({}, x, { _ref: r }) : Object.assign({ _missing: 1 }, r); });
      pageHead(m, collage(rows, "big"), t("kind.pl"), p.n, el("div", "ph-sub dim", [nSongs(p.it.length), totalTime(rows.filter(function (r) { return !r._missing; }))].filter(Boolean).join(" · ")),
        rows, src, [button(t("more"), "icon-btn", function () { plMenu(p); }, I.more)]);
      if (!rows.length) m.appendChild(el("p", "empty", t("pl.emptyRows")));
      m.appendChild(rowList(rows, { src: src, pl: p }));
    } else if (v.kind === "liked") {
      renderLiked(m, v);
    } else if (v.kind === "genre") {
      var g = genresAll().filter(function (x) { return x.k === v.id; })[0];
      if (!g) { m.appendChild(el("p", "empty", t("lib.empty"))); return; }
      src = { kind: "genre", id: g.k, n: g.n };
      var gl = C.sortTracks(g.list, "artist", LANG);
      pageHead(m, cover("", g.n, "big"), t("kind.genre"), g.n, el("div", "ph-sub dim", nSongs(g.list.length)), gl, src);
      m.appendChild(rowList(gl, { src: src }));
    } else if (O && (v.kind === "browse" || v.kind === "ogenre" || v.kind === "omood" || v.kind === "ia" || v.kind === "jm" || v.kind === "oartist" || v.kind === "lma" || v.kind === "lmaband" || v.kind === "labels" || v.kind === "label")) {
      renderOpen(m, v);
    } else if (LB && v.kind === "lbpl") {
      renderLbPl(m, v);
    } else if (A && O && (v.kind === "mba" || v.kind === "mbr")) {
      renderMb(m, v);
    } else if (A && O && v.kind === "mbtag") {
      renderMbTag(m, v);
    } else if (SV && /^(sv|svall|svar|sva|svr|svp|svf)$/.test(v.kind)) {
      renderServer(m, v);
    } else if (SV && v.kind === "rss") {
      renderRss(m, v);
    } else if (MX && v.kind === "mix") {
      renderMix(m, v);
    } else if (MX && v.kind === "recap") {
      renderRecap(m, v);
    } else if (v.kind === "folder") {
      var crumbs = el("div", "crumbs dim small", v.id.replace(LIB.ROOT, "Music"));
      m.appendChild(crumbs);
      renderFolder(m, v.id);
    }
  }

  // Pages of the open catalogues: a shelf, a genre, an Internet
  // Archive album, an artist.
  // ---------- Live Music Archive explorer (MU-DIG) ----------
  var lmaQ = { etree: "", netlabels: "" }, lmaYear = {}, lmaKindF = "";
  function fmtCount(n) { try { return new Intl.NumberFormat(loc(), { notation: "compact" }).format(n); } catch (e) { return String(n); } }
  // parent "etree": bands of the Live Music Archive; "netlabels": netlabels (label pages).
  function lmaBandsPage(m, parent) {
    parent = parent === "netlabels" ? "netlabels" : "etree";
    var lab = parent === "netlabels", title = t(lab ? "lab.title" : "lma.title");
    var src = { kind: lab ? "labels" : "lma", id: "", n: title };
    pageHead(m, cover("", lab ? "labels" : "lma", "big", I.globe), t("kind.free"), title, el("div", "ph-sub dim", t(lab ? "lab.sub" : "lma.sub")), null, src);
    var form = el("form", "search-row lma-find");
    var inp = el("input");
    inp.type = "search"; inp.id = "lma-q"; inp.placeholder = t(lab ? "lab.find" : "lma.find"); inp.value = lmaQ[parent]; inp.autocomplete = "off";
    inp.setAttribute("aria-label", inp.placeholder);
    form.appendChild(inp);
    var go = el("button", "txt-btn accent", t("lma.go"));
    go.type = "submit";
    form.appendChild(go);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      lmaQ[parent] = inp.value.trim().slice(0, 80);
      renderKeepScroll();
      setTimeout(function () { var x = $("lma-q"); if (x) x.focus(); }, 0);
    });
    m.appendChild(form);
    var lq = lmaQ[parent];
    m.appendChild(el("h2", "sub-h", lab ? t(lq ? "lab.found" : "lab.top") : t(lq ? "lma.found" : "lma.top")));
    var k = "lma|" + parent + "|" + lq, f = feed(k, function (page) {
      return O.lmaBands({ q: lq, page: page, parent: parent }).then(function (r) { return { list: r.bands, more: r.more }; });
    });
    var g = el("div", "grid");
    f.list.forEach(function (b) {
      g.appendChild(card(cover(b.art, b.n, ""), b.n, t("lma.plays", { n: fmtCount(b.dl) }), function () { openView({ kind: lab ? "label" : "lmaband", id: b.id, n: b.n }); }));
    });
    if (f.list.length) m.appendChild(g);
    feedStatus(m, k, lab ? "Internet Archive" : "Live Music Archive");
  }
  // A netlabel's albums, newest first.
  function labelPage(m, v) {
    var id = v.id, name = v.n || id, src = { kind: "label", id: id, n: name };
    pageHead(m, cover("https://archive.org/services/img/" + id, name, "big", I.globe), t("lab.one"), name, el("div", "ph-sub dim", "Internet Archive"), null, src);
    var k = "lab|" + id, f = feed(k, fIa({ coll: id, sort: "publicdate desc" }));
    var g = el("div", "grid");
    f.list.forEach(function (a) { g.appendChild(oAlbumCard(a)); });
    if (f.list.length) m.appendChild(g);
    feedStatus(m, k, "Internet Archive");
  }
  function lmaBandPage(m, v) {
    var band = v.id, name = v.n || band, src = { kind: "lmaband", id: band, n: name };
    var ky = "lmay|" + band, fy = feed(ky, function () {
      return O.lmaYears(band).then(function (ys) { return { list: ys.map(function (y) { return { k: String(y.y), y: y.y, n: y.n }; }), more: false }; });
    });
    var total = fy.list.reduce(function (a, y) { return a + y.n; }, 0);
    pageHead(m, cover("https://archive.org/services/img/" + band, name, "big", I.globe), t("lma.band"), name,
      el("div", "ph-sub dim", total ? t("lma.shows", { n: total, y: fy.list.length }) : "Live Music Archive"), null, src);
    if (!fy.list.length) { feedStatus(m, ky, "Live Music Archive"); return; }
    if (!lmaYear[band]) lmaYear[band] = fy.list.slice().sort(function (a, b) { return b.n - a.n || b.y - a.y; })[0].y;
    var yr = lmaYear[band];
    m.appendChild(el("h2", "sub-h", t("lma.year")));
    var chips = el("div", "chips wrap lma-years");
    fy.list.forEach(function (y) {
      var b = button(String(y.y), "chip" + (y.y === yr ? " on" : ""), function () { lmaYear[band] = y.y; renderKeepScroll(); });
      b.setAttribute("aria-pressed", y.y === yr ? "true" : "false");
      b.title = t("lma.nShows", { n: y.n });
      chips.appendChild(b);
    });
    m.appendChild(chips);
    var kinds = el("div", "chips wrap lma-kinds");
    [["", t("o.all")], ["sbd", "SBD"], ["aud", "AUD"], ["mtx", "Matrix"], ["ll", t("lma.lossless")]].forEach(function (x) {
      var b = button(x[1], "chip" + (lmaKindF === x[0] ? " on" : ""), function () { lmaKindF = x[0]; renderKeepScroll(); });
      b.setAttribute("aria-pressed", lmaKindF === x[0] ? "true" : "false");
      if (x[0] === "sbd") b.title = t("lma.sbd");
      if (x[0] === "aud") b.title = t("lma.aud");
      if (x[0] === "mtx") b.title = t("lma.mtx");
      kinds.appendChild(b);
    });
    m.appendChild(kinds);
    var ks = "lmas|" + band + "|" + yr, fs = feed(ks, function (page) {
      return O.lmaShows(band, yr, page).then(function (r) { return { list: r.shows.map(function (x) { return Object.assign({ k: x.id }, x); }), more: r.more }; });
    });
    var shown = fs.list.filter(function (x) { return !lmaKindF || (lmaKindF === "ll" ? x.ll : x.kind === lmaKindF); });
    var list = el("div", "lma-list");
    shown.forEach(function (x) {
      var b = el("button", "lma-show");
      b.type = "button";
      b.appendChild(el("span", "lma-d", (x.date ? fmtDay(x.date) + " · " : "") + x.n));
      var sub = el("span", "lma-s dim small");
      if (x.at) sub.appendChild(el("span", "", x.at));
      if (x.kind) { var kb = el("span", "lic", x.kind === "mtx" ? "Matrix" : x.kind.toUpperCase()); kb.title = t("lma." + x.kind); sub.appendChild(kb); }
      if (x.ll) sub.appendChild(el("span", "lic", t("lma.lossless")));
      if (x.r) sub.appendChild(el("span", "", "★ " + x.r));
      b.appendChild(sub);
      b.addEventListener("click", function () { openView({ kind: "ia", id: x.id }); });
      list.appendChild(b);
    });
    if (shown.length) m.appendChild(list);
    else if (fs.list.length && !fs.busy) m.appendChild(el("p", "dim small o-note", t("lma.noneKind")));
    feedStatus(m, ks, "Live Music Archive");
  }
  function fmtDay(d) {
    var x = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
    if (!x) return d;
    try { return new Date(Date.UTC(+x[1], +x[2] - 1, +x[3])).toLocaleDateString(loc(), { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }); } catch (e) { return d; }
  }
  function renderOpen(m, v) {
    var src, f, k;
    if (v.kind === "browse") {
      var b = O.browseOf(v.id);
      if (!b) { m.appendChild(el("p", "empty", t("lib.empty"))); return; }
      var name = O.browseName(b.id, LANG);
      src = { kind: "browse", id: b.id, n: name };
      k = "b|" + b.id;
      f = feed(k, fSrc(b.src, b[b.src]));
      var cardsOnly = isIaSrc(b.src) || (b.jm && (b.jm.albums || b.jm.radios));
      pageHead(m, cover("", b.id, "big", I.globe), t("kind.free"), name, el("div", "ph-sub dim", srcName(b.src)), cardsOnly ? null : liveFeeds([k]), src);
      if (cardsOnly) { var g = el("div", "grid"); f.list.forEach(function (a) { g.appendChild(b.jm && b.jm.radios ? radioCard(a) : oAlbumCard(a)); }); m.appendChild(g); }
      else m.appendChild(rowList(f.list, { src: src }));
      feedStatus(m, k, srcName(b.src));
    } else if (v.kind === "ogenre") {
      var gg = O.genreOf(v.id);
      if (!gg) { m.appendChild(el("p", "empty", t("lib.empty"))); return; }
      var gn = O.genreName(gg.id, LANG), word = gg.id === "hiphop" ? "hip hop" : gg.id;
      src = { kind: "ogenre", id: gg.id, n: gn };
      var ki = "g|ia|" + gg.id, ko = "g|ov|" + gg.id, kc = "g|cc|" + gg.id, kj = "g|jm|" + gg.id;
      var fj = feed(kj, fJm({ tags: gg.id, order: "popularity_month" }));
      var fi = feed(ki, fIa({ subject: word })), fo = feed(ko, fOv({ q: word })), fc = feed(kc, fCc({ tags: gg.id === "hiphop" ? "hip_hop" : gg.id }));
      // No songs from Jamendo, Openverse or ccMixter: Play takes an album
      // of Internet Archive (a random one with Shuffle).
      var songs = liveFeeds([kj, ko, kc], function (shf) {
        var al = feeds[ki] ? feeds[ki].list : [];
        if (!al.length) return false;
        var a = al[shf ? Math.floor(Math.random() * al.length) : 0];
        albumOf("ia", a.id).then(function (r) {
          if (r.tracks.length) playRows(r.tracks, -1, { kind: "ia", id: a.id, n: r.album.n }, shf); else showToast(t("play.none"));
        }, function (e) { showToast(errText(e && e.code, srcName("ia"))); });
        return true;
      });
      pageHead(m, cover("", gg.id, "big", I.globe), t("kind.free"), gn, el("div", "ph-sub dim", t("home.freeSub")), songs, src);
      m.appendChild(el("h2", "sub-h", t("o.albums", { s: srcName("ia") })));
      var ci = el("div", "cards");
      fi.list.forEach(function (a) { ci.appendChild(oAlbumCard(a)); });
      if (fi.list.length) m.appendChild(ci);
      feedStatus(m, ki, srcName("ia"));
      // MU-SRC: Audius and (with the person's key) Europeana in genres too.
      var gl = [["jm", kj, fj], ["ov", ko, fo], ["cc", kc, fc]];
      if (srcOn("au")) gl.push(["au", "g|au|" + gg.id, feed("g|au|" + gg.id, fAu({ f: { g: gg.id } }))]);
      if (srcOn("eu") && euKey) gl.push(["eu", "g|eu|" + gg.id, feed("g|eu|" + gg.id, fEu({ f: { g: gg.id } }))]);
      if (srcOn("km")) gl.push(["km", "g|km|" + gg.id, feed("g|km|" + gg.id, fKm({ f: { g: gg.id } }))]);
      if (srcOn("fw")) gl.push(["fw", "g|fw|" + gg.id, feed("g|fw|" + gg.id, fFw({ f: { g: gg.id } }))]);
      if (srcOn("dp") && dpKey) gl.push(["dp", "g|dp|" + gg.id, feed("g|dp|" + gg.id, fDp({ f: { g: gg.id } }))]);
      gl.filter(function (x) { return srcOn(x[0]); }).forEach(function (x) {
        m.appendChild(el("h2", "sub-h", t("o.songs", { s: srcName(x[0]) })));
        if (x[2].list.length) m.appendChild(rowList(x[2].list, { src: src }));
        feedStatus(m, x[1], srcName(x[0]));
      });
      // MU-EMB2: artists of the genre on Bandcamp and SoundCloud (MusicBrainz tags).
      if (A) {
        m.appendChild(el("h2", "sub-h", t("em.tagBtn")));
        m.appendChild(el("div", "menu-col")).appendChild(button(t("em.tagOpen", { g: gn }), "", function () { openView({ kind: "mbtag", id: word, n: gn }); }));
      }
    } else if (v.kind === "lma" || v.kind === "labels") {
      lmaBandsPage(m, v.kind === "labels" ? "netlabels" : "etree");
    } else if (v.kind === "label") {
      labelPage(m, v);
    } else if (v.kind === "lmaband") {
      lmaBandPage(m, v);
    } else if (v.kind === "omood") {
      var mo = O.moodOf(v.id);
      if (!mo) { m.appendChild(el("p", "empty", t("lib.empty"))); return; }
      var mn = O.moodName(mo.id, LANG);
      src = { kind: "omood", id: mo.id, n: mn };
      k = "m|jm|" + mo.id;
      f = feed(k, typeof O.jmMoodQueries === "function" ? fJmTry(O.jmMoodQueries(mo.id)) : fJm({ mood: mo.id, order: "popularity_month" }));
      // MU-MOOD3: Jamendo with no songs (its track search has answered
      // empty for every filter since 2026-11-29) or no answer -> the same
      // mood from Audius (free to listen), when that source is on.
      var mk = k, msk = "jm";
      if (!f.busy && !f.list.length && srcOn("au")) {
        mk = "m|au|" + mo.id; msk = "au";
        f = feed(mk, fAu({ f: { mood: mo.id } }));
      }
      pageHead(m, cover("", "mood" + mo.id, "big", I.globe), t("kind.mood"), mn, el("div", "ph-sub dim", srcName(msk)), liveFeeds([mk]), src);
      if (msk === "au") m.appendChild(el("p", "dim small o-note", t("au.note")));
      m.appendChild(rowList(f.list, { src: src }));
      if (!f.busy && !f.list.length && playingQueue(m, src)) return;
      feedStatus(m, mk, srcName(msk));
    } else if (v.kind === "ia" || v.kind === "jm") {
      var sk0 = v.kind;
      k = sk0 + "|" + v.id;
      f = feed(k, fAlbum(sk0, v.id));
      var al = f.extra || (sk0 === "ia" ? { id: v.id, n: v.n || v.id, a: "", art: "https://archive.org/services/img/" + encodeURIComponent(v.id), pg: "https://archive.org/details/" + encodeURIComponent(v.id) }
        : { s: "jm", id: v.id, n: v.n || v.id, a: "", art: "", pg: "https://www.jamendo.com/album/" + encodeURIComponent(v.id) });
      src = { kind: sk0, id: v.id, n: al.n };
      var sub = el("div", "ph-sub");
      if (al.a) sub.appendChild(oArtistLink({ s: sk0, a: al.a, ri: al.ri }));
      sub.appendChild(el("span", "dim", [al.y || "", f.list.length ? nSongs(f.list.length) : "", totalTime(f.list)].filter(Boolean).join(" · ")));
      if (al.li) sub.appendChild(el("span", "lic", O.licShort(al.li)));
      var extra = [];
      if (f.list.length) {
        extra.push(button(t("m.addPl"), "icon-btn", function () { addToPlaylist(f.list.map(C.normRef).filter(Boolean)); }, I.plus));
        if (al.off) extra.push(button(t("m.saveAlbum"), "icon-btn", function () { saveOffline(f.list); }, I.dl));
      }
      extra.push(button(t("more"), "icon-btn", function () {
        var items = [[t("m.credit"), function () { copyCredit({ s: sk0, t: al.n, a: al.a, li: al.li, pg: al.pg }); }]];
        if (al.pg) items.push([t("m.source", { s: srcName(sk0) }), function () { openExt(al.pg); }]);
        if (al.li) items.push([t("info.licence") + ": " + O.licLabel(al.li, LANG), function () { openExt(O.licUrl(al.li)); }]);
        items.push([t("m.shelf"), function () { toShelf(al.n, al.a, al.y); }]);
        if (f.list.length) items.push([t("m.share"), function () { shareList(al.n, "al", al.a, al.art, f.list, O.credit({ s: sk0, t: al.n, a: al.a, li: al.li, pg: al.pg }, LANG)); }]);
        menuDlg(items, al.n, al.a);
      }, I.more));
      pageHead(m, cover(al.art, al.n, "big"), t("kind.album") + " · " + srcName(sk0), al.n, sub, f.list.length ? f.list : null, src, extra);
      if (f.list.length) m.appendChild(rowList(f.list, { src: src, numbers: true, noArt: true, noAlbum: true }));
      feedStatus(m, k, srcName(sk0));
    } else if (v.kind === "oartist") {
      var i = v.id.indexOf("|"), sk = v.id.slice(0, i), who = v.id.slice(i + 1);
      if (!O.SOURCES[sk] || !who) { m.appendChild(el("p", "empty", t("lib.empty"))); return; }
      if (sk === "jm") { renderJmArtist(m, v, who); return; }
      var an = v.n || who;
      src = { kind: "oartist", id: v.id, n: an };
      k = "a|" + v.id;
      // The whole list loads by itself up to a few pages (ART_AUTO).
      f = feed(k, sk === "ia" ? fIa({ creator: who }) : sk === "cc" ? fCc({ user: who }) : fOv({ creator: who }), ART_AUTO[sk]);
      pageHead(m, cover("", an, "big round", I.user), t("kind.artist") + " · " + srcName(sk), an,
        f.list.length ? el("div", "ph-sub dim", sk === "ia" ? nAlbums(f.list.length) : nSongs(f.list.length)) : null, sk === "ia" ? null : f.list, src,
        A ? [button(t("mb.page"), "pill", function () { findArtist(an); })] : null);
      if (sk === "ia") { var ga = el("div", "grid"); f.list.forEach(function (a) { ga.appendChild(oAlbumCard(a)); }); m.appendChild(ga); }
      else m.appendChild(rowList(f.list, { src: src, noArtist: true }));
      feedStatus(m, k, srcName(sk));
    }
  }
  // How many items an artist page of each open catalogue loads by
  // itself (calls of 200 for Jamendo, 20-24 for the others).
  var ART_AUTO = { jm: 2000, ia: 96, cc: 200, ov: 200 };
  // A Jamendo artist: picture, every album (newest first) and every
  // song (most played first), each list paged in by itself.
  function renderJmArtist(m, v, who) {
    var id = "jm|" + who, ki = "a|" + id + "|info", ka = "a|" + id + "|albums", k = "a|" + id;
    var fi = feed(ki, fOne(function () { return O.jmArtist(who); }));
    var fa = feed(ka, fJm({ artist: who, albums: true, limit: 200, order: "releasedate_desc" }), ART_AUTO.jm);
    var f = feed(k, fJm({ artist: who, limit: 200 }), ART_AUTO.jm);
    var info = fi.extra || {};
    var an = info.n || v.n || who;
    var src = { kind: "oartist", id: id, n: an };
    var sub = el("div", "ph-sub dim", [fa.list.length ? nAlbums(fa.list.length) : "", f.list.length ? nSongs(f.list.length) : ""].filter(Boolean).join(" · "));
    var extra = [];
    if (A) extra.push(button(t("mb.page"), "pill", function () { findArtist(an); }));
    extra.push(button(t("more"), "icon-btn", function () {
      var items = [[t("m.source", { s: srcName("jm") }), function () { openExt(info.pg || "https://www.jamendo.com/artist/" + encodeURIComponent(who)); }]];
      if (info.web) items.push([t("mb.l.home"), function () { openExt(info.web); }]);
      menuDlg(items, an, srcName("jm"));
    }, I.more));
    pageHead(m, cover(info.art || "", an, "big round", I.user), t("kind.artist") + " · " + srcName("jm"), an, sub, f.list.length ? f.list : null, src, extra);
    m.appendChild(el("h2", "sub-h", t("o.albums", { s: srcName("jm") })));
    if (fa.list.length) {
      var g = el("div", "grid");
      fa.list.forEach(function (a) { g.appendChild(oAlbumCard(Object.assign({}, a, { a: a.y || "" }))); });
      m.appendChild(g);
    }
    feedStatus(m, ka, srcName("jm"));
    m.appendChild(el("h2", "sub-h", t("o.songs", { s: srcName("jm") })));
    if (f.list.length) m.appendChild(rowList(f.list, { src: src, noArtist: true }));
    feedStatus(m, k, srcName("jm"));
  }
  // A page of an open catalogue that answers with no songs while its
  // songs are playing (MU-MOOD2): the songs of the queue instead of
  // "Nothing found here", with a way to ask again.
  function playingQueue(m, src) {
    if (!isPlayingFrom(src)) return false;
    var st = H.getState(), up = H.upcoming(100), n = 0;
    var p = el("div", "o-note");
    p.appendChild(el("span", "dim small", t("o.fromQueue")));
    p.appendChild(button(t("o.retry"), "pill small-pill", function () {
      Object.keys(feeds).forEach(function (k) { if (k === "m|jm|" + src.id && !feeds[k].busy) delete feeds[k]; });
      renderKeepScroll();
    }));
    m.appendChild(p);
    var ul = el("ul", "rows");
    ul.appendChild(qRow(st.cur, -1, true));
    up.next.forEach(function (it) { ul.appendChild(qRow(it, n++, false)); });
    m.appendChild(ul);
    return true;
  }
  function oArtistLink(r, cls) {
    var id = oArtistId(r);
    var a = el("button", "link " + (cls || ""), r.a || t("unknown.artist"));
    a.type = "button";
    if (id) a.addEventListener("click", function (e) { e.stopPropagation(); openView({ kind: "oartist", id: id, n: r.a }); });
    return a;
  }

  // ---------- 6. Rows, cards, menus ----------
  // One row per song. opts: src, numbers, noArt, noAlbum, noArtist, pl
  function rowList(rows, opts) {
    var ul = el("ul", "rows");
    rows.forEach(function (r, i) { ul.appendChild(songRow(r, i, rows, opts || {})); });
    return ul;
  }
  function songRow(r, i, rows, opts) {
    if (r._mb) return mbRow(r, i);
    var li = el("li", "row" + (r._missing ? " missing" : ""));
    var k = r.k;
    li.setAttribute("data-k", k);
    if (r.p) li.setAttribute("data-p", r.p);
    var main = el("button", "row-main");
    main.type = "button";
    if (opts.numbers) main.appendChild(el("span", "row-n dim", String(r.n || i + 1)));
    else if (!opts.noArt) main.appendChild(cover(r.art, r.al || r.t, "xs"));
    var tx = el("span", "row-text");
    tx.appendChild(el("span", "row-t", r.t || "?"));
    var sub = [];
    if (r._missing) sub.push(r.s === "sv" ? t("missing.sv") : t("missing"));
    else {
      if (!opts.noArtist) sub.push(r.a || t("unknown.artist"));
      if (!opts.noAlbum && r.al) sub.push(r.al);
      if (opts.genre) { var gl0 = opts.genre(r); if (gl0) sub.push(gl0); }
    }
    var subEl = el("span", "row-s dim", sub.join(" · "));
    if (r.s && !r._missing && O) {
      if (offKeys[k]) {
        var oi = el("span", "off-ic"); oi.innerHTML = I.dl; oi.title = t("off.badge"); oi.setAttribute("aria-label", t("off.badge"));
        subEl.insertBefore(oi, subEl.firstChild);
      }
      if (r.li) { var lb0 = el("span", "lic", O.licShort(r.li)); lb0.title = O.licLabel(r.li, LANG); subEl.insertBefore(lb0, subEl.firstChild); }
      else if (r.s === "au") { var lb1 = el("span", "lic lic-free", t("au.free")); lb1.title = t("au.freeLong"); subEl.insertBefore(lb1, subEl.firstChild); }
    }
    if (C.isEmbed(r) && !r._missing) { var lb2 = el("span", "lic lic-free", t("em." + C.embedKind(r))); lb2.title = t("em.badge"); subEl.insertBefore(lb2, subEl.firstChild); }
    tx.appendChild(subEl);
    main.appendChild(tx);
    main.addEventListener("click", function () {
      if (r._missing) { showToast(r.s === "sv" ? t("missing.svToast") : t("missing.toast")); return; }
      if (C.isEmbed(r)) { embedPlay(r, undefined, ytRunOf(rows, i)); return; }
      var st = H && H.getState();
      if (st && st.cur && st.cur.k === k && st.src && opts.src && st.src.kind === opts.src.kind && st.src.id === opts.src.id) { H.toggle(); return; }
      playRows(rows, i, opts.src, undefined);
    });
    li.appendChild(main);
    var liked = C.isLiked(D(), k);
    var lb = button(liked ? t("unlike") : t("like"), "icon-btn like" + (liked ? " on" : ""), function () { toggleLike(r._ref || r); renderKeepScroll(); }, liked ? I.heartOn : I.heart);
    li.appendChild(lb);
    li.appendChild(el("span", "row-d dim", r.d ? C.fmtTime(r.d) : ""));
    li.appendChild(button(t("more"), "icon-btn", function () { songMenu(r, i, opts); }, I.more));
    return li;
  }
  function songMenu(r, i, opts) {
    var items = [];
    var ref = C.normRef(r._ref || (r.p ? C.refOf(r) : r));
    var item = r._missing ? null : (r.p || C.isRemote(r) || C.isServer(r) ? C.itemOf(r) : null);
    if (item) {
      items.push([t("m.playNext"), function () { H.addNext([item]); showToast(t("toast.next")); }]);
      items.push([t("m.addQueue"), function () { H.addLast([item]); showToast(t("toast.queued")); }]);
    }
    if (ref) items.push([t("m.addPl"), function () { addToPlaylist([ref]); }]);
    if (ref && C.isLiked(D(), ref.k)) {
      items.push([t("m.genre"), function () { genreDlg([ref.k], r.t); }]);
      var la = C.artistKey(r.a || "");
      var same = la ? C.likedList(D()).filter(function (l) { return C.artistKey(l.a || "") === la; }).map(function (l) { return l.k; }) : [];
      if (same.length > 1) items.push([t("m.genreArtist", { a: r.a }), function () { genreDlg(same, r.a); }]);
    }
    if (item && MX) items.push([t("m.radio"), function () { songRadio(r); }]);
    if (!r._missing && montageOk(r)) items.push([t("m.montage"), function () { toMontage(r); }]);
    if (!r._missing && r.p) items.push([t("m.lyricsync"), function () { toLyricSync(r); }]);
    var ak = r.p ? C.albumKey(r) : "";
    if (ak && !(view && view.kind === "album" && view.id === ak)) items.push([t("m.album"), function () { openView({ kind: "album", id: ak }); }]);
    var an = r.p ? (r.a || "") : "";
    if (an && !(view && view.kind === "artist" && view.id === C.artistKey(an))) items.push([t("m.artist"), function () { openView({ kind: "artist", id: C.artistKey(an) }); }]);
    if (A && O && r.a && !r._missing && !(view && view.kind === "mba")) items.push([t("mb.page"), function () { findArtist(r.a); }]);
    if (opts.pl) {
      var p = opts.pl;
      if (i > 0) items.push([t("m.up"), function () { mutate(function (d, now) { return C.movePl(d, p.id, i, i - 1, now); }); }]);
      if (i < p.it.length - 1) items.push([t("m.down"), function () { mutate(function (d, now) { return C.movePl(d, p.id, i, i + 1, now); }); }]);
      items.push([t("m.removePl"), function () { mutate(function (d, now) { return C.removeFromPl(d, p.id, i, now); }); }]);
    }
    if (r.s === "sv" && !r.p && !r._missing && SV) {
      var sa = r.ai ? { kind: "sva", id: r.sh + "|" + r.ai, n: r.al } : null;
      if (sa && !(view && view.kind === "sva" && view.id === sa.id)) items.push([t("m.album"), function () { openView(sa); }]);
      var sr = r.ri ? { kind: "svr", id: r.sh + "|" + r.ri, n: r.a } : null;
      if (sr && !(view && view.kind === "svr" && view.id === sr.id)) items.push([t("m.artist"), function () { openView(sr); }]);
      items.push([t("m.info"), function () { infoServer(r); }]);
    }
    if (C.isEmbed(r) && !r._missing) items.unshift([t("em.play", { s: t("em." + C.embedKind(r)) }), function () { embedPlay(r); }]);
    if (r.s === "ln" && !r.p && !r._missing) {
      if (r.pg) items.push([t("m.page"), function () { openExt(r.pg); }]);
      items.push([t("m.info"), function () { infoServer(r); }]);
    }
    if (isOpen(r) && !r.p && !r._missing) {
      var av = oAlbumView(r);
      if (av && !(view && view.kind === av.kind && view.id === av.id)) items.push([t("m.album"), function () { openView(av); }]);
      var oa = oArtistId(r);
      if (oa && !(view && view.kind === "oartist" && view.id === oa)) items.push([t("m.artist"), function () { openView({ kind: "oartist", id: oa, n: r.a }); }]);
      if (canKeep(r)) items.push(offKeys[r.k] ? [t("m.delOff"), function () { delOffline([r.k]); }] : [t("m.saveOff"), function () { saveOffline([r]); }]);
      items.push([t("m.credit"), function () { copyCredit(r); }]);
      if (r.pg) items.push([t("m.source", { s: O.sourceName(r) }), function () { openExt(r.pg); }]);
      items.push([t("m.info"), function () { infoRemote(r); }]);
    }
    if (!r._missing) items.push([t("m.share"), function () { shareSong(r); }]);
    if (r.p) items.push([t("m.info"), function () { infoDlg(r); }]);
    if (r.p) items.push([t("m.delete"), function () { deleteSongs([r]); }, true]);
    menuDlg(items, r.t, r.a);
  }
  function plMenu(p) {
    menuDlg([
      [t("m.rename"), function () {
        promptDlg(t("m.rename"), t("pl.name"), p.n, t("pl.save"), function (name) { mutate(function (d, now) { return C.renamePl(d, p.id, name, now); }); });
      }],
      [t("m.addQueue"), function () { var it = itemsOf(p.it); if (it.length) { H.addLast(it); showToast(t("toast.queued")); } }],
      [t("m.share"), function () { shareList(p.n, "pl", "", "", p.it.map(function (r) { return playable(r) || r; }), ""); }],
      [t("m.credits"), function () { copyCredits(p.n, p.it); }],
      // AUDIO-1 K5: wake up to this playlist (an alarm of Time)
      [t("m.wake"), function () { if (window.OrosAudioTabs) window.OrosAudioTabs.wakeDlg({ cls: "menu-dlg", title: t("m.wake"), label: t("wake.label", { s: p.n }), spec: { app: "music", target: { pl: p.id } }, done: showToast }); }],
      [t("m.deletePl"), function () {
        confirmDlg(t("pl.deleteQ", { n: p.n }), t("m.deletePl"), function () { mutate(function (d, now) { return C.deletePl(d, p.id, now); }); goBack(); });
      }, true]
    ], p.n);
  }
  // MU-DIG: the credit lines of a playlist's open-catalogue songs, for reuse.
  function creditsText(name, list) {
    var lines = [];
    (list || []).forEach(function (r) { if (C.isRemote(r) && r.s !== "ln") { var c = O.credit(r, LANG); if (c && lines.indexOf(c) < 0) lines.push(c); } });
    return lines.length ? name + "\n\n" + lines.join("\n") + "\n" : "";
  }
  function copyCredits(name, list) {
    var text = O ? creditsText(name, list) : "";
    if (!text) { showToast(t("crd.none")); return; }
    copyText(text, function () { showToast(t("crd.copied", { n: text.split("\n").length - 3 })); });
  }
  function card(art, title, sub, fn, playFn) {
    var c = el("div", "card");
    var b = el("button", "card-main");
    b.type = "button";
    b.appendChild(art);
    b.appendChild(el("span", "card-t", title));
    if (sub) b.appendChild(el("span", "card-s dim", sub));
    b.addEventListener("click", fn);
    c.appendChild(b);
    if (playFn) {
      var pb = button(t("play"), "card-play", function (e) { e.stopPropagation(); playFn(); }, I.play);
      c.appendChild(pb);
    }
    return c;
  }
  function albumCard(a) {
    return card(cover(a.art, a.n, ""), a.n, a.a || t("unknown.artist"), function () { openView({ kind: "album", id: a.k }); },
      function () { playRows(a.list, -1, { kind: "album", id: a.k, n: a.n }, false); });
  }
  function artistCard(a) {
    return card(cover(a.art, a.n, "round", I.user), a.n, t("kind.artist"), function () { openView({ kind: "artist", id: a.k }); });
  }
  function songCard(r) {
    return card(cover(r.art, r.al || r.t, ""), r.t, r.a || t("kind.single"), function () { playRows([r], 0, { kind: "song", id: r.k, n: r.t }, false); });
  }
  function plCard(p) {
    return card(collage(p.it.map(function (r) { return playable(r) || r; }), ""), p.n, t("kind.pl"), function () { openView({ kind: "pl", id: p.id }); });
  }
  function infoDlg(r) {
    var dlg = makeDialog("mu-info", "menu-dlg");
    dlg.appendChild(el("h2", "dlg-title", r.t));
    var dl = el("dl", "info");
    var add = function (k, v) { if (!v) return; dl.appendChild(el("dt", "dim", t(k))); dl.appendChild(el("dd", "", String(v))); };
    add("info.file", r.p.replace(LIB.ROOT + "/", ""));
    add("info.format", (r.fmt || "").toUpperCase());
    add("info.size", r.sz ? fmtSize(r.sz) : "");
    add("info.length", r.d ? C.fmtTime(r.d) : "");
    add("info.track", r.n ? (r.dn ? r.dn + "-" : "") + r.n : "");
    add("info.genre", r.g);
    add("info.year", r.y);
    dlg.appendChild(dl);
    var row = el("div", "dlg-btns");
    row.appendChild(button(t("close"), "txt-btn", function () { dlg.close(); }));
    dlg.appendChild(row);
    openDialog(dlg);
  }

  // Where a song of an open catalogue comes from, its licence and the
  // credit line to copy.
  function infoRemote(r) {
    var dlg = makeDialog("mu-info", "menu-dlg");
    dlg.appendChild(el("h2", "dlg-title", r.t));
    var dl = el("dl", "info");
    var add = function (k2, node) { if (!node) return; dl.appendChild(el("dt", "dim", t(k2))); var dd = el("dd", ""); if (typeof node === "string") dd.textContent = node; else dd.appendChild(node); dl.appendChild(dd); };
    var lnk = function (label, url) { var b = el("button", "link", label); b.type = "button"; b.addEventListener("click", function () { openExt(url); }); return b; };
    add("info.source", O.sourceName(r));
    if (r.li) add("info.licence", lnk(O.licLabel(r.li, LANG), O.licUrl(r.li)));
    if (r.pg) add("info.page", lnk(r.pg.replace(/^https:\/\//, "").slice(0, 60), r.pg));
    add("info.length", r.d ? C.fmtTime(r.d) : "");
    add("lib.offline", offKeys[r.k] ? fmtSize(offKeys[r.k].sz) : "");
    dlg.appendChild(dl);
    dlg.appendChild(el("p", "dim small", t("info.credit")));
    dlg.appendChild(el("p", "credit-line", O.credit(r, LANG)));
    var row = el("div", "dlg-btns");
    row.appendChild(button(t("m.credit"), "txt-btn", function () { copyCredit(r); }));
    row.appendChild(button(t("close"), "txt-btn", function () { dlg.close(); }));
    dlg.appendChild(row);
    openDialog(dlg);
  }

  // ---------- 7. Player bar + full player + queue ----------
  function paintPlayer() {
    var bar = $("player");
    if (!H) { bar.hidden = true; return; }
    var st = H.getState(), c = st.cur;
    bar.hidden = !c;
    document.body.classList.toggle("has-player", !!c);
    if (!c) return;
    var key = c.k + "|" + (c.art || "");
    if (bar.getAttribute("data-k") !== key) {
      bar.setAttribute("data-k", key);
      var a = $("pl-art"); a.textContent = ""; a.appendChild(cover(artOf(c), c.al || c.t, "xs"));
      $("pl-title").textContent = c.t || "";
      $("pl-sub").textContent = c.a || "";
    }
    var pp = $("pl-play");
    pp.innerHTML = st.playing ? I.pause : I.play;
    pp.setAttribute("aria-label", st.playing ? t("pause") : t("play")); pp.title = pp.getAttribute("aria-label");
    var liked = C.isLiked(D(), c.k), lk = $("pl-like");
    lk.innerHTML = liked ? I.heartOn : I.heart;
    lk.classList.toggle("on", liked);
    lk.setAttribute("aria-label", liked ? t("unlike") : t("like")); lk.title = lk.getAttribute("aria-label");
    $("pl-prog").style.width = (st.dur ? Math.min(100, st.pos / st.dur * 100) : 0) + "%";
    bar.classList.toggle("err", !!st.error);
    var full = $("mu-full");
    if (full && full.open && full._paint) full._paint();
  }
  // The playing row and the big play buttons follow the host.
  function paintPlaying() {
    if (!H) return;
    var st = H.getState(), k = st.cur ? st.cur.k : "";
    // MU-NOW: the playing row gets a tinted ground and moving bars, so it
    // shows even when the palette's accent is close to the text colour.
    [].forEach.call(document.querySelectorAll(".row"), function (li) {
      var on = !!k && li.getAttribute("data-k") === k;
      li.classList.toggle("now", on);
      li.classList.toggle("paused", on && !st.playing);
      var main = li.querySelector(".row-main"), eq = main && main.querySelector(".eq");
      if (on) li.setAttribute("aria-current", "true"); else li.removeAttribute("aria-current");
      if (on && main && !eq) {
        eq = el("span", "eq");
        eq.setAttribute("aria-hidden", "true");
        for (var b = 0; b < 3; b++) eq.appendChild(el("i"));
        main.insertBefore(eq, main.querySelector(".row-text"));
      } else if (!on && eq) eq.remove();
    });
    [].forEach.call(document.querySelectorAll(".big-play"), function (b) {
      var src = null;
      try { src = JSON.parse(b.getAttribute("data-src") || "null"); } catch (e) {}
      var on = isPlayingFrom(src) && st.playing;
      b.innerHTML = on ? I.pause : I.play;
      b.setAttribute("aria-label", on ? t("pause") : t("play"));
    });
  }
  // CAST-1: "Play on…" (../cast.js): another output, a TV or a network
  // speaker. One button and one controller for the app's life. A TV
  // gets the song's own https address (songs on the orOS disk and
  // offline copies cannot go: they play from this device), from the
  // beginning; Music here stays quiet and works as its remote: next,
  // previous or another song send the new one.
  var castBtn = null, castCtl = null;
  function castUrl() {
    var c = H && H.getState().cur;
    return c && typeof c.u === "string" && /^https:\/\//i.test(c.u) ? c.u : "";
  }
  function castButton() {
    if (!window.OrosCast) return null;
    if (castBtn) return castBtn;
    castBtn = el("button", "icon-btn");
    castBtn.type = "button";
    castBtn.id = "fp-cast";
    castCtl = window.OrosCast.attach({
      app: "music", button: castBtn, lang: appLang(), kind: "audio", probe: true,
      media: function () { var w = shellWin() || window; try { var h = w.__orosMusicHost; return h ? h.audio : null; } catch (e) { return null; } },
      url: castUrl,
      title: function () { var c = H && H.getState().cur; return c ? (c.t || "") + (c.a ? " · " + c.a : "") : ""; },
      onRemote: function (st) { if (st === "connected" && H && H.getState().playing) H.pause(); }
    });
    return castBtn;
  }
  function castFollow() {
    if (castCtl.remote() !== "connected") return;
    castCtl.update();
    if (H.getState().playing) H.pause();
  }
  function fullPlayer() {
    if (!H || !H.getState().cur) return;
    var dlg = makeDialog("mu-full", "full-dlg");
    var head = el("div", "fp-head");
    head.appendChild(button(t("close"), "icon-btn", function () { dlg.close(); }, I.down));
    var from = el("div", "fp-from");
    from.appendChild(el("span", "dim small up", t("now.from")));
    var fromN = el("span", "fp-from-n");
    from.appendChild(fromN);
    head.appendChild(from);
    var lyBtn = button(t("ly.btn"), "icon-btn", function () { showLy = !showLy; if (showLy) showQ = false; dlg._paint(true); }, I.lyrics);
    var qBtn = button(t("queue"), "icon-btn", function () { showQ = !showQ; if (showQ) showLy = false; dlg._paint(true); }, I.queue);
    var cb = castButton();
    if (cb) head.appendChild(cb);
    var vizBtn = hasViz() ? button(vizT("btn"), "icon-btn fp-viz-btn", function () { vizToggle(!prefs.viz.on); }, I.viz) : null;
    if (vizBtn) head.appendChild(vizBtn);
    // VIS-1 (Π21): the full visualizer, the same as Studio's (../audioviz.js)
    if (hasViz()) head.appendChild(button(t("vz.btn"), "icon-btn fp-vzp-btn", function () { openVisualizer(); }, I.vzp));
    head.appendChild(button(t("m.share"), "icon-btn", function () { var c = H.getState().cur; if (c) shareSong(c); }, I.share));
    head.appendChild(lyBtn);
    head.appendChild(qBtn);
    dlg.appendChild(head);
    var body = el("div", "fp-body");
    var artBox = el("div", "fp-art");
    var qBox = el("div", "fp-queue");
    var lyBox = el("div", "fp-lyrics");
    body.appendChild(artBox);
    body.appendChild(qBox);
    body.appendChild(lyBox);
    dlg.appendChild(body);
    var meta = el("div", "fp-meta");
    var tx = el("div", "fp-text");
    var tt = el("div", "fp-t"), ta = el("div", "fp-a");
    tx.appendChild(tt); tx.appendChild(ta);
    // The artist's name opens the artist's page under this window, so
    // the window steps aside (capture: the link stops the click itself).
    ta.addEventListener("click", function (e) { if (e.target && e.target.closest && e.target.closest("button.link")) dlg.close(); }, true);
    meta.appendChild(tx);
    var like = button(t("like"), "icon-btn like", function () { var c = H.getState().cur; if (c) { toggleLike(c); dlg._paint(true); } }, I.heart);
    meta.appendChild(like);
    dlg.appendChild(meta);
    var licLine = el("button", "link fp-lic dim small");
    licLine.type = "button";
    licLine.addEventListener("click", function () { var c = H.getState().cur; if (isOpen(c)) infoRemote(c); });
    dlg.appendChild(licLine);
    var seek = el("input", "seek");
    seek.type = "range"; seek.min = "0"; seek.max = "1000"; seek.step = "1"; seek.value = "0";
    seek.setAttribute("aria-label", t("seek"));
    var dragging = false;
    seek.addEventListener("input", function () { dragging = true; var st = H.getState(); tPos.textContent = C.fmtTime(seek.value / 1000 * st.dur); });
    seek.addEventListener("change", function () { var st = H.getState(); dragging = false; if (st.dur) H.seekTo(seek.value / 1000 * st.dur); });
    dlg.appendChild(seek);
    var times = el("div", "fp-times dim small");
    var tPos = el("span", "", "0:00"), tDur = el("span", "", "0:00");
    times.appendChild(tPos); times.appendChild(tDur);
    dlg.appendChild(times);
    var ctl = el("div", "fp-ctl");
    var shf = button(t("shuffle"), "icon-btn", function () { H.setShuffle(!H.getState().shf); }, I.shuffle);
    var prv = button(t("prev"), "icon-btn", function () { H.prev(); }, I.prev);
    var ply = button(t("play"), "icon-btn fp-play", function () { H.toggle(); }, I.play);
    var nxt = button(t("next"), "icon-btn", function () { H.next(); }, I.next);
    var rep = button(t("repeat.off"), "icon-btn", function () { H.cycleRepeat(); }, I.repeat);
    [shf, prv, ply, nxt, rep].forEach(function (b) { ctl.appendChild(b); });
    dlg.appendChild(ctl);
    var vol = el("div", "fp-vol");
    var vi = el("span", "vol-ic"); vi.innerHTML = I.vol;
    vol.appendChild(vi);
    var vr = el("input");
    vr.type = "range"; vr.min = "0"; vr.max = "100"; vr.value = String(Math.round(H.getState().vol * 100));
    vr.setAttribute("aria-label", t("volume"));
    vr.addEventListener("input", function () { H.setVolume(vr.value / 100); });
    vol.appendChild(vr);
    dlg.appendChild(vol);
    var extra = el("div", "fp-extra");
    var pillBtn = function (label, fn, icon) {
      var b = button(label, "pill fp-pill", fn);
      b.innerHTML = icon;
      b.appendChild(el("span", "", label));
      return b;
    };
    var sndBtn = pillBtn(t("snd.btn"), soundDlg, I.eq);
    var slBtn = pillBtn(t("sl.btn"), sleepDlg, I.moon);
    var spBtn = pillBtn(t("rate.btn"), speedDlg, I.speed);   // AUDIO-1 K5
    extra.appendChild(sndBtn); extra.appendChild(slBtn); extra.appendChild(spBtn);
    extra.hidden = !hasSound();
    dlg.appendChild(extra);
    // MU-VIZ: the light show. A canvas behind the whole window, a row
    // with the style and "Light only", and a line saying why the light
    // moves on its own or stays still.
    var vzCanvas = el("canvas", "fp-viz");
    vzCanvas.setAttribute("aria-hidden", "true");
    dlg.insertBefore(vzCanvas, dlg.firstChild);
    var vzBar = el("div", "fp-vizbar");
    var vzStyle = pillBtn(vizT("style", { s: vizT(prefs.viz.st) }), function () {
      prefs.viz.st = window.OrosViz ? window.OrosViz.nextStyle(prefs.viz.st) : prefs.viz.st;
      savePrefs();
      if (vz) vz.setStyle(prefs.viz.st);
      vzPaint();
    }, I.viz);
    var vzImm = pillBtn(vizT("immersive"), function () { immersive(true); }, I.expand);
    vzBar.appendChild(vzStyle); vzBar.appendChild(vzImm);
    vzBar.hidden = true;
    dlg.appendChild(vzBar);
    var vzNote = el("p", "fp-viz-note dim small");
    vzNote.setAttribute("aria-live", "polite");
    vzNote.hidden = true;
    dlg.appendChild(vzNote);
    var vzBack = button(vizT("back"), "icon-btn fp-viz-back", function (e) { e.stopPropagation(); immersive(false); }, I.down);
    dlg.appendChild(vzBack);
    var vz = null, vzWhy = "", vzLive = true, vzSeq = 0;
    function vzPaint() {
      var on = !!(prefs.viz.on && hasViz());
      dlg.classList.toggle("viz-on", on);
      if (vizBtn) {
        vizBtn.classList.toggle("on", on);
        vizBtn.setAttribute("aria-pressed", on ? "true" : "false");
        vizBtn.setAttribute("aria-label", vizT(on ? "on" : "off")); vizBtn.title = vizT("btn");
      }
      vzBar.hidden = !on;
      vzStyle.lastChild.textContent = vizT("style", { s: vizT(prefs.viz.st) });
      vzImm.lastChild.textContent = vizT("immersive");
      vzBack.setAttribute("aria-label", vizT("back")); vzBack.title = vizT("back");
      vzStyle.setAttribute("aria-label", vizT("style", { s: vizT(prefs.viz.st) }) + " · " + vizT("next"));
      var msg = !on ? "" : vzWhy ? vizT(vzWhy) : !vzLive ? vizT("calm") : "";
      if (vzNote.textContent !== msg) vzNote.textContent = msg;
      vzNote.hidden = !msg;
      if (!on && dlg.classList.contains("fp-imm")) immersive(false);
    }
    function vzStart() {
      var my = ++vzSeq;
      H.viz(true);
      vizKit().then(function (V) {
        if (my !== vzSeq || !V || !dlg.open || !prefs.viz.on || vz) return;
        vz = V.create(vzCanvas, {
          style: prefs.viz.st,
          source: function () { return H.vizFrame(); },
          playing: function () { return H.getState().playing; },
          // The cover's place (empty while the light shows), or the
          // whole window in "Light only" or when the queue / lyrics take it.
          area: function () {
            if (dlg.classList.contains("fp-imm") || !artBox.offsetWidth) return null;
            var d = dlg.getBoundingClientRect(), b = artBox.getBoundingClientRect();
            return { x: b.left - d.left, y: b.top - d.top, w: b.width, h: b.height };
          },
          colors: function () {
            var cs = getComputedStyle(document.documentElement);
            return { a: (cs.getPropertyValue("--accent") || "").trim(), bg: "#08080d" };
          },
          onState: function (r) { vzWhy = r; vzPaint(); }
        });
        vzPaint();
      });
    }
    function vzStop() {
      vzSeq++;
      if (vz) { vz.destroy(); vz = null; }
      vzWhy = ""; vzLive = true;
      try { if (!vzpWin) H.viz(false); } catch (e) {}   // VIS-1: the visualizer still listens
    }
    function vizToggle(on) {
      prefs.viz.on = !!on;
      savePrefs();
      if (on) vzStart(); else vzStop();
      vzPaint();
    }
    // "Light only": everything but the light steps aside; a tap, a key
    // or Esc brings the controls back (Esc does not close the window then).
    function immersive(on) {
      dlg.classList.toggle("fp-imm", !!on);
      if (on) { try { vzBack.focus({ preventScroll: true }); } catch (e) {} }
      else { try { vzImm.focus({ preventScroll: true }); } catch (e) {} }
    }
    dlg.addEventListener("cancel", function (e) { if (dlg.classList.contains("fp-imm")) { e.preventDefault(); immersive(false); } });
    dlg.addEventListener("click", function (e) { if (dlg.classList.contains("fp-imm") && e.target !== vzBack && !vzBack.contains(e.target)) { e.stopImmediatePropagation(); e.preventDefault(); immersive(false); } }, true);
    dlg.addEventListener("keydown", function (e) { if (dlg.classList.contains("fp-imm") && e.key !== "Escape" && e.key !== "Tab") { immersive(false); } });
    var showQ = false, showLy = false, lastK = "", lyP = null;
    dlg._paint = function (full) {
      if (vzpWin) vzpWin.paint();
      var st = H.getState(), c = st.cur;
      if (!c) { dlg.close(); return; }
      if (full || lastK !== c.k) {
        lastK = c.k;
        artBox.textContent = "";
        artBox.appendChild(cover(artOf(c), c.al || c.t, "huge"));
        tt.textContent = c.t || "";
        ta.textContent = "";
        ta.appendChild(c.s === "sv" ? svArtistLink(c, "dim") : isOpen(c) ? oArtistLink(c, "dim") : c.s ? el("span", "dim", c.a || "") : artistLink(c.a, "dim"));
        licLine.hidden = !isOpen(c);
        licLine.textContent = isOpen(c) ? [c.li ? O.licLabel(c.li, LANG) : c.s === "au" ? t("au.free") : "", O.sourceName(c)].filter(Boolean).join(" · ") : "";
        fromN.textContent = (st.src && st.src.n) || t("now.lib");
        var liked = C.isLiked(D(), c.k);
        like.innerHTML = liked ? I.heartOn : I.heart;
        like.classList.toggle("on", liked);
        like.setAttribute("aria-label", liked ? t("unlike") : t("like"));
        body.classList.toggle("q-on", showQ);
        body.classList.toggle("ly-on", showLy);
        qBtn.classList.toggle("on", showQ);
        lyBtn.classList.toggle("on", showLy);
        if (showQ) paintQueue(qBox);
        lyP = showLy ? lyPanel(lyBox, c) : null;
      }
      if (lyP) lyP.tick(st.pos);
      var sl = sleepLeft(st);
      slBtn.classList.toggle("on", !!sl);
      slBtn.lastChild.textContent = sl || t("sl.btn");
      var rt = typeof st.rate === "number" ? st.rate : 1;
      spBtn.classList.toggle("on", rt !== 1);
      spBtn.lastChild.textContent = rt !== 1 ? rateText(rt) : t("rate.btn");
      sndBtn.classList.toggle("on", hasSound() && !!H.sound().eq.on);
      ply.innerHTML = st.playing ? I.pause : I.play;
      ply.setAttribute("aria-label", st.playing ? t("pause") : t("play"));
      shf.classList.toggle("on", !!st.shf);
      shf.setAttribute("aria-label", st.shf ? t("shuffleOn") : t("shuffleOff")); shf.title = shf.getAttribute("aria-label");
      rep.innerHTML = st.rep === "one" ? I.repeat1 : I.repeat;
      rep.classList.toggle("on", st.rep !== "off");
      rep.setAttribute("aria-label", t("repeat." + st.rep)); rep.title = rep.getAttribute("aria-label");
      if (!dragging) {
        seek.value = st.dur ? String(Math.round(st.pos / st.dur * 1000)) : "0";
        tPos.textContent = C.fmtTime(st.pos);
      }
      tDur.textContent = C.fmtTime(st.dur);
      if (document.activeElement !== vr) vr.value = String(Math.round(st.vol * 100));
      if (vz) {
        var fr = st.playing ? H.vizFrame() : null;
        var live = !st.playing || !!(fr && fr.live);
        if (live !== vzLive) { vzLive = live; vzPaint(); }
        if (st.playing) vz.wake();
      }
    };
    dlg.addEventListener("close", function () { vzStop(); dlg.remove(); });
    // Artist link inside: close first.
    ta.addEventListener("click", function () { dlg.close(); });
    openDialog(dlg);
    dlg._paint(true);
    vzPaint();
    if (prefs.viz.on && hasViz()) vzStart();
  }
  // VIS-1 (Π21, Chris 2026-12-22): the visualizer of ../audioviz.js
  // over the player, fed by the host's sound tap as "app" (as the
  // light show; each opener takes it back when it closes).
  var vzpWin = null, vzpWait = null;
  function audioViz() {
    if (window.OrosAudioViz) return Promise.resolve(window.OrosAudioViz);
    if (vzpWait) return vzpWait;
    var ver = (document.querySelector('script[src*="music.js"]') || {}).src || "";
    var q = (ver.match(/\?v=[^"&]+/) || [""])[0];
    vzpWait = new Promise(function (resolve) {
      var s = document.createElement("script");
      s.src = "../audioviz.js" + q;
      s.onload = function () { resolve(window.OrosAudioViz || null); };
      s.onerror = function () { vzpWait = null; s.remove(); resolve(null); };
      document.head.appendChild(s);
    });
    return vzpWait;
  }
  function openVisualizer() {
    if (vzpWin || !hasViz()) return;
    audioViz().then(function (V) {
      if (!V || vzpWin) return;
      H.viz(true);
      var cur = function () { return H.getState().cur || null; };
      vzpWin = V.open({
        lang: LANG,
        source: function () { return H.vizFrame(); },
        playing: function () { return !!H.getState().playing; },
        toggle: function () { try { H.toggle(); } catch (e) {} },
        title: function () { var c = cur(); return c ? String(c.t || "") : ""; },
        sub: function () { var c = cur(); return c ? String(c.a || "") : ""; },
        onClose: function () {
          vzpWin = null;
          var full = document.getElementById("mu-full");
          if (!(prefs.viz.on && full && full.open)) { try { H.viz(false); } catch (e) {} }
        }
      });
    });
  }
  // MU-VIZ: ../vizkit.js (OrosViz), loaded on the first light show with
  // this app's ?v=. The host needs viz / vizFrame (host.js 1.5.0).
  function hasViz() { return !!(H && typeof H.viz === "function" && typeof H.vizFrame === "function" && document.createElement("canvas").getContext); }
  function vizT(k, v) { return window.OrosViz ? window.OrosViz.label(k, LANG, v) : (VIZ_FALLBACK[k] || k); }
  var VIZ_FALLBACK = { btn: "Light show", on: "Light show on", off: "Light show off" };
  var vizWait = null;
  function vizKit() {
    if (window.OrosViz) return Promise.resolve(window.OrosViz);
    if (vizWait) return vizWait;
    var ver = (document.querySelector('script[src*="music.js"]') || {}).src || "";
    var q = (ver.match(/\?v=[^"&]+/) || [""])[0];
    vizWait = new Promise(function (resolve) {
      var s = document.createElement("script");
      s.src = "../vizkit.js" + q;
      s.onload = function () { resolve(window.OrosViz || null); };
      s.onerror = function () { vizWait = null; s.remove(); resolve(null); };
      document.head.appendChild(s);
    });
    return vizWait;
  }
  function paintQueue(box) {
    box.textContent = "";
    var st = H.getState(), up = H.upcoming(100);
    box.appendChild(el("h3", "q-h", t("q.now")));
    var nowUl = el("ul", "rows");
    nowUl.appendChild(qRow(st.cur, -1, true));
    box.appendChild(nowUl);
    var n = 0;
    if (up.up.length) {
      var h = el("div", "q-head");
      h.appendChild(el("h3", "q-h", t("q.up")));
      h.appendChild(button(t("q.clear"), "txt-btn small", function () { H.clearUp(); paintQueue(box); }));
      box.appendChild(h);
      var ul = el("ul", "rows");
      up.up.forEach(function (it, i) { ul.appendChild(qRow(it, n++, false, i)); });
      box.appendChild(ul);
    }
    if (up.next.length) {
      box.appendChild(el("h3", "q-h", t("q.next", { n: (st.src && st.src.n) || t("now.lib") })));
      var ul2 = el("ul", "rows");
      up.next.forEach(function (it) { ul2.appendChild(qRow(it, n++, false)); });
      box.appendChild(ul2);
    }
    if (!up.up.length && !up.next.length) box.appendChild(el("p", "empty", t("q.empty")));
  }
  function qRow(it, n, isNow, upIdx) {
    var li = el("li", "row" + (isNow ? " now" : ""));
    var main = el("button", "row-main");
    main.type = "button";
    main.appendChild(cover(artOf(it), it.al || it.t, "xs"));
    var tx = el("span", "row-text");
    tx.appendChild(el("span", "row-t", it.t || "?"));
    tx.appendChild(el("span", "row-s dim", it.a || ""));
    main.appendChild(tx);
    if (!isNow) main.addEventListener("click", function () { H.jump(n); });
    li.appendChild(main);
    if (typeof upIdx === "number") li.appendChild(button(t("q.remove"), "icon-btn", function () { H.removeUp(upIdx); var b = li.closest(".fp-queue"); if (b) paintQueue(b); }, I.x));
    return li;
  }

  // ---------- 7b. Lyrics, sound, sleep timer (wave 5) ----------
  // Lyrics: the .lrc file next to a song on this device, then the
  // lyrics in its tags, then LRCLIB (opt-in; only title, artist, album
  // and length go out). Found lyrics and misses are kept on this
  // device ("oros-music-lyrics", the 150 newest; misses for a week).
  var LY_KEY = "oros-music-lyrics", LY_MAX = 150, LY_MISS = 7 * 86400000;
  var LRCLIB = "https://lrclib.net/api/";
  function lyCache() {
    try { var o = JSON.parse(localStorage.getItem(LY_KEY) || "null"); return o && typeof o === "object" ? o : {}; } catch (e) { return {}; }
  }
  function lyPut(k, rec) {
    var all = lyCache();
    rec.m = Date.now();
    all[k] = rec;
    var keys = Object.keys(all).sort(function (a, b) { return (all[b].m || 0) - (all[a].m || 0); });
    keys.slice(LY_MAX).forEach(function (x) { delete all[x]; });
    for (var n = keys.length; n > 0; n--) {
      try { localStorage.setItem(LY_KEY, JSON.stringify(all)); return; }
      catch (e) { delete all[keys[n - 1]]; }      // storage full: drop the oldest
    }
  }
  function lyOf(text, src) { var r = C.parseLrc(text); return r.lines.length || r.plain ? { lines: r.lines, plain: r.plain, src: src } : null; }
  function recOf(p) { for (var i = 0; i < tracks.length; i++) if (tracks[i].p === p) return tracks[i]; return null; }
  // → Promise<{ lines, plain, src } | { instr } | { ask } | { none } | { err }>
  function lyricsFor(c, online) {
    var local = !c.p || !LIB ? Promise.resolve(null) : LIB.lrcFor(c.p).then(function (txt) {
      if (txt && lyOf(txt, "file")) return lyOf(txt, "file");
      var rec = recOf(c.p);
      return rec && rec.ly ? LIB.tagLyrics(c.p).then(function (tx) { return tx ? lyOf(tx, "tags") : null; }) : null;
    });
    return local.then(function (found) {
      if (found) return found;
      var hit = lyCache()[c.k];
      if (hit && !hit.n) return hit.i ? { instr: 1 } : lyOf(hit.s || hit.p || "", "lrclib") || { none: 1 };
      if (hit && hit.n && Date.now() - hit.m < LY_MISS && !online) return { none: 1 };
      if (prefs.ly !== "on" && !online) return prefs.ly === "off" ? { none: 1 } : { ask: 1 };
      if (navigator.onLine === false) return { err: "offline" };
      return lrclib(c);
    });
  }
  function lrclib(c) {
    var q = function (o) { return Object.keys(o).filter(function (k) { return o[k]; }).map(function (k) { return k + "=" + encodeURIComponent(o[k]); }).join("&"); };
    var get = function (u) {
      return fetch(LRCLIB + u, { credentials: "omit", referrerPolicy: "no-referrer" }).then(function (r) {
        if (r.status === 404) return null;
        if (!r.ok) throw new Error("http");
        return r.json();
      });
    };
    var one = q({ track_name: c.t, artist_name: c.a, album_name: c.al, duration: c.d ? String(Math.round(c.d)) : "" });
    var keep = function (x) {
      if (!x) { lyPut(c.k, { n: 1 }); return { none: 1 }; }
      var rec = { s: typeof x.syncedLyrics === "string" ? x.syncedLyrics.slice(0, 30000) : "", p: typeof x.plainLyrics === "string" ? x.plainLyrics.slice(0, 30000) : "", i: x.instrumental ? 1 : 0 };
      if (!rec.s && !rec.p && !rec.i) { lyPut(c.k, { n: 1 }); return { none: 1 }; }
      lyPut(c.k, rec);
      return rec.i && !rec.s && !rec.p ? { instr: 1 } : lyOf(rec.s || rec.p, "lrclib") || { none: 1 };
    };
    return (c.al && c.d ? get("get?" + one) : Promise.resolve(null)).then(function (x) {
      if (x) return keep(x);
      return get("search?" + q({ track_name: c.t, artist_name: c.a })).then(function (list) { return keep(C.lrclibPick(list, c)); });
    }).catch(function () { return { err: "net" }; });
  }
  // The lyrics panel of the full player. → { tick(pos) }
  function lyPanel(box, c) {
    var my = {}, lines = null, at = -2, rows = [];
    box.textContent = "";
    box.appendChild(el("p", "empty", t("ly.wait")));
    var show = function (r) {
      if (box._for !== c.k) return;
      box.textContent = "";
      if (r.ask) {
        var ask = el("div", "ly-ask");
        ask.appendChild(el("h3", "q-h", t("ly.askT")));
        ask.appendChild(el("p", "dim small", t("ly.ask")));
        var bt = el("div", "dlg-btns");
        bt.appendChild(button(t("ly.no"), "txt-btn", function () { prefs.ly = "off"; savePrefs(); show({ none: 1 }); }));
        bt.appendChild(button(t("ly.yes"), "txt-btn accent", function () { prefs.ly = "on"; savePrefs(); go(true); }));
        ask.appendChild(bt);
        box.appendChild(ask);
        return;
      }
      if (r.err || r.none || r.instr) {
        box.appendChild(el("p", "empty", t(r.instr ? "ly.instr" : r.err === "offline" ? "ly.offline" : r.err ? "ly.err" : "ly.none")));
        if (r.err || (r.none && prefs.ly !== "off" && navigator.onLine !== false)) box.appendChild(el("div", "dlg-btns center")).appendChild(button(t("ly.retry"), "txt-btn", function () { go(true); }));
        return;
      }
      var wrap = el("div", "ly-text" + (r.lines.length ? " synced" : ""));
      if (r.lines.length) {
        lines = r.lines;
        if (H && typeof H.lyrics === "function") { try { H.lyrics(c.k, lines); } catch (e) {} }   // ISLAND-1
        rows = lines.map(function (x) {
          var b = el("button", "ly-l", x.s || "♪");
          b.type = "button";
          b.addEventListener("click", function () { H.seekTo(x.t); });
          wrap.appendChild(b);
          return b;
        });
      } else {
        wrap.appendChild(el("p", "ly-plain", r.plain));
        box.appendChild(wrap);
        box.appendChild(el("p", "dim small ly-src", t("ly.plain")));
        wrap = null;
      }
      if (wrap) box.appendChild(wrap);
      var src = el("p", "dim small ly-src");
      if (r.src === "lrclib") {
        src.appendChild(document.createTextNode(t("ly.from", { s: "" })));
        var a = el("button", "link", "LRCLIB");
        a.type = "button";
        a.addEventListener("click", function () { openExt("https://lrclib.net/"); });
        src.appendChild(a);
      } else src.textContent = t("ly.from", { s: t(r.src === "file" ? "ly.file" : "ly.tags") });
      box.appendChild(src);
      at = -2;
      my.tick(H.getState().pos);
    };
    var go = function (online) {
      box._for = c.k;
      box.textContent = "";
      box.appendChild(el("p", "empty", t("ly.wait")));
      lyricsFor(c, online).then(show, function () { show({ err: "net" }); });
    };
    my.tick = function (pos) {
      if (!lines) return;
      var i = C.lrcAt(lines, pos);
      if (i === at) return;
      if (rows[at]) rows[at].classList.remove("on");
      at = i;
      if (rows[i]) {
        rows[i].classList.add("on");
        var r = rows[i];
        box.scrollTop = Math.max(0, r.offsetTop - box.clientHeight / 2 + r.offsetHeight / 2);
      }
    };
    go(false);
    return my;
  }
  function hasSound() { return !!(H && typeof H.sound === "function"); }
  function eqLabel(hz) { return hz >= 1000 ? t("snd.khz", { n: hz / 1000 }) : t("snd.hz", { n: hz }); }
  function soundDlg() {
    if (!hasSound()) return;
    var dlg = makeDialog("mu-sound", "menu-dlg sound-dlg");
    dlg.appendChild(el("h2", "dlg-title", t("snd.title")));
    var s = H.sound();
    // Equalizer
    var eqOn = el("label", "check");
    var cb = el("input"); cb.type = "checkbox"; cb.checked = !!s.eq.on;
    eqOn.appendChild(cb); eqOn.appendChild(el("span", "", t("snd.eq")));
    dlg.appendChild(eqOn);
    dlg.appendChild(el("p", "dim small", t("snd.pods")));   // AUDIO-1 K5
    var lab = el("label", "field");
    lab.appendChild(el("span", "dim small", t("snd.preset")));
    var sel = el("select");
    Object.keys(C.EQ_PRESETS).concat(["custom"]).forEach(function (k) {
      var o = el("option", "", t(k === "custom" ? "snd.custom" : "eq." + k)); o.value = k; sel.appendChild(o);
    });
    sel.value = s.eq.p;
    lab.appendChild(sel);
    dlg.appendChild(lab);
    var bands = el("div", "eq-bands"), ranges = [];
    C.EQ_HZ.forEach(function (hz, i) {
      var row = el("label", "eq-band");
      row.appendChild(el("span", "eq-hz small", eqLabel(hz)));
      var r = el("input");
      r.type = "range"; r.min = "-12"; r.max = "12"; r.step = "1"; r.value = String(s.eq.g[i]);
      r.setAttribute("aria-label", t("snd.eq") + " " + eqLabel(hz));
      var v = el("span", "eq-v small", (s.eq.g[i] > 0 ? "+" : "") + s.eq.g[i]);
      r.addEventListener("input", function () {
        var g = ranges.map(function (x) { return +x.value; });
        v.textContent = (+r.value > 0 ? "+" : "") + r.value;
        sel.value = "custom";
        H.setSound({ eq: { on: 1, p: "custom", g: g } });
        cb.checked = true; paintOn();
      });
      ranges.push(r);
      row.appendChild(r); row.appendChild(v);
      bands.appendChild(row);
    });
    dlg.appendChild(bands);
    var eqNote = el("p", "dim small", t("snd.eqHint"));
    dlg.appendChild(eqNote);
    var paintOn = function () {
      var st = H.getState(), on = cb.checked;
      bands.classList.toggle("off", !on);
      eqNote.textContent = on && st.cur && !st.eq ? t("snd.eqOff") : t("snd.eqHint");
    };
    var setBands = function (g) { ranges.forEach(function (r, i) { r.value = String(g[i]); r.nextSibling.textContent = (g[i] > 0 ? "+" : "") + g[i]; }); };
    cb.addEventListener("change", function () { H.setSound({ eq: { on: cb.checked ? 1 : 0 } }); paintOn(); });
    sel.addEventListener("change", function () {
      var g = C.EQ_PRESETS[sel.value] ? C.EQ_PRESETS[sel.value].slice() : ranges.map(function (x) { return +x.value; });
      setBands(g);
      cb.checked = true;
      H.setSound({ eq: { on: 1, p: sel.value, g: g } });
      paintOn();
    });
    // Crossfade + gapless
    var xl = el("label", "field");
    var xt = el("span", "dim small");
    var xr = el("input"); xr.type = "range"; xr.min = "0"; xr.max = "12"; xr.step = "1"; xr.value = String(s.xf);
    var xLabel = function () { xt.textContent = t("snd.xf") + ": " + (+xr.value ? t("snd.xfS", { n: xr.value }) : t("snd.xfOff")); };
    xLabel();
    xr.addEventListener("input", xLabel);
    xr.addEventListener("change", function () { H.setSound({ xf: +xr.value }); });
    xl.appendChild(xt); xl.appendChild(xr);
    dlg.appendChild(xl);
    var gl = el("label", "check");
    var gc = el("input"); gc.type = "checkbox"; gc.checked = !!s.gap;
    gc.addEventListener("change", function () { H.setSound({ gap: gc.checked ? 1 : 0 }); });
    gl.appendChild(gc); gl.appendChild(el("span", "", t("snd.gap")));
    dlg.appendChild(gl);
    // ReplayGain
    var rl = el("label", "field");
    rl.appendChild(el("span", "dim small", t("snd.rg")));
    var rs = el("select");
    [["off", "snd.rgOff"], ["auto", "snd.rgAuto"], ["track", "snd.rgTrack"], ["album", "snd.rgAlbum"]].forEach(function (x) {
      var o = el("option", "", t(x[1])); o.value = x[0]; rs.appendChild(o);
    });
    rs.value = s.rg;
    rs.addEventListener("change", function () { H.setSound({ rg: rs.value }); });
    rl.appendChild(rs);
    dlg.appendChild(rl);
    dlg.appendChild(el("p", "dim small", t("snd.rgHint")));
    var row = el("div", "dlg-btns");
    row.appendChild(button(t("snd.reset"), "txt-btn", function () {
      H.setSound({ eq: { on: 0, p: "flat", g: C.EQ_PRESETS.flat.slice() }, xf: 0, gap: 1, rg: "auto", pre: 0 });
      dlg.close(); soundDlg();
    }));
    row.appendChild(button(t("close"), "txt-btn accent", function () { dlg.close(); }));
    dlg.appendChild(row);
    openDialog(dlg);
    paintOn();
  }
  function sleepLeft(st) {
    var s = st && st.sleep;
    if (!s) return "";
    if (s.end) return t("sl.leftEnd");
    if (!s.at) return "";
    var ms = Math.max(0, s.at - Date.now()), m = Math.ceil(ms / 60000);
    return t("sl.left", { n: m > 1 ? t("sl.min", { n: m }) : C.fmtTime(ms / 1000) });
  }
  function sleepDlg() {
    if (!hasSound()) return;
    var st = H.getState(), items = [];
    if (st.sleep && (st.sleep.at || st.sleep.end)) items.push([t("sl.off"), function () { H.sleep(0); showToast(t("sl.cleared")); }, true]);
    C.SLEEP_MIN.forEach(function (n) { items.push([t("sl.min", { n: n }), function () { H.sleep(n); showToast(t("sl.set", { n: t("sl.min", { n: n }) })); }]); });
    items.push([t("sl.end"), function () { H.sleep("end"); showToast(t("sl.setEnd")); }]);
    menuDlg(items, t("sl.title"), sleepLeft(st));
  }

  // AUDIO-1 K5: speed in Music (Podcasts had it, Music had not).
  function rateText(r) { var n = r; try { n = r.toLocaleString(LANG === "el" ? "el" : LANG); } catch (e) {} return n + "×"; }
  function speedDlg() {
    if (!H || typeof H.setRate !== "function") return;
    var cur = H.getState().rate || 1;
    menuDlg(C.RATES.map(function (r) {
      return [rateText(r) + (r === cur ? " ✓" : ""), function () { H.setRate(r); }];
    }), t("rate.title"), t("rate.note"));
  }

  // ---------- 8. Dialogs, toasts, keyboard ----------
  function makeDialog(id, cls) {
    var old = $(id);
    if (old) { try { old.close(); } catch (e) {} old.remove(); }
    var dlg = el("dialog", cls || "");
    dlg.id = id;
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener("close", function () { parkToast(); setTimeout(function () { if (!dlg.open) dlg.remove(); }, 0); });
    return dlg;
  }
  function openDialog(dlg) { document.body.appendChild(dlg); dlg.showModal(); }
  // items: [[label, fn, danger?]]
  function menuDlg(items, title, sub) {
    var dlg = makeDialog("mu-menu", "menu-dlg");
    if (title) dlg.appendChild(el("h2", "dlg-title", title));
    if (sub) dlg.appendChild(el("p", "dim small dlg-sub", sub));
    var col = el("div", "menu-col");
    items.forEach(function (x) { col.appendChild(button(x[0], x[2] ? "danger" : "", function () { dlg.close(); x[1](); })); });
    col.appendChild(button(t("cancel"), "", function () { dlg.close(); }));
    dlg.appendChild(col);
    openDialog(dlg);
  }
  function promptDlg(title, label, value, okLabel, fn, max) {
    var dlg = makeDialog("mu-prompt", "menu-dlg");
    var form = el("form", "");
    form.method = "dialog";
    form.appendChild(el("h2", "dlg-title", title));
    var lab = el("label", "field");
    lab.appendChild(el("span", "dim small", label));
    var inp = el("input");
    inp.type = "text"; inp.maxLength = max || C.LIM.plName; inp.value = value || "";
    if (max) inp.inputMode = "url";
    if (max) { inp.spellcheck = false; inp.setAttribute("autocapitalize", "none"); }
    lab.appendChild(inp);
    form.appendChild(lab);
    var row = el("div", "dlg-btns");
    row.appendChild(button(t("cancel"), "txt-btn", function () { dlg.close(); }));
    var ok = el("button", "txt-btn accent", okLabel);
    ok.type = "submit";
    row.appendChild(ok);
    form.appendChild(row);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var v = C.clean(inp.value, max || C.LIM.plName);
      if (!v) { inp.focus(); return; }
      dlg.close();
      fn(v);
    });
    dlg.appendChild(form);
    openDialog(dlg);
    inp.focus(); inp.select();
  }
  function confirmDlg(text, okLabel, fn) {
    var dlg = makeDialog("mu-confirm", "menu-dlg");
    dlg.appendChild(el("p", "confirm-text", text));
    var row = el("div", "dlg-btns");
    row.appendChild(button(t("cancel"), "txt-btn", function () { dlg.close(); }));
    row.appendChild(button(okLabel, "txt-btn danger", function () { dlg.close(); fn(); }));
    dlg.appendChild(row);
    openDialog(dlg);
  }
  function settingsDlg() {
    var dlg = makeDialog("mu-settings", "menu-dlg");
    dlg.appendChild(el("h2", "dlg-title", t("s.title")));
    if (window.OrosAudioTabs) dlg.appendChild(window.OrosAudioTabs.settingsNav());   // AUDIO-1 K4
    dlg.appendChild(el("p", "dim small", t("s.stats", { n: tracks.length, a: albumsAll().length, r: artistsAll().length })));
    var lab = el("label", "field");
    lab.appendChild(el("span", "dim small", t("s.legacy")));
    var sel = el("select");
    [["auto", "s.legacyAuto"], ["el", "s.legacyEl"], ["latin", "s.legacyLatin"]].forEach(function (x) {
      var o = el("option", "", t(x[1])); o.value = x[0]; if (prefs.legacy === x[0]) o.selected = true; sel.appendChild(o);
    });
    sel.addEventListener("change", function () { prefs.legacy = sel.value; savePrefs(); dlg.close(); rescan(true); });
    lab.appendChild(sel);
    dlg.appendChild(lab);
    if (O) {
      var ol = el("label", "check");
      var cb = el("input");
      cb.type = "checkbox"; cb.checked = !!prefs.open;
      cb.addEventListener("change", function () { prefs.open = cb.checked; savePrefs(); renderKeepScroll(); });
      ol.appendChild(cb);
      ol.appendChild(el("span", "", t("s.open")));
      dlg.appendChild(ol);
      dlg.appendChild(el("p", "dim small", t("s.openHint")));
      if (prefs.open) dlg.appendChild(el("div", "menu-col")).appendChild(button(t("src.btn"), "", function () { dlg.close(); sourcesDlg(); }));
      if (A) {
        var ml = el("label", "check");
        var mc = el("input");
        mc.type = "checkbox"; mc.checked = !!prefs.mb;
        mc.addEventListener("change", function () { prefs.mb = mc.checked; savePrefs(); renderKeepScroll(); });
        ml.appendChild(mc);
        ml.appendChild(el("span", "", t("s.mb")));
        dlg.appendChild(ml);
        dlg.appendChild(el("p", "dim small", t("s.mbHint")));
      }
      var el2 = el("label", "check");
      var ec = el("input");
      ec.type = "checkbox"; ec.checked = !!prefs.emb;
      ec.addEventListener("change", function () {
        prefs.emb = ec.checked; savePrefs();
        var d = $("emb");
        if (!ec.checked && d && /bandcamp|soundcloud/.test((d.querySelector("iframe") || {}).src || "")) embedClose();
        renderKeepScroll();
      });
      el2.appendChild(ec);
      el2.appendChild(el("span", "", t("s.emb")));
      dlg.appendChild(el2);
      dlg.appendChild(el("p", "dim small", t("s.embHint")));
      // MU-YT1: YouTube (a Google service, YT-1): off, private, or with the
      // person's own sign-in in this browser. MU-SP1: Spotify.
      var yf = el("label", "field");
      yf.appendChild(el("span", "", t("s.yt")));
      var ys = el("select");
      [[0, "yt.off"], [1, "yt.priv"], [2, "yt.acct"]].forEach(function (o) {
        var op = el("option", "", t(o[1])); op.value = String(o[0]); if (prefs.yt === o[0]) op.selected = true; ys.appendChild(op);
      });
      ys.addEventListener("change", function () {
        emSet("yt", +ys.value);
        if (!prefs.yt && ytCur) embedClose();
        renderKeepScroll();
      });
      yf.appendChild(ys);
      dlg.appendChild(yf);
      dlg.appendChild(el("p", "dim small", t("s.ytHint")));
      var sl = el("label", "check");
      var sc0 = el("input");
      sc0.type = "checkbox"; sc0.checked = !!prefs.sp;
      sc0.addEventListener("change", function () {
        emSet("sp", sc0.checked);
        var d = $("emb");
        if (!sc0.checked && d && /spotify/.test((d.querySelector("iframe") || {}).src || "")) embedClose();
        renderKeepScroll();
      });
      sl.appendChild(sc0);
      sl.appendChild(el("span", "", t("s.sp")));
      dlg.appendChild(sl);
      dlg.appendChild(el("p", "dim small", t("s.spHint")));
      // MU-DZ / MU-MC: Deezer and Mixcloud, each its own switch.
      [["dz", /deezer/], ["mc", /mixcloud/]].forEach(function (o) {
        var lb = el("label", "check"), cx = el("input");
        cx.type = "checkbox"; cx.checked = !!prefs[o[0]];
        cx.addEventListener("change", function () {
          emSet(o[0], cx.checked);
          var d = $("emb");
          if (!cx.checked && d && o[1].test((d.querySelector("iframe") || {}).src || "")) embedClose();
          renderKeepScroll();
        });
        lb.appendChild(cx);
        lb.appendChild(el("span", "", t("s." + o[0])));
        dlg.appendChild(lb);
        dlg.appendChild(el("p", "dim small", t("s." + o[0] + "Hint")));
      });
      var nOff = Object.keys(offKeys).length;
      if (nOff) {
        dlg.appendChild(el("p", "dim small", t("s.offInfo", { n: nSongs(nOff), s: fmtSize(offSize()) })));
        dlg.appendChild(el("div", "menu-col")).appendChild(button(t("s.offClear"), "danger", function () {
          dlg.close();
          confirmDlg(t("s.offClearQ", { n: nOff }), t("s.offClear"), function () { delOffline(Object.keys(offKeys)); });
        }));
      }
    }
    var ll = el("label", "check");
    var lc = el("input");
    lc.type = "checkbox"; lc.checked = prefs.ly === "on";
    lc.addEventListener("change", function () { prefs.ly = lc.checked ? "on" : "off"; savePrefs(); });
    ll.appendChild(lc);
    ll.appendChild(el("span", "", t("s.lrclib")));
    dlg.appendChild(ll);
    dlg.appendChild(el("p", "dim small", t("s.lrclibHint")));
    var col = el("div", "menu-col");
    if (hasSound()) col.appendChild(button(t("snd.title"), "", function () { dlg.close(); soundDlg(); }));
    if (LB) {
      var lp = LB.prefs();
      col.appendChild(button(lp ? t("lb.btnAs", { u: lp.u }) : t("lb.btn"), "", function () { dlg.close(); lbDlg(); }));
    }
    if (MX && tracks.length) {
      col.appendChild(button(t("cv.find"), "", function () { dlg.close(); findCovers(albumsAll()); }));
      col.appendChild(el("p", "dim small", t("cv.hint")));
    }
    col.appendChild(button(t("s.rescan"), "", function () { dlg.close(); rescan(true); }));
    col.appendChild(el("p", "dim small", t("s.rescanHint")));
    col.appendChild(button(t("s.folder"), "", function () { dlg.close(); openInFiles(); }));
    dlg.appendChild(col);
    dlg.appendChild(el("p", "dim small keys", t("s.keys")));
    var row = el("div", "dlg-btns");
    row.appendChild(button(t("close"), "txt-btn", function () { dlg.close(); }));
    dlg.appendChild(row);
    openDialog(dlg);
  }
  function showToast(text) {
    try {
      var n = (window.parent && window.parent !== window && window.parent.orosNotifs) || null;
      if (n && typeof n.transient === "function" && n.transient({ ns: "music", title: String(text) })) return;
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
    document.addEventListener("keydown", function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey || !H) return;
      var tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (tag === "BUTTON" && (e.key === " " || e.key === "Enter")) return;
      var st = H.getState();
      if (!st.cur) return;
      if (e.key === " ") { e.preventDefault(); H.toggle(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); if (e.shiftKey) H.prev(); else H.seekBy(-10); }
      else if (e.key === "ArrowRight") { e.preventDefault(); if (e.shiftKey) H.next(); else H.seekBy(10); }
      else if (e.key === "s" || e.key === "S") H.setShuffle(!st.shf);
      else if (e.key === "r" || e.key === "R") H.cycleRepeat();
      else if (e.key === "l" || e.key === "L") { toggleLike(st.cur); renderKeepScroll(); }
    });
  }
  // Drop files anywhere on the window to add them.
  function wireDrop() {
    var depth = 0, box = $("drop");
    var has = function (e) { return e.dataTransfer && [].indexOf.call(e.dataTransfer.types || [], "Files") >= 0; };
    document.addEventListener("dragenter", function (e) { if (!has(e)) return; depth++; box.hidden = false; });
    document.addEventListener("dragleave", function () { depth = Math.max(0, depth - 1); if (!depth) box.hidden = true; });
    document.addEventListener("dragover", function (e) { if (has(e)) e.preventDefault(); });
    document.addEventListener("drop", function (e) {
      if (!has(e)) return;
      e.preventDefault();
      depth = 0; box.hidden = true;
      var files = [].slice.call(e.dataTransfer.files || []);
      if (files.length) addFiles(files);
    });
  }

  // ---------- 9. Palette ----------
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

  // ---------- 10. Wiring & boot ----------
  function applyI18n() {
    document.title = t("app") + " · orOS";
    document.documentElement.lang = LANG;
    $("app-name").textContent = t("app");
    [].forEach.call(document.querySelectorAll("[data-i18n]"), function (n) { n.textContent = t(n.getAttribute("data-i18n")); });
    [].forEach.call(document.querySelectorAll("[data-ic]"), function (n) { n.innerHTML = I[n.getAttribute("data-ic")] || ""; });
    var ib = function (id, icon, label) { var b = $(id); b.innerHTML = icon; b.setAttribute("aria-label", label); b.title = label; };
    ib("back-btn", I.left, t("btn.back"));
    ib("add-btn", I.plus, t("btn.add"));
    ib("more-btn", I.gear, t("btn.more"));
    ib("pl-next", I.next, t("next"));
    ib("pl-play", I.play, t("play"));
    ib("pl-like", I.heart, t("like"));
    $("pl-open").setAttribute("aria-label", t("q.now"));
  }
  function wire() {
    [].forEach.call(document.querySelectorAll("#tabs [data-tab]"), function (b) {
      b.addEventListener("click", function () { setTab(b.getAttribute("data-tab")); });
    });
    $("back-btn").addEventListener("click", goBack);
    $("add-btn").addEventListener("click", addMenu);
    $("more-btn").addEventListener("click", settingsDlg);
    $("pl-play").addEventListener("click", function () { if (H) H.toggle(); });
    $("pl-next").addEventListener("click", function () { if (H) H.next(); });
    $("pl-like").addEventListener("click", function () { var c = H && H.getState().cur; if (c) { toggleLike(c); renderKeepScroll(); } });
    $("pl-open").addEventListener("click", fullPlayer);
    wireKeyboard();
    wireDrop();
  }
  var paintTimer = null;
  function onHost(ev, arg) {
    if (ev === "play") embedClose();
    if ((ev === "play" || ev === "load") && castCtl) castFollow();
    if (ev === "time") {
      if (paintTimer) return;
      paintTimer = setTimeout(function () { paintTimer = null; paintPlayer(); }, 250);
      return;
    }
    if (ev === "data") { renderKeepScroll(); return; }
    if (ev === "off" || ev === "bytes") { paintDl(arg); return; }
    if (ev === "offOne" || ev === "offDone") {
      paintDl(arg);
      loadOff().then(renderKeepScroll, function () {});
      // Standalone (no shell): the host has nowhere to show its notice.
      if (ev === "offDone" && arg && arg.n && !shellWin()) {
        showToast((arg.ok ? t("toast.offSaved", { n: nSongs(arg.ok) }) : "") + (arg.bad ? (arg.ok ? " " : "") + t("toast.offFail", { n: arg.bad }) : ""));
      }
      return;
    }
    if (ev === "index") { loadIndex().then(renderKeepScroll); return; }
    if (ev === "error") { var st = H.getState(); if (st.error && st.error !== "NotAllowedError") showToast(arg && arg.skip ? t("toast.skipped", { t: arg.skip }) : t("toast.cant")); }
    paintPlayer();
    paintPlaying();
    var full = $("mu-full");
    if (full && full.open && full._paint) full._paint(ev === "load" || ev === "queue" || ev === "data");
  }
  // Deep links (shell __orosOpenAt / __orosTakeTarget): { album } |
  // { artist } | { pl } | { liked: 1 } | { track } (plays it) |
  // { ia } (an Internet Archive album) | { jm } (a Jamendo album) |
  // { playPath } (a song already under the music folder, from Files) |
  // { openFile: { token } } (a song from elsewhere: Files' "Open with",
  // shell fileopen.js; copied into the music folder, then played) |
  // { shuffleAll: true } (orOS Music icon shortcut: every song here,
  // shuffled) | { addUrl: { url } } (a link shared to orOS Music) |
  // { addRef: { ref } } / { addList: { n, refs } } / { findSong: { q } } (a song sent with "Send to
  // someone", BR-SHARE-TRACK).
  function playPath(p) {
    // A scan already running (the one at boot) may have started before
    // the file came in: then one more scan picks it up.
    return rescan(false).then(function () { return byPath[p] ? null : rescan(false); }).then(function () {
      var r = byPath[p];
      if (r) playRows([r], 0, { kind: "song", id: r.k, n: r.t }, false);
      else showToast(t("toast.cant"));
    });
  }
  function openFileTarget(o) {
    var f = null;
    try {
      var p = window.parent;
      if (o && typeof o.token === "string" && p && p !== window && typeof p.__orosTakeFile === "function") f = p.__orosTakeFile(o.token);
    } catch (e) { f = null; }
    if (!f || !C.isAudioName(f.name)) { showToast(t("toast.cant")); return; }
    if (!LIB.fs()) { showToast(t("toast.noFs")); return; }
    LIB.addFiles([f]).then(function (r) {
      if (!r.paths.length) { showToast(t("toast.cant")); return; }
      showToast(t("toast.saved1"));
      return playPath(r.paths[0]);
    }, function () { showToast(t("toast.cant")); });
  }
  // A shared link: a song plays at once (nothing is saved; Like keeps
  // it), a playlist file or anything else opens the Import or the Add a
  // feed dialog filled in, so nothing is added before a tap.
  function addUrlTarget(o) {
    var u = o && typeof o.url === "string" ? o.url.trim().slice(0, 1000) : "";
    if (C.embedUrl(u)) { embedOpen(u); return; }
    if (!/^https?:\/\/[^\s]+$/i.test(u) || !SV) { showToast(t("toast.cant")); return; }
    var bare = u.split(/[?#]/)[0];
    if (SV.AUDIO_RE.test(bare)) {
      var r = SV.linkRef({ u: u });
      if (r) playRows([r], 0, { kind: "song", id: r.k, n: r.t }, false);
      else showToast(t("toast.cant"));
    } else if (SV.LIST_RE.test(bare)) promptDlg(t("sv.import"), t("imp.urlPh"), u, t("imp.go"), importUrl, 1000);
    else feedDlg(u);
  }
  // A song someone shared (share/ "Add to my orOS", BR-SHARE-TRACK):
  // nothing is kept before a tap on Like or a playlist.
  function addRefTarget(o) {
    var ref = o && o.ref ? C.normRef(o.ref) : null;
    if (!ref || !C.isRemote(ref)) { showToast(t("toast.cant")); return; }
    menuDlg([
      [t("play"), function () { playRows([ref], 0, { kind: "song", id: ref.k, n: ref.t }, false); }],
      [t("like"), function () { if (!C.isLiked(D(), ref.k)) toggleLike(ref); else showToast(t("toast.liked")); }],
      [t("m.addPl"), function () { addToPlaylist([ref]); }]
    ], ref.t, ref.a);
  }
  // An album or a playlist someone shared: Play all, or keep it as a
  // playlist of my own (nothing kept before that tap).
  function addListTarget(o) {
    var refs = o && Array.isArray(o.refs) ? o.refs.slice(0, 200).map(C.normRef).filter(function (r) { return r && C.isRemote(r); }) : [];
    if (!refs.length) { showToast(t("toast.cant")); return; }
    var name = o && typeof o.n === "string" ? o.n.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 100) : "";
    menuDlg([
      [t("sh.playAll"), function () { playRows(refs, -1, { kind: "song", id: refs[0].k, n: name || refs[0].t }, false); }],
      [t("sh.savePl"), function () {
        var nm = name || t("pl.my", { n: D().pls.length + 1 });
        mutate(function (d, now) { return C.addPl(d, nm, refs, now).data; });
        showToast(t("toast.added", { n: nm }));
      }]
    ], name || t("kind.pl"), nSongs(refs.length));
  }
  // Only a song's name came (from someone's own server or device): the
  // search, typed in.
  function findSongTarget(o) {
    var q = o && typeof o.q === "string" ? o.q.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 200) : "";
    if (!q) return;
    searchQ = q; onlineQ = q;
    setTab("search");
  }
  function openTarget(tg) {
    if (!H || !tg || typeof tg !== "object" || document.querySelector("dialog[open]")) return;
    if (tg.settings === true) { settingsDlg(); return; }   // AUDIO-1 K4: from another tab's settings
    if (tg.sound === true) { soundDlg(); return; }         // AUDIO-1 K5: the equalizer, from Podcasts' settings
    if (tg.addUrl && typeof tg.addUrl === "object") { addUrlTarget(tg.addUrl); return; }
    if (tg.addRef && typeof tg.addRef === "object") { addRefTarget(tg.addRef); return; }
    if (tg.addList && typeof tg.addList === "object") { addListTarget(tg.addList); return; }
    if (tg.findSong && typeof tg.findSong === "object") { findSongTarget(tg.findSong); return; }
    if (tg.shuffleAll === true) {
      // (No songs yet: Home shows how to add them.)
      if (tracks.length) playRows(tracks, -1, { kind: "all", id: "", n: t("now.lib") }, true);
      return;
    }
    if (tg.openFile && typeof tg.openFile === "object") { openFileTarget(tg.openFile); return; }
    if (typeof tg.playPath === "string") {
      if (tg.playPath.indexOf(LIB.ROOT + "/") === 0) playPath(tg.playPath);
      return;
    }
    view = null; history = [];
    if (typeof tg.album === "string") openView({ kind: "album", id: tg.album });
    else if (typeof tg.artist === "string") openView({ kind: "artist", id: tg.artist });
    else if (typeof tg.pl === "string" && C.findPl(D(), tg.pl)) {
      openView({ kind: "pl", id: tg.pl });
      // AUDIO-1 K5: { pl, play } = a wake-up alarm with this playlist
      if (tg.play === true) { var wp = C.findPl(D(), tg.pl); playRows(wp.it, -1, { kind: "pl", id: wp.id, n: wp.n }, false); }
    }
    else if (tg.liked) openView({ kind: "liked" });
    else if (typeof tg.ia === "string" && O) openView({ kind: "ia", id: tg.ia });
    else if (A && O && typeof tg.mbartist === "string" && C.MBID_RE.test(tg.mbartist)) openView({ kind: "mba", id: tg.mbartist, n: typeof tg.n === "string" ? tg.n.slice(0, 200) : "", radio: tg.radio ? 1 : 0 });
    else if (typeof tg.jm === "string" && O) openView({ kind: "jm", id: tg.jm });
    else if (typeof tg.mix === "string" && MX && MIXES[tg.mix]) openView({ kind: "mix", id: tg.mix });
    else if (/^\d{4}$/.test(String(tg.recap || "")) && MX) openView({ kind: "recap", id: String(tg.recap) });
    else if (typeof tg.track === "string") {
      var r = resolve({ k: tg.track });
      if (r) {
        var al = C.albumKey(r) && albumsAll().filter(function (a) { return a.k === C.albumKey(r); })[0];
        if (al) { openView({ kind: "album", id: al.k }); playRows(al.list, al.list.indexOf(r), { kind: "album", id: al.k, n: al.n }, false); }
        else playRows([r], 0, { kind: "song", id: r.k, n: r.t }, false);
      }
    }
  }
  window.__orosOpenAt = openTarget;

  function boot() {
    inheritPalette();
    watchPalette();
    applyI18n();
    wire();
    if (!C || !ST || !LIB) { $("main").appendChild(el("div", "empty", t("toast.err", { c: "load" }))); return; }
    attach().then(function (api) {
      if (!api) { $("main").appendChild(el("div", "empty", t("toast.err", { c: "host" }))); return; }
      H = api;
      unsub = H.subscribe(onHost);
      if (typeof H.offStatus === "function") paintDl(H.offStatus());
      window.addEventListener("pagehide", function () { if (unsub) unsub(); });
      loadEuKey();
      return Promise.all([loadIndex(), loadOff().catch(function () {}), SV ? SV.ready().catch(function () {}) : null]).then(function () {
        renderAll();
        var tg = null;
        try {
          if (window.parent && window.parent !== window && typeof window.parent.__orosTakeTarget === "function") tg = (window.OrosAudioTabs && window.OrosAudioTabs.take()) || window.parent.__orosTakeTarget("music");   // AUDIO-1: or a tab hands over
        } catch (e) {}
        if (tg) openTarget(tg);
        // New or changed files in Files › Music since last time.
        return rescan(false);
      });
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
