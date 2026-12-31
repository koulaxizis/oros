// ============================================================
// orOS Automations — the app inside the shell frame (wave A1)
// The rules live in the shell (automations/host.js owns the synced
// slice and runs them on the clock): this page reads and saves them
// through window.parent.orosAutomations (R8, guarded). Opened with
// ?standalone the page keeps its rules in localStorage only and says
// that they run only inside orOS.
// User text goes in with textContent, never innerHTML.
// ============================================================
(function () {
  "use strict";

  (function () {
    var m = (document.currentScript && document.currentScript.src || "").match(/[?&]v=([^&#]+)/);
    console.log("automations/app.js v" + (m ? m[1] : "?") + " boot");
  })();

  var APP_ID = "automations";
  var STORAGE_KEY = "oros-automations-data";
  var C = window.OrosAutoCore;

  // ---------- 1. Language ----------
  var STR = {
    en: {
      "app.name": "Automations",
      "btn.new": "New rule", "btn.templates": "Ready-made", "btn.close": "Close", "btn.cancel": "Cancel",
      "btn.save": "Save", "btn.del": "Delete", "btn.test": "Try it now", "btn.addAct": "Add step",
      "btn.remove": "Remove step", "btn.do": "Open in {app}", "btn.use": "Use",
      "standalone": "Opened outside orOS: rules are saved, but they run only inside orOS.",
      "sec.rules": "My rules", "sec.log": "Recent runs on this device",
      "cr.title": "Claude's routines", "cr.hint": "Routines that run in Claude on their own schedule and report here after every run. Pause one or ask for an extra run: Claude reads your choice before each run. An extra run starts with Claude's daily check (around 19:00); for one right away, press Run in the Claude app.",
      "cr.none": "No routine has reported yet.", "cr.last": "Last run {when}", "cr.next": "next {when}",
      "cr.s.ok": "OK", "cr.s.failed": "Failed", "cr.s.late": "Late", "cr.s.paused": "Paused", "cr.s.asked": "Extra run asked", "cr.s.new": "No run yet",
      "cr.o.clean": "nothing found", "cr.o.findings": "found something", "cr.o.failed": "failed", "cr.o.stopped": "stopped",
      "cr.o.paused": "paused", "cr.o.skipped": "skipped",
      "cr.pause": "Pause", "cr.resume": "Resume", "cr.ask": "Ask for a run", "cr.unask": "Cancel the run",
      "cr.report": "Result", "cr.thread": "In Claude", "cr.saved": "Saved. Claude reads it before its next run.",
      "cr.err": "Could not save on the orOS disk. Try again.", "cr.aria": "{name}: {state}",
      "gate.tag": "From Claude", "gate.all": "Turn on Claude's rules ({n})", "gate.done": "{n} rules turned on.",
      "start.title": "First steps", "start.text": "Here are three example rules, all off. Open one to see how it reads: when something happens, what orOS does. Turn it on, change it to suit you, or delete it, and make your own with New rule.", "start.tag": "Example, off",
      "empty": "No rules yet. A rule says when something happens and what orOS does then. Start from a ready-made one or make your own.",
      "log.empty": "Nothing has run yet.",
      "tpl.title": "Ready-made rules", "tpl.hint": "Pick one: you can change it before you save it.",
      "ed.title": "Rule", "ed.new": "New rule",
      "f.name": "Name", "f.name.ph": "For example: Monday plan", "f.when": "When", "f.days": "Days",
      "f.md": "Day of the month", "f.date": "Date", "f.at": "Time", "f.do": "Then", "f.addAct": "Add a step",
      "f.on": "On",
      "w.day": "Every day or on some days", "w.month": "Every month", "w.year": "Every year", "w.once": "Once",
      "w.open": "When orOS opens (once a day)", "md.last": "The last day",
      "f.nth": "Which day", "f.wdn": "Day of the week", "nth.date": "A date (1st, 2nd …)",
      "nth.pick.1": "The first", "nth.pick.2": "The second", "nth.pick.3": "The third", "nth.pick.4": "The fourth", "nth.pick.-1": "The last",
      "f.dir": "Only from this folder (optional)", "f.dirHint": "e.g. C:\\Users\\…\\Documents\\Invoices",
      "w.manual": "Only when I tap Run", "btn.run": "Run", "btn.runAria": "Run {name} now", "ev.aheadPick": "Some days before an event in Calendar",
      "f.days": "Days before", "err.days": "Days: from 1 to {n}.", "f.daysOpen": "Days still open", "ev.openPick": "A task still open some days later in To-Do",
      "f.daysWait": "Days without a reply", "ev.noreplyPick": "An e-mail I sent has no reply after some days", "f.att": "Only with an attachment",
      "w.notice": "When an app posts a notice", "w.event": "When something happens",
      "f.app": "App", "f.anyApp": "Any app", "f.ev": "What", "f.word": "Only when it says (optional)",
      "f.if": "Only on these days and hours (optional)", "f.from": "From", "f.to": "Until",
      "ed.text": "{text} becomes the notice's or the task's text.",
      "ed.safe": "A notice shows by itself. Every other step opens its app filled in, and nothing is saved there until you save it.",
      "ed.ph": "In texts, {date}, {weekday}, {month} and {year} become the day of the run.",
      "a.notify": "Show a notice", "a.todo": "Add tasks to To-Do", "a.event": "Add an event to Calendar",
      "a.note": "Write a note", "a.mail": "Write an e-mail", "a.budget": "Add to Budget", "a.open": "Open an app",
      "a.timer": "Start a timer", "a.ask": "Ask the Assistant", "a.routine": "Run an Assistant routine",
      "x.routine": "Routine", "x.noRoutine": "Make a routine in the Assistant first.",
      "x.routineHint": "Runs by itself on the device that sends the notice, only reading; the report goes to the routine's conversation.", "a.track": "Timesheet timer",
      "x.trackDo": "Do", "x.trackStart": "Start a timer", "x.trackStop": "Stop the running timer", "x.project": "Project (name, optional)",
      "a.push": "Push to my phone (ntfy, Gotify)", "a.hook": "Send to a webhook (n8n, Home Assistant…)",
      "x.svc": "Service", "x.url": "Address (https)", "x.urlHintPush": "ntfy: https://ntfy.sh/your-secret-topic · Gotify: https://your-server/message?token=…",
      "x.urlHintHook": "Your webhook's address, for example Home Assistant https://…/api/webhook/<id> or n8n. The server must accept requests from orOS (CORS).",
      "x.allow": "Let this rule send this to {host} by itself", "x.sends": "What it sends:", "x.notAllowed": "Not sent until you tick it.",
      "log.outErr": "Push or webhook not delivered",
      "wh.title": "Incoming webhook", "wh.hint": "An address other services (n8n, Home Assistant, a form) can post a small JSON to. A rule with \u201cWhen a webhook arrives\u201d then runs on this device.",
      "wh.url": "Your address (keep it secret)", "wh.copy": "Copy address", "wh.rot": "New address", "wh.off": "Turn off", "wh.start": "Turn on",
      "wh.privacy": "What arrives is encrypted on the relay to a key only this device has, kept until this device picks it up, and never logged. The relay sees it in plain text as it arrives.",
      "wh.exp": "Renewed by itself while orOS is used; it stops after 30 days without orOS on this device.", "wh.until": "Without orOS on this device it stops on {date}.", "wh.lost": "The last address expired on {date}. Turn it on again and give the new address to the services that call it.", "wh.copied": "Address copied",
      "wh.rotAsk": "The old address stops working at once and anything waiting is deleted. Make a new one?",
      "wh.err": "The relay could not be reached. Try again later.",
      "wh.gh": "GitHub secret", "wh.ghOff": "Remove GitHub secret", "wh.ghKey": "GitHub secret (paste it in the webhook's Secret field)",
      "wh.ghOn": "GitHub: only posts signed with this device's secret are accepted.", "wh.ghNone": "GitHub: make a secret here to accept GitHub's signed webhooks.",
      "wh.ghCopied": "Secret copied. Paste it in GitHub's webhook Secret field, with Content type application/json.", "wh.ghAsk": "GitHub webhooks signed with the old secret stop working until you paste the new one. Make a new secret?",
      "x.text": "Text", "x.items": "Tasks, one per line", "x.newList": "In a new list named (optional)",
      "x.title": "Title", "x.off": "Days after the run", "x.start": "Start time (optional)", "x.to": "To (optional)",
      "x.subject": "Subject", "x.body": "Message", "x.kind": "Kind", "x.out": "Expense", "x.in": "Income",
      "x.amount": "Amount", "x.note": "Note", "x.app": "App", "x.min": "Minutes", "x.label": "Label",
      "x.question": "Question",
      "err.name": "Give the rule a name.", "err.acts": "Add at least one step and fill it in.",
      "err.date": "Pick a date.", "err.amount": "Enter the amount.", "err.min": "Minutes: from 1 to {n}.", "err.full": "This device is out of storage space. The change was not saved.",
      "saved": "Saved", "deleted": "Deleted", "undo": "Undo", "on": "On", "off": "Off",
      "next": "Next: {when}", "never": "Will not run again", "needs": "Needs {app}, which is not installed here",
      "run.notice": "Notice: {text}", "run.at": "Run of {when}", "run.none": "This rule has no other step.",
      "log.sent": "Ran", "log.late": "Ran late", "log.off": "Notices are off", "log.skip": "Skipped: an app is missing",
      "log.run": "You opened it", "gone": "This rule was deleted.", "badRule": "This rule cannot be opened here.",
      "conf.del": "Delete this rule?",
      "a.file": "Open the file in an app", "a.print": "Print the file",
      "a.move": "Move or copy the file", "a.verify": "Check it against its .sha256", "a.archive": "Archive old files",
      "x.mvDo": "Do", "x.mvMove": "Move", "x.mvCopy": "Copy (the original stays)", "x.mvDir": "Into the folder",
      "x.mvSame": "The same folder it is in", "x.mvSub": "Folder inside it (optional)",
      "x.mvSubHint": "Write folders with /. {kind} = Documents, Pictures, Audio…; {yyyy} {mm} {dd} = the file's year, month, day; {invoices} {archive} {renders} = those folders in the rule's language.",
      "x.mvKinds": "Only these kinds (none ticked = every kind)", "x.mvWords": "Only names with one of these words (one per line, optional)",
      "x.mvTop": "Only files directly in the folder, not in the folders inside it",
      "x.mvHint": "orOS Bridge does it by itself, with no tap, on the computer the file is on. It never deletes or replaces a file (a taken name becomes “name (2)”), moves at most 30 files a minute, and every move can be undone in Computer folders › Moves.",
      "x.dirPick": "Only folders you added in Computer folders can be used. A name like Downloads|Λήψεις finds that folder on every computer.",
      "x.arDir": "Folder to tidy", "x.arFrom": "Only the folder inside it (optional)", "x.arDays": "Not changed for (days)",
      "x.arDeep": "Also the folders directly inside it", "x.arSub": "Archive folder inside it",
      "x.arHint": "Runs on every computer whose orOS Bridge watches that folder, at most 40 files a run; nothing is deleted or replaced.",
      "x.vfHint": "When a new “file.sha256” arrives, orOS Bridge checks the file beside it (it only reads). A mismatch stays in your notices.",
      "run.tidy": "{step}: orOS Bridge does it by itself on the computer",
      "log.moved": "Moved by orOS Bridge", "log.copied": "Copied by orOS Bridge", "log.moveSkip": "Skipped: the file had moved or changed",
      "log.moveErr": "orOS Bridge could not do it", "log.pick": "Waiting: the folder is not watched on this computer",
      "log.oldBridge": "Update orOS Bridge to 0.19 for file rules", "log.sumOk": "Checksum matches", "log.sumBad": "Checksum does NOT match", "log.sumNo": "Nothing to compare",
      "mv.title": "Moves by your rules", "mv.empty": "No moves yet.", "mv.undo": "Undo", "mv.undone": "Undone", "mv.copy": "copy",
      "mv.back": "Back in its folder as {name}.", "mv.cant": "It cannot go back: {why}.",
      "mv.why.changed": "it was changed or moved after the rule moved it", "mv.why.badfolder": "its old folder is no longer watched",
      "mv.why.done": "it is back already", "mv.why.copy": "a copy left the original where it was", "mv.why.other": "orOS Bridge said no",
      "tpl.files": "File rules (orOS Bridge on a computer, off until you turn them on)",
      "err.archive": "Archiving old files runs at set times: pick a time above, not an event.",
      "x.fileTo": "Open in", "x.printHint": "It prints on the computer the file arrived on, with that computer's printer.",
      "a.pause": "Pause sounds", "ev.soonPick": "Some minutes before an event of my day", "a.sound": "Play a sound", "a.focus": "Focus mode", "a.mix": "Play a Sound Mixer mix", "x.mix": "Mix", "x.mixDesk": "The mix on the Mixer's desk", "x.mixOff": "Stop (what a rule started)", "x.mixMin": "Minutes (0 = until stopped)", "h.mix": "Plays on this device with no tap; pick a Focus mode start as the event to have sound while you focus.", "a.cards": "Smart bar cards", "x.cards": "Show only these cards in the top bar:", "h.cards": "Happens by itself on this device; it replaces the cards ticked in Settings › Appearance › Smart bar. Make one rule for the morning and one for the evening.", "h.cardsNone": "Open Automations inside orOS to pick the cards.", "x.focusMode": "Mode", "x.focusOff": "Off", "x.focusMin": "Minutes (0 = until turned off)", "h.focus": "Runs on this device with no tap; the mode then holds on every device.", "f.min": "Minutes before", "f.amount": "Amount",
      "h.local": "Happens by itself on every device the rule runs on, without a tap.", "btn.now": "Try it", "run.local": "{step}: done by itself",
      "x.fileHint": "The file opens there and nothing is saved until you save it.",
      "tpl.tasks": "Tasks from your apps: each goes where \u201cWhere tasks go\u201d says.", "a.task": "Add a task (where tasks go)", "x.taskHint": "It goes where “Where tasks go” says: To-Do, a Kanban board or a note.",
      "dest.title": "Where tasks go", "dest.hint": "The step \u201cAdd a task\u201d and the ready-made task rules send each task here. Change it whenever you like: every rule follows.",
      "dest.to": "Tasks go to", "dest.todo": "To-Do", "dest.card": "A Kanban board", "dest.note": "A new note in Notes",
      "dest.list": "To-Do list (empty: the list open in To-Do)", "dest.board": "Board (empty: the board open in Kanban)",
      "dest.column": "Column (empty: its first column)", "dest.save": "Save", "dest.saved": "Tasks now go to: {to}",
      "a.card": "Add a card to Kanban", "a.crm": "Log it in CRM", "a.record": "Add a record to Base",
      "x.board": "Board (name, optional)", "x.column": "Column (name, optional)", "x.crmKind": "Kind",
      "x.crmWho": "Customer (name, optional)", "x.table": "Table (name, optional)", "x.recName": "Name of the record",
      "k.call": "Call", "k.mail": "E-mail", "k.meet": "Meeting", "k.msg": "Message", "k.note": "Note",
      "x.tapHint": "The app opens with this filled in; nothing is saved until you save it there.",
      "btn.pc": "Computer folders", "pc.title": "Folders on this computer",
      "pc.hint": "With orOS Bridge on this computer, a new PDF or photo in a folder you choose can start a rule: open it in Scan PDF, Files or Billing, print it, or move or copy it into another of your folders. Only you choose the folders, on this computer.",
      "pc.on": "Watch folders on this computer", "pc.st.off": "Off on this device.",
      "pc.st.nobridge": "orOS Bridge is not running on this computer. Start it, or get it below.",
      "pc.st.old": "Update orOS Bridge to 0.11 or newer to watch folders.",
      "pc.st.pair": "Connect orOS once: press the button, then type the code orOS Bridge shows.",
      "pc.st.ok": "Connected. orOS hears about new files in these folders:", "pc.st.wait": "Looking for orOS Bridge…",
      "pc.none": "No folder yet.", "pc.missing": "not there now", "pc.stop": "Stop watching",
      "pc.pairBtn": "Show a code in orOS Bridge", "pc.code": "The 6-digit code orOS Bridge shows", "pc.connect": "Connect",
      "pc.badCode": "That code did not work. Ask for a new one.", "pc.add": "Add folder…",
      "pc.addHint": "The folder chooser opens on the computer orOS Bridge runs on.",
      "pc.picking": "Choose the folder in the window that opened on the computer.",
      "pc.noDialog": "This computer has no folder chooser for orOS Bridge. Add the folder in orOS Bridge's own window.",
      "pc.added": "Added: {path}", "pc.get": "Get orOS Bridge (free) for Windows or Linux",
      "pc.err": "orOS Bridge did not answer. Try again.",
      "err.fileWhen": "Opening or printing a file needs “When a new … lands in a folder on my computer” above."
    },
    el: {
      "app.name": "Αυτοματισμοί",
      "btn.new": "Νέος κανόνας", "btn.templates": "Έτοιμοι", "btn.close": "Κλείσιμο", "btn.cancel": "Άκυρο",
      "btn.save": "Αποθήκευση", "btn.del": "Διαγραφή", "btn.test": "Δοκίμασέ το τώρα", "btn.addAct": "Προσθήκη βήματος",
      "btn.remove": "Αφαίρεση βήματος", "btn.do": "Άνοιγμα στο {app}", "btn.use": "Χρήση",
      "standalone": "Άνοιξε έξω από το orOS: οι κανόνες αποθηκεύονται, αλλά τρέχουν μόνο μέσα στο orOS.",
      "sec.rules": "Οι κανόνες μου", "sec.log": "Πρόσφατες εκτελέσεις σε αυτή τη συσκευή",
      "cr.title": "Ρουτίνες του Claude", "cr.hint": "Ρουτίνες που τρέχουν στον Claude με δικό τους πρόγραμμα και γράφουν εδώ μετά από κάθε εκτέλεση. Βάλε μία σε παύση ή ζήτα μια επιπλέον εκτέλεση: ο Claude διαβάζει την επιλογή σου πριν από κάθε εκτέλεση. Η επιπλέον εκτέλεση ξεκινά με τον ημερήσιο έλεγχο του Claude (γύρω στις 19:00)· για αμέσως, πάτησε Run στην εφαρμογή Claude.",
      "cr.none": "Καμία ρουτίνα δεν έχει γράψει ακόμα.", "cr.last": "Τελευταία εκτέλεση {when}", "cr.next": "επόμενη {when}",
      "cr.s.ok": "Εντάξει", "cr.s.failed": "Απέτυχε", "cr.s.late": "Καθυστερεί", "cr.s.paused": "Σε παύση", "cr.s.asked": "Ζητήθηκε εκτέλεση", "cr.s.new": "Καμία εκτέλεση ακόμα",
      "cr.o.clean": "τίποτα νέο", "cr.o.findings": "βρήκε κάτι", "cr.o.failed": "απέτυχε", "cr.o.stopped": "σταμάτησε",
      "cr.o.paused": "σε παύση", "cr.o.skipped": "παραλείφθηκε",
      "cr.pause": "Παύση", "cr.resume": "Συνέχεια", "cr.ask": "Ζήτα εκτέλεση", "cr.unask": "Ακύρωση εκτέλεσης",
      "cr.report": "Αποτέλεσμα", "cr.thread": "Στον Claude", "cr.saved": "Αποθηκεύτηκε. Ο Claude το διαβάζει πριν από την επόμενη εκτέλεση.",
      "cr.err": "Δεν αποθηκεύτηκε στον δίσκο του orOS. Δοκίμασε ξανά.", "cr.aria": "{name}: {state}",
      "gate.tag": "Από το Claude", "gate.all": "Άναψε τους κανόνες του Claude ({n})", "gate.done": "Άναψαν {n} κανόνες.",
      "start.title": "Πρώτα βήματα", "start.text": "Εδώ είναι τρεις κανόνες για παράδειγμα, όλοι κλειστοί. Άνοιξε έναν για να δεις πώς διαβάζεται: πότε συμβαίνει κάτι, τι κάνει τότε το orOS. Άναψέ τον, άλλαξέ τον όπως σε βολεύει ή σβήσ' τον, και φτιάξε δικούς σου με το Νέος κανόνας.", "start.tag": "Παράδειγμα, κλειστός",
      "empty": "Δεν υπάρχουν κανόνες ακόμα. Ένας κανόνας λέει πότε συμβαίνει κάτι και τι κάνει τότε το orOS. Ξεκίνα από έναν έτοιμο ή φτιάξε τον δικό σου.",
      "log.empty": "Δεν έχει τρέξει τίποτα ακόμα.",
      "tpl.title": "Έτοιμοι κανόνες", "tpl.hint": "Διάλεξε έναν: μπορείς να τον αλλάξεις πριν τον αποθηκεύσεις.",
      "ed.title": "Κανόνας", "ed.new": "Νέος κανόνας",
      "f.name": "Όνομα", "f.name.ph": "Για παράδειγμα: Πρόγραμμα Δευτέρας", "f.when": "Πότε", "f.days": "Μέρες",
      "f.md": "Μέρα του μήνα", "f.date": "Ημερομηνία", "f.at": "Ώρα", "f.do": "Τότε", "f.addAct": "Πρόσθεσε βήμα",
      "f.on": "Ενεργός",
      "w.day": "Κάθε μέρα ή κάποιες μέρες", "w.month": "Κάθε μήνα", "w.year": "Κάθε χρόνο", "w.once": "Μία φορά",
      "w.open": "Όταν ανοίγει το orOS (μία φορά τη μέρα)", "md.last": "Η τελευταία μέρα",
      "f.nth": "Ποια μέρα", "f.wdn": "Μέρα της εβδομάδας", "nth.date": "Ημερομηνία (1η, 2η …)",
      "nth.pick.1": "Η πρώτη", "nth.pick.2": "Η δεύτερη", "nth.pick.3": "Η τρίτη", "nth.pick.4": "Η τέταρτη", "nth.pick.-1": "Η τελευταία",
      "f.dir": "Μόνο από αυτόν τον φάκελο (προαιρετικό)", "f.dirHint": "π.χ. C:\\Users\\…\\Documents\\Τιμολόγια",
      "w.manual": "Μόνο όταν πατώ Εκτέλεση", "btn.run": "Εκτέλεση", "btn.runAria": "Εκτέλεση του {name} τώρα", "ev.aheadPick": "Λίγες μέρες πριν από ένα γεγονός του Ημερολογίου",
      "f.days": "Μέρες πριν", "err.days": "Μέρες: από 1 έως {n}.", "f.daysOpen": "Μέρες ακόμη ανοιχτή", "ev.openPick": "Μια εργασία ακόμη ανοιχτή λίγες μέρες μετά στο To-Do",
      "f.daysWait": "Μέρες χωρίς απάντηση", "ev.noreplyPick": "Ένα e-mail που έστειλα δεν έχει απάντηση μετά από λίγες μέρες", "f.att": "Μόνο με συνημμένο",
      "w.notice": "Όταν μια εφαρμογή στέλνει ειδοποίηση", "w.event": "Όταν συμβαίνει κάτι",
      "f.app": "Εφαρμογή", "f.anyApp": "Οποιαδήποτε εφαρμογή", "f.ev": "Τι", "f.word": "Μόνο όταν γράφει (προαιρετικό)",
      "f.if": "Μόνο αυτές τις μέρες και ώρες (προαιρετικό)", "f.from": "Από", "f.to": "Έως",
      "ed.text": "Το {text} γίνεται το κείμενο της ειδοποίησης ή της εργασίας.",
      "ed.safe": "Η ειδοποίηση εμφανίζεται μόνη της. Κάθε άλλο βήμα ανοίγει την εφαρμογή του συμπληρωμένη και δεν αποθηκεύεται τίποτα εκεί πριν το αποθηκεύσεις εσύ.",
      "ed.ph": "Στα κείμενα, τα {date}, {weekday}, {month} και {year} γίνονται η μέρα της εκτέλεσης.",
      "a.notify": "Εμφάνιση ειδοποίησης", "a.todo": "Εργασίες στο To-Do", "a.event": "Γεγονός στο Ημερολόγιο",
      "a.note": "Νέα σημείωση", "a.mail": "Νέο e-mail", "a.budget": "Καταχώριση στον Προϋπολογισμό", "a.open": "Άνοιγμα εφαρμογής",
      "a.timer": "Έναρξη χρονομέτρου", "a.ask": "Ερώτηση στον Βοηθό", "a.routine": "Εκτέλεση ρουτίνας του Βοηθού",
      "x.routine": "Ρουτίνα", "x.noRoutine": "Φτιάξε πρώτα μια ρουτίνα στον Βοηθό.",
      "x.routineHint": "Τρέχει μόνη της στη συσκευή που στέλνει την ειδοποίηση, μόνο για ανάγνωση· η αναφορά πάει στη συζήτηση της ρουτίνας.", "a.track": "Χρονόμετρο Timesheet",
      "x.trackDo": "Τι να γίνει", "x.trackStart": "Έναρξη χρονομέτρου", "x.trackStop": "Διακοπή του χρονομέτρου που μετράει", "x.project": "Έργο (όνομα, προαιρετικά)",
      "a.push": "Ειδοποίηση στο κινητό (ntfy, Gotify)", "a.hook": "Αποστολή σε webhook (n8n, Home Assistant…)",
      "x.svc": "Υπηρεσία", "x.url": "Διεύθυνση (https)", "x.urlHintPush": "ntfy: https://ntfy.sh/το-μυστικό-σου-θέμα · Gotify: https://ο-server-σου/message?token=…",
      "x.urlHintHook": "Η διεύθυνση του webhook σου, π.χ. Home Assistant https://…/api/webhook/<id> ή n8n. Ο server πρέπει να δέχεται αιτήματα από το orOS (CORS).",
      "x.allow": "Να το στέλνει μόνος του αυτός ο κανόνας στο {host}", "x.sends": "Τι στέλνει:", "x.notAllowed": "Δεν στέλνεται πριν το τσεκάρεις.",
      "log.outErr": "Η ειδοποίηση ή το webhook δεν παραδόθηκε",
      "wh.title": "Εισερχόμενο webhook", "wh.hint": "Μια διεύθυνση όπου άλλες υπηρεσίες (n8n, Home Assistant, μια φόρμα) στέλνουν ένα μικρό JSON. Τότε τρέχει σε αυτή τη συσκευή ένας κανόνας με «Όταν έρχεται webhook».",
      "wh.url": "Η διεύθυνσή σου (κράτα τη μυστική)", "wh.copy": "Αντιγραφή διεύθυνσης", "wh.rot": "Νέα διεύθυνση", "wh.off": "Απενεργοποίηση", "wh.start": "Ενεργοποίηση",
      "wh.privacy": "Ό,τι φτάνει κρυπτογραφείται στο relay με κλειδί που έχει μόνο αυτή η συσκευή, μένει εκεί μέχρι να το πάρει η συσκευή και δεν καταγράφεται ποτέ. Το relay το βλέπει σε απλό κείμενο τη στιγμή που φτάνει.",
      "wh.exp": "Ανανεώνεται μόνο του όσο χρησιμοποιείς το orOS· σταματά μετά από 30 μέρες χωρίς orOS σε αυτή τη συσκευή.", "wh.until": "Χωρίς orOS σε αυτή τη συσκευή σταματά στις {date}.", "wh.lost": "Η προηγούμενη διεύθυνση έληξε στις {date}. Ενεργοποίησέ το ξανά και δώσε τη νέα διεύθυνση στις υπηρεσίες που το καλούν.", "wh.copied": "Η διεύθυνση αντιγράφηκε",
      "wh.rotAsk": "Η παλιά διεύθυνση σταματά αμέσως και ό,τι περιμένει διαγράφεται. Να φτιαχτεί νέα;",
      "wh.err": "Το relay δεν απαντά. Δοκίμασε ξανά αργότερα.",
      "wh.gh": "Μυστικό GitHub", "wh.ghOff": "Αφαίρεση μυστικού GitHub", "wh.ghKey": "Μυστικό GitHub (επικόλλησέ το στο πεδίο Secret του webhook)",
      "wh.ghOn": "GitHub: γίνονται δεκτά μόνο μηνύματα υπογεγραμμένα με το μυστικό αυτής της συσκευής.", "wh.ghNone": "GitHub: φτιάξε εδώ ένα μυστικό για να δέχεσαι τα υπογεγραμμένα webhooks του GitHub.",
      "wh.ghCopied": "Το μυστικό αντιγράφηκε. Επικόλλησέ το στο πεδίο Secret του webhook στο GitHub, με Content type application/json.", "wh.ghAsk": "Τα webhooks του GitHub με το παλιό μυστικό σταματούν μέχρι να επικολλήσεις το νέο. Να φτιαχτεί νέο μυστικό;",
      "x.text": "Κείμενο", "x.items": "Εργασίες, μία σε κάθε γραμμή", "x.newList": "Σε νέα λίστα με όνομα (προαιρετικό)",
      "x.title": "Τίτλος", "x.off": "Μέρες μετά την εκτέλεση", "x.start": "Ώρα έναρξης (προαιρετικό)", "x.to": "Προς (προαιρετικό)",
      "x.subject": "Θέμα", "x.body": "Μήνυμα", "x.kind": "Είδος", "x.out": "Έξοδο", "x.in": "Έσοδο",
      "x.amount": "Ποσό", "x.note": "Σημείωση", "x.app": "Εφαρμογή", "x.min": "Λεπτά", "x.label": "Ετικέτα",
      "x.question": "Ερώτηση",
      "err.name": "Δώσε ένα όνομα στον κανόνα.", "err.acts": "Πρόσθεσε τουλάχιστον ένα βήμα και συμπλήρωσέ το.",
      "err.date": "Διάλεξε ημερομηνία.", "err.amount": "Γράψε το ποσό.", "err.min": "Λεπτά: από 1 έως {n}.", "err.full": "Ο χώρος αποθήκευσης της συσκευής γέμισε. Η αλλαγή δεν αποθηκεύτηκε.",
      "saved": "Αποθηκεύτηκε", "deleted": "Διαγράφηκε", "undo": "Αναίρεση", "on": "Ενεργός", "off": "Ανενεργός",
      "next": "Επόμενη: {when}", "never": "Δεν θα ξανατρέξει", "needs": "Χρειάζεται το {app}, που δεν είναι εγκατεστημένο εδώ",
      "run.notice": "Ειδοποίηση: {text}", "run.at": "Εκτέλεση της {when}", "run.none": "Αυτός ο κανόνας δεν έχει άλλο βήμα.",
      "log.sent": "Έτρεξε", "log.late": "Έτρεξε με καθυστέρηση", "log.off": "Οι ειδοποιήσεις είναι κλειστές", "log.skip": "Παραλείφθηκε: λείπει εφαρμογή",
      "log.run": "Το άνοιξες", "gone": "Αυτός ο κανόνας διαγράφηκε.", "badRule": "Αυτός ο κανόνας δεν ανοίγει εδώ.",
      "conf.del": "Διαγραφή αυτού του κανόνα;",
      "a.file": "Άνοιγμα του αρχείου σε εφαρμογή", "a.print": "Εκτύπωση του αρχείου",
      "a.move": "Μετακίνηση ή αντιγραφή του αρχείου", "a.verify": "Έλεγχος με το .sha256 του", "a.archive": "Αρχειοθέτηση παλιών αρχείων",
      "x.mvDo": "Ενέργεια", "x.mvMove": "Μετακίνηση", "x.mvCopy": "Αντιγραφή (το αρχικό μένει)", "x.mvDir": "Στον φάκελο",
      "x.mvSame": "Τον ίδιο φάκελο όπου είναι", "x.mvSub": "Φάκελος μέσα του (προαιρετικό)",
      "x.mvSubHint": "Γράψε φακέλους με /. {kind} = Έγγραφα, Εικόνες, Ήχος…· {yyyy} {mm} {dd} = έτος, μήνας, μέρα του αρχείου· {invoices} {archive} {renders} = αυτοί οι φάκελοι στη γλώσσα του κανόνα.",
      "x.mvKinds": "Μόνο αυτά τα είδη (κανένα τσεκαρισμένο = όλα)", "x.mvWords": "Μόνο ονόματα με μία από αυτές τις λέξεις (μία ανά γραμμή, προαιρετικό)",
      "x.mvTop": "Μόνο αρχεία κατευθείαν στον φάκελο, όχι στους φακέλους μέσα του",
      "x.mvHint": "Το κάνει μόνο του το orOS Bridge, χωρίς πάτημα, στον υπολογιστή όπου είναι το αρχείο. Ποτέ δεν σβήνει ούτε αντικαθιστά αρχείο (ένα πιασμένο όνομα γίνεται «όνομα (2)»), μετακινεί έως 30 αρχεία το λεπτό, και κάθε μετακίνηση αναιρείται στο Φάκελοι υπολογιστή › Μετακινήσεις.",
      "x.dirPick": "Μόνο φάκελοι που πρόσθεσες στο Φάκελοι υπολογιστή μπορούν να χρησιμοποιηθούν. Ένα όνομα όπως Downloads|Λήψεις βρίσκει αυτόν τον φάκελο σε κάθε υπολογιστή.",
      "x.arDir": "Φάκελος για τακτοποίηση", "x.arFrom": "Μόνο ο φάκελος μέσα του (προαιρετικό)", "x.arDays": "Δεν άλλαξαν για (μέρες)",
      "x.arDeep": "Και οι φάκελοι κατευθείαν μέσα του", "x.arSub": "Φάκελος αρχείου μέσα του",
      "x.arHint": "Τρέχει σε κάθε υπολογιστή που το orOS Bridge του παρακολουθεί αυτόν τον φάκελο, έως 40 αρχεία τη φορά· τίποτα δεν σβήνεται ούτε αντικαθίσταται.",
      "x.vfHint": "Όταν έρχεται νέο «αρχείο.sha256», το orOS Bridge ελέγχει το αρχείο δίπλα του (μόνο διαβάζει). Μια αναντιστοιχία μένει στις ειδοποιήσεις σου.",
      "run.tidy": "{step}: το κάνει μόνο του το orOS Bridge στον υπολογιστή",
      "log.moved": "Μετακινήθηκε από το orOS Bridge", "log.copied": "Αντιγράφηκε από το orOS Bridge", "log.moveSkip": "Παραλείφθηκε: το αρχείο είχε μετακινηθεί ή αλλάξει",
      "log.moveErr": "Το orOS Bridge δεν μπόρεσε", "log.pick": "Περιμένει: ο φάκελος δεν παρακολουθείται σε αυτόν τον υπολογιστή",
      "log.oldBridge": "Ενημέρωσε το orOS Bridge στο 0.19 για κανόνες αρχείων", "log.sumOk": "Το checksum ταιριάζει", "log.sumBad": "Το checksum ΔΕΝ ταιριάζει", "log.sumNo": "Τίποτα για σύγκριση",
      "mv.title": "Μετακινήσεις από τους κανόνες σου", "mv.empty": "Καμία μετακίνηση ακόμα.", "mv.undo": "Αναίρεση", "mv.undone": "Αναιρέθηκε", "mv.copy": "αντίγραφο",
      "mv.back": "Ξανά στον φάκελό του ως {name}.", "mv.cant": "Δεν μπορεί να γυρίσει: {why}.",
      "mv.why.changed": "άλλαξε ή μετακινήθηκε αφού το μετακίνησε ο κανόνας", "mv.why.badfolder": "ο παλιός του φάκελος δεν παρακολουθείται πια",
      "mv.why.done": "έχει ήδη γυρίσει", "mv.why.copy": "η αντιγραφή άφησε το αρχικό στη θέση του", "mv.why.other": "το orOS Bridge είπε όχι",
      "tpl.files": "Κανόνες αρχείων (orOS Bridge σε υπολογιστή, κλειστοί μέχρι να τους ανάψεις)",
      "err.archive": "Η αρχειοθέτηση παλιών αρχείων τρέχει σε ορισμένες ώρες: διάλεξε ώρα επάνω, όχι γεγονός.",
      "x.fileTo": "Άνοιγμα στο", "x.printHint": "Εκτυπώνεται στον υπολογιστή όπου ήρθε το αρχείο, με τον εκτυπωτή του.",
      "a.pause": "Παύση ήχων", "ev.soonPick": "Λίγα λεπτά πριν από ένα ραντεβού της ημέρας μου", "a.sound": "Ένας ήχος", "a.focus": "Λειτουργία συγκέντρωσης", "a.mix": "Συνδυασμός του Μίκτη ήχων", "x.mix": "Συνδυασμός", "x.mixDesk": "Ο συνδυασμός που έχει τώρα ο Μίκτης", "x.mixOff": "Σταμάτημα (ό,τι ξεκίνησε κανόνας)", "x.mixMin": "Λεπτά (0 = μέχρι να σταματήσει)", "h.mix": "Παίζει σε αυτή τη συσκευή χωρίς πάτημα· διάλεξε ως συμβάν την έναρξη μιας λειτουργίας συγκέντρωσης για να έχεις ήχο όσο εστιάζεις.", "a.cards": "Κάρτες της έξυπνης μπάρας", "x.cards": "Δείξε στη γραμμή μόνο αυτές τις κάρτες:", "h.cards": "Γίνεται μόνο του σε αυτή τη συσκευή· αντικαθιστά τις κάρτες που έχεις επιλέξει στις Ρυθμίσεις › Εμφάνιση › Έξυπνη μπάρα. Φτιάξε έναν κανόνα για το πρωί και έναν για το βράδυ.", "h.cardsNone": "Άνοιξε τους Αυτοματισμούς μέσα στο orOS για να διαλέξεις κάρτες.", "x.focusMode": "Λειτουργία", "x.focusOff": "Κλειστή", "x.focusMin": "Λεπτά (0 = μέχρι να την κλείσεις)", "h.focus": "Γίνεται σε αυτή τη συσκευή χωρίς πάτημα· η λειτουργία ισχύει μετά σε όλες τις συσκευές.", "f.min": "Λεπτά πριν", "f.amount": "Ποσό",
      "h.local": "Γίνεται μόνο του σε κάθε συσκευή όπου τρέχει ο κανόνας, χωρίς πάτημα.", "btn.now": "Δοκιμή", "run.local": "{step}: έγινε μόνο του",
      "x.fileHint": "Το αρχείο ανοίγει εκεί και δεν αποθηκεύεται τίποτα πριν το αποθηκεύσεις εσύ.",
      "tpl.tasks": "Εργασίες από τις εφαρμογές σου: η καθεμιά πηγαίνει εκεί που λέει το «Πού πάνε οι εργασίες».", "a.task": "Νέα εργασία (εκεί που πάνε οι εργασίες)", "x.taskHint": "Πηγαίνει εκεί που λέει το «Πού πάνε οι εργασίες»: στο To-Do, σε πίνακα Kanban ή σε σημείωση.",
      "dest.title": "Πού πάνε οι εργασίες", "dest.hint": "Το βήμα «Νέα εργασία» και οι έτοιμοι κανόνες εργασιών στέλνουν κάθε εργασία εδώ. Άλλαξέ το όποτε θέλεις: όλοι οι κανόνες ακολουθούν.",
      "dest.to": "Οι εργασίες πάνε", "dest.todo": "Στο To-Do", "dest.card": "Σε πίνακα Kanban", "dest.note": "Σε νέα σημείωση στις Σημειώσεις",
      "dest.list": "Λίστα του To-Do (κενό: η λίστα που είναι ανοιχτή στο To-Do)", "dest.board": "Πίνακας (κενό: ο πίνακας που είναι ανοιχτός στο Kanban)",
      "dest.column": "Στήλη (κενό: η πρώτη του στήλη)", "dest.save": "Αποθήκευση", "dest.saved": "Οι εργασίες πάνε τώρα: {to}",
      "a.card": "Νέα κάρτα στο Kanban", "a.crm": "Καταγραφή στο CRM", "a.record": "Νέα εγγραφή στη Βάση",
      "x.board": "Πίνακας (όνομα, προαιρετικά)", "x.column": "Στήλη (όνομα, προαιρετικά)", "x.crmKind": "Είδος",
      "x.crmWho": "Πελάτης (όνομα, προαιρετικά)", "x.table": "Πίνακας (όνομα, προαιρετικά)", "x.recName": "Όνομα της εγγραφής",
      "k.call": "Κλήση", "k.mail": "E-mail", "k.meet": "Συνάντηση", "k.msg": "Μήνυμα", "k.note": "Σημείωση",
      "x.tapHint": "Η εφαρμογή ανοίγει συμπληρωμένη· δεν αποθηκεύεται τίποτα πριν το αποθηκεύσεις εσύ εκεί.",
      "btn.pc": "Φάκελοι υπολογιστή", "pc.title": "Φάκελοι σε αυτόν τον υπολογιστή",
      "pc.hint": "Με το orOS Bridge σε αυτόν τον υπολογιστή, ένα νέο PDF ή μια νέα φωτογραφία σε φάκελο που διαλέγεις μπορεί να ξεκινήσει έναν κανόνα: να ανοίξει στο Scan PDF, στα Αρχεία ή στην Τιμολόγηση, να εκτυπωθεί, ή να μετακινηθεί ή να αντιγραφεί σε άλλον φάκελό σου. Τους φακέλους τους διαλέγεις μόνο εσύ, σε αυτόν τον υπολογιστή.",
      "pc.on": "Παρακολούθηση φακέλων σε αυτόν τον υπολογιστή", "pc.st.off": "Κλειστό σε αυτή τη συσκευή.",
      "pc.st.nobridge": "Το orOS Bridge δεν τρέχει σε αυτόν τον υπολογιστή. Άνοιξέ το ή κατέβασέ το παρακάτω.",
      "pc.st.old": "Ενημέρωσε το orOS Bridge στο 0.11 ή νεότερο για να παρακολουθεί φακέλους.",
      "pc.st.pair": "Σύνδεσε το orOS μία φορά: πάτα το κουμπί και γράψε τον κωδικό που δείχνει το orOS Bridge.",
      "pc.st.ok": "Συνδέθηκε. Το orOS μαθαίνει για νέα αρχεία σε αυτούς τους φακέλους:", "pc.st.wait": "Αναζήτηση του orOS Bridge…",
      "pc.none": "Κανένας φάκελος ακόμα.", "pc.missing": "δεν υπάρχει τώρα", "pc.stop": "Διακοπή",
      "pc.pairBtn": "Δείξε κωδικό στο orOS Bridge", "pc.code": "Ο 6ψήφιος κωδικός που δείχνει το orOS Bridge", "pc.connect": "Σύνδεση",
      "pc.badCode": "Ο κωδικός δεν δούλεψε. Ζήτα νέο.", "pc.add": "Προσθήκη φακέλου…",
      "pc.addHint": "Ο επιλογέας φακέλων ανοίγει στον υπολογιστή όπου τρέχει το orOS Bridge.",
      "pc.picking": "Διάλεξε τον φάκελο στο παράθυρο που άνοιξε στον υπολογιστή.",
      "pc.noDialog": "Αυτός ο υπολογιστής δεν έχει επιλογέα φακέλων για το orOS Bridge. Πρόσθεσε τον φάκελο από το παράθυρο του orOS Bridge.",
      "pc.added": "Προστέθηκε: {path}", "pc.get": "Κατέβασε το orOS Bridge (δωρεάν) για Windows ή Linux",
      "pc.err": "Το orOS Bridge δεν απάντησε. Δοκίμασε ξανά.",
      "err.fileWhen": "Το άνοιγμα ή η εκτύπωση αρχείου χρειάζεται επάνω το «Όταν μπαίνει νέο … σε φάκελο του υπολογιστή μου»."
    }
  };
  function appLang() {
    try {
      var l = localStorage.getItem("oros-lang") || (window.parent && window.parent.orosLang) || "en";
      return l === "el" ? "el" : "en";
    } catch (e) { return "en"; }
  }
  var LANG = window.orosI18n ? window.orosI18n.lang() : appLang();
  var BASE = LANG;                                 // the core's words (a pack language too)
  if (window.orosI18n) { window.orosI18n.table(STR, APP_ID, LANG); window.orosI18n.table(C.STRINGS, APP_ID, LANG); }
  function t(k, o) {
    var s = (STR[LANG] && STR[LANG][k]) || STR.en[k] || k;
    return o ? s.replace(/\{(\w+)\}/g, function (all, n) { return o[n] !== undefined ? o[n] : all; }) : s;
  }
  function applyI18n() {
    document.documentElement.lang = LANG;
    [].forEach.call(document.querySelectorAll("[data-i18n]"), function (n) { n.textContent = t(n.getAttribute("data-i18n")); });
    [].forEach.call(document.querySelectorAll("[data-i18n-ph]"), function (n) { n.placeholder = t(n.getAttribute("data-i18n-ph")); });
    [].forEach.call(document.querySelectorAll("[data-i18n-aria]"), function (n) { n.setAttribute("aria-label", t(n.getAttribute("data-i18n-aria"))); });
    document.title = t("app.name") + " · orOS";
  }

  // ---------- 2. The shell side ----------
  function host() {
    try { var h = window.parent && window.parent !== window ? window.parent.orosAutomations : null; return h || null; }
    catch (e) { return null; }
  }
  function rules() {
    var h = host();
    if (h) { try { return C.normalize(h.rules()); } catch (e) {} }
    try { return C.normalize(JSON.parse(localStorage.getItem(STORAGE_KEY) || "null")); }
    catch (e) { return C.empty(); }
  }
  function save(next) {
    var h = host();
    if (h) return h.save(next) !== false;
    try { localStorage.setItem(STORAGE_KEY, C.serialize(next)); return true; } catch (e) { return false; }
  }
  function dest() { return C.destOf(rules()); }
  function installed() {
    var h = host();
    if (h) { try { return h.installed(); } catch (e) {} }
    return [];
  }
  function appName(id) {
    var h = host();
    if (h) { try { return h.appName(id); } catch (e) {} }
    return id;
  }

  // ---------- 3. Palette (G3) ----------
  var PAL_VARS = ["--bg", "--text", "--text-dim", "--accent", "--accent-hover",
                  "--accent-soft", "--accent-ink", "--panel-bg", "--border", "--danger"];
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

  // ---------- 4. Helpers ----------
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  var toastTimer = 0;
  function toast(msg, undoFn) {
    var box = $("toast");
    box.textContent = msg;
    if (undoFn) {
      var b = el("button", "chip small", t("undo"));
      b.type = "button";
      b.addEventListener("click", function () { box.classList.remove("show"); undoFn(); });
      box.appendChild(document.createTextNode(" "));
      box.appendChild(b);
    }
    box.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.classList.remove("show"); }, undoFn ? 6000 : 3000);
  }
  function fmtTime(ms) {
    var d = new Date(ms);
    try {
      return d.toLocaleString(LANG, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    } catch (e) { return d.toString(); }
  }
  function openDlg(d) { if (!d.open) d.showModal(); }
  function closeDlg(d) { if (d.open) d.close(); }

  // ---------- 5. List ----------
  function render() {
    var data = rules(), list = $("list"), apps = installed(), now = Date.now();
    list.textContent = "";
    data.rules.forEach(function (r) {
      var li = el("li", r.on ? "" : "off");
      li.dataset.id = r.id;
      var main = el("button", "rule");
      main.type = "button";
      main.appendChild(el("span", "name", r.name || C.whenText(r.when, BASE, appName)));
      main.appendChild(el("span", "sub", C.whenText(r.when, BASE, appName) + " → " +
        r["do"].map(function (a) { return a.a === "notify" ? t("a.notify").toLowerCase() : C.actText(a, BASE, appName); }).join(", ")));
      var missing = "";
      var dd = dest();
      r["do"].forEach(function (a) { var n = C.needs(a, dd); if (n && apps.length && apps.indexOf(n) < 0 && !missing) missing = n; });
      if (C.isStarter(r)) main.appendChild(el("span", "sub dim", t("start.tag")));
      if (r.src === "gate") main.appendChild(el("span", "sub dim", t("gate.tag")));
      if (missing) main.appendChild(el("span", "sub warn", t("needs", { app: missing })));
      else if (r.on && r.when.t !== "open" && r.when.t !== "notice" && r.when.t !== "event" && r.when.t !== "manual") {
        var nx = C.nextAt(r.when, now);
        main.appendChild(el("span", "sub dim", nx ? t("next", { when: fmtTime(nx) }) : t("never")));
      }
      main.addEventListener("click", function () { edit(r.id); });
      var swBox = el("label", "swbox");
      var sw = el("input");
      sw.type = "checkbox";
      sw.checked = r.on;
      sw.className = "switch";
      swBox.appendChild(sw);
      sw.setAttribute("aria-label", (r.name || "") + ": " + t("f.on"));
      sw.addEventListener("change", function () {
        if (!save(C.setOn(rules(), r.id, sw.checked, Date.now()))) toast(t("err.full"));
        render();
      });
      // Β5: run any rule now (a manual rule only runs this way); the run
      // sheet still asks a tap for every step that writes (AUTO-2).
      var run = el("button", "chip small runbtn", "\u25b6 " + t("btn.run"));
      run.type = "button";
      run.setAttribute("aria-label", t("btn.runAria", { name: r.name || "" }));
      run.addEventListener("click", function () { showRun(r, r.id + "@m" + Date.now().toString(36), Date.now()); });
      li.appendChild(main);
      li.appendChild(run);
      li.appendChild(swBox);
      list.appendChild(li);
    });
    $("empty").hidden = data.rules.length > 0;
    $("start").hidden = !data.rules.some(C.isStarter);
    var offGate = data.rules.filter(function (r) { return r.src === "gate" && !r.on; });
    $("gate-all").hidden = !offGate.length;
    $("gate-all").textContent = t("gate.all", { n: offGate.length });
    renderLog();
  }
  function renderLog() {
    var h = host(), box = $("log"), items = [];
    if (h) { try { items = h.log(); } catch (e) { items = []; } }
    box.textContent = "";
    items.slice(0, 20).forEach(function (x) {
      var li = el("li");
      li.appendChild(el("span", "name", x.n || "—"));
      li.appendChild(el("span", "sub dim", fmtTime(x.at) + " · " + t("log." + (x.w || "sent"))));
      box.appendChild(li);
    });
    $("log-empty").hidden = items.length > 0;
  }

  // ---------- 5b. Claude's routines (CR-1, automations/claude.js) ----------
  // Read from the orOS disk (the shell's orosFS): every runs/<project>/
  // <slug>.json and control.json. Only control.json is ever written here.
  var CR = window.OrosClaudeRoutines, crRuns = [], crCtl = null, crBusy = false;
  function fsApi() {
    try { var F = window.parent && window.parent !== window ? window.parent.orosFS : null; return F && typeof F.ls === "function" ? F : null; } catch (e) { return null; }
  }
  function diskPath(p) { return "/internal/" + p; }
  function crLoad() {
    var F = fsApi();
    if (!F || !CR || crBusy) return;
    crBusy = true;
    CR.loadAll(F).then(function (x) {
      crRuns = x.runs;
      crCtl = x.ctl;
      crBusy = false;
      renderClaude();
    }, function () { crBusy = false; });
  }
  function crSave(change) {
    var F = fsApi();
    if (!F || !CR) return;
    CR.saveControl(F, crCtl, change).then(function (next) { crCtl = next; renderClaude(); toast(t("cr.saved")); }, function () { toast(t("cr.err")); });
  }
  function openReport(p) {
    try { window.parent.__orosOpenAt("files", { path: diskPath(p) }); } catch (e) {}
  }
  function renderClaude() {
    var sec = $("cr-sec"), list = $("cr-list");
    if (!sec || !list) return;
    if (!fsApi() || !CR) { sec.hidden = true; return; }
    sec.hidden = false;
    list.textContent = "";
    var now = Date.now();
    CR.sortRuns(crRuns, crCtl, now).forEach(function (x) {
      var r = x.r, e = CR.entry(crCtl, r.key);
      var li = el("li", "cr cr-" + x.s);
      li.dataset.key = r.key;
      var main = el("div", "rule");
      var head = el("span", "name", r.name);
      main.appendChild(head);
      var st = el("span", "cr-state", t("cr.s." + x.s));
      main.appendChild(st);
      var bits = [r.project];
      if (r.sched) bits.push(r.sched);
      main.appendChild(el("span", "sub dim", bits.join(" · ")));
      if (r.last) {
        var ln = t("cr.last", { when: fmtTime(r.last.at) }) + " · " + t("cr.o." + r.last.out);
        if (r.next) ln += " · " + t("cr.next", { when: fmtTime(r.next) });
        main.appendChild(el("span", "sub", ln));
        if (r.last.line) main.appendChild(el("span", "sub dim", r.last.line));
      }
      li.setAttribute("aria-label", t("cr.aria", { name: r.name, state: t("cr.s." + x.s) }));
      var acts = el("div", "row wrap cr-acts");
      if (r.last && r.last.report) {
        var rb = el("button", "chip small", t("cr.report"));
        rb.type = "button";
        rb.addEventListener("click", function () { openReport(r.last.report); });
        acts.appendChild(rb);
      }
      if (r.last && r.last.url) {
        var a = el("a", "chip small", t("cr.thread"));
        a.href = r.last.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        acts.appendChild(a);
      }
      var asked = x.s === "asked";
      var ab = el("button", "chip small", t(asked ? "cr.unask" : "cr.ask"));
      ab.type = "button";
      ab.disabled = !!e.p;
      ab.addEventListener("click", function () { crSave(function (c) { return CR.askRun(c, r.key, Date.now(), asked); }); });
      acts.appendChild(ab);
      var pb = el("button", "chip small" + (e.p ? " pri" : ""), t(e.p ? "cr.resume" : "cr.pause"));
      pb.type = "button";
      pb.setAttribute("aria-pressed", e.p ? "true" : "false");
      pb.addEventListener("click", function () { var on = !e.p; crSave(function (c) { return CR.setPause(c, r.key, on, Date.now()); }); });
      acts.appendChild(pb);
      main.appendChild(acts);
      li.appendChild(main);
      list.appendChild(li);
    });
    $("cr-none").hidden = crRuns.length > 0;
  }

  // FIRST-STEPS: a list that never held a rule gets three example
  // rules, off (core seedStarters; nothing runs until the person turns one on).
  function seedStarters() {
    var d = rules(), next = C.seedStarters(d, BASE);
    if (next.rules.length !== d.rules.length) save(next);
  }

  // ---------- 6. Templates ----------
  function showTemplates() {
    var ul = $("tpl-list");
    ul.textContent = "";
    var headed = false, tasked = false, apps = installed();
    C.templates(BASE).forEach(function (tp) {
      // K2/K3: a task rule for an app that is not here is left out
      var na = tp.rule.when && tp.rule.when.t === "notice" ? tp.rule.when.app : "";
      if (tp.tasks && na && na !== "programs" && apps.length && apps.indexOf(na) < 0) return;
      if (tp.tasks && !tasked) { tasked = true; ul.appendChild(el("li", "hint", t("tpl.tasks"))); }
      if (tp.files && !headed) { headed = true; ul.appendChild(el("li", "hint", t("tpl.files"))); }   // FILES-1
      var li = el("li");
      var b = el("button", "rule");
      b.type = "button";
      b.appendChild(el("span", "name", tp.name));
      b.appendChild(el("span", "sub", C.whenText(C.cleanWhen(tp.rule.when), BASE, appName)));
      b.addEventListener("click", function () { closeDlg($("tpl-dlg")); edit(null, tp.rule); });
      li.appendChild(b);
      ul.appendChild(li);
    });
    openDlg($("tpl-dlg"));
  }

  // ---------- 7. Editor ----------
  var editing = null;          // { id, acts: [action draft] }
  var WD_ORDER = [1, 2, 3, 4, 5, 6, 0];

  // AS-RT: the Assistant's routines (its synced slice, read only here)
  function routineList() {
    try {
      var d = JSON.parse(localStorage.getItem("oros-assistant-data") || "null"), rt = d && d.rt && typeof d.rt === "object" ? d.rt : {};
      return Object.keys(rt).filter(function (id) { return /^r[a-z0-9]{6,24}$/.test(id) && rt[id] && !rt[id].del && typeof rt[id].name === "string"; })
        .map(function (id) { return { id: id, name: String(rt[id].name).slice(0, 80) }; })
        .sort(function (x, y) { return x.name.localeCompare(y.name, LANG); });
    } catch (e) { return []; }
  }
  function actionChoices() {
    var apps = installed();
    var withFile = $("f-when").value === "event" && C.bridgeEvent($("f-ev").value);
    return C.ACTIONS.filter(function (a) {
      if (C.FILE_ACTS[a]) return withFile;           // item 25: only after a new file on the computer
      if (a === "archive") return ["event", "notice"].indexOf($("f-when").value) < 0;   // FILES-1: on a clock
      var need = a === "open" || a === "file" ? "" : a === "task" ? "" : C.needs({ a: a });   // K2: a task may go to any of three apps
      return !need || !apps.length || apps.indexOf(need) >= 0;
    });
  }
  function openableApps() {
    return installed().filter(function (id) { return !C.BLOCKED_APPS[id] && id !== APP_ID; })
      .map(function (id) { return { id: id, name: appName(id) }; })
      .sort(function (a, b) { return a.name.localeCompare(b.name, LANG); });
  }
  function buildStatic() {
    var wd = $("wd-row");
    WD_ORDER.forEach(function (n) {
      var lab = el("label", "wdbox");
      var cb = el("input");
      cb.type = "checkbox";
      cb.value = String(n);
      lab.appendChild(cb);
      lab.appendChild(el("span", "", C.STRINGS[LANG] && C.STRINGS[LANG]["ws." + n] || C.STRINGS.en["ws." + n]));
      wd.appendChild(lab);
    });
    var md = $("f-md");
    for (var i = 1; i <= 31; i++) md.appendChild(new Option(String(i), String(i)));
    md.appendChild(new Option(t("md.last"), "-1"));
    // NTH-1: "the first Thursday" and the like.
    var nth = $("f-nth");
    nth.appendChild(new Option(t("nth.date"), ""));
    ["1", "2", "3", "4", "-1"].forEach(function (n) { nth.appendChild(new Option(t("nth.pick." + n), n)); });
    var wdn = $("f-wdn");
    WD_ORDER.forEach(function (n) { wdn.appendChild(new Option(C.STRINGS[LANG] && C.STRINGS[LANG]["wd." + n] || C.STRINGS.en["wd." + n], String(n))); });
    var ev = $("f-ev");
    C.EVENTS.forEach(function (n) { ev.appendChild(new Option(n === "event.soon" ? t("ev.soonPick") : n === "event.ahead" ? t("ev.aheadPick") : n === "todo.open" ? t("ev.openPick") : n === "mail.noreply" ? t("ev.noreplyPick") : C.whenText({ t: "event", ev: n }, BASE), n)); });
    var iw = $("if-wd");
    WD_ORDER.forEach(function (n) {
      var lab = el("label", "wdbox");
      var cb = el("input");
      cb.type = "checkbox";
      cb.value = String(n);
      lab.appendChild(cb);
      lab.appendChild(el("span", "", C.STRINGS[LANG] && C.STRINGS[LANG]["ws." + n] || C.STRINGS.en["ws." + n]));
      iw.appendChild(lab);
    });
  }
  // Apps that post notices: the installed ones Notifications knows,
  // never Passwords or Automations itself.
  function fillNoticeApps(cur) {
    var sel = $("f-napp"), N = null;
    try { N = window.parent && window.parent !== window ? window.parent.orosNotifs : null; } catch (e) { N = null; }
    var known = [];
    try { known = N && N.getKnownApps ? N.getKnownApps() : []; } catch (e) { known = []; }
    var have = installed();
    sel.textContent = "";
    sel.appendChild(new Option(t("f.anyApp"), ""));
    known.filter(function (id) { return !C.BLOCKED_APPS[id] && id !== APP_ID && (!have.length || have.indexOf(id) >= 0); })
      .map(function (id) { return { id: id, name: appName(id) }; })
      .sort(function (a, b) { return a.name.localeCompare(b.name, LANG); })
      .forEach(function (x) { sel.appendChild(new Option(x.name, x.id)); });
    if (cur && !sel.querySelector('option[value="' + cur.replace(/[^a-z0-9]/g, "") + '"]')) sel.appendChild(new Option(appName(cur), cur));
    sel.value = cur || "";
  }
  function fillAddSelect() {
    var sel = $("f-add");
    sel.textContent = "";
    actionChoices().forEach(function (a) { sel.appendChild(new Option(t("a." + a), a)); });
  }
  function showWhen() {
    var k = $("f-when").value;
    $("wd-row").hidden = k !== "day";
    var nth = k === "month" && !!$("f-nth").value;
    $("nth-row").hidden = k !== "month";
    $("md-row").hidden = k !== "month" || nth;
    $("wdn-row").hidden = !nth;
    $("date-row").hidden = k !== "year" && k !== "once";
    var sig = k === "notice" || k === "event";
    $("at-row").hidden = k === "open" || k === "manual" || sig;
    $("f-at").required = k !== "open" && k !== "manual" && !sig;
    $("napp-row").hidden = k !== "notice";
    $("ev-row").hidden = k !== "event";
    var ev = k === "event" ? $("f-ev").value : "";
    $("min-row").hidden = ev !== "event.soon";
    $("days-row").hidden = ev !== "event.ahead" && ev !== "todo.open" && ev !== "mail.noreply";
    // Β7 / B4: the same field counts the days a task stays open, or an e-mail waits for its reply.
    $("days-lbl").textContent = t(ev === "todo.open" ? "f.daysOpen" : ev === "mail.noreply" ? "f.daysWait" : "f.days");
    $("f-days").max = String(ev === "todo.open" ? C.OPEN_MAX : ev === "mail.noreply" ? C.WAIT_MAX : C.AHEAD_MAX);
    $("att-row").hidden = ev !== "mail.in";
    $("dir-row").hidden = !C.bridgeEvent(ev);
    $("amount-row").hidden = !C.GOALS[ev];
    $("word-row").hidden = !sig || !!C.GOALS[ev];
    $("if-box").hidden = !sig;
    $("ed-text").hidden = !sig;
    fillAddSelect();
  }

  function edit(id, preset) {
    var r = id ? C.find(rules(), id) : null;
    var src = r || preset || { name: "", on: true, when: { t: "day", at: "09:00", wd: [] }, "do": [{ a: "notify", text: "" }] };
    editing = { id: r ? r.id : null, acts: JSON.parse(JSON.stringify(src["do"] || [])) };
    $("ed-h").textContent = r ? t("ed.title") : t("ed.new");
    $("f-name").value = src.name || "";
    var w = src.when || { t: "day" };
    $("f-when").value = w.t;
    $("f-at").value = w.at || "09:00";
    [].forEach.call($("wd-row").querySelectorAll("input"), function (cb) {
      cb.checked = Array.isArray(w.wd) && w.wd.indexOf(+cb.value) >= 0;
    });
    $("f-md").value = String(w.md || 1);
    $("f-nth").value = w.t === "month" && w.nth ? String(w.nth) : "";
    $("f-wdn").value = String(w.t === "month" && w.nth ? w.wdn : 4);
    $("f-dir").value = w.dir || "";
    var now = new Date();
    $("f-date").value = w.t === "once" ? w.date :
      w.t === "year" ? now.getFullYear() + "-" + w.date : C.ymdOf(Date.now());
    fillNoticeApps(w.t === "notice" ? w.app || "" : "");
    if (w.t === "event") $("f-ev").value = w.ev;
    $("f-word").value = w.word || "";
    $("f-min").value = String(w.min || 10);
    $("f-days").value = String(w.days || (w.ev === "todo.open" ? C.OPEN_DEF : w.ev === "mail.noreply" ? C.WAIT_DEF : C.AHEAD_DEF));
    $("f-att").checked = w.att === true;
    $("f-amount").value = w.amount ? (w.amount / 100).toFixed(2).replace(/\.00$/, "") : "";
    var cond = src["if"] || {};
    [].forEach.call($("if-wd").querySelectorAll("input"), function (cb) {
      cb.checked = Array.isArray(cond.wd) && cond.wd.indexOf(+cb.value) >= 0;
    });
    $("f-from").value = cond.from || "";
    $("f-to").value = cond.to || "";
    $("f-on").checked = src.on !== false;
    $("ed-del").hidden = !r;
    $("ed-err").hidden = true;
    fillAddSelect();
    showWhen();
    renderActs();
    loadDirs();
    openDlg($("ed-dlg"));
    $("f-name").focus();
  }

  function field(box, label, input) {
    var lab = el("label", "fld");
    lab.appendChild(el("span", "", label));
    lab.appendChild(input);
    box.appendChild(lab);
    return input;
  }
  function textIn(v, max, type) {
    var i = el("input");
    i.type = type || "text";
    if (max) i.maxLength = max;
    i.value = v === undefined || v === null ? "" : String(v);
    return i;
  }
  function area(v, max, rows) {
    var a = el("textarea");
    a.maxLength = max;
    a.rows = rows || 3;
    a.value = v || "";
    return a;
  }
  // FILES-1: a folder field with this computer's watched folders to pick
  // from (datalist "dir-list"); "same" adds "the folder it is in" (dir "").
  var watchedDirs = [];
  function loadDirs() {
    var h = host();
    if (!h || typeof h.bridge !== "function") return;
    h.bridge().then(function (W) {
      if (!W.on()) return;
      return W.connect().then(function (st) { return st === "ok" ? W.folders() : []; });
    }).then(function (l) {
      watchedDirs = (l || []).map(function (f) { return f.path; });
      var dl = $("dir-list");
      if (!dl) return;
      dl.textContent = "";
      watchedDirs.forEach(function (p) { dl.appendChild(new Option(p, p)); });
    }, function () {});
  }
  function dirField(li, label, a, k, same) {
    var inp = textIn(a[k], 1024);
    inp.setAttribute("list", "dir-list");
    inp.spellcheck = false;
    if (same) inp.placeholder = t("x.mvSame");
    field(li, label, inp).addEventListener("input", function (ev) { a[k] = ev.target.value.trim(); });
    li.appendChild(el("p", "hint small", t("x.dirPick")));
  }
  function renderActs() {
    var ul = $("acts");
    ul.textContent = "";
    editing.acts.forEach(function (a, i) {
      var li = el("li", "act");
      var head = el("div", "row");
      head.appendChild(el("strong", "grow", t("a." + a.a)));
      var rm = el("button", "chip small del", "×");
      rm.type = "button";
      rm.setAttribute("aria-label", t("btn.remove"));
      rm.addEventListener("click", function () { editing.acts.splice(i, 1); renderActs(); });
      head.appendChild(rm);
      li.appendChild(head);
      var set = function (k) { return function (ev) { a[k] = ev.target.value; }; };
      var inp;
      if (a.a === "notify") { inp = field(li, t("x.text"), area(a.text, 300, 2)); inp.addEventListener("input", set("text")); }
      else if (a.a === "todo") {
        inp = field(li, t("x.items"), area((a.items || []).join("\n"), 10000, 4));
        inp.addEventListener("input", function (ev) { a.items = ev.target.value.split("\n"); });
        inp = field(li, t("x.newList"), textIn(a.newList, 60)); inp.addEventListener("input", set("newList"));
      } else if (a.a === "event") {
        inp = field(li, t("x.title"), textIn(a.title, 200)); inp.addEventListener("input", set("title"));
        inp = field(li, t("x.off"), textIn(a.off || 0, 0, "number")); inp.min = "0"; inp.max = "365";
        inp.addEventListener("input", function (ev) { a.off = Math.floor(+ev.target.value) || 0; });
        inp = field(li, t("x.start"), textIn(a.start, 0, "time")); inp.addEventListener("input", set("start"));
      } else if (a.a === "task") {
        inp = field(li, t("x.text"), textIn(a.text, 200)); inp.addEventListener("input", set("text"));
        li.appendChild(el("p", "hint", t("x.taskHint")));
      } else if (a.a === "note") {
        inp = field(li, t("x.title"), textIn(a.title, 120)); inp.addEventListener("input", set("title"));
        inp = field(li, t("x.text"), area(a.text, 2000, 4)); inp.addEventListener("input", set("text"));
      } else if (a.a === "mail") {
        inp = field(li, t("x.to"), textIn(a.to, 320, "email")); inp.addEventListener("input", set("to"));
        inp = field(li, t("x.subject"), textIn(a.subject, 200)); inp.addEventListener("input", set("subject"));
        inp = field(li, t("x.body"), area(a.body, 2000, 4)); inp.addEventListener("input", set("body"));
      } else if (a.a === "budget") {
        var k = el("select");
        k.appendChild(new Option(t("x.out"), "o"));
        k.appendChild(new Option(t("x.in"), "i"));
        k.value = a.k === "i" ? "i" : "o";
        field(li, t("x.kind"), k).addEventListener("change", set("k"));
        inp = field(li, t("x.amount"), textIn(a.amount ? (a.amount / 100).toFixed(2) : "", 0, "number"));
        inp.min = "0.01"; inp.step = "0.01"; inp.inputMode = "decimal";
        inp.addEventListener("input", function (ev) { a.amount = Math.round(parseFloat(String(ev.target.value).replace(",", ".")) * 100) || 0; });
        inp = field(li, t("x.note"), textIn(a.note, 200)); inp.addEventListener("input", set("note"));
      } else if (a.a === "open") {
        var s = el("select");
        openableApps().forEach(function (x) { s.appendChild(new Option(x.name, x.id)); });
        if (a.app && !s.querySelector('option[value="' + a.app.replace(/[^a-z0-9]/g, "") + '"]')) s.appendChild(new Option(a.app, a.app));
        if (a.app) s.value = a.app; else a.app = s.value;
        field(li, t("x.app"), s).addEventListener("change", set("app"));
      } else if (a.a === "timer") {
        inp = field(li, t("x.min"), textIn(a.min || 25, 0, "number")); inp.min = "1"; inp.max = "6000";
        inp.addEventListener("input", function (ev) { a.min = Math.floor(+ev.target.value) || 0; });
        inp = field(li, t("x.label"), textIn(a.label, 40)); inp.addEventListener("input", set("label"));
      } else if (a.a === "track") {
        var md = el("select");
        md.appendChild(new Option(t("x.trackStart"), "start"));
        md.appendChild(new Option(t("x.trackStop"), "stop"));
        md.value = a.stop ? "stop" : "start";
        var tbox = el("div");
        field(li, t("x.trackDo"), md).addEventListener("change", function (ev) {
          if (ev.target.value === "stop") a.stop = true; else delete a.stop;
          tbox.hidden = !!a.stop;
        });
        li.appendChild(tbox);
        tbox.hidden = !!a.stop;
        inp = field(tbox, t("x.title"), textIn(a.title, 200)); inp.addEventListener("input", set("title"));
        inp = field(tbox, t("x.project"), textIn(a.project, 80)); inp.addEventListener("input", set("project"));
      } else if (a.a === "ask") {
        inp = field(li, t("x.question"), area(a.text, 2000, 3)); inp.addEventListener("input", set("text"));
      } else if (a.a === "routine") {           // AS-RT wave 4
        var rts = routineList(), rs = el("select");
        if (!rts.length) li.appendChild(el("p", "hint", t("x.noRoutine")));
        rts.forEach(function (r) { rs.appendChild(new Option(r.name, r.id)); });
        if (a.r && !rts.some(function (r) { return r.id === a.r; })) rs.appendChild(new Option(a.name || a.r, a.r));
        if (!a.r && rts.length) { a.r = rts[0].id; a.name = rts[0].name; }
        rs.value = a.r || "";
        field(li, t("x.routine"), rs).addEventListener("change", function (ev) {
          a.r = ev.target.value;
          var hit = rts.filter(function (r) { return r.id === a.r; })[0];
          a.name = hit ? hit.name : "";
        });
        li.appendChild(el("p", "hint", t("x.routineHint")));
      } else if (a.a === "card") {             // BR-EV-2 tap steps
        inp = field(li, t("x.title"), textIn(a.title, 200)); inp.addEventListener("input", set("title"));
        inp = field(li, t("x.board"), textIn(a.board, 80)); inp.addEventListener("input", set("board"));
        inp = field(li, t("x.column"), textIn(a.column, 80)); inp.addEventListener("input", set("column"));
        inp = field(li, t("x.note"), area(a.note, 2000, 2)); inp.addEventListener("input", set("note"));
        li.appendChild(el("p", "hint", t("x.tapHint")));
      } else if (a.a === "crm") {
        var ck = el("select");
        C.CRM_KINDS.forEach(function (k2) { ck.appendChild(new Option(t("k." + k2), k2)); });
        ck.value = C.CRM_KINDS.indexOf(a.k) >= 0 ? a.k : "note";
        a.k = ck.value;
        field(li, t("x.crmKind"), ck).addEventListener("change", set("k"));
        inp = field(li, t("x.text"), area(a.text, 2000, 3)); inp.addEventListener("input", set("text"));
        inp = field(li, t("x.crmWho"), textIn(a.who, 120)); inp.addEventListener("input", set("who"));
        li.appendChild(el("p", "hint", t("x.tapHint")));
      } else if (a.a === "record") {
        inp = field(li, t("x.recName"), textIn(a.text, 200)); inp.addEventListener("input", set("text"));
        inp = field(li, t("x.table"), textIn(a.table, 120)); inp.addEventListener("input", set("table"));
        li.appendChild(el("p", "hint", t("x.tapHint")));
      } else if (a.a === "file") {
        var fs = el("select"), have = installed();
        C.FILE_TO.filter(function (id) { return !have.length || have.indexOf(id) >= 0; })
          .forEach(function (id) { fs.appendChild(new Option(appName(id), id)); });
        if (a.to && !fs.querySelector('option[value="' + a.to.replace(/[^a-z]/g, "") + '"]')) fs.appendChild(new Option(appName(a.to), a.to));
        if (a.to) fs.value = a.to; else a.to = fs.value;
        field(li, t("x.fileTo"), fs).addEventListener("change", set("to"));
        li.appendChild(el("p", "hint", t("x.fileHint")));
      } else if (a.a === "print") {
        li.appendChild(el("p", "hint", t("x.printHint")));
      } else if (a.a === "move") {            // FILES-1
        var md0 = el("select");
        md0.appendChild(new Option(t("x.mvMove"), "move"));
        md0.appendChild(new Option(t("x.mvCopy"), "copy"));
        md0.value = a.copy ? "copy" : "move";
        field(li, t("x.mvDo"), md0).addEventListener("change", function (ev) { a.copy = ev.target.value === "copy"; });
        dirField(li, t("x.mvDir"), a, "dir", true);
        inp = field(li, t("x.mvSub"), textIn(a.sub, 400)); inp.addEventListener("input", set("sub"));
        li.appendChild(el("p", "hint small", t("x.mvSubHint")));
        var kb = el("div", "cards-pick");
        C.KINDS.forEach(function (k) {
          var lb = el("label", "wdbox"), cb = el("input");
          cb.type = "checkbox"; cb.checked = Array.isArray(a.kinds) && a.kinds.indexOf(k) >= 0;
          cb.addEventListener("change", function () {
            a.kinds = (Array.isArray(a.kinds) ? a.kinds : []).filter(function (x) { return x !== k; });
            if (cb.checked) a.kinds.push(k);
          });
          lb.appendChild(cb); lb.appendChild(el("span", "", C.word(BASE, "kind." + k)));
          kb.appendChild(lb);
        });
        li.appendChild(el("p", "", t("x.mvKinds")));
        li.appendChild(kb);
        inp = field(li, t("x.mvWords"), area((a.words || []).join("\n"), 800, 3));
        inp.addEventListener("input", function (ev) { a.words = ev.target.value.split("\n"); });
        var tl = el("label", "check"), tc = el("input");
        tc.type = "checkbox"; tc.checked = !!a.top;
        tc.addEventListener("change", function () { a.top = tc.checked; });
        tl.appendChild(tc); tl.appendChild(el("span", "", " " + t("x.mvTop")));
        li.appendChild(tl);
        li.appendChild(el("p", "hint", t("x.mvHint")));
      } else if (a.a === "verify") {
        li.appendChild(el("p", "hint", t("x.vfHint")));
      } else if (a.a === "archive") {
        dirField(li, t("x.arDir"), a, "dir", false);
        inp = field(li, t("x.arFrom"), textIn(a.from, 400)); inp.addEventListener("input", set("from"));
        inp = field(li, t("x.arDays"), textIn(a.days || C.ARCHIVE_DEF, 0, "number")); inp.min = "7"; inp.max = "3650";
        inp.addEventListener("input", function (ev) { a.days = Math.floor(+ev.target.value) || 0; });
        var dl = el("label", "check"), dc = el("input");
        dc.type = "checkbox"; dc.checked = a.depth === 1;
        dc.addEventListener("change", function () { a.depth = dc.checked ? 1 : 0; });
        dl.appendChild(dc); dl.appendChild(el("span", "", " " + t("x.arDeep")));
        li.appendChild(dl);
        if (a.sub === undefined) a.sub = "{archive}/{yyyy}";
        inp = field(li, t("x.arSub"), textIn(a.sub, 400)); inp.addEventListener("input", set("sub"));
        li.appendChild(el("p", "hint small", t("x.mvSubHint")));
        li.appendChild(el("p", "hint", t("x.arHint")));
      } else if (a.a === "focus") {          // Focus F4 (D5)
        var fsel = el("select"), F = null;
        try { F = window.parent && window.parent !== window ? window.parent.orosFocus : null; } catch (e) { F = null; }
        var fl = [];
        try { fl = F && typeof F.list === "function" ? F.list() : []; } catch (e) { fl = []; }
        fl.forEach(function (m) { fsel.appendChild(new Option(m.name, m.id)); });
        fsel.appendChild(new Option(t("x.focusOff"), "off"));
        if (a.mode && !fl.some(function (m) { return m.id === a.mode; }) && a.mode !== "off") fsel.appendChild(new Option(a.mode, a.mode));
        if (a.mode) fsel.value = a.mode; else a.mode = fsel.value;
        var minBox = el("div");
        field(li, t("x.focusMode"), fsel).addEventListener("change", function (ev) { a.mode = ev.target.value; minBox.hidden = a.mode === "off"; });
        li.appendChild(minBox);
        minBox.hidden = a.mode === "off";
        inp = field(minBox, t("x.focusMin"), textIn(a.min || 0, 0, "number")); inp.min = "0"; inp.max = String(C.FOCUS_MAX_MIN);
        inp.addEventListener("input", function (ev) { a.min = Math.max(0, Math.floor(+ev.target.value) || 0); });
        li.appendChild(el("p", "hint", t("h.focus")));
      } else if (a.a === "mix") {             // MIX-M4
        var msel = el("select"), md = null, mtomb = {};
        try { md = JSON.parse(localStorage.getItem("oros-mixer-data") || "null"); } catch (e) { md = null; }
        if (md && md.tombs && typeof md.tombs === "object") mtomb = md.tombs;
        msel.appendChild(new Option(t("x.mixDesk"), "desk"));
        ((md && Array.isArray(md.mixes)) ? md.mixes : []).forEach(function (x) {
          if (x && typeof x.id === "string" && typeof x.name === "string" && !(mtomb[x.id] >= x.m)) msel.appendChild(new Option(x.name.slice(0, 40), "s:" + x.id));
        });
        msel.appendChild(new Option(t("x.mixOff"), "off"));
        if (a.mix && !Array.prototype.some.call(msel.options, function (o) { return o.value === a.mix; })) msel.appendChild(new Option(a.name || a.mix, a.mix));
        if (a.mix) msel.value = a.mix; else a.mix = msel.value;
        var mmBox = el("div");
        field(li, t("x.mix"), msel).addEventListener("change", function (ev) {
          a.mix = ev.target.value;
          var op = ev.target.options[ev.target.selectedIndex];
          if (a.mix.indexOf("s:") === 0 && op) a.name = op.textContent; else delete a.name;
          mmBox.hidden = a.mix === "off";
        });
        li.appendChild(mmBox);
        mmBox.hidden = a.mix === "off";
        inp = field(mmBox, t("x.mixMin"), textIn(a.min || 0, 0, "number")); inp.min = "0"; inp.max = String(C.MIX_MAX_MIN);
        inp.addEventListener("input", function (ev) { a.min = Math.max(0, Math.floor(+ev.target.value) || 0); });
        li.appendChild(el("p", "hint", t("h.mix")));
      } else if (a.a === "cards") {           // CARD-SETS (smart cards 31)
        var SB = null, kl = [];
        try { SB = window.parent && window.parent !== window ? window.parent.orosSmartBar : null; } catch (e) { SB = null; }
        try { kl = SB && typeof SB.snapshot === "function" ? (SB.snapshot() || {}).list || [] : []; } catch (e) { kl = []; }
        if (!Array.isArray(a.kinds)) a.kinds = kl.filter(function (k) { return k.on; }).map(function (k) { return k.id; });
        var box = el("div", "cards-pick");
        kl.forEach(function (k) {
          var lb = el("label", "wdbox"), cb = el("input");
          cb.type = "checkbox"; cb.checked = a.kinds.indexOf(k.id) >= 0;
          cb.addEventListener("change", function () {
            var i = a.kinds.indexOf(k.id);
            if (cb.checked && i < 0) a.kinds.push(k.id);
            if (!cb.checked && i >= 0) a.kinds.splice(i, 1);
          });
          lb.appendChild(cb); lb.appendChild(el("span", "", k.name));
          box.appendChild(lb);
        });
        li.appendChild(el("p", "", t("x.cards")));
        li.appendChild(box);
        li.appendChild(el("p", "hint", t(kl.length ? "h.cards" : "h.cardsNone")));
      } else if (C.LOCAL[a.a]) {
        li.appendChild(el("p", "hint", t("h.local")));
      } else if (C.OUT[a.a]) {
        outFields(li, a);
      }
      ul.appendChild(li);
    });
  }

  // Wave A5: a push / webhook step shows exactly what leaves and is sent
  // only after the person ticks "let it send" for this address (ok).
  function outFields(li, a) {
    if (a.a === "push") {
      var sv = el("select");
      sv.appendChild(new Option("ntfy", "ntfy"));
      sv.appendChild(new Option("Gotify", "gotify"));
      sv.value = a.svc === "gotify" ? "gotify" : "ntfy";
      a.svc = sv.value;
      field(li, t("x.svc"), sv).addEventListener("change", function (ev) { a.svc = ev.target.value; showOut(); });
    }
    var url = field(li, t("x.url"), textIn(a.url, 500, "url"));
    url.placeholder = "https://";
    url.autocomplete = "off";
    url.spellcheck = false;
    li.appendChild(el("p", "hint", t(a.a === "push" ? "x.urlHintPush" : "x.urlHintHook")));
    var txt = field(li, t("x.text"), area(a.text, 300, 2));
    var lab = el("label", "row allow");
    var cb = el("input");
    cb.type = "checkbox";
    var cap = el("span");
    lab.appendChild(cb);
    lab.appendChild(cap);
    li.appendChild(lab);
    li.appendChild(el("p", "hint", t("x.sends")));
    var pre = el("pre", "sends");
    li.appendChild(pre);
    var warn = el("p", "hint warn", t("x.notAllowed"));
    li.appendChild(warn);
    function showOut() {
      var u = C.cleanUrl(a.url || "");
      if (a.ok && a.ok !== u) delete a.ok;
      cb.checked = !!u && a.ok === u;
      cb.disabled = !u;
      cap.textContent = t("x.allow", { host: u ? C.hostOf(u) : "…" });
      var q = u ? C.outbound(Object.assign({}, a, { url: u, ok: u }), { name: $("f-name").value.trim() }, Date.now(), BASE, "…") : null;
      pre.textContent = q ? q.method + " " + C.hostOf(q.url) + "\n" + q.body : "";
      pre.hidden = !q;
      warn.hidden = cb.checked || !u;
    }
    url.addEventListener("input", function (ev) { a.url = ev.target.value.trim(); showOut(); });
    txt.addEventListener("input", function (ev) { a.text = ev.target.value; showOut(); });
    cb.addEventListener("change", function () {
      var u = C.cleanUrl(a.url || "");
      if (cb.checked && u) a.ok = u; else delete a.ok;
      showOut();
    });
    showOut();
  }

  function draft() {
    var k = $("f-when").value, at = $("f-at").value, when;
    if (k === "day") {
      when = { t: "day", at: at, wd: [].filter.call($("wd-row").querySelectorAll("input"), function (c) { return c.checked; })
        .map(function (c) { return +c.value; }) };
    } else if (k === "month") {
      when = $("f-nth").value ? { t: "month", at: at, nth: +$("f-nth").value, wdn: +$("f-wdn").value }
        : { t: "month", at: at, md: +$("f-md").value };
    }
    else if (k === "year") when = { t: "year", at: at, date: String($("f-date").value).slice(5) };
    else if (k === "once") when = { t: "once", at: at, date: $("f-date").value };
    else if (k === "notice") when = { t: "notice", app: $("f-napp").value, word: $("f-word").value.trim() };
    else if (k === "event") {
      var ev = $("f-ev").value;
      when = { t: "event", ev: ev, word: C.GOALS[ev] ? "" : $("f-word").value.trim() };
      if (ev === "event.soon") when.min = Math.floor(+$("f-min").value) || 0;
      if (ev === "event.ahead" || ev === "todo.open" || ev === "mail.noreply") when.days = Math.floor(+$("f-days").value) || 0;
      if (ev === "mail.in" && $("f-att").checked) when.att = true;
      if (C.bridgeEvent(ev) && $("f-dir").value.trim()) when.dir = $("f-dir").value.trim();
      if (C.GOALS[ev]) when.amount = Math.round(parseFloat(String($("f-amount").value).replace(",", ".")) * 100) || 0;
    }
    else if (k === "manual") when = { t: "manual" };
    else when = { t: "open" };
    var r = { name: $("f-name").value.trim(), on: $("f-on").checked, when: when };
    if (k === "notice" || k === "event") {
      r["if"] = { wd: [].filter.call($("if-wd").querySelectorAll("input"), function (c) { return c.checked; }).map(function (c) { return +c.value; }),
                  from: $("f-from").value, to: $("f-to").value };
    }
    if (editing.id) r.id = editing.id;
    r["do"] = editing.acts;
    return r;
  }
  function check(r) {
    if (!r.name) return t("err.name");
    if ((r.when.t === "year" || r.when.t === "once") && !C.cleanWhen(r.when)) return t("err.date");
    if (r.when.t === "event" && C.GOALS[r.when.ev] && !(r.when.amount > 0)) return t("err.amount");
    if (r.when.t === "event" && r.when.ev === "event.soon" && !(r.when.min >= 1 && r.when.min <= C.SOON_MAX)) return t("err.min", { n: C.SOON_MAX });
    if (r.when.t === "event" && r.when.ev === "event.ahead" && !(r.when.days >= 1 && r.when.days <= C.AHEAD_MAX)) return t("err.days", { n: C.AHEAD_MAX });
    if (r.when.t === "event" && r.when.ev === "todo.open" && !(r.when.days >= 1 && r.when.days <= C.OPEN_MAX)) return t("err.days", { n: C.OPEN_MAX });
    if (r.when.t === "event" && r.when.ev === "mail.noreply" && !(r.when.days >= 1 && r.when.days <= C.WAIT_MAX)) return t("err.days", { n: C.WAIT_MAX });
    var bad = r["do"].some(function (a) { return !C.cleanAction(a); });
    if (!r["do"].length || bad) return t("err.acts");
    var fileWhen = r.when.t === "event" && C.bridgeEvent(r.when.ev);
    if (!fileWhen && r["do"].some(function (a) { return C.FILE_ACTS[a.a]; })) return t("err.fileWhen");
    if ((r.when.t === "event" || r.when.t === "notice") && r["do"].some(function (a) { return a.a === "archive"; })) return t("err.archive");
    return "";
  }
  function onSave(ev) {
    ev.preventDefault();
    var r = draft(), err = check(r);
    if (err) { $("ed-err").textContent = err; $("ed-err").hidden = false; return; }
    var res = C.put(rules(), r, Date.now());
    if (!res.rule) { $("ed-err").textContent = t("err.acts"); $("ed-err").hidden = false; return; }
    if (!save(res.data)) { $("ed-err").textContent = t("err.full"); $("ed-err").hidden = false; return; }
    closeDlg($("ed-dlg"));
    render();
    toast(t("saved"));
  }
  function onDelete() {
    if (!editing || !editing.id) return;
    var before = rules(), id = editing.id;
    if (!save(C.remove(before, id, Date.now()))) { toast(t("err.full")); return; }
    closeDlg($("ed-dlg"));
    render();
    toast(t("deleted"), function () {
      var old = C.find(before, id);
      if (old) { save(C.put(rules(), old, Date.now()).data); render(); }
    });
  }
  function onTest() {
    var r = draft(), err = check(r);
    if (err) { $("ed-err").textContent = err; $("ed-err").hidden = false; return; }
    var clean = C.cleanRule({ id: editing.id || "try", m: 0, name: r.name, on: true, when: r.when, "do": r["do"] });
    if (!clean) return;
    closeDlg($("ed-dlg"));
    showRun(clean, "manual", Date.now());
  }

  // ---------- 8. A run: one button per step ----------
  function showRun(rule, key, at) {
    $("run-h").textContent = rule.name || C.whenText(rule.when, BASE, appName);
    $("run-when").textContent = t("run.at", { when: fmtTime(at) });
    var ul = $("run-list"), h = host();
    ul.textContent = "";
    rule["do"].forEach(function (a) {
      var li = el("li", "act");
      if (a.a === "notify") { li.appendChild(el("span", "", t("run.notice", { text: C.fill(a.text, at, BASE, h && h.said ? h.said(key) : "") }))); ul.appendChild(li); return; }
      var manual = typeof key === "string" && key.indexOf(rule.id + "@m") === 0;   // Β5: tapped Run, so this device does them now
      if (C.TIDY[a.a] && !(a.a === "archive" && manual && rule.id !== "try")) { li.appendChild(el("span", "", t("run.tidy", { step: C.actText(a, BASE, appName) }))); ul.appendChild(li); return; }
      if (a.a === "archive") {                 // FILES-1: Run does it now on this computer
        li.appendChild(el("span", "grow", C.actText(a, BASE, appName)));
        var ab = el("button", "chip pri", t("btn.now"));
        ab.type = "button";
        ab.disabled = !h;
        ab.addEventListener("click", function () { if (h) { h.runAction(a, at, "", key); ab.disabled = true; } });
        li.appendChild(ab);
        ul.appendChild(li);
        return;
      }
      if ((C.LOCAL[a.a] || C.SELF[a.a]) && rule.id !== "try" && !manual) { li.appendChild(el("span", "", t("run.local", { step: t("a." + a.a) }))); ul.appendChild(li); return; }
      if (C.LOCAL[a.a] || C.SELF[a.a]) {
        li.appendChild(el("span", "grow", C.SELF[a.a] ? C.actText(a, BASE, appName) : t("a." + a.a)));
        var lb = el("button", "chip pri", t("btn.now"));
        lb.type = "button";
        lb.disabled = !h;
        lb.addEventListener("click", function () { if (h) h.runAction(a, at, "", key); });
        li.appendChild(lb);
        ul.appendChild(li);
        return;
      }
      var app = C.needs(a, dest());
      li.appendChild(el("span", "grow", C.actText(a, BASE, appName)));
      var b = el("button", "chip pri", a.a === "print" ? t("a.print") : t("btn.do", { app: appName(app) }));
      b.type = "button";
      b.disabled = !h;
      b.addEventListener("click", function () {
        if (h && h.runAction(a, at, h.said ? h.said(key) : "", key)) { if (rule.id !== "try") h.noteRun(rule.id, key, at); closeDlg($("run-dlg")); }
      });
      li.appendChild(b);
      ul.appendChild(li);
    });
    if (!C.pending(rule).length) ul.appendChild(el("li", "hint", t("run.none")));
    openDlg($("run-dlg"));
  }

  // ---------- 8b. Folders on this computer (item 25, orOS Bridge) ----------
  var pcOff = null;
  function bw(done) {
    var h = host();
    if (!h || typeof h.bridge !== "function") { done(null); return; }
    h.bridge().then(done, function () { done(null); });
  }
  function pcShow(W, st) {
    $("pc-on").checked = !!(W && W.on());
    $("pc-status").textContent = t("pc.st." + (st || "off"));
    $("pc-pair").hidden = st !== "pair";
    $("pc-get").hidden = st !== "nobridge" && st !== "old";
    $("pc-folders-box").hidden = st !== "ok";
    $("pc-moves-box").hidden = st !== "ok" || !(W && typeof W.files === "function" && W.files());
    if (st === "ok") { pcFolders(W); pcMoves(W); }
  }
  function pcList(list, W) {
    var ul = $("pc-folders");
    ul.textContent = "";
    if (!list.length) { ul.appendChild(el("li", "hint", t("pc.none"))); return; }
    list.forEach(function (f) {
      var li = el("li", "act row");
      li.appendChild(el("span", "grow path", f.path + (f.ok ? "" : " (" + t("pc.missing") + ")")));
      var b = el("button", "chip small", t("pc.stop"));
      b.type = "button";
      b.addEventListener("click", function () {
        b.disabled = true;
        W.remove(f.path).then(function (l) { pcList(l, W); }, function () { b.disabled = false; toast(t("pc.err")); });
      });
      li.appendChild(b);
      ul.appendChild(li);
    });
  }
  // FILES-1: what the rules moved on this computer (the Bridge's log), newest first, with Undo
  function pcMoves(W) {
    if (!W || typeof W.moves !== "function" || !W.files()) return;
    W.moves().then(function (list) {
      var ul = $("pc-moves");
      ul.textContent = "";
      var items = list.slice(-40).reverse();
      $("pc-moves-empty").hidden = items.length > 0;
      items.forEach(function (m) {
        if (!m || !m.from || !m.to) return;
        var li = el("li", "act row");
        var to = [m.to.folder, m.to.sub, m.to.name].filter(function (x) { return x; }).join("/");
        li.appendChild(el("span", "grow path", String(m.from.name || "") + (m.op === "copy" ? " (" + t("mv.copy") + ")" : "") + " \u2192 " + to + " \u00b7 " + fmtTime(m.at)));
        if (m.undone) li.appendChild(el("span", "dim", t("mv.undone")));
        else if (m.op === "move" && !m.kept) {
          var b = el("button", "chip small", t("mv.undo"));
          b.type = "button";
          b.addEventListener("click", function () {
            b.disabled = true;
            W.undo(m.id).then(function (r) { toast(t("mv.back", { name: r.name || m.from.name })); pcMoves(W); }, function (e) {
              var c = e && e.code, k = ["changed", "notfound", "badfolder", "done", "copy"].indexOf(c) >= 0 ? (c === "notfound" ? "changed" : c) : "other";
              toast(t("mv.cant", { why: t("mv.why." + k) }));
              b.disabled = false;
            });
          });
          li.appendChild(b);
        }
        ul.appendChild(li);
      });
    }, function () {});
  }
  function pcFolders(W) { W.folders().then(function (l) { pcList(l, W); }, function () {}); }
  function openPc() {
    openDlg($("pc-dlg"));
    $("pc-status").textContent = t("pc.st.wait");
    bw(function (W) {
      if (!W) { $("pc-on").disabled = true; $("pc-status").textContent = t("standalone"); return; }
      if (pcOff) pcOff();
      pcOff = W.onStatus(function (st) { pcShow(W, st); });
      if (!W.on()) { pcShow(W, "off"); return; }
      W.connect().then(function (st) { pcShow(W, st); });
    });
  }
  function wirePc() {
    $("pc-btn").addEventListener("click", openPc);
    $("pc-on").addEventListener("change", function () {
      var on = $("pc-on").checked;
      bw(function (W) {
        if (!W) return;
        if (on) $("pc-status").textContent = t("pc.st.wait");
        W.setOn(on).then(function (st) { pcShow(W, st); });
      });
    });
    $("pc-pair-btn").addEventListener("click", function () {
      bw(function (W) { if (W) W.pair().then(function () { $("pc-code").focus(); }, function () { toast(t("pc.err")); }); });
    });
    $("pc-code-btn").addEventListener("click", function () {
      var code = $("pc-code").value;
      bw(function (W) {
        if (!W) return;
        W.sendCode(code).then(function () { $("pc-code").value = ""; pcShow(W, "ok"); }, function () { toast(t("pc.badCode")); });
      });
    });
    $("pc-add").addEventListener("click", function () {
      var b = $("pc-add");
      bw(function (W) {
        if (!W) return;
        b.disabled = true;
        toast(t("pc.picking"));
        W.pick(LANG).then(function (r) {
          b.disabled = false;
          pcList(r.folders, W);
          if (r.folder) toast(t("pc.added", { path: r.folder }));
        }, function (e) {
          b.disabled = false;
          toast(t(e && e.code === "nodialog" ? "pc.noDialog" : "pc.err"));
        });
      });
    });
    window.addEventListener("pagehide", function () { if (pcOff) try { pcOff(); } catch (e) {} });
  }

  // ---------- 9. Deep link ----------
  // { run: { r, k, at } } from a notice with several steps;
  // { rule: id } from search; { newRule } from the Assistant.
  window.__orosOpenAt = function (target) {
    if (!target || typeof target !== "object") return;
    if (target.run && typeof target.run.r === "string") {
      var r = C.find(rules(), target.run.r);
      if (!r) { toast(t("gone")); return; }
      var at = typeof target.run.at === "number" && isFinite(target.run.at) ? target.run.at : Date.now();
      showRun(r, typeof target.run.k === "string" ? target.run.k.slice(0, 90) : "", at);
      return;
    }
    if (typeof target.rule === "string" && C.find(rules(), target.rule)) { edit(target.rule); return; }
    // { newRule } from the Assistant (wave A6): checked again here and
    // opened in the editor as a new rule; nothing is saved until Save.
    if (target.newRule && typeof target.newRule === "object") {
      var nr = C.cleanRule(Object.assign({}, target.newRule, { id: "new" }));
      // An address is allowed only by the person, here (wave A5).
      if (nr) nr["do"].forEach(function (a) { delete a.ok; });
      if (nr) nr.on = false;            // a proposed rule comes in off: only the person turns it on (Chris 2026-12-24)
      if (nr) edit(null, nr); else toast(t("badRule"));
    }
  };
  function takePending() {
    try {
      var p = window.parent;
      if (p && p !== window && typeof p.__orosTakeTarget === "function") {
        var pending = p.__orosTakeTarget(APP_ID);
        if (pending) window.__orosOpenAt(pending);
      }
    } catch (e) { /* standalone */ }
  }

  // ---------- 9b. Incoming webhook (wave A5): the shell's orosHookIn ----------
  function hookApi() {
    try { var p = window.parent; return p && p !== window && p.orosHookIn ? p.orosHookIn : null; } catch (e) { return null; }
  }
  function renderHook() {
    var H = hookApi(), sec = $("wh-sec");
    sec.hidden = !H;
    if (!H) return;
    var st = H.state();
    $("wh-on").hidden = !st.on;
    $("wh-start").hidden = st.on;
    $("wh-url").value = st.url;
    var dt = function (ms) { try { return new Date(ms).toLocaleDateString(LANG, { day: "numeric", month: "long", year: "numeric" }); } catch (e) { return new Date(ms).toDateString(); } };
    $("wh-exp").textContent = st.on ? t("wh.exp") + (st.exp ? " " + t("wh.until", { date: dt(st.exp) }) : "")
      : st.lost ? t("wh.lost", { date: dt(st.lost) }) : "";
    // B6: GitHub's signed webhooks need this device's own secret.
    var ghOk = !!H.ghNew;
    $("wh-gh").hidden = !ghOk;
    $("wh-ghoff").hidden = !ghOk || !st.gh;
    $("wh-ghst").textContent = ghOk ? t(st.gh ? "wh.ghOn" : "wh.ghNone") : "";
  }
  function hookDo(fn) {
    var H = hookApi();
    if (!H) return;
    var btns = ["wh-start", "wh-rot", "wh-off"].map($);
    btns.forEach(function (b) { b.disabled = true; });
    Promise.resolve().then(function () { return fn(H); }).catch(function () { toast(t("wh.err")); })
      .then(function () { btns.forEach(function (b) { b.disabled = false; }); renderHook(); });
  }
  function wireHook() {
    $("wh-start").addEventListener("click", function () { hookDo(function (H) { return H.on(); }); });
    $("wh-off").addEventListener("click", function () { hookDo(function (H) { return H.off(); }); });
    $("wh-rot").addEventListener("click", function () {
      // themed question (R14, PICK-1 T4): pickers.js is on every page
      if (!window.OrosPick || !window.OrosPick.ask) { toast(t("wh.err")); return; }
      window.OrosPick.ask({ text: t("wh.rotAsk"), danger: true }).then(function (yes) {
        if (yes) hookDo(function (H) { return H.rotate(); });
      });
    });
    $("wh-gh").addEventListener("click", function () {
      var H = hookApi();
      if (!H || !H.ghNew) return;
      var make = function () {
        var k = H.ghNew();
        renderHook();
        if (!k) { toast(t("wh.err")); return; }
        $("wh-ghrow").hidden = false;
        $("wh-ghkey").value = k;
        try { navigator.clipboard.writeText(k).then(function () { toast(t("wh.ghCopied")); }, function () { $("wh-ghkey").select(); }); } catch (e) { $("wh-ghkey").select(); }
      };
      if (!H.state().gh) { make(); return; }
      if (!window.OrosPick || !window.OrosPick.ask) { toast(t("wh.err")); return; }
      window.OrosPick.ask({ text: t("wh.ghAsk"), danger: true }).then(function (yes) { if (yes) make(); });
    });
    $("wh-ghoff").addEventListener("click", function () {
      var H = hookApi();
      if (H && H.ghOff) H.ghOff();
      $("wh-ghrow").hidden = true; $("wh-ghkey").value = "";
      renderHook();
    });
    $("wh-copy").addEventListener("click", function () {
      var v = $("wh-url").value;
      var done = function () { toast(t("wh.copied")); };
      try { navigator.clipboard.writeText(v).then(done, function () { $("wh-url").select(); }); } catch (e) { $("wh-url").select(); }
    });
    var H = hookApi();
    if (H && H.onChange) H.onChange(renderHook);
    renderHook();
  }

  // ---------- 9c. Where tasks go (NOTIF-TASK K2) ----------
  function renderDest() {
    var d = dest(), apps = installed(), sel = $("dest-to");
    if (!sel) return;
    sel.textContent = "";
    Object.keys(C.DEST_TO).forEach(function (k) {
      if (apps.length && apps.indexOf(C.DEST_TO[k]) < 0 && k !== d.to) return;
      sel.appendChild(new Option(t("dest." + k), k));
    });
    sel.value = d.to;
    $("dest-list").value = d.list || "";
    $("dest-board").value = d.board || "";
    $("dest-col").value = d.column || "";
    showDest();
  }
  function showDest() {
    var k = $("dest-to").value;
    $("dest-list-row").hidden = k !== "todo";
    $("dest-kb-row").hidden = k !== "card";
  }
  function wireDest() {
    $("dest-to").addEventListener("change", showDest);
    $("dest-save").addEventListener("click", function () {
      var k = $("dest-to").value, h = host();
      var nd = { to: k, list: $("dest-list").value, board: $("dest-board").value, column: $("dest-col").value };
      var ok = h && h.setDest ? h.setDest(nd) : save(C.setDest(rules(), nd, Date.now()));
      if (ok) { toast(t("dest.saved", { to: t("dest." + k) })); render(); }
      renderDest();
    });
    renderDest();
  }

  // ---------- 10. Wiring + boot ----------
  function wire() {
    wireDest();
    $("new-btn").addEventListener("click", function () { edit(null); });
    wireHook();
    $("tpl-btn").addEventListener("click", showTemplates);
    // RULE-KEEP: one press turns on every rule Claude added that is off
    // (the person's own yes; each stays editable and can be turned off).
    $("gate-all").addEventListener("click", function () {
      var d = rules(), ids = d.rules.filter(function (r) { return r.src === "gate" && !r.on; }).map(function (r) { return r.id; });
      if (!ids.length) return;
      var now = Date.now();
      ids.forEach(function (id) { d = C.setOn(d, id, true, now); });
      if (!save(d)) { toast(t("err.full")); return; }
      render();
      toast(t("gate.done", { n: ids.length }), function () {
        var back = rules(), at = Date.now();
        ids.forEach(function (id) { back = C.setOn(back, id, false, at); });
        save(back);
        render();
      });
    });
    $("empty-tpl").addEventListener("click", showTemplates);
    $("f-when").addEventListener("change", showWhen);
    $("f-nth").addEventListener("change", showWhen);
    $("f-ev").addEventListener("change", showWhen);
    wirePc();
    $("add-act").addEventListener("click", function () {
      if (editing.acts.length >= C.MAX_ACTIONS) return;
      var a = { a: $("f-add").value };
      if (a.a === "todo") a.items = [];
      editing.acts.push(a);
      renderActs();
    });
    $("ed-form").addEventListener("submit", onSave);
    $("ed-del").addEventListener("click", onDelete);
    $("ed-test").addEventListener("click", onTest);
    [].forEach.call(document.querySelectorAll("[data-close]"), function (b) {
      b.addEventListener("click", function () { closeDlg(b.closest("dialog")); });
    });
    var h = host();
    if (h && typeof h.onChange === "function") {
      var off = h.onChange(function () { render(); });
      window.addEventListener("pagehide", function () { try { off(); } catch (e) {} });
    }
  }
  function boot() {
    applyI18n();
    buildStatic();
    wire();
    inheritPalette();
    watchPalette();
    $("standalone").hidden = !!host();
    seedStarters();
    render();
    takePending();
    crLoad();
    // CR-1: a routine writes its run file through orOS Gate or sync; look again when the window comes back
    document.addEventListener("visibilitychange", function () { if (!document.hidden) crLoad(); });
  }
  boot();
})();
