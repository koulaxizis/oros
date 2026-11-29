// ============================================================
// orOS "Send to someone" — share/send.js (shell side, v1.0.0)
// Loaded by shell.js on first use (with share/kinds.js), never at
// boot. Two jobs:
//   open(opts)   the send dialog. opts = { kind, data, text? }: an app
//                hands over ONE item; the dialog makes the link
//                (optionally locked with a password) and offers Share,
//                Copy link, QR code, Email (orOS Mail), Save as file
//                and, when the app gave `text`, its old "send as text".
//                "With an expiry" (BR-SHARE-RELAY, share/relay.js) puts
//                the item on the orOS relay, encrypted, for 1 / 7 / 30
//                days; items too long for a plain link always go that
//                way. Such links are kept in "My shared links"
//                (share/out.js, synced) where they can be revoked.
//                An album (kind "album", share wave 4) comes as
//                { kind: "album", data: { t }, photos: [{ blob? | path?,
//                name?, c? }] }: share/album.js draws every photo again
//                (no EXIF / GPS) and it always goes with an expiry.
//   links()      the dialog straight on "My shared links" (Settings).
//   deliver(sh)  "Add to my orOS" from the receiving page: the item
//                waits in sessionStorage "oros-share-in" (this tab
//                only, never synced) and goes to the app's existing
//                receiver through __orosOpenAt.
// A plain link stores nothing anywhere; a link with an expiry stores
// only ciphertext on the relay and its secrets in "My shared links".
// ES5, like the shell. Strings EN/EL here (the shell's table stays
// untouched).
// ============================================================
(function () {
  "use strict";

  var K = window.OrosShareKinds;
  var R = window.OrosShareRelay;
  var OUT = window.OrosShareOut;
  var IN_KEY = "oros-share-in";
  var MIN_PASS = 6;
  var EYE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/>' +
    '<circle cx="12" cy="12" r="3"/></svg>';

  var STR = {
    en: {
      title: "Send to someone", close: "Close",
      warn: "Anyone who gets the link can see what is in it. A sent link cannot be taken back and does not expire.",
      warnLock: "The link alone shows nothing. Tell the password another way (in person, by phone).",
      lock: "Lock with a password", pass: "Password", show: "Show password", hide: "Hide password",
      passShort: "At least {n} characters", making: "Making the link…",
      share: "Share…", copy: "Copy link", qr: "QR code", mail: "Email", file: "Save as file", asText: "Send as text",
      copied: "Link copied", copyFail: "Could not copy. Select the link and copy it.",
      long: "Too long for a link ({n} characters). Save it as a file and attach that instead.",
      qrLong: "Too long for a QR code. Use the link or a file.", back: "Back",
      saved: "Saved", textCopied: "Text copied",
      fileHead: "Open this link to see it (orOS):",
      noApp: "This needs the {app} app, which is not in your orOS.",
      inBad: "The shared item could not be read.",
      failed: "Something went wrong. Try again.",
      mailPass: "The password comes separately.",
      exp: "With an expiry", "exp.1": "1 day", "exp.7": "7 days", "exp.30": "30 days",
      warnExp: "Stored encrypted on the orOS server until it expires; the server cannot read it. You can take it back in My shared links.",
      forced: "Too long for a plain link, so it is stored encrypted with an expiry.",
      full: "The orOS server has no room right now. Try a shorter expiry or try later.",
      rate: "You have shared a lot today. Try again tomorrow.",
      nostore: "Links with an expiry are not available right now.",
      net: "Could not reach the orOS server. Check your connection and try again.",
      mine: "My shared links", none: "No links with an expiry yet.",
      outUntil: "Until {d}", revoke: "Take back", sure: "Sure? Take back", revoked: "Taken back. The link no longer opens.",
      revokeFail: "Could not take it back. Check your connection and try again.", locked: "with password",
      preparing: "Preparing photos… {n} of {all}", noPhotos: "None of these pictures could be read.",
      albumWarn: "Photos are made smaller (2048 px at most) and lose their hidden details (place, camera, time) before they leave.",
      skipped: "Left out: {n} that could not be read.", cut: "Only the first {n} photos fit (25 MB or 200 photos at most).",
      imHead: "Send with", imPost: "A post on {n} is public: everyone who sees it can open the link.",
      mastoQ: "Your Mastodon server", mastoPh: "mastodon.social", mastoBad: "Write the server's name, like mastodon.social.",
      mastoGo: "Continue", sms: "SMS",
      pv: "Show the cover in chats", pvNote: "The preview link sends the song's details (not the file) through the orOS server so chat apps can show its cover and title; nothing is stored.",
      sh: "Short link", shNote: "The song's public details (title, artist, cover, the source's address; never who sent it) stay on the orOS server so the link can be short. Anyone with the link can open it, it cannot be taken back, and it stops working if nobody opens it for a year.",
      shFail: "No short link right now, so the long one is used.",
      fx: "Blur faces", fxNote: "Faces are found on this device and blurred only in the copies you send; your photos do not change. It finds where a face is, never who it is.",
      fxNeed: "The first time downloads about {mb} MB, once.", fxNeedRt: "The first time downloads about 0.3 MB, once.",
      "fx.blur": "Blur", "fx.pixelate": "Pixelate", "fx.fill": "Cover",
      fxLoad: "Downloading the face finder… {p}%", fxRun: "Looking for faces… {n} of {all}",
      fxFound: "{f} faces blurred in {p} of {all} photos. A face can be missed: tap a photo to check it.", fxNone: "No faces found. Tap a photo to mark one by hand.",
      fxFail: "Faces could not be blurred ({why}), so blurring is off. Nothing was sent.",
      fxCheck: "Check faces", fxHint: "Tap a face to keep it clear (dashed) or blur it again. Drag over the photo to add a face that was missed.",
      fxDone: "Done", fxCancel: "Cancel", fxPhoto: "Photo {n}: {f} faces", fxWait: "Wait until the photos are ready.",
      fxBad: "the download was damaged, try again", fxNet: "no connection to the download"
    },
    el: {
      title: "Στείλε σε κάποιον", close: "Κλείσιμο",
      warn: "Όποιος πάρει τον σύνδεσμο βλέπει τι έχει μέσα. Ό,τι στείλεις δεν παίρνεται πίσω και δεν λήγει.",
      warnLock: "Ο σύνδεσμος μόνος του δεν δείχνει τίποτα. Πες τον κωδικό από άλλο δρόμο (από κοντά, στο τηλέφωνο).",
      lock: "Κλείδωμα με κωδικό", pass: "Κωδικός", show: "Εμφάνιση κωδικού", hide: "Απόκρυψη κωδικού",
      passShort: "Τουλάχιστον {n} χαρακτήρες", making: "Φτιάχνω τον σύνδεσμο…",
      share: "Κοινοποίηση…", copy: "Αντιγραφή συνδέσμου", qr: "Κωδικός QR", mail: "Με email", file: "Αποθήκευση ως αρχείο", asText: "Αποστολή ως κείμενο",
      copied: "Ο σύνδεσμος αντιγράφηκε", copyFail: "Η αντιγραφή απέτυχε. Επίλεξε τον σύνδεσμο και αντίγραψέ τον.",
      long: "Πολύ μεγάλο για σύνδεσμο ({n} χαρακτήρες). Αποθήκευσέ το ως αρχείο και στείλε το συνημμένο.",
      qrLong: "Πολύ μεγάλο για κωδικό QR. Στείλε τον σύνδεσμο ή αρχείο.", back: "Πίσω",
      saved: "Αποθηκεύτηκε", textCopied: "Το κείμενο αντιγράφηκε",
      fileHead: "Άνοιξε αυτόν τον σύνδεσμο για να το δεις (orOS):",
      noApp: "Χρειάζεται την εφαρμογή {app}, που δεν υπάρχει στο orOS σου.",
      inBad: "Δεν ήταν δυνατό να διαβαστεί αυτό που σου έστειλαν.",
      failed: "Κάτι πήγε στραβά. Δοκίμασε ξανά.",
      mailPass: "Τον κωδικό θα τον πάρεις χωριστά.",
      exp: "Με λήξη", "exp.1": "1 μέρα", "exp.7": "7 μέρες", "exp.30": "30 μέρες",
      warnExp: "Αποθηκεύεται κρυπτογραφημένο στον server του orOS μέχρι να λήξει· ο server δεν μπορεί να το διαβάσει. Μπορείς να το πάρεις πίσω από «Οι σύνδεσμοί μου».",
      forced: "Είναι πολύ μεγάλο για απλό σύνδεσμο, οπότε αποθηκεύεται κρυπτογραφημένο με λήξη.",
      full: "Ο server του orOS δεν έχει χώρο αυτή τη στιγμή. Δοκίμασε μικρότερη λήξη ή αργότερα.",
      rate: "Μοιράστηκες πολλά σήμερα. Δοκίμασε ξανά αύριο.",
      nostore: "Οι σύνδεσμοι με λήξη δεν είναι διαθέσιμοι αυτή τη στιγμή.",
      net: "Δεν ήταν δυνατή η σύνδεση με τον server του orOS. Έλεγξε τη σύνδεσή σου και δοκίμασε ξανά.",
      mine: "Οι σύνδεσμοί μου", none: "Δεν υπάρχουν ακόμη σύνδεσμοι με λήξη.",
      outUntil: "Έως {d}", revoke: "Ανάκληση", sure: "Σίγουρα; Ανάκληση", revoked: "Ανακλήθηκε. Ο σύνδεσμος δεν ανοίγει πια.",
      revokeFail: "Η ανάκληση απέτυχε. Έλεγξε τη σύνδεσή σου και δοκίμασε ξανά.", locked: "με κωδικό",
      preparing: "Ετοιμάζω τις φωτογραφίες… {n} από {all}", noPhotos: "Καμία από αυτές τις εικόνες δεν διαβάστηκε.",
      albumWarn: "Οι φωτογραφίες μικραίνουν (έως 2048 px) και χάνουν τα κρυφά στοιχεία τους (τοποθεσία, κάμερα, ώρα) πριν φύγουν.",
      skipped: "Έμειναν έξω: {n} που δεν διαβάστηκαν.", cut: "Χωράνε μόνο οι πρώτες {n} φωτογραφίες (έως 25 MB ή 200 φωτογραφίες).",
      imHead: "Αποστολή με", imPost: "Μια ανάρτηση στο {n} είναι δημόσια: όποιος τη δει μπορεί να ανοίξει τον σύνδεσμο.",
      mastoQ: "Ο server σου στο Mastodon", mastoPh: "mastodon.social", mastoBad: "Γράψε το όνομα του server, π.χ. mastodon.social.",
      mastoGo: "Συνέχεια", sms: "SMS",
      pv: "Εξώφυλλο στις συνομιλίες", pvNote: "Ο σύνδεσμος με προεπισκόπηση στέλνει τα στοιχεία του τραγουδιού (όχι το αρχείο) μέσω του server του orOS, ώστε οι εφαρμογές συνομιλίας να δείχνουν εξώφυλλο και τίτλο· τίποτα δεν αποθηκεύεται.",
      sh: "Σύντομος σύνδεσμος", shNote: "Τα δημόσια στοιχεία του τραγουδιού (τίτλος, καλλιτέχνης, εξώφυλλο, η διεύθυνση της πηγής· ποτέ ποιος το έστειλε) μένουν στον server του orOS, για να είναι σύντομος ο σύνδεσμος. Όποιος έχει τον σύνδεσμο μπορεί να τον ανοίξει, δεν παίρνεται πίσω και σταματά να λειτουργεί αν δεν τον ανοίξει κανείς για έναν χρόνο.",
      shFail: "Δεν βγαίνει σύντομος σύνδεσμος αυτή τη στιγμή, οπότε μπαίνει ο μεγάλος.",
      fx: "Θόλωμα προσώπων", fxNote: "Τα πρόσωπα βρίσκονται σε αυτή τη συσκευή και θολώνουν μόνο στα αντίγραφα που στέλνεις· οι φωτογραφίες σου δεν αλλάζουν. Βρίσκει πού είναι ένα πρόσωπο, ποτέ ποιος είναι.",
      fxNeed: "Την πρώτη φορά κατεβαίνουν περίπου {mb} MB, μία φορά.", fxNeedRt: "Την πρώτη φορά κατεβαίνουν περίπου 0,3 MB, μία φορά.",
      "fx.blur": "Θόλωμα", "fx.pixelate": "Ψηφιδωτό", "fx.fill": "Κάλυψη",
      fxLoad: "Λήψη του εντοπισμού προσώπων… {p}%", fxRun: "Αναζήτηση προσώπων… {n} από {all}",
      fxFound: "Θόλωσαν {f} πρόσωπα σε {p} από {all} φωτογραφίες. Κάποιο πρόσωπο μπορεί να ξέφυγε: πάτα μια φωτογραφία για έλεγχο.", fxNone: "Δεν βρέθηκαν πρόσωπα. Πάτα μια φωτογραφία για να σημειώσεις ένα με το χέρι.",
      fxFail: "Τα πρόσωπα δεν θόλωσαν ({why}), οπότε το θόλωμα έκλεισε. Τίποτα δεν στάλθηκε.",
      fxCheck: "Έλεγχος προσώπων", fxHint: "Πάτα ένα πρόσωπο για να μείνει καθαρό (διακεκομμένο) ή να θολώσει ξανά. Σύρε πάνω στη φωτογραφία για να προσθέσεις πρόσωπο που ξέφυγε.",
      fxDone: "Έτοιμο", fxCancel: "Άκυρο", fxPhoto: "Φωτογραφία {n}: {f} πρόσωπα", fxWait: "Περίμενε να ετοιμαστούν οι φωτογραφίες.",
      fxBad: "η λήψη χάλασε, δοκίμασε ξανά", fxNet: "δεν υπάρχει σύνδεση για τη λήψη"
    }
  };
  // The shell's language (a pack language too: orosI18n, ../i18n.js).
  // The shell loads only its own pack, so withPack() fetches the
  // "share" pack (shared with kinds.js and view.js) before a window
  // opens; until it is here, English.
  function lang() {
    var I = window.orosI18n;
    if (I) { try { return I.lang(); } catch (e) {} }
    return window.orosLang === "el" ? "el" : "en";
  }
  function strs() {
    var l = lang(), I = window.orosI18n;
    if (!STR[l] && I) I.table(STR, "share", l);
    return STR[l] || STR.en;
  }
  function withPack(fn) {
    var l = lang(), I = window.orosI18n;
    if (!I || l === "en" || l === "el" || typeof I.ensure !== "function") { fn(); return; }
    var done = false;
    function go() {
      if (done) return;
      done = true;
      delete STR[l];
      if (K && typeof K.resetPacks === "function") K.resetPacks();
      fn();
    }
    try { I.ensure(l, "share", go); } catch (e) { go(); }
    setTimeout(go, 4000);   // offline and not cached: English
  }
  function T(k, p) {
    var s = strs()[k];
    if (typeof s !== "string") return s;
    Object.keys(p || {}).forEach(function (x) { s = s.split("{" + x + "}").join(String(p[x])); });
    return s;
  }
  function toast(text) {
    try {
      if (window.orosNotifs && typeof window.orosNotifs.transient === "function") {
        window.orosNotifs.transient({ ns: "system", title: text, body: "" });
        return;
      }
    } catch (e) {}
  }

  // ---------- Look ----------
  var CSS =
    "#osh-dlg{border:1px solid var(--border);border-radius:14px;background:var(--panel-bg);color:var(--text);" +
    "padding:18px;width:min(420px,calc(100vw - 32px));max-height:calc(100dvh - 32px);overflow:auto;box-sizing:border-box}" +
    "#osh-dlg::backdrop{background:rgba(0,0,0,.45)}" +
    "#osh-dlg h3{margin:0 0 4px;font-size:16px}" +
    "#osh-dlg .osh-sum{margin:0 0 10px;font-weight:600;font-size:13.5px;overflow-wrap:anywhere}" +
    "#osh-dlg .osh-warn{margin:0 0 12px;font-size:12.5px;line-height:1.5;color:var(--text-dim)}" +
    "#osh-dlg .osh-lock{display:flex;align-items:center;gap:8px;font-size:13.5px;margin:0 0 8px;cursor:pointer}" +
    "#osh-dlg .osh-sub{margin-left:26px}" +
    "#osh-dlg .osh-pass{display:flex;gap:6px;margin:0 0 6px}" +
    "#osh-dlg .osh-pass input{flex:1;min-width:0;padding:8px 10px;border:1px solid var(--border);border-radius:8px;" +
    "background:var(--panel-bg);color:var(--text);font-size:14px}" +
    "#osh-dlg .osh-eye{width:38px;border:1px solid var(--border);border-radius:8px;background:transparent;color:var(--text-dim);cursor:pointer}" +
    "#osh-dlg .osh-msg{min-height:1.2em;margin:4px 0 10px;font-size:12.5px;color:var(--text-dim)}" +
    "#osh-dlg .osh-msg.err{color:#e5534b}" +
    "#osh-dlg .osh-acts{display:grid;grid-template-columns:1fr 1fr;gap:8px}" +
    "#osh-dlg .osh-acts button,#osh-dlg .osh-foot button{padding:10px 12px;border:1px solid var(--border);border-radius:10px;" +
    "background:transparent;color:var(--text);font:inherit;font-size:13.5px;cursor:pointer;text-align:center}" +
    "#osh-dlg .osh-acts button.prim{background:var(--accent);border-color:var(--accent);color:var(--osh-on-accent,var(--accent-ink,#fff));font-weight:700}" +
    "#osh-dlg .osh-acts button:disabled{opacity:.45;cursor:default}" +
    "#osh-dlg .osh-acts button:not(:disabled):hover,#osh-dlg .osh-foot button:hover{border-color:var(--accent)}" +
    "#osh-dlg .osh-foot{display:flex;justify-content:flex-end;margin-top:12px}" +
    "#osh-dlg .osh-qr{display:flex;flex-direction:column;align-items:center;gap:10px}" +
    "#osh-dlg .osh-qr img{width:min(300px,100%);height:auto;background:#fff;border-radius:8px;image-rendering:pixelated}" +
    "#osh-dlg .osh-days{display:flex;gap:6px;margin:0 0 8px 26px;flex-wrap:wrap}" +
    "#osh-dlg .osh-days button{padding:6px 10px;border:1px solid var(--border);border-radius:999px;background:transparent;" +
    "color:var(--text);font:inherit;font-size:12.5px;cursor:pointer}" +
    "#osh-dlg .osh-days button[aria-pressed=true]{border-color:var(--accent);background:var(--accent-soft,transparent);font-weight:700}" +
    "#osh-dlg .osh-foot{gap:8px;flex-wrap:wrap}" +
    "#osh-dlg .osh-list{list-style:none;margin:0 0 8px;padding:0;display:flex;flex-direction:column;gap:8px}" +
    "#osh-dlg .osh-list li{border:1px solid var(--border);border-radius:10px;padding:10px}" +
    "#osh-dlg .osh-list .osh-t{font-weight:600;font-size:13.5px;overflow-wrap:anywhere}" +
    "#osh-dlg .osh-list .osh-m{font-size:12px;color:var(--text-dim);margin:2px 0 8px}" +
    "#osh-dlg .osh-list .osh-acts{grid-template-columns:1fr 1fr}" +
    "#osh-dlg .osh-imh{margin:12px 0 6px;font-size:12.5px;color:var(--text-dim)}" +
    "#osh-dlg .osh-im{display:flex;flex-wrap:wrap;gap:6px}" +
    "#osh-dlg .osh-im button{padding:7px 11px;border:1px solid var(--border);border-radius:999px;background:transparent;" +
    "color:var(--text);font:inherit;font-size:12.5px;cursor:pointer;min-height:34px}" +
    "#osh-dlg .osh-im button:not(:disabled):hover{border-color:var(--accent)}" +
    "#osh-dlg .osh-im button:disabled{opacity:.45;cursor:default}" +
    "#osh-dlg .osh-fx{margin:0 0 10px;padding:10px;border:1px solid var(--border);border-radius:10px}" +
    "#osh-dlg .osh-fx .osh-lock{margin:0}" +
    "#osh-dlg .osh-fx .osh-days{margin:8px 0 6px}" +
    "#osh-dlg .osh-fx .osh-warn{margin:6px 0 0}" +
    "#osh-dlg .osh-fxs{display:flex;gap:6px;overflow-x:auto;padding:6px 0 2px}" +
    "#osh-dlg .osh-fxs button{position:relative;flex:0 0 auto;width:64px;height:64px;padding:0;border:1px solid var(--border);" +
    "border-radius:8px;overflow:hidden;background:transparent;cursor:pointer}" +
    "#osh-dlg .osh-fxs button:hover,#osh-dlg .osh-fxs button:focus-visible{border-color:var(--accent)}" +
    "#osh-dlg .osh-fxs img{width:100%;height:100%;object-fit:cover;display:block}" +
    "#osh-dlg .osh-fxs span{position:absolute;right:3px;bottom:3px;min-width:18px;padding:1px 5px;border-radius:999px;" +
    "background:rgba(0,0,0,.7);color:#fff;font-size:11px;font-weight:700;line-height:16px;text-align:center}" +
    "#osh-dlg .fk-ed{margin:0 0 8px}" +
    "#osh-dlg .fk-cv{display:block;max-width:100%;max-height:calc(100dvh - 240px);width:auto;height:auto;margin:0 auto;border-radius:8px;cursor:crosshair}" +
    "@media (max-width:420px){#osh-dlg .osh-acts{grid-template-columns:1fr}}";
  function ensureCss() {
    if (document.getElementById("osh-css")) return;
    var st = document.createElement("style");
    st.id = "osh-css";
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  // Text on the accent colour: dark on a light accent (the gold of the
  // orOS skin), white on a dark one.
  function onAccent() {
    var v = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(), r, g, b, m;
    if ((m = /^#([0-9a-f]{6})$/i.exec(v))) { r = parseInt(m[1].slice(0, 2), 16); g = parseInt(m[1].slice(2, 4), 16); b = parseInt(m[1].slice(4), 16); }
    else if ((m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(v))) { r = +m[1]; g = +m[2]; b = +m[3]; }
    else return "#fff";
    var lin = function (c) { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) > 0.3 ? "#14120d" : "#fff";
  }
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt !== undefined) e.textContent = txt;
    return e;
  }
  function btn(label, cls, fn) {
    var b = el("button", cls || "", label);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }

  // ---------- Helpers ----------
  function baseUrl() {
    var p = location.pathname.replace(/[^\/]*$/, "");
    return location.origin + p + "share/";
  }
  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacy(text); });
    }
    return Promise.resolve(legacy(text));
  }
  function legacy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed"; ta.style.opacity = "0";
    (document.querySelector("dialog[open]") || document.body).appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) {}
    ta.remove();
    return ok;
  }
  function mailReady() {
    try {
      var d = JSON.parse(localStorage.getItem("oros-mail-data") || "null");
      return !!(d && Array.isArray(d.accounts) && d.accounts.length);
    } catch (e) { return false; }
  }
  // Chats and social media without the system's share sheet (desktop
  // Linux has none): plain web addresses of each service's own "share"
  // page, opened in a new tab. No SDK, no tracker; nothing is sent
  // until the person posts it there. pub: a public post (one more line
  // of warning). Mastodon asks for the person's server each time,
  // filled in with the last one (kept on this device only).
  var MASTO_KEY = "oros-share-masto";
  var PV_BASE = ((R && R.RELAY) || "https://oros-mail-relay.koulaxizis.workers.dev") + "/p/", PV_MAX = 4000;
  var HOST_RE = /^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
  var IM = [
    { id: "wa", n: "WhatsApp", url: function (x, l) { return "https://wa.me/?text=" + encodeURIComponent(x + "\n" + l); } },
    { id: "tg", n: "Telegram", url: function (x, l) { return "https://t.me/share/url?url=" + encodeURIComponent(l) + "&text=" + encodeURIComponent(x); } },
    { id: "vb", n: "Viber", url: function (x, l) { return "viber://forward?text=" + encodeURIComponent(x + "\n" + l); } },
    { id: "sms", n: "", mobile: true, url: function (x, l) { return "sms:?&body=" + encodeURIComponent(x + "\n" + l); } },
    { id: "fb", n: "Facebook", pub: true, url: function (x, l) { return "https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(l); } },
    { id: "x", n: "X", pub: true, url: function (x, l) { return "https://x.com/intent/post?text=" + encodeURIComponent(x) + "&url=" + encodeURIComponent(l); } },
    { id: "bs", n: "Bluesky", pub: true, url: function (x, l) { return "https://bsky.app/intent/compose?text=" + encodeURIComponent(x + "\n" + l); } },
    { id: "ma", n: "Mastodon", pub: true, url: function (x, l, host) { return "https://" + host + "/share?text=" + encodeURIComponent(x + "\n" + l); } }
  ];
  function isMobile() { return !/Windows NT|Macintosh|X11|CrOS/.test(navigator.userAgent); }
  function mastoHost() {
    try { var h = localStorage.getItem(MASTO_KEY) || ""; return HOST_RE.test(h) ? h : ""; } catch (e) { return ""; }
  }
  function openOut(u) {
    if (/^https:\/\//i.test(u)) {
      var w = window.open(u, "_blank", "noopener,noreferrer");
      if (w) { try { w.opener = null; } catch (e) {} }
      return;
    }
    // viber: / sms: hand over to the app; no page is replaced.
    var a = document.createElement("a");
    a.href = u;
    a.rel = "noopener noreferrer";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  var qrLoad = null;
  function qrLib() {
    if (window.orosQR) return Promise.resolve(window.orosQR);
    if (!qrLoad) {
      qrLoad = new Promise(function (resolve, reject) {
        var s = document.createElement("script");
        s.src = "qr/qr-encode.js" + (window.__orosShareV ? "?v=" + window.__orosShareV : "");
        s.onload = function () { window.orosQR ? resolve(window.orosQR) : reject(new Error("qr")); };
        s.onerror = function () { qrLoad = null; reject(new Error("qr")); };
        document.head.appendChild(s);
      });
    }
    return qrLoad;
  }

  // ---------- The dialog frame ----------
  function frame() {
    ensureCss();
    var stale = document.getElementById("osh-dlg");
    if (stale) { try { stale.close(); } catch (e) {} stale.remove(); }
    var dlg = el("dialog");
    dlg.id = "osh-dlg";
    dlg.style.setProperty("--osh-on-accent", onAccent());
    dlg.setAttribute("aria-labelledby", "osh-h");
    var h = el("h3", "", T("title"));
    h.id = "osh-h";
    dlg.appendChild(h);
    var body = el("div");
    dlg.appendChild(body);
    var foot = el("div", "osh-foot");
    dlg.appendChild(foot);
    return { dlg: dlg, h: h, body: body, foot: foot,
             show: function () {
               document.body.appendChild(dlg);
               dlg.addEventListener("close", function () { dlg.remove(); });
               dlg.showModal();
             } };
  }
  function fmtDay(ms) {
    return new Date(ms).toLocaleString(K.locale ? K.locale(lang()) : (lang() === "el" ? "el-GR" : "en-GB"),
      { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }
  function errText(e) {
    var m = e && e.message;
    return ["full", "rate", "nostore", "net"].indexOf(m) >= 0 ? T(m) : T("failed");
  }

  // ---------- "My shared links" ----------
  // back: when given, a Back button returns to the send window.
  function linksView(f, back) {
    f.h.textContent = T("mine");
    f.body.textContent = "";
    f.foot.textContent = "";
    var msg = el("div", "osh-msg");
    msg.setAttribute("role", "status");
    var items = OUT ? OUT.list() : [];
    if (!items.length) f.body.appendChild(el("p", "osh-warn", T("none")));
    var ul = el("ul", "osh-list");
    var S = K.strings(lang());
    items.forEach(function (it) {
      var li = el("li");
      li.appendChild(el("div", "osh-t", it.t || S.untitled));
      li.appendChild(el("div", "osh-m", [S[it.k] || it.k, T("outUntil", { d: fmtDay(it.x) })].concat(it.p ? [T("locked")] : []).join(" · ")));
      var acts = el("div", "osh-acts");
      acts.appendChild(btn(T("copy"), "", function () {
        copy(baseUrl() + "#" + it.c).then(function (ok) { toast(ok ? T("copied") : T("copyFail")); });
      }));
      var armed = false;
      var rb = btn(T("revoke"), "", function () {
        if (!armed) { armed = true; rb.textContent = T("sure"); return; }
        rb.disabled = true;
        R.revoke(it.id, it.d).then(function () {
          OUT.markRevoked(it.id);
          toast(T("revoked"));
          linksView(f, back);
        }, function () {
          rb.disabled = false;
          msg.className = "osh-msg err";
          msg.textContent = T("revokeFail");
        });
      });
      acts.appendChild(rb);
      li.appendChild(acts);
      ul.appendChild(li);
    });
    if (items.length) f.body.appendChild(ul);
    f.body.appendChild(msg);
    if (back) f.foot.appendChild(btn(T("back"), "", back));
    f.foot.appendChild(btn(T("close"), "", function () { f.dlg.close(); }));
  }
  function links() {
    if (!K || !R) return;
    var f = frame();
    linksView(f, null);
    f.show();
  }

  // ---------- The send dialog ----------
  function open(opts) {
    if (!K) return;
    opts = opts || {};
    if (opts.kind === "album") { openAlbum(opts); return; }
    var env = K.pack(opts.kind, opts.data);
    if (!env) { toast(T("failed")); return; }
    send(opts, env, null, null);
  }
  // An album: the photos are prepared first (share/album.js), then the
  // usual window opens with "With an expiry" on for good. "Blur faces"
  // (FACE-BLUR, facekit.js) works on the copies being prepared: the
  // person's photos never change.
  function openAlbum(opts) {
    var A = window.OrosShareAlbum;
    if (!A || !R || !OUT) { toast(T("nostore")); return; }
    var f = frame();
    var msg = el("p", "osh-warn", T("preparing", { n: 0, all: (opts.photos || []).length }));
    msg.setAttribute("role", "status");
    f.body.appendChild(msg);
    var stop = false;
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    f.foot.appendChild(btn(T("close"), "", function () { f.dlg.close(); }));
    f.dlg.addEventListener("close", function () { stop = true; if (ctl) ctl.abort(); if (fx) fx.drop(); });
    f.show();
    var fx = faceCtl(opts, A, f, ctl);
    fx.prepare(function (n, all, what) { msg.textContent = what || T("preparing", { n: n, all: all }); }).then(function (r) {
      if (stop) return;
      var b = albumEnv(r);
      if (!b.env) { msg.textContent = T("noPhotos"); return; }
      send(opts, b.env, b.bin, b.note, f, fx);
    }, function () { if (!stop) msg.textContent = T("failed"); });
  }
  // A prepared album → { env, bin, note } for send().
  function albumEnv(r) {
    var env = r.data.p.length ? K.pack("album", r.data) : null;
    var notes = [T("albumWarn")];
    if (r.skipped) notes.push(T("skipped", { n: r.skipped }));
    if (r.cut && env) notes.push(T("cut", { n: env.d.p.length }));
    return { env: env, bin: r.bin, note: notes.join(" ") };
  }

  // ---------- Blur faces (FACE-BLUR) ----------
  // The choice (on / off, the style) is this device's: localStorage
  // "oros-share-faces", off until the person turns it on. The face
  // boxes live only in this window.
  var FACES_KEY = "oros-share-faces", FX_STYLES = ["blur", "pixelate", "fill"];
  function facePref() {
    try {
      var o = JSON.parse(localStorage.getItem(FACES_KEY) || "null");
      if (o && typeof o === "object") return { on: !!o.on, st: FX_STYLES.indexOf(o.st) >= 0 ? o.st : "blur" };
    } catch (e) {}
    return { on: false, st: "blur" };
  }
  function setFacePref(p) {
    try { localStorage.setItem(FACES_KEY, JSON.stringify({ on: p.on ? 1 : 0, st: p.st })); } catch (e) {}
  }
  var fkLoad = null;
  function facekit() {
    if (window.OrosFaces) return Promise.resolve(window.OrosFaces);
    if (!fkLoad) {
      fkLoad = new Promise(function (ok, fail) {
        var s = document.createElement("script");
        s.src = "facekit.js?v=" + encodeURIComponent(window.__orosShareV || "");
        s.onload = function () { if (window.OrosFaces) ok(window.OrosFaces); else fail(new Error("facekit")); };
        s.onerror = function () { fail(new Error("facekit")); };
        document.head.appendChild(s);
      });
      fkLoad.catch(function () { fkLoad = null; });
    }
    return fkLoad;
  }
  function whyOf(e) {
    var m = String(e && e.message || e || "");
    if (m === "checksum" || m === "hash") return T("fxBad");
    if (/http|fetch|network|Failed/i.test(m)) return T("fxNet");
    return m.slice(0, 80);
  }
  // The faces part of an album's window. prepare() makes the album
  // (with faces blurred when on); block(update) is the part shown in the
  // send window; update(env, bin, note) hands send() a new album.
  function faceCtl(opts, A, f, ctl) {
    var pref = facePref(), fx = { on: pref.on, st: pref.st, busy: false, err: "", r: null, urls: [] };
    var photos = opts.photos || [], title = opts.data && opts.data.t, fs = window.orosFS;
    function read(p) { return fs && typeof fs.read === "function" ? fs.read(p) : Promise.resolve(null); }
    function signal() { return ctl ? ctl.signal : undefined; }
    // FK: the face finder; boxes given → no detection, only blurring
    function hookOf(FK, onProgress, all) {
      if (!FK) return null;
      var n = 0;
      return function (c) {
        n++;
        return FK.detect(c, {
          signal: signal(),
          onProgress: function (p) { onProgress(0, all, T("fxLoad", { p: Math.round(p * 100) })); },
          onRun: function () { onProgress(n - 1, all, T("fxRun", { n: n, all: all })); }
        }).then(function (boxes) { FK.blurCanvas(c, boxes, fx.st); return boxes; });
      };
    }
    fx.prepare = function (onProgress) {
      fx.busy = true;
      var all = Math.min(photos.length, A.MAX);
      return (fx.on ? facekit() : Promise.resolve(null)).then(function (FK) {
        return A.prepare(photos, { title: title, read: read, signal: signal(), onProgress: onProgress, faces: hookOf(FK, onProgress, all) });
      }).then(function (r) { fx.busy = false; fx.r = r; return r; }, function (e) {
        if (ctl && ctl.signal.aborted) { fx.busy = false; throw e; }
        if (!fx.on) { fx.busy = false; throw e; }
        // the face step failed: say so, and prepare them unblurred with the
        // switch off (the person sees it before anything is sent)
        fx.on = false;
        fx.err = T("fxFail", { why: whyOf(e) });
        return fx.prepare(onProgress);
      });
    };
    // One photo again, with the boxes it has (style change, review).
    function redo(e) {
      return A.sourceOf(e.it, read).then(function (blob) {
        if (!blob) throw new Error("read");
        return facekit().then(function (FK) {
          return A.redraw(blob, function (c) { FK.blurCanvas(c, e.f || [], fx.st); return e.f || []; });
        });
      }).then(function (r) {
        if (!r) throw new Error("read");
        e.bytes = r.bytes; e.w = r.w; e.h = r.h;
      });
    }
    function repack() {
      var p = A.pack(fx.r.list, title);
      fx.r.data = p.data; fx.r.bin = p.bin;
      fx.r.cut = fx.r.cut || p.data.p.length < fx.r.list.length;
      fx.r.list = fx.r.list.slice(0, p.data.p.length);
      return fx.r;
    }
    fx.drop = function () { fx.urls.forEach(function (u) { try { URL.revokeObjectURL(u); } catch (e) {} }); fx.urls = []; };
    fx.block = function (update, back) {
      var box = el("div", "osh-fx");
      var lab = el("label", "osh-lock"), cb = el("input");
      cb.type = "checkbox";
      cb.checked = fx.on;
      cb.disabled = fx.busy;
      lab.appendChild(cb);
      lab.appendChild(el("span", "", T("fx")));
      box.appendChild(lab);
      var stat = el("p", "osh-warn");
      stat.setAttribute("role", "status");
      function done(r) { update(albumEnv(r)); }
      function busyRun(job) {
        fx.busy = true;
        cb.disabled = true;
        [].forEach.call(box.querySelectorAll("button"), function (b) { b.disabled = true; });
        return job.then(done, function (e) {
          if (ctl && ctl.signal.aborted) return;
          fx.busy = false;
          fx.on = false;
          fx.err = T("fxFail", { why: whyOf(e) });
          fx.prepare(function (n, all, what) { stat.textContent = what || T("preparing", { n: n, all: all }); }).then(done, function () {});
        });
      }
      cb.addEventListener("change", function () {
        fx.on = cb.checked;
        fx.err = "";
        setFacePref({ on: fx.on, st: fx.st });
        busyRun(fx.prepare(function (n, all, what) { stat.textContent = what || T("preparing", { n: n, all: all }); }));
      });
      if (!fx.on) {
        box.appendChild(el("p", "osh-warn", T("fxNote")));
        var need = el("p", "osh-warn");
        box.appendChild(need);
        facekit().then(function (FK) { return FK.needMB(); }).then(function (mb) {
          if (mb >= 1) need.textContent = T("fxNeed", { mb: Math.round(mb) });
          else if (mb > 0) need.textContent = T("fxNeedRt");
          else need.remove();
        }, function () { need.remove(); });
      } else {
        var row = el("div", "osh-days");
        FX_STYLES.forEach(function (id) {
          var b = btn(T("fx." + id), "", function () {
            if (fx.busy || fx.st === id) return;
            fx.st = id;
            setFacePref({ on: fx.on, st: fx.st });
            var i = 0, list = fx.r.list;
            busyRun(list.reduce(function (p, e) {
              return p.then(function () { stat.textContent = T("preparing", { n: i++, all: list.length }); return redo(e); });
            }, Promise.resolve()).then(repack));
          });
          b.setAttribute("aria-pressed", id === fx.st ? "true" : "false");
          row.appendChild(b);
        });
        box.appendChild(row);
        var list = fx.r ? fx.r.list : [], faces = 0, withF = 0;
        list.forEach(function (e) { var n = (e.f || []).filter(function (b) { return !b.off; }).length; faces += n; if (n) withF++; });
        stat.textContent = faces ? T("fxFound", { f: faces, p: withF, all: list.length }) : T("fxNone");
        var strip = el("div", "osh-fxs");
        fx.drop();
        list.forEach(function (e, i) {
          var n = (e.f || []).filter(function (b) { return !b.off; }).length;
          var b = btn("", "", function () { if (fx.busy) { stat.textContent = T("fxWait"); return; } review(e, i, update, back); });
          b.setAttribute("aria-label", T("fxPhoto", { n: i + 1, f: n }));
          var u = URL.createObjectURL(new Blob([e.bytes], { type: "image/jpeg" }));
          fx.urls.push(u);
          var im = el("img");
          im.alt = "";
          im.loading = "lazy";
          im.src = u;
          b.appendChild(im);
          b.appendChild(el("span", "", String(n)));
          strip.appendChild(b);
        });
        box.appendChild(strip);
      }
      if (fx.err) { stat.className = "osh-msg err"; stat.textContent = fx.err; }
      box.appendChild(stat);
      return box;
    };
    // One photo, its faces outlined (facekit editor), in the same window.
    function review(e, i, update, back) {
      A.sourceOf(e.it, read).then(function (blob) { return blob ? A.drawn(blob) : null; }).then(function (cv) {
        if (!cv) { toast(T("failed")); return; }
        return facekit().then(function (FK) {
          f.h.textContent = T("fxCheck");
          f.body.textContent = "";
          f.foot.textContent = "";
          f.body.appendChild(el("p", "osh-warn", T("fxHint")));
          var ed = FK.editor(cv, e.f || [], { label: T("fxPhoto", { n: i + 1, f: (e.f || []).length }) });
          f.body.appendChild(ed.el);
          f.foot.appendChild(btn(T("fxCancel"), "", function () { cv.width = cv.height = 0; back(); }));
          var ok = btn(T("fxDone"), "", function () {
            ok.disabled = true;
            e.f = ed.boxes();
            cv.width = cv.height = 0;
            redo(e).then(function () { update(albumEnv(repack())); }, function () { toast(T("failed")); back(); });
          });
          f.foot.appendChild(ok);
        });
      }).then(null, function () { toast(T("failed")); });
    }
    return fx;
  }
  // bin: an album's photo bytes (share/relay.js flag 2); note: a line
  // shown under the warning; f: the frame already open.
  // fx: an album's faces part (faceCtl), or none.
  function send(opts, env, bin, note, f0, fx) {
    var f = f0 || frame(), dlg = f.dlg, body = f.body;

    var cache = {};                       // JSON [days (0 = plain link), password] → code
    var busy = false;
    var lockOn = false;
    var expOn = !!bin, forced = !!bin, days = 7;
    var canExp = !!(R && OUT);

    function main() {
      f.h.textContent = T("title");
      f.foot.textContent = "";
      if (canExp) f.foot.appendChild(btn(T("mine"), "", function () { linksView(f, main); }));
      f.foot.appendChild(btn(T("close"), "", function () { dlg.close(); }));
      body.textContent = "";
      body.appendChild(el("p", "osh-sum", K.summary(env, lang())));
      if (fx) body.appendChild(fx.block(function (a) { env = a.env || env; bin = a.bin; note = a.note; cache = {}; main(); }, main));
      var warn = el("p", "osh-warn");
      body.appendChild(warn);
      if (note) body.appendChild(el("p", "osh-warn", note));
      function warnText() { warn.textContent = expOn ? T("warnExp") : (lockOn ? T("warnLock") : T("warn")); }
      warnText();

      var expLab = el("label", "osh-lock"), ecb = el("input"), dayRow = el("div", "osh-days");
      if (canExp) {
        ecb.type = "checkbox";
        ecb.checked = expOn;
        ecb.disabled = forced;
        expLab.appendChild(ecb);
        expLab.appendChild(el("span", "", T("exp")));
        body.appendChild(expLab);
        R.DAYS.forEach(function (n) {
          var b = btn(T("exp." + n), "", function () {
            days = n;
            [].forEach.call(dayRow.children, function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
          });
          b.setAttribute("aria-pressed", n === days ? "true" : "false");
          dayRow.appendChild(b);
        });
        dayRow.hidden = !expOn;
        body.appendChild(dayRow);
      }

      // A song's link with a preview (BR-SHARE-PREVIEW, relay GET /p/):
      // only an unlocked plain link, the person's choice (on by default).
      var pvLab = el("label", "osh-lock"), pcb = el("input"), pvMsg = el("p", "osh-warn", T("pvNote"));
      if (canPv) {
        pcb.type = "checkbox";
        pcb.checked = pvOn;
        pvLab.appendChild(pcb);
        pvLab.appendChild(el("span", "", T("pv")));
        body.appendChild(pvLab);
        body.appendChild(pvMsg);
        pcb.addEventListener("change", function () { pvOn = pcb.checked; pvShow(); });
      }
      // ...and its short form (BR-SHARE-SHORT, relay/short.js): the relay
      // keeps the song's public details; the person's choice (on by default).
      var shLab = el("label", "osh-lock osh-sub"), scb = el("input"), shMsg = el("p", "osh-warn osh-sub", T("shNote"));
      if (canPv && canShort) {
        scb.type = "checkbox";
        scb.checked = shOn;
        shLab.appendChild(scb);
        shLab.appendChild(el("span", "", T("sh")));
        body.appendChild(shLab);
        body.appendChild(shMsg);
        scb.addEventListener("change", function () { shOn = scb.checked; pvShow(); });
      }
      function pvShow() {
        if (!canPv) return;
        var off = lockOn || expOn;
        pcb.disabled = off;
        // "nothing is stored" is true only for the long link
        pvMsg.hidden = off || !pvOn || (canShort && shOn);
        if (!canShort) return;
        shLab.hidden = off || !pvOn;
        scb.disabled = off || !pvOn;
        shMsg.hidden = off || !pvOn || !shOn;
      }
      var lockLab = el("label", "osh-lock");
      var cb = el("input");
      cb.type = "checkbox";
      cb.checked = lockOn;
      lockLab.appendChild(cb);
      lockLab.appendChild(el("span", "", T("lock")));
      body.appendChild(lockLab);
      var passRow = el("div", "osh-pass");
      var pw = el("input");
      pw.type = "password";
      pw.autocomplete = "new-password";
      pw.placeholder = T("pass");
      pw.setAttribute("aria-label", T("pass"));
      pw.value = curPass;
      var eye = btn("", "osh-eye", function () {
        var showing = pw.type === "text";
        pw.type = showing ? "password" : "text";
        eye.setAttribute("aria-label", showing ? T("show") : T("hide"));
      });
      eye.innerHTML = EYE;
      eye.setAttribute("aria-label", T("show"));
      passRow.appendChild(pw);
      passRow.appendChild(eye);
      passRow.hidden = !lockOn;
      body.appendChild(passRow);

      var msg = el("div", "osh-msg");
      msg.setAttribute("role", "status");
      body.appendChild(msg);

      var acts = el("div", "osh-acts");
      var bShare = navigator.share ? btn(T("share"), "prim", function () { act("share"); }) : null;
      var bCopy = btn(T("copy"), bShare ? "" : "prim", function () { act("copy"); });
      var bQr = btn(T("qr"), "", function () { act("qr"); });
      var bMail = hasMail ? btn(T("mail"), "", function () { act("mail"); }) : null;
      var bFile = btn(T("file"), "", function () { act("file"); });
      var bText = typeof opts.text === "string" && opts.text ? btn(T("asText"), "", sendText) : null;
      [bShare, bCopy, bQr, bMail, bFile, bText].forEach(function (b) { if (b) acts.appendChild(b); });
      body.appendChild(acts);
      body.appendChild(el("p", "osh-imh", T("imHead")));
      var imRow = el("div", "osh-im"), imBtns = [];
      IM.forEach(function (s) {
        if (s.mobile && !isMobile()) return;
        var b = btn(s.n || T(s.id), "", function () { if (s.id === "ma") askMasto(s); else act("im:" + s.id); });
        imBtns.push(b);
        imRow.appendChild(b);
      });
      body.appendChild(imRow);
      var linkBtns = [bShare, bCopy, bQr, bMail].filter(Boolean).concat(imBtns);

      ecb.addEventListener("change", function () {
        expOn = ecb.checked;
        dayRow.hidden = !expOn;
        warnText();
        pvShow();
        check();
      });
      cb.addEventListener("change", function () {
        lockOn = cb.checked;
        passRow.hidden = !lockOn;
        warnText();
        pvShow();
        check();
        if (lockOn) pw.focus();
      });
      pw.addEventListener("input", function () { curPass = pw.value; check(); });

      // Link-only buttons are off while a plain link is too long or the
      // password too short; "Save as file" needs only a valid password.
      // A plain link too long for a URL turns "With an expiry" on for good.
      function check() {
        msg.className = "osh-msg";
        msg.textContent = forced && !bin ? T("forced") : "";
        var short = lockOn && curPass.length < MIN_PASS;
        if (short) { msg.textContent = T("passShort", { n: MIN_PASS }); }
        linkBtns.forEach(function (b) { b.disabled = short; });
        bFile.disabled = short;
        if (short || expOn) return;
        var key = ck(0, lockOn ? curPass : "");
        if (cache[key]) sizeCheck(cache[key]);
        else if (!lockOn) codeFor(0, "").then(sizeCheck, tooBig);
      }
      // An item over the receiving page's MAX_JSON has no plain link at all.
      function tooBig(e) {
        if (e && e.message === "big") { sizeCheck(null); return true; }
        return false;
      }
      function sizeCheck(code) {
        if ((code && code.length <= K.MAX_LINK) || expOn) return;
        if (canExp) {
          forced = expOn = true;
          ecb.checked = true;
          ecb.disabled = true;
          dayRow.hidden = false;
          warnText();
          msg.className = "osh-msg";
          msg.textContent = T("forced");
          return;
        }
        linkBtns.forEach(function (b) { b.disabled = true; });
        msg.className = "osh-msg err";
        msg.textContent = T("long", { n: code ? code.length : "> " + K.MAX_LINK });
      }
      function act(what) {
        if (busy) return;
        if (fx && fx.busy) { msg.className = "osh-msg"; msg.textContent = T("fxWait"); return; }
        if (lockOn && curPass.length < MIN_PASS) { check(); pw.focus(); return; }
        var d = expOn ? days : 0, pass = lockOn ? curPass : "";
        busy = true;
        if (!cache[ck(d, pass)]) { msg.className = "osh-msg"; msg.textContent = T("making"); }
        codeFor(d, pass).then(function (code) {
          busy = false;
          msg.textContent = forced && !bin ? T("forced") : "";
          if (what !== "file" && !expOn && code.length > K.MAX_LINK) { sizeCheck(code); return; }
          var pv = pvOn && canPv && !lockOn && !expOn && /^1\./.test(code) && code.length <= PV_MAX;
          var link = pv ? PV_BASE + code : baseUrl() + "#" + code;
          if (pv && canShort && shOn) {
            if (shortFor[code]) link = PV_BASE + shortFor[code];
            else {
              busy = true;
              msg.className = "osh-msg";
              msg.textContent = T("making");
              R.short(code).then(function (id) {
                shortFor[code] = id;
                busy = false;
                msg.textContent = "";
                useLink(what, PV_BASE + id);
              }, function () {
                busy = false;
                msg.className = "osh-msg";
                msg.textContent = T("shFail");
                useLink(what, link);
              });
              return;
            }
          }
          useLink(what, link);
        }, function (e) {
          busy = false;
          if (!d && tooBig(e)) return;
          msg.className = "osh-msg err";
          msg.textContent = errText(e);
        });
      }
      // what: the button pressed; link: the address it sends.
      function useLink(what, link) {
        if (what === "share") {
          navigator.share({ title: K.title(env, lang()), text: K.shareLine(env, lang()), url: link }).catch(function () {});
        } else if (what.indexOf("im:") === 0) {
          imSend(what.slice(3), link);
        } else if (what === "copy") {
          copy(link).then(function (ok) { toast(ok ? T("copied") : T("copyFail")); });
        } else if (what === "qr") {
          showQr(link);
        } else if (what === "mail") {
          dlg.close();
          var bodyText = K.summary(env, lang()) + "\n\n" + link + (lockOn ? "\n\n" + T("mailPass") : "") + "\n";
          window.__orosOpenAt("mail", { compose: { subject: K.title(env, lang()).slice(0, 300), body: bodyText } });
        } else if (what === "file") {
          saveFile(link);
        }
      }
      doAct = act;
      pvShow();
      check();
    }
    var doAct = null;
    var canPv = (env.k === "track" || env.k === "tracks") && !bin, pvOn = true;
    var canShort = !!(R && typeof R.short === "function"), shOn = true, shortFor = {};   // "1." code → "s.<id>"
    var curPass = "";
    var hasMail = typeof window.__orosOpenAt === "function" && mailReady();

    // days 0 = a plain link; 1 / 7 / 30 = a link with an expiry, made
    // once per (days, password) choice and kept in My shared links.
    function ck(d, pass) { return JSON.stringify([d, pass]); }
    function codeFor(d, pass) {
      var key = ck(d, pass);
      if (cache[key]) return Promise.resolve(cache[key]);
      if (!d) return K.encode(env, pass || undefined).then(function (code) { cache[key] = code; return code; });
      return R.create(env, { days: d, password: pass || undefined, bin: bin || undefined }).then(function (r) {
        OUT.add({ id: r.id, c: r.code, d: r.del, k: env.k, t: K.title(env, lang()), x: r.exp, a: Date.now(), p: pass ? 1 : 0 });
        cache[key] = r.code;
        return r.code;
      });
    }
    function imText() { return K.shareLine(env, lang()) + (lockOn ? "\n" + T("mailPass") : ""); }
    function imSend(id, link) {
      var s = IM.filter(function (x) { return x.id === id; })[0];
      if (!s) return;
      if (s.pub) toast(T("imPost", { n: s.n }));
      openOut(s.url(imText(), link, mastoHost()));
    }
    // Mastodon: the person's own server, asked once.
    function askMasto(s) {
      body.textContent = "";
      var box = el("div");
      box.appendChild(el("p", "osh-sum", T("mastoQ")));
      var row = el("div", "osh-pass"), inp = el("input");
      inp.type = "text";
      inp.placeholder = T("mastoPh");
      inp.setAttribute("aria-label", T("mastoQ"));
      inp.autocomplete = "off";
      inp.spellcheck = false;
      inp.value = mastoHost();
      row.appendChild(inp);
      box.appendChild(row);
      var m = el("div", "osh-msg");
      m.setAttribute("role", "status");
      box.appendChild(m);
      var acts = el("div", "osh-acts");
      acts.appendChild(btn(T("back"), "", main));
      acts.appendChild(btn(T("mastoGo"), "prim", function () {
        var h = inp.value.trim().replace(/^https?:\/\//i, "").replace(/^@?[^@\s]*@/, "").replace(/\/.*$/, "").toLowerCase();
        if (!HOST_RE.test(h)) { m.className = "osh-msg err"; m.textContent = T("mastoBad"); inp.focus(); return; }
        try { localStorage.setItem(MASTO_KEY, h); } catch (e) {}
        main();
        doAct("im:" + s.id);
      }));
      box.appendChild(acts);
      body.appendChild(box);
      inp.focus();
    }
    function showQr(link) {
      qrLib().then(function (Q) {
        var qr;
        try { qr = Q.encode(link, { ecl: "L" }); } catch (e) { toast(T("qrLong")); return; }
        body.textContent = "";
        var box = el("div", "osh-qr");
        box.appendChild(el("p", "osh-sum", K.summary(env, lang())));
        var img = el("img");
        img.alt = T("qr");
        img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(Q.svg(qr, { margin: 4, scale: 6 }));
        box.appendChild(img);
        box.appendChild(btn(T("back"), "", main));
        body.appendChild(box);
      }, function () { toast(T("failed")); });
    }
    function saveFile(link) {
      var fl = K.file(env, lang());
      var name = fl.name.replace(/\.[a-z]+$/, "") + " (orOS).txt";
      var txt = K.summary(env, lang()) + "\n\n" + T("fileHead") + "\n" + link + "\n";
      var host = window.orosDialog;
      if (host && typeof host.saveFile === "function") {
        host.saveFile({ text: txt, filename: name, mime: "text/plain;charset=utf-8",
          types: [{ description: "Text", accept: { "text/plain": [".txt"] } }] })
          .then(function (r) { if (r && r.ok) toast(T("saved")); });
      }
    }
    function sendText() {
      var t = opts.text;
      var mobile = navigator.share && !/Windows NT|Macintosh|X11|CrOS/.test(navigator.userAgent);
      if (mobile) {
        navigator.share({ title: K.title(env, lang()), text: t }).catch(function () {});
        return;
      }
      copy(t).then(function (ok) { toast(ok ? T("textCopied") : T("copyFail")); });
    }

    main();
    if (!f0) f.show();
  }

  // ---------- "Add to my orOS" ----------
  // sh = { hasApp(id) } from the shell. The item was decoded (and
  // unlocked) by the receiving page; it is normalized again here.
  function deliver(sh) {
    var raw = null;
    try {
      raw = sessionStorage.getItem(IN_KEY);
      sessionStorage.removeItem(IN_KEY);
    } catch (e) {}
    if (!raw || !K) return;
    var env = null;
    try {
      var o = JSON.parse(raw);
      if (o && typeof o.at === "number" && Date.now() - o.at < 30 * 60000) env = K.pack(o.k, o.d);
    } catch (e) { env = null; }
    if (!env) { toast(T("inBad")); return; }
    var go = K.target(env, lang());
    if (!go) { toast(T("inBad")); return; }        // "slots": a time is picked on the page first
    if (!sh || !sh.hasApp(go.app)) {
      var name = typeof window.t === "function" ? window.t("app." + go.app) : go.app;
      toast(T("noApp", { app: name && name !== "app." + go.app ? name : go.app }));
      return;
    }
    window.__orosOpenAt(go.app, go.target);
  }

  window.__orosShareImpl = {
    open: function (opts) { withPack(function () { open(opts); }); },
    links: function () { withPack(links); },
    deliver: function (sh) { withPack(function () { deliver(sh); }); }
  };
})();
