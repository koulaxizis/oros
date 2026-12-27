// ============================================================
// orOS Files — docs.js (the "Documents" place, wave W1)
// ------------------------------------------------------------
// A Paperless-like archive inside Files. Any file of the disk can be
// made a document (Files' menu › "Add to Documents", or Add here):
// a title, a type, tags, who it is from, the document date, an
// amount, an expiry date, a "keep until" date and a note. The files
// stay where they are; files added here go to Documents/<year>/.
// The details sync in the slice "files-docs" (docs-core.js, DOCS v1);
// the files sync through Vault Drive as always.
//
// Nothing is ever deleted by this view: "Remove from Archive"
// forgets the details and keeps the file; a document whose file is
// gone shows it and can be found again by its SHA-256.
//
// Files is the only caller: OrosFilesDocs.init(ctx) at boot,
// treeNode() from renderTree(), leave() from navigate(); files.js
// calls add(paths) from its menu and carry(from, to) after a move.
// Device-local: oros-files-docs-view { on } (the last place shown).
// ============================================================
(function () {
  "use strict";

  var CORE = window.OrosDocsCore;
  if (!CORE) return;
  var VIEW_LS = "oros-files-docs-view";

  var LANG = (function () {
    if (window.orosI18n) return window.orosI18n.lang();
    try { return localStorage.getItem("oros-lang") === "el" ? "el" : "en"; } catch (e) { return "en"; }
  })();
  var LOC = window.orosI18n ? window.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB");

  var STRINGS = {
    en: {
      "doc.tree":        "Archive",
      "doc.search":      "Search documents",
      "doc.add":         "Add files",
      "doc.more":        "More",
      "doc.export":      "Export documents (.zip)",
      "doc.import":      "Import an archive (.zip)",
      "doc.manage":      "Types, tags and senders",
      "doc.find":        "Find moved files",
      "doc.all":         "All",
      "doc.soon":        "Expires soon",
      "doc.keep":        "Can be thrown away",
      "doc.untyped":     "No type",
      "doc.anyType":     "Any type",
      "doc.anyTag":      "Any tag",
      "doc.anyFrom":     "From anyone",
      "doc.anyYear":     "Any year",
      "doc.count":       "{n} documents",
      "doc.countOne":    "1 document",
      "doc.none":        "No documents match",
      "doc.intro.title": "Keep your papers in order",
      "doc.intro.body":  "Receipts, bills, contracts, warranties: give each file a type, tags and dates, and find it again in seconds. Choose files anywhere in Files and pick Add to Archive, or add new ones here. Files stay where they are.",
      "doc.noDate":      "No date",
      "doc.expiresIn":   "Expires in {n} days",
      "doc.expiresToday":"Expires today",
      "doc.expired":     "Expired {n} days ago",
      "doc.keepPassed":  "Kept long enough",
      "doc.missing":     "File not found",
      "doc.private":     "Private",
      "doc.dlgTitle":    "Document",
      "doc.f.title":     "Title",
      "doc.f.type":      "Type",
      "doc.f.noType":    "No type",
      "doc.f.tags":      "Tags",
      "doc.f.addTag":    "Add a tag",
      "doc.f.rmTag":     "Remove tag {name}",
      "doc.f.from":      "From",
      "doc.f.fromHint":  "Shop, company, office…",
      "doc.f.date":      "Document date",
      "doc.f.amount":    "Amount",
      "doc.f.currency":  "Currency",
      "doc.f.expires":   "Expires",
      "doc.f.keep":      "Keep until",
      "doc.f.forever":   "Keep for ever",
      "doc.f.suggested": "Suggested by the type. A suggestion, not legal advice: change it if you need to.",
      "doc.f.note":      "Note",
      "doc.f.file":      "File",
      "doc.open":        "Open",
      "doc.showFolder":  "Show in folder",
      "doc.save":        "Save",
      "doc.cancel":      "Cancel",
      "doc.close":       "Close",
      "doc.remove":      "Remove from Archive",
      "doc.removeMsg":   "Forget the details of “{name}”? The file stays where it is.",
      "doc.removed":     "Removed from the Archive. The file stays.",
      "doc.undo":        "Undo",
      "doc.saved":       "Saved",
      "doc.added":       "{n} files added to the Archive",
      "doc.addedOne":    "Added to the Archive",
      "doc.already":     "Already in the Archive",
      "doc.full":        "The Archive is full ({n}). Remove some first.",
      "doc.nearFull":    "{n} documents: the archive holds up to {max}.",
      "doc.addFail":     "Could not add {name}",
      "doc.saveFail":    "Could not save the documents on this device",
      "doc.tx.title":     "Text",
      "doc.tx.none":      "The text has not been read yet.",
      "doc.tx.at":        "Text read {date}: {n} characters.",
      "doc.tx.atPages":   "Text read {date}: {n} characters on {p} pages.",
      "doc.tx.page":      "— Page {n} —",
      "doc.tx.openAt":    "Open at this page",
      "doc.f.sens":       "Sensitive: never to an AI",
      "doc.f.sensHint":   "Stays out of the Assistant, Claude and orOS Gate. Medical and ID documents always are.",
      "doc.f.warranty":   "Warranty, months",
      "doc.f.warrantyHint": "With the document date, it fills in Expires.",
      "doc.f.notice":     "Notice to cancel",
      "doc.f.noticeN":    "How long before it ends",
      "doc.f.days":       "days before the end",
      "doc.f.months":     "months before the end",
      "doc.f.renews":     "Renews by itself unless you cancel",
      "doc.f.noticeOn":   "Last day to give notice: {date}. orOS reminds you 30 and 7 days before and on the day.",
      "doc.f.noticeNoEx": "Fill in Expires (the end date) to count the last day to give notice.",
      "doc.ask":          "Ask the documents",
      "doc.ask.title":    "Ask your documents",
      "doc.ask.ph":       "For example: When can I cancel the electricity contract?",
      "doc.ask.scope":    "Looks in the {n} documents shown now, on this device.",
      "doc.ask.find":     "Find",
      "doc.ask.none":     "No passage holds these words. Try other words, or read the text of more documents (⋯).",
      "doc.ask.noText":   "None of these documents has its text read yet: open one and press Read text, or ⋯ › Read the text of all documents.",
      "doc.ask.page":     "page {n}",
      "doc.ask.open":     "Open at page {n}",
      "doc.ask.local":    "Stays on this device",
      "doc.ask.claude":   "Ask Claude",
      "doc.ask.claudeN":  "Ask Claude with {n} passages",
      "doc.ask.claude1":  "Ask Claude with 1 passage",
      "doc.ask.hint":     "Claude gets only your question and the passages marked with a number, with their document and page; private and sensitive documents never. The request is copied: paste it in Claude and send it there.",
      "doc.ask.noneAi":   "These passages are all from private or sensitive documents: they stay on this device.",
      "doc.ask.copied":   "Copied: paste it in Claude.",
      "doc.ask.copyFail": "The request could not be copied. Select it below and copy it.",
      "doc.ask.reqTitle": "The request for Claude",
      "doc.tx.empty":     "No text was found in this file.",
      "doc.tx.wants":     "Only the PDF's own text was read; its pages are pictures. Read again to recognise them.",
      "doc.tx.kind":      "Text can be read from PDFs, pictures and text files.",
      "doc.tx.read":      "Read text",
      "doc.tx.again":     "Read again",
      "doc.tx.show":      "Show text",
      "doc.tx.reading":   "Reading the text…",
      "doc.tx.step.pdf":  "Reading page {i} of {n}…",
      "doc.tx.step.ocr":  "Recognising page {i} of {n}…",
      "doc.tx.done":      "Text read",
      "doc.tx.fail":      "Could not read the text of {name}",
      "doc.tx.offline":   "The text recognition engine could not be downloaded. Check the connection and try again.",
      "doc.tx.big":       "The file is too big to read (over 80 MB).",
      "doc.tx.ocrTitle":  "Recognise text on this device?",
      "doc.tx.ocrBody":   "Scans and photos need the text recognition engine (Tesseract, English and Greek, about 7 MB). It is downloaded once from orOS's own site and runs on this device: your files never leave it.",
      "doc.tx.ocrOk":     "Download and read",
      "doc.tx.dlgTitle":  "Text of {name}",
      "doc.tx.copy":      "Copy",
      "doc.tx.copied":    "Copied",
      "doc.tx.close":     "Close",
      "doc.sg.title":     "From the text:",
      "doc.sg.use":       "Fill in",
      "doc.sg.hint":      "Fills only the empty fields.",
      "doc.sg.expires":   "expires {date}",
      "doc.sg.noticeD":   "notice {n} days before the end",
      "doc.sg.noticeM":   "notice {n} months before the end",
      "doc.sg.renews":    "renews by itself",
      "doc.sg.warranty":  "warranty {n} months",
      "doc.all.read":     "Read the text of all documents",
      "doc.all.stop":     "Stop reading texts",
      "doc.all.job":      "Reading texts: {i} of {n}",
      "doc.all.done":     "{n} texts read",
      "doc.all.none":     "Every text is already read",
      "doc.auto.on":      "Read the text of new documents: on (this device)",
      "doc.auto.off":     "Read the text of new documents: off (this device)",
      "doc.remind.at":    "Reminders of dates: from {h} (this device)",
      "doc.remind.off":   "Reminders of dates: off (this device)",
      "doc.remind.title": "Reminders of dates",
      "doc.remind.text":  "orOS reminds you 30 days and 7 days before a document expires, on the day it expires, and when its keep-until date has passed. Nothing is ever deleted. Remind me from:",
      "doc.remind.never": "Never on this device",
      "doc.ln.title":     "Linked to",
      "doc.ln.add":       "Link to…",
      "doc.ln.rm":        "Remove the link to {name}",
      "doc.ln.pick":      "Link to an item of another app",
      "doc.ln.app":       "App",
      "doc.ln.search":    "Search",
      "doc.ln.none":      "Nothing found",
      "doc.ln.full":      "A document has at most 30 links",
      "doc.ln.gone":      "That app is not on this device",
      "doc.inbox":        "{n} added from Scanner & PDF",
      "doc.inboxOne":     "Added from Scanner & PDF",
      "doc.lostFile":    "The file is not on this disk any more. If it was moved, Find moved files looks for it.",
      "doc.found":       "{n} moved files found",
      "doc.foundNone":   "No moved files found",
      "doc.exporting":   "Packing {i} of {n}…",
      "doc.exported":    "Exported {n} documents",
      "doc.exportNone":  "No documents to export",
      "doc.exportFail":  "Could not export the documents",
      "doc.exportSkip":  "{n} files were not found and are left out",
      "doc.importing":   "Importing…",
      "doc.imported":    "{n} documents imported",
      "doc.importNone":  "Nothing new in this archive",
      "doc.importBad":   "This is not an orOS documents archive",
      "doc.m.types":     "Types",
      "doc.m.tags":      "Tags",
      "doc.m.corr":      "Senders",
      "doc.m.newType":   "New type",
      "doc.m.newTag":    "New tag",
      "doc.m.newCorr":   "New sender",
      "doc.m.name":      "Name",
      "doc.m.years":     "Keep (years, empty = no suggestion)",
      "doc.m.forever":   "For ever",
      "doc.m.untilEx":   "Until it expires",
      "doc.m.private":   "Private (never shown to the Assistant or Claude)",
      "doc.m.rename":    "Rename {name}",
      "doc.m.delete":    "Delete {name}",
      "doc.m.delMsg":    "Delete “{name}”? Documents that use it keep everything else.",
      "doc.m.delete2":   "Delete",
      "doc.m.used":      "{n} documents",
      "doc.m.keepY":     "keep {n} years",
      "doc.m.keepF":     "keep for ever",
      "doc.m.keepEx":    "keep until it expires",
      "doc.m.ok":        "OK",
      "doc.csv.title":   "Title",
      "doc.csv.type":    "Type",
      "doc.csv.tags":    "Tags",
      "doc.csv.from":    "From",
      "doc.csv.date":    "Date",
      "doc.csv.amount":  "Amount",
      "doc.csv.cur":     "Currency",
      "doc.csv.expires": "Expires",
      "doc.csv.keep":    "Keep until",
      "doc.csv.file":    "File",
      "doc.csv.note":    "Note",
      "doc.ty.ty-receipt":   "Receipt",
      "doc.ty.ty-invoice":   "Invoice",
      "doc.ty.ty-bill":      "Bill",
      "doc.ty.ty-contract":  "Contract",
      "doc.ty.ty-warranty":  "Warranty",
      "doc.ty.ty-insurance": "Insurance",
      "doc.ty.ty-tax":       "Tax",
      "doc.ty.ty-bank":      "Bank",
      "doc.ty.ty-medical":   "Medical",
      "doc.ty.ty-vehicle":   "Vehicle",
      "doc.ty.ty-id":        "ID or passport",
      "doc.ty.ty-cert":      "Certificate",
      "doc.ty.ty-other":     "Other",
      "doc.importDir":       "Imported",
      "doc.zipName":     "Archive"
    },
    el: {
      "doc.tree":        "Αρχειοθήκη",
      "doc.search":      "Αναζήτηση εγγράφων",
      "doc.add":         "Προσθήκη αρχείων",
      "doc.more":        "Περισσότερα",
      "doc.export":      "Εξαγωγή εγγράφων (.zip)",
      "doc.import":      "Εισαγωγή αρχείου (.zip)",
      "doc.manage":      "Τύποι, ετικέτες και αποστολείς",
      "doc.find":        "Εύρεση αρχείων που μετακινήθηκαν",
      "doc.all":         "Όλα",
      "doc.soon":        "Λήγει σύντομα",
      "doc.keep":        "Μπορεί να πεταχτεί",
      "doc.untyped":     "Χωρίς τύπο",
      "doc.anyType":     "Κάθε τύπος",
      "doc.anyTag":      "Κάθε ετικέτα",
      "doc.anyFrom":     "Από οποιονδήποτε",
      "doc.anyYear":     "Κάθε έτος",
      "doc.count":       "{n} έγγραφα",
      "doc.countOne":    "1 έγγραφο",
      "doc.none":        "Κανένα έγγραφο δεν ταιριάζει",
      "doc.intro.title": "Τα χαρτιά σου σε τάξη",
      "doc.intro.body":  "Αποδείξεις, λογαριασμοί, συμβάσεις, εγγυήσεις: δώσε σε κάθε αρχείο τύπο, ετικέτες και ημερομηνίες και βρες το ξανά σε δευτερόλεπτα. Διάλεξε αρχεία οπουδήποτε στο Files και πάτησε «Προσθήκη στην Αρχειοθήκη» ή πρόσθεσε νέα εδώ. Τα αρχεία μένουν εκεί που είναι.",
      "doc.noDate":      "Χωρίς ημερομηνία",
      "doc.expiresIn":   "Λήγει σε {n} ημέρες",
      "doc.expiresToday":"Λήγει σήμερα",
      "doc.expired":     "Έληξε πριν από {n} ημέρες",
      "doc.keepPassed":  "Φυλάχτηκε αρκετά",
      "doc.missing":     "Το αρχείο δεν βρέθηκε",
      "doc.private":     "Ιδιωτικό",
      "doc.dlgTitle":    "Έγγραφο",
      "doc.f.title":     "Τίτλος",
      "doc.f.type":      "Τύπος",
      "doc.f.noType":    "Χωρίς τύπο",
      "doc.f.tags":      "Ετικέτες",
      "doc.f.addTag":    "Νέα ετικέτα",
      "doc.f.rmTag":     "Αφαίρεση ετικέτας {name}",
      "doc.f.from":      "Από",
      "doc.f.fromHint":  "Κατάστημα, εταιρεία, υπηρεσία…",
      "doc.f.date":      "Ημερομηνία εγγράφου",
      "doc.f.amount":    "Ποσό",
      "doc.f.currency":  "Νόμισμα",
      "doc.f.expires":   "Λήγει",
      "doc.f.keep":      "Κράτα έως",
      "doc.f.forever":   "Κράτα για πάντα",
      "doc.f.suggested": "Πρόταση του τύπου. Είναι πρόταση και όχι νομική συμβουλή: άλλαξέ τη αν χρειάζεται.",
      "doc.f.note":      "Σημείωση",
      "doc.f.file":      "Αρχείο",
      "doc.open":        "Άνοιγμα",
      "doc.showFolder":  "Εμφάνιση στον φάκελο",
      "doc.save":        "Αποθήκευση",
      "doc.cancel":      "Άκυρο",
      "doc.close":       "Κλείσιμο",
      "doc.remove":      "Αφαίρεση από την Αρχειοθήκη",
      "doc.removeMsg":   "Να ξεχαστούν τα στοιχεία του «{name}»; Το αρχείο μένει εκεί που είναι.",
      "doc.removed":     "Αφαιρέθηκε από την Αρχειοθήκη. Το αρχείο μένει.",
      "doc.undo":        "Αναίρεση",
      "doc.saved":       "Αποθηκεύτηκε",
      "doc.added":       "{n} αρχεία προστέθηκαν στην Αρχειοθήκη",
      "doc.addedOne":    "Προστέθηκε στην Αρχειοθήκη",
      "doc.already":     "Είναι ήδη στην Αρχειοθήκη",
      "doc.full":        "Η Αρχειοθήκη γέμισε ({n}). Αφαίρεσε κάποια πρώτα.",
      "doc.nearFull":    "{n} έγγραφα: το αρχείο χωράει έως {max}.",
      "doc.addFail":     "Δεν ήταν δυνατή η προσθήκη του {name}",
      "doc.saveFail":    "Δεν ήταν δυνατή η αποθήκευση των εγγράφων σε αυτή τη συσκευή",
      "doc.tx.title":     "Κείμενο",
      "doc.tx.none":      "Το κείμενο δεν έχει διαβαστεί ακόμα.",
      "doc.tx.at":        "Το κείμενο διαβάστηκε {date}: {n} χαρακτήρες.",
      "doc.tx.atPages":   "Το κείμενο διαβάστηκε {date}: {n} χαρακτήρες σε {p} σελίδες.",
      "doc.tx.page":      "— Σελίδα {n} —",
      "doc.tx.openAt":    "Άνοιγμα σε αυτή τη σελίδα",
      "doc.f.sens":       "Ευαίσθητο: ποτέ σε AI",
      "doc.f.sensHint":   "Μένει έξω από τον Βοηθό, το Claude και το orOS Gate. Τα ιατρικά και τα έγγραφα ταυτότητας μένουν πάντα.",
      "doc.f.warranty":   "Εγγύηση, μήνες",
      "doc.f.warrantyHint": "Με την ημερομηνία του εγγράφου, συμπληρώνει τη Λήξη.",
      "doc.f.notice":     "Προθεσμία καταγγελίας",
      "doc.f.noticeN":    "Πόσο πριν τη λήξη",
      "doc.f.days":       "μέρες πριν τη λήξη",
      "doc.f.months":     "μήνες πριν τη λήξη",
      "doc.f.renews":     "Ανανεώνεται μόνο του αν δεν το καταγγείλεις",
      "doc.f.noticeOn":   "Τελευταία μέρα για καταγγελία: {date}. Το orOS σού το θυμίζει 30 και 7 μέρες πριν και την ίδια μέρα.",
      "doc.f.noticeNoEx": "Συμπλήρωσε τη Λήξη (την ημερομηνία που τελειώνει) για να μετρηθεί η τελευταία μέρα καταγγελίας.",
      "doc.ask":          "Ρώτα τα έγγραφα",
      "doc.ask.title":    "Ρώτα τα έγγραφά σου",
      "doc.ask.ph":       "Για παράδειγμα: Πότε μπορώ να καταγγείλω το συμβόλαιο του ρεύματος;",
      "doc.ask.scope":    "Ψάχνει στα {n} έγγραφα που φαίνονται τώρα, σε αυτή τη συσκευή.",
      "doc.ask.find":     "Εύρεση",
      "doc.ask.none":     "Κανένα απόσπασμα δεν έχει αυτές τις λέξεις. Δοκίμασε άλλες λέξεις ή διάβασε το κείμενο περισσότερων εγγράφων (⋯).",
      "doc.ask.noText":   "Κανένα από αυτά τα έγγραφα δεν έχει διαβασμένο κείμενο ακόμα: άνοιξε ένα και πάτησε «Ανάγνωση κειμένου», ή ⋯ › «Ανάγνωση κειμένου όλων των εγγράφων».",
      "doc.ask.page":     "σελίδα {n}",
      "doc.ask.open":     "Άνοιγμα στη σελίδα {n}",
      "doc.ask.local":    "Μένει σε αυτή τη συσκευή",
      "doc.ask.claude":   "Ρώτα το Claude",
      "doc.ask.claudeN":  "Ρώτα το Claude με {n} αποσπάσματα",
      "doc.ask.claude1":  "Ρώτα το Claude με 1 απόσπασμα",
      "doc.ask.hint":     "Το Claude παίρνει μόνο την ερώτησή σου και τα αποσπάσματα με αριθμό, με το έγγραφο και τη σελίδα τους· τα ιδιωτικά και τα ευαίσθητα έγγραφα ποτέ. Το αίτημα αντιγράφεται: επικόλλησέ το στο Claude και στείλ' το εκεί.",
      "doc.ask.noneAi":   "Όλα αυτά τα αποσπάσματα είναι από ιδιωτικά ή ευαίσθητα έγγραφα: μένουν σε αυτή τη συσκευή.",
      "doc.ask.copied":   "Αντιγράφηκε: επικόλλησέ το στο Claude.",
      "doc.ask.copyFail": "Το αίτημα δεν αντιγράφηκε. Επίλεξέ το παρακάτω και αντίγραψέ το.",
      "doc.ask.reqTitle": "Το αίτημα για το Claude",
      "doc.tx.empty":     "Δεν βρέθηκε κείμενο σε αυτό το αρχείο.",
      "doc.tx.wants":     "Διαβάστηκε μόνο το κείμενο του ίδιου του PDF· οι σελίδες του είναι εικόνες. Πάτησε «Νέα ανάγνωση» για αναγνώριση.",
      "doc.tx.kind":      "Κείμενο διαβάζεται από PDF, εικόνες και αρχεία κειμένου.",
      "doc.tx.read":      "Ανάγνωση κειμένου",
      "doc.tx.again":     "Νέα ανάγνωση",
      "doc.tx.show":      "Εμφάνιση κειμένου",
      "doc.tx.reading":   "Διαβάζεται το κείμενο…",
      "doc.tx.step.pdf":  "Ανάγνωση σελίδας {i} από {n}…",
      "doc.tx.step.ocr":  "Αναγνώριση σελίδας {i} από {n}…",
      "doc.tx.done":      "Το κείμενο διαβάστηκε",
      "doc.tx.fail":      "Δεν ήταν δυνατή η ανάγνωση του κειμένου: {name}",
      "doc.tx.offline":   "Η μηχανή αναγνώρισης κειμένου δεν κατέβηκε. Έλεγξε τη σύνδεση και δοκίμασε ξανά.",
      "doc.tx.big":       "Το αρχείο είναι πολύ μεγάλο για ανάγνωση (πάνω από 80 MB).",
      "doc.tx.ocrTitle":  "Αναγνώριση κειμένου σε αυτή τη συσκευή;",
      "doc.tx.ocrBody":   "Οι σαρώσεις και οι φωτογραφίες χρειάζονται τη μηχανή αναγνώρισης κειμένου (Tesseract, αγγλικά και ελληνικά, περίπου 7 MB). Κατεβαίνει μία φορά από τον δικό ιστότοπο του orOS και τρέχει σε αυτή τη συσκευή: τα αρχεία σου δεν φεύγουν ποτέ από εδώ.",
      "doc.tx.ocrOk":     "Λήψη και ανάγνωση",
      "doc.tx.dlgTitle":  "Κείμενο: {name}",
      "doc.tx.copy":      "Αντιγραφή",
      "doc.tx.copied":    "Αντιγράφηκε",
      "doc.tx.close":     "Κλείσιμο",
      "doc.sg.title":     "Από το κείμενο:",
      "doc.sg.use":       "Συμπλήρωση",
      "doc.sg.hint":      "Συμπληρώνει μόνο τα κενά πεδία.",
      "doc.sg.expires":   "λήγει {date}",
      "doc.sg.noticeD":   "καταγγελία {n} μέρες πριν τη λήξη",
      "doc.sg.noticeM":   "καταγγελία {n} μήνες πριν τη λήξη",
      "doc.sg.renews":    "ανανεώνεται μόνο του",
      "doc.sg.warranty":  "εγγύηση {n} μήνες",
      "doc.all.read":     "Ανάγνωση κειμένου όλων των εγγράφων",
      "doc.all.stop":     "Διακοπή ανάγνωσης κειμένων",
      "doc.all.job":      "Ανάγνωση κειμένων: {i} από {n}",
      "doc.all.done":     "Διαβάστηκαν {n} κείμενα",
      "doc.all.none":     "Όλα τα κείμενα έχουν ήδη διαβαστεί",
      "doc.auto.on":      "Ανάγνωση κειμένου νέων εγγράφων: ναι (αυτή η συσκευή)",
      "doc.auto.off":     "Ανάγνωση κειμένου νέων εγγράφων: όχι (αυτή η συσκευή)",
      "doc.remind.at":    "Υπενθυμίσεις ημερομηνιών: από τις {h} (αυτή η συσκευή)",
      "doc.remind.off":   "Υπενθυμίσεις ημερομηνιών: όχι (αυτή η συσκευή)",
      "doc.remind.title": "Υπενθυμίσεις ημερομηνιών",
      "doc.remind.text":  "Το orOS σού θυμίζει 30 και 7 μέρες πριν λήξει ένα έγγραφο, την ημέρα που λήγει, και όταν περάσει η ημερομηνία «Κράτα έως». Τίποτα δεν διαγράφεται ποτέ. Θύμισέ μου από τις:",
      "doc.remind.never": "Ποτέ σε αυτή τη συσκευή",
      "doc.ln.title":     "Συνδέεται με",
      "doc.ln.add":       "Σύνδεση με…",
      "doc.ln.rm":        "Αφαίρεση της σύνδεσης με {name}",
      "doc.ln.pick":      "Σύνδεση με εγγραφή άλλης εφαρμογής",
      "doc.ln.app":       "Εφαρμογή",
      "doc.ln.search":    "Αναζήτηση",
      "doc.ln.none":      "Δεν βρέθηκε τίποτα",
      "doc.ln.full":      "Ένα έγγραφο έχει έως 30 συνδέσεις",
      "doc.ln.gone":      "Αυτή η εφαρμογή δεν υπάρχει σε αυτή τη συσκευή",
      "doc.inbox":        "Προστέθηκαν {n} από το Scanner & PDF",
      "doc.inboxOne":     "Προστέθηκε από το Scanner & PDF",
      "doc.lostFile":    "Το αρχείο δεν είναι πια στον δίσκο. Αν μετακινήθηκε, η «Εύρεση αρχείων που μετακινήθηκαν» το ψάχνει.",
      "doc.found":       "Βρέθηκαν {n} αρχεία που μετακινήθηκαν",
      "doc.foundNone":   "Δεν βρέθηκαν αρχεία που μετακινήθηκαν",
      "doc.exporting":   "Πακετάρισμα {i} από {n}…",
      "doc.exported":    "Εξάχθηκαν {n} έγγραφα",
      "doc.exportNone":  "Δεν υπάρχουν έγγραφα για εξαγωγή",
      "doc.exportFail":  "Δεν ήταν δυνατή η εξαγωγή των εγγράφων",
      "doc.exportSkip":  "{n} αρχεία δεν βρέθηκαν και έμειναν έξω",
      "doc.importing":   "Εισαγωγή…",
      "doc.imported":    "Εισήχθησαν {n} έγγραφα",
      "doc.importNone":  "Τίποτα καινούργιο σε αυτό το αρχείο",
      "doc.importBad":   "Αυτό δεν είναι αρχείο εγγράφων του orOS",
      "doc.m.types":     "Τύποι",
      "doc.m.tags":      "Ετικέτες",
      "doc.m.corr":      "Αποστολείς",
      "doc.m.newType":   "Νέος τύπος",
      "doc.m.newTag":    "Νέα ετικέτα",
      "doc.m.newCorr":   "Νέος αποστολέας",
      "doc.m.name":      "Όνομα",
      "doc.m.years":     "Διατήρηση (έτη, κενό = χωρίς πρόταση)",
      "doc.m.forever":   "Για πάντα",
      "doc.m.untilEx":   "Μέχρι να λήξει",
      "doc.m.private":   "Ιδιωτικό (δεν το βλέπουν ποτέ ο Assistant και ο Claude)",
      "doc.m.rename":    "Μετονομασία {name}",
      "doc.m.delete":    "Διαγραφή {name}",
      "doc.m.delMsg":    "Διαγραφή του «{name}»; Τα έγγραφα που το έχουν κρατούν όλα τα άλλα.",
      "doc.m.delete2":   "Διαγραφή",
      "doc.m.used":      "{n} έγγραφα",
      "doc.m.keepY":     "διατήρηση {n} έτη",
      "doc.m.keepF":     "διατήρηση για πάντα",
      "doc.m.keepEx":    "διατήρηση μέχρι τη λήξη",
      "doc.m.ok":        "OK",
      "doc.csv.title":   "Τίτλος",
      "doc.csv.type":    "Τύπος",
      "doc.csv.tags":    "Ετικέτες",
      "doc.csv.from":    "Από",
      "doc.csv.date":    "Ημερομηνία",
      "doc.csv.amount":  "Ποσό",
      "doc.csv.cur":     "Νόμισμα",
      "doc.csv.expires": "Λήξη",
      "doc.csv.keep":    "Κράτα έως",
      "doc.csv.file":    "Αρχείο",
      "doc.csv.note":    "Σημείωση",
      "doc.ty.ty-receipt":   "Απόδειξη",
      "doc.ty.ty-invoice":   "Τιμολόγιο",
      "doc.ty.ty-bill":      "Λογαριασμός",
      "doc.ty.ty-contract":  "Σύμβαση",
      "doc.ty.ty-warranty":  "Εγγύηση",
      "doc.ty.ty-insurance": "Ασφάλιση",
      "doc.ty.ty-tax":       "Φορολογικό",
      "doc.ty.ty-bank":      "Τράπεζα",
      "doc.ty.ty-medical":   "Ιατρικό",
      "doc.ty.ty-vehicle":   "Όχημα",
      "doc.ty.ty-id":        "Ταυτότητα ή διαβατήριο",
      "doc.ty.ty-cert":      "Πιστοποιητικό",
      "doc.ty.ty-other":     "Άλλο",
      "doc.importDir":       "Εισαγωγή",
      "doc.zipName":     "Αρχειοθήκη"
    }
  };
  if (window.orosI18n) window.orosI18n.table(STRINGS, "files", LANG);
  CORE.setNames(function (id) { var k = "doc.ty." + id, v = STRINGS[LANG] && STRINGS[LANG][k]; return v && v !== k ? v : ""; });

  function t(k, vars) {
    var s = (STRINGS[LANG] && STRINGS[LANG][k]) || STRINGS.en[k] || k;
    if (vars) Object.keys(vars).forEach(function (v) { s = s.split("{" + v + "}").join(String(vars[v])); });
    return s;
  }

  var ICON = {
    ask:    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M9.5 8.5a2.5 2.5 0 1 1 3.3 2.4c-.5.2-.8.6-.8 1.1M12 14.5h.01"/></svg>',
    doc:    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M8 13h8M8 17h5"/></svg>',
    box:    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/></svg>',
    image:  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>',
    plus:   '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    more:   '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
    warn:   '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>',
    lock:   '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    x:      '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>',
    edit:   '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>',
    trash:  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>'
  };
  var IMG_EXT = ["jpg", "jpeg", "png", "webp", "gif", "bmp", "avif", "heic", "tif", "tiff"];

  // ---------- state ----------
  var ctx = null;
  var active = false;
  var state = CORE.norm(null);
  var q = { text: "", ty: "", tg: "", co: "", year: "", flag: "" };   // memory only (R10)
  var missing = {};          // path → true: stat failed this session
  var renderToken = 0;
  var busy = false;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function iconBtn(cls, svg, title, fn) {
    var b = el("button", cls);
    b.type = "button";
    b.innerHTML = svg;
    b.title = title;
    b.setAttribute("aria-label", title);
    b.addEventListener("click", fn);
    return b;
  }
  function textBtn(cls, label, fn) {
    var b = el("button", cls, label);
    b.type = "button";
    if (fn) b.addEventListener("click", fn);
    return b;
  }
  function toast(s) { if (ctx && ctx.toast) ctx.toast(s); }
  function disk() { return ctx && ctx.fs ? ctx.fs() : null; }
  function vault() {
    try { var v = ctx && ctx.vault ? ctx.vault() : null; return (v && typeof v.manifestEntry === "function") ? v : null; }
    catch (e) { return null; }
  }
  function syncApi() {
    try { return (window.parent && window.parent !== window && window.parent.orosSync) || null; } catch (e) { return null; }
  }
  function today() { return CORE.isoDay(Date.now()); }
  function baseName(p) { return p.slice(p.lastIndexOf("/") + 1); }
  function parentOf(p) { var i = p.lastIndexOf("/"); return i > 0 ? p.slice(0, i) : p; }
  function extOf(n) { var i = n.lastIndexOf("."); return i > 0 ? n.slice(i + 1).toLowerCase() : ""; }
  function saveView() { try { localStorage.setItem(VIEW_LS, JSON.stringify({ on: active })); } catch (e) {} }
  function readView() { try { return JSON.parse(localStorage.getItem(VIEW_LS) || "null"); } catch (e) { return null; } }
  function fmtDay(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
    if (!m) return "";
    try { return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(LOC, { day: "numeric", month: "short", year: "numeric" }); }
    catch (e) { return s; }
  }
  function fmtAmount(d) {
    if (d.amt == null) return "";
    try {
      return d.cur ? new Intl.NumberFormat(LOC, { style: "currency", currency: d.cur }).format(d.amt)
                   : new Intl.NumberFormat(LOC, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(d.amt);
    } catch (e) { return String(d.amt) + (d.cur ? " " + d.cur : ""); }
  }

  // ---------- storage + sync (slice "files-docs") ----------
  function load() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(CORE.KEY)); } catch (e) { raw = null; }
    state = CORE.norm(raw);
  }
  // R27: only a real change stamps, stores and marks sync dirty;
  // R30: a failed write is said once, never swallowed.
  function commit(next) {
    if (next === state || JSON.stringify(next) === JSON.stringify(state)) return false;
    state = next;
    try { localStorage.setItem(CORE.KEY, JSON.stringify(state)); }
    catch (e) { toast(t("doc.saveFail")); }
    var api = syncApi();
    if (api && typeof api.markDirty === "function") api.markDirty();
    if (active) paint();
    if (ctx && ctx.onChange) ctx.onChange();
    return true;
  }
  function registerSync() {
    var api = syncApi();
    if (!api || typeof api.registerSlice !== "function") return;
    api.registerSlice(CORE.SLICE, function () {
      return CORE.norm(state);
    }, function (incoming) {
      // R6: a pull never marks dirty.
      var next = CORE.norm(incoming);
      if (JSON.stringify(next) === JSON.stringify(state)) return;
      state = next;
      try { localStorage.setItem(CORE.KEY, JSON.stringify(state)); } catch (e) {}
      if (active && !document.querySelector("dialog.doc-dlg[open]")) paint();
      if (ctx && ctx.onChange) ctx.onChange();
    }, CORE.KEY, CORE.merge);
  }

  // ---------- adding ----------
  function hashOf(p) {
    var v = vault(), e = v ? v.manifestEntry(p) : null;
    if (e && typeof e.h === "string") return Promise.resolve(e.h);
    var fs = disk();
    if (!fs || !window.crypto || !crypto.subtle) return Promise.resolve("");
    return fs.stat(p).then(function (st) {
      if (!st || st.dir || (st.size || 0) > 64 * 1048576) return "";
      return fs.read(p).then(function (b) { return b.arrayBuffer(); }).then(function (buf) {
        return crypto.subtle.digest("SHA-256", buf);
      }).then(function (h) {
        var a = new Uint8Array(h), s = "";
        for (var i = 0; i < a.length; i++) s += (a[i] < 16 ? "0" : "") + a[i].toString(16);
        return s;
      });
    }).catch(function () { return ""; });
  }
  function add(paths, quiet) {
    var fs = disk();
    paths = (paths || []).filter(function (p) { return CORE.isDiskPath(p); });
    if (!fs || !paths.length) return Promise.resolve([]);
    var fresh = paths.filter(function (p) { return !CORE.docAt(state, p); });
    if (!fresh.length) {
      if (!quiet) toast(t("doc.already"));
      if (paths.length === 1) { var d0 = CORE.docAt(state, paths[0]); if (d0) openDoc(d0.id); }
      return Promise.resolve([]);
    }
    if (state.docs.length + fresh.length > CORE.MAX_DOCS) {
      toast(t("doc.full", { n: CORE.MAX_DOCS }));
      return Promise.resolve([]);
    }
    var files = [];
    var chain = Promise.resolve();
    fresh.forEach(function (p) {
      chain = chain.then(function () {
        return fs.stat(p).then(function (st) {
          if (!st || st.dir) return null;
          return hashOf(p).then(function (h) {
            files.push({ p: p, mtime: st.mtime || st.modified || Date.now(), h: h || undefined });
          });
        }, function () { toast(t("doc.addFail", { name: baseName(p) })); });
      });
    });
    return chain.then(function () {
      var r = CORE.addFiles(state, files, Date.now());
      commit(r.state);
      if (!quiet) {
        if (r.added.length === 1) toast(t("doc.addedOne"));
        else if (r.added.length) toast(t("doc.added", { n: r.added.length }));
        if (state.docs.length >= CORE.WARN_DOCS) toast(t("doc.nearFull", { n: state.docs.length, max: CORE.MAX_DOCS }));
      }
      if (r.added.length === 1 && !quiet) openDoc(r.added[0]);
      if (autoRead() && r.added.length) enqueue(r.added);
      return r.added;
    });
  }
  // New files from the device go to Documents/<year>/ (R33: the
  // shell's own file dialog), then become documents.
  function pickAndAdd() {
    var host = ctx && ctx.dialogHost ? ctx.dialogHost() : null;
    var pick;
    if (host && typeof host.openFiles === "function") pick = host.openFiles("*/*");
    else if (host && typeof host.openFile === "function") pick = host.openFile("*/*").then(function (f) { return f ? [f] : null; });
    else pick = new Promise(function (resolve) {
      var inp = document.createElement("input");
      inp.type = "file"; inp.multiple = true;
      inp.addEventListener("change", function () { resolve(inp.files && inp.files.length ? Array.prototype.slice.call(inp.files) : null); });
      inp.click();
    });
    pick.then(function (list) {
      if (!list || !list.length) return;
      writeNew(list).then(function (paths) { if (paths.length) add(paths); });
    });
  }
  function ensureDir(fs, dir) {
    var parts = dir.slice(CORE.ROOT.length + 1).split("/"), p = CORE.ROOT, chain = Promise.resolve();
    parts.forEach(function (seg) {
      p += "/" + seg;
      var here = p;
      chain = chain.then(function () {
        return fs.stat(here).then(function (st) { if (!st || !st.dir) return fs.mkdir(here); }, function () { return fs.mkdir(here); });
      });
    });
    return chain;
  }
  function writeNew(files) {
    var fs = disk(), dir = CORE.addDir(Date.now()), out = [];
    if (!fs) return Promise.resolve(out);
    return ensureDir(fs, dir).then(function () {
      return fs.ls(dir).catch(function () { return []; });
    }).then(function (list) {
      var taken = (list || []).map(function (e) { return e.name; });
      var chain = Promise.resolve();
      Array.prototype.forEach.call(files, function (f) {
        chain = chain.then(function () {
          var name = String(f.name || "document").replace(/[\/\\:*?"<>|\u0000-\u001f]/g, "_");
          if (name === ".trash" || name === ".docs") name = "_" + name.slice(1);
          name = ctx.uniqueName(name, taken);
          taken.push(name);
          var p = dir + "/" + name;
          return fs.write(p, f).then(function () { out.push(p); }, function () { toast(t("doc.addFail", { name: name })); });
        });
      });
      return chain;
    }).then(function () {
      if (ctx && ctx.onDiskChanged) ctx.onDiskChanged();
      return out;
    }, function () { return out; });
  }

  // ---------- moves (called by files.js after its own move/rename) ----------
  function carry(from, to) { commit(CORE.carry(state, from, to, Date.now())); }
  function relocate(quiet) {
    var v = vault();
    if (!v || typeof v.localPaths !== "function") { if (!quiet) toast(t("doc.foundNone")); return Promise.resolve(0); }
    var entries = v.localPaths().map(function (p) { var e = v.manifestEntry(p); return { p: p, h: e && e.h }; });
    var r = CORE.relocate(state, entries, Date.now());
    if (r.moved) { missing = {}; commit(r.state); }
    if (!quiet) toast(r.moved ? t("doc.found", { n: r.moved }) : t("doc.foundNone"));
    return Promise.resolve(r.moved);
  }

  // ---------- text (wave W2) ----------
  // Each document's text lives in CORE.textPath(id) (a plain file the
  // disk syncs); doc.x.tx = { at, src, n, h?, w? } says it was read
  // (w: a PDF whose pictures still wait for recognition). In memory,
  // texts[id] keeps the folded start of each text for search.
  var OCR_FLAG = "oros-files-docs-ocr";        // device-local "1": the engine download was agreed to
  var AUTO_LS = "oros-files-docs-auto";        // device-local "1": read the text of new documents
  var INBOX_LS = "oros-files-docs-inbox";      // device-local [{ p, at, from }] (Scanner & PDF)
  var TEXT_KEEP = 20000;                        // characters of each text kept for search
  var TOMB_TEXT_DAYS = 7;                       // a removed document's text goes after this
  var texts = {};
  var textsToken = 0;
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  function txOf(d) { return d && d.x && d.x.tx && typeof d.x.tx === "object" ? d.x.tx : null; }
  function verQ() { return ctx && ctx.ver ? "?v=" + encodeURIComponent(ctx.ver) : ""; }
  var readP = null;
  function readMod() {
    if (window.OrosDocsRead) return Promise.resolve(window.OrosDocsRead);
    if (readP) return readP;
    readP = new Promise(function (res, rej) {
      var sc = document.createElement("script");
      sc.src = "docs-read.js" + verQ();
      sc.onload = function () { window.OrosDocsRead ? res(window.OrosDocsRead) : rej(new Error("read")); };
      sc.onerror = function () { readP = null; sc.remove(); rej(new Error("read")); };
      document.body.appendChild(sc);
    });
    return readP;
  }
  function ocrAllowed(ask) {
    if (lsGet(OCR_FLAG) === "1") return Promise.resolve(true);
    if (!ask) return Promise.resolve(false);
    return confirmBox(t("doc.tx.ocrTitle"), t("doc.tx.ocrBody"), t("doc.tx.ocrOk"), "primary").then(function (yes) {
      if (yes) lsSet(OCR_FLAG, "1");
      return yes;
    });
  }
  // o { ask: may ask for the engine, quiet: no toasts, job, onStep }
  function readDoc(id, o) {
    o = o || {};
    var d = CORE.getDoc(state, id), fs = disk();
    if (!d || !fs) return Promise.resolve(false);
    var job = o.job || { stop: false };
    function run(R, may) { return R.read(d.p, { fs: fs, pdfOpen: ctx && ctx.pdfOpen, ocr: may, job: job, onStep: o.onStep }); }
    return readMod().then(function (R) {
      if (!R.canRead(d.p)) { if (!o.quiet) toast(t("doc.tx.kind")); return false; }
      return ocrAllowed(false).then(function (may) {
        return run(R, may).then(function (r) {
          if (!r.needOcr || may || !o.ask) return r;
          return ocrAllowed(true).then(function (yes) { return yes ? run(R, true) : r; });
        });
      }).then(function (r) {
        if (job.stop) return false;
        return storeText(id, r);
      });
    }).then(null, function (e) {
      if (!o.quiet) {
        var c = e && e.code;
        toast(c === "offline" ? t("doc.tx.offline") : c === "big" ? t("doc.tx.big") : c === "kind" ? t("doc.tx.kind")
              : t("doc.tx.fail", { name: d.t || baseName(d.p) }));
      }
      return false;
    });
  }
  function storeText(id, r) {
    var fs = disk(), T = window.OrosDocsText, d0 = CORE.getDoc(state, id);
    if (!fs || !T || !d0) return Promise.resolve(false);
    if (!r.src) return Promise.resolve(false);           // a picture, not recognised: nothing to keep
    var text = T.clean(r.text);
    return ensureDir(fs, CORE.TEXT_DIR).then(function () {
      return fs.writeText(CORE.textPath(id), text);
    }).then(function () { return hashOf(d0.p); }).then(function (h) {
      var cur = CORE.getDoc(state, id);
      if (!cur) return false;
      var next = JSON.parse(JSON.stringify(cur));
      var tx = { at: Date.now(), src: r.src || "pdf", n: text.length };
      if (h) tx.h = h;
      // DOCS-ASK E1: pg = the pages the text marks (form feeds), so
      // "Read the text of all documents" knows which PDFs, read before
      // pages were kept, to read once more.
      if (T.hasPages && T.hasPages(text)) tx.pg = T.pages(text).length;
      if (r.needOcr) tx.w = 1;
      next.x = Object.assign({}, next.x || {}, { tx: tx });
      if (h && !next.h) next.h = h;
      texts[id] = CORE.fold(text.slice(0, TEXT_KEEP));
      commit(CORE.putDoc(state, next, Date.now()));
      if (ctx && ctx.onDiskChanged) ctx.onDiskChanged();
      return true;
    });
  }
  function textOf(id) {
    var fs = disk();
    if (!fs) return Promise.resolve("");
    return fs.readText(CORE.textPath(id)).then(function (s) { return String(s || ""); }, function () { return ""; });
  }
  // The folded texts for search, a few at a time after the first paint.
  function loadTexts() {
    var token = ++textsToken, list = state.docs.filter(function (d) { return txOf(d) && texts[d.id] == null; }), i = 0, got = 0;
    function next() {
      if (token !== textsToken || i >= list.length) return Promise.resolve();
      var d = list[i++];
      return textOf(d.id).then(function (s) {
        texts[d.id] = CORE.fold(s.slice(0, TEXT_KEEP));
        if (s) got++;
        return next();
      });
    }
    return Promise.all([next(), next(), next(), next()]).then(function () {
      if (token === textsToken && got && q.text) schedulePaint();
    });
  }
  // Texts of documents removed more than a week ago (the Undo is long
  // gone) leave the disk; a text whose document is unknown here stays:
  // it may belong to a document that has not synced to this device yet.
  function sweepTexts() {
    var fs = disk();
    if (!fs) return;
    fs.ls(CORE.TEXT_DIR).then(function (list) {
      var now = Date.now();
      (list || []).forEach(function (e) {
        var m = /^(d-[a-z0-9]+)\.txt$/.exec(e && e.name || "");
        if (!m || CORE.getDoc(state, m[1])) return;
        var tomb = state.tombs[m[1]];
        if (tomb && now - tomb > TOMB_TEXT_DAYS * 864e5) fs.rm(CORE.textPath(m[1])).catch(function () {});
      });
    }, function () {});
  }

  // One document after another, in the background.
  var queue = [], qJob = null, qDone = 0, qTotal = 0;
  function enqueue(ids) {
    ids.forEach(function (id) { if (queue.indexOf(id) === -1) queue.push(id); });
    qTotal = qDone + queue.length + (qJob ? 1 : 0);
    if (!qJob) pump();
  }
  function pump() {
    if (!queue.length) {
      var n = qDone;
      qJob = null; qDone = qTotal = 0;
      if (ctx && ctx.setJob) ctx.setJob("");
      if (window.OrosDocsRead) window.OrosDocsRead.release();
      if (n > 1) toast(t("doc.all.done", { n: n }));
      return;
    }
    qJob = qJob || { stop: false };
    var job = qJob, id = queue.shift();
    if (ctx && ctx.setJob && qTotal > 1) ctx.setJob(t("doc.all.job", { i: Math.min(qTotal, qDone + 1), n: qTotal }));
    readDoc(id, { quiet: true, job: job }).then(function (ok) {
      if (ok) qDone++;
      if (job.stop) queue = [];
      setTimeout(pump, 30);
    });
  }
  function readAll() {
    if (qJob) { qJob.stop = true; queue = []; return; }
    var flag = lsGet(OCR_FLAG) === "1";
    readMod().then(function (R) {
      var ids = state.docs.filter(function (d) {
        var x = txOf(d);
        return R.canRead(d.p) && !missing[d.p] && (!x || (x.w && flag) || needsPages(d, x));
      }).map(function (d) { return d.id; });
      if (!ids.length) { toast(t("doc.all.none")); return; }
      ocrAllowed(true).then(function () { enqueue(ids); });
    }, function () { toast(t("doc.tx.offline")); });
  }
  // A PDF read before DOCS-ASK E1 has its text but not where its pages
  // start: reading it again (its own text, quick) adds the pages.
  function needsPages(d, x) { return !!x && !x.pg && x.n > 0 && /\.pdf$/i.test(d.p); }
  function autoRead() { return lsGet(AUTO_LS) === "1"; }
  // Scanner & PDF › Save › In Files › "Also add it to Documents".
  function takeInbox() {
    var raw = lsGet(INBOX_LS), list = null;
    if (!raw) return;
    lsSet(INBOX_LS, null);
    try { list = JSON.parse(raw); } catch (e) { list = null; }
    if (!Array.isArray(list)) return;
    var paths = list.map(function (x) { return x && typeof x.p === "string" ? x.p : ""; }).filter(CORE.isDiskPath);
    if (!paths.length) return;
    add(paths, true).then(function (ids) {
      if (!ids.length) return;
      toast(ids.length === 1 ? t("doc.inboxOne") : t("doc.inbox", { n: ids.length }));
      enqueue(ids);          // their PDFs carry their own text: quick, no recognition needed
    });
  }

  // ---------- panel ----------
  function ensurePanel() {
    if ($("doc-panel")) return;
    var bar = el("div", "dbx-bar doc-bar");
    bar.id = "doc-bar";
    var title = el("strong", "doc-title", t("doc.tree"));
    bar.appendChild(title);
    var sw = el("label", "doc-search");
    var inp = el("input");
    inp.type = "search";
    inp.id = "doc-q";
    inp.placeholder = t("doc.search");
    inp.setAttribute("aria-label", t("doc.search"));
    inp.autocomplete = "off";
    inp.spellcheck = false;
    inp.addEventListener("input", function () { q.text = inp.value; paintList(); });
    sw.appendChild(inp);
    bar.appendChild(sw);
    bar.appendChild(iconBtn("tool", ICON.ask, t("doc.ask"), openAsk));
    bar.appendChild(iconBtn("tool", ICON.plus, t("doc.add"), pickAndAdd));
    var more = iconBtn("tool", ICON.more, t("doc.more"), function (e) { openMore(e.currentTarget); });
    more.id = "doc-more";
    more.setAttribute("aria-haspopup", "menu");
    bar.appendChild(more);
    var host = $("bar");
    if (host) host.appendChild(bar);

    var panel = el("section", "dbx-panel doc-panel");
    panel.id = "doc-panel";
    var chips = el("div", "doc-chips");
    chips.id = "doc-chips";
    chips.setAttribute("role", "toolbar");
    panel.appendChild(chips);
    var ul = el("ul", "dbx-list doc-list");
    ul.id = "doc-entries";
    panel.appendChild(ul);
    var msg = el("div", "dbx-msg");
    msg.id = "doc-msg";
    msg.hidden = true;
    panel.appendChild(msg);
    var st = el("div", "dbx-status");
    st.id = "doc-status";
    panel.appendChild(st);
    var split = $("split");
    if (split) split.appendChild(panel);
  }

  function select(id, label, options, value, onChange) {
    var s = el("select", "doc-sel");
    s.id = id;
    s.setAttribute("aria-label", label);
    options.forEach(function (o) {
      var op = el("option", "", o[1]);
      op.value = o[0];
      s.appendChild(op);
    });
    s.value = value;
    if (s.value !== value) s.value = "";
    s.classList.toggle("on", !!s.value);
    s.addEventListener("change", function () { onChange(s.value); });
    return s;
  }
  function chip(label, on, fn) {
    var b = textBtn("doc-chip" + (on ? " on" : ""), label, fn);
    b.setAttribute("aria-pressed", on ? "true" : "false");
    return b;
  }

  function paintChips() {
    var host = $("doc-chips");
    host.innerHTML = "";
    var c = CORE.counts(state, today());
    host.appendChild(chip(t("doc.all") + " " + c.all, !q.flag, function () { q.flag = ""; paint(); }));
    if (c.soon || q.flag === "soon") host.appendChild(chip(t("doc.soon") + " " + c.soon, q.flag === "soon", function () { q.flag = q.flag === "soon" ? "" : "soon"; paint(); }));
    if (c.keep || q.flag === "keep") host.appendChild(chip(t("doc.keep") + " " + c.keep, q.flag === "keep", function () { q.flag = q.flag === "keep" ? "" : "keep"; paint(); }));
    if (c.untyped || q.flag === "untyped") host.appendChild(chip(t("doc.untyped") + " " + c.untyped, q.flag === "untyped", function () { q.flag = q.flag === "untyped" ? "" : "untyped"; paint(); }));
    var used = { ty: {}, tg: {}, co: {} };
    state.docs.forEach(function (d) {
      if (d.ty) used.ty[d.ty] = true;
      if (d.co) used.co[d.co] = true;
      d.tg.forEach(function (x) { used.tg[x] = true; });
    });
    var tys = CORE.types(state, LANG).filter(function (x) { return used.ty[x.id] || q.ty === x.id; });
    if (tys.length) host.appendChild(select("doc-f-ty", t("doc.f.type"), [["", t("doc.anyType")]].concat(tys.map(function (x) { return [x.id, x.name]; })), q.ty, function (v) { q.ty = v; paint(); }));
    var tgs = CORE.tagsSorted(state, LANG).filter(function (x) { return used.tg[x.id] || q.tg === x.id; });
    if (tgs.length) host.appendChild(select("doc-f-tg", t("doc.f.tags"), [["", t("doc.anyTag")]].concat(tgs.map(function (x) { return [x.id, x.n]; })), q.tg, function (v) { q.tg = v; paint(); }));
    var cos = CORE.corrSorted(state, LANG).filter(function (x) { return used.co[x.id] || q.co === x.id; });
    if (cos.length) host.appendChild(select("doc-f-co", t("doc.f.from"), [["", t("doc.anyFrom")]].concat(cos.map(function (x) { return [x.id, x.n]; })), q.co, function (v) { q.co = v; paint(); }));
    var ys = CORE.years(state);
    if (ys.length > 1 || q.year) host.appendChild(select("doc-f-y", t("doc.f.date"), [["", t("doc.anyYear")]].concat(ys.map(function (y) { return [y, y]; })), q.year, function (v) { q.year = v; paint(); }));
    host.hidden = !state.docs.length;
  }

  function badge(d) {
    var n = CORE.expiresIn(d, today());
    if (missing[d.p]) return { cls: "warn", text: t("doc.missing"), icon: ICON.warn };
    if (n !== null && n < 0) return { cls: "warn", text: t("doc.expired", { n: -n }), icon: ICON.warn };
    if (n === 0) return { cls: "warn", text: t("doc.expiresToday"), icon: ICON.warn };
    if (n !== null && n <= 30) return { cls: "soon", text: t("doc.expiresIn", { n: n }) };
    if (CORE.keepPassed(d, today())) return { cls: "keep", text: t("doc.keepPassed") };
    return null;
  }

  function paintList() {
    var ul = $("doc-entries"), msg = $("doc-msg"), st = $("doc-status");
    ul.innerHTML = "";
    if (!state.docs.length) {
      ul.hidden = true;
      msg.hidden = false;
      msg.innerHTML = "";
      var ic = el("span", "dbx-lock");
      ic.innerHTML = ICON.box;
      msg.appendChild(ic);
      msg.appendChild(el("strong", "", t("doc.intro.title")));
      msg.appendChild(el("p", "", t("doc.intro.body")));
      var a = textBtn("pv-btn primary", t("doc.add"), pickAndAdd);
      msg.appendChild(a);
      st.textContent = "";
      return;
    }
    msg.hidden = true;
    ul.hidden = false;
    var rows = CORE.filter(state, q, today(), LANG, function (d) { return texts[d.id] || ""; });
    if (!rows.length) {
      var li0 = el("li", "doc-none", t("doc.none"));
      ul.appendChild(li0);
    }
    rows.forEach(function (d) { ul.appendChild(row(d)); });
    st.textContent = rows.length === 1 ? t("doc.countOne") : t("doc.count", { n: rows.length });
  }

  function row(d) {
    var li = el("li", "entry doc-row");
    li.tabIndex = 0;
    li.dataset.id = d.id;
    var g = el("span", "glyph");
    g.innerHTML = IMG_EXT.indexOf(extOf(d.p)) !== -1 ? ICON.image : ICON.doc;
    li.appendChild(g);
    var main = el("span", "doc-main");
    main.appendChild(el("span", "ename", d.t || baseName(d.p)));
    var sub = el("span", "doc-sub");
    var ty = CORE.typeOf(state, d.ty, LANG);
    if (ty) sub.appendChild(el("span", "doc-type", ty.name));
    var co = null;
    state.corr.forEach(function (c) { if (c.id === d.co) co = c; });
    if (co) sub.appendChild(el("span", "doc-from", co.n));
    d.tg.forEach(function (id) {
      state.tags.forEach(function (tg) {
        if (tg.id !== id) return;
        var s = el("span", "doc-tag", tg.n);
        if (tg.c != null) s.dataset.c = String(tg.c);
        sub.appendChild(s);
      });
    });
    if (CORE.isPrivate(state, d)) {
      var pv = el("span", "doc-pv");
      pv.innerHTML = ICON.lock;
      pv.title = t("doc.private");
      pv.setAttribute("aria-label", t("doc.private"));
      sub.appendChild(pv);
    }
    var b = badge(d);
    if (b) {
      var bb = el("span", "doc-badge " + b.cls);
      if (b.icon) bb.innerHTML = b.icon;
      bb.appendChild(el("span", "", b.text));
      sub.appendChild(bb);
    }
    main.appendChild(sub);
    li.appendChild(main);
    var right = el("span", "doc-right");
    right.appendChild(el("span", "col-date", d.d ? fmtDay(d.d) : t("doc.noDate")));
    var amt = fmtAmount(d);
    if (amt) right.appendChild(el("span", "col-size", amt));
    li.appendChild(right);
    li.addEventListener("click", function () { openDoc(d.id); });
    li.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDoc(d.id); } });
    return li;
  }

  // Which files are gone (stat fails); the list says so. A few at a
  // time, after the first paint.
  function checkMissing() {
    var fs = disk(), token = renderToken;
    if (!fs) return;
    var list = state.docs.slice(0, 600), i = 0;
    function next() {
      if (token !== renderToken || i >= list.length) return;
      var d = list[i++];
      fs.stat(d.p).then(function (st) { return !!st; }, function () { return false; }).then(function (ok) {
        if (token !== renderToken) return;
        if (!ok && !missing[d.p]) { missing[d.p] = true; schedulePaint(); }
        else if (ok && missing[d.p]) { delete missing[d.p]; schedulePaint(); }
        next();
      });
    }
    next(); next(); next();
  }
  var paintTimer = 0;
  function schedulePaint() {
    if (paintTimer) return;
    paintTimer = setTimeout(function () { paintTimer = 0; if (active) paintList(); }, 120);
  }

  function paint() {
    if (!active) return;
    paintChips();
    paintList();
  }

  // ---------- the "More" menu ----------
  function openMore(anchor) {
    var old = $("doc-menu");
    if (old) { old.remove(); return; }
    var m = el("div", "doc-menu");
    m.id = "doc-menu";
    m.setAttribute("role", "menu");
    [[qJob ? "doc.all.stop" : "doc.all.read", readAll],
     [autoRead() ? "doc.auto.on" : "doc.auto.off", function () { lsSet(AUTO_LS, autoRead() ? null : "1"); toast(t(autoRead() ? "doc.auto.on" : "doc.auto.off")); }],
     [remindLabel(), openRemind, true],
     ["doc.export", exportDocs], ["doc.import", importArchive], ["doc.manage", openManage], ["doc.find", function () { relocate(false); }]].forEach(function (it) {
      var b = textBtn("", it[2] ? it[0] : t(it[0]), function () { close(); it[1](); });
      b.setAttribute("role", "menuitem");
      m.appendChild(b);
    });
    document.body.appendChild(m);
    var r = anchor.getBoundingClientRect();
    m.style.top = Math.round(r.bottom + 4) + "px";
    m.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + "px";
    var first = m.querySelector("button");
    if (first) first.focus();
    function close() {
      m.remove();
      document.removeEventListener("click", outside, true);
      document.removeEventListener("keydown", key, true);
    }
    function outside(e) { if (!m.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) close(); }
    function key(e) { if (e.key === "Escape") { e.preventDefault(); close(); anchor.focus(); } }
    setTimeout(function () {
      document.addEventListener("click", outside, true);
      document.addEventListener("keydown", key, true);
    }, 0);
  }

  // ---------- links to other apps (W4) ----------
  // The item list comes from the shell's universal search (the apps'
  // own read-only search.js providers), so a link names exactly what
  // the search opens: { a: app id, r: its target, t: its title }.
  var LINK_APPS = ["budget", "invoices", "garage", "health", "crm"];
  function shell() { try { return window.parent && window.parent !== window ? window.parent : null; } catch (e) { return null; } }
  function installed() {
    var p = shell(), list = [];
    try { list = p && typeof p.orosAssistInstalled === "function" ? p.orosAssistInstalled() : []; } catch (e) { list = []; }
    return Array.isArray(list) ? list : [];
  }
  function linkApps() {
    var p = shell();
    if (!p || typeof p.orosAssistSearch !== "function") return [];
    var have = {};
    installed().forEach(function (a) { if (a && a.id) have[a.id] = a.name || a.id; });
    return LINK_APPS.filter(function (id) { return have[id]; }).map(function (id) { return { id: id, name: have[id] }; });
  }
  function appName(id) {
    var hit = installed().filter(function (a) { return a && a.id === id; })[0];
    return hit && hit.name ? hit.name : id;
  }
  function openLink(l) {
    var p = shell();
    if (!p || !installed().some(function (a) { return a && a.id === l.a; })) { toast(t("doc.ln.gone")); return; }
    try { if (typeof p.orosAssistOpen === "function") p.orosAssistOpen(l.a, l.r); } catch (e) {}
  }
  function pickLink() {
    return new Promise(function (resolve) {
      var apps = linkApps(), done = false;
      if (!apps.length) { resolve(null); return; }
      var d = modal("doc-pick");
      d.appendChild(el("h3", "", t("doc.ln.pick")));
      var sel = el("select");
      sel.setAttribute("aria-label", t("doc.ln.app"));
      apps.forEach(function (a) { sel.appendChild(new Option(a.name, a.id)); });
      var last = lsGet("oros-files-docs-linkapp");
      if (last && apps.some(function (a) { return a.id === last; })) sel.value = last;
      var q = input("search", "", { placeholder: t("doc.ln.search"), "aria-label": t("doc.ln.search") });
      var bar = el("div", "doc-pick-bar");
      bar.appendChild(sel);
      bar.appendChild(q);
      d.appendChild(bar);
      var ul = el("ul", "doc-pick-list");
      ul.setAttribute("aria-live", "polite");
      d.appendChild(ul);
      var row = el("menu", "dlg-row");
      row.appendChild(textBtn("", t("doc.cancel"), function () { finish(null); }));
      d.appendChild(row);
      d.addEventListener("cancel", function () { finish(null); });
      function finish(v) { if (done) return; done = true; if (d.open) d.close(); resolve(v); }
      var token = 0;
      function run() {
        var my = ++token, app = sel.value, text = q.value.trim(), p = shell();
        lsSet("oros-files-docs-linkapp", app);
        var ask = text.length >= 2 ? p.orosAssistSearch(text, [app]) : p.orosAssistSearch("", [app], { all: true });
        Promise.resolve(ask).then(function (groups) {
          if (my !== token || !d.open) return;
          var hits = [];
          (groups || []).forEach(function (g) { if (g && g.id === app) hits = hits.concat(g.hits || []); });
          if (text.length < 2) hits.sort(function (a, b) { return (b.when || 0) - (a.when || 0); });
          ul.innerHTML = "";
          hits.slice(0, 40).forEach(function (h) {
            if (!h || typeof h.title !== "string") return;
            var li = el("li");
            var b = textBtn("doc-pick-hit", h.title, function () {
              finish({ a: app, r: h.target === undefined ? null : h.target, t: h.title.slice(0, 200) });
            });
            if (h.text) b.appendChild(el("small", "", String(h.text).slice(0, 120)));
            li.appendChild(b);
            ul.appendChild(li);
          });
          if (!ul.children.length) ul.appendChild(el("li", "doc-hint", t("doc.ln.none")));
        }, function () { if (my === token) { ul.innerHTML = ""; ul.appendChild(el("li", "doc-hint", t("doc.ln.none"))); } });
      }
      var timer = 0;
      q.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(run, 200); });
      sel.addEventListener("change", run);
      d.showModal();
      q.focus();
      run();
    });
  }

  // ---------- reminders of dates (W3) ----------
  // The hour lives in the device-local oros-files-docs-prefs that the
  // shell reminder reads (files/docs-due.js readPrefs: default 09:00).
  function due() { return window.OrosDocsDue || null; }
  function remindPrefs() {
    var D = due(), o = null;
    try { o = JSON.parse(lsGet(D ? D.PREFS_KEY : "oros-files-docs-prefs")); } catch (e) { o = null; }
    return D ? D.readPrefs(o) : { remind: 9 };
  }
  function hh(h) { return (h < 10 ? "0" : "") + h + ":00"; }
  function remindLabel() {
    var r = remindPrefs().remind;
    return r < 0 ? t("doc.remind.off") : t("doc.remind.at", { h: hh(r) });
  }
  function openRemind() {
    var d = modal("doc-remind");
    var f = el("form");
    f.appendChild(el("h3", "", t("doc.remind.title")));
    var lab = el("label", "", t("doc.remind.text"));
    var sel = el("select");
    sel.appendChild(new Option(t("doc.remind.never"), "-1"));
    for (var h = 0; h < 24; h++) sel.appendChild(new Option(hh(h), String(h)));
    sel.value = String(remindPrefs().remind);
    lab.appendChild(sel);
    f.appendChild(lab);
    var row = el("menu", "dlg-row");
    row.appendChild(textBtn("", t("doc.cancel"), function () { d.close(); }));
    var ok = el("button", "primary", t("doc.save")); ok.type = "submit";
    row.appendChild(ok);
    f.appendChild(row);
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var D = due();
      lsSet(D ? D.PREFS_KEY : "oros-files-docs-prefs", JSON.stringify({ remind: Number(sel.value) }));
      d.close();
      toast(remindLabel());
    });
    d.appendChild(f);
    d.showModal();
    sel.focus();
  }

  // ---------- dialogs (centered, R32; no native dialogs, R14) ----------
  function modal(cls) {
    var d = el("dialog", "doc-dlg" + (cls ? " " + cls : ""));
    d.addEventListener("close", function () { d.remove(); });
    document.body.appendChild(d);
    return d;
  }
  function confirmBox(title, text, okLabel, okCls) {
    return new Promise(function (resolve) {
      var d = modal("doc-confirm");
      d.appendChild(el("h3", "", title));
      d.appendChild(el("p", "", text));
      var row = el("menu", "dlg-row");
      row.appendChild(textBtn("", t("doc.cancel"), function () { d.close(); resolve(false); }));
      row.appendChild(textBtn(okCls || "danger", okLabel, function () { d.close(); resolve(true); }));
      d.appendChild(row);
      d.addEventListener("cancel", function () { resolve(false); });
      d.showModal();
    });
  }
  function field(label, input, cls) {
    var w = el("label", "doc-field" + (cls ? " " + cls : ""));
    w.appendChild(el("span", "doc-lbl", label));
    w.appendChild(input);
    return w;
  }
  function input(type, value, attrs) {
    var i = el("input");
    i.type = type;
    if (value != null) i.value = value;
    Object.keys(attrs || {}).forEach(function (k) { i.setAttribute(k, attrs[k]); });
    return i;
  }

  // The document's details. Saved only with Save (one stamp, R27).
  function openDoc(id) {
    var d0 = CORE.getDoc(state, id);
    if (!d0) return;
    var d = JSON.parse(JSON.stringify(d0));
    var dlg = modal("doc-edit");
    var form = el("form");
    form.setAttribute("autocomplete", "off");
    form.appendChild(el("h3", "", t("doc.dlgTitle")));

    var fTitle = input("text", d.t, { maxlength: "200" });
    form.appendChild(field(t("doc.f.title"), fTitle, "wide"));

    var tys = CORE.types(state, LANG);
    var fType = el("select");
    [["", t("doc.f.noType")]].concat(tys.map(function (x) { return [x.id, x.name]; })).forEach(function (o) {
      var op = el("option", "", o[1]); op.value = o[0]; fType.appendChild(op);
    });
    fType.value = d.ty || "";
    form.appendChild(field(t("doc.f.type"), fType));

    var corrList = el("datalist");
    corrList.id = "doc-corr-list";
    CORE.corrSorted(state, LANG).forEach(function (c) { var o = el("option"); o.value = c.n; corrList.appendChild(o); });
    form.appendChild(corrList);
    var coName = "";
    state.corr.forEach(function (c) { if (c.id === d.co) coName = c.n; });
    var fFrom = input("text", coName, { maxlength: "120", list: "doc-corr-list", placeholder: t("doc.f.fromHint") });
    form.appendChild(field(t("doc.f.from"), fFrom));

    // Tags: chips + a field (Enter or comma adds).
    var tagNames = d.tg.map(function (x) { var n = ""; state.tags.forEach(function (tg) { if (tg.id === x) n = tg.n; }); return n; }).filter(Boolean);
    var tagWrap = el("div", "doc-tags");
    var tagList = el("datalist");
    tagList.id = "doc-tag-list";
    CORE.tagsSorted(state, LANG).forEach(function (tg) { var o = el("option"); o.value = tg.n; tagList.appendChild(o); });
    form.appendChild(tagList);
    var fTag = input("text", "", { maxlength: "60", list: "doc-tag-list", placeholder: t("doc.f.addTag"), "aria-label": t("doc.f.addTag") });
    function paintTags() {
      tagWrap.innerHTML = "";
      tagNames.forEach(function (n, i) {
        var c = el("span", "doc-tag");
        c.appendChild(el("span", "", n));
        var x = iconBtn("doc-tag-x", ICON.x, t("doc.f.rmTag", { name: n }), function () { tagNames.splice(i, 1); paintTags(); });
        c.appendChild(x);
        tagWrap.appendChild(c);
      });
      tagWrap.appendChild(fTag);
    }
    function takeTag() {
      var v = fTag.value.replace(/,/g, " ").trim();
      if (!v) return;
      var f = CORE.fold(v);
      if (!tagNames.some(function (n) { return CORE.fold(n) === f; }) && tagNames.length < 20) tagNames.push(v);
      fTag.value = "";
      paintTags();
      fTag.focus();
    }
    fTag.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === ",") { e.preventDefault(); takeTag(); }
      else if (e.key === "Backspace" && !fTag.value && tagNames.length) { tagNames.pop(); paintTags(); fTag.focus(); }
    });
    fTag.addEventListener("change", takeTag);
    paintTags();
    // The whole box is the tap target (the field itself is short).
    tagWrap.addEventListener("click", function (e) { if (e.target === tagWrap) fTag.focus(); });
    var tagField = el("div", "doc-field wide");
    tagField.appendChild(el("span", "doc-lbl", t("doc.f.tags")));
    tagField.appendChild(tagWrap);
    form.appendChild(tagField);

    var fDate = input("date", d.d || "");
    form.appendChild(field(t("doc.f.date"), fDate));
    var amtRow = el("div", "doc-amt");
    var fAmt = input("number", d.amt == null ? "" : String(d.amt), { step: "0.01", inputmode: "decimal", "aria-label": t("doc.f.amount") });
    var fCur = input("text", d.cur || "", { maxlength: "3", "aria-label": t("doc.f.currency"), placeholder: "EUR", autocapitalize: "characters" });
    amtRow.appendChild(fAmt);
    amtRow.appendChild(fCur);
    var amtField = el("div", "doc-field");
    amtField.appendChild(el("span", "doc-lbl", t("doc.f.amount")));
    amtField.appendChild(amtRow);
    form.appendChild(amtField);
    var fEx = input("date", d.ex || "");
    form.appendChild(field(t("doc.f.expires"), fEx));

    // DOCS-ASK E4: warranty months (fill in Expires), the notice period
    // before the end date and renewal by itself, in the row's x bag.
    var D0 = due(), x0 = d.x || {};
    var fWm = input("number", D0 && D0.warrantyMonths(d) ? String(D0.warrantyMonths(d)) : "", { min: "1", max: "240", step: "1", inputmode: "numeric" });
    var wmField = field(t("doc.f.warranty"), fWm);
    wmField.appendChild(el("small", "doc-hint", t("doc.f.warrantyHint")));
    form.appendChild(wmField);
    var lastWarranty = "";
    function fillWarranty() {
      var D = due(), n = Number(fWm.value);
      if (!D || !fDate.value || !(n >= 1 && n <= 240) || Math.floor(n) !== n) return;
      if (fEx.value && fEx.value !== lastWarranty) return;          // a date the person set stays
      lastWarranty = fEx.value = D.warrantyEnd(fDate.value, n);
      paintNotice();
    }
    fWm.addEventListener("change", fillWarranty);
    fDate.addEventListener("change", function () { if (fWm.value && (!fEx.value || fEx.value === lastWarranty)) fillWarranty(); });

    var ntNow = D0 ? D0.notice(d) : null;
    var ntWrap = el("div", "doc-field wide doc-notice");
    ntWrap.appendChild(el("span", "doc-lbl", t("doc.f.notice")));
    var ntRow = el("div", "doc-nt-row");
    var fNtN = input("number", ntNow ? String(ntNow.n) : "", { min: "1", max: "1830", step: "1", inputmode: "numeric", "aria-label": t("doc.f.noticeN") });
    var fNtU = el("select");
    fNtU.setAttribute("aria-label", t("doc.f.noticeN"));
    [["m", t("doc.f.months")], ["d", t("doc.f.days")]].forEach(function (o) {
      var op = el("option", "", o[1]);
      op.value = o[0];
      fNtU.appendChild(op);
    });
    fNtU.value = ntNow ? ntNow.u : "m";
    ntRow.appendChild(fNtN);
    ntRow.appendChild(fNtU);
    ntWrap.appendChild(ntRow);
    var renLbl = el("label", "doc-check");
    var fAr = input("checkbox");
    fAr.checked = x0.ar === 1;
    renLbl.appendChild(fAr);
    renLbl.appendChild(el("span", "", t("doc.f.renews")));
    ntWrap.appendChild(renLbl);
    var ntHint = el("small", "doc-hint");
    ntWrap.appendChild(ntHint);
    form.appendChild(ntWrap);
    function noticeVal() {
      var n = Number(fNtN.value);
      return fNtN.value !== "" && Math.floor(n) === n && n >= 1 && n <= (fNtU.value === "m" ? 60 : 1830) ? { n: n, u: fNtU.value === "d" ? "d" : "m" } : null;
    }
    function paintNotice() {
      var D = due(), nt = noticeVal();
      if (!nt || !D) { ntHint.textContent = ""; ntHint.hidden = true; return; }
      var nd = fEx.value ? D.noticeDate({ ex: fEx.value, x: { nt: nt } }) : "";
      ntHint.textContent = nd ? t("doc.f.noticeOn", { date: fmtDay(nd) }) : t("doc.f.noticeNoEx");
      ntHint.hidden = false;
    }
    fNtN.addEventListener("input", paintNotice);
    fNtU.addEventListener("change", paintNotice);
    fEx.addEventListener("change", paintNotice);
    paintNotice();

    var keepWrap = el("div", "doc-field");
    keepWrap.appendChild(el("span", "doc-lbl", t("doc.f.keep")));
    var fKeep = input("date", d.kp && d.kp !== CORE.FOREVER ? d.kp : "", { "aria-label": t("doc.f.keep") });
    var forever = el("label", "doc-check");
    var fForever = input("checkbox");
    fForever.checked = d.kp === CORE.FOREVER;
    forever.appendChild(fForever);
    forever.appendChild(el("span", "", t("doc.f.forever")));
    keepWrap.appendChild(fKeep);
    keepWrap.appendChild(forever);
    var keepHint = el("small", "doc-hint", t("doc.f.suggested"));
    keepHint.hidden = true;
    keepWrap.appendChild(keepHint);
    form.appendChild(keepWrap);
    function paintKeep() { fKeep.disabled = fForever.checked; }
    fForever.addEventListener("change", function () { keepHint.hidden = true; paintKeep(); });
    fKeep.addEventListener("input", function () { keepHint.hidden = true; });
    paintKeep();
    // Suggestion of the type (Chris 2026-11-13): only while "keep
    // until" is empty or still the last suggestion.
    var lastSuggest = "";
    function suggest() {
      var cur = fForever.checked ? CORE.FOREVER : fKeep.value;
      if (cur && cur !== lastSuggest) return;
      var s = CORE.suggestKeep(CORE.typeOf(state, fType.value, LANG), { d: fDate.value, ex: fEx.value }, today());
      lastSuggest = s;
      fForever.checked = s === CORE.FOREVER;
      fKeep.value = s && s !== CORE.FOREVER ? s : "";
      keepHint.hidden = !s;
      paintKeep();
    }
    fType.addEventListener("change", suggest);
    fDate.addEventListener("change", function () { if (lastSuggest) suggest(); });
    fEx.addEventListener("change", function () { if (lastSuggest) suggest(); });

    var fNote = el("textarea");
    fNote.rows = 3;
    fNote.maxLength = 2000;
    fNote.value = d.no || "";
    form.appendChild(field(t("doc.f.note"), fNote, "wide"));

    // DOCS-ASK E2: «Sensitive» keeps it away from every AI (x.sn)
    var sensRow = el("div", "doc-field wide");
    var sensLbl = el("label", "doc-check");
    var fSens = input("checkbox");
    fSens.checked = CORE.isSensitive(d);
    sensLbl.appendChild(fSens);
    sensLbl.appendChild(el("span", "", t("doc.f.sens")));
    sensRow.appendChild(sensLbl);
    sensRow.appendChild(el("small", "doc-hint", t("doc.f.sensHint")));
    form.appendChild(sensRow);

    // Links (W4): items of Budget, Invoices, Garage, Health, CRM. Those
    // apps show the document back (files/docs-links.js); a link to an
    // app this version does not offer is kept as it is.
    var links = (d.ln || []).slice();
    var lnRow = el("div", "doc-field wide doc-links");
    lnRow.appendChild(el("span", "doc-lbl", t("doc.ln.title")));
    var lnList = el("ul", "doc-ln-list");
    lnRow.appendChild(lnList);
    var bLink = textBtn("doc-ln-add", t("doc.ln.add"), function () {
      if (links.length >= 30) { toast(t("doc.ln.full")); return; }
      pickLink().then(function (l) {
        if (!l) return;
        var k = l.a + ":" + JSON.stringify(l.r);
        if (!links.some(function (x) { return x.a + ":" + JSON.stringify(x.r) === k; })) links.push(l);
        paintLinks();
      });
    });
    bLink.hidden = !linkApps().length;
    lnRow.appendChild(bLink);
    function paintLinks() {
      lnList.innerHTML = "";
      links.forEach(function (l, i) {
        var li = el("li", "doc-ln");
        var name = appName(l.a) + " \u00b7 " + (l.t || "\u2026");
        li.appendChild(textBtn("doc-ln-open", name, function () { dlg.close(); openLink(l); }));
        li.appendChild(iconBtn("doc-tag-x", ICON.x, t("doc.ln.rm", { name: l.t || appName(l.a) }), function () { links.splice(i, 1); paintLinks(); }));
        lnList.appendChild(li);
      });
      lnList.hidden = !links.length;
      lnRow.hidden = !links.length && bLink.hidden;
    }
    paintLinks();
    form.appendChild(lnRow);

    var fileRow = el("div", "doc-field wide doc-file");
    fileRow.appendChild(el("span", "doc-lbl", t("doc.f.file")));
    var pathLine = el("span", "doc-path", d.p.slice(CORE.ROOT.length + 1));
    fileRow.appendChild(pathLine);
    var lost = el("p", "doc-lost", t("doc.lostFile"));
    lost.hidden = !missing[d.p];
    fileRow.appendChild(lost);
    var fileBtns = el("div", "doc-file-btns");
    var bOpen = textBtn("", t("doc.open"), function () { dlg.close(); if (ctx && ctx.preview) ctx.preview(d.p); });
    var bShow = textBtn("", t("doc.showFolder"), function () { dlg.close(); if (ctx && ctx.openFile) ctx.openFile(d.p); });
    fileBtns.appendChild(bOpen);
    fileBtns.appendChild(bShow);
    fileRow.appendChild(fileBtns);
    form.appendChild(fileRow);

    // Text (W2): status, Read / Show, and what the text suggests.
    var txRow = el("div", "doc-field wide doc-text");
    txRow.appendChild(el("span", "doc-lbl", t("doc.tx.title")));
    var txStat = el("p", "doc-hint doc-tx-stat");
    txStat.setAttribute("aria-live", "polite");
    txRow.appendChild(txStat);
    var sug = el("div", "doc-sug");
    sug.hidden = true;
    txRow.appendChild(sug);
    var txBtns = el("div", "doc-file-btns");
    var bRead = textBtn("", t("doc.tx.read"), function () {
      bRead.disabled = true;
      txStat.textContent = t("doc.tx.reading");
      readDoc(id, { ask: true, onStep: function (kind, i, n) { txStat.textContent = t("doc.tx.step." + kind, { i: i, n: n }); } }).then(function (ok) {
        bRead.disabled = false;
        if (dlg.open) paintText();                     // the status line says it; no toast
        else if (ok) toast(t("doc.tx.done"));
      });
    });
    var bText = textBtn("", t("doc.tx.show"), function () { showText(id, d.t || baseName(d.p)); });
    txBtns.appendChild(bRead);
    txBtns.appendChild(bText);
    txRow.appendChild(txBtns);
    form.appendChild(txRow);
    function paintText() {
      var cur = CORE.getDoc(state, id), x = txOf(cur);
      bRead.textContent = t(x ? "doc.tx.again" : "doc.tx.read");
      bText.hidden = !(x && x.n);
      txStat.textContent = !x ? t("doc.tx.none") : x.w ? t("doc.tx.wants") : !x.n ? t("doc.tx.empty")
        : x.pg > 1 ? t("doc.tx.atPages", { date: fmtDay(CORE.isoDay(x.at)), n: x.n.toLocaleString(LOC), p: x.pg.toLocaleString(LOC) })
        : t("doc.tx.at", { date: fmtDay(CORE.isoDay(x.at)), n: x.n.toLocaleString(LOC) });
      if (!x || !x.n || !window.OrosDocsText) { sug.hidden = true; return; }
      textOf(id).then(function (s) { if (dlg.open) paintSuggest(s); });
    }
    // Only what the empty fields could take (and a date that is only the
    // file's time); "Fill in" fills those.
    function cur0() { return CORE.getDoc(state, id) || d; }
    function paintSuggest(text) {
      var g = window.OrosDocsText.suggest(text, state, { today: today(), lang: LANG });
      var take = {};
      if (g.ty && !fType.value) take.ty = g.ty;
      if (g.co && !fFrom.value.trim()) state.corr.forEach(function (c) { if (c.id === g.co) take.co = c.n; });
      var fileDay = cur0().x && cur0().x.fd && fDate.value === cur0().d;
      if (g.d && (!fDate.value || (fileDay && g.d !== fDate.value))) take.d = g.d;
      if (g.ex && !fEx.value) take.ex = g.ex;
      if (g.amt != null && fAmt.value === "") { take.amt = g.amt; take.cur = !fCur.value.trim() && g.cur ? g.cur : ""; }
      if (g.nt && fNtN.value === "") take.nt = g.nt;                // DOCS-ASK E4
      if (g.ar && !fAr.checked) take.ar = 1;
      if (g.wm && fWm.value === "") take.wm = g.wm;
      sug.innerHTML = "";
      var parts = [];
      if (take.ty) { var ty = CORE.typeOf(state, take.ty, LANG); if (ty) parts.push(ty.name); }
      if (take.co) parts.push(take.co);
      if (take.d) parts.push(fmtDay(take.d));
      if (take.amt != null) parts.push(fmtAmount({ amt: take.amt, cur: take.cur || fCur.value.trim().toUpperCase() || undefined }));
      if (take.ex) parts.push(t("doc.sg.expires", { date: fmtDay(take.ex) }));
      if (take.nt) parts.push(t(take.nt.u === "d" ? "doc.sg.noticeD" : "doc.sg.noticeM", { n: take.nt.n.toLocaleString(LOC) }));
      if (take.ar) parts.push(t("doc.sg.renews"));
      if (take.wm) parts.push(t("doc.sg.warranty", { n: take.wm.toLocaleString(LOC) }));
      if (!parts.length) { sug.hidden = true; return; }
      sug.appendChild(el("span", "doc-sug-t", t("doc.sg.title") + " " + parts.join(" · ")));
      var use = textBtn("doc-sug-use", t("doc.sg.use"), function () {
        if (take.co) fFrom.value = take.co;
        if (take.d) fDate.value = take.d;
        if (take.ex) fEx.value = take.ex;
        if (take.amt != null) { fAmt.value = String(take.amt); if (take.cur) fCur.value = take.cur; }
        if (take.ty) fType.value = take.ty;
        if (take.nt) { fNtN.value = String(take.nt.n); fNtU.value = take.nt.u; }
        if (take.ar) fAr.checked = true;
        if (take.wm) { fWm.value = String(take.wm); fillWarranty(); }
        paintNotice();
        // the type's keep-until suggestion follows the new type and dates
        fType.dispatchEvent(new Event("change"));
        sug.hidden = true;
      });
      use.title = t("doc.sg.hint");
      sug.appendChild(use);
      sug.hidden = false;
    }
    paintText();
    var fs = disk();
    if (fs) fs.stat(d.p).then(function (st) { return !!st; }, function () { return false; }).then(function (ok) {
      lost.hidden = ok;
      bOpen.disabled = bShow.disabled = bRead.disabled = !ok;
      if (!ok && !missing[d.p]) { missing[d.p] = true; schedulePaint(); }
    });

    var row = el("menu", "dlg-row");
    row.appendChild(textBtn("danger doc-rm", t("doc.remove"), function () {
      confirmBox(t("doc.remove"), t("doc.removeMsg", { name: d.t || baseName(d.p) }), t("doc.remove")).then(function (yes) {
        if (!yes) return;
        dlg.close();
        removeDoc(id);
      });
    }));
    row.appendChild(el("span", "spacer"));
    row.appendChild(textBtn("", t("doc.cancel"), function () { dlg.close(); }));
    var save = el("button", "primary", t("doc.save"));
    save.type = "submit";
    row.appendChild(save);
    form.appendChild(row);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      takeTag();
      var now = Date.now(), st = state;
      var cur = CORE.getDoc(st, id);
      if (!cur) { dlg.close(); return; }                 // removed meanwhile on another device
      var next = JSON.parse(JSON.stringify(cur));
      next.t = fTitle.value.trim();
      next.ty = fType.value || undefined;
      var r = CORE.ensureCorr(st, fFrom.value, now); st = r.state; next.co = r.id || undefined;
      next.tg = [];
      tagNames.forEach(function (n) { var x = CORE.ensureTag(st, n, now); st = x.state; if (x.id && next.tg.indexOf(x.id) === -1) next.tg.push(x.id); });
      if ((fDate.value || undefined) !== next.d && next.x && next.x.fd) { delete next.x.fd; if (!Object.keys(next.x).length) delete next.x; }
      next.d = fDate.value || undefined;
      next.amt = fAmt.value === "" ? undefined : Number(fAmt.value);
      next.cur = fCur.value.trim().toUpperCase() || undefined;
      next.ex = fEx.value || undefined;
      next.kp = fForever.checked ? CORE.FOREVER : (fKeep.value || undefined);
      next.no = fNote.value.trim() || undefined;
      next.ln = links;
      if (fSens.checked) next.x = Object.assign({}, next.x || {}, { sn: 1 });
      else if (next.x && next.x.sn) { delete next.x.sn; if (!Object.keys(next.x).length) delete next.x; }
      // DOCS-ASK E4: deadlines in x (nt, ar, wm); an empty field takes its key away
      var nt = noticeVal(), wm = Number(fWm.value);
      next.x = Object.assign({}, next.x || {});
      if (nt) next.x.nt = nt; else delete next.x.nt;
      if (fAr.checked) next.x.ar = 1; else delete next.x.ar;
      if (fWm.value !== "" && Math.floor(wm) === wm && wm >= 1 && wm <= 240) next.x.wm = wm; else delete next.x.wm;
      if (!Object.keys(next.x).length) delete next.x;
      st = CORE.putDoc(st, next, now);
      if (commit(st)) toast(t("doc.saved"));
      dlg.close();
    });
    dlg.appendChild(form);
    dlg.showModal();
    fTitle.focus();
  }

  // ---------- Ask the documents (DOCS-ASK E2) ----------
  // The passages that hold the question's words, found on this device
  // in the documents shown now (the chips and lists above), each with
  // its page. «Ask Claude» copies a request with the passages that may
  // reach an AI (never private or «Sensitive» documents, CORE.noAi)
  // and opens Claude (the shell's orosAiHelper: Claude desktop where
  // orOS has it, else claude.ai). Nothing is sent by orOS itself.
  var askP = null;
  function askMod() {
    if (window.OrosDocsAsk) return Promise.resolve(window.OrosDocsAsk);
    if (askP) return askP;
    askP = new Promise(function (res, rej) {
      var sc = document.createElement("script");
      sc.src = "docs-ask.js" + verQ();
      sc.onload = function () { window.OrosDocsAsk ? res(window.OrosDocsAsk) : rej(new Error("ask")); };
      sc.onerror = function () { askP = null; sc.remove(); rej(new Error("ask")); };
      document.body.appendChild(sc);
    });
    return askP;
  }
  var ASK_DOCS = 400;                               // documents read for one question at most
  function openAsk() {
    var scope = CORE.filter(state, q, today(), LANG, function (d) { return texts[d.id] || ""; });
    var dlg = modal("doc-ask");
    dlg.appendChild(el("h3", "", t("doc.ask.title")));
    var form = el("form", "doc-ask-form");
    var inp = el("input");
    inp.type = "search";
    inp.maxLength = 500;
    inp.placeholder = t("doc.ask.ph");
    inp.setAttribute("aria-label", t("doc.ask.title"));
    inp.autocomplete = "off";
    form.appendChild(inp);
    var bFind = textBtn("primary", t("doc.ask.find"), function () {});
    bFind.type = "submit";
    form.appendChild(bFind);
    dlg.appendChild(form);
    dlg.appendChild(el("p", "doc-hint", t("doc.ask.scope", { n: scope.length.toLocaleString(LOC) })));
    var out = el("div", "doc-ask-out");
    out.setAttribute("aria-live", "polite");
    dlg.appendChild(out);
    var row = el("menu", "dlg-row");
    var bClaude = textBtn("", t("doc.ask.claude"), function () { toClaude(); });
    bClaude.hidden = true;
    row.appendChild(bClaude);
    row.appendChild(el("span", "spacer"));
    row.appendChild(textBtn("primary", t("doc.close"), function () { dlg.close(); }));
    dlg.appendChild(row);
    var hits = [], asked = "", token = 0;
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var question = inp.value.trim();
      if (!question) { inp.focus(); return; }
      var my = ++token;
      bFind.disabled = true;
      out.textContent = "";
      Promise.all([askMod(), readScope(scope)]).then(function (r) {
        if (my !== token || !dlg.open) return;
        var A = r[0], docs = r[1];
        bFind.disabled = false;
        if (!docs.length) { out.appendChild(el("p", "doc-hint", t("doc.ask.noText"))); bClaude.hidden = true; return; }
        hits = A.rank(question, docs, { n: 8, perDoc: 3 });
        asked = question;
        paintHits(A);
      }, function () { bFind.disabled = false; toast(t("doc.tx.offline")); });
    });
    function paintHits(A) {
      out.textContent = "";
      if (!hits.length) { out.appendChild(el("p", "doc-hint", t("doc.ask.none"))); bClaude.hidden = true; return; }
      var ol = el("ol", "doc-ask-list"), n = 0;
      hits.forEach(function (h) {
        var li = el("li", "doc-ask-hit" + (h.ai ? "" : " local"));
        var head = el("div", "doc-ask-head");
        head.appendChild(el("span", "doc-ask-no", h.ai && n < A.MAX_PROMPT_HITS ? "[" + (++n) + "]" : "•"));
        head.appendChild(el("strong", "", h.title));
        head.appendChild(el("span", "doc-ask-pg", t("doc.ask.page", { n: h.pg.toLocaleString(LOC) })));
        if (!h.ai) head.appendChild(el("small", "doc-ask-lock", t("doc.ask.local")));
        li.appendChild(head);
        li.appendChild(el("p", "doc-ask-s", h.s));
        var d = CORE.getDoc(state, h.id);
        if (d && ctx && ctx.preview) {
          li.appendChild(textBtn("doc-ask-open", t("doc.ask.open", { n: h.pg.toLocaleString(LOC) }), function () {
            dlg.close();
            ctx.preview(d.p, null, { page: h.pg });
          }));
        }
        ol.appendChild(li);
      });
      out.appendChild(ol);
      bClaude.hidden = !n;
      if (n) {
        bClaude.textContent = n === 1 ? t("doc.ask.claude1") : t("doc.ask.claudeN", { n: n.toLocaleString(LOC) });
        out.appendChild(el("p", "doc-hint", t("doc.ask.hint")));
      } else out.appendChild(el("p", "doc-hint", t("doc.ask.noneAi")));
    }
    function toClaude() {
      askMod().then(function (A) {
        var text = A.request(asked, hits, LANG);
        if (!text) return;
        var helper = null;
        try { helper = window.parent && window.parent !== window ? window.parent.orosAiHelper : null; } catch (e) { helper = null; }
        var open = function () { if (helper && typeof helper.claude === "function") helper.claude(""); else window.open("https://claude.ai/new", "_blank", "noopener"); };
        var shown = function () {
          // the request in a box, to copy by hand where the clipboard refused
          var ta = el("textarea", "doc-ask-req");
          ta.readOnly = true;
          ta.rows = 8;
          ta.value = text;
          ta.setAttribute("aria-label", t("doc.ask.reqTitle"));
          out.appendChild(ta);
          ta.focus();
          ta.select();
        };
        var cb = navigator.clipboard && typeof navigator.clipboard.writeText === "function" ? navigator.clipboard.writeText(text) : Promise.reject(new Error("clip"));
        cb.then(function () { toast(t("doc.ask.copied")); open(); }, function () { toast(t("doc.ask.copyFail")); shown(); });
      });
    }
    dlg.showModal();
    inp.focus();
  }
  // The texts of the documents in scope that have one (all of each
  // text, not the folded start kept for the list's search).
  function readScope(scope) {
    var list = scope.filter(function (d) { var x = txOf(d); return x && x.n > 0; }).slice(0, ASK_DOCS), out = [], i = 0;
    function next() {
      if (i >= list.length) return Promise.resolve();
      var d = list[i++];
      return textOf(d.id).then(function (s) {
        if (s) out.push({ id: d.id, title: d.t || baseName(d.p), text: s, ai: !CORE.noAi(state, d) });
        return next();
      });
    }
    return Promise.all([next(), next(), next(), next()]).then(function () { return out; });
  }

  // The text as read, to look at or copy (read-only: it is the file's).
  // A text with pages (DOCS-ASK E1) shows each page under its number,
  // and "Open at this page" opens the file at the page the caret is in.
  function showText(id, name) {
    textOf(id).then(function (s) {
      var T = window.OrosDocsText, d = CORE.getDoc(state, id);
      var paged = !!(T && T.hasPages && T.hasPages(s));
      var shown = paged ? T.withHeads(s, function (n) { return t("doc.tx.page", { n: n.toLocaleString(LOC) }); }) : s;
      var dlg = modal("doc-textview");
      dlg.appendChild(el("h3", "", t("doc.tx.dlgTitle", { name: name })));
      var ta = el("textarea");
      ta.readOnly = true;
      ta.rows = 14;
      ta.value = shown;
      ta.setAttribute("aria-label", t("doc.tx.title"));
      dlg.appendChild(ta);
      var row = el("menu", "dlg-row");
      row.appendChild(textBtn("", t("doc.tx.copy"), function () {
        var done = function () { toast(t("doc.tx.copied")); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(shown).then(done, function () { ta.select(); });
        else ta.select();
      }));
      if (paged && d && /\.pdf$/i.test(d.p) && ctx && ctx.preview) {
        var heads = [], k = 0, ps = T.pages(s);
        ps.forEach(function (p, i) { heads.push(k); k += t("doc.tx.page", { n: (i + 1).toLocaleString(LOC) }).length + 1 + p.length + 2; });
        var pageAtCaret = function () {
          var at = ta.selectionStart || 0, n = 1;
          for (var i = 0; i < heads.length; i++) if (heads[i] <= at) n = i + 1;
          return n;
        };
        row.appendChild(textBtn("", t("doc.tx.openAt"), function () {
          var n = pageAtCaret();
          dlg.close();
          ctx.preview(d.p, null, { page: n });
        }));
      }
      row.appendChild(el("span", "spacer"));
      row.appendChild(textBtn("primary", t("doc.tx.close"), function () { dlg.close(); }));
      dlg.appendChild(row);
      dlg.showModal();
    });
  }

  function removeDoc(id) {
    var before = state, d = CORE.getDoc(state, id);
    if (!d) return;
    commit(CORE.dropDoc(state, id, Date.now()));
    if (ctx && ctx.undoToast) {
      ctx.undoToast(t("doc.removed"), function () {
        // A newer stamp than the tombstone brings it back (R17).
        commit(CORE.putDoc(state, d, Date.now()));
      });
    } else toast(t("doc.removed"));
    return before;
  }

  // ---------- types, tags and senders ----------
  function openManage() {
    var dlg = modal("doc-manage");
    var body = el("div");
    dlg.appendChild(el("h3", "", t("doc.manage")));
    dlg.appendChild(body);
    var row = el("menu", "dlg-row");
    row.appendChild(el("span", "spacer"));
    row.appendChild(textBtn("primary", t("doc.close"), function () { dlg.close(); }));
    dlg.appendChild(row);
    function uses(field, id) {
      return state.docs.filter(function (d) { return field === "tg" ? d.tg.indexOf(id) !== -1 : d[field] === id; }).length;
    }
    function section(title, items, addLabel, onAdd) {
      var sec = el("section", "doc-msec");
      var h = el("div", "doc-mhead");
      h.appendChild(el("h4", "", title));
      h.appendChild(textBtn("doc-madd", addLabel, onAdd));
      sec.appendChild(h);
      var ul = el("ul", "doc-mlist");
      items.forEach(function (it) {
        var li = el("li");
        var main = el("span", "doc-mname");
        main.appendChild(el("span", "", it.name));
        if (it.sub) main.appendChild(el("small", "", it.sub));
        li.appendChild(main);
        li.appendChild(iconBtn("tool", ICON.edit, t("doc.m.rename", { name: it.name }), it.edit));
        li.appendChild(iconBtn("tool", ICON.trash, t("doc.m.delete", { name: it.name }), function () {
          confirmBox(t("doc.m.delete2"), t("doc.m.delMsg", { name: it.name }), t("doc.m.delete2")).then(function (yes) { if (yes) { it.del(); paintBody(); } });
        }));
        ul.appendChild(li);
      });
      sec.appendChild(ul);
      return sec;
    }
    function keepText(x) {
      if (x.kY === -1) return t("doc.m.keepF");
      if (x.kx) return t("doc.m.keepEx");
      if (x.kY >= 1) return t("doc.m.keepY", { n: x.kY });
      return "";
    }
    function paintBody() {
      body.innerHTML = "";
      body.appendChild(section(t("doc.m.types"), CORE.types(state, LANG).map(function (x) {
        var n = uses("ty", x.id), bits = [keepText(x), n ? t("doc.m.used", { n: n }) : "", x.pv ? t("doc.private") : ""].filter(Boolean);
        return { name: x.name, sub: bits.join(" · "),
          edit: function () { typeDialog(x).then(paintBody); },
          del: function () { commit(CORE.dropType(state, x.id, Date.now())); } };
      }), t("doc.m.newType"), function () { typeDialog(null).then(paintBody); }));
      body.appendChild(section(t("doc.m.tags"), CORE.tagsSorted(state, LANG).map(function (x) {
        var n = uses("tg", x.id);
        return { name: x.n, sub: n ? t("doc.m.used", { n: n }) : "",
          edit: function () { nameDialog(t("doc.m.rename", { name: x.n }), x.n).then(function (v) { if (v) commit(CORE.putTag(state, { id: x.id, n: v, c: x.c }, Date.now())); paintBody(); }); },
          del: function () { commit(CORE.dropTag(state, x.id, Date.now())); } };
      }), t("doc.m.newTag"), function () {
        nameDialog(t("doc.m.newTag"), "").then(function (v) { if (v) commit(CORE.ensureTag(state, v, Date.now()).state); paintBody(); });
      }));
      body.appendChild(section(t("doc.m.corr"), CORE.corrSorted(state, LANG).map(function (x) {
        var n = uses("co", x.id);
        return { name: x.n, sub: n ? t("doc.m.used", { n: n }) : "",
          edit: function () { nameDialog(t("doc.m.rename", { name: x.n }), x.n).then(function (v) { if (v) commit(CORE.putCorr(state, { id: x.id, n: v }, Date.now())); paintBody(); }); },
          del: function () { commit(CORE.dropCorr(state, x.id, Date.now())); } };
      }), t("doc.m.newCorr"), function () {
        nameDialog(t("doc.m.newCorr"), "").then(function (v) { if (v) commit(CORE.ensureCorr(state, v, Date.now()).state); paintBody(); });
      }));
    }
    paintBody();
    dlg.showModal();
  }
  function nameDialog(title, value) {
    return new Promise(function (resolve) {
      var d = modal("doc-name");
      var f = el("form");
      f.appendChild(el("h3", "", title));
      var i = input("text", value || "", { maxlength: "80", "aria-label": t("doc.m.name") });
      f.appendChild(i);
      var row = el("menu", "dlg-row");
      row.appendChild(el("span", "spacer"));
      row.appendChild(textBtn("", t("doc.cancel"), function () { d.close(); resolve(null); }));
      var ok = el("button", "primary", t("doc.m.ok")); ok.type = "submit";
      row.appendChild(ok);
      f.appendChild(row);
      f.addEventListener("submit", function (e) { e.preventDefault(); var v = i.value.trim(); d.close(); resolve(v || null); });
      d.addEventListener("cancel", function () { resolve(null); });
      d.appendChild(f);
      d.showModal();
      i.focus();
      i.select();
    });
  }
  function typeDialog(x) {
    return new Promise(function (resolve) {
      var d = modal("doc-name");
      var f = el("form");
      f.appendChild(el("h3", "", x ? t("doc.m.rename", { name: x.name }) : t("doc.m.newType")));
      var name = input("text", x ? x.name : "", { maxlength: "80" });
      f.appendChild(field(t("doc.m.name"), name, "wide"));
      var mode = el("select");
      [["", "—"], ["y", t("doc.m.years")], ["f", t("doc.m.forever")], ["x", t("doc.m.untilEx")]].forEach(function (o) {
        var op = el("option", "", o[1]); op.value = o[0]; mode.appendChild(op);
      });
      mode.value = !x ? "" : x.kY === -1 ? "f" : x.kx ? "x" : x.kY >= 1 ? "y" : "";
      f.appendChild(field(t("doc.f.keep"), mode, "wide"));
      var yrs = input("number", x && x.kY >= 1 ? String(x.kY) : "", { min: "1", max: "100", step: "1", "aria-label": t("doc.m.years") });
      var yf = field(t("doc.m.years"), yrs, "wide");
      f.appendChild(yf);
      function paintMode() { yf.hidden = mode.value !== "y"; }
      mode.addEventListener("change", paintMode);
      paintMode();
      var pv = el("label", "doc-check");
      var pvi = input("checkbox");
      pvi.checked = !!(x && x.pv);
      pv.appendChild(pvi);
      pv.appendChild(el("span", "", t("doc.m.private")));
      f.appendChild(pv);
      var row = el("menu", "dlg-row");
      row.appendChild(el("span", "spacer"));
      row.appendChild(textBtn("", t("doc.cancel"), function () { d.close(); resolve(); }));
      var ok = el("button", "primary", t("doc.save")); ok.type = "submit";
      row.appendChild(ok);
      f.appendChild(row);
      f.addEventListener("submit", function (e) {
        e.preventDefault();
        var n = name.value.trim();
        if (!n) { name.focus(); return; }
        var r = { id: x ? x.id : CORE.newId("ty", Date.now()), n: n };
        if (x && x.builtin && n === x.name) delete r.n;    // still translated
        if (mode.value === "f") r.kY = -1;
        else if (mode.value === "x") r.kx = true;
        else if (mode.value === "y" && Number(yrs.value) >= 1) r.kY = Math.min(100, Math.floor(Number(yrs.value)));
        if (pvi.checked) r.pv = true;
        commit(CORE.putType(state, r, Date.now()));
        d.close();
        resolve();
      });
      d.addEventListener("cancel", function () { resolve(); });
      d.appendChild(f);
      d.showModal();
      name.focus();
    });
  }

  // ---------- export / import (.zip with documents.json + CSV) ----------
  function exportDocs() {
    var fs = disk(), Z = ctx && ctx.zip;
    var docs = CORE.filter(state, q, today(), LANG);
    if (!docs.length) { toast(t("doc.exportNone")); return; }
    if (!fs || !Z || busy) return;
    busy = true;
    var entries = [], skipped = 0, kept = [], i = 0, enc = new TextEncoder();
    var chain = Promise.resolve();
    docs.forEach(function (d) {
      chain = chain.then(function () {
        i++;
        if (ctx.setJob) ctx.setJob(t("doc.exporting", { i: i, n: docs.length }));
        return fs.read(d.p).then(function (b) { return b.arrayBuffer(); }).then(function (buf) {
          var raw = new Uint8Array(buf);
          entries.push({ name: d.p.slice(CORE.ROOT.length + 1), size: raw.length, crc: Z.crc32(raw), data: raw, method: 0, date: Date.now() });
          kept.push(d);
        }, function () { skipped++; });
      });
    });
    chain.then(function () {
      var json = JSON.stringify(CORE.exportJson(state, kept, LANG, Date.now()), null, 1);
      var csv = CORE.exportCsv(state, kept, LANG, ["doc.csv.title", "doc.csv.type", "doc.csv.tags", "doc.csv.from", "doc.csv.date",
        "doc.csv.amount", "doc.csv.cur", "doc.csv.expires", "doc.csv.keep", "doc.csv.file", "doc.csv.note"].map(function (k) { return t(k); }));
      [["documents.json", json], ["documents.csv", csv]].forEach(function (p) {
        var b = enc.encode(p[1]);
        entries.push({ name: p[0], size: b.length, crc: Z.crc32(b), data: b, method: 0, date: Date.now() });
      });
      var blob = new Blob(Z.build(entries), { type: "application/zip" });
      var name = t("doc.zipName") + " " + today() + ".zip";
      var host = ctx.dialogHost ? ctx.dialogHost() : null;
      var save = host && typeof host.saveFile === "function"
        ? host.saveFile({ blob: blob, filename: name, types: [{ description: "ZIP", accept: { "application/zip": [".zip"] } }] })
        : Promise.resolve(fallbackDownload(blob, name));
      return save.then(function (ok) {
        if (ok === false || ok === null) return;
        toast(t("doc.exported", { n: kept.length }));
        if (skipped) toast(t("doc.exportSkip", { n: skipped }));
      });
    }).catch(function () { toast(t("doc.exportFail")); }).then(function () {
      busy = false;
      if (ctx.setJob) ctx.setJob("");
    });
  }
  function fallbackDownload(blob, name) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    return true;
  }
  // The archive's files go under Documents/Imported <date>/ keeping
  // their folders; then the details join (docs-core importJson).
  function importArchive() {
    var host = ctx && ctx.dialogHost ? ctx.dialogHost() : null, fs = disk(), AZ = window.AtelierZip;
    if (!fs || !AZ || busy) return;
    var pick = host && typeof host.openFile === "function" ? host.openFile(".zip,application/zip")
      : new Promise(function (resolve) {
        var inp = document.createElement("input");
        inp.type = "file"; inp.accept = ".zip,application/zip";
        inp.addEventListener("change", function () { resolve(inp.files && inp.files[0] || null); });
        inp.click();
      });
    pick.then(function (file) {
      if (!file) return null;
      if (file.size > 300 * 1048576) { toast(t("doc.importBad")); return null; }
      busy = true;
      if (ctx.setJob) ctx.setJob(t("doc.importing"));
      return file.arrayBuffer().then(function (buf) {
        var z;
        try { z = AZ.open(new Uint8Array(buf)); } catch (e) { throw new Error("bad"); }
        if (!z.has("documents.json")) throw new Error("bad");
        return z.text("documents.json").then(function (txt) {
          var json;
          try { json = JSON.parse(txt); } catch (e) { throw new Error("bad"); }
          if (!json || json.format !== "oros-documents" || !Array.isArray(json.docs)) throw new Error("bad");
          var base = CORE.DOCS_DIR + "/" + t("doc.importDir") + " " + today();
          var placed = {}, chain = ensureDir(fs, base);
          json.docs.forEach(function (o) {
            if (!o || typeof o.f !== "string" || !ctx.zipSafePath) return;
            var segs = ctx.zipSafePath(o.f);
            if (!segs || !z.has(o.f)) return;
            var rel = segs.map(function (x) { return x === ".trash" || x === ".docs" ? "_" + x.slice(1) : x; }).join("/");
            chain = chain.then(function () {
              return z.bytes(o.f).then(function (bytes) {
                var dst = base + "/" + rel;
                return ensureDir(fs, parentOf(dst)).then(function () {
                  return fs.write(dst, new Blob([bytes]));
                }).then(function () { placed[o.f] = dst; });
              }).catch(function () {});
            });
          });
          return chain.then(function () {
            var r = CORE.importJson(state, json, function (f) { return placed[f] || null; }, Date.now(), LANG);
            commit(r.state);
            if (ctx.onDiskChanged) ctx.onDiskChanged();
            toast(r.added ? t("doc.imported", { n: r.added }) : t("doc.importNone"));
          });
        });
      });
    }).catch(function () { toast(t("doc.importBad")); }).then(function () {
      busy = false;
      if (ctx && ctx.setJob) ctx.setJob("");
    });
  }

  // ---------- place in the tree ----------
  function setMode(on) {
    active = on;
    document.body.classList.toggle("doc-mode", on);
    saveView();
  }
  function treeNode() {
    var wrap = el("div", "dbx-tree doc-tree");
    var node = el("div", "tnode" + (active ? " selected" : ""));
    node.style.paddingLeft = "6px";
    node.tabIndex = 0;
    node.setAttribute("role", "button");
    node.appendChild(el("span", "caret empty"));
    var g = el("span", "glyph");
    g.innerHTML = ICON.box;
    node.appendChild(g);
    node.appendChild(el("span", "tname", t("doc.tree")));
    if (state.docs.length) node.appendChild(el("span", "tcount", String(state.docs.length)));
    function open() {
      if (ctx && ctx.closeDrawer) ctx.closeDrawer();
      enter();
    }
    node.addEventListener("click", open);
    node.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    wrap.appendChild(node);
    return wrap;
  }
  function enter() {
    if (ctx && ctx.onEnter) ctx.onEnter();
    setMode(true);
    ensurePanel();
    renderToken++;
    var qi = $("doc-q");
    if (qi) qi.value = q.text;
    paint();
    relocate(true).then(checkMissing);
    takeInbox();
    loadTexts().then(sweepTexts);
    if (ctx && ctx.afterEnter) ctx.afterEnter();
  }
  function leave() {
    if (!active) return;
    renderToken++;
    var m = $("doc-menu");
    if (m) m.remove();
    setMode(false);
  }

  function init(c) {
    ctx = c || {};
    load();
    registerSync();
    var view = readView();
    if (view && view.on) enter();
    else takeInbox();
    // Scanner & PDF saved something for Documents while Files is open.
    window.addEventListener("storage", function (e) { if (e.key === INBOX_LS && e.newValue) takeInbox(); });
  }

  window.OrosFilesDocs = {
    init: init,
    treeNode: treeNode,
    enter: enter,
    leave: leave,
    isActive: function () { return active; },
    add: add,
    carry: carry,
    open: function (id) { if (!active) enter(); openDoc(id); },
    // Today, Calendar and the reminder (W3): one document, or a list.
    show: function (flag) { q.flag = flag === "soon" || flag === "keep" ? flag : ""; if (!active) enter(); else paint(); },
    isDocument: function (p, h) { return CORE.isDocument(state, p, h); },
    // Tags on every file (files/tags.js, TAGS v1): the one tag list
    // of Files is this slice's `tags`; a file that is a document keeps
    // its tags on the document (one set, never two).
    tagList: function () { return CORE.tagsSorted(state, LANG); },
    docRows: function () { return state.docs; },
    setDocTags: function (id, ids) {
      var d0 = CORE.getDoc(state, id);
      if (!d0) return false;
      var d = JSON.parse(JSON.stringify(d0));
      d.tg = (ids || []).filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, 20);
      return commit(CORE.putDoc(state, d, Date.now()));
    },
    ensureTag: function (name) {
      var r = CORE.ensureTag(state, name, Date.now());
      commit(r.state);
      return r.id;
    },
    putTag: function (id, n, c) {
      var tg = null;
      state.tags.forEach(function (x) { if (x.id === id) tg = x; });
      if (!tg) return false;
      var row = { id: id, n: n || tg.n };
      if (c != null) row.c = c;
      return commit(CORE.putTag(state, row, Date.now()));
    },
    dropTag: function (id) { return commit(CORE.dropTag(state, id, Date.now())); },
    t: t
  };
})();
