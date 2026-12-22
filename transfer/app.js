// ============================================================
// orOS Transfer — the app (transfer/index.html, inside the shell) and
// the receive page (transfer/receive.html, any browser, no orOS needed).
// Send: tick files and folders on the orOS disk (or add files from the
// device), create a link; the other side opens it, sees the list and
// accepts. The files go straight between the two browsers (engine.js).
// Receive: a code or the link; save to the orOS disk (Transfers, every
// file ≤ 200 MB) or to the device (one file, or a ZIP).
// Nothing is synced by this app itself (no slice): it keeps no data.
// Rules: R8 (shell APIs only from the parent, guarded), R33 (files in
// and out through orosDialog), textContent only.
// ============================================================
(function () {
  "use strict";

  (function () {
    var m = (document.currentScript && document.currentScript.src || "").match(/[?&]v=([^&#]+)/);
    console.log("transfer/app.js v" + (m ? m[1] : "?") + " boot");
  })();

  var APP_ID = "transfer";
  var C = window.OrosTransferCore, E = window.OrosTransferEngine, S = window.OrosTransferStore, X = window.OrosTransferCloud;
  var PAGE = document.body.getAttribute("data-page") === "receive" ? "receive" : "app";
  var SHOW_MAX = 200;                       // files listed in the offer

  // ---------- 1. Language ----------
  var STR = {
    en: {
      "app.name": "Transfer",
      "tab.send": "Send", "tab.recv": "Receive", "tab.hist": "History",
      "tab.near": "Nearby",
      "near.intro": "Phones and computers on the same Wi-Fi that run LocalSend (free, for every system) or orOS. No internet, no account. Needs orOS Bridge 0.19 or later on this computer.",
      "near.get": "Get orOS Bridge (free) for Windows or Linux",
      "near.code": "Code shown in the orOS Bridge window", "near.pairGo": "Connect",
      "near.on": "Visible to devices nearby", "near.alias": "Devices nearby see this computer as «{a}».",
      "near.devices": "Devices nearby", "near.refresh": "Look again", "near.stop": "Stop",
      "near.none": "No device found yet. Open LocalSend on the other device, on the same Wi-Fi, and look again.",
      "near.pin": "PIN the other device asks for",
      "near.recent": "Came to this computer",
      "near.recentHint": "Accepted files go to Files › Transfers; the computer also keeps them in Downloads › orOS Nearby.",
      "near.st.off": "Off. Turn it on to see devices nearby and to be seen by them.",
      "near.st.nobridge": "orOS Bridge is not running on this computer. Start it, or get it below.",
      "near.st.old": "This orOS Bridge is older than 0.19. Update it to send and receive nearby.",
      "near.st.pair": "Type the code that the orOS Bridge window shows, to connect this page.",
      "near.st.busy": "Another program on this computer already uses the LocalSend port. Close LocalSend on this computer and turn this on again.",
      "near.st.ok": "On. Anything sent to this computer asks you first.",
      "near.st.web": "Nearby works in orOS on a computer with orOS Bridge.",
      "near.badCode": "That code did not work. Look at the orOS Bridge window and try again.",
      "near.choose": "Choose files in Send first, then pick a device here.",
      "near.what": "Send {what} to:", "near.send": "Send",
      "near.asking": "Waiting for {dev} to accept…",
      "near.sending": "{p} to {dev}",
      "near.sent": "Sent to {dev}", "near.sentSome": "{n} of {m} sent to {dev}",
      "near.declined": "{dev} said no",
      "near.fail.pin": "{dev} asks for a PIN. Type it in the field above and send again.",
      "near.fail.busy": "{dev} is busy with another transfer. Try again in a moment.",
      "near.fail.fingerprint": "{dev} is not the device it said it was. Nothing was sent.",
      "near.fail.unreachable": "{dev} cannot be reached. Is it still on the same Wi-Fi?",
      "near.fail.other": "Sending to {dev} did not work.",
      "near.from": "from {dev}",
      "near.phone": "Open Files nearby on this phone",
      "near.st.phone": "On this phone the orOS app sends and receives files nearby on a screen of its own, while it is open.",
      "hist.empty": "No transfers yet. Finished ones are listed here, on every device you sync.",
      "hist.sent": "Sent to {dev}", "hist.recv": "Received from {dev}", "hist.someone": "another device",
      "hist.sum": "{n} files · {s}", "hist.one": "1 file · {s}",
      "hist.bad": "{n} did not arrive whole", "hist.stopped": "Stopped before the end", "hist.relay": "through the orOS relay",
      "hist.disk": "on the orOS disk", "hist.device": "on that device",
      "hist.open": "Open", "hist.clear": "Clear history", "hist.sure": "Press again to clear",
      "note.sent": "Transfer: sent {what}", "note.recv": "Transfer: received {what}",
      "send.intro": "Straight from browser to browser, end-to-end encrypted. No size limit from us.",
      "send.add": "Add files", "send.drop": "or drop files here",
      "btn.fromDisk": "From the orOS disk", "btn.fromDevice": "From this device", "btn.done": "Done",
      "meta.title": "Title (optional)", "meta.msg": "Message (optional)",
      "btn.share": "Share…",
      "bg.pick": "Background picture…", "bg.clear": "No picture",
      "bg.fromDisk": "Picture from the orOS disk", "bg.diskHead": "Choose a picture", "bg.use": "Use {n} as the background",
      "bg.hint": "The other person sees it behind the files. It is made smaller on this device and sent without camera details such as the place.",
      "bg.busy": "Making the picture smaller…",
      "bg.bad": "This picture could not be opened. Choose a JPEG, PNG or WebP picture.",
      "share.matchPic": "The other person sees these shapes in the small circle next to the title. If theirs match, you are connected to each other.",
      "share.match": "The other person sees the same shapes in the background. If theirs match, you are connected to each other.",
      "recv.head": "Receive",
      "offer.safe": "Open files only from people you know.",
      "foot.sent": "Sent with", "foot.free": "free, no account, no ads",
      "disk.empty": "This folder is empty.",
      "disk.none": "The orOS disk is not available here.",
      "disk.root": "orOS disk",
      "disk.open": "Open {n}",
      "disk.pick": "Choose {n}",
      "send.chosen": "To send",
            "send.sum": "{n} files · {s}", "send.sum1": "1 file · {s}",
      "send.counting": "Counting…",
      "btn.makeLink": "Create link",
      "btn.makeQr": "No internet? Meet with QR codes",
      "off.step1": "1. On the other device open Transfer › Receive › Scan a code, and point it at this code.",
      "off.step2": "2. Then scan the code it shows back:",
      "off.scanBack": "Scan its code", "off.copy": "Copy as text", "off.use": "Use",
      "off.pastePh": "…or paste its text here",
      "off.scan": "No internet? Scan a code",
      "off.showBack": "Now let the sending device scan this code:",
      "off.making": "Making the code… (a few seconds)",
      "off.waitBack": "Waiting for the other device's code",
      "off.answerSt": "Shown: the sending device scans it, then the list arrives here",
      "off.notThis": "That is not the code of this transfer.",
      "off.noCam": "No camera here, or it was not allowed. Copy the text on one device and paste it on the other instead.",
      "off.done": "All files arrived whole on {dev}.",
      "off.keep": "Both devices on the same Wi-Fi or one's hotspot; no internet needed. Keep this page open until the end.",
      "err.offnodirect": "The two devices could not connect. Are both on the same Wi-Fi (or one on the other's hotspot)? Then start again.",
      "btn.makeCloud": "Send through my Dropbox", "btn.cloudDel": "Delete now",
      "hold.lab": "Keep in Dropbox for", "hold.h": "{n} hours", "hold.d": "{n} days", "hold.forever": "Until I delete it",
      "later.lab": "Email the link at a set day and time", "later.to": "To (email address)", "later.at": "Day and time",
      "later.copy": "Send me a copy too, as confirmation",
      "later.hint": "orOS Mail sends it with your own account, from this device: orOS must be open here at that time (any app), else it goes the next time orOS opens. The hours above count from then.",
      "btn.makeLater": "Upload and schedule the email", "btn.laterMail": "Open the email", "btn.laterOut": "Mail's Outbox",
      "later.badTo": "Write the email address the link goes to.",
      "later.badAt": "Choose a day and time from 5 minutes to 14 days from now.",
      "later.subj": "Files for you",
      "later.body": "Hello,\n\n{msg}I am sending you files with orOS Transfer. Open this link to download them (no account needed):\n\n{link}\n\nThe link works until {until}. Anyone who has it can download the files, so please do not forward it.",
      "later.ready": "Ready. The email waits in Mail: check it and press “Send: {when}”. The files stay until {t}. If you delete them now, the link in the email will not work.",
      "later.bodyKeep": "Hello,\n\n{msg}I am sending you files with orOS Transfer. Open this link to download them (no account needed):\n\n{link}\n\nThe link works until I delete the files. Anyone who has it can download them, so please do not forward it.",
      "later.readyKeep": "Ready. The email waits in Mail: check it and press “Send: {when}”. The files stay until you delete them. If you delete them, the link in the email will not work.",
      "cloud.readyKeep": "Ready. The files stay in your Dropbox, encrypted, until you delete them (History › Links in my Dropbox). You can close this page.",
      "cloud.keepKeep": "Anyone with this link can download the files, as many times as they like, until you delete them. Send it only to the people they are for.",
      "offer.cloudKeep": "Through the sender's Dropbox, end-to-end encrypted. The link works until the sender deletes the files.",
      "btn.toCloud": "Send through my Dropbox instead",
      "nodirect.cloud": "You can send the same files through your Dropbox instead: no size limit, and the link works for as many people as you like.",
      "links.head": "Links in my Dropbox", "links.loading": "Reading your Dropbox…", "links.none": "No files wait in your Dropbox.",
      "links.sum": "{n} links · {s} in your Dropbox", "links.sum1": "1 link · {s} in your Dropbox",
      "links.other": "Sent from another device", "links.partial": "Upload not finished (no link works)", "links.made": "sent {when}", "links.until": "until {t}", "links.keep": "until you delete it",
      "links.copy": "Copy link", "links.del": "Delete", "links.sure": "Press again to delete",
      "links.gone": "Deleted. That link no longer works.", "links.err": "Could not read your Dropbox. Check Settings › Sync, then try again.", "links.refresh": "Refresh",
      "btn.resign": "Sign in to Dropbox again",
      "err.scope": "Keeping files longer than 4 hours needs a new Dropbox permission. Sign in to Dropbox again once (your data stays as it is), then send again. 4 hours works without it.",
      "err.sharecheck": "Dropbox did not let this browser download a test file through a shared link, so only 4 hours works here. Nothing was uploaded.",
      "cloud.check": "Checking that a Dropbox link opens in a browser…",
      "cloud.up": "Encrypting and uploading to your Dropbox…",
      "cloud.ready": "Ready until {t}. You can close this page: the files wait in your Dropbox, encrypted.",
      "cloud.keep": "Anyone with this link can download the files until {t}; after that they are deleted. Send it only to the person they are for.",
      "cloud.deleted": "Deleted from your Dropbox. The link no longer works.",
      "offer.cloud": "Through the sender's Dropbox, end-to-end encrypted. The link works until {t}.",
      "err.expired": "This link has expired or the files were deleted (the sender chose how long they stay). Ask for a new one.",
      "err.cloudcheck": "Dropbox did not let this browser download its test file, so sending through Dropbox does not work here. Nothing was uploaded. Use Create link instead.",
      "err.full": "Not enough free space in your Dropbox: {s} needed.",
      "err.dropbox": "Dropbox did not take the upload. Check the sync connection in Settings › Sync, then try again.",
      "hist.cloud": "through Dropbox",
      "btn.remove": "Remove",
      "share.code": "Code",
      "share.keep": "Keep this page open while people receive. The link works while it is open, for one person at a time, as many people as you like.",
      "share.keepMany": "The link stays open while this page is open, for one person at a time. Received whole so far: {n}.",
      "st.next": "The link is open. Waiting for the next person… ({n} so far)",
      "st.done.many": "Every file arrived whole at {dev} ({n} so far). The link stays open for the next person.",
      "st.busy": "Someone else is receiving these files right now. You are next: this page waits for its turn (up to 10 minutes)…",
      "btn.closeLink": "Close the link", "st.closed": "The link is closed. Nobody else can receive these files from it.",
      "btn.copy": "Copy", "copied": "Link copied",
      "btn.cancel": "Cancel", "btn.sendMore": "Send something else",
      "recv.intro": "Type the code you were given, or open the link you got.",
      "recv.code": "Code",
      "btn.receive": "Receive",
      "recv.badCode": "That is not a code. It has 12 letters and digits, like 7K2M-9QXH-4RTB.",
      "dest.where": "Save to",
      "dest.disk": "The orOS disk (Transfers folder)",
      "dest.device": "This device",
      "dest.deviceZip": "This device, as one ZIP file",
      "dest.tooBig": "Files over {s} go to the device only: the orOS disk syncs every file whole.",
      "dest.noDisk": "Open the link inside orOS to save to its disk.",
      "space.low": "This browser has about {s} free; this transfer needs {t}.",
      "btn.decline": "Decline", "btn.accept": "Accept",
      "btn.openFiles": "Open in Files", "btn.save": "Save", "btn.recvMore": "Receive something else",
      "offer.sum": "{n} files · {s} from {dev}", "offer.sum1": "1 file · {s} from {dev}",
      "offer.more": "… and {n} more",
      "st.connecting": "Connecting…",
      "st.wait.send": "Waiting for the other person to open the link…",
      "st.wait.recv": "The sender is not here yet. Their Transfer page has to be open; this page waits.",
      "st.linking": "Connecting directly to {dev}…",
      "st.offered": "{dev} is looking at the list…",
      "st.offer": "Do you want these files?",
      "st.sending": "Sending…",
      "st.sendingRelay": "Sending through the orOS relay (no direct link, so slower)…",
      "st.receivingRelay": "Receiving through the orOS relay (no direct link, so slower)…",
      "st.reconnecting": "The connection dropped. Reconnecting; the transfer goes on from where it stopped…",
      "offer.relay": "No direct link between the two devices: it comes through the orOS relay, still end-to-end encrypted, more slowly.",
      "st.receiving": "Receiving…",
      "st.done.send": "Done. Every file arrived whole.",
      "st.done.recv": "Done. Every file arrived whole.",
      "st.done.disk": "Saved in {f} on the orOS disk.",
      "st.done.file": "Ready. Press Save to keep it on this device.",
      "st.saved": "Saved.",
      "st.someBad": "{n} files did not arrive whole: {names}",
      "st.someBadZip": "{n} files in the ZIP did not arrive whole: {names}. Ask for them again.",
      "prog": "{a} of {b}",
      "err.noroom": "Could not reach the sender. Check the code, or someone else is already receiving it.",
      "err.left": "The other side closed the page.",
      "err.nodirect": "These two devices could not connect directly (a strict network, a VPN or a firewall), and over 50 MB does not go through the orOS relay. Try both on the same Wi-Fi, another network, or send less at a time.",
      "err.declined": "The transfer was declined.",
      "err.cancelled": "The transfer was cancelled.",
      "err.lost": "The connection was lost and did not come back. Start the transfer again.",
      "err.bad": "Something arrived that was not part of this transfer. It was stopped.",
      "err.version": "The other side runs another version of Transfer. Reload both pages.",
      "err.nocrypto": "This browser cannot encrypt (it needs a secure https page).",
      "err.io": "Could not read or write a file (storage full?). The transfer was stopped.",
      "err.mem": "This browser keeps transfers in memory, up to {s}. Use another browser for this one.",
      "into.oros": "Receive into my orOS instead",
      "full": "This device is out of storage space."
    },
    el: {
      "app.name": "Μεταφορά",
      "tab.send": "Αποστολή", "tab.recv": "Λήψη", "tab.hist": "Ιστορικό",
      "tab.near": "Κοντά",
      "near.intro": "Κινητά και υπολογιστές στο ίδιο Wi-Fi με LocalSend (δωρεάν, για κάθε σύστημα) ή orOS. Χωρίς internet, χωρίς λογαριασμό. Χρειάζεται orOS Bridge 0.19 ή νεότερο σε αυτόν τον υπολογιστή.",
      "near.get": "Κατέβασε το orOS Bridge (δωρεάν) για Windows ή Linux",
      "near.code": "Κωδικός από το παράθυρο του orOS Bridge", "near.pairGo": "Σύνδεση",
      "near.on": "Ορατός σε κοντινές συσκευές", "near.alias": "Οι κοντινές συσκευές βλέπουν αυτόν τον υπολογιστή ως «{a}».",
      "near.devices": "Κοντινές συσκευές", "near.refresh": "Ξανά αναζήτηση", "near.stop": "Διακοπή",
      "near.none": "Δεν βρέθηκε ακόμη συσκευή. Άνοιξε το LocalSend στην άλλη συσκευή, στο ίδιο Wi-Fi, και ψάξε ξανά.",
      "near.pin": "PIN που ζητά η άλλη συσκευή",
      "near.recent": "Ήρθαν σε αυτόν τον υπολογιστή",
      "near.recentHint": "Όσα δέχεσαι πάνε στα Αρχεία › Transfers· ο υπολογιστής τα κρατά και στις Λήψεις › orOS Nearby.",
      "near.st.off": "Ανενεργό. Άνοιξέ το για να βλέπεις τις κοντινές συσκευές και να σε βλέπουν.",
      "near.st.nobridge": "Το orOS Bridge δεν τρέχει σε αυτόν τον υπολογιστή. Άνοιξέ το ή κατέβασέ το παρακάτω.",
      "near.st.old": "Αυτό το orOS Bridge είναι παλαιότερο από το 0.19. Ενημέρωσέ το για αποστολή και λήψη από κοντά.",
      "near.st.pair": "Γράψε τον κωδικό που δείχνει το παράθυρο του orOS Bridge, για να συνδεθεί αυτή η σελίδα.",
      "near.st.busy": "Άλλο πρόγραμμα σε αυτόν τον υπολογιστή χρησιμοποιεί ήδη τη θύρα του LocalSend. Κλείσε το LocalSend εδώ και άνοιξέ το ξανά.",
      "near.st.ok": "Ενεργό. Ό,τι σου στέλνουν σε ρωτά πρώτα.",
      "near.st.web": "Η λειτουργία «Κοντά» δουλεύει στο orOS σε υπολογιστή με orOS Bridge.",
      "near.badCode": "Ο κωδικός δεν δούλεψε. Δες το παράθυρο του orOS Bridge και δοκίμασε ξανά.",
      "near.choose": "Διάλεξε πρώτα αρχεία στην Αποστολή και μετά μια συσκευή εδώ.",
      "near.what": "Αποστολή {what} σε:", "near.send": "Αποστολή",
      "near.asking": "Περιμένω να δεχτεί το {dev}…",
      "near.sending": "{p} προς {dev}",
      "near.sent": "Στάλθηκαν στο {dev}", "near.sentSome": "Στάλθηκαν {n} από {m} στο {dev}",
      "near.declined": "Το {dev} αρνήθηκε",
      "near.fail.pin": "Το {dev} ζητά PIN. Γράψ' το στο πεδίο επάνω και στείλε ξανά.",
      "near.fail.busy": "Το {dev} είναι απασχολημένο με άλλη μεταφορά. Δοκίμασε σε λίγο.",
      "near.fail.fingerprint": "Το {dev} δεν είναι η συσκευή που δήλωσε. Δεν στάλθηκε τίποτα.",
      "near.fail.unreachable": "Το {dev} δεν απαντά. Είναι ακόμη στο ίδιο Wi-Fi;",
      "near.fail.other": "Η αποστολή στο {dev} δεν πέτυχε.",
      "near.from": "από {dev}",
      "near.phone": "Άνοιγμα «Αρχεία από κοντά» σε αυτό το κινητό",
      "near.st.phone": "Σε αυτό το κινητό η εφαρμογή orOS στέλνει και δέχεται αρχεία από κοντά σε δική της οθόνη, όσο είναι ανοιχτή.",
      "hist.empty": "Καμία μεταφορά ακόμα. Όσες τελειώνουν εμφανίζονται εδώ, σε κάθε συσκευή που συγχρονίζεις.",
      "hist.sent": "Στάλθηκε σε {dev}", "hist.recv": "Λήφθηκε από {dev}", "hist.someone": "άλλη συσκευή",
      "hist.sum": "{n} αρχεία · {s}", "hist.one": "1 αρχείο · {s}",
      "hist.bad": "{n} δεν έφτασαν ακέραια", "hist.stopped": "Σταμάτησε πριν το τέλος", "hist.relay": "μέσω του αναμεταδότη orOS",
      "hist.disk": "στον δίσκο του orOS", "hist.device": "σε εκείνη τη συσκευή",
      "hist.open": "Άνοιγμα", "hist.clear": "Καθαρισμός ιστορικού", "hist.sure": "Πάτα ξανά για καθαρισμό",
      "note.sent": "Μεταφορά: στάλθηκε {what}", "note.recv": "Μεταφορά: λήφθηκε {what}",
      "send.intro": "Κατευθείαν από browser σε browser, κρυπτογραφημένα από άκρο σε άκρο. Χωρίς όριο μεγέθους από εμάς.",
      "send.add": "Πρόσθεσε αρχεία", "send.drop": "ή σύρε αρχεία εδώ",
      "btn.fromDisk": "Από τον δίσκο orOS", "btn.fromDevice": "Από τη συσκευή", "btn.done": "Έτοιμο",
      "meta.title": "Τίτλος (προαιρετικό)", "meta.msg": "Μήνυμα (προαιρετικό)",
      "btn.share": "Κοινοποίηση…",
      "bg.pick": "Εικόνα φόντου…", "bg.clear": "Χωρίς εικόνα",
      "bg.fromDisk": "Εικόνα από τον δίσκο orOS", "bg.diskHead": "Διάλεξε εικόνα", "bg.use": "Χρήση του {n} ως φόντο",
      "bg.hint": "Ο άλλος τη βλέπει πίσω από τα αρχεία. Μικραίνει σε αυτή τη συσκευή και φεύγει χωρίς στοιχεία κάμερας, όπως το μέρος.",
      "bg.busy": "Η εικόνα μικραίνει…",
      "bg.bad": "Αυτή η εικόνα δεν άνοιξε. Διάλεξε μια εικόνα JPEG, PNG ή WebP.",
      "share.matchPic": "Ο άλλος βλέπει αυτά τα σχήματα στον μικρό κύκλο δίπλα στον τίτλο. Αν ταιριάζουν, είστε σωστά συνδεδεμένοι.",
      "share.match": "Ο άλλος βλέπει τα ίδια σχήματα στο φόντο. Αν ταιριάζουν με τα δικά σου, είστε σωστά συνδεδεμένοι.",
      "recv.head": "Λήψη",
      "offer.safe": "Άνοιγε αρχεία μόνο από ανθρώπους που ξέρεις.",
      "foot.sent": "Στάλθηκε με", "foot.free": "δωρεάν, χωρίς λογαριασμό, χωρίς διαφημίσεις",
      "disk.empty": "Ο φάκελος είναι άδειος.",
      "disk.none": "Ο δίσκος του orOS δεν είναι διαθέσιμος εδώ.",
      "disk.root": "Δίσκος orOS",
      "disk.open": "Άνοιγμα {n}",
      "disk.pick": "Επιλογή {n}",
      "send.chosen": "Για αποστολή",
            "send.sum": "{n} αρχεία · {s}", "send.sum1": "1 αρχείο · {s}",
      "send.counting": "Μέτρηση…",
      "btn.makeLink": "Δημιουργία συνδέσμου",
      "btn.makeQr": "Χωρίς internet; Σύνδεση με κωδικούς QR",
      "off.step1": "1. Στην άλλη συσκευή άνοιξε Μεταφορά › Λήψη › Σάρωση κωδικού και στόχευσε αυτόν τον κωδικό.",
      "off.step2": "2. Μετά σάρωσε τον κωδικό που δείχνει εκείνη:",
      "off.scanBack": "Σάρωση του κωδικού της", "off.copy": "Αντιγραφή ως κείμενο", "off.use": "Χρήση",
      "off.pastePh": "…ή επικόλλησε εδώ το κείμενό του",
      "off.scan": "Χωρίς internet; Σάρωση κωδικού",
      "off.showBack": "Τώρα άφησε τη συσκευή που στέλνει να σαρώσει αυτόν τον κωδικό:",
      "off.making": "Φτιάχνω τον κωδικό… (λίγα δευτερόλεπτα)",
      "off.waitBack": "Περιμένω τον κωδικό της άλλης συσκευής",
      "off.answerSt": "Εμφανίστηκε: η συσκευή που στέλνει τον σαρώνει και μετά η λίστα έρχεται εδώ",
      "off.notThis": "Αυτός δεν είναι ο κωδικός αυτής της μεταφοράς.",
      "off.noCam": "Δεν υπάρχει κάμερα ή δεν επιτράπηκε. Αντίγραψε το κείμενο στη μία συσκευή και επικόλλησέ το στην άλλη.",
      "off.done": "Όλα τα αρχεία έφτασαν ακέραια στο {dev}.",
      "off.keep": "Και οι δύο συσκευές στο ίδιο Wi-Fi ή στο hotspot της μίας· δεν χρειάζεται internet. Κράτα αυτή τη σελίδα ανοιχτή ως το τέλος.",
      "err.offnodirect": "Οι δύο συσκευές δεν συνδέθηκαν. Είναι και οι δύο στο ίδιο Wi-Fi (ή η μία στο hotspot της άλλης); Τότε ξεκίνα ξανά.",
      "btn.makeCloud": "Αποστολή μέσω του Dropbox μου", "btn.cloudDel": "Διαγραφή τώρα",
      "hold.lab": "Διατήρηση στο Dropbox για", "hold.h": "{n} ώρες", "hold.d": "{n} ημέρες", "hold.forever": "Μέχρι να τα σβήσω",
      "later.lab": "Αποστολή του συνδέσμου με email σε ορισμένη μέρα και ώρα", "later.to": "Προς (διεύθυνση email)", "later.at": "Μέρα και ώρα",
      "later.copy": "Στείλε κι εμένα αντίγραφο, ως επιβεβαίωση",
      "later.hint": "Η Αλληλογραφία του orOS το στέλνει με τον δικό σου λογαριασμό, από αυτή τη συσκευή: το orOS πρέπει να είναι ανοιχτό εδώ εκείνη την ώρα (οποιαδήποτε εφαρμογή), αλλιώς φεύγει μόλις ξανανοίξει. Οι ώρες παραπάνω μετρούν από τότε.",
      "btn.makeLater": "Ανέβασμα και προγραμματισμός του email", "btn.laterMail": "Άνοιγμα του email", "btn.laterOut": "Εξερχόμενα Αλληλογραφίας",
      "later.badTo": "Γράψε τη διεύθυνση email όπου πάει ο σύνδεσμος.",
      "later.badAt": "Διάλεξε μέρα και ώρα από 5 λεπτά έως 14 μέρες από τώρα.",
      "later.subj": "Αρχεία για σένα",
      "later.body": "Γεια σου,\n\n{msg}Σου στέλνω αρχεία με το orOS Transfer. Άνοιξε αυτόν τον σύνδεσμο για να τα κατεβάσεις (χωρίς λογαριασμό):\n\n{link}\n\nΟ σύνδεσμος ισχύει έως {until}. Όποιος τον έχει μπορεί να κατεβάσει τα αρχεία, γι' αυτό μην τον προωθήσεις.",
      "later.ready": "Έτοιμο. Το email περιμένει στην Αλληλογραφία: έλεγξέ το και πάτησε «Αποστολή: {when}». Τα αρχεία μένουν έως {t}. Αν τα σβήσεις τώρα, ο σύνδεσμος στο email δεν θα δουλεύει.",
      "later.bodyKeep": "Γεια σου,\n\n{msg}Σου στέλνω αρχεία με το orOS Transfer. Άνοιξε αυτόν τον σύνδεσμο για να τα κατεβάσεις (χωρίς λογαριασμό):\n\n{link}\n\nΟ σύνδεσμος ισχύει μέχρι να σβήσω τα αρχεία. Όποιος τον έχει μπορεί να τα κατεβάσει, γι' αυτό μην τον προωθήσεις.",
      "later.readyKeep": "Έτοιμο. Το email περιμένει στην Αλληλογραφία: έλεγξέ το και πάτησε «Αποστολή: {when}». Τα αρχεία μένουν μέχρι να τα σβήσεις. Αν τα σβήσεις, ο σύνδεσμος στο email δεν θα δουλεύει.",
      "cloud.readyKeep": "Έτοιμο. Τα αρχεία μένουν στο Dropbox σου, κρυπτογραφημένα, μέχρι να τα σβήσεις (Ιστορικό › Σύνδεσμοι στο Dropbox μου). Μπορείς να κλείσεις τη σελίδα.",
      "cloud.keepKeep": "Όποιος έχει αυτόν τον σύνδεσμο μπορεί να κατεβάσει τα αρχεία, όσες φορές θέλει, μέχρι να τα σβήσεις. Στείλ' τον μόνο σε όσους είναι για αυτούς.",
      "offer.cloudKeep": "Μέσω του Dropbox του αποστολέα, κρυπτογραφημένα από άκρο σε άκρο. Ο σύνδεσμος ισχύει μέχρι ο αποστολέας να σβήσει τα αρχεία.",
      "btn.toCloud": "Αποστολή μέσω του Dropbox μου",
      "nodirect.cloud": "Μπορείς να στείλεις τα ίδια αρχεία μέσω του Dropbox σου: χωρίς όριο μεγέθους, και ο σύνδεσμος ανοίγει για όσους θέλεις.",
      "links.head": "Σύνδεσμοι στο Dropbox μου", "links.loading": "Διαβάζω το Dropbox σου…", "links.none": "Δεν περιμένουν αρχεία στο Dropbox σου.",
      "links.sum": "{n} σύνδεσμοι · {s} στο Dropbox σου", "links.sum1": "1 σύνδεσμος · {s} στο Dropbox σου",
      "links.other": "Στάλθηκε από άλλη συσκευή", "links.partial": "Ανέβασμα που δεν τελείωσε (κανένας σύνδεσμος)", "links.made": "στάλθηκε {when}", "links.until": "έως {t}", "links.keep": "μέχρι να τα σβήσεις",
      "links.copy": "Αντιγραφή συνδέσμου", "links.del": "Διαγραφή", "links.sure": "Πάτα ξανά για διαγραφή",
      "links.gone": "Σβήστηκε. Ο σύνδεσμος δεν δουλεύει πια.", "links.err": "Δεν διαβάστηκε το Dropbox σου. Έλεγξε τις Ρυθμίσεις › Συγχρονισμός και δοκίμασε ξανά.", "links.refresh": "Ανανέωση",
      "btn.resign": "Σύνδεση ξανά στο Dropbox",
      "err.scope": "Για διατήρηση πάνω από 4 ώρες χρειάζεται μια νέα άδεια του Dropbox. Συνδέσου ξανά στο Dropbox μία φορά (τα δεδομένα σου μένουν ως έχουν) και στείλε ξανά. Οι 4 ώρες δουλεύουν και χωρίς αυτήν.",
      "err.sharecheck": "Το Dropbox δεν άφησε αυτόν τον browser να κατεβάσει ένα δοκιμαστικό αρχείο μέσω κοινόχρηστου συνδέσμου, οπότε εδώ δουλεύουν μόνο οι 4 ώρες. Δεν ανέβηκε τίποτα.",
      "cloud.check": "Ελέγχω ότι ένας σύνδεσμος Dropbox ανοίγει σε browser…",
      "cloud.up": "Κρυπτογράφηση και ανέβασμα στο Dropbox σου…",
      "cloud.ready": "Έτοιμο έως τις {t}. Μπορείς να κλείσεις τη σελίδα: τα αρχεία περιμένουν στο Dropbox σου, κρυπτογραφημένα.",
      "cloud.keep": "Όποιος έχει αυτόν τον σύνδεσμο μπορεί να κατεβάσει τα αρχεία έως τις {t}· μετά σβήνονται. Στείλ' τον μόνο σε όποιον είναι για αυτόν.",
      "cloud.deleted": "Σβήστηκαν από το Dropbox σου. Ο σύνδεσμος δεν ισχύει πια.",
      "offer.cloud": "Μέσω του Dropbox του αποστολέα, κρυπτογραφημένα από άκρο σε άκρο. Ο σύνδεσμος ισχύει έως τις {t}.",
      "err.expired": "Ο σύνδεσμος έληξε ή τα αρχεία σβήστηκαν (ο αποστολέας διάλεξε πόσο μένουν). Ζήτα νέο.",
      "err.cloudcheck": "Το Dropbox δεν άφησε αυτόν τον browser να κατεβάσει το δοκιμαστικό του αρχείο, οπότε η αποστολή μέσω Dropbox δεν δουλεύει εδώ. Δεν ανέβηκε τίποτα. Χρησιμοποίησε τη Δημιουργία συνδέσμου.",
      "err.full": "Δεν φτάνει ο ελεύθερος χώρος στο Dropbox σου: χρειάζονται {s}.",
      "err.dropbox": "Το Dropbox δεν δέχτηκε το ανέβασμα. Έλεγξε τη σύνδεση στις Ρυθμίσεις › Συγχρονισμός και δοκίμασε ξανά.",
      "hist.cloud": "μέσω Dropbox",
      "btn.remove": "Αφαίρεση",
      "share.code": "Κωδικός",
      "share.keep": "Κράτα αυτή τη σελίδα ανοιχτή όσο παραλαμβάνουν. Ο σύνδεσμος ισχύει όσο είναι ανοιχτή, για ένα άτομο τη φορά, για όσα άτομα θέλεις.",
      "share.keepMany": "Ο σύνδεσμος μένει ανοιχτός όσο είναι ανοιχτή αυτή η σελίδα, για ένα άτομο τη φορά. Τα πήραν ακέραια μέχρι τώρα: {n}.",
      "st.next": "Ο σύνδεσμος είναι ανοιχτός. Περιμένω τον επόμενο… ({n} μέχρι τώρα)",
      "st.done.many": "Όλα τα αρχεία έφτασαν ακέραια στο {dev} ({n} μέχρι τώρα). Ο σύνδεσμος μένει ανοιχτός για τον επόμενο.",
      "st.busy": "Κάποιος άλλος παραλαμβάνει αυτά τα αρχεία τώρα. Είσαι επόμενος: η σελίδα περιμένει τη σειρά της (έως 10 λεπτά)…",
      "btn.closeLink": "Κλείσιμο συνδέσμου", "st.closed": "Ο σύνδεσμος έκλεισε. Κανείς άλλος δεν μπορεί να πάρει τα αρχεία από αυτόν.",
      "btn.copy": "Αντιγραφή", "copied": "Ο σύνδεσμος αντιγράφηκε",
      "btn.cancel": "Ακύρωση", "btn.sendMore": "Αποστολή κάτι άλλου",
      "recv.intro": "Γράψε τον κωδικό που σου έδωσαν ή άνοιξε τον σύνδεσμο που πήρες.",
      "recv.code": "Κωδικός",
      "btn.receive": "Λήψη",
      "recv.badCode": "Αυτό δεν είναι κωδικός. Έχει 12 γράμματα και ψηφία, όπως 7K2M-9QXH-4RTB.",
      "dest.where": "Αποθήκευση σε",
      "dest.disk": "Τον δίσκο του orOS (φάκελος Transfers)",
      "dest.device": "Αυτή τη συσκευή",
      "dest.deviceZip": "Αυτή τη συσκευή, ως ένα αρχείο ZIP",
      "dest.tooBig": "Αρχεία πάνω από {s} πάνε μόνο στη συσκευή: ο δίσκος του orOS συγχρονίζει κάθε αρχείο ολόκληρο.",
      "dest.noDisk": "Άνοιξε τον σύνδεσμο μέσα στο orOS για να αποθηκεύσεις στον δίσκο του.",
      "space.low": "Αυτός ο browser έχει περίπου {s} ελεύθερα· η μεταφορά χρειάζεται {t}.",
      "btn.decline": "Απόρριψη", "btn.accept": "Αποδοχή",
      "btn.openFiles": "Άνοιγμα στα Αρχεία", "btn.save": "Αποθήκευση", "btn.recvMore": "Λήψη κάτι άλλου",
      "offer.sum": "{n} αρχεία · {s} από {dev}", "offer.sum1": "1 αρχείο · {s} από {dev}",
      "offer.more": "… και {n} ακόμα",
      "st.connecting": "Σύνδεση…",
      "st.wait.send": "Περιμένω τον άλλον να ανοίξει τον σύνδεσμο…",
      "st.wait.recv": "Ο αποστολέας δεν είναι εδώ ακόμα. Η σελίδα Μεταφορά του πρέπει να είναι ανοιχτή· αυτή η σελίδα περιμένει.",
      "st.linking": "Απευθείας σύνδεση με {dev}…",
      "st.offered": "Ο/Η {dev} κοιτάζει τη λίστα…",
      "st.offer": "Θέλεις αυτά τα αρχεία;",
      "st.sending": "Αποστολή…",
      "st.sendingRelay": "Αποστολή μέσω του αναμεταδότη orOS (χωρίς απευθείας σύνδεση, άρα πιο αργά)…",
      "st.receivingRelay": "Λήψη μέσω του αναμεταδότη orOS (χωρίς απευθείας σύνδεση, άρα πιο αργά)…",
      "st.reconnecting": "Η σύνδεση διακόπηκε. Επανασύνδεση· η μεταφορά συνεχίζει από εκεί που σταμάτησε…",
      "offer.relay": "Οι δύο συσκευές δεν συνδέθηκαν απευθείας: τα αρχεία έρχονται μέσω του αναμεταδότη orOS, πάντα κρυπτογραφημένα από άκρο σε άκρο, πιο αργά.",
      "st.receiving": "Λήψη…",
      "st.done.send": "Έγινε. Όλα τα αρχεία έφτασαν ακέραια.",
      "st.done.recv": "Έγινε. Όλα τα αρχεία έφτασαν ακέραια.",
      "st.done.disk": "Αποθηκεύτηκαν στο {f} του δίσκου orOS.",
      "st.done.file": "Έτοιμο. Πάτησε Αποθήκευση για να το κρατήσεις σε αυτή τη συσκευή.",
      "st.saved": "Αποθηκεύτηκε.",
      "st.someBad": "{n} αρχεία δεν έφτασαν ακέραια: {names}",
      "st.someBadZip": "{n} αρχεία μέσα στο ZIP δεν έφτασαν ακέραια: {names}. Ζήτα τα ξανά.",
      "prog": "{a} από {b}",
      "err.noroom": "Δεν βρέθηκε ο αποστολέας. Έλεγξε τον κωδικό, ή κάποιος άλλος τον παραλαμβάνει ήδη.",
      "err.left": "Η άλλη πλευρά έκλεισε τη σελίδα.",
      "err.nodirect": "Οι δύο συσκευές δεν μπόρεσαν να συνδεθούν απευθείας (αυστηρό δίκτυο, VPN ή firewall), και πάνω από 50 MB δεν περνούν από τον αναμεταδότη orOS. Δοκίμασε και τις δύο στο ίδιο Wi-Fi, σε άλλο δίκτυο, ή στείλε λιγότερα κάθε φορά.",
      "err.declined": "Η μεταφορά απορρίφθηκε.",
      "err.cancelled": "Η μεταφορά ακυρώθηκε.",
      "err.lost": "Η σύνδεση χάθηκε και δεν επανήλθε. Ξεκίνα τη μεταφορά από την αρχή.",
      "err.bad": "Έφτασε κάτι που δεν ανήκει σε αυτή τη μεταφορά. Σταμάτησε.",
      "err.version": "Η άλλη πλευρά έχει άλλη έκδοση της Μεταφοράς. Ανανέωσε και τις δύο σελίδες.",
      "err.nocrypto": "Αυτός ο browser δεν μπορεί να κρυπτογραφήσει (χρειάζεται ασφαλή σελίδα https).",
      "err.io": "Δεν ήταν δυνατό να διαβαστεί ή να γραφτεί ένα αρχείο (γέμισε ο χώρος;). Η μεταφορά σταμάτησε.",
      "err.mem": "Αυτός ο browser κρατά τις μεταφορές στη μνήμη, έως {s}. Χρησιμοποίησε άλλον browser γι' αυτήν.",
      "into.oros": "Λήψη στο orOS μου",
      "full": "Ο χώρος αποθήκευσης της συσκευής γέμισε."
    }
  };

  function appLang() {
    try {
      var l = localStorage.getItem("oros-lang") || (window.parent && window.parent !== window && window.parent.orosLang) || "";
      return l === "el" ? "el" : "en";
    } catch (e) { return "en"; }
  }
  // orosI18n (../i18n.js) knows pack languages (German); the receive page
  // outside orOS has no stored choice, so it follows the browser.
  var I18N = window.orosI18n || null;
  var LANG = I18N ? I18N.lang() : appLang();
  var NAV_LANG = false;
  if (PAGE === "receive" && LANG === "en") {
    var stored = null;
    try { stored = localStorage.getItem("oros-lang"); } catch (e) {}
    var nav = String(navigator.language || "").slice(0, 2).toLowerCase();
    if (!stored && !/[?&]lang=/.test(location.search) && (nav === "el" || (I18N && nav !== "en" && I18N.known(nav)))) { LANG = nav; NAV_LANG = true; }
  }
  function useTable() { if (I18N && LANG !== "en" && LANG !== "el") I18N.table(STR, APP_ID, LANG); }
  useTable();
  function locale() { return I18N ? I18N.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB"); }
  function t(k, v) {
    var s = (STR[LANG] && STR[LANG][k]) || STR.en[k] || k;
    if (v) Object.keys(v).forEach(function (n) { s = s.split("{" + n + "}").join(String(v[n])); });
    return s;
  }
  function size(n) { return C.fmtSize(n, LANG === "en" ? "en" : "el"); }   // a decimal comma in Greek and German
  function applyI18n() {
    document.documentElement.lang = LANG;
    [].forEach.call(document.querySelectorAll("[data-i18n]"), function (n) { n.textContent = t(n.getAttribute("data-i18n")); });
    document.title = t("app.name") + " · orOS";
  }

  // ---------- 2. Shell APIs (R8) ----------
  function shell() { try { return window.parent && window.parent !== window ? window.parent : null; } catch (e) { return null; } }
  function FS() {
    if (PAGE !== "app") return null;
    try { var p = shell(); return (p && p.orosFS) || null; } catch (e) { return null; }
  }
  function dialogs() {
    try { var p = shell(); if (p && p.orosDialog) return p.orosDialog; } catch (e) {}
    return window.orosDialog || null;
  }

  // ---------- 3. Palette (G3) ----------
  var PAL_VARS = ["--bg", "--text", "--text-dim", "--accent", "--accent-hover",
                  "--accent-soft", "--accent-ink", "--panel-bg", "--border", "--danger"];
  function inheritPalette() {
    try {
      var pRoot = window.parent.document.documentElement;
      if (window.parent === window) return;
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
      if (window.parent === window) return;
      new MutationObserver(function () { inheritPalette(); paintArt(); }).observe(window.parent.document.documentElement,
        { attributes: true, attributeFilter: ["data-skin", "data-theme"] });
    } catch (e) { /* standalone */ }
  }

  // ---------- 4. Little helpers ----------
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function show(id, on) { var n = $(id); if (n) n.hidden = !on; }
  var toastTimer = 0;
  function toast(msg) {
    var box = $("toast");
    box.textContent = msg;
    box.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.classList.remove("show"); }, 3000);
  }
  function setProg(id, a, b) {
    var p = $(id);
    if (!p) return;
    p.hidden = false;
    var pc = b > 0 ? Math.min(100, a / b * 100) : 100;
    var f = p.querySelector(".fill"), n = p.querySelector(".pct");
    if (f) f.style.strokeDashoffset = (100 - pc).toFixed(2);
    if (n) n.textContent = Math.floor(pc) + "%";
  }

  // ---------- 4b. The artwork (art.js, TRANSFER-ART) ----------
  // Before a code exists the page shows a picture of its own; once there
  // is a code both sides draw from it, so sender and receiver see the
  // same picture (a quick check that they reached each other).
  var A = window.orosTransferArt || null;
  var artSeed = Math.floor(Math.random() * 4294967296), artW = 0, artH = 0, artKey = "";
  function accentNow() {
    try { return getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#d4af37"; } catch (e) { return "#d4af37"; }
  }
  function lightNow() {
    if (PAGE === "receive") { try { return window.matchMedia("(prefers-color-scheme: light)").matches; } catch (e) { return false; } }
    return document.documentElement.getAttribute("data-theme") === "light";
  }
  function paintArt(force) {
    var box = $("art");
    if (!A || !box) return;
    var w = window.innerWidth || 360, h = window.innerHeight || 640;
    var key = artSeed + "|" + accentNow() + "|" + lightNow();
    // phones change height while scrolling: only a real change redraws
    if (!force && key === artKey && Math.abs(w - artW) < 40 && Math.abs(h - artH) < 160 && box.firstChild) return;
    artW = w; artH = h; artKey = key;
    var art = A.draw(artSeed, { accent: accentNow(), w: w, h: h, light: lightNow() });
    box.textContent = "";
    box.appendChild(A.toNode(art, document, "bg"));
  }
  function artThumb(host) {
    if (!A || !host) return;
    host.textContent = "";
    host.appendChild(A.toNode(A.draw(artSeed, { accent: accentNow(), w: 560, h: 400, light: lightNow() }), document, "th"));
  }
  function seedArt(code, then) {
    if (!A || !window.crypto || !window.crypto.subtle) { if (then) then(); return; }
    A.seedFrom(code).then(function (sd) { artSeed = sd; paintArt(true); if (then) then(); }, function () { if (then) then(); });
  }
  // ---------- 4c. The sender's own picture (D3, TRANSFER-BG) ----------
  // Re-encoded here on a canvas (long side at most BG_SIDE, WebP or JPEG,
  // smaller until it fits BG_GOAL), so no camera data (place, time,
  // device) leaves the device. The page shows it behind the card; the
  // generated art then stays only as the small match picture.
  var BG_SIDE = 1920, BG_GOAL = 900 * 1024, BG_IN_MAX = 40 * 1048576;
  var photoUrl = "", bgBytes = null;
  function setPhoto(bytes, type) {
    var img = $("photo");
    if (!img) return;
    if (photoUrl) { try { URL.revokeObjectURL(photoUrl); } catch (e) {} }
    photoUrl = "";
    if (!bytes) { img.removeAttribute("src"); img.hidden = true; return; }
    photoUrl = URL.createObjectURL(new Blob([bytes], { type: type || C.picType(bytes) || "image/jpeg" }));
    img.src = photoUrl;
    img.hidden = false;
  }
  function canvasBlob(cv, type, q) {
    return new Promise(function (res) { try { cv.toBlob(res, type, q); } catch (e) { res(null); } });
  }
  function shrinkPic(file) {
    if (!file || file.size > BG_IN_MAX || !window.createImageBitmap) return Promise.reject(new Error("bg"));
    return createImageBitmap(file, { imageOrientation: "from-image" }).catch(function () { return createImageBitmap(file); }).then(function (bmp) {
      var side = BG_SIDE, tries = [0.82, 0.72, 0.62];
      function attempt(k) {
        var sc = Math.min(1, side / Math.max(bmp.width, bmp.height));
        var cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(bmp.width * sc)); cv.height = Math.max(1, Math.round(bmp.height * sc));
        cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
        var q = tries[k % tries.length];
        return canvasBlob(cv, "image/webp", q).then(function (b) {
          return b && b.type === "image/webp" ? b : canvasBlob(cv, "image/jpeg", q);
        }).then(function (b) {
          if (!b) throw new Error("bg");
          if (b.size <= BG_GOAL || (k >= 5 && b.size <= C.BG_MAX)) return b.arrayBuffer();
          if (k >= 8) throw new Error("bg");
          if (k % tries.length === tries.length - 1) side = Math.round(side * 0.75);
          return attempt(k + 1);
        });
      }
      return attempt(0).then(function (buf) {
        try { bmp.close(); } catch (e) {}
        var u8 = new Uint8Array(buf);
        if (!C.picType(u8)) throw new Error("bg");
        return u8;
      });
    });
  }
  function pickBg(file) {
    var hint = $("bg-hint");
    if (hint) hint.textContent = t("bg.busy");
    shrinkPic(file).then(function (u8) {
      bgBytes = u8;
      setPhoto(u8);
      show("bg-clear", true);
      if (hint) hint.textContent = t("bg.hint");
    }, function () {
      if (hint) hint.textContent = t("bg.hint");
      toast(t("bg.bad"));
    });
  }
  function clearBg() {
    bgBytes = null;
    setPhoto(null);
    show("bg-clear", false);
    var f = $("bg-file"); if (f) f.value = "";
  }
  // With a picture behind the card, the match picture sits in the small circle.
  function matchText() {
    var n = $("share-match"), s = n && n.querySelector("[data-i18n]");
    if (s) s.textContent = t(bgBytes ? "share.matchPic" : "share.match");
    var th = n && n.querySelector(".th");
    if (th) th.classList.toggle("round", !!bgBytes);
  }
  var artTm = 0;
  window.addEventListener("resize", function () { clearTimeout(artTm); artTm = setTimeout(paintArt, 160); });
  function devName() { return C.browserLabel(navigator.userAgent); }
  function errText(e) { return t("err." + e) !== "err." + e ? t("err." + e) : t("err.bad"); }
  // Keep the screen awake while a transfer runs, where the browser allows it.
  var wake = null;
  function stayAwake(on) {
    try {
      if (on && !wake && navigator.wakeLock) navigator.wakeLock.request("screen").then(function (w) { wake = w; }, function () {});
      if (!on && wake) { wake.release(); wake = null; }
    } catch (e) {}
  }
  // A page closing mid-transfer asks first.
  var busy = false;
  window.addEventListener("beforeunload", function (e) { if (busy) { e.preventDefault(); e.returnValue = ""; } });

  // ---------- 5. Send: pick from the disk ----------
  var ROOT = "/internal";
  var cwd = ROOT;
  var chosen = [];      // { key, kind: "disk"|"local", path?, dir?, file?, name }
  function isChosen(key) { return chosen.some(function (c) { return c.key === key; }); }
  function hiddenName(n) { return n.charAt(0) === "."; }

  function renderCrumbs() {
    var nav = $("crumbs");
    nav.textContent = "";
    var parts = cwd === ROOT ? [] : cwd.slice(ROOT.length + 1).split("/");
    var b = el("button", "crumb", t("disk.root"));
    b.type = "button";
    b.addEventListener("click", function () { go(ROOT); });
    nav.appendChild(b);
    parts.forEach(function (p, i) {
      nav.appendChild(el("span", "sep", "›"));
      var c = el("button", "crumb", p);
      c.type = "button";
      var to = ROOT + "/" + parts.slice(0, i + 1).join("/");
      c.addEventListener("click", function () { go(to); });
      nav.appendChild(c);
    });
  }
  function go(path) { cwd = path; renderDisk(); }
  function renderDisk() {
    var fs = FS(), list = $("disk");
    renderCrumbs();
    list.textContent = "";
    show("disk-empty", false);
    if (!fs) { show("open-disk", false); return; }
    var at = cwd, pic = diskMode === "pic";
    $("disk-h").textContent = t(pic ? "bg.diskHead" : "disk.root");
    Promise.resolve(fs.ready && fs.ready()).then(function () { return fs.ls(at); }).then(function (entries) {
      if (at !== cwd) return;
      entries = (entries || []).filter(function (e) { return !hiddenName(e.name) && !(at === ROOT && e.name === "Drive") && (!pic || e.dir || PIC_EXT.test(e.name)); });
      entries.sort(function (a, b) { return (b.dir - a.dir) || a.name.localeCompare(b.name); });
      list.textContent = "";
      show("disk-empty", !entries.length);
      entries.forEach(function (e) {
        var path = at + "/" + e.name, key = "d:" + path;
        if (pic) { list.appendChild(picRow(e, path)); return; }
        var li = el("li", e.dir ? "dir" : "");
        var box = el("input");
        box.type = "checkbox";
        box.checked = isChosen(key);
        box.setAttribute("aria-label", t("disk.pick", { n: e.name }));
        box.addEventListener("change", function () {
          if (box.checked) chosen.push({ key: key, kind: "disk", path: path, dir: !!e.dir, name: e.name });
          else chosen = chosen.filter(function (c) { return c.key !== key; });
          renderChosen();
        });
        li.appendChild(box);
        if (e.dir) {
          var open = el("button", "name link", e.name);
          open.type = "button";
          open.setAttribute("aria-label", t("disk.open", { n: e.name }));
          open.addEventListener("click", function () { go(path); });
          li.appendChild(open);
        } else {
          var lab = el("span", "name", e.name);
          lab.addEventListener("click", function () { box.click(); });
          li.appendChild(lab);
        }
        list.appendChild(li);
      });
    }, function () { if (at === cwd) show("disk-empty", true); });
  }

  // Every file under the chosen items → [{ path (relative), size, mtime, get() → Blob }]
  function walk(fs, path, rel, out) {
    return fs.ls(path).then(function (entries) {
      var q = Promise.resolve();
      (entries || []).forEach(function (e) {
        if (hiddenName(e.name)) return;
        var p = path + "/" + e.name, r = rel + "/" + e.name;
        q = q.then(function () {
          if (e.dir) return walk(fs, p, r, out);
          return fs.stat(p).then(function (st) { out.push({ path: r, size: st.size || 0, mtime: st.mtime || 0, src: p }); }, function () {});
        });
      });
      return q;
    });
  }
  var expandSeq = 0, expanded = null;
  function expand() {
    var fs = FS(), out = [], q = Promise.resolve();
    chosen.forEach(function (c) {
      q = q.then(function () {
        if (c.kind === "local") { out.push({ path: c.name, size: c.file.size, mtime: c.file.lastModified || 0, file: c.file }); return null; }
        if (c.dir) return walk(fs, c.path, c.name, out);
        return fs.stat(c.path).then(function (st) { out.push({ path: c.name, size: st.size || 0, mtime: st.mtime || 0, src: c.path }); }, function () {});
      });
    });
    return q.then(function () { return out; });
  }
  function renderChosen() {
    var list = $("chosen");
    list.textContent = "";
    chosen.forEach(function (c) {
      var li = el("li", c.dir ? "dir" : "");
      li.appendChild(badge(c.name, c.dir));
      var nm = el("span", "name", c.name);
      if (c.kind === "disk" && c.path.lastIndexOf("/") > ROOT.length) nm.appendChild(el("small", "", c.path.slice(ROOT.length + 1, c.path.lastIndexOf("/"))));
      li.appendChild(nm);
      var rm = el("button", "x", "×");
      rm.type = "button";
      rm.setAttribute("aria-label", t("btn.remove") + " " + c.name);
      rm.addEventListener("click", function () {
        chosen = chosen.filter(function (x) { return x !== c; });
        renderChosen();
        renderDisk();
      });
      li.appendChild(rm);
      list.appendChild(li);
    });
    show("chosen-empty", !chosen.length);
    show("chosen-box", chosen.length > 0);
    $("drop").classList.toggle("compact", chosen.length > 0);
    $("make-link").disabled = !chosen.length;
    if ($("make-qr")) $("make-qr").disabled = !chosen.length;
    var mc = $("make-cloud");
    if (mc) { mc.hidden = !cloudApi() || !X; mc.disabled = true; }
    if ($("hold-field")) $("hold-field").hidden = !mc || mc.hidden;
    if ($("later-field")) { $("later-field").hidden = !mc || mc.hidden || !mailApi(); laterShow(); }
    var seq = ++expandSeq;
    expanded = null;
    $("chosen-sum").textContent = chosen.length ? t("send.counting") : "";
    if (!chosen.length) return;
    expand().then(function (all) {
      if (seq !== expandSeq) return;
      expanded = all;
      var total = all.reduce(function (a, f) { return a + f.size; }, 0);
      $("chosen-sum").textContent = t(all.length === 1 ? "send.sum1" : "send.sum", { n: all.length, s: size(total) });
      $("make-link").disabled = !all.length;
      if ($("make-qr")) $("make-qr").disabled = !all.length;
      if ($("make-cloud")) $("make-cloud").disabled = !all.length;
    });
  }
  function addLocal() {
    var d = dialogs();
    if (!d || typeof d.openFiles !== "function") return;
    d.openFiles("").then(function (files) {
      addFiles(files);
    });
  }
  function addFiles(files) {
    [].forEach.call(files || [], function (f) {
      if (!f || typeof f.size !== "number") return;
      var key = "l:" + f.name + ":" + f.size + ":" + f.lastModified;
      if (!isChosen(key)) chosen.push({ key: key, kind: "local", file: f, name: f.name });
    });
    renderChosen();
  }
  // A small type badge: the extension, tinted by kind from the skin's accent; a folder sign for folders.
  var KIND = { jpg: 1, jpeg: 1, png: 1, gif: 1, webp: 1, heic: 1, svg: 1, mp4: 2, mov: 2, webm: 2, mkv: 2, mp3: 3, wav: 3, flac: 3, ogg: 3, m4a: 3, pdf: 4, zip: 5, "7z": 5, rar: 5 };
  function badge(name, dir) {
    var dot = String(name).lastIndexOf("."), ext = !dir && dot > 0 ? String(name).slice(dot + 1).toLowerCase() : "";
    var b = el("span", "ic", dir ? "▤" : (ext.slice(0, 4).toUpperCase() || "•"));
    b.setAttribute("aria-hidden", "true");
    var k = dir ? 0 : (KIND[ext] || 6);
    if (k) b.style.filter = "hue-rotate(" + [0, -12, -28, 22, 40, 60, 10][k] + "deg) saturate(" + (k === 6 ? 0.4 : 1) + ")";
    return b;
  }
  // The orOS disk in a sheet (a centred <dialog>, R32)
  function openDisk(mode) {
    var d = $("disk-sheet");
    if (!FS()) { if (mode === "pic") $("bg-file").click(); else addLocal(); return; }
    diskMode = mode === "pic" ? "pic" : "files";
    renderDisk();
    try { d.showModal(); } catch (e) { d.setAttribute("open", ""); }
  }
  function closeDisk() {
    var d = $("disk-sheet");
    try { d.close(); } catch (e) { d.removeAttribute("open"); }
    if (diskMode === "pic") { diskMode = "files"; renderDisk(); }
  }
  // The background picture from the orOS disk: folders to open, pictures to tap (one).
  var diskMode = "files", PIC_EXT = /\.(jpe?g|png|webp|avif|gif|heic|heif)$/i;
  function picRow(e, path) {
    var li = el("li", e.dir ? "dir" : "");
    var b = el("button", "name link", e.name);
    b.type = "button";
    if (e.dir) {
      b.setAttribute("aria-label", t("disk.open", { n: e.name }));
      b.addEventListener("click", function () { go(path); });
    } else {
      b.setAttribute("aria-label", t("bg.use", { n: e.name }));
      b.addEventListener("click", function () {
        var fs = FS();
        closeDisk();
        if (!fs) return;
        Promise.resolve(fs.read(path)).then(function (blob) {
          if (!blob) throw new Error("bg");
          pickBg(blob);
        }).catch(function () { toast(t("bg.bad")); });
      });
    }
    li.appendChild(badge(e.name, !!e.dir));
    li.appendChild(b);
    return li;
  }
  function metaNow() {
    var ti = $("meta-title"), ms = $("meta-msg");
    return C.cleanMeta({ t: ti ? ti.value : "", m: ms ? ms.value : "" });
  }

  // ---------- 6. Send: the transfer ----------
  var sender = null;
  function qrSvg(text, ecl) {
    var Q = window.orosQR;
    if (!Q || typeof Q.encode !== "function") return null;
    var mods;
    try { mods = Q.encode(text, { ecl: ecl || "M" }).modules; } catch (e) { return null; }
    var n = mods.length, q = 4, sz = n + q * 2, d = "";
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (mods[y][x]) d += "M" + (x + q) + " " + (y + q) + "h1v1h-1z";
    var ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 " + sz + " " + sz);
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "QR");
    var bg = document.createElementNS(ns, "rect");
    bg.setAttribute("width", sz); bg.setAttribute("height", sz); bg.setAttribute("fill", "#ffffff");
    var p = document.createElementNS(ns, "path");
    p.setAttribute("d", d); p.setAttribute("fill", "#000000");
    svg.appendChild(bg); svg.appendChild(p);
    return svg;
  }
  function startSend(offline) {
    offline = offline === true;
    if (!expanded || !expanded.length) return;
    var fs = FS(), list = expanded.slice();
    var manifest = C.buildManifest(list);
    // buildManifest keeps the order and drops only empty paths
    var src = [];
    list.forEach(function (f) { if (C.cleanPath(f.path)) src.push(f); });
    var code = C.newCode(), link = C.linkFor(code, location.origin), meta = metaNow();
    $("share-code").textContent = C.fmtCode(code);
    shareNative(offline ? "" : link, meta);
    seedArt(code, function () { artThumb($("share-match").querySelector(".th")); matchText(); show("share-match", !!A); });
    $("share-link").value = link;
    var qr = $("share-qr");
    qr.textContent = "";
    qr.classList.toggle("dense", offline);
    var svg = offline ? null : qrSvg(link);
    if (svg) qr.appendChild(svg);
    show("pick", false); show("share", true);
    show("send-again", false); show("send-cancel", true); show("send-prog", false); show("to-cloud", false);
    cloudShare(false);
    offSendUi(offline, code);
    $("send-detail").textContent = "";
    var blobs = {};
    function blobOf(i) {
      if (blobs[i]) return Promise.resolve(blobs[i]);
      var f = src[i];
      var p = f.file ? Promise.resolve(f.file) : fs.read(f.src);
      return p.then(function (b) { blobs = {}; blobs[i] = b; return b; });
    }
    // TR-UNL wave 2: the link stays open while this page is open. When one
    // person is done (or leaves, declines, cannot connect), a new session
    // starts on the same code and room for the next one; one at a time
    // (the relay room holds two sockets), as many as come. Only Close the
    // link (or a failure on this side) ends it.
    var served = 0;
    sendStopped = false;
    function session() {
      var dev = "", started = false, how = "direct";
      function log(end, bad) { if (started) record({ dir: "sent", files: manifest, dev: dev, bad: bad, mode: how, end: end }); }
      sender = new E.Transfer({
        role: "sender", code: code, dev: devName(), files: manifest, meta: meta, bg: bgBytes,
        offline: offline,
        onSignal: function (sig) {
          var q = $("share-qr"), sv = qrSvg(O.offerText(code, sig), "L");
          q.textContent = "";
          if (sv) q.appendChild(sv);
          offSend.text = O.offerText(code, sig);
          $("send-status").textContent = t("off.waitBack");
        },
        read: function (i, a, b) {
          return blobOf(i).then(function (blob) { return blob.slice(a, b).arrayBuffer(); }).then(function (buf) { return new Uint8Array(buf); });
        },
        onState: function (p, info) {
          var st = $("send-status");
          st.className = "status";
          if (info.dev) dev = info.dev;
          if (p === "connecting") st.textContent = served ? t("st.next", { n: served }) : t("st.connecting");
          else if (p === "wait") st.textContent = served ? t("st.next", { n: served }) : t("st.wait.send");
          else if (p === "linking") st.textContent = offline && !dev ? (offSend.text ? t("off.waitBack") : t("off.making")) : t("st.linking", { dev: dev });
          else if (p === "offered") { offCams(); show("off-send", false); if (offline) $("share-qr").textContent = ""; st.textContent = t("st.offered", { dev: dev }); }
          else if (p === "sending") {
            if (sender) how = sender.mode() || how;
            started = true;
            show("send-prog", true);
            st.textContent = t(how === "relay" ? "st.sendingRelay" : "st.sending"); busy = true; stayAwake(true);
          }
          else if (p === "reconnecting") st.textContent = t("st.reconnecting");
          else if (p === "done") {
            busy = false; stayAwake(false);
            var bad = info.bad || [];
            served++;
            log("done", bad);
            next(bad.length ? t("st.someBad", { n: bad.length, names: bad.slice(0, 5).map(function (i) { return manifest[i].p; }).join(", ") }) : t(offline ? "off.done" : "st.done.many", { dev: dev || t("hist.someone"), n: served }), bad.length ? "warn" : "ok");
          } else if (p === "error") {
            busy = false; stayAwake(false);
            log("stopped", []);
            // no direct link and too big for the relay → the same files through the sender's own Dropbox, one press
            var viaCloud = info.e === "nodirect" && !!cloudApi() && !!X;
            show("to-cloud", viaCloud);
            var why = (offline && info.e === "nodirect" ? t("err.offnodirect") : errText(info.e)) + (viaCloud ? " " + t("nodirect.cloud") : "");
            if (offline) { offCams(); show("off-send", false); st.textContent = why; st.className = "status warn"; end(); return; }
            if (sendStopped || !AGAIN[info.e]) { st.textContent = why; st.className = "status warn"; end(); return; }
            next(why, "warn");
          }
        },
        onProgress: function (pr) {
          setProg("send-prog", pr.bytes, pr.total);
          $("send-detail").textContent = t("prog", { a: size(pr.bytes), b: size(pr.total) });
        }
      }).start();
    }
    // the finished session's words stay a moment, then the link waits for the next person
    function next(text, cls) {
      var st = $("send-status");
      st.textContent = text; st.className = "status " + cls;
      if (offline) { end(); return; }                            // OFF-1: one person; a new QR for the next
      sender = null;
      $("send-cancel").textContent = t("btn.closeLink");
      $("share-keep").textContent = t("share.keepMany", { n: served });
      setTimeout(function () {
        if (sendStopped || sender || $("share-code").textContent !== C.fmtCode(code)) return;
        show("send-prog", false); $("send-detail").textContent = "";
        session();
      }, 2500);
    }
    function end() {
      show("send-cancel", false); show("send-again", true); sender = null; sendStopped = true;
      $("send-cancel").textContent = t("btn.cancel");
    }
    session();
  }
  // TR-UNL wave 2: what one receiver did that leaves the link open for the next (the rest end it here)
  var AGAIN = { left: 1, declined: 1, cancelled: 1, lost: 1, nodirect: 1, bad: 1, version: 1 };
  var sendStopped = true;
  // The system share sheet, where the browser has one (phones mostly)
  function shareNative(url, meta) {
    var b = $("share-native");
    if (!b) return;
    var ok = !!(navigator.share && url);
    b.hidden = !ok;
    b.onclick = ok ? function () {
      navigator.share({ title: (meta && meta.t) || "orOS Transfer", url: url }).catch(function () {});
    } : null;
  }
  // Cancel while one person receives; Close the link between people (TR-UNL wave 2): nobody new can come.
  function cancelSend() {
    var closing = !sender && !sendStopped && !cloudSend;
    sendStopped = true;
    if (sender) sender.cancel();
    if (cloudSend) cloudSend.stop = true;
    if (closing) {
      var st = $("send-status");
      st.textContent = t("st.closed"); st.className = "status";
      show("send-cancel", false); show("send-again", true);
      $("send-cancel").textContent = t("btn.cancel");
    }
  }

  // ---------- 6a. No internet: one QR code each way (OFF-1, ΑΥΤ-7 wave 4) ----------
  var O = window.OrosTransferOffline || null;
  var offSend = { text: "" }, offStops = [];
  function offCams() { var s = offStops; offStops = []; s.forEach(function (f) { try { f(); } catch (e) {} }); show("off-cam-send", false); show("off-cam-recv", false); }
  function offSendUi(on, code) {
    offCams();
    offSend = { text: "" };
    show("off-send", on);
    show("share-code-lab", !on); show("share-code", !on);
    var row = $("share-link").parentNode;
    if (row) row.hidden = on;
    if (on) {
      $("share-keep").textContent = t("off.keep");
      $("share-qr").textContent = "";
      $("off-text-send").value = "";
      $("off-text-send").placeholder = t("off.pastePh");
    }
  }
  function offCamera(which, onText) {
    offCams();
    if (!O) return;
    show("off-cam-" + which, true);
    O.scan($("off-video-" + which), onText).then(function (stop) { offStops.push(stop); }, function () {
      show("off-cam-" + which, false);
      if (which === "recv") { $("off-recv-err").textContent = t("off.noCam"); show("off-recv-err", true); }
      else toast(t("off.noCam"));
    });
  }
  function offAnswerIn(text) {
    var p = O && O.parse(text);
    if (!p || p.kind !== "answer" || !sender) { if (p) toast(t("off.notThis")); return; }
    offCams();
    sender.signal(p.sig).then(function (ok) { if (!ok) toast(t("off.notThis")); });
  }
  function offCopy(text) {
    if (!text) return;
    try { navigator.clipboard.writeText(text).then(function () { toast(t("copied")); }, function () {}); } catch (e) {}
  }
  function offWire() {
    if (!O || !$("make-qr")) { if ($("make-qr")) $("make-qr").hidden = true; if ($("off-scan")) $("off-scan").hidden = true; return; }
    $("make-qr").addEventListener("click", function () { startSend(true); });
    $("off-scan-ans").addEventListener("click", function () { offCamera("send", offAnswerIn); });
    $("off-copy").addEventListener("click", function () { offCopy(offSend.text); });
    $("off-paste-send").addEventListener("submit", function (ev) { ev.preventDefault(); offAnswerIn($("off-text-send").value); });
    $("off-scan").addEventListener("click", function () {
      show("off-recv-err", false);
      offCamera("recv", function (text) {
        var p = O.parse(text);
        if (!p || p.kind !== "offer") return;
        offCams();
        startRecv(p.code, null, p.sig);
      });
    });
    $("off-answer-copy").addEventListener("click", function () { offCopy(offRecvText); });
  }
  var offRecvText = "";

  // ---------- 6b. Send through my Dropbox (TRANSFER-1 wave 4) ----------
  function cloudApi() {
    try { var p = shell(), d = p && p.orosSync && p.orosSync.cloudDrop; return d && typeof d.available === "function" && d.available() ? d : null; }
    catch (e) { return null; }
  }
  var CLOUD_OK = "oros-transfer-cloud-ok";
  function cloudShare(on) {
    show("share-code-lab", !on); show("share-code", !on); show("cloud-del", false); show("later-mail", false); show("later-out", false);
    $("share-keep").textContent = t("share.keep");
    if (on) { $("share-link").value = ""; $("share-qr").textContent = ""; $("share-code").textContent = ""; }
  }
  function hhmm(ms) {
    var d = new Date(ms), now = new Date(), o = { hour: "2-digit", minute: "2-digit" };
    if (d.toDateString() !== now.toDateString()) { o.weekday = "short"; o.day = "numeric"; o.month = "short"; }
    try { return d.toLocaleString(locale(), o); }
    catch (e) { return d.toISOString().slice(0, 16).replace("T", " "); }
  }
  // Wave 5: how long the files stay in Dropbox (hours, remembered on this device).
  var HOLD_KEY = "oros-transfer-hold", SHARE_OK = "oros-transfer-share-ok";
  function holdNow() {
    var el = $("hold"), h = el ? +el.value : 4;
    return X && X.okHold ? X.okHold(h) : 4;
  }
  function fillHold() {
    var el = $("hold");
    if (!el || !X || !X.HOLDS) return;
    var keep = 4;
    try { keep = X.okHold(localStorage.getItem(HOLD_KEY) || 4); } catch (e) {}
    el.textContent = "";
    X.HOLDS.forEach(function (h) {
      var op = document.createElement("option");
      op.value = String(h);
      op.textContent = h === X.FOREVER ? t("hold.forever") : h >= 168 && h % 24 === 0 ? t("hold.d", { n: h / 24 }) : t("hold.h", { n: h });
      if (h === keep) op.selected = true;
      el.appendChild(op);
    });
    el.onchange = function () { try { localStorage.setItem(HOLD_KEY, String(holdNow())); } catch (e) {} };
  }
  // ---------- TR-LATER: email the link at a set day and time ----------
  // The files go up now (hold counted from the email's time, cloud.js
  // send({ start })); orOS Mail sends the email from its Outbox
  // (mail/outbox.js: with Mail closed the shell's checker does, while
  // orOS is open). Mail opens with everything filled in and the time on
  // its Send button: nothing is sent without that press (Mail's rule for
  // deep links). Edit or cancel in Mail's Outbox; "Delete now" here
  // removes the files. Nothing new is stored anywhere else.
  var LATER_MIN = 5 * 60000;
  function mailApi() {
    var p = shell();
    try { return p && typeof p.__orosOpenAt === "function" ? p : null; } catch (e) { return null; }
  }
  function laterOn() { var f = $("later-field"), c = $("later-on"); return !!(f && !f.hidden && c && c.checked); }
  function p2(n) { return (n < 10 ? "0" : "") + n; }
  function localInput(ms) { var d = new Date(ms); return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) + "T" + p2(d.getHours()) + ":" + p2(d.getMinutes()); }
  function laterShow() {
    var on = laterOn(), at = $("later-at");
    show("later-box", on);
    var mc = $("make-cloud");
    if (mc) mc.textContent = t(on ? "btn.makeLater" : "btn.makeCloud");
    if (!on || !at) return;
    var now = Date.now();
    at.min = localInput(now + LATER_MIN);
    at.max = localInput(now + (X && X.LATER_MAX || 14 * 86400000));
    if (!at.value) { var d = new Date(now + 86400000); d.setHours(9, 0, 0, 0); at.value = localInput(d.getTime()); }
  }
  // → { to, at, copy } or null (the reason shown under the fields)
  function laterVals() {
    var e = $("later-err"), to = String($("later-to").value || "").trim(), at = new Date($("later-at").value).getTime(), now = Date.now();
    e.textContent = "";
    if (!C.okEmail(to)) { e.textContent = t("later.badTo"); $("later-to").focus(); return null; }
    if (!(at >= now + LATER_MIN - 60000) || at > now + (X && X.LATER_MAX || 14 * 86400000)) { e.textContent = t("later.badAt"); $("later-at").focus(); return null; }
    return { to: to, at: at, copy: !!$("later-copy").checked };
  }
  function laterCompose(lt, url, exp, meta) {
    var p = mailApi();
    if (!p) return;
    var msg = meta && meta.m ? meta.m + "\n\n" : "";
    try {
      p.__orosOpenAt("mail", { compose: {
        to: lt.to, subject: (meta && meta.t ? meta.t : t("later.subj")).slice(0, 300),
        body: (exp ? t("later.body", { msg: msg, link: url, until: when(exp) }) : t("later.bodyKeep", { msg: msg, link: url })).slice(0, 20000),
        sendAt: lt.at, bccSelf: lt.copy
      } });
    } catch (e) {}
  }

  var cloudSend = null;                   // { stop, id, drop } while one runs or waits
  function startCloud() {
    var drop = cloudApi();
    if (!drop || !X || !expanded || !expanded.length || sender || cloudSend) return;
    var lt = null;
    if (laterOn()) { lt = laterVals(); if (!lt) return; }
    var fs = FS(), list = expanded.slice(), manifest = C.buildManifest(list), src = [];
    list.forEach(function (f) { if (C.cleanPath(f.path)) src.push(f); });
    var code = C.newCode(), st = $("send-status"), job = { stop: false, id: "", drop: drop }, meta = metaNow();
    shareNative("", null); show("share-match", false);
    cloudSend = job;
    show("pick", false); show("share", true);
    show("send-again", false); show("send-cancel", true); show("send-prog", true);
    cloudShare(true);
    $("share-keep").textContent = "";
    $("send-detail").textContent = "";
    st.className = "status";
    busy = true; stayAwake(true);
    var blobs = {};
    function read(i, a, b) {
      var f = src[i];
      var p = blobs[i] ? Promise.resolve(blobs[i]) : (f.file ? Promise.resolve(f.file) : fs.read(f.src)).then(function (bl) { blobs = {}; blobs[i] = bl; return bl; });
      return p.then(function (bl) { return bl.slice(a, b).arrayBuffer(); }).then(function (buf) { return new Uint8Array(buf); });
    }
    var need = manifest.reduce(function (n, f) { return n + X.packLen(f.s); }, 0);
    var hold = holdNow(), shared = hold !== 4 || !!lt, okKey = shared ? SHARE_OK : CLOUD_OK;
    show("to-cloud", false);
    show("resign", false);
    var checked = false;
    try { checked = localStorage.getItem(okKey) === "1"; } catch (e) {}
    st.textContent = t(checked ? "cloud.up" : "cloud.check");
    (checked ? Promise.resolve(true) : X.probe(drop, window.fetch.bind(window), shared)).then(function (ok) {
      if (!ok) { var e = new Error("cloudcheck"); e.code = shared ? "sharecheck" : "cloudcheck"; throw e; }
      try { localStorage.setItem(okKey, "1"); } catch (e2) {}
      st.textContent = t("cloud.up");
      return drop.space();
    }).then(function (sp) {
      if (sp && sp.allocated - sp.used < need) { var e = new Error("full"); e.code = "full"; throw e; }
      return X.send({
        code: code, hold: hold, start: lt ? lt.at : 0, files: manifest, meta: meta, bg: bgBytes, read: read, drop: drop, temp: S.temp,
        cancelled: function () { return job.stop; },
        onProgress: function (pr) {
          setProg("send-prog", pr.bytes, pr.total);
          $("send-detail").textContent = t("prog", { a: size(pr.bytes), b: size(pr.total) });
        }
      });
    }).then(function (r) {
      job.id = r.id;
      var url = C.linkFor(code, location.origin).split("#")[0] + "#" + r.frag;
      $("share-link").value = url;
      shareNative(url, meta);
      seedArt(code, function () { artThumb($("share-match").querySelector(".th")); matchText(); show("share-match", !!A); });
      var qr = $("share-qr"), svg = qrSvg(url);
      qr.textContent = "";
      if (svg) qr.appendChild(svg);
      // TR-UNL: exp 0 = the files stay until the person deletes them
      st.textContent = r.exp ? t("cloud.ready", { t: hhmm(r.exp) }) : t("cloud.readyKeep");
      st.className = "status ok";
      $("share-keep").textContent = r.exp ? t("cloud.keep", { t: hhmm(r.exp) }) : t("cloud.keepKeep");
      show("send-cancel", false); show("cloud-del", true); show("send-again", true);
      if (lt) {
        st.textContent = r.exp ? t("later.ready", { when: when(lt.at), t: hhmm(r.exp) }) : t("later.readyKeep", { when: when(lt.at) });
        show("later-mail", true); show("later-out", true);
        $("later-mail").onclick = function () { laterCompose(lt, url, r.exp, meta); };
        laterCompose(lt, url, r.exp, meta);
      }
      busy = false; stayAwake(false);
      record({ dir: "sent", files: manifest, dev: "", mode: "cloud", end: "done" });
      keepLink(r.id, r.exp, manifest, url, need);
      cloudSend = null;
      if (r.exp) setTimeout(function () { if (job.id && !job.gone) drop.remove(job.id).catch(function () {}); }, Math.max(0, r.exp - Date.now() + 10 * 60000));
      $("cloud-del").onclick = function () {
        drop.remove(job.id).then(function () {
          job.gone = true;
          forgetLink(job.id);
          linksShown = false;
          st.textContent = t("cloud.deleted"); st.className = "status";
          $("share-link").value = ""; $("share-qr").textContent = ""; $("share-keep").textContent = "";
          shareNative("", null);
          show("cloud-del", false); show("later-mail", false);
        }, function () { toast(t("err.dropbox")); });
      };
    }).catch(function (e) {
      busy = false; stayAwake(false);
      cloudSend = null;
      var c = e && e.code;
      if (c === "scope") { try { localStorage.removeItem(SHARE_OK); } catch (e3) {} }
      st.textContent = c === "full" ? t("err.full", { s: size(need) }) : c === "cancelled" ? t("err.cancelled") : c === "cloudcheck" ? t("err.cloudcheck") :
        c === "sharecheck" ? t("err.sharecheck") : c === "scope" ? t("err.scope") : c === "io" ? t("err.io") : t("err.dropbox");
      show("resign", c === "scope");
      st.className = "status warn";
      show("send-cancel", false); show("send-again", true); show("send-prog", false);
    });
  }
  // Leftovers in the person's Dropbox older than 4 hours (the app page only).
  function cloudSweep() {
    var drop = cloudApi();
    if (drop && X) X.sweep(drop);
  }
  function sendAgain() {
    sendStopped = true;
    if (sender) { var s0 = sender; sender = null; s0.cancel(); }
    chosen = []; expanded = null;
    if ($("meta-title")) { $("meta-title").value = ""; $("meta-msg").value = ""; }
    show("share-match", false); shareNative("", null);
    artSeed = Math.floor(Math.random() * 4294967296); paintArt(true);
    clearBg();
    show("share", false); show("pick", true); show("to-cloud", false);
    renderChosen(); renderDisk();
  }

  function copyText(v) {
    try { navigator.clipboard.writeText(v).then(function () { toast(t("copied")); }, function () { toast(v); }); }
    catch (e) { toast(v); }
  }
  // ---------- 6c. Links in my Dropbox (TR-UNL) ----------
  // Every folder under /transfer in the person's Dropbox (all devices,
  // every page of the listing), named from this device's list of links
  // where it made them; the others say "Sent from another device" (their
  // names and codes are sealed). Delete asks twice. Only the History tab.
  var linksShown = false, linksBusy = false, linksArmed = "";
  function linkEnd(id) {
    var tt = X.idTime(id);
    return tt === X.FOREVER_T ? 0 : tt + X.LINK_MS;          // the sweep's promise: never past T + 4 h
  }
  function renderLinks(force) {
    var box = $("links-box"), drop = cloudApi();
    if (!box) return;
    box.hidden = !drop || !X;
    if (box.hidden || linksBusy || (linksShown && !force)) return;
    var list = $("links-list"), sum = $("links-sum"), st = $("links-status");
    linksBusy = true;
    st.textContent = t("links.loading"); st.className = "status";
    drop.details().then(function (rows) {
      var mine = {};
      try { C.cleanLinks(JSON.parse(localStorage.getItem(C.LINKS_KEY) || "null"), 1).items.forEach(function (x) { mine[x.id] = x; }); } catch (e) {}
      rows = rows.filter(function (r) { var tt = X.idTime(r.id); return tt && (tt === X.FOREVER_T || tt + X.SWEEP_MS > Date.now()); });
      rows.sort(function (a, b) { return (b.at - a.at) || (a.id < b.id ? -1 : 1); });
      list.textContent = "";
      var total = 0;
      rows.forEach(function (r) {
        total += r.bytes;
        var x = mine[r.id], exp = x ? x.exp : linkEnd(r.id), li = el("li");
        li.appendChild(el("span", "arrow", "\u2191"));
        var body = el("div", "body");
        // a folder without its sealed index is an upload that never finished (no link works): only Delete
        body.appendChild(el("span", "what", !r.done ? t("links.partial") : x && x.what ? x.what : t("links.other")));
        var parts = [];
        if (r.at) parts.push(t("links.made", { when: when(r.at) }));
        parts.push(size(r.bytes));
        parts.push(exp ? t("links.until", { t: hhmm(exp) }) : t("links.keep"));
        body.appendChild(el("span", "meta", parts.join(" \u00b7 ")));
        li.appendChild(body);
        if (x && x.url && r.done) {
          var cp = el("button", "chip small", t("links.copy"));
          cp.type = "button";
          cp.addEventListener("click", function () { copyText(x.url); });
          li.appendChild(cp);
        }
        var del = el("button", "chip small", t("links.del"));
        del.type = "button";
        del.addEventListener("click", function () {
          if (linksArmed !== r.id) { linksArmed = r.id; del.textContent = t("links.sure"); return; }
          linksArmed = ""; del.disabled = true;
          drop.remove(r.id).then(function () {
            forgetLink(r.id);
            if (cloudSend === null && $("share-link") && $("share-link").value && x && x.url === $("share-link").value) {
              $("share-link").value = ""; $("share-qr").textContent = ""; show("cloud-del", false);
            }
            toast(t("links.gone"));
            renderLinks(true);
          }, function () { del.disabled = false; del.textContent = t("links.del"); toast(t("err.dropbox")); });
        });
        li.appendChild(del);
        list.appendChild(li);
      });
      sum.textContent = rows.length === 1 ? t("links.sum1", { s: size(total) }) : t("links.sum", { n: rows.length, s: size(total) });
      sum.hidden = !rows.length;
      st.textContent = rows.length ? "" : t("links.none");
      linksShown = true;
    }, function () {
      st.textContent = t("links.err"); st.className = "status warn";
    }).then(function () { linksBusy = false; });
  }

  // ---------- 7. Receive ----------
  var recvPhoto = false;
  var receiver = null, sink = null, result = null, offerInfo = null, recvHow = "direct", recvDest = "", recvDev = "";
  function recvStatus(text, cls) { var s = $("recv-status"); s.textContent = text; s.className = "status" + (cls ? " " + cls : ""); }
  function resetRecv() {
    show("offer", false); show("recv-prog", false); show("recv-bad", false);
    show("open-files", false); show("save-file", false); show("recv-again", false); show("recv-cancel", true);
    $("recv-detail").textContent = "";
    result = null;
  }
  function startRecv(code, link, sig) {
    if (receiver) return;
    offRecvText = "";
    show("off-answer", false); if ($("off-answer-qr")) $("off-answer-qr").textContent = "";
    resetRecv();
    recvPhoto = false; setPhoto(null);
    seedArt(code);
    showHead(null, "");
    show("code-form", false); show("recv-box", true);
    var dev = "";
    recvHow = "direct"; recvDest = ""; recvDev = "";
    var Engine = link && X ? X.Receiver : E.Transfer;
    if (link) dev = recvDev = "Dropbox";
    receiver = new Engine({
      role: "receiver", code: code, dev: devName(), link: link,
      offline: !!sig,
      onSignal: function (text) {
        offRecvText = O.answerText(text);
        var q = $("off-answer-qr"), sv = qrSvg(offRecvText, "L");
        q.textContent = "";
        q.classList.add("dense");
        if (sv) q.appendChild(sv);
        show("off-answer", true);
      },
      onBg: function (b) { if (receiver) { setPhoto(b.bytes, b.type); recvPhoto = true; } },
      onState: function (p, info) {
        if (info.dev) dev = recvDev = info.dev;
        if (p === "connecting") recvStatus(t("st.connecting"));
        else if (p === "busy") recvStatus(t("st.busy"));
        else if (p === "wait") recvStatus(t("st.wait.recv"));
        else if (p === "linking") recvStatus(t("st.linking", { dev: dev }));
        else if (p === "answer") recvStatus(t("off.answerSt"));
        else if (p === "offer") { show("off-answer", false); showOffer(info, dev); }
        else if (p === "receiving") {
          if (receiver) recvHow = receiver.mode() || recvHow;
          recvStatus(t(recvHow === "relay" ? "st.receivingRelay" : "st.receiving")); busy = true; stayAwake(true);
          if (recvHow === "cloud") show("recv-cancel", true);
        }
        else if (p === "reconnecting") recvStatus(t("st.reconnecting"));
        else if (p === "done") finishRecv(info);
        else if (p === "error") {
          busy = false; stayAwake(false);
          show("off-answer", false);
          recvStatus(sig && info.e === "nodirect" ? t("err.offnodirect") : errText(info.e), "warn");
          if (sink && offerInfo) record({ dir: "recv", files: offerInfo.files, dev: dev, mode: recvHow, dest: recvDest, end: "stopped" });
          if (sink) sink.drop();
          sink = null;
          endRecv();
        }
      },
      onProgress: function (pr) {
        setProg("recv-prog", pr.bytes, pr.total);
        $("recv-detail").textContent = t("prog", { a: size(pr.bytes), b: size(pr.total) });
      }
    }).start();
    if (sig && receiver) receiver.signal(sig).then(function (ok) { if (!ok && receiver) { recvStatus(t("off.notThis"), "warn"); receiver.cancel(); } });
  }
  function endRecv() { receiver = null; show("recv-cancel", false); show("offer", false); show("recv-again", true); }
  // The card's head: the sender's title and message (plain text), else the sizes only
  function showHead(meta, sum) {
    var ti = $("offer-title"), ms = $("offer-msg"), av = $("offer-av");
    if (!ti) return;
    ti.textContent = meta && meta.t ? meta.t : ""; ti.hidden = !(meta && meta.t);
    ms.textContent = meta && meta.m ? meta.m : ""; ms.hidden = !(meta && meta.m);
    av.textContent = meta && meta.t ? initials(meta.t) : "";
    av.classList.toggle("th", recvPhoto && !!A);
    if (recvPhoto && A) artThumb(av);            // D3: the match picture, since the background is the sender's photo
    $("offer-sum").textContent = sum || "";
  }
  function initials(s) {
    var w = String(s).split(/\s+/).filter(function (x) { return /[\p{L}\p{N}]/u.test(x); });
    return w.slice(0, 2).map(function (x) { return Array.from(x.replace(/^[^\p{L}\p{N}]+/u, ""))[0] || ""; }).join("").toUpperCase();
  }
  function showOffer(o, dev) {
    offerInfo = o;
    recvStatus(t("st.offer"));
    show("offer", true);
    show("recv-cancel", false);           // Decline is the way out here
    showHead(o.meta, t(o.files.length === 1 ? "offer.sum1" : "offer.sum", { n: o.files.length, s: size(o.total), dev: dev || "?" }));
    show("offer-relay", o.mode === "relay" || o.mode === "cloud");
    $("offer-relay").textContent = o.mode === "cloud" ? (o.exp ? t("offer.cloud", { t: hhmm(o.exp) }) : t("offer.cloudKeep")) : t("offer.relay");
    var list = $("offer-list");
    list.textContent = "";
    o.files.slice(0, SHOW_MAX).forEach(function (f) {
      var li = el("li");
      li.appendChild(badge(f.p, false));
      li.appendChild(el("span", "name", f.p));
      li.appendChild(el("span", "dim", size(f.s)));
      list.appendChild(li);
    });
    if (o.files.length > SHOW_MAX) list.appendChild(el("li", "dim", t("offer.more", { n: o.files.length - SHOW_MAX })));
    var disk = $("dest-disk"), dev2 = $("dest-dev"), why = $("dest-disk-why");
    disk.closest(".opt").hidden = PAGE === "receive";        // outside orOS there is no disk: one clear choice
    var diskOk = !!FS() && o.biggest <= C.DISK_MAX;
    disk.disabled = !diskOk;
    why.hidden = diskOk || PAGE === "receive";
    why.textContent = !FS() ? t("dest.noDisk") : t("dest.tooBig", { s: size(C.DISK_MAX) });
    $("dest-dev-txt").textContent = o.files.length > 1 ? t("dest.deviceZip") : t("dest.device");
    (diskOk ? disk : dev2).checked = true;
    checkSpace();
  }
  function destValue() { return $("dest-disk").checked ? "disk" : "device"; }
  function checkSpace() {
    var o = offerInfo, warn = $("space-warn"), acc = $("accept");
    if (!o) return;
    acc.disabled = false;
    warn.hidden = true;
    if (!S.canScratch() && o.total > C.MEM_MAX) {
      warn.textContent = t("err.mem", { s: size(C.MEM_MAX) });
      warn.hidden = false; acc.disabled = true;
      return;
    }
    // disk: the scratch copy and the disk copy of one file exist at once
    var need = o.total + (destValue() === "disk" ? o.biggest : 0);
    S.freeBytes().then(function (free) {
      if (free === null || free >= need || offerInfo !== o) return;
      warn.textContent = t("space.low", { s: size(free), t: size(need) });
      warn.hidden = false;
      acc.disabled = true;
    });
  }
  function accept() {
    if (!receiver || !offerInfo) return;
    var dest = destValue();
    recvDest = dest;
    sink = S.sink({ dest: dest, files: offerInfo.files, fs: FS(), zipName: "orOS Transfer " + new Date().toISOString().slice(0, 10) + ".zip" });
    show("offer", false);
    show("recv-cancel", true);
    receiver.accept(sink);
  }
  function finishRecv(info) {
    var bad = info.bad || [], files = offerInfo ? offerInfo.files : [];
    var s = sink;
    if (!s) { endRecv(); return; }
    s.finish().then(function (r) {
      busy = false; stayAwake(false);
      result = r;
      record({ dir: "recv", files: files, dev: recvDev, bad: bad, mode: recvHow, dest: r.kind === "disk" ? "disk" : "device", folder: r.kind === "disk" ? r.folder : "", end: "done" });
      var badNames = bad.slice(0, 5).map(function (i) { return files[i] ? files[i].p : "?"; }).join(", ");
      if (bad.length) {
        $("recv-bad").textContent = t(r.kind === "file" && files.length > 1 ? "st.someBadZip" : "st.someBad", { n: bad.length, names: badNames });
        show("recv-bad", true);
      }
      if (r.kind === "disk") {
        recvStatus(t("st.done.disk", { f: r.folder.slice(ROOT.length + 1) }), "ok");
        show("open-files", true);
        s.drop();
        sink = null;
      } else if (r.file && !(files.length === 1 && bad.length)) {
        recvStatus(t("st.done.file"), "ok");
        show("save-file", true);
      } else {
        recvStatus(t("st.someBad", { n: bad.length, names: badNames }), "warn");
        s.drop(); sink = null;
      }
      endRecv();
      show("recv-cancel", false);
    }, function () {
      busy = false; stayAwake(false);
      recvStatus(t("err.io"), "warn");
      s.drop(); sink = null;
      endRecv();
    });
  }
  function saveResult() {
    var d = dialogs();
    if (!result || !result.file || !d) return;
    d.saveFile({ blob: result.file, filename: result.name, mime: result.file.type || "application/octet-stream" }).then(function (r) {
      if (!r || !r.ok) return;
      recvStatus(t("st.saved"), "ok");
      show("save-file", false);
      // a download may still be reading the file: drop the scratch copy later
      var s = sink; sink = null;
      setTimeout(function () { if (s) s.drop(); }, 120000);
    });
  }
  function openInFiles() {
    try {
      var p = shell();
      if (p && result && result.folder && typeof p.__orosOpenAt === "function") p.__orosOpenAt("files", { path: result.folder, dir: true });
    } catch (e) {}
  }
  function recvAgain() {
    if (sink) { sink.drop(); sink = null; }
    resetRecv();
    recvPhoto = false; setPhoto(null);
    showHead(null, "");
    show("recv-box", false); show("code-form", true);
    $("code-in").value = "";
    if (PAGE === "receive") try { history.replaceState(null, "", location.pathname); } catch (e) {}
  }

  // ---------- 7b. History (synced slice "transfer") ----------
  // Only the orOS app keeps one; the receive page outside orOS does not.
  var hist = { ver: 1, items: [], tombs: {} };
  function syncApi() {
    try { return (window.parent && window.parent !== window && window.parent.orosSync) || null; } catch (e) { return null; }
  }
  var suppress = false;
  function loadHist() {
    try { hist = C.mergeHistory(JSON.parse(localStorage.getItem(C.HIST_KEY) || "null"), null); } catch (e) { hist = C.mergeHistory(null, null); }
  }
  function saveHist() {
    try { localStorage.setItem(C.HIST_KEY, JSON.stringify(hist)); } catch (e) { return; }
    var api = syncApi();
    if (!suppress && api && typeof api.markDirty === "function") try { api.markDirty(); } catch (e) {}
  }
  // Device-local list of links waiting in this device's Dropbox, for
  // Today ("Signing link ends" style rows; core.js cleanLinks).
  function keepLink(id, exp, files, url, bytes) {
    if (PAGE !== "app") return;
    try {
      var item = C.historyItem({ dir: "sent", files: files || [] });
      var cur = JSON.parse(localStorage.getItem(C.LINKS_KEY) || "null");
      localStorage.setItem(C.LINKS_KEY, JSON.stringify(C.addLink(cur, { id: id, exp: exp, what: item ? item.what : "", n: item ? item.n : 0,
        at: Date.now(), bytes: bytes || 0, url: url || "" })));
    } catch (e) {}
    linksShown = false;
  }
  function forgetLink(id) {
    try {
      var cur = JSON.parse(localStorage.getItem(C.LINKS_KEY) || "null");
      var next = C.dropLink(cur, id);
      if (next.items.length) localStorage.setItem(C.LINKS_KEY, JSON.stringify(next));
      else localStorage.removeItem(C.LINKS_KEY);
    } catch (e) {}
  }
  function record(o) {
    if (PAGE !== "app") return;
    var item = C.historyItem(o);
    if (!item) return;
    hist = C.mergeHistory(hist, { items: [item] });
    saveHist();
    renderHist();
    var root = shell();
    // BR-EV-2: files that arrived HERE are an Automations signal
    // (transfer.received, key transfer:<history item>, text "what · from").
    if (root && o.dir === "recv" && o.end === "done" && root.orosEvents && typeof root.orosEvents.emit === "function") {
      var said = item.what + (item.dev ? " \u00b7 " + item.dev : "");
      setTimeout(function () { try { root.orosEvents.emit("transfer.received", "transfer:" + item.id, said); } catch (e) {} }, 0);
    }
    if (root && o.end === "done" && document.hidden) {
      try { if (root.orosNotifs && typeof root.orosNotifs.transient === "function") root.orosNotifs.transient({ ns: APP_ID, title: t(o.dir === "recv" ? "note.recv" : "note.sent", { what: item.what }) }); } catch (e) {}
    }
  }
  function sliceGet() { return C.mergeHistory(hist, hist); }      // canonical (R26)
  function sliceSet(incoming) {
    if (!incoming || typeof incoming !== "object" || !Array.isArray(incoming.items)) return;
    var before = JSON.stringify(hist);
    suppress = true;                                             // R6: a pull never marks dirty
    try { hist = C.mergeHistory(incoming, incoming); saveHist(); } finally { suppress = false; }
    if (JSON.stringify(hist) !== before) renderHist();
  }
  function registerSync() {
    var api = syncApi();
    if (!api || typeof api.registerSlice !== "function") return;
    try { api.registerSlice(APP_ID, sliceGet, sliceSet, C.HIST_KEY, C.mergeHistory); } catch (e) {}
  }
  function when(ms) {
    try { return new Date(ms).toLocaleString(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }
    catch (e) { return new Date(ms).toISOString().slice(0, 16).replace("T", " "); }
  }
  function renderHist() {
    var list = $("hist-list");
    if (!list) return;
    list.textContent = "";
    hist.items.forEach(function (x) {
      var li = el("li");
      li.appendChild(el("span", "arrow", x.dir === "recv" ? "↓" : "↑"));
      var body = el("div", "body");
      body.appendChild(el("span", "what", x.what || "—"));
      var parts = [when(x.at), t(x.dir === "recv" ? "hist.recv" : "hist.sent", { dev: x.dev || t("hist.someone") }),
        x.n === 1 ? t("hist.one", { s: size(x.bytes) }) : t("hist.sum", { n: x.n, s: size(x.bytes) })];
      if (x.mode === "relay") parts.push(t("hist.relay"));
      else if (x.mode === "cloud") parts.push(t("hist.cloud"));
      if (x.dir === "recv" && x.dest) parts.push(t(x.dest === "disk" ? "hist.disk" : "hist.device"));
      body.appendChild(el("span", "meta", parts.join(" · ")));
      if (x.end === "stopped") body.appendChild(el("span", "meta warn", t("hist.stopped")));
      else if (x.bad) body.appendChild(el("span", "meta warn", t("hist.bad", { n: x.bad })));
      li.appendChild(body);
      if (x.folder && FS()) {
        var b = el("button", "chip small", t("hist.open"));
        b.type = "button";
        b.addEventListener("click", function () {
          try { var p = shell(); if (p && typeof p.__orosOpenAt === "function") p.__orosOpenAt("files", { path: x.folder, dir: true }); } catch (e) {}
        });
        li.appendChild(b);
      }
      list.appendChild(li);
    });
    show("hist-empty", !hist.items.length);
    show("hist-clear", hist.items.length > 0);
  }
  var clearArmed = 0;
  function clearHist() {
    var b = $("hist-clear");
    if (!clearArmed) {
      b.textContent = t("hist.sure");
      clearArmed = setTimeout(function () { clearArmed = 0; b.textContent = t("hist.clear"); }, 4000);
      return;
    }
    clearTimeout(clearArmed); clearArmed = 0;
    b.textContent = t("hist.clear");
    var now = Date.now(), tombs = {};
    hist.items.forEach(function (x) { tombs[x.id] = now; });
    hist = C.mergeHistory(hist, { tombs: tombs });
    saveHist();
    renderHist();
  }

  // ---------- 7b. Nearby (ΑΥΤ-7): LocalSend devices through orOS Bridge ----------
  // The shell's window.orosNearby (transfer/nearby.js) holds the bridge
  // connection, asks about incoming transfers and saves them; this tab
  // turns it on, lists devices and sends the files chosen in Send.
  var nearSend = null, nearOff = null, nearList = [], nearAsked = false;
  function NB() { try { var p = shell(); return (p && p.orosNearby) || null; } catch (e) { return null; } }
  function PH() { try { var p = shell(); return p && p.orosPhone && p.orosPhone.canNear && p.orosPhone.canNear() ? p.orosPhone : null; } catch (e) { return null; } }
  function nearStatus() {
    var nb = NB(), st = nb ? (nb.on() ? nb.status() : "off") : "web";
    if (st === "off" && nb && nb.on()) st = "nobridge";
    if (PH()) { nb = null; st = "phone"; }      // the orOS Android app: its own screen (NEAR-A)
    show("near-phone", st === "phone");
    $("near-status").textContent = t("near.st." + st);
    $("near-status").classList.toggle("warn", st === "nobridge" || st === "old" || st === "busy");
    show("near-get", st === "nobridge" || st === "old");
    show("near-pair", st === "pair");
    if (st === "pair" && !nearAsked) { nearAsked = true; nb.pair().catch(function () { nearAsked = false; }); }   // the bridge window shows a code
    show("near-on-row", !!nb);
    $("near-on").checked = !!(nb && nb.on());
    var a = nb && st === "ok" ? nb.alias() : "";
    $("near-alias").textContent = a ? t("near.alias", { a: a }) : "";
    show("near-alias", !!a);
    show("near-dev-box", st === "ok");
    nearRecv();
  }
  function nearWhat() {
    var all = expanded || [], total = all.reduce(function (n, f) { return n + f.size; }, 0);
    $("near-what").textContent = all.length
      ? t("near.what", { what: t(all.length === 1 ? "send.sum1" : "send.sum", { n: all.length, s: size(total) }) })
      : t("near.choose");
  }
  function nearDevs() {
    var nb = NB(), ul = $("near-devs");
    nearWhat();
    ul.textContent = "";
    nearList = nb ? nb.known() : [];
    show("near-none", !nearList.length);
    nearList.forEach(function (d) {
      var li = el("li");
      var nm = el("span", "name", d.alias);
      nm.appendChild(el("span", "dev-t", d.model || d.type));
      li.appendChild(nm);
      var b = el("button", "chip pri", t("near.send"));
      b.type = "button";
      b.disabled = !expanded || !expanded.length || !!nearSend;
      b.setAttribute("aria-label", t("near.send") + " · " + d.alias);
      b.addEventListener("click", function () { nearGo(d); });
      li.appendChild(b);
      ul.appendChild(li);
    });
  }
  function nearRecv() {
    var nb = NB(), list = nb ? nb.received() : [], ul = $("near-recv");
    ul.textContent = "";
    show("near-recv-box", list.length > 0);
    list.slice(0, 30).forEach(function (f) {
      var li = el("li");
      var nm = el("span", "name", f.name);
      nm.appendChild(el("span", "dev-t", size(f.size) + (f.from ? " · " + t("near.from", { dev: f.from }) : "")));
      li.appendChild(nm);
      ul.appendChild(li);
    });
  }
  function nearLook(full) {
    var nb = NB();
    if (!nb || nb.status() !== "ok") { nearStatus(); return; }
    nb.devices(full).then(nearDevs, nearStatus);
  }
  function nearOpen() {
    var nb = PH() ? null : NB();
    if (nb && !nearOff) nearOff = nb.onChange(function (what) {
      if (what === "status") { nearStatus(); if (NB().status() === "ok") nearLook(false); }
      else if (what === "state") { nearStatus(); nearDevs(); }
      else if (what === "received") nearRecv();
    });
    nearStatus();
    if (nb && nb.on()) nb.connect().then(function () { nearStatus(); nearLook(true); });
    nearDevs();
  }
  function nearGo(d) {
    var nb = NB(), list = (expanded || []).slice(), fs = FS();
    if (!nb || !list.length || nearSend) return;
    var items = list.map(function (f) {
      return { name: f.path, size: f.size, type: f.file ? f.file.type : "",
               blob: function () { return f.file ? Promise.resolve(f.file) : fs.read(f.src); } };
    });
    var total = list.reduce(function (n, f) { return n + f.size; }, 0);
    nearSend = { dev: d, id: 0 };
    show("near-prog", true);
    $("near-bar").value = 0;
    $("near-prog-t").textContent = t("near.asking", { dev: d.alias });
    nearDevs();
    var pin = $("near-pin").value.trim();
    nb.send(d.id, items, {
      pin: pin,
      onStart: function (id) { if (nearSend) nearSend.id = id; },
      onProgress: function (p) {
        $("near-bar").value = total ? p.sent / total : 1;
        $("near-prog-t").textContent = t("near.sending", { p: size(p.sent) + " / " + size(total), dev: d.alias });
      }
    }).then(function (r) {
      var sent = r.sent ? r.sent.length : 0;
      if (r.state === "done" && sent) {
        toast(sent === list.length ? t("near.sent", { dev: d.alias }) : t("near.sentSome", { n: sent, m: list.length, dev: d.alias }));
        record({ dir: "sent", files: C.buildManifest(list), dev: d.alias, bad: r.failed || [], mode: "direct", end: "done" });
        return;
      }
      if (r.state === "declined") { toast(t("near.declined", { dev: d.alias })); return; }
      var code = ["pin", "busy", "fingerprint", "unreachable"].indexOf(r.code) >= 0 ? r.code : "other";
      if (code === "pin") show("near-pin-field", true);
      toast(t("near.fail." + code, { dev: d.alias }));
    }, function (e) {
      var c = e && e.code;
      toast(t(c === "nobridge" || c === "old" || c === "pair" ? "near.st." + c : "near.fail.other", { dev: d.alias }));
    }).then(function () {
      nearSend = null;
      show("near-prog", false);
      nearStatus();
      nearDevs();
    });
  }
  function nearWire() {
    $("tab-near").addEventListener("click", function () { tab("near"); });
    $("near-phone-go").addEventListener("click", function () { var ph = PH(); if (ph) ph.near(); });
    $("near-on").addEventListener("change", function () {
      var nb = NB();
      if (!nb) return;
      nb.setOn($("near-on").checked).then(function () { nearStatus(); if (nb.status() === "ok") nearLook(true); }, nearStatus);
      nearStatus();
    });
    $("near-pair").addEventListener("submit", function (ev) {
      ev.preventDefault();
      var nb = NB();
      if (!nb) return;
      nb.sendCode($("near-code").value).then(function () { $("near-code").value = ""; nearStatus(); nearLook(true); },
        function () { toast(t("near.badCode")); nearAsked = false; nearStatus(); });
    });
    $("near-refresh").addEventListener("click", function () { nearLook(true); });
    $("near-stop").addEventListener("click", function () {
      var nb = NB();
      if (nb && nearSend && nearSend.id) nb.cancel(nearSend.id).catch(function () {});
    });
  }

  // ---------- 8. Tabs, wiring, deep links ----------
  function tab(which) {
    ["send", "recv", "near", "hist"].forEach(function (k) {
      var b = $("tab-" + k), on = k === which;
      if (!b) return;
      b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on));
      show(k, on);
    });
    if (which === "hist") renderLinks(false);
    if (which === "near") nearOpen();
    if (typeof offCams === "function" && which !== "send" && which !== "recv") offCams();
  }
  function codeFromHash(h) {
    if (/^#d=/.test(String(h || ""))) return "";
    var m = /^#(?:r=)?(.+)$/.exec(String(h || ""));
    return m ? C.normCode(decodeURIComponent(m[1])) : "";
  }
  // "#d=CODE.LINK" (through Dropbox) → { code, link }; "#CODE" / "#r=CODE" → { code }
  function hashTarget(h) {
    var c = X && X.parseFragment(h);
    if (c) return c;
    var code = codeFromHash(h);
    return code ? { code: code } : null;
  }
  function wire() {
    if ($("tab-send")) {
      $("tab-send").addEventListener("click", function () { tab("send"); });
      $("tab-recv").addEventListener("click", function () { tab("recv"); });
      $("tab-hist").addEventListener("click", function () { tab("hist"); });
      if ($("tab-near")) nearWire();
      $("hist-clear").addEventListener("click", clearHist);
      if ($("links-refresh")) $("links-refresh").addEventListener("click", function () { renderLinks(true); });
      if ($("to-cloud")) $("to-cloud").addEventListener("click", function () {
        sendStopped = true;                                    // the direct link closes; the same files go through Dropbox
        if (sender) { var s0 = sender; sender = null; s0.cancel(); }
        if (!cloudSend) startCloud();
      });
      $("add-local").addEventListener("click", addLocal);
      $("add-big").addEventListener("click", function () { if (FS()) openDisk(); else addLocal(); });
      $("bg-pick").addEventListener("click", function () { $("bg-file").click(); });
      $("bg-disk").addEventListener("click", function () { openDisk("pic"); });
      show("bg-disk", !!FS());
      $("bg-file").addEventListener("change", function () { var f = this.files && this.files[0]; if (f) pickBg(f); });
      $("bg-clear").addEventListener("click", clearBg);
      $("open-disk").addEventListener("click", openDisk);
      $("disk-done").addEventListener("click", closeDisk);
      var dz = $("drop");
      ["dragenter", "dragover"].forEach(function (k) {
        document.addEventListener(k, function (ev) {
          if (!ev.dataTransfer || [].indexOf.call(ev.dataTransfer.types || [], "Files") < 0 || $("pick").hidden) return;
          ev.preventDefault(); dz.classList.add("over");
        });
      });
      ["dragleave", "drop"].forEach(function (k) {
        document.addEventListener(k, function (ev) {
          if (k === "dragleave" && ev.relatedTarget) return;
          dz.classList.remove("over");
          if (k === "drop" && ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length && !$("pick").hidden) { ev.preventDefault(); addFiles(ev.dataTransfer.files); }
        });
      });
      $("make-link").addEventListener("click", startSend);
      offWire();
      $("make-cloud").addEventListener("click", startCloud);
      if ($("later-on")) $("later-on").addEventListener("change", laterShow);
      if ($("later-out")) $("later-out").addEventListener("click", function () {
        var p = mailApi();
        try { if (p) p.__orosOpenAt("mail", { outbox: true }); } catch (e) {}
      });
      fillHold();
      if ($("resign")) $("resign").addEventListener("click", function () {
        try { var p = shell(); if (p && p.orosSync && p.orosSync.connect) p.orosSync.connect(); } catch (e) {}
      });
      $("send-cancel").addEventListener("click", cancelSend);
      $("send-again").addEventListener("click", sendAgain);
      $("copy-link").addEventListener("click", function () {
        var v = $("share-link").value;
        try { navigator.clipboard.writeText(v).then(function () { toast(t("copied")); }, function () { $("share-link").select(); }); }
        catch (e) { $("share-link").select(); }
      });
    }
    $("code-form").addEventListener("submit", function (ev) {
      ev.preventDefault();
      var off = O && O.parse($("code-in").value);
      if (off && off.kind === "offer") { startRecv(off.code, null, off.sig); return; }
      var c = C.normCode($("code-in").value);
      if (!c) { toast(t("recv.badCode")); return; }
      startRecv(c);
    });
    [].forEach.call(document.querySelectorAll('input[name="dest"]'), function (r) { r.addEventListener("change", checkSpace); });
    $("accept").addEventListener("click", accept);
    $("decline").addEventListener("click", function () { if (receiver) receiver.decline(); });
    $("recv-cancel").addEventListener("click", function () { if (receiver) receiver.cancel(); else recvAgain(); });
    $("save-file").addEventListener("click", saveResult);
    $("open-files").addEventListener("click", openInFiles);
    $("recv-again").addEventListener("click", recvAgain);
    var into = $("into-oros");
    if (into) {
      var known = false;
      try { known = localStorage.getItem("oros-lang") !== null; } catch (e) {}
      into.hidden = true;
      into.textContent = t("into.oros");
      into.addEventListener("click", function (ev) {
        ev.preventDefault();
        var ht = hashTarget(location.hash), c = (ht && ht.code) || C.normCode($("code-in").value);
        if (receiver) receiver.cancel();
        location.href = "../?open=transfer&app-at=" + encodeURIComponent(ht && ht.link ? location.hash : "#r=" + (c ? C.fmtCode(c) : ""));
      });
      into.dataset.known = known ? "1" : "";
    }
  }
  // Files hands over disk paths to send: { send: ["/internal/…", …] }
  function takeSend(paths) {
    var fs = FS();
    if (!fs || !$("disk") || sender) return;
    tab("send");
    if (!$("share").hidden) { chosen = []; expanded = null; show("share", false); show("pick", true); }   // a finished send: start a new list
    var q = Promise.resolve(fs.ready && fs.ready()).catch(function () {});
    paths.slice(0, 500).forEach(function (p) {
      p = String(p || "").replace(/\/+$/, "");
      if (p.indexOf(ROOT + "/") !== 0 || /(^|\/)\.\.?(\/|$)/.test(p.slice(ROOT.length + 1))) return;
      var key = "d:" + p;
      if (isChosen(key)) return;
      q = q.then(function () { return fs.stat(p); }).then(function (st) {
        if (st && !isChosen(key)) chosen.push({ key: key, kind: "disk", path: p, dir: !!st.dir, name: p.slice(p.lastIndexOf("/") + 1) });
      }, function () {});
    });
    q.then(function () {
      var first = chosen.length ? chosen[chosen.length - 1].path : "";
      if (first) cwd = first.slice(0, first.lastIndexOf("/")) || ROOT;
      renderChosen(); renderDisk();
    });
  }
  // A link or another app hands over a code: { receive: code }
  // Files shared with the single app / opened with it (fileopen.js
  // deliverAll, BR-FO-4 tokens): { openFiles: [{ token }] } or one
  // { openFile: { token } }; they join the Send list, nothing goes
  // before Create link. { tab: "send" }: the icon shortcut "Send files".
  function takeHanded(list) {
    var p = null;
    try { p = window.parent; } catch (e) { p = null; }
    if (!p || p === window || typeof p.__orosTakeFile !== "function") return;
    var files = [];
    list.slice(0, 10).forEach(function (o) {
      if (!o || typeof o.token !== "string") return;
      var f = null;
      try { f = p.__orosTakeFile(o.token.slice(0, 200)); } catch (e) { f = null; }
      if (f && typeof f.size === "number") files.push(f);
    });
    if (!files.length || sender) return;
    tab("send");
    if (!$("share").hidden) { chosen = []; expanded = null; show("share", false); show("pick", true); }
    addFiles(files);
  }
  window.__orosOpenAt = function (target) {
    if (target && Array.isArray(target.send)) { takeSend(target.send); return; }
    if (target && Array.isArray(target.openFiles)) { takeHanded(target.openFiles); return; }
    if (target && target.openFile && typeof target.openFile === "object") { takeHanded([target.openFile]); return; }
    if (target && target.tab === "send") { if ($("tab-send")) tab("send"); return; }
    if (target && target.tab === "hist") { if ($("tab-hist")) tab("hist"); return; }
    if (target && target.tab === "near") { if ($("tab-near")) tab("near"); return; }
    var c = target && typeof target.receive === "string" ? C.normCode(target.receive) : "";
    var link = target && X && X.okLink(target.link) ? target.link : "";
    if (!c) return;
    if ($("tab-recv")) tab("recv");
    $("code-in").value = link ? "" : C.fmtCode(c);
    startRecv(c, link);
  };
  function takePending() {
    var ht = hashTarget(location.hash);
    if (ht) {
      if ($("tab-recv")) tab("recv");
      $("code-in").value = ht.link ? "" : C.fmtCode(ht.code);
      var into = $("into-oros");
      if (into && into.dataset.known) into.hidden = false;
      startRecv(ht.code, ht.link);
      return;
    }
    try {
      var p = window.parent;
      if (p && p !== window && typeof p.__orosTakeTarget === "function") {
        var pending = p.__orosTakeTarget(APP_ID);
        if (pending) window.__orosOpenAt(pending);
      }
    } catch (e) { /* standalone */ }
  }

  // ---------- 9. Boot ----------
  function boot() {
    if (NAV_LANG && I18N && LANG !== "el") I18N.ensure(LANG, APP_ID, function () { useTable(); applyI18n(); });
    applyI18n();
    wire();
    inheritPalette();
    watchPalette();
    paintArt(true);
    if ($("disk")) { renderDisk(); renderChosen(); loadHist(); renderHist(); registerSync(); }
    S.sweep();
    if (PAGE === "app") setTimeout(cloudSweep, 3000);
    takePending();
    window.addEventListener("hashchange", function () {
      var ht = hashTarget(location.hash);
      if (ht && !receiver) { $("code-in").value = ht.link ? "" : C.fmtCode(ht.code); startRecv(ht.code, ht.link); }
    });
  }
  boot();
})();
